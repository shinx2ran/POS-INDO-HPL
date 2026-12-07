// Codes typed the way cashiers type them (spec 8.5.3, rev 3.4, decisions 146-150): joined
// ("tsp02"), with leading zeros dropped ("th 48"), with a letter slipped ("th001as"), and the
// rev 3.4 synonyms. The catalogue is made up, shaped like the 7 Dec measurement on the owner's list
// (vendor codes inside names: "TS P02 Solid", "TA 19 128 mm", "TH 001 AA", "S-KT 0702"); no real
// product names. Each case was measured on the real list before the change (12.2 #146-#150).
import { describe, expect, it } from "vitest";
import { buatIndeks, cari, type ItemCari, type OpsiCari } from "../src/index.ts";

let n = 0;
const x = (nama: string, lain: Partial<ItemCari> = {}): ItemCari => ({ id: `k${++n}`, kode: `BRG-${String(n).padStart(4, "0")}`, nama, tokoId: "cv", ...lain });
const KATALOG: ItemCari[] = [
  x("TS P02 Solid"),
  x("TS P02G Solid"),
  x("TS P203 Pattern"),
  x("TS P12 Solid"),
  x("TS E146 Woodgrain"),
  x("TA 19 96 mm Silver"),
  x("TA 19 128 mm Silver"),
  x("TA 19 160 mm Silver"),
  x("TA 49 Gold 192 mm"),
  x("TH 001 AA"),
  x("TH 101 AA"),
  x("TH 109 AA"),
  x("TH 048 AA"),
  x("TH 004 AA"),
  x("JH 123 WL"),
  x("JH 1215 BL"),
  x("FHD 127 SS"),
  x("Kertas Dinding Teraso S-KT 0702"),
  x("Rel Laci Tarik 45 cm FE36"),
  x("Rel Laci Tarik 50 cm FE36"),
  x("Trafo Lampu 5A"),
  x("Trafo Lampu 15A"),
  x("Panel Dinding Antik Y 05"),
  x("List Plat Emas 2CM"),
  x("List Plat Hitam 2,5 cm"),
  x("List Plafon Tembok W02"),
  x("Engsel Sendok Lurus ET01A"),
  x("Engsel Pintu 1 inch"),
  x("Engsel Pintu 16 mm"),
  x("Multi 5 mm Lokal"),
  x("Multiplek 9 mm Meranti"),
  x("Triplek 3 mm"),
  x("Gergaji Multifungsi"),
  x("Skrup 3/4 (Bungkus)"),
  x("Knob 906 Miror Gold"),
  x("Handle Cermin Twin"),
  x("Silikone Putih Non Asam"),
  x("Penembak Silicone"),
  x("Lem Dinding Lama", { namaLain: ["LEM DD 07 LAMA"] }),
];
const ix = buatIndeks(KATALOG);
const nama = (q: string, opsi: OpsiCari = {}): string[] => cari(ix, q, opsi).hasil.map((h) => h.item.nama);
const potong = (q: string): string[] => {
  const h = cari(ix, q).hasil[0]!;
  return h.sorot.filter((s) => s.bidang === "nama").map((s) => h.item.nama.slice(s.mulai, s.akhir));
};

describe("a code typed joined (S1)", () => {
  it("'tsp02', 'ta19128', 'tse146' find the item; the matched span is bold token by token", () => {
    expect(nama("tsp02").slice(0, 2).sort()).toEqual(["TS P02 Solid", "TS P02G Solid"]);
    expect(cari(ix, "tsp02").hasil[0]!.tingkat).toBe("persis");
    expect(nama("ta19128")).toEqual(["TA 19 128 mm Silver"]);
    expect(nama("tse146")).toEqual(["TS E146 Woodgrain"]);
    expect(potong("ta19128")).toEqual(["TA", "19", "128"]);
    expect(potong("tse146")).toEqual(["TS", "E146"]);
  });
  it("ending inside a token is AWALAN: 'tsp2' finds TS P203, not TS P02", () => {
    const r = cari(ix, "tsp2");
    expect(r.hasil.map((h) => h.item.nama)).toEqual(["TS P203 Pattern"]);
    expect(r.hasil[0]!.tingkat).toBe("awalan");
    expect(potong("tsp2")).toEqual(["TS", "P2"]);
  });
  it("'ta19' still lists every TA 19 item first (the word-by-word match is as good)", () => {
    expect(nama("ta19").slice(0, 3).sort()).toEqual(["TA 19 128 mm Silver", "TA 19 160 mm Silver", "TA 19 96 mm Silver"]);
  });
  it("only from a token start: 'sp02' is not a joined match, only a one-letter guess", () => {
    const r = cari(ix, "sp02");
    expect(r.perkiraan).toBe(true);
    expect(r.hasil.map((h) => h.item.nama).sort()).toEqual(["TS P02 Solid", "TS P02G Solid"]);
  });
  it("an old name counts too, below the name", () => {
    expect(nama("dd07")).toEqual(["Lem Dinding Lama"]);
    expect(cari(ix, "dd07").hasil[0]!.bidangLain).toEqual(["namaLain"]);
  });
});

describe("a letter slipped in a code, only when nothing matched (S2)", () => {
  it.each([
    ["th001as", "TH 001 AA"],
    ["jhh123wl", "JH 123 WL"],
    ["ghd127ss", "FHD 127 SS"],
  ])("%j -> %j, marked perkiraan", (q, item) => {
    const r = cari(ix, q);
    expect(r.hasil.map((h) => h.item.nama)).toEqual([item]);
    expect(r.perkiraan).toBe(true);
    expect(r.hasil[0]!.perkiraan).toBe(true);
    expect(r.hasil[0]!.tingkat).toBe("mirip");
  });
  it("'fw36' -> both FE36 rails; the slipped span is bold", () => {
    const r = cari(ix, "fw36");
    expect(r.hasil.map((h) => h.item.nama).sort()).toEqual(["Rel Laci Tarik 45 cm FE36", "Rel Laci Tarik 50 cm FE36"]);
    expect(r.hasil.every((h) => h.perkiraan)).toBe(true);
    expect(potong("fw36")).toEqual(["FE36"]);
  });
  it("a digit is never edited: 'th002aa', 'jh124wl' and 'fe37' find nothing", () => {
    for (const q of ["th002aa", "jh124wl", "fe37"]) expect(cari(ix, q).hasil, q).toEqual([]);
  });
  it("not when something matched, not without digits, not below 4 characters", () => {
    expect(cari(ix, "th001aa").perkiraan).toBe(false);
    expect(cari(ix, "tsp02").hasil.every((h) => !h.perkiraan)).toBe(true);
    expect(cari(ix, "trafx").perkiraan).toBe(false); // letters only: the ordinary typo rules (Trafo, MIRIP)
    expect(cari(ix, "trafx").hasil[0]!.tingkat).toBe("mirip");
    expect(cari(ix, "jx1").hasil).toEqual([]);
  });
  it("searches the code too", () => {
    const r = cari(ix, "brh0001");
    expect(r.perkiraan).toBe(true);
    expect(r.hasil.map((h) => h.item.kode)).toEqual(["BRG-0001"]);
  });
});

describe("leading zeros (S3)", () => {
  it("'th 48', '702', 'th 1 aa' find the zero-padded code", () => {
    expect(nama("th 48")).toEqual(["TH 048 AA"]);
    expect(nama("702")).toEqual(["Kertas Dinding Teraso S-KT 0702"]);
    expect(nama("th 1 aa")[0]).toBe("TH 001 AA");
    expect(nama("th 1 aa")).toContain("TH 101 AA");
    expect(nama("th 4")[0]).toBe("TH 004 AA");
    expect(nama("th 4")).toContain("TH 048 AA");
  });
  it("below the same number written plainly: 'list 2' keeps 2CM above W02, '5a' keeps Trafo 5A first", () => {
    const l = nama("list 2");
    expect(l[0]).toBe("List Plat Emas 2CM");
    expect(l.indexOf("List Plafon Tembok W02")).toBeGreaterThan(0);
    expect(nama("5a")[0]).toBe("Trafo Lampu 5A");
    expect(nama("5a")).toContain("Panel Dinding Antik Y 05");
  });
  it("'engsel 1': the plain 1 inch item first, the ET01 item next, then 16 mm", () => {
    expect(nama("engsel 1")).toEqual(["Engsel Pintu 1 inch", "Engsel Sendok Lurus ET01A", "Engsel Pintu 16 mm"]);
  });
});

describe("rev 3.4 synonyms (S4)", () => {
  it("'multi' is the plywood family; a short member matches only an equal word", () => {
    const m = nama("multi");
    expect(m.slice(0, 3).sort()).toEqual(["Multi 5 mm Lokal", "Multiplek 9 mm Meranti", "Triplek 3 mm"]);
    expect(m[m.length - 1]).toBe("Gergaji Multifungsi"); // typed "multi" starts it: a direct prefix, ranked last
    expect(nama("triplek")).not.toContain("Gergaji Multifungsi");
    expect(nama("triplek 5")).toEqual(["Multi 5 mm Lokal"]);
  });
  it("'bks', 'mirror', 'silicon'", () => {
    expect(nama("bks")).toEqual(["Skrup 3/4 (Bungkus)"]);
    expect(new Set(nama("mirror"))).toEqual(new Set(["Knob 906 Miror Gold", "Handle Cermin Twin"]));
    expect(new Set(nama("silicon"))).toEqual(new Set(["Silikone Putih Non Asam", "Penembak Silicone"]));
  });
});

describe("several items match a code equally (S6)", () => {
  it("jumlahSetara counts the rows as good as the first", () => {
    expect(cari(ix, "tsp02").jumlahSetara).toBe(2);
    expect(cari(ix, "ta19").jumlahSetara).toBe(3);
    expect(cari(ix, "ta19128").jumlahSetara).toBe(1);
    expect(cari(ix, "").jumlahSetara).toBe(0);
  });
});
