// [rev 3.56] The answer of Lanjutkan that lands late: after a sign-out, in another cashier's sign-in, or after the page was left. The held cart
// reaches Kasir exactly once, for the cashier who pressed; until then it stays in his list and the next press replays the stored answer on the
// same key. Every name and number is invented.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type Dalam = { pengguna: { uid: string; peran: Record<string, string> }[]; ditahan: { status: string }[] };
const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell
const KASIR = "kasir@contoh.test";
const SENIOR = "senior@contoh.test";
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 }; });
afterEach(() => { vi.useRealTimers(); pengaturanKirim.opsi = {}; });

function Lokasi() {
  const navigate = useNavigate();
  return <><output data-testid="lokasi">{useLocation().pathname}</output><button type="button" onClick={() => void navigate(-1)}>Mundur (peramban)</button></>;
}
const lokasi = () => screen.getByTestId("lokasi").textContent;
const pasang = (a: AdapterPalsu, ke = "/ditahan") => render(
  <MemoryRouter initialEntries={[ke]}>
    <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    <Lokasi />
  </MemoryRouter>,
);
/** The kasir signed in with both drawers open, and one held cart of `toko`: 7 x `kode` for "Pak Contoh". */
async function siap(toko = CV, kode = "LEM-0001") {
  const a = new AdapterPalsu({ sekarang: () => new Date() });
  await a.masuk(KASIR, "sandi123");
  for (const t of [CV, TOKO2]) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  localStorage.setItem("pos:toko", toko);
  const { versi: _v, ...keranjang } = muatanTunai(await satuanDari(a, toko, kode), "7", 1);
  const j = await a.aksiSekali("tahan_nota", toko, kunciBaru(), { versi: 1, nama_tahan: "Pak Contoh", keranjang });
  expect(j.ok, j.kode).toBe(true);
  return a;
}
/** The database does each Lanjutkan at once; the answer of the first one stays on its way until `lepas()`. */
function tahanJawabanPertama(a: AdapterPalsu) {
  const asli = a.aksiSekali.bind(a);
  let lepas!: () => void;
  const tahanan = new Promise<void>((r) => { lepas = r; });
  const kunci: string[] = [];
  a.aksiSekali = async (...x) => {
    const j = await asli(...x);
    if (x[0] === "lanjutkan_nota_ditahan" && kunci.push(x[2]) === 1) await tahanan;
    return j;
  };
  // (what the late answer would do to the screen is drawn inside this act)
  return { kunci, lepas: () => act(async () => { lepas(); await new Promise((r) => setTimeout(r, 100)); }) };
}
const keluar = (a: AdapterPalsu) => act(async () => { await a.keluar(); });
const masuk = async (a: AdapterPalsu, email: string, nama: RegExp) => { await act(async () => { await a.masuk(email, "sandi123"); }); await screen.findByTitle(nama); };
const baris = () => screen.queryAllByTestId("baris-keranjang").map((x) => x.textContent!);
const menu = (u: U, nama: string) => u.click(screen.getByRole("link", { name: nama }));
const tekanLanjutkan = async (u: U) => u.click(await screen.findByRole("button", { name: "Lanjutkan" }));
async function tambah(u: U, kode: string, n: number) {
  const c = await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  await u.type(c, kode);
  await waitFor(() => expect(within(screen.getByRole("listbox", { name: "Hasil cari" })).getAllByRole("option")).toHaveLength(1));
  await u.keyboard("{Enter}");
  await waitFor(() => expect(baris()).toHaveLength(n));
}
/** The cart of 7 x Lem is in Kasir and Kasir can be used; it is sold for 7 x 52.000. */
async function jualLem(u: U, a: AdapterPalsu) {
  await waitFor(() => expect(baris()).toHaveLength(1));
  expect(baris()[0]).toMatch(/Lem.*364\.000/);
  await waitFor(() => expect(screen.getByRole("textbox", { name: "Cari barang" }).closest("[inert]")).toBeNull());
  await u.keyboard("{F9}");
  await screen.findByTestId("nomor-nota");
  expect(a.log.filter((x) => x.aksi === "simpan_nota").map((x) => (x.muatan as { total_tampil: number }).total_tampil)).toEqual([364_000]);
}

describe("another cashier is signed in when the answer of Lanjutkan lands", () => {
  it("one who is not a member of that store: he stays where he is with an empty Kasir; the first cashier's next press brings the cart, once", async () => {
    const u = userEvent.setup();
    const a = await siap(TOKO2, "CAT-0005");
    delete (a as unknown as Dalam).pengguna.find((p) => p.uid === "uid-senior-1")!.peran[TOKO2];
    pasang(a);
    const h = tahanJawabanPertama(a);
    await tekanLanjutkan(u);
    await waitFor(() => expect(h.kunci).toHaveLength(1));
    await keluar(a);
    await masuk(a, SENIOR, /Budi Senior/);
    await h.lepas();
    expect(baris()).toEqual([]);
    expect(lokasi()).toBe("/ditahan");
    expect(screen.queryByText("Pak Contoh")).toBeNull();
    await keluar(a);
    act(() => localStorage.setItem("pos:toko", TOKO2));
    await act(async () => { await a.masuk(KASIR, "sandi123"); });
    await u.selectOptions(await screen.findByRole("combobox", { name: "Toko" }), TOKO2);
    await screen.findByText("Pak Contoh");
    await tekanLanjutkan(u);
    await waitFor(() => expect(baris()).toHaveLength(1));
    expect(lokasi()).toBe("/kasir");
    expect(h.kunci).toHaveLength(2);
    expect(new Set(h.kunci).size).toBe(1);
  }, 60_000);

  it("he took the tab over without a sign-out (a second tab), and the answer lands before the screen is drawn again: nothing reaches his Kasir", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    const h = tahanJawabanPertama(a);
    await tekanLanjutkan(u);
    await waitFor(() => expect(h.kunci).toHaveLength(1));
    await act(async () => { void a.masuk(SENIOR, "sandi123"); await h.lepas(); });
    await screen.findByTitle(/Budi Senior/);
    expect(lokasi()).toBe("/ditahan");
    expect(baris()).toEqual([]);
    await act(async () => { await a.masuk(KASIR, "sandi123"); });
    await screen.findByText("Pak Contoh");
    await tekanLanjutkan(u);
    await jualLem(u, a);
    expect(new Set(h.kunci).size).toBe(1);
  }, 60_000);

  it("one with a cart of his own: his cart and screen stay as they are, and the held cart is not lost", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    const h = tahanJawabanPertama(a);
    await tekanLanjutkan(u);
    await waitFor(() => expect(h.kunci).toHaveLength(1));
    await keluar(a);
    await masuk(a, SENIOR, /Budi Senior/);
    await menu(u, "Kasir");
    await tambah(u, "HPL-0001", 1);
    await h.lepas();
    expect(baris()).toHaveLength(1);
    expect(baris()[0]).toContain("HPL");
    expect(screen.queryByText(/Kasir masih/)).toBeNull();
    await keluar(a);
    await act(async () => { await a.masuk(KASIR, "sandi123"); });
    await u.click(await screen.findByRole("button", { name: "Ditahan (1) (F8)" }));
    await tekanLanjutkan(u);
    await jualLem(u, a);
    expect(new Set(h.kunci).size).toBe(1);
  }, 60_000);
});

describe("the same cashier signed out and in again before the answer lands", () => {
  it("he pressed again and sold the cart: the first answer does not bring it a second time", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    const h = tahanJawabanPertama(a);
    await tekanLanjutkan(u);
    await waitFor(() => expect(h.kunci).toHaveLength(1));
    await keluar(a);
    await act(async () => { await a.masuk(KASIR, "sandi123"); });
    await tekanLanjutkan(u);
    await jualLem(u, a);
    expect(new Set(h.kunci).size).toBe(1);
    const di = lokasi();
    await h.lepas();
    expect(baris()).toEqual([]);
    expect(lokasi()).toBe(di);
  }, 60_000);

  it.each(["Ditahan", "Kasir"])("he has not pressed again (first press on %s) and has another cart: nothing is touched, and the held cart waits in the list", async (dari) => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a, dari === "Kasir" ? "/kasir" : "/ditahan");
    const h = tahanJawabanPertama(a);
    if (dari === "Kasir") await u.click(await screen.findByRole("button", { name: "Ditahan (1) (F8)" }));
    await tekanLanjutkan(u);
    await waitFor(() => expect(h.kunci).toHaveLength(1));
    await keluar(a);
    await act(async () => { await a.masuk(KASIR, "sandi123"); });
    if (dari === "Ditahan") await screen.findByText("Pak Contoh");
    await waitFor(() => expect(screen.getByRole("link", { name: "Kasir" })).toBeTruthy());
    await menu(u, "Kasir");
    await tambah(u, "HPL-0001", 1);
    await h.lepas();
    expect(baris()).toHaveLength(1);
    expect(baris()[0]).toContain("HPL");
    expect(screen.queryByText(/Kasir masih/)).toBeNull();
    await u.click(screen.getByLabelText("Hapus baris 1"));
    await u.click(await screen.findByRole("button", { name: "Ditahan (1) (F8)" }));
    await tekanLanjutkan(u);
    await jualLem(u, a);
    expect(new Set(h.kunci).size).toBe(1);
  }, 60_000);
});

describe("the page or the store was left, without a sign-out", () => {
  it("he went to another page: he stays there, Kasir is free again, and the cart waits in the list for the next press", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    const h = tahanJawabanPertama(a);
    await tekanLanjutkan(u);
    await waitFor(() => expect(h.kunci).toHaveLength(1));
    await menu(u, "Riwayat");
    await waitFor(() => expect(lokasi()).toBe("/riwayat"));
    await h.lepas();
    expect(lokasi()).toBe("/riwayat");
    expect((screen.getByRole("button", { name: "Buka Kasir cepat" }) as HTMLButtonElement).disabled).toBe(false);
    await menu(u, "Kasir");
    await u.click(await screen.findByRole("button", { name: "Ditahan (1) (F8)" }));
    await tekanLanjutkan(u);
    await jualLem(u, a);
    expect(new Set(h.kunci).size).toBe(1);
  }, 60_000);

  it("he went to Kasir and waits there: the cart arrives by itself, once", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    const h = tahanJawabanPertama(a);
    await tekanLanjutkan(u);
    await waitFor(() => expect(h.kunci).toHaveLength(1));
    await menu(u, "Kasir");
    await waitFor(() => expect(lokasi()).toBe("/kasir"));
    await h.lepas();
    await jualLem(u, a);
    expect(h.kunci).toHaveLength(1);
  }, 60_000);

  it("he switched the store: the cart arrives once and is sold in its own store", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    const h = tahanJawabanPertama(a);
    await tekanLanjutkan(u);
    await waitFor(() => expect(h.kunci).toHaveLength(1));
    await u.selectOptions(screen.getByRole("combobox", { name: "Toko" }), TOKO2);
    await screen.findByText("Tidak ada nota ditahan");
    await h.lepas();
    await jualLem(u, a);
    expect([(await a.riwayatHariIni(CV, 10, 0)).length, (await a.riwayatHariIni(TOKO2, 10, 0)).length]).toEqual([1, 0]);
  }, 60_000);
});

it("pressed in Kasir's own list, then the browser's back and pressed again on the Ditahan page: only the newest press hands the cart over", async () => {
  const u = userEvent.setup();
  const a = await siap();
  pasang(a);
  await screen.findByText("Pak Contoh");
  await menu(u, "Kasir");
  const h = tahanJawabanPertama(a);
  await u.click(await screen.findByRole("button", { name: "Ditahan (1) (F8)" }));
  await tekanLanjutkan(u);
  await waitFor(() => expect(h.kunci).toHaveLength(1));
  await u.click(screen.getByRole("button", { name: "Mundur (peramban)" }));
  await waitFor(() => expect(lokasi()).toBe("/ditahan"));
  await tekanLanjutkan(u);
  await waitFor(() => expect(baris()).toHaveLength(1));
  expect(lokasi()).toBe("/kasir");
  await h.lepas();
  expect(baris()).toHaveLength(1);
  expect(screen.queryByText(/Kasir masih/)).toBeNull();
  expect(new Set(h.kunci).size).toBe(1);
}, 60_000);

it("a red money box in Kasir refuses the next press on this device: the kept key is not dropped, so the press after it still brings the cart", async () => {
  const u = userEvent.setup();
  const a = await siap();
  pasang(a);
  const h = tahanJawabanPertama(a);
  await tekanLanjutkan(u);
  await waitFor(() => expect(h.kunci).toHaveLength(1));
  await menu(u, "Riwayat");
  await h.lepas();
  await menu(u, "Kasir");
  const uang = await screen.findByLabelText("Uang diterima") as HTMLInputElement;
  await u.type(uang, "12,5");
  await u.tab();
  await u.click(await screen.findByRole("button", { name: "Ditahan (1) (F8)" }));
  await tekanLanjutkan(u);
  await within(await screen.findByRole("dialog", { name: "Nota ditahan" })).findByRole("alert");
  expect(h.kunci).toHaveLength(1);   // nothing was sent
  await u.click(screen.getByRole("button", { name: "Tutup" }));
  await u.clear(uang);
  await u.tab();
  await u.click(screen.getByRole("button", { name: /^Ditahan \(/ }));
  await tekanLanjutkan(u);
  await jualLem(u, a);
  expect(new Set(h.kunci).size).toBe(1);
}, 60_000);
