"""The family calendar: changes are whole, never over a newer copy, and its reminders reach the right phones once."""
from __future__ import annotations

import json
import os
import unittest
from datetime import date, datetime, timedelta, timezone

import family_calendar as cal
import test_entries as base

HERE = os.path.dirname(os.path.abspath(__file__))
NOW = datetime(2026, 12, 28, 15, 0, tzinfo=timezone.utc)  # Monday, 10 AM in New York


class Days(unittest.TestCase):
    def test_the_days_an_event_falls_on(self):
        with open(os.path.join(HERE, "testdata", "calendar-days.json")) as f:
            for case in json.load(f):
                event = {"until": None, "skips": [], **case["event"]}
                got = cal.days_of(event, date.fromisoformat(case["from"]), date.fromisoformat(case["to"]))
                self.assertEqual([d.isoformat() for d in got], case["days"], case["why"])


class CalendarTest(base.EntriesTest):
    def setUp(self):
        super().setUp()
        x = self.app.store.x
        for t in ("family_events", "family_calendar_child", "reminders", "subscriptions", "people"):
            x(f"DELETE FROM {t}")
        self.app.config_set("time_zone", "America/New_York")
        for name, uid in (("mom", 1), ("dad", 2)):
            x("INSERT INTO people (username, role, name, user_id, active, staff, created, updated) VALUES (?,?,?,?,1,0,'','')", (name, name, "", uid))

    def tearDown(self):
        self.app.config_set("time_zone", None)

    def event(self, ident="event-0001", **over):
        return {"id": ident, "title": "Doctor", "sticker": "doctor", "start": "2026-12-29T14:30", "end": "2026-12-29T15:30", "allDay": False, "who": [], "repeat": None, "remind": None, **over}

    def put(self, *events, remove=(), token="dad", child=3):
        return self.call("PUT", "/calendar", {"child": child, "put": list(events), "remove": list(remove)}, token=token)

    def events(self):
        return {e["id"]: e for e in self.call("GET", "/calendar")[1]["events"]}

    def planned(self):
        return [(r["at"], r["title"], r["body"], r["user_id"]) for r in self.app.store.q("SELECT * FROM reminders WHERE source='calendar' AND sent=0 ORDER BY at, user_id")]

    # ---- changes
    def test_one_calendar_for_every_phone(self):
        status, made = self.put(self.event())
        self.assertEqual((status, made["events"][0]["rev"]), (200, 1))
        self.assertEqual(self.call("GET", "/calendar", token="mom")[1]["events"][0]["title"], "Doctor")
        self.assertEqual(self.call("GET", "/calendar", token="nobody")[0], 401)

    def test_an_older_copy_never_lies_over_a_newer_one(self):
        self.put(self.event())
        self.assertEqual(self.put(self.event(title="Dr. Lee", rev=1), token="mom")[1]["events"][0]["rev"], 2)
        status, said = self.put(self.event(start="2026-12-30T14:30", end="2026-12-30T15:30", rev=1))
        self.assertEqual(status, 409)
        self.assertIn("another phone", said["detail"])
        self.assertEqual(self.put(remove=[{"id": "event-0001", "rev": 1}])[0], 409)
        self.assertEqual((self.events()["event-0001"]["title"], self.events()["event-0001"]["start"]), ("Dr. Lee", "2026-12-29T14:30"))
        self.assertEqual(self.put(remove=[{"id": "event-0001", "rev": 2}])[0], 200)
        self.assertEqual(self.events(), {})

    def test_a_retry_changes_nothing(self):
        self.put(self.event())
        self.assertEqual(self.put(self.event())[1]["events"][0]["rev"], 1)
        self.put(self.event(title="Dr. Lee", rev=1))
        self.assertEqual(self.put(self.event(title="Dr. Lee", rev=1))[1]["events"][0]["rev"], 2)
        self.put(remove=[{"id": "event-0001", "rev": 2}])
        self.assertEqual(self.put(remove=[{"id": "event-0001", "rev": 2}])[0], 200)

    def test_moving_one_day_of_a_series_is_whole_or_nothing(self):
        self.put(self.event(repeat="week"))
        moved = self.event("event-0002", start="2026-12-30T14:30", end="2026-12-30T15:30")
        self.assertEqual(self.put(moved, self.event(repeat="week", skips=["2026-12-29"], rev=9))[0], 409)
        self.assertEqual(list(self.events()), ["event-0001"])
        self.assertEqual(self.put(moved, self.event(repeat="week", skips=["2026-12-29"], rev=1))[0], 200)
        self.assertEqual(self.events()["event-0001"]["skips"], ["2026-12-29"])

    def test_what_makes_no_sense_is_refused(self):
        for bad in ({"title": " "}, {"id": "x"}, {"end": "2026-12-29T14:30"}, {"end": "2027-06-01T10:00"}, {"start": "tomorrow"}, {"repeat": "moon"}, {"remind": True}, {"remind": -5}, {"who": ["everyone"]}, {"sticker": "<b>"}, {"skips": ["x"], "repeat": "day"}):
            status, said = self.put(self.event(**bad))
            self.assertEqual(status, 400, bad)
            self.assertTrue(said["detail"], bad)
        self.assertEqual(self.events(), {})

    def test_old_days_stay_home_and_repeats_stay(self):
        self.put(self.event("event-old1", start="2020-01-01T10:00", end="2020-01-01T11:00"), self.event("event-old2", start="2020-01-01T10:00", end="2020-01-01T11:00", repeat="year"))
        self.assertEqual(list(self.events()), ["event-old2"])

    # ---- reminders
    def test_a_reminder_says_what_and_when_in_the_familys_clock(self):
        self.put(self.event(remind=60, notes="Bring the blue card"))
        self.app.calendar.plan(NOW)
        self.assertEqual(self.planned(), [("2026-12-29T18:30:00+00:00", "Doctor · 2:30 PM", "In 1 hour. Bring the blue card", None)])

    def test_the_day_before_is_the_same_hour_when_the_clocks_change(self):
        moment = datetime(2027, 3, 12, 12, tzinfo=timezone.utc)
        self.put(self.event(start="2027-03-14T14:30", end="2027-03-14T15:30", remind=1440))
        self.app.calendar.plan(moment)
        self.assertEqual([r[0] for r in self.planned()], ["2027-03-13T19:30:00+00:00"])

    def test_it_goes_to_whoever_it_is_for(self):
        self.put(self.event(remind=0, who=["user:mom"]))
        self.app.calendar.plan(NOW)
        self.assertEqual([r[3] for r in self.planned()], [1])
        self.put(self.event(remind=0, who=["user:mom", "child:3"], rev=1))  # the child is in it: every phone
        self.app.calendar.plan(NOW)
        self.assertEqual([r[3] for r in self.planned()], [None])
        self.put(self.event(remind=0, who=["user:mom", "user:dad"], rev=2))
        self.app.calendar.plan(NOW)
        self.assertEqual([r[3] for r in self.planned()], [1, 2])

    def test_it_follows_a_move_and_leaves_with_the_event(self):
        self.put(self.event(remind=10))
        self.app.calendar.plan(NOW)
        self.put(self.event(remind=10, start="2026-12-29T16:00", end="2026-12-29T17:00", rev=1))
        self.app.calendar.plan(NOW)
        self.assertEqual([(r[0], r[1]) for r in self.planned()], [("2026-12-29T20:50:00+00:00", "Doctor · 4:00 PM")])
        self.put(self.event(remind=10, start="2026-12-29T16:00", end="2026-12-29T17:00", done=["2026-12-29"], todo=True, rev=2))
        self.app.calendar.plan(NOW)
        self.assertEqual(self.planned(), [])

    def test_a_repeat_reminds_each_time_and_once(self):
        self.put(self.event(repeat="day", start="2026-12-01T08:00", end="2026-12-01T08:15", remind=0, title="Vitamin D"))
        self.app.calendar.plan(NOW)
        self.assertEqual([r[0] for r in self.planned()], ["2026-12-29T13:00:00+00:00", "2026-12-30T13:00:00+00:00"])
        sent = []
        self.app.delivery._deliver = sent.append
        self.addCleanup(self.app.delivery.__dict__.pop, "_deliver", None)
        for minutes in (0, 1, 6, 12):  # the loop looks again and again around the moment
            self.app.delivery.run_once(datetime(2026, 12, 29, 13, 0, 5, tzinfo=timezone.utc) + timedelta(minutes=minutes))
        self.assertEqual([r["title"] for r in sent], ["Vitamin D · 8:00 AM"])
        self.assertEqual(self.app.nudges.route(sent[0]), ("/calendar", None, False))

    def test_taken_off_the_inbox_it_stays_off(self):
        self.put(self.event(remind=60))
        self.app.calendar.plan(NOW)
        row = self.app.store.q("SELECT id, tag, at FROM reminders WHERE source='calendar'")[0]
        self.assertEqual(self.call("POST", "/reminders/skip", {"child": 3, "items": [row]})[1], {"skipped": 1})
        self.app.calendar.plan(NOW)
        self.assertEqual(self.planned(), [])

    def test_all_day_reminds_at_nine(self):
        self.put(self.event(allDay=True, start="2026-12-30T00:00", end="2026-12-30T00:00", remind=1440, title="Trash day"))
        self.app.calendar.plan(NOW)
        self.assertEqual(self.planned(), [("2026-12-29T14:00:00+00:00", "Trash day", "Tomorrow", None)])


for _name in [n for n in dir(base.EntriesTest) if n.startswith("test_")]:  # those run in test_entries.py
    setattr(CalendarTest, _name, None)

if __name__ == "__main__":
    unittest.main()
