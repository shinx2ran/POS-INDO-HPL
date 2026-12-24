// The check of the item template (data/barang-impor.ts): good rows of both stores, every kind of bad row with its sheet, row, column and
// reason, the example rows, the store the user is not pemilik of, and the parts. Every item, code and number is invented.
import { describe, expect, it } from "vitest";
import {
  ALASAN_TOKO_LAIN, bagiBagian, bandingkanHarga, BATAS_BYTE_BAGIAN, cekBarang, desimalTeks, type GrupItem, JUDUL_BARANG, JUDUL_HARGA, type KatalogDikenal, kodeTokoDariLabel, LEMBAR_BARANG,
  LEMBAR_HARGA, muatanBagian, periksaJudul, tandaiUbahIsi,
} from "../src/data/barang-impor.ts";
import type { BarisKatalog } from "../src/data/jenis.ts";
import { type Sel, SelTandai } from "../src/data/xlsx.ts";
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

  it("collapses exactly the whitespace of the database's \\s: a no-break space inside the label is NOT a space there, so the label is unknown", () => {
    // PostgreSQL's \s (checked on the local cluster): tab, LF, VT, FF, CR, space, U+1680, U+2000-2006, U+2008-200A, U+2028, U+2029, U+205F, U+3000
    for (const c of ["\t", "\n", "\v", "\f", "\r", " ", "\u1680", "\u2000", "\u2003", "\u2006", "\u2008", "\u200a", "\u2028", "\u2029", "\u205f", "\u3000"]) {
      expect(kodeTokoDariLabel(`Toko${c}kedua`), JSON.stringify(c)).toBe("TOKO2");
      expect(kodeTokoDariLabel(`Toko${c}${c}kedua`), JSON.stringify(c)).toBe("TOKO2");
    }
    // not whitespace to PostgreSQL, though JavaScript's \s takes them
    for (const c of ["\u00a0", "\u2007", "\u202f", "\ufeff"]) expect(kodeTokoDariLabel(`Toko${c}kedua`), JSON.stringify(c)).toBeNull();
  });

  it("refuses a row whose store label has a no-break space inside, with a reason on column E, and loads the other rows", () => {
    const r = cek([barang("NB-1", { toko: "Toko\u00a0kedua" }), barang("NB-2", { toko: "Toko\u3000kedua" })], [satuan("NB-1", "lembar"), satuan("NB-2", "lembar")]);
    expect(alasan(r, LEMBAR_BARANG, 2)[0]).toMatchObject({ kolom: "E", jenis: "salah" });
    expect(alasan(r, LEMBAR_BARANG, 2)[0]!.alasan).toMatch(/tidak dikenal/);
    expect(alasan(r, LEMBAR_HARGA, 2)[0]).toMatchObject({ jenis: "turunan" });
    expect(r.grup.map((g) => [g.kode, g.toko])).toEqual([["NB-2", "TOKO2"]]);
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
    // the good row is another unit than the bad one (a unit twice leaves out both rows)
    const baik = String(baris[1]).toLowerCase() === "lembar" ? satuan("S-1", "dus", { isi: 12 }) : satuan("S-1", "lembar");
    const r = cek([dasar], [baik, baris]);
    const m = alasan(r, LEMBAR_HARGA, 3);
    expect(m.map((x) => x.kolom)).toContain(kolom);
    expect(m.find((x) => x.kolom === kolom)!.alasan).toMatch(teks);
    // the item stays, with its good unit; only the bad row is out
    expect(r.grup.map((g) => [g.kode, g.satuan.length])).toEqual([["S-1", 1]]);
    expect(r.dilewati).toEqual({ barang: 0, satuan: 1 });
  });

  it("a unit twice for one item (without case): BOTH rows are left out, each saying so, and the item keeps its other units", () => {
    const r = cek([dasar], [satuan("S-1", "lembar"), satuan("S-1", "dus", { isi: 12, standar: 600000 }), satuan("s-1", "DUS", { isi: 12, standar: 900000 })]);
    expect(alasan(r, LEMBAR_HARGA, 3)[0]).toMatchObject({ kolom: "B", jenis: "salah" });
    expect(alasan(r, LEMBAR_HARGA, 3)[0]!.alasan).toMatch(/Satuan "dus" dobel untuk barang S-1 \(baris 3 dan 4\)/);
    expect(alasan(r, LEMBAR_HARGA, 4)[0]!.alasan).toMatch(/Satuan "DUS" dobel untuk barang s-1 \(baris 3 dan 4\)/);
    expect(r.grup[0]!.satuan.map((s) => s.baris)).toEqual([2]);
    expect(r.dilewati).toEqual({ barang: 0, satuan: 2 });
  });

  it("a unit twice with the same prices is left out on both rows too, and an item whose only unit is twice is not loaded", () => {
    const r = cek([dasar, barang("S-2")], [satuan("S-1", "lembar"), satuan("S-1", "lembar"), satuan("S-2", "lembar")]);
    expect(alasan(r, LEMBAR_HARGA, 2)[0]!.alasan).toMatch(/dobel untuk barang S-1 \(baris 2 dan 3\)/);
    expect(alasan(r, LEMBAR_HARGA, 3)[0]!.alasan).toMatch(/dobel untuk barang S-1 \(baris 2 dan 3\)/);
    expect(r.grup.map((g) => g.kode)).toEqual(["S-2"]);
    expect(alasan(r, LEMBAR_BARANG, 2)[0]!.alasan).toMatch(/tidak ada satu pun baris Satuan & Harga yang benar/);
  });

  it("the same unit name under two different items is not a duplicate", () => {
    const r = cek([dasar, barang("S-2")], [satuan("S-1", "lembar"), satuan("S-2", "lembar")]);
    expect(r.masalah).toEqual([]);
    expect(r.grup).toHaveLength(2);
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

describe("the check: formula errors and dates are refused with a clear reason", () => {
  const ganti = (b: Isi[], i: number, v: unknown): Isi[] => b.map((x, k) => (k === i ? (v as Isi) : x));
  const GALAT = [
    "#N/A", "#REF!", "#VALUE!", "#DIV/0!", "#NAME?", "#NULL!", "#NUM!",
    "#SPILL!", "#CALC!", "#GETTING_DATA", "#FIELD!", "#BLOCKED!", "#CONNECT!", "#UNKNOWN!", "#BUSY!",   // the newer Excel errors
  ];
  const kolomBarang: [number, string][] = [[0, "A"], [1, "B"], [3, "D"], [4, "E"], [5, "F"]];

  it.each(GALAT)("text %s in the code, name, category, store or base unit of a Barang row is refused on that column", (lit) => {
    for (const [i, kolom] of kolomBarang) {
      const r = cek([ganti(barang("G-1"), i, lit), barang("G-2")], [satuan("G-1", "lembar"), satuan("G-2", "lembar")]);
      const m = alasan(r, LEMBAR_BARANG, 2);
      expect(m.filter((x) => x.kolom === kolom).map((x) => x.alasan), `${kolom} ${lit}`).toEqual([`Sel berisi galat rumus (${lit})`]);
      expect(r.grup.map((g) => g.kode)).toEqual(["G-2"]);
      expect(r.dilewati.barang).toBe(1);
    }
  });

  it("a cell of type error (marked by the reader) is refused in any column that is sent, and a Catatan that is not sent does not matter", () => {
    const galat = new SelTandai("galat", "#N/A");
    for (const [i, kolom] of [[0, "A"], [1, "B"], [2, "C"], [3, "D"], [4, "E"], [5, "F"], [6, "G"], [7, "H"], [8, "I"], [9, "J"], [10, "K"], [12, "M"]] as [number, string][]) {
      const r = cek([ganti(barang("E-1"), i, galat)], [satuan("E-1", "lembar")]);
      expect(alasan(r, LEMBAR_BARANG, 2).filter((x) => x.kolom === kolom).map((x) => x.alasan), kolom).toEqual(["Sel berisi galat rumus (#N/A)"]);
      expect(r.grup).toEqual([]);
    }
    const catatan = cek([ganti(barang("E-2"), 11, galat)], [satuan("E-2", "lembar")]);
    expect(catatan.masalah).toEqual([]);
    expect(catatan.grup).toHaveLength(1);
  });

  it("says the error once for a column, not also 'unknown store' or 'empty name'", () => {
    const r = cek([ganti(ganti(barang("E-3"), 4, new SelTandai("galat", "#REF!")), 1, new SelTandai("galat", "#N/A"))], [satuan("E-3", "lembar")]);
    expect(alasan(r, LEMBAR_BARANG, 2).map((x) => [x.kolom, x.alasan]).sort()).toEqual([["B", "Sel berisi galat rumus (#N/A)"], ["E", "Sel berisi galat rumus (#REF!)"]]);
  });

  it("an error in the code of a Satuan & Harga row, its unit or a price is refused on that row; the item keeps its good rows", () => {
    const galat = new SelTandai("galat", "#N/A");
    const kasus: [string, Isi[], string][] = [
      ["code as text", ganti(satuan("S-1", "dus"), 0, "#REF!"), "A"],
      ["unit as text", ganti(satuan("S-1", "dus"), 1, "#N/A"), "B"],
      ["unit marked", ganti(satuan("S-1", "dus"), 1, galat), "B"],
      ["isi marked", ganti(satuan("S-1", "dus"), 2, galat), "C"],
      ["Standar marked", ganti(satuan("S-1", "dus"), 3, galat), "D"],
      ["Tukang as text", ganti(satuan("S-1", "dus", { tukang: 1 }), 4, "#VALUE!"), "E"],
      ["Langganan marked", ganti(satuan("S-1", "dus"), 5, galat), "F"],
    ];
    for (const [nama, baris, kolom] of kasus) {
      const r = cek([barang("S-1")], [satuan("S-1", "lembar"), baris]);
      const m = alasan(r, LEMBAR_HARGA, 3).filter((x) => x.kolom === kolom);
      expect(m.map((x) => x.alasan.startsWith("Sel berisi galat rumus (#")), nama).toEqual([true]);
      expect(r.grup.map((g) => [g.kode, g.satuan.length]), nama).toEqual([["S-1", 1]]);
    }
    // the Harga modal and Catatan columns are not sent, so an error there is no reason
    const r = cek([barang("S-1")], [ganti(ganti(satuan("S-1", "lembar"), 6, galat), 7, "#N/A")]);
    expect(r.masalah).toEqual([]);
  });

  it("a date in a price cell is refused as 'Sel harga berisi tanggal', in another number cell as 'Sel berisi tanggal'", () => {
    const tgl = new SelTandai("tanggal", "46000");
    for (const [i, kolom] of [[3, "D"], [4, "E"], [5, "F"]] as [number, string][]) {
      const r = cek([barang("T-1")], [satuan("T-1", "lembar"), ganti(satuan("T-1", "dus", { tukang: 1, langganan: 1 }), i, tgl)]);
      expect(alasan(r, LEMBAR_HARGA, 3).filter((x) => x.kolom === kolom).map((x) => x.alasan)).toEqual(["Sel harga berisi tanggal"]);
      expect(r.grup[0]!.satuan).toHaveLength(1);
    }
    const isi = cek([barang("T-1")], [ganti(satuan("T-1", "lembar"), 2, tgl)]);
    expect(alasan(isi, LEMBAR_HARGA, 2).find((x) => x.kolom === "C")!.alasan).toBe("Sel berisi tanggal");
    const tebal = cek([ganti(barang("T-2"), 6, tgl)], [satuan("T-2", "lembar")]);
    expect(alasan(tebal, LEMBAR_BARANG, 2).find((x) => x.kolom === "G")!.alasan).toBe("Sel berisi tanggal");
  });

  it("an example row with errors is still just an example, and desimalTeks never reads a marked cell as a number", () => {
    const r = cek([ganti(barang("CONTOH-1"), 1, "#N/A")], [satuan("CONTOH-1", "lembar")]);
    expect(r.masalah).toEqual([]);
    expect(r.contoh).toEqual({ barang: 1, satuan: 1 });
    expect(desimalTeks(new SelTandai("tanggal", "46000"), 0, 0, 9e12)).toBeNull();
  });
});

describe("the check: an item the device already knows in another store", () => {
  const rk = (kode: string, o: Partial<BarisKatalog> = {}): BarisKatalog => ({
    barangId: `id-${kode}`, satuanJualId: `sj-${kode}-${o.satuan ?? "lembar"}`, kode, nama: `Barang Katalog ${kode}`, kategori: "HPL", satuanDasar: "lembar", tebalMm: null, ukuranLembar: null,
    satuan: "lembar", isi: "1", urutan: 1, aktif: true, hargaStandar: 100000, hargaTukang: null, hargaLangganan: null, stokDasar: "0", stokMinimum: null, qtyPecahanBoleh: false,
    kodeToqoo: null, namaToqoo: null, diubahTerakhir: "2026-12-01T00:00:00.000Z", ...o,
  });
  const b = [barang("ZZ-A"), barang("ZZ-B"), barang("ZZ-C", { toko: "Toko kedua" })];
  const h = [satuan("ZZ-A", "lembar"), satuan("ZZ-B", "lembar"), satuan("ZZ-C", "lembar")];

  it("leaves out an item whose code the catalogue has in the other store (any case), with the reason on column E, and its unit rows", () => {
    const katalog: KatalogDikenal = { CV: [rk("ZZ-B")], TOKO2: [rk("zz-a")] };
    const r = cekBarang(sheetB(...b), sheetH(...h), SEMUA, null, katalog);
    expect(alasan(r, LEMBAR_BARANG, 2)).toEqual([{ lembar: LEMBAR_BARANG, baris: 2, kolom: "E", alasan: "Barang sudah ada di toko lain; toko tidak bisa diubah", jenis: "salah" }]);
    expect(ALASAN_TOKO_LAIN).toBe("Barang sudah ada di toko lain; toko tidak bisa diubah");
    expect(alasan(r, LEMBAR_HARGA, 2)[0]).toMatchObject({ jenis: "turunan" });
    expect(alasan(r, LEMBAR_HARGA, 2)[0]!.alasan).toMatch(/Barang "ZZ-A" tidak dimuat karena barang sudah ada di toko lain/);
    // ZZ-B is in CV and says CV; ZZ-C is new: both load
    expect(r.grup.map((g) => [g.toko, g.kode])).toEqual([["CV", "ZZ-B"], ["TOKO2", "ZZ-C"]]);
    expect(r.dilewati).toEqual({ barang: 1, satuan: 1 });
  });

  it("leaves it to the database when the device cannot tell: no copy of the other store, or no catalogue at all", () => {
    for (const katalog of [{ CV: [rk("ZZ-B")], TOKO2: null }, { CV: [rk("ZZ-B")] }, {}] as KatalogDikenal[]) {
      const r = cekBarang(sheetB(...b), sheetH(...h), SEMUA, null, katalog);
      expect(r.grup.map((g) => g.kode)).toEqual(["ZZ-A", "ZZ-B", "ZZ-C"]);
      expect(r.masalah).toEqual([]);
    }
    expect(cek(b, h).grup).toHaveLength(3);
  });
});

// [rev 3.56] k7M-2: a stored unit without a good row would keep an Isi meant for the old base unit
describe("the check: a changed Satuan dasar comes with every stored unit", () => {
  const rk = (kode: string, sat: string, isi: string, dasar: string, o: Partial<BarisKatalog> = {}): BarisKatalog => ({
    barangId: `id-${kode}`, satuanJualId: `sj-${kode}-${sat}`, kode, nama: `Barang Katalog ${kode}`, kategori: "HPL", satuanDasar: dasar, tebalMm: null, ukuranLembar: null,
    satuan: sat, isi, urutan: 1, aktif: true, hargaStandar: 100000, hargaTukang: null, hargaLangganan: null, stokDasar: "0", stokMinimum: null, qtyPecahanBoleh: false,
    kodeToqoo: null, namaToqoo: null, diubahTerakhir: "2026-12-01T00:00:00.000Z", ...o,
  });
  const katalog: KatalogDikenal = { CV: [rk("KD-1", "dus", "1", "dus"), rk("HL-1", "pcs", "1", "pcs"), rk("HL-1", "dus", "12", "pcs", { aktif: false })], TOKO2: null };
  const uji = (b: Isi[][], h: Isi[][], k: KatalogDikenal = katalog) => cekBarang(sheetB(...b), sheetH(...h), SEMUA, null, k);
  const alasanDasar = (daftar: string) => `Satuan dasar berubah: semua satuan yang tersimpan (${daftar}) harus ada dan benar di lembar Satuan & Harga`;
  const ikut = (kode: string) => `Barang "${kode}" tidak dimuat karena satuan dasarnya berubah dan satuan yang tersimpan tidak lengkap`;

  it("the row of a stored unit is bad: the whole item is left out with the reason, its good row too; the other items load", () => {
    const r = uji([barang("kd-1", { dasar: "pcs" }), barang("B-9")], [satuan("KD-1", "pcs", { standar: "10000" }), satuan("KD-1", "dus", { isi: "12", standar: "110.000" }), satuan("B-9", "lembar")]);
    expect(r.grup.map((g) => g.kode)).toEqual(["B-9"]);
    expect(r.masalah).toEqual([
      { lembar: LEMBAR_BARANG, baris: 2, kolom: "F", alasan: alasanDasar("dus"), jenis: "salah" },
      { lembar: LEMBAR_HARGA, baris: 2, kolom: "A", alasan: ikut("kd-1"), jenis: "turunan" },
      { lembar: LEMBAR_HARGA, baris: 3, kolom: "D", alasan: "Harga Standar harus rupiah bulat: angka saja, tanpa titik, koma atau Rp", jenis: "salah" },
    ]);
    expect(r.dilewati).toEqual({ barang: 1, satuan: 2 });
    expect(r.perToko).toEqual({ CV: { barang: 1, satuan: 1, harga: 1 } });
  });

  it("a stored unit is missing from the file (one that is switched off counts), or no unit row is left: the same reason names every stored unit", () => {
    for (const h of [[satuan("HL-1", "pcs", { isi: "0,25" })], [satuan("HL-1", "dus")], []]) {
      const r = uji([barang("HL-1", { dasar: "dus" })], h);
      expect(r.grup).toEqual([]);
      expect(alasan(r, LEMBAR_BARANG, 2)).toEqual([{ lembar: LEMBAR_BARANG, baris: 2, kolom: "F", alasan: alasanDasar("pcs, dus"), jenis: "salah" }]);
    }
  });

  it("still loads with every stored unit right, when the base unit stays, for a new item, and where the device holds no catalogue", () => {
    const lengkap = uji([barang("KD-1", { dasar: "pcs" })], [satuan("KD-1", "pcs"), satuan("KD-1", "DUS", { isi: "12" })]);
    expect([lengkap.grup.length, lengkap.masalah]).toEqual([1, []]);
    expect(uji([barang("HL-1", { dasar: "PCS" })], [satuan("HL-1", "pcs")])).toMatchObject({ grup: [{ kode: "HL-1" }], masalah: [] });
    expect(uji([barang("N-1", { dasar: "pcs" })], [satuan("N-1", "pcs")])).toMatchObject({ grup: [{ kode: "N-1" }], masalah: [] });
    expect(uji([barang("KD-1", { dasar: "pcs" })], [satuan("KD-1", "pcs")], { CV: null })).toMatchObject({ grup: [{ kode: "KD-1" }], masalah: [] });
  });
});

describe("the file against the catalogue (bandingkanHarga)", () => {
  const rk = (kode: string, satuan: string, o: Partial<BarisKatalog> = {}): BarisKatalog => ({
    barangId: `id-${kode}`, satuanJualId: `sj-${kode}-${satuan}`, kode, nama: `Barang Katalog ${kode}`, kategori: "HPL", satuanDasar: "lembar", tebalMm: null, ukuranLembar: null,
    satuan, isi: "1", urutan: 1, aktif: true, hargaStandar: 100000, hargaTukang: null, hargaLangganan: null, stokDasar: "0", stokMinimum: null, qtyPecahanBoleh: false,
    kodeToqoo: null, namaToqoo: null, diubahTerakhir: "2026-12-01T00:00:00.000Z", ...o,
  });
  const katalog: KatalogDikenal = {
    CV: [rk("ZZ-A", "lembar", { hargaTukang: 90000 }), rk("ZZ-A", "dus", { isi: "12", hargaStandar: 1100000 }), rk("ZZ-B", "kaleng", { hargaStandar: 50000 })],
    TOKO2: null,
  };
  const grupDari = (b: Isi[][], h: Isi[][]) => cek(b, h).grup;

  it("counts new items, new units, new prices, changed prices and prices that stay, per store, and lists each change", () => {
    const g = grupDari(
      [barang("zz-a", { nama: "Nama Lain" }), barang("ZZ-B"), barang("ZZ-N"), barang("ZZ-T", { toko: "Toko kedua" })],
      [
        satuan("ZZ-A", "LEMBAR", { standar: "100000", tukang: 95000, langganan: 80000 }),   // Standar same, Tukang 90000 -> 95000, Langganan none -> 80000 [rev 3.56]
        satuan("ZZ-A", "ikat", { isi: 5, standar: 7000 }),                                  // a new unit
        satuan("ZZ-A", "dus", { isi: 12, standar: 1000000 }),                               // Standar 1,100,000 -> 1,000,000
        satuan("ZZ-B", "kaleng", { standar: 50000, tukang: null }),                         // the same; an empty cell keeps the stored price
        satuan("ZZ-N", "lembar", { standar: 1000, tukang: 900 }),                           // a new item
        satuan("ZZ-T", "lembar", { standar: 2000 }),                                        // a store the device has no copy of
      ],
    );
    const x = bandingkanHarga(g, katalog);
    expect(x.perToko).toEqual({
      CV: { tersedia: true, barangBaru: 1, satuanBaru: 1, hargaBaru: 3, hargaBerubah: 3, hargaSama: 2 },
      TOKO2: { tersedia: false, barangBaru: 0, satuanBaru: 0, hargaBaru: 0, hargaBerubah: 0, hargaSama: 0 },
    });
    expect(x.perubahan).toEqual([
      { toko: "CV", kode: "ZZ-A", nama: "Barang Katalog ZZ-A", satuan: "lembar", tingkat: "Tukang", lama: 90000, baru: 95000 },
      { toko: "CV", kode: "ZZ-A", nama: "Barang Katalog ZZ-A", satuan: "lembar", tingkat: "Langganan", lama: null, baru: 80000 },
      { toko: "CV", kode: "ZZ-A", nama: "Barang Katalog ZZ-A", satuan: "dus", tingkat: "Standar", lama: 1100000, baru: 1000000 },
    ]);
  });

  it("counts a price in an inactive unit, and an older file shows the old prices coming back; a price of 0 is never compared: it is no price", () => {
    const k: KatalogDikenal = { CV: [rk("ZZ-A", "lembar", { hargaStandar: 150000, aktif: false })] };
    const lama = bandingkanHarga(grupDari([barang("ZZ-A")], [satuan("ZZ-A", "lembar", { standar: 100000 })]), k);
    expect(lama.perubahan.map((p) => [p.lama, p.baru])).toEqual([[150000, 100000]]);
    // [rev 3.56] a Standar of 0 is a bad row; a tier of 0 is left out of the row that is sent and listed
    const std = cek([barang("ZZ-A")], [satuan("ZZ-A", "lembar", { standar: 0 })]);
    expect([std.grup, std.hargaNol, alasan(std, LEMBAR_HARGA, 2).map((x) => [x.kolom, x.alasan])]).toEqual([[], [], [["D", "Harga Standar harus lebih dari 0"]]]);
    const nol = cek([barang("ZZ-A")], [satuan("ZZ-A", "lembar", { standar: 150000, tukang: 0, langganan: "0" })]);
    expect(nol.hargaNol.map((x) => [x.toko, x.baris, x.kode, x.satuan, x.tingkat])).toEqual([["CV", 2, "ZZ-A", "lembar", "Tukang"], ["CV", 2, "ZZ-A", "lembar", "Langganan"]]);
    expect([nol.grup[0]!.harga, Object.keys(nol.grup[0]!.satuan[0]!).sort()]).toEqual([1, ["a", "b", "baris", "c", "d"]]);
    expect(bandingkanHarga(nol.grup, k).perubahan).toEqual([]);
  });

  it("[rev 3.56] lists the Isi of a stored unit that changes, active or not, never a new unit's; tandaiUbahIsi marks exactly those rows", () => {
    const g = grupDari([barang("ZZ-A"), barang("ZZ-N")], [satuan("ZZ-A", "lembar"), satuan("zz-a", "DUS", { isi: "2,5", standar: 1100000 }), satuan("ZZ-A", "ikat", { isi: 5 }), satuan("ZZ-N", "lembar")]);
    const x = bandingkanHarga(g, { CV: [rk("ZZ-A", "lembar", { isi: "1.000" }), rk("ZZ-A", "dus", { isi: "12.000", aktif: false, hargaStandar: 1100000 })] });
    expect(x.perubahanIsi).toEqual([{ toko: "CV", baris: 3, kode: "ZZ-A", nama: "Barang Katalog ZZ-A", satuan: "dus", lama: 12, baru: 2.5 }]);
    expect(tandaiUbahIsi(g, x.perubahanIsi).flatMap((y) => y.satuan).map((r) => [r.baris, (r as Record<string, unknown>).ubah_isi])).toEqual([[2, undefined], [3, true], [4, undefined], [5, undefined]]);
    expect(g.flatMap((y) => y.satuan).some((r) => "ubah_isi" in r)).toBe(false);
  });

  it("reads the catalogue's unit name with the same trim as the file's cells (spaces, tabs, line breaks, U+00A0), not JavaScript's", () => {
    const g = grupDari([barang("ZZ-A")], [satuan("ZZ-A", "lembar", { standar: 90000 }), satuan("ZZ-A", "dus", { isi: 12, standar: 1000 })]);
    // "dus" + NBSP is "dus" to the database; "lembar" + EM SPACE is NOT "lembar" to it (JavaScript's trim() would call it so)
    const k: KatalogDikenal = { CV: [rk("ZZ-A", "lembar\u2003"), rk("ZZ-A", "\u00a0Dus\t", { isi: "12", hargaStandar: 1000 })] };
    const x = bandingkanHarga(g, k);
    expect(x.perToko.CV).toMatchObject({ satuanBaru: 1, hargaBaru: 1, hargaSama: 1, hargaBerubah: 0 });
    expect(x.perubahan).toEqual([]);
  });

  it("is quiet for a file with no change, and knows nothing about a store without a catalogue", () => {
    const g = grupDari([barang("ZZ-B")], [satuan("ZZ-B", "kaleng", { standar: 50000 })]);
    expect(bandingkanHarga(g, katalog).perubahan).toEqual([]);
    expect(bandingkanHarga(g, katalog).perToko.CV).toMatchObject({ hargaBerubah: 0, hargaSama: 1 });
    expect(bandingkanHarga(g, {}).perToko.CV).toMatchObject({ tersedia: false, hargaSama: 0, hargaBaru: 0 });
    expect(bandingkanHarga([], katalog)).toEqual({ perToko: {}, perubahan: [], perubahanIsi: [], perubahanDasar: [] });
  });
});

describe("the header check names the current template", () => {
  it("a wrong header asks for version 6 and says a version 5 file is accepted too (the same screen accepts both)", () => {
    const baris = [[...JUDUL_HARGA]];
    baris[0]![6] = "Catatan";
    const s = periksaJudul(baris, JUDUL_HARGA, LEMBAR_HARGA)!;
    expect(s).toMatch(/Pakai templat barang versi 7 \(versi 5 dan 6 juga bisa\)/);
    expect(s).not.toMatch(/Pakai templat barang versi 5/);
  });
});
