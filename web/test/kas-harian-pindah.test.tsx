// [rev 3.49] (decision 348) "Pindah ke kas kantor" on Kas harian, on the fake adapter: a kasir or kasir_senior moves cash from the open
// drawer to the office cash (at or below the free limit without approval; above it the owner's approval of kind 'pindah_uang' first, then
// the same payload with its id under the same key; a rejected approval records nothing), the owner (no approval, no hint), the admin (no
// button), the owner's approval list naming the kind, the fake's refusals (another direction, a senior deciding), and the unknown-outcome
// resend. Every name and number is invented.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, tahanPin } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
/** The fake's free cash-out limit of the store (palsu.ts BATAS_KAS_KELUAR_BEBAS). */
const BATAS = 200_000;

beforeEach(() => {
  localStorage.setItem("pos:perangkat", "PC kasir");
  pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 };
  vi.useFakeTimers({ toFake: ["Date"], now: SEKARANG, shouldAdvanceTime: true });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); pengaturanKirim.opsi = {}; sessionStorage.clear(); });

/** The owner opens today's drawer (modal 1.000.000), then `email` signs in. */
async function siap(email: string): Promise<AdapterPalsu> {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("pemilik@contoh.test", "sandi123");
  const j = await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 1_000_000 });
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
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
const form = () => document.querySelector<HTMLElement>('[aria-label="Form kas"]')!;

async function bukaKas(a: AdapterPalsu) {
  pasang(a, "/kas");
  expect(await screen.findByTestId("uang-seharusnya")).toBeTruthy();
}
/** Opens "Pindah ke kas kantor", fills Jumlah (and Catatan) and presses Simpan. */
async function isiPindah(u: U, jumlah: string, catatan?: string) {
  await u.click(screen.getByRole("button", { name: "Pindah ke kas kantor" }));
  const f = form();
  expect(within(f).getByRole("heading", { name: "Pindah ke kas kantor" })).toBeTruthy();
  const j = within(f).getByLabelText("Jumlah");
  await u.clear(j);
  await u.type(j, jumlah);
  if (catatan) await u.type(within(f).getByLabelText("Catatan kas"), catatan);
  await u.click(within(f).getByRole("button", { name: "Simpan" }));
}
/** The approval dialog: a reason, the request, then the owner's PIN (the only approver offered) and Setujui or Tolak. */
async function putuskanDiDialog(u: U, setuju: boolean) {
  const d = await screen.findByRole("dialog", { name: "Persetujuan" });
  await u.type(within(d).getByLabelText("Alasan"), "Kas harian kantor");
  await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
  const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
  await waitFor(() => expect(within(pilih).getAllByRole("option").map((o) => o.textContent)).toEqual(["– pilih –", "Pemilik Contoh (Pemilik)"]));
  await u.selectOptions(pilih, "uid-pemilik-1");
  await u.type(within(d).getByLabelText("PIN penyetuju"), "222222");
  await u.click(within(d).getByRole("button", { name: setuju ? "Setujui" : "Tolak" }));
}

describe("Pindah ke kas kantor by a cashier", () => {
  it("a kasir at the free limit: no approval; the payload, the drawer's Pindah line and the office cash balance", async () => {
    const u = userEvent.setup();
    const a = await siap("kasir@contoh.test");
    await bukaKas(a);
    await isiPindah(u, String(BATAS), "Kas harian kantor");
    expect(await screen.findByText("Uang dipindah ke kas kantor")).toBeTruthy();
    expect(log(a, "minta_persetujuan")).toHaveLength(0);
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    expect(log(a, "pindah_uang").map((x) => x.muatan)).toEqual([{ versi: 1, dari: "laci", ke: "kas", jumlah: BATAS, catatan: "Kas harian kantor" }]);
    await waitFor(() => expect(screen.getByTestId("uang-seharusnya").textContent).toBe("Rp 800.000"));
    expect(screen.getByTestId("uang-seharusnya-pindah").textContent).toBe("Rp 200.000");
    expect(document.querySelector('[aria-label="Form kas"]')).toBeNull();
    await a.masuk("pemilik@contoh.test", "sandi123");
    expect((await a.saldoKasKantor(CV)).saldo).toBe(BATAS);
  });

  it("a kasir_senior below the limit without a note: catatan null, no approval; the form shows the hint", async () => {
    const u = userEvent.setup();
    const a = await siap("senior@contoh.test");
    await bukaKas(a);
    await u.click(screen.getByRole("button", { name: "Pindah ke kas kantor" }));
    expect(within(form()).getByText("Di atas batas kas keluar bebas perlu persetujuan pemilik.")).toBeTruthy();
    await u.click(within(form()).getByRole("button", { name: "Batal" }));
    await isiPindah(u, "150000");
    expect(await screen.findByText("Uang dipindah ke kas kantor")).toBeTruthy();
    expect(log(a, "pindah_uang").map((x) => x.muatan)).toEqual([{ versi: 1, dari: "laci", ke: "kas", jumlah: 150_000, catatan: null }]);
    expect(log(a, "minta_persetujuan")).toHaveLength(0);
  });

  it("a kasir above the limit: the owner's approval first, then the same payload with its id, recorded once under one key", async () => {
    const u = userEvent.setup();
    const a = await siap("kasir@contoh.test");
    await bukaKas(a);
    await isiPindah(u, String(BATAS + 1), "Kas harian kantor");
    expect(await screen.findByRole("dialog", { name: "Persetujuan" })).toBeTruthy();
    expect(screen.getByText("Perlu persetujuan: Pindah ke kas kantor")).toBeTruthy();
    // the refusal for want of the approval is not shown: the dialog asks for it
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByTestId("uang-seharusnya-pindah")).toBeNull();
    await putuskanDiDialog(u, true);
    expect(await screen.findByText("Uang dipindah ke kas kantor")).toBeTruthy();
    const minta = log(a, "minta_persetujuan").map((x) => x.muatan);
    expect(minta).toHaveLength(1);
    expect(minta[0]).toMatchObject({ jenis_aksi: "pindah_uang", rincian: { dari: "laci", ke: "kas", jumlah: BATAS + 1, catatan: "Kas harian kantor" } });
    const kirim = log(a, "pindah_uang");
    expect(kirim).toHaveLength(2);
    expect(kirim[0]!.muatan.persetujuan_id).toBeUndefined();
    const { versi: _v, persetujuan_id: pid, ...sisa } = kirim[1]!.muatan;
    expect(pid).toBeTruthy();
    expect(sisa).toEqual(minta[0]!.rincian);
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    await waitFor(() => expect(screen.getByTestId("uang-seharusnya-pindah").textContent).toBe("Rp 200.001"));
    await a.masuk("pemilik@contoh.test", "sandi123");
    expect((await a.saldoKasKantor(CV)).saldo).toBe(BATAS + 1);
  });

  it("a kasir above the limit: a rejected approval records nothing and the next Simpan asks again", async () => {
    const u = userEvent.setup();
    const a = await siap("kasir@contoh.test");
    await bukaKas(a);
    await isiPindah(u, "300000");
    await putuskanDiDialog(u, false);
    const d = screen.getByRole("dialog", { name: "Persetujuan" });
    expect(await within(d).findByText("Permintaan ditolak")).toBeTruthy();
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    expect(screen.queryByTestId("uang-seharusnya-pindah")).toBeNull();
    expect(log(a, "pindah_uang").filter((x) => x.muatan.persetujuan_id)).toHaveLength(0);
    await u.click(within(form()).getByRole("button", { name: "Simpan" }));
    expect(await screen.findByRole("dialog", { name: "Persetujuan" })).toBeTruthy();
    expect(screen.queryByTestId("uang-seharusnya-pindah")).toBeNull();
  });

  it("an unknown outcome freezes the form; Kirim ulang sends the same key and payload and it is recorded once", async () => {
    const u = userEvent.setup();
    const a = await siap("kasir@contoh.test");
    const asli = a.aksiSekali.bind(a);
    const k = { putus: true };
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "pindah_uang" || !k.putus) return asli(ak, toko, kunci, muatan);
      await asli(ak, toko, kunci, muatan);
      throw new GalatTransport("Failed to fetch");
    });
    await bukaKas(a);
    await isiPindah(u, "100000", "Kas harian kantor");
    expect(await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText("Pindah ke kas kantor Rp 100.000")).toBeTruthy();
    expect(nonaktif(within(form()).getByLabelText("Jumlah"))).toBe(true);
    expect(nonaktif(screen.getByRole("button", { name: "Pindah ke kas kantor" }))).toBe(true);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText("Uang dipindah ke kas kantor")).toBeTruthy();
    const kirim = log(a, "pindah_uang");
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect(new Set(kirim.map((x) => JSON.stringify(x.muatan))).size).toBe(1);
    await waitFor(() => expect(screen.getByTestId("uang-seharusnya-pindah").textContent).toBe("Rp 100.000"));
    await a.masuk("pemilik@contoh.test", "sandi123");
    expect((await a.saldoKasKantor(CV)).saldo).toBe(100_000);
  });
});

describe("Pindah ke kas kantor: the owner and the admin", () => {
  it("the owner: the button, no hint, and no approval above the limit", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await bukaKas(a);
    await u.click(screen.getByRole("button", { name: "Pindah ke kas kantor" }));
    expect(within(form()).queryByText("Di atas batas kas keluar bebas perlu persetujuan pemilik.")).toBeNull();
    await u.click(within(form()).getByRole("button", { name: "Batal" }));
    await isiPindah(u, "500000");
    expect(await screen.findByText("Uang dipindah ke kas kantor")).toBeTruthy();
    expect(log(a, "minta_persetujuan")).toHaveLength(0);
    expect(log(a, "pindah_uang")).toHaveLength(1);
  });

  it("the admin: Kas harian is not its page and there is no button; the fake refuses its pindah_uang and its request", async () => {
    const a = await siap("admin@contoh.test");
    pasang(a, "/kas");
    await waitFor(() => expect(screen.queryByTestId("uang-seharusnya")).toBeNull());
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole("button", { name: "Pindah ke kas kantor" })).toBeNull();
    const j = await a.aksiSekali("pindah_uang", CV, kunciBaru(), { versi: 1, dari: "laci", ke: "kas", jumlah: 1_000, catatan: null });
    expect(j).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    const m = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "pindah_uang", nota_id: null, alasan: "Contoh",
      rincian: { dari: "laci", ke: "kas", jumlah: 300_000, catatan: null } });
    expect(m).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
  });
});

describe("the fake's rules for a cashier's transfer", () => {
  it("another direction is PERAN_TIDAK_BOLEH {kolom: dari | ke}; the owner may", async () => {
    const a = await siap("kasir@contoh.test");
    const coba = (dari: string, ke: string) => a.aksiSekali("pindah_uang", CV, kunciBaru(), { versi: 1, dari, ke, jumlah: 1_000, catatan: null });
    expect(await coba("kas", "laci")).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "dari", peran: "kasir" } });
    expect(await coba("rekening", "kas")).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "dari" } });
    expect(await coba("laci", "rekening")).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "ke" } });
    expect(await coba("laci", "laci")).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "ke" } });
    expect(await coba("laci", "kas")).toMatchObject({ ok: true });
  });

  it("above the limit: MUATAN_TIDAK_VALID {kolom: persetujuan_id}; a senior cannot decide the request; a differing payload is refused", async () => {
    const a = await siap("kasir@contoh.test");
    const muatan = { dari: "laci", ke: "kas", jumlah: 250_000, catatan: null };
    expect(await a.aksiSekali("pindah_uang", CV, kunciBaru(), { versi: 1, ...muatan }))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "persetujuan_id", batas: BATAS, jumlah: 250_000 } });
    const m = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "pindah_uang", nota_id: null, alasan: "Contoh", rincian: muatan });
    expect(m.ok, JSON.stringify([m.kode, m.rincian])).toBe(true);
    const pid = (m.data as { permintaan_persetujuan: { id: string; nilai_banding: number } }).permintaan_persetujuan;
    expect(pid.nilai_banding).toBe(250_000);
    const senior = await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid.id, keputusan: "disetujui", cara: "pin_di_kasir",
      catatan: null, penyetuju_uid: "uid-senior-1", pin: "111111" });
    expect(senior).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    const pemilik = await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid.id, keputusan: "disetujui", cara: "pin_di_kasir",
      catatan: null, penyetuju_uid: "uid-pemilik-1", pin: "222222" });
    expect(pemilik.ok, JSON.stringify([pemilik.kode, pemilik.rincian])).toBe(true);
    expect(await a.aksiSekali("pindah_uang", CV, kunciBaru(), { versi: 1, ...muatan, catatan: "Lain", persetujuan_id: pid.id }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK" });
    expect(await a.aksiSekali("pindah_uang", CV, kunciBaru(), { versi: 1, ...muatan, persetujuan_id: pid.id })).toMatchObject({ ok: true });
    expect(await a.aksiSekali("pindah_uang", CV, kunciBaru(), { versi: 1, ...muatan, persetujuan_id: pid.id }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_SUDAH_DIPAKAI" });
  });

  it("the owner's approval list names the kind Pindah ke kas kantor; the counter's list does not carry it", async () => {
    const a = await siap("kasir@contoh.test");
    const m = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "pindah_uang", nota_id: null, alasan: "Kas harian kantor",
      rincian: { dari: "laci", ke: "kas", jumlah: 300_000, catatan: null } });
    expect(m.ok).toBe(true);
    expect(await a.persetujuanMenunggu(CV)).toHaveLength(0);
    await a.masuk("pemilik@contoh.test", "sandi123");
    pasang(a, "/persetujuan");
    expect(await screen.findByText("Pindah ke kas kantor")).toBeTruthy();
    expect(screen.getByText(/Kas harian kantor/)).toBeTruthy();
  });
});

// [rev 3.49] (decisions 350, 351) the drawer is never taken below 0, and a cashier's free part is the store's total of the day
describe("the fake mirrors decisions 350 and 351, and the payload readers", () => {
  const pindah = (a: AdapterPalsu, jumlah: number, ekstra: Record<string, unknown> = {}) =>
    a.aksiSekali("pindah_uang", CV, kunciBaru(), { versi: 1, dari: "laci", ke: "kas", jumlah, catatan: null, ...ekstra });
  /** The owner's approval of kind 'pindah_uang' on `rincian`, asked by the signed-in cashier and decided with the owner's PIN. */
  async function disetujui(a: AdapterPalsu, rincian: Record<string, unknown>): Promise<string> {
    const m = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "pindah_uang", nota_id: null, alasan: "Contoh", rincian });
    expect(m.ok, JSON.stringify([m.kode, m.rincian])).toBe(true);
    const id = (m.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
    const p = await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir",
      catatan: null, penyetuju_uid: "uid-pemilik-1", pin: "222222" });
    expect(p.ok, JSON.stringify([p.kode, p.rincian])).toBe(true);
    return id;
  }

  it("SALDO_LACI_KURANG {saldo, jumlah} for the owner above the drawer; exactly 0 left is allowed", async () => {
    const a = await siap("pemilik@contoh.test");
    expect(await pindah(a, 1_000_001)).toMatchObject({ ok: false, kode: "SALDO_LACI_KURANG", pesan: "Uang di laci tidak cukup", rincian: { saldo: 1_000_000, jumlah: 1_000_001 } });
    expect(await pindah(a, 1_000_000)).toMatchObject({ ok: true });
    expect(await pindah(a, 1)).toMatchObject({ ok: false, kode: "SALDO_LACI_KURANG", rincian: { saldo: 0, jumlah: 1 } });
    expect((await a.saldoKasKantor(CV)).saldo).toBe(1_000_000);
  });

  it("SALDO_LACI_KURANG for a cashier with an approval comes before the approval is used: the approval still works once the drawer holds enough", async () => {
    const a = await siap("kasir@contoh.test");
    const muatan = { dari: "laci", ke: "kas", jumlah: 1_500_000, catatan: null };
    const pid = await disetujui(a, muatan);
    expect(await a.aksiSekali("pindah_uang", CV, kunciBaru(), { versi: 1, ...muatan, persetujuan_id: pid }))
      .toMatchObject({ ok: false, kode: "SALDO_LACI_KURANG", rincian: { saldo: 1_000_000, jumlah: 1_500_000 } });
    await a.masuk("pemilik@contoh.test", "sandi123");
    const t = await a.aksiSekali("catat_uang_pemilik", CV, kunciBaru(), { versi: 1, jenis: "setoran_modal", tempat: "laci", jumlah: 500_000, catatan: "Tambah laci" });
    expect(t.ok, JSON.stringify([t.kode, t.rincian])).toBe(true);
    await a.masuk("kasir@contoh.test", "sandi123");
    expect(await a.aksiSekali("pindah_uang", CV, kunciBaru(), { versi: 1, ...muatan, persetujuan_id: pid })).toMatchObject({ ok: true });
  });

  it("the cashiers' free total of the day: sudah counts the kasir's and the senior's free transfers, not the owner's nor an approved one", async () => {
    const a = await siap("kasir@contoh.test");
    expect(await pindah(a, 120_000)).toMatchObject({ ok: true });
    await a.masuk("senior@contoh.test", "sandi123");
    expect(await pindah(a, 30_000)).toMatchObject({ ok: true });
    expect(await pindah(a, 50_001)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID",
      rincian: { kolom: "persetujuan_id", batas: BATAS, jumlah: 50_001, sudah: 150_000 } });
    // the owner's transfer never counts
    await a.masuk("pemilik@contoh.test", "sandi123");
    expect(await pindah(a, 100_000)).toMatchObject({ ok: true });
    // an approved transfer within the free total is not free and does not count either
    await a.masuk("kasir@contoh.test", "sandi123");
    const pid = await disetujui(a, { dari: "laci", ke: "kas", jumlah: 10_000, catatan: null });
    expect(await pindah(a, 10_000, { persetujuan_id: pid })).toMatchObject({ ok: true });
    expect(await pindah(a, 50_000)).toMatchObject({ ok: true });
    expect(await pindah(a, 1)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "persetujuan_id", sudah: BATAS, jumlah: 1 } });
  });

  it("versi and the jumlah bound of pindah_uang and catat_biaya, as the payload readers of the SQL", async () => {
    const a = await siap("pemilik@contoh.test");
    const kat = a.kantor.tambahKategori(CV, "Listrik Contoh");
    expect(await a.aksiSekali("pindah_uang", CV, kunciBaru(), { versi: 2, dari: "kas", ke: "rekening", jumlah: 1, catatan: null }))
      .toMatchObject({ ok: false, kode: "VERSI_MUATAN_TIDAK_DIDUKUNG" });
    expect(await a.aksiSekali("pindah_uang", CV, kunciBaru(), { versi: 1, dari: "rekening", ke: "kas", jumlah: 9_000_000_000_001, catatan: null }))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "jumlah" } });
    const biaya = (versi: number, jumlah: number) => a.aksiSekali("catat_biaya", CV, kunciBaru(),
      { versi, tempat: "rekening", kategori_biaya_id: kat, jumlah, penerima: null, nomor_bukti: null, catatan: null });
    expect(await biaya(2, 1)).toMatchObject({ ok: false, kode: "VERSI_MUATAN_TIDAK_DIDUKUNG" });
    expect(await biaya(1, 9_000_000_000_001)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "jumlah" } });
    expect(await biaya(1, 9_000_000_000_000)).toMatchObject({ ok: true });
  });
});

describe("Kas harian shows the new refusals", () => {
  it("SALDO_LACI_KURANG: its text, no approval dialog, nothing moved", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await bukaKas(a);
    await isiPindah(u, "1000001");
    expect(await screen.findByText("Uang di laci tidak cukup")).toBeTruthy();
    expect(screen.getByText("SALDO_LACI_KURANG")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    expect(screen.getByTestId("uang-seharusnya").textContent).toBe("Rp 1.000.000");
  });

  it("a kasir whose earlier transfers today used the free limit: the next one opens the owner's approval and is recorded with it", async () => {
    const u = userEvent.setup();
    const a = await siap("kasir@contoh.test");
    await bukaKas(a);
    await isiPindah(u, "150000");
    expect(await screen.findByText("Uang dipindah ke kas kantor")).toBeTruthy();
    await isiPindah(u, "60000");
    expect(await screen.findByRole("dialog", { name: "Persetujuan" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    await putuskanDiDialog(u, true);
    await waitFor(() => expect(screen.getByTestId("uang-seharusnya-pindah").textContent).toBe("Rp 210.000"));
    const kirim = log(a, "pindah_uang");
    expect(kirim.map((x) => [x.muatan.jumlah, !!x.muatan.persetujuan_id])).toEqual([[150_000, false], [60_000, false], [60_000, true]]);
    expect(log(a, "minta_persetujuan").map((x) => x.muatan.rincian)).toEqual([{ dari: "laci", ke: "kas", jumlah: 60_000, catatan: null }]);
  });
});

// [rev 3.49] the owner sees what a transfer request is: its two places and its note
describe("the owner's approval list shows a transfer's rincian", () => {
  it("Dari, Ke and Catatan", async () => {
    const a = await siap("kasir@contoh.test");
    const m = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "pindah_uang", nota_id: null, alasan: "Alasan Contoh",
      rincian: { dari: "laci", ke: "kas", jumlah: 300_000, catatan: "Catatan Contoh" } });
    expect(m.ok).toBe(true);
    await a.masuk("pemilik@contoh.test", "sandi123");
    pasang(a, "/persetujuan");
    expect(await screen.findByText("Pindah ke kas kantor")).toBeTruthy();
    const li = within(screen.getByRole("list", { name: "Permintaan persetujuan" })).getAllByRole("listitem")[0]!;
    expect(li.textContent).toContain("Dari Laci");
    expect(li.textContent).toContain("Ke Kas kantor");
    expect(li.textContent).toContain("Catatan Contoh");
  });
});

// the same late PIN answer as on the commission payment: it used to send the transfer a second time under a new key
describe("a PIN call on its way", () => {
  it("holds Tutup and Escape, so the same transfer cannot be started again; it is recorded once", async () => {
    const u = userEvent.setup();
    const a = await siap("kasir@contoh.test");
    await bukaKas(a);
    const lepas = tahanPin(a);
    await isiPindah(u, "300000");
    await putuskanDiDialog(u, true);
    const d = screen.getByRole("dialog", { name: "Persetujuan" });
    expect(nonaktif(within(d).getByRole("button", { name: "Tutup" }))).toBe(true);
    fireEvent.keyDown(d, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).not.toBeNull();
    await lepas();
    await screen.findByText("Uang dipindah ke kas kantor");
    expect(log(a, "pindah_uang").filter((x) => (x.muatan as { persetujuan_id?: string }).persetujuan_id)).toHaveLength(1);
    await a.masuk("pemilik@contoh.test", "sandi123");
    expect((await a.saldoKasKantor(CV)).saldo).toBe(300_000);
  });
});

describe("a PIN call that does not answer", () => {
  it("is given up after the limit: the dialog closes on Tutup, and the late answer records nothing", async () => {
    const u = userEvent.setup();
    const a = await siap("kasir@contoh.test");
    await bukaKas(a);
    pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0, batasTry: 1_000 };
    const lepas = tahanPin(a);
    await isiPindah(u, "300000");
    await putuskanDiDialog(u, true);
    const d = screen.getByRole("dialog", { name: "Persetujuan" });
    expect(within(d).getByText("Menunggu jawaban…")).toBeTruthy();
    await within(d).findByText("Tidak ada koneksi", undefined, { timeout: 4_000 });
    const tutup = within(d).getByRole("button", { name: "Tutup" });
    expect(nonaktif(tutup)).toBe(false);
    await lepas();
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).not.toBeNull();
    await u.click(tutup);
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    expect(log(a, "pindah_uang").filter((x) => (x.muatan as { persetujuan_id?: string }).persetujuan_id)).toHaveLength(0);
    await a.masuk("pemilik@contoh.test", "sandi123");
    expect((await a.saldoKasKantor(CV)).saldo).toBe(0);
  });
});
