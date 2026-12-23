// tools/pasang-awal.mjs: the practice copy's first setup. A fake Auth (no Google), a scratch local database.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { terapkanSql } from "../lib/migrasi.mjs";
import { muatContoh } from "../lib/contoh-latihan.mjs";
import { kosongkan } from "../lib/kosongkan.mjs";
import { PESAN_BANYAK_AKUN, PESAN_TIDAK_ADA_AKUN, TOKO_LATIHAN, aturUlang, pasang, pilihAkun } from "../pasang-awal.mjs";
import { PEMILIK_UJI, bukaKlien, dbBaru, jalankanAlat, siapkanServer } from "./bantu.mjs";

/** The three Auth calls the tool makes, over an in-memory list; `gagalKlaim` (a test of the uid) makes setting a claim fail. */
function authPalsu(akun, { gagalKlaim = () => false } = {}) {
  return {
    akun,
    listUsers: async () => ({ users: akun.map((u) => ({ uid: u.uid, email: u.email, displayName: null, customClaims: u.klaim, disabled: u.nonaktif === true })) }),
    getUser: async (uid) => {
      const u = akun.find((x) => x.uid === uid);
      if (!u) throw new Error("no such user");
      return { uid, customClaims: u.klaim };
    },
    setCustomUserClaims: async (uid, klaim) => {
      if (gagalKlaim(uid)) throw new Error(`refused for ${uid}`);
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

  it("[rev 3.56] a cashier who was saved without the right to sign in gets it at the next practice run, which says how many", async () => {
    const dasar = [{ uid: "u1", email: "satu@contoh.test", klaim: { pos_anggota: true } }, { uid: "k1", email: "kasir@contoh.test", klaim: { pos_anggota: true } }, { uid: "k9", email: "baru@contoh.test" }];
    // run 1: k9 is saved as a cashier, then setting the claim fails
    const rusak = authPalsu(dasar, { gagalKlaim: (uid) => uid === "k9" });
    await assert.rejects(pasang({ auth: rusak, klien: k, nama: "Pemilik Uji", kasir: true }),
      (e) => /^1 cashier\(s\) were saved, but the right to sign in could not be set for 1\. Run this again/.test(e.message) && !/k9|refused/.test(e.message));
    assert.equal(dasar[2].klaim, undefined);
    assert.equal((await k.query("SELECT count(*)::int AS n FROM keanggotaan_toko WHERE pengguna_uid = 'k9' AND aktif")).rows[0].n, 2, "the member was saved");
    // run 2: nobody is new any more, and the missing right is set
    const h = await pasang({ auth: authPalsu(dasar), klien: k, nama: "Pemilik Uji", kasir: true });
    assert.equal(h.kasirBaru, 0);
    assert.equal(h.diperbaiki, 1);
    assert.deepEqual(dasar[2].klaim, { pos_anggota: true });
    // a right taken away on purpose stays away
    dasar[1].klaim = { pos_anggota: false };
    const h2 = await pasang({ auth: authPalsu(dasar), klien: k, nama: "Pemilik Uji", kasir: true });
    assert.equal(h2.diperbaiki, 0);
    assert.deepEqual(dasar[1].klaim, { pos_anggota: false });
  });
});

describe("aturUlang (--atur-ulang --ketik-kata KOSONGKAN)", () => {
  let db, k;
  before(async () => {
    await siapkanServer();
    db = await dbBaru("atur_ulang");
    k = await bukaKlien(db.url);
    await k.query(`SET ROLE ${PEMILIK_UJI}`);
    await terapkanSql(k, { lingkungan: "lokal", cetak: () => {} });
  });
  after(async () => {
    await k?.end();
    await db?.hapus();
  });

  const isi = async () => (await k.query(`SELECT (SELECT count(*) FROM pengguna)::int AS pengguna, (SELECT count(*) FROM toko)::int AS toko,
    (SELECT count(*) FROM keanggotaan_toko)::int AS anggota, (SELECT count(*) FROM barang)::int AS barang,
    (SELECT count(*) FROM lapisan_stok)::int AS lapisan, (SELECT count(*) FROM rahasia_pengguna)::int AS pin`)).rows[0];
  const idToko = async () => (await k.query("SELECT id FROM toko ORDER BY kode")).rows.map((r) => r.id);

  it("refused with nothing removed: a wrong word, an empty word, production, a vanished or disabled owner account", async () => {
    const auth = authPalsu([{ uid: "u1", email: "satu@contoh.test" }]);
    await pasang({ auth, klien: k, nama: "Pemilik Uji", muatContoh });
    auth.akun.push({ uid: "k1", email: "kasir@contoh.test" });
    await pasang({ auth, klien: k, nama: "Pemilik Uji", kasir: true });
    // the PIN row is written by a server function, never by the tool: here as a routine would (pos.rutin)
    await k.query("BEGIN");
    await k.query("SELECT set_config('pos.rutin', 'uji', true)");
    await k.query("INSERT INTO rahasia_pengguna (pengguna_uid, pin_hash, diubah_pada) VALUES ('k1', 'v1$contoh', now())");
    await k.query("COMMIT");
    const awal = await isi();
    assert.deepEqual(awal, { pengguna: 2, toko: 2, anggota: 4, barang: 24, lapisan: 12, pin: 1 });
    const tokoAwal = await idToko();

    const tolak = (o, pesan) => assert.rejects(aturUlang({ auth, klien: k, lingkungan: "lokal", kata: "KOSONGKAN", ...o }), pesan);
    await tolak({ kata: "kosongkan" }, /--atur-ulang needs --ketik-kata KOSONGKAN\. Nothing was removed/);
    await tolak({ kata: "" }, /needs --ketik-kata KOSONGKAN/);
    await tolak({ kata: "HAPUS" }, /needs --ketik-kata KOSONGKAN/);
    await tolak({ lingkungan: "produksi" }, /--atur-ulang is for the practice copy only/);
    // production is refused even with the right word
    await tolak({ lingkungan: "produksi", kata: "KOSONGKAN" }, /practice copy only/);
    // the owner's sign-in account is disabled, or gone
    auth.akun[0].nonaktif = true;
    await tolak({}, /sign-in account no longer exists or is disabled\. Nothing was removed/);
    auth.akun[0].nonaktif = false;
    await tolak({ auth: authPalsu([{ uid: "k1", email: "kasir@contoh.test" }]) }, /no longer exists or is disabled/);

    assert.deepEqual(await isi(), awal);
    assert.deepEqual(await idToko(), tokoAwal);
  });

  it("refused with nothing removed when the database has no single owner", async () => {
    const auth = authPalsu([{ uid: "u1", email: "satu@contoh.test" }]);
    await k.query("BEGIN");
    try {
      await k.query("SELECT set_config('pos.rutin', 'uji', true)");
      await k.query("UPDATE keanggotaan_toko SET aktif = false WHERE peran = 'pemilik'");
      await assert.rejects(aturUlang({ auth, klien: k, lingkungan: "lokal", kata: "KOSONGKAN" }), /no single owner/);
    } finally {
      await k.query("ROLLBACK");
    }
    assert.equal((await isi()).barang, 24);
  });

  it("empties everything, keeps the PIN row, and pasang with uidTetap sets up the same owner again with fresh stores, the sample and the kasir", async () => {
    const auth = authPalsu([{ uid: "u1", email: "satu@contoh.test", klaim: { pos_anggota: true } }, { uid: "k1", email: "kasir@contoh.test", klaim: { pos_anggota: true } }]);
    const tokoLama = await idToko();
    const h = await aturUlang({ auth, klien: k, lingkungan: "lokal", kata: "KOSONGKAN" });
    assert.deepEqual(h, { uid: "u1", nama: "Pemilik Uji", kasirAda: true });
    // everything is gone except the PIN hashes and the remembered owner with fresh stores (set up in the SAME transaction,
    // before pasang() is called): the database is never without its owner
    assert.deepEqual(await isi(), { pengguna: 1, toko: 2, anggota: 2, barang: 0, lapisan: 0, pin: 1 });
    assert.equal((await k.query("SELECT pin_hash FROM rahasia_pengguna WHERE pengguna_uid = 'k1'")).rows[0].pin_hash, "v1$contoh");
    const o0 = await k.query("SELECT DISTINCT p.uid, p.nama FROM keanggotaan_toko a JOIN pengguna p ON p.uid = a.pengguna_uid WHERE a.peran = 'pemilik' AND a.aktif");
    assert.deepEqual(o0.rows, [{ uid: "u1", nama: "Pemilik Uji" }]);

    // with two sign-in accounts pasang() cannot pick an owner: it finds the one already set (never a different one)
    const p = await pasang({ auth, klien: k, nama: h.nama, muatContoh, kasir: h.kasirAda, uidTetap: h.uid });
    assert.equal(p.baru, false, "the owner was already set by the reset itself");
    assert.equal(p.kasirBaru, 1);
    assert.equal(p.contoh.dilewati, false);
    assert.deepEqual(p.contoh, { dilewati: false, barang: 24, pelanggan: 4, stok: 12 });
    // the same owner, the same name; the stores are new rows
    const o = await k.query("SELECT DISTINCT p.uid, p.nama FROM keanggotaan_toko a JOIN pengguna p ON p.uid = a.pengguna_uid WHERE a.peran = 'pemilik' AND a.aktif");
    assert.deepEqual(o.rows, [{ uid: "u1", nama: "Pemilik Uji" }]);
    const tokoBaru = await idToko();
    assert.equal(tokoBaru.length, 2);
    for (const id of tokoBaru) assert.ok(!tokoLama.includes(id), "a store id is new");
    // the sample is loaded, the kasir is a member of both stores again, the PIN row is still there
    assert.deepEqual(await isi(), { pengguna: 2, toko: 2, anggota: 4, barang: 24, lapisan: 12, pin: 1 });
    const a = await k.query("SELECT a.peran, t.kode FROM keanggotaan_toko a JOIN toko t ON t.id = a.toko_id WHERE a.pengguna_uid = 'k1' AND a.aktif ORDER BY t.kode");
    assert.deepEqual(a.rows.map((r) => [r.peran, r.kode]), [["kasir", "CV"], ["kasir", "TOKO2"]]);
    assert.deepEqual(auth.akun[0].klaim, { pos_anggota: true });
  });

  it("a failure after emptying (the callback throws) rolls everything back: every table as it was, the owner still there", async () => {
    const auth = authPalsu([{ uid: "u1", email: "satu@contoh.test" }]);
    await pasang({ auth, klien: k, nama: "Pemilik Uji", muatContoh });
    const awal = await isi();
    assert.ok(awal.barang > 0 && awal.pengguna > 0);
    const tokoAwal = await idToko();
    await assert.rejects(kosongkan(k, { lingkungan: "lokal", sebelumCommit: async () => { throw new Error("uji: gagal sebelum COMMIT"); } }), /uji: gagal sebelum COMMIT/);
    assert.deepEqual(await isi(), awal);
    assert.deepEqual(await idToko(), tokoAwal);
    // the same through aturUlang: pasang_awal refusing inside the transaction (a store row it cannot take) leaves everything alone
    const mulai = TOKO_LATIHAN[0].mulai_jual;
    TOKO_LATIHAN[0].mulai_jual = "bukan-tanggal";
    try {
      await assert.rejects(aturUlang({ auth, klien: k, lingkungan: "lokal", kata: "KOSONGKAN" }));
    } finally {
      TOKO_LATIHAN[0].mulai_jual = mulai;
    }
    assert.deepEqual(await isi(), awal);
    assert.deepEqual(await idToko(), tokoAwal);
  });

  it("without cashiers it remembers that: kasirAda is false and the second reset keeps only the owner", async () => {
    const auth = authPalsu([{ uid: "u1", email: "satu@contoh.test" }]);
    // the kasir's memberships are switched off, as the staff screen would
    await k.query("BEGIN");
    await k.query("SELECT set_config('pos.rutin', 'uji', true)");
    await k.query("UPDATE keanggotaan_toko SET aktif = false WHERE pengguna_uid = 'k1'");
    await k.query("COMMIT");
    const h = await aturUlang({ auth, klien: k, lingkungan: "lokal", kata: "KOSONGKAN" });
    assert.deepEqual(h, { uid: "u1", nama: "Pemilik Uji", kasirAda: false });
    const p = await pasang({ auth, klien: k, nama: h.nama, muatContoh, kasir: h.kasirAda, uidTetap: h.uid });
    assert.equal(p.kasirBaru, null);
    assert.deepEqual(await isi(), { pengguna: 1, toko: 2, anggota: 2, barang: 24, lapisan: 12, pin: 1 });
  });
});

describe("pasang-awal.mjs (command line)", () => {
  it("refuses production without --tahap, and practice without --cloud, before any connection", () => {
    const a = jalankanAlat("tools/pasang-awal.mjs", ["--cloud", "--lingkungan", "produksi"]);
    assert.equal(a.status, 1);
    assert.match(a.galat, /needs --tahap gladi or --tahap asli/);
    const b = jalankanAlat("tools/pasang-awal.mjs", ["--lingkungan", "latihan"]);
    assert.equal(b.status, 1);
    assert.match(b.galat, /needs --cloud/);
  });
});
