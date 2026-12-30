"""Calendars read from a link: what Google and Apple write in the file, repeats, and what a link may not do."""
from __future__ import annotations

import http.server
import json
import os
import socket
import ssl
import tempfile
import threading
import unittest
from datetime import date, datetime, timedelta, timezone
from unittest import mock
from zoneinfo import ZoneInfo

import linked_calendars as linked
import test_entries as base

NY = ZoneInfo("America/New_York")
TODAY = date(2026, 12, 28)

# As Google writes it: CRLF, folded lines, a zone by name, UTC for some, escapes.
GOOGLE = "\r\n".join([
    "BEGIN:VCALENDAR", "PRODID:-//Google Inc//Google Calendar 70.9054//EN", "VERSION:2.0", "X-WR-CALNAME:Family", "X-WR-TIMEZONE:America/New_York",
    "BEGIN:VTIMEZONE", "TZID:America/New_York", "BEGIN:STANDARD", "DTSTART:19701101T020000", "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU", "END:STANDARD", "END:VTIMEZONE",
    "BEGIN:VEVENT", "DTSTART:20270105T151000Z", "DTEND:20270105T154000Z", "UID:visit@google.com", "SUMMARY:Appointment with Dr. Lee\\, Pediatrics",
    "LOCATION:12 Main St\\nSpringfield", "DESCRIPTION:Bring the blue card. This line is long enough to be folded by the w", " riter of the file.",
    "BEGIN:VALARM", "TRIGGER:-PT30M", "DESCRIPTION:This is an event reminder", "END:VALARM", "END:VEVENT",
    "BEGIN:VEVENT", "DTSTART;TZID=America/New_York:20261207T090000", "DTEND;TZID=America/New_York:20261207T093000", "RRULE:FREQ=WEEKLY;UNTIL=20270119T045959Z;BYDAY=MO", "EXDATE;TZID=America/New_York:20261228T090000", "UID:standup@google.com", "SUMMARY:Standup", "END:VEVENT",
    "BEGIN:VEVENT", "DTSTART;TZID=America/New_York:20270104T110000", "DTEND;TZID=America/New_York:20270104T113000", "RECURRENCE-ID;TZID=America/New_York:20270104T090000", "UID:standup@google.com", "SUMMARY:Standup (late)", "END:VEVENT",
    "BEGIN:VEVENT", "DTSTART;VALUE=DATE:20261230", "DTEND;VALUE=DATE:20270102", "UID:trip@google.com", "SUMMARY:Grandma visits", "END:VEVENT",
    "BEGIN:VEVENT", "DTSTART:20261229T170000Z", "DTEND:20261229T180000Z", "UID:off@google.com", "STATUS:CANCELLED", "SUMMARY:Called off", "END:VEVENT",
    "BEGIN:VEVENT", "DTSTART:20261229T170000Z", "DTEND:20261229T180000Z", "UID:secret@google.com", "CLASS:PRIVATE", "SUMMARY:Interview", "LOCATION:Somewhere", "END:VEVENT",
    "END:VCALENDAR", ""])

# As a doctor's app's "Add to calendar" ends up in iCloud: Apple's own parameters, one of them quoted with a colon in it.
APPLE = "\n".join([
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Apple Inc.//iOS 26.4//EN", "X-WR-CALNAME:Home",
    "BEGIN:VEVENT", "UID:1F0A", "DTSTART;TZID=America/New_York:20270106T101000", "DURATION:PT20M", "SUMMARY:Ada shots",
    'X-APPLE-STRUCTURED-LOCATION;VALUE=URI;X-ADDRESS="12 Main St: Suite 4";X-TITLE=Clinic:geo:1,2', "LOCATION:Clinic", "END:VEVENT", "END:VCALENDAR"])


def found(text, home=NY, today=TODAY):
    return linked.read(text, home, today)[1]


def event(*lines):
    return "\n".join(["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:u", "SUMMARY:X", *lines, "END:VEVENT", "END:VCALENDAR"])


class ReadTest(unittest.TestCase):
    def test_a_google_calendar(self):
        name, events = linked.read(GOOGLE, NY, TODAY)
        self.assertEqual(name, "Family")
        got = {(e["title"], e["start"], e["end"], e["allDay"]) for e in events}
        self.assertEqual(got, {
            ("Appointment with Dr. Lee, Pediatrics", "2027-01-05T10:10", "2027-01-05T10:40", False),
            ("Standup", "2026-12-07T09:00", "2026-12-07T09:30", False), ("Standup", "2026-12-14T09:00", "2026-12-14T09:30", False), ("Standup", "2026-12-21T09:00", "2026-12-21T09:30", False),
            ("Standup (late)", "2027-01-04T11:00", "2027-01-04T11:30", False), ("Standup", "2027-01-11T09:00", "2027-01-11T09:30", False), ("Standup", "2027-01-18T09:00", "2027-01-18T09:30", False),
            ("Grandma visits", "2026-12-30T00:00", "2027-01-01T00:00", True),
            ("Busy", "2026-12-29T12:00", "2026-12-29T13:00", False),
        })
        visit = next(e for e in events if e["title"].startswith("Appointment"))
        self.assertEqual((visit["sticker"], visit["place"], visit["notes"]), ("doctor", "12 Main St\nSpringfield", "Bring the blue card. This line is long enough to be folded by the writer of the file."))
        self.assertEqual(next(e for e in events if e["title"] == "Busy")["place"], "")
        self.assertEqual(len({e["id"] for e in events}), len(events))

    def test_an_icloud_calendar(self):
        (e,) = found(APPLE)
        self.assertEqual((e["title"], e["start"], e["end"], e["sticker"], e["place"]), ("Ada shots", "2027-01-06T10:10", "2027-01-06T10:30", "shots", "Clinic"))

    def test_a_repeat_keeps_its_hour_when_the_clocks_change(self):
        starts = [e["start"] for e in found(event("DTSTART;TZID=America/New_York:20270301T090000", "DTEND;TZID=America/New_York:20270301T100000", "RRULE:FREQ=WEEKLY;COUNT=4"))]
        self.assertEqual(starts, ["2027-03-01T09:00", "2027-03-08T09:00", "2027-03-15T09:00", "2027-03-22T09:00"])
        # One written in another zone moves on the family's clock in the weeks between the two changes.
        starts = [e["start"] for e in found(event("DTSTART;TZID=Europe/London:20270308T140000", "DURATION:PT1H", "RRULE:FREQ=WEEKLY;COUNT=4"))]
        self.assertEqual(starts, ["2027-03-08T09:00", "2027-03-15T10:00", "2027-03-22T10:00", "2027-03-29T09:00"])

    def test_the_rules_calendars_write(self):
        for rule, start, want in (
            ("FREQ=MONTHLY;BYDAY=2TU;COUNT=3", "20270112T100000", ["2027-01-12", "2027-02-09", "2027-03-09"]),
            ("FREQ=MONTHLY;BYDAY=-1FR;COUNT=2", "20270129T100000", ["2027-01-29", "2027-02-26"]),
            ("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20270113", "20270104T100000", ["2027-01-04", "2027-01-06"]),
            ("FREQ=DAILY;UNTIL=20270103", "20270101T100000", ["2027-01-01", "2027-01-02", "2027-01-03"]),
            ("FREQ=YEARLY", "19900102T100000", ["2027-01-02", "2028-01-02"]),
        ):
            self.assertEqual([e["start"][:10] for e in found(event(f"DTSTART:{start}", "DURATION:PT1H", f"RRULE:{rule}"))], want, rule)
        self.assertEqual([e["start"] for e in found(event("DTSTART;VALUE=DATE:20270101", "RRULE:FREQ=DAILY;COUNT=2"))], ["2027-01-01T00:00", "2027-01-02T00:00"])

    def test_other_clocks(self):
        self.assertEqual(found(event("DTSTART;TZID=Pacific Standard Time:20270105T100000", "DURATION:PT1H"))[0]["start"], "2027-01-05T13:00")
        self.assertEqual(found(event("DTSTART:20270105T100000", "DURATION:PT1H"))[0]["start"], "2027-01-05T10:00")
        self.assertEqual(found(event("DTSTART;TZID=/freeassociation.sourceforge.net/America/Chicago:20270105T100000"))[0]["start"], "2027-01-05T11:00")

    def test_the_zones_microsoft_and_others_write(self):
        """Outlook names zones in its own words; the file's own rules, or the offset in the name, say what they are."""
        rules = ["BEGIN:VTIMEZONE", "TZID:Israel Standard Time", "BEGIN:STANDARD", "DTSTART:16010101T020000", "TZOFFSETFROM:+0300", "TZOFFSETTO:+0200", "RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=10", "END:STANDARD",
                 "BEGIN:DAYLIGHT", "DTSTART:16010101T020000", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0300", "RRULE:FREQ=YEARLY;BYDAY=-1FR;BYMONTH=3", "END:DAYLIGHT", "END:VTIMEZONE"]
        body = event("DTSTART;TZID=Israel Standard Time:20270105T170000", "DTEND;TZID=Israel Standard Time:20270105T180000").split("\n")
        self.assertEqual([e["start"] for e in found("\n".join(body[:1] + rules + body[1:]))], ["2027-01-05T10:00"])
        for name, clock in (('"(UTC-08:00) Pacific Time (US & Canada)"', "2027-01-05T12:00"), ("tzone://Microsoft/Utc", "2027-01-05T04:00")):
            with self.subTest(name):
                self.assertEqual([e["start"] for e in found(event(f"DTSTART;TZID={name}:20270105T090000", f"DTEND;TZID={name}:20270105T100000"))], [clock])

    def test_a_night_over_the_clock_change_ends_when_it_says(self):
        (e,) = found(event("DTSTART;TZID=America/New_York:20270313T220000", "DTEND;TZID=America/New_York:20270314T070000"))
        self.assertEqual((e["start"], e["end"]), ("2027-03-13T22:00", "2027-03-14T07:00"))

    def test_a_day_left_out_by_its_date_alone(self):
        starts = [e["start"] for e in found(event("DTSTART;TZID=America/New_York:20270105T090000", "DTEND;TZID=America/New_York:20270105T100000", "RRULE:FREQ=WEEKLY;COUNT=3", "EXDATE;VALUE=DATE:20270112"))]
        self.assertEqual(starts, ["2027-01-05T09:00", "2027-01-19T09:00"])

    def test_what_nobody_can_read_leaves_the_rest(self):
        broken = GOOGLE.replace("END:VCALENDAR", "BEGIN:VEVENT\r\nDTSTART:soon\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nSUMMARY:no start\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTSTART:20270101T000000\r\nRRULE:FREQ=SECONDLY\r\nEND:VEVENT\r\nEND:VCALENDAR")
        self.assertEqual(len(found(broken)), len(found(GOOGLE)))
        for text in ("<!doctype html><title>Sign in</title>", "", "{}"):
            with self.assertRaises(linked.LinkError):
                found(text)

    def test_only_the_time_near_now(self):
        self.assertEqual(found(event("DTSTART:20200105T100000", "DURATION:PT1H")), [])
        year = found(event("DTSTART:20200101T100000", "DURATION:PT1H", "RRULE:FREQ=DAILY"))
        self.assertTrue(455 <= len(year) <= 465, len(year))

    def test_which_drawing(self):
        for title, sticker in (("Kaiser Permanente visit", "doctor"), ("Dr. Lee", "doctor"), ("Flu shot", "shots"), ("Drive to work", None), ("Leo's birthday", "cake"), ("Appt", "doctor"), ("Drinks", None)):
            self.assertEqual(found(event("DTSTART:20270105T100000").replace("SUMMARY:X", f"SUMMARY:{title}"))[0]["sticker"], sticker, title)


class FetchTest(unittest.TestCase):
    def test_what_is_no_calendar_link(self):
        for url in ("", "http://example.org/a.ics", "file:///etc/passwd", "https://", "ftp://x/y", "https://me:pw@example.org/a.ics", "https://example.org/a b.ics"):
            with self.assertRaises(linked.LinkError, msg=url):
                linked.tidy(url)
        self.assertEqual(linked.tidy(" webcal://p01.example.org/published/2/abc "), "https://p01.example.org/published/2/abc")

    def test_a_link_is_no_way_to_look_around_the_house(self):
        for address in ("127.0.0.1", "172.16.0.5", "10.0.0.5", "169.254.169.254", "::1", "fd00::1"):
            with mock.patch("socket.getaddrinfo", return_value=[(2, 1, 6, "", (address, 443))]), mock.patch("socket.create_connection") as opened:
                with self.assertRaises(linked.LinkError) as said:
                    linked.fetch("https://calendar.example.org/a.ics")
                self.assertTrue(said.exception.refused)
                opened.assert_not_called()

    def test_over_the_wire(self):
        answers = {"/a.ics": (200, GOOGLE), "/gone": (404, ""), "/busy": (503, ""), "/round": (302, "/round"), "/moved": (302, "/a.ics"), "/out": (302, "ftp://x/y")}

        class Page(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                status, body = answers[self.path]
                self.send_response(status)
                if status == 302:
                    self.send_header("Location", body)
                self.end_headers()
                self.wfile.write(body.encode())

            def log_message(self, *a):
                pass

        server = http.server.HTTPServer(("127.0.0.1", 0), Page)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        at = f"http://127.0.0.1:{server.server_port}"
        with mock.patch.dict(os.environ, {"BRAMBLE_CALENDAR_LAN": "1"}):
            self.assertEqual(linked.fetch(at + "/a.ics"), GOOGLE)
            self.assertEqual(linked.fetch(at + "/moved"), GOOGLE)
            for path, refused in (("/gone", True), ("/busy", False), ("/round", True), ("/out", True)):
                with self.assertRaises(linked.LinkError, msg=path) as said:
                    linked.fetch(at + path)
                self.assertEqual(said.exception.refused, refused, path)

    def test_over_tls_the_name_is_checked_and_the_first_dead_address_passed_over(self):
        from cryptography import x509
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import ec

        key, name, now = ec.generate_private_key(ec.SECP256R1()), x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "test")]), datetime.now(timezone.utc)
        cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(1).not_valid_before(now - timedelta(days=1)).not_valid_after(now + timedelta(days=1))
                .add_extension(x509.SubjectAlternativeName([x509.DNSName("calendar.example.org")]), False).add_extension(x509.BasicConstraints(True, None), True).add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), False)
                .add_extension(x509.KeyUsage(True, False, False, False, False, True, True, False, False), True).sign(key, hashes.SHA256()))
        pem = os.path.join(tempfile.mkdtemp(), "cert.pem")
        with open(pem, "wb") as f:
            f.write(cert.public_bytes(serialization.Encoding.PEM) + key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
        hosts = []

        class Page(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                hosts.append(self.headers["Host"])
                self.send_response(200)
                self.end_headers()
                self.wfile.write(APPLE.encode())

            def log_message(self, *a):
                pass

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Page)
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(pem)
        server.socket = ctx.wrap_socket(server.socket, server_side=True)
        server.handle_error = lambda *a: None
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        trusting = ssl.create_default_context(cafile=pem)
        asked = [(2, 1, 6, "", (a, 443)) for a in ("93.184.216.34", "93.184.216.35")]

        def connect(address, timeout):
            if address[0].endswith(".34"):
                raise OSError("unreachable")
            sock = socket.socket()  # not create_connection, which would look the address up in the stand-in above
            sock.connect(server.server_address)
            return sock

        with mock.patch("socket.getaddrinfo", return_value=asked), mock.patch("socket.create_connection", connect), mock.patch("ssl.create_default_context", return_value=trusting):
            self.assertEqual(linked.fetch("webcal://calendar.example.org/a"), APPLE)
            self.assertEqual(hosts, ["calendar.example.org"])
            with self.assertRaises(linked.LinkError) as said:
                linked.fetch("https://other.example.org/a")
            self.assertFalse(said.exception.refused)


class LinkedTest(base.EntriesTest):
    def setUp(self):
        super().setUp()
        for t in ("linked_calendars", "family_events"):
            self.app.store.x(f"DELETE FROM {t}")
        self.app.config_set("time_zone", "America/New_York")
        self.links = self.app.calendar.links
        self.files = {"https://calendar.example.org/secret-1.ics": GOOGLE, "https://p01.example.org/secret-2": APPLE}

        def get(url):
            got = self.files.get(url)
            if isinstance(got, Exception) or got is None:
                raise got or linked.LinkError("gone", refused=True)
            return got

        self.links.get = get
        self.addCleanup(setattr, self.links, "get", linked.fetch)
        day = mock.patch.object(linked.LinkedCalendars, "_today", return_value=TODAY)
        day.start()
        self.addCleanup(day.stop)

    def tearDown(self):
        self.app.config_set("time_zone", None)
        self.app.store.x("DELETE FROM linked_calendars")

    def add(self, url="https://calendar.example.org/secret-1.ics", **over):
        return self.call("POST", "/calendar/links", {"url": url, "who": [], **over})

    def titles(self):
        return [e["title"] for e in self.call("GET", "/calendar/linked")[1]["events"]]

    def test_added_read_and_taken_off(self):
        status, said = self.add(who=["user:mom"])
        self.assertEqual(status, 201)
        (row,) = said["calendars"]
        self.assertEqual((row["name"], row["host"], row["who"], row["problem"], row["attention"], row["events"]), ("Family", "calendar.example.org", ["user:mom"], None, False, 9))
        self.assertNotIn("secret-1", json.dumps(said))  # whoever has the link can read the calendar
        got = self.call("GET", "/calendar/linked", token="mom")[1]["events"]
        self.assertEqual({(e["from"], tuple(e["who"])) for e in got}, {("Family", ("user:mom",))})
        self.assertEqual(self.call("GET", "/calendar")[1]["events"], [])  # Bramble's own list is only its own
        self.assertEqual(self.call("GET", "/calendar/linked", token="nobody")[0], 401)
        self.call("PATCH", f"/calendar/links/{row['id']}", {"name": "Work", "who": []})
        self.assertEqual({(e["from"], tuple(e["who"])) for e in self.call("GET", "/calendar/linked")[1]["events"]}, {("Work", ())})
        self.assertEqual(self.call("DELETE", f"/calendar/links/{row['id']}")[1]["calendars"], [])
        self.assertEqual(self.titles(), [])
        self.assertEqual(self.call("DELETE", f"/calendar/links/{row['id']}")[0], 404)

    def test_a_wrong_link_is_said_and_not_kept(self):
        for bad in ({"url": "hello"}, {"url": "https://calendar.example.org/none"}, {"who": ["everyone"]}):
            status, said = self.add(**bad)
            self.assertEqual(status, 400, bad)
            self.assertTrue(said["detail"])
        self.add()
        self.assertIn("already", self.add()[1]["detail"])
        self.assertEqual(len(self.call("GET", "/calendar/links")[1]["calendars"]), 1)

    def test_it_follows_the_calendar(self):
        self.add()
        self.files["https://calendar.example.org/secret-1.ics"] = GOOGLE.replace("DTSTART:20270105T151000Z", "DTSTART:20270105T193000Z").replace("DTEND:20270105T154000Z", "DTEND:20270105T200000Z").replace("SUMMARY:Grandma visits", "STATUS:CANCELLED\r\nSUMMARY:Grandma visits")
        self.call("POST", "/calendar/links/sync")
        got = {e["title"]: e["start"] for e in self.call("GET", "/calendar/linked")[1]["events"]}
        self.assertEqual(got["Appointment with Dr. Lee, Pediatrics"], "2027-01-05T14:30")
        self.assertNotIn("Grandma visits", got)

    def test_when_it_does_not_answer_the_last_reading_stays(self):
        self.add()
        url = "https://calendar.example.org/secret-1.ics"
        before = self.titles()
        self.files[url] = linked.LinkError("The calendar did not answer.", 502)
        self.links.sync()
        self.assertEqual(self.titles(), before)
        (row,) = self.links.status()["calendars"]
        self.assertEqual((row["problem"], row["attention"]), ("The calendar did not answer.", False))
        self.assertTrue(self.links.status(datetime.now(timezone.utc) + timedelta(hours=7))["calendars"][0]["attention"])
        self.files[url] = linked.LinkError("Copy its link again.", refused=True)
        self.links.sync()
        self.assertTrue(self.links.status()["calendars"][0]["attention"])
        self.files[url] = GOOGLE
        self.links.sync()
        self.assertEqual((self.links.status()["calendars"][0]["problem"], self.links.status()["calendars"][0]["attention"]), (None, False))

    def test_one_event_on_both_parents_calendars_is_one(self):
        self.files["https://p01.example.org/secret-2"] = GOOGLE
        self.add(who=["user:mom"])
        self.add("https://p01.example.org/secret-2", who=["user:dad"])
        got = self.call("GET", "/calendar/linked")[1]["events"]
        self.assertEqual((len(got), {tuple(e["who"]) for e in got}), (9, {("user:mom", "user:dad")}))

    # ---- what comes next, for the widget
    def test_what_comes_next(self):
        self.add(who=["user:mom"])
        own = lambda ident, **over: {"id": ident, "title": "Walk", "sticker": "walk", "start": "2026-12-28T17:00", "end": "2026-12-28T17:45", "allDay": False, "who": [], "repeat": None, "remind": None, **over}  # noqa: E731
        self.assertEqual(self.call("PUT", "/calendar", {"child": 3, "put": [
            own("event-0001"), own("event-0002", title="Vitamin D", repeat="day", start="2026-12-01T20:00", end="2026-12-01T20:10"),
            own("event-0003", title="Over", start="2026-12-28T08:00", end="2026-12-28T09:00"), own("event-0004", title="Bins", repeat="week", start="2026-12-02T07:00", end="2026-12-02T07:10", todo=True, done=["2026-12-30"]),
        ], "remove": []})[0], 200)
        now = datetime(2026, 12, 28, 15, 0, tzinfo=timezone.utc)
        got = [(e["title"], e["start"]) for e in self.app.calendar.upcoming(14, now)]
        self.assertEqual(got, [
            ("Walk", "2026-12-28T17:00"), ("Vitamin D", "2026-12-28T20:00"), ("Busy", "2026-12-29T12:00"), ("Grandma visits", "2026-12-30T00:00"), ("Standup (late)", "2027-01-04T11:00"),
            ("Appointment with Dr. Lee, Pediatrics", "2027-01-05T10:10"), ("Bins", "2027-01-06T07:00"), ("Standup", "2027-01-11T09:00"),
        ])
        # On its last day a visit of several days still counts as today, ahead of the clock's events.
        self.assertEqual(self.app.calendar.upcoming(1, datetime(2027, 1, 1, 15, 0, tzinfo=timezone.utc))[0]["title"], "Grandma visits")
        self.assertEqual(self.call("GET", "/calendar/next?days=5")[0], 200)


for _name in [n for n in dir(base.EntriesTest) if n.startswith("test_")]:  # those run in test_entries.py
    setattr(LinkedTest, _name, None)

if __name__ == "__main__":
    unittest.main()
