# The Bank — poker night tracker

A static web app for a running poker bankroll. No build step. Live at https://poker-app-theta-ochre.vercel.app/.

Changes to this repo follow the workflow in [CLAUDE.md](CLAUDE.md): describe the change, get the owner's go-ahead, then push small and medium changes to `main` (Vercel deploys it) and big ones to a branch for a preview first.

## Files
- `index.html`, `styles.css`, `app.js`: the UI and its views, routed by the URL hash:
  - `#table` standings and chip stacks; `#tonight` next game (who's coming, talking points, head to head)
  - `#nights`, `#night-<id>` every night and its recap; `#players`, `#player-<id>` each player's page
  - `#boards` leaderboards; `#enter`, `#enter-<id>` results entry; `#admin` organiser tools
- `stats.js`: every calculation, as pure functions (works in Node: `node -e "const S=require('./stats.js');console.log(S.compute(require('./seed.json')).bank)"`)
- `store.js`: storage adapters (Claude artifact database, the Vercel API, or the browser's localStorage)
- `api/data.js`: the Vercel serverless function that reads and saves the data in Upstash Redis
- `manifest.webmanifest`, `sw.js`, `icons/`, `favicon.svg`: installing as an app (home-screen icon, opens full screen, works offline with the last results it loaded). `icons/chip.svg` is the chip used in the header.
- `seed.json`: the history imported from the "Poker Stats Reboot" Google Sheet, with game-night dates worked out from the sheet's edit history.

## The model
The data is one JSON document: `{ settings, players, nights }`.

Each night, each player has: money brought forward from their bank (`from`), new cash (`cash`), cash taken out (`out`) and final `chips`.
- result = chips ÷ chips-per-£ − (from + cash)
- bank balance = all cash in − all cash out + all results
- a night must balance (chips counted = money on the table); a shortfall can be saved as `unclaimed`, held in the kitty

Fields:
- **night**: `id`, `date` (YYYY-MM-DD), `entries[]` as above, and optionally `undated` (date unknown), `note` (shown on the night's page) and `unclaimed` (£ not counted back)
- **player**: `id`, `name`, and optionally `colour` (a preset key such as `oxblood` or `navy`, chosen in Admin; without it a player gets an automatic colour in the order they joined)
- **settings**: `chipsPerPound` (100), `currency`, `nextGame` (a date that overrides the usual one, or `null`) and `skipped` (dates called off)

The next game is the third Wednesday of the month, unless `nextGame` moves it or the date is in `skipped`. Both are set from the Next game page once the PIN is entered.

## Organiser tools
Tap **Organiser login** at the bottom and enter the PIN. That shows:
- **Enter** in the menu: the results form for a new night, or **Edit this night** on any night's page
- **Admin** at the bottom: rename and add players, pick each player's chip colour, chips per £1, and restore from a backup file
- Skip, move or bring back the next game on the Next game page

Without the PIN the app is read-only. "Who's coming" on the Next game page is remembered on each device, not shared.

## Sharing
- **Copy as image**: the button at the top right of each section copies it as a picture, with a header and the date, to paste into a chat. Where a browser won't put images on the clipboard it opens the share sheet, or downloads the picture. It loads [html-to-image](https://github.com/bubkoo/html-to-image) from jsDelivr the first time, so it needs a connection. That is the app's only outside dependency besides the Archivo web font.
- **Copy recap** / **Copy preview**: the same as text, on a night's page and the Next game page.

## Corrections made on import
- 24 Jan 2024: Baker's result fixed from −£5.90 to +£4.10 (the sheet had his starting value as £20).
- 17 Apr 2024: £9.60 of chips were never counted. They were first held as unclaimed, then given to Olly P as if won on the night (his chips 3,045 → 4,005), which makes him top of that night.
- The 11 rows entered before 26 May 2023 are split into two undated nights. Steve F's and Ben's −£10 rows could be either way round.

## Hosting on Vercel
1. Import this repo in Vercel. Preset "Other", root `./`, no build settings.
2. Add an environment variable `ADMIN_PIN`: the PIN that unlocks editing.
3. In the project's Storage tab, add **Upstash for Redis** (free tier) from the Marketplace and connect it to the project. It sets `KV_REST_API_URL` and `KV_REST_API_TOKEN` (the `UPSTASH_REDIS_REST_*` names work too).
4. Redeploy so the function picks up the new variables.
5. Open the site, tap **Organiser login** at the bottom, enter the PIN, then **Load the sheet history**.

`api/data.js` stores the whole bank as one JSON value in Redis. Anyone can read it; saving needs the PIN. Each save keeps the previous version in a list of the last 30 (`poker:history`), so a bad edit can be undone from the Upstash console.

Branch previews use whatever variables are set for the Preview environment. If they share the production Upstash database, a preview reads and writes the live data.

## Running it locally
Serve the folder with any static server (for example `npx serve .`) and open it. With no `/api/data` to talk to, it falls back to the browser's localStorage, starting from `seed.json`, so nothing you do touches the live data.

## Offline and updates
`sw.js` loads pages from the network first and falls back to its cache. If you change the list of files it caches (`SHELL`), bump the `CACHE` name (e.g. `bank-v2` → `bank-v3`) so installed copies drop the old cache. An installed app picks up a new version the next time it is fully closed and reopened.

## Other hosts
`store.js` picks its back end at load: Claude artifact, then `/api/data`, then the browser's localStorage. To use something else, add an adapter with the same methods (`subscribe`, `saveNight`, `deleteNight`, `savePlayer`, `saveSettings`, `replaceAll`). "Download backup (JSON)" and "Restore from a backup" move the data between them.
