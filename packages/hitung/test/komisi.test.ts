// hitungKomisi (spec 3.6 [rev 3.52], decisions 383, 387, 388): the commission of a nota is the price difference against
// the recipient's own tier price, netted over the nota, without its PPN on a PKP store unless selisih_penuh. The SQL
// twin hitung_komisi is compared with this in db/tests/komisi-silang.test.ts.
import { describe, expect, it } from "vitest";
import { GalatHitung, type MasukanHitungKomisi, hitungKomisi, hitungNota, potongKomisi } from "../src/index.ts";
import { pajakDasar, pajakNota } from "./acak.ts";

const coretax = pajakDasar("urutan_coretax");
const kode = (f: () => unknown): string => {
  try {
    f();
  } catch (e) {
    if (e instanceof GalatHitung) return `${e.kode}${e.rincian ? JSON.stringify(e.rincian) : ""}`;
    throw e;
  }
  return "";
};

describe("hitungKomisi: the worked example of decision 383", () => {
  const baris = [{ jumlah: 111_000, qty: "1", harga_dasar: 99_900 }];
  it("PKP, urutan_coretax, 12 % x 11/12: selisih 11,100, komisi 10,000 (the PPN 1,100 stays with the store)", () => {
    expect(hitungKomisi({ pajak: coretax, selisih_penuh: false, baris })).toEqual({ selisih: 11_100, komisi: 10_000 });
  });
  it("urutan_brief gives the same 10,000 here", () => {
    expect(hitungKomisi({ pajak: pajakDasar("urutan_brief"), selisih_penuh: false, baris })).toEqual({ selisih: 11_100, komisi: 10_000 });
  });
  it("komisi_selisih_penuh: the whole difference, 11,100", () => {
    expect(hitungKomisi({ pajak: coretax, selisih_penuh: true, baris })).toEqual({ selisih: 11_100, komisi: 11_100 });
  });
  it("not PKP: 11,100 either way", () => {
    for (const penuh of [false, true]) {
      expect(hitungKomisi({ pajak: pajakDasar("urutan_coretax", false), selisih_penuh: penuh, baris })).toEqual({ selisih: 11_100, komisi: 11_100 });
    }
  });
  it("the line's jumlah is hitungNota's: one line at 111,000 against 99,900", () => {
    const n = hitungNota({ pajak: pajakNota("urutan_coretax"), jenis_nota: "eceran", baris: [{ qty: "1", harga_satuan: 111_000 }], diskon: 0, ongkir: 0 });
    expect(hitungKomisi({ pajak: coretax, selisih_penuh: false, baris: [{ jumlah: n.baris[0]!.jumlah, qty: n.baris[0]!.qty, harga_dasar: 99_900 }] }).komisi)
      .toBe(10_000);
  });
});

describe("hitungKomisi: the lines", () => {
  it("a fractional qty: 2.5 at 111,000 against 99,900 -> dasar bb(2500 x 99,900, 1000) = 249,750, selisih 27,750, komisi 25,000", () => {
    expect(hitungKomisi({ pajak: coretax, selisih_penuh: false, baris: [{ jumlah: 277_500, qty: "2.5", harga_dasar: 99_900 }] }))
      .toEqual({ selisih: 27_750, komisi: 25_000 });
  });
  it("a fractional qty rounds half up like a bruto: 0.333 x 1,000 = 333; 0.0005-like halves (0.001 x 500 = 0.5 -> 1)", () => {
    expect(hitungKomisi({ pajak: coretax, selisih_penuh: true, baris: [{ jumlah: 400, qty: "0.333", harga_dasar: 1000 }] }))
      .toEqual({ selisih: 67, komisi: 67 });
    expect(hitungKomisi({ pajak: coretax, selisih_penuh: true, baris: [{ jumlah: 2, qty: "0.001", harga_dasar: 500 }] }))
      .toEqual({ selisih: 1, komisi: 1 });
  });
  it("a line below the recipient's price nets against one above: +11,100 − 5,550 = 5,550 -> komisi 5,000", () => {
    expect(hitungKomisi({ pajak: coretax, selisih_penuh: false, baris: [
      { jumlah: 111_000, qty: "1", harga_dasar: 99_900 }, { jumlah: 50_000, qty: "1", harga_dasar: 55_550 }] }))
      .toEqual({ selisih: 5_550, komisi: 5_000 });
  });
  it("selisih 0 or below gives komisi 0 (the negative selisih is reported)", () => {
    expect(hitungKomisi({ pajak: coretax, selisih_penuh: false, baris: [{ jumlah: 99_900, qty: "1", harga_dasar: 99_900 }] }))
      .toEqual({ selisih: 0, komisi: 0 });
    expect(hitungKomisi({ pajak: coretax, selisih_penuh: true, baris: [{ jumlah: 90_000, qty: "1", harga_dasar: 99_900 }] }))
      .toEqual({ selisih: -9_900, komisi: 0 });
  });
  it("harga_dasar null (the unit has no price): that line gives no difference", () => {
    expect(hitungKomisi({ pajak: coretax, selisih_penuh: false, baris: [{ jumlah: 111_000, qty: "1", harga_dasar: null }] }))
      .toEqual({ selisih: 0, komisi: 0 });
    expect(hitungKomisi({ pajak: coretax, selisih_penuh: false, baris: [
      { jumlah: 500_000, qty: "3", harga_dasar: null }, { jumlah: 111_000, qty: "1", harga_dasar: 99_900 }] }))
      .toEqual({ selisih: 11_100, komisi: 10_000 });
  });
  it("the smallest difference: selisih 1 -> komisi bb(1 x 120,000, 133,200) = 1 (a positive selisih never rounds to 0)", () => {
    expect(hitungKomisi({ pajak: coretax, selisih_penuh: false, baris: [{ jumlah: 1, qty: "1", harga_dasar: 0 }] }))
      .toEqual({ selisih: 1, komisi: 1 });
  });
});

describe("hitungKomisi: refusals (the same codes as hitung_komisi)", () => {
  const sah: MasukanHitungKomisi = { pajak: coretax, selisih_penuh: false, baris: [{ jumlah: 1000, qty: "1", harga_dasar: 900 }] };
  const ubah = (o: Record<string, unknown>) => ({ ...sah, ...o }) as unknown as MasukanHitungKomisi;
  const baris = (b: unknown) => ubah({ baris: [b] });
  it.each([
    ["not an object", null, "MUATAN_TIDAK_VALID"],
    ["bad pajak", ubah({ pajak: { ...coretax, tarif_ppn_bp: -1 } }), "PENGATURAN_PAJAK_TIDAK_DIDUKUNG"],
    ["selisih_penuh missing", ubah({ selisih_penuh: undefined }), "MUATAN_TIDAK_VALID"],
    ["baris not an array", ubah({ baris: {} }), "MUATAN_TIDAK_VALID"],
    ["no line", ubah({ baris: [] }), "BARIS_KOSONG"],
    ["151 lines", ubah({ baris: Array.from({ length: 151 }, () => sah.baris[0]) }), "BARIS_TERLALU_BANYAK"],
    ["a line not an object", baris(5), 'MUATAN_TIDAK_VALID{"baris":1}'],
    ["jumlah negative", baris({ jumlah: -1, qty: "1", harga_dasar: 1 }), 'MUATAN_TIDAK_VALID{"baris":1}'],
    ["jumlah fractional", baris({ jumlah: 1.5, qty: "1", harga_dasar: 1 }), 'MUATAN_TIDAK_VALID{"baris":1}'],
    ["jumlah above 9e12", baris({ jumlah: 9_000_000_000_001, qty: "1", harga_dasar: 1 }), 'MUATAN_TIDAK_VALID{"baris":1}'],
    ["qty 0", baris({ jumlah: 1, qty: "0", harga_dasar: 1 }), 'QTY_TIDAK_VALID{"baris":1}'],
    ["qty a number", baris({ jumlah: 1, qty: 1, harga_dasar: 1 }), 'QTY_TIDAK_VALID{"baris":1}'],
    ["harga_dasar a string", baris({ jumlah: 1, qty: "1", harga_dasar: "1" }), 'HARGA_TIDAK_VALID{"baris":1}'],
    ["harga_dasar negative", baris({ jumlah: 1, qty: "1", harga_dasar: -1 }), 'HARGA_TIDAK_VALID{"baris":1}'],
    ["a recipient's line above 9e12", baris({ jumlah: 1, qty: "2", harga_dasar: 9_000_000_000_000 }), "TOTAL_TIDAK_VALID"],
    ["Σ jumlah above 9e12", ubah({ baris: [{ jumlah: 9_000_000_000_000, qty: "1", harga_dasar: null }, { jumlah: 1, qty: "1", harga_dasar: null }] }),
      "TOTAL_TIDAK_VALID"],
  ])("%s", (_n, m, harap) => {
    expect(kode(() => hitungKomisi(m as MasukanHitungKomisi))).toBe(harap);
  });
});

// [rev 3.53] (decision 390) the PPh 21 withheld from a commission payment; SQL twin potong_komisi
// (db/tests/komisi-silang.test.ts compares them).
describe("potongKomisi", () => {
  it("the fixtures of decision 390", () => {
    expect(potongKomisi(10_000, 50, 500)).toEqual({ pph21: 250, neto: 9_750 });
    expect(potongKomisi(11_100, 50, 500)).toEqual({ pph21: 278, neto: 10_822 }); // 277.5 rounds half up
    expect(potongKomisi(1, 50, 500)).toEqual({ pph21: 0, neto: 1 });
    expect(potongKomisi(10_000, 50, 0)).toEqual({ pph21: 0, neto: 10_000 });
    expect(potongKomisi(10_000, 0, 500)).toEqual({ pph21: 0, neto: 10_000 });
    expect(potongKomisi(0, 50, 500)).toEqual({ pph21: 0, neto: 0 });
    expect(potongKomisi(9_000_000_000_000, 100, 10_000)).toEqual({ pph21: 9_000_000_000_000, neto: 0 });
    expect(potongKomisi(19, 50, 500)).toEqual({ pph21: 0, neto: 19 }); // 0.475 rounds down
    expect(potongKomisi(20, 50, 500)).toEqual({ pph21: 1, neto: 19 }); // 0.5 rounds up
  });
  it("refuses with the codes of potong_komisi, bruto first", () => {
    expect(kode(() => potongKomisi(-1, 50, 500))).toBe("KOMISI_TIDAK_VALID");
    expect(kode(() => potongKomisi(1.5, 50, 500))).toBe("KOMISI_TIDAK_VALID");
    expect(kode(() => potongKomisi(9_000_000_000_001, 50, 500))).toBe("KOMISI_TIDAK_VALID");
    expect(kode(() => potongKomisi(-1, 101, 500))).toBe("KOMISI_TIDAK_VALID");
    expect(kode(() => potongKomisi(1, 101, 500))).toBe("PENGATURAN_PAJAK_TIDAK_DIDUKUNG");
    expect(kode(() => potongKomisi(1, -1, 500))).toBe("PENGATURAN_PAJAK_TIDAK_DIDUKUNG");
    expect(kode(() => potongKomisi(1, 50, 10_001))).toBe("PENGATURAN_PAJAK_TIDAK_DIDUKUNG");
    expect(kode(() => potongKomisi(1, 50, 2.5))).toBe("PENGATURAN_PAJAK_TIDAK_DIDUKUNG");
  });
});
