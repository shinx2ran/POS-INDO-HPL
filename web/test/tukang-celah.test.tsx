// [rev 3.54] (review of 22 Dec 2026) The gaps the independent reviewers found in the till's "Tukang" and in paying him: a barcode scan that opened the
// amount again, a read that never answers, a page frozen behind a hidden dialog, the next cashier in the same tab, a payment made twice through two
// screens, and messages that no longer were true. Every name and number is invented.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useNavigate } from "react-router";
import { potongKomisi } from "@pos/hitung";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, tahanDengan } from "./bantu.ts";
import { ANDI, FEB, hpl, keranjang, log, type M, orang, panel, pilihTukang, proses, proyekDi, pilihProyek, RAHASIA, siap, tahanAksi, tanpaNik, type U } from "./tukang-bantu.tsx";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); pengaturanKirim.opsi = { jeda: [0, 0, 0], acak: () => 0 }; });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); pengaturanKirim.opsi = {}; sessionStorage.clear(); });

/** Goes to an address as the browser's Back and Forward do, without a button of the app. */
let ke: (alamat: string) => void = () => {};
function Kendali() { ke = useNavigate(); return null; }
const pasang = (a: AdapterPalsu) => render(
  <MemoryRouter initialEntries={["/kasir"]}>
    <Kendali />
    <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
  </MemoryRouter>,
);
const tombol = (nama: string) => screen.getByRole("button", { name: nama }) as HTMLButtonElement;
const jeda = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
/** What a barcode scanner does: the code and Enter, to whatever has the focus. */
const pindai = async (u: U) => { await u.keyboard("HPL-0001{Enter}"); await jeda(250); };
const qty = () => (screen.getByLabelText("Qty baris 1") as HTMLInputElement).value;
const menu = async (u: U, nama: string) => { await u.click(await screen.findByRole("link", { name: nama })); };
const tab = async (u: U) => { await menu(u, "Proyek & Komisi"); await u.click(await screen.findByRole("tab", { name: "Belum dibayar" })); };
const bayaran = (a: AdapterPalsu) => a.komisi.daftarBayar(CV);
const isiNota = (a: AdapterPalsu) => (a as unknown as { nota: M[] }).nota;
const nota = (id: number, komisi: number): M => ({
  id: `d0000000-0000-4000-8000-${String(id).padStart(12, "0")}`, nomor: `N-${id}`, tanggal: "2027-02-01", toko_id: CV, status: "aktif", pelanggan_id: "00000000-0000-4000-8000-000000000001",
  pembeli: { nama: "Pembeli Contoh" }, total: 1_000_000, proyek_id: null, baris: [], pembayaran: [], jenis_nota: "eceran", komisi: { penerima_id: ANDI, jumlah: komisi }, kasir_uid: "uid-kasir-1", kasir_nama: "Sari Kasir",
});
const barisAndi = async () => within(await screen.findByRole("table", { name: "Belum dibayar" })).getAllByRole("row").find((r) => r.textContent!.includes("Pak Andi"))!;
const gantiPengguna = async (a: AdapterPalsu, email: string) => {
  await act(async () => { await a.keluar(); });
  await screen.findByLabelText("Email");
  await act(async () => { await a.masuk(email, "sandi123"); });
};
async function jual(u: U, a: AdapterPalsu) {
  pasang(a);
  await hpl(u);
  await pilihTukang(u);
  await proses(u);
  const p = await panel();
  await u.click(within(p).getByRole("button", { name: "Buka" }));
  return p;
}
/** From the tab "Belum dibayar": his dialog, the amount, Bayar. */
async function bayarDariDaftar(u: U, jumlah?: string) {
  await u.click(within(await barisAndi()).getByRole("button", { name: "Bayar" }));
  const d = await screen.findByRole("dialog", { name: "Bayar komisi Pak Andi Tukang" });
  if (jumlah) { const x = within(d).getByLabelText("Jumlah (bruto)"); await u.clear(x); await u.type(x, jumlah); }
  await waitFor(() => expect((within(d).getByRole("button", { name: "Bayar" }) as HTMLButtonElement).disabled).toBe(false));
  await u.click(within(d).getByRole("button", { name: "Bayar" }));
  return d;
}
const hilang = (a: AdapterPalsu, aksi: string) => {
  const asli = a.aksiSekali.bind(a);
  const s = vi.spyOn(a, "aksiSekali").mockImplementation(async (...x) => { const j = await asli(...x); if (x[0] === aksi) throw new GalatTransport("putus", "unavailable", null); return j; });
  return () => { s.mockImplementation(asli); };
};

describe("a barcode scan goes to the item search, never to a button about the tukang", () => {
  it("after Lihat, after Sembunyikan and after ✕ the next scan adds the item, and the amount stays hidden", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await pilihTukang(u);
    await u.click(tombol("Lihat"));
    await screen.findByTestId("komisi-hitung");
    await pindai(u);
    expect(qty()).toBe("2");
    await u.click(tombol("Sembunyikan"));
    await pindai(u);
    expect(qty()).toBe("3");
    expect(keranjang().textContent).not.toMatch(/komisi/i);
    await u.click(tombol("Tanpa tukang"));
    await pindai(u);
    expect(qty()).toBe("4");
  });

  it("on the panel after the sale a scan after Sembunyikan does not open it again", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const p = await jual(u, a);
    await u.click(within(p).getByRole("button", { name: "Sembunyikan" }));
    await pindai(u);
    expect(screen.queryByText(/6\.306|6\.148/)).toBeNull();
    expect(bayaran(a)).toHaveLength(0);
  });

  it("a tukang chosen after a refused one is not shown with his amount, although Lihat was on", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await pilihTukang(u);
    await u.click(tombol("Lihat"));
    orang(a, ANDI).aktif = false;
    await proses(u);
    await u.click(within(await screen.findByTestId("tukang-dilepas")).getByRole("button", { name: "Tanpa tukang" }));
    orang(a, ANDI).aktif = true;
    await pilihTukang(u);
    await jeda(50);
    expect(keranjang().textContent).not.toMatch(RAHASIA);
  });
});

describe("a read that never answers does not block the till", () => {
  it("a held cart's project: after the time limit it is said, with a way on", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await proyekDi(a);
    const layar = pasang(a);
    await hpl(u);
    await pilihProyek(u);
    await tahanDengan(u, "Bu Contoh");
    await waitFor(() => expect(screen.queryByTestId("baris-keranjang")).toBeNull());
    vi.spyOn(a, "proyekById").mockImplementation(() => new Promise(() => {}));
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: FEB, shouldAdvanceTime: true });
    const u2 = userEvent.setup({ advanceTimers: (ms) => { vi.advanceTimersByTime(ms); } });
    await u2.click(screen.getByRole("button", { name: /^Ditahan/ }));
    await u2.click(await within(await screen.findByRole("dialog", { name: "Nota ditahan" })).findByRole("button", { name: "Lanjutkan" }));
    await screen.findByText("Memuat proyek dan tukang…");
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
    expect(screen.getByRole("button", { name: "Tanpa proyek dan tukang" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Coba lagi" })).toBeTruthy();
    layar.unmount();   // before the real timers come back
  });

  it("the device clock a day ahead and back: the tax facts of today are read again and the sale goes through", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await pilihTukang(u);
    await jeda(50);
    vi.setSystemTime(new Date(FEB.getTime() + 86_400_000));
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    await jeda(50);
    vi.setSystemTime(FEB);
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    await jeda(50);
    await proses(u);
    await screen.findByTestId("kertas-nota");
    expect(log(a, "simpan_nota")).toHaveLength(1);
  });
});

it("a picker left open behind another page does not freeze that page; back on the till it is a dialog again", async () => {
  const u = userEvent.setup();
  const a = await siap();
  pasang(a);
  await hpl(u);
  await u.click(tombol("Tukang"));
  await screen.findByRole("dialog", { name: "Pilih tukang" });
  await menu(u, "Riwayat");
  const main = await screen.findByRole("heading", { name: "Riwayat" });
  await waitFor(() => expect(main.closest("[inert]")).toBeNull());
  await menu(u, "Kasir");
  const cari = await screen.findByRole("textbox", { name: "Cari barang", hidden: true });
  await waitFor(() => expect(cari.closest("[inert]")).not.toBeNull());
});

describe("the next cashier in the same tab", () => {
  it("a sale answered after he signed in neither moves his screen nor takes his own print away", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const asli = a.aksiSekali.bind(a);
    let lepas = () => {};
    const gerbang = new Promise<void>((r) => { lepas = r; });
    let pertama = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (...x) => {
      const tahan = x[0] === "simpan_nota" && pertama;
      if (tahan) pertama = false;
      const j = await asli(...x);
      if (tahan) await gerbang;
      return j;
    });
    pasang(a);
    await hpl(u);
    await proses(u);
    await waitFor(() => expect(log(a, "simpan_nota")).toHaveLength(1));
    await gantiPengguna(a, "senior@contoh.test");
    await hpl(u);
    await pilihTukang(u);
    await proses(u);
    await panel();
    lepas();
    await jeda(50);
    expect(await panel()).toBeTruthy();
    expect(screen.getByTestId("kertas-nota")).toBeTruthy();
  });

  it("a resend waiting when the user changes is not sent under the next one's name: not the sale, not the payment", async () => {
    const u = userEvent.setup();
    const a = await siap();
    let lepas = () => {};
    const tunggu = new Promise<void>((r) => { lepas = r; });
    pengaturanKirim.opsi = { jeda: [0, 0, 0], acak: () => 0, tidur: () => tunggu };
    const asli = a.aksiSekali.bind(a);
    let putus = true;
    const s = vi.spyOn(a, "aksiSekali").mockImplementation(async (...x) => { if (putus) throw new GalatTransport("putus", "unavailable", null); return asli(...x); });
    pasang(a);
    await hpl(u);
    await pilihTukang(u);
    await proses(u);
    await waitFor(() => expect(s).toHaveBeenCalledTimes(1));
    await gantiPengguna(a, "senior@contoh.test");
    putus = false;
    lepas();
    await jeda(50);
    expect(s).toHaveBeenCalledTimes(1);
    expect(isiNota(a).map((n) => n.kasir_uid)).not.toContain("uid-senior-1");
  });

  it("the first one's payment still on its way: the next one is told to wait, not that the same request would go again", async () => {
    const u = userEvent.setup();
    const a = await siap();
    isiNota(a).push(nota(1, 100_000));
    pasang(a);
    await tab(u);
    const { lepas } = tahanAksi(a, "bayar_komisi");
    await bayarDariDaftar(u, "40000");
    await waitFor(() => expect(log(a, "bayar_komisi")).toHaveLength(1));
    await gantiPengguna(a, "senior@contoh.test");
    await tab(u);
    await u.click(within(await barisAndi()).getByRole("button", { name: "Bayar" }));
    const d = await screen.findByRole("dialog", { name: "Bayar komisi Pak Andi Tukang" });
    await within(d).findByText("Pembayaran untuk Pak Andi Tukang dari pengguna sebelumnya masih dikirim. Tutup, tunggu sebentar, lalu buka lagi.");
    expect(d.textContent).not.toContain("permintaan yang sama");
    expect(within(d).queryByRole("button", { name: "Bayar" })).toBeNull();
    lepas();
    await jeda(20);
    await u.click(within(d).getByRole("button", { name: "Tutup" }));
    await waitFor(async () => expect((await barisAndi()).textContent).toContain("60.000"));
    expect(bayaran(a)).toHaveLength(1);
  });

  it("a Koreksi's warning is for the one who made it, with the nota's number, and not for the next cashier", async () => {
    const { ambilPeringatan, titipPeringatan } = await import("../src/data/titipan-peringatan.ts");
    titipPeringatan({ uid: "uid-kasir-1", toko: CV, nomor: "N-7", teks: "Contoh" });
    expect(ambilPeringatan("uid-senior-1", CV)).toBeNull();
    expect(ambilPeringatan("uid-kasir-1", CV)).toBe("Nota N-7: Contoh");
    expect(ambilPeringatan("uid-kasir-1", CV)).toBeNull();
  });
});

describe("one commission is not paid from two screens", () => {
  /** Sold with 100.000 from an older nota beside it; then the list. */
  async function jualLaluDaftar(u: U, a: AdapterPalsu) {
    isiNota(a).push(nota(1, 100_000));
    const p = await jual(u, a);
    await u.click(within(p).getByRole("button", { name: "Sembunyikan" }));
    await tab(u);
  }

  it("paid from the list after the sale: the panel opened again offers no second payment and says why", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await jualLaluDaftar(u, a);
    await bayarDariDaftar(u, "6306");
    await screen.findByText(/Komisi Pak Andi Tukang dibayar: Rp 6\.148/);
    await act(async () => { ke("/cetak"); });   // the browser's Back
    const p = await panel();
    await u.click(within(p).getByRole("button", { name: "Buka" }));
    await within(p).findByText("Pak Andi Tukang sudah dibayar dari menu Proyek & Komisi setelah nota ini. Cek sisanya di sana.");
    expect(within(p).queryByRole("button", { name: "Bayar dari laci" })).toBeNull();
    expect(bayaran(a)).toHaveLength(1);
  });

  it("the list's payment is uncertain: the panel sends no second one beside it", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await jualLaluDaftar(u, a);
    const pulih = hilang(a, "bayar_komisi");
    const d = await bayarDariDaftar(u, "6306");
    await within(d).findByText(/Belum pasti apakah pembayaran sudah tercatat/);
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    pulih();
    await act(async () => { ke("/cetak"); });   // the browser's Back
    const p = await panel();
    await u.click(within(p).getByRole("button", { name: "Buka" }));
    await within(p).findByText("Pembayaran untuk Pak Andi Tukang dari menu Proyek & Komisi belum pasti. Pastikan dulu di sana.");
    expect(within(p).queryByRole("button", { name: "Bayar dari laci" })).toBeNull();
  });

  it("the dialog says when he was last paid, and how much, so a forgotten payment is seen before it is made again", async () => {
    const u = userEvent.setup();
    const a = await siap();
    isiNota(a).push(nota(1, 100_000));
    const j = await a.aksiSekali("bayar_komisi", CV, kunciBaru(), { versi: 1, penerima_id: ANDI, bruto: 6_306, tempat: "laci", nota_id: null, catatan: null, neto_tampil: 6_148, saldo_tampil: a.komisi.saldo(CV, ANDI) });
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    pasang(a);
    await tab(u);
    await u.click(within(await barisAndi()).getByRole("button", { name: "Bayar" }));
    const d = await screen.findByRole("dialog", { name: "Bayar komisi Pak Andi Tukang" });
    expect(within(d).getByTestId("terakhir-dibayar").textContent).toMatch(/^Hari ini sudah dibayar Rp 6\.306 \(jam 10:00\)\. Bayar lagi hanya kalau memang masih kurang\.$/);
  });
});

it("a payment whose key the database holds with another content is looked up, not sent for ever", async () => {
  const u = userEvent.setup();
  const a = await siap();
  const p = await jual(u, a);
  const asli = a.aksiSekali.bind(a);
  let pertama = true;
  vi.spyOn(a, "aksiSekali").mockImplementation(async (aksi, toko, kunci, muatan) => {
    if (aksi === "bayar_komisi" && pertama) { pertama = false; await asli(aksi, toko, kunci, { ...muatan, catatan: "isi lain" }); throw new GalatTransport("putus", "unavailable", null); }
    return asli(aksi, toko, kunci, muatan);
  });
  await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
  await within(p).findByText("Pembayaran tadi sudah tercatat: Rp 6.148 dari laci.");
  expect(bayaran(a)).toHaveLength(1);
});

it("Surat jalan of an ordinary sale goes straight back to the till", async () => {
  const u = userEvent.setup();
  const a = await siap();
  pasang(a);
  await hpl(u);
  await proses(u);
  await screen.findByTestId("kertas-nota");
  await u.click(tombol("Surat jalan"));
  await screen.findByRole("textbox", { name: "Alamat kirim" });
  await u.click(tombol("Kembali"));
  await screen.findByRole("textbox", { name: "Cari barang" });
  expect(screen.queryByTestId("kertas-nota")).toBeNull();
});

it("a discount too large for the commission is said as such, without the word", async () => {
  const { pesanTanpaKomisi } = await import("../src/komponen/ProyekKomisi.tsx");
  expect(pesanTanpaKomisi("KOMISI_TIDAK_VALID")).toMatch(/^Diskon nota terlalu besar/);
  expect(pesanTanpaKomisi("KOMISI_TIDAK_VALID")).not.toMatch(/komisi/i);
});

describe("a sentence about not being paid goes once he is paid", () => {
  it.each(["oke", "bayar"])("a late refusal told on the till, then %s", async (cara) => {
    const u = userEvent.setup();
    const a = await siap();
    const p = await jual(u, a);
    tanpaNik(a);
    const { lepas } = tahanAksi(a, "bayar_komisi");
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await waitFor(() => expect(log(a, "bayar_komisi")).toHaveLength(1));
    await u.click(tombol("Kembali"));
    lepas();
    await screen.findByText(/ditolak, jadi belum dibayar/);
    if (cara === "oke") {   // put away with Oke: the next scan is an item
      await u.click(tombol("Oke"));
      expect(screen.queryByText(/belum dibayar/)).toBeNull();
      await pindai(u);
      expect(qty()).toBe("1");
      return;
    }
    vi.restoreAllMocks();
    Object.assign(orang(a, ANDI), { jenisIdentitas: "nik", nomorIdentitas: "3201234567890123" });
    await tab(u);
    await bayarDariDaftar(u);
    await screen.findByText(/Komisi Pak Andi Tukang dibayar/);
    await menu(u, "Kasir");
    await screen.findByRole("textbox", { name: "Cari barang" });
    expect(screen.queryByText(/belum dibayar/)).toBeNull();
  });

  it("Pastikan pembayaran of a payment the owner cancelled meanwhile says that it was recorded, not that he is paid", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const pulih = hilang(a, "bayar_komisi");
    const p = await jual(u, a);
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await within(p).findByText(/Belum pasti apakah pembayaran sudah tercatat/);
    await u.click(tombol("Kembali"));
    pulih();
    await tab(u);
    await u.click(await screen.findByRole("button", { name: "Pastikan pembayaran" }));
    await screen.findByText("Pembayaran Pak Andi Tukang tadi sudah tercatat: Rp 6.148 diterima tukang, dari laci.");
    expect(bayaran(a)).toHaveLength(1);
  });
});

/** He is paid from another till (another device: this tab hears nothing of it). */
const bayarDiTempatLain = async (a: AdapterPalsu, bruto: number) => {
  const j = await a.aksiSekali("bayar_komisi", CV, kunciBaru(), { versi: 1, penerima_id: ANDI, bruto, tempat: "laci", nota_id: null, catatan: null, neto_tampil: potongKomisi(bruto, 50, 500).neto, saldo_tampil: a.komisi.saldo(CV, ANDI) });
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
};
const dialogBayar = () => screen.findByRole("dialog", { name: "Bayar komisi Pak Andi Tukang" });
const jumlahDialog = (d: HTMLElement) => (within(d).getByLabelText("Jumlah (bruto)") as HTMLInputElement).value;

describe("two people never pay the same commission by an old balance (decisions 413, 414)", () => {
  it("paid at another till since the list was read: the payment is refused, his newest payment is shown, and a second press is a decision", async () => {
    const u = userEvent.setup();
    const a = await siap();
    isiNota(a).push(nota(1, 100_000));
    pasang(a);
    await tab(u);
    await barisAndi();
    await bayarDiTempatLain(a, 40_000);
    const d = await bayarDariDaftar(u, "40000");
    await within(d).findByText("Saldo ini sudah berubah, sekarang Rp 60.000. Pembayaran tadi tidak tercatat. Periksa lagi, lalu bayar.");
    expect(bayaran(a)).toHaveLength(1);
    expect(within(d).getByTestId("terakhir-dibayar").textContent).toBe("Hari ini sudah dibayar Rp 40.000 (jam 10:00). Bayar lagi hanya kalau memang masih kurang.");
    expect(within(d).getByTestId("saldo-dialog").textContent).toBe("Rp 60.000");
    expect(jumlahDialog(d)).toBe("40.000");   // a part typed by hand stays
    await u.click(within(d).getByRole("button", { name: "Bayar" }));
    await screen.findByText(/^Komisi Pak Andi Tukang dibayar: Rp 39\.000/);
    expect(bayaran(a).map((x) => Number(x.bruto))).toEqual([40_000, 40_000]);
  });

  it("the whole balance paid at another till: nothing is left to pay here", async () => {
    const u = userEvent.setup();
    const a = await siap();
    isiNota(a).push(nota(1, 100_000));
    pasang(a);
    await tab(u);
    await barisAndi();
    await bayarDiTempatLain(a, 100_000);
    const d = await bayarDariDaftar(u);
    await within(d).findByText("Saldo komisi Pak Andi Tukang sekarang tidak ada lagi. Pembayaran tadi tidak tercatat.");
    expect((within(d).getByRole("button", { name: "Bayar" }) as HTMLButtonElement).disabled).toBe(true);
    expect(bayaran(a)).toHaveLength(1);
  });

  it("the nota is cancelled while the dialog is open: nothing is said to be paid", async () => {
    const u = userEvent.setup();
    const a = await siap();
    isiNota(a).push(nota(1, 100_000));
    pasang(a);
    await tab(u);
    await barisAndi();
    isiNota(a)[0]!.status = "dibatalkan";
    const d = await bayarDariDaftar(u);
    await within(d).findByText("Saldo komisi Pak Andi Tukang sekarang tidak ada lagi. Pembayaran tadi tidak tercatat.");
    expect(within(d).queryByTestId("terakhir-dibayar")).toBeNull();
    expect(bayaran(a)).toHaveLength(0);
  });

  it("what is being sent cannot be changed: a lost answer leaves the amount that was sent on screen", async () => {
    const u = userEvent.setup();
    const a = await siap();
    isiNota(a).push(nota(1, 100_000));
    pasang(a);
    await tab(u);
    const asli = a.aksiSekali.bind(a);
    let lepas = () => {};
    const gerbang = new Promise<void>((r) => { lepas = r; });
    vi.spyOn(a, "aksiSekali").mockImplementation(async (...x) => { const j = await asli(...x); if (x[0] !== "bayar_komisi") return j; await gerbang; throw new GalatTransport("putus", "unavailable", null); });
    const d = await bayarDariDaftar(u);
    const jumlah = within(d).getByLabelText("Jumlah (bruto)") as HTMLInputElement;
    expect(jumlah.disabled).toBe(true);
    expect((within(d).getByLabelText("Catatan") as HTMLInputElement).disabled).toBe(true);
    await u.type(jumlah, "4");
    lepas();
    await within(d).findByText(/Belum pasti apakah pembayaran sudah tercatat/);
    expect(jumlah.value).toBe("100.000");
  });

  it("an older commission paid at another till: the panel does not say this sale is paid, and says where to look, also when it is put away", async () => {
    const u = userEvent.setup();
    const a = await siap();
    isiNota(a).push(nota(1, 100_000));
    const p = await jual(u, a);
    await bayarDiTempatLain(a, 100_000);
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await waitFor(() => expect(within(p).queryByRole("button", { name: "Bayar dari laci" })).toBeNull());
    expect(a.komisi.saldo(CV, ANDI)).toBe(6_306);
    expect(p.textContent).not.toMatch(/dibayar penuh/);
    expect(p.textContent).toContain("Cek sisanya di menu Proyek & Komisi.");
    await u.click(within(p).getByRole("button", { name: "Tutup" }));
    expect(screen.getByTestId("tukang-nanti").textContent).toBe("Cek pembayaran untuk Pak Andi Tukang di menu Proyek & Komisi.");
  });

  it("a payment made before the sale, its first answer heard after it: the panel does not take it for this sale's", async () => {
    const u = userEvent.setup();
    const a = await siap();
    isiNota(a).push(nota(1, 100_000));
    pasang(a);
    await tab(u);
    const g = tahanAksi(a, "bayar_komisi");
    const d = await bayarDariDaftar(u);
    await waitFor(() => expect(bayaran(a)).toHaveLength(1));
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    await menu(u, "Kasir");
    vi.setSystemTime(new Date(FEB.getTime() + 10_000));
    await hpl(u);
    await pilihTukang(u);
    await proses(u);
    const p = await panel();
    await u.click(within(p).getByRole("button", { name: "Buka" }));
    g.lepas();
    await within(p).findByRole("button", { name: "Bayar dari laci" });
    await waitFor(() => expect(p.textContent).not.toContain("belum pasti"));
    expect(p.textContent).not.toContain("setelah nota ini");
  });

  it("a payment that never arrived is not made later by Pastikan pembayaran after a colleague has paid him", async () => {
    const u = userEvent.setup();
    const a = await siap();
    isiNota(a).push(nota(1, 100_000));
    pasang(a);
    await tab(u);
    const asli = a.aksiSekali.bind(a);
    const spy = vi.spyOn(a, "aksiSekali").mockImplementation((...x) => (x[0] === "bayar_komisi" ? Promise.reject(new GalatTransport("putus", "unavailable", null)) : asli(...x)));
    const d = await bayarDariDaftar(u, "40000");
    await within(d).findByText(/Belum pasti apakah pembayaran sudah tercatat/);
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    spy.mockImplementation(asli);
    await bayarDiTempatLain(a, 40_000);
    await u.click(within(await barisAndi()).getByRole("button", { name: "Pastikan pembayaran" }));
    const d2 = await dialogBayar();
    await waitFor(() => expect((within(d2).getByRole("button", { name: "Bayar" }) as HTMLButtonElement).disabled).toBe(false));
    await u.click(within(d2).getByRole("button", { name: "Bayar" }));
    await within(d2).findByText(/^Saldo ini sudah berubah, sekarang Rp 60\.000\./);
    expect(within(d2).queryByText(/Belum pasti/)).toBeNull();
    expect((within(d2).getByLabelText("Jumlah (bruto)") as HTMLInputElement).disabled).toBe(false);
    expect(bayaran(a)).toHaveLength(1);
  });

  it("the panel of a sale left open while the list of another till pays the balance: the panel pays nothing more", async () => {
    const u = userEvent.setup();
    const a = await siap();
    isiNota(a).push(nota(1, 100_000));
    const p = await jual(u, a);
    await bayarDiTempatLain(a, 6_306);
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await within(p).findByText("Pak Andi Tukang sudah dibayar dari layar lain setelah nota ini, atau kelebihan bayar sebelumnya dipotong. Cek sisanya di menu Proyek & Komisi.");
    expect(bayaran(a)).toHaveLength(1);
  });

  it("the panel's payment still on its way when the next user pays from his balance: one of the two is refused", async () => {
    const u = userEvent.setup();
    const a = await siap();
    isiNota(a).push(nota(1, 100_000));
    const p = await jual(u, a);
    const asli = a.aksiSekali.bind(a);
    let lepas = () => {};
    const gerbang = new Promise<void>((r) => { lepas = r; });
    let tahan = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (...x) => { if (x[0] === "bayar_komisi" && tahan) { tahan = false; await gerbang; } return asli(...x); });
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await gantiPengguna(a, "senior@contoh.test");
    await tab(u);
    await bayarDariDaftar(u, "6306");
    await screen.findByText(/^Komisi Pak Andi Tukang dibayar/);
    lepas();
    await jeda(50);
    expect(bayaran(a)).toHaveLength(1);
  });

  it("the owner cancelled a payment whose answer was lost: the panel says it was recorded, not that he is paid now", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const p = await jual(u, a);
    const pulih = hilang(a, "bayar_komisi");
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await within(p).findByText(/Belum pasti apakah pembayaran sudah tercatat/);
    pulih();
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await within(p).findByText("Pembayaran tadi sudah tercatat: Rp 6.148 dari laci.");
    expect(bayaran(a)).toHaveLength(1);
  });

  it("an older payment confirmed after a new sale does not take the new sale's button away", async () => {
    const u = userEvent.setup();
    const a = await siap();
    isiNota(a).push(nota(1, 100_000));
    pasang(a);
    await tab(u);
    const pulih = hilang(a, "bayar_komisi");
    const d = await bayarDariDaftar(u);
    await within(d).findByText(/Belum pasti apakah pembayaran sudah tercatat/);
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    pulih();
    await menu(u, "Kasir");
    vi.setSystemTime(new Date(FEB.getTime() + 60_000));
    await hpl(u);
    await pilihTukang(u);
    await proses(u);
    await u.click(within(await panel()).getByRole("button", { name: "Buka" }));
    await within(await panel()).findByText(/Pembayaran untuk Pak Andi Tukang dari menu Proyek & Komisi belum pasti/);
    await tab(u);
    await u.click(within(await barisAndi()).getByRole("button", { name: "Pastikan pembayaran" }));
    const d2 = await dialogBayar();
    await waitFor(() => expect((within(d2).getByRole("button", { name: "Bayar" }) as HTMLButtonElement).disabled).toBe(false));
    await u.click(within(d2).getByRole("button", { name: "Bayar" }));
    await screen.findByText(/^Pembayaran Pak Andi Tukang tadi sudah tercatat/);
    act(() => ke("/cetak"));
    const p = await panel();
    if (within(p).queryByRole("button", { name: "Buka" })) await u.click(within(p).getByRole("button", { name: "Buka" }));
    expect(p.textContent).not.toContain("sudah dibayar dari menu");
    expect(within(p).getByRole("button", { name: "Bayar dari laci" })).toBeTruthy();
    expect(within(p).getByRole("button", { name: "Nanti" })).toBeTruthy();
  });
});

describe("Periksa nota ini belongs to the cart it was asked for", () => {
  async function putus(u: U, a: AdapterPalsu) {
    pasang(a);
    await hpl(u);
    const pulih = hilang(a, "simpan_nota");
    await proses(u);
    await screen.findByRole("button", { name: "Periksa nota ini" });
    pulih();
  }
  it("the nota is found but its warnings never come: it is printed all the same", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await putus(u, a);
    vi.spyOn(a, "jawabanAksi").mockImplementation(() => new Promise(() => {}));
    await u.click(tombol("Periksa nota ini"));
    await screen.findByTestId("kertas-nota", {}, { timeout: 5_000 });
  }, 15_000);

  it("a late answer does not empty the next buyer's cart nor move the cashier", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await putus(u, a);
    let lepas = () => {};
    const gerbang = new Promise<void>((r) => { lepas = r; });
    const asli = a.jawabanAksi.bind(a);
    vi.spyOn(a, "jawabanAksi").mockImplementation(async (...x) => { const j = await asli(...x); await gerbang; return j; });
    await u.click(tombol("Periksa nota ini"));
    await jeda(50);
    await proses(u);   // the same key: the nota is answered again
    await screen.findByTestId("kertas-nota");
    await u.click(tombol("Kembali"));
    await hpl(u);
    lepas();
    await jeda(50);
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);
    expect(screen.queryByTestId("kertas-nota")).toBeNull();
  });
});

describe("Tukang baru: one registration per person", () => {
  const semua = (a: AdapterPalsu) => (a as unknown as { pelanggan: { nama: string }[] }).pelanggan.map((x) => x.nama);
  const cariBaru = async (u: U, cari: string) => {
    const kotak = screen.queryByRole("textbox", { name: "Cari tukang" }) ?? (await u.click(tombol("Tukang")), await screen.findByRole("textbox", { name: "Cari tukang" }));
    await u.clear(kotak);
    await u.type(kotak, cari);
    await u.click(await screen.findByRole("button", { name: "Tukang baru" }));
    return screen.findByRole("dialog", { name: "Tukang baru" });
  };
  const isiNama = async (u: U, d: HTMLElement, nama: string) => { const x = within(d).getByRole("textbox", { name: "Nama tukang" }); await u.clear(x); await u.type(x, nama); };

  it("a short search completed in the form, its answer lost: sent again he is chosen, and nobody is registered under the short name", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    let d = await cariBaru(u, "Joko");
    await isiNama(u, d, "Pak Joko Contoh");
    const pulih = hilang(a, "simpan_pelanggan");
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    await within(d).findByText(/Belum pasti apakah tukang ini sudah tersimpan/);
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    pulih();
    d = await cariBaru(u, "Joko");
    await u.click(within(d).getByRole("button", { name: "Kirim ulang" }));
    await waitFor(() => expect(screen.getByTestId("komisi-untuk").textContent).toBe("Pak Joko Contoh"));
    expect(semua(a).filter((x) => x.includes("Joko"))).toEqual(["Pak Joko Contoh"]);
  });

  it("the earlier tukang's code was taken meanwhile: he is settled under the next code and not chosen for somebody else's nota", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    let d = await cariBaru(u, "Pak Joko Contoh");
    const asli = a.aksiSekali.bind(a);
    const spy = vi.spyOn(a, "aksiSekali").mockImplementation((...x) => (x[0] === "simpan_pelanggan" ? Promise.reject(new GalatTransport("putus", "unavailable", null)) : asli(...x)));
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    await within(d).findByText(/Belum pasti/);
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    spy.mockImplementation(asli);
    const j = await asli("simpan_pelanggan", CV, kunciBaru(), { versi: 1, pelanggan: { id: null, kode: "TK-270202-1000", nama: "Pak Lain Kasir", jenis: "tukang", orang_badan: "orang_pribadi" } });
    expect(j.ok).toBe(true);
    d = await cariBaru(u, "Bu Rina Contoh");
    await u.click(within(d).getByRole("button", { name: "Kirim ulang" }));
    await within(d).findByText("Pak Joko Contoh sudah tersimpan. Isi data tukang yang baru.");
    expect(screen.queryByTestId("komisi-untuk")).toBeNull();
    expect(semua(a).filter((x) => x === "Pak Joko Contoh")).toHaveLength(1);
  });

  it("the earlier tukang is refused: the form is that of the one searched for now, with nothing of the earlier one", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    let d = await cariBaru(u, "Pak Joko Contoh");
    await u.type(within(d).getByRole("textbox", { name: "Telepon (boleh kosong)" }), "0812000111");
    const asli = a.aksiSekali.bind(a);
    let cara: "putus" | "tolak" | "biasa" = "putus";
    vi.spyOn(a, "aksiSekali").mockImplementation(async (...x) => {
      if (x[0] !== "simpan_pelanggan" || cara === "biasa") return asli(...x);
      if (cara === "putus") throw new GalatTransport("putus", "unavailable", null);
      cara = "biasa";
      return { ok: false, kode: "MUATAN_TIDAK_VALID", pesan: "Data tidak valid", rincian: {}, peringatan: [], data: null, ulangan: false } as never;
    });
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    await within(d).findByText(/Belum pasti/);
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    d = await cariBaru(u, "Bu Rina Contoh");
    cara = "tolak";
    await u.click(within(d).getByRole("button", { name: "Kirim ulang" }));
    await within(d).findByText(/^Pak Joko Contoh belum tersimpan: .*\. Isi data tukang yang baru\.$/);
    expect(within(d).getAllByRole("textbox").map((x) => (x as HTMLInputElement).value)).toEqual(["Bu Rina Contoh", "", ""]);
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(screen.getByTestId("komisi-untuk").textContent).toBe("Bu Rina Contoh"));
    expect(semua(a)).not.toContain("Pak Joko Contoh");
  });

  it("the page left while he is being registered, and opened again: the same request, one person", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    const buka = async () => {
      await menu(u, "Proyek & Komisi");
      await u.click(await screen.findByRole("button", { name: "Proyek baru" }));
      const x = await screen.findByRole("textbox", { name: "Tukang" });
      await u.type(x, "Pak Joko Contoh");
      await u.click(await screen.findByRole("button", { name: "Tukang baru" }));
      return screen.findByRole("dialog", { name: "Tukang baru" });
    };
    await screen.findByRole("textbox", { name: "Cari barang" });
    const g = tahanAksi(a, "simpan_pelanggan");
    await u.click(within(await buka()).getByRole("button", { name: "Simpan" }));
    await jeda(20);
    act(() => ke("/riwayat"));
    await screen.findByRole("heading", { name: "Riwayat" });
    const d = await buka();
    expect((within(d).getByRole("textbox", { name: "Nama tukang" }) as HTMLInputElement).disabled).toBe(true);
    g.lepas();
    await u.click(within(d).getByRole("button", { name: "Kirim ulang" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Tukang baru" })).toBeNull());
    expect(semua(a).filter((x) => x === "Pak Joko Contoh")).toHaveLength(1);
  });
});

it("Coba lagi for a held cart's project gives the focus back to the item search", async () => {
  const u = userEvent.setup();
  const a = await siap();
  await proyekDi(a);
  pasang(a);
  await hpl(u);
  await pilihProyek(u);
  await tahanDengan(u, "Bu Contoh");
  await waitFor(() => expect(screen.queryByTestId("baris-keranjang")).toBeNull());
  const asli = a.proyekById.bind(a);
  const spy = vi.spyOn(a, "proyekById").mockRejectedValue(new GalatTransport("putus", "unavailable", null));
  await u.click(screen.getByRole("button", { name: /^Ditahan/ }));
  await u.click(await within(await screen.findByRole("dialog", { name: "Nota ditahan" })).findByRole("button", { name: "Lanjutkan" }));
  await u.click(await screen.findByRole("button", { name: "Coba lagi" }, { timeout: 5_000 }));
  spy.mockImplementation(asli);
  await waitFor(() => expect(screen.queryByTestId("muat-komisi-gagal")).toBeNull());
  await pindai(u);
  expect(qty()).toBe("2");
}, 15_000);

it.each([["senior@contoh.test", false], ["kasir@contoh.test", true]])("a sale answered on the sign-in screen, then %s signs in: the one who sold finds the till blocked and Periksa shows the nota, another one gets the till", async (email, dia) => {
  const u = userEvent.setup();
  const a = await siap();
  pasang(a);
  await hpl(u);
  const g = tahanAksi(a, "simpan_nota");
  await proses(u);
  await act(async () => { await a.keluar(); });
  await screen.findByLabelText("Email");
  g.lepas();
  await jeda(50);
  await act(async () => { await a.masuk(email, "sandi123"); });
  expect(await screen.findByRole("textbox", { name: "Cari barang" })).toBeTruthy();
  expect(screen.queryByTestId("nomor-nota")).toBeNull();
  if (dia) {
    await u.click(await screen.findByRole("button", { name: "Periksa nota ini" }));
    expect((await screen.findByTestId("nomor-nota")).textContent).toBe(isiNota(a)[0]!.nomor);
  } else expect(screen.queryByRole("button", { name: "Periksa nota ini" })).toBeNull();
  expect(isiNota(a)).toHaveLength(1);
});

it("a cart taken back is not held again while its customer is still being read: he would be missing from it", async () => {
  const u = userEvent.setup();
  const a = await siap();
  pasang(a);
  await hpl(u);
  await u.click(tombol("Ganti"));
  await u.type(await screen.findByRole("textbox", { name: "Cari pelanggan" }), "andi");
  await u.click(await screen.findByText(/Pak Andi Tukang/));
  await tahanDengan(u, "Pak Andi");
  await waitFor(() => expect(screen.queryByTestId("baris-keranjang")).toBeNull());
  const asli = a.pelangganById.bind(a);
  let lepas = () => {};
  const gerbang = new Promise<void>((r) => { lepas = r; });
  vi.spyOn(a, "pelangganById").mockImplementation(async (...x) => { await gerbang; return asli(...x); });
  await u.click(screen.getByRole("button", { name: /^Ditahan/ }));
  await u.click(await within(await screen.findByRole("dialog", { name: "Nota ditahan" })).findByRole("button", { name: "Lanjutkan" }));
  await screen.findByText(/^Memuat pelanggan/);
  expect(tombol("Tahan").disabled).toBe(true);
  lepas();
  await waitFor(() => expect(tombol("Tahan").disabled).toBe(false));
  await tahanDengan(u, "Pak Andi lagi");
  await waitFor(() => expect(log(a, "tahan_nota")).toHaveLength(2));
  expect((log(a, "tahan_nota")[1]!.muatan as { keranjang: M }).keranjang.pelanggan_id).toBe(ANDI);
});
