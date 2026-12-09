// tools/pasang-awal.mjs: the practice copy's first setup. A fake Auth (no Google), a scratch local database.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { terapkanSql } from "../lib/migrasi.mjs";
import { PESAN_BANYAK_AKUN, PESAN_TIDAK_ADA_AKUN, TOKO_LATIHAN, pasang, pilihAkun } from "../pasang-awal.mjs";
import { PEMILIK_UJI, bukaKlien, dbBaru, jalankanAlat, siapkanServer } from "./bantu.mjs";

/** The three Auth calls the tool makes, over an in-memory list. */
function authPalsu(akun) {
  return {
    akun,
    listUsers: async () => ({ users: akun.map((u) => ({ uid: u.uid, email: u.email, displayName: null, customClaims: u.klaim, disabled: u.nonaktif === true })) }),
    getUser: async (uid) => {
      const u = akun.find((x) => x.uid === uid);
      if (!u) throw new Error("no such user");
      return { uid, customClaims: u.klaim };
    },
    setCustomUserClaims: async (uid, klaim) => {
      akun.find((x) => x.uid === uid).klaim = klaim;
    },
    revokeRefreshTokens: async () => {},
  };
}

const hitung = async (k) =>
  (await k.query("SELECT (SELECT count(*) FROM pengguna)::int AS pengguna, (SELECT count(*) FROM toko)::int AS toko, (SELECT count(*) FROM keanggotaan_toko)::int AS anggota")).rows[0];

describe("pilihAkun", () => {
  it("takes the single enabled account with an e-mail", () => {
    assert.equal(pilihAkun([{ uid: "a", email: "a@contoh.test", nonaktif: false }, { uid: "b", email: "b@contoh.test", nonaktif: true }, { uid: "c", email: null, nonaktif: false }]), "a");
  });
  it("refuses none and more than one", () => {
    assert.throws(() => pilihAkun([]), { message: PESAN_TIDAK_ADA_AKUN });
    assert.throws(() => pilihAkun([{ uid: "a", email: "a@contoh.test", nonaktif: false }, { uid: "b", email: "b@contoh.test", nonaktif: false }]), { message: PESAN_BANYAK_AKUN });
  });
});

describe("pasang", () => {
  let db, k;
  before(async () => {
    await siapkanServer();
    db = await dbBaru("pasang");
    k = await bukaKlien(db.url);
    await k.query(`SET ROLE ${PEMILIK_UJI}`);
    await terapkanSql(k, { lingkungan: "lokal", cetak: () => {} });
  });
  after(async () => {
    await k?.end();
    await db?.hapus();
  });

  it("no account, or two accounts: refused and nothing written", async () => {
    await assert.rejects(pasang({ auth: authPalsu([]), klien: k, nama: "Pemilik" }), { message: PESAN_TIDAK_ADA_AKUN });
    const dua = authPalsu([{ uid: "u1", email: "satu@contoh.test" }, { uid: "u2", email: "dua@contoh.test" }]);
    await assert.rejects(pasang({ auth: dua, klien: k, nama: "Pemilik" }), { message: PESAN_BANYAK_AKUN });
    assert.deepEqual(await hitung(k), { pengguna: 0, toko: 0, anggota: 0 });
    assert.equal(dua.akun[0].klaim, undefined);
  });

  it("a bad name is refused before anything is read", async () => {
    await assert.rejects(pasang({ auth: authPalsu([{ uid: "u1", email: "satu@contoh.test" }]), klien: k, nama: "  " }), /--nama/);
  });

  it("one account: it becomes pemilik of both stores, gets the claim, and the sample loader is called", async () => {
    const auth = authPalsu([{ uid: "u1", email: "satu@contoh.test" }]);
    let dipanggil = null;
    const h = await pasang({ auth, klien: k, nama: " Pemilik Uji ", muatContoh: async (_k, o) => ((dipanggil = o), { dilewati: false }) });
    assert.equal(h.baru, true);
    assert.deepEqual(h.toko, ["CV", "TOKO2"]);
    assert.deepEqual(auth.akun[0].klaim, { pos_anggota: true });
    assert.deepEqual(await hitung(k), { pengguna: 1, toko: 2, anggota: 2 });
    const p = await k.query("SELECT p.nama, a.peran, a.aktif, t.kode, t.nama_nota FROM keanggotaan_toko a JOIN pengguna p ON p.uid = a.pengguna_uid JOIN toko t ON t.id = a.toko_id ORDER BY t.kode");
    assert.deepEqual(p.rows.map((r) => [r.nama, r.peran, r.aktif, r.kode, r.nama_nota]),
      TOKO_LATIHAN.map((t) => ["Pemilik Uji", "pemilik", true, t.kode, t.nama_nota]));
    assert.deepEqual((await k.query("SELECT bayar_campur_boleh AS b FROM toko ORDER BY kode")).rows.map((r) => r.b), [true, true]);
    assert.equal(dipanggil.uid, "u1");
    assert.deepEqual(Object.keys(dipanggil.toko), ["CV", "TOKO2"]);
  });

  it("a second run changes no row, sets a lost claim again, and still refuses a vanished owner account", async () => {
    const auth = authPalsu([{ uid: "u1", email: "satu@contoh.test" }, { uid: "u9", email: "lain@contoh.test" }]);
    const h = await pasang({ auth, klien: k, nama: "Nama Lain" });
    assert.equal(h.baru, false);
    assert.deepEqual(auth.akun[0].klaim, { pos_anggota: true });
    assert.equal(auth.akun[1].klaim, undefined, "another account never gets the claim");
    assert.deepEqual(await hitung(k), { pengguna: 1, toko: 2, anggota: 2 });
    assert.equal((await k.query("SELECT nama FROM pengguna")).rows[0].nama, "Pemilik Uji");
    await assert.rejects(pasang({ auth: authPalsu([{ uid: "u9", email: "lain@contoh.test" }]), klien: k, nama: "Pemilik" }), /no longer exists or is disabled/);
  });
});

describe("pasang with --tambah-kasir", () => {
  let db, k;
  before(async () => {
    await siapkanServer();
    db = await dbBaru("pasang_kasir");
    k = await bukaKlien(db.url);
    await k.query(`SET ROLE ${PEMILIK_UJI}`);
    await terapkanSql(k, { lingkungan: "lokal", cetak: () => {} });
  });
  after(async () => {
    await k?.end();
    await db?.hapus();
  });

  it("other accounts become kasir of both stores with the claim; disabled ones and a second run add nothing", async () => {
    const auth = authPalsu([{ uid: "u1", email: "satu@contoh.test" }]);
    await pasang({ auth, klien: k, nama: "Pemilik Uji" });
    auth.akun.push({ uid: "k1", email: "kasir@contoh.test" }, { uid: "k2", email: "mati@contoh.test", nonaktif: true }, { uid: "k3", email: null });
    const tanpa = await pasang({ auth, klien: k, nama: "Pemilik Uji" });
    assert.equal(tanpa.kasirBaru, null, "without the flag nobody is added");
    assert.equal(auth.akun[1].klaim, undefined);
    const h = await pasang({ auth, klien: k, nama: "Pemilik Uji", kasir: true });
    assert.equal(h.kasirBaru, 1);
    assert.deepEqual(auth.akun[1].klaim, { pos_anggota: true });
    assert.equal(auth.akun[2].klaim, undefined);
    assert.equal(auth.akun[3].klaim, undefined);
    const a = await k.query("SELECT p.nama, a.peran, a.aktif, t.kode FROM keanggotaan_toko a JOIN pengguna p ON p.uid = a.pengguna_uid JOIN toko t ON t.id = a.toko_id WHERE p.uid = 'k1' ORDER BY t.kode");
    assert.deepEqual(a.rows.map((r) => [r.nama, r.peran, r.aktif, r.kode]), [["Kasir 1", "kasir", true, "CV"], ["Kasir 1", "kasir", true, "TOKO2"]]);
    const lagi = await pasang({ auth, klien: k, nama: "Pemilik Uji", kasir: true });
    assert.equal(lagi.kasirBaru, 0);
    assert.deepEqual(await hitung(k), { pengguna: 2, toko: 2, anggota: 4 });
    // the owner is still the only pemilik
    assert.equal((await k.query("SELECT count(DISTINCT pengguna_uid)::int AS n FROM keanggotaan_toko WHERE peran = 'pemilik' AND aktif")).rows[0].n, 1);
  });
});

describe("pasang-awal.mjs (command line)", () => {
  it("refuses production, and practice without --cloud, before any connection", () => {
    const a = jalankanAlat("tools/pasang-awal.mjs", ["--cloud", "--lingkungan", "produksi"]);
    assert.equal(a.status, 1);
    assert.match(a.galat, /practice copy only/);
    const b = jalankanAlat("tools/pasang-awal.mjs", ["--lingkungan", "latihan"]);
    assert.equal(b.status, 1);
    assert.match(b.galat, /needs --cloud/);
  });
});
