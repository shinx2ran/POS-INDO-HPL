// [rev 3.56] A held cart whose Lanjutkan was not delivered to Kasir, after the tab was loaded again (F5, a crash): the key is kept in this tab, the
// row is at the top of its store's list with a note, and the next press of the same cashier replays the stored answer. One cart, one nota.
// Every name and number is invented.
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { CV, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell
const KASIR = "kasir@contoh.test";
const SENIOR = "senior@contoh.test";
const CATATAN = "Belum masuk ke Kasir. Tekan Lanjutkan lagi.";
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

/** One load of the page: the modules of the app are new, so nothing kept in memory is left; the storages and the backend `a` stay. */
async function muatHalaman() {
  vi.resetModules();
  const { App } = await import("../src/App.tsx");
  const { PenyediaApp } = await import("../src/konteks.tsx");
  const { pengaturanKirim } = await import("../src/komponen/kirim.ts");
  pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 };
  return (a: AdapterPalsu, ke = "/ditahan") => {
    cleanup();
    render(
      <MemoryRouter initialEntries={[ke]}>
        <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
      </MemoryRouter>,
    );
  };
}
const muatUlang = async (a: AdapterPalsu, ke?: string) => { cleanup(); (await muatHalaman())(a, ke); };
async function tahan(a: AdapterPalsu, nama: string, toko = CV, kode = "LEM-0001") {
  const { versi: _v, ...keranjang } = muatanTunai(await satuanDari(a, toko, kode), "7", 1);
  const j = await a.aksiSekali("tahan_nota", toko, kunciBaru(), { versi: 1, nama_tahan: nama, keranjang: { ...keranjang, tampil: { proyek: "Rumah Uji", tukang: null } } });
  expect(j.ok, j.kode).toBe(true);
}
/** The kasir signed in with both drawers open; "Bu Lain" was held first, then 7 x Lem for "Pak Contoh". */
async function siap() {
  const a = new AdapterPalsu({ sekarang: () => new Date() });
  await a.masuk(KASIR, "sandi123");
  for (const t of [CV, TOKO2]) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  localStorage.setItem("pos:toko", CV);
  await tahan(a, "Bu Lain", CV, "HPL-0001");
  await tahan(a, "Pak Contoh");
  return a;
}
/** What becomes of the Lanjutkan requests: "ok"; "hilang": the database does it, no answer arrives; "putus": it never arrives. `kunci`: the keys sent. */
function jalur(a: AdapterPalsu, mode: "ok" | "hilang" | "putus") {
  const s = { mode, kunci: [] as string[] };
  const asli = a.aksiSekali.bind(a);
  a.aksiSekali = async (...x) => {
    if (x[0] !== "lanjutkan_nota_ditahan") return asli(...x);
    s.kunci.push(x[2]);
    if (s.mode === "putus") throw new GalatTransport("Failed to fetch");
    const j = await asli(...x);
    if (s.mode === "hilang") throw new GalatTransport("Failed to fetch");
    return j;
  };
  return s;
}
const baris = () => screen.queryAllByTestId("baris-keranjang").map((x) => x.textContent!);
/** The rows of the list of held carts, from the top. */
const isiDaftar = () => screen.getAllByRole("button", { name: "Lanjutkan" }).map((t) => t.closest("li")!.textContent!);
const tekan = async (u: U, nama: string, tombol = "Lanjutkan") =>
  u.click(within((await screen.findByText(nama)).closest("li")!).getByRole("button", { name: tombol }));
const tersimpan = () => Object.keys(sessionStorage).filter((k) => k.startsWith("pos:ditahan:"));
/** "Pak Contoh" was pressed and its answer did not arrive. */
async function tekanTanpaJawaban(u: U, a: AdapterPalsu, mode: "hilang" | "putus" = "hilang") {
  await muatUlang(a);
  const s = jalur(a, mode);
  await tekan(u, "Pak Contoh");
  await screen.findByText("Tidak ada koneksi");
  s.mode = "ok";
  return s;
}
/** The cart of 7 x Lem is in Kasir; it is sold for 7 x 52.000, as the only nota. */
async function jualLem(u: U, a: AdapterPalsu) {
  await waitFor(() => expect(baris()).toHaveLength(1));
  expect(baris()[0]).toMatch(/Lem.*364\.000/);
  await waitFor(() => expect(screen.getByRole("textbox", { name: "Cari barang" }).closest("[inert]")).toBeNull());
  await u.keyboard("{F9}");
  await screen.findByTestId("nomor-nota");
  expect((await a.riwayatHariIni(CV, 10, 0)).map((n) => n.total)).toEqual([364_000]);
}

describe("the tab is loaded again before the second press", () => {
  it("the answer never arrived: the cart is at the top with the note, the next press brings it on the same key, and it is gone after that", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const s = await tekanTanpaJawaban(u, a);
    expect((await a.notaDitahan(CV)).map((d) => d.namaTahan)).toEqual(["Bu Lain"]);   // the database has used it up
    await muatUlang(a);
    await screen.findByText("Bu Lain");
    expect(isiDaftar()).toHaveLength(2);
    expect(isiDaftar()[0]).toMatch(/^Pak ContohProyek: Rumah Uji.*· 1 barisBelum masuk ke Kasir\. Tekan Lanjutkan lagi\./);
    expect(isiDaftar()[1]).toMatch(/^Bu Lain/);
    expect(screen.getAllByText(CATATAN)).toHaveLength(1);
    await tekan(u, "Pak Contoh");
    await jualLem(u, a);
    expect(new Set(s.kunci).size).toBe(1);
    expect(tersimpan()).toEqual([]);
    await muatUlang(a);
    await screen.findByText("Bu Lain");
    expect(screen.queryByText("Pak Contoh")).toBeNull();
    expect(screen.queryByText(CATATAN)).toBeNull();
  }, 60_000);

  it("the tab died while the request was on its way: the same, from Kasir's own list", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await muatUlang(a);
    const asli = a.aksiSekali.bind(a);
    const kunci: string[] = [];
    a.aksiSekali = async (...x) => {
      const j = await asli(...x);
      if (x[0] === "lanjutkan_nota_ditahan" && kunci.push(x[2]) === 1) await new Promise(() => {});
      return j;
    };
    await tekan(u, "Pak Contoh");
    await waitFor(() => expect(kunci).toHaveLength(1));
    expect(screen.queryByText(CATATAN)).toBeNull();   // still being answered: nothing to press again yet
    await muatUlang(a, "/kasir");
    await u.click(await screen.findByRole("button", { name: "Ditahan (2) (F8)" }));
    await screen.findByRole("dialog", { name: "Nota ditahan" });
    expect(isiDaftar()[0]).toContain(`Pak Contoh`);
    expect(isiDaftar()[0]).toContain(CATATAN);
    await tekan(u, "Pak Contoh");
    await jualLem(u, a);
    expect(new Set(kunci).size).toBe(1);
  }, 60_000);

  it("the cashier went to another page and the answer landed there: Ditahan tells him, before and after the reload", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await muatUlang(a);
    const asli = a.aksiSekali.bind(a);
    let lepas!: () => void;
    const tahanan = new Promise<void>((r) => { lepas = r; });
    const kunci: string[] = [];
    a.aksiSekali = async (...x) => { const j = await asli(...x); if (x[0] === "lanjutkan_nota_ditahan" && kunci.push(x[2]) === 1) await tahanan; return j; };
    await tekan(u, "Pak Contoh");
    await waitFor(() => expect(kunci).toHaveLength(1));
    await u.click(screen.getByRole("link", { name: "Riwayat" }));
    await screen.findByText("Belum ada nota");
    await act(async () => { lepas(); await new Promise((r) => setTimeout(r, 50)); });
    await u.click(screen.getByRole("link", { name: "Ditahan" }));
    await screen.findByText("Bu Lain");
    expect(isiDaftar()[0]).toMatch(/^Pak Contoh.*Belum masuk ke Kasir\. Tekan Lanjutkan lagi\./);
    expect(baris()).toEqual([]);
    await muatUlang(a);
    await screen.findByText("Bu Lain");
    expect(isiDaftar()[0]).toMatch(/^Pak Contoh.*Belum masuk ke Kasir\. Tekan Lanjutkan lagi\./);
    await tekan(u, "Pak Contoh");
    await jualLem(u, a);
    expect(new Set(kunci).size).toBe(1);
  }, 60_000);

  it("the list cannot be read (no connection): the waiting cart is shown all the same", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await tekanTanpaJawaban(u, a);
    const baca = vi.spyOn(a, "notaDitahan").mockRejectedValue(new GalatTransport("Failed to fetch"));
    await muatUlang(a);
    await screen.findByText("Tidak ada koneksi");
    expect(isiDaftar()).toHaveLength(1);
    expect(isiDaftar()[0]).toContain(CATATAN);
    baca.mockRestore();
    await tekan(u, "Pak Contoh");
    await jualLem(u, a);
  }, 60_000);

  it("the other store's list does not show it", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await tekanTanpaJawaban(u, a);
    localStorage.setItem("pos:toko", TOKO2);
    await muatUlang(a);
    await screen.findByText("Tidak ada nota ditahan");
    expect(screen.queryByText("Pak Contoh")).toBeNull();
    await u.selectOptions(screen.getByRole("combobox", { name: "Toko" }), CV);
    await screen.findByText(CATATAN);
    expect(isiDaftar()[0]).toContain("Pak Contoh");
  }, 60_000);
});

describe("another user on the same tab", () => {
  it("sees nothing of it, also when the kept record is found under his own name; the cashier who pressed finds it after his next sign-in", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const s = await tekanTanpaJawaban(u, a);
    const uidKasir = a.penggunaKini()!;
    await act(async () => { await a.keluar(); });
    await a.masuk(SENIOR, "sandi123");
    expect(tersimpan()).toHaveLength(1);
    const nama = tersimpan()[0]!;
    sessionStorage.setItem(nama.replace(uidKasir, a.penggunaKini()!), sessionStorage.getItem(nama)!);   // the uid inside is checked too
    await muatUlang(a);
    await screen.findByText("Bu Lain");
    expect(screen.queryByText("Pak Contoh")).toBeNull();
    expect(screen.queryByText(CATATAN)).toBeNull();
    await act(async () => { await a.keluar(); });
    await act(async () => { await a.masuk(KASIR, "sandi123"); });
    await tekan(u, "Pak Contoh");
    await jualLem(u, a);
    expect(new Set(s.kunci).size).toBe(1);
  }, 60_000);
});

describe("when the kept copy goes, and what it holds", () => {
  it("the request never arrived and the cart was sold at another till: the refusal is shown, and the row and the kept copy go", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await tekanTanpaJawaban(u, a, "putus");
    const id = (await a.notaDitahan(CV)).find((d) => d.namaTahan === "Pak Contoh")!.id;
    await a.aksiSekali("lanjutkan_nota_ditahan", CV, kunciBaru(), { versi: 1, nota_ditahan_id: id, status: "dilanjutkan" });
    await muatUlang(a);
    await screen.findByText(CATATAN);
    await tekan(u, "Pak Contoh");
    expect((await screen.findByRole("alert")).textContent).toContain("Nota tahan sudah dilanjutkan atau dibuang");
    await waitFor(() => expect(screen.queryByText("Pak Contoh")).toBeNull());
    expect(baris()).toEqual([]);
    expect(tersimpan()).toEqual([]);
  }, 60_000);

  it("the request never arrived and the cart is still held: it is moved to the top, once, and Buang ends it", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await tekanTanpaJawaban(u, a, "putus");
    expect(isiDaftar()[1]).toContain(CATATAN);   // no row moves under the cashier's finger; the order is made at the next read
    await muatUlang(a);
    await screen.findByText("Bu Lain");
    expect(isiDaftar().map((t) => t.slice(0, 7))).toEqual(["Pak Con", "Bu Lain"]);
    await tekan(u, "Pak Contoh", "Buang");
    await waitFor(() => expect(screen.queryByText("Pak Contoh")).toBeNull());
    expect(tersimpan()).toEqual([]);
    expect((await a.notaDitahan(CV)).map((d) => d.namaTahan)).toEqual(["Bu Lain"]);
  }, 60_000);

  it("only the key and what the row shows are kept, not the lines and prices of the cart", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const s = await tekanTanpaJawaban(u, a);
    expect(tersimpan()).toHaveLength(1);
    const x = JSON.parse(sessionStorage.getItem(tersimpan()[0]!)!) as Record<string, unknown>;
    expect(x).toMatchObject({ uid: a.penggunaKini(), toko: CV, kunci: s.kunci[0], d: { namaTahan: "Pak Contoh", keterangan: "Proyek: Rumah Uji", jumlahBaris: 1 } });
    expect(Object.keys(x.d as object).sort()).toEqual(["dibuatPada", "id", "jumlahBaris", "keterangan", "namaTahan"]);
  }, 60_000);

  it("a storage that refuses writes: the copy in memory still brings the cart, with the note", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const asli = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.startsWith("pos:ditahan")) throw new DOMException("full", "QuotaExceededError");
      asli.call(this, k, v);
    });
    const s = await tekanTanpaJawaban(u, a);
    expect(tersimpan()).toEqual([]);
    await u.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(() => expect(isiDaftar()[0]).toContain(CATATAN));
    await tekan(u, "Pak Contoh");
    await jualLem(u, a);
    expect(new Set(s.kunci).size).toBe(1);
  }, 60_000);
});

// A copied tab ("Duplicate") and a browser that restores an older copy of the tab have the key too, after the cart was already delivered.
describe("a second copy of the kept key", () => {
  it("restored after the cart was sold: the row does not come back", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await tekanTanpaJawaban(u, a);
    const nama = tersimpan()[0]!;
    const salinan = sessionStorage.getItem(nama)!;
    await tekan(u, "Pak Contoh");
    await jualLem(u, a);
    sessionStorage.setItem(nama, salinan);
    await muatUlang(a);
    await screen.findByText("Bu Lain");
    expect(screen.queryByText("Pak Contoh")).toBeNull();
  }, 60_000);

  it("in a copied tab that was open meanwhile: its press is refused, and Kasir stays empty", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await tekanTanpaJawaban(u, a);
    const nama = tersimpan()[0]!;
    const salinan = sessionStorage.getItem(nama)!;
    const tabLain = await muatHalaman();
    tabLain(a);
    await screen.findByText(CATATAN);
    await muatUlang(a);   // the first tab
    await tekan(u, "Pak Contoh");
    await jualLem(u, a);
    sessionStorage.setItem(nama, salinan);   // (each tab has its own sessionStorage)
    tabLain(a);
    await tekan(u, "Pak Contoh");
    expect((await screen.findByRole("alert")).textContent).toContain("Nota tahan sudah dilanjutkan atau dibuang");
    await waitFor(() => expect(screen.queryByText("Pak Contoh")).toBeNull());
    expect(baris()).toEqual([]);
    expect(await a.riwayatHariIni(CV, 10, 0)).toHaveLength(1);
  }, 60_000);
});
