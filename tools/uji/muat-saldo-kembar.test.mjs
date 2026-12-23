// tools/muat-saldo-awal.mjs stok with the count-day sales [rev 3.56]: twin items (spec 2.3.7) and Toqoo names used in both
// stores. In Toqoo the old stock X (Toko kedua, X.kembaran_id = Y) and Y (CV) are one product with one name, so one sale is
// taken out once: at the old stock. The CLI as a child process against a local test database; stores, items, Toqoo names
// and exports are invented. Every figure is worked out by hand in the comments.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import { PEMILIK_UJI, bukaKlien, folderSementara, jalankanAlat, siapkanServer } from "./bantu.mjs";
import { HEADER_HITUNG, TOKO_ID, UID, berkasBarang, buatXlsx, dbDunia, serial, tulisBerkas } from "./saldo-bantu.mjs";

const H = "2026-11-26"; // the count day (WIB); every item is counted at 15:00
const WIB = (jam) => new Date(`2026-11-20T${jam}:00+07:00`).toISOString();
// [store, kode, Toqoo name or null, its twin's kode or null], the CV's item before the old stock that names it
const BARANG = [
  ["CV", "KB-A", "Papan Kembar Uji", null], ["TOKO2", "KB-A-P", null, "KB-A"], // the usual file: the Toqoo ID on the CV row only
  ["CV", "KB-B", "Triplek Kembar Uji", null], ["TOKO2", "KB-B-P", "Triplek  kembar uji", "KB-B"], // one name on both
  ["CV", "KB-C", null, null], ["TOKO2", "KB-C-P", "Lis Kembar Uji", "KB-C"], // the name on the old stock only
  ["CV", "KB-D", "Engsel Baru Uji", null], ["TOKO2", "KB-D-P", "Engsel Lama Uji", "KB-D"], // two names
  ["CV", "KB-X", "Kuas Sama Uji", null], ["TOKO2", "KB-Y", "kuas sama uji", null], // not twins, one name
  ["CV", "KB-E", "Paku Lama Uji", null], ["TOKO2", "KB-E-P", "Paku Lama Uji", "KB-E"], // the old stock is switched off below
];
// Laporan Penjualan, rows from 2: [jam, Nama SKU, QTY]
const JUAL = [
  /* 2 */ ["16:00", "Papan Kembar Uji", 5],
  /* 3 */ ["16:00", "Triplek Kembar Uji", 4],
  /* 4 */ ["16:00", "Lis Kembar Uji", 3],
  /* 5 */ ["16:00", "Engsel Baru Uji", 1],
  /* 6 */ ["16:00", "Engsel Lama Uji", 2],
  /* 7 */ ["16:00", "Kuas Sama Uji", 2],
  /* 8 */ ["16:00", "Paku Lama Uji", 6],
  /* 9 */ ["14:00", "Papan Kembar Uji", 7], // before the count: nothing to check
];
let db;
let k;
let dir;
let cv;
let toko2;

before(async () => {
  await siapkanServer();
  db = await dbDunia("saldo_kembar");
  k = await bukaKlien(db.url);
  dir = folderSementara("saldo-kembar");
  const aksi = async (toko, nama, muatan, jam) => {
    const j = (await k.query("SELECT _jalankan_aksi_pada($1::timestamptz, $2, $3, $4::uuid, $5::uuid, $6::jsonb) AS j",
      [WIB(jam), nama, UID, TOKO_ID[toko], crypto.randomUUID(), JSON.stringify(muatan)])).rows[0].j;
    if (!j.ok) throw new Error(`${nama}: ${j.kode} ${JSON.stringify(j.rincian)}`);
  };
  const barang = (kode, kembaran) => ({ id: null, kode, nama: `Barang ${kode}`, kategori: "Uji", satuan_dasar: "batang", ...(kembaran ? { kembaran_kode: kembaran } : {}) });
  for (const [toko, kode, nama, kembaran] of BARANG) {
    await aksi(toko, "simpan_barang", { versi: 1, barang: barang(kode, kembaran), satuan: [{ id: null, satuan: "batang", isi: "1" }], kode_toqoo: nama ? [`TQ-${kode}`] : [] }, "05:00");
  }
  await aksi("CV", "impor_barang", { versi: 1, batch_impor: "uji-kembar",
    toqoo: BARANG.filter((b) => b[2]).map(([, kode, nama], i) => ({ baris: i + 2, kode_toqoo: `TQ-${kode}`, nama_toqoo: nama })) }, "05:10");
  await k.query("SET session_replication_role = replica"); // past the guard on direct writes, for this one switch
  await k.query("UPDATE barang SET aktif = false WHERE kode = 'KB-E-P'");
  await k.query("SET session_replication_role = origin");

  const berkas = (nama, isi) => tulisBerkas(dir, nama, isi);
  const jual = berkas("jual.xlsx", buatXlsx([{ nama: "Sheet1", baris: [["Tgl Input", "Tgl Transaksi", "No Invoice", "Nama SKU", "QTY", "Kode Retur/Inv"],
    ...JUAL.map(([jam, nama, qty], i) => [`${H} ${jam}:00`, serial(H), `INV-${i + 2}`, nama, qty, null])] }]));
  const stokToqoo = berkas("stok-toqoo.xlsx", buatXlsx([{ nama: "Sheet1", baris: [["ID/Kode SKU", "Nama SKU", "Satuan"], ["TQ-KB-A", "Papan Kembar Uji", "btg"]] }]));
  const harga = berkas("barang.xlsx", berkasBarang(BARANG.map(([, kode]) => [kode, "batang", 1, 1000])));
  /** Counts `qty` of every item of the store at 15:00 and runs the dry run. */
  const muat = (toko, qty) => jalankanAlat("tools/muat-saldo-awal.mjs", ["stok", "--toko", toko, "--barang", harga,
    "--hitung", berkas(`hitung-${toko}.xlsx`, buatXlsx([{ nama: "Hitung", baris: [HEADER_HITUNG, ...BARANG.filter((b) => b[0] === toko).map(([, kode]) => [kode, null, qty, "15:00"])] }])),
    "--penjualan", jual, "--stok-toqoo", stokToqoo, "--tanggal-hitung", H, "--url", db.url, "--peran", PEMILIK_UJI, "--lingkungan", "lokal"]);
  toko2 = muat("TOKO2", 20);
  cv = muat("CV", 10);
});
after(async () => {
  await k?.end();
  await db?.hapus();
});

/** What the load leaves of an item: [counted, taken out, loaded]. */
const hasil = (h, kode) => new RegExp(`\\n {2}${kode}: (\\d+) - (\\d+) = (\\d+)`).exec(h.keluar)?.slice(1).map(Number);
/** The report's reason for a listed sales row (null: not listed). */
const sebab = (h, baris) => new RegExp(`\\n {2}Penjualan!${baris}: ([^\\n]*) - "`).exec(h.keluar)?.[1] ?? null;

describe("[rev 3.56] twin items: the sale is taken out at the old stock, once", () => {
  it("both dry runs go through", () => {
    assert.equal(toko2.status, 0, toko2.semua);
    assert.equal(cv.status, 0, cv.semua);
  });

  it("the Toqoo ID sits on the CV row: the old stock goes by its twin's name, 20 counted - 5 sold = 15", () => {
    assert.deepEqual(hasil(toko2, "KB-A-P"), [20, 5, 15], `the 5 sold after the count are still in the opening stock\n${toko2.keluar}`);
    assert.match(toko2.keluar, /KB-A-P: 20 - 5 = 15 {3}\(Penjualan!2\)\n/);
    assert.equal(sebab(toko2, 2), null);
  });

  it("the name on both items: 4 sold take 4 out of the two loads together, never 8", () => {
    assert.equal(hasil(toko2, "KB-B-P")[1] + hasil(cv, "KB-B")[1], 4, "Penjualan!3 (QTY 4) was taken out of both stores");
    assert.deepEqual(hasil(toko2, "KB-B-P"), [20, 4, 16]);
  });

  it("the CV side of a pair: nothing is taken out; the sale is listed with the old stock it is taken out of", () => {
    for (const [kode, baris] of [["KB-A", 2], ["KB-B", 3], ["KB-C", 4]]) { // KB-C has no name of its own
      assert.deepEqual(hasil(cv, kode), [10, 0, 10]);
      assert.equal(sebab(cv, baris), `penjualan ini dikurangi di muatan toko TOKO2, dari stok lama ${kode}-P (kembaran ${kode}), bukan di sini. Bila stok lama itu sudah habis terjual, betulkan ${kode} dengan tangan`);
    }
    assert.deepEqual(hasil(toko2, "KB-C-P"), [20, 3, 17]);
    assert.equal(sebab(cv, 9), null, "sold before the CV item was counted: nothing to check");
  });

  it("the twin goes by another Toqoo name: listed in both loads, and the reason does not claim that it was taken out", () => {
    assert.deepEqual(hasil(cv, "KB-D"), [10, 0, 10]);
    assert.equal(sebab(cv, 5), "barang KB-D punya stok lama KB-D-P di toko TOKO2 dengan nama Toqoo lain, jadi penjualan ini tidak dikurangi di toko mana pun. Stok lama dijual lebih dulu: betulkan KB-D-P dengan tangan");
    assert.deepEqual(hasil(toko2, "KB-D-P"), [20, 2, 18]); // row 6 only, its own name
    assert.match(sebab(toko2, 5) ?? "", /^Nama SKU tidak cocok/);
  });

  it("the report says how many counted items went by their twin's name, and which", () => {
    assert.match(toko2.keluar, /\nBarang tanpa nama Toqoo sendiri yang memakai nama kembarannya: 1 \(KB-A-P: nama dari KB-A di toko CV\)\n/);
    assert.match(cv.keluar, /\nBarang tanpa nama Toqoo sendiri yang memakai nama kembarannya: 1 \(KB-C: nama dari KB-C-P di toko TOKO2\)\n/);
  });
});

describe("[rev 3.56] one Toqoo name on items of the two stores that are not twins", () => {
  it("is listed in both loads as matching more than one item, and taken out of neither", () => {
    assert.deepEqual(hasil(toko2, "KB-Y"), [20, 0, 20]);
    assert.deepEqual(hasil(cv, "KB-X"), [10, 0, 10]);
    assert.equal(sebab(toko2, 7), "Nama SKU cocok dengan lebih dari satu barang (KB-Y, KB-X di toko CV)");
    assert.equal(sebab(cv, 7), "Nama SKU cocok dengan lebih dari satu barang (KB-X, KB-Y di toko TOKO2)");
  });

  it("the same for a pair whose old stock is switched off (the twin rules are for active old stock)", () => {
    assert.deepEqual([hasil(toko2, "KB-E-P"), hasil(cv, "KB-E")], [[20, 0, 20], [10, 0, 10]], "Penjualan!8 (QTY 6) was taken out");
    assert.equal(sebab(cv, 8), "Nama SKU cocok dengan lebih dari satu barang (KB-E, KB-E-P di toko TOKO2)");
  });
});
