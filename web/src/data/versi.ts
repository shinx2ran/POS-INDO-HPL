// The app's version: the build stamp, and the "a new version is waiting" flag that the service worker's registration (main.tsx) sets and
// the shell (Kerangka) shows as a banner. A reload is started in two places only: `muatUlangSekarang` (the banner's button), and
// [rev 3.40] by itself on a page nobody has used since it loaded (`tandaiVersiBaru`): opening or reloading the app then ends on the
// newest version without anyone having to notice the banner. A page in use is never reloaded under the cashier's hands.
import { useSyncExternalStore } from "react";

declare const __VERSI__: { sha: string; tanggal: string } | undefined;

/** "Versi 1a2b3c4 · 2026-12-10 21:46" (the build's commit and day in WIB; "lokal" when built outside git). */
export const teksVersi = (): string => {
  const v = typeof __VERSI__ === "undefined" ? { sha: "lokal", tanggal: "" } : __VERSI__;
  return `Versi ${v.sha}${v.tanggal ? ` · ${v.tanggal}` : ""}`;
};

/**
 * "tidak": nothing waits. "baru": a new version waits in this tab. "lain": the new version is already in use while this page still runs
 * the old one (another tab took it, or this page was touched before its own automatic take-over finished).
 */
export type KabarVersi = "tidak" | "baru" | "lain";
let kabar: KabarVersi = "tidak";
/** Who asked the waiting version to take over from this tab: the banner's button, or the page by itself while nobody had used it. */
let sayaMinta: false | "tombol" | "otomatis" = false;
/** Counts the requests, so that an answered or repeated request cancels the older one's fallback. */
let nomorMinta = 0;
let pembaru: ((muatUlang?: boolean) => Promise<void>) | null = null;
let muatUlang: () => void = () => window.location.reload();
const pendengar = new Set<() => void>();
const kabari = () => pendengar.forEach((f) => f());

/**
 * [rev 3.40] "Used": a key, tap, click, or typed, pasted or dropped input has reached this page since it loaded. Until then the cart and
 * every form are exactly as the load left them, so a reload cannot lose anything the cashier did. Set once; only a new page load clears it.
 */
let sentuhan = 0;
const SENTUHAN = ["keydown", "pointerdown", "mousedown", "touchstart", "click", "input", "change", "paste", "drop"] as const;
if (typeof window !== "undefined") {
  for (const nama of SENTUHAN) window.addEventListener(nama, () => { sentuhan++; }, { capture: true, passive: true });
}
/** (main.tsx) Tells whether a send is in doubt or a form is frozen (an open intent): then nothing reloads by itself. */
let penahan: () => boolean = () => false;
export function aturPenahan(f: () => boolean): void { penahan = f; }

const KUNCI_OTOMATIS = "pos:versi:otomatis";
const JEDA_OTOMATIS_MS = 60_000;
/**
 * May this page take the waiting version by itself? Only while nobody has used it, nothing is in doubt, and this tab has not done so
 * within the last minute: whatever goes wrong with a worker, a page can never reload itself in a loop (the banner's button remains).
 */
function bolehOtomatis(): boolean {
  if (sentuhan > 0 || penahan() || !pembaru) return false;
  try {
    const selang = Date.now() - Number(sessionStorage.getItem(KUNCI_OTOMATIS) ?? Number.NaN);
    if (selang >= 0 && selang < JEDA_OTOMATIS_MS) return false;
    sessionStorage.setItem(KUNCI_OTOMATIS, String(Date.now()));
    return true;
  } catch { return false; }   // no session storage, so no guard against a loop: only the button
}

/**
 * Called by the service worker's registration when a new version is installed and waiting. A page in use only shows the banner.
 * [rev 3.40] A page nobody has used yet also asks the new version to take over; `versiMengambilAlih` then reloads it.
 */
export function tandaiVersiBaru(): void {
  if (kabar !== "tidak") return;
  kabar = "baru";
  kabari();
  if (bolehOtomatis()) mintaAmbilAlih("otomatis");
}

/** How long a request waits for the take-over before this tab reloads anyway (normally the take-over comes within a second). */
export const TUNGGU_AMBIL_ALIH_MS = 3000;
/**
 * Ask the waiting version to take over; `versiMengambilAlih` then reloads this tab. A page its worker does not control (the very first
 * visit on a device, a forced reload) is never told of the take-over, and the new worker may already be in use: after 3 seconds the tab
 * reloads anyway, but only if nothing was typed or tapped since the request. Otherwise the banner says the new version is in and waits.
 */
function mintaAmbilAlih(siapa: "tombol" | "otomatis"): void {
  sayaMinta = siapa;
  const nomor = ++nomorMinta;
  const sentuhanSaatMinta = sentuhan;
  void pembaru?.(true);
  setTimeout(() => {
    if (nomor !== nomorMinta || sayaMinta !== siapa) return;   // answered, or asked again since
    sayaMinta = false;
    if (sentuhan === sentuhanSaatMinta && !penahan()) { muatUlang(); return; }
    kabar = "lain";
    kabari();
  }, TUNGGU_AMBIL_ALIH_MS);
}
/** The function `registerSW` returned: `updateSW(true)` tells the waiting version to take over. */
export function aturPembaru(f: ((muatUlang?: boolean) => Promise<void>) | null): void { pembaru = f; }
/** (tests) how a reload is made */
export function aturMuatUlang(f: () => void): void { muatUlang = f; }
/**
 * `onNeedReload` of the registration: the new version now controls the page. Without this the plugin reloads EVERY tab that saw the
 * waiting version, whichever tab asked. Here only the tab whose button was pressed reloads; the others say so and wait for their button.
 */
export function versiMengambilAlih(): void {
  // The page's own request is honoured only if the page is STILL unused at this moment: a key or a scan may have landed while the
  // worker was switching. Then nothing reloads; the banner says the new version is in and waits for its button.
  const muat = sayaMinta === "tombol" || (sayaMinta === "otomatis" && sentuhan === 0 && !penahan());
  sayaMinta = false;
  nomorMinta++;   // the request is answered: its fallback does nothing
  if (muat) { muatUlang(); return; }
  kabar = "lain";
  kabari();
}
/** The button's action. */
export function muatUlangSekarang(): void {
  if (kabar === "lain") { muatUlang(); return; }   // the new version is already in use: a plain reload of this tab
  mintaAmbilAlih("tombol");
}
/** (tests) back to a page just loaded: nothing waiting, nobody has used it, no automatic take-over remembered */
export function setelUlangVersi(): void {
  kabar = "tidak"; sayaMinta = false; nomorMinta++; pembaru = null; sentuhan = 0; penahan = () => false;
  muatUlang = () => window.location.reload();
  try { sessionStorage.removeItem(KUNCI_OTOMATIS); } catch { /* no session storage */ }
  kabari();
}

export function useKabarVersi(): KabarVersi {
  return useSyncExternalStore((f) => { pendengar.add(f); return () => pendengar.delete(f); }, () => kabar);
}

/**
 * The registration's hooks (main.tsx): while the tab stays open all day, ask for the worker file every 30 minutes and when the tab is shown
 * again (vite-plugin-pwa, "Periodic SW updates": not while installing or offline; the file is fetched past every cache, and only a 200 starts an update).
 */
export function jagaPembaruan(swUrl: string, r: ServiceWorkerRegistration | undefined, tiapMenit = 30): () => void {
  if (!r) return () => {};
  const periksa = async () => {
    if (r.installing || !navigator.onLine) return;
    try {
      const resp = await fetch(swUrl, { cache: "no-store" });
      if (resp.status === 200) await r.update();
    } catch { /* offline or a failed fetch: the next check tries again */ }
  };
  const tiap = setInterval(() => void periksa(), tiapMenit * 60 * 1000);
  const tampil = () => { if (document.visibilityState === "visible") void periksa(); };
  document.addEventListener("visibilitychange", tampil);
  return () => { clearInterval(tiap); document.removeEventListener("visibilitychange", tampil); };
}
