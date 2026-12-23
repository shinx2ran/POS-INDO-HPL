// tools/uji-coba/putar-ulang.mjs (spec 11.3): the CLI as a child process against local test databases, with invented
// stores, items and Toqoo exports built in code. Every figure is worked out by hand in the comments.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { terapkanSql } from "../lib/migrasi.mjs";
import { DAFTAR, LEWATI, bacaNotaToqoo, jadwalkan, pesanAman, petakanNota, rencanaBarang } from "../lib/putar-ulang.mjs";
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
const barisAkhir = (h) => h.keluar.trimEnd().split("\n").at(-1);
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
    assert.match(baca("hari1.txt"), /2026-11-30: COCOK \| 2 nota replayed, 0 refused, 0 skipped \| app Rp 213\.500 \| Toqoo Rp 213\.500 \| selisih Rp 0 \| laci Rp 513\.500 = modal Rp 300\.000 \+ Rp 213\.500, selisih Rp 0/);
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
    assert.match(h.keluar, /2026-12-02 {2}TERLALU BANYAK DILEWATI {2}2 nota replayed, 1 refused, 5 skipped \(4 of 8 for a mapping reason, limit 10%\)\n/); // the return is the fifth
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
    assert.match(g.keluar, /2026-11-30 {2}SELISIH {2}1 nota replayed, 0 refused, 0 skipped, 1 not replayed {2}\(stopped: simpan_nota: \w+\)\n2026-12-01 {2}COCOK {2}5 nota/);
    assert.match(g.keluar, /NOT passed: 5 of 7 notas compared; 2 not compared\./); // the day that stopped was not compared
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
    const h = jalan(d.url, ["--coba", "--batas-lewati", "50", "--laporan", lap("coba.txt")]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /2026-11-30 {2}2 nota to replay, 0 skipped\n2026-12-01 {2}5 nota to replay, 0 skipped\n2026-12-02 {2}3 nota to replay, 5 skipped\n/);
    assert.match(h.keluar, /Ready for the real run: 10 of 15 notas to replay; 5 left out\./);
    assert.deepEqual(await jejak(d.k), lama);
    const s = jalan(kosong.url, ["--coba", "--siapkan", "--batas-lewati", "50"]);
    assert.equal(s.status, 0, s.semua);
    assert.deepEqual(await jejak(k), { nota: 0, sesi: 0, harga: 0, barang: 0, pengguna: 0, permintaan: 0, audit: 0 });
  });
  it("--siapkan on an empty local database makes the store and the items, and the replay ends COCOK", async () => {
    const h = jalan(kosong.url, ["--siapkan", "--batas-lewati", "40", "--laporan", lap("siapkan.txt")]); // D3: 3 of 8 notas (37,5%) cannot be mapped
    assert.equal(h.status, 0, h.semua);
    // D3: 3003 is sold too (its unit is Toqoo's own psg), and so is 1,5 Engsel, whose item allows fractions now:
    //   12.000 + 18.000 + 10.500 + 7.000 = 47.500. Still skipped: 3001, 3002, 3004, 3005
    assert.match(h.keluar, /2026-11-30 {2}COCOK {2}2 nota replayed, 0 refused, 0 skipped\n2026-12-01 {2}COCOK {2}5 nota replayed, 0 refused, 0 skipped\n2026-12-02 {2}COCOK {2}4 nota replayed, 0 refused, 4 skipped\n/);
    assert.match(baca("siapkan.txt"), /2026-12-02: COCOK \| 4 nota replayed, 0 refused, 4 skipped \| app Rp 47\.500 \| Toqoo Rp 47\.500/);
    assert.match(baca("siapkan.txt"), /Items that allow fractions[^\n]*\n {2}Engsel Kuat Uji \(buah\)\nProducts/);
    const t = (await k.query("SELECT kode, mulai_jual::text AS mulai, stok_minus, batas_diskon_bebas_persen AS persen, batas_ongkir_bebas::text AS ongkir FROM toko")).rows;
    assert.deepEqual(t, [{ kode: "CV", mulai: D1, stok_minus: "peringatan", persen: 100, ongkir: "100000000" }]);
    assert.deepEqual((await k.query(`SELECT b.nama, t.nama_toqoo, b.satuan_dasar, b.qty_pecahan_boleh AS pecahan, (SELECT string_agg(s.satuan || ' ' || s.isi::float8, ',') FROM satuan_jual s WHERE s.barang_id = b.id) AS satuan,
      (SELECT h.harga::text FROM harga h WHERE h.barang_id = b.id ORDER BY h.dibuat_pada LIMIT 1) AS harga FROM barang b JOIN barang_toqoo t ON t.barang_id = b.id WHERE b.nama IN ('papan jati uji', 'Engsel Kuat Uji') ORDER BY b.nama DESC`)).rows, [
      { nama: "papan jati uji", nama_toqoo: "papan jati uji", satuan_dasar: "batang", pecahan: false, satuan: "batang 1", harga: "25000" },
      { nama: "Engsel Kuat Uji", nama_toqoo: "Engsel Kuat Uji", satuan_dasar: "buah", pecahan: true, satuan: "buah 1", harga: "7000" },
    ]);
  });
  it("--siapkan takes the first sale price above 0; an item sold only at 0 is not made and is listed", async () => {
    const nol = await dbBaru("putar_nol");
    const kn = await bukaKlien(nol.url);
    buang.push(async () => { await kn.end(); await nol.hapus(); });
    await kn.query(`SET ROLE ${PEMILIK_UJI}`);
    await terapkanSql(kn, { lingkungan: "lokal", cetak: () => {} });
    // Lem is first given away (0), then sold: 1 x 10.000 + 1 x 0 = 10.000; 3 x 5.000 = 15.000; the day 25.000. Lembar is only
    // ever given away, so its nota (10.000) is skipped
    const jual = tulisBerkas(dir, "nol.xlsx", laporanPenjualan([
      nota("TQ-R1", D1, "09:00", [["Engsel Kuat Uji", 10000, 1, 10000], ["Lem Super Uji", 0, 1, 0]], { total: 10000 }),
      nota("TQ-R2", D1, "10:00", [["Lem Super Uji", 5000, 3, 15000]], { total: 15000 }),
      nota("TQ-R3", D1, "11:00", [["Engsel Kuat Uji", 10000, 1, 10000], ["Lembar Kilap Uji", 0, 1, 0]], { total: 10000 }),
    ]));
    const h = jalan(nol.url, ["--penjualan", jual, "--siapkan", "--batas-lewati", "40", "--laporan", lap("nol.txt")]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /Items made by --siapkan: 2, of which allow fractions: 0; sold products not made: 1\n/);
    const t = baca("nol.txt");
    assert.match(t, /Products sold but not made[^\n]*\n {2}Lembar Kilap Uji: tidak ada Harga Jual di atas 0 yang terbaca\n/);
    assert.match(t, /2026-11-30: COCOK \| 2 nota replayed, 0 refused, 1 skipped \| app Rp 25\.000 \| Toqoo Rp 25\.000/);
    assert.deepEqual((await kn.query("SELECT harga::text AS harga FROM harga h JOIN barang b ON b.id = h.barang_id WHERE b.nama = 'Lem Super Uji' AND h.sumber = 'impor'")).rows, [{ harga: "5000" }]);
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

describe("what was not compared", () => {
  const D4 = "2026-12-03";
  const lem = (no, hari, jam, harga = 1000) => nota(no, hari, jam, [["Lem Super Uji", harga, 1, harga]], { total: harga });
  const hilang = (no, hari, jam) => nota(no, hari, jam, [["Barang Hilang Uji", 1000, 1, 1000]], { total: 1000 });
  const jam = (i) => `${9 + i}:00`;
  const sepuluh = (f) => Array.from({ length: 10 }, (_, i) => f(i));
  const berkas = (nama, daftar) => tulisBerkas(dir, nama, laporanPenjualan(daftar));

  it("wholly skipped days and a day with 9 of 10 notas skipped are named, counted and fail the run", async () => {
    const d = await salinan("putar_lewati");
    // D1: ten notas of an unknown name (10 x 1.000 = 10.000). D2: ten two-line notas with Total Price/Inv on the first
    // line only, so no total can be told. D3: nine unknown (9.000) and one Lem (1.000)
    const jual = berkas("lewati.xlsx", [
      ...sepuluh((i) => hilang(`TQ-A${i}`, D1, jam(i))),
      ...sepuluh((i) => nota(`TQ-B${i}`, D2, jam(i), [["Lem Super Uji", 1000, 1, 1000], ["Lem Super Uji", 1000, 1, 1000]], { total: 2000, ubah: (r, n) => { if (n === 1) r[16] = null; } })),
      ...sepuluh((i) => (i === 9 ? lem(`TQ-C${i}`, D3, jam(i)) : hilang(`TQ-C${i}`, D3, jam(i)))),
    ]);
    const h = jalan(d.url, ["--penjualan", jual, "--laporan", lap("lewati.txt")]);
    assert.equal(h.status, 1, h.semua);
    assert.match(h.keluar, /2026-11-30 {2}TIDAK DIUJI {2}0 nota replayed, 0 refused, 10 skipped \(10 of 10 for a mapping reason, limit 10%\)\n2026-12-01 {2}TIDAK DIUJI {2}0 nota replayed, 0 refused, 10 skipped \(/);
    assert.match(h.keluar, /2026-12-02 {2}TERLALU BANYAK DILEWATI {2}1 nota replayed, 0 refused, 9 skipped \(9 of 10 for a mapping reason, limit 10%\)\n/);
    assert.match(h.keluar, /NOT passed: 1 of 30 notas compared; 29 not compared\./);
    assert.doesNotMatch(h.keluar, /COCOK/);
    const perHari = baca("lewati.txt").split("Refused notas")[0];
    assert.match(perHari, /2026-11-30: TIDAK DIUJI \| 0 nota replayed, 0 refused, 10 skipped \(10 of 10 [^|]*\) \| Toqoo's total of the skipped notas Rp 10\.000\n/);
    assert.match(perHari, /2026-12-01: TIDAK DIUJI \| 0 nota replayed, 0 refused, 10 skipped \(10 of 10 [^|]*\) \| Toqoo's total of the skipped notas Rp 0 \+ 10 nota without a clear total\n/);
    assert.match(perHari, /2026-12-02: TERLALU BANYAK DILEWATI \| 1 nota replayed, 0 refused, 9 skipped .*app Rp 1\.000 \| Toqoo Rp 1\.000 .*Toqoo's total of the skipped notas Rp 9\.000/);
    assert.match(baca("lewati.txt"), /NOT passed: 1 of 30 notas compared; 29 not compared\./);
  });
  it("exactly 10% skipped for a mapping reason passes (returns do not count), and the last line says how many were not compared", async () => {
    const d = await salinan("putar_batas");
    // ten notas: one unknown name (10%), two returns, seven sold
    const jual = berkas("batas.xlsx", sepuluh((i) => (i === 0 ? hilang("TQ-D0", D1, jam(0))
      : nota(`TQ-D${i}`, D1, jam(i), [["Lem Super Uji", 1000, 1, 1000]], { total: 1000, retur: i < 3 ? "RT-1" : null }))));
    const ketat = jalan(d.url, ["--penjualan", jual, "--coba", "--batas-lewati", "9"]);
    assert.equal(ketat.status, 1, ketat.semua);
    assert.match(ketat.keluar, /2026-11-30 {2}TERLALU BANYAK DILEWATI {2}7 nota to replay, 3 skipped \(1 of 10 for a mapping reason, limit 9%\)/);
    const h = jalan(d.url, ["--penjualan", jual]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /2026-11-30 {2}COCOK {2}7 nota replayed, 0 refused, 3 skipped\n/);
    assert.equal(barisAkhir(h), "7 of 10 notas compared, all COCOK; 3 not compared. Days compared: 1 (2026-11-30 to 2026-11-30).");
    for (const b of ["101", "-1", "sepuluh", "1.5"]) {
      const s = jalan(d.url, [`--batas-lewati=${b}`]);
      assert.equal(s.status, 1);
      assert.match(s.galat, /--batas-lewati must be a whole percentage from 0 to 100/);
    }
  });
  it("a day with a refused nota is not called COCOK, even when what was saved agrees", async () => {
    const d = await salinan("putar_tolak");
    const jual = berkas("tolak.xlsx", [lem("TQ-E1", D1, "09:00"), nota("TQ-E2", D1, "10:00", [["Engsel Kuat Uji", 7000, 1.5, 10500]], { total: 10500 })]);
    const h = jalan(d.url, ["--penjualan", jual, "--laporan", lap("tolak.txt")]);
    assert.equal(h.status, 1);
    assert.match(h.keluar, /2026-11-30 {2}ADA YANG DITOLAK {2}1 nota replayed, 1 refused, 0 skipped\n/);
    assert.match(baca("tolak.txt"), /2026-11-30: ADA YANG DITOLAK .*Toqoo's total of the refused notas Rp 10\.500/);
  });
  it("chosen days without a nota are warned about", async () => {
    const d = await salinan("putar_rentang");
    const jual = berkas("rentang.xlsx", [lem("TQ-F1", D1, "09:00"), lem("TQ-F2", D3, "09:00")]);
    const h = jalan(d.url, ["--penjualan", jual, "--dari", D1, "--sampai", "2026-12-04", "--laporan", lap("rentang.txt")]);
    assert.equal(h.status, 0, h.semua); // a warning: the shop may have been closed
    const kosong = "2026-12-01, 2026-12-03, 2026-12-04";
    assert.match(h.keluar, new RegExp(`WARNING: chosen days without any nota in the file \\(shop closed, or missing from the export\\?\\): ${kosong}\n`));
    assert.equal(barisAkhir(h), "2 of 2 notas compared, all COCOK; 0 not compared. Days compared: 2 (2026-11-30 to 2026-12-02). Chosen days without any nota: 3.");
    assert.ok(baca("rentang.txt").includes(kosong));
  });
  const LEMBAR_LAIN = (n) => `NOT passed: Laporan Penjualan has ${n} other sheet(s) with content, visible or hidden, that were not read. Nothing was replayed. Export the whole period from Toqoo again as ONE file with one sheet; do not paste exports together.`;
  it("a second sheet of the same headings fails the run before anything is replayed, and the last line says why", async () => {
    const d = await salinan("putar_lembar");
    // Pekan Satu holds one nota of 1.000 (D1), Pekan Dua one of 2.000 (D2): a verdict on the first alone would leave 2.000 out
    const jual = tulisBerkas(dir, "lembar.xlsx", buatXlsx([
      { nama: "Pekan Satu Uji", baris: [KOLOM, ...lem("TQ-F1", D1, "09:00")] },
      { nama: "Pekan Dua Uji", baris: [KOLOM, ...lem("TQ-F3", D2, "09:00", 2000)] }]));
    const lama = await jejak(d.k);
    for (const args of [[], ["--dari", D1, "--sampai", D1], ["--coba"]]) {
      const h = jalan(d.url, ["--penjualan", jual, ...args, "--laporan", lap("lembar.txt")]);
      assert.equal(h.status, 1, h.semua);
      assert.equal(barisAkhir(h), LEMBAR_LAIN(1));
      assert.doesNotMatch(h.keluar, /COCOK|Pekan/);
      assert.match(baca("lembar.txt"), /Pekan Dua Uji[^]*NOT passed: Laporan Penjualan has 1 other sheet/);
    }
    assert.deepEqual(await jejak(d.k), lama);
    // a sale without a No Invoice on it is a sale left out too
    const tanpaNo = tulisBerkas(dir, "lembar-tanpa-no.xlsx", buatXlsx([{ nama: "Pekan Satu Uji", baris: [KOLOM, ...lem("TQ-F1", D1, "09:00")] }, { nama: "Pekan Dua Uji", baris: [KOLOM, ...lem(null, D2, "09:00")] }]));
    assert.equal(jalan(d.url, ["--penjualan", tanpaNo, "--coba"]).status, 1);
    // [rev 3.56] headings alone are content too: a clean export has one sheet and nothing else. A wholly empty sheet is no content
    const hampa = tulisBerkas(dir, "lembar-hampa.xlsx", buatXlsx([{ nama: "Pekan Satu Uji", baris: [KOLOM, ...lem("TQ-F1", D1, "09:00")] }, { nama: "Pekan Dua Uji", baris: [KOLOM] }]));
    assert.equal(jalan(d.url, ["--penjualan", hampa]).status, 1);
    const polos = tulisBerkas(dir, "lembar-polos.xlsx", buatXlsx([{ nama: "Pekan Satu Uji", baris: [KOLOM, ...lem("TQ-F1", D1, "09:00")] }, { nama: "Sheet2", baris: [[], [null, "  "]] }]));
    const h = jalan(d.url, ["--penjualan", polos]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /1 of 1 notas compared, all COCOK/);
  });
  it("any other sheet with content fails the run: without a heading row, with one heading spelled differently, hidden, or before the one that is read", async () => {
    const d = await salinan("putar_lembar_lain");
    const lama = await jejak(d.k);
    const satu = { nama: "Pekan Satu Uji", baris: [KOLOM, ...lem("TQ-S1", D1, "09:00")] };
    const lanjut = { nama: "Lanjutan Uji", baris: lem("TQ-S2", D1, "10:00", 2000) }; // 2.000 of sales that would be left out
    for (const [n, lembar, opsi] of /** @type {const} */ ([
      [1, [satu, lanjut]],
      [1, [satu, { nama: "Lanjutan Uji", baris: [KOLOM.map((x) => (x === "No Invoice" ? "No. Invoice" : x)), ...lem("TQ-S2", D1, "10:00", 2000)] }]],
      [1, [satu, lanjut], { sembunyi: { "Lanjutan Uji": "hidden" } }],
      [2, [{ nama: "Catatan Uji", baris: [["catatan"]] }, satu, { ...lanjut, baris: [KOLOM, ...lanjut.baris] }], { sembunyi: { "Lanjutan Uji": "veryHidden" } }],
    ])) {
      const h = jalan(d.url, ["--penjualan", tulisBerkas(dir, "lembar-lain.xlsx", buatXlsx(lembar, opsi)), "--laporan", lap("lembar-lain.txt")]);
      assert.equal(h.status, 1, h.semua);
      assert.equal(h.keluar.trimEnd(), LEMBAR_LAIN(n));
      assert.match(baca("lembar-lain.txt"), /with content that were NOT read[^\n]*Lanjutan Uji/);
    }
    assert.deepEqual(await jejak(d.k), lama);
    assert.deepEqual(bacaNotaToqoo(tulisBerkas(dir, "lembar-lain.xlsx", buatXlsx([satu, lanjut]))), { nota: [], masalah: [], lembarLain: ["Lanjutan Uji"] });
  });
  it("notas that are in the file twice stop the run before anything is written", async () => {
    const d = await salinan("putar_tempel");
    const lama = await jejak(d.k);
    // TQ-INV-1001, no discount: gross 3 x 25.000 + 2 x 40.500 = 156.000, fee 10.000, total 166.000. Twice in the file the gross is
    // 312.000 and the derived discount 312.000 + 10.000 - 166.000 = 156.000, but the discount columns say 0; once it is
    // 156.000 + 10.000 - 166.000 = 0, as they say. TQ-INV-1002: twice 100.000 - 47.500 = 52.500 against 2.500; once 2.500
    const kalimat = (n) => `NOT passed: ${n} nota(s) are in the file more than once (every line is repeated, and the amounts only fit with the repeats removed). Nothing was replayed. Export the period from Toqoo again as ONE file; do not paste exports together.`;
    const jual = berkas("tempel.xlsx", [...HARI1, lem("TQ-U1", D2, "09:00"), HARI1[0]]);
    for (const args of [[], ["--coba"]]) {
      const h = jalan(d.url, ["--penjualan", jual, ...args, "--laporan", lap("tempel.txt")]);
      assert.equal(h.status, 1, h.semua);
      assert.equal(h.keluar.trimEnd(), kalimat(1));
      const t = baca("tempel.txt");
      assert.match(t, /TQ-INV-1001 \| 2026-11-30 [^\n]*\| every line 2 times\n {6}Penjualan!4: [^\n]*\n {6}Penjualan!5: [^\n]*\n {6}Penjualan!8: [^\n]*\n {6}Penjualan!9: /);
      assert.ok(t.includes(kalimat(1)));
    }
    const dua = jalan(d.url, ["--penjualan", berkas("tempel-dua.xlsx", [...HARI1, ...HARI1])]);
    assert.equal(barisAkhir(dua), kalimat(2));
    assert.deepEqual(await jejak(d.k), lama);
    // the repeated nota is of D1: a run over D2 only is not concerned
    const lain = jalan(d.url, ["--penjualan", jual, "--dari", D2]);
    assert.equal(lain.status, 0, lain.semua);
  });
  it("a real nota with the same line twice is replayed; one whose amounts fit neither way, or both ways, is listed", async () => {
    const d = await salinan("putar_baris_sama");
    const dua = (no, x, harga, gross, opsi) => nota(no, D1, x, [["Lem Super Uji", harga, 1, gross], ["Lem Super Uji", harga, 1, gross]], opsi);
    // V1: 2 x 50.000, total 100.000: as written 100.000 - 100.000 = 0, as the columns say. V2: 2 x 10.000, total 15.000, columns 0:
    // as written 20.000 - 15.000 = 5.000, once 10.000 - 15.000 = -5.000: neither
    const v = [dua("TQ-V1", "09:00", 50000, 50000, { total: 100000 }), dua("TQ-V2", "10:00", 10000, 10000, { total: 15000 })];
    const h = jalan(d.url, ["--penjualan", berkas("baris-sama.xlsx", v), "--laporan", lap("baris-sama.txt")]);
    assert.equal(h.status, 0, h.semua);
    assert.deepEqual((await notaTersimpan(d.k, D1)).map((n) => [n.subtotal, n.diskon, n.total]), [["100000", "0", "100000"], ["20000", "5000", "15000"]]);
    assert.match(h.keluar, /listed, every line is in the file k times: 1\n/);
    assert.match(baca("baris-sama.txt"), /every line is in the file k times, 2026-11-30: 1\n {4}TQ-V2 [^\n]*\| k = 2\n/);
    // V3: goods given away, fee 5.000 = total: 0 + 5.000 - 5.000 = 0 with one line and with two. V4: three times, a line discount of 500:
    // as written 3.000 - 500 = 2.500 against 1.500, once 1.000 - 500 = 500 against 500. V5: the lines differ in QTY. V6: one line in it once
    const tiga = [["Lem Super Uji", 1000, 1, 1000, 500]];
    const { nota: n } = bacaNotaToqoo(berkas("baris-sama-2.xlsx", [...v, dua("TQ-V3", "11:00", 0, 0, { total: 5000, biaya: 5000 }), ...[1, 2, 3].map(() => nota("TQ-V4", D1, "12:00", tiga, { total: 500 })),
      nota("TQ-V5", D1, "13:00", [["Lem Super Uji", 1000, 1, 1000], ["Lem Super Uji", 1000, 2, 1000]], { total: 1000 }),
      nota("TQ-V6", D1, "14:00", [["Lem Super Uji", 1000, 1, 1000], ["Lem Super Uji", 1000, 1, 1000], ["Engsel Kuat Uji", 7000, 1, 7000]], { total: 8000 })]));
    assert.deepEqual(n.map((x) => [x.no, x.kali, x.ulang]), [["TQ-V1", 2, "asli"], ["TQ-V2", 2, "ragu"], ["TQ-V3", 2, "ragu"], ["TQ-V4", 3, "tempel"], ["TQ-V5", 1, null], ["TQ-V6", 1, null]]);
  });
  it("a pasted nota that itself has a line twice is seen; a real nota with lines 2 and 4 times is not taken for one", () => {
    const a = ["Lem Super Uji", 1000, 1, 1000], b = ["Engsel Kuat Uji", 7000, 1, 7000];
    // W1: lines A, A, B (2.000 + 7.000 = 9.000), in the file twice: counts 4 and 2; one half fits (9.000 - 9.000 = 0), as written does not
    // (18.000 - 9.000 = 9.000 against 0). W2: really A twice and B four times, total 30.000: as written fits, one half (15.000) does not.
    // W3: counts 4 and 3 share no divisor: not looked at
    const { nota: n } = bacaNotaToqoo(berkas("baris-sama-3.xlsx", [...[1, 2].map(() => nota("TQ-W1", D1, "09:00", [a, a, b], { total: 9000 })),
      nota("TQ-W2", D1, "10:00", [a, a, b, b, b, b], { total: 30000 }),
      nota("TQ-W3", D1, "11:00", [a, a, a, a, b, b, b], { total: 25000 })]));
    assert.deepEqual(n.map((x) => [x.no, x.kali, x.ulang]), [["TQ-W1", 2, "tempel"], ["TQ-W2", 2, "asli"], ["TQ-W3", 1, null]]);
  });
  it("a returned nota that looks pasted (Toqoo lowered its total) does not stop the run: it is left out as a return", async () => {
    const d = await salinan("putar_retur_tempel");
    // two equal lines of 50.000, one of them returned, total lowered to 50.000: only "once" fits, but it is a return
    const lem = ["Lem Super Uji", 50000, 1, 50000];
    const jual = berkas("retur-tempel.xlsx", [nota("TQ-X1", D1, "09:00", [lem, lem], { total: 50000, retur: "RT-9" }),
      ...[1, 2, 3, 4].map((i) => nota(`TQ-X${i + 1}`, D1, jam(i), [["Lem Super Uji", 1000, 1, 1000]], { total: 1000 }))]);
    const { nota: n } = bacaNotaToqoo(jual);
    assert.deepEqual([n[0].no, n[0].ulang, n[0].retur], ["TQ-X1", "tempel", "RT-9"]);
    const h = jalan(d.url, ["--penjualan", jual]);
    assert.equal(h.status, 0, h.semua);
    assert.match(barisAkhir(h), /^4 of 5 notas compared, all COCOK; 1 not compared\./);
  });
  it("a placeholder in Kode Retur/Inv is no return code: such a nota is compared", async () => {
    const d = await salinan("putar_bukan_retur");
    // ten notas of 1.000: a blank cell, and the nine ways to write "none"
    const h = jalan(d.url, ["--penjualan", berkas("bukan-retur.xlsx", [null, "-", "0", 0, "n", "No", "FALSE", " tidak ", "Tidak  ada", "-"].map((retur, i) =>
      nota(`TQ-R${i}`, D1, jam(i), [["Lem Super Uji", 1000, 1, 1000]], { total: 1000, retur })))]);
    assert.equal(h.status, 0, h.semua);
    assert.match(barisAkhir(h), /^10 of 10 notas compared, all COCOK; 0 not compared\./);
    // the code on one line of a nota marks the nota, also when another line holds a placeholder
    const { nota: n } = bacaNotaToqoo(berkas("retur-campur.xlsx", [["-", "RT-1"], ["RT-1", "-"], [null, "RT-1"], ["-", null]].map((kode, i) =>
      nota(`TQ-S${i}`, D1, jam(i), [["Lem Super Uji", 1000, 1, 1000], ["Lem Super Uji", 1000, 2, 2000]], { total: 3000, ubah: (r, b) => { r[17] = kode[b]; } }))));
    assert.deepEqual(n.map((x) => x.retur), ["RT-1", "RT-1", "RT-1", ""]);
  });
  it("a day with more than 20% returns, and at least 3 of them, is not COCOK and fails the run", async () => {
    const d = await salinan("putar_banyak_retur");
    // D1: 3 returns of 10 notas (30%). D2: 3 of 15 (exactly 20%). D3: 2 of 4 (50%, but only two)
    const hari = (awal, h, n, retur) => Array.from({ length: n }, (_, i) => nota(`TQ-${awal}${i}`, h, `09:${10 + i}`, [["Lem Super Uji", 1000, 1, 1000]], { total: 1000, retur: i < retur ? "RT-1" : null }));
    const jual = berkas("banyak-retur.xlsx", [...hari("A", D1, 10, 3), ...hari("B", D2, 15, 3), ...hari("C", D3, 4, 2)]);
    const c = jalan(d.url, ["--penjualan", jual, "--coba", "--batas-lewati", "100"]); // no option raises this limit
    assert.equal(c.status, 1, c.semua);
    assert.match(c.keluar, /2026-11-30 {2}TERLALU BANYAK RETUR {2}7 nota to replay, 3 skipped \(3 of 10 are returns, limit 20%\)\n2026-12-01 {2}12 nota/);
    const h = jalan(d.url, ["--penjualan", jual, "--laporan", lap("banyak-retur.txt")]);
    assert.equal(h.status, 1, h.semua);
    assert.match(h.keluar, /2026-11-30 {2}TERLALU BANYAK RETUR {2}7 nota replayed, 0 refused, 3 skipped \(3 of 10 are returns, limit 20%\)\n2026-12-01 {2}COCOK {2}12 nota replayed, 0 refused, 3 skipped\n2026-12-02 {2}COCOK {2}2 nota replayed, 0 refused, 2 skipped\n/);
    assert.match(barisAkhir(h), /^NOT passed: 21 of 29 notas compared; 8 not compared\./);
    assert.match(baca("banyak-retur.txt"), /2026-11-30: TERLALU BANYAK RETUR \| .*app Rp 7\.000 \| Toqoo Rp 7\.000/);
  });
  it("a sold line with neither No Invoice nor Nama SKU stops the run; a total row and a blank row do not", async () => {
    const d = await salinan("putar_tanpa_no_nama");
    const kosong = (isi) => { const r = KOLOM.map(() => null); for (const [k, v] of Object.entries(isi)) r[KOLOM.indexOf(k)] = v; return [r]; };
    // 2 x 5.000 = 10.000 of sales on D2 that no invoice and no name points to
    const jual = berkas("tanpa-no-nama.xlsx", [lem("TQ-Y1", D1, "09:00"), nota(null, D2, "10:00", [[null, 5000, 2, 10000]], { total: 10000 })]);
    const h = jalan(d.url, ["--penjualan", jual]);
    assert.equal(h.status, 1, h.semua);
    assert.equal(h.keluar.replace(/^No --laporan.*\n/, "").trimEnd(), "Laporan Penjualan has 1 lines that cannot be read. Nothing was replayed.\n  Penjualan!5: no_invoice_kosong");
    assert.equal(jalan(d.url, ["--penjualan", jual, "--coba", "--sampai", D1]).status, 0); // the line is of another day
    const tgl = serial(D1);
    const { masalah } = bacaNotaToqoo(berkas("tanpa-no-nama-2.xlsx", [lem("TQ-Y1", D1, "09:00"), kosong({ "Tgl Transaksi": tgl, "Harga Jual": 1 }), kosong({ "Tgl Transaksi": tgl, QTY: 1 }), kosong({ "Tgl Transaksi": tgl, "Gross Price": 0 }),
      kosong({ "Tgl Transaksi": tgl }), kosong({ "Total Price/Inv": 1000, "Gross Price": 1000, QTY: 1 }), [[]], kosong({ "Tgl Transaksi": "Total", "Gross Price": 1000 })]));
    assert.deepEqual(masalah.map((m) => [m.baris, m.kode, m.hari]), [[5, "no_invoice_kosong", D1], [6, "no_invoice_kosong", D1], [7, "no_invoice_kosong", D1]]);
  });
  it("the report says which cell cannot be read, how it is stored and why; the terminal keeps to the count", async () => {
    const d = await salinan("putar_sel_rusak");
    const jual = berkas("sel-rusak.xlsx", [lem("TQ-Z0", D1, "09:00"),
      nota("TQ-Z1", D1, "10:00", [["Lem Super Uji", 1000, 1, 1000], ["Lem Super Uji", 1000, 3.3000000000000003, 3300]], { total: 4300 }), // 1,1 x 3 as a spreadsheet works it out
      nota("TQ-Z2", D1, "11:00", [["Lem Super Uji", null, 1, 1000.5]], { total: 1000 }),
      nota("TQ-Z3", D1, "12:00", [["Lem Super Uji", 1000, 1, 1000], ["Lem Super Uji", 1000, 2, 2000]], { total: "tiga ribu" })]);
    const h = jalan(d.url, ["--penjualan", jual, "--coba", "--laporan", lap("sel-rusak.txt")]);
    assert.equal(h.status, 1, h.semua);
    assert.match(h.keluar, /skipped, angka tidak terbaca: 3\n/);
    assert.doesNotMatch(h.keluar, /3\.3|desimal|tiga ribu|Harga Jual/);
    const t = baca("sel-rusak.txt");
    for (const x of ["TQ-Z1 | 2026-11-30 | Tgl Input 2026-11-30 10:00:00 | Total Price/Inv Rp 4.300 | Penjualan!6: QTY 3.3000000000000003: lebih dari 3 desimal\n",
      "| Penjualan!7: Harga Jual (kosong): kosong; Penjualan!7: Gross Price 1000.5: harus rupiah bulat (ada pecahan)\n", "| Penjualan!8: Total Price/Inv tiga ribu: bukan angka\n"]) assert.ok(t.includes(x), `${x}\n${t}`);
  });
  it("a day missing inside the file is warned about without --dari and --sampai too, and with only one of them", async () => {
    const d = await salinan("putar_bolong");
    const jual = berkas("bolong.xlsx", [lem("TQ-H1", D1, "09:00"), lem("TQ-H2", D3, "09:00")]);
    for (const [args, kosong] of [[[], [D2]], [["--sampai", D4], [D2, D4]], [["--dari", "2026-11-29"], ["2026-11-29", D2]]]) {
      const h = jalan(d.url, ["--penjualan", jual, "--coba", ...args]);
      assert.equal(h.status, 0, h.semua);
      assert.ok(h.keluar.includes(`WARNING: chosen days without any nota in the file (shop closed, or missing from the export?): ${kosong.join(", ")}\n`), h.keluar);
      assert.equal(barisAkhir(h), `Ready for the real run: 2 of 2 notas to replay; 0 left out. Days to replay: 2 (2026-11-30 to 2026-12-02). Chosen days without any nota: ${kosong.length}.`);
    }
    const h = jalan(d.url, ["--penjualan", jual]);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /export\?\): 2026-12-01\n/);
    assert.match(h.keluar, /WARNING: go-live check 4 wants two weeks of sales \(at least 12 days with notas\); days compared: 2\n/);
  });
  it("a wrong year in the file does not fill the terminal with days; the report has them all", async () => {
    const d = await salinan("putar_tahun");
    const h = jalan(d.url, ["--penjualan", berkas("tahun.xlsx", [lem("TQ-T1", D1, "09:00"), lem("TQ-T2", "2027-11-30", "09:00")]), "--coba", "--laporan", lap("tahun.txt")]);
    assert.match(h.keluar, /export\?\): 2026-12-01, [^\n]*, 2026-12-31 and 333 more\n/); // 364 days between the two, 31 of them shown
    assert.match(baca("tahun.txt"), /2026-12-01, [^\n]*, 2027-11-29\n/);
  });
  it("two weeks with a closed Sunday (go-live check 4) pass without the two-weeks warning; 11 days get it", async () => {
    const d = await salinan("putar_dua_pekan");
    // Mon 30 Nov to Sat 12 Dec without Sun 6 Dec: 12 days, one nota of 1.000 each
    const hari = Array.from({ length: 13 }, (_, i) => (i === 0 ? D1 : `2026-12-${String(i).padStart(2, "0")}`)).filter((x) => x !== "2026-12-06");
    const jual = berkas("pekan.xlsx", hari.map((x, i) => lem(`TQ-W${i}`, x, "09:00")));
    const c = jalan(d.url, ["--penjualan", jual, "--coba", "--sampai", "2026-12-11"]);
    assert.match(c.keluar, /WARNING: go-live check 4 wants two weeks of sales \(at least 12 days with notas\); days to replay: 11\n/);
    const h = jalan(d.url, ["--penjualan", jual]);
    assert.equal(h.status, 0, h.semua);
    assert.doesNotMatch(h.keluar, /go-live check 4/);
    assert.equal(barisAkhir(h), "12 of 12 notas compared, all COCOK; 0 not compared. Days compared: 12 (2026-11-30 to 2026-12-12). Chosen days without any nota: 1.");
  });
  it("an invoice number with two dates counts as skipped on both days, so a day that has nothing else is TIDAK DIUJI", async () => {
    const d = await salinan("putar_dua_tanggal");
    // D1: ten notas of 1.000 (10.000) and one line of TQ-X; D2: only the other line of TQ-X
    const jual = berkas("dua-tanggal.xlsx", [...sepuluh((i) => lem(`TQ-I${i}`, D1, jam(i))), lem("TQ-X", D1, "20:00"), lem("TQ-X", D2, "09:00")]);
    const sehari = jalan(d.url, ["--penjualan", jual, "--coba", "--sampai", D1]); // D2 is not chosen
    assert.equal(sehari.status, 0, sehari.semua);
    assert.doesNotMatch(sehari.keluar, /2026-12-01/);
    const h = jalan(d.url, ["--penjualan", jual, "--laporan", lap("dua-tanggal.txt")]);
    assert.equal(h.status, 1, h.semua);
    assert.match(h.keluar, /2026-11-30 {2}COCOK {2}10 nota replayed, 0 refused, 1 skipped\n2026-12-01 {2}TIDAK DIUJI {2}0 nota replayed, 0 refused, 1 skipped \(1 of 1 for a mapping reason, limit 10%\)\n/);
    assert.match(h.keluar, /skipped, Tgl Transaksi tidak sama: 1\n/);
    assert.match(barisAkhir(h), /^NOT passed: 10 of 11 notas compared; 1 not compared\. Days compared: 1 \(2026-11-30 to 2026-11-30\)\./);
    assert.match(baca("dua-tanggal.txt"), /2026-11-30: COCOK .*app Rp 10\.000 \| Toqoo Rp 10\.000/);
  });
  it("an unreadable figure gives its day its own word and fails the run, also on a line whose name or unit is unknown", async () => {
    const d = await salinan("putar_angka");
    // one nota of ten per day has the price "abc" (10%, within the limit): D1 a known item, D2 an unknown name, D3 an
    // unknown unit; the other nine are 1.000 each, 9.000 a day. D4: nothing but such a nota
    const rusak = (no, hari, nama) => nota(no, hari, "20:00", [[nama, "abc", 1, 1000]], { total: 1000 });
    const jual = berkas("angka.xlsx", [
      ...[[D1, "Lem Super Uji"], [D2, "Barang Hilang Uji"], [D3, "Baut Dua Satuan Uji"]].flatMap(([hari, nama], n) =>
        [...sepuluh((i) => i).slice(1).map((i) => lem(`TQ-J${n}${i}`, hari, jam(i))), rusak(`TQ-K${n}`, hari, nama)]),
      rusak("TQ-K3", D4, "Lem Super Uji")]);
    const c = jalan(d.url, ["--penjualan", jual, "--coba", "--sampai", D1]);
    assert.equal(c.status, 1);
    assert.match(c.keluar, /2026-11-30 {2}ANGKA TIDAK TERBACA {2}9 nota to replay, 1 skipped\n/);
    const h = jalan(d.url, ["--penjualan", jual, "--laporan", lap("angka.txt")]);
    assert.equal(h.status, 1, h.semua);
    for (const hari of [D1, D2, D3]) assert.ok(h.keluar.includes(`${hari}  ANGKA TIDAK TERBACA  9 nota replayed, 0 refused, 1 skipped\n`), h.keluar);
    assert.ok(h.keluar.includes(`${D4}  ANGKA TIDAK TERBACA  0 nota replayed, 0 refused, 1 skipped\n`), h.keluar);
    assert.match(h.keluar, /skipped, angka tidak terbaca: 4\n/);
    assert.match(barisAkhir(h), /^NOT passed: 27 of 31 notas compared; 4 not compared\./);
    assert.doesNotMatch(h.keluar, /COCOK/);
    assert.match(baca("angka.txt"), /2026-12-01: ANGKA TIDAK TERBACA .*app Rp 9\.000 \| Toqoo Rp 9\.000/);
  });
  it("an unreadable figure is not hidden by two dates or by differing /Inv figures either; a return stays a return", () => {
    const buruk = [["Lem Super Uji", "abc", 1, 1000], ["Lem Super Uji", 1000, 1, 1000]];
    const satu = [["Lem Super Uji", 1000, 1, 1000], ["Lem Super Uji", 1000, 1, 1000]];
    const { nota: n } = bacaNotaToqoo(berkas("sembunyi.xlsx", [
      nota("TQ-L1", D1, "09:00", buruk, { total: 2000, ubah: (r, i) => { r[1] = serial(i ? D2 : D1); } }),
      nota("TQ-L2", D1, "09:00", buruk, { total: 2000, ubah: (r, i) => { r[16] = 2000 + i; } }),
      nota("TQ-L3", D1, "09:00", satu, { total: 2000, ubah: (r, i) => { if (i) r[16] = "abc"; } }), // Total Price/Inv 2.000 and "abc"
      nota("TQ-L4", D1, "09:00", satu, { total: 2000, ubah: (r, i) => { if (i) r[16] = null; } }), // 2.000 and blank: not the same, no figure
      nota("TQ-L5", D1, "09:00", buruk, { total: 2000, retur: "RT-1" }),
    ]));
    const lewat = n.map((x) => petakanNota(x, { nama: new Map(), satuan: new Map() }, new Map()).lewati);
    assert.deepEqual(lewat, [LEWATI.angka, LEWATI.angka, LEWATI.angka, LEWATI.inv, LEWATI.retur]);
  });
  it("an invoice line without a name and with an unreadable date stops the run; a total row does not", async () => {
    const d = await salinan("putar_takbaca");
    const tanpa = (no) => nota(no, D1, "10:00", [[null, 1000, 1, 1000]], { total: 1000, ubah: (r) => { r[1] = no === "TOTAL" ? null : "tidak jelas"; } });
    const rusak = berkas("takbaca.xlsx", [lem("TQ-G1", D1, "09:00"), tanpa("TQ-G2")]);
    const h = jalan(d.url, ["--penjualan", rusak, "--dari", D1, "--sampai", D1]);
    assert.equal(h.status, 1, h.semua);
    assert.match(h.keluar, /1 lines that cannot be read\. Nothing was replayed\.\n {2}Penjualan!5: tgl_transaksi_tidak_terbaca/);
    const baik = jalan(d.url, ["--penjualan", berkas("total.xlsx", [lem("TQ-G1", D1, "09:00"), tanpa("TOTAL")])]);
    assert.equal(baik.status, 0, baik.semua);
    assert.match(baik.keluar, /1 of 1 notas compared/);
  });
});

describe("a file or an argument that is wrong", () => {
  const sebut = (h) => { assert.equal(h.status, 1, h.semua); assert.doesNotMatch(h.semua, /Budi|Rahasia|\/|uji-alat/); return h.galat.trimEnd(); };
  const tanpaDb = "postgres://127.0.0.1:1/x"; // nothing listens there: the files are read first
  it("a missing file, a folder and a damaged file are named by their option only; the report has the full text", () => {
    const hilang = lap("Budi Rahasia hilang.xlsx");
    for (const o of ["--penjualan", "--stok-toqoo"]) {
      assert.equal(sebut(jalan(tanpaDb, [o, hilang, "--laporan", lap("hilang.txt")])), `putar-ulang: the file given with ${o} cannot be read (ENOENT)`);
      assert.ok(baca("hilang.txt").includes(hilang));
    }
    assert.equal(sebut(jalan(tanpaDb, ["--penjualan", dir])), "putar-ulang: the file given with --penjualan cannot be read (EISDIR)");
    const rusak = tulisBerkas(dir, "Budi Rahasia rusak.xlsx", "bukan zip");
    assert.equal(sebut(jalan(tanpaDb, ["--stok-toqoo", rusak])), "putar-ulang: the file given with --stok-toqoo cannot be read (no .xlsx file, or damaged or too large)");
  });
  it("a workbook of another kind is named by its option only", () => {
    const salah = tulisBerkas(dir, "Tagihan Budi Rahasia.xlsx", buatXlsx([{ nama: "Budi", baris: [["Nama", "Alamat"], ["x", "y"]] }]));
    assert.equal(sebut(jalan(tanpaDb, ["--penjualan", salah])), "putar-ulang: the file given with --penjualan is not Toqoo's Laporan Penjualan: its heading row was not found");
    assert.equal(sebut(jalan(tanpaDb, ["--stok-toqoo", salah])), "putar-ulang: the file given with --stok-toqoo is not Toqoo's Laporan Stok Aktual: its heading row was not found");
  });
  it("a report that cannot be written, a stray argument and an unknown option do not show what was typed", () => {
    assert.equal(sebut(jalan(tanpaDb, ["--laporan", path.join(dir, "Budi Rahasia", "l.txt")])), "putar-ulang: --laporan: the report cannot be written there (ENOENT)");
    assert.equal(sebut(jalan(tanpaDb, ["Budi"])), "putar-ulang: unexpected argument (not shown). A path with a space needs quotes.");
    for (const x of ["--Budi=1", "-B"]) assert.equal(sebut(jalan(tanpaDb, [x])), "putar-ulang: unknown option (not shown). A path with a space needs quotes.");
  });
  it("pesanAman gives only the code and the call of a system error", () => {
    assert.equal(pesanAman(Object.assign(new Error("ENOENT: no such file or directory, open '/x/Budi.xlsx'"), { code: "ENOENT", syscall: "open" })), "ENOENT (open)");
  });
});

describe("twin items (kembaran)", () => {
  // Pairs: TOKO2's item names the CV's as its twin; the Toqoo name sits on one of the two
  let d;
  before(async () => {
    d = await salinan("putar_kembar");
    const { CV, TOKO2 } = TOKO_ID;
    await aksiPada(d.k, TOKO2, "simpan_toko", { versi: 1, mulai_jual: D1, stok_minus: "peringatan", batas_diskon_bebas: 9e12, batas_diskon_bebas_persen: 100, batas_ongkir_bebas: 100_000_000 });
    await aksiPada(d.k, TOKO2, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: D1, pkp: false });
    const barang = (toko, kode, satuan, kembaran, toqoo) => aksiPada(d.k, toko, "simpan_barang", { versi: 1, satuan: [{ id: null, satuan, isi: "1" }], kode_toqoo: toqoo ? [toqoo] : [],
      barang: { id: null, kode, nama: `Barang ${kode}`, kategori: "Uji", satuan_dasar: satuan, qty_pecahan_boleh: false, ...(kembaran ? { kembaran_kode: kembaran } : {}) } });
    const nama = (toko, kode, n) => aksiPada(d.k, toko, "impor_barang", { versi: 1, batch_impor: `uji-${kode}`, toqoo: [{ baris: 2, kode_toqoo: kode, nama_toqoo: n }] });
    await barang(TOKO2, "PU-C-P", "kaleng", "PU-C"); // the CV's PU-C holds "Lem Super Uji"
    await barang(CV, "PU-K", "kaleng");
    await barang(TOKO2, "PU-K-P", "kaleng", "PU-K", "TQ-PU-K"); // here TOKO2's item holds the name
    await nama(TOKO2, "TQ-PU-K", "Lem Kuning Uji");
    await barang(TOKO2, "PU-A-P", "batang", "PU-A", "TQ-PU-A-P"); // a name of its own: the twin's is not taken
    await nama(TOKO2, "TQ-PU-A-P", "Papan Lama Uji");
    await barang(TOKO2, "PU-D-P", "buah", "PU-D"); // takes "Engsel Kuat Uji", which PU-Z has too
    await barang(TOKO2, "PU-Z", "buah", null, "TQ-PU-Z");
    await nama(TOKO2, "TQ-PU-Z", "Engsel Kuat Uji");
    await barang(TOKO2, "PU-B-P", "lembar", "PU-B"); // its twin is switched off
    const b = (await d.k.query("SELECT b.id, s.id AS satuan FROM barang b JOIN satuan_jual s ON s.barang_id = b.id WHERE b.kode = 'PU-B'")).rows[0];
    await aksiPada(d.k, CV, "simpan_barang", { versi: 1, barang: { id: b.id, kode: "PU-B", nama: "Barang PU-B", kategori: "Uji", satuan_dasar: "lembar", qty_pecahan_boleh: false, aktif: false },
      satuan: [{ id: b.satuan, satuan: "lembar", isi: "1" }], kode_toqoo: ["TQ-PU-B"] });
  });
  const satu = (no, hari, jam, nama, harga, qty) => nota(no, hari, jam, [[nama, harga, qty, harga * qty]], { total: harga * qty });

  it("an item without a Toqoo name of its own is sold under the name of its twin, from either end of the link", async () => {
    // TOKO2: 3 x 12.500 = 37.500 on PU-C-P (name on the CV's item) + 2 x 4.000 = 8.000 on PU-K-P = 45.500
    const dua = tulisBerkas(dir, "kembar-dua.xlsx", laporanPenjualan([satu("TQ-M1", D1, "09:00", "Lem Super Uji", 12500, 3), satu("TQ-M2", D1, "10:00", "Lem Kuning Uji", 4000, 2)]));
    const h = jalan(d.url, ["--penjualan", dua, "--toko", "TOKO2", "--laporan", lap("kembar.txt")]);
    assert.equal(h.status, 0, h.semua);
    assert.match(baca("kembar.txt"), /2026-11-30: COCOK \| 2 nota replayed, 0 refused, 0 skipped \| app Rp 45\.500 \| Toqoo Rp 45\.500 \| selisih Rp 0/);
    // the CV: 2 x 4.000 = 8.000 on PU-K, whose name sits on TOKO2's item
    const cv = tulisBerkas(dir, "kembar-cv.xlsx", laporanPenjualan([satu("TQ-M3", D1, "09:00", "Lem Kuning Uji", 4000, 2)]));
    const c = jalan(d.url, ["--penjualan", cv]);
    assert.equal(c.status, 0, c.semua);
    const jual = (await d.k.query("SELECT t.kode AS toko, b.kode_barang AS barang, n.total::text AS total FROM nota n JOIN toko t ON t.id = n.toko_id JOIN baris_nota b ON b.nota_id = n.id ORDER BY 1, 2")).rows;
    assert.deepEqual(jual, [{ toko: "CV", barang: "PU-K", total: "8000" }, { toko: "TOKO2", barang: "PU-C-P", total: "37500" }, { toko: "TOKO2", barang: "PU-K-P", total: "8000" }]);
  });
  it("a name that then fits two items is nama ganda; a name of its own or a twin switched off gives none", () => {
    const jual = tulisBerkas(dir, "kembar-lewat.xlsx", laporanPenjualan([satu("TQ-N1", D2, "09:00", "Engsel Kuat Uji", 7000, 1), satu("TQ-N2", D2, "10:00", "Papan Jati Uji", 25000, 1), satu("TQ-N3", D2, "11:00", "Lembar Kilap Uji", 40000, 1)]));
    const h = jalan(d.url, ["--penjualan", jual, "--toko", "TOKO2", "--coba"]);
    assert.equal(h.status, 1, h.semua);
    assert.match(h.keluar, /skipped, nama ganda: 1\n {2}skipped, nama tidak cocok: 2\n/);
  });
});

describe("a run that is cut off", () => {
  // D1: three Lem notas (1.001, 1.002, 1.003), one of them held in the database; D2: one (1.004). Lem's own price is 77.000
  let jual;
  before(() => {
    jual = tulisBerkas(dir, "putus.xlsx", laporanPenjualan([1, 2, 3, 4].map((i) => nota(`TQ-P${i}`, i < 4 ? D1 : D2, `${8 + i}:00`, [["Lem Super Uji", 1000 + i, 1, 1000 + i]], { total: 1000 + i }))));
  });
  const tunggu = async (syarat) => {
    for (let i = 0; i < 300; i++) {
      if (await syarat()) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.fail("waited 15 seconds in vain");
  };
  /** Starts the replay and sends `sinyal` while the nota of `total` is being saved. */
  async function putus(nama, sinyal, total) {
    const d = await salinan(nama);
    await d.k.query(`CREATE FUNCTION uji_tidur() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.total = ${total} THEN PERFORM pg_sleep(2); END IF; RETURN NEW; END $$`);
    await d.k.query("CREATE TRIGGER uji_tidur BEFORE INSERT ON nota FOR EACH ROW EXECUTE FUNCTION uji_tidur()");
    const tidur = async () => (await d.k.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event = 'PgSleep'")).rows[0].n > 0;
    const anak = spawn(process.execPath, [path.join(AKAR, ALAT), "--penjualan", jual, "--stok-toqoo", berkasStok, "--toko", "CV", "--laporan", lap(`${nama}.txt`),
      "--url", d.url, "--peran", PEMILIK_UJI, "--lingkungan", "lokal"], { cwd: AKAR });
    let keluar = "";
    anak.stdout.on("data", (x) => (keluar += x));
    anak.stderr.on("data", (x) => (keluar += x));
    const selesai = new Promise((r) => anak.on("close", (status, s) => r({ status, sinyal: s })));
    await tunggu(tidur);
    anak.kill(sinyal);
    const akhir = await selesai;
    await tunggu(async () => !(await tidur()));
    await d.k.query("DROP TRIGGER uji_tidur ON nota");
    TOTAL_TERLIHAT.push(keluar.split("\n").filter((b) => !b.startsWith("putar-ulang on ")).join("\n"));
    return { ...d, ...akhir, keluar, laporan: baca(`${nama}.txt`) };
  }
  const laciTerbuka = async (k) => (await k.query("SELECT count(*)::int AS n FROM sesi_kas WHERE toko_terbuka IS NOT NULL")).rows[0].n;

  it("killed outright: today's prices are as before, also after the next run, and the report says which day was under way", async () => {
    const p = await putus("putar_mati", "SIGKILL", 1003);
    assert.equal(p.sinyal, "SIGKILL");
    assert.equal((await hargaKini(p.k))["PU-C/kaleng"], "77000", "today's price after the kill");
    assert.match(p.laporan, /The replay has not finished: it was replaying 2026-11-30/);
    const h = jalan(p.url, ["--penjualan", jual]);
    assert.equal(h.status, 1);
    assert.match(h.galat, /drawer session of 2026-11-30 is still open/);
    const v = jalan(p.url, ["--penjualan", jual, "--dari", D2]);
    assert.equal(v.status, 0, v.semua);
    assert.equal((await hargaKini(p.k))["PU-C/kaleng"], "77000", "today's price after the next run");
  });
  // stopped during the second nota: 1.001 + 1.002 = 2.003 saved, and a day that was cut off is not "compared"; stopped during
  // the third: the day is whole (3.006) and only D2 is left
  for (const [sinyal, total, tersimpan, hari1, putusan, lapor] of /** @type {const} */ ([
    ["SIGINT", 1002, ["1001", "1002"], /2026-11-30 {2}SELISIH {2}2 nota replayed, 0 refused, 0 skipped, 1 not replayed {2}\(stopped: by hand\)\n/, /NOT passed: 0 of 4 notas compared; 4 not compared\./, "2 nota, Rp 2.003"],
    ["SIGTERM", 1003, ["1001", "1002", "1003"], /2026-11-30 {2}COCOK {2}3 nota replayed, 0 refused, 0 skipped\n/, /NOT passed: 3 of 4 notas compared; 1 not compared\./, "3 nota, Rp 3.006"]])) {
    it(`stopped with ${sinyal}: the nota under way is finished, the drawer closed, and the report says what was saved`, async () => {
      const p = await putus(`putar_${sinyal.toLowerCase()}`, sinyal, total);
      assert.equal(p.status, 1, p.keluar);
      assert.equal((await hargaKini(p.k))["PU-C/kaleng"], "77000");
      assert.equal(await laciTerbuka(p.k), 0);
      assert.deepEqual((await notaTersimpan(p.k, D1)).map((n) => n.total), tersimpan);
      assert.deepEqual(await notaTersimpan(p.k, D2), []);
      assert.match(p.keluar, hari1);
      assert.match(p.keluar, /2026-12-01 {2}BELUM DIPUTAR {2}0 nota replayed, 0 refused, 0 skipped, 1 not replayed\n/);
      assert.match(p.keluar, putusan);
      assert.ok(p.laporan.includes(`The replay was cut off. Saved in this database before that:\n  2026-11-30: ${lapor}, drawer session closed\n`), p.laporan);
    });
  }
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
  it("an item's import price is its first sale price above 0, never 0", () => {
    const b = (nama, harga, baris) => ({ baris, nama, kunci: nama.toLowerCase(), qty: 1000n, harga });
    const jual = [{ hari: D1, ms: 1, telat: false, baris: [b("Lem Uji", 0n, 4), b("Lem Uji", null, 5), b("Lem Uji", 5000n, 6), b("Lem Uji", 4000n, 7), b("Bonus Uji", 0n, 8), b("Kabur Uji", null, 9)] }];
    const r = rencanaBarang(jual, jual, ["lem uji", "bonus uji", "kabur uji"].map((kunci) => ({ kunci, satuan: new Set(["bh"]) })));
    assert.deepEqual(r.barang.map((x) => [x.nama, x.harga]), [["Lem Uji", 5000n]]);
    assert.deepEqual(r.tidakDibuat, ["Bonus Uji", "Kabur Uji"].map((nama) => ({ nama, sebab: "tidak ada Harga Jual di atas 0 yang terbaca" })));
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
