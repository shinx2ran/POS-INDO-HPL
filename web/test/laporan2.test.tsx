// The second half of the report screens (8.4) on the fake adapter: Pembelian (class pembelian), PPN masukan
// (class pajak), Pengeluaran and Opname (class laporan, with the owner's value tabs). Who sees which group, the rows
// and totals under the tables, the opname print foot and an Excel read back. Every name and number is invented.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { selesaiCetakLaporan } from "../src/data/laporan.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { type FormBeli, muatanPembelian, pratinjauPembelian } from "../src/data/pembelian.ts";
import { ringkasanOpnameNilai } from "../src/hal/Laporan2.tsx";
import { labelJenisKeluar, labelStatusPpn } from "../src/data/label-laporan.ts";
import type { BarisOpnameNilai, BarisPerluKeputusan } from "../src/data/jenis-laporan.ts";
import { rupiahBesar } from "../src/data/waktu.ts";
import { bacaLembar, namaLembar } from "../src/data/xlsx.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2, satuanDari } from "./bantu.ts";

const LAMINASI = "0c0f0000-0000-4000-8000-5e0000000001";

async function siap(email: string, jalur: string, sebelum?: (a: AdapterPalsu) => void | Promise<void>) {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk(email, "sandi123");
  await sebelum?.(a);
  render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  return a;
}

const tanggal = async (label: string, nilai: string) => fireEvent.change(await screen.findByLabelText(label), { target: { value: nilai } });
const bacaBlob = (b: Blob) => new Promise<ArrayBuffer>((ok, gagal) => { const r = new FileReader(); r.onload = () => ok(r.result as ArrayBuffer); r.onerror = () => gagal(r.error); r.readAsArrayBuffer(b); });
const total = (label: string) => screen.getByTestId(`total-${label}`).textContent;

/** The group links of the Laporan sub-navigation. */
async function bagian(): Promise<string[]> {
  const nav = await screen.findByRole("navigation", { name: "Jenis laporan" });
  return within(nav).getAllByRole("link").map((l) => l.textContent!);
}

/** One purchase with PPN from PT Contoh Laminasi (10 x 150.000: PPN 165.000, total 1.665.000), through the fake's action. */
async function beliLam(a: AdapterPalsu, nomor: string, tanggalNota: string, tanggalTerima: string): Promise<string> {
  const s = await satuanDari(a, CV, "HPL-0001");
  const f: FormBeli = {
    supplierId: LAMINASI, supplierPkp: null, nomorNota: nomor, tanggalNota, tanggalTerima, caraBayar: "tempo", jatuhTempo: "", hargaTermasukPpn: false, faktur: null, kasTunai: [], bayar: null,
    catatan: "", baris: [{ kunci: "0", barangId: s.barangId, satuanJualId: s.satuanJualId, kode: s.kode, nama: s.nama, satuan: s.satuan, isi: s.isi, qty: "10", qtyTeks: "10", harga: 150_000 }],
  };
  const sup = (await a.daftarSupplier(CV, "", 100, 0)).find((x) => x.id === LAMINASI)!;
  const p = pratinjauPembelian(await a.pengaturanPajak(CV), f, sup.pkp ?? null);
  if (!p.ok) throw new Error(p.kode);
  const j = await a.aksiSekali("simpan_pembelian", CV, kunciBaru(), muatanPembelian(f, p.hasil.total, { supplierPkpDiketahui: true }));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return (j.data as { pembelian: { id: string } }).pembelian.id;
}

afterEach(() => {
  selesaiCetakLaporan();
  vi.restoreAllMocks();
});

describe("Who sees which report group", () => {
  it("each role sees the groups its read classes allow, and the menu entry shows when any group is readable", async () => {
    const semua = ["Stok", "Penjualan", "Piutang", "Pembelian", "PPN masukan", "Pengeluaran", "Opname"];
    const lapor = ["Stok", "Penjualan", "Piutang", "Pengeluaran", "Opname"];
    await siap("pemilik@contoh.test", "/laporan");
    expect(await bagian()).toEqual(semua);
    // "/laporan" itself opens the first group
    expect(await screen.findByRole("tablist", { name: "Tampilan stok" })).toBeTruthy();
    cleanupRender();
    await siap("kasir@contoh.test", "/laporan");
    expect(await bagian()).toEqual(lapor);
    cleanupRender();
    // the konsultan: the laporan class on the CV (the server lets any member in) and PPN masukan, not Pembelian
    await siap("konsultan@contoh.test", "/laporan");
    expect(await bagian()).toEqual(["Stok", "Penjualan", "Piutang", "PPN masukan", "Pengeluaran", "Opname"]);
    cleanupRender();
    await siap("senior@contoh.test", "/laporan");
    expect(await bagian()).toEqual(lapor);
    cleanupRender();
    await siap("senior@contoh.test", "/laporan", (a) => { a.toko.find((t) => t.id === CV)!.pembelianOlehSenior = true; });
    expect(await bagian()).toEqual(["Stok", "Penjualan", "Piutang", "Pembelian", "Pengeluaran", "Opname"]);
  });

  it("on the owner-only store only the owner has the menu entry; a konsultan or senior without a readable class has none", async () => {
    const u = userEvent.setup();
    for (const email of ["konsultan@contoh.test", "senior@contoh.test", "kasir@contoh.test"]) {
      await siap(email, "/kasir");
      await screen.findByLabelText("Toko");
      await u.selectOptions(screen.getByLabelText("Toko"), TOKO2);
      await waitFor(() => expect(within(screen.getAllByRole("navigation")[0]!).queryByRole("link", { name: "Laporan" })).toBeNull());
      cleanupRender();
    }
  });

  it("a group the role may not read gives the refusal and no read at all", async () => {
    const k = await siap("kasir@contoh.test", "/laporan/pembelian");
    expect(await screen.findByText("Laporan ini tidak boleh dibuka oleh peran Anda.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Muat" })).toBeNull();
    expect(k.log.length).toBe(0);
  });

  it("the fake refuses what the server would, per class", async () => {
    const f = { dari: "2026-12-01", sampai: "2026-12-07" };
    const kasir = new AdapterPalsu({ sekarang: () => SEKARANG });
    await kasir.masuk("kasir@contoh.test", "sandi123");
    for (const baca of [
      () => kasir.laporanPembelian(CV, f, 10, 0), () => kasir.laporanPembelianBaris(CV, f, 10, 0), () => kasir.laporanOngkir(CV, f, 10, 0),
      () => kasir.laporanKeputusanPpn(CV, f, 10, 0), () => kasir.ppnMasukan(CV, f, 10, 0), () => kasir.perluKeputusanPpn(CV),
      () => kasir.laporanPengeluaranNilai(CV, f, 10, 0), () => kasir.laporanOpnameNilai(CV, f, 10, 0), () => kasir.laporanPengeluaran(TOKO2, f, 10, 0),
    ]) await expect(baca()).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
    await expect(kasir.laporanPengeluaran(CV, f, 10, 0)).resolves.toEqual([]);
    await expect(kasir.laporanOpname(CV, f, 10, 0)).resolves.toHaveLength(2);
    const konsultan = new AdapterPalsu({ sekarang: () => SEKARANG });
    await konsultan.masuk("konsultan@contoh.test", "sandi123");
    await expect(konsultan.ppnMasukan(CV, f, 10, 0)).resolves.toEqual([]);
    await expect(konsultan.ppnMasukan(TOKO2, f, 10, 0)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
    await expect(konsultan.perluKeputusanPpn(CV)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
    await expect(konsultan.laporanPembelian(CV, f, 10, 0)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
    const senior = new AdapterPalsu({ sekarang: () => SEKARANG });
    await senior.masuk("senior@contoh.test", "sandi123");
    await expect(senior.laporanPembelian(CV, f, 10, 0)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
    senior.toko.find((t) => t.id === CV)!.pembelianOlehSenior = true;
    await expect(senior.laporanPembelian(CV, f, 10, 0)).resolves.toEqual([]);
    await expect(senior.ppnMasukan(CV, f, 10, 0)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
  });
});

/** Unmount the previous render (several roles in one test). */
function cleanupRender() {
  document.body.innerHTML = "";
}

describe("Laporan pembelian and PPN masukan", () => {
  it("the owner reads the purchase with its PPN state and the three PPN totals; the decision rows are the cost rows", async () => {
    const u = userEvent.setup();
    let idBeli = "";
    const a = await siap("pemilik@contoh.test", "/laporan/pembelian", async (x) => { idBeli = await beliLam(x, "INV-LAP-1", "2026-12-05", "2026-12-06"); });
    await tanggal("Dari", "2026-12-01");
    await tanggal("Sampai", "2026-12-07");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    const tabel = await screen.findByRole("table", { name: "Laporan pembelian" });
    expect(within(tabel).getByText("INV-LAP-1")).toBeTruthy();
    expect(within(tabel).getByText("Menunggu faktur")).toBeTruthy();
    // 10 x 150.000, PPN 165.000, no faktur yet: awaited
    expect(total("Total pembelian")).toBe("Rp 1.665.000");
    expect(total("PPN masukan dikreditkan")).toBe("Rp 0");
    expect(total("PPN masukan belum dapat dikreditkan (menunggu faktur)")).toBe("Rp 165.000");
    expect(total("PPN masukan tidak dapat dikreditkan (dibebankan)")).toBe("Rp 0");
    // the status filter reads again: "dikreditkan" has no row
    await u.selectOptions(screen.getByLabelText("Status PPN masukan"), "dikreditkan");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await waitFor(() => expect(within(screen.getByRole("table", { name: "Laporan pembelian" })).queryByText("INV-LAP-1")).toBeNull());

    await u.click(screen.getByRole("tab", { name: "Baris pembelian" }));
    await tanggal("Dari", "2026-12-01");
    await tanggal("Sampai", "2026-12-07");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    const baris = await screen.findByRole("table", { name: "Laporan baris pembelian" });
    expect(within(baris).getByText("HPL-0001")).toBeTruthy();
    expect(total("Jumlah baris")).toBe("Rp 1.500.000");

    // the owner charges the PPN to cost, then undoes it: a cost row of +165.000 and the opposite row (decision 264)
    const j = await a.aksiSekali("putuskan_ppn_masukan", CV, kunciBaru(), { versi: 1, pembelian_id: idBeli, jenis: "dibebankan", alasan: "uji" });
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    const kid = (j.data as { keputusan_ppn_masukan: { id: string } }).keputusan_ppn_masukan.id;
    expect((await a.aksiSekali("putuskan_ppn_masukan", CV, kunciBaru(), { versi: 1, pembelian_id: idBeli, jenis: "pembalikan", keputusan_id: kid, alasan: "uji" })).ok).toBe(true);
    await u.click(screen.getByRole("tab", { name: "Keputusan PPN" }));
    await tanggal("Dari", "2026-12-07");
    await tanggal("Sampai", "2026-12-07");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByRole("table", { name: "Laporan keputusan PPN masukan" });
    expect(total("PPN masukan dibebankan")).toBe("Rp 165.000");
    expect(total("PPN masukan dikreditkan kemudian")).toBe("-Rp 165.000");
    expect(total("Biaya PPN masukan bersih")).toBe("Rp 0");
  });

  it("PPN masukan: the konsultan reads the list without Perlu keputusan; the owner's Perlu keputusan lists a faktur awaited over 60 days", async () => {
    const u = userEvent.setup();
    const siapkan = async (a: AdapterPalsu) => { await beliLam(a, "INV-LAP-OLD", "2026-09-20", "2026-09-21"); };
    // the purchase is entered by the owner; the konsultan then reads the same fake
    await siap("konsultan@contoh.test", "/laporan/ppn", async (a) => {
      await a.keluar();
      await a.masuk("pemilik@contoh.test", "sandi123");
      await siapkan(a);
      await a.keluar();
      await a.masuk("konsultan@contoh.test", "sandi123");
    });
    const tabs = await screen.findByRole("tablist", { name: "Tampilan PPN masukan" });
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Daftar PPN masukan"]);
    await tanggal("Dari", "2026-09-01");
    await tanggal("Sampai", "2026-12-07");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    const tabel = await screen.findByRole("table", { name: "Laporan PPN masukan" });
    expect(within(tabel).getByText("INV-LAP-OLD")).toBeTruthy();
    expect(within(tabel).getByText("78")).toBeTruthy(); // 20 Sep -> 7 Dec
    expect(total("PPN masukan belum dapat dikreditkan (menunggu faktur)")).toBe("Rp 165.000");
    // no cost column on the consultant's list
    for (const k of ["Dasar biaya", "Modal", "Ongkir", "Total"]) expect(within(tabel).queryByText(k)).toBeNull();
    cleanupRender();

    await siap("pemilik@contoh.test", "/laporan/ppn", siapkan);
    await u.click(await screen.findByRole("tab", { name: "Perlu keputusan" }));
    await u.click(screen.getByRole("button", { name: "Muat" }));
    const perlu = await screen.findByRole("table", { name: "Dokumen PPN masukan yang perlu keputusan" });
    expect(within(perlu).getByText("INV-LAP-OLD")).toBeTruthy();
  });
});

describe("Laporan pengeluaran", () => {
  it("the staff view has the drawer cash-outs a cashier enters, the owner's own tab adds the rest; the apart totals and the total", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test", "/laporan/pengeluaran", async (a) => {
      await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
      await a.aksiSekali("catat_kas_keluar", CV, kunciBaru(), { versi: 1, jenis: "biaya", jumlah: 20_000, catatan: "Parkir", persetujuan_id: null });
      await a.aksiSekali("catat_kas_keluar", CV, kunciBaru(), { versi: 1, jenis: "pembelian_tunai", jumlah: 50_000, catatan: "Lem", persetujuan_id: null });
      await a.aksiSekali("catat_kas_keluar", CV, kunciBaru(), { versi: 1, jenis: "prive", jumlah: 30_000, catatan: "Pribadi", persetujuan_id: null });
    });
    await tanggal("Dari", "2026-12-07");
    await tanggal("Sampai", "2026-12-07");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    const staf = await screen.findByRole("table", { name: "Laporan pengeluaran" });
    expect(within(staf).getByText("Parkir")).toBeTruthy();
    expect(within(staf).queryByText("Pribadi")).toBeNull();
    expect(total("Jenis Biaya")).toBe("Rp 20.000");
    expect(total("Jenis Pembelian tunai")).toBe("Rp 50.000");
    expect(total("Kategori Tanpa kategori")).toBe("Rp 70.000");
    expect(total("Utang supplier lama (terpisah)")).toBe("Rp 0");
    expect(total("Total pengeluaran")).toBe("Rp 70.000");

    await u.click(screen.getByRole("tab", { name: "Semua pengeluaran" }));
    await tanggal("Dari", "2026-12-07");
    await tanggal("Sampai", "2026-12-07");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    const semua = await screen.findByRole("table", { name: "Laporan semua pengeluaran" });
    expect(within(semua).getByText("Pribadi")).toBeTruthy();
    expect(total("Jenis Prive")).toBe("Rp 30.000");
    expect(total("Total pengeluaran")).toBe("Rp 100.000");
  });

  it("a kasir has no tab for the owner's view", async () => {
    await siap("kasir@contoh.test", "/laporan/pengeluaran");
    const tabs = await screen.findByRole("tablist", { name: "Tampilan pengeluaran" });
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Pengeluaran kasir"]);
  });
});

describe("Laporan opname", () => {
  it("the list shows the counts and, in print, the approver and the signature line; the items show the quantity per area without any value for staff", async () => {
    const u = userEvent.setup();
    await siap("kasir@contoh.test", "/laporan/opname");
    const tabs = await screen.findByRole("tablist", { name: "Tampilan opname" });
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Daftar opname", "Barang opname"]);
    await tanggal("Dari", "2026-12-01");
    await tanggal("Sampai", "2026-12-07");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    const daftar = await screen.findByRole("table", { name: "Laporan stok opname" });
    expect(within(daftar).getByText("Opname contoh gudang")).toBeTruthy();
    expect(within(daftar).getByText("Opname contoh lem")).toBeTruthy();
    const kaki = document.querySelector(".kaki-cetak")!;
    expect(kaki.textContent).toContain("Opname contoh gudang (05-12-2026): Pemilik Contoh, 06-12-2026");
    expect(kaki.textContent).toContain("Penghitung");
    expect(kaki.textContent).toContain("Disetujui oleh (pemilik), tanggal");

    await u.click(screen.getByRole("tab", { name: "Barang opname" }));
    await tanggal("Dari", "2026-12-01");
    await tanggal("Sampai", "2026-12-07");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    const baris = await screen.findByRole("table", { name: "Laporan barang opname" });
    expect(within(baris).getByText("Gudang A: 30 (Sari Kasir); Rak 2: 8 (Budi Senior)")).toBeTruthy();
    expect(within(baris).queryByText("Nilai selisih")).toBeNull();
    expect(screen.queryByText(/Rp/)).toBeNull();
    // only the differences
    await u.click(screen.getByLabelText("Hanya yang selisih"));
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await waitFor(() => expect(within(screen.getByRole("table", { name: "Laporan barang opname" })).queryByText("LEM-0001")).toBeNull());
    expect(within(screen.getByRole("table", { name: "Laporan barang opname" })).getByText("HPL-0001")).toBeTruthy();
    // the staff rows carry no value field at all
    const kasir = new AdapterPalsu({ sekarang: () => SEKARANG });
    await kasir.masuk("kasir@contoh.test", "sandi123");
    const rows = await kasir.laporanOpnameBaris(CV, { dari: "2026-12-01", sampai: "2026-12-07" }, 10, 0);
    expect(rows.length).toBe(2);
    for (const r of rows) for (const k of ["nilaiSelisih", "nilaiPlus", "nilaiMinus", "nilaiSelisihOpname"]) expect(k in r).toBe(false);
  });

  it("the owner's value tab shows each difference and the count's own totals, and the Excel reads back with the exact value", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test", "/laporan/opname");
    let blob: Blob | null = null;
    URL.createObjectURL = vi.fn((b: Blob) => { blob = b; return "blob:uji"; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    await u.click(await screen.findByRole("tab", { name: "Nilai opname" }));
    await tanggal("Dari", "2026-12-01");
    await tanggal("Sampai", "2026-12-07");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByRole("table", { name: "Laporan nilai opname" });
    // 2 sheets short of 38 against 40 at the invented cost 129.500: 259.000, read once per count (not summed over its rows)
    expect(total("Opname contoh gudang (06-12-2026): nilai plus")).toBe(rupiahBesar(0n));
    expect(total("Opname contoh gudang (06-12-2026): nilai minus")).toBe("Rp 259.000");
    expect(total("Opname contoh gudang (06-12-2026): selisih nilai (plus - minus)")).toBe("-Rp 259.000");
    await u.click(screen.getByRole("button", { name: "Unduh Excel" }));
    const bytes = await bacaBlob(blob!);
    expect(await namaLembar(bytes)).toEqual(["Nilai opname", "Ringkasan"]);
    const l = await bacaLembar(bytes, "Nilai opname");
    const kolom = l[0]!.indexOf("Nilai selisih");
    expect(l[1]![kolom]).toBe(-259_000);
    expect(l[2]![kolom]).toBe(0);
    expect(l[1]![l[0]!.indexOf("Per area")]).toBe("Gudang A: 30 (Sari Kasir); Rak 2: 8 (Budi Senior)");
  });
});

describe("Review fixes of the second half", () => {
  it("the PPN totals follow the standing faktur's PPN, as the status does (Pembelian and PPN masukan agree)", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test", "/laporan/pembelian", async (a) => {
      const id = await beliLam(a, "INV-LAP-F", "2026-12-05", "2026-12-06");
      // a faktur with a PPN other than the one typed on the purchase (165.000): the faktur's PPN counts
      const j = await a.aksiSekali("catat_faktur_masukan", CV, kunciBaru(), { versi: 1, pembelian_id: id, jenis: "diterima", nomor_faktur: "010.000-26.00000001", tanggal_faktur: "2026-12-06", dpp: 1_500_000, ppn: 160_000, alasan: null });
      expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    });
    await tanggal("Dari", "2026-12-01");
    await tanggal("Sampai", "2026-12-07");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    const tabel = await screen.findByRole("table", { name: "Laporan pembelian" });
    expect(within(tabel).getByText("Dikreditkan")).toBeTruthy();
    expect(within(tabel).getByText("PPN faktur")).toBeTruthy();
    expect(total("PPN masukan dikreditkan")).toBe("Rp 160.000");
    expect(total("PPN masukan belum dapat dikreditkan (menunggu faktur)")).toBe("Rp 0");
  });

  it("raw codes are shown as labels on the screen and in the Excel, while the filter sends the raw code", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/laporan/pembelian", (x) => beliLam(x, "INV-LAP-L", "2026-12-05", "2026-12-06").then(() => undefined));
    const pilihan = within(await screen.findByLabelText("Status PPN masukan")).getAllByRole("option").map((o) => [(o as HTMLOptionElement).value, o.textContent]);
    expect(pilihan).toContainEqual(["biaya", "Tidak dapat dikreditkan (masuk biaya)"]);
    expect(pilihan).toContainEqual(["dibebankan", "Dibebankan (tidak dikreditkan)"]);
    const baca = vi.spyOn(a, "laporanPembelian");
    await u.selectOptions(screen.getByLabelText("Status PPN masukan"), "menunggu_faktur");
    await tanggal("Dari", "2026-12-01");
    await tanggal("Sampai", "2026-12-07");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByRole("table", { name: "Laporan pembelian" });
    expect(baca.mock.calls[0]![1]).toMatchObject({ statusPpn: "menunggu_faktur" });
    let blob: Blob | null = null;
    URL.createObjectURL = vi.fn((b: Blob) => { blob = b; return "blob:uji"; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    await u.click(screen.getByRole("button", { name: "Unduh Excel" }));
    const l = await bacaLembar(await bacaBlob(blob!), "Pembelian");
    const baris = l[1]!;
    expect(baris[l[0]!.indexOf("Status")]).toBe("Aktif");
    expect(baris[l[0]!.indexOf("Status PPN masukan")]).toBe("Menunggu faktur");
    // the maps
    expect(labelStatusPpn("tanpa_ppn")).toBe("Tanpa PPN");
    expect(labelStatusPpn("dibalik")).toBe("Dibalik");
    expect(labelStatusPpn("x_baru")).toBe("x_baru");
    expect(labelJenisKeluar("kas_keluar_lain")).toBe("Kas keluar lain");
    expect(labelJenisKeluar("bayar_supplier")).toBe("Bayar supplier");
  });

  it("a list that reaches 500 says it was cut", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/laporan/ppn");
    const baris = (i: number): BarisPerluKeputusan => ({ jenisDokumen: "pembelian", dokumenId: `d${i}`, supplierNama: "PT Contoh", nomor: `N${i}`, tanggalNota: "2026-09-01", tanggal: "2026-09-02", ppn: 1000n,
      ppnDapatDikreditkan: true, fakturDiterima: false, nomorFaktur: null, tanggalFaktur: null, kreditEfektif: true, statusPpnMasukan: "menunggu_faktur", bedaPkp: false, umurHari: 90 });
    a.perluKeputusanPpn = async () => Array.from({ length: 500 }, (_, i) => baris(i));
    await u.click(await screen.findByRole("tab", { name: "Perlu keputusan" }));
    await u.click(screen.getByRole("button", { name: "Muat" }));
    expect(await screen.findByText("Daftar dibatasi 500; selesaikan yang ada dulu.")).toBeTruthy();
    a.perluKeputusanPpn = async () => Array.from({ length: 499 }, (_, i) => baris(i));
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await waitFor(() => expect(screen.queryByText("Daftar dibatasi 500; selesaikan yang ada dulu.")).toBeNull());
  });

  it("the item prints of Opname name the approver of each count shown", async () => {
    const u = userEvent.setup();
    await siap("kasir@contoh.test", "/laporan/opname");
    await u.click(await screen.findByRole("tab", { name: "Barang opname" }));
    await tanggal("Dari", "2026-12-01");
    await tanggal("Sampai", "2026-12-07");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByRole("table", { name: "Laporan barang opname" });
    await waitFor(() => expect(document.querySelector(".kaki-cetak")!.textContent).toContain("Opname contoh gudang (05-12-2026): Pemilik Contoh, 06-12-2026"));
    expect(within(screen.getByRole("table", { name: "Laporan barang opname" })).getAllByText("Dihitung").length).toBe(2);
  });

  it("two counts with the same title and date get distinct value labels", () => {
    const dasar = { judul: "Opname lem", tanggalDisetujui: "2026-12-06", nilaiPlus: 1n, nilaiMinus: 2n, nilaiSelisihOpname: -1n };
    const r = ringkasanOpnameNilai([{ ...dasar, stokOpnameId: "a" }, { ...dasar, stokOpnameId: "a" }, { ...dasar, stokOpnameId: "b" }] as BarisOpnameNilai[]);
    const labels = r.map((x) => x.label);
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels).toHaveLength(6);
    expect(labels[0]).toBe("Opname lem (06-12-2026): nilai plus");
    expect(labels[3]).toBe("Opname lem (06-12-2026) #2: nilai plus");
  });
});
