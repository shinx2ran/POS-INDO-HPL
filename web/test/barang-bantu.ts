// Test helper: item-template workbooks (sheets "Barang", "Satuan & Harga", "Daftar") built with the app's own writer, from invented rows.
import { JUDUL_BARANG, JUDUL_HARGA, JUDUL_KEMBARAN, JUDUL_MEREK } from "../src/data/barang-impor.ts";

/** The headers of templat-barang version 6: version 5's thirteen and Merek in column N (the Cek column moves to O). */
export const JUDUL_BARANG_V6: readonly string[] = [...JUDUL_BARANG, JUDUL_MEREK];
/** The headers of templat-barang version 7: version 6's fourteen and Kembaran in column O (the Cek column moves to P). */
export const JUDUL_BARANG_V7: readonly string[] = [...JUDUL_BARANG_V6, JUDUL_KEMBARAN];
import { type KolomXlsx, type SelTulis, tulisXlsx } from "../src/data/xlsx-tulis.ts";

export type Isi = string | number | null;
export interface RowBarang { kode?: Isi; nama?: Isi; toqoo?: Isi; kategori?: Isi; toko?: Isi; dasar?: Isi; tebal?: Isi; ukuran?: Isi; volume?: Isi; stokMin?: Isi; supplier?: Isi; catatan?: Isi; pecahan?: Isi;
  /** a 14th cell (column N): the brand in a version 6 file, the Cek cell in a version 5 one (pass `judulBarang` to match) */ merek?: Isi;
  /** a 15th cell (column O): the twin code in a version 7 file (pass `judulBarang: JUDUL_BARANG_V7`; column N is then a cell too, empty unless `merek` is given) */ kembaran?: Isi }
export interface RowHarga { kode?: Isi; satuan?: Isi; isi?: Isi; standar?: Isi; tukang?: Isi; langganan?: Isi; modal?: Isi; catatan?: Isi }

const nilai = <T,>(o: T, k: keyof T, awal: Isi): Isi => (k in (o as object) ? ((o as Record<keyof T, Isi>)[k] ?? null) : awal);

/** A Barang row: `kode` and `nama` are given, the rest has the usual invented values; pass null to leave a cell empty. Column N only when `merek` is passed. */
export function barang(kode: string, o: RowBarang = {}): Isi[] {
  const m = "kembaran" in o ? [o.merek ?? null, o.kembaran ?? null] : "merek" in o ? [o.merek ?? null] : [];
  return [
    nilai({ kode, ...o }, "kode", kode), nilai(o, "nama", `Barang Contoh ${kode}`), nilai(o, "toqoo", null), nilai(o, "kategori", "HPL"), nilai(o, "toko", "CV"),
    nilai(o, "dasar", "lembar"), nilai(o, "tebal", null), nilai(o, "ukuran", null), nilai(o, "volume", null), nilai(o, "stokMin", null), nilai(o, "supplier", null),
    nilai(o, "catatan", null), nilai(o, "pecahan", null), ...m,
  ];
}
export function satuan(kode: string, satuan: string, o: RowHarga = {}): Isi[] {
  return [
    kode, satuan, nilai(o, "isi", "1"), nilai(o, "standar", "100000"), nilai(o, "tukang", null), nilai(o, "langganan", null), nilai(o, "modal", null), nilai(o, "catatan", null),
  ];
}

/**
 * The workbook. `angka`: the numeric columns (Tebal, Stok minimum, Isi, the prices) are written as number cells, as Excel does; else every
 * cell is text. Values are strings either way; a number column then needs a value its writer accepts (digits for rupiah, a quantity for the others).
 */
export function berkasBarang(rowsBarang: Isi[][], rowsHarga: Isi[][], opsi: { angka?: boolean; daftar?: boolean; judulBarang?: readonly string[] } = {}): ArrayBuffer {
  const k = (judul: string, jenis: KolomXlsx["jenis"] = "teks"): KolomXlsx => ({ judul, jenis });
  const angka = opsi.angka ?? false;
  const judulB = opsi.judulBarang ?? JUDUL_BARANG;
  // the formula column ends the header: after the 13 columns of version 5 it is N, after Merek (a version 6 file) it is O, after Kembaran (version 7) it is P
  const kolomB = [...judulB.map((j, i) => k(j, angka && i === 6 ? "qty" : angka && i === 9 ? "rupiah" : "teks")), k("Cek (otomatis)")];
  const kolomH = [...JUDUL_HARGA.map((j, i) => k(j, angka && i === 2 ? "qty" : angka && i >= 3 && i <= 6 ? "rupiah" : "teks")), k("Nama barang (otomatis)")];
  const ubah = (kolom: KolomXlsx[], r: Isi[]): SelTulis[] => r.map((v, i) => (v === null ? null : kolom[i]!.jenis === "rupiah" ? BigInt(v) : String(v)));
  const lembar = [
    { nama: "Barang", kolom: kolomB, baris: rowsBarang.map((r) => ubah(kolomB, r)) },
    { nama: "Satuan & Harga", kolom: kolomH, baris: rowsHarga.map((r) => ubah(kolomH, r)) },
  ];
  if (opsi.daftar) {
    lembar.push({
      nama: "Daftar", kolom: [k("Toko pemilik"), k("Kategori"), k("Satuan"), k("Ya/Tidak")],
      baris: [["CV", "HPL", "lembar", "Ya"], ["Toko kedua", "Lem", "dus", "Tidak"], [null, "Plywood", "kaleng", null], [null, null, "meter", null], [null, null, "batang", null]],
    });
  }
  const b = tulisXlsx(lembar);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}
