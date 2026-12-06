// TypeScript (packages/hitung) vs PL/pgSQL (0010_dasar.sql, 0100_hitung.sql): the same inputs must
// give the same outputs and the same refusal codes (spec 3.6, 10.2 hitung-silang.test.ts).
// Every generated input is seeded (mulberry32), so a failure is reproducible.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  GalatHitung,
  bagiBulat,
  bagiProporsional,
  hitungNota,
  hitungPembelian,
  pecahPpn,
  type HasilHitungNota,
  type MasukanHitungNota,
  type MasukanHitungPembelian,
  type PajakNota,
} from "../../packages/hitung/src/index.ts";
import {
  acakInt,
  bobotAcak,
  daftarNotaAcak,
  kasusGalatNota,
  kasusGalatPembelian,
  mulberry32,
  pajakDasar,
  pembelianAcak,
} from "../../packages/hitung/test/acak.ts";
import { type DbUji, jalankan, siapkanDbUji } from "./hitung-bantu.ts";

const UJI_HITUNG = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "packages", "hitung", "test");

let db: DbUji;
beforeAll(async () => {
  db = await siapkanDbUji("hitung_silang");
});
afterAll(async () => {
  await db?.tutup();
});

/** TS result or refusal, in the shape of HasilSql. */
function ts<T>(f: () => T): { ok: boolean; nilai?: T; kode?: string; rincian?: unknown } {
  try {
    return { ok: true, nilai: f() };
  } catch (e) {
    if (e instanceof GalatHitung) return { ok: false, kode: e.kode, rincian: e.rincian ?? null };
    if (e instanceof RangeError) return { ok: false, kode: "RangeError" };
    throw e;
  }
}

/** The settings variants every pecah_ppn comparison runs over (defaults plus odd but valid rows). */
const VARIAN_PAJAK: PajakNota[] = [
  pajakDasar("urutan_coretax"),
  pajakDasar("urutan_brief"),
  pajakDasar("urutan_coretax", false),
  pajakDasar("urutan_brief", false),
  { pkp: true, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 1100, dpp_pembilang: 1, dpp_penyebut: 1 },
  { pkp: true, aturan_pembulatan: "urutan_brief", tarif_ppn_bp: 1100, dpp_pembilang: 1, dpp_penyebut: 1 },
  { pkp: true, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 0, dpp_pembilang: 11, dpp_penyebut: 12 },
  { pkp: true, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 10000, dpp_pembilang: 999, dpp_penyebut: 1000 },
  { pkp: true, aturan_pembulatan: "urutan_brief", tarif_ppn_bp: 777, dpp_pembilang: 7, dpp_penyebut: 13 },
];

describe("bagi_bulat ≡ bagiBulat", () => {
  it("3,000 seeded pairs (signed, up to 9e12·1e5 numerators) and the negative halves", async () => {
    const rng = mulberry32(31);
    const a: string[] = ["-5", "-15", "-25", "-5", "5", "0"];
    const b: string[] = ["10", "10", "10", "2", "10", "3"];
    for (let i = 0; i < 3000; i++) {
      const besar = BigInt(acakInt(rng, -9_000_000, 9_000_000)) * BigInt(acakInt(rng, 1, 1_000_000_000)) * (i % 2 ? 100_000n : 1n);
      a.push(String(i % 3 === 0 ? BigInt(acakInt(rng, -1000, 1000)) : besar));
      b.push(String(acakInt(rng, 1, i % 2 ? 1_000_000_000 : 20)));
    }
    const r = await db.klien.query("SELECT array_agg(bagi_bulat(x, y)::text ORDER BY i) AS h FROM unnest($1::numeric[], $2::numeric[]) WITH ORDINALITY u(x, y, i)", [a, b]);
    const sql = r.rows[0].h as string[];
    const harap = a.map((x, i) => bagiBulat(BigInt(x), BigInt(b[i]!)).toString());
    expect(sql).toEqual(harap);
  });
});

describe("pecah_ppn ≡ pecahPpn", () => {
  it("3,000 seeded amounts (incl. negative, 0, ±9e12) × 9 settings variants", async () => {
    const rng = mulberry32(32);
    const t: number[] = [0, 1, -1, 5000, -5000, 9_000_000_000_000, -9_000_000_000_000, 4_820_000];
    while (t.length < 3000) {
      const k = rng();
      t.push(k < 0.4 ? acakInt(rng, 1, 5_000_000) : k < 0.7 ? acakInt(rng, -9_000_000_000_000, 9_000_000_000_000) : acakInt(rng, -100_000, 100_000));
    }
    for (const p of VARIAN_PAJAK) {
      const r = await db.klien.query("SELECT jsonb_agg(pecah_ppn(x, $2::jsonb) ORDER BY i) AS h FROM unnest($1::bigint[]) WITH ORDINALITY u(x, i)", [t, JSON.stringify(p)]);
      expect(r.rows[0].h, JSON.stringify(p)).toEqual(t.map((x) => pecahPpn(x, p)));
    }
  });
  it("refusals: beyond ±9e12 and invalid settings give the same code", async () => {
    const kasus: [number | null, unknown][] = [
      [9_000_000_000_001, pajakDasar("urutan_coretax")],
      [-9_000_000_000_001, pajakDasar("urutan_brief")],
      [null, pajakDasar("urutan_brief")],
      [1, null],
      [1, { ...pajakDasar("urutan_coretax"), aturan_pembulatan: "x" }],
      [1, { ...pajakDasar("urutan_coretax"), tarif_ppn_bp: -1 }],
      [1, { ...pajakDasar("urutan_coretax"), dpp_pembilang: 13 }],
      [1, { ...pajakDasar("urutan_coretax"), pkp: 1 }],
      [1, [1]],
    ];
    for (const [jumlah, pajak] of kasus) {
      const s = await jalankan(db.klien, "SELECT pecah_ppn($1, $2::jsonb) AS h", [jumlah, JSON.stringify(pajak)]);
      const t = ts(() => pecahPpn(jumlah as number, pajak as PajakNota));
      expect({ ok: s.ok, kode: s.kode }, JSON.stringify([jumlah, pajak])).toEqual({ ok: t.ok, kode: t.kode });
    }
  });
});

describe("exhaustive T = 1..5,000,000 in SQL equals checksum.json (10.2)", () => {
  it("counts and checksum per order, through pecah_ppn, on 4 connections", { timeout: 900_000 }, async () => {
    const berkas = path.join(UJI_HITUNG, "checksum.json");
    expect(fs.existsSync(berkas), "run `npm run test:hitung` first: menyeluruh.test.ts writes checksum.json").toBe(true);
    const harap = JSON.parse(fs.readFileSync(berkas, "utf8"));
    const batas: number = harap.batas;
    const potong = 4;
    const klien = [db.klien, ...(await Promise.all(Array.from({ length: potong - 1 }, () => db.bukaLagi())))];
    const sql = `
      WITH s AS MATERIALIZED (   -- MATERIALIZED: else each c->>… below re-evaluates pecah_ppn
        SELECT t, pecah_ppn(t, $3::jsonb) AS c, pecah_ppn(t, $4::jsonb) AS b, pecah_ppn(t, $5::jsonb) AS n
        FROM generate_series($1::bigint, $2::bigint) t),
      v AS (
        SELECT t, (c->>'harga_jual')::bigint chj, (c->>'dpp_nilai_lain')::bigint cdpp, (c->>'ppn')::bigint cppn, (c->>'pembulatan')::bigint cp,
                  (b->>'harga_jual')::bigint bhj, (b->>'dpp_nilai_lain')::bigint bdpp, (b->>'ppn')::bigint bppn, (b->>'pembulatan')::bigint bp,
                  (n->>'harga_jual')::bigint nhj, (n->>'ppn')::bigint nppn, (n->>'dpp_nilai_lain')::bigint ndpp, (n->>'pembulatan')::bigint np
        FROM s)
      SELECT count(*) FILTER (WHERE cppn <> bppn) AS ppn_beda,
             count(*) FILTER (WHERE chj <> bhj) AS hj_beda,
             count(*) FILTER (WHERE cdpp <> bdpp) AS dpp_beda,
             count(*) FILTER (WHERE cp = 1) AS p_plus,
             count(*) FILTER (WHERE cp = -1) AS p_minus,
             count(*) FILTER (WHERE abs(cp) > 1) AS p_luar,
             count(*) FILTER (WHERE chj + cppn + cp <> t OR bhj + bppn + bp <> t) AS identitas,
             count(*) FILTER (WHERE cppn <> bagi_bulat(cdpp::numeric * 1200, 10000)) AS coretax_tak,
             count(*) FILTER (WHERE bppn <> bagi_bulat(bdpp::numeric * 1200, 10000)) AS brief_tak,
             count(*) FILTER (WHERE bp <> 0) AS brief_p,
             count(*) FILTER (WHERE nhj <> t OR nppn <> 0 OR ndpp <> 0 OR np <> 0) AS non_pkp,
             sum(3 * chj + 5 * cdpp + 7 * cppn + 11 * cp) AS sum_c,
             sum(3 * bhj + 5 * bdpp + 7 * bppn + 11 * bp) AS sum_b
      FROM v`;
    const p = [pajakDasar("urutan_coretax"), pajakDasar("urutan_brief"), pajakDasar("urutan_coretax", false)].map((x) => JSON.stringify(x));
    const bagian = await Promise.all(klien.map((k, i) => {
      const lo = Math.floor((batas * i) / potong) + 1;
      const hi = Math.floor((batas * (i + 1)) / potong);
      return k.query(sql, [lo, hi, ...p]).then((r) => r.rows[0]);
    }));
    const jumlah = (kol: string) => bagian.reduce((a, r) => a + BigInt(r[kol]), 0n);
    expect({
      ppn_beda: jumlah("ppn_beda"), hj_beda: jumlah("hj_beda"), dpp_beda: jumlah("dpp_beda"),
      p_plus: jumlah("p_plus"), p_minus: jumlah("p_minus"), p_luar: jumlah("p_luar"), identitas: jumlah("identitas"),
      coretax_tak: jumlah("coretax_tak"), brief_tak: jumlah("brief_tak"), brief_p: jumlah("brief_p"), non_pkp: jumlah("non_pkp"),
      sum_c: jumlah("sum_c").toString(), sum_b: jumlah("sum_b").toString(),
    }).toEqual({
      ppn_beda: 495_496n, hj_beda: 0n, dpp_beda: 0n, p_plus: 225_225n, p_minus: 270_271n, p_luar: 0n, identitas: 0n,
      coretax_tak: 0n, brief_tak: 495_496n, brief_p: 0n, non_pkp: 0n,
      sum_c: harap.urutan_coretax.checksum, sum_b: harap.urutan_brief.checksum,
    });
  });
});

describe("hitung_nota ≡ hitungNota", () => {
  it("all 5,000 nota-acak cases deep-equal (nota-acak.json when present, else regenerated)", { timeout: 300_000 }, async () => {
    const berkas = path.join(UJI_HITUNG, "nota-acak.json");
    const kasus: { masukan: MasukanHitungNota; hasil: HasilHitungNota }[] = fs.existsSync(berkas)
      ? JSON.parse(fs.readFileSync(berkas, "utf8")).kasus
      : daftarNotaAcak(5000).map((m) => ({ masukan: m, hasil: hitungNota(m) }));
    expect(kasus).toHaveLength(5000);
    // The file must still be what the TS code computes today.
    for (const k of kasus) expect(hitungNota(k.masukan)).toEqual(k.hasil);
    for (let i = 0; i < kasus.length; i += 1000) {
      const potong = kasus.slice(i, i + 1000);
      const r = await db.klien.query(
        "SELECT jsonb_agg(hitung_nota(x) ORDER BY i) AS h FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY e(x, i)",
        [JSON.stringify(potong.map((k) => k.masukan))],
      );
      expect(r.rows[0].h).toEqual(potong.map((k) => k.hasil));
    }
  });
  it("2,000 more seeded notas with up to 150 lines, small prices and 'total' on both kinds (refusals included)", { timeout: 300_000 }, async () => {
    const rng = mulberry32(33);
    let ditolak = 0;
    for (let i = 0; i < 2000; i++) {
      const n = acakInt(rng, 1, i % 10 === 0 ? 150 : 12);
      const kecil = rng() < 0.3;
      const m: MasukanHitungNota = {
        pajak: { ...pajakDasar(rng() < 0.5 ? "urutan_coretax" : "urutan_brief", rng() < 0.85), dasar_ppn_faktur: rng() < 0.5 ? "total" : "per_baris", dasar_ppn_eceran: rng() < 0.7 ? "total" : "per_baris" },
        jenis_nota: rng() < 0.5 ? "eceran" : "faktur_pajak",
        baris: Array.from({ length: n }, () => ({
          qty: rng() < 0.7 ? String(acakInt(rng, 1, 50)) : `${acakInt(rng, 0, 3)}.${String(acakInt(rng, 1, 999)).padStart(3, "0")}`,
          harga_satuan: kecil ? acakInt(rng, 0, 40) : acakInt(rng, 0, 2_000_000),
        })),
        diskon: 0,
        ongkir: rng() < 0.3 ? acakInt(rng, 1, 300_000) : 0,
      };
      const t = ts(() => hitungNota(m));
      if (t.ok && rng() < 0.5) m.diskon = acakInt(rng, 0, t.nilai!.subtotal);
      const t2 = ts(() => hitungNota(m));
      const s = await jalankan(db.klien, "SELECT hitung_nota($1::jsonb) AS h", [JSON.stringify(m)]);
      expect(s, JSON.stringify(m)).toEqual(t2);
      if (!t2.ok) ditolak++;
    }
    expect(ditolak).toBeGreaterThan(0); // PECAHAN_NEGATIF / TOTAL_TIDAK_VALID really occur and agree
  });
  it.each(kasusGalatNota())("refusal: %s -> %j", async (_n, masukan, kode) => {
    const s = await jalankan(db.klien, "SELECT hitung_nota($1::jsonb) AS h", [JSON.stringify(masukan)]);
    const t = ts(() => hitungNota(masukan as MasukanHitungNota));
    expect(t.ok ? "" : t.kode).toBe(kode);
    expect(s).toEqual(t);
  });
});

describe("bagi_proporsional ≡ bagiProporsional", () => {
  it("2,000 seeded cases", async () => {
    const rng = mulberry32(34);
    for (let i = 0; i < 2000; i++) {
      const bobot = bobotAcak(rng);
      const jumlah = rng() < 0.1 ? acakInt(rng, 0, 20) : acakInt(rng, 0, 9_000_000_000_000);
      const r = await db.klien.query("SELECT bagi_proporsional($1, $2::numeric[]) AS h", [jumlah, bobot]);
      expect((r.rows[0].h as string[]).map(Number), JSON.stringify([jumlah, bobot])).toEqual(bagiProporsional(jumlah, bobot));
    }
  });
  it("refusals agree", async () => {
    const kasus: [number, string[]][] = [[1, []], [1, ["-1"]], [1, ["0.000001"]], [1, ["0", "0"]], [-1, ["1"]], [9_000_000_000_001, ["1"]]];
    for (const [jumlah, bobot] of kasus) {
      const s = await jalankan(db.klien, "SELECT bagi_proporsional($1, $2::numeric[]) AS h", [jumlah, bobot]);
      const t = ts(() => bagiProporsional(jumlah, bobot));
      expect({ ok: s.ok, kode: s.kode }, JSON.stringify([jumlah, bobot])).toEqual({ ok: t.ok, kode: t.kode });
    }
  });
});

describe("hitung_pembelian ≡ hitungPembelian", () => {
  it("2,000 seeded purchases (accepted ones in batches, refused ones one by one)", { timeout: 300_000 }, async () => {
    const rng = mulberry32(35);
    const diterima: { m: MasukanHitungPembelian; h: unknown }[] = [];
    let ditolak = 0;
    for (let i = 0; i < 2000; i++) {
      const m = pembelianAcak(rng);
      const t = ts(() => hitungPembelian(m));
      if (t.ok) diterima.push({ m, h: t.nilai });
      else {
        ditolak++;
        expect(await jalankan(db.klien, "SELECT hitung_pembelian($1::jsonb) AS h", [JSON.stringify(m)])).toEqual(t);
      }
    }
    const r = await db.klien.query(
      "SELECT jsonb_agg(hitung_pembelian(x) ORDER BY i) AS h FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY e(x, i)",
      [JSON.stringify(diterima.map((d) => d.m))],
    );
    expect(r.rows[0].h).toEqual(diterima.map((d) => d.h));
    expect(diterima.length).toBeGreaterThan(1500);
    expect(ditolak).toBeGreaterThan(0);
  });
  it.each(kasusGalatPembelian())("refusal: %s -> %j", async (_n, masukan, kode) => {
    const s = await jalankan(db.klien, "SELECT hitung_pembelian($1::jsonb) AS h", [JSON.stringify(masukan)]);
    const t = ts(() => hitungPembelian(masukan as MasukanHitungPembelian));
    expect(t.ok ? "" : t.kode).toBe(kode);
    expect(s).toEqual(t);
  });
});
