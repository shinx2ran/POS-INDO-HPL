// Recents, favourites, use counts and the quantity prefix (spec 8.5.4, 8.5.5, 10.5).
import { describe, expect, it } from "vitest";
import {
  BATAS_FAVORIT,
  BATAS_FREKUENSI,
  BATAS_TERBARU,
  PUNCAK_FREKUENSI,
  bacaRiwayat,
  catatPakai,
  pisahQty,
  riwayatKosong,
  ubahFavorit,
} from "../src/index.ts";

describe("catatPakai", () => {
  it("moves the item to the front and counts it", () => {
    let r = riwayatKosong();
    for (const id of ["a", "b", "a", "c"]) r = catatPakai(r, id);
    expect(r.terbaru).toEqual(["c", "a", "b"]);
    expect(r.frekuensi).toEqual({ a: 2, b: 1, c: 1 });
  });
  it(`keeps at most ${BATAS_TERBARU} recents and ${BATAS_FREKUENSI} counts, never dropping the item just used`, () => {
    let r = riwayatKosong();
    for (let i = 0; i < BATAS_FREKUENSI + 20; i++) r = catatPakai(r, `x${i}`);
    expect(r.terbaru).toHaveLength(BATAS_TERBARU);
    expect(r.terbaru[0]).toBe(`x${BATAS_FREKUENSI + 19}`);
    expect(Object.keys(r.frekuensi)).toHaveLength(BATAS_FREKUENSI);
    expect(r.frekuensi[`x${BATAS_FREKUENSI + 19}`]).toBe(1);
  });
  it("halves every count when one reaches the peak", () => {
    const r = catatPakai({ ...riwayatKosong(), frekuensi: { a: PUNCAK_FREKUENSI - 1, b: 7, c: 1 } }, "a");
    expect(r.frekuensi).toEqual({ a: PUNCAK_FREKUENSI / 2, b: 3 });
  });
  it("does not change its input", () => {
    const r0 = riwayatKosong();
    catatPakai(r0, "a");
    expect(r0).toEqual(riwayatKosong());
  });
});

describe("ubahFavorit", () => {
  it("stars and unstars", () => {
    const a = ubahFavorit(riwayatKosong(), "a");
    expect(a).toMatchObject({ favorit: true, penuh: false });
    expect(a.riwayat.favorit).toEqual(["a"]);
    const b = ubahFavorit(a.riwayat, "a");
    expect(b).toMatchObject({ favorit: false, penuh: false });
    expect(b.riwayat.favorit).toEqual([]);
  });
  it(`refuses a ${BATAS_FAVORIT + 1}th star`, () => {
    let r = riwayatKosong();
    for (let i = 0; i < BATAS_FAVORIT; i++) r = ubahFavorit(r, `f${i}`).riwayat;
    const x = ubahFavorit(r, "baru");
    expect(x.penuh).toBe(true);
    expect(x.riwayat).toBe(r);
  });
});

describe("bacaRiwayat (from localStorage)", () => {
  it("round trip", () => {
    const r = catatPakai(ubahFavorit(riwayatKosong(), "a").riwayat, "b");
    expect(bacaRiwayat(JSON.parse(JSON.stringify(r)))).toEqual(r);
  });
  it.each([null, 3, "x", [], { versi: 2 }, { versi: 1, terbaru: "a" }])("garbage %j gives a usable value", (x) => {
    const r = bacaRiwayat(x);
    expect(r.versi).toBe(1);
    expect(Array.isArray(r.terbaru)).toBe(true);
  });
  it("drops bad entries, duplicates and negative counts", () => {
    const r = bacaRiwayat({ versi: 1, terbaru: ["a", "a", 5, "", "b"], favorit: [null, "c"], frekuensi: { a: 2, b: -1, c: 1.5, d: "3" } });
    expect(r).toEqual({ versi: 1, terbaru: ["a", "b"], favorit: ["c"], frekuensi: { a: 2 } });
  });
});

describe("pisahQty", () => {
  it.each([
    ["5*hpl putih", "5", "hpl putih"],
    ["5 * hpl", "5", "hpl"],
    ["12*", "12", ""],
    ["2,5*lem", "2.5", "lem"],
    ["hpl 5*", null, "hpl 5*"],
    ["5*122x244", null, "5*122x244"],
    ["0*lem", null, "0*lem"],
    ["12345*lem", null, "12345*lem"],
    ["lem", null, "lem"],
  ])("%j -> qty %j, text %j", (masuk, qty, teks) => {
    expect(pisahQty(masuk)).toEqual({ qty, teks });
  });
});
