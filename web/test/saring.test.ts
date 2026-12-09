// The list filter helper (data/saring.ts): words, case, spaces, amounts with or without thousand dots, nota numbers with or
// without dashes, dates in both styles, the "looks like a nota number" check and the quick date ranges. Invented data only.
import { describe, expect, it } from "vitest";
import { bidangTanggal, cocok, kataDari, miripNomorNota, rapikan, rentangCepat, saring } from "../src/data/saring.ts";

const baris = { nomor: "INV-261207-001", pembeli: "Toko Bangunan Maju", kasir: "Sari Contoh", total: 185_000, metode: "tunai", tanggal: "2026-12-07" };
const f = (r: typeof baris) => [r.nomor, r.pembeli, r.kasir, r.total, r.metode, ...bidangTanggal(r.tanggal)];

describe("words", () => {
  it("nothing typed (or only spaces) matches every row", () => {
    expect(cocok("", f(baris))).toBe(true);
    expect(cocok("   ", [])).toBe(true);
  });
  it("ignores case and extra spaces, and every word must be found", () => {
    expect(cocok("  TOKO    bangunan ", f(baris))).toBe(true);
    expect(cocok("maju sari", f(baris))).toBe(true);        // two words in two different fields
    expect(cocok("maju budi", f(baris))).toBe(false);       // one word is missing
    expect(kataDari("  A   b ")).toEqual(["a", "b"]);
    expect(rapikan("  A   b ")).toBe("a b");
  });
  it("a word is found inside a field, in any position", () => {
    expect(cocok("angun", f(baris))).toBe(true);
    expect(cocok("zzz", f(baris))).toBe(false);
  });
  it("empty and missing fields are ignored, never matched as text", () => {
    expect(cocok("null", [null, undefined, ""])).toBe(false);
    expect(cocok("undefined", [undefined])).toBe(false);
  });
});

describe("amounts", () => {
  it("185000 and 185.000 both find Rp 185.000, and so does Rp 185.000 typed whole", () => {
    expect(cocok("185000", f(baris))).toBe(true);
    expect(cocok("185.000", f(baris))).toBe(true);
    expect(cocok("rp 185.000", f(baris))).toBe(true);
    expect(cocok("Rp185.000", f(baris))).toBe(false);       // "rp185.000" is one word that no field holds
  });
  it("an amount shown with dots is found without them, for a bigger amount too", () => {
    expect(cocok("1250000", [1_250_000])).toBe(true);
    expect(cocok("1.250.000", [1_250_000])).toBe(true);
    expect(cocok("1.250.000", [1_250_001])).toBe(false);
    expect(cocok("185.001", f(baris))).toBe(false);
  });
  it("an amount typed with dots also finds the same digits written without them in text", () => {
    expect(cocok("1.250.000", ["Rp 1250000"])).toBe(true);
  });
  it("a negative amount and a bigint are searchable", () => {
    expect(cocok("-5.000", [-5000])).toBe(true);
    expect(cocok("9007199254740993", [9007199254740993n])).toBe(true);
  });
  it("does not make up matches: a word without a digit never matches through dots", () => {
    expect(cocok("a.b", ["ab"])).toBe(false);
  });
});

describe("nota numbers and dates", () => {
  it("a nota number is found with or without its dashes, in any case", () => {
    expect(cocok("INV-261207-001", f(baris))).toBe(true);
    expect(cocok("inv261207001", f(baris))).toBe(true);
    expect(cocok("261207001", f(baris))).toBe(true);
    expect(cocok("261207-001", f(baris))).toBe(true);
    expect(cocok("inv-261207-002", f(baris))).toBe(false);
  });
  it("a supplier's number with slashes is found without them", () => {
    expect(cocok("inv/bt/2701/0042", ["INV/BT/2701/0042"])).toBe(true);
    expect(cocok("bt27010042", ["INV/BT/2701/0042"])).toBe(true);
  });
  it("a date is found in the ISO style, the screen's style and with no separators", () => {
    expect(bidangTanggal("2026-12-07")).toEqual(["2026-12-07", "07-12-2026"]);
    expect(bidangTanggal(null)).toEqual([]);
    expect(cocok("2026-12-07", f(baris))).toBe(true);
    expect(cocok("07-12-2026", f(baris))).toBe(true);
    expect(cocok("20261207", f(baris))).toBe(true);
    expect(cocok("2026-12-08", f(baris))).toBe(false);
  });
});

describe("saring", () => {
  const rows = [baris, { ...baris, nomor: "INV-261207-002", pembeli: "Bu Rina", total: 40_000 }, { ...baris, nomor: "INV-261208-001", pembeli: "Pak Dedi", total: 1_250_000, tanggal: "2026-12-08" }];
  it("keeps the order and returns a copy when nothing is typed", () => {
    const semua = saring(rows, "", f);
    expect(semua).toEqual(rows);
    expect(semua).not.toBe(rows);
  });
  it("filters by name, amount and number", () => {
    expect(saring(rows, "rina", f).map((r) => r.nomor)).toEqual(["INV-261207-002"]);
    expect(saring(rows, "1250000", f).map((r) => r.nomor)).toEqual(["INV-261208-001"]);
    expect(saring(rows, "261207", f).map((r) => r.nomor)).toEqual(["INV-261207-001", "INV-261207-002"]);
    expect(saring(rows, "tidak ada", f)).toEqual([]);
  });
});

describe("miripNomorNota", () => {
  it("accepts one complete number with a dash or slash and a digit", () => {
    for (const t of ["INV-261207-001", " inv-261207-001 ", "TK2-261207-014-K", "INV-261207-001-K2", "KW/12/0042"]) expect(miripNomorNota(t), t).toBe(true);
  });
  it("refuses plain words, amounts, several words and fragments", () => {
    for (const t of ["", "bangunan", "185000", "185.000", "INV 261207 001", "INV-", "-001", "Bu Rina", "a-1", "sari-contoh"]) expect(miripNomorNota(t), t).toBe(false);
  });
});

describe("rentangCepat", () => {
  it("today, the last 7 days (today included) and this month so far", () => {
    expect(rentangCepat("hari", "2026-12-09")).toEqual({ dari: "2026-12-09", sampai: "2026-12-09" });
    expect(rentangCepat("tujuh", "2026-12-09")).toEqual({ dari: "2026-12-03", sampai: "2026-12-09" });
    expect(rentangCepat("bulan", "2026-12-09")).toEqual({ dari: "2026-12-01", sampai: "2026-12-09" });
  });
  it("the last 7 days cross a month and a year end", () => {
    expect(rentangCepat("tujuh", "2027-01-03")).toEqual({ dari: "2026-12-28", sampai: "2027-01-03" });
    expect(rentangCepat("tujuh", "2027-03-02")).toEqual({ dari: "2027-02-24", sampai: "2027-03-02" });
  });
});
