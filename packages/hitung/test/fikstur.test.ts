// The 9 calculation fixtures of the owner's brief, section 7 (spec 10.1 fikstur.test.ts).
import { describe, expect, it } from "vitest";
import {
  GalatHitung,
  bagiOngkir,
  bagiOngkosAngkut,
  biayaPerLembar,
  grossUpKomisi,
  hargaSebelumPpn,
  hitungNota,
  hitungPembelian,
  marginPermil,
  ongkosAngkut,
  pecahPpn,
  pphBadanFasilitas,
  ppnBulanan,
} from "../src/index.ts";
import { pajakDasar, pajakNota } from "./acak.ts";

const CORETAX = pajakDasar("urutan_coretax");
const BRIEF = pajakDasar("urutan_brief");
const URUTAN = [
  ["urutan_coretax", CORETAX],
  ["urutan_brief", BRIEF],
] as const;

describe("fixture 1: nota total 4,820,000", () => {
  it.each(URUTAN)("%s: HJ 4,342,342, DPP 3,980,480, PPN 477,658, P 0", (_n, pajak) => {
    expect(pecahPpn(4_820_000, pajak)).toEqual({ harga_jual: 4_342_342, dpp_nilai_lain: 3_980_480, ppn: 477_658, pembulatan: 0 });
  });
});

describe("fixture 2: Koreksi 2,985,000 -> 2,485,000", () => {
  it.each(URUTAN)("%s: PPN 295,811 − 246,261 = 49,550; refund 500,000", (_n, pajak) => {
    const lama = pecahPpn(2_985_000, pajak);
    const baru = pecahPpn(2_485_000, pajak);
    expect(lama.ppn).toBe(295_811);
    expect(baru.ppn).toBe(246_261);
    expect(lama.ppn - baru.ppn).toBe(49_550);
    // The refund from the two notas as hitungNota computes them (not arithmetic on constants).
    const nota = (harga: number) =>
      hitungNota({ pajak: { ...pajakNota(pajak.aturan_pembulatan) }, jenis_nota: "eceran", baris: [{ qty: "1", harga_satuan: harga }], diskon: 0, ongkir: 0 });
    const notaLama = nota(2_985_000);
    const notaBaru = nota(2_485_000);
    expect(notaLama.ppn - notaBaru.ppn).toBe(49_550);
    expect(notaLama.total - notaBaru.total).toBe(500_000);
  });
});

describe("fixture 3: sales return 596,000", () => {
  it.each(URUTAN)("%s: PPN 59,063, HJ 536,937", (_n, pajak) => {
    const s = pecahPpn(596_000, pajak);
    expect(s.ppn).toBe(59_063);
    expect(s.harga_jual).toBe(536_937);
  });
});

describe("fixture 4: purchase 80 × 209,000 + 100 × 181,000, freight by volume", () => {
  it("hargaSebelumPpn(34,820,000) = 31,369,369, PPN 3,450,631", () => {
    expect(80 * 209_000 + 100 * 181_000).toBe(34_820_000);
    expect(hargaSebelumPpn(34_820_000)).toBe(31_369_369);
    expect(34_820_000 - hargaSebelumPpn(34_820_000)).toBe(3_450_631);
  });
  it("ongkosAngkut(6995, 700,000, 25,000) = 4,921,500", () => {
    expect(ongkosAngkut(6995, 700_000, 25_000)).toBe(4_921_500);
  });
  it("bagiOngkosAngkut(4,921,500, [3.57200, 3.42300]) = [2,513,167, 2,408,333]", () => {
    expect(bagiOngkosAngkut(4_921_500, ["3.57200", "3.42300"])).toEqual([2_513_167, 2_408_333]);
  });
  it("per sheet 31,415 and 24,083; modal 219,703 and 187,146", () => {
    expect(biayaPerLembar(2_513_167, 80)).toBe(31_415);
    expect(biayaPerLembar(2_408_333, 100)).toBe(24_083);
    expect(modalFikstur4()).toEqual([219_703, 187_146]);
  });
});

/** Fixture 4's modal per sheet, derived from hitungPembelian and bagiOngkir (no constants). */
function modalFikstur4(): number[] {
  const p = hitungPembelian({
      pajak: CORETAX,
      supplier_pkp: true,
      harga_termasuk_ppn: true,
      baris: [
        { qty: "80", isi: "1", harga_satuan: 209_000 },
        { qty: "100", isi: "1", harga_satuan: 181_000 },
      ],
    });
    expect(p.harga_jual).toBe(31_369_369);
    expect(p.ppn).toBe(3_450_631);
    expect(p.baris.map((b) => b.biaya_satuan)).toEqual([188_288, 163_063]);
    const o = bagiOngkir({
      nilai_dibagi: 4_921_500,
      metode: "volume",
      baris: [
        { qty_dasar: "80", volume_m3: "0.04465" },
        { qty_dasar: "100", volume_m3: "0.03423" },
      ],
    });
    expect(o.baris.map((b) => b.ongkir_satuan)).toEqual([31_415, 24_083]);
  return p.baris.map((b, i) => b.biaya_satuan + o.baris[i]!.ongkir_satuan);
}

describe("fixture 5: purchase return 4 × 209,000 = 836,000", () => {
  it("before PPN 753,153, PPN 82,847; stock out 878,812, freight part 125,659", () => {
    expect(hargaSebelumPpn(836_000)).toBe(753_153);
    expect(836_000 - hargaSebelumPpn(836_000)).toBe(82_847);
    const keluar = 4 * modalFikstur4()[0]!; // the layer's modal as computed, not the literal 219,703
    expect(keluar).toBe(878_812);
    expect(keluar - hargaSebelumPpn(836_000)).toBe(125_659);
    expect(4 * 31_415).toBe(125_660); // not sheets × freight per sheet (proposal 6 point 5)
  });
});

describe("fixture 6: margin", () => {
  it.each(URUTAN)("%s: HJ(270,000) 243,243, profit 23,540, marginPermil 97 (9.7 %%)", (_n, pajak) => {
    const hj = pecahPpn(270_000, pajak).harga_jual;
    const modal = modalFikstur4()[0]!;
    expect(hj).toBe(243_243);
    expect(hj - modal).toBe(23_540);
    expect(marginPermil(hj, modal)).toBe(97);
  });
});

describe("fixture 7: commission gross-up", () => {
  it.each([
    [1_160_000, 250, 1_189_744, 29_744],
    [240_000, 300, 247_423, 7_423],
    [600_000, 250, 615_385, 15_385],
  ])("grossUpKomisi(%i, %i bp) = %i / %i", (diterima, bp, bruto, pph) => {
    expect(grossUpKomisi(diterima, bp)).toEqual({ bruto, pph });
  });
});

describe("fixture 8: monthly PPN", () => {
  it("output 64,130,000, input 46,750,000, payable 17,380,000", () => {
    expect(ppnBulanan([19_250_000, 44_913_000, -33_000], 46_750_000)).toEqual({
      keluaran: 64_130_000,
      masukan: 46_750_000,
      kurang_bayar: 17_380_000,
    });
  });
});

describe("fixture 9: yearly PPh badan with the facility", () => {
  it("share 651,428,571; 71,657,143 + 65,685,714 = 137,342,857", () => {
    expect(pphBadanFasilitas(7_000_000_000, 950_000_000)).toEqual({
      bagian_fasilitas: 651_428_571,
      pajak_fasilitas: 71_657_143,
      sisa: 298_571_429,
      pajak_sisa: 65_685_714,
      pajak: 137_342_857,
    });
  });
});

describe("pphBadanFasilitas: the Pasal 31E limits the builder added (SPEC-QUESTION in pph.ts)", () => {
  const kode = (f: () => unknown) => {
    try {
      f();
    } catch (e) {
      if (e instanceof GalatHitung) return e.kode;
      throw e;
    }
    return "";
  };
  it("turnover <= Rp 4.8 billion: the whole pkp gets the facility (share capped at pkp)", () => {
    expect(pphBadanFasilitas(4_800_000_000, 300_000_000)).toEqual({ bagian_fasilitas: 300_000_000, pajak_fasilitas: 33_000_000, sisa: 0, pajak_sisa: 0, pajak: 33_000_000 });
    expect(pphBadanFasilitas(1_000_000_000, 123_456_789)).toEqual({ bagian_fasilitas: 123_456_789, pajak_fasilitas: 13_580_247, sisa: 0, pajak_sisa: 0, pajak: 13_580_247 });
  });
  it("turnover above Rp 50 billion: no facility (share 0), all at 22 %; exactly 50 billion still gets it", () => {
    expect(pphBadanFasilitas(50_000_000_001, 1_000_000_000)).toEqual({ bagian_fasilitas: 0, pajak_fasilitas: 0, sisa: 1_000_000_000, pajak_sisa: 220_000_000, pajak: 220_000_000 });
    expect(pphBadanFasilitas(50_000_000_000, 1_000_000_000)).toEqual({ bagian_fasilitas: 96_000_000, pajak_fasilitas: 10_560_000, sisa: 904_000_000, pajak_sisa: 198_880_000, pajak: 209_440_000 });
  });
  it("pkp = 0 gives 0; pkp < 0 (a loss) and turnover <= 0 are refused MUATAN_TIDAK_VALID", () => {
    expect(pphBadanFasilitas(7_000_000_000, 0)).toEqual({ bagian_fasilitas: 0, pajak_fasilitas: 0, sisa: 0, pajak_sisa: 0, pajak: 0 });
    expect(kode(() => pphBadanFasilitas(7_000_000_000, -1))).toBe("MUATAN_TIDAK_VALID");
    expect(kode(() => pphBadanFasilitas(0, 1))).toBe("MUATAN_TIDAK_VALID");
  });
});

describe("TS-only helpers refuse a result above 9e12 with their own code, never a RangeError (review finding)", () => {
  const kode = (f: () => unknown) => {
    try {
      f();
    } catch (e) {
      if (e instanceof GalatHitung) return e.kode;
      throw e;
    }
    return "";
  };
  it("grossUpKomisi: KOMISI_TIDAK_VALID; the largest accepted gross is 9e12", () => {
    expect(kode(() => grossUpKomisi(9_000_000_000_000, 9999))).toBe("KOMISI_TIDAK_VALID");
    expect(kode(() => grossUpKomisi(9_000_000_000_000, 1))).toBe("KOMISI_TIDAK_VALID");
    expect(grossUpKomisi(900_000_000, 9000)).toEqual({ bruto: 9_000_000_000, pph: 8_100_000_000 });
    expect(grossUpKomisi(1, 9999)).toEqual({ bruto: 10_000, pph: 9_999 });
  });
  it("ongkosAngkut: MUATAN_TIDAK_VALID", () => {
    expect(kode(() => ongkosAngkut(9_000_000_000_000, 9_000_000_000_000, 0))).toBe("MUATAN_TIDAK_VALID");
    expect(kode(() => ongkosAngkut(1000, 9_000_000_000_000, 1))).toBe("MUATAN_TIDAK_VALID");
    expect(ongkosAngkut(1000, 9_000_000_000_000, 0)).toBe(9_000_000_000_000);
  });
  it("ppnBulanan: a keluaran sum beyond ±9e12 is MUATAN_TIDAK_VALID", () => {
    expect(kode(() => ppnBulanan(Array.from({ length: 2000 }, () => 9_000_000_000_000), 0))).toBe("MUATAN_TIDAK_VALID");
    expect(kode(() => ppnBulanan([9_000_000_000_000, 1], 0))).toBe("MUATAN_TIDAK_VALID");
    expect(ppnBulanan([9_000_000_000_000], -9_000_000_000_000)).toEqual({ keluaran: 9_000_000_000_000, masukan: -9_000_000_000_000, kurang_bayar: 18_000_000_000_000 });
  });
});

describe("Rp 5,000 (spec 3.2)", () => {
  it("Coretax order: HJ 4,505, DPP 4,130, PPN 496, P −1", () => {
    expect(pecahPpn(5_000, CORETAX)).toEqual({ harga_jual: 4_505, dpp_nilai_lain: 4_130, ppn: 496, pembulatan: -1 });
  });
  it("brief order: PPN 495, P 0", () => {
    expect(pecahPpn(5_000, BRIEF)).toEqual({ harga_jual: 4_505, dpp_nilai_lain: 4_130, ppn: 495, pembulatan: 0 });
  });
});
