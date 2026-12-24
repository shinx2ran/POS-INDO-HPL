// tools/periksa-siap.mjs (spec 11.2): is each store ready to sell? The library and the CLI against private copies of a
// seeded local database, and the cloud route against a database built like production. Invented data only.
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import YAML from "yaml";
import { gantiDb, urlDb } from "../lib/koneksi.mjs";
import { kosongkan } from "../lib/kosongkan.mjs";
import { terapkanSql } from "../lib/migrasi.mjs";
import { modeDari, periksaSiap } from "../lib/siap.mjs";
import { MULAI_JUAL_ASLI, NAMA_NOTA_GLADI, NAMA_NOTA_KOSONG, NAMA_NOTA_LATIHAN, TOKO_PRODUKSI } from "../lib/tahap.mjs";
import { AKAR, PEMILIK_UJI, bukaKlien, dbBaru, jalankanAlat, jalankanAlatAsync, siapkanServer } from "./bantu.mjs";
import { BARANG_UJI, TOKO_ID, UID, aksiPada, dbDunia, salinDb } from "./saldo-bantu.mjs";

const KASIR = "uid-kasir-uji-siap";
const SENIOR = "uid-senior-uji-siap";
const MODAL = 271828;
const PIN = `v1$${"A".repeat(22)}$${"B".repeat(43)}`;
const IDENTITAS = { CV: { nama_nota: "CV UJI SENTOSA", alamat: "Jalan Uji Nomor Satu", telepon: "0800-555-001", npwp: "9999888877776666" },
  TOKO2: { nama_nota: "TOKO UJI DUA", alamat: "Jalan Uji Nomor Dua", telepon: "0800-555-002" } };
/** Nothing of the fixture may ever be printed. */
const RAHASIA = [UID, KASIR, SENIOR, String(MODAL), "271.828", "Pemilik Uji", "Kasir Uji Siap", "Senior Uji Siap", "CV Uji Sentosa", "Toko Uji Dua",
  ...Object.values(IDENTITAS).flatMap((t) => Object.values(t)), ...BARANG_UJI.flatMap((b) => [b[1], b[2]]), "BATCH-UJI"];
const SIAP_GLADI = "SIAP UNTUK GLADI (rehearsal only: NOT ready for real selling)";
const SIAP_LATIHAN = "SIAP UNTUK LATIHAN (practice only: NOT ready for real selling)";
/** [rev 3.56] The closing line of every finished run, after the verdict. */
const CATATAN = "Note: this check cannot see whether each person can really sign in: let each cashier sign in once before the first selling day";
const HARI = "2027-01-02"; // the day before the first selling day, so the outcome does not depend on when the test runs

const tanpaRahasia = (teks) => {
  for (const r of RAHASIA) assert.ok(!teks.toLowerCase().includes(r.toLowerCase()), `printed "${r}":\n${teks}`);
};
const belum = (h) => h.baris.filter((b) => !b.ok).map((b) => `${b.toko ?? "-"}:${b.kunci}`);
const teksBaris = (h, toko, kunci) => h.baris.find((b) => b.toko === toko && b.kunci === kunci)?.teks;

let dasar;
let siap;
before(async () => {
  await siapkanServer();
  dasar = await dbDunia("siap_dasar");
  siap = await salinDb(dasar, "siap_penuh");
  const k = await bukaKlien(siap.url);
  try {
    await k.query(`SET ROLE ${PEMILIK_UJI}`);
    for (const [toko, id] of Object.entries(TOKO_ID)) {
      await aksiPada(k, id, "simpan_toko", { versi: 1, mulai_jual: MULAI_JUAL_ASLI, ...IDENTITAS[toko], ...(toko === "TOKO2" ? { stok_minus: "blokir" } : {}) });
      await aksiPada(k, id, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2027-01-01", pkp: false });
      const s = await k.query(`SELECT s.id FROM satuan_jual s JOIN barang b ON b.id = s.barang_id WHERE b.toko_id = $1`, [id]); // every unit, not the base unit only
      await aksiPada(k, id, "ubah_harga", { versi: 1, harga: s.rows.map((r) => ({ satuan_jual_id: r.id, tingkat: "standar", harga: 30000 })) });
      // the CV opens without stock (decision 326: an empty batch); the second store holds the stock
      const stok = toko === "CV" ? [] : [{ no: 1, kode_barang: "UJI-T2", qty: "10", biaya_satuan: 10000 }];
      await aksiPada(k, id, "muat_saldo_awal", { versi: 1, jenis: "stok", nomor_batch: "BATCH-UJI-S", berkas_sha256: "ab".repeat(32), tanggal: "2026-11-20",
        jumlah_baris: stok.length, total_nilai: stok.length * 100000, baris: stok });
      // the float opens the first drawer session, on Fri 1 Jan (spec 11.2 step 5)
      await aksiPada(k, id, "muat_saldo_awal", { versi: 1, jenis: "modal_awal", nomor_batch: "BATCH-UJI-M", berkas_sha256: "cd".repeat(32), tanggal: "2027-01-01",
        jumlah_baris: 1, total_nilai: MODAL, baris: [{ no: 1, jumlah: MODAL }] }, "2027-01-01T03:00:00.000Z");
    }
    await aksiPada(k, TOKO_ID.CV, "simpan_pengguna", { versi: 1, uid: KASIR, nama: "Kasir Uji Siap" });
    await aksiPada(k, TOKO_ID.CV, "simpan_pengguna", { versi: 1, uid: SENIOR, nama: "Senior Uji Siap" });
    for (const id of Object.values(TOKO_ID)) await aksiPada(k, id, "ubah_keanggotaan", { versi: 1, pengguna_uid: KASIR, peran: "kasir" });
    await aksiPada(k, TOKO_ID.CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: SENIOR, peran: "kasir_senior" });
    await aksiPada(k, TOKO_ID.CV, "simpan_pin", { versi: 1, pin_hash: PIN });
    await aksiPada(k, TOKO_ID.CV, "simpan_pin", { versi: 1, pin_hash: PIN, pengguna_uid: SENIOR });
  } finally {
    await k.end();
  }
});
after(async () => {
  await siap?.hapus();
  await dasar?.hapus();
});

/**
 * A private copy of the ready database with one thing changed. The change is made as the superuser with the guards off,
 * so exactly one thing can be wrong at a time.
 */
async function denganUbahan(nama, sql, kerja) {
  const d = await salinDb(siap, `siap_${nama}`);
  try {
    const k = await bukaKlien(d.url);
    try {
      await k.query("SET session_replication_role = replica");
      for (const s of [sql].flat()) if (s) await k.query(s);
      await k.query("SET session_replication_role = origin");
      await k.query(`SET ROLE ${PEMILIK_UJI}`);
      return await kerja(k, d);
    } finally {
      await k.end();
    }
  } finally {
    await d.hapus();
  }
}

/** One more tax row of a store, made later than the one it already has. */
const barisPajak = (toko, mulai, pkp) => `INSERT INTO pengaturan_pajak SELECT (jsonb_populate_record(p, jsonb_build_object('id', gen_random_uuid(), 'berlaku_mulai', '${mulai}', 'pkp', ${pkp},
  'dibuat_pada', p.dibuat_pada + interval '1 hour'))).* FROM pengaturan_pajak p WHERE p.toko_id = '${toko}' ORDER BY p.dibuat_pada DESC LIMIT 1`;
/** An opening debts batch of a store. */
const piutang = (toko) => `INSERT INTO batch_saldo_awal SELECT (jsonb_populate_record(b, jsonb_build_object('id', gen_random_uuid(), 'jenis', 'piutang_awal'))).*
  FROM batch_saldo_awal b WHERE b.jenis = 'modal_awal' AND b.toko_id = '${toko}'`;
/** The selling unit of an item with the smallest content. */
const satuanDari = async (k, kode) =>
  (await k.query("SELECT s.id, s.barang_id FROM satuan_jual s JOIN barang b ON b.id = s.barang_id WHERE b.kode = $1 ORDER BY s.isi LIMIT 1", [kode])).rows[0];
/** simpan_nota: one unit at 30,000, paid in cash. */
const notaTunai = (s) => ({ versi: 1, jenis_nota: "eceran", pelanggan_id: null, tingkat_harga: null, persetujuan_tingkat_id: null,
  baris: [{ barang_id: s.barang_id, satuan_jual_id: s.id, qty: "1", harga_manual: null }], diskon_nota: null, ongkir: 0, persetujuan_ongkir_id: null,
  pembayaran: [{ metode: "tunai", jumlah: 30000, uang_diterima: null, referensi: null }], persetujuan_tempo_id: null, komisi: null,
  total_tampil: 30000, minta_cetak: false, salinan: null, perangkat: null, catatan: null });
/** Runs SQL as the superuser with the guards off, on a connection that acts as the owner role. */
async function paksa(k, sql) {
  await k.query("RESET ROLE");
  await k.query("SET session_replication_role = replica");
  await k.query(sql);
  await k.query("SET session_replication_role = origin");
  await k.query(`SET ROLE ${PEMILIK_UJI}`);
}

const alat = (url, args = []) => jalankanAlat("tools/periksa-siap.mjs", ["--lingkungan", "lokal", "--url", url, "--peran", PEMILIK_UJI, ...args]);

/** Row count and content hash of every table. */
async function sidikJari(url) {
  const k = await bukaKlien(url);
  try {
    const hasil = {};
    for (const { t } of (await k.query("SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")).rows) {
      const r = await k.query(`SELECT count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM ${k.escapeIdentifier(t)} x`);
      hasil[t] = r.rows[0];
    }
    return hasil;
  } finally {
    await k.end();
  }
}

describe("a ready database", () => {
  it("real mode, everything filled: SIAP, exit 0, nothing of the fixture printed, and the database is unchanged", async () => {
    const awal = await sidikJari(siap.url);
    assert.ok(awal.toko.n === 2 && awal.barang.n === BARANG_UJI.length);
    const h = alat(siap.url);
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /^Mode: CV real, checked for selling on \d{4}-\d\d-\d\d\nMode: TOKO2 real, /);
    assert.doesNotMatch(h.keluar, /BELUM/);
    assert.ok(h.keluar.endsWith(`\n${CATATAN}\nSIAP\n`), h.keluar);
    for (const b of h.keluar.trim().split("\n").slice(2, -2)) assert.match(b, /^\[OK\] (CV|TOKO2|Database): /);
    assert.match(h.keluar, /\[OK\] CV: A tax setting is in force on the selling day \(PKP: no\)/);
    tanpaRahasia(h.semua);
    assert.deepEqual(await sidikJari(siap.url), awal);
  });

  it("[rev 3.56] the ready database is SIAP on 30 and 31 Dec and on 1, 2 and 3 Jan", async () => {
    await denganUbahan("tanggal", null, async (k) => {
      for (const hariIni of ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]) {
        const h = await periksaSiap(k, { lingkungan: "lokal", hariIni });
        assert.deepEqual(belum(h), [], hariIni);
        assert.equal(h.akhir, "SIAP", hariIni);
        tanpaRahasia(JSON.stringify(h));
      }
    });
  });

  it("the list of rows: every check once per store, NPWP only for the CV, the twin links only for the second store", async () => {
    await denganUbahan("daftar", null, async (k) => {
      const h = await periksaSiap(k, { lingkungan: "lokal", hariIni: HARI });
      const bersama = ["toko", "mulai_jual", "nama_nota", "alamat_telepon", "pajak", "barang", "satuan", "harga", "harga_nol", "stok_awal", "modal_awal", "piutang_awal",
        "kasir", "pemilik", "pin", "pajak_awal", "batch_gladi", "sesi_lama", "nota_lama", "nota_uji", "pembelian_lama", "stok_dini",
        "teks_nota", "stok_minus", "koreksi_stok", "nota_ditahan", "sesi_terbuka", "opname_terbuka", "pelunasan_dini"];
      const kunci = (t) => h.baris.filter((b) => b.toko === t).map((b) => b.kunci).sort();
      assert.deepEqual(kunci("CV"), [...bersama, "npwp"].sort());
      assert.deepEqual(kunci("TOKO2"), [...bersama, "kembaran"].sort());
      assert.deepEqual(kunci(null), ["aturan", "mode_sama", "nama_beda"]);
      assert.equal(h.akhir, "SIAP");
      assert.deepEqual(h.mode, [{ toko: "CV", mode: "asli", hari: "2027-01-03" }, { toko: "TOKO2", mode: "asli", hari: "2027-01-03" }]);
      // the check runs in its own READ ONLY transaction and leaves none open
      await k.query("CREATE TEMP TABLE sisa (x int)");
      assert.equal((await k.query("SELECT now() = statement_timestamp() AS luar")).rows[0].luar, true);
    });
  });

  it("the rehearsal: ready for the rehearsal only, with the rehearsal header, an early first selling date and rehearsal batches", async () => {
    await denganUbahan("gladi", [`UPDATE toko SET nama_nota = '${NAMA_NOTA_GLADI}', mulai_jual = '2026-11-20'`,
      "UPDATE pengaturan_pajak SET berlaku_mulai = '2026-11-20'",
      "UPDATE batch_saldo_awal SET nomor_batch = CASE jenis WHEN 'stok' THEN 'GLADI-STOK-1' ELSE 'GLADI-1' END"], async (k, d) => {
      const h = alat(d.url);
      assert.equal(h.status, 0, h.semua);
      const hari = (await k.query("SELECT tanggal_wib(now())::text AS h")).rows[0].h;
      assert.ok(h.keluar.startsWith(`Mode: CV rehearsal, checked for selling on ${hari}\nMode: TOKO2 rehearsal, checked for selling on ${hari}\n`), h.keluar);
      assert.match(h.keluar, /The nota header is the rehearsal text \(not for real selling\)/);
      assert.ok(h.keluar.endsWith(`\n${CATATAN}\n${SIAP_GLADI}\n`), h.keluar); // never a bare SIAP
      tanpaRahasia(h.semua);
    });
  });

  it("the rehearsal is checked for today, not for 3 Jan: real settings that start on 1 Jan are BELUM on 28 Dec", async () => {
    await denganUbahan("gladi_awal", `UPDATE toko SET nama_nota = '${NAMA_NOTA_GLADI}'`, async (k) => {
      const h = await periksaSiap(k, { lingkungan: "lokal", hariIni: "2026-12-28" });
      assert.deepEqual(belum(h), ["CV:mulai_jual", "CV:pajak", "TOKO2:mulai_jual", "TOKO2:pajak"]);
    });
  });

  it("each store has its own mode; the practice text means practice; two different modes are BELUM", async () => {
    assert.equal(modeDari(NAMA_NOTA_LATIHAN), "latihan");
    assert.equal(modeDari(NAMA_NOTA_KOSONG), "asli");
    await denganUbahan("campur", `UPDATE toko SET nama_nota = '${NAMA_NOTA_LATIHAN}', mulai_jual = '2026-12-01' WHERE kode = 'TOKO2'`, async (k) => {
      const h = await periksaSiap(k, { lingkungan: "lokal", hariIni: HARI });
      assert.deepEqual(h.mode, [{ toko: "CV", mode: "asli", hari: "2027-01-03" }, { toko: "TOKO2", mode: "latihan", hari: HARI }]);
      assert.deepEqual(belum(h), ["-:mode_sama"]);
      assert.match(teksBaris(h, null, "mode_sama"), /^The two stores are in different modes/);
      assert.equal(h.akhir, "BELUM SIAP (1 rows)");
    });
  });

  it("the practice copy never ends with a bare SIAP, whatever its nota header says", async () => {
    await denganUbahan("latihan", `UPDATE toko SET nama_nota = '${NAMA_NOTA_LATIHAN}'`, async (k) => {
      const h = await periksaSiap(k, { lingkungan: "latihan", hariIni: "2027-01-03" });
      assert.deepEqual(belum(h), []);
      assert.equal(h.akhir, SIAP_LATIHAN);
      await k.query("RESET ROLE");
      await k.query("SET session_replication_role = replica");
      await k.query("UPDATE toko SET nama_nota = 'TOKO UJI NYATA ' || kode");
      await k.query(`SET ROLE ${PEMILIK_UJI}`);
      const n = await periksaSiap(k, { lingkungan: "latihan", hariIni: "2027-01-03" });
      assert.deepEqual(belum(n), []);
      assert.equal(n.akhir, SIAP_LATIHAN);
    });
  });
});

// [rev 3.56] The fixture is a database of the practice kind, so under the name produksi its rules row is always BELUM.
describe("production with a rehearsal or practice nota header", () => {
  const gladi = [`UPDATE toko SET nama_nota = '${NAMA_NOTA_GLADI}', mulai_jual = '2026-12-28'`,
    `UPDATE pengaturan_pajak SET berlaku_mulai = '2026-12-28', pkp = (toko_id = '${TOKO_ID.CV}')`,
    "UPDATE batch_saldo_awal SET nomor_batch = 'GLADI-1' WHERE jenis = 'modal_awal'",
    "UPDATE sesi_kas SET tanggal = '2026-12-28', dibuka_pada = '2026-12-28T03:00:00Z'"];

  it("a rehearsal that was never emptied: fine until 31 Dec, BELUM from 1 Jan with every check of the real mode", async () => {
    await denganUbahan("gladi_sisa", gladi, async (k) => {
      const des = await periksaSiap(k, { lingkungan: "produksi", hariIni: "2026-12-31" });
      assert.deepEqual(des.mode.map((m) => m.mode), ["gladi", "gladi"]);
      assert.deepEqual(belum(des), ["-:aturan"]);
      for (const hariIni of ["2027-01-01", "2027-01-03", "2027-01-20"]) {
        const h = await periksaSiap(k, { lingkungan: "produksi", hariIni });
        assert.deepEqual(h.mode.map((m) => m.mode), ["asli", "asli"]);
        const sisa = ["mulai_jual", "nama_nota", "batch_gladi", "sesi_lama"];
        // the rehearsal's PKP row of the CV is a leftover too
        assert.deepEqual(belum(h).sort(), [...sisa.map((x) => `CV:${x}`), "CV:pajak", ...sisa.map((x) => `TOKO2:${x}`), "-:aturan"].sort());
        assert.equal(h.akhir, "BELUM SIAP (10 rows)");
      }
    });
  });

  it("the CV has its real header and the second store still the rehearsal one: BELUM on 3 Jan", async () => {
    await denganUbahan("gladi_satu", `UPDATE toko SET nama_nota = '${NAMA_NOTA_GLADI}' WHERE kode = 'TOKO2'`, async (k) => {
      assert.deepEqual(belum(await periksaSiap(k, { lingkungan: "produksi", hariIni: "2027-01-03" })), ["TOKO2:nama_nota", "-:mode_sama", "-:aturan"]);
    });
  });

  it("the practice header is BELUM on every date", async () => {
    await denganUbahan("latihan_prod", `UPDATE toko SET nama_nota = '${NAMA_NOTA_LATIHAN}'`, async (k) => {
      for (const hariIni of ["2026-12-28", "2027-01-03"]) {
        assert.deepEqual(belum(await periksaSiap(k, { lingkungan: "produksi", hariIni })), ["CV:nama_nota", "TOKO2:nama_nota", "-:aturan"]);
      }
    });
  });
});

describe("a real-mode database missing one thing at a time", () => {
  const cv = `toko_id = '${TOKO_ID.CV}'`;
  const t2 = `toko_id = '${TOKO_ID.TOKO2}'`;
  /** [name, the change, the rows that become BELUM, the text of the first of them] */
  const KASUS = [
    ["toko_hilang", "DELETE FROM toko WHERE kode = 'TOKO2'", ["TOKO2:toko"], /does not exist yet/],
    ["toko_mati", "UPDATE toko SET aktif = false WHERE kode = 'CV'", ["CV:toko"], /switched off/],
    ["mulai_lambat", "UPDATE toko SET mulai_jual = '2027-02-01' WHERE kode = 'TOKO2'", ["TOKO2:mulai_jual"], /after the selling day/],
    ["mulai_beda", "UPDATE toko SET mulai_jual = '2026-12-28' WHERE kode = 'CV'", ["CV:mulai_jual"], /is not 2027-01-01/],
    ["nama_kosong", `UPDATE toko SET nama_nota = '${NAMA_NOTA_KOSONG}' WHERE kode = 'CV'`, ["CV:nama_nota"], /not the real store name/],
    ["nama_gladi_ketik", "UPDATE toko SET nama_nota = 'Gladi  – bukan nota asli' WHERE kode = 'TOKO2'", ["TOKO2:nama_nota"], /not the real store name/],
    ["nama_gladi_sisip", "UPDATE toko SET nama_nota = 'CV UJI (GLADI - BUKAN NOTA ASLI)' WHERE kode = 'CV'", ["CV:nama_nota"], /not the real store name/],
    ["nama_gladi_kata", "UPDATE toko SET nama_nota = 'Toko Uji Dua (gladi)' WHERE kode = 'TOKO2'", ["TOKO2:nama_nota"], /not the real store name/],
    ["nama_kosong_sisip", "UPDATE toko SET nama_nota = 'CV UJI: nama belum diisi' WHERE kode = 'CV'", ["CV:nama_nota"], /not the real store name/],
    ["nama_sama", "UPDATE toko SET nama_nota = ' Cv. uji  sentosa' WHERE kode = 'TOKO2'", ["-:nama_beda"], /^Both stores print the same name on the nota/],
    ["alamat", "UPDATE toko SET alamat = NULL WHERE kode = 'CV'", ["CV:alamat_telepon"], /^The address is not filled$/],
    ["telepon", "UPDATE toko SET telepon = '  ' WHERE kode = 'TOKO2'", ["TOKO2:alamat_telepon"], /^The phone is not filled$/],
    ["npwp_pkp", ["UPDATE toko SET npwp = NULL WHERE kode = 'CV'", `UPDATE pengaturan_pajak SET pkp = true WHERE ${cv}`], ["CV:npwp"], /NPWP is not filled$/],
    ["pajak", `UPDATE pengaturan_pajak SET berlaku_mulai = '2027-01-04' WHERE ${t2}`, ["TOKO2:pajak"], /No tax setting/],
    ["pajak_t2_pkp", `UPDATE pengaturan_pajak SET pkp = true WHERE ${t2}`, ["TOKO2:pajak"], /^The second store is set to PKP on the selling day; it must be non-PKP \(probably meant for the CV\): add a Non-PKP setting to the second store/],
    ["pajak_t2_nanti", barisPajak(TOKO_ID.TOKO2, "2027-01-15", true), ["TOKO2:pajak_nanti"], /^A PKP setting that starts later is entered for the second store.* add a Non-PKP setting with the same start date/],
    ["pajak_cv_gladi", `UPDATE pengaturan_pajak SET berlaku_mulai = '2026-12-28', pkp = true WHERE ${cv}`, ["CV:pajak"], /^The PKP setting in force starts before 2027-01-01: left over from the rehearsal/],
    ["pajak_awal", `UPDATE pengaturan_pajak SET berlaku_mulai = '2027-01-03' WHERE ${cv}`, ["CV:pajak_awal"], /^No tax setting is in force today: a sale today, such as the test nota, would be refused/],
    ["barang", `UPDATE barang SET aktif = false WHERE ${t2}`, ["TOKO2:barang"], /no active items/],
    ["satuan_mati", "UPDATE satuan_jual SET aktif = false WHERE barang_id IN (SELECT id FROM barang WHERE kode IN ('UJI-NOL', 'UJI-PLF'))", ["CV:satuan"], /^Active items without an active selling unit: 2$/],
    ["harga_dus", `DELETE FROM harga WHERE satuan_jual_id IN (SELECT s.id FROM satuan_jual s JOIN barang b ON b.id = s.barang_id WHERE b.kode IN ('UJI-PLF', 'UJI-LEM') AND s.satuan = 'dus')`,
      ["CV:harga"], /^Active selling units without a Standar price: 2$/],
    ["harga_nol", "UPDATE harga SET harga = 0 WHERE barang_id IN (SELECT id FROM barang WHERE kode IN ('UJI-EDG', 'UJI-NOL'))", ["CV:harga_nol"], /^Active selling units with a Standar price of 0: 3$/],
    ["harga_nanti", "UPDATE harga SET dibuat_pada = '2027-01-04T01:00:00Z' WHERE barang_id = (SELECT id FROM barang WHERE kode = 'UJI-T2')", ["TOKO2:harga"], /Standar price: 1$/],
    ["harga_tukang", "UPDATE harga SET tingkat = 'tukang' WHERE barang_id = (SELECT id FROM barang WHERE kode = 'UJI-T2')", ["TOKO2:harga"], /Standar price: 1$/],
    ["stok_awal", `DELETE FROM batch_saldo_awal WHERE jenis = 'stok' AND ${t2}`, ["TOKO2:stok_awal"], /No opening stock/],
    ["stok_kosong", `UPDATE batch_saldo_awal SET jumlah_baris = 0, total_nilai = 0, total_qty = 0 WHERE jenis = 'stok' AND ${t2}`, ["TOKO2:stok_awal"], /^The opening stock batch of the second store is empty$/],
    ["modal_awal", [`DELETE FROM batch_saldo_awal WHERE jenis = 'modal_awal' AND ${cv}`, `DELETE FROM sesi_kas WHERE ${cv}`], ["CV:modal_awal"], /No cash float/],
    ["stok_minus", "UPDATE toko SET stok_minus = 'peringatan'", ["TOKO2:stok_minus"], /not blocked.* choose Blokir at Stok minus of the second store in Pengaturan toko$/],
    // [rev 3.56] the CV opens without stock, so it must sell below zero
    ["stok_minus_cv", "UPDATE toko SET stok_minus = 'blokir'", ["CV:stok_minus"], /^Stok minus of the CV is set to Blokir while the CV opens without stock.* choose Peringatan at Stok minus of the CV in Pengaturan toko$/],
    ["pesan_gladi", `UPDATE toko SET pesan_nota = E'Terima kasih\\n${NAMA_NOTA_GLADI}' WHERE kode = 'CV'`, ["CV:teks_nota"], /^The nota message still holds .*correct Pesan di nota in Pengaturan nota$/],
    ["merek_gladi", "UPDATE toko SET merek_cetak = 'Gladi' WHERE kode = 'TOKO2'", ["TOKO2:teks_nota"], /^The printed brand still holds .*correct Merek di nota in Pengaturan nota$/],
    ["teks_latihan", `UPDATE toko SET merek_cetak = 'LATIHAN', pesan_nota = '${NAMA_NOTA_LATIHAN}' WHERE kode = 'CV'`, ["CV:teks_nota"],
      /^The nota message and the printed brand still hold .*correct Pesan di nota and Merek di nota in Pengaturan nota$/],
    ["kasir_mati", `UPDATE pengguna SET aktif = false WHERE uid = '${KASIR}'`, ["TOKO2:kasir"], /no active cashier/],
    ["kasir_keluar", `UPDATE keanggotaan_toko SET aktif = false WHERE peran = 'kasir' AND ${t2}`, ["TOKO2:kasir"], /no active cashier/],
    // only the senior cashier is left, in both stores and with a PIN
    ["pemilik_mati", [`INSERT INTO keanggotaan_toko SELECT (jsonb_populate_record(k, jsonb_build_object('toko_id', '${TOKO_ID.TOKO2}'))).* FROM keanggotaan_toko k WHERE k.pengguna_uid = '${SENIOR}'`,
      `UPDATE pengguna SET aktif = false WHERE uid = '${UID}'`], ["CV:pemilik", "TOKO2:pemilik"], /^There is no active owner in this store/],
    ["pin_senior", `DELETE FROM rahasia_pengguna WHERE pengguna_uid = '${SENIOR}'`, ["CV:pin"], /without a PIN: 1$/],
    ["pin_pemilik", `UPDATE rahasia_pengguna SET pin_hash = NULL WHERE pengguna_uid = '${UID}'`, ["CV:pin", "TOKO2:pin"], /without a PIN: 1$/],
    ["batch_gladi", `UPDATE batch_saldo_awal SET nomor_batch = 'GLADI-1' WHERE jenis = 'modal_awal' AND ${t2}`, ["TOKO2:batch_gladi"], /rehearsal batch is still loaded/],
    // loaded in the rehearsal under the tool's own batch numbers, and nothing was sold: only the drawer shows it
    ["sesi_lama", "UPDATE sesi_kas SET tanggal = '2026-12-28', dibuka_pada = '2026-12-28T03:00:00Z'", ["CV:sesi_lama", "TOKO2:sesi_lama"],
      /^A drawer session dated before 2027-01-01 exists: rehearsal data was not emptied, or the cash float was loaded before 1 January/],
    ["sesi_lama_tutup", `UPDATE sesi_kas SET tanggal = '2026-12-31', toko_terbuka = NULL WHERE ${cv}`, ["CV:sesi_lama"], /the cash float was loaded before 1 January/],
    ["piutang_t2", piutang(TOKO_ID.TOKO2), ["TOKO2:piutang_awal"], /^Opening debts batches loaded in the second store, where none is planned: 1\. Were the CV's debts loaded into the wrong store/],
    ["aturan", "GRANT EXECUTE ON FUNCTION periksa_aturan(text) TO PUBLIC", ["-:aturan"], /rules are not complete/],
  ];
  for (const [nama, sql, harapan, teks] of KASUS) {
    it(`${nama}: only ${harapan.join(" and ")} is BELUM`, async () => {
      await denganUbahan(nama, sql, async (k) => {
        const h = await periksaSiap(k, { lingkungan: "lokal", hariIni: HARI });
        assert.deepEqual(belum(h), harapan);
        assert.match(h.baris.find((b) => !b.ok).teks, teks);
        tanpaRahasia(JSON.stringify(h));
      });
    });
  }

  it("a nota dated before 1 Jan 2027 is BELUM; the same nota dated 5 Jan is not", async () => {
    await denganUbahan("nota", null, async (k) => {
      const waktu = "2027-01-05T03:00:00.000Z";
      await aksiPada(k, TOKO_ID.CV, "buka_sesi_kas", { versi: 1, modal_awal: MODAL }, waktu);
      await aksiPada(k, TOKO_ID.CV, "simpan_nota", notaTunai(await satuanDari(k, "UJI-PLF")), waktu);
      assert.deepEqual(belum(await periksaSiap(k, { lingkungan: "lokal", hariIni: "2027-01-05" })), []);
      await paksa(k, "UPDATE nota SET tanggal = '2026-12-31'");
      const h = await periksaSiap(k, { lingkungan: "lokal", hariIni: "2027-01-05" });
      assert.deepEqual(belum(h), ["CV:nota_lama"]);
      assert.match(teksBaris(h, "CV", "nota_lama"), /dated before 2027-01-01/);
    });
  });

  it("a PKP setting typed for the second store: BELUM until a Non-PKP setting with the same start date is added", async () => {
    await denganUbahan("pajak_t2_batal", null, async (k) => {
      const tambah = (berlaku_mulai, pkp, waktu) => aksiPada(k, TOKO_ID.TOKO2, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai, pkp }, waktu);
      const periksa = (hariIni) => periksaSiap(k, { lingkungan: "lokal", hariIni });
      await tambah("2027-01-15", true, "2027-01-02T03:00:00Z");
      const h = await periksa(HARI);
      assert.deepEqual(belum(h), ["TOKO2:pajak_nanti"]);
      assert.doesNotMatch(teksBaris(h, "TOKO2", "pajak_nanti"), /\d{4}|15/); // the date itself is not printed
      // a Non-PKP setting from an earlier day does not undo it: the later row still takes over on its date
      await tambah("2027-01-02", false, "2027-01-02T04:00:00Z");
      assert.deepEqual(belum(await periksa(HARI)), ["TOKO2:pajak_nanti"]);
      // the same in the rehearsal on production
      await paksa(k, `UPDATE toko SET nama_nota = '${NAMA_NOTA_GLADI}', mulai_jual = '2026-12-28'`);
      const g = await periksaSiap(k, { lingkungan: "produksi", hariIni: "2026-12-30" });
      assert.equal(g.mode[1].mode, "gladi");
      assert.ok(belum(g).includes("TOKO2:pajak_nanti"));
      await paksa(k, `UPDATE toko SET mulai_jual = '${MULAI_JUAL_ASLI}', nama_nota = CASE kode WHEN 'CV' THEN '${IDENTITAS.CV.nama_nota}' ELSE '${IDENTITAS.TOKO2.nama_nota}' END`);
      await tambah("2027-01-15", false, "2027-01-02T05:00:00Z");
      for (const hari of [HARI, "2027-01-15", "2027-01-20"]) assert.deepEqual(belum(await periksa(hari)), []);
    });
  });

  it("no tax setting on 1 Jan: a sale is refused and the row is BELUM until a setting covers the day", async () => {
    await denganUbahan("pajak_awal_batal", `UPDATE pengaturan_pajak SET berlaku_mulai = '2027-01-03' WHERE ${cv}`, async (k) => {
      const periksa = (hariIni) => periksaSiap(k, { lingkungan: "lokal", hariIni });
      const jual = async () => aksiPada(k, TOKO_ID.CV, "simpan_nota", notaTunai(await satuanDari(k, "UJI-PLF")), "2027-01-01T05:00:00Z");
      await assert.rejects(jual(), /PENGATURAN_PAJAK_TIDAK_ADA/);
      for (const hari of ["2026-12-30", "2027-01-01", HARI]) assert.deepEqual(belum(await periksa(hari)), ["CV:pajak_awal"], hari);
      assert.match(teksBaris(await periksa("2026-12-30"), "CV", "pajak_awal"), /^No tax setting is in force on the first selling date/);
      // on the selling day itself the days before are over, and no setting can be entered for them any more
      assert.deepEqual(belum(await periksa("2027-01-03")), []);
      await aksiPada(k, TOKO_ID.CV, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2027-01-02", pkp: false }, "2027-01-02T03:00:00Z");
      assert.deepEqual(belum(await periksa("2027-01-01")), ["CV:pajak_awal"]);
      assert.deepEqual(belum(await periksa(HARI)), []);
    });
  });

  it("the test nota of 1 Jan is BELUM on every date while it is an active sale; replaced or cancelled it is not", async () => {
    await denganUbahan("nota_uji", null, async (k) => {
      const periksa = (hariIni) => periksaSiap(k, { lingkungan: "lokal", hariIni });
      await aksiPada(k, TOKO_ID.CV, "simpan_nota", notaTunai(await satuanDari(k, "UJI-PLF")), "2027-01-01T05:00:00Z");
      for (const hari of ["2027-01-01", HARI, "2027-01-03", "2027-01-20"]) assert.deepEqual(belum(await periksa(hari)), ["CV:nota_uji"], hari);
      assert.match(teksBaris(await periksa(HARI), "CV", "nota_uji"), /still active sales: 1 .*cancel it in Riwayat/);
      const akhiri = (jenis) => `INSERT INTO kejadian_nota SELECT (jsonb_populate_record(NULL::kejadian_nota, jsonb_build_object('id', gen_random_uuid(), 'nota_id', n.id, 'toko_id', n.toko_id,
        'jenis', '${jenis}', 'nota_akhir', CASE WHEN '${jenis}' IN ('diganti', 'dibatalkan') THEN n.id END, 'tanggal', n.tanggal, 'waktu', n.waktu, 'alasan', 'uji', 'dibuat_oleh', '${UID}',
        'permintaan_aksi_id', n.permintaan_aksi_id, 'dibuat_pada', n.waktu))).* FROM nota n`;
      await paksa(k, akhiri("coretax")); // an event that does not end the nota
      assert.deepEqual(belum(await periksa(HARI)), ["CV:nota_uji"]);
      for (const jenis of ["diganti", "dibatalkan"]) {
        await paksa(k, `DELETE FROM kejadian_nota; ${akhiri(jenis)}`);
        assert.deepEqual(belum(await periksa(HARI)), [], jenis);
      }
      // the first selling day's own notas are real sales
      await paksa(k, "DELETE FROM kejadian_nota; UPDATE nota SET tanggal = '2027-01-03'");
      assert.deepEqual(belum(await periksa("2027-01-03")), []);
      await paksa(k, "UPDATE nota SET tanggal = '2027-01-02'");
      assert.deepEqual(belum(await periksa("2027-01-03")), ["CV:nota_uji"]);
    });
  });

  it("the CLI: BELUM SIAP with the number of rows, exit 1; --keluar-nol exits 0 with the same lines", async () => {
    await denganUbahan("cli", ["UPDATE toko SET alamat = NULL", "UPDATE toko SET stok_minus = 'peringatan'"], async (_k, d) => {
      const h = alat(d.url);
      assert.equal(h.status, 1, h.semua);
      assert.match(h.keluar, /\[BELUM\] CV: The address is not filled\n/);
      assert.match(h.keluar, /\[BELUM\] TOKO2: Selling below zero stock is not blocked: choose Blokir at Stok minus of the second store in Pengaturan toko\n/);
      assert.ok(h.keluar.endsWith(`\n${CATATAN}\nBELUM SIAP (3 rows)\n`), h.keluar);
      tanpaRahasia(h.semua);
      const n = alat(d.url, ["--keluar-nol"]);
      assert.equal(n.status, 0, n.semua);
      assert.equal(n.keluar, h.keluar);
    });
  });
});

describe("what is not a failure", () => {
  it("a non-PKP CV without its NPWP gets a reminder that stays OK", async () => {
    await denganUbahan("npwp_ingat", "UPDATE toko SET npwp = NULL WHERE kode = 'CV'", async (k) => {
      const h = await periksaSiap(k, { lingkungan: "lokal", hariIni: HARI });
      assert.deepEqual(belum(h), []);
      assert.match(teksBaris(h, "CV", "npwp"), /^Reminder: the NPWP is not filled/);
    });
  });

  it("an inactive unit without a price, and an old price of 0 that was corrected, do not count", async () => {
    await denganUbahan("harga_lama", [`UPDATE satuan_jual SET aktif = false WHERE satuan = 'dus'`, "DELETE FROM harga WHERE satuan_jual_id IN (SELECT id FROM satuan_jual WHERE satuan = 'dus')",
      `INSERT INTO harga SELECT (jsonb_populate_record(h, jsonb_build_object('id', gen_random_uuid(), 'harga', 0, 'dibuat_pada', h.dibuat_pada - interval '1 day'))).* FROM harga h`], async (k) => {
      assert.deepEqual(belum(await periksaSiap(k, { lingkungan: "lokal", hariIni: HARI })), []);
    });
  });

  it("opening debts: a reminder while no batch is loaded, then the number of batches, never BELUM", async () => {
    await denganUbahan("piutang", null, async (k) => {
      assert.equal(teksBaris(await periksaSiap(k, { lingkungan: "lokal", hariIni: HARI }), "CV", "piutang_awal"),
        "Reminder: NO opening debts batch is loaded (right only if nobody owes this store from before the start)");
      await paksa(k, piutang(TOKO_ID.CV));
      const h = await periksaSiap(k, { lingkungan: "lokal", hariIni: HARI });
      assert.deepEqual(belum(h), []);
      assert.equal(teksBaris(h, "CV", "piutang_awal"), "Opening debts batches loaded: 1");
      assert.equal(teksBaris(h, "TOKO2", "piutang_awal"), "No opening debts batch is loaded (right: none is planned for the second store)");
    });
  });

  it("a purchase of December and a stock batch loaded before 31 Dec are reminders with a count, never BELUM", async () => {
    await denganUbahan("sisa_desember", "UPDATE batch_saldo_awal SET dibuat_pada = '2026-12-30T17:00:00Z' WHERE jenis = 'stok'", async (k) => { // 31 Dec 00:00 WIB
      const periksa = async () => {
        const h = await periksaSiap(k, { lingkungan: "lokal", hariIni: HARI });
        assert.deepEqual(belum(h), []);
        assert.equal(h.akhir, "SIAP");
        return h;
      };
      const h = await periksa();
      for (const t of ["CV", "TOKO2"]) {
        assert.equal(teksBaris(h, t, "pembelian_lama"), "No purchase is dated before 2027-01-01");
        assert.equal(teksBaris(h, t, "stok_dini"), "No opening stock batch was loaded before 2026-12-31");
      }
      const w = "2026-12-28T03:00:00Z";
      const s = await satuanDari(k, "UJI-T2");
      const pemasok = (await aksiPada(k, TOKO_ID.TOKO2, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "Supplier Uji", pkp: false, harga_termasuk_ppn: false, tempo_hari: 14 } }, w)).data.supplier.id;
      await aksiPada(k, TOKO_ID.TOKO2, "simpan_pembelian", { versi: 1, supplier_id: pemasok, nomor_nota: "INV-UJI", tanggal_nota: "2026-12-28", tanggal_terima: "2026-12-28", cara_bayar: "tempo",
        harga_termasuk_ppn: false, total_tampil: 500000, baris: [{ barang_id: s.barang_id, satuan_jual_id: s.id, qty: "50", harga_satuan: 10000 }] }, w);
      await paksa(k, `UPDATE batch_saldo_awal SET dibuat_pada = '2026-12-30T16:59:59Z' WHERE jenis = 'stok' AND toko_id = '${TOKO_ID.TOKO2}'`);
      const n = await periksa();
      assert.match(teksBaris(n, "TOKO2", "pembelian_lama"), /^Reminder: purchases dated before 2027-01-01: 1 \(/);
      assert.match(teksBaris(n, "TOKO2", "stok_dini"), /^Reminder: opening stock batches loaded before 2026-12-31: 1 \(/);
      assert.match(teksBaris(n, "CV", "pembelian_lama"), /^No purchase/);
      assert.match(teksBaris(n, "TOKO2", "koreksi_stok"), /^No stock movement/); // the goods of a purchase are not an adjustment
      assert.doesNotMatch(JSON.stringify(n), /500000|500\.000|INV-UJI|Supplier Uji/);
    });
  });

  it("an empty opening stock batch of the CV counts, and the row says that it is empty", async () => {
    await denganUbahan("stok_cv", null, async (k) => {
      const h = await periksaSiap(k, { lingkungan: "lokal", hariIni: HARI });
      assert.equal(teksBaris(h, "CV", "stok_awal"), "Opening stock batches with rows: 0 (a batch is loaded, but empty: the CV opens without stock); active items with opening stock: 0 of 8");
      assert.equal(teksBaris(h, "TOKO2", "stok_awal"), "Opening stock batches with rows: 1; active items with opening stock: 1 of 1");
    });
  });

  it("an open drawer without a float batch, and a float batch whose drawer is closed, both count", async () => {
    await denganUbahan("laci", [`DELETE FROM batch_saldo_awal WHERE jenis = 'modal_awal' AND toko_id = '${TOKO_ID.CV}'`,
      `UPDATE sesi_kas SET toko_terbuka = NULL WHERE toko_id = '${TOKO_ID.TOKO2}'`], async (k) => {
      assert.deepEqual(belum(await periksaSiap(k, { lingkungan: "lokal", hariIni: HARI })), []);
    });
  });

  it("after 3 Jan the real check looks at today: a CV that is PKP from 15 Jan shows PKP yes from that day only", async () => {
    const sql = `INSERT INTO pengaturan_pajak SELECT (jsonb_populate_record(p, jsonb_build_object('id', gen_random_uuid(), 'berlaku_mulai', '2027-01-15', 'pkp', true))).*
      FROM pengaturan_pajak p WHERE p.toko_id = '${TOKO_ID.CV}'`;
    await denganUbahan("pkp", sql, async (k) => {
      for (const [hariIni, hari, pkp] of [[HARI, "2027-01-03", "no"], ["2027-01-14", "2027-01-14", "no"], ["2027-01-15", "2027-01-15", "yes"]]) {
        const h = await periksaSiap(k, { lingkungan: "lokal", hariIni });
        assert.deepEqual(belum(h), []);
        assert.equal(h.mode[0].hari, hari);
        assert.equal(teksBaris(h, "CV", "pajak"), `A tax setting is in force on the selling day (PKP: ${pkp})${pkp === "yes" ? " (check that the PKP date in the app is the date on the PKP letter)" : ""}`);
        // before that day only a reminder says so, without the date
        assert.equal(teksBaris(h, "CV", "pajak_nanti"), pkp === "yes" ? undefined
          : "Reminder: a PKP setting that starts later is entered: compare its start date in Pengaturan pajak with the date on the tax office's letter");
      }
    });
  });
});

// [rev 3.56] the second re-check: what the check did not see, made through the real actions where there is one
describe("leftovers and settings that only a count can show", () => {
  const { CV, TOKO2 } = TOKO_ID;
  const W2 = "2027-01-02T03:00:00Z";
  const PAGI = "2027-01-03T02:00:00Z";
  const TUTUP = "UPDATE sesi_kas SET toko_terbuka = NULL, ditutup_pada = '2027-01-01T10:00:00Z', ditutup_oleh = dibuka_oleh";
  const periksa = (k, hariIni = HARI) => periksaSiap(k, { lingkungan: "lokal", hariIni });
  /** SIAP, with these reminders besides the ones the ready database has (`${store}:${row}`). */
  const siapDengan = (h, harapan) => {
    assert.deepEqual(belum(h), []);
    assert.equal(h.akhir, "SIAP");
    const biasa = ["CV:piutang_awal", "CV:stok_dini", "TOKO2:stok_dini", "TOKO2:kembaran", "CV:sesi_terbuka", "TOKO2:sesi_terbuka"];
    const ingat = h.baris.filter((b) => b.teks.startsWith("Reminder: ")).map((b) => `${b.toko}:${b.kunci}`);
    assert.deepEqual(ingat.filter((x) => !biasa.includes(x)), harapan.filter((x) => !biasa.includes(x)));
    for (const x of harapan) assert.ok(ingat.includes(x), x);
    tanpaRahasia(JSON.stringify(h));
  };
  /** The first morning: the day is opened, then one unit is sold for cash. */
  const pagiPertama = async (k, toko, kode) => {
    await aksiPada(k, toko, "buka_sesi_kas", { versi: 1, modal_awal: MODAL }, PAGI);
    return aksiPada(k, toko, "simpan_nota", notaTunai(await satuanDari(k, kode)), PAGI);
  };
  const muatStok = (k, toko, nomor, sha, kode, waktu) => aksiPada(k, toko, "muat_saldo_awal", { versi: 1, jenis: "stok", nomor_batch: nomor, berkas_sha256: sha.repeat(32), tanggal: waktu.slice(0, 10),
    jumlah_baris: 1, total_nilai: 100000, baris: [{ no: 1, kode_barang: kode, qty: "10", biaya_satuan: 10000 }] }, waktu);

  it("the CV opens without stock on Blokir: its first sale is refused, and after the advice it is saved", async () => {
    await denganUbahan("cv_blokir", null, async (k) => {
      await aksiPada(k, CV, "simpan_toko", { versi: 1, stok_minus: "blokir" }, W2);
      assert.deepEqual(belum(await periksa(k)), ["CV:stok_minus"]);
      await assert.rejects(pagiPertama(k, CV, "UJI-PLF"), /STOK_TIDAK_CUKUP/);
      await aksiPada(k, CV, "simpan_toko", { versi: 1, stok_minus: "peringatan" }, PAGI);
      const h = await periksa(k, "2027-01-03");
      siapDengan(h, []);
      assert.equal(teksBaris(h, "CV", "stok_minus"), "Selling below zero stock gives a warning only (right: the CV opens without stock)");
      await aksiPada(k, CV, "simpan_nota", notaTunai(await satuanDari(k, "UJI-PLF")), PAGI);
    });
  });

  it("the CV has its own opening stock and is on Blokir: a reminder only", async () => {
    await denganUbahan("cv_blokir_stok", null, async (k) => {
      await muatStok(k, CV, "BATCH-UJI-S2", "ba", "UJI-PLF", "2027-01-01T04:00:00Z");
      const h = await periksa(k);
      siapDengan(h, []);
      assert.equal(teksBaris(h, "CV", "stok_minus"), "Selling below zero stock gives a warning only");
      assert.equal(teksBaris(h, "CV", "stok_awal"), "Opening stock batches with rows: 1; active items with opening stock: 1 of 8");
      await aksiPada(k, CV, "simpan_toko", { versi: 1, stok_minus: "blokir" }, W2);
      const n = await periksa(k);
      siapDengan(n, ["CV:stok_minus"]);
      assert.match(teksBaris(n, "CV", "stok_minus"), /^Reminder: Stok minus of the CV is set to Blokir: an item without stock in the app cannot be sold/);
    });
  });

  it("a debts batch of 28 Dec, and a second one, are a reminder with the numbers", async () => {
    await denganUbahan("piutang_dini", null, async (k) => {
      const muat = (nomor, asal, jumlah, sha, hari) => aksiPada(k, CV, "muat_saldo_awal", { versi: 1, jenis: "piutang_awal", nomor_batch: nomor, berkas_sha256: sha.repeat(32), tanggal: hari,
        jumlah_baris: 1, total_nilai: jumlah, baris: [{ no: 1, kode_pelanggan: "PLG-A", nomor_asal: asal, tanggal_asal: "2026-12-01", jatuh_tempo: "2026-12-31", jumlah }] }, `${hari}T03:00:00Z`);
      await muat("BATCH-UJI-P1", "UJI-1", 750000, "e1", "2026-12-28");
      const satu = await periksa(k);
      siapDengan(satu, ["CV:piutang_awal"]);
      assert.match(teksBaris(satu, "CV", "piutang_awal"), /^Reminder: opening debts batches loaded: 1, of which before 2026-12-31: 1 \(right only if/);
      await muat("BATCH-UJI-P2", "UJI-2", 200000, "e2", "2027-01-01");
      const dua = await periksa(k);
      siapDengan(dua, ["CV:piutang_awal"]);
      assert.match(teksBaris(dua, "CV", "piutang_awal"), /^Reminder: opening debts batches loaded: 2, of which before 2026-12-31: 1 \(right only if/);
      assert.doesNotMatch(JSON.stringify(dua), /750|950|200000/);
      // both of 1 Jan (31 Dec 00:00 WIB is not before 31 Dec): still two batches
      await paksa(k, "UPDATE batch_saldo_awal SET dibuat_pada = '2026-12-30T17:00:00Z' WHERE jenis = 'piutang_awal'");
      assert.match(teksBaris(await periksa(k), "CV", "piutang_awal"), /^Reminder: opening debts batches loaded: 2, of which before 2026-12-31: 0 \(/);
      await paksa(k, "DELETE FROM batch_saldo_awal WHERE nomor_batch = 'BATCH-UJI-P1'");
      assert.equal(teksBaris(await periksa(k), "CV", "piutang_awal"), "Opening debts batches loaded: 1");
    });
  });

  it("the opening stock is loaded twice: a reminder with the number; an item left out shows in the counts", async () => {
    await denganUbahan("stok_dua", null, async (k) => {
      await aksiPada(k, TOKO2, "simpan_barang", { versi: 1, barang: { id: null, kode: "UJI-T3", nama: "Kuas Uji", kategori: "Uji", satuan_dasar: "buah" }, satuan: [{ id: null, satuan: "buah", isi: "1" }] });
      await aksiPada(k, TOKO2, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: (await satuanDari(k, "UJI-T3")).id, tingkat: "standar", harga: 30000 }] });
      const satu = await periksa(k);
      siapDengan(satu, []);
      assert.equal(teksBaris(satu, "TOKO2", "stok_awal"), "Opening stock batches with rows: 1; active items with opening stock: 1 of 2");
      await muatStok(k, TOKO2, "BATCH-UJI-S2", "ba", "UJI-T2", "2027-01-01T04:00:00Z");
      assert.equal((await k.query("SELECT sum(qty)::int AS q FROM mutasi_stok")).rows[0].q, 20); // 10 were counted
      const dua = await periksa(k);
      siapDengan(dua, ["TOKO2:stok_awal"]);
      assert.match(teksBaris(dua, "TOKO2", "stok_awal"), /^Reminder: opening stock batches with rows: 2; active items with opening stock: 1 of 2 \(right only if/);
      // an item that is switched off is in neither number ([rev 3.56] (k7A-7) and with none left in stock the row is BELUM, see below)
      await paksa(k, "UPDATE barang SET aktif = false WHERE kode = 'UJI-T2'");
      assert.match(teksBaris(await periksa(k), "TOKO2", "stok_awal"), /active items with opening stock: 0 of 1: /);
    });
  });

  it("twin links: none, one, and one whose item of the CV is switched off", async () => {
    await denganUbahan("kembar", null, async (k) => {
      const awal = await periksa(k);
      siapDengan(awal, ["TOKO2:kembaran"]);
      assert.match(teksBaris(awal, "TOKO2", "kembaran"), /^Reminder: active items linked to an active item of the CV: 0 of 1; links to a switched-off item: 0 \(right only if the two stores share no item/);
      const barang = async (kode) => (await satuanDari(k, kode)).barang_id;
      await aksiPada(k, CV, "simpan_barang", { versi: 1, barang: { id: null, kode: "UJI-C2", nama: "Cat Uji Dua", kategori: "Uji", satuan_dasar: "kaleng" }, satuan: [{ id: null, satuan: "kaleng", isi: "1" }] });
      await aksiPada(k, CV, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: (await satuanDari(k, "UJI-C2")).id, tingkat: "standar", harga: 30000 }] });
      await aksiPada(k, TOKO2, "simpan_barang", { versi: 1, barang: { id: await barang("UJI-T2"), kembaran_kode: "UJI-C2" }, satuan: [] }, W2);
      const taut = await periksa(k);
      siapDengan(taut, []);
      assert.equal(teksBaris(taut, "TOKO2", "kembaran"), "Active items linked to an active item of the CV: 1 of 1; links to a switched-off item: 0");
      await aksiPada(k, CV, "simpan_barang", { versi: 1, barang: { id: await barang("UJI-C2"), aktif: false }, satuan: [] }, W2);
      const mati = await periksa(k);
      siapDengan(mati, ["TOKO2:kembaran"]);
      assert.match(teksBaris(mati, "TOKO2", "kembaran"), /^Reminder: active items linked to an active item of the CV: 0 of 1; links to a switched-off item: 1 \(once the old stock is gone/);
    });
  });

  it("a stock adjustment of 28 Dec is a reminder with the count; the notas, purchases and loads are not counted", async () => {
    await denganUbahan("koreksi_stok", null, async (k) => {
      const w = "2026-12-28T03:00:00Z";
      const s = await satuanDari(k, "UJI-T2");
      const isi = { barang_id: s.barang_id, arah: "tambah", qty: "5" };
      const m = await aksiPada(k, TOKO2, "minta_persetujuan", { versi: 1, jenis_aksi: "penyesuaian_stok", alasan: "Uji", rincian: { ...isi, retur_toqoo: false } }, w);
      const id = m.data.permintaan_persetujuan.id;
      await aksiPada(k, TOKO2, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir" }, w);
      await aksiPada(k, TOKO2, "sesuaikan_stok", { versi: 1, ...isi, alasan: "Uji gladi", biaya_satuan: 10000, persetujuan_id: id }, w);
      assert.equal((await k.query("SELECT sum(qty)::int AS q FROM mutasi_stok")).rows[0].q, 15); // 10 were counted
      const h = await periksa(k);
      siapDengan(h, ["TOKO2:koreksi_stok"]);
      assert.match(teksBaris(h, "TOKO2", "koreksi_stok"), /^Reminder: stock movements by an adjustment or a stock count dated before the first selling day: 1 \(right only if/);
      assert.equal(teksBaris(h, "CV", "koreksi_stok"), "No stock movement by an adjustment or a stock count is dated before the first selling day");
      // a count's movement is the same kind of leftover
      await paksa(k, `INSERT INTO mutasi_stok SELECT (jsonb_populate_record(m, jsonb_build_object('id', gen_random_uuid(), 'jenis', 'opname', 'tanggal', '2027-01-02'))).* FROM mutasi_stok m WHERE m.jenis = 'penyesuaian'`);
      assert.match(teksBaris(await periksa(k), "TOKO2", "koreksi_stok"), /before the first selling day: 2 \(/);
      await paksa(k, "DELETE FROM mutasi_stok WHERE jenis = 'opname'");
      // one of the first selling day is normal work
      await paksa(k, "UPDATE mutasi_stok SET tanggal = '2027-01-03' WHERE jenis = 'penyesuaian'");
      siapDengan(await periksa(k, "2027-01-03"), []);
      // the movements of a nota do not count: the test nota has its own row
      await aksiPada(k, CV, "simpan_nota", notaTunai(await satuanDari(k, "UJI-PLF")), "2027-01-01T05:00:00Z");
      const n = await periksa(k);
      assert.deepEqual(belum(n), ["CV:nota_uji"]);
      assert.match(teksBaris(n, "CV", "koreksi_stok"), /^No stock movement/);
    });
  });

  it("held carts from before the first selling day are a reminder with the count until they are finished", async () => {
    await denganUbahan("ditahan", null, async (k) => {
      const tahan = (waktu) => aksiPada(k, CV, "tahan_nota", { versi: 1, nama_tahan: "Uji", keranjang: { baris: [] } }, waktu);
      for (const w of ["2026-12-28T03:00:00Z", "2027-01-02T16:59:59Z", "2027-01-02T17:00:00Z"]) await tahan(w); // the last is 3 Jan 00:00 WIB
      const h = await periksa(k);
      siapDengan(h, ["CV:nota_ditahan"]);
      assert.match(teksBaris(h, "CV", "nota_ditahan"), /^Reminder: held notas from before the first selling day that are still waiting: 2 \(/);
      await paksa(k, "UPDATE nota_ditahan SET status = CASE WHEN dibuat_pada < '2027-01-01' THEN 'dibuang' ELSE 'dilanjutkan' END WHERE dibuat_pada < '2027-01-02T17:00:00Z'");
      const n = await periksa(k);
      siapDengan(n, []);
      assert.equal(teksBaris(n, "CV", "nota_ditahan"), "No held nota from before the first selling day is still waiting");
    });
  });

  it("[rev 3.56] (k7A-1) a stock count left open after the real load is a reminder with the count until it is cancelled; an approved or cancelled one is not", async () => {
    await denganUbahan("opname", null, async (k) => {
      const tenang = await periksa(k);
      assert.equal(teksBaris(tenang, "TOKO2", "opname_terbuka"), "No stock count is waiting to be approved or cancelled");
      const s = await satuanDari(k, "UJI-T2");
      const o = await aksiPada(k, TOKO2, "mulai_opname", { versi: 1, jenis: "stok", lengkap: true, area: ["Rak A"], judul: "Coba hitung" }, "2027-01-01T04:00:00Z");
      const id = o.data.stok_opname.id;
      // open, still being counted
      let h = await periksa(k);
      siapDengan(h, ["TOKO2:opname_terbuka"]);
      assert.match(teksBaris(h, "TOKO2", "opname_terbuka"), /^Reminder: stock counts that are neither approved nor cancelled: 1, of which opening counts: 0 \(/);
      assert.equal(teksBaris(h, "CV", "opname_terbuka"), "No stock count is waiting to be approved or cancelled"); // the other store's row is its own
      // counting closed, not decided: the state the checker found, on the first selling day too
      await aksiPada(k, TOKO2, "kirim_hitung_pc", { versi: 1, stok_opname_id: id, baris: [{ barang_id: s.barang_id, qty: "3", area: "Rak A" }] }, "2027-01-01T04:10:00Z");
      await aksiPada(k, TOKO2, "tutup_hitung_opname", { versi: 1, stok_opname_id: id, buka_lagi: false }, "2027-01-01T04:20:00Z");
      for (const hari of [HARI, "2027-01-03"]) {
        h = await periksa(k, hari);
        siapDengan(h, ["TOKO2:opname_terbuka"]);
        assert.match(teksBaris(h, "TOKO2", "opname_terbuka"), /: 1, of which opening counts: 0 \(no new count can be started until each is finished\. A test count is cancelled in Stok opname, never approved: approving it can change the stock\)$/);
      }
      // cancelled, as the row says: gone, and the stock is as loaded
      await aksiPada(k, TOKO2, "batalkan_opname", { versi: 1, stok_opname_id: id, alasan: "Hanya coba" }, "2027-01-02T04:00:00Z");
      h = await periksa(k);
      siapDengan(h, []);
      assert.equal(teksBaris(h, "TOKO2", "opname_terbuka"), "No stock count is waiting to be approved or cancelled");
      assert.equal((await k.query("SELECT _stok_pada($1, 'infinity')::text AS s", [s.barang_id])).rows[0].s, "10.000");
    });
  });

  it("[rev 3.56] (k7A-1) an opening count that waits is named apart in the same reminder", async () => {
    await denganUbahan("opname_awal", null, async (k) => {
      await aksiPada(k, CV, "mulai_opname", { versi: 1, jenis: "awal", lengkap: true, area: ["Gudang"], judul: "Hitung awal" }, "2027-01-01T04:00:00Z");
      const h = await periksa(k);
      siapDengan(h, ["CV:opname_terbuka"]);
      assert.match(teksBaris(h, "CV", "opname_terbuka"), /^Reminder: stock counts that are neither approved nor cancelled: 1, of which opening counts: 1 \(/);
    });
  });

  it("[rev 3.56] (k7A-8) a payment of an opening debt before the first selling day is a reminder with the count; one on the first selling day is not counted", async () => {
    await denganUbahan("pelunasan", null, async (k) => {
      await aksiPada(k, CV, "muat_saldo_awal", { versi: 1, jenis: "piutang_awal", nomor_batch: "BATCH-UJI-P", berkas_sha256: "e1".repeat(32), tanggal: "2027-01-01",
        jumlah_baris: 1, total_nilai: 750000, baris: [{ no: 1, kode_pelanggan: "PLG-A", nomor_asal: "UJI-1", tanggal_asal: "2026-12-01", jatuh_tempo: "2026-12-31", jumlah: 750000 }] }, "2027-01-01T03:00:00Z");
      const tenang = await periksa(k);
      assert.equal(teksBaris(tenang, "CV", "pelunasan_dini"), "No debt payment is dated before the first selling day");
      const p = (await k.query("SELECT id FROM piutang_awal")).rows[0].id;
      await aksiPada(k, CV, "terima_pembayaran_tempo", { versi: 1, piutang_awal_id: p, metode: "transfer", jumlah: 250000, referensi: "COBA" }, "2027-01-01T05:00:00Z");
      let h = await periksa(k);
      siapDengan(h, ["CV:pelunasan_dini"]);
      assert.match(teksBaris(h, "CV", "pelunasan_dini"), /^Reminder: debt payments dated before the first selling day: 1 \(right only if a customer really paid; a test payment makes a real debt look paid/);
      assert.equal(teksBaris(h, "TOKO2", "pelunasan_dini"), "No debt payment is dated before the first selling day");
      // a real payment on the first selling day itself is ordinary business
      await aksiPada(k, CV, "terima_pembayaran_tempo", { versi: 1, piutang_awal_id: p, metode: "transfer", jumlah: 250000, referensi: "ASLI" }, "2027-01-03T03:00:00Z");
      h = await periksa(k, "2027-01-03");
      assert.match(teksBaris(h, "CV", "pelunasan_dini"), /^Reminder: debt payments dated before the first selling day: 1 \(/);
    });
  });

  it("[rev 3.56] (n1A-1) a test tempo nota that was paid and then cancelled leaves no reminder: its money went back and no debt looks paid", async () => {
    await denganUbahan("pelunasan_batal", null, async (k) => {
      const plg = (await k.query("SELECT id FROM pelanggan WHERE kode = 'PLG-A'")).rows[0].id;
      await aksiPada(k, CV, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: plg, tingkat_harga: "standar", tempo_boleh: true, limit_tempo: 1000000, lama_tempo_hari: 30 }, "2027-01-01T03:30:00Z");
      const n = { ...notaTunai(await satuanDari(k, "UJI-PLF")), pelanggan_id: plg, pembayaran: [{ metode: "tempo", jumlah: 30000, uang_diterima: null, referensi: null }] };
      await aksiPada(k, CV, "simpan_nota", n, "2027-01-01T05:00:00Z");
      const nid = (await k.query("SELECT id FROM nota")).rows[0].id;
      await aksiPada(k, CV, "terima_pembayaran_tempo", { versi: 1, nota_id: nid, metode: "tunai", jumlah: 30000 }, "2027-01-01T05:10:00Z");
      // while the paid test nota is still a sale, both rows speak: the nota itself is BELUM, and its payment is counted
      let h = await periksa(k);
      assert.deepEqual(belum(h), ["CV:nota_uji"]);
      assert.match(teksBaris(h, "CV", "pelunasan_dini"), /^Reminder: debt payments dated before the first selling day: 1 \(/);
      const m = await aksiPada(k, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "batalkan", nota_id: nid, alasan: "Nota uji", rincian: {} }, "2027-01-01T05:20:00Z");
      await aksiPada(k, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: m.data.permintaan_persetujuan.id, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null }, "2027-01-01T05:20:00Z");
      await aksiPada(k, CV, "batalkan_nota", { versi: 1, nota_id: nid, alasan: "Nota uji", persetujuan_id: m.data.permintaan_persetujuan.id, pengembalian: { metode: "tunai", referensi: null } }, "2027-01-01T05:21:00Z");
      assert.deepEqual((await k.query("SELECT jenis, jumlah::text AS jumlah FROM mutasi_uang WHERE nota_id = $1 ORDER BY waktu", [nid])).rows,
        [{ jenis: "pelunasan_tempo", jumlah: "30000" }, { jenis: "pengembalian", jumlah: "-30000" }]);
      h = await periksa(k);
      assert.deepEqual(belum(h), []);
      assert.equal(teksBaris(h, "CV", "pelunasan_dini"), "No debt payment is dated before the first selling day");
    });
  });

  it("[rev 3.56] (k7A-7) the second store's opening stock lies only on items that are switched off: BELUM, in the rehearsal too; one active item in stock is enough", async () => {
    await denganUbahan("stok_mati", null, async (k) => {
      await aksiPada(k, TOKO2, "simpan_barang", { versi: 1, barang: { id: null, kode: "UJI-T3", nama: "Kuas Uji Tiga", kategori: "Uji", satuan_dasar: "buah" }, satuan: [{ id: null, satuan: "buah", isi: "1" }] });
      await aksiPada(k, TOKO2, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: (await satuanDari(k, "UJI-T3")).id, tingkat: "standar", harga: 30000 }] });
      assert.deepEqual(belum(await periksa(k)), []); // a new item without stock beside one in stock: a plain count
      await paksa(k, "UPDATE barang SET aktif = false WHERE kode = 'UJI-T2'");
      const h = await periksa(k);
      assert.deepEqual(belum(h), ["TOKO2:stok_awal"]);
      assert.match(teksBaris(h, "TOKO2", "stok_awal"), /^Opening stock batches with rows: 1, but active items with opening stock: 0 of 1: the second store blocks selling below zero, so nothing could be sold\./);
      assert.match(h.akhir, /^BELUM SIAP \(1 rows\)$/);
      tanpaRahasia(JSON.stringify(h));
      // what the row warns of: the only active item cannot be sold
      await aksiPada(k, TOKO2, "buka_sesi_kas", { versi: 1, modal_awal: MODAL }, PAGI).catch(() => {});
      await assert.rejects(aksiPada(k, TOKO2, "simpan_nota", notaTunai(await satuanDari(k, "UJI-T3")), PAGI), /STOK_TIDAK_CUKUP/);
      // the CV opens without stock by decision 326: the same picture there is not judged
      assert.ok(!belum(h).includes("CV:stok_awal"));
      await paksa(k, "UPDATE barang SET aktif = true WHERE kode = 'UJI-T2'");
      assert.deepEqual(belum(await periksa(k)), []);
    });
    await denganUbahan("stok_mati_gladi", [`UPDATE toko SET nama_nota = '${NAMA_NOTA_GLADI}', mulai_jual = '2026-11-20'`, "UPDATE pengaturan_pajak SET berlaku_mulai = '2026-11-20'",
      "UPDATE batch_saldo_awal SET nomor_batch = CASE jenis WHEN 'stok' THEN 'GLADI-STOK-1' ELSE 'GLADI-1' END",
      "INSERT INTO barang SELECT (jsonb_populate_record(b, jsonb_build_object('id', gen_random_uuid(), 'kode', 'UJI-T9', 'kode_kunci', 'uji-t9'))).* FROM barang b WHERE b.kode = 'UJI-T2'",
      "UPDATE barang SET aktif = false WHERE kode = 'UJI-T2'"], async (k) => {
      const h = await periksaSiap(k, { lingkungan: "lokal", hariIni: "2026-12-28" });
      assert.ok(belum(h).includes("TOKO2:stok_awal"), JSON.stringify(belum(h)));
    });
  });

  it("the emptying puts the rehearsal's nota message, brand and Blokir back: BELUM until each is corrected", async () => {
    await denganUbahan("kosong_sisa", `UPDATE toko SET nama_nota = '${NAMA_NOTA_GLADI}', mulai_jual = '2026-12-28'`, async (k) => {
      await aksiPada(k, CV, "simpan_toko", { versi: 1, stok_minus: "blokir", pesan_nota: NAMA_NOTA_GLADI, merek_cetak: "GLADI" }, "2026-12-28T03:00:00Z");
      assert.equal((await kosongkan(k, { lingkungan: "lokal", pulihkan: true })).ok, true);
      for (const [t, id] of Object.entries(TOKO_ID)) await aksiPada(k, id, "simpan_toko", { versi: 1, nama_nota: IDENTITAS[t].nama_nota }, "2026-12-31T03:00:00Z");
      const soal = (h) => belum(h).filter((x) => /nama_nota|teks_nota|stok_minus/.test(x));
      assert.deepEqual(soal(await periksa(k)), ["CV:teks_nota", "CV:stok_minus"]);
      await aksiPada(k, CV, "simpan_toko", { versi: 1, stok_minus: "peringatan", pesan_nota: "Barang yang dibeli\nharap diperiksa", merek_cetak: "GLADIOL UJI" }, W2);
      const h = await periksa(k);
      assert.deepEqual(soal(h), []);
      assert.equal(teksBaris(h, "CV", "teks_nota"), "The nota message and the printed brand hold no rehearsal text");
      tanpaRahasia(JSON.stringify(h));
      assert.doesNotMatch(JSON.stringify(h), /GLADIOL|harap diperiksa/);
      await aksiPada(k, CV, "simpan_toko", { versi: 1, pesan_nota: "* * *", merek_cetak: null }, W2); // signs only: not a rehearsal text
      assert.deepEqual(soal(await periksa(k)), []);
    });
  });

  it("the first drawer was opened by hand on 1 Jan and closed: OK, and the day opens on 3 Jan; one of December does not count", async () => {
    await denganUbahan("laci_tangan", ["DELETE FROM batch_saldo_awal WHERE jenis = 'modal_awal'", TUTUP, "UPDATE sesi_kas SET batch_saldo_awal_id = NULL"], async (k) => {
      for (const hari of ["2027-01-01", HARI, "2027-01-03"]) siapDengan(await periksa(k, hari), []);
      await paksa(k, `UPDATE sesi_kas SET tanggal = '2026-12-31' WHERE toko_id = '${TOKO2}'`);
      assert.deepEqual(belum(await periksa(k)), ["TOKO2:modal_awal", "TOKO2:sesi_lama"]);
      await pagiPertama(k, CV, "UJI-PLF");
    });
  });

  it("a drawer of an earlier day that is still open is a reminder, and the first cash sale is refused until it is closed", async () => {
    await denganUbahan("laci_kemarin", null, async (k) => {
      const buka = "No drawer of an earlier day is still open";
      const teks = async (hari, toko = "CV") => teksBaris(await periksa(k, hari), toko, "sesi_terbuka");
      assert.equal(await teks("2027-01-01"), buka); // today's own drawer
      for (const hari of [HARI, "2027-01-03"]) {
        siapDengan(await periksa(k, hari), ["CV:sesi_terbuka", "TOKO2:sesi_terbuka"]);
        assert.equal(await teks(hari), "Reminder: the drawer of an earlier day is still open (drawers: 1): close it in Kas harian before the first sale. Until it is closed every cash sale is refused, "
          + "also the first one of the first selling day");
      }
      const jual = async () => aksiPada(k, CV, "simpan_nota", notaTunai(await satuanDari(k, "UJI-PLF")), PAGI);
      await assert.rejects(jual(), /SESI_KAS_HARI_LALU/);
      const id = (await k.query("SELECT id FROM sesi_kas WHERE toko_id = $1", [CV])).rows[0].id;
      await aksiPada(k, CV, "tutup_sesi_kas", { versi: 1, sesi_kas_id: id, uang_dihitung: MODAL }, W2);
      assert.equal(await teks(HARI), buka);
      assert.match(await teks(HARI, "TOKO2"), /^Reminder/); // the other store's own drawer
      await pagiPertama(k, CV, "UJI-PLF");
      assert.equal(await teks("2027-01-03"), buka);
    });
  });
});

describe("a database built like production, through the cloud route", () => {
  const ROLE = "github-deploy@kasir-toko-ih.iam"; // the IAM login --cloud uses on production
  let prod;
  let su;
  let dibuat = false;
  before(async () => {
    su = await bukaKlien(urlDb("postgres"));
    if ((await su.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [ROLE])).rowCount === 0) {
      await su.query(`CREATE ROLE ${su.escapeIdentifier(ROLE)} LOGIN NOSUPERUSER`);
      dibuat = true;
    }
    await su.query(`GRANT ${PEMILIK_UJI} TO ${su.escapeIdentifier(ROLE)}`);
    prod = await dbBaru("siap_prod");
    const k = await bukaKlien(prod.url);
    try {
      await k.query(`SET ROLE ${PEMILIK_UJI}`);
      await terapkanSql(k, { lingkungan: "produksi", cetak: () => {} });
    } finally {
      await k.end();
    }
  });
  after(async () => {
    await prod?.hapus();
    if (dibuat) await su.query(`DROP ROLE IF EXISTS ${su.escapeIdentifier(ROLE)}`).catch(() => {});
    await su?.end();
  });
  const awan = (target, args = []) => jalankanAlat("tools/periksa-siap.mjs", ["--cloud", "--lingkungan", "produksi", "--peran", PEMILIK_UJI, ...args],
    { POS_SQL_PALSU_URL: gantiDb(target.url, "postgres"), POS_SQL_PALSU_DB: target.db });

  it("nothing set up: both stores BELUM, no other store row, the rules OK, no crash", () => {
    const h = awan(prod);
    assert.equal(h.status, 1, h.semua);
    assert.equal(h.galat, "");
    assert.equal(h.keluar, ["Mode: CV no store yet", "Mode: TOKO2 no store yet", "[BELUM] CV: The store does not exist yet", "[BELUM] TOKO2: The store does not exist yet",
      "[OK] Database: The database rules are complete (periksa_aturan)", CATATAN, "BELUM SIAP (2 rows)", ""].join("\n"));
    assert.equal(awan(prod, ["--keluar-nol"]).status, 0);
  });

  it("only the owner and the two empty stores: everything still to do is BELUM", async () => {
    const k = await bukaKlien(prod.url);
    try {
      await k.query(`SET ROLE ${PEMILIK_UJI}`);
      await k.query("SELECT pasang_awal($1, 'Pemilik Uji', $2::jsonb)", [UID,
        JSON.stringify(TOKO_PRODUKSI.map((t) => ({ ...t, nama_nota: NAMA_NOTA_KOSONG, mulai_jual: MULAI_JUAL_ASLI })))]);
      const h = await periksaSiap(k, { lingkungan: "produksi", hariIni: HARI });
      const sama = ["nama_nota", "alamat_telepon", "pajak", "barang", "stok_awal", "modal_awal", "kasir", "pin"];
      assert.deepEqual(belum(h).sort(), [...sama.map((x) => `CV:${x}`), "CV:npwp", ...sama.map((x) => `TOKO2:${x}`), "TOKO2:stok_minus"].sort());
    } finally {
      await k.end();
    }
    const h = awan(prod, ["--keluar-nol"]);
    assert.equal(h.status, 0, h.semua);
    assert.ok(h.keluar.endsWith(`\n${CATATAN}\nBELUM SIAP (18 rows)\n`), h.keluar);
    tanpaRahasia(h.semua);
  });

  it("a check that cannot run exits 1 even with --keluar-nol, and shows only the error code of the database", async () => {
    const lain = awan(siap, ["--keluar-nol"]); // a practice-kind database under the production name
    assert.equal(lain.status, 1, lain.semua);
    assert.match(lain.galat, /not production: refusing/);
    const kosong = await dbBaru("siap_kosong"); // tables only, no migrations: tanggal_wib is missing
    try {
      const h = awan(kosong, ["--keluar-nol"]);
      assert.equal(h.status, 1);
      assert.equal(h.semua.trim(), "periksa-siap: the check could not run (database error 42883)");
    } finally {
      await kosong.hapus();
    }
    assert.match(jalankanAlat("tools/periksa-siap.mjs", ["--cloud"]).galat, /--lingkungan is needed/);
    assert.match(jalankanAlat("tools/periksa-siap.mjs", ["--lingkungan", "produksi", "--url", siap.url]).galat, /produksi needs --cloud/);
  });
});

// [rev 3.56] the log is public: the server's own words can name a host, a user or a project
describe("a connection that fails", () => {
  const PRIBADI = "rahasia-uji-bocor";

  it("the database cannot be opened, or the role cannot be taken: one fixed sentence and the error class", () => {
    for (const h of [
      jalankanAlat("tools/periksa-siap.mjs", ["--lingkungan", "lokal", "--url", gantiDb(siap.url, PRIBADI), "--keluar-nol"]),
      jalankanAlat("tools/periksa-siap.mjs", ["--lingkungan", "lokal", "--url", siap.url, "--peran", PRIBADI, "--keluar-nol"]),
    ]) {
      assert.equal(h.semua.trim(), "periksa-siap: the check could not connect to the database (DatabaseError); nothing was checked");
      assert.equal(h.status, 1);
    }
  });

  it("whatever the connection throws, its message is not shown", async () => {
    const { utama } = await import("../periksa-siap.mjs");
    class ConnectorError extends Error {}
    for (const [salah, kelas] of [[new ConnectorError(`${PRIBADI} at 10.9.8.7`), "ConnectorError"], [new Error(`${PRIBADI} has _jalankan_aksi_pada`), "Error"], [PRIBADI, "String"], [undefined, "unknown"]]) {
      await assert.rejects(utama(["--lingkungan", "lokal"], async () => { throw salah; }), (e) => {
        assert.equal(e.message, `the check could not connect to the database (${kelas}); nothing was checked`);
        assert.equal(e.cause, undefined);
        return true;
      });
    }
  });

  it("a connection that is cut in the middle prints no trace of the program", async () => {
    const server = net.createServer((s) => {
      s.on("error", () => {});
      s.once("data", () => {
        s.write(Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0, 0x5a, 0, 0, 0, 5, 0x49])); // signed in, ready for a query
        s.once("data", () => s.destroy());
      });
    });
    await new Promise((ok) => server.listen(0, "127.0.0.1", () => ok(undefined)));
    try {
      const h = await jalankanAlatAsync("tools/periksa-siap.mjs", ["--lingkungan", "lokal", "--url", `postgresql://${PRIBADI}@127.0.0.1:${server.address().port}/x?sslmode=disable`]);
      assert.equal(h.status, 1);
      assert.match(h.semua.trim(), /^periksa-siap: the check could not (connect to the database|run) \(Error\); nothing was checked$/);
    } finally {
      server.close();
    }
  });
});

describe("periksa-siap.yml", () => {
  const baca = (n) => YAML.parse(fs.readFileSync(path.join(AKAR, ".github", "workflows", n), "utf8"));
  const alur = baca("periksa-siap.yml");
  const langkah = alur.jobs.periksa.steps;
  const masuk = (l) => langkah.findIndex((s) => String(s.uses).startsWith("google-github-actions/auth@") && s.if === `inputs.lingkungan == '${l}'`);

  it("only by hand; the owner's account, a first attempt and the default branch are checked before any sign-in", () => {
    assert.deepEqual(Object.keys(alur.on), ["workflow_dispatch"]);
    assert.deepEqual(alur.on.workflow_dispatch.inputs.lingkungan.options, ["latihan", "produksi"]);
    assert.deepEqual(alur.permissions, {});
    assert.equal(langkah[0].id, "precheck");
    for (const r of [/\$RUN_ATTEMPT" != "1"/, /\$ACTOR_ID" != "6465917"/, /\$EVENT_NAME" != "workflow_dispatch"/, /refs\/heads\/\$DEFAULT_BRANCH/]) assert.match(langkah[0].run, r);
  });

  it("the same sign-in as the release for each project; the only tool it runs is the read-only check", () => {
    const rilis = baca("rilis.yml");
    for (const l of ["latihan", "produksi"]) {
      assert.ok(masuk(l) > 0, l);
      assert.deepEqual(langkah[masuk(l)].with, rilis.jobs[l].steps.find((s) => String(s.uses).startsWith("google-github-actions/auth@")).with);
    }
    const alatDipakai = langkah.flatMap((s) => [...String(s.run ?? "").matchAll(/node (\S+)/g)].map((m) => m[1]));
    assert.deepEqual(alatDipakai, ["tools/periksa-siap.mjs"]);
    assert.match(langkah.at(-1).run, /--cloud --lingkungan "\$LINGKUNGAN" --keluar-nol/);
  });
});
