// "Unduh daftar harga (Excel)" on Barang: the file holds the store's current items and prices in the template's two sheets and goes back
// through the item import's own reader and checks with nothing changed and nothing skipped; one price changed in the file is exactly one
// change in the import's preview. Harga modal is never written. Every item and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { bandingkanHarga, cekBarang, JUDUL_BARANG, JUDUL_HARGA, JUDUL_MEREK, LEMBAR_BARANG, LEMBAR_HARGA, periksaJudul } from "../src/data/barang-impor.ts";
import { buatDaftarHarga, namaDaftarHarga } from "../src/data/daftar-harga.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { tanggalWib } from "../src/data/waktu.ts";
import { bacaXlsx } from "../src/data/xlsx.ts";
import { tulisXlsx, type LembarXlsx } from "../src/data/xlsx-tulis.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG } from "./bantu.ts";

const unduh = vi.hoisted(() => ({ berkas: [] as { nama: string; isi: Uint8Array }[] }));
vi.mock("../src/data/laporan.ts", async (asli) => ({ ...(await asli<typeof import("../src/data/laporan.ts")>()), unduhBerkas: (nama: string, isi: Uint8Array) => { unduh.berkas.push({ nama, isi }); } }));

beforeEach(() => { unduh.berkas = []; });
afterEach(() => vi.restoreAllMocks());

const buf = (b: Uint8Array): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
async function siap() {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("pemilik@contoh.test", "sandi123");
  return a;
}
const pemilik = { CV: "CV Contoh Jaya" };

/** The file read back the way the import reads it, and checked with its own checks against the same catalogue. */
async function bacaBalik(isi: Uint8Array, baris: Awaited<ReturnType<AdapterPalsu["katalogKasir"]>>) {
  const l = await bacaXlsx(buf(isi), [LEMBAR_BARANG, LEMBAR_HARGA], []);
  const barang = l.get(LEMBAR_BARANG)!;
  const harga = l.get(LEMBAR_HARGA)!;
  const hasil = cekBarang(barang, harga, pemilik, null, { CV: baris });
  return { barang, harga, hasil, banding: bandingkanHarga(hasil.grup, { CV: baris }), judul: periksaJudul(barang, JUDUL_BARANG, LEMBAR_BARANG) ?? periksaJudul(harga, JUDUL_HARGA, LEMBAR_HARGA) };
}

describe("daftar harga: the pure file", () => {
  it("writes the template's sheets and headers, one row per active unit with a Standar price, no cost, whole-number prices", async () => {
    const a = await siap();
    const baris = await a.katalogKasir(CV, 5000, 0);
    const d = buatDaftarHarga(baris, "CV");
    expect(d.lembar.map((x) => x.nama)).toEqual(["Barang", "Satuan & Harga"]);
    expect(d.lembar[0]!.kolom.map((k) => k.judul)).toEqual([...JUDUL_BARANG, JUDUL_MEREK]);
    expect(d.lembar[1]!.kolom.map((k) => k.judul)).toEqual([...JUDUL_HARGA]);
    const aktif = baris.filter((b) => b.aktif && b.hargaStandar !== null);
    expect(d.satuan).toBe(aktif.length);
    expect(d.barang).toBe(new Set(aktif.map((b) => b.barangId)).size);
    // Harga modal (G) and Catatan (H) are empty in every row
    expect(d.lembar[1]!.baris.every((r) => r[6] === null && r[7] === null)).toBe(true);
    const hpl = d.lembar[1]!.baris.find((r) => r[0] === "HPL-0001")!;
    expect(hpl.slice(0, 6)).toEqual(["HPL-0001", "lembar", "1", "185000", expect.anything(), expect.anything()]);
    expect(namaDaftarHarga("CV", "2026-12-07")).toBe("daftar-harga-CV-2026-12-07.xlsx");
    expect(() => buatDaftarHarga(baris, "XX")).toThrow();
  });

  it("round trip: the import's reader and checks give no problem, no skipped row and no changed price; one edited price is exactly one change", async () => {
    const a = await siap();
    const baris = await a.katalogKasir(CV, 5000, 0);
    const d = buatDaftarHarga(baris, "CV");
    const balik = await bacaBalik(tulisXlsx(d.lembar), baris);
    expect(balik.judul).toBeNull();
    expect(balik.hasil.masalah).toEqual([]);
    expect(balik.hasil.dilewati).toEqual({ barang: 0, satuan: 0 });
    expect(balik.hasil.grup).toHaveLength(d.barang);
    expect(balik.banding.perubahan).toEqual([]);
    expect(balik.banding.perToko.CV).toMatchObject({ barangBaru: 0, satuanBaru: 0, hargaBaru: 0, hargaBerubah: 0 });
    expect(balik.banding.perToko.CV!.hargaSama).toBeGreaterThan(0);
    // one price changed in the file
    const ubah: LembarXlsx[] = structuredClone(d.lembar);
    const r = ubah[1]!.baris.find((x) => x[0] === "HPL-0001")!;
    r[3] = "190000";
    const b2 = await bacaBalik(tulisXlsx(ubah), baris);
    expect(b2.hasil.masalah).toEqual([]);
    expect(b2.banding.perubahan).toEqual([expect.objectContaining({ kode: "HPL-0001", tingkat: "Standar", lama: 185_000, baru: 190_000 })]);
    expect(b2.banding.perToko.CV!.hargaBerubah).toBe(1);
  });
});

describe("daftar harga: the button on Barang", () => {
  it("downloads the file named by store and WIB date, and the same file loaded again shows no change; an edited one shows exactly that change", async () => {
    const u = userEvent.setup();
    const a = await siap();
    render(
      <MemoryRouter initialEntries={["/barang"]}>
        <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
      </MemoryRouter>,
    );
    expect(await screen.findByText("Ubah harga di berkas ini, lalu muat lewat Impor barang. Harga dan isi satuan yang berubah ditunjukkan dulu sebelum disimpan.")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Memuat…")).toBeNull());
    await u.click(screen.getByRole("button", { name: "Unduh daftar harga (Excel)" }));
    await waitFor(() => expect(unduh.berkas).toHaveLength(1));
    expect(unduh.berkas[0]!.nama).toBe(`daftar-harga-CV-${tanggalWib(new Date())}.xlsx`);
    expect(await screen.findByRole("status")).toBeTruthy();
    const unggah = async (isi: Uint8Array) => u.upload(await screen.findByLabelText("Berkas templat barang"), new File([buf(isi)], "daftar.xlsx"));
    await unggah(unduh.berkas[0]!.isi);
    const tabel = await screen.findByRole("table", { name: "Dibanding katalog" });
    const sel = within(within(tabel).getAllByRole("row")[1]!).getAllByRole("cell").map((c) => c.textContent);
    expect(sel.slice(1, 5)).toEqual(["0", "0", "0", "0"]);   // new items, new units, new prices, changed prices
    expect(screen.queryByRole("table", { name: "Perubahan harga" })).toBeNull();
    expect(screen.queryByRole("table", { name: "Baris dilewati" })).toBeNull();
    expect(screen.getByText(/Dilewati: 0 baris barang, 0 baris satuan & harga/)).toBeTruthy();
    // a price edited in the file
    const baris = await a.katalogKasir(CV, 5000, 0);
    const d = buatDaftarHarga(baris, "CV");
    d.lembar[1]!.baris.find((x) => x[0] === "HPL-0001")![3] = "190000";
    await unggah(tulisXlsx(d.lembar));
    const ubah = await screen.findByRole("table", { name: "Perubahan harga" });
    const rows = within(ubah).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toContain("HPL-0001");
    expect(rows[0]!.textContent).toContain("185.000 → 190.000");
  }, 30_000);

  it("when the catalogue cannot be refreshed no file is written, even with an old copy on the device", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const penyimpan = new PenyimpanMemori();
    const pasang = () => render(
      <MemoryRouter initialEntries={["/barang"]}>
        <PenyediaApp adapter={a} penyimpan={penyimpan} projek="uji"><App /></PenyediaApp>
      </MemoryRouter>,
    );
    const h = pasang();
    await screen.findByRole("button", { name: "Unduh daftar harga (Excel)" });
    await waitFor(() => expect(screen.queryByText("Memuat…")).toBeNull());
    h.unmount();
    // the connection is down on the next visit: the copy on the device is old
    vi.spyOn(a, "katalogKasir").mockRejectedValue(new Error("offline"));
    vi.spyOn(a, "katalogKasirSejak").mockRejectedValue(new Error("offline"));
    pasang();
    await waitFor(() => expect(screen.queryByText("Memuat…")).toBeNull());
    await u.click(await screen.findByRole("button", { name: "Unduh daftar harga (Excel)" }));
    expect(await screen.findByText("Katalog tidak bisa dimuat. Periksa koneksi, lalu coba lagi.")).toBeTruthy();
    expect(unduh.berkas).toHaveLength(0);
  });

  it("counts the items whose code starts with CONTOH (still written)", async () => {
    const a = await siap();
    const baris = (await a.katalogKasir(CV, 5000, 0)).map((b, i) => (i === 0 ? { ...b, kode: "CONTOH-1" } : b));
    const d = buatDaftarHarga(baris, "CV");
    expect(d.contoh).toBe(1);
    expect(d.lembar[0]!.baris.some((r) => r[0] === "CONTOH-1")).toBe(true);
  });
});
