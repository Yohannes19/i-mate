import { defineConfig } from "@playwright/test";

// Browser tests run against the PRODUCTION build served by `vite preview`: the
// service worker only exists there, and it is the thing worth testing.
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  retries: 0,
  // On GitHub, also report each failure as an annotation (readable on the run page without opening the logs).
  reporter: process.env.CI ? [["list"], ["github"]] : [["list"]],
  // Set BASE_URL (e.g. the deployed address) to run the same tests against a live
  // site instead of a local build.
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: "npm run build && npx vite preview --port 4173 --strictPort",
        url: "http://localhost:4173",
        // Never reuse a running server: it could be serving an old build, and tests would\n        // then pass or fail against code that is no longer there.\n        reuseExistingServer: false,
        timeout: 120_000,
      },
  use: {
    baseURL: process.env.BASE_URL ?? "http://localhost:4173",
    channel: "msedge", // the Edge already installed on this machine
    viewport: { width: 390, height: 844 }, // a phone: this is a phone-first app
    screenshot: "only-on-failure",
  },
});
