"""Logging by voice: "log a 90 mL bottle", "log a wet diaper".

A speaker in the house (an Echo turned into a Home Assistant voice satellite, for one) hands what was said to an AI,
and the AI calls Bramble's tools over MCP, the Model Context Protocol: one POST of JSON-RPC a request, no session.

  POST /assistant/<key>   the address the household gives its assistant; the key in it is the sign-in
  GET|POST|DELETE /voice   on, off, and the address, for a signed-in phone (Settings > Integrations > Voice)

The key is in the address because Home Assistant's MCP client has no field for a token. It opens these four tools and
nothing else, and is made anew by switching voice off and on.

A speaker mishears, and nobody sees the sheet before it is saved. So:
  * what was saved is said back with its amount, milk and time, and "undo that" takes it out again, milk included;
  * nothing is guessed that would leave the stash wrong: with more than one kind of milk ready it asks which;
  * an amount far from this baby's usual ("fifteen" for "fifty") or a feed close to one already logged is asked about.
Entries go through entries.py like a phone's, tagged `caregiver:voice`: the speaker does not know who was talking.
No medicine, weight or temperature: a misheard dose must not look like a record.
"""
from __future__ import annotations

import hmac
import json
import os
import re
import secrets as pysecrets
import statistics
import threading
import uuid
from datetime import datetime, timedelta, timezone

import entries as entries_mod
import nudges as nudges_mod
from hatch import Secrets

SPEAKER = "voice"  # the caregiver: tag on what was said to a speaker
NEWEST = "2025-11-25"
VERSIONS = (NEWEST, "2025-06-18", "2025-03-26", "2024-11-05")
BOTTLE_TWIN, DIAPER_TWIN = timedelta(minutes=15), timedelta(minutes=5)
UNDO_FOR = timedelta(hours=2)
YES_WITHIN = timedelta(minutes=5)  # `confirmed` counts only after a yes-or-no question of ours: an AI may send it unasked
USUAL_DAYS, USUAL_LEAST = 3, 5  # her usual bottle: the median of the last days, from this many bottles on
ODD_LOW, ODD_HIGH = 0.5, 2.0
MOST_ML = 350.0  # more than a baby's bottle holds: misheard
BARE_ML, BARE_OZ = 20, 10  # an amount said without a unit: from here up it can only be mL; up to here it is ounces in a house that measures in them
AHEAD = timedelta(minutes=5)  # a clock time this little ahead of ours is now, not yesterday
KEPT = 6  # how many sentences can be taken back
WHOLE_ML = 2.0

_WHEN = {
    "minutes_ago": {"type": "integer", "description": "How many minutes ago it happened. Leave out for now."},
    "time": {"type": "string", "description": "Clock time it happened, 24-hour HH:MM, if a time was said."},
    "child": {"type": "string", "description": "First name, only if one was said."},
    "confirmed": {"type": "boolean", "description": "True only after the person answered yes to a question from this tool."},
}
TOOLS = [
    {
        "name": "bramble_log_bottle",
        "title": "Log a bottle",
        "description": "Log a bottle the baby drank, in the family's baby tracker. Pass only what the person said; never invent an amount, unit or milk. "
        "If the answer is a question, nothing is saved yet: ask it, end your reply with that question, and call again with everything plus the answer. "
        "When it is saved, repeat the amount, the milk and the time.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "amount": {"type": "number", "description": "How much the baby drank."},
                "unit": {"type": "string", "enum": ["ml", "oz"], "description": "Only if the person said it."},
                "left_over": {"type": "number", "description": "How much was left in the bottle, same unit, if said."},
                "from": {"type": "string", "enum": ["premade_bottle", "batch", "bag", "not_from_stash"], "description": "Which milk, if said: a numbered premade bottle, the batch, a milk bag, or none of these."},
                "bottle_number": {"type": "integer", "description": "Number of the premade bottle (1 to 5), if said."},
                "milk": {"type": "string", "enum": ["breast_milk", "fortified", "formula"], "description": "Only if the person said it."},
                **_WHEN,
            },
        },
        "annotations": {"readOnlyHint": False, "destructiveHint": False, "idempotentHint": False, "openWorldHint": False},
    },
    {
        "name": "bramble_log_diaper",
        "title": "Log a diaper",
        "description": "Log a diaper change, in the family's baby tracker. If the person did not say what was in it, call without `what`. "
        "If the answer is a question, nothing is saved yet: ask it, end your reply with that question, and call again with the answer.",
        "inputSchema": {
            "type": "object",
            "properties": {"what": {"type": "string", "enum": ["wet", "dirty", "wet_and_dirty", "dry"], "description": "Pee is wet, poop is dirty."}, **_WHEN},
        },
        "annotations": {"readOnlyHint": False, "destructiveHint": False, "idempotentHint": False, "openWorldHint": False},
    },
    {
        "name": "bramble_undo",
        "title": "Undo",
        "description": "Take back the last bottle or diaper that was logged by voice, when the person says it was wrong or says undo. The milk goes back too.",
        "inputSchema": {"type": "object", "properties": {"what": {"type": "string", "enum": ["bottle", "diaper"], "description": "Only if the person said which."}}},
        "annotations": {"readOnlyHint": False, "destructiveHint": True, "idempotentHint": False, "openWorldHint": False},
    },
    {
        "name": "bramble_latest",
        "title": "Latest feed, diaper and milk",
        "description": "When the baby last ate and had a diaper change, and which milk is ready in the fridge.",
        "inputSchema": {"type": "object", "properties": {"child": _WHEN["child"]}},
        "annotations": {"readOnlyHint": True, "destructiveHint": False, "idempotentHint": True, "openWorldHint": False},
    },
]
MILK = {"breast_milk": "breast milk", "fortified": "fortified breast milk", "formula": "formula"}
DIAPER = {"wet": (True, False), "dirty": (False, True), "wet_and_dirty": (True, True), "dry": (False, False)}


class Ask(Exception):
    """Something only the person can say. Nothing was saved."""

    def __init__(self, question: str, yes: bool = False):
        super().__init__(question)
        self.question, self.yes = question, yes


class No(Exception):
    """It cannot be done, in words to say aloud. Nothing was saved."""


def _spoken_list(names: list[str], word: str = "or") -> str:
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} {word} {names[-1]}"


def _made_of(item: dict) -> str:
    """What a bottle from something made ahead is logged as."""
    return "formula" if item["formula"] else "fortified breast milk" if item.get("kcal_per_oz") else "breast milk"


class Voice:
    def __init__(self, store, milk, entries, nudges, version: str, data_dir: str | None = None):
        self.store, self.milk, self.entries, self.nudges, self.version = store, milk, entries, nudges, version
        self.secrets = Secrets(os.path.join(data_dir or os.path.dirname(os.path.abspath(store.path)), "voice.json"))
        self.lock = threading.Lock()  # one sentence at a time: a repeated call finds the entry the first one made
        self.asked: dict[str, datetime] = {}  # tool -> when it last asked a yes-or-no question

    # ---- the switch (a signed-in phone)
    def http(self, method: str, parts: list[str], user_id: int, token: str):
        if len(parts) != 1:
            return 404, {"detail": "Not found."}
        with self.lock:
            if method == "POST":
                self.secrets.clear()
                self.secrets.update(key=pysecrets.token_urlsafe(24), bb_token=token, user_id=str(user_id))
            elif method == "DELETE":
                self.secrets.clear()
            elif method != "GET":
                return 405, {"detail": "Method not allowed."}
            else:
                have = self.secrets.read()
                if have.get("problem") and have.get("user_id") == str(user_id) and have.get("bb_token") != token:
                    self.secrets.update(bb_token=token, problem=None)  # its owner signed in anew
            return 200, self.status()

    def status(self) -> dict:
        have = self.secrets.read()
        return {"on": bool(have.get("key")), "path": f"/assistant/{have['key']}" if have.get("key") else None, "heardAt": have.get("heard_at"), "problem": have.get("problem")}

    # ---- the assistant (the key is the sign-in)
    def rpc(self, method: str, key: str, version: str | None, body: bytes):
        have = self.secrets.read()
        if not have.get("key") or not hmac.compare_digest(have["key"].encode(), key.encode()):
            return 404, {"detail": "Not found."}
        if method != "POST":
            return 405, {"detail": "Method not allowed."}
        try:
            msg = json.loads(body.decode() or "null")
        except ValueError:
            return 400, self._error(None, -32700, "Parse error")
        if not isinstance(msg, dict) or not isinstance(msg.get("method"), str):
            return 400, self._error(None, -32600, "One JSON-RPC request expected")
        call, params, ident = msg["method"], msg.get("params") if isinstance(msg.get("params"), dict) else {}, msg.get("id")
        if call != "initialize" and version and version not in VERSIONS:
            return 400, {**self._error(ident, -32022, "Unsupported protocol version"), "error": {"code": -32022, "message": "Unsupported protocol version", "data": {"supported": list(VERSIONS), "requested": version}}}
        if ident is None:
            return 202, None  # a notice, such as notifications/initialized
        if call == "initialize":
            wanted = params.get("protocolVersion")
            return 200, self._result(
                ident,
                {
                    "protocolVersion": wanted if wanted in VERSIONS else NEWEST,
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "bramble", "title": "Bramble", "version": self.version},
                    "instructions": "Bramble is the family's baby tracker. Use its tools when somebody says to log a bottle or a diaper, or asks when the baby last ate or was changed. Answer in one short sentence.",
                },
            )
        if call == "ping":
            return 200, self._result(ident, {})
        if call == "tools/list":
            return 200, self._result(ident, {"tools": TOOLS})
        if call == "tools/call":
            name, args = params.get("name"), params.get("arguments")
            if name not in [t["name"] for t in TOOLS]:
                return 200, self._error(ident, -32602, "Unknown tool")
            text, failed = self.run(str(name), args if isinstance(args, dict) else {})
            return 200, self._result(ident, {"content": [{"type": "text", "text": text}], "isError": failed})
        return 200, self._error(ident, -32601, "Method not found")

    @staticmethod
    def _result(ident, result: dict) -> dict:
        return {"jsonrpc": "2.0", "id": ident, "result": result}

    @staticmethod
    def _error(ident, code: int, message: str) -> dict:
        return {"jsonrpc": "2.0", "id": ident, "error": {"code": code, "message": message}}

    # ---- what was said
    def run(self, tool: str, args: dict) -> tuple[str, bool]:
        """(what to say, whether it failed). A question is an answer, not a failure."""
        args = {k: v for k, v in args.items() if v not in (None, "")}
        with self.lock:
            have = self.secrets.read()
            token, user_id = have.get("bb_token") or "", int(have.get("user_id") or 0)
            now = datetime.now(timezone.utc)
            self.secrets.update(heard_at=now.isoformat(timespec="seconds"))
            asked = self.asked.pop(tool, None)
            args["confirmed"] = args.get("confirmed") is True and asked is not None and now - asked <= YES_WITHIN
            try:
                fn = {"bramble_log_bottle": self._bottle, "bramble_log_diaper": self._diaper, "bramble_undo": self._undo, "bramble_latest": self._latest}[tool]
                said = fn(args, token, user_id, now)
                if have.get("problem"):
                    self.secrets.update(problem=None)
                return said, False
            except Ask as ask:
                if ask.yes:
                    self.asked[tool] = now
                then = "Call again with confirmed true only if they say yes." if ask.yes else "Then call again with everything they said."
                return f"Nothing is saved yet. Ask the person: {ask.question} {then}", False
            except No as no:
                return f"Nothing was saved. {no}", True
            except entries_mod.Refused as exc:
                if exc.status in (401, 403):
                    self.secrets.update(problem="signed_out")
                    return "Nothing was saved. Bramble's sign-in for the speaker has run out. Open Bramble, Settings, Integrations, Voice.", True
                return f"Nothing was saved. {self._why(exc.body)}", True
            except entries_mod.Unreachable:
                return "Bramble could not reach its database, so it may not have been saved. Tell the person to check the app; do not try again.", True
            except (ValueError, TypeError, OverflowError):
                return "Nothing was saved. Those numbers did not make sense. Ask the person to say it again.", True

    @staticmethod
    def _why(body) -> str:
        if isinstance(body, dict):
            if isinstance(body.get("detail"), str):
                return body["detail"]
            words = [str(m) for v in body.values() for m in (v if isinstance(v, list) else [v])]
            return " ".join(words) or "Baby Buddy refused it."
        return "Baby Buddy refused it."

    def _child(self, args: dict, token: str) -> dict:
        status, answer = self.entries._call(token, "GET", "/api/children/?limit=50")
        if status in (401, 403):
            raise entries_mod.Refused(status, answer)
        kids = [c for c in (answer or {}).get("results", []) if isinstance(c, dict)] if isinstance(answer, dict) else []
        if status != 200:
            raise entries_mod.Unreachable(f"answered {status}")
        if not kids:
            raise No("There is no child in Bramble yet.")
        if len(kids) == 1:
            return kids[0]  # whatever name the speaker made of it
        named = [c for c in kids if str(c.get("first_name") or "").strip().lower() == str(args.get("child") or "").strip().lower()]
        if len(named) == 1:
            return named[0]
        raise Ask(f"Is this for {_spoken_list([str(c.get('first_name')) for c in kids])}?")

    def _at(self, args: dict, now: datetime) -> datetime:
        tz = self.milk.zone()
        if args.get("time"):
            m = re.match(r"^\s*(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*([ap])?\.?(?:m\.?)?\s*$", str(args["time"]).lower())
            hour, minute = (int(m.group(1)), int(m.group(2) or 0)) if m else (99, 0)
            if m and m.group(3) and 1 <= hour <= 12:
                hour = hour % 12 + (12 if m.group(3) == "p" else 0)
            if hour > 23 or minute > 59:
                raise Ask("What time was it?")
            at = now.astimezone(tz).replace(hour=hour, minute=minute, second=0, microsecond=0)
            return (min(at, now) if at <= now + AHEAD else at - timedelta(days=1)).astimezone(timezone.utc)
        minutes = float(args.get("minutes_ago") or 0)
        if not 0 <= minutes <= 24 * 60:
            raise No("By voice a feed or diaper can be at most a day old. Older ones go in the app.")
        return now - timedelta(minutes=minutes)

    def _when(self, at: datetime, now: datetime) -> str:
        return f"at {nudges_mod.stamp(at, now, self.milk.zone())}"

    def _save(self, kind: str, body: dict, token: str, user_id: int, what: str, now: datetime, **more) -> None:
        key = str(uuid.uuid4())
        data = {"kind": kind, "body": body, **more}
        status, answer = self.entries.http("PUT", ["entries", key], data, user_id, token, None)
        if status == 503:  # the same key again: found if the first try got through, never a second entry
            status, answer = self.entries.http("PUT", ["entries", key], data, user_id, token, None)
        if status == 503:
            raise entries_mod.Unreachable("twice")
        if status != 200:
            raise entries_mod.Refused(status, answer)
        said = {"key": key, "kind": "bottle" if kind == "feedings" else "diaper", "what": what, "at": now.isoformat()}
        self.secrets.update(last=json.dumps([said, *self._said()][:KEPT]))
        self.nudges.trigger()

    def _said(self) -> list[dict]:
        """What was logged by voice and not taken back, newest first (one alone before 1.12.0)."""
        last = json.loads(self.secrets.read().get("last") or "[]")
        return last if isinstance(last, list) else [last] if last else []

    # ---- the tools
    def _bottle(self, args: dict, token: str, user_id: int, now: datetime) -> str:
        child = self._child(args, token)
        cid, at = int(child["id"]), self._at(args, now)
        settings = self.nudges.child_settings(cid)
        unit = (settings.get("storageUnits") or {}).get("volume")
        if unit not in ("ml", "oz"):
            raise No("Bramble does not know yet whether this household measures in millilitres or ounces. Open the app once on a phone.")
        spoken = self.nudges.units(cid)[1]["volume"]
        say = lambda ml: nudges_mod.format_volume(ml, spoken)  # noqa: E731
        drank, left = self._ml(args, "amount", spoken), self._ml(args, "left_over", spoken) or 0.0
        recent = [f for f in self.entries._near(token, "feedings", cid, now - timedelta(days=USUAL_DAYS), now) if f.get("method") == "bottle" and f.get("type") != "solid food"]
        milk = MILK.get(str(args.get("milk") or ""))

        stored = [b for b in self.milk.list(cid, "stored") if self.entries.parse_iso(b["expires_at"]) > at]
        premade = sorted((b for b in stored if b["kind"] == "bottle" and b.get("spot")), key=lambda b: b["spot"])
        batches = [b for b in stored if b["kind"] == "batch"]
        bags = [b for b in stored if b["kind"] == "bag" and b["location"] != "freezer"]
        source, spot = args.get("from"), args.get("bottle_number")
        if milk:
            # Formula made ahead and breast milk are never the same bottle: what was said rules the other out.
            premade, batches = ([b for b in made if b["formula"] == (milk == "formula")] for made in (premade, batches))
            bags = [] if milk == "formula" else bags
        if spot is not None and source in (None, "premade_bottle"):
            source = "premade_bottle"
        elif milk == "formula" and not premade + batches:
            source = "not_from_stash"
        elif source is None and len(premade) + len(batches) == 1:
            only = (premade + batches)[0]  # the one thing made ahead is what bottles come from
            holds = only["remaining_ml"]
            if (drank or 0) + left <= holds + WHOLE_ML:
                source = "premade_bottle" if premade else "batch"
        if source is None and stored and (premade or batches or bags):
            ready = [f"bottle {b['spot']}" for b in premade] + (["the batch"] if batches else []) + (["a milk bag"] if bags else [])
            much = "How much was it, and was it" if drank is None and not premade else "Was it"
            raise Ask(f"{much} {_spoken_list([*ready, 'something else'])}?")

        takes: list[dict] = []
        kcal, notes, where, after = None, "", "", ""
        if source == "premade_bottle":
            if spot is not None and all(b["spot"] != int(spot) for b in premade):
                # The same sentence again: its bottle has left the fridge, so "there is no bottle 2" would mislead.
                fed = [f for f in recent if str(f.get("notes") or "").startswith(f"Premade bottle {int(spot)} ") and abs(self.entries.parse_iso(str(f["start"])) - at) <= BOTTLE_TWIN]
                if fed:
                    raise No(f"Bottle {int(spot)} is already logged {self._when(self.entries.parse_iso(str(fed[0]['start'])), now)}.")
            bottle = self._pick(premade, spot)
            holds, number = bottle["remaining_ml"], bottle.get("spot")
            if drank is None:
                drank = holds - left
            if drank > holds + WHOLE_ML or drank < 0:
                raise Ask(f"Bottle {number} only holds {say(holds)}. How much did the baby drink?")
            drank = min(drank, holds)
            takes = [{"bag": bottle["id"], "amount_ml": holds}]  # it leaves its spot whole: what is left is thrown away
            finished = holds - drank < WHOLE_ML
            notes = f"Premade bottle {number} · {'finished' if finished else f'not finished, {say(holds - drank)} left'}"
            kcal, milk = bottle.get("kcal_per_oz"), _made_of(bottle)
            where = f" from bottle {number}"
            after = "" if finished else " Pour out what is left."
        elif source in ("batch", "bag"):
            if drank is None:
                raise Ask("How much did the baby drink?")
            pool = batches if source == "batch" else bags
            name = "batch" if source == "batch" else "milk bags"
            if not pool:
                raise No(f"There is no {'batch' if source == 'batch' else 'milk bag in the fridge'} on Bramble's list that was still good at that time.")
            if len({b["formula"] for b in pool}) > 1:
                raise Ask("Was it breast milk or formula?")
            strength = pool[0].get("kcal_per_oz")
            pool = [b for b in pool if b.get("kcal_per_oz") == strength and b["formula"] == pool[0]["formula"]]
            need = drank + left  # what stays in the bottle was poured too
            for b in pool:
                part = min(need, b["remaining_ml"])
                if part >= 0.5:
                    takes.append({"bag": b["id"], "amount_ml": round(part, 2)})
                    need -= part
            if need > WHOLE_ML:
                raise No(f"The {name} {'holds' if source == 'batch' else 'hold'} only {say(drank + left - need)}.")
            if source == "batch":
                kcal, milk = strength, _made_of(pool[0])
                rest = sum(b["remaining_ml"] for b in pool) - drank - left
                after = f" {say(rest)} left in the batch." if rest >= 1 else " The batch is empty."
            else:
                milk = milk or "breast milk"
            where = f" from the {name}"
        else:
            if drank is None:
                raise Ask("How much did the baby drink?")
        if milk is None:
            before = max(recent, key=lambda f: self.entries.parse_iso(str(f["start"])), default=None)
            if not before or before.get("type") not in MILK.values():
                raise Ask("Was it breast milk or formula?")
            milk = before["type"]  # the same as the last bottle, and said back
        if drank < 1:
            raise No("A bottle needs an amount.")
        if drank > MOST_ML:
            raise No(f"I heard {say(drank)}, which is more than a bottle holds. Ask the person to say the amount again.")
        if not args["confirmed"]:
            doubts = []
            amounts = [nudges_mod.to_ml(float(f["amount"]), unit) for f in recent if f.get("amount")]
            if args.get("amount") is not None and len(amounts) >= USUAL_LEAST:
                usual = statistics.median(amounts)
                if not usual * ODD_LOW <= drank <= usual * ODD_HIGH:
                    doubts.append(f"I heard {say(drank)}, and the usual bottle is about {say(usual)}. Is {say(drank)} right?")
            doubts += self._already(recent, at, now, BOTTLE_TWIN, "start", lambda f: f"A bottle of {say(nudges_mod.to_ml(float(f.get('amount') or 0), unit))}")
            if doubts:
                raise Ask(" ".join(doubts), yes=True)
        if kcal is None and not (milk == "formula" and takes):  # formula made ahead says its own strength; none is the can's 20
            kcal = self._strength(settings, milk)
        amount = drank / nudges_mod.ML_PER_OZ if unit == "oz" else drank
        tags = [f"caregiver:{SPEAKER}"] + ([f"kcal:{round(kcal, 1):g}"] if kcal else [])
        iso = at.isoformat()
        what = f"{say(drank)} of {milk}{where}, {self._when(at, now)}"
        body = {"child": cid, "start": iso, "end": iso, "type": milk, "method": "bottle", "amount": round(amount, 4), "notes": notes, "tags": tags}
        self._save("feedings", body, token, user_id, what, now, **({"takes": takes, "at": iso} if takes else {}))
        if not takes and bags + premade + batches:
            after = " Nothing came off the milk stash."
        return f"Saved: {what}.{after}"

    @staticmethod
    def _pick(premade: list[dict], spot) -> dict:
        if not premade:
            raise No("There is no premade bottle on Bramble's list that was still good at that time.")
        ready = _spoken_list([str(b.get("spot")) for b in premade])
        if spot is None:
            if len(premade) == 1:
                return premade[0]
            raise Ask(f"Which bottle: {ready}?")
        hit = next((b for b in premade if b.get("spot") == int(spot)), None)
        if not hit:
            raise Ask(f"There is no bottle {int(spot)}. Was it {ready}?")
        return hit

    @staticmethod
    def _ml(args: dict, field: str, spoken: str) -> float | None:
        if args.get(field) is None:
            return None
        n, unit = float(args[field]), args.get("unit")
        if not 0 <= n < 10_000:
            raise ValueError(field)
        if unit is None and n > 0:
            said = max(n, float(args.get("amount") or 0))
            if said >= BARE_ML:
                unit = "ml"
            elif said <= BARE_OZ and spoken == "oz":
                unit = "oz"
            else:  # 8 is a newborn's 8 mL as well as 8 ounces: thirty times apart, so never guessed
                raise Ask(f"{n:g} what: millilitres or ounces?")
        return n * nudges_mod.ML_PER_OZ if unit == "oz" else n

    @staticmethod
    def _strength(settings: dict, milk: str) -> float | None:
        """The kcal/oz a bottle is saved at when its container does not say (strengthToSave in src/lib/calories.ts)."""
        fortify = settings.get("fortify") if isinstance(settings.get("fortify"), dict) else None
        on = settings["caloriesOn"] if isinstance(settings.get("caloriesOn"), bool) else bool(settings.get("calorieGoal") or fortify)
        if not on:
            return None
        if milk == "fortified breast milk" and fortify:
            return float(fortify.get("kcalPerOz") or 0) or None
        formula = float(settings.get("formulaKcalPerOz") or 20)
        return formula if milk == "formula" and 20 < formula <= 30 else None

    def _already(self, rows: list[dict], at: datetime, now: datetime, within: timedelta, field: str, name) -> list[str]:
        """The question to ask when one much like it is logged already, by a phone or by the same sentence heard twice."""
        near = sorted((abs(self.entries.parse_iso(str(r[field])) - at), i) for i, r in enumerate(rows))
        if not near or near[0][0] > within:
            return []
        r = rows[near[0][1]]
        return [f"{name(r)} is already logged {self._when(self.entries.parse_iso(str(r[field])), now)}. Is this another one?"]

    def _diaper(self, args: dict, token: str, user_id: int, now: datetime) -> str:
        child = self._child(args, token)
        cid, at = int(child["id"]), self._at(args, now)
        if args.get("what") not in DIAPER:
            raise Ask("Was it pee, poop or both?")
        wet, solid = DIAPER[args["what"]]
        if not args["confirmed"]:
            rows = self.entries._near(token, "changes", cid, at - DIAPER_TWIN, at + DIAPER_TWIN)
            doubts = self._already([r for r in rows if "potty" not in (r.get("tags") or [])], at, now, DIAPER_TWIN, "time", lambda r: f"A {self._kind(r)} diaper")
            if doubts:
                raise Ask(doubts[0], yes=True)
        what = f"a {self._kind({'wet': wet, 'solid': solid})} diaper, {self._when(at, now)}"
        body = {"child": cid, "time": at.isoformat(), "wet": wet, "solid": solid, "color": "", "amount": None, "notes": "", "tags": [f"caregiver:{SPEAKER}"]}
        self._save("changes", body, token, user_id, what, now)
        return f"Saved: {what}."

    @staticmethod
    def _kind(r: dict) -> str:
        return " and ".join(w for w, on in (("wet", r.get("wet")), ("dirty", r.get("solid"))) if on) or "dry"

    def _undo(self, args: dict, token: str, user_id: int, now: datetime) -> str:
        said = [s for s in self._said() if now - self.entries.parse_iso(s["at"]) <= UNDO_FOR]
        what = args.get("what") if args.get("what") in ("bottle", "diaper") else None
        last = next((s for s in said if what is None or s.get("kind") == what), None)
        if not last:
            raise No(f"There is no{'thing' if not what else ' ' + what} logged by voice in the last two hours to take back. Other entries are changed in the app.")
        status, answer = self.entries.http("DELETE", ["entries", last["key"]], {}, user_id, token, None)
        if status == 503:
            raise entries_mod.Unreachable("undo")
        if status not in (200, 204):
            raise entries_mod.Refused(status, answer)
        self.secrets.update(last=json.dumps([s for s in said if s is not last]))
        self.nudges.trigger()
        return f"Taken back: {last['what']}."

    def _latest(self, args: dict, token: str, user_id: int, now: datetime) -> str:
        child = self._child(args, token)
        cid = int(child["id"])
        spoken = self.nudges.units(cid)
        lo = now - timedelta(days=2)
        feeds = [f for f in self.entries._near(token, "feedings", cid, lo, now) if f.get("type") != "solid food"]
        changes = [c for c in self.entries._near(token, "changes", cid, lo, now) if "potty" not in (c.get("tags") or [])]
        parts = []
        for rows, field, none in ((feeds, "start", "No feed in the last two days."), (changes, "time", "No diaper in the last two days.")):
            if not rows:
                parts.append(none)
                continue
            r = max(rows, key=lambda r: self.entries.parse_iso(str(r[field])))
            at = self.entries.parse_iso(str(r[field]))
            if field == "time":
                what = f"Last diaper: {self._kind(r)}"
            elif r.get("method") == "bottle":
                much = f"{nudges_mod.format_volume(nudges_mod.to_ml(float(r['amount']), spoken[0]['volume']), spoken[1]['volume'])} of " if r.get("amount") else ""
                what = f"Last feed: {much}{r.get('type')}"
            else:
                what = "Last feed: nursing"
            parts.append(f"{what}, {self._when(at, now)}, {nudges_mod.ago(now - at)} ago.")
        ready = [b for b in self.milk.list(cid, "stored") if self.entries.parse_iso(b["expires_at"]) > now and b["kind"] != "bag"]
        for b in ready:
            name = f"Bottle {b.get('spot') or 'without a spot'}" if b["kind"] == "bottle" else "The batch"
            parts.append(f"{name}: {nudges_mod.format_volume(b['remaining_ml'], spoken[1]['volume'])}, good until {nudges_mod.clock(self.entries.parse_iso(b['expires_at']), self.milk.zone())} {nudges_mod.day_word(self.entries.parse_iso(b['expires_at']), now, self.milk.zone())}.")
        return " ".join(parts)
