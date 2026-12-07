// Normalisation and tokenising (spec 8.5.3, 10.5).
import { describe, expect, it } from "vitest";
import { aliasUkuran, kataIndeks, kompak, kompakBertanda, normalisasi, tanpaNolDepan, tokenTanpaNol, tokenkan } from "../src/index.ts";

describe("normalisasi", () => {
  it.each([
    ["HPL Putih Doff", "hpl putih doff"],
    ["  HPL   Putih\tDoff  ", "hpl putih doff"],
    ["Kréém Café", "kreem cafe"],
    ["Ｐｌｙｗｏｏｄ １８ｍｍ", "plywood 18 mm"],
    ["Lem (Kuning) - 1kg!", "lem kuning 1 kg"],
    ["HPL—Putih/Doff", "hpl putih doff"],
    ["1220x2440", "1220x2440"],
    ["1220X2440", "1220x2440"],
    ["122 x 244 cm", "122x244 cm"],
    ["122 × 244", "122x244"],
    ["122*244", "122x244"],
    ["20cm x 3m", "20 cm x 3 m"],
    ["6x1,5", "6x1.5"],
    ["9mm", "9 mm"],
    ["9 mm", "9 mm"],
    ["0,8mm", "0.8 mm"],
    ["0.8 mm", "0.8 mm"],
    ["PLY-009", "ply 009"],
    ["ply009", "ply 009"],
    ["Rp. 1.000,-", "rp 1.000"],
    ["...", ""],
    ["", ""],
    ["9 x", "9 x"],
    ["end.", "end"],
  ])("%j -> %j", (masuk, keluar) => {
    expect(normalisasi(masuk)).toBe(keluar);
  });

  it("'9mm' and '9 mm' and '9 MM' give the same tokens", () => {
    expect(normalisasi("Plywood 9mm")).toBe(normalisasi("plywood 9 MM"));
  });

  it("kompak joins tokens for whole-code matching", () => {
    expect(kompak("HPL-0001")).toBe("hpl0001");
    expect(kompak("hpl 0001")).toBe("hpl0001");
    expect(kompak("TQ-1001")).toBe(kompak("tq1001"));
  });
});

describe("tokenkan keeps original positions (for highlighting)", () => {
  it("plain words", () => {
    const t = tokenkan("HPL Putih");
    expect(t.map((x) => [x.teks, x.mulai, x.akhir, x.jenis])).toEqual([
      ["hpl", 0, 3, "kata"],
      ["putih", 4, 9, "kata"],
    ]);
  });
  it("accents and a split number+unit", () => {
    const s = "Kréém 9mm";
    const t = tokenkan(s);
    expect(t.map((x) => [x.teks, s.slice(x.mulai, x.akhir)])).toEqual([
      ["kreem", "Kréém"],
      ["9", "9"],
      ["mm", "mm"],
    ]);
  });
  it("a decomposed accent (e + combining mark) maps back to the original span", () => {
    const s = "Café Putih";
    const t = tokenkan(s);
    expect(t[0]!.teks).toBe("cafe");
    expect(s.slice(t[0]!.mulai, t[0]!.akhir)).toBe("Cafe");
  });
  it("a size written with spaces is one token covering the whole span", () => {
    const s = "Panel 122 X 244 cm";
    const t = tokenkan(s);
    expect(t.map((x) => x.teks)).toEqual(["panel", "122x244", "cm"]);
    expect(s.slice(t[1]!.mulai, t[1]!.akhir)).toBe("122 X 244");
    expect(t[1]!.jenis).toBe("angka");
  });
  it("characters outside the BMP do not shift positions", () => {
    const s = "😀 Lem";
    const t = tokenkan(s);
    expect(t.map((x) => [x.teks, s.slice(x.mulai, x.akhir)])).toEqual([["lem", "Lem"]]);
  });
});

describe("aliasUkuran", () => {
  it("mm sheet size gives its parts and the cm form", () => {
    expect(aliasUkuran("1220x2440").sort()).toEqual(["1220", "122x244", "2440"]);
  });
  it("cm sheet size gives its parts and the mm form", () => {
    expect(aliasUkuran("122x244").sort()).toEqual(["122", "1220x2440", "244"]);
  });
  it("feet and small sizes are left alone apart from their parts", () => {
    expect(aliasUkuran("4x8").sort()).toEqual(["4", "8"]);
    expect(aliasUkuran("6x1.5").sort()).toEqual(["1.5", "6"]);
    expect(aliasUkuran("1225x2440").sort()).toEqual(["1225", "2440"]);
  });
  it("not a size", () => {
    expect(aliasUkuran("1220")).toEqual([]);
  });
});

describe("kataIndeks", () => {
  it("a size written with units gives the plain size as an alias of its first number; its lone x is not indexed", () => {
    const k = kataIndeks(tokenkan("Plafon 20cm x 4m"));
    expect(k).toEqual([["plafon"], ["20", "20x4"], ["cm"], [], ["4"], ["m"]]);
    expect(kataIndeks(tokenkan("Panel 20 x 290 cm"))[1]).toEqual(["20x290", "20", "290"]);
    expect(kataIndeks(tokenkan("Panel 250 cm x 600 cm"))[1]).toEqual(["250", "250x600", "2500x6000"]);
  });
  it("words around an x are not a size", () => {
    expect(kataIndeks(tokenkan("Lem x Kuning")).flat()).toEqual(["lem", "x", "kuning"]);
    expect(kataIndeks(tokenkan("20 kuning x 4")).flat()).toEqual(["20", "kuning", "x", "4"]);
  });
});

describe("rev 3.4: a field read without spaces, and numbers without leading zeros", () => {
  it("kompakBertanda marks every token start and the end", () => {
    const { teks, tanda } = kompakBertanda(tokenkan("TR K05 Polos"));
    expect(teks).toBe("trk05polos");
    expect([...tanda.keys()].filter((p) => tanda[p] === 1)).toEqual([0, 2, 3, 5, 10]);
    expect(kompakBertanda([]).teks).toBe("");
  });
  it("tanpaNolDepan: whole numbers with leading zeros only, never all zeros", () => {
    expect(["048", "0702", "001", "02", "00", "0", "48", "0.8", "08x2", "1/2"].map(tanpaNolDepan)).toEqual([
      "48", "702", "1", "2", null, null, null, null, null, null,
    ]);
  });
  it("tokenTanpaNol: the zero-dropped tokens keep their place in the original text (rev 3.4 review)", () => {
    const asal = "S-KR 0703 Batu";
    const t = tokenTanpaNol(tokenkan(asal))!;
    expect(t.map((x) => x.teks)).toEqual(["s", "kr", "703", "batu"]);
    const n = t[2]!;
    expect(asal.slice(n.asal[0], n.asal[n.asal.length - 1]! + 1)).toBe("703");
    expect(kompakBertanda(t).teks).toBe("skr703batu");
    expect(tokenTanpaNol(tokenkan("TR K5 Polos 0,8"))).toBeNull(); // nothing to drop: "0.8" is not whole
  });
});
