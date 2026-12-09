// The check of the item template (data/barang-impor.ts): good rows of both stores, every kind of bad row with its sheet, row, column and
// reason, the example rows, the store the user is not pemilik of, and the parts. Every item, code and number is invented.
import { describe, expect, it } from "vitest";
import {
  bagiBagian, BATAS_BYTE_BAGIAN, cekBarang, desimalTeks, type GrupItem, JUDUL_BARANG, JUDUL_HARGA, kodeTokoDariLabel, LEMBAR_BARANG, LEMBAR_HARGA, muatanBagian,
} from "../src/data/barang-impor.ts";
import type { Sel } from "../src/data/xlsx.ts";
import { barang, type Isi, satuan } from "./barang-bantu.ts";

const SEMUA = { CV: "CV Contoh Jaya", TOKO2: "Toko Contoh Dua" };
const sheetB = (...r: Isi[][]): Sel[][] => [[...JUDUL_BARANG, "Cek (otomatis)"], ...r];
const sheetH = (...r: Isi[][]): Sel[][] => [[...JUDUL_HARGA, "Nama barang (otomatis)"], ...r];
const cek = (b: Isi[][], h: Isi[][], pemilik: Record<string, string> = SEMUA) => cekBarang(sheetB(...b), sheetH(...h), pemilik);
const alasan = (r: ReturnType<typeof cek>, lembar: string, baris: number) => r.masalah.filter((m) => m.lembar === lembar && m.baris === baris);

describe("the check: good rows", () => {
  const b = [
    barang("PLY-18", { nama: "Plywood 18 mm Contoh", kategori: "Plywood", tebal: 18, ukuran: "122 x 244 cm", volume: "0,05358", stokMin: 10, supplier: "PT Contoh Kayu", toqoo: "TQ-1, TQ-2" }),
    barang("PLF-PTH", { toko: "Toko kedua", dasar: "batang", pecahan: "Tidak" }),
    [null, null, null, null, null, null, null, null, null, null, null, null, null],   // a blank row between
    barang("LEM-1", { toko: "cv ", dasar: "kaleng", kategori: "Lem" }),
  ];
  const h = [
    satuan("PLY-18", "lembar", { isi: 1, standar: 350000, tukang: 340000, langganan: 330000, modal: 300000 }),
    satuan("PLF-PTH", "batang", { standar: "25000" }),
    satuan("PLF-PTH", "dus", { isi: 15, standar: 360000, tukang: "345000", modal: 999 }),
    satuan("LEM-1", "kaleng", { standar: 85000 }),
    satuan("LEM-1", "dus", { isi: "12", standar: 990000, langganan: 920000 }),
  ];

  it("groups the items per store with their units and counts items, units and prices", () => {
    const r = cek(b, h);
    expect(r.masalah).toEqual([]);
    expect(r.dibaca).toEqual({ barang: 3, satuan: 5 });
    expect(r.dilewati).toEqual({ barang: 0, satuan: 0 });
    expect(r.perToko).toEqual({ CV: { barang: 2, satuan: 3, harga: 6 }, TOKO2: { barang: 1, satuan: 2, harga: 3 } });
    expect(r.grup.map((g) => [g.toko, g.kode, g.satuan.length])).toEqual([["CV", "PLY-18", 1], ["TOKO2", "PLF-PTH", 2], ["CV", "LEM-1", 2]]);
  });

  it("sends the cells by column letter with the sheet row, and never Harga modal, Catatan or the automatic columns", () => {
    const r = cek(b, h);
    const ply = r.grup[0]!;
    expect(ply.barang).toEqual({ baris: 2, a: "PLY-18", b: "Plywood 18 mm Contoh", c: "TQ-1, TQ-2", d: "Plywood", e: "CV", f: "lembar", g: 18, h: "122 x 244 cm", i: "0,05358", j: 10, k: "PT Contoh Kayu" });
    expect(ply.satuan).toEqual([{ baris: 2, a: "PLY-18", b: "lembar", c: 1, d: 350000, e: 340000, f: 330000 }]);
    const pls = r.grup[1]!;
    expect(pls.barang.m).toBe("Tidak");
    expect(pls.satuan[1]).toEqual({ baris: 4, a: "PLF-PTH", b: "dus", c: 15, d: 360000, e: "345000" });
    for (const g of r.grup) for (const s of g.satuan) { expect(s).not.toHaveProperty("g"); expect(s).not.toHaveProperty("h"); }
    for (const g of r.grup) { expect(g.barang).not.toHaveProperty("l"); expect(g.barang).not.toHaveProperty("n"); }
  });

  it("reads the store label as the database does (without case, spaces collapsed)", () => {
    expect(["CV", " cv", "Toko kedua", "TOKO  KEDUA", "toko kedua"].map((x) => kodeTokoDariLabel(x.trim()))).toEqual(["CV", "CV", "TOKO2", "TOKO2", "TOKO2"]);
    expect(kodeTokoDariLabel("Toko ketiga")).toBeNull();
    expect(kodeTokoDariLabel("")).toBeNull();
  });

  it("takes a number cell and a text cell alike (Excel writes numbers, a copy from the web gives text)", () => {
    const x = cek([barang("A-1", { tebal: "0,8", stokMin: "1000", volume: 0.00238 })], [satuan("A-1", "dus", { standar: "185000", isi: "2,5" }), satuan("A-1", "lembar")]);
    expect(x.masalah).toEqual([]);
    expect(x.grup).toHaveLength(1);
  });
});

describe("the check: a bad Barang row is left out with its sheet, row, column and reason", () => {
  const unit = (kode: string) => satuan(kode, "lembar");
  const kasus: [string, Isi[], string, RegExp][] = [
    ["empty code", barang("X", { kode: null }), "A", /Kode barang kosong/],
    ["code with a space", barang("A B"), "A", /Kode barang kosong, lebih dari 20/],
    ["code of 21 characters", barang("A".repeat(21)), "A", /lebih dari 20/],
    ["no store", barang("P1", { toko: null }), "E", /Toko pemilik kosong/],
    ["unknown store", barang("P1", { toko: "Toko ketiga" }), "E", /"Toko ketiga" tidak dikenal/],
    ["no name", barang("P1", { nama: null }), "B", /Nama barang kosong/],
    ["name of 101 characters", barang("P1", { nama: "n".repeat(101) }), "B", /lebih dari 100/],
    ["no category", barang("P1", { kategori: null }), "D", /Kategori kosong/],
    ["no base unit", barang("P1", { dasar: null }), "F", /Satuan dasar kosong/],
    ["thickness over 200", barang("P1", { tebal: 201 }), "G", /Tebal/],
    ["thickness text", barang("P1", { tebal: "tebal" }), "G", /Tebal/],
    ["thickness 3 decimals", barang("P1", { tebal: "0.125" }), "G", /2 desimal/],
    ["volume 0", barang("P1", { volume: 0 }), "I", /Volume/],
    ["volume 10", barang("P1", { volume: 10 }), "I", /Volume/],
    ["volume 6 decimals", barang("P1", { volume: "0.000001" }), "I", /5 desimal/],
    ["minimum stock with a dot", barang("P1", { stokMin: "1.000" }), "J", /tanpa titik atau koma/],
    ["minimum stock with a comma", barang("P1", { stokMin: "1,5" }), "J", /bilangan bulat/],
    ["minimum stock negative", barang("P1", { stokMin: "-1" }), "J", /bilangan bulat/],
    ["sheet size of 41 characters", barang("P1", { ukuran: "u".repeat(41) }), "H", /Ukuran lembar/],
    ["supplier of 101 characters", barang("P1", { supplier: "s".repeat(101) }), "K", /Supplier utama/],
    ["fractions word", barang("P1", { pecahan: "Mungkin" }), "M", /Ya atau Tidak/],
    ["Toqoo ID of 101 characters", barang("P1", { toqoo: "t".repeat(101) }), "C", /ID Toqoo lebih dari 100/],
  ];
  it.each(kasus)("%s", (_nama, baris, kolom, teks) => {
    const r = cek([baris], [unit(String(baris[0] ?? "P1"))]);
    const m = alasan(r, LEMBAR_BARANG, 2);
    expect(m.map((x) => x.kolom)).toContain(kolom);
    expect(m.find((x) => x.kolom === kolom)!.alasan).toMatch(teks);
    expect(r.grup).toEqual([]);
    expect(r.dilewati.barang).toBe(1);
  });

  it("a code twice: both rows are left out, and so are the unit rows of that code", () => {
    const r = cek([barang("D-1"), barang("d-1", { nama: "Lain" })], [satuan("D-1", "lembar")]);
    expect(alasan(r, LEMBAR_BARANG, 2)[0]!.alasan).toMatch(/dobel di lembar Barang \(baris 2 dan 3\)/);
    expect(alasan(r, LEMBAR_BARANG, 3)).toHaveLength(1);
    expect(alasan(r, LEMBAR_HARGA, 2)[0]).toMatchObject({ jenis: "turunan" });
    expect(r.grup).toEqual([]);
    expect(r.dilewati).toEqual({ barang: 2, satuan: 1 });
  });

  it("a Toqoo ID on two rows is refused on the second, without case", () => {
    const r = cek([barang("T-1", { toqoo: "AB-1, AB-2" }), barang("T-2", { toqoo: "ab-2" })], [satuan("T-1", "lembar"), satuan("T-2", "lembar")]);
    expect(alasan(r, LEMBAR_BARANG, 3)[0]!.alasan).toMatch(/ID Toqoo "ab-2" dipakai lebih dari sekali \(baris 2 dan 3\)/);
    expect(r.grup.map((g) => g.kode)).toEqual(["T-1"]);
  });

  it("the unit rows of an item that is left out say why, and the other items still load", () => {
    const r = cek([barang("OK-1"), barang("BAD-1", { nama: null })], [satuan("OK-1", "lembar"), satuan("BAD-1", "lembar"), satuan("BAD-1", "dus", { isi: 12 })]);
    expect(r.grup.map((g) => g.kode)).toEqual(["OK-1"]);
    const m = alasan(r, LEMBAR_HARGA, 3);
    expect(m[0]).toMatchObject({ jenis: "turunan", kolom: "A" });
    expect(m[0]!.alasan).toMatch(/Barang "BAD-1" tidak dimuat karena barisnya bermasalah/);
    expect(r.dilewati).toEqual({ barang: 1, satuan: 2 });
  });

  it("one row with several faults gets one entry per column and counts once", () => {
    const r = cek([barang("M-1", { nama: null, kategori: null, toko: "?" })], [satuan("M-1", "lembar")]);
    expect(alasan(r, LEMBAR_BARANG, 2).map((x) => x.kolom).sort()).toEqual(["B", "D", "E"]);
    expect(r.dilewati.barang).toBe(1);
  });
});

describe("the check: a bad Satuan & Harga row is left out with its reason", () => {
  const dasar = barang("S-1");
  const kasus: [string, Isi[], string, RegExp][] = [
    ["a code that is not in sheet Barang", satuan("TIDAK-ADA", "lembar"), "A", /"TIDAK-ADA" tidak ada di lembar Barang/],
    ["no code", satuan("S-1", "dus", { isi: 12 }).map((v, i) => (i === 0 ? null : v)), "A", /Kode barang kosong/],
    ["no unit", satuan("S-1", "dus").map((v, i) => (i === 1 ? null : v)), "B", /Satuan jual kosong/],
    ["unit of 21 characters", satuan("S-1", "u".repeat(21)), "B", /lebih dari 20/],
    ["isi 0", satuan("S-1", "dus", { isi: 0 }), "C", /Isi harus angka lebih dari 0/],
    ["isi text", satuan("S-1", "dus", { isi: "banyak" }), "C", /Isi harus angka/],
    ["isi 4 decimals", satuan("S-1", "dus", { isi: "1.2345" }), "C", /3 desimal/],
    ["isi that reads as thousands or decimals", satuan("S-1", "dus", { isi: "1.500" }), "C", /ribuan atau desimal/],
    ["isi missing", satuan("S-1", "dus", { isi: null }), "C", /Isi harus angka/],
    ["the base unit with isi 2", satuan("S-1", "lembar", { isi: 2 }), "C", /Satuan dasar "lembar" harus berisi 1/],
    ["the base unit in other case with isi 2", satuan("S-1", "LEMBAR", { isi: 2 }), "C", /harus berisi 1/],
    ["no Harga Standar", satuan("S-1", "dus", { standar: null }), "D", /Harga Standar wajib diisi/],
    ["Standar with a thousands dot", satuan("S-1", "dus", { standar: "350.000" }), "D", /Harga Standar harus rupiah bulat/],
    ["Tukang with a comma", satuan("S-1", "dus", { tukang: "340,000" }), "E", /Harga Tukang harus rupiah bulat/],
    ["Langganan with Rp", satuan("S-1", "dus", { langganan: "Rp 330000" }), "F", /Harga Langganan harus rupiah bulat/],
    ["a price with cents (number cell)", satuan("S-1", "dus", { standar: 350000.5 }), "D", /rupiah bulat/],
    ["a negative price", satuan("S-1", "dus", { standar: "-1" }), "D", /rupiah bulat/],
  ];
  it.each(kasus)("%s", (_nama, baris, kolom, teks) => {
    const r = cek([dasar], [satuan("S-1", "lembar"), baris]);
    const m = alasan(r, LEMBAR_HARGA, 3);
    expect(m.map((x) => x.kolom)).toContain(kolom);
    expect(m.find((x) => x.kolom === kolom)!.alasan).toMatch(teks);
    // the item stays, with its good unit; only the bad row is out
    expect(r.grup.map((g) => [g.kode, g.satuan.length])).toEqual([["S-1", 1]]);
    expect(r.dilewati).toEqual({ barang: 0, satuan: 1 });
  });

  it("a unit twice for one item (without case) is left out on the second row", () => {
    const r = cek([dasar], [satuan("S-1", "lembar"), satuan("S-1", "dus", { isi: 12 }), satuan("s-1", "DUS", { isi: 12 })]);
    expect(alasan(r, LEMBAR_HARGA, 4)[0]!.alasan).toMatch(/Satuan "DUS" dobel untuk barang s-1/);
    expect(r.grup[0]!.satuan.map((s) => s.baris)).toEqual([2, 3]);
  });

  it("an item whose every unit row is bad is not loaded, and says so on its Barang row", () => {
    const r = cek([dasar, barang("S-2")], [satuan("S-1", "dus", { standar: null }), satuan("S-2", "lembar")]);
    expect(r.grup.map((g) => g.kode)).toEqual(["S-2"]);
    expect(alasan(r, LEMBAR_BARANG, 2)[0]!.alasan).toMatch(/tidak ada satu pun baris Satuan & Harga yang benar/);
  });

  it("an item with no unit row at all says so", () => {
    const r = cek([dasar], []);
    expect(r.grup).toEqual([]);
    expect(alasan(r, LEMBAR_BARANG, 2)[0]!.alasan).toMatch(/belum punya baris di lembar Satuan & Harga/);
  });

  it("a row of the other sheet is never mixed up: a unit of an item of the other store goes with its own store", () => {
    const r = cek([barang("K-1", { toko: "Toko kedua" }), barang("K-2")], [satuan("K-2", "lembar"), satuan("K-1", "lembar")]);
    expect(r.grup.map((g) => [g.toko, g.kode, g.satuan.map((s) => s.a)])).toEqual([["TOKO2", "K-1", ["K-1"]], ["CV", "K-2", ["K-2"]]]);
  });
});

describe("the check: example rows and the store the user may not load", () => {
  it("leaves CONTOH rows out (code, name, or the exact marker in Catatan), with the rows of their units, and is not fooled by the word contoh", () => {
    const r = cek(
      [barang("CONTOH-1"), barang("N-1", { nama: "CONTOH Papan" }), barang("N-2", { catatan: "CONTOH - hapus (hanya contoh)" }), barang("N-3", { catatan: "minta contoh warna" }),
        barang("contoh-x"), barang("R-1", { nama: "Contohnya Papan Nyata" })],
      [satuan("CONTOH-1", "lembar"), satuan("N-1", "lembar"), satuan("N-2", "lembar"), satuan("N-3", "lembar"), satuan("R-1", "lembar"), satuan("R-9", "lembar", { catatan: "CONTOH - hapus" })],
    );
    // N-3 has a real note with the word; R-1 is a name that merely starts "Contohnya" ... which starts with CONTOH too, so it is an example row
    expect(r.contoh).toEqual({ barang: 5, satuan: 5 });
    expect(r.grup.map((g) => g.kode)).toEqual(["N-3"]);
    expect(r.masalah).toEqual([]);
  });

  it("leaves out the rows of a store the user is not pemilik of, with the reason, and loads the rest", () => {
    const r = cek([barang("A-1"), barang("B-1", { toko: "Toko kedua" })], [satuan("A-1", "lembar"), satuan("B-1", "lembar")], { CV: "CV Contoh Jaya" });
    expect(r.grup.map((g) => g.kode)).toEqual(["A-1"]);
    expect(alasan(r, LEMBAR_BARANG, 3)[0]).toMatchObject({ jenis: "toko", kolom: "E" });
    expect(alasan(r, LEMBAR_BARANG, 3)[0]!.alasan).toMatch(/Anda bukan pemilik toko "Toko kedua"/);
    expect(alasan(r, LEMBAR_HARGA, 3)[0]).toMatchObject({ jenis: "turunan" });
    expect(r.perToko).toEqual({ CV: { barang: 1, satuan: 1, harga: 1 } });
  });

  it("notes (and does not stop) a category or unit that is not in sheet Daftar", () => {
    const daftar: Sel[][] = [["Toko pemilik", "Kategori", "Satuan", "Ya/Tidak"], ["CV", "HPL", "lembar", "Ya"], ["Toko kedua", "Lem", "dus", "Tidak"]];
    const r = cekBarang(sheetB(barang("D-1", { kategori: "hpl" }), barang("D-2", { kategori: "Baru", dasar: "kotak" })), sheetH(satuan("D-1", "lembar"), satuan("D-2", "kotak"), satuan("D-2", "ikat", { isi: 5 })), SEMUA, daftar);
    expect(r.grup).toHaveLength(2);
    expect(r.peringatan).toEqual([
      "Kategori yang tidak ada di lembar Daftar (tetap dimuat): Baru (1)",
      "Satuan dasar yang tidak ada di lembar Daftar (tetap dimuat): kotak (1)",
      "Satuan jual yang tidak ada di lembar Daftar (tetap dimuat): kotak (1), ikat (1)",
    ]);
  });
});

describe("desimalTeks (the database's _desimal_teks)", () => {
  it.each<[Sel, number, number, number, number | null]>([
    [350000, 0, 0, 9e12, 350000], ["350000", 0, 0, 9e12, 350000], ["350.000", 0, 0, 9e12, null], ["350,000", 0, 0, 9e12, null], [350000.5, 0, 0, 9e12, null],
    [" 7 ", 0, 0, 9, 7], ["7 ", 0, 0, 9, 7], ["٣", 0, 0, 9, null], ["", 0, 0, 9, null], [null, 0, 0, 9, null], ["-1", 0, 0, 9, null], ["1e3", 0, 0, 9e12, null],
    ["0,8", 2, 0, 200, 0.8], ["0.80", 2, 0, 200, 0.8], ["0.800", 2, 0, 200, 0.8], ["0.801", 2, 0, 200, null], [200, 2, 0, 200, 200], [200.01, 2, 0, 200, null],
    ["1,5", 3, 0.001, 99, 1.5], ["0,0005", 3, 0.001, 99, null], [0.001, 3, 0.001, 99, 0.001], [0, 3, 0.001, 99, null],
    ["1,2,3", 3, 0, 99, null], ["a1", 3, 0, 99, null], ["9999999999999999", 0, 0, 9e18, null],
  ])("%j (skala %i, %f..%f) -> %j", (v, skala, min, maks, hasil) => {
    expect(desimalTeks(v, skala, min, maks)).toBe(hasil);
  });
});

describe("the parts", () => {
  const grup = (n: number, toko = "CV", awal = 0): GrupItem[] => Array.from({ length: n }, (_, i) => {
    const kode = `${toko}-${String(awal + i).padStart(5, "0")}`;
    return { toko, kode, barang: { baris: 2 + i, a: kode, b: "Barang Contoh dengan nama cukup panjang", d: "HPL", e: toko === "CV" ? "CV" : "Toko kedua", f: "lembar" },
      satuan: [{ baris: 2 + i, a: kode, b: "lembar", c: 1, d: 100000 }], harga: 1 };
  });

  /** The size of the payload as PostgreSQL prints it as jsonb text (a space after each ':' and ',' outside strings). */
  const ukuranPg = (x: unknown): number => {
    const t = JSON.stringify(x);
    let n = 0;
    let dalam = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i]!;
      n += new TextEncoder().encode(c).length;
      if (c === "\\" && dalam) { n += 1; i += 1; continue; }
      if (c === '"') dalam = !dalam;
      else if (!dalam && (c === ":" || c === ",")) n += 1;
    }
    return n;
  };

  it("keeps items whole, a store at a time, in file order, and every part under 200 KiB as the database prints it", () => {
    const g = [...grup(1500), ...grup(600, "TOKO2")];
    const bagian = bagiBagian(g);
    expect(bagian.length).toBeGreaterThan(1);
    expect(bagian.map((b) => b.toko)).toEqual([...new Set(bagian.map((b) => b.toko))].length === 2 ? bagian.map((b) => b.toko).sort() : []);
    expect(bagian.reduce((a, b) => a + b.jumlah.barang, 0)).toBe(2100);
    expect(bagian.reduce((a, b) => a + b.satuan_harga.length, 0)).toBe(2100);
    for (const b of bagian) {
      expect(b.barang.length).toBe(b.jumlah.barang);
      expect(new Set(b.barang.map((x) => x.a)).size).toBe(b.barang.length);
      // every unit row of a part belongs to an item of the same part
      const kode = new Set(b.barang.map((x) => x.a));
      expect(b.satuan_harga.every((s) => kode.has(s.a))).toBe(true);
      expect(ukuranPg(muatanBagian(b, "berkas.xlsx 2026-12-09", 1))).toBeLessThanOrEqual(BATAS_BYTE_BAGIAN);
    }
    expect(bagian.flatMap((b) => b.barang.map((x) => x.a))).toEqual([...g.filter((x) => x.toko === "CV"), ...g.filter((x) => x.toko === "TOKO2")].map((x) => x.kode));
  });

  it("makes a part of one item when the limit is smaller than an item, and none for an empty list", () => {
    expect(bagiBagian(grup(3), 10).map((b) => b.jumlah.barang)).toEqual([1, 1, 1]);
    expect(bagiBagian([])).toEqual([]);
    expect(bagiBagian(grup(3), 10_000_000)).toHaveLength(1);
  });

  it("numbers the batch of each part and keeps it within 100 characters", () => {
    const [b] = bagiBagian(grup(1));
    const m = muatanBagian(b!, "x".repeat(200), 12);
    expect(m.batch_impor).toBe(`${"x".repeat(90)}-12`);
    expect(String(m.batch_impor).length).toBeLessThanOrEqual(100);
    expect(m.versi).toBe(1);
    expect(Object.keys(m).sort()).toEqual(["barang", "batch_impor", "satuan_harga", "versi"]);
  });
});
