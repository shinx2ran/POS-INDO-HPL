// [rev 3.56] The payment method the cashier chose follows the cart: into both stores' parts when a cart becomes two-store, and back when it is
// one store again. Where it cannot be used the screen says so and nothing is saved until a method is chosen; it never becomes Tunai without a
// word. Invented items, customers and stores only.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { keranjangKosong, pecahKeranjang } from "../src/data/keranjang.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { type BarangPalsu, id, milli } from "../src/data/palsu-dasar.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2 } from "./bantu.ts";

const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell
const NAMA_CV = "CV Contoh Jaya";
const NAMA_T2 = "Toko Contoh Dua";
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); });
afterEach(() => { vi.useRealTimers(); });

async function mulai(siapkan: (a: AdapterPalsu) => void = () => undefined) {
  const u = userEvent.setup();
  const a = new AdapterPalsu({ sekarang: () => new Date() });
  await a.masuk("kasir@contoh.test", "sandi123");
  for (const t of [CV, TOKO2]) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  siapkan(a);
  localStorage.setItem("pos:perangkat", "PC kasir");
  render(<MemoryRouter initialEntries={["/kasir"]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  const tambah = async (kode: string, n: number) => {
    await u.clear(cari); await u.type(cari, kode);
    await waitFor(() => expect(within(screen.getByRole("listbox", { name: "Hasil cari" })).getAllByRole("option")).toHaveLength(1));
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(n));
  };
  const andi = async () => {
    await u.click(screen.getByRole("button", { name: "Ganti" }));
    await u.type(screen.getByLabelText("Cari pelanggan"), "Andi");
    await u.click(await screen.findByRole("button", { name: /Pak Andi Tukang/ }));
    await waitFor(() => expect(screen.getByTestId("pelanggan").textContent).toBe("Pak Andi Tukang"));
  };
  const f9 = async () => { await u.keyboard("{F9}"); await act(async () => { await new Promise((r) => setTimeout(r, 200)); }); };
  return { u, a, tambah, andi, f9 };
}
const ditekan = () => screen.getAllByRole("button", { pressed: true }).map((x) => x.getAttribute("aria-label") ?? x.textContent!.replace("✓", ""));
const tersimpan = (a: AdapterPalsu) => a.log.filter((x) => x.aksi === "simpan_nota" || x.aksi === "simpan_keranjang");
const status = () => screen.queryAllByRole("status").map((x) => x.textContent).join(" | ");

it("Transfer and its reference, then an item of the other store: both parts are Transfer, each reference is asked, nothing is saved as cash", async () => {
  const { u, a, tambah, f9 } = await mulai();
  await tambah("HPL-0001", 1);
  await u.click(screen.getByRole("button", { name: "Transfer" }));
  await u.type(screen.getByLabelText("Referensi transfer"), "BCA-123");
  await tambah("CAT-0005", 2);
  expect(ditekan()).toEqual([`Transfer ${NAMA_CV}`, `Transfer ${NAMA_T2}`]);
  expect(status()).toContain("Keranjang jadi dua toko: cara bayar Transfer dipakai untuk tiap toko. Isi referensi tiap toko.");
  await f9();
  expect(tersimpan(a)).toHaveLength(0);
  expect(status()).toContain(`Isi referensi transfer ${NAMA_CV}`);
  await u.type(screen.getByLabelText(`Referensi transfer ${NAMA_CV}`), "BCA-123");
  await u.type(screen.getByLabelText(`Referensi transfer ${NAMA_T2}`), "BCA-124");
  await f9();
  await screen.findByTestId("nomor-nota");
  const m = tersimpan(a)[0]!.muatan as { bagian: { pembayaran: unknown[] }[] };
  expect(m.bagian.map((b) => b.pembayaran)).toEqual([
    [{ metode: "transfer", jumlah: 185_000, uang_diterima: null, referensi: "BCA-123" }], [{ metode: "transfer", jumlah: 95_000, uang_diterima: null, referensi: "BCA-124" }]]);
}, 30_000);

it("a discount typed for one part first does not turn the carried method into Tunai", async () => {
  const { u, tambah } = await mulai();
  await tambah("HPL-0001", 1);
  await u.click(screen.getByRole("button", { name: "Transfer" }));
  await tambah("CAT-0005", 2);
  await u.type(screen.getByLabelText(`Diskon nota ${NAMA_CV}`), "1000");
  expect(ditekan()).toEqual([`Transfer ${NAMA_CV}`, `Transfer ${NAMA_T2}`]);
});

it("old stock first: the till splits the line itself after Transfer was chosen: both words are said and nothing is saved as cash", async () => {
  const X = id(901, "b"); const Y = id(902, "b");
  const buat = (n: number, tokoId: string, kode: string, stok: string, harga: number): BarangPalsu => ({
    id: id(n, "b"), tokoId, kode, nama: "Papan Uji 12mm", kategori: "Papan", satuanDasar: "lembar", tebalMm: null, ukuranLembar: null, stokMilli: milli(stok), stokMinimum: null,
    qtyPecahanBoleh: false, namaToqoo: null, aktif: true, diubah: FEB.toISOString(), satuan: [{ id: id(n * 10, "5"), satuan: "lembar", isi: "1", urutan: 1, harga: { standar: harga }, aktif: true }],
  });
  void X;
  const { u, a, tambah, f9 } = await mulai((x) => { (x as unknown as { barang: BarangPalsu[] }).barang.push({ ...buat(901, TOKO2, "UJI-P", "5", 130_000), kembaranId: Y }, buat(902, CV, "UJI", "100", 133_000)); });
  await tambah("UJI-P", 1);
  await u.click(screen.getByRole("button", { name: "Transfer" }));
  await u.type(screen.getByLabelText("Referensi transfer"), "BCA-123");
  const q = screen.getByLabelText("Qty baris 1");
  await u.clear(q); await u.type(q, "10{Enter}");
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(2));
  expect(ditekan()).toEqual([`Transfer ${NAMA_CV}`, `Transfer ${NAMA_T2}`]);
  expect(status()).toContain("Stok lama tidak cukup; sisanya diambil dari stok CV. Periksa total. Keranjang jadi dua toko: cara bayar Transfer dipakai untuk tiap toko.");
  await f9();
  expect(tersimpan(a)).toHaveLength(0);
}, 30_000);

it("Tempo, then an item of a store where the customer has no tempo: both parts stay Tempo, the reason is shown, and nothing is saved until the cashier chooses", async () => {
  const { u, a, tambah, andi, f9 } = await mulai();
  await tambah("HPL-0001", 1);
  await andi();
  await u.click(screen.getByRole("button", { name: "Tempo" }));
  await tambah("CAT-0005", 2);
  expect(ditekan()).toEqual([`Tempo ${NAMA_CV}`, `Tempo ${NAMA_T2}`]);
  await within(screen.getByRole("group", { name: `Pembayaran ${NAMA_T2}` })).findByText("Pelanggan ini tidak boleh tempo di toko ini");
  await f9();
  expect(tersimpan(a)).toHaveLength(0);
  await u.click(screen.getByRole("button", { name: `Tunai ${NAMA_T2}` }));
  await f9();
  await screen.findByTestId("nomor-nota");
  const m = tersimpan(a)[0]!.muatan as { bagian: { pembayaran: { metode: string }[] }[] };
  expect(m.bagian.map((b) => b.pembayaran[0]!.metode)).toEqual(["tempo", "tunai"]);
}, 30_000);

it("Transfer, then an item of a store that takes no transfer: said beside that store and by F9, never saved as cash", async () => {
  const { u, a, tambah, f9 } = await mulai((x) => { (x as unknown as { tokoDari: (t: string) => { transferAktif: boolean } }).tokoDari(TOKO2).transferAktif = false; });
  await tambah("HPL-0001", 1);
  await u.click(screen.getByRole("button", { name: "Transfer" }));
  await tambah("CAT-0005", 2);
  await u.type(screen.getByLabelText(`Referensi transfer ${NAMA_CV}`), "BCA-123");
  const teks = `${NAMA_T2} tidak menerima Transfer; pilih cara bayar lain`;
  within(screen.getByRole("group", { name: `Pembayaran ${NAMA_T2}` })).getByText(teks);
  await f9();
  expect(tersimpan(a)).toHaveLength(0);
  expect(status()).toContain(teks);
}, 30_000);

it("Tunai + Transfer, then an item of the other store: no method is pressed and the save asks for one per store", async () => {
  const { u, a, tambah, f9 } = await mulai((x) => x.aturBayarCampur(CV, true));
  await tambah("HPL-0001", 1);
  await u.click(screen.getByRole("button", { name: "Tunai + Transfer" }));
  await tambah("CAT-0005", 2);
  expect(screen.queryAllByRole("button", { pressed: true })).toHaveLength(0);
  expect(status()).toContain("Keranjang jadi dua toko: Tunai + Transfer tidak bisa dipakai. Pilih cara bayar tiap toko.");
  await f9();
  expect(tersimpan(a)).toHaveLength(0);
  expect(status()).toContain(`Pilih cara bayar ${NAMA_CV}`);
}, 30_000);

it("Transfer chosen for a store's part, then the other store's line removed: the one nota keeps Transfer and its reference", async () => {
  const { u, a, tambah, f9 } = await mulai();
  await tambah("HPL-0001", 1); await tambah("CAT-0005", 2);
  await u.click(screen.getByRole("button", { name: `Transfer ${NAMA_CV}` }));
  await u.type(screen.getByLabelText(`Referensi transfer ${NAMA_CV}`), "BCA-123");
  await u.click(screen.getByLabelText("Hapus baris 2"));
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
  expect(ditekan()).toEqual(["Transfer"]);
  expect(status()).toContain("Keranjang kembali satu toko: cara bayar tetap Transfer.");
  await f9();
  await screen.findByTestId("nomor-nota");
  expect((tersimpan(a)[0]!.muatan as { pembayaran: unknown }).pembayaran).toEqual([{ metode: "transfer", jumlah: 185_000, uang_diterima: null, referensi: "BCA-123" }]);
}, 30_000);

it("Tempo chosen for the CV part, then the other store's line removed: the nota is saved as a debt, not as cash", async () => {
  const { u, a, tambah, andi, f9 } = await mulai();
  await tambah("HPL-0001", 1);
  await andi();
  await tambah("CAT-0005", 2);
  await u.click(await screen.findByRole("button", { name: `Tempo ${NAMA_CV}` }));
  await u.click(screen.getByLabelText("Hapus baris 2"));
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
  await f9();
  await screen.findByTestId("nomor-nota");
  expect((tersimpan(a)[0]!.muatan as { pembayaran: unknown }).pembayaran).toMatchObject([{ metode: "tempo", jumlah: 178_000 }]);
}, 30_000);

it("a second two-store stage does not bring back the method of the first one", async () => {
  const { u, tambah } = await mulai();
  await tambah("HPL-0001", 1); await tambah("CAT-0005", 2);
  await u.click(screen.getByRole("button", { name: `Transfer ${NAMA_T2}` }));
  await u.click(screen.getByLabelText("Hapus baris 2"));
  await waitFor(() => expect(ditekan()).toEqual(["Tunai"]));
  await u.click(screen.getByRole("button", { name: "Transfer" }));
  await tambah("CAT-0005", 2);
  expect(ditekan()).toEqual([`Transfer ${NAMA_CV}`, `Transfer ${NAMA_T2}`]);
}, 30_000);

describe("pecahKeranjang", () => {
  it("gives every part the cart's own method until the cashier chooses one for that part; a transfer's reference is each part's own", () => {
    const k = { ...keranjangKosong(kunciBaru()), metode: "transfer" as const, referensi: "BCA-123",
      baris: [CV, TOKO2].map((tokoId) => ({ barangId: tokoId, satuanJualId: tokoId, tokoId, qty: "1", hargaManual: { harga: 1000 } })) };
    expect(pecahKeranjang(k, () => null, () => null).map((p) => [p.sub.metode, p.sub.referensi])).toEqual([["transfer", ""], ["transfer", ""]]);
  });
});
