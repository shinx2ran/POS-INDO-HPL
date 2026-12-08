// [rev 3.13] (decision 280) The stock history in the owner's count review and the default areas of a new count, on the
// fake backend: the history of an item from its opening load and from an approved count, the parts adding up to the
// system stock, a mismatch shown as an error, the owner-only read, the two stores apart; the start form prefilled with
// the racks for a store with no count, else the most recent count's areas, and still editable. Every name and number
// here is invented.
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { areaBawaan, type BarisRiwayatStok, type OpnameRingkas, RAK_BAWAAN } from "../src/data/opname.ts";
import type { BarangPalsu } from "../src/data/palsu-dasar.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { teksRiwayat } from "../src/hal/OpnameTinjau.tsx";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";

/** The fake's clock, moved forward by the tests (the history compares instants). */
let jam = new Date(SEKARANG);
const maju = (menit: number) => {
  jam = new Date(jam.getTime() + menit * 60_000);
  vi.setSystemTime(jam);
};
beforeEach(() => {
  jam = new Date(SEKARANG);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(jam);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function pemilik(): Promise<AdapterPalsu> {
  const a = new AdapterPalsu({ sekarang: () => jam });
  await a.masuk("pemilik@contoh.test", "sandi123");
  return a;
}

function tampil(a: AdapterPalsu, jalur: string) {
  render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}

/** A cash sale of `qty` of an item, as the till sends it (the total from HARGA_BERUBAH). */
async function jual(a: AdapterPalsu, kode: string, qty: string): Promise<void> {
  const s = await satuanDari(a, CV, kode);
  const kunci = kunciBaru();
  const j1 = await a.aksiSekali("simpan_nota", CV, kunci, muatanTunai(s, qty, 1));
  const total = (j1.rincian as { total: number }).total;
  const j = await a.aksiSekali("simpan_nota", CV, kunci, muatanTunai(s, qty, total));
  expect(j.ok, JSON.stringify([j1.kode, j.kode, j.rincian])).toBe(true);
}

/** A count of one area of the CV: started, one link, `qty` of the item typed one minute before it is sent, closed. */
async function hitung(a: AdapterPalsu, judul: string, kode: string, qty: string): Promise<string> {
  const m = await a.aksiSekali("mulai_opname", CV, kunciBaru(), { versi: 1, jenis: "stok", lengkap: false, area: ["Gudang"], judul, catatan: null });
  expect(m.ok, JSON.stringify(m)).toBe(true);
  const id = (m.data as { stok_opname: { id: string } }).stok_opname.id;
  const t = await a.buatTautanHitung({ toko: CV, kunci: kunciBaru(), stok_opname_id: id, nama_penghitung: "Penghitung Contoh", area: ["Gudang"],
    hitung_ulang: false, ikat_ponsel: false, berlaku_sampai: null });
  const kode0 = new URL(t.tautan!).hash.replace("#k=", "");
  const s = await satuanDari(a, CV, kode);
  maju(1);
  const ketik = jam.toISOString();
  maju(1);
  const k = await a.kirimTautanHitung({ kode: kode0, perangkat: "ponsel-contoh", kunci: kunciBaru(), waktu_kirim_ponsel: jam.toISOString(),
    baris: [{ barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty, area: "Gudang", diketik_pada: ketik }] });
  expect(k.jawaban.ok, JSON.stringify(k.jawaban)).toBe(true);
  maju(1);
  expect((await a.aksiSekali("tutup_hitung_opname", CV, kunciBaru(), { versi: 1, stok_opname_id: id, buka_lagi: false })).ok).toBe(true);
  return id;
}

/**
 * The worked example on HPL-0001 (opening 40): a sale of 2; count 1 counts 37 (history: base the opening load 40, sales
 * -2, stock 38); approved (-1, stock 37); a sale of 3; count 2 counts 34 (history: base count 1's 37, sales -3, stock 34).
 */
async function contoh(a: AdapterPalsu) {
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  const awal = jam.toISOString();
  maju(1);
  await jual(a, "HPL-0001", "2");
  maju(4);
  const satu = await hitung(a, "Opname satu contoh", "HPL-0001", "37");
  const r1 = await a.riwayatStokOpname(CV, satu);
  maju(2);
  const ok = await a.aksiSekali("setujui_opname", CV, kunciBaru(), { versi: 1, stok_opname_id: satu, tidak_dihitung: [], catatan: null });
  expect(ok.ok, JSON.stringify(ok)).toBe(true);
  maju(10);
  await jual(a, "HPL-0001", "3");
  maju(10);
  const dua = await hitung(a, "Opname dua contoh", "HPL-0001", "34");
  return { awal, satu, dua, r1 };
}

describe("the history read (fake backend, the view's rules)", () => {
  it("an item never counted: the opening load is its base; after an approved count, that count's result is", async () => {
    const a = await pemilik();
    const hpl = await satuanDari(a, CV, "HPL-0001");
    const { awal, satu, dua, r1 } = await contoh(a);
    expect(r1).toEqual([expect.objectContaining({ barangId: hpl.barangId, kode: "HPL-0001", satuanDasar: "lembar", dasarJenis: "saldo_awal",
      dasarStokOpnameId: null, dasarWaktu: awal, dasarQty: "40.000", penjualan: "-2.000", pembelian: "0.000", opname: "0.000", stokSistem: "38.000",
      cocok: true })]);
    const r2 = await a.riwayatStokOpname(CV, dua);
    expect(r2).toHaveLength(1);
    const x = r2[0]!;
    expect(x).toMatchObject({ dasarJenis: "opname", dasarStokOpnameId: satu, dasarJudul: "Opname satu contoh", dasarQty: "37.000",
      penjualan: "-3.000", opname: "0.000", lain: "0.000", stokSistem: "34.000", cocok: true });
    // count 1's own movement (-1 at its approval) is inside the base, never counted again
    expect(new Date(x.dasarWaktu!).getTime()).toBeLessThan(new Date(jam).getTime());
  });

  it("a non-owner is refused (PERAN_TIDAK_BOLEH); the other store's read never shows the CV's count", async () => {
    const a = await pemilik();
    const { dua } = await contoh(a);
    expect(await a.riwayatStokOpname(TOKO2, dua)).toEqual([]);
    const ids = new Set((await a.katalogKasir(CV, 1000, 0)).map((r) => r.barangId));
    for (const r of await a.riwayatStokOpname(CV, dua)) expect(ids.has(r.barangId)).toBe(true);
    for (const email of ["kasir@contoh.test", "senior@contoh.test", "konsultan@contoh.test"]) {
      await a.keluar();
      await a.masuk(email, "sandi123");
      const g = await a.riwayatStokOpname(CV, dua).catch((e: unknown) => e);
      expect(g, email).toBeInstanceOf(GalatTransport);
      expect((g as GalatTransport).message).toContain("PERAN_TIDAK_BOLEH");
    }
  });
});

describe("the line in the owner's review", () => {
  it("shows the base, the groups, the system stock, counted and difference under each item", async () => {
    const a = await pemilik();
    const { dua } = await contoh(a);
    tampil(a, `/opname/${dua}`);
    const sel = await screen.findByLabelText("Riwayat stok HPL-0001");
    expect(sel.textContent).toBe("Dasar 37 (opname 07 Des 2026 10:06) · −Jual 3 = Stok sistem 34 · Dihitung 34 · Selisih 0");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a mismatch is shown as an error, on the item and above the table, never hidden", async () => {
    const a = await pemilik();
    const { dua } = await contoh(a);
    // a stock figure changed outside any movement: the parts no longer add up
    const b = (a as unknown as { barang: BarangPalsu[] }).barang.find((x) => x.kode === "HPL-0001")!;
    b.stokMilli += 1000n;
    tampil(a, `/opname/${dua}`);
    const sel = await screen.findByLabelText("Riwayat stok HPL-0001");
    expect(within(sel).getByText("Riwayat stok tidak cocok: dasar + mutasi = 34, stok sistem 35. Periksa sebelum menyetujui.")).toBeTruthy();
    expect((await screen.findByRole("alert")).textContent).toContain("Riwayat stok tidak cocok dengan stok sistem: HPL-0001");
  });

  it("teksRiwayat: every group with its sign, an empty history, and the sum in a mismatch", () => {
    const r: BarisRiwayatStok = {
      barangId: "b", kode: "X-1", nama: "Barang contoh", satuanDasar: "lembar", dasarJenis: "opname", dasarStokOpnameId: "o", dasarJudul: "J",
      dasarWaktu: "2027-01-05T01:00:00.000Z", dasarQty: "48.000", pembelian: "14.000", pembalikanPembelian: "-4.000", penjualan: "-8.000",
      kembaliNota: "3.000", penyesuaian: "-1.000", opname: "0.000", lain: "0.500", stokSistem: "52.500", cocok: true,
    };
    expect(teksRiwayat(r).teks).toBe("Dasar 48 (opname 05 Jan 2027 08:00) · +Beli 14 · −Balik beli 4 · −Jual 8 · +Koreksi/batal 3 · "
      + "−Penyesuaian 1 · +Lain 0,5 = Stok sistem 52,5");
    expect(teksRiwayat(r).salah).toBeNull();
    const kosong = { ...r, dasarJenis: "kosong" as const, dasarWaktu: null, dasarQty: "0.000", pembelian: "0.000", pembalikanPembelian: "0.000",
      penjualan: "0.000", kembaliNota: "0.000", penyesuaian: "0.000", lain: "0.000", stokSistem: "1.000", cocok: false };
    expect(teksRiwayat(kosong)).toEqual({ teks: "Dasar 0 (belum ada) · tidak ada mutasi = Stok sistem 1",
      salah: "Riwayat stok tidak cocok: dasar + mutasi = 0, stok sistem 1. Periksa sebelum menyetujui." });
  });
});

describe("the areas a new count starts with", () => {
  const ringkas = (area: string[], dimulaiPada: string, id: string): OpnameRingkas => ({ stokOpnameId: id, jenis: "stok", lengkap: false, area,
    judul: "J", catatan: null, tanggal: "2027-01-05", dimulaiPada, dimulaiOleh: "u", status: "disetujui", selesaiPada: null, jumlahTautan: 0,
    jumlahBaris: 0 });

  it("areaBawaan: the racks for a store with no count, else the most recent count's areas", () => {
    expect(RAK_BAWAAN).toEqual(["Rak A", "Rak B", "Rak C", "Rak D", "Rak E", "Rak F", "Rak X"]);
    expect(areaBawaan([])).toEqual([...RAK_BAWAAN]);
    expect(areaBawaan([ringkas(["Lama"], "2027-01-01T01:00:00.000Z", "a"), ringkas(["Baru 1", "Baru 2"], "2027-01-05T01:00:00.000Z", "b")]))
      .toEqual(["Baru 1", "Baru 2"]);
  });

  it("the start form shows the racks when the store has no count; edited, the owner's areas are sent", async () => {
    const u = userEvent.setup();
    const a = await pemilik();
    tampil(a, "/opname");
    await screen.findByText("Belum ada stok opname");
    await u.click(screen.getByRole("button", { name: "Mulai opname" }));
    const kotak = screen.getByLabelText("Daftar area") as HTMLTextAreaElement;
    expect(kotak.value).toBe("Rak A\nRak B\nRak C\nRak D\nRak E\nRak F\nRak X");
    await u.clear(kotak);
    await u.type(kotak, "Rak A\nRak Z");
    expect(kotak.value).toBe("Rak A\nRak Z");
    await u.type(screen.getByLabelText("Judul opname"), "Opname rak contoh");
    await u.click(screen.getByRole("button", { name: "Mulai" }));
    expect(await screen.findByRole("heading", { name: "Opname rak contoh" })).toBeTruthy();
    expect(a.log.filter((x) => x.aksi === "mulai_opname").map((x) => x.muatan.area)).toEqual([["Rak A", "Rak Z"]]);
  });

  it("with an earlier count, its areas are the start (newest first)", async () => {
    const u = userEvent.setup();
    const a = await pemilik();
    const m = await a.aksiSekali("mulai_opname", CV, kunciBaru(), { versi: 1, jenis: "stok", lengkap: false, area: ["Gudang", "Toko"], judul: "Lama",
      catatan: null });
    const id = (m.data as { stok_opname: { id: string } }).stok_opname.id;
    expect((await a.aksiSekali("batalkan_opname", CV, kunciBaru(), { versi: 1, stok_opname_id: id, alasan: "Contoh" })).ok).toBe(true);
    tampil(a, "/opname");
    await screen.findByRole("table", { name: "Daftar stok opname" });
    await u.click(screen.getByRole("button", { name: "Mulai opname" }));
    expect((screen.getByLabelText("Daftar area") as HTMLTextAreaElement).value).toBe("Gudang\nToko");
  });
});
