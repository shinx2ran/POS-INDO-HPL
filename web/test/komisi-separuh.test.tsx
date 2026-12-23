// [rev 3.56] The commission on a big unit the till filled from both stores (old stock first): the two halves name the unit they came from
// (satuan_asal_id), and their commission base is the tukang's price of THAT unit, so the split changes nothing for him. Kasir against the
// fake backend, which computes the commission again as step 14 of the database. Every item, name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { sidikKomisi, keranjangKosong } from "../src/data/keranjang.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { type BarangPalsu, id, milli } from "../src/data/palsu-dasar.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2, hargaManual } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
type Harga = { standar: number; tukang?: number };
const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell; the CV is PKP, Toko Dua is not
const ANDI = "0c0f0000-0000-4000-8000-c00000000001";
const [X_ID, Y_ID] = [id(901, "b"), id(902, "b")];
const [X_DUS, X_PCS, Y_DUS, Y_PCS] = [id(9010, "5"), id(9011, "5"), id(9020, "5"), id(9021, "5")];
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

/** The twin pair "Papan Uji 12mm" (dus of 10): 4 pieces of old stock in Toko Dua, 100 in the CV; Pak Andi's tier is Tukang in both stores. */
async function siap(o: { pcs?: Harga; dus?: Harga } = {}) {
  const u = userEvent.setup();
  const a = new AdapterPalsu({ sekarang: () => new Date() });
  const dalam = a as unknown as { barang: BarangPalsu[]; pelanggan: { id: string; syarat: Record<string, unknown> }[] };
  const buat = (n: number, tokoId: string, kode: string, stok: string): BarangPalsu => ({
    id: id(n, "b"), tokoId, kode, nama: "Papan Uji 12mm", kategori: "Papan", satuanDasar: "pcs", tebalMm: null, ukuranLembar: null, stokMilli: milli(stok), stokMinimum: null,
    qtyPecahanBoleh: false, namaToqoo: null, aktif: true, diubah: FEB.toISOString(),
    satuan: [{ id: id(n * 10, "5"), satuan: "dus", isi: "10", urutan: 1, harga: { standar: 1_150_000, tukang: 1_100_000, ...o.dus }, aktif: true },
      { id: id(n * 10 + 1, "5"), satuan: "pcs", isi: "1", urutan: 2, harga: { standar: 130_000, tukang: 118_000, ...o.pcs }, aktif: true }],
  });
  dalam.barang.push({ ...buat(901, TOKO2, "UJI-P", "4"), kembaranId: Y_ID }, buat(902, CV, "UJI", "100"));
  const andi = dalam.pelanggan.find((p) => p.id === ANDI)!;
  andi.syarat = { ...andi.syarat, [TOKO2]: { tingkat: "tukang", tempoBoleh: false, limit: null, hari: null } };
  await a.masuk("kasir@contoh.test", "sandi123");
  for (const t of [CV, TOKO2]) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  render(<MemoryRouter initialEntries={["/kasir"]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  await u.type(cari, "UJI-P");
  await waitFor(() => expect(within(screen.getByRole("listbox", { name: "Hasil cari" })).getAllByRole("option")).toHaveLength(1));
  await u.keyboard("{Enter}");
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(2));
  await u.click(screen.getByRole("button", { name: "Tukang" }));
  await u.click(await within(await screen.findByRole("dialog", { name: "Pilih tukang" })).findByRole("button", { name: /Pak Andi Tukang/ }));
  await waitFor(() => expect(screen.getByTestId("komisi-untuk").textContent).toBe("Pak Andi Tukang"));
  return { u, a, barang: (n: string) => dalam.barang.find((b) => b.id === n)! };
}
const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
const total = () => screen.getByTestId("total").textContent;
/** Presses Proses once the figures of the tukang are read. */
async function proses(u: U, a: AdapterPalsu, aksi: string, n = 1) {
  await waitFor(async () => {
    await u.click(screen.getByRole("button", { name: /^Proses/ }));
    expect(log(a, aksi)).toHaveLength(n);
  });
}
const kosong = (o: M) => ({ harga_manual: { harga: 115_000 }, ...o });

describe("1 dus at 1.150.000 (Standar), Pak Andi's dus price 1.100.000, 4 pieces of old stock left", () => {
  it("each half names its dus and each nota gives its share of the dus difference: 20.000 and 27.027", async () => {
    const { u, a } = await siap();
    expect(total()).toBe("Total Rp 1.150.000");
    await proses(u, a, "simpan_keranjang");
    await screen.findByTestId("nomor-nota");
    const l = log(a, "simpan_keranjang")[0]!;
    const bagian = l.muatan.bagian as (M & { baris: M[] })[];
    expect(bagian.flatMap((b) => b.baris)).toEqual(expect.arrayContaining([
      kosong({ barang_id: X_ID, satuan_jual_id: X_PCS, qty: "4", satuan_asal_id: X_DUS }), kosong({ barang_id: Y_ID, satuan_jual_id: Y_PCS, qty: "6", satuan_asal_id: Y_DUS })]));
    // base 1.100.000 / 10 = 110.000 a piece: 4 x 5.000 (not PKP); 6 x 5.000 = 30.000, without its PPN 27.027
    const [t2, cv] = [(await a.notaByKunci(TOKO2, l.kunci))[0]!, (await a.notaByKunci(CV, l.kunci))[0]!];
    expect([t2.total, cv.total]).toEqual([460_000, 690_000]);
    expect([t2.komisi, cv.komisi]).toEqual([{ penerima_id: ANDI, jumlah: 20_000 }, { penerima_id: ANDI, jumlah: 27_027 }]);
  }, 30_000);

  it("a dus without a Tukang price (his price is Standar) gives nothing, whatever the piece price is", async () => {
    const { u, a } = await siap({ pcs: { standar: 130_000, tukang: 110_000 }, dus: { standar: 1_150_000, tukang: undefined } });
    await proses(u, a, "simpan_keranjang");
    await screen.findByTestId("nomor-nota");
    const kunci = log(a, "simpan_keranjang")[0]!.kunci;
    expect([(await a.notaByKunci(TOKO2, kunci))[0]!.komisi, (await a.notaByKunci(CV, kunci))[0]!.komisi]).toEqual([null, null]);
  }, 30_000);

  it("the old-stock half left alone in a single-store cart (the other line removed) still names its dus: 20.000", async () => {
    const { u, a } = await siap();
    await u.click(screen.getByRole("button", { name: "Hapus baris 2" }));
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
    await proses(u, a, "simpan_nota");
    await screen.findByTestId("nomor-nota");
    const m = log(a, "simpan_nota")[0]!.muatan as M & { baris: M[] };
    expect(m.baris).toEqual([kosong({ barang_id: X_ID, satuan_jual_id: X_PCS, qty: "4", satuan_asal_id: X_DUS })]);
    expect(m.komisi).toEqual({ penerima_id: ANDI, jumlah: 20_000 });
  }, 30_000);

  it("a price typed on a half: no dus is named and the line is measured against the piece price again", async () => {
    const { u, a } = await siap();
    await u.click(screen.getByRole("button", { name: "Hapus baris 2" }));
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
    await hargaManual(u, screen.getByTitle("Harga manual"), "120000");
    await waitFor(() => expect(total()).toBe("Total Rp 480.000"));
    await proses(u, a, "simpan_nota");
    await screen.findByTestId("nomor-nota");
    const m = log(a, "simpan_nota")[0]!.muatan as M & { baris: M[] };
    expect(m.baris[0]).not.toHaveProperty("satuan_asal_id");
    expect(m.komisi).toEqual({ penerima_id: ANDI, jumlah: 8_000 });   // 4 x (120.000 - 118.000)
  }, 30_000);

  it("the dus was switched off meanwhile: the refusal does not repeat, the pieces go back to their own list price and Proses saves", async () => {
    const { u, a, barang } = await siap();
    const y = barang(Y_ID);
    y.satuan[0]!.aktif = false;
    y.diubah = new Date(Date.now() + 1000).toISOString();
    await proses(u, a, "simpan_keranjang");
    expect(await screen.findByText("Satuan besarnya tidak dijual lagi; keranjang disesuaikan. Periksa total, lalu tekan Proses lagi.")).toBeTruthy();
    await waitFor(() => expect(total()).toBe("Total Rp 1.300.000"));
    await proses(u, a, "simpan_keranjang", 2);
    await screen.findByTestId("nomor-nota");
    const [satu, dua] = log(a, "simpan_keranjang");
    expect(dua!.kunci).toBe(satu!.kunci);
  }, 30_000);
});

it("a figure the database answered for a half is not kept for the same line without its dus", () => {
  const b = { barangId: Y_ID, satuanJualId: Y_PCS, tokoId: CV, qty: "6", hargaManual: { harga: 115_000 } };
  const k = keranjangKosong(kunciBaru());
  const separuh = { ...k, baris: [{ ...b, hargaBagi: { besar: Y_DUS, tingkat: "standar" as const, harga: 1_150_000 } }] };
  expect(sidikKomisi(separuh, [115_000], [null])).not.toBe(sidikKomisi({ ...k, baris: [b] }, [115_000], [null]));
});
