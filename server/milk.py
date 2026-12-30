"""Breast-milk stash: one row per labelled bag/bottle, expiry reminders, and direct label printing.

Flow ("scan in / scan out", the way hospital milk rooms work):
  * Printing a label from a pumping session creates a bag here (scan in). The label carries a QR
    code with the bag's short `code`.
  * Milk that already exists (brought home from the hospital, a friend's freezer) is added from the
    Stash tab through the same label sheet: no pumping entry, the real pumped time, where it is now,
    and a `client_key` so a retry never makes a second bag for one container.
  * A caregiver scans that QR with the phone camera inside Bramble when making a bottle (scan out):
    the bottle's amount is taken from the bag and the feeding is linked to that use. What is not
    poured stays in the stash (`remaining_ml`); the bag leaves the stash as `used` only when its
    balance reaches zero. Every take, hand correction and "used without a bottle" is one row in
    `milk_uses`, so Undo reverses the last one and the history is what actually happened. A bottle
    is on one bag at a time: saving it against another bag moves its take and the first bag gets
    its milk back.
  * Bags carry an expiry computed from where they are stored; the delivery thread's reminders warn
    before and at expiry, and are removed when the bag is used or discarded. A partial use does not
    move them.

Volumes are stored in millilitres (the companion is ours, so one canonical unit); phones convert.
`volume_ml` is what the label says (the physical bag); `remaining_ml` is what is still in it.
Standard library only, like the rest of the server. `brother_ql`/Pillow are optional, for printing.
"""
from __future__ import annotations

import base64
import io
import json
import logging
import os
import secrets
import threading
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlparse

from zones import household_zone

log = logging.getLogger("bramble.milk")

SCHEMA = """
CREATE TABLE IF NOT EXISTS milk_bags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  child INTEGER NOT NULL,
  code TEXT NOT NULL UNIQUE,
  pumped_at TEXT NOT NULL,
  volume_ml REAL NOT NULL,
  location TEXT NOT NULL DEFAULT 'fridge',
  thawed INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'stored',
  pumping_id INTEGER,
  feeding_id INTEGER,
  notes TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL,
  created_by INTEGER,
  used_at TEXT,
  used_by INTEGER,
  thawed_at TEXT,
  client_key TEXT,
  remaining_ml REAL
);
CREATE INDEX IF NOT EXISTS milk_bags_child ON milk_bags (child, status, expires_at);
CREATE UNIQUE INDEX IF NOT EXISTS milk_bags_pumping ON milk_bags (child, pumping_id) WHERE pumping_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS milk_uses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bag INTEGER NOT NULL,
  feeding_id INTEGER,
  amount_ml REAL NOT NULL,
  kind TEXT NOT NULL DEFAULT 'bottle',
  at TEXT NOT NULL,
  by_user INTEGER
);
CREATE INDEX IF NOT EXISTS milk_uses_bag ON milk_uses (bag, id);
-- Travel stickers: QR codes printed ahead at home and taken along, since the printer stays home. A code is
-- reserved here (no milk yet) and becomes a bag's code when the pumping it went on is logged. The same table
-- (and columns) an earlier, reverted build created, so a copy of it on the box keeps working.
CREATE TABLE IF NOT EXISTS milk_travel_labels (
  code TEXT PRIMARY KEY,
  child INTEGER NOT NULL,
  bag_id INTEGER UNIQUE,
  created TEXT NOT NULL,
  created_by INTEGER,
  assigned_at TEXT,
  batch_key TEXT
);
CREATE INDEX IF NOT EXISTS milk_travel_child ON milk_travel_labels (child, created DESC);
CREATE UNIQUE INDEX IF NOT EXISTS milk_uses_feeding ON milk_uses (bag, feeding_id) WHERE feeding_id IS NOT NULL;
"""

# Columns added after the table first shipped. A database that already has bags in it gets them in place
# (ALTER TABLE ... ADD COLUMN keeps every row; the new column is NULL on old bags).
# `out_at`: when a bag moved out onto the counter (a bag pumped straight onto it has none: its time out starts at the pump).
ADDED_COLUMNS = (("thawed_at", "TEXT"), ("client_key", "TEXT"), ("remaining_ml", "REAL"), ("kind", "TEXT"), ("spot", "INTEGER"), ("out_at", "TEXT"), ("kcal_per_oz", "REAL"), ("mixed_at", "TEXT"), ("formula", "INTEGER"))
# The same for milk_uses: `into_bag` is the premade bottle a `combined` use poured the milk into.
USE_ADDED_COLUMNS = (("into_bag", "INTEGER"),)
# Indexes over added columns run after the columns exist: on an old table they would fail inside SCHEMA.
LATE_INDEXES = """
CREATE UNIQUE INDEX IF NOT EXISTS milk_bags_client_key ON milk_bags (child, client_key) WHERE client_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS milk_uses_by_feeding ON milk_uses (feeding_id) WHERE feeding_id IS NOT NULL;
"""
# Bags from before balances existed: a stored bag is still full, a used one is empty, a discarded one keeps
# everything (Undo on it puts the whole bag back, as it did before). Runs on every start; only NULLs change.
BACKFILL_REMAINING = "UPDATE milk_bags SET remaining_ml = CASE WHEN status='used' THEN 0 ELSE volume_ml END WHERE remaining_ml IS NULL"

LOCATIONS = ("room", "fridge", "freezer")
STATUSES = ("stored", "used", "discarded")
COLUMNS = ["id", "child", "code", "pumped_at", "volume_ml", "remaining_ml", "location", "thawed", "expires_at", "status", "pumping_id", "feeding_id", "notes", "created", "created_by", "used_at", "used_by", "thawed_at", "kind", "spot", "out_at", "kcal_per_oz", "mixed_at", "formula"]
USE_COLUMNS = ["id", "bag", "feeding_id", "amount_ml", "kind", "at", "by_user", "into_bag"]
# What a use row records: a bottle made from the bag, milk used without a bottle (the rest of the bag), a hand
# correction of the balance (a spill, a syringe, a misread), whose amount is negative when milk came back, or
# milk poured into a premade bottle made ahead of time (`combined`, `into_bag` is that bottle), or the whole bag
# taken to the NICU for a baby who is fed there (`nicu`, Stash › Take to the NICU).
USE_KINDS = ("bottle", "elsewhere", "adjust", "combined", "nicu")
# Bags taken to the NICU in one trip.
NICU_MAX = 100
# Premade bottles: made ahead from stash bags and kept in numbered spots in the fridge (stickers 1 to SPOTS), so
# a night feed is "grab bottle 3". A bottle is a stash item of its own: `kind` 'bottle' (a pumped bag is 'bag').
SPOTS = 5
# A batch: milk from several bags mixed ahead in ONE container (usually fortified), and each bottle poured from it as
# it is needed, however much she wants that feed. `kind` 'batch', no spot. Unlike a premade bottle it is not fed
# whole: a feed takes what was poured and the rest stays, like a bag. Made by `make_batch`, undone by `unmake_bottle`.
MADE_AHEAD = ("bottle", "batch")
# Travel stickers printed in one go.
TRAVEL_MAX = 30
# Under this much left, the bag is empty: nobody pours half a millilitre.
EMPTY_ML = 1.0
# A bottle a hair bigger than the balance (4.1 oz typed for a 120 mL bag) takes the balance; more is a mistake.
OVER_TOLERANCE_ML = 3.0

# CDC storage windows for freshly expressed milk, and for milk that has been thawed (never refreeze).
FRESH_WINDOW = {"room": timedelta(hours=4), "fridge": timedelta(days=4), "freezer": timedelta(days=183)}
THAWED_WINDOW = {"room": timedelta(hours=2), "fridge": timedelta(hours=24)}
# Fortified milk (formula stirred into breast milk) keeps a day in the fridge from when it was mixed, and is never
# frozen. A premade bottle mixed to a strength carries `kcal_per_oz` and `mixed_at`.
FORTIFIED_WINDOW = timedelta(hours=24)
FORTIFIED_KCAL = (21.0, 30.0)
# Formula mixed ahead with water (`formula` 1): a premade bottle or a batch with no breast milk in it. Prepared formula
# keeps 24 hours in the fridge from mixing (CDC, "Infant Formula Preparation and Storage", read 2026-12-30), the same
# day as fortified milk; `pumped_at` is the moment it was mixed, `kcal_per_oz` only when it is stronger than the can's 20.
# It never shares a container with breast milk: a feed is logged as one or the other.
# How far ahead the "expiring" reminder fires, by location.
LEAD = {"room": timedelta(hours=1), "fridge": timedelta(hours=12), "freezer": timedelta(days=7)}

CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"  # no 0/O/1/I: read off a smudged label without ambiguity
# A phone's clock may run a little ahead of the server's; anything further in the future is a mistake.
CLOCK_SKEW = timedelta(minutes=5)
CLIENT_KEY_ALPHABET = frozenset("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_")


LIST_LIMIT = 1000  # rows of one child the stash listing carries


class MilkError(ValueError):
    """A rule about the milk itself was broken. The message is plain language and goes to the caregiver as is."""


def new_code(length: int = 6) -> str:
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(length))


def _iso(d: datetime) -> str:
    return d.astimezone(timezone.utc).isoformat(timespec="seconds")


def expiry_for(pumped_at: datetime, location: str, thawed: bool, since: datetime | None = None, windows: dict | None = None) -> datetime:
    """When a bag stops being safe. Fresh milk counts from pumping; thawed milk counts from the thaw."""
    if thawed:
        base = since or pumped_at
        return base + THAWED_WINDOW.get(location, THAWED_WINDOW["fridge"])
    win = dict(FRESH_WINDOW)
    if windows:
        win.update(windows)
    return pumped_at + win.get(location, win["fridge"])


def _clean_kcal(value) -> float | None:
    """A premade bottle's strength when fortified (kcal per ounce), or None for plain milk."""
    if value in (None, ""):
        return None
    kcal = _number(value)
    if not FORTIFIED_KCAL[0] <= kcal <= FORTIFIED_KCAL[1]:
        raise MilkError(f"A fortified bottle is mixed to {FORTIFIED_KCAL[0]:g}–{FORTIFIED_KCAL[1]:g} kcal/oz.")
    return round(kcal, 1)


def _kcal_text(kcal: float) -> str:
    return f"{kcal:g}"


def _number(value) -> float:
    """A JSON number; `true` is not 1 and a string is not a number."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError("not a number")
    return float(value)


def _flag(value, default: bool) -> bool:
    """A JSON boolean; "false" is not a flag that is off."""
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    if isinstance(value, int) and value in (0, 1):
        return bool(value)
    raise ValueError("not a flag")


def _clean_ml(value) -> float:
    ml = _number(value)
    if not (ml > 0) or ml > 5000:
        raise ValueError("volume_ml out of range")
    return round(ml, 2)


FED_APART = "Formula and breast milk are logged as two bottles, not one."


def _clean_take(value) -> float:
    """A bottle's amount: zero is allowed (the feeding was deleted, its milk goes back)."""
    ml = _number(value)
    if not (ml >= 0) or ml > 5000:
        raise ValueError("amount_ml out of range")
    return round(ml, 2)


def _clean_left(value, volume: float) -> float:
    """A hand-set balance: nothing below empty, never more than the bag held."""
    ml = _number(value)
    if not (ml >= 0) or ml > volume + 0.01:
        raise ValueError("remaining_ml out of range")
    return round(min(ml, volume), 2)


def _clean_client_key(value) -> str | None:
    """The phone's one-per-container token (see MilkStore.create). Opaque; only its shape is checked."""
    if value in (None, ""):
        return None
    key = str(value)
    if not (8 <= len(key) <= 64) or not set(key) <= CLIENT_KEY_ALPHABET:
        raise ValueError("bad client_key")
    return key


class MilkStore:
    """Bag CRUD on the shared Store plus the reminders that go with each bag."""

    def __init__(self, store, parse_iso, utc_iso, now_iso):
        self.store = store
        self.parse_iso, self.utc_iso, self.now_iso = parse_iso, utc_iso, now_iso
        store.conn.executescript(SCHEMA)
        self._migrate()

    def zone(self):
        """The household's zone for clocks written into reminders and notes (zones.py)."""
        return household_zone(self.store)

    def resync_reminders(self, child: int | None = None) -> int:
        """Write every stored bag's reminders again (their words carry clocks: after the zone changes)."""
        rows = self.store.q("SELECT id FROM milk_bags WHERE status='stored'" + (" AND child=?" if child is not None else ""), (child,) if child is not None else ())
        for r in rows:
            bag = self.get(r["id"])
            if bag:
                self.sync_reminders(bag)  # type: ignore[arg-type]
        return len(rows)

    def _migrate(self) -> None:
        """Bring a milk_bags table from any earlier release up to date in place, keeping its rows."""
        cols = {r["name"] for r in self.store.q("PRAGMA table_info(milk_bags)")}
        for name, decl in ADDED_COLUMNS:
            if name not in cols:
                self.store.x(f"ALTER TABLE milk_bags ADD COLUMN {name} {decl}")
        travel_cols = {r["name"] for r in self.store.q("PRAGMA table_info(milk_travel_labels)")}
        if "batch_key" not in travel_cols:
            self.store.x("ALTER TABLE milk_travel_labels ADD COLUMN batch_key TEXT")
        use_cols = {r["name"] for r in self.store.q("PRAGMA table_info(milk_uses)")}
        for name, decl in USE_ADDED_COLUMNS:
            if name not in use_cols:
                self.store.x(f"ALTER TABLE milk_uses ADD COLUMN {name} {decl}")
        self.store.conn.executescript(LATE_INDEXES)
        self.store.x(BACKFILL_REMAINING)

    # ---- rows
    def _row(self, r: dict, uses: list[dict] | None = None) -> dict:
        out = {k: r.get(k) for k in COLUMNS}
        out["thawed"] = bool(out["thawed"])
        out["kind"] = out["kind"] or "bag"
        out["formula"] = bool(out["formula"])
        if out["remaining_ml"] is None:  # a row written before the backfill ran (never after a start)
            out["remaining_ml"] = 0 if out["status"] == "used" else out["volume_ml"]
        out["uses"] = uses if uses is not None else self._uses(out["id"])
        return out

    @staticmethod
    def _use_row(r: dict) -> dict:
        return {k: r.get(k) for k in USE_COLUMNS}

    def _uses(self, bag_id: int) -> list[dict]:
        return [self._use_row(r) for r in self.store.q("SELECT * FROM milk_uses WHERE bag=? ORDER BY id", (bag_id,))]

    def _rows(self, rows: list[dict], child: int) -> list[dict]:
        """Bags of one child with their uses, fetched in one query rather than one per bag."""
        uses: dict[int, list[dict]] = {}
        for u in self.store.q("SELECT u.* FROM milk_uses u JOIN milk_bags b ON b.id=u.bag WHERE b.child=? ORDER BY u.id", (child,)):
            uses.setdefault(u["bag"], []).append(self._use_row(u))
        return [self._row(r, uses.get(r["id"], [])) for r in rows]

    def list(self, child: int, status: str | None = None) -> list[dict]:
        if status and status not in STATUSES:
            raise ValueError("bad status")
        if status:
            rows = self.store.q("SELECT * FROM milk_bags WHERE child=? AND status=? ORDER BY expires_at, id", (child, status))
        else:
            # Everything stored, soonest deadline first; then what has left the stash, newest first, so the cut drops
            # the oldest history. (Cut by deadline, the newest used bags fell off the end once a household had 500
            # rows: their pumping sessions then read as "not in the stash" and were offered again.)
            rows = self.store.q(
                "SELECT * FROM milk_bags WHERE child=? ORDER BY status='stored' DESC, CASE WHEN status='stored' THEN expires_at END, COALESCE(used_at, created) DESC, id DESC LIMIT ?",
                (child, LIST_LIMIT),
            )
        return self._rows(rows, child)

    def get(self, bag_id: int) -> dict | None:
        rows = self.store.q("SELECT * FROM milk_bags WHERE id=?", (bag_id,))
        return self._row(rows[0]) if rows else None

    def by_code(self, code: str) -> dict | None:
        rows = self.store.q("SELECT * FROM milk_bags WHERE code=?", (code.strip().upper(),))
        return self._row(rows[0]) if rows else None

    def by_pumping(self, child: int, pumping_id: int) -> dict | None:
        rows = self.store.q("SELECT * FROM milk_bags WHERE child=? AND pumping_id=? ORDER BY id DESC LIMIT 1", (child, pumping_id))
        return self._row(rows[0]) if rows else None

    def by_client_key(self, child: int, client_key: str) -> dict | None:
        rows = self.store.q("SELECT * FROM milk_bags WHERE child=? AND client_key=?", (child, client_key))
        return self._row(rows[0]) if rows else None

    def for_feeding(self, feeding_id: int) -> dict:
        """Every bag a feeding was poured from, oldest take first: {"takes": [{"bag", "use"}], "total_ml"}.

        `bag` and `use` are the most recent take (what a one-bag bottle is), kept for the callers that
        think in one bag; both None when the bottle was not from the stash."""
        rows = self.store.q("SELECT * FROM milk_uses WHERE feeding_id=? ORDER BY id", (feeding_id,))
        takes = [{"bag": self.get(r["bag"]), "use": self._use_row(r)} for r in rows]
        takes = [t for t in takes if t["bag"]]
        latest = takes[-1] if takes else {"bag": None, "use": None}
        return {"bag": latest["bag"], "use": latest["use"], "takes": takes, "total_ml": round(sum(t["use"]["amount_ml"] for t in takes), 2)}

    def _fresh_code(self) -> str:
        """A code no bag and no travel sticker has."""
        for _ in range(20):
            code = new_code()
            if not self.by_code(code) and not self.store.q("SELECT 1 FROM milk_travel_labels WHERE code=?", (code,)):
                return code
        raise MilkError("Could not make a new code; try again.")

    # ---- travel stickers
    @staticmethod
    def _travel_row(r: dict) -> dict:
        return {"code": r["code"], "child": r["child"], "bag_id": r["bag_id"], "created": r["created"], "assigned_at": r["assigned_at"], "status": "assigned" if r["bag_id"] else "unused"}

    def travel_list(self, child: int) -> list[dict]:
        rows = self.store.q("SELECT * FROM milk_travel_labels WHERE child=? ORDER BY created DESC, code LIMIT 200", (child,))
        return [self._travel_row(r) for r in rows]

    def travel_get(self, code: str) -> dict | None:
        rows = self.store.q("SELECT * FROM milk_travel_labels WHERE code=?", (str(code).strip().upper(),))
        return self._travel_row(rows[0]) if rows else None

    def reserve_travel(self, child: int, count, user_id: int | None, client_key=None) -> list[dict]:
        """`count` new codes for blank travel stickers; no milk, nothing in the stash. Sent again with the same
        `client_key` (a retry), the same codes come back, so a reprint never makes a second set."""
        try:
            n = int(count)
        except (TypeError, ValueError):
            raise ValueError("bad count")
        if not 1 <= n <= TRAVEL_MAX:
            raise MilkError(f"Print 1 to {TRAVEL_MAX} travel stickers at a time.")
        key = _clean_client_key(client_key)
        with self.store.atomic():
            if key:
                again = self.store.q("SELECT * FROM milk_travel_labels WHERE child=? AND batch_key=? ORDER BY rowid", (child, key))
                if again:
                    return [self._travel_row(r) for r in again]
            now = self.now_iso()
            codes = []
            for _ in range(n):
                code = self._fresh_code()
                self.store.x("INSERT INTO milk_travel_labels (code, child, created, created_by, batch_key) VALUES (?,?,?,?,?)", (code, child, now, user_id, key))
                codes.append(code)
            return [self.travel_get(c) for c in codes]  # type: ignore[misc]

    def _claim_travel(self, child: int, code: str, bag_id: int | None) -> str:
        """Checks a travel sticker can go on this bag (ours, not on other milk) and returns its code."""
        code = str(code or "").strip().upper()
        sticker = self.travel_get(code)
        if not sticker:
            raise MilkError(f"{code or 'That'} is not a travel sticker. Print travel stickers in Settings › Milk labels & printer.")
        if sticker["child"] != child:
            raise MilkError(f"Travel sticker {code} belongs to another child.")
        if sticker["bag_id"] and sticker["bag_id"] != bag_id:
            raise MilkError(f"Travel sticker {code} is already on other milk.")
        taken = self.by_code(code)
        if taken and taken["id"] != bag_id:
            raise MilkError(f"Travel sticker {code} is already on other milk.")
        return code

    def _recode(self, bag: dict, code: str) -> None:
        """The bag takes a travel sticker's code (its milk went on that sticker); the sticker is marked used."""
        code = self._claim_travel(bag["child"], code, bag["id"])
        # A bag moved from one sticker to another frees the first (bag_id is unique on the stickers).
        self.store.x("UPDATE milk_travel_labels SET bag_id=NULL, assigned_at=NULL WHERE bag_id=? AND code<>?", (bag["id"], code))
        self.store.x("UPDATE milk_bags SET code=? WHERE id=?", (code, bag["id"]))
        self.store.x("UPDATE milk_travel_labels SET bag_id=?, assigned_at=? WHERE code=?", (bag["id"], self.now_iso(), code))

    def create(self, data: dict, user_id: int | None, windows: dict | None = None) -> dict:
        """One new bag. Expiry always counts from the real pumped time (or the real thaw time), never from now.

        The same container is never registered twice:
          * `pumping_id`: one bag per pumping entry (printing its label again returns the same bag);
          * `client_key`: milk with no pumping entry. The phone makes one key per container, so a retry,
            a double tap or a reopened sheet returns the first bag, while a second bottle with the same
            volume and time (its own key) is a second bag.
        """
        missing = [k for k in ("child", "pumped_at", "volume_ml") if data.get(k) in (None, "")]
        if missing:
            raise ValueError(f"missing: {', '.join(missing)}")
        child = int(data["child"])
        pumping_id = int(data["pumping_id"]) if data.get("pumping_id") not in (None, "") else None
        client_key = _clean_client_key(data.get("client_key"))
        pumped = self.parse_iso(str(data["pumped_at"]))
        location = str(data.get("location") or "fridge")
        if location not in LOCATIONS:
            raise ValueError("bad location")
        volume = _clean_ml(data["volume_ml"])
        latest = datetime.now(timezone.utc) + CLOCK_SKEW
        if pumped > latest:
            raise MilkError("The pumped time cannot be in the future.")
        thawed = _flag(data.get("thawed"), False)
        thawed_at = None
        if thawed:
            if location == "freezer":
                raise MilkError("Thawed milk cannot go back in the freezer.")
            # The thaw clock is a real moment the caregiver gives; it is never assumed to be "now".
            if data.get("thawed_at") in (None, ""):
                raise ValueError("missing: thawed_at")
            thawed_at = self.parse_iso(str(data["thawed_at"]))
            if thawed_at < pumped or thawed_at > latest:
                raise MilkError("The thaw time has to be after the milk was pumped and not in the future.")
        expires = expiry_for(pumped, location, thawed, since=thawed_at, windows=windows)
        now = self.now_iso()
        # On a travel sticker printed ahead: the bag takes the sticker's code (checked inside the lock below).
        travel = str(data.get("travel_code") or "").strip().upper() or None
        # The lookups run inside the write transaction (two phones, or one phone twice, cannot both miss)
        # and a unique index backs each of them up.
        with self.store.atomic():
            if pumping_id is not None:
                existing = self.by_pumping(child, pumping_id)
                if existing:
                    if travel and existing["code"] != travel:
                        self._recode(existing, travel)  # the session's milk went on a travel sticker after all
                        existing = self.get(existing["id"])
                        self.sync_reminders(existing)  # type: ignore[arg-type]
                    return existing  # type: ignore[return-value]
            if client_key is not None:
                existing = self.by_client_key(child, client_key)
                if existing and pumping_id is not None and existing["pumping_id"] is None:
                    # Its label sheet had made the bag before the session was saved, and the phone never heard: this is
                    # that session's milk, as the session says now, not a second bag of it.
                    changes: dict = {"pumping_id": pumping_id}
                    if existing["status"] == "stored" and not existing["uses"]:
                        changes.update({k: v for k, v in {"volume_ml": volume, "pumped_at": _iso(pumped), "location": location, "travel_code": travel}.items() if v is not None and v != existing.get(k)})
                    return self._patch(existing["id"], changes, user_id, windows)  # type: ignore[return-value]
                if existing:
                    return existing
            code = self._claim_travel(child, travel, None) if travel else self._fresh_code()
            cur = self.store.x(
                "INSERT INTO milk_bags (child, code, pumped_at, volume_ml, remaining_ml, location, thawed, thawed_at, expires_at, status, pumping_id, client_key, notes, created, created_by)"
                " VALUES (?,?,?,?,?,?,?,?,?,'stored',?,?,?,?,?)",
                (child, code, _iso(pumped), volume, volume, location, 1 if thawed else 0, _iso(thawed_at) if thawed_at else None, _iso(expires), pumping_id, client_key, str(data.get("notes") or ""), now, user_id),
            )
            if travel:
                self.store.x("UPDATE milk_travel_labels SET bag_id=?, assigned_at=? WHERE code=?", (cur.lastrowid, now, code))
            bag = self.get(cur.lastrowid)  # type: ignore[arg-type]
            self.sync_reminders(bag)  # type: ignore[arg-type]
        return bag  # type: ignore[return-value]

    def patch(self, bag_id: int, data: dict, user_id: int | None, windows: dict | None = None) -> dict | None:
        """Move, thaw, correct, discard, mark used, set what is left, or undo (`status: 'stored'`).

        Undo on a used bag reverses its last use (the bottle that emptied it, or a hand correction to
        zero) and keeps the earlier ones; a bag used before balances existed comes back whole. Undo on
        a discarded bag puts it back with the balance it had."""
        # Keys that start with "_" are this module's own notes to itself (`_to_nicu`, `_from_volume`), never a request's.
        data = {k: v for k, v in data.items() if not str(k).startswith("_")}
        with self.store.atomic():
            return self._patch(bag_id, data, user_id, windows)

    def _patch(self, bag_id: int, data: dict, user_id: int | None, windows: dict | None) -> dict | None:
        bag = self.get(bag_id)
        if not bag:
            return None
        updates: dict = {}
        volume, remaining = bag["volume_ml"], bag["remaining_ml"]
        # (feeding_id, amount, kind) rows to write; a reversed use is deleted instead.
        new_uses: list[tuple] = []
        uses_changed = False
        if "volume_ml" in data:
            volume = _clean_ml(data["volume_ml"])
            updates["volume_ml"] = volume
            # A corrected label volume carries the balance with it: an untouched bag stays full, a part-used
            # one keeps what was taken out of it.
            remaining = max(0.0, min(volume, round(remaining + volume - bag["volume_ml"], 2)))
            # The new balance decides whether the bag is still in the stash (no use row: nothing was poured).
            if "status" not in data and "remaining_ml" not in data and bag["status"] != "discarded":
                data = {**data, "status": "used" if remaining < EMPTY_ML else "stored", "_from_volume": True}
        if "notes" in data:
            updates["notes"] = str(data.get("notes") or "")
        if "pumped_at" in data and data["pumped_at"]:
            pumped_new = self.parse_iso(str(data["pumped_at"]))
            if pumped_new > datetime.now(timezone.utc) + CLOCK_SKEW:  # the same rule as create: expiry never counts from a future moment
                raise MilkError("The pumped time cannot be in the future.")
            updates["pumped_at"] = _iso(pumped_new)
        location = str(data.get("location") or bag["location"])
        if location not in LOCATIONS:
            raise ValueError("bad location")
        thawed = _flag(data.get("thawed"), bool(bag["thawed"]))
        if bag["thawed"] and not thawed:
            # Thawed milk never becomes fresh again: un-thawing it would re-date it (24 h → 4 days) and let it
            # back into the freezer.
            raise MilkError("Thawed milk stays thawed: it keeps 24 hours in the fridge and is never refrozen.")
        if bag["formula"] and (location != bag["location"] or thawed or data.get("pumped_at")):
            raise MilkError("Formula mixed ahead stays in the fridge, is never frozen, and is used within 24 hours of mixing.")
        moved = location != bag["location"] or thawed != bag["thawed"] or "pumped_at" in updates
        # When the bag really changed place: now, or a moment the caregiver gives ("it went in the fridge at 7:05").
        moved_at = None
        if data.get("moved_at"):
            moved_at = self.parse_iso(str(data["moved_at"]))
            if moved_at > datetime.now(timezone.utc) + CLOCK_SKEW or moved_at < self.parse_iso(bag["pumped_at"]) - CLOCK_SKEW:
                raise MilkError("The time it was moved has to be after the milk was pumped and not in the future.")
        if location != bag["location"] and "pumped_at" not in updates:
            # A move never brings milk back from past its window: the place it was in decided how long it kept, so
            # it must have left that place in time. Without this, moving an expired bag re-dated it from the pump
            # (room milk out 5 hours would read as 4 days in the fridge). A corrected pumped time is a correction,
            # not a move, and is judged by the new dates.
            deadline = self.parse_iso(bag["expires_at"])
            when = moved_at or datetime.now(timezone.utc)
            if when > deadline + timedelta(minutes=1):
                place = {"room": "out at room temperature", "fridge": "in the fridge", "freezer": "in the freezer"}[bag["location"]]
                raise MilkError(f"It was {place} past {deadline.astimezone(self.zone()).strftime('%-I:%M %p')}, the end of its window there, so it cannot be moved now. Milk past its window should be thrown away.")
        if moved and location == "freezer" and bag.get("mixed_at"):
            raise MilkError("Fortified milk is not frozen. Keep it in the fridge and use it within 24 hours of mixing.")
        if moved:
            if bag["location"] == "freezer" and location != "freezer":
                thawed = True  # out of the freezer means thawed: 24 h in the fridge, never refreeze
            if thawed and location == "freezer":
                # Covers both "put thawed milk back in the freezer" and "mark it thawed while it is still frozen".
                raise ValueError("thawed milk cannot be refrozen")
            pumped = self.parse_iso(updates.get("pumped_at", bag["pumped_at"]))
            # The thaw clock starts once and is stored; it is never derived from expires_at.
            thawed_at = None
            if thawed:
                thawed_at = self.parse_iso(bag["thawed_at"]) if bag["thawed"] and bag.get("thawed_at") else (moved_at or datetime.now(timezone.utc))
                if "pumped_at" in updates and thawed_at < pumped:
                    raise MilkError("The thaw time has to be after the milk was pumped and not in the future.")
                updates["thawed_at"] = _iso(thawed_at)
            updates["location"] = location
            if moved_at is not None and location != bag["location"]:
                # A move dated by hand stays on record beside the bag.
                put = {"room": "Out on the counter", "fridge": "In the fridge", "freezer": "In the freezer"}[location]
                said = f"{put} from {moved_at.astimezone(self.zone()).strftime('%a %-I:%M %p')} (time set by hand)"
                notes = str(updates.get("notes", bag.get("notes") or ""))
                updates["notes"] = f"{notes}\n{said}".strip()
            updates["thawed"] = 1 if thawed else 0
            expires = expiry_for(pumped, location, thawed, since=thawed_at, windows=windows)
            if location == "room" and bag["location"] != "room" and "pumped_at" not in updates:
                # Out of the fridge onto the counter: its room hours start now (or when it really came out), and it
                # never keeps longer than it would have where it was. Counted from the pump, a 26-hour-old fridge
                # bag was expired the moment it moved, and could not even go back.
                out = moved_at or datetime.now(timezone.utc)
                updates["out_at"] = _iso(out)
                expires = min(self.parse_iso(bag["expires_at"]), expiry_for(out, "room", thawed, since=out if thawed else None, windows=windows))
            elif location == "room" and bag["location"] == "room" and bag.get("out_at") and "pumped_at" in updates:
                # A corrected pumped time on milk that came out of the fridge: its room hours still count from when
                # it came out, not from the pump (ten minutes' correction on a 20-hour-old bag read as 20 hours on
                # the counter: expired, no way back to the fridge, reminders gone). It never keeps longer than
                # it would have where it was, by the corrected pump.
                out = max(self.parse_iso(bag["out_at"]), pumped)
                came_frozen = thawed and thawed_at is not None and abs((thawed_at - out).total_seconds()) < 60
                was = expiry_for(pumped, "freezer", False, windows=windows) if came_frozen else expiry_for(pumped, "fridge", thawed, since=thawed_at, windows=windows)
                expires = min(was, expiry_for(out, "room", thawed, since=out if thawed else None, windows=windows))
            if bag.get("kind") in MADE_AHEAD and location == "fridge":
                expires = min(expires, self._milk_keeps({**bag, **{k: updates[k] for k in ("pumped_at", "thawed_at") if k in updates}, "thawed": thawed}, windows))
            if bag.get("mixed_at"):
                expires = min(expires, self.parse_iso(bag["mixed_at"]) + FORTIFIED_WINDOW)
            updates["expires_at"] = _iso(expires)
        if data.get("mixed_at"):
            # When the formula really went in, corrected by hand: the bottle was made in Bramble before (or after)
            # it was mixed. This is the only way a fortified bottle's 24 hours move: the deadline is never typed,
            # it follows from this moment and from how long its milk keeps.
            if not bag.get("mixed_at"):
                raise MilkError("Only fortified milk mixed ahead (a premade bottle or a batch) has a mixing time.")
            if moved or bag["location"] != "fridge" or bag["status"] != "stored":
                raise MilkError("The mixing time is corrected while it is in the fridge.")
            mixed = self.parse_iso(str(data["mixed_at"]))
            if bag["formula"]:
                if mixed > datetime.now(timezone.utc) + CLOCK_SKEW:
                    raise MilkError("The time it was mixed cannot be in the future.")
            elif mixed > datetime.now(timezone.utc) + CLOCK_SKEW or mixed < self.parse_iso(bag["pumped_at"]) - CLOCK_SKEW:
                raise MilkError("The time it was mixed has to be after its milk was pumped and not in the future.")
            if abs((mixed - self.parse_iso(bag["mixed_at"])).total_seconds()) >= 60:
                if bag["formula"]:
                    updates["pumped_at"] = _iso(mixed)  # it has no pump: the mixing is where its time starts
                keeps = self._milk_keeps({**bag, "pumped_at": updates.get("pumped_at", bag["pumped_at"])}, windows)
                updates["mixed_at"] = _iso(mixed)
                updates["expires_at"] = _iso(min(keeps, mixed + FORTIFIED_WINDOW))
                said = f"Mixed {mixed.astimezone(self.zone()).strftime('%a %-I:%M %p')} (time set by hand)"
                kept = [line for line in str(updates.get("notes", bag.get("notes") or "")).split("\n") if not (line.startswith("Mixed ") and line.endswith("(time set by hand)"))]
                updates["notes"] = "\n".join([*kept, said]).strip()
        # expires_at is always computed from pumped_at / thawed_at and the location; it is not writable.
        status = str(data.get("status") or bag["status"])
        if status not in STATUSES:
            raise ValueError("bad status")
        feeding_id = int(data["feeding_id"]) if data.get("feeding_id") not in (None, "") else None
        if "remaining_ml" in data:
            # What is left, set by hand (a spill, a syringe, a misread): the difference is on record as a
            # correction. Zero means used; anything left on a used-up bag brings it back into the stash.
            target = _clean_left(data["remaining_ml"], volume)
            if abs(target - remaining) >= 0.01:
                new_uses.append((None, round(remaining - target, 2), "adjust"))
                remaining = target
            if "status" not in data and bag["status"] != "discarded":
                status = "used" if remaining < EMPTY_ML else "stored"
        undo = status == "stored" and bag["status"] == "used" and "remaining_ml" not in data and not data.get("_from_volume")
        if status == "stored" and not undo and remaining < EMPTY_ML:
            status = "used"  # nothing is left in it, so it is not in the stash, whatever was asked for
        if status != bag["status"]:
            updates["status"] = status
            if status == "used":
                # Marked used from the stash ("used without a bottle", or an old phone's whole-bag scan out):
                # everything still in it is one use.
                if feeding_id is not None:  # a feeding is on at most one bag (same rule as `use`)
                    for other in self.store.q("SELECT * FROM milk_uses WHERE feeding_id=? AND bag<>?", (feeding_id, bag_id)):
                        self._give_back(other)
                if remaining >= EMPTY_ML:
                    new_uses.append((feeding_id, remaining, "bottle" if feeding_id is not None else "nicu" if data.get("_to_nicu") else "elsewhere"))
                remaining = 0.0
                updates["used_at"] = self.now_iso()
                updates["used_by"] = user_id
            elif status == "discarded":
                updates["used_at"] = self.now_iso()
                updates["used_by"] = user_id
            else:
                updates["used_at"] = None
                updates["used_by"] = None
                if bag.get("kind") == "bottle":
                    # Its spot may have a new bottle in it by now: two bottles never share one.
                    updates["spot"] = self._free_spot(bag["child"], bag.get("spot"), bag_id)
        if undo:
            last = self.store.q("SELECT * FROM milk_uses WHERE bag=? ORDER BY id DESC LIMIT 1", (bag_id,))
            # 'prepared' is the reverted outside build's word for the same pour (5ef72ae, its own bottles table).
            gone = bool(last) and last[0]["kind"] == "combined" and bool(last[0].get("into_bag")) and not self.get(last[0]["into_bag"])
            if last and last[0]["kind"] in ("combined", "prepared") and not gone:
                # That milk is in a premade bottle now; putting it back here as well would count it twice.
                # (When what it was poured into no longer exists at all, nothing else holds it: the undo goes ahead.)
                into = self.get(last[0]["into_bag"]) if last[0].get("into_bag") else None
                if into and into.get("kind") == "batch":
                    raise MilkError(f"The last of this bag went into batch {into['code']}. Undo the batch (if nothing was poured from it yet), or feed or discard it.")
                where = f"the premade bottle in spot {into['spot']}" if into and into.get("spot") else "a premade bottle"
                what = "batch" if bag.get("kind") == "batch" else "bag"
                raise MilkError(f"The last of this {what} went into {where}. Feed or discard that bottle{', or undo it and its milk is back in the batch' if what == 'batch' else ''}.")
            if last:
                self.store.x("DELETE FROM milk_uses WHERE id=?", (last[0]["id"],))
                remaining = max(0.0, min(volume, round(remaining + last[0]["amount_ml"], 2)))
                uses_changed = True
            else:
                remaining = volume  # used before balances existed: the whole bag comes back
                uses_changed = True  # the bag's feeding link goes with it
        if remaining < EMPTY_ML and status != "discarded":
            remaining = 0.0
        for fid, amount, kind in new_uses:
            # One use per feeding per bag: a whole-bag scan out replayed for a feeding that already took from
            # this bag grows that use rather than adding a second row.
            if fid is not None and self.store.x("UPDATE milk_uses SET amount_ml=amount_ml+?, by_user=? WHERE bag=? AND feeding_id=?", (amount, user_id, bag_id, fid)).rowcount:
                uses_changed = True
                continue
            self.store.x("INSERT INTO milk_uses (bag, feeding_id, amount_ml, kind, at, by_user) VALUES (?,?,?,?,?,?)", (bag_id, fid, amount, kind, self.now_iso(), user_id))
            uses_changed = True
        if abs(remaining - bag["remaining_ml"]) >= 0.005:
            updates["remaining_ml"] = round(remaining, 2)
        if uses_changed:
            updates["feeding_id"] = self._latest_feeding(bag_id)
        elif "feeding_id" in data:
            updates["feeding_id"] = feeding_id
        if "pumping_id" in data:
            pid = int(data["pumping_id"]) if data["pumping_id"] not in (None, "") else None
            if pid is not None and pid != bag["pumping_id"]:
                taken = self.by_pumping(bag["child"], pid)
                if taken and taken["id"] != bag_id:
                    raise MilkError(f"That pumping session already has bag {taken['code']}.")
            updates["pumping_id"] = pid
        if data.get("travel_code") and str(data["travel_code"]).strip().upper() != bag["code"]:
            if bag["status"] != "stored":
                # An empty or thrown-away bag has nothing to carry the sticker; it would only use one up.
                raise MilkError(f"Bag {bag['code']} is no longer in the stash, so it cannot go on a travel sticker.")
            self._recode(bag, str(data["travel_code"]))
            if not updates:
                fresh = self.get(bag_id)
                self.sync_reminders(fresh)  # type: ignore[arg-type]
                return fresh
        if not updates:
            return bag
        sets = ", ".join(f"{k}=?" for k in updates)
        self.store.x(f"UPDATE milk_bags SET {sets} WHERE id=?", [*updates.values(), bag_id])
        fresh = self.get(bag_id)
        self.sync_reminders(fresh)  # type: ignore[arg-type]
        if "pumped_at" in updates and not bag["formula"]:
            self._redate_poured(bag_id, windows)
        if "mixed_at" in updates and bag.get("kind") == "batch":
            # The bottles poured from it were mixed when it was: they follow its corrected mixing time (a bottle
            # filled from two batches goes by the older of the two).
            for row in self.store.q("SELECT DISTINCT b.id FROM milk_uses u JOIN milk_bags b ON b.id=u.into_bag WHERE u.bag=? AND u.kind='combined' AND b.status='stored' AND b.mixed_at IS NOT NULL", (bag_id,)):
                bottle = self.get(row["id"])
                times = self.store.q("SELECT s.mixed_at FROM milk_uses u JOIN milk_bags s ON s.id=u.bag WHERE u.into_bag=? AND u.kind='combined' AND s.kind='batch' AND s.mixed_at IS NOT NULL", (row["id"],))
                mixed = min(self.parse_iso(t["mixed_at"]) for t in times)
                if bottle["formula"]:  # type: ignore[index]
                    bottle["pumped_at"] = _iso(mixed)  # type: ignore[index]
                    self.store.x("UPDATE milk_bags SET pumped_at=? WHERE id=?", (_iso(mixed), row["id"]))
                until = min(self._milk_keeps(bottle, windows), mixed + FORTIFIED_WINDOW)  # type: ignore[arg-type]
                self.store.x("UPDATE milk_bags SET mixed_at=?, expires_at=? WHERE id=?", (_iso(mixed), _iso(until), row["id"]))
                self.sync_reminders(self.get(row["id"]))  # type: ignore[arg-type]
        return fresh

    def _redate_poured(self, bag_id: int, windows: dict | None) -> None:
        """A bag's corrected pumped time reaches what was poured from it: premade bottles, batches, and the bottles
        poured from those. Each is dated again from the milk in it; what is good no longer never stays listed as good."""
        for row in self.store.q("SELECT DISTINCT into_bag FROM milk_uses WHERE bag=? AND kind='combined' AND into_bag IS NOT NULL", (bag_id,)):
            made = self.get(row["into_bag"])
            if not made or made["formula"]:
                continue
            pumps = self.store.q("SELECT b.pumped_at FROM milk_uses u JOIN milk_bags b ON b.id=u.bag WHERE u.into_bag=? AND u.kind='combined'", (made["id"],))
            made["pumped_at"] = _iso(min(self.parse_iso(p["pumped_at"]) for p in pumps))
            until = self._milk_keeps(made, windows)
            if made.get("mixed_at"):
                until = min(until, self.parse_iso(made["mixed_at"]) + FORTIFIED_WINDOW)
            self.store.x("UPDATE milk_bags SET pumped_at=?, expires_at=? WHERE id=?", (made["pumped_at"], _iso(until), made["id"]))
            self.sync_reminders(self.get(made["id"]))  # type: ignore[arg-type]
            self._redate_poured(made["id"], windows)

    def _milk_keeps(self, bag: dict, windows: dict | None) -> datetime:
        """How long the milk in something made ahead keeps in the fridge: the soonest of the bags it was poured
        from, each by its own clock (fresh from its pump, thawed from its thaw). The item's own row carries only its
        oldest pump and earliest thaw, and thawed milk by that alone reads thaw + 24 h even when fresh milk poured
        in with it runs out sooner."""
        rows = self.store.q("SELECT b.pumped_at, b.thawed, b.thawed_at, b.kind, b.expires_at FROM milk_uses u JOIN milk_bags b ON b.id=u.bag WHERE u.into_bag=? AND u.kind='combined'", (bag["id"],))
        own_since = self.parse_iso(bag["thawed_at"]) if bag["thawed"] and bag.get("thawed_at") else None
        keeps = [expiry_for(self.parse_iso(bag["pumped_at"]), "fridge", bool(bag["thawed"]), since=own_since, windows=windows)]
        for r in rows:
            if r.get("kind") in MADE_AHEAD:
                keeps.append(self.parse_iso(r["expires_at"]))  # a bottle poured from a batch never outlives the batch
                continue
            since = self.parse_iso(r["thawed_at"]) if r["thawed"] and r.get("thawed_at") else None
            keeps.append(expiry_for(self.parse_iso(r["pumped_at"]), "fridge", bool(r["thawed"]), since=since, windows=windows))
        return min(keeps)

    def _free_spot(self, child: int, wanted: int | None, but: int) -> int | None:
        """The fridge spot for a premade bottle coming back into the stash: its own when nothing else is in it, else
        the lowest free one, else none (the app lists a bottle without a spot under the spots)."""
        taken = {r["spot"] for r in self.store.q("SELECT spot FROM milk_bags WHERE child=? AND kind='bottle' AND status='stored' AND spot IS NOT NULL AND id<>?", (child, but))}
        if wanted and wanted not in taken:
            return wanted
        return next((n for n in range(1, SPOTS + 1) if n not in taken), None)

    def to_nicu(self, child: int, bag_ids, user_id: int | None) -> list[dict]:
        """Bags taken to the NICU (a baby fed there): each leaves the home stash whole, as one `nicu` use, so the
        hospital's freezer is not counted as home milk. Every bag is checked before anything is written. Undo on a
        bag (`status: 'stored'`) brings it back, like any other use."""
        if not isinstance(bag_ids, list) or not bag_ids:
            raise ValueError("missing: bags")
        if len(bag_ids) > NICU_MAX:
            raise MilkError(f"At most {NICU_MAX} bags at a time.")
        ids: list[int] = []
        for raw in bag_ids:
            if isinstance(raw, bool) or not isinstance(raw, (int, str)) or not str(raw).isdigit():
                raise ValueError("bad bag id")
            if int(raw) not in ids:
                ids.append(int(raw))
        now = datetime.now(timezone.utc)
        with self.store.atomic():
            for bag_id in ids:
                bag = self.get(bag_id)
                if not bag or bag["child"] != child:
                    raise MilkError(f"Bag {bag_id} is not in the stash.")
                if bag["status"] != "stored":
                    raise MilkError(f"Bag {bag['code']} is no longer in the stash.")
                if bag.get("kind") == "bottle":
                    raise MilkError(f"Premade bottle {bag.get('spot') or ''} is for feeding at home; undo it to send its milk.".replace("bottle  is", "bottle is"))
                if bag.get("kind") == "batch":
                    raise MilkError(f"Batch {bag['code']} is mixed for feeding at home; undo it to send its milk.")
                if self.parse_iso(bag["expires_at"]) <= now:
                    raise MilkError(f"Bag {bag['code']} is past its window; discard it rather than take it in.")
            for bag_id in ids:
                self._patch(bag_id, {"status": "used", "_to_nicu": True}, user_id, None)
            return [self.get(i) for i in ids]  # type: ignore[misc]

    def _latest_feeding(self, bag_id: int) -> int | None:
        """The feeding of the most recent bottle made from this bag (what `feeding_id` on the bag means)."""
        rows = self.store.q("SELECT feeding_id FROM milk_uses WHERE bag=? AND feeding_id IS NOT NULL ORDER BY id DESC LIMIT 1", (bag_id,))
        return rows[0]["feeding_id"] if rows else None

    def use(self, bag_id: int, amount_ml, feeding_id: int | None, user_id: int | None, at=None) -> dict | None:
        """A bottle of `amount_ml` poured from the bag (scan out), linked to `feeding_id`.

        One use per feeding, on one bag: saving the same feeding again does not take the milk twice,
        saving it with a new amount adjusts what that feeding took, up or down, even on a bag it had
        emptied, and saving it against another bag moves the take (the first bag gets its milk back,
        and comes back into the stash if that bottle had emptied it). Zero removes the feeding's use
        (the feeding was deleted). More than what is left is refused in plain words, and a refused
        move changes nothing; a hair over (display rounding) takes the balance. Under EMPTY_ML left,
        the bag leaves the stash as used."""
        amount = _clean_take(amount_ml)
        if not self.get(bag_id):
            return None
        if feeding_id is not None:
            # The one-bag case of set_takes: this bag and no other.
            self.set_takes(feeding_id, [{"bag": bag_id, "amount_ml": amount}], user_id, at)
            return self.get(bag_id)
        fed_at = self._fed_at(at)
        with self.store.atomic():
            bag = self.get(bag_id)
            if not bag:
                return None
            self._check_take(bag, amount, None, fed_at)
            self._apply_take(bag, amount, None, user_id)
            fresh = self.get(bag_id)
            self.sync_reminders(fresh)  # type: ignore[arg-type]
            return fresh

    def set_takes(self, feeding_id: int, takes: list[dict], user_id: int | None, at=None) -> dict:
        """One bottle poured from several bags: the feeding's whole allocation, set at once.

        `takes` is [{"bag", "amount_ml"}]; a bag of the feeding's that is not in the list gets its milk
        back (and comes back into the stash if that bottle had emptied it), a listed bag's take is set to
        the amount (up or down, even on a bag it had emptied), and zero drops the take. Every take is
        checked before anything is written, so a refusal changes nothing. An empty list is "the bottle
        was deleted" or "no longer from the stash".

        `at` is when the feed happened. Milk is judged at that moment, not at the moment it is logged: a
        bottle fed in time and logged late (the phone was offline) is taken as usual, and new milk from a
        bag or bottle whose time had already run out when the feed happened is refused. Without `at`
        (a phone on an older build) nothing is judged, as before."""
        fed_at = self._fed_at(at)
        wanted: list[tuple[dict, float]] = []
        seen: set[int] = set()
        for t in takes:
            if not isinstance(t, dict):
                raise ValueError("missing: takes")
            bag_id = int(t.get("bag"))  # type: ignore[arg-type]
            if bag_id in seen:
                raise ValueError("a bag is listed twice")
            seen.add(bag_id)
            bag = self.get(bag_id)
            if not bag:
                raise MilkError(f"Bag {bag_id} is not in the stash.")
            wanted.append((bag, _clean_take(t.get("amount_ml", 0))))
        if len({bool(bag["formula"]) for bag, amount in wanted if amount > 0}) > 1:
            raise MilkError(FED_APART)
        with self.store.atomic():
            # Judged on the bags as they are now, inside the lock: another phone's bottle from the same bag may
            # have landed since the read above, and a stale balance would pass here and be clamped quietly later.
            fresh = [(self.get(bag["id"]), bag, amount) for bag, amount in wanted]
            for now_bag, bag, _ in fresh:
                if not now_bag:
                    raise MilkError(f"Bag {bag['code']} is not in the stash.")
            wanted = [(now_bag, amount) for now_bag, _, amount in fresh]
            for bag, amount in wanted:
                self._check_take(bag, amount, feeding_id, fed_at)
            # (`NOT IN ()` is not SQL, and `NOT IN (NULL)` matches nothing: an empty list is spelled out.)
            others = (
                self.store.q("SELECT * FROM milk_uses WHERE feeding_id=?", (feeding_id,))
                if not seen
                else self.store.q(f"SELECT * FROM milk_uses WHERE feeding_id=? AND bag NOT IN ({','.join('?' for _ in seen)})", (feeding_id, *seen))
            )
            for other in others:
                self._give_back(other)
            for bag, amount in wanted:
                self._apply_take(self.get(bag["id"]), amount, feeding_id, user_id)  # type: ignore[arg-type]
                self.sync_reminders(self.get(bag["id"]))  # type: ignore[arg-type]
            return self.for_feeding(feeding_id)

    def check_takes(self, takes: list[dict], at=None) -> None:
        """What `set_takes` would refuse for a feeding that does not exist yet, before that feeding is written."""
        fed_at = self._fed_at(at)
        kinds = set()
        for t in takes:
            bag = self.get(int(t["bag"])) if isinstance(t, dict) and t.get("bag") is not None else None
            if not bag:
                raise MilkError("That milk is not in the stash any more.")
            self._check_take(bag, _clean_take(t.get("amount_ml", 0)), None, fed_at)
            kinds.add(bool(bag["formula"]))
        if len(kinds) > 1:
            raise MilkError(FED_APART)

    def _existing_use(self, bag_id: int, feeding_id: int | None) -> dict | None:
        if feeding_id is None:
            return None
        rows = self.store.q("SELECT * FROM milk_uses WHERE bag=? AND feeding_id=?", (bag_id, feeding_id))
        return rows[0] if rows else None

    def _fed_at(self, at) -> datetime | None:
        """When the feed happened, as the phone sent it: None when it sent nothing; never in the future."""
        if at in (None, ""):
            return None
        try:
            fed = self.parse_iso(str(at))
        except (ValueError, OverflowError):
            raise ValueError("missing: at (not a date and time)")
        if fed > datetime.now(timezone.utc) + CLOCK_SKEW:
            raise MilkError("A feed cannot be in the future.")
        return fed

    def _check_take(self, bag: dict, amount: float, feeding_id: int | None, fed_at: datetime | None = None) -> None:
        """Refuses in plain words before anything is written."""
        existing = self._existing_use(bag["id"], feeding_id)
        # Judged at the feed's own time. Only milk newly coming out is judged: a bottle already poured from the
        # bag keeps its take (and may be corrected downwards) whatever time the feeding is moved to.
        if fed_at is not None and amount > (existing["amount_ml"] if existing else 0) + 0.01 and fed_at >= self.parse_iso(bag["expires_at"]):
            name = item_name(bag)
            kept = self.parse_iso(bag["expires_at"]).astimezone(self.zone()).strftime("%a %-I:%M %p")
            raise MilkError(f"{name} kept until {kept}, and this feed is after that. If the feed was earlier, set its time; if not, log it without the stash and discard the milk.")
        # A bottle already poured from a bag that was discarded afterwards can still be corrected downwards (or
        # kept as it is): nothing new comes out of the bag. Only a new or larger take is refused.
        if bag["status"] == "discarded" and (existing is None or amount > existing["amount_ml"] + 0.01):
            raise MilkError(f"{item_name(bag)} was discarded.")
        if bag["status"] == "used" and existing is None:
            raise MilkError(f"{item_name(bag)} is already used up.")
        available = round(bag["remaining_ml"] + (existing["amount_ml"] if existing else 0), 2)
        if amount > available + OVER_TOLERANCE_ML:
            raise MilkError(f"Only {describe_ml(available)} is left in {item_name(bag, capital=False)}.")
        if bag.get("kind") == "bottle" and amount > 0 and amount < available - OVER_TOLERANCE_ML:
            # A premade bottle is fed whole (what she leaves is thrown away). An older phone that knows nothing of
            # premade bottles would otherwise take part of one and leave a bottle in its spot holding less than it says.
            raise MilkError(f"Premade bottle {bag.get('spot') or ''} is fed whole: update Bramble on this phone (tap the update banner) to feed from it.".replace("bottle  is", "bottle is"))

    def _apply_take(self, bag: dict, amount: float, feeding_id: int | None, user_id: int | None) -> None:
        """Writes one bag's take for a feeding (already checked): the use row and the bag's balance and status."""
        bag_id = bag["id"]
        existing = self._existing_use(bag_id, feeding_id)
        available = round(bag["remaining_ml"] + (existing["amount_ml"] if existing else 0), 2)
        take = round(min(amount, available), 2)
        # What is left was set by hand meanwhile: giving milk back never puts more in it than it held.
        remaining = round(min(available - take, bag["volume_ml"]), 2)
        now = self.now_iso()
        if existing:
            if take <= 0:
                self.store.x("DELETE FROM milk_uses WHERE id=?", (existing["id"],))
            else:
                self.store.x("UPDATE milk_uses SET amount_ml=?, by_user=? WHERE id=?", (take, user_id, existing["id"]))
        elif take > 0:
            self.store.x("INSERT INTO milk_uses (bag, feeding_id, amount_ml, kind, at, by_user) VALUES (?,?,?,'bottle',?,?)", (bag_id, feeding_id, take, now, user_id))
        updates: dict = {"feeding_id": self._latest_feeding(bag_id)}
        if bag["status"] == "discarded":
            updates["remaining_ml"] = remaining  # a discarded bag keeps its balance on record and stays discarded
        elif remaining < EMPTY_ML:
            updates.update(remaining_ml=0.0, status="used", used_at=bag["used_at"] or now, used_by=bag["used_by"] if bag["status"] == "used" else user_id)
        else:
            updates.update(remaining_ml=remaining, status="stored", used_at=None, used_by=None)
            if bag["status"] == "used" and bag.get("kind") == "bottle":
                # A fed bottle back in the stash (its take set to nothing): never into a spot a newer bottle is in.
                updates["spot"] = self._free_spot(bag["child"], bag.get("spot"), bag_id)
        sets = ", ".join(f"{k}=?" for k in updates)
        self.store.x(f"UPDATE milk_bags SET {sets} WHERE id=?", [*updates.values(), bag_id])

    def _give_back(self, use: dict) -> None:
        """A bottle's take leaves the bag it was on (the bottle moved to another bag): the milk is back in
        it, a bag that bottle had emptied is stored again, and a discarded bag keeps its balance on record."""
        bag = self.get(use["bag"])
        self.store.x("DELETE FROM milk_uses WHERE id=?", (use["id"],))
        if not bag:
            return
        remaining = max(0.0, min(bag["volume_ml"], round(bag["remaining_ml"] + use["amount_ml"], 2)))
        updates: dict = {"remaining_ml": remaining, "feeding_id": self._latest_feeding(bag["id"])}
        if bag["status"] == "used" and remaining >= EMPTY_ML:
            updates.update(status="stored", used_at=None, used_by=None)
            if bag.get("kind") == "bottle":
                updates["spot"] = self._free_spot(bag["child"], bag.get("spot"), bag["id"])
        sets = ", ".join(f"{k}=?" for k in updates)
        self.store.x(f"UPDATE milk_bags SET {sets} WHERE id=?", [*updates.values(), bag["id"]])
        self.sync_reminders(self.get(bag["id"]))  # type: ignore[arg-type]

    def make_bottles(self, child: int, bottles: list, user_id: int | None, windows: dict | None = None) -> list[dict]:
        """Premade bottles poured ahead of time from stash bags, each into a numbered fridge spot (1 to SPOTS).

        `bottles` is [{"spot", "takes": [{"bag", "amount_ml"}], "client_key"}], or {"spot", "formula_ml", "client_key"}
        for a bottle of formula mixed now (`_mix_formula`: nothing leaves the stash). The milk leaves the
        bags now (a `combined` use on each, `into_bag` the bottle), and the bottle is a stash item of its own,
        dated from its oldest milk (and its earliest thaw), the way a combined container is labelled. A feed
        from it later is an ordinary take. Everything is checked before anything is written, so a refusal
        changes nothing; a bottle sent again with its `client_key` (a retry) is returned, not made twice."""
        if not isinstance(bottles, list) or not bottles:
            raise ValueError("missing: bottles")
        if len(bottles) > SPOTS:
            raise MilkError(f"There are {SPOTS} spots, so at most {SPOTS} bottles at a time.")
        plan: list[tuple] = []
        spots: set[int] = set()
        for b in bottles:
            if not isinstance(b, dict):
                raise ValueError("missing: bottles")
            try:
                spot = int(b.get("spot"))  # type: ignore[arg-type]
            except (TypeError, ValueError):
                raise ValueError("bad spot")
            if not 1 <= spot <= SPOTS:
                raise MilkError(f"The spots are numbered 1 to {SPOTS}.")
            if spot in spots:
                raise MilkError(f"Two bottles cannot go in spot {spot}.")
            spots.add(spot)
            formula = _formula_ml(b)
            takes = [] if formula else b.get("takes")
            if not isinstance(takes, list):
                raise ValueError("missing: takes")
            parsed: list[tuple[int, float]] = []
            seen: set[int] = set()
            for t in takes:
                if not isinstance(t, dict):
                    raise ValueError("missing: takes")
                try:
                    bag_id = int(t.get("bag"))  # type: ignore[arg-type]
                except (TypeError, ValueError):
                    raise ValueError("bad bag")
                if bag_id in seen:
                    raise ValueError("a bag is listed twice")
                seen.add(bag_id)
                amount = _clean_take(t.get("amount_ml", 0))
                if amount > 0:
                    parsed.append((bag_id, amount))
            if not parsed and not formula:
                raise MilkError(f"The bottle for spot {spot} has no milk in it.")
            # The spots are in the fridge. (Out on the counter, a bottle of older fridge milk would be past its
            # room window from the start: the room clock counts from the oldest milk's pumping.)
            if str(b.get("location") or "fridge") != "fridge":
                raise MilkError("Premade bottles go in the fridge spots.")
            kcal = _clean_kcal(b.get("kcal_per_oz"))
            # What the fortifier adds to the bottle (concentrate, or the room powder takes up): in the bottle, not from a bag.
            added = 0.0
            if kcal is not None and not formula and b.get("added_ml") not in (None, ""):
                added = round(_number(b.get("added_ml")), 2)
                if not 0 <= added <= sum(ml for _, ml in parsed) * 0.5:
                    raise ValueError("bad added_ml")
            key = _clean_client_key(b.get("client_key"))
            if key and any(key == other[2] for other in plan):
                raise ValueError("a client_key is listed twice")
            plan.append((spot, parsed, key, formula, kcal, added, _mix_note(b)))
        now = datetime.now(timezone.utc)
        with self.store.atomic():
            made: list[dict] = []
            todo = []
            for spot, parsed, key, formula, kcal, added, note in plan:
                existing = self.by_client_key(child, key) if key else None
                if existing:
                    self._same_again(existing, (formula or 0.0) + added + sum(ml for _, ml in parsed))
                    made.append(existing)  # sent again: the milk already moved
                else:
                    todo.append((spot, parsed, key, formula, kcal, added, note))
            if not todo:
                return made
            taken = {r["spot"]: r for r in self.store.q("SELECT spot, remaining_ml FROM milk_bags WHERE child=? AND kind='bottle' AND status='stored' AND spot IS NOT NULL", (child,))}
            need: dict[int, float] = {}
            for spot, parsed, *_ in todo:
                if spot in taken:
                    raise MilkError(f"Spot {spot} already has a bottle ({describe_ml(taken[spot]['remaining_ml'])}). Feed it or discard it first.")
                for bag_id, amount in parsed:
                    need[bag_id] = round(need.get(bag_id, 0.0) + amount, 2)
            self._check_sources(child, need, now, "A premade bottle cannot be poured into another bottle.", batch_ok=True)
            # A bottle poured from a batch is that batch's milk as it stands: already mixed, so nothing is added and
            # no bag goes in with it (plain milk would thin it). Several batches may fill one bottle when they are the
            # same strength (the last of one topped up from the next): the bottle then goes by the older one's clock.
            poured: list[list[dict]] = []
            for spot, parsed, *_ in todo:
                batches = [b for b in (self.get(bag_id) for bag_id, _ in parsed) if b and b.get("kind") == "batch"]
                if batches and len(batches) != len(parsed):
                    raise MilkError(f"The bottle for spot {spot} is poured from a batch, so it takes from batches only: a bag of plain milk would thin what is already mixed.")
                if len({b["formula"] for b in batches}) > 1:
                    raise MilkError(f"The bottle for spot {spot} would mix formula with breast milk. Pour each into its own bottles.")
                if len({b.get("kcal_per_oz") for b in batches}) > 1:
                    names = " and ".join(f"{b['code']} ({_kcal_text(b['kcal_per_oz']) + ' kcal/oz' if b.get('kcal_per_oz') else 'plain milk'})" for b in batches)
                    raise MilkError(f"The bottle for spot {spot} would mix batches of different strengths: {names}. Pour each into its own bottles.")
                poured.append(batches)
            for (spot, parsed, key, formula, kcal, added, note), batches in zip(todo, poured):
                if formula:
                    made.append(self._mix_formula(child, formula, key, kcal, note, user_id, now, "bottle", spot))
                    continue
                if batches:
                    # The batches' strength and mixing time go with the milk: pouring does not start a new day.
                    kcal, added = batches[0].get("kcal_per_oz"), 0.0
                made.append(self._pour_ahead(child, parsed, key, kcal, added, user_id, windows, now, "bottle", spot, f"The bottle for spot {spot} has no milk in it.", mixed_from=batches or None))
            return made

    def _check_sources(self, child: int, need: dict[int, float], now: datetime, made_ahead: str, batch_ok: bool = False) -> None:
        """The bags milk is about to be poured out of, into something made ahead: all checked before any is touched.
        `batch_ok`: a batch may be poured from too (into premade bottles; never into another batch)."""
        for bag_id, amount in need.items():
            bag = self.get(bag_id)
            if not bag or bag["child"] != child:
                raise MilkError(f"Bag {bag_id} is not in the stash.")
            code = bag["code"]
            if bag["kind"] == "batch" and not batch_ok:
                raise MilkError(f"Batch {code} is already mixed: it is not poured into another batch.")
            if bag["kind"] == "bottle":
                raise MilkError(made_ahead)
            name = item_name(bag)
            if bag["status"] != "stored":
                raise MilkError(f"{name} is {'already used up' if bag['status'] == 'used' else 'discarded'}.")
            if bag["location"] == "freezer":
                raise MilkError(f"{name} is in the freezer. Thaw it in the fridge first.")
            if self.parse_iso(bag["expires_at"]) <= now:
                raise MilkError(f"{name} is past its storage window. Discard it instead.")
            if amount > bag["remaining_ml"] + OVER_TOLERANCE_ML:
                raise MilkError(f"Only {describe_ml(bag['remaining_ml'])} is left in {item_name(bag, capital=False)}.")

    def _pour_ahead(self, child: int, parsed: list[tuple[int, float]], key: str | None, kcal: float | None, added: float, user_id: int | None, windows: dict | None, now: datetime, kind: str, spot: int | None, empty: str, mixed_from: list[dict] | None = None) -> dict:
        """One premade bottle or one batch, poured from checked bags inside the caller's transaction: the milk leaves
        the bags as `combined` uses (`into_bag` the new item), which is dated from its oldest milk and earliest thaw,
        and from now when formula goes in. `mixed_from` is the batch (or batches) a bottle is poured from: it was mixed
        then, so the bottle keeps the mixing time of the oldest of them and never outlives any of them."""
        sources = [(self.get(bag_id), amount) for bag_id, amount in parsed]
        pours = [(bag, round(min(amount, bag["remaining_ml"]), 2)) for bag, amount in sources if bag]  # type: ignore[index]
        pours = [(bag, ml) for bag, ml in pours if ml > 0]
        if not pours:
            raise MilkError(empty)
        pumped = min(self.parse_iso(bag["pumped_at"]) for bag, _ in pours)
        thawed_from = [self.parse_iso(bag["thawed_at"]) for bag, _ in pours if bag["thawed"] and bag.get("thawed_at")]
        thawed = any(bag["thawed"] for bag, _ in pours)
        thawed_at = min(thawed_from) if thawed_from else (pumped if thawed else None)
        volume = round(sum(ml for _, ml in pours) + added, 2)
        # As long as its soonest milk keeps: each bag by its own clock (fresh from its pump, thawed from its thaw).
        expires = min(
            # Milk already made ahead (a batch) keeps as long as the batch does: its own deadline says it all.
            self.parse_iso(bag["expires_at"])
            if bag.get("kind") in MADE_AHEAD
            else expiry_for(self.parse_iso(bag["pumped_at"]), "fridge", bool(bag["thawed"]), since=self.parse_iso(bag["thawed_at"]) if bag["thawed"] and bag.get("thawed_at") else None, windows=windows)
            for bag, _ in pours
        )
        mixed_at = None
        formula = any(bag["formula"] for bag, _ in pours)  # only ever poured from formula batches (make_bottles)
        if kcal is not None or formula:
            # Fortified (or formula): a day from mixing, never longer than its milk keeps. Poured from a batch, it was mixed when
            # the batch was.
            mixed_times = [self.parse_iso(b["mixed_at"]) for b in (mixed_from or []) if b.get("mixed_at")]
            mixed_at = min(mixed_times) if mixed_times else now
            expires = min(expires, mixed_at + FORTIFIED_WINDOW)
        code = self._fresh_code()
        notes = "From " + ", ".join(f"{describe_ml(ml)} of {item_name(bag, capital=False)}" for bag, ml in pours)
        if kcal is not None and not formula:
            notes += f"\nFortified to {_kcal_text(kcal)} kcal/oz"
        stamp = self.now_iso()
        cur = self.store.x(
            "INSERT INTO milk_bags (child, code, pumped_at, volume_ml, remaining_ml, location, thawed, thawed_at, expires_at, status, client_key, notes, created, created_by, kind, spot, kcal_per_oz, mixed_at, formula)"
            " VALUES (?,?,?,?,?,'fridge',?,?,?,'stored',?,?,?,?,?,?,?,?,?)",
            (child, code, _iso(pumped), volume, volume, 1 if thawed else 0, _iso(thawed_at) if thawed_at else None, _iso(expires), key, notes, stamp, user_id, kind, spot, kcal, _iso(mixed_at) if mixed_at else None, 1 if formula else None),
        )
        made_id = cur.lastrowid
        for bag, ml in pours:
            fresh = self.get(bag["id"])
            left = round(fresh["remaining_ml"] - ml, 2)  # type: ignore[index]
            self.store.x("INSERT INTO milk_uses (bag, feeding_id, amount_ml, kind, at, by_user, into_bag) VALUES (?,?,?,'combined',?,?,?)", (bag["id"], None, ml, stamp, user_id, made_id))
            if left < EMPTY_ML:
                self.store.x("UPDATE milk_bags SET remaining_ml=0, status='used', used_at=?, used_by=? WHERE id=?", (stamp, user_id, bag["id"]))
            else:
                self.store.x("UPDATE milk_bags SET remaining_ml=? WHERE id=?", (left, bag["id"]))
            self.sync_reminders(self.get(bag["id"]))  # type: ignore[arg-type]
        item = self.get(made_id)  # type: ignore[arg-type]
        self.sync_reminders(item)  # type: ignore[arg-type]
        return item  # type: ignore[return-value]

    def _mix_formula(self, child: int, ml: float, key: str | None, kcal: float | None, note: str, user_id: int | None, now: datetime, kind: str, spot: int | None) -> dict:
        """Formula mixed with water just now, inside the caller's transaction: a premade bottle or a batch of its own.
        Nothing is poured from the stash, so nothing goes back when it is undone."""
        stamp = self.now_iso()
        cur = self.store.x(
            "INSERT INTO milk_bags (child, code, pumped_at, volume_ml, remaining_ml, location, thawed, expires_at, status, client_key, notes, created, created_by, kind, spot, kcal_per_oz, mixed_at, formula)"
            " VALUES (?,?,?,?,?,'fridge',0,?,'stored',?,?,?,?,?,?,?,?,1)",
            (child, self._fresh_code(), _iso(now), ml, ml, _iso(now + FORTIFIED_WINDOW), key, note, stamp, user_id, kind, spot, kcal, _iso(now)),
        )
        item = self.get(cur.lastrowid)  # type: ignore[arg-type]
        self.sync_reminders(item)  # type: ignore[arg-type]
        return item  # type: ignore[return-value]

    @staticmethod
    def _same_again(made: dict, ml: float) -> None:
        """Sent again after a lost answer: the first one stands. With another amount typed since, that has to be said."""
        if abs(made["volume_ml"] - ml) > 2:
            raise MilkError(f"{item_name(made)} was already made, with {describe_ml(made['volume_ml'])}. Close this and look on the Stash tab; undo it there to make it another size.")

    def make_batch(self, child: int, data: dict, user_id: int | None, windows: dict | None = None) -> dict:
        """A batch mixed ahead in one container: {"takes": [{"bag", "amount_ml"}], "kcal_per_oz", "added_ml",
        "client_key"}. The milk leaves the bags now, like a premade bottle's; the batch is a stash item of its own
        (`kind` 'batch', in the fridge, no spot) that each feed pours from, the rest staying in it. Fortified, it
        keeps a day from now and is never frozen. Checked as a whole; a retry with the same key returns the batch.
        {"formula_ml", "kcal_per_oz", "client_key"} instead of takes is a batch of formula mixed with water."""
        formula = _formula_ml(data)
        if formula:
            key, kcal = _clean_client_key(data.get("client_key")), _clean_kcal(data.get("kcal_per_oz"))
            with self.store.atomic():
                existing = self.by_client_key(child, key) if key else None
                if existing:
                    self._same_again(existing, formula)
                return existing or self._mix_formula(child, formula, key, kcal, _mix_note(data), user_id, datetime.now(timezone.utc), "batch", None)
        takes = data.get("takes")
        if not isinstance(takes, list) or not takes:
            raise ValueError("missing: takes")
        parsed: list[tuple[int, float]] = []
        seen: set[int] = set()
        for t in takes:
            if not isinstance(t, dict):
                raise ValueError("missing: takes")
            try:
                bag_id = int(t.get("bag"))  # type: ignore[arg-type]
            except (TypeError, ValueError):
                raise ValueError("bad bag")
            if bag_id in seen:
                raise ValueError("a bag is listed twice")
            seen.add(bag_id)
            amount = _clean_take(t.get("amount_ml", 0))
            if amount > 0:
                parsed.append((bag_id, amount))
        if not parsed:
            raise MilkError("The batch has no milk in it.")
        kcal = _clean_kcal(data.get("kcal_per_oz"))
        added = 0.0
        if kcal is not None and data.get("added_ml") not in (None, ""):
            added = round(_number(data.get("added_ml")), 2)
            if not 0 <= added <= sum(ml for _, ml in parsed) * 0.5:
                raise ValueError("bad added_ml")
        key = _clean_client_key(data.get("client_key"))
        now = datetime.now(timezone.utc)
        with self.store.atomic():
            existing = self.by_client_key(child, key) if key else None
            if existing:
                self._same_again(existing, added + sum(ml for _, ml in parsed))
                return existing  # sent again: the milk already moved
            self._check_sources(child, dict(parsed), now, "A premade bottle is not poured into a batch. Undo the bottle first, and its milk is back on its bags.")
            return self._pour_ahead(child, parsed, key, kcal, added, user_id, windows, now, "batch", None, "The batch has no milk in it.")

    def move_bottle(self, bottle_id: int, spot) -> list[dict] | None:
        """A premade bottle moved to another fridge spot (the family rearranged the fridge). A bottle already in that
        spot takes this one's old spot, in one step, so two bottles never share a spot. Reminders are written again,
        since they name the spot. Returns the bottles that moved; None for a missing id."""
        if isinstance(spot, bool) or not isinstance(spot, (int, str)) or not str(spot).isdigit():
            raise ValueError("bad spot")
        spot = int(spot)
        if not 1 <= spot <= SPOTS:
            raise MilkError(f"The spots are numbered 1 to {SPOTS}.")
        with self.store.atomic():
            bottle = self.get(bottle_id)
            if not bottle:
                return None
            if bottle.get("kind") != "bottle" or bottle["status"] != "stored":
                raise MilkError("Only a premade bottle that is still in the fridge can change spots.")
            if bottle.get("spot") == spot:
                return [bottle]
            other = self.store.q("SELECT id FROM milk_bags WHERE child=? AND kind='bottle' AND status='stored' AND spot=? AND id<>?", (bottle["child"], spot, bottle_id))
            moved = [bottle_id]
            if other:
                self.store.x("UPDATE milk_bags SET spot=? WHERE id=?", (bottle.get("spot"), other[0]["id"]))
                moved.append(other[0]["id"])
            self.store.x("UPDATE milk_bags SET spot=? WHERE id=?", (spot, bottle_id))
            fresh = [self.get(i) for i in moved]
            for b in fresh:
                self.sync_reminders(b)  # type: ignore[arg-type]
            return fresh  # type: ignore[return-value]

    def unmake_bottle(self, bottle_id: int) -> list[dict] | None:
        """Undo a premade bottle that was not really made (or made from the wrong bags): every bag it was poured
        from gets its milk back (`_give_back`: the `combined` use goes, a bag the pour had emptied is stored
        again), and the bottle leaves the stash and frees its spot. Refused once any of it was fed or adjusted:
        that milk is gone, so the bottle is fed or discarded instead. Refused too once its time has run out, and
        when anything it was poured from has been discarded: an undo never makes milk good again and never loses
        it. A refusal changes nothing. Returns the bags as they are now."""
        with self.store.atomic():
            bottle = self.get(bottle_id)
            if not bottle:
                return None
            if bottle.get("kind") not in MADE_AHEAD:
                raise MilkError("Only a premade bottle or a batch can be undone this way.")
            name = item_name(bottle) if bottle.get("kind") == "batch" or bottle.get("spot") else "This bottle"
            if bottle["status"] != "stored":
                raise MilkError(f"{name} is already {'fed' if bottle['status'] == 'used' else 'discarded'}, so {'it cannot be undone' if bottle['formula'] else 'its milk cannot go back in the bags'}.")
            if self.store.q("SELECT 1 FROM milk_uses WHERE bag=? LIMIT 1", (bottle_id,)):
                if self.store.q("SELECT 1 FROM milk_uses WHERE bag=? AND kind='combined' LIMIT 1", (bottle_id,)):
                    raise MilkError(f"Premade bottles were poured from {item_name(bottle, capital=False)}. Undo those bottles first (their milk goes back in it), or feed or discard it.")
                raise MilkError(f"{name} was already fed from, so {'it cannot be undone' if bottle['formula'] else 'its milk cannot go back in the bags'}. Feed or discard it instead.")
            what = "batch" if bottle.get("kind") == "batch" else "bottle"
            # Past its time, it is not put back: its milk would be on the bags (or a newer batch) as good milk again,
            # formula and all. What can be true of it is a feed never logged, a wrong mixing time, or the sink.
            if self.parse_iso(bottle["expires_at"]) <= datetime.now(timezone.utc):
                ran_out = self.parse_iso(bottle["expires_at"]).astimezone(self.zone()).strftime("%a %-I:%M %p")
                raise MilkError(f"{name} ran out at {ran_out}, so its milk is not put back in the stash as good milk. If it was fed before then, log that feed with the time it happened; if not, discard the {what}.")
            pours = self.store.q("SELECT * FROM milk_uses WHERE into_bag=? AND kind='combined' ORDER BY id", (bottle_id,))
            # Every pour needs somewhere to go back to: milk given back to a container that was thrown away (or is
            # no longer on record) would leave the stash with the bottle, without a word.
            for use in pours:
                source = self.get(use["bag"])
                if not source or source["status"] == "discarded":
                    gone = f"{item_name(source, capital=False)} was discarded" if source else "what it was poured from is no longer on record"
                    raise MilkError(f"{name} cannot be undone: {gone}, so there is nothing to put its milk back into. Feed it or discard it instead.")
            for use in pours:
                self._give_back(use)
            self._delete_rows(bottle_id)
            return [b for b in (self.get(u["bag"]) for u in pours) if b]

    def delete(self, bag_id: int) -> bool:
        with self.store.atomic():
            return self._delete_rows(bag_id)

    def _delete_rows(self, bag_id: int) -> bool:
        """A bag and everything hanging off it; the caller holds the transaction."""
        self.store.x("DELETE FROM reminders WHERE tag=? AND (sent=0 OR skipped=1)", (f"milk:{bag_id}",))
        self.store.x("DELETE FROM milk_uses WHERE bag=?", (bag_id,))
        try:
            self.store.x("UPDATE milk_travel_labels SET bag_id=NULL, assigned_at=NULL WHERE bag_id=?", (bag_id,))
        except Exception:  # a database from before travel stickers
            pass
        return self.store.x("DELETE FROM milk_bags WHERE id=?", (bag_id,)).rowcount > 0

    # ---- reminders
    def sync_reminders(self, bag: dict) -> None:
        """Replace the unsent reminders for this bag: one 'expiring soon' and one 'expired' while stored.

        Only moments still ahead are scheduled. A bag entered late in its life (pumped days ago) gets no
        push for an "expiring soon" moment that has already passed, and one entered past its window gets
        none at all: the phone shows its state at entry, and a late push would only be noise."""
        tag = f"milk:{bag['id']}"
        self.store.x("DELETE FROM reminders WHERE tag=? AND sent=0", (tag,))
        if bag["status"] != "stored":
            return
        expires = self.parse_iso(bag["expires_at"])
        now = datetime.now(timezone.utc)
        volume = describe_ml(bag["remaining_ml"])  # what is still in it, which is what the push is about
        pumped = self.parse_iso(bag["pumped_at"]).astimezone(self.zone()).strftime("%a %b %-d, %-I:%M %p")
        where = {"room": "at room temperature", "fridge": "in the fridge", "freezer": "in the freezer"}[bag["location"]]
        soon_at = expires - LEAD[bag["location"]]
        until = expires.astimezone(self.zone()).strftime("%-I:%M %p")
        # A premade bottle is found by its spot, not its code.
        name = f"premade bottle {bag['spot']}" if bag.get("kind") == "bottle" and bag.get("spot") else f"batch {bag['code']}" if bag.get("kind") == "batch" else bag["code"]
        # Formula has no pump, and a title that says "milk" would send the family looking for a bag.
        what, came = ("Formula", "Mixed") if bag["formula"] else ("Milk", "Pumped")
        rows = []
        if bag["location"] == "room" and not bag["thawed"]:
            # Fresh milk kept out on purpose (a bottle due soon needs no warming): the useful push is the fridge
            # deadline, not "expiring". Moving the bag to the fridge in Bramble replaces both of these.
            # Out since the pump, or since it came out of the fridge (`out_at`): a bag moved out a day after pumping
            # was told "out since it was pumped, keeps 30 hours" (sweep 2026-10-27).
            moved = self.parse_iso(bag["out_at"]) if bag.get("out_at") else None
            since = moved or self.parse_iso(bag["pumped_at"])
            hours = round((expires - since).total_seconds() / 3600, 1)
            out = f"{hours:g} hour{'' if hours == 1 else 's'}"
            since_text = f"since {since.astimezone(self.zone()).strftime('%a %-I:%M %p')}" if moved else f"since it was pumped ({pumped})"
            if soon_at > now:
                rows.append((soon_at, f"Fridge the milk by {until} · {volume} ({name})", f"Out at room temperature {since_text}. It keeps {out} out: put it in the fridge or feed it by {until}, then tap Move to fridge in Bramble."))
            if expires > now:
                rows.append((expires, f"Milk out too long · {volume} ({name})", f"At room temperature {since_text}, past {out}. Discard it in Bramble."))
        else:
            if soon_at > now:
                rows.append((soon_at, f"{what} expiring soon · {volume} ({name})", f"{came} {pumped}, {where}. Good until {expires.astimezone(self.zone()).strftime('%a %-I:%M %p')}. Use it first."))
            if expires > now:
                rows.append((expires, f"{what} expired · {volume} ({name})", f"{came} {pumped}, {where}. Past its storage window: discard it in Bramble."))
        for at, title, body in rows:
            # One removed from the Inbox stays removed while the bag's deadline is the same (a pour from the bag
            # rewrites its reminders); a move to another place gives a new deadline and new reminders.
            # Nor one already sent for that moment: reminders that fall together go out as one push a few minutes
            # before the later bag's own moment, and a pour from that bag in between wrote its reminder again.
            if self.store.q("SELECT 1 FROM reminders WHERE tag=? AND at=? AND sent=1 LIMIT 1", (tag, _iso(at))):
                continue
            self.store.x(
                "INSERT INTO reminders (child, at, title, body, tag, source, sent, created) VALUES (?,?,?,?,?,'milk',0,?)",
                (bag["child"], _iso(at), title, body, tag, self.now_iso()),
            )


def _formula_ml(data: dict) -> float | None:
    """How much formula was mixed with water for this bottle or batch, or None when it is poured from the stash."""
    if data.get("formula_ml") in (None, ""):
        return None
    if data.get("takes"):
        raise MilkError("A container is formula or breast milk, not both. Fortified milk is made from the stash.")
    return _clean_ml(data["formula_ml"])


def _mix_note(data: dict) -> str:
    """What went into it, as the phone wrote it ("4 scoops of Bobbie in 240 mL of water")."""
    return " ".join(str(data.get("mix") or "").split())[:160]


def item_name(bag: dict, capital: bool = True) -> str:
    """How a stash item is called in a sentence: "Premade bottle 3", "Batch K7M2QP", "Bag K7M2QP"."""
    if bag.get("kind") == "bottle" and bag.get("spot"):
        name = f"premade bottle {bag['spot']}"
    elif bag.get("kind") == "batch":
        name = f"batch {bag['code']}"
    else:
        name = f"bag {bag['code']}"
    return name[0].upper() + name[1:] if capital else name


def describe_ml(ml: float) -> str:
    oz = ml / 29.5735
    return f"{round(ml)} mL ({oz:.1f} oz)"


# --------------------------------------------------------------------------- printing


class PrinterError(Exception):
    pass


NIIMBOT_WIDTH = {"b1": 384, "b18": 384, "b21": 384, "d11": 96, "d110": 96}


class Printer:
    """Direct label printing from the server, so no phone app is involved.

    BRAMBLE_PRINTER selects the backend:
      niimbot://bluetooth/AA:BB:CC:DD:EE:FF?model=b1&density=3  Niimbot B1/B21/D11 over the server's Bluetooth (niimprint)
      niimbot://usb?model=b1  or  niimbot://usb/dev/ttyACM0      the same printer on a USB cable to the server
      bridge://192.0.2.190:8110?token=SECRET                   forward to print_bridge.py on the Proxmox host (the LXC
                                                                  cannot open Bluetooth sockets; the host can)
      brother_ql://tcp/192.0.2.50?model=QL-810W&label=29x62    Brother QL over Wi-Fi/Ethernet (brother_ql + Pillow)
      zebra://192.0.2.2:9100?darkness=20&rotate=0               Zebra ZPL printer (GK420d, ZD series…) on its raw port,
                                                                  directly or through a print server. The label is sent as
                                                                  a native 203 dpi bitmap, so the size chosen in Settings
                                                                  › Milk labels is exactly what prints (Pillow only)
      file:///some/dir                                            writes PNGs to a folder (tests, or a CUPS hot folder)
    """

    KINDS = ("niimbot", "brother_ql", "bridge", "zebra", "file")
    # How many finished print jobs are kept for /print/job/<id>; the phone polls for a few seconds at most.
    JOBS_KEPT = 20
    # Through the AP1 print server the Zebra's ~HS answer takes 2–9 s to come back, and it only comes back on
    # the connection that wrote to the printer (measured 2026-10-06: a ~HS on its own connection right after a
    # print went unanswered three times; sent together with the ZPL it was answered). So the question rides
    # along with the label, the print socket stays open for CHECK_WINDOW, and "still printing" is asked again.
    CHECK_WINDOW = 10.0
    # A print server takes one raw-port connection at a time and refuses the next while it is busy (seen 2026-11-23:
    # twenty travel stickers sent back to back, the second refused because the first label's connection was still
    # open waiting for the printer's answer). So it is one label, one connection, one at a time: before a label
    # goes out, the label before it stops listening for its answer and closes its connection, and a connection
    # that is still refused (the print server finishing that job) is tried again for this long before it is reported.
    # 1.76.1/1.76.2 wrote the labels of a burst into the one connection already open instead; a slow or stopped
    # printer then had that connection closed under labels it had not taken yet, which lost them with every job
    # reading "sent" (found in review 2026-11-24, never seen on the real printer).
    BUSY_WAIT = 20.0
    BUSY_PAUSE = 0.4
    # Closing after a label: our side says it is done, then whatever the printer's side still sends is read for up
    # to this long. A close with an unread answer waiting is a reset, and a print server may drop what it has not
    # yet passed on to the printer when it gets one.
    CLOSE_DRAIN = 1.0
    # What a job says per backend when the backend has no printer state to report (file, bridge, niimbot, brother).
    SENT_DETAIL = {
        "file": "Saved as a file on the server (file:// printer); nothing was printed.",
        "bridge": "Handed to the print bridge on the Proxmox host, which printed it.",
        "niimbot": "The Niimbot accepted the label.",
        "brother_ql": "The Brother printer accepted the label.",
    }

    def __init__(self, spec: str | None, niimbot_factory=None, role: str = "companion", zebra_send=None, zebra_query=None, check_pause: float = 0.5):
        self.role = role  # "companion" (inside the LXC) or "bridge" (on the host next to the adapter): changes the hints
        self.spec = (spec or "").strip()
        # Not urlparse: "brother_ql" has an underscore, which is not a legal URL scheme character.
        self.kind = self.spec.split("://", 1)[0].lower() if "://" in self.spec else None
        self._niimbot_factory = niimbot_factory  # tests inject a fake (transport, client) builder
        self._zebra_send = zebra_send  # tests capture the ZPL instead of opening a socket
        self._zebra_query = zebra_query  # tests answer ~HS instead of the printer
        self._check_pause = check_pause  # between two "still printing" answers
        self._jobs: dict[int, dict] = {}
        self._jobs_lock = threading.Lock()
        self._next_job = 1
        self._checks: list[threading.Thread] = []
        self._public: tuple[float, dict] | None = None  # (monotonic time, answer) of public_status for a bridge
        self._public_lock = threading.Lock()
        # One label at a time. `_held` is the Zebra label whose answer is still being listened for: its connection,
        # an event that tells its check to stop, and one the check sets once the connection is closed.
        self._print_lock = threading.Lock()
        self._held: "tuple[ZebraLink, threading.Event, threading.Event] | None" = None

    # ---- print jobs: what each request did, so the phone can show it and the journal can answer "did it print?"
    def print_label(self, png: bytes, code: str | None = None, background: bool = True) -> dict:
        """print_png plus a job record and an INFO line (backend, bag code, result, duration; never the image).

        On a Zebra the job then listens for the printer's own answer (~HS) in the background and updates
        itself; `background=False` does that inline (tests). Other backends have no state to ask for: their
        job is final at once with a plain-language note of what "sent" means there."""
        bag = code if isinstance(code, str) and 0 < len(code) <= 12 and code.isalnum() else None
        started = time.monotonic()
        try:
            # One label at a time: two phones (or twenty stickers) never interleave on the printer's line.
            with self._print_lock:
                self._release_line()
                result, link = self._print(png)
                held = (link, threading.Event(), threading.Event()) if link else None
                self._held = held
        except PrinterError as exc:
            log.warning("print failed: backend=%s bag=%s after %dms: %s", self.kind, bag or "-", (time.monotonic() - started) * 1000, exc)
            raise
        ms = int((time.monotonic() - started) * 1000)
        checking = self.kind == "zebra"
        job = {
            "id": 0,
            "backend": self.kind,
            "bag": bag,
            "state": "sent",
            "checking": checking,
            "detail": "Sent to the Zebra. Waiting for the printer to answer…" if checking else self.SENT_DETAIL.get(self.kind or "", "The printer accepted the label."),
            "sent_at": _iso(datetime.now(timezone.utc)),
            "checked_at": None,
        }
        with self._jobs_lock:
            job["id"] = self._next_job
            self._next_job += 1
            self._jobs[job["id"]] = job
            for old in sorted(self._jobs)[: -self.JOBS_KEPT]:
                del self._jobs[old]
        log.info("print job %d: backend=%s bag=%s result=%s in %dms", job["id"], self.kind, bag or "-", result.get("printed"), ms)
        if checking:
            if background:
                t = threading.Thread(target=self._check_zebra, args=(job["id"], held), name=f"zebra-check-{job['id']}", daemon=True)
                self._checks = [c for c in self._checks if c.is_alive()] + [t]
                t.start()
            else:
                self._check_zebra(job["id"], held)
        return {**result, "job": self.job(job["id"])}

    def job(self, job_id: int) -> dict | None:
        with self._jobs_lock:
            job = self._jobs.get(job_id)
            return dict(job) if job else None

    def wait_for_checks(self, timeout: float) -> None:
        """Tests: block until the background printer checks have finished."""
        for t in list(self._checks):
            t.join(timeout)

    def _update_job(self, job_id: int, **changes) -> None:
        with self._jobs_lock:
            if job_id in self._jobs:
                self._jobs[job_id].update(changes)

    def _release_line(self) -> None:
        """Before the next label: the label before it stops listening for its answer and closes its connection.

        Called under `_print_lock`. The check thread does the closing (it is the one reading); if it has not let go
        after the drain and a few seconds more, the connection is closed here so the port is never held for good."""
        held, self._held = self._held, None
        if not held:
            return
        link, stop, done = held
        stop.set()
        if not done.wait(self.CLOSE_DRAIN + 5.0):
            link.close()

    def _check_zebra(self, job_id: int, held: "tuple[ZebraLink, threading.Event, threading.Event] | None" = None) -> None:
        """Read the Zebra's ~HS answer on the print socket until it is no longer busy or the window is up.

        `held` is this label's connection with its two events. When the next label is waiting to go out, `stop` is
        set: this check ends there, says so on its job, closes the connection and sets `done`."""
        link, stop, done = held if held else (None, None, None)
        stopped = lambda: stop is not None and stop.is_set()  # noqa: E731
        state, fields = "no_answer", None
        try:
            try:
                _, addr, port = self._zebra_addr()
            except PrinterError:  # the label went out, so the address parsed; never let the check thread die on it
                return
            deadline = time.monotonic() + self.CHECK_WINDOW
            asked = link is not None  # the first ~HS went out together with the label
            answered = False
            while True:
                wait = max(0.5, deadline - time.monotonic())
                raw = b""
                try:
                    if self._zebra_query:
                        raw = self._zebra_query(addr, port, b"~HS", wait)
                    elif link is not None and not stopped():
                        if not asked:
                            link.send(b"~HS")
                        raw = link.read(wait, stop=stopped)
                except OSError as exc:
                    log.warning("print job %d: status check failed: %s", job_id, exc)
                asked = False
                fields = parse_host_status(raw) if raw else None
                if fields is None and stopped():
                    # The next label is waiting for the line. What the printer last said (if anything) stands.
                    if answered:
                        self._update_job(job_id, checking=False)
                    else:
                        state = "sent"
                        self._update_job(job_id, state=state, detail=FOLLOWED_DETAIL, checking=False, checked_at=_iso(datetime.now(timezone.utc)))
                    break
                state, detail = describe_host_status(fields) if fields else ("no_answer", NO_ANSWER_DETAIL)
                answered = fields is not None
                again = state == "busy" and time.monotonic() < deadline and not stopped()
                self._update_job(job_id, state=state, detail=detail, checking=again, checked_at=_iso(datetime.now(timezone.utc)))
                if not again:
                    break
                if stop is not None:
                    stop.wait(self._check_pause)
                else:
                    time.sleep(self._check_pause)
        finally:
            if link:
                link.finish(self.CLOSE_DRAIN)
            if done is not None:
                done.set()
        log.info("print job %d: Zebra answered %s%s", job_id, state, f" ({fields['raw']})" if fields else "")

    @property
    def configured(self) -> bool:
        return self.kind in self.KINDS

    def _zebra_addr(self) -> tuple[str, str, int]:
        """(host as written, address, port) of a zebra:// spec. A typo is a printer problem in plain words."""
        host, _, _ = self._opts()
        if not host:
            raise PrinterError("zebra:// needs the printer's address, e.g. zebra://<printer-ip>:9100.")
        addr, _, port = host.partition(":")
        try:
            number = int(port) if port else 9100
        except ValueError:
            number = 0
        if not addr or not 0 < number < 65536:
            raise PrinterError(f"BRAMBLE_PRINTER zebra port {port!r} is not a port number (usually 9100), e.g. zebra://<printer-ip>:9100.")
        return host, addr, number

    def _opts(self) -> tuple[str, str, dict]:
        """(transport, target, options) from the spec, e.g. niimbot://bluetooth/AA:..?model=b1 → ("bluetooth", "AA:..", {...})."""
        rest = self.spec.split("://", 1)[1] if "://" in self.spec else ""
        u = urlparse("bq://" + rest)
        opts = {k: v[-1] for k, v in parse_qs(u.query).items()}
        return u.netloc, u.path.lstrip("/"), opts

    def status(self) -> dict:
        if not self.configured:
            if self.role == "bridge":
                detail = "No printer set on the print bridge yet. On the Proxmox host: pair the Niimbot with bluetoothctl, then set BRAMBLE_PRINTER=niimbot://bluetooth/<MAC>?model=b1 in /opt/bramble-bridge/data/env and restart bramble-print-bridge."
            else:
                detail = "No printer set yet. An admin sets it in Settings › Milk labels & printer, or on the server with BRAMBLE_PRINTER (zebra://<ip>:9100, brother_ql://tcp/<ip>?model=QL-810W&label=29x62, bridge://<host>:8110?token=…)."
            return {"configured": False, "kind": None, "detail": detail}
        detail = None
        if self.kind == "zebra":
            try:
                self._zebra_addr()
            except PrinterError as exc:
                detail = str(exc)
            else:
                try:
                    import PIL  # type: ignore  # noqa: F401
                except Exception as exc:  # pragma: no cover
                    detail = f"Pillow not installed on the server ({exc}). Re-run install.sh."
        if self.kind == "brother_ql":
            try:
                import brother_ql  # type: ignore  # noqa: F401
                import PIL  # type: ignore  # noqa: F401
            except Exception as exc:  # pragma: no cover
                detail = f"brother_ql/Pillow not installed on the server ({exc}). Re-run install.sh."
        if self.kind == "bridge":
            try:
                remote = self._bridge_request("GET", "/status")
            except PrinterError as exc:
                return {"configured": False, "kind": "bridge", "detail": str(exc), "target": self.spec.split("?")[0]}
            return {"configured": bool(remote.get("configured")), "kind": "bridge", "detail": remote.get("detail"), "target": f"{self.spec.split('?')[0]} → {remote.get('target') or remote.get('kind') or 'no printer set on the bridge'}"}
        if self.kind == "niimbot" and self._niimbot_factory is None:
            transport, _, opts = self._opts()
            try:
                import niimbot_proto  # noqa: F401
                import PIL  # type: ignore  # noqa: F401
            except Exception as exc:  # pragma: no cover
                detail = f"Niimbot driver/Pillow not installed on the server ({exc}). Re-run install.sh."
            if detail is None and transport not in ("bluetooth", "usb"):
                detail = "niimbot:// needs bluetooth/<MAC> or usb[/dev/tty…]."
            if detail is None and opts.get("model", "b1").lower() not in NIIMBOT_WIDTH:
                detail = f"Unknown Niimbot model {opts.get('model')!r}; one of {', '.join(NIIMBOT_WIDTH)}."
            if detail is None and transport == "bluetooth":
                adapters = os.listdir("/sys/class/bluetooth") if os.path.isdir("/sys/class/bluetooth") else []
                if not adapters:
                    detail = "No Bluetooth adapter is visible to the companion (no /sys/class/bluetooth/hci*)."
        return {"configured": detail is None, "kind": self.kind, "detail": detail, "target": self.spec.split("?")[0]}

    # The unauthenticated /health shows this; a bridge is asked at most this often from it.
    PUBLIC_STATUS_TTL = 60.0

    def public_status(self) -> dict:
        """What the public /health may show: configured, kind and a detail with no address or target in it.

        A bridge:// printer is a request to the Proxmox host, so it is cached for PUBLIC_STATUS_TTL; anyone
        reaching /health would otherwise make the companion call the host (6 s each while it is down)."""
        if self.kind != "bridge":
            full = self.status()
            return {"configured": full["configured"], "kind": full["kind"], "detail": full["detail"]}
        with self._public_lock:
            now = time.monotonic()
            if self._public and now - self._public[0] < self.PUBLIC_STATUS_TTL:
                return dict(self._public[1])
            try:
                remote = self._bridge_request("GET", "/status")
                answer = {"configured": bool(remote.get("configured")), "kind": "bridge", "detail": remote.get("detail")}
            except PrinterError:
                answer = {"configured": False, "kind": "bridge", "detail": "The print bridge is not reachable. Is bramble-print-bridge running on the Proxmox host?"}
            self._public = (now, answer)
            return dict(answer)

    def print_png(self, png: bytes) -> dict:
        with self._print_lock:
            self._release_line()
            result, link = self._print(png)
            if link:
                link.finish(self.CLOSE_DRAIN)
        return result

    def _print(self, png: bytes) -> "tuple[dict, ZebraLink | None]":
        """One label out; on a Zebra also the still-open print socket, which carries the printer's answer.

        The caller holds `_print_lock` and has called `_release_line`, so no other connection of ours is open."""
        if not self.configured:
            raise PrinterError(self.status()["detail"])
        if self.kind == "file":
            directory = urlparse(self.spec).path or "."  # file:///dir parses fine
            os.makedirs(directory, exist_ok=True)
            name = os.path.join(directory, f"label-{datetime.now().strftime('%Y%m%d-%H%M%S-%f')}.png")
            with open(name, "wb") as fh:
                fh.write(png)
            return {"ok": True, "printed": name}, None
        if self.kind == "niimbot":
            return self._niimbot(png), None
        if self.kind == "bridge":
            return self._bridge_request("POST", "/print", {"png": base64.b64encode(png).decode()}), None
        if self.kind == "zebra":
            return self._zebra(png)
        return self._brother(png), None

    def _zebra(self, png: bytes) -> "tuple[dict, ZebraLink | None]":
        """ZPL printer on its raw port. The PNG is already at the printer's 203 dpi, so one pixel is one dot."""
        host, addr, port = self._zebra_addr()
        _, _, opts = self._opts()
        try:
            from PIL import Image  # type: ignore
        except Exception as exc:
            raise PrinterError(f"Pillow not installed on the server ({exc}).")
        rotate = _opt_int(opts, "rotate", 0)
        darkness = _opt_int(opts, "darkness", None)
        image = _open_label(Image, png, "L")
        if rotate:
            image = image.rotate(-rotate, expand=True)
        zpl = zebra_label(image, darkness=darkness)
        link = None
        try:
            if self._zebra_send:
                self._zebra_send(addr, port, zpl)
            else:
                link = self._open_line(addr, port)
        except ConnectionRefusedError:
            raise PrinterError(
                f"Could not reach the Zebra at {host}: its print server refused the connection for {self.BUSY_WAIT:g} seconds. "
                "It takes one job at a time, so another label or another computer may be printing. Try again in a moment; if it keeps happening, check that the printer is on."
            )
        except OSError as exc:
            raise PrinterError(f"Could not reach the Zebra at {host}: {exc}. Is it on and on the network?")
        if link:
            try:
                # The host-status question goes out with the label on the same socket: through a print server
                # the printer's answer only comes back to the connection that wrote (see CHECK_WINDOW).
                # ~PS first: a paused printer (after a jam, a head-open or a calibration) resumes on its own
                # instead of asking the owner to find the feed button.
                link.send(b"~PS" + zpl + b"~HS")
            except OSError as exc:
                # Never sent again by itself: part of this label is already with the printer, and a second copy
                # behind half a first one prints rubbish.
                link.close()
                raise PrinterError(
                    f"The Zebra at {host} stopped taking the label part-way ({exc}). Check the printer (labels loaded, lid closed, not paused), "
                    "then print it again; if a label then comes out wrong, switch the printer off and on."
                )
        return {"ok": True, "printed": f"zebra {host}", "width": image.width, "height": image.height}, link

    def _open_line(self, addr: str, port: int) -> "ZebraLink":
        """A new connection to the printer; a refusal (the print server is still busy with a job) is tried again for BUSY_WAIT."""
        until = time.monotonic() + self.BUSY_WAIT
        while True:
            try:
                return ZebraLink(addr, port)
            except ConnectionRefusedError:
                if time.monotonic() >= until:
                    raise
                time.sleep(self.BUSY_PAUSE)

    def _bridge_request(self, method: str, path: str, body: dict | None = None) -> dict:
        """Talk to print_bridge.py (same Printer class, running where the Bluetooth adapter is)."""
        import urllib.error
        import urllib.request

        host, _, opts = self._opts()
        token = opts.get("token", "")
        if not host:
            raise PrinterError("bridge:// needs host:port.")
        req = urllib.request.Request(f"http://{host}{path}", data=json.dumps(body).encode() if body is not None else None, method=method)
        req.add_header("Authorization", f"Bearer {token}")
        req.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(req, timeout=60 if method == "POST" else 6) as res:
                return json.loads(res.read().decode() or "{}")
        except urllib.error.HTTPError as exc:
            try:
                detail = json.loads(exc.read().decode()).get("detail")
            except Exception:
                detail = None
            raise PrinterError(detail or f"Print bridge answered {exc.code}.")
        except (urllib.error.URLError, OSError, ValueError) as exc:
            raise PrinterError(f"Print bridge at {host} is not reachable ({getattr(exc, 'reason', exc)}). Is bramble-print-bridge running on the Proxmox host?")

    def _niimbot(self, png: bytes) -> dict:
        """Niimbot B1-class printer over RFCOMM Bluetooth or USB serial, via the open-source niimprint protocol."""
        transport_kind, target, opts = self._opts()
        model = opts.get("model", "b1").lower()
        density = max(1, min(5, _opt_int(opts, "density", 3) or 3))
        if model in ("b18", "d11", "d110"):
            density = min(density, 3)
        rotate = _opt_int(opts, "rotate", 0)
        max_w = NIIMBOT_WIDTH.get(model)
        if not max_w:
            raise PrinterError(f"Unknown Niimbot model {model!r}.")
        try:
            from PIL import Image  # type: ignore
        except Exception as exc:
            raise PrinterError(f"Pillow not installed on the server ({exc}).")
        image = _open_label(Image, png, "L")
        if rotate:
            image = image.rotate(-rotate, expand=True)
        # The head is 384 dots (48 mm) on a B1: a 50 × 30 label renders 400 px wide, so scale to fit,
        # then hard-threshold to pure black and white; thermal heads print no greys.
        if image.width > max_w:
            image = image.resize((max_w, max(1, round(image.height * max_w / image.width))), Image.LANCZOS)
        image = image.point(lambda p: 0 if p < 160 else 255, mode="L").convert("1")
        try:
            if self._niimbot_factory:
                client = self._niimbot_factory(transport_kind, target)
            else:
                from niimbot_proto import BluetoothTransport, PrinterClient, SerialTransport

                transport = BluetoothTransport(target.upper()) if transport_kind == "bluetooth" else SerialTransport(port=target or "auto")
                client = PrinterClient(transport)
            client.print_image(image, density=density)
        except PrinterError:
            raise
        except OSError as exc:
            where = f"Bluetooth {target.upper()}" if transport_kind == "bluetooth" else f"USB {target or 'auto'}"
            raise PrinterError(f"Could not reach the Niimbot over {where}: {exc}. Is it on, paired with the server, and in range?")
        except Exception as exc:
            raise PrinterError(f"Niimbot print failed: {exc}")
        return {"ok": True, "printed": f"niimbot {model} via {transport_kind} {target}".strip(), "model": model, "width": image.width, "height": image.height, "density": density}

    def _brother(self, png: bytes) -> dict:
        # Re-parse under a legal scheme name so netloc/path/query come out right.
        u = urlparse("bq://" + self.spec.split("://", 1)[1])
        opts = {k: v[-1] for k, v in parse_qs(u.query).items()}
        model = opts.get("model", "QL-810W")
        label = opts.get("label", "29x62")
        # brother_ql://tcp/192.0.2.50:9100 → backend "network", identifier "tcp://192.0.2.50:9100"
        transport = u.netloc or "tcp"
        target = u.path.lstrip("/")
        identifier = f"{transport}://{target}" if transport in ("tcp", "usb") else target
        try:
            from PIL import Image  # type: ignore
            from brother_ql.backends.helpers import send  # type: ignore
            from brother_ql.conversion import convert  # type: ignore
            from brother_ql.raster import BrotherQLRaster  # type: ignore
        except Exception as exc:
            raise PrinterError(f"brother_ql/Pillow not installed on the server ({exc}).")
        try:
            image = _open_label(Image, png, "RGB")
            qlr = BrotherQLRaster(model)
            qlr.exception_on_warning = True
            instructions = convert(qlr=qlr, images=[image], label=label, rotate="auto", threshold=70.0, dither=False, compress=False, red=False, dpi_600=False, hq=True, cut=True)
            send(instructions=instructions, printer_identifier=identifier, backend_identifier="network" if transport == "tcp" else "pyusb", blocking=True)
        except PrinterError:
            raise
        except Exception as exc:
            raise PrinterError(f"Printer {identifier} refused the label: {exc}")
        return {"ok": True, "printed": identifier, "model": model, "label": label}


class ZebraLink:
    """One raw-port connection for one label: the label out, then the printer's ~HS answer back on the same socket.

    One thread uses it at a time: the label is sent, then its check reads until it has the answer or is told to stop."""

    # How long a send may wait on a printer that is taking data slowly (its buffer is full, or it has stopped).
    SEND_WINDOW = 30.0

    def __init__(self, addr: str, port: int):
        import socket

        self.sock = socket.create_connection((addr, port), timeout=10)
        self.sock.settimeout(0.5)
        self.buf = b""
        self.closed = False

    def send(self, data: bytes) -> None:
        """All of `data`, waiting through short stalls; socket.timeout when the printer takes none of it for too long."""
        import socket

        end = time.monotonic() + self.SEND_WINDOW
        view = memoryview(data)
        while len(view):
            try:
                sent = self.sock.send(view)
            except socket.timeout:
                if time.monotonic() >= end:
                    raise
                continue
            view = view[sent:]

    def ask(self, wait: float) -> bytes:
        """~HS, then its answer."""
        self.send(b"~HS")
        return self.read(wait)

    def read(self, wait: float, stop=None) -> bytes:
        """The first complete three-line ~HS reply within `wait` seconds, else b"". `stop()` true ends the wait early."""
        import select
        import socket

        end = time.monotonic() + wait
        while self.buf.count(b"\x03") < 3 and time.monotonic() < end and not self.closed and not (stop and stop()):
            try:
                readable, _, _ = select.select([self.sock], [], [], 0.25)
                if not readable:
                    continue
                chunk = self.sock.recv(4096)
            except socket.timeout:
                continue
            except (OSError, ValueError):  # closed under us
                self.closed = True
                break
            if not chunk:
                self.closed = True  # the printer's side hung up
                break
            self.buf += chunk
        parts = self.buf.split(b"\x03")
        if len(parts) < 4:
            return b""
        self.buf = b"\x03".join(parts[3:])  # a later reply, if one is already queued, is read next time
        return b"\x03".join(parts[:3]) + b"\x03"

    def finish(self, drain: float) -> None:
        """Close politely after a label: say we are done sending, read what still comes for up to `drain`, close.

        A plain close with an answer waiting unread makes the kernel send a reset instead; the label's bytes have
        all been handed over by then, but a print server that gets a reset may not pass the rest on."""
        import select
        import socket

        if self.closed:
            self.close()
            return
        try:
            self.sock.shutdown(socket.SHUT_WR)
            end = time.monotonic() + drain
            while time.monotonic() < end:
                readable, _, _ = select.select([self.sock], [], [], max(0.0, min(0.25, end - time.monotonic())))
                if not readable:
                    continue
                try:
                    if not self.sock.recv(4096):
                        break  # the printer's side closed too: a clean end
                except socket.timeout:
                    continue
        except (OSError, ValueError):
            pass
        self.close()

    def close(self) -> None:
        self.closed = True
        try:
            self.sock.close()
        except OSError:
            pass


def zebra_label(image, darkness: int | None = None) -> bytes:
    """One label as ZPL: ^PW/^LL from the image, the pixels as an uncompressed ^GFA bitmap (1 bit = black)."""
    width, height = image.size
    # Thermal heads print no greys: hard threshold, black pixels become 1 bits (PIL's "1" mode stores white as 1).
    bits = image.point(lambda p: 255 if p < 160 else 0, mode="L").convert("1")
    bytes_per_row = (width + 7) // 8
    data = bits.tobytes()  # rows padded to whole bytes with 0 bits, exactly what ^GF wants
    total = bytes_per_row * height
    head = [b"^XA", b"^CI28", b"^PW%d" % width, b"^LL%d" % height, b"^LH0,0"]
    if darkness is not None:
        head.append(b"~SD%02d" % max(0, min(30, darkness)))
    body = b"^FO0,0^GFA,%d,%d,%d,%s^FS" % (total, total, bytes_per_row, data.hex().upper().encode())
    return b"".join(head) + body + b"^PQ1^XZ"


FOLLOWED_DETAIL = "Sent to the Zebra. The next label followed before the printer answered for this one."
NO_ANSWER_DETAIL = "The printer did not answer within a few seconds, which happens through the print server. The label usually prints anyway."

# Plain language for what the Zebra said about itself, by the state it is in. Nothing here claims "printed":
# ~HS reports the printer's condition and what is in its buffer, not that paper came out.
HOST_STATUS_DETAIL = {
    "head_open": "The printer answered: its lid is open. Close it and the label prints.",
    "paper_out": "The printer answered: out of labels. It prints this label as soon as new labels are loaded.",
    "paused": "The printer answered: paused, and did not resume on its own. Press the round feed button on top of the Zebra once.",
    "temperature": "The printer answered: its print head is too hot or too cold. It prints when it has settled.",
    "busy": "The printer answered: it has the label and is printing it.",
    "ready": "The printer answered: done, nothing left to print. The label should be out.",
}


def parse_host_status(raw: bytes) -> dict | None:
    """The Zebra ~HS reply (ZPL manual: three STX…ETX lines) → the flags that matter here, or None if unusable."""
    lines = [part.split(b"\x03", 1)[0] for part in raw.split(b"\x02")[1:]]
    if len(lines) < 2:
        return None
    try:
        first = [int(v) for v in lines[0].decode("ascii").split(",")]
        second = [int(v) for v in lines[1].decode("ascii").split(",")]
    except (UnicodeDecodeError, ValueError):
        return None
    if len(first) < 12 or len(second) < 9:
        return None
    return {
        "paper_out": first[1] == 1,
        "paused": first[2] == 1,
        "buffered": first[4],  # formats waiting in the receive buffer
        "buffer_full": first[5] == 1,
        "temperature": first[10] == 1 or first[11] == 1,
        "head_open": second[2] == 1,
        "remaining": second[8],  # labels left in the current batch
        "raw": ",".join(str(v) for v in first[:12]) + " / " + ",".join(str(v) for v in second[:9]),
    }


def describe_host_status(fields: dict) -> tuple[str, str]:
    """(state, plain-language detail) for a parsed ~HS reply; the first problem that stops printing wins."""
    for state in ("head_open", "paper_out", "paused", "temperature"):
        if fields[state]:
            return state, HOST_STATUS_DETAIL[state]
    if fields["buffered"] or fields["remaining"] or fields["buffer_full"]:
        return "busy", HOST_STATUS_DETAIL["busy"]
    return "ready", HOST_STATUS_DETAIL["ready"]


def _opt_int(opts: dict, key: str, default):
    """A numeric option from BRAMBLE_PRINTER; a typo there is the server's problem, not the phone's."""
    raw = opts.get(key)
    if raw in (None, ""):
        return default
    try:
        return int(raw)
    except ValueError:
        raise PrinterError(f"BRAMBLE_PRINTER option {key}={raw!r} is not a whole number.")


def _open_label(Image, png: bytes, mode: str):
    """The label image, or a printer error the phone can show (a corrupt PNG is not an internal error)."""
    try:
        return Image.open(io.BytesIO(png)).convert(mode)
    except Exception as exc:  # noqa: BLE001 - Pillow raises its own families for bad data
        raise PrinterError(f"The label image could not be read ({exc.__class__.__name__}).")


def decode_png_field(data: dict) -> bytes:
    raw = str(data.get("png") or "")
    if raw.startswith("data:"):
        raw = raw.split(",", 1)[-1]
    try:
        png = base64.b64decode(raw, validate=True)
    except Exception:
        raise ValueError("missing: png")
    if not png.startswith(b"\x89PNG") or len(png) > 4 * 1024 * 1024:
        raise ValueError("missing: png")
    return png
