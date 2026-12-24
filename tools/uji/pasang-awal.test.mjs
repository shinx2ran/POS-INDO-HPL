// tools/pasang-awal.mjs: the practice copy's first setup. A fake Auth (no Google), a scratch local database.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { terapkanSql } from "../lib/migrasi.mjs";
import { muatContoh } from "../lib/contoh-latihan.mjs";
import { kosongkan } from "../lib/kosongkan.mjs";
import { PESAN_BANYAK_AKUN, PESAN_TIDAK_ADA_AKUN, TOKO_LATIHAN, aturUlang, pasang, pilihAkun, utama } from "../pasang-awal.mjs";
import { aturKlaim } from "../pengguna.mjs";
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
      (e) => /^1 cashier\(s\) were saved, but the right to sign in could not be set for 1\. Run this again/.test(e.message) && !/k9|refused/.test(e.message)
        && e.hasil.kasirBaru === 1 && e.hasil.kasirGagal === 1);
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
    assert.deepEqual(h, { uid: "u1", nama: "Pemilik Uji", kasirAda: true, dimatikan: [] });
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
    assert.deepEqual(h, { uid: "u1", nama: "Pemilik Uji", kasirAda: false, dimatikan: ["k1"] }); // [k4A-7] remembered as switched off
    const p = await pasang({ auth, klien: k, nama: h.nama, muatContoh, kasir: h.kasirAda, uidTetap: h.uid });
    assert.equal(p.kasirBaru, null);
    assert.deepEqual(await isi(), { pengguna: 1, toko: 2, anggota: 2, barang: 24, lapisan: 12, pin: 1 });
  });
});

// ---- [rev 3.56] the second re-check of the setup tools (kA2-3 .. kA2-9), on the practice command line
describe("the practice command line when a right to sign in cannot be set", () => {
  before(siapkanServer);
  const orang = (n, lain = {}) => ({ uid: `uid-uji-${n}`, email: `${n}@contoh.test`, ...lain });
  const gagalUntuk = (...nama) => ({ gagalKlaim: (uid) => nama.some((n) => uid === `uid-uji-${n}`) });

  /** A fresh practice-kind database; `satu` runs the command line, `alur` runs it as .github/workflows/akun-pertama.yml does. */
  async function denganLatihan(nama, kerja) {
    const l = await dbBaru(`pasang_ka2_${nama}`);
    const kl = await bukaKlien(l.url);
    const satu = async (auth, args, env = {}) => {
      const baris = [];
      let galat = null;
      try {
        await utama(["--lingkungan", "lokal", "--url", l.url, "--peran-db", PEMILIK_UJI, ...args], { env, auth, cetak: (b) => baris.push(b) });
      } catch (e) {
        galat = e.message;
      }
      return { keluar: baris.join("\n"), galat };
    };
    const alur = async (auth, peran, namaAnggota) => {
      const s1 = await satu(auth, ["--nama", "Pemilik Uji", "--tanpa-contoh"]);
      if (s1.galat) return { s1, s2: null };
      return { s1, s2: await satu(auth, ["--tambah-anggota", "--peran", peran, "--toko", "keduanya"], { POS_NAMA: namaAnggota }) };
    };
    try {
      await kl.query(`SET ROLE ${PEMILIK_UJI}`);
      await terapkanSql(kl, { lingkungan: "lokal", cetak: () => {} });
      const ql = async (sql) => (await kl.query(sql)).rows;
      const anggota = () => ql("SELECT p.uid, p.nama, t.kode, k.peran FROM keanggotaan_toko k JOIN pengguna p ON p.uid = k.pengguna_uid JOIN toko t ON t.id = k.toko_id WHERE k.aktif AND p.aktif ORDER BY 1, 3");
      await kerja({ satu, alur, ql, kl, anggota });
    } finally {
      await kl.end();
      await l.hapus();
    }
  }

  it("[kA2-3] the workflow run again with the same choices adds nobody, with or without the next person's account", async () => {
    await denganLatihan("l1", async ({ satu, alur, anggota }) => {
      const auth = authPalsu([orang("satu")]);
      assert.equal((await satu(auth, ["--nama", "Pemilik Uji", "--tanpa-contoh"])).galat, null);
      // run 1: the member is saved, the right is not set
      const rusak = authPalsu([...auth.akun, orang("dua")], gagalUntuk("dua"));
      const r1 = await alur(rusak, "admin", "Admin Uji Dua");
      assert.match(r1.s2.galat, /member was saved, but the right to sign in could not be set/);
      const sesudah1 = await anggota();
      // run 2, no next account: step 1 sets the right, step 2 finds the name and ends well
      const r2 = await alur(authPalsu(rusak.akun), "admin", "Admin Uji Dua");
      assert.equal(r2.s1.galat, null);
      assert.match(r2.s1.keluar, /right to sign in set for 1 member\(s\) who lacked it/);
      assert.equal(r2.s2.galat, null);
      assert.match(r2.s2.keluar, /A member with this name already exists and can sign in/);
      assert.deepEqual(rusak.akun[1].klaim, { pos_anggota: true });
      // run 3, the next person's account is there: still nobody is added under that name
      const baik = authPalsu([...rusak.akun, orang("tiga")]);
      // [k4A-5] ... and the run does not end well, so nobody takes it for "that account was added"
      const r3 = await alur(baik, "admin", "Admin Uji Dua");
      assert.match(r3.s2.galat, /for that person nothing more is needed\. But a new sign-in account is waiting, and nobody was added to it in this run/);
      assert.deepEqual(await anggota(), sesudah1);
      assert.equal(baik.akun[2].klaim, undefined);
      assert.doesNotMatch(`${r2.s2.keluar} ${r3.s2.keluar} ${r3.s2.galat}`, /uid-uji|@|Admin Uji/);
    });
  });

  it("[kA2-4] the OWNER's right cannot be set, at the first setup and at the rerun: fixed words, no cause, and they say that the database is set up", async () => {
    await denganLatihan("l3", async ({ satu, ql }) => {
      const auth = authPalsu([orang("satu")], { gagalKlaim: () => true });
      const h = await satu(auth, ["--nama", "Pemilik Uji", "--tanpa-contoh"]);
      assert.match(h.galat, /owner and the stores are saved, but the owner's right to sign in could not be set\. Run this again/);
      assert.equal((await ql("SELECT count(*)::int AS n FROM pengguna"))[0].n, 1);
      const h2 = await satu(auth, ["--nama", "Pemilik Uji", "--tanpa-contoh"]);
      assert.match(h2.galat, /owner and the stores are saved, but the owner's right to sign in could not be set\. Run this again/);
      assert.doesNotMatch(`${h.galat} ${h2.galat}`, /uid-uji|refused for|@/);
      // the run after that, with Firebase answering, finishes the setup
      const h3 = await satu(authPalsu(auth.akun), ["--nama", "Pemilik Uji", "--tanpa-contoh"]);
      assert.equal(h3.galat, null);
      assert.deepEqual(auth.akun[0].klaim, { pos_anggota: true });
    });
  });

  it("[kA2-5, k4A-1] no step makes an account a member again after its right was taken away: not --atur-ulang, not --tambah-kasir, not the one-person step", async () => {
    await denganLatihan("l4", async ({ satu, kl, ql, anggota }) => {
      const auth = authPalsu([orang("satu")]);
      assert.equal((await satu(auth, ["--nama", "Pemilik Uji", "--tanpa-contoh"])).galat, null);
      auth.akun.push(orang("dua"), orang("tiga"));
      assert.equal((await satu(auth, ["--tambah-kasir", "--tanpa-contoh"])).galat, null);
      // "dua" leaves: the right is taken away and the member is switched off
      await aturKlaim(auth, "uid-uji-dua", false);
      const cv = (await ql("SELECT id FROM toko WHERE kode = 'CV'"))[0].id;
      const r = (await kl.query("SELECT jalankan_aksi_pipa('simpan_pengguna', 'uid-uji-satu', $1::uuid, gen_random_uuid(), $2::jsonb) AS j", [cv, JSON.stringify({ versi: 1, uid: "uid-uji-dua", aktif: false })])).rows[0].j;
      assert.equal(r.ok, true);
      const h = await satu(auth, ["--atur-ulang", "--ketik-kata", "KOSONGKAN", "--tanpa-contoh"]);
      assert.equal(h.galat, null);
      assert.deepEqual(auth.akun[1].klaim, { pos_anggota: false }, "the right did not come back");
      assert.deepEqual((await anggota()).map((a) => a.uid), ["uid-uji-satu", "uid-uji-satu", "uid-uji-tiga", "uid-uji-tiga"]);
      assert.match(h.keluar, /cashier accounts added: 1/);
      assert.match(h.keluar, /left out: 1 account\(s\): the right to sign in was taken away, or the member was switched off in the app/);
      // an explicit --tambah-kasir leaves that account out too
      const h2 = await satu(auth, ["--tambah-kasir", "--tanpa-contoh"]);
      assert.equal(h2.galat, null);
      assert.match(h2.keluar, /cashier accounts added: 0/);
      assert.match(h2.keluar, /left out: 1 account/);
      assert.deepEqual(auth.akun[1].klaim, { pos_anggota: false });
      // [k4A-1] the one-person step takes a NEW account only: nobody chose this one in that run
      const sebelum = await anggota();
      const h3 = await satu(auth, ["--tambah-anggota", "--peran", "kasir", "--toko", "CV"], { POS_NAMA: "Orang Uji Dua" });
      assert.match(h3.galat, /^No new sign-in account found\..* 1 sign-in account\(s\) without a member are not new/s);
      assert.deepEqual(auth.akun[1].klaim, { pos_anggota: false });
      assert.deepEqual(await anggota(), sebelum);
    });
  });

  // ---- [rev 3.56] the independent check of the setup tools (k4A-1, k4A-2, k4A-7)
  const ULANG = ["--atur-ulang", "--ketik-kata", "KOSONGKAN", "--tanpa-contoh"];
  const mati = async (kl, ql, kode, aksi, muatan) => {
    const id = (await ql(`SELECT id FROM toko WHERE kode = '${kode}'`))[0].id;
    const r = (await kl.query("SELECT jalankan_aksi_pipa($1, 'uid-uji-satu', $2::uuid, gen_random_uuid(), $3::jsonb) AS j", [aksi, id, JSON.stringify({ versi: 1, ...muatan })])).rows[0].j;
    assert.equal(r.ok, true, JSON.stringify(r));
  };

  it("[k4A-1] after --atur-ulang the one-member step can never give a removed person's account to the name typed for somebody else", async () => {
    await denganLatihan("k4a1", async ({ satu, alur, anggota }) => {
      const auth = authPalsu([orang("satu")]);
      assert.equal((await satu(auth, ["--nama", "Pemilik Uji", "--tanpa-contoh"])).galat, null);
      auth.akun.push(orang("dua"));
      assert.equal((await alur(auth, "admin", "Dodi Uji")).s2.galat, null);
      auth.akun.push(orang("tiga"));
      assert.equal((await alur(auth, "admin", "Siti Uji")).s2.galat, null);
      await aturKlaim(auth, "uid-uji-dua", false); // Dodi's right is taken away
      assert.equal((await satu(auth, ULANG)).galat, null);
      // Siti is "Kasir 1" now; the owner types her name, role and store again: the only account without a member is Dodi's
      const sebelum = await anggota();
      const s = await alur(auth, "admin", "Siti Uji");
      assert.match(s.s2.galat, /^No new sign-in account found\..* 1 sign-in account\(s\) without a member are not new/s);
      assert.doesNotMatch(s.s2.galat, /uid-uji|@|Siti/);
      assert.deepEqual(auth.akun[1].klaim, { pos_anggota: false }, "the right taken away did not come back");
      assert.deepEqual(await anggota(), sebelum);
      assert.deepEqual(sebelum.filter((a) => a.uid === "uid-uji-dua"), []);
    });
  });

  it("[k4A-7] --atur-ulang does not make a member who was switched off in the app a cashier again, and says how many were left out", async () => {
    await denganLatihan("k4a7", async ({ satu, kl, ql, anggota }) => {
      const auth = authPalsu([orang("satu")]);
      assert.equal((await satu(auth, ["--nama", "Pemilik Uji", "--tanpa-contoh"])).galat, null);
      auth.akun.push(orang("dua"), orang("tiga"), orang("empat"));
      assert.equal((await satu(auth, ["--tambah-kasir", "--tanpa-contoh"])).galat, null);
      // "dua": the user is switched off; "tiga": both memberships are switched off; the right to sign in is not touched
      await mati(kl, ql, "CV", "simpan_pengguna", { uid: "uid-uji-dua", aktif: false });
      for (const kode of ["CV", "TOKO2"]) await mati(kl, ql, kode, "ubah_keanggotaan", { pengguna_uid: "uid-uji-tiga", peran: "kasir", aktif: false });
      const h = await satu(auth, ULANG);
      assert.equal(h.galat, null);
      assert.deepEqual([...new Set((await anggota()).map((a) => a.uid))], ["uid-uji-empat", "uid-uji-satu"]);
      assert.deepEqual(await ql("SELECT uid FROM pengguna ORDER BY uid"), [{ uid: "uid-uji-empat" }, { uid: "uid-uji-satu" }]);
      assert.match(h.keluar, /cashier accounts added: 1/);
      assert.match(h.keluar, /left out: 2 account\(s\): the right to sign in was taken away, or the member was switched off in the app/);
      assert.doesNotMatch(h.keluar, /uid-uji/);
    });
  });

  it("[k4A-2] the accounts cannot be listed in the cashier step: fixed words, and what was done before is told", async () => {
    await denganLatihan("k4a2a", async ({ satu, ql }) => {
      const auth = authPalsu([orang("satu")]);
      assert.equal((await satu(auth, ["--nama", "Pemilik Uji", "--tanpa-contoh"])).galat, null);
      auth.akun.push(orang("dua"));
      assert.equal((await satu(auth, ["--tambah-kasir", "--tanpa-contoh"])).galat, null);
      delete auth.akun[1].klaim; // a member without the right: the run repairs it before the cashier step
      const asli = auth.listUsers;
      let n = 0;
      auth.listUsers = async () => { n += 1; if (n === 2) throw new Error("raw cause dua@contoh.test uid-uji-dua"); return asli(); };
      const h = await satu(auth, ["--tambah-kasir"]);
      assert.match(h.galat, /^The sign-in accounts could not be read from Firebase a second time, so no cashier was added\. Run this again/);
      assert.doesNotMatch(`${h.keluar} ${h.galat}`, /raw cause|uid-uji|contoh\.test/);
      assert.match(h.keluar, /sample data loaded/);
      assert.match(h.keluar, /right to sign in set for 1 member\(s\) who lacked it/);
      assert.equal((await ql("SELECT count(*)::int AS n FROM barang"))[0].n, 24);
      assert.deepEqual(auth.akun[1].klaim, { pos_anggota: true });
    });
  });

  it("[k4A-2] the accounts cannot be listed right after --atur-ulang emptied the copy: fixed words that say what to run next", async () => {
    await denganLatihan("k4a2b", async ({ satu, anggota }) => {
      const auth = authPalsu([orang("satu")]);
      assert.equal((await satu(auth, ["--nama", "Pemilik Uji", "--tanpa-contoh"])).galat, null);
      auth.akun.push(orang("dua"));
      assert.equal((await satu(auth, ["--tambah-kasir", "--tanpa-contoh"])).galat, null);
      const asli = auth.listUsers;
      // before anything is removed: nothing is removed
      auth.listUsers = async () => { throw new Error("raw cause uid-uji-dua"); };
      const sebelum = await anggota();
      const h0 = await satu(auth, ULANG);
      assert.match(h0.galat, /^The sign-in accounts could not be read from Firebase\. Nothing was removed\./);
      assert.deepEqual(await anggota(), sebelum);
      // after the emptying
      let n = 0;
      auth.listUsers = async () => { n += 1; if (n === 2) throw new Error("raw cause uid-uji-dua"); return asli(); };
      const h = await satu(auth, ULANG);
      assert.match(h.galat, /^The sign-in accounts could not be read from Firebase\. The practice copy was emptied and has its owner and fresh stores again, but the rest of the setup was not done\. Run this again WITHOUT atur_ulang/);
      assert.doesNotMatch(`${h.keluar} ${h.galat}`, /raw cause|uid-uji/);
      assert.match(h.keluar, /emptied \(accounts and PINs kept\)/);
      assert.deepEqual((await anggota()).map((a) => a.uid), ["uid-uji-satu", "uid-uji-satu"]);
      // the run after that, as the words say: the owner signs in, and tambah_kasir makes the cashier again
      auth.listUsers = asli;
      const h2 = await satu(auth, ["--tambah-kasir", "--tanpa-contoh"]);
      assert.equal(h2.galat, null);
      assert.match(h2.keluar, /cashier accounts added: 1/);
    });
  });

  it("[kA2-7, kA2-9] one member whose right cannot be set does not stop the rest of the setup; everything done is told, and the run ends with the counts", async () => {
    await denganLatihan("l5", async ({ satu, ql }) => {
      const auth = authPalsu([orang("satu")]);
      assert.equal((await satu(auth, ["--nama", "Pemilik Uji", "--tanpa-contoh"])).galat, null);
      auth.akun.push(orang("dua"));
      assert.equal((await satu(auth, ["--tambah-kasir", "--tanpa-contoh"])).galat, null);
      // "dua" lost the right and it cannot be set; "tiga" is new
      auth.akun[1].klaim = undefined;
      auth.akun.push(orang("tiga"));
      const h = await satu(authPalsu(auth.akun, gagalUntuk("dua")), ["--tambah-kasir", "--salinan-satu"]);
      assert.match(h.galat, /right to sign in was set for 0 member\(s\) but could not be set for 1\./);
      assert.doesNotMatch(h.galat, /uid-uji|refused for|@/);
      assert.doesNotMatch(h.keluar, /uid-uji|refused for/); // (the first line names this test's own local database address)
      assert.equal((await ql("SELECT count(*)::int AS n FROM barang"))[0].n, 24, "the sample items were loaded");
      assert.deepEqual((await ql("SELECT salinan_cetak AS n FROM toko ORDER BY kode")).map((x) => x.n), [1, 1]);
      assert.deepEqual(auth.akun[2].klaim, { pos_anggota: true }, "the new cashier was added and may sign in");
      assert.match(h.keluar, /sample data loaded/);
      assert.match(h.keluar, /cashier accounts added: 1/);
    });
    await denganLatihan("l6", async ({ satu }) => {
      const auth = authPalsu([orang("satu")]);
      assert.equal((await satu(auth, ["--nama", "Pemilik Uji", "--tanpa-contoh"])).galat, null);
      auth.akun.push(orang("dua"));
      assert.equal((await satu(auth, ["--tambah-kasir", "--tanpa-contoh"])).galat, null);
      // "dua" lost the right and gets it back; the new cashier "tiga" is saved but that right cannot be set
      auth.akun[1].klaim = undefined;
      auth.akun.push(orang("tiga"));
      const h = await satu(authPalsu(auth.akun, gagalUntuk("tiga")), ["--tambah-kasir", "--tanpa-contoh"]);
      assert.match(h.galat, /^1 cashier\(s\) were saved, but the right to sign in could not be set for 1\. Run this again/);
      assert.match(h.keluar, /right to sign in set for 1 member\(s\) who lacked it/);
      assert.match(h.keluar, /cashier accounts added: 1/);
      assert.deepEqual(auth.akun.map((u) => u.klaim), [{ pos_anggota: true }, { pos_anggota: true }, undefined]);
      // both at once: a member's right and a new cashier's right fail in the same run
      auth.akun[1].klaim = undefined;
      auth.akun.push(orang("empat"));
      const h2 = await satu(authPalsu(auth.akun, gagalUntuk("dua", "tiga", "empat")), ["--tambah-kasir", "--tanpa-contoh"]);
      assert.match(h2.galat, /could not be set for 2\..*1 cashier\(s\) were saved, but the right to sign in could not be set for 1\./s);
      assert.doesNotMatch(h2.galat, /uid-uji|refused for|@/);
    });
  });

  it("[kA2-2] the practice owner whose right was taken away gets it back at the setup run (there is no other owner), and the run says so", async () => {
    await denganLatihan("l7", async ({ satu }) => {
      const auth = authPalsu([orang("satu")]);
      assert.equal((await satu(auth, ["--nama", "Pemilik Uji", "--tanpa-contoh"])).galat, null);
      await aturKlaim(auth, "uid-uji-satu", false);
      const h = await satu(auth, ["--nama", "Pemilik Uji", "--tanpa-contoh"]);
      assert.equal(h.galat, null);
      assert.deepEqual(auth.akun[0].klaim, { pos_anggota: true });
      assert.match(h.keluar, /owner's right to sign in had been taken away and was given back/);
    });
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
