import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2 } from "./bantu.ts";

const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

/**
 * A sale whose outcome is unknown must not be editable: the cart is what was sent, and "Periksa nota ini" must read the store the
 * key was sent to (not the store of a cart that was edited meanwhile), or the same sale is entered and saved a second time.
 */

/** `mendarat`: the send is written before the answer is lost; otherwise the send never reaches the database. */
async function siap(mendarat: boolean) {
  const u = userEvent.setup();
  const a = new AdapterPalsu({ sekarang: () => FEB });
  await a.masuk("kasir@contoh.test", "sandi123");
  for (const t of [CV, TOKO2]) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  const asli = a.aksiSekali.bind(a);
  const keadaan = { putus: true, kunci: "" };
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
    if (ak === "simpan_nota" && keadaan.putus) {
      keadaan.kunci = kunci;
      if (mendarat) await asli(ak, toko, kunci, muatan);   // written, then the answer is lost
      throw new GalatTransport("Failed to fetch");
    }
    return asli(ak, toko, kunci, muatan);
  });
  render(<MemoryRouter initialEntries={["/kasir"]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
  const tambah = async (teks: string, nama: RegExp) => {
    const cari = await screen.findByRole("textbox", { name: "Cari barang" });
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await u.clear(cari);
    await u.type(cari, teks);
    await screen.findByRole("option", { name: nama });
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang").length).toBeGreaterThan(0));
  };
  const simpanHilang = async () => {
    await u.click(screen.getByRole("button", { name: "Simpan (F9)" }));
    await screen.findByText(/Hasil simpan belum diketahui/, {}, { timeout: 25_000 });
  };
  return { u, a, keadaan, tambah, simpanHilang };
}

const mati = (el: HTMLElement) => (el as HTMLInputElement | HTMLButtonElement).matches(":disabled");

it("a store-2 sale whose answer was lost after the write: the cart is locked; even if the line is removed anyway, Periksa reads store 2 and finds the one nota", async () => {
  const { u, a, keadaan, tambah, simpanHilang } = await siap(true);
  await tambah("CAT-0005", /Cat Tembok/);
  await simpanHilang();
  expect(await a.notaByKunci(TOKO2, keadaan.kunci)).toHaveLength(1);

  // the lines cannot be changed while the outcome is unknown
  expect(mati(screen.getByRole("button", { name: "Hapus baris 1" }))).toBe(true);
  expect(mati(screen.getByRole("button", { name: "Kosongkan" }))).toBe(true);
  // Simpan (same key) and Periksa stay usable
  expect(mati(screen.getByRole("button", { name: "Simpan (F9)" }))).toBe(false);
  expect(mati(screen.getByRole("button", { name: "Periksa nota ini" }))).toBe(false);

  // defence in depth: should the cart still change (here the lock is lifted by hand in the DOM), Periksa reads the store the key was sent to
  const kunci = screen.getByRole("button", { name: "Hapus baris 1" }).closest("fieldset");
  expect(kunci).not.toBeNull();
  kunci!.removeAttribute("disabled");
  keadaan.putus = false;
  await u.click(screen.getByRole("button", { name: "Hapus baris 1" }));
  await waitFor(() => expect(screen.queryAllByTestId("baris-keranjang")).toHaveLength(0));
  await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
  await waitFor(() => expect(screen.queryByText(/Nota belum tersimpan/)).toBeNull());
  await screen.findByTestId("nomor-nota", {}, { timeout: 10_000 });   // the print view of the nota that was found

  expect(await a.notaByKunci(TOKO2, keadaan.kunci)).toHaveLength(1);
  expect(await a.notaByKunci(CV, keadaan.kunci)).toEqual([]);
  expect(await a.riwayatHariIni(TOKO2, 50, 0)).toHaveLength(1);
  expect(await a.riwayatHariIni(CV, 50, 0)).toHaveLength(0);
}, 60_000);

it("answer lost: the quantity, unit, price, payment and customer cannot be changed and no item can be added", async () => {
  const { u, tambah, simpanHilang } = await siap(true);
  await tambah("CAT-0005", /Cat Tembok/);
  await simpanHilang();
  expect(mati(screen.getByLabelText("Qty baris 1"))).toBe(true);
  expect(mati(screen.getByLabelText("Satuan baris 1"))).toBe(true);
  expect(mati(screen.getByRole("button", { name: "Hapus baris 1" }))).toBe(true);
  expect(mati(screen.getByRole("textbox", { name: "Cari barang" }))).toBe(true);
  expect(mati(screen.getByLabelText("Uang diterima"))).toBe(true);
  expect(mati(screen.getByRole("button", { name: "Transfer" }))).toBe(true);
  expect(mati(screen.getByLabelText("Catatan nota"))).toBe(true);
  // typing into a locked quantity box changes nothing
  await u.type(screen.getByLabelText("Qty baris 1"), "5");
  expect((screen.getByLabelText("Qty baris 1") as HTMLInputElement).value).toBe("1");
  expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);
});

it("answer lost before the write: Periksa says not saved, the cart is editable again, and one Simpan gives exactly one nota", async () => {
  const { u, a, keadaan, tambah, simpanHilang } = await siap(false);
  await tambah("CAT-0005", /Cat Tembok/);
  await simpanHilang();
  expect(mati(screen.getByLabelText("Qty baris 1"))).toBe(true);

  await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
  await screen.findByText(/Nota belum tersimpan/);
  expect(await a.notaByKunci(TOKO2, keadaan.kunci)).toEqual([]);
  // settled as not saved: nothing is locked any more
  expect(mati(screen.getByLabelText("Qty baris 1"))).toBe(false);
  expect(mati(screen.getByRole("button", { name: "Hapus baris 1" }))).toBe(false);
  expect(mati(screen.getByRole("button", { name: "Kosongkan" }))).toBe(false);
  expect(mati(screen.getByRole("textbox", { name: "Cari barang" }))).toBe(false);

  keadaan.putus = false;
  await u.click(screen.getByRole("button", { name: "Simpan (F9)" }));
  await screen.findByTestId("nomor-nota", {}, { timeout: 10_000 });
  expect(await a.notaByKunci(TOKO2, keadaan.kunci)).toHaveLength(1);
  expect(await a.riwayatHariIni(TOKO2, 50, 0)).toHaveLength(1);
  expect(await a.riwayatHariIni(CV, 50, 0)).toHaveLength(0);
}, 60_000);
