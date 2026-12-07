// Users and PINs across the two stores (spec 2.3.3-2.3.5, 4.5, 7.4): users and PINs are global rows, so a
// pemilik of one store changes another user's account or PIN only when they own every store where that
// user is an active member; switching owners off is serialised by the store locks (PEMILIK_TERAKHIR).
// Every name is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { CV, KASIR, PEMILIK, TOKO2, aksi, aksiOk, isiUji, kunciBaru } from "./isi-uji.ts";

let db: DbUji;
let k: pg.Client;
/** pemilik of the CV only */
const PCV = "uid-pemilik-cv";
/** kasir in the CV, kasir_senior in TOKO2 */
const S2 = "uid-senior-dua";
/** kasir in TOKO2 only */
const K2 = "uid-kasir-dua";
beforeAll(async () => {
  db = await isiUji("pengguna");
  k = db.klien;
  for (const [uid, nama] of [[PCV, "Pemilik CV Uji"], [S2, "Senior Dua Uji"], [K2, "Kasir Dua Uji"]]) {
    await aksiOk(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid, nama }, { jalur: "S" });
  }
  await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: PCV, peran: "pemilik" });
  await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: S2, peran: "kasir" });
  await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: S2, peran: "kasir_senior" });
  await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: K2, peran: "kasir" });
});
afterAll(async () => {
  await db?.tutup();
});

const HASH = (c: string) => `v1$${"s".repeat(22)}$${c.repeat(43)}`;
const pin = (uid: string, toko: string, c: string, pengguna_uid?: string) =>
  aksi(k, uid, toko, "simpan_pin", { versi: 1, pin_hash: HASH(c), ...(pengguna_uid ? { pengguna_uid } : {}) }, { jalur: "S" });
const pengguna = (uid: string, toko: string, m: Record<string, unknown>) =>
  aksi(k, uid, toko, "simpan_pengguna", { versi: 1, ...m }, { jalur: "S" });
const hashDari = async (uid: string) =>
  (await k.query("SELECT pin_hash FROM rahasia_pengguna WHERE pengguna_uid = $1", [uid])).rows[0]?.pin_hash ?? null;
const aktif = async (uid: string) => (await k.query("SELECT aktif FROM pengguna WHERE uid = $1", [uid])).rows[0].aktif;

describe("simpan_pin: another user's PIN only by a pemilik of every store where that user is a member", () => {
  it("a pemilik of the CV only may not set the PIN of a CV kasir who is kasir_senior in TOKO2 (the PIN approves there)", async () => {
    await aksiOk(k, S2, CV, "simpan_pin", { versi: 1, pin_hash: HASH("a") }, { jalur: "S" });   // their own: allowed
    expect(await pin(PCV, CV, "b", S2)).toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA", rincian: { pengguna_uid: S2 } });
    expect(JSON.stringify(await pin(PCV, CV, "b", S2))).not.toContain(TOKO2);
    expect(await hashDari(S2)).toBe(HASH("a"));
    // a TOKO2-only kasir is not a member of the CV at all
    expect((await pin(PCV, CV, "b", K2)).kode).toBe("BUKAN_ANGGOTA");
    // a CV-only kasir: allowed for the CV's pemilik
    expect((await pin(PCV, CV, "c", KASIR)).ok).toBe(true);
    expect(await hashDari(KASIR)).toBe(HASH("c"));
    // the owner of both stores may set it, from either store
    expect((await pin(PEMILIK, CV, "d", S2)).ok).toBe(true);
    expect((await pin(PEMILIK, TOKO2, "e", S2)).ok).toBe(true);
    expect(await hashDari(S2)).toBe(HASH("e"));
  });
  it("the audit row is global (toko_id NULL) and names the envelope store inside", async () => {
    const j = await pin(PEMILIK, TOKO2, "f", K2);
    expect(j.ok).toBe(true);
    const a = await k.query("SELECT toko_id, sesudah FROM log_audit WHERE kunci = $1", [j.kunci]);
    expect(a.rows).toEqual([{ toko_id: null, sesudah: { pin_diubah: true, pin_baru: true, oleh: PEMILIK, toko_id: TOKO2 } }]);
  });
});

describe("simpan_pengguna: another user only by a pemilik of every store where that user is an active member", () => {
  it("a pemilik of the CV only may not switch off or rename a TOKO2 member, nor a user without a CV membership", async () => {
    expect(await pengguna(PCV, CV, { uid: S2, nama: "Diganti", aktif: false })).toMatchObject({ kode: "BUKAN_ANGGOTA", rincian: { pengguna_uid: S2 } });
    expect(await pengguna(PCV, CV, { uid: K2, aktif: false })).toMatchObject({ kode: "BUKAN_ANGGOTA", rincian: { pengguna_uid: K2 } });
    expect(await aktif(S2)).toBe(true);
    expect(await aktif(K2)).toBe(true);
    // the owner of both stores: a user without a membership in the envelope store is still BUKAN_ANGGOTA there
    expect((await pengguna(PEMILIK, CV, { uid: K2, nama: "Kasir Dua Ganti" })).kode).toBe("BUKAN_ANGGOTA");
    expect((await pengguna(PEMILIK, TOKO2, { uid: K2, nama: "Kasir Dua Ganti" })).ok).toBe(true);
    expect((await pengguna(PEMILIK, CV, { uid: S2, nama: "Senior Dua Ganti" })).ok).toBe(true);
  });
  it("a CV-only member is the CV pemilik's; a member whose TOKO2 membership is switched off too; their own row always", async () => {
    expect((await pengguna(PCV, CV, { uid: KASIR, nama: "Kasir Uji Ganti" })).ok).toBe(true);
    await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: S2, aktif: false });
    expect((await pengguna(PCV, CV, { uid: S2, nama: "Senior Dua Lagi" })).ok).toBe(true);
    await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: S2, aktif: true });
    expect((await pengguna(PCV, CV, { uid: PCV, nama: "Pemilik CV Ganti" })).ok).toBe(true);
    // a new uid is created by any pemilik (the server function's first call, before ubah_keanggotaan)
    expect((await pengguna(PCV, CV, { uid: "uid-baru-cv", nama: "Baru CV Uji" })).ok).toBe(true);
    const a = await k.query("SELECT toko_id, sesudah ->> 'toko_id' AS amplop FROM log_audit WHERE tabel = 'pengguna' AND rekaman_id = 'uid-baru-cv'");
    expect(a.rows).toEqual([{ toko_id: null, amplop: CV }]);
  });
});

describe("simpan_pengguna: two owners switched off at once cannot leave a store without a pemilik", () => {
  /** Runs `kedua` while `pertama` is held open in another transaction; checks that `kedua` waits for it. */
  async function bersamaan(pertama: (b: pg.Client) => Promise<unknown>, kedua: () => Promise<unknown>) {
    const b = await db.bukaLagi();
    try {
      await b.query("BEGIN");
      const p = await pertama(b);
      let selesai = false;
      const q = kedua().finally(() => { selesai = true; });
      await new Promise((r) => setTimeout(r, 400));
      expect(selesai).toBe(false);          // waits on the store lock
      await b.query("COMMIT");
      return [p, await q];
    } finally {
      await b.end();
    }
  }
  beforeAll(async () => {
    // PCV becomes pemilik of TOKO2 too: the two stores then have exactly two owners, PEMILIK and PCV
    await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: PCV, peran: "pemilik" });
  });
  it("each owner switching themself off at the same time: the second is PEMILIK_TERAKHIR", async () => {
    const [p, q] = await bersamaan(
      (b) => aksi(b, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: PEMILIK, aktif: false }, { jalur: "S" }),
      () => pengguna(PCV, CV, { uid: PCV, aktif: false }));
    expect(p).toMatchObject({ ok: true });
    expect(q).toMatchObject({ ok: false, kode: "PEMILIK_TERAKHIR", rincian: { pengguna_uid: PCV, toko_id: CV } });
    expect([await aktif(PEMILIK), await aktif(PCV)]).toEqual([false, true]);
    expect((await pengguna(PCV, CV, { uid: PEMILIK, aktif: true })).ok).toBe(true);
  });
  it("two owners switching each other off at the same time: one is refused, one owner stays", async () => {
    const [p, q] = await bersamaan(
      (b) => aksi(b, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: PCV, aktif: false }, { jalur: "S" }),
      () => pengguna(PCV, TOKO2, { uid: PEMILIK, aktif: false }));
    expect(p).toMatchObject({ ok: true });
    // PCV is no longer an active user when their call goes on after the lock: refused before any write
    expect(q).toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA" });
    expect([await aktif(PEMILIK), await aktif(PCV)]).toEqual([true, false]);
    expect((await k.query("SELECT pengguna_uid FROM keanggotaan_toko k JOIN pengguna p ON p.uid = k.pengguna_uid AND p.aktif WHERE k.peran = 'pemilik' AND k.aktif ORDER BY 1"))
      .rows.map((x) => x.pengguna_uid)).toEqual([PEMILIK, PEMILIK]);
  });
});

describe("simpan_pengguna: a store where the user becomes pemilik while the call waits is not left unlocked", () => {
  /** pemilik of the CV, kasir in TOKO2 at the start of each test */
  const A = "uid-pemilik-antara";
  const tunda = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const pemilikAktif = async (toko: string) =>
    (await k.query(`SELECT k.pengguna_uid FROM keanggotaan_toko k JOIN pengguna p ON p.uid = k.pengguna_uid AND p.aktif
                     WHERE k.toko_id = $1 AND k.peran = 'pemilik' AND k.aktif ORDER BY 1`, [toko])).rows.map((x) => x.pengguna_uid);
  beforeAll(async () => {
    await aksiOk(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: A, nama: "Pemilik Antara Uji" }, { jalur: "S" });
  });
  async function awal() {
    await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: A, peran: "pemilik", aktif: true });
    await aksiOk(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: A, aktif: true }, { jalur: "S" });
    await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: A, peran: "kasir", aktif: true });
    await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: PEMILIK, peran: "pemilik", aktif: true });
  }
  it("the set read before the locks grew: the call fails with 40001, unlogged, and the resend locks the new store", async () => {
    await awal();
    const h = await db.bukaLagi(), t3 = await db.bukaLagi();
    try {
      await h.query("BEGIN");
      await h.query("SELECT _kunci_toko($1::uuid)", [CV]);
      await t3.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      const kunci = kunciBaru();
      const p3 = aksi(t3, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: A, aktif: false }, { jalur: "S", kunci })
        .then((j) => j.kode, (e: { code?: string }) => e.code);
      await tunda(300);
      // while it waits on the CV lock, A becomes pemilik of TOKO2
      expect((await aksi(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: A, peran: "pemilik" })).ok).toBe(true);
      await h.query("COMMIT");
      expect(await p3).toBe("40001");
      await t3.query("ROLLBACK");
      expect((await k.query("SELECT count(*)::int AS n FROM permintaan_aksi WHERE kunci_tetap = $1", [kunci])).rows[0].n).toBe(0);
      expect(await aktif(A)).toBe(true);
      // the resend takes both stores' locks: an owner stepping down in TOKO2 meanwhile waits, then sees A off
      await t3.query("BEGIN");
      expect((await aksi(t3, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: A, aktif: false }, { jalur: "S", kunci })).ok).toBe(true);
      let selesai = false;
      const p2 = aksi(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: PEMILIK, peran: "kasir_senior" })
        .finally(() => { selesai = true; });
      await tunda(300);
      expect(selesai).toBe(false);
      await t3.query("COMMIT");
      expect(await p2).toMatchObject({ ok: false, kode: "PEMILIK_TERAKHIR" });
      expect(await pemilikAktif(TOKO2)).toContain(PEMILIK);
    } finally {
      await h.end();
      await t3.end();
    }
  });
  it("once the user's row is held, making them pemilik elsewhere waits for it; an owner then cannot step down on them", async () => {
    await awal();
    const t3 = await db.bukaLagi();
    try {
      await t3.query("BEGIN");
      expect((await aksi(t3, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: A, aktif: false }, { jalur: "S" })).ok).toBe(true);
      let selesai = false;
      const p1 = aksi(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: A, peran: "pemilik" })
        .finally(() => { selesai = true; });
      await tunda(300);
      expect(selesai).toBe(false);          // waits on A's user row
      await t3.query("COMMIT");
      expect((await p1).ok).toBe(true);     // A is pemilik of TOKO2, but switched off
      expect(await aksi(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: PEMILIK, peran: "kasir_senior" }))
        .toMatchObject({ ok: false, kode: "PEMILIK_TERAKHIR" });
      expect(await pemilikAktif(TOKO2)).toEqual([PEMILIK]);
    } finally {
      await t3.end();
    }
  });
});
