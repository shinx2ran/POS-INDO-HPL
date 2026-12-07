// Purchases and the freight split (spec 3.7, 10.1 pembelian.test.ts).
import { describe, expect, it } from "vitest";
import { GalatHitung, bagiOngkir, bagiProporsional, hargaSebelumPpn, hitungPembelian, pecahPpn } from "../src/index.ts";
import { acakInt, kasusGalatPembelian, mulberry32, ongkirAcak, pajakDasar, pembelianAcak } from "./acak.ts";
import { KASUS_PEMBELIAN_TETAP } from "./kasus-tetap.ts";

function kodeGalat(f: () => unknown): string | undefined {
  try {
    f();
  } catch (e) {
    if (e instanceof GalatHitung) return e.kode;
    throw e;
  }
  return undefined;
}

const CORETAX = pajakDasar("urutan_coretax");
const FIKSTUR4 = [
  { qty: "80", isi: "1", harga_satuan: 209_000 },
  { qty: "100", isi: "1", harga_satuan: 181_000 },
];

describe("hitungPembelian, fixture 4 as run (3.7)", () => {
  const p = hitungPembelian({ pajak: CORETAX, supplier_pkp: true, harga_termasuk_ppn: true, baris: FIKSTUR4 });
  it("per line", () => {
    expect(p.baris[0]).toMatchObject({ jumlah: 16_720_000, harga_jual: 15_063_063, dpp_nilai_lain: 13_807_808, ppn: 1_656_937, pembulatan: 0, biaya_satuan: 188_288, pembulatan_nilai: 23, qty_dasar: "80.000" });
    expect(p.baris[1]).toMatchObject({ jumlah: 18_100_000, harga_jual: 16_306_306, dpp_nilai_lain: 14_947_447, ppn: 1_793_694, pembulatan: 0, biaya_satuan: 163_063, pembulatan_nilai: 6, qty_dasar: "100.000" });
  });
  it("totals: 31,369,369 / 28,755,255 / 3,450,631 / 0; remainder +29; equal to the fixture on the total", () => {
    expect(p).toMatchObject({ ppn_dapat_dikreditkan: true, harga_jual: 31_369_369, dpp_nilai_lain: 28_755_255, ppn: 3_450_631, pembulatan_pajak: 0, total: 34_820_000, dasar_biaya: 31_369_369, nilai_stok: 31_369_340, pembulatan_nilai: 29 });
    expect(p.harga_jual).toBe(hargaSebelumPpn(34_820_000));
  });
  it("money paid before PPN 31,369,369 + 4,921,500 = stock value 36,290,840 + rounding 29", () => {
    const o = bagiOngkir({ nilai_dibagi: 4_921_500, metode: "volume", baris: [{ qty_dasar: "80", volume_m3: "0.04465" }, { qty_dasar: "100", volume_m3: "0.03423" }] });
    expect(o.baris).toEqual([
      { no_baris: 1, bobot: "3.57200000", bagian: 2_513_167, qty_dasar: "80.000", ongkir_satuan: 31_415, pembulatan_nilai: -33 },
      { no_baris: 2, bobot: "3.42300000", bagian: 2_408_333, qty_dasar: "100.000", ongkir_satuan: 24_083, pembulatan_nilai: 33 },
    ]);
    expect(o.pembulatan_nilai).toBe(0);
    const modal = p.baris.map((b, i) => b.biaya_satuan + o.baris[i]!.ongkir_satuan); // derived, not constants
    expect(modal).toEqual([219_703, 187_146]);
    const nilaiLapisan = 80 * modal[0]! + 100 * modal[1]!;
    expect(nilaiLapisan).toBe(36_290_840);
    expect(p.dasar_biaya + 4_921_500).toBe(nilaiLapisan + p.pembulatan_nilai + o.pembulatan_nilai);
  });
  it("fixture 5 from the same layer: freight part 125,659", () => {
    const o = bagiOngkir({ nilai_dibagi: 4_921_500, metode: "volume", baris: [{ qty_dasar: "80", volume_m3: "0.04465" }, { qty_dasar: "100", volume_m3: "0.03423" }] });
    const modal = p.baris[0]!.biaya_satuan + o.baris[0]!.ongkir_satuan;
    expect(4 * modal - hargaSebelumPpn(836_000)).toBe(125_659);
  });
  it("PKP supplier, non-PKP buyer (the CV before its PKP date): PPN is split but stays in cost", () => {
    const q = hitungPembelian({ pajak: pajakDasar("urutan_coretax", false), supplier_pkp: true, harga_termasuk_ppn: true, baris: FIKSTUR4 });
    expect(q).toMatchObject({ ppn_dapat_dikreditkan: false, ppn: 3_450_631, total: 34_820_000, dasar_biaya: 34_820_000, nilai_stok: 34_820_000, pembulatan_nilai: 0 });
    expect(q.baris.map((b) => b.biaya_satuan)).toEqual([209_000, 181_000]);
  });
  it("non-PKP supplier: no PPN, cost = amount", () => {
    const q = hitungPembelian({ pajak: CORETAX, supplier_pkp: false, harga_termasuk_ppn: true, baris: FIKSTUR4 });
    expect(q).toMatchObject({ ppn_dapat_dikreditkan: false, harga_jual: 34_820_000, dpp_nilai_lain: 0, ppn: 0, pembulatan_pajak: 0, total: 34_820_000, dasar_biaya: 34_820_000 });
  });
  it("prices typed excluding PPN: DPP = bb(L·11, 12), PPN = bb(DPP·1200, 10000), payable L + PPN", () => {
    const q = hitungPembelian({ pajak: CORETAX, supplier_pkp: true, harga_termasuk_ppn: false, baris: [{ qty: "10", isi: "1", harga_satuan: 100_000 }, { qty: "3", isi: "1", harga_satuan: 4_999 }] });
    expect(q.baris[0]).toMatchObject({ jumlah: 1_000_000, harga_jual: 1_000_000, dpp_nilai_lain: 916_667, ppn: 110_000, pembulatan: 0, dasar_biaya: 1_000_000, biaya_satuan: 100_000 });
    expect(q.baris[1]).toMatchObject({ jumlah: 14_997, harga_jual: 14_997, dpp_nilai_lain: 13_747, ppn: 1_650, dasar_biaya: 14_997, biaya_satuan: 4_999 });
    expect(q.total).toBe(1_014_997 + 111_650);
    const r = hitungPembelian({ pajak: pajakDasar("urutan_coretax", false), supplier_pkp: true, harga_termasuk_ppn: false, baris: [{ qty: "10", isi: "1", harga_satuan: 100_000 }] });
    expect(r).toMatchObject({ ppn_dapat_dikreditkan: false, dasar_biaya: 1_110_000, total: 1_110_000 });
    expect(r.baris[0]!.biaya_satuan).toBe(111_000);
  });
  it("units with isi: qty × isi in base units; biaya_satuan per base unit, remainder posted", () => {
    const q = hitungPembelian({ pajak: CORETAX, supplier_pkp: false, harga_termasuk_ppn: true, baris: [{ qty: "3", isi: "12", harga_satuan: 100_000 }] });
    expect(q.baris[0]).toMatchObject({ qty_dasar: "36.000", jumlah: 300_000, biaya_satuan: 8_333, pembulatan_nilai: 12 });
  });
  it("bonus goods (price 0) on a line, refusals", () => {
    const q = hitungPembelian({ pajak: CORETAX, supplier_pkp: true, harga_termasuk_ppn: true, baris: [...FIKSTUR4, { qty: "5", isi: "1", harga_satuan: 0 }] });
    expect(q.baris[2]).toMatchObject({ jumlah: 0, harga_jual: 0, ppn: 0, biaya_satuan: 0, pembulatan_nilai: 0 });
    const beli = (baris: unknown[], lain: Record<string, unknown> = {}) =>
      kodeGalat(() => hitungPembelian({ pajak: CORETAX, supplier_pkp: true, harga_termasuk_ppn: true, baris, ...lain } as never));
    expect(beli([])).toBe("BARIS_KOSONG");
    expect(beli(Array.from({ length: 151 }, () => FIKSTUR4[0]))).toBe("BARIS_TERLALU_BANYAK");
    expect(beli([{ qty: "0", isi: "1", harga_satuan: 1 }])).toBe("QTY_TIDAK_VALID");
    expect(beli([{ qty: "1", isi: "0", harga_satuan: 1 }])).toBe("SATUAN_TIDAK_VALID");
    expect(beli([{ qty: "0.001", isi: "0.5", harga_satuan: 1 }])).toBe("QTY_TIDAK_VALID"); // 0.0005 base units
    expect(beli([{ qty: "1", isi: "1", harga_satuan: -1 }])).toBe("HARGA_TIDAK_VALID");
    expect(beli([{ qty: "1", isi: "1", harga_satuan: 0 }])).toBe("TOTAL_TIDAK_VALID");
    expect(beli(FIKSTUR4, { supplier_pkp: null })).toBe("MUATAN_TIDAK_VALID");
    expect(beli(FIKSTUR4, { pajak: { ...CORETAX, dpp_penyebut: 10 } })).toBe("PENGATURAN_PAJAK_TIDAK_DIDUKUNG");
  });
  it.each(kasusGalatPembelian())("shared refusal case (also run in SQL): %s -> %j", (_n, masukan, kode) => {
    // A RangeError (not a GalatHitung) propagates out of kodeGalat and fails the test.
    expect(kodeGalat(() => hitungPembelian(masukan as never)) ?? "").toBe(kode);
  });
});

describe("fixed expected values (independent model, kasus-tetap.ts; the same table runs in SQL)", () => {
  it.each(KASUS_PEMBELIAN_TETAP)("%s", (_n, masukan, hasil) => {
    expect(hitungPembelian(masukan)).toEqual(hasil);
  });
});

describe("bagiOngkir by volume, value and quantity (3.7)", () => {
  const baris = [
    { qty_dasar: "80", volume_m3: "0.04465", dasar_biaya: 15_063_063 },
    { qty_dasar: "100", volume_m3: "0.03423", dasar_biaya: 16_306_306 },
  ];
  it("by value: weights = dasar_biaya", () => {
    const o = bagiOngkir({ nilai_dibagi: 4_921_500, metode: "nilai", baris });
    expect(o.baris.map((b) => b.bagian)).toEqual([2_363_224, 2_558_276]);
    expect(o.baris.map((b) => b.bagian).reduce((a, b) => a + b)).toBe(4_921_500);
    expect(o.baris.map((b) => b.ongkir_satuan)).toEqual([29_540, 25_583]);
    expect(o.baris.map((b) => b.pembulatan_nilai)).toEqual([24, -24]);
  });
  it("by quantity: weights = qty_dasar", () => {
    const o = bagiOngkir({ nilai_dibagi: 4_921_500, metode: "qty", baris });
    expect(o.baris.map((b) => b.bagian)).toEqual([2_187_333, 2_734_167]);
    expect(o.baris.map((b) => b.ongkir_satuan)).toEqual([27_342, 27_342]);
    expect(o.pembulatan_nilai).toBe(4_921_500 - 180 * 27_342);
  });
  it("a missing volume -> VOLUME_BARANG_KOSONG; zero freight -> zero shares", () => {
    expect(kodeGalat(() => bagiOngkir({ nilai_dibagi: 1000, metode: "volume", baris: [{ qty_dasar: "1", volume_m3: null }] }))).toBe("VOLUME_BARANG_KOSONG");
    expect(kodeGalat(() => bagiOngkir({ nilai_dibagi: 1000, metode: "volume", baris: [{ qty_dasar: "1", volume_m3: "0.00000" }] }))).toBe("VOLUME_BARANG_KOSONG");
    expect(bagiOngkir({ nilai_dibagi: 0, metode: "qty", baris }).baris.map((b) => b.bagian)).toEqual([0, 0]);
  });
  it("fractional qty_dasar by volume (12.3 #19, closed in rev 3.4): the exact weight (up to 8 decimals) is split, as SQL's bagi_proporsional splits it", () => {
    const vol = (qty_dasar: string, volume_m3: string) => bagiOngkir({ nilai_dibagi: 1000, metode: "volume", baris: [{ qty_dasar, volume_m3 }, { qty_dasar: "1", volume_m3: "0.03423" }] });
    // 12.3 × 0.04465 = 0.549195 (6 decimals): shares, ongkir_satuan and pembulatan_nilai from an independent integer model
    const o = vol("12.3", "0.04465");
    expect(o.baris.map((b) => b.bagian)).toEqual([942, 58]);
    expect(o.baris.map((b) => b.ongkir_satuan)).toEqual([77, 58]);
    expect(o.baris.map((b) => b.pembulatan_nilai)).toEqual([-5, 0]);
    expect(o.baris.map((b) => b.bagian)).toEqual(bagiProporsional(1000, ["0.549195", "0.03423"]));
    expect(vol("2.5", "0.04465").baris.map((b) => b.bagian)).toEqual([766, 234]); // 0.111625
    expect(vol("0.001", "0.00001").baris.map((b) => b.bagian)).toEqual(bagiProporsional(1000, ["0.00000001", "0.03423"])); // 8 decimals, the smallest weight
    expect(vol("2.5", "0.04460").baris.map((b) => b.bagian)).toEqual(bagiProporsional(1000, ["0.11150", "0.03423"]));
  });
  it("bagiOngkir's own bobot text (numeric(22,8)) is accepted by bagiProporsional and gives the same shares", () => {
    const rng = mulberry32(20261211);
    let n = 0;
    for (let k = 0; k < 2000; k++) {
      const m = ongkirAcak(rng);
      let o;
      try {
        o = bagiOngkir(m);
      } catch (e) {
        if (e instanceof GalatHitung && e.kode === "MUATAN_TIDAK_VALID") continue;
        throw e;
      }
      expect(bagiProporsional(m.nilai_dibagi, o.baris.map((b) => b.bobot))).toEqual(o.baris.map((b) => b.bagian));
      n++;
    }
    expect(n).toBeGreaterThan(1900);
  });
});

describe("20,000 seeded purchases (10.1)", () => {
  it("per-line identities, |pembulatan| <= 1, stock identity, freight sums, per-line vs total within n", { timeout: 120_000 }, () => {
    const rng = mulberry32(20261210);
    let gagal = 0;
    for (let k = 0; k < 20_000; k++) {
      const m = pembelianAcak(rng);
      let p;
      try {
        p = hitungPembelian(m);
      } catch (e) {
        if (e instanceof GalatHitung && (e.kode === "TOTAL_TIDAK_VALID" || e.kode === "QTY_TIDAK_VALID")) continue;
        throw e;
      }
      let jumlah = 0;
      for (const b of p.baris) {
        const bayar = b.harga_jual + b.ppn + b.pembulatan;
        if (m.supplier_pkp && !m.harga_termasuk_ppn) {
          if (b.harga_jual !== b.jumlah || b.pembulatan !== 0) gagal++;
        } else if (bayar !== b.jumlah) gagal++;
        if (Math.abs(b.pembulatan) > 1) gagal++;
        if (b.dasar_biaya !== (p.ppn_dapat_dikreditkan ? b.harga_jual : bayar)) gagal++;
        jumlah += b.jumlah;
      }
      if (p.dasar_biaya !== p.nilai_stok + p.pembulatan_nilai) gagal++;
      if (p.total !== p.harga_jual + p.ppn + p.pembulatan_pajak) gagal++;
      if (m.supplier_pkp && m.harga_termasuk_ppn) {
        const s = pecahPpn(jumlah, { ...m.pajak, pkp: true });
        const n = p.baris.length;
        if (Math.abs(s.ppn - p.ppn) > n || Math.abs(s.harga_jual - p.harga_jual) > n) gagal++;
      }
      const nilai = acakInt(rng, 0, 10_000_000);
      const o = bagiOngkir({ nilai_dibagi: nilai, metode: "qty", baris: p.baris.map((b) => ({ qty_dasar: b.qty_dasar })) });
      if (o.baris.reduce((a, b) => a + b.bagian, 0) !== nilai) gagal++;
    }
    expect(gagal).toBe(0);
  });
});
