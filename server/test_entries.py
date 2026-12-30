"""An entry sent once, twice, late, or half way: one entry in Baby Buddy, and the stash in step with it."""
from __future__ import annotations

import json
import os
import re
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bramble_server as bs  # noqa: E402


def iso(**ago) -> str:
    return (datetime.now(timezone.utc) - timedelta(**ago)).isoformat()


class BabyBuddy(BaseHTTPRequestHandler):
    """Enough of Baby Buddy: lists, no overlaps, nothing in the future. `after` loses the reply, `down` answers 502."""

    rows: dict[str, dict[int, dict]] = {}
    next_id = 1
    after = False  # save, then drop the connection
    down = False
    no_tags = False
    timers_stuck = False

    def _send(self, status: int, body=None):
        raw = json.dumps(body).encode() if body is not None else b""
        self.send_response(status)
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _go(self):
        cls = type(self)
        url = urlparse(self.path)
        size = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(size)) if size else {}
        if url.path == "/api/profile":
            token = (self.headers.get("Authorization") or "")[6:]
            return self._send(200, {"user": {"id": 7 if token == "dad" else 8, "username": token}}) if token in ("mom", "dad") else self._send(403, {"detail": "Invalid token."})
        if cls.down:
            return self._send(502)
        m = re.match(r"^/api/([a-z-]+)/(?:(\d+)/)?$", url.path)
        table = cls.rows.setdefault(m.group(1), {})
        if m.group(2) is None and self.command == "GET":
            q = {k: v[0] for k, v in parse_qs(url.query).items()}
            lo, hi = q.get("start_min") or q.get("date_min"), q.get("start_max") or q.get("date_max")
            when = lambda r: bs.parse_iso(r.get("start") or r.get("time") or r["date"])  # noqa: E731
            found = [r for r in table.values() if not lo or bs.parse_iso(lo) <= when(r) <= bs.parse_iso(hi)]
            return self._send(200, {"count": len(found), "results": found})
        if self.command == "POST":
            for f in ("start", "end", "time"):
                if body.get(f) and bs.parse_iso(body[f]) > datetime.now(timezone.utc):
                    return self._send(400, {f: ["Date/time can not be in the future."]})
            if cls.no_tags and body.get("tags"):
                return self._send(403, {"detail": "You do not have permission to perform this action."})
            if "end" in body and any(bs.parse_iso(r["start"]) < bs.parse_iso(body["end"]) and bs.parse_iso(r["end"]) > bs.parse_iso(body["start"]) for r in table.values()):
                return self._send(400, {"non_field_errors": ["Another entry intersects the specified time period."]})
            row = {"id": cls.next_id, "tags": [], "notes": "", **body}
            row["notes"] = row["notes"].strip()  # as Django's forms and serializers do
            cls.next_id += 1
            table[row["id"]] = row
            if cls.after:
                self.close_connection = True
                self.connection.close()
                return
            return self._send(201, row)
        row = table.get(int(m.group(2)))
        if not row:
            return self._send(404, {"detail": "Not found."})
        if self.command == "PATCH":
            row.update(body)
        if self.command == "DELETE":
            if cls.timers_stuck and m.group(1) == "timers":
                return self._send(500)
            del table[row["id"]]
            return self._send(204)
        return self._send(200, row)

    do_GET = do_POST = do_PATCH = do_DELETE = _go

    def log_message(self, *a):
        pass

    def handle_one_request(self):
        try:
            super().handle_one_request()
        except (ValueError, OSError):  # the connection dropped on purpose
            self.close_connection = True


class EntriesTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.bb = HTTPServer(("127.0.0.1", 0), BabyBuddy)
        threading.Thread(target=cls.bb.serve_forever, daemon=True).start()
        cls.tmp = tempfile.TemporaryDirectory()
        cls.app, _ = bs.build(os.path.join(cls.tmp.name, "t.db"), os.path.join(cls.tmp.name, "vapid"), f"http://127.0.0.1:{cls.bb.server_port}")
        cls.srv = bs.serve("127.0.0.1", 0, cls.app)
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        for s in (cls.srv, cls.bb):
            s.shutdown()
            s.server_close()
        cls.app.store.conn.close()
        cls.tmp.cleanup()

    def setUp(self):
        BabyBuddy.rows, BabyBuddy.after, BabyBuddy.down, BabyBuddy.no_tags = {}, False, False, False
        BabyBuddy.timers_stuck = False
        for t in ("entries_sent", "milk_bags", "milk_uses", "milk_travel_labels", "activities"):
            self.app.store.x(f"DELETE FROM {t}")

    def call(self, method, path, body=None, token="dad"):
        req = urllib.request.Request(f"http://127.0.0.1:{self.srv.server_port}/bramble{path}", data=json.dumps(body).encode() if body is not None else None, method=method, headers={"Authorization": f"Token {token}"})
        try:
            with urllib.request.urlopen(req) as res:
                raw = res.read()
                return res.status, json.loads(raw) if raw else None
        except urllib.error.HTTPError as e:
            raw = e.read()
            e.close()
            return e.code, json.loads(raw) if raw else None

    def bag(self, ml=100, **more):
        return self.call("POST", "/milk", {"child": 1, "pumped_at": iso(hours=2), "volume_ml": ml, **more})[1]

    def left(self, bag):
        return self.call("GET", f"/milk/{bag['id']}")[1]["remaining_ml"]

    def bottle(self, amount=60, by="dad", **ago):
        at = iso(**(ago or {"minutes": 10}))
        return {"child": 1, "start": at, "end": at, "type": "breast milk", "method": "bottle", "amount": amount, "tags": [f"caregiver:{by}"]}

    def feeds(self):
        return list(BabyBuddy.rows.get("feedings", {}).values())

    def test_a_bottle_and_its_milk_are_one_step_and_sending_it_again_changes_nothing(self):
        bag = self.bag()
        body = self.bottle()
        ask = {"kind": "feedings", "body": body, "takes": [{"bag": bag["id"], "amount_ml": 60}], "at": body["start"]}
        status, first = self.call("PUT", "/entries/key-00001", ask)
        self.assertEqual((status, first["note"], self.left(bag)), (200, None, 40))
        self.assertEqual(self.call("PUT", "/entries/key-00001", {**ask, "late": True})[1]["entry"]["id"], first["entry"]["id"])
        self.assertEqual((len(self.feeds()), self.left(bag)), (1, 40))

    def test_sent_at_once_a_refusal_by_the_stash_saves_nothing(self):
        bag = self.bag(50)
        status, answer = self.call("PUT", "/entries/key-00002", {"kind": "feedings", "body": self.bottle(80), "takes": [{"bag": bag["id"], "amount_ml": 80}]})
        self.assertEqual(status, 400)
        self.assertIn("Only 50 mL", answer["detail"])
        self.assertTrue(answer["stash"])  # the simple screen tells this from a refusal of the feed itself
        self.assertEqual((self.feeds(), self.left(bag)), ([], 50))
        # The same sheet, corrected, goes through under the same key.
        self.assertEqual(self.call("PUT", "/entries/key-00002", {"kind": "feedings", "body": self.bottle(50), "takes": [{"bag": bag["id"], "amount_ml": 50}]})[0], 200)

    def test_sent_late_the_feed_is_kept_and_the_milk_is_asked_about(self):
        bag = self.bag(50)
        self.call("PUT", "/entries/key-mom-1", {"kind": "feedings", "body": self.bottle(40, "mom", hours=1), "takes": [{"bag": bag["id"], "amount_ml": 40}]}, token="mom")
        body = self.bottle(50, hours=3)
        ask = {"kind": "feedings", "body": body, "takes": [{"bag": bag["id"], "amount_ml": 50}], "late": True}
        status, answer = self.call("PUT", "/entries/key-00003", ask)
        self.assertEqual(status, 200)
        self.assertIn("Only 10 mL", answer["note"])
        self.assertEqual((len(self.feeds()), self.left(bag)), (2, 10))
        self.assertEqual(self.call("PUT", "/entries/key-00003", ask)[1]["note"], answer["note"])

    def test_a_lost_reply_does_not_make_a_second_entry(self):
        BabyBuddy.after = True
        ask = {"kind": "changes", "body": {"child": 1, "time": iso(minutes=5), "wet": True, "solid": False, "tags": ["caregiver:dad"]}}
        self.assertEqual(self.call("PUT", "/entries/key-00004", ask)[0], 503)
        BabyBuddy.after = False
        self.assertEqual(len(BabyBuddy.rows["changes"]), 1)
        status, answer = self.call("PUT", "/entries/key-00004", {**ask, "late": True})
        self.assertEqual((status, answer["entry"]["id"], len(BabyBuddy.rows["changes"])), (200, next(iter(BabyBuddy.rows["changes"])), 1))
        # Two diapers that look alike are two diapers: the found entry belongs to its key only.
        BabyBuddy.down = True
        self.assertEqual(self.call("PUT", "/entries/key-00005", ask)[0], 503)
        BabyBuddy.down = False
        self.call("PUT", "/entries/key-00005", {**ask, "late": True})
        self.assertEqual(len(BabyBuddy.rows["changes"]), 2)

    def test_an_entry_changed_or_taken_back_on_the_phone_after_a_lost_reply(self):
        bag = self.bag()
        body = self.bottle(60)
        BabyBuddy.after = True
        self.call("PUT", "/entries/key-00006", {"kind": "feedings", "body": body, "takes": [{"bag": bag["id"], "amount_ml": 60}]})
        BabyBuddy.after = False
        status, answer = self.call("PUT", "/entries/key-00006", {"kind": "feedings", "body": {**body, "amount": 30}, "takes": [{"bag": bag["id"], "amount_ml": 30}], "late": True})
        self.assertEqual((status, answer["entry"]["amount"], len(self.feeds()), self.left(bag)), (200, 30, 1, 70))
        self.assertEqual(self.call("DELETE", "/entries/key-00006")[0], 204)
        self.assertEqual((self.feeds(), self.left(bag)), ([], 100))
        # A slow first try landing after that does nothing; nor does one whose cancel came first.
        self.assertEqual(self.call("PUT", "/entries/key-00006", {"kind": "feedings", "body": body})[0], 410)
        self.assertEqual(self.call("DELETE", "/entries/key-00007")[0], 204)
        self.assertEqual(self.call("PUT", "/entries/key-00007", {"kind": "feedings", "body": body})[0], 410)
        self.assertEqual(self.feeds(), [])

    def test_a_late_feed_close_to_somebody_elses_is_asked_about_first(self):
        self.call("PUT", "/entries/key-mom-2", {"kind": "feedings", "body": self.bottle(60, "mom", minutes=125)}, token="mom")
        ask = {"kind": "feedings", "body": self.bottle(60, hours=2), "late": True}
        status, answer = self.call("PUT", "/entries/key-00008", ask)
        self.assertEqual((status, answer["twin"]["tags"], len(self.feeds())), (409, ["caregiver:mom"], 1))
        self.assertEqual(self.call("PUT", "/entries/key-00008", {**ask, "force": True})[0], 200)
        # One sent at once is not: the sheet has already said that somebody logged one.
        self.assertEqual(self.call("PUT", "/entries/key-00010", {"kind": "feedings", "body": self.bottle(20, minutes=122)})[0], 200)
        med = {"child": 1, "time": iso(hours=1), "name": "Vitamin D drops", "dosage": 1, "dosage_unit": "drops"}
        self.call("PUT", "/entries/key-mom-3", {"kind": "medication", "body": {**med, "tags": ["caregiver:mom"]}}, token="mom")
        mine = {**med, "tags": ["caregiver:dad"]}
        self.assertEqual(self.call("PUT", "/entries/key-00011", {"kind": "medication", "body": {**mine, "name": "vitamin d drops "}, "late": True})[0], 409)
        self.assertEqual(self.call("PUT", "/entries/key-00012", {"kind": "medication", "body": {**mine, "name": "Something else"}, "late": True})[0], 200)

    def test_a_pumping_session_fills_its_bag_once_and_a_bad_sticker_does_not_lose_the_milk(self):
        start = iso(hours=5)
        body = {"child": 1, "start": start, "end": iso(hours=4, minutes=40), "amount": 90, "tags": []}
        draft = {"pumped_at": start, "volume_ml": 90, "location": "room"}
        status, first = self.call("PUT", "/entries/key-00013", {"kind": "pumping", "body": body, "bag": draft, "late": True})
        self.assertEqual((status, first["bag"]["pumping_id"], first["bag"]["remaining_ml"]), (200, first["entry"]["id"], 90))
        again = self.call("PUT", "/entries/key-00013", {"kind": "pumping", "body": {**body, "amount": 80}, "bag": {**draft, "volume_ml": 80}, "late": True})[1]
        self.assertEqual((again["bag"]["id"], again["bag"]["volume_ml"], again["entry"]["amount"]), (first["bag"]["id"], 80, 80))
        self.assertEqual(self.call("DELETE", "/entries/key-00013")[0], 204)
        self.assertEqual(self.call("GET", f"/milk/{first['bag']['id']}")[1]["status"], "discarded")
        other = {**body, "start": iso(hours=8), "end": iso(hours=7, minutes=40)}
        ask = {"kind": "pumping", "body": other, "bag": {**draft, "pumped_at": other["start"], "travel_code": "ZZZZZZ"}}
        self.assertEqual(self.call("PUT", "/entries/key-00014", ask)[0], 400)
        self.assertEqual(BabyBuddy.rows["pumping"], {})
        late = self.call("PUT", "/entries/key-00014", {**ask, "late": True})[1]
        self.assertIn(f"in the stash as {late['bag']['code']}", late["note"])

    def test_a_bag_its_label_sheet_already_made_becomes_the_sessions_own(self):
        bag = self.bag(60)
        body = {"child": 1, "start": iso(hours=1), "end": iso(minutes=40), "amount": 80, "tags": ["caregiver:dad"]}
        ask = {"kind": "pumping", "body": body, "bag": {"id": bag["id"], "pumped_at": bag["pumped_at"], "volume_ml": 80, "location": "fridge"}}
        status, answer = self.call("PUT", "/entries/key-00020", ask)
        self.assertEqual((status, answer["bag"]["id"], answer["bag"]["volume_ml"]), (200, bag["id"], 80))
        self.assertEqual(answer["bag"]["pumping_id"], answer["entry"]["id"])
        self.call("PUT", "/entries/key-00020", {**ask, "late": True})
        self.assertEqual(len(self.call("GET", "/milk?child=1")[1]), 1)
        # A bag that has gone since is said, and at the sheet nothing is half saved.
        status, answer = self.call("PUT", "/entries/key-00021", {**ask, "body": {**body, "start": iso(hours=4), "end": iso(hours=3)}, "bag": {**ask["bag"], "id": 9999}})
        self.assertEqual((status, answer["stash"], len(BabyBuddy.rows["pumping"])), (400, True, 1))

    def test_a_timer_stops_with_its_entry_and_only_once(self):
        BabyBuddy.rows["timers"] = {900: {"id": 900}}
        ask = {"kind": "sleep", "body": {"child": 1, "start": iso(hours=2), "end": iso(minutes=-1), "nap": True}, "timer": 900}
        status, answer = self.call("PUT", "/entries/key-00015", ask)
        self.assertEqual((status, BabyBuddy.rows["timers"]), (200, {}))  # and a clock a minute ahead is now, not the future
        self.assertLessEqual(bs.parse_iso(answer["entry"]["end"]), datetime.now(timezone.utc))
        self.assertIn("already stopped", self.call("PUT", "/entries/key-00016", ask)[1]["detail"])
        self.assertEqual(self.call("PUT", "/entries/key-00017", {**ask, "late": True})[0], 400)  # Baby Buddy's own rule: they overlap

    def test_a_note_ending_in_a_space_is_found_again_after_a_lost_reply(self):
        BabyBuddy.after = True
        ask = {"kind": "changes", "body": {"child": 1, "time": iso(minutes=5), "wet": True, "solid": False, "notes": "Rash looks better \n", "tags": []}}
        self.assertEqual(self.call("PUT", "/entries/key-00030", ask)[0], 503)
        BabyBuddy.after = False
        self.assertEqual(self.call("PUT", "/entries/key-00030", {**ask, "late": True})[0], 200)
        self.assertEqual(len(BabyBuddy.rows["changes"]), 1)

    def test_a_note_added_later_leaves_what_the_other_phone_did_meanwhile(self):
        start = iso(hours=5)
        body = {"child": 1, "start": start, "end": iso(hours=4, minutes=40), "amount": 90, "tags": [], "notes": ""}
        ask = {"kind": "pumping", "body": body, "bag": {"pumped_at": start, "volume_ml": 90, "location": "fridge"}}
        bag = self.call("PUT", "/entries/key-00031", ask)[1]["bag"]
        self.call("PATCH", f"/milk/{bag['id']}", {"location": "freezer"}, token="mom")
        again = self.call("PUT", "/entries/key-00031", {**ask, "body": {**body, "notes": "Left first"}, "late": True})[1]
        self.assertEqual((again["entry"]["notes"], again["bag"]["location"], again["bag"]["thawed"]), ("Left first", "freezer", False))
        # The same for a feed: her correction of the amount and the milk stays, his note is added.
        bag = self.bag()
        body = {**self.bottle(60), "notes": ""}
        ask = {"kind": "feedings", "body": body, "takes": [{"bag": bag["id"], "amount_ml": 60}], "at": body["start"]}
        feed = self.call("PUT", "/entries/key-00032", ask)[1]["entry"]["id"]
        BabyBuddy.rows["feedings"][feed]["amount"] = 40
        self.call("PUT", f"/milk/feeding/{feed}", {"takes": [{"bag": bag["id"], "amount_ml": 40}]}, token="mom")
        self.call("PUT", "/entries/key-00032", {**ask, "body": {**body, "notes": "Sleepy"}, "late": True})
        self.assertEqual((BabyBuddy.rows["feedings"][feed]["amount"], BabyBuddy.rows["feedings"][feed]["notes"], self.left(bag)), (40, "Sleepy", 60))

    def test_a_refused_save_leaves_the_bag_its_label_sheet_had_made(self):
        bag = self.bag(90)
        body = {"child": 1, "start": iso(hours=2), "end": iso(hours=1, minutes=40), "amount": 90, "tags": []}
        draft = {"id": bag["id"], "pumped_at": bag["pumped_at"], "volume_ml": 90, "location": "fridge"}
        self.assertEqual(self.call("PUT", "/entries/key-00033", {"kind": "pumping", "body": body, "bag": {**draft, "travel_code": "ZZZZZZ"}})[0], 400)
        now = self.call("GET", f"/milk/{bag['id']}")[1]
        self.assertEqual((now["status"], now["pumping_id"], BabyBuddy.rows["pumping"]), ("stored", None, {}))
        saved = self.call("PUT", "/entries/key-00033", {"kind": "pumping", "body": body, "bag": draft})[1]
        self.assertEqual((saved["bag"]["id"], saved["bag"]["status"]), (bag["id"], "stored"))

    def test_the_label_and_save_of_one_sheet_are_one_bag_whichever_comes_first(self):
        start = iso(hours=2)
        body = {"child": 1, "start": start, "end": iso(hours=1, minutes=40), "amount": 90, "tags": []}
        for key, first in (("sheet-key-0001", "label"), ("sheet-key-0002", "save")):
            BabyBuddy.rows.pop("pumping", None)
            self.app.store.x("DELETE FROM milk_bags")
            label = lambda: self.call("POST", "/milk", {"child": 1, "pumped_at": start, "volume_ml": 80, "client_key": key})  # noqa: B023, E731
            save = lambda: self.call("PUT", f"/entries/{key}-e", {"kind": "pumping", "body": body, "bag": {"pumped_at": start, "volume_ml": 90, "location": "fridge", "client_key": key}})  # noqa: B023, E731
            for step in (label, save) if first == "label" else (save, label):
                self.assertIn(step()[0], (200, 201))
            bags = self.call("GET", "/milk?child=1")[1]
            self.assertEqual([(b["volume_ml"], b["pumping_id"] is not None) for b in bags], [(90, True)], first)

    def test_a_timer_that_would_not_stop_is_tried_again(self):
        BabyBuddy.rows["timers"] = {901: {"id": 901}}
        BabyBuddy.timers_stuck = True
        ask = {"kind": "sleep", "body": {"child": 1, "start": iso(hours=2), "end": iso(hours=1), "nap": True}, "timer": 901}
        self.assertEqual(self.call("PUT", "/entries/key-00034", ask)[0], 503)
        BabyBuddy.timers_stuck = False
        self.assertEqual(self.call("PUT", "/entries/key-00034", {**ask, "late": True})[0], 200)
        self.assertEqual((BabyBuddy.rows["timers"], len(BabyBuddy.rows["sleep"])), ({}, 1))

    def test_formula_and_breast_milk_are_not_one_feed(self):
        bag = self.bag()
        made = self.call("POST", "/milk/batch", {"child": 1, "formula_ml": 200, "mix": "x"})[1]
        body = self.bottle(60)
        both = [{"bag": bag["id"], "amount_ml": 30}, {"bag": made["id"], "amount_ml": 30}]
        self.assertIn("two bottles", self.call("PUT", "/entries/key-00035", {"kind": "feedings", "body": body, "takes": both})[1]["detail"])
        self.assertEqual(self.feeds(), [])

    def test_the_companions_own_entries_and_a_login_without_tags(self):
        ask = {"kind": "activities", "body": {"child": 1, "type": "bath", "start": iso(hours=1), "end": None, "notes": "", "tags": ["caregiver:dad"]}}
        one = self.call("PUT", "/entries/key-00018", ask)[1]["entry"]
        self.assertEqual(self.call("PUT", "/entries/key-00018", ask)[1]["entry"]["id"], one["id"])
        self.assertEqual(len(self.app.store.q("SELECT id FROM activities")), 1)
        self.assertEqual(self.call("DELETE", "/entries/key-00018")[0], 204)
        self.assertEqual(self.app.store.q("SELECT id FROM activities"), [])
        BabyBuddy.no_tags = True
        self.assertEqual(self.call("PUT", "/entries/key-00019", {"kind": "notes", "body": {"child": 1, "time": iso(hours=1), "note": "hi", "tags": ["caregiver:dad"]}})[1]["entry"]["tags"], [])
        for bad in ({}, {"kind": "users", "body": {"child": 1}}, {"kind": "notes", "body": {}}, {"kind": "notes", "body": {"child": 1}, "takes": "x"}):
            self.assertEqual(self.call("PUT", "/entries/key-00020", bad)[0], 400, bad)
        self.assertEqual(self.call("PUT", "/entries/key-00021", ask, token="nobody")[0], 401)
        self.assertEqual(self.call("PUT", "/entries/a", ask)[0], 404)


if __name__ == "__main__":
    unittest.main()
