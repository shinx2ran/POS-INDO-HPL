// Barang import and the brand (templat-barang version 6, column N "Merek"; spec decision 289): the reader takes column N only when its header
// says Merek and sends it as key `n`; a version 5 file, whose column N is the "Cek (otomatis)" formula column, imports as before and its N cells
// are never sent as a brand; an empty brand cell keeps the stored brand; the preview shows the brands; the fake backend stores them as the
// database does. Every item, brand, store and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { adaKolomMerek, BATAS_BYTE_BAGIAN, cekBarang, JUDUL_BARANG, JUDUL_HARGA, JUDUL_MEREK, LEMBAR_BARANG, pengaturanImporBarang } from "../src/data/barang-impor.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import type { Sel } from "../src/data/xlsx.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { barang, berkasBarang, JUDUL_BARANG_V6, type Isi, satuan } from "./barang-bantu.ts";
import { CV, SEKARANG } from "./bantu.ts";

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
const katalog = (a: AdapterPalsu) => a.katalogKasir(CV, 5000, 0);
const merekDari = async (a: AdapterPalsu, kode: string) => (await katalog(a)).find((x) => x.kode === kode)?.merek;

/** A version 6 file: Merek in column N, Cek in O. Two new items (one with a brand, one without) and HPL-0001 with a changed Standar and no brand cell. */
function berkasV6(): ArrayBuffer {
  return berkasBarang(
    [
      barang("M-100", { nama: "Papan Merek A", kategori: "Plywood", merek: "Kayuku" }),
      barang("M-101", { nama: "Papan Merek B", kategori: "Plywood", merek: "kayuku" }),
      barang("M-102", { nama: "Papan Tanpa Merek", kategori: "Plywood", merek: null }),
      barang("HPL-0001", { nama: "HPL Putih Doff 0,8mm", merek: null }),
    ],
    [satuan("M-100", "lembar", { standar: 120000 }), satuan("M-101", "lembar", { standar: 130000 }), satuan("M-102", "lembar", { standar: 140000 }), satuan("HPL-0001", "lembar", { standar: 190000, tukang: 178000, langganan: 175000 })],
    { judulBarang: JUDUL_BARANG_V6, daftar: true },
  );
}
/** A version 5 file: column N is "Cek (otomatis)", and its cells hold what the formula shows. */
function berkasV5(): ArrayBuffer {
  return berkasBarang(
    [
      barang("M-200", { nama: "Papan Lama A", kategori: "Plywood", merek: "OK" }),
      barang("M-201", { nama: "Papan Lama B", kategori: "Plywood", merek: "Check: no Toqoo ID (new item?)" }),
      barang("HPL-0001", { nama: "HPL Putih Doff 0,8mm", merek: "Kode barang missing (wajib)" }),
    ],
    [satuan("M-200", "lembar", { standar: 120000 }), satuan("M-201", "lembar", { standar: 130000 }), satuan("HPL-0001", "lembar", { standar: 190000 })],
    { daftar: true },
  );
}

describe("cekBarang: column N is a brand only where its header says Merek", () => {
  const kepala = (n: string | undefined): Sel[] => [...JUDUL_BARANG, ...(n === undefined ? [] : [n])];
  const isi = (...c: (string | null)[]): Sel[] => ["B-1", "Papan Uji", null, "Plywood", "CV", "lembar", null, null, null, null, null, null, null, ...c];
  const hargaBaris: Sel[][] = [[...JUDUL_HARGA], ["B-1", "lembar", "1", "100000", null, null]];
  const pemilik = { CV: "CV Contoh Jaya" };

  it("reads the header: Merek in N (any case and spacing) is the brand column; Cek, nothing or anything else is not", () => {
    expect(adaKolomMerek([kepala("Merek")])).toBe(true);
    expect(adaKolomMerek([kepala("  merek ")])).toBe(true);
    expect(adaKolomMerek([kepala("Cek (otomatis)")])).toBe(false);
    expect(adaKolomMerek([kepala(undefined)])).toBe(false);
    expect(adaKolomMerek([])).toBe(false);
    expect(JUDUL_MEREK).toBe("Merek");
  });

  it("a version 6 file sends the brand as key n; an empty cell sends no key (the stored brand stays)", () => {
    const h = cekBarang([kepala("Merek"), isi("Nusa Laminate"), ["B-2", "Papan Dua", null, "Plywood", "CV", "lembar", null, null, null, null, null, null, null, null]], [...hargaBaris, ["B-2", "lembar", "1", "100000", null, null]], pemilik);
    expect(h.grup.map((g) => g.barang.n)).toEqual(["Nusa Laminate", undefined]);
    expect(h.grup.map((g) => "n" in g.barang)).toEqual([true, false]);
    expect(h.merek).toEqual({ kolom: true, jumlah: 1, daftar: [{ nama: "Nusa Laminate", jumlah: 1 }] });
    expect(h.masalah).toEqual([]);
  });

  it("a version 5 file: whatever column N holds (the Cek text) is never read, never sent, and never makes a row", () => {
    const h = cekBarang([kepala("Cek (otomatis)"), isi("OK")], hargaBaris, pemilik);
    expect(h.grup).toHaveLength(1);
    expect("n" in h.grup[0]!.barang).toBe(false);
    expect(h.merek).toEqual({ kolom: false, jumlah: 0, daftar: [] });
    // a row that is empty but for its Cek text is not a row of data
    const k = cekBarang([kepala("Cek (otomatis)"), isi("")], hargaBaris, pemilik);
    expect(k.dibaca.barang).toBe(1);
    const kosong = cekBarang([kepala("Cek (otomatis)"), Array(13).fill(null).concat(["OK"]) as Sel[]], hargaBaris, pemilik);
    expect(kosong.dibaca.barang).toBe(0);
  });

  it("a brand longer than 40 characters is a problem in column N (as the database refuses it); 40 is fine", () => {
    const panjang = "M".repeat(41);
    const h = cekBarang([kepala("Merek"), isi(panjang)], hargaBaris, pemilik);
    expect(h.grup).toHaveLength(0);
    // the Barang row is wrong in column N; its unit row is then left out with it
    expect(h.masalah.filter((m) => m.jenis === "salah")).toEqual([expect.objectContaining({ lembar: LEMBAR_BARANG, baris: 2, kolom: "N", alasan: "Merek lebih dari 40 karakter" })]);
    expect(cekBarang([kepala("Merek"), isi("M".repeat(40))], hargaBaris, pemilik).grup).toHaveLength(1);
  });

  it("an error value in the Merek cell is refused like any other cell", () => {
    const h = cekBarang([kepala("Merek"), isi("#N/A")], hargaBaris, pemilik);
    expect(h.grup).toHaveLength(0);
    expect(h.masalah[0]!.kolom).toBe("N");
  });
});

describe("Barang import with the new template (the brand is sent)", () => {
  it("the preview shows the brands; the load sends key n only where there is a brand; the brands reach the list and the catalogue; HPL-0001 keeps its brand", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await screen.findByRole("table", { name: "Daftar barang" });
    await unggah(u, berkasV6());
    const merek = await screen.findByTestId("ringkas-merek");
    expect(merek.textContent).toBe("Merek di berkas: 2 barang bermerek (Kayuku ×2). Sel Merek yang kosong tidak mengubah merek yang sudah tersimpan.");
    expect(log(a)).toHaveLength(0);
    await u.click(screen.getByRole("checkbox", { name: /Saya sudah memeriksa 1 perubahan harga/ }));
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Selesai: 1 bagian dimuat/);
    const barisKirim = (log(a)[0]!.muatan as { barang: Record<string, unknown>[] }).barang;
    expect(barisKirim.map((b) => [b.a, b.n])).toEqual([["M-100", "Kayuku"], ["M-101", "kayuku"], ["M-102", undefined], ["HPL-0001", undefined]]);
    expect(barisKirim.map((b) => "n" in b)).toEqual([true, true, false, false]);
    // the database keeps the spelling of the first: both items show "Kayuku"; an item without a brand stays without; HPL-0001 is not cleared
    expect(await merekDari(a, "M-100")).toBe("Kayuku");
    expect(await merekDari(a, "M-101")).toBe("Kayuku");
    expect(await merekDari(a, "M-102")).toBeNull();
    expect(await merekDari(a, "HPL-0001")).toBe("Nusa Laminate");
    const tabel = screen.getByRole("table", { name: "Daftar barang" });
    await waitFor(() => expect(within(tabel).getByTestId("barang-M-100").textContent).toContain("Kayuku"));
    expect(within(tabel).getByTestId("barang-HPL-0001").textContent).toContain("Nusa Laminate");
  });

  it("a brand in the file replaces the stored one of an existing item", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await screen.findByRole("table", { name: "Daftar barang" });
    await unggah(u, berkasBarang([barang("HPL-0001", { nama: "HPL Putih Doff 0,8mm", merek: "Merek Pengganti" })], [satuan("HPL-0001", "lembar", { standar: 185000, tukang: 178000, langganan: 175000 })], { judulBarang: JUDUL_BARANG_V6, daftar: true }));
    await screen.findByTestId("ringkas-merek");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Selesai: 1 bagian dimuat/);
    expect(await merekDari(a, "HPL-0001")).toBe("Merek Pengganti");
  });
});

describe("Barang import with the old template (column N is Cek: never a brand)", () => {
  it("imports as before; no row carries key n; the preview says there is no Merek column; stored brands stay", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await screen.findByRole("table", { name: "Daftar barang" });
    await unggah(u, berkasV5());
    expect((await screen.findByTestId("ringkas-merek")).textContent).toBe("Berkas ini tidak punya kolom Merek (templat versi 5): merek barang tidak diubah.");
    await u.click(screen.getByRole("checkbox", { name: /Saya sudah memeriksa 1 perubahan harga/ }));
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Selesai: 1 bagian dimuat\. Barang baru 2, diubah 0/);
    const barisKirim = (log(a)[0]!.muatan as { barang: Record<string, unknown>[] }).barang;
    expect(barisKirim).toHaveLength(3);
    for (const b of barisKirim) expect("n" in b).toBe(false);
    expect(JSON.stringify(log(a)[0]!.muatan)).not.toMatch(/Check: no Toqoo|Kode barang missing|"OK"/);
    expect(await merekDari(a, "M-200")).toBeNull();
    expect(await merekDari(a, "M-201")).toBeNull();
    expect(await merekDari(a, "HPL-0001")).toBe("Nusa Laminate");
  });
});
