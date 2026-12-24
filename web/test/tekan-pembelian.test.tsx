// [rev 3.56] Pembelian, Tagihan ongkir and Utang supplier: one press is one record, also when the button is pressed again around the answer; the
// same payment entered again on purpose is a second one; a refusal that lands after the screen was left is told once when it is opened again.
// Every name and number is invented.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { kunciBaru } from "../src/data/kirim.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { muatanPembelian, pratinjauPembelian, type FormBeli } from "../src/data/pembelian.ts";
import { CV, satuanDari } from "./bantu.ts";
import { hitung, isiPersetujuan, ke, SAAT, siapLayar, tekanLagiSaat, tekanTerus, tolakSetelahPergi, type U } from "./tekan-bantu.tsx";

const LAMINASI = "0c0f0000-0000-4000-8000-5e0000000001";
const PEMILIK = "pemilik@contoh.test";
async function beli(x: AdapterPalsu, nomor: string) {
  const s = await satuanDari(x, CV, "LEM-0001");
  const f: FormBeli = { supplierId: LAMINASI, supplierPkp: null, nomorNota: nomor, tanggalNota: "2026-12-05", tanggalTerima: "2026-12-05", caraBayar: "tempo",
    jatuhTempo: "", hargaTermasukPpn: false, faktur: null, kasTunai: [], bayar: null, catatan: "",
    baris: [{ kunci: "1", barangId: s.barangId, satuanJualId: s.satuanJualId, kode: s.kode, nama: s.nama, satuan: s.satuan, isi: s.isi, qty: "100", qtyTeks: "100", harga: 100_000 }] };
  const p = pratinjauPembelian(await x.pengaturanPajak(CV), f, true);
  const j = await x.aksiSekali("simpan_pembelian", CV, kunciBaru(), muatanPembelian(f, p.ok ? p.hasil.total : 0, { supplierPkpDiketahui: true }));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return (j.data as { pembelian: { id: string; total: number } }).pembelian;
}
const utang = async (a: AdapterPalsu) => (await a.saldoSupplier(CV)).find((x) => x.supplierId === LAMINASI)?.utang ?? 0;
const tanggal = (label: string, nilai: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: nilai } });
const ada = (teks: RegExp) => screen.queryByText(teks) !== null;
const isi = async (u: U, label: string, teks: string) => { const k = await screen.findByLabelText(label); await u.clear(k); await u.type(k, teks); };
const nomorList = async (a: AdapterPalsu, nomor: string) => (await a.daftarPembelian(CV, "2026-01-01", "2026-12-31", 100, 0)).filter((t) => t.nomor === nomor && !t.dibalik);

/** The entry form: supplier, nota, 2 of LEM-0001 at 100.000 (222.000 with PPN). */
async function isiPembelian(u: U, nomor: string) {
  const sup = await screen.findByRole("combobox", { name: "Supplier" });
  await waitFor(() => expect(within(sup).getAllByRole("option").length).toBeGreaterThan(1));
  await u.selectOptions(sup, LAMINASI);
  await isi(u, "Nomor nota", nomor);
  tanggal("Tanggal nota", "2026-12-05");
  tanggal("Tanggal terima", "2026-12-06");
  await u.type(screen.getByLabelText("Cari barang"), "LEM-0001");
  await u.click((await within(await screen.findByRole("list", { name: "Pilihan barang" })).findAllByRole("button", { name: /LEM-0001/ }))[0]!);
  await isi(u, "Qty baris 1", "2");
  await u.type(screen.getByLabelText("Harga baris 1"), "100000");
  await screen.findByRole("button", { name: "Simpan pembelian (Rp 222.000)" });
}
async function bukaSupplier(u: U) {
  await u.click(await screen.findByRole("button", { name: "Buka PT Contoh Laminasi" }));
  await screen.findByTestId("sisa-INV-LAM-1");
}

describe("Pembelian: a second press around the answer", () => {
  it("Simpan pembelian: one purchase; the next one after 'Pembelian lain' is saved too", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/pembelian/baru");
    const awal = Number((await satuanDari(a, CV, "LEM-0001")).stokDasar);
    await isiPembelian(u, "INV-LAM-1");
    await tekanTerus("Simpan pembelian (Rp 222.000)", () => ada(/Pembelian INV-LAM-1 disimpan/));
    expect(hitung(a, "simpan_pembelian")).toEqual([1, 1]);
    expect(await utang(a)).toBe(222_000);
    expect(Number((await satuanDari(a, CV, "LEM-0001")).stokDasar)).toBe(awal + 2);
    await u.click(screen.getByRole("button", { name: "Pembelian lain" }));
    await isiPembelian(u, "INV-LAM-2");
    await tekanTerus("Simpan pembelian (Rp 222.000)", () => ada(/Pembelian INV-LAM-2 disimpan/));
    expect(hitung(a, "simpan_pembelian")).toEqual([2, 2]);
    expect(await utang(a)).toBe(444_000);
  }, 60_000);

  it("a Koreksi of a purchase: approved once, saved once", async () => {
    let id = "";
    const { a, u } = await siapLayar(PEMILIK, "/pembelian", async (x) => { id = (await beli(x, "INV-LAM-1")).id; });
    await u.click(await screen.findByRole("link", { name: "INV-LAM-1" }));
    await u.click(await screen.findByRole("button", { name: "Koreksi" }));
    await isi(u, "Qty baris 1", "4");
    await isi(u, "Alasan koreksi", "qty salah");
    await u.click(screen.getByRole("button", { name: /^Simpan koreksi/ }));
    await isiPersetujuan(u);
    await tekanTerus("Setujui", () => ada(/Pembelian INV-LAM-1 disimpan/));
    expect(id).not.toBe("");
    expect(hitung(a, "koreksi_pembelian")).toEqual([1, 1]);
    expect(await nomorList(a, "INV-LAM-1")).toHaveLength(1);
  }, 60_000);

  it("Tagihan ongkir: one bill", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/pembelian/ongkir", (x) => beli(x, "INV-LAM-1"));
    const eks = await screen.findByRole("combobox", { name: "Ekspedisi" });
    await waitFor(() => expect(within(eks).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(eks, "CV Contoh Ekspedisi");
    await isi(u, "Nomor tagihan", "ONG-1");
    tanggal("Tanggal tagihan", "2026-12-06");
    await isi(u, "Jumlah tagihan", "50000");
    await u.click(await screen.findByRole("checkbox", { name: "Angkut INV-LAM-1" }));
    await tekanTerus("Simpan tagihan ongkir", () => ada(/Tagihan ongkir ONG-1 disimpan/));
    expect(hitung(a, "simpan_pembagian_ongkir")).toEqual([1, 1]);
    expect(await nomorList(a, "ONG-1")).toHaveLength(1);
  }, 60_000);

  it("the forms of one purchase: the faktur recorded, cancelled, and the purchase cancelled, once each", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/pembelian", (x) => beli(x, "INV-LAM-1"));
    await u.click(await screen.findByRole("link", { name: "INV-LAM-1" }));
    await u.click(await screen.findByRole("button", { name: "Catat faktur diterima" }));
    await isi(u, "Nomor faktur", "0100012612345678");
    tanggal("Tanggal faktur", "2026-12-05");
    await isi(u, "DPP faktur", "9166667");
    await tekanTerus("Simpan faktur", () => ada(/Faktur masukan dicatat/));
    expect(hitung(a, "catat_faktur_masukan")).toEqual([1, 1]);
    await isi(u, "Alasan batal faktur", "salah nomor");
    await tekanTerus("Batalkan faktur", () => ada(/Faktur masukan dibatalkan/));
    expect(hitung(a, "catat_faktur_masukan")).toEqual([2, 2]);
    expect(ada(/Faktur masukan dibatalkan/)).toBe(true);
    await u.click(screen.getByRole("button", { name: "Batalkan…" }));
    await isi(u, "Alasan batal pembelian", "salah catat");
    await u.click(screen.getByRole("button", { name: "Batalkan pembelian" }));
    await isiPersetujuan(u);
    await tekanTerus("Setujui", () => ada(/Pembelian dibatalkan/));
    expect(hitung(a, "batalkan_pembelian")).toEqual([1, 1]);
  }, 60_000);
});

describe("Utang supplier: a second press around the answer", () => {
  it("one second press at each single moment after the ok: never a second payment; the same amount on purpose is a new one", async () => {
    let total = 0;
    const { a, u } = await siapLayar(PEMILIK, "/utang", async (x) => { total = (await beli(x, "INV-LAM-1")).total; });
    await bukaSupplier(u);
    let n = 0;
    for (const k of SAAT) {
      await waitFor(async () => expect(screen.getByTestId("sisa-INV-LAM-1").textContent!.replace(/\D/g, "")).toBe(String(total - n * 500_000)));
      await isi(u, "Bayar INV-LAM-1", "500000");
      await tekanLagiSaat(a, "bayar_supplier", "Bayar Rp 500.000", k, () => ada(/Pembayaran Rp 500\.000 tercatat/) && screen.queryByRole("button", { name: "Bayar Rp 500.000" }) === null);
      n++;
      expect([k, ...hitung(a, "bayar_supplier"), await utang(a)]).toEqual([k, n, n, total - n * 500_000]);
    }
  }, 60_000);

  it("a payment cancelled: approved once, cancelled once", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/utang", async (x) => {
      const b = await beli(x, "INV-LAM-1");
      expect((await x.aksiSekali("bayar_supplier", CV, kunciBaru(), { versi: 1, supplier_id: LAMINASI, tempat: "rekening", jumlah: 100_000, alokasi: [{ pembelian_id: b.id, jumlah: 100_000 }] })).ok).toBe(true);
    });
    await bukaSupplier(u);
    await u.click(await within(await screen.findByRole("table", { name: "Pembayaran supplier" })).findByRole("button", { name: "Batalkan" }));
    await isi(u, "Alasan batal pembayaran", "salah transfer");
    await u.click(screen.getByRole("button", { name: "Batalkan pembayaran" }));
    await isiPersetujuan(u);
    await tekanTerus("Setujui", () => ada(/Pembayaran Rp 100\.000 dibatalkan/));
    expect(hitung(a, "batalkan_pembayaran_supplier")).toEqual([1, 1]);
    expect(screen.queryByRole("dialog")).toBeNull();
  }, 60_000);
});

describe("a refusal that lands after the screen was left is told once, with what was refused", () => {
  it("Pembelian baru", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/pembelian/baru");
    await isiPembelian(u, "INV-LAM-9");
    await tolakSetelahPergi(a, "simpan_pembelian", {
      kirim: () => u.click(screen.getByRole("button", { name: "Simpan pembelian (Rp 222.000)" })), pergi: () => ke(u, "Supplier"),
      kembali: async () => { await ke(u, "Pembelian"); await u.click(await screen.findByRole("button", { name: "Pembelian baru" })); await screen.findByLabelText("Nomor nota"); },
      teks: "Belum tercatat: Pembelian nota INV-LAM-9, Rp 222.000",
    });
  }, 60_000);

  it("Tagihan ongkir", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/pembelian/ongkir", (x) => beli(x, "INV-LAM-1"));
    const eks = await screen.findByRole("combobox", { name: "Ekspedisi" });
    await waitFor(() => expect(within(eks).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(eks, "CV Contoh Ekspedisi");
    await isi(u, "Nomor tagihan", "ONG-1");
    tanggal("Tanggal tagihan", "2026-12-06");
    await isi(u, "Jumlah tagihan", "50000");
    await u.click(await screen.findByRole("checkbox", { name: "Angkut INV-LAM-1" }));
    await tolakSetelahPergi(a, "simpan_pembagian_ongkir", {
      kirim: () => u.click(screen.getByRole("button", { name: "Simpan tagihan ongkir" })), pergi: () => ke(u, "Supplier"),
      kembali: async () => { await ke(u, "Pembelian"); await u.click(await screen.findByRole("button", { name: "Tagihan ongkir baru" })); await screen.findByLabelText("Nomor tagihan"); },
      teks: "Belum tercatat: Tagihan ongkir ONG-1, Rp 50.000",
    });
  }, 60_000);

  it("a faktur on one purchase", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/pembelian", (x) => beli(x, "INV-LAM-1"));
    const buka = async () => { await u.click(await screen.findByRole("link", { name: "INV-LAM-1" })); await screen.findByRole("region", { name: "Faktur masukan" }); };
    await buka();
    await u.click(await screen.findByRole("button", { name: "Catat faktur diterima" }));
    await isi(u, "Nomor faktur", "0100012612345678");
    await isi(u, "DPP faktur", "9166667");
    await tolakSetelahPergi(a, "catat_faktur_masukan", {
      kirim: () => u.click(screen.getByRole("button", { name: "Simpan faktur" })), pergi: () => ke(u, "Supplier"),
      kembali: async () => { await ke(u, "Pembelian"); await buka(); }, teks: "Belum tercatat: Faktur masukan 0100012612345678",
    });
  }, 60_000);

  it("a payment to a supplier: no supplier is open yet, the refusal stands above the list and names him", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/utang", (x) => beli(x, "INV-LAM-1"));
    await bukaSupplier(u);
    await isi(u, "Bayar INV-LAM-1", "500000");
    await tolakSetelahPergi(a, "bayar_supplier", {
      kirim: () => u.click(screen.getByRole("button", { name: "Bayar Rp 500.000" })), pergi: () => ke(u, "Supplier"),
      kembali: () => ke(u, "Utang supplier"), teks: "Belum tercatat: Pembayaran Rp 500.000, PT Contoh Laminasi",
    });
  }, 60_000);
});
