// Every setting combination of 3.1/3.3 on fixed carts, the discount (3.4) and delivery fee (3.5),
// and the refusal codes of 3.6.
import { describe, expect, it } from "vitest";
import { GalatHitung, hitungNota, pecahPpn, type MasukanHitungNota } from "../src/index.ts";
import { kasusGalatNota, pajakNota } from "./acak.ts";
import { KASUS_NOTA_TETAP } from "./kasus-tetap.ts";

function kodeGalat(f: () => unknown): string {
  try {
    f();
  } catch (e) {
    if (e instanceof GalatHitung) return e.kode;
    throw e;
  }
  return "";
}

const KERANJANG = [
  { qty: "3", harga_satuan: 1_607_000 },
  { qty: "2.5", harga_satuan: 5_000 },
  { qty: "1", harga_satuan: 4_999 },
];

describe("every setting combination (pkp × order × jenis_nota × dasar_ppn_faktur × dasar_ppn_eceran)", () => {
  const kombinasi: [boolean, "urutan_coretax" | "urutan_brief", "eceran" | "faktur_pajak", "per_baris" | "total", "per_baris" | "total"][] = [];
  for (const pkp of [true, false])
    for (const aturan of ["urutan_coretax", "urutan_brief"] as const)
      for (const jenis of ["eceran", "faktur_pajak"] as const)
        for (const df of ["per_baris", "total"] as const)
          for (const de of ["per_baris", "total"] as const) kombinasi.push([pkp, aturan, jenis, df, de]);

  it.each(kombinasi)("pkp %s, %s, %s, faktur %s, eceran %s", (pkp, aturan, jenis, df, de) => {
    const m: MasukanHitungNota = { pajak: pajakNota(aturan, pkp, df, de), jenis_nota: jenis, baris: KERANJANG, diskon: 12_345, ongkir: 75_000 };
    const h = hitungNota(m);
    expect(h.subtotal).toBe(4_821_000 + 12_500 + 4_999);
    expect(h.total).toBe(h.subtotal - 12_345 + 75_000);
    expect(h.harga_jual + h.ppn + h.pembulatan).toBe(h.total);
    for (const b of h.baris) expect(b.harga_jual + b.ppn + b.pembulatan).toBe(b.jumlah);
    const dasar = jenis === "faktur_pajak" ? df : de;
    if (!pkp) {
      expect([h.harga_jual, h.dpp_nilai_lain, h.ppn, h.pembulatan]).toEqual([h.total, 0, 0, 0]);
    } else if (dasar === "total") {
      expect(pecahPpn(h.total, m.pajak)).toEqual({ harga_jual: h.harga_jual, dpp_nilai_lain: h.dpp_nilai_lain, ppn: h.ppn, pembulatan: h.pembulatan });
    } else {
      for (const b of h.baris) expect(pecahPpn(b.jumlah, m.pajak).ppn).toBe(b.ppn);
    }
    if (pkp && aturan === "urutan_brief") expect(h.pembulatan).toBe(0);
  });

  it("the spec 3.6 example (Coretax order): 2 × 150,000", () => {
    expect(hitungNota({ pajak: pajakNota("urutan_coretax"), jenis_nota: "eceran", baris: [{ qty: "2", harga_satuan: 150_000 }], diskon: 0, ongkir: 0 })).toEqual({
      subtotal: 300000, diskon: 0, ongkir: 0, total: 300000,
      harga_jual: 270270, dpp_nilai_lain: 247748, ppn: 29730, pembulatan: 0,
      baris: [{ no_baris: 1, jenis_baris: "barang", qty: "2.000", harga_satuan: 150000, bruto: 300000, diskon_bagian: 0, jumlah: 300000, harga_jual: 270270, dpp_nilai_lain: 247748, ppn: 29730, pembulatan: 0 }],
    });
  });

  it("a fractional quantity: bruto = bb(qty_milli · harga, 1000)", () => {
    const h = hitungNota({ pajak: pajakNota("urutan_coretax"), jenis_nota: "eceran", baris: [{ qty: "0.034", harga_satuan: 12_345 }, { qty: "1.005", harga_satuan: 999 }], diskon: 0, ongkir: 0 });
    expect(h.baris.map((b) => [b.qty, b.bruto])).toEqual([["0.034", 420], ["1.005", 1004]]); // 419.73 -> 420; 1003.995 -> 1004
  });
});

describe("fixed expected values (independent model, kasus-tetap.ts; the same table runs in SQL)", () => {
  it.each(KASUS_NOTA_TETAP)("%s", (_n, masukan, hasil) => {
    expect(hitungNota(masukan)).toEqual(hasil);
  });
  it("the discount leftover moves the largest line: the 3.3 carry goes to line 2 (largest jumlah), not line 1 (largest bruto)", () => {
    const [, masukan, hasil] = KASUS_NOTA_TETAP.find(([n]) => n === "diskon memindah baris terbesar")!;
    expect(hasil.baris.map((b) => [b.bruto, b.jumlah])).toEqual([[100_001, 99_998], [100_000, 99_999]]);
    const perBaris = hitungNota({ ...masukan, pajak: { ...masukan.pajak, dasar_ppn_eceran: "per_baris" } });
    expect(hasil.baris[0]).toMatchObject({ harga_jual: perBaris.baris[0]!.harga_jual, ppn: perBaris.baris[0]!.ppn, pembulatan: perBaris.baris[0]!.pembulatan });
    expect(hasil.baris[1]!.ppn).not.toBe(perBaris.baris[1]!.ppn); // the carry landed on line 2
  });
});

describe("nota discount (3.4) and delivery fee (3.5)", () => {
  const pajak = pajakNota("urutan_coretax");
  it("floor shares, leftover to the largest bruto; the ongkir line is not discounted", () => {
    const h = hitungNota({ pajak, jenis_nota: "faktur_pajak", baris: [{ qty: "1", harga_satuan: 50_000 }, { qty: "1", harga_satuan: 100_000 }, { qty: "1", harga_satuan: 50_000 }], diskon: 10_001, ongkir: 25_000 });
    expect(h.baris.map((b) => b.diskon_bagian)).toEqual([2_500, 5_001, 2_500, 0]);
    expect(h.baris.map((b) => b.jumlah)).toEqual([47_500, 94_999, 47_500, 25_000]);
    expect(h.baris[3]).toMatchObject({ no_baris: 4, jenis_baris: "ongkir", qty: "1.000", harga_satuan: 25_000, bruto: 25_000 });
    expect(h.total).toBe(200_000 - 10_001 + 25_000);
  });
  it("ties go to the lowest no_baris", () => {
    const h = hitungNota({ pajak, jenis_nota: "eceran", baris: [{ qty: "1", harga_satuan: 50_000 }, { qty: "1", harga_satuan: 50_000 }], diskon: 1, ongkir: 0 });
    expect(h.baris.map((b) => b.diskon_bagian)).toEqual([1, 0]);
  });
  it("a discount equal to the subtotal is allowed when ongkir keeps the total > 0; zero-price lines get no share", () => {
    const h = hitungNota({ pajak, jenis_nota: "eceran", baris: [{ qty: "1", harga_satuan: 0 }, { qty: "2", harga_satuan: 7_000 }], diskon: 14_000, ongkir: 5_000 });
    expect(h.baris.map((b) => b.jumlah)).toEqual([0, 0, 5_000]);
    expect(h.baris[0]).toMatchObject({ harga_jual: 0, dpp_nilai_lain: 0, ppn: 0, pembulatan: 0 });
    expect(h.total).toBe(5_000);
  });
  it("no ongkir line when ongkir = 0", () => {
    const h = hitungNota({ pajak, jenis_nota: "eceran", baris: [{ qty: "1", harga_satuan: 5_000 }], diskon: 0, ongkir: 0 });
    expect(h.baris).toHaveLength(1);
  });
});

describe("refusal codes (3.6)", () => {
  it.each(kasusGalatNota())("%s -> %j", (_n, masukan, kode) => {
    expect(kodeGalat(() => hitungNota(masukan as MasukanHitungNota))).toBe(kode);
  });
  it("line refusals name the line", () => {
    expect.assertions(2); // fails if nothing is thrown (review finding)
    try {
      hitungNota({ pajak: pajakNota("urutan_coretax"), jenis_nota: "eceran", baris: [{ qty: "1", harga_satuan: 1 }, { qty: "x", harga_satuan: 1 }], diskon: 0, ongkir: 0 });
    } catch (e) {
      expect(e).toBeInstanceOf(GalatHitung);
      expect((e as GalatHitung).rincian).toEqual({ baris: 2 });
    }
  });
  it("3.4 as written refuses some D <= ΣG: the leftover goes whole to the largest line (SPEC-QUESTION)", () => {
    const pajak = pajakNota("urutan_coretax");
    const nota = (g: number[], diskon: number) => () =>
      hitungNota({ pajak, jenis_nota: "faktur_pajak", baris: g.map((h) => ({ qty: "1", harga_satuan: h })), diskon, ongkir: 10 });
    expect(kodeGalat(nota([1, 1, 1], 2))).toBe("DISKON_TIDAK_VALID"); // floor shares 0,0,0; leftover 2 -> line 1 jumlah −1
    expect(kodeGalat(nota([10_000, 1, 1, 1, 1], 10_003))).toBe("DISKON_TIDAK_VALID"); // 9,996 + 7 > 10,000
    expect(nota([1, 1, 1], 1)().baris.map((b) => b.jumlah)).toEqual([0, 1, 1, 10]);
    expect(nota([10_000, 1, 1, 1, 1], 10_000)().baris.map((b) => b.diskon_bagian)).toEqual([10_000, 0, 0, 0, 0, 0]);
  });
});
