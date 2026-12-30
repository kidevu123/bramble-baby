"""One way to save an entry, safe to repeat.

A phone writes every new entry to its own storage first and then sends it here with a key it made up. The entry,
the milk it came from (or the bag it filled) and the timer it ends are saved as one step, and the key is remembered:
the same key sent again (the reply was lost, the phone was closed) answers with the entry already made, brings it up
to date when the phone has changed it since, and never makes a second one.

  PUT    /entries/<key>  {kind, body, takes?, at?, bag?, timer?, late?, force?}
  DELETE /entries/<key>  the phone took the entry back

`late` marks an entry that waited on the phone. The feed or diaper happened whatever the stash says by now, so an
entry sent late is saved and what could not follow comes back as `note`; sent at once, a refusal changes nothing at all
and the person is still looking at the sheet. A late feed or medicine close to one somebody else logged is held back
(409) until a person says whether it is the same one.
"""
from __future__ import annotations

import hashlib
import http.client
import json
import logging
import re
import threading
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

import milk as milk_mod

log = logging.getLogger("bramble.entries")

SCHEMA = """
CREATE TABLE IF NOT EXISTS entries_sent (
  key TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  child INTEGER NOT NULL,
  state TEXT NOT NULL,          -- started: asked for, outcome unknown; saved: the entry exists; done: the stash too; cancelled
  entry_id INTEGER,
  sent TEXT NOT NULL DEFAULT '{}',   -- the body as it went to Baby Buddy, to find it again when the outcome is unknown
  digest TEXT NOT NULL DEFAULT '',
  note TEXT,
  milk TEXT NOT NULL DEFAULT '',     -- its takes and bag as they were last carried out, to send on only what changed since
  updated TEXT NOT NULL
);
"""

# Kinds are Baby Buddy's own names for its lists; the last three live in the companion's database.
BABYBUDDY = ("sleep", "feedings", "changes", "pumping", "tummy-times", "temperature", "medication", "notes", "weight", "height", "head-circumference")
OWN = ("activities", "milestones", "contractions")
SPANS = ("sleep", "feedings", "pumping", "tummy-times")
DATED = ("weight", "height", "head-circumference")
KEY = re.compile(r"^[A-Za-z0-9-]{8,64}$")
# A phone's clock may run a little ahead, and Baby Buddy refuses anything in the future: this much is taken as "now".
CLOCK_AHEAD = timedelta(minutes=5)
# A late feed or medicine this close to one somebody else logged is asked about before it is saved.
TWIN_WITHIN = timedelta(minutes=15)
KEEP = timedelta(days=120)


class Refused(Exception):
    """An answer for the phone: nothing (more) was saved."""

    def __init__(self, status: int, body: object):
        super().__init__(str(body))
        self.status, self.body = status, body


class Unreachable(Exception):
    """Baby Buddy did not answer, so whether it saved is not known: the phone keeps the entry and asks again."""


def _caregiver(tags) -> str | None:
    return next((t[len("caregiver:"):].lower() for t in tags or [] if isinstance(t, str) and t.startswith("caregiver:")), None)


class Entries:
    def __init__(self, store, milk, url: str, host_header: str | None, parse_iso, now_iso):
        self.store, self.milk, self.url, self.host_header = store, milk, url.rstrip("/"), host_header
        self.parse_iso, self.now_iso = parse_iso, now_iso
        # One entry at a time for the household: the same key can arrive twice at once (a retry beside a slow first try).
        self.lock = threading.Lock()
        store.conn.executescript(SCHEMA)
        if "milk" not in {r["name"] for r in store.q("PRAGMA table_info(entries_sent)")}:  # made before 1.12.0
            store.x("ALTER TABLE entries_sent ADD COLUMN milk TEXT NOT NULL DEFAULT ''")
        store.x("DELETE FROM entries_sent WHERE updated < ?", ((datetime.now(timezone.utc) - KEEP).isoformat(timespec="seconds"),))

    # ---- routes
    def http(self, method: str, parts: list[str], data: dict, user_id: int, token: str, windows: dict | None):
        if len(parts) != 2 or not KEY.match(parts[1]):
            return 404, {"detail": "Not found."}
        try:
            with self.lock:
                if method == "PUT":
                    return 200, self._save(parts[1], data, user_id, token, windows)
                if method == "DELETE":
                    self._cancel(parts[1], user_id, token)
                    return 204, None
        except Refused as exc:
            return exc.status, exc.body
        except Unreachable as exc:
            return 503, {"detail": f"Baby Buddy is not reachable from the companion service ({exc})."}
        return 405, {"detail": "Method not allowed."}

    # ---- saving
    def _save(self, key: str, data: dict, user_id: int, token: str, windows: dict | None) -> dict:
        kind, body = data.get("kind"), data.get("body")
        if kind not in BABYBUDDY + OWN or not isinstance(body, dict) or body.get("child") in (None, ""):
            raise Refused(400, {"detail": "missing: kind, body with a child"})
        takes, bag, timer = data.get("takes"), data.get("bag"), data.get("timer")
        if (takes is not None and not isinstance(takes, list)) or (bag is not None and not isinstance(bag, dict)):
            raise Refused(400, {"detail": "missing: takes (a list), bag (an object)"})
        late, force = data.get("late") is True, data.get("force") is True
        child = int(body["child"])
        body = {k: v for k, v in body.items() if k not in ("id", "timer")}
        digest = hashlib.sha256(json.dumps([kind, body, takes, data.get("at"), bag], sort_keys=True).encode()).hexdigest()
        row = self._row(key)
        if row and row["state"] == "cancelled":
            raise Refused(410, {"detail": "This entry was taken back."})
        if row and row["kind"] != kind:
            raise Refused(400, {"detail": "This key belongs to another kind of entry."})

        entry, made = None, False
        # What the phone asked for the last time it all went through. Only what differs from it is a change of this
        # phone's: the rest may have been corrected on the other one since, and is left as it stands.
        before = json.loads(row["milk"]) if row and row["state"] == "done" and row["milk"] else None
        unfinished = not row or row["state"] != "done"
        if row and row["entry_id"] is None:
            # Asked for before and never answered: it may be there. Look before making another.
            entry = self._find(token, kind, child, json.loads(row["sent"]))
            if entry:
                self._note(key, state="saved", entry_id=entry["id"])
                row = self._row(key)
        if row and row["entry_id"] is not None:
            if digest == row["digest"] and row["state"] == "done":
                # Null when somebody has deleted it since: it was saved, and it is not made again.
                return {"entry": entry or self._get(token, kind, row["entry_id"]), "bag": self._bag_of(kind, child, row["entry_id"]), "note": row["note"]}
            sent, old = self._clamp(body), json.loads(row["sent"])
            changes = {k: v for k, v in sent.items() if k not in old or not self._same(k, old[k], v)} if digest != row["digest"] else {}
            entry = self._change(token, kind, row["entry_id"], changes) if changes else entry or self._get(token, kind, row["entry_id"])
            self._note(key, sent=json.dumps(sent))
            if entry is None:
                self._note(key, state="done", digest=digest)
                return {"entry": None, "bag": None, "note": None}
        else:
            if late and not force:
                twin = self._twin(token, kind, child, body)
                if twin:
                    raise Refused(409, {"detail": "Somebody else logged one close to this time.", "twin": twin})
            if not late:
                self._check(token, takes, data.get("at"), timer)
            sent = self._clamp(body)
            entry, made = self._first(token, key, kind, child, sent), True

        problems = self._follow(token, kind, child, entry, takes, data.get("at"), bag, timer if unfinished else None, user_id, windows, late, before)
        if problems and made and not late:
            # The person is still at the sheet: nothing is half saved, and they are told why.
            if kind == "pumping" and bag and bag.get("id"):
                own = self.milk.by_pumping(child, entry["id"])
                if own and own["id"] == bag["id"]:  # its label sheet made it: it stands as it did, for the next Save
                    self.milk.patch(own["id"], {"pumping_id": None}, user_id, windows)
            self._undo(token, kind, child, entry["id"], user_id)
            self.store.x("DELETE FROM entries_sent WHERE key=?", (key,))
            raise Refused(400, {"detail": problems[0], "stash": True})
        note = " ".join(problems) or None
        self._note(key, state="done", digest=digest, note=note, milk=json.dumps({"takes": takes, "at": data.get("at"), "bag": bag}))
        return {"entry": entry, "bag": self._bag_of(kind, child, entry["id"]), "note": note}

    def _first(self, token: str, key: str, kind: str, child: int, sent: dict) -> dict:
        """The entry, made once: the ledger knows of it before Baby Buddy does, so a lost answer can be looked up."""
        ledger = (
            "INSERT INTO entries_sent (key, kind, child, state, sent, updated) VALUES (?,?,?,'started',?,?)"
            " ON CONFLICT(key) DO UPDATE SET sent=excluded.sent, updated=excluded.updated",
            (key, kind, child, json.dumps(sent), self.now_iso()),
        )
        if kind in OWN:
            with self.store.atomic():  # the entry and its line in the ledger together, or neither
                self.store.x(*ledger)
                entry = self.store.insert(kind, sent)
                self._note(key, state="saved", entry_id=entry["id"])
            return entry
        self.store.x(*ledger)
        try:
            entry = self._create(token, kind, sent)
        except Refused:
            self.store.x("DELETE FROM entries_sent WHERE key=?", (key,))
            raise
        self._note(key, state="saved", entry_id=entry["id"])
        return entry

    def _check(self, token: str, takes, at, timer) -> None:
        """What can be known before anything is written."""
        if takes:
            try:
                self.milk.check_takes(takes, at)
            except milk_mod.MilkError as exc:
                raise Refused(400, {"detail": str(exc), "stash": True}) from None
        if timer is not None:
            status, _ = self._call(token, "GET", f"/api/timers/{int(timer)}/")
            if status == 404:
                raise Refused(400, {"detail": "This timer was already stopped on another phone."})

    def _follow(self, token, kind, child, entry, takes, at, bag, timer, user_id, windows, late, before=None) -> list[str]:
        """The stash and the timer after the entry. Each step can be repeated; what refuses is said in words."""
        problems: list[str] = []

        def step(fn) -> bool:
            try:
                fn()
                return True
            except milk_mod.MilkError as exc:
                problems.append(str(exc))
            except (ValueError, TypeError, OverflowError):
                problems.append("The stash could not read this entry's milk.")
            return False

        if kind == "feedings" and takes is not None and not (before and before["takes"] == takes and before["at"] == at):
            step(lambda: self.milk.set_takes(entry["id"], takes, user_id, at))
        if kind == "pumping":
            step(lambda: self._fill(child, entry["id"], bag, user_id, windows, late, before))
        if timer is not None:
            status, _ = self._call(token, "DELETE", f"/api/timers/{int(timer)}/")
            if status == 403:
                problems.append("The timer is still running: Baby Buddy does not let this login stop it.")
            elif status not in (200, 204, 404):
                raise Unreachable(f"stopping the timer answered {status}")
        return problems

    def _fill(self, child: int, pumping_id: int, bag: dict | None, user_id: int, windows, late: bool, before: dict | None = None) -> None:
        """The session's milk as a bag: made once (keyed on the session), and kept in step when the phone changed it."""
        have = self.milk.by_pumping(child, pumping_id)
        was = (before or {}).get("bag")
        if before and bag == was:
            return
        if bag and bag.get("id") and not have:
            # Its label sheet had already made the bag: it is this session's from now on, with what the session says.
            have = self.milk.get(int(bag["id"]))
            if not have or have["child"] != child:
                raise milk_mod.MilkError("The bag this session's label was made for is no longer in the stash.")
            self.milk.patch(have["id"], {"pumping_id": pumping_id}, user_id, windows)
        if bag is None:
            if have and have["status"] == "stored" and not have["uses"]:
                self.milk.patch(have["id"], {"status": "discarded"}, user_id, windows)
            return
        if have:
            changes = {}
            if was:  # what this phone changed since it last sent it, and nothing else
                bag = {**bag, **{k: have[k] for k in ("volume_ml", "pumped_at", "location") if bag.get(k) == was.get(k)}}
            if abs(float(bag["volume_ml"]) - have["volume_ml"]) >= 0.5:
                changes["volume_ml"] = bag["volume_ml"]
            if abs((self.parse_iso(str(bag["pumped_at"])) - self.parse_iso(have["pumped_at"])).total_seconds()) >= 60:
                changes["pumped_at"] = bag["pumped_at"]
            if bag.get("location") and bag["location"] != have["location"] and not have["uses"]:
                changes["location"] = bag["location"]
            if bag.get("travel_code") and bag["travel_code"] != have["code"]:
                changes["travel_code"] = bag["travel_code"]
            if changes and have["status"] == "stored":
                self.milk.patch(have["id"], changes, user_id, windows)
            return
        body = {**bag, "child": child, "pumping_id": pumping_id}
        try:
            self.milk.create(body, user_id, windows)
        except milk_mod.MilkError as exc:
            if not late or not body.get("travel_code"):
                raise
            # The milk is real whatever became of the sticker: it goes into the stash under a code of its own.
            made = self.milk.create({k: v for k, v in body.items() if k != "travel_code"}, user_id, windows)
            raise milk_mod.MilkError(f"{exc} The milk is in the stash as {made['code']}.") from None

    # ---- taking back
    def _cancel(self, key: str, user_id: int, token: str) -> None:
        row = self._row(key)
        if row and row["state"] == "cancelled":
            return
        if row:
            entry_id = row["entry_id"]
            if entry_id is None:
                found = self._find(token, row["kind"], row["child"], json.loads(row["sent"]))
                entry_id = found["id"] if found else None
            if entry_id is not None:
                self._undo(token, row["kind"], row["child"], entry_id, user_id)
            self._note(key, state="cancelled")
        else:
            # A slow first try may still be on its way: when it lands it finds the key closed.
            self.store.x("INSERT INTO entries_sent (key, kind, child, state, updated) VALUES (?, '', 0, 'cancelled', ?)", (key, self.now_iso()))

    def _undo(self, token: str, kind: str, child: int, entry_id: int, user_id: int) -> None:
        """Milk first: if the entry cannot be deleted now, asking again finds it still there."""
        if kind == "feedings":
            self.milk.set_takes(entry_id, [], user_id)
        if kind in OWN:
            self.store.delete(kind, entry_id)
            return
        status, answer = self._call(token, "DELETE", f"/api/{kind}/{entry_id}/")
        if status not in (200, 204, 404):
            raise Refused(status, answer)
        if kind == "pumping":
            bag = self.milk.by_pumping(child, entry_id)
            if bag and bag["status"] == "stored" and not bag["uses"]:
                self.milk.patch(bag["id"], {"status": "discarded"}, user_id)

    # ---- the ledger
    def _row(self, key: str) -> dict | None:
        rows = self.store.q("SELECT * FROM entries_sent WHERE key=?", (key,))
        return rows[0] if rows else None

    def _note(self, key: str, **changes) -> None:
        changes["updated"] = self.now_iso()
        self.store.x(f"UPDATE entries_sent SET {', '.join(f'{c}=?' for c in changes)} WHERE key=?", (*changes.values(), key))

    def _bag_of(self, kind: str, child: int, entry_id: int) -> dict | None:
        return self.milk.by_pumping(child, entry_id) if kind == "pumping" else None

    # ---- Baby Buddy, or the companion's own tables
    def _create(self, token: str, kind: str, body: dict) -> dict:
        status, answer = self._call(token, "POST", f"/api/{kind}/", body)
        tags = body.get("tags") if isinstance(body.get("tags"), list) else []
        if tags and (status == 403 or (status == 400 and isinstance(answer, dict) and "tags" in answer)):
            # A login that may not make tags: who logged it is nice to have, the entry is not.
            kept = [t for t in tags if not str(t).startswith("caregiver:")]
            status, answer = self._call(token, "POST", f"/api/{kind}/", {**{k: v for k, v in body.items() if k != "tags"}, **({"tags": kept} if kept else {})})
        return self._entry(status, answer)

    def _change(self, token: str, kind: str, entry_id: int, body: dict) -> dict | None:
        if kind in OWN:
            return self.store.patch(kind, entry_id, body)
        status, answer = self._call(token, "PATCH", f"/api/{kind}/{entry_id}/", body)
        return None if status == 404 else self._entry(status, answer)

    def _get(self, token: str, kind: str, entry_id: int) -> dict | None:
        if kind in OWN:
            return self.store.get_row(kind, entry_id)
        status, answer = self._call(token, "GET", f"/api/{kind}/{entry_id}/")
        return None if status == 404 else self._entry(status, answer)

    @staticmethod
    def _entry(status: int, answer) -> dict:
        if 200 <= status < 300 and isinstance(answer, dict) and answer.get("id") is not None:
            return answer
        if 400 <= status < 500:
            raise Refused(status, answer)
        raise Unreachable(f"answered {status}")

    def _near(self, token: str, kind: str, child: int, lo: datetime, hi: datetime) -> list[dict]:
        if kind in DATED:
            query: dict = {}
        elif kind in SPANS:
            query = {"start_min": lo.isoformat(), "start_max": hi.isoformat()}
        else:
            query = {"date_min": lo.isoformat(), "date_max": hi.isoformat()}
        status, answer = self._call(token, "GET", f"/api/{kind}/?{urlencode({'child': child, 'limit': 200, **query})}")
        if status != 200 or not isinstance(answer, dict) or not isinstance(answer.get("results"), list):
            raise Unreachable(f"answered {status}")
        return [r for r in answer["results"] if isinstance(r, dict)]

    def _find(self, token: str, kind: str, child: int, sent: dict) -> dict | None:
        """The entry a lost answer was about: everything that was sent, to the moment, except the tags."""
        if kind in OWN:
            return None  # written together with its line in the ledger, or not at all
        when = sent.get("start") or sent.get("time")
        at = self.parse_iso(str(when)) if when else datetime.now(timezone.utc)
        for r in self._near(token, kind, child, at - timedelta(minutes=1), at + timedelta(minutes=1)):
            if all(self._same(k, r.get(k), v) for k, v in sent.items() if k != "tags") and not self.store.q("SELECT 1 FROM entries_sent WHERE kind=? AND entry_id=?", (kind, r["id"])):
                return r
        return None

    def _same(self, field: str, a, b) -> bool:
        if field in ("start", "end", "time") and a and b:
            return abs((self.parse_iso(str(a)) - self.parse_iso(str(b))).total_seconds()) < 1
        if isinstance(a, (int, float)) and isinstance(b, (int, float)):
            return abs(a - b) < 1e-6
        if isinstance(a, str) and isinstance(b, str):
            a, b = a.strip(), b.strip()  # Baby Buddy trims what was typed: a note ending in a space came back without it
        return (a or None) == (b or None)

    def _twin(self, token: str, kind: str, child: int, body: dict) -> dict | None:
        """Somebody else's feed or medicine close to this one: given once and logged by both is the common case."""
        if kind == "feedings" and body.get("type") != "solid food":
            at = self.parse_iso(str(body["start"]))
        elif kind == "medication":
            at = self.parse_iso(str(body["time"]))
        else:
            return None
        me = _caregiver(body.get("tags"))
        best = None
        for r in self._near(token, kind, child, at - TWIN_WITHIN, at + TWIN_WITHIN):
            if (me and _caregiver(r.get("tags")) == me) or r.get("type") == "solid food":
                continue
            if kind == "medication" and str(r.get("name") or "").strip().lower() != str(body.get("name") or "").strip().lower():
                continue
            gap = abs(self.parse_iso(str(r.get("start") or r.get("time"))) - at)
            if best is None or gap < best[0]:
                best = (gap, r)
        return best[1] if best else None

    def _clamp(self, body: dict) -> dict:
        """Times a phone with a fast clock put slightly in the future are now."""
        now = datetime.now(timezone.utc)
        out = dict(body)
        for field in ("start", "end", "time"):
            if out.get(field) in (None, ""):
                continue
            try:
                at = self.parse_iso(str(out[field]))
            except (ValueError, OverflowError):
                raise Refused(400, {field: ["Not a date and time."]}) from None
            if now < at <= now + CLOCK_AHEAD:
                out[field] = now.isoformat()
        return out

    def _call(self, token: str, method: str, path: str, body: dict | None = None) -> tuple[int, object]:
        req = urllib.request.Request(self.url + path, data=json.dumps(body).encode() if body is not None else None, method=method)
        req.add_header("Authorization", f"Token {token}")
        req.add_header("Accept", "application/json")
        if body is not None:
            req.add_header("Content-Type", "application/json")
        if self.host_header:
            req.add_header("Host", self.host_header)
        try:
            try:
                with urllib.request.urlopen(req, timeout=10) as res:
                    status, raw = res.status, res.read()
            except urllib.error.HTTPError as exc:
                status, raw = exc.code, exc.read()
                exc.close()
        except (urllib.error.URLError, http.client.HTTPException, OSError) as exc:
            raise Unreachable(type(exc).__name__) from None
        try:
            return status, json.loads(raw.decode() or "null")
        except ValueError:
            return status, {"detail": f"Baby Buddy answered {status}."}
