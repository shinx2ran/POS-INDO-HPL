// The shared scanner rule of the till's small dialogs (data/pindaian.ts): what a scan looks like and what text is restored. Invented numbers.
import { describe, expect, it } from "vitest";
import { type KetikanBox, teksSebelumPindaian } from "../src/data/pindaian.ts";

/** The box's history for `teks` typed one change at a time every `jeda` ms from `mulai`, after the entry the box held before. */
function ketikan(awal: string, mulai: number, jeda: number, teks: string, dari = ""): KetikanBox[] {
  const hasil: KetikanBox[] = [{ t: 0, teks: awal }];
  let sekarang = dari;
  [...teks].forEach((c, i) => { sekarang += c; hasil.push({ t: mulai + i * jeda, teks: sekarang }); });
  return hasil;
}

describe("teksSebelumPindaian", () => {
  it("8 digits that replace a selected price are a scan: the first scanned character is counted too", () => {
    const r = ketikan("185.000", 1000, 37, "12345670");
    expect(teksSebelumPindaian(r, 1000 + 7 * 37 + 37)).toEqual({ t: 0, teks: "185.000" });
  });
  it("a 13-digit scan at 37 ms a character restores what the box held before the first character, not a half-scanned text", () => {
    const r = ketikan("185.000", 1000, 37, "8991234567890");
    expect(teksSebelumPindaian(r, 1000 + 12 * 37 + 37)).toEqual({ t: 0, teks: "185.000" });
  });
  it("a paste and an immediate Enter is one change: no scan", () => {
    expect(teksSebelumPindaian([{ t: 0, teks: "185.000" }, { t: 1000, teks: "1.234.567.890" }], 1005)).toBeNull();
  });
  it("a person typing at 150 ms a digit is no scan", () => {
    const r = ketikan("", 1000, 150, "12500000");
    expect(teksSebelumPindaian(r, 1000 + 7 * 150 + 150)).toBeNull();
  });
  it("a text that did not change is not counted", () => {
    const r: KetikanBox[] = [{ t: 0, teks: "a" }];
    for (let i = 1; i <= 10; i++) r.push({ t: 1000 + i, teks: "a" });
    expect(teksSebelumPindaian(r, 1020)).toBeNull();
  });
});
