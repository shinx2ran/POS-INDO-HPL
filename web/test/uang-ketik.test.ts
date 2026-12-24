// Live thousands dots in money boxes, the pure part: digits and caret in, text and caret out. Every number is invented.
import { describe, expect, it } from "vitest";
import { kelompokRibuan, ketikUang, rapikanUang, uangBelumSelesai } from "../src/data/uang-ketik.ts";
import { bacaHarga } from "../src/data/barang-form.ts";
import { bacaLimit } from "../src/data/pelanggan-form.ts";
import { uangMasukan } from "../src/data/waktu.ts";

const k = (raw: string, caret: number, sebelum = "", hapus: "mundur" | "maju" | null = null, longgar = false) => ketikUang(raw, caret, sebelum, hapus, longgar);

describe("grouping and the caret while typing", () => {
  it("groups the digits and keeps the caret at the end when typing at the end", () => {
    expect(k("1", 1)).toEqual({ teks: "1", caret: 1, sah: true });
    expect(k("1250", 4, "125")).toEqual({ teks: "1.250", caret: 5, sah: true });
    expect(k("1250000", 7, "125000")).toEqual({ teks: "1.250.000", caret: 9, sah: true });
  });
  it("typing in the middle keeps the caret after the digit just typed, also when a dot appears or moves", () => {
    // "1.250.000", the caret after "1.2", the person types 5: raw "1.25250.000", caret 4
    expect(k("1.25250.000", 4, "1.250.000")).toEqual({ teks: "125.250.000", caret: 3, sah: true });
    // "250" with a 1 typed at the very start
    expect(k("1250", 1, "250")).toEqual({ teks: "1.250", caret: 1, sah: true });
    // "1.234" with a 9 typed after the 1: "19.234" -> "19.234", caret after the 9
    expect(k("19.234", 2, "1.234")).toEqual({ teks: "19.234", caret: 2, sah: true });
    // "99.999" with a 9 typed after the first 9: raw "999.999" is already grouped
    expect(k("999.999", 3, "99.999")).toEqual({ teks: "999.999", caret: 3, sah: true });
  });
  it("deleting a digit regroups and keeps the caret", () => {
    // "1.250.000": Backspace after the 2 -> raw "1.50.000", caret 2
    expect(k("1.50.000", 2, "1.250.000", "mundur")).toEqual({ teks: "150.000", caret: 1, sah: true });
    // "1.000": Backspace at the end
    expect(k("1.00", 4, "1.000", "mundur")).toEqual({ teks: "100", caret: 3, sah: true });
  });
  it("Backspace right after a dot deletes the digit before the dot; Delete right before a dot deletes the digit after it", () => {
    // "1.250": caret after the dot (2), Backspace removes only the dot: raw "1250", caret 1
    expect(k("1250", 1, "1.250", "mundur")).toEqual({ teks: "250", caret: 0, sah: true });
    // "1.250": caret before the dot (1), Delete removes only the dot: raw "1250", caret 1
    expect(k("1250", 1, "1.250", "maju")).toEqual({ teks: "150", caret: 1, sah: true });
    // "12.345.678": Backspace after the second dot (caret 7): raw "12.345678", caret 6
    expect(k("12.345678", 6, "12.345.678", "mundur")).toEqual({ teks: "1.234.678", caret: 5, sah: true });
  });
  it("Backspace at the start and Delete at the end have nothing to take away", () => {
    expect(k("1250", 0, "1.250", "mundur")).toEqual({ teks: "1.250", caret: 0, sah: true });
    expect(k("1250", 4, "1.250", "maju")).toEqual({ teks: "1.250", caret: 5, sah: true });
  });
  it("deleting everything leaves the box empty", () => {
    expect(k("", 0, "5", "mundur")).toEqual({ teks: "", caret: 0, sah: true });
  });
});

describe("pasting", () => {
  it.each([
    ["1.250.000", 9], ["1250000", 7], ["Rp 1.250.000", 12], ["rp1250000", 9], [" 1250000 ", 9],
  ])("%s shows 1.250.000 with the caret at the end", (teks, caret) => {
    expect(k(teks, caret)).toEqual({ teks: "1.250.000", caret: 9, sah: true });
    expect(uangMasukan(teks)).toBe(1_250_000);
  });
  it("a paste into the middle: the caret goes after the pasted digits", () => {
    // "5" with "1250" pasted before it: raw "12505", caret 4
    expect(k("12505", 4, "5")).toEqual({ teks: "12.505", caret: 5, sah: true });
  });
  it("text the parser refuses is left as typed (the screen shows it red, as before)", () => {
    // [rev 3.56] "1 250 000" left this list: strict thousands groups are an amount now (the describe "a comma or a space" below)
    for (const t of ["12a", "1,5", "-5", "12345678901234", "1.250.000,50", "50.5", "1.25.000", "50.", "."]) {
      expect(uangMasukan(t)).toBeNull();
      expect(k(t, t.length)).toEqual({ teks: t, caret: t.length, sah: false });
    }
  });
  it("text without a digit is left as typed (Rp, a dot, spaces), so the screen can judge it as before", () => {
    for (const t of ["Rp", "  ", "Rp."]) expect(k(t, t.length)).toEqual({ teks: t, caret: t.length, sah: false });
  });
});

describe("[rev 3.56] the final text decides: a comma, a space, decimals of zeros", () => {
  const BACA = {
    "50000": 50_000, "50.000": 50_000, "1.250.000": 1_250_000, "50,000": 50_000, "2,000,000": 2_000_000, "Rp 50,000": 50_000, "50 000": 50_000, "1 250 000": 1_250_000,
    "50.000,00": 50_000, "50.000,0": 50_000, "50000,00": 50_000, "1.250,": 1_250, "1250,": 1_250, "Rp 1.250.000,00": 1_250_000,
    "50,000.00": 50_000, "50,000.0": 50_000, "2,": 2, "250,": 250, "2,000,": 2_000, "": 0, "Rp": 0,
  };
  it.each(Object.entries(BACA))("%j is %d; with a comma it is shown as typed, and with dots when it is finished", (t, n) => {
    expect(uangMasukan(t)).toBe(n);
    if (!t.includes(",")) return;
    expect(k(t, t.length)).toEqual({ teks: t, caret: t.length, sah: false });
    expect(rapikanUang(t)).toBe(kelompokRibuan(String(n)));
  });
  it.each(["50,00", "250,0", "2,00", "1,5", "2.000,000", "50.5", "50.00", "50000.00", "50.", "50,000.", "1,5000", "1.250,000", "1,250.000", "1250,000", "1.25.000", "1,25,000", "50,000,00",
    "50.000,000", "50.000,50", "50,000.50", "50,0000", "50,,", ",", ".", "Rp,", ",500", ".500", "5 00", "1 250,000", "50 000,00", "-50,000", "9,999,999,999,999,999", "99.999.999.999.999,00"])("%j is refused", (t) => {
    expect(uangMasukan(t)).toBeNull();
    expect(k(t, t.length)).toEqual({ teks: t, caret: t.length, sah: false });
    expect(rapikanUang(t)).toBeNull();
  });
  it("half-typed groups are not a mistake yet; anything that no key can finish is", () => {
    for (const t of ["50.", "50.0", "50.00", "1.250.0", "50,0", "50,00", "1,250,0", "50,000.", "Rp 50.0"]) expect(uangBelumSelesai(t), t).toBe(true);
    for (const t of ["", "50", "50,000", "50.000,", "50x", "-5", ",5", "1250.0", "2.000,000", "50.000,50", "50,000,000,", "1.25.0", "50,000.5"]) expect(uangBelumSelesai(t), t).toBe(false);
  });
  it("the stricter parsers (limits, prices) take no comma and no space, before and after", () => {
    for (const t of ["50,", "50,000", "50 000"]) {
      expect(bacaLimit(t)).toBe("salah");
      expect(bacaHarga(t)).toBe("salah");
      expect(ketikUang(t, t.length, "", null, false, (x) => bacaLimit(x) !== "salah")).toEqual({ teks: t, caret: t.length, sah: false });
      expect(ketikUang(t, t.length, "", null, false, (x) => bacaHarga(x) !== "salah")).toEqual({ teks: t, caret: t.length, sah: false });
    }
  });
});

describe("zeros, empty and the maximum", () => {
  it("drops leading zeros and the caret keeps its digit", () => {
    expect(k("0012", 4)).toEqual({ teks: "12", caret: 2, sah: true });
    expect(k("05", 2, "0")).toEqual({ teks: "5", caret: 1, sah: true });
    expect(k("0", 1)).toEqual({ teks: "0", caret: 1, sah: true });
    expect(k("00", 2, "0")).toEqual({ teks: "0", caret: 1, sah: true });
    expect(k("1000", 1, "000")).toEqual({ teks: "1.000", caret: 1, sah: true });
  });
  it("an empty box stays empty", () => { expect(k("", 0)).toEqual({ teks: "", caret: 0, sah: true }); });
  it("accepts exactly the digits the parser accepts: 13 yes, 14 no", () => {
    expect(k("9999999999999", 13)).toEqual({ teks: "9.999.999.999.999", caret: 17, sah: true });
    expect(uangMasukan("99999999999999")).toBeNull();
    expect(k("99999999999999", 14).sah).toBe(false);
  });
  it("the value the parser reads from the shown text is the one it reads from the typed text", () => {
    for (const t of ["1250000", "Rp 1.250.000", "0012", "7", "", " 500 "]) expect(uangMasukan(k(t, t.length).teks)).toBe(uangMasukan(t));
  });
});

describe("a field whose parser keeps the digits and drops the rest (longgar)", () => {
  it("formats whatever is typed from its digits", () => {
    expect(k("Rp 5.000abc", 11, "", null, true)).toEqual({ teks: "5.000", caret: 5, sah: true });
    expect(k("", 0, "5", "mundur", true)).toEqual({ teks: "", caret: 0, sah: true });
  });
});

describe("a field with a stricter parser (limits, prices: dots only as thousands, no leading zero)", () => {
  const terima = (t: string) => bacaLimit(t) !== "salah";
  const s = (raw: string, caret: number, sebelum: string, hapus: "mundur" | "maju" | null = null) => ketikUang(raw, caret, sebelum, hapus, false, terima);
  it("keeps grouping while digits are typed: our own dot being one place off is not a refusal", () => {
    expect(s("1.0000", 6, "1.000")).toEqual({ teks: "10.000", caret: 6, sah: true });
    expect(s("12.3456", 7, "12.345")).toEqual({ teks: "123.456", caret: 7, sah: true });
    expect(s("1.00", 4, "1.000", "mundur")).toEqual({ teks: "100", caret: 3, sah: true });
  });
  it("still refuses what the person writes as a decimal or with a wrong grouping, and leading zeros", () => {
    expect(s("1.", 2, "1")).toEqual({ teks: "1.", caret: 2, sah: false });
    expect(s("1.5", 3, "1.")).toEqual({ teks: "1.5", caret: 3, sah: false });
    expect(s("1.00.000", 8, "1.00.00")).toEqual({ teks: "1.00.000", caret: 8, sah: false });
    expect(s("007", 3, "00")).toEqual({ teks: "007", caret: 3, sah: false });
    expect(s("5.000.0", 7, "5.000.")).toEqual({ teks: "5.000.0", caret: 7, sah: false });
  });
  it("a dot typed inside tidy text is the person's own and is judged as it stands", () => {
    expect(s("1.2.50", 4, "1.250")).toEqual({ teks: "1.2.50", caret: 4, sah: false });
  });
  it("a paste is judged as pasted: tidy thousands are taken, others are left", () => {
    expect(s("5.000.000", 9, "")).toEqual({ teks: "5.000.000", caret: 9, sah: true });
    expect(s("5000000", 7, "")).toEqual({ teks: "5.000.000", caret: 9, sah: true });
    expect(s("5.00", 4, "")).toEqual({ teks: "5.00", caret: 4, sah: false });
  });
  it("more digits than the limit allows stays as typed (the field then says so)", () => {
    expect(s("9000000000001", 13, "900.000.000.000").sah).toBe(false);
  });
});

describe("kelompokRibuan", () => {
  it("groups by thousands", () => {
    expect([ "", "7", "999", "1000", "1234567", "9999999999999" ].map(kelompokRibuan)).toEqual(["", "7", "999", "1.000", "1.234.567", "9.999.999.999.999"]);
  });

  it("a Backspace or Delete over a selection of only the dot changes nothing; a collapsed caret still takes the neighbouring digit", () => {
    expect(ketikUang("1000", 1, "1.000", "mundur", false, undefined, { awal: 1, akhir: 2 })).toMatchObject({ teks: "1.000", sah: true });
    expect(ketikUang("1000", 1, "1.000", "maju", false, undefined, { awal: 1, akhir: 2 })).toMatchObject({ teks: "1.000", sah: true });
    expect(ketikUang("1000", 1, "1.000", "mundur", false, undefined, { awal: 2, akhir: 2 }).teks).toBe("0");
    expect(ketikUang("1000", 1, "1.000", "mundur").teks).toBe("0");
    // a selection that holds a digit is a normal deletion
    expect(ketikUang("000", 0, "1.000", "mundur", false, undefined, { awal: 0, akhir: 2 }).teks).toBe("0");
  });

  it("a selected comma (or Rp, or a space) is deleted as usual; only selected dots of a tidy number are kept", () => {
    expect(ketikUang("15", 1, "1,5", "mundur", false, undefined, { awal: 1, akhir: 2 }).teks).toBe("15");
    expect(ketikUang("15", 1, "1,5", "maju", false, undefined, { awal: 1, akhir: 2 }).teks).not.toBe("1,5");
    expect(ketikUang("1.000", 1, "1.000", "mundur", false, undefined, { awal: 1, akhir: 2 }).teks).toBe("1.000");
  });
});
