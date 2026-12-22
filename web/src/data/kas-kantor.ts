// [rev 3.49] (decisions 337-342) "Kas kantor" (8.4): the store's office cash, apart from the till drawer. The types and mapping of the
// reads SaldoKasKantor and MutasiKasKantor (class admin: the owner, the admin where admin_penuh), the words of the money places and of a
// transfer's two sides, the owner's "Pindah uang" form and its payload (pindah_uang), and the paged ledger read. Pure functions apart from
// the read; nothing here reads a clock. Money is whole rupiah; Int64 columns arrive as strings or numbers. The database decides: the form
// check only stops an empty or impossible form at the device.
import { normalUuid } from "@pos/kontrak";
import type { Adapter } from "./adapter.ts";
import { LABEL_JENIS_KEUANGAN } from "./keuangan.ts";

type R = Record<string, unknown>;

/** A money place (2.3.22): the till drawer, the office cash, the bank account. */
export type TempatUang = "laci" | "kas" | "rekening";
export const TEMPAT_UANG: readonly TempatUang[] = ["laci", "kas", "rekening"];
/** The place labels everywhere a place is shown or chosen (spec 8.4 [rev 3.49], exactly). */
export const LABEL_TEMPAT: Record<TempatUang, string> = { laci: "Laci", kas: "Kas kantor", rekening: "Rekening" };
export const adalahTempat = (x: unknown): x is TempatUang => x === "laci" || x === "kas" || x === "rekening";

/** VSaldoKas through SaldoKasKantor: the office cash balance (the same sum the actions check), the number of kas rows and the newest one's time. */
export interface SaldoKasKantor {
  tokoId: string;
  saldo: number;
  jumlahBaris: number;
  terakhir: string | null;
}

/** One kas row of MutasiKasKantor (`jumlah` signed as stored): a transfer's header (its other side is the place that is not kas), a supplier payment's reference and supplier. */
export interface MutasiKasKantorBaris {
  id: string;
  jenis: string;
  jumlah: number;
  tanggal: string;
  waktu: string;
  catatan: string | null;
  dibuatOleh: string;
  pindahUang: { id: string; dari: TempatUang; ke: TempatUang } | null;
  pembayaranSupplier: { id: string; referensi: string | null; supplierNama: string } | null;
}

const u = (v: unknown): string => String(normalUuid(v));
const uang = (v: unknown): number => (v === null || v === undefined || v === "" ? 0 : Number(v));
const teksN = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));
const tempat = (v: unknown): TempatUang => (adalahTempat(v) ? v : "kas");

/** The one row of the read; a store without kas rows still has its row (saldo 0), and none at all reads as 0. */
export function keSaldoKasKantor(r: R | undefined, toko: string): SaldoKasKantor {
  if (!r) return { tokoId: toko, saldo: 0, jumlahBaris: 0, terakhir: null };
  return { tokoId: r.tokoId ? u(r.tokoId) : toko, saldo: uang(r.saldo), jumlahBaris: uang(r.jumlahBaris), terakhir: teksN(r.terakhir) };
}

export function keMutasiKasKantor(r: R): MutasiKasKantorBaris {
  const p = (r.pindahUang ?? null) as R | null;
  const b = (r.pembayaranSupplier ?? null) as R | null;
  return {
    id: u(r.id), jenis: String(r.jenis ?? ""), jumlah: uang(r.jumlah), tanggal: String(r.tanggal ?? ""), waktu: String(r.waktu ?? ""),
    catatan: teksN(r.catatan), dibuatOleh: String(r.dibuatOleh ?? ""),
    pindahUang: p ? { id: u(p.id), dari: tempat(p.dari), ke: tempat(p.ke) } : null,
    pembayaranSupplier: b ? { id: u(b.id), referensi: teksN(b.referensi), supplierNama: String(((b.supplier ?? null) as R | null)?.nama ?? "") } : null,
  };
}

/** A transfer row on the laci or rekening side (Kas harian, the session, the closing paper): minus went to the office cash, plus came from it. */
export const labelPindahLaci = (jumlah: number): string => (jumlah < 0 ? "Pindah ke kas kantor" : "Pindah dari kas kantor");

/**
 * The label of a kas row in the ledger. A transfer names its other side (spec 8.4: "Pindah dari laci", "Pindah ke laci", "Pindah dari
 * rekening", "Pindah ke rekening"); the owner's money kinds their words; a plus 'biaya' row is an expense's cancellation (batalkan_biaya),
 * a plus 'gaji' row a paid slip's (batalkan_slip_gaji), a plus 'komisi_dibayar' row a commission payment's (batalkan_bayar_komisi).
 */
export function labelMutasiKas(m: Pick<MutasiKasKantorBaris, "jenis" | "jumlah" | "pindahUang">): string {
  if (m.jenis === "pindah") {
    const lain = m.pindahUang ? (m.pindahUang.dari === "kas" ? m.pindahUang.ke : m.pindahUang.dari) : null;
    if (lain === "laci" || lain === "rekening") return `${m.jumlah < 0 ? "Pindah ke" : "Pindah dari"} ${lain}`;
    return "Pindah";
  }
  if (m.jenis === "biaya") return m.jumlah > 0 ? "Pembatalan biaya" : "Biaya";
  if (m.jenis === "bayar_supplier") return m.jumlah > 0 ? "Pembatalan bayar supplier" : "Bayar supplier";
  // [rev 3.51] a salary payment; plus is a paid slip's cancellation (batalkan_slip_gaji)
  if (m.jenis === "gaji") return m.jumlah > 0 ? "Pembatalan gaji" : "Gaji";
  if (m.jenis === "komisi_dibayar" && m.jumlah > 0) return "Pembatalan komisi";
  return LABEL_JENIS_KEUANGAN[m.jenis] ?? m.jenis.replaceAll("_", " ");
}

/** What else a ledger row says: the supplier and reference of a payment, then the note. */
export function keteranganMutasiKas(m: Pick<MutasiKasKantorBaris, "catatan" | "pembayaranSupplier">): string {
  const b = m.pembayaranSupplier;
  const sup = b ? [b.supplierNama, b.referensi].filter(Boolean).join(" ") : "";
  return [sup, m.catatan ?? ""].filter(Boolean).join(" · ");
}

// ---- the owner's "Pindah uang" (pindah_uang) ----
export interface FormPindah {
  dari: TempatUang;
  ke: TempatUang;
  jumlah: number;
  catatan: string;
}

/** The places "Ke" offers for a "Dari": from the office cash to the drawer or the bank account; from either of those only to the office cash. */
export function pilihanKe(dari: TempatUang, laciBoleh: boolean): TempatUang[] {
  return dari === "kas" ? (laciBoleh ? ["laci", "rekening"] : ["rekening"]) : ["kas"];
}
/** The places "Dari" offers: the drawer only while a session is open (the database decides anyway: SESI_KAS_BELUM_DIBUKA). */
export const pilihanDari = (laciBoleh: boolean): TempatUang[] => (laciBoleh ? ["laci", "kas", "rekening"] : ["kas", "rekening"]);

/** A new form: money into the office cash from the drawer when it is open, else from the bank account. */
export const formPindahKosong = (laciBoleh: boolean): FormPindah => ({ dari: laciBoleh ? "laci" : "rekening", ke: "kas", jumlah: 0, catatan: "" });

/** Choosing "Dari" keeps "Ke" when it still fits, else takes the first place that does. */
export function ubahDari(f: FormPindah, dari: TempatUang, laciBoleh: boolean): FormPindah {
  const ke = pilihanKe(dari, laciBoleh);
  return { ...f, dari, ke: ke.includes(f.ke) ? f.ke : ke[0]! };
}

export type HasilPindah = { ok: true; muatan: Record<string, unknown> } | { ok: false; pesan: string };
/** pindah_uang {versi, dari, ke, jumlah, catatan | null}: one side the office cash, the two sides different, an amount (an empty note is null). */
export function muatanPindah(f: FormPindah): HasilPindah {
  if (f.dari === f.ke || (f.dari !== "kas" && f.ke !== "kas")) return { ok: false, pesan: "Salah satu sisi harus Kas kantor." };
  if (!(f.jumlah > 0)) return { ok: false, pesan: "Isi jumlahnya." };
  return { ok: true, muatan: { versi: 1, dari: f.dari, ke: f.ke, jumlah: f.jumlah, catatan: f.catatan.trim() || null } };
}

/** The label of a transfer for the banner and the answer: "Pindah uang Rp … dari Rekening ke Kas kantor" (display only). */
export const labelPindah = (f: Pick<FormPindah, "dari" | "ke">): string => `dari ${LABEL_TEMPAT[f.dari]} ke ${LABEL_TEMPAT[f.ke]}`;

// ---- the paged ledger read ----
/** A page of the read, and at most this many pages. */
export const HALAMAN_KAS = 500;
export const HALAMAN_KAS_MAKS = 4;

/** Every kas row of a date range, page by page; `terpotong` when the last allowed page was full. A row already seen on an earlier page
 *  (the list shifted between two reads) is dropped, so no row shows twice. */
export async function bacaMutasiKasKantor(adapter: Adapter, toko: string, dari: string, sampai: string): Promise<{ baris: MutasiKasKantorBaris[]; terpotong: boolean }> {
  const baris: MutasiKasKantorBaris[] = [];
  const dilihat = new Set<string>();
  let lewati = 0;
  for (let i = 0; i < HALAMAN_KAS_MAKS; i++) {
    const h = await adapter.mutasiKasKantor(toko, dari, sampai, HALAMAN_KAS, lewati);
    lewati += h.length;
    for (const r of h) {
      if (dilihat.has(r.id)) continue;
      dilihat.add(r.id);
      baris.push(r);
    }
    if (h.length < HALAMAN_KAS) return { baris, terpotong: false };
  }
  return { baris, terpotong: true };
}
