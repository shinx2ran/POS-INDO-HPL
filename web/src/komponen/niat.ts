// One request key per user intent (6.3, and "Why only ok is final", 4.2): a key is made the first time an intent
// is sent and kept until the database answers ok. A refusal leaves nothing behind, so the same key may go again
// (with a changed payload if need be). When the outcome is unknown (every resend failed, a sign-in-again answer came, or the key is said to be used by another payload) the payload is FROZEN with
// its key: the only thing the screen may send is that same request again, or ask the database what became of it
// (JawabanAksi). A changed payload under a key that may already have been used would be KUNCI_SUDAH_DIPAKAI, or
// worse, a second write; the stock-count screens never let that happen.
// A screen may ask to keep its intents across leaving the screen (`simpan`): an intent whose request is on its way or
// whose outcome is unknown is then kept in this tab's sessionStorage, and comes back FROZEN when the screen is opened
// again (the same key, the same payload: only "Kirim ulang" or "Periksa" are possible). It is dropped at a definite
// answer (ok, or a refusal, which wrote nothing) and when the intent is finished.
// A send keeps running when its screen is left (the resend waits go on), so the request keys being sent in this tab
// are listed at module level: a screen opened again that restores the same intent shows "sibuk" until that send has
// ended, and its "Kirim ulang" and "Periksa" cannot overlap with it. A send that ends only removes the kept copy of
// its own key, never that of a newer intent under the same storage key.
// [rev 3.13] (decision 281) A send keeps running after its screen is left, and its ok answer must not be lost: when an
// ok answer arrives while the instance that sent it is no longer mounted (and the screen keeps its intents), the answer is
// kept under the same storage key as a FINISHED result ({kunci, jawaban, tampil, selesai: true}) instead of being
// deleted. It never comes back as a frozen intent: a screen opened later reads it with `hasilTertunda`, shows it, and
// drops it with `buangHasilTertunda`. While the screen is mounted nothing changes (the copy is deleted at ok).
// [rev 3.13 review] The store in the top bar cannot be switched while an intent is open: every mounted instance of this
// hook that holds a frozen intent (outcome unknown) or has a send or check on its way is listed at module level, and
// `useAdaNiatTerbuka` tells the top bar (it disables the store select). A switch with nothing open remounts the money
// screens (keyed by store), so nothing of the other store survives. The intent's own `toko` stays as a safeguard.
// [rev 3.13 re-check] An instance whose screen was left starts no new work: `jaga` and `tulis` answer "sibuk" (an approval
// decided after a store switch or after leaving must not send its old request with nobody seeing it). A send already on
// its way keeps running and keeps its ok answer as above. Kas harian and Bayar tempo keep their intents (`simpan`) too.
// [rev 3.13 re-check 2] An ok that lands after the screen was left is answered to the left instance as `tertunda`, not `ok`:
// the screen that is open now (the cashier moved on) must not print or navigate for it, and the finished copy must be shown
// once, by `hasilTertunda`, when the screen is opened again. Every caller treats `tertunda` as nothing to do.
// [rev 3.56] Two more rules, each only for a screen that asks for it (OpsiNiat); without the option nothing changes:
// `tutupSetelahOk`: between the ok and the moment the screen has moved on, its form is still there and the key is already dropped, so a
// second press would send the same thing under a NEW key, which the database cannot tell from a second one on purpose. The intent name is
// therefore CLOSED in the very step that receives the ok (a send, "Kirim ulang" or "Periksa"), before `sibuk` ends and before the caller's
// code runs: every request for it answers "sibuk" and sends nothing, until the screen says that a new one starts (`bukaLagi`).
// With "sampai-bersih" the hook opens the name again by itself, once the screen has been drawn after `selesai`: for a screen that empties or
// closes its form in the same step as `selesai`, so from then on a press can only be of a new entry.
// `simpanTolak`: a refusal that lands after the screen was left is kept as a finished result too ({..., selesai: true, tolak: true}), so the
// screen can tell it once when it is opened again. It is never an open intent: it does not come back frozen and locks no store.
import type { Aksi, Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { kunciBaru } from "../data/kirim.ts";
import { useApp } from "../konteks.tsx";
import { useKirim } from "./kirim.ts";

type M = Record<string, unknown>;

interface Niat {
  /** the store the intent was made in: it is sent and checked there, whatever store the screen shows later */
  toko: string;
  kunci: string;
  muatan: M;
  /** every resend failed: the request may or may not have arrived */
  tidakPasti: boolean;
  /** a copy of what the request was, for the screen to show (any JSON); kept with the intent */
  tampil?: unknown;
}

export interface OpsiNiat {
  /** keep the intents of this screen across leaving it: the screen's name in the storage key */
  simpan?: string;
  /** [rev 3.56] an intent name is closed from its ok on: nothing is sent for it (the answer is "sibuk") until `bukaLagi(nama)`.
   *  "sampai-bersih": until the screen is drawn again after `selesai(nama)`; only for a screen that clears its form in the same step as `selesai`
   *  (`tertutup` is then for the send functions, not for drawing a button) */
  tutupSetelahOk?: boolean | "sampai-bersih";
  /** [rev 3.56] (with `simpan`) keep a refusal that lands after the screen was left: `hasilTertunda` then gives it with `tolak: true`. The screen
   *  must look at `tolak`, and every useNiat with the same `simpan` name must set the option alike. */
  simpanTolak?: boolean;
}

/** What is kept in sessionStorage for one intent. */
interface Simpanan {
  /** the store the intent was made in (the storage key holds it too) */
  toko?: string;
  kunci: string;
  muatan?: M;
  tampil?: unknown;
  /** an ok answer that arrived after the screen was left: a finished result, not an intent to send again */
  selesai?: true;
  /** [rev 3.56] with `selesai`: the kept answer is a refusal (`simpanTolak`) */
  tolak?: true;
  jawaban?: unknown;
}

/** The request keys being sent in this tab (a count each), whichever screen sent them; a screen left behind may still be resending. */
const sedangDikirim = new Map<string, number>();
let versiDikirim = 0;
const pendengarDikirim = new Set<() => void>();
const langgananDikirim = (f: () => void) => { pendengarDikirim.add(f); return () => { pendengarDikirim.delete(f); }; };
const versiDikirimKini = () => versiDikirim;
function ubahDikirim(kunci: string, selisih: 1 | -1) {
  const n = (sedangDikirim.get(kunci) ?? 0) + selisih;
  if (n > 0) sedangDikirim.set(kunci, n); else sedangDikirim.delete(kunci);
  versiDikirim++;
  for (const f of [...pendengarDikirim]) f();
}

/** The mounted instances of `useNiat` that hold a frozen intent or have a send or check on its way: while there is one, the store cannot be switched. */
const terbuka = new Set<object>();
const pendengarTerbuka = new Set<() => void>();
const langgananTerbuka = (f: () => void) => { pendengarTerbuka.add(f); return () => { pendengarTerbuka.delete(f); }; };
function ubahTerbuka(id: object, buka: boolean) {
  if (terbuka.has(id) === buka) return;
  if (buka) terbuka.add(id); else terbuka.delete(id);
  for (const f of [...pendengarTerbuka]) f();
}
/** Whether any mounted screen has an intent whose outcome is unknown or a send or check on its way (read at the moment of a store switch). */
export const adaNiatTerbuka = (): boolean => terbuka.size > 0;
/** The same, for rendering: the top bar disables the store select while it is true. */
export function useAdaNiatTerbuka(): boolean {
  return useSyncExternalStore(langgananTerbuka, adaNiatTerbuka);
}

const adaStorage = () => typeof sessionStorage !== "undefined";
const awalan = (uid: string, toko: string, simpan: string) => `niat:${uid}:${toko}:${simpan}:`;

/**
 * The intents of a screen that are kept in this tab (frozen ones, and finished results waiting to be shown), by name, with the copy given when they were
 * made. For a screen that must settle them before anything else (it opens the form each belongs to).
 */
export function niatTersimpan(uid: string, toko: string, simpan: string): { nama: string; tampil: unknown }[] {
  const hasil: { nama: string; tampil: unknown }[] = [];
  if (!uid || !adaStorage()) return hasil;
  const a = awalan(uid, toko, simpan);
  for (let i = 0; i < sessionStorage.length; i++) {
    const k = sessionStorage.key(i);
    if (!k || !k.startsWith(a)) continue;
    try {
      const x = JSON.parse(sessionStorage.getItem(k) ?? "null") as Simpanan | null;
      if (x && typeof x.kunci === "string") hasil.push({ nama: k.slice(a.length), tampil: x.tampil });
    } catch { /* an unreadable entry is ignored */ }
  }
  return hasil;
}

/**
 * [rev 3.50] (decision 365) The intents still open (on their way or frozen; not finished results) kept in this tab by every screen whose
 * storage name starts with `awalanSimpan`, with the copy given when they were made. For a list that must keep showing an intent whose item
 * has left it (the owner's PO decisions on /persetujuan: the PO is decided, the outcome is not known here yet). [rev 3.50] (decision 369)
 * `denganSelesai`: also the finished results waiting to be shown (an ok answer that landed after the screen was left), so the list can
 * mount the screen part that shows and drops them (`hasilTertunda`).
 */
export function niatTerbukaTersimpan(uid: string, toko: string, awalanSimpan: string, denganSelesai = false): { simpan: string; nama: string; tampil: unknown }[] {
  const hasil: { simpan: string; nama: string; tampil: unknown }[] = [];
  if (!uid || !adaStorage()) return hasil;
  const a = `niat:${uid}:${toko}:`;
  for (let i = 0; i < sessionStorage.length; i++) {
    const k = sessionStorage.key(i);
    if (!k || !k.startsWith(a + awalanSimpan)) continue;
    const sisa = k.slice(a.length);
    const titik = sisa.lastIndexOf(":");
    if (titik < 0) continue;
    try {
      const x = JSON.parse(sessionStorage.getItem(k) ?? "null") as Simpanan | null;
      const terbuka = x && !x.selesai && typeof x.kunci === "string" && x.muatan && typeof x.muatan === "object";
      const selesai = denganSelesai && x && x.selesai === true && typeof x.kunci === "string" && x.jawaban && typeof x.jawaban === "object";
      if (terbuka || selesai) {
        hasil.push({ simpan: sisa.slice(0, titik), nama: sisa.slice(titik + 1), tampil: x!.tampil });
      }
    } catch { /* an unreadable entry is ignored */ }
  }
  return hasil;
}

/**
 * [rev 3.54] Takes the finished results (ok answers that landed after their screen was left) kept in this tab for one storage name: each is
 * read once and removed. For a place that tells them although it is not the screen that sent them (the till, "Proyek & Komisi").
 * [rev 3.56] A kept refusal (`simpanTolak`) is not one of them: it stays for the screen that sent it.
 */
export function ambilSelesaiTersimpan(uid: string, toko: string, simpan: string): { nama: string; tampil: unknown; jawaban: Jawaban }[] {
  const hasil: { nama: string; tampil: unknown; jawaban: Jawaban }[] = [];
  const a = awalan(uid, toko, simpan);
  for (const { nama } of niatTersimpan(uid, toko, simpan)) {
    const x = JSON.parse(sessionStorage.getItem(a + nama) ?? "null") as Simpanan | null;
    if (!x || x.selesai !== true || x.tolak || !x.jawaban || typeof x.jawaban !== "object") continue;
    sessionStorage.removeItem(a + nama);
    hasil.push({ nama, tampil: x.tampil, jawaban: x.jawaban as Jawaban });
  }
  return hasil;
}

export type HasilTulis<T> =
  | { jenis: "ok"; jawaban: Jawaban<T> }
  /** ok, but this instance's screen was left before it landed: the screen that is open now must not react (no print, no navigation, no state); with `simpan` the finished result waits for the screen to be opened again (`hasilTertunda`) */
  | { jenis: "tertunda" }
  /** ok:false: the database refused; nothing was written; the key is kept for the same intent */
  | { jenis: "tolak"; jawaban: Jawaban<T> }
  /** the outcome is unknown: the request and its key are kept, "Kirim ulang" sends the same ones. A KUNCI_SUDAH_DIPAKAI answer is reported as this too. */
  | { jenis: "periksa"; /** the answer was KUNCI_SUDAH_DIPAKAI: sending again can only give it again; `periksa` tells what was recorded */ kunciDipakai?: true }
  /** sign in again (401/403): the intent is frozen as well, since an earlier try may have arrived; the screen shows both */
  | { jenis: "masuk_ulang" }
  /** another request of this screen is still on its way */
  | { jenis: "sibuk" };

export interface PenulisNiat {
  /** a request or a check is on its way, here or (for a restored intent) in a screen that was left */
  sibuk: boolean;
  /** the intent's outcome is unknown (its form must stay as it was sent) */
  tidakPasti: (nama: string) => boolean;
  /** the kept request of an intent, if any */
  tertahan: (nama: string) => { kunci: string; muatan: M } | null;
  /** an ok answer that arrived after this screen was left (kept with `simpan`): its answer and display copy, or null. Read it, show it, then drop it with `buangHasilTertunda`.
   * [rev 3.56] `tolak`: it is a refusal, not an ok (only with `simpanTolak`). */
  hasilTertunda: (nama: string) => { jawaban: unknown; tampil: unknown; tolak?: true } | null;
  /** drop the finished result read by `hasilTertunda` */
  buangHasilTertunda: (nama: string) => void;
  /** the store a kept intent was made in (null when there is none): a frozen intent is sent and checked there, not in the store shown now */
  tokoNiat: (nama: string) => string | null;
  /** the display copy given with the intent's request (also one restored after leaving the screen), if any */
  tampilnya: (nama: string) => unknown;
  /** the request to send for an intent: its key is made now, or the kept one is used; a frozen intent returns its kept payload. `tampil` is a copy to show later. */
  ambil: (nama: string, muatan: M, tampil?: unknown) => { kunci: string; muatan: M };
  /** mark the outcome of the intent's last request as unknown (true) or known (false) */
  tandai: (nama: string, tidakPasti: boolean) => void;
  /** run one request at a time on this screen: a second one while the first is on its way, or one asked after the screen was left, answers "sibuk".
   * [rev 3.56] `nama`: the intent it is for; a closed one (`tutupSetelahOk`) answers "sibuk" too */
  jaga: <T>(f: () => Promise<T>, nama?: string) => Promise<T | "sibuk">;
  /** send an action for an intent (6.3: the same key resent after 1 s, 2 s, 4 s when the outcome is unknown) */
  tulis: <T = M>(nama: string, aksi: Aksi, muatan: M, tampil?: unknown) => Promise<HasilTulis<T>>;
  /** send the kept request again (same key, same payload) */
  ulang: <T = M>(nama: string, aksi: Aksi) => Promise<HasilTulis<T>>;
  /** ask the database what became of an intent's request: its stored ok answer, or null when it did not arrive (an older refusal under the same key is not an arrival).
   * Runs under `jaga`: while a send or another check is on its way the answer is "sibuk" and nothing is asked. */
  periksa: (nama: string) => Promise<Jawaban | null | "sibuk">;
  /** the intent is finished (its answer was applied): its key is dropped */
  selesai: (nama: string) => void;
  /** [rev 3.56] whether the intent name is closed since its ok (always false without `tutupSetelahOk`); right at any moment, not only at a render */
  tertutup: (nama: string) => boolean;
  /** [rev 3.56] for a screen that sends an intent itself under `jaga`: the ok of `nama` is known, so the name is closed as after an ok of `tulis`; to be
   *  called inside `jaga`, in the step that has the answer (does nothing without `tutupSetelahOk`) */
  tutup: (nama: string) => void;
  /** [rev 3.56] a new request really starts (the user changed the form or chose something else after the ok): the name may be sent again */
  bukaLagi: (nama: string) => void;
}

/**
 * The request keys of one screen, by intent name. `toko` is the store the requests are made in. With `opsi.simpan` the
 * intents are kept in sessionStorage (under the signed-in user, the store, the screen and the intent) and come back
 * frozen when the screen is opened again.
 */
export function useNiat(toko: string, opsi: OpsiNiat = {}): PenulisNiat {
  const { adapter, saya } = useApp();
  const kirim = useKirim();
  const uid = saya?.uid ?? "";
  const simpan = opsi.simpan;
  const tutupSetelahOk = opsi.tutupSetelahOk === true || opsi.tutupSetelahOk === "sampai-bersih";
  const sampaiBersih = opsi.tutupSetelahOk === "sampai-bersih";
  const simpanTolak = opsi.simpanTolak === true;
  /** the storage key of an intent, or null when this screen keeps nothing (or nobody is signed in) */
  const kunciSimpan = useCallback((nama: string): string | null => (simpan && uid && adaStorage() ? `${awalan(uid, toko, simpan)}${nama}` : null), [simpan, uid, toko]);
  const peta = useRef<Map<string, Niat> | null>(null);
  if (peta.current === null) {
    const m = new Map<string, Niat>();
    if (simpan && uid && adaStorage()) {
      const a = awalan(uid, toko, simpan);
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (!k || !k.startsWith(a)) continue;
        try {
          const x = JSON.parse(sessionStorage.getItem(k) ?? "null") as Simpanan | null;
          // a finished result (an ok answer kept after the screen was left) is not an intent: `hasilTertunda` reads it
          if (x && !x.selesai && typeof x.kunci === "string" && x.muatan && typeof x.muatan === "object") m.set(k.slice(a.length), { toko: typeof x.toko === "string" && x.toko ? x.toko : toko, kunci: x.kunci, muatan: x.muatan, tidakPasti: true, tampil: x.tampil });
        } catch { /* an unreadable entry is ignored */ }
      }
    }
    peta.current = m;
  }
  const terbang = useRef(false);
  /** [rev 3.56] the intent names closed since their ok (`tutupSetelahOk`) */
  const tutup = useRef(new Set<string>());
  // whether this instance is still on screen: an ok answer that lands after it was left is kept for the next one
  const terpasang = useRef(true);
  const [idInstans] = useState(() => ({}));
  /** Tell the module-level list whether this instance has something open (a frozen intent, or a send or check on its way). */
  const sinkron = useCallback(() => {
    let buka = terpasang.current && terbang.current;
    if (terpasang.current) for (const n of peta.current!.values()) if (n.tidakPasti) buka = true;
    ubahTerbuka(idInstans, buka);
  }, [idInstans]);
  useEffect(() => {
    terpasang.current = true;
    sinkron();   // an intent restored frozen from sessionStorage is open from the start
    return () => { terpasang.current = false; ubahTerbuka(idInstans, false); };
  }, [idInstans, sinkron]);
  const [sibukJaga, setSibuk] = useState(false);
  // the sends of this tab that carry one of this screen's keys (also those of a screen that was left)
  useSyncExternalStore(langgananDikirim, versiDikirimKini);
  let sibukLain = false;
  for (const n of peta.current.values()) if (sedangDikirim.has(n.kunci)) sibukLain = true;
  const sibuk = sibukJaga || sibukLain;
  const [, ubah] = useState(0);
  const segarkan = useCallback(() => ubah((x) => x + 1), []);
  // [rev 3.56] "sampai-bersih": the closed names whose intent was finished. The counter changes in the same step as the caller's own clearing, so
  // both are on screen together; only then are the names open again (a render of anything else in between does not open them)
  const menungguBersih = useRef(new Set<string>());
  const [bersih, setBersih] = useState(0);
  useLayoutEffect(() => {
    for (const nama of menungguBersih.current) tutup.current.delete(nama);
    menungguBersih.current.clear();
  }, [bersih]);

  const tulisSimpan = useCallback((nama: string, n: Niat) => {
    // an intent frozen in another store than this hook's is not written under this store's key
    if (n.toko !== toko) return;
    const k = kunciSimpan(nama);
    if (!k) return;
    try {
      const x: Simpanan = { toko: n.toko, kunci: n.kunci, muatan: n.muatan, tampil: n.tampil };
      sessionStorage.setItem(k, JSON.stringify(x));
    } catch { /* storage full or refused: the intent is then kept in memory only */ }
  }, [kunciSimpan, toko]);
  /** Remove the kept copy of an intent, but only if it is the copy of `kunci`: a newer intent under the same name keeps its own. */
  const hapusSimpan = useCallback((nama: string, kunci: string | undefined, jagaSelesai = false) => {
    const k = kunciSimpan(nama);
    if (!k) return;
    try {
      let ada: Simpanan | null = null;
      try { ada = JSON.parse(sessionStorage.getItem(k) ?? "null") as Simpanan | null; } catch { /* an unreadable copy is not anybody's: it goes */ }
      // the finished result of this very key, kept for a screen opened later, is not removed by the left screen's own end
      if (jagaSelesai && ada?.selesai && ada.kunci === kunci) return;
      if (ada === null || ada.kunci === kunci) sessionStorage.removeItem(k);
    } catch { /* nothing to remove */ }
  }, [kunciSimpan]);

  const jaga = useCallback(async <T,>(f: () => Promise<T>, nama?: string): Promise<T | "sibuk"> => {
    // an instance whose screen was left starts no new work (a decision that lands late, e.g. an approval, would send its
    // request with nobody seeing it); a send already on its way keeps running (decision 281)
    if (!terpasang.current) return "sibuk";
    if (terbang.current) return "sibuk";
    if (nama !== undefined && tutup.current.has(nama)) return "sibuk";
    terbang.current = true;
    sinkron();
    setSibuk(true);
    try {
      return await f();
    } finally {
      terbang.current = false;
      sinkron();
      setSibuk(false);
      segarkan();
    }
  }, [segarkan, sinkron]);

  const ambil = useCallback((nama: string, muatan: M, tampil?: unknown) => {
    const ada = peta.current!.get(nama);
    // a send of this intent is on its way: the intent stays as it is (a racing second call must not unfreeze or change it)
    if (ada && (terbang.current || sedangDikirim.has(ada.kunci))) return { kunci: ada.kunci, muatan: ada.muatan };
    // a frozen intent sends what it sent before, in the store it was made in, whatever the form says now.
    // A kept key that is not frozen belongs to the store it was made in: another store starts a new intent.
    const n: Niat = ada?.tidakPasti ? ada
      : ada && ada.toko === toko ? { toko, kunci: ada.kunci, muatan, tidakPasti: false, tampil: tampil ?? ada.tampil }
        : { toko, kunci: kunciBaru(), muatan, tidakPasti: false, tampil };
    peta.current!.set(nama, n);
    // kept before the request goes out, so a tab closed while it is on its way is covered
    tulisSimpan(nama, n);
    return { kunci: n.kunci, muatan: n.muatan };
  }, [tulisSimpan, toko]);

  const tandai = useCallback((nama: string, tidakPasti: boolean) => {
    const n = peta.current!.get(nama);
    if (n) n.tidakPasti = tidakPasti;
    sinkron();
    segarkan();
  }, [segarkan, sinkron]);

  /** [rev 3.56] The ok of this intent is known: with `tutupSetelahOk` its name is closed now, while `jaga` still holds everything off. */
  const tutupNiat = useCallback((nama: string) => { if (tutupSetelahOk) tutup.current.add(nama); }, [tutupSetelahOk]);
  const bukaLagi = useCallback((nama: string) => { if (tutup.current.delete(nama)) segarkan(); }, [segarkan]);

  /** Keep an ok answer (or, `simpanTolak`, a refusal) that landed after the screen was left as a finished result (decision 281), but only while the copy
   *  under this name is still this intent's (a newer intent keeps its own). Whether it could be kept. */
  const simpanSelesai = useCallback((nama: string, n: Niat, jawaban: Jawaban, hanyaBeku = false): boolean => {
    const k = kunciSimpan(nama);
    if (!k) return false;
    try {
      let ada: Simpanan | null = null;
      try { ada = JSON.parse(sessionStorage.getItem(k) ?? "null") as Simpanan | null; } catch { /* unreadable: replaced */ }
      if (ada !== null && ada.kunci !== n.kunci) return false;
      // `hanyaBeku` (a late Periksa): only while this key's frozen copy still waits; a reopened screen that settled it
      // meanwhile removed it, and writing it back would show (print) the result a second time
      // [rev 3.56] (a kept refusal of this key was not shown yet: the ok found now is the truth and replaces it)
      if (hanyaBeku && (ada === null || (ada.selesai && !ada.tolak))) return false;
      const x: Simpanan = { toko: n.toko, kunci: n.kunci, tampil: n.tampil, selesai: true, ...(jawaban.ok ? {} : { tolak: true as const }), jawaban };
      sessionStorage.setItem(k, JSON.stringify(x));
      return true;
    } catch { return false; /* storage refused: the answer is then not kept (the same key still answers "Periksa") */ }
  }, [kunciSimpan]);

  /** [rev 3.56] The kept refusal of this very key becomes the frozen copy of the intent again. */
  const bekukanLagi = useCallback((nama: string, n: Niat) => {
    const k = kunciSimpan(nama);
    if (!k) return;
    try {
      const ada = JSON.parse(sessionStorage.getItem(k) ?? "null") as Simpanan | null;
      if (ada?.tolak && ada.kunci === n.kunci) tulisSimpan(nama, n);
    } catch { /* an unreadable copy stays as it is */ }
  }, [kunciSimpan, tulisSimpan]);

  const kirimNiat = useCallback(async <T,>(nama: string, aksi: Aksi): Promise<HasilTulis<T>> => {
    const n = peta.current!.get(nama);
    if (!n || tutup.current.has(nama)) return { jenis: "sibuk" };
    const kunci = n.kunci;
    // another screen (a left one that is still resending) may be sending this very key
    if (sedangDikirim.has(kunci)) return { jenis: "sibuk" };
    const h = await jaga(async () => {
      // [rev 3.56] this screen was opened again while its left instance was still sending, and that send was refused: the kept refusal
      // is no longer the last word once the request goes out again, so the copy is a frozen intent until the new answer is there
      if (simpanTolak) bekukanLagi(nama, n);
      ubahDikirim(kunci, 1);
      try {
        const x = await kirim<T>(aksi, n.toko, kunci, n.muatan);
        if (x.jenis === "jawaban" && x.jawaban.ok) tutupNiat(nama);
        return x;
      } finally {
        ubahDikirim(kunci, -1);
      }
    }, nama);
    if (h === "sibuk") return { jenis: "sibuk" };
    if (h.jenis === "jawaban" && !h.jawaban.ok && h.jawaban.kode === "KUNCI_SUDAH_DIPAKAI") {
      // the key is already used by another payload: an earlier try of this intent may have arrived, so this is not
      // a refusal that wrote nothing. Frozen, the copy kept: Periksa settles it
      n.tidakPasti = true;
      sinkron();
      segarkan();
      return { jenis: "periksa", kunciDipakai: true };
    }
    if (h.jenis === "jawaban") {
      n.tidakPasti = false;
      sinkron();
      if ((h.jawaban.ok || simpanTolak) && simpan && !terpasang.current) {
        // decision 281: no screen of this instance is there to show the ok answer (or the refusal): keep it as a finished result
        if (!simpanSelesai(nama, n, h.jawaban)) hapusSimpan(nama, kunci);
      } else {
        // a definite answer (ok or a refusal, which wrote nothing): nothing is left to restore
        hapusSimpan(nama, kunci);
      }
      // an ok that lands after the screen was left is not for whoever is on screen now: the finished copy (if it could be
      // kept) is shown once when the screen is opened again, so the left instance must neither print nor navigate
      if (h.jawaban.ok && !terpasang.current) return { jenis: "tertunda" };
      // 6.3 rule 4: an `ulangan` answer is the original one and counts as ok
      return h.jawaban.ok ? { jenis: "ok", jawaban: h.jawaban } : { jenis: "tolak", jawaban: h.jawaban };
    }
    // every other end leaves the outcome unknown: an earlier try may have arrived before the sign-in was asked for
    // again, so the intent stays frozen with its copy; the screen may also tell the user to sign in again
    n.tidakPasti = true;
    sinkron();
    segarkan();
    return h.jenis === "periksa" ? { jenis: "periksa" } : { jenis: "masuk_ulang" };
  }, [jaga, kirim, hapusSimpan, simpan, simpanTolak, simpanSelesai, bekukanLagi, tutupNiat, sinkron, segarkan]);

  const tulis = useCallback(async <T,>(nama: string, aksi: Aksi, muatan: M, tampil?: unknown): Promise<HasilTulis<T>> => {
    // a left screen makes no new intent either: it would be kept and come back frozen, though it was never sent
    if (!terpasang.current || tutup.current.has(nama)) return { jenis: "sibuk" };
    ambil(nama, muatan, tampil);
    return kirimNiat<T>(nama, aksi);
  }, [ambil, kirimNiat]);

  const periksa = useCallback(async (nama: string): Promise<Jawaban | null | "sibuk"> => {
    if (tutup.current.has(nama)) return "sibuk";
    const n = peta.current!.get(nama);
    if (!n) return null;
    const kunci = n.kunci;
    if (sedangDikirim.has(kunci)) return "sibuk";
    // under `jaga`: a check that reads "nothing yet" must not outlive a send that lands meanwhile
    const j = await jaga(async () => {
      const slip = await adapter.jawabanAksi(n.toko, kunci);
      // only an ok answer proves the request arrived: the key is kept after a refusal, so the history may hold the
      // refusal of an older payload (Kasir.tsx: periksaNota)
      const ok = slip.map((x) => x.jawaban as Jawaban | null).find((x) => x && typeof x === "object" && x.ok === true) ?? null;
      if (ok) tutupNiat(nama);
      return ok;
    }, nama);
    // [rev 3.13 re-check 3] a check that finds the ok after the screen was left is not for whoever is on screen now (no
    // print, no navigation): with `simpan` the ok is kept as a finished result, shown once when the screen is opened again
    // (the intent's frozen copy is replaced by it); the left caller gets "sibuk", which every caller ignores
    if (j && j !== "sibuk" && !terpasang.current) {
      n.tidakPasti = false;
      if (simpan) simpanSelesai(nama, n, j, true);
      sinkron();
      return "sibuk";
    }
    return j;
  }, [adapter, jaga, simpan, simpanSelesai, tutupNiat, sinkron]);

  const selesai = useCallback((nama: string) => {
    const n = peta.current!.get(nama);
    peta.current!.delete(nama);
    // a left screen's own end must not erase the finished result kept for the next one
    hapusSimpan(nama, n?.kunci, !terpasang.current);
    if (sampaiBersih && tutup.current.has(nama)) { menungguBersih.current.add(nama); setBersih((x) => x + 1); }
    sinkron();
    segarkan();
  }, [segarkan, hapusSimpan, sinkron, sampaiBersih]);

  const hasilTertunda = useCallback((nama: string): { jawaban: unknown; tampil: unknown; tolak?: true } | null => {
    const k = kunciSimpan(nama);
    if (!k) return null;
    try {
      const x = JSON.parse(sessionStorage.getItem(k) ?? "null") as Simpanan | null;
      return x && x.selesai === true && x.jawaban && typeof x.jawaban === "object" ? { jawaban: x.jawaban, tampil: x.tampil, ...(x.tolak ? { tolak: true as const } : {}) } : null;
    } catch { return null; }
  }, [kunciSimpan]);
  const buangHasilTertunda = useCallback((nama: string) => {
    const k = kunciSimpan(nama);
    if (!k) return;
    try {
      const x = JSON.parse(sessionStorage.getItem(k) ?? "null") as Simpanan | null;
      if (x?.selesai === true) sessionStorage.removeItem(k);
    } catch { /* nothing to remove */ }
  }, [kunciSimpan]);

  return {
    sibuk,
    tidakPasti: (nama) => peta.current!.get(nama)?.tidakPasti === true,
    tertahan: (nama) => {
      const n = peta.current!.get(nama);
      return n ? { kunci: n.kunci, muatan: n.muatan } : null;
    },
    tampilnya: (nama) => peta.current!.get(nama)?.tampil,
    tokoNiat: (nama) => peta.current!.get(nama)?.toko ?? null,
    hasilTertunda, buangHasilTertunda,
    tertutup: (nama) => tutup.current.has(nama), tutup: tutupNiat, bukaLagi,
    ambil, tandai, jaga, tulis, ulang: kirimNiat, periksa, selesai,
  };
}
