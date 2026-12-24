// tools/muat-saldo-awal.mjs stok with the count-day sales [rev 3.56]: twin items (spec 2.3.7) and Toqoo names used in both
// stores. In Toqoo the old stock X (Toko kedua, X.kembaran_id = Y) and Y (CV) are one product with one name, so one sale is
// taken out once: at the old stock. The CLI as a child process against a local test database; stores, items, Toqoo names
// and exports are invented. Every figure is worked out by hand in the comments.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import * as saldo from "../lib/saldo-awal.mjs";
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
// Twins whose selling units may differ [store, kode, Toqoo name, twin, [[unit, isi], ...]]; not in the two counts of before()
const BARANG_SATUAN = [
  ["CV", "KS-U", "Dus Saja Uji", null, [["dus", "15"]]], ["TOKO2", "KS-U-P", null, "KS-U", [["batang", "1"]]],
  ["CV", "KS-V", "Dus Batang Uji", null, [["batang", "1"], ["dus", "15"]]], ["TOKO2", "KS-V-P", null, "KS-V", [["batang", "1"]]],
  ["CV", "KS-W", "Dus Sama Uji", null, [["dus", "15"]]], ["TOKO2", "KS-W-P", null, "KS-W", [["dus", "15"]]],
  ["CV", "KS-I", "Dus Isi Lain Uji", null, [["dus", "15"]]], ["TOKO2", "KS-I-P", null, "KS-I", [["dus", "12"]]],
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
let satu; // (toko, [[kode, qty, jam], ...], [[jam, Nama SKU, QTY, day when not H], ...], [[Nama SKU, Satuan], ...] of Laporan Stok Aktual) -> a dry run of its own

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
  const semua = [...BARANG.map((b) => [...b, [["batang", "1"]]]), ...BARANG_SATUAN];
  const barang = (kode, kembaran) => ({ id: null, kode, nama: `Barang ${kode}`, kategori: "Uji", satuan_dasar: "batang", ...(kembaran ? { kembaran_kode: kembaran } : {}) });
  for (const [toko, kode, nama, kembaran, unit] of semua) {
    await aksi(toko, "simpan_barang", { versi: 1, barang: barang(kode, kembaran), satuan: unit.map(([satuan, isi]) => ({ id: null, satuan, isi })), kode_toqoo: nama ? [`TQ-${kode}`] : [] }, "05:00");
  }
  await aksi("CV", "impor_barang", { versi: 1, batch_impor: "uji-kembar",
    toqoo: semua.filter((b) => b[2]).map(([, kode, nama], i) => ({ baris: i + 2, kode_toqoo: `TQ-${kode}`, nama_toqoo: nama })) }, "05:10");
  await k.query("SET session_replication_role = replica"); // past the guard on direct writes, for this one switch
  await k.query("UPDATE barang SET aktif = false WHERE kode = 'KB-E-P'");
  await k.query("SET session_replication_role = origin");

  const berkas = (nama, isi) => tulisBerkas(dir, nama, isi);
  const laporanJual = (nama, rows) => berkas(nama, buatXlsx([{ nama: "Sheet1", baris: [["Tgl Input", "Tgl Transaksi", "No Invoice", "Nama SKU", "QTY", "Kode Retur/Inv"],
    ...rows.map(([jam, sku, qty, hari = H], i) => [`${hari} ${jam}:00`, serial(hari), `INV-${i + 2}`, sku, qty, null])] }]));
  const jual = laporanJual("jual.xlsx", JUAL);
  const stokToqoo = berkas("stok-toqoo.xlsx", buatXlsx([{ nama: "Sheet1", baris: [["ID/Kode SKU", "Nama SKU", "Satuan"], ["TQ-KB-A", "Papan Kembar Uji", "btg"]] }]));
  const harga = berkas("barang.xlsx", berkasBarang(semua.map(([, kode, , , [[satuan, isi]]]) => [kode, satuan, Number(isi), 1000 * Number(isi)])));
  const coba = (toko, hitung, penjualan, stok = stokToqoo) => jalankanAlat("tools/muat-saldo-awal.mjs", ["stok", "--toko", toko, "--barang", harga,
    "--hitung", berkas(`hitung-${toko}.xlsx`, buatXlsx([{ nama: "Hitung", baris: [HEADER_HITUNG, ...hitung.map(([kode, qty, jam]) => [kode, null, qty, jam])] }])),
    "--penjualan", penjualan, "--stok-toqoo", stok, "--tanggal-hitung", H, "--url", db.url, "--peran", PEMILIK_UJI, "--lingkungan", "lokal"]);
  /** Counts `qty` of every item of the store at 15:00 and runs the dry run. */
  const muat = (toko, qty) => coba(toko, BARANG.filter((b) => b[0] === toko).map(([, kode]) => [kode, qty, "15:00"]), jual);
  satu = (toko, hitung, rows, satuan) => coba(toko, hitung, laporanJual("jual-satu.xlsx", rows), satuan
    && berkas("stok-satuan.xlsx", buatXlsx([{ nama: "Sheet1", baris: [["Nama SKU", "Satuan"], ...satuan] }])));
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

/** The CV load's reasons for a sale of `kode`, whose old stock goes by the same name. */
const DI_TOKO2 = (kode) => `tidak dikurangi di sini: ${kode} punya stok lama ${kode}-P di toko TOKO2, dan penjualan ini dikurangi di muatan toko itu hanya bila ${kode}-P dihitung di sana sebelum penjualan ini. Bila ${kode}-P dihitung sesudahnya atau tidak dihitung, tidak ada muatan yang menguranginya: betulkan hitungannya dengan tangan. Bila ${kode}-P sudah habis terjual, betulkan ${kode} dengan tangan`;
const SEBELUM_CV = (kode, jam) => `diketik sebelum ${kode} dihitung (${jam}), jadi tidak dikurangi di sini. ${kode} punya stok lama ${kode}-P di toko TOKO2, dan muatan toko itu mengurangi penjualan ini bila ${kode}-P dihitung di sana sebelum penjualan ini. Itu benar hanya bila barangnya diambil dari rak stok lama; bila diambil dari rak ${kode}, penjualan ini terpotong dua kali: betulkan ${kode}-P dengan tangan`;

describe("[rev 3.56] twin items: the sale is taken out at the old stock, once", () => {
  it("both dry runs go through", () => {
    assert.equal(toko2.status, 0, toko2.semua);
    assert.equal(cv.status, 0, cv.semua);
  });

  it("the Toqoo ID sits on the CV row: the old stock goes by its twin's name, 20 counted - 5 sold = 15", () => {
    assert.deepEqual(hasil(toko2, "KB-A-P"), [20, 5, 15], `the 5 sold after the count are still in the opening stock\n${toko2.keluar}`);
    assert.match(toko2.keluar, /KB-A-P: 20 - 5 = 15 batang {3}\(Penjualan!2\)\n/);
    assert.equal(sebab(toko2, 2), null);
  });

  it("the name on both items: 4 sold take 4 out of the two loads together, never 8", () => {
    assert.equal(hasil(toko2, "KB-B-P")[1] + hasil(cv, "KB-B")[1], 4, "Penjualan!3 (QTY 4) was taken out of both stores");
    assert.deepEqual(hasil(toko2, "KB-B-P"), [20, 4, 16]);
  });

  it("the CV side of a pair: nothing is taken out; the sale is listed with the condition under which the old stock's load takes it out", () => {
    for (const [kode, baris] of [["KB-A", 2], ["KB-B", 3], ["KB-C", 4]]) { // KB-C has no name of its own
      assert.deepEqual(hasil(cv, kode), [10, 0, 10]);
      assert.equal(sebab(cv, baris), DI_TOKO2(kode));
    }
    assert.deepEqual(hasil(toko2, "KB-C-P"), [20, 3, 17]);
    assert.equal(sebab(cv, 9), SEBELUM_CV("KB-A", "2026-11-26 15:00")); // sold at 14:00, before both counts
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

/** The numbers of the report's fixed lines: sales rows taken out, listed, and the pair's sales typed before the old stock's count. */
const jumlah = (h) => [saldo.AWALAN_PENJUALAN_DIKURANGI, saldo.AWALAN_PENJUALAN_TIDAK_DIKURANGI, saldo.AWALAN_KEMBAR_SEBELUM]
  .map((a) => Number(h.keluar.split("\n").find((t) => t.startsWith(a))?.slice(a.length) ?? NaN));

describe("[rev 3.56] a pair counted at two times: neither report says that the other load took a sale out", () => {
  const JUAL_5 = [["11:00", "Papan Kembar Uji", 5]];

  // KB-A (CV) 30 at 10:00, 5 sold at 11:00, KB-A-P 20 at 12:00. From the CV shelf: 25 + 20 = 45 are left, but 50 are loaded.
  it("sold after the CV item's count and before the old stock's: taken out nowhere; the CV gives the condition, Toko kedua a note", () => {
    const [a, c] = [satu("TOKO2", [["KB-A-P", 20, "12:00"]], JUAL_5), satu("CV", [["KB-A", 30, "10:00"]], JUAL_5)];
    assert.deepEqual([hasil(a, "KB-A-P"), hasil(c, "KB-A"), a.status, c.status], [[20, 0, 20], [30, 0, 30], 0, 0]);
    assert.equal(sebab(c, 2), DI_TOKO2("KB-A"), "it says that the TOKO2 load took the sale out; that load took out nothing");
    assert.ok(a.keluar.includes("\nPenjualan barang kembar yang diketik sebelum stok lamanya dihitung, jadi tidak dikurangi di sini. Cocokkan dengan jam hitung kembarannya: bila kembarannya dihitung di tokonya sebelum penjualan itu dan barangnya diambil dari rak kembarannya, betulkan hitungan kembarannya dengan tangan. Abaikan bila toko kembarannya dibuka tanpa stok (--stok-nol):\n"
      + "  Penjualan!2: KB-A-P, kembaran KB-A di toko CV\n"), a.keluar);
    assert.deepEqual([jumlah(a), jumlah(c)], [[0, 0, 1], [0, 1, 0]]);
  });

  // KB-A-P 20 at 10:00, 5 sold at 11:00, KB-A 25 at 12:00 (30 before the sale). 45 are left, but 15 + 25 = 40 are loaded.
  it("sold after the old stock's count and before the CV item's: taken out in Toko kedua and listed in the CV load", () => {
    const [a, c] = [satu("TOKO2", [["KB-A-P", 20, "10:00"]], JUAL_5), satu("CV", [["KB-A", 25, "12:00"]], JUAL_5)];
    assert.deepEqual([hasil(a, "KB-A-P"), hasil(c, "KB-A"), a.status, c.status], [[20, 5, 15], [25, 0, 25], 0, 0]);
    assert.equal(sebab(c, 2), SEBELUM_CV("KB-A", "2026-11-26 12:00"), "15 + 25 = 40 loaded, 45 on the shelves, and no report lists the sale");
    assert.deepEqual([jumlah(a), jumlah(c)], [[1, 0, 0], [0, 1, 0]]);
    assert.doesNotMatch(a.keluar, /Penjualan barang kembar yang diketik sebelum/);
  });

  it("the old stock is not in the Toko kedua count at all: the CV report's condition covers it, and that load lists the sale", () => {
    const [a, c] = [satu("TOKO2", [["KB-B-P", 20, "12:00"]], [["16:00", "Papan Kembar Uji", 5]]), satu("CV", [["KB-A", 30, "10:00"]], [["16:00", "Papan Kembar Uji", 5]])];
    assert.equal(sebab(a, 2), "barang KB-A-P tidak ada di hitungan ini");
    assert.equal(sebab(c, 2), DI_TOKO2("KB-A"));
  });

  it("the old stock goes by another Toqoo name: a sale before the CV item's count is listed in words that are true for it", () => {
    const c = satu("CV", [["KB-D", 10, "12:00"]], [["11:00", "Engsel Baru Uji", 1]]);
    assert.equal(sebab(c, 2), "diketik sebelum KB-D dihitung (2026-11-26 12:00), jadi tidak dikurangi di sini. KB-D punya stok lama KB-D-P di toko TOKO2 dengan nama Toqoo lain, jadi penjualan ini tidak dikurangi di toko mana pun. Itu benar hanya bila barangnya diambil dari rak KB-D; bila diambil dari rak stok lama yang sudah dihitung, betulkan KB-D-P dengan tangan");
  });
});

describe("[rev 3.56] a pair whose old stock was counted on an earlier day than the CV", () => {
  // KB-A-P 20 on 24 Nov at 17:00; 5 sold on 25 Nov; KB-A 25 on 26 Nov at 15:00 (30 before a sale from its shelf). Toko kedua loads 15 and
  // the CV 25: right when the 5 came from the old shelf, 5 too few when they came from the CV's. Only the CV's report can say so.
  it("the pair's sales of the 14 days before the CV's count day are listed there; older ones and other items' are not", () => {
    const c = satu("CV", [["KB-A", 25, "15:00"], ["KB-X", 10, "15:00"]], [["10:00", "Papan Kembar Uji", 5, "2026-11-25"], ["10:00", "Papan Kembar Uji", 1, "2026-11-12"],
      ["10:00", "Papan Kembar Uji", 1, "2026-11-11"], ["10:00", "Kuas Sama Uji", 1, "2026-11-25"], ["10:00", "Triplek Kembar Uji", 1, "2026-11-25"]]);
    assert.deepEqual([c.status, hasil(c, "KB-A")], [0, [25, 0, 25]], c.semua);
    assert.deepEqual([2, 3, 4, 5, 6].map((n) => sebab(c, n)), [SEBELUM_CV("KB-A", "2026-11-26 15:00"), SEBELUM_CV("KB-A", "2026-11-26 15:00"), null, null, null]);
    assert.deepEqual(jumlah(c), [0, 2, 0]);
  });
});

describe("[rev 3.56] a name borrowed from the twin: QTY is in the twin's unit", () => {
  // Laporan Stok Aktual names none of these. 2 "dus" of 15 are 30 batang: 100 - 30 = 70 for KS-U-P, never 100 - 2 = 98.
  it("the twin has another unit, several units, or the same unit with another isi: listed, not taken out", () => {
    const h = satu("TOKO2", [["KS-U-P", 100, "15:00"], ["KS-V-P", 100, "15:00"], ["KS-I-P", 120, "15:00"]],
      [["16:00", "Dus Saja Uji", 2], ["16:00", "Dus Batang Uji", 2], ["16:00", "Dus Isi Lain Uji", 2]]);
    assert.equal(h.status, 0, h.semua);
    assert.deepEqual(["KS-U-P", "KS-V-P", "KS-I-P"].map((kode) => hasil(h, kode)), [[100, 0, 100], [100, 0, 100], [120, 0, 120]], "2 dus were taken out as 2 batang");
    const S = (kode, dia, saya) => `Laporan Stok Aktual tidak memberi Satuan untuk nama ini, jadi satuannya tidak diketahui: namanya milik kembarannya ${kode}, yang satuan jualnya (${dia}) lain dari ${kode}-P (${saya})`;
    assert.deepEqual([2, 3, 4].map((n) => sebab(h, n)), [S("KS-U", "dus isi 15", "batang isi 1"), S("KS-V", "batang isi 1, dus isi 15", "batang isi 1"), S("KS-I", "dus isi 15", "dus isi 12")]);
  });
  // Laporan Stok Aktual says "dus": a dus of the twin (15) or of the counted item (12)? 2 sold are 30 or 24 batang.
  it("Laporan Stok Aktual names the unit: taken out only when it holds the same on both twins", () => {
    const h = satu("TOKO2", [["KS-I-P", 120, "15:00"], ["KS-V-P", 100, "15:00"], ["KS-W-P", 90, "15:00"]],
      [["16:00", "Dus Isi Lain Uji", 2], ["16:00", "Dus Batang Uji", 2], ["16:00", "Dus Sama Uji", 2]], [["Dus Isi Lain Uji", "dus"], ["Dus Batang Uji", "btg"], ["Dus Sama Uji", "Dus"]]);
    assert.equal(h.status, 0, h.semua);
    assert.deepEqual(hasil(h, "KS-I-P"), [120, 0, 120], "2 dus of 15 were taken out as 2 dus of 12");
    assert.equal(sebab(h, 2), 'Satuan "dus" (Laporan Stok Aktual) tidak sama di kedua barang kembar, jadi jumlahnya tidak diketahui: namanya milik kembarannya KS-I (dus isi 15), sedangkan barang ini KS-I-P (dus isi 12)');
    assert.deepEqual([hasil(h, "KS-V-P"), hasil(h, "KS-W-P")], [[100, 2, 98], [90, 30, 60]]); // batang is 1 on both, dus 15 on both
  });
  it("the unit in Laporan Stok Aktual is one the twin does not have: listed too", () => {
    const h = satu("TOKO2", [["KS-U-P", 100, "15:00"]], [["16:00", "Dus Saja Uji", 2]], [["Dus Saja Uji", "batang"]]);
    assert.deepEqual(hasil(h, "KS-U-P"), [100, 0, 100]);
    assert.equal(sebab(h, 2), 'Satuan "batang" (Laporan Stok Aktual) tidak sama di kedua barang kembar, jadi jumlahnya tidak diketahui: namanya milik kembarannya KS-U (dus isi 15), sedangkan barang ini KS-U-P (batang isi 1)');
  });
  it("the twin has the same one unit with the same isi: taken out in it, 2 x 15 = 30", () => {
    assert.deepEqual(hasil(satu("TOKO2", [["KS-W-P", 90, "15:00"]], [["16:00", "Dus Sama Uji", 2]]), "KS-W-P"), [90, 30, 60]);
  });
});
