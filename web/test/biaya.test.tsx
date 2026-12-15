// [rev 3.49] (decisions 343-347) "Biaya" on the fake adapter: who may open it (the owner, the admin with and without admin_penuh, a cashier,
// the consultant), "Catat biaya" by the owner (no approval at any amount) and by the admin (at the free limit none; above it the owner's
// approval of kind 'biaya' first, then the same payload with its id; a rejected or expired approval records nothing), SALDO_KAS_KURANG,
// "Ubah kategori" (change and removal), the owner's "Batalkan biaya" (the admin has none), the tab "Kategori" (add, a name taken, switched off
// and no longer offered), the unknown-outcome resend, and the admin home's tiles and menu. Every name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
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
import { CV, SEKARANG } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  localStorage.setItem("pos:perangkat", "PC kasir");
  pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 };
  vi.useFakeTimers({ toFake: ["Date"], now: SEKARANG, shouldAdvanceTime: true });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); pengaturanKirim.opsi = {}; sessionStorage.clear(); });

/** The fake's clock, movable (an approval expires after 30 minutes). */
const jam = { t: SEKARANG };
async function siap(email: string, sebelum?: (a: AdapterPalsu) => void | Promise<void>): Promise<AdapterPalsu> {
  jam.t = SEKARANG;
  const a = new AdapterPalsu({ sekarang: () => jam.t });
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
const penuh = (a: AdapterPalsu) => a.aturAdminPenuh(CV, true);
const tautanMenu = () => within(document.querySelector(".app-sisi-menu") as HTMLElement).getAllByRole("link").map((l) => l.textContent);
const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
const nonaktif = (e: HTMLElement) => e.matches(":disabled");
const biayaDb = (a: AdapterPalsu) => a.biayaKantor(CV, "2026-12-01", "2026-12-31", 100, 0);

/** An action straight on the fake, as the signed-in user; it must succeed. */
async function aksi(a: AdapterPalsu, nama: string, muatan: Record<string, unknown>) {
  const j = await a.aksiSekali(nama, CV, kunciBaru(), muatan);
  expect(j.ok, JSON.stringify([nama, j.kode, j.rincian])).toBe(true);
  return j;
}
const modalKeKas = (a: AdapterPalsu, jumlah: number) =>
  aksi(a, "catat_uang_pemilik", { versi: 1, jenis: "setoran_modal", tempat: "kas", jumlah, catatan: "Modal kas kantor" });
const catatLangsung = async (a: AdapterPalsu, kategori: string, jumlah: number, tempat = "kas") =>
  ((await aksi(a, "catat_biaya", { versi: 1, tempat, kategori_biaya_id: kategori, jumlah, penerima: null, nomor_bukti: null, catatan: null })).data as { mutasi_uang: { id: string } }).mutasi_uang.id;

async function bukaBiaya(a: AdapterPalsu) {
  pasang(a, "/biaya");
  expect(await screen.findByRole("heading", { name: "Biaya" })).toBeTruthy();
  await waitFor(() => expect(nonaktif(screen.getByRole("button", { name: "Catat biaya" }))).toBe(false));
}
/** Fills "Catat biaya" and presses Simpan. */
async function isiBiaya(u: U, isi: { tempat?: string; kategori?: string; jumlah: string; penerima?: string; bukti?: string; catatan?: string }) {
  if (!screen.queryByRole("group", { name: "Catat biaya" })) await u.click(screen.getByRole("button", { name: "Catat biaya" }));
  const f = screen.getByRole("group", { name: "Catat biaya" });
  if (isi.tempat) await u.selectOptions(within(f).getByLabelText("Bayar dari"), isi.tempat);
  if (isi.kategori) await u.selectOptions(within(f).getByLabelText("Kategori"), isi.kategori);
  const j = within(f).getByLabelText("Jumlah");
  await u.clear(j);
  await u.type(j, isi.jumlah);
  if (isi.penerima) await u.type(within(f).getByLabelText("Penerima"), isi.penerima);
  if (isi.bukti) await u.type(within(f).getByLabelText("Nomor bukti"), isi.bukti);
  if (isi.catatan) await u.type(within(f).getByLabelText("Catatan"), isi.catatan);
  await u.click(within(f).getByRole("button", { name: "Simpan" }));
}
/** The owner's PIN in the approval dialog, then Setujui or Tolak. */
async function putuskanDiDialog(u: U, setuju: boolean) {
  const d = await screen.findByRole("dialog", { name: "Persetujuan" });
  expect((within(d).getByLabelText("Alasan") as HTMLInputElement).value).toBe("Biaya oleh admin");
  await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
  const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
  await waitFor(() => expect(within(pilih).getAllByRole("option").map((o) => o.textContent)).toEqual(["– pilih –", "Pemilik Contoh (Pemilik)"]));
  await u.selectOptions(pilih, "uid-pemilik-1");
  await u.type(within(d).getByLabelText("PIN penyetuju"), "222222");
  await u.click(within(d).getByRole("button", { name: setuju ? "Setujui" : "Tolak" }));
}

describe("who may open Biaya", () => {
  it("the owner: the menu items, the list, Catat biaya and the Kategori tab", async () => {
    const a = await siap("pemilik@contoh.test", (x) => { x.kantor.tambahKategori(CV, "Listrik Contoh"); });
    await bukaBiaya(a);
    expect(tautanMenu()).toEqual(expect.arrayContaining(["Kas kantor", "Biaya"]));
    expect(screen.getByRole("tab", { name: "Kategori" })).toBeTruthy();
    expect(await screen.findByText("Belum ada biaya bulan ini")).toBeTruthy();
  });

  it("the admin where admin_penuh is on: the menu items and the page", async () => {
    const a = await siap("admin@contoh.test", (x) => { x.kantor.tambahKategori(CV, "Listrik Contoh"); penuh(x); });
    await bukaBiaya(a);
    expect(tautanMenu()).toEqual(expect.arrayContaining(["Kas kantor", "Biaya"]));
  });

  it("the admin where admin_penuh is off: no menu item, the page refuses and reads nothing; the fake refuses the reads", async () => {
    const a = await siap("admin@contoh.test");
    const mata = [vi.spyOn(a, "biayaKantor"), vi.spyOn(a, "kategoriBiayaToko")];
    pasang(a, "/biaya");
    expect(await screen.findByText("Biaya hanya untuk pemilik (admin bila pemilik mengizinkan di pengaturan toko).")).toBeTruthy();
    expect(tautanMenu()).not.toContain("Biaya");
    await new Promise((r) => setTimeout(r, 30));
    for (const m of mata) expect(m).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    await expect(a.kategoriBiayaToko(CV)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
  });

  it("a cashier and the consultant: no menu item and the page refuses", async () => {
    for (const email of ["kasir@contoh.test", "konsultan@contoh.test"]) {
      const a = await siap(email);
      const v = pasang(a, "/biaya");
      expect(await screen.findByText("Biaya hanya untuk pemilik.")).toBeTruthy();
      expect(tautanMenu()).not.toContain("Biaya");
      expect(tautanMenu()).not.toContain("Kas kantor");
      await expect(a.biayaKantor(CV, "2026-12-01", "2026-12-31", 10, 0)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
      v.unmount();
    }
  });
});

describe("Catat biaya", () => {
  it("the owner: no approval at any amount; the row shows its place, category, payee and receipt; the payload is the form's", async () => {
    const u = userEvent.setup();
    let listrik = "";
    const a = await siap("pemilik@contoh.test", async (x) => { listrik = x.kantor.tambahKategori(CV, "Listrik Contoh"); await modalKeKas(x, 10_000_000); });
    await bukaBiaya(a);
    await isiBiaya(u, { kategori: listrik, jumlah: "5000000", penerima: "PLN Contoh", bukti: "BK-001", catatan: "Tagihan Desember" });
    expect(await screen.findByText("Biaya dicatat")).toBeTruthy();
    expect(log(a, "minta_persetujuan")).toHaveLength(0);
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    expect(log(a, "catat_biaya").map((x) => x.muatan)).toEqual([
      { versi: 1, tempat: "kas", kategori_biaya_id: listrik, jumlah: 5_000_000, penerima: "PLN Contoh", nomor_bukti: "BK-001", catatan: "Tagihan Desember" },
    ]);
    const baris = await screen.findByTestId(/^biaya-/);
    expect(within(baris).getByText("Kas kantor")).toBeTruthy();
    expect(within(baris).getByText("Listrik Contoh")).toBeTruthy();
    expect(within(baris).getByText("PLN Contoh")).toBeTruthy();
    expect(within(baris).getByText("BK-001")).toBeTruthy();
    expect(screen.getByTestId("total-biaya").textContent).toBe("Rp 5.000.000");
    expect((await a.saldoKasKantor(CV)).saldo).toBe(5_000_000);
  });

  it("only the active categories are offered, and Rekening is a place", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", (x) => { x.kantor.tambahKategori(CV, "Air Contoh"); x.kantor.tambahKategori(CV, "Lama Contoh", false); });
    await bukaBiaya(a);
    await u.click(screen.getByRole("button", { name: "Catat biaya" }));
    const f = screen.getByRole("group", { name: "Catat biaya" });
    expect(within(within(f).getByLabelText("Kategori")).getAllByRole("option").map((o) => o.textContent)).toEqual(["– pilih –", "Air Contoh"]);
    expect(within(within(f).getByLabelText("Bayar dari")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Kas kantor", "Rekening"]);
    await isiBiaya(u, { tempat: "rekening", jumlah: "75000" });
    expect(await screen.findByText("Biaya dicatat")).toBeTruthy();
    expect((await biayaDb(a))[0]).toMatchObject({ tempat: "rekening", jumlah: 75_000, kategoriBiaya: "Air Contoh" });
  });

  it("SALDO_KAS_KURANG: shown with its text, nothing recorded, the form stays open", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", async (x) => { x.kantor.tambahKategori(CV, "Listrik Contoh"); await modalKeKas(x, 20_000); });
    await bukaBiaya(a);
    await isiBiaya(u, { jumlah: "50000" });
    expect(await screen.findByText("Saldo kas kantor tidak cukup")).toBeTruthy();
    expect(await biayaDb(a)).toHaveLength(0);
    expect(nonaktif(within(screen.getByRole("group", { name: "Catat biaya" })).getByLabelText("Jumlah"))).toBe(false);
  });

  it("the admin at the free limit: no approval", async () => {
    const u = userEvent.setup();
    const a = await siap("admin@contoh.test", async (x) => { x.kantor.tambahKategori(CV, "Solar Contoh"); await modalKeKas(x, 1_000_000); penuh(x); });
    await bukaBiaya(a);
    await isiBiaya(u, { jumlah: "200000" });
    expect(await screen.findByText("Biaya dicatat")).toBeTruthy();
    expect(log(a, "minta_persetujuan")).toHaveLength(0);
    expect(await biayaDb(a)).toHaveLength(1);
  });

  it("the admin above the free limit: the owner's approval first, then the same payload with its id, recorded once under one key", async () => {
    const u = userEvent.setup();
    const a = await siap("admin@contoh.test", async (x) => { x.kantor.tambahKategori(CV, "Solar Contoh"); await modalKeKas(x, 1_000_000); penuh(x); });
    await bukaBiaya(a);
    await isiBiaya(u, { jumlah: "200001", penerima: "SPBU Contoh" });
    expect(await screen.findByRole("dialog", { name: "Persetujuan" })).toBeTruthy();
    expect(screen.getByText("Perlu persetujuan: Biaya (oleh admin)")).toBeTruthy();
    // the owner typing the PIN here sees every bound field the form filled, the payee included
    expect(screen.getByRole("dialog", { name: "Persetujuan" }).textContent).toContain("Penerima SPBU Contoh");
    expect(await biayaDb(a)).toHaveLength(0);
    expect(screen.queryByRole("alert")).toBeNull();
    await putuskanDiDialog(u, true);
    expect(await screen.findByText("Biaya dicatat")).toBeTruthy();
    const minta = log(a, "minta_persetujuan").map((x) => x.muatan);
    expect(minta).toHaveLength(1);
    expect(minta[0]!.jenis_aksi).toBe("biaya");
    const kirim = log(a, "catat_biaya");
    expect(kirim).toHaveLength(2);
    const { versi: _v, persetujuan_id: pid, ...sisa } = kirim[1]!.muatan;
    expect(pid).toBeTruthy();
    expect(sisa).toEqual(minta[0]!.rincian);
    expect(kirim[0]!.muatan.persetujuan_id).toBeUndefined();
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect(await biayaDb(a)).toMatchObject([{ jumlah: 200_001, penerima: "SPBU Contoh", persetujuanId: pid }]);
  });

  it("the admin above the limit: a rejected approval records nothing and the next Simpan asks again", async () => {
    const u = userEvent.setup();
    const a = await siap("admin@contoh.test", async (x) => { x.kantor.tambahKategori(CV, "Solar Contoh"); await modalKeKas(x, 1_000_000); penuh(x); });
    await bukaBiaya(a);
    await isiBiaya(u, { jumlah: "300000" });
    await putuskanDiDialog(u, false);
    const d = screen.getByRole("dialog", { name: "Persetujuan" });
    expect(await within(d).findByText("Permintaan ditolak")).toBeTruthy();
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    expect(await biayaDb(a)).toHaveLength(0);
    await u.click(within(screen.getByRole("group", { name: "Catat biaya" })).getByRole("button", { name: "Simpan" }));
    expect(await screen.findByRole("dialog", { name: "Persetujuan" })).toBeTruthy();
  });

  it("the admin above the limit: an approval expired before its use is refused in words and records nothing", async () => {
    const u = userEvent.setup();
    const a = await siap("admin@contoh.test", async (x) => { x.kantor.tambahKategori(CV, "Solar Contoh"); await modalKeKas(x, 1_000_000); penuh(x); });
    const asli = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      // the approved send lands 31 minutes after the request
      if (ak === "catat_biaya" && (muatan as Record<string, unknown>).persetujuan_id) jam.t = new Date(SEKARANG.getTime() + 31 * 60_000);
      return asli(ak, toko, kunci, muatan);
    });
    await bukaBiaya(a);
    await isiBiaya(u, { jumlah: "300000" });
    await putuskanDiDialog(u, true);
    expect(await screen.findByText("Permintaan persetujuan sudah kedaluwarsa")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    expect(await biayaDb(a)).toHaveLength(0);
  });

  it("an unknown outcome freezes the form; Kirim ulang sends the same key and payload and it is recorded once", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", async (x) => { x.kantor.tambahKategori(CV, "Listrik Contoh"); await modalKeKas(x, 1_000_000); });
    const asli = a.aksiSekali.bind(a);
    const k = { putus: true };
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "catat_biaya" || !k.putus) return asli(ak, toko, kunci, muatan);
      await asli(ak, toko, kunci, muatan);
      throw new GalatTransport("Failed to fetch");
    });
    await bukaBiaya(a);
    await isiBiaya(u, { jumlah: "45000" });
    expect(await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 })).toBeTruthy();
    expect(nonaktif(within(screen.getByRole("group", { name: "Catat biaya" })).getByLabelText("Jumlah"))).toBe(true);
    expect(nonaktif(screen.getByRole("combobox", { name: "Toko" }))).toBe(true);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText("Biaya dicatat")).toBeTruthy();
    const kirim = log(a, "catat_biaya");
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect(new Set(kirim.map((x) => JSON.stringify(x.muatan))).size).toBe(1);
    expect(await biayaDb(a)).toHaveLength(1);
    expect(nonaktif(screen.getByRole("combobox", { name: "Toko" }))).toBe(false);
  });
});

describe("Ubah kategori and Batalkan biaya", () => {
  it("changes a row's category, then removes it: Tanpa kategori", async () => {
    const u = userEvent.setup();
    let air = "";
    const a = await siap("pemilik@contoh.test", async (x) => {
      const l = x.kantor.tambahKategori(CV, "Listrik Contoh");
      air = x.kantor.tambahKategori(CV, "Air Contoh");
      await modalKeKas(x, 100_000);
      await catatLangsung(x, l, 10_000);
    });
    await bukaBiaya(a);
    const kat = () => screen.getByTestId("kategori-biaya").textContent;
    await waitFor(() => expect(kat()).toBe("Listrik Contoh"));
    await u.click(screen.getByRole("button", { name: "Ubah kategori" }));
    const g = screen.getByRole("group", { name: "Ubah kategori" });
    await u.selectOptions(within(g).getByLabelText("Kategori baru"), air);
    await u.click(within(g).getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Kategori biaya diubah")).toBeTruthy();
    await waitFor(() => expect(kat()).toBe("Air Contoh"));
    await u.click(screen.getByRole("button", { name: "Ubah kategori" }));
    const g2 = screen.getByRole("group", { name: "Ubah kategori" });
    await u.selectOptions(within(g2).getByLabelText("Kategori baru"), "");
    await u.click(within(g2).getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(kat()).toBe("Tanpa kategori"));
    expect(log(a, "tandai_kategori_biaya").map((x) => x.muatan.kategori_biaya_id)).toEqual([air, null]);
  });

  it("a row whose category was switched off: the select shows Tanpa kategori and Simpan sends that (null), not the old id", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", async (x) => {
      const l = x.kantor.tambahKategori(CV, "Listrik Contoh");
      x.kantor.tambahKategori(CV, "Air Contoh");
      await modalKeKas(x, 100_000);
      await catatLangsung(x, l, 10_000);
      await aksi(x, "simpan_kategori_biaya", { versi: 1, kategori: { id: l, nama: "Listrik Contoh", aktif: false } });
    });
    await bukaBiaya(a);
    await waitFor(() => expect(screen.getByTestId("kategori-biaya").textContent).toBe("Listrik Contoh"));
    await u.click(screen.getByRole("button", { name: "Ubah kategori" }));
    const g = screen.getByRole("group", { name: "Ubah kategori" });
    expect((within(g).getByLabelText("Kategori baru") as HTMLSelectElement).value).toBe("");
    await u.click(within(g).getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Kategori biaya diubah")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("kategori-biaya").textContent).toBe("Tanpa kategori"));
    expect(log(a, "tandai_kategori_biaya").map((x) => x.muatan.kategori_biaya_id)).toEqual([null]);
  });

  it("the owner cancels with a reason: the expense is marked, the cancellation row is shown as one, the month nets to 0", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", async (x) => {
      const l = x.kantor.tambahKategori(CV, "Listrik Contoh");
      await modalKeKas(x, 100_000);
      await catatLangsung(x, l, 40_000);
    });
    await bukaBiaya(a);
    await u.click(await screen.findByRole("button", { name: "Batalkan biaya" }));
    const g = screen.getByRole("group", { name: "Batalkan biaya" });
    await u.click(within(g).getByRole("button", { name: "Batalkan biaya" }));
    expect(await screen.findByText("Alasan wajib diisi")).toBeTruthy();
    expect(log(a, "batalkan_biaya")).toHaveLength(0);
    await u.type(within(g).getByLabelText("Alasan"), "Salah catat");
    await u.click(within(g).getByRole("button", { name: "Batalkan biaya" }));
    expect(await screen.findByText("Biaya dibatalkan")).toBeTruthy();
    await waitFor(() => expect(screen.getAllByTestId(/^biaya-/)).toHaveLength(2));
    expect(screen.getByText(/^Dibatalkan/)).toBeTruthy();
    expect(screen.getByText("Pembatalan biaya")).toBeTruthy();
    expect(screen.getByTestId("total-biaya").textContent).toBe("Rp 0");
    expect(screen.queryByRole("button", { name: "Batalkan biaya" })).toBeNull();
    // the cancellation follows the original's category and has no category change of its own
    expect(screen.getAllByTestId("kategori-biaya").map((x) => x.textContent)).toEqual(["Listrik Contoh", "Listrik Contoh"]);
    expect(screen.getAllByRole("button", { name: "Ubah kategori" })).toHaveLength(1);
    expect((await a.saldoKasKantor(CV)).saldo).toBe(100_000);
  });

  it("the admin has no Batalkan biaya, and the fake refuses its batalkan_biaya", async () => {
    let id = "";
    const a = await siap("admin@contoh.test", async (x) => {
      const l = x.kantor.tambahKategori(CV, "Listrik Contoh");
      await modalKeKas(x, 100_000);
      id = await catatLangsung(x, l, 40_000);
      penuh(x);
    });
    await bukaBiaya(a);
    expect(await screen.findByRole("button", { name: "Ubah kategori" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Batalkan biaya" })).toBeNull();
    const j = await a.aksiSekali("batalkan_biaya", CV, kunciBaru(), { versi: 1, mutasi_uang_id: id, alasan: "Coba" });
    expect(j).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
  });
});

// [rev 3.49] the owner sees what an admin's expense request is before approving it
describe("the owner's approval list shows an expense's rincian", () => {
  it("Bayar dari, the category's name, Penerima, Nomor bukti and Catatan", async () => {
    let l = "";
    const a = await siap("admin@contoh.test", (x) => { l = x.kantor.tambahKategori(CV, "Listrik Contoh"); penuh(x); });
    await aksi(a, "minta_persetujuan", { versi: 1, jenis_aksi: "biaya", nota_id: null, alasan: "Biaya oleh admin", rincian: {
      tempat: "rekening", kategori_biaya_id: l, jumlah: 5_000_000, penerima: "Penerima Contoh", nomor_bukti: "BK-1", catatan: "Catatan Contoh" } });
    await a.masuk("pemilik@contoh.test", "sandi123");
    pasang(a, "/persetujuan");
    expect(await screen.findByText("Biaya (oleh admin)")).toBeTruthy();
    const li = () => within(screen.getByRole("list", { name: "Permintaan persetujuan" })).getAllByRole("listitem")[0]!.textContent;
    await waitFor(() => expect(li()).toContain("Kategori Listrik Contoh"));
    expect(li()).toContain("Bayar dari Rekening");
    expect(li()).toContain("Penerima Contoh");
    expect(li()).toContain("Nomor bukti BK-1");
    expect(li()).toContain("Catatan Contoh");
  });

  it("a failed category read is asked again on Muat ulang", async () => {
    const u = userEvent.setup();
    let l = "";
    const a = await siap("admin@contoh.test", (x) => { l = x.kantor.tambahKategori(CV, "Listrik Contoh"); penuh(x); });
    await aksi(a, "minta_persetujuan", { versi: 1, jenis_aksi: "biaya", nota_id: null, alasan: "Biaya oleh admin", rincian: {
      tempat: "kas", kategori_biaya_id: l, jumlah: 600_000, penerima: null, nomor_bukti: null, catatan: null } });
    await a.masuk("pemilik@contoh.test", "sandi123");
    const asli = a.kategoriBiayaToko.bind(a);
    const baca = vi.spyOn(a, "kategoriBiayaToko").mockRejectedValueOnce(new Error("putus")).mockImplementation(asli);
    pasang(a, "/persetujuan");
    const li = () => within(screen.getByRole("list", { name: "Permintaan persetujuan" })).getAllByRole("listitem")[0]!.textContent;
    await waitFor(() => expect(li()).toContain(`Kategori ${l}`));
    await u.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(() => expect(li()).toContain("Kategori Listrik Contoh"));
    expect(baca).toHaveBeenCalledTimes(2);
  });
});

describe("the tab Kategori", () => {
  it("adds a category, refuses a name taken, switches one off: it is no longer offered in Catat biaya", async () => {
    const u = userEvent.setup();
    const a = await siap("admin@contoh.test", (x) => { x.kantor.tambahKategori(CV, "Listrik Contoh"); penuh(x); });
    await bukaBiaya(a);
    await u.click(screen.getByRole("tab", { name: "Kategori" }));
    await u.click(await screen.findByRole("button", { name: "Tambah kategori" }));
    let f = screen.getByRole("group", { name: "Tambah kategori" });
    await u.type(within(f).getByLabelText("Nama"), "Internet Contoh");
    await u.click(within(f).getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Kategori disimpan")).toBeTruthy();
    const tabel = await screen.findByRole("table", { name: "Daftar kategori" });
    await waitFor(() => expect(within(tabel).getByText("Internet Contoh")).toBeTruthy());
    expect(log(a, "simpan_kategori_biaya").at(-1)!.muatan).toEqual({ versi: 1, kategori: { nama: "Internet Contoh", aktif: true } });
    // a name taken (case and spaces ignored)
    await u.click(screen.getByRole("button", { name: "Tambah kategori" }));
    f = screen.getByRole("group", { name: "Tambah kategori" });
    await u.type(within(f).getByLabelText("Nama"), " listrik contoh ");
    await u.click(within(f).getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Nama kategori sudah dipakai")).toBeTruthy();
    await u.click(within(f).getByRole("button", { name: "Batal" }));
    // switch Listrik off
    await u.click(screen.getByRole("button", { name: "Ubah Listrik Contoh" }));
    const g = screen.getByRole("group", { name: "Ubah kategori biaya" });
    await u.click(within(g).getByLabelText("Aktif"));
    await u.click(within(g).getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Kategori disimpan")).toBeTruthy();
    const baris = (await a.kategoriBiayaToko(CV)).find((k) => k.nama === "Listrik Contoh")!;
    expect(baris.aktif).toBe(false);
    await waitFor(() => expect(within(screen.getByTestId(`kategori-${baris.id}`)).getByText("Tidak")).toBeTruthy());
    await u.click(screen.getByRole("tab", { name: "Biaya" }));
    await u.click(screen.getByRole("button", { name: "Catat biaya" }));
    const c = screen.getByRole("group", { name: "Catat biaya" });
    expect(within(within(c).getByLabelText("Kategori")).getAllByRole("option").map((o) => o.textContent)).toEqual(["– pilih –", "Internet Contoh"]);
  });
});

describe("the admin home", () => {
  it("where admin_penuh is on: the tiles Saldo kas kantor and Biaya bulan ini (a cancellation as a minus), each a link", async () => {
    const a = await siap("admin@contoh.test", async (x) => {
      const l = x.kantor.tambahKategori(CV, "Listrik Contoh");
      await modalKeKas(x, 500_000);
      await catatLangsung(x, l, 40_000);
      const id = await catatLangsung(x, l, 15_000);
      await aksi(x, "batalkan_biaya", { versi: 1, mutasi_uang_id: id, alasan: "Salah catat" });
      await catatLangsung(x, l, 25_000, "rekening");
      penuh(x);
    });
    pasang(a, "/admin");
    expect(await screen.findByRole("heading", { name: "Beranda admin" })).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("ubin-saldo-kas-kantor").textContent).toBe("Rp 460.000"));
    await waitFor(() => expect(screen.getByTestId("ubin-biaya-bulan-ini").textContent).toBe("Rp 65.000"));
    const ubin = within(screen.getByRole("list", { name: "Kas kantor dan biaya" }));
    expect(ubin.getAllByRole("link").map((l) => [l.getAttribute("href"), l.textContent?.startsWith("Saldo kas kantor") || l.textContent?.startsWith("Biaya bulan ini")]))
      .toEqual([["/kas-kantor", true], ["/biaya", true]]);
  });

  it("where admin_penuh is off: no tiles, no read", async () => {
    const a = await siap("admin@contoh.test");
    const mata = [vi.spyOn(a, "saldoKasKantor"), vi.spyOn(a, "biayaKantor")];
    pasang(a, "/admin");
    expect(await screen.findByText("Di toko ini admin hanya mengurus gaji (menyusul).")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Kas kantor dan biaya" })).toBeNull();
    await new Promise((r) => setTimeout(r, 30));
    for (const m of mata) expect(m).not.toHaveBeenCalled();
  });
});
