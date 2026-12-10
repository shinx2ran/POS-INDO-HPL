# web/ – the cashier PWA

React 19.3, Vite 8.4, Tailwind 4.3, vite-plugin-pwa 2.0, React Router 8.5 (spec 1.1). Indonesian UI.

## Run

| Command (repo root) | What |
| --- | --- |
| `npm run web:dev` | Vite dev server. Without `.env.local` it talks to Firebase project `demo-pos`. |
| `npm run web:dev -- --mode palsu` | Dev server on the in-memory fake backend (`src/data/palsu.ts`, invented data). |
| `npm run web:build` | Production build to `web/dist/` (Firebase adapter). |
| `npm run test:web` | Vitest project `web` (jsdom): data layer, fake adapter, screens. |
| `npm run uji:web` | Builds `--mode palsu` to `web/dist-palsu/` and runs the Playwright smoke test `e2e/asap.mjs`. |
| `npm run test:emu` | Includes `tests/emu/web.test.ts`: builds `--mode emu` (`.env.emu`, the emulators) to `web/dist-emu/` and drives it in Chromium against SQL Connect + Auth on local PostgreSQL (sign in, open the drawer, sell, Riwayat, reprint, close); and `tests/emu/web-adapter.test.ts`: every read and the actions of `src/data/firebase.ts`. |

Fake users (password `sandi123`): `kasir@contoh.test` (PIN 333333), `senior@contoh.test` (111111),
`pemilik@contoh.test` (222222). Stores: "CV Contoh Jaya" (PKP, selling from 1 Dec 2026) and "Toko Contoh
Dua" (non-PKP, from 1 Feb 2027).

Environment (`.env.local`): `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_PROJECT_ID`, `VITE_RUTE` (B, A, A_DML or C;
spec 7.5, default B), `VITE_EMULATOR=1` (auth 9099, SQL Connect 9399, functions 5001), `VITE_CETAK_OTOMATIS=0`
(do not open the print dialog by itself).

## Layout

- `src/data/` – the only layer that talks to the backend (`adapter.ts` interface; `firebase.ts`, `palsu.ts`),
  `kirim.ts` (6.3 device rules: zod check, one key per action, resend after 1/2/4 s, "Periksa nota ini",
  "Masuk ulang"), `katalog.ts` (8.5 device copy in IndexedDB), `keranjang.ts` (cart, approvals, the
  simpan_nota payload), `cetak.ts` (printed nota and kwitansi; a read is mapped by kontrak's `notaDariBaris`),
  `muatan.ts` (payload schemas).
- `src/hal/` – screens: Masuk, Kasir, Cetak, Riwayat, KasHarian, Tempo, Ditahan, Persetujuan, AntrianCetak,
  DaftarGalat; `Hitung` is the count-link phone page, the one route without a sign-in (spec 7.6): on the fake backend
  (`npm run web:dev -- --mode palsu`) open `/hitung#k=ContohKodeTautanHitungUntukDemoSaja01234567`.
  `Opname` and `OpnameDetail` (menu "Stok opname", owner only, spec 4.9) are the stock-count screens: start a count, make and
  withdraw count links, the status of each area, the review, approve or cancel. A link made there on the fake backend opens
  on `/hitung` in the same app (`palsu-opname.ts`); there is no QR code (no QR library in the project): the link is shown
  with a copy button and a WhatsApp link.
- Quick Kasir: `komponen/Kerangka.tsx` mounts the one `Kasir` (not a route): on `/kasir` it is the page, elsewhere (not the print view) a slide-over panel opened by the floating "Kasir" button or **F7**. One instance, so the cart is the same in both and survives closing; hidden, its keys (F4, F9, Esc) are off.
- `src/komponen/` – the frame, item search (packages/cari), approval dialog, printed paper, shared pieces; `niat.ts` is
  one request key per user intent (kept until ok, frozen with its payload after an unknown outcome), used by the count screens.

`firebase.ts` calls the connector operations by name (`queryRef` / `mutationRef`, reads always from the server).
The generated SDK in `web/sdk/kasir` (git-ignored, written by the emulator) is not imported.

The service worker caches the app shell only. There is no offline selling: without a connection the app
shows "Tidak ada koneksi" and the Simpan button is disabled.
