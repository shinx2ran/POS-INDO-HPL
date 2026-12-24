// The item master import (4.5 impor_barang) on the device: the template's two sheets "Barang" and "Satuan & Harga" are CHECKED here first
// (nothing is sent), the rows that are fine are grouped into parts, and each part is one impor_barang call. [Builder decision]
//   * The database decides (all or nothing per call, IMPOR_ADA_GALAT lists every bad row); this module only keeps a bad row out of a
//     part so one typo does not stop the other 1,999 items. Every rule below is the SQL's (_aksi_impor_barang 0420_aksi_master.sql,
//     _desimal_teks 0010_dasar.sql) or the template's own Cek rule, and a row it lets through that the database still refuses only
//     costs a refused part, never a wrong value: the cells go to the database as they are in the file.
//   * Cells are sent by column letter (a..m of Barang, a..f of Satuan & Harga) with the sheet row number in `baris`. [rev 3.19] Column N
//     (Merek) of Barang is read, and sent as key `n`, only when the header of column N says "Merek" (templat-barang version 6). In a version 5
//     file column N is "Cek (otomatis)", a formula column whose cells must never be taken for a brand: it is not read at all there.
//     [rev 3.28] Column O (Kembaran, the twin's item code in the other store) likewise: read, and sent as key `o`, only when the header of
//     column O says "Kembaran" (templat-barang version 7); in a version 6 file column O is "Cek (otomatis)" and is never read. Harga modal
//     (column G of Satuan & Harga) is NEVER sent (rev 3.4: the database refuses a row that carries it); Catatan (L, H) is read here for
//     the CONTOH marker only and is not sent.
//   * A part holds whole items (the Barang row with its own unit rows): a new item needs a unit row in the same call (4.5 "Size of a
//     call"), and a part is at most 200 KiB so it stays under the 256 KiB the envelope accepts. Parts are per store, in file order.
//   * Re-running the SAME file is safe (every rule of the action is a re-run rule: an empty cell keeps the stored value, a price row is
//     added only when the price differs, a unit only when missing), which is also what makes "Lanjutkan" after a break safe. An OLDER
//     file is not harmless: its prices differ from today's and are loaded as new prices. So the check also compares every price with
//     the device's copy of the catalogue (bandingkanHarga) and the screen makes the owner confirm the changes before "Muat".
//   * [rev 3.56] The Isi of a stored unit is compared too, and confirmed on its own: only then its row goes with `ubah_isi: true`
//     (tandaiUbahIsi); the database refuses another Isi without it (ISI_SATUAN_BERUBAH). A changed Satuan dasar changes what every unit of the
//     item means: it is listed for the same yes, and nothing extra is sent for it (the database takes it). Such an item is loaded only
//     with a good row for every stored unit (cekBarang; the database refuses it too), or a unit would keep an Isi of the old base unit.
//   * [rev 3.56] A price is above 0. A Harga Standar of 0 is a bad row; a 0 in Tukang or Langganan (how Toqoo may write "not set") is
//     never sent: the cell is left out as if it were empty, listed in `hargaNol`, and the owner confirms that before "Muat".
//   * The item file holds Toqoo's IDs (column C), not the items' names in Toqoo. With the optional second file, Toqoo's Laporan Stok
//     Aktual, the names of those IDs are sent too (`toqoo` rows), as calls of their own after every item part (spec 4.5 "Size of a
//     call"): the database sets a name only on an ID already stored. The opening load matches the count-day Toqoo sales by these names.
//     [rev 3.56] So a doubtful name is listed, never guessed (cocokkanToqoo), and so is an item that will have no name (ringkasNamaToqoo),
//     a name on two items of a store (namaToqooSama), and a stored ID that the file no longer has (idToqooMenempel): the database only adds or
//     moves an ID, it never takes one off. An ID kept as a number of 16 digits or more is never used (idAngkaTerpotong).
import { KODE_POLA } from "@pos/kontrak";
import type { BarisKatalog } from "./jenis.ts";
import { namaLembar, type Sel, type SelBaca, SelTandai } from "./xlsx.ts";

export const LEMBAR_BARANG = "Barang";
export const LEMBAR_HARGA = "Satuan & Harga";
export const LEMBAR_DAFTAR = "Daftar";

/** The headers of templat-barang version 5 (versions 6 and 7 add Merek at N and Kembaran at O), columns A.. of each sheet (row 1). */
export const JUDUL_BARANG = [
  "Kode barang", "Nama barang", "ID/Kode SKU Toqoo", "Kategori", "Toko pemilik", "Satuan dasar", "Tebal (mm)", "Ukuran lembar",
  "Volume per satuan dasar (m3)", "Stok minimum", "Supplier utama", "Catatan", "Boleh dijual pecahan",
] as const;
export const JUDUL_HARGA = [
  "Kode barang", "Satuan jual", "Isi (berapa satuan dasar)", "Harga Standar", "Harga Tukang", "Harga Langganan", "Harga modal", "Catatan",
] as const;

/** [rev 3.19] The header of column N of Barang in templat-barang version 6 (a version 5 file has "Cek (otomatis)" there). */
export const JUDUL_MEREK = "Merek";
/** [rev 3.19] Whether the Barang sheet (row 1 is the header) has the Merek column, by its header in column N and nothing else. */
export function adaKolomMerek(barang: readonly Baris[]): boolean {
  return rapi(barang[0]?.[13]) === rapi(JUDUL_MEREK);
}

/** [rev 3.28] The header of column O of Barang in templat-barang version 7 (a version 6 file has "Cek (otomatis)" there). */
export const JUDUL_KEMBARAN = "Kembaran";
/** [rev 3.28] Whether the Barang sheet (row 1 is the header) has the Kembaran column, by its header in column O and nothing else. */
export function adaKolomKembaran(barang: readonly Baris[]): boolean {
  return rapi(barang[0]?.[14]) === rapi(JUDUL_KEMBARAN);
}

/** A part is at most this many bytes of payload (spec 4.5 "Size of a call": 200 KiB under the envelope's 262,144). */
export const BATAS_BYTE_BAGIAN = 200 * 1024;
/** Tests make the parts small (and so many); the screen reads it when a file is checked. */
export const pengaturanImporBarang: { batasByte: number } = { batasByte: BATAS_BYTE_BAGIAN };

type Rec = Record<string, Sel>;
type Baris = readonly (SelBaca | undefined)[];

const huruf = (i: number) => String.fromCharCode(65 + i);
const rapi = (s: SelBaca | undefined) => String(s ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/** Row 1 must carry the template's headers: null when it does, else a sentence for the owner. */
export function periksaJudul(baris: readonly Baris[], judul: readonly string[], lembar: string): string | null {
  const kepala = baris[0] ?? [];
  for (let i = 0; i < judul.length; i++) {
    if (rapi(kepala[i]) !== rapi(judul[i])) {
      return `Lembar "${lembar}": kolom ${huruf(i)} harus berjudul "${judul[i]}" (ditemukan: "${String(kepala[i] ?? "").trim()}"). Pakai templat barang versi 7 (versi 5 dan 6 juga bisa), yang punya kolom "Boleh dijual pecahan" dan "Harga modal".`;
    }
  }
  return null;
}

// ---------------------------------------------------------------- cell readers (the SQL's)

/** _sel: a cell as text trimmed of spaces, tabs, line breaks and U+00A0; null when blank. */
export function sel(v: SelBaca | undefined): string | null {
  if (v === null || v === undefined) return null;
  const t = String(v).replace(/^[ \t\r\n ]+|[ \t\r\n ]+$/g, "");
  return t === "" ? null : t;
}

/**
 * _desimal_teks: the decimal in a number cell or a text cell (point or comma), at most `skala` decimals, min <= x <= maks; null when it is
 * not one. With skala 0 a text cell must be digits only ('350.000' is refused, never read as 350).
 */
export function desimalTeks(v: SelBaca | undefined, skala: number, min: number, maks: number): number | null {
  if (v === null || v === undefined || v instanceof SelTandai) return null;
  const t0 = String(v).replace(/^[  ]+|[  ]+$/g, "");
  if (skala === 0 && typeof v === "string" && !/^[0-9]{1,15}$/.test(t0)) return null;
  const t = t0.replaceAll(",", ".");
  if (!/^[0-9]{1,15}(\.[0-9]+)?$/.test(t)) return null;
  if ((t.split(".")[1] ?? "").replace(/0+$/, "").length > skala) return null;
  const n = Number(t);
  return n < min || n > maks ? null : n;
}

/** [rev 3.56] A Toqoo ID in a number cell of 16 digits or more: Excel keeps 15 digits and makes the rest 0, so it may be a neighbour's ID. */
const idAngkaTerpotong = (v: SelBaca | undefined): boolean => typeof v === "number" && v >= 1e15;

/** _ya_tidak: true for Ya, false for Tidak (without case), undefined for another word. */
const yaTidak = (t: string): boolean | undefined => (t.toLowerCase() === "ya" ? true : t.toLowerCase() === "tidak" ? false : undefined);

/**
 * The characters of the database's regex class \s as PostgreSQL 16 reads it (checked on the local cluster, locale C.UTF-8): tab, line
 * feeds, form feed, space, and the Unicode spaces U+1680, U+2000-U+2006, U+2008-U+200A, U+2028, U+2029, U+205F, U+3000. JavaScript's \s
 * also takes U+00A0, U+2007, U+202F and U+FEFF, which the database does NOT: a label with one of those inside is not "Toko kedua" there.
 */
const SPASI_BASIS_DATA = /[\t\n\v\f\r \u1680\u2000-\u2006\u2008-\u200a\u2028\u2029\u205f\u3000]+/g;

/** _kode_toko_label: "CV" -> CV, "Toko kedua" -> TOKO2 (without case, runs of the database's whitespace as one space). */
export function kodeTokoDariLabel(label: string): string | null {
  const x = label.replace(SPASI_BASIS_DATA, " ").toLowerCase();
  return x === "cv" ? "CV" : x === "toko kedua" ? "TOKO2" : null;
}

const MARKA_CONTOH = "CONTOH - hapus";
/** _contoh: a code or name that starts with CONTOH (without case), or a note holding the exact marker. */
const adalahContoh = (kode: string | null, nama: string | null, catatan: string | null) =>
  (kode ?? "").toUpperCase().startsWith("CONTOH") || (nama ?? "").toUpperCase().startsWith("CONTOH") || (catatan ?? "").includes(MARKA_CONTOH);

// ---------------------------------------------------------------- cells that are not plain values

/** What Excel shows for a formula that failed. A file can also cache one as plain text. */
const GALAT_EXCEL = new Set([
  "#N/A", "#REF!", "#VALUE!", "#DIV/0!", "#NAME?", "#NULL!", "#NUM!",
  "#SPILL!", "#CALC!", "#GETTING_DATA", "#FIELD!", "#BLOCKED!", "#CONNECT!", "#UNKNOWN!", "#BUSY!",
]);

/** Why a cell is refused when it is a formula error or a date (marked by bacaXlsx), or text that is an Excel error; null when it is neither. */
function sebabSel(v: SelBaca | undefined, harga: boolean): string | null {
  if (v instanceof SelTandai) return v.jenis === "galat" ? `Sel berisi galat rumus (${v.teks})` : harga ? "Sel harga berisi tanggal" : "Sel berisi tanggal";
  if (typeof v === "string") {
    const t = sel(v);
    if (t !== null && GALAT_EXCEL.has(t.toUpperCase())) return `Sel berisi galat rumus (${t})`;
  }
  return null;
}

/** The refusals of the cells of one row: `kolom` the indexes of the cells that are read, `hargaDari` the first index that is a price. */
function sebabBaris(mentah: Baris, kolom: readonly number[], hargaDari: number): { kolom: string; alasan: string }[] {
  const hasil: { kolom: string; alasan: string }[] = [];
  for (const i of kolom) {
    const a = sebabSel(mentah[i], i >= hargaDari);
    if (a) hasil.push({ kolom: huruf(i), alasan: a });
  }
  return hasil;
}
/** Barang A..K and M (L is Catatan, not sent), Satuan & Harga A..F (G is Harga modal, H Catatan: not sent). */
const KOLOM_BACA_BARANG = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12] as const;
const KOLOM_BACA_HARGA = [0, 1, 2, 3, 4, 5] as const;

// ---------------------------------------------------------------- the check

export interface MasalahBaris {
  lembar: typeof LEMBAR_BARANG | typeof LEMBAR_HARGA;
  /** the row number in the sheet (as Excel shows it) */
  baris: number;
  /** the column letter, or "" for a whole row */
  kolom: string;
  alasan: string;
  /** salah: the row itself is wrong; turunan: the row is fine but its item or unit is skipped; toko: the user is not pemilik of its store */
  jenis: "salah" | "turunan" | "toko";
}

/** One item with its units, as it goes to the database. */
export interface GrupItem {
  /** the store's kode (CV, TOKO2) */
  toko: string;
  kode: string;
  barang: Rec;
  satuan: Rec[];
  /** price cells held by the unit rows (Standar, Tukang, Langganan) */
  harga: number;
}

export interface RingkasToko {
  barang: number;
  satuan: number;
  harga: number;
}

export interface HasilCek {
  grup: GrupItem[];
  masalah: MasalahBaris[];
  /** rows of the examples (CONTOH) left out, as the template's Cek and the database refuse them */
  contoh: { barang: number; satuan: number };
  /** rows with something in them, examples apart */
  dibaca: { barang: number; satuan: number };
  /** rows that will not be sent (a row counted once however many reasons it has) */
  dilewati: { barang: number; satuan: number };
  perToko: Record<string, RingkasToko>;
  /** notes that stop nothing */
  peringatan: string[];
  /** [rev 3.19] the brands of the items that will be sent: whether the file has the Merek column, and each brand (without case) with its item count */
  merek: { kolom: boolean; jumlah: number; daftar: { nama: string; jumlah: number }[] };
  /** [rev 3.28] the twins of the items that will be sent: whether the file has the Kembaran column, and how many of those items carry a twin code */
  kembaran: { kolom: boolean; jumlah: number };
  /** [rev 3.56] the Tukang and Langganan cells of 0 on the rows that will be sent, in the file's order: they are left out of the rows (as empty cells) */
  hargaNol: HargaNol[];
}

/** [rev 3.56] A tier price of 0 in the file. */
export interface HargaNol {
  /** the row number in the sheet Satuan & Harga */
  baris: number;
  /** the store's kode */
  toko: string;
  kode: string;
  satuan: string;
  tingkat: "Tukang" | "Langganan";
}

interface DataBarang {
  baris: number;
  kode: string;
  kunci: string;
  c: (string | null)[];
  mentah: Baris;
  /** cells that are formula errors or dates (the code cell is dealt with before the row is kept) */
  galat: { kolom: string; alasan: string }[];
}

/** The sheet's data rows: row number (Excel's) and the cells, blank rows dropped. `lebar` is how many columns are read. */
function barisIsi(sheet: readonly Baris[], lebar: number): { baris: number; mentah: Baris; c: (string | null)[] }[] {
  const hasil: { baris: number; mentah: Baris; c: (string | null)[] }[] = [];
  for (let i = 1; i < sheet.length; i++) {
    const mentah = sheet[i] ?? [];
    const c = Array.from({ length: lebar }, (_, k) => sel(mentah[k]));
    if (c.every((x) => x === null)) continue;
    hasil.push({ baris: i + 1, mentah, c });
  }
  return hasil;
}

const HURUF_BARANG = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "m"] as const;
/** Column N (Merek), index 13, key `n`: only where the header says Merek. */
const KOLOM_MEREK = 13;
/** Column O (Kembaran), index 14, key `o`: only where the header says Kembaran. */
const KOLOM_KEMBARAN = 14;

/**
 * What the device knows of the catalogue: by store kode, the rows of that store's copy (every unit, active or not), or null when the
 * device holds no copy of that store. A store that is not listed is as unknown as one that is null.
 */
export type KatalogDikenal = Readonly<Record<string, readonly BarisKatalog[] | null>>;

/** Why an item is left out when the catalogue shows it in another store than the file says (the database: TOKO_TIDAK_BOLEH_BERUBAH). */
export const ALASAN_TOKO_LAIN = "Barang sudah ada di toko lain; toko tidak bisa diubah";

/**
 * Check the two sheets (the rows as bacaXlsx gives them, row 1 the header). `daftar` is the template's sheet "Daftar" when the file has
 * it (only for notes). `pemilik` maps the kode of every store the user is pemilik of to its name: rows of another store are left out
 * with the reason. `katalog` is what the device knows: an item whose code is in the copy of another store than its row says is left
 * out; what the device cannot tell is left to the database. Never throws.
 */
export function cekBarang(
  barang: readonly Baris[],
  harga: readonly Baris[],
  pemilik: Readonly<Record<string, string>>,
  daftar: readonly Baris[] | null = null,
  katalog: KatalogDikenal = {},
): HasilCek {
  const masalah: MasalahBaris[] = [];
  const baris = { b: new Set<number>(), s: new Set<number>() };
  const tolak = (lembar: MasalahBaris["lembar"], n: number, kolom: string, alasan: string, jenis: MasalahBaris["jenis"] = "salah") => {
    masalah.push({ lembar, baris: n, kolom, alasan, jenis });
    (lembar === LEMBAR_BARANG ? baris.b : baris.s).add(n);
  };
  const contoh = { barang: 0, satuan: 0 };
  const dibaca = { barang: 0, satuan: 0 };
  // [rev 3.19] column N is a brand only where its header says so; in a version 5 file it is the Cek formula column and is never read
  const adaMerek = adaKolomMerek(barang);
  // [rev 3.28] column O is a twin code only where its header says so; in a version 6 file it is the Cek formula column and is never read
  const adaKembaran = adaKolomKembaran(barang);
  const kolomBacaBarang = [...KOLOM_BACA_BARANG, ...(adaMerek ? [KOLOM_MEREK] : []), ...(adaKembaran ? [KOLOM_KEMBARAN] : [])];

  // ---- sheet Barang: the rows, then the codes that occur twice
  type Entri = DataBarang & { contoh: boolean };
  const entri: Entri[] = [];
  for (const r of barisIsi(barang, adaKembaran ? 15 : adaMerek ? 14 : 13)) {
    const kode = r.c[0];
    const ct = adalahContoh(kode, r.c[1], r.c[11]);
    if (ct) { contoh.barang += 1; if (kode) entri.push({ baris: r.baris, kode, kunci: kode.toLowerCase(), c: r.c, mentah: r.mentah, galat: [], contoh: true }); continue; }
    dibaca.barang += 1;
    const galat = sebabBaris(r.mentah, kolomBacaBarang, 99);
    if (galat.some((x) => x.kolom === "A")) { for (const x of galat) tolak(LEMBAR_BARANG, r.baris, x.kolom, x.alasan); continue; }
    const sah = kode !== null && KODE_POLA.test(kode);
    if (!sah) { tolak(LEMBAR_BARANG, r.baris, "A", "Kode barang kosong, lebih dari 20 karakter, atau berisi spasi atau karakter yang tidak boleh"); continue; }
    entri.push({ baris: r.baris, kode, kunci: kode.toLowerCase(), c: r.c, mentah: r.mentah, galat, contoh: false });
  }
  // the device's copies of the catalogue: which store holds each code it knows (by kode_kunci, as the database keys items)
  const tokoDiKatalog = new Map<string, string>();
  for (const [tk, rows] of Object.entries(katalog)) if (rows) for (const x of rows) tokoDiKatalog.set(x.kode.toLowerCase(), tk);
  const perKunci = new Map<string, Entri[]>();
  for (const e of entri) if (!e.contoh) perKunci.set(e.kunci, [...(perKunci.get(e.kunci) ?? []), e]);
  /** why a code's rows of Satuan & Harga are left out, by code (an item that is not loaded) */
  const alasanItem = new Map<string, string>();
  const contohKunci = new Set(entri.filter((e) => e.contoh).map((e) => e.kunci));

  const toqooDilihat = new Map<string, number>();
  const unitItem = new Map<string, Entri>();
  const dasarItem = new Map<string, string>();
  const tokoItem = new Map<string, string>();
  const payloadItem = new Map<string, Rec>();
  const kategoriTak: Map<string, number> = new Map();
  const dasarTak: Map<string, number> = new Map();
  const daftarKat = new Set<string>();
  const daftarSat = new Set<string>();
  if (daftar) {
    for (let i = 1; i < daftar.length; i++) {
      const k = sel(daftar[i]?.[1]);
      const s = sel(daftar[i]?.[2]);
      if (k) daftarKat.add(k.toLowerCase());
      if (s) daftarSat.add(s.toLowerCase());
    }
  }

  for (const e of entri) {
    if (e.contoh) continue;
    const dobel = perKunci.get(e.kunci)!;
    if (dobel.length > 1) {
      tolak(LEMBAR_BARANG, e.baris, "A", `Kode barang "${e.kode}" dobel di lembar Barang (baris ${dobel.map((x) => x.baris).join(" dan ")})`);
      alasanItem.set(e.kunci, "kode barangnya dobel di lembar Barang");
      continue;
    }
    const [, nama, toqoo, kategori, tokoLabel, dasar, tebal, ukuran, volume, stok, supplier, , pecahan, merek, kembaran] = e.c;
    const m = e.mentah;
    const salah: { kolom: string; alasan: string }[] = [];
    const s = (kolom: string, alasan: string) => salah.push({ kolom, alasan });
    let toko: string | null = null;
    if (tokoLabel === null) s("E", "Toko pemilik kosong: isi CV atau Toko kedua");
    else if ((toko = kodeTokoDariLabel(tokoLabel)) === null) s("E", `Toko pemilik "${tokoLabel}" tidak dikenal: isi CV atau Toko kedua`);
    if (nama === null || [...nama].length > 100) s("B", "Nama barang kosong atau lebih dari 100 karakter");
    if (kategori === null || [...kategori].length > 40) s("D", "Kategori kosong atau lebih dari 40 karakter");
    if (dasar === null || [...dasar].length > 20) s("F", "Satuan dasar kosong atau lebih dari 20 karakter");
    if (tebal !== null && desimalTeks(m[6], 2, 0, 200) === null) s("G", "Tebal (mm) harus angka 0 sampai 200, paling banyak 2 desimal");
    if (ukuran !== null && [...ukuran].length > 40) s("H", "Ukuran lembar lebih dari 40 karakter");
    if (volume !== null) { const v = desimalTeks(m[8], 5, 0, 9.99999); if (v === null || v === 0) s("I", "Volume harus angka lebih dari 0 dan kurang dari 10, paling banyak 5 desimal"); }
    if (stok !== null && desimalTeks(m[9], 0, 0, 99999999999) === null) s("J", "Stok minimum harus bilangan bulat 0 atau lebih, tanpa titik atau koma");
    if (supplier !== null && [...supplier.replace(/ {2,}/g, " ")].length > 100) s("K", "Supplier utama lebih dari 100 karakter");
    if (pecahan !== null && yaTidak(pecahan) === undefined) s("M", "Boleh dijual pecahan harus Ya atau Tidak");
    if (merek !== null && merek !== undefined && [...merek].length > 40) s("N", "Merek lebih dari 40 karakter");
    if (adaKembaran && kembaran !== null && kembaran !== undefined && !KODE_POLA.test(kembaran)) s("O", "Kode kembaran lebih dari 20 karakter, atau berisi spasi atau karakter yang tidak boleh");
    const idBaru: string[] = [];
    if (idAngkaTerpotong(m[2])) s("C", "ID Toqoo tersimpan sebagai angka 16 digit atau lebih, jadi digit terakhirnya tidak bisa dipercaya: ubah format sel ke Teks, lalu ketik ulang ID-nya");
    else for (const x of (toqoo ?? "").split(",").map((t) => t.replace(/^[ \t\r\n ]+|[ \t\r\n ]+$/g, "")).filter((t) => t !== "")) {
      const kx = x.toLowerCase();
      if ([...x].length > 100) s("C", "ID Toqoo lebih dari 100 karakter");
      else if (toqooDilihat.has(kx) || idBaru.includes(kx)) s("C", `ID Toqoo "${x}" dipakai lebih dari sekali (baris ${toqooDilihat.get(kx) ?? e.baris} dan ${e.baris})`);
      else idBaru.push(kx);
    }
    if (e.galat.length) {
      // a cell with a formula error or a date says so, and the usual reason for that column is not repeated
      const gk = new Set(e.galat.map((x) => x.kolom));
      const lain = salah.filter((x) => !gk.has(x.kolom));
      salah.splice(0, salah.length, ...e.galat, ...lain);
    }
    if (salah.length) {
      for (const x of salah) tolak(LEMBAR_BARANG, e.baris, x.kolom, x.alasan);
      alasanItem.set(e.kunci, "barisnya bermasalah");
      continue;
    }
    for (const kx of idBaru) toqooDilihat.set(kx, e.baris);
    if (!pemilik[toko!]) {
      tolak(LEMBAR_BARANG, e.baris, "E", `Anda bukan pemilik toko "${tokoLabel}": barang tidak dimuat`, "toko");
      alasanItem.set(e.kunci, `Anda bukan pemilik toko "${tokoLabel}"`);
      continue;
    }
    const tokoAda = tokoDiKatalog.get(e.kunci);
    if (tokoAda !== undefined && tokoAda !== toko) {
      tolak(LEMBAR_BARANG, e.baris, "E", ALASAN_TOKO_LAIN);
      alasanItem.set(e.kunci, "barang sudah ada di toko lain");
      continue;
    }
    const p: Rec = { baris: e.baris };
    HURUF_BARANG.forEach((h, k) => {
      const v = m[k === 11 ? 12 : k];
      if (v !== null && v !== undefined && !(typeof v === "string" && sel(v) === null)) p[h] = v as Sel; // (a marked cell was refused above)
    });
    // an empty Merek cell sends nothing (the stored brand stays: an import never clears one)
    if (adaMerek && merek !== null && merek !== undefined) p.n = m[KOLOM_MEREK] as Sel;
    // an empty Kembaran cell sends nothing either (the stored twin stays: an import never clears one)
    if (adaKembaran && kembaran !== null && kembaran !== undefined) p.o = m[KOLOM_KEMBARAN] as Sel;
    unitItem.set(e.kunci, e);
    dasarItem.set(e.kunci, dasar!.toLowerCase());
    tokoItem.set(e.kunci, toko!);
    payloadItem.set(e.kunci, p);
    if (daftarKat.size && !daftarKat.has(kategori!.toLowerCase())) kategoriTak.set(kategori!, (kategoriTak.get(kategori!) ?? 0) + 1);
    if (daftarSat.size && !daftarSat.has(dasar!.toLowerCase())) dasarTak.set(dasar!, (dasarTak.get(dasar!) ?? 0) + 1);
  }

  // ---- sheet Satuan & Harga
  const satuanItem = new Map<string, Rec[]>();
  const hargaItem = new Map<string, number>();
  const nolItem = new Map<string, HargaNol[]>();
  const unitSalah = new Map<string, number[]>();
  const satuanTak = new Map<string, number>();
  const barisH = barisIsi(harga, 8).filter((r) => {
    const [kode, , , , , , , catatan] = r.c;
    if (adalahContoh(kode, null, catatan) || (kode !== null && contohKunci.has(kode.toLowerCase()))) { contoh.satuan += 1; return false; }
    return true;
  });
  // an item and unit twice (without case): the rows of the item that is loaded and whose cells are readable are counted first, so that
  // BOTH are left out (which of the two is meant cannot be known), as for a code twice on the sheet Barang
  const unitBanyak = new Map<string, number[]>();
  for (const r of barisH) {
    const [kode, satuan] = r.c;
    if (kode === null || satuan === null || [...satuan].length > 20 || !unitItem.has(kode.toLowerCase())) continue;
    if (sebabBaris(r.mentah, KOLOM_BACA_HARGA, 3).length) continue;
    const ku = `${kode.toLowerCase()}/${satuan.toLowerCase()}`;
    unitBanyak.set(ku, [...(unitBanyak.get(ku) ?? []), r.baris]);
  }
  for (const r of barisH) {
    const [kode, satuan, isi, standar, tukang, langganan] = r.c;
    dibaca.satuan += 1;
    const galat = sebabBaris(r.mentah, KOLOM_BACA_HARGA, 3);
    if (galat.some((x) => x.kolom === "A")) { for (const x of galat) tolak(LEMBAR_HARGA, r.baris, x.kolom, x.alasan); continue; }
    if (kode === null) { tolak(LEMBAR_HARGA, r.baris, "A", "Kode barang kosong"); continue; }
    const kunci = kode.toLowerCase();
    if (!perKunci.has(kunci)) { tolak(LEMBAR_HARGA, r.baris, "A", `Kode barang "${kode}" tidak ada di lembar Barang: tambahkan barangnya di sana`); continue; }
    const item = unitItem.get(kunci);
    if (!item) { tolak(LEMBAR_HARGA, r.baris, "A", `Barang "${kode}" tidak dimuat karena ${alasanItem.get(kunci) ?? "barisnya bermasalah"}`, "turunan"); continue; }
    const salah: { kolom: string; alasan: string }[] = [];
    const s = (kolom: string, alasan: string) => salah.push({ kolom, alasan });
    if (satuan === null || [...satuan].length > 20) s("B", "Satuan jual kosong atau lebih dari 20 karakter");
    else {
      const dobel = unitBanyak.get(`${kunci}/${satuan.toLowerCase()}`) ?? [];
      if (dobel.length > 1) s("B", `Satuan "${satuan}" dobel untuk barang ${kode} (baris ${dobel.join(" dan ")})`);
    }
    const nIsi = desimalTeks(r.mentah[2], 3, 0.001, 99999999999.999);
    if (typeof r.mentah[2] === "string" && isi !== null && /^[1-9][0-9]{0,2}([.,][0-9]{3})+$/.test(isi)) s("C", `Isi "${isi}" bisa dibaca ribuan atau desimal: ketik sebagai angka`);
    else if (nIsi === null) s("C", "Isi harus angka lebih dari 0, paling banyak 3 desimal");
    else if (satuan !== null && satuan.toLowerCase() === dasarItem.get(kunci) && nIsi !== 1) s("C", `Satuan dasar "${satuan}" harus berisi 1`);
    const nama = ["Standar", "Tukang", "Langganan"];
    [standar, tukang, langganan].forEach((v, k) => {
      if (v !== null && desimalTeks(r.mentah[3 + k], 0, 0, 9_000_000_000_000) === null) s(huruf(3 + k), `Harga ${nama[k]} harus rupiah bulat: angka saja, tanpa titik, koma atau Rp`);
    });
    if (standar === null) s("D", "Harga Standar wajib diisi");
    // [rev 3.56] 0 is no price: a row error for Standar, an empty cell for a tier (listed, so that the owner says yes to it)
    const nol = [0, 1, 2].map((k) => desimalTeks(r.mentah[3 + k], 0, 0, 0) === 0);
    if (nol[0]) s("D", "Harga Standar harus lebih dari 0");
    if (galat.length) {
      const gk = new Set(galat.map((x) => x.kolom));
      const lain = salah.filter((x) => !gk.has(x.kolom));
      salah.splice(0, salah.length, ...galat, ...lain);
    }
    if (salah.length) {
      for (const x of salah) tolak(LEMBAR_HARGA, r.baris, x.kolom, x.alasan);
      unitSalah.set(kunci, [...(unitSalah.get(kunci) ?? []), r.baris]);
      continue;
    }
    const p: Rec = { baris: r.baris };
    (["a", "b", "c", "d", "e", "f"] as const).forEach((h, k) => {
      const v = r.mentah[k];
      if (k > 3 && nol[k - 3]) return;
      if (v !== null && v !== undefined && !(typeof v === "string" && sel(v) === null)) p[h] = v as Sel; // (a marked cell was refused above)
    });
    for (const k of [1, 2] as const) {
      if (nol[k]) nolItem.set(kunci, [...(nolItem.get(kunci) ?? []), { baris: r.baris, toko: tokoItem.get(kunci)!, kode, satuan: satuan!, tingkat: k === 1 ? "Tukang" : "Langganan" }]);
    }
    satuanItem.set(kunci, [...(satuanItem.get(kunci) ?? []), p]);
    hargaItem.set(kunci, (hargaItem.get(kunci) ?? 0) + [standar, tukang, langganan].filter((v, k) => v !== null && !nol[k]).length);
    if (daftarSat.size && !daftarSat.has(satuan!.toLowerCase())) satuanTak.set(satuan!, (satuanTak.get(satuan!) ?? 0) + 1);
  }

  // ---- whole-item rules: a new item needs a unit row, and the file's order is kept
  const simpanItem = new Map<string, BarisKatalog[]>();
  for (const rows of Object.values(katalog)) for (const x of rows ?? []) simpanItem.set(x.kode.toLowerCase(), [...(simpanItem.get(x.kode.toLowerCase()) ?? []), x]);
  const grup: GrupItem[] = [];
  for (const e of entri) {
    if (e.contoh || !unitItem.has(e.kunci)) continue;
    const unit = satuanItem.get(e.kunci);
    // [rev 3.56] k7M-2: another base unit changes what every stored Isi means, so every stored unit (switched off too) needs a good row,
    // or the item is not loaded at all (as the database refuses it)
    const simpan = [...(simpanItem.get(e.kunci) ?? [])].sort((x, y) => x.urutan - y.urutan);
    const adaBaris = new Set((unit ?? []).map((u) => teksSatuan(u.b)));
    if (simpan.length && teksSatuan(simpan[0]!.satuanDasar) !== dasarItem.get(e.kunci) && simpan.some((x) => !adaBaris.has(teksSatuan(x.satuan)))) {
      tolak(LEMBAR_BARANG, e.baris, "F", `Satuan dasar berubah: semua satuan yang tersimpan (${simpan.map((x) => x.satuan).join(", ")}) harus ada dan benar di lembar Satuan & Harga`);
      for (const u of unit ?? []) tolak(LEMBAR_HARGA, Number(u.baris), "A", `Barang "${e.kode}" tidak dimuat karena satuan dasarnya berubah dan satuan yang tersimpan tidak lengkap`, "turunan");
      continue;
    }
    if (!unit?.length) {
      tolak(LEMBAR_BARANG, e.baris, "A", unitSalah.has(e.kunci)
        ? "Barang tidak dimuat: tidak ada satu pun baris Satuan & Harga yang benar (lihat barisnya di lembar Satuan & Harga)"
        : "Barang tidak dimuat: belum punya baris di lembar Satuan & Harga");
      continue;
    }
    grup.push({ toko: tokoItem.get(e.kunci)!, kode: e.kode, barang: payloadItem.get(e.kunci)!, satuan: unit, harga: hargaItem.get(e.kunci) ?? 0 });
  }

  const perToko: Record<string, RingkasToko> = {};
  for (const g of grup) {
    const t = (perToko[g.toko] ??= { barang: 0, satuan: 0, harga: 0 });
    t.barang += 1;
    t.satuan += g.satuan.length;
    t.harga += g.harga;
  }
  masalah.sort((x, y) => (x.lembar === y.lembar ? 0 : x.lembar === LEMBAR_BARANG ? -1 : 1) || x.baris - y.baris || x.kolom.localeCompare(y.kolom));
  const peringatan: string[] = [];
  const catat = (apa: string, m: Map<string, number>) => {
    if (m.size) peringatan.push(`${apa} yang tidak ada di lembar Daftar (tetap dimuat): ${[...m].slice(0, 10).map(([k, n]) => `${k} (${n})`).join(", ")}${m.size > 10 ? ", ..." : ""}`);
  };
  catat("Kategori", kategoriTak);
  catat("Satuan dasar", dasarTak);
  catat("Satuan jual", satuanTak);
  // the brands of the items that will be sent, without case (the first spelling in the file is shown)
  const perMerek = new Map<string, { nama: string; jumlah: number }>();
  for (const g of grup) {
    const t = g.barang.n === undefined ? null : sel(g.barang.n as SelBaca);
    if (t === null) continue;
    const x = perMerek.get(t.toLowerCase()) ?? { nama: t, jumlah: 0 };
    x.jumlah += 1;
    perMerek.set(t.toLowerCase(), x);
  }
  const daftarMerek = [...perMerek.values()].sort((x, y) => y.jumlah - x.jumlah || x.nama.localeCompare(y.nama, "id"));
  const merek = { kolom: adaMerek, jumlah: grup.filter((g) => g.barang.n !== undefined).length, daftar: daftarMerek };
  const kembaranRingkas = { kolom: adaKembaran, jumlah: grup.filter((g) => g.barang.o !== undefined).length };
  const hargaNol = grup.flatMap((g) => nolItem.get(g.kode.toLowerCase()) ?? []).sort((x, y) => x.baris - y.baris);
  return { grup, masalah, contoh, dibaca, dilewati: { barang: baris.b.size, satuan: baris.s.size }, perToko, peringatan, merek, kembaran: kembaranRingkas, hargaNol };
}

// ---------------------------------------------------------------- the file against the catalogue

/** The price tiers of a unit row (Satuan & Harga D, E, F), with the key of each in the row as it is sent and in the catalogue. */
const TINGKAT_HARGA = [
  { nama: "Standar", kunci: "d", baris: "hargaStandar" },
  { nama: "Tukang", kunci: "e", baris: "hargaTukang" },
  { nama: "Langganan", kunci: "f", baris: "hargaLangganan" },
] as const;

/** A price in the file that differs from the one the catalogue has now; `lama` null: [rev 3.56] a stored unit that has no price in this tier. */
export interface PerubahanHarga {
  /** the store's kode */
  toko: string;
  kode: string;
  /** the code and name the catalogue has */
  nama: string;
  satuan: string;
  tingkat: "Standar" | "Tukang" | "Langganan";
  lama: number | null;
  baru: number;
}

/** [rev 3.56] An Isi in the file that differs from the stored unit's. */
export interface PerubahanIsi {
  /** the store's kode */
  toko: string;
  /** the row number in the sheet Satuan & Harga */
  baris: number;
  kode: string;
  /** the code and name the catalogue has */
  nama: string;
  satuan: string;
  lama: number;
  baru: number;
}

/** [rev 3.56] A Satuan dasar in the file that differs from the stored item's. */
export interface PerubahanDasar {
  /** the store's kode */
  toko: string;
  /** the code and name the catalogue has */
  kode: string;
  nama: string;
  lama: string;
  baru: string;
}

export interface BandingToko {
  /** false: the device holds no copy of this store's catalogue, so nothing below it is known (all zero) */
  tersedia: boolean;
  barangBaru: number;
  /** units of an item the catalogue has, that it has not */
  satuanBaru: number;
  /** price cells of a new item or unit */
  hargaBaru: number;
  hargaBerubah: number;
  hargaSama: number;
}

export interface HasilBanding {
  perToko: Record<string, BandingToko>;
  /** every price that changes, in the file's order */
  perubahan: PerubahanHarga[];
  /** [rev 3.56] every stored unit whose Isi changes, in the file's order */
  perubahanIsi: PerubahanIsi[];
  /** [rev 3.56] every stored item whose Satuan dasar changes, in the file's order */
  perubahanDasar: PerubahanDasar[];
}

const teksSatuan = (v: SelBaca | undefined) => (sel(v) ?? "").toLowerCase();

/**
 * What loading the checked items would do to the device's copy of the catalogue, price by price: new items, new units, prices that are
 * new, prices that change (old and new) and prices that stay. A price cell is compared with the catalogue's current price for the same
 * item code, unit and tier (an empty cell keeps the stored price, as in the database, and is not counted). [rev 3.56] A price for a stored
 * unit's empty tier is a change too: an old file would put a withdrawn price back. The Isi of every
 * unit the catalogue has is compared too, and so is the Satuan dasar of every item it has. A store the device holds no copy of is `tersedia: false`; nothing is guessed for it (the
 * database refuses a changed Isi there).
 */
export function bandingkanHarga(grup: readonly GrupItem[], katalog: KatalogDikenal): HasilBanding {
  const indeks = new Map<string, Map<string, Map<string, BarisKatalog>>>();
  for (const [tk, rows] of Object.entries(katalog)) {
    if (!rows) continue;
    const perKode = new Map<string, Map<string, BarisKatalog>>();
    for (const x of rows) {
      const kk = x.kode.toLowerCase();
      if (!perKode.has(kk)) perKode.set(kk, new Map());
      perKode.get(kk)!.set(teksSatuan(x.satuan), x);
    }
    indeks.set(tk, perKode);
  }
  const perToko: Record<string, BandingToko> = {};
  const perubahan: PerubahanHarga[] = [];
  const perubahanIsi: PerubahanIsi[] = [];
  const perubahanDasar: PerubahanDasar[] = [];
  for (const g of grup) {
    const ringkas = (perToko[g.toko] ??= { tersedia: indeks.has(g.toko), barangBaru: 0, satuanBaru: 0, hargaBaru: 0, hargaBerubah: 0, hargaSama: 0 });
    const perKode = indeks.get(g.toko);
    if (!perKode) continue;
    const ada = perKode.get(g.kode.toLowerCase());
    if (!ada) ringkas.barangBaru += 1;
    const simpan = ada?.values().next().value;
    if (simpan && teksSatuan(g.barang.f) !== "" && teksSatuan(g.barang.f) !== teksSatuan(simpan.satuanDasar)) {
      perubahanDasar.push({ toko: g.toko, kode: simpan.kode, nama: simpan.nama, lama: simpan.satuanDasar, baru: teksSatuan(g.barang.f) });
    }
    for (const u of g.satuan) {
      const lama = ada?.get(teksSatuan(u.b));
      if (ada && !lama) ringkas.satuanBaru += 1;
      const isi = desimalTeks(u.c, 3, 0.001, 99999999999.999);
      if (lama && isi !== null && isi !== Number(lama.isi)) {
        perubahanIsi.push({ toko: g.toko, baris: Number(u.baris), kode: lama.kode, nama: lama.nama, satuan: lama.satuan, lama: Number(lama.isi), baru: isi });
      }
      for (const t of TINGKAT_HARGA) {
        const nilai = u[t.kunci];
        if (nilai === undefined || sel(nilai) === null) continue;
        const baru = desimalTeks(nilai, 0, 0, 9_000_000_000_000);
        if (baru === null) continue;
        if (!lama) { ringkas.hargaBaru += 1; continue; }
        const sebelum = lama[t.baris] ?? null;
        if (sebelum === baru) ringkas.hargaSama += 1;
        else {
          ringkas.hargaBerubah += 1;
          perubahan.push({ toko: g.toko, kode: lama.kode, nama: lama.nama, satuan: lama.satuan, tingkat: t.nama, lama: sebelum, baru });
        }
      }
    }
  }
  return { perToko, perubahan, perubahanIsi, perubahanDasar };
}

/**
 * [rev 3.56] The checked items with `ubah_isi: true` on the unit rows whose Isi changes. The screen sends nothing of a plan with such rows
 * before the owner has ticked the list, so the flag is the owner's yes to exactly these rows.
 */
export function tandaiUbahIsi(grup: readonly GrupItem[], perubahan: readonly PerubahanIsi[]): GrupItem[] {
  const baris = new Set(perubahan.map((x) => x.baris));
  // (the flag is no cell, so it is outside the row's type; it is set before the parts are made, so their size counts it)
  const tandai = (u: Rec): Rec => (baris.has(Number(u.baris)) ? { ...u, ubah_isi: true } as unknown as Rec : u);
  return grup.map((g) => ({ ...g, satuan: g.satuan.map(tandai) }));
}

// ---------------------------------------------------------------- the parts

export interface Bagian {
  /** the store's kode */
  toko: string;
  barang: Rec[];
  satuan_harga: Rec[];
  /** only on a part of Toqoo names, which holds no items */
  toqoo?: BarisToqoo[];
  jumlah: { barang: number; satuan: number; harga: number };
}

const enc = new TextEncoder();
/** The size of a row as PostgreSQL prints the payload (jsonb text puts a space after each ':' and ','), a little over. */
function ukuranBaris(r: Rec): number {
  return enc.encode(JSON.stringify(r)).length + 2 * Object.keys(r).length + 2;
}

/**
 * The checked items as parts: items of one store together, in file order, a part closed when the next item would take it over
 * `batas` bytes. An item is never split (its unit rows go with it).
 */
export function bagiBagian(grup: readonly GrupItem[], batas: number = BATAS_BYTE_BAGIAN): Bagian[] {
  const hasil: Bagian[] = [];
  const tokoUrut = [...new Set(grup.map((g) => g.toko))].sort();
  for (const toko of tokoUrut) {
    let kini: Bagian | null = null;
    let ukuran = 0;
    for (const g of grup.filter((x) => x.toko === toko)) {
      const u = ukuranBaris(g.barang) + g.satuan.reduce((a, r) => a + ukuranBaris(r), 0);
      if (!kini || (ukuran + u > batas && kini.barang.length > 0)) {
        kini = { toko, barang: [], satuan_harga: [], jumlah: { barang: 0, satuan: 0, harga: 0 } };
        hasil.push(kini);
        ukuran = 0;
      }
      kini.barang.push(g.barang);
      kini.satuan_harga.push(...g.satuan);
      kini.jumlah.barang += 1;
      kini.jumlah.satuan += g.satuan.length;
      kini.jumlah.harga += g.harga;
      ukuran += u;
    }
  }
  return hasil;
}

/** The payload of one part. `batch` is the label of this file's load; the part number is added to it (spec 4.5: "…-1", "…-2"). */
export function muatanBagian(b: Bagian, batch: string, nomor: number): Record<string, unknown> {
  return { versi: 1, batch_impor: `${batch.slice(0, 90)}-${nomor}`, barang: b.barang, satuan_harga: b.satuan_harga, ...(b.toqoo ? { toqoo: b.toqoo } : {}) };
}

// ---------------------------------------------------------------- the names in Toqoo (Laporan Stok Aktual)

export const JUDUL_TOQOO_ID = "ID/Kode SKU";
export const JUDUL_TOQOO_NAMA = "Nama SKU";

/** A `toqoo` row of impor_barang; `baris` is the row of Toqoo's file (the database's warnings name it). */
export type BarisToqoo = { baris: number; kode_toqoo: string; nama_toqoo: string };

/** The longest name the database stores; a longer one is cut there and then rarely equals the name in the sales report. */
export const PANJANG_NAMA_TOQOO = 100;

export interface BacaToqoo {
  /** by ID in lower case (the database's key): every spelling of the ID with every different name it has, in the file's order */
  nama: ReadonlyMap<string, readonly BarisToqoo[]>;
  /** the sheets that were read, with the number of their rows that have an ID and a name (those of idAngka apart) */
  lembar: { nama: string; baris: number }[];
  /** [rev 3.56] the rows with a name that are not used because the ID is a number of 16 digits or more */
  idAngka: number;
}

/** A cell of Toqoo's file as text; a formula error or a date is neither an ID nor a name. */
const selToqoo = (v: SelBaca | undefined) => (v instanceof SelTandai ? null : sel(v));

/**
 * [rev 3.56] The names of the visible sheets of a workbook, in order: a hidden or very hidden sheet is left out, as the owner tools do
 * (tools/lib/xlsx.mjs lembarTersembunyi). namaLembar reads the names first and so refuses a file that is no .xlsx or is too large; the
 * same small part (xl/workbook.xml) is then read once more for the `state` of each sheet, which xlsx.ts does not give.
 */
export async function namaLembarTerlihat(berkas: ArrayBuffer): Promise<string[]> {
  const semua = await namaLembar(berkas);
  const b = new Uint8Array(berkas);
  const v = new DataView(b.buffer);
  let e = b.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  let teks = "";
  for (let k = v.getUint16(e + 10, true), p = v.getUint32(e + 16, true); k > 0; k--) {
    const [nNama, nLain, nCatatan] = [v.getUint16(p + 28, true), v.getUint16(p + 30, true), v.getUint16(p + 32, true)];
    if (new TextDecoder().decode(b.subarray(p + 46, p + 46 + nNama)) === "xl/workbook.xml") {
      const o = v.getUint32(p + 42, true);
      const awal = o + 30 + v.getUint16(o + 26, true) + v.getUint16(o + 28, true);
      const isi = new Response(b.slice(awal, awal + v.getUint32(p + 20, true)));
      teks = await (v.getUint16(p + 10, true) === 8 ? new Response(isi.body!.pipeThrough(new DecompressionStream("deflate-raw"))) : isi).text();
    }
    p += 46 + nNama + nLain + nCatatan;
  }
  const status = [...new DOMParser().parseFromString(teks, "application/xml").getElementsByTagNameNS("*", "sheet")].map((x) => x.getAttribute("state") ?? "visible");
  return semua.filter((_, i) => status[i] === "visible");
}

/**
 * The ID and name pairs of every sheet that has both headings in one of its first 30 rows (the headings as the owner tools find them,
 * tools/lib/penjualan-hitung.mjs): other columns, rows above the headings and rows without an ID or a name are skipped. null when no
 * sheet has the headings. [rev 3.56] All such sheets are read together, and every name of an ID is kept; two names that differ only in
 * capitals or spaces are one name, as the opening load compares them. `namaLembar` are the names of the sheets, for the screen.
 */
export function bacaNamaToqoo(lembar: readonly (readonly Baris[])[], namaLembar: readonly string[] = []): BacaToqoo | null {
  const nama = new Map<string, BarisToqoo[]>();
  const dibaca: BacaToqoo["lembar"] = [];
  let idAngka = 0;
  lembar.forEach((rows, ke) => {
    for (let i = 0; i < Math.min(rows.length, 30); i++) {
      const judul = [...(rows[i] ?? [])].map(rapi);
      const kId = judul.indexOf(rapi(JUDUL_TOQOO_ID));
      const kNama = judul.indexOf(rapi(JUDUL_TOQOO_NAMA));
      if (kId < 0 || kNama < 0) continue;
      let jumlah = 0;
      for (let n = i + 1; n < rows.length; n++) {
        const id = selToqoo(rows[n]?.[kId]);
        const t = selToqoo(rows[n]?.[kNama]);
        if (id === null || t === null) continue;
        if (idAngkaTerpotong(rows[n]?.[kId])) { idAngka += 1; continue; }
        jumlah += 1;
        const ada = nama.get(id.toLowerCase()) ?? [];
        if (!ada.some((x) => x.kode_toqoo === id && rapi(x.nama_toqoo) === rapi(t))) nama.set(id.toLowerCase(), [...ada, { baris: n + 1, kode_toqoo: id, nama_toqoo: t }]);
      }
      dibaca.push({ nama: namaLembar[ke] ?? `Lembar ${ke + 1}`, baris: jumlah });
      return;
    }
  });
  return dibaca.length ? { nama, lembar: dibaca, idAngka } : null;
}

/** A Toqoo ID of an item to be loaded, with the item's code and its row of sheet Barang. */
export interface IdToqooBarang {
  id: string;
  kode: string;
  baris: number;
}

export interface CocokToqoo {
  /** the names to send, with the store and the code of the item that carries the ID */
  kirim: { toko: string; kode: string; row: BarisToqoo }[];
  /** IDs that Toqoo's file gives no name */
  tanpa: IdToqooBarang[];
  /** [rev 3.56] IDs with two or more different names in Toqoo's file: which one is the item's cannot be known, so none is sent */
  ganda: (IdToqooBarang & { nama: string[] })[];
  /** [rev 3.56] IDs that are sent with a name over PANJANG_NAMA_TOQOO characters */
  panjang: IdToqooBarang[];
}

/** The Toqoo IDs of an item to be sent: column C, split as the database splits it. */
const idToqooBarang = (g: GrupItem): string[] => (sel(g.barang.c) ?? "").split(",").map((x) => sel(x)).filter((x) => x !== null);

/**
 * The Toqoo IDs of the items that will be sent, against Toqoo's file. [rev 3.56] An ID with different names is never guessed: the name
 * written with exactly the item file's capitals is taken when there is one, else the ID is listed in `ganda`.
 */
export function cocokkanToqoo(grup: readonly GrupItem[], toqoo: BacaToqoo): CocokToqoo {
  const hasil: CocokToqoo = { kirim: [], tanpa: [], ganda: [], panjang: [] };
  /** the different names (capitals and spaces apart) */
  const beda = (rows: readonly BarisToqoo[]) => rows.map((x) => x.nama_toqoo).filter((n, i, semua) => semua.findIndex((m) => rapi(m) === rapi(n)) === i);
  for (const g of grup) {
    for (const id of idToqooBarang(g)) {
      const x: IdToqooBarang = { id, kode: g.kode, baris: Number(g.barang.baris) };
      const semua = toqoo.nama.get(id.toLowerCase()) ?? [];
      const persis = semua.filter((r) => r.kode_toqoo === id);
      const calon = persis.length ? persis : semua;
      if (!calon.length) { hasil.tanpa.push(x); continue; }
      if (beda(calon).length > 1) { hasil.ganda.push({ ...x, nama: beda(semua) }); continue; }
      hasil.kirim.push({ toko: g.toko, kode: g.kode, row: calon[0]! });
      if ([...calon[0]!.nama_toqoo].length > PANJANG_NAMA_TOQOO) hasil.panjang.push(x);
    }
  }
  for (const d of [hasil.tanpa, hasil.ganda, hasil.panjang]) d.sort((x, y) => x.baris - y.baris);
  return hasil;
}

/** The lines of a catalogue field that holds one value per Toqoo ID of the item (kodeToqoo, namaToqoo). */
const barisToqoo = (t: string | null): string[] => (t ?? "").split("\n").filter((x) => x !== "");

/** [rev 3.56] The code (lower case) of the item of the file that has each Toqoo ID (lower case) in column C. */
const pemegangId = (grup: readonly GrupItem[]) => new Map(grup.flatMap((g) => idToqooBarang(g).map((id) => [id.toLowerCase(), g.kode.toLowerCase()] as const)));

/**
 * [rev 3.56] Per store kode, the Toqoo IDs that are stored on an item of the file (`katalog`) but are no longer in its column C and are not
 * given to another item of the file: they stay on the item with their names, and the opening load takes the sales of those products out of
 * its stock. The items whose column C holds another ID come first (a corrected cell must not be lost among the rows of a file that has no
 * IDs at all, such as a downloaded price list), then by row.
 */
export function idToqooMenempel(grup: readonly GrupItem[], katalog: KatalogDikenal): Record<string, IdToqooBarang[]> {
  // a file without any ID in column C says nothing about Toqoo IDs (the downloaded price list always is one): no list, or every price
  // update would show every stored ID as left behind
  if (grup.every((g) => idToqooBarang(g).length === 0)) return {};
  const pemegang = pemegangId(grup);
  const simpan = new Map(Object.values(katalog).flatMap((rows) => (rows ?? []).map((x) => [x.kode.toLowerCase(), x.kodeToqoo] as const)));
  const hasil: Record<string, IdToqooBarang[]> = {};
  const urut = grup.map((g) => ({ g, kosong: idToqooBarang(g).length === 0, baris: Number(g.barang.baris) })).sort((x, y) => Number(x.kosong) - Number(y.kosong) || x.baris - y.baris);
  for (const { g, baris } of urut) {
    // a cell with IDs on lines of their own is stored as one ID, which the catalogue gives as several lines
    const punya = new Set(idToqooBarang(g).flatMap((x) => [x, ...x.split("\n")]).map((x) => x.toLowerCase()));
    for (const id of barisToqoo(simpan.get(g.kode.toLowerCase()) ?? null)) {
      if (!punya.has(id.toLowerCase()) && !pemegang.has(id.toLowerCase())) (hasil[g.toko] ??= []).push({ id, kode: g.kode, baris });
    }
  }
  return hasil;
}

export interface RingkasNamaToqoo {
  /** items of the file without a Toqoo name of their own whose twin has one */
  kembaran: number;
  /** items of the file with neither, by row of sheet Barang */
  tanpa: { kode: string; baris: number }[];
  /** false: the device holds no copy of this store's catalogue, or [rev 3.56] of the store of a listed item's twin, so names stored there are not counted */
  pasti: boolean;
}

/**
 * [rev 3.56] Per store kode, the items of the file that will have no Toqoo name of their own once it is loaded: the opening load uses the
 * twin's name for them (the item its Kembaran points to, or the active item whose Kembaran points to it), and cannot take the Toqoo sales
 * of the others out of the count. A name counts when it is sent now or is stored already (`katalog`); a stored name leaves with its ID
 * when the file gives that ID to another item.
 */
export function ringkasNamaToqoo(grup: readonly GrupItem[], cocok: CocokToqoo, katalog: KatalogDikenal): Record<string, RingkasNamaToqoo> {
  const { simpan, kembaran, takLengkap } = simpananKatalog(grup, katalog);
  const pemegang = pemegangId(grup);
  const bernama = new Set(cocok.kirim.map((x) => x.kode.toLowerCase()));
  for (const [k, { row }] of simpan) {
    const id = barisToqoo(row.kodeToqoo).map((x) => x.toLowerCase());
    const n = barisToqoo(row.namaToqoo).length;
    const pindah = id.filter((x) => pemegang.has(x) && pemegang.get(x) !== k);
    if (n > pindah.length) bernama.add(k);
    // the catalogue does not say which ID a name belongs to, except when every ID has one
    if (n === id.length) for (const x of pindah) bernama.add(pemegang.get(x)!);
  }
  const meminjamkan = (k: string) => bernama.has(k) && (simpan.get(k)?.aktif ?? true);
  const hasil: Record<string, RingkasNamaToqoo> = {};
  for (const g of grup) {
    const r = (hasil[g.toko] ??= { kembaran: 0, tanpa: [], pasti: Boolean(katalog[g.toko]) });
    const k = g.kode.toLowerCase();
    if (bernama.has(k)) continue;
    if (kembaran(k).some(meminjamkan)) r.kembaran += 1;
    else {
      r.tanpa.push({ kode: g.kode, baris: Number(g.barang.baris) });
      if (takLengkap(k)) r.pasti = false;
    }
  }
  return hasil;
}

/**
 * [rev 3.56] What the copies of the catalogue and the file say of the items, by code in lower case: the stored row and whether the item is
 * active, and the codes of its twin (the item its Kembaran points to, and the one whose Kembaran points to it). `takLengkap`: the item's twin
 * may be in a store whose catalogue the device does not hold. That store also hides an old-stock item that points to this one, so then it
 * is true for every item that is not known to have its twin in a store that is held.
 */
function simpananKatalog(grup: readonly GrupItem[], katalog: KatalogDikenal) {
  const simpan = new Map<string, { row: BarisKatalog; aktif: boolean }>();
  const kodeDariId = new Map<string, string>();
  for (const rows of Object.values(katalog)) {
    for (const row of rows ?? []) {
      const k = row.kode.toLowerCase();
      simpan.set(k, { row, aktif: row.aktif || (simpan.get(k)?.aktif ?? false) });
      kodeDariId.set(row.barangId, k);
    }
  }
  const tujuan = new Map<string, string>();
  for (const [k, { row }] of simpan) {
    const y = row.kembaranId ? kodeDariId.get(row.kembaranId) : undefined;
    if (y !== undefined) tujuan.set(k, y);
  }
  for (const g of grup) {
    const y = sel(g.barang.o);
    if (y !== null) tujuan.set(g.kode.toLowerCase(), y.toLowerCase());
  }
  const penunjuk = new Map<string, string[]>();
  for (const [x, y] of tujuan) penunjuk.set(y, [...(penunjuk.get(y) ?? []), x]);
  const kembaran = (k: string): string[] => [...(tujuan.has(k) ? [tujuan.get(k)!] : []), ...(penunjuk.get(k) ?? [])];
  const adaTakTerbaca = Object.values(katalog).some((rows) => !rows);
  const takLengkap = (k: string) => (adaTakTerbaca || Boolean(simpan.get(k)?.row.kembaranId)) && !kembaran(k).some((y) => simpan.has(y));
  return { simpan, kembaran, takLengkap };
}

/** [rev 3.56] A Toqoo name that several items of one store go by. */
export interface NamaToqooSama {
  nama: string;
  /** the items: those of the file by row of sheet Barang, then stored items that are not in the file (`baris` null) */
  barang: { kode: string; baris: number | null }[];
}

/**
 * [rev 3.56] Per store kode, the Toqoo names that two or more items of the store will go by once the file is loaded, at least one of them in
 * the file: the opening load cannot tell whose sale such a name is and only lists it. (Twins are always in two stores, so the two are never
 * each other's twin.) Names are compared as that load compares them (rapi), cut at 100 characters as they are stored, and an active item
 * without a name goes by its active twin's, as there.
 */
export function namaToqooSama(grup: readonly GrupItem[], cocok: CocokToqoo, katalog: KatalogDikenal): Record<string, NamaToqooSama[]> {
  const { simpan, kembaran } = simpananKatalog(grup, katalog);
  const pemegang = pemegangId(grup);
  const potong = (n: string) => [...n].slice(0, PANJANG_NAMA_TOQOO).join("");
  const dikirim = new Map(cocok.kirim.map((x) => [x.row.kode_toqoo.toLowerCase(), potong(x.row.nama_toqoo)]));
  const nama = new Map<string, string[]>();
  const beri = (k: string, n: string) => nama.set(k, [...(nama.get(k) ?? []), n]);
  for (const x of cocok.kirim) beri(x.kode.toLowerCase(), potong(x.row.nama_toqoo));
  for (const [k, { row }] of simpan) {
    const id = barisToqoo(row.kodeToqoo).map((x) => x.toLowerCase());
    const n = barisToqoo(row.namaToqoo);
    // a stored name goes where its ID goes, and gives way to the name that is sent for that ID
    if (n.length === id.length) id.forEach((x, i) => { if (!dikirim.has(x)) beri(pemegang.get(x) ?? k, n[i]!); });
    else {
      // which ID a name belongs to is not known: one that is sent for an ID of this item is counted where it is sent, the rest stays here
      const ganti = new Set(id.map((x) => rapi(dikirim.get(x))));
      for (const x of n) if (!ganti.has(rapi(x))) beri(k, x);
    }
  }
  const baris = new Map(grup.map((g) => [g.kode.toLowerCase(), g] as const));
  const toko = new Map([...Object.entries(katalog).flatMap(([t, rows]) => (rows ?? []).map((x) => [x.kode.toLowerCase(), t] as const)), ...grup.map((g) => [g.kode.toLowerCase(), g.toko] as const)]);
  const aktif = (k: string) => simpan.get(k)?.aktif ?? true;
  const perToko = new Map<string, Map<string, { nama: string; kode: Set<string> }>>();
  for (const [k, t] of toko) {
    const pinjam = !nama.has(k) && aktif(k) ? kembaran(k).filter(aktif).flatMap((y) => nama.get(y) ?? []) : [];
    for (const n of nama.get(k) ?? pinjam) {
      const perNama = perToko.get(t) ?? new Map<string, { nama: string; kode: Set<string> }>();
      const x = perNama.get(rapi(n)) ?? { nama: n, kode: new Set<string>() };
      x.kode.add(k);
      perToko.set(t, perNama.set(rapi(n), x));
    }
  }
  const hasil: Record<string, NamaToqooSama[]> = {};
  for (const [t, perNama] of perToko) {
    const sama = [...perNama.values()].filter((x) => x.kode.size > 1 && [...x.kode].some((k) => baris.has(k))).map((x) => ({
      nama: x.nama,
      barang: [...x.kode].map((k) => ({ kode: baris.get(k)?.kode ?? simpan.get(k)!.row.kode, baris: baris.has(k) ? Number(baris.get(k)!.barang.baris) : null }))
        .sort((x, y) => (x.baris ?? Infinity) - (y.baris ?? Infinity) || x.kode.localeCompare(y.kode)),
    })).sort((x, y) => x.barang[0]!.baris! - y.barang[0]!.baris!);
    if (sama.length) hasil[t] = sama;
  }
  return hasil;
}

/** The names as parts of their own, per store (as the item parts), each at most `batas` bytes. */
export function bagiBagianToqoo(kirim: CocokToqoo["kirim"], batas: number = BATAS_BYTE_BAGIAN): Bagian[] {
  const hasil: Bagian[] = [];
  for (const toko of [...new Set(kirim.map((k) => k.toko))].sort()) {
    let kini: BarisToqoo[] | null = null;
    let ukuran = 0;
    for (const { row } of kirim.filter((k) => k.toko === toko)) {
      const u = ukuranBaris(row);
      if (!kini || ukuran + u > batas) {
        kini = [];
        hasil.push({ toko, barang: [], satuan_harga: [], toqoo: kini, jumlah: { barang: 0, satuan: 0, harga: 0 } });
        ukuran = 0;
      }
      kini.push(row);
      ukuran += u;
    }
  }
  return hasil;
}
