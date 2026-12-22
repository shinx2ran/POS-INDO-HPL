// Shared pieces of the tests of the till's "Proyek" and "Tukang" ([rev 3.54], PLAN.md R2): a signed-in fake backend, the screen, a cart.
// Every name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { expect, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { lupakanBayaran } from "../src/data/kabar-komisi.ts";
import { KUNCI_LAYAR, simpanTerkunci } from "../src/data/kunciLayar.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV } from "./bantu.ts";

export type U = ReturnType<typeof userEvent.setup>;
export type M = Record<string, unknown>;
export const FEB = new Date("2027-02-02T03:00:00Z");   // 10:00 WIB; both stores sell
export const ANDI = "0c0f0000-0000-4000-8000-c00000000001";      // "Pak Andi Tukang": tier tukang in CV, a NIK, a regular commission recipient
export const INTERIOR = "0c0f0000-0000-4000-8000-c00000000002";  // "CV Contoh Interior": a business
export const UJANG = "0c0f0000-0000-4000-8000-c00000000003";     // "Bang Ujang Tukang": no NIK
export const PROYEK_NAMA = "Rumah Contoh Adib";
export const NIK = "3201234567890123";

export async function siap(email = "kasir@contoh.test", toko: string[] = [CV]) {
  lupakanBayaran();
  // the database's clock goes with the test's: vi.setSystemTime moves both
  const a = new AdapterPalsu({ sekarang: () => (vi.isFakeTimers() ? new Date() : FEB) });
  await a.masuk(email, "sandi123");
  for (const t of toko) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
export function pasang(a: AdapterPalsu, awal: string | { pathname: string; state: unknown } = "/kasir") {
  return render(
    <MemoryRouter initialEntries={[awal]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
export const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
type Orang = { id: string; nama: string; kode: string; syarat: Record<string, unknown>; jenisIdentitas: string | null; nomorIdentitas: string | null; terimaKomisi: boolean; orangBadan: string; aktif: boolean };
export const dalam = (a: AdapterPalsu) => a as unknown as { pelanggan: Orang[]; barang: { kode: string; satuan: { harga: Record<string, number> }[] }[] };
export const orang = (a: AdapterPalsu, id: string) => dalam(a).pelanggan.find((x) => x.id === id)!;
/** Pak Andi without NIK or NPWP (then not a regular recipient either: the database refuses the mark without a number). */
export const tanpaNik = (a: AdapterPalsu) => Object.assign(orang(a, ANDI), { jenisIdentitas: null, nomorIdentitas: null, terimaKomisi: false });
export async function proyekDi(a: AdapterPalsu, ekstra: M = {}) {
  const j = await a.aksiSekali("simpan_proyek", CV, kunciBaru(), { versi: 1, proyek: { nama: PROYEK_NAMA, tukang_id: ANDI, ...ekstra } });
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return (j.data as { proyek: { id: string } }).proyek.id;
}
export async function hpl(u: U, baris = 1) {
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  await u.clear(cari);
  await u.type(cari, "HPL-0001");
  await screen.findByRole("option", { name: /HPL Putih/ });
  await u.keyboard("{Enter}");
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(baris));
}
export const keranjang = () => screen.getByRole("region", { name: "Keranjang" });
export const proses = (u: U) => u.click(screen.getByRole("button", { name: "Proses (F9)" }));
/** "Tukang" (or "Ganti tukang") -> the person by his name -> the dialog closes. */
export async function pilihTukang(u: U, nama = "Pak Andi Tukang") {
  await u.click(screen.getByRole("button", { name: /^(Ganti t|T)ukang$/ }));
  const d = await screen.findByRole("dialog", { name: "Pilih tukang" });
  await u.click(await within(d).findByRole("button", { name: new RegExp(`^${nama}`) }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Pilih tukang" })).toBeNull());
  await waitFor(() => expect(screen.getByTestId("komisi-untuk").textContent).toBe(nama));
}
export async function pilihProyek(u: U) {
  await u.click(screen.getByRole("button", { name: /^(Ganti p|P)royek$/ }));
  const d = await screen.findByRole("dialog", { name: "Pilih proyek" });
  await u.click(await within(d).findByRole("button", { name: new RegExp(PROYEK_NAMA) }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Pilih proyek" })).toBeNull());
}
/** Every `aksi` arrives at the backend at once, but its answer is held until `lepas()`. */
export function tahanAksi(a: AdapterPalsu, aksi: string) {
  const asli = a.aksiSekali.bind(a);
  let lepas = () => {};
  const gerbang = new Promise<void>((r) => { lepas = r; });
  vi.spyOn(a, "aksiSekali").mockImplementation(async (...x) => {
    const j = await asli(...x);
    if (x[0] === aksi) await gerbang;
    return j;
  });
  return { lepas: () => lepas() };
}
export const panel = () => screen.findByRole("region", { name: "Untuk tukang" });
/** The screen lock comes down (as another tab's lock does). */
export function kunciLayar(uid = "uid-kasir-1") {
  simpanTerkunci(uid);
  window.dispatchEvent(new StorageEvent("storage", { key: KUNCI_LAYAR, newValue: uid }));
}
/** What a buyer may never read on the till before "Lihat" or "Buka": the word and the figures of one sheet sold (7.000, 6.306, 158, 6.148). */
export const RAHASIA = /komisi|7\.000|6\.306|6\.148|\b158\b/i;
