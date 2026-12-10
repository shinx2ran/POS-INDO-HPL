// The check of the customer template (data/pelanggan-impor.ts): good rows with their cells by column letter, the headers, every row the
// database certainly refuses (example rows, a missing Nama, Jenis, Orang/Badan or Kode, a bad or doubled code, a formula-error cell), the
// cells that are left to the database, column T never sent, and the parts. Every name, code and number is invented.
import { MUATAN } from "@pos/kontrak";
import { describe, expect, it } from "vitest";
import { bagiBagian, BATAS_BYTE_BAGIAN, cekPelanggan, JUDUL_PELANGGAN, LEMBAR_PELANGGAN, muatanBagian, periksaJudulPelanggan, potong } from "../src/data/pelanggan-impor.ts";
import { type Sel, SelTandai } from "../src/data/xlsx.ts";
import { type Isi, pel } from "./pelanggan-bantu.ts";

const sheet = (...r: Isi[][]): Sel[][] => [[...JUDUL_PELANGGAN, "Cek (otomatis)"], ...r];
const cek = (...r: Isi[][]) => cekPelanggan(sheet(...r));
const alasan = (r: ReturnType<typeof cek>, baris: number) => r.masalah.filter((m) => m.baris === baris).map((m) => [m.kolom, m.alasan]);

describe("the headers", () => {
  it("are the 19 of templat-pelanggan version 4, columns A to S", () => {
    expect(LEMBAR_PELANGGAN).toBe("Pelanggan");
    expect([...JUDUL_PELANGGAN]).toEqual([
      "Nama", "Telepon", "Alamat", "Jenis", "Orang/Badan", "Jenis identitas", "Nomor identitas", "Jenis nota biasa", "Terima komisi",
      "CV - Tingkat harga", "CV - Tempo boleh", "CV - Limit (Rp)", "CV - Lama tempo (hari)",
      "Toko kedua - Tingkat harga", "Toko kedua - Tempo boleh", "Toko kedua - Limit (Rp)", "Toko kedua - Lama tempo (hari)",
      "Catatan kasir", "Kode pelanggan",
    ]);
  });

  it("pass for the template's row 1, with case and spacing ignored, and whatever column T says", () => {
    expect(periksaJudulPelanggan(sheet())).toBeNull();
    expect(periksaJudulPelanggan([[...JUDUL_PELANGGAN.map((j) => ` ${j.toUpperCase()}  `), "Nama di Toqoo"]])).toBeNull();
  });

  it("name the first column that is wrong, with what the file has there", () => {
    const salah = [...JUDUL_PELANGGAN] as string[];
    salah[18] = "Nama di Toqoo";
    expect(periksaJudulPelanggan([salah])).toBe('Lembar "Pelanggan": kolom S harus berjudul "Kode pelanggan" (ditemukan: "Nama di Toqoo"). Pakai templat pelanggan versi 4.');
    expect(periksaJudulPelanggan([])).toMatch(/^Lembar "Pelanggan": kolom A harus berjudul "Nama" \(ditemukan: ""\)/);
    // a column missing in the middle moves the rest
    expect(periksaJudulPelanggan([JUDUL_PELANGGAN.filter((_, i) => i !== 3)])).toMatch(/kolom D harus berjudul "Jenis" \(ditemukan: "Orang\/Badan"\)/);
  });
});

describe("the check: good rows", () => {
  const baris = [
    pel("P-1", { nama: "Budi Contoh", telepon: "081200000001", alamat: "Jl. Uji 1", jenis: "Tukang", jenisIdentitas: "NIK", nomorIdentitas: "3171000000000001", jenisNota: "Eceran", komisi: "Ya",
      cvTingkat: "Tukang", cvTempo: "Ya", cvLimit: 2000000, cvHari: 30, catatan: "Ambil sendiri" }),
    [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, "OK"],   // a blank row with only the Cek cell
    pel("P-2", { nama: " Badan Uji  ", orangBadan: "Badan", t2Tingkat: "Langganan", t2Tempo: "Tidak" }),
  ];

  it("sends the cells by column letter with the sheet row, skips empty cells, and never column T", () => {
    const r = cek(...baris);
    expect(r.masalah).toEqual([]);
    expect(r.dibaca).toBe(2);
    expect(r.dilewati).toBe(0);
    expect(r.kirim).toEqual([
      { baris: 2, a: "Budi Contoh", b: "081200000001", c: "Jl. Uji 1", d: "Tukang", e: "Orang pribadi", f: "NIK", g: "3171000000000001", h: "Eceran", i: "Ya", j: "Tukang", k: "Ya", l: 2000000, m: 30, r: "Ambil sendiri", s: "P-1" },
      { baris: 4, a: " Badan Uji  ", d: "Langganan", e: "Badan", n: "Langganan", o: "Tidak", s: "P-2" },
    ]);
    for (const k of r.kirim) { expect(k).not.toHaveProperty("t"); expect(Object.keys(k).every((x) => x === "baris" || /^[a-s]$/.test(x))).toBe(true); }
  });

  it("sends a number cell as the number it is (the database says what to do with it)", () => {
    const r = cekPelanggan([[...JUDUL_PELANGGAN], ["Nama Angka", 81200000002, null, "Tukang", "Badan", null, null, null, null, null, "Ya", 2500000, 14, null, null, null, null, null, "P-9"]]);
    expect(r.kirim[0]).toEqual({ baris: 2, a: "Nama Angka", b: 81200000002, d: "Tukang", e: "Badan", k: "Ya", l: 2500000, m: 14, s: "P-9" });
  });

  it("shows what the preview needs: code, name, type, person or company, and which stores' terms the row carries", () => {
    expect(cek(...baris).ringkas).toEqual([
      { baris: 2, kode: "P-1", nama: "Budi Contoh", jenis: "Tukang", orangBadan: "Orang pribadi", syarat: { cv: true, toko2: false } },
      { baris: 4, kode: "P-2", nama: "Badan Uji", jenis: "Langganan", orangBadan: "Badan", syarat: { cv: false, toko2: true } },
    ]);
  });

  it("leaves what the database decides to the database: a bad list value, a long name, a 15-digit NIK, a phone number, terms for a store", () => {
    const r = cek(
      pel("P-3", { jenis: "Grosir" }), pel("P-4", { nama: "N".repeat(150) }), pel("P-5", { jenisIdentitas: "NIK", nomorIdentitas: "317100000000000" }),
      pel("P-6", { cvTingkat: "Mahal", cvLimit: "5.000", cvHari: "400" }),
    );
    expect(r.masalah).toEqual([]);
    expect(r.kirim.map((x) => x.s)).toEqual(["P-3", "P-4", "P-5", "P-6"]);
  });
});

describe("the check: rows the database certainly refuses are left out, with the sheet row and column", () => {
  it("example rows: a code or a name that starts with CONTOH, a note holding the marker (but not the word alone)", () => {
    const r = cek(
      pel("CONTOH-P0001"), pel("P-1", { nama: "contoh Budi" }), pel("P-2", { catatan: "CONTOH - hapus" }), pel("P-3", { catatan: "minta contoh warna" }),
      pel("contoh-x", { nama: null }),
    );
    expect(r.contoh).toBe(4);
    expect(r.kirim.map((x) => x.s)).toEqual(["P-3"]);
    expect(r.masalah.map((m) => [m.baris, m.kolom, m.jenis])).toEqual([[2, "S", "contoh"], [3, "A", "contoh"], [4, "R", "contoh"], [6, "S", "contoh"]]);
    expect(r.dilewati).toBe(4);
    expect(r.dibaca).toBe(1);
  });

  it("a missing Kode pelanggan leaves the row out; a missing Nama, Jenis or Orang/Badan does not (the database decides: an empty cell keeps the stored value of a customer it has)", () => {
    const r = cek(pel("P-1", { nama: null }), pel("P-2", { jenis: " ", orangBadan: null }), pel(null), pel("P-4"));
    expect(alasan(r, 4)).toEqual([["S", "Kode pelanggan kosong"]]);
    expect(r.masalah.map((m) => m.baris)).toEqual([4]);
    expect(r.kirim.map((x) => x.s)).toEqual(["P-1", "P-2", "P-4"]);
    expect(r.kirim[0]).not.toHaveProperty("a");
    expect(r.kirim[1]).not.toHaveProperty("d");
    expect(r.kirim[1]).not.toHaveProperty("e");
    expect(r.dilewati).toBe(1);
  });

  it("a row with only a code and terms (no Nama, Jenis, Orang/Badan) is sent: it is a change of the terms of a customer the database has", () => {
    const r = cek(pel("P-1", { nama: null, jenis: null, orangBadan: null, cvTingkat: "Tukang", cvLimit: "2000000" }));
    expect(r.masalah).toEqual([]);
    expect(r.kirim).toEqual([{ baris: 2, j: "Tukang", l: "2000000", s: "P-1" }]);
    expect(r.ringkas).toEqual([{ baris: 2, kode: "P-1", nama: null, jenis: null, orangBadan: null, syarat: { cv: true, toko2: false } }]);
  });

  it("a code the database does not take: a space or an invisible character inside, over 20 characters, and UMUM; spaces around it are trimmed", () => {
    const r = cek(pel("P 1"), pel("P\u200b2"), pel("\u00a0P3\u00a0"), pel("A".repeat(21)), pel("Umum"), pel("A".repeat(20)), pel("P\u00a09"));
    expect(r.masalah.map((m) => [m.baris, m.kolom])).toEqual([[2, "S"], [3, "S"], [5, "S"], [6, "S"], [8, "S"]]);
    expect(alasan(r, 2)[0]![1]).toBe("Kode pelanggan lebih dari 20 karakter, atau berisi spasi atau karakter yang tidak boleh");
    expect(alasan(r, 6)[0]![1]).toBe('Kode "UMUM" dipakai pelanggan Umum bawaan');
    expect(r.kirim.map((x) => x.baris)).toEqual([4, 7]);
  });

  it("a code twice (without case, after trimming): both rows are left out and say where the other is; examples and other codes are not counted", () => {
    const r = cek(pel("P-1"), pel("P-2"), pel(" p-1 "), pel("CONTOH-1"), pel("P-3"), pel("p-2"));
    expect(r.kirim.map((x) => x.s)).toEqual(["P-3"]);
    expect(alasan(r, 2)).toEqual([["S", 'Kode pelanggan "P-1" dobel di berkas (baris 2 dan 4)']]);
    expect(alasan(r, 4)).toEqual([["S", 'Kode pelanggan "p-1" dobel di berkas (baris 2 dan 4)']]);
    expect(alasan(r, 7)).toEqual([["S", 'Kode pelanggan "p-2" dobel di berkas (baris 3 dan 7)']]);
  });

  it("a cell that is a formula error or a date cannot be sent as a value: the row is left out and the column named", () => {
    const r = cekPelanggan([
      [...JUDUL_PELANGGAN],
      ["Nama Baik", null, null, "Tukang", "Badan", null, null, null, null, null, null, new SelTandai("galat", "#N/A"), null, null, null, null, null, null, "P-1"],
      ["Nama Baik", new SelTandai("tanggal", "45000"), null, "Tukang", "Badan", null, null, null, null, null, null, null, null, null, null, null, null, null, "P-2"],
      ["Nama Baik", null, null, "Tukang", "Badan", null, null, null, null, null, null, null, null, null, null, null, null, null, "P-3"],
    ]);
    expect(r.kirim.map((x) => x.s)).toEqual(["P-3"]);
    expect(alasan(r, 2)).toEqual([["L", "Sel berisi galat rumus (#N/A)"]]);
    expect(alasan(r, 3)).toEqual([["B", "Sel berisi tanggal"]]);
  });

  it("a Cek cell (column T) that is a formula error does not matter: it is not read", () => {
    const r = cekPelanggan([[...JUDUL_PELANGGAN], ["Nama Baik", null, null, "Tukang", "Badan", null, null, null, null, null, null, null, null, null, null, null, null, null, "P-1", new SelTandai("galat", "#REF!")]]);
    expect(r.masalah).toEqual([]);
    expect(r.kirim).toEqual([{ baris: 2, a: "Nama Baik", d: "Tukang", e: "Badan", s: "P-1" }]);
  });

  it("a row with only a Cek in T is blank; a sheet with only a header sends nothing", () => {
    expect(cekPelanggan([[...JUDUL_PELANGGAN]]).kirim).toEqual([]);
    expect(cekPelanggan([]).kirim).toEqual([]);
  });
});

describe("the parts", () => {
  const rows = Array.from({ length: 30 }, (_, i) => pel(`P-${i + 1}`, { nama: `Pelanggan Contoh Nomor ${i + 1}`, alamat: "Jl. Uji Panjang No. 1" }));

  it("keep the file's order, never split a row, and stay under the size cap", () => {
    const r = cek(...rows);
    expect(bagiBagian(r.kirim)).toHaveLength(1);
    const kecil = bagiBagian(r.kirim, 1000);
    expect(kecil.length).toBeGreaterThan(2);
    expect(kecil.flatMap((b) => b.pelanggan.map((x) => x.s))).toEqual(rows.map((x) => x[18]));
    for (const b of kecil) expect(JSON.stringify(muatanBagian(b, "uji", 1)).length).toBeLessThan(1000 + 100);
    // a row bigger than the cap is a part of its own (never dropped)
    expect(bagiBagian(r.kirim, 10)).toHaveLength(30);
    expect(bagiBagian([], 10)).toEqual([]);
    expect(BATAS_BYTE_BAGIAN).toBe(200 * 1024);
  });

  it("make the payload the contract wants: versi, batch_impor with the part number, pelanggan rows; the zod schema accepts it and refuses a t key", () => {
    const r = cek(...rows.slice(0, 3));
    const [b] = bagiBagian(r.kirim);
    const m = muatanBagian(b!, "templat-pelanggan-isi.xlsx 2026-12-10", 2);
    expect(Object.keys(m).sort()).toEqual(["batch_impor", "pelanggan", "versi"]);
    expect(m.batch_impor).toBe("templat-pelanggan-isi.xlsx 2026-12-10-2");
    expect(MUATAN.impor_pelanggan!.safeParse(m).success).toBe(true);
    expect(MUATAN.impor_pelanggan!.safeParse({ ...m, pelanggan: [{ ...(m.pelanggan as object[])[0], t: "Nama Toqoo" }] }).success).toBe(false);
    // the label is cut so that label and part number stay within 100 characters
    expect(String(muatanBagian(b!, "x".repeat(300), 12).batch_impor).length).toBe(93);
  });

  it("cut a label by characters, never through the middle of an emoji (two UTF-16 units)", () => {
    expect(potong("abcdef", 3)).toBe("abc");
    expect(potong("ab\u{1F600}cd", 3)).toBe("ab\u{1F600}");
    const [b] = bagiBagian(cek(rows[0]!).kirim);
    const batch = String(muatanBagian(b!, `${"x".repeat(89)}\u{1F600}yyyy`, 3).batch_impor);
    expect(batch).toBe(`${"x".repeat(89)}\u{1F600}-3`);
    expect(batch).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/);
    expect([...batch].length).toBeLessThanOrEqual(100);
  });
});
