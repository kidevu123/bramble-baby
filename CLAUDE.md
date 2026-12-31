# Bramble — notes for Claude Code sessions

Baby tracker PWA (React + TypeScript, Vite) on a self-hosted Baby Buddy backend, plus a
small Python companion service (`server/`). Users are on iPhones (PWA added to the Home Screen). Read
`docs/DEVELOPMENT.md` for the layout, dev loop, isolated e2e run and the probe list, `docs/SELF-HOSTING.md` for
installing and deploying; `README.md` is the public front page (screenshots from `e2e/readme-shots.mjs`, a made-up baby).

## Working rules

- **Devices and accounts Bramble signs in to live under Settings › Integrations**: one entry in `useIntegrations` and one sheet in
  `IntegrationsSheet`, never a row of their own on the Settings page. Each reports a state (`off`, `on`, `attention`) so the one Settings
  row can say which needs a person.
- **Who is an admin is Baby Buddy's `is_staff`, changed only through People's `admin`** (`People.change`, `people_django.py`): an admin's
  choice, never about themselves, so the admin who is acting always remains. An admin always has the full app (`screen_of`): the simple
  screen has no Settings. Never add a way for someone who is not an admin to reset another person's password: roles are self-chosen in
  People, so it would make every login an admin. A forgotten password with no second admin is reset on the server
  (`manage.py changepassword`, docs/SELF-HOSTING.md).
- **The Home Screen widget signs in by a one-time code, never a password** (`WidgetCodes`, Settings › Home Screen widget): the code is traded once
  for the person's own token, which lives only in the iPhone's Keychain; it is never written into the script, a file or a log. The script reads only, and updates itself from
  the family's own `/widget.js`: the lines `START` and `END` look for never change, it must always parse and call `update` before it draws, and nothing personal is in it.
  All it draws from comes in one answer (`GET /widget/look/<child>`), and from answers over two hours old no clock runs on. Nothing in it with something drawn on it is solid: iOS's Clear look turns everything white and keeps only the opacity.
- **A speaker's word is not a sheet** (`server/voice.py`, `POST /assistant/<key>`): what is said is saved only through `entries.py`, said back with its amount, milk and time, and undone by voice.
  Whatever would leave the stash or the record wrong is asked, never guessed, and never medicine, weight or temperature. The key opens those tools and nothing else; it stands in the address,
  so it is never logged. The tools' names and arguments are what assistants already know: add, do not rename.
- **A sign-in that fails says why** (`loginProblem`): Baby Buddy locks everyone at an address out for an hour after five wrong tries, the right
  password included, so "wrong password" is said only when its form came back.
- **Colour says what is being logged** (`src/styles/tones.css`, `src/lib/tone.ts`): a sheet about a kind of entry gets `kind` on `Sheet`, a page section
  `data-tone`, and everything in it uses `--accent` / `--accent-soft` / `--accent-ink` / `--accent-on`, never a brand colour by name (teal is sleep, not
  "selected") and never a `tone` prop on a control. Outside a log the accent is green. No coloured side stripes: a tint or a dot says how something stands.
  A sheet's Save is a `SheetFooter`, always at the foot. After a visual change run `e2e/design-audit.mjs` (contrast, 44 px, overflow, and with
  a second build beside it, text that shrank) and look at `e2e/design-tour.mjs` in light, dark and at 320.
- **The milk sheets are built from `src/features/milk/MilkKit.tsx`**: a sheet about a container opens on its picture filled to what is left (`JugPic`, `BagPic`,
  `BottlePic`), the amount and a deadline `Tag`; what can be done is a list of `ActionRow`s, never a stack of buttons, with Discard in a card of its own; the one
  main action is in the `SheetFooter`. A row is drawn a bottle only when the bottles differ. A deadline or a warning is never folded away.
- **History (the tab called Reports until 2.1; its route is still `/reports`) says each thing once**: Day is one day (the tiles hold the counts, the log
  under them adds none), Week the seven days hour by hour (a tap opens the day), Trends the averages by category. A figure is in one place on a
  card: the number and what it is read against (the typical range, the goal) in its tile, never again in a sentence, a chart label or a second
  tile; a sentence only says what to make of it. One chart a card, switched by a tap when there is more than one thing to draw.
- **The Inbox says what is ahead, never a reminder's own words before it is sent** (`plannedRows` in `src/lib/inbox.ts`): a push's title is written
  for the moment it arrives ("Milk expired"), so a planned one is said as a deadline ("Use milk by 7:45 AM tomorrow"), one row a container. Only
  the next 24 hours are listed; milk that keeps longer is one line, since the Stash tab has every date.
- **On the calendar a colour says who, never what** (`src/lib/calendar.ts` `membersOf`/`toneFor`, `src/features/calendar/`): the drawing on an event says what it is.
  An event is the household's, with wall-clock times and no zone, and changes only through `useCalendar().change` → `PUT /calendar` (`server/family_calendar.py`): all or
  nothing, by ids the phone makes up, refused when the other phone changed it first (`rev`). A repeat is one event; moving, stretching or deleting one of its days touches that
  day alone (`detach`, `skips`). Which days a repeat falls on is worked out twice, in the app and on the server for the reminders: both are held to `server/testdata/calendar-days.json`.
  What can be picked up and where it can go is said in the markup (`data-occ`, `data-grip`, `data-sticker`, `data-col`, `data-day`, `data-bin`), and everything a drag does can also be
  done by a tap (the event's sheet). What was logged about the baby is History, not the calendar.
- **A linked calendar is read, never written** (`server/linked_calendars.py`, Settings › Integrations › Calendar): its events carry `from`, have no `data-occ` or grip, open `LinkedSheet` instead of `EventSheet`, and
  come from the server with each day of a repeat worked out there. Its link is a key to the whole calendar: never sent back to a phone, never logged. Only public https addresses are fetched, checked at every redirect
  (`BRAMBLE_CALENDAR_LAN=1` for a family with its own calendar server, and for the probe). A reading that fails keeps the last one and says so.
- **Configuration lives in Settings.** Daily-use screens (log sheets, label sheet, Home) never carry their own
  settings panels or unit toggles. Settings is a list of rows that open focused sheets
  (`MorePage.tsx`), one card a subject (milk, the child, the household): a new row goes under its subject, says its state in a few words, and is
  orange (`attention`) only when it needs a person.
  When a daily-use screen needs one of those sheets, it renders the same shared sheet component nested in
  place (the milk label sheet opens `LabelSettingsSheet`), so closing it returns to where the user was; never
  deep-link with a query parameter (`?open=`), which strands the user on another page.
- **One way in, and Back goes where you came from.** A destination has one entry point: a bottom tab is it
  (no Home card duplicating the Stash tab, no second way to the sleep plan beside its Settings row). Pages reached
  from the top bar or a row (Settings, Insights, timers, Contractions; the child's Profile & growth from Settings, the guide and the nap window from there) show Back, which pops
  history (`useGoBack`: `navigate(-1)`, Home when there is no history). Sheets open in place, never by
  navigating to another page.
- **Play first; the nap window is a household's choice, off by default** (`settings.napWindow.onHome`, Settings › Nap window). Off,
  Home starts with the tiles and no nap alert is planned; on, the band leads Home and its alerts follow their switch. The nap window page
  is on the Profile page either way, and Home's band still shows what is not a prediction (the weeks of pregnancy; where a baby in the NICU or
  before the due date stands). Why: sleep is not unimportant, but the app leaned on it everywhere (a tab, the top of Home, two pushes); a
  nap window is a guess from averages, and a baby who is not sleepy will not nap for it, while giving parents ways to play is something
  they can act on. Do not add a sleep prompt to a daily screen or a default-on sleep push unasked; do not promise that play speeds
  development either (the Play rule below).
- **Never abandon a feature or leave two ways to do the same thing.** Upgrade the existing feature in place,
  or migrate the data and remove the old path in the same change. Never ship a code path that silently
  produces the old behaviour (2026-09-30: the label sheet could still print a label with no volume, so no bag,
  no QR — "two kinds of label"). Before pushing, ask: is there any screen where the old version still shows?

- **Every user-visible release adds an entry to `RELEASES` in `src/lib/whats-new.ts`** with the new `package.json`
  version (a unit test fails otherwise): a few short items in the family's words, `{name}` for the child. Phones show it
  once after they update (Settings › What's new keeps them all).
- **Age-typical figures count from `ageBasis` (`src/lib/preterm.ts`), never from `child.birth_date` directly**: corrected age for a baby
  born early, and `ageHold` (NICU or before the due date) means no verdict by age. Shown ages and Mom's days since delivery stay on the birth.
- **Which growth chart a measurement is read against is decided in one place, `referenceAt` in `src/lib/growth-reference.ts`**: for a baby
  born early, the Fenton preterm chart by postmenstrual age until 50 weeks (where the copy has the chart's table), then the WHO standard by
  corrected age; born at term, the WHO standard from the birth. Every screen that shows a growth percentile goes through `percentileAt` /
  `growthPlaced`, never `percentile` or `fentonPercentile` directly (the chart components draw lines, which is different), so History, the
  Profile page and the pediatrician report cannot disagree. The place on the preterm chart is stated without advice or a label ("small", "SGA").
  The table (`src/lib/science/fenton-data.ts`) is optional: this public copy has none (`FENTON` is null, and everything reads against the
  WHO standard) because the chart's authors give the numbers out on request. Never commit a table here, and never trace one from the
  chart's picture or lift it from a calculator; tests that need a table use `runIf(FENTON !== null)`.
- **The guide by age (`src/lib/guide.ts`) says only what a named page of the AAP's HealthyChildren.org, the NHS or CDC says**: every line carries
  the ids of its pages in `GUIDE_SOURCES` (a test fails otherwise), is written as a range ("between 1 and 3 weeks", "around", "by"), and is put in
  the period where that range begins or centres. Never add a line from memory, a commercial parenting site or a "leaps" calendar; read the page
  first and add it to the sources. A line's `how` (what to try, shown under it) comes from the same pages and is paired only with the thing those
  pages pair it with; where the AAP's older lists and CDC's 2022 lists give different ages, leave the line out.
  The guide describes and never judges the child: what was seen is marked on the checklist beside it.
- **Nothing is offered or suggested at an age it cannot apply to** (chips, placeholders, tips, plans): gate it by an age from a named page, and where
  parents will wonder about it earlier, say so under the guide's Not yet (`NOT_YET`: the line, its source, `from`/`until` in months).
- **A first that is on no CDC list (`KEEPSAKES` in `src/lib/milestones.ts`) is offered only from its `from` age**, taken from an AAP or CDC page,
  and under its own heading, never under CDC's (a tooth, solids, crawling and the potty were once offered to a two-month-old).
- **The weekly note's text comes from the app's guide** (`guidePushPlan` in `src/lib/guide.ts`, handed to the companion by `GuidePushSync`), never
  from a second copy on the server: the companion only keeps the coming periods and sends each on its day.
- **Play ideas are CDC's own "What you can do" tips, in CDC's words (`src/lib/play-data.ts`)**: only the child's pronouns are made neutral.
  An idea is added, reworded or moved to another age only against CDC's page for that age, never from memory, an app or another site; care
  advice (feeding, sleep, safety, behaviour, screens, comforting) is not play and stays out. The weeks before CDC's first list are written
  from named NHS and AAP pages in Bramble's own sentences (`FIRST_WEEKS` in `src/lib/play.ts`): NHS wording is never copied (its terms forbid
  attributing adapted text to it). An idea's `id` is what a done idea is tagged with (`idea:<id>`): never changed, never reused, and it has a drawing in
  `src/features/play/art.ts` (`PlayArt.tsx`: our own, in that one style). An idea's words are read in its sheet before it can be marked done. The Play
  tab counts what was done and never scores the child or the parents, and makes no promise about development.
- **Milestone checklists are CDC's own lists (`src/lib/milestones.ts`)**: an item is added, moved to another age or reworded only against CDC's
  "Learn the Signs. Act Early." checklists, never from memory or another site, and its `text` is the title a logged milestone carries (a
  changed `text` keeps the old one in `aliases`, or entries already logged stop counting). An unmarked item is "not marked", never "missed"
  or "delayed": the app says to tell the doctor and does not diagnose.
- `npm run check` (typecheck, lint, unit tests, build) must pass before any push. Server tests:
  `python3 -m unittest server/test_server.py server/test_hatch.py server/test_people.py server/test_nudges.py server/test_entries.py server/test_voice.py server/test_family_calendar.py server/test_linked_calendars.py` (needs a venv with `pywebpush py-vapid cryptography Pillow`).
- The mock backend in `e2e/mock-babybuddy.mjs` is not Baby Buddy; when in doubt about an API rule
  (required fields, unique periods, tag permissions), check Baby Buddy's source, not the mock.
- Baby Buddy stores bare numbers. Which units they are in is recorded once per child in the shared child
  settings (`storageUnits`, seeded by `StorageUnitsSeeder`, never changed). Each phone has its own display
  units (`prefs.units`); `useChildEvents`/`useGrowth` convert rows to display units on read and every
  write site converts back with `useUnitBoundary().toStorage` (`src/lib/storage-units.ts`). Never read
  `.amount`/`.weight`/`.temperature` from a raw endpoint result in UI code, and never rewrite stored rows.
- Milk stash volumes are millilitres on the companion: `volume_ml` is the label volume and never changes with use,
  `remaining_ml` is what is still in the bag; convert with `bagVolume`/`bagLeft`/`bagAmountIn`/`toMl` in `src/lib/milk.ts`.
  A bottle takes from bags only through `PUT /milk/feeding/<id> {takes}` (the feeding's whole allocation, one use row per
  bag, checked as a whole, adjusted on edit, `[]` on delete; a new bottle sends its takes with itself, through the outbox) or its one-bag case `POST /milk/<id>/use` (this bag and no
  other); every change to a balance is a `milk_uses` row (bottle/elsewhere/adjust); the bag becomes `used` only under
  1 mL left; `PATCH remaining_ml` sets the balance by hand; Undo is `PATCH status:'stored'`, which reverses the last use; a
  bag the feeding no longer draws on gets its milk back (`_give_back`). The app plans the split with `planTakes` (oldest
  picked bag empties first) and never writes bag balances itself.
  Night bottles (`kind: 'bottle'`, `spot` 1–5) are made only through `companion.milk.makeBottles` (Stash › Make night bottles):
  the milk leaves the bags then (`combined` uses), and a feed from a bottle takes it whole; an unfed bottle is undone only
  through `companion.milk.unmakeBottle` (the pours given back, the bottle removed; never once its time has run out or when anything it was poured from was discarded: an undo neither makes milk good again nor loses it), and changes spot only through
  `companion.milk.moveBottle` (`POST /milk/<id>/spot`; a bottle already in that spot swaps into the old one). Two stored bottles
  never share a spot: one coming back into the stash (its feed deleted, Undo) keeps its spot only while nothing else is in it,
  else takes the lowest free one, else none (`_free_spot`; the Stash tab lists it under the spots). Something made ahead keeps
  only as long as its soonest milk, each bag by its own clock (`_milk_keeps`), never by the oldest pump and earliest thaw alone.
  A batch (`kind: 'batch'`, no spot) is made only through `companion.milk.makeBatch` (Stash › Make a batch): one container mixed ahead,
  and a feed from it takes only what was poured (what she drank plus what she left in the bottle), never the whole; it is undone through
  `unmakeBottle` while nothing was poured, and is never a source for another batch. Premade bottles may be poured from it (the same
  `makeBottles`, Pour from): such a bottle takes from batches alone, never a bag with them, and from several only when they are one
  strength (`sameStrength`; picked together by a tap under Pour from, `tapBatch`); it adds nothing and carries the batches' strength, the earliest `mixed_at` among them and the soonest of
  their deadlines, so pouring never starts a new day; undone, each batch has its own milk back. Bags taken to the NICU leave only through
  `companion.milk.toNicu` (`POST /milk/nicu`, one `nicu` use each; Undo reverses it). A bag takes a travel sticker's
  code (printed ahead, `milk_travel_labels`) only through `travel_code` on create/update; codes come from `_fresh_code`.
  **No deadline is ever typed or reset**: `expires_at` follows from facts (when pumped, thawed, mixed, moved, and the household's windows), so
  milk is "unexpired" only by correcting a fact that was wrong: `moved_at`, `pumped_at`, or a fortified bottle's `mixed_at`.
  **Milk is judged at the time of the feed, not at the time it is logged**: the bottle sheet sends the feed's start as `at` with its takes,
  offers what was good at that moment, and the server refuses only new milk whose time had run out before it; never compare a bag with "now" to
  decide whether a feed could have used it. Bags are created only through `companion.milk.create`, from four places: the label sheet from a pumping session
  (registers on the explicit Add to stash step once a volume is typed, or at once when the caller supplies it, idempotent
  per `pumping_id`), saving a new pumping entry with a volume (the `bag` sent with the entry, `useAutoPrint().bagFor`, filled by `server/entries.py` with `pumping_id`, so the label
  sheet later finds that bag: whenever the sticker prints on save **or the household keeps a stash**, `stashOnSaveWanted`; the milk
  going into the stash never depends on a sticker printing), the Stash tab's "Pumped, not in the stash" for sessions saved without
  one (`pumpsNotInStash`, the same call), and the Stash tab's "Add milk you already have" (`intake` mode:
  no pumping entry, idempotent per `client_key`). Never create Baby Buddy pumping entries for milk added that way. Expiry always counts from the real
  `pumped_at`, or from `thawed_at` for thawed milk; the server refuses future times; already-expired milk is accepted but
  shown as expired and gets no reminders. `milk_bags` is live: new columns go in `ADDED_COLUMNS` and indexes in
  `LATE_INDEXES` in `server/milk.py`, with a migration test from the old schema. Bags leave the stash only through
  `status: 'used' | 'discarded'`; reminders for a bag carry `tag: milk:<id>`.
- **On a Zebra it is one label, one connection, one at a time** (`Printer` in `server/milk.py`): before a label goes out the one before
  it stops listening and closes (`_release_line`, `ZebraLink.finish`), a refused connection is retried, and a label is never written into
  a connection that carried another, nor sent a second time by itself (both lose stickers without an error). What a print server does on
  the wire is assumed from one error message and a fake: change this only with what a real printer did.
- Run server tests with `PYTHONDONTWRITEBYTECODE=1 <venv>/bin/python -m unittest server/test_server.py`;
  `server/__pycache__` is untracked and ignored.
- **A powder's spoon weight (`gPerTbsp` in `POWDERS`) comes only from the maker's published grams per teaspoon or tablespoon**, or from the
  maker's own table of grams against level household measures of that powder when its rows agree (Enfamil A.R.); never
  derived from "about N tablespoons a scoop" or a scoop's volume, and never validated against another chart's inferred household measure
  (1.9 g a teaspoon of Bobbie instead of its published 2.49 g once wrote ½ teaspoon where ⅓ was right). A powder with no published
  figure (`gPerTbsp: null`: a can typed in) shows grams and whole scoops only, and a new powder's figures (calories, the room it takes, spoons)
  are read from the maker's own sheets, named in a comment beside them, with a test that reproduces a row of the maker's table. A maker's
  limit on strength is `maxKcalPerOz`: refused above it in Settings, and a spoon never rounds past it. Every recipe line writes the grams and the spoons as two measures ("⅜ teaspoon, or 0.9 g on a
  scale"), spoons to the nearest ⅛ teaspoon, never as if one were the other.
- **Formula made ahead is the can's own measure** (`src/lib/formula.ts`, `milk_bags.formula`): water first, then whole level scoops, never part of one; a formula is listed by name only when its
  maker's own sheet was read, any other can is typed in, and nothing is assumed for it. It keeps 24 hours from mixing, never shares a container or a feed with breast milk (refused by the server), is logged as
  formula (`feedTypeOf`), and is never counted as breast milk (the runway, pump nudges, "keeps a stash").
- **A timer's state is in its name** (`src/features/timer/timer-stop.ts`, `src/lib/nursing.ts`): the finish of a stopped one, the seconds of each side. What is saved is what the clock on the page showed, never the time until a save went through; a refused save keeps the tap as the finish.
- **A screen may be left open** (the wall, Home on the counter): what it shows is read again every minute, and "today" comes from `useNow`, never from a date taken when it opened.
- **A new entry goes out only through the outbox** (`submitEntry` in `src/lib/outbox.ts`, `PUT /entries/<key>` in `server/entries.py`; the `create`/`save` of
  `endpoints.ts` already do): it is kept on the phone first, carries its milk (`takes`), its bag and its timer in the same step, and is sent under one key until the
  server has it. Never post a new entry to Baby Buddy directly, never follow it with a second call it depends on (a stash step, a timer delete), and never
  treat anything but a JSON object from the companion as an answer (a Wi-Fi sign-in page answers too). A waiting entry has a negative id and is laid over what was read
  (`withWaiting`, `stashWithWaiting`); a screen that calls the server about an id below 0 is a bug. What needs a person is asked in `OutboxSheet`, never decided. A read that failed says so and never shows zeros.
- A bottle's strength is a `kcal:<n>` tag (`src/lib/calories.ts`); a fortified bottle is tagged when it is saved and an edit sends
  the full tag list through `withKcalTag`, so a later recipe never rewrites the calories already logged. The household's
  fortification and calorie goal are `settings.fortify` / `settings.calorieGoal` (Settings › Calories & fortifying); recipes
  come only from `recipeFor` in `src/lib/fortify.ts` (several bottles mixed at once from `batchFor`: the milk together, one measure, each bottle its share). Calories are a household switch (`settings.caloriesOn`, off by default):
  read them only through `calorieTracking(settings)` (null when off), and save a bottle's tag only through `strengthToSave`.
  What a day needs comes only from `needFor`: the doctor's goal at that weight, else the FAO/WHO average for the age and weight (`src/lib/science/energy.ts`), never a figure from memory
  or a flat range. Only the doctor's goal is judged against; where the average leaves a baby out (born early, very small) the card says so in the open, not in a fold.
- A pumping entry's pump is a `pump:<name>` tag beside the `caregiver:` tag (`src/lib/pumps.ts`); every write of a pumping
  entry sends its full tag list through `withPumpTag`, so neither tag is lost on an edit. The pump list is `settings.pumps`
  (Settings › Pumps), never hard-coded in a sheet.
- Never put credentials, tokens or the root password in the repo, commit messages, or PR text.
