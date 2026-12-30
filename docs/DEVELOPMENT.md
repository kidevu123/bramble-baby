# Developing Bramble

The probes and the isolated run below use a mock Baby Buddy and a throwaway companion database: no real data is touched.

## Layout

```
src/                 React + TypeScript PWA (Vite, TanStack Query, custom SW in src/sw.ts)
server/              Companion service (Python stdlib + pywebpush): contractions, activities,
                     milestones, shared child settings, reminders, Web Push
deploy/              nginx config + deploy script (CT 101 via the Proxmox host)
e2e/                 Playwright probes against a mock Baby Buddy, PWA checks, README screenshots
docs/                This file, self-hosting, screenshots
```

## Develop

```bash
npm install
BB_UPSTREAM=http://<your-baby-buddy> npm run dev   # against a real Baby Buddy — careful, real data
npm test               # unit tests
python3 -m unittest server/test_server.py server/test_hatch.py server/test_people.py server/test_nudges.py server/test_entries.py server/test_voice.py server/test_family_calendar.py server/test_linked_calendars.py   # companion service tests (venv with pywebpush py-vapid cryptography Pillow)
```

### Isolated end-to-end run (never touches real data)

```bash
node e2e/mock-babybuddy.mjs 8000 &
BRAMBLE_PORT=8100 BRAMBLE_DB=/tmp/b.db BRAMBLE_VAPID_DIR=/tmp BABYBUDDY_URL=http://127.0.0.1:8000 python3 server/bramble_server.py &
BB_UPSTREAM=http://127.0.0.1:8000 BRAMBLE_UPSTREAM=http://127.0.0.1:8100 npm run dev &
node e2e/smoke.mjs ./e2e/out http://localhost:5173
node e2e/design-tour.mjs seed ./e2e/out/design http://localhost:5173   # fill a fresh stack with a made-up household, once
node e2e/design-tour.mjs shots ./e2e/out/design http://localhost:5173 light 390   # every main screen and sheet as a picture (also: dark, 320)
node e2e/design-audit.mjs http://localhost:5173 light 390 [another-build-url]   # the same screens measured: contrast, 44 px targets, overflow, and text smaller than in the other build
node e2e/icon-png.mjs                                               # draws the app icon (public/icons) from its one drawing; `Logo` in src/components/icons is the same berry
npm run build && npx vite preview --port 4173 &  node e2e/pwa-check.mjs http://localhost:4173
node e2e/offline.mjs ./e2e/out/offline http://localhost:5173 light 390   # no connection: entries kept, corrected, sent once, the questions it asks, sign-out (also: dark, 320; BUILT=1 against `vite preview` opens the app with the network off)
e2e/people.sh ./e2e/out/people   # People: brings up its own stack (two companions, a fake Baby Buddy Django), light + dark
e2e/simple-screen.sh ./e2e/out/simple-screen   # the grandparents' simple screen: Grandma signs in on a second phone, premade bottle finished or how much is left (and the mark on the parents' timeline), diaper, undo, the way out (own stack, light + dark)
node e2e/nudges.mjs ./e2e/out/nudges http://localhost:5173 light   # Settings › Notifications reminders (the weekly What to expect note named from the guide), the Inbox (a batch of premade bottles as one row a kind, the next day listed with later ones folded, a row's remove after its id changed, Clear) + push-tap hand-off (also: dark)
node e2e/linked-calendars.mjs ./e2e/out/linked-calendars http://localhost:5173 light   # Settings › Integrations › Calendar: a calendar linked by its address (served by the probe, so the companion needs BRAMBLE_CALENDAR_LAN=1), its events on the Calendar tab, a change followed, a link that was shut, taken off (also: dark)
node e2e/calendar.mjs ./e2e/out/calendar http://localhost:5173 light   # the Calendar tab with real touches: a sticker dropped on a day and hour, moved, stretched, deleted and undone, one day of a repeat, chores, the month, another phone's change, no connection, 320 wide; the wall on a tablet with a mouse (also: dark)
node e2e/play.mjs ./e2e/out/play http://localhost:5173 light       # the Play tab: CDC's list for the age, today's three, an idea opened, Did it / Undo as a Play activity, a failed save, tummy time, the week's shelf, a newborn and a 7-month-old, 320 wide, the sleep plan from Settings (also: dark)
MOCK_BB=http://127.0.0.1:<bb-port> node e2e/stash-list.mjs ./e2e/out/stash-list http://localhost:5173   # Stash: places in order, the key, sun/moon, folded freezer, the deadline column, the in-time fridge move (light, dark and 320)
node e2e/feeding-tiles.mjs ./e2e/out/feeding-tiles http://localhost:5173 light   # History › Trends › Feeding's tiles: Bottle / day beside what the weight suggests; Diapers leads with the wet verdict; no card on Home (also: dark)
node e2e/bar-tap.mjs ./e2e/out/bar-tap http://localhost:5173 light   # every bar chart answers a tap: value, day and parts above the bar, the rest dimmed, tap away / tap again / Escape closes (also: dark)
node e2e/freezer-reprint.mjs ./e2e/out/freezer-reprint http://localhost:5173 <label-dir> light   # a new label on a move into or out of the freezer, none on fridge ↔ counter or with the switch off (also: dark)
MOCK_BB=http://127.0.0.1:<bb-port> node e2e/fortify.mjs ./e2e/out/fortify http://localhost:5173 light   # calories and fortified milk: off by default, the switch, Settings goal + strengths (Bobbie), no recipe on the Stash tab, the folded recipe chart in the make sheet and a fortified bottle, fortified premade bottles (24 h), the bottle's calories and kcal tag, History › Day total and Feeding calorie tiles, the pediatrician report (also: dark)
MOCK_BB=http://127.0.0.1:<bb-port> node e2e/pumping-clock.mjs ./e2e/out/pumping-clock http://localhost:5173 light   # the pumping timer: Stop stops the clock before the volume is typed, the finish corrected and taken back, the other phone, no connection
MOCK_BB=http://127.0.0.1:<bb-port> node e2e/left-open.mjs ./e2e/out/left-open http://localhost:5173 light   # screens left open: the other phone's feed within a minute, midnight on the wall, the Calendar and Play; a paused nursing timer, a formula-only family's bottle, two times side by side at 320
MOCK_BB=http://127.0.0.1:<bb-port> node e2e/calories-needed.mjs ./e2e/out/calories-needed http://localhost:5173 light   # what a day needs beside what was taken in: the FAO/WHO average for the age and weight, the doctor's goal in its place, the caution for a small baby, nothing in the NICU
MOCK_BB=http://127.0.0.1:<bb-port> node e2e/batch-mix.mjs ./e2e/out/batch-mix http://localhost:5173 light   # premade bottles mixed as one batch in four steps, Bottle by bottle; a can typed in (no spoon weight: grams and whole scoops, the one-tap size that fits a level scoop); Enfamil A.R. (its maker's teaspoon, refused past 24 kcal/oz, never rounded past it), the bottles made at the strength; Enfamil NeuroPro Gentlease in spoons and grams with no limit
MOCK_BB=http://127.0.0.1:<bb-port> node e2e/formula-ahead.mjs ./e2e/out/formula-ahead http://localhost:5173 light   # formula made ahead by a family that feeds only formula: the setting (a named one, a can typed in), water and whole scoops for all bottles or each, a batch, fed as formula, undo, beside breast milk; also at 320
MOCK_BB=http://127.0.0.1:<bb-port> node e2e/batch-pour.mjs ./e2e/out/batch-pour http://localhost:5173 light   # a batch mixed ahead in one container (Stash › Make a batch): the steps, its own row, the bottle sheet pouring what she drank (and what she left), adjust, discard, undo
node e2e/voice.mjs ./e2e/out/voice http://localhost:5173 light   # logging by voice: switched on, the copied address used as an assistant does, the timeline, undo, off
MOCK_BB=http://127.0.0.1:<bb-port> node e2e/widget.mjs ./e2e/out/widget http://localhost:5173 light   # the iPhone Home Screen widget (widget/bramble-widget.js) on a stand-in for Scriptable: sign-in, what it says, out of reach, a refused token, the sizes, and the calendar in place of the baby with `calendar` as its Parameter (also: dark)
MOCK_BB=http://127.0.0.1:<bb-port> node e2e/batch-bottles.mjs ./e2e/out/batch-bottles http://localhost:5173 light   # premade bottles poured from a batch (Stash › Make premade bottles › Pour from): nothing added, the batch's strength and deadline, the batch's own sheet opening it, a bottle undone back into the batch
node e2e/time-zone.mjs ./e2e/out/time-zone http://localhost:5173 light   # the household time zone: seeded by an admin phone (New York), not overwritten by a London phone, moved there with one tap (also: dark)
node e2e/rearrange-bottles.mjs ./e2e/out/rearrange-bottles http://localhost:5173 light   # Stash › Premade bottles › Rearrange: move to an empty spot, swap with a filled one, cancel, Done (also: dark)
node e2e/milestones.mjs ./e2e/out/milestones http://localhost:5173 light   # Settings › Profile & growth › What to expect: the card, the guide on the child's week, browsing weeks and months, sources; what to look for with how to see it (week 8 against CDC's 2-month list); what is normal and what is too early to expect (Not yet moves on by 6 months); CDC's checklist beside it (marking through the sheet, no first offered before its age, old titles counting, hearing follow-up after a NICU stay); the Home sheet's chips; History › Trends › Milestones keeps the logged list; before 2 months, 10 months, 320 (also: dark)
node e2e/born-early.mjs ./e2e/out/born-early http://localhost:5173 light   # Settings › Born early: weeks at birth + NICU stay; Home band, Profile page, History without age verdicts, NICU pumping tiles, the NICU stash (colostrum, Take to the NICU), came home, cleared (also: dark)
node e2e/whats-new.mjs ./e2e/out/whats-new light http://localhost:5173   # What's new: nothing on a fresh sign-in, the card after an update, Got it, Settings › What's new (also: dark)
node e2e/quick-log.mjs ./e2e/out/quick-log http://localhost:5173       # one-tap time chips on every sheet, pumping prefilled from the last session, a typed nursing feed ends just now and saves
node e2e/auto-print.mjs ./e2e/out/auto-print http://localhost:5173 [label-dir]   # save prints the sticker (needs BRAMBLE_PRINTER=file://<label-dir> on the companion)
node e2e/multi-bag.mjs ./e2e/out/multi-bag http://localhost:5173 light  # one bottle from several bags (also: dark)
node e2e/keyboard.mjs ./e2e/out/keyboard http://localhost:5173 light   # a sheet fits above the keyboard and is full height once it has gone (also: dark)
node e2e/quick-text.mjs ./e2e/out/quick-text http://localhost:5173 light  # Type it on Home: typed lines open prefilled sheets, nothing saved (also: dark)
MOCK_BB=http://127.0.0.1:<bb-port> LABELS=<file-printer dir> node e2e/travel-stickers.mjs ./e2e/out/travel-stickers http://localhost:5173 light   # travel stickers printed ahead, scanned in the pumping sheet (also: dark)
MOCK_BB=http://127.0.0.1:<bb-port> LABELS=<file-printer dir> node e2e/night-bottles.mjs ./e2e/out/night-bottles http://localhost:5173 light   # premade bottles into spots 1–5, fed from a spot, spot stickers (also: dark, and a 4th argument 320)
node e2e/weight-gain.mjs ./e2e/out/weight-gain http://localhost:5173 light   # gain in grams a day vs the doctor's goal, Day view growth rows per day (also: dark)
node e2e/growth-chart.mjs ./e2e/out/growth-chart http://localhost:5173 light # weight checks (a dashed step from each check, dots met/missed), tap/slide/keys read each weighing, the growth chart by age with WHO bands, feeding by weight (also: dark)
node e2e/doctor-report.mjs ./e2e/out/doctor-report http://localhost:5173 light   # the pediatrician report: the last 14 days without a visit on record, the visit dates typed on the page and remembered, the six headline figures with their range bars and flags, the weight chart with each weighing's change, intake per kg, the daily pattern (a row a day), the weeks, the questions box, one letter page on paper and as a saved PDF, 320 px (also: dark)
node e2e/stash-runway.mjs ./e2e/out/stash-runway http://localhost:5173 light   # how long the stash lasts, the goal in Settings › Pumps (also: dark)
node e2e/day-log.mjs ./e2e/out/day-log http://localhost:5173 light  # History › Day on yesterday: only that day's measurements, Everything logged by kind, the longest gap and edit (also: dark)
node e2e/pumps.mjs ./e2e/out/pumps http://localhost:5173 light      # Settings › Pumps, the pump on each session, History › Trends › Pump: this week against the week before, bar chart and tagging the sessions without a pump (also: dark)
node e2e/label-shots.mjs ./e2e/out/labels http://localhost:5173 [font-dir]   # every label preset rendered 1:1 with Nunito, QR decoded (font-dir: a local copy of Google Fonts' Nunito when offline)
```


```bash
```


### README screenshots

`docs/screenshots/` is made from a made-up baby on the mock stack, never from a real household:

```bash
node e2e/readme-shots.mjs docs/screenshots http://localhost:5173 light
```
