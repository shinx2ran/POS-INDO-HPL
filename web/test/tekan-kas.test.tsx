// [rev 3.56] Kas harian: one press is one entry, also when the button is pressed again around the answer (the same tick, a microtask later, until
// the form has gone); the notice that it was recorded stays. The same amount entered again on purpose is a second entry. A refusal that lands after
// the screen was left is told once when it is opened again, with what was refused. Every name and number is invented.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG } from "./bantu.ts";
import { hilangkanJawaban, hitung, SAAT, simpananNiat, tahanKirim, tekanLagiSaat, tekanTerus, teksAlert } from "./tekan-bantu.tsx";

type U = ReturnType<typeof userEvent.setup>;
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: SEKARANG }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

async function siap(email = "kasir@contoh.test", buka = true) {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk(email, "sandi123");
  if (buka) await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  render(<MemoryRouter initialEntries={["/kas"]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
  return { a, u: userEvent.setup() };
}
const laci = async (a: AdapterPalsu) => (await a.sesiKasAktif(CV)).sesi!;
const pilih = async (u: U, nama: string) => {
  await screen.findByTestId("uang-seharusnya");
  const b = () => screen.getByRole("button", { name: nama }) as HTMLButtonElement;
  await waitFor(() => expect(b().disabled).toBe(false));
  await u.click(b());
};
const ketik = async (u: U, label: string, teks: string) => { const k = await screen.findByLabelText(label); await u.clear(k); await u.type(k, teks); };
const ada = (teks: string) => screen.queryByText(teks) !== null;

describe("Kas harian: a second press around the answer", () => {
  it.each([
    ["Kas masuk", "catat_kas_masuk", "Kas masuk dicatat", 1],
    ["Kas keluar", "catat_kas_keluar", "Kas keluar dicatat", -1],
    ["Setor bank", "setor_bank", "Setor bank dicatat", -1],
    ["Pindah ke kas kantor", "pindah_uang", "Uang dipindah ke kas kantor", -1],
  ] as const)("%s Rp 20.000: one entry; entered again on purpose: a second one", async (menu, aksi, kabar, arah) => {
    const { a, u } = await siap();
    for (const n of [1, 2]) {
      await pilih(u, menu);
      await ketik(u, "Jumlah", "20000");
      await ketik(u, "Catatan kas", "Contoh catatan");
      await tekanTerus("Simpan", () => screen.queryByLabelText("Catatan kas") === null);
      expect(hitung(a, aksi)).toEqual([n, n]);
      expect((await laci(a)).uangSeharusnya).toBe(500_000 + arah * n * 20_000);
      await waitFor(() => expect(ada(kabar)).toBe(true));
    }
    expect(simpananNiat()).toEqual([]);
  }, 60_000);

  it("one second press at each single moment after the ok: never a second Kas keluar", async () => {
    const { a, u } = await siap();
    let n = 0;
    for (const k of SAAT) {
      await pilih(u, "Kas keluar");
      await ketik(u, "Jumlah", "20000");
      await ketik(u, "Catatan kas", "Contoh catatan");
      await tekanLagiSaat(a, "catat_kas_keluar", "Simpan", k, () => screen.queryByLabelText("Catatan kas") === null);
      n++;
      expect([k, ...hitung(a, "catat_kas_keluar"), (await laci(a)).uangSeharusnya]).toEqual([k, n, n, 500_000 - n * 20_000]);
    }
  }, 60_000);

  it("Uang pemilik (modal Rp 100.000 into the drawer): one entry, then a second one on purpose", async () => {
    const { a, u } = await siap("pemilik@contoh.test");
    for (const n of [1, 2]) {
      await pilih(u, "Setoran modal");
      const f = (await screen.findByLabelText("Form uang pemilik")) as HTMLElement;
      await u.type(within(f).getByLabelText(/Jumlah/), "100000");
      const c = within(f).queryByLabelText(/Catatan/);
      if (c) await u.type(c, "Contoh catatan");
      await tekanTerus("Simpan", () => screen.queryByLabelText("Form uang pemilik") === null);
      expect(hitung(a, "catat_uang_pemilik")).toEqual([n, n]);
      expect((await laci(a)).uangSeharusnya).toBe(500_000 + n * 100_000);
      await waitFor(() => expect(ada("Uang pemilik dicatat")).toBe(true));
    }
  }, 60_000);

  it("Buka laci: opened once, and the notice stays (no refusal of a second opening over it)", async () => {
    const { a, u } = await siap(undefined, false);
    await ketik(u, "Modal awal (uang di laci)", "500000");
    await tekanTerus("Buka laci", () => screen.queryByTestId("uang-seharusnya") !== null);
    expect(hitung(a, "buka_sesi_kas")).toEqual([1, 1]);
    expect((await laci(a)).modalAwal).toBe(500_000);
    expect(ada("Laci dibuka")).toBe(true);
    expect(teksAlert()).toEqual([]);
  }, 60_000);

  it("Tutup laci: closed once, one summary", async () => {
    const { a, u } = await siap();
    await pilih(u, "Tutup laci");
    await ketik(u, "Uang dihitung di laci", "500000");
    await tekanTerus("Simpan", () => screen.queryByRole("button", { name: "Cetak" }) !== null);
    expect(hitung(a, "tutup_sesi_kas")).toEqual([1, 1]);
    expect((await a.sesiKasAktif(CV)).sesi).toBeNull();
  }, 60_000);

  it.each(["Kirim ulang", "Periksa"])("a lost answer settled by %s, pressed again and again: still one entry, and a new one works after it", async (tombol) => {
    const { a, u } = await siap();
    const putus = hilangkanJawaban(a, "catat_kas_masuk");
    await pilih(u, "Kas masuk");
    await ketik(u, "Jumlah", "20000");
    await ketik(u, "Catatan kas", "Contoh catatan");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await screen.findByText(/Pengiriman belum pasti/);
    putus.putus = false;
    await tekanTerus(tombol, () => screen.queryByLabelText("Catatan kas") === null);
    expect(hitung(a, "catat_kas_masuk")[1]).toBe(1);
    expect((await laci(a)).uangSeharusnya).toBe(520_000);
    await pilih(u, "Kas masuk");
    await ketik(u, "Jumlah", "20000");
    await ketik(u, "Catatan kas", "Contoh catatan");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await waitFor(async () => expect((await laci(a)).uangSeharusnya).toBe(540_000));
  }, 60_000);
});

describe("Kas harian: a refusal that lands after the screen was left", () => {
  const ke = async (u: U, nama: string) => { await u.click(within(screen.getByRole("navigation")).getByRole("link", { name: nama })); await screen.findByRole("heading", { name: nama }); };
  it("is told once when the screen is opened again, with what was refused", async () => {
    const { a, u } = await siap();
    await pilih(u, "Kas keluar");
    await ketik(u, "Jumlah", "50000");
    await ketik(u, "Catatan kas", "Beli galon");
    // the drawer is closed at the other till while the entry is on its way
    const s = await laci(a);
    const asli = a.aksiSekali.bind(a);
    const t = tahanKirim(a, "catat_kas_keluar");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(t.mulai).toBe(1));
    await ke(u, "Bayar tempo");
    expect((await asli("tutup_sesi_kas", CV, kunciBaru(), { versi: 1, sesi_kas_id: s.sesiKasId, uang_dihitung: 500_000, catatan: null, minta_cetak: false, perangkat: "PC kasir" })).ok).toBe(true);
    await act(async () => { t.lepas(); await new Promise((r) => setTimeout(r, 20)); });
    expect(teksAlert()).toEqual([]);
    await ke(u, "Kas harian");
    await waitFor(() => expect(teksAlert().join()).toContain("Kode: SESI_KAS_BELUM_DIBUKA"));
    expect(teksAlert().join()).toContain("Belum tercatat: Kas keluar Rp 50.000, Beli galon");
    expect(simpananNiat()).toEqual([]);
    await ke(u, "Bayar tempo");
    await ke(u, "Kas harian");
    await screen.findByText("Laci belum dibuka hari ini. Hitung uang yang ada di laci, lalu isi sebagai modal awal.");
    expect(teksAlert()).toEqual([]);
    expect(hitung(a, "catat_kas_keluar")).toEqual([1, 1]);
  }, 60_000);
});
