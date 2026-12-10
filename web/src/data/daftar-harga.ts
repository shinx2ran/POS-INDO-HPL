// The current price list as a file the item import (BarangImpor, barang-impor.ts) accepts unchanged: the template's two sheets with
// the headers and the column order the import checks (JUDUL_BARANG + Merek of templat-barang version 6, JUDUL_HARGA), filled from the
// device's copy of one store's catalogue, one row per selling unit. The owner changes prices in the file and loads it through
// "Impor barang", which saves only the prices that changed. [Builder decision]
//   * Only what the import needs to recognise an item is written on Barang (code, name, category, owner store, base unit, brand): every
//     other cell stays empty, and an empty cell keeps the stored value on import.
//   * Harga modal (cost) is never written: the column and its header are there, the cells empty (the import never sends it).
//   * Only active units of active items with a Standar price: the import refuses a row without one, and an item without a unit row.
//   * Prices and Isi are plain numeric cells (General format, whole rupiah, no dots or thousands marks).
import type { BarisKatalog } from "./jenis.ts";
import { JUDUL_BARANG, JUDUL_HARGA, JUDUL_MEREK, kodeTokoDariLabel, LEMBAR_BARANG, LEMBAR_HARGA } from "./barang-impor.ts";
import { type JenisKolom, type LembarXlsx, type SelTulis } from "./xlsx-tulis.ts";

/** The label the template's column E uses for a store kode (the inverse of kodeTokoDariLabel). */
export function labelToko(kode: string): string | null {
  const label = kode === "CV" ? "CV" : kode === "TOKO2" ? "Toko kedua" : null;
  return label !== null && kodeTokoDariLabel(label) === kode ? label : null;
}

/** A decimal text without trailing zeros ("12.000" -> "12", "0.50" -> "0.5"). */
const tanpaNol = (t: string): string => (t.includes(".") ? t.replace(/0+$/, "").replace(/\.$/, "") : t);

const rupiahTeks = (n: number): string => {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`Harga tidak sah: ${n}`);
  return String(n);
};

export interface DaftarHarga {
  lembar: LembarXlsx[];
  /** items and units written */
  barang: number;
  satuan: number;
  /** active units left out because they have no Standar price (the import would refuse their rows) */
  tanpaHarga: number;
  /** items written whose code starts with CONTOH: the import treats those as example rows and skips them */
  contoh: number;
}

/** The two sheets of `baris` (the rows of one store's copy; units of other stores must not be in it). Throws for a store the template does not know. */
export function buatDaftarHarga(baris: readonly BarisKatalog[], tokoKode: string): DaftarHarga {
  const label = labelToko(tokoKode);
  if (label === null) throw new Error(`Toko ${tokoKode} tidak ada di templat barang`);
  const urut = [...baris].filter((b) => b.aktif).sort((a, b) => a.kode.toLowerCase().localeCompare(b.kode.toLowerCase()) || a.urutan - b.urutan);
  const unit = urut.filter((b) => b.hargaStandar !== null);
  const tanpaHarga = urut.length - unit.length;
  const barangRows: SelTulis[][] = [];
  const hargaRows: SelTulis[][] = [];
  const sudah = new Set<string>();
  for (const b of unit) {
    if (!sudah.has(b.barangId)) {
      sudah.add(b.barangId);
      // A kode, B nama, C Toqoo ID, D kategori, E toko, F satuan dasar, G..M empty, N merek
      barangRows.push([b.kode, b.nama, null, b.kategori, label, b.satuanDasar, null, null, null, null, null, null, null, b.merek ?? null]);
    }
    hargaRows.push([
      b.kode, b.satuan, tanpaNol(b.isi),
      rupiahTeks(b.hargaStandar!), b.hargaTukang === null ? null : rupiahTeks(b.hargaTukang), b.hargaLangganan === null ? null : rupiahTeks(b.hargaLangganan),
      null, null,
    ]);
  }
  const jenisBarang: JenisKolom[] = JUDUL_BARANG.map(() => "teks");
  const jenisHarga: JenisKolom[] = ["teks", "teks", "qty", "qty", "qty", "qty", "teks", "teks"];
  return {
    lembar: [
      { nama: LEMBAR_BARANG, kolom: [...JUDUL_BARANG, JUDUL_MEREK].map((judul, i) => ({ judul, jenis: jenisBarang[i] ?? "teks", lebar: i === 1 ? 40 : 18 })), baris: barangRows },
      { nama: LEMBAR_HARGA, kolom: JUDUL_HARGA.map((judul, i) => ({ judul, jenis: jenisHarga[i]!, lebar: i === 0 || i === 1 ? 20 : 18 })), baris: hargaRows },
    ],
    barang: barangRows.length,
    satuan: hargaRows.length,
    tanpaHarga,
    contoh: barangRows.filter((r) => String(r[0]).toUpperCase().startsWith("CONTOH")).length,
  };
}

/** daftar-harga-<kode toko>-<tanggal WIB>.xlsx */
export function namaDaftarHarga(tokoKode: string, tanggal: string): string {
  return `daftar-harga-${tokoKode.replace(/[^A-Za-z0-9-]+/g, "")}-${tanggal}.xlsx`;
}
