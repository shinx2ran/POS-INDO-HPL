// [rev 3.52] hitungKomisi (packages/hitung) vs hitung_komisi (0100_hitung.sql): the same inputs give the same outputs and
// the same refusal codes (spec 3.6, decisions 383, 387, 388), in the style of hitung-silang.test.ts. Seeded (mulberry32).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GalatHitung, type MasukanHitungKomisi, type PajakNota, hitungKomisi, potongKomisi } from "../../packages/hitung/src/index.ts";
import { acakInt, mulberry32, pajakDasar, qtyAcak } from "../../packages/hitung/test/acak.ts";
import { type DbUji, jalankan, siapkanDbUji } from "./hitung-bantu.ts";

let db: DbUji;
beforeAll(async () => {
  db = await siapkanDbUji("komisi_silang");
});
afterAll(async () => {
  await db?.tutup();
});

function ts<T>(f: () => T): { ok: boolean; nilai?: T; kode?: string; rincian?: unknown } {
  try {
    return { ok: true, nilai: f() };
  } catch (e) {
    if (e instanceof GalatHitung) return { ok: false, kode: e.kode, rincian: e.rincian ?? null };
    throw e;
  }
}

const PAJAK: PajakNota[] = [
  pajakDasar("urutan_coretax"), pajakDasar("urutan_brief"), pajakDasar("urutan_coretax", false),
  { pkp: true, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 1100, dpp_pembilang: 1, dpp_penyebut: 1 },
  { pkp: true, aturan_pembulatan: "urutan_brief", tarif_ppn_bp: 777, dpp_pembilang: 7, dpp_penyebut: 13 },
  { pkp: true, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 10000, dpp_pembilang: 999, dpp_penyebut: 1000 },
];

/** One random commission input: a recipient's price near the line's unit price, sometimes none. */
function acak(rng: () => number, i: number): MasukanHitungKomisi {
  const n = acakInt(rng, 1, i % 25 === 0 ? 150 : 8);
  return {
    pajak: PAJAK[acakInt(rng, 0, PAJAK.length - 1)]!,
    selisih_penuh: rng() < 0.3,
    baris: Array.from({ length: n }, () => {
      const qty = rng() < 0.2 ? `${acakInt(rng, 0, 3)}.${String(acakInt(rng, 1, 999)).padStart(3, "0")}` : qtyAcak(rng);
      const satuan = acakInt(rng, 0, 2_000_000);
      const milli = Math.round(Number(qty) * 1000);
      const jumlah = Math.max(0, Math.floor((milli * satuan) / 1000) - (rng() < 0.3 ? acakInt(rng, 0, 5000) : 0));
      const h = rng();
      const harga_dasar = h < 0.1 ? null : h < 0.55 ? Math.max(0, satuan - acakInt(rng, 0, 20_000)) : satuan + acakInt(rng, 0, 20_000);
      return { jumlah, qty, harga_dasar };
    }),
  };
}

describe("hitung_komisi ≡ hitungKomisi", () => {
  it("4,000 seeded inputs (up to 150 lines, fractional qty, null prices, 6 settings, both selisih_penuh) deep-equal", { timeout: 300_000 }, async () => {
    const rng = mulberry32(20261221);
    const kasus = Array.from({ length: 4000 }, (_x, i) => acak(rng, i));
    const harap = kasus.map((m) => hitungKomisi(m));
    expect(harap.filter((h) => h.komisi > 0).length).toBeGreaterThan(1000);
    expect(harap.filter((h) => h.selisih < 0).length).toBeGreaterThan(500);
    for (let i = 0; i < kasus.length; i += 1000) {
      const r = await db.klien.query(
        "SELECT jsonb_agg(hitung_komisi(x) ORDER BY i) AS h FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY e(x, i)",
        [JSON.stringify(kasus.slice(i, i + 1000))]);
      expect(r.rows[0].h).toEqual(harap.slice(i, i + 1000));
    }
  });
  it("the worked example of decision 383 in SQL: 10,000; selisih_penuh 11,100; not PKP 11,100", async () => {
    const baris = [{ jumlah: 111000, qty: "1.000", harga_dasar: 99900 }];
    const q = async (pajak: PajakNota, penuh: boolean) =>
      (await db.klien.query("SELECT hitung_komisi($1::jsonb) AS h", [JSON.stringify({ pajak, selisih_penuh: penuh, baris })])).rows[0].h;
    expect(await q(pajakDasar("urutan_coretax"), false)).toEqual({ selisih: 11100, komisi: 10000 });
    expect(await q(pajakDasar("urutan_coretax"), true)).toEqual({ selisih: 11100, komisi: 11100 });
    expect(await q(pajakDasar("urutan_coretax", false), false)).toEqual({ selisih: 11100, komisi: 11100 });
  });
  it("refusals give the same code and rincian on both sides", async () => {
    const p = pajakDasar("urutan_coretax");
    const b = (x: unknown) => ({ pajak: p, selisih_penuh: false, baris: [x] });
    const kasus: unknown[] = [
      null, [1], { selisih_penuh: false, baris: [] }, { pajak: { ...p, dpp_pembilang: 13 }, selisih_penuh: false, baris: [] },
      { pajak: p, baris: [] }, { pajak: p, selisih_penuh: "ya", baris: [] }, { pajak: p, selisih_penuh: false, baris: {} },
      { pajak: p, selisih_penuh: false, baris: [] },
      { pajak: p, selisih_penuh: false, baris: Array.from({ length: 151 }, () => ({ jumlah: 1, qty: "1", harga_dasar: 1 })) },
      b(5), b({}), b({ jumlah: -1, qty: "1", harga_dasar: 1 }), b({ jumlah: 1.5, qty: "1", harga_dasar: 1 }),
      b({ jumlah: "1", qty: "1", harga_dasar: 1 }), b({ jumlah: 9_000_000_000_001, qty: "1", harga_dasar: 1 }),
      b({ jumlah: 1, qty: "0", harga_dasar: 1 }), b({ jumlah: 1, qty: "1.2345", harga_dasar: 1 }), b({ jumlah: 1, qty: 2, harga_dasar: 1 }),
      b({ jumlah: 1, qty: "1", harga_dasar: "1" }), b({ jumlah: 1, qty: "1", harga_dasar: -1 }), b({ jumlah: 1, qty: "1", harga_dasar: 0.5 }),
      b({ jumlah: 1, qty: "1", harga_dasar: 9_000_000_000_001 }), b({ jumlah: 1, qty: "2", harga_dasar: 9_000_000_000_000 }),
      { pajak: p, selisih_penuh: false, baris: [{ jumlah: 9_000_000_000_000, qty: "1" }, { jumlah: 1, qty: "1", harga_dasar: null }] },
    ];
    for (const m of kasus) {
      const s = await jalankan(db.klien, "SELECT hitung_komisi($1::jsonb) AS h", [JSON.stringify(m)]);
      const t = ts(() => hitungKomisi(m as MasukanHitungKomisi));
      expect(t.ok, JSON.stringify(m)).toBe(false);
      expect({ ok: s.ok, kode: s.kode, rincian: s.rincian ?? null }, JSON.stringify(m)).toEqual({ ok: t.ok, kode: t.kode, rincian: t.rincian ?? null });
    }
  });
});

// [rev 3.53] (decision 390) potongKomisi ≡ potong_komisi: the PPh 21 withheld from a commission payment
describe("potong_komisi ≡ potongKomisi", () => {
  it("2,000 seeded inputs and the fixtures deep-equal", { timeout: 120_000 }, async () => {
    const rng = mulberry32(20261222);
    const kasus: [number, number, number][] = [[10_000, 50, 500], [11_100, 50, 500], [1, 50, 500], [10_000, 50, 0],
      [0, 50, 500], [9_000_000_000_000, 100, 10_000], [9_000_000_000_000, 37, 9_999], [20, 50, 500], [19, 50, 500]];
    for (let i = 0; i < 2000; i++) {
      const bruto = rng() < 0.5 ? acakInt(rng, 0, 100_000) : acakInt(rng, 0, 2_000_000_000) * acakInt(rng, 1, 4500);
      kasus.push([bruto, acakInt(rng, 0, 100), rng() < 0.2 ? acakInt(rng, 0, 10_000) : acakInt(rng, 0, 600)]);
    }
    const harap = kasus.map(([b, d, t]) => potongKomisi(b, d, t));
    const r = await db.klien.query(
      `SELECT jsonb_agg(potong_komisi((x->>0)::bigint, (x->>1)::int, (x->>2)::int) ORDER BY i) AS h
         FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY e(x, i)`, [JSON.stringify(kasus)]);
    expect(r.rows[0].h).toEqual(harap);
    expect(harap.slice(0, 2)).toEqual([{ pph21: 250, neto: 9_750 }, { pph21: 278, neto: 10_822 }]);
  });
  it("the refusals: the same code, bruto first", async () => {
    const kasus: [number | null, number | null, number | null][] = [[-1, 50, 500], [9_000_000_000_001, 50, 500], [null, 50, 500],
      [-1, 101, 500], [1, 101, 500], [1, -1, 500], [1, 50, 10_001], [1, 50, -1], [1, null, 500], [1, 50, null]];
    for (const [b, d, t] of kasus) {
      const s = await jalankan(db.klien, "SELECT potong_komisi($1::bigint, $2::int, $3::int) AS h", [b, d, t]);
      const x = ts(() => potongKomisi(b as number, d as number, t as number));
      expect(x.ok, JSON.stringify([b, d, t])).toBe(false);
      expect({ ok: s.ok, kode: s.kode }, JSON.stringify([b, d, t])).toEqual({ ok: false, kode: x.kode });
    }
  });
});
