// tools/muat-saldo-awal.mjs as the owner runs it: the CLI as a child process against a local test database
// with every migration, two invented stores and invented items and customers (tools/uji/saldo-bantu.mjs).
// Dry run by default; every figure is checked by hand in the comments.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { after, before, describe, it } from "node:test";
import * as saldo from "../lib/saldo-awal.mjs";
import { PEMILIK_UJI, bukaKlien, folderSementara, jalankanAlat, siapkanServer } from "./bantu.mjs";
import { HEADER_HITUNG, TOKO_ID, aksiPada, berkasBarang, berkasHitung, berkasPiutang, buatXlsx, dbDunia, tulisBerkas } from "./saldo-bantu.mjs";

let db;
let k;
let dir;
before(async () => {
  await siapkanServer();
  db = await dbDunia("muat");
  k = await bukaKlien(db.url);
  dir = folderSementara("muat");
});
after(async () => {
  await k?.end();
  await db?.hapus();
});

const SAMBUNG = () => ["--url", db.url, "--peran", PEMILIK_UJI, "--lingkungan", "lokal"];
const muat = (jenis, args) => jalankanAlat("tools/muat-saldo-awal.mjs", [jenis, ...args, ...SAMBUNG()]);
const berkas = (nama, isi) => tulisBerkas(dir, nama, isi);
const daftar = (nama, baris) => berkas(nama, `${baris.join("\n")}\n`);

const TABEL = ["batch_saldo_awal", "lapisan_stok", "mutasi_stok", "piutang_awal", "sesi_kas", "permintaan_aksi", "log_audit"];
async function jejak() {
  const r = await k.query(TABEL.map((t) => `SELECT '${t}' AS t, count(*)::int AS n FROM ${t}`).join(" UNION ALL "));
  return Object.fromEntries(r.rows.map((x) => [x.t, x.n]));
}
const stokBarang = async (kode) => {
  const r = await k.query(
    `SELECT l.qty_sisa::text AS qty, l.biaya_satuan::text AS biaya FROM lapisan_stok l JOIN barang b ON b.id = l.barang_id WHERE b.kode = $1 ORDER BY l.dibuat_pada`, [kode]);
  return r.rows;
};

describe("stok: dry run by default, then the real load", () => {
  // Count: UJI-PLF 20 + 5 (a row of another sheet, code in other case with a space) = 25 batang; UJI-LEM 12 + 3 = 15 kaleng;
  // UJI-EDG 12.5 meter; UJI-NOL 0. Cost: PLF dus 15 at "Rp 300.000" -> 20,000; LEM dus 12 at 100000 -> 8,333; EDG rol 50 at 1.000.000 -> 20,000.
  // Values: 25 x 20,000 = 500,000; 15 x 8,333 = 124,995; 12.5 x 20,000 = 250,000; total 874,995.
  let hitung;
  let barang;
  before(() => {
    hitung = berkas("h1.xlsx", berkasHitung([
      { nama: "Hitung", baris: [["UJI-PLF", 20], ["uji-plf ", "5"], ["UJI-LEM", "12"], ["UJI-EDG", 12.5], ["UJI-NOL", 0]] },
      { nama: "Hitung rak 2", baris: [["UJI-LEM", 3]] },
      { nama: "Petunjuk", baris: [["bukan hitungan", 99]] },
    ]));
    barang = berkas("b1.xlsx", berkasBarang([
      ["UJI-PLF", "batang", 1, null], ["UJI-PLF", "dus", 15, "Rp 300.000"], ["UJI-LEM", "dus", 12, 100000], ["UJI-EDG", "rol", 50, "1.000.000"],
      ["UJI-NOL", "kotak", 1, 5000], ["CONTOH-X", "dus", 1, 1, "CONTOH - hapus"],
    ]));
  });

  it("without --muat nothing is written; the report shows rows, totals and the database's own acceptance", async () => {
    const awal = await jejak();
    const h = muat("stok", ["--toko", "CV", "--hitung", hitung, "--barang", barang, "--nomor-batch", "UJI-STOK-1"]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /SIMULASI \(dry run\): tidak ada yang ditulis/);
    assert.match(h.keluar, /Barang yang akan dimuat: 3 .*Jumlah total \(satuan dasar\): 52,5/);
    assert.match(h.keluar, /Rp 874\.995/);
    assert.match(h.keluar, /Lembar dibaca: Hitung \(5 baris\), Hitung rak 2 \(1 baris\)/);
    assert.match(h.keluar, /\nLembar terlihat yang TIDAK dibaca: "Petunjuk"\n/);
    assert.ok(h.keluar.includes(`\n${saldo.AWALAN_LEMBAR_TIDAK_DIBACA}1\n`), h.keluar);
    assert.match(h.keluar, /Dihitung 0, tidak dimuat \(1\): UJI-NOL/);
    assert.match(h.keluar, /jumlah_baris 3, total_nilai 874995, berkas_sha256 [0-9a-f]{64}/);
    assert.match(h.keluar, /akan menerima batch UJI-STOK-1: 3 baris, total nilai Rp 874\.995, total jumlah 52,5/);
    assert.deepEqual(await jejak(), awal);
    // --coba is the same dry run said out loud; --coba with --muat is a contradiction
    assert.equal(muat("stok", ["--toko", "CV", "--hitung", hitung, "--barang", barang, "--coba"]).status, 0);
    assert.deepEqual(await jejak(), awal);
    const salah = muat("stok", ["--toko", "CV", "--hitung", hitung, "--barang", barang, "--coba", "--muat"]);
    assert.equal(salah.status, 1);
    assert.match(salah.galat, /exclude each other/);
    assert.deepEqual(await jejak(), awal);
  });

  it("--muat loads one layer per item with the summed count and the cost per base unit", async () => {
    const awal = await jejak();
    const h = muat("stok", ["--toko", "CV", "--hitung", hitung, "--barang", barang, "--nomor-batch", "UJI-STOK-1", "--muat", "--laporan", `${dir}/laporan1.txt`]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /MUAT SUNGGUHAN/);
    assert.match(h.keluar, /SELESAI: batch UJI-STOK-1 dimuat/);
    assert.match(fs.readFileSync(`${dir}/laporan1.txt`, "utf8"), /SELESAI/);
    assert.deepEqual(await stokBarang("UJI-PLF"), [{ qty: "25.000", biaya: "20000" }]);
    assert.deepEqual(await stokBarang("UJI-LEM"), [{ qty: "15.000", biaya: "8333" }]);
    assert.deepEqual(await stokBarang("UJI-EDG"), [{ qty: "12.500", biaya: "20000" }]);
    assert.deepEqual(await stokBarang("UJI-NOL"), []);
    const b = (await k.query("SELECT jumlah_baris, total_qty::text, total_nilai::text, berkas_sha256 FROM batch_saldo_awal WHERE nomor_batch = 'UJI-STOK-1'")).rows;
    assert.equal(b.length, 1);
    assert.equal(b[0].jumlah_baris, 3);
    assert.equal(b[0].total_qty, "52.500");
    assert.equal(b[0].total_nilai, "874995");
    assert.match(b[0].berkas_sha256, /^[0-9a-f]{64}$/);
    const sesudah = await jejak();
    assert.equal(sesudah.batch_saldo_awal, awal.batch_saldo_awal + 1);
    assert.equal(sesudah.lapisan_stok, awal.lapisan_stok + 3);
    // the stock value in the books (3.2 rounding) equals the tool's control total
    const nilai = await k.query("SELECT coalesce(sum(nilai), 0)::text AS n FROM mutasi_stok WHERE jenis = 'saldo_awal'");
    assert.equal(nilai.rows[0].n, "874995");
  });

  it("the same file again is refused with the earlier batch named; a new batch number does not help; nothing more is written", async () => {
    const awal = await jejak();
    const a = muat("stok", ["--toko", "CV", "--hitung", hitung, "--barang", barang, "--nomor-batch", "UJI-STOK-1", "--muat", "--stok-tambahan", "--tambah-barang-sama"]);
    assert.equal(a.status, 1);
    assert.match(a.keluar, /DITOLAK database: BATCH_SUDAH_DIMUAT/);
    const b = muat("stok", ["--toko", "CV", "--hitung", hitung, "--barang", barang, "--nomor-batch", "UJI-STOK-2", "--muat", "--stok-tambahan", "--tambah-barang-sama"]);
    assert.equal(b.status, 1);
    assert.match(b.keluar, /Berkas yang sama sudah dimuat sebagai batch UJI-STOK-1/);
    const c = muat("stok", ["--toko", "CV", "--hitung", hitung, "--barang", barang, "--stok-tambahan", "--tambah-barang-sama"]); // a dry run meets it too
    assert.equal(c.status, 1);
    assert.match(c.keluar, /BATCH_SUDAH_DIMUAT/);
    const tetap = await jejak();
    assert.equal(tetap.batch_saldo_awal, awal.batch_saldo_awal);
    assert.equal(tetap.lapisan_stok, awal.lapisan_stok);
    // a different file under the used batch number: the number is what is refused
    const lain = berkas("h1b.xlsx", berkasHitung([{ nama: "Hitung", baris: [["UJI-LEM", 1]] }]));
    const d = muat("stok", ["--toko", "CV", "--hitung", lain, "--barang", barang, "--nomor-batch", "UJI-STOK-1", "--muat", "--stok-tambahan", "--tambah-barang-sama"]);
    assert.equal(d.status, 1);
    assert.match(d.keluar, /Nomor batch UJI-STOK-1 \(jenis stok\) sudah dimuat/);
  });

  it("the same count file with a re-saved item file (a cost changed) is refused, also with --stok-tambahan: its hash is of the count alone", async () => {
    const awal = await jejak();
    const barang2 = berkas("b1-simpan-ulang.xlsx", berkasBarang([["UJI-PLF", "dus", 15, 300001], ["UJI-LEM", "dus", 12, 100000], ["UJI-EDG", "rol", 50, 1000000], ["UJI-NOL", "kotak", 1, 5000]]));
    for (const extra of [[], ["--muat"]]) {
      const h = muat("stok", ["--toko", "CV", "--hitung", hitung, "--barang", barang2, "--nomor-batch", "UJI-STOK-8", "--stok-tambahan", "--tambah-barang-sama", ...extra]);
      assert.deepEqual(await stokBarang("UJI-PLF"), [{ qty: "25.000", biaya: "20000" }], "the same count was loaded a second time");
      assert.equal(h.status, 1, h.semua);
      assert.match(h.keluar, /Berkas yang sama sudah dimuat sebagai batch UJI-STOK-1 \(jenis stok\)\. Berkas tidak dimuat dua kali\./);
    }
    const sesudah = await jejak();
    assert.deepEqual([sesudah.batch_saldo_awal, sesudah.lapisan_stok], [awal.batch_saldo_awal, awal.lapisan_stok]);
    // the workbook with a really new sheet and without the loaded ones is another count file: accepted
    const susulan = berkas("h1-susulan.xlsx", berkasHitung([{ nama: "Hitung susulan", baris: [["UJI-NOL", 6]] }]));
    const s = muat("stok", ["--toko", "CV", "--hitung", susulan, "--barang", barang2, "--stok-tambahan"]);
    assert.equal(s.status, 0, s.semua);
  });

  it("a re-saved count file (new hash, new batch number) is stopped: the store already has an opening stock load; nothing is written", async () => {
    const awal = await jejak();
    const baru = berkas("h1d.xlsx", berkasHitung([
      { nama: "Hitung", baris: [["UJI-PLF", 20], ["uji-plf ", "5"], ["UJI-LEM", "12"], ["UJI-EDG", 12.5], ["UJI-NOL", 0]] },
      { nama: "Hitung rak 2", baris: [["UJI-LEM", 3]] }, { nama: "Catatan baru", baris: [["x", 1]] },
    ])); // the same count, saved again with one more sheet: another hash
    for (const extra of [[], ["--muat"], ["--muat", "--nomor-batch", "UJI-STOK-9"]]) {
      const h = muat("stok", ["--toko", "CV", "--hitung", baru, "--barang", barang, ...extra]);
      assert.equal(h.status, 1, h.semua);
      assert.match(h.keluar, /sudah punya muatan stok awal: batch UJI-STOK-1 \(3 baris/);
      assert.match(h.keluar, /UJI-EDG, UJI-LEM, UJI-PLF/); // the items that already have opening layers
      assert.match(h.keluar, /--stok-tambahan/);
      assert.match(h.keluar, /Tidak ada panggilan ke database untuk memuat/);
    }
    assert.deepEqual(await jejak(), awal);
  });

  it("--stok-tambahan and, for items already loaded, --tambah-barang-sama are the owner's explicit yes: the list is shown in the report and the load goes through (dry run here)", async () => {
    const awal = await jejak();
    const lain = berkas("h1e.xlsx", berkasHitung([{ nama: "Hitung", baris: [["UJI-LEM", 1], ["UJI-PLF", 2]] }]));
    const h = muat("stok", ["--toko", "CV", "--hitung", lain, "--barang", barang, "--stok-tambahan", "--tambah-barang-sama"]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /Stok tambahan.*batch UJI-STOK-1/);
    assert.match(h.keluar, /sudah punya lapisan saldo awal: UJI-EDG, UJI-LEM, UJI-PLF/);
    assert.match(h.keluar, /Di berkas ini juga: UJI-LEM, UJI-PLF/);
    assert.match(h.keluar, /akan menerima batch/);
    assert.deepEqual(await jejak(), awal);
  });

  it("the default batch number is the next free <KODE>-STOK-<n>", async () => {
    const lain = berkas("h1c.xlsx", berkasHitung([{ nama: "Hitung", baris: [["UJI-LEM", 1]] }]));
    const h = muat("stok", ["--toko", "CV", "--hitung", lain, "--barang", barang, "--stok-tambahan", "--tambah-barang-sama"]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /Nomor batch: CV-STOK-1 /); // UJI-STOK-1 does not follow the pattern
  });
});

describe("stok: money in every spelling, Harga modal 0, and the rows that stop the run", () => {
  it("Rp 150.000, 150000 and a numeric 150000 give the same cost; a typed 0 is loaded and listed", async () => {
    const hitung = berkas("h2.xlsx", berkasHitung([{ nama: "Hitung", baris: [["UJI-GDA", 2], ["UJI-GDB", 1], ["UJI-HM0", 4]] }]));
    const barang = berkas("b2.xlsx", berkasBarang([["UJI-GDA", "lembar", 1, "Rp 150.000"], ["UJI-GDB", "lembar", 1, 150000], ["UJI-HM0", "lembar", 1, 0]]));
    const h = muat("stok", ["--toko", "CV", "--hitung", hitung, "--barang", barang, "--nomor-batch", "UJI-STOK-UANG", "--muat", "--stok-tambahan"]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /Harga modal 0 .*\(1\): UJI-HM0/);
    assert.match(h.keluar, /Rp 450\.000/); // 2 x 150,000 + 1 x 150,000 + 4 x 0
    assert.deepEqual(await stokBarang("UJI-GDA"), [{ qty: "2.000", biaya: "150000" }]);
    assert.deepEqual(await stokBarang("UJI-GDB"), [{ qty: "1.000", biaya: "150000" }]);
    assert.deepEqual(await stokBarang("UJI-HM0"), [{ qty: "4.000", biaya: "0" }]);
  });

  it("a cost that rounds to Rp 0 per base unit (Rp 7 per dus of 15) is listed under Harga modal 0, though 7 was typed", () => {
    const hitung = berkas("h2b.xlsx", berkasHitung([{ nama: "Hitung", baris: [["UJI-PLF", 3]] }]));
    const barang = berkas("b2b.xlsx", berkasBarang([["UJI-PLF", "dus", 15, 7]]));
    const h = muat("stok", ["--toko", "CV", "--hitung", hitung, "--barang", barang, "--stok-tambahan", "--tambah-barang-sama"]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /Harga modal 0 .*\(1\): UJI-PLF/);
  });

  it("a hidden or very hidden sheet named Hitung... is refused by name, not counted silently", async () => {
    const awal = await jejak();
    const barang = berkas("b2c.xlsx", berkasBarang([["UJI-PLF", "batang", 1, 20000]]));
    for (const state of ["hidden", "veryHidden"]) {
      const hitung = berkas(`h2c-${state}.xlsx`, buatXlsx([
        { nama: "Hitung", baris: [HEADER_HITUNG, ["UJI-PLF", null, 1]] },
        { nama: "Hitung lama", baris: [HEADER_HITUNG, ["UJI-PLF", null, 4]] },
      ], { sembunyi: { "Hitung lama": state } }));
      const h = muat("stok", ["--toko", "CV", "--hitung", hitung, "--barang", barang, "--muat", "--stok-tambahan"]);
      assert.equal(h.status, 1, h.semua);
      assert.match(h.galat, /lembar "Hitung lama" tersembunyi/);
    }
    assert.deepEqual(await jejak(), awal);
  });

  it("every kind of row error is reported with its sheet and Excel row, together, and nothing is written", async () => {
    const awal = await jejak();
    // Hitung (rows from 2): 2 unknown code, 3 other store's item, 4 qty blank, 5 qty text, 6 four decimals, 7 negative,
    // 8 fraction on a whole-only item (UJI-LEM 2.5), 9 two decimals on a meter item, 10 code blank with qty, 11 fine (UJI-PLF 1),
    // 12-13 UJI-TNP counted, no Harga modal; 14 UJI-GDA counted (two Harga modal rows); 15 UJI-GDB counted (unit not the item's)
    const hitung = berkas("h3.xlsx", berkasHitung([{ nama: "Hitung", baris: [
      ["UJI-ADA-TIDAK", 1], ["UJI-T2", 1], ["UJI-LEM", null], ["UJI-LEM", "banyak"], ["UJI-LEM", 1.2345], ["UJI-LEM", -3],
      ["UJI-LEM", 2.5], ["UJI-EDG", 12.25], [null, 5], ["UJI-PLF", 1], ["UJI-TNP", 2], ["UJI-TNP", 1], ["UJI-GDA", 1], ["UJI-GDB", 1]] }]));
    const barang = berkas("b3.xlsx", berkasBarang([
      ["UJI-PLF", "batang", 1, 20000], ["UJI-GDA", "lembar", 1, 100], ["UJI-GDA", "lembar", 1, 200], ["UJI-GDB", "palet", 1, "1500,5"],
      ["UJI-EDG", "meter", 1, 1000]]));
    const h = muat("stok", ["--toko", "CV", "--hitung", hitung, "--barang", barang, "--nomor-batch", "UJI-STOK-GALAT", "--muat"]);
    assert.equal(h.status, 1);
    const t = h.keluar;
    assert.match(t, /Hitung!2: Kode barang "UJI-ADA-TIDAK" tidak ada di database/);
    assert.match(t, /Hitung!3: Kode barang "UJI-T2" milik toko TOKO2, bukan CV/);
    assert.match(t, /Hitung!4: Qty kosong untuk "UJI-LEM"/);
    assert.match(t, /Hitung!5: Qty "banyak" untuk "UJI-LEM": bukan angka/);
    assert.match(t, /Hitung!6: Qty "1.2345" untuk "UJI-LEM": lebih dari 3 desimal/);
    assert.match(t, /Hitung!7: Qty "-3" untuk "UJI-LEM": tidak boleh negatif/);
    assert.match(t, /Hitung!8: "UJI-LEM": jumlah 2,5 harus bilangan bulat/);
    assert.match(t, /Hitung!9: "UJI-EDG": jumlah 12,25 hanya boleh satu desimal/);
    assert.match(t, /Hitung!10: Kode barang kosong, padahal Qty terisi/);
    assert.doesNotMatch(t, /Hitung!11:/);
    assert.match(t, /"UJI-TNP" dihitung 3 tetapi tidak punya Harga modal/);
    assert.match(t, /Satuan & Harga!3: "UJI-GDA" punya Harga modal di 2 baris/);
    assert.match(t, /Satuan & Harga!4: "UJI-GDA" punya Harga modal di 2 baris/);
    assert.match(t, /Satuan & Harga!5: Harga modal "1500,5" untuk "UJI-GDB": harus rupiah bulat/);
    assert.match(t, /Tidak ada panggilan ke database untuk memuat/);
    assert.deepEqual(await jejak(), awal);
  });

  it("--lanjut-tanpa leaves the listed count rows out (they are not loaded); an item without Harga modal still stops the run", async () => {
    const awal = await jejak();
    const hitung = berkas("h4.xlsx", berkasHitung([{ nama: "Hitung", baris: [["UJI-ADA-TIDAK", 1], ["UJI-PLF", 3], ["UJI-LEM", 2.5], ["UJI-TNP", 1]] }]));
    const barang = berkas("b4.xlsx", berkasBarang([["UJI-PLF", "batang", 1, 20000], ["UJI-LEM", "kaleng", 1, 9000]]));
    const tanpa = daftar("tanpa4.txt", ["# rows to leave out", "2", "Hitung!4"]); // 2 = unknown code, 4 = UJI-LEM 2.5
    const h = muat("stok", ["--toko", "CV", "--hitung", hitung, "--barang", barang, "--lanjut-tanpa", tanpa]);
    assert.equal(h.status, 1);
    assert.doesNotMatch(h.keluar, /UJI-ADA-TIDAK/);
    assert.doesNotMatch(h.keluar, /Hitung!4:/);
    assert.match(h.keluar, /"UJI-TNP" dihitung 1 tetapi tidak punya Harga modal/);
    assert.match(h.keluar, /Dilewati|dilewati \(--lanjut-tanpa\): 2/);
    // leaving the last blocking row out too: the rest loads (dry run: accepted, nothing written)
    const tanpa2 = daftar("tanpa4b.txt", ["2", "4", "5"]);
    const ok = muat("stok", ["--toko", "CV", "--hitung", hitung, "--barang", barang, "--lanjut-tanpa", tanpa2, "--stok-tambahan", "--tambah-barang-sama"]);
    assert.equal(ok.status, 0, ok.semua);
    assert.match(ok.keluar, /Barang yang akan dimuat: 1 /);
    assert.match(ok.keluar, /Rp 60\.000/); // 3 x 20,000
    assert.deepEqual(await jejak(), awal);
  });

  it("a wrong file is refused by its headers, and a malformed --lanjut-tanpa file is refused", async () => {
    const salah = berkas("salah.xlsx", berkasPiutang([]));
    const barang = berkas("b5.xlsx", berkasBarang([["UJI-PLF", "batang", 1, 1]]));
    const h = muat("stok", ["--toko", "CV", "--hitung", salah, "--barang", barang]);
    assert.equal(h.status, 1);
    assert.match(h.galat, /tidak ada lembar yang namanya diawali "Hitung"/);
    const hitung = berkas("h5.xlsx", berkasHitung([{ nama: "Hitung", baris: [["UJI-PLF", 1]] }]));
    const tukar = muat("stok", ["--toko", "CV", "--hitung", hitung, "--barang", salah]);
    assert.equal(tukar.status, 1);
    assert.match(tukar.galat, /tidak ada lembar "Satuan & Harga"/);
    const buruk = daftar("buruk.txt", ["12 abc"]);
    assert.match(muat("stok", ["--toko", "CV", "--hitung", hitung, "--barang", barang, "--lanjut-tanpa", buruk]).galat, /expected a row number/);
  });

  it("the other store's items cannot be loaded into this store, and each store loads its own", async () => {
    const hitung = berkas("h6.xlsx", berkasHitung([{ nama: "Hitung", baris: [["UJI-T2", 7]] }]));
    const barang = berkas("b6.xlsx", berkasBarang([["UJI-T2", "kaleng", 1, 25000]]));
    const cv = muat("stok", ["--toko", "CV", "--hitung", hitung, "--barang", barang]);
    assert.equal(cv.status, 1);
    assert.match(cv.keluar, /Hitung!2: Kode barang "UJI-T2" milik toko TOKO2, bukan CV/);
    const t2 = muat("stok", ["--toko", "TOKO2", "--hitung", hitung, "--barang", barang, "--muat"]);
    assert.equal(t2.status, 0, t2.semua);
    assert.deepEqual(await stokBarang("UJI-T2"), [{ qty: "7.000", biaya: "25000" }]);
  });
});

describe("[rev 3.56] visible sheets of the count workbook that are not read", () => {
  const HITUNG = { nama: "Hitung", baris: [HEADER_HITUNG, ["UJI-TNP", null, 10]] };
  let barang;
  const jalan = (lembar, opsi) => muat("stok", ["--toko", "CV", "--hitung", berkas("h-lembar.xlsx", buatXlsx(lembar, opsi)), "--barang", barang, "--stok-tambahan"]);
  before(() => {
    barang = berkas("b-lembar.xlsx", berkasBarang([["UJI-TNP", "kotak", 1, 1000], ["UJI-LEM", "dus", 12, 100000]]));
  });

  it("one with the headings Kode barang and Qty stops the load: 7 counted there would be missing", () => {
    for (const judul of [["Kode barang", "Nama barang", "Qty (satuan dasar)"], ["KODE", "qty"]]) {
      const h = jalan([HITUNG, { nama: "Lembar Hitung 2", baris: [["Rak belakang"], [], judul, ["UJI-LEM", 7, 7]] }]);
      assert.equal(h.status, 1, `the sheet was left out and nothing said so\n${h.keluar}`);
      assert.ok(h.keluar.includes("\n  Lembar Hitung 2: lembar ini punya judul \"Kode barang\" dan \"Qty\" tetapi tidak dibaca, karena namanya tidak diawali \"Hitung\". Bila isinya hitungan, ganti nama lembarnya supaya diawali \"Hitung\"; bila bukan, hapus lembar itu\n"), h.keluar);
      assert.match(h.keluar, /\nTidak ada panggilan ke database untuk memuat\./);
    }
  });

  it("the sheets of the owner's own templates are named and never stop it; without another sheet the line says 0", () => {
    const templat = [{ nama: "Petunjuk", baris: [["Kode barang", "Qty", "contoh"]] }, { nama: "Barang", baris: [["Kode barang", "Nama barang"], ["UJI-TNP", "x"]] },
      { nama: "Satuan & Harga", baris: [["Kode barang", "Satuan jual", "Isi (berapa satuan dasar)"]] }, { nama: "Supplier", baris: [["Kode supplier"]] }, { nama: "Utang lama", baris: [["Kode supplier"]] },
      { nama: "Daftar", baris: [] }, { nama: "Pelanggan", baris: [["Kode pelanggan"]] }, { nama: "Piutang awal", baris: [["Kode pelanggan"]] }];
    const h = jalan([HITUNG, ...templat, { nama: "Rahasia", baris: [["x"]] }], { sembunyi: { Rahasia: "hidden" } });
    assert.equal(h.status, 0, h.semua);
    assert.ok(h.keluar.includes(`\nLembar terlihat yang TIDAK dibaca: ${templat.map((l) => `"${l.nama}"`).join(", ")}\n${saldo.AWALAN_LEMBAR_TIDAK_DIBACA}8\n`), h.keluar);
    const satu = jalan([HITUNG]);
    assert.ok(satu.keluar.includes(`\n${saldo.AWALAN_LEMBAR_TIDAK_DIBACA}0\n`), satu.keluar);
    assert.doesNotMatch(satu.keluar, /Lembar terlihat yang TIDAK dibaca:/);
  });
});

describe("piutang_awal: the owner's sheet", () => {
  // CV store: mulai_jual 2027-01-01; first selling day 2027-01-03 (the default due date).
  let berkasOk;
  before(() => {
    berkasOk = berkas("p1.xlsx", berkasPiutang([
      ["PLG-A", "CV", "Nota 0457", "2026-12-01", "2026-12-31", 2500000, "Ya", "bon pertama"],
      ["plg-a ", "CV", null, "2026-12-05", null, "Rp 750.000", "Belum", null],
      ["PLG-B", "CV", "Buku hal 3", "2026-11-30", null, "12.000.000", null, "catatan"],
      ["PLG-C", "Toko kedua", "T2-1", "2027-01-20", null, 100000, "Ya", null], // another store's row: ignored in the CV run
      ["PLG-C", "Toko kedua", "T2-LAMA", "2026-12-02", null, 300000, "Ya", null], // a 2026 debt of Toko kedua: loaded nowhere, listed
      [null, null, null, null, null, null, null, null],
    ]));
  });

  it("dry run: totals, numbers AWAL-<kode>-<n>, the unchecked rows listed per customer, Toko kedua's 2026 row listed; nothing written", async () => {
    const awal = await jejak();
    const h = muat("piutang_awal", ["--toko", "CV", "--pelanggan", berkasOk, "--nomor-batch", "UJI-PIU-1"]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /Baris yang akan dimuat: 3 .*Total \(Rp\): Rp 15\.250\.000/); // 2,500,000 + 750,000 + 12,000,000
    assert.match(h.keluar, /Total Sisa CV \(Rp\)/);
    assert.match(h.keluar, /Baris toko lain diabaikan: 1/);
    assert.match(h.keluar, /TIDAK DIMUAT di toko mana pun .*\n\s+Piutang awal!6: PLG-C tanggal 2026-12-02 Rp 300000/);
    assert.match(h.keluar, /Belum dicek dengan pelanggan \(dimuat; berikan ke pemilik\):\n\s+PLG-A: AWAL-PLG-A-1 \(Piutang awal!3\) Rp 750\.000\n\s+PLG-B: Buku hal 3 \(Piutang awal!4\) Rp 12\.000\.000/);
    assert.match(h.keluar, /akan menerima batch UJI-PIU-1: 3 baris, total nilai Rp 15\.250\.000/);
    assert.deepEqual(await jejak(), awal);
  });

  it("--muat loads the rows: due date defaults to the first selling day, 'Belum dicek' prefixes the note, dates keep their day", async () => {
    const h = muat("piutang_awal", ["--toko", "CV", "--pelanggan", berkasOk, "--nomor-batch", "UJI-PIU-1", "--muat"]);
    assert.equal(h.status, 0, h.semua);
    const r = await k.query(
      `SELECT p.nomor_asal, pl.kode, p.tanggal_asal::text AS tanggal_asal, p.jatuh_tempo::text AS jatuh, p.jumlah::text AS jumlah, p.catatan
         FROM piutang_awal p JOIN pelanggan pl ON pl.id = p.pelanggan_id JOIN batch_saldo_awal b ON b.id = p.batch_saldo_awal_id
        WHERE b.nomor_batch = 'UJI-PIU-1' ORDER BY p.nomor_asal`);
    assert.deepEqual(r.rows, [
      { nomor_asal: "AWAL-PLG-A-1", kode: "PLG-A", tanggal_asal: "2026-12-05", jatuh: "2027-01-03", jumlah: "750000", catatan: "Belum dicek dengan pelanggan saat dimuat" },
      { nomor_asal: "Buku hal 3", kode: "PLG-B", tanggal_asal: "2026-11-30", jatuh: "2027-01-03", jumlah: "12000000", catatan: "Belum dicek dengan pelanggan saat dimuat; catatan" },
      { nomor_asal: "Nota 0457", kode: "PLG-A", tanggal_asal: "2026-12-01", jatuh: "2026-12-31", jumlah: "2500000", catatan: "bon pertama" },
    ]);
    const b = (await k.query("SELECT jumlah_baris, total_nilai::text FROM batch_saldo_awal WHERE nomor_batch = 'UJI-PIU-1'")).rows[0];
    assert.deepEqual(b, { jumlah_baris: 3, total_nilai: "15250000" });
    // nothing of Toko kedua was loaded into either store
    const lain = await k.query("SELECT count(*)::int AS n FROM piutang_awal WHERE nomor_asal IN ('T2-1', 'T2-LAMA')");
    assert.equal(lain.rows[0].n, 0);
  });

  it("the same file again is stopped and reported clearly (the tool sees the loaded rows before the database does); nothing is written", async () => {
    const awal = await jejak();
    const h = muat("piutang_awal", ["--toko", "CV", "--pelanggan", berkasOk, "--muat"]);
    assert.equal(h.status, 1);
    assert.match(h.keluar, /Piutang awal!2: Nomor nota "Nota 0457" sudah dimuat di toko ini/);
    assert.match(h.keluar, /Piutang awal!4: Nomor nota "Buku hal 3" sudah dimuat di toko ini/);
    assert.match(h.keluar, /Piutang awal!3: Pelanggan "PLG-A" sudah punya Piutang awal di toko ini/);
    assert.match(h.keluar, /Tidak ada panggilan ke database untuk memuat/);
    assert.deepEqual(await jejak(), awal);
  });

  it("every row error is reported with its Excel row, together, and nothing is written", async () => {
    const awal = await jejak();
    const panjang = "N".repeat(41);
    const baris = [
      /* 2 */ [null, "CV", "a1", "2026-12-01", null, 100, "Ya", null], // kode kosong
      /* 3 */ ["PLG-TIDAK-ADA", "CV", "a2", "2026-12-01", null, 100, "Ya", null],
      /* 4 */ ["UMUM", "CV", "a3", "2026-12-01", null, 100, "Ya", null],
      /* 5 */ ["PLG-D", "CV", panjang, "2026-12-01", null, 100, "Ya", null],
      /* 6 */ ["PLG-D", "CV", "AWAL-PLG-D-9", "2026-12-01", null, 100, "Ya", null],
      /* 7 */ ["PLG-D", "CV", "kembar", "2026-12-01", null, 100, "Ya", null],
      /* 8 */ ["PLG-D", "CV", " KEMBAR ", "2026-12-01", null, 100, "Ya", null],
      /* 9 */ ["PLG-D", "CV", "b1", null, null, 100, "Ya", null], // tanggal kosong
      /* 10 */ ["PLG-D", "CV", "b2", "3 Januari 2026", null, 100, "Ya", null], // date typed as text
      /* 11 */ ["PLG-D", "CV", "b3", "2027-01-01", null, 100, "Ya", null], // on the store's first day
      /* 12 */ ["PLG-D", "CV", "b4", "2026-12-20", null, 100, "Ya", null], // after the batch date (--tanggal 2026-12-10)
      /* 13 */ ["PLG-D", "CV", "b5", "2026-12-01", "2026-11-01", 100, "Ya", null], // due before the sale
      /* 14 */ ["PLG-D", "CV", "b6", "2026-12-01", "bukan tanggal", 100, "Ya", null],
      /* 15 */ ["PLG-D", "CV", "c1", "2026-12-01", null, null, "Ya", null], // sisa kosong
      /* 16 */ ["PLG-D", "CV", "c2", "2026-12-01", null, "seratus", "Ya", null],
      /* 17 */ ["PLG-D", "CV", "c3", "2026-12-01", null, "1500,5", "Ya", null], // a fractional rupiah
      /* 18 */ ["PLG-D", "CV", "c4", "2026-12-01", null, 0, "Ya", null],
      /* 19 */ ["PLG-D", "CV", "c5", "2026-12-01", null, 100.25, "Ya", null],
      /* 20 */ ["PLG-D", "CV", "c6", "2026-12-01", null, 100, "mungkin", null],
      /* 21 */ ["CONTOH-P0001", "CV", "c7", "2026-12-01", null, 100, "Ya", null],
      /* 22 */ ["PLG-D", "CV", "c8", "2026-12-01", null, 100, "Ya", "CONTOH - hapus"],
      /* 23 */ ["PLG-D", null, "c9", "2026-12-01", null, 100, "Ya", null], // toko kosong
      /* 24 */ ["PLG-D", "Toko ketiga", "d1", "2026-12-01", null, 100, "Ya", null],
      /* 25 */ ["PLG-D", "CV", "d2", "2026-12-01", null, 100, "Ya", "x".repeat(210)], // too long with the 'Belum' prefix? Ya: no prefix: 210 chars fine
    ];
    const f = berkas("p2.xlsx", berkasPiutang(baris));
    const h = muat("piutang_awal", ["--toko", "CV", "--pelanggan", f, "--tanggal", "2026-12-10"]);
    assert.equal(h.status, 1);
    const t = h.keluar;
    const harapan = [
      [2, /Kode pelanggan kosong/], [3, /"PLG-TIDAK-ADA" tidak ada di database/], [4, /pelanggan Umum/], [5, /lebih dari 40 karakter/],
      [6, /diawali AWAL-/], [7, /"kembar" dipakai dua kali/], [8, /"KEMBAR" dipakai dua kali/], [9, /Tanggal jual kosong/],
      [10, /Tanggal jual "3 Januari 2026": bukan tanggal/], [11, /harus sebelum hari mulai jual toko ini \(2027-01-01\)/],
      [12, /Tanggal jual 2026-12-20 lebih akhir dari tanggal muatan 2026-12-10/], [13, /Jatuh tempo lebih awal dari Tanggal jual/],
      [14, /Jatuh tempo "bukan tanggal"/], [15, /Sisa yang masih harus dibayar kosong/], [16, /Sisa "seratus": bukan angka/],
      [17, /Sisa "1500,5": harus rupiah bulat/], [18, /Sisa harus lebih dari 0/], [19, /Sisa "100.25": harus rupiah bulat/],
      [20, /Sudah dicek harus Ya atau Belum/], [21, /Baris contoh/], [22, /Baris contoh/], [23, /Toko kosong/], [24, /Toko "Toko ketiga" harus CV atau Toko kedua/],
    ];
    for (const [n, re] of harapan) assert.match(t, new RegExp(`Piutang awal!${n}: [^\\n]*${re.source}`), `row ${n}\n${t}`);
    assert.doesNotMatch(t, /Piutang awal!25:/);
    assert.match(t, /Tidak ada panggilan ke database untuk memuat/);
    assert.deepEqual(await jejak(), awal);
  });

  it("a number already loaded in the store is refused (compared trimmed, without case)", async () => {
    const f = berkas("p3.xlsx", berkasPiutang([["PLG-E", "CV", " nota 0457 ", "2026-12-01", null, 100, "Ya", null]]));
    const h = muat("piutang_awal", ["--toko", "CV", "--pelanggan", f]);
    assert.equal(h.status, 1);
    assert.match(h.keluar, /Piutang awal!2: Nomor nota "nota 0457" sudah dimuat di toko ini/);
  });

  it("a later batch: a customer who already has Piutang awal stops the run until confirmed with --muat-juga; numbers continue", async () => {
    // PLG-A has AWAL-PLG-A-1 loaded (2026-12-05) and 'Nota 0457' (2026-12-01).
    const f = berkas("p4.xlsx", berkasPiutang([
      ["PLG-A", "CV", null, "2026-12-05", null, 123000, "Ya", null], // same date as a loaded row: likely the same debt
      ["PLG-A", "CV", null, "2026-11-20", null, 456000, "Ya", null],
      ["PLG-E", "CV", null, "2026-11-21", null, 789000, "Ya", null], // a customer with nothing loaded: no stop
    ]));
    const awal = await jejak();
    const h = muat("piutang_awal", ["--toko", "CV", "--pelanggan", f, "--nomor-batch", "UJI-PIU-2"]);
    assert.equal(h.status, 1);
    assert.match(h.keluar, /Piutang awal!2: Pelanggan "PLG-A" sudah punya Piutang awal di toko ini \(2 baris: .*AWAL-PLG-A-1 2026-12-05 Rp 750\.000.*\); tanggal jual sama dengan yang sudah dimuat: kemungkinan utang yang sama/s);
    assert.match(h.keluar, /Piutang awal!3: Pelanggan "PLG-A" sudah punya/);
    assert.doesNotMatch(h.keluar, /Piutang awal!4:/);
    // row 3 confirmed as a separate debt; row 2 (the likely duplicate) is left out
    const juga = daftar("juga2.txt", ["3"]);
    const tanpa = daftar("tanpa2.txt", ["Piutang awal!2"]);
    const ok = muat("piutang_awal", ["--toko", "CV", "--pelanggan", f, "--nomor-batch", "UJI-PIU-2", "--muat-juga", juga, "--lanjut-tanpa", tanpa, "--muat"]);
    assert.equal(ok.status, 0, ok.semua);
    const r = await k.query(
      `SELECT p.nomor_asal, p.jumlah::text AS jumlah FROM piutang_awal p JOIN batch_saldo_awal b ON b.id = p.batch_saldo_awal_id WHERE b.nomor_batch = 'UJI-PIU-2' ORDER BY p.nomor_asal`);
    // PLG-A's numbers continue after AWAL-PLG-A-1 (loaded); PLG-E starts at 1
    assert.deepEqual(r.rows, [{ nomor_asal: "AWAL-PLG-A-2", jumlah: "456000" }, { nomor_asal: "AWAL-PLG-E-1", jumlah: "789000" }]);
    const sesudah = await jejak();
    assert.equal(sesudah.piutang_awal, awal.piutang_awal + 2);
  });

  it("an empty list loads nothing: 'Piutang awal: tidak ada', no batch, exit 0 even with --muat", async () => {
    const awal = await jejak();
    const f = berkas("p5.xlsx", berkasPiutang([[null, null, null, null, null, null, null, null], ["CONTOH-P0001", "Toko kedua", "x", "2027-01-20", null, 5, "Ya", "CONTOH - hapus"]]));
    const h = muat("piutang_awal", ["--toko", "CV", "--pelanggan", f, "--muat"]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /Piutang awal: tidak ada/);
    assert.match(h.keluar, /Tidak ada panggilan ke database: tidak ada baris untuk dimuat/);
    assert.deepEqual(await jejak(), awal);
  });

  it("[rev 3.56] a --lanjut-tanpa or --muat-juga entry that matches no row of the file stops the run, dry and real", async () => {
    // rows 2 and 3 are debts; the list names a sheet "Piutang" that is not there, and row 9 lies below the last row
    const f = berkas("p8.xlsx", berkasPiutang([["PLG-D", "CV", "D-1", "2026-11-03", null, 1000000, "Ya", null], ["PLG-F", "CV", "D-2", "2026-11-03", null, 25000000, "Ya", null]]));
    const awal = await jejak();
    for (const extra of [["--muat"], []]) {
      const h = muat("piutang_awal", ["--toko", "CV", "--pelanggan", f, "--lanjut-tanpa", daftar("tanpa8.txt", ["Piutang!3", "Piutang awal!2"]), "--muat-juga", daftar("juga8.txt", ["9"]), ...extra]);
      assert.deepEqual(await jejak(), awal, `exit ${h.status}: the debt on row 3 was loaded though the list names it`);
      assert.equal(h.status, 1, h.semua);
      assert.ok(h.keluar.includes("\n  --lanjut-tanpa: tidak ada baris yang cocok untuk: Piutang!3\n"), h.keluar);
      assert.ok(h.keluar.includes("\n  --muat-juga: tidak ada baris yang cocok untuk: 9\n"), h.keluar);
      assert.ok(h.keluar.split("\n").includes(saldo.TANDA_DAFTAR_TIDAK_COCOK));
      assert.match(h.keluar, /Tidak ada panggilan ke database untuk memuat/);
    }
    // the count sheet has the same rule: a blank row is no row
    const hitung = berkas("h8.xlsx", berkasHitung([{ nama: "Hitung", baris: [["UJI-PLF", 1], [null, null], ["UJI-LEM", 2]] }]));
    const h = muat("stok", ["--toko", "CV", "--hitung", hitung, "--barang", berkas("b8.xlsx", berkasBarang([["UJI-PLF", "batang", 1, 1], ["UJI-LEM", "kaleng", 1, 1]])),
      "--stok-tambahan", "--lanjut-tanpa", daftar("tanpa8b.txt", ["Hitung!3", "hitung!4"])]);
    assert.equal(h.status, 1, h.semua);
    assert.ok(h.keluar.includes("\n  --lanjut-tanpa: tidak ada baris yang cocok untuk: Hitung!3\n"), h.keluar);
  });

  it("[rev 3.56] the rows really left out are counted in one fixed line; rows loaded in no store too", () => {
    const f = berkas("p9.xlsx", berkasPiutang([["PLG-D", "CV", "E-1", "2026-11-03", null, 1000, "Ya", null], ["PLG-F", "CV", "E-2", "2026-11-03", null, 2000, "Ya", null],
      ["PLG-F", "Toko kedua", "E-3", "2026-11-03", null, 700000, "Ya", null]]));
    // row 3 named twice is one row left out; row 3 is not in the total: Rp 1.000
    const h = muat("piutang_awal", ["--toko", "CV", "--pelanggan", f, "--lanjut-tanpa", daftar("tanpa9.txt", ["Piutang awal!3", "3"])]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /Baris yang akan dimuat: 1 .*Total \(Rp\): Rp 1\.000\n/);
    const baris = h.keluar.split("\n");
    assert.ok(baris.includes(`${saldo.AWALAN_BARIS_DILEWATI}1`), h.keluar);
    assert.ok(baris.includes(saldo.TANDA_TIDAK_DIMUAT) && baris.includes(`${saldo.AWALAN_BARIS_TIDAK_DIMUAT}1`), h.keluar);
    const tanpa = muat("piutang_awal", ["--toko", "CV", "--pelanggan", berkas("p9b.xlsx", berkasPiutang([["PLG-D", "CV", "E-1", "2026-11-03", null, 1000, "Ya", null]]))]);
    assert.ok(!tanpa.keluar.includes(saldo.AWALAN_BARIS_DILEWATI) && !tanpa.keluar.includes(saldo.AWALAN_BARIS_TIDAK_DIMUAT), tanpa.keluar);
  });

  it("store 2: its January rows pass, 2026 rows of Toko kedua are listed and its run goes on, the CV's rows are not read", async () => {
    // A dry run: the database clock is still in 2026, so it will not accept a January 2027 date yet (BARIS_TIDAK_VALID
    // kolom tanggal, shown by the tool); what is checked here is what the tool reads and reports.
    const f = berkas("p6.xlsx", berkasPiutang([
      ["PLG-C", "Toko kedua", "T2-1", "2027-01-20", "2027-02-20", 100000, "Ya", null],
      ["PLG-C", "Toko kedua", "T2-LAMA", "2026-12-02", null, 300000, "Ya", null],
      ["PLG-C", "CV", "CV-X", "2026-12-02", null, 5, "Ya", null],
    ]));
    const awal = await jejak();
    const h = muat("piutang_awal", ["--toko", "TOKO2", "--pelanggan", f, "--tanggal", "2027-01-31"]);
    assert.match(h.keluar, /Baris yang akan dimuat: 1 .*Rp 100\.000/);
    assert.match(h.keluar, /Total Sisa Toko kedua \(Rp\)/);
    assert.match(h.keluar, /Baris toko lain diabaikan: 1/);
    assert.match(h.keluar, /TIDAK DIMUAT di toko mana pun[^\n]*\n\s+Piutang awal!3: PLG-C tanggal 2026-12-02/);
    assert.doesNotMatch(h.keluar, /MASALAH/);
    assert.deepEqual(await jejak(), awal);
    const lain = await k.query("SELECT count(*)::int AS n FROM piutang_awal WHERE nomor_asal IN ('T2-1', 'T2-LAMA', 'CV-X')");
    assert.equal(lain.rows[0].n, 0);
  });

  it("the practice copy (--lingkungan latihan only) moves a date on or after mulai_jual to the day before and lists it", async () => {
    const f = berkas("p7.xlsx", berkasPiutang([["PLG-F", "CV", "lat-1", "2027-01-05", null, 1000, "Ya", null]]));
    const biasa = muat("piutang_awal", ["--toko", "CV", "--pelanggan", f]);
    assert.equal(biasa.status, 1);
    assert.match(biasa.keluar, /harus sebelum hari mulai jual toko ini/);
    const lat = jalankanAlat("tools/muat-saldo-awal.mjs", ["piutang_awal", "--toko", "CV", "--pelanggan", f, "--tanggal", "2027-01-05", "--url", db.url, "--peran", PEMILIK_UJI, "--lingkungan", "latihan"]);
    assert.match(lat.keluar, /Tanggal dipindah \(salinan latihan saja\):\n\s+Piutang awal!2: 2027-01-05 -> 2026-12-31/);
  });
});

describe("modal_awal: the float", () => {
  it("dry run, then the real load opens the store's first session; a second float is refused", async () => {
    const awal = await jejak();
    const d = muat("modal_awal", ["--toko", "TOKO2", "--jumlah", "Rp 500.000"]);
    assert.equal(d.status, 0, d.semua);
    assert.match(d.keluar, /Modal awal \(uang kas pembuka\): Rp 500\.000/);
    assert.match(d.keluar, /akan menerima batch TOKO2-MODAL-1: 1 baris, total nilai Rp 500\.000/);
    assert.deepEqual(await jejak(), awal);
    const h = muat("modal_awal", ["--toko", "TOKO2", "--jumlah", "500000", "--muat"]);
    assert.equal(h.status, 0, h.semua);
    const s = await k.query("SELECT modal_awal::text AS m FROM sesi_kas s JOIN toko t ON t.id = s.toko_id WHERE t.kode = 'TOKO2'");
    assert.deepEqual(s.rows, [{ m: "500000" }]);
    const dobel = muat("modal_awal", ["--toko", "TOKO2", "--jumlah", "500000", "--nomor-batch", "TOKO2-MODAL-1", "--muat"]);
    assert.equal(dobel.status, 1);
    assert.match(dobel.keluar, /DITOLAK database: BATCH_SUDAH_DIMUAT/);
    assert.match(dobel.keluar, /Nomor batch TOKO2-MODAL-1 \(jenis modal_awal\) sudah dimuat/);
    const again = muat("modal_awal", ["--toko", "TOKO2", "--jumlah", "500000", "--muat"]);
    assert.equal(again.status, 1);
    assert.match(again.keluar, /SESI_SUDAH_PERNAH_ADA/);
    assert.match(again.keluar, /modal awal hanya bisa dimuat sebelum sesi pertama/);
  });

  it("a fractional or oversize float is refused by the tool before any call", async () => {
    assert.match(muat("modal_awal", ["--toko", "CV", "--jumlah", "500000,5"]).galat, /pecahan/);
    assert.match(muat("modal_awal", ["--toko", "CV", "--jumlah", "100.000.001"]).galat, /paling banyak Rp 100\.000\.000/);
    assert.match(muat("modal_awal", ["--toko", "CV", "--jumlah", ""]).galat, /needs --jumlah/); // typed but empty is a slip, not "use the default"
  });

  it("without --jumlah the amount is the store's own toko.modal_awal_default; the report says which source it came from", async () => {
    // set as the owner sets it in the app; the other store keeps its own 300000
    await k.query(`SET ROLE ${PEMILIK_UJI}`);
    try {
      await aksiPada(k, TOKO_ID.CV, "simpan_toko", { versi: 1, modal_awal_default: 425000 });
    } finally {
      await k.query("RESET ROLE");
    }
    const awal = await jejak();
    const a = muat("modal_awal", ["--toko", "CV"]);
    assert.equal(a.status, 0, a.semua);
    assert.match(a.keluar, /Modal awal \(uang kas pembuka\): Rp 425\.000\nSumber jumlah: Modal awal laci di Pengaturan toko \(tanpa --jumlah\)/);
    assert.match(a.keluar, /akan menerima batch CV-MODAL-1: 1 baris, total nilai Rp 425\.000/);
    const b = muat("modal_awal", ["--toko", "CV", "--jumlah", "500000"]);
    assert.equal(b.status, 0, b.semua);
    assert.match(b.keluar, /Modal awal \(uang kas pembuka\): Rp 500\.000\nSumber jumlah: --jumlah\n/);
    assert.deepEqual(await jejak(), awal);
    const c = muat("modal_awal", ["--toko", "CV", "--muat"]);
    assert.equal(c.status, 0, c.semua);
    const s = await k.query("SELECT s.modal_awal::text AS m FROM sesi_kas s JOIN toko t ON t.id = s.toko_id WHERE t.kode = 'CV'");
    assert.deepEqual(s.rows, [{ m: "425000" }]);
  });
});

describe("refusals of the database are shown in Indonesian with the Excel rows", () => {
  it("a batch date after the database's today is refused as BARIS_TIDAK_VALID (kolom tanggal)", () => {
    const hitung = berkas("h7.xlsx", berkasHitung([{ nama: "Hitung", baris: [["UJI-PLF", 1]] }]));
    const barang = berkas("b7.xlsx", berkasBarang([["UJI-PLF", "batang", 1, 1]]));
    const h = muat("stok", ["--toko", "CV", "--hitung", hitung, "--barang", barang, "--tanggal", "2099-01-01", "--stok-tambahan", "--tambah-barang-sama"]);
    assert.equal(h.status, 1);
    assert.match(h.keluar, /DITOLAK database: BARIS_TIDAK_VALID/);
    assert.match(h.keluar, /Tanggal muatan 2099-01-01 lebih akhir dari hari ini di database/);
  });

  it("[rev 3.56] a debt of a customer who is switched off: the refusal names the sheet row and the code, nothing is loaded", async () => {
    const awal = await jejak();
    const p = (await aksiPada(k, TOKO_ID.CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: "PLG-LIBUR", nama: "Pelanggan Uji Libur", jenis: "langganan", orang_badan: "orang_pribadi" } })).data.pelanggan;
    await aksiPada(k, TOKO_ID.CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: p.id, aktif: false } });
    const f = berkas("p-libur.xlsx", berkasPiutang([["PLG-F", "CV", "L-1", "2026-11-01", null, 5000, "Ya", null], ["PLG-LIBUR", "CV", "L-2", "2026-11-02", null, 7000, "Ya", null]]));
    const h = muat("piutang_awal", ["--toko", "CV", "--pelanggan", f, "--muat"]);
    assert.equal(h.status, 1, h.semua);
    assert.ok(h.keluar.includes("\nDITOLAK database: PELANGGAN_NONAKTIF - Pelanggan tidak aktif\n  Piutang awal!3: kode \"PLG-LIBUR\"\n"), h.keluar);
    assert.equal((await jejak()).piutang_awal, awal.piutang_awal);
  });

  it("uraikanTolakan turns payload row numbers into sheet rows", () => {
    const peta = new Map([[1, [{ lembar: "Hitung", baris: 7 }, { lembar: "Hitung rak 2", baris: 3 }]], [2, [{ lembar: "Hitung", baris: 9 }]]]);
    const t = saldo.uraikanTolakan({ ok: false, kode: "BARIS_TIDAK_VALID", pesan: "Ada baris yang tidak valid", rincian: { baris: [{ no: 1, kolom: "qty" }, { no: 2, kolom: "kode_barang" }] } }, peta).join("\n");
    assert.match(t, /Hitung!7, Hitung rak 2!3: kolom qty tidak valid/);
    assert.match(t, /Hitung!9: kolom kode_barang tidak valid/);
    const b = saldo.uraikanTolakan({ ok: false, kode: "BARANG_TOKO_LAIN", pesan: "x", rincian: { baris: [2], kode: ["UJI-T2"] } }, peta).join("\n");
    assert.match(b, /Hitung!9: kode "UJI-T2"/);
    const c = saldo.uraikanTolakan({ ok: false, kode: "TOTAL_KONTROL_BEDA", pesan: "x", rincian: { jumlah_baris: 3, jumlah_baris_dihitung: 2, total_nilai: 10, total_nilai_dihitung: 9 } }, peta).join("\n");
    assert.match(c, /Jumlah baris 3 \(dihitung database 2\); total nilai 10 \(dihitung database 9\)/);
  });
});

describe("stok --stok-nol: a store that opens with no stock loads an EMPTY stock batch on purpose", () => {
  let dbNol;
  let kNol;
  before(async () => {
    dbNol = await dbDunia("stoknol");
    kNol = await bukaKlien(dbNol.url);
  });
  after(async () => {
    await kNol?.end();
    await dbNol?.hapus();
  });
  const sambung = () => ["--url", dbNol.url, "--peran", PEMILIK_UJI, "--lingkungan", "lokal"];
  const nol = (args) => jalankanAlat("tools/muat-saldo-awal.mjs", ["stok", ...args, ...sambung()]);
  const jejakNol = async () => {
    const r = await kNol.query(TABEL.map((t) => `SELECT '${t}' AS t, count(*)::int AS n FROM ${t}`).join(" UNION ALL "));
    return Object.fromEntries(r.rows.map((x) => [x.t, x.n]));
  };
  const batchToko = async (kode) => (await kNol.query(`SELECT b.nomor_batch, b.jumlah_baris, b.total_nilai::text AS total_nilai, b.berkas_sha256
    FROM batch_saldo_awal b JOIN toko t ON t.id = b.toko_id WHERE t.kode = $1 AND b.jenis = 'stok'`, [kode])).rows;

  it("is refused before any connection with --hitung, --barang, --dari-opname, --stok-tambahan, a jenis other than stok, or --lanjut-tanpa", () => {
    const h = berkas("n-h.xlsx", berkasHitung([{ nama: "Hitung", baris: [["UJI-PLF", 1]] }]));
    const b = berkas("n-b.xlsx", berkasBarang([["UJI-PLF", "batang", 1, 1000]]));
    const d = daftar("n-lanjut.txt", ["Hitung!2"]);
    const alat = (...a) => jalankanAlat("tools/muat-saldo-awal.mjs", a);
    assert.match(alat("stok", "--toko", "CV", "--stok-nol", "--hitung", h).galat, /--stok-nol .*cannot be combined with --hitung/);
    assert.match(alat("stok", "--toko", "CV", "--stok-nol", "--barang", b).galat, /cannot be combined with --barang/);
    assert.match(alat("stok", "--toko", "CV", "--stok-nol", "--dari-opname", "x").galat, /cannot be combined with --dari-opname/);
    assert.match(alat("stok", "--toko", "CV", "--stok-nol", "--lanjut-tanpa", d).galat, /cannot be combined with --lanjut-tanpa/);
    assert.match(alat("stok", "--toko", "CV", "--stok-nol", "--stok-tambahan").galat, /refused together with --stok-tambahan/);
    assert.match(alat("piutang_awal", "--toko", "CV", "--stok-nol").galat, /--stok-nol is for stok only/);
    assert.match(alat("stok", "--toko", "TOKO2", "--stok-nol").galat, /--stok-nol is for the CV only/);
    assert.match(alat("modal_awal", "--toko", "CV", "--jumlah", "1", "--stok-nol").galat, /--stok-nol is for stok only/);
  });

  it("without --stok-nol an empty count file is still refused (nothing to load is a mistake)", async () => {
    const awal = await jejakNol();
    const kosong = berkas("n-kosong.xlsx", berkasHitung([{ nama: "Hitung", baris: [["UJI-PLF", 0]] }]));
    const b = berkas("n-b2.xlsx", berkasBarang([["UJI-PLF", "batang", 1, 1000]]));
    const h = nol(["--toko", "CV", "--hitung", kosong, "--barang", b, "--muat"]);
    assert.equal(h.status, 1, h.semua);
    assert.match(h.keluar, /Tidak ada barang dengan jumlah di atas 0 untuk dimuat/);
    assert.deepEqual(await jejakNol(), awal);
  });

  it("dry run by default: the report says what it would load and nothing is written", async () => {
    const awal = await jejakNol();
    const h = nol(["--toko", "CV", "--stok-nol"]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /SIMULASI \(dry run\): tidak ada yang ditulis/);
    assert.match(h.keluar, /muatan stok KOSONG untuk toko CV/);
    assert.match(h.keluar, /jumlah_baris 0, total_nilai 0, berkas_sha256 [0-9a-f]{64}/);
    assert.match(h.keluar, /akan menerima batch CV-STOK-1: 0 baris/);
    assert.deepEqual(await jejakNol(), awal);
    assert.deepEqual(await batchToko("CV"), []);
  });

  it("--muat loads one batch of 0 rows and total 0 with the fixed hash, and no stock layer", async () => {
    const awal = await jejakNol();
    const h = nol(["--toko", "CV", "--stok-nol", "--muat"]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /SELESAI: batch CV-STOK-1 dimuat/);
    assert.deepEqual(await batchToko("CV"), [{ nomor_batch: "CV-STOK-1", jumlah_baris: 0, total_nilai: "0",
      berkas_sha256: createHash("sha256").update("stok-nol:CV").digest("hex") }]);
    const sesudah = await jejakNol();
    assert.equal(sesudah.batch_saldo_awal, awal.batch_saldo_awal + 1);
    assert.equal(sesudah.lapisan_stok, awal.lapisan_stok);
    assert.equal(sesudah.mutasi_stok, awal.mutasi_stok);
    // the other store is untouched
    assert.deepEqual(await batchToko("TOKO2"), []);
  });

  it("a second run (dry or real) is refused: the store already has an opening stock load; nothing is written", async () => {
    const awal = await jejakNol();
    for (const extra of [[], ["--muat"], ["--muat", "--nomor-batch", "CV-STOK-9"]]) {
      const h = nol(["--toko", "CV", "--stok-nol", ...extra]);
      assert.equal(h.status, 1, h.semua);
      assert.match(h.keluar, /sudah punya muatan stok awal: batch CV-STOK-1 \(0 baris/);
      assert.match(h.keluar, /Tidak ada panggilan ke database untuk memuat/);
    }
    assert.deepEqual(await jejakNol(), awal);
  });

  it("Toko kedua, here with a real stock load, is refused: --stok-nol is for the CV only", async () => {
    const h1 = berkas("n-h3.xlsx", berkasHitung([{ nama: "Hitung", baris: [["UJI-T2", 4]] }]));
    const b1 = berkas("n-b3.xlsx", berkasBarang([["UJI-T2", "kaleng", 1, 25000]]));
    const ok = nol(["--toko", "TOKO2", "--hitung", h1, "--barang", b1, "--muat"]);
    assert.equal(ok.status, 0, ok.semua);
    const awal = await jejakNol();
    const h = nol(["--toko", "TOKO2", "--stok-nol", "--muat"]);
    assert.equal(h.status, 1, h.semua);
    // refused before any connection: --stok-nol is for the CV only (decision 326; the CV's own repeat is the test above)
    assert.match(h.galat ?? h.semua, /--stok-nol is for the CV only/);
    assert.deepEqual(await jejakNol(), awal);
  });
});

describe("options and the environment", () => {
  it("jenis, --toko and the files each jenis needs are checked before any connection", () => {
    assert.match(jalankanAlat("tools/muat-saldo-awal.mjs", []).galat, /usage/);
    assert.match(jalankanAlat("tools/muat-saldo-awal.mjs", ["stok"]).galat, /--toko is needed/);
    assert.match(jalankanAlat("tools/muat-saldo-awal.mjs", ["stok", "--toko", "CV"]).galat, /stok needs --hitung/);
    assert.match(jalankanAlat("tools/muat-saldo-awal.mjs", ["piutang_awal", "--toko", "CV", "--pelanggan", "/tidak/ada.xlsx"]).galat, /file not found/);
    assert.match(jalankanAlat("tools/muat-saldo-awal.mjs", ["modal_awal", "--toko", "CV", "--jumlah", "1", "--tanggal", "2026-02-30"]).galat, /YYYY-MM-DD/);
    // [rev 3.56] a row list that the jenis would not read is refused, never passed over
    const d = daftar("opsi.txt", ["2"]);
    assert.match(jalankanAlat("tools/muat-saldo-awal.mjs", ["stok", "--toko", "CV", "--muat-juga", d]).galat, /--muat-juga is for piutang_awal only/);
    assert.match(jalankanAlat("tools/muat-saldo-awal.mjs", ["modal_awal", "--toko", "CV", "--lanjut-tanpa", d]).galat, /--lanjut-tanpa is for stok and piutang_awal only/);
  });

  it("produksi is reached only with --cloud, and never through --url; --cloud with lokal is refused", () => {
    const a = jalankanAlat("tools/muat-saldo-awal.mjs", ["modal_awal", "--toko", "CV", "--jumlah", "1", "--lingkungan", "produksi", "--url", db.url]);
    assert.match(a.galat, /produksi needs --cloud/);
    const b = jalankanAlat("tools/muat-saldo-awal.mjs", ["modal_awal", "--toko", "CV", "--jumlah", "1", "--cloud", "--lingkungan", "lokal"]);
    assert.match(b.galat, /makes no sense/);
    const c = jalankanAlat("tools/muat-saldo-awal.mjs", ["modal_awal", "--toko", "CV", "--jumlah", "1", "--cloud", "--lingkungan", "produksi", "--instance", "indo-hpl-pos-latihan:asia-southeast2:pos-instance"]);
    assert.match(c.galat, /not in the produksi project/);
  });

  it("a local database refuses to be named production by the tool's own check of the database", () => {
    // --cloud produksi against a database that has _jalankan_aksi_pada (this local one): refused before the load
    const h = jalankanAlat("tools/muat-saldo-awal.mjs", ["modal_awal", "--toko", "CV", "--jumlah", "1", "--cloud", "--lingkungan", "produksi", "--peran", PEMILIK_UJI, "--pengguna", "postgres"],
      { POS_SQL_PALSU_URL: db.url, POS_SQL_PALSU_DB: db.db });
    assert.equal(h.status, 1);
    assert.match(h.galat, /practice or local database, not production/);
  });
});
