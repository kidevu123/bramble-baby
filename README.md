<p align="center">
  <img src="public/icons/icon-192.png" width="96" height="96" alt="Bramble icon" />
</p>

<h1 align="center">Bramble</h1>

<p align="center">
  <b>A free, self-hosted baby tracker for the iPhone.</b><br />
  Log a feed in one tap, see what the week actually looked like, keep a breast-milk stash with QR-coded labels,<br />
  and keep going when the baby is born early or starts out in the NICU.<br />
  No subscription and no ads. The data stays on your own server.
</p>

<p align="center">
  <img src="docs/screenshots/home.jpg" width="200" alt="Home: one tile per thing you log" />
  <img src="docs/screenshots/reports-day.jpg" width="200" alt="History: a day at a glance against the baby's own week" />
  <img src="docs/screenshots/growth-chart.jpg" width="200" alt="Growth chart with WHO percentile bands" />
  <img src="docs/screenshots/stash.jpg" width="200" alt="Breast-milk stash in the fridge and freezer" />
</p>

Bramble is a Progressive Web App (add it to the Home Screen and it behaves like an app) built on top of
[Baby Buddy](https://github.com/babybuddy/babybuddy), the open-source baby tracker. Baby Buddy stores the entries;
Bramble is the fast phone front end and a small companion service that adds what Baby Buddy doesn't have: a milk stash,
smart reminders, shared timers, people and roles, label printing, and a connection to a smart scale.

It was built for one family's newborn and is used by them every day; everything shown here is in that daily use.

## What it does

### Logging that takes a second
- One tile each for **sleep, nursing (left/right timers), bottle, solids, diapers, potty, pumping, medicine,
  temperature, growth, activities and milestones**, with alarms on the tiles you want reminders for.
- Logged it late? Every sheet has **Just now · 15 min ago · 30 min ago · 1 h ago** chips. The pumping sheet opens
  already set to your last session's length with the volume field ready, so you type the mL and save.
- **Type it**: write `60 ml bottle 3pm`, `wet diaper`, `pump 90` or `nap 1:30-2:15` and the right sheet opens filled
  in. Nothing is saved until you press Save.
- **Works without a connection**: what you log is kept on the phone and sent once, the next time Bramble is open and reaches your server.
- **Shared timers**: start a nap on one phone and it's running on the other.

### A history that answers the question you had
- **Day**: four tiles (sleep, feeds, diapers, pumped), each against the baby's own week and the age-typical range;
  a 24-hour strip; and *Everything logged*, the day's entries by kind with the longest gap between feeds, so you can
  check that nothing was missed.
- **Week**: the seven days hour by hour; tap one to open it.
- **Trends**: every category over 7 days to a year. Tap any bar for its value.
- **Feeding by weight**: what the baby's latest weight suggests a day (150–180 mL/kg) right beside what was given.
- **Calories and fortified milk** (a switch, off unless you need it): the day's total calories beside what the day needs (the doctor's goal, or the FAO/WHO average for the baby's age and weight), and the formula to stir into
  breast milk for the prescribed strength (any amount, premade bottles that keep 24 hours), worked out from the powder's label.
- **Growth**: daily gain in grams against the pediatrician's goal, each weighing marked met or missed, and a
  **growth chart by age** with the WHO percentile bands the doctor's card uses.
- **A report for the pediatrician**: growth, daily averages and a day-by-day table, printed to PDF or shared as text.

<p align="center">
  <img src="docs/screenshots/pumping.jpg" width="320" alt="Which pump does best: volume per session by pump" />
</p>

### Pumping and a breast-milk stash
- Save a pumping session and its **milk label prints by itself**: the volume, when it was pumped (with a sun or a moon
  for day or night milk), use-by dates for room, fridge and freezer (CDC guidelines), and a **QR code** for the bag.
- The **Stash** tab lists every bag by place, soonest deadline first. Scan a bag's QR when you make a bottle; a bottle
  takes only what was poured, and one bottle can come from several bags. You're warned before milk expires, and
  milk left out on the counter gets a "fridge it by" reminder.
- **Formula made ahead**: how much water and how many scoops for any number of bottles or one batch, and 24 hours of keeping count
- **Premade bottles** for the night (numbered fridge spots 1–5), **travel stickers** printed ahead for pumping away
  from home, and milk you already have (from the hospital) added with its real pumped time.
- **Which pump does best**, pumping this week against last week, and a nudge when supply drops three days in a row.
- Prints straight to a **Zebra** or **Brother QL** label printer on the network (or a Niimbot over Bluetooth through a
  small bridge), or through AirPrint and the share sheet.

<p align="center">
  <img src="docs/screenshots/label.jpg" width="240" alt="The milk label: volume, pumped time, use-by dates and a QR code" />
</p>

### Play, by age
- A **Play** tab with things to do together at the baby's age: three for today, a different kind each (social,
  language, thinking, movement), and every idea for the age underneath. From 2 months they are CDC's own tips for the
  age, word for word; the first weeks are from the NHS and the AAP.
- **Did it** logs the idea as a Play activity, so it is on the timeline and on the week's shelf. Nothing is scored.
- **Tummy time today** against what the AAP suggests for the age, for the first six months.

### A family calendar you move with your fingers
- **Drag a sticker** (Doctor, Visitors, Dinner…) onto a day or an hour; hold an event to move it, pull its edge to make it longer,
  drop it in the bin. Undo is always there.
- **A colour says who**: everyone, the baby, each parent. Chores get a box to tick; reminders go to whoever the event is for.
- **On the wall**: open it on a tablet and it is the kitchen calendar, with a clock and how long since the last feed and diaper.
- **Your own calendar in it**: link a Google, iPhone or Outlook calendar and its events show for everyone, a doctor's visit added from the clinic's app included. Bramble only reads it.

### Why play comes first
Earlier versions leaned on sleep everywhere: a nap prediction on top of Home, a Sleep Plans tab, nap alerts. Sleep
matters, and all of that is still here. But a predicted nap window is a guess from averages, and a baby who is not sleepy
will not nap because an app says so; an app that opens on the next nap turns the day into a countdown to it. So Bramble
opens on what you do with the baby: Home is for logging, the middle tab is Play, and the nap window is something a
family turns on (Settings › Nap window) when sleep timing is what they are working on. Neither is scored.

### Born early, or starting out in the NICU
- Set the **weeks of pregnancy at birth** and the **NICU stay** once. Every age-based figure then uses
  **corrected age** (feeds, sleep, wake windows, weight gain, WHO percentiles) until two.
- While the baby is in the NICU, Bramble shows what you log but doesn't compare it with age norms. The feed and diaper
  reminders stay quiet, because the nurses do that part.
- **Pumping for a NICU baby**: sessions a day against 8 (with one at night) and volume against what NICU lactation
  teams aim for (about 500 mL a day by day 7 and 750 by day 14). The first two weeks are never called low.
- The Stash turns into **Take to the NICU**: the bags going in leave the home stash in one tap, and **colostrum** is
  marked on the bag and the label so it goes first.

### For the whole family
- **One login per caregiver** with a role (Mom, Dad, Grandma…), so every entry says who logged it. Optional pings tell
  the other phones when someone logs a feed, so nobody feeds twice.
- A **simple screen for grandparents**: two huge buttons (bottle and diaper), no dates and no settings.
- **Notifications** worked out from what you log: feeding due, time to pump, no wet diaper in a while, an evening
  summary. Quiet hours are respected.

### Devices (optional)
- **By voice**: "log a 90 mL bottle", "log a wet diaper", "undo that", through Home Assistant with an AI agent, for example with an old Echo
  turned into its satellite. It says back what it saved: [docs/VOICE.md](docs/VOICE.md).
- **Hatch Grow** smart changing pad: weighings arrive by themselves, with the time they were taken.

## How it works

```
 iPhone (Home Screen app)
        │  HTTPS
        ▼
 nginx ──► /            Bramble PWA (React + TypeScript, Vite)
       ──► /api/        Baby Buddy (Django): feeds, sleep, diapers, growth…
       ──► /bramble/    Companion (Python): stash, labels, reminders, Web Push,
                        people, timers, Hatch scale
```

Each family runs its own copy: its own Baby Buddy, its own companion, its own data. An old laptop, a mini PC or a
Proxmox container is plenty. Everything household-specific (people, printer, push contact, pumps, units, scale sign-in) is set from the app's Settings by the household's admin.

## Get started

1. Install [Baby Buddy](https://docs.baby-buddy.net/) and make it reachable over HTTPS.
2. Build Bramble (`npm ci && npm run build`), serve `dist/` with `deploy/nginx-bramble.conf`, and install the
   companion with `server/install.sh`.
3. Open it in Safari on the iPhone, tap Share › Add to Home Screen, and sign in with your Baby Buddy login.

A Home Screen widget (last feed, diaper and pumping, or the family calendar) is optional: **[docs/WIDGET.md](docs/WIDGET.md)**.

The full walk-through is in **[docs/SELF-HOSTING.md](docs/SELF-HOSTING.md)**. To work on the code, see
**[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)**: a mock Baby Buddy, unit tests, server tests and Playwright probes that
run in light and dark mode without touching real data.

## Good to know
- **Not medical advice.** Age-typical ranges come from published guidance (WHO growth standards, AAP, CDC, sources
  listed in the app's Insights), but your pediatrician and NICU team come first.
- **iPhone web apps can't use Bluetooth, USB, Live Activities or widgets**, so label printing goes through the server or the
  share sheet, and the widget runs in a separate free app.
- The Hatch connection uses Hatch's unofficial cloud API, with your own account. It can stop working whenever Hatch
  changes something.
- **Trademarks.** Bramble is an independent project. It is not made by, affiliated with or endorsed by Baby Buddy,
  Hatch, Apple, Zebra, Brother, Niimbot, any breast-pump maker or any other baby-tracking app. Product names are
  trademarks of their owners and are used only to say what Bramble works with.

## Credits
- [Baby Buddy](https://github.com/babybuddy/babybuddy) (BSD 2-Clause): the backend everything is stored in.
- Growth percentiles: the WHO Child Growth Standards (© World Health Organization), reproduced with attribution for
  reference in `src/lib/science/growth-data.ts`; that data is not covered by the MIT licence. Breast-milk storage
  times follow CDC guidance.
- Developmental milestones: the checklists of CDC's "Learn the Signs. Act Early." program (2022 revision with the
  American Academy of Pediatrics), in `src/lib/milestones.ts`. Use of CDC material does not imply endorsement by CDC.
- The guide by age (`src/lib/guide.ts`) states facts from pages of the American Academy of Pediatrics' HealthyChildren.org,
  the NHS and CDC in Bramble's own words; each period lists the pages it rests on. Bramble is not affiliated with them.
- Play ideas (`src/lib/play-data.ts`): CDC's "What you can do" tips from the same "Learn the Signs. Act Early." pages,
  in CDC's words with the child's pronouns made neutral; public domain, free at cdc.gov. The ideas for the first two
  months are written from NHS Start for Life pages and the AAP's tummy time page. Contains public sector information
  licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
- The Niimbot printer protocol in `server/niimbot_proto.py` is vendored from
  [niimprint](https://github.com/AndBondStyle/niimprint) (MIT, © 2023 kjy00302); its licence is kept in that file.
- Food photos: CC0, from rawpixel (list in `src/lib/food-credits.json`). Fonts: Nunito and Fraunces (SIL Open Font
  License), via Google Fonts.

## License
[MIT](LICENSE). Use it, change it, run it for your own family. Baby Buddy keeps its own BSD 2-Clause license.
