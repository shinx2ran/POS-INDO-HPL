// Function rights (spec 4.1 "Privileges", 10.2 acl.test.ts): the writer executes only its allowlist,
// route C's login only jalankan_aksi (and gets jalur C), a login with no grants nothing, PUBLIC nothing.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type DbUji, PERAN_PENULIS_UJI } from "./hitung-bantu.ts";
import { CV, KASIR, PEMILIK, aksi, isiUji, kunciBaru } from "./isi-uji.ts";
import { LOGIN_FUNGSI_UJI, PERAN_FUNGSI } from "./siapkan-global.ts";

let db: DbUji;
let k: pg.Client;
let penulis: pg.Client;
beforeAll(async () => {
  db = await isiUji("acl");
  k = db.klien;
  penulis = await db.bukaSebagai(PERAN_PENULIS_UJI);
});
afterAll(async () => {
  await db?.tutup();
});

const IZIN_PENULIS = ["jalankan_aksi", "jalankan_aksi_server", "tanggal_wib", "bagi_bulat", "_saldo_tempo", "_iso",
  "_sisa_utang", "_sisa_terbuka", "_stok_pada", "_biaya_terakhir", "_baris_hitung_berlaku", "_nilai_fifo_pratinjau",
  "_status_opname", "_kredit_ppn_efektif", "_selisih_faktur", "_saldo_kas", "_diterima_po_baris", "_status_po", "_status_slip", "_saldo_komisi",
  "_komisi_dibayar_nota"];

async function fungsiKita(): Promise<{ sig: string; proname: string; oid: number }[]> {
  const r = await k.query(`SELECT p.oid::int AS oid, p.oid::regprocedure::text AS sig, p.proname FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
    ORDER BY 2`);
  return r.rows;
}

/** "<sqlstate>" of a statement, "OK" when it runs (always rolled back). */
async function coba(klien: pg.Client, sql: string, param: unknown[] = []): Promise<string> {
  await klien.query("BEGIN");
  try {
    await klien.query(sql, param);
    return "OK";
  } catch (e) {
    return (e as { code: string }).code;
  } finally {
    await klien.query("ROLLBACK");
  }
}

const JUMLAH_SEMUA = `SELECT string_agg(format('%s=%s', c.relname, (xpath('/row/n/text()',
  query_to_xml(format('SELECT count(*) AS n FROM %I', c.relname), false, true, '')))[1]::text), ',' ORDER BY c.relname) AS h
  FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'`;

describe("the writer (pos_penulis_uji, standing in for firebasewriter_posdb_public)", () => {
  it("holds EXECUTE on exactly the allowlist", async () => {
    const r = await k.query(`SELECT p.proname FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
      AND has_function_privilege($1, p.oid, 'EXECUTE')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')`,
    [PERAN_PENULIS_UJI]);
    for (const x of r.rows) expect(IZIN_PENULIS).toContain(x.proname);
  });
  it.each([
    ["jalankan_aksi_pipa", "SELECT jalankan_aksi_pipa('simpan_toko', $1, $2, $3, '{\"versi\":1}')", [PEMILIK, CV, kunciBaru()]],
    ["_jalankan_aksi_pada", "SELECT _jalankan_aksi_pada(now(), 'simpan_toko', $1, $2, $3, '{\"versi\":1}')", [PEMILIK, CV, kunciBaru()]],
    ["_proses_aksi", "SELECT _proses_aksi(gen_random_uuid(), now(), 'T', 'simpan_toko', $1, $2, $3, '{\"versi\":1}')", [PEMILIK, CV, kunciBaru()]],
    ["_jalankan", "SELECT _jalankan(now(), 'T', 'simpan_toko', $1, $2, $3, '{\"versi\":1}')", [PEMILIK, CV, kunciBaru()]],
    ["_aksi_simpan_toko", "SELECT _aksi_simpan_toko('{}', '{}')", []],
    ["_aksi_simpan_pin", "SELECT _aksi_simpan_pin('{}', '{}')", []],
    ["simpan_toko (entry)", "SELECT simpan_toko($1, $2, $3, '{\"versi\":1}')", [PEMILIK, CV, kunciBaru()]],
    ["simpan_pin (entry)", "SELECT simpan_pin($1, $2, $3, '{\"versi\":1}')", [KASIR, CV, kunciBaru()]],
    ["pasang_awal", "SELECT pasang_awal('x', 'X', '[]')", []],
    ["periksa_aturan", "SELECT periksa_aturan('lokal')", []],
    ["_cek_pemanggil", "SELECT _cek_pemanggil('{}')", []],
    ["_audit", "SELECT _audit('{}', NULL, 't', 'r', NULL, NULL)", []],
    ["_tolak", "SELECT _tolak('X')", []],
  ])("may not execute %s (42501)", async (_n, sql, param) => {
    expect(await coba(penulis, sql, param)).toBe("42501");
  });
  it("every other function of ours, called with NULL arguments, is refused 42501", async () => {
    const r = await k.query(`SELECT p.proname, p.oid::regprocedure::text AS sig,
        format('SELECT %I(%s)', p.proname, coalesce((SELECT string_agg(format('NULL::%s', t::regtype), ', ' ORDER BY i)
          FROM unnest(p.proargtypes::oid[]) WITH ORDINALITY AS a(t, i)), '')) AS panggil
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
       -- a STRICT function called with NULLs is folded to NULL at plan time, before any privilege check;
       -- those are covered by the has_function_privilege test above
       AND NOT p.proisstrict
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
      ORDER BY 2`);
    const lain = r.rows.filter((x) => !IZIN_PENULIS.includes(x.proname));
    expect(lain.length).toBeGreaterThan(100);
    const salah: string[] = [];
    for (const x of lain) {
      const hasil = await coba(penulis, x.panggil);
      if (hasil !== "42501") salah.push(`${x.sig}: ${hasil}`);
    }
    expect(salah).toEqual([]);
  });
  it("the allowlisted helpers run as the writer and write nothing", async () => {
    const sebelum = (await k.query(JUMLAH_SEMUA)).rows[0].h;
    const r = await penulis.query(`SELECT tanggal_wib('2027-01-05T17:30:00Z') AS t, bagi_bulat(7, 2) AS b,
      _iso('2027-01-05T03:00:00Z') AS i, (SELECT row_to_json(s) FROM _saldo_tempo($1, $2, '2027-01-05') s) AS s`,
    [CV, "00000000-0000-0000-0000-000000000001"]);
    expect(r.rows[0]).toMatchObject({ b: "4", i: "2027-01-05T03:00:00.000Z" });
    expect((await k.query(JUMLAH_SEMUA)).rows[0].h).toBe(sebelum);
  });
  it("jalankan_aksi runs as the writer (route A)", async () => {
    const kunci = kunciBaru();
    expect((await aksi(penulis, PEMILIK, CV, "simpan_toko", { versi: 1 }, { kunci })).ok).toBe(true);
    expect((await k.query("SELECT jalur FROM permintaan_aksi WHERE kunci = $1", [kunci])).rows[0].jalur).toBe("A");
  });
});

describe("route C's login (a member of pos_peran_fungsi)", () => {
  let c: pg.Client;
  beforeAll(async () => {
    c = await db.bukaSebagai("postgres");
    await c.query(`SET SESSION AUTHORIZATION ${LOGIN_FUNGSI_UJI}`);
  });
  it("executes jalankan_aksi, and its jalur is C", async () => {
    const kunci = kunciBaru();
    const r = await c.query("SELECT jalankan_aksi('simpan_toko', $1, $2, $3, '{\"versi\":1}') AS j", [PEMILIK, CV, kunci]);
    expect(r.rows[0].j.ok).toBe(true);
    expect((await k.query("SELECT jalur FROM permintaan_aksi WHERE kunci = $1", [kunci])).rows[0].jalur).toBe("C");
  });
  it("executes nothing else, and reads or writes no table", async () => {
    const r = await k.query(`SELECT p.oid::regprocedure::text AS sig FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
      AND has_function_privilege($1, p.oid, 'EXECUTE')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')`,
    [LOGIN_FUNGSI_UJI]);
    expect(r.rows.map((x) => x.sig)).toEqual(["jalankan_aksi(text,text,uuid,uuid,jsonb)"]);
    for (const sql of ["SELECT jalankan_aksi_server('simpan_toko', 'x', NULL, NULL, '{}')", "SELECT tanggal_wib(now())",
      "SELECT count(*) FROM toko", "SELECT count(*) FROM rahasia_pengguna",
      "INSERT INTO permintaan_aksi (id) VALUES (gen_random_uuid())"]) {
      expect([sql, await coba(c, sql)]).toEqual([sql, "42501"]);
    }
  });
});

describe("a CREATEROLE login that created the group role (Cloud SQL's setup login) is not route C", () => {
  it("PostgreSQL 16 makes it an implicit admin-only member: 'MEMBER' counts that, 'USAGE' does not, and its jalur is A", async () => {
    const su = await db.bukaSebagai("postgres");
    try {
      await su.query("BEGIN");
      await su.query("CREATE ROLE pos_pembuat_peran_uji LOGIN CREATEROLE");
      // what CREATE ROLE does for a non-superuser CREATEROLE login, shown on a scratch group role
      await su.query("SET SESSION AUTHORIZATION pos_pembuat_peran_uji");
      await su.query("CREATE ROLE pos_grup_coba_uji NOLOGIN");
      await su.query("RESET SESSION AUTHORIZATION");
      const r = await su.query(`SELECT pg_has_role('pos_pembuat_peran_uji', 'pos_grup_coba_uji', 'MEMBER') AS m,
        pg_has_role('pos_pembuat_peran_uji', 'pos_grup_coba_uji', 'USAGE') AS u`);
      expect(r.rows[0]).toEqual({ m: true, u: false });
      // the same admin-only membership of pos_peran_fungsi, and the right to call jalankan_aksi
      await su.query(`GRANT ${PERAN_FUNGSI} TO pos_pembuat_peran_uji WITH ADMIN TRUE, INHERIT FALSE, SET FALSE`);
      await su.query("GRANT EXECUTE ON FUNCTION jalankan_aksi(text, text, uuid, uuid, jsonb) TO pos_pembuat_peran_uji");
      await su.query("SET SESSION AUTHORIZATION pos_pembuat_peran_uji");
      const kunci = kunciBaru();
      const j = await su.query("SELECT jalankan_aksi('simpan_toko', $1, $2, $3, '{\"versi\":1}') AS j", [PEMILIK, CV, kunci]);
      expect(j.rows[0].j.ok).toBe(true);
      await su.query("RESET SESSION AUTHORIZATION");
      expect((await su.query("SELECT jalur FROM permintaan_aksi WHERE kunci = $1", [kunci])).rows[0].jalur).toBe("A");
    } finally {
      await su.query("ROLLBACK");
      await su.end();
    }
  });
});

describe("a login with no grants, and PUBLIC", () => {
  it("a fresh login executes nothing of ours", async () => {
    const su = await db.bukaSebagai("postgres");
    await su.query("BEGIN");
    try {
      await su.query("CREATE ROLE pos_kosong_uji LOGIN");
      const r = await su.query(`SELECT count(*)::int AS n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
        AND has_function_privilege('pos_kosong_uji', p.oid, 'EXECUTE')
        AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')`);
      expect(r.rows[0].n).toBe(0);
    } finally {
      await su.query("ROLLBACK");
    }
  });
  it("PUBLIC executes no function of ours", async () => {
    const semua = await fungsiKita();
    expect(semua.length).toBeGreaterThan(130);
    const r = await k.query(`SELECT p.oid::regprocedure::text AS sig FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
      AND has_function_privilege('public', p.oid, 'EXECUTE')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')`);
    expect(r.rows).toEqual([]);
  });
  it("periksa_aturan('produksi') fails on a database where db/latihan was applied", async () => {
    const r = await k.query("SELECT periksa_aturan('produksi') AS h");
    expect(r.rows[0].h).toEqual({ ok: false, hilang: ["lingkungan:produksi:_jalankan_aksi_pada"] });
  });
});
