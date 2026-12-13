// tools/lib/contoh-latihan.mjs: the sample data of the practice database, loaded into a scratch local database with
// every migration, one invented owner and two invented stores. Invented data only.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import { aturDasarLatihan, muatContoh } from "../lib/contoh-latihan.mjs";
import { terapkanSql } from "../lib/migrasi.mjs";
import { PEMILIK_UJI, bukaKlien, dbBaru, siapkanServer } from "./bantu.mjs";

const UID = "uid-pemilik-contoh";
const TOKO = { CV: "00000000-0000-4000-8000-0000000000c1", TOKO2: "00000000-0000-4000-8000-0000000000c2" };

let db;
let k;
before(async () => {
  await siapkanServer();
  db = await dbBaru("contoh");
  k = await bukaKlien(db.url);
  await k.query(`SET ROLE ${PEMILIK_UJI}`);
  await terapkanSql(k, { lingkungan: "lokal", cetak: () => {} });
  await k.query("SELECT pasang_awal($1, $2, $3::jsonb)", [UID, "Pemilik Contoh", JSON.stringify([
    { id: TOKO.CV, kode: "CV", nama: "CV Uji Contoh", nama_nota: "CV UJI CONTOH", awalan_nota: "CV", mulai_jual: "2026-12-01", laporan_pemilik_saja: false },
    { id: TOKO.TOKO2, kode: "TOKO2", nama: "Toko Uji Contoh Dua", nama_nota: "TOKO UJI CONTOH DUA", awalan_nota: "TD", mulai_jual: "2026-12-01", laporan_pemilik_saja: true },
  ])]);
});
after(async () => {
  await k?.end();
  await db?.hapus();
});

const hitung = async (sql, param = []) => (await k.query(sql, param)).rows[0].n;
const TABEL = ["barang", "satuan_jual", "harga", "pelanggan", "syarat_pelanggan_toko", "pengaturan_pajak", "batch_saldo_awal",
  "lapisan_stok", "mutasi_stok", "permintaan_aksi", "log_audit"];
async function jejak() {
  const r = await k.query(TABEL.map((t) => `SELECT '${t}' AS t, count(*)::int AS n FROM ${t}`).join(" UNION ALL "));
  return Object.fromEntries(r.rows.map((x) => [x.t, x.n]));
}

describe("muatContoh", () => {
  let ringkas;

  it("loads the sample set once into the empty database", async () => {
    assert.equal(await hitung("SELECT count(*)::int AS n FROM barang"), 0);
    ringkas = await muatContoh(k, { uid: UID, toko: TOKO });
    assert.deepEqual(ringkas, { dilewati: false, barang: 24, pelanggan: 4, stok: 12 });
    // 12 items in each store (an item belongs to one store)
    for (const t of Object.values(TOKO)) {
      assert.equal(await hitung("SELECT count(*)::int AS n FROM barang WHERE toko_id = $1", [t]), 12);
    }
    // every code and name is the invented pattern
    assert.equal(await hitung("SELECT count(*)::int AS n FROM barang WHERE nama NOT LIKE 'Contoh %' OR kode !~ '^(CTH-[0-9]{3}(-P)?|CTD-[0-9]{3})$'"), 0);
    // the CV has CTH-001..012 and nothing else; TOKO2 has CTH-001-P..010-P and CTD-001, CTD-002
    assert.equal(await hitung("SELECT count(*)::int AS n FROM barang WHERE toko_id = $1 AND kode ~ '^CTH-[0-9]{3}$'", [TOKO.CV]), 12);
    assert.equal(await hitung("SELECT count(*)::int AS n FROM barang WHERE toko_id = $1 AND kode ~ '^CTH-[0-9]{3}-P$'", [TOKO.TOKO2]), 10);
    assert.equal(await hitung("SELECT count(*)::int AS n FROM barang WHERE toko_id = $1 AND kode ~ '^CTD-[0-9]{3}$'", [TOKO.TOKO2]), 2);
    // the 4 customers and the Umum row of the migrations
    assert.equal(await hitung("SELECT count(*)::int AS n FROM pelanggan WHERE kode LIKE 'CTP-%'"), 4);
    assert.equal(await hitung("SELECT count(*)::int AS n FROM pelanggan WHERE nama NOT LIKE 'Contoh %' AND kode LIKE 'CTP-%'"), 0);
    assert.equal(await hitung("SELECT count(*)::int AS n FROM pelanggan WHERE jenis_identitas = 'npwp' AND nomor_identitas = '9999999999999999'"), 1);
    // terms per store: the tempo customer in the CV only (limit 10,000,000, 30 days), the tukang customer in both
    assert.equal(await hitung(`SELECT count(*)::int AS n FROM syarat_pelanggan_toko s JOIN pelanggan p ON p.id = s.pelanggan_id
      WHERE p.kode = 'CTP-002' AND s.toko_id = $1 AND s.tempo_boleh AND s.limit_tempo = 10000000 AND s.lama_tempo_hari = 30`, [TOKO.CV]), 1);
    assert.equal(await hitung("SELECT count(*)::int AS n FROM syarat_pelanggan_toko WHERE tingkat_harga = 'tukang'"), 2);
  });

  it("the CV has no stock but one EMPTY stock batch; TOKO2 has positive stock for every item in the one batch CONTOH-1", async () => {
    assert.equal(await hitung("SELECT count(*)::int AS n FROM lapisan_stok WHERE toko_id = $1", [TOKO.CV]), 0);
    assert.equal(await hitung("SELECT count(*)::int AS n FROM mutasi_stok WHERE toko_id = $1", [TOKO.CV]), 0);
    // spec decision 326: the empty batch lets purchases, adjustments and counts start (else STOK_AWAL_BELUM_DIMUAT)
    assert.equal(await hitung("SELECT count(*)::int AS n FROM batch_saldo_awal WHERE toko_id = $1", [TOKO.CV]), 1);
    assert.equal(await hitung(`SELECT count(*)::int AS n FROM batch_saldo_awal WHERE toko_id = $1 AND jenis = 'stok'
      AND nomor_batch = 'CONTOH-1' AND jumlah_baris = 0 AND total_nilai = 0`, [TOKO.CV]), 1);
    assert.equal(await hitung("SELECT coalesce(sum(qty_sisa), 0)::int AS n FROM lapisan_stok WHERE toko_id = $1", [TOKO.CV]), 0);
    // the two stores' batches have different file hashes
    assert.equal(await hitung("SELECT count(DISTINCT berkas_sha256)::int AS n FROM batch_saldo_awal"), 2);
    assert.equal(await hitung(`SELECT count(*)::int AS n FROM barang b WHERE b.toko_id = $1
      AND (SELECT coalesce(sum(l.qty_sisa), 0) FROM lapisan_stok l WHERE l.barang_id = b.id) > 0`, [TOKO.TOKO2]), 12);
    assert.equal(await hitung("SELECT count(*)::int AS n FROM lapisan_stok WHERE toko_id = $1", [TOKO.TOKO2]), 12);
    assert.equal(await hitung("SELECT count(*)::int AS n FROM batch_saldo_awal WHERE toko_id = $1", [TOKO.TOKO2]), 1);
    assert.equal(await hitung(`SELECT count(*)::int AS n FROM batch_saldo_awal WHERE toko_id = $1 AND jenis = 'stok'
      AND nomor_batch = 'CONTOH-1' AND jumlah_baris = 12`, [TOKO.TOKO2]), 1);
    // the old stock of item 2 is small, so the switch-over can be practised at once
    assert.equal(await hitung("SELECT sum(l.qty_sisa)::int AS n FROM lapisan_stok l JOIN barang b ON b.id = l.barang_id WHERE b.kode = 'CTH-002-P'"), 3);
  });

  it("every CTH-nnn-P names CTH-nnn of the CV as its twin; items 11 and 12 have no twin", async () => {
    // all 10 twins point at the CV item with the same number
    assert.equal(await hitung(`SELECT count(*)::int AS n FROM barang p JOIN barang c ON c.id = p.kembaran_id
      WHERE p.kode ~ '^CTH-[0-9]{3}-P$' AND p.toko_id = $1 AND c.toko_id = $2 AND p.kode = c.kode || '-P'`, [TOKO.TOKO2, TOKO.CV]), 10);
    assert.equal(await hitung("SELECT count(*)::int AS n FROM barang WHERE kode ~ '-P$' AND kembaran_id IS NULL"), 0);
    // the twin numbers are 001..010
    const nomor = (await k.query("SELECT kode FROM barang WHERE kode ~ '-P$' ORDER BY kode")).rows.map((r) => r.kode);
    assert.deepEqual(nomor, Array.from({ length: 10 }, (_, i) => `CTH-${String(i + 1).padStart(3, "0")}-P`));
    // the CV items 11 and 12 have no twin, and neither do the CTD items
    assert.equal(await hitung("SELECT count(*)::int AS n FROM barang WHERE kembaran_id IN (SELECT id FROM barang WHERE kode IN ('CTH-011', 'CTH-012'))"), 0);
    assert.equal(await hitung("SELECT count(*)::int AS n FROM barang WHERE kode LIKE 'CTD-%' AND kembaran_id IS NOT NULL"), 0);
    // the link is kept on the TOKO2 side only
    assert.equal(await hitung("SELECT count(*)::int AS n FROM barang WHERE toko_id = $1 AND kembaran_id IS NOT NULL", [TOKO.CV]), 0);
  });

  it("gives every item a current Standar price on every unit; the two stores never mix", async () => {
    // every unit has a Standar price, and the two other tiers
    assert.equal(await hitung(`SELECT count(*)::int AS n FROM satuan_jual s WHERE NOT EXISTS (
      SELECT 1 FROM harga h WHERE h.satuan_jual_id = s.id AND h.tingkat = 'standar' AND h.harga > 0)`), 0);
    assert.equal(await hitung("SELECT count(*)::int AS n FROM harga"), 24 * 2 * 3);
    // no sale price below its cost layer (a sanity check of the invented numbers)
    assert.equal(await hitung(`SELECT count(*)::int AS n FROM harga h JOIN satuan_jual s ON s.id = h.satuan_jual_id
      JOIN lapisan_stok l ON l.barang_id = s.barang_id WHERE h.harga < l.biaya_satuan * s.isi`), 0);
    // stores never mix: a store's prices and layers belong to its own items
    assert.equal(await hitung("SELECT count(*)::int AS n FROM harga h JOIN barang b ON b.id = h.barang_id WHERE b.toko_id <> h.toko_id"), 0);
    assert.equal(await hitung("SELECT count(*)::int AS n FROM lapisan_stok l JOIN barang b ON b.id = l.barang_id WHERE b.toko_id <> l.toko_id"), 0);
  });

  it("TOKO2 blocks negative stock; the CV keeps its default warning", async () => {
    const r = await k.query("SELECT kode, stok_minus FROM toko ORDER BY kode");
    assert.deepEqual(r.rows.map((x) => [x.kode, x.stok_minus]), [["CV", "peringatan"], ["TOKO2", "blokir"]]);
  });

  it("sets the tax: the CV is PKP, TOKO2 is not", async () => {
    const r = await k.query("SELECT t.kode, p.pkp, p.berlaku_mulai::text AS mulai FROM pengaturan_pajak p JOIN toko t ON t.id = p.toko_id ORDER BY t.kode");
    assert.equal(r.rowCount, 2);
    assert.deepEqual(r.rows.map((x) => [x.kode, x.pkp]), [["CV", true], ["TOKO2", false]]);
    // from 2026-12-01, or from the day of the load when that is later (a tax row cannot be dated in the past)
    const hariIni = (await k.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
    for (const x of r.rows) assert.equal(x.mulai, hariIni > "2026-12-01" ? hariIni : "2026-12-01");
  });

  it("a purchase of CTH-011 in the CV is accepted (no STOK_AWAL_BELUM_DIMUAT) and raises its stock", async () => {
    const aksiPemilik = async (nama, toko, muatan) => (await k.query(
      "SELECT jalankan_aksi_pipa($1, $2, $3::uuid, $4::uuid, $5::jsonb) AS j", [nama, UID, toko, crypto.randomUUID(), JSON.stringify(muatan)])).rows[0].j;
    const s = await aksiPemilik("simpan_supplier", TOKO.CV, { versi: 1, supplier: { id: null, nama: "Pemasok Contoh Uji", pkp: false, harga_termasuk_ppn: false, tempo_hari: 14 } });
    assert.equal(s.ok, true, JSON.stringify(s));
    const b = (await k.query(`SELECT b.id AS barang, sj.id AS satuan FROM barang b JOIN satuan_jual sj ON sj.barang_id = b.id
      WHERE b.kode = 'CTH-011' AND b.toko_id = $1 AND sj.satuan = 'meter'`, [TOKO.CV])).rows[0];
    const stok = () => hitung("SELECT coalesce(sum(qty_sisa), 0)::int AS n FROM lapisan_stok WHERE barang_id = $1", [b.barang]);
    assert.equal(await stok(), 0);
    // a document cannot be dated in the future, so the purchase is dated today (WIB)
    const hariIni = (await k.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
    const muatan = (total) => ({ versi: 1, supplier_id: s.data.supplier.id, nomor_nota: "INV-CONTOH-1", tanggal_nota: hariIni,
      tanggal_terima: hariIni, cara_bayar: "tempo", jatuh_tempo: null, harga_termasuk_ppn: false, total_tampil: total, catatan: null,
      baris: [{ barang_id: b.barang, satuan_jual_id: b.satuan, qty: "50", harga_satuan: 2500 }] });
    let j = await aksiPemilik("simpan_pembelian", TOKO.CV, muatan(1));
    if (j.kode === "TOTAL_BEDA") j = await aksiPemilik("simpan_pembelian", TOKO.CV, muatan(j.rincian.total));
    assert.equal(j.ok, true, JSON.stringify(j));
    assert.equal(await stok(), 50);
  });

  it("a second call writes nothing and says dilewati", async () => {
    const awal = await jejak();
    assert.deepEqual(await muatContoh(k, { uid: UID, toko: TOKO }), { dilewati: true });
    assert.deepEqual(await jejak(), awal);
  });

  describe("the selling order: old stock in TOKO2 first, then the CV", () => {
    const aksi = async (nama, toko, muatan, kunci = crypto.randomUUID()) => (await k.query(
      "SELECT jalankan_aksi_pipa($1, $2, $3::uuid, $4::uuid, $5::jsonb) AS j", [nama, UID, toko, kunci, JSON.stringify(muatan)])).rows[0].j;
    const barangDari = async (kode, satuan = "lembar") => (await k.query(`SELECT b.id AS barang, s.id AS satuan FROM barang b
      JOIN satuan_jual s ON s.barang_id = b.id WHERE b.kode = $1 AND s.satuan = $2`, [kode, satuan])).rows[0];
    const stok = (barang) => hitung("SELECT coalesce(sum(qty_sisa), 0)::int AS n FROM lapisan_stok WHERE barang_id = $1", [barang]);
    const muatan = (s, qty, total) => ({ versi: 1, jenis_nota: "eceran", pelanggan_id: null, tingkat_harga: null, persetujuan_tingkat_id: null,
      baris: [{ barang_id: s.barang, satuan_jual_id: s.satuan, qty: String(qty), harga_manual: null }], diskon_nota: null, ongkir: 0,
      persetujuan_ongkir_id: null, pembayaran: [{ metode: "tunai", jumlah: total, uang_diterima: null, referensi: null }],
      persetujuan_tempo_id: null, komisi: null, total_tampil: total, minta_cetak: false, salinan: null, perangkat: null, catatan: null });
    /** As a device does: the first send shows total 1, the database answers HARGA_BERUBAH with the real total. */
    async function jual(toko, s, qty) {
      const kunci = crypto.randomUUID();
      const j = await aksi("simpan_nota", toko, muatan(s, qty, 1), kunci);
      if (j.kode !== "HARGA_BERUBAH") return j;
      return aksi("simpan_nota", toko, muatan(s, qty, j.rincian.total), kunci);
    }

    it("opens a cash drawer in each store", async () => {
      for (const t of Object.values(TOKO)) {
        const sesi = await aksi("buka_sesi_kas", t, { versi: 1, modal_awal: 300000 });
        assert.equal(sesi.ok, true, JSON.stringify(sesi));
      }
    });

    it("selling CTH-001 in the CV is refused while its old stock exists: KEMBARAN_MASIH_ADA", async () => {
      const cv = await barangDari("CTH-001");
      const j = await jual(TOKO.CV, cv, 1);
      assert.equal(j.ok, false, JSON.stringify(j));
      assert.equal(j.kode, "KEMBARAN_MASIH_ADA", JSON.stringify(j));
      assert.equal(await stok(cv.barang), 0);
      assert.equal(await hitung("SELECT count(*)::int AS n FROM nota WHERE toko_id = $1", [TOKO.CV]), 0);
    });

    it("selling 2 lembar of CTH-001-P in TOKO2 works: total 2 x 135000, its stock drops by 2", async () => {
      const p = await barangDari("CTH-001-P");
      const sebelum = await stok(p.barang);
      assert.equal(sebelum, 80);
      const j = await jual(TOKO.TOKO2, p, 2);
      assert.equal(j.ok, true, JSON.stringify(j));
      assert.equal(j.data.nota.total, 2 * 135000);
      assert.equal(await stok(p.barang), sebelum - 2);
    });

    it("CTH-002-P: 3 lembar sell the old stock out, a 4th is refused, and then the CV may sell CTH-002", async () => {
      const p = await barangDari("CTH-002-P");
      const cv = await barangDari("CTH-002");
      assert.equal(await stok(p.barang), 3);
      const tiga = await jual(TOKO.TOKO2, p, 3);
      assert.equal(tiga.ok, true, JSON.stringify(tiga));
      assert.equal(await stok(p.barang), 0);
      // stok minus Blokir in TOKO2: nothing is left to sell
      const empat = await jual(TOKO.TOKO2, p, 1);
      assert.equal(empat.ok, false, JSON.stringify(empat));
      assert.equal(empat.kode, "STOK_TIDAK_CUKUP", JSON.stringify(empat));
      assert.equal(await stok(p.barang), 0);
      // the old stock is gone: the CV is no longer refused for the twin (its own stock is empty, so Peringatan lets it go negative)
      const j = await jual(TOKO.CV, cv, 1);
      assert.notEqual(j.kode, "KEMBARAN_MASIH_ADA", JSON.stringify(j));
      assert.equal(j.ok, true, `CV sale of CTH-002 refused for another reason: ${JSON.stringify(j)}`);
    });
  });

  it("a refusal throws, naming the action and the code, and leaves nothing behind", async () => {
    const lain = await dbBaru("contoh2");
    const k2 = await bukaKlien(lain.url);
    try {
      await k2.query(`SET ROLE ${PEMILIK_UJI}`);
      await terapkanSql(k2, { lingkungan: "lokal", cetak: () => {} });
      await k2.query("SELECT pasang_awal($1, $2, $3::jsonb)", [UID, "Pemilik Contoh", JSON.stringify([
        { id: TOKO.CV, kode: "CV", nama: "CV Uji", nama_nota: "CV UJI", awalan_nota: "CV", mulai_jual: "2026-12-01" },
        { id: TOKO.TOKO2, kode: "TOKO2", nama: "Toko Uji", nama_nota: "TOKO UJI", awalan_nota: "TD", mulai_jual: "2026-12-01" },
      ])]);
      // a wrong store id: the first action is refused
      await assert.rejects(muatContoh(k2, { uid: UID, toko: { CV: "00000000-0000-4000-8000-0000000000ff", TOKO2: TOKO.TOKO2 } }),
        /tambah_pengaturan_pajak: TOKO_TIDAK_DIKENAL/);
      assert.equal((await k2.query("SELECT count(*)::int AS n FROM pengaturan_pajak")).rows[0].n, 0);
      // a run that failed can be run again
      assert.equal((await muatContoh(k2, { uid: UID, toko: TOKO })).dilewati, false);
    } finally {
      await k2.end();
      await lain.hapus();
    }
  });
});

describe("aturDasarLatihan (--tanpa-contoh)", () => {
  it("sets the tax rows and TOKO2 Blokir, loads no item, and a second run adds nothing", async () => {
    const lain = await dbBaru("contoh3");
    const k3 = await bukaKlien(lain.url);
    try {
      await k3.query(`SET ROLE ${PEMILIK_UJI}`);
      await terapkanSql(k3, { lingkungan: "lokal", cetak: () => {} });
      await k3.query("SELECT pasang_awal($1, $2, $3::jsonb)", [UID, "Pemilik Contoh", JSON.stringify([
        { id: TOKO.CV, kode: "CV", nama: "CV Uji", nama_nota: "CV UJI", awalan_nota: "CV", mulai_jual: "2026-12-01" },
        { id: TOKO.TOKO2, kode: "TOKO2", nama: "Toko Uji", nama_nota: "TOKO UJI", awalan_nota: "TD", mulai_jual: "2026-12-01" },
      ])]);
      assert.deepEqual(await aturDasarLatihan(k3, { uid: UID, toko: TOKO }), { pajak: 2 });
      const r = await k3.query("SELECT t.kode, p.pkp FROM pengaturan_pajak p JOIN toko t ON t.id = p.toko_id ORDER BY t.kode");
      assert.deepEqual(r.rows.map((x) => [x.kode, x.pkp]), [["CV", true], ["TOKO2", false]]);
      const t = await k3.query("SELECT kode, stok_minus FROM toko ORDER BY kode");
      assert.deepEqual(t.rows.map((x) => [x.kode, x.stok_minus]), [["CV", "peringatan"], ["TOKO2", "blokir"]]);
      assert.equal((await k3.query("SELECT count(*)::int AS n FROM barang")).rows[0].n, 0);
      assert.deepEqual(await aturDasarLatihan(k3, { uid: UID, toko: TOKO }), { pajak: 0 });
      assert.equal((await k3.query("SELECT count(*)::int AS n FROM pengaturan_pajak")).rows[0].n, 2);
    } finally {
      await k3.end();
      await lain.hapus();
    }
  });
});
