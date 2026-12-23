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
import { LABEL_PENJUALAN, hitungPenjualan } from "./penjualan-hitung.mjs";
import { bukaBuku } from "./xlsx.mjs";

export const LEMBAR_HARGA = "Satuan & Harga";
export const LEMBAR_PIUTANG = "Piutang awal";
/** [Builder decision] The count file (the "opening-load Excel", spec 4.5): every sheet whose name starts with
 *  "Hitung" is read; row 1 is the header and the columns are found by it: "Kode barang" and "Qty" (in base
 *  units), and [rev 3.11] (decision 253) the optional "Jam" (the time written on the paper sheet), read only with
 *  the count-day sales, and [rev 3.56] the optional "Tanggal" (the date the row was counted, for a count over several
 *  days; a row without one was counted on --tanggal-hitung), read with the Jam only; other columns (name) are not read.
 *  Several sheets of one item are summed. */
export const AWALAN_LEMBAR_HITUNG = "hitung";
/** [rev 3.56] The report line of a load that had no row to load and so made no call (its exit code is 0 as well). One
 *  constant for the tool that writes it and for the bucket wrapper that turns it into "NOTHING was loaded" and exit 3. */
export const TANDA_TANPA_BARIS = "Tidak ada panggilan ke database: tidak ada baris untuk dimuat.";
export const HARI_JUAL_PERTAMA = { CV: "2027-01-03", TOKO2: "2027-01-03" };
/** The label of a store in column C of sheet Piutang awal (decision 32). */
export const LABEL_TOKO = { CV: "CV", TOKO2: "Toko kedua" };
/** 2026 debts of Toko kedua are loaded in neither store (templates notes; spec 4.5). */
const AWAL_2027 = "2027-01-01";
const AWALAN_BELUM = "Belum dicek dengan pelanggan saat dimuat";

const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim().toLowerCase();
const teks = (sel) => (sel === null || sel === undefined ? "" : typeof sel === "number" ? String(sel) : String(sel).trim());
const kosong = (sel) => sel === null || sel === undefined || (typeof sel === "string" && sel.trim() === "");

/** A short, plain description of a problem for the owner. */
export class Laporan {
  constructor() {
    this.baris = [];
  }
  /** @param {string} t */
  tulis(t = "") {
    this.baris.push(t);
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
 * @param {string | undefined} berkas
 */
export function bacaDaftarBaris(berkas) {
  const semua = new Set();
  const perLembar = new Set();
  if (!berkas) return { ada: (_l, _b) => false, jumlah: 0 };
  let jumlah = 0;
  for (const [i, mentah] of fs.readFileSync(berkas, "utf8").split(/\r?\n/).entries()) {
    const t = mentah.trim();
    if (t === "" || t.startsWith("#")) continue;
    const m = /^(?:(.+)!)?(\d+)$/.exec(t);
    if (!m || Number(m[2]) < 1) throw new Error(`${berkas} line ${i + 1}: expected a row number or <sheet>!<row number>, got "${t}"`);
    if (m[1]) perLembar.add(`${norm(m[1])}!${Number(m[2])}`);
    else semua.add(Number(m[2]));
    jumlah++;
  }
  return { ada: (lembar, baris) => semua.has(baris) || perLembar.has(`${norm(lembar)}!${baris}`), jumlah };
}

export const sha256Hex = (data) => crypto.createHash("sha256").update(data).digest("hex");

/** The batch's file hash: over the bytes of every file it was read from (spec 4.5: "over the count and the item file"). */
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
 * @param {import("pg").Client} klien
 * @param {{ toko: { id: string, kode: string }, hitung?: string, opname?: Awal[], barang: string,
 *   lanjutTanpa: { ada: (l: string, b: number) => boolean }, tanggalHitung?: string,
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
  if (o.opname) {
    // one row per item, the quantity already exact base units in thousandths (numeric(14,3) text)
    hitung = o.opname.map((h) => ({ lembar: `HasilHitungAwal (${h.kode})`, baris: null, kode: h.kode, qtyMentah: h.qty, milli: milliDariTeks(h.qty), acuan: h.acuan }));
  } else {
    ({ hitung, lembarDibaca } = bacaHitung(/** @type {string} */ (o.hitung), o.lanjutTanpa, dilewati));
  }
  return lanjutStok(klien, o, { masalah, dilewati, hitung, lembarDibaca });
}

/** The count file's rows: every visible sheet named Hitung..., columns found by row 1. */
function bacaHitung(berkas, lanjutTanpa, dilewati) {
  const bukuHitung = bukaBuku(berkas);
  const lembarHitung = bukuHitung.namaLembar().filter((n) => norm(n).startsWith(AWALAN_LEMBAR_HITUNG));
  const sembunyi = bukuHitung.lembarTersembunyi().filter((n) => norm(n).startsWith(AWALAN_LEMBAR_HITUNG));
  if (sembunyi.length > 0) {
    throw new Error(`${path.basename(berkas)}: lembar "${sembunyi[0]}" tersembunyi (hidden) tetapi namanya diawali "Hitung": tampilkan atau hapus lembar itu, supaya tidak ada hitungan yang ikut atau tertinggal tanpa terlihat`);
  }
  if (lembarHitung.length === 0) {
    throw new Error(`${path.basename(berkas)}: tidak ada lembar yang namanya diawali "Hitung" (lembar hitung: "Hitung", "Hitung 2", ...)`);
  }
  /** @type {{ lembar: string, baris: number, kode: string, qtyMentah: string | number | null, jamMentah: string | number | null,
   *   tanggalMentah: string | number | null, date1904: boolean }[]} */
  const hitung = [];
  const lembarDibaca = [];
  for (const nama of lembarHitung) {
    const rows = bukuHitung.bacaLembar(nama);
    let isi = 0;
    const judul = (rows[0] ?? []).map(norm);
    const kKode = judul.findIndex((t) => t === "kode barang" || t === "kode");
    const kQty = judul.findIndex((t) => t.startsWith("qty"));
    // [rev 3.11] (decision 253) optional: the time written on the paper sheet, read only with --penjualan
    const kJam = judul.findIndex((t) => t === "jam" || t.startsWith("jam "));
    // [rev 3.56] optional: the row's own count date, read only with its Jam
    const kTanggal = judul.findIndex((t) => t === "tanggal" || t.startsWith("tanggal "));
    if (kKode < 0 || kQty < 0) {
      throw new Error(`${path.basename(berkas)}, lembar "${nama}": baris 1 harus punya kolom "Kode barang" dan "Qty" (ditemukan: ${(rows[0] ?? []).map(teks).filter(Boolean).join(" | ") || "kosong"}). Apakah ini berkas yang benar?`);
    }
    for (let i = 1; i < rows.length; i++) {
      const rr = rows[i] ?? [];
      const r = [rr[kKode] ?? null, rr[kQty] ?? null];
      if (kosong(r[0]) && kosong(r[1])) continue;
      isi++;
      if (lanjutTanpa.ada(nama, i + 1)) {
        dilewati.push({ lembar: nama, baris: i + 1, alasan: "--lanjut-tanpa" });
        continue;
      }
      hitung.push({ lembar: nama, baris: i + 1, kode: teks(r[0]), qtyMentah: r[1] ?? null, jamMentah: kJam >= 0 ? (rr[kJam] ?? null) : null,
        tanggalMentah: kTanggal >= 0 ? (rr[kTanggal] ?? null) : null, date1904: bukuHitung.date1904 });
    }
    lembarDibaca.push({ nama, baris: isi });
  }
  return { hitung, lembarDibaca };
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
    `SELECT u.k, b.id, b.kode, b.qty_pecahan_boleh, (b.toko_id = $2::uuid) AS toko_ini, bt.kode AS toko_kode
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
  /** @type {Map<string, number>} [rev 3.56] the rows dated by their own Tanggal, per date */
  const barisPerTanggal = new Map();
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
    const e = perBarang.get(b.id) ?? { barang: b, milli: 0n, baris: [] };
    e.milli += q.milli;
    e.baris.push(lok);
    if (h.acuan) e.acuan = h.acuan;
    perBarang.set(b.id, e);
    if (o.tanggalHitung && h.acuan === undefined) {
      // the paper path with the count-day sales: each row's Jam on its count day (decision 253); never a guessed time
      if (kosong(h.jamMentah)) {
        if (q.milli > 0n) tambah("jam_kosong", `Jam kosong untuk "${h.kode}": dengan --penjualan setiap baris yang berisi stok perlu jam hitungnya (HH:MM, WIB)`);
        continue;
      }
      const j = parseJam(h.jamMentah);
      if (!j.ok) {
        tambah("jam_tidak_valid", `Jam "${teks(h.jamMentah)}" untuk "${h.kode}": ${j.sebab}`);
      }
      // [rev 3.56] the row's own Tanggal, else --tanggal-hitung; one that cannot be read is a problem, never the default
      const adaTanggal = !kosong(h.tanggalMentah);
      const t = adaTanggal ? parseTanggal(h.tanggalMentah, h.date1904) : { ok: true, iso: o.tanggalHitung };
      if (!t.ok) tambah("tanggal_tidak_valid", `Tanggal "${teks(h.tanggalMentah)}" untuk "${h.kode}": ${t.sebab}`);
      if (!j.ok || !t.ok) continue;
      if (adaTanggal) barisPerTanggal.set(t.iso, (barisPerTanggal.get(t.iso) ?? 0) + 1);
      const us = BigInt(Date.parse(`${t.iso}T00:00:00Z`) + j.detik * 1000 - 7 * 3_600_000) * 1000n;
      e.jam = e.jam ?? [];
      e.jam.push({ us, hari: t.iso, tampil: `${t.iso} ${j.tampil}` });
    }
  }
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
    const rt = await klien.query(
      `SELECT bt.barang_id, b.kode, bt.nama_toqoo FROM barang_toqoo bt JOIN barang b ON b.id = bt.barang_id
        WHERE b.toko_id = $1 AND bt.nama_toqoo IS NOT NULL`, [o.toko.id]);
    const rs = await klien.query(
      `SELECT s.barang_id, b.kode, s.satuan, s.isi::text AS isi FROM satuan_jual s JOIN barang b ON b.id = s.barang_id WHERE b.toko_id = $1`, [o.toko.id]);
    const satuanToko = new Map();
    const kodeBarang = new Map(rt.rows.map((x) => [x.barang_id, x.kode]));
    for (const u of rs.rows) {
      if (!satuanToko.has(u.barang_id)) satuanToko.set(u.barang_id, new Map());
      satuanToko.get(u.barang_id).set(norm(u.satuan), milliDariTeks(u.isi));
      kodeBarang.set(u.barang_id, u.kode);
    }
    const dihitung = new Map([...perBarang].filter(([, e]) => e.acuan).map(([id, e]) => [id, { kode: e.barang.kode, acuan: /** @type {Awal["acuan"]} */ (e.acuan) }]));
    penjualan = hitungPenjualan({ hitung: dihitung, namaToqoo: rt.rows, satuan: satuanToko, kodeBarang, penjualan: o.penjualan.penjualan, stokToqoo: o.penjualan.stokToqoo });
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
    masalah, dilewati, payloadBaris, peta, totalNilai, totalQty, lembarDibaca,
    jumlahBaris: dimuat.length, nol, habis, modalNol, jumlahBarisHitung: hitung.length,
    rincian: dimuat.map((d) => ({ kode: d.barang.kode, milli: d.milli, biaya: d.biaya, nilai: nilaiBaris(d.milli, d.biaya) })),
    // per counted item: counted, taken out as count-day sales, left to load (4.9; the --coba report)
    perBarang: [...perBarang.values()].map((e) => ({ id: e.barang.id, kode: e.barang.kode, dihitung: e.dihitung ?? e.milli, dikurangi: e.dikurangi ?? 0n,
      dimuat: e.milli < 0n ? null : e.milli })).sort((x, y) => (x.kode < y.kode ? -1 : x.kode > y.kode ? 1 : 0)),
    penjualan,
    barisPerTanggal: [...barisPerTanggal].sort(([a], [b]) => (a < b ? -1 : 1)),
  };
}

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
 * The store's opening stock already in the books: its 'stok' batches and the items that already have opening layers.
 * A second load of a re-saved count file would put every layer in again (a new file hash, a new batch number).
 */
export async function stokAwalAda(klien, tokoId) {
  const b = await klien.query(
    `SELECT nomor_batch, jumlah_baris, total_nilai::text AS total_nilai, to_char(dibuat_pada AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS tanggal
       FROM batch_saldo_awal WHERE toko_id = $1 AND jenis = 'stok' ORDER BY dibuat_pada, nomor_batch`, [tokoId]);
  const k = await klien.query(
    `SELECT DISTINCT br.kode FROM mutasi_stok ms JOIN barang br ON br.id = ms.barang_id
      WHERE ms.jenis = 'saldo_awal' AND br.toko_id = $1 ORDER BY br.kode`, [tokoId]);
  return { batch: b.rows, kode: k.rows.map((x) => x.kode) };
}

// ---------------------------------------------------------------------------------------- piutang awal

/**
 * Builds the 'piutang_awal' batch from the owner's templat-pelanggan file.
 * @param {import("pg").Client} klien
 * @param {{ toko: { id: string, kode: string, mulai_jual: string }, pelanggan: string, tanggal: string, lingkungan: string,
 *   hariJualPertama: string, lanjutTanpa: { ada: (l: string, b: number) => boolean }, muatJuga: { ada: (l: string, b: number) => boolean } }} o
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
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    const baris = i + 1;
    if ([0, 2, 3, 4, 5, 6, 7, 8].every((k) => kosong(r[k]))) {
      kosongBaris++;
      continue;
    }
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

/**
 * Calls muat_saldo_awal through jalankan_aksi_pipa, inside one transaction that first takes the store lock.
 * [rev 3.11] (decision 252) Loads are serialised per store: under the lock, `periksa` runs again what the tool checked
 * before (the store's batches of this jenis unchanged since the run began); a problem it returns stops the run with
 * no call. Two loads started together therefore check one after the other, and the second sees the first one's batch.
 * A dry run (`coba`) is rolled back, whatever the answer; a real load commits the answer (a refusal is logged as before).
 * The idempotency key is new on every call, so running the same file again meets the database's own refusal
 * (BATCH_SUDAH_DIMUAT) instead of an old answer.
 * @param {import("pg").Client} klien
 * @param {{ uid: string, tokoId: string, muatan: any, coba: boolean, periksa?: () => Promise<string[]> }} o
 * @returns the 4.2 envelope, or `{ ditahan: string[] }` when `periksa` stopped the run
 */
export async function panggilMuat(klien, { uid, tokoId, muatan, coba, periksa }) {
  const kunci = crypto.randomUUID();
  await klien.query("BEGIN ISOLATION LEVEL READ COMMITTED");
  let simpan = false;
  try {
    await klien.query("SELECT pg_advisory_xact_lock($1, hashtext($2::text))", [KUNCI_TOKO, tokoId]);
    const ditahan = periksa ? await periksa() : [];
    if (ditahan.length > 0) return { ditahan };
    const r = await klien.query("SELECT jalankan_aksi_pipa($1, $2, $3::uuid, $4::uuid, $5::jsonb) AS j", ["muat_saldo_awal", uid, tokoId, kunci, JSON.stringify(muatan)]);
    simpan = !coba;
    return r.rows[0].j;
  } finally {
    if (simpan) await klien.query("COMMIT");
    else await klien.query("ROLLBACK").catch(() => {});
  }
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
