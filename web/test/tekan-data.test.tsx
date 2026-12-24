// [rev 3.56] The master data and the lists worked off one by one (Barang, Supplier, Karyawan, Pelanggan, Cek faktur, Coretax, PPN masukan, proyek,
// Daftar cetak, Ditahan): one press is one request, also when the button is pressed again around the answer or before the list is read again; a
// refusal that lands after the screen was left is told once when it is opened again. Every name and number is invented.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { KODE_HITUNG_PALSU } from "../src/data/palsu-hitung.ts";
import { Hitung } from "../src/hal/Hitung.tsx";
import { CV, muatanTunai, satuanDari, SEKARANG } from "./bantu.ts";
import { hitung, ke, siapLayar, simpananNiat, tekanTerus, teksAlert, tolakSetelahPergi, type U } from "./tekan-bantu.tsx";

const PEMILIK = "pemilik@contoh.test";
const LAMINASI = "0c0f0000-0000-4000-8000-5e0000000001";
const ANDI = "0c0f0000-0000-4000-8000-c00000000001";
type M = Record<string, unknown>;

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: SEKARANG }); });
afterEach(() => { vi.useRealTimers(); });

const ada = (teks: string | RegExp) => screen.queryByText(teks) !== null;
async function aksi(a: AdapterPalsu, nama: string, muatan: M) {
  const j = await a.aksiSekali(nama, CV, kunciBaru(), { versi: 1, ...muatan });
  expect(j.ok, JSON.stringify([nama, j.kode, j.rincian])).toBe(true);
  return j.data as Record<string, M>;
}
/** 10 x 150.000 from the PKP supplier: PPN 165.000. */
const beli = (a: AdapterPalsu, nomor: string, tanggal: string) => satuanDari(a, CV, "HPL-0001").then((s) => aksi(a, "simpan_pembelian", {
  supplier_id: LAMINASI, supplier_pkp: null, nomor_nota: nomor, tanggal_nota: tanggal, tanggal_terima: tanggal, cara_bayar: "tempo", jatuh_tempo: null, harga_termasuk_ppn: false,
  total_tampil: 1_665_000, catatan: null, faktur: null, kas_tunai: [], bayar: null, baris: [{ barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty: "10", harga_satuan: 150_000 }],
})).then((d) => String(d.pembelian!.id));
const ganti = async (u: U, label: string | RegExp, teks: string) => { const e = screen.getByLabelText(label, { selector: "input" }); await u.clear(e); await u.type(e, teks); };

describe("master data: a second press around the answer", () => {
  it("Barang: an item's change and its price, once each; a second change on purpose is saved too", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/barang");
    for (const [n, nama] of [[1, "HPL Contoh Satu"], [2, "HPL Contoh Dua"]] as const) {
      await u.click(await screen.findByRole("button", { name: "Ubah HPL-0001" }));
      await ganti(u, "Nama barang", nama);
      await tekanTerus("Simpan barang", () => ada("Barang HPL-0001 disimpan") && screen.queryByLabelText("Nama barang") === null);
      expect(hitung(a, "simpan_barang")).toEqual([n, n]);
    }
    await u.click(screen.getByRole("button", { name: "Ubah harga HPL-0001" }));
    const kotak = (await screen.findAllByLabelText(/^Harga Standar|^Standar/i))[0]!;
    await u.clear(kotak);
    await u.type(kotak, "190000");
    await u.click(screen.getByRole("button", { name: "Tinjau perubahan" }));
    await tekanTerus("Simpan harga", () => ada(/^Harga HPL-0001 disimpan/));
    expect(hitung(a, "ubah_harga")).toEqual([1, 1]);
    expect(teksAlert()).toEqual([]);
  }, 60_000);

  it("Supplier: a new supplier and the store's tempo, once each", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/supplier");
    await u.click(await screen.findByRole("button", { name: "Supplier baru" }));
    await u.type(screen.getByLabelText("Nama supplier"), "PT Contoh Baru");
    await tekanTerus("Simpan supplier", () => ada("Supplier PT Contoh Baru disimpan") && screen.queryByLabelText("Nama supplier") === null);
    expect(hitung(a, "simpan_supplier")).toEqual([1, 1]);
    expect((await a.daftarSupplier(CV, "PT Contoh Baru", 10, 0))).toHaveLength(1);
    const baris = (await screen.findByText("PT Contoh Baru")).closest("tr")!;
    await u.click(within(baris).getAllByRole("button").at(-1)!);
    await ganti(u, "Tempo toko ini", "14");
    await tekanTerus("Simpan tempo", () => ada(/untuk PT Contoh Baru disimpan$/));
    expect(hitung(a, "simpan_syarat_supplier")).toEqual([1, 1]);
  }, 60_000);

  it("Karyawan: a new employee, then Nonaktifkan while the list is read again, once each", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/karyawan");
    await screen.findByText("Belum ada karyawan");
    await u.click(screen.getByRole("button", { name: "Tambah karyawan" }));
    await u.type(screen.getByLabelText("Nama"), "Andi Contoh");
    await tekanTerus("Simpan", () => screen.queryByRole("button", { name: "Nonaktifkan Andi Contoh" }) !== null);
    expect(hitung(a, "simpan_karyawan")).toEqual([1, 1]);
    await tekanTerus("Nonaktifkan Andi Contoh", () => screen.queryByRole("button", { name: "Aktifkan Andi Contoh" }) !== null);
    expect(hitung(a, "simpan_karyawan")).toEqual([2, 2]);
    // back on purpose
    await tekanTerus("Aktifkan Andi Contoh", () => screen.queryByRole("button", { name: "Nonaktifkan Andi Contoh" }) !== null);
    expect(hitung(a, "simpan_karyawan")).toEqual([3, 3]);
  }, 60_000);

  it("Pelanggan: a new customer and his terms, once each", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/pelanggan");
    await screen.findByTestId("pelanggan-P-001");
    await u.click(screen.getByRole("button", { name: "Tambah pelanggan" }));
    await u.type(await screen.findByLabelText("Kode pelanggan"), "UJI-1");
    await u.type(screen.getByLabelText("Nama pelanggan"), "Bu Uji Satu");
    await tekanTerus("Simpan pelanggan", () => ada("Pelanggan UJI-1 disimpan"));
    expect(hitung(a, "simpan_pelanggan")).toEqual([1, 1]);
    expect((await a.daftarPelanggan(CV, "", 500, 0)).filter((p) => p.kode === "UJI-1")).toHaveLength(1);
    // the dialog stays open and offers the terms now
    const syarat = await screen.findByRole("region", { name: "Syarat pelanggan" });
    await u.selectOptions(within(syarat).getByLabelText("Tingkat harga"), "tukang");
    await tekanTerus("Simpan syarat", () => ada("Syarat pelanggan UJI-1 disimpan"));
    expect(hitung(a, "simpan_syarat_pelanggan")).toEqual([1, 1]);
  }, 60_000);

  it("Proyek: Nonaktifkan while the list is read again is the same request", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/komisi", (x) => aksi(x, "simpan_proyek", { proyek: { nama: "Rumah Contoh", tukang_id: ANDI, pemilik_rumah: "Pak Contoh" } }));
    await u.click(await screen.findByRole("checkbox", { name: "Tampilkan yang nonaktif" }));
    for (const [n, tombol, lain] of [[2, "Nonaktifkan", "Aktifkan"], [3, "Aktifkan", "Nonaktifkan"], [4, "Nonaktifkan", "Aktifkan"]] as const) {
      await tekanTerus(tombol, () => screen.queryByRole("button", { name: lain }) !== null);
      expect(hitung(a, "simpan_proyek")[1]).toBe(n);   // (each switch is one request key)
    }
  }, 60_000);
});

describe("lists worked off one by one: a second press around the answer", () => {
  it("Cek faktur: a faktur recorded, checked, cancelled: once each, also before the row is read again", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/pajak/cek-faktur", (x) => beli(x, "INV-CF-1", "2026-12-05"));
    await u.click(await screen.findByRole("button", { name: "Buka INV-CF-1" }));
    await u.click(screen.getByRole("button", { name: "Catat faktur diterima" }));
    const f = screen.getByRole("region", { name: "Dokumen INV-CF-1" });
    const isian = within(f).getAllByRole("textbox");
    await u.type(within(f).getByLabelText(/^Nomor faktur/), "0400002612000001");
    fireEvent.change(within(f).getByLabelText(/^Tanggal faktur/), { target: { value: "2026-12-05" } });
    const dpp = within(f).getByLabelText(/^DPP/);
    await u.clear(dpp);
    await u.type(dpp, "1500000");
    await u.type(within(f).getByLabelText(/^NPWP/), "0123456789012340");
    expect(isian.length).toBeGreaterThan(0);
    await tekanTerus("Simpan faktur", () => ada("Faktur masukan dicatat") && screen.queryByRole("button", { name: "Tandai cocok" }) !== null);
    expect(hitung(a, "catat_faktur_masukan")).toEqual([1, 1]);
    await u.type(screen.getByLabelText("Catatan"), "Sudah dicocokkan");
    await tekanTerus("Tandai cocok", () => /dicek/.test(screen.getByTestId("status-rincian").textContent!));
    expect(hitung(a, "cek_faktur_masukan")).toEqual([1, 1]);
    await u.type(screen.getByLabelText("Alasan batal faktur"), "Salah nomor");
    await tekanTerus("Batalkan faktur", () => ada("Faktur masukan dibatalkan") && screen.queryByRole("button", { name: "Catat faktur diterima" }) !== null);
    expect(hitung(a, "catat_faktur_masukan")).toEqual([2, 2]);
    expect(teksAlert()).toEqual([]);
  }, 60_000);

  it("Keputusan PPN: one decision", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/keputusan-ppn", (x) => beli(x, "INV-E-1", "2026-09-01"));
    await u.click(await screen.findByRole("button", { name: "Bebankan ke biaya INV-E-1" }));
    await u.type(await screen.findByLabelText("Alasan"), "faktur tidak datang");
    await u.click(screen.getByRole("button", { name: "Lanjut" }));
    await tekanTerus("Ya, catat keputusan", () => screen.queryByRole("dialog") === null && ada(/^Keputusan dicatat/));
    expect(hitung(a, "putuskan_ppn_masukan")).toEqual([1, 1]);
    expect(simpananNiat()).toEqual([]);
  }, 60_000);

  it("Coretax: one record from the nota's detail", async () => {
    let nomor = "";
    const { a, u } = await siapLayar(PEMILIK, "/riwayat", async (x) => {
      await aksi(x, "buka_sesi_kas", { modal_awal: 100_000 });
      const pel = (await x.daftarPelanggan(CV, "interior", 10, 0))[0]!;
      const s = await satuanDari(x, CV, "HPL-0001");
      const m = (total: number) => muatanTunai(s, "1", total, { jenis_nota: "faktur_pajak", pelanggan_id: pel.pelangganId });
      let j = await x.aksiSekali("simpan_nota", CV, kunciBaru(), m(185_000));
      if (!j.ok) j = await x.aksiSekali("simpan_nota", CV, kunciBaru(), m((j.rincian as { total: number }).total));
      expect(j.ok, j.kode ?? "").toBe(true);
      nomor = (j.data as { nota: { nomor: string } }).nota.nomor;
    });
    await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(nomor));
    await u.click(await screen.findByRole("button", { name: "Catat Coretax" }));
    await u.type(await screen.findByLabelText("Nomor Coretax"), "0400000000001");
    await u.type(screen.getByLabelText("Status Coretax"), "Approved");
    await tekanTerus("Simpan catatan", () => screen.queryByRole("dialog", { name: "Catat Coretax" }) === null);
    expect(hitung(a, "catat_coretax")).toEqual([1, 1]);
  }, 60_000);

  it("Daftar cetak: a printed row and a skipped row are marked once, without a refusal", async () => {
    const cetak = vi.spyOn(window, "print").mockImplementation(() => undefined);
    const { a, u } = await siapLayar(PEMILIK, "/daftar-cetak", async (x) => {
      await aksi(x, "buka_sesi_kas", { modal_awal: 100_000 });
      const d = await aksi(x, "simpan_nota", muatanTunai(await satuanDari(x, CV, "HPL-0001"), "1", 185_000, {}));
      for (let i = 0; i < 2; i++) await aksi(x, "minta_cetak", { jenis_dokumen: "nota", nota_id: d.nota!.id, salinan: 1, perangkat: "HP contoh" });
    });
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Lewati" })).toHaveLength(2));
    await u.click(screen.getAllByRole("button", { name: "Cetak" })[0]!);
    await waitFor(() => expect(cetak).toHaveBeenCalled());
    await tekanTerus("Sudah tercetak", () => screen.queryAllByRole("button", { name: "Lewati" }).length === 1);
    expect(hitung(a, "tandai_cetak")).toEqual([1, 1]);
    await tekanTerus("Lewati", () => ada("Daftar cetak kosong"));
    expect(hitung(a, "tandai_cetak")).toEqual([2, 2]);
    expect(teksAlert()).toEqual([]);
    cetak.mockRestore();
  }, 60_000);

  it("Ditahan: Buang once, without a refusal over a cart that is gone", async () => {
    const { a } = await siapLayar(PEMILIK, "/ditahan", (x) => aksi(x, "tahan_nota", { nama_tahan: "Pak Contoh", keranjang: { baris: [] } }));
    await tekanTerus("Buang", () => ada("Tidak ada nota ditahan"));
    expect(hitung(a, "lanjutkan_nota_ditahan")).toEqual([1, 1]);
    expect(teksAlert()).toEqual([]);
  }, 60_000);
});

describe("settings and the counter's phone: no second request either (nothing was changed here)", () => {
  it("Anggota toko, Pengaturan nota, Pengaturan toko, Pengaturan pajak: one request per press", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/anggota");
    await u.selectOptions(await screen.findByLabelText("Peran Sari Kasir"), "kasir_senior");
    await tekanTerus("Ya, ubah peran", () => ada("Sari Kasir sekarang Kasir senior."));
    expect(hitung(a, "ubah_keanggotaan")).toEqual([1, 1]);
    await ke(u, "Pengaturan nota");
    await screen.findByLabelText(/^Merek di nota/);
    await ganti(u, /^Merek di nota/, "Contoh Jaya");
    await tekanTerus("Simpan", () => ada("Pengaturan nota tersimpan. Berlaku untuk nota berikutnya."));
    expect(hitung(a, "simpan_toko")).toEqual([1, 1]);
    await ke(u, "Pengaturan toko");
    await screen.findByLabelText("Telepon");
    await ganti(u, "Telepon", "0811-0000-000");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await tekanTerus("Ya, simpan", () => ada("Pengaturan toko tersimpan."));
    expect(hitung(a, "simpan_toko")).toEqual([2, 2]);
    await ke(u, "Pengaturan pajak");
    fireEvent.change(await screen.findByLabelText("Berlaku mulai"), { target: { value: "2026-12-20" } });
    await u.click(screen.getByLabelText("Non-PKP"));
    await u.click(screen.getByRole("button", { name: "Tambah" }));
    await tekanTerus("Ya, tambahkan", () => ada("Pengaturan pajak ditambahkan."));
    expect(hitung(a, "tambah_pengaturan_pajak")).toEqual([1, 1]);
  }, 60_000);

  it("the count link on a phone: sent once under one key", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const kirim = vi.spyOn(a, "kirimTautanHitung");
    render(<MemoryRouter initialEntries={[`/hitung#k=${KODE_HITUNG_PALSU}`]}><Hitung adapter={a} /></MemoryRouter>);
    const u = userEvent.setup();
    await u.type(await screen.findByLabelText("Jumlah HPL Putih Doff 0,8mm"), "7");
    await u.click(screen.getByRole("button", { name: /Periksa dan kirim/ }));
    await screen.findByRole("heading", { name: "Periksa hitungan" });
    const tombol = screen.getByRole("button", { name: /Kirim hitungan/ });
    await tekanTerus((tombol.getAttribute("aria-label") ?? tombol.textContent!).trim(), () => screen.queryByRole("heading", { name: "Hitungan terkirim" }) !== null);
    expect(kirim).toHaveBeenCalledTimes(1);
  }, 60_000);
});

describe("a refusal that lands after the screen was left", () => {
  it("Supplier, Karyawan, Barang and Pelanggan: told once with what was not recorded", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/supplier");
    const menu = (nama: string) => ke(u, nama);
    await u.click(await screen.findByRole("button", { name: "Supplier baru" }));
    await u.type(screen.getByLabelText("Nama supplier"), "PT Contoh Baru");
    await tolakSetelahPergi(a, "simpan_supplier", { kirim: () => u.click(screen.getByRole("button", { name: "Simpan supplier" })), pergi: () => menu("Karyawan"), kembali: () => menu("Supplier"),
      teks: "Belum tercatat: Supplier PT Contoh Baru" });
    await menu("Karyawan");
    await screen.findByText("Belum ada karyawan");
    await u.click(screen.getByRole("button", { name: "Tambah karyawan" }));
    await u.type(screen.getByLabelText("Nama"), "Andi Contoh");
    await tolakSetelahPergi(a, "simpan_karyawan", { kirim: () => u.click(screen.getByRole("button", { name: "Simpan" })), pergi: () => menu("Supplier"), kembali: () => menu("Karyawan"),
      teks: "Belum tercatat: Tambah karyawan Andi Contoh" });
    await menu("Barang");
    await u.click(await screen.findByRole("button", { name: "Ubah HPL-0001" }));
    await ganti(u, "Nama barang", "HPL Contoh Satu");
    await tolakSetelahPergi(a, "simpan_barang", { kirim: () => u.click(screen.getByRole("button", { name: "Simpan barang" })), pergi: () => menu("Supplier"), kembali: () => menu("Barang"),
      teks: "Belum tercatat: Barang HPL-0001 HPL Contoh Satu" });
    await menu("Pelanggan");
    await u.click(await screen.findByRole("button", { name: "Ubah P-001" }));
    await ganti(u, "Telepon", "0811000");
    // (the menu is behind the dialog; the press goes through all the same)
    await tolakSetelahPergi(a, "simpan_pelanggan", { kirim: () => u.click(screen.getByRole("button", { name: "Simpan pelanggan" })), pergi: () => menu("Supplier"), kembali: () => menu("Pelanggan"),
      teks: "Belum tercatat: Pelanggan P-001 Pak Andi Tukang" });
  }, 60_000);

  it("Cek faktur: the row opens with the refusal and what was not recorded", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/pajak/cek-faktur", async (x) => {
      const no = await beli(x, "INV-CF-1", "2026-12-05");
      await aksi(x, "catat_faktur_masukan", { pembelian_id: no, jenis: "diterima", nomor_faktur: "0400002612000001", tanggal_faktur: "2026-12-05", dpp: 1_375_000, ppn: 165_000, npwp_penjual: "0123456789012340", alasan: null });
    });
    await u.click(await screen.findByRole("button", { name: "Buka INV-CF-1" }));
    await u.type(screen.getByLabelText("Catatan"), "Sudah dicocokkan");
    await tolakSetelahPergi(a, "cek_faktur_masukan", { kirim: () => u.click(screen.getByRole("button", { name: "Tandai cocok" })), pergi: () => ke(u, "Supplier"), kembali: () => ke(u, "Cek faktur pajak"),
      teks: "Belum tercatat: Tandai cocok faktur 0400002612000001" });
  }, 60_000);

  it("Keputusan PPN: its form opens by itself with the refusal and the reason typed", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/keputusan-ppn", (x) => beli(x, "INV-E-1", "2026-09-01"));
    await u.click(await screen.findByRole("button", { name: "Bebankan ke biaya INV-E-1" }));
    await u.type(await screen.findByLabelText("Alasan"), "faktur tidak datang");
    await u.click(screen.getByRole("button", { name: "Lanjut" }));
    const alasan: string[] = [];
    await tolakSetelahPergi(a, "putuskan_ppn_masukan", {
      kirim: () => u.click(screen.getByRole("button", { name: "Ya, catat keputusan" })),
      pergi: async () => { const batal = screen.queryByRole("dialog"); if (batal) for (const b of within(batal).queryAllByRole("button", { name: "Batal" })) await u.click(b); await ke(u, "Supplier"); },
      kembali: async () => { await ke(u, "Keputusan PPN masukan"); await waitFor(() => undefined); alasan.push((screen.queryByLabelText("Alasan") as HTMLTextAreaElement | null)?.value ?? "-"); },
      teks: "", kode: "Permintaan persetujuan sudah kedaluwarsa",
    });
    expect(alasan).toEqual(["faktur tidak datang", "-"]);
  }, 60_000);
});
