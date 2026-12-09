// tools/lib/contoh-latihan.mjs: the sample data of the practice database, loaded into a scratch local database with
// every migration, one invented owner and two invented stores. Invented data only.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import { muatContoh } from "../lib/contoh-latihan.mjs";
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
    assert.deepEqual(ringkas, { dilewati: false, barang: 24, pelanggan: 4, stok: 24 });
    // 12 items per store (an item belongs to one store), none without a code of its own
    for (const t of Object.values(TOKO)) {
      assert.equal(await hitung("SELECT count(*)::int AS n FROM barang WHERE toko_id = $1", [t]), 12);
    }
    assert.equal(await hitung("SELECT count(*)::int AS n FROM barang WHERE nama NOT LIKE 'Contoh %' OR kode !~ '^CT[HD]-'"), 0);
    // the 4 customers and the Umum row of the migrations
    assert.equal(await hitung("SELECT count(*)::int AS n FROM pelanggan WHERE kode LIKE 'CTP-%'"), 4);
    assert.equal(await hitung("SELECT count(*)::int AS n FROM pelanggan WHERE nama NOT LIKE 'Contoh %' AND kode LIKE 'CTP-%'"), 0);
    assert.equal(await hitung("SELECT count(*)::int AS n FROM pelanggan WHERE jenis_identitas = 'npwp' AND nomor_identitas = '9999999999999999'"), 1);
    // terms per store: the tempo customer in the CV only (limit 10,000,000, 30 days), the tukang customer in both
    assert.equal(await hitung(`SELECT count(*)::int AS n FROM syarat_pelanggan_toko s JOIN pelanggan p ON p.id = s.pelanggan_id
      WHERE p.kode = 'CTP-002' AND s.toko_id = $1 AND s.tempo_boleh AND s.limit_tempo = 10000000 AND s.lama_tempo_hari = 30`, [TOKO.CV]), 1);
    assert.equal(await hitung("SELECT count(*)::int AS n FROM syarat_pelanggan_toko WHERE tingkat_harga = 'tukang'"), 2);
  });

  it("gives every item a current Standar price on every unit and positive stock in its own store", async () => {
    // every unit has a Standar price, and the two tiers
    assert.equal(await hitung(`SELECT count(*)::int AS n FROM satuan_jual s WHERE NOT EXISTS (
      SELECT 1 FROM harga h WHERE h.satuan_jual_id = s.id AND h.tingkat = 'standar' AND h.harga > 0)`), 0);
    assert.equal(await hitung("SELECT count(*)::int AS n FROM harga"), 24 * 2 * 3);
    for (const t of Object.values(TOKO)) {
      assert.equal(await hitung("SELECT count(*)::int AS n FROM barang WHERE toko_id = $1", [t]), 12);
      assert.equal(await hitung(`SELECT count(*)::int AS n FROM barang b WHERE b.toko_id = $1
        AND (SELECT coalesce(sum(l.qty_sisa), 0) FROM lapisan_stok l WHERE l.barang_id = b.id) > 0`, [t]), 12);
      assert.equal(await hitung(`SELECT count(*)::int AS n FROM batch_saldo_awal WHERE toko_id = $1 AND jenis = 'stok'
        AND nomor_batch = 'CONTOH-1' AND jumlah_baris = 12`, [t]), 1);
    }
    // no sale price below its cost layer (a sanity check of the invented numbers)
    assert.equal(await hitung(`SELECT count(*)::int AS n FROM harga h JOIN satuan_jual s ON s.id = h.satuan_jual_id
      JOIN lapisan_stok l ON l.barang_id = s.barang_id WHERE h.harga < l.biaya_satuan * s.isi`), 0);
    // stores never mix: a store's prices and layers belong to its own items
    assert.equal(await hitung("SELECT count(*)::int AS n FROM harga h JOIN barang b ON b.id = h.barang_id WHERE b.toko_id <> h.toko_id"), 0);
    assert.equal(await hitung("SELECT count(*)::int AS n FROM lapisan_stok l JOIN barang b ON b.id = l.barang_id WHERE b.toko_id <> l.toko_id"), 0);
  });

  it("sets the tax: the CV is PKP, TOKO2 is not", async () => {
    const r = await k.query("SELECT t.kode, p.pkp, p.berlaku_mulai::text AS mulai FROM pengaturan_pajak p JOIN toko t ON t.id = p.toko_id ORDER BY t.kode");
    assert.equal(r.rowCount, 2);
    assert.deepEqual(r.rows.map((x) => [x.kode, x.pkp]), [["CV", true], ["TOKO2", false]]);
    // from 2026-12-01, or from the day of the load when that is later (a tax row cannot be dated in the past)
    const hariIni = (await k.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
    for (const x of r.rows) assert.equal(x.mulai, hariIni > "2026-12-01" ? hariIni : "2026-12-01");
  });

  it("a second call writes nothing and says dilewati", async () => {
    const awal = await jejak();
    assert.deepEqual(await muatContoh(k, { uid: UID, toko: TOKO }), { dilewati: true });
    assert.deepEqual(await jejak(), awal);
  });

  it("one real sale works in the CV: open the drawer, sell one sample item for cash", async () => {
    const aksi = async (nama, toko, muatan, kunci = crypto.randomUUID()) => (await k.query(
      "SELECT jalankan_aksi_pipa($1, $2, $3::uuid, $4::uuid, $5::jsonb) AS j", [nama, UID, toko, kunci, JSON.stringify(muatan)])).rows[0].j;
    const sesi = await aksi("buka_sesi_kas", TOKO.CV, { versi: 1, modal_awal: 300000 });
    assert.equal(sesi.ok, true, JSON.stringify(sesi));
    const s = (await k.query(`SELECT b.id AS barang, s.id AS satuan FROM barang b JOIN satuan_jual s ON s.barang_id = b.id
      WHERE b.kode = 'CTH-001' AND s.satuan = 'lembar'`)).rows[0];
    const sebelum = await hitung("SELECT sum(qty_sisa)::int AS n FROM lapisan_stok WHERE barang_id = $1", [s.barang]);
    const muatan = (total) => ({ versi: 1, jenis_nota: "eceran", pelanggan_id: null, tingkat_harga: null, persetujuan_tingkat_id: null,
      baris: [{ barang_id: s.barang, satuan_jual_id: s.satuan, qty: "2", harga_manual: null }], diskon_nota: null, ongkir: 0,
      persetujuan_ongkir_id: null, pembayaran: [{ metode: "tunai", jumlah: total, uang_diterima: null, referensi: null }],
      persetujuan_tempo_id: null, komisi: null, total_tampil: total, minta_cetak: false, salinan: null, perangkat: null, catatan: null });
    // as a device does: the first send shows total 1, the database answers HARGA_BERUBAH with the real total
    const kunci = crypto.randomUUID();
    let j = await aksi("simpan_nota", TOKO.CV, muatan(1), kunci);
    if (j.kode === "HARGA_BERUBAH") j = await aksi("simpan_nota", TOKO.CV, muatan(j.rincian.total), kunci);
    assert.equal(j.ok, true, JSON.stringify(j));
    assert.equal(j.data.nota.total, 270000); // 2 lembar x Rp 135.000, price includes PPN
    assert.equal(await hitung("SELECT sum(qty_sisa)::int AS n FROM lapisan_stok WHERE barang_id = $1", [s.barang]), sebelum - 2);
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
