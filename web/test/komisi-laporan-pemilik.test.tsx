// [rev 3.54] (R3a-c, R3e) The owner's commission lists and the report shell they stand in: the margin's commission by date (a later cancellation
// gives it back), "Per kasir", two projects of one name, "Dibayar di kasir", the default dates of the period views, the filters in the heading and
// the file, the mark on rows of old filters, the PPh 21 record, and the words for a cancelled payment. Every name and number is invented.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { dariBawaan, labelDalamRentang } from "../src/data/komisi-laporan.ts";
import { dppBayar } from "../src/data/bayar-komisi-laporan.ts";
import { labelMutasiKas } from "../src/data/kas-kantor.ts";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { labelAksi, labelKolom, ringkasPerubahan } from "../src/data/log-audit.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { labelJenisKas } from "../src/data/sesi-kas.ts";
import { bacaLembar } from "../src/data/xlsx.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV } from "./bantu.ts";

type M = Record<string, unknown>;
type U = ReturnType<typeof userEvent.setup>;
const ANDI = "0c0f0000-0000-4000-8000-c00000000001";   // "Pak Andi Tukang" (P-001)
const INTERIOR = "0c0f0000-0000-4000-8000-c00000000002";   // "CV Contoh Interior" (P-002)
let jam = new Date("2027-02-12T03:00:00Z");

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

type Dalam = { pelanggan: { id: string; jenisIdentitas: string | null; nomorIdentitas: string | null; orangBadan: string }[]; nota: M[]; mutasi: M[]; proyek: M[] };
const dalam = (a: AdapterPalsu) => a as unknown as Dalam;
const idNota = (id: number) => `d0000000-0000-4000-8000-${String(id).padStart(12, "0")}`;
function nota(id: number, tanggal: string, o: { status?: string; penerima?: string | null; total?: number; komisi?: number | null; proyek?: string | null; berakhir?: string; kasir?: [string, string] }): M {
  return {
    id: idNota(id), nomor: `N-${String(id).padStart(4, "0")}`, tanggal, toko_id: CV, status: o.status ?? "aktif", ...(o.berakhir ? { berakhirTanggal: o.berakhir } : {}),
    pelanggan_id: "00000000-0000-4000-8000-000000000001", pembeli: { nama: "Pembeli Contoh" }, total: o.total ?? 1_000_000, proyek_id: o.proyek ?? null, baris: [], pembayaran: [], jenis_nota: "eceran",
    komisi: o.penerima ? { penerima_id: o.penerima, jumlah: o.komisi ?? 0 } : null, kasir_uid: o.kasir?.[0] ?? "uid-kasir-1", kasir_nama: o.kasir?.[1] ?? "Sari Kasir",
  };
}
const proyek = (id: number, nama: string, tukangId: string): M => ({
  id: `c9a00000-0000-4000-8000-${String(id).padStart(12, "0")}`, nama, namaKunci: nama.toLowerCase(), tukangId, pemilikRumah: null, alamat: null, catatan: null, aktif: true,
  dibuatPada: "2027-01-01T03:00:00Z", dibuatOleh: "uid-pemilik-1", diubahPada: "2027-01-01T03:00:00Z", diubahOleh: "uid-pemilik-1",
});

async function siap(isi: (a: AdapterPalsu) => void = () => {}, jalur = "/komisi"): Promise<AdapterPalsu> {
  const a = new AdapterPalsu({ sekarang: () => jam });
  await a.masuk("pemilik@contoh.test", "sandi123");
  localStorage.setItem("pos:perangkat", "PC kasir");
  isi(a);
  vi.setSystemTime(jam);
  render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  return a;
}
const sel = (nama: string): string[][] => within(screen.getByRole("table", { name: nama })).getAllByRole("row").map((r) => [...r.querySelectorAll("th,td")].map((c) => c.textContent!.replace(/[▲▼]/g, "").trim()));
const isi = (nama: string) => sel(nama).slice(1);
const kolom = (nama: string, judul: string) => { const i = sel(nama)[0]!.indexOf(judul); expect(i, judul).toBeGreaterThanOrEqual(0); return isi(nama).map((r) => r[i]); };
const tanggal = (label: string, nilai: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: nilai } });
const nilaiKotak = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
const muat = async (u: U, tabel: string) => { await u.click(screen.getByRole("button", { name: "Muat" })); await screen.findByRole("table", { name: tabel }); };
const tab = async (u: U, nama: string) => { await u.click(await screen.findByRole("tab", { name: nama })); };
const kepala = (nama: string) => [...screen.getByRole("table", { name: nama }).querySelectorAll(".kepala-cetak-baris")].map((r) => r.textContent).join(" | ");
const KOMISI = "Laporan komisi";
const BAYAR = "Laporan pembayaran komisi";
const bacaBlob = (b: Blob) => new Promise<ArrayBuffer>((ok, gagal) => { const r = new FileReader(); r.onload = () => ok(r.result as ArrayBuffer); r.onerror = () => gagal(r.error); r.readAsArrayBuffer(b); });

async function bayar(a: AdapterPalsu, penerima: string, bruto: number, notaId: string | null = null): Promise<string> {
  const j = await a.aksiSekali("bayar_komisi", CV, kunciBaru(), { versi: 1, penerima_id: penerima, bruto, tempat: "rekening", nota_id: notaId, catatan: null, neto_tampil: bruto - Math.round(bruto * 0.025), saldo_tampil: a.komisi.saldo(CV, penerima) });
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return (j.data as { bayar_komisi: { id: string } }).bayar_komisi.id;
}
const siapkanAndi = (a: AdapterPalsu, nik = "3174000000000001") => {
  const p = dalam(a).pelanggan.find((x) => x.id === ANDI)!;
  p.jenisIdentitas = "nik"; p.nomorIdentitas = nik;
  dalam(a).mutasi.push({ id: kunciBaru(), tokoId: CV, tempat: "rekening", sesiId: null, jenis: "setoran_modal", jumlah: 5_000_000, catatan: null, waktu: "2027-01-01T03:00:00Z", dibuatOleh: "Uji", notaNomor: null });
};

describe("R3a: the margin's commission follows the date", () => {
  it("a nota cancelled in a later month keeps its commission in the month of the sale and gives it back, as a plus, in the month of the cancellation", async () => {
    const u = userEvent.setup();
    await siap((a) => { dalam(a).nota.push(nota(1, "2027-01-20", { penerima: ANDI, komisi: 100_000, status: "dibatalkan", berakhir: "2027-02-03" })); }, "/laporan/penjualan");
    await tab(u, "Margin");
    tanggal("Dari", "2027-01-01");
    tanggal("Sampai", "2027-01-31");
    await muat(u, "Laporan margin penjualan");
    await waitFor(() => expect(screen.getByTestId("total-Komisi").textContent).toBe("-Rp 100.000"));
    tanggal("Dari", "2027-02-01");
    tanggal("Sampai", "2027-02-12");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await waitFor(() => expect(screen.getByTestId("total-Komisi").textContent).toBe("Rp 100.000"));
  });

  it("a Muat of other dates that fails leaves the old table whole: its commission stays the one of its own period", async () => {
    const u = userEvent.setup();
    const a = await siap((a) => { dalam(a).nota.push(nota(1, "2027-01-20", { penerima: ANDI, komisi: 100_000 }), nota(2, "2027-02-03", { penerima: ANDI, komisi: 7_000 })); }, "/laporan/penjualan");
    await tab(u, "Margin");
    tanggal("Dari", "2027-01-01");
    tanggal("Sampai", "2027-01-31");
    await muat(u, "Laporan margin penjualan");
    await waitFor(() => expect(screen.getByTestId("total-Komisi").textContent).toBe("-Rp 100.000"));
    tanggal("Dari", "2027-02-01");
    tanggal("Sampai", "2027-02-12");
    vi.spyOn(a, "penjualanMargin").mockRejectedValueOnce(new GalatTransport("putus"));
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText("Tidak ada koneksi");
    expect(kepala("Laporan margin penjualan")).toContain("01-01-2027 s/d 31-01-2027");
    expect(screen.getByTestId("total-Komisi").textContent).toBe("-Rp 100.000");
  });
});

describe("R3b: the commission list", () => {
  it("Per kasir groups by the cashier; two projects of one name are told apart by their tukang; Dibayar di kasir is what a payment with that nota took", async () => {
    const u = userEvent.setup();
    const a = await siap((a) => {
      siapkanAndi(a);
      dalam(a).proyek.push(proyek(1, "Rumah Contoh", ANDI), proyek(2, "rumah  contoh", INTERIOR), proyek(3, "Ruko Contoh", ANDI));
      dalam(a).nota.push(
        nota(1, "2027-02-02", { penerima: ANDI, komisi: 100_000, proyek: proyek(1, "x", ANDI).id as string }),
        nota(2, "2027-02-03", { penerima: INTERIOR, komisi: 50_000, proyek: proyek(2, "x", ANDI).id as string, kasir: ["uid-senior-1", "Sinta Senior"] }),
        nota(3, "2027-02-04", { penerima: ANDI, komisi: 20_000, proyek: proyek(3, "x", ANDI).id as string }),
      );
    });
    await bayar(a, ANDI, 60_000, idNota(1));
    await tab(u, "Komisi");
    await muat(u, KOMISI);
    expect(kolom(KOMISI, "Proyek")).toEqual(["Rumah Contoh · Pak Andi Tukang", "rumah  contoh · CV Contoh Interior", "Ruko Contoh"]);
    expect(kolom(KOMISI, "Dibayar di kasir")).toEqual(["Rp 60.000", "", ""]);
    screen.getByText("Dibayar di kasir: pembayaran yang mencatat nomor nota ini. Pembayaran dari Saldo tidak menyebut nota, jadi kolom kosong belum tentu belum dibayar.");
    screen.getByText("Menurut tanggal nota");
    await u.selectOptions(screen.getByLabelText("Tampilan"), "Per bulan");
    await u.selectOptions(screen.getByLabelText("Kelompok"), "Per kasir");
    await muat(u, "Laporan komisi per bulan");
    expect(kolom("Laporan komisi per bulan", "Kasir")).toEqual(["Sari Kasir", "Sinta Senior"]);
  });

  it("the period views open from 1 January (weeks: the Monday 12 weeks back), a date the user chose stays", async () => {
    const u = userEvent.setup();
    await siap();
    await tab(u, "Komisi");
    expect(nilaiKotak("Dari")).toBe("2027-02-01");
    await u.selectOptions(screen.getByLabelText("Tampilan"), "Per bulan");
    expect(nilaiKotak("Dari")).toBe("2027-01-01");
    await u.selectOptions(screen.getByLabelText("Tampilan"), "Per tahun");
    expect(nilaiKotak("Dari")).toBe("2027-01-01");
    await u.selectOptions(screen.getByLabelText("Tampilan"), "Per minggu");
    expect(nilaiKotak("Dari")).toBe("2026-11-16");
    tanggal("Dari", "2027-01-15");
    await u.selectOptions(screen.getByLabelText("Tampilan"), "Per bulan");
    expect(nilaiKotak("Dari")).toBe("2027-01-15");
  });

  it("a period cut by the chosen dates is marked (sebagian), a whole one is not", () => {
    expect(dariBawaan("minggu", "2027-02-12")).toBe("2026-11-16");
    expect(labelDalamRentang("2027-01-01", "bulan", { dari: "2027-01-01", sampai: "2027-01-31" })).not.toContain("sebagian");
    expect(labelDalamRentang("2027-01-01", "bulan", { dari: "2027-01-02", sampai: "2027-01-31" })).toContain("(sebagian)");
    expect(labelDalamRentang("2027-01-01", "bulan", { dari: "2027-01-01", sampai: "2027-01-30" })).toContain("(sebagian)");
  });

  it("the active filters are in the print heading, the Excel file name and its sheet Ringkasan", async () => {
    const u = userEvent.setup();
    await siap((a) => { dalam(a).nota.push(nota(1, "2027-02-02", { penerima: ANDI, komisi: 100_000 })); });
    await tab(u, "Komisi");
    await waitFor(() => expect(within(screen.getByLabelText("Tukang")).getByRole("option", { name: "Pak Andi Tukang" })).toBeTruthy());
    await u.selectOptions(screen.getByLabelText("Tukang"), "Pak Andi Tukang");
    await muat(u, KOMISI);
    const kepala = [...screen.getByRole("table", { name: KOMISI }).querySelectorAll(".kepala-cetak-baris")].map((r) => r.textContent);
    expect(kepala[2]).toBe("01-02-2027 s/d 12-02-2027 · Tukang: Pak Andi Tukang");
    let blob: Blob | null = null;
    URL.createObjectURL = vi.fn((b: Blob) => { blob = b; return "blob:uji"; });
    URL.revokeObjectURL = vi.fn();
    const nama: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { nama.push(this.download); });
    await u.click(screen.getByRole("button", { name: "Unduh Excel" }));
    expect(nama[0]).toContain("tukang-pak-andi-tukang");
    expect((await bacaLembar(await bacaBlob(blob!), "Ringkasan")).map((r) => r[0])).toContain("Saringan Tukang: Pak Andi Tukang");
  });

  it("after a filter changes the old rows are marked until Muat, on every report; sortable headers say so and carry aria-sort", async () => {
    const u = userEvent.setup();
    await siap((a) => { dalam(a).nota.push(nota(1, "2027-02-02", { penerima: ANDI, komisi: 100_000 })); }, "/laporan/penjualan");
    await tab(u, "Margin");
    await muat(u, "Laporan margin penjualan");
    expect(screen.queryByText("Saringan berubah, tekan Muat")).toBeNull();
    tanggal("Dari", "2027-01-01");
    screen.getByText("Saringan berubah, tekan Muat");
    expect(screen.getByRole("table", { name: "Laporan margin penjualan" }).closest('[data-basi="ya"]')).not.toBeNull();
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await waitFor(() => expect(screen.queryByText("Saringan berubah, tekan Muat")).toBeNull());
  });

  it("says once how to sort, marks the headers with arrows and aria-sort, and keeps amounts on one line on screen", async () => {
    const u = userEvent.setup();
    await siap((a) => { dalam(a).nota.push(nota(1, "2027-02-02", { penerima: ANDI, komisi: 100_000 })); });
    await tab(u, "Komisi");
    await muat(u, KOMISI);
    expect(screen.getAllByText("Tekan judul kolom untuk mengurutkan")).toHaveLength(1);
    const kepala = within(screen.getByRole("table", { name: KOMISI })).getByRole("columnheader", { name: "Komisi" });
    expect(kepala.textContent).toContain("▲▼");
    expect(kepala.getAttribute("aria-sort")).toBe("none");
    expect(within(screen.getByRole("table", { name: KOMISI })).getByRole("cell", { name: "02-02-2027" }).className).toContain("whitespace-nowrap");
  });
});

it("the warning not to add up \"Dibayar di kasir\" belongs to the rows on screen, not to the Status box", async () => {
  const u = userEvent.setup();
  await siap((a) => { dalam(a).nota.push(nota(1, "2027-02-02", { penerima: ANDI, komisi: 100_000, status: "dikoreksi", berakhir: "2027-02-02" }), nota(2, "2027-02-02", { penerima: ANDI, komisi: 90_000 })); });
  await tab(u, "Komisi");
  await u.selectOptions(screen.getByLabelText("Status"), "Semua");
  await muat(u, KOMISI);
  screen.getByText(/jadi kolom ini jangan dijumlahkan/);
  await u.selectOptions(screen.getByLabelText("Status"), "Aktif");
  screen.getByText(/jadi kolom ini jangan dijumlahkan/);   // the table still holds the corrected nota
  await u.click(screen.getByRole("button", { name: "Muat" }));
  await waitFor(() => expect(screen.queryByText(/jadi kolom ini jangan dijumlahkan/)).toBeNull());
});

describe("R3c: the PPh 21 record", () => {
  it("DPP is bruto x dasar, rounded half up to whole rupiah", () => {
    expect(dppBayar({ bruto: 10_001n, dasarPersen: 50 } as never)).toBe(5_001n);
    expect(dppBayar({ bruto: 10_000n, dasarPersen: 50 } as never)).toBe(5_000n);
  });

  it("Per tukang keeps payments under two identity numbers apart; the detail names the cancellation and an ended nota", async () => {
    const u = userEvent.setup();
    const a = await siap((a) => { siapkanAndi(a); dalam(a).nota.push(nota(1, "2027-02-02", { penerima: ANDI, komisi: 100_000 })); });
    await bayar(a, ANDI, 10_000, idNota(1));
    siapkanAndi(a, "3174000000000002");
    const p2 = await bayar(a, ANDI, 20_000);
    const batal = await a.aksiSekali("batalkan_bayar_komisi", CV, kunciBaru(), { versi: 1, bayar_komisi_id: p2, alasan: "Salah catat" });
    expect(batal.ok, JSON.stringify([batal.kode])).toBe(true);
    await bayar(a, ANDI, 30_000);
    dalam(a).nota[0]!.status = "dibatalkan";
    await tab(u, "Pembayaran");
    screen.getByText("Menurut tanggal bayar");
    await u.selectOptions(screen.getByLabelText("Status"), "Semua");
    await muat(u, BAYAR);
    expect(kolom(BAYAR, "Nota")).toEqual(["N-0001 (nota dibatalkan)", "", ""]);
    expect(kolom(BAYAR, "Tanggal batal")).toEqual(["", "12-02-2027", ""]);
    expect(kolom(BAYAR, "Dibatalkan oleh")[1]).not.toBe("");
    expect(kolom(BAYAR, "Alasan batal")[1]).toBe("Salah catat");
    await u.selectOptions(screen.getByLabelText("Tampilan"), "Per bulan");
    await u.selectOptions(screen.getByLabelText("Kelompok"), "Per tukang");
    await muat(u, "Laporan pembayaran komisi per bulan");
    expect(kolom("Laporan pembayaran komisi per bulan", "NIK/NPWP")).toEqual(["3174000000000001", "3174000000000002"]);
    await u.selectOptions(screen.getByLabelText("Kelompok"), "Per kasir");
    await muat(u, "Laporan pembayaran komisi per bulan");
    expect(kolom("Laporan pembayaran komisi per bulan", "Jumlah pembayaran")).toEqual(["2"]);
    expect(sel("Laporan pembayaran komisi per bulan")[0]).toContain("Dibayar oleh");
  });

  it("cancelling a payment reads the list again under the heading of the last Muat", async () => {
    const u = userEvent.setup();
    const a = await siap((a) => { siapkanAndi(a); dalam(a).nota.push(nota(1, "2027-02-02", { penerima: ANDI, komisi: 100_000 })); });
    await bayar(a, ANDI, 10_000);
    await tab(u, "Pembayaran");
    await muat(u, BAYAR);
    const kepala = () => [...screen.getByRole("table", { name: BAYAR }).querySelectorAll(".kepala-cetak-baris")][2]!.textContent;
    tanggal("Dari", "2027-01-01");
    await u.click(screen.getByRole("button", { name: "Batalkan" }));
    const d = await screen.findByRole("dialog", { name: "Batalkan pembayaran komisi?" });
    await u.type(within(d).getByLabelText("Alasan"), "Salah catat");
    await u.click(within(d).getByRole("button", { name: "Batalkan pembayaran" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Batalkan" })).toBeNull());
    expect(kepala()).toBe("01-02-2027 s/d 12-02-2027");
    screen.getByText("Saringan berubah, tekan Muat");
  });

  // rows, heading and filter always belong together: two payments on 12 February, the first is cancelled in each case
  const duaBayar = async (u: U): Promise<AdapterPalsu> => {
    const a = await siap((a) => { siapkanAndi(a); dalam(a).nota.push(nota(1, "2027-02-02", { penerima: ANDI, komisi: 100_000 })); });
    await bayar(a, ANDI, 10_000);
    await bayar(a, ANDI, 20_000);
    await tab(u, "Pembayaran");
    await muat(u, BAYAR);
    await waitFor(() => expect(bruto()).toBe("Rp 30.000"));
    return a;
  };
  const bruto = () => screen.getByTestId("total-Total komisi bruto").textContent;
  const batalkanSepuluhRibu = async (u: U) => {
    await u.click(within(within(screen.getByRole("table", { name: BAYAR })).getAllByRole("row").find((r) => within(r).queryByText("Rp 10.000"))!).getByRole("button", { name: "Batalkan" }));
    const d = await screen.findByRole("dialog", { name: "Batalkan pembayaran komisi?" });
    await u.type(within(d).getByLabelText("Alasan"), "Salah catat");
    await u.click(within(d).getByRole("button", { name: "Batalkan pembayaran" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  };

  it("a cancellation while a date box is empty still takes the payment out, and the next Muat reads the dates in the boxes", async () => {
    const u = userEvent.setup();
    await duaBayar(u);
    tanggal("Dari", "");
    await batalkanSepuluhRibu(u);
    await waitFor(() => expect(bruto()).toBe("Rp 20.000"));
    expect(kepala(BAYAR)).toContain("01-02-2027 s/d 12-02-2027");
    tanggal("Dari", "2027-01-01");
    tanggal("Sampai", "2027-01-31");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await waitFor(() => expect(kepala(BAYAR)).toContain("01-01-2027 s/d 31-01-2027"));
    expect(isi(BAYAR)).toHaveLength(0);
  });

  it("a cancellation after a Muat of other dates that failed reads the period of the heading again", async () => {
    const u = userEvent.setup();
    const a = await duaBayar(u);
    tanggal("Dari", "2027-01-01");
    tanggal("Sampai", "2027-01-31");
    vi.spyOn(a, "bayarKomisi").mockRejectedValueOnce(new GalatTransport("putus"));
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText("Tidak ada koneksi");
    await batalkanSepuluhRibu(u);
    await waitFor(() => expect(bruto()).toBe("Rp 20.000"));
    expect(kepala(BAYAR)).toContain("01-02-2027 s/d 12-02-2027");
  });

  it("a slow Muat read before a cancellation never brings the cancelled payment back as paid", async () => {
    const u = userEvent.setup();
    const a = await duaBayar(u);
    let lepas = () => {};
    const tunggu = new Promise<void>((r) => { lepas = r; });
    const asli = a.bayarKomisi.bind(a);
    vi.spyOn(a, "bayarKomisi").mockImplementationOnce(async (...x) => { const h = await asli(...x); await tunggu; return h; });
    tanggal("Dari", "2027-01-01");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await batalkanSepuluhRibu(u);
    // the read asked again is the one that was under way: its dates, and the database as it is now
    await waitFor(() => expect(kepala(BAYAR)).toContain("01-01-2027 s/d 12-02-2027"));
    expect(bruto()).toBe("Rp 20.000");
    await act(async () => { lepas(); await tunggu; });
    expect(bruto()).toBe("Rp 20.000");
    expect((screen.getByRole("button", { name: "Muat" }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("R3e: the words for commission payments and projects", () => {
  it("Riwayat perubahan names the actions and marks a new project as made", () => {
    expect([labelAksi("bayar_komisi"), labelAksi("batalkan_bayar_komisi"), labelAksi("simpan_proyek")]).toEqual(["Bayar komisi", "Batalkan bayar komisi", "Simpan proyek"]);
    // the settings and the mark have names; a rate is shown as a percent, not in basis points
    const s = ringkasPerubahan("pengaturan_pajak", { komisi_dasar_persen: 50, komisi_tarif_bp: 500 }, { komisi_dasar_persen: 40, komisi_tarif_bp: 250 });
    expect(s.baris.map((b) => [b.label, b.lama, b.baru])).toEqual([["Dasar PPh 21 komisi (%)", "50", "40"], ["Tarif PPh 21 komisi (%)", "5", "2,5"]]);
    expect(["terima_komisi", "komisi_kode_objek", "komisi_selisih_penuh"].map(labelKolom)).toEqual(["Tukang komisi tetap", "Kode objek pajak komisi", "Komisi tanpa potong PPN"]);
    // what the database writes (jsonb: the shortest key first): the tukang is named and the rates are percents within the few lines shown
    const b = ringkasPerubahan("mutasi_uang", null, { neto: 975, bruto: 1000, jenis: "komisi_dibayar", pph21: 25, jumlah: -975, tempat: "rekening", nota_id: null, tarif_bp: 500,
      penerima_id: "x", dasar_persen: 50, penerima_nama: "Pak Contoh", saldo_sesudah: 0, bayar_komisi_id: "y" });
    expect(b.baris.map((x) => `${x.label}: ${x.baru}`)).toEqual(expect.arrayContaining(["Penerima: Pak Contoh", "Komisi bruto: 1000", "PPh 21 dipotong: 25", "Tarif PPh 21 (%): 5"]));
    const t = ringkasPerubahan("pengaturan_pajak", null, { id: "x", pkp: true, catatan: "x", toko_id: "y", dibuat_oleh: "z", dpp_penyebut: 12, tarif_ppn_bp: 1200, berlaku_mulai: "2027-02-01", berlaku_surut: false,
      dpp_pembilang: 11, komisi_tarif_bp: 250, dasar_ppn_eceran: "nota", komisi_kode_objek: "21-100-09", komisi_dasar_persen: 40, komisi_selisih_penuh: true });
    expect(t.baris.map((x) => `${x.label}: ${x.baru}`)).toEqual(expect.arrayContaining(["PKP: ya", "Berlaku mulai: 2027-02-01", "Tarif PPN (%): 12", "Komisi tanpa potong PPN: ya", "Dasar PPh 21 komisi (%): 40", "Tarif PPh 21 komisi (%): 2,5", "Kode objek pajak komisi: 21-100-09"]));
    const p = ringkasPerubahan("proyek", null, { id: "x", nama: "Rumah Contoh", nama_kunci: "rumah contoh", pemilik_rumah: "Ibu Contoh" });
    expect(p.jenis).toBe("buat");
    expect(p.baris.map((b) => b.label)).toEqual(["Nama", labelKolom("pemilik_rumah")]);
    expect(labelKolom("pemilik_rumah")).toBe("Pemilik rumah");
  });

  it("the plus row of a cancelled payment is 'Pembatalan komisi' in Kas kantor, Kas harian and Sesi kas", () => {
    expect(labelMutasiKas({ jenis: "komisi_dibayar", jumlah: 39_000, pindahUang: null })).toBe("Pembatalan komisi");
    expect(labelJenisKas("komisi_dibayar", 39_000)).toBe("Pembatalan komisi");
    expect(labelMutasiKas({ jenis: "komisi_dibayar", jumlah: -39_000, pindahUang: null })).not.toBe("Pembatalan komisi");
    expect(labelJenisKas("komisi_dibayar", -39_000)).not.toBe("Pembatalan komisi");
  });
});
