// The answer envelope of every action (spec 4.2), the same on routes A, B and C.
import type { Aksi } from "./aksi.ts";

export interface Peringatan {
  kode: string;
  pesan: string;
  rincian: unknown;
}

export interface Jawaban<TData = unknown> {
  ok: boolean;
  /** "OK" or an Appendix A code */
  kode: string;
  /** PESAN_KODE[kode] (or the message of an unexpected error) */
  pesan: string;
  aksi: Aksi | string;
  kunci: string;
  /** true when this is the stored answer of an earlier identical request */
  ulangan: boolean;
  /** daftar_galat.id of a refusal or an error; null when ok */
  ref_galat: string | null;
  data: TData | null;
  rincian: Record<string, unknown> | null;
  peringatan: Peringatan[];
}

export type JawabanOk<TData> = Jawaban<TData> & { ok: true; data: TData };
export const jawabanOk = <TData>(j: Jawaban<TData>): j is JawabanOk<TData> => j.ok;

/** One note of an import report (4.5): a sheet row the import read but did not apply in full. */
export interface CatatanImpor {
  lembar?: string;
  baris: number;
  pesan: string;
}

/** data of impor_barang (4.5, 4.6): the report the import screen shows for one part. */
export interface DataImporBarang {
  laporan: {
    barang_baru: number;
    barang_diubah: number;
    satuan_baru: number;
    harga_baru: number;
    kode_toqoo_dipindah: { baris: number; kode_toqoo: string; dari_barang: string; dari_barang_id: string; ke_barang_id: string }[];
    /** Barang K names with no supplier yet: kept on the item and linked when that supplier is loaded (4.6) */
    supplier_belum_cocok: { baris: number; kode: string; nama: string }[];
    peringatan: CatatanImpor[];
  };
}

/** data of impor_pelanggan (4.5). */
export interface DataImporPelanggan {
  laporan: {
    pelanggan_baru: number;
    pelanggan_diubah: number;
    syarat_baru: number;
    syarat_diubah: number;
    diturunkan: { baris: number; kode: string; kolom: string; dari: string | boolean; ke: string | boolean }[];
    peringatan: CatatanImpor[];
  };
}
