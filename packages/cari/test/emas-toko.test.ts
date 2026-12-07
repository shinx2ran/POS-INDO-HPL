// Golden queries on the hand-written shop-shaped catalogue (spec 8.5.3, 8.5.7, 10.5). Each block
// holds queries that the 7 Dec review found ranked wrongly or not found at all; they were added
// here, failing, before the rules changed (12.2 #119-#121).
import { describe, expect, it } from "vitest";
import { buatIndeks, cari, type OpsiCari } from "../src/index.ts";
import { KATALOG_TOKO } from "./katalog-toko.ts";

const ix = buatIndeks(KATALOG_TOKO);
const hasil = (q: string, opsi: OpsiCari = {}) => cari(ix, q, opsi).hasil;
const nama = (q: string, batas = 30): string[] => hasil(q, { batas }).map((h) => h.item.nama);
const kode = (q: string, batas = 30): string[] => hasil(q, { batas }).map((h) => h.item.kode);
const namaDari = (k: string): string => KATALOG_TOKO.find((x) => x.kode === k)!.nama;

/** The plywood family by name: what a cashier typing triplek/plywood/multiplek means. */
const KELUARGA_PLY = /^(Plywood|Triplek|Multiplek)\b/;
/** Every family item of that thickness comes before the first MDF, blockboard or particle board. */
function keluargaDulu(q: string, tebal: string): void {
  const n = nama(q, 100);
  const tebalIni = new RegExp(`\\b${tebal}mm\\b`);
  const lain = n.findIndex((x) => !KELUARGA_PLY.test(x));
  const keluarga = n.map((x, i) => [x, i] as const).filter(([x]) => KELUARGA_PLY.test(x) && tebalIni.test(x));
  expect(keluarga.length, q).toBeGreaterThan(0);
  expect(n[0], q).toMatch(KELUARGA_PLY);
  if (lain >= 0) for (const [x, i] of keluarga) expect(i, `${q}: ${x} after ${n[lain]}`).toBeLessThan(lain);
}

describe("the catalogue", () => {
  it("has about 300 items, unique ids and codes, both stores and one inactive item", () => {
    expect(KATALOG_TOKO.length).toBeGreaterThan(280);
    expect(new Set(KATALOG_TOKO.map((x) => x.id)).size).toBe(KATALOG_TOKO.length);
    expect(new Set(KATALOG_TOKO.map((x) => x.tokoId))).toEqual(new Set(["cv", "toko2"]));
    expect(KATALOG_TOKO.filter((x) => x.aktif === false)).toHaveLength(1);
  });
});

describe("the item whose name starts with the typed word comes first (rule 8)", () => {
  it("'wall panel': wall panels before the List Wall Panel mouldings", () => {
    for (const n of nama("wall panel").slice(0, 3)) expect(n).toMatch(/^Wall Panel /);
  });
  it("'plafon pvc', 'plafon pvc putih', 'plavon kayu': the panels before List Plafon PVC", () => {
    for (const n of nama("plafon pvc").slice(0, 3)) expect(n).toMatch(/^Plafon PVC /);
    expect(nama("plafon pvc putih")[0]).toMatch(/^Plafon PVC .*Putih/);
    expect(nama("plavon kayu")[0]).toMatch(/^Plafon PVC .*Kayu/);
  });
  it("'plafon': no Hollow Galvalum in the first three", () => {
    for (const n of nama("plafon").slice(0, 3)) expect(n).not.toMatch(/Hollow/);
  });
  it("'h', 'hp', 'hpl', 'hpl p': no Cutter HPL first", () => {
    for (const q of ["hp", "hpl", "hpl p"]) expect(nama(q)[0], q).toMatch(/^HPL /);
    expect(nama("h")[0]).toMatch(/^H/);
  });
  it("'le': the Lem items before anything with Lemari in it", () => {
    for (const n of nama("le").slice(0, 5)) expect(n).toMatch(/^Lem /);
  });
});

describe("a match in the name beats a synonym, and a synonym beats the kategori (rule 4)", () => {
  it.each([
    ["triplek 9", "9"], ["triplek 9mm", "9"], ["tripleks 9", "9"], ["triplek 18", "18"], ["multipleks 12", "12"], ["triplek 3", "3"],
    ["plywood 18", "18"], ["playwood 9", "9"], ["triplek 9 mili", "9"],
  ])("%j: plywood, triplek and multiplek of that thickness before MDF, blockboard and particle board", (q, tebal) => keluargaDulu(q, tebal));
  it("'playwood 9': Multiplek 9mm above MDF 9mm", () => {
    const n = nama("playwood 9");
    expect(n.indexOf("Multiplek 9mm Albasia")).toBeGreaterThanOrEqual(0);
    expect(n.indexOf("Multiplek 9mm Albasia")).toBeLessThan(n.indexOf("MDF 9mm"));
  });
  it("a row found only through the kategori says so (bidangLain), so the screen can show it", () => {
    const mdf = hasil("triplek 9", { batas: 100 }).find((h) => h.item.nama === "MDF 9mm")!;
    expect(mdf.bidangLain).toEqual(["teksTambahan"]);
    const ply = hasil("triplek 9").find((h) => h.item.nama === "Multiplek 9mm Albasia")!;
    expect(ply.bidangLain).toEqual([]);
  });
});

describe("the quantity prefix inside cari()", () => {
  it("'5*' alone lists favourites and recents, with qty 5", () => {
    const r = cari(ix, "5*", { favorit: ["LEM-0001"], terbaru: ["PLY-0005"] });
    expect(r.qty).toBe("5");
    expect(r.hasil.map((h) => [h.item.id, h.tingkat])).toEqual([
      ["LEM-0001", "favorit"],
      ["PLY-0005", "terbaru"],
    ]);
  });
  it("'5*lem kuning' gives the list of 'lem kuning', with qty 5", () => {
    const a = cari(ix, "5*lem kuning");
    expect(a.qty).toBe("5");
    expect(a.hasil.map((h) => h.item.id)).toEqual(cari(ix, "lem kuning").hasil.map((h) => h.item.id));
    expect(a.hasil.length).toBeGreaterThan(3);
    expect(cari(ix, "lem kuning").qty).toBeNull();
  });
});

describe("Indonesian unit words, fractions and the '2' repeat", () => {
  it("'mili' and 'dim' (inch) are unit words: 'triplek 9 mili', 'paku 2 dim', 'engsel 4 dim'", () => {
    expect(nama("triplek 9 mili")[0]).toMatch(/9mm/);
    expect(nama("paku 2 dim")[0]).toBe("Paku Biasa 2 inch (1 kg)");
    for (const n of nama("engsel 4 dim").slice(0, 2)) expect(n).toMatch(/^Engsel Pintu 4/);
  });
  it("'paku 1/2' finds the 1/2 inch item only", () => {
    expect(nama("paku 1/2")).toEqual(["Paku Kayu Kecil 1/2 inch"]);
    expect(nama("paku 1")).toContain("Paku Kayu Kecil 1/2 inch"); // mid-typing
  });
  it("'abu2' and 'kupu2' mean abu-abu and kupu-kupu", () => {
    expect(nama("hpl abu2")[0]).toMatch(/Abu-abu/);
    expect(new Set(nama("engsel kupu2"))).toEqual(new Set(["Engsel Kupu-kupu 2 inch", "Engsel Kupu-kupu 3 inch"]));
  });
});

describe("abbreviations without vowels", () => {
  it("'lem kng' and 'lm kuning' find the Lem Kuning items first", () => {
    const lemKuning = KATALOG_TOKO.filter((x) => /^Lem Kuning/.test(x.nama) && x.aktif !== false).length;
    for (const q of ["lem kng", "lm kuning"]) {
      const n = nama(q);
      expect(n.length, q).toBeGreaterThanOrEqual(lemKuning);
      for (const x of n.slice(0, lemKuning)) expect(x, q).toMatch(/^Lem Kuning/);
    }
  });
  it("'hpl pth' finds white HPL; 'rl lc 45' finds the 45 cm drawer rails", () => {
    expect(nama("hpl pth")[0]).toMatch(/^HPL .*Putih/);
    expect(nama("rl lc 45")[0]).toMatch(/^Rel Laci .*45cm/);
  });
});

describe("synonym spellings and typos of synonyms", () => {
  it("'triplex 9', 'tripek 9', 'multiplex 18' reach the whole plywood group", () => {
    const sembilan = KATALOG_TOKO.filter((x) => KELUARGA_PLY.test(x.nama) && /\b9mm\b/.test(x.nama) && x.aktif !== false).length;
    expect(sembilan).toBeGreaterThanOrEqual(4);
    for (const q of ["triplex 9", "tripek 9"]) {
      const n = nama(q);
      expect(n.filter((x) => KELUARGA_PLY.test(x) && /\b9mm\b/.test(x)), q).toHaveLength(sembilan);
      keluargaDulu(q, "9");
    }
    expect(nama("multiplex 18").filter((x) => KELUARGA_PLY.test(x)).length).toBeGreaterThanOrEqual(4);
  });
  it("'tiner' finds both thinners; 'screw gypsum' finds the gypsum screws; 'papan pvc' finds every PVC board", () => {
    expect(new Set(nama("tiner"))).toEqual(new Set(["Thinner A Super 1 Liter", "Thinner Biasa 1 Liter"]));
    expect(nama("screw gypsum").filter((x) => /^Sekrup Gypsum/.test(x))).toHaveLength(4);
    const papan = nama("papan pvc", 100);
    expect(papan.filter((x) => /^PVC (Foam )?Board/.test(x)).length).toBe(KATALOG_TOKO.filter((x) => /^PVC (Foam )?Board/.test(x.nama)).length);
  });
});

describe("less typo noise", () => {
  it("a typo match keeps the first letter (or swaps the first two): 'seng' no longer finds Engsel, 'alam' no longer Lampu", () => {
    const disorot = (q: string): string[] =>
      hasil(q, { batas: 100 }).flatMap((h) => h.sorot.filter((s) => s.bidang === "nama").map((s) => h.item.nama.slice(s.mulai, s.akhir)));
    expect(disorot("seng")).not.toContain("Engsel");
    expect(disorot("alam")).not.toContain("Lampu");
    expect(nama("egding")[0]).toMatch(/^Edging/);
    expect(nama("lpywood 9")[0]).toMatch(/^Plywood 9mm/);
    expect(nama("mutliplek 15")[0]).toBe("Multiplek 15mm Albasia");
  });
  it("rows found only by a typo come after every closer row (the screen divides them, 8.5.5)", () => {
    const r = hasil("meja", { batas: 100 });
    const pertamaMirip = r.findIndex((h) => h.tingkat === "mirip");
    expect(pertamaMirip).toBeGreaterThan(0);
    for (const h of r.slice(pertamaMirip)) expect(h.tingkat).toBe("mirip");
  });
});

describe("one letter", () => {
  it("'w', 'l', 't': a word starting with the letter beats a lone letter in the name", () => {
    expect(nama("w")[0]).toMatch(/^Wall/);
    expect(nama("l")[0]).not.toMatch(/Siku Rak L/);
    expect(nama("t")[0]).not.toMatch(/Paku Tembak T50|^List T /);
    expect(nama("t")[0]).toMatch(/^T/);
  });
});

describe("vendor codes and numbers do not count as unmatched name words (rule 9)", () => {
  it.each(["putih hpl", "hpl ptih"])("%j: plain white HPL first, not Postforming, Ukuran Besar or Anti Gores", (q) => {
    for (const n of nama(q).slice(0, 2)) {
      expect(n, q).toMatch(/^HPL .*Putih/);
      expect(n, q).not.toMatch(/Postforming|Ukuran Besar|Anti Gores/);
    }
  });
});

describe("name order is natural (numbers by value)", () => {
  it("'plywood' lists 1,5 mm, 6, 9, 12, 15, 18 in that order among equal rows", () => {
    const tebal = nama("plywood", 100)
      .filter((x) => /^Plywood [\d,]+mm (Meranti|Lokal|Sengon|Falcata)$/.test(x))
      .map((x) => Number(x.split(" ")[1]!.replace("mm", "").replace(",", ".")));
    expect(tebal.length).toBeGreaterThan(6);
    expect(tebal).toEqual([...tebal].sort((a, b) => a - b));
  });
});

describe("highlights and the fields a row needs to show", () => {
  const potong = (s: string, h: { mulai: number; akhir: number }): string => s.slice(h.mulai, h.akhir);
  it("'plafon 20x4' highlights the whole written size '20cm x 4m'", () => {
    const h = hasil("plafon 20x4")[0]!;
    expect(h.sorot.filter((s) => s.bidang === "nama").map((s) => potong(h.item.nama, s))).toEqual(["Plafon", "20cm x 4m"]);
  });
  it("the old Toqoo name is listed in bidangLain only when a word was found only there", () => {
    const biasa = hasil("lem kuning").find((h) => h.item.kode === "LEM-0001")!;
    expect(biasa.bidangLain).toEqual([]);
    const lama = hasil("lem kuning kecil")[0]!;
    expect(lama.item.kode).toBe("LEM-0001");
    expect(lama.bidangLain).toEqual(["namaLain"]);
  });
});

describe("number edge cases", () => {
  it("'hpl 08' means 0,8 mm", () => {
    const n = nama("hpl 08");
    expect(n.length).toBeGreaterThan(10);
    for (const x of n) expect(x).toMatch(/0,8mm/);
  });
  it("a lone 'x' of a size written with units is not a word: 'x' alone does not find '20cm x 4m'", () => {
    expect(nama("x", 100).filter((x) => /cm x \d/.test(x))).toEqual([]);
    expect(nama("plafon 20 x 4").length).toBeGreaterThan(0);
  });
  it("a whole code typed any way; a Toqoo ID is not a search key (rev 3.4)", () => {
    expect(kode("LEM-0005")[0]).toBe("LEM-0005");
    expect(kode("lem0005")[0]).toBe("LEM-0005");
    expect(KATALOG_TOKO[0]!.kodeToqoo).toEqual(["100200"]);
    expect(kode("100200")).toEqual([]);
  });
});
