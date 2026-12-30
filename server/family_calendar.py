"""The family calendar: one list of events for the household, the same on every phone, and their reminders.

An event is kept as the wall clock it was written in ("2026-12-29T14:30", no zone): the doctor's 2:30 is 2:30 at home
whatever the clocks do in March, and a repeat stays at its hour. Only a reminder needs a moment, worked out in the
household's zone (zones.py).

The phones change the calendar through one call, `PUT /calendar {child, put: [event…], remove: [{id, rev}…]}`, which
happens whole or not at all: moving one day of a repeating event is two rows (the series skips that day, a new event
stands on the new one). An event's id is made by the phone, so a retry whose answer was lost changes nothing, and `rev`
is the copy the phone was looking at: a change made to an older copy is refused, never laid over the other parent's.
"""

from __future__ import annotations

import calendar
import json
import logging
import re
import threading
from datetime import date, datetime, timedelta, timezone

import linked_calendars
import zones

log = logging.getLogger("bramble.calendar")

SCHEMA = """
CREATE TABLE IF NOT EXISTS family_events (
  id TEXT PRIMARY KEY, rev INTEGER NOT NULL, body TEXT NOT NULL,
  created_by INTEGER, updated_by INTEGER, updated TEXT NOT NULL);
"""

SOURCE = "calendar"
REPEATS = ("day", "weekday", "week", "2week", "month", "year")
MAX_EVENTS = 5000
MAX_CHANGES = 50
MAX_DAYS = 60  # the longest an event may run
KEEP_DAYS = 400  # a past event that does not repeat is sent to the phones this long
REMIND_AHEAD = timedelta(hours=48)  # how far ahead reminders are written
REMIND_EVERY = timedelta(minutes=5)
DUE_GRACE = timedelta(hours=1)  # a written reminder whose moment has just come is left for the delivery loop, never planned away
ALL_DAY_AT = 9 * 60  # an all-day event's reminders count from 9 AM of its day

_ID = re.compile(r"^[A-Za-z0-9-]{8,40}$")
_STICKER = re.compile(r"^[a-z][a-z0-9-]{0,23}$")
_WHO = re.compile(r"^(child:\d{1,9}|user:[^\s:]{1,150})$")
_LOCAL = "%Y-%m-%dT%H:%M"


class CalendarError(Exception):
    def __init__(self, text: str, status: int = 400):
        super().__init__(text)
        self.status = status


def _moment(value, name: str) -> datetime:
    try:
        at = datetime.strptime(str(value), _LOCAL)
    except ValueError:
        raise CalendarError(f"{name} must be a date and time.") from None
    if not 2000 <= at.year <= 2100:
        raise CalendarError(f"{name} is not a year Bramble keeps.")
    return at


def _dates(value, name: str) -> list[str]:
    if value in (None, []):
        return []
    if not isinstance(value, list) or len(value) > 2000:
        raise CalendarError(f"{name} must be a list of dates.")
    try:
        return sorted({date.fromisoformat(str(d)).isoformat() for d in value})
    except ValueError:
        raise CalendarError(f"{name} must be a list of dates.") from None


def clean(raw) -> dict:
    """One event as the phone sent it, checked; the fields the calendar knows and nothing else."""
    if not isinstance(raw, dict) or not isinstance(raw.get("id"), str) or not _ID.match(raw["id"]):
        raise CalendarError("An event needs an id.")
    title = str(raw.get("title") or "").strip()
    if not title:
        raise CalendarError("An event needs a name.")
    all_day = raw.get("allDay") is True
    start, end = _moment(raw.get("start"), "The start"), _moment(raw.get("end"), "The end")
    if all_day:
        start, end = (d.replace(hour=0, minute=0) for d in (start, end))
    if end < start or (end == start and not all_day):
        raise CalendarError("The end has to be after the start.")
    if end - start > timedelta(days=MAX_DAYS):
        raise CalendarError(f"An event can run {MAX_DAYS} days at most.")
    repeat = raw.get("repeat")
    if repeat is not None and repeat not in REPEATS:
        raise CalendarError("Bramble does not know that repeat.")
    until = raw.get("until")
    if until is not None:
        until = _dates([until], "The last day")[0]
    remind = raw.get("remind")
    if remind is not None and (isinstance(remind, bool) or not isinstance(remind, int) or not 0 <= remind <= 14 * 24 * 60):
        raise CalendarError("Bramble does not know that reminder.")
    who = raw.get("who") or []
    if not isinstance(who, list) or len(who) > 12 or not all(isinstance(w, str) and _WHO.match(w) for w in who):
        raise CalendarError("Who it is for must be people of the household.")
    sticker = raw.get("sticker")
    if sticker is not None and (not isinstance(sticker, str) or not _STICKER.match(sticker)):
        raise CalendarError("Bramble does not know that sticker.")
    return {
        "id": raw["id"], "title": title[:120], "sticker": sticker, "start": start.strftime(_LOCAL), "end": end.strftime(_LOCAL),
        "allDay": all_day, "who": list(dict.fromkeys(who)), "repeat": repeat, "until": until if repeat else None,
        "skips": _dates(raw.get("skips"), "The skipped days") if repeat else [],
        "todo": raw.get("todo") is True, "done": _dates(raw.get("done"), "The done days"),
        "remind": remind, "notes": str(raw.get("notes") or "").strip()[:2000],
    }


def days_of(event: dict, first: date, last: date) -> list[date]:
    """The days an event starts on between two days, both included. The app works the same days out (src/lib/calendar.ts);
    server/testdata/calendar-days.json holds both to the same answers. A month without the day has it on its last."""
    start = datetime.strptime(event["start"], _LOCAL).date()
    repeat = event["repeat"]
    if repeat is None:
        return [start] if first <= start <= last else []
    if event.get("until"):
        last = min(last, date.fromisoformat(event["until"]))
    skips, out = set(event.get("skips") or []), []
    if repeat in ("month", "year"):
        step = 1 if repeat == "month" else 12
        n = max(0, ((first.year - start.year) * 12 + first.month - start.month) // step)
        while True:
            months = start.year * 12 + start.month - 1 + n * step
            year, month = divmod(months, 12)
            if year > 9999:
                break
            day = date(year, month + 1, min(start.day, calendar.monthrange(year, month + 1)[1]))
            if day > last:
                break
            if day >= first and day.isoformat() not in skips:
                out.append(day)
            n += 1
        return out
    step = {"day": 1, "weekday": 1, "week": 7, "2week": 14}[repeat]
    day = start
    if first > start:
        day = start + timedelta(days=-(-(first - start).days // step) * step)
    while day <= last:
        if day.isoformat() not in skips and (repeat != "weekday" or day.weekday() < 5):
            out.append(day)
        day += timedelta(days=step)
    return out


def _clock(at: datetime) -> str:
    return at.strftime("%I:%M %p").lstrip("0")


def _ahead(minutes: int) -> str:
    if minutes == 0:
        return "Now"
    if minutes < 60:
        return f"In {minutes} min"
    if minutes < 24 * 60:
        h, m = divmod(minutes, 60)
        return f"In {h} hour{'s' if h > 1 else ''}" + (f" {m} min" if m else "")
    d = minutes // (24 * 60)
    return "Tomorrow" if d == 1 else f"In {d} days"


class FamilyCalendar:
    def __init__(self, store):
        self.store = store
        self._planned_at: datetime | None = None
        self._plan_lock = threading.Lock()
        self.links = linked_calendars.LinkedCalendars(store)
        with store.lock:
            store.conn.executescript(SCHEMA)
            store.conn.execute("CREATE TABLE IF NOT EXISTS family_calendar_child (one INTEGER PRIMARY KEY CHECK (one = 1), child INTEGER NOT NULL)")

    # ---- http
    def http(self, method: str, parts: list[str], data: dict, user_id: int, query: dict | None = None):
        if parts[1:2] == ["links"]:
            return self.links.http(method, parts[2:], data, user_id)
        if len(parts) == 2 and method == "GET" and parts[1] in ("linked", "next"):
            return 200, {"events": self.links.events() if parts[1] == "linked" else self.upcoming((query or {}).get("days"))}
        if len(parts) != 1:
            return 404, {"detail": "Not found."}
        if method == "GET":
            return 200, {"events": self.list()}
        if method != "PUT":
            return 405, {"detail": "Method not allowed."}
        try:
            return 200, self.change(data, user_id)
        except CalendarError as exc:
            return exc.status, {"detail": str(exc)}

    # ---- events
    def _events(self) -> list[dict]:
        return [{**json.loads(r["body"]), "rev": r["rev"]} for r in self.store.q("SELECT rev, body FROM family_events ORDER BY id")]

    def list(self, today: date | None = None) -> list[dict]:
        oldest = ((today or date.today()) - timedelta(days=KEEP_DAYS)).isoformat()
        return [e for e in self._events() if e["repeat"] and (not e["until"] or e["until"] >= oldest) or e["end"] >= oldest]

    def upcoming(self, days=None, now: datetime | None = None) -> list[dict]:
        """What is still to come, for the Home Screen widget: each day of a repeat worked out here, the linked calendars with it.
        After today a daily repeat is left out: every day would say the same thing, and the doctor's visit would be off the end."""
        try:
            days = min(60, max(1, int(days)))
        except (TypeError, ValueError):
            days = 14
        clock = (now or datetime.now(timezone.utc)).astimezone(zones.household_zone(self.store)).replace(tzinfo=None)
        today, out = clock.date(), []
        for e in self._events():
            start, end = (datetime.strptime(e[k], _LOCAL) for k in ("start", "end"))
            span = (end.date() - start.date()).days
            for day in days_of(e, today - timedelta(days=span), today + timedelta(days=days)):
                if day.isoformat() in e["done"] or (day > today and e["repeat"] in ("day", "weekday")):
                    continue
                a = datetime.combine(day, start.time())
                out.append({**{k: e[k] for k in ("title", "sticker", "allDay", "who")}, "linked": False, "start": a, "end": a + (end - start)})
        for e in self.links.events():
            a, b = (datetime.strptime(e[k], _LOCAL) for k in ("start", "end"))
            if a.date() <= today + timedelta(days=days):
                out.append({**{k: e[k] for k in ("title", "sticker", "allDay", "who")}, "linked": True, "start": a, "end": b})
        out = [e for e in out if (e["end"].date() >= today if e["allDay"] else e["end"] > clock)]
        out.sort(key=lambda e: (max(e["start"].date(), today), not e["allDay"], e["start"], e["title"]))
        return [{**e, "start": e["start"].strftime(_LOCAL), "end": e["end"].strftime(_LOCAL)} for e in out[:20]]

    def change(self, data: dict, user_id: int, now: datetime | None = None) -> dict:
        put, remove = data.get("put") or [], data.get("remove") or []
        if not isinstance(put, list) or not isinstance(remove, list) or len(put) + len(remove) > MAX_CHANGES:
            raise CalendarError("Too many changes at once.")
        stamp = (now or datetime.now(timezone.utc)).isoformat(timespec="seconds")
        events = [(clean(raw), raw.get("rev")) for raw in put]
        out = []
        with self.store.atomic():
            have = {r["id"]: r for r in self.store.q("SELECT id, rev, body FROM family_events")}
            for event, rev in events:
                old = have.get(event["id"])
                if old and json.loads(old["body"]) == event:  # a retry, or nothing changed
                    out.append({**event, "rev": old["rev"]})
                    continue
                if (old["rev"] if old else None) != rev:
                    raise CalendarError("This was changed on another phone. Here is how it stands now; try again.", 409)
                new = (rev or 0) + 1
                self.store.x(
                    "INSERT INTO family_events (id, rev, body, created_by, updated_by, updated) VALUES (?,?,?,?,?,?) "
                    "ON CONFLICT(id) DO UPDATE SET rev=excluded.rev, body=excluded.body, updated_by=excluded.updated_by, updated=excluded.updated",
                    (event["id"], new, json.dumps(event), user_id, user_id, stamp),
                )
                out.append({**event, "rev": new})
            for item in remove:
                if not isinstance(item, dict) or not isinstance(item.get("id"), str):
                    raise CalendarError("An event to remove needs its id.")
                old = have.get(item["id"])
                if old and old["rev"] != item.get("rev"):
                    raise CalendarError("This was changed on another phone. Here is how it stands now; try again.", 409)
                self.store.x("DELETE FROM family_events WHERE id=?", (item["id"],))
            if self.store.q("SELECT COUNT(*) AS n FROM family_events")[0]["n"] > MAX_EVENTS:
                raise CalendarError("The calendar is full.")
            if isinstance(data.get("child"), int) and not isinstance(data.get("child"), bool):
                # The Inbox lists reminders by child, and the calendar is the household's: they go under the child in view.
                self.store.x("INSERT INTO family_calendar_child (one, child) VALUES (1, ?) ON CONFLICT(one) DO UPDATE SET child=excluded.child", (data["child"],))
        self.plan(now)
        return {"events": out}

    # ---- reminders
    def plan_if_due(self, now: datetime) -> None:
        """Called by the delivery loop: the reminders of the coming two days are written every few minutes."""
        if self._planned_at is not None and now - self._planned_at < REMIND_EVERY:
            return
        self.plan(now)

    def plan(self, now: datetime | None = None) -> None:
        now = now or datetime.now(timezone.utc)
        self._planned_at = now
        with self._plan_lock:
            want = self._wanted(now)
            with self.store.atomic():
                rows = self.store.q("SELECT id, tag, anchor, at, title, body, sent FROM reminders WHERE source=?", (SOURCE,))
                have = set()
                for r in rows:
                    key = (r["tag"], r["anchor"], r["at"])
                    if r["sent"]:
                        have.add(key)  # it went out, or was taken off the Inbox: that moment is settled
                    elif want.get(key, {}).get("words") == (r["title"], r["body"]):
                        have.add(key)
                    else:
                        self.store.x("DELETE FROM reminders WHERE id=? AND sent=0", (r["id"],))
                for key, w in want.items():
                    if key in have or w["at"] < now:
                        continue
                    self.store.x(
                        "INSERT INTO reminders (child, at, title, body, tag, source, sent, created, anchor, user_id, url) VALUES (?,?,?,?,?,?,0,?,?,?,?)",
                        (w["child"], key[2], *w["words"], key[0], SOURCE, now.astimezone(timezone.utc).isoformat(timespec="seconds"), key[1], w["user"], "/calendar"),
                    )

    def _wanted(self, now: datetime) -> dict[tuple, dict]:
        child = self.store.q("SELECT child FROM family_calendar_child")
        if not child:
            return {}
        zone = zones.household_zone(self.store)
        users = {}
        for p in self.store.q("SELECT username, user_id FROM people WHERE active=1 AND user_id IS NOT NULL"):
            users[p["username"].lower()] = p["user_id"]
        today = now.astimezone(zone).date()
        want = {}
        for e in self._events():
            if e["remind"] is None:
                continue
            start = datetime.strptime(e["start"], _LOCAL)
            clock = ALL_DAY_AT if e["allDay"] else start.hour * 60 + start.minute
            for day in days_of(e, today, today + REMIND_AHEAD + timedelta(minutes=e["remind"], days=1)):
                if day.isoformat() in e["done"]:
                    continue
                at = datetime(day.year, day.month, day.day, clock // 60, clock % 60, tzinfo=zone)
                days, minutes = divmod(e["remind"], 24 * 60)  # a day before is the same time the day before, also when the clocks change
                moment = (at - timedelta(days=days)).astimezone(timezone.utc) - timedelta(minutes=minutes)
                if not now - DUE_GRACE <= moment <= now + REMIND_AHEAD:
                    continue
                # A person's own event reminds that person's phone; one with a child in it, or for everyone, reminds them all.
                named = [w[5:].lower() for w in e["who"] if w.startswith("user:")]
                only = [users[n] for n in named if n in users] if named and len(named) == len(e["who"]) else []
                lead = _ahead(e["remind"]) if not e["allDay"] else "Today" if e["remind"] == 0 else _ahead(e["remind"])
                words = (e["title"] if e["allDay"] else f"{e['title']} · {_clock(at)}", f"{lead}. {e['notes']}".strip() if e["notes"] else lead)
                for uid in only or [None]:
                    key = (f"calendar:{e['id']}", f"{day.isoformat()}:{uid or ''}", moment.isoformat(timespec="seconds"))
                    want[key] = {"at": moment, "child": child[0]["child"], "user": uid, "words": words}
        return want
