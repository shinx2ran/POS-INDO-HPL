// The cashier PWA build (spec 1.1, 0.1). `vite build` makes the Firebase build (dist/);
// `vite build --mode palsu` makes the fake-backend build used by the Playwright smoke test (dist-palsu/).
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { execSync } from "node:child_process";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

/** The build stamp shown under the side menu: the first 7 characters of the commit (CI, else git, else "lokal") and the build day in WIB. */
function capVersi(): { sha: string; tanggal: string } {
  let sha = (process.env.GITHUB_SHA ?? "").slice(0, 7);
  if (!sha) {
    try { sha = execSync("git rev-parse --short=7 HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { sha = ""; }
  }
  const tanggal = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jakarta", dateStyle: "short", timeStyle: "short" }).format(new Date());
  return { sha: sha || "lokal", tanggal };
}

export default defineConfig(({ mode }) => ({
  define: { __VERSI__: JSON.stringify(capVersi()) },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // "prompt": a new version waits until the cashier taps "Muat ulang sekarang" (a till is never reloaded under a sale); see main.tsx
      registerType: "prompt",
      // The app shell only. No API answer is ever cached: the app needs a connection to save a nota
      // and shows "Tidak ada koneksi" without one (proposal: no offline selling is built).
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        // The single app bundle passed workbox's 2 MiB default with the back-office screens (A3, 15 Dec 2026).
        // A file over the limit is left out of the shell and fails the build, so the limit is raised; splitting
        // the back-office routes into their own chunks is the longer-term fix (docs/PLAN.md).
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/__/],
        runtimeCaching: [],
        // Frees a device stuck on a build from before "prompt" (10 Dec 2026): see public/sw-pulih.js
        importScripts: ["sw-pulih.js"],
      },
      manifest: {
        name: "POS Kasir",
        short_name: "Kasir",
        description: "Kasir toko (nota, kas harian, tempo)",
        lang: "id",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#ffffff",
        theme_color: "#1f7a45",
        icons: [
          { src: "ikon-192.png", sizes: "192x192", type: "image/png" },
          { src: "ikon-512.png", sizes: "512x512", type: "image/png" },
          { src: "ikon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
    }),
  ],
  build: { outDir: mode === "palsu" ? "dist-palsu" : mode === "emu" ? "dist-emu" : "dist", emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  server: { port: 5173 },
  preview: { port: 4173 },
}));
