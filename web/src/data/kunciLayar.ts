// [rev 3.7] Where the screen lock keeps its state (2.3.5; decision 186, amended by decision 192): in
// localStorage, which every tab and window of the app on this device shares and which outlives them, like the
// Firebase Auth session it guards (IndexedDB, persistent). A new tab, a reload or reopening the installed app
// therefore finds the lock, or an activity time older than the store's idle minutes, and opens locked.
// Only typing the password clears them: the lock's own Buka, or the sign-in form of this tab (a mark in this
// tab's sessionStorage, set before the sign-in starts, read once by the lock when it mounts). Signing out does
// not, so signing out in one tab never opens a locked one.
// [rev 3.56] A write the browser refuses (storage full, or not allowed) is left out without an error, as data/ragu.ts does: the
// right password must still open the lock. A lock or an activity time that could not be written means that a reload goes by the
// last time that was written (older, so locked sooner). When there is NO activity time of this user at all and none can be written
// now, or the storage cannot even be read, nothing is known about how long the screen was left alone: the reload opens locked
// (mulaiTerkunci; re-check 4, k4K-1). Nothing on record in a storage that works is the first open on this device: unlocked.
// The lock itself is also noted in this tab's own sessionStorage, which a reload keeps: a lock that localStorage did not take is
// then still known after F5, also when localStorage takes writes again by then. What stays open: BOTH storages refused the lock,
// no activity of this user is on record, and localStorage works again at the reload. The lock keeps a till from being used in
// passing; what must not happen without the owner is decided by the database (PIN and approvals), not by this screen.

/** The uid whose screen is locked. */
export const KUNCI_LAYAR = "pos:terkunci";
/** `{uid, waktu}`: the last key, tap or click of that user on any tab (ms since the epoch). */
export const AKTIF_LAYAR = "pos:aktif";

const simpan = (): Storage | null => (typeof localStorage === "undefined" ? null : localStorage);
const sesi = (): Storage | null => (typeof sessionStorage === "undefined" ? null : sessionStorage);

/** [rev 3.56] This tab's own note of the lock of `uid` (see the top). */
function terkunciDiTab(uid: string): boolean {
  try {
    return sesi()?.getItem(KUNCI_LAYAR) === uid;
  } catch {
    return false;
  }
}

/**
 * [rev 3.56] This tab's own note follows what the tab shows: the lock of `uid` (true), or opened (false; a note of another user stays,
 * as that user's lock in localStorage does).
 */
export function catatTerkunciDiTab(uid: string, terkunci: boolean): void {
  try {
    if (terkunci) sesi()?.setItem(KUNCI_LAYAR, uid);
    else if (sesi()?.getItem(KUNCI_LAYAR) === uid) sesi()?.removeItem(KUNCI_LAYAR);
  } catch { /* refused by the browser: localStorage alone decides */ }
}

/** A lock of `uid` is on record. A storage that cannot be read holds none (mulaiTerkunci decides what that means when the lock mounts). */
export function terkunciTersimpan(uid: string): boolean {
  try {
    return simpan()?.getItem(KUNCI_LAYAR) === uid;
  } catch {
    return false;
  }
}

export function simpanTerkunci(uid: string | null): void {
  try {
    if (uid) simpan()?.setItem(KUNCI_LAYAR, uid);
    else simpan()?.removeItem(KUNCI_LAYAR);
  } catch { /* refused by the browser: see the note at the top */ }
  try {
    if (uid) sesi()?.setItem(KUNCI_LAYAR, uid);
    else sesi()?.removeItem(KUNCI_LAYAR);
  } catch { /* the same */ }
}

/** The activity time of `uid` on record, or null (none, another user's, or not an activity record). Throws when the browser refuses the read. */
function bacaAktif(uid: string): number | null {
  const t = simpan()?.getItem(AKTIF_LAYAR) ?? null;
  try {
    const x = JSON.parse(t ?? "null") as { uid?: unknown; waktu?: unknown } | null;
    return x && x.uid === uid && typeof x.waktu === "number" ? x.waktu : null;
  } catch {
    return null;
  }
}

export function aktifTersimpan(uid: string): number | null {
  try {
    return bacaAktif(uid);
  } catch {
    return null;
  }
}

export function simpanAktif(uid: string, waktu: number): void {
  try {
    simpan()?.setItem(AKTIF_LAYAR, JSON.stringify({ uid, waktu }));
  } catch { /* refused by the browser: see the note at the top */ }
}

/**
 * [rev 3.56] Whether the lock shows when it mounts for `uid` (a reload, a new tab, the app opened again; not after a fresh sign-in):
 * a lock is on record (in localStorage, or in this tab's own note); or the activity on record is `batasMs` old or older; or nothing can
 * be known: the storage cannot be read, or it holds no activity of this user and does not take one now (written and read back here).
 */
export function mulaiTerkunci(uid: string, sekarang: number, batasMs: number): boolean {
  if (terkunciDiTab(uid)) return true;
  try {
    if (simpan()?.getItem(KUNCI_LAYAR) === uid) return true;
    const aktif = bacaAktif(uid);
    if (aktif !== null) return sekarang - aktif >= batasMs;
    simpanAktif(uid, sekarang);
    return bacaAktif(uid) === null;
  } catch {
    return true;
  }
}

const BARU_MASUK = "pos:baru-masuk";
/** [rev 3.56] The same mark in this page's memory, for a browser whose sessionStorage cannot be used. It is gone with the page. */
let baruMasukIngat = false;

/** The sign-in form of this tab is about to check the password (true), or it failed (false). */
export function tandaiBaruMasuk(ya: boolean): void {
  baruMasukIngat = ya;
  if (typeof sessionStorage === "undefined") return;
  try {
    if (ya) sessionStorage.setItem(BARU_MASUK, "1");
    else sessionStorage.removeItem(BARU_MASUK);
  } catch { /* refused by the browser: this page's own memory of the sign-in decides */ }
}

/**
 * Called once when the lock mounts for `uid`: after a sign-in with the password in this tab, that user's lock
 * and old activity are cleared (true). Otherwise nothing changes (false).
 * [rev 3.56] The mark counts once. One that the browser does not take away again would open every reload, so it counts only when
 * it is really gone afterwards; a sessionStorage that throws leaves the decision to this page's own memory of the sign-in.
 */
export function pakaiBaruMasuk(uid: string, sekarang: number): boolean {
  let baru = baruMasukIngat;
  baruMasukIngat = false;
  try {
    if (typeof sessionStorage !== "undefined" && sessionStorage.getItem(BARU_MASUK) === "1") {
      sessionStorage.removeItem(BARU_MASUK);
      if (sessionStorage.getItem(BARU_MASUK) !== "1") baru = true;
    }
  } catch { /* see above */ }
  if (!baru) return false;
  if (terkunciTersimpan(uid) || terkunciDiTab(uid)) simpanTerkunci(null);
  simpanAktif(uid, sekarang);
  return true;
}
