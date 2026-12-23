// The browser asks before Kasir is refreshed or closed while a sale is unfinished (komponen/useJagaTutup.ts): a listener on
// `beforeunload` only while the cart holds a line or a save's answer is not known, and none otherwise. Every name and number is invented.
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { useJagaTutup } from "../src/komponen/useJagaTutup.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2 } from "./bantu.ts";

const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell

/** The `beforeunload` listeners on the window now. */
let penjaga: unknown[] = [];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: FEB });
  penjaga = [];
  const pasangAsli = window.addEventListener.bind(window);
  const lepasAsli = window.removeEventListener.bind(window);
  vi.spyOn(window, "addEventListener").mockImplementation((jenis: string, f: EventListenerOrEventListenerObject, o?: boolean | AddEventListenerOptions) => {
    if (jenis === "beforeunload") penjaga.push(f);
    pasangAsli(jenis, f, o);
  });
  vi.spyOn(window, "removeEventListener").mockImplementation((jenis: string, f: EventListenerOrEventListenerObject, o?: boolean | EventListenerOptions) => {
    if (jenis === "beforeunload") penjaga = penjaga.filter((x) => x !== f);
    lepasAsli(jenis, f, o);
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

/** What a refresh or a close does: true when the page asks the browser to confirm (preventDefault on the event). */
const browserBertanya = (): boolean => {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};
const dijaga = () => { expect(penjaga).toHaveLength(1); expect(browserBertanya()).toBe(true); };
const bebas = () => { expect(penjaga).toHaveLength(0); expect(browserBertanya()).toBe(false); };

async function siap() {
  const u = userEvent.setup();
  const a = new AdapterPalsu({ sekarang: () => FEB });
  await a.masuk("kasir@contoh.test", "sandi123");
  for (const t of [CV, TOKO2]) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  const asli = a.aksiSekali.bind(a);
  /** simpan_nota: `tahan` keeps the answer back until it resolves; `putus` loses the answer after the sale was written */
  const kirim: { tahan: Promise<void> | null; putus: boolean } = { tahan: null, putus: false };
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
    const j = await asli(ak, toko, kunci, muatan);
    if (ak !== "simpan_nota") return j;
    if (kirim.tahan) await kirim.tahan;
    if (kirim.putus) throw new GalatTransport("Failed to fetch");
    return j;
  });
  const layar = render(<MemoryRouter initialEntries={["/kasir"]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  const tambah = async () => {
    await u.type(cari, "CAT-0005");
    await screen.findByRole("option", { name: /Cat Tembok/ });
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
  };
  const proses = () => u.click(screen.getByRole("button", { name: "Proses (F9)" }));
  /** Takes the line out although the cart is locked (the lock is lifted by hand in the DOM): only the unknown save is left to guard. */
  const paksaHapusBaris = async () => {
    const hapus = screen.getByRole("button", { name: "Hapus baris 1" });
    hapus.closest("fieldset")!.removeAttribute("disabled");
    await u.click(hapus);
    await waitFor(() => expect(screen.queryAllByTestId("baris-keranjang")).toHaveLength(0));
  };
  return { u, a, kirim, layar, tambah, proses, paksaHapusBaris };
}

it("an empty cart has no handler; the first line adds one; Kosongkan and removing the last line take it away", async () => {
  const { u, tambah } = await siap();
  bebas();
  await tambah();
  dijaga();
  await u.click(screen.getByRole("button", { name: "Kosongkan" }));
  await waitFor(() => expect(screen.queryAllByTestId("baris-keranjang")).toHaveLength(0));
  bebas();
  await tambah();
  dijaga();
  await u.click(screen.getByRole("button", { name: "Hapus baris 1" }));
  await waitFor(() => expect(screen.queryAllByTestId("baris-keranjang")).toHaveLength(0));
  bebas();
}, 40_000);

it("a save on its way: the handler stays until the answer is in, even without a line; the saved sale takes it away", async () => {
  const { a, kirim, tambah, proses, paksaHapusBaris } = await siap();
  let lepas = () => {};
  kirim.tahan = new Promise<void>((r) => { lepas = r; });
  await tambah();
  await proses();
  await screen.findByRole("button", { name: "Memproses…" });
  dijaga();
  await paksaHapusBaris();
  dijaga();
  lepas();
  await screen.findByTestId("nomor-nota", {}, { timeout: 10_000 });
  bebas();
  expect(await a.riwayatHariIni(TOKO2, 50, 0)).toHaveLength(1);
}, 40_000);

it("the answer was lost: the handler stays until Periksa has found the nota, even without a line", async () => {
  const { u, a, kirim, tambah, proses, paksaHapusBaris } = await siap();
  kirim.putus = true;
  await tambah();
  await proses();
  await screen.findByText(/Hasil simpan belum diketahui/, {}, { timeout: 25_000 });
  dijaga();
  await paksaHapusBaris();
  dijaga();
  await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
  await screen.findByTestId("nomor-nota", {}, { timeout: 10_000 });
  bebas();
  expect(await a.riwayatHariIni(TOKO2, 50, 0)).toHaveLength(1);
}, 60_000);

it("another page of the app: the kept cart is still guarded; the page unmounted: the handler is gone", async () => {
  const { u, layar, tambah } = await siap();
  await tambah();
  await u.click(screen.getByRole("link", { name: "Riwayat" }));
  await screen.findByRole("heading", { name: /Riwayat/ });
  dijaga();
  layar.unmount();
  bebas();
}, 40_000);

it("two users of the hook at once (the kept Kasir and another page): either one going off leaves the other's guard", () => {
  const Pemakai = ({ jaga }: { jaga: boolean }) => { useJagaTutup(jaga); return null; };
  const dua = (a: boolean, b: boolean) => <><Pemakai jaga={a} /><Pemakai jaga={b} /></>;
  const layar = render(dua(true, false));   // a line in the cart
  dijaga();
  layar.rerender(dua(true, true));          // the other page guards too
  expect(browserBertanya()).toBe(true);
  layar.rerender(dua(true, false));         // the other page is done, the cart is still there
  dijaga();
  layar.rerender(dua(true, true));
  layar.rerender(dua(false, true));         // the cart is emptied while the other page still guards
  dijaga();
  layar.rerender(dua(false, false));
  bebas();
});
