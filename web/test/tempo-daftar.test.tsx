// Bayar tempo: the list of debtors is complete for the active store without a search, however many customers sort before them, and a
// slow or failed page never shows a part of it. Every name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { rupiah } from "../src/data/waktu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";

type M = Record<string, unknown>;
/** 2027-02-05 10:00 WIB: both stores of the fake sell. */
const SEKARANG = new Date("2027-02-05T03:00:00Z");
const nomor = (i: number, lebar = 2) => String(i).padStart(lebar, "0");

afterEach(() => vi.restoreAllMocks());

/** Signed in as the owner (he may set the terms) with both drawers open; `mulai` signs the cashier in. */
async function siap() {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("pemilik@contoh.test", "sandi123");
  for (const t of [CV, TOKO2]) expect((await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 100_000 })).ok).toBe(true);
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
async function buat(a: AdapterPalsu, kode: string, nama: string): Promise<string> {
  const j = await a.aksiSekali("simpan_pelanggan", CV, kunciBaru(), { versi: 1, pelanggan: { id: null, kode, nama, jenis: "langganan", orang_badan: "orang_pribadi" } });
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return (j.data as { pelanggan: { id: string } }).pelanggan.id;
}
/** The customer may buy on tempo in the store. */
async function beriTempo(a: AdapterPalsu, toko: string, id: string) {
  const j = await a.aksiSekali("simpan_syarat_pelanggan", toko, kunciBaru(), { versi: 1, pelanggan_id: id, tingkat_harga: "standar", tempo_boleh: true, limit_tempo: 5_000_000, lama_tempo_hari: 30 });
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
}
/** A tempo nota of the customer in the store, not paid; its total. */
async function berutang(a: AdapterPalsu, toko: string, id: string): Promise<number> {
  await beriTempo(a, toko, id);
  const s = await satuanDari(a, toko, toko === CV ? "LEM-0001" : "CAT-0005");
  const muat = (total: number): M => muatanTunai(s, "1", total, { pelanggan_id: id, pembayaran: [{ metode: "tempo", jumlah: total, uang_diterima: null, referensi: null }] });
  const kunci = kunciBaru();
  const j1 = await a.aksiSekali("simpan_nota", toko, kunci, muat(1));
  const total = (j1.rincian as { total: number }).total;
  const j = await a.aksiSekali("simpan_nota", toko, kunci, muat(total));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return total;
}
async function mulai(a: AdapterPalsu) {
  await a.masuk("kasir@contoh.test", "sandi123");
  render(
    <MemoryRouter initialEntries={["/tempo"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  await screen.findByLabelText("Cari pelanggan");
  return userEvent.setup();
}
const daftar = () => screen.getByRole("list", { name: "Daftar pelanggan" });
const isi = () => within(daftar()).queryAllByRole("button").map((b) => b.textContent ?? "");
const memuat = () => screen.queryByText("Memuat…") !== null;
const selesaiMuat = () => waitFor(() => expect(memuat()).toBe(false));

/** 60 customers "Uji 01".."Uji 60"; the last 5 owe in CV, "Uji 01" owes only in Toko Dua, "Uji 02" may buy on tempo but owes nothing. */
async function enamPuluh(a: AdapterPalsu) {
  const id: string[] = [];
  for (let i = 1; i <= 60; i++) id.push(await buat(a, `UJI-${nomor(i)}`, `Uji ${nomor(i)}`));
  let total = 0;
  for (const x of id.slice(55)) total = await berutang(a, CV, x);
  const totalDua = await berutang(a, TOKO2, id[0]!);
  await beriTempo(a, CV, id[1]!);
  return { total, totalDua };
}
const LIMA = [56, 57, 58, 59, 60].map((i) => `Uji ${i}`);
const nama = (teks: string[]) => teks.map((t) => /^(.*?) UJI-/.exec(t)?.[1] ?? t);

describe("Bayar tempo: the list of debtors", () => {
  it("60 customers, the 5 who owe sort last: all 5 are listed with their balance, nobody without a debt in this store is", async () => {
    const a = await siap();
    const { total } = await enamPuluh(a);
    // the debtors are beyond the first 20 names
    expect((await a.daftarPelanggan(CV, "", 20, 0)).some((p) => p.saldoTempo > 0)).toBe(false);
    await mulai(a);
    await selesaiMuat();
    // not listed: "Uji 03" (no terms, no debt), "Uji 02" (terms, no debt), "Uji 01" (owes in Toko Dua only)
    expect(nama(isi())).toEqual(LIMA);
    for (const t of isi()) expect(t).toContain(`saldo ${rupiah(total)}`);
  });

  it("switching the store reads the list again: only that store's debtor, and back", async () => {
    const a = await siap();
    const { totalDua } = await enamPuluh(a);
    const baca = vi.spyOn(a, "daftarPelanggan");
    const u = await mulai(a);
    await selesaiMuat();
    expect(nama(isi())).toEqual(LIMA);
    expect(new Set(baca.mock.calls.map((c) => c[0]))).toEqual(new Set([CV]));
    const pilihToko = (id: string) => u.selectOptions(screen.getByRole("combobox", { name: "Toko" }), id);
    await pilihToko(TOKO2);
    expect(isi()).toEqual([]);                                  // CV's debtors are not shown under Toko Dua while it loads
    expect(memuat()).toBe(true);
    await selesaiMuat();
    expect(nama(isi())).toEqual(["Uji 01"]);
    expect(isi()[0]).toContain(`saldo ${rupiah(totalDua)}`);
    const n = baca.mock.calls.length;
    await pilihToko(CV);
    await selesaiMuat();
    expect(nama(isi())).toEqual(LIMA);
    expect(baca.mock.calls.slice(n).map((c) => c[0])).toEqual([CV]);
  });

  it("a search still finds a customer by name or code, also a tempo customer who owes nothing; clearing it shows the debtors again", async () => {
    const a = await siap();
    await enamPuluh(a);
    const u = await mulai(a);
    await selesaiMuat();
    const kotak = screen.getByLabelText("Cari pelanggan");
    await u.type(kotak, "uji 5");
    await waitFor(() => expect(nama(isi())).toEqual(["Uji 56", "Uji 57", "Uji 58", "Uji 59"]));
    await u.clear(kotak);
    await u.type(kotak, "UJI-02");
    await waitFor(() => expect(nama(isi())).toEqual(["Uji 02"]));
    await u.clear(kotak);
    await waitFor(() => expect(nama(isi())).toEqual(LIMA));
  });
});

describe("Bayar tempo: more customers than one page", () => {
  /** 520 customers; the first by name and the last owe, so they are on different pages. */
  async function duaHalaman() {
    const a = await siap();
    const id: string[] = [];
    for (let i = 1; i <= 520; i++) id.push(await buat(a, `UJI-${nomor(i, 3)}`, `Uji ${nomor(i, 3)}`));
    await berutang(a, CV, id[0]!);
    await berutang(a, CV, id[519]!);
    return a;
  }
  /** The second page is answered (or fails) only at `lepas`. */
  function tahanHalamanDua(a: AdapterPalsu, gagal: boolean) {
    const asli = a.daftarPelanggan.bind(a);
    let lepas!: () => void;
    const tahan = new Promise<void>((r) => { lepas = r; });
    const k = { gagal, lepas, diminta: 0 };
    vi.spyOn(a, "daftarPelanggan").mockImplementation(async (t, c, b, l) => {
      if (l > 0) { k.diminta++; await tahan; if (k.gagal) throw new GalatTransport("Failed to fetch"); }
      return asli(t, c, b, l);
    });
    return k;
  }

  it("while a later page is on its way nothing is listed and Memuat shows; then both debtors are listed", async () => {
    const a = await duaHalaman();
    const k = tahanHalamanDua(a, false);
    await mulai(a);
    await waitFor(() => expect(k.diminta).toBe(1));
    expect(memuat()).toBe(true);
    expect(isi()).toEqual([]);
    k.lepas();
    await selesaiMuat();
    expect(nama(isi())).toEqual(["Uji 001", "Uji 520"]);
  });

  it("a failed later page shows the error and no part of the list; the next read that works lists them", async () => {
    const a = await duaHalaman();
    const k = tahanHalamanDua(a, true);
    const u = await mulai(a);
    k.lepas();
    await selesaiMuat();
    expect(isi()).toEqual([]);
    expect(within(daftar().parentElement!).getByRole("status").textContent).toBe("Tidak ada koneksi");
    k.gagal = false;
    await u.type(screen.getByLabelText("Cari pelanggan"), "uji");
    await waitFor(() => expect(nama(isi())).toEqual(["Uji 001", "Uji 520"]));
    expect(within(daftar().parentElement!).queryByRole("status")).toBeNull();
  });

  it("an answer that arrives after the search text changed does not replace the newer list", async () => {
    const a = await duaHalaman();
    const k = tahanHalamanDua(a, false);
    const u = await mulai(a);
    await waitFor(() => expect(k.diminta).toBe(1));
    await u.type(screen.getByLabelText("Cari pelanggan"), "520");
    await waitFor(() => expect(nama(isi())).toEqual(["Uji 520"]));
    k.lepas();
    await new Promise((r) => setTimeout(r, 100));
    expect(nama(isi())).toEqual(["Uji 520"]);
  });
});
