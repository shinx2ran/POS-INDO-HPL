// [rev 3.49] (decisions 343-347) The office expenses ("Biaya", 8.4): the types and mapping of the reads BiayaKantor (VBiaya) and
// KategoriBiayaToko, class admin (the owner, the admin where admin_penuh). Display and payloads of the Biaya screen are built on these.
// Money is whole rupiah; Int64 columns arrive as strings or numbers.
import { normalUuid } from "@pos/kontrak";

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
