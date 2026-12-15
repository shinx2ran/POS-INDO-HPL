// [rev 3.51] (decisions 372-381) "Karyawan" and "Gaji karyawan" on the fake adapter: who may open them (the owner, the admin also where
// admin_penuh is off; never a cashier, the senior or the consultant), the employee form (add, change, a cleared jabatan, the active switch), the
// slip form pre-filled from the employee with the live total (BigInt, the database's formula) and its payload, the checks before sending, the
// database's refusals shown, the slip number, the period, "Lihat slip", "Batalkan slip" (an unpaid slip by the admin, a paid one by the owner
// only, with the money back), "Cetak slip" and "Cetak semua" (A4, the letterhead, the lines, Total, Terbilang, one slip per page), the
// unknown-outcome resend, and the fake's payroll as 0475 (numbering, refusals, bayar_gaji with the owner's approval of kind 'gaji', the
// two stores apart). Every name and number is invented.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { hitungSlip, judulTolakGaji, muatanSlip, namaPeriode, periodeBoleh, formSlipDari, bolehBatalSlip } from "../src/data/gaji.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2 } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;

beforeEach(() => {
  localStorage.setItem("pos:perangkat", "PC kasir");
  pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 };
  vi.useFakeTimers({ toFake: ["Date"], now: SEKARANG, shouldAdvanceTime: true });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); pengaturanKirim.opsi = {}; sessionStorage.clear(); });

const ANDI = { nama: "Andi Contoh", jabatan: "Gudang", gajiPokok: 3_000_000, uangHadirPerHari: 50_000 };
const BUDI = { nama: "Budi Contoh", gajiPokok: 2_500_000, uangHadirPerHari: 40_000 };

async function siap(email: string, sebelum?: (a: AdapterPalsu) => void | Promise<void>): Promise<AdapterPalsu> {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("pemilik@contoh.test", "sandi123");
  await sebelum?.(a);
  if (email !== "pemilik@contoh.test") await a.masuk(email, "sandi123");
  return a;
}
function pasang(a: AdapterPalsu, jalur: string) {
  return render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
const nonaktif = (e: HTMLElement) => e.matches(":disabled");

/** An action straight on the fake, as the signed-in user; it must succeed. */
async function aksi(a: AdapterPalsu, nama: string, muatan: M, toko = CV) {
  const j = await a.aksiSekali(nama, toko, kunciBaru(), muatan);
  expect(j.ok, JSON.stringify([nama, j.kode, j.rincian])).toBe(true);
  return j.data as M;
}
/** An action straight on the fake that must be refused: its code and rincian. */
async function tolak(a: AdapterPalsu, nama: string, muatan: M, toko = CV) {
  const j = await a.aksiSekali(nama, toko, kunciBaru(), muatan);
  expect(j.ok, JSON.stringify([nama, j.data])).toBe(false);
  return { kode: j.kode, rincian: j.rincian };
}
/** A slip payload with its total computed (the database's formula). */
function slipM(karyawanId: string, x: Partial<{ periode: string; hari_kerja: number; hari_hadir: number; gaji_pokok: number; uang_hadir_per_hari: number;
  insentif: number; tambahan: number; tambahan_catatan: string | null; potongan: number; potongan_catatan: string | null; pph21: number }> = {}): M {
  const m = { versi: 1, karyawan_id: karyawanId, periode: "2026-12", hari_kerja: 22, hari_hadir: 20, gaji_pokok: 3_000_000, uang_hadir_per_hari: 50_000,
    insentif: 0, tambahan: 0, tambahan_catatan: null, potongan: 0, potongan_catatan: null, pph21: 0, catatan: null, ...x };
  const total = m.gaji_pokok + m.hari_hadir * m.uang_hadir_per_hari + m.insentif + m.tambahan - m.potongan - m.pph21;
  return { ...m, total_tampil: total };
}
const buatSlip = async (a: AdapterPalsu, karyawanId: string, x: Parameters<typeof slipM>[1] = {}, toko = CV) =>
  ((await aksi(a, "simpan_slip_gaji", slipM(karyawanId, x), toko)).slip_gaji as M);
const modalKeKas = (a: AdapterPalsu, jumlah: number) =>
  aksi(a, "catat_uang_pemilik", { versi: 1, jenis: "setoran_modal", tempat: "kas", jumlah, catatan: "Modal kas kantor" });
const putuskan = (a: AdapterPalsu, pid: string, uid = "uid-pemilik-1", pin = "222222") =>
  a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: uid, pin });

async function bukaGaji(a: AdapterPalsu) {
  pasang(a, "/gaji");
  expect(await screen.findByRole("heading", { name: "Gaji karyawan" })).toBeTruthy();
  await screen.findByRole("table", { name: "Karyawan dan slip gaji" });
}
/** Types the days and amounts of the open "Buat slip" form (amounts only where given). */
async function isiSlip(u: U, isi: { kerja: string; hadir: string; insentif?: string; tambahan?: string; tambahanCat?: string; potongan?: string; potonganCat?: string; pph21?: string }) {
  const f = screen.getByRole("group", { name: "Buat slip" });
  if (isi.kerja) await u.type(within(f).getByLabelText("Hari kerja"), isi.kerja);
  if (isi.hadir) await u.type(within(f).getByLabelText("Hari hadir"), isi.hadir);
  if (isi.insentif) await u.type(within(f).getByLabelText("Insentif"), isi.insentif);
  if (isi.tambahan) await u.type(within(f).getByLabelText("Tambahan"), isi.tambahan);
  if (isi.tambahanCat) await u.type(within(f).getByLabelText("Keterangan tambahan"), isi.tambahanCat);
  if (isi.potongan) await u.type(within(f).getByLabelText("Potongan"), isi.potongan);
  if (isi.potonganCat) await u.type(within(f).getByLabelText("Keterangan potongan"), isi.potonganCat);
  if (isi.pph21) await u.type(within(f).getByLabelText("PPh 21"), isi.pph21);
  return f;
}

describe("gaji.ts", () => {
  it("the live total in BigInt is the database's formula, exact beyond 2^53", () => {
    const f = { ...formSlipDari({ id: "x", gajiPokok: 9_000_000_000_000, uangHadirPerHari: 9_000_000_000_000 }, "2026-12"), hariHadir: "31", insentif: 9_000_000_000_000 };
    const h = hitungSlip(f);
    expect(h.uangKehadiran).toBe(279_000_000_000_000n);
    expect(h.total).toBe(297_000_000_000_000n);
    expect(hitungSlip({ ...f, hariHadir: "", gajiPokok: 10, uangHadirPerHari: 0, insentif: 0, tambahan: 0, potongan: 15, pph21: 1 }).total).toBe(-6n);
  });
  it("the payload and the checks before sending", () => {
    const f = { ...formSlipDari({ id: "0c0f0000-0000-4000-8000-6a0000000001", gajiPokok: 3_000_000, uangHadirPerHari: 50_000 }, "2026-12"), hariKerja: "22", hariHadir: "20" };
    expect(muatanSlip(f)).toEqual({ ok: true, muatan: {
      versi: 1, karyawan_id: "0c0f0000-0000-4000-8000-6a0000000001", periode: "2026-12", hari_kerja: 22, hari_hadir: 20, gaji_pokok: 3_000_000, uang_hadir_per_hari: 50_000,
      insentif: 0, tambahan: 0, tambahan_catatan: null, potongan: 0, potongan_catatan: null, pph21: 0, catatan: null, total_tampil: 4_000_000 } });
    expect(muatanSlip({ ...f, hariKerja: "" })).toEqual({ ok: false, pesan: "Hari kerja 0 sampai 31." });
    expect(muatanSlip({ ...f, hariKerja: "32" })).toEqual({ ok: false, pesan: "Hari kerja 0 sampai 31." });
    expect(muatanSlip({ ...f, hariHadir: "23" })).toEqual({ ok: false, pesan: "Hari hadir 0 sampai hari kerja." });
    expect(muatanSlip({ ...f, tambahan: 1 })).toEqual({ ok: false, pesan: "Isi keterangan tambahan." });
    expect(muatanSlip({ ...f, potongan: 1, potonganCatatan: "  " })).toEqual({ ok: false, pesan: "Isi keterangan potongan." });
    expect(muatanSlip({ ...f, potongan: 5_000_000, potonganCatatan: "Kasbon" })).toEqual({ ok: false, pesan: "Total gaji tidak boleh minus." });
    expect(muatanSlip({ ...f, gajiPokok: 9_000_000_000_000, insentif: 1 })).toEqual({ ok: false, pesan: "Total gaji terlalu besar." });
  });
  it("periods, cancel rights and refusal headings", () => {
    expect(periodeBoleh("2026-11", "2026-12-07")).toBe(false);
    expect(periodeBoleh("2026-12", "2026-12-07")).toBe(true);
    expect(periodeBoleh("2027-01", "2026-12-07")).toBe(true);
    expect(periodeBoleh("2027-02", "2026-12-07")).toBe(false);
    expect(periodeBoleh("2027-13", "2027-12-07")).toBe(false);
    expect(namaPeriode("2027-01")).toBe("Januari 2027");
    expect(bolehBatalSlip({ status: "belum_dibayar" }, "admin")).toBe(true);
    expect(bolehBatalSlip({ status: "dibayar" }, "admin")).toBe(false);
    expect(bolehBatalSlip({ status: "dibayar" }, "pemilik")).toBe(true);
    expect(bolehBatalSlip({ status: "dibatalkan" }, "pemilik")).toBe(false);
    expect(judulTolakGaji({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "periode" } })).toBe("Periode slip tidak boleh: mulai Desember 2026 sampai bulan depan.");
    expect(judulTolakGaji({ kode: "PERAN_TIDAK_BOLEH", rincian: { status: "dibayar" } })).toBe("Slip yang sudah dibayar hanya bisa dibatalkan pemilik.");
    expect(judulTolakGaji({ kode: "SLIP_GAJI_SUDAH_ADA", rincian: {} })).toBeUndefined();
    // [decision 382] paid meanwhile: its own words on a cancellation; a payment keeps the code's text
    expect(judulTolakGaji({ aksi: "batalkan_slip_gaji", kode: "SLIP_GAJI_SUDAH_DIBAYAR", rincian: {} })).toBe("Slip ini baru saja dibayar. Periksa lagi sebelum membatalkan.");
    expect(judulTolakGaji({ aksi: "bayar_gaji", kode: "SLIP_GAJI_SUDAH_DIBAYAR", rincian: {} })).toBeUndefined();
  });
});

describe("who may open Karyawan and Gaji karyawan", () => {
  it("the owner: both pages with the store's employees", async () => {
    const a = await siap("pemilik@contoh.test", (x) => { x.gaji.tambahKaryawan(CV, ANDI); });
    const { unmount } = pasang(a, "/karyawan");
    expect(await screen.findByRole("heading", { name: "Karyawan" })).toBeTruthy();
    expect(await screen.findByText("Andi Contoh")).toBeTruthy();
    unmount();
    await bukaGaji(a);
    expect(screen.getByRole("button", { name: "Buat slip Andi Contoh" })).toBeTruthy();
  });

  it("the admin where admin_penuh is off: both pages (payroll needs no admin_penuh)", async () => {
    const a = await siap("admin@contoh.test", (x) => { x.gaji.tambahKaryawan(CV, ANDI); });
    expect(a.toko.find((t) => t.id === CV)!.adminPenuh).toBe(false);
    const { unmount } = pasang(a, "/karyawan");
    expect(await screen.findByText("Andi Contoh")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tambah karyawan" })).toBeTruthy();
    unmount();
    await bukaGaji(a);
    expect(screen.getByRole("button", { name: "Buat slip Andi Contoh" })).toBeTruthy();
  });

  it("a cashier, the senior and the consultant: the pages refuse and read nothing; the fake refuses the reads and the actions", async () => {
    for (const email of ["kasir@contoh.test", "senior@contoh.test", "konsultan@contoh.test"]) {
      let andi = "";
      const a = await siap(email, (x) => { andi = x.gaji.tambahKaryawan(CV, ANDI); });
      const mata = [vi.spyOn(a, "daftarKaryawan"), vi.spyOn(a, "slipGajiPeriode")];
      const k = pasang(a, "/karyawan");
      expect(await screen.findByText("Karyawan hanya untuk pemilik dan admin.")).toBeTruthy();
      k.unmount();
      const g = pasang(a, "/gaji");
      expect(await screen.findByText("Gaji karyawan hanya untuk pemilik dan admin.")).toBeTruthy();
      g.unmount();
      await new Promise((r) => setTimeout(r, 20));
      for (const m of mata) expect(m).not.toHaveBeenCalled();
      vi.restoreAllMocks();
      await expect(a.daftarKaryawan(CV)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
      await expect(a.slipGajiPeriode(CV, "2026-12")).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
      expect((await tolak(a, "simpan_slip_gaji", slipM(andi))).kode).toBe("PERAN_TIDAK_BOLEH");
    }
  });
});

describe("Karyawan", () => {
  it("adds an employee, changes it (a cleared jabatan is sent as null) and switches it off; a switched-off employee takes no slip", async () => {
    const u = userEvent.setup();
    const a = await siap("admin@contoh.test");
    pasang(a, "/karyawan");
    expect(await screen.findByText("Belum ada karyawan")).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Tambah karyawan" }));
    let f = screen.getByRole("group", { name: "Tambah karyawan" });
    await u.click(within(f).getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Isi nama karyawan.")).toBeTruthy();
    expect(log(a, "simpan_karyawan")).toHaveLength(0);
    await u.type(within(f).getByLabelText("Nama"), "Andi Contoh");
    await u.type(within(f).getByLabelText("Jabatan"), "Gudang");
    fireEvent.change(within(f).getByLabelText("Tanggal masuk"), { target: { value: "2026-11-01" } });
    await u.type(within(f).getByLabelText("Gaji pokok"), "3000000");
    await u.type(within(f).getByLabelText("Uang hadir per hari"), "50000");
    await u.click(within(f).getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Karyawan Andi Contoh disimpan")).toBeTruthy();
    expect(log(a, "simpan_karyawan").at(-1)!.muatan).toEqual({ versi: 1, karyawan: {
      nama: "Andi Contoh", jabatan: "Gudang", tanggal_masuk: "2026-11-01", gaji_pokok: 3_000_000, uang_hadir_per_hari: 50_000, aktif: true, catatan: null } });
    const [k] = await a.daftarKaryawan(CV);
    const baris = await screen.findByTestId(`karyawan-${k!.id}`);
    expect(within(baris).getAllByRole("cell").slice(0, 6).map((c) => c.textContent)).toEqual(["Andi Contoh", "Gudang", "01-11-2026", "Rp 3.000.000", "Rp 50.000", "Aktif"]);

    await u.click(screen.getByRole("button", { name: "Ubah Andi Contoh" }));
    f = screen.getByRole("group", { name: "Ubah karyawan" });
    expect((within(f).getByLabelText("Gaji pokok") as HTMLInputElement).value).toBe("3.000.000");
    await u.clear(within(f).getByLabelText("Jabatan"));
    await u.click(within(f).getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Karyawan Andi Contoh disimpan")).toBeTruthy();
    expect((log(a, "simpan_karyawan").at(-1)!.muatan.karyawan as M)).toMatchObject({ id: k!.id, jabatan: null });
    expect((await a.daftarKaryawan(CV))[0]!.jabatan).toBeNull();

    await u.click(screen.getByRole("button", { name: "Nonaktifkan Andi Contoh" }));
    expect(await screen.findByText("Karyawan Andi Contoh dinonaktifkan")).toBeTruthy();
    expect(log(a, "simpan_karyawan").at(-1)!.muatan).toEqual({ versi: 1, karyawan: { id: k!.id, aktif: false } });
    await waitFor(() => expect(within(screen.getByTestId(`karyawan-${k!.id}`)).getByText("Nonaktif")).toBeTruthy());
    expect((await tolak(a, "simpan_slip_gaji", slipM(k!.id))).kode).toBe("KARYAWAN_TIDAK_AKTIF");
    // one key per intent: every send above had its own key
    expect(new Set(log(a, "simpan_karyawan").map((l) => l.kunci)).size).toBe(3);
  });

  it("the fake: another store's employee is not found; a key left out keeps the stored value", async () => {
    const a = await siap("pemilik@contoh.test");
    const lain = a.gaji.tambahKaryawan(TOKO2, BUDI);
    expect(await tolak(a, "simpan_karyawan", { versi: 1, karyawan: { id: lain, aktif: false } })).toEqual({ kode: "KARYAWAN_TIDAK_DITEMUKAN", rincian: { karyawan_id: lain } });
    const d = await aksi(a, "simpan_karyawan", { versi: 1, karyawan: { nama: " Andi Contoh ", tanggal_masuk: "2026-11-01", gaji_pokok: 1, uang_hadir_per_hari: 2, jabatan: "Gudang" } });
    const id = (d.karyawan as M).id as string;
    expect(d.karyawan).toMatchObject({ nama: "Andi Contoh", aktif: true, jabatan: "Gudang", toko_id: CV });
    await aksi(a, "simpan_karyawan", { versi: 1, karyawan: { id, gaji_pokok: 5 } });
    expect((await a.daftarKaryawan(CV))[0]).toMatchObject({ nama: "Andi Contoh", jabatan: "Gudang", gajiPokok: 5, uangHadirPerHari: 2 });
    expect((await tolak(a, "simpan_karyawan", { versi: 1, karyawan: { nama: "X" } })).rincian).toEqual({ kolom: "karyawan.tanggal_masuk" });
    expect(await a.daftarKaryawan(TOKO2)).toHaveLength(1);
  });
});

describe("Buat slip", () => {
  it("the admin: the form pre-filled from the employee, the live total, the payload, the number and the status", async () => {
    const u = userEvent.setup();
    let andi = "";
    const a = await siap("admin@contoh.test", (x) => { andi = x.gaji.tambahKaryawan(CV, ANDI); x.gaji.tambahKaryawan(CV, { ...BUDI, aktif: false }); });
    await bukaGaji(a);
    // an inactive employee without a slip of the period is not listed
    expect(screen.queryByText("Budi Contoh")).toBeNull();
    expect(within(screen.getByTestId(`gaji-${andi}`)).getByText("Belum ada slip")).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Buat slip Andi Contoh" }));
    const f = screen.getByRole("group", { name: "Buat slip" });
    expect(within(f).getByText("Buat slip · Andi Contoh · Desember 2026")).toBeTruthy();
    expect((within(f).getByLabelText("Gaji pokok") as HTMLInputElement).value).toBe("3.000.000");
    expect((within(f).getByLabelText("Uang hadir per hari") as HTMLInputElement).value).toBe("50.000");
    expect(nonaktif(screen.getByLabelText("Periode"))).toBe(true);
    await isiSlip(u, { kerja: "22", hadir: "20" });
    expect(within(f).getByTestId("uang-kehadiran").textContent).toBe("Rp 1.000.000");
    expect(within(f).getByTestId("total-slip").textContent).toBe("Rp 4.000.000");
    await isiSlip(u, { kerja: "", hadir: "", insentif: "250000", tambahan: "100000", tambahanCat: "Lembur", potongan: "200000", potonganCat: "Kasbon", pph21: "50000" });
    expect(within(f).getByTestId("total-slip").textContent).toBe("Rp 4.100.000");
    await u.click(within(f).getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Slip gaji Andi Contoh disimpan")).toBeTruthy();
    expect(log(a, "simpan_slip_gaji")).toHaveLength(1);
    expect(log(a, "simpan_slip_gaji")[0]!.muatan).toEqual({
      versi: 1, karyawan_id: andi, periode: "2026-12", hari_kerja: 22, hari_hadir: 20, gaji_pokok: 3_000_000, uang_hadir_per_hari: 50_000, insentif: 250_000,
      tambahan: 100_000, tambahan_catatan: "Lembur", potongan: 200_000, potongan_catatan: "Kasbon", pph21: 50_000, catatan: null, total_tampil: 4_100_000,
    });
    const r = screen.getByTestId(`gaji-${andi}`);
    await waitFor(() => expect(within(r).getByText("INV-GJ-2612-001")).toBeTruthy());
    expect(within(r).getByText("Belum dibayar")).toBeTruthy();
    expect(within(r).getByText("Rp 4.100.000")).toBeTruthy();
    expect(within(r).queryByRole("button", { name: "Buat slip Andi Contoh" })).toBeNull();
    const [s] = await a.slipGajiPeriode(CV, "2026-12");
    expect(s).toMatchObject({ uangKehadiran: 1_000_000, total: 4_100_000, status: "belum_dibayar", dibuatOleh: "uid-admin-1", tanggal: "2026-12-07" });
  });

  it("checks before sending: the days, a note for potongan, a total below 0; nothing is sent", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", (x) => { x.gaji.tambahKaryawan(CV, ANDI); });
    await bukaGaji(a);
    await u.click(screen.getByRole("button", { name: "Buat slip Andi Contoh" }));
    const f = await isiSlip(u, { kerja: "20", hadir: "21" });
    await u.click(within(f).getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Hari hadir 0 sampai hari kerja.")).toBeTruthy();
    await u.clear(within(f).getByLabelText("Hari hadir"));
    await u.type(within(f).getByLabelText("Hari hadir"), "0");
    await u.type(within(f).getByLabelText("Potongan"), "4000000");
    await u.click(within(f).getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Isi keterangan potongan.")).toBeTruthy();
    await u.type(within(f).getByLabelText("Keterangan potongan"), "Kasbon");
    expect(within(f).getByTestId("total-slip").textContent).toBe("-Rp 1.000.000");
    await u.click(within(f).getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Total gaji tidak boleh minus.")).toBeTruthy();
    expect(log(a, "simpan_slip_gaji")).toHaveLength(0);
  });

  it("the database's refusals are shown: a slip made meanwhile, an employee switched off meanwhile", async () => {
    const u = userEvent.setup();
    let andi = "";
    let budi = "";
    const a = await siap("pemilik@contoh.test", (x) => { andi = x.gaji.tambahKaryawan(CV, ANDI); budi = x.gaji.tambahKaryawan(CV, BUDI); });
    await bukaGaji(a);
    await u.click(screen.getByRole("button", { name: "Buat slip Andi Contoh" }));
    await buatSlip(a, andi);
    const f = await isiSlip(u, { kerja: "22", hadir: "22" });
    await u.click(within(f).getByRole("button", { name: "Simpan" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Slip gaji karyawan ini untuk periode itu sudah ada");
    await u.click(within(f).getByRole("button", { name: "Batal" }));
    await waitFor(() => expect(within(screen.getByTestId(`gaji-${andi}`)).getByText("INV-GJ-2612-001")).toBeTruthy());

    await u.click(screen.getByRole("button", { name: "Buat slip Budi Contoh" }));
    await aksi(a, "simpan_karyawan", { versi: 1, karyawan: { id: budi, aktif: false } });
    const g = await isiSlip(u, { kerja: "22", hadir: "22" });
    await u.click(within(g).getByRole("button", { name: "Simpan" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Karyawan ini tidak aktif");
  });

  it("the period picker: next month may be chosen; its slip has that month's number", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", (x) => { x.gaji.tambahKaryawan(CV, ANDI); });
    await bukaGaji(a);
    const p = screen.getByLabelText("Periode") as HTMLInputElement;
    expect([p.min, p.max, p.value]).toEqual(["2026-12", "2027-01", "2026-12"]);
    fireEvent.change(p, { target: { value: "2027-01" } });
    expect(await screen.findByText("Slip gaji Januari 2027")).toBeTruthy();
    await u.click(await screen.findByRole("button", { name: "Buat slip Andi Contoh" }));
    const f = await isiSlip(u, { kerja: "10", hadir: "10" });
    await u.click(within(f).getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("INV-GJ-2701-001")).toBeTruthy();
    expect(log(a, "simpan_slip_gaji")[0]!.muatan.periode).toBe("2027-01");
  });

  it("an unknown outcome freezes the form and the store select; Kirim ulang sends the same key and payload and it is recorded once", async () => {
    const u = userEvent.setup();
    const a = await siap("admin@contoh.test", (x) => { x.gaji.tambahKaryawan(CV, ANDI); });
    const asli = a.aksiSekali.bind(a);
    const k = { putus: true };
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "simpan_slip_gaji" || !k.putus) return asli(ak, toko, kunci, muatan);
      await asli(ak, toko, kunci, muatan);
      throw new GalatTransport("Failed to fetch");
    });
    await bukaGaji(a);
    await u.click(screen.getByRole("button", { name: "Buat slip Andi Contoh" }));
    const f = await isiSlip(u, { kerja: "22", hadir: "21" });
    await u.click(within(f).getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 })).toBeTruthy();
    expect(nonaktif(within(screen.getByRole("group", { name: "Buat slip" })).getByLabelText("Hari hadir"))).toBe(true);
    expect(nonaktif(screen.getByRole("combobox", { name: "Toko" }))).toBe(true);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText("Slip gaji Andi Contoh disimpan")).toBeTruthy();
    const kirim = log(a, "simpan_slip_gaji");
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect(new Set(kirim.map((x) => JSON.stringify(x.muatan))).size).toBe(1);
    expect(await a.slipGajiPeriode(CV, "2026-12")).toHaveLength(1);
    expect(nonaktif(screen.getByRole("combobox", { name: "Toko" }))).toBe(false);
  });
});

describe("Lihat slip and Batalkan slip", () => {
  it("the admin cancels an unpaid slip with a reason; it is listed as cancelled and a new slip takes the next number", async () => {
    const u = userEvent.setup();
    let andi = "";
    const a = await siap("admin@contoh.test", async (x) => { andi = x.gaji.tambahKaryawan(CV, ANDI); await buatSlip(x, andi); });
    await bukaGaji(a);
    await u.click(screen.getByRole("button", { name: "Lihat slip Andi Contoh" }));
    const k = await screen.findByRole("region", { name: "Slip gaji" });
    await within(k).findByText("Slip INV-GJ-2612-001");
    expect(within(k).getByTestId("total-rincian-slip").textContent).toBe("Rp 4.000.000");
    await u.click(within(k).getByRole("button", { name: "Batalkan slip" }));
    const f = within(k).getByRole("group", { name: "Batalkan slip" });
    await u.click(within(f).getByRole("button", { name: "Batalkan slip" }));
    expect(await screen.findByText("Alasan wajib diisi")).toBeTruthy();
    await u.type(within(f).getByLabelText("Alasan"), "Hari hadir salah");
    await u.click(within(f).getByRole("button", { name: "Batalkan slip" }));
    expect(await screen.findByText("Slip INV-GJ-2612-001 dibatalkan")).toBeTruthy();
    const [s] = await a.slipGajiPeriode(CV, "2026-12");
    expect(log(a, "batalkan_slip_gaji")[0]!.muatan).toEqual({ versi: 1, slip_id: s!.id, alasan: "Hari hadir salah", sudah_dibayar: false });
    expect(s).toMatchObject({ status: "dibatalkan", batalAlasan: "Hari hadir salah", batalOleh: "uid-admin-1" });
    const batal = await screen.findByRole("table", { name: "Slip dibatalkan" });
    expect(within(batal).getByText("Hari hadir salah")).toBeTruthy();
    await u.click(await screen.findByRole("button", { name: "Buat slip Andi Contoh" }));
    const g = await isiSlip(u, { kerja: "22", hadir: "22" });
    await u.click(within(g).getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(within(screen.getByTestId(`gaji-${andi}`)).getByText("INV-GJ-2612-002")).toBeTruthy());
  });

  it("a paid slip: the admin has no Batalkan slip (the fake refuses it); the owner cancels it and the money goes back to kas", async () => {
    const u = userEvent.setup();
    let slipId = "";
    const a = await siap("admin@contoh.test", async (x) => {
      const andi = x.gaji.tambahKaryawan(CV, ANDI);
      slipId = (await buatSlip(x, andi)).id as string;
      await modalKeKas(x, 5_000_000);
      await aksi(x, "bayar_gaji", { versi: 1, slip_ids: [slipId], tempat: "kas" });
    });
    expect((await a.saldoKasKantor(CV).catch(() => null))).toBeNull();   // class admin: not this admin (admin_penuh off)
    const ditolak = await tolak(a, "batalkan_slip_gaji", { versi: 1, slip_id: slipId, alasan: "Salah", sudah_dibayar: true });
    expect(ditolak).toEqual({ kode: "PERAN_TIDAK_BOLEH", rincian: { slip_id: slipId, status: "dibayar", peran: "admin", aksi: "batalkan_slip_gaji" } });
    const { unmount } = pasang(a, "/gaji");
    await u.click(await screen.findByRole("button", { name: "Lihat slip Andi Contoh" }));
    let k = await screen.findByRole("region", { name: "Slip gaji" });
    await within(k).findByText("Dibayar");
    expect(within(k).getByText(/Dibayar 07-12-2026 · Kas kantor/)).toBeTruthy();
    expect(within(k).queryByRole("button", { name: "Batalkan slip" })).toBeNull();
    expect(within(k).getByText("Slip yang sudah dibayar hanya bisa dibatalkan pemilik.")).toBeTruthy();
    unmount();

    await a.masuk("pemilik@contoh.test", "sandi123");
    expect((await a.saldoKasKantor(CV)).saldo).toBe(1_000_000);
    pasang(a, "/gaji");
    await u.click(await screen.findByRole("button", { name: "Lihat slip Andi Contoh" }));
    k = await screen.findByRole("region", { name: "Slip gaji" });
    await u.click(await within(k).findByRole("button", { name: "Batalkan slip" }));
    const f = within(k).getByRole("group", { name: "Batalkan slip" });
    expect(within(f).getByText("Gaji yang sudah dibayar Rp 4.000.000 kembali ke Kas kantor.")).toBeTruthy();
    await u.type(within(f).getByLabelText("Alasan"), "Dibayar dua kali");
    await u.click(within(f).getByRole("button", { name: "Batalkan slip" }));
    expect(await screen.findByText("Slip INV-GJ-2612-001 dibatalkan")).toBeTruthy();
    expect(log(a, "batalkan_slip_gaji").at(-1)!.muatan).toEqual({ versi: 1, slip_id: slipId, alasan: "Dibayar dua kali", sudah_dibayar: true });
    expect((await a.saldoKasKantor(CV)).saldo).toBe(5_000_000);
  });

  it("[decision 382] paid on another device while the owner's dialog showed it unpaid: refused with its own message, nothing given back; read again, the dialog closes", async () => {
    const u = userEvent.setup();
    let slipId = "";
    const a = await siap("pemilik@contoh.test", async (x) => {
      const andi = x.gaji.tambahKaryawan(CV, ANDI);
      slipId = (await buatSlip(x, andi)).id as string;
      await modalKeKas(x, 5_000_000);
    });
    await bukaGaji(a);
    await u.click(screen.getByRole("button", { name: "Lihat slip Andi Contoh" }));
    const k = await screen.findByRole("region", { name: "Slip gaji" });
    await within(k).findByText("Belum dibayar");
    await u.click(within(k).getByRole("button", { name: "Batalkan slip" }));
    const f = within(k).getByRole("group", { name: "Batalkan slip" });
    expect(within(f).queryByText(/kembali ke/)).toBeNull();
    await u.type(within(f).getByLabelText("Alasan"), "Salah orang");
    // another device pays it meanwhile
    await aksi(a, "bayar_gaji", { versi: 1, slip_ids: [slipId], tempat: "kas" });
    expect((await a.saldoKasKantor(CV)).saldo).toBe(1_000_000);
    await u.click(within(f).getByRole("button", { name: "Batalkan slip" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Slip ini baru saja dibayar. Periksa lagi sebelum membatalkan.");
    expect(alert.textContent).toContain("SLIP_GAJI_SUDAH_DIBAYAR");
    expect(log(a, "batalkan_slip_gaji").map((x) => x.muatan)).toEqual([{ versi: 1, slip_id: slipId, alasan: "Salah orang", sudah_dibayar: false }]);
    // nothing given back; the slip read again shows it paid; the dialog is closed (the owner opens it again and sees the warning)
    expect((await a.saldoKasKantor(CV)).saldo).toBe(1_000_000);
    expect((await a.detailSlipGaji(CV, slipId))?.status).toBe("dibayar");
    await within(k).findByText(/Dibayar 07-12-2026 · Kas kantor/);
    expect(within(k).queryByRole("group", { name: "Batalkan slip" })).toBeNull();
    await u.click(within(k).getByRole("button", { name: "Batalkan slip" }));
    const g = within(k).getByRole("group", { name: "Batalkan slip" });
    expect(within(g).getByText("Gaji yang sudah dibayar Rp 4.000.000 kembali ke Kas kantor.")).toBeTruthy();
    await u.type(within(g).getByLabelText("Alasan"), "Salah orang");
    await u.click(within(g).getByRole("button", { name: "Batalkan slip" }));
    expect(await screen.findByText("Slip INV-GJ-2612-001 dibatalkan")).toBeTruthy();
    expect(log(a, "batalkan_slip_gaji").at(-1)!.muatan).toEqual({ versi: 1, slip_id: slipId, alasan: "Salah orang", sudah_dibayar: true });
    expect((await a.saldoKasKantor(CV)).saldo).toBe(5_000_000);
  });
});

describe("Cetak slip and Cetak semua (A4)", () => {
  it("one slip: the letterhead with the NPWP while PKP, SLIP GAJI, the lines, Total, Terbilang and the two signatures; prints on A4", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", async (x) => {
      (x as unknown as { tokoLain: Record<string, { npwp: string | null }> }).tokoLain[CV]!.npwp = "0123456789012345";
      const andi = x.gaji.tambahKaryawan(CV, ANDI);
      await buatSlip(x, andi, { insentif: 250_000, tambahan: 100_000, tambahan_catatan: "Lembur", potongan: 200_000, potongan_catatan: "Kasbon", pph21: 50_000 });
    });
    const cetak = vi.spyOn(window, "print").mockImplementation(() => {
      expect(document.documentElement.classList.contains("cetak-laporan")).toBe(true);
      expect(document.getElementById("gaya-cetak-laporan")?.textContent).toContain("size: A4 portrait");
    });
    await bukaGaji(a);
    await u.click(screen.getByRole("button", { name: "Lihat slip Andi Contoh" }));
    const k = await screen.findByRole("region", { name: "Slip gaji" });
    await u.click(await within(k).findByRole("button", { name: "Cetak slip" }));
    const lembar = await screen.findByRole("region", { name: "Lembar slip gaji" });
    const t = lembar.textContent!;
    for (const x of ["CV CONTOH JAYA", "Jl. Contoh No. 10", "Telp. 0800-0000-010", "NPWP 0123456789012345", "SLIP GAJI", "INV-GJ-2612-001", "07-12-2026",
      "Desember 2026", "Andi Contoh", "Gudang", "22 hari · hadir 20 hari", "Gaji pokok", "Rp 3.000.000", "Uang kehadiran (20 hari × Rp 50.000)", "Rp 1.000.000",
      "Insentif", "Rp 250.000", "Tambahan (Lembur)", "Rp 100.000", "Potongan (Kasbon)", "-Rp 200.000", "PPh 21", "-Rp 50.000", "Diterima oleh", "Disetujui oleh"]) {
      expect(t, x).toContain(x);
    }
    expect(within(lembar).getByTestId("cetak-total-slip").textContent).toBe("Rp 4.100.000");
    expect(within(lembar).getByTestId("cetak-terbilang-slip").textContent).toBe("Empat juta seratus ribu rupiah");
    await waitFor(() => expect(cetak).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(document.documentElement.classList.contains("cetak-laporan")).toBe(false));
  });

  it("Cetak semua: one sheet per slip of the period, not the cancelled one; no NPWP line while the store has none", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", async (x) => {
      const andi = x.gaji.tambahKaryawan(CV, ANDI);
      const budi = x.gaji.tambahKaryawan(CV, BUDI);
      const s = await buatSlip(x, andi);
      await aksi(x, "batalkan_slip_gaji", { versi: 1, slip_id: s.id, alasan: "Salah hitung", sudah_dibayar: false });
      await buatSlip(x, andi, { hari_hadir: 22 });
      await buatSlip(x, budi, { gaji_pokok: 2_500_000, uang_hadir_per_hari: 40_000 });
    });
    const cetak = vi.spyOn(window, "print").mockImplementation(() => {});
    await bukaGaji(a);
    await u.click(screen.getByRole("button", { name: "Cetak semua" }));
    await waitFor(() => expect(cetak).toHaveBeenCalledTimes(1));
    const lembar = screen.getAllByRole("region", { name: "Lembar slip gaji" });
    expect(lembar.map((l) => [within(l).getByText(/^INV-GJ-/).textContent, within(l).getByTestId("cetak-total-slip").textContent])).toEqual([
      ["INV-GJ-2612-002", "Rp 4.100.000"], ["INV-GJ-2612-003", "Rp 3.300.000"],
    ]);
    // the CV of the fake has no NPWP set: none printed
    expect(lembar[0]!.textContent).not.toContain("NPWP");
  });
});

describe("the fake's payroll (0475)", () => {
  it("simpan_slip_gaji: the refusals in the routine's order, the number counting cancelled slips, one active slip per period", async () => {
    const a = await siap("pemilik@contoh.test");
    const andi = a.gaji.tambahKaryawan(CV, ANDI);
    expect((await tolak(a, "simpan_slip_gaji", slipM(andi, { periode: "2026-11" }))).rincian).toEqual({ kolom: "periode" });
    expect((await tolak(a, "simpan_slip_gaji", slipM(andi, { periode: "2027-02" }))).rincian).toEqual({ kolom: "periode" });
    expect((await tolak(a, "simpan_slip_gaji", slipM(andi, { hari_kerja: 20, hari_hadir: 21 }))).rincian).toEqual({ kolom: "hari_hadir" });
    expect(await tolak(a, "simpan_slip_gaji", slipM(andi, { tambahan: 1 }))).toEqual({ kode: "ALASAN_WAJIB", rincian: { kolom: "tambahan_catatan" } });
    expect(await tolak(a, "simpan_slip_gaji", { ...slipM(andi, { potongan: 9_000_000, potongan_catatan: "Kasbon" }), total_tampil: 0 }))
      .toEqual({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "total", total: -5_000_000 } });
    expect(await tolak(a, "simpan_slip_gaji", { ...slipM(andi), total_tampil: 3_999_999 })).toEqual({ kode: "TOTAL_BEDA", rincian: { total: 4_000_000, total_tampil: 3_999_999 } });
    const lain = a.gaji.tambahKaryawan(TOKO2, BUDI);
    expect(await tolak(a, "simpan_slip_gaji", slipM(lain))).toEqual({ kode: "KARYAWAN_TIDAK_DITEMUKAN", rincian: { karyawan_id: lain } });
    const s1 = await buatSlip(a, andi);
    expect(s1).toMatchObject({ nomor: "INV-GJ-2612-001", uang_kehadiran: 1_000_000, total: 4_000_000, status: "belum_dibayar", toko_id: CV });
    expect(await tolak(a, "simpan_slip_gaji", slipM(andi))).toEqual({ kode: "SLIP_GAJI_SUDAH_ADA", rincian: { slip_id: s1.id, nomor: "INV-GJ-2612-001" } });
    // [decision 382] sudah_dibayar required, and matching the slip
    expect(await tolak(a, "batalkan_slip_gaji", { versi: 1, slip_id: s1.id, alasan: "Salah" })).toEqual({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "sudah_dibayar" } });
    expect(await tolak(a, "batalkan_slip_gaji", { versi: 1, slip_id: s1.id, alasan: "Salah", sudah_dibayar: "false" })).toEqual({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "sudah_dibayar" } });
    expect(await tolak(a, "batalkan_slip_gaji", { versi: 1, slip_id: s1.id, alasan: "Salah", sudah_dibayar: true }))
      .toEqual({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "sudah_dibayar", slip_id: s1.id } });
    await aksi(a, "batalkan_slip_gaji", { versi: 1, slip_id: s1.id, alasan: "Salah", sudah_dibayar: false });
    expect(await tolak(a, "batalkan_slip_gaji", { versi: 1, slip_id: s1.id, alasan: "Lagi", sudah_dibayar: false })).toMatchObject({ kode: "SLIP_GAJI_SUDAH_DIBATALKAN" });
    expect((await buatSlip(a, andi)).nomor).toBe("INV-GJ-2612-002");
    // the other store numbers its own slips, with its own prefix; a CV slip is not found there
    expect((await buatSlip(a, lain, {}, TOKO2)).nomor).toBe("TK2-GJ-2612-001");
    expect(await tolak(a, "batalkan_slip_gaji", { versi: 1, slip_id: s1.id, alasan: "X", sudah_dibayar: false }, TOKO2)).toEqual({ kode: "SLIP_GAJI_TIDAK_DITEMUKAN", rincian: { slip_id: s1.id } });
    // a refused action writes nothing
    expect(await a.slipGajiPeriode(CV, "2026-12")).toHaveLength(2);
  });

  it("bayar_gaji by the owner: mulai_jual, the kas balance, one 'gaji' row per slip, paid once, a slip of total 0 never", async () => {
    const a = await siap("pemilik@contoh.test");
    const andi = a.gaji.tambahKaryawan(CV, ANDI);
    const budi = a.gaji.tambahKaryawan(CV, BUDI);
    const s1 = await buatSlip(a, andi);
    const s2 = await buatSlip(a, budi, { gaji_pokok: 0, hari_hadir: 0 });
    const m = { versi: 1, slip_ids: [s1.id], tempat: "kas" };
    expect(await tolak(a, "bayar_gaji", m)).toEqual({ kode: "SALDO_KAS_KURANG", rincian: { saldo: 0, jumlah: 4_000_000 } });
    expect(await tolak(a, "bayar_gaji", { ...m, slip_ids: [s1.id, String(s1.id).toUpperCase()] })).toEqual({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "slip_ids", slip_id: s1.id } });
    expect(await tolak(a, "bayar_gaji", { ...m, slip_ids: [s2.id] })).toEqual({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "slip_ids", slip_id: s2.id, total: 0 } });
    await modalKeKas(a, 4_000_000);
    const d = await aksi(a, "bayar_gaji", m);
    expect(d.jumlah).toBe(4_000_000);
    expect((d.mutasi_uang as M[])[0]).toMatchObject({ jenis: "gaji", tempat: "kas", jumlah: -4_000_000, penerima: "Andi Contoh", nomor_bukti: "INV-GJ-2612-001",
      slip_gaji_id: s1.id, slip_gaji_dibayar: s1.id, persetujuan_id: null });
    expect((await a.saldoKasKantor(CV)).saldo).toBe(0);
    expect(await tolak(a, "bayar_gaji", { ...m, tempat: "rekening" })).toMatchObject({ kode: "SLIP_GAJI_SUDAH_DIBAYAR", rincian: { slip_id: s1.id } });
    expect(await a.detailSlipGaji(CV, s1.id as string)).toMatchObject({ status: "dibayar", bayarTempat: "kas", bayarTanggal: "2026-12-07", bayarOleh: "uid-pemilik-1" });
    // the other store has not started selling: nothing is paid there
    const lain = a.gaji.tambahKaryawan(TOKO2, BUDI);
    const s3 = await buatSlip(a, lain, {}, TOKO2);
    expect(await tolak(a, "bayar_gaji", { versi: 1, slip_ids: [s3.id], tempat: "rekening" }, TOKO2)).toEqual({ kode: "BELUM_MULAI_JUAL", rincian: { mulai_jual: "2027-02-01" } });
    // [decision 382] the owner's screen showed it unpaid: refused, nothing given back
    expect(await tolak(a, "batalkan_slip_gaji", { versi: 1, slip_id: s1.id, alasan: "Salah", sudah_dibayar: false }))
      .toEqual({ kode: "SLIP_GAJI_SUDAH_DIBAYAR", rincian: { slip_id: s1.id, mutasi_uang_id: (d.mutasi_uang as M[])[0]!.id } });
    expect((await a.saldoKasKantor(CV)).saldo).toBe(0);
    // the owner cancels the paid slip: the mirror row, plus, the same place, and the kas back
    const b = await aksi(a, "batalkan_slip_gaji", { versi: 1, slip_id: s1.id, alasan: "Salah", sudah_dibayar: true });
    expect(b.mutasi_uang).toMatchObject({ jenis: "gaji", tempat: "kas", jumlah: 4_000_000, membalik_mutasi_id: (d.mutasi_uang as M[])[0]!.id, slip_gaji_id: s1.id, slip_gaji_dibayar: null });
    expect((await a.saldoKasKantor(CV)).saldo).toBe(4_000_000);
  });

  it("bayar_gaji by the admin: the owner's approval of kind 'gaji' (the sum, the whole payload, decided by the owner only)", async () => {
    const a = await siap("pemilik@contoh.test");
    const andi = a.gaji.tambahKaryawan(CV, ANDI);
    const budi = a.gaji.tambahKaryawan(CV, BUDI);
    const s1 = await buatSlip(a, andi);
    const s2 = await buatSlip(a, budi, { gaji_pokok: 2_500_000, uang_hadir_per_hari: 40_000 });
    await a.masuk("admin@contoh.test", "sandi123");
    const m = { versi: 1, slip_ids: [s1.id, s2.id], tempat: "rekening" };
    expect(await tolak(a, "bayar_gaji", m)).toEqual({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "persetujuan_id", jumlah: 7_300_000 } });
    const { versi: _v, ...rincian } = m;
    const p = (await aksi(a, "minta_persetujuan", { versi: 1, jenis_aksi: "gaji", nota_id: null, alasan: "Gaji Desember 2026", rincian })).permintaan_persetujuan as M;
    expect(p).toMatchObject({ jenis_aksi: "gaji", nilai_banding: 7_300_000 });
    // a cashier never asks for it; a senior never decides it
    await a.masuk("kasir@contoh.test", "sandi123");
    expect((await tolak(a, "minta_persetujuan", { versi: 1, jenis_aksi: "gaji", nota_id: null, alasan: "X", rincian })).kode).toBe("PERAN_TIDAK_BOLEH");
    await a.masuk("senior@contoh.test", "sandi123");
    expect((await putuskan(a, p.id as string, "uid-senior-1", "111111")).kode).toBe("PERAN_TIDAK_BOLEH");
    await a.masuk("pemilik@contoh.test", "sandi123");
    expect((await a.persetujuanMenungguPemilik(CV)).map((x) => [x.jenisAksi, x.nilaiBanding])).toEqual([["gaji", 7_300_000]]);
    expect((await putuskan(a, p.id as string)).ok).toBe(true);
    await a.masuk("admin@contoh.test", "sandi123");
    // another payload than the one approved is refused
    expect(await tolak(a, "bayar_gaji", { ...m, tempat: "kas", persetujuan_id: p.id })).toEqual({ kode: "SALDO_KAS_KURANG", rincian: { saldo: 0, jumlah: 7_300_000 } });
    expect(await tolak(a, "bayar_gaji", { ...m, slip_ids: [s1.id], persetujuan_id: p.id })).toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK" });
    const d = await aksi(a, "bayar_gaji", { ...m, persetujuan_id: p.id });
    expect((d.mutasi_uang as M[]).map((x) => [x.jumlah, x.tempat, x.persetujuan_id])).toEqual([[-4_000_000, "rekening", p.id], [-3_300_000, "rekening", p.id]]);
    expect((await a.slipGajiPeriode(CV, "2026-12")).map((s) => [s.nomor, s.status, s.bayarPersetujuanId])).toEqual([
      ["INV-GJ-2612-001", "dibayar", p.id], ["INV-GJ-2612-002", "dibayar", p.id],
    ]);
    expect(await tolak(a, "bayar_gaji", { ...m, persetujuan_id: p.id })).toMatchObject({ kode: "SLIP_GAJI_SUDAH_DIBAYAR" });
  });
  it("[decision 382] an admin's cancel of a slip paid meanwhile is refused PERAN_TIDAK_BOLEH and the dialog closes (no refund line promised)", async () => {
    const u = userEvent.setup();
    let slipId = "";
    const a = await siap("admin@contoh.test", async (x) => {
      const andi = x.gaji.tambahKaryawan(CV, ANDI);
      slipId = (await buatSlip(x, andi)).id as string;
      await modalKeKas(x, 5_000_000);
    });
    await bukaGaji(a);
    await u.click(screen.getByRole("button", { name: "Lihat slip Andi Contoh" }));
    const k = await screen.findByRole("region", { name: "Slip gaji" });
    await within(k).findByText("Belum dibayar");
    await u.click(within(k).getByRole("button", { name: "Batalkan slip" }));
    const f = within(k).getByRole("group", { name: "Batalkan slip" });
    await u.type(within(f).getByLabelText("Alasan"), "Salah orang");
    // the owner pays it on another device meanwhile
    await a.masuk("pemilik@contoh.test", "sandi123");
    await aksi(a, "bayar_gaji", { versi: 1, slip_ids: [slipId], tempat: "kas" });
    await a.masuk("admin@contoh.test", "sandi123");
    await u.click(within(f).getByRole("button", { name: "Batalkan slip" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("PERAN_TIDAK_BOLEH");
    await within(k).findByText(/Dibayar 07-12-2026 · Kas kantor/);
    expect(within(k).queryByRole("group", { name: "Batalkan slip" })).toBeNull();
    expect(within(k).queryByText(/kembali ke/)).toBeNull();
    expect((await a.detailSlipGaji(CV, slipId))?.status).toBe("dibayar");
  });
});
