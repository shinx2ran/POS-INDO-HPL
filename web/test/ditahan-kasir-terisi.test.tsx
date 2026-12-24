// [rev 3.56] Lanjutkan uses the held cart up in the database, so it is sent only while Kasir can take the cart, and when Kasir turns out to hold
// work at the answer the key is kept: the cart stays in the list with a note and the next press brings it, once. Here: a sale in doubt before
// Kasir was opened, and a press in Kasir's own list (F8) whose answer lands after another page has filled Kasir. Every name and number is invented.
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { catatRagu, daftarRagu } from "../src/data/ragu.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell
const UID = "uid-kasir-1";
const CATATAN = "Belum masuk ke Kasir. Tekan Lanjutkan lagi.";
const MENUNGGU = "Kasir masih menunggu kepastian satu nota. Buka Kasir, lalu tekan Periksa nota ini.";
const ISI = "Kasir masih berisi pekerjaan yang belum selesai. Proses, tahan, atau kosongkan dulu.";
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 }; });
afterEach(() => { vi.useRealTimers(); pengaturanKirim.opsi = {}; });

function Lokasi() {
  const navigate = useNavigate();
  return <><output data-testid="lokasi">{useLocation().pathname}</output><button type="button" onClick={() => void navigate(-1)}>Mundur (peramban)</button></>;
}
const lokasi = () => screen.getByTestId("lokasi").textContent;
/** One load of the page: what was on the screen before it is gone, the storages and the backend stay. */
const pasang = async (a: AdapterPalsu, ke: string) => {
  cleanup();
  render(
    <MemoryRouter initialEntries={[ke]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
      <Lokasi />
    </MemoryRouter>,
  );
  await screen.findByRole("link", { name: "Kasir" });
};
/** The kasir signed in, both drawers open, two held carts of the CV: 7 x Lem for "Pak Contoh" (364.000), 2 x HPL for "Bu Lain" (370.000). */
async function siap() {
  const a = new AdapterPalsu({ sekarang: () => new Date() });
  await a.masuk("kasir@contoh.test", "sandi123");
  expect(a.penggunaKini()).toBe(UID);
  for (const t of [CV, TOKO2]) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  localStorage.setItem("pos:toko", CV);
  for (const [nama, kode, n] of [["Pak Contoh", "LEM-0001", "7"], ["Bu Lain", "HPL-0001", "2"]] as const) {
    const { versi: _v, ...keranjang } = muatanTunai(await satuanDari(a, CV, kode), n, 1);
    const j = await a.aksiSekali("tahan_nota", CV, kunciBaru(), { versi: 1, nama_tahan: nama, keranjang });
    expect(j.ok, j.kode).toBe(true);
  }
  return a;
}
/** The database does each Lanjutkan at once; the answers of the first `n` stay on their way until `lepas(i)`. `kunci`: the keys sent. */
function tahanJawaban(a: AdapterPalsu, n = 1) {
  const asli = a.aksiSekali.bind(a);
  const buka: (() => void)[] = [];
  const tahanan = Array.from({ length: n }, () => new Promise<void>((r) => { buka.push(r); }));
  const kunci: string[] = [];
  a.aksiSekali = async (...x) => {
    const j = await asli(...x);
    if (x[0] === "lanjutkan_nota_ditahan") await tahanan[kunci.push(x[2]) - 1];
    return j;
  };
  // (what the late answer would do to the screen is drawn inside this act)
  return { kunci, lepas: (i = 0) => act(async () => { buka[i]!(); await new Promise((r) => setTimeout(r, 100)); }) };
}
const baris = () => screen.queryAllByTestId("baris-keranjang").map((x) => x.textContent!);
const menu = (u: U, nama: string) => u.click(screen.getByRole("link", { name: nama }));
/** The rows of held carts under `di` (the Ditahan page or Kasir's dialog), from the top. */
const isiDaftar = (di: HTMLElement) => within(di).queryAllByRole("button", { name: "Lanjutkan" }).map((t) => t.closest("li")!.textContent!);
const halaman = () => document.querySelector("main")!;
const dialog = () => screen.findByRole("dialog", { name: "Nota ditahan" });
const tekan = async (u: U, di: HTMLElement, nama: string) =>
  u.click(within((await within(di).findByText(nama)).closest("li")!).getByRole("button", { name: "Lanjutkan" }));
const bukaF8 = async (u: U) => { await u.click(await screen.findByRole("button", { name: /^Ditahan .*\(F8\)$/ })); return dialog(); };
/** The cart of 7 x Lem, and nothing else, is in Kasir; it is sold for 7 x 52.000. */
async function jualLem(u: U, a: AdapterPalsu) {
  await waitFor(() => expect(baris()).toHaveLength(1));
  expect(baris()[0]).toMatch(/Lem.*364\.000/);
  await waitFor(() => expect(screen.getByRole("textbox", { name: "Cari barang" }).closest("[inert]")).toBeNull());
  await u.keyboard("{F9}");
  await waitFor(() => expect(lokasi()).toMatch(/^\/cetak/));
  await screen.findByTestId("nomor-nota");
  expect((await a.riwayatHariIni(CV, 10, 0)).filter((n) => n.total === 364_000)).toHaveLength(1);
}
/** Pak Contoh is nowhere any more: not in the database's list, not on the page. */
async function sudahHabis(u: U, a: AdapterPalsu) {
  expect((await a.notaDitahan(CV)).map((d) => d.namaTahan)).not.toContain("Pak Contoh");
  await menu(u, "Ditahan");
  await screen.findByRole("heading", { name: "Nota ditahan" });
  await waitFor(() => expect(screen.queryByText("Memuat…")).toBeNull());
  expect(isiDaftar(halaman()).filter((t) => t.includes("Pak Contoh"))).toEqual([]);
}

/** Another tab of this device writes, or drops, a sale in doubt of `uid`. */
function raguTabLain(uid: string, ada: boolean) {
  act(() => {
    if (ada) catatRagu(uid, { aksi: "simpan_nota", toko: CV, tokos: [CV], kunci: "kunci-tab-lain", muatan: { versi: 1 }, baris: 1, total: 185_000, waktu: FEB.toISOString() });
    else localStorage.removeItem(`pos:ragu:${uid}:kunci-tab-lain`);
    window.dispatchEvent(new StorageEvent("storage", { key: `pos:ragu:${uid}:kunci-tab-lain` }));
  });
}

describe("a sale in doubt, and Kasir was not opened since the page was loaded", () => {
  it("loaded again on Ditahan: Lanjutkan is refused before anything is sent; after Periksa in Kasir the cart comes in, once", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const asli = a.aksiSekali.bind(a);
    let hilang = true;
    a.aksiSekali = async (...x) => { const j = await asli(...x); if (x[0] === "simpan_nota" && hilang) throw new GalatTransport("Failed to fetch"); return j; };
    await pasang(a, "/kasir");
    const c = await screen.findByRole("textbox", { name: "Cari barang" });
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await u.type(c, "HPL-0001");
    await waitFor(() => expect(within(screen.getByRole("listbox", { name: "Hasil cari" })).getAllByRole("option")).toHaveLength(1));
    await u.keyboard("{Enter}");
    await waitFor(() => expect(baris()).toHaveLength(1));
    await u.keyboard("{F9}");
    await screen.findByText(/Hasil simpan belum diketahui/);
    hilang = false;
    const h = tahanJawaban(a, 0);

    await pasang(a, "/ditahan");
    await tekan(u, halaman(), "Pak Contoh");
    expect(await within(halaman()).findByText(MENUNGGU)).toBeTruthy();
    expect(h.kunci).toEqual([]);
    expect(lokasi()).toBe("/ditahan");
    expect(isiDaftar(halaman())).toHaveLength(2);
    expect(within(halaman()).queryByText(CATATAN)).toBeNull();   // nothing was asked for
    expect((await a.notaDitahan(CV)).map((d) => d.namaTahan).sort()).toEqual(["Bu Lain", "Pak Contoh"]);

    await u.click(within(halaman()).getByRole("button", { name: "Buka Kasir" }));
    await u.click(await screen.findByRole("button", { name: "Periksa nota ini" }));
    await screen.findByTestId("nomor-nota");   // it was saved, for 185.000
    expect(daftarRagu(UID)).toEqual([]);
    await menu(u, "Ditahan");
    await tekan(u, halaman(), "Pak Contoh");
    await jualLem(u, a);
    expect(h.kunci).toHaveLength(1);
    expect((await a.riwayatHariIni(CV, 10, 0)).map((n) => n.total).sort()).toEqual([185_000, 364_000]);
    await sudahHabis(u, a);
  }, 60_000);

  it("the doubt is settled in another tab: the refusal goes by itself and the next press brings the cart", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const h = tahanJawaban(a, 0);
    raguTabLain(UID, true);
    await pasang(a, "/ditahan");
    await tekan(u, halaman(), "Pak Contoh");
    await within(halaman()).findByText(MENUNGGU);
    raguTabLain(UID, false);
    expect(within(halaman()).queryByText(MENUNGGU)).toBeNull();
    expect(h.kunci).toEqual([]);
    await tekan(u, halaman(), "Pak Contoh");
    await jualLem(u, a);
    expect(h.kunci).toHaveLength(1);
  }, 60_000);

  it("Koreksi nota in Riwayat is refused the same way", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const n = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(await satuanDari(a, CV, "LEM-0001"), "1", 52_000));
    raguTabLain(UID, true);
    await pasang(a, "/riwayat");
    await u.click(await screen.findByText((n.data as { nota: { nomor: string } }).nota.nomor));
    await u.click(await screen.findByRole("button", { name: "Koreksi nota" }));
    expect(await screen.findByText(MENUNGGU)).toBeTruthy();
    expect(lokasi()).toBe("/riwayat");
  }, 60_000);

  it("a sale in doubt of another user of this device does not stop him", async () => {
    const u = userEvent.setup();
    const a = await siap();
    raguTabLain("uid-senior-1", true);
    await pasang(a, "/ditahan");
    await tekan(u, halaman(), "Pak Contoh");
    await jualLem(u, a);
  }, 60_000);
});

describe("Kasir got work while the Lanjutkan of the Ditahan page was on its way", () => {
  it.each(["Ditahan", "Kasir"])("the cashier is on %s when the answer lands: nothing is handed over, the row says so, and the next press brings the cart", async (di) => {
    const u = userEvent.setup();
    const a = await siap();
    await pasang(a, "/ditahan");
    const h = tahanJawaban(a);
    await tekan(u, halaman(), "Pak Contoh");
    await waitFor(() => expect(h.kunci).toHaveLength(1));
    if (di === "Kasir") { await menu(u, "Kasir"); await waitFor(() => expect(lokasi()).toBe("/kasir")); }
    raguTabLain(UID, true);
    await h.lepas();
    expect(baris()).toEqual([]);
    expect((await a.notaDitahan(CV)).map((d) => d.namaTahan)).toEqual(["Bu Lain"]);   // the database has used it up: only the kept key brings it back
    if (di === "Kasir") await menu(u, "Ditahan");
    else expect(within(halaman()).getByText(MENUNGGU)).toBeTruthy();
    expect(lokasi()).toBe("/ditahan");
    await waitFor(() => expect(isiDaftar(halaman())).toHaveLength(2));
    expect(isiDaftar(halaman())[0]).toMatch(/^Pak Contoh.*Belum masuk ke Kasir\. Tekan Lanjutkan lagi\./);
    expect(within(halaman()).getAllByText(CATATAN)).toHaveLength(1);
    raguTabLain(UID, false);
    await tekan(u, halaman(), "Pak Contoh");
    await jualLem(u, a);
    expect(h.kunci).toHaveLength(2);
    expect(new Set(h.kunci).size).toBe(1);
    await sudahHabis(u, a);
  }, 60_000);
});

describe("a Lanjutkan of Kasir's own list (F8) is still on its way when another page fills Kasir", () => {
  /** In Kasir's list Lanjutkan on Pak Contoh was pressed (no answer yet), then the browser's back button: `dari` is on show again. */
  async function tekanLaluMundur(u: U, a: AdapterPalsu, dari: string, n = 1) {
    await pasang(a, dari);
    const h = tahanJawaban(a, n);
    await menu(u, "Kasir");
    await tekan(u, await bukaF8(u), "Pak Contoh");
    await waitFor(() => expect(h.kunci).toHaveLength(1));
    await u.click(screen.getByRole("button", { name: "Mundur (peramban)" }));
    await waitFor(() => expect(lokasi()).toBe(dari));
    return h;
  }
  /** Kasir's list is still open and says that Pak Contoh waits; Lanjutkan is off while Kasir holds work. */
  async function menungguDiF8() {
    const d = await dialog();
    expect(isiDaftar(d)[0]).toMatch(/^Pak Contoh.*Belum masuk ke Kasir\. Tekan Lanjutkan lagi\./);
    expect(within(d).getAllByRole("button", { name: "Lanjutkan" }).every((t) => (t as HTMLButtonElement).disabled)).toBe(true);
    return d;
  }

  it("a second held cart from the Ditahan page: it stays in Kasir, the first one waits in the list and is brought by the next press", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const h = await tekanLaluMundur(u, a, "/ditahan");
    await tekan(u, halaman(), "Bu Lain");
    await waitFor(() => expect(baris()).toHaveLength(1));
    expect(lokasi()).toBe("/kasir");
    await h.lepas();
    expect(baris()).toHaveLength(1);
    expect(baris()[0]).toMatch(/HPL.*370\.000/);
    expect(screen.queryByText(ISI)).toBeNull();   // Kasir was not sent a cart it had to refuse
    const d = await menungguDiF8();
    expect(isiDaftar(d)).toHaveLength(1);   // Bu Lain is in Kasir, not in the list
    await u.click(within(d).getByRole("button", { name: "Tutup" }));
    await u.click(screen.getByRole("button", { name: "Kosongkan" }));
    await waitFor(() => expect(baris()).toEqual([]));
    await menu(u, "Ditahan");
    await within(halaman()).findByText(CATATAN);
    expect(isiDaftar(halaman())).toHaveLength(1);
    await tekan(u, halaman(), "Pak Contoh");
    await jualLem(u, a);
    expect(h.kunci).toHaveLength(3);
    expect(h.kunci[2]).toBe(h.kunci[0]);
    await sudahHabis(u, a);
  }, 60_000);

  it("a Koreksi from Riwayat: it is not replaced, and the held cart is brought from the F8 list after it", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const n = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(await satuanDari(a, CV, "HPL-0001"), "1", 185_000));
    const h = await tekanLaluMundur(u, a, "/riwayat");
    await u.click(await screen.findByText((n.data as { nota: { nomor: string } }).nota.nomor));
    await u.click(await screen.findByRole("button", { name: "Koreksi nota" }));
    await waitFor(() => expect(baris()).toHaveLength(1));
    await h.lepas();
    expect(baris()).toHaveLength(1);
    expect(baris()[0]).toMatch(/HPL.*185\.000/);
    expect(screen.getByRole("button", { name: "Proses koreksi (F9)" })).toBeTruthy();
    await u.click(within(await menungguDiF8()).getByRole("button", { name: "Tutup" }));
    await u.click(screen.getByRole("button", { name: "Kosongkan" }));
    await waitFor(() => expect(baris()).toEqual([]));
    await tekan(u, await bukaF8(u), "Pak Contoh");
    await jualLem(u, a);
    expect(h.kunci).toHaveLength(2);
    expect(new Set(h.kunci).size).toBe(1);
    await sudahHabis(u, a);
  }, 60_000);

  it("both answers are on their way and the first one lands first: Kasir is reserved for the cart of the page, and neither is lost", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const h = await tekanLaluMundur(u, a, "/ditahan", 2);
    await tekan(u, halaman(), "Bu Lain");
    await waitFor(() => expect(h.kunci).toHaveLength(2));
    await h.lepas(0);
    expect(baris()).toEqual([]);
    expect(within(halaman()).getAllByText(CATATAN)).toHaveLength(1);
    await h.lepas(1);
    await waitFor(() => expect(baris()).toHaveLength(1));
    expect(baris()[0]).toMatch(/HPL.*370\.000/);
    await u.click(within(await menungguDiF8()).getByRole("button", { name: "Tutup" }));
    await u.click(screen.getByRole("button", { name: "Kosongkan" }));
    await waitFor(() => expect(baris()).toEqual([]));
    await tekan(u, await bukaF8(u), "Pak Contoh");
    await jualLem(u, a);
    await sudahHabis(u, a);
  }, 60_000);

  it("both answers land at the same moment: one cart is in Kasir, the other one waits in the list", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const h = await tekanLaluMundur(u, a, "/ditahan", 2);
    await tekan(u, halaman(), "Bu Lain");
    await waitFor(() => expect(h.kunci).toHaveLength(2));
    await act(async () => { void h.lepas(1); void h.lepas(0); await new Promise((r) => setTimeout(r, 150)); });
    await waitFor(() => expect(baris()).toHaveLength(1));
    expect(baris()[0]).toMatch(/HPL.*370\.000/);
    expect(isiDaftar(await menungguDiF8())).toHaveLength(1);
  }, 60_000);
});
