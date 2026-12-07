// The PIN phase's two writes (spec 2.3.5, 7.4): simpan_pin and catat_coba_pin, jalur S (and T).
// The PIN never reaches the database; only the function's peppered hash does.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { CV, KASIR, LUAR, PEMILIK, SENIOR, TOKO2, aksi, aksiOk, isiUji } from "./isi-uji.ts";

let db: DbUji;
let k: pg.Client;
beforeAll(async () => {
  db = await isiUji("pin");
  k = db.klien;
});
afterAll(async () => {
  await db?.tutup();
});

const HASH = (c: string) => `v1$${"s".repeat(22)}$${c.repeat(43)}`;
const rahasia = async (uid: string) => (await k.query("SELECT * FROM rahasia_pengguna WHERE pengguna_uid = $1", [uid])).rows[0];
const t = (menit: number) => new Date(Date.UTC(2027, 0, 5, 3, menit)).toISOString();
const coba = (uid: string, berhasil: boolean, menit: number, tujuan_uid = PEMILIK) =>
  aksiOk(k, uid, CV, "catat_coba_pin", { versi: 1, berhasil, tujuan_uid }, { waktu: t(menit) });

describe("simpan_pin", () => {
  it("stores the caller's own hash; the payload is never kept; the audit row holds no hash", async () => {
    const j = await aksiOk(k, KASIR, CV, "simpan_pin", { versi: 1, pin_hash: HASH("a") }, { jalur: "S" });
    expect(j.data).toMatchObject({ pengguna_uid: KASIR });
    expect((await rahasia(KASIR)).pin_hash).toBe(HASH("a"));
    const p = await k.query("SELECT muatan::text AS m FROM permintaan_aksi WHERE kunci = $1", [j.kunci]);
    expect(p.rows[0].m).not.toContain("aaaa");
    const a = await k.query("SELECT sesudah::text AS s, toko_id FROM log_audit WHERE tabel = 'rahasia_pengguna' AND rekaman_id = $1", [KASIR]);
    expect(a.rows[0].s).not.toContain("aaaa");
    expect(a.rows[0].toko_id).toBeNull();
    // replaced later
    await aksiOk(k, KASIR, CV, "simpan_pin", { versi: 1, pin_hash: HASH("b") }, { jalur: "S" });
    expect((await rahasia(KASIR)).pin_hash).toBe(HASH("b"));
  });
  it("another user's PIN only by a pemilik, and only for a member of the store", async () => {
    expect((await aksi(k, SENIOR, CV, "simpan_pin", { versi: 1, pin_hash: HASH("c"), pengguna_uid: KASIR }, { jalur: "S" })).kode)
      .toBe("UBAH_KHUSUS_PEMILIK");
    expect((await aksiOk(k, PEMILIK, CV, "simpan_pin", { versi: 1, pin_hash: HASH("c"), pengguna_uid: SENIOR }, { jalur: "S" })).data.pengguna_uid)
      .toBe(SENIOR);
    expect(await aksi(k, PEMILIK, TOKO2, "simpan_pin", { versi: 1, pin_hash: HASH("c"), pengguna_uid: KASIR }, { jalur: "S" }))
      .toMatchObject({ kode: "BUKAN_ANGGOTA", rincian: { pengguna_uid: KASIR } });
    expect((await aksi(k, PEMILIK, CV, "simpan_pin", { versi: 1, pin_hash: HASH("c"), pengguna_uid: LUAR }, { jalur: "S" })).kode)
      .toBe("BUKAN_ANGGOTA");
  });
  it.each([["1234"], [`v1$${"s".repeat(21)}$${"a".repeat(43)}`], [`v2$${"s".repeat(22)}$${"a".repeat(43)}`], [null]])(
    "a malformed hash %j is MUATAN_TIDAK_VALID", async (h) => {
      expect((await aksi(k, KASIR, CV, "simpan_pin", { versi: 1, pin_hash: h }, { jalur: "S" })).kode).toBe("MUATAN_TIDAK_VALID");
    });
});

describe("catat_coba_pin: 5 wrong tries in a row lock the asker for 15 minutes", () => {
  it("counts wrong tries, resets on a right one", async () => {
    await coba(SENIOR, false, 0);
    expect((await coba(SENIOR, false, 1)).data).toEqual({ salah_berturut: 2, terkunci: false, terkunci_sampai: null });
    expect((await coba(SENIOR, true, 2)).data).toEqual({ salah_berturut: 0, terkunci: false, terkunci_sampai: null });
  });
  it("the 5th wrong try locks until waktu + 15 min and starts the count again; while locked nothing is counted", async () => {
    for (let i = 0; i < 4; i++) expect((await coba(KASIR, false, 10 + i)).data.terkunci).toBe(false);
    const j = await coba(KASIR, false, 14);
    expect(j.data).toEqual({ salah_berturut: 0, terkunci: true, terkunci_sampai: t(29) });
    expect(await rahasia(KASIR)).toMatchObject({ salah_berturut: 0 });
    // locked: a right try is not counted
    expect((await coba(KASIR, true, 20)).data).toEqual({ salah_berturut: 0, terkunci: true, terkunci_sampai: t(29) });
    expect((await rahasia(KASIR)).terkunci_sampai.toISOString()).toBe(t(29));
    // at the end of the lock it counts again
    expect((await coba(KASIR, false, 29)).data).toEqual({ salah_berturut: 1, terkunci: false, terkunci_sampai: null });
  });
  it("a user without a PIN row gets one (hash NULL) holding the counter", async () => {
    await coba(PEMILIK, false, 40);
    expect(await rahasia(PEMILIK)).toMatchObject({ pin_hash: null, salah_berturut: 1 });
  });
  it("berhasil and tujuan_uid are required; jalur A is JALUR_TIDAK_BOLEH", async () => {
    expect((await aksi(k, KASIR, CV, "catat_coba_pin", { versi: 1 }, { jalur: "S" })).kode).toBe("MUATAN_TIDAK_VALID");
    expect(await aksi(k, KASIR, CV, "catat_coba_pin", { versi: 1, berhasil: false }, { jalur: "S" }))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "tujuan_uid" } });
    expect((await aksi(k, KASIR, CV, "catat_coba_pin", { versi: 1, berhasil: false, tujuan_uid: PEMILIK })).kode).toBe("JALUR_TIDAK_BOLEH");
  });
  it("the PIN tried must be an approver's (kasir_senior or pemilik) of the envelope store, else BUKAN_ANGGOTA and nothing counted", async () => {
    const sebelum = await rahasia(SENIOR);
    for (const [toko, tujuan] of [[CV, LUAR], [CV, KASIR], [CV, "uid-tidak-ada"], [TOKO2, SENIOR]] as const) {
      const asker = toko === TOKO2 ? PEMILIK : SENIOR;
      expect(await aksi(k, asker, toko, "catat_coba_pin", { versi: 1, berhasil: true, tujuan_uid: tujuan }, { jalur: "S" }))
        .toMatchObject({ kode: "BUKAN_ANGGOTA", rincian: { pengguna_uid: tujuan } });
    }
    expect(await rahasia(SENIOR)).toEqual(sebelum);
  });
  it("audit rows of a try carry toko_id NULL (a global row) and the store inside", async () => {
    const j = await coba(SENIOR, false, 50);
    const a = await k.query("SELECT toko_id, sesudah FROM log_audit WHERE kunci = $1", [j.kunci]);
    expect(a.rows).toEqual([{ toko_id: null, sesudah: expect.objectContaining({ toko_id: CV, tujuan_uid: PEMILIK, berhasil: false }) }]);
    await coba(SENIOR, true, 51);
  });
});

describe("catat_coba_pin: a right try clears the count only when every wrong try of the run was on that same PIN", () => {
  it("4 wrong on the owner's PIN + 1 right on the asker's own PIN, repeated: the asker is locked, never reset", async () => {
    const b = await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: SENIOR, peran: "kasir_senior" });
    expect(b.ok).toBe(true);
    let terkunci = false;
    for (let siklus = 0; siklus < 5 && !terkunci; siklus++) {
      for (let i = 0; i < 4 && !terkunci; i++) terkunci = (await coba(SENIOR, false, 100 + siklus * 5 + i, PEMILIK)).data.terkunci;
      if (!terkunci) expect((await coba(SENIOR, true, 100 + siklus * 5 + 4, SENIOR)).data.salah_berturut).toBe(4);
    }
    expect(terkunci).toBe(true);
    expect((await rahasia(SENIOR)).terkunci_sampai).not.toBeNull();
  });
  it("a right try on another approver (a PIN seen over a shoulder) does not clear wrong tries at the owner's PIN", async () => {
    expect((await coba(KASIR, true, 199, PEMILIK)).data.salah_berturut).toBe(0);   // a clean start
    for (let i = 0; i < 4; i++) await coba(KASIR, false, 200 + i, PEMILIK);
    expect((await coba(KASIR, true, 204, SENIOR)).data).toEqual({ salah_berturut: 4, terkunci: false, terkunci_sampai: null });
    expect((await coba(KASIR, false, 205, PEMILIK)).data.terkunci).toBe(true);
  });
  it("an approver who mistyped and then typed it right clears the count (all wrong tries on that PIN)", async () => {
    await coba(KASIR, false, 300, SENIOR);
    await coba(KASIR, false, 301, SENIOR);
    expect((await coba(KASIR, true, 302, SENIOR)).data).toEqual({ salah_berturut: 0, terkunci: false, terkunci_sampai: null });
    // the owner's own mistypes on their own PIN are cleared by their own right PIN (self-approval)
    await coba(PEMILIK, false, 303, PEMILIK);
    expect((await coba(PEMILIK, true, 304, PEMILIK)).data.salah_berturut).toBe(0);
  });
  it("the run follows the order of the asker's row lock, not the tries' start times: a guess that waited is never cleared by an own right PIN", async () => {
    // F2b of the review: a transaction that started before an own mistype and its reset, but counted its guess
    // at the owner's PIN after them (its waktu is older than theirs)
    expect((await coba(SENIOR, true, 400, SENIOR)).data).toEqual({ salah_berturut: 0, terkunci: false, terkunci_sampai: null });
    const b = await db.bukaLagi();
    try {
      for (let siklus = 0; siklus < 2; siklus++) {
        const m = 410 + siklus * 30;
        await b.query("BEGIN");
        await b.query("SELECT 1");
        await coba(SENIOR, false, m + 2, SENIOR);                                   // an own mistype, committed
        expect((await coba(SENIOR, true, m + 3, SENIOR)).data.salah_berturut).toBe(0);  // and its reset, committed
        const p = await aksi(b, SENIOR, CV, "catat_coba_pin", { versi: 1, berhasil: false, tujuan_uid: PEMILIK }, { waktu: t(m + 1) });
        await b.query("COMMIT");
        expect(p.data.salah_berturut).toBe(1);
        for (let i = 0; i < 3; i++) await coba(SENIOR, false, m + 4 + i, SENIOR);
        // the run holds a guess at the owner's PIN: the own right PIN does not clear it
        const r = await coba(SENIOR, true, m + 7, SENIOR);
        expect(r.data).toEqual({ salah_berturut: 4, terkunci: false, terkunci_sampai: null });
        // the next wrong try is the 5th of the run: locked
        expect((await coba(SENIOR, false, m + 8, SENIOR)).data).toEqual({ salah_berturut: 0, terkunci: true, terkunci_sampai: t(m + 23) });
        expect((await coba(SENIOR, true, m + 9, SENIOR)).data.terkunci).toBe(true);
      }
      // the audit rows carry the per-asker number and the run's target
      const a = await k.query(`SELECT sesudah FROM log_audit WHERE aksi = 'catat_coba_pin' AND rekaman_id = $1
        ORDER BY (sesudah ->> 'urut')::bigint DESC LIMIT 2`, [SENIOR]);
      expect(a.rows.map((x) => [x.sesudah.berhasil, x.sesudah.tujuan_run])).toEqual([[false, null], [true, "*"]]);
    } finally {
      await b.end();
    }
  });
});
