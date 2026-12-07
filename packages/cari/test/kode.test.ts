// Codes typed the way cashiers type them (spec 8.5.3, rev 3.4, decisions 146-150): joined
// ("trk05"), with leading zeros dropped ("tk 48"), with a letter slipped ("tk001as"), and the
// rev 3.4 synonyms. The catalogue is invented: it has the shapes measured on the owner's list on
// 7 Dec (vendor codes inside names, two numbers in a row, a finish letter that is also a unit word),
// but its letter pairs, numbers and finish words are made up, and no name in it equals a name of
// that list (checked on 7 Dec, rev 3.4 review).
import { describe, expect, it } from "vitest";
import { buatIndeks, cari, type ItemCari, type OpsiCari } from "../src/index.ts";

let n = 0;
const x = (nama: string, lain: Partial<ItemCari> = {}): ItemCari => ({ id: `k${++n}`, kode: `BRG-${String(n).padStart(4, "0")}`, nama, tokoId: "cv", ...lain });
const KATALOG: ItemCari[] = [
  x("TR K05 Polos"),
  x("TR K05G Polos"),
  x("TR K503 Motif"),
  x("TR K15 Polos"),
  x("TR E176 Serat"),
  x("TB 17 96 mm Krom"),
  x("TB 17 128 mm Krom"),
  x("TB 17 160 mm Krom"),
  x("TB 47 Emas 192 mm"),
  x("TB 49 96 mm Nikel"),
  x("TK 001 AB"),
  x("TK 101 AB"),
  x("TK 109 AB"),
  x("TK 048 AB"),
  x("TK 004 AB"),
  x("TK 014 AB"),
  x("TK 014 G"),
  x("TK 014 D"),
  x("KH 123 WP"),
  x("KH 1215 BP"),
  x("FKD 127 SS"),
  x("KT 296 Putih"),
  x("TW KT2 96 Hitam"),
  x("Kertas Dinding Batu S-KR 0703"),
  x("Rel Laci Tarik 45 cm FR38"),
  x("Rel Laci Tarik 50 cm FR38"),
  x("Trafo Lampu 5A"),
  x("Trafo Lampu 15A"),
  x("Panel Dinding Antik Q 05"),
  x("List Plat Emas 2CM"),
  x("List Plat Hitam 2,5 cm"),
  x("List Plafon Tembok V02"),
  x("Engsel Sendok Lurus EK01A"),
  x("Engsel Pintu 1 inch"),
  x("Engsel Pintu 16 mm"),
  x("Multi 5 mm Biasa"),
  x("Multiplek 9 mm Meranti"),
  x("Triplek 3 mm"),
  x("Gergaji Multifungsi"),
  x("Skrup 3/4 (Bungkus)"),
  x("Tarikan 907 Miror Emas"),
  x("Handle Cermin Twin"),
  x("Silikone Putih Non Asam"),
  x("Pistol Silicone Besar"),
  x("Lem Dinding Lama", { namaLain: ["LEM DD 07 LAMA"] }),
];
const ix = buatIndeks(KATALOG);
const idDari = (nm: string): string => KATALOG.find((k) => k.nama === nm)!.id;
const nama = (q: string, opsi: OpsiCari = {}): string[] => cari(ix, q, opsi).hasil.map((h) => h.item.nama);
/** The bold parts of the name of one row (the first, or the row of `item`). */
const potong = (q: string, item?: string): string[] => {
  const r = cari(ix, q).hasil;
  const h = item === undefined ? r[0]! : r.find((b) => b.item.nama === item)!;
  return h.sorot.filter((s) => s.bidang === "nama").map((s) => h.item.nama.slice(s.mulai, s.akhir));
};

describe("a code typed joined (S1)", () => {
  it("'trk05', 'tb17128', 'tre176' find the item; the matched span is bold token by token", () => {
    expect(nama("trk05").slice(0, 2).sort()).toEqual(["TR K05 Polos", "TR K05G Polos"]);
    expect(cari(ix, "trk05").hasil[0]!.tingkat).toBe("persis");
    expect(nama("tb17128")).toEqual(["TB 17 128 mm Krom"]);
    expect(cari(ix, "tb17128").hasil[0]!.tingkat).toBe("persis");
    expect(nama("tre176")).toEqual(["TR E176 Serat"]);
    expect(potong("tb17128")).toEqual(["TB", "17", "128"]);
    expect(potong("tre176")).toEqual(["TR", "E176"]);
  });
  it("ending inside a token is AWALAN: 'trk50' finds TR K503", () => {
    const r = cari(ix, "trk50");
    expect(r.hasil[0]!.item.nama).toBe("TR K503 Motif");
    expect(r.hasil[0]!.tingkat).toBe("awalan");
    expect(potong("trk50")).toEqual(["TR", "K50"]);
  });
  it("'tb17' still lists every TB 17 item first (the word-by-word match is as good)", () => {
    expect(nama("tb17").slice(0, 3).sort()).toEqual(["TB 17 128 mm Krom", "TB 17 160 mm Krom", "TB 17 96 mm Krom"]);
  });
  it("only from a token start: 'rk05' is not a joined match, only a one-letter guess", () => {
    const r = cari(ix, "rk05");
    expect(r.perkiraan).toBe(true);
    expect(r.hasil.map((h) => h.item.nama).sort()).toEqual(["TR K05 Polos", "TR K05G Polos"]);
  });
  it("an old name counts too, below the name", () => {
    expect(nama("dd07")).toEqual(["Lem Dinding Lama"]);
    expect(cari(ix, "dd07").hasil[0]!.bidangLain).toEqual(["namaLain"]);
  });
  it("running from one number of the name into the next: only to a token end, and below a literal match", () => {
    // "kt296" reads "KT 296" as written; over "KT2 96" it runs from 2 into 96, so it ranks below.
    expect(nama("kt296")).toEqual(["KT 296 Putih", "TW KT2 96 Hitam"]);
    expect(cari(ix, "kt296").jumlahSetara).toBe(1);
  });
  it("stopping inside the next number is only a guess, never added by Enter: 'tb499', 'tb 171'", () => {
    const a = cari(ix, "tb499");
    expect(a.hasil.map((h) => h.item.nama)).toEqual(["TB 49 96 mm Nikel"]);
    expect(a.perkiraan).toBe(true);
    const b = cari(ix, "tb 171");
    expect(b.hasil.map((h) => h.item.nama).sort()).toEqual(["TB 17 128 mm Krom", "TB 17 160 mm Krom"]);
    expect(b.perkiraan).toBe(true);
    expect(b.hasil.every((h) => h.perkiraan)).toBe(true);
    // Not when anything matched as usual: "tb 17" finds the three TB 17 items.
    expect(cari(ix, "tb 17").perkiraan).toBe(false);
  });
});

describe("a letter slipped in a code, only when nothing matched (S2)", () => {
  it.each([
    ["tk001as", "TK 001 AB"],
    ["khh123wp", "KH 123 WP"],
    ["gkd127ss", "FKD 127 SS"],
  ])("%j -> %j, marked perkiraan", (q, item) => {
    const r = cari(ix, q);
    expect(r.hasil.map((h) => h.item.nama)).toEqual([item]);
    expect(r.perkiraan).toBe(true);
    expect(r.hasil[0]!.perkiraan).toBe(true);
    expect(r.hasil[0]!.tingkat).toBe("mirip");
  });
  it("'fw38' -> both FR38 rails; the slipped span is bold", () => {
    const r = cari(ix, "fw38");
    expect(r.hasil.map((h) => h.item.nama).sort()).toEqual(["Rel Laci Tarik 45 cm FR38", "Rel Laci Tarik 50 cm FR38"]);
    expect(r.hasil.every((h) => h.perkiraan)).toBe(true);
    expect(potong("fw38")).toEqual(["FR38"]);
  });
  it("the bold span follows the edit: a letter added ('ttrk05') or dropped ('kh123p')", () => {
    expect(potong("ttrk05", "TR K05 Polos")).toEqual(["TR", "K05"]);
    expect(cari(ix, "kh123p").perkiraan).toBe(true);
    expect(potong("kh123p")).toEqual(["KH", "123", "WP"]);
    expect(potong("tk001as")).toEqual(["TK", "001", "AB"]);
  });
  it("a digit is never edited: 'tk002ab', 'kh124wp' and 'fr37' find nothing", () => {
    for (const q of ["tk002ab", "kh124wp", "fr37"]) expect(cari(ix, q).hasil, q).toEqual([]);
  });
  it("not when something matched, not without digits, not below 4 characters", () => {
    expect(cari(ix, "tk001ab").perkiraan).toBe(false);
    expect(cari(ix, "trk05").hasil.every((h) => !h.perkiraan)).toBe(true);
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
  it("'tk 48', '703', 'tk 1 ab' find the zero-padded code", () => {
    expect(nama("tk 48")).toEqual(["TK 048 AB"]);
    expect(nama("703")).toEqual(["Kertas Dinding Batu S-KR 0703"]);
    expect(nama("tk 1 ab")[0]).toBe("TK 001 AB");
    expect(nama("tk 1 ab")).toContain("TK 101 AB");
    expect(nama("tk 4")[0]).toBe("TK 004 AB");
    expect(nama("tk 4")).toContain("TK 048 AB");
  });
  it("below the same number written plainly: 'list 2' keeps 2CM above V02, '5a' keeps Trafo 5A first", () => {
    const l = nama("list 2");
    expect(l[0]).toBe("List Plat Emas 2CM");
    expect(l.indexOf("List Plafon Tembok V02")).toBeGreaterThan(0);
    expect(nama("5a")[0]).toBe("Trafo Lampu 5A");
    expect(nama("5a")).toContain("Panel Dinding Antik Q 05");
  });
  it("'engsel 1': the plain 1 inch item first, the EK01 item next, then 16 mm", () => {
    expect(nama("engsel 1")).toEqual(["Engsel Pintu 1 inch", "Engsel Sendok Lurus EK01A", "Engsel Pintu 16 mm"]);
  });
  it("a finish letter that is also a unit word ('TK 014 G': grams) gets no better rank: 'tk 14' finds the three equally", () => {
    const frekuensi = { [idDari("TK 014 AB")]: 31, [idDari("TK 014 G")]: 16, [idDari("TK 014 D")]: 2 };
    const r = cari(ix, "tk 14", { frekuensi });
    expect(r.hasil.map((h) => h.item.nama)).toEqual(["TK 014 AB", "TK 014 G", "TK 014 D"]);
    expect(r.jumlahSetara).toBe(3);
    expect(r.hasil.every((h) => h.tingkat === "persis")).toBe(true);
  });
  it("joined and spaced typing agree: 'trk5' and 'skr703' find the zero-padded code (S1 with S3)", () => {
    const t = nama("trk5");
    expect(t.slice(0, 2).sort()).toEqual(["TR K05 Polos", "TR K05G Polos"]);
    expect(t[2]).toBe("TR K503 Motif");
    expect(nama("tr k5").slice(0, 2).sort()).toEqual(["TR K05 Polos", "TR K05G Polos"]);
    expect(nama("skr703")).toEqual(["Kertas Dinding Batu S-KR 0703"]);
    expect(potong("skr703")).toEqual(["S", "KR", "0703"]);
  });
  it("a typed number with some of the zeros: 'tk 01 ab' and 'tk01ab' find TK 001 AB first", () => {
    expect(nama("tk 01 ab")[0]).toBe("TK 001 AB");
    expect(nama("tk01ab")[0]).toBe("TK 001 AB");
    expect(cari(ix, "tk01ab").perkiraan).toBe(false);
    // The zeros say the number is complete: "tk 001" and "tk001" do not find TK 014 through its name
    // (the other rows are the codes BRG-001x, SEBAGIAN).
    for (const q of ["tk 001", "tk001"]) {
      const r = cari(ix, q).hasil;
      expect(r[0]!.item.nama, q).toBe("TK 001 AB");
      expect(r.slice(1).every((h) => h.tingkat === "sebagian"), q).toBe(true);
    }
    // ... but never a number written without zeros: "01" does not find "1 inch".
    expect(nama("engsel 01")).toEqual(["Engsel Sendok Lurus EK01A"]);
  });
});

describe("rev 3.4 synonyms (S4)", () => {
  it("'multi' is the plywood family; a short member matches only an equal word", () => {
    const m = nama("multi");
    expect(m.slice(0, 3).sort()).toEqual(["Multi 5 mm Biasa", "Multiplek 9 mm Meranti", "Triplek 3 mm"]);
    expect(m[m.length - 1]).toBe("Gergaji Multifungsi"); // typed "multi" starts it: a direct prefix, ranked last
    expect(nama("triplek")).not.toContain("Gergaji Multifungsi");
    expect(nama("triplek 5")).toEqual(["Multi 5 mm Biasa"]);
  });
  it("'bks', 'mirror', 'silicon'", () => {
    expect(nama("bks")).toEqual(["Skrup 3/4 (Bungkus)"]);
    expect(new Set(nama("mirror"))).toEqual(new Set(["Tarikan 907 Miror Emas", "Handle Cermin Twin"]));
    expect(new Set(nama("silicon"))).toEqual(new Set(["Silikone Putih Non Asam", "Pistol Silicone Besar"]));
  });
});

describe("several items match a code equally (S6)", () => {
  it("jumlahSetara counts the rows as good as the first", () => {
    expect(cari(ix, "trk05").jumlahSetara).toBe(2);
    expect(cari(ix, "tb17").jumlahSetara).toBe(3);
    expect(cari(ix, "tb17128").jumlahSetara).toBe(1);
    expect(cari(ix, "").jumlahSetara).toBe(0);
  });
});
