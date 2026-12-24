// [rev 3.56] Biaya, Kas kantor, Gaji and Keuangan: one press is one record, also when the button is pressed again around the answer, and the notice
// stays; the same amount entered again on purpose is a second one; a refusal that lands after the screen was left is told once when it is opened
// again. Every name and number is invented.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kunciBaru } from "../src/data/kirim.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { CV, SEKARANG } from "./bantu.ts";
import { hitung, ke, kiriman, SAAT, siapLayar, tekanLagiSaat, tekanTerus, teksAlert, tolakSetelahPergi, type U } from "./tekan-bantu.tsx";

const PEMILIK = "pemilik@contoh.test";
type M = Record<string, unknown>;
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: SEKARANG }); });
afterEach(() => { vi.useRealTimers(); });

async function aksi(a: AdapterPalsu, nama: string, muatan: M) {
  const j = await a.aksiSekali(nama, CV, kunciBaru(), { versi: 1, ...muatan });
  expect(j.ok, JSON.stringify([nama, j.kode, j.rincian])).toBe(true);
  return j.data as M;
}
const modal = (a: AdapterPalsu) => aksi(a, "catat_uang_pemilik", { jenis: "setoran_modal", tempat: "kas", jumlah: 10_000_000, catatan: "Modal kas kantor" });
const saldoKas = async (a: AdapterPalsu) => (await a.saldoKasKantor(CV)).saldo;
const ada = (teks: string | RegExp) => screen.queryByText(teks) !== null;
const isi = async (u: U, d: HTMLElement, label: string, teks: string) => { const k = within(d).getByLabelText(label); await u.clear(k); await u.type(k, teks); };
const klik = async (u: U, nama: string) => {
  await waitFor(() => expect((screen.getByRole("button", { name: nama }) as HTMLButtonElement).disabled).toBe(false));
  await u.click(screen.getByRole("button", { name: nama }));
};
const grup = (nama: string) => screen.findByRole("group", { name: nama });
const tanpaGrup = (nama: string) => () => screen.queryByRole("group", { name: nama }) === null;

async function isiBiaya(u: U) {
  await klik(u, "Catat biaya");
  const f = await grup("Catat biaya");
  const pilih = within(f).getByLabelText("Kategori") as HTMLSelectElement;
  await waitFor(() => expect(pilih.options.length).toBeGreaterThan(1));
  await u.selectOptions(pilih, pilih.options[1]!.value);
  await isi(u, f, "Jumlah", "50000");
  await isi(u, f, "Catatan", "Contoh catatan");
}

describe("Biaya: a second press around the answer", () => {
  it("one second press at each single moment after the ok: never a second expense; the same one on purpose is new", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/biaya", async (x) => { x.kantor.tambahKategori(CV, "Listrik Contoh"); await modal(x); });
    let n = 0;
    for (const k of SAAT) {
      await isiBiaya(u);
      await tekanLagiSaat(a, "catat_biaya", "Simpan", k, tanpaGrup("Catat biaya"));
      n++;
      expect([k, ...hitung(a, "catat_biaya"), await saldoKas(a)]).toEqual([k, n, n, 10_000_000 - n * 50_000]);
    }
  }, 60_000);

  it("Catat, Ubah kategori, Batalkan and a new category, pressed again and again: once each, and the notice stays", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/biaya", async (x) => { x.kantor.tambahKategori(CV, "Listrik Contoh"); await modal(x); });
    await isiBiaya(u);
    await tekanTerus("Simpan", tanpaGrup("Catat biaya"));
    expect(hitung(a, "catat_biaya")).toEqual([1, 1]);
    expect(ada("Biaya dicatat")).toBe(true);
    await klik(u, "Ubah kategori");
    await u.selectOptions(await screen.findByLabelText("Kategori baru"), "");
    await tekanTerus("Simpan", () => screen.queryByLabelText("Kategori baru") === null);
    expect(hitung(a, "tandai_kategori_biaya")).toEqual([1, 1]);
    await klik(u, "Batalkan biaya");
    await isi(u, (await grup("Batalkan biaya")), "Alasan", "Salah catat");
    await tekanTerus("Batalkan biaya", () => screen.queryByLabelText("Alasan") === null, 'fieldset[aria-label="Batalkan biaya"]');
    expect(kiriman(a, "batalkan_biaya")).toHaveLength(1);
    expect(await saldoKas(a)).toBe(10_000_000);
    expect(teksAlert()).toEqual([]);
    await u.click(screen.getByRole("tab", { name: "Kategori" }));
    await klik(u, "Tambah kategori");
    await u.type(await screen.findByLabelText("Nama"), "Internet Contoh");
    await tekanTerus("Simpan", () => screen.queryByLabelText("Nama") === null);
    expect(hitung(a, "simpan_kategori_biaya")).toEqual([1, 1]);
  }, 60_000);
});

describe("Kas kantor: a second press around the answer", () => {
  const isiPindah = async (u: U) => {
    await klik(u, "Pindah uang");
    const f = await grup("Pindah uang");
    await u.selectOptions(within(f).getByLabelText("Dari"), "kas");
    await u.selectOptions(within(f).getByLabelText("Ke"), "rekening");
    await isi(u, f, "Jumlah", "100000");
  };
  it("Pindah uang Rp 100.000: one transfer at every moment; on purpose a second one", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/kas-kantor", modal);
    let n = 0;
    for (const k of SAAT) {
      await isiPindah(u);
      await tekanLagiSaat(a, "pindah_uang", "Simpan", k, tanpaGrup("Pindah uang"));
      n++;
      expect([k, ...hitung(a, "pindah_uang"), await saldoKas(a)]).toEqual([k, n, n, 10_000_000 - n * 100_000]);
    }
    await isiPindah(u);
    await tekanTerus("Simpan", tanpaGrup("Pindah uang"));
    expect(hitung(a, "pindah_uang")).toEqual([n + 1, n + 1]);
    expect(ada("Pindah uang dicatat")).toBe(true);
  }, 60_000);

  it("a refusal that lands after leaving is told once", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/kas-kantor", modal);
    await isiPindah(u);
    await isi(u, await grup("Pindah uang"), "Catatan", "ke bank");
    await tolakSetelahPergi(a, "pindah_uang", {
      kirim: () => klik(u, "Simpan"), pergi: () => ke(u, "Biaya"), kembali: () => ke(u, "Kas kantor"),
      teks: "Belum tercatat: Pindah uang Rp 100.000 dari Kas kantor ke Rekening, ke bank",
    });
  }, 60_000);
});

describe("Gaji: a second press around the answer", () => {
  it("a slip made, paid once (4.000.000), cancelled once", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/gaji", async (x) => {
      await modal(x);
      x.gaji.tambahKaryawan(CV, { nama: "Andi Contoh", jabatan: "Gudang", gajiPokok: 3_000_000, uangHadirPerHari: 50_000 });
    });
    await klik(u, "Buat slip Andi Contoh");
    const f = await grup("Buat slip");
    await isi(u, f, "Hari kerja", "22");
    await isi(u, f, "Hari hadir", "20");
    await tekanTerus("Simpan", tanpaGrup("Buat slip"));
    expect(hitung(a, "simpan_slip_gaji")).toEqual([1, 1]);
    expect(ada("Slip gaji Andi Contoh disimpan")).toBe(true);
    await klik(u, "Bayar gaji");
    await grup("Bayar gaji");
    await tekanTerus("Bayar", tanpaGrup("Bayar gaji"));
    expect(hitung(a, "bayar_gaji")).toEqual([1, 1]);
    expect(await saldoKas(a)).toBe(6_000_000);
    expect(ada(/^Gaji Desember 2026 dibayar: 1 slip/)).toBe(true);
    await klik(u, "Lihat slip Andi Contoh");
    await klik(u, "Batalkan slip");
    await isi(u, await grup("Batalkan slip"), "Alasan", "Hari hadir salah");
    await tekanTerus("Batalkan slip", tanpaGrup("Batalkan slip"));
    expect(kiriman(a, "batalkan_slip_gaji")).toHaveLength(1);
    expect(await saldoKas(a)).toBe(10_000_000);
  }, 60_000);

  it("a refusal that lands after leaving is told once", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/gaji", (x) => { x.gaji.tambahKaryawan(CV, { nama: "Andi Contoh", gajiPokok: 3_000_000, uangHadirPerHari: 50_000 }); });
    await klik(u, "Buat slip Andi Contoh");
    const f = await grup("Buat slip");
    await isi(u, f, "Hari kerja", "22");
    await isi(u, f, "Hari hadir", "20");
    await tolakSetelahPergi(a, "simpan_slip_gaji", {
      kirim: () => klik(u, "Simpan"), pergi: () => ke(u, "Biaya"), kembali: () => ke(u, "Gaji karyawan"), teks: "Belum tercatat: Slip gaji Andi Contoh · Desember 2026",
    });
  }, 60_000);
});

describe("Keuangan: a second press around the answer", () => {
  it("a loan recorded once, marked lunas once (also while the list is read again); a second loan of the same lender on purpose", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/keuangan");
    const tambah = async () => {
      await klik(u, "Tambah pinjaman");
      await u.type(await screen.findByLabelText("Pemberi pinjaman"), "Bank Contoh");
      fireEvent.change(screen.getByLabelText("Tanggal pinjaman"), { target: { value: "2026-12-05" } });
      await tekanTerus("Simpan pinjaman", () => screen.queryByLabelText("Pemberi pinjaman") === null);
    };
    await tambah();
    expect(hitung(a, "simpan_pinjaman")).toEqual([1, 1]);
    const tombol = await screen.findByRole("button", { name: "Tandai lunas Bank Contoh" });
    // the list is read again slowly: the row still offers "Tandai lunas"
    const asli = a.daftarPinjaman.bind(a);
    let lepas!: () => void;
    const t = new Promise<void>((r) => { lepas = r; });
    a.daftarPinjaman = async (x) => { await t; return asli(x); };
    await tekanTerus("Tandai lunas Bank Contoh", () => ada("Pinjaman ditandai lunas"));
    expect((tombol as HTMLButtonElement).disabled).toBe(true);
    lepas();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Tandai lunas Bank Contoh" })).toBeNull());
    expect(hitung(a, "simpan_pinjaman")).toEqual([2, 2]);
    expect(teksAlert()).toEqual([]);
    await tambah();
    expect(hitung(a, "simpan_pinjaman")).toEqual([3, 3]);
    expect(await asli(CV)).toHaveLength(2);
  }, 60_000);

  it("an asset recorded once; a refusal that lands after leaving is told once", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/keuangan");
    const isiAset = async () => {
      await klik(u, "Tambah aset");
      await u.type(await screen.findByLabelText("Nama aset"), "Rak Besi Uji");
      fireEvent.change(screen.getByLabelText("Tanggal perolehan"), { target: { value: "2026-12-05" } });
      await u.type(screen.getByLabelText("Harga perolehan"), "4000000");
      await u.type(screen.getByLabelText("Umur komersial (bulan)"), "48");
      await u.selectOptions(screen.getByLabelText("Bayar dari"), "rekening");
      await u.type(screen.getByLabelText("Catatan pembayaran"), "Transfer rak");
    };
    await isiAset();
    await tekanTerus("Simpan aset", () => screen.queryByLabelText("Nama aset") === null);
    expect(hitung(a, "simpan_aset_tetap")).toEqual([1, 1]);
    expect(await a.daftarAsetTetap(CV)).toHaveLength(1);
    await isiAset();
    await tolakSetelahPergi(a, "simpan_aset_tetap", {
      kirim: () => klik(u, "Simpan aset"), pergi: () => ke(u, "Biaya"), kembali: () => ke(u, "Keuangan"), teks: "Belum tercatat: Aset tetap Rak Besi Uji",
    });
  }, 60_000);
});
