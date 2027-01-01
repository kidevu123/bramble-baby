/**
 * What's new: the release notes a phone shows once after it updates, in the family's words. Every user-visible
 * release adds an entry here (newest first) with the version in package.json. The phone keeps the last version it
 * showed (`bramble.whats-new-seen`).
 * Write `{name}` for the child (other families run their own copy), never a real name.
 */
import { FENTON } from './science/fenton'

export interface Release {
  version: string
  date: string
  items: string[]
}

export const RELEASES: Release[] = [
  {
    version: '2.15.1',
    date: 'Jan 1',
    items: ['With the keyboard open, the field you are typing in stays in view above Save. In a bottle from the stash, the amount was hidden behind it.'],
  },
  {
    version: '2.15.0',
    date: 'Dec 31',
    items: [
      'The Home Screen widget asks one question where it asked five, so it loses fewer. When it has not reached Bramble for two hours, it shows when the last bottle was instead of a clock that runs on.',
      'If it says “Not reached”, run the script in Scriptable and tap Check the connection: it says what went wrong.',
      'A day in History now starts at midnight, as Today on Home does, so both show the same number of feeds. A night’s feeds are on the day of their own time.',
    ],
  },
  {
    version: '2.14.0',
    date: 'Dec 30',
    items: [
      'What the other phone logs now shows on a screen left open, within a minute: Home, the grandparents’ screen and the wall. At midnight they move on to the new day by themselves.',
      'A nursing timer you paused is saved as long as its clock said, without the pause. If a timer cannot be saved, it stays stopped at your tap while you sort it out.',
      'A family that feeds only formula no longer has to change every bottle from breast milk. If the doctor changes the strength, a can you typed in asks for its water again.',
      'With a slow connection, a feed or a bag of milk no longer shows twice, and one entry that will not save no longer holds back the ones after it.',
      'Weights show to the quarter ounce, and tips, the report and the wet-diaper count no longer raise a false alarm for a newborn or a baby born early.',
      'Type it understands “2.15pm”, “yesterday 9”, “1/2 oz” and “left 10 right 5”, and says so when a line holds two things.',
      'Many smaller fixes: reminders, linked calendars, the voice helper, the stash and small phones.',
    ],
  },
  {
    version: '2.13.1',
    date: 'Dec 30',
    items: [
      'The pumping timer stops when you tap Stop. It used to wait for the volume, so the minutes spent pouring and measuring counted as pumping: 2 minutes could be saved as 30.',
      'Type the volume afterwards and tap Save. The finish time can be corrected with a tap, and “Keep going” takes a stop back.',
      'Sessions saved too long before this can be put right: tap the session in History and change Finished.',
      'No tab is lit while you are in Settings: it used to keep the last one you were on.',
    ],
  },
  {
    version: '2.13.0',
    date: 'Dec 30',
    items: [
      'Calories needed beside calories taken in. History › Trends › Feeding shows what {name} needs a day, and a line across the daily bars shows which days reached it.',
      'With a goal from the doctor, that goal is what is needed. Without one it is the FAO/WHO average for a healthy baby of the same age and weight, from two weeks to a year old.',
      'It shows once calories are switched on (Settings › Calories & fortifying) and a weight is logged. An average is a guide, not a target: a baby who is catching up needs more.',
    ],
  },
  {
    version: '2.12.0',
    date: 'Dec 30',
    items: [
      'Formula can be made ahead too. Stash › Make bottles or Make a batch: say how many, and Bramble says how much water and how many scoops, for all of them at once.',
      'Pick your formula once in Settings › Formula. Any can works: type how much water one scoop takes.',
      'The bottles stand in their numbered spots and are good for 24 hours from mixing. A tap in the bottle sheet logs one as formula, and it never shares a bottle with breast milk.',
    ],
  },
  {
    version: '2.11.1',
    date: 'Dec 29',
    items: ['The Home Screen widget no longer says “Not reached” over one lost answer. It asks again, and warns only when what it shows is more than 15 minutes old.'],
  },
  {
    version: '2.11.0',
    date: 'Dec 28',
    items: [
      'Your own Google, iPhone or Outlook calendar now shows in Bramble’s Calendar. Link it once: Settings › Integrations › Calendar.',
      'So a doctor’s app with an “Add to calendar” button takes one tap, and the whole family sees the visit here. With {name}’s name in the title it wears {name}’s colour.',
      'The Home Screen widget can show the calendar: add another one and type calendar as its Parameter. Settings › Home Screen widget has the steps.',
    ],
  },
  {
    version: '2.10.0',
    date: 'Dec 28',
    items: [
      'A family calendar, in the tab where Child was. Drag a sticker onto a day or an hour. Hold an event to move it, pull its lower edge to make it longer, drop it in the bin. Undo is always there.',
      'A colour says who it is for: everyone, {name}, or one of you. Things to do get a box to tick, and a reminder goes to whoever it is for.',
      'On a tablet, the button at the top of the Calendar turns it into the calendar on your wall, with a clock and how long since {name} last ate and was changed.',
      'The Child page is now Settings › Profile & growth.',
      'A fortified bottle no longer shows how much formula to add while milk that is already mixed is waiting in the fridge, so formula is not added twice. Pick the batch or bottle it came from, or a plain bag to see the measure.',
    ],
  },
  {
    version: '2.9.1',
    date: 'Dec 28',
    items: ['A log sheet no longer stays cut off, with Home showing under Save, after the keyboard has gone.'],
  },
  {
    version: '2.9.0',
    date: 'Dec 27',
    items: [
      'Say “log a 90 mL bottle” or “log a wet diaper” to a speaker. It says back what it saved, and “undo that” takes it out. It needs Home Assistant with an AI agent, for example with an Echo turned into its satellite: Settings › Integrations › Voice.',
      'The Home Screen widget fills its space when no milk is ready in the fridge, with a larger face and clocks.',
    ],
  },
  {
    version: '2.8.0',
    date: 'Dec 26',
    items: ['The Home Screen widget is glass. With your iPhone’s Clear look (hold the Home Screen, Edit, Customize, Clear) your wallpaper shows through it.'],
  },
  {
    version: '2.7.0',
    date: 'Dec 26',
    items: ['The Home Screen widget updates itself. Copy the script one last time in Settings › Home Screen widget; after that there is nothing to copy when Bramble changes.'],
  },
  {
    version: '2.6.1',
    date: 'Dec 26',
    items: ['The Home Screen widget’s clocks each keep their own seconds and all tick at the same moment. Copy the script again in Settings › Home Screen widget.'],
  },
  {
    version: '2.6.0',
    date: 'Dec 26',
    items: [
      'Bramble works without a connection. What you log is kept on your phone, takes its milk from the stash, and is sent once when you next have Bramble open with a connection. A line under the title says when you are offline.',
      'If someone else logged the same feed or medicine meanwhile, or used the same milk, Bramble asks you what happened.',
      'On the Lock Screen, the widget has {name}’s face and drawings. Copy the script again in Settings › Home Screen widget.',
    ],
  },
  {
    version: '2.5.0',
    date: 'Dec 26',
    items: [
      'The Home Screen widget signs in by itself: no password to type. If you have it already, copy the script once more in Settings › Home Screen widget.',
      'Your phone tells you when a new version of Bramble is on your server. Settings › Notifications turns it off.',
      'The sign-in page says when it is locked after too many wrong tries. It used to call the right password wrong.',
    ],
  },
  {
    version: '2.4.0',
    date: 'Dec 26',
    items: [
      'Bramble can sit on your iPhone’s Home Screen: how long since {name}’s last feed, diaper and pumping, and the milk in the fridge. Settings › Home Screen widget has the steps.',
    ],
  },
  {
    version: '2.3.0',
    date: 'Dec 23',
    items: [
      'Making bottles is drawn now: tap the bottles on the shelf for how many, use − and + for how much, and watch them fill.',
      'Batches, premade bottles and bags open on a picture of what is left and until when it is good, with everything you can do listed under it.',
    ],
  },
  {
    version: '2.2.0',
    date: 'Dec 23',
    items: [
      'The Play tab is new. Today’s three ideas are big tiles, each with a drawing; tap one for what to do and Did it.',
      'What you did in the last 7 days sits on a shelf of its own, and every idea for {name}’s age is below as a picture card.',
    ],
  },
  {
    version: '2.1.2',
    date: 'Dec 23',
    items: [
      'The sign-in page and the page that adds a child have the new look. Show lets you read the password as you type it, and “Forgot your password?” says who can set a new one.',
    ],
  },
  {
    version: '2.1.1',
    date: 'Dec 23',
    items: [
      'Three settings moved from the Child tab to Settings, under {name}: Weight gain goal, Day and night, and Nap window. What you had set is unchanged.',
      'The Child tab is now about {name}: the age, growth, what to expect and the nap window itself.',
    ],
  },
  {
    version: '2.1.0',
    date: 'Dec 23',
    items: [
      'The tab called Reports is now History. It has three views: Day, Week and Trends (Trends was called Summary). The List view is gone: it repeated what Day already shows. Tap a day in Week to open it.',
      'History says each thing once. Day lists every entry on one line under its kind, and Feeding has one chart you switch between bottles, feeds and calories instead of three.',
      'Fixed: the bell listed milk as “expired” with a date months away. Those were notes planned for that day. It now shows the next 24 hours, one row a bag, with when to use it by. Milk that keeps longer stays on the Stash tab.',
      'Settings is sorted by what it is about: notifications and units first, then the milk, then {name}, then the household. Everything that was there is still there, with the same names.',
      'A row in orange needs you: notifications that cannot arrive, or a scale to sign in to again.',
    ],
  },
  {
    version: '2.0.0',
    date: 'Dec 23',
    items: [
      'Bramble has a new look. The tiles are where they were; what changed is everything they open.',
      'Each sheet takes the colour of its tile: orange is feeding, purple is pumping, yellow is a diaper. If the colour is wrong, you are on the wrong sheet.',
      'Save is always at the bottom of the sheet, under your thumb.',
      'The Stash opens on what you feed from: the batch, then the premade bottles standing on their shelf, each filled to what it holds. Tap one to feed it.',
      "Reports has bigger numbers and fewer boxes, and each category has its own colour.",
      'A darker night mode. Everything you logged is exactly as it was.',
      'A new app icon: a bramble berry in the colours of the tiles. A phone that already has Bramble keeps the old one. To get the new one, open Bramble in Safari, add it to the Home Screen again and sign in there; delete the old one only once the new one works. The new one starts with notifications off.',
    ],
  },
  {
    version: '1.82.4',
    date: 'Dec 23',
    items: [
      'Enfamil NeuroPro Gentlease is one of the formulas in Settings › Calories & fortifying. Its recipes come in level spoons and in grams, from the figures its maker publishes (about 2.3 g a level teaspoon).',
      'At 24 kcal/oz, 120 mL of breast milk takes 1⅝ teaspoons, or 3.6 g on a scale; one level scoop from the can is right for about 290 mL. The scale is the exact way.',
    ],
  },
  {
    version: '1.82.3',
    date: 'Dec 16',
    items: [
      'Fixed: “Undo this bottle” then “Put it back” on a premade bottle that had run out made the bottle vanish. Its milk went back on its bags as good milk, or onto a batch that had already been thrown away, where nothing showed it. A bottle or batch past its time no longer has Undo.',
      'An expired bottle, batch or bag now opens on “Log that feed”: if {name} drank it in time and the feed was never logged, log it there with the time it happened. Discard is under it.',
      'A bottle whose batch was thrown away is no longer undone into it: Bramble says why and the bottle stays where it is.',
    ],
  },
  {
    version: '1.82.2',
    date: 'Dec 12',
    items: [
      'Fixed: a sleep that opens with both its times already filled in (typed as a range under Type it, like “nap 1:30-2:15”) no longer shows the “Just now · 15 min ago” buttons or the timer. A tap on one moved the whole sleep to end now.',
      'Tummy time and other activities typed with a length now end now and start earlier, instead of running into the future. Picking a time on an old weight keeps the day it was measured.',
      'On the simple screen, when a bottle did not finish saving and another bottle or another answer is tapped, the half-saved feed is taken back first, so one feed is never on the timeline twice. A bottle someone else already used says so instead of asking to try again.',
      'Milk out on the counter no longer reads as expired after its pumping time is corrected, and one milk reminder is no longer sent twice after a pour.',
      'Picking Grandma or Grandpa as your own role keeps your phone on the full app, and so does losing admin rights.',
      'A setting changed while offline no longer undoes a newer change made on the other phone. The pediatrician report starts from the visit day’s first weighing and counts the night that ran into its first day.',
    ],
  },
  {
    version: '1.82.1',
    date: 'Dec 4',
    items: [
      'Pouring premade bottles from two batches is simpler: there is no “Both batches” button any more. Each batch is its own button under Pour from, and you tap the ones to pour from. Both start picked; tap one to leave it out, tap it again to put it back.',
    ],
  },
  {
    version: '1.82.0',
    date: 'Dec 3',
    items: [
      'Premade bottles can be poured from two batches at once. When the batches are the same strength, Make premade bottles offers “Both batches”: the older one is poured first, and the last of it is topped up from the newer one.',
      'A bottle with milk from both keeps only as long as the older batch; each bottle says until when before you make it.',
      'Batches of different strengths still go into their own bottles, and a bag of plain milk never goes in with a batch.',
    ],
  },
  {
    version: '1.81.0',
    date: 'Dec 2',
    items: [
      'A second admin. In Settings › Household › People, an admin can open another person and turn on Admin. An admin can add and remove people and set anyone’s password, so if one of you forgets a password, the other resets it from their phone.',
      'If you are the only admin, the People screen now says so. Only an admin can change this, and never for themselves.',
      'Fixed: an admin who picked Grandma or Grandpa as their own role was put on the simple screen, with no way back to Settings. An admin now always has the full app.',
    ],
  },
  {
    version: '1.80.0',
    date: 'Nov 30',
    // The preterm growth chart needs its table, which not every copy of the app has (science/fenton.ts).
    items: FENTON
      ? [
          'For a baby born early (Settings › Born early): {name}’s weight, length and head are now placed on the Fenton preterm growth chart, by weeks of pregnancy, until 50 weeks. After that they are on the WHO chart by corrected age, as before. Reports › Growth says which: “33rd percentile (Fenton)”.',
          'Growth chart in Reports › Growth draws that chart: the 3rd to the 97th percentile, a dashed line at the due date, tap a dot to read it, Zoom in to see it closer. Once there are measurements on both charts, a switch moves between them.',
          'The Child tab and the pediatrician report show the same place on the same chart.',
          'It is the 2013 edition of the chart. Nothing changes for a baby born at term.',
        ]
      : ['Behind the scenes: the growth charts now share one drawing. Nothing looks different.'],
  },
  {
    version: '1.79.1',
    date: 'Nov 29',
    items: [
      'Pouring premade bottles from a batch now shows, right above the Make button, how much the bottles take and how much is left in the batch. It changes as you change the size or the number of bottles.',
      'One tap on “Finish the batch” sets the size so that the bottles you picked use the batch up exactly, with nothing left behind.',
    ],
  },
  {
    version: '1.79.0',
    date: 'Nov 29',
    items: [
      'Premade bottles can be poured from a batch. Mix the batch, then Stash › Make premade bottles (or “Fill premade bottles from it” on the batch): pick the size and how many, and the numbered bottles are filled from it.',
      'Nothing is added to those bottles: they have the batch’s strength, and they keep exactly as long as the batch does. Pouring does not start a new 24 hours.',
      'What is poured comes out of the batch. Undo a bottle that was not really poured and its milk is back in the batch.',
    ],
  },
  {
    version: '1.78.1',
    date: 'Nov 24',
    items: [
      'A full check of the app, and its fixes. Stickers printed in a row now go to the printer one at a time, each on its own connection, so a slow or stopped printer can no longer lose some while Bramble says they were sent.',
      'A bottle from a premade bottle and a batch together takes the premade bottle whole and the rest from the batch, whichever was tapped first. Taking the batch out again for a plain bag makes a plain bottle, not a fortified one.',
      'A premade bottle or batch mixed from thawed and fresh milk keeps only as long as its soonest milk. A premade bottle that comes back into the stash never shares a spot with a newer one.',
      'Smaller ones: “Left in the bottle” keeps a quarter ounce as 0.25; an amount is not changed on a stash bottle while its milk is still loading; Stop on the pumping timer always opens the label; the return key finds a typed code; a batch is no longer called a bag.',
    ],
  },
  {
    version: '1.78.0',
    date: 'Nov 24',
    items: [
      'Saving a pumping session with a volume now puts its milk in the stash, whether or not a sticker prints. Before, it only went in when the sticker printed on save, so sessions saved away from the printer (or filled in afterwards) never reached the stash.',
      'The Stash tab lists pumping sessions whose milk is not in the stash and adds them with one tap. Untick any whose milk is already fed, mixed or thrown away.',
      'A household that does not want this can turn off “Pumped milk goes into the stash” in Settings › Milk labels & printer.',
    ],
  },
  {
    version: '1.77.1',
    date: 'Nov 24',
    items: [
      'Make a batch now gives the recipe for whatever amount you type, even when the stash holds less milk than that, or none. Away from home with nothing logged, it still tells you how much formula to add.',
      'Making the batch (so Bramble can count it down as bottles are poured) waits until that milk is in the stash; one tap sets the batch to what the stash holds.',
    ],
  },
  {
    version: '1.77.0',
    date: 'Nov 24',
    items: [
      'Make a batch: on the Stash tab, mix milk from several bags in one container (fortified or plain) and keep it cold. Bramble gives the one measure of formula for all of it and says what the container comes to.',
      'When {name} is hungry, open Bottle, tap the batch and set what she drank. Only that comes out of the batch; the rest stays for the next bottle.',
      'If she leaves some in the bottle, say how much: it is thrown away, so it comes out of the batch too, but is not counted as fed or in her calories.',
      'A fortified batch keeps 24 hours from mixing, like a fortified premade bottle. Premade bottles in spots 1 to 5 work as before.',
    ],
  },
  {
    version: '1.76.2',
    date: 'Nov 23',
    items: [
      'A sticker could go missing without any error when the printer had closed its connection right after the one before it. Bramble now checks the connection properly and opens a new one, so every sticker in a run reaches the printer.',
    ],
  },
  {
    version: '1.76.1',
    date: 'Nov 23',
    items: [
      'Printing several stickers in a row (travel stickers, the fridge spots 1 to 5) no longer stops after the first one with “Could not reach the Zebra”. The printer takes one connection at a time, so they now all go out on the same one.',
      'While travel stickers print, the screen says how many have gone out.',
      'If a run of stickers does stop part-way, the next tap sends only the ones that did not print, so no code comes out twice.',
    ],
  },
  {
    version: '1.76.0',
    date: 'Nov 22',
    items: [
      'Enfamil A.R. now has teaspoons as well as grams. They come from Enfamil’s own table: a level teaspoon of A.R. is about 2 g, lighter than standard formula, so its spoons are a little bigger than a hospital chart’s.',
      'The grams for Enfamil A.R. went up by about 2%: Enfamil’s table gives a more exact figure for how much room the powder takes than the one used yesterday.',
      'Enfamil says A.R. should not be mixed stronger than 24 kcal/oz because it gets too thick. Bramble will not offer a stronger recipe with it, and at 24 a spoon is rounded down rather than past it.',
    ],
  },
  {
    version: '1.75.0',
    date: 'Nov 22',
    items: [
      'Making several fortified premade bottles now opens on four steps for mixing them as one batch: all the milk in one container, the formula measured once, then how much to pour into each bottle. Bottle by bottle is still there.',
      'Enfamil A.R. is now one of the formulas in Settings, Calories & fortifying. Its recipe is in grams for a kitchen scale and in whole level scoops: Enfamil publishes no weight for a teaspoon of it, so Bramble does not guess one.',
      'No scale? The same screen offers the bottle size at which the batch takes exactly one level scoop from the can, one tap away.',
      'A can typed in by hand is now given in grams and whole scoops too, instead of spoons borrowed from another formula.',
    ],
  },
  {
    version: '1.74.0',
    date: 'Nov 22',
    items: [
      'Fed a bottle in time but could not log it (no internet, a busy night)? Open the expired bottle or bag on the Stash tab and tap Log that feed. Set when {name} was fed, and it counts as fed, not thrown away.',
      'Milk is now judged at the time of the feed, not at the time you log it. A bottle logged for this morning is offered the milk that was good this morning.',
      'A feed set after the milk had already run out is still refused, with the time it kept until.',
      'Feeding a fortified premade bottle from the Stash tab now logs it as fortified, with its calories. Before, it was saved as plain breast milk.',
    ],
  },
  {
    version: '1.73.0',
    date: 'Nov 22',
    items: [
      'A fortified premade bottle now shows when it was mixed, and you can correct it. Its 24 hours count from then, so a bottle made in the app before the formula really went in is no longer called expired early.',
      'On an expired fortified bottle the question is right there: “Formula went in at”. Set the real time and the bottle is good again if it is inside its 24 hours. If it is not, Bramble still says to discard it.',
    ],
  },
  {
    version: '1.72.0',
    date: 'Nov 18',
    items: [
      'The nap window is now a choice. It is off to start with: Home opens on the tiles, and no nap alerts go out.',
      'If sleep timing is what you are working on, turn it on in Child tab, Nap window settings, Nap window on Home. The band and its alerts come back.',
      'Why: sleep matters, but the app was leaning on it everywhere. A nap window is a guess, and a baby who is not sleepy will not nap for it. Play gets the room instead.',
    ],
  },
  {
    version: '1.71.0',
    date: 'Nov 18',
    items: [
      'Home no longer opens on the nap window. The tiles come first: Home is for logging, and for playing.',
      'The nap window is still there when you want it: Child tab, Nap window. Its alerts follow their own switch, in Nap window settings just under it.',
    ],
  },
  {
    version: '1.70.1',
    date: 'Nov 18',
    items: ['The sleep plan has moved out of the way, into Settings. It is optional; Play keeps the middle tab.'],
  },
  {
    version: '1.70.0',
    date: 'Nov 18',
    items: [
      'A new Play tab, where Sleep Plans was: things to do with {name} at this age. Three for today, a different kind each, and every idea for the age underneath.',
      'From 2 months the ideas are CDC’s own tips for the age, word for word. The first weeks come from the NHS and the AAP. Each one says what to do and, where the source says it, what it helps.',
      'Tap Did it and it shows on the timeline as Play and counts in the week, by kind: Social, Language, Thinking, Movement. Nothing is scored.',
      'Tummy time today sits on the same page for the first 6 months, beside what the AAP suggests for the age.',
      'The sleep plan has moved to the Child tab.',
    ],
  },
  {
    version: '1.69.0',
    date: 'Nov 18',
    items: [
      'Every row under Upcoming in Notifications has a bin that works: tap it and that one is not sent. Before, the bin on a nap window alert could do nothing at all.',
      'Clear, beside Upcoming, takes everything listed off in one go. It asks once and says how many are milk use-by alerts.',
      'Upcoming now shows the next 24 hours. Use-by dates weeks and months out are one line at the bottom, a tap away.',
    ],
  },
  {
    version: '1.68.0',
    date: 'Nov 11',
    items: [
      'Premade bottles made together now make one reminder, not one each: “Milk expiring soon · 4 premade bottles”, with the bottles named. The same goes for bags that expire within ten minutes of each other.',
      'The Notifications list shows them as one row too, so a batch of bottles no longer buries the nap window and the diaper check.',
    ],
  },
  {
    version: '1.67.0',
    date: 'Nov 11',
    items: [
      'The pediatrician report is rebuilt as a one-page visit summary: six headline figures, each drawn against its typical range or the doctor’s goal, with anything short marked.',
      'Growth with the WHO range shaded and every weighing listed with its change; feeding with the intake per kilogram; and a daily pattern: each day as a row of 24 hours showing sleep, feeds and diapers.',
      'It now also carries the CDC checklist as you have marked it and a box for your questions, typed above the report. Reports › Summary › Overview › Report for the pediatrician.',
    ],
  },
  {
    version: '1.66.0',
    date: 'Nov 11',
    items: ['Nothing new in this copy: 1.66.0 adds to an integration the public release does not include.'],
  },
  {
    version: '1.65.0',
    date: 'Nov 11',
    items: [
      'A note the morning each new week of {name}’s age begins (each month later on): what to look for at that age. A tap opens What to expect. Settings › Notifications › What to expect turns it off.',
      'Opening Bramble now clears its old notifications from the lock screen, a new one sweeps away those from more than half a day ago, and the Inbox has a Clear for what was sent.',
    ],
  },
  {
    version: '1.64.0',
    date: 'Nov 11',
    items: ['Nothing new in this copy: 1.64.0 adds to an integration the public release does not include.'],
  },
  {
    version: '1.63.0',
    date: 'Nov 11',
    items: [
      'What to expect now says what is too early to expect at {name}’s age, the way a pediatrician would: at two months, no tooth yet (4 to 7 months), no solid food (about 6 months), no rolling or laughing yet. Each line moves on once it is due.',
      'And what is normal even if it worries you: eyes that cross now and then, a smile for you and a stare for strangers, baby acne, a brick-red stain in a newborn’s diaper.',
      'All of it from pages of the AAP, CDC and the NHS, named under “Where this comes from”.',
    ],
  },
  {
    version: '1.62.0',
    date: 'Nov 11',
    items: [
      'Child tab › What to expect now says what to look for at {name}’s age and how to see it: under each thing, something to try. At two months, for instance: hold a rattle off to one side, shake it, and see if {name} looks for the noise.',
      'Every one of those comes from a page of the AAP, CDC or the NHS, named under “Where this comes from”. From 4 months it also lists what the AAP says to tell the pediatrician about.',
      'Add milestone no longer offers a first tooth, first solids, crawling or potty training to a baby months away from them. They appear under “Other firsts” from the age they start to happen.',
    ],
  },
  {
    version: '1.61.0',
    date: 'Nov 11',
    items: ['Nothing new in this copy: 1.61.0 adds to an integration the public release does not include.'],
  },
  {
    version: '1.60.0',
    date: 'Nov 11',
    items: ['Nothing new in this copy: 1.60.0 adds to an integration the public release does not include.'],
  },
  {
    version: '1.59.0',
    date: 'Nov 10',
    items: [
      'Settings › Integrations: the Hatch scale now lives behind one Integrations row, where other devices will join it.',
      'The row says what is connected, and names one that needs you (a sign-in that ended, a choice to make) without opening the list.',
    ],
  },
  {
    version: '1.58.0',
    date: 'Nov 10',
    items: ['Nothing new in this copy: 1.58.0 adds an integration the public release does not include.'],
  },
  {
    version: '1.57.0',
    date: 'Nov 10',
    items: [
      'Child tab › What to expect: a guide to {name}’s age, week by week for the first three months and month by month after. What you may notice, feeding and sleep, what helps, the check-up that is due, and when to call the doctor.',
      'Browse any week or month, back or ahead. Every line comes from the American Academy of Pediatrics, the NHS or CDC, and each period lists its sources.',
      'The milestone checklist moved in with it: mark what you have seen right under the week it belongs to. Reports › Milestones keeps the list of what was logged.',
    ],
  },
  {
    version: '1.56.0',
    date: 'Nov 10',
    items: [
      'Reports › Milestones is now the CDC checklist for {name}’s age: what most children do by 2, 4, 6, 9 months and on to 5 years. Tap an item when you see it; the list keeps the date.',
      'It says how much of the list is seen, when the next one starts, and when the pediatrician is due to run a screening. An item that stays unmarked is something to mention at the next visit.',
      'After a NICU stay of 5 days or more it reminds you of the hearing test due by 9 months.',
      'The milestone sheet on Home offers the same list, and milestones you already logged count.',
    ],
  },
  {
    version: '1.55.2',
    date: 'Nov 8',
    items: [
      'Nothing new in this copy: 1.55.2 changes an integration the public release does not include.',
    ],
  },
  {
    version: '1.55.1',
    date: 'Nov 8',
    items: [
      'Nursing logged after the fact works again: type the minutes and the feed ends just now, with Save live (it used to say the feed would end in the future until Just now was tapped).',
      'Saving a nursing feed or a formula bottle no longer ends on "Cannot reach the server" with the sheet left open (the entry was saved all along; the sheet now closes).',
    ],
  },
  {
    version: '1.55.0',
    date: 'Nov 4',
    items: [
      'Settings › Weighing: the weight of a dry diaper. A weighing taken with a diaper on (the doctor\u2019s scale) gets a Diaper on switch in the weight sheet, and {name}\u2019s naked weight is what gets saved; the entry says what was taken off.',
      'Only a dry diaper can be taken off: a wet one weighs more than a day\u2019s growth, so ask for a naked weight or a fresh diaper at the office.',
      'Type it understands "weight 5 lb 7 oz with diaper".',
    ],
  },
  {
    version: '1.54.1',
    date: 'Nov 3',
    items: [
      'Fixed: Print or PDF did nothing on the phone (an app on the Home Screen has no print dialog). The report page now has Save PDF: the page is drawn in the app and opens in the share sheet, where you can print it, AirDrop or mail it, or save it to Files.',
    ],
  },
  {
    version: '1.54.0',
    date: 'Nov 3',
    items: [
      'The pediatrician report is one printable page from the last visit to this one: type the two dates on the report page and it remembers them.',
      'It shows {name}\u2019s weight as a chart against the doctor\u2019s goal and the WHO curves, the gain since the last visit in grams a day, bottles a day as a chart, feeds, diapers and sleep with what is typical, the weeks side by side, and any fevers or medicines.',
      'Reports › Summary › Overview › Report for the pediatrician, then Print or PDF.',
    ],
  },
  {
    version: '1.53.3',
    date: 'Nov 3',
    items: [
      'Fixed: the Bobbie spoon measures were too big. The app counted a level teaspoon of Bobbie as 1.9 g; Bobbie\u2019s own spec sheet says 2.49 g. So "½ teaspoon" for 60 mL at 22 kcal/oz was really ⅜ (a third), and ½ made about 22.8 kcal/oz. If you mixed by the spoon, your bottles were a little stronger than 22, not weaker.',
      'Fortify recipes now lead with the grams for a kitchen scale, which are exact. Spoons are a second, rounded measure (to the nearest level ⅛ teaspoon, as measuring sets have) and the chart says how far they can land from the strength.',
      'A spoon and its grams are no longer written as if they were the same amount.',
    ],
  },
  {
    version: '1.53.2',
    date: 'Oct 28',
    items: [
      'The fortify recipe left the Stash tab. It now sits folded at the bottom of Make premade bottles and of a fortified bottle: tap "Recipe chart" to open it.',
    ],
  },
  {
    version: '1.53.1',
    date: 'Oct 28',
    items: [
      'Settings › Calories & fortifying shows the recipe chart for your formula and strength.',
      'Fixed: with the keyboard up, the bottle sheet could not scroll down to the time and Save.',
    ],
  },
  {
    version: '1.53.0',
    date: 'Oct 28',
    items: [
      'The fortifying recipe names your formula and gives the grams beside the spoons, for a kitchen scale.',
      'Logging a fortified bottle you mixed yourself says how much powder goes into that amount.',
    ],
  },
  {
    version: '1.52.0',
    date: 'Oct 28',
    items: [
      'Calories are now a switch in Settings › Calories & fortifying, off unless you need them.',
      "With it on, Reports › Day shows the day's total calories, and formula bottles count at the strength you mix them (Bobbie is in the list of powders).",
    ],
  },
  {
    version: '1.51.0',
    date: 'Oct 28',
    items: [
      "Calories: Reports › Feeding shows the calories a day and per kg against the doctor's goal (Settings › Calories & fortifying).",
      'Fortified milk: set the strength, and the Stash tab gives the formula to add for any amount; premade bottles can be made fortified and keep 24 hours.',
      "Fortified bottles keep the strength they were mixed at, so {name}'s calories stay right if the recipe changes.",
    ],
  },
  {
    version: '1.50.0',
    date: 'Oct 28',
    items: ['Moving a bag into the freezer prints its label again, and thawing one prints a new THAWED label with the right use-by times. Turn it off in Settings › Milk labels & printer.'],
  },
  {
    version: '1.49.1',
    date: 'Oct 28',
    items: ['Housekeeping for the public release of Bramble\'s code. Nothing changes in how the app works, and your settings carry over.'],
  },
  {
    version: '1.49.0',
    date: 'Oct 27',
    items: [
      'Times in notifications are in your own time zone. On a server set to another zone, "Last session 6:30 PM" could arrive for a 2:30 PM pump. Settings › Notifications shows the zone.',
      'A session logged late says its day ("at 6:30 PM Monday"), and pings held up while the server could not reach Baby Buddy are no longer sent all at once.',
      'Milk taken out of the fridge onto the counter is counted from when it came out, and says so in its reminder.',
    ],
  },
  {
    version: '1.48.0',
    date: 'Oct 23',
    items: ['Stash › Premade bottles has a small Rearrange link: tap a bottle, then the spot it moved to. A bottle already there swaps places.'],
  },
  {
    version: '1.47.0',
    date: 'Oct 23',
    items: ['The nap prediction on Home (the lime pill) is now called Nap window. It works the same, and its settings on the Child tab are kept.'],
  },
  {
    version: '1.46.0',
    date: 'Oct 23',
    items: [
      'While {name} is in the NICU, the Stash is about what goes in: Take to the NICU moves the bags you bring in out of the home stash in one tap, and the card shows what went in this week.',
      'Milk from the first five days is marked Colostrum on the bag and on the sticker, so it goes first.',
    ],
  },
  {
    version: '1.45.0',
    date: 'Oct 23',
    items: [
      'Settings › Born early: for a baby born before 37 weeks, set the weeks at birth and the NICU stay. Everything already logged is read again with them.',
      'In the NICU, Bramble shows what you log without comparing it to age norms, and the feed and diaper reminders stay quiet. Pump reminders keep going.',
      'Reports › Pumping shows sessions a day against 8 (one at night) and volume against what NICU lactation teams aim for.',
      'After the due date, age norms and growth percentiles use corrected age.',
    ],
  },
  {
    version: '1.44.0',
    date: 'Oct 23',
    items: ['Tap any bar on a Reports chart to see its value and day (and what it is made of, like wet and poo diapers). Tap away to close it.'],
  },
  {
    version: '1.43.0',
    date: 'Oct 23',
    items: [
      'Reports › Feeding: the tiles put Bottle / day right beside what {name}’s weight suggests, with the amount a feed under Feeds / day.',
      'Reports › Diapers leads with how the wet diapers compare to what is typical.',
    ],
  },
  {
    version: '1.42.1',
    date: 'Oct 23',
    items: ['Stash has a small key above the list: what each colour and symbol means (teal snowflake = Freezer, sun = day milk, moon = night milk).'],
  },
  {
    version: '1.42.0',
    date: 'Oct 22',
    items: ['This “What’s new” card. It shows once after each update; Settings › What’s new has it again.'],
  },
  {
    version: '1.41.1',
    date: 'Oct 22',
    items: ['The grandparents’ screen has a way out: tap “Signed in as …” at the bottom, then Sign out.'],
  },
  {
    version: '1.41.0',
    date: 'Oct 22',
    items: ['Grandparents say whether {name} finished the bottle, and how much was left. Your timeline shows “Bottle · finished” or “Bottle · not finished”.'],
  },
  {
    version: '1.40.0',
    date: 'Oct 22',
    items: [
      'A simple screen for grandparents: big Bottle and Diaper buttons, the time is always now, and every save can be taken back.',
      'Grandma and Grandpa get it by themselves. Change it in Settings › People.',
    ],
  },
  {
    version: '1.39.4',
    date: 'Oct 22',
    items: [
      'Stash: the freezer shows only the next bag to thaw; the rest fold under “Show more”.',
      'A premade bottle you have not fed can be undone: its milk goes back on its bags.',
      'Reports › Growth: each weighing is checked against the one before it, the growth chart by age like the doctor’s card (with Zoom in), and how much to feed for her weight.',
      'Night bottles are now called premade bottles.',
    ],
  },
  {
    version: '1.38.1',
    date: 'Oct 21',
    items: ['Your pumps are back in the pump list after the update that hid them.', 'Report cards keep their explanations folded under “About this chart”.'],
  },
  {
    version: '1.37.0',
    date: 'Oct 21',
    items: ['Type a weight in pounds and ounces, the way the hospital writes it.'],
  },
]

/** -1, 0 or 1 for two "1.2.3" versions; missing parts count as 0. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0)
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d < 0 ? -1 : 1
  }
  return 0
}

/**
 * The releases a phone has not been shown, newest first: those after `seen` up to this build. Signing in records
 * the build a phone starts from (`startWhatsNewAt`), so a phone with no record was signed in before this card
 * existed: it gets the last few, not the whole history. A phone many releases behind gets at most `MAX_SHOWN`.
 */
export function unseenReleases(seen: string | null, current: string, releases: Release[] = RELEASES): Release[] {
  const upTo = releasesUpTo(current, releases)
  if (!seen) return upTo.slice(0, FIRST_SHOWN)
  return upTo.filter((r) => compareVersions(r.version, seen) > 0).slice(0, MAX_SHOWN)
}

/** Releases shown to a phone with no record, and the most shown at once. */
export const FIRST_SHOWN = 4
export const MAX_SHOWN = 6

/** Every release up to this build, newest first (Settings › What's new). */
export function releasesUpTo(current: string, releases: Release[] = RELEASES): Release[] {
  return releases.filter((r) => compareVersions(r.version, current) <= 0)
}

const KEY = 'bramble.whats-new-seen'

export function readSeen(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

export function writeSeen(version: string) {
  try {
    localStorage.setItem(KEY, version)
  } catch {
    // Private mode: it shows again next launch, which is harmless.
  }
}

/** An item with `{name}` filled in with the child's first name ("the baby" when there is none). */
export function itemText(item: string, name: string | undefined): string {
  return item.split('{name}').join(name || 'the baby')
}

/** At sign-in: a phone with no record starts from this build (a new caregiver is not shown the history). */
export function startWhatsNewAt(version: string) {
  if (!readSeen()) writeSeen(version)
}
