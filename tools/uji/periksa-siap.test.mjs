// tools/periksa-siap.mjs (spec 11.2): is each store ready to sell? The library and the CLI against private copies of a
// seeded local database, and the cloud route against a database built like production. Invented data only.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import YAML from "yaml";
import { gantiDb, urlDb } from "../lib/koneksi.mjs";
import { terapkanSql } from "../lib/migrasi.mjs";
import { modeDari, periksaSiap } from "../lib/siap.mjs";
import { MULAI_JUAL_ASLI, NAMA_NOTA_GLADI, NAMA_NOTA_KOSONG, NAMA_NOTA_LATIHAN, TOKO_PRODUKSI } from "../lib/tahap.mjs";
import { AKAR, PEMILIK_UJI, bukaKlien, dbBaru, jalankanAlat, siapkanServer } from "./bantu.mjs";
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
      const s = await k.query(`SELECT s.id FROM satuan_jual s JOIN barang b ON b.id = s.barang_id WHERE b.toko_id = $1 AND s.satuan = b.satuan_dasar`, [id]);
      await aksiPada(k, id, "ubah_harga", { versi: 1, harga: s.rows.map((r) => ({ satuan_jual_id: r.id, tingkat: "standar", harga: 30000 })) });
      // an empty opening stock batch counts (the second store starts without stock)
      await aksiPada(k, id, "muat_saldo_awal", { versi: 1, jenis: "stok", nomor_batch: "BATCH-UJI-S", berkas_sha256: "ab".repeat(32), tanggal: "2026-11-20",
        jumlah_baris: 0, total_nilai: 0, baris: [] });
      await aksiPada(k, id, "muat_saldo_awal", { versi: 1, jenis: "modal_awal", nomor_batch: "BATCH-UJI-M", berkas_sha256: "cd".repeat(32), tanggal: "2026-11-20",
        jumlah_baris: 1, total_nilai: MODAL, baris: [{ no: 1, jumlah: MODAL }] });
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
    assert.match(h.keluar, /\nSIAP\n$/);
    for (const b of h.keluar.trim().split("\n").slice(2, -1)) assert.match(b, /^\[OK\] (CV|TOKO2|Database): /);
    assert.match(h.keluar, /\[OK\] CV: A tax setting is in force on the selling day \(PKP: no\)/);
    tanpaRahasia(h.semua);
    assert.deepEqual(await sidikJari(siap.url), awal);
  });

  it("the list of rows: every check once per store, NPWP only for the CV, the stock rule only for the second store", async () => {
    await denganUbahan("daftar", null, async (k) => {
      const h = await periksaSiap(k, { lingkungan: "lokal", hariIni: HARI });
      const bersama = ["toko", "mulai_jual", "nama_nota", "alamat_telepon", "pajak", "barang", "harga", "stok_awal", "modal_awal", "kasir", "pin", "batch_gladi", "nota_lama"];
      const kunci = (t) => h.baris.filter((b) => b.toko === t).map((b) => b.kunci).sort();
      assert.deepEqual(kunci("CV"), [...bersama, "npwp"].sort());
      assert.deepEqual(kunci("TOKO2"), [...bersama, "stok_minus"].sort());
      assert.deepEqual(kunci(null), ["aturan"]);
      assert.deepEqual(h.mode, [{ toko: "CV", mode: "asli", hari: "2027-01-03" }, { toko: "TOKO2", mode: "asli", hari: "2027-01-03" }]);
      // the check runs in its own READ ONLY transaction and leaves none open
      await k.query("CREATE TEMP TABLE sisa (x int)");
      assert.equal((await k.query("SELECT now() = statement_timestamp() AS luar")).rows[0].luar, true);
    });
  });

  it("the rehearsal: SIAP with the rehearsal header, an early first selling date and rehearsal batches", async () => {
    await denganUbahan("gladi", [`UPDATE toko SET nama_nota = '${NAMA_NOTA_GLADI}', mulai_jual = '2026-11-20'`,
      "UPDATE pengaturan_pajak SET berlaku_mulai = '2026-11-20'",
      "UPDATE batch_saldo_awal SET nomor_batch = CASE jenis WHEN 'stok' THEN 'GLADI-STOK-1' ELSE 'GLADI-1' END"], async (k, d) => {
      const h = alat(d.url);
      assert.equal(h.status, 0, h.semua);
      const hari = (await k.query("SELECT tanggal_wib(now())::text AS h")).rows[0].h;
      assert.ok(h.keluar.startsWith(`Mode: CV rehearsal, checked for selling on ${hari}\nMode: TOKO2 rehearsal, checked for selling on ${hari}\n`), h.keluar);
      assert.match(h.keluar, /The nota header is the rehearsal text \(not for real selling\)/);
      assert.match(h.keluar, /\nSIAP\n$/);
      tanpaRahasia(h.semua);
    });
  });

  it("the rehearsal is checked for today, not for 3 Jan: real settings that start on 1 Jan are BELUM on 28 Dec", async () => {
    await denganUbahan("gladi_awal", `UPDATE toko SET nama_nota = '${NAMA_NOTA_GLADI}'`, async (k) => {
      const h = await periksaSiap(k, { lingkungan: "lokal", hariIni: "2026-12-28" });
      assert.deepEqual(belum(h), ["CV:mulai_jual", "CV:pajak", "TOKO2:mulai_jual", "TOKO2:pajak"]);
    });
  });

  it("each store has its own mode; the practice text means practice", async () => {
    assert.equal(modeDari(NAMA_NOTA_LATIHAN), "latihan");
    assert.equal(modeDari(NAMA_NOTA_KOSONG), "asli");
    await denganUbahan("campur", `UPDATE toko SET nama_nota = '${NAMA_NOTA_LATIHAN}', mulai_jual = '2026-12-01' WHERE kode = 'TOKO2'`, async (k) => {
      const h = await periksaSiap(k, { lingkungan: "lokal", hariIni: HARI });
      assert.deepEqual(h.mode, [{ toko: "CV", mode: "asli", hari: "2027-01-03" }, { toko: "TOKO2", mode: "latihan", hari: HARI }]);
      assert.deepEqual(belum(h), []);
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
    ["alamat", "UPDATE toko SET alamat = NULL WHERE kode = 'CV'", ["CV:alamat_telepon"], /^The address is not filled$/],
    ["telepon", "UPDATE toko SET telepon = '  ' WHERE kode = 'TOKO2'", ["TOKO2:alamat_telepon"], /^The phone is not filled$/],
    ["npwp_pkp", ["UPDATE toko SET npwp = NULL WHERE kode = 'CV'", `UPDATE pengaturan_pajak SET pkp = true WHERE ${cv}`], ["CV:npwp"], /NPWP is not filled$/],
    ["pajak", `UPDATE pengaturan_pajak SET berlaku_mulai = '2027-01-04' WHERE ${t2}`, ["TOKO2:pajak"], /No tax setting/],
    ["barang", `UPDATE barang SET aktif = false WHERE ${t2}`, ["TOKO2:barang"], /no active items/],
    ["satuan_mati", "UPDATE satuan_jual SET aktif = false WHERE barang_id IN (SELECT id FROM barang WHERE kode IN ('UJI-NOL', 'UJI-PLF'))", ["CV:harga"], /Standar price: 2$/],
    ["harga_tukang", "UPDATE harga SET tingkat = 'tukang' WHERE barang_id = (SELECT id FROM barang WHERE kode = 'UJI-T2')", ["TOKO2:harga"], /Standar price: 1$/],
    ["stok_awal", `DELETE FROM batch_saldo_awal WHERE jenis = 'stok' AND ${t2}`, ["TOKO2:stok_awal"], /No opening stock/],
    ["modal_awal", [`DELETE FROM batch_saldo_awal WHERE jenis = 'modal_awal' AND ${cv}`, `DELETE FROM sesi_kas WHERE ${cv}`], ["CV:modal_awal"], /No cash float/],
    ["stok_minus", "UPDATE toko SET stok_minus = 'peringatan'", ["TOKO2:stok_minus"], /not blocked/],
    ["kasir_mati", `UPDATE pengguna SET aktif = false WHERE uid = '${KASIR}'`, ["TOKO2:kasir"], /no active cashier/],
    ["kasir_keluar", `UPDATE keanggotaan_toko SET aktif = false WHERE peran = 'kasir' AND ${t2}`, ["TOKO2:kasir"], /no active cashier/],
    ["pin_senior", `DELETE FROM rahasia_pengguna WHERE pengguna_uid = '${SENIOR}'`, ["CV:pin"], /without a PIN: 1$/],
    ["pin_pemilik", `UPDATE rahasia_pengguna SET pin_hash = NULL WHERE pengguna_uid = '${UID}'`, ["CV:pin", "TOKO2:pin"], /without a PIN: 1$/],
    ["batch_gladi", `UPDATE batch_saldo_awal SET nomor_batch = 'GLADI-1' WHERE jenis = 'modal_awal' AND ${t2}`, ["TOKO2:batch_gladi"], /rehearsal batch is still loaded/],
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
      const s = (await k.query("SELECT s.id, s.barang_id FROM satuan_jual s JOIN barang b ON b.id = s.barang_id WHERE b.kode = 'UJI-PLF' AND s.satuan = 'batang'")).rows[0];
      await aksiPada(k, TOKO_ID.CV, "simpan_nota", { versi: 1, jenis_nota: "eceran", pelanggan_id: null, tingkat_harga: null, persetujuan_tingkat_id: null,
        baris: [{ barang_id: s.barang_id, satuan_jual_id: s.id, qty: "1", harga_manual: null }], diskon_nota: null, ongkir: 0, persetujuan_ongkir_id: null,
        pembayaran: [{ metode: "tunai", jumlah: 30000, uang_diterima: null, referensi: null }], persetujuan_tempo_id: null, komisi: null,
        total_tampil: 30000, minta_cetak: false, salinan: null, perangkat: null, catatan: null }, waktu);
      assert.deepEqual(belum(await periksaSiap(k, { lingkungan: "lokal", hariIni: "2027-01-05" })), []);
      await k.query("RESET ROLE");
      await k.query("SET session_replication_role = replica");
      await k.query("UPDATE nota SET tanggal = '2026-12-31'");
      await k.query(`SET ROLE ${PEMILIK_UJI}`);
      const h = await periksaSiap(k, { lingkungan: "lokal", hariIni: "2027-01-05" });
      assert.deepEqual(belum(h), ["CV:nota_lama"]);
      assert.match(teksBaris(h, "CV", "nota_lama"), /dated before 2027-01-01/);
    });
  });

  it("the CLI: BELUM SIAP with the number of rows, exit 1; --keluar-nol exits 0 with the same lines", async () => {
    await denganUbahan("cli", ["UPDATE toko SET alamat = NULL", "UPDATE toko SET stok_minus = 'peringatan'"], async (_k, d) => {
      const h = alat(d.url);
      assert.equal(h.status, 1, h.semua);
      assert.match(h.keluar, /\[BELUM\] CV: The address is not filled\n/);
      assert.match(h.keluar, /\[BELUM\] TOKO2: Selling below zero stock is not blocked\n/);
      assert.match(h.keluar, /\nBELUM SIAP \(3 rows\)\n$/);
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
        assert.match(teksBaris(h, "CV", "pajak"), new RegExp(`PKP: ${pkp}`));
      }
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
      "[OK] Database: The database rules are complete (periksa_aturan)", "BELUM SIAP (2 rows)", ""].join("\n"));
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
    assert.match(h.keluar, /BELUM SIAP \(18 rows\)\n$/);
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
