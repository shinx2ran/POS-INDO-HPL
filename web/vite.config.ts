// The cashier PWA build (spec 1.1, 0.1). `vite build` makes the Firebase build (dist/);
// `vite build --mode palsu` makes the fake-backend build used by the Playwright smoke test (dist-palsu/).
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      // The app shell only. No API answer is ever cached: the app needs a connection to save a nota
      // and shows "Tidak ada koneksi" without one (proposal: no offline selling is built).
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/__/],
        runtimeCaching: [],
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
