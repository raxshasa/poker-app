# The Bank — poker night tracker

A static web app for a running poker bankroll. No build step.

## Files
- `index.html`, `styles.css`, `app.js`: the UI and its views (standings, next game, nights, players, leaderboards, results entry)
- `stats.js`: every calculation, as pure functions (works in Node: `node -e "const S=require('./stats.js');console.log(S.compute(require('./seed.json')).bank)"`)
- `store.js`: storage adapters (Claude artifact database, the Vercel API, or the browser's localStorage)
- `api/data.js`: the Vercel serverless function that reads and saves the data in Upstash Redis
- `manifest.webmanifest`, `sw.js`, `icons/`, `favicon.svg`: installing as an app (home-screen icon, opens full screen, works offline with the last results it loaded)
- `seed.json`: the history imported from the "Poker Stats Reboot" Google Sheet, with game-night dates worked out from the sheet's edit history.

## The model
Each night, each player has: money brought forward from their bank (`from`), new cash (`cash`), cash taken out (`out`) and final `chips`.
- result = chips ÷ chips-per-£ − (from + cash)
- bank balance = all cash in − all cash out + all results
- a night must balance (chips counted = money on the table); a shortfall can be saved as "unclaimed", held in the kitty

## Corrections made on import
- 24 Jan 2024: Baker's result fixed from −£5.90 to +£4.10 (the sheet had his starting value as £20).
- 17 Apr 2024: £9.60 of chips were never counted; recorded as unclaimed rather than taken from anyone.
- The 11 rows entered before 26 May 2023 are split into two undated nights. Steve F's and Ben's −£10 rows could be either way round.

## Hosting on Vercel
1. Import this repo in Vercel. Preset "Other", root `./`, no build settings.
2. Add an environment variable `ADMIN_PIN`: the PIN that unlocks editing.
3. In the project's Storage tab, add **Upstash for Redis** (free tier) from the Marketplace and connect it to the project. It sets `KV_REST_API_URL` and `KV_REST_API_TOKEN` (the `UPSTASH_REDIS_REST_*` names work too).
4. Redeploy so the function picks up the new variables.
5. Open the site, tap **Organiser login** at the bottom, enter the PIN, then **Load the sheet history**.

`api/data.js` stores the whole bank as one JSON value in Redis. Anyone can read it; saving needs the PIN. Each save keeps the previous version in a list of the last 30 (`poker:history`), so a bad edit can be undone from the Upstash console.

## Other hosts
`store.js` picks its back end at load: Claude artifact, then `/api/data`, then the browser's localStorage. To use something else, add an adapter with the same methods (`subscribe`, `saveNight`, `deleteNight`, `savePlayer`, `saveSettings`, `replaceAll`). "Download backup (JSON)" and "Restore from a backup" move the data between them.
