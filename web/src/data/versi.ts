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
 * "tidak": nothing waits. "baru": a new version is there and this page does not run it yet. "lain": ANOTHER tab has put it in use
 * while this page still runs the old one.
 */
export type KabarVersi = "tidak" | "baru" | "lain";
let kabar: KabarVersi = "tidak";
/** Who asked the waiting version to take over from this tab: the banner's button, or the page by itself while nobody had used it. */
let sayaMinta: false | "tombol" | "otomatis" = false;
/** Counts the requests, so that an answered or repeated request cancels the older one's fallback. */
let nomorMinta = 0;
/** The count of input events when this tab last asked. A reload follows only while it is still the same: nothing typed or tapped since. */
let sentuhanSaatMinta = 0;
/** The new version already controls this page (reported once per page). From then on the banner's button is a plain reload. */
let sudahDiambil = false;
/** This tab has asked for the take-over at least once (its button, or by itself). Such a tab never says "another tab did it". */
let pernahMinta = false;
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
 * The one rule for every reload this file starts: nothing was typed or tapped between the request and the reload, and nothing is in
 * doubt. A scan that lands half a second after the button was pressed is not thrown away by a reload.
 */
const masihSepertiSaatMinta = (): boolean => sentuhan === sentuhanSaatMinta && !penahan();
/**
 * Ask the waiting version to take over; `versiMengambilAlih` then reloads this tab. A page its worker does not control (the very first
 * visit on a device, a forced reload) is never told of the take-over, and the new worker may already be in use: after 3 seconds the tab
 * reloads anyway, under the same rule. If the page was used meanwhile nothing reloads: the banner stays and its button asks again.
 */
function mintaAmbilAlih(siapa: "tombol" | "otomatis"): void {
  sayaMinta = siapa;
  pernahMinta = true;
  const nomor = ++nomorMinta;
  sentuhanSaatMinta = sentuhan;
  void pembaru?.(true);
  setTimeout(() => {
    if (nomor !== nomorMinta || sayaMinta !== siapa) return;   // answered, or asked again since
    sayaMinta = false;
    if (masihSepertiSaatMinta()) muatUlang();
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
  if (sudahDiambil) return;   // the registration reports one take-over twice (its listener is attached per "installed" and per "waiting")
  sudahDiambil = true;
  const minta = sayaMinta;
  sayaMinta = false;
  nomorMinta++;               // the request is answered: its fallback does nothing
  // This tab's own request (button or by itself) is honoured only if nothing was typed or tapped since: a key or a scan may have
  // landed while the worker was switching. Then nothing reloads and the banner keeps "Versi baru tersedia."; its button reloads at once.
  if (minta !== false && masihSepertiSaatMinta()) { muatUlang(); return; }
  // "Another tab" is said only by a tab that never asked itself: a slow worker may report this tab's own request after its fallback
  // gave up, and that is not another tab's doing.
  if (minta === false && !pernahMinta) kabar = "lain";
  kabari();
}
/** The button's action. */
export function muatUlangSekarang(): void {
  if (sudahDiambil) { muatUlang(); return; }   // the new version is already in use: a plain reload of this tab
  mintaAmbilAlih("tombol");
}
/** (tests) back to a page just loaded: nothing waiting, nobody has used it, no automatic take-over remembered */
export function setelUlangVersi(): void {
  kabar = "tidak"; sayaMinta = false; nomorMinta++; pembaru = null; sentuhan = 0; sentuhanSaatMinta = 0; sudahDiambil = false; pernahMinta = false;
  penahan = () => false;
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
