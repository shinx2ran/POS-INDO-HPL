// The app's version: the build stamp, and the "a new version is waiting" flag that the service worker's registration (main.tsx) sets and
// the shell (Kerangka) shows as a banner. Nothing here reloads the page by itself: only `muatUlangSekarang`, from the button.
import { useSyncExternalStore } from "react";

declare const __VERSI__: { sha: string; tanggal: string } | undefined;

/** "Versi 1a2b3c4 · 2026-12-10 21:46" (the build's commit and day in WIB; "lokal" when built outside git). */
export const teksVersi = (): string => {
  const v = typeof __VERSI__ === "undefined" ? { sha: "lokal", tanggal: "" } : __VERSI__;
  return `Versi ${v.sha}${v.tanggal ? ` · ${v.tanggal}` : ""}`;
};

/** "tidak": nothing waits. "baru": a new version waits in this tab. "lain": another tab has already put it in use. */
export type KabarVersi = "tidak" | "baru" | "lain";
let kabar: KabarVersi = "tidak";
let sayaMinta = false;
let pembaru: ((muatUlang?: boolean) => Promise<void>) | null = null;
let muatUlang: () => void = () => window.location.reload();
const pendengar = new Set<() => void>();
const kabari = () => pendengar.forEach((f) => f());

/** Called by the service worker's registration when a new version is installed and waiting. */
export function tandaiVersiBaru(): void { if (kabar === "tidak") { kabar = "baru"; kabari(); } }
/** The function `registerSW` returned: `updateSW(true)` tells the waiting version to take over. */
export function aturPembaru(f: ((muatUlang?: boolean) => Promise<void>) | null): void { pembaru = f; }
/** (tests) how a reload is made */
export function aturMuatUlang(f: () => void): void { muatUlang = f; }
/**
 * `onNeedReload` of the registration: the new version now controls the page. Without this the plugin reloads EVERY tab that saw the
 * waiting version, whichever tab asked. Here only the tab whose button was pressed reloads; the others say so and wait for their button.
 */
export function versiMengambilAlih(): void {
  if (sayaMinta) { sayaMinta = false; muatUlang(); return; }
  kabar = "lain";
  kabari();
}
/** The button's action: the one place a reload is started. */
export function muatUlangSekarang(): void {
  if (kabar === "lain") { muatUlang(); return; }   // the new version is already in use: a plain reload of this tab
  sayaMinta = true;
  void pembaru?.(true);
}
/** (tests) back to nothing waiting */
export function setelUlangVersi(): void { kabar = "tidak"; sayaMinta = false; pembaru = null; muatUlang = () => window.location.reload(); kabari(); }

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
