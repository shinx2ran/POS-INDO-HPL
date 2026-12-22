// Shared pieces of the report screens (spec 8.4), reused by every report: reading all pages of a query up to a
// cap, the Excel workbook of a table with its totals, and the A4 print switch.
import { type KolomXlsx, type LembarXlsx, type SelTulis, tulisXlsx } from "./xlsx-tulis.ts";

/** One page of a report read (8.2: the screens page a long report instead of asking for one huge answer). */
export const HALAMAN_LAPORAN = 1000;
/** More rows than this stop the read: the screen asks for a narrower period instead of showing a partial table. */
export const BATAS_BARIS_LAPORAN = 20_000;
/** The table on the screen shows this many rows; totals, Excel and print use all of them. */
export const BATAS_TAMPIL_LAPORAN = 1000;
export const PESAN_TERLALU_BANYAK = "Lebih dari 20.000 baris; persempit tanggal.";

export interface HasilMuat<T> {
  baris: T[];
  /** more than BATAS_BARIS_LAPORAN rows exist: `baris` is empty and nothing is shown */
  terlalu: boolean;
}

/** Read every page ($batas = 1000, $lewati steps) until a short page; stop past the cap (no partial table is returned). */
export async function muatSemua<T>(ambil: (batas: number, lewati: number) => Promise<T[]>): Promise<HasilMuat<T>> {
  const semua: T[] = [];
  for (;;) {
    const h = await ambil(HALAMAN_LAPORAN, semua.length);
    semua.push(...h);
    if (semua.length > BATAS_BARIS_LAPORAN) return { baris: [], terlalu: true };
    if (h.length < HALAMAN_LAPORAN) return { baris: semua, terlalu: false };
  }
}

/** A table column: what the screen shows and what the Excel sheet gets (the same value, typed). */
export interface KolomLap<T> {
  judul: string;
  jenis: KolomXlsx["jenis"];
  /** the exact value written to Excel (rupiah: bigint, qty: the view's text, tanggal: YYYY-MM-DD) */
  nilai: (r: T) => SelTulis;
  /** the text shown on the screen; default: the value in its kind's Indonesian format */
  tampil?: (r: T) => string;
  /** the value a sortable table sorts this column by, when it is not `nilai` (a period label sorts by its time key) */
  urut?: (r: T) => string | number | bigint | null;
  /** a CSS class of this cell on the screen only (a warning tint), not in Excel or print */
  kelas?: (r: T) => string;
  lebar?: number;
  /** left out of the screen table and the print while no loaded row has a value in it; the Excel file always has the column */
  sembunyiBilaKosong?: true;
}

export interface RingkasanLap {
  label: string;
  nilai: bigint;
  /** a plain count ("12"), not an amount of rupiah */
  hitungan?: boolean;
}

/** The value a sortable table sorts the column by: `urut`, else `nilai`. */
function nilaiUrut<T>(k: KolomLap<T>, r: T): string | number | bigint | null {
  return k.urut ? k.urut(r) : k.nilai(r);
}

/**
 * The rows in the order of a clicked column header (a stable sort; empty values last whichever way): numbers, bigints and quantities
 * by value, dates by their text (YYYY-MM-DD sorts in time order), other text with the Indonesian locale.
 */
export function urutkanBaris<T>(baris: readonly T[], k: KolomLap<T>, arah: "naik" | "turun"): T[] {
  const tanda = arah === "naik" ? 1 : -1;
  const angka = k.jenis === "rupiah" || k.jenis === "qty";
  const bandingNilai = (a: string | number | bigint, b: string | number | bigint): number => {
    if (angka || typeof a !== "string" || typeof b !== "string") {
      const x = typeof a === "bigint" ? a : typeof a === "string" ? Number(a) : a;
      const y = typeof b === "bigint" ? b : typeof b === "string" ? Number(b) : b;
      return x < y ? -1 : x > y ? 1 : 0;
    }
    return k.jenis === "tanggal" ? (a < b ? -1 : a > b ? 1 : 0) : a.localeCompare(b, "id");
  };
  return baris.map((r, i) => ({ r, i, v: nilaiUrut(k, r) })).sort((p, q) => {
    if (p.v === null || q.v === null) return p.v === q.v ? p.i - q.i : p.v === null ? 1 : -1;
    return tanda * bandingNilai(p.v, q.v) || p.i - q.i;
  }).map((x) => x.r);
}

/** The .xlsx of a loaded report: a sheet of the rows and, when there are totals or filters, a sheet "Ringkasan" (`keterangan`: the filters used). */
export function bukuXlsx<T>(namaLembar: string, kolom: KolomLap<T>[], baris: T[], ringkasan: RingkasanLap[], keterangan: string[] = []): Uint8Array {
  const lembar: LembarXlsx[] = [{
    nama: namaLembar,
    kolom: kolom.map((k) => ({ judul: k.judul, jenis: k.jenis, lebar: k.lebar })),
    baris: baris.map((r) => kolom.map((k) => k.nilai(r))),
  }];
  if (ringkasan.length || keterangan.length) {
    lembar.push({
      nama: "Ringkasan",
      kolom: [{ judul: "Keterangan", jenis: "teks", lebar: 50 }, { judul: "Nilai", jenis: "rupiah" }],
      baris: [...keterangan.map((k) => [k, null]), ...ringkasan.map((r) => [r.label, r.nilai])],
    });
  }
  return tulisXlsx(lembar);
}

/** laporan-penjualan_<toko kode>_<dari>_<sampai>.xlsx, with anything but letters, digits and - _ removed from the parts. */
export function namaBerkas(laporan: string, tokoKode: string, bagian: string[]): string {
  const bersih = (s: string) => s.replace(/[^A-Za-z0-9-]+/g, "").toLowerCase();
  return `laporan-${laporan}_${[bersih(tokoKode), ...bagian.map(bersih)].filter(Boolean).join("_")}.xlsx`;
}

/** Hand the bytes to the browser as a download. */
export function unduhBerkas(nama: string, isi: Uint8Array): void {
  const url = URL.createObjectURL(new Blob([isi as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nama;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const ID_GAYA_CETAK = "gaya-cetak-laporan";
export const KELAS_CETAK_LAPORAN = "cetak-laporan";
type Arah = "tegak" | "datar";

/**
 * The A4 report print is switched on only around a print: the class on <html> lets app.css show the header and
 * drop the 80 mm nota width, and a <style> adds the A4 @page (the nota's @page rule stays untouched, so the nota
 * print is as before). Called before print and undone after (also from the beforeprint/afterprint events).
 */
export function mulaiCetakLaporan(arah: Arah): void {
  document.documentElement.classList.add(KELAS_CETAK_LAPORAN);
  let g = document.getElementById(ID_GAYA_CETAK);
  if (!g) {
    g = document.createElement("style");
    g.id = ID_GAYA_CETAK;
    document.head.appendChild(g);
  }
  g.textContent = `@page { size: A4 ${arah === "datar" ? "landscape" : "portrait"}; margin: 12mm 10mm 14mm; `
    + `@bottom-right { content: "Halaman " counter(page) " dari " counter(pages); font-size: 9px; } }`;
}

export function selesaiCetakLaporan(): void {
  document.documentElement.classList.remove(KELAS_CETAK_LAPORAN);
  document.getElementById(ID_GAYA_CETAK)?.remove();
}
