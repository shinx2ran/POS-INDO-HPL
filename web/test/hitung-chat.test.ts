// The count chat's device reader (decisions 277, 279): racks, entries, code matching, quantity rules, the
// ask-which step and the exact decimal sum. Pure functions; every code and name below is invented.
import { describe, expect, it } from "vitest";
import type { BarangTautanHitung } from "../src/data/hitung.ts";
import { angkaTunggal, bacaPesan, entriDariPilihan, tambahQty, type BarisChat } from "../src/data/hitung-chat.ts";

const sat = (n: string, satuan = "lembar") => [{ satuan_jual_id: `s-${n}`, satuan, isi: 1 }];
const b = (n: string, kode: string, nama: string, satuan = "lembar", pecahan = false): BarangTautanHitung =>
  ({ barang_id: `b-${n}`, kode, nama, kategori: "x", satuan: sat(n, satuan), pecahan_boleh: pecahan });
const AREA = ["Rak A", "Rak X", "Gudang"];
const DAFTAR = [
  b("12", "HPL-0012", "Walnut"), b("120", "HPL-0120", "Oak"), b("77", "TQ-77AB", "Kayu Contoh"),
  b("22", "EDG-0022", "Edging Contoh", "meter", true), b("o", "BOX-5", "Kotak Lima", "kotak"),
  b("731a", "XY 731 BC", "Barang Satu"), b("40", "040", "Paku Contoh", "bungkus"),
];
const baca = (teks: string, rak: string | null = null, daftar = DAFTAR) => bacaPesan(teks, AREA, daftar, rak);
const satu = (teks: string, rak: string | null = "Rak A", daftar = DAFTAR): BarisChat => baca(teks, rak, daftar).baris[0]!;
const ringkas = (x: BarisChat) => x.entri.map((e) => `${e.kode}|${e.area}|${e.qty}`);

describe("racks", () => {
  it("a rack line sets the rack for the lines after it, case and spaces ignored", () => {
    const h = baca("rak a\nHPL-0012 5\nRAK X\nHPL-0012 7\nRakA\nHPL-0120 1");
    expect(h.baris.map((x) => x.rak)).toEqual(["Rak A", null, "Rak X", null, "Rak A", null]);
    expect(h.baris.flatMap(ringkas)).toEqual(["HPL-0012|Rak A|5", "HPL-0012|Rak X|7", "HPL-0120|Rak A|1"]);
    expect(h.rakAkhir).toBe("Rak A");
  });
  it("any area name is a rack, not only the ones that start with Rak", () => {
    const h = baca("gudang\nHPL-0012 2");
    expect(h.baris[0]!.rak).toBe("Gudang");
    expect(ringkas(h.baris[1]!)).toEqual(["HPL-0012|Gudang|2"]);
  });
  it("a rack and entries on one line, after a colon or a comma", () => {
    expect(ringkas(satu("Rak X: HPL-0012 5, HPL-0120 3", null))).toEqual(["HPL-0012|Rak X|5", "HPL-0120|Rak X|3"]);
    expect(ringkas(satu("rak x, HPL-0012 5", null))).toEqual(["HPL-0012|Rak X|5"]);
    expect(ringkas(satu("rak x HPL-0012 5", null))).toEqual(["HPL-0012|Rak X|5"]);
  });
  it("the rack before the message holds for its first lines", () => {
    expect(ringkas(satu("HPL-0012 5", "Rak X"))).toEqual(["HPL-0012|Rak X|5"]);
  });
  it("an entry with no rack yet is unread (to the assistant); a name that is only the start of another area is no rack", () => {
    const x = satu("HPL-0012 5", null);
    expect(x.belum).toMatchObject({ sebab: "rak_belum", kirimAsisten: true });
    expect(x.entri).toEqual([]);
    const y = bacaPesan("rak ab", ["Rak A", "Rak AB"], DAFTAR, null);
    expect(y.baris[0]!.rak).toBe("Rak AB");
    const z = bacaPesan("rak ab 5", ["Rak A"], DAFTAR, null);
    expect(z.baris[0]!.rak).toBeNull();
  });
  it("a rack that is not an area of the link is no rack", () => {
    const h = baca("Rak Q\nHPL-0012 5");
    expect(h.baris[0]!.rak).toBeNull();
    expect(h.baris[0]!.belum).not.toBeNull();
    expect(h.baris[1]!.belum?.sebab).toBe("rak_belum");
  });
  it("a line with a rack and an unreadable rest keeps the rack and is unread whole", () => {
    const h = baca("Rak X: ada sepuluh lembar walnut\nHPL-0012 5");
    expect(h.baris[0]!.rak).toBe("Rak X");
    expect(h.baris[0]!.belum).toMatchObject({ sebab: "format", kirimAsisten: true });
    expect(ringkas(h.baris[1]!)).toEqual(["HPL-0012|Rak X|5"]);
  });
  it("blank lines are skipped", () => {
    expect(baca("\n  \nrak a\n\n").baris).toHaveLength(1);
  });
});

describe("entries", () => {
  it.each(["HPL-0012 5", "HPL-0012=5", "HPL-0012 = 5", "HPL-0012: 5", "HPL-0012 x 5", "HPL-0012 X 5", "HPL-0012x5", "HPL-0012 × 5"])("%s is code HPL-0012, quantity 5", (t) => {
    expect(ringkas(satu(t))).toEqual(["HPL-0012|Rak A|5"]);
  });
  it("several entries on one line, separated by commas", () => {
    expect(ringkas(satu("HPL-0012 5, HPL-0120 3,TQ-77AB=2"))).toEqual(["HPL-0012|Rak A|5", "HPL-0120|Rak A|3", "TQ-77AB|Rak A|2"]);
  });
  it("a decimal comma stays inside its quantity", () => {
    expect(ringkas(satu("EDG-0022 2,5, HPL-0012 3"))).toEqual(["EDG-0022|Rak A|2.5", "HPL-0012|Rak A|3"]);
    expect(ringkas(satu("EDG-0022 2,5"))).toEqual(["EDG-0022|Rak A|2.5"]);
    expect(ringkas(satu("EDG-0022 0.5"))).toEqual(["EDG-0022|Rak A|0.5"]);
  });
  it("the entry carries the item id, the code and the first unit", () => {
    expect(satu("HPL-0012 5").entri[0]).toEqual({ barang_id: "b-12", kode: "HPL-0012", area: "Rak A", qty: "5", satuan_jual_id: "s-12" });
  });
  it("zero is a count (looked, found none)", () => {
    expect(ringkas(satu("HPL-0012 0"))).toEqual(["HPL-0012|Rak A|0"]);
  });
  it("one unread entry makes the whole line unread: nothing of it is added", () => {
    const x = satu("HPL-0012 5, ZZZ-9999 3");
    expect(x.entri).toEqual([]);
    expect(x.belum).toMatchObject({ sebab: "kode_tidak_dikenal", kirimAsisten: true });
  });
  it.each(["walnut lima", "5 HPL-0012", "HPL-0012 5 lembar"])("%s is not <code> <qty>: unread, to the assistant", (t) => {
    expect(satu(t).belum).toMatchObject({ kirimAsisten: true });
  });
});

// [rev 3.13 review] (decision 277) a code may contain a size or a number: never read "HPL 4X8" as item "HPL 4", qty 8
describe("a code with a size or a number in it", () => {
  const UKURAN = [b("4", "HPL 4", "Papan Empat"), b("48", "HPL 4X8", "Papan Empat Delapan"), b("7", "XY 731", "Seven"), b("72", "XY 731 2", "Seven Dua"),
    b("9", "AB-1", "Satu"), b("95", "AB-15", "Satu Lima"), b("73", "XY 7315", "Seven Tiga Satu Lima")];
  const baris = (t: string, daftar = UKURAN) => satu(t, "Rak A", daftar);
  it("the whole text is an item's code and no other reading fits: unread with the hint, nothing added, not sent to the assistant", () => {
    const D = [b("48", "HPL 4X8", "Papan Empat Delapan"), b("7", "XY 731", "Seven")];
    for (const [t, kode] of [["HPL 4X8", "HPL 4X8"], ["hpl 4x8", "HPL 4X8"], ["HPL   4X8", "HPL 4X8"], ["XY-731", "XY 731"], ["xy.731", "XY 731"]] as const) {
      const x = baris(t, D);
      expect(x.entri, t).toEqual([]);
      expect(x.tanya, t).toEqual([]);
      expect(x.belum, t).toEqual({ sebab: "jumlah_belum", pesan: `Jumlah belum ditulis untuk ${kode}`, kirimAsisten: false });
    }
  });
  it("digit groups are never joined across a separator: AB-1 5 is AB-1 with 5 (not AB-15), XY 731 5 is XY 731 with 5 (not XY 7315)", () => {
    expect(ringkas(baris("AB-1 5"))).toEqual(["AB-1|Rak A|5"]);
    expect(baris("AB-1 5").belum).toBeNull();
    expect(baris("AB-1 5").tanya).toEqual([]);
    expect(ringkas(baris("XY 731 5"))).toEqual(["XY 731|Rak A|5"]);
    expect(baris("XY 731 5").tanya).toEqual([]);
    expect(ringkas(baris("AB-15 5"))).toEqual(["AB-15|Rak A|5"]);
  });
  it("both readings fit items: the device asks with two buttons, picks nothing, and does not send the line to the assistant", () => {
    for (const [t, a, bk, qty] of [["HPL 4X8", "HPL 4", "HPL 4X8", "8"], ["hpl 4x8", "HPL 4", "HPL 4X8", "8"], ["XY 731 2", "XY 731", "XY 731 2", "2"]] as const) {
      const x = baris(t);
      expect(x.entri, t).toEqual([]);
      expect(x.belum, t).toBeNull();
      expect(x.tanya, t).toHaveLength(1);
      const q = x.tanya[0]!;
      expect(q.kodeKetik).toBe(t.toUpperCase());
      expect(q.qty).toBe(qty);
      expect(q.area).toBe("Rak A");
      expect(q.kandidat.map((k) => k.kode)).toEqual([a, bk]);
      expect(q.kandidat.map((k) => k.tanpaJumlah === true)).toEqual([false, true]);
    }
  });
  it("[rev 3.13 review] the whole text is matched like a code: run together, any case, and 'x' written as the sign \u00d7: still asks, never picks", () => {
    for (const t of ["hpl4x8", "HPL4X8", "HPL 4\u00d78", "hpl 4\u00d7 8", "HPL-4x8"]) {
      const x = baris(t);
      expect(x.entri, t).toEqual([]);
      expect(x.belum, t).toBeNull();
      expect(x.tanya, t).toHaveLength(1);
      const q = x.tanya[0]!;
      expect(q.qty, t).toBe("8");
      expect(q.kandidat.map((k) => k.kode), t).toEqual(["HPL 4", "HPL 4X8"]);
      expect(q.kandidat.map((k) => k.tanpaJumlah === true), t).toEqual([false, true]);
    }
  });
  it("[rev 3.13 review] an item stored as 'HPL 4 x 8' typed 'HPL 4x8' asks too", () => {
    const D = [b("4", "HPL 4", "Papan Empat"), b("48", "HPL 4 x 8", "Papan Empat Delapan")];
    for (const t of ["HPL 4x8", "hpl4x8", "HPL 4\u00d78"]) {
      const x = baris(t, D);
      expect(x.entri, t).toEqual([]);
      expect(x.tanya, t).toHaveLength(1);
      expect(x.tanya[0]!.kandidat.map((k) => k.kode), t).toEqual(["HPL 4", "HPL 4 x 8"]);
    }
  });
  it("[rev 3.13 review] the whole text is the item's code and the split reading is none or the same item: the quantity is missing, as before", () => {
    const D = [b("48", "HPL 4X8", "Papan Empat Delapan")];
    for (const t of ["hpl4x8", "HPL 4\u00d78"]) {
      const x = baris(t, D);
      expect(x.entri, t).toEqual([]);
      expect(x.tanya, t).toEqual([]);
      expect(x.belum, t).toEqual({ sebab: "jumlah_belum", pesan: "Jumlah belum ditulis untuk HPL 4X8", kirimAsisten: false });
    }
  });
  it("[rev 3.13 review] 'x' as the sign \u00d7 is read like the letter in a code with a quantity after it", () => {
    expect(ringkas(baris("HPL 4\u00d78 3"))).toEqual(["HPL 4X8|Rak A|3"]);
    expect(ringkas(baris("hpl 4x8 3"))).toEqual(["HPL 4X8|Rak A|3"]);
    expect(ringkas(baris("HPL 4\u00d7 5"))).toEqual(["HPL 4|Rak A|5"]);
  });
  it("with a quantity written it is read as before, in either spelling", () => {
    expect(ringkas(baris("HPL 4X8 3"))).toEqual(["HPL 4X8|Rak A|3"]);
    expect(ringkas(baris("HPL 4X8 = 3"))).toEqual(["HPL 4X8|Rak A|3"]);
    expect(ringkas(baris("HPL 4X8x3"))).toEqual(["HPL 4X8|Rak A|3"]);
    expect(ringkas(baris("HPL 4 x 5"))).toEqual(["HPL 4|Rak A|5"]);
    expect(ringkas(baris("XY 731 2 5"))).toEqual(["XY 731 2|Rak A|5"]);
    expect(ringkas(baris("XY 731: 2"))).toEqual(["XY 731|Rak A|2"]);
  });
  it("the question sits beside the entries of its line, which are read", () => {
    const x = baris("HPL 4 3, HPL 4X8");
    expect(ringkas(x)).toEqual(["HPL 4|Rak A|3"]);
    expect(x.tanya).toHaveLength(1);
    expect(x.belum).toBeNull();
  });
  it("zeros are not dropped for this check: HPL-0012 0 is still the item HPL-0012 with zero", () => {
    expect(ringkas(satu("HPL-0012 0"))).toEqual(["HPL-0012|Rak A|0"]);
  });
  it("the hint is the item's own code even when typed otherwise", () => {
    expect(satu("hpl-0012").belum).toMatchObject({ sebab: "jumlah_belum", pesan: "Jumlah belum ditulis untuk HPL-0012", kirimAsisten: false });
  });
});

describe("code matching", () => {
  it("exact first: a code equal to an item code wins even when other items match after normalising", () => {
    const daftar = [b("1", "A-1", "Satu"), b("2", "A1", "Dua")];
    expect(satu("A-1 4", "Rak A", daftar).entri[0]!.kode).toBe("A-1");
    expect(satu("A1 4", "Rak A", daftar).entri[0]!.kode).toBe("A1");
  });
  it("then ignoring separators, spaces, case and leading zeros of the numeric part", () => {
    for (const t of ["hpl-12 5", "HPL 12 5", "hpl0012 5", "Hpl.0012 5", "HPL - 00012 5", "hpl 0012 5"]) expect(satu(t).entri[0]?.kode, t).toBe("HPL-0012");
    expect(satu("hpl 120 5").entri[0]!.kode).toBe("HPL-0120");
    expect(satu("tq77ab 5").entri[0]!.kode).toBe("TQ-77AB");
    expect(satu("40 5").entri[0]!.kode).toBe("040");
  });
  it("leading zeros are dropped only in the numeric part: HPL-0012 and HPL-0120 stay apart", () => {
    expect(satu("HPL-012 5").entri[0]!.kode).toBe("HPL-0012");
    expect(satu("HPL-1200 5").belum).not.toBeNull();
    expect(satu("HPL-120 5").entri[0]!.kode).toBe("HPL-0120");
  });
  it("then the letter O read as zero", () => {
    expect(satu("HPL-OO12 5").entri[0]!.kode).toBe("HPL-0012");
    expect(satu("hpl-o12 5").entri[0]!.kode).toBe("HPL-0012");
    expect(satu("B0X-5 2").entri[0]!.kode).toBe("BOX-5");
  });
  it("a code that fits two items after normalising is ambiguous: unread, to the assistant", () => {
    const daftar = [b("1", "A-1", "Satu"), b("2", "A 1", "Dua")];
    const x = satu("a1 4", "Rak A", daftar);
    expect(x.belum).toMatchObject({ sebab: "kode_ambigu", kirimAsisten: true });
    expect(x.entri).toEqual([]);
  });
  it("an unknown code is unread", () => {
    expect(satu("ZZZ-9 5").belum).toMatchObject({ sebab: "kode_tidak_dikenal", kirimAsisten: true });
  });
});

describe("a code with spaces: the last number is the quantity", () => {
  it("'731 bc 5' reads code '731 bc' (by its end) and quantity 5", () => {
    expect(ringkas(satu("731 bc 5"))).toEqual(["XY 731 BC|Rak A|5"]);
  });
  it("the full code with spaces, with = , and run together", () => {
    expect(ringkas(satu("xy 731 bc = 5"))).toEqual(["XY 731 BC|Rak A|5"]);
    expect(ringkas(satu("xy731bc=5"))).toEqual(["XY 731 BC|Rak A|5"]);
    expect(ringkas(satu("731bc 5"))).toEqual(["XY 731 BC|Rak A|5"]);
    expect(ringkas(satu("xy 731 bc x 5"))).toEqual(["XY 731 BC|Rak A|5"]);
  });
  it("the match must start at a word boundary of the original code: '31 bc' does not match", () => {
    expect(satu("31 bc 5").belum).toMatchObject({ sebab: "kode_tidak_dikenal", kirimAsisten: true });
  });
  it("a typed code of fewer than 3 characters or with no digit does not match by its end", () => {
    expect(satu("bc 5").belum).toMatchObject({ sebab: "kode_tidak_dikenal" });
    expect(satu("1 bc 5").belum).toMatchObject({ sebab: "kode_tidak_dikenal" });
    expect(satu("xybc 5").belum).toMatchObject({ sebab: "kode_tidak_dikenal" });
  });
  it("letter O is read as zero in the suffix step too", () => {
    const daftar = [b("1", "XY 703 BC", "Barang Dua")];
    expect(ringkas(satu("7o3 bc 5", "Rak A", daftar))).toEqual(["XY 703 BC|Rak A|5"]);
  });
  it("two items with the same end: the device asks, with one candidate per code, and reads nothing yet", () => {
    const daftar = [...DAFTAR, b("731b", "QZ 731 BC", "Barang Dua")];
    const x = satu("731 bc 5", "Rak A", daftar);
    expect(x.belum).toBeNull();
    expect(x.entri).toEqual([]);
    expect(x.tanya).toHaveLength(1);
    expect(x.tanya[0]).toMatchObject({ kodeKetik: "731 BC", area: "Rak A", qty: "5" });
    expect(x.tanya[0]!.kandidat.map((k) => k.kode).sort()).toEqual(["QZ 731 BC", "XY 731 BC"]);
    // a pick makes the entry
    const peta = new Map(daftar.map((d) => [d.barang_id, d]));
    expect(entriDariPilihan(x.tanya[0]!, "b-731b", peta)).toEqual({ entri: { barang_id: "b-731b", kode: "QZ 731 BC", area: "Rak A", qty: "5", satuan_jual_id: "s-731b" } });
  });
  it("more than 8 items with the same end: unread, to the assistant", () => {
    const daftar = Array.from({ length: 9 }, (_, i) => b(`m${i}`, `K${i} 731 BC`, `Barang ${i}`));
    expect(satu("731 bc 5", "Rak A", daftar).belum).toMatchObject({ sebab: "kode_tidak_dikenal", kirimAsisten: true });
    expect(satu("731 bc 5", "Rak A", daftar.slice(0, 8)).tanya[0]!.kandidat).toHaveLength(8);
  });
  it("a mixed line: one entry read at once, one asked", () => {
    const daftar = [...DAFTAR, b("731b", "QZ 731 BC", "Barang Dua")];
    const x = satu("731 BC 2, 40 3", "Rak A", daftar);
    expect(ringkas(x)).toEqual(["040|Rak A|3"]);
    expect(x.tanya).toHaveLength(1);
    const y = satu("731 BC 2, 40 3");
    expect(ringkas(y)).toEqual(["XY 731 BC|Rak A|2", "040|Rak A|3"]);
  });
  it("a question whose candidates all refuse the quantity is unread with the reader's text; one that refuses is not offered", () => {
    const daftar = [b("1", "XY 731 BC", "Satu", "lembar", true), b("2", "QZ 731 BC", "Dua", "lembar", false)];
    const x = satu("731 bc 2,5", "Rak A", daftar);
    expect(x.tanya[0]!.kandidat.map((k) => k.kode)).toEqual(["XY 731 BC"]);
    const y = satu("731 bc 2,5", "Rak A", [daftar[1]!, b("3", "QZ 731 BC", "Tiga", "lembar", false)]);
    expect(y.belum).toMatchObject({ sebab: "qty_salah", kirimAsisten: false });
  });
});

describe("quantities use the page's reader", () => {
  it("a thousands dot is refused with the reader's own text, and is not sent to the assistant", () => {
    const x = satu("HPL-0012 1.000");
    expect(x.belum).toMatchObject({ sebab: "qty_salah", kirimAsisten: false });
    expect(x.belum!.pesan).toMatch(/tanpa titik ribuan/);
    expect(x.entri).toEqual([]);
  });
  it("a fraction of an item that takes none is refused; a decimal of one that takes it is read", () => {
    expect(satu("HPL-0012 2,5").belum).toMatchObject({ sebab: "qty_salah", kirimAsisten: false });
    expect(ringkas(satu("EDG-0022 2,5"))).toEqual(["EDG-0022|Rak A|2.5"]);
    expect(satu("EDG-0022 2,55").belum).toMatchObject({ sebab: "qty_salah" });
  });
  it("a quantity of more than 11 digits is refused", () => {
    expect(satu("HPL-0012 123456789012").belum).toMatchObject({ sebab: "qty_salah" });
  });
});

describe("decision 279: the exact sum", () => {
  it("adds in decimal, never in floating point", () => {
    expect(tambahQty("5", "3")).toBe("8");
    expect(tambahQty("0.1", "0.2")).toBe("0.3");
    expect(tambahQty("12.5", "7.5")).toBe("20");
    expect(tambahQty("99999999999", "1")).toBe("100000000000");
    expect(tambahQty("2,5", "0.5")).toBe("3");
    expect(tambahQty("abc", "1")).toBeNull();
  });
  it("reads the one number of a line", () => {
    expect(angkaTunggal("walnut 5")).toBe("5");
    expect(angkaTunggal("walnut 2,5")).toBe("2,5");
    expect(angkaTunggal("HPL 12 walnut 5")).toBeNull();
    expect(angkaTunggal("walnut")).toBeNull();
  });
});

describe("racks with rows in the name (Rak A-2): case, spaces, dashes and dots are ignored", () => {
  const BARIS = ["Rak A-2", "Rak X-1", "Gudang"];
  const rak = (t: string, area = BARIS) => bacaPesan(t, area, DAFTAR, null);
  it.each(["rak a2", "Rak A 2", "RAK A-2", "rak a.2", "Rak-A-2", "rakA2"])("%s is the rack Rak A-2", (t) => {
    const h = rak(t);
    expect(h.baris[0]!.rak).toBe("Rak A-2");
    expect(h.rakAkhir).toBe("Rak A-2");
    expect(h.tertunda).toBeNull();
  });
  it("entries after such a rack, on the same line or the next", () => {
    expect(ringkas(rak("rak x 1: HPL-0012 5").baris[0]!)).toEqual(["HPL-0012|Rak X-1|5"]);
    expect(ringkas(rak("rak a-2\nHPL-0012 5").baris[1]!)).toEqual(["HPL-0012|Rak A-2|5"]);
  });
  it("a bare 'A2' or '2' is never a rack, and 'rak a' is not 'Rak A-2'", () => {
    for (const t of ["A2", "a-2", "2", "x1", "rak a", "rak"]) {
      const h = rak(t);
      expect(h.baris[0]!.rak, t).toBeNull();
      expect(h.baris[0]!.rakTanya, t).toBeNull();
    }
    expect(rak("A2").baris[0]!.belum).not.toBeNull();
  });
  it("a name that only starts like an area is not that rack (rak a-21 is not Rak A-2)", () => {
    expect(rak("rak a-21 HPL-0012 5").baris[0]!.rak).toBeNull();
  });
  it("two areas with the same key: the device asks which, and holds the rest of the message", () => {
    const h = rak("rak a2: HPL-0012 5\nHPL-0120 3", ["Rak A-2", "Rak A.2", "Gudang"]);
    expect(h.baris).toHaveLength(1);
    expect(h.baris[0]!.rakTanya).toEqual(["Rak A-2", "Rak A.2"]);
    expect(h.baris[0]!.entri).toEqual([]);
    expect(h.rakAkhir).toBeNull();
    expect(h.tertunda).toBe("HPL-0012 5\nHPL-0120 3");
    // after the answer the held text is read from the chosen rack
    const h2 = bacaPesan(h.tertunda!, ["Rak A-2", "Rak A.2", "Gudang"], DAFTAR, "Rak A.2");
    expect(h2.baris.flatMap(ringkas)).toEqual(["HPL-0012|Rak A.2|5", "HPL-0120|Rak A.2|3"]);
  });
  it("an ambiguous rack alone holds nothing; lines before it are read as usual", () => {
    const h = bacaPesan("gudang\nHPL-0012 2\nrak a2", ["Rak A-2", "Rak A.2", "Gudang"], DAFTAR, null);
    expect(h.baris.map((x) => x.rakTanya)).toEqual([null, null, ["Rak A-2", "Rak A.2"]]);
    expect(h.baris[1]!.entri).toHaveLength(1);
    expect(h.tertunda).toBeNull();
    expect(h.rakAkhir).toBe("Gudang");
  });
  it("the longest name wins: 'rak a-2' is not 'Rak A' plus the entry '2 ...'", () => {
    expect(bacaPesan("rak a-2", ["Rak A", "Rak A-2"], DAFTAR, null).baris[0]!.rak).toBe("Rak A-2");
    expect(bacaPesan("rak a", ["Rak A", "Rak A-2"], DAFTAR, null).baris[0]!.rak).toBe("Rak A");
  });
});
