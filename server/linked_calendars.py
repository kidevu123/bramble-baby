"""The calendars the family already keeps (Google, iCloud, any .ics link), read into Bramble's own.

A calendar app can give out a private link to a calendar as a file (iCalendar, RFC 5545). Bramble reads that file every
few minutes and shows its events beside its own. It only reads: an event is changed in the calendar it lives in. So whatever
puts an event on a phone's calendar, a doctor's app with an "Add to calendar" button for one, puts it in front of the whole family.

A link is a secret (whoever has it can read the calendar), so it is never sent back to a phone and never logged.
Events are kept as Bramble's calendar keeps them: wall clocks in the household's zone (family_calendar.py).
"""

from __future__ import annotations

import hashlib
import http.client
import io
import ipaddress
import json
import logging
import os
import re
import socket
import ssl
import threading
from datetime import date, datetime, timedelta, timezone
from urllib.parse import urljoin, urlsplit

import zones

log = logging.getLogger("bramble.calendars")

SCHEMA = """
CREATE TABLE IF NOT EXISTS linked_calendars (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, url TEXT NOT NULL UNIQUE, who TEXT NOT NULL DEFAULT '[]',
  added_by INTEGER, read_at TEXT, problem TEXT, failing_since TEXT, events TEXT NOT NULL DEFAULT '[]');
"""

EVERY = timedelta(minutes=10)
WORRY_AFTER = timedelta(hours=6)  # a link that has not answered this long needs a person; a refused one at once
PAST, AHEAD = timedelta(days=60), timedelta(days=400)
MAX_LINKS = 8
MAX_BYTES = 8 * 1024 * 1024
MAX_EVENTS = 3000  # days with something on them, a calendar
TIMEOUT = 15
_LOCAL = "%Y-%m-%dT%H:%M"
_WHO = re.compile(r"^(child:\d{1,9}|user:[^\s:]{1,150})$")
_FREQ = re.compile(r"(?i)(?:^|;)FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(?:;|$)")

# What a title says it is, for the drawing beside it. The rest go without one.
_STICKERS = (
    ("shots", re.compile(r"(?i)\b(shots?|vaccin\w*|immuni[sz]ation\w*)\b")),
    ("doctor", re.compile(r"(?i)\b(dr|doctor|pa?ediatric\w*|appointment|appt|clinic|kaiser|check-?up|well[- ](baby|child|visit)|dentist|hospital)\b")),
    ("cake", re.compile(r"(?i)\bbirthday\b")),
)

# Outlook writes Windows' own names for zones.
_WINDOWS = {
    "Eastern Standard Time": "America/New_York", "Central Standard Time": "America/Chicago", "Mountain Standard Time": "America/Denver",
    "US Mountain Standard Time": "America/Phoenix", "Pacific Standard Time": "America/Los_Angeles", "Alaskan Standard Time": "America/Anchorage",
    "Hawaiian Standard Time": "Pacific/Honolulu", "GMT Standard Time": "Europe/London", "W. Europe Standard Time": "Europe/Berlin",
    "Romance Standard Time": "Europe/Paris", "India Standard Time": "Asia/Kolkata", "AUS Eastern Standard Time": "Australia/Sydney",
}


class LinkError(Exception):
    """Said to the person. `refused`: the address itself is wrong or shut, so waiting will not help."""

    def __init__(self, text: str, status: int = 400, refused: bool = False):
        super().__init__(text)
        self.status, self.refused = status, refused


# ---- the file


def _unfold(text: str) -> list[str]:
    return re.sub(r"\r?\n[ \t]", "", text).splitlines()


def _line(raw: str) -> tuple[str, dict, str]:
    """A content line's name, its parameters and its value. A quoted parameter may hold the colon."""
    raw = re.sub(r"(?i)(;TZID=)(tzone://[^:;\"]+)", r'\1"\2"', raw)  # Outlook's, with a colon it does not quote
    m = re.match(r'([A-Za-z0-9-]+)((?:;[^=;:]+=(?:"[^"]*"|[^;:"]*)(?:,(?:"[^"]*"|[^;:"]*))*)*):(.*)$', raw, re.S)
    if not m:
        return "", {}, ""
    params = {k.upper(): v.strip('"') for k, v in re.findall(r';([^=;:]+)=("[^"]*"|[^;:]*)', m[2])}
    return m[1].upper(), params, m[3]


def _text(value: str) -> str:
    return re.sub(r"\\(.)", lambda m: "\n" if m[1] in "nN" else m[1], value).strip()


def _zone(name: str | None, own: dict | None = None):
    """The zone a time is in, by its name; one only the file knows (Outlook's "Israel Standard Time") by the file's own rules."""
    if not name:
        return None
    known = zones.zone_named(name) or zones.zone_named(_WINDOWS.get(name)) or zones.zone_named("/".join(name.strip("/").split("/")[-2:]))
    if known or (own and name in own):
        return known or own[name]
    if re.search(r"(?i)(^|/)(utc|gmt)$", name):
        return timezone.utc
    m = re.match(r"^\(?(?:UTC|GMT)\s*([+-])(\d{2}):?(\d{2})", name)  # "(UTC-08:00) Pacific Time (US & Canada)", with no rules in the file
    return timezone((1 if m[1] == "+" else -1) * timedelta(hours=int(m[2]), minutes=int(m[3]))) if m else None


def _file_zones(text: str) -> dict:
    """The zones the file describes itself, by name."""
    out = {}
    try:
        from dateutil.tz import tzical
    except ImportError:  # said when a repeat needs it (_rule)
        return out
    for block in re.findall(r"(?ims)^BEGIN:VTIMEZONE$.*?^END:VTIMEZONE$", "\n".join(_unfold(text))):
        try:
            found = tzical(io.StringIO(block))
            out.update({name: found.get(name) for name in found.keys()})
        except (ValueError, KeyError, IndexError, TypeError):
            continue  # one nobody can read is as if it were not there
    return out


def _when(params: dict, value: str, home, own: dict | None = None) -> tuple[datetime, bool, object]:
    """(naive local time, whole day, its zone). A time in UTC stays in UTC; one with no zone is the family's clock."""
    value = value.strip()
    if params.get("VALUE") == "DATE" or re.fullmatch(r"\d{8}", value):
        return datetime.strptime(value[:8], "%Y%m%d"), True, home
    if value.endswith("Z"):
        return datetime.strptime(value, "%Y%m%dT%H%M%SZ"), False, timezone.utc
    return datetime.strptime(value[:15], "%Y%m%dT%H%M%S"), False, _zone(params.get("TZID"), own) or home


def _duration(value: str) -> timedelta:
    m = re.fullmatch(r"\+?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?", value.strip())
    if not m:
        raise ValueError("duration")
    w, d, h, mi, s = (int(x or 0) for x in m.groups())
    return timedelta(weeks=w, days=d, hours=h, minutes=mi, seconds=s)


def _entries(text: str) -> tuple[str, list[dict]]:
    """The calendar's own name, and each VEVENT as {name: [(params, value)…]}."""
    name, out, stack, event = "", [], [], None
    for raw in _unfold(text):
        key, params, value = _line(raw)
        if key == "BEGIN":
            stack.append(value.strip().upper())
            if stack[-1] == "VEVENT":
                event = {}
        elif key == "END":
            if stack and stack.pop() == "VEVENT" and event is not None:
                out.append(event)
                event = None
        elif event is not None and stack[-1] == "VEVENT":
            event.setdefault(key, []).append((params, value))
        elif key == "X-WR-CALNAME" and stack == ["VCALENDAR"]:
            name = _text(value)
    return name, out


def _rule(value: str, start: datetime, whole: bool, zone):
    """The repeat as dateutil reads it, in the event's own wall clock: 9 AM stays 9 AM when the clocks change."""
    try:
        from dateutil.rrule import rrulestr
    except ImportError:
        raise LinkError("The server lacks a part it needs to read calendars. Install Bramble on it again.", 503) from None
    if not _FREQ.search(value):
        raise ValueError("a repeat by the hour")

    def until(m):
        at, only_day, there = _when({}, m[1], zone)
        if only_day:
            at = at.replace(hour=23, minute=59)
        elif there is timezone.utc and zone is not timezone.utc and not whole:
            at = at.replace(tzinfo=timezone.utc).astimezone(zone).replace(tzinfo=None)
        return "UNTIL=" + at.strftime("%Y%m%dT%H%M%S")

    return rrulestr(re.sub(r"(?i)UNTIL=([0-9TZ]+)", until, value.strip()), dtstart=start)


def read(text: str, home, today: date) -> tuple[str, list[dict]]:
    """A calendar file as (its name, the events from two months back to a year ahead, each day of a repeat on its own)."""
    if "BEGIN:VCALENDAR" not in text[:4000].upper():
        raise LinkError("That address does not lead to a calendar. Copy the link again, whole.", refused=True)
    name, entries = _entries(text)
    own = _file_zones(text)
    first, last = datetime.combine(today - PAST, datetime.min.time()), datetime.combine(today + AHEAD, datetime.min.time())
    # A day of a repeat that was changed or called off stands as an entry of its own, naming the day it was.
    changed: dict[str, set] = {}
    for e in entries:
        if "RECURRENCE-ID" in e and "UID" in e:
            try:
                at, _, zone = _when(*e["RECURRENCE-ID"][0], home, own)
                changed.setdefault(e["UID"][0][1], set()).add(at.replace(tzinfo=zone).astimezone(timezone.utc))
            except ValueError:
                continue
    out, skipped = [], 0
    for e in entries:
        try:
            out += _days(e, home, first, last, changed, own)
        except (ValueError, KeyError, IndexError, OverflowError, TypeError):
            skipped += 1  # one entry nobody can read does not take the calendar down
    if skipped:
        log.info("%d of %d entries of a linked calendar could not be read", skipped, len(entries))
    out.sort(key=lambda x: (x["start"], x["title"]))
    return name, out[:MAX_EVENTS]


def _days(e: dict, home, first: datetime, last: datetime, changed: dict, own: dict | None = None) -> list[dict]:
    one = lambda key: e[key][0][1] if key in e else ""  # noqa: E731
    if one("STATUS").strip().upper() == "CANCELLED":
        return []
    start, whole, zone = _when(*e["DTSTART"][0], home, own)
    if "DTEND" in e:
        end, _, end_zone = _when(*e["DTEND"][0], home, own)
        if end_zone is not zone and not whole:
            end = end.replace(tzinfo=end_zone).astimezone(zone).replace(tzinfo=None)
        length = end - start
    elif "DURATION" in e:
        length = _duration(one("DURATION"))
    else:
        length = timedelta(days=1) if whole else timedelta(minutes=30)
    length = max(length, timedelta(days=1) if whole else timedelta(minutes=5))

    starts = [start]
    if "RECURRENCE-ID" not in e and ("RRULE" in e or "RDATE" in e):
        margin = length + timedelta(days=1)
        found = {start} if first - margin <= start <= last else set()
        for _, value in e.get("RRULE", []):
            found.update(_rule(value, start, whole, zone).between(first - margin, last, inc=True)[:MAX_EVENTS])
        for params, values in e.get("RDATE", []):
            found.update(_when(params, v, home, own)[0] for v in values.split(",") if "/" not in v)
        for params, values in e.get("EXDATE", []):
            for v in values.split(","):
                at, only_day, there = _when(params, v, home, own)
                if only_day and not whole:  # "not on the 4th", whatever its hour
                    found = {s for s in found if s.date() != at.date()}
                    continue
                found.discard(at if there is zone or whole else at.replace(tzinfo=there).astimezone(zone).replace(tzinfo=None))
        gone = changed.get(one("UID"), set())
        starts = sorted(s for s in found if s.replace(tzinfo=zone).astimezone(timezone.utc) not in gone)

    private = one("CLASS").strip().upper() in ("PRIVATE", "CONFIDENTIAL")
    title = "Busy" if private else _text(one("SUMMARY"))[:120] or "Busy"
    out = []
    for s in starts:
        if whole:
            a, b = s, s + length - timedelta(days=1)  # the file names the day after the last one
        else:
            there = s.replace(tzinfo=zone)
            a = there.astimezone(home).replace(tzinfo=None)
            # An end is a time on the clock: 7 AM stays 7 AM the night the clocks change. A length is hours that pass.
            ends = (there.astimezone(timezone.utc) + length) if "DTEND" not in e else (s + length).replace(tzinfo=zone)
            b = ends.astimezone(home).replace(tzinfo=None)
            b = max(b, a + timedelta(minutes=5))
        if b < first or a > last:
            continue
        key = f"{one('UID') or title}|{one('RECURRENCE-ID')}|{s.isoformat()}"
        out.append({
            "id": "link-" + hashlib.sha256(key.encode()).hexdigest()[:20], "title": title, "start": a.strftime(_LOCAL), "end": b.strftime(_LOCAL), "allDay": whole,
            "sticker": None if private else next((sid for sid, rx in _STICKERS if rx.search(title)), None),
            "place": "" if private else _text(one("LOCATION"))[:300], "notes": "" if private else _text(re.sub(r"<[^>]+>", " ", one("DESCRIPTION")))[:1500],
        })
    return out


# ---- fetching it


def _at_home_allowed() -> bool:
    """A family whose calendar server stands in the house says so in data/env (docs/SELF-HOSTING.md)."""
    return os.environ.get("BRAMBLE_CALENDAR_LAN", "") == "1"


def tidy(url) -> str:
    url = str(url or "").strip()
    url = re.sub(r"(?i)^webcals?://", "https://", url)
    parts = urlsplit(url)
    if len(url) > 2000 or re.search(r"\s", url) or parts.scheme not in (("https", "http") if _at_home_allowed() else ("https",)) or not parts.hostname:
        raise LinkError("Paste the calendar’s whole link. It starts with https:// or webcal://.", refused=True)
    if parts.username or parts.password:
        raise LinkError("A link with a password in it is not kept. Use the calendar’s private link.", refused=True)
    return url


def _connect(parts, port: int):
    """A connection to the first of the host's addresses that answers, each checked before it is tried."""
    failed: OSError = OSError("no address")
    for found in socket.getaddrinfo(parts.hostname, port, type=socket.SOCK_STREAM):
        address = found[4][0]
        if not _at_home_allowed() and not ipaddress.ip_address(address).is_global:
            raise LinkError("That address is inside a home network, which Bramble does not read calendars from.", refused=True)
        try:
            sock = socket.create_connection((address, port), TIMEOUT)
        except OSError as exc:
            failed = exc
            continue
        if parts.scheme == "http":
            conn = http.client.HTTPConnection(parts.hostname, port, timeout=TIMEOUT)
        else:
            conn = http.client.HTTPSConnection(parts.hostname, port, timeout=TIMEOUT)
            try:
                sock = ssl.create_default_context().wrap_socket(sock, server_hostname=parts.hostname)
            except OSError:
                sock.close()
                raise
        conn.sock = sock
        return conn
    raise failed


def fetch(url: str) -> str:
    """The file behind a link. Only addresses on the internet are asked (a link must not be a way to look around the house), checked
    again at each redirect, and the connection goes to the very address that was checked."""
    for _ in range(5):
        url = tidy(url)
        parts = urlsplit(url)
        port = parts.port or (443 if parts.scheme == "https" else 80)
        try:
            conn = _connect(parts, port)
        except (OSError, ValueError) as exc:
            raise LinkError("The calendar did not answer. Bramble tries again by itself.", 502) from exc
        try:
            conn.request("GET", (parts.path or "/") + (f"?{parts.query}" if parts.query else ""), headers={"Accept": "text/calendar, */*;q=0.5", "User-Agent": "Bramble calendar reader", "Accept-Encoding": "identity"})
            res = conn.getresponse()
            if res.status in (301, 302, 303, 307, 308) and res.getheader("Location"):
                url = urljoin(url, res.getheader("Location"))
                continue
            if res.status in (401, 403, 404, 410):
                raise LinkError("The calendar no longer opens at this link. Copy its link again.", refused=True)
            if res.status != 200:
                raise LinkError(f"The calendar answered {res.status}. Bramble tries again by itself.", 502)
            body = res.read(MAX_BYTES + 1)
        except (OSError, http.client.HTTPException) as exc:
            raise LinkError("The calendar did not answer. Bramble tries again by itself.", 502) from exc
        finally:
            conn.close()
        if len(body) > MAX_BYTES:
            raise LinkError("That calendar is too large for Bramble to read.", refused=True)
        return body.decode("utf-8", "replace")
    raise LinkError("That link leads round in circles. Copy it again.", refused=True)


class LinkedCalendars:
    def __init__(self, store, get=fetch):
        self.store, self.get = store, get
        self._stop, self._wake = threading.Event(), threading.Event()
        self._thread = threading.Thread(target=self._loop, name="calendars", daemon=True)
        self._reading = threading.Lock()
        with store.lock:
            store.conn.executescript(SCHEMA)

    # ---- the loop
    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self._wake.set()

    def _loop(self) -> None:
        wait = 20.0
        while not self._wake.wait(wait) and not self._stop.is_set():
            wait = EVERY.total_seconds()
            try:
                self.sync()
            except Exception:  # never let one calendar end the thread
                log.exception("reading the linked calendars failed")

    # ---- http, under /calendar/links
    def http(self, method: str, parts: list[str], data: dict, user_id: int):
        try:
            if not parts:
                if method == "GET":
                    return 200, self.status()
                if method == "POST":
                    self.add(data, user_id)
                    return 201, self.status()
            elif parts == ["sync"] and method == "POST":
                self.sync()
                return 200, self.status()
            elif len(parts) == 1 and parts[0].isdigit():
                if not self.store.q("SELECT id FROM linked_calendars WHERE id=?", (int(parts[0]),)):
                    return 404, {"detail": "That calendar is not here any more."}
                if method == "PATCH":
                    self.change(int(parts[0]), data)
                    return 200, self.status()
                if method == "DELETE":
                    self.store.x("DELETE FROM linked_calendars WHERE id=?", (int(parts[0]),))
                    return 200, self.status()
            else:
                return 404, {"detail": "Not found."}
        except LinkError as exc:
            return exc.status, {"detail": str(exc)}
        return 405, {"detail": "Method not allowed."}

    def status(self, now: datetime | None = None) -> dict:
        now = now or datetime.now(timezone.utc)
        out = []
        for r in self.store.q("SELECT * FROM linked_calendars ORDER BY id"):
            long = bool(r["failing_since"]) and now - datetime.fromisoformat(r["failing_since"]) >= WORRY_AFTER
            # The link stays here: whoever has it can read the calendar.
            out.append({"id": r["id"], "name": r["name"], "host": urlsplit(r["url"]).hostname, "who": json.loads(r["who"]), "readAt": r["read_at"], "problem": r["problem"], "attention": bool(r["problem"]) and (long or r["failing_since"] == ""), "events": len(json.loads(r["events"]))})
        return {"calendars": out}

    @staticmethod
    def _who(value) -> list[str]:
        if not isinstance(value, list) or len(value) > 12 or not all(isinstance(w, str) and _WHO.match(w) for w in value):
            raise LinkError("Who it is for must be people of the household.")
        return list(dict.fromkeys(value))

    def add(self, data: dict, user_id: int) -> None:
        url, who = tidy(data.get("url")), self._who(data.get("who") or [])
        have = self.store.q("SELECT url FROM linked_calendars")
        if any(r["url"] == url for r in have):
            raise LinkError("That calendar is already here.")
        if len(have) >= MAX_LINKS:
            raise LinkError(f"Bramble reads {MAX_LINKS} calendars at most.")
        name, events = read(self.get(url), zones.household_zone(self.store), self._today())
        name = str(data.get("name") or "").strip()[:60] or name[:60] or "Calendar"
        self.store.x("INSERT INTO linked_calendars (name, url, who, added_by, read_at, events) VALUES (?,?,?,?,?,?)", (name, url, json.dumps(who), user_id, self._now(), json.dumps(events)))
        log.info("a calendar was linked, %d events", len(events))

    def change(self, ident: int, data: dict) -> None:
        if "name" in data:
            name = str(data["name"] or "").strip()[:60]
            if not name:
                raise LinkError("A calendar needs a name.")
            self.store.x("UPDATE linked_calendars SET name=? WHERE id=?", (name, ident))
        if "who" in data:
            self.store.x("UPDATE linked_calendars SET who=? WHERE id=?", (json.dumps(self._who(data["who"])), ident))

    # ---- reading
    @staticmethod
    def _now() -> str:
        return datetime.now(timezone.utc).isoformat(timespec="seconds")

    def _today(self) -> date:
        return datetime.now(zones.household_zone(self.store)).date()

    def sync(self) -> None:
        """Read every calendar again. One that does not answer keeps what it last said, with the reason beside it."""
        with self._reading:
            for r in self.store.q("SELECT id, url, failing_since FROM linked_calendars"):
                try:
                    _, events = read(self.get(r["url"]), zones.household_zone(self.store), self._today())
                except LinkError as exc:
                    since = "" if exc.refused else r["failing_since"] or self._now()
                    self.store.x("UPDATE linked_calendars SET problem=?, failing_since=? WHERE id=?", (str(exc), since, r["id"]))
                    continue
                self.store.x("UPDATE linked_calendars SET problem=NULL, failing_since=NULL, read_at=?, events=? WHERE id=?", (self._now(), json.dumps(events), r["id"]))

    def events(self) -> list[dict]:
        """Everything on the linked calendars, once: an event on both parents' calendars is one event, for both of them."""
        out: dict[str, dict] = {}
        for r in self.store.q("SELECT id, name, who, events FROM linked_calendars ORDER BY id"):
            who = json.loads(r["who"])
            for e in json.loads(r["events"]):
                old = out.get(e["id"])
                if old is None:
                    out[e["id"]] = {**e, "who": who, "from": r["name"]}
                elif old["who"]:  # nobody named is everyone, which already has them
                    old["who"] = list(dict.fromkeys(old["who"] + who)) if who else []
        return sorted(out.values(), key=lambda e: (e["start"], e["title"]))
