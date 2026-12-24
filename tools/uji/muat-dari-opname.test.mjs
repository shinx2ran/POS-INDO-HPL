// tools/muat-saldo-awal.mjs stok --dari-opname (spec 4.9 "Opening count through the opening-load Excel" and
// "Count-day sales", decisions 137, 153, 154, 250-252): the CLI as a child process against a local test database
// with invented stores, items, Toqoo names and Toqoo exports built in code (tools/uji/saldo-bantu.mjs). The
// approved opening counts are made through the real actions (mulai_opname ... setujui_opname) at fixed times.
// Every figure is worked out by hand in the comments.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import { PEMILIK_UJI, bukaKlien, folderSementara, jalankanAlat, jalankanAlatAsync, siapkanServer } from "./bantu.mjs";
import { HEADER_HITUNG, TOKO_ID, UID, berkasBarang, berkasHitung, buatXlsx, dbDunia, serial, tulisBerkas } from "./saldo-bantu.mjs";

const D = "2026-11-27"; // the count day (WIB)
const HEX = (s) => crypto.createHash("sha256").update(s).digest("hex");
/** An instant from a WIB wall-clock time on day `tgl`, as ISO text in UTC. */
const WIB = (jam, tgl = D) => new Date(`${tgl}T${jam.length === 5 ? `${jam}:00` : jam}+07:00`).toISOString();

/** An action through the practice entry point at a fixed time, as `uid`; throws unless ok. */
async function aksi(k, uid, toko, nama, muatan, waktu) {
  const r = await k.query("SELECT _jalankan_aksi_pada($1::timestamptz, $2, $3, $4::uuid, $5::uuid, $6::jsonb) AS j",
    [waktu, nama, uid, toko, crypto.randomUUID(), JSON.stringify(muatan)]);
  const j = r.rows[0].j;
  if (!j.ok) throw new Error(`${nama}: ${j.kode} ${JSON.stringify(j.rincian)}`);
  return j;
}

/** New items with Toqoo IDs and names: [store, kode, satuanDasar, [[satuan, isi], ...], namaToqoo | null]. */
async function barangToqoo(k, daftar) {
  for (const [toko, kode, dasar, satuan, nama] of daftar) {
    await aksi(k, UID, TOKO_ID[toko], "simpan_barang", { versi: 1, barang: { id: null, kode, nama: `Barang ${kode}`, kategori: "Uji", satuan_dasar: dasar },
      satuan: satuan.map(([s, isi]) => ({ id: null, satuan: s, isi })), kode_toqoo: nama ? [`TQ-${kode}`] : [] }, WIB("05:00", "2026-11-20"));
  }
  for (const toko of ["CV", "TOKO2"]) {
    const toqoo = daftar.filter((d) => d[0] === toko && d[4]).map((d, i) => ({ baris: i + 2, kode_toqoo: `TQ-${d[1]}`, nama_toqoo: d[4] }));
    if (toqoo.length) await aksi(k, UID, TOKO_ID[toko], "impor_barang", { versi: 1, batch_impor: `uji-toqoo-${toko}`, toqoo }, WIB("05:10", "2026-11-20"));
  }
}

/** The ids of an item and of one of its units. */
async function idBarang(k, kode, satuan) {
  const r = await k.query("SELECT b.id AS barang, s.id AS sj FROM barang b JOIN satuan_jual s ON s.barang_id = b.id WHERE b.kode = $1 AND s.satuan = $2", [kode, satuan]);
  return r.rows[0];
}

/**
 * An opening count ('awal') of one area through one link: rows [[kode, satuan, qty, diketik_pada (ISO)], ...], sent at `kirim`.
 * `sampai`: 'dibuka' (left open), 'dibatalkan', or 'disetujui' (closed and approved). Returns the stok_opname id.
 */
async function hitunganAwal(k, toko, judul, baris, { mulai, kirim, sampai = "disetujui", area = ["Rak"] }) {
  const op = (await aksi(k, UID, TOKO_ID[toko], "mulai_opname", { versi: 1, jenis: "awal", lengkap: false, area, judul, catatan: null }, mulai))
    .data.stok_opname.id;
  if (sampai === "dibatalkan") {
    await aksi(k, UID, TOKO_ID[toko], "batalkan_opname", { versi: 1, stok_opname_id: op, alasan: "Salah mulai" }, kirim);
    return op;
  }
  const l = (await aksi(k, UID, TOKO_ID[toko], "buat_tautan_hitung", { versi: 1, stok_opname_id: op, nama_penghitung: "Penghitung Uji", area,
    hitung_ulang: false, ikat_ponsel: false, kode_hash: HEX(`kode-${op}`), berlaku_sampai: null }, mulai)).data.tautan_hitung.id;
  const rows = [];
  for (const [kode, satuan, qty, ketik, tempat = "Rak"] of baris) {
    const id = await idBarang(k, kode, satuan);
    rows.push({ barang_id: id.barang, satuan_jual_id: id.sj, qty, area: tempat, diketik_pada: ketik });
  }
  await aksi(k, `tautan:${l}`, TOKO_ID[toko], "kirim_hitung", { versi: 1, tautan_hitung_id: l, perangkat_hash: HEX("ponsel-uji"), waktu_kirim_ponsel: kirim, baris: rows }, kirim);
  if (sampai === "dibuka") return op;
  await aksi(k, UID, TOKO_ID[toko], "tutup_hitung_opname", { versi: 1, stok_opname_id: op, buka_lagi: false }, kirim);
  await aksi(k, UID, TOKO_ID[toko], "setujui_opname", { versi: 1, stok_opname_id: op, tidak_dihitung: [], catatan: null }, kirim);
  return op;
}

// ---- Toqoo's exports, invented (columns as spec 4.9 lists them) ----
const KOLOM_PENJUALAN = ["Tgl Input", "Tgl Transaksi", "No Invoice", "Nama Penerima", "Alamat Penerima", "Nama Alias", "Nama Pelanggan", "Tipe Pelanggan",
  "Nama SKU", "Harga Jual", "QTY", "Gross Price", "Total Diskon/SKU", "Net Price", "Grand Diskon/Inv", "Total Biaya Tambahan/Inv", "Total Price/Inv",
  "Kode Retur/Inv", "Nama Sales", "Input By", "Merchant", "Cabang", "Faktur Pajak"];
/** A date-time as Excel stores it (a serial with the time as its fraction). */
const serialWaktu = (tgl, jam) => {
  const [h, m, s = "0"] = jam.split(":");
  return serial(tgl) + (Number(h) * 3600 + Number(m) * 60 + Number(s)) / 86_400;
};
/** Laporan Penjualan: a title row, a blank row, the headings on row 3, the lines from row 4. Line: { input, trx, inv, nama, qty, retur }. */
function laporanPenjualan(lines) {
  const baris = lines.map((x) => {
    const r = Array(KOLOM_PENJUALAN.length).fill(null);
    [r[0], r[1], r[2], r[8], r[10], r[17]] = [x.input, x.trx, x.inv ?? null, x.nama, x.qty ?? null, x.retur ?? null];
    r[6] = "Pelanggan Umum Uji";
    return r;
  });
  return buatXlsx([{ nama: "Sheet1", baris: [["Laporan Penjualan (uji)"], [], KOLOM_PENJUALAN, ...baris] }]);
}
/** Laporan Stok Aktual: [[nama, satuan, kode of the item with that Toqoo ID], ...] from row 2. */
const laporanStok = (rows) => buatXlsx([{ nama: "Sheet1", baris: [["ID/Kode SKU", "Nama SKU", "Satuan", "Stok"], ...rows.map(([n, s, kode]) => [`TQ-${kode}`, n, s, 99])] }]);

let db;
let k;
let dir;
const SAMBUNG = () => ["--url", db.url, "--peran", PEMILIK_UJI, "--lingkungan", "lokal"];
const muat = (args) => jalankanAlat("tools/muat-saldo-awal.mjs", ["stok", ...args, ...SAMBUNG()]);
const berkas = (nama, isi) => tulisBerkas(dir, nama, isi);
const TABEL = ["batch_saldo_awal", "lapisan_stok", "mutasi_stok", "permintaan_aksi", "log_audit"];
async function jejak(klien = k) {
  const r = await klien.query(TABEL.map((t) => `SELECT '${t}' AS t, count(*)::int AS n FROM ${t}`).join(" UNION ALL "));
  return Object.fromEntries(r.rows.map((x) => [x.t, x.n]));
}
const stokBarang = async (kode) => (await k.query(
  `SELECT l.qty_sisa::text AS qty, l.biaya_satuan::text AS biaya FROM lapisan_stok l JOIN barang b ON b.id = l.barang_id WHERE b.kode = $1`, [kode])).rows;

// The CV's items. Toqoo names: OPN-LEM's has a double space (matched normalised); OPN-AMB1 and OPN-AMB2 share one name.
const BARANG = [
  ["CV", "OPN-PLF", "batang", [["batang", "1"], ["dus", "15"]], "Plafon PVC Uji"],
  ["CV", "OPN-LEM", "kaleng", [["kaleng", "1"], ["dus", "12"]], "Lem  Kuning Uji"],
  ["CV", "OPN-EDG", "meter", [["meter", "1"], ["rol", "50"]], "Edging Uji"],
  ["CV", "OPN-SKR", "kotak", [["kotak", "1"]], "Sekrup Uji"],
  ["CV", "OPN-PAGI", "lembar", [["lembar", "1"]], "Stiker Pagi Uji"],
  ["CV", "OPN-AMB1", "buah", [["buah", "1"]], "Kuas Uji"],
  ["CV", "OPN-AMB2", "buah", [["buah", "1"]], "kuas uji"],
  ["CV", "OPN-NOL", "buah", [["buah", "1"]], "Paku Habis Uji"],
  ["CV", "OPN-LUAR", "buah", [["buah", "1"]], "Gergaji Uji"],
  ["TOKO2", "OPN-T2", "kaleng", [["kaleng", "1"]], "Cat Toko Dua Uji"],
];
// The count, WIB on D: OPN-PLF 2 dus = 30 batang at 10:00:00; OPN-PAGI at 06:30 (= 23:30 UTC the day before); the rest at 10:00.
const HITUNG = [
  ["OPN-PLF", "dus", "2", WIB("10:00:00")], ["OPN-LEM", "kaleng", "20", WIB("10:00")], ["OPN-EDG", "meter", "100", WIB("10:00")],
  ["OPN-SKR", "kotak", "10", WIB("10:00")], ["OPN-PAGI", "lembar", "5", WIB("06:30")], ["OPN-AMB1", "buah", "4", WIB("10:00")],
  ["OPN-AMB2", "buah", "4", WIB("10:00")], ["OPN-NOL", "buah", "2", WIB("10:00")],
];
// Harga modal: PLF dus 15 at 300,000 -> 20,000/batang; LEM dus 12 at 120,000 -> 10,000; EDG rol 50 at 1,000,000 -> 20,000/m;
// SKR 5,000; PAGI 7,000; AMB1 and AMB2 3,000; NOL 1,000.
const HARGA = [["OPN-PLF", "dus", 15, 300000], ["OPN-LEM", "dus", 12, 120000], ["OPN-EDG", "rol", 50, 1000000], ["OPN-SKR", "kotak", 1, 5000],
  ["OPN-PAGI", "lembar", 1, 7000], ["OPN-AMB1", "buah", 1, 3000], ["OPN-AMB2", "buah", 1, 3000], ["OPN-NOL", "buah", 1, 1000]];
// Laporan Stok Aktual: PLF in "btg" (map -> batang), LEM "Dus" (as written), EDG "pcs" (no unit of the item); SKR missing (one unit:
// base units anyway); the name of OPN-PLF also appears twice with the same unit (one Satuan).
const STOK = [["Plafon PVC Uji", "btg", "OPN-PLF"], ["plafon pvc  uji", "BTG", "OPN-PLF"], ["Lem Kuning Uji", "Dus", "OPN-LEM"], ["Edging Uji", "pcs", "OPN-EDG"], ["Stiker Pagi Uji", "lbr", "OPN-PAGI"]];
const D1 = "2026-11-28";
const D0 = "2026-11-26";
// The sales of D (Excel rows from 4). Hand-worked outcome:
//  4 PLF at 10:00:00, the count's own second  -> listed: same second as the count time (decision 254)
//  5 PLF at 10:00:01, 3 btg                   -> taken out 3 batang
//  6 PLF at 09:00                              -> before the count
//  7 LEM 14:00, 1 Dus (isi 12)                 -> taken out 12 kaleng
//  8 EDG 14:00, "pcs"                          -> listed: unit matches none of meter, rol
//  9 SKR 14:00, 4 (one unit, not in Stok Aktual) -> taken out 4
// 10 PAGI, text dates, 07:00 WIB               -> taken out 1 (its count day is D in WIB, though its UTC date is D-1)
// 11 Kuas Uji                                  -> listed: two items
// 12 Barang Hilang Uji                         -> listed: no item
// 13 Gergaji Uji (OPN-LUAR, not counted)       -> listed: not in this count
// 14 Cat Toko Dua Uji (TOKO2's item)           -> listed: no item of this store
// 15, 16 nota INV-R, Kode Retur/Inv on row 16 only -> both listed (retur nota)
// 17 PLF typed on D+1 for D                    -> listed: typed late
// 18 PLF of D-1                                -> another day, ignored
// 19 a total row without a Nama SKU            -> skipped
// Loaded: PLF 30-3 = 27, LEM 20-12 = 8, EDG 100, SKR 10-4 = 6, PAGI 5-1 = 4, AMB1 4, AMB2 4, NOL 2: 8 items, 155 units.
// Value: 27x20,000 + 8x10,000 + 100x20,000 + 6x5,000 + 4x7,000 + 4x3,000 + 4x3,000 + 2x1,000 = 540,000 + 80,000 + 2,000,000
//        + 30,000 + 28,000 + 12,000 + 12,000 + 2,000 = 2,704,000.
const JUAL = [
  { input: serialWaktu(D, "10:00:00"), trx: serial(D), inv: "INV-1", nama: "Plafon PVC Uji", qty: 5 },
  { input: `${D} 10:00:01`, trx: D, inv: "INV-2", nama: "plafon pvc uji", qty: 3 },
  { input: serialWaktu(D, "09:00"), trx: serial(D), inv: "INV-3", nama: "Plafon PVC Uji", qty: 1 },
  { input: serialWaktu(D, "14:00"), trx: serial(D), inv: "INV-4", nama: "Lem Kuning Uji", qty: 1 },
  { input: serialWaktu(D, "14:00"), trx: serial(D), inv: "INV-4", nama: "Edging Uji", qty: 2 },
  { input: serialWaktu(D, "14:00"), trx: serial(D), inv: "INV-4", nama: "Sekrup Uji", qty: 4 },
  { input: "27/11/2026 07:00", trx: "27/11/2026", inv: "INV-5", nama: " Stiker  Pagi Uji ", qty: "1" },
  { input: serialWaktu(D, "14:05"), trx: serial(D), inv: "INV-6", nama: "Kuas Uji", qty: 1 },
  { input: serialWaktu(D, "14:05"), trx: serial(D), inv: "INV-6", nama: "Barang Hilang Uji", qty: 1 },
  { input: serialWaktu(D, "14:05"), trx: serial(D), inv: "INV-6", nama: "Gergaji Uji", qty: 1 },
  { input: serialWaktu(D, "14:05"), trx: serial(D), inv: "INV-6", nama: "Cat Toko Dua Uji", qty: 1 },
  { input: serialWaktu(D, "15:00"), trx: serial(D), inv: "INV-R", nama: "Plafon PVC Uji", qty: 2 },
  { input: serialWaktu(D, "15:00"), trx: serial(D), inv: "INV-R", nama: "Sekrup Uji", qty: 1, retur: "RT-1" },
  { input: serialWaktu(D1, "08:00"), trx: serial(D), inv: "INV-7", nama: "Plafon PVC Uji", qty: 6 },
  { input: serialWaktu(D0, "15:00"), trx: serial(D0), inv: "INV-0", nama: "Plafon PVC Uji", qty: 9 },
  { input: null, trx: null, inv: null, nama: null, qty: 23 },
];

let opname;
let barang;
let penjualan;
let stokToqoo;
before(async () => {
  await siapkanServer();
  db = await dbDunia("opname");
  k = await bukaKlien(db.url);
  dir = folderSementara("opname");
  await barangToqoo(k, BARANG);
  opname = await hitunganAwal(k, "CV", "Hitung awal uji", HITUNG, { mulai: WIB("06:00"), kirim: WIB("11:00") });
  barang = berkas("barang.xlsx", berkasBarang(HARGA));
  penjualan = berkas("penjualan.xlsx", laporanPenjualan(JUAL));
  stokToqoo = berkas("stok-toqoo.xlsx", laporanStok(STOK));
});
after(async () => {
  await k?.end();
  await db?.hapus();
});

describe("--dari-opname: which counts are refused", () => {
  it("an unknown id, a malformed id, a count still open, a cancelled count: refused in Indonesian, nothing written", async () => {
    const awal = await jejak();
    const tidakAda = muat(["--toko", "CV", "--dari-opname", crypto.randomUUID(), "--barang", barang]);
    assert.equal(tidakAda.status, 1);
    assert.match(tidakAda.galat, /Hitungan [0-9a-f-]{36} tidak ada di database/);
    assert.match(muat(["--toko", "CV", "--dari-opname", "bukan-id", "--barang", barang]).galat, /bukan nomor hitungan/);
    // TOKO2 (no stock yet) gets an open count and a cancelled one
    const buka = await hitunganAwal(k, "TOKO2", "Belum selesai", [["OPN-T2", "kaleng", "3", WIB("09:10")]], { mulai: WIB("09:00"), kirim: WIB("09:20"), sampai: "dibuka" });
    const h1 = muat(["--toko", "TOKO2", "--dari-opname", buka, "--barang", barang]);
    assert.equal(h1.status, 1);
    assert.match(h1.galat, /"Belum selesai"\) masih dibuka, belum disetujui: hanya hitungan yang sudah disetujui pemilik yang dimuat/);
    await aksi(k, UID, TOKO_ID.TOKO2, "batalkan_opname", { versi: 1, stok_opname_id: buka, alasan: "Uji batal" }, WIB("09:30"));
    const h2 = muat(["--toko", "TOKO2", "--dari-opname", buka, "--barang", barang]);
    assert.equal(h2.status, 1);
    assert.match(h2.galat, /dibatalkan: hanya hitungan yang sudah disetujui/);
    const { permintaan_aksi: _p, log_audit: _l, ...stokSesudah } = await jejak(); // the count's own actions are logged; no stock is
    const { permintaan_aksi: _p0, log_audit: _l0, ...stokAwal } = awal;
    assert.deepEqual(stokSesudah, stokAwal);
  });

  it("an approved count of the other store is refused: one store's stock is never loaded into the other", async () => {
    const awal = await jejak();
    const h = muat(["--toko", "TOKO2", "--dari-opname", opname, "--barang", barang]);
    assert.equal(h.status, 1);
    assert.match(h.galat, /milik toko CV, bukan TOKO2: stok satu toko tidak dimuat ke toko lain/);
    assert.deepEqual(await jejak(), awal);
  });

  it("a count of jenis 'stok' is refused (TOKO2 loaded from its own approved count first, without sales files)", async () => {
    const op2 = await hitunganAwal(k, "TOKO2", "Hitung awal toko dua", [["OPN-T2", "kaleng", "7", WIB("09:40")]], { mulai: WIB("09:35"), kirim: WIB("09:50") });
    const b2 = berkas("barang-t2.xlsx", berkasBarang([["OPN-T2", "kaleng", 1, 25000]]));
    const h = muat(["--toko", "TOKO2", "--dari-opname", op2, "--barang", b2, "--nomor-batch", "T2-OPN-1", "--muat"]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /Penjualan hari hitung TIDAK dikurangi \(tanpa --penjualan dan --stok-toqoo\)/);
    assert.match(h.keluar, /\n {2}OPN-T2: 7\n/);
    assert.deepEqual(await stokBarang("OPN-T2"), [{ qty: "7.000", biaya: "25000" }]);
    const stok = (await aksi(k, UID, TOKO_ID.TOKO2, "mulai_opname", { versi: 1, jenis: "stok", lengkap: false, area: ["Rak"], judul: "Opname biasa", catatan: null },
      WIB("12:00", "2026-12-01"))).data.stok_opname.id;
    const s = muat(["--toko", "TOKO2", "--dari-opname", stok, "--barang", b2]);
    assert.equal(s.status, 1);
    assert.match(s.galat, /berjenis 'stok', bukan hitungan awal \('awal'\)/);
  });
});

describe("options of the count-day sales", () => {
  it("--penjualan without --stok-toqoo (or the other way) is refused; --hitung with them needs a valid --tanggal-hitung, which is for that only", () => {
    for (const lain of [["--penjualan", penjualan], ["--stok-toqoo", stokToqoo]]) {
      const h = muat(["--toko", "CV", "--dari-opname", opname, "--barang", barang, ...lain]);
      assert.equal(h.status, 1);
      assert.match(h.galat, /--penjualan and --stok-toqoo go together/);
    }
    const hitung = berkas("h-kertas.xlsx", berkasHitung([{ nama: "Hitung", baris: [["OPN-SKR", 1]] }]));
    const kertas = muat(["--toko", "CV", "--hitung", hitung, "--barang", barang, "--penjualan", penjualan, "--stok-toqoo", stokToqoo]);
    assert.equal(kertas.status, 1);
    assert.match(kertas.galat, /--hitung with --penjualan needs --tanggal-hitung YYYY-MM-DD/);
    assert.match(muat(["--toko", "CV", "--hitung", hitung, "--barang", barang, "--penjualan", penjualan, "--stok-toqoo", stokToqoo, "--tanggal-hitung", "2026-11-31"]).galat,
      /--tanggal-hitung must be a date/);
    assert.match(muat(["--toko", "CV", "--dari-opname", opname, "--barang", barang, "--penjualan", penjualan, "--stok-toqoo", stokToqoo, "--tanggal-hitung", D]).galat,
      /--tanggal-hitung goes with --hitung and --penjualan/);
    assert.match(muat(["--toko", "CV", "--hitung", hitung, "--barang", barang, "--tanggal-hitung", D]).galat, /--tanggal-hitung goes with/);
    assert.match(muat(["--toko", "CV", "--hitung", hitung, "--dari-opname", opname, "--barang", barang]).galat, /either --hitung .* or --dari-opname/);
  });

  it("a file that is not the Toqoo report is refused by its headings", () => {
    const h = muat(["--toko", "CV", "--dari-opname", opname, "--barang", barang, "--penjualan", stokToqoo, "--stok-toqoo", stokToqoo]);
    assert.equal(h.status, 1);
    assert.match(h.galat, /bukan Laporan Penjualan Toqoo/);
  });
});

describe("--dari-opname with the count-day sales: the dry run", () => {
  let h;
  let awal;
  before(async () => {
    awal = await jejak();
    h = muat(["--toko", "CV", "--dari-opname", opname, "--barang", barang, "--penjualan", penjualan, "--stok-toqoo", stokToqoo, "--coba", "--nomor-batch", "CV-OPN-1"]);
  });

  it("prints per item counted - sold after counting = loaded, with the sales rows taken out; totals; nothing written", async () => {
    assert.equal(h.status, 0, h.semua);
    const t = h.keluar;
    assert.match(t, /Barang di hitungan: 8/);
    assert.match(t, /OPN-PLF: 30 - 3 = 27 {3}\(Penjualan!5\)/);
    assert.match(t, /OPN-LEM: 20 - 12 = 8 {3}\(Penjualan!7\)/);
    assert.match(t, /OPN-EDG: 100 - 0 = 100\n/);
    assert.match(t, /OPN-SKR: 10 - 4 = 6 {3}\(Penjualan!9\)/);
    assert.match(t, /OPN-AMB1: 4 - 0 = 4\n/);
    assert.match(t, /Penjualan hari hitung \(2026-11-27\): 4 baris dikurangi; 1 baris terjual sebelum barangnya dihitung \(tidak dikurangi\); 1 baris hari lain \(diabaikan\)/);
    assert.match(t, /Barang yang akan dimuat: 8 .*Jumlah total \(satuan dasar\): 155/);
    assert.match(t, /Rp 2\.704\.000/);
    assert.match(t, /akan menerima batch CV-OPN-1: 8 baris, total nilai Rp 2\.704\.000, total jumlah 155/);
    assert.deepEqual(await jejak(), awal);
  });

  it("the time boundary: a line typed in the count's own second is listed (decision 254), one a second later is taken out", () => {
    assert.match(h.keluar, /Penjualan!4: sama detik dengan jam hitung \(2026-11-27 10:00:00\) - "Plafon PVC Uji" QTY 5/);
    assert.match(h.keluar, /OPN-PLF: 30 - 3 = 27 {3}\(Penjualan!5\)\n/); // only row 5 (10:00:01)
  });

  it("a count day with no line in Laporan Penjualan is named as a warning; the run goes on", () => {
    assert.doesNotMatch(h.keluar, /Tidak ada baris penjualan untuk/);
    const lain = berkas("penjualan-hari-lain.xlsx", laporanPenjualan([JUAL[14]])); // only the D-1 line
    const w = muat(["--toko", "CV", "--dari-opname", opname, "--barang", barang, "--penjualan", lain, "--stok-toqoo", stokToqoo, "--coba"]);
    assert.equal(w.status, 0, w.semua);
    assert.match(w.keluar, /Tidak ada baris penjualan untuk 2026-11-27: apakah ekspor mencakup hari itu\?/);
    assert.match(w.keluar, /OPN-PLF: 30 - 0 = 30\n/);
  });

  it("the WIB day: an item counted at 06:30 WIB (23:30 UTC the day before) has D as its count day", () => {
    assert.match(h.keluar, /OPN-PAGI: 5 - 1 = 4 {3}\(Penjualan!10\)/);
  });

  it("lists every line not taken out with its Excel row and the reason: units, names, other store, not counted, retur, typed late", () => {
    const t = h.keluar;
    assert.match(t, /Baris penjualan yang TIDAK dikurangi \(9\); periksa hitungan barangnya dengan tangan:/);
    assert.match(t, /Penjualan!8: Satuan "pcs" \(Laporan Stok Aktual\) tidak cocok dengan satuan barang OPN-EDG \(meter, rol\) - "Edging Uji" QTY 2/);
    assert.match(t, /Penjualan!11: Nama SKU cocok dengan lebih dari satu barang \(OPN-AMB1, OPN-AMB2\)/);
    assert.match(t, /Penjualan!12: Nama SKU tidak cocok dengan barang mana pun di toko ini - "Barang Hilang Uji"/);
    assert.match(t, /Penjualan!13: barang OPN-LUAR tidak ada di hitungan ini/);
    assert.match(t, /Penjualan!14: Nama SKU tidak cocok dengan barang mana pun di toko ini - "Cat Toko Dua Uji"/);
    assert.match(t, /Penjualan!15: nota dengan Kode Retur\/Inv "RT-1" - "Plafon PVC Uji" QTY 2 \(No Invoice INV-R\)/);
    assert.match(t, /Penjualan!16: nota dengan Kode Retur\/Inv "RT-1" - "Sekrup Uji" QTY 1/);
    assert.match(t, /Penjualan!17: diinput belakangan \(Tgl Transaksi 2026-11-27, Tgl Input 2026-11-28 08:00:00\)/);
    assert.doesNotMatch(t, /Penjualan!(6|18|19):/);
  });
});

describe("--dari-opname: stops", () => {
  it("count-day stock below 0 stops the run and lists the rows; nothing is clamped or written", async () => {
    const awal = await jejak();
    // OPN-NOL counted 2 at 10:00; 1 + 2 sold after: 3 > 2
    const p = berkas("penjualan-minus.xlsx", laporanPenjualan([
      { input: serialWaktu(D, "12:00"), trx: serial(D), inv: "INV-9", nama: "Paku Habis Uji", qty: 1 },
      { input: serialWaktu(D, "13:00"), trx: serial(D), inv: "INV-10", nama: "Paku Habis Uji", qty: 2 },
    ]));
    const h = muat(["--toko", "CV", "--dari-opname", opname, "--barang", barang, "--penjualan", p, "--stok-toqoo", stokToqoo, "--muat"]);
    assert.equal(h.status, 1);
    assert.match(h.keluar, /OPN-NOL: 2 - 3 = di bawah 0 \(lihat MASALAH\)/);
    assert.match(h.keluar, /Penjualan: "OPN-NOL" dihitung 2 tetapi terjual 3 setelah dihitung \(Penjualan!4, Penjualan!5\): stok jadi di bawah 0/);
    assert.match(h.keluar, /Tidak ada panggilan ke database untuk memuat/);
    assert.deepEqual(await jejak(), awal);
  });

  it("sold to exactly 0: the item is not loaded and is listed as sold out", () => {
    const p = berkas("penjualan-habis.xlsx", laporanPenjualan([{ input: serialWaktu(D, "12:00"), trx: serial(D), inv: "INV-11", nama: "Paku Habis Uji", qty: 2 }]));
    const h = muat(["--toko", "CV", "--dari-opname", opname, "--barang", barang, "--penjualan", p, "--stok-toqoo", stokToqoo]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /Habis terjual setelah dihitung, tidak dimuat \(1\): OPN-NOL/);
  });

  it("an unreadable Tgl Input, Tgl Transaksi or QTY, or a Tgl Input without a time, stops the run with its row", async () => {
    const awal = await jejak();
    const p = berkas("penjualan-rusak.xlsx", laporanPenjualan([
      { input: "kemarin sore", trx: serial(D), inv: "INV-12", nama: "Sekrup Uji", qty: 1 },
      { input: serialWaktu(D, "12:00"), trx: serial(D), inv: "INV-13", nama: "Sekrup Uji", qty: "dua" },
      { input: serial(D), trx: serial(D), inv: "INV-14", nama: "Sekrup Uji", qty: 1 }, // a date with no time: not taken as midnight
      { input: serialWaktu(D, "12:00"), trx: "31-31-2026", inv: "INV-15", nama: "Sekrup Uji", qty: 1 },
    ]));
    const h = muat(["--toko", "CV", "--dari-opname", opname, "--barang", barang, "--penjualan", p, "--stok-toqoo", stokToqoo]);
    assert.equal(h.status, 1);
    assert.match(h.keluar, /Penjualan!4: Tgl Input "kemarin sore" tidak terbaca sebagai tanggal dan jam/);
    assert.match(h.keluar, /Penjualan!5: QTY "dua" untuk "Sekrup Uji": bukan angka/);
    assert.match(h.keluar, /Penjualan!6: Tgl Input "\d+" tidak terbaca sebagai tanggal dan jam/);
    assert.match(h.keluar, /Penjualan!7: Tgl Transaksi "31-31-2026" tidak terbaca sebagai tanggal/);
    assert.deepEqual(await jejak(), awal);
  });

  it("an item with stock and no Harga modal stops the run", () => {
    const b = berkas("barang-kurang.xlsx", berkasBarang(HARGA.filter((x) => x[0] !== "OPN-SKR")));
    const h = muat(["--toko", "CV", "--dari-opname", opname, "--barang", b, "--penjualan", penjualan, "--stok-toqoo", stokToqoo]);
    assert.equal(h.status, 1);
    assert.match(h.keluar, /"OPN-SKR" dihitung 10 tetapi tidak punya Harga modal/);
  });
});

/** A count file whose sheets carry a Jam column: rows [kode, qty, jam] (jam: text, an Excel time, a number, or null). */
const hitungBerjam = (lembar) => buatXlsx(lembar.map((l) => ({ nama: l.nama, baris: [HEADER_HITUNG, ...l.baris.map(([kd, q, j]) => [kd, null, q, j ?? null])] })));
// Sales for the several-times rule (rows from 4). OPN-SKR counted 4 at 09:00 and 6 at 13:30 (10, latest 13:30):
//  4 SKR 08:59        -> before the first count
//  5 SKR 11:00        -> listed: between the two count times
//  6 SKR 13:30:00     -> listed: same minute (paper) or second (link) as the latest time (decision 254)
//  7 SKR 13:31:00, 2  -> taken out 2
//  8 PLF 10:01:00, 1 btg  -> taken out 1 (counted at 10:00)
//  9 LEM 10:15:00, 1 Dus  -> listed: same minute as its Jam 10.15
// 10 LEM 10:16, 1 Dus     -> taken out 12
// 11 SKR 09:00:30          -> paper: same minute as the earliest Jam 09:00, listed; link (to the second): between, listed
// SKR 10 - 2 = 8; PLF 30 - 1 = 29; LEM 20 - 12 = 8.
const JUAL_JAM = [
  { input: serialWaktu(D, "08:59"), trx: serial(D), inv: "J-1", nama: "Sekrup Uji", qty: 1 },
  { input: serialWaktu(D, "11:00"), trx: serial(D), inv: "J-2", nama: "Sekrup Uji", qty: 1 },
  { input: `${D} 13:30:00`, trx: D, inv: "J-3", nama: "Sekrup Uji", qty: 1 },
  { input: `${D} 13:31:00`, trx: D, inv: "J-4", nama: "Sekrup Uji", qty: 2 },
  { input: `${D} 10:01:00`, trx: D, inv: "J-5", nama: "Plafon PVC Uji", qty: 1 },
  { input: serialWaktu(D, "10:15"), trx: serial(D), inv: "J-6", nama: "Lem Kuning Uji", qty: 1 },
  { input: serialWaktu(D, "10:16"), trx: serial(D), inv: "J-7", nama: "Lem Kuning Uji", qty: 1 },
  { input: `${D} 09:00:30`, trx: D, inv: "J-8", nama: "Sekrup Uji", qty: 1 },
];

describe("--hitung with the count-day sales: each row's Jam on --tanggal-hitung (decision 253)", () => {
  let jual;
  before(() => {
    jual = berkas("penjualan-jam.xlsx", laporanPenjualan(JUAL_JAM));
  });

  it("an item counted on several rows: sales after the latest Jam are taken out, sales between the Jams are listed, never taken out", async () => {
    const awal = await jejak();
    const hitung = berkas("h-jam.xlsx", hitungBerjam([
      // Jam as text HH:MM, text HH.MM, an Excel time (10:00) and a number typed HH.MM (10.15)
      { nama: "Hitung", baris: [["OPN-SKR", 4, "09:00"], ["OPN-PLF", 30, 10 / 24], ["OPN-LEM", 20, 10.15], ["OPN-EDG", 0, null]] },
      { nama: "Hitung gudang", baris: [["OPN-SKR", 6, "13.30"]] },
    ]));
    const b = berkas("barang-jam.xlsx", berkasBarang(HARGA.filter((x) => ["OPN-SKR", "OPN-PLF", "OPN-LEM", "OPN-EDG"].includes(x[0]))));
    const h = muat(["--toko", "CV", "--hitung", hitung, "--barang", b, "--penjualan", jual, "--stok-toqoo", stokToqoo, "--tanggal-hitung", D]);
    assert.equal(h.status, 0, h.semua);
    const t = h.keluar;
    assert.match(t, /Hari hitung: 2026-11-27; jam hitung tiap baris dari kolom Jam/);
    assert.match(t, /OPN-SKR: 10 - 2 = 8 [a-z]+ {3}\(Penjualan!7\)\n/);
    assert.match(t, /OPN-PLF: 30 - 1 = 29 [a-z]+ {3}\(Penjualan!8\)\n/);
    assert.match(t, /OPN-LEM: 20 - 12 = 8 [a-z]+ {3}\(Penjualan!10\)\n/);
    assert.match(t, /Penjualan!5: antara dua jam hitung \(2026-11-27 09:00 dan 2026-11-27 13:30\) - "Sekrup Uji" QTY 1/);
    assert.match(t, /Penjualan!6: sama menit dengan jam hitung \(2026-11-27 13:30\)/);
    assert.match(t, /Penjualan!9: sama menit dengan jam hitung \(2026-11-27 10:15\)/);
    assert.match(t, /Penjualan!11: sama menit dengan jam hitung \(2026-11-27 09:00\)/); // the earliest Jam
    assert.match(t, /3 baris dikurangi; 1 baris terjual sebelum barangnya dihitung/); // row 4
    assert.doesNotMatch(t, /Penjualan!4:/);
    assert.deepEqual(await jejak(), awal);
  });

  it("a row with stock and no Jam, or a Jam that cannot be read, stops the run with its row; a row counted 0 needs none", async () => {
    const awal = await jejak();
    const hitung = berkas("h-jam-salah.xlsx", hitungBerjam([{ nama: "Hitung", baris: [
      ["OPN-SKR", 4, null], ["OPN-PLF", 30, "jam sepuluh"], ["OPN-LEM", 20, 10.5], ["OPN-EDG", 0, null], ["OPN-PAGI", 5, "24:00"]] }]));
    const h = muat(["--toko", "CV", "--hitung", hitung, "--barang", barang, "--penjualan", jual, "--stok-toqoo", stokToqoo, "--tanggal-hitung", D]);
    assert.equal(h.status, 1);
    const t = h.keluar;
    assert.match(t, /Hitung!2: Jam kosong untuk "OPN-SKR": dengan --penjualan setiap baris yang berisi stok perlu jam hitungnya/);
    assert.match(t, /Hitung!3: Jam "jam sepuluh" untuk "OPN-PLF": bukan jam/);
    assert.match(t, /Hitung!4: Jam "10.5" untuk "OPN-LEM": tidak jelas/);
    assert.doesNotMatch(t, /Hitung!5:/);
    assert.match(t, /Hitung!6: Jam "24:00" untuk "OPN-PAGI": bukan jam/);
    assert.match(t, /Tidak ada panggilan ke database untuk memuat/);
    assert.deepEqual(await jejak(), awal);
  });

  it("without --penjualan the Jam column is optional and not read: a file without it, or with anything in it, still loads", () => {
    const tanpa = berkas("h-tanpa-jam.xlsx", buatXlsx([{ nama: "Hitung", baris: [["Kode barang", "Qty"], ["OPN-SKR", 3]] }]));
    const isi = berkas("h-jam-asal.xlsx", hitungBerjam([{ nama: "Hitung", baris: [["OPN-SKR", 3, "kapan saja"]] }]));
    for (const f of [tanpa, isi]) {
      const h = muat(["--toko", "CV", "--hitung", f, "--barang", barang]);
      assert.equal(h.status, 0, h.semua);
      assert.match(h.keluar, /akan menerima batch/);
    }
  });
});

describe("--dari-opname: an item counted at several times (two areas)", () => {
  it("HasilHitungAwal holds the latest time only; the earliest comes from the count's effective rows; between them: listed", async () => {
    const op = await hitunganAwal(k, "CV", "Hitung dua area", [["OPN-SKR", "kotak", "4", WIB("09:00"), "Rak"], ["OPN-SKR", "kotak", "6", WIB("13:30"), "Gudang"]],
      { mulai: WIB("08:30"), kirim: WIB("14:00"), area: ["Rak", "Gudang"] });
    const hh = await k.query("SELECT qty_hitung::text AS q, waktu_acuan FROM hasil_opname WHERE stok_opname_id = $1", [op]);
    assert.deepEqual(hh.rows, [{ q: "10.000", waktu_acuan: new Date(WIB("13:30")) }]); // one value per item, the latest
    const jual = berkas("penjualan-jam-2.xlsx", laporanPenjualan(JUAL_JAM));
    const h = muat(["--toko", "CV", "--dari-opname", op, "--barang", barang, "--penjualan", jual, "--stok-toqoo", stokToqoo]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /OPN-SKR: 10 - 2 = 8 {3}\(Penjualan!7\)\n/);
    assert.match(h.keluar, /Penjualan!5: antara dua jam hitung \(2026-11-27 09:00:00 dan 2026-11-27 13:30:00\)/);
    assert.match(h.keluar, /Penjualan!6: sama detik dengan jam hitung \(2026-11-27 13:30:00\)/);
    assert.match(h.keluar, /Penjualan!11: antara dua jam hitung/); // 09:00:30 is a later second than 09:00:00
    assert.doesNotMatch(h.keluar, /Penjualan!4:/);
  });
});

describe("--dari-opname: the real load, once", () => {
  it("--muat loads the counted quantities less the count-day sales, at the item file's cost", async () => {
    const h = muat(["--toko", "CV", "--dari-opname", opname, "--barang", barang, "--penjualan", penjualan, "--stok-toqoo", stokToqoo, "--nomor-batch", "CV-OPN-1", "--muat"]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /SELESAI: batch CV-OPN-1 dimuat/);
    assert.deepEqual(await stokBarang("OPN-PLF"), [{ qty: "27.000", biaya: "20000" }]);
    assert.deepEqual(await stokBarang("OPN-LEM"), [{ qty: "8.000", biaya: "10000" }]);
    assert.deepEqual(await stokBarang("OPN-PAGI"), [{ qty: "4.000", biaya: "7000" }]);
    assert.deepEqual(await stokBarang("OPN-LUAR"), []);
    const b = (await k.query("SELECT jumlah_baris, total_qty::text, total_nilai::text, catatan FROM batch_saldo_awal WHERE nomor_batch = 'CV-OPN-1'")).rows;
    assert.deepEqual(b, [{ jumlah_baris: 8, total_qty: "155.000", total_nilai: "2704000", catatan: `Opname ${opname}` }]); // the batch names its count
  });

  it("the same count again is refused, also with --stok-tambahan and another batch number; nothing more is written", async () => {
    const awal = await jejak();
    for (const extra of [["--muat"], ["--muat", "--stok-tambahan", "--nomor-batch", "CV-OPN-2"], ["--stok-tambahan"]]) {
      const h = muat(["--toko", "CV", "--dari-opname", opname, "--barang", barang, "--penjualan", penjualan, "--stok-toqoo", stokToqoo, ...extra]);
      assert.equal(h.status, 1, h.semua);
      assert.match(h.keluar, new RegExp(`Hitungan ${opname} sudah dimuat sebagai batch CV-OPN-1. Hitungan yang sama tidak dimuat dua kali`));
      assert.match(h.keluar, /Tidak ada panggilan ke database untuk memuat/);
      // [rev 3.56] on top of a load, the items that already have opening stock are named, for a count with links too
      assert.equal(/\n {2}OPN-PLF: sudah dimuat 27, di berkas ini \d+\n/.test(h.keluar), extra.includes("--stok-tambahan"), h.keluar);
    }
    assert.deepEqual(await jejak(), awal);
  });
});

describe("two loads at the same time (decision 252)", () => {
  let dbB;
  let kB;
  before(async () => {
    dbB = await dbDunia("balapan");
    kB = await bukaKlien(dbB.url);
  });
  after(async () => {
    await kB?.end();
    await dbB?.hapus();
  });

  it("two real loads with hand-typed batch numbers started together: exactly one is loaded, the other stops and says why", async () => {
    const barangB = berkas("barang-b.xlsx", berkasBarang([["UJI-PLF", "batang", 1, 20000], ["UJI-LEM", "kaleng", 1, 9000]]));
    const hA = berkas("balap-a.xlsx", berkasHitung([{ nama: "Hitung", baris: [["UJI-PLF", 5]] }]));
    const hB = berkas("balap-b.xlsx", berkasHitung([{ nama: "Hitung", baris: [["UJI-LEM", 7]] }]));
    const arg = (h, n) => ["stok", "--toko", "CV", "--hitung", h, "--barang", barangB, "--nomor-batch", n, "--muat", "--url", dbB.url, "--peran", PEMILIK_UJI, "--lingkungan", "lokal"];
    // the test holds the store's lock, so both runs finish their own checks and wait at the lock; then it lets go
    const penahan = await bukaKlien(dbB.url);
    let hasil;
    try {
      await penahan.query("SELECT pg_advisory_lock(7102, hashtext($1::text))", [TOKO_ID.CV]);
      const a = jalankanAlatAsync("tools/muat-saldo-awal.mjs", arg(hA, "BALAP-A"));
      const b = jalankanAlatAsync("tools/muat-saldo-awal.mjs", arg(hB, "BALAP-B"));
      for (let i = 0; ; i++) {
        const r = await penahan.query("SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND classid = 7102 AND NOT granted");
        if (r.rows[0].n === 2) break;
        if (i > 600) throw new Error("the two runs never reached the store lock");
        await new Promise((s) => setTimeout(s, 50));
      }
      await penahan.query("SELECT pg_advisory_unlock(7102, hashtext($1::text))", [TOKO_ID.CV]);
      hasil = await Promise.all([a, b]);
    } finally {
      await penahan.end();
    }
    const menang = hasil.filter((h) => h.status === 0);
    const kalah = hasil.filter((h) => h.status !== 0);
    assert.equal(menang.length, 1, hasil.map((h) => h.semua).join("\n----\n"));
    assert.equal(kalah.length, 1);
    assert.match(kalah[0].keluar, /DIHENTIKAN: Selama alat ini berjalan, muatan stok lain masuk ke toko CV: batch BALAP-[AB]\. Tidak ada yang dimuat/);
    const r = await kB.query("SELECT nomor_batch FROM batch_saldo_awal WHERE jenis = 'stok'");
    assert.equal(r.rowCount, 1);
    const lapisan = await kB.query("SELECT count(*)::int AS n FROM lapisan_stok");
    assert.equal(lapisan.rows[0].n, 1);
  });
});

describe("[rev 3.11] (decisions 153, 254) a count over two WIB days, and an item sold in one unit that is not its base unit", () => {
  // Own world. RV-A counted on D0 20:00 only; RV-C on D0 20:00 (Rak) and D 08:00 (Gudang); RV-DUS (base batang, sold only
  // by the dus of 12) 5 dus = 60 batang on D 08:00. Sales:
  //  2 RV-A on D 10:00, 3            -> after its count on D0: taken out (10 - 3 = 7)
  //  3 RV-C on D0 21:00, 2           -> between its two count times: listed "antara"
  //  4 RV-DUS on D 10:00, 2 (dus)    -> 2 x 12 = 24 batang taken out (60 - 24 = 36)
  let dbH;
  let kH;
  let h;
  const D0b = "2026-11-26";
  before(async () => {
    dbH = await dbDunia("dua_hari");
    kH = await bukaKlien(dbH.url);
    await barangToqoo(kH, [
      ["CV", "RV-A", "buah", [["buah", "1"]], "Barang A Uji"],
      ["CV", "RV-C", "buah", [["buah", "1"]], "Barang C Uji"],
      ["CV", "RV-DUS", "batang", [["dus", "12"]], "Papan Dus Uji"],
      // one selling unit each; Laporan Stok Aktual says btg (not the unit), ktk (mapped to kotak), or nothing
      ["CV", "RV-BTG", "batang", [["dus", "12"]], "Papan Batang Uji"],
      ["CV", "RV-KTK", "buah", [["kotak", "12"]], "Baut Kotak Uji"],
      ["CV", "RV-ABS", "buah", [["dus", "6"]], "Engsel Uji"],
    ]);
    // two links, one per day
    const toko = TOKO_ID.CV;
    const op = (await aksi(kH, UID, toko, "mulai_opname", { versi: 1, jenis: "awal", lengkap: false, area: ["Rak", "Gudang"], judul: "Hitung dua hari", catatan: null },
      WIB("19:00", D0b))).data.stok_opname.id;
    const tautan = [
      { buat: WIB("19:30", D0b), kirim: WIB("20:30", D0b), area: ["Rak"], baris: [["RV-A", "buah", "10", WIB("20:00", D0b), "Rak"], ["RV-C", "buah", "4", WIB("20:00", D0b), "Rak"]] },
      { buat: WIB("07:30"), kirim: WIB("09:00"), area: ["Gudang"], baris: [["RV-C", "buah", "6", WIB("08:00"), "Gudang"], ["RV-DUS", "dus", "5", WIB("08:00"), "Gudang"],
        ["RV-BTG", "dus", "5", WIB("08:00"), "Gudang"], ["RV-KTK", "kotak", "3", WIB("08:00"), "Gudang"], ["RV-ABS", "dus", "2", WIB("08:00"), "Gudang"]] },
    ];
    for (const [n, t] of tautan.entries()) {
      const l = (await aksi(kH, UID, toko, "buat_tautan_hitung", { versi: 1, stok_opname_id: op, nama_penghitung: `Penghitung ${n}`, area: t.area,
        hitung_ulang: false, ikat_ponsel: false, kode_hash: HEX(`kode-${op}-${n}`), berlaku_sampai: null }, t.buat)).data.tautan_hitung.id;
      const rows = [];
      for (const [kode, satuan, qty, ketik, tempat] of t.baris) {
        const id = await idBarang(kH, kode, satuan);
        rows.push({ barang_id: id.barang, satuan_jual_id: id.sj, qty, area: tempat, diketik_pada: ketik });
      }
      await aksi(kH, `tautan:${l}`, toko, "kirim_hitung", { versi: 1, tautan_hitung_id: l, perangkat_hash: HEX(`ponsel-${n}`), waktu_kirim_ponsel: t.kirim, baris: rows }, t.kirim);
    }
    await aksi(kH, UID, toko, "tutup_hitung_opname", { versi: 1, stok_opname_id: op, buka_lagi: false }, WIB("09:10"));
    await aksi(kH, UID, toko, "setujui_opname", { versi: 1, stok_opname_id: op, tidak_dihitung: [], catatan: null }, WIB("09:10"));
    const jual = berkas("jual-dua-hari.xlsx", buatXlsx([{ nama: "Sheet1", baris: [["Tgl Input", "Tgl Transaksi", "No Invoice", "Nama SKU", "QTY", "Kode Retur/Inv"],
      [serialWaktu(D, "10:00"), serial(D), "I1", "Barang A Uji", 3, null],
      [serialWaktu(D0b, "21:00"), serial(D0b), "I2", "Barang C Uji", 2, null],
      [serialWaktu(D, "10:00"), serial(D), "I3", "Papan Dus Uji", 2, null],
      [serialWaktu(D, "10:00"), serial(D), "I4", "Papan Batang Uji", 2, null],
      [serialWaktu(D, "10:00"), serial(D), "I5", "Baut Kotak Uji", 1, null],
      [serialWaktu(D, "10:00"), serial(D), "I6", "Engsel Uji", 1, null]] }]));
    const st = berkas("stok-dua-hari.xlsx", laporanStok([["Papan Dus Uji", "dus", "RV-DUS"], ["Papan Batang Uji", "btg", "RV-BTG"], ["Baut Kotak Uji", "ktk", "RV-KTK"]]));
    const brg = berkas("barang-dua-hari.xlsx", berkasBarang([["RV-A", "buah", 1, 1000], ["RV-C", "buah", 1, 1000], ["RV-DUS", "dus", 12, 120000],
      ["RV-BTG", "dus", 12, 120000], ["RV-KTK", "kotak", 12, 12000], ["RV-ABS", "dus", 6, 6000]]));
    h = jalankanAlat("tools/muat-saldo-awal.mjs", ["stok", "--toko", "CV", "--dari-opname", op, "--barang", brg, "--penjualan", jual, "--stok-toqoo", st,
      "--url", dbH.url, "--peran", PEMILIK_UJI, "--lingkungan", "lokal"]);
  });
  after(async () => {
    await kH?.end();
    await dbH?.hapus();
  });

  it("an item with one selling unit takes QTY in that unit: 2 dus of 12 is 24 batang", () => {
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /RV-DUS: 60 - 24 = 36 {3}\(Penjualan!4\)/);
  });
  // sales rows: 5 RV-BTG 2 "btg" (60 batang counted), 6 RV-KTK 1 "ktk" (36 buah), 7 RV-ABS 1 (12 buah; not in Stok Aktual)
  it("one selling unit, Laporan Stok Aktual names another unit (btg for a dus-only item): listed, never taken out 12x", () => {
    assert.match(h.keluar, /Penjualan!5: Satuan "btg" \(Laporan Stok Aktual\) tidak cocok dengan satuan barang RV-BTG \(dus\) - "Papan Batang Uji" QTY 2/);
    assert.match(h.keluar, /RV-BTG: 60 - 0 = 60\n/);
  });
  it("one selling unit matched as written (dus) or through the short-form map (ktk -> kotak): taken out in that unit", () => {
    assert.match(h.keluar, /RV-DUS: 60 - 24 = 36 {3}\(Penjualan!4\)/);
    assert.match(h.keluar, /RV-KTK: 36 - 12 = 24 {3}\(Penjualan!6\)/);
  });
  it("one selling unit, the name absent from Laporan Stok Aktual: QTY in that unit (the fallback)", () => {
    assert.match(h.keluar, /RV-ABS: 12 - 6 = 6 {3}\(Penjualan!7\)/);
  });
  it("a sale after the item's count on a later count day is taken out", () => {
    assert.match(h.keluar, /RV-A: 10 - 3 = 7 {3}\(Penjualan!2\)/);
  });
  it("a sale between an item's two count times on different days is listed, not taken out", () => {
    assert.match(h.keluar, /Penjualan!3: antara dua jam hitung \(2026-11-26 20:00:00 dan 2026-11-27 08:00:00\) - "Barang C Uji" QTY 2/);
    assert.match(h.keluar, /RV-C: 10 - 0 = 10\n/);
    assert.match(h.keluar, /Penjualan hari hitung \(2026-11-26, 2026-11-27\)/);
  });
});
