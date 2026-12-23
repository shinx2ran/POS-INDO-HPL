// tools/pasang-awal.mjs for PRODUCTION (--tahap gladi|asli) and --tambah-anggota, and the workflows that start them. A fake
// Auth (no Google); the cloud route against the local server through POS_SQL_PALSU_URL. Invented data only.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import YAML from "yaml";
import { urlDb } from "../lib/koneksi.mjs";
import { terapkanSql } from "../lib/migrasi.mjs";
import { MULAI_JUAL_ASLI, MULAI_JUAL_GLADI_PALING_LAMBAT, NAMA_NOTA_GLADI, NAMA_NOTA_KOSONG } from "../lib/tahap.mjs";
import { PERAN_ANGGOTA, PESAN_BANYAK_AKUN, PESAN_TIDAK_ADA_AKUN_BARU, PESAN_TIDAK_ADA_AKUN_PRODUKSI, aturanTahap, pasang, pesanBanyakAkunBaru, utama } from "../pasang-awal.mjs";
import { aturKlaim, daftarPengguna } from "../pengguna.mjs";
import { AKAR, PEMILIK_UJI, bukaKlien, dbBaru, folderSementara, jalankanAlat, siapkanServer } from "./bantu.mjs";
import { salinDb } from "./saldo-bantu.mjs";

const ROLE_DEPLOY = "github-deploy@kasir-toko-ih.iam"; // the IAM login of the cloud route on production
const GITHUB = { GITHUB_ACTIONS: "true", GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_RUN_ATTEMPT: "1" };
const PRODUKSI = ["--cloud", "--lingkungan", "produksi", "--peran-db", PEMILIK_UJI];

/** The Auth calls the tool makes, over an in-memory list; `gagalKlaim` (true, or a test of the uid) makes setting a claim fail. */
function authPalsu(akun, { gagalKlaim = false } = {}) {
  return {
    akun,
    listUsers: async () => ({ users: akun.map((u) => ({ uid: u.uid, email: u.email, customClaims: u.klaim, disabled: u.nonaktif === true })) }),
    getUser: async (uid) => ({ uid, customClaims: akun.find((x) => x.uid === uid).klaim }),
    setCustomUserClaims: async (uid, klaim) => {
      if (typeof gagalKlaim === "function" ? gagalKlaim(uid) : gagalKlaim) throw new Error(`refused for ${uid}`);
      akun.find((x) => x.uid === uid).klaim = klaim;
    },
    revokeRefreshTokens: async () => {},
  };
}
const orang = (n, lain = {}) => ({ uid: `uid-uji-${n}`, email: `${n}@contoh.test`, ...lain });

let dasar;
let d; // a fresh production-kind database for each test
let k;
let su;
let rolDibuat = false;
before(async () => {
  await siapkanServer();
  su = await bukaKlien(urlDb("postgres"));
  if ((await su.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [ROLE_DEPLOY])).rowCount === 0) {
    await su.query(`CREATE ROLE ${su.escapeIdentifier(ROLE_DEPLOY)} LOGIN NOSUPERUSER`);
    rolDibuat = true;
  }
  await su.query(`GRANT ${PEMILIK_UJI} TO ${su.escapeIdentifier(ROLE_DEPLOY)}`);
  dasar = await dbBaru("siap_prod");
  const b = await bukaKlien(dasar.url);
  try {
    await b.query(`SET ROLE ${PEMILIK_UJI}`);
    await terapkanSql(b, { lingkungan: "produksi", cetak: () => {} });
  } finally {
    await b.end();
  }
  process.env.POS_SQL_PALSU_URL = urlDb("postgres");
});
after(async () => {
  delete process.env.POS_SQL_PALSU_URL;
  delete process.env.POS_SQL_PALSU_DB;
  await k?.end();
  await d?.hapus();
  await dasar?.hapus();
  if (rolDibuat) await su.query(`DROP ROLE IF EXISTS ${su.escapeIdentifier(ROLE_DEPLOY)}`).catch(() => {});
  await su?.end();
});
async function dbSegar() {
  await k?.end();
  await d?.hapus();
  d = await salinDb(dasar, "siap_prod_uji");
  k = await bukaKlien(d.url);
  await k.query(`SET ROLE ${PEMILIK_UJI}`);
  process.env.POS_SQL_PALSU_DB = d.db;
}

/** Runs the command line in this process with the fake Auth: { keluar, galat } (galat null when it ended well). */
async function alat(auth, args, env = {}) {
  const baris = [];
  let galat = null;
  try {
    await utama([...PRODUKSI, ...args], { env: { ...GITHUB, ...env }, auth, cetak: (b) => baris.push(b) });
  } catch (e) {
    galat = e.message;
  }
  return { keluar: baris.join("\n"), galat };
}

const q = async (sql) => (await k.query(sql)).rows;
/** Everything the tool may write, for "nothing changed" checks. */
const potret = async () => ({
  toko: await q("SELECT * FROM toko ORDER BY kode"), pengguna: await q("SELECT * FROM pengguna ORDER BY uid"),
  anggota: await q("SELECT * FROM keanggotaan_toko ORDER BY pengguna_uid, toko_id"), pajak: await q("SELECT * FROM pengaturan_pajak ORDER BY id"),
  permintaan: (await q("SELECT count(*)::int AS n FROM permintaan_aksi"))[0].n, galat: (await q("SELECT count(*)::int AS n FROM daftar_galat"))[0].n,
  audit: (await q("SELECT count(*)::int AS n FROM log_audit"))[0].n,
});
const KOSONG = { toko: [], pengguna: [], anggota: [], pajak: [], permintaan: 0, galat: 0, audit: 0 };
const hariIni = async () => (await q("SELECT tanggal_wib(now())::text AS t"))[0].t;

describe("aturanTahap", () => {
  it("gladi: sells from today, at the latest 28 Dec, CV PKP; asli: from 1 Jan 2027, both non-PKP; the tax row never starts in the past", () => {
    const ringkas = (t, h) => { const a = aturanTahap(t, h); return [a.toko[0].mulai_jual, a.toko[1].mulai_jual, a.pajakMulai, a.pkp.CV, a.pkp.TOKO2, a.toko[0].nama_nota]; };
    assert.deepEqual(ringkas("gladi", "2026-12-24"), ["2026-12-24", "2026-12-24", "2026-12-24", true, false, NAMA_NOTA_GLADI]);
    assert.deepEqual(ringkas("gladi", "2026-12-30"), ["2026-12-28", "2026-12-28", "2026-12-30", true, false, NAMA_NOTA_GLADI]);
    assert.deepEqual(ringkas("asli", "2026-12-30"), ["2027-01-01", "2027-01-01", "2027-01-01", false, false, NAMA_NOTA_KOSONG]);
    assert.deepEqual(ringkas("asli", "2027-01-02"), ["2027-01-01", "2027-01-01", "2027-01-02", false, false, NAMA_NOTA_KOSONG]);
    assert.throws(() => aturanTahap("lain", "2026-12-30"), /--tahap must be one of/);
  });
});

describe("production: the first setup", () => {
  beforeEach(dbSegar);

  for (const tahap of ["gladi", "asli"]) {
    it(`--tahap ${tahap}: stores, tax rows, TOKO2 blokir, no sample row; a second run changes nothing but the claim`, async () => {
      const auth = authPalsu([orang("satu"), orang("mati", { nonaktif: true })]);
      const h = await alat(auth, ["--tahap", tahap], { POS_NAMA: " Nama Uji Pemilik " });
      assert.equal(h.galat, null);
      const hari = await hariIni();
      const harap = aturanTahap(tahap, hari);
      const mulai = tahap === "asli" ? MULAI_JUAL_ASLI : hari < MULAI_JUAL_GLADI_PALING_LAMBAT ? hari : MULAI_JUAL_GLADI_PALING_LAMBAT;
      const nota = tahap === "asli" ? NAMA_NOTA_KOSONG : NAMA_NOTA_GLADI;
      assert.deepEqual(await q("SELECT kode, nama, nama_nota, awalan_nota, mulai_jual::text AS mulai, stok_minus, npwp, alamat FROM toko ORDER BY kode"), [
        { kode: "CV", nama: "CV", nama_nota: nota, awalan_nota: "CV", mulai, stok_minus: "peringatan", npwp: null, alamat: null },
        { kode: "TOKO2", nama: "Toko Kedua", nama_nota: nota, awalan_nota: "TD", mulai, stok_minus: "blokir", npwp: null, alamat: null },
      ]);
      assert.deepEqual(await q("SELECT t.kode, p.pkp, p.berlaku_mulai::text AS mulai FROM pengaturan_pajak p JOIN toko t ON t.id = p.toko_id ORDER BY t.kode"),
        [{ kode: "CV", pkp: tahap === "gladi", mulai: harap.pajakMulai }, { kode: "TOKO2", pkp: false, mulai: harap.pajakMulai }]);
      assert.deepEqual(await q("SELECT p.uid, p.nama, k.peran, k.aktif FROM keanggotaan_toko k JOIN pengguna p ON p.uid = k.pengguna_uid"),
        Array(2).fill({ uid: "uid-uji-satu", nama: "Nama Uji Pemilik", peran: "pemilik", aktif: true }));
      assert.deepEqual(await q("SELECT (SELECT count(*) FROM barang)::int AS barang, (SELECT count(*) FROM pelanggan)::int AS pelanggan, (SELECT count(*) FROM batch_saldo_awal)::int AS batch"),
        [{ barang: 0, pelanggan: 1, batch: 0 }]);
      assert.equal((await q("SELECT periksa_aturan('produksi') AS h"))[0].h.ok, true);
      assert.deepEqual(auth.akun.map((u) => u.klaim), [{ pos_anggota: true }, undefined]);
      assert.doesNotMatch(h.keluar, /Nama Uji|uid-uji|@/);

      const awal = await potret();
      delete auth.akun[0].klaim;
      const h2 = await alat(auth, ["--tahap", tahap === "asli" ? "gladi" : "asli"], { POS_NAMA: "Nama Lain" });
      assert.equal(h2.galat, null);
      assert.match(h2.keluar, /already set up\. Nothing was changed, except/);
      assert.deepEqual(await potret(), awal);
      assert.deepEqual(auth.akun[0].klaim, { pos_anggota: true });
      assert.doesNotMatch(h2.keluar, /Nama|uid-uji|@/);
    });
  }

  it("the name is Pemilik without --nama and POS_NAMA (an empty POS_NAMA too); --nama wins over POS_NAMA", async () => {
    assert.equal((await alat(authPalsu([orang("satu")]), ["--tahap", "asli"], { POS_NAMA: "" })).galat, null);
    assert.equal((await q("SELECT nama FROM pengguna"))[0].nama, "Pemilik");
    await dbSegar();
    assert.equal((await alat(authPalsu([orang("satu")]), ["--tahap", "asli", "--nama", "Uji A"], { POS_NAMA: "Uji B" })).galat, null);
    assert.equal((await q("SELECT nama FROM pengguna"))[0].nama, "Uji A");
  });

  it("all or nothing: when a later step is refused, the owner and the stores are gone too, and no claim is given", async () => {
    // the last step of the setup is made to fail, after pasang_awal and both tax rows
    await k.query("CREATE OR REPLACE FUNCTION _aksi_simpan_toko(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$ BEGIN PERFORM _tolak('SIBUK', '{}'::jsonb); END $$");
    const auth = authPalsu([orang("satu")]);
    const h = await alat(auth, ["--tahap", "asli"]);
    assert.equal(h.galat, "simpan_toko: SIBUK");
    assert.deepEqual(await potret(), KOSONG);
    assert.equal(auth.akun[0].klaim, undefined);
  });

  it("refused with nothing written: no account, two accounts, a bad name, a wrong or missing --tahap, practice options, not the manual job", async () => {
    const satu = [orang("satu")];
    const tolak = async (akun, args, env, pesan) => {
      const auth = authPalsu(akun);
      const h = await alat(auth, args, env);
      if (typeof pesan === "string") assert.equal(h.galat, pesan);
      else assert.match(String(h.galat), pesan);
      assert.equal(h.keluar, "");
      assert.ok(auth.akun.every((u) => u.klaim === undefined));
      assert.deepEqual(await potret(), KOSONG);
    };
    const T = ["--tahap", "asli"];
    await tolak([], T, {}, PESAN_TIDAK_ADA_AKUN_PRODUKSI);
    assert.match(PESAN_TIDAK_ADA_AKUN_PRODUKSI, /the production project/);
    await tolak([orang("satu"), orang("dua")], T, {}, PESAN_BANYAK_AKUN);
    await tolak(satu, T, { POS_NAMA: "x".repeat(61) }, /1 to 60 characters/);
    await tolak(satu, [], {}, /needs --tahap gladi or --tahap asli/);
    await tolak(satu, ["--tahap", "lain"], {}, /needs --tahap gladi or --tahap asli/);
    for (const o of ["--tambah-kasir", "--atur-ulang", "--salinan-satu", "--tanpa-contoh"]) await tolak(satu, [...T, o], {}, new RegExp(`${o} is for the practice copy only, never for production`));
    await tolak(satu, [...T, "--toko", "CV"], {}, /--toko goes with --tambah-anggota only/);
    for (const args of [T, ["--tambah-anggota", "--peran", "kasir", "--toko", "CV", "--nama", "Uji"]]) {
      await tolak(satu, args, { GITHUB_ACTIONS: "" }, /set up only from the manual Siapkan produksi job/);
      await tolak(satu, args, { GITHUB_EVENT_NAME: "push" }, /set up only from the manual Siapkan produksi job/);
      await tolak(satu, args, { GITHUB_RUN_ATTEMPT: "2" }, /refuses a re-run/);
    }
    await tolak(satu, ["--tambah-anggota", "--peran", "kasir", "--toko", "CV", "--nama", "Uji"], {}, /not set up yet/);
  });

  it("a database of the practice kind is refused as production", async () => {
    await k.query("CREATE FUNCTION _jalankan_aksi_pada(timestamptz,text,text,uuid,uuid,jsonb) RETURNS jsonb LANGUAGE sql AS 'SELECT NULL::jsonb'");
    assert.match((await alat(authPalsu([orang("satu")]), ["--tahap", "asli"])).galat, /practice or local database, not production/);
    assert.deepEqual(await potret(), KOSONG);
  });

  it("--tahap with another environment is refused (the real command line)", () => {
    const h = jalankanAlat("tools/pasang-awal.mjs", ["--lingkungan", "lokal", "--url", d.url, "--tahap", "asli"]);
    assert.equal(h.status, 1);
    assert.match(h.galat, /--tahap is for --lingkungan produksi only/);
  });
});

describe("--tambah-anggota", () => {
  let auth;
  beforeEach(async () => {
    await dbSegar();
    auth = authPalsu([orang("satu")]);
    assert.equal((await alat(auth, ["--tahap", "gladi"])).galat, null);
  });
  const tambah = (peran, toko, env = { POS_NAMA: "Orang Uji Baru" }, args = []) => alat(auth, ["--tambah-anggota", "--peran", peran, "--toko", toko, ...args], env);
  const anggota = (uid) => k.query("SELECT t.kode, k.peran, k.aktif FROM keanggotaan_toko k JOIN toko t ON t.id = k.toko_id WHERE k.pengguna_uid = $1 ORDER BY t.kode", [uid]).then((r) => r.rows);

  it("every role and store choice, one person per run: the row, the memberships, the claim; the output has no name, uid or e-mail", async () => {
    let n = 0;
    for (const peran of PERAN_ANGGOTA) {
      for (const [toko, kode] of [["keduanya", ["CV", "TOKO2"]], ["CV", ["CV"]], ["TOKO2", ["TOKO2"]]]) {
        const u = orang(`baru-${++n}`);
        auth.akun.push(u);
        const h = await tambah(peran, toko, { POS_NAMA: `  Orang Uji ${n} ` });
        assert.equal(h.galat, null, `${peran} ${toko}`);
        assert.deepEqual(await anggota(u.uid), kode.map((x) => ({ kode: x, peran, aktif: true })));
        assert.deepEqual((await k.query("SELECT nama, aktif FROM pengguna WHERE uid = $1", [u.uid])).rows, [{ nama: `Orang Uji ${n}`, aktif: true }]);
        assert.deepEqual(u.klaim, { pos_anggota: true });
        assert.equal(h.keluar, `One member was added (produksi): role ${peran}, store ${kode.join(" and ")}. They can sign in to the app now.\nNew sign-in accounts still waiting (disabled in the Firebase console): 0.`);
      }
    }
  });

  it("no new account, or two: refused with nothing written; with one of the two disabled it works and says one still waits", async () => {
    let awal = await potret();
    assert.equal((await tambah("kasir", "keduanya")).galat, PESAN_TIDAK_ADA_AKUN_BARU);
    auth.akun.push(orang("dua"), orang("tiga"), { uid: "uid-uji-tanpa-surel" });
    const h = await tambah("kasir", "keduanya");
    assert.equal(h.galat, pesanBanyakAkunBaru(2));
    assert.match(h.galat, /^More than one new sign-in account exists \(2\)\. Disable all but one .* Nothing was changed\.$/);
    assert.deepEqual(await potret(), awal);
    assert.ok(auth.akun.slice(1).every((u) => u.klaim === undefined));
    auth.akun[2].nonaktif = true;
    const satu = await tambah("kasir", "keduanya");
    assert.equal(satu.galat, null);
    assert.match(satu.keluar, /still waiting \(disabled in the Firebase console\): 1\./);
    assert.deepEqual(await anggota("uid-uji-dua"), [{ kode: "CV", peran: "kasir", aktif: true }, { kode: "TOKO2", peran: "kasir", aktif: true }]);
    assert.equal(auth.akun[2].klaim, undefined);
  });

  it("refused with nothing written: no name, a long name, an unknown role or store, options of the first setup, no owner of the store", async () => {
    auth.akun.push(orang("dua"));
    let awal = await potret();
    const tolak = async (p, pesan) => {
      const h = await p;
      assert.match(String(h.galat), pesan);
      assert.equal(h.keluar, "");
      assert.deepEqual(await potret(), awal);
      assert.equal(auth.akun[1].klaim, undefined);
    };
    await tolak(tambah("kasir", "CV", {}), /1 to 60 characters/);
    await tolak(tambah("kasir", "CV", { POS_NAMA: "   " }), /1 to 60 characters/);
    await tolak(tambah("kasir", "CV", { POS_NAMA: "x".repeat(61) }), /1 to 60 characters/);
    await tolak(tambah("bos", "CV"), /--peran must be one of kasir/);
    await tolak(tambah("kasir", "TOKO3"), /--toko must be one of keduanya/);
    await tolak(alat(auth, ["--tambah-anggota"], { POS_NAMA: "Uji" }), /--peran must be one of/);
    await tolak(tambah("kasir", "CV", { POS_NAMA: "Uji" }, ["--tahap", "asli"]), /does not go with --tahap/);
    await tolak(tambah("kasir", "CV", { POS_NAMA: "Uji" }, ["--tambah-kasir"]), /does not go with --tambah-kasir/);
    // the only owner is no longer one in TOKO2
    await k.query("BEGIN");
    await k.query("SELECT set_config('pos.rutin', 'uji', true)");
    await k.query("UPDATE keanggotaan_toko SET aktif = false WHERE toko_id = (SELECT id FROM toko WHERE kode = 'TOKO2')");
    await k.query("COMMIT");
    awal = await potret();
    await tolak(tambah("kasir", "keduanya"), /No active owner of every chosen store/);
    await tolak(tambah("kasir", "TOKO2"), /No active owner of every chosen store/);
    assert.equal((await tambah("kasir", "CV")).galat, null, "the store that has an owner still works");
  });

  it("a refusal half way leaves nothing: the second membership fails, the user row and the first one are gone too", async () => {
    auth.akun.push(orang("dua"));
    const awal = await potret();
    // the action works for CV and is refused for TOKO2
    await k.query("ALTER FUNCTION _aksi_ubah_keanggotaan(jsonb, jsonb) RENAME TO _uji_asli");
    await k.query(`CREATE FUNCTION _aksi_ubah_keanggotaan(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$ BEGIN
      IF (SELECT kode FROM toko WHERE id = (ctx ->> 'toko_id')::uuid) = 'TOKO2' THEN PERFORM _tolak('SIBUK', '{}'::jsonb); END IF;
      RETURN _uji_asli(ctx, m); END $$`);
    assert.equal((await tambah("kasir", "keduanya")).galat, "ubah_keanggotaan: SIBUK");
    assert.deepEqual(await potret(), awal);
    assert.equal(auth.akun[1].klaim, undefined);
  });

  it("a claim that cannot be set is said plainly, without the uid in the message", async () => {
    auth = authPalsu([...auth.akun, orang("dua")], { gagalKlaim: true });
    const h = await tambah("kasir", "CV");
    assert.match(h.galat, /member was saved, but the right to sign in could not be set/);
    assert.doesNotMatch(h.galat, /uid-uji|@|Orang/);
  });

  it("a member saved without the right to sign in gets it at the next run, and nobody is added twice", async () => {
    // run 1: the member is saved, then setting the claim fails (a lost connection at that moment)
    const rusak = authPalsu([...auth.akun, orang("dua")], { gagalKlaim: true });
    const h1 = await alat(rusak, ["--tambah-anggota", "--peran", "kasir", "--toko", "keduanya"], { POS_NAMA: "Orang Uji Baru" });
    assert.match(h1.galat, /member was saved, but the right to sign in could not be set\. Run this again/);
    assert.equal(rusak.akun[1].klaim, undefined);
    const sesudah1 = await potret();
    // run 2, same choices: only the claim is set
    auth = authPalsu(rusak.akun);
    const h2 = await tambah("kasir", "keduanya");
    assert.equal(h2.galat, null);
    assert.match(h2.keluar, /right to sign in was set for 1 member\(s\)/);
    assert.match(h2.keluar, /nobody was added in this run/);
    assert.doesNotMatch(h2.keluar, /uid-uji|@|Orang/);
    assert.deepEqual(auth.akun[1].klaim, { pos_anggota: true });
    assert.deepEqual(await potret(), sesudah1, "the second run wrote nothing to the database");
    // run 3: nothing left to repair and no new account: the old refusal
    assert.equal((await tambah("kasir", "keduanya")).galat, PESAN_TIDAK_ADA_AKUN_BARU);
  });

  it("the repair leaves alone: a disabled account, a switched-off member, and an account the database does not know", async () => {
    auth.akun.push(orang("dua"));
    assert.equal((await tambah("kasir", "CV")).galat, null);
    auth.akun.push(orang("tiga"));
    assert.equal((await tambah("admin", "CV")).galat, null);
    const idCv = (await q("SELECT id FROM toko WHERE kode = 'CV'"))[0].id;
    // "dua" is switched off in the store, "tiga" has a disabled account; both lose the claim; "empat" is unknown to the database
    await k.query("SELECT jalankan_aksi_pipa('ubah_keanggotaan', $1, $2::uuid, gen_random_uuid(), $3::jsonb)", [auth.akun[0].uid, idCv, JSON.stringify({ versi: 1, pengguna_uid: auth.akun[1].uid, peran: "kasir", aktif: false })]);
    auth.akun[1].klaim = undefined;
    auth.akun[2].klaim = undefined;
    auth.akun[2].nonaktif = true;
    auth.akun.push(orang("empat", { nonaktif: true }));
    const h = await alat(auth, ["--tahap", "gladi"]);
    assert.equal(h.galat, null);
    assert.doesNotMatch(h.keluar, /also set for/);
    assert.deepEqual(auth.akun.map((u) => u.klaim), [{ pos_anggota: true }, undefined, undefined, undefined]);
    // the same member switched on again, account enabled: the setup run repairs both and says how many
    await k.query("SELECT jalankan_aksi_pipa('ubah_keanggotaan', $1, $2::uuid, gen_random_uuid(), $3::jsonb)", [auth.akun[0].uid, idCv, JSON.stringify({ versi: 1, pengguna_uid: auth.akun[1].uid, peran: "kasir", aktif: true })]);
    auth.akun[2].nonaktif = false;
    const h2 = await alat(auth, ["--tahap", "gladi"]);
    assert.equal(h2.galat, null);
    assert.match(h2.keluar, /also set for 2 member\(s\)/);
    assert.deepEqual(auth.akun.map((u) => u.klaim), [{ pos_anggota: true }, { pos_anggota: true }, { pos_anggota: true }, undefined]);
  });

  // ---- [rev 3.56] the re-check of the repair above (kA-1 .. kA-8)
  it("the retry after a member was saved without the right adds NOBODY, even when the next person's account is already there", async () => {
    const rusak = authPalsu([...auth.akun, orang("dua")], { gagalKlaim: true });
    const h1 = await alat(rusak, ["--tambah-anggota", "--peran", "pemilik", "--toko", "keduanya"], { POS_NAMA: "Orang Uji Dua" });
    assert.match(h1.galat, /member was saved, but the right to sign in could not be set\. Run this again/);
    const sesudah1 = await potret();
    // before the retry the next person's account was added in the console
    auth = authPalsu([...rusak.akun, orang("tiga")]);
    const h2 = await tambah("pemilik", "keduanya", { POS_NAMA: "Orang Uji Dua" });
    assert.equal(h2.galat, null);
    assert.match(h2.keluar, /right to sign in was set for 1 member\(s\)/);
    assert.match(h2.keluar, /nobody was added in this run/i);
    assert.match(h2.keluar, /not members yet: 1\./);
    assert.deepEqual(await potret(), sesudah1, "the retry wrote nothing: the other account did not become an owner under this name");
    assert.equal(auth.akun[2].klaim, undefined);
    assert.deepEqual(await anggota("uid-uji-tiga"), []);
    assert.doesNotMatch(h2.keluar, /uid-uji|@|Orang/);
    // the next run, with that person's own choices, adds them
    const h3 = await tambah("kasir", "CV", { POS_NAMA: "Orang Uji Tiga" });
    assert.equal(h3.galat, null);
    assert.deepEqual(await anggota("uid-uji-tiga"), [{ kode: "CV", peran: "kasir", aktif: true }]);
  });

  it("a right taken away on purpose (klaim --cabut) is not given back by a later run; setting it again by hand works", async () => {
    auth.akun.push(orang("dua"));
    assert.equal((await tambah("kasir", "CV")).galat, null);
    await aturKlaim(auth, "uid-uji-dua", false);
    assert.deepEqual(auth.akun[1].klaim, { pos_anggota: false }, "a removal leaves a mark");
    assert.deepEqual((await daftarPengguna(auth)).map((u) => [u.pos_anggota, u.dicabut]), [[true, false], [false, true]]);
    // the setup run and an add of somebody else both leave it alone
    const h = await alat(auth, ["--tahap", "gladi"]);
    assert.equal(h.galat, null);
    assert.doesNotMatch(h.keluar, /also set for/);
    auth.akun.push(orang("tiga"));
    const h2 = await tambah("admin", "CV");
    assert.equal(h2.galat, null);
    assert.match(h2.keluar, /One member was added/);
    assert.deepEqual(auth.akun[1].klaim, { pos_anggota: false });
    await aturKlaim(auth, "uid-uji-dua", true);
    assert.deepEqual(auth.akun[1].klaim, { pos_anggota: true });
  });

  it("one member whose right cannot be set does not stop the others' repair; nobody is added, and the counts are told without a uid", async () => {
    auth.akun.push(orang("dua"));
    assert.equal((await tambah("kasir", "CV")).galat, null);
    auth.akun.push(orang("tiga"));
    assert.equal((await tambah("kasir", "CV")).galat, null);
    auth.akun[1].klaim = undefined;
    auth.akun[2].klaim = undefined;
    const sebagian = authPalsu([...auth.akun, orang("empat")], { gagalKlaim: (uid) => uid === "uid-uji-dua" });
    const sebelum = await potret();
    const h = await alat(sebagian, ["--tambah-anggota", "--peran", "kasir", "--toko", "CV"], { POS_NAMA: "Orang Uji Empat" });
    assert.match(h.galat, /set for 1 member\(s\) but could not be set for 1\b.*Nobody was added/s);
    assert.doesNotMatch(h.galat, /uid-uji|@|Orang|refused for/);
    assert.deepEqual(sebagian.akun.map((u) => u.klaim), [{ pos_anggota: true }, undefined, { pos_anggota: true }, undefined]);
    assert.deepEqual(await potret(), sebelum);
    // the setup run tells the same and still repairs the rest
    sebagian.akun[2].klaim = undefined;
    const h2 = await alat(sebagian, ["--tahap", "gladi"]);
    assert.match(h2.galat, /set for 1 member\(s\) but could not be set for 1\b/);
    assert.doesNotMatch(h2.galat, /uid-uji|@|refused for/);
    assert.deepEqual(sebagian.akun[2].klaim, { pos_anggota: true });
  });

  it("the setup run works through another full owner when the first owner's sign-in account is disabled", async () => {
    auth.akun.push(orang("dua"));
    assert.equal((await tambah("pemilik", "keduanya")).galat, null);
    auth.akun[0].nonaktif = true;
    auth.akun[1].klaim = undefined;
    const h = await alat(auth, ["--tahap", "gladi"]);
    assert.equal(h.galat, null);
    assert.deepEqual(auth.akun[1].klaim, { pos_anggota: true });
    // no owner account left at all: refused, nothing changed
    auth.akun[1].nonaktif = true;
    assert.match((await alat(auth, ["--tahap", "gladi"])).galat, /no owner's sign-in account exists and is enabled\. Nothing was changed/);
  });

  it("when the OWNER's right cannot be set, the message says what was saved and never repeats the cause", async () => {
    // an already set-up database
    const h = await alat(authPalsu(auth.akun, { gagalKlaim: true }), ["--tahap", "gladi"]);
    assert.match(h.galat, /already set up.*owner's right to sign in could not be set/s);
    assert.doesNotMatch(h.galat, /uid-uji|@|refused for/);
    // the first setup: the owner and the stores are saved before the right is set
    await dbSegar();
    const baru = authPalsu([orang("satu")], { gagalKlaim: true });
    const h2 = await alat(baru, ["--tahap", "asli"]);
    assert.match(h2.galat, /owner and the stores were saved, but the right to sign in could not be set\. Run this again/);
    assert.doesNotMatch(h2.galat, /uid-uji|@|refused for/);
    assert.equal((await q("SELECT count(*)::int AS n FROM pengguna"))[0].n, 1);
    // the retry sets it
    const h3 = await alat(authPalsu(baru.akun), ["--tahap", "asli"]);
    assert.equal(h3.galat, null);
    assert.deepEqual(baru.akun[0].klaim, { pos_anggota: true });
  });

  it("works on a local (practice-kind) database too, outside GitHub, through --url", async () => {
    const l = await dbBaru("siap_lokal");
    const kl = await bukaKlien(l.url);
    try {
      await kl.query(`SET ROLE ${PEMILIK_UJI}`);
      await terapkanSql(kl, { lingkungan: "lokal", cetak: () => {} });
      const a = authPalsu([orang("satu")]);
      await pasang({ auth: a, klien: kl, nama: "Pemilik Uji" });
      a.akun.push(orang("dua"));
      const baris = [];
      await utama(["--lingkungan", "lokal", "--url", l.url, "--peran-db", PEMILIK_UJI, "--tambah-anggota", "--peran", "admin", "--toko", "CV", "--nama", "Orang Uji"], { env: {}, auth: a, cetak: (b) => baris.push(b) });
      assert.match(baris[0], /One member was added \(lokal\): role admin, store CV\./);
      assert.deepEqual((await kl.query("SELECT peran FROM keanggotaan_toko WHERE pengguna_uid = 'uid-uji-dua'")).rows, [{ peran: "admin" }]);
    } finally {
      await kl.end();
      await l.hapus();
    }
  });
});

describe("the workflows", () => {
  const teks = (n) => fs.readFileSync(path.join(AKAR, ".github", "workflows", n), "utf8");
  const baca = (n) => YAML.parse(teks(n));
  const siap = baca("siapkan-produksi.yml");
  const kosong = baca("kosongkan.yml");

  it("siapkan-produksi.yml: only by hand, no default rights, the release's concurrency group, and the same actions and sign-in as kosongkan.yml", () => {
    assert.equal(siap.name, "Siapkan produksi");
    assert.deepEqual(Object.keys(siap.on), ["workflow_dispatch"]);
    assert.deepEqual(siap.permissions, {});
    assert.deepEqual(siap.concurrency, kosong.concurrency);
    const i = siap.on.workflow_dispatch.inputs;
    assert.deepEqual(Object.keys(i), ["langkah", "nama", "peran", "toko", "konfirmasi_proyek"]);
    assert.deepEqual(i.langkah.options, ["pasang-gladi", "pasang-asli", "tambah-anggota"]);
    assert.deepEqual(i.peran.options, PERAN_ANGGOTA);
    assert.deepEqual(i.toko.options, ["keduanya", "CV", "TOKO2"]);
    const luar = (alur, job) => alur.jobs[job].steps.filter((s) => s.uses).map((s) => [s.uses, s.with]);
    assert.deepEqual(luar(siap, "siapkan"), luar(kosong, "kosongkan"));
    assert.deepEqual(siap.jobs.siapkan.permissions, kosong.jobs.kosongkan.permissions);
    assert.deepEqual(siap.jobs["periksa-awal"].permissions, {});
    assert.equal(siap.jobs.siapkan.needs, "periksa-awal");
  });

  it("the production gate, checked twice, before the sign-in", () => {
    const s = siap.jobs.siapkan.steps;
    const pre = s.findIndex((x) => x.id === "precheck");
    assert.ok(pre >= 0 && pre < s.findIndex((x) => x.id === "auth"));
    const boleh = { PATH: process.env.PATH, KONFIRMASI: "kasir-toko-ih", RUN_ATTEMPT: "1", ACTOR_ID: "6465917", EVENT_NAME: "workflow_dispatch", REF: "refs/heads/main", DEFAULT_BRANCH: "main" };
    for (const langkah of [siap.jobs["periksa-awal"].steps[0], s[pre]]) {
      const jalan = (env) => spawnSync("bash", ["-eo", "pipefail", "-c", langkah.run], { encoding: "utf8", env: { ...boleh, ...env } }).status;
      assert.equal(jalan({}), 0);
      for (const env of [{ KONFIRMASI: "indo-hpl-pos-latihan" }, { KONFIRMASI: "" }, { RUN_ATTEMPT: "2" }, { ACTOR_ID: "1" }, { EVENT_NAME: "push" }, { REF: "refs/heads/lain" }, { DEFAULT_BRANCH: "" }]) assert.equal(jalan(env), 1, JSON.stringify(env));
    }
  });

  it("a typed name is never written with the expression syntax, and no input is pasted into a script", () => {
    assert.doesNotMatch(teks("siapkan-produksi.yml"), /\$\{\{[^}]*(nama|toJSON|inputs\s*\}|inputs\[)/i);
    assert.doesNotMatch(teks("akun-pertama.yml"), /\$\{\{[^}]*(anggota_nama|toJSON|inputs\s*\}|inputs\[)/i);
    for (const alur of [siap, kosong, baca("akun-pertama.yml")]) {
      for (const job of Object.values(alur.jobs)) for (const s of job.steps) if (s.run) assert.doesNotMatch(s.run, /\$\{\{/);
    }
  });

  /** Runs a step's script as GitHub would, with a fake `node` that records its arguments and POS_NAMA. */
  function jalankan(langkah, env, inputs, kode = "0") {
    const f = folderSementara("alur-siap");
    try {
      fs.writeFileSync(path.join(f, "node"), '#!/bin/bash\nprintf "[%s]" "$@" >> "$RUNNER_TEMP/arg"\nprintf "%s" "${POS_NAMA-}" > "$RUNNER_TEMP/nama"\necho "fixed sentence"\nexit "$KODE_PALSU"\n', { mode: 0o755 });
      fs.writeFileSync(path.join(f, "acara.json"), JSON.stringify({ inputs }));
      const h = spawnSync("bash", ["-eo", "pipefail", "-c", langkah.run], { encoding: "utf8", env: { PATH: `${f}:${process.env.PATH}`, KODE_PALSU: kode, RUNNER_TEMP: f, GITHUB_STEP_SUMMARY: path.join(f, "s.md"), GITHUB_EVENT_PATH: path.join(f, "acara.json"), ...env } });
      const isi = (n) => (fs.existsSync(path.join(f, n)) ? fs.readFileSync(path.join(f, n), "utf8") : null);
      return { status: h.status, keluar: h.stdout, galat: h.stderr, arg: isi("arg"), nama: isi("nama"), ringkasan: isi("s.md") };
    } finally {
      fs.rmSync(f, { recursive: true, force: true });
    }
  }

  it("siapkan-produksi.yml: each choice gives the tool its own arguments; the name goes masked through POS_NAMA; a failure fails the run", () => {
    const langkah = siap.jobs.siapkan.steps.find((s) => /pasang-awal\.mjs/.test(s.run ?? ""));
    const P = "[tools/pasang-awal.mjs][--cloud][--lingkungan][produksi]";
    const env = (LANGKAH) => ({ LANGKAH, PERAN: "admin", TOKO: "CV" });
    const g = jalankan(langkah, env("pasang-gladi"), { nama: "" });
    assert.deepEqual([g.status, g.arg, g.nama, g.keluar], [0, `${P}[--tahap][gladi]`, "", "fixed sentence\n"]);
    assert.equal(jalankan(langkah, env("pasang-asli"), {}).arg, `${P}[--tahap][asli]`);
    const nama = 'Uji "A" $(id); x';
    const t = jalankan(langkah, env("tambah-anggota"), { nama });
    assert.deepEqual([t.status, t.arg, t.nama], [0, `${P}[--tambah-anggota][--peran][admin][--toko][CV]`, nama]);
    assert.equal(t.keluar, `::add-mask::${nama}\nfixed sentence\n`);
    assert.match(t.ringkasan, /fixed sentence/);
    assert.ok(!t.ringkasan.includes(nama));
    assert.equal(jalankan(langkah, env("tambah-anggota"), { nama }, "1").status, 1);
    const lain = jalankan(langkah, env("lain"), { nama: "" });
    assert.deepEqual([lain.status, lain.arg], [1, null]);
  });

  it("akun-pertama.yml: the member step does nothing without a name, else adds one member on the practice copy", () => {
    const s = baca("akun-pertama.yml").jobs["akun-pertama"].steps;
    const i = s.findIndex((x) => /--tambah-anggota/.test(x.run ?? ""));
    assert.ok(i > s.findIndex((x) => /--tambah-kasir/.test(x.run ?? "")), "after the normal step");
    const env = { ANGGOTA_PERAN: "kasir", ANGGOTA_TOKO: "keduanya" };
    for (const inputs of [{}, { anggota_nama: "" }]) {
      const n = jalankan(s[i], env, inputs);
      assert.deepEqual([n.status, n.arg], [0, null]);
    }
    const a = jalankan(s[i], env, { anggota_nama: "Orang Uji" });
    assert.deepEqual([a.status, a.arg, a.nama], [0, "[tools/pasang-awal.mjs][--cloud][--lingkungan][latihan][--tambah-anggota][--peran][kasir][--toko][keduanya]", "Orang Uji"]);
    assert.equal(a.keluar, "::add-mask::Orang Uji\nfixed sentence\n");
    assert.equal(jalankan(s[i], env, { anggota_nama: "Orang Uji" }, "1").status, 1);
  });

  it("kosongkan.yml: tanpa_pulih is off by default and reaches both runs of the tool only when ticked", () => {
    assert.equal(kosong.on.workflow_dispatch.inputs.tanpa_pulih.default, false);
    const run = kosong.jobs.kosongkan.steps.filter((s) => /kosongkan-produksi\.mjs/.test(s.run ?? ""));
    assert.equal(run.length, 2);
    for (const r of run) {
      const env = { KONFIRMASI: "kasir-toko-ih", KATA: "KOSONGKAN" };
      assert.match(jalankan(r, { ...env, TANPA_PULIH: "true" }, {}).arg, /\[--tanpa-pulih\]$/);
      const biasa = jalankan(r, { ...env, TANPA_PULIH: "false" }, {});
      assert.equal(biasa.status, 0);
      assert.doesNotMatch(biasa.arg, /tanpa-pulih|\[\]/);
    }
  });
});
