// The owner's tabs "Pembayaran" and "Saldo" of "Proyek & Komisi" and the commission lines of the margin report (phase K4b, [rev 3.53], decisions
// 389-392): the payments with their PPh 21 (detail, every period view, sorting, Excel), the cancellation with its reason, the balance per tukang
// (a negative one as an over-payment), paying from the balance with the live PPh 21 lines, and "Komisi" / "Margin setelah komisi" under the margin
// summary. The fake backend's reads and rules are on trial too. Every name and number is invented.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { potongKomisi } from "@pos/hitung";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { rupiahBesar } from "../src/data/waktu.ts";
import { bacaLembar } from "../src/data/xlsx.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
const FEB = new Date("2027-02-02T03:00:00Z");   // 2 Feb 2027 10:00 WIB: both stores sell
const ANDI = "0c0f0000-0000-4000-8000-c00000000001";   // "Pak Andi Tukang" (P-001), no identity until given one
const INTERIOR = "0c0f0000-0000-4000-8000-c00000000002";   // "CV Contoh Interior" (P-002), NPWP of 16 digits
const NIK_ANDI = "3201010101010001";
let jam = FEB;

beforeEach(() => { jam = FEB; vi.useFakeTimers({ toFake: ["Date"], now: FEB }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); pengaturanKirim.opsi = {}; sessionStorage.clear(); });

type Dalam = { pelanggan: { id: string; jenisIdentitas: string | null; nomorIdentitas: string | null; orangBadan: string; terimaKomisi: boolean }[]; nota: M[]; mutasi: M[]; sesi: { ditutupPada: string | null }[] };
const dalam = (a: AdapterPalsu) => a as unknown as Dalam;
const hari = (iso: string) => { jam = new Date(`${iso}T03:00:00Z`); };
const beriNik = (a: AdapterPalsu) => { const p = dalam(a).pelanggan.find((x) => x.id === ANDI)!; p.jenisIdentitas = "nik"; p.nomorIdentitas = NIK_ANDI; };
const netoDari = (b: number) => potongKomisi(b, 50, 500).neto;
const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
/** [rev 3.54] (decision 401) commission to a business is held, so the second tukang these tests pay is a person. */
const jadikanOrang = (a: AdapterPalsu) => { dalam(a).pelanggan.find((x) => x.id === INTERIOR)!.orangBadan = "orang_pribadi"; };

/** A nota of the CV (or another store) as the database would hold it, naming a commission recipient (invented). */
function nota(id: number, tanggal: string, o: { toko?: string; status?: string; penerima?: string | null; total: number; komisi?: number | null }): M {
  return {
    id: `d0000000-0000-4000-8000-${String(id).padStart(12, "0")}`, nomor: `N-${String(id).padStart(4, "0")}`, tanggal, toko_id: o.toko ?? CV, status: o.status ?? "aktif",
    pelanggan_id: "00000000-0000-4000-8000-000000000001", pembeli: { nama: "Pembeli Contoh" }, total: o.total, proyek_id: null, baris: [], pembayaran: [], jenis_nota: "eceran",
    komisi: o.penerima ? { penerima_id: o.penerima, jumlah: o.komisi ?? 0 } : null, kasir_uid: "uid-kasir-1", kasir_nama: "Sari Kasir",
  };
}
async function bayarAksi(a: AdapterPalsu, penerima: string, bruto: number, tempat: "laci" | "kas" | "rekening", tgl?: string): Promise<string> {
  if (tgl) hari(tgl);
  const j = await a.aksiSekali("bayar_komisi", CV, kunciBaru(), { versi: 1, penerima_id: penerima, bruto, tempat, nota_id: null, catatan: null, neto_tampil: netoDari(bruto), saldo_tampil: a.komisi.saldo(CV, penerima) });
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return (j.data as { bayar_komisi: { id: string } }).bayar_komisi.id;
}
const danaiKas = (a: AdapterPalsu, jumlah: number) => dalam(a).mutasi.push({ id: kunciBaru(), tokoId: CV, tempat: "kas", sesiId: null, jenis: "setoran_modal", jumlah, catatan: null, waktu: FEB.toISOString(), dibuatOleh: "Uji", notaNomor: null });

async function masuk(email = "pemilik@contoh.test"): Promise<AdapterPalsu> {
  const a = new AdapterPalsu({ sekarang: () => jam });
  await a.masuk(email, "sandi123");
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
function pasang(a: AdapterPalsu, jalur = "/komisi") {
  return render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
/** The cells of the rows of a table, header row first (the print header rows are hidden from the accessibility tree). */
const sel = (nama: string): string[][] => within(screen.getByRole("table", { name: nama })).getAllByRole("row").map((r) => [...r.querySelectorAll("th,td")].map((c) => c.textContent!.replace(/[▲▼]/g, "").trim()));
const isi = (nama: string): string[][] => sel(nama).slice(1);
const angka = (t: string) => Number(t.replace(/[^\d-]/g, ""));
const tanggal = (label: string, nilai: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: nilai } });
const total = (label: string) => screen.getByTestId(`total-${label}`).textContent;
const bacaBlob = (b: Blob) => new Promise<ArrayBuffer>((ok, gagal) => { const r = new FileReader(); r.onload = () => ok(r.result as ArrayBuffer); r.onerror = () => gagal(r.error); r.readAsArrayBuffer(b); });
async function unduh(u: U) {
  let blob: Blob | null = null;
  URL.createObjectURL = vi.fn((b: Blob) => { blob = b; return "blob:uji"; });
  URL.revokeObjectURL = vi.fn();
  const nama: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { nama.push(this.download); });
  await u.click(screen.getByRole("button", { name: "Unduh Excel" }));
  expect(nama).toHaveLength(1);
  return { nama: nama[0]!, bytes: await bacaBlob(blob!) };
}

/** The scenario of the payments: Andi has 300.000 accrued (a cancelled nota of 30.000 does not count) and Interior 50.000; four payments in February. */
async function siapBayar() {
  const a = await masuk();
  beriNik(a);
  jadikanOrang(a);
  dalam(a).nota.push(
    nota(1, "2027-01-05", { penerima: ANDI, total: 1_000_000, komisi: 100_000 }),
    nota(2, "2027-01-12", { penerima: INTERIOR, total: 500_000, komisi: 50_000 }),
    nota(3, "2027-01-20", { penerima: ANDI, total: 2_000_000, komisi: 200_000 }),
    nota(4, "2027-01-25", { penerima: ANDI, total: 300_000, komisi: 30_000, status: "dibatalkan" }),
    nota(5, "2027-01-26", { toko: TOKO2, penerima: ANDI, total: 900_000, komisi: 90_000 }),   // the other store: in no list of this one
  );
  danaiKas(a, 1_000_000);
  const p1 = await bayarAksi(a, ANDI, 100_000, "rekening", "2027-02-02");
  const p2 = await bayarAksi(a, ANDI, 40_000, "kas", "2027-02-03");
  const p3 = await bayarAksi(a, INTERIOR, 20_000, "rekening", "2027-02-10");
  const p4 = await bayarAksi(a, ANDI, 10_000, "rekening", "2027-02-11");
  hari("2027-02-12");
  const batal = await a.aksiSekali("batalkan_bayar_komisi", CV, kunciBaru(), { versi: 1, bayar_komisi_id: p4, alasan: "Salah catat" });
  expect(batal.ok, JSON.stringify([batal.kode, batal.rincian])).toBe(true);
  hari("2027-02-02");
  pasang(a);
  await screen.findByRole("heading", { name: "Proyek & Komisi" });
  return { a, p1, p2, p3, p4 };
}
async function bukaPembayaran(u: U) {
  await u.click(screen.getByRole("tab", { name: "Pembayaran" }));
  await screen.findByRole("button", { name: "Muat" });
  tanggal("Dari", "2027-02-01");
  tanggal("Sampai", "2027-02-28");
}
const muat = (u: U) => u.click(screen.getByRole("button", { name: "Muat" }));
async function tampilkan(u: U, tampilan: string, kelompok?: string) {
  await bukaPembayaran(u);
  await u.selectOptions(screen.getByLabelText("Tampilan"), tampilan);
  if (kelompok) await u.selectOptions(screen.getByLabelText("Kelompok"), kelompok);
  await muat(u);
}
const DETAIL = "Laporan pembayaran komisi";

describe("the tab Pembayaran: the detail view", () => {
  it("opens on this month, reads nothing before Muat, lists the paid payments with the PPh 21 record and totals them without the cancelled one", async () => {
    const u = userEvent.setup();
    const { a } = await siapBayar();
    const baca = vi.spyOn(a, "bayarKomisi");
    await u.click(screen.getByRole("tab", { name: "Pembayaran" }));
    expect((screen.getByLabelText("Dari") as HTMLInputElement).value).toBe("2027-02-01");
    expect((screen.getByLabelText("Status") as HTMLSelectElement).value).toBe("dibayar");
    expect(within(screen.getByLabelText("Status")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Semua", "Dibayar", "Dibatalkan"]);
    expect(baca).not.toHaveBeenCalled();
    tanggal("Sampai", "2027-02-28");
    await muat(u);
    await screen.findByRole("table", { name: DETAIL });
    const nama = (await a.bayarKomisi(CV, { dari: "2027-02-01", sampai: "2027-02-28" }, 10, 0))[0]!.dibuatOlehNama!;
    expect(sel(DETAIL)[0]).toEqual(["Tanggal", "Tukang", "Orang/Badan", "Jenis identitas", "NIK/NPWP", "Kode objek", "Komisi bruto", "Dasar (%)", "Tarif (%)", "DPP", "PPh 21", "Diterima", "Tempat", "Nota", "Dibayar oleh", "Status", "Aksi"]);   // nothing cancelled among them: no empty columns for that (the Excel file has them)
    expect(isi(DETAIL)).toEqual([
      ["02-02-2027", "Pak Andi Tukang", "Orang pribadi", "NIK", NIK_ANDI, "", "Rp 100.000", "50", "5", "Rp 50.000", "Rp 2.500", "Rp 97.500", "Rekening", "", nama, "Dibayar", "Batalkan"],
      ["03-02-2027", "Pak Andi Tukang", "Orang pribadi", "NIK", NIK_ANDI, "", "Rp 40.000", "50", "5", "Rp 20.000", "Rp 1.000", "Rp 39.000", "Kas", "", nama, "Dibayar", "Batalkan"],
      ["10-02-2027", "CV Contoh Interior", "Orang pribadi", "NPWP", "0123456789012345", "", "Rp 20.000", "50", "5", "Rp 10.000", "Rp 500", "Rp 19.500", "Rekening", "", nama, "Dibayar", "Batalkan"],
    ]);
    expect([total("Total komisi bruto"), total("Total PPh 21 dipotong"), total("Total diterima tukang")]).toEqual(["Rp 160.000", "Rp 4.000", "Rp 156.000"]);
    // only this store's payments were asked for
    expect(baca.mock.calls.every((c) => c[0] === CV)).toBe(true);
  });

  it("Status Semua also lists the cancelled one, with its reason and no Batalkan button, but it counts in no total; Dibatalkan lists it alone", async () => {
    const u = userEvent.setup();
    await siapBayar();
    await bukaPembayaran(u);
    await u.selectOptions(screen.getByLabelText("Status"), "Semua");
    await muat(u);
    await screen.findByRole("table", { name: DETAIL });
    const baris = isi(DETAIL);
    expect(baris.map((r) => [r[6], r[15], r[18], r[19]])).toEqual([
      ["Rp 100.000", "Dibayar", "", "Batalkan"], ["Rp 40.000", "Dibayar", "", "Batalkan"], ["Rp 20.000", "Dibayar", "", "Batalkan"], ["Rp 10.000", "Dibatalkan", "Salah catat", ""],
    ]);
    expect([total("Total komisi bruto"), total("Total PPh 21 dipotong"), total("Total diterima tukang")]).toEqual(["Rp 160.000", "Rp 4.000", "Rp 156.000"]);
    await u.selectOptions(screen.getByLabelText("Status"), "Dibatalkan");
    await muat(u);
    await waitFor(() => expect(isi(DETAIL)).toHaveLength(1));
    expect(isi(DETAIL)[0]![6]).toBe("Rp 10.000");
    expect([total("Total komisi bruto"), total("Total PPh 21 dipotong"), total("Total diterima tukang")]).toEqual(["Rp 0", "Rp 0", "Rp 0"]);
  });

  it("the Tukang filter offers the tukang met in the rows and narrows the next read; the period limits the rows", async () => {
    const u = userEvent.setup();
    await siapBayar();
    await bukaPembayaran(u);
    expect(within(screen.getByLabelText("Tukang")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Semua"]);
    await muat(u);
    await screen.findByRole("table", { name: DETAIL });
    expect(within(screen.getByLabelText("Tukang")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Semua", "CV Contoh Interior", "Pak Andi Tukang"]);
    await u.selectOptions(screen.getByLabelText("Tukang"), "CV Contoh Interior");
    await muat(u);
    await waitFor(() => expect(isi(DETAIL)).toHaveLength(1));
    expect(total("Total komisi bruto")).toBe("Rp 20.000");
    tanggal("Sampai", "2027-02-05");
    await u.selectOptions(screen.getByLabelText("Tukang"), "Semua");
    await muat(u);
    await waitFor(() => expect(isi(DETAIL).map((r) => r[0])).toEqual(["02-02-2027", "03-02-2027"]));
    expect(total("Total komisi bruto")).toBe("Rp 140.000");
  });

  it("sorts by a clicked column, ascending then descending, text and numbers", async () => {
    const u = userEvent.setup();
    await siapBayar();
    await bukaPembayaran(u);
    await muat(u);
    await screen.findByRole("table", { name: DETAIL });
    const kepala = (n: string) => within(screen.getByRole("columnheader", { name: new RegExp(`^${n.replace(/[()]/g, "\\$&")}$`) })).getByRole("button");
    await u.click(kepala("Komisi bruto"));
    expect(isi(DETAIL).map((r) => angka(r[6]!))).toEqual([20_000, 40_000, 100_000]);
    await u.click(kepala("Komisi bruto"));
    expect(isi(DETAIL).map((r) => angka(r[6]!))).toEqual([100_000, 40_000, 20_000]);
    await u.click(kepala("Tukang"));
    expect(isi(DETAIL).map((r) => r[1])).toEqual(["CV Contoh Interior", "Pak Andi Tukang", "Pak Andi Tukang"]);
    await u.click(kepala("Tanggal"));
    await u.click(kepala("Tanggal"));
    expect(isi(DETAIL).map((r) => r[0])).toEqual(["10-02-2027", "03-02-2027", "02-02-2027"]);
  });

  it("the Excel file has the rows as shown, in the order shown, with the three totals", async () => {
    const u = userEvent.setup();
    await siapBayar();
    await bukaPembayaran(u);
    await muat(u);
    await screen.findByRole("table", { name: DETAIL });
    await u.click(within(screen.getByRole("columnheader", { name: /^Komisi bruto/ })).getByRole("button"));   // ascending
    const tampil = isi(DETAIL);
    const { nama, bytes } = await unduh(u);
    expect(nama).toBe("laporan-pembayaran-komisi_cv_2027-02-01_2027-02-28.xlsx");
    const l = await bacaLembar(bytes, "Pembayaran komisi");
    expect(l[0]).toEqual(["Tanggal", "Tukang", "Orang/Badan", "Jenis identitas", "NIK/NPWP", "Kode objek", "Komisi bruto", "Dasar (%)", "Tarif (%)", "DPP", "PPh 21", "Diterima", "Tempat", "Nota", "Dibayar oleh", "Status", "Tanggal batal", "Dibatalkan oleh", "Alasan batal"]);
    expect(l.slice(1).map((r) => [r[1], r[3], r[4], r[6], r[7], r[8], r[9], r[10], r[11], r[12], r[15]])).toEqual(
      tampil.map((r) => [r[1], r[3], r[4], angka(r[6]!), angka(r[7]!), angka(r[8]!), angka(r[9]!), angka(r[10]!), angka(r[11]!), r[12], r[15]]));
    expect(l.slice(1).map((r) => r[6])).toEqual([20_000, 40_000, 100_000]);
    expect(await bacaLembar(bytes, "Ringkasan").then((r) => r.slice(1))).toEqual([["Total komisi bruto", 160_000], ["Total PPh 21 dipotong", 4_000], ["Total diterima tukang", 156_000]]);
  });
});

describe("the tab Pembayaran: the period views (the cancelled payment is in none)", () => {
  const kolom = ["Periode", "Jumlah pembayaran", "Komisi bruto", "PPh 21", "Diterima"];
  it("Per hari", async () => {
    const u = userEvent.setup();
    await siapBayar();
    await tampilkan(u, "Per hari");
    await screen.findByRole("table", { name: `${DETAIL} per hari` });
    expect(sel(`${DETAIL} per hari`)[0]).toEqual(kolom);
    expect(isi(`${DETAIL} per hari`)).toEqual([
      ["02/02/2027", "1", "Rp 100.000", "Rp 2.500", "Rp 97.500"], ["03/02/2027", "1", "Rp 40.000", "Rp 1.000", "Rp 39.000"], ["10/02/2027", "1", "Rp 20.000", "Rp 500", "Rp 19.500"],
    ]);
    expect([total("Total komisi bruto"), total("Total PPh 21 dipotong"), total("Total diterima tukang")]).toEqual(["Rp 160.000", "Rp 4.000", "Rp 156.000"]);
  });
  it("Per minggu (Monday to Sunday)", async () => {
    const u = userEvent.setup();
    await siapBayar();
    await tampilkan(u, "Per minggu");
    await screen.findByRole("table", { name: `${DETAIL} per minggu` });
    expect(isi(`${DETAIL} per minggu`)).toEqual([
      ["01/02 – 07/02/2027", "2", "Rp 140.000", "Rp 3.500", "Rp 136.500"], ["08/02 – 14/02/2027", "1", "Rp 20.000", "Rp 500", "Rp 19.500"],
    ]);
  });
  it("Per bulan and Per tahun, and Per bulan per tukang", async () => {
    const u = userEvent.setup();
    await siapBayar();
    await tampilkan(u, "Per bulan");
    await screen.findByRole("table", { name: `${DETAIL} per bulan` });
    expect(isi(`${DETAIL} per bulan`)).toEqual([["Februari 2027", "3", "Rp 160.000", "Rp 4.000", "Rp 156.000"]]);
    await u.selectOptions(screen.getByLabelText("Kelompok"), "Per tukang");
    await muat(u);
    await waitFor(() => expect(sel(`${DETAIL} per bulan`)[0]).toEqual(["Periode", "Tukang", "Orang/Badan", "Jenis identitas", "NIK/NPWP", "Kode objek", ...kolom.slice(1)]));
    expect(isi(`${DETAIL} per bulan`)).toEqual([
      ["Februari 2027", "CV Contoh Interior", "Orang pribadi", "NPWP", "0123456789012345", "", "1", "Rp 20.000", "Rp 500", "Rp 19.500"],
      ["Februari 2027", "Pak Andi Tukang", "Orang pribadi", "NIK", NIK_ANDI, "", "2", "Rp 140.000", "Rp 3.500", "Rp 136.500"],
    ]);
    await u.selectOptions(screen.getByLabelText("Tampilan"), "Per tahun");
    await u.selectOptions(screen.getByLabelText("Kelompok"), "Tanpa");
    await muat(u);
    await screen.findByRole("table", { name: `${DETAIL} per tahun` });
    expect(isi(`${DETAIL} per tahun`)).toEqual([["2027 (sebagian)", "3", "Rp 160.000", "Rp 4.000", "Rp 156.000"]]);
  });
  it("a period view is sortable and its Excel file has the rows as shown", async () => {
    const u = userEvent.setup();
    await siapBayar();
    await tampilkan(u, "Per hari");
    await screen.findByRole("table", { name: `${DETAIL} per hari` });
    await u.click(within(screen.getByRole("columnheader", { name: /^Komisi bruto/ })).getByRole("button"));
    await u.click(within(screen.getByRole("columnheader", { name: /^Komisi bruto/ })).getByRole("button"));   // descending
    const tampil = isi(`${DETAIL} per hari`);
    expect(tampil.map((r) => angka(r[2]!))).toEqual([100_000, 40_000, 20_000]);
    const { bytes } = await unduh(u);
    const l = await bacaLembar(bytes, "Pembayaran komisi");
    expect(l[0]).toEqual(kolom);
    expect(l.slice(1)).toEqual(tampil.map((r) => [r[0], angka(r[1]!), angka(r[2]!), angka(r[3]!), angka(r[4]!)]));
    expect(await bacaLembar(bytes, "Ringkasan").then((r) => r.slice(1))).toEqual([["Total komisi bruto", 160_000], ["Total PPh 21 dipotong", 4_000], ["Total diterima tukang", 156_000]]);
  });
});

describe("cancelling a payment", () => {
  const dialog = () => screen.findByRole("dialog", { name: "Batalkan pembayaran komisi?" });
  async function pilihBaris(u: U, pembayaran: string) {
    await bukaPembayaran(u);
    await muat(u);
    await screen.findByRole("table", { name: DETAIL });
    const sel = within(screen.getByRole("table", { name: DETAIL })).getAllByRole("row").find((r) => within(r).queryByText(pembayaran))!;
    await u.click(within(sel).getByRole("button", { name: "Batalkan" }));
    return dialog();
  }

  it("shows the payment's figures and where the money returns to; the reason is required; Tutup closes without sending", async () => {
    const u = userEvent.setup();
    const { a } = await siapBayar();
    const d = await pilihBaris(u, "Rp 40.000");
    expect(within(d).getByRole("heading", { name: "Batalkan pembayaran komisi?" })).toBeTruthy();
    const fig = Object.fromEntries(within(within(d).getByLabelText("Pembayaran yang dibatalkan")).getAllByText(/./).filter((x) => x.tagName === "DT").map((dt) => [dt.textContent, dt.nextElementSibling!.textContent]));
    expect(fig).toEqual({ Tukang: "Pak Andi Tukang", Tanggal: "03-02-2027", "Komisi bruto": "Rp 40.000", "PPh 21": "Rp 1.000", Diterima: "Rp 39.000", Tempat: "Kas" });
    expect(within(d).getByText("Uang kembali ke Kas.")).toBeTruthy();
    const tombol = within(d).getByRole("button", { name: "Batalkan pembayaran" }) as HTMLButtonElement;
    expect(tombol.disabled).toBe(true);
    await u.type(within(d).getByLabelText("Alasan"), "   ");
    expect(tombol.disabled).toBe(true);
    await u.click(within(d).getByRole("button", { name: "Tutup" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(log(a, "batalkan_bayar_komisi")).toHaveLength(1);   // only the set-up one
  });

  it("cancels: the mirror row is written, the payment shows Dibatalkan and leaves the totals, and the balance in the Saldo tab rises again", async () => {
    const u = userEvent.setup();
    const { a, p2 } = await siapBayar();
    const kasSebelum = dalam(a).mutasi.filter((x) => x.tempat === "kas").reduce((s, x) => s + (x.jumlah as number), 0);
    expect(kasSebelum).toBe(1_000_000 - 39_000);
    const d = await pilihBaris(u, "Rp 40.000");
    await u.type(within(d).getByLabelText("Alasan"), "  Tukang tidak jadi ambil ");
    await u.dblClick(within(d).getByRole("button", { name: "Batalkan pembayaran" }));   // one request per press
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const kirim = log(a, "batalkan_bayar_komisi").at(-1)!;
    expect(log(a, "batalkan_bayar_komisi")).toHaveLength(2);
    expect(kirim.muatan).toEqual({ versi: 1, bayar_komisi_id: p2, alasan: "Tukang tidak jadi ambil" });
    // the mirror: a plus row of the same kind at the same place, the money is back in the kas
    const cermin = dalam(a).mutasi.find((x) => x.bayarKomisiId === p2 && x.membalikMutasiId !== undefined)!;
    expect(cermin).toMatchObject({ jenis: "komisi_dibayar", tempat: "kas", jumlah: 39_000, catatan: "Tukang tidak jadi ambil" });
    expect(dalam(a).mutasi.filter((x) => x.tempat === "kas").reduce((s, x) => s + (x.jumlah as number), 0)).toBe(1_000_000);
    // the list is read again: the payment is gone from the paid ones, the totals follow, and a message says so
    await waitFor(() => expect(isi(DETAIL).map((r) => r[6])).toEqual(["Rp 100.000", "Rp 20.000"]));
    expect([total("Total komisi bruto"), total("Total PPh 21 dipotong"), total("Total diterima tukang")]).toEqual(["Rp 120.000", "Rp 3.000", "Rp 117.000"]);
    expect(screen.getByText("Pembayaran komisi Pak Andi Tukang Rp 40.000 dibatalkan. Uang kembali ke Kas.")).toBeTruthy();
    await u.selectOptions(screen.getByLabelText("Status"), "Semua");
    await muat(u);
    await waitFor(() => expect(isi(DETAIL)).toHaveLength(4));
    const batal = isi(DETAIL).find((r) => r[6] === "Rp 40.000")!;
    expect([batal[15], batal[18], batal[19]]).toEqual(["Dibatalkan", "Tukang tidak jadi ambil", ""]);
    // the balance of Andi: 300.000 accrued, 100.000 paid: 200.000 (it was 160.000 before)
    await u.click(screen.getByRole("tab", { name: "Saldo" }));
    await screen.findByRole("table", { name: "Saldo komisi per tukang" });
    expect(isi("Saldo komisi per tukang").find((r) => r[0] === "Pak Andi Tukang")!.slice(0, 5)).toEqual(["Pak Andi Tukang", "Rp 300.000", "Rp 100.000", "Rp 2.500", "Rp 200.000"]);
  });

  it("a payment cancelled by someone else meanwhile: the refusal is shown and the list is read again", async () => {
    const u = userEvent.setup();
    const { a, p1 } = await siapBayar();
    const d = await pilihBaris(u, "Rp 100.000");
    hari("2027-02-02");
    expect((await a.aksiSekali("batalkan_bayar_komisi", CV, kunciBaru(), { versi: 1, bayar_komisi_id: p1, alasan: "Oleh orang lain" })).ok).toBe(true);
    await u.type(within(d).getByLabelText("Alasan"), "Salah orang");
    await u.click(within(d).getByRole("button", { name: "Batalkan pembayaran" }));
    const galat = await within(d).findByRole("alert");
    expect(galat.textContent).toContain("Pembayaran komisi ini sudah dibatalkan.");
    expect(galat.textContent).toContain("BAYAR_KOMISI_SUDAH_BATAL");
    await waitFor(() => expect(isi(DETAIL).map((r) => r[6])).toEqual(["Rp 40.000", "Rp 20.000"]));
  });

  it("a cancellation from the drawer needs today's open session: the refusal is shown and nothing changes", async () => {
    const u = userEvent.setup();
    const { a } = await siapBayar();
    hari("2027-02-02");
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
    await bayarAksi(a, ANDI, 5_000, "laci", "2027-02-02");
    for (const s of dalam(a).sesi) s.ditutupPada = "2027-02-02T05:00:00Z";
    await bukaPembayaran(u);
    await muat(u);
    await screen.findByRole("table", { name: DETAIL });
    const baris = within(screen.getByRole("table", { name: DETAIL })).getAllByRole("row").find((r) => within(r).queryByText("Rp 5.000"))!;
    await u.click(within(baris).getByRole("button", { name: "Batalkan" }));
    const d = await dialog();
    expect(within(d).getByText("Uang kembali ke Laci.")).toBeTruthy();
    await u.type(within(d).getByLabelText("Alasan"), "Salah");
    await u.click(within(d).getByRole("button", { name: "Batalkan pembayaran" }));
    expect((await within(d).findByRole("alert")).textContent).toContain("SESI_KAS_BELUM_DIBUKA");
    expect(dalam(a).mutasi.filter((x) => x.membalikMutasiId !== undefined)).toHaveLength(1);   // the set-up one only
  });
});

describe("the tab Saldo", () => {
  /** Andi: 300.000 accrued, 100.000 paid, balance 200.000. Interior: 50.000 paid and then its nota cancelled: balance -50.000. */
  async function siapSaldo(kontan: boolean | "laci" = false) {
    const a = await masuk();
    dalam(a).nota.push(
      nota(1, "2027-01-05", { penerima: ANDI, total: 1_000_000, komisi: 100_000 }),
      nota(2, "2027-01-12", { penerima: INTERIOR, total: 500_000, komisi: 50_000 }),
      nota(3, "2027-01-20", { penerima: ANDI, total: 2_000_000, komisi: 200_000 }),
      nota(4, "2027-01-25", { penerima: ANDI, total: 300_000, komisi: 30_000, status: "dibatalkan" }),
      nota(5, "2027-01-26", { toko: TOKO2, penerima: ANDI, total: 900_000, komisi: 90_000 }),
    );
    jadikanOrang(a);
    beriNik(a);   // the payment withholds PPh 21: Andi needs an identity for it; it is taken away again below
    await bayarAksi(a, ANDI, 100_000, "rekening", "2027-02-02");
    await bayarAksi(a, INTERIOR, 50_000, "rekening", "2027-02-02");
    dalam(a).pelanggan.find((x) => x.id === ANDI)!.jenisIdentitas = null;
    dalam(a).pelanggan.find((x) => x.id === ANDI)!.nomorIdentitas = null;
    dalam(a).pelanggan.find((x) => x.id === ANDI)!.terimaKomisi = false;   // the mark needs a 16-digit number
    dalam(a).nota.find((n) => n.nomor === "N-0002")!.status = "dibatalkan";
    if (kontan === "laci") await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
    if (kontan === true) danaiKas(a, 1_000_000);
    hari("2027-02-02");
    pasang(a);
    await screen.findByRole("heading", { name: "Proyek & Komisi" });
    return a;
  }
  const NAMA = "Saldo komisi per tukang";
  async function bukaSaldo(u: U) {
    await u.click(screen.getByRole("tab", { name: "Saldo" }));
    await screen.findByRole("table", { name: NAMA });   // read at once, no Muat needed
  }

  it("shows the balance per tukang and the totals; a negative balance is an over-payment in the warning style and has no Bayar button", async () => {
    const u = userEvent.setup();
    const a = await siapSaldo();
    const baca = vi.spyOn(a, "saldoKomisi");
    await bukaSaldo(u);
    expect(sel(NAMA)[0]).toEqual(["Tukang", "Komisi dari nota", "Sudah dibayar (sebelum PPh 21)", "PPh 21 dipotong", "Saldo", "Identitas", "Aksi"]);
    expect(isi(NAMA)).toEqual([
      ["CV Contoh Interior", "Rp 0", "Rp 50.000", "Rp 1.250", "-Rp 50.000 Lebih bayar", "Lengkap", ""],
      ["Pak Andi Tukang", "Rp 300.000", "Rp 100.000", "Rp 2.500", "Rp 200.000", "Belum ada NIK/NPWP", "Bayar"],
    ]);
    const sel1 = within(screen.getByRole("table", { name: NAMA })).getByText("-Rp 50.000 Lebih bayar");
    expect(sel1.className).toContain("amber");
    expect(within(screen.getByRole("table", { name: NAMA })).getByText("Rp 200.000").className).not.toContain("amber");
    expect([total("Total saldo komisi"), total("Total lebih bayar")]).toEqual(["Rp 200.000", "Rp 50.000"]);
    expect(baca.mock.calls.every((c) => c[0] === CV)).toBe(true);
    // the Excel file keeps the negative number as a number
    const { bytes } = await unduh(u);
    const l = await bacaLembar(bytes, "Saldo komisi");
    expect(l.slice(1).map((r) => [r[0], r[4]])).toEqual([["CV Contoh Interior", -50_000], ["Pak Andi Tukang", 200_000]]);
  });

  it("is sortable by a column", async () => {
    const u = userEvent.setup();
    await siapSaldo();
    await bukaSaldo(u);
    await u.click(within(screen.getByRole("columnheader", { name: /^Saldo/ })).getByRole("button"));
    expect(isi(NAMA).map((r) => r[0])).toEqual(["CV Contoh Interior", "Pak Andi Tukang"]);
    await u.click(within(screen.getByRole("columnheader", { name: /^Saldo/ })).getByRole("button"));
    expect(isi(NAMA).map((r) => r[0])).toEqual(["Pak Andi Tukang", "CV Contoh Interior"]);
  });

  it("pays from the balance with another amount: the live PPh 21 lines, one payment per press, the list reads the new balance", async () => {
    const u = userEvent.setup();
    const a = await siapSaldo();
    beriNik(a);
    await bukaSaldo(u);
    await u.click(within(within(screen.getByRole("table", { name: NAMA })).getAllByRole("row").find((r) => within(r).queryByText("Pak Andi Tukang"))!).getByRole("button", { name: "Bayar" }));
    const d = await screen.findByRole("dialog", { name: "Bayar komisi Pak Andi Tukang" });
    const jumlah = within(d).getByLabelText("Jumlah (bruto)") as HTMLInputElement;
    expect(jumlah.value).toBe("200.000");
    await waitFor(() => expect(within(d).getByTestId("komisi-pph").textContent).toBe("PPh 21 (2,5 %): Rp 5.000"));
    expect(within(d).getByTestId("komisi-neto").textContent).toBe("Diterima tukang: Rp 195.000");
    expect(within(d).queryByTestId("komisi-bruto")).toBeNull();
    await u.clear(jumlah);
    await u.type(jumlah, "80000");
    expect(jumlah.value).toBe("80.000");
    expect(within(d).getByTestId("komisi-pph").textContent).toBe("PPh 21 (2,5 %): Rp 2.000");
    expect(within(d).getByTestId("komisi-neto").textContent).toBe("Diterima tukang: Rp 78.000");
    // more than the balance cannot be sent
    await u.clear(jumlah);
    await u.type(jumlah, "200001");
    expect((within(d).getByRole("button", { name: "Bayar" }) as HTMLButtonElement).disabled).toBe(true);
    await u.clear(jumlah);
    await u.type(jumlah, "80000");
    await u.selectOptions(within(d).getByLabelText("Dibayar dari"), "Rekening");
    await u.type(within(d).getByLabelText("Catatan"), "Termin pertama");
    await u.dblClick(within(d).getByRole("button", { name: "Bayar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const kirim = log(a, "bayar_komisi");
    expect(kirim).toHaveLength(3);   // the two set-up payments and this one
    expect(kirim.at(-1)!.muatan).toEqual({ versi: 1, penerima_id: ANDI, bruto: 80_000, tempat: "rekening", nota_id: null, catatan: "Termin pertama", neto_tampil: 78_000, saldo_tampil: 200_000 });
    expect(a.komisi.daftarBayar(CV).filter((b) => b.penerimaId === ANDI)).toHaveLength(2);
    expect(screen.getByText("Komisi Pak Andi Tukang dibayar: Rp 78.000 diterima tukang, dari rekening.")).toBeTruthy();
    await waitFor(() => expect(isi(NAMA).find((r) => r[0] === "Pak Andi Tukang")!.slice(0, 5)).toEqual(["Pak Andi Tukang", "Rp 300.000", "Rp 180.000", "Rp 4.500", "Rp 120.000"]));
    expect([total("Total saldo komisi"), total("Total lebih bayar")]).toEqual(["Rp 120.000", "Rp 50.000"]);
    // the payment is in the Pembayaran tab as well, with the identity the PPh 21 was withheld against
    await u.click(screen.getByRole("tab", { name: "Pembayaran" }));
    tanggal("Dari", "2027-02-01");
    tanggal("Sampai", "2027-02-28");
    await muat(u);
    await screen.findByRole("table", { name: DETAIL });
    expect(isi(DETAIL).map((r) => [r[1], r[4], r[6], r[10], r[11], r[12]])).toContainEqual(["Pak Andi Tukang", NIK_ANDI, "Rp 80.000", "Rp 2.000", "Rp 78.000", "Rekening"]);
  });

  it("an unknown outcome survives leaving the tab: back in Saldo the dialog is frozen with the same request, and Bayar sends that key again (one payment)", async () => {
    pengaturanKirim.opsi = { jeda: [0, 0, 0], acak: () => 0 };
    const u = userEvent.setup();
    const a = await siapSaldo();
    beriNik(a);
    await bukaSaldo(u);
    const barisAndi = () => within(within(screen.getByRole("table", { name: NAMA })).getAllByRole("row").find((r) => within(r).queryByText("Pak Andi Tukang"))!);
    // the request arrives, but its answer is lost every time
    const asli = a.aksiSekali.bind(a);
    const kirim = vi.spyOn(a, "aksiSekali").mockImplementation(async (...x) => { await asli(...x); throw new GalatTransport("putus", "unavailable", null); });
    await u.click(barisAndi().getByRole("button", { name: "Bayar" }));
    let d = await screen.findByRole("dialog", { name: "Bayar komisi Pak Andi Tukang" });
    const jumlah = within(d).getByLabelText("Jumlah (bruto)") as HTMLInputElement;
    await u.clear(jumlah);
    await u.type(jumlah, "50000");
    await u.selectOptions(within(d).getByLabelText("Dibayar dari"), "Rekening");
    await waitFor(() => expect((within(d).getByRole("button", { name: "Bayar" }) as HTMLButtonElement).disabled).toBe(false));
    await u.click(within(d).getByRole("button", { name: "Bayar" }));
    expect(await within(d).findByText(/Belum pasti apakah pembayaran sudah tercatat/)).toBeTruthy();
    const kunci = new Set(kirim.mock.calls.map((c) => c[2]));
    expect(kunci.size).toBe(1);
    expect(a.komisi.daftarBayar(CV).filter((b) => b.penerimaId === ANDI)).toHaveLength(2);   // the set-up payment and this one: it did arrive
    // leave the tab and come back; the connection is back
    vi.mocked(kirim).mockImplementation(asli);
    await u.click(screen.getByRole("tab", { name: "Pembayaran" }));
    await u.click(screen.getByRole("tab", { name: "Saldo" }));
    await screen.findByRole("table", { name: NAMA });
    expect(barisAndi().queryByRole("button", { name: "Bayar" })).toBeNull();
    await u.click(barisAndi().getByRole("button", { name: "Pastikan pembayaran" }));   // the words of the till's line
    d = await screen.findByRole("dialog", { name: "Bayar komisi Pak Andi Tukang" });
    expect((within(d).getByLabelText("Jumlah (bruto)") as HTMLInputElement).disabled).toBe(true);   // frozen
    expect((within(d).getByLabelText("Jumlah (bruto)") as HTMLInputElement).value).toBe("50.000");
    expect((within(d).getByLabelText("Dibayar dari") as HTMLSelectElement).value).toBe("rekening");
    await waitFor(() => expect((within(d).getByRole("button", { name: "Bayar" }) as HTMLButtonElement).disabled).toBe(false));
    await u.click(within(d).getByRole("button", { name: "Bayar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // the same key again: the stored answer, no second payment
    expect(new Set(kirim.mock.calls.map((c) => c[2]))).toEqual(kunci);
    expect(a.komisi.daftarBayar(CV).filter((b) => b.penerimaId === ANDI)).toHaveLength(2);
  });

  it("an unknown outcome that emptied the balance can still be reopened: the row offers 'Pastikan pembayaran' and it sends the same key", async () => {
    pengaturanKirim.opsi = { jeda: [0, 0, 0], acak: () => 0 };
    const u = userEvent.setup();
    const a = await siapSaldo();
    beriNik(a);
    await bukaSaldo(u);
    const barisAndi = () => within(within(screen.getByRole("table", { name: NAMA })).getAllByRole("row").find((r) => within(r).queryByText("Pak Andi Tukang"))!);
    const asli = a.aksiSekali.bind(a);
    const kirim = vi.spyOn(a, "aksiSekali").mockImplementation(async (...x) => { await asli(...x); throw new GalatTransport("putus", "unavailable", null); });
    await u.click(barisAndi().getByRole("button", { name: "Bayar" }));
    let d = await screen.findByRole("dialog", { name: "Bayar komisi Pak Andi Tukang" });
    await u.selectOptions(within(d).getByLabelText("Dibayar dari"), "Rekening");   // the whole balance, as pre-filled
    await waitFor(() => expect((within(d).getByRole("button", { name: "Bayar" }) as HTMLButtonElement).disabled).toBe(false));
    await u.click(within(d).getByRole("button", { name: "Bayar" }));
    expect(await within(d).findByText(/Belum pasti apakah pembayaran sudah tercatat/)).toBeTruthy();
    const kunci = new Set(kirim.mock.calls.map((c) => c[2]));
    const jumlahBayar = a.komisi.daftarBayar(CV).filter((b) => b.penerimaId === ANDI).length;
    vi.mocked(kirim).mockImplementation(asli);
    await u.click(screen.getByRole("tab", { name: "Pembayaran" }));
    await u.click(screen.getByRole("tab", { name: "Saldo" }));
    await screen.findByRole("table", { name: NAMA });
    // the balance is 0 now, so there is no "Bayar"; the unanswered request is still offered
    expect(barisAndi().queryByRole("button", { name: "Bayar" })).toBeNull();
    await u.click(await barisAndi().findByRole("button", { name: "Pastikan pembayaran" }));
    d = await screen.findByRole("dialog", { name: "Bayar komisi Pak Andi Tukang" });
    expect((within(d).getByLabelText("Jumlah (bruto)") as HTMLInputElement).disabled).toBe(true);
    await waitFor(() => expect((within(d).getByRole("button", { name: "Bayar" }) as HTMLButtonElement).disabled).toBe(false));
    await u.click(within(d).getByRole("button", { name: "Bayar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(new Set(kirim.mock.calls.map((c) => c[2]))).toEqual(kunci);
    expect(a.komisi.daftarBayar(CV).filter((b) => b.penerimaId === ANDI)).toHaveLength(jumlahBayar);
    await waitFor(() => expect(barisAndi().queryByRole("button", { name: "Pastikan pembayaran" })).toBeNull());
  });

  it("offers the places the owner may use: the drawer only while the store has today's open session", async () => {
    const u = userEvent.setup();
    const a = await siapSaldo();
    beriNik(a);
    await bukaSaldo(u);
    const tekanBayar = () => u.click(within(within(screen.getByRole("table", { name: NAMA })).getAllByRole("row").find((r) => within(r).queryByText("Pak Andi Tukang"))!).getByRole("button", { name: "Bayar" }));
    await tekanBayar();
    let d = await screen.findByRole("dialog", { name: "Bayar komisi Pak Andi Tukang" });
    await waitFor(() => expect(within(d).getByTestId("komisi-neto")).toBeTruthy());
    expect(within(within(d).getByLabelText("Dibayar dari")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Kas", "Rekening"]);
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
    await tekanBayar();
    d = await screen.findByRole("dialog", { name: "Bayar komisi Pak Andi Tukang" });
    await waitFor(() => expect(within(within(d).getByLabelText("Dibayar dari")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Laci", "Kas", "Rekening"]));
    expect((within(d).getByLabelText("Dibayar dari") as HTMLSelectElement).value).toBe("laci");   // the drawer first when it is there
    // paid from the drawer: the drawer's expected cash falls by what the tukang receives
    const sebelum = (await a.sesiKasAktif(CV)).sesi!.uangSeharusnya;
    await u.click(within(d).getByRole("button", { name: "Bayar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await a.sesiKasAktif(CV)).sesi!.uangSeharusnya).toBe(sebelum - netoDari(200_000));
    expect(log(a, "bayar_komisi").at(-1)!.muatan).toMatchObject({ tempat: "laci", bruto: 200_000 });
  });

  it("a place chosen before the drawer's state is read stays chosen", async () => {
    const u = userEvent.setup();
    const a = await siapSaldo("laci");
    beriNik(a);
    let lepas = () => {};
    const tunggu = new Promise<void>((r) => { lepas = r; });
    const asli = a.sesiKasAktif.bind(a);
    vi.spyOn(a, "sesiKasAktif").mockImplementation(async (t) => { await tunggu; return asli(t); });
    await bukaSaldo(u);
    await u.click(within(within(screen.getByRole("table", { name: NAMA })).getAllByRole("row").find((r) => within(r).queryByText("Pak Andi Tukang"))!).getByRole("button", { name: "Bayar" }));
    const d = await screen.findByRole("dialog", { name: "Bayar komisi Pak Andi Tukang" });
    await u.selectOptions(within(d).getByLabelText("Dibayar dari"), "Rekening");
    await act(async () => { lepas(); });
    await waitFor(() => expect(within(within(d).getByLabelText("Dibayar dari")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Laci", "Kas", "Rekening"]));
    expect((within(d).getByLabelText("Dibayar dari") as HTMLSelectElement).value).toBe("rekening");
  });

  it("the office cash (Kas) is refused with its own message when it does not hold the amount; funded, it pays from the kas", async () => {
    const u = userEvent.setup();
    const a = await siapSaldo();
    beriNik(a);
    await bukaSaldo(u);
    await u.click(within(within(screen.getByRole("table", { name: NAMA })).getAllByRole("row").find((r) => within(r).queryByText("Pak Andi Tukang"))!).getByRole("button", { name: "Bayar" }));
    const d = await screen.findByRole("dialog", { name: "Bayar komisi Pak Andi Tukang" });
    await waitFor(() => expect(within(d).getByTestId("komisi-neto")).toBeTruthy());
    await u.selectOptions(within(d).getByLabelText("Dibayar dari"), "Kas");
    await u.click(within(d).getByRole("button", { name: "Bayar" }));
    expect((await within(d).findByRole("alert")).textContent).toContain("SALDO_KAS_KURANG");
    expect(a.komisi.daftarBayar(CV).filter((b) => b.penerimaId === ANDI)).toHaveLength(1);
    danaiKas(a, 1_000_000);
    await u.click(within(d).getByRole("button", { name: "Bayar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(a.komisi.daftarBayar(CV).filter((b) => b.penerimaId === ANDI).map((b) => b.tempat)).toEqual(["rekening", "kas"]);
    // the refused try and the paying one are the same intent: one key
    const kirim = log(a, "bayar_komisi").slice(-2);
    expect(kirim[0]!.kunci).toBe(kirim[1]!.kunci);
  });

  it("KOMISI_PERLU_IDENTITAS: its message is shown, nothing is paid, the dialog stays", async () => {
    const u = userEvent.setup();
    const a = await siapSaldo();   // Pak Andi has no NIK or NPWP
    await bukaSaldo(u);
    await u.click(within(within(screen.getByRole("table", { name: NAMA })).getAllByRole("row").find((r) => within(r).queryByText("Pak Andi Tukang"))!).getByRole("button", { name: "Bayar" }));
    const d = await screen.findByRole("dialog", { name: "Bayar komisi Pak Andi Tukang" });
    await waitFor(() => expect(within(d).getByTestId("komisi-neto")).toBeTruthy());
    await u.selectOptions(within(d).getByLabelText("Dibayar dari"), "Rekening");
    await u.click(within(d).getByRole("button", { name: "Bayar" }));
    const galat = await within(d).findByRole("alert");
    expect(galat.textContent).toContain("Tukang ini belum punya NIK atau NPWP 16 angka.");
    expect(galat.textContent).toContain("KOMISI_PERLU_IDENTITAS");
    expect(a.komisi.daftarBayar(CV).filter((b) => b.penerimaId === ANDI)).toHaveLength(1);
    expect(screen.getByRole("dialog", { name: "Bayar komisi Pak Andi Tukang" })).toBeTruthy();
    // once the identity is on file, the same dialog pays
    beriNik(a);
    await u.click(within(d).getByRole("button", { name: "Bayar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(a.komisi.daftarBayar(CV).filter((b) => b.penerimaId === ANDI)).toHaveLength(2);
  });

  it("KOMISI_SALDO_BERUBAH: the new balance is shown, the amount follows it and the list is read again", async () => {
    const u = userEvent.setup();
    const a = await siapSaldo();
    beriNik(a);
    await bukaSaldo(u);
    await u.click(within(within(screen.getByRole("table", { name: NAMA })).getAllByRole("row").find((r) => within(r).queryByText("Pak Andi Tukang"))!).getByRole("button", { name: "Bayar" }));
    const d = await screen.findByRole("dialog", { name: "Bayar komisi Pak Andi Tukang" });
    await waitFor(() => expect(within(d).getByTestId("komisi-neto")).toBeTruthy());
    await u.selectOptions(within(d).getByLabelText("Dibayar dari"), "Rekening");
    // another payment takes 150.000 of the 200.000 behind the screen
    await bayarAksi(a, ANDI, 150_000, "rekening");
    await u.click(within(d).getByRole("button", { name: "Bayar" }));
    await within(d).findByText("Saldo ini sudah berubah, sekarang Rp 50.000. Pembayaran tadi tidak tercatat. Periksa lagi, lalu bayar.");
    expect((within(d).getByLabelText("Jumlah (bruto)") as HTMLInputElement).value).toBe("50.000");
    expect(within(d).getByTestId("komisi-neto").textContent).toBe("Diterima tukang: Rp 48.750");
    await waitFor(() => expect(isi(NAMA).find((r) => r[0] === "Pak Andi Tukang")![4]).toBe("Rp 50.000"));
    await u.click(within(d).getByRole("button", { name: "Bayar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(isi(NAMA).find((r) => r[0] === "Pak Andi Tukang")!.slice(4, 7)).toEqual(["Rp 0", "Lengkap", ""]));   // nothing left: no Bayar button
  });

  it("KOMISI_BERUBAH: the database's figures are shown and the next press is a new request with them", async () => {
    const u = userEvent.setup();
    const a = await siapSaldo();
    beriNik(a);
    await bukaSaldo(u);
    await u.click(within(within(screen.getByRole("table", { name: NAMA })).getAllByRole("row").find((r) => within(r).queryByText("Pak Andi Tukang"))!).getByRole("button", { name: "Bayar" }));
    const d = await screen.findByRole("dialog", { name: "Bayar komisi Pak Andi Tukang" });
    await waitFor(() => expect(within(d).getByTestId("komisi-pph").textContent).toBe("PPh 21 (2,5 %): Rp 5.000"));
    await u.selectOptions(within(d).getByLabelText("Dibayar dari"), "Rekening");
    a.beli.pajak[CV]![0]!.komisiDasarPersen = 100;   // the rate changes behind the screen: 5 % now
    await u.click(within(d).getByRole("button", { name: "Bayar" }));
    await waitFor(() => expect(within(d).getByTestId("komisi-pph").textContent).toBe("PPh 21 (5 %): Rp 10.000"));
    expect(within(d).getByTestId("komisi-neto").textContent).toBe("Diterima tukang: Rp 190.000");
    expect(within(d).getByRole("alert").textContent).toContain("KOMISI_BERUBAH");
    expect(a.komisi.daftarBayar(CV).filter((b) => b.penerimaId === ANDI)).toHaveLength(1);
    await u.click(within(d).getByRole("button", { name: "Bayar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const kirim = log(a, "bayar_komisi").slice(-2);
    expect(kirim[0]!.kunci).not.toBe(kirim[1]!.kunci);
    expect(kirim[1]!.muatan).toMatchObject({ bruto: 200_000, neto_tampil: 190_000 });
  });
});

describe("a kasir and a senior", () => {
  it("do not open the tabs and no owner read is made; the reads refuse them", async () => {
    for (const email of ["kasir@contoh.test", "senior@contoh.test"]) {
      const a = await masuk(email);
      const b = vi.spyOn(a, "bayarKomisi");
      const s = vi.spyOn(a, "saldoKomisi");
      const { unmount } = pasang(a);
      await screen.findByRole("heading", { name: "Proyek & Komisi" });
      expect(within(screen.getByRole("tablist", { name: "Tampilan proyek dan komisi" })).getAllByRole("tab").map((t) => t.textContent), email).toEqual(["Proyek", "Belum dibayar"]);
      expect(b).not.toHaveBeenCalled();
      expect(s).not.toHaveBeenCalled();
      await expect(a.bayarKomisi(CV, { dari: "2027-02-01", sampai: "2027-02-28" }, 10, 0)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
      await expect(a.saldoKomisi(CV, null, 10, 0)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
      const j = await a.aksiSekali("batalkan_bayar_komisi", CV, kunciBaru(), { versi: 1, bayar_komisi_id: kunciBaru(), alasan: "x" });
      expect(j.kode).toBe("PERAN_TIDAK_BOLEH");
      unmount();
    }
  });
});

describe("the fake reads follow the views", () => {
  it("BayarKomisi: this store's payments in the range, filtered by recipient and status, in date order; SaldoKomisi: only recipients with a commission or a payment", async () => {
    const a = await masuk();
    beriNik(a);
    dalam(a).nota.push(nota(1, "2027-01-05", { penerima: ANDI, total: 1_000_000, komisi: 100_000 }), nota(2, "2027-01-12", { toko: TOKO2, penerima: INTERIOR, total: 500_000, komisi: 50_000 }));
    const f = { dari: "2027-02-01", sampai: "2027-02-28" };
    expect(await a.bayarKomisi(CV, f, 10, 0)).toEqual([]);
    const id1 = await bayarAksi(a, ANDI, 10_000, "rekening", "2027-02-04");
    await bayarAksi(a, ANDI, 20_000, "rekening", "2027-02-03");
    hari("2027-02-05");
    await a.aksiSekali("batalkan_bayar_komisi", CV, kunciBaru(), { versi: 1, bayar_komisi_id: id1, alasan: "Salah" });
    const semua = await a.bayarKomisi(CV, f, 10, 0);
    expect(semua.map((r) => [r.tanggal, r.bruto, r.status, r.alasanBatal])).toEqual([["2027-02-03", 20_000n, "dibayar", null], ["2027-02-04", 10_000n, "dibatalkan", "Salah"]]);
    expect(semua[0]).toMatchObject({ penerimaNama: "Pak Andi Tukang", jenisIdentitas: "nik", nomorIdentitas: NIK_ANDI, pph21: 500n, neto: 19_500n, dasarPersen: 50, tarifBp: 500, tempat: "rekening", notaId: null, notaNomor: null });
    expect((await a.bayarKomisi(CV, { ...f, status: "dibatalkan" }, 10, 0)).map((r) => r.bruto)).toEqual([10_000n]);
    expect((await a.bayarKomisi(CV, { ...f, penerima: INTERIOR }, 10, 0))).toEqual([]);
    expect((await a.bayarKomisi(CV, { dari: "2027-02-04", sampai: "2027-02-04" }, 10, 0)).map((r) => r.bruto)).toEqual([10_000n]);
    expect((await a.bayarKomisi(CV, f, 1, 1)).map((r) => r.bruto)).toEqual([10_000n]);
    expect(await a.bayarKomisi(TOKO2, f, 10, 0)).toEqual([]);
    // the balance rows: Andi (commission and payments) in the CV; Interior only in the other store
    expect((await a.saldoKomisi(CV, null, 10, 0)).map((r) => [r.nama, r.akrual, r.dibayar, r.pph21, r.saldo, r.identitasLengkap])).toEqual([["Pak Andi Tukang", 100_000n, 20_000n, 500n, 80_000n, true]]);
    expect((await a.saldoKomisi(TOKO2, null, 10, 0)).map((r) => [r.nama, r.akrual, r.dibayar, r.saldo, r.identitasLengkap])).toEqual([["CV Contoh Interior", 50_000n, 0n, 50_000n, true]]);
    expect(await a.saldoKomisi(CV, INTERIOR, 10, 0)).toEqual([]);
  });
});

/** One cash sale of a Lem Kuning (invented) through the fake's action, as laporan.test.tsx does it. */
async function jualLem(a: AdapterPalsu): Promise<{ id: string; nomor: string; total: number }> {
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

describe("the margin report: Komisi and Margin setelah komisi", () => {
  const HARI = "2026-12-07";
  async function bukaMargin(email: string, sebelum?: (a: AdapterPalsu) => Promise<void>) {
    const a = new AdapterPalsu({ sekarang: () => new Date("2026-12-07T03:00:00Z") });
    await a.masuk(email, "sandi123");
    await sebelum?.(a);
    jam = new Date("2026-12-07T03:00:00Z");
    vi.setSystemTime(jam);
    pasang(a, "/laporan/penjualan");
    return a;
  }
  async function muatMargin(u: U) {
    await u.click(await screen.findByRole("tab", { name: "Margin" }));
    tanggal("Dari", HARI);
    tanggal("Sampai", HARI);
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByRole("table", { name: "Laporan margin penjualan" });
  }

  it("adds the commission of the period's notas as a negative line and a final margin; a cancelled nota's commission is not counted; the note is under the summary", async () => {
    const u = userEvent.setup();
    await bukaMargin("pemilik@contoh.test", async (a) => {
      await jualLem(a);
      dalam(a).nota.push(
        nota(11, HARI, { penerima: ANDI, total: 100_000, komisi: 4_000 }),
        nota(12, HARI, { penerima: INTERIOR, total: 100_000, komisi: 1_000 }),
        nota(13, HARI, { penerima: ANDI, total: 100_000, komisi: 70_000, status: "dibatalkan" }),   // ended: not counted
        nota(14, "2026-12-08", { penerima: ANDI, total: 100_000, komisi: 800_000 }),   // outside the period
        nota(15, HARI, { toko: TOKO2, penerima: ANDI, total: 100_000, komisi: 900_000 }),   // the other store
        nota(16, HARI, { total: 100_000 }),   // no commission
      );
    });
    await muatMargin(u);
    const akhir = total("Margin setelah koreksi")!;
    expect(total("Komisi")).toBe("-Rp 5.000");
    const nilai = BigInt(akhir.replace(/[Rp .]/g, "").replace(/^-/, "")) * (akhir.startsWith("-") ? -1n : 1n);
    expect(total("Margin setelah komisi")).toBe(rupiahBesar(nilai - 5_000n));
    // the existing lines stay, in their order, and the new ones come right after them
    const labels = within(screen.getByLabelText("Total Laporan margin penjualan")).getAllByRole("term").map((t) => t.textContent);
    expect(labels).toEqual(["Harga jual", "HPP penjualan", "Margin penjualan", "Koreksi biaya stok minus / ongkir susulan", "Margin setelah koreksi", "Selisih stok (terpisah)", "Komisi", "Margin setelah komisi"]);
    const catatan = screen.getByText("Komisi dihitung saat nota terjual, dibayar atau belum. Nota yang dibatalkan atau dikoreksi belakangan mengambil kembali komisinya pada tanggal pembatalan.");
    expect(catatan.compareDocumentPosition(screen.getByLabelText("Total Laporan margin penjualan")) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it("with no commission in the period the lines are Rp 0 and the final margin equals the one after the corrections; the Excel summary has them", async () => {
    const u = userEvent.setup();
    await bukaMargin("pemilik@contoh.test", async (a) => { await jualLem(a); });
    await muatMargin(u);
    expect(total("Komisi")).toBe("Rp 0");
    expect(total("Margin setelah komisi")).toBe(total("Margin setelah koreksi"));
    const { bytes } = await unduh(u);
    const r = await bacaLembar(bytes, "Ringkasan");
    expect(r.slice(-2).map((x) => x[0])).toEqual(["Komisi", "Margin setelah komisi"]);
  });

  it("is read once per Muat for the same period, and a category filter leaves the two lines out", async () => {
    const u = userEvent.setup();
    const a = await bukaMargin("pemilik@contoh.test", async (x) => {
      await jualLem(x);
      dalam(x).nota.push(nota(11, HARI, { penerima: ANDI, total: 100_000, komisi: 4_000 }));
    });
    const baca = vi.spyOn(a, "komisiMargin");
    await muatMargin(u);
    expect(baca).toHaveBeenCalledTimes(1);
    expect(baca.mock.calls[0]![1]).toEqual({ dari: HARI, sampai: HARI });
    fireEvent.change(screen.getByLabelText("Kategori"), { target: { value: "Lem" } });
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await waitFor(() => expect(screen.queryByTestId("total-Komisi")).toBeNull());
    expect(screen.queryByText("Komisi dihitung saat nota terjual, dibayar atau belum. Nota yang dibatalkan atau dikoreksi belakangan mengambil kembali komisinya pada tanggal pembatalan.")).toBeNull();
    expect(screen.getByTestId("total-Margin setelah koreksi")).toBeTruthy();
  });

  it("a kasir has no Margin tab, so no commission is read", async () => {
    const a = await bukaMargin("kasir@contoh.test");
    const baca = vi.spyOn(a, "komisiMargin");
    const tabs = await screen.findByRole("tablist", { name: "Tampilan penjualan" });
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Baris nota", "Harian"]);
    expect(baca).not.toHaveBeenCalled();
  });
});
