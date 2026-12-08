// [rev 3.13 re-check] (decision 281) A Periksa (check) that lands after the screen was left: no print or navigation where the cashier is now; the result is shown once when the screen is reopened, and never again once a reopened screen settled it itself. Every name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, muatanTunai, satuanDari } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
afterEach(() => { vi.restoreAllMocks(); sessionStorage.clear(); });
const tunggu = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function siap() {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("kasir@contoh.test", "sandi123");
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
function pasang(a: AdapterPalsu, jalur: string) {
  return render(<MemoryRouter initialEntries={[jalur]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
}
function hilangkan(a: AdapterPalsu, aksi: string) {
  const asli = a.aksiSekali.bind(a);
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
    if (ak !== aksi) return asli(ak, toko, kunci, muatan);
    await asli(ak, toko, kunci, muatan);
    throw new GalatTransport("Failed to fetch");
  });
}
/** the first jawabanAksi call is held until lepas() */
function tahanCekPertama(a: AdapterPalsu) {
  let lepas!: () => void;
  const tahan = new Promise<void>((r) => { lepas = r; });
  const asli = a.jawabanAksi.bind(a);
  let pertama = true;
  vi.spyOn(a, "jawabanAksi").mockImplementation(async (t, k) => {
    const x = await asli(t, k);
    if (pertama) { pertama = false; await tahan; }
    return x;
  });
  return () => lepas();
}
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
  return { andi, nota: (j.data as { nota: { id: string; nomor: string; total: number } }).nota };
}
const ke = (u: U, nama: string) => u.click(within(screen.getByRole("navigation")).getByRole("link", { name: nama }));
const selectToko = () => screen.getByRole("combobox", { name: "Toko" }) as HTMLSelectElement;
const terkunci = () => selectToko().matches(":disabled");
const simpanan = () => Object.keys(sessionStorage).filter((k) => k.startsWith("niat:"));
function hitung(testid: string) {
  const ada = () => document.querySelector(`[data-testid="${testid}"]`) !== null;
  const c = { n: ada() ? 1 : 0, ada: ada() };
  const o = new MutationObserver(() => { const k = ada(); if (k && !c.ada) c.n++; c.ada = k; });
  o.observe(document.body, { childList: true, subtree: true });
  return { n: () => c.n, henti: () => o.disconnect() };
}
const diKas = () => screen.queryByTestId("uang-seharusnya") !== null;
const diTempo = () => screen.queryByLabelText("Cari pelanggan") !== null;
const beku = () => screen.queryByText(/Pengiriman belum pasti/) !== null;

async function tempoBeku() {
  const u = userEvent.setup();
  const a = await siap();
  const { andi, nota } = await jualTempo(a);
  pasang(a, "/tempo");
  await u.click(await screen.findByRole("button", { name: new RegExp(andi.nama) }));
  await u.click(await within(await screen.findByRole("list", { name: "Tagihan" })).findByRole("button", { name: new RegExp(nota.nomor) }));
  await u.clear(screen.getByLabelText("Jumlah dibayar"));
  await u.type(screen.getByLabelText("Jumlah dibayar"), "10000");
  hilangkan(a, "terima_pembayaran_tempo");
  await u.click(screen.getByRole("button", { name: "Bayar" }));
  expect(await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 })).toBeTruthy();
  return { u, a, andi, nota };
}

describe("[rev 3.13 re-check] a Periksa that lands after the screen was left (decision 281)", () => {
  it("P1 Kas harian tutup: Periksa lands after leaving -> no print there; reopen prints summary once", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a, "/kas");
    await screen.findByTestId("uang-seharusnya");
    hilangkan(a, "tutup_sesi_kas");
    await u.click(screen.getByRole("button", { name: "Tutup laci" }));
    await u.type(screen.getByLabelText("Uang dihitung di laci"), "90000");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 });
    const lepas = tahanCekPertama(a);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    await ke(u, "Bayar tempo");
    await screen.findByLabelText("Cari pelanggan");
    const r = hitung("kertas-ringkasan");
    lepas();
    await tunggu(300);
    const st: M = { masihTempo: diTempo(), cetakDiTempo: r.n(), kunciSetelah: terkunci(), simpan: simpanan().map((k) => JSON.parse(sessionStorage.getItem(k)!).selesai) };
    await ke(u, "Kas harian");
    await tunggu(400);
    st.cetakReopen = r.n();
    st.diCetak = !diKas();
    // back to kas harian again (via print page's own way back or the nav)
    const kembali = screen.queryByRole("button", { name: /Kembali|Selesai/ });
    if (kembali) await u.click(kembali); else if (!diKas()) await ke(u, "Kas harian");
    await tunggu(400);
    if (!diKas()) await ke(u, "Kas harian");
    await tunggu(400);
    st.cetakAkhir = r.n();
    st.simpanAkhir = simpanan().length;
    st.kunciAkhir = terkunci();
    r.henti();
    expect(st.masihTempo).toBe(true);
    expect(st.cetakDiTempo).toBe(0);
    expect(st.cetakReopen).toBe(1);
    expect(st.cetakAkhir).toBe(1);
    expect(st.simpanAkhir).toBe(0);
    expect(st.kunciAkhir).toBe(false);
  }, 40000);

  it("P2 race: A's Periksa held; reopened B settles by its own Periksa first; A lands after: the kwitansi is not printed again", async () => {
    const { u, a, andi, nota } = await tempoBeku();
    const lepas = tahanCekPertama(a);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    await ke(u, "Kas harian");
    await screen.findByTestId("uang-seharusnya");
    const kw = hitung("kertas-kwitansi");
    await ke(u, "Bayar tempo");
    await screen.findByLabelText("Cari pelanggan");
    const st: M = { bBeku: beku(), bKunci: terkunci() };
    // B's own Periksa (not held)
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    await tunggu(400);
    st.cetakB = kw.n();
    st.simpanSetelahB = simpanan().length;
    lepas();
    await tunggu(300);
    st.simpanSetelahA = simpanan().map((k) => sessionStorage.getItem(k));
    if (!diKas()) await ke(u, "Kas harian");
    await screen.findByTestId("uang-seharusnya");
    await ke(u, "Bayar tempo");
    await tunggu(400);
    st.cetakAkhir = kw.n();
    st.tercatat = a.log.filter((l) => l.aksi === "terima_pembayaran_tempo").length;
    st.sisa = (await a.tagihanPelanggan(CV, andi.pelangganId))[0]?.sisa;
    st.harap = nota.total - 10_000;
    kw.henti();
    expect(st.cetakAkhir).toBe(1);
  }, 40000);

  it("P3 A's Periksa lands while reopened B is mounted frozen: B state, then B Periksa prints once", async () => {
    const { u, a } = await tempoBeku();
    const lepas = tahanCekPertama(a);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    await ke(u, "Kas harian");
    await screen.findByTestId("uang-seharusnya");
    const kw = hitung("kertas-kwitansi");
    await ke(u, "Bayar tempo");
    await screen.findByLabelText("Cari pelanggan");
    lepas();
    await tunggu(300);
    const st: M = { bBeku: beku(), bKunci: terkunci(), cetak: kw.n(), diTempo: diTempo(), simpan: simpanan().map((k) => JSON.parse(sessionStorage.getItem(k)!).selesai ?? false) };
    if (beku()) { await u.click(screen.getByRole("button", { name: "Periksa" })); await tunggu(400); }
    st.cetakSetelahB = kw.n();
    if (!diKas()) await ke(u, "Kas harian");
    await screen.findByTestId("uang-seharusnya");
    await ke(u, "Bayar tempo");
    await tunggu(400);
    st.cetakAkhir = kw.n();
    st.simpanAkhir = simpanan().length;
    st.kunciAkhir = terkunci();
    kw.henti();
    expect(st.cetakAkhir).toBe(1);
    expect(st.simpanAkhir).toBe(0);
  }, 40000);

  it("P4 A's Periksa lands while B mounted frozen; B left unsettled; C opens: shows once, not frozen, unlocked", async () => {
    const { u, a } = await tempoBeku();
    const lepas = tahanCekPertama(a);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    await ke(u, "Kas harian");
    await screen.findByTestId("uang-seharusnya");
    const kw = hitung("kertas-kwitansi");
    await ke(u, "Bayar tempo");
    await screen.findByLabelText("Cari pelanggan");
    lepas();
    await tunggu(300);
    await ke(u, "Kas harian");
    await screen.findByTestId("uang-seharusnya");
    const st: M = { kunciDiKas: terkunci() };
    await ke(u, "Bayar tempo");
    await tunggu(400);
    st.cetakC = kw.n();
    if (!diKas()) await ke(u, "Kas harian");
    await screen.findByTestId("uang-seharusnya");
    await ke(u, "Bayar tempo");
    await tunggu(400);
    st.cetakAkhir = kw.n(); st.beku = beku(); st.simpan = simpanan().length; st.kunci = terkunci();
    kw.henti();
    expect(st.cetakAkhir).toBe(1);
    expect(st.beku).toBe(false);
    expect(st.kunci).toBe(false);
  }, 40000);
});
