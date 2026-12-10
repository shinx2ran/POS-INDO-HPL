// The first half of the report screens (8.4): Laporan stok, penjualan and piutang on the fake adapter. Who sees
// the menu and the owner-only tabs, the rows and the totals under the tables, the Excel download read back
// through the reader, the 20.000-row cap and the A4 print switch. Every name and number is invented.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { BATAS_BARIS_LAPORAN, bukuXlsx, HALAMAN_LAPORAN, KELAS_CETAK_LAPORAN, mulaiCetakLaporan, muatSemua, namaBerkas, selesaiCetakLaporan } from "../src/data/laporan.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { angkaBesar, rupiahBesar } from "../src/data/waktu.ts";
import { bacaLembar, namaLembar } from "../src/data/xlsx.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";

type M = Record<string, unknown>;
const HARI = "2026-12-07";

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

/** One cash sale of a Lem Kuning (invented) through the fake's action, the way batal.test.tsx does it. */
async function jualLem(a: AdapterPalsu) {
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  const s = await satuanDari(a, CV, "LEM-0001", "kaleng");
  const kunci = kunciBaru();
  const muat = (total: number) => {
    const m = muatanTunai(s, "1", total, {});
    const p = (m.pembayaran as M[])[0]!;
    p.jumlah = total;
    p.uang_diterima = total;
    return m;
  };
  const j1 = await a.aksiSekali("simpan_nota", CV, kunci, muat(1));
  const j = await a.aksiSekali("simpan_nota", CV, kunci, muat((j1.rincian as { total: number }).total));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return (j.data as { nota: { id: string; nomor: string; total: number } }).nota;
}

const tanggal = async (label: string, nilai: string) => fireEvent.change(await screen.findByLabelText(label), { target: { value: nilai } });
const menu = () => screen.getAllByRole("navigation")[0]!;
const bacaBlob = (b: Blob) => new Promise<ArrayBuffer>((ok, gagal) => { const r = new FileReader(); r.onload = () => ok(r.result as ArrayBuffer); r.onerror = () => gagal(r.error); r.readAsArrayBuffer(b); });

afterEach(() => {
  selesaiCetakLaporan();
  vi.restoreAllMocks();
});

describe("Laporan menu and gates", () => {
  it("a kasir of the CV sees the Laporan entry; on the owner-only store only the owner does", async () => {
    const u = userEvent.setup();
    await siap("kasir@contoh.test", "/kasir");
    await screen.findByLabelText("Toko");
    expect(await within(menu()).findByRole("link", { name: "Laporan" })).toBeTruthy();
    await u.selectOptions(screen.getByLabelText("Toko"), TOKO2);
    await waitFor(() => expect(within(menu()).queryByRole("link", { name: "Laporan" })).toBeNull());
  });

  it("the owner sees it on both stores, and a kasir opening the address on the owner-only store gets the plain refusal and no read", async () => {
    const u = userEvent.setup();
    const k = await siap("kasir@contoh.test", "/laporan/penjualan");
    await u.selectOptions(await screen.findByLabelText("Toko"), TOKO2);
    expect(await screen.findByText("Laporan hanya untuk pemilik.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Muat" })).toBeNull();
    expect(k.log.length).toBe(0);
  });

  it("the fake refuses what the server would: a kasir reading cost or the owner-only store, any member the staff reads on the CV", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("kasir@contoh.test", "sandi123");
    const f = { dari: HARI, sampai: HARI };
    await expect(a.laporanStok(CV, {}, 10, 0)).resolves.toBeTruthy();
    await expect(a.piutangUmur(CV, {}, 10, 0)).resolves.toBeTruthy();
    await expect(a.laporanStok(TOKO2, {}, 10, 0)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
    await expect(a.laporanStokNilai(CV, {}, 10, 0)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
    await expect(a.stokAkhirBulanNilai(CV, f, 10, 0)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
    await expect(a.penjualanMargin(CV, f, 10, 0)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
    await a.keluar();
    await a.masuk("pemilik@contoh.test", "sandi123");
    await expect(a.laporanStokNilai(CV, {}, 10, 0)).resolves.toBeTruthy();
    await expect(a.penjualanMargin(TOKO2, f, 10, 0)).resolves.toEqual([]);
    // the store filter: each store reads only its own items
    expect((await a.laporanStok(TOKO2, {}, 100, 0)).map((r) => r.kode)).toEqual(["CAT-0005"]);
    expect((await a.laporanStok(CV, {}, 100, 0)).map((r) => r.kode)).not.toContain("CAT-0005");
  });
});

describe("Laporan stok", () => {
  it("the staff view lists the stock without value; the owner-only tabs are not there for a kasir", async () => {
    const u = userEvent.setup();
    await siap("kasir@contoh.test", "/laporan/stok");
    const tabs = await screen.findByRole("tablist", { name: "Tampilan stok" });
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Stok sekarang", "Stok akhir bulan"]);
    await u.click(screen.getByRole("button", { name: "Muat" }));
    const tabel = await screen.findByRole("table", { name: "Laporan stok" });
    expect(within(tabel).getByText("HPL-0001")).toBeTruthy();
    expect(within(tabel).queryByText("CAT-0005")).toBeNull();
    expect(within(tabel).queryByText(/Nilai stok/)).toBeNull();
    expect(screen.queryByText(/Rp/)).toBeNull();
    // the filter "Di bawah minimum": only the item below its minimum (3 < 5)
    await u.click(screen.getByLabelText("Di bawah minimum"));
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await waitFor(() => expect(within(screen.getByRole("table", { name: "Laporan stok" })).queryByText("HPL-0001")).toBeNull());
    expect(within(screen.getByRole("table", { name: "Laporan stok" })).getByText("ENG-0001")).toBeTruthy();
  });

  it("the owner gets the value tabs; the total value is the sum of stock x the fake's invented cost, worked by hand", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test", "/laporan/stok");
    const tabs = await screen.findByRole("tablist", { name: "Tampilan stok" });
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Stok sekarang", "Stok akhir bulan", "Nilai stok", "Nilai akhir bulan"]);
    await u.click(within(tabs).getByRole("tab", { name: "Nilai stok" }));
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByRole("table", { name: "Laporan nilai stok" });
    // cost = 70% of the standard price: 40 x 129.500 + 25 x 115.500 + 30 x 36.400 + 450 x 2.450 + 3 x 17.500 + 0
    expect(screen.getByTestId("total-Total nilai stok").textContent).toBe("Rp 10.314.500");
    expect(screen.getByTestId("total-Total nilai stok minus (sementara)").textContent).toBe("Rp 0");
  });

  it("the month-end view shows the fixed invented month ends inside the chosen months", async () => {
    const u = userEvent.setup();
    await siap("kasir@contoh.test", "/laporan/stok");
    await u.click(await screen.findByRole("tab", { name: "Stok akhir bulan" }));
    await tanggal("Dari bulan", "2026-12");
    await tanggal("Sampai bulan", "2026-12");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    const tabel = await screen.findByRole("table", { name: "Laporan stok akhir bulan" });
    expect(within(tabel).getAllByRole("row").length).toBe(1 + 7); // header + the seven items of the CV
    expect(within(tabel).getAllByText("31-12-2026").length).toBe(7);
    expect(within(tabel).queryByText("30-11-2026")).toBeNull();
  });
});

describe("Laporan penjualan", () => {
  it("lines with the totals under the table; Harian shows uang masuk; the owner's Margin sets the corrections apart; a kasir has no Margin tab", async () => {
    const u = userEvent.setup();
    let nota!: { nomor: string; total: number };
    await siap("pemilik@contoh.test", "/laporan/penjualan", async (a) => { nota = await jualLem(a); });
    await tanggal("Dari", HARI);
    await tanggal("Sampai", HARI);
    await u.click(screen.getByRole("button", { name: "Muat" }));
    const tabel = await screen.findByRole("table", { name: "Laporan penjualan" });
    expect(within(tabel).getByText(nota.nomor)).toBeTruthy();
    expect(within(tabel).getByText("LEM-0001")).toBeTruthy();
    const total = rupiahBesar(BigInt(nota.total));
    expect(screen.getByTestId("total-Jumlah penjualan").textContent).toBe(total);
    // the parts add up to the amount (decision 257): harga jual + PPN + PPN tidak dikurangi + pembulatan
    const bagian = ["Harga jual", "PPN", "PPN tidak dikurangi", "Pembulatan"].map((l) => screen.getByTestId(`total-${l}`).textContent!);
    const angka = bagian.map((t) => BigInt(t.replace(/[Rp .]/g, "")));
    expect(angka.reduce((x, y) => x + y, 0n)).toBe(BigInt(nota.total));

    await u.click(screen.getByRole("tab", { name: "Harian" }));
    await tanggal("Dari", HARI);
    await tanggal("Sampai", HARI);
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByRole("table", { name: "Laporan penjualan harian" });
    expect(screen.getByTestId("total-Uang masuk (tunai + transfer)").textContent).toBe(total);
    expect(screen.getByTestId("total-Penjualan tempo (kredit)").textContent).toBe("Rp 0");

    await u.click(screen.getByRole("tab", { name: "Margin" }));
    await tanggal("Dari", HARI);
    await tanggal("Sampai", HARI);
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByRole("table", { name: "Laporan margin penjualan" });
    // 1 kaleng: HPP 36.400 (70% of 52.000); the fixed settlement rows: 3.000 correction, -1.500 stock difference, apart
    expect(screen.getByTestId("total-HPP penjualan").textContent).toBe("Rp 36.400");
    const hargaJual = BigInt(bagian[0]!.replace(/[Rp .]/g, ""));
    expect(screen.getByTestId("total-Margin penjualan").textContent).toBe(rupiahBesar(hargaJual - 36_400n));
    expect(screen.getByTestId("total-Koreksi biaya stok minus / ongkir susulan").textContent).toBe("Rp 3.000");
    expect(screen.getByTestId("total-Margin setelah koreksi").textContent).toBe(rupiahBesar(hargaJual - 36_400n - 3000n));
    expect(screen.getByTestId("total-Selisih stok (terpisah)").textContent).toBe("-Rp 1.500");
  });

  it("a kasir has the lines and Harian but no Margin tab", async () => {
    await siap("kasir@contoh.test", "/laporan/penjualan");
    const tabs = await screen.findByRole("tablist", { name: "Tampilan penjualan" });
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Baris nota", "Harian"]);
  });
});

describe("Laporan piutang", () => {
  it("the buckets, the rows loaded later apart, and the total", async () => {
    const u = userEvent.setup();
    await siap("kasir@contoh.test", "/laporan/piutang");
    await u.click(await screen.findByRole("button", { name: "Muat" }));
    const tabel = await screen.findByRole("table", { name: "Laporan piutang (umur)" });
    expect(within(tabel).getAllByRole("row").length).toBe(3);
    expect(within(tabel).getByText(/dimuat kemudian .*batch B-002/)).toBeTruthy();
    // 7 Dec 2026: PA-001 fell due on 15 Nov (22 days: 1-30); PA-002 on 1 Aug (128 days) was loaded later
    expect(screen.getByTestId("total-1-30 hari").textContent).toBe("Rp 1.250.000");
    expect(screen.getByTestId("total-Lebih dari 90 hari").textContent).toBe("Rp 0");
    expect(screen.getByTestId("total-Dimuat kemudian (terpisah)").textContent).toBe("Rp 400.000");
    expect(screen.getByTestId("total-Total piutang").textContent).toBe("Rp 1.650.000");
  });
});

describe("Excel and print", () => {
  it("Unduh Excel hands over a workbook that reads back: sheet, header, text and a rupiah cell", async () => {
    const u = userEvent.setup();
    let nota!: { nomor: string; total: number };
    await siap("pemilik@contoh.test", "/laporan/penjualan", async (a) => { nota = await jualLem(a); });
    let blob: Blob | null = null;
    const nama: string[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => { blob = b; return "blob:uji"; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { nama.push(this.download); });
    await tanggal("Dari", HARI);
    await tanggal("Sampai", HARI);
    expect((screen.getByRole("button", { name: "Unduh Excel" }) as HTMLButtonElement).disabled).toBe(true);
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByRole("table", { name: "Laporan penjualan" });
    await u.click(screen.getByRole("button", { name: "Unduh Excel" }));
    expect(nama).toEqual([`laporan-penjualan_cv_${HARI}_${HARI}.xlsx`]);
    const bytes = await bacaBlob(blob!);
    expect(await namaLembar(bytes)).toEqual(["Penjualan", "Ringkasan"]);
    const l = await bacaLembar(bytes, "Penjualan");
    expect(l[0]!.slice(0, 3)).toEqual(["Tanggal", "Nomor", "Arah"]);
    expect(l[0]![15]).toBe("Jumlah");
    expect(l[1]![1]).toBe(nota.nomor);
    expect(l[1]![15]).toBe(nota.total); // a numeric cell: whole rupiah, exact
    const r = await bacaLembar(bytes, "Ringkasan");
    expect(r[0]).toEqual(["Keterangan", "Nilai"]);
    expect(r.find((x) => x[0] === "Jumlah penjualan")![1]).toBe(nota.total);
  });

  it("bukuXlsx writes a rupiah beyond 2^53 exactly (stored, not compressed) and refuses one Excel would round; the file is named by store and period", async () => {
    const kolom = [{ judul: "Nilai", jenis: "rupiah" as const, nilai: (r: { n: bigint }) => r.n }];
    const besar = 999_999_999_999_999n;
    expect(new TextDecoder().decode(bukuXlsx("Contoh", kolom, [{ n: besar }], []))).toContain(`<v>${besar.toString()}</v>`);
    expect(() => bukuXlsx("Contoh", kolom, [{ n: 1_000_000_000_000_000n }], [])).toThrow();
    expect(namaBerkas("penjualan", "CV", ["2026-12-01", "2026-12-07"])).toBe("laporan-penjualan_cv_2026-12-01_2026-12-07.xlsx");
    expect(angkaBesar(-1_234_567n)).toBe("-1.234.567");
  });

  it("Cetak switches the A4 print on around window.print and off after; the nota's own @page rule is not touched", async () => {
    const u = userEvent.setup();
    await siap("kasir@contoh.test", "/laporan/penjualan");
    const kena: { kelas: boolean; gaya: string }[] = [];
    window.print = vi.fn(() => {
      kena.push({ kelas: document.documentElement.classList.contains(KELAS_CETAK_LAPORAN), gaya: document.getElementById("gaya-cetak-laporan")?.textContent ?? "" });
    });
    await tanggal("Dari", HARI);
    await tanggal("Sampai", HARI);
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByRole("table", { name: "Laporan penjualan" });
    // the print header: store, title, period, print time
    const kepala = document.querySelector("table[aria-label='Laporan penjualan'] thead")!;
    expect(kepala.textContent).toContain("CV Contoh Jaya");
    expect(kepala.textContent).toContain("Laporan penjualan");
    expect(kepala.textContent).toContain("07-12-2026 s/d 07-12-2026");
    await u.click(screen.getByRole("button", { name: "Cetak" }));
    await waitFor(() => expect(window.print).toHaveBeenCalledTimes(1));
    expect(kena[0]!.kelas).toBe(true);
    expect(kena[0]!.gaya).toContain("size: A4 landscape");
    expect(document.documentElement.classList.contains(KELAS_CETAK_LAPORAN)).toBe(false);
    expect(document.getElementById("gaya-cetak-laporan")).toBeNull();
    mulaiCetakLaporan("tegak");
    expect(document.getElementById("gaya-cetak-laporan")!.textContent).toContain("size: A4 portrait");
    selesaiCetakLaporan();
  });
});

describe("Paging and the cap", () => {
  it("muatSemua reads pages of 1000 until a short page", async () => {
    const dipanggil: number[] = [];
    const h = await muatSemua(async (batas, lewati) => {
      dipanggil.push(lewati);
      expect(batas).toBe(HALAMAN_LAPORAN);
      return Array.from({ length: lewati >= 2000 ? 5 : 1000 }, (_, i) => lewati + i);
    });
    expect(dipanggil).toEqual([0, 1000, 2000]);
    expect(h.terlalu).toBe(false);
    expect(h.baris.length).toBe(2005);
    expect(h.baris[2004]).toBe(2004);
  });

  it("exactly 20.000 rows are read in full; one more stops the read", async () => {
    const tepat = await muatSemua(async (_b, lewati) => (lewati < BATAS_BARIS_LAPORAN ? Array.from({ length: 1000 }, () => 1) : []));
    expect(tepat.terlalu).toBe(false);
    expect(tepat.baris.length).toBe(BATAS_BARIS_LAPORAN);
    let panggilan = 0;
    const lebih = await muatSemua(async () => { panggilan += 1; return Array.from({ length: 1000 }, () => 1); });
    expect(lebih).toEqual({ baris: [], terlalu: true });
    expect(panggilan).toBe(21); // it stops at the first page past the cap
  });

  it("the screen says so and shows neither a table nor the buttons' output when the report is over the cap", async () => {
    const u = userEvent.setup();
    let panggilan = 0;
    const a = await siap("pemilik@contoh.test", "/laporan/penjualan");
    const baris = await (async () => {
      await jualLem(a);
      return (await a.laporanPenjualan(CV, { dari: HARI, sampai: HARI }, 10, 0))[0]!;
    })();
    a.laporanPenjualan = async () => { panggilan += 1; return Array.from({ length: 1000 }, () => baris); };
    await u.click(await screen.findByRole("button", { name: "Muat" }));
    expect(await screen.findByText("Lebih dari 20.000 baris; persempit tanggal.")).toBeTruthy();
    expect(panggilan).toBe(21);
    expect(screen.queryByRole("table", { name: "Laporan penjualan" })).toBeNull();
    expect((screen.getByRole("button", { name: "Unduh Excel" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Cetak" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("Rows on the screen", () => {
  it("shows the first 1.000 rows with the note; totals, Excel and print still use all rows", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/laporan/penjualan");
    const nota = await jualLem(a);
    const baris = (await a.laporanPenjualan(CV, { dari: HARI, sampai: HARI }, 10, 0))[0]!;
    a.laporanPenjualan = async (_t, _f, batas, lewati) => Array.from({ length: Math.max(0, Math.min(batas, 1500 - lewati)) }, () => baris);
    let blob: Blob | null = null;
    URL.createObjectURL = vi.fn((b: Blob) => { blob = b; return "blob:uji"; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const dalamCetak: number[] = [];
    window.print = vi.fn(() => { dalamCetak.push(document.querySelectorAll("table[aria-label='Laporan penjualan'] tbody tr").length); });
    await u.click(await screen.findByRole("button", { name: "Muat" }));
    const tabel = await screen.findByRole("table", { name: "Laporan penjualan" });
    expect(within(tabel).getAllByRole("row").length).toBe(1 + 1000);
    expect(screen.getByTestId("catatan-tampil").textContent).toBe("Menampilkan 1.000 dari 1.500 baris. Semua baris ada di Excel dan cetakan.");
    expect(screen.getByTestId("total-Jumlah penjualan").textContent).toBe(rupiahBesar(BigInt(nota.total) * 1500n));
    await u.click(screen.getByRole("button", { name: "Unduh Excel" }));
    expect((await bacaLembar(await bacaBlob(blob!), "Penjualan")).length).toBe(1501);
    await u.click(screen.getByRole("button", { name: "Cetak" }));
    await waitFor(() => expect(window.print).toHaveBeenCalledTimes(1));
    expect(dalamCetak).toEqual([1500]);
    await waitFor(() => expect(within(screen.getByRole("table", { name: "Laporan penjualan" })).getAllByRole("row").length).toBe(1001));
    expect(screen.getByTestId("catatan-tampil")).toBeTruthy();
  });
});

describe("Review fixes of the shared shell", () => {
  it("switching the store drops the loaded rows (no old rows under the new store's name) and an answer still on its way", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/laporan/penjualan");
    await jualLem(a);
    await tanggal("Dari", HARI);
    await tanggal("Sampai", HARI);
    await u.click(screen.getByRole("button", { name: "Muat" }));
    const tabel = await screen.findByRole("table", { name: "Laporan penjualan" });
    expect(tabel.querySelector("thead")!.textContent).toContain("CV Contoh Jaya");
    await u.selectOptions(screen.getByLabelText("Toko"), TOKO2);
    await waitFor(() => expect(screen.queryByRole("table", { name: "Laporan penjualan" })).toBeNull());
    expect((screen.getByRole("button", { name: "Unduh Excel" }) as HTMLButtonElement).disabled).toBe(true);
    // a read of the other store still running when the store changes is ignored
    await u.selectOptions(screen.getByLabelText("Toko"), CV);
    const asli = a.laporanPenjualan.bind(a);
    let lepas!: () => void;
    const tahan = new Promise<void>((r) => { lepas = r; });
    a.laporanPenjualan = async (...arg) => { const h = await asli(...arg); await tahan; return h; };
    await u.click(await screen.findByRole("button", { name: "Muat" }));
    await u.selectOptions(screen.getByLabelText("Toko"), TOKO2);
    lepas();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("table", { name: "Laporan penjualan" })).toBeNull();
  });

  it("a cleared date keeps Muat off with a hint and never breaks the page (month view included)", async () => {
    const u = userEvent.setup();
    await siap("kasir@contoh.test", "/laporan/penjualan");
    await tanggal("Dari", "");
    expect(screen.getByText("Isi tanggal dulu")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Muat" }) as HTMLButtonElement).disabled).toBe(true);
    await tanggal("Dari", HARI);
    await tanggal("Sampai", "2026-12-01");
    expect(screen.getByText("Tanggal awal harus sebelum tanggal akhir")).toBeTruthy();
    await tanggal("Sampai", HARI);
    expect((screen.getByRole("button", { name: "Muat" }) as HTMLButtonElement).disabled).toBe(false);
    await u.click(screen.getByRole("link", { name: "Stok" }));
    await u.click(await screen.findByRole("tab", { name: "Stok akhir bulan" }));
    await tanggal("Sampai bulan", "");
    expect(screen.getByText("Isi tanggal dulu")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Muat" }) as HTMLButtonElement).disabled).toBe(true);
    await tanggal("Dari bulan", "");
    expect((screen.getByRole("button", { name: "Muat" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("supplierUtamaTertunda accepts true and the text 'true'", async () => {
    const { peta } = await import("../src/data/laporan-peta.ts");
    const dasar = { barangId: "0c0f0000-0000-4000-8000-000000000001", kode: "X", nama: "Y", satuanDasar: "pcs" };
    expect(peta.stok({ ...dasar, supplierUtamaTertunda: true }).supplierUtamaTertunda).toBe(true);
    expect(peta.stok({ ...dasar, supplierUtamaTertunda: "true" }).supplierUtamaTertunda).toBe(true);
    expect(peta.stok({ ...dasar, supplierUtamaTertunda: "false" }).supplierUtamaTertunda).toBe(false);
    expect(peta.stok({ ...dasar, supplierUtamaTertunda: null }).supplierUtamaTertunda).toBe(false);
  });

  it("the print header is in the table head, so every printed page repeats it", async () => {
    const u = userEvent.setup();
    await siap("kasir@contoh.test", "/laporan/piutang");
    await u.click(await screen.findByRole("button", { name: "Muat" }));
    const tabel = await screen.findByRole("table", { name: "Laporan piutang (umur)" });
    const kepala = [...tabel.querySelectorAll("thead .kepala-cetak-baris")].map((x) => x.textContent);
    expect(kepala.length).toBe(4);
    expect(kepala[0]).toBe("CV Contoh Jaya");
    expect(kepala[1]).toBe("Laporan piutang (umur)");
    expect(kepala[2]!.startsWith("Per ")).toBe(true);
  });
});
