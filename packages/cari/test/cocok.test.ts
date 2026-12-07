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
      // A row may carry its Toqoo IDs (the web passes its own row type); they are not searched.
      { ...it_("a", "HPL Putih Doff", "HPL-0001"), kodeToqoo: ["TQ1001"] } as ItemCari,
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
  it("a Toqoo ID is not a search key (rev 3.4, decision 140)", () => {
    const r = cari(ix, "tq1001");
    expect(r.hasil).toEqual([]);
    expect(r.perkiraan).toBe(false);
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
  it("same unmatched count: the name that starts with the typed words first ('putih hpl')", () => {
    const ix3 = buatIndeks([it_("p", "HPL Postforming Putih 0,6mm", "P1"), it_("q", "HPL Putih Doff 0,8mm", "P2")], { sinonim: [] });
    expect(nama(cari(ix3, "putih hpl"))).toEqual(["HPL Putih Doff 0,8mm", "HPL Postforming Putih 0,6mm"]);
    expect(nama(cari(ix3, "hpl ptih"))).toEqual(["HPL Putih Doff 0,8mm", "HPL Postforming Putih 0,6mm"]);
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
  it("'20x4' finds 'Plafon 20cm x 4m' and highlights the whole written size", () => {
    const x = it_("a", "Plafon 20cm x 4m", "A");
    const ix = buatIndeks([x, it_("b", "Plafon 20cm x 6m", "B")], { sinonim: [] });
    const r = cari(ix, "plafon 20x4");
    expect(nama(r)).toEqual(["Plafon 20cm x 4m"]);
    expect(r.hasil[0]!.sorot.map((h) => x.nama.slice(h.mulai, h.akhir))).toEqual(["Plafon", "20cm x 4m"]);
    // A number typed alone still highlights just that number.
    expect(cari(ix, "plafon 20").hasil[0]!.sorot.map((h) => x.nama.slice(h.mulai, h.akhir))).toEqual(["Plafon", "20"]);
    expect(nama(cari(ix, "plafon 20 x 4 m"))).toEqual(["Plafon 20cm x 4m"]);
  });
});

describe("numbers written differently (value-equal spellings, 8.5.3 normalisation 6)", () => {
  const ix = buatIndeks(
    [
      it_("t", "Triplek 9 mm 1.220 x 2.440", "T"),
      it_("l", "Lem 1.000 gr", "L"),
      it_("h", "HPL Putih 1 mm", "H"),
      it_("p", "Plywood 09 mm", "P"),
      it_("e", "Edging 1,5 mm", "E"),
      it_("f", "Paku Kayu 1/2 inch", "F"),
    ],
    { sinonim: [] },
  );
  it("a thousands point: '1.220 x 2.440' is found by 1220x2440, 122x244 and 1220; 'Lem 1.000 gr' by 1000", () => {
    for (const q of ["1220x2440", "122x244", "122 x 244", "triplek 1220", "1.220"]) expect(nama(cari(ix, q)), q).toEqual(["Triplek 9 mm 1.220 x 2.440"]);
    expect(nama(cari(ix, "lem 1000"))).toEqual(["Lem 1.000 gr"]);
  });
  it("trailing decimal zeros and leading zeros do not matter", () => {
    for (const q of ["hpl 1,0", "hpl 1,00", "hpl 1.0", "hpl 1"]) expect(nama(cari(ix, q)), q).toEqual(["HPL Putih 1 mm"]);
    expect(nama(cari(ix, "plywood 9"))).toEqual(["Plywood 09 mm"]);
    for (const q of ["edging 1,50", "edging 1.5", "edging 1,5"]) expect(nama(cari(ix, q)), q).toEqual(["Edging 1,5 mm"]);
    expect(kataKueri("1,50 6x1,0").map((k) => k.teks)).toEqual(["1.5", "6x1"]);
  });
  it("a fraction is one number: '1/2' finds 1/2 and '1' is its prefix", () => {
    expect(nama(cari(ix, "paku 1/2"))).toEqual(["Paku Kayu 1/2 inch"]);
    expect(nama(cari(ix, "paku 2"))).toEqual([]);
    expect(nama(cari(ix, "paku 1"))).toEqual(["Paku Kayu 1/2 inch"]);
  });
  it("leading zeros of a code are kept: '1' does not find code 0001", () => {
    const ix2 = buatIndeks([it_("a", "Lem Kuning", "LEM-0001"), it_("b", "Lem Kuning 1 kg", "LEM-0002")], { sinonim: [] });
    expect(nama(cari(ix2, "lem 1"))).toEqual(["Lem Kuning 1 kg"]);
  });
});

describe("options and input the caller may get wrong", () => {
  const ix = buatIndeks([it_("a", "Lem Kuning", "L1"), it_("b", "Lem Putih", "L2"), it_("constructor", "Lem Kayu", "L3")], { sinonim: [] });
  it("batas NaN or not a number falls back to 30; Infinity means every match", () => {
    expect(cari(ix, "lem", { batas: Number.NaN }).hasil).toHaveLength(3);
    expect(cari(ix, "lem", { batas: "2" as unknown as number }).hasil).toHaveLength(3);
    expect(cari(ix, "lem", { batas: Number.POSITIVE_INFINITY }).hasil).toHaveLength(3);
    expect(cari(ix, "lem", { batas: -4 }).hasil).toHaveLength(0);
  });
  it("a use count that is NaN, a string or inherited counts as 0, and the item stays in the list", () => {
    const frek = { a: Number.NaN, b: "7" as unknown as number };
    expect(nama(cari(ix, "lem", { frekuensi: frek }))).toEqual(["Lem Kayu", "Lem Kuning", "Lem Putih"]);
    expect(nama(cari(ix, "lem", { frekuensi: {} }))).toEqual(["Lem Kayu", "Lem Kuning", "Lem Putih"]);
    expect(nama(cari(ix, "lem", { frekuensi: { b: 3 } }))[0]).toBe("Lem Putih");
  });
  it("a repeated item id is refused (one ItemCari per barangId, 8.5.1)", () => {
    expect(() => buatIndeks([it_("a", "Lem", "L1"), it_("a", "Lem 2", "L2")])).toThrow(RangeError);
  });
  it("the last tie-break is the id, so the order never depends on the input order", () => {
    const dua = [it_("z", "HPL Putih", "HPL-01"), it_("y", "HPL Putih", "HPL01"), it_("x", "HPL Putih", "hpl 01")];
    const urutan = new Set<string>();
    for (const susun of [dua, [...dua].reverse(), [dua[1]!, dua[2]!, dua[0]!]]) urutan.add(cari(buatIndeks(susun), "hpl putih").hasil.map((h) => h.item.id).join());
    expect([...urutan]).toEqual(["x,y,z"]);
  });
  it("text with no letter or digit counts as empty", () => {
    for (const q of ["😀", "(", "*", "?", " - "]) expect(cari(ix, q, { favorit: ["b"] }).hasil.map((h) => h.item.id), q).toEqual(["b"]);
  });
});

describe("large limits", () => {
  const items = Array.from({ length: 300 }, (_, i) => it_(`i${i}`, `Lem Nomor ${i % 37} Jenis ${i}`, `K${i}`));
  const ix = buatIndeks(items, { sinonim: [] });
  it("a limit above 64 (full sort) gives the head of the unlimited list, and highlights agree", () => {
    const semua = cari(ix, "lem 1", { batas: Number.POSITIVE_INFINITY }).hasil;
    for (const batas of [10, 64, 65, 100]) {
      const r = cari(ix, "lem 1", { batas }).hasil;
      expect(r.map((h) => h.item.id), String(batas)).toEqual(semua.slice(0, batas).map((h) => h.item.id));
      expect(r.map((h) => h.sorot)).toEqual(semua.slice(0, batas).map((h) => h.sorot));
    }
  });
});
