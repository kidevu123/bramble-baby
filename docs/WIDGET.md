# Bramble on the iPhone's Home Screen

A web app cannot put a widget on an iPhone, so this one runs in [Scriptable](https://scriptable.app), a free app that
shows a small script as a widget. It reads Bramble and shows:

- **Medium**: how long since the last feed, diaper and pumping, as ticking clocks, with a face that follows the feed;
  and the fridge's premade bottles and batch, filled to what they hold, with the first deadline. Each colour opens its log sheet.
- **Small**: the feed and the diaper.
- **Lock Screen** (the rectangle): the two times.

**The face** is content after a feed, awake later, and has its mouth open past the usual gap; the ring round it fills up
over that gap. The usual gap is the middle one of the last three days' own feeds, so it needs six feeds, and there is none
during a NICU stay. It is a pattern, not hunger: go by the baby.

## Set it up (once on each phone)

In Bramble on the iPhone, open **Settings › Home Screen widget**: it has these steps, and copies the script with your
Bramble's address already in it.

1. Install **Scriptable** from the App Store.
2. Copy the script (without the app: everything in [`widget/bramble-widget.js`](../widget/bramble-widget.js)). In
   Scriptable tap **+**, paste, and name the script Bramble.
3. Run it. Check the address, sign in on the page that opens, and close the page when you see Home.
4. On the Home Screen: hold, **Edit**, **Add Widget**, Scriptable, small or medium. Then hold the widget, **Edit Widget**,
   and choose Bramble as the Script.

Run the script again to preview it, sign in again, or remove the sign-in from the phone.

## Good to know

- **The clocks are what moves.** iOS plays no animations in a widget like this; the pictures change when it refreshes.
- **A new version** of the script is pasted over the old one; the phone stays signed in.
- **It can be behind.** iOS decides when a widget refreshes. The script asks for every ten minutes; it can take longer.
  The clocks count by themselves, but a feed the other parent just logged shows only after the next refresh, so the widget
  always says "As of 2:14 PM". Look in Bramble before feeding on the strength of it.
- **It needs the same connection as Bramble.** Where Bramble does not open, it shows the last answers and "Not reached".
- **A tap opens Safari**, not the Home Screen app: iOS gives a widget no way to open that one. Sign in there once.
- **It only reads**, and never sees your password. The sign-in is kept in the iPhone's Keychain, where every script in
  Scriptable can read it: run only scripts you trust there.
- Someone who can see the Lock Screen can read a widget placed on it.

`e2e/widget.mjs` runs the script against the mock stack with a stand-in for Scriptable.
