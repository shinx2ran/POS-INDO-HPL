// Entry: picks the data adapter (VITE_ADAPTER=palsu for the fake used by demos and the smoke test,
// else Firebase), registers the service worker (app shell only: no offline selling), mounts the app.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { registerSW } from "virtual:pwa-register";
import { Akar } from "./App.tsx";
import type { Adapter } from "./data/adapter.ts";
import { AdapterFirebase, konfigDariEnv } from "./data/firebase.ts";
import { AdapterPalsu } from "./data/palsu.ts";
import { aturPembaru, aturPenahan, jagaPembaruan, tandaiVersiBaru, versiMengambilAlih } from "./data/versi.ts";
import { adaNiatTerbuka } from "./komponen/niat.ts";
// [rev 3.13] The brand font of the printed nota (OFL), bundled with the app and precached by the service worker
import "@fontsource/racing-sans-one/latin-400.css";
import "./gaya/app.css";

const env = import.meta.env as unknown as Record<string, string | undefined>;
const adapter: Adapter = env.VITE_ADAPTER === "palsu" ? new AdapterPalsu({ simpanSesi: true, contohAudit: true }) : new AdapterFirebase(konfigDariEnv(env));
if (env.VITE_ADAPTER === "palsu") (window as unknown as { __palsu?: Adapter }).__palsu = adapter;

// A new version is installed in the background and waits ("prompt"): the shell shows a banner and the cashier decides when to reload.
// [rev 3.40] A page nobody has used since it loaded takes the new version by itself (data/versi.ts), so opening or reloading the app is enough.
// The worker file is also asked for every 30 minutes and when the tab is shown again, so a till left open all day finds new versions.
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() { tandaiVersiBaru(); },
  onNeedReload() { versiMengambilAlih(); },
  onRegisteredSW(swUrl, r) { jagaPembaruan(swUrl, r); },
});
aturPembaru(updateSW);
// The mark public/sw-pulih.js looks for in this bundle: "this app asks before a new version takes over". Keep the string as it is.
document.documentElement.dataset.pembaruan = "pos-pembaruan-tanya";
aturPenahan(adaNiatTerbuka);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <Akar adapter={adapter} projek={env.VITE_FIREBASE_PROJECT_ID ?? "palsu"} />
    </BrowserRouter>
  </StrictMode>,
);
