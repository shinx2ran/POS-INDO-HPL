// [rev 3.56] A sale whose outcome is unknown survives a reload, a power cut, a sign-out and a sign-in-again answer: it is written down before
// its first send (data/ragu.ts), Kasir opens blocked with "Periksa nota ini" on the same key, and the books hold one nota. Every name and
// number is invented.
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { BATAS_KIRIM_BAWAAN, kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { hapusRagu } from "../src/data/ragu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2, muatanTunai, satuanDari, tahanDengan } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell
const UID = "uid-kasir-1";
const TEKS_KELUAR = "Masih ada nota yang hasil simpannya belum diketahui. Periksa dulu sebelum keluar.";
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

const pasang = (a: AdapterPalsu, awal = "/kasir") => render(<MemoryRouter initialEntries={[awal]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
/**
 * `hilang`: written, then every answer is lost. `lalu401`: the first try is written and its answer lost, the next is answered 401. `mati`: the
 * send never ends (the power goes before anything is written). `sampai`: false = nothing is written before the loss.
 */
async function siap(cara: "hilang" | "lalu401" | "mati", o: { aksi?: string; sampai?: boolean; awal?: string; buka?: (a: AdapterPalsu) => Promise<void> } = {}) {
  const u = userEvent.setup();
  const a = new AdapterPalsu({ sekarang: () => FEB });
  await a.masuk("kasir@contoh.test", "sandi123");
  for (const t of [CV, TOKO2]) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  await o.buka?.(a);
  localStorage.setItem("pos:perangkat", "PC kasir");
  const asli = a.aksiSekali.bind(a);
  const keadaan = { putus: true, ke: 0, kirim: [] as { kunci: string; muatan: M }[], catatan: null as string | null };
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
    if (ak !== (o.aksi ?? "simpan_nota")) return asli(ak, toko, kunci, muatan);
    keadaan.kirim.push({ kunci, muatan: structuredClone(muatan) });
    if (!keadaan.putus) return asli(ak, toko, kunci, muatan);
    keadaan.ke++;
    keadaan.catatan ??= Object.keys(localStorage).filter((x) => x.startsWith("pos:ragu:")).map((x) => localStorage.getItem(x)).join("");
    if (cara === "mati") return new Promise(() => undefined);
    if (cara === "lalu401" && keadaan.ke > 1) throw new GalatTransport("Unauthenticated", "unauthorized", 401);
    if (o.sampai !== false) await asli(ak, toko, kunci, muatan);
    throw new GalatTransport("Failed to fetch");
  });
  pasang(a, o.awal);
  return { u, a, keadaan };
}
async function tambah(u: U, kode = "CAT-0005", n = 1) {
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  await u.clear(cari);
  await u.type(cari, kode);
  await waitFor(() => expect(within(screen.getByRole("listbox", { name: "Hasil cari" })).getAllByRole("option")).toHaveLength(1));
  await u.keyboard("{Enter}");
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(n));
}
const proses = async (u: U) => { await u.click(screen.getByRole("button", { name: /^Proses/ })); await screen.findByText(/Hasil simpan belum diketahui/); };
const notas = async (a: AdapterPalsu, t = TOKO2) => a.riwayatHariIni(t, 50, 0);
const catatan = () => Object.keys(localStorage).filter((x) => x.startsWith("pos:ragu:"));
const mati = (e: HTMLElement) => e.matches(":disabled");
/** The page is loaded again: the memory is gone, localStorage and sessionStorage stay. */
async function muatUlang(a: AdapterPalsu) {
  cleanup();
  pasang(a);
  await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
}
async function terblokir() {
  await screen.findByRole("button", { name: "Periksa nota ini" });
  expect(screen.getByText(/Hasil simpan belum diketahui/)).toBeTruthy();
  expect(mati(screen.getByRole("textbox", { name: "Cari barang" }))).toBe(true);
  expect(mati(screen.getByRole("button", { name: "Kosongkan" }))).toBe(true);
  expect(mati(screen.getByRole("button", { name: /^Proses/ }))).toBe(true);
}
async function setujui(u: U) {
  const d = await screen.findByRole("dialog", { name: "Persetujuan" });
  const alasan = within(d).getByLabelText("Alasan") as HTMLInputElement;
  if (!alasan.value) await u.type(alasan, "uji");
  await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
  const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
  await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
  await u.selectOptions(pilih, "uid-senior-1");
  await u.type(within(d).getByLabelText("PIN penyetuju"), "111111");
  await u.click(within(d).getByRole("button", { name: "Setujui" }));
}

describe("a reload while a sale is in doubt", () => {
  it("Kasir opens blocked; Periksa finds the nota by the same key and prints it; the books hold one nota and the till is free again", async () => {
    const { u, a, keadaan } = await siap("hilang");
    await tambah(u);
    await proses(u);
    keadaan.putus = false;
    await muatUlang(a);
    await terblokir();
    expect(screen.getByTestId("ragu-ringkas").textContent).toContain("1 baris, total Rp 95.000");
    expect(screen.queryAllByTestId("baris-keranjang")).toHaveLength(0);
    await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
    const nomor = (await screen.findByTestId("nomor-nota")).textContent;
    const n = await notas(a);
    expect(n.map((x) => [x.nomor, x.total])).toEqual([[nomor, 95_000]]);
    expect(catatan()).toEqual([]);
    expect(new Set(keadaan.kirim.map((x) => x.kunci)).size).toBe(1);
  }, 30_000);

  it("Kirim ulang sends the stored payload under the same key: a replay, one nota", async () => {
    const { u, a, keadaan } = await siap("hilang");
    await tambah(u);
    await proses(u);
    keadaan.putus = false;
    await muatUlang(a);
    await u.click(await screen.findByRole("button", { name: "Kirim ulang" }));
    await screen.findByTestId("nomor-nota");
    expect(keadaan.kirim.at(-1)).toEqual(keadaan.kirim[0]);
    expect(await notas(a)).toHaveLength(1);
    expect(catatan()).toEqual([]);
  }, 30_000);

  it("Periksa without a connection and a resend that is lost again keep the block, also over a second reload", async () => {
    const { u, a, keadaan } = await siap("hilang");
    await tambah(u);
    await proses(u);
    await muatUlang(a);
    const baca = vi.spyOn(a, "notaByKunci").mockRejectedValue(new GalatTransport("Failed to fetch"));
    await u.click(await screen.findByRole("button", { name: "Periksa nota ini" }));
    await screen.findAllByText("Tidak ada koneksi");
    await terblokir();
    act(() => { window.dispatchEvent(new Event("online")); });
    const n = keadaan.kirim.length;
    await waitFor(() => expect(mati(screen.getByRole("button", { name: "Kirim ulang" }))).toBe(false));
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await waitFor(() => expect(keadaan.kirim.length).toBe(n + 4));
    await terblokir();
    expect(catatan()).toHaveLength(1);
    baca.mockRestore();
    await muatUlang(a);
    await terblokir();
  }, 30_000);

  it("the power goes during the send: the record was written before it; Periksa says to wait while that send could still be under way, then not saved, and Kirim ulang saves it once", async () => {
    const { u, a, keadaan } = await siap("mati");
    await tambah(u);
    await u.click(screen.getByRole("button", { name: /^Proses/ }));
    await waitFor(() => expect(keadaan.kirim).toHaveLength(1));
    const c = JSON.parse(keadaan.catatan!) as M;   // as it stood when the first send went out
    expect(c).toMatchObject({ aksi: "simpan_nota", toko: TOKO2, tokos: [TOKO2], kunci: keadaan.kirim[0]!.kunci, muatan: keadaan.kirim[0]!.muatan, baris: 1, total: 95_000 });
    expect(catatan()[0]).toContain(UID);
    keadaan.putus = false;
    await muatUlang(a);
    await terblokir();
    expect(screen.queryByRole("button", { name: "Masukkan dari awal" })).toBeNull();   // offered only once the database said it is not there
    await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
    await screen.findByText("Nota ini masih dalam pengiriman. Tunggu sebentar, lalu tekan Periksa nota ini lagi.");
    expect(screen.queryByRole("button", { name: "Masukkan dari awal" })).toBeNull();
    vi.setSystemTime(new Date(FEB.getTime() + BATAS_KIRIM_BAWAAN));
    await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
    await screen.findByText(/Nota itu belum tersimpan/);
    expect(screen.getByRole("button", { name: "Masukkan dari awal" })).toBeTruthy();
    expect(mati(screen.getByRole("textbox", { name: "Cari barang" }))).toBe(true);
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByTestId("nomor-nota");
    expect(await notas(a)).toHaveLength(1);
  }, 30_000);

  it("not saved and the buyer is gone: Masukkan dari awal frees the till and drops the record", async () => {
    const { u, a, keadaan } = await siap("hilang", { sampai: false });
    await tambah(u);
    await proses(u);
    keadaan.putus = false;
    await muatUlang(a);
    await u.click(await screen.findByRole("button", { name: "Periksa nota ini" }));
    await u.click(await screen.findByRole("button", { name: "Masukkan dari awal" }));
    expect(catatan()).toEqual([]);
    await tambah(u);
    await u.click(screen.getByRole("button", { name: /^Proses/ }));
    await screen.findByTestId("nomor-nota");
    expect(await notas(a)).toHaveLength(1);
    expect(catatan()).toEqual([]);
  }, 30_000);

  it("a resend that the database refuses is a definite answer: said, the record goes and the till is free", async () => {
    const { u, a, keadaan } = await siap("hilang", { sampai: false });
    await tambah(u);
    await proses(u);
    keadaan.putus = false;
    a.ubahHarga("CAT-0005", 99_000);
    await muatUlang(a);
    await u.click(await screen.findByRole("button", { name: "Kirim ulang" }));
    expect((await screen.findByRole("alert")).textContent).toContain("HARGA_BERUBAH");
    expect(screen.getByText("Nota tadi ditolak, jadi belum tersimpan. Masukkan lagi penjualannya.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Periksa nota ini" })).toBeNull();
    expect(mati(screen.getByRole("textbox", { name: "Cari barang" }))).toBe(false);
    expect(catatan()).toEqual([]);
  }, 30_000);
});

it("settled elsewhere while Kasir is blocked (another tab, or the send of the page that was left): the block goes and the cashier is told where to look", async () => {
  const { u, a, keadaan } = await siap("hilang");
  await tambah(u);
  await proses(u);
  keadaan.putus = false;
  await muatUlang(a);
  await terblokir();
  act(() => { hapusRagu(UID, keadaan.kirim[0]!.kunci); });
  expect(screen.queryByRole("button", { name: "Periksa nota ini" })).toBeNull();
  expect(screen.getByText("Hasil simpan nota tadi sudah diketahui. Lihat Riwayat sebelum memasukkannya lagi.")).toBeTruthy();
  expect(mati(screen.getByRole("textbox", { name: "Cari barang" }))).toBe(false);
}, 30_000);

describe("the other three saves of the till", () => {
  it("a two-store cart: the record names both stores, Periksa reads both and prints both notas", async () => {
    const { u, a, keadaan } = await siap("hilang", { aksi: "simpan_keranjang" });
    await tambah(u, "HPL-0001", 1);
    await tambah(u, "CAT-0005", 2);
    await proses(u);
    keadaan.putus = false;
    expect(JSON.parse(keadaan.catatan!)).toMatchObject({ aksi: "simpan_keranjang", tokos: [CV, TOKO2].sort(), baris: 2, total: 280_000 });
    await muatUlang(a);
    await terblokir();
    await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
    await screen.findByTestId("nomor-nota");
    await screen.findByTestId("nomor-nota-2");
    expect([await notas(a, CV), await notas(a)].map((x) => x.length)).toEqual([1, 1]);
    expect(catatan()).toEqual([]);
  }, 30_000);

  it("a paper nota: found after the reload, said as saved and not printed", async () => {
    const { u, a, keadaan } = await siap("hilang", { aksi: "simpan_nota_kertas" });
    await tambah(u);
    await u.click(screen.getByRole("button", { name: "Nota kertas" }));
    await u.type(screen.getByLabelText("Nomor nota kertas"), "PK-501");
    await u.click(screen.getByLabelText("Tanggal nota kertas"));
    await u.type(screen.getByLabelText("Tanggal nota kertas"), "2027-02-02");
    await u.click(screen.getByRole("button", { name: /^Proses/ }));
    await setujui(u);
    await screen.findByText(/Hasil simpan belum diketahui/);
    expect(keadaan.catatan).not.toContain("111111");   // never a PIN
    keadaan.putus = false;
    await muatUlang(a);
    await terblokir();
    await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
    await screen.findByText("Nota kertas PK-501 tersimpan");
    expect(screen.queryByTestId("nomor-nota")).toBeNull();
    expect(await notas(a)).toHaveLength(1);
    expect(catatan()).toEqual([]);
  }, 30_000);

  it("a Koreksi: found after the reload, the replacement is printed", async () => {
    let nomor = "";
    const { u, a, keadaan } = await siap("hilang", { aksi: "koreksi_nota", awal: "/riwayat", buka: async (x) => {
      const s = await satuanDari(x, TOKO2, "CAT-0005");
      const j = await x.aksiSekali("simpan_nota", TOKO2, kunciBaru(), muatanTunai(s, "1", 95_000));
      expect(j.ok, j.kode).toBe(true);
      nomor = (j.data as { nota: { nomor: string } }).nota.nomor;
    } });
    await u.selectOptions(await screen.findByLabelText("Toko"), TOKO2);
    await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(nomor));
    await u.click(await within(await screen.findByRole("dialog", { name: "Detail nota" })).findByRole("button", { name: "Koreksi nota" }));
    const q = await screen.findByLabelText("Qty baris 1");
    await u.clear(q); await u.type(q, "2{Enter}");
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah qty");
    await u.click(screen.getByRole("button", { name: /^Proses/ }));
    await setujui(u);
    await screen.findByText(/Hasil simpan belum diketahui/);
    keadaan.putus = false;
    await muatUlang(a);
    await terblokir();
    await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
    expect((await screen.findByTestId("nomor-nota")).textContent).toBe(`${nomor}-K`);
    expect(catatan()).toEqual([]);
  }, 30_000);
});

describe("Keluar while a sale is in doubt", () => {
  it("asks first; Periksa di Kasir stays signed in; Keluar saja signs out, and the same cashier signing in again finds the block, another one does not", async () => {
    const { u, a, keadaan } = await siap("hilang");
    await tambah(u);
    await proses(u);
    await u.click(screen.getByRole("link", { name: "Riwayat" }));
    await u.click(screen.getByRole("button", { name: "Keluar" }));
    let d = await screen.findByRole("dialog", { name: "Keluar" });
    expect(d.textContent).toContain(TEKS_KELUAR);
    await u.click(within(d).getByRole("button", { name: "Periksa di Kasir" }));
    expect(screen.queryByRole("dialog", { name: "Keluar" })).toBeNull();
    expect(await screen.findByRole("button", { name: "Periksa nota ini" })).toBeTruthy();
    expect(a.penggunaKini()).toBe(UID);
    await u.click(screen.getByRole("button", { name: "Keluar" }));
    d = await screen.findByRole("dialog", { name: "Keluar" });
    await u.click(within(d).getByRole("button", { name: "Keluar saja" }));
    await screen.findByLabelText(/Email/i);
    keadaan.putus = false;
    await act(async () => { await a.masuk("senior@contoh.test", "sandi123"); });
    await tambah(u);
    expect(screen.queryByRole("button", { name: "Periksa nota ini" })).toBeNull();
    await act(async () => { await a.keluar(); });
    await screen.findByLabelText(/Email/i);
    await act(async () => { await a.masuk("kasir@contoh.test", "sandi123"); });
    await screen.findByRole("textbox", { name: "Cari barang" });
    await terblokir();
    expect(await notas(a)).toHaveLength(1);
  }, 30_000);

  it("without a sale in doubt it signs out at once", async () => {
    const { u, keadaan } = await siap("hilang");
    keadaan.putus = false;
    await tambah(u);
    await u.click(screen.getByRole("button", { name: /^Proses/ }));
    await screen.findByTestId("nomor-nota");
    await u.click(screen.getByRole("button", { name: "Keluar" }));
    await screen.findByLabelText(/Email/i);
  }, 30_000);
});

describe("first answer lost, then 'sign in again' (401) on the resend", () => {
  it("the doubt stays: Masuk ulang and Periksa nota ini, the cart locked; after signing in again the same block appears", async () => {
    const { u, a, keadaan } = await siap("lalu401");
    await tambah(u);
    await u.click(screen.getByRole("button", { name: /^Proses/ }));
    await screen.findByText("Masuk ulang");
    expect(screen.getByRole("button", { name: "Periksa nota ini" })).toBeTruthy();
    expect(mati(screen.getByRole("button", { name: "Kosongkan" }))).toBe(true);
    expect(mati(screen.getByLabelText("Qty baris 1"))).toBe(true);
    expect(catatan()).toHaveLength(1);
    keadaan.putus = false;
    await act(async () => { await a.keluar(); });
    await screen.findByLabelText(/Email/i);
    await act(async () => { await a.masuk("kasir@contoh.test", "sandi123"); });
    await screen.findByRole("textbox", { name: "Cari barang" });
    await terblokir();
    await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
    await screen.findByTestId("nomor-nota");
    expect(await notas(a)).toHaveLength(1);
  }, 30_000);

  it.each(["simpan_keranjang", "simpan_nota_kertas"])("%s keeps its doubt too", async (aksi) => {
    const { u } = await siap("lalu401", { aksi });
    await tambah(u);
    if (aksi === "simpan_keranjang") await tambah(u, "HPL-0001", 2);
    else {
      await u.click(screen.getByRole("button", { name: "Nota kertas" }));
      await u.type(screen.getByLabelText("Nomor nota kertas"), "PK-502");
      await u.type(screen.getByLabelText("Tanggal nota kertas"), "2027-02-02");
    }
    await u.click(screen.getByRole("button", { name: /^Proses/ }));
    if (aksi === "simpan_nota_kertas") await setujui(u);
    await screen.findByText("Masuk ulang");
    expect(screen.getByRole("button", { name: "Periksa nota ini" })).toBeTruthy();
    expect(mati(screen.getByRole("button", { name: "Kosongkan" }))).toBe(true);
    expect(catatan()).toHaveLength(1);
  }, 30_000);
});

it("a payload the device itself refuses was never sent: no record is left behind", async () => {
  const { u, a, keadaan } = await siap("hilang");
  await tambah(u);
  // the note is longer than the contract allows (typed past the box's own limit)
  const c = screen.getByLabelText("Catatan nota") as HTMLInputElement;
  c.removeAttribute("maxlength");
  await u.click(c);
  await u.paste("x".repeat(600));
  await u.click(screen.getByRole("button", { name: /^Proses/ }));
  expect((await screen.findByRole("alert")).textContent).toContain("MUATAN_TIDAK_VALID");
  expect(keadaan.kirim).toHaveLength(0);
  expect(catatan()).toEqual([]);
}, 30_000);

describe("Tahan whose answer is lost", () => {
  const TEKS = "Hasil Tahan belum diketahui. Keranjang ini mungkin sudah masuk daftar Ditahan. Tekan Tahan lagi untuk memeriksa.";
  const tombol = (n: string | RegExp) => screen.getByRole("button", { name: n });
  const ditahan = async (a: AdapterPalsu) => (await a.notaDitahan(CV)).map((x) => x.namaTahan);
  const tersambung = async () => {
    act(() => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(mati(tombol("Tahan"))).toBe(false));
  };

  it("held on the server: the cart stays locked and Proses off; the next Tahan sends the same key and payload, so it is held once", async () => {
    const { u, a, keadaan } = await siap("hilang", { aksi: "tahan_nota" });
    await tambah(u, "HPL-0001");
    await tahanDengan(u, "Pak Uji");
    expect(await screen.findByText(TEKS)).toBeTruthy();
    expect(await ditahan(a)).toEqual(["Pak Uji"]);
    keadaan.putus = false;
    await tersambung();
    // it may be in the list already: it is neither sold, changed nor thrown away here
    expect(mati(tombol(/^Proses/))).toBe(true);
    expect(mati(tombol("Kosongkan"))).toBe(true);
    expect(mati(screen.getByRole("textbox", { name: "Cari barang" }))).toBe(true);
    await u.keyboard("{F9}");
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(0);
    // the list is read again once the connection is back
    await waitFor(() => expect(tombol(/^Ditahan/).textContent).toBe("Ditahan (1) (F8)"));
    await u.click(tombol("Tahan"));
    expect(await screen.findByText("Nota ditahan: Pak Uji")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Nama nota ditahan" })).toBeNull();
    expect(await ditahan(a)).toEqual(["Pak Uji"]);
    expect(new Set(keadaan.kirim.map((x) => JSON.stringify(x))).size).toBe(1);
    expect(screen.queryAllByTestId("baris-keranjang")).toHaveLength(0);
    expect(screen.queryByText(TEKS)).toBeNull();
    await tambah(u, "HPL-0001");   // the till is free again
    await u.click(tombol(/^Proses/));
    await screen.findByTestId("nomor-nota");
  }, 30_000);

  it("never written: the next Tahan holds it; a refusal of it gives the cart back, and a later Tahan is a new request", async () => {
    const { u, a, keadaan } = await siap("hilang", { aksi: "tahan_nota", sampai: false });
    await tambah(u, "HPL-0001");
    await tahanDengan(u, "Pak Uji");
    await screen.findByText(TEKS);
    expect(await ditahan(a)).toEqual([]);
    keadaan.putus = false;
    await tersambung();
    vi.spyOn(a, "aksiSekali").mockImplementationOnce(async (ak, _t, kunci) => ({
      ok: false, kode: "SIBUK", pesan: "Sistem sibuk, coba lagi", aksi: ak, kunci, ulangan: false, ref_galat: null, data: null, rincian: null, peringatan: [] }));
    await u.click(tombol("Tahan"));
    expect((await screen.findByRole("alert")).textContent).toContain("SIBUK");
    expect(screen.queryByText(TEKS)).toBeNull();
    expect(mati(tombol(/^Proses/))).toBe(false);
    const lama = new Set(keadaan.kirim.map((x) => x.kunci));
    expect(lama.size).toBe(1);
    await tahanDengan(u, "Bu Uji");
    await screen.findByText("Nota ditahan: Bu Uji");
    expect(lama.has(keadaan.kirim.at(-1)!.kunci)).toBe(false);
    expect(await ditahan(a)).toEqual(["Bu Uji"]);
  }, 30_000);

  it("then 'sign in again' (401): in doubt just the same", async () => {
    const { u, a } = await siap("lalu401", { aksi: "tahan_nota" });
    await tambah(u, "HPL-0001");
    await tahanDengan(u, "Pak Uji");
    expect(await screen.findByText("Masuk ulang")).toBeTruthy();
    expect(screen.getByText(TEKS)).toBeTruthy();
    expect(mati(tombol(/^Proses/))).toBe(true);
    expect(await ditahan(a)).toEqual(["Pak Uji"]);
  }, 30_000);
});
