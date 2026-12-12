// [rev 3.45] (decision 325) The Keuangan screen (owner only): the opening position, the fixed assets and the loans. Each form saves the right
// payload, a refusal shows its message, a kasir sees nothing of it, and a save whose answer is lost is sent again under the same key and
// lands once. Every name and number is invented.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PESAN_KODE } from "@pos/kontrak";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG } from "./bantu.ts";

type M = Record<string, unknown>;
afterEach(() => vi.restoreAllMocks());

async function siap(email = "pemilik@contoh.test", sebelum?: (a: AdapterPalsu) => Promise<void>) {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk(email, "sandi123");
  await sebelum?.(a);
  render(
    <MemoryRouter initialEntries={["/keuangan"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  return a;
}
const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
const aksi = (a: AdapterPalsu, nama: string, m: M) => a.aksiSekali(nama, CV, kunciBaru(), { versi: 1, ...m });
const kartu = (nama: string) => within(screen.getByRole("region", { name: nama }));
const tanggal = (label: string, v: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: v } });
const pinjamanAwal = (a: AdapterPalsu, p: M = {}) => aksi(a, "simpan_pinjaman", { pinjaman: { id: null, pemberi: "Bank Contoh", tanggal: "2026-06-01", saldo_awal: 5_000_000, ...p } });
const asetAwal = (a: AdapterPalsu, o: M = {}) => aksi(a, "simpan_aset_tetap", { aset_tetap: { id: null, nama: "Mobil Boks Uji", tanggal_perolehan: "2026-06-01", harga_perolehan: 120_000_000,
  kelompok_fiskal: "2", umur_komersial_bulan: 96, metode_fiskal: "saldo_menurun", akumulasi_komersial_awal: 7_500_000, akumulasi_fiskal_awal: 15_000_000, ...o } });

describe("who sees Keuangan", () => {
  it("a kasir has no menu entry and the route says it is for the pemilik; the pemilik has both", async () => {
    await siap("kasir@contoh.test");
    expect(await screen.findByText("Hanya pemilik yang boleh membuka halaman Keuangan.")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Aset tetap" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Keuangan" })).toBeNull();
  });
  it("the pemilik sees the three sections and the empty words", async () => {
    await siap();
    expect(await screen.findByText("Saldo awal neraca belum diisi.")).toBeTruthy();
    expect(screen.getByText("Belum ada aset tetap.")).toBeTruthy();
    expect(screen.getByText("Belum ada pinjaman.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Keuangan" })).toBeTruthy();
  });
});

describe("Saldo awal neraca", () => {
  it("saves the bank balance and the lines as one new version, then shows the latest", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await screen.findByText("Saldo awal neraca belum diisi.");
    await u.click(screen.getByRole("button", { name: "Isi saldo awal" }));
    await u.type(screen.getByLabelText("Saldo bank"), "5000000");
    await u.click(screen.getByRole("button", { name: "Tambah baris" }));
    await u.selectOptions(screen.getByLabelText("Jenis baris 1"), "utang_lain");
    await u.type(screen.getByLabelText("Nama baris 1"), "Utang listrik");
    await u.type(screen.getByLabelText("Jumlah baris 1"), "250000");
    await u.click(screen.getByRole("button", { name: "Simpan saldo awal" }));
    expect(await screen.findByText("Saldo awal neraca disimpan")).toBeTruthy();
    expect(log(a, "simpan_saldo_awal_neraca")[0]!.muatan).toEqual({ versi: 1, saldo_bank: 5_000_000, baris: [{ jenis: "utang_lain", nama: "Utang listrik", jumlah: 250_000 }] });
    const sa = await screen.findByTestId("saldo-awal");
    expect(sa.textContent).toContain("Versi 1");
    expect(sa.textContent).toContain("Utang listrik");
    // a second save is version 2 and starts from the first
    await u.click(screen.getByRole("button", { name: "Ubah saldo awal" }));
    expect((screen.getByLabelText("Nama baris 1") as HTMLInputElement).value).toBe("Utang listrik");
    await u.click(screen.getByRole("button", { name: "Hapus baris 1" }));
    await u.click(screen.getByRole("button", { name: "Simpan saldo awal" }));
    await waitFor(() => expect(screen.getByTestId("saldo-awal").textContent).toContain("Versi 2"));
    expect(log(a, "simpan_saldo_awal_neraca")[1]!.muatan).toMatchObject({ baris: [] });
  });
  it("a line without a name is stopped at the device, nothing is sent", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await u.click(await screen.findByRole("button", { name: "Isi saldo awal" }));
    await u.click(screen.getByRole("button", { name: "Tambah baris" }));
    await u.type(screen.getByLabelText("Jumlah baris 1"), "1000");
    await u.click(screen.getByRole("button", { name: "Simpan saldo awal" }));
    expect(await screen.findByText("Isi nama pada baris 1.")).toBeTruthy();
    expect(log(a, "simpan_saldo_awal_neraca")).toHaveLength(0);
  });
});

describe("Aset tetap", () => {
  it("adds an asset owned before the first selling day with its depreciation, and no payment", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await u.click(await screen.findByRole("button", { name: "Tambah aset" }));
    await u.type(screen.getByLabelText("Nama aset"), "Mobil Boks Uji");
    tanggal("Tanggal perolehan", "2026-06-01");
    await u.type(screen.getByLabelText("Harga perolehan"), "120000000");
    await u.selectOptions(screen.getByLabelText("Kelompok fiskal"), "2");
    await u.selectOptions(screen.getByLabelText("Metode fiskal"), "saldo_menurun");
    await u.type(screen.getByLabelText("Umur komersial (bulan)"), "96");
    await u.type(screen.getByLabelText("Penyusutan komersial yang sudah diambil"), "7500000");
    await u.type(screen.getByLabelText("Penyusutan fiskal yang sudah diambil"), "15000000");
    expect(screen.queryByLabelText("Bayar dari")).toBeNull();
    await u.click(screen.getByRole("button", { name: "Simpan aset" }));
    expect(await screen.findByText("Aset tetap disimpan")).toBeTruthy();
    expect(log(a, "simpan_aset_tetap")[0]!.muatan).toEqual({ versi: 1, aset_tetap: { id: null, nama: "Mobil Boks Uji", tanggal_perolehan: "2026-06-01", harga_perolehan: 120_000_000,
      kelompok_fiskal: "2", umur_komersial_bulan: 96, metode_fiskal: "saldo_menurun", akumulasi_komersial_awal: 7_500_000, akumulasi_fiskal_awal: 15_000_000 } });
    expect((await screen.findAllByTestId("aset-baris"))[0]!.textContent).toContain("Mobil Boks Uji");
  });
  it("an asset bought now is paid from the drawer or the bank account in the same save", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await u.click(await screen.findByRole("button", { name: "Tambah aset" }));
    await u.type(screen.getByLabelText("Nama aset"), "Rak Besi Uji");
    tanggal("Tanggal perolehan", "2026-12-07");
    await u.type(screen.getByLabelText("Harga perolehan"), "4000000");
    await u.type(screen.getByLabelText("Umur komersial (bulan)"), "48");
    expect(screen.queryByLabelText("Penyusutan komersial yang sudah diambil")).toBeNull();
    await u.click(screen.getByRole("button", { name: "Simpan aset" }));
    expect(await screen.findByText("Isi catatan pembayaran.")).toBeTruthy();
    expect(log(a, "simpan_aset_tetap")).toHaveLength(0);
    await u.selectOptions(screen.getByLabelText("Bayar dari"), "rekening");
    await u.type(screen.getByLabelText("Catatan pembayaran"), "Transfer rak");
    await u.click(screen.getByRole("button", { name: "Simpan aset" }));
    expect(await screen.findByText("Aset tetap disimpan")).toBeTruthy();
    expect(log(a, "simpan_aset_tetap")[0]!.muatan).toMatchObject({ aset_tetap: { id: null, tanggal_perolehan: "2026-12-07", harga_perolehan: 4_000_000, metode_fiskal: "garis_lurus" },
      bayar: { tempat: "rekening", jumlah: 4_000_000, catatan: "Transfer rak" } });
  });
  it("a refusal shows its message and keeps the form (the drawer is not open for a laci payment)", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await u.click(await screen.findByRole("button", { name: "Tambah aset" }));
    await u.type(screen.getByLabelText("Nama aset"), "Rak Besi Uji");
    tanggal("Tanggal perolehan", "2026-12-07");
    await u.type(screen.getByLabelText("Harga perolehan"), "4000000");
    await u.type(screen.getByLabelText("Umur komersial (bulan)"), "48");
    await u.type(screen.getByLabelText("Catatan pembayaran"), "Tunai rak");
    await u.click(screen.getByRole("button", { name: "Simpan aset" }));
    expect(await screen.findByText(PESAN_KODE.SESI_KAS_BELUM_DIBUKA!)).toBeTruthy();
    expect((screen.getByLabelText("Nama aset") as HTMLInputElement).value).toBe("Rak Besi Uji");
    expect(log(a, "simpan_aset_tetap")).toHaveLength(1);
  });
  it("a paid asset can change its name only; the screen says so", async () => {
    const u = userEvent.setup();
    const a = await siap(undefined, async (x) => {
      await aksi(x, "buka_sesi_kas", { modal_awal: 100_000 });
      const j = await aksi(x, "simpan_aset_tetap", { aset_tetap: { id: null, nama: "Rak Besi Uji", tanggal_perolehan: "2026-12-07", harga_perolehan: 4_000_000, kelompok_fiskal: "1", umur_komersial_bulan: 48, metode_fiskal: "garis_lurus" },
        bayar: { tempat: "laci", jumlah: 4_000_000, catatan: "Tunai rak" } });
      expect(j.ok).toBe(true);
    });
    await u.click(await screen.findByRole("button", { name: "Ubah Rak Besi Uji" }));
    expect(screen.getByText("Aset ini sudah dibayar atau dilepas; hanya nama yang bisa diubah.")).toBeTruthy();
    expect(screen.queryByLabelText("Harga perolehan")).toBeNull();
    await u.clear(screen.getByLabelText("Nama aset"));
    await u.type(screen.getByLabelText("Nama aset"), "Rak Besi Gudang");
    await u.click(screen.getByRole("button", { name: "Simpan aset" }));
    expect(await screen.findByText("Aset tetap disimpan")).toBeTruthy();
    expect(log(a, "simpan_aset_tetap").at(-1)!.muatan).toEqual({ versi: 1, aset_tetap: { id: expect.any(String), nama: "Rak Besi Gudang" } });
    expect((await screen.findAllByTestId("aset-baris"))[0]!.textContent).toContain("Rak Besi Gudang");
  });
  it("Lepas aset: a sale with a price goes to the chosen place; the asset shows as released and cannot be released again", async () => {
    const u = userEvent.setup();
    const a = await siap(undefined, async (x) => { expect((await asetAwal(x)).ok).toBe(true); });
    await u.click(await screen.findByRole("button", { name: "Lepas Mobil Boks Uji" }));
    await u.type(screen.getByLabelText("Harga jual"), "50000000");
    await u.selectOptions(screen.getByLabelText("Uang masuk ke"), "rekening");
    await u.click(screen.getByRole("button", { name: "Lepas aset" }));
    expect(await screen.findByText("Isi catatan.")).toBeTruthy();
    await u.type(screen.getByLabelText("Catatan lepas aset"), "Dijual ke pembeli uji");
    await u.click(screen.getByRole("button", { name: "Lepas aset" }));
    expect(await screen.findByText("Aset dilepas")).toBeTruthy();
    expect(log(a, "lepas_aset_tetap")[0]!.muatan).toEqual({ versi: 1, aset_tetap_id: expect.any(String), harga_jual: 50_000_000, tempat: "rekening", catatan: "Dijual ke pembeli uji" });
    await waitFor(() => expect(screen.getByTestId("aset-baris").textContent).toContain("Dilepas"));
    expect(screen.queryByRole("button", { name: "Lepas Mobil Boks Uji" })).toBeNull();
  });
});

describe("Pinjaman", () => {
  it("adds a loan with its opening balance and lists it with the balance", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await u.click(await screen.findByRole("button", { name: "Tambah pinjaman" }));
    await u.type(screen.getByLabelText("Pemberi pinjaman"), "Bank Contoh");
    tanggal("Tanggal pinjaman", "2026-06-01");
    await u.type(screen.getByLabelText("Saldo awal (sisa utang pada hari pertama jual)"), "5000000");
    await u.click(screen.getByRole("button", { name: "Simpan pinjaman" }));
    expect(await screen.findByText("Pinjaman disimpan")).toBeTruthy();
    expect(log(a, "simpan_pinjaman")[0]!.muatan).toEqual({ versi: 1, pinjaman: { id: null, pemberi: "Bank Contoh", tanggal: "2026-06-01", saldo_awal: 5_000_000, catatan: null } });
    const baris = await screen.findByTestId("pinjaman-baris");
    expect(baris.textContent).toContain("Bank Contoh");
    expect(baris.textContent).toContain("Berjalan");
  });
  it("Tandai lunas with a balance is refused with its message; at balance 0 it marks the loan paid", async () => {
    const u = userEvent.setup();
    const a = await siap(undefined, async (x) => { expect((await pinjamanAwal(x, { saldo_awal: 1000 })).ok).toBe(true); });
    await u.click(await screen.findByRole("button", { name: "Tandai lunas Bank Contoh" }));
    expect(await screen.findByText(PESAN_KODE.PINJAMAN_BELUM_LUNAS!)).toBeTruthy();
    expect(log(a, "simpan_pinjaman").at(-1)!.muatan).toEqual({ versi: 1, pinjaman: { id: expect.any(String), lunas: true } });
    const p = (await a.daftarPinjaman(CV))[0]!;
    expect((await aksi(a, "catat_uang_pemilik", { jenis: "bayar_pinjaman", tempat: "rekening", jumlah: 1000, catatan: "Lunasi", pinjaman_id: p.id })).ok).toBe(true);
    await u.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(() => expect(screen.getByTestId("pinjaman-baris").textContent).toContain("Berjalan"));
    await u.click(screen.getByRole("button", { name: "Tandai lunas Bank Contoh" }));
    expect(await screen.findByText("Pinjaman ditandai lunas")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("pinjaman-baris").textContent).toContain("Lunas"));
    expect(screen.queryByRole("button", { name: "Tandai lunas Bank Contoh" })).toBeNull();
  });
  it("Ubah starts from the stored loan and sends the id", async () => {
    const u = userEvent.setup();
    const a = await siap(undefined, async (x) => { expect((await pinjamanAwal(x)).ok).toBe(true); });
    await u.click(await screen.findByRole("button", { name: "Ubah pinjaman Bank Contoh" }));
    expect((screen.getByLabelText("Pemberi pinjaman") as HTMLInputElement).value).toBe("Bank Contoh");
    await u.clear(screen.getByLabelText("Pemberi pinjaman"));
    await u.type(screen.getByLabelText("Pemberi pinjaman"), "Bank Baru");
    await u.click(screen.getByRole("button", { name: "Simpan pinjaman" }));
    expect(await screen.findByText("Pinjaman disimpan")).toBeTruthy();
    expect(log(a, "simpan_pinjaman").at(-1)!.muatan).toMatchObject({ pinjaman: { id: expect.any(String), pemberi: "Bank Baru", saldo_awal: 5_000_000 } });
  });
});

describe("one key per save", () => {
  /** What the database stored: the answers of the first sends are lost after it applied them. */
  function hilangkanJawaban(a: AdapterPalsu, nama: string) {
    const asli = a.aksiSekali.bind(a);
    const kontrol = { putus: true };
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== nama || !kontrol.putus) return asli(ak, toko, kunci, muatan);
      await asli(ak, toko, kunci, muatan);
      throw new GalatTransport("Failed to fetch");
    });
    return kontrol;
  }
  it("a loan whose answer was lost is frozen, then Kirim ulang sends the same key and payload and it lands once", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const k = hilangkanJawaban(a, "simpan_pinjaman");
    await u.click(await screen.findByRole("button", { name: "Tambah pinjaman" }));
    await u.type(screen.getByLabelText("Pemberi pinjaman"), "Bank Contoh");
    tanggal("Tanggal pinjaman", "2026-06-01");
    await u.click(screen.getByRole("button", { name: "Simpan pinjaman" }));
    expect(await screen.findByText(/Pengiriman belum pasti/, undefined, { timeout: 15_000 })).toBeTruthy();
    // frozen: the form cannot be edited or closed
    expect((screen.getByLabelText("Pemberi pinjaman") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Batal" }) as HTMLButtonElement).disabled).toBe(true);
    expect(new Set(log(a, "simpan_pinjaman").map((l) => l.kunci)).size).toBe(1);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText("Pinjaman disimpan")).toBeTruthy();
    const kirim = log(a, "simpan_pinjaman");
    expect(new Set(kirim.map((l) => l.kunci)).size).toBe(1);
    expect(new Set(kirim.map((l) => JSON.stringify(l.muatan))).size).toBe(1);
    expect(await a.daftarPinjaman(CV)).toHaveLength(1);
  }, 30_000);
  it("a refusal keeps the key: the corrected form goes under the same key", async () => {
    const u = userEvent.setup();
    const a = await siap(undefined, async (x) => { expect((await pinjamanAwal(x, { saldo_awal: 1000 })).ok).toBe(true); });
    await u.click(await screen.findByRole("button", { name: "Tandai lunas Bank Contoh" }));
    await screen.findByText(PESAN_KODE.PINJAMAN_BELUM_LUNAS!);
    const p = (await a.daftarPinjaman(CV))[0]!;
    await aksi(a, "catat_uang_pemilik", { jenis: "bayar_pinjaman", tempat: "rekening", jumlah: 1000, catatan: "Lunasi", pinjaman_id: p.id });
    await u.click(screen.getByRole("button", { name: "Tandai lunas Bank Contoh" }));
    expect(await screen.findByText("Pinjaman ditandai lunas")).toBeTruthy();
    const lunas = log(a, "simpan_pinjaman").filter((l) => (l.muatan.pinjaman as M).lunas === true);
    expect(lunas).toHaveLength(2);
    expect(new Set(lunas.map((l) => l.kunci)).size).toBe(1);
  });
});
