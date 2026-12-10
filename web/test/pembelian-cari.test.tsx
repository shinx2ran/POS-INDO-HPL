// The item picker of the purchase form (FormPembelian) uses the shared device catalogue and the shared search of Kasir: an item found on
// Kasir is found here with the same words (in any order, by its old Toqoo name), also far down a large catalogue; the count of the rest is
// said; nothing found says so (and names the other store that has it); a catalogue that cannot be loaded is said. What a chosen item adds to
// the purchase is unchanged. Every name and number is invented.
import { render, screen, waitFor, within, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import type { BarisKatalog } from "../src/data/jenis.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, satuanDari } from "./bantu.ts";

afterEach(() => vi.restoreAllMocks());
const LAMINASI = "0c0f0000-0000-4000-8000-5e0000000001";
const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell

async function siap(sekarang = SEKARANG) {
  const a = new AdapterPalsu({ sekarang: () => sekarang });
  await a.masuk("pemilik@contoh.test", "sandi123");
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
function pasang(a: AdapterPalsu) {
  return render(
    <MemoryRouter initialEntries={["/pembelian/baru"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
const kotak = () => screen.findByLabelText("Cari barang");
const daftar = () => screen.findByRole("list", { name: "Pilihan barang" });
/** The real rows of the store plus `n` filler items, then optionally one more at the very end; the read pages like the real one. */
function katalogBesar(a: AdapterPalsu, n: number, akhir?: Partial<BarisKatalog>) {
  const asli = a.katalogKasir.bind(a);
  vi.spyOn(a, "katalogKasir").mockImplementation(async (toko, batas, lewati) => {
    const dasar = await asli(toko, 100_000, 0);
    if (toko !== CV) return dasar.slice(lewati, lewati + batas);
    const contoh = dasar[0]!;
    const isi: BarisKatalog[] = Array.from({ length: n }, (_, i) => ({
      ...contoh, barangId: `fil-${i}`, satuanJualId: `fil-s-${i}`, kode: `FIL-${String(i).padStart(5, "0")}`, nama: `Filler Contoh ${i}`, namaToqoo: null, stokDasar: "0",
    }));
    if (akhir) isi.push({ ...contoh, barangId: "akhir", satuanJualId: "akhir-s", namaToqoo: null, stokDasar: "0", ...akhir });
    return [...dasar, ...isi].slice(lewati, lewati + batas);
  });
}

describe("finding an item as Kasir does", () => {
  it("by the words in another order, and a chosen item adds the same line to the purchase as before", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    const sup = await screen.findByRole("combobox", { name: "Supplier" });
    await waitFor(() => expect(within(sup).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(sup, LAMINASI);
    await u.type(screen.getByLabelText("Nomor nota"), "INV-LAM-701");
    fireEvent.change(screen.getByLabelText("Tanggal nota"), { target: { value: "2026-12-05" } });
    fireEvent.change(screen.getByLabelText("Tanggal terima"), { target: { value: "2026-12-06" } });
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    // the item is "HPL Putih Doff 0,8mm": the old substring search needed this exact order
    await u.type(await kotak(), "doff putih hpl");
    await u.click(await within(await daftar()).findByRole("button", { name: /HPL-0001 · HPL Putih Doff 0,8mm · lembar/ }));
    await u.clear(screen.getByLabelText("Qty baris 1"));
    await u.type(screen.getByLabelText("Qty baris 1"), "10");
    await u.type(screen.getByLabelText("Harga baris 1"), "150000");
    expect((screen.getByLabelText("Harga baris 1") as HTMLInputElement).value).toBe("150.000");
    await u.click(await screen.findByRole("button", { name: "Simpan pembelian (Rp 1.665.000)" }));
    expect(await screen.findByText(/Pembelian INV-LAM-701 disimpan/)).toBeTruthy();
    const s = await satuanDari(a, CV, "HPL-0001");
    const kirim = a.log.filter((x) => x.aksi === "simpan_pembelian");
    expect(kirim).toHaveLength(1);
    expect(kirim[0]!.muatan).toMatchObject({ total_tampil: 1_665_000, baris: [{ barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty: "10", harga_satuan: 150_000 }] });
  });

  it("by its old Toqoo name, and the row says the match came from it", async () => {
    const u = userEvent.setup();
    const a = await siap();
    // a Toqoo name that shares no word with the item's own name or details, so the match can only come from it
    const asli = a.katalogKasir.bind(a);
    vi.spyOn(a, "katalogKasir").mockImplementation(async (toko, batas, lewati) =>
      (await asli(toko, 100_000, 0)).map((b) => (b.kode === "HPL-0001" ? { ...b, namaToqoo: "Mawar Kuncup Lama" } : b)).slice(lewati, lewati + batas));
    pasang(a);
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await u.type(await kotak(), "kuncup mawar");
    const l = await daftar();
    expect(within(l).getByRole("button", { name: /HPL-0001 · HPL Putih Doff 0,8mm/ })).toBeTruthy();
    expect(within(l).getByText("Nama di Toqoo: Mawar Kuncup Lama")).toBeTruthy();
    // a match on the name itself does not repeat the Toqoo name
    await u.clear(await kotak());
    await u.type(await kotak(), "putih doff");
    expect(within(await daftar()).queryByText(/Nama di Toqoo/)).toBeNull();
  });

  it("every active unit of a found item is its own entry, as before", async () => {
    const u = userEvent.setup();
    pasang(await siap());
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await u.type(await kotak(), "lem kuning");
    const l = await daftar();
    expect(within(l).getAllByRole("button").map((b) => b.textContent)).toEqual(["LEM-0001 · Lem Kuning 1 kg · kaleng", "LEM-0001 · Lem Kuning 1 kg · dus (isi 12 kaleng)"]);
  });

  it("an item far down a catalogue of more than 5.000 rows is found (the picker pages the catalogue like Kasir)", async () => {
    const u = userEvent.setup();
    const a = await siap();
    katalogBesar(a, 5200, { kode: "ZZZ-9999", nama: "Kayu Jati Khusus Tujuh" });
    pasang(a);
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull(), { timeout: 20_000 });
    await u.type(await kotak(), "jati khusus");
    expect(await within(await daftar()).findByRole("button", { name: /ZZZ-9999 · Kayu Jati Khusus Tujuh/ })).toBeTruthy();
  }, 40_000);
});

describe("what the list says", () => {
  it("counts the matches that are not shown", async () => {
    const u = userEvent.setup();
    const a = await siap();
    katalogBesar(a, 40);
    pasang(a);
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await u.type(await kotak(), "filler contoh");
    const l = await daftar();
    expect(within(l).getAllByRole("button")).toHaveLength(15);
    expect(within(l).getByText("… dan 25 lainnya, ketik lebih lengkap")).toBeTruthy();
  });

  it("says when nothing is found, and names the other store that has it (never adding it here)", async () => {
    const u = userEvent.setup();
    const a = await siap(FEB);
    vi.useFakeTimers({ toFake: ["Date"], now: FEB, shouldAdvanceTime: true });
    try {
      pasang(a);
      await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
      await u.type(await kotak(), "cat tembok");
      expect(await screen.findByText("Barang tidak ditemukan di toko ini (ada di Toko Contoh Dua)")).toBeTruthy();
      expect(screen.queryByRole("list", { name: "Pilihan barang" })).toBeNull();
      expect(screen.queryByRole("table", { name: "Baris pembelian" })?.querySelectorAll("tbody tr").length ?? 0).toBe(0);
      await u.clear(await kotak());
      await u.type(await kotak(), "zzzzqqq");
      expect(await screen.findByText("Barang tidak ditemukan di toko ini")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("says so when the catalogue cannot be loaded, instead of an empty search, and works again after 'Coba lagi'", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const asli = a.katalogKasir.bind(a);
    let mati = true;
    vi.spyOn(a, "katalogKasir").mockImplementation(async (t, b, l) => {
      if (mati) throw new GalatTransport("Tidak ada koneksi", "unavailable", 503);
      return asli(t, b, l);
    });
    pasang(a);
    expect(await screen.findByText("Katalog barang tidak bisa dimuat, jadi barang belum bisa dicari.")).toBeTruthy();
    expect(screen.queryByLabelText("Cari barang")).toBeNull();
    mati = false;
    await u.click(screen.getByRole("button", { name: "Coba lagi" }));
    await u.type(await kotak(), "hpl-0001");
    expect(await within(await daftar()).findByRole("button", { name: /HPL-0001/ })).toBeTruthy();
  });

  it("keeps searching the copy already on the device when it cannot be brought up to date, and says so", async () => {
    const u = userEvent.setup();
    const penyimpan = new PenyimpanMemori();
    // first visit: the copy is loaded and kept on the device
    const a1 = await siap();
    const h1 = render(
      <MemoryRouter initialEntries={["/pembelian/baru"]}>
        <PenyediaApp adapter={a1} penyimpan={penyimpan} projek="uji"><App /></PenyediaApp>
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await screen.findByLabelText("Cari barang");
    h1.unmount();
    // second visit, the connection is down
    const a2 = await siap();
    vi.spyOn(a2, "katalogKasir").mockRejectedValue(new GalatTransport("Tidak ada koneksi", "unavailable", 503));
    vi.spyOn(a2, "katalogKasirSejak").mockRejectedValue(new GalatTransport("Tidak ada koneksi", "unavailable", 503));
    render(
      <MemoryRouter initialEntries={["/pembelian/baru"]}>
        <PenyediaApp adapter={a2} penyimpan={penyimpan} projek="uji"><App /></PenyediaApp>
      </MemoryRouter>,
    );
    expect(await screen.findByText(/Katalog barang tidak bisa diperbarui/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Coba lagi" })).toBeTruthy();
    await u.type(screen.getByLabelText("Cari barang"), "doff putih");
    expect(await within(await daftar()).findByRole("button", { name: /HPL-0001 · HPL Putih Doff 0,8mm/ })).toBeTruthy();
  });

  it("names another store only when this person sells in it today", async () => {
    const u = userEvent.setup();
    // Dec 2026: the second store does not sell yet, so its catalogue is not offered as a hint
    pasang(await siap());
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await u.type(await kotak(), "cat tembok");
    expect(await screen.findByText("Barang tidak ditemukan di toko ini")).toBeTruthy();
    expect(screen.queryByText(/ada di/)).toBeNull();
  });

  it("switching the store gives an empty form: a line of one store is never saved under the other", async () => {
    const u = userEvent.setup();
    const a = await siap(FEB);
    vi.useFakeTimers({ toFake: ["Date"], now: FEB, shouldAdvanceTime: true });
    try {
      pasang(a);
      await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
      await u.type(await kotak(), "hpl-0001");
      await u.click(await within(await daftar()).findByRole("button", { name: /HPL-0001/ }));
      expect(screen.getByLabelText("Qty baris 1")).toBeTruthy();
      const pilih = screen.getByRole("combobox", { name: "Toko" });
      const lain = within(pilih).getAllByRole("option").find((o) => (o as HTMLOptionElement).value !== CV) as HTMLOptionElement;
      await u.selectOptions(pilih, lain.value);
      await waitFor(() => expect(screen.queryByLabelText("Qty baris 1")).toBeNull());
      expect((await kotak() as HTMLInputElement).value).toBe("");
      expect(a.log.filter((x) => x.aksi === "simpan_pembelian")).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
