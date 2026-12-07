// The payload readers (spec 4.3, 10.2 harness): each with a value, an explicit JSON null, a wrong JSON
// type and a missing key. The same results are required on PG 16 and PG 18 (CI runs both).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type DbUji, jalankan, siapkanDbUji } from "./hitung-bantu.ts";

let db: DbUji;
beforeAll(async () => {
  db = await siapkanDbUji("pembaca");
});
afterAll(async () => {
  await db?.tutup();
});

const TOLAK = { ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "x" } };
async function baca(panggil: string, muatan: unknown) {
  return jalankan(db.klien, `SELECT ${panggil} AS h`, [JSON.stringify(muatan)]);
}

describe.each([
  // [reader call (o = $1), a good value, what it reads, a wrong JSON type]
  ["_m_uuid($1::jsonb, 'k', %s, 'x')", "00000000-0000-0000-0000-000000000001", "00000000-0000-0000-0000-000000000001", 1],
  ["_m_uang($1::jsonb, 'k', %s, 'x')", 1500, "1500", "1500"],
  ["_m_int($1::jsonb, 'k', %s, 'x', 0, 10)", 7, 7, true],
  ["_m_teks($1::jsonb, 'k', %s, 'x', 10)", "  abc  ", "abc", 5],
  ["_m_pilihan($1::jsonb, 'k', %s, 'x', '{a,b}')", "b", "b", ["b"]],
  ["_m_tanggal($1::jsonb, 'k', %s, 'x')", "2027-01-05", "2027-01-05", 20270105],
  ["_m_desimal($1::jsonb, 'k', %s, 'x', 2, 0, 100)", "12,5", "12.50", true],
] as const)("%s", (panggil, nilai, hasil, salahJenis) => {
  const wajib = panggil.replace("%s", "true");
  const pilihan = panggil.replace("%s", "false");
  it("reads a good value", async () => {
    const r = await baca(wajib, { k: nilai });
    expect(r.ok).toBe(true);
    expect(r.nilai instanceof Date ? r.nilai.toISOString().slice(0, 10) : r.nilai).toEqual(hasil);
  });
  it("explicit null and a missing key: refused when required, NULL when optional", async () => {
    expect(await baca(wajib, { k: null })).toEqual(TOLAK);
    expect(await baca(wajib, {})).toEqual(TOLAK);
    expect(await baca(pilihan, { k: null })).toEqual({ ok: true, nilai: null });
    expect(await baca(pilihan, {})).toEqual({ ok: true, nilai: null });
  });
  it("a wrong JSON type is refused, required or not", async () => {
    expect(await baca(wajib, { k: salahJenis })).toEqual(TOLAK);
    expect(await baca(pilihan, { k: salahJenis })).toEqual(TOLAK);
  });
});

describe("bounds and formats", () => {
  it.each([
    ["_m_uang($1::jsonb, 'k', true, 'x')", { k: 1.5 }],
    ["_m_uang($1::jsonb, 'k', true, 'x')", { k: -1 }],
    ["_m_uang($1::jsonb, 'k', true, 'x')", { k: 9000000000001 }],
    ["_m_int($1::jsonb, 'k', true, 'x', 0, 10)", { k: 11 }],
    ["_m_teks($1::jsonb, 'k', true, 'x', 3)", { k: "abcd" }],
    ["_m_teks($1::jsonb, 'k', true, 'x', 3)", { k: "   " }],
    ["_m_pilihan($1::jsonb, 'k', true, 'x', '{a,b}')", { k: "A" }],
    ["_m_tanggal($1::jsonb, 'k', true, 'x')", { k: "2027-02-30" }],
    ["_m_tanggal($1::jsonb, 'k', true, 'x')", { k: "5/1/2027" }],
    ["_m_uuid($1::jsonb, 'k', true, 'x')", { k: "bukan" }],
    ["_m_qty($1::jsonb, 'k', 'x')", { k: 1 }],
    ["_m_qty($1::jsonb, 'k', 'x')", { k: "0" }],
    ["_m_qty($1::jsonb, 'k', 'x')", { k: "1.2345" }],
    ["_m_qty($1::jsonb, 'k', 'x')", { k: null }],
    ["_m_qty($1::jsonb, 'k', 'x')", {}],
    ["_m_desimal($1::jsonb, 'k', true, 'x', 2, 0, 100)", { k: "1.234" }],
    ["_m_desimal($1::jsonb, 'k', true, 'x', 2, 0, 100)", { k: "101" }],
  ])("%s with %j is refused", async (panggil, m) => {
    expect(await baca(panggil, m)).toEqual(TOLAK);
  });
  it("_m_qty reads a string quantity; a 32-hex uuid without dashes is read", async () => {
    expect((await baca("_m_qty($1::jsonb, 'k', 'x')", { k: "12.5" })).nilai).toBe("12.5");
    expect((await baca("_m_uuid($1::jsonb, 'k', true, 'x')", { k: "0000000000000000000000000000000A" })).nilai)
      .toBe("00000000-0000-0000-0000-00000000000a");
  });
  it("_m_bool: absent or null gives the default, a string is refused", async () => {
    expect(await baca("_m_bool($1::jsonb, 'k', 'x', true)", {})).toEqual({ ok: true, nilai: true });
    expect(await baca("_m_bool($1::jsonb, 'k', 'x', false)", { k: null })).toEqual({ ok: true, nilai: false });
    expect(await baca("_m_bool($1::jsonb, 'k', 'x', false)", { k: "true" })).toEqual(TOLAK);
  });
  it("_m_versi: only the number itself", async () => {
    expect((await baca("_m_versi($1::jsonb, 1)", { versi: 1 })).ok).toBe(true);
    for (const v of [{ versi: "1" }, { versi: null }, {}, { versi: 2 }]) {
      expect((await baca("_m_versi($1::jsonb, 1)", v)).kode).toBe("VERSI_MUATAN_TIDAK_DIDUKUNG");
    }
  });
  it("_desimal_teks never raises, and takes Indonesian commas and U+00A0", async () => {
    const r = await db.klien.query(`SELECT _desimal_teks('" 1,25 "'::jsonb, 2, 0, 10) AS a, _desimal_teks('"x"'::jsonb, 2, 0, 10) AS b,
      _desimal_teks('[1]'::jsonb, 2, 0, 10) AS c, _desimal_teks(NULL, 2, 0, 10) AS d`);
    expect(r.rows[0]).toEqual({ a: "1.25", b: null, c: null, d: null });
  });
});

describe("_json_baris (answers)", () => {
  it("instants through _iso whatever the session TimeZone; quantities as strings; money as numbers", async () => {
    await db.klien.query("SET TimeZone = 'Asia/Jakarta'");
    const r = await db.klien.query(`SELECT _json_baris(jsonb_build_object('dibuat_pada', '2027-01-05 10:00:00+07'::timestamptz,
      'isi', 10.000, 'qty_sisa', 2.5, 'harga', 1000, 'nama', 'x')) AS h`);
    await db.klien.query("RESET TimeZone");
    expect(r.rows[0].h).toEqual({ dibuat_pada: "2027-01-05T03:00:00.000Z", isi: "10.000", qty_sisa: "2.5", harga: 1000, nama: "x" });
  });
});
