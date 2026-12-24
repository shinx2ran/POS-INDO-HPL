// The opening load (spec 4.5 "Opening load", 11.2): reads the owner's files, checks every row the way the
// database will, builds the muat_saldo_awal payloads with their control totals, and calls the action through
// jalankan_aksi_pipa (jalur T, owner role). Used by tools/muat-saldo-awal.mjs; the tests drive the CLI.
//
// Nothing is written unless the caller asks (`coba: false`): the dry run calls the action inside a
// transaction that is rolled back (spec 11.2 step 5.1), so the database's own refusals show up too.
//
// Numbers: money and quantities are BigInt (tools/lib/angka.mjs); nothing is held as a float. A row problem
// carries the Excel row number of the sheet it came from.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { UANG_MAKS, biayaSatuan, hariIniWib, milliDariTeks, nilaiBaris, parseQty, parseRupiah, parseTanggal, tambahHari, tampilQty, tampilRupiah, teksQty } from "./angka.mjs";
import { LABEL_PENJUALAN, PETA_SATUAN, hitungPenjualan, waktuToqoo } from "./penjualan-hitung.mjs";
import { MULAI_JUAL_ASLI } from "./tahap.mjs";
import { bukaBuku } from "./xlsx.mjs";

export const LEMBAR_HARGA = "Satuan & Harga";
export const LEMBAR_PIUTANG = "Piutang awal";
/** [Builder decision] The count file (the "opening-load Excel", spec 4.5): every sheet whose name starts with
 *  "Hitung" is read; row 1 is the header and the columns are found by it: "Kode barang" and "Qty" (in base
 *  units), and [rev 3.11] (decision 253) the optional "Jam" (the time written on the paper sheet), read only with
 *  the count-day sales, and [rev 3.56] the optional "Tanggal" (JUDUL_TANGGAL: the date the row was counted, for a count
 *  over several days; the rows of a sheet without one were counted on --tanggal-hitung), read with the Jam only; other
 *  columns (name) are not read, but another heading that speaks of a date stops the run, and so does, with the count-day sales,
 *  a column of dates under any other heading. A sheet of another name, visible or hidden, with the headings "Kode barang" and
 *  "Qty" stops the run too, and so does a second column of codes, quantities or times on a sheet that is read.
 *  Several sheets of one item are summed; [rev 3.56] the same row twice (item, quantity and time) stops the run.
 *  [rev 3.56] The optional "Satuan" or "Unit" is only compared: a unit there, or in brackets behind "Qty", that is not the item's
 *  base unit stops the run. */
export const AWALAN_LEMBAR_HITUNG = "hitung";
/** [rev 3.56] The headings of the count date column, as kunciJudul writes them. */
const JUDUL_TANGGAL = new Set(["tanggal", "tgl", "tanggalhitung", "tglhitung", "haritanggal", "tanggalopname", "tglopname"]);
/** [rev 3.56] The report line of a load that had no row to load and so made no call (its exit code is 0 as well). One
 *  constant for the tool that writes it and for the bucket wrapper that turns it into "NOTHING was loaded" and exit 3. */
export const TANDA_TANPA_BARIS = "Tidak ada panggilan ke database: tidak ada baris untuk dimuat.";
/** [rev 3.56] The report line of a run that stopped because a --lanjut-tanpa or --muat-juga entry names no row of the file. */
export const TANDA_DAFTAR_TIDAK_COCOK = "Daftar baris tidak cocok dengan berkas: ada baris di daftar yang tidak ada di berkas. Tidak ada yang dimuat.";
/** [rev 3.56] The report line `<this><n>`: rows of the file really left out on request; only when --lanjut-tanpa is given. */
export const AWALAN_BARIS_DILEWATI = "Jumlah baris yang benar-benar dilewati atas permintaan (--lanjut-tanpa): ";
/** [rev 3.56] The heading of the debt rows that are loaded in no store, and the report line `<this><n>` with their number;
 *  both only when there are such rows. */
export const TANDA_TIDAK_DIMUAT = "TIDAK DIMUAT di toko mana pun - utang 2026 atas Toko kedua (tulis ulang di bawah CV, lalu muat sebagai batch CV):";
export const AWALAN_BARIS_TIDAK_DIMUAT = "Jumlah baris yang tidak dimuat di toko mana pun: ";
/** [rev 3.56] The report lines `<this><n>`: sales rows taken out of the count, and those listed for a hand check; only with --penjualan. */
export const AWALAN_PENJUALAN_DIKURANGI = "Jumlah baris penjualan yang dikurangi dari hitungan: ";
export const AWALAN_PENJUALAN_TIDAK_DIKURANGI = "Jumlah baris penjualan yang TIDAK dikurangi (periksa dengan tangan): ";
/** [rev 3.56] The report line `<this><n>`: a pair's sales typed before its old stock was counted (their note stands above it); with
 *  --penjualan. */
export const AWALAN_KEMBAR_SEBELUM = "Penjualan barang kembar sebelum stok lamanya dihitung, jumlah baris (cocokkan dengan jam hitung kembarannya): ";
/** [rev 3.56] The report line `<this><n>`: the visible sheets of the count file that were not read; with --hitung. */
export const AWALAN_LEMBAR_TIDAK_DIBACA = "Jumlah lembar terlihat yang tidak dibaca di berkas hitungan: ";
/** [rev 3.56] The report line `<this><n>`: the hidden sheets with content of the count file, none of which is read; with --hitung. */
export const AWALAN_LEMBAR_TERSEMBUNYI = "Jumlah lembar tersembunyi yang tidak dibaca di berkas hitungan: ";
/** [rev 3.56] The report line `<this><n>`: the count rows that repeat an earlier one (tandaiBarisGanda); with --hitung. */
export const AWALAN_BARIS_GANDA = "Jumlah baris hitungan yang ada dua kali (barang, jumlah dan jam hitungnya sama): ";
/** [rev 3.56] The report lines `<this><n>`: count rows whose Jam may have been meant otherwise (a number such as 0.45; a time before
 *  DINI on a row with a Tanggal), and whether the export ends before the last count time. They stop nothing: an honest file has
 *  such rows too. With --penjualan. */
export const AWALAN_JAM_ANGKA = "Jumlah baris hitungan yang jamnya angka di bawah 1 (0,45 dibaca 10:48): ";
export const AWALAN_JAM_DINI = "Jumlah baris hitungan dengan jam sebelum 06:00: ";
export const AWALAN_EKSPOR_BERAKHIR = "Ekspor penjualan berakhir sebelum jam hitung terakhir (1 = ya, 0 = tidak): ";
/** [rev 3.56] Said when a late sheet meets items already loaded, and as a line of its own in every load on top of an earlier one
 *  with rows without the Toqoo reports: a sold-out item has no opening layer that could tell. */
export const TANDA_HABIS_TERJUAL = 'Barang yang habis terjual pada muatan pertama TIDAK ada di daftar ini: buang juga baris barang yang tertulis "Habis terjual" di laporan muatan pertama.';
/** [rev 3.56] The report line `<this><n>`: the items of this load that already have opening stock; with --stok-tambahan. */
export const AWALAN_SUDAH_PUNYA_STOK = "Jumlah barang di berkas ini yang sudah punya stok awal: ";
/** [rev 3.56] The exit codes of tools/muat-saldo-awal.mjs that are not 0 (nothing wrong) or 1 (a problem: nothing was loaded),
 *  each with its fixed line. 4: the COMMIT of a real load got no answer. 5: the COMMIT was confirmed, then something failed. */
export const KELUAR_TIDAK_DIKETAHUI = 4;
export const TANDA_TIDAK_DIKETAHUI = "TIDAK DIKETAHUI apakah muatan ini sudah tercatat: sambungan ke database putus saat menyimpan. Jangan memuat lagi, jangan mengubah berkas dan jangan mengosongkan apa pun sebelum isi database diperiksa.";
export const KELUAR_SUDAH_DIMUAT = 5;
export const TANDA_SUDAH_DIMUAT = "Muatan ini SUDAH TERCATAT di database: jangan dijalankan lagi. Hanya laporannya yang tidak bisa ditulis.";
/** [rev 3.56] The refusal of the real cash float in production before the first day of the books (error output, exit code 1). */
export const TOLAK_MODAL_TERLALU_AWAL = `modal_awal in produksi is refused before ${MULAI_JUAL_ASLI} (WIB): a drawer session dated in December reads as rehearsal leftovers at the readiness check, and the float can be loaded only once per store. Load it on or after ${MULAI_JUAL_ASLI}. Nothing was run`;
export const HARI_JUAL_PERTAMA = { CV: "2027-01-03", TOKO2: "2027-01-03" };
/** The label of a store in column C of sheet Piutang awal (decision 32). */
export const LABEL_TOKO = { CV: "CV", TOKO2: "Toko kedua" };
/** 2026 debts of Toko kedua are loaded in neither store (templates notes; spec 4.5). */
const AWAL_2027 = "2027-01-01";
const AWALAN_BELUM = "Belum dicek dengan pelanggan saat dimuat";
/** [rev 3.56] A count row's Tanggal further than this many days from --tanggal-hitung, before or after, is a typing error. */
const SELISIH_HARI_HITUNG = 14;
/** [rev 3.56] A Jam before DINI (seconds of the day) is a slip for the afternoon (1:45 for 13:45) or a count after midnight: only a row
 *  with a Tanggal of its own says which, so without one it stops the run. */
const DINI = 6 * 3600;
/** [rev 3.56] The usual cause of a wrong year, in the owner's words. */
const SEBAB_TAHUN = "mungkin salah tahun, karena Excel mengisi tahun berjalan bila hanya hari dan bulan yang diketik";

const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim().toLowerCase();
/** A heading compared without case, spaces, dots, colons, slashes and hyphens ("Hari/Tanggal:" is haritanggal). */
const kunciJudul = (s) => norm(s).replace(/[\s.:/-]/g, "");
/** The Excel letter(s) of a column counted from 0. */
const hurufKolom = (k) => (k < 26 ? "" : hurufKolom(Math.floor(k / 26) - 1)) + String.fromCharCode(65 + (k % 26));
const teks = (sel) => (sel === null || sel === undefined ? "" : typeof sel === "number" ? String(sel) : String(sel).trim());
const kosong = (sel) => sel === null || sel === undefined || (typeof sel === "string" && sel.trim() === "");

/** [rev 3.56] Any text on one line: a run of line breaks and other control characters becomes one space. A cell, a sheet name or a
 *  name in the database must not be able to write a line of its own, which the bucket wrapper would read as the tool's. */
export const satuBaris = (t) => String(t).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ");

/** A short, plain description of a problem for the owner. */
export class Laporan {
  constructor() {
    this.baris = [];
  }
  /** @param {string} t */
  tulis(t = "") {
    this.baris.push(satuBaris(t));
  }
  toString() {
    return this.baris.join("\n");
  }
}

/**
 * One item of an approved opening count (HasilHitungAwal, 8.2): its quantity in base units as numeric(14,3) text and its
 * reference time (`us` microseconds since the epoch, exact; `hari` its WIB date; `tampil` WIB wall clock) and, when the
 * item was counted at several times, the earliest (`awalUs`, `awalTampil`; decision 253).
 * @typedef {{ kode: string, nama: string, satuan_dasar: string, qty: string, penghitung: string,
 *   acuan: { us: bigint, hari: string, tampil: string, awalUs?: bigint, awalTampil?: string, presisi?: "detik" | "menit" } }} Awal
 */

/**
 * One problem found in a file. `lembar` and `baris` are the sheet and its Excel row; `skip` says whether
 * --lanjut-tanpa may leave the row out (a row problem) or not (an item-level problem).
 * @typedef {{ kode: string, lembar: string, baris: number | null, pesan: string, skip: boolean }} Masalah
 */

/**
 * Reads a file of row numbers (--lanjut-tanpa, --muat-juga): one entry per line, `<baris>` (that row in every
 * sheet read) or `<lembar>!<baris>`; blank lines and lines starting with # are ignored. [Builder decision]
 * [rev 3.56] `takCocok(rows)`: the entries, as written, that name none of the file's rows.
 * @param {string | undefined} berkas
 * @returns {{ ada: (lembar: string, baris: number) => boolean, jumlah: number, takCocok: (baris: { lembar: string, baris: number }[]) => string[] }}
 */
export function bacaDaftarBaris(berkas) {
  const semua = new Set();
  const perLembar = new Set();
  if (!berkas) return { ada: (_l, _b) => false, jumlah: 0, takCocok: () => [] };
  let jumlah = 0;
  /** @type {Map<string, string>} the entry's key -> as written */
  const tertulis = new Map();
  for (const [i, mentah] of fs.readFileSync(berkas, "utf8").split(/\r?\n/).entries()) {
    const t = mentah.trim();
    if (t === "" || t.startsWith("#")) continue;
    const m = /^(?:(.+)!)?(\d+)$/.exec(t);
    if (!m || Number(m[2]) < 1) throw new Error(`${berkas} line ${i + 1}: expected a row number or <sheet>!<row number>, got "${t}"`);
    if (m[1]) perLembar.add(`${norm(m[1])}!${Number(m[2])}`);
    else semua.add(Number(m[2]));
    tertulis.set(m[1] ? `${norm(m[1])}!${Number(m[2])}` : String(Number(m[2])), t);
    jumlah++;
  }
  return {
    ada: (lembar, baris) => semua.has(baris) || perLembar.has(`${norm(lembar)}!${baris}`),
    jumlah,
    takCocok: (baris) => {
      const ada = new Set(baris.flatMap((b) => [String(b.baris), `${norm(b.lembar)}!${b.baris}`]));
      return [...tertulis].filter(([k]) => !ada.has(k)).map(([, t]) => t);
    },
  };
}

/** [rev 3.56] A row list that names a row the file does not have was made for another file: a problem, nothing is loaded. */
function periksaDaftarBaris(opsi, daftar, barisBerkas, masalah) {
  const salah = daftar.takCocok(barisBerkas);
  if (salah.length > 0) {
    masalah.push({ kode: "daftar_tidak_cocok", lembar: opsi, baris: null, skip: false, pesan: `tidak ada baris yang cocok untuk: ${salah.join(", ")}` });
  }
}

export const sha256Hex = (data) => crypto.createHash("sha256").update(data).digest("hex");

/** The batch's file hash: over the bytes of the files given. [rev 3.56] For stok that is the count file ALONE (it was the count
 *  and the item file): the database refuses a hash that the store already loaded for this jenis, and saving the item file again
 *  must not make a second load of the same count possible. */
export function hashBerkas(jenis, daftar) {
  const h = crypto.createHash("sha256");
  h.update(`${jenis}\n`);
  for (const f of daftar) h.update(`${sha256Hex(fs.readFileSync(f))}\n`);
  return h.digest("hex");
}

/** [Builder decision] The float has no file: its hash is over its own facts, batch number included. */
export function hashModal(kodeToko, jumlah, nomorBatch) {
  return sha256Hex(`modal_awal|${kodeToko}|${jumlah}|${nomorBatch}`);
}

/** The hash of the deliberate empty stock batch (--stok-nol): fixed per store, so a second run is refused as already loaded. */
export function hashStokNol(kodeToko) {
  return sha256Hex(`stok-nol:${kodeToko}`);
}

/** The store row by its Kode, or a thrown reason. */
export async function cariToko(klien, kode) {
  const r = await klien.query("SELECT id, kode, nama, mulai_jual::text AS mulai_jual, aktif FROM toko WHERE kode = $1", [kode]);
  if (r.rowCount === 0) throw new Error(`Toko "${kode}" tidak ada di database`);
  if (!r.rows[0].aktif) throw new Error(`Toko "${kode}" tidak aktif`);
  return r.rows[0];
}

/** The owner to act as: --uid, or the store's only active pemilik. */
export async function cariPemilik(klien, tokoId, uid) {
  if (uid) return uid;
  const r = await klien.query(
    `SELECT k.pengguna_uid FROM keanggotaan_toko k JOIN pengguna p ON p.uid = k.pengguna_uid
      WHERE k.toko_id = $1 AND k.peran = 'pemilik' AND k.aktif AND p.aktif ORDER BY k.pengguna_uid`,
    [tokoId],
  );
  if (r.rowCount !== 1) throw new Error(`--uid is needed: the store has ${r.rowCount} active pemilik, not exactly one`);
  return r.rows[0].pengguna_uid;
}

/** The next free batch number: <KODE>-STOK-<n>, <KODE>-PIUTANG-<n>, <KODE>-MODAL-<n>. */
export async function nomorBatchBerikut(klien, tokoId, kodeToko, jenis) {
  const sandi = { stok: "STOK", piutang_awal: "PIUTANG", modal_awal: "MODAL" }[jenis];
  const awal = `${kodeToko}-${sandi}-`;
  const r = await klien.query("SELECT nomor_batch FROM batch_saldo_awal WHERE toko_id = $1 AND jenis = $2", [tokoId, jenis]);
  let maks = 0;
  for (const { nomor_batch: n } of r.rows) {
    if (n.startsWith(awal) && /^\d+$/.test(n.slice(awal.length))) maks = Math.max(maks, Number(n.slice(awal.length)));
  }
  return `${awal}${maks + 1}`;
}

/** Row 1 must carry the template's headings in the columns the tool reads (a heading may continue after the expected words). */
function periksaHeader(baris1, harapan, lembar, berkas) {
  for (const [kol, nama] of harapan) {
    if (!norm(baris1[kol]).startsWith(norm(nama))) {
      throw new Error(`${path.basename(berkas)}, lembar "${lembar}": kolom ${String.fromCharCode(65 + kol)} harus berjudul "${nama}" (ditemukan: "${teks(baris1[kol])}"). Apakah ini berkas yang benar?`);
    }
  }
}

// ---------------------------------------------------------------------------------------------- stock

/**
 * Builds the 'stok' batch from the count (the count file, or an approved opening count's HasilHitungAwal rows) and
 * the item file; with `penjualan`, takes out the count-day sales made after each item's reference time (4.9).
 * `sekarang` is the moment of the run: a count date or time later than it is a problem [rev 3.56]. `sudahDimuat` (with
 * --stok-tambahan) holds the codes of the items that already have an opening layer, `tambahan` says that an earlier load had
 * rows [rev 3.56].
 * @param {import("pg").Client} klien
 * @param {{ toko: { id: string, kode: string }, hitung?: string, opname?: Awal[], barang: string,
 *   lanjutTanpa: ReturnType<typeof bacaDaftarBaris>, tanggalHitung?: string, sekarang?: Date, sudahDimuat?: string[], tambahan?: boolean,
 *   penjualan?: { penjualan: ReturnType<typeof import("./penjualan-hitung.mjs").bacaPenjualan>, stokToqoo: Map<string, Set<string>> } }} o
 */
export async function siapkanStok(klien, o) {
  /** @type {Masalah[]} */
  const masalah = [];
  /** @type {{ lembar: string, baris: number, alasan: string }[]} */
  const dilewati = [];
  /** @type {{ lembar: string, baris: number | null, kode: string, qtyMentah: string | number | null, milli?: bigint, acuan?: Awal["acuan"] }[]} */
  let hitung;
  let lembarDibaca = [];
  let lembarLain = [];
  let lembarTersembunyi = [];
  if (o.opname) {
    // one row per item, the quantity already exact base units in thousandths (numeric(14,3) text)
    hitung = o.opname.map((h) => ({ lembar: `HasilHitungAwal (${h.kode})`, baris: null, kode: h.kode, qtyMentah: h.qty, milli: milliDariTeks(h.qty), acuan: h.acuan }));
  } else {
    ({ hitung, lembarDibaca, lembarLain, lembarTersembunyi } = bacaHitung(/** @type {string} */ (o.hitung), o.lanjutTanpa, dilewati, masalah, o.tanggalHitung));
  }
  return { ...(await lanjutStok(klien, o, { masalah, dilewati, hitung, lembarDibaca })), lembarLain, lembarTersembunyi };
}

/**
 * The count file's rows: every visible sheet named Hitung..., columns found by row 1. Per sheet, `tanggal` says what became
 * of its date column [rev 3.56]: "dibaca", "kosong" (no cell filled), "tidak_ada", or "masalah" (its heading is a problem).
 * [rev 3.56] `lembarLain`: the names of the other visible sheets, `lembarTersembunyi`: those of the hidden ones with content; one
 * of either that looks like a count sheet is a problem. With `tanggalHitung` (the count-day sales) a column of dates that is
 * not read is one too.
 */
function bacaHitung(berkas, lanjutTanpa, dilewati, masalah, tanggalHitung) {
  const bukuHitung = bukaBuku(berkas);
  const lembarHitung = bukuHitung.namaLembar().filter((n) => norm(n).startsWith(AWALAN_LEMBAR_HITUNG));
  const sembunyi = bukuHitung.lembarTersembunyi().filter((n) => norm(n).startsWith(AWALAN_LEMBAR_HITUNG));
  if (sembunyi.length > 0) {
    throw new Error(`${path.basename(berkas)}: lembar "${sembunyi[0]}" tersembunyi (hidden) tetapi namanya diawali "Hitung": tampilkan atau hapus lembar itu, supaya tidak ada hitungan yang ikut atau tertinggal tanpa terlihat`);
  }
  if (lembarHitung.length === 0) {
    throw new Error(`${path.basename(berkas)}: tidak ada lembar yang namanya diawali "Hitung" (lembar hitung: "Hitung", "Hitung 2", ...)`);
  }
  // [rev 3.56] a count on a sheet of another name must not be missing unseen
  const sembunyiSemua = new Set(bukuHitung.lembarTersembunyi());
  const lembarLain = bukuHitung.namaLembar().filter((n) => !sembunyiSemua.has(n) && !lembarHitung.includes(n));
  const lembarTersembunyi = bukuHitung.namaLembar().filter((n) => sembunyiSemua.has(n) && bukuHitung.bacaLembar(n).some((r) => (r ?? []).some((sel) => !kosong(sel))));
  for (const nama of [...lembarLain, ...lembarTersembunyi]) {
    if (norm(nama) === "petunjuk") continue; // instructions, which may show an example of the headings: named in the report only
    const mirip = bukuHitung.bacaLembar(nama).slice(0, 30).map((r) => (r ?? []).map(norm)).some((r) => r.some(judulKode) && r.some(judulQty));
    if (mirip) {
      masalah.push({ kode: "lembar_hitung_tidak_dibaca", lembar: nama, baris: null, skip: false,
        pesan: sembunyiSemua.has(nama)
          ? 'lembar ini tersembunyi (hidden) dan punya judul "Kode barang" dan "Qty", tetapi tidak dibaca. Bila isinya hitungan, tampilkan lembar itu (Unhide) dan ganti namanya supaya diawali "Hitung"; bila bukan, hapus lembar itu'
          : 'lembar ini punya judul "Kode barang" dan "Qty" tetapi tidak dibaca, karena namanya tidak diawali "Hitung". Bila isinya hitungan, ganti nama lembarnya supaya diawali "Hitung"; bila bukan, hapus lembar itu' });
    }
  }
  /** @type {{ lembar: string, baris: number, kode: string, qtyMentah: string | number | null, jamMentah: string | number | null,
   *   tanggalMentah: string | number | null, satuanMentah: string[], date1904: boolean }[]} */
  const hitung = [];
  /** @type {{ nama: string, baris: number, tanggal: "dibaca" | "kosong" | "tidak_ada" | "masalah" }[]} */
  const lembarDibaca = [];
  /** @type {{ lembar: string, baris: number }[]} */
  const barisBerkas = [];
  for (const nama of lembarHitung) {
    const rows = bukuHitung.bacaLembar(nama);
    let isi = 0;
    let adaTanggal = false;
    const judul = (rows[0] ?? []).map(norm);
    const kKode = judul.findIndex(judulKode);
    const kQty = judul.findIndex(judulQty);
    // [rev 3.11] (decision 253) optional: the time written on the paper sheet, read only with --penjualan
    const kJam = judul.findIndex(judulJam);
    // [rev 3.56] optional: the row's own count date, read only with its Jam. A date column is never passed over: a heading
    // that speaks of a date and is not a known one, or a second date column, is a problem
    const kunci = (rows[0] ?? []).map(kunciJudul);
    const kolomTanggal = [...kunci.keys()].filter((c) => JUDUL_TANGGAL.has(kunci[c]));
    const kTanggal = kolomTanggal.length === 1 ? kolomTanggal[0] : -1;
    const judulSalah = (pesan) => masalah.push({ kode: "judul_tanggal", lembar: nama, baris: 1, skip: false, pesan });
    if (kolomTanggal.length > 1) {
      judulSalah(`Ada lebih dari satu kolom tanggal (${kolomTanggal.map((c) => `"${teks(rows[0][c])}"`).join(", ")}): sisakan satu, yang berisi tanggal barang dihitung`);
    }
    const kolomLain = [...kunci.keys()].filter((c) => !JUDUL_TANGGAL.has(kunci[c]) && /tgl|tanggal/.test(kunci[c]));
    for (const c of kolomLain) {
      judulSalah(`Judul kolom ${hurufKolom(c)} "${teks(rows[0][c])}" menyebut tanggal tetapi tidak dikenal. Bila isinya tanggal barang dihitung, ganti judulnya menjadi Tanggal; bila bukan, hapus kolom itu`);
    }
    // [rev 3.56] which of two is the counted one cannot be told, and a second table beside the first would not be read
    for (const [sebutan, cocok, isinya] of /** @type {const} */ ([
      ["Kode barang", judulKode, "kode barang"], ["Qty", judulQty, "jumlah hasil hitungan"], ["Jam", judulJam, "jam barang dihitung"]])) {
      const kolom = [...judul.keys()].filter((c) => cocok(judul[c]));
      if (kolom.length < 2) continue;
      masalah.push({ kode: "judul_ganda", lembar: nama, baris: 1, skip: false,
        pesan: `Ada lebih dari satu kolom ${sebutan} (${kolom.map((c) => `${hurufKolom(c)} "${teks(rows[0][c])}"`).join(", ")}): sisakan satu, yang berisi ${isinya}. Bila itu tabel kedua di samping tabel pertama, pindahkan isinya ke bawah tabel pertama, atau ke lembar lain yang namanya diawali "Hitung"` });
    }
    if (kKode < 0 || kQty < 0) {
      throw new Error(`${path.basename(berkas)}, lembar "${nama}": baris 1 harus punya kolom "Kode barang" dan "Qty" (ditemukan: ${(rows[0] ?? []).map(teks).filter(Boolean).join(" | ") || "kosong"}). Apakah ini berkas yang benar?`);
    }
    // [rev 3.56] a unit in the file is never passed over: 3 "dus" of 15 would be loaded as 3. (n1L-2) What stands in the
    // brackets may be no unit at all ("hasil hitung"), so the sentence does not say that the numbers are wrong
    if ([...judul[kQty].matchAll(/[([]([^)\]]*)/g)].some(([, t]) => !["", "satuandasar", "satuanterkecil"].includes(kunciJudul(t)))) {
      masalah.push({ kode: "judul_qty_satuan", lembar: nama, baris: 1, skip: false,
        pesan: `Judul kolom Qty memuat tulisan dalam kurung ("${teks(rows[0][kQty])}"). Qty harus dalam satuan dasar (terkecil) tiap barang. Bila angkanya sudah begitu, cukup ganti judulnya menjadi Qty; bila belum, ubah dulu angkanya (misalnya 3 dus isi 15 menjadi 45)` });
    }
    const kolomSatuan = [...kunci.keys()].filter((c) => kunci[c] === "satuan" || kunci[c] === "unit");
    const dibaca = new Set([kKode, kQty, kJam, ...kolomTanggal, ...kolomLain, ...kolomSatuan]);
    /** [rev 3.56] the columns that are not read and hold a date in a stock row, whatever stands above them */
    const kolomBertanggal = new Set();
    for (let i = 1; i < rows.length; i++) {
      const rr = rows[i] ?? [];
      if (kTanggal >= 0 && !kosong(rr[kTanggal])) adaTanggal = true; // also on a row without an item (the date once at the top)
      const r = [rr[kKode] ?? null, rr[kQty] ?? null];
      if (kosong(r[0]) && kosong(r[1])) continue;
      isi++;
      if (tanggalHitung) rr.forEach((sel, c) => !dibaca.has(c) && miripTanggal(sel, tanggalHitung, bukuHitung.date1904) && kolomBertanggal.add(c));
      barisBerkas.push({ lembar: nama, baris: i + 1 });
      if (lanjutTanpa.ada(nama, i + 1)) {
        dilewati.push({ lembar: nama, baris: i + 1, alasan: "--lanjut-tanpa" });
        continue;
      }
      hitung.push({ lembar: nama, baris: i + 1, kode: teks(r[0]), qtyMentah: r[1] ?? null, jamMentah: kJam >= 0 ? (rr[kJam] ?? null) : null,
        tanggalMentah: kTanggal >= 0 ? (rr[kTanggal] ?? null) : null, satuanMentah: kolomSatuan.map((c) => teks(rr[c])).filter(Boolean), date1904: bukuHitung.date1904 });
    }
    for (const c of [...kolomBertanggal].sort((x, y) => x - y)) {
      judulSalah(`Kolom ${hurufKolom(c)} tidak dibaca, padahal berisi tanggal di baris barang. Bila isinya tanggal barang dihitung, tulis judul Tanggal di baris 1 kolom itu; bila bukan, hapus kolom itu`);
    }
    lembarDibaca.push({ nama, baris: isi,
      tanggal: kTanggal >= 0 ? (adaTanggal ? "dibaca" : "kosong") : kolomTanggal.length + kolomLain.length + kolomBertanggal.size > 0 ? "masalah" : "tidak_ada" });
  }
  periksaDaftarBaris("--lanjut-tanpa", lanjutTanpa, barisBerkas, masalah);
  return { hitung, lembarDibaca, lembarLain, lembarTersembunyi };
}

/** The headings of the count sheet's columns, given as `norm` writes them. [rev 3.56] The one rule for finding a column and for
 *  refusing a second one, so a heading that is accepted ("Jam:") is also read. */
const judulKode = (t) => ["kodebarang", "kode"].includes(kunciJudul(t));
const judulQty = (t) => kunciJudul(t).startsWith("qty");
const judulJam = (t) => kunciJudul(t) === "jam" || /^jam[^a-z]/.test(t);
/** [rev 3.56] A unit as compared with the base unit: Toqoo's short forms (PETA_SATUAN) written out. */
const satuanBaku = (t) => PETA_SATUAN[norm(t)] ?? norm(t);

/**
 * [rev 3.56] Whether a cell looks like a count date: a date written as text, or a number that is an Excel date within
 * SELISIH_HARI_HITUNG days of --tanggal-hitung. The file reader gives a date cell as its bare number, so the usual slip (the
 * right day in the wrong year, SEBAB_TAHUN) is looked for a year before and a year after as well.
 */
function miripTanggal(sel, tanggalHitung, date1904) {
  if (typeof sel === "string") return waktuToqoo(sel).ok;
  const t = parseTanggal(sel, date1904);
  if (!t.ok) return false;
  const tahun = Number(tanggalHitung.slice(0, 4));
  return [tahun - 1, tahun, tahun + 1].map((y) => `${y}${tanggalHitung.slice(4)}`)
    .some((h) => t.iso >= tambahHari(h, -SELISIH_HARI_HITUNG) && t.iso <= tambahHari(h, SELISIH_HARI_HITUNG));
}

/**
 * [rev 3.56] The rows of the count file that stand in it twice: the same item, quantity, date and time (to the minute), on one sheet
 * or two. Summed like other rows of an item, a copied sheet would double the stock, so they stop the run. A blank Jam or Tanggal
 * is the same as any other; without `tanggalHitung` neither is read, so the item and the quantity decide. A row counted 0 doubles nothing.
 * @param {{ h: any, kode: string, id: string, milli: bigint }[]} baris the rows that go into the sums, in the file's order
 * @param {string | undefined} tanggalHitung the date of a row without a Tanggal; only with the count-day sales
 * @returns {{ lembar: string, baris: number, sama: { lembar: string, baris: number }, kode: string, milli: bigint, waktu: string }[]}
 *   the rows that repeat an earlier one (`sama`, the first of them; that one repeats none itself)
 */
function tandaiBarisGanda(baris, tanggalHitung) {
  const pertama = new Map();
  const ganda = [];
  for (const { h, kode, id, milli } of baris) {
    if (milli === 0n) continue;
    const t = kosong(h.tanggalMentah) ? null : parseTanggal(h.tanggalMentah, h.date1904);
    const hari = t === null ? (tanggalHitung ?? "") : t.ok ? t.iso : teks(h.tanggalMentah);
    const j = parseJam(h.jamMentah);
    const jam = kosong(h.jamMentah) ? "" : j.ok ? j.tampil.slice(0, 5) : teks(h.jamMentah);
    const kunci = `${id}|${milli}`;
    const baru = { lembar: h.lembar, baris: h.baris, hari: t === null ? "" : hari, jam };
    const cocok = (x) => !tanggalHitung || [[x.hari, baru.hari], [x.jam, jam]].every(([a, b]) => a === "" || b === "" || a === b);
    const ada = (pertama.get(kunci) ?? []).find(cocok);
    const sama = ada && { lembar: ada.lembar, baris: ada.baris };
    if (!sama) pertama.set(kunci, [...(pertama.get(kunci) ?? []), baru]);
    else ganda.push({ lembar: h.lembar, baris: h.baris, sama, kode, milli, waktu: jam ? `jam ${hari ? `${hari} ` : ""}${jam}` : `${hari ? `tanggal ${hari}, ` : ""}tanpa jam` });
  }
  return ganda;
}

/**
 * [rev 3.56] The date column of each sheet: how many rows carry which date (for the report, `perTanggal`), and, on a sheet
 * that has a date, the rows without one as one problem: a merged cell keeps its value in its first row only, and such a row
 * must not be dated on --tanggal-hitung unseen. A row counted 0 without a Jam needs no date (its time is not used).
 */
function periksaKolomTanggal(lembarDibaca, hitung, tanggalHitung, masalah) {
  for (const l of lembarDibaca) {
    if (l.tanggal !== "dibaca") continue;
    const baris = hitung.filter((h) => h.lembar === l.nama);
    const perTanggal = new Map();
    for (const h of baris) {
      const t = kosong(h.tanggalMentah) ? null : parseTanggal(h.tanggalMentah, h.date1904);
      if (t?.ok) perTanggal.set(t.iso, (perTanggal.get(t.iso) ?? 0) + 1);
    }
    l.perTanggal = [...perTanggal].sort(([a], [b]) => (a < b ? -1 : 1));
    const tanpa = baris.filter((h) => {
      if (!kosong(h.tanggalMentah)) return false;
      const q = parseQty(h.qtyMentah);
      return !(q.ok && q.milli === 0n && kosong(h.jamMentah));
    });
    if (tanpa.length === 0) continue;
    const daftar = `${tanpa.slice(0, 20).map(lokasi).join(", ")}${tanpa.length > 20 ? ` dan ${tanpa.length - 20} baris lagi` : ""}`;
    masalah.push({ kode: "tanggal_kosong", lembar: l.nama, baris: null, skip: false,
      pesan: `Tanggal kosong di ${dua(tanpa.length)} (${daftar}), padahal lembar ini punya tanggal di baris lain. Isi Tanggal di setiap baris (sel yang digabung hanya menyimpan isinya di baris pertamanya), atau hapus kolom Tanggal bila seluruh lembar dihitung pada --tanggal-hitung ${tanggalHitung}` });
  }
}

/**
 * [rev 3.56] The Toqoo names for the load of one store, the only place where the twin rule for names is written. An item goes
 * by its own names; an active item without any goes by those of its active twin (the item its kembaran_id names, or the item
 * that names it), because in Toqoo a pair is one product and a Toqoo ID sits on one item only. The other store's items are
 * read only to recognise a name that both stores use; nothing of theirs is ever loaded.
 * @param {import("pg").Client} klien
 * @param {string} tokoId
 * @returns {Promise<{ namaToqoo: { barang_id: string, kode: string, nama_toqoo: string }[],
 *   namaLain: { barang_id: string, kode: string, toko: string, nama_toqoo: string }[],
 *   kembaran: Map<string, { id: string, kode: string, toko: string, stokLama: boolean }>,
 *   pinjam: Map<string, { kode: string, toko: string }>, kodeToqoo: Map<string, Set<string>> }>} `kembaran`: this store's items -> their twin, for pairs whose old
 *   stock (the item with kembaran_id) is active; `stokLama`: that twin is the old stock; `pinjam`: whose names an item borrowed;
 *   `kodeToqoo`: the Toqoo IDs (kode_kunci) of every item of both stores [rev 3.56]
 */
export async function bacaNamaToqoo(klien, tokoId) {
  const r = await klien.query(
    `SELECT b.id, b.kode, b.aktif, b.kembaran_id, t.kode AS toko, (b.toko_id = $1) AS toko_ini,
            ARRAY(SELECT bt.nama_toqoo FROM barang_toqoo bt WHERE bt.barang_id = b.id AND btrim(bt.nama_toqoo) <> '') AS nama,
            ARRAY(SELECT bt.kode_kunci FROM barang_toqoo bt WHERE bt.barang_id = b.id) AS id_toqoo
       FROM barang b JOIN toko t ON t.id = b.toko_id ORDER BY b.kode`, [tokoId]);
  const perId = new Map(r.rows.map((b) => [b.id, b]));
  const pasangan = new Map();
  for (const x of r.rows) {
    if (!x.kembaran_id || !x.aktif) continue; // old stock that is switched off makes no pair
    pasangan.set(x.id, { b: perId.get(x.kembaran_id), stokLama: false });
    pasangan.set(x.kembaran_id, { b: x, stokLama: true });
  }
  const hasil = { namaToqoo: [], namaLain: [], kembaran: new Map(), pinjam: new Map(), kodeToqoo: new Map(r.rows.map((b) => [b.id, new Set(b.id_toqoo)])) };
  for (const b of r.rows) {
    const p = pasangan.get(b.id);
    const pinjam = b.nama.length === 0 && b.aktif && p?.b.aktif && p.b.nama.length > 0;
    for (const nama_toqoo of pinjam ? p.b.nama : b.nama) {
      (b.toko_ini ? hasil.namaToqoo : hasil.namaLain).push({ barang_id: b.id, kode: b.kode, toko: b.toko, nama_toqoo });
    }
    if (!b.toko_ini) continue;
    if (p) hasil.kembaran.set(b.id, { id: p.b.id, kode: p.b.kode, toko: p.b.toko, stokLama: p.stokLama });
    if (pinjam) hasil.pinjam.set(b.id, { kode: p.b.kode, toko: p.b.toko });
  }
  return hasil;
}

/** Everything after the count rows are read: the item file, the database, the sums, the count-day sales, the cost. */
async function lanjutStok(klien, o, { masalah, dilewati, hitung, lembarDibaca }) {
  // 2. the item file's Satuan & Harga rows
  const bukuBarang = bukaBuku(o.barang);
  if (!bukuBarang.namaLembar().includes(LEMBAR_HARGA)) throw new Error(`${path.basename(o.barang)}: tidak ada lembar "${LEMBAR_HARGA}"`);
  const rowsHarga = bukuBarang.bacaLembar(LEMBAR_HARGA);
  periksaHeader(rowsHarga[0] ?? [], [[0, "Kode barang"], [1, "Satuan jual"], [6, "Harga modal"]], LEMBAR_HARGA, o.barang);
  /** @type {{ baris: number, kode: string, satuan: string, modal: string | number }[]} */
  const harga = [];
  for (let i = 1; i < rowsHarga.length; i++) {
    const r = rowsHarga[i] ?? [];
    if (kosong(r[0]) || kosong(r[6])) continue; // only a row with a Harga modal matters
    if (/CONTOH - hapus/i.test(teks(r[7]))) continue; // an example row of the template
    harga.push({ baris: i + 1, kode: teks(r[0]), satuan: teks(r[1]), modal: /** @type {any} */ (r[6]) });
  }

  // 3. the database: items and their units
  const kodeSemua = [...new Set([...hitung.map((h) => h.kode).filter(Boolean), ...harga.map((h) => h.kode)])];
  const rb = await klien.query(
    `SELECT u.k, b.id, b.kode, b.satuan_dasar, b.qty_pecahan_boleh, (b.toko_id = $2::uuid) AS toko_ini, bt.kode AS toko_kode
       FROM unnest($1::text[]) u(k) JOIN barang b ON b.kode_kunci = lower(btrim(u.k)) LEFT JOIN toko bt ON bt.id = b.toko_id`,
    [kodeSemua, o.toko.id],
  );
  const barangDari = new Map(rb.rows.map((x) => [x.k, x]));
  const ru = await klien.query("SELECT barang_id, satuan, isi::text AS isi FROM satuan_jual WHERE barang_id = ANY($1::uuid[])", [rb.rows.map((x) => x.id)]);
  const satuanDari = new Map();
  for (const u of ru.rows) {
    if (!satuanDari.has(u.barang_id)) satuanDari.set(u.barang_id, new Map());
    satuanDari.get(u.barang_id).set(norm(u.satuan), milliDariTeks(u.isi));
  }

  // 4. map and sum the count rows
  /** @type {Map<string, { barang: any, milli: bigint, dihitung?: bigint, dikurangi?: bigint, acuan?: Awal["acuan"], baris: { lembar: string, baris: number | null }[] }>} */
  const perBarang = new Map();
  // [rev 3.56] the run's own moment (WIB): no count can be dated after it
  const sekarang = o.sekarang ?? new Date();
  const hariIni = hariIniWib(sekarang);
  if (o.tanggalHitung) {
    periksaKolomTanggal(lembarDibaca, hitung, o.tanggalHitung, masalah);
  }
  const tanggalHitungNanti = o.tanggalHitung !== undefined && o.tanggalHitung > hariIni;
  if (tanggalHitungNanti) {
    masalah.push({ kode: "tanggal_hitung_belum_terjadi", lembar: "--tanggal-hitung", baris: null, skip: false,
      pesan: `${o.tanggalHitung} belum terjadi (hari ini ${hariIni}): periksa tahunnya` });
  }
  const dijumlah = []; // [rev 3.56] the rows of a count file that go into the sums
  // [rev 3.56] rows whose Jam is read as it stands but may have been meant otherwise: listed and counted, they stop nothing
  /** @type {{ lembar: string, baris: number | null, kode: string, angka: number, dibaca: string }[]} */
  const jamAngka = [];
  /** @type {{ lembar: string, baris: number | null, kode: string, tampil: string }[]} */
  const jamDini = [];
  for (const h of hitung) {
    const lok = { lembar: h.lembar, baris: h.baris };
    const tambah = (kode, pesan) => masalah.push({ kode, ...lok, pesan, skip: true });
    if (h.kode === "") {
      tambah("kode_kosong", "Kode barang kosong, padahal Qty terisi");
      continue;
    }
    const b = barangDari.get(h.kode);
    if (!b) {
      tambah("kode_tidak_ada", `Kode barang "${h.kode}" tidak ada di database (jalankan impor barang dari berkas yang sama, lalu muat lagi)`);
      continue;
    }
    if (!b.toko_ini) {
      tambah("barang_toko_lain", `Kode barang "${h.kode}" milik toko ${b.toko_kode}, bukan ${o.toko.kode}`);
      continue;
    }
    if (kosong(h.qtyMentah)) {
      tambah("qty_kosong", `Qty kosong untuk "${h.kode}" (tulis 0 bila memang kosong)`);
      continue;
    }
    const q = h.milli !== undefined ? { ok: true, milli: h.milli } : parseQty(h.qtyMentah);
    if (!q.ok) {
      tambah("qty_tidak_valid", `Qty "${teks(h.qtyMentah)}" untuk "${h.kode}": ${q.sebab}`);
      continue;
    }
    const satuanLain = (h.satuanMentah ?? []).find((x) => satuanBaku(x) !== satuanBaku(b.satuan_dasar));
    if (satuanLain !== undefined) {
      tambah("satuan_bukan_dasar", `Satuan "${satuanLain}" untuk "${h.kode}" bukan satuan dasarnya (${b.satuan_dasar}). Qty harus dalam satuan dasar: ubah Qty (misalnya 3 dus isi 15 menjadi 45), lalu tulis satuan dasarnya atau kosongkan sel Satuan`);
      continue;
    }
    const e = perBarang.get(b.id) ?? { barang: b, milli: 0n, baris: [] };
    e.milli += q.milli;
    e.baris.push(lok);
    if (h.acuan) e.acuan = h.acuan;
    perBarang.set(b.id, e);
    if (h.acuan === undefined) dijumlah.push({ h, kode: b.kode, id: b.id, milli: q.milli });
    if (o.tanggalHitung && h.acuan === undefined) {
      // the paper path with the count-day sales: each row's Jam on its count day (decision 253); never a guessed time
      if (kosong(h.jamMentah)) {
        if (q.milli > 0n) tambah("jam_kosong", `Jam kosong untuk "${h.kode}": dengan --penjualan setiap baris yang berisi stok perlu jam hitungnya (HH:MM, WIB)`);
        continue;
      }
      const j = parseJam(h.jamMentah);
      if (!j.ok) {
        tambah("jam_tidak_valid", `Jam "${teks(h.jamMentah)}" untuk "${h.kode}": ${j.sebab}`);
      } else if (typeof h.jamMentah === "number" && h.jamMentah > 0 && h.jamMentah < 1 && Number(h.jamMentah.toFixed(2)) === h.jamMentah) {
        jamAngka.push({ ...lok, kode: b.kode, angka: h.jamMentah, dibaca: j.tampil });
      }
      // [rev 3.56] the row's own Tanggal, else --tanggal-hitung; one that cannot be read is a problem, never the default
      const adaTanggal = !kosong(h.tanggalMentah);
      const t = adaTanggal ? parseTanggal(h.tanggalMentah, h.date1904) : { ok: true, iso: o.tanggalHitung };
      if (!adaTanggal && j.ok && j.detik < DINI) {
        tambah("jam_malam_tanpa_tanggal", `Jam ${j.tampil} untuk "${h.kode}" ada di malam hari (sebelum 06:00), padahal baris ini tidak punya Tanggal. Bila maksudnya siang atau sore, tulis cara 24 jam (13:45, bukan 1:45). Bila barangnya memang dihitung lewat tengah malam, isi tanggalnya di kolom Tanggal (di setiap baris lembar itu)`);
        continue;
      }
      if (!t.ok) tambah("tanggal_tidak_valid", `Tanggal "${teks(h.tanggalMentah)}" untuk "${h.kode}": ${t.sebab}`);
      else if (adaTanggal && t.iso > hariIni) {
        // [rev 3.56] read as it stands, the sales after this count would stay in the stock without a word
        tambah("tanggal_belum_terjadi", `Tanggal ${t.iso} untuk "${h.kode}" belum terjadi (hari ini ${hariIni}): ${SEBAB_TAHUN}. Ketik tanggalnya lengkap dengan tahun`);
        continue;
      } else if (adaTanggal && !tanggalHitungNanti
        && (t.iso < tambahHari(o.tanggalHitung, -SELISIH_HARI_HITUNG) || t.iso > tambahHari(o.tanggalHitung, SELISIH_HARI_HITUNG))) {
        tambah("tanggal_terlalu_jauh", `Tanggal ${t.iso} untuk "${h.kode}" lebih dari ${SELISIH_HARI_HITUNG} hari dari --tanggal-hitung ${o.tanggalHitung}: ${SEBAB_TAHUN}. Periksa Tanggal baris itu (lengkap dengan tahun) dan --tanggal-hitung`);
        continue;
      }
      if (!j.ok || !t.ok || (!adaTanggal && tanggalHitungNanti)) continue;
      const us = BigInt(Date.parse(`${t.iso}T00:00:00Z`) + j.detik * 1000 - 7 * 3_600_000) * 1000n;
      if (us > BigInt(sekarang.getTime()) * 1000n) {
        tambah("jam_belum_terjadi", `Jam hitung ${t.iso} ${j.tampil} untuk "${h.kode}" belum terjadi (sekarang ${jamWibTeks(sekarang)} WIB): periksa Jam dan tanggal hitungnya`);
        continue;
      }
      e.jam = e.jam ?? [];
      e.jam.push({ us, hari: t.iso, tampil: `${t.iso} ${j.tampil}` });
      if (j.detik < DINI) jamDini.push({ ...lok, kode: b.kode, tampil: `${t.iso} ${j.tampil}` });
    }
  }
  const barisGanda = tandaiBarisGanda(dijumlah, o.tanggalHitung);
  if (barisGanda.length > 0) {
    masalah.push({ kode: "baris_ganda", lembar: "Hitungan", baris: null, skip: false,
      // [rev 3.56] a time of its own is a way out only in a run that reads the Jam
      pesan: `${dua(barisGanda.length)} ada dua kali di berkas (${o.tanggalHitung ? "barang, jumlah dan jam hitungnya sama" : "barang dan jumlahnya sama; jam dan tanggal tidak dibaca tanpa laporan Toqoo"}; daftarnya di atas), jadi stoknya terhitung dua kali. Bila itu salinan, misalnya lembar "Hitung (2)" hasil menyalin lembar, hapus salinannya. Bila barangnya memang ada di dua tempat dengan jumlah yang sama, tulis sebagai SATU baris berisi jumlah keduanya${o.tanggalHitung ? ", atau beri baris kedua jam hitungnya sendiri di kolom Jam" : ""}` });
  }
  /** [rev 3.56] Per count day the earliest and the latest count time read, as HH:MM: only a person can see that 8:15 was 20:15. */
  const jamHitung = [...Map.groupBy([...perBarang.values()].flatMap((e) => e.jam ?? []), (x) => x.hari)].sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([hari, x]) => [hari, x.map((y) => y.tampil.slice(11, 16)).sort()]).map(([hari, x]) => ({ hari, awal: x[0], akhir: x[x.length - 1] }));
  if (o.tanggalHitung) {
    for (const e of perBarang.values()) {
      if (!e.jam?.length) continue;
      const urut = [...e.jam].sort((x, y) => (x.us < y.us ? -1 : x.us > y.us ? 1 : 0));
      const akhir = urut[urut.length - 1];
      e.acuan = { us: akhir.us, hari: akhir.hari, tampil: akhir.tampil, presisi: "menit", ...(urut[0].us < akhir.us ? { awalUs: urut[0].us, awalTampil: urut[0].tampil } : {}) };
    }
  }

  // 4a. the count-day sales (4.9): sold after the item was counted, so not on the shelf at the load
  let penjualan = null;
  if (o.penjualan) {
    const { namaToqoo, namaLain, kembaran, pinjam, kodeToqoo } = await bacaNamaToqoo(klien, o.toko.id);
    const rs = await klien.query(
      `SELECT s.barang_id, b.kode, s.satuan, s.isi::text AS isi FROM satuan_jual s JOIN barang b ON b.id = s.barang_id WHERE b.toko_id = $1 OR b.id = ANY($2::uuid[])`,
      [o.toko.id, [...pinjam.keys()].map((id) => kembaran.get(id)?.id)]); // [rev 3.56] and the units of a twin whose name is borrowed
    const satuanToko = new Map();
    const kodeBarang = new Map(namaToqoo.map((x) => [x.barang_id, x.kode]));
    for (const u of rs.rows) {
      if (!satuanToko.has(u.barang_id)) satuanToko.set(u.barang_id, new Map());
      satuanToko.get(u.barang_id).set(norm(u.satuan), milliDariTeks(u.isi));
      kodeBarang.set(u.barang_id, u.kode);
    }
    const dihitung = new Map([...perBarang].filter(([, e]) => e.acuan).map(([id, e]) => [id, { kode: e.barang.kode, acuan: /** @type {Awal["acuan"]} */ (e.acuan) }]));
    const lapisanAda = o.sudahDimuat && new Set(o.sudahDimuat);
    const sudahDimuat = lapisanAda && new Set([...perBarang].filter(([, e]) => lapisanAda.has(e.barang.kode)).map(([id]) => id));
    penjualan = { ...hitungPenjualan({ hitung: dihitung, namaToqoo, namaLain, kembaran, pinjam, kodeToqoo, sudahDimuat, tambahan: o.tambahan, satuan: satuanToko, kodeBarang, penjualan: o.penjualan.penjualan, stokToqoo: o.penjualan.stokToqoo }),
      namaKembaran: [...perBarang].filter(([id]) => pinjam.has(id)).map(([id, e]) => ({ kode: e.barang.kode, dari: pinjam.get(id) })).sort((x, y) => (x.kode < y.kode ? -1 : 1)) };
    masalah.push(...penjualan.masalah);
    for (const [id, e] of perBarang) {
      const d = penjualan.dikurangi.get(id);
      e.dihitung = e.milli;
      e.dikurangi = d?.milli ?? 0n;
      if (!d) continue;
      if (d.milli > e.milli) {
        // never below 0, never clamped: the count or the sales are wrong, and the owner decides which
        masalah.push({ kode: "stok_di_bawah_nol", lembar: LABEL_PENJUALAN, baris: null, skip: false,
          pesan: `"${e.barang.kode}" dihitung ${tampilQty(e.milli)} tetapi terjual ${tampilQty(d.milli)} setelah dihitung (${d.baris.map(lokasi).join(", ")}): stok jadi di bawah 0. Periksa hitungan barang itu atau baris penjualannya` });
        e.milli = -1n;
        continue;
      }
      e.milli -= d.milli;
    }
  }

  // 5. the quantity rule (2.1 rule 7) on each item's sum, then the cost
  /** @type {{ barang: any, milli: bigint, biaya: bigint, baris: { lembar: string, baris: number }[] }[]} */
  const dimuat = [];
  const nol = [];
  const habis = [];
  const modalNol = [];
  const hargaPerBarang = new Map();
  for (const h of harga) {
    const b = barangDari.get(h.kode);
    if (!b) continue;
    if (!hargaPerBarang.has(b.id)) hargaPerBarang.set(b.id, []);
    hargaPerBarang.get(b.id).push(h);
  }
  for (const e of perBarang.values()) {
    const b = e.barang;
    if (e.milli < 0n) continue; // below 0 after the count-day sales: a problem already
    if (e.milli === 0n) {
      if (e.dihitung) habis.push(b.kode);
      else nol.push(b.kode);
      continue;
    }
    let sah = true;
    const lokasi = (kode, pesan) => {
      for (const l of e.baris) masalah.push({ kode, ...l, pesan, skip: true });
      sah = false;
    };
    if (!b.qty_pecahan_boleh && e.milli % 1000n !== 0n) {
      lokasi("qty_harus_bulat", `"${b.kode}": jumlah ${tampilQty(e.milli)} harus bilangan bulat (barang ini tidak boleh pecahan)`);
    } else if (e.milli % 100n !== 0n) {
      lokasi("qty_pecahan_tidak_valid", `"${b.kode}": jumlah ${tampilQty(e.milli)} hanya boleh satu desimal`);
    }
    const rows = hargaPerBarang.get(b.id) ?? [];
    let biaya = 0n;
    if (rows.length === 0) {
      masalah.push({ kode: "harga_modal_kosong", lembar: LEMBAR_HARGA, baris: null, skip: false,
        pesan: `"${b.kode}" dihitung ${tampilQty(e.dihitung ?? e.milli)} tetapi tidak punya Harga modal di lembar "${LEMBAR_HARGA}" kolom G (isi Harga modal, atau ketik 0 bila memang tanpa biaya)` });
      sah = false;
    } else if (rows.length > 1) {
      for (const r of rows) {
        masalah.push({ kode: "harga_modal_dua_baris", lembar: LEMBAR_HARGA, baris: r.baris, skip: false,
          pesan: `"${b.kode}" punya Harga modal di ${rows.length} baris; sisakan satu` });
      }
      sah = false;
    } else {
      const r = rows[0];
      const m = parseRupiah(r.modal);
      const isi = satuanDari.get(b.id)?.get(norm(r.satuan));
      if (!m.ok) {
        masalah.push({ kode: "harga_modal_tidak_valid", lembar: LEMBAR_HARGA, baris: r.baris, skip: false,
          pesan: `Harga modal "${teks(r.modal)}" untuk "${b.kode}": ${m.sebab}` });
        sah = false;
      } else if (isi === undefined || isi <= 0n) {
        masalah.push({ kode: "satuan_harga_tidak_ada", lembar: LEMBAR_HARGA, baris: r.baris, skip: false,
          pesan: `Satuan jual "${r.satuan}" untuk "${b.kode}" bukan satuan barang itu di database` });
        sah = false;
      } else {
        biaya = biayaSatuan(m.nilai, isi);
        if (biaya > UANG_MAKS) {
          masalah.push({ kode: "harga_modal_tidak_valid", lembar: LEMBAR_HARGA, baris: r.baris, skip: false, pesan: `Harga modal untuk "${b.kode}" terlalu besar` });
          sah = false;
        } else if (biaya === 0n) modalNol.push(b.kode); // the converted cost, not the typed figure: Rp 7 per dus of 15 is 0 per batang
      }
    }
    if (sah) dimuat.push({ barang: b, milli: e.milli, biaya, baris: e.baris });
  }

  const payloadBaris = dimuat.map((d, i) => ({ no: i + 1, kode_barang: d.barang.kode, qty: teksQty(d.milli), biaya_satuan: Number(d.biaya) }));
  const peta = new Map(dimuat.map((d, i) => [i + 1, d.baris.map((l) => ({ ...l, kode: d.barang.kode }))]));
  const totalNilai = dimuat.reduce((s, d) => s + nilaiBaris(d.milli, d.biaya), 0n);
  const totalQty = dimuat.reduce((s, d) => s + d.milli, 0n);
  return {
    masalah, dilewati, payloadBaris, peta, totalNilai, totalQty, lembarDibaca, barisGanda, jamHitung, jamAngka, jamDini,
    jumlahBaris: dimuat.length, nol, habis, modalNol, jumlahBarisHitung: hitung.length,
    rincian: dimuat.map((d) => ({ kode: d.barang.kode, milli: d.milli, biaya: d.biaya, nilai: nilaiBaris(d.milli, d.biaya) })),
    // per counted item: counted, taken out as count-day sales, left to load (4.9; the --coba report)
    perBarang: [...perBarang.values()].map((e) => ({ id: e.barang.id, kode: e.barang.kode, satuan: e.barang.satuan_dasar, dihitung: e.dihitung ?? e.milli, dikurangi: e.dikurangi ?? 0n,
      dimuat: e.milli < 0n ? null : e.milli })).sort((x, y) => (x.kode < y.kode ? -1 : x.kode > y.kode ? 1 : 0)),
    penjualan,
  };
}

/** An instant as WIB wall-clock text, to the minute. */
const jamWibTeks = (waktu) => new Date(waktu.getTime() + 7 * 3_600_000).toISOString().slice(0, 16).replace("T", " ");

/** [rev 3.11] (decision 250) The batch hash of a load from an approved count: over the count's id only, so the
 *  database's one-file-once rule (decision 235, BATCH_SUDAH_DIMUAT 'berkas_sama') refuses the same count again,
 *  whatever item or sales files come with it. */
export function hashOpname(stokOpnameId) {
  return sha256Hex(`stok_dari_opname\n${stokOpnameId.toLowerCase()}\n`);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * An approved opening count of this store and its HasilHitungAwal rows (8.2: the owner-only read, here through the
 * tool's own owner connection). Refuses, in the owner's words, a count that is unknown, of the other store, not of
 * jenis 'awal', or not approved.
 * @param {import("pg").Client} klien
 * @param {string} id
 * @param {{ id: string, kode: string }} toko
 * @returns {Promise<{ id: string, judul: string, disetujui: string, baris: Awal[] }>}
 */
export async function bacaOpnameAwal(klien, id, toko) {
  if (!UUID.test(id)) throw new Error(`--dari-opname "${id}" bukan nomor hitungan (stok_opname_id, bentuk uuid)`);
  const r = await klien.query(
    `SELECT o.id, o.jenis, o.judul, t.kode AS toko_kode, (o.toko_id = $2::uuid) AS toko_ini,
            (SELECT k.jenis FROM kejadian_opname k WHERE k.stok_opname_id = o.id ORDER BY k.waktu DESC, k.dibuat_pada DESC LIMIT 1) AS terakhir,
            (SELECT to_char(k.waktu AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI') FROM kejadian_opname k
              WHERE k.stok_opname_id = o.id AND k.jenis = 'disetujui') AS disetujui
       FROM stok_opname o JOIN toko t ON t.id = o.toko_id WHERE o.id = $1::uuid`, [id, toko.id]);
  if (r.rowCount === 0) throw new Error(`Hitungan ${id} tidak ada di database`);
  const o = r.rows[0];
  if (!o.toko_ini) throw new Error(`Hitungan ${id} milik toko ${o.toko_kode}, bukan ${toko.kode}: stok satu toko tidak dimuat ke toko lain`);
  if (o.jenis !== "awal") throw new Error(`Hitungan ${id} ("${o.judul}") berjenis '${o.jenis}', bukan hitungan awal ('awal'): hanya hitungan awal yang dimuat sebagai stok awal`);
  if (!o.disetujui) {
    const status = { dibatalkan: "dibatalkan", ditutup: "ditutup tetapi belum disetujui", dibuka_lagi: "dibuka lagi, belum disetujui" }[o.terakhir] ?? "masih dibuka, belum disetujui";
    throw new Error(`Hitungan ${id} ("${o.judul}") ${status}: hanya hitungan yang sudah disetujui pemilik yang dimuat`);
  }
  // the rows HasilHitungAwal lists (toko and jenis 'awal' as its filter)
  const h = await klien.query(
    `SELECT b.kode, b.nama, b.satuan_dasar, h.qty_hitung::text AS qty, h.penghitung,
            (extract(epoch FROM h.waktu_acuan) * 1000000)::bigint::text AS acuan_us,
            to_char(h.waktu_acuan AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS hari,
            to_char(h.waktu_acuan AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') AS tampil,
            -- [rev 3.11] (decision 253) HasilHitungAwal holds one waktu_acuan per item, the LATEST typed time of its
            -- effective rows; the earliest comes from the same rows (_baris_hitung_berlaku, as setujui_opname reads them)
            (extract(epoch FROM a.awal) * 1000000)::bigint::text AS awal_us,
            to_char(a.awal AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') AS awal_tampil
       FROM hasil_opname h
       LEFT JOIN LATERAL (SELECT min(bh.diketik_pada) AS awal FROM _baris_hitung_berlaku(h.stok_opname_id) bh WHERE bh.barang_id = h.barang_id) a ON true JOIN barang b ON b.id = h.barang_id JOIN stok_opname o ON o.id = h.stok_opname_id
      WHERE h.toko_id = $2::uuid AND o.id = $1::uuid AND o.jenis = 'awal' ORDER BY b.kode`, [id, toko.id]);
  return {
    id: o.id, judul: o.judul, disetujui: o.disetujui,
    baris: h.rows.map((x) => ({ kode: x.kode, nama: x.nama, satuan_dasar: x.satuan_dasar, qty: x.qty, penghitung: x.penghitung,
      acuan: { us: BigInt(x.acuan_us), hari: x.hari, tampil: x.tampil, presisi: "detik",
        ...(x.awal_us !== null && BigInt(x.awal_us) < BigInt(x.acuan_us) ? { awalUs: BigInt(x.awal_us), awalTampil: x.awal_tampil } : {}) } })),
  };
}

/** The ids and numbers of the store's batches of one jenis (the snapshot the load compares under the store lock). */
export async function batchToko(klien, tokoId, jenis) {
  const r = await klien.query("SELECT id, nomor_batch FROM batch_saldo_awal WHERE toko_id = $1 AND jenis = $2 ORDER BY dibuat_pada, nomor_batch", [tokoId, jenis]);
  return r.rows;
}

/**
 * The store's opening stock already in the books: its 'stok' batches and the items that already have opening layers (`kode`;
 * [rev 3.56] `dimuat`: kode -> the quantity loaded for it, in thousandths).
 * A second load of a re-saved count file would put every layer in again (a new file hash, a new batch number).
 */
export async function stokAwalAda(klien, tokoId) {
  const b = await klien.query(
    `SELECT nomor_batch, jumlah_baris, total_nilai::text AS total_nilai, to_char(dibuat_pada AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS tanggal
       FROM batch_saldo_awal WHERE toko_id = $1 AND jenis = 'stok' ORDER BY dibuat_pada, nomor_batch`, [tokoId]);
  const k = await klien.query(
    `SELECT br.kode, sum(ms.qty)::text AS qty FROM mutasi_stok ms JOIN barang br ON br.id = ms.barang_id
      WHERE ms.jenis = 'saldo_awal' AND br.toko_id = $1 GROUP BY br.kode ORDER BY br.kode`, [tokoId]);
  return { batch: b.rows, kode: k.rows.map((x) => x.kode), dimuat: new Map(k.rows.map((x) => [x.kode, milliDariTeks(x.qty)])) };
}

// ---------------------------------------------------------------------------------------- piutang awal

/**
 * Builds the 'piutang_awal' batch from the owner's templat-pelanggan file.
 * @param {import("pg").Client} klien
 * @param {{ toko: { id: string, kode: string, mulai_jual: string }, pelanggan: string, tanggal: string, lingkungan: string,
 *   hariJualPertama: string, lanjutTanpa: ReturnType<typeof bacaDaftarBaris>, muatJuga: ReturnType<typeof bacaDaftarBaris> }} o
 */
export async function siapkanPiutang(klien, o) {
  /** @type {Masalah[]} */
  const masalah = [];
  const dilewati = [];
  const dipindah = [];
  const bukanDimuat = [];
  const buku = bukaBuku(o.pelanggan);
  if (!buku.namaLembar().includes(LEMBAR_PIUTANG)) throw new Error(`${path.basename(o.pelanggan)}: tidak ada lembar "${LEMBAR_PIUTANG}"`);
  const rows = buku.bacaLembar(LEMBAR_PIUTANG);
  periksaHeader(rows[0] ?? [], [[0, "Kode pelanggan"], [2, "Toko"], [3, "Nomor nota", true], [4, "Tanggal jual"], [5, "Jatuh tempo"],
    [6, "Sisa yang masih harus dibayar", true], [7, "Sudah dicek dengan pelanggan"], [8, "Catatan"]], LEMBAR_PIUTANG, o.pelanggan);
  const labelIni = LABEL_TOKO[o.toko.kode];
  if (!labelIni) throw new Error(`Piutang awal: toko "${o.toko.kode}" tidak punya label di lembar (hanya CV dan TOKO2)`);
  if (o.hariJualPertama < o.toko.mulai_jual) {
    throw new Error(`hari jual pertama ${o.hariJualPertama} lebih awal dari mulai_jual toko ${o.toko.mulai_jual}`);
  }

  // pass 1: pick this store's rows
  const calon = [];
  let kosongBaris = 0;
  let tokoLain = 0;
  /** @type {{ lembar: string, baris: number }[]} */
  const barisBerkas = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    const baris = i + 1;
    if ([0, 2, 3, 4, 5, 6, 7, 8].every((k) => kosong(r[k]))) {
      kosongBaris++;
      continue;
    }
    barisBerkas.push({ lembar: LEMBAR_PIUTANG, baris });
    if (o.lanjutTanpa.ada(LEMBAR_PIUTANG, baris)) {
      dilewati.push({ lembar: LEMBAR_PIUTANG, baris, alasan: "--lanjut-tanpa" });
      continue;
    }
    const lok = { lembar: LEMBAR_PIUTANG, baris };
    const tokoSel = norm(r[2]);
    const tokoBaris = tokoSel === "cv" ? "CV" : tokoSel === "toko kedua" ? "TOKO2" : null;
    const tgl = parseTanggal(r[4], buku.date1904);
    if (tokoBaris === "TOKO2" && tgl.ok && tgl.iso < AWAL_2027) {
      bukanDimuat.push({ ...lok, kode: teks(r[0]), tanggal: tgl.iso, jumlah: teks(r[6]) });
      continue;
    }
    if (tokoBaris === null) {
      masalah.push({ kode: "toko_tidak_sah", ...lok, skip: true, pesan: kosong(r[2]) ? "Toko kosong (wajib: CV atau Toko kedua)" : `Toko "${teks(r[2])}" harus CV atau Toko kedua` });
      continue;
    }
    if (tokoBaris !== o.toko.kode) {
      tokoLain++;
      continue;
    }
    calon.push({ ...lok, r, tgl });
  }

  periksaDaftarBaris("--lanjut-tanpa", o.lanjutTanpa, barisBerkas, masalah);
  periksaDaftarBaris("--muat-juga", o.muatJuga, barisBerkas, masalah);

  // customers and numbers already loaded
  const kodeP = [...new Set(calon.map((c) => teks(c.r[0])).filter(Boolean))];
  const rp = await klien.query(
    "SELECT u.k, p.id, p.kode, (p.jenis = 'umum') AS umum FROM unnest($1::text[]) u(k) JOIN pelanggan p ON p.kode_kunci = lower(btrim(u.k))", [kodeP]);
  const pelangganDari = new Map(rp.rows.map((x) => [x.k, x]));
  const ra = await klien.query("SELECT pelanggan_id, nomor_asal, tanggal_asal::text AS tanggal_asal, jumlah::text AS jumlah FROM piutang_awal WHERE toko_id = $1", [o.toko.id]);
  const nomorAda = new Set(ra.rows.map((x) => x.nomor_asal.trim().toLowerCase()));
  const sudahPunya = new Map();
  for (const x of ra.rows) {
    if (!sudahPunya.has(x.pelanggan_id)) sudahPunya.set(x.pelanggan_id, []);
    sudahPunya.get(x.pelanggan_id).push(x);
  }

  // pass 2: the rules of the sheet's Cek, row by row
  const hitungNomor = new Map();
  for (const c of calon) {
    const n = teks(c.r[3]).toLowerCase();
    if (n) hitungNomor.set(n, (hitungNomor.get(n) ?? 0) + 1);
  }
  const mulai = o.toko.mulai_jual;
  const sah = [];
  for (const c of calon) {
    const { r } = c;
    const lok = { lembar: c.lembar, baris: c.baris };
    const salah = (kode, pesan) => masalah.push({ kode, ...lok, pesan, skip: true });
    const sebelum = masalah.length;
    const kodeSel = teks(r[0]);
    if (/^contoh/i.test(kodeSel) || /CONTOH - hapus/i.test(teks(r[8]))) salah("baris_contoh", "Baris contoh (CONTOH) masih ada: hapus dari berkas");
    let p = null;
    if (kodeSel === "") salah("kode_kosong", "Kode pelanggan kosong (wajib)");
    else {
      p = pelangganDari.get(kodeSel) ?? null;
      if (!p) salah("pelanggan_tidak_ada", `Kode pelanggan "${kodeSel}" tidak ada di database (jalankan impor pelanggan dari berkas yang sama, lalu muat lagi)`);
      else if (p.umum) salah("pelanggan_umum", `Kode pelanggan "${kodeSel}" adalah pelanggan Umum; piutang awal harus atas nama pelanggan tertentu`);
    }
    const nomor = teks(r[3]);
    if (nomor.length > 40) salah("nomor_terlalu_panjang", `Nomor nota lebih dari 40 karakter`);
    if (/^awal-/i.test(nomor)) salah("nomor_awal", "Nomor nota tidak boleh diawali AWAL- (itu nomor buatan aplikasi)");
    if (nomor && hitungNomor.get(nomor.toLowerCase()) > 1) salah("nomor_ganda", `Nomor nota "${nomor}" dipakai dua kali di berkas ini`);
    if (nomor && nomorAda.has(nomor.toLowerCase())) salah("nomor_sudah_dimuat", `Nomor nota "${nomor}" sudah dimuat di toko ini`);
    let tanggal = null;
    if (kosong(r[4])) salah("tanggal_kosong", "Tanggal jual kosong (wajib)");
    else if (!c.tgl.ok) salah("tanggal_tidak_valid", `Tanggal jual "${teks(r[4])}": ${c.tgl.sebab}`);
    else {
      tanggal = c.tgl.iso;
      if (tanggal >= mulai) {
        if (o.lingkungan === "latihan") {
          // The practice copy's one store sells from before the replay days: the tool, not the routine, moves the date.
          const baru = tambahHari(mulai, -1);
          dipindah.push({ ...lok, dari: tanggal, ke: baru });
          tanggal = baru;
        } else salah("tanggal_setelah_mulai", `Tanggal jual ${tanggal} harus sebelum hari mulai jual toko ini (${mulai})`);
      } else if (tanggal > o.tanggal) salah("tanggal_di_depan", `Tanggal jual ${tanggal} lebih akhir dari tanggal muatan ${o.tanggal}`);
    }
    let jatuh = o.hariJualPertama;
    if (!kosong(r[5])) {
      const j = parseTanggal(r[5], buku.date1904);
      if (!j.ok) salah("jatuh_tempo_tidak_valid", `Jatuh tempo "${teks(r[5])}": ${j.sebab}`);
      else {
        jatuh = j.iso;
        if (tanggal && jatuh < (c.tgl.ok ? c.tgl.iso : tanggal)) salah("jatuh_tempo_sebelum", "Jatuh tempo lebih awal dari Tanggal jual");
      }
    }
    let jumlah = null;
    if (kosong(r[6])) salah("sisa_kosong", "Sisa yang masih harus dibayar kosong (wajib)");
    else {
      const m = parseRupiah(r[6]);
      if (!m.ok) salah("sisa_tidak_valid", `Sisa "${teks(r[6])}": ${m.sebab}`);
      else if (m.nilai < 1n) salah("sisa_nol", "Sisa harus lebih dari 0");
      else jumlah = m.nilai;
    }
    const dicek = norm(r[7]);
    if (dicek !== "" && dicek !== "ya" && dicek !== "belum") salah("dicek_tidak_sah", `Sudah dicek harus Ya atau Belum (ditemukan "${teks(r[7])}")`);
    const catatanSel = teks(r[8]);
    const catatan = dicek === "ya" ? catatanSel || null : catatanSel ? `${AWALAN_BELUM}; ${catatanSel}` : AWALAN_BELUM;
    if (catatan && catatan.length > 250) salah("catatan_panjang", "Catatan terlalu panjang (dengan awalan 'Belum dicek...' maksimal 250 karakter)");
    if (masalah.length === sebelum && p && tanggal && jumlah !== null) {
      sah.push({ ...lok, pelanggan: p, nomor, tanggal, jatuh, jumlah, catatan, belumDicek: dicek !== "ya" });
    }
  }

  // a later batch: customers that already have Piutang awal here stop the run until confirmed (decision 131)
  const terima = [];
  const mirip = [];
  for (const s of sah) {
    const lama = sudahPunya.get(s.pelanggan.id);
    if (!lama) {
      terima.push(s);
      continue;
    }
    const sama = lama.filter((x) => x.tanggal_asal === s.tanggal).length > 0;
    mirip.push({ ...s, lama, sama });
    if (o.muatJuga.ada(s.lembar, s.baris)) terima.push(s);
    else {
      masalah.push({ kode: "pelanggan_sudah_punya", lembar: s.lembar, baris: s.baris, skip: true,
        pesan: `Pelanggan "${s.pelanggan.kode}" sudah punya Piutang awal di toko ini (${lama.length} baris: ${lama.map((x) => `${x.nomor_asal} ${x.tanggal_asal} ${tampilRupiah(BigInt(x.jumlah))}`).join("; ")})${sama ? "; tanggal jual sama dengan yang sudah dimuat: kemungkinan utang yang sama" : ""}. Bila ini utang terpisah, masukkan barisnya ke berkas --muat-juga` });
    }
  }

  // numbers for the rows without one: AWAL-<kode>-<n>, continued from what is loaded (decision 129)
  const terpakai = new Map();
  const nomorBerikut = (kode) => {
    if (!terpakai.has(kode)) {
      const re = new RegExp(`^awal-${kode.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-(\\d+)$`);
      let maks = 0;
      for (const x of nomorAda) {
        const m = re.exec(x);
        if (m) maks = Math.max(maks, Number(m[1]));
      }
      terpakai.set(kode, maks);
    }
    const n = terpakai.get(kode) + 1;
    terpakai.set(kode, n);
    return `AWAL-${kode}-${n}`;
  };
  const final = terima.map((s) => ({ ...s, nomor: s.nomor || nomorBerikut(s.pelanggan.kode) }));
  const payloadBaris = final.map((s, i) => ({ no: i + 1, kode_pelanggan: s.pelanggan.kode, nomor_asal: s.nomor, tanggal_asal: s.tanggal,
    jatuh_tempo: s.jatuh, jumlah: Number(s.jumlah), catatan: s.catatan }));
  const peta = new Map(final.map((s, i) => [i + 1, [{ lembar: s.lembar, baris: s.baris, kode: s.pelanggan.kode }]]));
  const totalNilai = final.reduce((t, s) => t + s.jumlah, 0n);
  // two equal notas on one day are possible, so only a warning (the sheet's own Cek says the same)
  const kembar = new Map();
  for (const s of final) {
    const k = `${s.pelanggan.id}|${s.tanggal}|${s.jumlah}`;
    kembar.set(k, [...(kembar.get(k) ?? []), s.baris]);
  }
  return {
    masalah, dilewati, dipindah, bukanDimuat, payloadBaris, peta, totalNilai, jumlahBaris: final.length, kosongBaris, tokoLain, mirip,
    kembar: [...kembar.values()].filter((v) => v.length > 1),
    belumDicek: final.filter((s) => s.belumDicek).map((s) => ({ kode: s.pelanggan.kode, nomor: s.nomor, baris: s.baris, jumlah: s.jumlah })),
    perPelanggan: final,
  };
}

// ------------------------------------------------------------------------------------------------ float

/** The float batch: one row. */
export function siapkanModal(jumlahSel) {
  const m = parseRupiah(jumlahSel);
  if (!m.ok) throw new Error(`--jumlah "${jumlahSel}": ${m.sebab}`);
  if (m.nilai > 100_000_000n) throw new Error("--jumlah: modal awal paling banyak Rp 100.000.000");
  return { jumlah: m.nilai, payloadBaris: [{ no: 1, jumlah: Number(m.nilai) }], totalNilai: m.nilai, jumlahBaris: 1, peta: new Map() };
}

// ---------------------------------------------------------------------------------------------- the call

/**
 * Builds the action payload (the contract of packages/kontrak/src/muatan.ts).
 */
export function bangunMuatan({ jenis, nomorBatch, berkasSha256, tanggal, jumlahBaris, totalNilai, baris, catatan = null }) {
  return { versi: 1, jenis, nomor_batch: nomorBatch, berkas_sha256: berkasSha256, tanggal, jumlah_baris: jumlahBaris, total_nilai: Number(totalNilai), baris,
    ...(catatan ? { catatan } : {}) };
}

/** The store lock of the actions (_kunci_toko, db/migrations/0200_bantuan.sql: pg_advisory_xact_lock(7102,
 *  hashtext(toko_id::text))). Advisory locks are re-entrant in one session, so the action takes it again at once. */
export const KUNCI_TOKO = 7102;

/** [rev 3.56] The COMMIT of an accepted load failed: its answer may be lost, so the load may be in the books or not. */
export class GalatCommit extends Error {}

/**
 * Calls muat_saldo_awal through jalankan_aksi_pipa, inside one transaction that first takes the store lock.
 * [rev 3.11] (decision 252) Loads are serialised per store: under the lock, `periksa` runs again what the tool checked
 * before (the store's batches of this jenis unchanged since the run began); a problem it returns stops the run with
 * no call. Two loads started together therefore check one after the other, and the second sees the first one's batch.
 * A dry run (`coba`) is rolled back, whatever the answer; a real load commits the answer (a refusal is logged as before).
 * The idempotency key is new on every call, so running the same file again meets the database's own refusal
 * (BATCH_SUDAH_DIMUAT) instead of an old answer.
 * [rev 3.56] A failing COMMIT of an accepted load is thrown as GalatCommit; every other error comes before it, so nothing was loaded.
 * @param {import("pg").Client} klien
 * @param {{ uid: string, tokoId: string, muatan: any, coba: boolean, periksa?: () => Promise<string[]> }} o
 * @returns the 4.2 envelope, or `{ ditahan: string[] }` when `periksa` stopped the run
 */
export async function panggilMuat(klien, { uid, tokoId, muatan, coba, periksa }) {
  const kunci = crypto.randomUUID();
  await klien.query("BEGIN ISOLATION LEVEL READ COMMITTED");
  let simpan = false;
  let j;
  try {
    await klien.query("SELECT pg_advisory_xact_lock($1, hashtext($2::text))", [KUNCI_TOKO, tokoId]);
    const ditahan = periksa ? await periksa() : [];
    if (ditahan.length > 0) return { ditahan };
    const r = await klien.query("SELECT jalankan_aksi_pipa($1, $2, $3::uuid, $4::uuid, $5::jsonb) AS j", ["muat_saldo_awal", uid, tokoId, kunci, JSON.stringify(muatan)]);
    j = r.rows[0].j;
    simpan = !coba;
  } finally {
    if (!simpan) await klien.query("ROLLBACK").catch(() => {});
  }
  if (simpan) {
    try {
      await klien.query("COMMIT");
    } catch (err) {
      // a refusal wrote no load whatever became of its log rows: the refusal stands
      if (j.ok) throw new GalatCommit(err instanceof Error ? err.message : String(err));
    }
  }
  return j;
}

/**
 * A paper sheet's written time (decision 253): HH:MM or HH.MM as text, an Excel time (a fraction of a day), or a
 * number such as 10.15 (typed HH.MM); 10.5 is refused (10:05 or 10:50?), as is anything else.
 * @returns {{ ok: true, detik: number, tampil: string } | { ok: false, sebab: string }}
 */
export function parseJam(sel) {
  let h;
  let m;
  let d = 0;
  if (typeof sel === "number") {
    if (sel >= 0 && sel < 1) {
      const total = Math.round(sel * 86_400);
      [h, m, d] = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60];
    } else {
      const t = /^(\d{1,2})\.(\d{2})$/.exec(String(sel));
      if (!t) return { ok: false, sebab: /^\d{1,2}\.\d$/.test(String(sel)) ? "tidak jelas (menit satu angka): tulis sebagai teks, misalnya 10:50" : "bukan jam (tulis HH:MM, misalnya 10:15)" };
      [h, m] = [Number(t[1]), Number(t[2])];
    }
  } else if (typeof sel === "string") {
    const t = /^(\d{1,2})[:.](\d{2})$/.exec(sel.trim());
    if (!t) return { ok: false, sebab: "bukan jam (tulis HH:MM, misalnya 10:15)" };
    [h, m] = [Number(t[1]), Number(t[2])];
  } else return { ok: false, sebab: "bukan jam" };
  if (h > 23 || m > 59) return { ok: false, sebab: "bukan jam (00:00 sampai 23:59)" };
  const pad = (n) => String(n).padStart(2, "0");
  return { ok: true, detik: h * 3600 + m * 60 + d, tampil: `${pad(h)}:${pad(m)}${d ? `:${pad(d)}` : ""}` };
}

const dua = (n) => (n === 1 ? "1 baris" : `${n} baris`);
const lokasi = (l) => (l.baris === null || l.baris === undefined ? l.lembar : `${l.lembar}!${l.baris}`);

/**
 * The database's refusal in the owner's words, with the payload's row numbers turned into Excel rows.
 * @param {any} j the envelope
 * @param {Map<number, { lembar: string, baris: number, kode?: string }[]>} peta
 */
export function uraikanTolakan(j, peta) {
  const hasil = [`DITOLAK database: ${j.kode}${j.pesan ? ` - ${j.pesan}` : ""}`];
  const r = j.rincian ?? {};
  const baris = (nos) => nos.map((n) => (peta.get(n) ?? []).map(lokasi).join(", ") || `baris ${n}`).join("; ");
  switch (j.kode) {
    case "BARIS_TIDAK_VALID":
      if (r.kolom === "tanggal") hasil.push(`  Tanggal muatan ${r.tanggal} lebih akhir dari hari ini di database (${r.hari_ini}).`);
      for (const g of Array.isArray(r.baris) ? r.baris : []) hasil.push(`  ${baris([g.no])}: kolom ${g.kolom} tidak valid`);
      break;
    case "BARANG_TOKO_LAIN":
    case "PELANGGAN_TIDAK_DITEMUKAN":
    case "PELANGGAN_NONAKTIF": // [rev 3.56]
      (r.baris ?? []).forEach((n, i) => hasil.push(`  ${baris([n])}: kode "${(r.kode ?? [])[i] ?? "?"}"`));
      break;
    case "BATCH_SUDAH_DIMUAT":
      hasil.push(r.sebab === "berkas_sama"
        ? `  Berkas yang sama sudah dimuat sebagai batch ${r.nomor_batch} (jenis ${r.jenis}). Berkas tidak dimuat dua kali.`
        : `  Nomor batch ${r.nomor_batch} (jenis ${r.jenis}) sudah dimuat. Pakai nomor batch lain bila ini muatan baru.`);
      break;
    case "TOTAL_KONTROL_BEDA":
      hasil.push(`  Jumlah baris ${r.jumlah_baris} (dihitung database ${r.jumlah_baris_dihitung}); total nilai ${r.total_nilai} (dihitung database ${r.total_nilai_dihitung}).`);
      break;
    case "SESI_SUDAH_PERNAH_ADA":
      hasil.push(`  Toko ini sudah punya sesi kas (${r.tanggal ?? "?"}); modal awal hanya bisa dimuat sebelum sesi pertama.`);
      break;
    default:
      if (j.rincian) hasil.push(`  rincian: ${JSON.stringify(j.rincian)}`);
  }
  return hasil;
}

export { dua, hariIniWib, lokasi, tampilQty, tampilRupiah };
