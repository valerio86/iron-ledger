# Handoff

The single source of truth for what's next: open to-dos, the backlog, and what's deliberately not planned.
Remove an item once it's done (git history keeps the record). Last updated 2026-12-05.

## Next up

Suggested order on 2026-12-05:

1. **Turn on error reports** (built 2026-12-05). Steps below. Only the user can do these (Cloudflare dashboard).
2. **Try the 2026-12-04 changes at a real workout, on the phone:** joint care, the slow version and gentler swap on a
   joint caution, "Stiff today?" tips, rest-day mobility, the shared exercise list with its muscle filter, and
   "What more gear would unlock", and the 2026-12-05 theme switch (Setup → The app → Theme). So far they've been
   checked in tests and desktop Chrome only.
3. **Post sessions to Strava** (see Features). Parked by the user on 2026-12-05 ("keep this for later").

### Turn on error reports

The app now sends crash reports to the worker (src/report.js → POST /errors), and every push runs the tests on GitHub
(.github/workflows/tests.yml; GitHub emails you when a run fails). Until step 1, the old worker refuses reports
(quietly: the app doesn't notice). Between steps 1 and 3 they're kept, but nobody can read them yet.

1. **Redeploy the worker.** Cloudflare dashboard → Workers → `iron-ledger-strava` → Edit code. Replace everything
   with `worker/strava-worker.js` from this repo, then Deploy.
2. **Find your account ID.** Firebase console → project `iron-ledger-3bb13` → Authentication → Users: copy the
   User UID on your row.
3. **Set it on the worker.** Cloudflare → `iron-ledger-strava` → Settings → Variables and Secrets → Add: type Text,
   name `ADMIN_UID`, value the UID. Deploy.
4. **Check it.** Reopen the app (signed in): Setup → The app should list **Error reports · None in the last 30 days**.
   Other accounts never see that row.
5. **Check the first GitHub run** after the next push: the repo's Actions tab, workflow "tests", should be green.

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

- **Garmin script key: confirm the first scheduled sync.** Switched to a revocable key on 2026-12-05 (worker
  redeployed, new key saved, `--check` passed at 09:40). After the 10:00 run, the key in Setup → Connections should
  show "last used" today and `tail ~/Development/iron-ledger-sync/sync.log` should have no "old-style key" note.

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
