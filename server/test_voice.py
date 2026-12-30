"""What is said to a speaker: the right entry with its milk, a question instead of a guess, and nothing twice."""
from __future__ import annotations

import json
import os
import stat
import unittest
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone

import test_entries as base
import voice as voice_mod
import nudges as nudges_mod

BabyBuddy, iso = base.BabyBuddy, base.iso


class VoiceTest(base.EntriesTest):
    def setUp(self):
        super().setUp()
        self.app.store.x("DELETE FROM settings")
        self.app.voice.asked.clear()
        BabyBuddy.rows = {"children": {3: {"id": 3, "first_name": "Ada", "birth_date": "2026-09-01"}}}
        self.settings(storageUnits={"volume": "ml", "weight": "lb"})
        self.path = self.call("POST", "/voice")[1]["path"]

    def settings(self, **blob):
        self.call("PUT", "/settings/3", blob)

    def rpc(self, method, params=None, path=None, ident=1, headers=None):
        body = {"jsonrpc": "2.0", "method": method, **({"id": ident} if ident is not None else {}), **({"params": params} if params is not None else {})}
        req = urllib.request.Request(f"http://127.0.0.1:{self.srv.server_port}/bramble{path or self.path}", data=json.dumps(body).encode(), method="POST", headers=headers or {})
        try:
            with urllib.request.urlopen(req) as res:
                raw = res.read()
                return res.status, json.loads(raw) if raw else None
        except urllib.error.HTTPError as e:
            raw = e.read()
            e.close()
            return e.code, json.loads(raw) if raw else None

    def say(self, tool, **args):
        status, answer = self.rpc("tools/call", {"name": f"bramble_{tool}", "arguments": args})
        self.assertEqual(status, 200)
        self.failed = answer["result"]["isError"]
        return answer["result"]["content"][0]["text"]

    def bag(self, **over):
        status, bag = self.call("POST", "/milk", {"child": 3, "volume_ml": 300, "pumped_at": iso(hours=3), "location": "fridge", "client_key": str(uuid.uuid4()), **over})
        self.assertEqual(status, 201, bag)
        return bag

    def premade(self, *spots, ml=80, **over):
        bag = self.bag()
        status, made = self.call("POST", "/milk/bottles", {"child": 3, "bottles": [{"spot": s, "takes": [{"bag": bag["id"], "amount_ml": ml}], "client_key": str(uuid.uuid4()), **over} for s in spots]})
        self.assertEqual(status, 201, made)
        return made

    def batch(self, ml=200, **over):
        bag = self.bag()
        status, made = self.call("POST", "/milk/batch", {"child": 3, "takes": [{"bag": bag["id"], "amount_ml": ml}], "client_key": str(uuid.uuid4()), **over})
        self.assertEqual(status, 201, made)
        self.call("PATCH", f"/milk/{bag['id']}", {"status": "discarded"})
        return made

    def feeds(self):
        return sorted(BabyBuddy.rows.get("feedings", {}).values(), key=lambda r: r["id"])

    # ---- the address
    def test_the_address_is_the_sign_in(self):
        for path in ("/assistant/nope", self.path[:-1]):
            self.assertEqual(self.rpc("tools/list", path=path)[0], 404)
        file = self.app.voice.secrets.path
        self.assertEqual(stat.S_IMODE(os.stat(file).st_mode), 0o600)
        self.assertEqual(self.call("GET", "/voice", token="nobody")[0], 401)
        status = self.call("GET", "/voice", token="mom")[1]
        self.assertEqual((status["on"], status["path"]), (True, self.path))
        self.assertNotIn("dad", json.dumps(status))
        new = self.call("POST", "/voice")[1]["path"]
        self.assertEqual((self.rpc("tools/list")[0], self.rpc("tools/list", path=new)[0]), (404, 200))
        self.assertEqual(self.call("DELETE", "/voice")[1], {"on": False, "path": None, "heardAt": None, "problem": None})
        self.assertEqual(self.rpc("tools/list", path=new)[0], 404)
        self.assertEqual(self.rpc("tools/list", path="/assistant/")[0], 401)  # no key: signed in like any other route

    def test_the_protocol(self):
        status, hello = self.rpc("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "x", "version": "1"}})
        self.assertEqual((status, hello["result"]["protocolVersion"], hello["result"]["capabilities"]), (200, "2025-06-18", {"tools": {}}))
        self.assertEqual(self.rpc("initialize", {"protocolVersion": "2099-01-01"})[1]["result"]["protocolVersion"], voice_mod.NEWEST)
        self.assertEqual(self.rpc("notifications/initialized", ident=None), (202, None))
        status, no = self.rpc("tools/list", headers={"MCP-Protocol-Version": "2099-01-01"})
        self.assertEqual((status, no["error"]["code"], no["error"]["data"]["supported"][0]), (400, -32022, voice_mod.NEWEST))
        tools = self.rpc("tools/list")[1]["result"]["tools"]
        self.assertEqual([t["name"] for t in tools], ["bramble_log_bottle", "bramble_log_diaper", "bramble_undo", "bramble_latest"])
        for t in tools:  # what Echo Direct cuts or drops
            self.assertLess(len(t["description"]), 600)
            self.assertLess(len(json.dumps(t["inputSchema"])), 4096)
        self.assertEqual(self.rpc("resources/list")[1]["error"]["code"], -32601)
        self.assertEqual(self.rpc("tools/call", {"name": "drop_table"})[1]["error"]["code"], -32602)

    # ---- bottles
    def test_the_one_batch_is_what_a_bottle_comes_from(self):
        batch = self.batch(ml=200, kcal_per_oz=24, added_ml=5)
        said = self.say("log_bottle", amount=90, unit="ml")
        self.assertIn("Saved: 90 mL of fortified breast milk from the batch", said)
        self.assertIn("115 mL left in the batch", said)
        f = self.feeds()[0]
        self.assertEqual((f["amount"], f["type"], f["method"], sorted(f["tags"])), (90, "fortified breast milk", "bottle", ["caregiver:voice", "kcal:24"]))
        self.assertEqual(self.call("GET", f"/milk/feeding/{f['id']}")[1]["total_ml"], 90)
        # What stayed in the bottle was poured too, and is not counted as drunk.
        self.say("log_bottle", amount=60, unit="ml", left_over=20, minutes_ago=0)
        self.assertEqual(len(self.feeds()), 1)  # asked about first: it is close to the other one
        self.assertIn("35 mL left in the batch", self.say("log_bottle", amount=60, unit="ml", left_over=20, confirmed=True))
        self.assertEqual((self.feeds()[1]["amount"], self.app.milk.get(batch["id"])["remaining_ml"]), (60, 35))

    def test_a_premade_bottle_goes_whole(self):
        self.premade(1, 2)
        said = self.say("log_bottle")
        self.assertIn("Nothing is saved yet. Ask the person: Was it bottle 1, bottle 2, a milk bag or something else?", said)
        self.assertFalse(self.failed)
        self.assertIn("There is no bottle 4. Was it 1 or 2?", self.say("log_bottle", bottle_number=4))
        self.assertIn("Which bottle: 1 or 2?", self.say("log_bottle", **{"from": "premade_bottle"}))
        self.assertEqual(self.feeds(), [])
        self.assertIn("Saved: 80 mL of breast milk from bottle 2", self.say("log_bottle", bottle_number=2))
        self.assertEqual(self.feeds()[0]["notes"], "Premade bottle 2 · finished")
        self.assertEqual([b["spot"] for b in self.app.milk.list(3, "stored") if b["kind"] == "bottle"], [1])
        # The one that is left, half drunk an hour ago: whole out of the fridge, half in the baby.
        said = self.say("log_bottle", amount=50, unit="ml", bottle_number=1, minutes_ago=60)
        self.assertIn("50 mL of breast milk from bottle 1", said)
        self.assertIn("Pour out what is left.", said)
        self.assertEqual(self.feeds()[1]["notes"], "Premade bottle 1 · not finished, 30 mL left")
        self.assertEqual(self.call("GET", f"/milk/feeding/{self.feeds()[1]['id']}")[1]["total_ml"], 80)
        self.assertIn("only holds", self.premade(3) and self.say("log_bottle", bottle_number=3, amount=120, unit="ml"))

    def test_it_asks_rather_than_guess(self):
        self.assertIn("How much did the baby drink?", self.say("log_bottle"))
        self.assertIn("breast milk or formula?", self.say("log_bottle", amount=90, unit="ml"))
        self.assertIn("15 what: millilitres or ounces?", self.say("log_bottle", amount=15, milk="formula"))
        self.bag()
        self.assertIn("Was it a milk bag or something else?", self.say("log_bottle", amount=90))
        self.premade(1)
        self.batch()
        self.assertIn("Was it bottle 1, the batch, a milk bag or something else?", self.say("log_bottle", amount=80))
        self.assertIn("more than a bottle holds", self.say("log_bottle", amount=900, milk="formula"))
        self.assertTrue(self.failed)
        self.assertEqual(self.feeds(), [])

    def test_a_small_number_without_a_unit_is_asked_where_the_house_measures_in_millilitres(self):
        self.assertIn("8 what: millilitres or ounces?", self.say("log_bottle", amount=8, milk="breast_milk"))
        self.assertEqual(self.feeds(), [])
        self.app.store.x("DELETE FROM settings")
        self.settings(storageUnits={"volume": "oz", "weight": "lb"})
        self.assertIn("Saved: 3.0 oz of breast milk", self.say("log_bottle", amount=3, milk="breast_milk"))
        self.assertIn("15 what", self.say("log_bottle", amount=15, milk="breast_milk", minutes_ago=60))

    def test_a_clock_time_just_ahead_of_ours_is_now_not_yesterday(self):
        ahead = datetime.now(timezone.utc) + timedelta(minutes=2)
        if ahead.astimezone(self.app.milk.zone()).date() != datetime.now(self.app.milk.zone()).date():
            self.skipTest("the minutes before midnight")
        said = self.say("log_bottle", amount=90, unit="ml", milk="formula", time=ahead.astimezone(self.app.milk.zone()).strftime("%H:%M"))
        self.assertNotIn("yesterday", said)
        self.assertLess(datetime.now(timezone.utc) - datetime.fromisoformat(self.feeds()[0]["start"]), timedelta(minutes=1))

    def test_undo_takes_back_the_kind_that_was_named(self):
        self.say("log_bottle", amount=90, unit="ml", milk="formula")
        self.say("log_diaper", what="wet")
        self.assertIn("Taken back: 90 mL of formula", self.say("undo", what="bottle"))
        self.assertEqual(self.feeds(), [])
        self.assertIn("no bottle logged by voice", self.say("undo", what="bottle"))
        self.assertIn("Taken back: a wet diaper", self.say("undo"))
        self.assertIn("nothing logged by voice", self.say("undo"))

    def test_the_same_bottle_said_twice_is_already_logged_not_unknown(self):
        self.premade(1, 2)
        self.assertIn("from bottle 2", self.say("log_bottle", amount=60, unit="ml", bottle_number=2))
        self.assertIn("Bottle 2 is already logged at", self.say("log_bottle", amount=60, unit="ml", bottle_number=2))
        self.assertEqual(len(self.feeds()), 1)

    def test_formula_never_touches_the_stash(self):
        batch = self.batch()
        self.settings(caloriesOn=True, formulaKcalPerOz=22)
        self.assertIn("3 what: millilitres or ounces?", self.say("log_bottle", amount=3, milk="formula"))
        self.assertIn("Saved: 89 mL of formula", self.say("log_bottle", amount=3, unit="oz", milk="formula"))
        f = self.feeds()[0]
        self.assertAlmostEqual(f["amount"], 88.72, 1)
        self.assertIn("kcal:22", f["tags"])
        self.assertEqual(self.app.milk.get(batch["id"])["remaining_ml"], 200)
        said = self.say("log_bottle", amount=90, minutes_ago=120, **{"from": "not_from_stash"})
        self.assertIn("90 mL of formula", said)  # the same milk as the last bottle, said back
        self.assertIn("Nothing came off the milk stash", self.say("log_bottle", amount=90, minutes_ago=240, milk="breast_milk", **{"from": "not_from_stash"}))

    def test_ounces_are_stored_in_the_household_unit(self):
        self.app.store.x("DELETE FROM settings")
        self.assertIn("Open the app once", self.say("log_bottle", amount=3, unit="oz", milk="formula"))
        self.settings(storageUnits={"volume": "oz", "weight": "lb"})
        self.assertIn("Saved: 3.0 oz of formula", self.say("log_bottle", amount=3, unit="oz", milk="formula"))
        self.assertEqual(self.feeds()[0]["amount"], 3)

    def test_milk_bags_empty_the_oldest_first(self):
        old = self.bag(volume_ml=50, pumped_at=iso(hours=30))
        new = self.bag(volume_ml=100, pumped_at=iso(hours=2))
        self.assertIn("hold only 150 mL", self.say("log_bottle", amount=200, **{"from": "bag"}))
        self.assertIn("90 mL of breast milk from the milk bags", self.say("log_bottle", amount=90, **{"from": "bag"}))
        self.assertEqual((self.app.milk.get(old["id"])["status"], self.app.milk.get(new["id"])["remaining_ml"]), ("used", 60))

    def test_milk_is_judged_at_the_time_of_the_feed(self):
        batch = self.batch(kcal_per_oz=24)
        self.app.store.x("UPDATE milk_bags SET expires_at=? WHERE id=?", (iso(minutes=30), batch["id"]))
        self.assertIn("breast milk or formula?", self.say("log_bottle", amount=90))  # it has run out: not offered for a feed now
        self.assertIn("still good at that time", self.say("log_bottle", amount=90, **{"from": "batch"}))
        self.assertIn("from the batch", self.say("log_bottle", amount=90, minutes_ago=60))

    # ---- misheard, or said twice
    def test_formula_made_ahead_is_logged_as_formula(self):
        self.app.milk.make_bottles(3, [{"spot": 1, "formula_ml": 120}], 1)
        self.app.milk.make_batch(3, {"formula_ml": 400, "kcal_per_oz": 22}, 1)
        self.assertIn("Saved: 120 mL of formula from bottle 1", self.say("log_bottle", bottle_number=1))
        self.assertEqual((self.feeds()[0]["type"], self.feeds()[0]["tags"]), ("formula", ["caregiver:voice"]))
        self.assertIn("already logged", self.say("log_bottle", amount=80, unit="ml", milk="formula"))  # asked first: close to the other
        self.assertIn("80 mL of formula from the batch", self.say("log_bottle", amount=80, unit="ml", milk="formula", confirmed=True))
        self.assertEqual((self.feeds()[1]["type"], sorted(self.feeds()[1]["tags"])), ("formula", ["caregiver:voice", "kcal:22"]))
        # Breast milk said out loud is never taken from the formula.
        self.batch(ml=200)
        self.assertIn("Was it breast milk or formula?", self.say("log_bottle", amount=60, unit="ml", **{"from": "batch"}))
        self.say("log_bottle", amount=60, unit="ml", milk="breast_milk")
        self.assertIn("60 mL of breast milk from the batch", self.say("log_bottle", amount=60, unit="ml", milk="breast_milk", confirmed=True))

    def test_an_odd_amount_or_a_second_bottle_is_asked_about(self):
        for h in range(3, 23, 3):
            BabyBuddy.rows.setdefault("feedings", {})[100 + h] = {"id": 100 + h, "child": 3, "start": iso(hours=h), "end": iso(hours=h), "type": "formula", "method": "bottle", "amount": 90, "tags": []}
        n = len(self.feeds())
        ask = self.say("log_bottle", amount=30, unit="ml")
        self.assertIn("I heard 30 mL, and the usual bottle is about 90 mL. Is 30 mL right?", ask)
        self.assertIn("confirmed true only if they say yes", ask)
        self.assertIn("Saved: 30 mL of formula", self.say("log_bottle", amount=30, unit="ml", confirmed=True))
        self.assertRegex(self.say("log_bottle", amount=90, unit="ml"), r"A bottle of 30 mL is already logged at \d+:\d\d [AP]M\. Is this another one\?")
        self.assertEqual(len(self.feeds()), n + 1)

    def test_a_yes_nobody_was_asked_for_does_not_count(self):
        self.say("log_diaper", what="wet")
        self.assertIn("Is this another one?", self.say("log_diaper", what="wet", confirmed=True))
        self.assertIn("Saved", self.say("log_diaper", what="wet", confirmed=True))
        self.assertIn("Is this another one?", self.say("log_diaper", what="wet", confirmed=True))  # one yes, one entry
        self.assertEqual(len(BabyBuddy.rows["changes"]), 2)

    # ---- diapers, undo, the latest
    def test_a_diaper(self):
        self.assertIn("Was it pee, poop or both?", self.say("log_diaper"))
        self.assertIn("Saved: a wet and dirty diaper", self.say("log_diaper", what="wet_and_dirty", minutes_ago=10))
        c = list(BabyBuddy.rows["changes"].values())[0]
        self.assertEqual((c["wet"], c["solid"], c["tags"]), (True, True, ["caregiver:voice"]))
        self.assertAlmostEqual((datetime.now(timezone.utc) - datetime.fromisoformat(c["time"])).total_seconds(), 600, delta=20)

    def test_a_clock_time_is_the_last_one_that_has_happened(self):
        tz = self.app.milk.zone()
        now = datetime(2026, 12, 27, 20, 0, tzinfo=timezone.utc)
        for said, ahead in (("%H:%M", 0), ("%I:%M %p", 0)):
            soon, past = now + timedelta(hours=1), now - timedelta(hours=2)
            self.assertEqual(self.app.voice._at({"time": past.astimezone(tz).strftime(said)}, now), past)
            self.assertEqual(self.app.voice._at({"time": soon.astimezone(tz).strftime(said)}, now), soon - timedelta(days=1))
        self.assertIn("What time was it?", self.say("log_diaper", what="wet", time="half past"))
        self.assertIn("at most a day old", self.say("log_diaper", what="wet", minutes_ago=3000))

    def test_undo_gives_the_milk_back(self):
        self.assertIn("nothing logged by voice", self.say("undo"))
        self.premade(1)
        self.say("log_bottle", bottle_number=1)
        self.assertIn("Taken back: 80 mL of breast milk from bottle 1", self.say("undo"))
        self.assertEqual((self.feeds(), [b["spot"] for b in self.app.milk.list(3, "stored") if b["kind"] == "bottle"]), ([], [1]))
        self.assertIn("nothing logged by voice", self.say("undo"))

    def test_the_latest(self):
        self.assertEqual(self.say("latest"), "No feed in the last two days. No diaper in the last two days.")
        self.premade(1, 2)
        self.say("log_bottle", bottle_number=1, minutes_ago=90)
        self.say("log_diaper", what="dirty")
        said = self.say("latest")
        self.assertRegex(said, r"^Last feed: 80 mL of breast milk, at .*, 1 h 30 min ago\. Last diaper: dirty, at .*, 0 min ago\. Bottle 2: 80 mL, good until ")

    # ---- who and whose
    def test_two_children(self):
        BabyBuddy.rows["children"][4] = {"id": 4, "first_name": "Leo"}
        self.assertIn("Is this for Ada or Leo?", self.say("log_diaper", what="wet"))
        self.say("log_diaper", what="wet", child="leo")
        self.assertEqual(list(BabyBuddy.rows["changes"].values())[0]["child"], 4)

    def test_trouble_is_said_and_shown(self):
        self.app.voice.secrets.update(bb_token="gone")
        BabyBuddy.down = True
        self.assertIn("could not reach", self.say("log_diaper", what="wet"))
        BabyBuddy.down = False
        real = self.app.entries._call
        self.app.entries._call = lambda *a, **k: (401, {"detail": "Invalid token."})
        try:
            self.assertIn("sign-in for the speaker has run out", self.say("log_diaper", what="wet"))
        finally:
            self.app.entries._call = real
        self.assertEqual(self.call("GET", "/voice", token="mom")[1]["problem"], "signed_out")
        self.assertIsNone(self.call("GET", "/voice")[1]["problem"])  # whoever switched it on, signed in again

    def test_a_lost_answer_is_one_entry(self):
        BabyBuddy.after = True
        real, tries = self.app.entries.http, []

        def http(*a):
            tries.append(1)
            if len(tries) == 2:
                BabyBuddy.after = False
            return real(*a)

        self.app.entries.http = http
        try:
            self.assertIn("Saved: a wet diaper", self.say("log_diaper", what="wet"))
        finally:
            self.app.entries.http = real
        self.assertEqual((len(tries), len(BabyBuddy.rows["changes"])), (2, 1))

    def test_every_phone_hears_of_it(self):
        store, n = self.app.store, self.app.nudges
        store.x("DELETE FROM subscriptions")
        store.x("DELETE FROM reminders")
        for uid in (7, 8):
            store.x("INSERT INTO subscriptions (endpoint, p256dh, auth, user_id, created) VALUES (?,?,?,?,?)", (f"https://push/{uid}", "p", "a", uid, "x"))
        ctx = dict(cid=3, settings={**nudges_mod.DEFAULTS, "activity": True, "quietStart": "00:00", "quietEnd": "00:00"}, now=datetime.now(timezone.utc), storage={"volume": "ml"}, display={"volume": "ml"}, name="Ada")
        n._activity(ctx, [("change", {"id": 5, "wet": True, "solid": False, "time": iso(minutes=1), "tags": ["caregiver:voice"]})], True)
        rows = store.q("SELECT title, user_id FROM reminders ORDER BY user_id")
        store.x("DELETE FROM subscriptions")
        self.assertEqual([(r["title"], r["user_id"]) for r in rows], [("Voice logged a diaper", 7), ("Voice logged a diaper", 8)])


# The entries' own tests run in test_entries.py; here only the harness is borrowed.
for _name in [n for n in dir(base.EntriesTest) if n.startswith("test_")]:
    if _name not in VoiceTest.__dict__:
        setattr(VoiceTest, _name, None)


if __name__ == "__main__":
    unittest.main()
