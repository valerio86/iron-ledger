# Handoff

The single source of truth for what's next: open to-dos, the backlog, and what's deliberately not planned.
Remove an item once it's done (git history keeps the record). Last updated 2026-12-29.

## Next up

Suggested order on 2026-12-05:

1. **Try the 2026-12-04 changes at a real workout, on the phone:** joint care, the slow version and gentler swap on a
   joint caution, "Stiff today?" tips, rest-day mobility, the shared exercise list with its muscle filter, and
   "What more gear would unlock", and the 2026-12-05 theme switch (Setup → The app → Theme). So far they've been
   checked in tests and desktop Chrome only.
2. **Try the 2026-12-18 additions:** eight new exercises (step-up, bent-knee calf raise, Nordic curl, weighted crunch,
   dead bug, farmer's and suitcase carries with a weight field, tibialis raise as ankle care) and Progress → Strength →
   Tests and milestones (+ Log → Tests). Checked in tests and desktop Chrome with demo data only.
3. **Try the 2026-12-23 layout (live):** no banner, the gear in the title row, Today with
   the plan and Start first and readiness said once, lifts first on Strength, Garmin mornings in the body sheet.
   Checked in tests and headless Chrome with demo data only. Next idea after it: a full-screen workout mode (no tabs,
   strip or title row while training), suggested but not agreed.
4. **Try Away mode on a trip (2026-12-29):** bodyweight sessions with no gear, a table, a bar or bands. The starting
   steps per strength level (`AWAY_LADDER` in app.js) and the new exercises' joint values are judgment calls, so check
   that the first session isn't far too easy or too hard. Checked in tests and headless Chrome with demo data only.
5. **Post sessions to Strava** (see Features). Parked by the user on 2026-12-05 ("keep this for later").

Error reports are live (2026-12-05): worker redeployed with `ADMIN_UID` set, and the row shows in Setup for the
user's account. The first GitHub Actions run passed (237 of 237).

## Features

- **Post sessions to Strava.** Send a finished lifting session out as a Weight Training activity, with the exercises
  in the description. It needs the `activity:write` scope (users reconnect once) and a new worker endpoint.

## Simpler screens

The rule: more graphics, less text. Add a graphic only when it removes text. Keep words on warnings and buttons,
keep the coach's "why" one tap away, and never rely on colour alone.

Still to consider:

- Exercise names as the button for the exercise sheet where the row isn't already a button, so the ? can go.
- Swap inside the exercise sheet, so a stalled-lift or bring-it-back question opens the sheet at the right section.
- A "Why?" sheet for numbers (what it means, today's inputs, sources) in place of the remaining standing paragraphs
  and the two kinds of ? button.

Already done: Today's repeated text, week strip, body map, readiness ring, compact Fuel line, Progress trend first,
the workout text cuts, the layout recut (Today · Week · Progress, Setup behind the gear; coach messages by kind;
open exercises stay open; back gesture closes the top layer; one exercise sheet behind each ?), and one shared
exercise list with search and a muscle filter.

## Loose ends

- **Check the layout recut on a phone with real data.** So far it has only been checked in desktop Chrome with demo data.
- **Strava's rate limit before other people use the app.** Strava's limits are per app across all users, and new
  apps get a low quota. Devices already share the last refresh and the Zone 2 minutes through `connectors/strava`,
  so one person's phone and laptop don't double up. What grows is users × the 30-minute poll. Before launch:
  Strava's app review (also needed for more than one athlete) with a quota increase, and their webhook subscription
  so the worker fetches only when an activity changes, instead of polling.
- **Sessions still merge as whole days.** Settings merge field by field (`_f` in `settings/main`, store.js), but a
  session edited on two devices while one is offline keeps only the later save. This is rare: you log a workout on
  one device.

## Deliberately not planned

Food or calorie logging, a rest timer, phone reminders (unreliable for web apps on iOS), per-set RIR (the
per-exercise effort tag covers it).
