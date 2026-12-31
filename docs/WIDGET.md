# Bramble on the iPhone's Home Screen

A web app cannot put a widget on an iPhone, so this one runs in [Scriptable](https://scriptable.app), a free app that
shows a small script as a widget. It reads Bramble and shows:

- **Medium**: how long since the last feed, diaper and pumping, as ticking clocks, with a face that follows the feed;
  and the fridge's premade bottles and batch, filled to what they hold, with the first deadline. Each colour opens its log sheet.
- **Small**: the feed and the diaper.
- **Lock Screen**: the rectangle has the face with its ring and the two times, the circle the face and the feed, and the line
  above the clock says when the last feed was. iOS shows them in one colour.

- **The calendar instead**: the same script with `calendar` as the widget's Parameter shows today's date and what comes next on the family's
  calendar, linked Google and iPhone calendars included, each in the colour of whoever it is for. Small, medium, large and the Lock Screen.

**The face** is content after a feed, awake later, and has its mouth open past the usual gap; the ring round it fills up
over that gap. The usual gap is the middle one of the last three days' own feeds, so it needs six feeds, and there is none
during a NICU stay. It is a pattern, not hunger: go by the baby.

## Set it up (once on each phone)

In Bramble on the iPhone, open **Settings › Home Screen widget**: it has these steps, and copies the script with your
Bramble's address and a one-time sign-in code in it. Each person copies their own: a copy signs in as whoever copied it.

1. Install **Scriptable** from the App Store.
2. In Bramble tap **Copy script**. In Scriptable tap **+**, paste, and name the script Bramble.
3. Run it within half an hour. It signs in by itself, with no password, and shows a preview.
4. On the Home Screen: hold, **Edit**, **Add Widget**, Scriptable, small or medium. Then hold the widget, **Edit Widget**,
   and choose Bramble as the Script. For the calendar add another one and type `calendar` beside Parameter there.

**Liquid Glass**: hold the Home Screen, **Edit**, **Customize**, **Clear** (iOS 26). iOS then puts its glass behind the widget, with your
wallpaper showing through, and draws the rest in white; Dark or Auto there is easier to read on a pale wallpaper. It is one
switch for the whole Home Screen, icons included. In the usual look Apple's documentation has no see-through ground for a widget, so there
it keeps a plain one, with tinted glass panes on it.

Run the script again to preview it, check the connection, change the child or units, or remove the sign-in from the phone.

## Good to know

- **The clocks are what moves**, each with its own seconds, all changing at the same moment. iOS plays no animations in a widget like this; the pictures change when it refreshes.
- **It updates itself.** At each refresh the script asks your own Bramble for `/widget.js`, and when that one is different it
  replaces itself with it; the refresh after that shows the new one. A script copied before Bramble 2.7.0 cannot do this yet: copy it once
  more. What this means: the phone runs whatever script your Bramble server serves, over https, as the app itself does.
- **Sign in again** on the widget: copy the script again in Bramble, paste it over the old one and run it once.
- **It can be behind.** iOS decides when a widget refreshes. The script asks for every ten minutes; Apple allows a widget 40 to 70
  refreshes a day, so expect 15 to 60 minutes between them, and no script can change that.
  The clocks count by themselves, but a feed the other parent just logged shows only after the next refresh, so the widget
  always says "As of 2:14 PM". Look in Bramble before feeding on the strength of it. To hear about it
  at once, turn on Settings › Notifications › When the other person logs.
- **It needs the same connection as Bramble.** Where Bramble does not open, it shows the last answers and "Not reached", once they are more than
  15 minutes old. A question that fails is asked twice more first. "Bramble error 502" means it was reached and something is wrong on the server.
  Once the answers are over two hours old the clocks stop and the times stand in their place ("4:26 PM · Wed"): something was probably logged since.
- **Why it was not reached:** run the script in Scriptable and tap **Check the connection**. It asks once from the app and lists how the widget's own
  last looks went, in iOS's words. If the app gets through and the widget does not, and your Bramble has an address on the home network, see that
  Scriptable is on in iPhone Settings › Privacy & Security › Local Network.
- **A tap opens Safari**, not the Home Screen app: iOS gives a widget no way to open that one. Sign in there once.
- **It only reads**, and never asks for a password: the copied code is traded once for your sign-in, which is kept in the iPhone's Keychain, where every script in
  Scriptable can read it: run only scripts you trust there.
- Someone who can see the Lock Screen can read a widget placed on it.

`e2e/widget.mjs` runs the script against the mock stack with a stand-in for Scriptable.
