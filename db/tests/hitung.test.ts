// The 9 brief fixtures (brief section 7, spec 10.1) through the SQL twins of 0010_dasar.sql and
// 0100_hitung.sql. Fixtures 7–9 have no SQL twin yet (spec 12.2 #13: TS only); they are checked here
// through bagi_bulat with the same formulas, so the integer rule is proven on both sides.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { KASUS_NOTA_TETAP, KASUS_PEMBELIAN_TETAP } from "../../packages/hitung/test/kasus-tetap.ts";
import { type DbUji, jalankan, siapkanDbUji } from "./hitung-bantu.ts";

const CORETAX = { pkp: true, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 1200, dpp_pembilang: 11, dpp_penyebut: 12 };
const BRIEF = { ...CORETAX, aturan_pembulatan: "urutan_brief" };
const URUTAN = [["urutan_coretax", CORETAX], ["urutan_brief", BRIEF]] as const;

let db: DbUji;
beforeAll(async () => {
  db = await siapkanDbUji("hitung");
});
afterAll(async () => {
  await db?.tutup();
});

async function pecah(t: number, pajak: object) {
  const r = await db.klien.query("SELECT pecah_ppn($1, $2::jsonb) AS h", [t, JSON.stringify(pajak)]);
  return r.rows[0].h as { harga_jual: number; dpp_nilai_lain: number; ppn: number; pembulatan: number };
}
async function satu(sql: string, param: unknown[] = []): Promise<unknown> {
  return (await db.klien.query(sql, param)).rows[0].h;
}

describe("SQL: fixtures 1, 2, 3, 6 and Rp 5,000 through pecah_ppn", () => {
  it.each(URUTAN)("fixture 1 (%s): 4,820,000 -> 4,342,342 / 3,980,480 / 477,658 / 0", async (_n, p) => {
    expect(await pecah(4_820_000, p)).toEqual({ harga_jual: 4_342_342, dpp_nilai_lain: 3_980_480, ppn: 477_658, pembulatan: 0 });
  });
  it.each(URUTAN)("fixture 2 (%s): 295,811 − 246,261 = 49,550; refund 500,000 from the two notas' totals", async (_n, p) => {
    const a = await pecah(2_985_000, p);
    const b = await pecah(2_485_000, p);
    expect([a.ppn, b.ppn, a.ppn - b.ppn]).toEqual([295_811, 246_261, 49_550]);
    const nota = async (harga: number) => (await satu("SELECT hitung_nota($1::jsonb) AS h", [JSON.stringify({
      pajak: { ...p, dasar_ppn_faktur: "per_baris", dasar_ppn_eceran: "total" }, jenis_nota: "eceran",
      baris: [{ qty: "1", harga_satuan: harga }], diskon: 0, ongkir: 0 })])) as { total: number; ppn: number };
    const lama = await nota(2_985_000);
    const baru = await nota(2_485_000);
    expect([lama.ppn - baru.ppn, lama.total - baru.total]).toEqual([49_550, 500_000]);
  });
  it.each(URUTAN)("fixture 3 (%s): 596,000 -> PPN 59,063, HJ 536,937", async (_n, p) => {
    expect(await pecah(596_000, p)).toMatchObject({ ppn: 59_063, harga_jual: 536_937 });
  });
  it.each(URUTAN)("fixture 6 (%s): HJ(270,000) 243,243; margin bb(23,540·1000, 243,243) = 97", async (_n, p) => {
    const s = await pecah(270_000, p);
    expect(s.harga_jual).toBe(243_243);
    expect(Number(await satu("SELECT bagi_bulat(($1::numeric - 219703) * 1000, $1) AS h", [s.harga_jual]))).toBe(97);
  });
  it("Rp 5,000: Coretax PPN 496 P −1; brief PPN 495 P 0", async () => {
    expect(await pecah(5000, CORETAX)).toEqual({ harga_jual: 4505, dpp_nilai_lain: 4130, ppn: 496, pembulatan: -1 });
    expect(await pecah(5000, BRIEF)).toEqual({ harga_jual: 4505, dpp_nilai_lain: 4130, ppn: 495, pembulatan: 0 });
  });
});

describe("SQL: fixtures 4 and 5 through hitung_pembelian, bagi_proporsional, bagi_bulat", () => {
  // The modal is derived from what the functions return (review finding): biaya_satuan from
  // hitung_pembelian, shares from bagi_proporsional over qty_dasar × volume_m3, ongkir_satuan =
  // bagi_bulat(bagian·1000, qty_milli_dasar); modal = biaya_satuan + ongkir_satuan; fixture 5 from it.
  const SQL_MODAL = `
    WITH p AS (SELECT hitung_pembelian($1::jsonb) AS h),
    l AS (SELECT i, (x->>'biaya_satuan')::numeric AS biaya, (x->>'qty_dasar')::numeric AS qd, v
          FROM p, jsonb_array_elements(p.h->'baris') WITH ORDINALITY e(x, i)
          JOIN unnest($2::numeric[]) WITH ORDINALITY u(v, j) ON j = i),
    o AS (SELECT bagi_proporsional(bagi_bulat(6995::numeric * 700000, 1000)::bigint + 25000,
                                   array_agg(qd * v ORDER BY i)) AS g FROM l)
    SELECT jsonb_build_object(
      'pembelian', (SELECT h FROM p),
      'ongkos', bagi_bulat(6995::numeric * 700000, 1000) + 25000,
      'bagian', (SELECT g FROM o),
      'ongkir_satuan', (SELECT jsonb_agg(bagi_bulat(o.g[i]::numeric * 1000, qd * 1000) ORDER BY i) FROM l, o),
      'modal', (SELECT jsonb_agg(biaya + bagi_bulat(o.g[i]::numeric * 1000, qd * 1000) ORDER BY i) FROM l, o)) AS h`;
  type Modal = { pembelian: { harga_jual: number; ppn: number; pembulatan_nilai: number; baris: { biaya_satuan: number }[] }; ongkos: number; bagian: number[]; ongkir_satuan: number[]; modal: number[] };
  const fikstur4 = (pajak: object) => JSON.stringify({
    pajak, supplier_pkp: true, harga_termasuk_ppn: true,
    baris: [{ qty: "80", isi: "1", harga_satuan: 209_000 }, { qty: "100", isi: "1", harga_satuan: 181_000 }],
  });
  it.each(URUTAN)("fixture 4 (%s): purchase lines, totals, freight shares, per sheet, modal", async (_n, pajak) => {
    const r = (await satu(SQL_MODAL, [fikstur4(pajak), [0.04465, 0.03423]])) as Modal;
    expect([r.pembelian.harga_jual, r.pembelian.ppn, r.pembelian.pembulatan_nilai]).toEqual([31_369_369, 3_450_631, 29]);
    expect(Number(await satu("SELECT bagi_bulat(34820000::numeric * 100, 111) AS h"))).toBe(r.pembelian.harga_jual);
    expect(r.pembelian.baris.map((b) => b.biaya_satuan)).toEqual([188_288, 163_063]);
    expect(r.ongkos).toBe(4_921_500);
    expect(r.bagian).toEqual([2_513_167, 2_408_333]);
    expect(r.ongkir_satuan).toEqual([31_415, 24_083]);
    expect(r.modal).toEqual([219_703, 187_146]);
  });
  it("fixture 5: 753,153 / 82,847; stock out 4 × modal = 878,812; freight part 125,659", async () => {
    const r = (await satu(SQL_MODAL, [fikstur4(CORETAX), [0.04465, 0.03423]])) as Modal;
    const sebelumPpn = Number(await satu("SELECT bagi_bulat(836000::numeric * 100, 111) AS h"));
    expect([sebelumPpn, 836_000 - sebelumPpn]).toEqual([753_153, 82_847]);
    const keluar = Number(await satu("SELECT 4 * $1::numeric AS h", [r.modal[0]]));
    expect([keluar, keluar - sebelumPpn]).toEqual([878_812, 125_659]);
  });
});

describe("SQL: fixed expected values (independent model; same table as the TS tests)", () => {
  it.each(KASUS_NOTA_TETAP)("hitung_nota: %s", async (_n, masukan, hasil) => {
    expect(await satu("SELECT hitung_nota($1::jsonb) AS h", [JSON.stringify(masukan)])).toEqual(hasil);
  });
  it.each(KASUS_PEMBELIAN_TETAP)("hitung_pembelian: %s", async (_n, masukan, hasil) => {
    expect(await satu("SELECT hitung_pembelian($1::jsonb) AS h", [JSON.stringify(masukan)])).toEqual(hasil);
  });
});

describe("SQL: fixtures 7, 8, 9 (formulas through bagi_bulat; no SQL twin yet, 12.2 #13)", () => {
  it.each([
    [1_160_000, 250, 1_189_744, 29_744],
    [240_000, 300, 247_423, 7_423],
    [600_000, 250, 615_385, 15_385],
  ])("fixture 7: gross-up(%i, %i bp) = %i / %i", async (d, bp, bruto, pph) => {
    const b = Number(await satu("SELECT bagi_bulat($1::numeric * 10000, 10000 - $2::numeric) AS h", [d, bp]));
    expect([b, b - d]).toEqual([bruto, pph]);
  });
  it("fixture 8: 19,250,000 + 44,913,000 − 33,000 = 64,130,000; payable 17,380,000", async () => {
    const r = (await db.klien.query("SELECT sum(x) AS k, sum(x) - 46750000 AS t FROM unnest(ARRAY[19250000, 44913000, -33000]::bigint[]) x")).rows[0];
    expect([Number(r.k), Number(r.t)]).toEqual([64_130_000, 17_380_000]);
  });
  it("fixture 9: share 651,428,571; 71,657,143 + 65,685,714 = 137,342,857", async () => {
    const r = (await db.klien.query(`SELECT b, bagi_bulat(b * 11, 100) AS pf, 950000000 - b AS s, bagi_bulat((950000000 - b) * 22, 100) AS ps
      FROM (SELECT bagi_bulat(950000000::numeric * 4800000000, 7000000000) AS b) q`)).rows[0];
    expect([r.b, r.pf, r.s, r.ps].map(Number)).toEqual([651_428_571, 71_657_143, 298_571_429, 65_685_714]);
    expect(Number(r.pf) + Number(r.ps)).toBe(137_342_857);
  });
});

describe("SQL: bagi_bulat (3.2, 10.1 bulat)", () => {
  it("−5/10 → −1, −15/10 → −2, −25/10 → −3, −5/2 → −3, 5/10 → 1", async () => {
    const r = (await db.klien.query("SELECT bagi_bulat(-5, 10) a, bagi_bulat(-15, 10) b, bagi_bulat(-25, 10) c, bagi_bulat(-5, 2) d, bagi_bulat(5, 10) e")).rows[0];
    expect([r.a, r.b, r.c, r.d, r.e].map(Number)).toEqual([-1, -2, -3, -3, 1]);
  });
  it("b <= 0 or a non-integer argument raises PT422", async () => {
    for (const [a, b] of [[1, 0], [1, -2], [1.5, 2], [3, 2.5]]) {
      const h = await jalankan(db.klien, "SELECT bagi_bulat($1, $2) AS h", [a, b]);
      expect(h.ok).toBe(false);
      expect(h.kode).toMatch(/^PT422:BAGI_BULAT_TIDAK_VALID/);
    }
  });
  it("NaN and ±Infinity raise PT422 (review finding: they passed `a <> trunc(a)`); NULL gives NULL (STRICT, documented)", async () => {
    for (const [a, b] of [["NaN", "5"], ["5", "NaN"], ["Infinity", "5"], ["-Infinity", "5"], ["5", "Infinity"], ["5", "-Infinity"], ["NaN", "NaN"]]) {
      const h = await jalankan(db.klien, "SELECT bagi_bulat($1::numeric, $2::numeric) AS h", [a, b]);
      expect(h.ok, `${a}, ${b}`).toBe(false);
      expect(h.kode).toMatch(/^PT422:BAGI_BULAT_TIDAK_VALID/);
    }
    // A NaN in a numeric column (the @view case) raises instead of spreading.
    const kolom = await jalankan(db.klien, "SELECT bagi_bulat(x, 1000) AS h FROM (VALUES (1500::numeric), ('NaN'::numeric)) v(x)", []);
    expect(kolom.kode).toMatch(/^PT422:BAGI_BULAT_TIDAK_VALID/);
    expect((await jalankan(db.klien, "SELECT bagi_bulat(NULL::numeric, 5) AS h", [])).nilai).toBeNull();
    expect((await jalankan(db.klien, "SELECT bagi_bulat(5, NULL::numeric) AS h", [])).nilai).toBeNull();
  });
  it("functions are IMMUTABLE (Appendix B pure) and _tolak raises PT400 with the Appendix A message", async () => {
    const r = await db.klien.query(`SELECT proname, provolatile FROM pg_proc WHERE proname IN
      ('bagi_bulat','pecah_ppn','bagi_proporsional','hitung_nota','hitung_pembelian','tanggal_wib','pesan_kode') ORDER BY 1`);
    expect(r.rows.map((x) => `${x.proname}:${x.provolatile}`)).toEqual([
      "bagi_bulat:i", "bagi_proporsional:i", "hitung_nota:i", "hitung_pembelian:i", "pecah_ppn:i", "pesan_kode:i", "tanggal_wib:i",
    ]);
    try {
      await db.klien.query("SELECT _tolak('PECAHAN_NEGATIF', '{\"no_baris\": 1}')");
      expect.unreachable();
    } catch (e) {
      const g = e as { code: string; message: string; detail: string; hint: string };
      expect([g.code, g.message, g.detail, JSON.parse(g.hint)]).toEqual(["PT400", "PECAHAN_NEGATIF", "Pajak per baris jadi negatif, pisahkan nota ini", { no_baris: 1 }]);
    }
  });
});
