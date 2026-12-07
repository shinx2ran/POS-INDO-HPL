// Route C (spec 10.3): tanganiAksiPos with fake requests against a test database (the seeded world of
// db/tests/isi-uji.ts). The function's login is pos_fungsi_uji, a member of pos_peran_fungsi (4.1).
// [Builder decision] "a nota is saved with jalur C" uses simpan_pelanggan: simpan_nota comes with the
// cashier core; the jalur rule is the same for every action.
import type pg from "pg";
import { logger } from "firebase-functions/logger";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type DbUji } from "../../db/tests/hitung-bantu.ts";
import { CV, KASIR, KONSULTAN, PEMILIK, SENIOR, UMUM, isiUji, kunciBaru } from "../../db/tests/isi-uji.ts";
import { LOGIN_FUNGSI_UJI } from "../../db/tests/siapkan-global.ts";
import { type PermintaanAksiPos, tanganiAksiPos } from "../src/aksi-pos.ts";
import { ambilPool, buatPoolLokal, type KolamPg } from "../src/db.ts";

let db: DbUji;
let k: pg.Client;
let urlFungsi: string;
let fungsi: pg.Pool;
let su: pg.Pool;
beforeAll(async () => {
  db = await isiUji("fungsi_aksi");
  k = db.klien;
  const u = new URL(db.url);
  u.username = LOGIN_FUNGSI_UJI;
  u.password = "uji";
  urlFungsi = u.toString();
  fungsi = buatPoolLokal(urlFungsi);
  su = buatPoolLokal(db.url); // a superuser login: never route C (0300 [Builder decision])
});
afterAll(async () => {
  await fungsi?.end();
  await su?.end();
  await db?.tutup();
});

const ANGGOTA = (uid: string) => ({ uid, token: { pos_anggota: true } }) as unknown as PermintaanAksiPos["auth"];
const pelanggan = (kode: string) => ({ versi: 1, pelanggan: { id: null, kode, nama: `Pelanggan ${kode}`, jenis: "langganan",
  orang_badan: "orang_pribadi" } });
const panggil = (data: unknown, auth: PermintaanAksiPos["auth"] = ANGGOTA(KASIR), pool: KolamPg = fungsi) =>
  tanganiAksiPos({ auth, data }, pool);
const jalurDari = async (kunci: string) =>
  (await k.query("SELECT jalur, uid_pemanggil FROM permintaan_aksi WHERE kunci = $1", [kunci])).rows;

describe("sign-in and claim", () => {
  it("no auth -> unauthenticated MASUK_DULU", async () => {
    await expect(tanganiAksiPos({ auth: undefined, data: {} }, fungsi)).rejects.toMatchObject({ code: "unauthenticated", message: "MASUK_DULU" });
  });
  it.each([[{}], [{ pos_anggota: false }], [{ pos_anggota: "true" }]])("a token %j -> permission-denied BUKAN_ANGGOTA", async (token) => {
    await expect(panggil({ aksi: "simpan_pelanggan", toko: CV, kunci: kunciBaru(), muatan: {} },
      { uid: KASIR, token } as unknown as PermintaanAksiPos["auth"])).rejects.toMatchObject({ code: "permission-denied", message: "BUKAN_ANGGOTA" });
  });
});

describe("the envelope (zod, 1.6 rules)", () => {
  it.each([
    ["an action outside AKSI_RUTE_C", { aksi: "simpan_pengguna", toko: CV, kunci: kunciBaru(), muatan: {} }],
    ["an unknown action", { aksi: "hapus_semua", toko: CV, kunci: kunciBaru(), muatan: {} }],
    ["a bad store id", { aksi: "simpan_pelanggan", toko: "bukan", kunci: kunciBaru(), muatan: {} }],
    ["a payload that is not an object", { aksi: "simpan_pelanggan", toko: CV, kunci: kunciBaru(), muatan: [1] }],
    ["no key", { aksi: "simpan_pelanggan", toko: CV, muatan: {} }],
  ])("%s -> invalid-argument MUATAN_TIDAK_VALID, nothing written", async (_n, data) => {
    const sebelum = (await k.query("SELECT count(*)::int AS n FROM permintaan_aksi")).rows[0].n;
    await expect(panggil(data)).rejects.toMatchObject({ code: "invalid-argument", message: "MUATAN_TIDAK_VALID" });
    expect((await k.query("SELECT count(*)::int AS n FROM permintaan_aksi")).rows[0].n).toBe(sebelum);
  });
  it("the seeded Umum id passes as a key; a 32-hex id is normalised", async () => {
    const j = await panggil({ aksi: "simpan_pelanggan", toko: CV.replace(/-/g, "").toUpperCase(), kunci: UMUM, muatan: pelanggan("FC-U") });
    expect(j).toMatchObject({ ok: true, kunci: UMUM });
  });
});

describe("the call", () => {
  it("a save is stored with jalur C through the function's login, A through another login", async () => {
    const c = kunciBaru();
    expect((await panggil({ aksi: "simpan_pelanggan", toko: CV, kunci: c, muatan: pelanggan("FC-1") })).ok).toBe(true);
    expect(await jalurDari(c)).toEqual([{ jalur: "C", uid_pemanggil: KASIR }]);
    const a = kunciBaru();
    expect((await panggil({ aksi: "simpan_pelanggan", toko: CV, kunci: a, muatan: pelanggan("FC-2") }, ANGGOTA(KASIR), su)).ok).toBe(true);
    expect(await jalurDari(a)).toEqual([{ jalur: "A", uid_pemanggil: KASIR }]);
  });
  it("auth.uid is used; a uid in the request or in the payload is ignored", async () => {
    const kunci = kunciBaru();
    const j = await panggil({ aksi: "simpan_pelanggan", toko: CV, kunci, uid: PEMILIK, uid_pemanggil: PEMILIK,
      muatan: { ...pelanggan("FC-3"), uid: PEMILIK } });
    expect(j.ok).toBe(true);
    expect((j.data as { pelanggan: { dibuat_oleh: string } }).pelanggan.dibuat_oleh).toBe(KASIR);
    expect(await jalurDari(kunci)).toEqual([{ jalur: "C", uid_pemanggil: KASIR }]);
  });
  it("a refusal is an answer with ok false, not an error", async () => {
    const j = await panggil({ aksi: "simpan_pelanggan", toko: CV, kunci: kunciBaru(), muatan: pelanggan("FC-K") }, ANGGOTA(KONSULTAN));
    expect(j).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    expect(j.ref_galat).toMatch(/^[0-9a-f-]{36}$/);
  });
  it("a resend with the same key replays the stored answer", async () => {
    const d = { aksi: "simpan_pelanggan", toko: CV, kunci: kunciBaru(), muatan: pelanggan("FC-4") };
    const a = await panggil(d);
    expect(await panggil(d)).toEqual({ ...a, ulangan: true });
  });
});

describe("READ COMMITTED whatever the database default", () => {
  it("runs the routine at read committed under default_transaction_isolation = repeatable read", async () => {
    await k.query(`ALTER DATABASE ${k.escapeIdentifier(db.nama)} SET default_transaction_isolation = 'repeatable read'`);
    const pool = buatPoolLokal(urlFungsi, 3);
    try {
      const lihat: string[] = [];
      const mata: KolamPg = {
        connect: async () => {
          const c = await pool.connect();
          const asli = c.query.bind(c) as (...a: unknown[]) => Promise<pg.QueryResult>;
          (c as unknown as { query: unknown }).query = async (...a: unknown[]) => {
            if (String(a[0]).startsWith("SELECT jalankan_aksi")) {
              lihat.push((await asli("SELECT current_setting('transaction_isolation') AS t")).rows[0].t);
            }
            return asli(...a);
          };
          return c;
        },
      };
      // a fresh connection really defaults to repeatable read
      expect((await pool.query("SHOW default_transaction_isolation")).rows[0].default_transaction_isolation).toBe("repeatable read");
      // two session openings at once in one store: under repeatable read the waiting one would fail with
      // 40001 (4.2); at read committed one wins and the other is refused, and nothing throws
      const [a, b] = await Promise.all([
        panggil({ aksi: "buka_sesi_kas", toko: CV, kunci: kunciBaru(), muatan: { versi: 1, modal_awal: 300000 } }, ANGGOTA(KASIR), mata),
        panggil({ aksi: "buka_sesi_kas", toko: CV, kunci: kunciBaru(), muatan: { versi: 1, modal_awal: 300000 } }, ANGGOTA(SENIOR), mata),
      ]);
      expect(lihat).toEqual(["read committed", "read committed"]);
      expect([a.kode, b.kode].sort()).toEqual(["OK", "SESI_SUDAH_DIBUKA"]);
    } finally {
      await pool.end();
      await k.query(`ALTER DATABASE ${k.escapeIdentifier(db.nama)} RESET default_transaction_isolation`);
    }
  });
});

describe("pg errors and types", () => {
  const palsu = (kode: string, catat: string[] = []): KolamPg => ({
    connect: async () => ({
      query: async (sql: string) => {
        catat.push(sql);
        if (sql.startsWith("SELECT jalankan_aksi")) throw Object.assign(new Error("boom"), { code: kode });
        return { rows: [] };
      },
      release: () => {},
    }) as unknown as pg.PoolClient,
  });
  it.each([["40001", "unavailable"], ["40P01", "unavailable"], ["57014", "unavailable"], ["08006", "unavailable"],
    ["ECONNRESET", "unavailable"], ["XX000", "internal"], ["42501", "internal"]])(
    "%s -> rollback and HttpsError %s GALAT_SISTEM; the log holds the code, never the payload", async (kode, jenis) => {
      const catat: string[] = [];
      const log = vi.spyOn(logger, "error").mockImplementation(() => {});
      try {
        await expect(panggil({ aksi: "simpan_pelanggan", toko: CV, kunci: kunciBaru(), muatan: pelanggan("RAHASIA-MUATAN") }, ANGGOTA(KASIR),
          palsu(kode, catat))).rejects.toMatchObject({ code: jenis, message: "GALAT_SISTEM" });
        expect(catat).toEqual(["BEGIN ISOLATION LEVEL READ COMMITTED", expect.stringMatching(/^SELECT jalankan_aksi/), "ROLLBACK"]);
        const semua = JSON.stringify(log.mock.calls);
        expect(semua).toContain(kode);
        expect(semua).not.toContain("RAHASIA-MUATAN");
      } finally {
        log.mockRestore();
      }
    });
  it("no connection -> unavailable", async () => {
    const log = vi.spyOn(logger, "error").mockImplementation(() => {});
    try {
      await expect(panggil({ aksi: "simpan_pelanggan", toko: CV, kunci: kunciBaru(), muatan: {} }, ANGGOTA(KASIR),
        { connect: async () => { throw Object.assign(new Error("refused"), { code: "ECONNREFUSED" }); } }))
        .rejects.toMatchObject({ code: "unavailable", message: "GALAT_SISTEM" });
    } finally {
      log.mockRestore();
    }
  });
  it("ambilPool uses POS_PG_URL; a date comes back as text, bigint and numeric as strings", async () => {
    const lama = process.env.POS_PG_URL;
    process.env.POS_PG_URL = urlFungsi;
    try {
      const pool = ambilPool() as pg.Pool;
      expect(ambilPool()).toBe(pool);
      const r = await pool.query("SELECT '2027-01-05'::date AS d, 9007199254740993::bigint AS b, 12.50::numeric AS n");
      expect(r.rows[0]).toEqual({ d: "2027-01-05", b: "9007199254740993", n: "12.50" });
      await pool.end();
    } finally {
      if (lama === undefined) delete process.env.POS_PG_URL;
      else process.env.POS_PG_URL = lama;
    }
  });
});
