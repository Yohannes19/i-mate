# personalOS

A private, installable app for your money and your training. It runs in the
browser, stores everything on your own device, and works with no internet once
installed. Nothing is sent to a server.

- **Expenses:** log spending in a few taps, set a monthly budget, see where it goes by
  category, and browse month by month. Delete is instant, with Undo.
- **Fitness:** log workouts, sets, reps and weight. It shows what you did last time,
  has one-tap repeat and a rest timer, keeps history, and charts your progress.
- **Installable (PWA):** home-screen icon, offline, dark mode.

## Develop

```
npm install
npm run dev          # http://localhost:5173 (the service worker is off in dev)
npm test             # unit tests (money, dates, weights, backup)
npx playwright test  # browser tests against the production build
npm run lint
```

`npm run icons` redraws the app icons from `scripts/make-icons.mjs`.

## Deploy (Cloudflare Pages)

Live at **https://personalos-2v9.pages.dev**.

```
npx wrangler login                 # once; opens your browser. Never paste tokens into a chat.
npm run deploy -- --branch main    # builds, then uploads dist/ as the production version
```

To run the browser tests against the live site instead of a local build:
`BASE_URL=https://personalos-2v9.pages.dev npx playwright test`

Notes:
- This wrangler version says Pages is "now part of Cloudflare Workers" and delegates there by
  default. The project was created once with `npx wrangler pages project create personalos
  --production-branch main --force`; after that, commands run directly against Pages.
  Do not pass `--force` again.
- Cloudflare's newer route is Workers with static assets (`[assets]` in wrangler.toml and
  `not_found_handling = "single-page-application"`). Moving there later is a small change.

Then open the address on your phone and use **Add to Home Screen** (iPhone: Share, then Add to
Home Screen; Android: the Install prompt, or the browser menu). Installing needs HTTPS, which is
why it can't be installed from `localhost` or from the laptop's address.

## Where the data lives

In the browser's IndexedDB **on each device separately**. Your phone and laptop do
not share data (sync is a later feature). **Settings, Save a backup** exports
everything to a file: it is the only recovery from a lost phone or cleared
browser data. Never commit real data to this repository.

## Add a feature (module)

1. Make a folder in `src/modules/` and export an `AppModule` (see `modules/types.ts`).
2. Add it to the list in `src/modules/index.ts`.
3. If it stores data, add tables in a NEW schema version in `src/core/db.ts`.

The tab bar, routes and home screen pick it up from that list.

## Known notes

- `npm audit` reports moderate findings in `glob`/`minimatch` inside the PWA
  plugin's build tooling. They only run at build time on your machine and never
  ship to the app; the suggested `--force` fix would downgrade the plugin.

## Reminders and push notifications

Reminders live on the phone (IndexedDB). So a notification can arrive while the app is
closed, each reminder's **title and time only** are also kept on a small server: a Cloudflare
Worker (`worker/`, name `personalos-api`) with a D1 (SQLite) database. Expenses and workouts
never leave the device.

- A cron runs every minute, finds due reminders, and sends an **empty** Web Push (VAPID).
  The push only wakes the phone; the service worker (`src/sw.ts`) then asks the Worker for the
  text (`POST /v1/inbox/claim`), so the wording never passes through Apple or Google.
- Repeats are computed on the wall clock in the reminder's own time zone (`src/core/zoned.ts`),
  so "every day at 09:00" stays 09:00 across daylight saving. The phone and the server use the same function.
- Changes made offline wait in an outbox (`src/core/outbox.ts`) and are sent when the phone is back online.
- **Pairing:** the server has one secret pairing code (Worker secret `PAIRING_CODE`). Entering it
  once on a device gives that device its own random token; only a hash of the token is stored.
  Tokens and the pairing code are never included in backups.
- **iPhone:** push works only for the app installed to the Home Screen (iOS 16.4+). Android: Chrome/Edge.

Deploy the server with `npm run deploy:worker`. First-time secrets: `node scripts/make-vapid.mjs`
(this also creates NEW push keys, so every device must turn notifications on again).
Server tests: `npx vitest run worker`. Modules reference each other's things with an
`EntityRef` and `registerLinkResolver` (`src/modules/links.ts`), so they never import each other.

## Habits, Journal and Tasks

All three are local-only (IndexedDB, in backups), like Expenses and Fitness.

- **Habits:** tick today or any of the last 7 days. A streak stays alive until today is over, so
  it doesn't drop to zero at breakfast. Future days can't be ticked. "Remind me every day" creates
  a repeating Reminder linked back to the habit.
- **Journal:** one entry per day (mood 1-5 plus optional notes), a 14-day mood chart and a writing streak.
- **Tasks:** quick capture, due dates, high priority, Overdue/Today/Upcoming/Someday, Done with
  "Clear finished tasks" (undoable). "Remind me about this" creates a linked Reminder.

## Notes, Focus, Body and the Brain

- **Notes:** title + text, pin, search. **Focus:** a timer (15/25/50 or custom); starting one sets a
  Reminder for the moment it ends, so the phone buzzes even when locked. The session survives a
  reload. **Body:** one weight per day with a 30-day trend.
- **Home** shows only the module tiles. The tab bar holds the three modules marked `tab: true`.
- **The Brain** answers across all modules. Each module registers an `Insight` (`src/modules/insights.ts`),
  a few plain sentences about itself; the Brain never touches another module's tables for answers.
  `brain/correlate.ts` is the part that connects modules (mood on days you work out, tick a habit or focus).
  - *Default (no AI model):* keyword rules on the phone. Nothing leaves the device. It is the baseline
    that Claude's answers can be compared with.
  - *Optional cloud mode:* the "Ask Claude" switch sends the question plus the visible summary
    ("What the Brain can see") to the Worker, which asks Claude. Notes are only counted; journal text
    and note text are never in the summary. Off by default.
  - Server side (`worker/src/ai.ts`): the key is a Worker secret (never on the phone), a per-device
    daily limit (`AI_DAILY_LIMIT`, default 30) caps cost, failures refund the question, and logs hold only
    token counts. Turn it on with
    `npx wrangler secret put ANTHROPIC_API_KEY --config worker/wrangler.toml`; change the model with `AI_MODEL`.
  - After pulling: apply new database migrations with
    `npx wrangler d1 migrations apply personalos-db --remote --config worker/wrangler.toml`.
