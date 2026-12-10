// Test helper: customer-template workbooks (sheet "Pelanggan", and a "Piutang awal" sheet that must be ignored) built with the app's own writer,
// from invented rows. A row is an array of 19 cells A..S (a 20th, T, is the template's Cek cell).
import { JUDUL_PELANGGAN } from "../src/data/pelanggan-impor.ts";
import { type KolomXlsx, type SelTulis, tulisXlsx } from "../src/data/xlsx-tulis.ts";

export type Isi = string | number | null;
/** The letters of the 19 input columns, for `pel` below. */
export interface RowPelanggan {
  nama?: Isi; telepon?: Isi; alamat?: Isi; jenis?: Isi; orangBadan?: Isi; jenisIdentitas?: Isi; nomorIdentitas?: Isi; jenisNota?: Isi; komisi?: Isi;
  cvTingkat?: Isi; cvTempo?: Isi; cvLimit?: Isi; cvHari?: Isi; t2Tingkat?: Isi; t2Tempo?: Isi; t2Limit?: Isi; t2Hari?: Isi; catatan?: Isi;
  /** column T, the template's Cek (otomatis) */
  cek?: Isi;
}

const nilai = <T,>(o: T, k: keyof T, awal: Isi): Isi => (k in (o as object) ? ((o as Record<keyof T, Isi>)[k] ?? null) : awal);

/** A Pelanggan row: `kode` (column S) is given, the rest has the usual invented values; pass null to leave a cell empty. Always 20 cells (T is "OK"). */
export function pel(kode: Isi, o: RowPelanggan = {}): Isi[] {
  return [
    nilai(o, "nama", `Pelanggan Contoh ${kode}`), nilai(o, "telepon", null), nilai(o, "alamat", null), nilai(o, "jenis", "Langganan"), nilai(o, "orangBadan", "Orang pribadi"),
    nilai(o, "jenisIdentitas", null), nilai(o, "nomorIdentitas", null), nilai(o, "jenisNota", null), nilai(o, "komisi", null),
    nilai(o, "cvTingkat", null), nilai(o, "cvTempo", null), nilai(o, "cvLimit", null), nilai(o, "cvHari", null),
    nilai(o, "t2Tingkat", null), nilai(o, "t2Tempo", null), nilai(o, "t2Limit", null), nilai(o, "t2Hari", null),
    nilai(o, "catatan", null), kode, nilai(o, "cek", "OK"),
  ];
}

/**
 * The workbook. `judul`: the row 1 headers A..S (default: the template's). `angka`: the indexes of the columns written as number cells
 * (as Excel does for a limit or a phone typed without a leading apostrophe); every other cell is text. A number cell takes whole digits.
 */
export function berkasPelanggan(rows: Isi[][], opsi: { judul?: readonly string[]; judulT?: string; angka?: readonly number[]; tanpaLembar?: boolean } = {}): ArrayBuffer {
  const judul = opsi.judul ?? JUDUL_PELANGGAN;
  const angka = new Set(opsi.angka ?? []);
  const kolom: KolomXlsx[] = [...judul, opsi.judulT ?? "Cek (otomatis)"].map((j, i) => ({ judul: j, jenis: angka.has(i) ? "rupiah" : "teks" }));
  const ubah = (r: Isi[]): SelTulis[] => kolom.map((k, i) => (r[i] === null || r[i] === undefined ? null : k.jenis === "rupiah" ? BigInt(r[i]!) : String(r[i])));
  const lembar = [
    { nama: opsi.tanpaLembar ? "Lainnya" : "Pelanggan", kolom, baris: rows.map(ubah) },
    { nama: "Piutang awal", kolom: [{ judul: "Kode pelanggan", jenis: "teks" as const }], baris: [["CONTOH-P0001"]] },
  ];
  const b = tulisXlsx(lembar);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}
