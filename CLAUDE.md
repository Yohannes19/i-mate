# personalOS

Private, installable PWA for expenses, fitness, reminders, journal and an AI "Brain",
hosted on Cloudflare Pages. Local-first: data lives in IndexedDB on the device. A small
Cloudflare Worker + D1 (`worker/`) exists only for accounts, push reminders (title and time
only) and the opt-in cloud AI; expenses, workouts and journal text never go to it.
Separate from the owner's DineOps project.

## Stack
- Vite 8, React 19, TypeScript 7 (`erasableSyntaxOnly`: no enums or parameter
  properties), Tailwind 4, React Router, Dexie (IndexedDB), vite-plugin-pwa.
- Tests: Vitest (`npm test`, includes fake-indexeddb for DB code), Playwright
  against the production build (`npx playwright test`).
- Lint: `npm run lint` (oxlint). Build: `npm run build`. Deploy: `npm run deploy`.

## Layout
- `src/core/`: pure, tested logic and storage. `money.ts` (whole cents), `dates.ts`
  (local calendar, never UTC), `weight.ts` (whole grams), `db.ts` (Dexie schema),
  `backup.ts` (strict export/import), `device.ts` (online, install prompt).
- `src/modules/<name>/`: one folder per feature, exporting an `AppModule`
  (`modules/types.ts`) and listed in `modules/index.ts`. The shell builds the tab bar,
  routes and home cards from that list.
- `src/app/`: the shell, Home and Settings screens.
- `e2e/`: offline, installability, axe (WCAG 2.2 AA, light and dark), 320px reflow.

## Modules (what exists)
Current modules: brain, expenses, subscriptions, fitness, medication, reminders, journal (details in the notes
further down). The first two bullets below are the originals:
- `expenses`: quick add (amount, plate-coloured category, note, date), month view with
  total, optional monthly budget, per-category breakdown and a receipt-style list; edit,
  delete with Undo. Logic in `repo.ts` (validated writes) and `stats.ts` (pure).
- `fitness`: workouts, sets (exercise, kg, reps), "last time" suggestions, repeat-last-set,
  rest timer, history, progress chart of estimated 1RM (shown to 0.1 kg: it is an estimate).
  Routes: `/fitness` and `/fitness/workout/:id` (registered via `AppModule.routes`).

## Conventions
- Money is integer cents and weights are integer grams. Floats appear only when
  text is displayed. Ambiguous amounts ("1,234", "3.505") are rejected, never guessed.
- Dates are local-calendar "YYYY-MM-DD" strings. Never `toISOString()` for a day.
- Schema changes are a NEW `db.version(n)`; never edit an old version.
- Every restore goes through `parseBackup` (strict) and replaces all-or-nothing.
- Fonts are bundled (`@fontsource`), never fetched from a CDN: offline must look right.
- Mobile first: touch targets >= 48px, tab bar in thumb reach, safe-area insets,
  dark mode required, no zoom lock. Contrast of every pair is measured.
- Category colours are plate colours; each category also has a word (never colour alone).
- Tests with every change; a passing test must be shown to fail first (the same-day
  progress-ordering bug was caught by writing the failing unit test before the fix).
- Messages (`app/Toast.tsx`): with an action (Undo) they stay until dismissed; plain
  confirmations fade after ~4s. They sit ABOVE the Add button, never over it.
- Deleting is instant with Undo, not "Are you sure?". Restore the exact record.
- Playwright never reuses a running server (`reuseExistingServer: false`): a stale
  `vite preview` once served an old build and every test failed against code that was gone.
- Same-day events must tie-break on creation time, not just date (two workouts a day).
- Never commit real personal data. Never ask for or print Cloudflare tokens: the owner
  runs `npx wrangler login` themselves.
- When patching files with scripts, assert each replacement matched.

- Admin: `worker/src/admin.ts` + `GET /v1/admin/stats` + the hidden `/admin` page (`src/app/Admin.tsx`). The server
  decides who may see it (`ADMIN_EMAILS` secret; non-admins get a plain 404). Read-only, accounts and counts only,
  never anything a person wrote. Do not add per-user content views.
- Crowding: a screen lists its main thing first. Fitness opens only the "Next up" plan day (others are one row,
  open on tap); the workout page keeps stats + rest timer to one row. Check new screens at 390px and 320px.
- CI: `.github/workflows/ci.yml` runs lint, `tsc -b`, `npm test`, then Playwright. Not yet run on GitHub (no remote
  configured when it was written), so expect to fix small things the first time.

## Known simplifications
- No sync: each device has its own data; the manual backup is the only recovery from a lost phone.
- Currency is EUR only (`core/money.ts`).

## Reminders, push and the Worker
- `worker/` is a separate Cloudflare Worker + D1 (not part of the Vite build); deploy with `npm run deploy:worker`. Only reminder title+time are sent to it. Never send expenses/workouts.
- Push is payload-less; the service worker fetches text via `/v1/inbox/claim`. Every push MUST call `showNotification` (generic fallback text), or the browser penalises the site.
- Request notification permission first thing in the tap handler (iOS rejects it after an `await`).
- Times: wall clock + IANA zone via `src/core/zoned.ts`, never add 24h. Notification ids are `${reminderId}@${dueAt}` (INSERT OR IGNORE) so a reminder fires once.
- Device token / `deviceId` are device-only settings: excluded from backups and kept across restore.
- Home is a launcher built from `modules/index.ts`; the tab bar shows only the first 3 modules. A module supplies `Summary` and optional `quickAdd`.
- Browser tests mock the server with `e2e/fakeServer.ts`; never hit the real Worker from tests. Grant real notification permission for service-worker tests.
- Sync (optional, Settings > Sync): `src/core/sync.ts` + `src/core/records.ts` + `worker/src/sync.ts`. Records are stored UNENCRYPTED per account in D1 (`sync_records`, migration 0004), so any claim that data "never leaves the device" must say "unless Sync is on". Changes are found by fingerprinting (`syncMeta`, db v9), not hooks. Every record from the server is validated with `RECORD_CHECKS` (the same rules as `parseBackup`). A new module/table must be added to `SYNC_TABLES`/`KEY_FIELD` (records.ts and worker/src/sync.ts) to sync. Sync settings are in `DEVICE_ONLY_SETTINGS`.
- Modules now: Brain, Expenses, Subscriptions, Fitness, Medication, Reminders, Journal. Subscriptions store one `anchorDate` and WORK OUT the next renewal each time (nothing is rewritten when a charge passes). Medication logs doses per day (`id = medicationId|date`); the Brain tools never return the dose strength. db v8 added both. The Worker accepts at most 12 tools per request: there are 11 now, so one slot is left. db v6 DROPS the tables of removed modules (never edit old `db.version` blocks; add a new one). A journal entry's key is its date.
- A module the Brain should know about calls `registerInsight` (plain-sentence facts, no free text). Cloud AI is opt-in, shows exactly what is sent, and the Worker holds the key. Worker migration 0002 = `ai_usage` (daily AI quota).
- Home = Brain circle (`hero` art on the module) + grid of tiles (`grid-cols-2`, never one column) with only icon + name. Layout is tested at 320/390/768/1280 px.
- Cloud AI is Google Gemini (REST, key in the `x-goog-api-key` header; secret `GEMINI_API_KEY`, var `AI_MODEL`). The `AiClient` interface in `worker/src/ai.ts` is the seam: swapping provider means one new client and its tests.
- Fitness plan: `planDays` table (db v7), starter plan seeded once (`fitnessPlanSeeded` setting, which is part of backups). Workouts started from a day carry `planDayId`. Week = Monday to Sunday.
- Home is one centred column: greeting, Brain circle, tile grid.
- Accounts = Better Auth in the Worker (`worker/src/auth.ts`), bearer plugin, D1. Every device-specific route needs the bearer token AND `x-device-id` (a device must belong to the user). Sign-up needs the invite code (`PAIRING_CODE` secret). The AI allowance is per USER. Sessions are in D1 tables `user/session/account/verification/rateLimit` (migration 0003, generated by `getMigrations`, never hand-edited). Client: `core/api.ts` (session in settings: apiToken, deviceId, accountEmail; all device-only, excluded from backups), `core/account.ts`, `app/Account.tsx`.
- NEVER put keys or tokens in tracked files (`wrangler.toml`, `.env`): use `wrangler secret put`. `worker/test/no-secrets.test.ts` enforces it.
- Worker type-check: `tsconfig.worker.json` (part of `tsc -b`). Worker tests run real Better Auth on node:sqlite.
- Brain cloud mode = tool calling (`brain/agent.ts`, `modules/tools.ts`, per-module `tools.ts`). Tools are READ-ONLY, validate arguments, return money as cents + formatted text, never return free text the person wrote. The phone runs the loop; the Worker (`POST /v1/ai/chat`) makes one model call per request. The old summary endpoint (`/v1/ai/ask`) is gone.
- Add a tool = `registerTool` in the module's `tools.ts` (+ `import "./tools"` in its index, and in `brain/allTools.ts`), then add an eval case with `evidence` so a test proves the tool exposes what the question needs. Changing a tool, the system prompt or the model: run `npm run eval` (and `npm run eval:gemini` if you can).
- Evals live in `evals/` and are part of `npm test`. Keep a case's `good`/`bad` answers: they test the grader. `UPDATE_BASELINE=1 npx vitest run evals` re-records the phone-rules baseline (only ever upwards).

