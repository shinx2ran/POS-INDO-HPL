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
// [rev 3.56] Time that passed unseen (re-check 5, k6K-2..5). Every time kept here is the device's wall clock, which can be moved:
// an activity time later than now (by more than MASA_DEPAN_MS, the size of an ordinary clock trim) says nothing about how long the
// screen was left alone, so it counts as none. The tab's own note carries when it was written and stands only while no activity of
// that user after it is on record (activity is written by an open screen, by Buka and by a sign-in only, so one after the note means
// the password was typed in another tab meanwhile). The mark of a fresh sign-in carries when the sign-in answered and for whom: it
// opens that user's lock only while it is younger than the idle minutes.

/** The uid whose screen is locked. */
export const KUNCI_LAYAR = "pos:terkunci";
/** `{uid, waktu}`: the last key, tap or click of that user on any tab (ms since the epoch). */
export const AKTIF_LAYAR = "pos:aktif";

/** [rev 3.56] How far ahead of now a time on record may be and still be a time (the clock was trimmed by seconds, not moved). */
export const MASA_DEPAN_MS = 60_000;

const simpan = (): Storage | null => (typeof localStorage === "undefined" ? null : localStorage);
const sesi = (): Storage | null => (typeof sessionStorage === "undefined" ? null : sessionStorage);

/** The tab's note as written: the uid alone (the released version), or `{uid, waktu}`. Null for anything else. */
function bacaCatatanTab(t: string | null): { uid: string; waktu: number | null } | null {
  if (!t) return null;
  try {
    const x = JSON.parse(t) as { uid?: unknown; waktu?: unknown } | null;
    if (x && typeof x === "object" && typeof x.uid === "string") return { uid: x.uid, waktu: typeof x.waktu === "number" ? x.waktu : null };
  } catch { /* not JSON: the uid alone */ }
  return { uid: t, waktu: null };
}

/**
 * [rev 3.56] This tab's own note of the lock of `uid` (see the top). A note that an activity of that user has overtaken is stale (the
 * lock was opened in another tab while this one was away): it is taken away and does not count. One without a time always counts.
 */
function terkunciDiTab(uid: string): boolean {
  try {
    const c = bacaCatatanTab(sesi()?.getItem(KUNCI_LAYAR) ?? null);
    if (c?.uid !== uid) return false;
    const aktif = c.waktu === null ? null : aktifTersimpan(uid);
    if (c.waktu === null || aktif === null || aktif <= c.waktu) return true;
    sesi()?.removeItem(KUNCI_LAYAR);
    return false;
  } catch {
    return false;
  }
}

const catatanTab = (uid: string): string => JSON.stringify({ uid, waktu: Date.now() });

/**
 * [rev 3.56] This tab's own note follows what the tab shows: the lock of `uid` (true), or opened (false; a note of another user stays,
 * as that user's lock in localStorage does).
 */
export function catatTerkunciDiTab(uid: string, terkunci: boolean): void {
  try {
    if (terkunci) sesi()?.setItem(KUNCI_LAYAR, catatanTab(uid));
    else if (bacaCatatanTab(sesi()?.getItem(KUNCI_LAYAR) ?? null)?.uid === uid) sesi()?.removeItem(KUNCI_LAYAR);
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
    if (uid) sesi()?.setItem(KUNCI_LAYAR, catatanTab(uid));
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
 * be known: the storage cannot be read, it holds no activity of this user and does not take one now (written and read back here), or
 * the activity on record is later than now (the clock was moved; k6K-4).
 */
export function mulaiTerkunci(uid: string, sekarang: number, batasMs: number): boolean {
  if (terkunciDiTab(uid)) return true;
  try {
    if (simpan()?.getItem(KUNCI_LAYAR) === uid) return true;
    const aktif = bacaAktif(uid);
    if (aktif !== null) return aktif > sekarang + MASA_DEPAN_MS || sekarang - aktif >= batasMs;
    simpanAktif(uid, sekarang);
    return bacaAktif(uid) === null;
  } catch {
    return true;
  }
}

const BARU_MASUK = "pos:baru-masuk";
/** [rev 3.56] When the password was typed in this tab's sign-in form and, once the sign-in has answered, for whom. */
interface TandaMasuk { waktu: number; uid?: string }
/** [rev 3.56] The same mark in this page's memory, for a browser whose sessionStorage cannot be used. It is gone with the page. */
let baruMasukIngat: TandaMasuk | null = null;

/** The mark as written; null for anything else (the released version wrote "1": no time, so it says nothing). */
function bacaTanda(t: string | null): TandaMasuk | null {
  try {
    const x = JSON.parse(t ?? "null") as { waktu?: unknown; uid?: unknown } | null;
    if (!x || typeof x !== "object" || typeof x.waktu !== "number") return null;
    return { waktu: x.waktu, ...(typeof x.uid === "string" ? { uid: x.uid } : {}) };
  } catch {
    return null;
  }
}

function tulisTanda(t: TandaMasuk | null): void {
  baruMasukIngat = t;
  if (typeof sessionStorage === "undefined") return;
  try {
    if (t) sessionStorage.setItem(BARU_MASUK, JSON.stringify(t));
    else sessionStorage.removeItem(BARU_MASUK);
  } catch { /* refused by the browser: this page's own memory of the sign-in decides */ }
}

/** The sign-in form of this tab is about to check the password (true), or it failed (false). */
export function tandaiBaruMasuk(ya: boolean, sekarang: number = Date.now()): void {
  tulisTanda(ya ? { waktu: sekarang } : null);
}

/**
 * [rev 3.56] The sign-in of this tab has answered: the mark, if it is still there, is for `uid` alone and counts from now (the
 * password was right at this moment). The lock may have used it already: then nothing is written.
 */
export function sahkanBaruMasuk(uid: string | null, sekarang: number = Date.now()): void {
  if (!uid) return;
  let ada = baruMasukIngat;
  try {
    if (typeof sessionStorage !== "undefined") ada = bacaTanda(sessionStorage.getItem(BARU_MASUK)) ?? ada;
  } catch { /* see above */ }
  if (ada && ada.uid === undefined) tulisTanda({ waktu: Math.max(ada.waktu, sekarang), uid });
}

/**
 * Called once when the lock mounts for `uid`: after a sign-in with the password in this tab, that user's lock
 * and old activity are cleared (true). Otherwise nothing changes (false).
 * [rev 3.56] The mark counts once. One that the browser does not take away again would open every reload, so it counts only when
 * it is really gone afterwards; a sessionStorage that throws leaves the decision to this page's own memory of the sign-in.
 * [rev 3.56] It counts for the sign-in it was made by (k6K-2): for this user (or nobody named yet) and younger than `batasMs`, the
 * idle minutes; a mark that waited longer (the profile could not be read after the sign-in, and the tab was left on "Coba lagi") opens
 * nothing. Its time is then the last that is known of this user here: where no activity is on record it is written as one, so the
 * screen opens locked instead of counting as the first open on this device. Another user's mark is dropped.
 */
export function pakaiBaruMasuk(uid: string, sekarang: number, batasMs: number): boolean {
  let tanda = baruMasukIngat;
  baruMasukIngat = null;
  try {
    if (typeof sessionStorage !== "undefined") {
      const t = sessionStorage.getItem(BARU_MASUK);
      if (t !== null) {
        sessionStorage.removeItem(BARU_MASUK);
        // (one that the browser keeps says nothing: what this page itself remembers of its sign-in stands either way)
        if (sessionStorage.getItem(BARU_MASUK) === null) tanda = bacaTanda(t) ?? tanda;
      }
    }
  } catch { /* see above */ }
  if (!tanda || (tanda.uid !== undefined && tanda.uid !== uid)) return false;
  const umur = sekarang - tanda.waktu;
  if (umur < -MASA_DEPAN_MS || umur >= batasMs) {
    if (aktifTersimpan(uid) === null) simpanAktif(uid, tanda.waktu);
    return false;
  }
  if (terkunciTersimpan(uid) || terkunciDiTab(uid)) simpanTerkunci(null);
  simpanAktif(uid, sekarang);
  return true;
}
