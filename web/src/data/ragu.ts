// [rev 3.56] The sale in doubt (6.3 rules 1 and 2): one record per save of the till (simpan_nota, simpan_keranjang, simpan_nota_kertas,
// koreksi_nota), written to localStorage BEFORE its first send and removed only at a definite answer, so a reload, a power cut, a closed window
// or a sign-out does not forget a nota that may be in the books. Kasir opens blocked while there is one ("Periksa nota ini", same key). It is
// keyed by the signed-in user and the request key: another user never sees it, and two tabs of one user do not overwrite each other.
// It holds the request as sent and a two-number summary; never a PIN or a password.
import type { Aksi } from "@pos/kontrak";
import { BATAS_KIRIM_BAWAAN } from "./kirim.ts";

const AWALAN = "pos:ragu:";
export const AKSI_RAGU = ["simpan_nota", "simpan_keranjang", "simpan_nota_kertas", "koreksi_nota"] as const satisfies readonly Aksi[];
export type AksiRagu = (typeof AKSI_RAGU)[number];

export interface NotaRagu {
  aksi: AksiRagu;
  /** the envelope's store: a resend under another one would be KUNCI_SUDAH_DIPAKAI, not a replay */
  toko: string;
  /** the stores "Periksa nota ini" reads */
  tokos: string[];
  kunci: string;
  muatan: Record<string, unknown>;
  /** the cart in short, for the message: its number of lines and its total */
  baris: number;
  total: number;
  /** when this request was first sent (ISO) */
  waktu: string;
  /**
   * [rev 3.56] Until when a send of it may be under way (ISO): written by the sending page at the start of a send, taken back when that send ended with
   * the record still there. A page that went away during a send leaves it, so Periksa elsewhere does not say "not saved" too early. Absent: none.
   */
  sampai?: string;
}

/** Said by every Keluar while `adaRagu` is true, before it signs out. */
export const PESAN_KELUAR_RAGU = "Masih ada nota yang hasil simpannya belum diketahui. Periksa dulu sebelum keluar.";

const nama = (uid: string, kunci: string) => `${AWALAN}${uid}:${kunci}`;

function baca(teks: string | null): NotaRagu | null {
  try {
    const x = JSON.parse(teks ?? "null") as Partial<NotaRagu> | null;
    if (!x || !AKSI_RAGU.some((a) => a === x.aksi) || typeof x.toko !== "string" || typeof x.kunci !== "string" || !x.muatan || typeof x.muatan !== "object") return null;
    const tokos = Array.isArray(x.tokos) ? x.tokos.filter((t): t is string => typeof t === "string") : [];
    return {
      aksi: x.aksi!, toko: x.toko, tokos: tokos.length ? tokos : [x.toko], kunci: x.kunci, muatan: x.muatan,
      baris: Number(x.baris) || 0, total: Number(x.total) || 0, waktu: typeof x.waktu === "string" ? x.waktu : "",
      ...(typeof x.sampai === "string" ? { sampai: x.sampai } : {}),
    };
  } catch {
    return null;
  }
}

/** The sales in doubt of this user on this device, the oldest first. */
export function daftarRagu(uid: string): NotaRagu[] {
  const hasil: NotaRagu[] = [];
  if (!uid) return hasil;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      const r = k?.startsWith(nama(uid, "")) ? baca(localStorage.getItem(k)) : null;
      if (r) hasil.push(r);
    }
  } catch { /* no storage: nothing was kept */ }
  return hasil.sort((a, b) => (a.waktu < b.waktu ? -1 : a.waktu > b.waktu ? 1 : 0));
}

/** Whether this user has a sale whose outcome is unknown on this device (also one being sent right now): Keluar asks first. */
export const adaRagu = (uid: string | null | undefined): boolean => !!uid && daftarRagu(uid).length > 0;

const pendengar = new Set<() => void>();
/** Tells when a record goes, and when another tab writes or drops one. */
export function dengarRagu(f: () => void): () => void {
  const lain = (e: StorageEvent) => { if (e.key === null || e.key.startsWith(AWALAN)) f(); };
  pendengar.add(f);
  window.addEventListener("storage", lain);
  return () => { pendengar.delete(f); window.removeEventListener("storage", lain); };
}

/** [rev 3.56] The record of one key, or null. */
export function raguKunci(uid: string, kunci: string): NotaRagu | null {
  try { return baca(localStorage.getItem(nama(uid, kunci))); } catch { return null; }
}

/** [rev 3.56] The same request: action, store and payload (what the database holds a key to). */
export const samaKiriman = (a: NotaRagu, b: NotaRagu): boolean => a.aksi === b.aksi && a.toko === b.toko && JSON.stringify(a.muatan) === JSON.stringify(b.muatan);

/** [rev 3.56] The time to write in a record at the start of a send: the longest the whole send can take from now. */
export const sampaiKirim = (): string => new Date(Date.now() + BATAS_KIRIM_BAWAAN).toISOString();
/** [rev 3.56] A send of this record may be under way. A time further away than any send takes comes from a clock that was put back since: it does not count. */
export function sedangDikirim(r: NotaRagu | null): boolean {
  const sisa = Date.parse(r?.sampai ?? "") - Date.now();
  return sisa > 0 && sisa <= BATAS_KIRIM_BAWAAN;
}

/**
 * Writes the record of a send; true = one was there already (an earlier send of this key is in doubt). The same request stays as it
 * was sent first (only `sampai` is the new send's). [rev 3.56] A cart changed after "Periksa nota ini" found nothing goes out under the same key while the record is still there:
 * the record becomes the cart as sent last (that is what "Kirim ulang" must send), with every store the key went to.
 */
export function catatRagu(uid: string, r: NotaRagu): boolean {
  if (!uid) return false;
  try {
    const lama = baca(localStorage.getItem(nama(uid, r.kunci)));
    localStorage.setItem(nama(uid, r.kunci), JSON.stringify(lama && samaKiriman(lama, r) ? { ...lama, sampai: r.sampai }
      : { ...r, tokos: [...new Set([...(lama?.tokos ?? []), ...r.tokos])].sort() }));
    return lama !== null;
  } catch { /* storage full or off: the sale itself goes on, as before */ }
  return false;
}

/**
 * [rev 3.56] The send that wrote `sampai` ended without settling the sale: its time goes (back to `lama`, that of a send begun before it elsewhere). A
 * record that went meanwhile (settled or released, by any page) stays gone, and the time of a later send of another page stays.
 */
export function akhiriKirim(uid: string, kunci: string, sampai: string, lama: string | undefined): void {
  const r = raguKunci(uid, kunci);
  if (r?.sampai !== sampai) return;
  try { localStorage.setItem(nama(uid, kunci), JSON.stringify({ ...r, sampai: lama })); } catch { /* as catatRagu */ }
}

/** [rev 3.56] The record is again what it was before the press (`lama`, from raguKunci): the request was refused on the device and never sent, or the database refused it and `lama` is another request. */
export function kembalikanRagu(uid: string, kunci: string, lama: NotaRagu | null): void {
  if (!lama) return hapusRagu(uid, kunci);
  try { localStorage.setItem(nama(uid, kunci), JSON.stringify(lama)); } catch { /* as catatRagu */ }
}

/** The outcome of this key is known: its record goes. */
export function hapusRagu(uid: string, kunci: string): void {
  try {
    if (localStorage.getItem(nama(uid, kunci)) === null) return;
    localStorage.removeItem(nama(uid, kunci));
  } catch { return; }
  for (const f of [...pendengar]) f();
}
