import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";

// personalOS is a static app: `vite build` writes plain files to dist/, and
// Cloudflare Pages serves them. The service worker (generated below) caches every
// one of those files on first visit, so after installing, the app opens and works
// with no internet at all.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // We write our own service worker (src/sw.ts): besides caching the app it must
      // handle push messages, which the auto-generated one cannot.
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",
      // A new version downloads in the background and takes over on next open.
      registerType: "autoUpdate",
      includeAssets: ["favicon.svg", "icons/apple-touch-icon.png"],
      manifest: {
        name: "personalOS",
        short_name: "personalOS",
        description: "Your money and your training, in one private place.",
        start_url: "/",
        scope: "/",
        display: "standalone",
        orientation: "portrait",
        background_color: "#eef0f2",
        theme_color: "#15171b",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "/icons/icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
        // Long-press the home-screen icon for these.
        shortcuts: [
          {
            name: "Add expense",
            url: "/expenses?new=1",
            icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }],
          },
          {
            name: "Log workout",
            url: "/fitness?new=1",
            icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }],
          },
          {
            name: "New reminder",
            url: "/reminders?new=1",
            icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }],
          },
        ],
      },
      injectManifest: {
        // Everything listed here is cached on first visit, so the app opens offline.
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
      },
    }),
  ],
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "worker/test/**/*.test.ts", "evals/**/*.test.ts"],
  },
});
