// [rev 3.49] (decisions 343-347) The office expenses ("Biaya", 8.4): the types and mapping of the reads BiayaKantor (VBiaya) and
// KategoriBiayaToko, class admin (the owner, the admin where admin_penuh). Display and payloads of the Biaya screen are built on these.
// Money is whole rupiah; Int64 columns arrive as strings or numbers.
import { normalUuid } from "@pos/kontrak";
import type { Adapter } from "./adapter.ts";

type R = Record<string, unknown>;

/** One row of BiayaKantor: a 'biaya' or 'kas_keluar_lain' row on kas or rekening. `jumlah` is the expense (positive; negative on a
 *  cancellation row, which counts in its own period). A null category shows "Tanpa kategori". */
export interface BiayaKantorBaris {
  mutasiUangId: string;
  tanggal: string;
  waktu: string;
  tempat: "kas" | "rekening";
  jenis: string;
  jumlah: number;
  penerima: string | null;
  nomorBukti: string | null;
  catatan: string | null;
  dibuatOleh: string;
  persetujuanId: string | null;
  /** the newest category of the row (of the expense it cancels, on a cancellation); null: none or removed */
  kategoriBiayaId: string | null;
  kategoriBiaya: string | null;
  /** a cancellation of this row exists: its id, reason (its catatan) and date */
  dibatalkan: boolean;
  pembatalanId: string | null;
  alasanBatal: string | null;
  tanggalBatal: string | null;
  /** this row is itself a cancellation of `membalikMutasiId` */
  pembatalan: boolean;
  membalikMutasiId: string | null;
}

/** One expense category of the store (KategoriBiayaToko), active or switched off. */
export interface KategoriBiaya {
  id: string;
  nama: string;
  urutan: number;
  aktif: boolean;
  diubahPada: string;
  diubahOleh: string;
}

/** The word of a missing category (spec 8.4). */
export const TANPA_KATEGORI = "Tanpa kategori";

const u = (v: unknown): string => String(normalUuid(v));
const uN = (v: unknown): string | null => (v === null || v === undefined ? null : u(v));
const uang = (v: unknown): number => (v === null || v === undefined || v === "" ? 0 : Number(v));
const teks = (v: unknown): string => (v === null || v === undefined ? "" : String(v));
const teksN = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));

export function keBiayaKantor(r: R): BiayaKantorBaris {
  return {
    mutasiUangId: u(r.mutasiUangId), tanggal: teks(r.tanggal), waktu: teks(r.waktu), tempat: r.tempat === "rekening" ? "rekening" : "kas", jenis: teks(r.jenis),
    jumlah: uang(r.jumlah), penerima: teksN(r.penerima), nomorBukti: teksN(r.nomorBukti), catatan: teksN(r.catatan), dibuatOleh: teks(r.dibuatOleh),
    persetujuanId: uN(r.persetujuanId), kategoriBiayaId: uN(r.kategoriBiayaId), kategoriBiaya: teksN(r.kategoriBiaya), dibatalkan: r.dibatalkan === true,
    pembatalanId: uN(r.pembatalanId), alasanBatal: teksN(r.alasanBatal), tanggalBatal: teksN(r.tanggalBatal), pembatalan: r.pembatalan === true,
    membalikMutasiId: uN(r.membalikMutasiId),
  };
}

export function keKategoriBiaya(r: R): KategoriBiaya {
  return { id: u(r.id), nama: teks(r.nama), urutan: uang(r.urutan), aktif: r.aktif === true, diubahPada: teks(r.diubahPada), diubahOleh: teks(r.diubahOleh) };
}

// ---- the "Catat biaya" form and its payload (catat_biaya) ----
export type TempatBiaya = "kas" | "rekening";
export const TEMPAT_BIAYA: readonly TempatBiaya[] = ["kas", "rekening"];

export interface FormBiaya {
  tempat: TempatBiaya;
  kategoriBiayaId: string;
  jumlah: number;
  penerima: string;
  nomorBukti: string;
  catatan: string;
}

/** A new form: from the office cash, the first active category (the list is in the store's order). */
export const formBiayaKosong = (kategori: readonly KategoriBiaya[]): FormBiaya => ({
  tempat: "kas", kategoriBiayaId: kategori.find((k) => k.aktif)?.id ?? "", jumlah: 0, penerima: "", nomorBukti: "", catatan: "",
});

export type HasilMuatan = { ok: true; muatan: Record<string, unknown> } | { ok: false; pesan: string };
/** catat_biaya {versi, tempat, kategori_biaya_id, jumlah, penerima | null, nomor_bukti | null, catatan | null} (an empty text is null). No
 *  persetujuan_id: an admin's approval is added to this very payload after the owner approved it (its rincian is this payload without versi). */
export function muatanBiaya(f: FormBiaya): HasilMuatan {
  if (!f.kategoriBiayaId) return { ok: false, pesan: "Pilih kategori." };
  if (!(f.jumlah > 0)) return { ok: false, pesan: "Isi jumlahnya." };
  return {
    ok: true,
    muatan: { versi: 1, tempat: f.tempat, kategori_biaya_id: f.kategoriBiayaId, jumlah: f.jumlah, penerima: f.penerima.trim() || null,
      nomor_bukti: f.nomorBukti.trim() || null, catatan: f.catatan.trim() || null },
  };
}

/** The database's answer to an admin's expense above the store's free limit sent without an approval (0470: MUATAN_TIDAK_VALID
 *  {kolom: 'persetujuan_id', batas, jumlah}): the screen asks the owner's approval of kind 'biaya' then. */
export function perluPersetujuanBiaya(j: { kode?: string | null; rincian?: Record<string, unknown> | null }): boolean {
  return j.kode === "MUATAN_TIDAK_VALID" && j.rincian?.kolom === "persetujuan_id";
}

/** The sum of expense rows (a cancellation counts as a minus). */
export const totalBiaya = (baris: readonly Pick<BiayaKantorBaris, "jumlah">[]): number => baris.reduce((a, b) => a + b.jumlah, 0);

// ---- the paged list read ----
export const HALAMAN_BIAYA = 500;
export const HALAMAN_BIAYA_MAKS = 4;

/** Every expense row of a date range, page by page; `terpotong` when the last allowed page was full. A row already seen on an earlier page
 *  (the list shifted between two reads) is dropped, so no row shows (or counts) twice. */
export async function bacaBiayaKantor(adapter: Pick<Adapter, "biayaKantor">, toko: string, dari: string, sampai: string): Promise<{ baris: BiayaKantorBaris[]; terpotong: boolean }> {
  const baris: BiayaKantorBaris[] = [];
  const dilihat = new Set<string>();
  let lewati = 0;
  for (let i = 0; i < HALAMAN_BIAYA_MAKS; i++) {
    const h = await adapter.biayaKantor(toko, dari, sampai, HALAMAN_BIAYA, lewati);
    lewati += h.length;
    for (const r of h) {
      if (dilihat.has(r.mutasiUangId)) continue;
      dilihat.add(r.mutasiUangId);
      baris.push(r);
    }
    if (h.length < HALAMAN_BIAYA) return { baris, terpotong: false };
  }
  return { baris, terpotong: true };
}
