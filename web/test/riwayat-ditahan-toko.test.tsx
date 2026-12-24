// [rev 3.56] Riwayat, the two archives and Ditahan after a switch of store in the top bar: nothing of the store that was left stays on
// screen, also when the new store's read fails or an older, slower read of the old store lands last ("Two stores never mix").
// Every name and number is invented.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";

type M = Record<string, unknown>;
const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB, shouldAdvanceTime: true }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

async function siap() {
  const a = new AdapterPalsu({ sekarang: () => FEB });
  await a.masuk("kasir@contoh.test", "sandi123");
  for (const t of [CV, TOKO2]) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
function Lokasi() { const l = useLocation(); return <output data-testid="lokasi">{l.pathname}{l.search}</output>; }
const lokasi = () => screen.getByTestId("lokasi").textContent;
const pasang = (a: AdapterPalsu, ke: string) => render(
  <MemoryRouter initialEntries={[ke]}>
    <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    <Lokasi />
  </MemoryRouter>,
);
async function jual(a: AdapterPalsu, toko: string, kode: string) {
  const s = await satuanDari(a, toko, kode);
  const kunci = kunciBaru();
  const j1 = await a.aksiSekali("simpan_nota", toko, kunci, muatanTunai(s, "1", 1));
  const j = await a.aksiSekali("simpan_nota", toko, kunci, muatanTunai(s, "1", (j1.rincian as { total: number }).total));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return (j.data as { nota: { id: string; nomor: string } }).nota;
}
async function tahan(a: AdapterPalsu, toko: string, kode: string, nama: string) {
  const { versi: _v, ...keranjang } = muatanTunai(await satuanDari(a, toko, kode), "1", 1) as M;
  const j = await a.aksiSekali("tahan_nota", toko, kunciBaru(), { versi: 1, nama_tahan: nama, keranjang });
  expect(j.ok, j.kode).toBe(true);
}
const pilihToko = () => screen.getByRole("combobox", { name: "Toko" }) as HTMLSelectElement;
const utama = () => document.querySelector("main")!.textContent!;
/** Long enough for a late answer to be drawn, if it were. */
const sebentar = () => new Promise((r) => setTimeout(r, 100));

describe("a switch of store with the list open", () => {
  it.each(["/riwayat", "/arsip-nota", "/arsip-surat-jalan"])("%s: the new store's read fails: no row and no total of the old store stay", async (jalur) => {
    const u = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    const a = await siap();
    const n = await jual(a, CV, "HPL-0001");
    pasang(a, jalur);
    await screen.findByText(n.nomor);
    expect(utama()).toContain("1 nota ·");
    vi.spyOn(a, "riwayatHariIni").mockRejectedValue(new GalatTransport("Failed to fetch"));
    await u.selectOptions(pilihToko(), TOKO2);
    await waitFor(() => expect(utama()).toContain("Tidak ada koneksi"));
    expect(pilihToko().value).toBe(TOKO2);
    expect(screen.queryByText(n.nomor)).toBeNull();
    expect(utama()).toContain("0 nota · Rp 0");
  });

  it("Riwayat: a slow read of the old store lands after the new store's: it does not replace the list", async () => {
    const u = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    const a = await siap();
    const n = await jual(a, CV, "HPL-0001");
    const n2 = await jual(a, TOKO2, "CAT-0005");
    pasang(a, "/riwayat");
    await screen.findByText(n.nomor);
    const asli = a.riwayatHariIni.bind(a);
    let lepas!: () => void;
    const tahanan = new Promise<void>((r) => { lepas = r; });
    vi.spyOn(a, "riwayatHariIni").mockImplementation(async (t, b, l) => { const j = await asli(t, b, l); if (t === CV) await tahanan; return j; });
    await u.click(screen.getByRole("button", { name: "Muat ulang" }));
    await u.selectOptions(pilihToko(), TOKO2);
    await screen.findByText(n2.nomor);
    lepas();
    await sebentar();
    expect(screen.queryByText(n.nomor)).toBeNull();
    expect(screen.getByText(n2.nomor)).toBeTruthy();
  });

  it("Riwayat: a slow read of an older date range lands after the newer one: the list stays the chosen range's", async () => {
    const u = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    const a = await siap();
    const n = await jual(a, CV, "HPL-0001");
    pasang(a, "/riwayat");
    await screen.findByText(n.nomor);
    let lepas!: () => void;
    const tahanan = new Promise<void>((r) => { lepas = r; });
    const asli = a.riwayat.bind(a);
    // the first range asked for (1 Feb to today) answers late, the second (1 Feb alone) at once
    const baca = vi.spyOn(a, "riwayat").mockImplementation(async (...x) => { const j = await asli(...x); if (x[2] === "2027-02-02") await tahanan; return j; });
    fireEvent.change(screen.getByLabelText("Dari"), { target: { value: "2027-02-01" } });
    await waitFor(() => expect(baca).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText("Sampai"), { target: { value: "2027-02-01" } });
    await screen.findByText("Belum ada nota");
    lepas();
    await sebentar();
    expect(screen.queryByText(n.nomor)).toBeNull();
    await u.click(screen.getByRole("button", { name: "Muat ulang" }));
    expect(await screen.findByText("Belum ada nota")).toBeTruthy();
  });

  it("Ditahan: the new store's read fails: the old store's held cart, Lanjutkan and Buang do not stay", async () => {
    const u = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    const a = await siap();
    await tahan(a, CV, "HPL-0001", "Bu Rina uji");
    pasang(a, "/ditahan");
    await screen.findByText("Bu Rina uji");
    vi.spyOn(a, "notaDitahan").mockRejectedValue(new GalatTransport("Failed to fetch"));
    await u.selectOptions(pilihToko(), TOKO2);
    await waitFor(() => expect(utama()).toContain("Tidak ada koneksi"));
    expect(screen.queryByText("Bu Rina uji")).toBeNull();
    expect(screen.queryByRole("button", { name: "Buang" })).toBeNull();
  });

  it("the Ditahan button of Kasir: no count of the old store while the new store's list is still being read", async () => {
    const u = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    const a = await siap();
    await tahan(a, CV, "HPL-0001", "Bu Rina uji");
    pasang(a, "/kasir");
    await screen.findByRole("button", { name: "Ditahan (1) (F8)" });
    const asli = a.notaDitahan.bind(a);
    let lepas!: () => void;
    const tahanan = new Promise<void>((r) => { lepas = r; });
    vi.spyOn(a, "notaDitahan").mockImplementation(async (t) => { if (t === TOKO2) await tahanan; return asli(t); });
    await u.selectOptions(pilihToko(), TOKO2);
    expect(await screen.findByRole("button", { name: "Ditahan (F8)" })).toBeTruthy();
    lepas();
    await sebentar();
    expect(screen.getByRole("button", { name: "Ditahan (F8)" })).toBeTruthy();
  });
});

describe("/riwayat?nota=<number>: the page was left while the nota is still being looked up", () => {
  async function cariLambat() {
    const u = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    const a = await siap();
    const n = await jual(a, CV, "HPL-0001");
    const asli = a.notaByNomor.bind(a);
    let lepas!: () => void;
    const tahanan = new Promise<void>((r) => { lepas = r; });
    const cari = vi.spyOn(a, "notaByNomor").mockImplementation(async (...x) => { const j = await asli(...x); await tahanan; return j; });
    pasang(a, `/riwayat?nota=${n.nomor}`);
    await screen.findByText(n.nomor);
    await waitFor(() => expect(cari).toHaveBeenCalledTimes(1));
    return { u, a, n, lepas };
  }

  it("the cashier went to Kasir: he stays there", async () => {
    const { u, lepas } = await cariLambat();
    await u.click(screen.getByRole("link", { name: "Kasir" }));
    await waitFor(() => expect(lokasi()).toBe("/kasir"));
    lepas();
    await sebentar();
    expect(lokasi()).toBe("/kasir");
  });

  it("he asked for the plain list meanwhile (the menu): the nota does not open over it, and the search by number still works", async () => {
    const { u, a, n, lepas } = await cariLambat();
    await u.click(screen.getByRole("link", { name: "Riwayat" }));
    await waitFor(() => expect(lokasi()).toBe("/riwayat"));
    lepas();
    await sebentar();
    expect(screen.queryByRole("dialog", { name: "Detail nota" })).toBeNull();
    vi.spyOn(a, "riwayatHariIni").mockResolvedValue([]);
    await u.click(screen.getByRole("button", { name: "Muat ulang" }));
    await screen.findByText("Belum ada nota");
    await u.type(screen.getByPlaceholderText("Cari nomor, pembeli, kasir, jumlah, status"), n.nomor);
    await u.click(await screen.findByRole("button", { name: "Cari nomor ini di semua tanggal" }));
    expect(await screen.findByRole("dialog", { name: "Detail nota" })).toBeTruthy();
  });

  it("he stays: the nota opens and the parameter goes", async () => {
    const { lepas } = await cariLambat();
    lepas();
    expect(await screen.findByRole("dialog", { name: "Detail nota" })).toBeTruthy();
    await waitFor(() => expect(lokasi()).toBe("/riwayat"));
  });
});
