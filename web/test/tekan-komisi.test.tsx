// [rev 3.56] Komisi tukang: one press is one payment (or one cancellation), also when the button is pressed again around the answer; the same part of a
// balance once more on purpose is a second payment. Every name and number is invented.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { potongKomisi } from "@pos/hitung";
import { kunciBaru } from "../src/data/kirim.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { CV } from "./bantu.ts";
import { hitung, siapLayar, tekanTerus, teksAlert } from "./tekan-bantu.tsx";

const FEB = new Date("2027-02-02T03:00:00Z");
const ANDI = "0c0f0000-0000-4000-8000-c00000000001";
type M = Record<string, unknown>;
type Dalam = { pelanggan: { id: string; jenisIdentitas: string | null; nomorIdentitas: string | null }[]; nota: M[] };

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); });
afterEach(() => { vi.useRealTimers(); });

async function aksi(a: AdapterPalsu, nama: string, muatan: M) {
  const j = await a.aksiSekali(nama, CV, kunciBaru(), { versi: 1, ...muatan });
  expect(j.ok, JSON.stringify([nama, j.kode, j.rincian])).toBe(true);
}
/** Pak Andi has a NIK; the drawer is open with Rp 500.000. */
async function dunia(a: AdapterPalsu) {
  const p = (a as unknown as Dalam).pelanggan.find((x) => x.id === ANDI)!;
  p.jenisIdentitas = "nik"; p.nomorIdentitas = "3201010101010001";
  await aksi(a, "buka_sesi_kas", { modal_awal: 500_000 });
}
/** ... and a commission of Rp 300.000 of an earlier nota. */
async function saldo300(a: AdapterPalsu) {
  await dunia(a);
  (a as unknown as Dalam).nota.push({
    id: "d0000000-0000-4000-8000-000000000001", nomor: "N-0001", tanggal: "2027-01-20", toko_id: CV, status: "aktif", pelanggan_id: "00000000-0000-4000-8000-000000000001",
    pembeli: { nama: "Pembeli Contoh" }, total: 3_000_000, proyek_id: null, baris: [], pembayaran: [], jenis_nota: "eceran", komisi: { penerima_id: ANDI, jumlah: 300_000 },
    kasir_uid: "uid-kasir-1", kasir_nama: "Sari Kasir",
  });
}
const saldo = (a: AdapterPalsu) => Number(a.komisi.saldo(CV, ANDI));
const laci = async (a: AdapterPalsu) => (await a.sesiKasAktif(CV)).sesi!.uangSeharusnya;
const NETO = potongKomisi(40_000, 50, 500).neto;   // 39.000

describe("Komisi: a second press around the answer", () => {
  it.each([["the owner's Saldo", "pemilik@contoh.test", "Saldo"], ["the cashier's Belum dibayar", "kasir@contoh.test", "Belum dibayar"]])(
    "%s: Rp 40.000 of Rp 300.000 leaves the drawer once per press, and a second Rp 40.000 on purpose is paid too", async (_n, email, tab) => {
      const { a, u } = await siapLayar(email, "/komisi", saldo300, FEB);
      await u.click(await screen.findByRole("tab", { name: tab }));
      for (const n of [1, 2]) {
        await u.click(await screen.findByRole("button", { name: /^Bayar/ }));
        const d = await screen.findByRole("dialog", { name: "Bayar komisi Pak Andi Tukang" });
        const jumlah = within(d).getByLabelText("Jumlah (bruto)");
        await waitFor(() => expect(within(d).queryByText(/Memuat pengaturan pajak/)).toBeNull());
        if (tab === "Saldo") await u.selectOptions(within(d).getByLabelText("Dibayar dari"), "laci");
        await u.clear(jumlah);
        await u.type(jumlah, "40000");
        await tekanTerus("Bayar", () => screen.queryByRole("dialog") === null && screen.queryByText(/^Komisi Pak Andi Tukang dibayar: Rp 39\.000/) !== null, '[role="dialog"]');
        expect(hitung(a, "bayar_komisi")).toEqual([n, n]);
        expect(saldo(a)).toBe(300_000 - n * 40_000);
        expect(await laci(a)).toBe(500_000 - n * NETO);
        expect(teksAlert()).toEqual([]);
      }
    }, 60_000);

  it("Batalkan pembayaran: cancelled once, the money is back once", async () => {
    const { a, u } = await siapLayar("pemilik@contoh.test", "/komisi", async (x) => {
      await saldo300(x);
      await aksi(x, "bayar_komisi", { penerima_id: ANDI, bruto: 40_000, tempat: "laci", nota_id: null, catatan: null, neto_tampil: NETO, saldo_tampil: 300_000 });
    }, FEB);
    await u.click(await screen.findByRole("tab", { name: "Pembayaran" }));
    await screen.findByRole("button", { name: "Muat" });
    for (const l of ["Dari", "Sampai"]) fireEvent.change(screen.getByLabelText(l), { target: { value: "2027-02-02" } });
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await u.click(await screen.findByRole("button", { name: "Batalkan" }));
    await u.type(within(await screen.findByRole("dialog")).getByLabelText("Alasan"), "Salah orang");
    await tekanTerus("Batalkan pembayaran", () => screen.queryByRole("dialog") === null && screen.queryByText(/dibatalkan\. Uang kembali ke/) !== null, '[role="dialog"]');
    expect(hitung(a, "batalkan_bayar_komisi")).toEqual([1, 1]);
    expect(saldo(a)).toBe(300_000);
    expect(await laci(a)).toBe(500_000);
  }, 60_000);

  it("the panel after the sale: Bayar dari laci once", async () => {
    // (an hour later: the app remembers the payments above, and a sale of before them would be offered no payment)
    const SORE = new Date(FEB.getTime() + 3_600_000);
    vi.setSystemTime(SORE);
    const { a, u } = await siapLayar("kasir@contoh.test", "/kasir", async (x) => {
      await dunia(x);
      await aksi(x, "simpan_proyek", { proyek: { nama: "Rumah Contoh Adib", tukang_id: ANDI, pemilik_rumah: "Pak Adib Contoh" } });
    }, SORE);
    const cari = await screen.findByRole("textbox", { name: "Cari barang" });
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await u.type(cari, "HPL-0001");
    await screen.findByRole("option", { name: /HPL Putih/ });
    await u.keyboard("{Enter}");
    await screen.findByTestId("baris-keranjang");
    await u.click(screen.getByRole("button", { name: "Proyek" }));
    await u.click(await within(await screen.findByRole("dialog", { name: "Pilih proyek" })).findByRole("button", { name: /Rumah Contoh Adib/ }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Pilih proyek" })).toBeNull());
    await u.click(await screen.findByRole("button", { name: "Lihat" }));
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toMatch(/Rp/));
    await u.click(screen.getByRole("button", { name: "Proses (F9)" }));
    const p = await screen.findByRole("region", { name: "Untuk tukang" });
    const sebelum = await laci(a);
    await u.click(within(p).getByRole("button", { name: "Buka" }));
    const bruto = saldo(a);
    expect(bruto).toBeGreaterThan(0);
    await tekanTerus("Bayar dari laci", () => within(p).queryByText(/^Komisi sudah dibayar/) !== null);
    expect(hitung(a, "bayar_komisi")).toEqual([1, 1]);
    expect(saldo(a)).toBe(0);
    expect(await laci(a)).toBe(sebelum - potongKomisi(bruto, 50, 500).neto);
  }, 60_000);
});
