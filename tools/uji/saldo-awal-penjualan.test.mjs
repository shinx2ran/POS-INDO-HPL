// tools/muat-saldo-awal.mjs stok with the count-day sales [rev 3.56]: sales after the last count day, a late sheet loaded
// on top (--stok-tambahan), and a paper count over two days (column Tanggal). The CLI as a child process against a local
// test database; stores, items, Toqoo names and exports are invented. Every figure is worked out by hand in the comments.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import { PEMILIK_UJI, bukaKlien, folderSementara, jalankanAlat, siapkanServer } from "./bantu.mjs";
import { HEADER_HITUNG, TOKO_ID, UID, berkasBarang, buatXlsx, dbDunia, serial, tulisBerkas } from "./saldo-bantu.mjs";

const H1 = "2026-11-26"; // count day 1 (WIB)
const H2 = "2026-11-27"; // the next day
const HEX = (s) => crypto.createHash("sha256").update(s).digest("hex");
const WIB = (tgl, jam) => new Date(`${tgl}T${jam}:00+07:00`).toISOString();

/** Laporan Penjualan, lines from row 2: [tanggal, jam, Nama SKU, QTY]. */
const laporanPenjualan = (rows) => buatXlsx([{ nama: "Sheet1", baris: [["Tgl Input", "Tgl Transaksi", "No Invoice", "Nama SKU", "QTY", "Kode Retur/Inv"],
  ...rows.map(([tgl, jam, nama, qty], i) => [`${tgl} ${jam}:00`, serial(tgl), `INV-${i + 2}`, nama, qty, null])] }]);
/** A count file: sheets [{ nama, baris: [[kode, qty, jam, tanggal?], ...] }], the column Tanggal only when a row gives one. */
const hitungan = (...lembar) => buatXlsx(lembar.map((l) => ({ nama: l.nama, baris: [
  l.baris.some((b) => b.length > 3) ? [...HEADER_HITUNG, "Tanggal"] : HEADER_HITUNG,
  ...l.baris.map(([kode, qty, jam, tgl]) => [kode, null, qty, jam ?? null, tgl ?? null])] })));

// one selling unit each, so QTY is in base units
const BARANG = [["SAP-A", "Plafon Sap Uji"], ["SAP-B", "Lem Sap Uji"], ["SAP-C", "Lis Sap Uji"]];
let db;
let k;
let dir;
let barang;
let stokToqoo;
const berkas = (nama, isi) => tulisBerkas(dir, nama, isi);
const muat = (args) => jalankanAlat("tools/muat-saldo-awal.mjs", ["stok", "--toko", "CV", "--barang", barang, ...args,
  "--url", db.url, "--peran", PEMILIK_UJI, "--lingkungan", "lokal"]);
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
  // SAP-A: 10 on day 1 at 15:00; 3 sold on day 2 at 10:00 -> 7. SAP-B: 8 on day 2 (no Tanggal: --tanggal-hitung) at 16:00;
  // 1 sold on day 1 at 09:00, before its count -> 8. SAP-C: 4 on day 1 at 20:00 and 6 on day 2 at 08:00; 1 sold on day 1
  // at 21:00, between the two -> listed; 2 sold on day 2 at 09:00 -> 10 - 2 = 8.
  const JUAL = [[H1, "09:00", "Lem Sap Uji", 1], [H2, "10:00", "Plafon Sap Uji", 3], [H1, "21:00", "Lis Sap Uji", 1], [H2, "09:00", "Lis Sap Uji", 2]];
  let arg;
  before(() => {
    arg = ["--penjualan", berkas("jual-dua-hari.xlsx", laporanPenjualan(JUAL)), "--stok-toqoo", stokToqoo, "--tanggal-hitung", H2];
  });

  it("each row's Jam belongs to its own Tanggal; a row without one is on --tanggal-hitung", () => {
    const f = berkas("h-dua-hari.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-A", 10, "15:00", H1], ["SAP-B", 8, "16:00", null], ["SAP-C", 4, "20:00", serial(H1)]] },
      { nama: "Hitung gudang", baris: [["SAP-C", 6, "08:00"]] })); // this sheet has no column Tanggal at all
    const h = muat(["--hitung", f, ...arg]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /SAP-A: 10 - 3 = 7 {3}\(Penjualan!3\)\n/);
    assert.match(h.keluar, /SAP-B: 8 - 0 = 8\n/);
    assert.match(h.keluar, /SAP-C: 10 - 2 = 8 {3}\(Penjualan!5\)\n/);
    assert.match(h.keluar, /Penjualan!4: antara dua jam hitung \(2026-11-26 20:00 dan 2026-11-27 08:00\)/);
    assert.match(h.keluar, /Penjualan hari hitung \(2026-11-26, 2026-11-27\): 2 baris dikurangi; 1 baris terjual sebelum barangnya dihitung/);
    assert.match(h.keluar, /Hari hitung: 2026-11-27; jam hitung tiap baris dari kolom Jam/);
    assert.match(h.keluar, /\nKolom Tanggal: 2 baris dihitung 2026-11-26; baris tanpa Tanggal memakai 2026-11-27\n/);
    assert.match(h.keluar, /Jumlah total \(satuan dasar\): 23\n/); // 7 + 8 + 8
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
    assert.doesNotMatch(h.keluar, /Kolom Tanggal/);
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
    assert.match(gabungan.keluar, /SAP-A: 40 - 5 = 35 {3}\(Penjualan!2\)\n/, gabungan.semua);
    const h = muat(["--hitung", berkas("h-rak-1.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-A", 30, "10:00"]] })), ...arg, "--muat"]);
    assert.equal(h.status, 0, h.semua);
    assert.equal(await stok("SAP-A"), 25);
  });

  it("a late sheet of an item already loaded, with sales to take out, is stopped; nothing is loaded", async () => {
    const h = muat(["--hitung", berkas("h-rak-2.xlsx", hitungan(SUSULAN)), ...arg, "--stok-tambahan", "--muat"]);
    assert.equal(h.status, 1, `the late sheet was loaded with Penjualan!2 taken out again: SAP-A is ${await stok("SAP-A")}, not 35\n${h.semua}`);
    assert.match(h.keluar, /Stok awal: "SAP-A" sudah punya lapisan saldo awal, dan muatan ini akan mengurangi 5 karena penjualan setelah dihitung \(Penjualan!2\): penjualan yang sama bisa terpotong dua kali\. Kosongkan dulu dengan kosongkan-produksi \(mengosongkan semua muatan, hanya bisa sebelum nota pertama 2027\), lalu muat satu berkas gabungan yang berisi semua lembar hitungan/);
    assert.match(h.keluar, /Tidak ada panggilan ke database untuk memuat/);
    assert.equal(await stok("SAP-A"), 25);
    assert.equal(await jumlahBatch(), 1);
  });

  it("also when the sales would take the late sheet to exactly 0 (nothing left to load for the item)", async () => {
    const h = muat(["--hitung", berkas("h-rak-2-habis.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-A", 5, "12:00"], ["SAP-C", 4, "12:00"]] })), ...arg, "--stok-tambahan", "--muat"]);
    assert.equal(h.status, 1, h.semua);
    assert.match(h.keluar, /Stok awal: "SAP-A" sudah punya lapisan saldo awal/);
    assert.equal(await jumlahBatch(), 1);
  });

  it("allowed as before: the late sheet without the sales files, and a late sheet of an item not loaded yet", async () => {
    const tanpa = muat(["--hitung", berkas("h-rak-2-tanpa.xlsx", hitungan(SUSULAN)), "--stok-tambahan"]);
    assert.equal(tanpa.status, 0, tanpa.semua);
    const lain = muat(["--hitung", berkas("h-lem.xlsx", hitungan({ nama: "Hitung", baris: [["SAP-B", 8, "12:00"]] })), ...arg, "--stok-tambahan"]);
    assert.equal(lain.status, 0, lain.semua);
    assert.match(lain.keluar, /SAP-B: 8 - 2 = 6 {3}\(Penjualan!3\)\n/);
  });
});
