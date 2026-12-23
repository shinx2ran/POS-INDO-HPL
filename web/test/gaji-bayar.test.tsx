// [rev 3.51] (decisions 372, 378, 379) "Bayar gaji" on /gaji, the owner's /persetujuan for kind 'gaji', the admin's home tiles "Slip gaji bulan
// ini" and the payroll menu, on the fake adapter: the owner pays directly (SALDO_KAS_KURANG shown, the same key on the retry); an admin's
// payment asks the owner's approval of kind 'gaji' and resends the same payload with persetujuan_id under the same key; a refused approval pays
// nothing; an unknown outcome is frozen, comes back frozen after leaving, and Kirim ulang records it once; the two stores never mix (a payload
// names only the shown store's slips and goes to that store); "Karyawan" and "Gaji karyawan" for the owner and every admin, also where
// admin_penuh is off. Every name and number is invented.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { judulTolakGaji, keteranganBayarGaji, muatanBayarGaji } from "../src/data/gaji.ts";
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
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); pengaturanKirim.opsi = {}; sessionStorage.clear(); localStorage.removeItem("pos:toko"); });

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
const tautanMenu = () => within(document.querySelector(".app-sisi-menu") as HTMLElement).getAllByRole("link").map((l) => l.textContent);
const selectToko = () => screen.getByRole("combobox", { name: "Toko" }) as HTMLSelectElement;

async function aksi(a: AdapterPalsu, nama: string, muatan: M, toko = CV) {
  const j = await a.aksiSekali(nama, toko, kunciBaru(), muatan);
  expect(j.ok, JSON.stringify([nama, j.kode, j.rincian])).toBe(true);
  return j.data as M;
}
async function tolak(a: AdapterPalsu, nama: string, muatan: M, toko = CV) {
  const j = await a.aksiSekali(nama, toko, kunciBaru(), muatan);
  expect(j.ok, JSON.stringify([nama, j.data])).toBe(false);
  return { kode: j.kode, rincian: j.rincian };
}
/** A slip of 22 working days, 20 present, with the employee's amounts; its total = gaji pokok + 20 x uang hadir. */
async function buatSlip(a: AdapterPalsu, karyawanId: string, x: { gaji_pokok: number; uang_hadir_per_hari: number }, toko = CV): Promise<M> {
  const m = { versi: 1, karyawan_id: karyawanId, periode: "2026-12", hari_kerja: 22, hari_hadir: 20, ...x, insentif: 0, tambahan: 0, tambahan_catatan: null,
    potongan: 0, potongan_catatan: null, pph21: 0, catatan: null, total_tampil: x.gaji_pokok + 20 * x.uang_hadir_per_hari };
  return (await aksi(a, "simpan_slip_gaji", m, toko)).slip_gaji as M;
}
/** Andi (Rp 4.000.000) and Budi (Rp 3.300.000) with a slip each in CV, December 2026. */
async function duaSlip(a: AdapterPalsu): Promise<[M, M]> {
  const andi = a.gaji.tambahKaryawan(CV, ANDI);
  const budi = a.gaji.tambahKaryawan(CV, BUDI);
  return [await buatSlip(a, andi, { gaji_pokok: 3_000_000, uang_hadir_per_hari: 50_000 }), await buatSlip(a, budi, { gaji_pokok: 2_500_000, uang_hadir_per_hari: 40_000 })];
}
const modalKeKas = (a: AdapterPalsu, jumlah: number, toko = CV) =>
  aksi(a, "catat_uang_pemilik", { versi: 1, jenis: "setoran_modal", tempat: "kas", jumlah, catatan: "Modal kas kantor" }, toko);

async function bukaBayar(u: U, a: AdapterPalsu) {
  pasang(a, "/gaji");
  await screen.findByRole("table", { name: "Karyawan dan slip gaji" });
  await u.click(screen.getByRole("button", { name: "Bayar gaji" }));
  return screen.getByRole("group", { name: "Bayar gaji" });
}

describe("gaji.ts for the payment", () => {
  it("the payload, the label of a payment and the refusal headings", () => {
    expect(muatanBayarGaji(["a", "b"], "kas")).toEqual({ versi: 1, slip_ids: ["a", "b"], tempat: "kas" });
    expect(muatanBayarGaji(["a"], "rekening", "p1")).toEqual({ versi: 1, slip_ids: ["a"], tempat: "rekening", persetujuan_id: "p1" });
    expect(keteranganBayarGaji("2026-12", 2, 7_300_000, "rekening")).toBe("Gaji Desember 2026 · 2 slip · Rp 7.300.000 · Rekening");
    expect(judulTolakGaji({ kode: "SALDO_KAS_KURANG", rincian: { saldo: 1_000, jumlah: 4_000_000 } })).toBe("Saldo kas kantor tidak cukup: ada Rp 1.000, gaji Rp 4.000.000.");
    expect(judulTolakGaji({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "slip_ids", slip_id: "x", total: 0 } })).toBe("Slip dengan total 0 tidak dibayar.");
  });
});

describe("Bayar gaji by the owner", () => {
  it("ticks the unpaid slips, pays from kas directly; SALDO_KAS_KURANG is shown and the retry goes under the same key", async () => {
    const u = userEvent.setup();
    let slip: [M, M] | null = null;
    const a = await siap("pemilik@contoh.test", async (x) => { slip = await duaSlip(x); });
    const [s1, s2] = slip!;
    const f = await bukaBayar(u, a);
    expect(within(f).getAllByRole("checkbox").map((c) => [c.getAttribute("aria-label"), (c as HTMLInputElement).checked])).toEqual([
      ["Pilih semua", true], ["Bayar INV-GJ-2612-001", true], ["Bayar INV-GJ-2612-002", true],
    ]);
    expect(within(f).getByTestId("total-bayar-gaji").textContent).toBe("Rp 7.300.000");
    expect(within(f).queryByText("Admin: pembayaran gaji perlu persetujuan pemilik.")).toBeNull();
    await u.click(within(f).getByRole("checkbox", { name: "Bayar INV-GJ-2612-002" }));
    expect(within(f).getByTestId("total-bayar-gaji").textContent).toBe("Rp 4.000.000");
    expect((within(f).getByRole("combobox", { name: "Bayar dari" }) as HTMLSelectElement).value).toBe("kas");
    await u.click(within(f).getByRole("button", { name: "Bayar" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Saldo kas kantor tidak cukup: ada Rp 0, gaji Rp 4.000.000.");
    await modalKeKas(a, 5_000_000);
    await u.click(within(screen.getByRole("group", { name: "Bayar gaji" })).getByRole("button", { name: "Bayar" }));
    expect(await screen.findByText("Gaji Desember 2026 dibayar: 1 slip, Rp 4.000.000 dari Kas kantor")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Bayar gaji" })).toBeNull();
    const kirim = log(a, "bayar_gaji");
    expect(kirim.map((x) => x.muatan)).toEqual([{ versi: 1, slip_ids: [s1.id], tempat: "kas" }, { versi: 1, slip_ids: [s1.id], tempat: "kas" }]);
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect(log(a, "minta_persetujuan")).toHaveLength(0);
    expect((await a.saldoKasKantor(CV)).saldo).toBe(1_000_000);
    expect((await a.slipGajiPeriode(CV, "2026-12")).map((s) => [s.id, s.status, s.bayarTempat, s.bayarPersetujuanId])).toEqual([
      [s1.id, "dibayar", "kas", null], [s2.id, "belum_dibayar", null, null],
    ]);
    // the paid slip leaves the next payment's list
    await u.click(await screen.findByRole("button", { name: "Bayar gaji" }));
    expect(within(screen.getByRole("group", { name: "Bayar gaji" })).getAllByRole("checkbox").map((c) => c.getAttribute("aria-label")))
      .toEqual(["Pilih semua", "Bayar INV-GJ-2612-002"]);
  });
});

describe("Bayar gaji follows the period shown", () => {
  it("a period change drops the old period's slips at once; Bayar gaji waits for the new read; a late answer of an older period is ignored", async () => {
    const u = userEvent.setup();
    let jan: M = {};
    const a = await siap("pemilik@contoh.test", async (x) => {
      await duaSlip(x);
      const citra = x.gaji.tambahKaryawan(CV, { nama: "Citra Contoh", gajiPokok: 1_000_000, uangHadirPerHari: 0 });
      jan = (await aksi(x, "simpan_slip_gaji", { versi: 1, karyawan_id: citra, periode: "2027-01", hari_kerja: 22, hari_hadir: 0, gaji_pokok: 1_000_000,
        uang_hadir_per_hari: 0, insentif: 0, tambahan: 0, tambahan_catatan: null, potongan: 0, potongan_catatan: null, pph21: 0, catatan: null,
        total_tampil: 1_000_000 })).slip_gaji as M;
    });
    const asli = a.slipGajiPeriode.bind(a);
    const ditahan = new Map<string, () => void>();
    vi.spyOn(a, "slipGajiPeriode").mockImplementation(async (toko, periode) => {
      if (tahan.has(periode)) { tahan.delete(periode); await new Promise<void>((r) => ditahan.set(periode, r)); }
      return asli(toko, periode);
    });
    const tahan = new Set<string>();
    pasang(a, "/gaji");
    await screen.findByText("INV-GJ-2612-001");
    const tombol = () => screen.getByRole("button", { name: "Bayar gaji" });
    expect(nonaktif(tombol())).toBe(false);

    // January's read is held back: December's slips are gone at once and nothing can be paid
    tahan.add("2027-01");
    fireEvent.change(screen.getByLabelText("Periode"), { target: { value: "2027-01" } });
    expect(await screen.findByText("Slip gaji Januari 2027")).toBeTruthy();
    await waitFor(() => expect(ditahan.has("2027-01")).toBe(true));
    expect(screen.queryByText("INV-GJ-2612-001")).toBeNull();
    expect(screen.queryByText("INV-GJ-2612-002")).toBeNull();
    expect(nonaktif(tombol())).toBe(true);
    ditahan.get("2027-01")!();
    expect(await screen.findByText("INV-GJ-2701-001")).toBeTruthy();
    await waitFor(() => expect(nonaktif(tombol())).toBe(false));

    // back to December (held), then January again: December's late answer does not come back under January
    tahan.add("2026-12");
    fireEvent.change(screen.getByLabelText("Periode"), { target: { value: "2026-12" } });
    await waitFor(() => expect(ditahan.has("2026-12")).toBe(true));
    expect(nonaktif(tombol())).toBe(true);
    fireEvent.change(screen.getByLabelText("Periode"), { target: { value: "2027-01" } });
    expect(await screen.findByText("INV-GJ-2701-001")).toBeTruthy();
    ditahan.get("2026-12")!();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText("Slip gaji Januari 2027")).toBeTruthy();
    expect(screen.queryByText("INV-GJ-2612-001")).toBeNull();

    // the payment names January's slip only, under January's heading
    await u.click(tombol());
    const f = screen.getByRole("group", { name: "Bayar gaji" });
    expect(within(f).getByText("Bayar gaji · Januari 2027")).toBeTruthy();
    expect(within(f).getAllByRole("checkbox").map((c) => c.getAttribute("aria-label"))).toEqual(["Pilih semua", "Bayar INV-GJ-2701-001"]);
    await modalKeKas(a, 1_000_000);
    await u.click(within(f).getByRole("button", { name: "Bayar" }));
    expect(await screen.findByText("Gaji Januari 2027 dibayar: 1 slip, Rp 1.000.000 dari Kas kantor")).toBeTruthy();
    expect(log(a, "bayar_gaji").map((x) => x.muatan)).toEqual([{ versi: 1, slip_ids: [jan.id], tempat: "kas" }]);
  });
});

describe("Bayar gaji by the admin (admin_penuh off): the owner's approval of kind 'gaji'", () => {
  /** Opens the payment from Rekening and sends it: the refusal opens the approval dialog. */
  async function mintaDialog(u: U, a: AdapterPalsu) {
    const f = await bukaBayar(u, a);
    expect(within(f).getByText("Admin: pembayaran gaji perlu persetujuan pemilik.")).toBeTruthy();
    await u.selectOptions(within(f).getByRole("combobox", { name: "Bayar dari" }), "rekening");
    await u.click(within(f).getByRole("button", { name: "Bayar" }));
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    expect(within(d).getByRole("heading", { name: "Perlu persetujuan: Bayar gaji (oleh admin)" })).toBeTruthy();
    expect(within(d).getByText("Gaji Desember 2026 · 2 slip · Rp 7.300.000 · Rekening")).toBeTruthy();
    expect((within(d).getByLabelText("Alasan") as HTMLInputElement).value).toBe("Gaji Desember 2026");
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    expect(await within(d).findByText(/Permintaan terkirim \(nilai Rp 7\.300\.000\)/)).toBeTruthy();
    // only the owner decides: no senior is offered
    const pilih = within(d).getByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").map((o) => o.textContent)).toEqual(["– pilih –", "Pemilik Contoh (Pemilik)"]));
    await u.type(within(d).getByLabelText("PIN penyetuju"), "222222");
    return d;
  }

  it("the refusal asks the approval; once approved the same payload goes again with persetujuan_id under the same key", async () => {
    const u = userEvent.setup();
    let slip: [M, M] | null = null;
    const a = await siap("admin@contoh.test", async (x) => { slip = await duaSlip(x); });
    expect(a.toko.find((t) => t.id === CV)!.adminPenuh).toBe(false);
    const [s1, s2] = slip!;
    const d = await mintaDialog(u, a);
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    expect(await screen.findByText("Gaji Desember 2026 dibayar: 2 slip, Rp 7.300.000 dari Rekening")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    const [minta] = log(a, "minta_persetujuan");
    expect(minta!.muatan).toEqual({ versi: 1, jenis_aksi: "gaji", nota_id: null, alasan: "Gaji Desember 2026", rincian: { slip_ids: [s1.id, s2.id], tempat: "rekening" } });
    const kirim = log(a, "bayar_gaji");
    expect(kirim).toHaveLength(2);
    expect(kirim[0]!.muatan).toEqual({ versi: 1, slip_ids: [s1.id, s2.id], tempat: "rekening" });
    const pid = kirim[1]!.muatan.persetujuan_id as string;
    expect(typeof pid).toBe("string");
    expect(kirim[1]!.muatan).toEqual({ versi: 1, slip_ids: [s1.id, s2.id], tempat: "rekening", persetujuan_id: pid });
    expect(kirim[0]!.kunci).toBe(kirim[1]!.kunci);
    expect((await a.slipGajiPeriode(CV, "2026-12")).map((s) => [s.status, s.bayarTempat, s.bayarPersetujuanId])).toEqual([
      ["dibayar", "rekening", pid], ["dibayar", "rekening", pid],
    ]);
  });

  it("a refused approval pays nothing: the dialog says so, the payment stays unsent", async () => {
    const u = userEvent.setup();
    const a = await siap("admin@contoh.test", async (x) => { await duaSlip(x); });
    const d = await mintaDialog(u, a);
    await u.click(within(d).getByRole("button", { name: "Tolak" }));
    expect(await within(d).findByText("Permintaan ditolak")).toBeTruthy();
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    expect(log(a, "bayar_gaji")).toHaveLength(1);
    expect((await a.slipGajiPeriode(CV, "2026-12")).map((s) => s.status)).toEqual(["belum_dibayar", "belum_dibayar"]);
    // the form is still open and may be sent again (a new request for approval)
    expect(nonaktif(within(screen.getByRole("group", { name: "Bayar gaji" })).getByRole("button", { name: "Bayar" }))).toBe(false);
  });
});

describe("Bayar gaji: an unknown outcome", () => {
  it("is frozen with the store select, comes back frozen after leaving, and Kirim ulang records it once", async () => {
    const u = userEvent.setup();
    let slip: [M, M] | null = null;
    const a = await siap("pemilik@contoh.test", async (x) => { slip = await duaSlip(x); await modalKeKas(x, 8_000_000); });
    const asli = a.aksiSekali.bind(a);
    const k = { putus: true };
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "bayar_gaji" || !k.putus) return asli(ak, toko, kunci, muatan);
      await asli(ak, toko, kunci, muatan);   // it arrived, the answer did not
      throw new GalatTransport("Failed to fetch");
    });
    const v = pasang(a, "/gaji");
    await screen.findByRole("table", { name: "Karyawan dan slip gaji" });
    await u.click(screen.getByRole("button", { name: "Bayar gaji" }));
    await u.click(within(screen.getByRole("group", { name: "Bayar gaji" })).getByRole("button", { name: "Bayar" }));
    expect(await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 })).toBeTruthy();
    expect(nonaktif(selectToko())).toBe(true);
    // leave the screen and come back
    v.unmount();
    pasang(a, "/gaji");
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(screen.getByText(/Gaji Desember 2026 · 2 slip · Rp 7\.300\.000 · Kas kantor/)).toBeTruthy();
    const g = screen.getByRole("group", { name: "Bayar gaji" });
    expect(nonaktif(await within(g).findByRole("checkbox", { name: "Bayar INV-GJ-2612-001" }))).toBe(true);
    // the slips were paid meanwhile (the request arrived): still listed, ticked, as they were sent
    expect(within(g).getAllByText("Dibayar")).toHaveLength(2);
    expect((within(g).getByRole("checkbox", { name: "Bayar INV-GJ-2612-002" }) as HTMLInputElement).checked).toBe(true);
    expect(nonaktif(within(g).getByRole("combobox", { name: "Bayar dari" }))).toBe(true);
    await waitFor(() => expect(nonaktif(selectToko())).toBe(true));
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText("Gaji Desember 2026 dibayar: 2 slip, Rp 7.300.000 dari Kas kantor")).toBeTruthy();
    const kirim = log(a, "bayar_gaji");
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect(new Set(kirim.map((x) => JSON.stringify(x.muatan))).size).toBe(1);
    expect(kirim[0]!.muatan).toEqual({ versi: 1, slip_ids: [slip![0].id, slip![1].id], tempat: "kas" });
    // paid once: the kas went down by the sum once
    expect((await a.saldoKasKantor(CV)).saldo).toBe(700_000);
    await waitFor(() => expect(nonaktif(selectToko())).toBe(false));
  });
});

describe("the two stores never mix", () => {
  it("the payment lists and sends only the shown store's slips, to that store; a store switch drops the open payment", async () => {
    const u = userEvent.setup();
    let cv: M | null = null;
    let lain: M | null = null;
    const a = await siap("pemilik@contoh.test", async (x) => {
      x.toko.find((t) => t.id === TOKO2)!.mulaiJual = "2026-12-01";
      cv = await buatSlip(x, x.gaji.tambahKaryawan(CV, ANDI), { gaji_pokok: 3_000_000, uang_hadir_per_hari: 50_000 });
      lain = await buatSlip(x, x.gaji.tambahKaryawan(TOKO2, BUDI), { gaji_pokok: 2_500_000, uang_hadir_per_hari: 40_000 }, TOKO2);
    });
    const dikirim: { aksi: string; toko: string; muatan: M }[] = [];
    const asli = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      dikirim.push({ aksi: ak, toko, muatan: structuredClone(muatan) });
      return asli(ak, toko, kunci, muatan);
    });
    localStorage.setItem("pos:toko", CV);
    const f = await bukaBayar(u, a);
    expect(within(f).getAllByRole("checkbox").map((c) => c.getAttribute("aria-label"))).toEqual(["Pilih semua", `Bayar ${cv!.nomor}`]);
    await u.selectOptions(selectToko(), TOKO2);
    await waitFor(() => expect(screen.queryByRole("group", { name: "Bayar gaji" })).toBeNull());
    await waitFor(() => expect(screen.getByRole("table", { name: "Karyawan dan slip gaji" }).textContent).toContain("Budi Contoh"));
    expect(screen.getByRole("table", { name: "Karyawan dan slip gaji" }).textContent).not.toContain("Andi Contoh");
    await u.click(screen.getByRole("button", { name: "Bayar gaji" }));
    const g = screen.getByRole("group", { name: "Bayar gaji" });
    expect(within(g).getAllByRole("checkbox").map((c) => c.getAttribute("aria-label"))).toEqual(["Pilih semua", `Bayar ${lain!.nomor}`]);
    await u.selectOptions(within(g).getByRole("combobox", { name: "Bayar dari" }), "rekening");
    await u.click(within(g).getByRole("button", { name: "Bayar" }));
    expect(await screen.findByText("Gaji Desember 2026 dibayar: 1 slip, Rp 3.300.000 dari Rekening")).toBeTruthy();
    expect(dikirim.filter((x) => x.aksi === "bayar_gaji")).toEqual([{ aksi: "bayar_gaji", toko: TOKO2, muatan: { versi: 1, slip_ids: [lain!.id], tempat: "rekening" } }]);
    expect((await a.slipGajiPeriode(CV, "2026-12")).map((s) => s.status)).toEqual(["belum_dibayar"]);
    expect((await a.slipGajiPeriode(TOKO2, "2026-12")).map((s) => s.status)).toEqual(["dibayar"]);
    // the database's side (as the fake): another store's slip is not found, for the payment and for the approval
    expect(await tolak(a, "bayar_gaji", { versi: 1, slip_ids: [cv!.id], tempat: "rekening" }, TOKO2)).toEqual({ kode: "SLIP_GAJI_TIDAK_DITEMUKAN", rincian: { slip_id: cv!.id } });
    await a.masuk("admin@contoh.test", "sandi123");
    expect((await tolak(a, "minta_persetujuan", { versi: 1, jenis_aksi: "gaji", nota_id: null, alasan: "Gaji", rincian: { slip_ids: [cv!.id], tempat: "rekening" } }, TOKO2)).kode)
      .toBe("SLIP_GAJI_TIDAK_DITEMUKAN");
  });
});

describe("the owner's /persetujuan for kind 'gaji'", () => {
  it("each slip's number, employee and total, read by id (a failed read is asked again); the owner approves from the phone", async () => {
    const u = userEvent.setup();
    let slip: [M, M] | null = null;
    const a = await siap("admin@contoh.test", async (x) => { slip = await duaSlip(x); });
    const [s1, s2] = slip!;
    const p = (await aksi(a, "minta_persetujuan", { versi: 1, jenis_aksi: "gaji", nota_id: null, alasan: "Gaji Desember 2026", rincian: { slip_ids: [s1.id, s2.id], tempat: "rekening" } }))
      .permintaan_persetujuan as M;
    await a.masuk("pemilik@contoh.test", "sandi123");
    const asli = a.detailSlipGaji.bind(a);
    let gagal = true;
    const baca = vi.spyOn(a, "detailSlipGaji").mockImplementation(async (toko, id) => {
      if (id === s2.id && gagal) { gagal = false; throw new GalatTransport("Failed to fetch"); }
      return asli(toko, id);
    });
    pasang(a, "/persetujuan");
    const r = await screen.findByTestId("rincian-gaji");
    const li = r.closest("li") as HTMLElement;
    expect(within(li).getByText("Bayar gaji (oleh admin)")).toBeTruthy();
    expect(within(li).getByText("Rp 7.300.000")).toBeTruthy();
    expect(within(r).getByText("2 slip · Bayar dari Rekening")).toBeTruthy();
    expect(await within(r).findByText("INV-GJ-2612-001 · Andi Contoh · Rp 4.000.000")).toBeTruthy();
    await waitFor(() => expect(baca.mock.calls.filter(([, id]) => id === s2.id)).toHaveLength(1));
    expect(within(r).getByText("Memuat slip…")).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Muat ulang" }));
    expect(await within(screen.getByTestId("rincian-gaji")).findByText("INV-GJ-2612-002 · Budi Contoh · Rp 3.300.000")).toBeTruthy();
    expect(baca.mock.calls.filter(([, id]) => id === s1.id)).toHaveLength(1);   // a slip read once is not read again
    await u.click(within(screen.getByTestId("rincian-gaji").closest("li") as HTMLElement).getByRole("button", { name: "Setujui" }));
    // the page asks first, repeating the request in one line; only its own button sends
    const tanya = await screen.findByRole("dialog", { name: "Setujui permintaan ini?" });
    expect(within(tanya).getByText(/^Bayar gaji \(oleh admin\) · Rp 7\.300\.000 · dari /)).toBeTruthy();
    await u.click(within(tanya).getByRole("button", { name: "Ya, setujui" }));
    expect(await screen.findByText("Disetujui: Bayar gaji (oleh admin) · Rp 7.300.000")).toBeTruthy();
    expect(await a.persetujuanMenungguPemilik(CV)).toEqual([]);
    await a.masuk("admin@contoh.test", "sandi123");
    const d = await aksi(a, "bayar_gaji", { versi: 1, slip_ids: [s1.id, s2.id], tempat: "rekening", persetujuan_id: p.id });
    expect(d.jumlah).toBe(7_300_000);
  });
});

describe("the payroll menu and the admin's tiles", () => {
  it("Karyawan and Gaji karyawan for the owner and every admin (also where admin_penuh is off); never the cashier, senior or consultant", async () => {
    const owner = await siap("pemilik@contoh.test");
    let v = pasang(owner, "/gaji");
    await screen.findByRole("heading", { name: "Gaji karyawan" });
    expect(tautanMenu()).toEqual(expect.arrayContaining(["Karyawan", "Gaji karyawan"]));
    v.unmount();
    const admin = await siap("admin@contoh.test");
    v = pasang(admin, "/admin");
    await screen.findByRole("heading", { name: "Beranda admin" });
    expect(tautanMenu()).toEqual(["Beranda admin", "Karyawan", "Gaji karyawan"]);
    v.unmount();
    admin.aturAdminPenuh(CV, true);
    v = pasang(admin, "/admin");
    await screen.findByRole("heading", { name: "Beranda admin" });
    expect(tautanMenu()).toEqual(expect.arrayContaining(["Kas kantor", "Biaya", "Karyawan", "Gaji karyawan", "Pembelian"]));
    v.unmount();
    for (const email of ["kasir@contoh.test", "senior@contoh.test", "konsultan@contoh.test"]) {
      const a = await siap(email);
      v = pasang(a, "/gaji");
      expect(await screen.findByText("Gaji karyawan hanya untuk pemilik dan admin."), email).toBeTruthy();
      await waitFor(() => expect(tautanMenu().length, email).toBeGreaterThan(0));
      expect(tautanMenu(), email).not.toContain("Karyawan");
      expect(tautanMenu(), email).not.toContain("Gaji karyawan");
      v.unmount();
    }
  });

  it("the admin's home: Slip gaji bulan ini, made (not cancelled) and unpaid, each a link to Gaji karyawan", async () => {
    const a = await siap("admin@contoh.test", async (x) => {
      const [s1] = await duaSlip(x);
      const citra = x.gaji.tambahKaryawan(CV, { nama: "Citra Contoh", gajiPokok: 1_000_000, uangHadirPerHari: 0 });
      const s3 = await buatSlip(x, citra, { gaji_pokok: 1_000_000, uang_hadir_per_hari: 0 });
      await aksi(x, "batalkan_slip_gaji", { versi: 1, slip_id: s3.id, alasan: "Salah", sudah_dibayar: false });
      await aksi(x, "bayar_gaji", { versi: 1, slip_ids: [s1.id], tempat: "rekening" });
    });
    pasang(a, "/admin");
    expect(await screen.findByText("Di toko ini admin hanya mengurus gaji karyawan.")).toBeTruthy();
    const ubin = screen.getByRole("region", { name: "Slip gaji bulan ini" });
    await waitFor(() => expect(within(ubin).getByTestId("ubin-slip-dibuat").textContent).toBe("2"));
    expect(within(ubin).getByTestId("ubin-slip-belum-dibayar").textContent).toBe("1");
    expect(within(ubin).getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/gaji", "/gaji"]);
  });
});
