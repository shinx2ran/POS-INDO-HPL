// The opening load [rev 3.56]: a count file or a sales file that can be read in two ways stops the run (or its rows are listed); it
// never loads a wrong stock that ends "OK". Every case goes the owner's way: the bucket wrapper (tools/muat-dari-wadah.mjs) with a
// stand-in for the bucket, and the real load tool on a local test database. So each stop is checked three times: nothing is in the
// books, the private report names the rows, and the public log holds fixed sentences and numbers only. Invented data; every figure is
// worked out by hand in the comments.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import YAML from "yaml";
import * as saldo from "../lib/saldo-awal.mjs";
import { utama } from "../muat-dari-wadah.mjs";
import { AKAR, PEMILIK_UJI, bukaKlien, folderSementara, jalankanAlat, siapkanServer } from "./bantu.mjs";
import { HEADER_HITUNG, TOKO_ID, UID, berkasBarang, buatXlsx, dbDunia, salinDb, serial, tulisBerkas } from "./saldo-bantu.mjs";

const H1 = "2026-11-26"; // the count day (WIB)
const H2 = "2026-11-27";
// one selling unit each, so QTY is in base units
const BARANG = [["SAP-A", "Plafon Sap Uji"], ["SAP-B", "Lem Sap Uji"], ["SAP-C", "Lis Sap Uji"]];
const JUDUL = ["Tgl Input", "Tgl Transaksi", "No Invoice", "Nama SKU", "QTY", "Kode Retur/Inv"];
let db;
let dir;
let ke = 0;
let barang;
let stokToqoo;
const buku = (...a) => tulisBerkas(dir, `buku-${++ke}.xlsx`, buatXlsx(...a));
/** A count sheet: rows [kode, qty, jam, tanggal?]; the column Tanggal only when a row gives one. */
const lembar = (nama, ...rows) => ({ nama, baris: [rows.some((r) => r.length > 3) ? [...HEADER_HITUNG, "Tanggal"] : HEADER_HITUNG,
  ...rows.map(([kode, qty, jam, tgl]) => [kode, null, qty, jam ?? null, tgl ?? null])] });
const jl = (tgl, jam, inv, nama, qty) => [`${tgl} ${jam}:00`, serial(tgl), inv, nama, qty, null];
const jual = (...rows) => buku([{ nama: "Sheet1", baris: [JUDUL, ...rows] }]);
/** A sale that touches no count of the tests (SAP-B at 09:00, before every count). */
const LAIN = jl(H1, "09:00", "INV-1", "Lem Sap Uji", 1);

before(async () => {
  await siapkanServer();
  db = await dbDunia("dua_arti");
  dir = folderSementara("dua-arti");
  const k = await bukaKlien(db.url);
  const aksi = async (nama, muatan, waktu) => {
    const j = (await k.query("SELECT _jalankan_aksi_pada($1::timestamptz, $2, $3, $4::uuid, $5::uuid, $6::jsonb) AS j",
      [waktu, nama, UID, TOKO_ID.CV, crypto.randomUUID(), JSON.stringify(muatan)])).rows[0].j;
    if (!j.ok) throw new Error(`${nama}: ${j.kode} ${JSON.stringify(j.rincian)}`);
  };
  for (const [kode] of BARANG) {
    await aksi("simpan_barang", { versi: 1, barang: { id: null, kode, nama: `Barang ${kode}`, kategori: "Uji", satuan_dasar: "batang" },
      satuan: [{ id: null, satuan: "batang", isi: "1" }], kode_toqoo: [`TQ-${kode}`] }, "2026-11-20T05:00:00+07:00");
  }
  await aksi("impor_barang", { versi: 1, batch_impor: "uji-dua-arti", toqoo: BARANG.map(([kode, nama], i) => ({ baris: i + 2, kode_toqoo: `TQ-${kode}`, nama_toqoo: nama })) }, "2026-11-20T05:10:00+07:00");
  await k.end(); // salinDb copies this database: nobody may be connected to it
  barang = tulisBerkas(dir, "barang.xlsx", berkasBarang(BARANG.map(([kode]) => [kode, "batang", 1, 1000])));
  stokToqoo = buku([{ nama: "Sheet1", baris: [["ID/Kode SKU", "Nama SKU", "Satuan"], ...BARANG.map(([kode, nama]) => [`TQ-${kode}`, nama, "btg"])] }]);
});
after(async () => {
  await db?.hapus();
});

/** What is in the books: { batch: how many stock batches, SAP-A: its stock, ... }. */
async function isiBuku(url) {
  const k = await bukaKlien(url);
  try {
    const batch = (await k.query("SELECT count(*)::int AS n FROM batch_saldo_awal")).rows[0].n;
    const r = await k.query("SELECT b.kode, sum(l.qty_sisa)::text AS q FROM lapisan_stok l JOIN barang b ON b.id = l.barang_id GROUP BY 1 ORDER BY 1");
    return { batch, ...Object.fromEntries(r.rows.map((x) => [x.kode, Number(x.q)])) };
  } finally {
    await k.end();
  }
}

/**
 * The wrapper for a stock load of the CV: `hitung` and `penjualan` are paths (no `penjualan`: without the two Toqoo reports).
 * `lain`: more options; `teks`: more files of the folder by name. A real run without a `url` has a database of its own. Returns the
 * exit code, the public log, the load tool's report, and after a real run what is in the books.
 */
async function wadah(hitung, penjualan, { lain = ["--muat"], url, tanggal = H1, teks = {} } = {}) {
  const sendiri = !url && lain.includes("--muat") ? await salinDb(db, `dua_arti_${++ke}`) : null;
  const isi = { "hitung.xlsx": fs.readFileSync(hitung), "templat-barang.xlsx": fs.readFileSync(barang),
    ...(penjualan ? { "laporan-penjualan.xlsx": fs.readFileSync(penjualan), "laporan-stok-aktual.xlsx": fs.readFileSync(stokToqoo) } : {}), ...teks };
  const publik = [];
  let laporan = "";
  const ambil = async (alamat, init = {}) => {
    const u = new URL(alamat);
    if (u.pathname.startsWith("/upload/")) {
      laporan = Buffer.from(init.body).toString("utf8");
      return Response.json({});
    }
    if (u.searchParams.get("alt") === "media") return new Response(isi[path.basename(decodeURIComponent(u.pathname.split("/o/")[1]))]);
    return Response.json({ items: Object.keys(isi).map((n) => ({ name: `masuk/CV/${n}`, timeCreated: n.endsWith(".txt") ? "2026-12-31T11:00:00Z" : "2026-12-31T10:15:00Z", size: "1", generation: "1" })) });
  };
  // the cloud route replaced by the local database
  const jalankan = async (args) => {
    const i = args.indexOf("--cloud");
    const h = jalankanAlat("tools/muat-saldo-awal.mjs", [...args.slice(0, i), ...args.slice(i + 3), "--url", url ?? sendiri?.url ?? db.url, "--peran", PEMILIK_UJI, "--lingkungan", "lokal"]);
    return { kode: h.status, keluar: h.keluar, galat: h.galat ?? "" };
  };
  const kode = await utama(["--lingkungan", "latihan", "--jenis", "stok", "--toko", "CV", ...(penjualan ? ["--tanggal-hitung", tanggal] : []), ...lain],
    { ambil, token: async () => "x", cetak: (t) => publik.push(t), jalankan, jeda: async () => {} });
  const h = { kode, buku: lain.includes("--muat") ? await isiBuku(url ?? sendiri?.url) : null, publik: `${publik.join("\n")}\n`, laporan: laporan.split("\n=== report ===\n")[1]?.split("\n=== output ===\n")[0] ?? laporan };
  await sendiri?.hapus();
  // whatever the case: no item, no sheet name, no row, no count time, no amount in the public log
  assert.doesNotMatch(h.publik, /SAP-|Sap Uji|Rak |Zamrud|\w!\d|\d:\d\d|Rp|"/i, h.publik);
  return h;
}
/** The same as a dry run. */
const coba = (hitung, penjualan, o = {}) => wadah(hitung, penjualan, { ...o, lain: o.lain ?? [] });
/** [counted, sold after, loaded] of an item in the report. */
const hasil = (h, kode) => new RegExp(`\\n {2}${kode}: (\\d+) - (\\d+) = (\\d+)`).exec(h.laporan)?.slice(1).map(Number);
/** A real run that must stop: exit 1, nothing in the books, the result line in public. */
function berhenti(h) {
  assert.deepEqual(h.buku, { batch: 0 }, `exit ${h.kode}: loaded\n${h.laporan}`);
  assert.equal(h.kode, 1, h.publik + h.laporan);
  assert.match(h.publik, /\nResult: MASALAH or refused\n/);
  assert.match(h.laporan, /\nTidak ada panggilan ke database untuk memuat\./);
}

describe("[rev 3.56] a count row that is in the file twice", () => {
  const GANDA = (n) => `\nCount rows that are in the file twice (same item, quantity and time): ${n}${n > 0 ? ". Read the report." : ""}\n`;
  const PESAN = (n) => `\n  Hitungan: ${n} baris ada dua kali di berkas (barang, jumlah dan jam hitungnya sama; daftarnya di atas), jadi stoknya terhitung dua kali. Bila itu salinan, misalnya lembar "Hitung (2)" hasil menyalin lembar, hapus salinannya. Bila barangnya memang ada di dua tempat dengan jumlah yang sama, tulis sebagai SATU baris berisi jumlah keduanya, atau beri baris kedua jam hitungnya sendiri di kolom Jam\n`;

  // 10 SAP-A and 7 SAP-B are on the shelf; the copy would load 20 and 14
  it("a copied sheet \"Hitung (2)\": nothing is loaded; the report lists the pairs, the public log their number", async () => {
    const rows = [["SAP-A", 10, "15:00"], ["SAP-B", 7, "15:10"]];
    const h = await wadah(buku([lembar("Hitung", ...rows), lembar("Hitung (2)", ...rows)]), jual(LAIN));
    berhenti(h);
    assert.ok(h.publik.includes(GANDA(2)), h.publik);
    assert.ok(h.laporan.includes(`\nBaris hitungan yang ada dua kali (2):\n  Hitung (2)!2 sama dengan Hitung!2: SAP-A, jumlah 10, jam 2026-11-26 15:00\n  Hitung (2)!3 sama dengan Hitung!3: SAP-B, jumlah 7, jam 2026-11-26 15:10\n${saldo.AWALAN_BARIS_GANDA}2\n`), h.laporan);
    assert.ok(h.laporan.includes(PESAN(2)), h.laporan);
  });

  it("the same row written in another way (code in small letters, 10 as text, the time as an Excel time or with its date) is the same row", async () => {
    const h = await coba(buku([lembar("Hitung", ["SAP-A", 10, "15:00"], [" sap-a", "10", 0.625]), lembar("Hitung 2", ["SAP-A", 10, "15.00", serial(H1)])]), jual(LAIN));
    assert.equal(h.kode, 1, `loaded ${hasil(h, "SAP-A")?.[2]}, 10 is on the shelf`);
    assert.ok(h.publik.includes(GANDA(2)), h.publik);
    assert.match(h.laporan, /\n {2}Hitung!3 sama dengan Hitung!2: .*\n {2}Hitung 2!2 sama dengan Hitung!2: /);
  });

  it("without the Toqoo reports too: with the Jam as written, or with none on either row", async () => {
    for (const jam of ["15:00", null]) {
      const h = await wadah(buku([lembar("Hitung", ["SAP-A", 10, jam]), lembar("Hitung (2)", ["SAP-A", 10, jam])]));
      berhenti(h);
      assert.ok(h.publik.includes(GANDA(1)), h.publik);
      assert.ok(h.laporan.includes(`\n  Hitung (2)!2 sama dengan Hitung!2: SAP-A, jumlah 10, ${jam ? "jam 15:00" : "tanpa jam"}\n`), h.laporan);
    }
  });

  // 10 at 15:00, 10 at 15:05, 4 at 15:00: 24. SAP-B 6 at 15:00 on two days: 12. SAP-C 0 twice: nothing is doubled.
  it("another time, another quantity or another day is added up as before, and a row counted 0 may stand twice", async () => {
    const [s1, s2] = [serial(H1), serial(H2)];
    const h = await coba(buku([lembar("Hitung", ["SAP-A", 10, "15:00", s1], ["SAP-A", 10, "15:05", s1], ["SAP-A", 4, "15:00", s1], ["SAP-B", 6, "15:00", s1],
      ["SAP-B", 6, "15:00", s2], ["SAP-C", 0], ["SAP-C", 0])]), jual(LAIN), { tanggal: H2 });
    assert.equal(h.kode, 0, h.laporan);
    assert.deepEqual([hasil(h, "SAP-A"), hasil(h, "SAP-B")], [[24, 0, 24], [12, 0, 12]]);
    assert.ok(h.publik.includes(GANDA(0)), h.publik);
    assert.ok(h.laporan.includes(`\n${saldo.AWALAN_BARIS_GANDA}0\n`));
    assert.doesNotMatch(h.laporan, /Baris hitungan yang ada dua kali \(/);
  });

  it("the copy left out with --lanjut-tanpa is no second row: 10 are loaded", async () => {
    const h = await coba(buku([lembar("Hitung", ["SAP-A", 10, "15:00"]), lembar("Hitung (2)", ["SAP-A", 10, "15:00"])]), jual(LAIN), { teks: { "lanjut-tanpa-stok.txt": "Hitung (2)!2\n" } });
    assert.equal(h.kode, 0, h.laporan);
    assert.deepEqual(hasil(h, "SAP-A"), [10, 0, 10]);
    assert.ok(h.publik.includes(GANDA(0)), h.publik);
  });
});

describe("[rev 3.56] more than one column of codes, quantities or times on a count sheet", () => {
  const UJUNG = 'Bila itu tabel kedua di samping tabel pertama, pindahkan isinya ke bawah tabel pertama, atau ke lembar lain yang namanya diawali "Hitung"\n';

  it("Toqoo's figure beside the counted one (25 and 10): stops and names both columns; it never loads 25", async () => {
    const h = await wadah(buku([{ nama: "Hitung", baris: [["Kode barang", "Nama barang", "Qty Toqoo", "Qty dihitung", "Jam"], ["SAP-A", null, 25, 10, "15:00"]] }]), jual(LAIN));
    berhenti(h);
    assert.ok(h.laporan.includes(`\n  Hitung!1: Ada lebih dari satu kolom Qty (C "Qty Toqoo", D "Qty dihitung"): sisakan satu, yang berisi jumlah hasil hitungan. ${UJUNG}`), h.laporan);
    assert.doesNotMatch(h.laporan, /lebih dari satu kolom (Kode|Jam)/);
  });

  it("a second table beside the first (SAP-B 7 on the right): stops, also without the Toqoo reports", async () => {
    const f = buku([{ nama: "Hitung", baris: [["Kode barang", "Nama barang", "Qty", "Jam", "Kode barang", "Nama barang", "Qty", "Jam"], ["SAP-A", null, 10, "15:00", "SAP-B", null, 7, "15:00"]] }]);
    for (const p of [jual(LAIN), null]) {
      const h = await wadah(f, p);
      berhenti(h);
      for (const t of ['Kode barang (A "Kode barang", E "Kode barang"): sisakan satu, yang berisi kode barang', 'Qty (C "Qty", G "Qty"): sisakan satu, yang berisi jumlah hasil hitungan', 'Jam (D "Jam", H "Jam"): sisakan satu, yang berisi jam barang dihitung']) {
        assert.ok(h.laporan.includes(`\n  Hitung!1: Ada lebih dari satu kolom ${t}. ${UJUNG}`), h.laporan);
      }
    }
  });

  it("two times (start and end) stop it too; a colon behind a heading does not hide a second column", async () => {
    const mulai = await coba(buku([{ nama: "Hitung", baris: [["Kode", "Qty", "Jam mulai", "Jam selesai"], ["SAP-A", 10, "15:00", "15:30"]] }]), jual(LAIN));
    assert.equal(mulai.kode, 1);
    assert.match(mulai.laporan, /Ada lebih dari satu kolom Jam \(C "Jam mulai", D "Jam selesai"\)/);
    const titik = await coba(buku([{ nama: "Hitung", baris: [["Kode barang:", "Kode barang", "Qty", "Jam"], ["SAP-A", "SAP-B", 10, "15:00"]] }]), jual(LAIN));
    assert.equal(titik.kode, 1);
    assert.match(titik.laporan, /Ada lebih dari satu kolom Kode barang \(A "Kode barang:", B "Kode barang"\)/);
  });
});

describe("[rev 3.56] a count time in the night", () => {
  const PESAN = (jam) => `Jam ${jam} untuk "SAP-A" ada di malam hari (sebelum 06:00), padahal baris ini tidak punya Tanggal. Bila maksudnya siang atau sore, tulis cara 24 jam (13:45, bukan 1:45). Bila barangnya memang dihitung lewat tengah malam, isi tanggalnya di kolom Tanggal (di setiap baris lembar itu)`;

  // SAP-A: 10 counted at 13:45, written 1:45; 4 sold at 10:00, before that count. 10 is right, 10 - 4 = 6 was loaded.
  it("1:45 written for 13:45, as text, as the number 1.45 or as an Excel time: stops with the row", async () => {
    for (const jam of ["1:45", 1.45, 105 / 1440]) {
      const h = await wadah(buku([lembar("Hitung", ["SAP-B", 7, "11:30"], ["SAP-A", 10, jam])]), jual(LAIN, jl(H1, "10:00", "INV-2", "Plafon Sap Uji", 4)));
      berhenti(h);
      assert.ok(h.laporan.includes(`\n  Hitung!3: ${PESAN("01:45")}\n`), h.laporan);
      assert.doesNotMatch(h.laporan, /Hitung!2:/);
    }
  });

  // SAP-A: 10 counted at 00:30 on the night after H1; 4 sold on H1 at 10:00: 10 is right, 6 was loaded.
  it("rows after midnight on a sheet of their own stop too; with their date in Tanggal the time is taken as written: 10 - 0 = 10", async () => {
    const j = jual(LAIN, jl(H1, "10:00", "INV-2", "Plafon Sap Uji", 4));
    const malam = lembar("Hitung", ["SAP-B", 7, "20:00"], ["SAP-C", 5, "23:30"]);
    const h = await wadah(buku([malam, lembar("Hitung 2", ["SAP-A", 10, "00:30"])]), j);
    berhenti(h);
    assert.ok(h.laporan.includes(`\n  Hitung 2!2: ${PESAN("00:30")}\n`), h.laporan);
    const benar = await coba(buku([malam, lembar("Hitung 2", ["SAP-A", 10, "00:30", serial(H2)])]), j);
    assert.equal(benar.kode, 0, benar.laporan);
    assert.deepEqual(hasil(benar, "SAP-A"), [10, 0, 10]);
  });

  it("05:59 stops, 06:00 does not; without the Toqoo reports no Jam is read", async () => {
    for (const [jam, kode] of [["05:59", 1], ["06:00", 0]]) assert.equal((await coba(buku([lembar("Hitung", ["SAP-A", 10, jam])]), jual(LAIN))).kode, kode, jam);
    assert.equal((await coba(buku([lembar("Hitung", ["SAP-A", 10, "1:45"])]))).kode, 0);
  });

  it("the report gives the earliest and the latest time of each count day, for the evening times nobody can check: 8:15 for 20:15", async () => {
    const h = await coba(buku([lembar("Hitung", ["SAP-A", 10, "17:30", serial(H1)], ["SAP-B", 7, "8:15", serial(H1)], ["SAP-C", 0, "21:00", serial(H1)], ["SAP-C", 5, "00:30", serial(H2)])]), jual(LAIN), { tanggal: H2 });
    assert.equal(h.kode, 0, h.laporan);
    assert.ok(h.laporan.includes("\nJam hitung yang terbaca, paling awal dan paling akhir tiap hari: 2026-11-26 08:15 sampai 21:00; 2026-11-27 00:30 sampai 00:30. Cocokkan dengan jam mulai dan selesai menghitung yang sebenarnya; jam sore dan malam ditulis cara 24 jam (20:15, bukan 8:15)\n"), h.laporan);
  });
});

describe("[rev 3.56] sales rows that are in the export twice, though their nota is not", () => {
  const H = () => buku([lembar("Hitung", ["SAP-A", 20, "15:00"], ["SAP-B", 20, "15:00"])]);
  const a = jl(H1, "16:20", "I-3", "Plafon Sap Uji", 4);
  const b = jl(H1, "16:20", "I-3", "Lem Sap Uji", 1);
  const BARIS = "baris ini ada 2 kali di Laporan Penjualan, sama persis: mungkin tertempel dua kali, mungkin memang begitu di Toqoo. Tidak dikurangi; cocokkan dengan nota aslinya di Toqoo";

  // I-3 is SAP-A 4 and SAP-B 1; a pasted overlap ends inside it. The 4 were taken out twice: 20 - 8 = 12, where 16 is right.
  it("a part of one nota: both copies are listed and not taken out, the rest of the nota is: SAP-A 20, SAP-B 20 - 1 = 19", async () => {
    const h = await coba(H(), jual(a, b, a));
    assert.equal(h.kode, 0, h.laporan);
    assert.deepEqual([hasil(h, "SAP-A"), hasil(h, "SAP-B")], [[20, 0, 20], [20, 1, 19]]);
    for (const n of [2, 4]) assert.ok(h.laporan.includes(`\n  Penjualan!${n}: ${BARIS} - "Plafon Sap Uji" QTY 4 (No Invoice I-3)\n`), h.laporan);
    assert.ok(h.publik.includes("\nSales rows taken out of the count: 1\nSales rows NOT taken out: 2. Read the report.\n"), h.publik);
  });

  it("two whole notas and a part of a third are three pasted notas: the load stops", async () => {
    const satu = [jl(H1, "16:00", "I-1", "Plafon Sap Uji", 1), jl(H1, "16:10", "I-2", "Plafon Sap Uji", 1)];
    const h = await wadah(H(), jual(a, b, ...satu, ...satu, a));
    berhenti(h);
    assert.ok(h.laporan.includes("\n  Penjualan: ada 3 nota yang semua atau sebagian barisnya muncul dua kali atau lebih: kelihatannya beberapa ekspor tertempel menjadi satu. "), h.laporan);
    assert.match(h.laporan, /\n {2}Penjualan!8: baris ini ada 2 kali/);
  });

  it("a row without a No Invoice that is there twice (3 sold): listed, 20 - 0 = 20, never 20 - 6 = 14", async () => {
    const t = jl(H1, "16:00", null, "Plafon Sap Uji", 3);
    const h = await coba(H(), jual(t, t));
    assert.deepEqual(hasil(h, "SAP-A"), [20, 0, 20]);
    assert.ok(h.publik.includes("\nSales rows NOT taken out: 2. Read the report.\n"), h.publik);
  });
});

describe("[rev 3.56] sales rows above the heading row", () => {
  // 3 SAP-C sold at 16:00 stand in row 1, above the heading: 10 - 3 = 7 is right, 10 was loaded.
  it("a sale there stops the run and is named", async () => {
    const f = buku([{ nama: "Sheet1", baris: [jl(H1, "16:00", "INV-2", "Lis Sap Uji", 3), JUDUL, jl(H1, "16:30", "INV-3", "Plafon Sap Uji", 1)] }]);
    const h = await wadah(buku([lembar("Hitung", ["SAP-A", 10, "15:00"], ["SAP-C", 10, "15:00"])]), f);
    berhenti(h);
    assert.ok(h.laporan.includes("\n  Penjualan!1: baris penjualan ini ada di atas baris judul, jadi tidak dibaca (mungkin lembarnya diurutkan bersama judulnya, atau baris baru ditempel di atasnya). Ekspor lagi Laporan Penjualan untuk seluruh periodenya dari Toqoo sebagai SATU berkas dengan satu lembar; jangan menempelkan beberapa ekspor menjadi satu\n"), h.laporan);
  });
});

describe("[rev 3.56] hidden sheets of the count file", () => {
  const SATU = lembar("Hitung", ["SAP-A", 10, "15:00"]);
  const TERSEMBUNYI = (n) => `\nHidden sheets of hitung.xlsx that were NOT read: ${n}${n > 0 ? ". Read the report." : ""}\n`;

  it("one that holds a count under another name stops the run: 7 SAP-B would be missing", async () => {
    for (const status of ["hidden", "veryHidden"]) {
      const h = await wadah(buku([SATU, lembar("Rak 3", ["SAP-B", 7, "15:00"])], { sembunyi: { "Rak 3": status } }), jual(LAIN));
      berhenti(h);
      assert.ok(h.laporan.includes('\n  Rak 3: lembar ini tersembunyi (hidden) dan punya judul "Kode barang" dan "Qty", tetapi tidak dibaca. Bila isinya hitungan, tampilkan lembar itu (Unhide) dan ganti namanya supaya diawali "Hitung"; bila bukan, hapus lembar itu\n'), h.laporan);
      assert.ok(h.publik.includes(TERSEMBUNYI(1)), h.publik);
    }
  });

  it("another one with content is named in the report and counted in public; an empty one is not; the visible count is its own", async () => {
    const h = await coba(buku([SATU, { nama: "Harga Zamrud", baris: [["x"]] }, { nama: "Kosong", baris: [[null, "  "]] }, { nama: "Catatan", baris: [["y"]] }], { sembunyi: { "Harga Zamrud": "hidden", Kosong: "hidden" } }), jual(LAIN));
    assert.equal(h.kode, 0, h.laporan);
    assert.ok(h.laporan.includes(`\nLembar terlihat yang TIDAK dibaca: "Catatan"\n${saldo.AWALAN_LEMBAR_TIDAK_DIBACA}1\nLembar tersembunyi yang berisi dan TIDAK dibaca: "Harga Zamrud"\n${saldo.AWALAN_LEMBAR_TERSEMBUNYI}1\n`), h.laporan);
    assert.ok(h.publik.includes(`\nVisible sheets of hitung.xlsx that were NOT read: 1. Read the report.${TERSEMBUNYI(1)}`), h.publik);
    const satu = await coba(buku([SATU]), jual(LAIN));
    assert.ok(satu.publik.includes(TERSEMBUNYI(0)), satu.publik);
    assert.doesNotMatch(satu.laporan, /Lembar tersembunyi yang berisi/);
  });
});

describe("[rev 3.56] a late sheet that holds items which already have opening stock", () => {
  const SUDAH = (n) => `\nItems of this file that already have opening stock: ${n}${n > 0 ? ". Read the report." : ""}\n`;
  const PERTAMA = lembar("Hitung", ["SAP-A", 10, "15:00"], ["SAP-B", 7, "15:00"]);
  const SUSULAN = lembar("Hitung 2", ["SAP-C", 5, "16:00"]);
  const T = ["--muat", "--stok-tambahan"];
  let s;
  before(async () => {
    s = await salinDb(db, "dua_arti_susulan");
    const h = await wadah(buku([PERTAMA]), null, { url: s.url });
    assert.deepEqual([h.kode, h.buku], [0, { batch: 1, "SAP-A": 10, "SAP-B": 7 }], h.laporan);
    assert.doesNotMatch(h.publik, /Items of this file/); // a first load asks nothing of the kind
  });
  after(async () => {
    await s?.hapus();
  });

  // On the shelf: 10, 7 and the late 5. The whole workbook on top would give 20, 14 and 5.
  it("the late sheet added to the first workbook: nothing is loaded; the report gives both quantities and the two ways out", async () => {
    const h = await wadah(buku([PERTAMA, SUSULAN]), null, { lain: T, url: s.url });
    assert.deepEqual(h.buku, { batch: 1, "SAP-A": 10, "SAP-B": 7 }, `exit ${h.kode}: the first count was loaded again`);
    assert.equal(h.kode, 1);
    assert.ok(h.publik.includes(SUDAH(2)) && h.publik.includes("\nResult: MASALAH or refused\n"), h.publik);
    assert.ok(h.laporan.includes(`\nBarang di berkas ini yang sudah punya stok awal (2):\n  SAP-A: sudah dimuat 10, di berkas ini 10\n  SAP-B: sudah dimuat 7, di berkas ini 7\n${saldo.AWALAN_SUDAH_PUNYA_STOK}2\n`), h.laporan);
    assert.ok(h.laporan.includes('\n  Stok awal: 2 barang di berkas ini sudah punya stok awal di toko CV (daftarnya di atas): memuatnya menambahkan jumlah di berkas ini di atas yang sudah dimuat. Lembar susulan hanya berisi baris yang BELUM dimuat: tulis baris itu saja di berkas baru, lalu muat berkas itu. Bila barangnya memang ditemukan lagi di tempat lain dan jumlahnya harus ditambahkan, jalankan lagi dengan --tambah-barang-sama (di GitHub: centang juga kotak "the late sheet holds items that were loaded before")\n'), h.laporan);
  });

  it("also when the item is counted 0 there (a correction, or nothing on the second shelf?)", async () => {
    const h = await coba(buku([lembar("Hitung 2", ["SAP-A", 0, null], ["SAP-C", 5, null])]), null, { lain: ["--stok-tambahan"], url: s.url });
    assert.equal(h.kode, 1);
    assert.ok(h.publik.includes(SUDAH(1)), h.publik);
    assert.match(h.laporan, /\n {2}SAP-A: sudah dimuat 10, di berkas ini 0\n/);
  });

  it("only the rows not loaded yet: loaded without a question; then more of an item, with the box: 10 + 3 = 13", async () => {
    const h = await wadah(buku([SUSULAN]), null, { lain: T, url: s.url });
    assert.deepEqual([h.kode, h.buku], [0, { batch: 2, "SAP-A": 10, "SAP-B": 7, "SAP-C": 5 }], h.laporan);
    assert.ok(h.publik.includes(SUDAH(0)), h.publik);
    const lagi = await wadah(buku([lembar("Hitung 3", ["SAP-A", 3, null])]), null, { lain: [...T, "--tambah-barang-sama"], url: s.url });
    assert.deepEqual([lagi.kode, lagi.buku], [0, { batch: 3, "SAP-A": 13, "SAP-B": 7, "SAP-C": 5 }], lagi.laporan);
    assert.ok(lagi.publik.includes(SUDAH(1)), lagi.publik);
    assert.match(lagi.laporan, /\n {2}SAP-A: sudah dimuat 10, di berkas ini 3\n/);
  });

  it("the box alone is refused, by the wrapper and by the load tool: it goes with --stok-tambahan", async () => {
    const h = await wadah(buku([SUSULAN]), null, { lain: ["--tambah-barang-sama"], url: s.url });
    assert.equal(h.kode, 1);
    assert.match(h.publik, /^Refused or stopped: --tambah-barang-sama goes with --stok-tambahan only\n$/);
    assert.match(jalankanAlat("tools/muat-saldo-awal.mjs", ["stok", "--toko", "CV", "--hitung", barang, "--barang", barang, "--tambah-barang-sama"]).galat, /--tambah-barang-sama goes with --stok-tambahan only/);
  });

  it("the report names the box by the words it has in the manual job", () => {
    const alur = YAML.parse(fs.readFileSync(path.join(AKAR, ".github", "workflows", "muat-saldo-awal.yml"), "utf8"));
    const kotak = alur.on.workflow_dispatch.inputs.tambah_barang_sama;
    assert.deepEqual([kotak?.type, kotak?.default], ["boolean", false]);
    assert.ok(kotak.description.includes("the late sheet holds items that were loaded before, found in a second place: add this quantity to them"), kotak.description);
  });
});

describe("[rev 3.56] a cell or a sheet name with line breaks that imitates the tool's own lines", () => {
  it("the load is in the books, exit 0, and the public counts are the true ones", async () => {
    const nama = `Barang asing\n${saldo.TANDA_TANPA_BARIS}\n${saldo.TANDA_DAFTAR_TIDAK_COCOK}\r\n${saldo.AWALAN_BARIS_TIDAK_DIMUAT}77\n${saldo.AWALAN_PENJUALAN_DIKURANGI}66\nx`;
    const h = await wadah(buku([lembar("Hitung", ["SAP-A", 10, "15:00"]), { nama: `Zamrud\n${saldo.AWALAN_LEMBAR_TIDAK_DIBACA}55\ny`, baris: [["x"]] }]), jual(LAIN, jl(H1, "16:00", "INV-2", nama, 1)));
    assert.deepEqual([h.kode, h.buku], [0, { batch: 1, "SAP-A": 10 }], h.publik);
    assert.ok(h.publik.includes("\nVisible sheets of hitung.xlsx that were NOT read: 1. Read the report.\n"), h.publik);
    assert.ok(h.publik.includes("\nSales rows taken out of the count: 0\n"), h.publik);
    assert.doesNotMatch(h.publik, /NOTHING|77|66|55|Daftar baris|in any store/);
    assert.ok(h.laporan.includes(`"Barang asing ${saldo.TANDA_TANPA_BARIS} ${saldo.TANDA_DAFTAR_TIDAK_COCOK} `), h.laporan);
  });

  it("the report writer keeps every text on its one line: a run of control signs or line separators becomes one space", () => {
    const l = new saldo.Laporan();
    l.tulis("  a\r\n\tb\u0085c\u2028d\u2029e\u0000f  g");
    l.tulis();
    assert.equal(l.toString(), "  a b c d e f  g\n");
  });
});
