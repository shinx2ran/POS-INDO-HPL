// tools/uji-coba/putar-ulang.mjs (spec 11.3): the CLI as a child process against local test databases, with invented
// stores, items and Toqoo exports built in code. Every figure is worked out by hand in the comments.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { terapkanSql } from "../lib/migrasi.mjs";
import { DAFTAR, LEWATI, jadwalkan, rencanaBarang } from "../lib/putar-ulang.mjs";
import { AKAR, PEMILIK_UJI, bukaKlien, dbBaru, folderSementara, jalankanAlat, siapkanServer } from "./bantu.mjs";
import { TOKO_ID, UID, W0, aksiPada, buatXlsx, dbDunia, salinDb, serial, tulisBerkas } from "./saldo-bantu.mjs";

const ALAT = "tools/uji-coba/putar-ulang.mjs";
const [D1, D2, D3] = ["2026-11-30", "2026-12-01", "2026-12-02"]; // the replayed days
const HARGA_KINI = "2026-12-05T03:00:00.000Z"; // after the replayed days: "today's" price list
const TOTAL_TERLIHAT = []; // every terminal output, for the privacy test

// ---- Toqoo's exports, invented (columns as spec 4.9 lists them) ----
const KOLOM = ["Tgl Input", "Tgl Transaksi", "No Invoice", "Nama Penerima", "Alamat Penerima", "Nama Alias", "Nama Pelanggan", "Tipe Pelanggan",
  "Nama SKU", "Harga Jual", "QTY", "Gross Price", "Total Diskon/SKU", "Net Price", "Grand Diskon/Inv", "Total Biaya Tambahan/Inv", "Total Price/Inv",
  "Kode Retur/Inv", "Nama Sales", "Input By", "Merchant", "Cabang", "Faktur Pajak"];
const PELANGGAN = "Pelanggan Rahasia Uji";
const serialWaktu = (tgl, jam) => {
  const [h, m, s = "0"] = jam.split(":");
  return serial(tgl) + (Number(h) * 3600 + Number(m) * 60 + Number(s)) / 86_400;
};
/** The lines of one nota: baris [[nama, harga, qty, gross, diskonSku?], ...]; `ubah(row, i)` edits a line at will. */
function nota(no, hari, jam, baris, { total, biaya = 0, grand = 0, retur = null, faktur = "Tidak", ketik = hari, ubah = null }) {
  return baris.map(([nama, harga, qty, gross, diskon = 0], i) => {
    const r = [serialWaktu(ketik, jam), serial(hari), no, null, null, null, PELANGGAN, null, nama, harga, qty, gross, diskon, gross - diskon, grand, biaya, total,
      retur, null, null, null, null, faktur];
    ubah?.(r, i);
    return r;
  });
}
const laporanPenjualan = (daftar) => buatXlsx([{ nama: "Sheet1", baris: [["Laporan Penjualan (uji)"], [], KOLOM, ...daftar.flat()] }]);
const laporanStok = (rows) => buatXlsx([{ nama: "Sheet1", baris: [["ID/Kode SKU", "Nama SKU", "Satuan", "Stok"], ...rows.map(([n, s], i) => [`TQ-X${i}`, n, s, 99])] }]);

// The CV's items: [kode, base unit, units, Toqoo name, Satuan in Laporan Stok Aktual]
const BARANG = [
  ["PU-A", "batang", [["batang", "1"], ["dus", "15"]], "Papan  Jati Uji", "BTG"], // two spaces; btg -> batang through the map
  ["PU-B", "lembar", [["lembar", "1"]], "Lembar Kilap Uji", "lbr"],
  ["PU-C", "kaleng", [["kaleng", "1"]], "Lem Super Uji", "kaleng"],
  ["PU-D", "buah", [["buah", "1"]], "Engsel Kuat Uji", "buah"], // fractions not allowed
  ["PU-S", "buah", [["buah", "1"], ["dus", "12"]], "Baut Dua Satuan Uji", "psg"], // psg is no unit of it
  ["PU-G1", "buah", [["buah", "1"]], "Kuas Ganda Uji", "buah"],
  ["PU-G2", "buah", [["buah", "1"]], "kuas ganda uji", "buah"],
];
const STOK = BARANG.map((b) => [b[3], b[4]]);

// D1, worked by hand:
//   nota 1: 3 x 25.000 + 2 x 40.500 = 75.000 + 81.000 = 156.000; fee 10.000; total 166.000; discount 156.000 + 10.000 - 166.000 = 0
//   nota 2: 4 x 12.500 = 50.000; total 47.500; discount 50.000 + 0 - 47.500 = 2.500 (= Grand Diskon/Inv)
//   the day: 166.000 + 47.500 = 213.500; the drawer: float 300.000 + 213.500 = 513.500
const HARI1 = [
  nota("TQ-INV-1001", D1, "10:00", [["papan jati uji", 25000, 3, 75000], ["Lembar Kilap Uji", 40500, 2, 81000]], { total: 166000, biaya: 10000 }),
  nota("TQ-INV-1002", D1, "11:30:15", [["Lem Super Uji", 12500, 4, 50000]], { total: 47500, grand: 2500 }),
];
// D2, all totals without fee or discount unless said:
//   2004 (first in the file, typed on D3 08:00, so replayed last): Lem 13.000 x 1 = 13.000
//   2001 09:00 Lem 10.000 x 2 = 20.000; 2002 14:00 Lem 11.000 x 2 = 22.000; 2003 in the SAME second Lem 12.000 x 1 = 12.000
//   2005 15:00 Lembar at two prices, 40.000 x 1 + 38.000 x 2 = 116.000; marked Faktur Pajak
//   the day: 20.000 + 22.000 + 12.000 + 116.000 + 13.000 = 183.000
const HARI2 = [
  nota("TQ-INV-2004", D2, "08:00", [["Lem Super Uji", 13000, 1, 13000]], { total: 13000, ketik: D3 }),
  nota("TQ-INV-2001", D2, "09:00", [["Lem Super Uji", 10000, 2, 20000]], { total: 20000 }),
  nota("TQ-INV-2002", D2, "14:00", [["Lem Super Uji", 11000, 2, 22000]], { total: 22000 }),
  nota("TQ-INV-2003", D2, "14:00", [["Lem Super Uji", 12000, 1, 12000]], { total: 12000 }),
  nota("TQ-INV-2005", D2, "15:00", [["Lembar Kilap Uji", 40000, 1, 40000], ["Lembar Kilap Uji", 38000, 2, 76000]], { total: 116000, faktur: "Ya" }),
];
// D3: one nota per skip reason; 3006 shows a Grand Diskon/Inv of 1.500 that its total does not take off (discount used: 0);
//   3007 sells 1,5 of an item without fractions -> QTY_HARUS_BULAT; saved are 3006 (2 x 9.000 = 18.000) and 3008 (7.000) = 25.000
const HARI3 = [
  nota("TQ-INV-3001", D3, "09:00", [["Lem Super Uji", 9000, 1, 9000], ["Barang Lenyap Uji", 5000, 1, 5000]], { total: 14000 }),
  nota("TQ-INV-3002", D3, "09:10", [["Kuas Ganda Uji", 8000, 1, 8000]], { total: 8000 }),
  nota("TQ-INV-3003", D3, "09:20", [["Baut Dua Satuan Uji", 6000, 2, 12000]], { total: 12000 }),
  nota("TQ-INV-3004", D3, "09:30", [["Lem Super Uji", 9000, 1, 9000], ["Engsel Kuat Uji", 7000, 1, 7000]], { total: 16000, ubah: (r, i) => { if (i === 1) r[16] = 16500; } }),
  nota("TQ-INV-3005", D3, "09:40", [["Lem Super Uji", 9000, 1, 9000]], { total: 9000, retur: "RT-1" }),
  nota("TQ-INV-3006", D3, "10:00", [["Lem Super Uji", 9000, 2, 18000]], { total: 18000, grand: 1500 }),
  nota("TQ-INV-3007", D3, "10:10", [["Engsel Kuat Uji", 7000, 1.5, 10500]], { total: 10500 }),
  nota("TQ-INV-3008", D3, "10:20", [["Engsel Kuat Uji", 7000, 1, 7000]], { total: 7000 }),
];

let dunia;
let dir;
let berkasJual;
let berkasStok;
const buang = [];

function jalan(url, args, { lingkungan = ["--lingkungan", "lokal"], peran = true } = {}) {
  const h = jalankanAlat(ALAT, ["--penjualan", berkasJual, "--stok-toqoo", berkasStok, "--toko", "CV", ...args, ...(url ? ["--url", url] : []),
    ...(peran ? ["--peran", PEMILIK_UJI] : []), ...lingkungan]);
  TOTAL_TERLIHAT.push(h.semua.split("\n").filter((b) => !b.startsWith("putar-ulang on ")).join("\n")); // that line holds the test database's name
  return h;
}
const lap = (nama) => path.join(dir, nama);
const baca = (nama) => fs.readFileSync(lap(nama), "utf8");
async function salinan(nama) {
  const d = await salinDb(dunia, nama);
  const k = await bukaKlien(d.url);
  buang.push(async () => { await k.end(); await d.hapus(); });
  return { url: d.url, k };
}
const notaTersimpan = async (k, hari) => (await k.query(`SELECT to_char(n.waktu AT TIME ZONE 'Asia/Jakarta', 'HH24:MI:SS.MS') AS jam, n.subtotal::text AS subtotal, n.diskon::text AS diskon,
    n.ongkir::text AS ongkir, n.total::text AS total, n.jenis_nota,
    (SELECT string_agg(b.kode_barang || ' ' || b.qty::float8 || ' ' || b.satuan || ' x ' || b.harga_satuan || ' ' || b.sumber_harga, ', ' ORDER BY b.no_baris) FROM baris_nota b
      WHERE b.nota_id = n.id AND b.jenis_baris = 'barang') AS baris
  FROM nota n WHERE n.toko_id = $1 AND n.tanggal = $2::date ORDER BY n.waktu`, [TOKO_ID.CV, hari])).rows;
const sesi = async (k, hari) => (await k.query("SELECT modal_awal::text AS modal, uang_seharusnya::text AS seharusnya, selisih::text AS selisih FROM sesi_kas WHERE toko_id = $1 AND tanggal = $2::date", [TOKO_ID.CV, hari])).rows;
const hargaKini = async (k) => Object.fromEntries((await k.query(`SELECT DISTINCT ON (b.kode, s.satuan) b.kode || '/' || s.satuan AS s, h.harga::text AS harga FROM harga h JOIN satuan_jual s ON s.id = h.satuan_jual_id
  JOIN barang b ON b.id = s.barang_id WHERE h.tingkat = 'standar' ORDER BY b.kode, s.satuan, h.dibuat_pada DESC`)).rows.map((r) => [r.s, r.harga]));
const jejak = async (k) => (await k.query(`SELECT (SELECT count(*) FROM nota)::int AS nota, (SELECT count(*) FROM sesi_kas)::int AS sesi, (SELECT count(*) FROM harga)::int AS harga,
  (SELECT count(*) FROM barang)::int AS barang, (SELECT count(*) FROM pengguna)::int AS pengguna, (SELECT count(*) FROM permintaan_aksi)::int AS permintaan, (SELECT count(*) FROM log_audit)::int AS audit`)).rows[0];

before(async () => {
  await siapkanServer();
  dir = folderSementara("putar-ulang");
  berkasJual = tulisBerkas(dir, "penjualan.xlsx", laporanPenjualan([...HARI1, ...HARI2, ...HARI3]));
  berkasStok = tulisBerkas(dir, "stok.xlsx", laporanStok(STOK));
  dunia = await dbDunia("putar_dunia");
  buang.push(() => dunia.hapus());
  const k = await bukaKlien(dunia.url);
  try {
    const cv = TOKO_ID.CV;
    await aksiPada(k, cv, "simpan_toko", { versi: 1, mulai_jual: D1, stok_minus: "peringatan", batas_diskon_bebas: 9e12, batas_diskon_bebas_persen: 100, batas_ongkir_bebas: 100_000_000 });
    await aksiPada(k, cv, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: D1, pkp: true });
    for (const [kode, dasar, satuan] of BARANG) {
      await aksiPada(k, cv, "simpan_barang", { versi: 1, barang: { id: null, kode, nama: `Barang ${kode}`, kategori: "Uji", satuan_dasar: dasar, qty_pecahan_boleh: false },
        satuan: satuan.map(([s, isi]) => ({ id: null, satuan: s, isi })), kode_toqoo: [`TQ-${kode}`] });
    }
    await aksiPada(k, cv, "impor_barang", { versi: 1, batch_impor: "uji-toqoo", toqoo: BARANG.map((b, i) => ({ baris: i + 2, kode_toqoo: `TQ-${b[0]}`, nama_toqoo: b[3] })) });
    // PU-C's own price (77.000) is OLDER than the replayed days, PU-B's (99.000) newer
    const sj = Object.fromEntries((await k.query("SELECT b.kode, s.id FROM satuan_jual s JOIN barang b ON b.id = s.barang_id WHERE s.isi = 1")).rows.map((r) => [r.kode, r.id]));
    await aksiPada(k, cv, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: sj["PU-C"], tingkat: "standar", harga: 77000 }] }, W0);
    await aksiPada(k, cv, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: sj["PU-B"], tingkat: "standar", harga: 99000 }] }, HARGA_KINI);
  } finally {
    await k.end();
  }
});
after(async () => {
  for (const f of buang.reverse()) await f();
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

describe("a worked day", () => {
  let d;
  let h;
  before(async () => {
    d = await salinan("putar_hari1");
    h = jalan(d.url, ["--dari", D1, "--sampai", D1, "--laporan", lap("hari1.txt")]);
  });

  it("ends COCOK with exit code 0; the notas hold exactly Toqoo's totals at Toqoo's times", async () => {
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /2026-11-30 {2}COCOK {2}2 nota/);
    assert.deepEqual(await notaTersimpan(d.k, D1), [
      { jam: "10:00:00.000", subtotal: "156000", diskon: "0", ongkir: "10000", total: "166000", jenis_nota: "eceran", baris: "PU-A 3 batang x 25000 tingkat, PU-B 2 lembar x 40500 tingkat" },
      { jam: "11:30:15.000", subtotal: "50000", diskon: "2500", ongkir: "0", total: "47500", jenis_nota: "eceran", baris: "PU-C 4 kaleng x 12500 tingkat" },
    ]);
  });
  it("the closing expects the float plus 213.500, and the report gives both comparisons", async () => {
    assert.deepEqual(await sesi(d.k, D1), [{ modal: "300000", seharusnya: "513500", selisih: "0" }]);
    assert.match(baca("hari1.txt"), /2026-11-30: COCOK \| 2 nota \| app Rp 213\.500 \| Toqoo Rp 213\.500 \| selisih Rp 0 \| laci Rp 513\.500 = modal Rp 300\.000 \+ Rp 213\.500, selisih Rp 0/);
  });
  it("a second run over the same day is refused and doubles nothing", async () => {
    const lama = await jejak(d.k);
    const u = jalan(d.url, ["--dari", D1, "--sampai", D1]);
    assert.equal(u.status, 1);
    assert.match(u.keluar, /2026-11-30 {2}DITOLAK {2}the store already has a drawer session/);
    assert.deepEqual(await jejak(d.k), lama);
  });
});

describe("prices, late notas and listed notas", () => {
  let d;
  let h;
  let hargaLama;
  before(async () => {
    d = await salinan("putar_hari2");
    hargaLama = await hargaKini(d.k);
    h = jalan(d.url, ["--dari", D2, "--sampai", D2, "--laporan", lap("hari2.txt")]);
  });

  it("each nota is sold at its own price, also two in one second and two prices in one nota; the late one comes last", async () => {
    assert.equal(h.status, 0, h.semua);
    assert.deepEqual((await notaTersimpan(d.k, D2)).map((n) => [n.jam, n.total, n.baris]), [
      ["09:00:00.000", "20000", "PU-C 2 kaleng x 10000 tingkat"],
      ["14:00:00.000", "22000", "PU-C 2 kaleng x 11000 tingkat"],
      ["14:00:00.002", "12000", "PU-C 1 kaleng x 12000 tingkat"],
      ["15:00:00.000", "116000", "PU-B 1 lembar x 40000 tingkat, PU-B 2 lembar x 38000 manual"],
      ["15:00:00.002", "13000", "PU-C 1 kaleng x 13000 tingkat"],
    ]);
    assert.match(baca("hari2.txt"), /app Rp 183\.000 \| Toqoo Rp 183\.000/);
  });
  it("today's price list is not changed: neither a newer own price (99.000) nor an older one (77.000)", async () => {
    assert.equal(hargaLama["PU-C/kaleng"], "77000");
    assert.deepEqual(await hargaKini(d.k), hargaLama);
  });
  it("the late nota, the Faktur Pajak one and the two-price one are listed with their Toqoo number", () => {
    for (const s of [DAFTAR.telat, DAFTAR.faktur, DAFTAR.harga]) assert.match(h.keluar, new RegExp(`listed, ${s}: 1\\n`));
    const t = baca("hari2.txt");
    assert.match(t, /diinput belakangan, 2026-12-01: 1\n {4}TQ-INV-2004 \| 2026-12-01 \| Tgl Input 2026-12-02 08:00:00/);
    assert.match(t, /Faktur Pajak sebagai eceran, 2026-12-01: 1\n {4}TQ-INV-2005/);
  });
});

describe("skipped and refused notas", () => {
  let d;
  let h;
  before(async () => {
    d = await salinan("putar_hari3");
    h = jalan(d.url, ["--dari", D3, "--laporan", lap("hari3.txt")]);
  });

  it("the other notas of the day are saved, and the refusal makes the exit code 1", async () => {
    assert.equal(h.status, 1, h.semua);
    assert.match(h.keluar, /2026-12-02 {2}COCOK {2}2 nota/);
    assert.match(h.keluar, /refused, QTY_HARUS_BULAT: 1\n/);
    assert.deepEqual((await notaTersimpan(d.k, D3)).map((n) => [n.total, n.diskon]), [["18000", "0"], ["7000", "0"]]);
    assert.match(baca("hari3.txt"), /QTY_HARUS_BULAT: 1\n {4}TQ-INV-3007 .*\n {6}Penjualan!\d+: Engsel Kuat Uji \| QTY 1,5 \| Harga Jual Rp 7\.000/);
  });
  it("every skip reason is counted on the terminal and listed with its Toqoo number in the report", () => {
    const t = baca("hari3.txt");
    for (const [sebab, no] of [[LEWATI.nama, 3001], [LEWATI.ganda, 3002], [LEWATI.satuan, 3003], [LEWATI.inv, 3004], [LEWATI.retur, 3005]]) {
      assert.ok(h.keluar.includes(`skipped, ${sebab}: 1\n`), sebab);
      assert.ok(t.includes(`  ${sebab}: 1\n    TQ-INV-${no} |`), sebab);
    }
  });
  it("a discount column that Toqoo did not take off is replayed with the derived discount and listed", () => {
    assert.match(h.keluar, /listed, diskon tidak konsisten: 1\n/);
    assert.match(baca("hari3.txt"), /diskon tidak konsisten, 2026-12-02: 1\n {4}TQ-INV-3006 .*diskon dipakai Rp 0, kolom diskon Rp 1\.500/);
  });
  it("an unexpected database error stops that day only, and is not shown as a refusal", async () => {
    const e = await salinan("putar_galat");
    // the second nota of D1 hits an error no rule raises
    await e.k.query(`CREATE FUNCTION uji_galat() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.total = 47500 THEN RAISE EXCEPTION 'uji Lem Super Uji'; END IF; RETURN NEW; END $$`);
    await e.k.query("CREATE TRIGGER uji_galat BEFORE INSERT ON nota FOR EACH ROW EXECUTE FUNCTION uji_galat()");
    const g = jalan(e.url, ["--sampai", D2, "--laporan", lap("galat.txt")]);
    assert.equal(g.status, 1);
    assert.match(g.keluar, /2026-11-30 {2}SELISIH {2}1 nota {2}\(stopped: simpan_nota: \w+; 1 not replayed\)\n2026-12-01 {2}COCOK {2}5 nota/);
    assert.match(baca("galat.txt"), /not replayed: TQ-INV-1002/);
  });
});

describe("--coba and --siapkan", () => {
  let kosong;
  let k;
  before(async () => {
    kosong = await dbBaru("putar_kosong");
    k = await bukaKlien(kosong.url);
    buang.push(async () => { await k.end(); await kosong.hapus(); });
    await k.query(`SET ROLE ${PEMILIK_UJI}`);
    await terapkanSql(k, { lingkungan: "lokal", cetak: () => {} });
  });

  it("--coba writes nothing and says what would be replayed", async () => {
    const d = await salinan("putar_coba");
    const lama = await jejak(d.k);
    const h = jalan(d.url, ["--coba", "--laporan", lap("coba.txt")]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /2026-11-30 {2}2 nota to replay\n2026-12-01 {2}5 nota to replay\n2026-12-02 {2}3 nota to replay/);
    assert.deepEqual(await jejak(d.k), lama);
    const s = jalan(kosong.url, ["--coba", "--siapkan"]);
    assert.equal(s.status, 0, s.semua);
    assert.deepEqual(await jejak(k), { nota: 0, sesi: 0, harga: 0, barang: 0, pengguna: 0, permintaan: 0, audit: 0 });
  });
  it("--siapkan on an empty local database makes the store and the items, and the replay ends COCOK", async () => {
    const h = jalan(kosong.url, ["--siapkan", "--laporan", lap("siapkan.txt")]);
    assert.equal(h.status, 0, h.semua);
    // D3: 3003 is sold too (its unit is Toqoo's own psg), and so is 1,5 Engsel, whose item allows fractions now:
    //   12.000 + 18.000 + 10.500 + 7.000 = 47.500. Still skipped: 3001, 3002, 3004, 3005
    assert.match(h.keluar, /2026-11-30 {2}COCOK {2}2 nota\n2026-12-01 {2}COCOK {2}5 nota\n2026-12-02 {2}COCOK {2}4 nota/);
    assert.match(baca("siapkan.txt"), /2026-12-02: COCOK \| 4 nota \| app Rp 47\.500 \| Toqoo Rp 47\.500/);
    assert.match(baca("siapkan.txt"), /Items that allow fractions[^\n]*\n {2}Engsel Kuat Uji \(buah\)\nProducts/);
    const t = (await k.query("SELECT kode, mulai_jual::text AS mulai, stok_minus, batas_diskon_bebas_persen AS persen, batas_ongkir_bebas::text AS ongkir FROM toko")).rows;
    assert.deepEqual(t, [{ kode: "CV", mulai: D1, stok_minus: "peringatan", persen: 100, ongkir: "100000000" }]);
    assert.deepEqual((await k.query(`SELECT b.nama, t.nama_toqoo, b.satuan_dasar, b.qty_pecahan_boleh AS pecahan, (SELECT string_agg(s.satuan || ' ' || s.isi::float8, ',') FROM satuan_jual s WHERE s.barang_id = b.id) AS satuan,
      (SELECT h.harga::text FROM harga h WHERE h.barang_id = b.id ORDER BY h.dibuat_pada LIMIT 1) AS harga FROM barang b JOIN barang_toqoo t ON t.barang_id = b.id WHERE b.nama IN ('papan jati uji', 'Engsel Kuat Uji') ORDER BY b.nama DESC`)).rows, [
      { nama: "papan jati uji", nama_toqoo: "papan jati uji", satuan_dasar: "batang", pecahan: false, satuan: "batang 1", harga: "25000" },
      { nama: "Engsel Kuat Uji", nama_toqoo: "Engsel Kuat Uji", satuan_dasar: "buah", pecahan: true, satuan: "buah 1", harga: "7000" },
    ]);
  });
  it("--siapkan is refused where items exist and with --cloud", async () => {
    const lama = await jejak(k);
    const h = jalan(kosong.url, ["--siapkan"]);
    assert.equal(h.status, 1);
    assert.match(h.galat, /holds no items yet/);
    assert.deepEqual(await jejak(k), lama);
    const c = jalan(null, ["--siapkan"], { lingkungan: ["--cloud", "--lingkungan", "latihan"], peran: false });
    assert.equal(c.status, 1);
    assert.match(c.galat, /--siapkan is for a local database only/);
  });
});

describe("refused before any write", () => {
  it("production, with nothing read", () => {
    const h = jalankanAlat(ALAT, ["--penjualan", lap("tidak-ada.xlsx"), "--stok-toqoo", lap("tidak-ada.xlsx"), "--toko", "CV", "--cloud", "--lingkungan", "produksi"]);
    assert.equal(h.status, 1);
    assert.match(h.galat, /never runs on production/);
  });
  it("a database without the time-shifted entry", async () => {
    const d = await salinan("putar_tanpa");
    await d.k.query("DROP FUNCTION _jalankan_aksi_pada(timestamptz, text, text, uuid, uuid, jsonb)");
    const h = jalan(d.url, []);
    assert.equal(h.status, 1);
    assert.match(h.galat, /has no _jalankan_aksi_pada/);
  });
  it("a store whose settings would refuse the notas, a second owner, an unreadable line and a report in the repository", async () => {
    const d = await salinan("putar_belum");
    await aksiPada(d.k, TOKO_ID.CV, "simpan_toko", { versi: 1, stok_minus: "blokir", batas_diskon_bebas_persen: 10 });
    const lama = await jejak(d.k);
    const h = jalan(d.url, []);
    assert.equal(h.status, 1);
    assert.match(h.galat, /stok_minus is not 'peringatan'; batas_diskon_bebas_persen is not 100/);
    const rusak = tulisBerkas(dir, "rusak.xlsx", laporanPenjualan([...HARI1, nota("TQ-INV-9", D1, "10:00", [["Lem Super Uji", 9000, 1, 9000]], { total: 9000, ubah: (r) => { r[0] = "kemarin"; } })]));
    const r = jalan(d.url, ["--penjualan", rusak]); // the last --penjualan counts
    assert.equal(r.status, 1);
    assert.match(r.keluar, /1 lines that cannot be read/);
    const p = jalan(d.url, ["--laporan", path.join(AKAR, "tools", "laporan-uji.txt")]);
    assert.equal(p.status, 1);
    assert.match(p.galat, /outside the repository/);
    assert.ok(!fs.existsSync(path.join(AKAR, "tools", "laporan-uji.txt")));
    await aksiPada(d.k, TOKO_ID.CV, "simpan_pengguna", { versi: 1, uid: "uid-pemilik-dua", nama: "Pemilik Dua" });
    await aksiPada(d.k, TOKO_ID.CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: "uid-pemilik-dua", peran: "pemilik" });
    const dua = jalan(d.url, []);
    assert.equal(dua.status, 1);
    assert.match(dua.galat, /exactly one active owner \(pemilik\), it has 2/);
    assert.equal((await jejak(d.k)).nota, lama.nota);
    assert.equal((await jejak(d.k)).sesi, lama.sesi);
  });
});

describe("the logic on its own", () => {
  it("a day with only late notas is replayed from 23:00 on, in Tgl Input order", () => {
    const n = (no, ms) => ({ no, ms, urut: 1, telat: true });
    const j = jadwalkan([n("b", 2), n("a", 1)], D1);
    assert.deepEqual(j.map((x) => [x.no, new Date(x.pada).toISOString()]), [["a", "2026-11-30T16:00:00.002Z"], ["b", "2026-11-30T16:00:00.004Z"]]);
  });
  it("two Toqoo products of one name become two items, and a product without a Satuan none", () => {
    const b = { baris: 4, nama: "Kuas Uji", kunci: "kuas uji", qty: 1000n, harga: 5n };
    const jual = [{ hari: D1, ms: 1, telat: false, baris: [b, { ...b, nama: "Lain Uji", kunci: "lain uji" }] }];
    const r = rencanaBarang(jual, jual, [{ kunci: "kuas uji", satuan: new Set(["bh"]) }, { kunci: "kuas uji", satuan: new Set(["ktk"]) }, { kunci: "lain uji", satuan: new Set() }, { kunci: "tak terjual", satuan: new Set(["bh"]) }]);
    assert.deepEqual(r.barang.map((x) => [x.kode, x.kunci, x.satuan]), [["PU-00001", "kuas uji", "bh"], ["PU-00002", "kuas uji", "kotak"]]);
    assert.deepEqual(r.tidakDibuat, [{ nama: "Lain Uji", sebab: "tidak punya tepat satu Satuan" }]);
  });
});

// last: it looks at the output of every run above
describe("privacy", () => {
  it("no terminal output holds an item or customer name, a Toqoo number, a price or a total; the report does", () => {
    assert.ok(TOTAL_TERLIHAT.length >= 12);
    const layar = TOTAL_TERLIHAT.join("\n").toLowerCase();
    const angka = [...new Set([...HARI1, ...HARI2, ...HARI3].flat().flatMap((r) => [r[9], r[11], r[16]]).concat(213500, 513500, 183000, 25000, 300000))];
    const rahasia = [...BARANG.map((b) => b[3]), "papan jati uji", "Barang Lenyap Uji", PELANGGAN, "TQ-INV", ...angka.flatMap((n) => [String(n), String(n).replace(/\B(?=(\d{3})+$)/g, ".")])];
    for (const s of rahasia) assert.ok(!new RegExp(`(?<!\\d)${s.toLowerCase().replaceAll(".", "\\.")}(?!\\d)`).test(layar), `the terminal shows ${s}`);
    for (const s of ["Lem Super Uji", "Barang Lenyap Uji", "Rp 9.000", "Rp 25.000", "TQ-INV-3006"]) assert.ok(baca("hari3.txt").includes(s), `the report lacks ${s}`);
  });
});
