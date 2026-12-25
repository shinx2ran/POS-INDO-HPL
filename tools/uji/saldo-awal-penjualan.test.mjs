// tools/muat-saldo-awal.mjs stok with the count-day sales [rev 3.56]: sales after the last count day, a late sheet loaded
// on top (--stok-tambahan), a paper count over two days (column Tanggal), and a count date that is doubtful (stops). The CLI as a child process against a local
// test database; stores, items, Toqoo names and exports are invented. Every figure is worked out by hand in the comments.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import { PEMILIK_UJI, bukaKlien, folderSementara, jalankanAlat, siapkanServer } from "./bantu.mjs";
import * as saldo from "../lib/saldo-awal.mjs";
import { HEADER_HITUNG, TOKO_ID, UID, berkasBarang, buatXlsx, dbDunia, serial, tulisBerkas } from "./saldo-bantu.mjs";

const H1 = "2026-11-26"; // count day 1 (WIB)
const H2 = "2026-11-27"; // the next day
const HEX = (s) => crypto.createHash("sha256").update(s).digest("hex");
const WIB = (tgl, jam) => new Date(`${tgl}T${jam}:00+07:00`).toISOString();

/** Laporan Penjualan, lines from row 2: [tanggal, jam, Nama SKU, QTY, tanggal Tgl Input when typed on another day]. */
const laporanPenjualan = (rows) => buatXlsx([{ nama: "Sheet1", baris: [["Tgl Input", "Tgl Transaksi", "No Invoice", "Nama SKU", "QTY", "Kode Retur/Inv"],
  ...rows.map(([tgl, jam, nama, qty, input], i) => [`${input ?? tgl} ${jam}:00`, serial(tgl), `INV-${i + 2}`, nama, qty, null])] }]);
/** A count file: sheets [{ nama, judul?, baris: [[kode, qty, jam, tanggal?], ...] }], the date column (headed `judul`, else
 *  Tanggal) only when a row gives one. */
const hitungan = (...lembar) => buatXlsx(lembar.map((l) => ({ nama: l.nama, baris: [
  l.baris.some((b) => b.length > 3) ? [...HEADER_HITUNG, ...[l.judul ?? "Tanggal"].flat()] : HEADER_HITUNG,
  ...l.baris.map(([kode, qty, jam, tgl]) => [kode, null, qty, jam ?? null, tgl ?? null])] })));

// one selling unit each, so QTY is in base units
const BARANG = [["SAP-A", "Plafon Sap Uji"], ["SAP-B", "Lem Sap Uji"], ["SAP-C", "Lis Sap Uji"]];
let db;
let k;
let dir;
let barang;
let stokToqoo;
const berkas = (nama, isi) => tulisBerkas(dir, nama, isi);
/** Runs the tool; `sekarang` (an ISO instant) is the run's clock, else the real one. */
const muat = (args, sekarang) => jalankanAlat("tools/muat-saldo-awal.mjs", ["stok", "--toko", "CV", "--barang", barang, ...args,
  "--url", db.url, "--peran", PEMILIK_UJI, "--lingkungan", "lokal"], sekarang ? { POS_WAKTU_UJI: sekarang } : {});
async function aksi(uid, nama, muatan, waktu) {
  const r = await k.query("SELECT _jalankan_aksi_pada($1::timestamptz, $2, $3, $4::uuid, $5::uuid, $6::jsonb) AS j",
    [waktu, nama, uid, TOKO_ID.CV, crypto.randomUUID(), JSON.stringify(muatan)]);
  const j = r.rows[0].j;
  if (!j.ok) throw new Error(`${nama}: ${j.kode} ${JSON.stringify(j.rincian)}`);
  return j;
}
const stok = async (kode) => Number((await k.query(
  "SELECT coalesce(sum(l.qty_sisa), 0)::text AS q FROM lapisan_stok l JOIN barang b ON b.id = l.barang_id WHERE b.kode = $1", [kode])).rows[0].q);
const jumlahBatch = async () => (await k.query("SELECT count(*)::int AS n FROM batch_saldo_awal WHERE jenis = 'stok'")).rows[0].n;

before(async () => {
  await siapkanServer();
  db = await dbDunia("saldo_penjualan");
  k = await bukaKlien(db.url);
  dir = folderSementara("saldo-penjualan");
  for (const [kode] of BARANG) {
    await aksi(UID, "simpan_barang", { versi: 1, barang: { id: null, kode, nama: `Barang ${kode}`, kategori: "Uji", satuan_dasar: "batang" },
      satuan: [{ id: null, satuan: "batang", isi: "1" }], kode_toqoo: [`TQ-${kode}`] }, WIB("2026-11-20", "05:00"));
  }
  await aksi(UID, "impor_barang", { versi: 1, batch_impor: "uji-sap",
    toqoo: BARANG.map(([kode, nama], i) => ({ baris: i + 2, kode_toqoo: `TQ-${kode}`, nama_toqoo: nama })) }, WIB("2026-11-20", "05:10"));
  barang = berkas("barang.xlsx", berkasBarang(BARANG.map(([kode]) => [kode, "batang", 1, 1000])));
  stokToqoo = berkas("stok-toqoo.xlsx", buatXlsx([{ nama: "Sheet1", baris: [["ID/Kode SKU", "Nama SKU", "Satuan"], ...BARANG.map(([kode, nama]) => [`TQ-${kode}`, nama, "btg"])] }]));
});
after(async () => {
  await k?.end();
  await db?.hapus();
});

describe("[rev 3.56] sales after the last count day", () => {
  it("a link count finished on day 1 at 15:00: the sale of day 2 is taken out too, and the report says how many lines came after", async () => {
    const mulai = WIB(H1, "08:00");
    const kirim = WIB(H1, "16:00");
    const op = (await aksi(UID, "mulai_opname", { versi: 1, jenis: "awal", lengkap: false, area: ["Rak"], judul: "Hitung awal", catatan: null }, mulai)).data.stok_opname.id;
    const tautan = (await aksi(UID, "buat_tautan_hitung", { versi: 1, stok_opname_id: op, nama_penghitung: "Penghitung Uji", area: ["Rak"],
      hitung_ulang: false, ikat_ponsel: false, kode_hash: HEX(`kode-${op}`), berlaku_sampai: null }, mulai)).data.tautan_hitung.id;
    const id = (await k.query("SELECT b.id, s.id AS sj FROM barang b JOIN satuan_jual s ON s.barang_id = b.id WHERE b.kode = 'SAP-A'")).rows[0];
    await aksi(`tautan:${tautan}`, "kirim_hitung", { versi: 1, tautan_hitung_id: tautan, perangkat_hash: HEX("ponsel"), waktu_kirim_ponsel: kirim,
      baris: [{ barang_id: id.id, satuan_jual_id: id.sj, qty: "10", area: "Rak", diketik_pada: WIB(H1, "15:00") }] }, kirim);
    await aksi(UID, "tutup_hitung_opname", { versi: 1, stok_opname_id: op, buka_lagi: false }, kirim);
    await aksi(UID, "setujui_opname", { versi: 1, stok_opname_id: op, tidak_dihitung: [], catatan: null }, kirim);
    // row 2: 1 on day 1 at 15:30; row 3: 3 on day 2 at 10:00. 10 - 1 - 3 = 6
    const jual = berkas("jual-setelah.xlsx", laporanPenjualan([[H1, "15:30", "Plafon Sap Uji", 1], [H2, "10:00", "Plafon Sap Uji", 3]]));
    const h = muat(["--dari-opname", op, "--penjualan", jual, "--stok-toqoo", stokToqoo]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /SAP-A: 10 - 4 = 6 {3}\(Penjualan!2, Penjualan!3\)\n/);
    assert.match(h.keluar, /\nPenjualan setelah hari hitung terakhir \(2026-11-26\): 1 baris, diperiksa per barang seperti baris hari hitung \(Penjualan!3\)\n/);
    assert.match(h.keluar, /0 baris hari lain \(diabaikan\)/);
  });
});

describe("[rev 3.56] (decision 253 amended) a paper count over two days: the optional column Tanggal", () => {
  // SAP-A: 10 on day 1 at 15:00; 3 sold on day 2 at 10:00 -> 7. SAP-B: 8 on day 2 at 16:00;
  // 1 sold on day 1 at 09:00, before its count -> 8. SAP-C: 4 on day 1 at 20:00 and 6 on day 2 at 08:00; 1 sold on day 1
  // at 21:00, between the two -> listed; 2 sold on day 2 at 09:00 -> 10 - 2 = 8.
  const JUAL = [[H1, "09:00", "Lem Sap Uji", 1], [H2, "10:00", "Plafon Sap Uji", 3], [H1, "21:00", "Lis Sap Uji", 1], [H2, "09:00", "Lis Sap Uji", 2]];
  let arg;
  before(() => {
    arg = ["--penjualan", berkas("jual-dua-hari.xlsx", laporanPenjualan(JUAL)), "--stok-toqoo", stokToqoo, "--tanggal-hitung", H2];
  });

  it("each row's Jam belongs to its own Tanggal; a sheet without the column is on --tanggal-hitung", () => {
    const f = berkas("h-dua-hari.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-A", 10, "15:00", H1], ["SAP-B", 8, "16:00", H2], ["SAP-C", 4, "20:00", serial(H1)]] },
      { nama: "Hitung gudang", baris: [["SAP-C", 6, "08:00"]] })); // this sheet has no column Tanggal at all
    const h = muat(["--hitung", f, ...arg]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /SAP-A: 10 - 3 = 7 batang {3}\(Penjualan!3\)\n/);
    assert.match(h.keluar, /SAP-B: 8 - 0 = 8 batang\n/);
    assert.match(h.keluar, /SAP-C: 10 - 2 = 8 batang {3}\(Penjualan!5\)\n/);
    assert.match(h.keluar, /Penjualan!4: antara dua jam hitung \(2026-11-26 20:00 dan 2026-11-27 08:00\)/);
    assert.match(h.keluar, /Penjualan hari hitung \(2026-11-26, 2026-11-27\): 2 baris dikurangi; 1 baris terjual sebelum barangnya dihitung/);
    assert.match(h.keluar, /Hari hitung: 2026-11-27; jam hitung tiap baris dari kolom Jam/);
    assert.match(h.keluar, /\nKolom Tanggal di lembar "Hitung": dibaca, 3 baris bertanggal \(2 baris 2026-11-26, 1 baris 2026-11-27\)\n/);
    assert.match(h.keluar, /\nKolom Tanggal di lembar "Hitung gudang": tidak ada; semua barisnya memakai --tanggal-hitung 2026-11-27\n/);
    assert.match(h.keluar, /Jumlah total \(satuan dasar\): 23\n/); // 7 + 8 + 8
  });

  // Of the 4 sales rows 2 are taken out (3 and 5), 1 is listed for a hand check (4) and 1 was before its item's count (2).
  it("two fixed lines give the number of sales rows taken out and of those listed for a hand check, also when none is; none without sales", () => {
    const f = berkas("h-dua-hari-jumlah.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-A", 10, "15:00", H1], ["SAP-B", 8, "16:00", H2], ["SAP-C", 4, "20:00", H1], ["SAP-C", 6, "08:00", H2]] }));
    const dua = (keluar) => keluar.split("\n").filter((t) => t.startsWith("Jumlah baris penjualan"));
    const h = muat(["--hitung", f, ...arg]);
    assert.equal(h.status, 0, h.semua);
    assert.deepEqual(dua(h.keluar), [`${saldo.AWALAN_PENJUALAN_DIKURANGI}2`, `${saldo.AWALAN_PENJUALAN_TIDAK_DIKURANGI}1`]);
    const tanpaDaftar = muat(["--hitung", berkas("h-a-saja.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-A", 10, "15:00", H1]] })), "--stok-toqoo", stokToqoo, "--tanggal-hitung", H2,
      "--penjualan", berkas("jual-a-saja.xlsx", laporanPenjualan([[H2, "10:00", "Plafon Sap Uji", 3]]))]);
    assert.deepEqual(dua(tanpaDaftar.keluar), [`${saldo.AWALAN_PENJUALAN_DIKURANGI}1`, `${saldo.AWALAN_PENJUALAN_TIDAK_DIKURANGI}0`]);
    assert.deepEqual(dua(muat(["--hitung", berkas("h-tanpa-jual.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-A", 10]] }))]).keluar), []);
  });

  it("a Tanggal that cannot be read stops the run with its row; it is never replaced by --tanggal-hitung", async () => {
    const f = berkas("h-tanggal-salah.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-A", 10, "15:00", "kemarin"], ["SAP-B", 8, "16:00", "26/11/2026"], ["SAP-C", 4, "20:00", H1]] }));
    const h = muat(["--hitung", f, ...arg]);
    assert.equal(h.status, 1);
    assert.match(h.keluar, /Hitung!2: Tanggal "kemarin" untuk "SAP-A": bukan tanggal/);
    assert.match(h.keluar, /Hitung!3: Tanggal "26\/11\/2026" untuk "SAP-B": bukan tanggal/);
    assert.doesNotMatch(h.keluar, /Hitung!4:/);
    assert.equal(await jumlahBatch(), 0);
  });

  it("without --penjualan the column Tanggal is not read, like Jam", () => {
    const h = muat(["--hitung", berkas("h-tanggal-asal.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-A", 10, null, "kapan saja"]] }))]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /\nKolom Tanggal: tidak dibaca, begitu juga Jam \(tanpa --penjualan dan --stok-toqoo\)\n/);
  });
});

describe("[rev 3.56] a count date that cannot be right stops the run", () => {
  // SAP-A: 10 at 15:00 on day 1, 3 sold that day at 16:00: 10 - 3 = 7. SAP-B: 8 at 15:00, 1 sold at 16:30: 7. A Tanggal a year
  // ahead used to load SAP-A as 10; one a year back took out sales made before the count.
  let arg;
  before(() => {
    arg = ["--penjualan", berkas("jual-tahun.xlsx", laporanPenjualan([[H1, "16:00", "Plafon Sap Uji", 3], [H1, "16:30", "Lem Sap Uji", 1]])), "--stok-toqoo", stokToqoo];
  });
  const EXCEL = "Excel mengisi tahun berjalan bila hanya hari dan bulan yang diketik";
  const dengan = (tgl, jam = "15:00") => berkas(`h-tahun-${crypto.randomUUID()}.xlsx`, hitungan({ nama: "Hitung", baris: [["SAP-A", 10, jam, tgl], ["SAP-B", 8, "15:00", H1]] }));

  it("the right year: 10 - 3 = 7", () => {
    const h = muat(["--hitung", dengan(serial(H1)), ...arg, "--tanggal-hitung", H1]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /SAP-A: 10 - 3 = 7 batang {3}\(Penjualan!2\)\n/);
  });

  it("a Tanggal a year ahead (only day and month typed in January) is stopped with its row, also with --muat", async () => {
    // the run has its own day (a January, as in the title): on the machine's clock this Tanggal is "belum terjadi" only
    // until the real 25 Nov 2027, and the row is stopped for another reason after that. --tanggal gives the batch a
    // day of its own that is past on any real clock: without it the batch carries the run's day (4 Jan 2027), which the
    // database, on its own clock, refuses as a day to come until that day is here; up to then "nothing loaded" would
    // hold whatever the tool did
    const h = muat(["--hitung", dengan(serial("2027-11-26")), ...arg, "--tanggal-hitung", H1, "--tanggal", "2026-12-20", "--muat"], WIB("2027-01-04", "10:00"));
    assert.equal(await jumlahBatch(), 0, `a count date a year ahead was loaded: SAP-A is ${await stok("SAP-A")}, not 7`);
    assert.equal(h.status, 1, h.semua);
    assert.ok(h.keluar.includes(`Hitung!2: Tanggal 2027-11-26 untuk "SAP-A" belum terjadi (hari ini 2027-01-04`), h.semua);
    assert.ok(h.keluar.includes(`): mungkin salah tahun, karena ${EXCEL}. Ketik tanggalnya lengkap dengan tahun\n`), h.semua);
    assert.doesNotMatch(h.keluar, /Hitung!3:/);
    assert.doesNotMatch(h.keluar, /Tidak ada baris penjualan untuk/); // not one question for each day of a year
  });

  it("a Tanggal more than 14 days from --tanggal-hitung is stopped, before or after; 14 days is not", () => {
    const lama = muat(["--hitung", dengan(serial("2025-11-26")), ...arg, "--tanggal-hitung", H1]);
    assert.equal(lama.status, 1, `a sale made before the count was taken out: ${/SAP-A:.*/.exec(lama.keluar)?.[0]}`);
    assert.ok(lama.keluar.includes(`Hitung!2: Tanggal 2025-11-26 untuk "SAP-A" lebih dari 14 hari dari --tanggal-hitung 2026-11-26: mungkin salah tahun, karena ${EXCEL}. Periksa Tanggal baris itu (lengkap dengan tahun) dan --tanggal-hitung\n`), lama.semua);
    const f = dengan(serial(H1));
    for (const [tgl, kode] of [["2026-11-11", 1], ["2026-11-12", 0], ["2026-12-10", 0], ["2026-12-11", 1]]) {
      const h = muat(["--hitung", f, ...arg, "--tanggal-hitung", tgl]);
      assert.equal(h.status, kode, `--tanggal-hitung ${tgl}\n${h.semua}`);
      assert.equal(/Hitung!2: .*lebih dari 14 hari/.test(h.keluar), kode === 1);
    }
  });

  it("a time later than the run itself is stopped: today's date with a Jam still to come, with or without a Tanggal", () => {
    const jam17 = WIB(H1, "17:00"); // the run: day 1 at 17:00
    const h = muat(["--hitung", dengan(serial(H1), "17:01"), ...arg, "--tanggal-hitung", H1], jam17);
    assert.equal(h.status, 1, h.semua);
    assert.match(h.keluar, /Hitung!2: Jam hitung 2026-11-26 17:01 untuk "SAP-A" belum terjadi \(sekarang 2026-11-26 17:00 WIB\): periksa Jam dan tanggal hitungnya\n/);
    assert.doesNotMatch(h.keluar, /Hitung!3:/);
    const tanpa = muat(["--hitung", berkas("h-nanti.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-A", 10, "17:00"], ["SAP-B", 8, "18:00"]] })), ...arg, "--tanggal-hitung", H1], jam17);
    assert.equal(tanpa.status, 1, tanpa.semua);
    assert.match(tanpa.keluar, /Hitung!3: Jam hitung 2026-11-26 18:00 untuk "SAP-B" belum terjadi/);
    assert.doesNotMatch(tanpa.keluar, /Hitung!2:/); // 17:00 is now, not later
  });

  it("the run's day is the WIB day: at 01:00 WIB on 1 January (18:00 UTC the day before) a count of 31 December is fine, one of 31/12 typed that day is not", () => {
    const j = ["--penjualan", berkas("jual-desember.xlsx", laporanPenjualan([["2026-12-31", "16:00", "Plafon Sap Uji", 3]])), "--stok-toqoo", stokToqoo, "--tanggal-hitung", "2026-12-31"];
    const satu = (tgl) => berkas(`h-des-${tgl}.xlsx`, hitungan({ nama: "Hitung", baris: [["SAP-A", 10, "15:00", serial(tgl)]] }));
    const pagi = WIB("2027-01-01", "01:00");
    // --tanggal: the test database's own day is before 2027
    assert.match(muat(["--hitung", satu("2026-12-31"), ...j, "--tanggal", "2026-12-20"], pagi).keluar, /SAP-A: 10 - 3 = 7 batang {3}\(Penjualan!2\)\n/);
    const salah = muat(["--hitung", satu("2027-12-31"), ...j, "--tanggal", "2026-12-20"], pagi);
    assert.equal(salah.status, 1);
    assert.match(salah.keluar, /Hitung!2: Tanggal 2027-12-31 untuk "SAP-A" belum terjadi \(hari ini 2027-01-01\)/);
  });

  it("--tanggal-hitung later than today is stopped, once and not for every row", () => {
    const h = muat(["--hitung", dengan(serial(H1)), ...arg, "--tanggal-hitung", "2027-11-26"], WIB(H1, "17:00"));
    assert.equal(h.status, 1, h.semua);
    assert.match(h.keluar, /\nMASALAH \(1\)[^\n]*\n {2}--tanggal-hitung: 2027-11-26 belum terjadi \(hari ini 2026-11-26\): periksa tahunnya\n/);
  });
});

describe("[rev 3.56] the date column is found by its usual headings, or the run stops; it is never passed over", () => {
  // SAP-A: 10 on day 1 at 15:00, 3 sold on day 1 at 17:00 -> 7. SAP-B: 8 on day 2 at 16:00, 1 sold at 17:00 -> 7.
  const baris = [["SAP-A", 10, "15:00", serial(H1)], ["SAP-B", 8, "16:00", serial(H2)]];
  let arg;
  before(() => {
    arg = ["--penjualan", berkas("jual-judul.xlsx", laporanPenjualan([[H1, "17:00", "Plafon Sap Uji", 3], [H2, "17:00", "Lem Sap Uji", 1]])), "--stok-toqoo", stokToqoo, "--tanggal-hitung", H2];
  });

  for (const judul of ["Tgl", "Tgl. Hitung", "TANGGAL:", "Tanggal  Hitung", "Hari/Tanggal", "Tanggal-Opname", "tgl opname"]) {
    it(`"${judul}" is read: 10 - 3 = 7`, () => {
      const h = muat(["--hitung", berkas("h-judul.xlsx", hitungan({ nama: "Hitung", judul, baris })), ...arg]);
      assert.match(h.keluar, /SAP-A: 10 - 3 = 7 batang {3}\(Penjualan!2\)\n/, `the column "${judul}" was not read and nothing said so`);
      assert.equal(h.status, 0, h.semua);
      assert.match(h.keluar, /\nKolom Tanggal di lembar "Hitung": dibaca, 2 baris bertanggal \(1 baris 2026-11-26, 1 baris 2026-11-27\)\n/);
    });
  }

  it("any other heading with tgl or tanggal stops the run and names the sheet, the heading and its column", () => {
    for (const judul of ["Tgl kirim", "Tanggal (dihitung)", "Jam & Tanggal"]) {
      const h = muat(["--hitung", berkas("h-judul-lain.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-C", 1, "10:00"]] }, { nama: "Hitung 2", judul, baris })), ...arg]);
      assert.equal(h.status, 1, `"${judul}" was passed over\n${h.semua}`);
      assert.ok(h.keluar.includes(`\n  Hitung 2!1: Judul kolom E "${judul}" menyebut tanggal tetapi tidak dikenal. Bila isinya tanggal barang dihitung, ganti judulnya menjadi Tanggal; bila bukan, hapus kolom itu\n`), h.semua);
      assert.match(h.keluar, /\nKolom Tanggal di lembar "Hitung 2": tidak dibaca \(lihat MASALAH\)\n/);
      assert.match(h.keluar, /\nKolom Tanggal di lembar "Hitung": tidak ada; semua barisnya memakai --tanggal-hitung 2026-11-27\n/);
    }
  });

  it("two date columns on one sheet stop the run: which one is the count date is not guessed", () => {
    const h = muat(["--hitung", berkas("h-judul-dua.xlsx", hitungan({ nama: "Hitung", judul: ["Tanggal", "Tgl"], baris })), ...arg]);
    assert.equal(h.status, 1, h.semua);
    assert.match(h.keluar, /\n {2}Hitung!1: Ada lebih dari satu kolom tanggal \("Tanggal", "Tgl"\): sisakan satu, yang berisi tanggal barang dihitung\n/);
  });
});

describe("[rev 3.56] a date written on some rows only (a merged cell, or once at the top) stops the run", () => {
  // SAP-A, on the row under SAP-B's date, was counted on day 1 too: 3 sold that day at 17:00, so 10 - 3 = 7. On
  // --tanggal-hitung (day 2) that sale fell before its count, and 10 was loaded.
  let arg;
  before(() => {
    arg = ["--penjualan", berkas("jual-gabung.xlsx", laporanPenjualan([[H1, "17:00", "Plafon Sap Uji", 3], [H2, "17:00", "Lis Sap Uji", 1]])), "--stok-toqoo", stokToqoo, "--tanggal-hitung", H2];
  });
  const PESAN = (n, baris) => `\n  Hitung: Tanggal kosong di ${n} (${baris}), padahal lembar ini punya tanggal di baris lain. Isi Tanggal di setiap baris (sel yang digabung hanya menyimpan isinya di baris pertamanya), atau hapus kolom Tanggal bila seluruh lembar dihitung pada --tanggal-hitung 2026-11-27\n`;

  it("names the rows without a date; a sheet without the column keeps --tanggal-hitung", () => {
    const h = muat(["--hitung", berkas("h-gabung.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-B", 8, "15:00", serial(H1)], ["SAP-A", 10, "15:00", null]] },
      { nama: "Hitung 2", baris: [["SAP-C", 5, "10:00"]] })), ...arg]);
    assert.equal(h.status, 1, `accepted: ${/SAP-A:.*/.exec(h.keluar)?.[0]}`);
    assert.ok(h.keluar.includes(PESAN("1 baris", "Hitung!3")), h.semua);
    assert.doesNotMatch(h.keluar, /Hitung 2:/);
  });

  it("the date alone on a row above the items counts as a date of the sheet", () => {
    const h = muat(["--hitung", berkas("h-atas.xlsx", hitungan({ nama: "Hitung", baris: [[null, null, null, serial(H1)], ["SAP-A", 10, "15:00", null]] })), ...arg]);
    assert.equal(h.status, 1, h.semua);
    assert.ok(h.keluar.includes(PESAN("1 baris", "Hitung!3")), h.semua);
  });

  it("a row counted 0 needs a date only when it has a Jam; an all-blank column is the same as no column", () => {
    const nol = muat(["--hitung", berkas("h-nol.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-A", 10, "15:00", H1], ["SAP-B", 0, null, null], ["SAP-B", 0, "15:00", null]] })), ...arg]);
    assert.equal(nol.status, 1, nol.semua);
    assert.ok(nol.keluar.includes(PESAN("1 baris", "Hitung!4")), nol.semua);
    const kosong = muat(["--hitung", berkas("h-kosong.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-A", 10, "15:00", null]] })), ...arg]);
    assert.equal(kosong.status, 0, kosong.semua);
    assert.match(kosong.keluar, /\nKolom Tanggal di lembar "Hitung": ada tetapi kosong; semua barisnya memakai --tanggal-hitung 2026-11-27\n/);
  });

  it("more than 20 rows: the first 20 and the count", () => {
    const h = muat(["--hitung", berkas("h-banyak.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-A", 1, "15:00", H1], ...Array.from({ length: 23 }, () => ["SAP-A", 1, "15:00", null])] })), ...arg]);
    assert.equal(h.status, 1, h.semua);
    assert.ok(h.keluar.includes(PESAN("23 baris", `${Array.from({ length: 20 }, (_, i) => `Hitung!${i + 3}`).join(", ")} dan 3 baris lagi`)), h.semua);
  });
});

describe("[rev 3.56] sales after the last count day in the report", () => {
  // SAP-A: 10 on day 1 at 15:00, the only count.
  const h1 = () => berkas("h-satu.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-A", 10, "15:00"]] }));
  const jalan = (jual) => muat(["--hitung", h1(), "--penjualan", berkas("jual-akhir.xlsx", laporanPenjualan(jual)), "--stok-toqoo", stokToqoo, "--tanggal-hitung", H1]);
  const TANYA = /\nTidak ada baris penjualan setelah 2026-11-26: apakah toko masih berjualan di Toqoo setelah hari itu\? Bila ya, ekspor lagi Laporan Penjualan sampai hari terakhir berjualan di Toqoo\n/;

  it("no line after the last count day: asks whether the shop still sold in Toqoo; a question, not a stop", () => {
    const h = jalan([[H1, "16:00", "Plafon Sap Uji", 1]]);
    assert.match(h.keluar, /\nPenjualan setelah hari hitung terakhir \(2026-11-26\): 0 baris\n/);
    assert.match(h.keluar, TANYA);
    assert.equal(h.status, 0, h.semua);
  });

  it("a sale of day 2 typed on day 3 is taken out and stands in the line of sales after the last count day: 10 - 3 = 7", () => {
    const h = jalan([[H2, "09:00", "Plafon Sap Uji", 3, "2026-11-28"]]);
    assert.match(h.keluar, /SAP-A: 10 - 3 = 7 batang {3}\(Penjualan!2\)\n/);
    assert.match(h.keluar, /Penjualan setelah hari hitung terakhir \(2026-11-26\): 1 baris, diperiksa per barang seperti baris hari hitung \(Penjualan!2\)\n/);
    assert.match(h.keluar, /perlu diperiksa: tidak ada\n/);
    assert.doesNotMatch(h.keluar, TANYA);
  });
});

describe("[rev 3.56] --stok-tambahan with --penjualan: the same sale is never taken out twice", () => {
  // Shelf 1: 30 SAP-A at 10:00. Shelf 2, a sheet found later: 10 at 12:00. Row 2: 5 SAP-A sold at 14:00; row 3: 2 SAP-B at 14:00.
  // The right stock is 30 + 10 - 5 = 35: one combined file gives it; the late sheet on its own would give 25 + 5 = 30.
  const SUSULAN = { nama: "Hitung gudang", baris: [["SAP-A", 10, "12:00"]] };
  let arg;
  before(async () => {
    arg = ["--penjualan", berkas("jual-susulan.xlsx", laporanPenjualan([[H2, "14:00", "Plafon Sap Uji", 5], [H2, "14:00", "Lem Sap Uji", 2]])),
      "--stok-toqoo", stokToqoo, "--tanggal-hitung", H2];
    const gabungan = muat(["--hitung", berkas("h-gabungan.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-A", 30, "10:00"]] }, SUSULAN)), ...arg]);
    assert.match(gabungan.keluar, /SAP-A: 40 - 5 = 35 batang {3}\(Penjualan!2\)\n/, gabungan.semua);
    // SAP-B: 2 on shelf 1, both sold at 14:00 (row 3): sold out in this load, so it has no opening layer
    const h = muat(["--hitung", berkas("h-rak-1.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-A", 30, "10:00"], ["SAP-B", 2, "10:00"]] })), ...arg, "--muat"]);
    assert.equal(h.status, 0, h.semua);
    assert.equal(await stok("SAP-A"), 25);
    assert.match(h.keluar, /Habis terjual setelah dihitung, tidak dimuat \(1\): SAP-B\n/);
  });

  it("a late sheet of an item already loaded, with sales to take out, is stopped, also with --tambah-barang-sama; nothing is loaded", async () => {
    const h = muat(["--hitung", berkas("h-rak-2.xlsx", hitungan(SUSULAN)), ...arg, "--stok-tambahan", "--tambah-barang-sama", "--muat"]);
    assert.equal(h.status, 1, `the late sheet was loaded with Penjualan!2 taken out again: SAP-A is ${await stok("SAP-A")}, not 35\n${h.semua}`);
    assert.match(h.keluar, /Stok awal: "SAP-A" sudah punya lapisan saldo awal, dan muatan ini akan mengurangi 5 karena penjualan setelah dihitung \(Penjualan!2\): penjualan yang sama bisa terpotong dua kali\./);
    assert.match(h.keluar, /Tidak ada panggilan ke database untuk memuat/);
    assert.equal(await stok("SAP-A"), 25);
    assert.equal(await jumlahBatch(), 1);
  });

  it("the stop names a way that also works after the first 2027 nota, then emptying with its limit", () => {
    const h = muat(["--hitung", berkas("h-rak-2-jalan.xlsx", hitungan(SUSULAN)), ...arg, "--stok-tambahan"]);
    assert.equal(h.status, 1, h.semua);
    assert.ok(h.keluar.includes("penjualan yang sama bisa terpotong dua kali. Jalan keluarnya, juga setelah nota pertama 2027: hitung ulang lembar susulan ini saat toko tutup, lalu muat dengan --stok-tambahan dan --tambah-barang-sama TANPA kedua laporan Toqoo (--penjualan dan --stok-toqoo), jadi tidak ada yang bisa terpotong dua kali. Jalan lain, hanya sebelum nota pertama 2027: kosongkan dengan kosongkan-produksi (mengosongkan semua muatan), lalu muat satu berkas gabungan yang berisi semua lembar hitungan\n"), h.keluar);
  });

  it("also when the sales would take the late sheet to exactly 0 (nothing left to load for the item)", async () => {
    const h = muat(["--hitung", berkas("h-rak-2-habis.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-A", 5, "12:00"], ["SAP-C", 4, "12:00"]] })), ...arg, "--stok-tambahan", "--muat"]);
    assert.equal(h.status, 1, h.semua);
    assert.match(h.keluar, /Stok awal: "SAP-A" sudah punya lapisan saldo awal/);
    assert.equal(await jumlahBatch(), 1);
  });

  it("allowed: with --tambah-barang-sama the late sheet without the sales files, and as before a late sheet of an item not loaded yet", async () => {
    const tanpa = muat(["--hitung", berkas("h-rak-2-tanpa.xlsx", hitungan(SUSULAN)), "--stok-tambahan", "--tambah-barang-sama"]);
    assert.equal(tanpa.status, 0, tanpa.semua);
    const lain = muat(["--hitung", berkas("h-lem.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-B", 8, "12:00"]] })), ...arg, "--stok-tambahan"]);
    assert.equal(lain.status, 0, lain.semua);
    assert.match(lain.keluar, /SAP-B: 8 - 2 = 6 batang {3}\(Penjualan!3\)\n/);
  });

  // SAP-A again: 5 sold at 11:00, after shelf 1 (30 at 10:00) and before the late sheet (10 at 12:00). One combined file lists it
  // (40 - 0 = 40, right when the 5 left shelf 2 before it was counted; 35 when they left shelf 1). The late sheet must say so too.
  it("a sale typed before the late sheet's time is listed like in one combined file, and the load goes on", async () => {
    const j = ["--penjualan", berkas("jual-antara.xlsx", laporanPenjualan([[H2, "11:00", "Plafon Sap Uji", 5], [H2, "11:00", "Lis Sap Uji", 1]])), "--stok-toqoo", stokToqoo, "--tanggal-hitung", H2];
    const gabungan = muat(["--hitung", berkas("h-antara-gabungan.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-A", 30, "10:00"]] }, SUSULAN)), ...j]);
    assert.match(gabungan.keluar, /Penjualan!2: antara dua jam hitung \(/);
    // SAP-C has no opening layer: it may have been sold out in the first load, so its sale is listed too
    const h = muat(["--hitung", berkas("h-antara.xlsx", hitungan(SUSULAN, { nama: "Hitung 2", baris: [["SAP-C", 4, "12:00"]] })), ...j, "--stok-tambahan", "--tambah-barang-sama"]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /SAP-A: 10 - 0 = 10 batang\n/);
    assert.ok(h.keluar.includes("\n  Penjualan!2: antara dua jam hitung (muatan yang sudah ada, jamnya tidak tercatat, dan hitungan susulan ini 2026-11-27 12:00) - \"Plafon Sap Uji\" QTY 5"),
      `the sale the combined file lists is not named in the late load\n${h.keluar}`);
    assert.match(h.keluar, /\n {2}Penjualan!3: diketik sebelum hitungan susulan ini \(2026-11-27 12:00\)/);
    assert.match(h.keluar, /0 baris dikurangi; 0 baris terjual sebelum barangnya dihitung/);
  });

  // SAP-B: 2 on shelf 1 at 10:00, both sold at 14:00: the first load gave 0 and no layer. Late sheet: 8 at 16:00. From shelf 1:
  // 0 + 8 = 8 is right. From the late shelf before it was counted: shelf 1 still holds its 2, so 10 is right.
  it("an item the first load sold out: its sale before the late sheet's time is listed, as the combined file lists it", () => {
    const rak2 = { nama: "Hitung gudang", baris: [["SAP-B", 8, "16:00"], ["SAP-C", 4, "13:00"]] };
    const gabungan = muat(["--hitung", berkas("h-habis-gabungan.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-B", 2, "10:00"]] }, rak2)), ...arg]);
    assert.match(gabungan.keluar, /Penjualan!3: antara dua jam hitung \(2026-11-27 10:00 dan 2026-11-27 16:00\)/);
    const h = muat(["--hitung", berkas("h-habis.xlsx", hitungan(rak2)), ...arg, "--stok-tambahan"]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /SAP-B: 8 - 0 = 8 batang\n/);
    assert.ok(h.keluar.includes("\n  Penjualan!3: diketik sebelum hitungan susulan ini (2026-11-27 16:00): bila barang ini ada di muatan sebelumnya, penjualan ini antara dua jam hitung dan mungkin sudah dikurangi di sana - \"Lem Sap Uji\" QTY 2"),
      `the late load does not name Penjualan!3\n${h.keluar}`);
    assert.ok(h.keluar.includes(`\n${saldo.AWALAN_PENJUALAN_TIDAK_DIKURANGI}2\n`), h.keluar); // row 2 (SAP-A, not in this sheet) and row 3
  });

  it("also a sale of an earlier day than the late sheet's own count day; one more than 14 days before it is ignored", () => {
    const j = ["--penjualan", berkas("jual-hari-lalu.xlsx", laporanPenjualan([[H1, "16:00", "Plafon Sap Uji", 5], [H1, "16:00", "Lem Sap Uji", 1], ["2026-11-12", "16:00", "Plafon Sap Uji", 9]])),
      "--stok-toqoo", stokToqoo, "--tanggal-hitung", H2];
    const h = muat(["--hitung", berkas("h-hari-lalu.xlsx", hitungan(SUSULAN)), ...j, "--stok-tambahan", "--tambah-barang-sama"]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /\n {2}Penjualan!2: antara dua jam hitung \(muatan yang sudah ada/);
    assert.doesNotMatch(h.keluar, /Penjualan![34]:/);
    assert.match(h.keluar, /2 baris hari lain \(diabaikan\)/);
  });

  // SAP-B: 2 on shelf 1 and 8 on the late sheet, 2 sold at 14:00: the right stock is 10 - 2 = 8. The first load took the 2 out
  // (sold out, no layer), and the late sheet takes them out again: 8 - 2 = 6.
  it("an item without a layer whose sales are taken out is listed: an earlier load may have sold it out already", () => {
    const h = muat(["--hitung", berkas("h-lem-2.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-B", 8, "12:00"], ["SAP-C", 4, "12:00"]] })), ...arg, "--stok-tambahan"]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /SAP-B: 8 - 2 = 6 batang {3}\(Penjualan!3\)\n/);
    assert.ok(h.keluar.includes("\nBarang tanpa lapisan saldo awal yang penjualannya dikurangi di muatan tambahan ini (1); periksa dengan tangan:\n"
      + "  SAP-B: dikurangi 2 (Penjualan!3). Bila barang ini ada di muatan sebelumnya dan habis terjual di sana, penjualan ini sudah dikurangi di sana\n"), h.keluar);
  });
});

/** Laporan Penjualan from its own cells, rows from 2: [jam on day 1, No Invoice, Nama SKU, QTY, another day]. */
const jualNota = (nama, rows, ...lain) => berkas(nama, buatXlsx([{ nama: "Sheet1", baris: [["Tgl Input", "Tgl Transaksi", "No Invoice", "Nama SKU", "QTY", "Kode Retur/Inv"],
  ...rows.map(([jam, inv, sku, qty, tgl = H1]) => [`${tgl} ${jam}:00`, serial(tgl), inv, sku, qty, null])] }, ...lain]));

describe("[rev 3.56] a sales export that is not one whole export", () => {
  // SAP-A: 10 on day 1 at 15:00.
  const jalan = (jual, stok = stokToqoo, ...lain) => muat(["--hitung", berkas("h-ekspor.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-A", 10, "15:00"]] })), "--penjualan", jual, "--stok-toqoo", stok, "--tanggal-hitung", H1, ...lain]);

  it("a second sheet with 3 more sold (10 - 1 - 3 = 6) stops the run and names neither the file nor the sheet, also with --muat", async () => {
    const h = jalan(jualNota("Ekspor rahasia.xlsx", [["16:00", "I-1", "Plafon Sap Uji", 1]], { nama: "Tempelan", baris: [["Tgl Input"], [`${H1} 17:00:00`, serial(H1), "I-2", "Plafon Sap Uji", 3]] }), stokToqoo, "--muat", "--stok-tambahan");
    assert.equal(h.status, 1, `the 3 on the other sheet were left in the stock: ${/SAP-A:.*/.exec(h.keluar)?.[0]}`);
    assert.match(h.galat, /^muat-saldo-awal: Laporan Penjualan: berkasnya punya lembar lain yang berisi \(1 lembar/);
    assert.doesNotMatch(h.semua, /Tempelan|Ekspor rahasia/);
    assert.equal(await jumlahBatch(), 1); // the first load of the tests above
  });

  it("a second product of that name in Laporan Stok Aktual, or a row without a Nama SKU: listed and counted as not taken out", () => {
    const stok = berkas("stok-dua-produk.xlsx", buatXlsx([{ nama: "Sheet1", baris: [["ID/Kode SKU", "Nama SKU", "Satuan"], ["TQ-SAP-A", "Plafon Sap Uji", "btg"], ["TQ-ASING", "Plafon Sap Uji", "btg"]] }]));
    const h = jalan(jualNota("jual-dua-produk.xlsx", [["16:00", "I-1", "Plafon Sap Uji", 3], ["17:00", "I-1", null, 2]]), stok);
    assert.match(h.keluar, /SAP-A: 10 - 0 = 10 batang\n/);
    assert.match(h.keluar, /\n {2}Penjualan!2: Laporan Stok Aktual memuat nama ini dengan ID\/Kode SKU yang bukan milik SAP-A \(TQ-ASING\): mungkin produk lain yang namanya sama - "Plafon Sap Uji" QTY 3/);
    assert.match(h.keluar, /\n {2}Penjualan!3: Nama SKU kosong - "" QTY 2 \(No Invoice I-1\)/);
    assert.ok(h.keluar.includes(`\n${saldo.AWALAN_PENJUALAN_TIDAK_DIKURANGI}2\n`), h.keluar);
  });

  it("one nota that is in the file twice is listed, 3 of them stop the load", () => {
    const dua = (inv) => [["16:00", inv, "Plafon Sap Uji", 1], ["16:00", inv, "Plafon Sap Uji", 1]];
    const satu = jalan(jualNota("jual-ulang-1.xlsx", [...dua("I-1"), ["16:30", "I-2", "Plafon Sap Uji", 3]]));
    assert.match(satu.keluar, /SAP-A: 10 - 3 = 7 batang {3}\(Penjualan!4\)\n/);
    assert.ok(satu.keluar.includes(`\n${saldo.AWALAN_PENJUALAN_TIDAK_DIKURANGI}2\n`), satu.keluar);
    const tiga = jalan(jualNota("jual-ulang-3.xlsx", [...dua("I-1"), ...dua("I-2"), ...dua("I-3")]));
    assert.equal(tiga.status, 1, tiga.semua);
    assert.match(tiga.keluar, /\n {2}Penjualan: ada 3 nota yang semua barisnya muncul dua kali atau lebih: /);
    assert.match(tiga.keluar, /\nTidak ada panggilan ke database untuk memuat\./);
  });

  it("3 doubled notas weeks before the count do not stop the load; the first count day in the column Tanggal decides, not --tanggal-hitung", () => {
    // SAP-C 6 on day 1 at 15:00, SAP-B 5 on day 2 at 09:00 (--tanggal-hitung day 2); 1 SAP-C sold on day 1 at 16:00: 6 - 1 = 5
    const hitung = berkas("h-ulang-lama.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-C", 6, "15:00", H1], ["SAP-B", 5, "09:00", H2]] }));
    const jalankan = (nama, tgl) => muat(["--hitung", hitung, "--stok-toqoo", stokToqoo, "--tanggal-hitung", H2, "--stok-tambahan", "--penjualan",
      jualNota(nama, [...["I-1", "I-2", "I-3"].flatMap((inv) => Array(2).fill(["10:00", inv, "Lis Sap Uji", 1, tgl])), ["16:00", "I-4", "Lis Sap Uji", 1]])]);
    const lama = jalankan("jual-ulang-lama.xlsx", "2026-11-02");
    assert.equal(lama.status, 0, lama.semua);
    assert.match(lama.keluar, /SAP-C: 6 - 1 = 5 batang {3}\(Penjualan!8\)\n/);
    assert.match(lama.keluar, /; 6 baris hari lain \(diabaikan\)/);
    assert.ok(lama.keluar.includes(`\n${saldo.AWALAN_PENJUALAN_TIDAK_DIKURANGI}0\n`), lama.keluar);
    assert.doesNotMatch(lama.keluar, /semua baris(nya| nota)/);
    const kini = jalankan("jual-ulang-kini.xlsx", H1);
    assert.equal(kini.status, 1, kini.semua);
    assert.match(kini.keluar, /\n {2}Penjualan: ada 3 nota yang semua barisnya muncul dua kali atau lebih: /);
  });
});

describe("[rev 3.56] a column that is not read but holds dates in its stock rows stops the run", () => {
  // SAP-A: 10 on day 1 at 15:00, 3 sold that day at 17:00 -> 7. Dated on --tanggal-hitung (day 2) it loads 10.
  let arg;
  const lembar = (judul, tgl) => berkas("h-kolom.xlsx", buatXlsx([{ nama: "Hitung", baris: [[...HEADER_HITUNG, null, judul], ["SAP-A", null, 10, "15:00", null, tgl], ["SAP-B", null, 5, "15:00", null, null]] }]));
  const PESAN = "\n  Hitung!1: Kolom F tidak dibaca, padahal berisi tanggal di baris barang. Bila isinya tanggal barang dihitung, tulis judul Tanggal di baris 1 kolom itu; bila bukan, hapus kolom itu\n";
  before(() => {
    arg = ["--penjualan", berkas("jual-kolom.xlsx", laporanPenjualan([[H1, "17:00", "Plafon Sap Uji", 3], [H2, "08:00", "Lis Sap Uji", 1]])), "--stok-toqoo", stokToqoo, "--tanggal-hitung", H2, "--stok-tambahan"];
  });

  for (const judul of [null, "Hari", "Hari hitung", "Tangal", "Tg. hitung", "Date", "Waktu"]) {
    it(`heading ${JSON.stringify(judul)}: named by its letter only`, () => {
      const h = muat(["--hitung", lembar(judul, serial(H1)), ...arg]);
      assert.equal(h.status, 1, `passed over: ${/SAP-A:.*/.exec(h.keluar)?.[0]}`);
      assert.ok(h.keluar.includes(PESAN), h.keluar);
      assert.match(h.keluar, /\nKolom Tanggal di lembar "Hitung": tidak dibaca \(lihat MASALAH\)\n/);
    });
  }

  it("the limits: 14 days on either side, a time with the date, the same day a year off, a date typed as text; no other number or text", () => {
    for (const [isi, stop] of [[serial("2026-11-13"), true], [serial("2026-11-12"), false], [serial("2026-12-11"), true], [serial("2026-12-12"), false], [serial(H1) + 0.625, true],
      [serial("2027-11-26"), true], [serial("2025-11-26"), true], [H1, true], ["26/11/2026", true], ["26-11-2026 15:00", true], [15000, false], [0.625, false], ["rak 3", false], ["10-12", false]]) {
      const h = muat(["--hitung", lembar("Catatan", isi), ...arg]);
      assert.equal(h.keluar.includes(PESAN), stop, `${isi}\n${h.keluar}`);
    }
  });

  it("without the two Toqoo reports no date is read, so nothing stops", () => {
    const h = muat(["--hitung", lembar("Hari", serial(H1)), "--stok-tambahan", "--tambah-barang-sama"]);
    assert.equal(h.status, 0, h.semua);
  });
});

describe("[rev 3.56] a count that runs past midnight on a sheet without a date", () => {
  // SAP-B 5 at 21:00, then SAP-C 10 at 00:30, really on day 2. 4 SAP-C were sold on day 1 at 10:00, before it was counted.
  let arg;
  const MALAM = (jam, baris = "Hitung!3") => `\n  ${baris}: Jam ${jam} untuk "SAP-C" ada di malam hari (sebelum 06:00), padahal baris ini tidak punya Tanggal. `;
  before(() => {
    arg = ["--penjualan", berkas("jual-malam.xlsx", laporanPenjualan([[H1, "10:00", "Lis Sap Uji", 4]])), "--stok-toqoo", stokToqoo, "--tanggal-hitung", H1, "--stok-tambahan"];
  });
  const jalan = (...lembar) => muat(["--hitung", berkas("h-malam.xlsx", hitungan(...lembar)), ...arg]);

  it("stops at the row: as the sheet stands 10 - 4 = 6 would be loaded", () => {
    const h = jalan({ nama: "Hitung", baris: [["SAP-B", 5, "21:00"], ["SAP-C", 10, "00:30"]] });
    assert.equal(h.status, 1, h.semua);
    assert.ok(h.keluar.includes(MALAM("00:30")), h.keluar);
  });
  it("with the date filled in: 10 stay, and nothing stops", () => {
    const h = jalan({ nama: "Hitung", baris: [["SAP-B", 5, "21:00", H1], ["SAP-C", 10, "00:30", H2]] });
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /SAP-C: 10 - 0 = 10 batang\n/);
  });
  it("05:59 stops and 06:00 does not, whatever the other rows and sheets hold", () => {
    for (const [sore, pagi, stop] of [["18:00", "05:59", true], ["11:30", "05:59", true], ["18:00", "06:00", false]]) {
      const h = jalan({ nama: "Hitung", baris: [["SAP-B", 5, sore], ["SAP-C", 10, pagi]] });
      assert.deepEqual([h.status, h.keluar.includes(MALAM(pagi))], stop ? [1, true] : [0, false], `${sore} ${pagi}`);
    }
    assert.ok(jalan({ nama: "Hitung", baris: [["SAP-B", 5, "21:00"]] }, { nama: "Hitung 2", baris: [["SAP-C", 10, "00:30"]] }).keluar.includes(MALAM("00:30", "Hitung 2!2")));
  });
});
