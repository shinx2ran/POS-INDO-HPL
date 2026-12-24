// [rev 3.56] Kasir: one press of Proses is one nota, also when the cashier presses again around the answer (the same tick, a microtask later,
// until the print page is there): a sale, a two-store cart, a paper nota, a Koreksi, and Tahan. The same sale typed again on purpose is a
// second nota. Every name and number is invented.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";
import { hitung, tekanTerus, teksTombol } from "./tekan-bantu.tsx";

type U = ReturnType<typeof userEvent.setup>;
const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

async function siap(jalur = "/kasir", sebelum?: (a: AdapterPalsu) => Promise<void>) {
  const a = new AdapterPalsu({ sekarang: () => FEB });
  await a.masuk("kasir@contoh.test", "sandi123");
  for (const t of [CV, TOKO2]) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  await sebelum?.(a);
  render(<MemoryRouter initialEntries={[jalur]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
  return { a, u: userEvent.setup() };
}
async function tambah(u: U, kode: string, nama: RegExp, baris: number) {
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  await u.clear(cari);
  await u.type(cari, kode);
  await screen.findByRole("option", { name: nama });
  await u.keyboard("{Enter}");
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(baris));
}
const lem = (u: U, baris = 1) => tambah(u, "LEM-0001", /Lem Kuning/, baris);
const adaKertas = () => document.querySelector('[data-testid="kertas-nota"]') !== null;
const keranjangKosong = () => document.querySelector('[data-testid="baris-keranjang"]') === null;
const notaAktif = async (a: AdapterPalsu, toko = CV) => (await a.riwayatHariIni(toko, 50, 0)).filter((x) => x.status === "aktif");
/** The approval dialog: asked, and decided with the owner's PIN by pressing Setujui again and again until `usai`. */
async function setujuiTerus(u: U, usai: () => boolean) {
  const d = await screen.findByRole("dialog", { name: "Persetujuan" });
  const alasan = within(d).getByLabelText("Alasan") as HTMLInputElement;
  if (!alasan.value) await u.type(alasan, "aplikasi mati");
  await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
  const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
  await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
  await u.selectOptions(pilih, "uid-pemilik-1");
  await u.type(within(d).getByLabelText("PIN penyetuju"), "222222");
  await tekanTerus("Setujui", usai);
}

describe("Kasir: a second press around the answer", () => {
  it("Proses: one nota; the same sale typed again on purpose is a second one", async () => {
    const { a, u } = await siap();
    await lem(u);
    await tekanTerus("Proses (F9)", adaKertas);
    expect(hitung(a, "simpan_nota")).toEqual([1, 1]);
    expect(await notaAktif(a)).toHaveLength(1);
    await u.click(await screen.findByRole("button", { name: /Kembali|Nota baru|Selesai/ }));
    await lem(u);
    await tekanTerus("Proses (F9)", adaKertas);
    expect(hitung(a, "simpan_nota")).toEqual([2, 2]);
    expect(await notaAktif(a)).toHaveLength(2);
  }, 60_000);

  it("a two-store cart: one request, one nota in each store", async () => {
    const { a, u } = await siap();
    await tambah(u, "HPL-0001", /HPL Putih/, 1);
    await tambah(u, "CAT-0005", /Cat Tembok/, 2);
    await tekanTerus("Proses (F9)", adaKertas);
    expect(hitung(a, "simpan_keranjang")).toEqual([1, 1]);
    expect([(await notaAktif(a)).length, (await notaAktif(a, TOKO2)).length]).toEqual([1, 1]);
  }, 60_000);

  it("a paper nota: approved once, saved once", async () => {
    const { a, u } = await siap();
    await lem(u);
    await u.click(screen.getByRole("button", { name: "Nota kertas" }));
    await screen.findByRole("region", { name: "Mode nota kertas" });
    await u.type(screen.getByLabelText("Nomor nota kertas"), "PK-0457");
    fireEvent.change(screen.getByLabelText("Tanggal nota kertas"), { target: { value: "2027-02-01" } });
    await u.click(screen.getByRole("button", { name: /Proses nota kertas/ }));
    await setujuiTerus(u, keranjangKosong);
    await screen.findByText("Nota kertas PK-0457 tersimpan");
    expect(hitung(a, "simpan_nota_kertas")).toEqual([1, 1]);
    expect(await a.notaByNomor(CV, "PK-0457")).toMatchObject({ total: 52_000 });
  }, 60_000);

  it("a Koreksi: approved once, saved once (one replacement)", async () => {
    let nomor = "";
    const { a, u } = await siap("/riwayat", async (x) => {
      const s = await satuanDari(x, CV, "LEM-0001");
      const j = await x.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", 52_000));
      expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
      nomor = (j.data as { nota: { nomor: string } }).nota.nomor;
    });
    await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(nomor));
    await u.click(await within(await screen.findByRole("dialog", { name: "Detail nota" })).findByRole("button", { name: "Koreksi nota" }));
    await screen.findByRole("region", { name: "Koreksi nota" });
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
    const q = screen.getByLabelText("Qty baris 1");
    await u.clear(q);
    await u.type(q, "2{Enter}");
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah qty");
    await waitFor(() => expect(screen.getByTestId("selisih-koreksi").textContent).toMatch(/Kurang bayar/));
    await u.click(screen.getByRole("button", { name: /Proses koreksi/ }));
    await setujuiTerus(u, adaKertas);
    expect(hitung(a, "koreksi_nota")).toEqual([1, 1]);
    expect((await notaAktif(a)).map((x) => x.nomor)).toEqual([`${nomor}-K`]);
  }, 60_000);

  it("Tahan: one held cart; the same cart held again on purpose is a second one", async () => {
    const { a, u } = await siap();
    for (const n of [1, 2]) {
      await lem(u);
      await u.click(screen.getByRole("button", { name: "Tahan" }));
      const d = await screen.findByRole("dialog", { name: "Nama nota ditahan" });
      const kotak = d.querySelector("input")!;
      await u.click(kotak);
      await u.paste("Andi");
      const ya = teksTombol(within(d).getAllByRole("button").find((b) => /Tahan/.test(b.textContent ?? ""))!);
      await tekanTerus(ya, () => keranjangKosong() && screen.queryByText("Nota ditahan: Andi") !== null);
      expect(hitung(a, "tahan_nota")).toEqual([n, n]);
      expect(await a.notaDitahan(CV)).toHaveLength(n);
    }
  }, 60_000);
});
