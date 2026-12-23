// [rev 3.56] A refusal at the till always leaves a way on: what the till holds of the customer or the store's rules is read again when the
// database has answered with newer ones (the new price or the right "perlu persetujuan" button then appears, on the same cart and key), and
// a refusal about one line names and marks that line. Every item, name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type Tingkat = "standar" | "tukang" | "langganan";
type Syarat = { tingkat: Tingkat; tempoBoleh: boolean; limit: number | null; hari: number | null };
const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell
const ANDI = "0c0f0000-0000-4000-8000-c00000000001";   // tier tukang in the CV, tempo limit 5.000.000
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

async function siap(siapkan: (a: AdapterPalsu) => void = () => undefined) {
  const u = userEvent.setup();
  const a = new AdapterPalsu({ sekarang: () => new Date() });
  await a.masuk("kasir@contoh.test", "sandi123");
  for (const t of [CV, TOKO2]) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  siapkan(a);
  localStorage.setItem("pos:perangkat", "PC kasir");
  render(<MemoryRouter initialEntries={["/kasir"]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
  await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  return { u, a };
}
async function tambah(u: U, kode: string, n: number) {
  const cari = screen.getByRole("textbox", { name: "Cari barang" });
  await u.clear(cari);
  await u.type(cari, kode);
  await waitFor(() => expect(within(screen.getByRole("listbox", { name: "Hasil cari" })).getAllByRole("option")).toHaveLength(1));
  await u.keyboard("{Enter}");
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(n));
}
async function pilihAndi(u: U) {
  await u.click(screen.getByRole("button", { name: "Ganti" }));
  await u.type(screen.getByLabelText("Cari pelanggan"), "Andi");
  await u.click(await screen.findByRole("button", { name: /Pak Andi Tukang/ }));
  await waitFor(() => expect(screen.getByTestId("pelanggan").textContent).toBe("Pak Andi Tukang"));
}
const syarat = (a: AdapterPalsu) => (a as unknown as { pelanggan: { id: string; syarat: Record<string, Syarat> }[] }).pelanggan.find((p) => p.id === ANDI)!.syarat;
/** The owner's phone changes a store's row on the server. */
const ubahToko = (a: AdapterPalsu, toko: string, f: Record<string, unknown>) => { const i = a.toko.findIndex((t) => t.id === toko); (a.toko as unknown[])[i] = { ...a.toko[i]!, ...f }; };
const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
const proses = (u: U) => u.click(screen.getByRole("button", { name: /^Proses/ }));
const total = () => screen.getByTestId("total").textContent;
const tolakan = async (kode: string) => { const t = (await screen.findByRole("alert")).textContent!; expect(t).toContain(kode); return t; };
/** Another device sells `n` HPL sheets on tempo to Pak Andi. */
async function jualTempo(a: AdapterPalsu, n: number) {
  const s = await satuanDari(a, CV, "HPL-0001");
  const jumlah = n * s.hargaTukang!;
  const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, String(n), jumlah, { pelanggan_id: ANDI, pembayaran: [{ metode: "tempo", jumlah, uang_diterima: null, referensi: null }] }));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
}
async function setujui(u: U) {
  const d = await screen.findByRole("dialog", { name: "Persetujuan" });
  await u.type(within(d).getByLabelText("Alasan"), "uji");
  await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
  const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
  await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
  await u.selectOptions(pilih, "uid-senior-1");
  await u.type(within(d).getByLabelText("PIN penyetuju"), "111111");
  await u.type(within(d).getByLabelText("Catatan penyetuju"), "uji");
  await u.click(within(d).getByRole("button", { name: "Setujui" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull());
}

describe("the customer in the cart is read again", () => {
  it("his tier was changed: the first refusal shows the new price, the next Proses saves on the same key", async () => {
    const { u, a } = await siap();
    await tambah(u, "HPL-0001", 1);
    await pilihAndi(u);
    expect(total()).toBe("Total Rp 178.000");
    const s = await satuanDari(a, CV, "HPL-0001");
    const baru = s.hargaLangganan ?? s.hargaStandar!;
    expect(baru).not.toBe(178_000);
    syarat(a)[CV]!.tingkat = "langganan";
    await proses(u);
    await tolakan("HARGA_BERUBAH");
    await waitFor(() => expect(total()).toBe(`Total Rp ${baru.toLocaleString("id-ID")}`));
    await proses(u);
    await screen.findByTestId("nomor-nota");
    const l = log(a, "simpan_nota");
    expect(l).toHaveLength(2);
    expect(l[1]!.kunci).toBe(l[0]!.kunci);
  }, 30_000);

  it("two-store cart: his tier in the other store was changed; the next Proses saves", async () => {
    const { u, a } = await siap((x) => {
      syarat(x)[TOKO2] = { tingkat: "standar", tempoBoleh: false, limit: null, hari: null };
      (x as unknown as { barang: { kode: string; satuan: { harga: Record<string, number> }[] }[] }).barang.find((b) => b.kode === "CAT-0005")!.satuan[0]!.harga.tukang = 90_000;
    });
    await tambah(u, "HPL-0001", 1);
    await pilihAndi(u);
    await tambah(u, "CAT-0005", 2);
    await waitFor(() => expect(total()).toBe("Total Rp 273.000"));   // 178.000 + 95.000
    syarat(a)[TOKO2]!.tingkat = "tukang";
    await proses(u);
    await tolakan("HARGA_BERUBAH");
    await waitFor(() => expect(total()).toBe("Total Rp 268.000"));
    await proses(u);
    await screen.findByTestId("nomor-nota");
    expect(log(a, "simpan_keranjang")).toHaveLength(2);
  }, 30_000);

  it("he cannot be read just then: his old terms stay, nothing blocks, and the next refusal reads him again", async () => {
    const { u, a } = await siap();
    await tambah(u, "HPL-0001", 1);
    await pilihAndi(u);
    syarat(a)[CV]!.tingkat = "langganan";
    const baca = vi.spyOn(a, "pelangganById").mockRejectedValueOnce(new GalatTransport("Failed to fetch"));
    await proses(u);
    await tolakan("HARGA_BERUBAH");
    await waitFor(() => expect(baca.mock.calls.filter(([t]) => t === CV)).toHaveLength(1));   // (his terms in the other store are read again too)
    await waitFor(() => expect(screen.queryByText(/Memuat pelanggan/)).toBeNull());
    expect(screen.queryByText(/tidak bisa dimuat/)).toBeNull();
    await proses(u);
    await waitFor(() => expect(total()).not.toBe("Total Rp 178.000"));
    await proses(u);
    await screen.findByTestId("nomor-nota");
  }, 30_000);

  it("the picker opened again never offers the rows of its last list (they hold the old terms)", async () => {
    const { u, a } = await siap();
    await tambah(u, "HPL-0001", 1);
    await pilihAndi(u);
    let lanjut = () => undefined as void;
    const asli = a.daftarPelanggan.bind(a);
    vi.spyOn(a, "daftarPelanggan").mockImplementation(async (...x) => { await new Promise<void>((r) => { lanjut = r; }); return asli(...x); });
    await u.click(screen.getByRole("button", { name: "Ganti" }));
    await screen.findByLabelText("Cari pelanggan");
    expect(screen.queryByRole("button", { name: /Pak Andi Tukang/ })).toBeNull();
    await waitFor(() => expect(a.daftarPelanggan).toHaveBeenCalled());
    lanjut();
    expect(await screen.findByRole("button", { name: /Pak Andi Tukang/ })).toBeTruthy();
  }, 30_000);

  it("his debt rose on another device: TEMPO_LEWAT_LIMIT brings 'Tempo: perlu persetujuan', and the approved cart saves on the same key", async () => {
    const { u, a } = await siap();
    await tambah(u, "HPL-0001", 1);
    await pilihAndi(u);
    await u.click(screen.getByRole("button", { name: "Tempo" }));
    await jualTempo(a, 28);   // 4.984.000 of 5.000.000
    await proses(u);
    await tolakan("TEMPO_LEWAT_LIMIT");
    await u.click(await screen.findByRole("button", { name: "Tempo: perlu persetujuan" }));
    await setujui(u);
    await proses(u);
    await screen.findByTestId("nomor-nota");
    const l = log(a, "simpan_nota").slice(1);
    expect(l).toHaveLength(2);
    expect(l[1]!.kunci).toBe(l[0]!.kunci);
  }, 30_000);

  it("two-store cart: the refusal of one store brings that store's Tempo button", async () => {
    const { u, a } = await siap();
    await tambah(u, "CAT-0005", 1);
    await pilihAndi(u);
    await tambah(u, "HPL-0001", 2);
    await u.click(screen.getByRole("button", { name: "Tempo CV Contoh Jaya" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /perlu persetujuan/ })).toBeNull());
    await jualTempo(a, 28);
    await proses(u);
    await tolakan("TEMPO_LEWAT_LIMIT");
    expect(await screen.findByRole("button", { name: "Tempo CV Contoh Jaya: perlu persetujuan" })).toBeTruthy();
  }, 30_000);

  it("a tier chosen by hand that became cheaper than his own: 'Tingkat: perlu persetujuan' appears", async () => {
    const { u, a } = await siap();
    await tambah(u, "HPL-0001", 1);
    await pilihAndi(u);
    await u.selectOptions(screen.getByLabelText("Tingkat harga"), "tukang");
    syarat(a)[CV]!.tingkat = "standar";
    await proses(u);
    await tolakan("TINGKAT_PERLU_PERSETUJUAN");
    expect(await screen.findByRole("button", { name: "Tingkat: perlu persetujuan" })).toBeTruthy();
  }, 30_000);
});

describe("the store's rules are read again", () => {
  it("the free discount was lowered: DISKON_PERLU_PERSETUJUAN brings its button, and the approved cart saves on the same key", async () => {
    const { u, a } = await siap();
    await tambah(u, "HPL-0001", 1);
    ubahToko(a, CV, { batasDiskonBebasPersen: 5 });
    await u.type(screen.getByLabelText("Diskon nota"), "15000");   // 8,1 % of 185.000
    await proses(u);
    await tolakan("DISKON_PERLU_PERSETUJUAN");
    await u.click(await screen.findByRole("button", { name: "Diskon: perlu persetujuan" }));
    await setujui(u);
    await proses(u);
    await screen.findByTestId("nomor-nota");
    const l = log(a, "simpan_nota");
    expect(l).toHaveLength(2);
    expect(l[1]!.kunci).toBe(l[0]!.kunci);
  }, 30_000);

  it("the free delivery fee was lowered, in a two-store cart: that store's Ongkir button appears", async () => {
    const { u, a } = await siap();
    await tambah(u, "HPL-0001", 1);
    await tambah(u, "CAT-0005", 2);
    await u.type(screen.getByLabelText("Ongkos kirim Toko Contoh Dua"), "10000");
    expect(screen.queryByRole("button", { name: /perlu persetujuan/ })).toBeNull();
    ubahToko(a, TOKO2, { batasOngkirBebas: 5_000 });
    await proses(u);
    await tolakan("ONGKIR_PERLU_PERSETUJUAN");
    expect(await screen.findByRole("button", { name: "Ongkir Toko Contoh Dua: perlu persetujuan" })).toBeTruthy();
  }, 30_000);

  it("Transfer was switched off: the screen says so and the button goes off; Tunai + Transfer likewise", async () => {
    const { u, a } = await siap((x) => x.aturBayarCampur(CV, true));
    await tambah(u, "HPL-0001", 1);
    await u.click(await screen.findByRole("button", { name: "Tunai + Transfer" }));
    await u.type(screen.getByLabelText("Tunai"), "85000");
    await u.type(screen.getByLabelText("Referensi transfer"), "REF-9");
    a.aturBayarCampur(CV, false);
    await proses(u);
    await tolakan("BAYAR_CAMPUR_BELUM");
    await waitFor(() => expect(screen.getByRole("button", { name: "Tunai + Transfer" }).matches(":disabled")).toBe(true));
    await u.click(screen.getByRole("button", { name: "Transfer" }));
    ubahToko(a, CV, { transferAktif: false });
    await proses(u);
    await tolakan("METODE_TIDAK_AKTIF");
    expect(await screen.findByText("CV Contoh Jaya tidak menerima Transfer; pilih cara bayar lain")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Transfer" }).matches(":disabled")).toBe(true);
  }, 30_000);
});

describe("a refusal about one line names and marks it (8.5.2)", () => {
  const matikan = (a: AdapterPalsu, kode: string) => {
    const b = (a as unknown as { barang: { kode: string; aktif: boolean; diubah: string }[] }).barang.find((x) => x.kode === kode)!;
    b.aktif = false;
    b.diubah = new Date(Date.now() + 1000).toISOString();
  };
  const merah = () => screen.getAllByTestId("baris-keranjang").map((e) => e.classList.contains("bg-red-50"));

  it("BARANG_NONAKTIF: 'Baris 2: Lem Kuning 1 kg', that row is red until the cart changes, and the rest is sold", async () => {
    const { u, a } = await siap();
    await tambah(u, "HPL-0001", 1);
    await tambah(u, "LEM-0001", 2);
    matikan(a, "LEM-0001");
    await proses(u);
    await tolakan("BARANG_NONAKTIF");
    expect(screen.getByTestId("tolak-baris").textContent).toBe("Baris 2: Lem Kuning 1 kg");
    expect(merah()).toEqual([false, true]);
    await u.click(screen.getByRole("button", { name: "Hapus baris 2" }));
    expect(merah()).toEqual([false]);
    expect(screen.queryByTestId("tolak-baris")).toBeNull();
    await proses(u);
    await screen.findByTestId("nomor-nota");
  }, 30_000);

  it("a two-store cart: the number is the one of the line on the screen, not of the store's part", async () => {
    const { u, a } = await siap();
    await tambah(u, "CAT-0005", 1);
    await tambah(u, "HPL-0001", 2);
    await tambah(u, "LEM-0001", 3);
    matikan(a, "LEM-0001");   // line 2 of the CV's part, line 3 on the screen
    await proses(u);
    await tolakan("BARANG_NONAKTIF");
    expect(screen.getByTestId("tolak-baris").textContent).toBe("Baris 3: Lem Kuning 1 kg");
    expect(merah()).toEqual([false, false, true]);
  }, 30_000);
});
