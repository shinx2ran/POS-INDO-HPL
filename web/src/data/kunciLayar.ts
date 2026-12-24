// [rev 3.7] Where the screen lock keeps its state (2.3.5; decision 186, amended by decision 192): in
// localStorage, which every tab and window of the app on this device shares and which outlives them, like the
// Firebase Auth session it guards (IndexedDB, persistent). A new tab, a reload or reopening the installed app
// therefore finds the lock, or an activity time older than the store's idle minutes, and opens locked.
// Only typing the password clears them: the lock's own Buka, or the sign-in form of this tab (a mark in this
// tab's sessionStorage, set before the sign-in starts, read once by the lock when it mounts). Signing out does
// not, so signing out in one tab never opens a locked one.
// [rev 3.56] A write the browser refuses (storage full, or not allowed) is left out without an error, as data/ragu.ts does: the
// right password must still open the lock, and a lock or an activity time that could not be written only means that a reload goes
// by the last time that was written (older, so locked sooner, never later).

/** The uid whose screen is locked. */
export const KUNCI_LAYAR = "pos:terkunci";
/** `{uid, waktu}`: the last key, tap or click of that user on any tab (ms since the epoch). */
export const AKTIF_LAYAR = "pos:aktif";

const simpan = (): Storage | null => (typeof localStorage === "undefined" ? null : localStorage);

export function terkunciTersimpan(uid: string): boolean {
  return simpan()?.getItem(KUNCI_LAYAR) === uid;
}

export function simpanTerkunci(uid: string | null): void {
  try {
    if (uid) simpan()?.setItem(KUNCI_LAYAR, uid);
    else simpan()?.removeItem(KUNCI_LAYAR);
  } catch { /* refused by the browser: see the note at the top */ }
}

export function aktifTersimpan(uid: string): number | null {
  try {
    const x = JSON.parse(simpan()?.getItem(AKTIF_LAYAR) ?? "null") as { uid?: unknown; waktu?: unknown } | null;
    return x && x.uid === uid && typeof x.waktu === "number" ? x.waktu : null;
  } catch {
    return null;
  }
}

export function simpanAktif(uid: string, waktu: number): void {
  try {
    simpan()?.setItem(AKTIF_LAYAR, JSON.stringify({ uid, waktu }));
  } catch { /* refused by the browser: see the note at the top */ }
}

const BARU_MASUK = "pos:baru-masuk";

/** The sign-in form of this tab is about to check the password (true), or it failed (false). */
export function tandaiBaruMasuk(ya: boolean): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    if (ya) sessionStorage.setItem(BARU_MASUK, "1");
    else sessionStorage.removeItem(BARU_MASUK);
  } catch { /* refused by the browser: the lock then keeps its state after this sign-in, the safe side */ }
}

/**
 * Called once when the lock mounts for `uid`: after a sign-in with the password in this tab, that user's lock
 * and old activity are cleared (true). Otherwise nothing changes (false).
 */
export function pakaiBaruMasuk(uid: string, sekarang: number): boolean {
  if (typeof sessionStorage === "undefined" || sessionStorage.getItem(BARU_MASUK) !== "1") return false;
  sessionStorage.removeItem(BARU_MASUK);
  if (terkunciTersimpan(uid)) simpanTerkunci(null);
  simpanAktif(uid, sekarang);
  return true;
}
