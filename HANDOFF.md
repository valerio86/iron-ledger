# Handoff

The single source of truth for what's next: open to-dos, the backlog, and what's deliberately not planned.
Remove an item once it's done (git history keeps the record). Last updated 2026-12-04.

## Next up

Suggested order on 2026-12-04:

1. **Switch the Garmin script to a revocable key.** Steps below. Only the user can do these (Cloudflare dashboard, Terminal).
2. **Try the 2026-12-04 changes at a real workout, on the phone:** joint care, the slow version and gentler swap on a
   joint caution, "Stiff today?" tips, rest-day mobility, the shared exercise list with its muscle filter, and
   "What more gear would unlock". So far they've been checked in tests and desktop Chrome only.
3. **Error reporting that respects privacy** (see Loose ends). Many changes ship each day; a broken build should show
   up before a gym session.
4. **Post sessions to Strava** (see Features). It needs a worker change, so it pairs well with a worker redeploy.

### Switch the Garmin script to a revocable key

The app now issues script keys that can be revoked (Setup → Connections → Connect a script). The Garmin sync still
runs on the old-style key, which is the app sign-in itself and can't be revoked. It keeps working until it's
replaced, so nothing is broken in the meantime.

1. **Redeploy the worker.** Cloudflare dashboard → Workers → `iron-ledger-strava` → Edit code. Replace everything
   with `worker/strava-worker.js` from this repo, then Deploy. No new settings or secrets are needed.
   Until this is done, the key list in the app says "The worker needs updating first".
2. **Make a new key.** In the app: Setup (gear) → Connections → Connect a script → **New key for Garmin**.
   It's copied to the clipboard (if the browser won't copy, the key shows once with a Copy key button).
3. **Save it over the old key**, in Terminal on the Mac:

   ```sh
   pbpaste > ~/.iron-ledger-key && chmod 600 ~/.iron-ledger-key
   ```

   Then clear the clipboard (copy any other text).
4. **Check it:**

   ```sh
   python3 ~/Development/iron-ledger-sync/iron_ledger_push.py --check
   ```

   Expected: `Key works: it writes connectors/garmin.`
   If it says "Old-style key works", the file wasn't replaced: repeat step 3.
5. **Confirm the next sync.** After the next scheduled run (7:15, 10:00, 15:00 or 20:00), the key in the app
   should show "last used" today, and `tail ~/Development/iron-ledger-sync/sync.log` should have no errors.
   The old key's token only ever existed in that file, so once it's overwritten nothing else holds it.

If something goes wrong, the old key file can't be recovered from the app, but any new key works the same way:
revoke the broken one and make another.

## Features

- **Post sessions to Strava.** Send a finished lifting session out as a Weight Training activity, with the exercises
  in the description. It needs the `activity:write` scope (users reconnect once) and a new worker endpoint.
- **Theme switch (System / Light / Dark).** A light theme already exists and follows the phone's setting. styles.css
  also honours `data-theme="light|dark"` on `<html>`, but nothing sets it yet. To build: a three-way choice in Setup,
  kept per device in localStorage (not synced: a phone and a laptop can reasonably differ). Apply it in a small inline
  script in index.html before first paint, so the page doesn't flash, and update `<meta name="theme-color">` to match.
  Then check every screen and chart in both themes, especially light mode, which has had less use.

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
- **Privacy-friendly error reporting.** So a broken build shows up before a gym session (also on the README roadmap).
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
