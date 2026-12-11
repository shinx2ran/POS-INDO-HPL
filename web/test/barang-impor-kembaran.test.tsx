// Barang import and the twin (templat-barang version 7, column O "Kembaran"; spec rev 3.28, decision 300): the reader takes column O only when
// its header says Kembaran and sends it as key `o`; a version 6 file (column O is "Cek (otomatis)") and a version 5 file import as before and
// send no `o`; an empty cell sends no key (the stored twin stays). Every item, store and number is invented.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { adaKolomKembaran, BATAS_BYTE_BAGIAN, cekBarang, JUDUL_BARANG, JUDUL_HARGA, JUDUL_KEMBARAN, JUDUL_MEREK, LEMBAR_BARANG, pengaturanImporBarang } from "../src/data/barang-impor.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import type { Sel } from "../src/data/xlsx.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { barang, berkasBarang, JUDUL_BARANG_V6, JUDUL_BARANG_V7, satuan } from "./barang-bantu.ts";
import { SEKARANG } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
const log = (a: AdapterPalsu) => a.log.filter((l) => l.aksi === "impor_barang");
afterEach(() => vi.restoreAllMocks());
beforeEach(() => { pengaturanImporBarang.batasByte = BATAS_BYTE_BAGIAN; });

async function siap() {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("pemilik@contoh.test", "sandi123");
  render(
    <MemoryRouter initialEntries={["/barang"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  return a;
}
const unggah = async (u: U, bytes: ArrayBuffer) => u.upload(await screen.findByLabelText("Berkas templat barang"), new File([bytes], "templat-barang-isi.xlsx"));

describe("cekBarang: column O is a twin code only where its header says Kembaran", () => {
  const kepala = (...lebih: string[]): Sel[] => [...JUDUL_BARANG, ...lebih];
  const isi = (...c: (string | null)[]): Sel[] => ["B-1", "Papan Uji", null, "Plywood", "CV", "lembar", null, null, null, null, null, null, null, ...c];
  const harga: Sel[][] = [[...JUDUL_HARGA], ["B-1", "lembar", "1", "100000", null, null], ["B-2", "lembar", "1", "100000", null, null]];
  const baris2: Sel[] = ["B-2", "Papan Dua", null, "Plywood", "CV", "lembar", null, null, null, null, null, null, null];
  const pemilik = { CV: "CV Contoh Jaya" };

  it("reads the header: Kembaran in O (any case and spacing) is the twin column; Cek, nothing or anything else is not", () => {
    expect(adaKolomKembaran([kepala(JUDUL_MEREK, "Kembaran")])).toBe(true);
    expect(adaKolomKembaran([kepala(JUDUL_MEREK, "  kembaran ")])).toBe(true);
    expect(adaKolomKembaran([kepala(JUDUL_MEREK, "Cek (otomatis)")])).toBe(false);
    expect(adaKolomKembaran([kepala(JUDUL_MEREK)])).toBe(false);
    expect(adaKolomKembaran([kepala("Cek (otomatis)")])).toBe(false);
    expect(adaKolomKembaran([])).toBe(false);
    expect(JUDUL_KEMBARAN).toBe("Kembaran");
  });

  it("a version 7 file sends the twin as key o only for rows that fill it; the brand still goes as n", () => {
    const h = cekBarang([kepala(JUDUL_MEREK, JUDUL_KEMBARAN), isi("Nusa Laminate", "B-1-P"), [...baris2, null, null]], harga, pemilik);
    expect(h.masalah).toEqual([]);
    expect(h.grup.map((g) => g.barang.o)).toEqual(["B-1-P", undefined]);
    expect(h.grup.map((g) => "o" in g.barang)).toEqual([true, false]);
    expect(h.grup[0]!.barang.n).toBe("Nusa Laminate");
  });

  it("an empty or blank Kembaran cell sends no key (the stored twin stays)", () => {
    const h = cekBarang([kepala(JUDUL_MEREK, JUDUL_KEMBARAN), isi(null, "   ")], harga, pemilik);
    expect(h.grup).toHaveLength(1);
    expect("o" in h.grup[0]!.barang).toBe(false);
  });

  it("a version 6 file: whatever column O holds (the Cek text) is never read, never sent, and never makes a row", () => {
    const h = cekBarang([kepala(JUDUL_MEREK, "Cek (otomatis)"), isi("Nusa Laminate", "OK")], harga, pemilik);
    expect(h.grup).toHaveLength(1);
    expect("o" in h.grup[0]!.barang).toBe(false);
    expect(h.grup[0]!.barang.n).toBe("Nusa Laminate");
    const kosong = cekBarang([kepala(JUDUL_MEREK, "Cek (otomatis)"), [...Array(14).fill(null), "OK"] as Sel[]], harga, pemilik);
    expect(kosong.dibaca.barang).toBe(0);
  });

  it("a version 5 file sends no o either", () => {
    const h = cekBarang([kepala("Cek (otomatis)"), isi("OK")], harga, pemilik);
    expect(h.grup).toHaveLength(1);
    expect("o" in h.grup[0]!.barang).toBe(false);
  });

  it("a twin code the database would refuse as a code (a space, over 20 characters) is a problem in column O; a plain code is fine", () => {
    for (const salah of ["B 1-P", "K".repeat(21)]) {
      const h = cekBarang([kepala(JUDUL_MEREK, JUDUL_KEMBARAN), isi(null, salah)], harga, pemilik);
      expect(h.grup).toHaveLength(0);
      expect(h.masalah.filter((m) => m.lembar === LEMBAR_BARANG)).toEqual([expect.objectContaining({ baris: 2, kolom: "O", jenis: "salah" })]);
    }
    expect(cekBarang([kepala(JUDUL_MEREK, JUDUL_KEMBARAN), isi(null, "K".repeat(20))], harga, pemilik).grup).toHaveLength(1);
  });

  it("an error value in the Kembaran cell is refused like any other cell", () => {
    const h = cekBarang([kepala(JUDUL_MEREK, JUDUL_KEMBARAN), isi(null, "#N/A")], harga, pemilik);
    expect(h.grup).toHaveLength(0);
    expect(h.masalah[0]!.kolom).toBe("O");
  });
});

describe("Barang import with the version 7 template (the twin is sent)", () => {
  it("key o is in the call only for the row that fills Kembaran; an older (version 6) file still imports and sends no o", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await screen.findByRole("table", { name: "Daftar barang" });
    await unggah(u, berkasBarang(
      [barang("K-100", { nama: "Papan Induk", kategori: "Plywood", merek: null, kembaran: null }),
        barang("K-100-P", { nama: "Papan Stok Lama", kategori: "Plywood", toko: "Toko kedua", merek: null, kembaran: "K-100" }), barang("K-101", { nama: "Papan Tanpa Kembaran", kategori: "Plywood", merek: null, kembaran: null })],
      [satuan("K-100", "lembar", { standar: 120000 }), satuan("K-100-P", "lembar", { standar: 120000 }), satuan("K-101", "lembar", { standar: 130000 })],
      { judulBarang: JUDUL_BARANG_V7, daftar: true },
    ));
    await screen.findByTestId("ringkas-cek");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Selesai: /);
    const kirim = log(a).flatMap((l) => (l.muatan as { barang: Record<string, unknown>[] }).barang);
    expect(kirim.map((b) => [b.a, b.o])).toEqual(expect.arrayContaining([["K-100-P", "K-100"], ["K-101", undefined]]));
    expect(kirim.find((b) => b.a === "K-101")).not.toHaveProperty("o");
  });

  it("a version 6 file imports and carries no key o", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await screen.findByRole("table", { name: "Daftar barang" });
    await unggah(u, berkasBarang(
      [barang("K-200", { nama: "Papan Berkas Lama", kategori: "Plywood", merek: "Kayuku" })],
      [satuan("K-200", "lembar", { standar: 120000 })],
      { judulBarang: JUDUL_BARANG_V6, daftar: true },
    ));
    await screen.findByTestId("ringkas-cek");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Selesai: /);
    const kirim = log(a).flatMap((l) => (l.muatan as { barang: Record<string, unknown>[] }).barang);
    expect(kirim).toHaveLength(1);
    expect(kirim[0]).not.toHaveProperty("o");
    expect(kirim[0]!.n).toBe("Kayuku");
  });
});

describe("the preview and the fake import of the twin", () => {
  const kembaranDi = async (a: AdapterPalsu, kode: string) => {
    const semua = await Promise.all(a.toko.map((t) => a.katalogKasir(t.id, 1000, 0)));
    return semua.flat().find((r) => r.kode === kode)?.kembaranId ?? null;
  };
  const idDi = async (a: AdapterPalsu, kode: string) => {
    const semua = await Promise.all(a.toko.map((t) => a.katalogKasir(t.id, 1000, 0)));
    return semua.flat().find((r) => r.kode === kode)?.barangId ?? null;
  };

  it("cekBarang counts the twin codes of the items that will be sent; the column flag follows the header", () => {
    const kepala = [...JUDUL_BARANG, JUDUL_MEREK, JUDUL_KEMBARAN] as Sel[];
    const baris = (kode: string, kemb: string | null): Sel[] => [kode, "Papan Uji", null, "Plywood", "CV", "lembar", null, null, null, null, null, null, null, null, kemb];
    const harga: Sel[][] = [[...JUDUL_HARGA], ["B-1", "lembar", "1", "100000", null, null], ["B-2", "lembar", "1", "100000", null, null], ["B-3", "lembar", "1", "100000", null, null]];
    const h = cekBarang([kepala, baris("B-1", "B-1-P"), baris("B-2", null), baris("B-3", "B 3")], harga, { CV: "CV Contoh Jaya" });
    expect(h.kembaran).toEqual({ kolom: true, jumlah: 1 }); // B-3 is refused, so its code is not counted
    const v6 = cekBarang([[...JUDUL_BARANG, JUDUL_MEREK, "Cek (otomatis)"] as Sel[], baris("B-1", "OK")], harga, { CV: "CV Contoh Jaya" });
    expect(v6.kembaran).toEqual({ kolom: false, jumlah: 0 });
  });

  it("the preview shows one line with the count, and none when no row carries a twin code", async () => {
    const u = userEvent.setup();
    await siap();
    await screen.findByRole("table", { name: "Daftar barang" });
    await unggah(u, berkasBarang(
      [barang("P-1", { kategori: "Plywood", merek: null, kembaran: null }), barang("P-1-P", { kategori: "Plywood", toko: "Toko kedua", merek: null, kembaran: "P-1" })],
      [satuan("P-1", "lembar"), satuan("P-1-P", "lembar")],
      { judulBarang: JUDUL_BARANG_V7, daftar: true },
    ));
    expect((await screen.findByTestId("ringkas-kembaran")).textContent).toBe("Stok lama (kembaran): 1 barang");
  });

  it("no line when the file has no twin codes", async () => {
    const u = userEvent.setup();
    await siap();
    await screen.findByRole("table", { name: "Daftar barang" });
    await unggah(u, berkasBarang([barang("P-2", { kategori: "Plywood", merek: null, kembaran: null })], [satuan("P-2", "lembar")], { judulBarang: JUDUL_BARANG_V7, daftar: true }));
    await screen.findByTestId("ringkas-cek");
    expect(screen.queryByTestId("ringkas-kembaran")).toBeNull();
  });

  it("the fake sets kembaranId from o, also to an item that is new in the same file", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await screen.findByRole("table", { name: "Daftar barang" });
    await unggah(u, berkasBarang(
      [barang("T-1-P", { kategori: "Plywood", toko: "Toko kedua", merek: null, kembaran: "t-1" }), barang("T-1", { kategori: "Plywood", merek: null, kembaran: null })],
      [satuan("T-1-P", "lembar"), satuan("T-1", "lembar")],
      { judulBarang: JUDUL_BARANG_V7, daftar: true },
    ));
    await screen.findByTestId("ringkas-cek");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Selesai: /);
    expect(await kembaranDi(a, "T-1-P")).toBe(await idDi(a, "T-1"));
    expect(await kembaranDi(a, "T-1")).toBeNull();
  });

  it("an unknown twin code refuses the part that names it (IMPOR_ADA_GALAT on column O) and saves nothing of that part", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await screen.findByRole("table", { name: "Daftar barang" });
    await unggah(u, berkasBarang(
      [barang("U-1", { kategori: "Plywood", merek: null, kembaran: null }), barang("U-1-P", { kategori: "Plywood", toko: "Toko kedua", merek: null, kembaran: "TAK-ADA" })],
      [satuan("U-1", "lembar"), satuan("U-1-P", "lembar")],
      { judulBarang: JUDUL_BARANG_V7, daftar: true },
    ));
    await screen.findByTestId("ringkas-cek");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Ditolak, tidak ada yang disimpan/);
    expect(await idDi(a, "U-1-P")).toBeNull(); // (the file is sent one store at a time: the CV part, U-1, is a call of its own)
  });

  it("a twin in the same store, or one that already has a twin, is refused", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await screen.findByRole("table", { name: "Daftar barang" });
    await unggah(u, berkasBarang(
      [barang("V-1", { kategori: "Plywood", merek: null, kembaran: null }), barang("V-2", { kategori: "Plywood", merek: null, kembaran: "V-1" })],
      [satuan("V-1", "lembar"), satuan("V-2", "lembar")],
      { judulBarang: JUDUL_BARANG_V7, daftar: true },
    ));
    await screen.findByTestId("ringkas-cek");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Ditolak, tidak ada yang disimpan/);
    expect(await idDi(a, "V-2")).toBeNull();
  });
});
