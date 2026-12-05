# Handoff

Open items to pick up next time. Remove each one once it's done.

## To do: switch the Garmin script to a revocable key (from 2026-12-04)

The app now issues script keys that can be revoked (Setup → Connections → Connect a script). The Garmin sync
still runs on the old-style key, which is the app sign-in itself and can't be revoked. It keeps working until
it's replaced, so nothing is broken in the meantime.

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
