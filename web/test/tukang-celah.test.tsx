// [rev 3.54] (review of 22 Dec 2026) The gaps the independent reviewers found in the till's "Tukang" and in paying him: a barcode scan that opened the
// amount again, a read that never answers, a page frozen behind a hidden dialog, the next cashier in the same tab, a payment made twice through two
// screens, and messages that no longer were true. Every name and number is invented.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useNavigate } from "react-router";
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
    const j = await a.aksiSekali("bayar_komisi", CV, kunciBaru(), { versi: 1, penerima_id: ANDI, bruto: 6_306, tempat: "laci", nota_id: null, catatan: null, neto_tampil: 6_148 });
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
  await within(p).findByText("Komisi sudah dibayar: Rp 6.148 dari laci.");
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
  it("a late refusal told on the till", async () => {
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
