// [rev 3.56] Helpers for the tests of a second press around the answer (tekan-*.test.tsx): an impatient user who presses a button again at
// every microtask, macrotask and DOM change, from the first press until the screen has moved on and a little longer.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { expect } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { SEKARANG } from "./bantu.ts";

export type U = ReturnType<typeof userEvent.setup>;
/** The app on `jalur`, signed in as `email` at the till's PC; `sebelum` prepares the store. */
export async function siapLayar(email: string, jalur: string, sebelum?: (a: AdapterPalsu) => unknown, sekarang = SEKARANG) {
  const a = new AdapterPalsu({ sekarang: () => sekarang });
  await a.masuk(email, "sandi123");
  localStorage.setItem("pos:perangkat", "PC kasir");
  await sebelum?.(a);
  render(<MemoryRouter initialEntries={[jalur]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
  return { a, u: userEvent.setup() };
}
/** To another screen by the menu. */
export async function ke(u: U, nama: string) {
  await u.click(within(screen.getByRole("navigation")).getByRole("link", { name: nama }));
  await screen.findByRole("heading", { name: nama });
}
/** The approval dialog filled in up to the owner's PIN: only "Setujui" is left to press. */
export async function isiPersetujuan(u: U, alasanBila = "Contoh alasan") {
  const d = await screen.findByRole("dialog", { name: "Persetujuan" });
  const alasan = within(d).getByLabelText("Alasan") as HTMLInputElement;
  if (!alasan.value) await u.type(alasan, alasanBila);
  await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
  const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
  await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
  await u.selectOptions(pilih, "uid-pemilik-1");
  await u.type(within(d).getByLabelText("PIN penyetuju"), "222222");
}
/**
 * A refusal that lands after the screen was left: `kirim` sends `aksi`, the user goes to `lain`, the database refuses with `kode` (its shape as the
 * real one), the user comes back with `kembali`. It is told once, with `teks` (`kode`: the screen has words of its own instead of the code); coming back a second time shows nothing.
 */
export async function tolakSetelahPergi(a: AdapterPalsu, aksi: string, o: { kirim: () => Promise<unknown>; pergi: () => Promise<unknown>; kembali: () => Promise<unknown>; teks: string; kode?: string }) {
  const asli = a.aksiSekali;
  let lepas!: () => void;
  let mulai = 0;
  const t = new Promise<void>((r) => { lepas = r; });
  a.aksiSekali = (async (ak, toko, kunci, m) => {
    if (ak !== aksi) return asli.call(a, ak, toko, kunci, m);
    mulai++;
    await t;
    return { ok: false, kode: "PERSETUJUAN_KEDALUWARSA", pesan: "", data: null, rincian: null, peringatan: [], ulangan: false, ref_galat: null };
  }) as AdapterPalsu["aksiSekali"];
  await o.kirim();
  await waitFor(() => expect(mulai).toBe(1));
  await o.pergi();
  await act(async () => { lepas(); await new Promise((r) => setTimeout(r, 20)); });
  expect(teksAlert()).toEqual([]);
  a.aksiSekali = asli;
  await o.kembali();
  await waitFor(() => expect(teksAlert().join("|")).toContain(o.kode ?? "Kode: PERSETUJUAN_KEDALUWARSA"));
  expect(teksAlert().join("|")).toContain(o.teks);
  expect(simpananNiat()).toEqual([]);
  await o.pergi();
  await o.kembali();
  await new Promise((r) => setTimeout(r, 30));
  expect(teksAlert()).toEqual([]);
  expect(mulai).toBe(1);
}

export const teksTombol = (b: Element) => b.getAttribute("aria-label") ?? (b.textContent ?? "").trim();
/** The buttons on screen named `nama` (inside `dalam`, a selector) that a press reaches now. */
const hidup = (nama: string, dalam = "") => [...document.querySelectorAll<HTMLButtonElement>(`${dalam} button`)].filter((b) => teksTombol(b) === nama && !b.matches(":disabled"));
/**
 * Presses `nama` once, then again whenever such a button can be pressed: in the tick of the answer, a microtask later, at every change of the
 * screen, and for 12 macrotasks after `usai()` became true. Returns the number of presses.
 */
export async function tekanTerus(nama: string, usai: () => boolean, dalam = ""): Promise<number> {
  let tekanan = 0;
  let berhenti = false;
  // (a screen that takes every press must fail the test, not hang it)
  const tekan = () => { if (!berhenti) for (const b of hidup(nama, dalam)) if (tekanan < 300) { tekanan++; b.click(); } };
  await waitFor(() => expect(hidup(nama, dalam).length, `tombol ${nama}`).toBeGreaterThan(0));
  const pengamat = new MutationObserver(tekan);
  pengamat.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
  try {
    tekan();
    const batas = performance.now() + 15_000;
    let ekor = 12;
    while (ekor > 0 && performance.now() < batas) {
      for (let i = 0; i < 20; i++) { await Promise.resolve(); tekan(); }
      await new Promise((r) => setTimeout(r, 0));
      tekan();
      if (usai()) ekor--;
    }
  } finally { berhenti = true; pengamat.disconnect(); }
  await waitFor(() => expect(usai()).toBe(true));
  return tekanan;
}

/**
 * Presses `nama` once, and a second time at one exact moment: `k` microtasks after the database's ok answer to `aksi` was handed over (a press
 * later than all of them finds the screen drawn again). Then waits for `usai()`.
 */
export async function tekanLagiSaat(a: AdapterPalsu, aksi: string, nama: string, k: number, usai: () => boolean): Promise<void> {
  const asli = a.aksiSekali;
  let kedua: Promise<void> | null = null;
  a.aksiSekali = (async (ak, toko, kunci, m) => {
    const j = await asli.call(a, ak, toko, kunci, m);
    if (ak === aksi && j.ok && !kedua) kedua = (async () => { for (let i = 0; i < k; i++) await Promise.resolve(); for (const b of hidup(nama)) b.click(); })();
    return j;
  }) as AdapterPalsu["aksiSekali"];
  try {
    await waitFor(() => expect(hidup(nama).length, `tombol ${nama}`).toBeGreaterThan(0));
    for (const b of hidup(nama)) b.click();
    await waitFor(() => expect(kedua).not.toBeNull());
    await kedua;
    await waitFor(() => expect(usai()).toBe(true));
    await new Promise((r) => setTimeout(r, 5));   // a second request that went out has its answer too
  } finally { a.aksiSekali = asli; }
}

/** The moments (in microtasks after the ok) that cover the gap: the same tick, before the screen's own code runs, after it, and after the drawing. */
export const SAAT = [0, 1, 6, 7, 8, 9, 10, 12, 16, 24] as const;

export const kiriman = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
/** [requests sent, different request keys] of an action. */
export const hitung = (a: AdapterPalsu, aksi: string): [number, number] => [kiriman(a, aksi).length, new Set(kiriman(a, aksi).map((l) => l.kunci)).size];
/** The sends of `aksi` wait for `lepas` before they reach the database. */
export function tahanKirim(a: AdapterPalsu, aksi: string) {
  const asli = a.aksiSekali.bind(a);
  const k = { lepas: () => undefined as void, mulai: 0 };
  const t = new Promise<void>((r) => { k.lepas = r; });
  a.aksiSekali = async (ak, toko, kunci, m) => {
    if (ak === aksi) { k.mulai++; await t; }
    return asli(ak, toko, kunci, m);
  };
  return k;
}
/** While `putus`: the sends of `aksi` reach the database and their answers are lost. */
export function hilangkanJawaban(a: AdapterPalsu, aksi: string) {
  const asli = a.aksiSekali.bind(a);
  const k = { putus: true };
  a.aksiSekali = async (ak, toko, kunci, m) => {
    const j = await asli(ak, toko, kunci, m);
    if (ak === aksi && k.putus) throw new GalatTransport("Failed to fetch");
    return j;
  };
  return k;
}
export const teksAlert = () => [...document.querySelectorAll('[role="alert"]')].map((x) => (x.textContent ?? "").replace(/\u00a0/g, " "));
/** What is kept in this tab for the intents of the screens (nothing must be left once a result was shown). */
export const simpananNiat = () => Object.keys(sessionStorage).filter((k) => k.startsWith("niat:"));
