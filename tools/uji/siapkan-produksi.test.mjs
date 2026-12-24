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
import { PERAN_ANGGOTA, PESAN_BANYAK_AKUN, PESAN_TIDAK_ADA_AKUN_BARU, PESAN_TIDAK_ADA_AKUN_PRODUKSI, aturanTahap, pasang, perbaikiKlaim, pesanBanyakAkunBaru, utama } from "../pasang-awal.mjs";
import * as alatPasang from "../pasang-awal.mjs";
import { aturKlaim, daftarPengguna } from "../pengguna.mjs";
import http from "node:http";
import { AKAR, PEMILIK_UJI, bukaKlien, dbBaru, folderSementara, jalankanAlat, jalankanAlatAsync, siapkanServer } from "./bantu.mjs";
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
      assert.match(h2.keluar, /already set up\. Nothing in the database was changed\./);
      assert.match(h2.keluar, /right to sign in was set for 1 member\(s\) who lacked it/);
      assert.deepEqual(await potret(), awal);
      assert.deepEqual(auth.akun[0].klaim, { pos_anggota: true });
      assert.doesNotMatch(h2.keluar, /Nama|uid-uji|@/);
      // a third run finds nothing to do and writes nothing, not even to the sign-in accounts
      const tulis = authPalsu(auth.akun, { gagalKlaim: true });
      const h3 = await alat(tulis, ["--tahap", tahap]);
      assert.equal(h3.galat, null, "no account is written when every right is in place");
      assert.doesNotMatch(h3.keluar, /who lacked it|given back/);
      assert.deepEqual(await potret(), awal);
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

  it("[k7A-2] the first setup never makes an account whose right to sign in was taken away the owner: refused, nothing written", async () => {
    // the picture after an emptying without the staff put back, and a wrong choice in the Firebase console: the owner's own
    // account is the disabled one, a former cashier's (right taken away) the enabled one
    const auth = authPalsu([orang("satu", { nonaktif: true, klaim: { pos_anggota: true } }), orang("dua", { klaim: { pos_anggota: false } })]);
    const h = await alat(auth, ["--tahap", "asli"], { POS_NAMA: "Nama Uji Pemilik" });
    assert.equal(h.galat, alatPasang.PESAN_AKUN_DICABUT);
    assert.match(h.galat, /^The one enabled sign-in account had its right to sign in taken away.*Nothing was changed\./);
    assert.doesNotMatch(h.galat, /uid-uji|@|Nama Uji/);
    assert.equal(h.keluar, "");
    assert.deepEqual(await potret(), KOSONG);
    assert.deepEqual(auth.akun.map((u) => u.klaim), [{ pos_anggota: true }, { pos_anggota: false }]);
    // a value that no tool here writes lets nobody in either, and is not turned into the owner's right
    for (const klaim of [{ pos_anggota: "ya" }, { pos_anggota: null }]) {
      const lain = authPalsu([orang("dua", { klaim })]);
      assert.equal((await alat(lain, ["--tahap", "gladi"])).galat, alatPasang.PESAN_AKUN_DICABUT);
      assert.deepEqual(lain.akun[0].klaim, klaim);
      assert.deepEqual(await potret(), KOSONG);
    }
  });

  for (const [apa, klaim] of [["still carries the right (after an emptying)", { pos_anggota: true }], ["is new and carries another custom claim", { lain: 1 }]]) {
    it(`[k7A-2] control: an account that ${apa} is set up as the owner`, async () => {
      const auth = authPalsu([orang("satu", { klaim })]);
      assert.equal((await alat(auth, ["--tahap", "asli"])).galat, null);
      assert.deepEqual(auth.akun[0].klaim, { ...klaim, pos_anggota: true });
      assert.equal((await q("SELECT count(*)::int AS n FROM keanggotaan_toko WHERE pengguna_uid = 'uid-uji-satu' AND peran = 'pemilik'"))[0].n, 2);
    });
  }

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
  // [rev 3.56] each call names a new person unless the test gives the name: a name that a member already has adds nobody
  let urutNama = 0;
  const tambah = (peran, toko, env = { POS_NAMA: `Orang Uji Baru ${(urutNama += 1)}` }, args = []) => alat(auth, ["--tambah-anggota", "--peran", peran, "--toko", toko, ...args], env);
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
    assert.match(h.galat, /member was saved, but the right to sign in could not be set\. Run this again with the same choices \(the same name\)/);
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
    // run 3, the same choices once more: nothing left to repair, and the name is that member's: it ends well and adds nobody
    const h3 = await tambah("kasir", "keduanya", { POS_NAMA: "Orang Uji Baru" });
    assert.equal(h3.galat, null);
    assert.match(h3.keluar, /A member with this name already exists and can sign in/);
    assert.deepEqual(await potret(), sesudah1);
    // another name and no new account: the old refusal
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
    assert.doesNotMatch(h.keluar, /who lacked it/);
    assert.deepEqual(auth.akun.map((u) => u.klaim), [{ pos_anggota: true }, undefined, undefined, undefined]);
    // the same member switched on again, account enabled: the setup run repairs both and says how many
    await k.query("SELECT jalankan_aksi_pipa('ubah_keanggotaan', $1, $2::uuid, gen_random_uuid(), $3::jsonb)", [auth.akun[0].uid, idCv, JSON.stringify({ versi: 1, pengguna_uid: auth.akun[1].uid, peran: "kasir", aktif: true })]);
    auth.akun[2].nonaktif = false;
    const h2 = await alat(auth, ["--tahap", "gladi"]);
    assert.equal(h2.galat, null);
    assert.match(h2.keluar, /was set for 2 member\(s\) who lacked it/);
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
    assert.doesNotMatch(h.keluar, /who lacked it|given back/);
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
    // an already set-up database whose only owner lost the right
    auth.akun[0].klaim = undefined;
    const h = await alat(authPalsu(auth.akun, { gagalKlaim: true }), ["--tahap", "gladi"]);
    assert.match(h.galat, /already set up.*owner's right to sign in could not be set/s);
    assert.match(h.galat, /do NOT disable any sign-in account/);
    assert.doesNotMatch(h.galat, /uid-uji|@|refused for|Disable account/);
    auth.akun[0].klaim = { pos_anggota: true };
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

  // ---- [rev 3.56] the second re-check of the setup tools (kA2-1 .. kA2-9)
  /** Run 1 of an add that saves the member and then cannot set the right: the accounts afterwards. */
  const tersimpanTanpaHak = async (peran, nama) => {
    const rusak = authPalsu([...auth.akun, orang("dua")], { gagalKlaim: (uid) => uid === "uid-uji-dua" });
    const h1 = await alat(rusak, ["--tambah-anggota", "--peran", peran, "--toko", "keduanya"], { POS_NAMA: nama });
    assert.match(h1.galat, /member was saved, but the right to sign in could not be set/);
    return rusak.akun;
  };
  const semuaAnggota = () => q("SELECT p.uid, p.nama, t.kode, k.peran FROM keanggotaan_toko k JOIN pengguna p ON p.uid = k.pengguna_uid JOIN toko t ON t.id = k.toko_id WHERE k.aktif ORDER BY 1, 3");

  it("[kA2-1] the right WAS set but its answer was lost: the retry with the same name adds nobody, though the next person's account is there", async () => {
    auth.akun.push(orang("dua"));
    const asli = auth.setCustomUserClaims;
    auth.setCustomUserClaims = async (uid, c) => { await asli(uid, c); throw new Error("socket hang up"); };
    const h1 = await tambah("pemilik", "keduanya", { POS_NAMA: "Orang Uji Dua" });
    auth.setCustomUserClaims = asli;
    assert.match(h1.galat, /member was saved, but the right to sign in could not be set\. Run this again with the same choices \(the same name\)/);
    const sesudah1 = await potret();
    auth.akun.push(orang("tiga"));
    // the same name, typed a little differently. [k4A-5] With the next person's account waiting the run does not end well:
    // a green run would read as "that account was added"
    const h2 = await tambah("pemilik", "keduanya", { POS_NAMA: "  orang  uji DUA " });
    assert.match(h2.galat, /already exists and can sign in, with the chosen role and store: for that person nothing more is needed\. But a new sign-in account is waiting, and nobody was added to it in this run/);
    assert.equal(h2.keluar, "");
    assert.doesNotMatch(h2.galat, /uid-uji|@|Orang|orang/);
    assert.deepEqual(await potret(), sesudah1, "the retry wrote nothing");
    assert.equal(auth.akun[2].klaim, undefined);
    // with that account disabled for the moment (kept for the next run) the true retry ends well and says how many wait
    auth.akun[2].nonaktif = true;
    const h2b = await tambah("pemilik", "keduanya", { POS_NAMA: "Orang Uji Dua" });
    assert.equal(h2b.galat, null);
    assert.match(h2b.keluar, /A member with this name already exists and can sign in/);
    assert.match(h2b.keluar, /nobody was added in this run/i);
    assert.match(h2b.keluar, /not members yet: 1\./);
    assert.doesNotMatch(h2b.keluar, /uid-uji|@|Orang|orang/);
    assert.deepEqual(await potret(), sesudah1);
    auth.akun[2].nonaktif = false;
    // another name is another person: that account is added
    const h3 = await tambah("kasir", "CV", { POS_NAMA: "Orang Uji Tiga" });
    assert.equal(h3.galat, null);
    assert.deepEqual(await anggota("uid-uji-tiga"), [{ kode: "CV", peran: "kasir", aktif: true }]);
  });

  it("[kA2-1] run 1 cut off, the setup run sets the right, then the retry with the same choices: nobody is added", async () => {
    auth = authPalsu(await tersimpanTanpaHak("pemilik", "Orang Uji Dua"));
    const s = await alat(auth, ["--tahap", "asli"]);
    assert.equal(s.galat, null);
    assert.match(s.keluar, /was set for 1 member\(s\) who lacked it/);
    const sebelum = await potret();
    auth.akun.push(orang("tiga"));
    const h2 = await tambah("pemilik", "keduanya", { POS_NAMA: "Orang Uji Dua" });
    assert.match(h2.galat, /already exists and can sign in, with the chosen role and store.*a new sign-in account is waiting, and nobody was added to it/s); // [k4A-5]
    assert.deepEqual(await potret(), sebelum);
    assert.deepEqual(await anggota("uid-uji-tiga"), []);
    assert.equal(auth.akun[2].klaim, undefined);
  });

  it("[kA2-1, kA2-6] the retry fails too and the account is disabled: the same name again is refused, nobody is added; an owner's account is never to be disabled", async () => {
    // an owner being added: the advice does not say to disable anything
    const akun = await tersimpanTanpaHak("pemilik", "Orang Uji Dua");
    const r = await alat(authPalsu(akun, { gagalKlaim: (uid) => uid === "uid-uji-dua" }), ["--tambah-anggota", "--peran", "pemilik", "--toko", "keduanya"], { POS_NAMA: "Orang Uji Dua" });
    assert.match(r.galat, /could not be set for 1\b.*Nobody was added.*do NOT disable any sign-in account/s);
    assert.doesNotMatch(r.galat, /uid-uji|@|Orang|refused for|Disable account/);
    // it is disabled all the same, and the next person's account is added in the console
    akun.find((u) => u.uid === "uid-uji-dua").nonaktif = true;
    akun.push(orang("tiga"));
    const sebelum = await potret();
    auth = authPalsu(akun);
    const h2 = await tambah("pemilik", "keduanya", { POS_NAMA: "Orang Uji Dua" });
    assert.match(h2.galat, /A member with this name already exists, but cannot sign in.*Nobody was added/s);
    assert.doesNotMatch(h2.galat, /uid-uji|@|Orang/);
    assert.deepEqual(await potret(), sebelum);
    assert.deepEqual(await anggota("uid-uji-tiga"), []);
    assert.equal(akun[2].klaim, undefined);
  });

  it("[kA2-6] a cashier's right that cannot be set: the advice may say to disable that account; the same name is then refused", async () => {
    const akun = await tersimpanTanpaHak("kasir", "Orang Uji Dua");
    const r = await alat(authPalsu(akun, { gagalKlaim: (uid) => uid === "uid-uji-dua" }), ["--tambah-anggota", "--peran", "kasir", "--toko", "keduanya"], { POS_NAMA: "Orang Uji Dua" });
    assert.match(r.galat, /could not be set for 1\b.*Nobody was added.*Disable account/s);
    assert.doesNotMatch(r.galat, /do NOT disable/);
    akun.find((u) => u.uid === "uid-uji-dua").nonaktif = true;
    akun.push(orang("tiga"));
    auth = authPalsu(akun);
    assert.match((await tambah("kasir", "keduanya", { POS_NAMA: "Orang Uji Dua" })).galat, /already exists, but cannot sign in/);
    assert.deepEqual(await anggota("uid-uji-tiga"), []);
    // a member who was switched off keeps the name too
    akun.find((u) => u.uid === "uid-uji-dua").nonaktif = false;
    akun.find((u) => u.uid === "uid-uji-dua").klaim = { pos_anggota: true };
    const idCv = (await q("SELECT id FROM toko WHERE kode = 'CV'"))[0].id;
    await k.query("SELECT jalankan_aksi_pipa('simpan_pengguna', $1, $2::uuid, gen_random_uuid(), $3::jsonb)", ["uid-uji-satu", idCv, JSON.stringify({ versi: 1, uid: "uid-uji-dua", aktif: false })]);
    assert.match((await tambah("kasir", "keduanya", { POS_NAMA: "Orang Uji Dua" })).galat, /already exists, but cannot sign in/);
    assert.deepEqual(await anggota("uid-uji-tiga"), []);
  });

  it("[kA2-2] a right taken away on purpose stays away at the setup run while another owner of the store can sign in", async () => {
    // two owners of both stores; the first one's right is taken away
    auth.akun.push(orang("dua"));
    assert.equal((await tambah("pemilik", "keduanya", { POS_NAMA: "Orang Uji Dua" })).galat, null);
    await aturKlaim(auth, "uid-uji-satu", false);
    const h = await alat(auth, ["--tahap", "asli"]);
    assert.equal(h.galat, null);
    assert.deepEqual(auth.akun[0].klaim, { pos_anggota: false });
    assert.doesNotMatch(h.keluar, /given back|who lacked it/);
    // the first owner's account disabled instead; of two TOKO2 owners one had the right taken away, the other signs in
    await aturKlaim(auth, "uid-uji-satu", true);
    await dbSegar();
    auth = authPalsu([orang("satu")]);
    assert.equal((await alat(auth, ["--tahap", "gladi"])).galat, null);
    for (const n of ["dua", "tiga"]) {
      auth.akun.push(orang(n));
      assert.equal((await tambah("pemilik", "TOKO2", { POS_NAMA: `Orang Uji ${n}` })).galat, null);
    }
    auth.akun[0].nonaktif = true;
    await aturKlaim(auth, "uid-uji-dua", false);
    const h2 = await alat(auth, ["--tahap", "asli"]);
    assert.deepEqual(auth.akun.map((u) => u.klaim), [{ pos_anggota: true }, { pos_anggota: false }, { pos_anggota: true }]);
    // [k4A-8] TOKO2 is fine, but the CV's only owner is the disabled account: the run says so and does not end well
    assert.match(h2.galat, /^Production is already set up\. 1 store\(s\) have no owner who can sign in, and no right was given back for them/);
    assert.doesNotMatch(`${h2.galat} ${h2.keluar}`, /given back, because/);
    // with a second owner of the CV who signs in, every store has somebody: it ends well, and the right stays away
    auth.akun.push(orang("empat"));
    assert.equal((await tambah("pemilik", "CV", { POS_NAMA: "Orang Uji empat" })).galat, null);
    const h3 = await alat(auth, ["--tahap", "asli"]);
    assert.equal(h3.galat, null);
    assert.deepEqual(auth.akun.map((u) => u.klaim), [{ pos_anggota: true }, { pos_anggota: false }, { pos_anggota: true }, { pos_anggota: true }]);
    assert.doesNotMatch(h3.keluar, /given back/);
  });

  it("[kA2-2] the way back in: when NO owner of a store can sign in, the setup run gives one owner the right back and says so", async () => {
    // the only owner's right was taken away
    await aturKlaim(auth, "uid-uji-satu", false);
    const h = await alat(auth, ["--tahap", "gladi"]);
    assert.equal(h.galat, null);
    assert.deepEqual(auth.akun[0].klaim, { pos_anggota: true });
    assert.match(h.keluar, /right to sign in of 1 owner\(s\) had been taken away and was given back, because otherwise no owner of a store could sign in/);
    assert.doesNotMatch(h.keluar, /uid-uji|@/);
    // per store: the CV has an owner of its own whose right was taken away; the full owner's account is disabled AND their
    // right was taken away too (were it only disabled, enabling it would be the way in: [k4A-4]); TOKO2 has an owner who
    // signs in. Only the CV's owner gets the right back.
    auth.akun.push(orang("dua"));
    assert.equal((await tambah("pemilik", "CV", { POS_NAMA: "Orang Uji Dua" })).galat, null);
    auth.akun.push(orang("tiga"));
    assert.equal((await tambah("pemilik", "TOKO2", { POS_NAMA: "Orang Uji Tiga" })).galat, null);
    auth.akun.push(orang("empat"));
    assert.equal((await tambah("pemilik", "TOKO2", { POS_NAMA: "Orang Uji Empat" })).galat, null);
    auth.akun[0].nonaktif = true;
    await aturKlaim(auth, "uid-uji-satu", false);
    await aturKlaim(auth, "uid-uji-dua", false);
    await aturKlaim(auth, "uid-uji-empat", false);
    const h2 = await alat(auth, ["--tahap", "gladi"]);
    assert.equal(h2.galat, null);
    assert.match(h2.keluar, /right to sign in of 1 owner\(s\) had been taken away and was given back/);
    assert.deepEqual(auth.akun.map((u) => u.klaim), [{ pos_anggota: false }, { pos_anggota: true }, { pos_anggota: true }, { pos_anggota: false }]);
    // and when that cannot be set, the message says so without the cause
    await aturKlaim(auth, "uid-uji-dua", false);
    const h3 = await alat(authPalsu(auth.akun, { gagalKlaim: true }), ["--tahap", "gladi"]);
    assert.match(h3.galat, /already set up.*owner's right to sign in could not be set/s);
    assert.doesNotMatch(h3.galat, /uid-uji|@|refused for/);
    // a right given back is told also when the run ends with an error: here a cashier's right cannot be set
    auth.akun.push(orang("lima"));
    assert.equal((await tambah("kasir", "TOKO2", { POS_NAMA: "Orang Uji Lima" })).galat, null);
    auth.akun[4].klaim = undefined;
    const h4 = await alat(authPalsu(auth.akun, { gagalKlaim: (uid) => uid === "uid-uji-lima" }), ["--tahap", "gladi"]);
    assert.match(h4.galat, /could not be set for 1\..*right to sign in of 1 owner\(s\) had been taken away and was given back.*Disable account/s);
    assert.deepEqual(auth.akun[1].klaim, { pos_anggota: true });
    // while the store has an owner whose right was NEVER set and cannot be set now, nobody else's is given back for it
    await aturKlaim(auth, "uid-uji-dua", false);
    auth.akun[4].klaim = { pos_anggota: true };
    auth.akun.push(orang("enam"));
    const h4b = await tambah("pemilik", "CV", { POS_NAMA: "Orang Uji Enam" });
    assert.match(h4b.keluar, /One member was added/);
    auth.akun[5].klaim = undefined;
    const h5 = await alat(authPalsu(auth.akun, { gagalKlaim: (uid) => uid === "uid-uji-enam" }), ["--tahap", "gladi"]);
    assert.match(h5.galat, /owner's right to sign in could not be set.*could not be set for 1\..*do NOT disable any sign-in account/s);
    assert.doesNotMatch(h5.galat, /given back/);
    assert.deepEqual(auth.akun[1].klaim, { pos_anggota: false });
    // the next run, with Firebase answering, sets that owner's right; the one taken away stays away
    const h6 = await alat(auth, ["--tahap", "gladi"]);
    assert.equal(h6.galat, null);
    assert.deepEqual([auth.akun[1].klaim, auth.akun[5].klaim], [{ pos_anggota: false }, { pos_anggota: true }]);
    assert.doesNotMatch(h6.keluar, /given back/);
  });

  it("[kA2-8] the repair sets the right only where it was never set: any other value is left alone, and a removal made meanwhile is not undone", async () => {
    auth.akun.push(orang("dua"));
    assert.equal((await tambah("kasir", "CV", { POS_NAMA: "Orang Uji Dua" })).galat, null);
    for (const v of [null, 0, 1, "false", "true", "", false]) {
      auth.akun[1].klaim = { pos_anggota: v, lain: 7 };
      const h = await alat(auth, ["--tahap", "asli"]);
      assert.equal(h.galat, null);
      assert.deepEqual(auth.akun[1].klaim, { pos_anggota: v, lain: 7 }, `the value ${JSON.stringify(v)} was there: not for the repair`);
      assert.doesNotMatch(h.keluar, /who lacked it/);
    }
    assert.deepEqual((await daftarPengguna(auth)).map((u) => [u.pos_anggota, u.dicabut, u.belum]), [[true, false, false], [false, true, false]]);
    // never set: repaired, other claims kept
    auth.akun[1].klaim = { lain: 7 };
    assert.deepEqual((await daftarPengguna(auth)).map((u) => u.belum), [false, true]);
    assert.match((await alat(auth, ["--tahap", "asli"])).keluar, /was set for 1 member\(s\) who lacked it/);
    assert.deepEqual(auth.akun[1].klaim, { lain: 7, pos_anggota: true });
    // the list was read, then the right is taken away, then the repair goes on with its old list
    auth.akun[1].klaim = undefined;
    const lama = await daftarPengguna(auth);
    await aturKlaim(auth, "uid-uji-dua", false);
    assert.deepEqual(await perbaikiKlaim(auth, k, lama), { diperbaiki: 0, gagal: 0, gagalPemilik: 0 });
    assert.deepEqual(auth.akun[1].klaim, { pos_anggota: false });
    // ... and an account disabled meanwhile is not given the right either
    auth.akun[1].klaim = undefined;
    const lama2 = await daftarPengguna(auth);
    auth.akun[1].nonaktif = true;
    const baca = auth.getUser;
    auth.getUser = async (uid) => ({ ...(await baca(uid)), disabled: auth.akun.find((x) => x.uid === uid).nonaktif === true });
    assert.deepEqual(await perbaikiKlaim(auth, k, lama2), { diperbaiki: 0, gagal: 0, gagalPemilik: 0 });
    assert.equal(auth.akun[1].klaim, undefined);
  });

  // ---- [rev 3.56] the independent check of the setup tools (k4A-1 .. k4A-8)
  it("[k4A-1, k4A-3] an account that ever carried a mark of the right to sign in is never the 'one new account'", async () => {
    // taken away on purpose, in place without a member row (as `pengguna.mjs buat` leaves it), and a value no tool writes
    for (const klaim of [{ pos_anggota: false }, { pos_anggota: true }, { pos_anggota: "true", lain: 3 }]) {
      auth.akun.length = 1;
      auth.akun.push(orang("dua", { klaim: { ...klaim } }));
      const awal = await potret();
      const h = await tambah("kasir", "CV", { POS_NAMA: "Orang Uji Dua" });
      assert.match(h.galat, /^No new sign-in account found\..* 1 sign-in account\(s\) without a member are not new/s, JSON.stringify(klaim));
      assert.match(h.galat, /delete that sign-in account in the Firebase console, add it again/);
      assert.doesNotMatch(h.galat, /uid-uji|@|Orang/);
      assert.deepEqual(await potret(), awal, "nothing was written");
      assert.deepEqual(auth.akun[1].klaim, klaim, "the mark is as it was");
      // with a truly new account beside it, that one is added, and the old one is not counted as waiting
      auth.akun.push(orang("tiga"));
      const h2 = await tambah("kasir", "CV", { POS_NAMA: `Orang Uji Tiga ${JSON.stringify(klaim).length}` });
      assert.equal(h2.galat, null);
      assert.deepEqual(await anggota("uid-uji-tiga"), [{ kode: "CV", peran: "kasir", aktif: true }]);
      assert.deepEqual(await anggota("uid-uji-dua"), []);
      assert.match(h2.keluar, /still waiting \(disabled in the Firebase console\): 0\./);
      assert.deepEqual(auth.akun[1].klaim, klaim);
      await dbSegar();
      auth = authPalsu([orang("satu")]);
      assert.equal((await alat(auth, ["--tahap", "gladi"])).galat, null);
    }
  });

  it("[k4A-5] the same name ends well only for a true retry: the same role and store, and no new account waiting", async () => {
    auth.akun.push(orang("dua"));
    assert.equal((await tambah("kasir", "CV", { POS_NAMA: "Budi Uji" })).galat, null);
    const awal = await potret();
    // the same choices again: nothing more is needed
    const sama = await tambah("kasir", "CV", { POS_NAMA: "budi  UJI" });
    assert.equal(sama.galat, null);
    assert.match(sama.keluar, /already exists and can sign in.*nothing more is needed/s);
    // another role or store: not "nothing more is needed", and nothing is changed
    for (const [peran, toko] of [["admin", "keduanya"], ["admin", "CV"], ["kasir", "TOKO2"], ["kasir", "keduanya"]]) {
      const h = await tambah(peran, toko, { POS_NAMA: "Budi Uji" });
      assert.match(h.galat, /already exists and can sign in, but with another role or store than chosen here\. Nobody was added and nothing was changed/, `${peran} ${toko}`);
      assert.doesNotMatch(`${h.galat} ${h.keluar}`, /uid-uji|@|Budi|nothing more is needed/);
    }
    // the same choices, but a new account is waiting: the run does not end well, so nobody thinks that account was added
    auth.akun.push(orang("tiga"));
    const h = await tambah("kasir", "CV", { POS_NAMA: "Budi Uji" });
    assert.match(h.galat, /already exists and can sign in, with the chosen role and store: for that person nothing more is needed\. But a new sign-in account is waiting/);
    assert.doesNotMatch(h.galat, /uid-uji|@|Budi/);
    assert.deepEqual(await potret(), awal);
    assert.equal(auth.akun[2].klaim, undefined);
    // ... a DISABLED new account (the next person's, kept for the next run) does not stop the true retry
    auth.akun[2].nonaktif = true;
    assert.equal((await tambah("kasir", "CV", { POS_NAMA: "Budi Uji" })).galat, null);
  });

  /** 'dua' saved as pemilik of both stores, the right set but its answer lost; then the next person's account 'tiga' is there. */
  const jawabanHilang = async (nama) => {
    auth.akun.push(orang("dua"));
    const asli = auth.setCustomUserClaims;
    auth.setCustomUserClaims = async (uid, c) => { await asli(uid, c); throw new Error("socket hang up"); };
    const h1 = await tambah("pemilik", "keduanya", { POS_NAMA: nama });
    auth.setCustomUserClaims = asli;
    assert.match(h1.galat, /adds nobody twice/);
    auth.akun.push(orang("tiga"));
  };
  const SERUPA = {
    "capitals and spaces": ["Istri Uji", "  ISTRI   uji "],
    "a tab": ["Istri Uji", "Istri\tUji"],
    "a no-break space": ["Istri Uji", "Istri\u00a0Uji"],
    "a zero-width space inside": ["Istri Uji", "Istri\u200b Uji"],
    "a zero-width space at the end": ["Istri Uji", "Istri Uji\u200b"],
    "an accent typed as its own character": ["Ren\u00e9 Uji", "Rene\u0301 Uji"],
    "a capital accent": ["Ren\u00e9 Uji", "REN\u00c9 UJI"],
    "a curly apostrophe": ["Ma'ruf Uji", "Ma\u2019ruf Uji"],
    "no space at all": ["Istri Uji", "IstriUji"],
    "punctuation the database treats specially": ["100%_O'Uji\\s", "100%_O'Uji\\s"],
  };
  for (const [apa, [n1, n2]] of Object.entries(SERUPA)) {
    it(`[k4A-6] a name that only looks different (${apa}) is the same name: the retry adds nobody`, async () => {
      await jawabanHilang(n1);
      const sebelum = await potret();
      const h = await tambah("pemilik", "keduanya", { POS_NAMA: n2 });
      assert.ok(h.galat, "a new account is waiting, so the run does not end well");
      assert.match(h.galat, /already exists and can sign in/);
      assert.deepEqual(await anggota("uid-uji-tiga"), [], "the next person's account became an owner under the first person's name");
      assert.deepEqual(await potret(), sebelum);
      assert.equal(auth.akun[2].klaim, undefined);
    });
  }
  it("[k4A-6] the name as stored: no character that cannot be seen, single plain spaces; only Latin letters; at least one letter or digit", async () => {
    auth.akun.push(orang("dua"));
    assert.equal((await tambah("kasir", "CV", { POS_NAMA: "\u200b  Rene\u0301\u00a0\tUji\u200b " })).galat, null);
    assert.deepEqual(await q("SELECT nama FROM pengguna WHERE uid = 'uid-uji-dua'"), [{ nama: "Ren\u00e9 Uji" }]);
    auth.akun.push(orang("tiga"));
    const awal = await potret();
    // a look-alike letter of another alphabet (here a Cyrillic i) cannot be told from the Latin one by eye
    const h = await tambah("kasir", "CV", { POS_NAMA: "Istri Uj\u0456" });
    assert.match(h.galat, /--nama may hold Latin letters only/);
    for (const kosong of ["' -", "\u200b\u200b", "...", "\u00a0"]) assert.match((await tambah("kasir", "CV", { POS_NAMA: kosong })).galat, /--nama must/);
    assert.deepEqual(await potret(), awal);
    assert.equal(auth.akun[2].klaim, undefined);
    // the first setup cleans the owner's name the same way
    await dbSegar();
    const baru = authPalsu([orang("satu")]);
    assert.match((await alat(baru, ["--tahap", "asli"], { POS_NAMA: "\u041f\u0435\u043c\u0438\u043b\u0438\u043a" })).galat, /--nama may hold Latin letters only/);
    assert.equal((await alat(baru, ["--tahap", "asli"], { POS_NAMA: " Pemilik\u00a0Uji\u200b " })).galat, null);
    assert.deepEqual(await q("SELECT nama FROM pengguna"), [{ nama: "Pemilik Uji" }]);
  });

  it("[k4A-4] no right is given back while an owner of that store is only disabled: the run says to enable that account", async () => {
    // 'satu' owns both stores and holds the right, but the account is disabled; 'dua' (TOKO2) had the right taken away
    // on purpose; 'tiga' owns the CV and can sign in
    for (const [n, toko] of [["dua", "TOKO2"], ["tiga", "CV"]]) {
      auth.akun.push(orang(n));
      assert.equal((await tambah("pemilik", toko, { POS_NAMA: `Orang Uji ${n}` })).galat, null);
    }
    auth.akun[0].nonaktif = true;
    await aturKlaim(auth, "uid-uji-dua", false);
    const awal = await potret();
    const h = await alat(auth, ["--tahap", "asli"]);
    assert.deepEqual(auth.akun.map((u) => u.klaim), [{ pos_anggota: true }, { pos_anggota: false }, { pos_anggota: true }], "the right taken away stayed away");
    assert.match(h.galat, /^Production is already set up\. 1 store\(s\) have no owner who can sign in, and no right was given back for them: the sign-in account of an owner of such a store is only disabled\. Enable it in the Firebase console/);
    assert.doesNotMatch(`${h.galat} ${h.keluar}`, /uid-uji|@|Orang|given back, because/);
    assert.deepEqual(await potret(), awal);
    // the same when that disabled owner's right was never set: enabling the account lets the next run set it
    auth.akun[0].klaim = undefined;
    assert.match((await alat(auth, ["--tahap", "asli"])).galat, /1 store\(s\) have no owner who can sign in, and no right was given back/);
    assert.deepEqual(auth.akun[1].klaim, { pos_anggota: false });
    auth.akun[0].nonaktif = false;
    const h2 = await alat(auth, ["--tahap", "asli"]);
    assert.equal(h2.galat, null);
    assert.deepEqual(auth.akun.map((u) => u.klaim), [{ pos_anggota: true }, { pos_anggota: false }, { pos_anggota: true }]);
  });

  it("[k4A-8] a store left with no owner who can sign in is never passed over in silence", async () => {
    // 'satu' owns both stores, the account is disabled; 'dua' owns TOKO2 only and can sign in: the CV has nobody
    auth.akun.push(orang("dua"));
    assert.equal((await tambah("pemilik", "TOKO2", { POS_NAMA: "Orang Uji Dua" })).galat, null);
    auth.akun[0].nonaktif = true;
    const h = await alat(auth, ["--tahap", "asli"]);
    assert.match(h.galat, /1 store\(s\) have no owner who can sign in, and no right was given back for them.*Enable it in the Firebase console/s);
    assert.doesNotMatch(h.keluar, /The owner can sign in/);
    // disabled AND taken away, so enabling would not help, and nobody else owns the CV: said too, with other advice
    auth.akun[0].klaim = { pos_anggota: false };
    const h2 = await alat(auth, ["--tahap", "asli"]);
    assert.match(h2.galat, /^Production is already set up\. 1 store\(s\) have no owner who can sign in, and this run cannot change that: .* Tell the agent\.$/);
    assert.doesNotMatch(h2.galat, /uid-uji|@|Enable it/);
    assert.deepEqual(auth.akun.map((u) => u.klaim), [{ pos_anggota: false }, { pos_anggota: true }]);
  });

  it("[k4A-2] when the accounts cannot be listed, Firebase's words never reach the output, and what was done is told", async () => {
    const RAHASIA = /uid-uji|contoh\.test|Budi|raw cause/;
    auth.akun.push(orang("dua"));
    assert.equal((await tambah("kasir", "CV", { POS_NAMA: "Budi Uji" })).galat, null);
    const asli = auth.listUsers;
    // the first listing fails: the setup run and the add run
    auth.listUsers = async () => { throw new Error("raw cause dua@contoh.test uid-uji-dua"); };
    const awal = await potret();
    const a = await alat(auth, ["--tahap", "asli"]);
    assert.match(a.galat, /^The sign-in accounts could not be read from Firebase\. Nothing was changed\. Run this again/);
    const b = await tambah("kasir", "CV", { POS_NAMA: "Budi Uji" });
    assert.match(b.galat, /^The sign-in accounts could not be read from Firebase\. Nobody was added\. Run this again/);
    assert.doesNotMatch(JSON.stringify([a, b]), RAHASIA);
    assert.deepEqual(await potret(), awal);
    // the second listing fails, after the repair set a member's right: the count is told
    delete auth.akun[1].klaim;
    let n = 0;
    auth.listUsers = async () => { n += 1; if (n === 2) throw new Error("raw cause dua@contoh.test uid-uji-dua"); return asli(); };
    const c = await alat(auth, ["--tahap", "asli"]);
    assert.deepEqual(auth.akun[1].klaim, { pos_anggota: true });
    assert.match(c.galat, /^Production is already set up\. The right to sign in was set for 1 member\(s\) but could not be set for 0\. The sign-in accounts could not be read a second time, so it was not checked that every store has an owner who can sign in\. Run this again\.$/);
    assert.doesNotMatch(JSON.stringify(c), RAHASIA);
  });

  it("[k4A-2] the last net: an error from outside the tool that names an account is replaced by fixed words with its kind and code", async () => {
    // the database itself refuses the first setup with words that carry the uid (a stand-in for any error nobody foresaw)
    await dbSegar();
    await k.query("RESET ROLE");
    await k.query("CREATE FUNCTION zz_tolak() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'raw cause %', NEW.uid USING ERRCODE = 'P0001'; END $$");
    await k.query("CREATE TRIGGER zz_tolak BEFORE INSERT ON pengguna FOR EACH ROW EXECUTE FUNCTION zz_tolak()");
    await k.query(`SET ROLE ${PEMILIK_UJI}`);
    const h = await alat(authPalsu([orang("satu")]), ["--tahap", "asli"]);
    assert.match(h.galat, /^Stopped by an error whose words are not printed here, because they may name an account and this log is public \(kind [A-Za-z]+, code P0001\)\./);
    assert.doesNotMatch(h.galat, /uid-uji|raw cause/);
    assert.equal((await q("SELECT count(*)::int AS n FROM pengguna"))[0].n, 0);
    // the words themselves: an e-mail address or a uid of this run hides the message; the deploy account and plain words do not
    const { pesanLog } = alatPasang; // (nothing remembered is needed for an e-mail address)
    assert.match(pesanLog(new Error("no such user siapa@contoh.test")), /^Stopped by an error whose words are not printed/);
    assert.equal(pesanLog(new Error("IAM login failed for github-deploy@kasir-toko-ih.iam.")), "IAM login failed for github-deploy@kasir-toko-ih.iam.");
    assert.equal(pesanLog(new Error("simpan_pengguna: BUKAN_PEMILIK")), "simpan_pengguna: BUKAN_PEMILIK");
    assert.match(pesanLog(Object.assign(new Error("x@y.z"), { name: "Aneh <b>", code: "uid-uji-satu" })), /\(kind Error, code none\)/);
    assert.match(pesanLog(Object.assign(new Error("x@y.z"), { name: "FirebaseAuthError", code: "auth/internal-error" })), /\(kind FirebaseAuthError, code auth\/internal-error\)/);
  });

  it("[k7A-5] the words for an error that reached nobody: its kind and code only, never its message", () => {
    const { pesanTakTerduga } = alatPasang;
    const putus = Object.assign(new Error("terminating connection due to administrator command for siapa@contoh.test"), { name: "error", code: "57P01" });
    assert.equal(pesanTakTerduga(putus), "Stopped by an error outside the tool's own steps, most likely a lost connection to the database (kind error, code 57P01). "
      + "What this run printed above was done; whether the step it was working on was saved is not known. Run this again with the same choices; if it stops the same way, tell the agent.");
    assert.match(pesanTakTerduga(Object.assign(new Error("x"), { name: "Aneh <b>", code: "uid-uji-satu" })), /\(kind Error, code none\)/);
    assert.match(pesanTakTerduga("teks saja"), /\(kind Error, code none\)/);
    assert.match(pesanTakTerduga(Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" })), /\(kind Error, code ECONNRESET\)/);
  });

  for (const saat of ["accounts:batchGet", "accounts:update"]) {
    it(`[k7A-5] the database connection is cut while the tool waits for Firebase (${saat}): fixed words, no trace, exit 1`, async () => {
      const l = await dbBaru(saat.includes("batch") ? "siap_putus_a" : "siap_putus_b");
      const kl = await bukaKlien(l.url);
      // a stand-in for Firebase Auth that answers the calls the tool makes, and ends the tool's database session before one of them
      const akun = [{ localId: "uid-uji-satu", email: "satu@contoh.test", customAttributes: '{"pos_anggota":true}' }, { localId: "uid-uji-dua", email: "dua@contoh.test" }];
      const srv = http.createServer((minta, jawab) => {
        let isi = "";
        minta.on("data", (x) => (isi += x));
        minta.on("end", async () => {
          if (minta.url.includes(saat)) {
            await kl.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()", [l.db]);
            await new Promise((s) => setTimeout(s, 1500));
          }
          jawab.setHeader("content-type", "application/json");
          if (minta.url.includes("batchGet")) jawab.end(JSON.stringify({ users: akun }));
          else if (minta.url.includes("lookup")) jawab.end(JSON.stringify({ users: akun.filter((u) => isi.includes(u.localId)) }));
          else jawab.end(JSON.stringify({ localId: "uid-uji-dua" }));
        });
      });
      try {
        await kl.query(`SET ROLE ${PEMILIK_UJI}`);
        await terapkanSql(kl, { lingkungan: "lokal", cetak: () => {} });
        await pasang({ auth: authPalsu([orang("satu")]), klien: kl, nama: "Pemilik Uji" });
        await kl.query("RESET ROLE");
        await new Promise((s) => srv.listen(0, "127.0.0.1", s));
        const h = await jalankanAlatAsync("tools/pasang-awal.mjs", ["--lingkungan", "lokal", "--url", l.url, "--peran-db", PEMILIK_UJI, "--tambah-anggota", "--peran", "kasir", "--toko", "CV"],
          { POS_NAMA: "Dodi Uji", FIREBASE_AUTH_EMULATOR_HOST: `127.0.0.1:${srv.address().port}`, GCLOUD_PROJECT: "demo-pos" });
        assert.equal(h.status, 1, h.semua);
        assert.match(h.galat, /^pasang-awal: Stopped by an error outside the tool's own steps, most likely a lost connection to the database \(kind [A-Za-z]+, code [0-9A-Z_]+\)\. .*Run this again with the same choices/m);
        assert.doesNotMatch(h.semua, /\n\s+at |Unhandled|terminating connection|node:internal|uid-uji|@contoh|Dodi/);
      } finally {
        await new Promise((s) => srv.close(s));
        await kl.end();
        await l.hapus();
      }
    });
  }

  it("[k4A] an account that another run made a member while this run was reading is not renamed or given another role", async () => {
    auth.akun.push(orang("dua"));
    const asli = auth.listUsers;
    let sekali = true;
    // the second run happens between this run's reading of the member rows and its reading of the accounts
    auth.listUsers = async () => {
      const r = await asli();
      if (sekali) {
        sekali = false;
        assert.equal((await tambah("kasir", "CV", { POS_NAMA: "Orang Lain" })).galat, null);
      }
      return r;
    };
    const h = await tambah("pemilik", "keduanya", { POS_NAMA: "Istri Uji" });
    assert.match(h.galat, /became a member in another run while this one was working\. Nobody was added in this run/);
    assert.doesNotMatch(h.galat, /uid-uji|@|Istri|Orang/);
    assert.deepEqual(await anggota("uid-uji-dua"), [{ kode: "CV", peran: "kasir", aktif: true }]);
    assert.deepEqual(await q("SELECT nama FROM pengguna WHERE uid = 'uid-uji-dua'"), [{ nama: "Orang Lain" }]);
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
