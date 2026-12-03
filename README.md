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
