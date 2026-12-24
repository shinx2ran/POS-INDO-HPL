// [rev 3.56] The sale in doubt (6.3 rules 1 and 2): one record per save of the till (simpan_nota, simpan_keranjang, simpan_nota_kertas,
// koreksi_nota), written to localStorage BEFORE its first send and removed only at a definite answer, so a reload, a power cut, a closed window
// or a sign-out does not forget a nota that may be in the books. Kasir opens blocked while there is one ("Periksa nota ini", same key). It is
// keyed by the signed-in user and the request key: another user never sees it, and two tabs of one user do not overwrite each other.
// It holds the request as sent and a two-number summary; never a PIN or a password.
import type { Aksi } from "@pos/kontrak";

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

/**
 * Writes the record of a send; true = one was there already (an earlier send of this key is in doubt). The same request stays as it
 * was sent first. [rev 3.56] A cart changed after "Periksa nota ini" found nothing goes out under the same key while the record is still there:
 * the record becomes the cart as sent last (that is what "Kirim ulang" must send), with every store the key went to.
 */
export function catatRagu(uid: string, r: NotaRagu): boolean {
  if (!uid) return false;
  try {
    const lama = baca(localStorage.getItem(nama(uid, r.kunci)));
    const sama = !!lama && lama.aksi === r.aksi && lama.toko === r.toko && JSON.stringify(lama.muatan) === JSON.stringify(r.muatan);
    if (!sama) localStorage.setItem(nama(uid, r.kunci), JSON.stringify({ ...r, tokos: [...new Set([...(lama?.tokos ?? []), ...r.tokos])].sort() }));
    return lama !== null;
  } catch { /* storage full or off: the sale itself goes on, as before */ }
  return false;
}

/** [rev 3.56] The request was refused on the device and never sent: the record is again what it was before the press (`lama`, from raguKunci). */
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
