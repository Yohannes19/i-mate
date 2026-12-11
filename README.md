# personalOS

A private, installable app for your money, your training and your days. It runs in the
browser, stores your data on your own device, and works with no internet once installed.
Your data stays on the device unless you turn on **Sync** (see "Sync" below). Three optional
features use a small server (see "Reminders and push notifications", "The Brain" and "Sync"):
reminders that must arrive while the app is closed (title and time only), the opt-in cloud AI,
and sync, which stores your records under your account so a lost phone or cleared browser data
doesn't lose them.

- **Expenses:** log spending in a few taps, set a monthly budget, see where it goes by
  category, and browse month by month. Delete is instant, with Undo.
- **Fitness:** a weekly plan of training days, workouts, sets, reps and weight. It shows
  what you did last time, has one-tap repeat and a rest timer, keeps history, and charts progress.
- **Reminders:** notifications that arrive even when the app is closed.
- **Journal:** one entry a day (mood 1-5 and optional notes).
- **Subscriptions:** what renews and when; weekly, monthly and yearly prices added up as a per-month and per-year total. Paused ones stop counting.
- **Medication:** tick off each dose through the day; a 7-day share of expected doses taken.
- **Brain:** ask questions across all modules; answered on the phone, or by Gemini if you opt in.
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
leave the device only if you turn on Sync (below).

- A cron runs every minute, finds due reminders, and sends an **empty** Web Push (VAPID).
  The push only wakes the phone; the service worker (`src/sw.ts`) then asks the Worker for the
  text (`POST /v1/inbox/claim`), so the wording never passes through Apple or Google.
- Repeats are computed on the wall clock in the reminder's own time zone (`src/core/zoned.ts`),
  so "every day at 09:00" stays 09:00 across daylight saving. The phone and the server use the same function.
- Changes made offline wait in an outbox (`src/core/outbox.ts`) and are sent when the phone is back online.
- **Accounts** ([Better Auth](https://www.better-auth.com), running inside the Worker, data in D1). The app works
  fully without one; an account is only needed for reminders that arrive while the app is closed and for the
  cloud AI. Email + password (at least 10 characters). Creating an account needs the **invite code** (Worker secret
  `PAIRING_CODE`, kept under its old name): only people you give it to can sign up. Set `SIGNUP_MODE = "open"` to
  drop that check. Signing in gives the device a bearer token (kept in the local database) and registers it as a
  *device* of the account; the app and the service worker send `Authorization: Bearer ...` plus `x-device-id`.
  Sessions last 90 days and renew when used. Sign-in attempts are rate limited in D1 (5 per minute per address).
  Tokens and the account email are never included in backups. **Not built yet:** email verification and
  "forgot password" (they need an email provider). To remove an account:
  `npx wrangler d1 execute personalos-db --remote --command "DELETE FROM user WHERE email = 'x@y.z'"` (devices,
  reminders and AI counts go with it).
- **iPhone:** push works only for the app installed to the Home Screen (iOS 16.4+). Android: Chrome/Edge.

**Admin page.** `/admin` in the app (not linked anywhere) shows the owner how many accounts exist, how many are
new or active this week, how many devices have notifications on, and AI calls per day and per person today.
It reads `GET /v1/admin/stats`, which answers 404 to everyone except the emails in the `ADMIN_EMAILS` secret
(comma separated; unset means nobody). Set it once, using the email of an account that already exists, because
anyone who could sign up with a listed email first would become the admin:
`npx wrangler secret put ADMIN_EMAILS --config worker/wrangler.toml`. It shows accounts and counts only; expenses,
workouts and journal text, even with Sync on. To stop new sign-ups, change the `PAIRING_CODE` secret.

## Sync

Optional, off by default (Settings > Sync, needs an account). It keeps every record (expenses, workouts, journal,
plan, subscriptions, medication, reminders, the budget) under your account in D1, so a new phone, or a phone whose
browser data was cleared, gets them back. **They are stored as plain JSON, not encrypted: whoever runs the server can
read them.** "Delete my cloud data" removes them (`DELETE /v1/sync`); the phone keeps its own copy.

- **No hooks in the modules.** `src/core/sync.ts` fingerprints every record (`syncMeta` table) and a scan compares
  each record with its last fingerprint: changed or new means "send it", missing means "send a deletion". That also
  covers Undo and restoring a backup file. A run is scan, pull (`GET /v1/sync/pull?since=N`), push
  (`POST /v1/sync/push`, up to 200 changes); the server gives each account a change counter (`seq`) to page by.
- **Conflicts: the later edit wins**, per record, by the time the change was noticed. Deletions are kept as
  markers, so an old offline edit can't bring a deleted record back.
- **Nothing from the server is trusted.** Each incoming record is checked with the same rules as a backup file
  (`src/core/records.ts`), and the key must match the record. This device's login and sync settings
  (`DEVICE_ONLY_SETTINGS`) never sync. Sync is tied to the account it was set up for; signing in as someone else on the
  same device stops it instead of sending one person's records to another.
- **Turning it on:** if the cloud is empty, this phone's data is sent. If it already has data you choose "Use the
  cloud's data" (replaces this phone; a copy is kept and can be put back) or "Combine both" (this phone wins ties).
- Limits per account: 50,000 records, 20 KB each. A record with a bad shape or an unknown kind is refused.

Deploy the server with `npm run deploy:worker`. First-time secrets: `node scripts/make-vapid.mjs`
(creates the push keys and the invite code; running it again makes NEW push keys, so every device must turn
notifications on again), `node scripts/make-auth-secret.mjs` (signs sessions; running it again signs everyone out)
and, for the cloud AI, `npx wrangler secret put GEMINI_API_KEY --config worker/wrangler.toml`. **Never paste a key
into `wrangler.toml` or any tracked file**: a test (`worker/test/no-secrets.test.ts`) fails if one is found.
Database changes: `npx wrangler d1 migrations apply personalos-db --remote --config worker/wrangler.toml`.
Server tests: `npx vitest run worker`. Modules reference each other's things with an
`EntityRef` and `registerLinkResolver` (`src/modules/links.ts`), so they never import each other.

## Modules

Home shows the Brain as a big circle and the other modules as a grid of icon + name tiles (no figures:
a module shows its own data once opened). Current modules: **Brain**, **Expenses**, **Fitness**,
**Reminders**, **Journal** (one entry a day: mood 1-5 + optional notes, 14-day mood chart, writing streak).
Habits, Tasks, Notes, Focus and Body were built and then removed; a database migration (v6) drops their
tables, and old backup files that contain them still restore (the extra data is ignored).

## The Brain

- Each module registers an `Insight` (`src/modules/insights.ts`): a few plain sentences about itself.
  The Brain never reads another module's tables for answers. `brain/correlate.ts` connects modules
  (is mood different on days you work out?).
- *Default (no AI model):* keyword rules on the phone. Nothing leaves the device.
- *Optional cloud mode (tools):* the "Ask Gemini" switch lets Gemini answer by **asking this phone to look things up**.
  The phone sends your question, today's date and a list of tools; Gemini replies either with an answer or "run
  `get_spending(month: 2026-12)`"; the phone runs that tool on its own database and sends back only the result; this
  repeats (at most 4 rounds) until Gemini answers. Only what a question needs ever leaves the phone, and every answer
  lists exactly what was looked up. Tools (`src/modules/*/tools.ts`, registered like insights) are **read-only**,
  validate every argument (the model's output is never trusted), and never return notes or journal text. The loop is
  `brain/agent.ts`; it takes the model as a plain function, so it also runs in tests and evals.
- Server (`worker/src/ai.ts` + `gemini.ts`, Google Gemini over its REST API, one model turn per `POST /v1/ai/chat`): the key
  is a Worker secret, the request is validated (shape, sizes, tool list), each model call counts against a per-user daily
  limit (`AI_DAILY_LIMIT`, default 100; a question takes 1 to 4 calls), failures refund the call, logs hold only token
  counts and Google's own error text. Turn it on with
  `npx wrangler secret put GEMINI_API_KEY --config worker/wrangler.toml`; change the model with `AI_MODEL` (default
  `gemini-flash-lite-latest`; check in Google AI Studio which models your key can use for free).
- **Evals** (`evals/`): 23 questions about a fixed fake person, graded by plain checks (the exact total, the right exercise,
  admits what it can't know, doesn't obey an instruction hidden in a reminder title). `npm run eval` runs the deterministic
  part (no key): it proves the graders accept good and reject bad answers, that the tools expose the facts each question
  needs, that the agent loop works with a scripted model, and that the phone-rules score never drops below
  `evals/baseline.json`. `npm run eval:gemini` runs the same questions through the real Gemini (it asks for your key with
  hidden input and never stores it) and prints a side-by-side comparison with the phone rules.
- After pulling: `npx wrangler d1 migrations apply personalos-db --remote --config worker/wrangler.toml`.

## Workout plan (Fitness)

A weekly plan of training days, each a list of exercises with sets x reps. The first time Fitness opens it is
filled with a 4-day upper/lower starter plan; every day can be edited (one exercise per line: `Bench press 4x8`),
added, deleted (Undo) or the whole plan reset. Starting a day creates a workout linked to it; the week
(Monday to Sunday) shows how many plan days have a workout. Inside a workout, the plan is a checklist: tap an
exercise to fill the form, and sets logged tick it off. The plan is stored in the `planDays` table (db v7) and is
part of backups. The Brain knows this week's progress.
