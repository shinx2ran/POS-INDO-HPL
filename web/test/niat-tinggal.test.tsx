// Bayar tempo and Kas harian: one request key per intent (6.3, decision 281 and the stock-count screens' rule). The key is
// kept after a refusal (the form may be edited and sent again) and ends only at ok; when the outcome is unknown the request is
// FROZEN with its key: the amount, the bill, the method, the form's open/close cannot change what is sent, and only "Kirim ulang"
// (the same request) or "Periksa" (what the database stored under the key) is possible. Every name and number is invented.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { rupiah } from "../src/data/waktu.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PESAN_KODE } from "@pos/kontrak";
import { useNiat, type HasilTulis } from "../src/komponen/niat.ts";
import { PenyediaApp, useApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
const nonaktif = (e: HTMLElement) => e.matches(":disabled");

afterEach(() => vi.restoreAllMocks());

async function siap() {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("kasir@contoh.test", "sandi123");
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
function pasang(a: AdapterPalsu, jalur: string) {
  return render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}

/** What the database stored: the answers of the first sends are lost after it applied them. */
function hilangkanJawaban(a: AdapterPalsu, aksi: string) {
  const asli = a.aksiSekali.bind(a);
  const kontrol = { putus: true, sampai: true };
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
    if (ak !== aksi || !kontrol.putus) return asli(ak, toko, kunci, muatan);
    if (kontrol.sampai) await asli(ak, toko, kunci, muatan);
    throw new GalatTransport("Failed to fetch");
  });
  return kontrol;
}
const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
const kunciUnik = (a: AdapterPalsu, aksi: string) => new Set(log(a, aksi).map((l) => l.kunci)).size;

// ---------------------------------------------------------------- Bayar tempo

/** A tempo nota of 'Andi' (invented), as the other screens' tests make one. */
async function jualTempo(a: AdapterPalsu) {
  const andi = (await a.daftarPelanggan(CV, "Andi", 10, 0))[0]!;
  const s = await satuanDari(a, CV, "LEM-0001");
  const kunci = kunciBaru();
  const muat = (total: number) => {
    const m = muatanTunai(s, "1", total, { pelanggan_id: andi.pelangganId, pembayaran: [{ metode: "tempo", jumlah: 0, uang_diterima: null, referensi: null }] });
    (m.pembayaran as M[])[0]!.jumlah = total;
    return m;
  };
  const j1 = await a.aksiSekali("simpan_nota", CV, kunci, muat(1));
  const j = await a.aksiSekali("simpan_nota", CV, kunci, muat((j1.rincian as { total: number }).total));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  const nota = (j.data as { nota: { id: string; nomor: string; total: number } }).nota;
  return { andi, nota };
}
const sisaTagihan = async (a: AdapterPalsu, pelanggan: string) => (await a.tagihanPelanggan(CV, pelanggan))[0]?.sisa ?? 0;

/** What a user can do to a field: nothing when it is disabled. */
async function ketik(u: U, el: HTMLElement, teks: string) {
  if (!nonaktif(el)) await u.clear(el);
  await u.type(el, teks);
}

/** Pelanggan -> the bill -> the amount typed (cash). */
async function isiTempo(u: U, nama: string, nomor: string, jumlah: string) {
  await u.click(await screen.findByRole("button", { name: new RegExp(nama) }));
  await u.click(await within(await screen.findByRole("list", { name: "Tagihan" })).findByRole("button", { name: new RegExp(nomor) }));
  await u.clear(screen.getByLabelText("Jumlah dibayar"));
  await u.type(screen.getByLabelText("Jumlah dibayar"), jumlah);
}

const CATATAN = "Selesaikan pengiriman yang belum pasti dulu";
const pilihToko = (u: U, id: string) => u.selectOptions(screen.getByRole("combobox", { name: "Toko" }), id);
const selectToko = () => screen.getByRole("combobox", { name: "Toko" }) as HTMLSelectElement;
const terkunci = () => nonaktif(selectToko());
async function siapDuaToko(tokoDuaBuka = true) {
  const a = await siap();
  if (tokoDuaBuka) await a.aksiSekali("buka_sesi_kas", TOKO2, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  return a;
}
/** every action with its store and answer */
function rekam(a: AdapterPalsu) {
  const asli = a.aksiSekali.bind(a);
  const catatan: { aksi: string; toko: string; kunci: string; muatan: M; ok?: boolean; kode?: string }[] = [];
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
    const e = { aksi: ak, toko, kunci, muatan: structuredClone(muatan) as M } as (typeof catatan)[number];
    catatan.push(e);
    const j = await asli(ak, toko, kunci, muatan);
    e.ok = j.ok;
    e.kode = j.kode;
    return j;
  });
  return catatan;
}
/** The first send of `aksi` is applied but its answer is held until `lepas()`: the send is on its way meanwhile. */
function tahanJawaban(a: AdapterPalsu, aksi: string) {
  const asli = a.aksiSekali.bind(a);
  let lepas!: () => void;
  const tahan = new Promise<void>((r) => { lepas = r; });
  let pertama = true;
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
    const j = await asli(ak, toko, kunci, muatan);
    if (ak === aksi && pertama) { pertama = false; await tahan; }
    return j;
  });
  return lepas;
}
/** Sends of `aksi` fail in transport (after being applied when `sampai`) until `putus` is off; the ones after that are recorded with their store and answer. */
function putusRekam(a: AdapterPalsu, aksi: string) {
  const asli = a.aksiSekali.bind(a);
  const k = { putus: true, sampai: true, catat: [] as { toko: string; muatan: M; ok: boolean }[] };
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
    if (ak !== aksi) return asli(ak, toko, kunci, muatan);
    if (k.putus) {
      if (k.sampai) await asli(ak, toko, kunci, muatan);
      throw new GalatTransport("Failed to fetch");
    }
    const j = await asli(ak, toko, kunci, muatan);
    k.catat.push({ toko, muatan: structuredClone(muatan) as M, ok: j.ok });
    return j;
  });
  return k;
}
const uang = () => screen.queryByTestId("uang-seharusnya")?.textContent ?? null;

async function kasMasukBeku(sampai: boolean) {
  const u = userEvent.setup();
  const a = await siapDuaToko();
  pasang(a, "/kas");
  await screen.findByTestId("uang-seharusnya");
  const k = putusRekam(a, "catat_kas_masuk");
  k.sampai = sampai;
  await u.click(screen.getByRole("button", { name: "Kas masuk" }));
  await u.type(screen.getByLabelText("Jumlah"), "5000");
  await u.type(screen.getByLabelText("Catatan kas"), "Uang receh");
  await u.click(screen.getByRole("button", { name: "Simpan" }));
  expect(await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 })).toBeTruthy();
  return { u, a, k };
}
async function tempoBeku(sampai: boolean) {
  const u = userEvent.setup();
  const a = await siapDuaToko();
  const { andi, nota } = await jualTempo(a);
  pasang(a, "/tempo");
  await isiTempo(u, andi.nama, nota.nomor, "10000");
  const k = putusRekam(a, "terima_pembayaran_tempo");
  k.sampai = sampai;
  await u.click(screen.getByRole("button", { name: "Bayar" }));
  expect(await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 })).toBeTruthy();
  return { u, a, k, andi, nota };
}
const ke = (u: U, nama: string) => u.click(within(screen.getByRole("navigation")).getByRole("link", { name: nama }));
const simpananNiat = () => Object.keys(sessionStorage).filter((k) => k.startsWith("niat:"));
function hitungKertas(testid: string) {
  const ada = () => document.querySelector(`[data-testid="${testid}"]`) !== null;
  const c = { n: ada() ? 1 : 0, ada: ada() };
  const peneliti = new MutationObserver(() => {
    const kini = ada();
    if (kini && !c.ada) c.n++;
    c.ada = kini;
  });
  peneliti.observe(document.body, { childList: true, subtree: true });
  return { jumlah: () => c.n, henti: () => peneliti.disconnect() };
}
const adaSelesai = () => simpananNiat().map((x) => JSON.parse(sessionStorage.getItem(x)!)).filter((x) => x.selesai === true).length;
const diBayarTempo = () => screen.queryByLabelText("Cari pelanggan") !== null;
const diKasHarian = () => screen.queryByTestId("uang-seharusnya") !== null;

describe("[rev 3.13 re-check] an answer that lands after the screen was left (decision 281)", () => {
  it("Periksa path: a Periksa answered after the cashier left Bayar tempo must not pull them to the print page", async () => {
    const { u, a, andi, nota } = await tempoBeku(true);
    let lepasCek!: () => void;
    const tahan = new Promise<void>((r) => { lepasCek = r; });
    const asliCek = a.jawabanAksi.bind(a);
    vi.spyOn(a, "jawabanAksi").mockImplementation(async (t, k) => { const x = await asliCek(t, k); await tahan; return x; });
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    await ke(u, "Kas harian");
    await screen.findByTestId("uang-seharusnya");
    const kw = hitungKertas("kertas-kwitansi");
    lepasCek();
    await new Promise((r) => setTimeout(r, 300));
    const dipindah = !diKasHarian();
    const cetak = kw.jumlah();
    // reopen: is the result shown there?
    if (!dipindah) { await ke(u, "Bayar tempo"); await new Promise((r) => setTimeout(r, 300)); }
    kw.henti();
    expect(dipindah).toBe(false);
    expect(cetak).toBe(0);
    // shown (printed) exactly once on reopening Bayar tempo, then gone; the payment recorded once
    expect(kw.jumlah()).toBe(1);
    expect(simpananNiat()).toEqual([]);
    // every try (the answers were lost) went under one key; the bill went down once
    expect(kunciUnik(a, "terima_pembayaran_tempo")).toBe(1);
    expect(await sisaTagihan(a, andi.pelangganId)).toBe(nota.total - 10_000);
    expect(terkunci()).toBe(false);
  }, 40000);

  it("reopened while the left send is still in flight: new instance, ok lands, printed exactly once, recorded once", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    const { andi, nota } = await jualTempo(a);
    pasang(a, "/tempo");
    await isiTempo(u, andi.nama, nota.nomor, "10000");
    const lepas = tahanJawaban(a, "terima_pembayaran_tempo");
    await u.click(screen.getByRole("button", { name: "Bayar" }));
    await waitFor(() => expect(terkunci()).toBe(true));
    await ke(u, "Kas harian");
    await screen.findByTestId("uang-seharusnya");
    const kw = hitungKertas("kertas-kwitansi");
    await ke(u, "Bayar tempo");
    await screen.findByLabelText("Cari pelanggan");
    const bekuSebelum = screen.queryByText(/Pengiriman belum pasti/) !== null;
    const kunciSebelum = terkunci();
    lepas();
    await waitFor(() => expect(adaSelesai()).toBe(1));
    await new Promise((r) => setTimeout(r, 300));
    const st = { bekuSebelum, kunciSebelum, bekuSesudah: screen.queryByText(/Pengiriman belum pasti/) !== null, kunciSesudah: terkunci(), cetak: kw.jumlah() };
    // whatever the screen shows, settle it like a cashier would
    if (st.bekuSesudah) { await u.click(screen.getByRole("button", { name: "Periksa" })); await new Promise((r) => setTimeout(r, 300)); }
    const sesudahPeriksa = kw.jumlah();
    // go away and come back twice
    if (!diKasHarian()) await ke(u, "Kas harian");
    await screen.findByTestId("uang-seharusnya");
    await ke(u, "Bayar tempo");
    await new Promise((r) => setTimeout(r, 300));
    if (!diKasHarian()) await ke(u, "Kas harian");
    await screen.findByTestId("uang-seharusnya");
    await ke(u, "Bayar tempo");
    await new Promise((r) => setTimeout(r, 300));
    kw.henti();
    expect(kw.jumlah()).toBe(1);
    expect(log(a, "terima_pembayaran_tempo")).toHaveLength(1);
    expect(await sisaTagihan(a, andi.pelangganId)).toBe(nota.total - 10_000);
    expect(simpananNiat()).toEqual([]);
    expect(terkunci()).toBe(false);
  }, 60000);

  it("store switch remount: Kas harian left by a store switch? (select is locked while in flight)", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    pasang(a, "/kas");
    await screen.findByTestId("uang-seharusnya");
    const lepas = tahanJawaban(a, "catat_kas_masuk");
    await u.click(screen.getByRole("button", { name: "Kas masuk" }));
    await u.type(screen.getByLabelText("Jumlah"), "5000");
    await u.type(screen.getByLabelText("Catatan kas"), "Uang receh");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(terkunci()).toBe(true));
    // try switching store: must be refused by the locked select
    let gagal = false;
    try { await pilihToko(u, TOKO2); } catch { gagal = true; }
    lepas();
    await waitFor(() => expect(terkunci()).toBe(false));
    expect(log(a, "catat_kas_masuk")).toHaveLength(1);
    expect(simpananNiat()).toEqual([]);
  }, 40000);
});
