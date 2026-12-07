// Golden queries on the synthetic catalogue of 1,200 items (spec 8.5.7, 10.5): what the owner
// asked for on 7 Dec, checked on a realistic list.
import { describe, expect, it } from "vitest";
import { buatIndeks, cari, normalisasi } from "../src/index.ts";
import { TOKO_2, TOKO_CV, katalogSintetis } from "./katalog-sintetis.ts";

const items = katalogSintetis(1200);
const ix = buatIndeks(items);
const kode = (q: string, batas = 30, opsi = {}): string[] => cari(ix, q, { batas, ...opsi }).hasil.map((h) => h.item.kode);
const namaN = (q: string, batas = 30): string[] => cari(ix, q, { batas }).hasil.map((h) => normalisasi(h.item.nama));

describe("the synthetic catalogue", () => {
  it("has 1,200 distinct items of both stores, with unique codes", () => {
    expect(items).toHaveLength(1200);
    expect(new Set(items.map((x) => x.kode)).size).toBe(1200);
    expect(new Set(items.map((x) => x.nama)).size).toBe(1200);
    const toko = new Set(items.map((x) => x.tokoId));
    expect(toko).toEqual(new Set([TOKO_CV, TOKO_2]));
  });
});

describe("golden queries", () => {
  it("'putih hpl' (words in any order): the plain HPL Putih items first, every result has both words", () => {
    expect(kode("putih hpl").slice(0, 2)).toEqual(["HPL-0001", "HPL-0002"]);
    for (const n of namaN("putih hpl")) expect(n.split(" ")).toEqual(expect.arrayContaining(["hpl", "putih"]));
  });
  it("'hpl putih doff' puts HPL Putih Doff 0,8 mm first", () => {
    expect(kode("hpl putih doff")[0]).toBe("HPL-0001");
  });
  it("'ply 9' (parts of words): Plywood 9 mm first; never a 19 mm item", () => {
    expect(kode("ply 9")[0]).toBe("PLY-0001");
    expect(kode("ply 9")).not.toContain("PLY-0002"); // Plywood 19 mm
    for (const n of namaN("ply 9", 100)) expect(n).not.toMatch(/\b19\b/);
  });
  it("'hpl ptih' (a typo) gives the same first results as 'hpl putih'", () => {
    expect(kode("hpl ptih", 5)).toEqual(kode("hpl putih", 5));
    expect(cari(ix, "hpl ptih").hasil[0]!.tingkat).toBe("mirip");
  });
  it("'plywod 9' (a typo) still finds Plywood 9 mm first", () => {
    expect(kode("plywod 9")[0]).toBe("PLY-0001");
  });
  it("'1220x2440' and '122 x 244' find the same sheet-size items", () => {
    const a = cari(ix, "1220x2440", { batas: 5000 });
    const b = cari(ix, "122 x 244", { batas: 5000 });
    expect(a.jumlahCocok).toBeGreaterThan(500);
    expect(new Set(a.hasil.map((h) => h.item.id))).toEqual(new Set(b.hasil.map((h) => h.item.id)));
    expect(kode("plywood 1220x2440").slice(0, 2).sort()).toEqual(["PLY-0001", "PLY-0002"]);
  });
  it("'9mm' and '9 mm' give the same list, Plywood 9 mm first", () => {
    expect(kode("9mm")).toEqual(kode("9 mm"));
    expect(kode("plywood 9mm")[0]).toBe("PLY-0001");
  });
  it("'lem kun' lists every Lem Kuning item before anything else (then e.g. Kunci Lemari)", () => {
    const r = namaN("lem kun");
    const k = items.filter((x) => /^Lem Kuning /.test(x.nama)).length;
    expect(k).toBeGreaterThan(3);
    for (const n of r.slice(0, k)) expect(n).toMatch(/^lem kuning /);
    for (const n of r.slice(k)) expect(n).not.toMatch(/^lem kuning /);
  });
  it("a whole code, typed any way", () => {
    for (const q of ["HPL-0001", "hpl0001", "hpl 0001", "PLY-0001"]) expect(kode(q)[0]).toBe(q.toUpperCase().startsWith("PLY") ? "PLY-0001" : "HPL-0001");
    expect(cari(ix, "hpl0001").hasil[0]!.tingkat).toBe("kode");
  });
  it("an old Toqoo name is searched; a Toqoo ID is not (rev 3.4)", () => {
    expect(kode("hpl pth dof")[0]).toBe("HPL-0001");
    expect(items[2]!.kodeToqoo).toEqual(["TQ2009"]);
    expect(kode("tq2009")).toEqual([]);
  });
  it("'triplek 9' finds triplek items and, through the synonym, Plywood 9 mm", () => {
    const r = kode("triplek 9", 100);
    expect(r).toContain("PLY-0001");
    expect(namaN("triplek 9")[0]).toMatch(/^triplek /);
  });
  it("the empty query lists favourites, then recents", () => {
    const fav = [items[10]!.id, items[3]!.id];
    const baru = [items[3]!.id, items[50]!.id, items[7]!.id];
    const r = cari(ix, "", { favorit: fav, terbaru: baru });
    expect(r.hasil.map((h) => h.item.id)).toEqual([items[10]!.id, items[3]!.id, items[50]!.id, items[7]!.id]);
  });
  it("store filter: before 1 Feb only the CV's items", () => {
    const r = cari(ix, "putih", { batas: 200, toko: [TOKO_CV] });
    expect(r.hasil.length).toBeGreaterThan(10);
    for (const h of r.hasil) expect(h.item.tokoId).toBe(TOKO_CV);
    expect(cari(ix, "pvc board putih", { toko: [TOKO_CV] }).hasil).toEqual([]);
  });
  it("30 results by default", () => {
    expect(cari(ix, "hpl").hasil).toHaveLength(30);
  });
  it("every keystroke of 'hpl putih doff' keeps HPL-0001 in the list once the second word starts", () => {
    const q = "hpl putih doff";
    for (let n = 5; n <= q.length; n++) expect(kode(q.slice(0, n))).toContain("HPL-0001");
  });
});
