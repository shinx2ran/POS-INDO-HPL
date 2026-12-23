// Another user takes over the same tab: nothing of the user before (name, role, menu, opened page) stays on screen, and an answer that
// was asked for the user before is dropped, however late it lands.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { catatRagu, daftarRagu, PESAN_KELUAR_RAGU } from "../src/data/ragu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, palsuMasuk, SEKARANG } from "./bantu.ts";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: SEKARANG }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

const PEMILIK = "pemilik@contoh.test";
const KASIR = "kasir@contoh.test";
const buka = (a: AdapterPalsu, jalur: string) => render(
  <MemoryRouter initialEntries={[jalur]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
const rangka = () => document.querySelector(".app-sisi-pengguna")?.textContent ?? "";
const layar = () => document.body.textContent ?? "";
/** the sign-in listener gets the next user directly, never null, as Firebase does in a tab that was asleep while another tab changed the user */
const ganti = (a: AdapterPalsu, email: string) => act(async () => { await a.masuk(email, "sandi123"); });

/** Holds the answer (or the error) of the calls of siapaSaya named by number (1 = the first) until `lepas(n)`. */
function tahanSaya(a: AdapterPalsu, tahan: readonly number[], galat: readonly number[] = []) {
  const asli = a.siapaSaya.bind(a);
  const pintu = new Map<number, () => void>();
  let ke = 0;
  vi.spyOn(a, "siapaSaya").mockImplementation(async () => {
    const n = ++ke;
    const s = structuredClone(await asli());
    if (tahan.includes(n)) await new Promise<void>((r) => { pintu.set(n, r); });
    if (galat.includes(n)) throw new Error("Galat pengguna lama");
    return s;
  });
  const lepas = (n: number) => act(async () => { pintu.get(n)!(); await new Promise((r) => setTimeout(r, 50)); });
  return { lepas, tertahan: (n: number) => waitFor(() => expect(pintu.has(n)).toBe(true)) };
}

describe("a late SiapaSaya answer of the user before", () => {
  it("does not replace the user signed in now", async () => {
    const a = await palsuMasuk(PEMILIK);
    const t = tahanSaya(a, [1]);
    buka(a, "/kasir");
    await t.tertahan(1);
    fireEvent.click(await screen.findByRole("button", { name: "Keluar" }));
    await screen.findByLabelText(/Email/i);
    await ganti(a, KASIR);
    await screen.findByTitle(/Sari Kasir/);
    await t.lepas(1);
    expect(rangka()).toContain("Sari Kasir");
    expect(layar()).not.toContain("Pemilik Contoh");
  });

  it("is not shown while the user signed in now is still loading, nor is its error", async () => {
    for (const galat of [[], [1]]) {
      const a = await palsuMasuk(PEMILIK);
      const t = tahanSaya(a, [1, 2], galat);
      const { unmount } = buka(a, "/kasir");
      await t.tertahan(1);
      await ganti(a, KASIR);
      await t.tertahan(2);
      await t.lepas(1);
      expect(rangka()).toBe("");
      expect(screen.getByText("Memuat…")).toBeTruthy();
      expect(layar()).not.toContain("Galat pengguna lama");
      await t.lepas(2);
      await waitFor(() => expect(rangka()).toContain("Sari Kasir"));
      unmount();
      vi.restoreAllMocks();
    }
  });
});

describe("the sign-in changes straight from the owner to a cashier (a second tab)", () => {
  it("takes the owner's page away: the audit rows with a cost are gone", async () => {
    const a = await palsuMasuk(PEMILIK);
    a.catatAudit({ tokoId: CV, uid: "uid-pemilik-1", aksi: "sesuaikan_stok", tabel: "mutasi_stok", rekamanId: "x", waktu: SEKARANG.toISOString(),
      sebelum: null, sesudah: { kode: "UJI-1", biaya_satuan: 87654 } });
    buka(a, "/riwayat-perubahan");
    fireEvent.click(await screen.findByRole("button", { name: "Rincian" }));
    expect(layar()).toContain("87654");
    await ganti(a, KASIR);
    await screen.findByTitle(/Sari Kasir/);
    expect(layar()).not.toContain("87654");
  });

  it("shows nothing of the owner when SiapaSaya fails, and Coba lagi opens the cashier's app", async () => {
    const a = await palsuMasuk(PEMILIK);
    buka(a, "/barang");
    await screen.findByText("Modal terakhir");
    await act(async () => { await a.masuk(KASIR, "sandi123"); a.putus = true; });
    const lagi = await screen.findByRole("button", { name: "Coba lagi" });
    expect(layar()).not.toContain("Pemilik Contoh");
    expect(layar()).not.toContain("Modal terakhir");
    a.putus = false;
    fireEvent.click(lagi);
    await waitFor(() => expect(rangka()).toContain("Sari Kasir"));
    expect(layar()).not.toContain("Modal terakhir");
  });

  // [rev 3.56] The app could not load who is signed in (the connection is down): its Keluar asks first too while a sale of
  // this user has an unknown outcome on this device, as the Keluar of the top bar and of the lock screen do.
  it("Keluar on the 'Coba lagi' page asks first while a sale of this user is in doubt; without one it signs out at once", async () => {
    const a = await palsuMasuk(KASIR);
    a.putus = true;
    const ragu = { aksi: "simpan_nota" as const, toko: CV, tokos: [CV], kunci: kunciBaru(), muatan: { versi: 1 }, baris: 1, total: 95_000, waktu: SEKARANG.toISOString() };
    catatRagu("uid-kasir-1", ragu);
    buka(a, "/kasir");
    await screen.findByRole("button", { name: "Coba lagi" });
    fireEvent.click(screen.getByRole("button", { name: "Keluar" }));
    expect(layar()).toContain(PESAN_KELUAR_RAGU);
    expect(a.penggunaKini()).toBe("uid-kasir-1");
    expect(screen.queryByRole("button", { name: "Keluar" })).toBeNull();
    expect(screen.getByRole("button", { name: "Coba lagi" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Batal" }));
    expect(layar()).not.toContain(PESAN_KELUAR_RAGU);
    fireEvent.click(screen.getByRole("button", { name: "Keluar" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Keluar saja" })); });
    expect(await screen.findByRole("form", { name: "Masuk" })).toBeTruthy();
    expect(a.penggunaKini()).toBeNull();
    expect(daftarRagu("uid-kasir-1").map((r) => r.kunci)).toEqual([ragu.kunci]);
    // the next user has no sale in doubt: no question, and the question of the user before is not shown to them
    a.putus = false;                                    // signing in needs the connection; it goes again right after
    await act(async () => { await a.masuk(PEMILIK, "sandi123"); a.putus = true; });
    await screen.findByRole("button", { name: "Coba lagi" });
    expect(layar()).not.toContain(PESAN_KELUAR_RAGU);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Keluar" })); });
    expect(await screen.findByRole("form", { name: "Masuk" })).toBeTruthy();
  });

  it("does not show the error of the user before to the next user", async () => {
    const a = await palsuMasuk(PEMILIK);
    const t = tahanSaya(a, [2], [1]);
    buka(a, "/kasir");
    await screen.findByText("Galat pengguna lama");
    await ganti(a, KASIR);
    await t.tertahan(2);
    expect(layar()).not.toContain("Galat pengguna lama");
    expect(screen.getByText("Memuat…")).toBeTruthy();
    await t.lepas(2);
    await waitFor(() => expect(rangka()).toContain("Sari Kasir"));
  });
});

it("the same user reported again (no change of user) keeps the page, also when that SiapaSaya fails", async () => {
  const a = await palsuMasuk(PEMILIK);
  buka(a, "/barang");
  const kepala = await screen.findByText("Modal terakhir");
  await act(async () => { await a.masuk(PEMILIK, "sandi123"); a.putus = true; });
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
  a.putus = false;
  expect(kepala.isConnected).toBe(true);
  expect(rangka()).toContain("Pemilik Contoh");
});
