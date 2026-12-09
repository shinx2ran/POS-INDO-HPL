// The browser's .xlsx reader on the repository's own item template (a real Excel-style file with deflated parts), its size and shape
// refusals, and the check of the template's rows (every prepared row there is an example, so nothing is loadable from it).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cekBarang, JUDUL_BARANG, JUDUL_HARGA, LEMBAR_BARANG, LEMBAR_DAFTAR, LEMBAR_HARGA, periksaJudul } from "../src/data/barang-impor.ts";
import { bacaLembar, bacaXlsx, BATAS_BERKAS_BYTE, GalatXlsx, namaLembar } from "../src/data/xlsx.ts";
import { xlsxSupplier } from "./xlsx-bantu.ts";

const templat = () => {
  const b = readFileSync(`${import.meta.dirname}/../../docs/templat/templat-barang.xlsx`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

describe("bacaXlsx on docs/templat/templat-barang.xlsx", () => {
  it("lists the sheets and reads the headers and the example rows", async () => {
    expect(await namaLembar(templat())).toEqual(["Petunjuk", "Barang", "Satuan & Harga", "Supplier", "Utang lama", "Daftar"]);
    const l = await bacaXlsx(templat(), [LEMBAR_BARANG, LEMBAR_HARGA], [LEMBAR_DAFTAR, "Tidak Ada"]);
    expect([...l.keys()]).toEqual([LEMBAR_BARANG, LEMBAR_HARGA, LEMBAR_DAFTAR]);
    const b = l.get(LEMBAR_BARANG)!;
    const h = l.get(LEMBAR_HARGA)!;
    expect(periksaJudul(b, JUDUL_BARANG, LEMBAR_BARANG)).toBeNull();
    expect(periksaJudul(h, JUDUL_HARGA, LEMBAR_HARGA)).toBeNull();
    // row 2 of Barang: a text code, a number thickness (18) and the store label
    expect(b[1]!.slice(0, 7)).toEqual(["CONTOH-PLY18", "CONTOH Plywood 18 mm 122 x 244", "TQ-CONTOH-1, TQ-CONTOH-2", "Plywood", "CV", "lembar", 18]);
    expect(b[1]![8]).toBe(0.05358);
    expect(h[1]!.slice(0, 7)).toEqual(["CONTOH-PLY18", "lembar", 1, 350000, 340000, 330000, 300000]);
    expect(l.get(LEMBAR_DAFTAR)![1]!.slice(0, 4)).toEqual(["CV", "HPL", "lembar", "Ya"]);
  });

  it("agrees with bacaLembar on a sheet", async () => {
    const satu = await bacaLembar(templat(), LEMBAR_HARGA);
    const banyak = (await bacaXlsx(templat(), [LEMBAR_HARGA])).get(LEMBAR_HARGA)!;
    expect(banyak).toEqual(satu);
  });

  it("has only example rows, so the check keeps all of them out and loads nothing", async () => {
    const l = await bacaXlsx(templat(), [LEMBAR_BARANG, LEMBAR_HARGA], [LEMBAR_DAFTAR]);
    const r = cekBarang(l.get(LEMBAR_BARANG)!, l.get(LEMBAR_HARGA)!, { CV: "CV Contoh Jaya", TOKO2: "Toko Contoh Dua" }, l.get(LEMBAR_DAFTAR)!);
    expect(r.contoh).toEqual({ barang: 4, satuan: 6 });
    expect(r.dibaca).toEqual({ barang: 0, satuan: 0 });
    expect(r.grup).toEqual([]);
    expect(r.masalah).toEqual([]);
  });

  it("refuses a file over 10 MB, a file that is not a zip, and a workbook without the sheet", async () => {
    await expect(bacaXlsx(new ArrayBuffer(BATAS_BERKAS_BYTE + 1), [LEMBAR_BARANG])).rejects.toThrow(/10 MB/);
    await expect(bacaXlsx(new TextEncoder().encode("bukan zip, hanya teks").buffer as ArrayBuffer, [LEMBAR_BARANG])).rejects.toBeInstanceOf(GalatXlsx);
    await expect(bacaXlsx(new ArrayBuffer(0), [LEMBAR_BARANG])).rejects.toBeInstanceOf(GalatXlsx);
    // a real workbook (the supplier test file has sheets Barang and Supplier) without "Satuan & Harga"
    await expect(bacaXlsx(xlsxSupplier(""), [LEMBAR_BARANG, LEMBAR_HARGA])).rejects.toThrow(/Satuan & Harga/);
    await expect(bacaXlsx(xlsxSupplier(""), [LEMBAR_BARANG, "Supplier"])).resolves.toBeInstanceOf(Map);
  });

  it("names the column of a wrong header (an older template)", async () => {
    const l = await bacaXlsx(templat(), [LEMBAR_BARANG, LEMBAR_HARGA]);
    const lama = l.get(LEMBAR_HARGA)!.map((r) => [...r]);
    lama[0]![6] = "Catatan"; // version 4: Catatan sat in column G
    const s = periksaJudul(lama, JUDUL_HARGA, LEMBAR_HARGA);
    expect(s).toMatch(/kolom G harus berjudul "Harga modal" \(ditemukan: "Catatan"\)/);
    expect(s).toMatch(/versi 5/);
  });
});
