// [rev 3.54] (PLAN.md R2g, findings 45, 54, 55, 56) The page "Proyek & Komisi" when answers land late or get lost: a payment from "Saldo" or
// "Belum dibayar" is told once wherever its dialog and tab are by then, a refusal too, a locked dialog says why; a late answer closes no other
// dialog; switching a project on and off never replays an old answer. Every name and number is invented.
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GalatTransport } from "../src/data/adapter.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { CV } from "./bantu.ts";
import { ANDI, FEB, log, type M, pasang, proyekDi, PROYEK_NAMA, siap, tahanAksi, type U, UJANG } from "./tukang-bantu.tsx";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); pengaturanKirim.opsi = { jeda: [0, 0, 0], acak: () => 0 }; });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); pengaturanKirim.opsi = {}; });
const jeda = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
function nota(id: number, penerima: string, komisi: number): M {
  return {
    id: `d0000000-0000-4000-8000-${String(id).padStart(12, "0")}`, nomor: `N-${id}`, tanggal: "2027-01-05", toko_id: CV, status: "aktif", pelanggan_id: "00000000-0000-4000-8000-000000000001",
    pembeli: { nama: "Pembeli Contoh" }, total: 1_000_000, proyek_id: null, baris: [], pembayaran: [], jenis_nota: "eceran", komisi: { penerima_id: penerima, jumlah: komisi }, kasir_uid: "uid-kasir-1", kasir_nama: "Sari Kasir",
  };
}
const tab = (u: U, nama: string) => u.click(screen.getByRole("tab", { name: nama }));
const baris = (nama: string) => within(screen.getAllByRole("cell", { name: nama })[0]!.closest("tr")!);
const DIBAYAR = "Komisi Pak Andi Tukang dibayar: Rp 19.500 diterima tukang, dari laci.";

describe.each([
  { siapa: "the owner's Saldo", email: "pemilik@contoh.test", nama: "Saldo", tabel: "Saldo komisi per tukang" },
  { siapa: "the cashier's Belum dibayar", email: "kasir@contoh.test", nama: "Belum dibayar", tabel: "Belum dibayar" },
])("$siapa", ({ email, nama, tabel }) => {
  async function buka() {
    const u = userEvent.setup();
    const a = await siap(email);
    (a as unknown as { nota: M[] }).nota.push(nota(1, ANDI, 100_000), nota(2, UJANG, 50_000));
    Object.assign((a as unknown as { pelanggan: M[] }).pelanggan.find((p) => p.id === UJANG)!, { jenisIdentitas: "nik", nomorIdentitas: "3209876543210001" });
    pasang(a, "/komisi");
    await screen.findByRole("heading", { name: "Proyek & Komisi" });
    await tab(u, nama);
    await screen.findByRole("table", { name: tabel });
    return { u, a };
  }
  const dialog = (siapa = "Pak Andi Tukang") => screen.findByRole("dialog", { name: `Bayar komisi ${siapa}` });
  /** 20.000 for Pak Andi from the drawer, sent. */
  async function bayar(u: U, a: AdapterPalsu) {
    await u.click(baris("Pak Andi Tukang").getByRole("button", { name: "Bayar" }));
    const d = await dialog();
    const jumlah = within(d).getByLabelText("Jumlah (bruto)");
    await u.clear(jumlah);
    await u.type(jumlah, "20000");
    await waitFor(() => expect((within(d).getByRole("button", { name: "Bayar" }) as HTMLButtonElement).disabled).toBe(false));
    const n = log(a, "bayar_komisi").length;
    await u.click(within(d).getByRole("button", { name: "Bayar" }));
    await waitFor(() => expect(log(a, "bayar_komisi").length).toBeGreaterThan(n));
    return d;
  }
  const bayaran = (a: AdapterPalsu) => a.komisi.daftarBayar(CV);

  it("45: the ok lands after the tab was left: told once when the tab opens again", async () => {
    const { u, a } = await buka();
    const { lepas } = tahanAksi(a, "bayar_komisi");
    const d = await bayar(u, a);
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    await tab(u, "Proyek");
    lepas();
    await jeda(40);
    await tab(u, nama);
    expect(await screen.findByText(DIBAYAR)).toBeTruthy();
    await screen.findByRole("table", { name: tabel });
    await tab(u, "Proyek");
    await tab(u, nama);
    await screen.findByRole("table", { name: tabel });
    expect(screen.queryByText(DIBAYAR)).toBeNull();
    expect(bayaran(a)).toHaveLength(1);
  });

  it("45: the tab is open again before the ok lands: told then, and nothing is offered as uncertain", async () => {
    const { u, a } = await buka();
    const { lepas } = tahanAksi(a, "bayar_komisi");
    const d = await bayar(u, a);
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    await tab(u, "Proyek");
    await tab(u, nama);
    await screen.findByRole("table", { name: tabel });
    lepas();
    expect(await screen.findByText(DIBAYAR)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Pastikan pembayaran" })).toBeNull());
    await u.click(baris("Pak Andi Tukang").getByRole("button", { name: "Bayar" }));
    const d2 = await dialog();
    expect((within(d2).getByLabelText("Jumlah (bruto)") as HTMLInputElement).disabled).toBe(false);
    expect(bayaran(a)).toHaveLength(1);
  });

  it("55: the late ok of one tukang does not close the dialog of another; it is told", async () => {
    const { u, a } = await buka();
    const { lepas } = tahanAksi(a, "bayar_komisi");
    const d = await bayar(u, a);
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    await u.click(baris("Bang Ujang Tukang").getByRole("button", { name: "Bayar" }));
    const d2 = await dialog("Bang Ujang Tukang");
    await u.type(within(d2).getByLabelText("Catatan"), "Termin");
    lepas();
    expect(await screen.findByText(DIBAYAR)).toBeTruthy();
    expect((within(await dialog("Bang Ujang Tukang")).getByLabelText("Catatan") as HTMLInputElement).value).toBe("Termin");
  });

  it("46: the dialog opened again while the payment is on its way is locked with what was sent, says so, and closes at the ok", async () => {
    const { u, a } = await buka();
    const { lepas } = tahanAksi(a, "bayar_komisi");
    const d = await bayar(u, a);
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    await u.click(baris("Pak Andi Tukang").getByRole("button", { name: "Bayar" }));
    const d2 = await dialog();
    const jumlah = within(d2).getByLabelText("Jumlah (bruto)") as HTMLInputElement;
    expect([jumlah.disabled, jumlah.value]).toEqual([true, "20.000"]);
    expect(within(d2).getByText("Pembayaran ini masih dikirim. Tunggu sebentar.")).toBeTruthy();
    expect((within(d2).getByRole("button", { name: "Bayar" }) as HTMLButtonElement).disabled).toBe(true);
    lepas();
    expect(await screen.findByText(DIBAYAR)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(bayaran(a)).toHaveLength(1);
  });

  it.each([false, true])("56: a refusal that lands after the dialog was closed is told (tab left too: %s)", async (tinggal) => {
    const { u, a } = await buka();
    for (const s of (a as unknown as { sesi: { tanggal: string }[] }).sesi) s.tanggal = "2027-02-01";   // the drawer turns out to be of yesterday
    const { lepas } = tahanAksi(a, "bayar_komisi");
    // the drawer read said open: only the database knows better
    const asli = a.sesiKasAktif.bind(a);
    vi.spyOn(a, "sesiKasAktif").mockImplementation(async (t) => { const s = await asli(t); return (s.sesi ? { ...s, sesi: { ...s.sesi, tanggal: "2027-02-02" } } : s) as typeof s; });
    const d = await bayar(u, a);
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    if (tinggal) await tab(u, "Proyek");
    lepas();
    await jeda(40);
    if (tinggal) await tab(u, nama);
    const t = await screen.findByText(/^Pembayaran untuk Pak Andi Tukang ditolak, jadi belum dibayar: ./);
    expect(t).toBeTruthy();
    expect(bayaran(a)).toHaveLength(0);
    // a refusal wrote nothing: he can be paid anew
    await screen.findByRole("table", { name: tabel });
    await u.click(baris("Pak Andi Tukang").getByRole("button", { name: "Bayar" }));
    expect((within(await dialog()).getByLabelText("Jumlah (bruto)") as HTMLInputElement).disabled).toBe(false);
  });

  it("56: a locked dialog opened again says why it is locked", async () => {
    const { u, a } = await buka();
    const asli = a.aksiSekali.bind(a);
    const spy = vi.spyOn(a, "aksiSekali").mockImplementation(async (...x) => { await asli(...x); throw new GalatTransport("putus", "unavailable", null); });
    const d = await bayar(u, a);
    await within(d).findByText(/Belum pasti apakah pembayaran sudah tercatat/);
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    await u.click(baris("Pak Andi Tukang").getByRole("button", { name: /^(Bayar|Pastikan pembayaran)$/ }));
    const d2 = await dialog();
    expect(within(d2).getByText(/Belum pasti apakah pembayaran sudah tercatat/)).toBeTruthy();
    spy.mockImplementation(asli);
    await waitFor(() => expect((within(d2).getByRole("button", { name: "Bayar" }) as HTMLButtonElement).disabled).toBe(false));
    await u.click(within(d2).getByRole("button", { name: "Bayar" }));
    // the first try had arrived: it is told as recorded then, not as paid now
    expect(await screen.findByText("Pembayaran Pak Andi Tukang tadi sudah tercatat: Rp 19.500 diterima tukang, dari laci.")).toBeTruthy();
    expect(new Set(log(a, "bayar_komisi").map((l) => JSON.stringify([l.kunci, l.muatan]))).size).toBe(1);
    expect(bayaran(a)).toHaveLength(1);
  });
});

describe("the tab Proyek", () => {
  async function buka() {
    const u = userEvent.setup();
    const a = await siap();
    return { u, a };
  }
  async function isi(u: U, namaProyek: string) {
    await u.click(await screen.findByRole("button", { name: "Proyek baru" }));
    const d = await screen.findByRole("dialog", { name: "Proyek baru" });
    await u.type(within(d).getByLabelText("Nama proyek"), namaProyek);
    return d;
  }

  it("55: the late answer of a closed form does not close the next one; the project is in the list", async () => {
    const { u, a } = await buka();
    pasang(a, "/komisi");
    const { lepas } = tahanAksi(a, "simpan_proyek");
    const d = await isi(u, "Satu Contoh");
    await u.type(within(d).getByLabelText("Tukang"), "Pak Andi");
    await u.click(await within(d).findByRole("button", { name: /Pak Andi/ }));
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(log(a, "simpan_proyek")).toHaveLength(1));
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    await jeda(250);
    await isi(u, "Dua Contoh");
    lepas();
    await screen.findByRole("cell", { name: "Satu Contoh" });
    expect((within(screen.getByRole("dialog", { name: "Proyek baru" })).getByLabelText("Nama proyek") as HTMLInputElement).value).toBe("Dua Contoh");
  });

  it("54: Nonaktifkan with a lost answer, Aktifkan, Nonaktifkan again: the last press is a change of its own", async () => {
    const { u, a } = await buka();
    const id = await proyekDi(a);
    pasang(a, "/komisi");
    await u.click(await screen.findByLabelText("Tampilkan yang nonaktif"));
    const status = async (s: string) => { await waitFor(async () => expect(baris(PROYEK_NAMA).getByRole("cell", { name: s })).toBeTruthy()); };
    await screen.findByRole("cell", { name: PROYEK_NAMA });
    const asli = a.aksiSekali.bind(a);
    const spy = vi.spyOn(a, "aksiSekali").mockImplementation(async (...x) => { await asli(...x); throw new GalatTransport("putus", "unavailable", null); });
    await u.click(baris(PROYEK_NAMA).getByRole("button", { name: "Nonaktifkan" }));
    await screen.findByText(/Tidak ada koneksi/);
    // the list, read again, shows it did arrive; then the same with Aktifkan
    await u.type(screen.getByLabelText("Cari proyek atau tukang"), "rumah");
    await status("Nonaktif");
    await u.click(baris(PROYEK_NAMA).getByRole("button", { name: "Aktifkan" }));
    await screen.findByText(/Tidak ada koneksi/);
    await u.type(screen.getByLabelText("Cari proyek atau tukang"), " contoh");
    await status("Aktif");
    spy.mockImplementation(asli);
    await u.click(baris(PROYEK_NAMA).getByRole("button", { name: "Nonaktifkan" }));
    await status("Nonaktif");
    expect((await a.proyekById(CV, id))!.aktif).toBe(false);
  });

  it("54: pressed again after a lost answer that did not arrive, the same change keeps its key", async () => {
    const { u, a } = await buka();
    const id = await proyekDi(a);
    pasang(a, "/komisi");
    await screen.findByRole("cell", { name: PROYEK_NAMA });
    const asli = a.aksiSekali.bind(a);
    const spy = vi.spyOn(a, "aksiSekali").mockRejectedValue(new GalatTransport("putus", "unavailable", null));
    await u.click(baris(PROYEK_NAMA).getByRole("button", { name: "Nonaktifkan" }));
    await screen.findByText(/Tidak ada koneksi/);
    spy.mockImplementation(asli);
    await u.click(baris(PROYEK_NAMA).getByRole("button", { name: "Nonaktifkan" }));
    await waitFor(async () => expect((await a.proyekById(CV, id))!.aktif).toBe(false));
    expect(new Set(spy.mock.calls.filter((c) => c[0] === "simpan_proyek").map((c) => c[2])).size).toBe(1);
  });
});
