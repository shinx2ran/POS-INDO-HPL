// The small helpers of 0010_dasar.sql added with the tables-and-rules build (spec 4.2, 4.3, 4.1):
// _kode_dari_sqlstate, _jsonb_aman, _muatan_stub, _m_uuid_aman, _iso. (_nama_kunci: cek.test.ts.)
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type DbUji, siapkanDbUji } from "./hitung-bantu.ts";

let db: DbUji;
beforeAll(async () => {
  db = await siapkanDbUji("dasar");
});
afterAll(async () => {
  await db?.tutup();
});
const satu = async (sql: string, param: unknown[] = []) => (await db.klien.query(sql, param)).rows[0].h;

describe("_kode_dari_sqlstate: SQLSTATE -> Appendix A code (4.2)", () => {
  it.each([
    ["23505", "BENTROK_DATA"], ["23503", "BENTROK_DATA"],
    ["22P02", "MUATAN_TIDAK_VALID"], ["22003", "MUATAN_TIDAK_VALID"], ["22023", "MUATAN_TIDAK_VALID"],
    ["22007", "MUATAN_TIDAK_VALID"], ["22008", "MUATAN_TIDAK_VALID"], ["2202E", "MUATAN_TIDAK_VALID"],
    ["42804", "MUATAN_TIDAK_VALID"],
    ["PT422", "ATURAN_DILANGGAR"], // every guard code and every ATURAN:<tabel>:<aturan>
    ["55P03", "SIBUK"],
    ["XX000", "GALAT_SISTEM"], ["42501", "GALAT_SISTEM"], ["PT400", "GALAT_SISTEM"], [null, "GALAT_SISTEM"],
  ])("%s -> %s", async (s, kode) => {
    expect(await satu("SELECT _kode_dari_sqlstate($1) AS h", [s])).toBe(kode);
  });
  it("every code it returns is in pesan_kode (Appendix A)", async () => {
    for (const kode of ["BENTROK_DATA", "MUATAN_TIDAK_VALID", "ATURAN_DILANGGAR", "SIBUK", "GALAT_SISTEM"]) {
      expect(await satu("SELECT pesan_kode($1) AS h", [kode])).not.toBe(kode);
      expect(await satu("SELECT pesan_kode($1) AS h", [kode])).not.toBeNull();
    }
  });
  it.each([
    ["TULIS_LANGSUNG_DITOLAK", "Tulis langsung ke tabel ditolak"],
    ["HANYA_TAMBAH", "Data ini hanya boleh ditambah"],
    ["HAPUS_DITOLAK", "Data tidak boleh dihapus"],
    ["KOLOM_TIDAK_BOLEH_DIUBAH", "Kolom ini tidak boleh diubah"],
    ["TRUNCATE_DITOLAK", "Pengosongan tabel ditolak"],
  ])("the guard code %s has its Appendix A message in pesan_kode", async (kode, pesan) => {
    expect(await satu("SELECT pesan_kode($1) AS h", [kode])).toBe(pesan);
  });
  it("every guard code raised in 0030_penjaga.sql has a message", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const { AKAR } = await import("../../tools/lib/koneksi.mjs");
    const teks = fs.readFileSync(path.join(AKAR, "db", "migrations", "0030_penjaga.sql"), "utf8");
    const kode = [...new Set([...teks.matchAll(/RAISE EXCEPTION '([A-Z_]+):/g)].map((m) => m[1]))].sort();
    expect(kode).toEqual(["HANYA_TAMBAH", "HAPUS_DITOLAK", "KOLOM_TIDAK_BOLEH_DIUBAH", "TRUNCATE_DITOLAK", "TULIS_LANGSUNG_DITOLAK"]);
    for (const k of kode) expect(await satu("SELECT pesan_kode($1) AS h", [k])).not.toBeNull();
  });
});

describe("_jsonb_aman never raises", () => {
  it.each([
    [null, null], ["", null], ['{"a":1}', { a: 1 }], ["[1,2]", [1, 2]], ["7", 7], ["bukan json", { teks: "bukan json" }],
    ['{"a":', { teks: '{"a":' }],
  ])("%j -> %j", async (masuk, keluar) => {
    expect(await satu("SELECT _jsonb_aman($1) AS h", [masuk])).toEqual(keluar);
  });
});

describe("_muatan_stub keeps only size and hash", () => {
  it("of an object", async () => {
    const r = await satu("SELECT _muatan_stub($1::jsonb) AS h", [JSON.stringify({ pin: "1234" })]);
    const teks = '{"pin": "1234"}'; // jsonb's own text form
    const { createHash } = await import("node:crypto");
    expect(r).toEqual({ dibuang: true, ukuran: Buffer.byteLength(teks), sha256: createHash("sha256").update(teks).digest("hex") });
  });
  it("of NULL", async () => {
    const r = await satu("SELECT _muatan_stub(NULL) AS h");
    expect(r).toEqual({ dibuang: true, ukuran: 0, sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855" });
  });
});

describe("_m_uuid_aman: a uuid or NULL, never an error", () => {
  const U = "0f8fad5b-d9cb-469f-a165-70867728950e";
  it.each([
    [{ k: U }, U], [{ k: U.replace(/-/g, "") }, U], [{ k: U.toUpperCase() }, U],
    [{ k: "bukan-uuid" }, null], [{ k: 12 }, null], [{ k: null }, null], [{}, null], [[U], null], [null, null],
    [{ k: `${U}x` }, null],
  ])("%j -> %s", async (o, hasil) => {
    expect(await satu("SELECT _m_uuid_aman($1::jsonb, 'k') AS h", [o === null ? null : JSON.stringify(o)])).toBe(hasil);
  });
});

describe("_iso writes instants in UTC whatever the session TimeZone", () => {
  it.each(["UTC", "Asia/Jakarta", "America/New_York"])("TimeZone %s", async (zona) => {
    await db.klien.query(`SET TimeZone = '${zona}'`);
    expect(await satu("SELECT _iso('2027-01-05 10:00:00.123+07'::timestamptz) AS h")).toBe("2027-01-05T03:00:00.123Z");
    expect(await satu("SELECT _iso(NULL) AS h")).toBe(null);
    await db.klien.query("RESET TimeZone");
  });
});
