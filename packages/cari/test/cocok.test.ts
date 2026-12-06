// Match tiers, ranking, highlights, filters (spec 8.5.3, 10.5), on small hand-made catalogues.
import { describe, expect, it } from "vitest";
import { KATA_MAKS, buatIndeks, cari, kataKueri, type ItemCari } from "../src/index.ts";

const it_ = (id: string, nama: string, kode: string, lain: Partial<ItemCari> = {}): ItemCari => ({ id, nama, kode, tokoId: "cv", ...lain });
const nama = (r: { hasil: readonly { item: ItemCari }[] }): string[] => r.hasil.map((h) => h.item.nama);

describe("each match tier", () => {
  const ix = buatIndeks(
    [
      it_("a", "Lem Kuning", "L1"),
      it_("b", "Lembaran Seng", "L2"),
      it_("c", "Kulem Super", "L3"),
      it_("d", "Plywood Meranti", "P1"),
      it_("e", "Edging Putih", "E1"),
    ],
    { sinonim: [] },
  );
  it("PERSIS beats AWALAN beats SEBAGIAN", () => {
    const r = cari(ix, "lem");
    expect(nama(r)).toEqual(["Lem Kuning", "Lembaran Seng", "Kulem Super"]);
    expect(r.hasil.map((h) => h.tingkat)).toEqual(["persis", "awalan", "sebagian"]);
  });
  it("SEBAGIAN needs 3+ characters", () => {
    expect(nama(cari(ix, "le"))).toEqual(["Lem Kuning", "Lembaran Seng"]);
    expect(nama(cari(ix, "ul"))).toEqual([]);
  });
  it("MIRIP: 1 edit from 4 letters", () => {
    const r = cari(ix, "plywod");
    expect(nama(r)).toEqual(["Plywood Meranti"]);
    expect(r.hasil[0]!.tingkat).toBe("mirip");
    expect(nama(cari(ix, "ptih"))).toEqual(["Edging Putih"]);
  });
  it("no typo allowance below 4 letters", () => {
    expect(nama(cari(ix, "lam"))).toEqual([]);
  });
  it("MIRIP: 2 edits from 8 letters, 1 edit not enough below 8", () => {
    const ix2 = buatIndeks([it_("m", "Multiplek 9 mm", "M9")], { sinonim: [] });
    expect(nama(cari(ix2, "mltplek"))).toEqual([]); // 7 letters, 2 edits away
    expect(nama(cari(ix2, "mltipleks"))).toEqual(["Multiplek 9 mm"]); // 9 letters, 2 edits
  });
  it("every query word must match", () => {
    expect(nama(cari(ix, "lem putih"))).toEqual([]);
  });
  it("words in any order", () => {
    expect(nama(cari(ix, "kuning lem"))).toEqual(["Lem Kuning"]);
  });
});

describe("numbers and sizes", () => {
  const ix = buatIndeks(
    [
      it_("9", "Plywood 9 mm", "P9"),
      it_("19", "Plywood 19 mm", "P19"),
      it_("90", "Engsel 90 derajat", "E90"),
      it_("hpl", "HPL Putih", "H1", { teksTambahan: "122 x 244 cm" }),
      it_("pvc", "PVC Board 1220x2440", "V1"),
      it_("s15", "Sekrup 6x1,5", "S15"),
      it_("s1", "Sekrup 6x1", "S1"),
    ],
    { sinonim: [] },
  );
  it("a number matches exactly or as a prefix, never inside another number", () => {
    expect(nama(cari(ix, "9"))).toEqual(["Plywood 9 mm", "Engsel 90 derajat"]);
    expect(nama(cari(ix, "ply 9"))).toEqual(["Plywood 9 mm"]);
  });
  it("sizes in mm and cm find each other, with or without spaces", () => {
    const a = nama(cari(ix, "1220x2440"));
    expect(a).toEqual(["PVC Board 1220x2440", "HPL Putih"]); // written in the name beats teksTambahan
    expect(new Set(nama(cari(ix, "122 x 244")))).toEqual(new Set(a));
    expect(new Set(nama(cari(ix, "122X244")))).toEqual(new Set(a));
  });
  it("a size part alone matches", () => {
    expect(nama(cari(ix, "2440"))).toEqual(["PVC Board 1220x2440"]);
    expect(nama(cari(ix, "244"))).toEqual(["HPL Putih", "PVC Board 1220x2440"]); // exact part, then prefix of "2440"
  });
  it("a size typed so far matches as a prefix", () => {
    expect(nama(cari(ix, "sekrup 6x1"))).toEqual(["Sekrup 6x1", "Sekrup 6x1,5"]);
    expect(nama(cari(ix, "sekrup 6x1,5"))).toEqual(["Sekrup 6x1,5"]);
  });
  it("a unit word after a number is soft: '9mm' finds an item written without the unit", () => {
    const ix2 = buatIndeks([it_("a", "Plywood 9 Meranti", "A"), it_("b", "Plywood 9 mm Sengon", "B")], { sinonim: [] });
    expect(nama(cari(ix2, "plywood 9mm"))).toEqual(["Plywood 9 mm Sengon", "Plywood 9 Meranti"]);
    expect(nama(cari(ix2, "mm"))).toEqual(["Plywood 9 mm Sengon"]); // not soft without a number before it
  });
});

describe("codes", () => {
  const ix = buatIndeks(
    [
      it_("a", "HPL Putih Doff", "HPL-0001", { kodeLain: ["TQ1001"] }),
      it_("b", "HPL Putih Glossy", "HPL-0002"),
      it_("c", "Plywood 9 mm", "PLY-0009"),
      it_("d", "Blockboard 9 mm", "PLY-0109"),
    ],
    { sinonim: [] },
  );
  it("the whole code, typed any way, puts the item first", () => {
    for (const q of ["HPL-0001", "hpl0001", "hpl 0001", "Hpl-0001"]) {
      const r = cari(ix, q);
      expect(r.hasil[0]!.item.id).toBe("a");
      expect(r.hasil[0]!.tingkat).toBe("kode");
    }
  });
  it("a Toqoo ID finds its item", () => {
    expect(cari(ix, "tq1001").hasil[0]!.item.id).toBe("a");
  });
  it("a word matched only in a code ranks below a name match", () => {
    // "ply" is a code word of both plywood items but a name prefix only of "Plywood".
    expect(nama(cari(ix, "ply 9"))).toEqual(["Plywood 9 mm", "Blockboard 9 mm"]);
  });
});

describe("old names, extras and synonyms", () => {
  const ix = buatIndeks([
    it_("a", "Plywood 9 mm", "P9", { namaLain: ["TRIPLEK SENGON 9MM"] }),
    it_("b", "Triplek 9 mm", "T9"),
    it_("c", "Multiplek 12 mm", "M12"),
    it_("d", "Plafon PVC Putih", "PF1"),
  ]);
  it("a direct name match ranks above an old-name or synonym match of the same tier", () => {
    expect(nama(cari(ix, "triplek 9"))).toEqual(["Triplek 9 mm", "Plywood 9 mm"]);
  });
  it("the old Toqoo name is searched", () => {
    expect(nama(cari(ix, "sengon"))).toEqual(["Plywood 9 mm"]);
  });
  it("a synonym prefix: 'ply' also finds triplek and multiplek", () => {
    expect(nama(cari(ix, "ply"))).toEqual(["Plywood 9 mm", "Multiplek 12 mm", "Triplek 9 mm"]);
  });
  it("synonym spelling variants", () => {
    expect(nama(cari(ix, "plafond"))).toEqual(["Plafon PVC Putih"]);
  });
  it("no synonyms when the list is empty", () => {
    const ix2 = buatIndeks([it_("a", "Plywood 9 mm", "P9"), it_("b", "Triplek 9 mm", "T9")], { sinonim: [] });
    expect(nama(cari(ix2, "triplek"))).toEqual(["Triplek 9 mm"]);
  });
});

describe("ranking tie-breaks", () => {
  const items = [
    it_("a", "HPL Arsa Putih Doff", "H1"),
    it_("b", "HPL Putih Doff", "H2"),
    it_("c", "HPL Putih Glossy", "H3"),
    it_("d", "HPL Bintang Putih Doff", "H4"),
  ];
  const ix = buatIndeks(items, { sinonim: [] });
  it("fewer unmatched name words first, then name order", () => {
    expect(nama(cari(ix, "putih hpl"))).toEqual(["HPL Putih Doff", "HPL Putih Glossy", "HPL Arsa Putih Doff", "HPL Bintang Putih Doff"]);
  });
  it("a favourite beats a recent beats the rest, at the same tier", () => {
    const r = cari(ix, "putih hpl", { favorit: ["d"], terbaru: ["a"] });
    expect(nama(r)).toEqual(["HPL Bintang Putih Doff", "HPL Arsa Putih Doff", "HPL Putih Doff", "HPL Putih Glossy"]);
    expect(r.hasil[0]!.favorit).toBe(true);
    expect(r.hasil[1]!.terbaru).toBe(true);
  });
  it("use count orders items of the same pin", () => {
    expect(nama(cari(ix, "putih hpl", { frekuensi: { c: 5, a: 2 } }))).toEqual(["HPL Putih Glossy", "HPL Arsa Putih Doff", "HPL Putih Doff", "HPL Bintang Putih Doff"]);
  });
  it("a favourite never beats a better tier", () => {
    const ix2 = buatIndeks([it_("x", "Lem Kuning", "X"), it_("y", "Lembaran", "Y")], { sinonim: [] });
    expect(nama(cari(ix2, "lem", { favorit: ["y"] }))).toEqual(["Lem Kuning", "Lembaran"]);
  });
  it("the limit and the match count", () => {
    const r = cari(ix, "hpl", { batas: 2 });
    expect(r.hasil).toHaveLength(2);
    expect(r.jumlahCocok).toBe(4);
    expect(nama(r)).toEqual(nama(cari(ix, "hpl")).slice(0, 2));
  });
});

describe("empty query", () => {
  const ix = buatIndeks([it_("a", "A", "1"), it_("b", "B", "2"), it_("c", "C", "3"), it_("d", "D", "4", { aktif: false })]);
  it("favourites in starred order, then recents newest first, no duplicates, unknown ids skipped", () => {
    const r = cari(ix, "   ", { favorit: ["c", "a", "zz"], terbaru: ["a", "b", "d"] });
    expect(r.hasil.map((h) => [h.item.id, h.tingkat])).toEqual([
      ["c", "favorit"],
      ["a", "favorit"],
      ["b", "terbaru"],
    ]);
    expect(r.hasil[1]!.terbaru).toBe(true);
  });
  it("nothing to show", () => {
    expect(cari(ix, "").hasil).toEqual([]);
  });
});

describe("two stores", () => {
  const ix = buatIndeks([it_("a", "Lem Kuning", "L1", { tokoId: "cv" }), it_("b", "Lem Putih", "L2", { tokoId: "t2" })]);
  it("every store by default; the filter limits to the active stores", () => {
    expect(cari(ix, "lem").hasil.map((h) => h.item.tokoId)).toEqual(["cv", "t2"]);
    expect(cari(ix, "lem", { toko: ["cv"] }).hasil.map((h) => h.item.id)).toEqual(["a"]);
    expect(cari(ix, "", { toko: ["t2"], favorit: ["a", "b"] }).hasil.map((h) => h.item.id)).toEqual(["b"]);
  });
});

describe("inactive items", () => {
  it("are not indexed", () => {
    const ix = buatIndeks([it_("a", "Lem Kuning", "L1", { aktif: false }), it_("b", "Lem Putih", "L2", { aktif: true })]);
    expect(nama(cari(ix, "lem"))).toEqual(["Lem Putih"]);
    expect(ix.indeksDari("a")).toBe(-1);
  });
});

describe("highlights", () => {
  const potong = (s: string, h: { mulai: number; akhir: number }): string => s.slice(h.mulai, h.akhir);
  it("exact, prefix, substring and typo parts of the name", () => {
    const x = it_("a", "Lem Kuning Kulem Plywood", "L1");
    const ix = buatIndeks([x], { sinonim: [] });
    const s = cari(ix, "kun lem plywod").hasil[0]!.sorot;
    expect(s.filter((h) => h.bidang === "nama").map((h) => potong(x.nama, h))).toEqual(["Lem", "Kun", "Plywood"]);
  });
  it("substring inside a word", () => {
    const x = it_("a", "Kulem", "K");
    const s = cari(buatIndeks([x]), "lem").hasil[0]!.sorot;
    expect(s.map((h) => potong(x.nama, h))).toEqual(["lem"]);
  });
  it("accented original text", () => {
    const x = it_("a", "Kréém Doff", "K");
    const s = cari(buatIndeks([x]), "kre").hasil[0]!.sorot;
    expect(s.map((h) => potong(x.nama, h))).toEqual(["Kré"]);
  });
  it("a size matched through its other unit highlights the written size", () => {
    const x = it_("a", "HPL Putih 122 x 244", "H");
    const s = cari(buatIndeks([x]), "1220x2440").hasil[0]!.sorot;
    expect(s.map((h) => potong(x.nama, h))).toEqual(["122 x 244"]);
  });
  it("the code and an old name entry", () => {
    const x = it_("a", "Plywood", "PLY-9", { namaLain: ["X", "Triplek Lama"] });
    const r = cari(buatIndeks([x], { sinonim: [] }), "ply-9").hasil[0]!;
    expect(r.tingkat).toBe("kode");
    // "ply" is best as a name prefix (a code word counts at most as SEBAGIAN); "9" only in the code.
    expect(r.sorot).toEqual([
      { bidang: "nama", ke: 0, mulai: 0, akhir: 3 },
      { bidang: "kode", ke: 0, mulai: 4, akhir: 5 },
    ]);
    const s2 = cari(buatIndeks([x], { sinonim: [] }), "lama").hasil[0]!.sorot;
    expect(s2).toEqual([{ bidang: "namaLain", ke: 1, mulai: 8, akhir: 12 }]);
  });
});

describe("query words (kataKueri)", () => {
  it("a size being typed keeps matching: '1220', '1220x', '1220 x', '1220x2', '1220x2440'", () => {
    const ix = buatIndeks([it_("a", "Plywood 1220x2440", "A"), it_("b", "Plywood 1220 Panjang", "B")], { sinonim: [] });
    expect(kataKueri("1220 x").map((k) => k.teks)).toEqual(["1220x"]);
    expect(kataKueri("ply 1220x").map((k) => k.teks)).toEqual(["ply", "1220x"]);
    for (const q of ["1220x", "1220 x", "1220 X", "1220x2", "1220x2440"]) expect(nama(cari(ix, q)), q).toEqual(["Plywood 1220x2440"]);
    expect(new Set(nama(cari(ix, "1220")))).toEqual(new Set(["Plywood 1220x2440", "Plywood 1220 Panjang"]));
  });
  it("an x after a word is a word", () => {
    expect(kataKueri("lem x").map((k) => [k.teks, k.angka])).toEqual([["lem", false], ["x", false]]);
  });
  it("soft unit words and the word limit", () => {
    expect(kataKueri("9 mm mm").map((k) => k.lunak)).toEqual([false, true, false]);
    expect(kataKueri("a b c d e f g h i j")).toHaveLength(KATA_MAKS);
  });
});

describe("a size written with units", () => {
  it("'20x4' finds 'Plafon 20cm x 4m' and highlights the first number", () => {
    const x = it_("a", "Plafon 20cm x 4m", "A");
    const ix = buatIndeks([x, it_("b", "Plafon 20cm x 6m", "B")], { sinonim: [] });
    const r = cari(ix, "plafon 20x4");
    expect(nama(r)).toEqual(["Plafon 20cm x 4m"]);
    expect(r.hasil[0]!.sorot.map((h) => x.nama.slice(h.mulai, h.akhir))).toEqual(["Plafon", "20"]);
    expect(nama(cari(ix, "plafon 20 x 4 m"))).toEqual(["Plafon 20cm x 4m"]);
  });
});
