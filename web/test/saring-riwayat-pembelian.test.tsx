// The extra filters of Riwayat (Bayar, Kasir, Tempo) and Pembelian (Status, Jenis, Supplier) and the "Hapus saringan"
// button of the shared bar. Display only: they filter rows already loaded. Every name and amount is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import type { BarisRiwayat, TagihanSupplier } from "../src/data/jenis.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { BATAS_RIWAYAT } from "../src/hal/Riwayat.tsx";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG } from "./bantu.ts";

afterEach(() => vi.restoreAllMocks());

async function pasang(email: string, jalur: string, sebelum: (a: AdapterPalsu) => void) {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk(email, "sandi123");
  sebelum(a);
  localStorage.setItem("pos:perangkat", "PC kasir");
  render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  return a;
}
const pilih = (nama: string) => screen.queryByRole("combobox", { name: nama }) as HTMLSelectElement | null;
const opsi = (nama: string) => within(pilih(nama)!).getAllByRole("option").map((o) => o.textContent);
const norm = (t: string | null | undefined) => (t ?? "").replace(/\s+/g, " ");

// ------------------------------------------------------------------------------------------------ Riwayat

const nota = (o: Partial<BarisRiwayat> & { notaId: string; nomor: string }): BarisRiwayat => ({
  tokoId: CV, tanggal: "2026-12-07", hariIni: true, waktu: "2026-12-07T03:00:00Z", asal: "kasir", jenisNota: "eceran", pelangganId: "p0",
  pembeliNama: "Umum", kasirUid: "uid-sari", kasirNama: "Sari Contoh", total: 100_000, ppn: 0, metode: "tunai", status: "aktif",
  notaPenggantiId: null, sisaTempo: 0, kunciPerangkat: null, ...o,
});
// Hand example: active notas A 100.000 + B 250.000 + C 300.000 = 650.000 (3 nota); D is cancelled and not counted.
//   Bayar Tunai   -> A, D            -> counted: A only            = 1 nota, 100.000
//   Kasir Budi    -> B, C            -> counted: 250.000 + 300.000 = 2 nota, 550.000
//   Tempo belum   -> C only (sisa>0) = 1 nota, 300.000
//   Kasir Budi + search "transfer"   -> B only                      = 1 nota, 250.000
const DATA = [
  nota({ notaId: "a", nomor: "INV-261207-001" }),
  nota({ notaId: "b", nomor: "INV-261207-002", kasirUid: "uid-budi", kasirNama: "Budi Contoh", total: 250_000, metode: "transfer" }),
  nota({ notaId: "c", nomor: "INV-261207-003", kasirUid: "uid-budi", kasirNama: "Budi Contoh", total: 300_000, metode: "tempo", sisaTempo: 50_000 }),
  nota({ notaId: "d", nomor: "INV-261207-004", total: 40_000, status: "dibatalkan" }),
];
const nomor = async () => within(await screen.findByRole("table", { name: "Daftar nota" })).queryAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0]!.textContent);
const jumlah = () => norm(screen.getByText(/ nota · /).textContent);
const siapRiwayat = async (data = DATA) => {
  let spy!: ReturnType<typeof vi.spyOn>;
  await pasang("kasir@contoh.test", "/riwayat", (a) => { spy = vi.spyOn(a, "riwayatHariIni").mockResolvedValue(data) as never; });
  await waitFor(async () => expect((await nomor()).length).toBe(data.length));
  return spy;
};

describe("Riwayat: Bayar, Kasir and Tempo", () => {
  it("options come from the loaded rows, and each select filters alone", async () => {
    const u = userEvent.setup();
    await siapRiwayat();
    expect(opsi("Bayar")).toEqual(["Semua", "Tempo", "Transfer", "Tunai"]);
    expect(opsi("Kasir")).toEqual(["Semua", "Budi Contoh", "Sari Contoh"]);
    expect(opsi("Tempo")).toEqual(["Semua", "Belum lunas"]);

    await u.selectOptions(pilih("Bayar")!, "tunai");
    await waitFor(async () => expect(await nomor()).toEqual(["INV-261207-001", "INV-261207-004"]));
    expect(jumlah()).toBe("Jumlah yang tampil: 1 nota · Rp 100.000");

    await u.selectOptions(pilih("Bayar")!, "");
    await u.selectOptions(pilih("Kasir")!, "uid-budi");
    await waitFor(async () => expect(await nomor()).toEqual(["INV-261207-002", "INV-261207-003"]));
    expect(jumlah()).toBe("Jumlah yang tampil: 2 nota · Rp 550.000");

    await u.selectOptions(pilih("Kasir")!, "");
    await u.selectOptions(pilih("Tempo")!, "belum");
    await waitFor(async () => expect(await nomor()).toEqual(["INV-261207-003"]));
    expect(jumlah()).toBe("Jumlah yang tampil: 1 nota · Rp 300.000");
  });

  it("combines with the search, and Hapus saringan resets search and selects", async () => {
    const u = userEvent.setup();
    await siapRiwayat();
    expect(screen.queryByRole("button", { name: "Hapus saringan" })).toBeNull();
    await u.selectOptions(pilih("Kasir")!, "uid-budi");
    await u.type(screen.getByRole("searchbox", { name: "Cari" }), "transfer");
    await waitFor(async () => expect(await nomor()).toEqual(["INV-261207-002"]));
    expect(jumlah()).toBe("Jumlah yang tampil: 1 nota · Rp 250.000");
    await u.click(screen.getByRole("button", { name: "Hapus saringan" }));
    await waitFor(async () => expect((await nomor()).length).toBe(4));
    expect(pilih("Kasir")!.value).toBe("");
    expect((screen.getByRole("searchbox", { name: "Cari" }) as HTMLInputElement).value).toBe("");
    expect(screen.queryByRole("button", { name: "Hapus saringan" })).toBeNull();
    expect(jumlah()).toBe("3 nota · Rp 650.000");
  });

  it("hides Kasir with one cashier and Tempo without a tempo balance", async () => {
    await siapRiwayat([nota({ notaId: "a", nomor: "INV-261207-001" }), nota({ notaId: "b", nomor: "INV-261207-002", total: 5_000 })]);
    expect(pilih("Kasir")).toBeNull();
    expect(pilih("Tempo")).toBeNull();
    expect(pilih("Bayar")).not.toBeNull();
    expect(pilih("Status")).not.toBeNull();
  });

  it("a chosen value that no longer occurs after a reload falls back to Semua", async () => {
    const u = userEvent.setup();
    const spy = await siapRiwayat();
    await u.selectOptions(pilih("Kasir")!, "uid-budi");
    await waitFor(async () => expect(await nomor()).toHaveLength(2));
    spy.mockResolvedValue([nota({ notaId: "x", nomor: "INV-261207-009" }), nota({ notaId: "y", nomor: "INV-261207-010", kasirUid: "uid-citra", kasirNama: "Citra Contoh" })]);
    await u.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(async () => expect(await nomor()).toEqual(["INV-261207-009", "INV-261207-010"]));
    expect(pilih("Kasir")!.value).toBe("");
    expect(screen.queryByRole("button", { name: "Hapus saringan" })).toBeNull();
  });

  it("a stale choice does not come back when a later reload brings the option back, and Hapus saringan clears it", async () => {
    const u = userEvent.setup();
    const spy = await siapRiwayat();
    await u.selectOptions(pilih("Kasir")!, "uid-budi");
    await waitFor(async () => expect(await nomor()).toHaveLength(2));
    spy.mockResolvedValue([nota({ notaId: "x", nomor: "INV-261207-009" }), nota({ notaId: "y", nomor: "INV-261207-010", kasirUid: "uid-citra", kasirNama: "Citra Contoh" })]);
    await u.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(async () => expect(await nomor()).toHaveLength(2));
    await u.selectOptions(pilih("Status")!, "aktif");
    await u.click(screen.getByRole("button", { name: "Hapus saringan" }));
    spy.mockResolvedValue(DATA);
    await u.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(async () => expect(await nomor()).toHaveLength(4));
    expect(pilih("Kasir")!.value).toBe("");
  });

  it("a stale choice does not return even without pressing Hapus saringan", async () => {
    const u = userEvent.setup();
    const spy = await siapRiwayat();
    await u.selectOptions(pilih("Kasir")!, "uid-budi");
    spy.mockResolvedValue([nota({ notaId: "x", nomor: "INV-261207-009" }), nota({ notaId: "y", nomor: "INV-261207-010", kasirUid: "uid-citra", kasirNama: "Citra Contoh" })]);
    await u.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(async () => expect(await nomor()).toHaveLength(2));
    spy.mockResolvedValue(DATA);
    await u.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(async () => expect(await nomor()).toHaveLength(4));
    expect(pilih("Kasir")!.value).toBe("");
  });

  it("the total says it covers the loaded rows only when the cap is reached", async () => {
    await siapRiwayat(Array.from({ length: BATAS_RIWAYAT }, (_, i) => nota({ notaId: `n${i}`, nomor: `INV-261207-${String(i).padStart(3, "0")}`, total: 1_000 })));
    expect(screen.getByText(/Hanya 200 baris pertama/)).toBeTruthy();
    expect(jumlah()).toBe("200 nota · Rp 200.000 (hanya dari baris yang dimuat)");
  });
});

// ------------------------------------------------------------------------------------------------ Pembelian

const tagihan = (o: Partial<TagihanSupplier> & { tagihanId: string; nomor: string }): TagihanSupplier => ({
  supplierId: "s1", supplierNama: "Supplier Contoh Satu", jenis: "pembelian", pembelianId: o.tagihanId, pembagianOngkirId: null, tanggalDokumen: "2026-12-03",
  jatuhTempo: "2026-12-30", total: 1_000_000, dibalik: false, dibayar: 0, sisa: 400_000, lewat: false, umurHari: 4, ...o,
});
// Hand example: t1 Total 1.000.000 Sisa 400.000 (Utang); t2 ongkir 200.000 Sisa 0 (Lunas); t3 500.000 Sisa 500.000 lewat (Lewat jatuh tempo);
// t4 dibalik 300.000 Sisa 0. Counted without t4: 3 bills, Total 1.700.000, Sisa 900.000, "1 dibalik tidak dihitung".
//   Status Utang -> t1 only: 1 bill 1.000.000 / 400.000.   Jenis Ongkir -> t2: 1 bill 200.000 / 0.
//   Supplier Dua -> t3, t4: counted t3 only: 500.000 / 500.000, "1 dibalik tidak dihitung".
const TAGIHAN = [
  tagihan({ tagihanId: "t1", nomor: "INV/LAM/0001" }),
  tagihan({ tagihanId: "t2", nomor: "ONG/0002", jenis: "ongkir", pembelianId: null, total: 200_000, sisa: 0 }),
  tagihan({ tagihanId: "t3", nomor: "INV/LAM/0003", supplierId: "s2", supplierNama: "Supplier Contoh Dua", total: 500_000, sisa: 500_000, lewat: true }),
  tagihan({ tagihanId: "t4", nomor: "INV/LAM/0004", supplierId: "s2", supplierNama: "Supplier Contoh Dua", total: 300_000, sisa: 0, dibalik: true }),
];
const nomorBeli = () => within(screen.getByRole("table", { name: "Daftar pembelian" })).queryAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[2]!.textContent);
const totalBeli = () => norm(screen.queryByTestId("jumlah-tagihan")?.textContent);
const siapBeli = async (data = TAGIHAN) => {
  let spy!: ReturnType<typeof vi.spyOn>;
  await pasang("pemilik@contoh.test", "/pembelian", (a) => { spy = vi.spyOn(a, "daftarPembelian").mockResolvedValue(data) as never; });
  await waitFor(() => expect(nomorBeli().length).toBe(data.length));
  return spy;
};

describe("Pembelian: Status, Jenis and Supplier", () => {
  it("totals leave out reversed bills and say so", async () => {
    await siapBeli();
    expect(totalBeli()).toBe("3 tagihan · Total Rp 1.700.000 · Sisa Rp 900.000 · 1 dibalik tidak dihitung");
  });

  it("each select filters alone with the column's own words; totals follow", async () => {
    const u = userEvent.setup();
    await siapBeli();
    expect(opsi("Status")).toEqual(["Semua", "Lunas", "Utang", "Lewat jatuh tempo", "Lebih bayar", "Dibalik"]);
    expect(opsi("Jenis")).toEqual(["Semua", "Pembelian", "Ongkir"]);
    expect(opsi("Supplier")).toEqual(["Semua", "Supplier Contoh Dua", "Supplier Contoh Satu"]);

    await u.selectOptions(pilih("Status")!, "Utang");
    await waitFor(() => expect(nomorBeli()).toEqual(["INV/LAM/0001"]));
    expect(totalBeli()).toBe("1 tagihan · Total Rp 1.000.000 · Sisa Rp 400.000");
    await u.selectOptions(pilih("Status")!, "Dibalik");
    await waitFor(() => expect(nomorBeli()).toEqual(["INV/LAM/0004"]));
    expect(totalBeli()).toBe("0 tagihan · Total Rp 0 · Sisa Rp 0 · 1 dibalik tidak dihitung");
    await u.selectOptions(pilih("Status")!, "");

    await u.selectOptions(pilih("Jenis")!, "ongkir");
    await waitFor(() => expect(nomorBeli()).toEqual(["ONG/0002"]));
    expect(totalBeli()).toBe("1 tagihan · Total Rp 200.000 · Sisa Rp 0");
    await u.selectOptions(pilih("Jenis")!, "");

    await u.selectOptions(pilih("Supplier")!, "s2");
    await waitFor(() => expect(nomorBeli()).toEqual(["INV/LAM/0003", "INV/LAM/0004"]));
    expect(totalBeli()).toBe("1 tagihan · Total Rp 500.000 · Sisa Rp 500.000 · 1 dibalik tidak dihitung");
  });

  it("combines with the search and Hapus saringan resets both", async () => {
    const u = userEvent.setup();
    await siapBeli();
    await u.selectOptions(pilih("Supplier")!, "s2");
    await u.type(screen.getByRole("searchbox", { name: "Cari" }), "0003");
    await waitFor(() => expect(nomorBeli()).toEqual(["INV/LAM/0003"]));
    await u.click(screen.getByRole("button", { name: "Hapus saringan" }));
    await waitFor(() => expect(nomorBeli()).toHaveLength(4));
    expect(pilih("Supplier")!.value).toBe("");
    expect(screen.queryByRole("button", { name: "Hapus saringan" })).toBeNull();
  });

  it("hides Supplier with one supplier, and a vanished supplier falls back to Semua", async () => {
    const u = userEvent.setup();
    const spy = await siapBeli();
    await u.selectOptions(pilih("Supplier")!, "s2");
    await waitFor(() => expect(nomorBeli()).toHaveLength(2));
    spy.mockResolvedValue([tagihan({ tagihanId: "t9", nomor: "INV/LAM/0009" })]);
    await u.clear(screen.getByLabelText("Dari tanggal"));
    await u.type(screen.getByLabelText("Dari tanggal"), "2026-12-02");
    await waitFor(() => expect(nomorBeli()).toEqual(["INV/LAM/0009"]));
    expect(pilih("Supplier")).toBeNull();
    expect(screen.queryByRole("button", { name: "Hapus saringan" })).toBeNull();
  });

  it("a vanished supplier does not return after a reload that brings it back", async () => {
    const u = userEvent.setup();
    const spy = await siapBeli();
    await u.selectOptions(pilih("Supplier")!, "s2");
    await waitFor(() => expect(nomorBeli()).toHaveLength(2));
    spy.mockResolvedValue([tagihan({ tagihanId: "t9", nomor: "INV/LAM/0009" })]);
    await u.clear(screen.getByLabelText("Dari tanggal"));
    await u.type(screen.getByLabelText("Dari tanggal"), "2026-12-02");
    await waitFor(() => expect(nomorBeli()).toEqual(["INV/LAM/0009"]));
    spy.mockResolvedValue(TAGIHAN);
    await u.clear(screen.getByLabelText("Dari tanggal"));
    await u.type(screen.getByLabelText("Dari tanggal"), "2026-12-01");
    await waitFor(() => expect(nomorBeli()).toHaveLength(4));
    expect(pilih("Supplier")!.value).toBe("");
  });

  it("overpaid bills are not netted against what is owed", async () => {
    await siapBeli([
      tagihan({ tagihanId: "a", nomor: "A", total: 500_000, sisa: 500_000 }),
      tagihan({ tagihanId: "b", nomor: "B", total: 200_000, sisa: 0 }),
      tagihan({ tagihanId: "c", nomor: "C", total: 300_000, sisa: -100_000 }),
    ]);
    expect(totalBeli()).toBe("3 tagihan · Total Rp 1.000.000 · Sisa Rp 500.000 · Lebih bayar Rp 100.000");
  });

  it("the totals say they cover the loaded rows only at the cap", async () => {
    await siapBeli(Array.from({ length: 500 }, (_, i) => tagihan({ tagihanId: `t${i}`, nomor: `INV/${i}`, total: 1_000, sisa: 0 })));
    expect(screen.getByText(/Hanya 500 baris pertama/)).toBeTruthy();
    expect(totalBeli()).toBe("500 tagihan · Total Rp 500.000 · Sisa Rp 0 · hanya dari baris yang dimuat");
  });
});
