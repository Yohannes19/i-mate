# personalOS

Private, installable PWA for personal expenses and fitness tracking, hosted on
Cloudflare Pages. Local-first: data lives in IndexedDB on the device, no server.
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
- Tests with every change; a passing test must be shown to fail first.
- Never commit real personal data. Never ask for or print Cloudflare tokens: the owner
  runs `npx wrangler login` themselves.
- When patching files with scripts, assert each replacement matched.

## Known simplifications
- No sync: each device has its own data (planned: Cloudflare D1 behind Cloudflare Access).
- Currency is EUR only (`core/money.ts`).
