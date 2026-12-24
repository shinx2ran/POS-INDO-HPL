// The quick Kasir (Kerangka): a floating "Kasir" button on every signed-in page but Kasir and the print view, and the REAL Kasir
// screen as a slide-over panel. One Kasir instance only (the page and the panel show the same cart), the page under the panel is
// inert, Kasir's keys work only where it is on show, the screen lock covers the panel, and a sale saved in the panel prints and
// returns to the page it was opened over. Every name and number is invented.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation, useNavigate } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import type { ModeKoreksi } from "../src/hal/Kasir.tsx";
import { CV, SEKARANG, TOKO2, tahanDengan } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;

/** The current path, so a test can say where the cashier is. */
function Lokasi() {
  const l = useLocation();
  return <><output data-testid="lokasi">{l.pathname}{l.search}</output><output data-testid="state-lokasi">{JSON.stringify(l.state ?? null)}</output></>;
}
/** Lets a test arrive on a page with a router state the way a browser back/forward replay does (no button of the app pressed). */
let pindah: ((ke: string, state: unknown) => void) | null = null;
function Pindah() {
  const navigate = useNavigate();
  pindah = (ke, state) => navigate(ke, { state });
  return null;
}

function pasang(a: AdapterPalsu, awal = "/riwayat") {
  return render(
    <MemoryRouter initialEntries={[awal]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
      <Lokasi />
      <Pindah />
    </MemoryRouter>,
  );
}
async function masuk() {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("kasir@contoh.test", "sandi123");
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
const lokasi = () => screen.getByTestId("lokasi").textContent;
const tombol = () => screen.getByRole("button", { name: "Buka Kasir cepat" });
const panel = () => screen.queryByRole("dialog", { name: "Kasir cepat" });
const kotakCari = () => screen.getByRole("textbox", { name: "Cari barang" });
/** Every item search box in the document, hidden or not: there must never be two Kasir screens mounted. */
const jumlahKasir = () => document.querySelectorAll('[aria-label="Cari barang"]').length;
const saves = (a: AdapterPalsu) => a.log.filter((x) => x.aksi === "simpan_nota");

async function bukaPanel(u: U) {
  await u.click(tombol());
  return screen.findByRole("dialog", { name: "Kasir cepat" });
}
/** Types a search in the open panel and adds the first result. */
async function tambah(u: U, teks: string, baris: number) {
  await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  await u.type(kotakCari(), teks);
  await screen.findAllByRole("option", { name: new RegExp(teks, "i") });
  await u.keyboard("{Enter}");
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(baris));
}

afterEach(() => vi.useRealTimers());

describe("the quick-Kasir button", () => {
  it("is on a page like Riwayat, with its label, title (F7) and no badge for an empty cart", async () => {
    pasang(await masuk());
    await screen.findByRole("table", { name: "Daftar nota" });
    const b = tombol();
    expect(b.title).toContain("F7");
    expect(b.textContent).toContain("Kasir");
    expect(screen.queryByTestId("lencana-kasir-cepat")).toBeNull();
    expect(jumlahKasir()).toBe(0);   // Kasir is not mounted until it is needed
  });

  it("is absent on /kasir and on the print view", async () => {
    pasang(await masuk(), "/kasir");
    await screen.findByRole("textbox", { name: "Cari barang" });
    expect(screen.queryByRole("button", { name: "Buka Kasir cepat" })).toBeNull();
    expect(jumlahKasir()).toBe(1);
  });

  it("is absent on the print page", async () => {
    pasang(await masuk(), "/cetak");
    await screen.findByText(/Tidak ada yang dicetak/);
    expect(screen.queryByRole("button", { name: "Buka Kasir cepat" })).toBeNull();
    expect(jumlahKasir()).toBe(0);
  });

  it("is hidden in print and the pages leave room under their last row (CSS and padding)", async () => {
    pasang(await masuk());
    await screen.findByRole("table", { name: "Daftar nota" });
    expect(tombol().className).toContain("jangan-cetak");
    expect(screen.getByRole("main").className).toContain("pb-20");
  });
});

describe("the panel", () => {
  it("opens as a modal dialog over the page: focus in the item search, the page under it inert; Tutup closes and the focus returns to the button", async () => {
    const u = userEvent.setup();
    pasang(await masuk());
    await screen.findByRole("table", { name: "Daftar nota" });
    const p = await bukaPanel(u);
    expect(p.getAttribute("aria-modal")).toBe("true");
    expect(within(p).getByRole("textbox", { name: "Cari barang" })).toBe(document.activeElement);
    expect(screen.getByRole("main", { hidden: true }).hasAttribute("inert")).toBe(true);
    expect(document.querySelector("aside")!.hasAttribute("inert")).toBe(true);
    expect(jumlahKasir()).toBe(1);
    await u.click(within(p).getByRole("button", { name: "Tutup" }));
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(tombol());
    expect(screen.getByRole("main").hasAttribute("inert")).toBe(false);
    expect(lokasi()).toBe("/riwayat");
  });

  it("names the stores truthfully (decision 327): every selling store while empty, then the stores of the cart's lines", async () => {
    const a = await masuk();
    const u = userEvent.setup();
    pasang(a);
    await screen.findByRole("table", { name: "Daftar nota" });
    const d = await bukaPanel(u);
    const nama = (id: string) => (a.toko.find((t) => t.id === id)!).nama;
    const label = () => within(d).getByTestId("kasir-cepat-toko");
    // 7 Dec: only the CV sells yet (Toko Dua from 1 Feb), so the till sells for the CV alone
    expect(label().textContent).toBe(`Menjual untuk${nama(CV)}`);
    expect(label().querySelector("[data-toko]")!.getAttribute("data-toko")).toBe("cv");
    await tambah(u, "hpl putih", 1);
    await waitFor(() => expect(label().textContent).toBe(`Nota untuk${nama(CV)}`));
  });

  it("with both stores selling: both are named while empty, Toko Dua in amber", async () => {
    const a = await masuk();
    a.toko.find((t) => t.id === TOKO2)!.mulaiJual = "2026-12-01";
    const u = userEvent.setup();
    pasang(a);
    await screen.findByRole("table", { name: "Daftar nota" });
    const d = await bukaPanel(u);
    const chips = [...within(d).getByTestId("kasir-cepat-toko").querySelectorAll("[data-toko]")];
    expect(chips.map((c) => [c.textContent, c.getAttribute("data-toko")]).sort())
      .toEqual([[a.toko.find((t) => t.id === CV)!.nama, "cv"], [a.toko.find((t) => t.id === TOKO2)!.nama, "lain"]].sort());
  });

  it("F7 opens it from a page and does nothing on /kasir", async () => {
    const u = userEvent.setup();
    pasang(await masuk());
    await screen.findByRole("table", { name: "Daftar nota" });
    await u.keyboard("{F7}");
    expect(await screen.findByRole("dialog", { name: "Kasir cepat" })).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Tutup" }));
    await u.click(screen.getByRole("link", { name: "Kasir" }));
    await screen.findByRole("textbox", { name: "Cari barang" });
    await u.keyboard("{F7}");
    expect(panel()).toBeNull();
    expect(jumlahKasir()).toBe(1);
  });

  it("Escape first does what it does inside Kasir (clears the search text, closes the list) and only then closes the panel", async () => {
    const u = userEvent.setup();
    pasang(await masuk());
    await screen.findByRole("table", { name: "Daftar nota" });
    await bukaPanel(u);
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await u.type(kotakCari(), "lem");
    await screen.findAllByRole("option", { name: /lem/i });
    await u.keyboard("{Escape}");
    expect((kotakCari() as HTMLInputElement).value).toBe("");   // the text went; the panel stays
    expect(panel()).toBeTruthy();
    for (let i = 0; i < 4 && panel(); i++) await u.keyboard("{Escape}");   // the list closes, then the panel
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(tombol());
  });

  it("Escape does not close the panel while the customer list is open (it closes the list)", async () => {
    const u = userEvent.setup();
    pasang(await masuk());
    await screen.findByRole("table", { name: "Daftar nota" });
    const p = await bukaPanel(u);
    await u.click(within(p).getByRole("button", { name: "Ganti" }));
    const cari = await within(p).findByRole("textbox", { name: "Cari pelanggan" });
    expect(cari).toBe(document.activeElement);
    await u.keyboard("{Escape}");
    expect(within(p).queryByRole("textbox", { name: "Cari pelanggan" })).toBeNull();
    expect(panel()).toBeTruthy();
  });

  it("Tab wraps around inside the panel", async () => {
    const u = userEvent.setup();
    pasang(await masuk());
    await screen.findByRole("table", { name: "Daftar nota" });
    const p = await bukaPanel(u);
    await u.tab({ shift: true });   // from the first control (Tutup is the first one in the panel)
    expect(p.contains(document.activeElement)).toBe(true);
    for (let i = 0; i < 60; i++) await u.tab();
    expect(p.contains(document.activeElement)).toBe(true);
  });
});

describe("one cart, however Kasir is opened", () => {
  it("the cart, tier and typed amount survive closing and reopening and are the same on /kasir; the badge counts the lines", async () => {
    const u = userEvent.setup();
    pasang(await masuk());
    await screen.findByRole("table", { name: "Daftar nota" });
    const p = await bukaPanel(u);
    await tambah(u, "hpl putih", 1);
    await u.selectOptions(within(p).getByRole("combobox", { name: "Tingkat harga" }), "tukang");
    await u.type(within(p).getByLabelText("Uang diterima"), "200000");
    const total = screen.getByTestId("total").textContent;
    const kembali = screen.getByTestId("kembalian").textContent;
    expect(kembali).not.toBe("-");
    await u.click(within(p).getByRole("button", { name: "Tutup" }));
    expect(screen.getByTestId("lencana-kasir-cepat").textContent).toBe("1");
    expect(tombol().title).toContain("1 baris");
    // reopened: exactly as left
    const p2 = await bukaPanel(u);
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);
    expect((within(p2).getByRole("combobox", { name: "Tingkat harga" }) as HTMLSelectElement).value).toBe("tukang");
    expect(screen.getByTestId("total").textContent).toBe(total);
    expect(screen.getByTestId("kembalian").textContent).toBe(kembali);
    await tambah(u, "lem", 2);
    await u.click(within(p2).getByRole("button", { name: "Tutup" }));
    expect(screen.getByTestId("lencana-kasir-cepat").textContent).toBe("2");
    // the Kasir page shows the same cart in the same (single) screen
    await u.click(screen.getByRole("link", { name: "Kasir" }));
    await waitFor(() => expect(lokasi()).toBe("/kasir"));
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(2);
    expect((screen.getByRole("combobox", { name: "Tingkat harga" }) as HTMLSelectElement).value).toBe("tukang");
    expect(jumlahKasir()).toBe(1);
    expect(panel()).toBeNull();
    // and a line removed there is gone in the panel
    await u.click(screen.getByLabelText("Hapus baris 2"));
    await u.click(screen.getByRole("link", { name: "Riwayat" }));
    await screen.findByRole("table", { name: "Daftar nota" });
    expect(screen.getByTestId("lencana-kasir-cepat").textContent).toBe("1");
    await bukaPanel(u);
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);
    expect(jumlahKasir()).toBe(1);
  });
});

describe("keys", () => {
  it("while the panel is open the page under it ignores \"/\" (its filter box stays unfocused); closed, \"/\" jumps to the box", async () => {
    const u = userEvent.setup();
    pasang(await masuk());
    await screen.findByRole("table", { name: "Daftar nota" });
    const saring = screen.getByRole("searchbox", { name: "Cari" });
    // control: with the panel closed "/" focuses the filter box
    await u.click(document.body);
    await u.keyboard("/");
    expect(document.activeElement).toBe(saring);
    (document.activeElement as HTMLElement).blur();
    const p = await bukaPanel(u);
    // a control inside the panel has the focus, not a text box
    within(p).getByRole("button", { name: "Muat ulang katalog" }).focus();
    await u.keyboard("/");
    expect(document.activeElement).not.toBe(saring);
    expect(p.contains(document.activeElement)).toBe(true);
    expect((saring as HTMLInputElement).value).toBe("");
  });

  it("F9 and F4 of Kasir do nothing on another page while the panel is closed, and work in the panel", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    pasang(a);
    await screen.findByRole("table", { name: "Daftar nota" });
    await bukaPanel(u);
    await tambah(u, "hpl putih", 1);
    await u.type(screen.getByLabelText("Uang diterima"), "200000");
    await u.click(screen.getByRole("button", { name: "Tutup" }));
    (document.activeElement as HTMLElement | null)?.blur();
    await u.keyboard("{F9}");
    await u.keyboard("{F4}");
    await new Promise((r) => setTimeout(r, 50));
    expect(saves(a)).toHaveLength(0);
    expect(lokasi()).toBe("/riwayat");
    expect(document.activeElement).not.toBe(document.getElementById("diterima"));
    // F4 inside the open panel goes to Uang diterima
    await bukaPanel(u);
    await u.keyboard("{F4}");
    expect(document.activeElement).toBe(document.getElementById("diterima"));
  });
});

describe("a sale saved in the panel", () => {
  it("prints with the change and Kembali lands on the page the panel was opened over; exactly one save is sent", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    pasang(a);
    await screen.findByRole("table", { name: "Daftar nota" });
    await bukaPanel(u);
    await tambah(u, "hpl putih", 1);
    await u.type(screen.getByLabelText("Uang diterima"), "200000");
    expect(screen.getByTestId("kembalian").textContent).toBe("Rp 15.000");
    expect(jumlahKasir()).toBe(1);
    await u.keyboard("{F9}");   // Kasir's own key, inside the panel
    const nomor = (await screen.findByTestId("nomor-nota")).textContent;
    expect(lokasi()).toBe("/cetak");
    expect((await screen.findByTestId("kembali-cetak")).textContent).toBe("Kembali Rp 15.000");
    expect(panel()).toBeNull();
    expect(screen.queryByRole("button", { name: "Buka Kasir cepat" })).toBeNull();
    expect(saves(a)).toHaveLength(1);
    await u.click(screen.getByRole("button", { name: "Kembali" }));
    await waitFor(() => expect(lokasi()).toBe("/riwayat"));
    const tabel = await screen.findByRole("table", { name: "Daftar nota" });
    await within(tabel).findByText(nomor!);
    // the till is empty again, the panel closed, still one Kasir
    expect(screen.queryByTestId("lencana-kasir-cepat")).toBeNull();
    await bukaPanel(u);
    expect(screen.queryAllByTestId("baris-keranjang")).toHaveLength(0);
    expect(jumlahKasir()).toBe(1);
    expect(saves(a)).toHaveLength(1);
  });

  it("Kembali returns to the page with its query as it was", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    pasang(a, "/riwayat?x=1");
    await screen.findByRole("table", { name: "Daftar nota" });
    await bukaPanel(u);
    await tambah(u, "hpl putih", 1);
    await u.type(screen.getByLabelText("Uang diterima"), "200000");
    await u.click(screen.getByRole("button", { name: /Proses/ }));
    await screen.findByTestId("nomor-nota");
    await u.click(screen.getByRole("button", { name: "Kembali" }));
    await waitFor(() => expect(lokasi()).toBe("/riwayat?x=1"));
  });

  it("the same sale made on the Kasir page still returns to /kasir", async () => {
    const u = userEvent.setup();
    pasang(await masuk(), "/kasir");
    await tambah(u, "hpl putih", 1);
    await u.type(screen.getByLabelText("Uang diterima"), "200000");
    await u.click(screen.getByRole("button", { name: /Proses/ }));
    await screen.findByTestId("nomor-nota");
    await u.click(screen.getByRole("button", { name: "Kembali" }));
    await waitFor(() => expect(lokasi()).toBe("/kasir"));
  });
});

describe("the screen lock", () => {
  it("covers the open panel: it is after the panel, keeps the focus it was given, lets no F9 through, and the cart is there after unlocking", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    pasang(a);
    await screen.findByRole("table", { name: "Daftar nota" });
    const p = await bukaPanel(u);
    await tambah(u, "hpl putih", 1);
    // another tab locked the screen: this one follows
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: "pos:terkunci", newValue: "uid-kasir-1" })); });
    const kunci = await screen.findByRole("dialog", { name: "Layar terkunci" });
    expect(p.compareDocumentPosition(kunci) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(kunci.contains(document.activeElement)).toBe(true);   // the panel's focus keeper does not steal it
    await u.keyboard("{F9}");
    expect(saves(a)).toHaveLength(0);
    await u.type(screen.getByLabelText("Sandi"), "sandi123{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Layar terkunci" })).toBeNull());
    expect(panel()).toBeTruthy();
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// Kasir is kept mounted, so a held cart (Ditahan "Lanjutkan") or a Koreksi (Riwayat "Koreksi nota") can arrive while it still holds
// work. Then NOTHING changes (in Kasir or at the source) and the cashier is told; when Kasir is free the arrival starts from a full
// reset (bersih), so nothing of an earlier Koreksi or message leaks into the new cart.
// ---------------------------------------------------------------------------------------------------------------------------
const PESAN_PENUH = "Kasir masih berisi pekerjaan yang belum selesai. Proses, tahan, atau kosongkan dulu.";   // a cart with lines
const PESAN_KOREKSI = "Kasir masih berisi pekerjaan yang belum selesai. Proses atau batalkan koreksi dulu.";
const PESAN_MENUNGGU = "Kasir masih menunggu kepastian satu nota. Buka Kasir, lalu tekan Periksa nota ini.";
const CATATAN_TUNGGU = "Tunggu sampai nota ini pasti tersimpan atau tidak (tekan Periksa nota ini).";
const lanjutkanLog = (a: AdapterPalsu) => a.log.filter((x) => x.aksi === "lanjutkan_nota_ditahan");
const koreksiLog = (a: AdapterPalsu) => a.log.filter((x) => x.aksi === "koreksi_nota");
const region = () => screen.queryByRole("region", { name: "Koreksi nota" });

/** On /kasir: holds a 2-line cart ("Pak Contoh"), sells a 1-line nota, returns to the empty Kasir page. Gives the nota's number. */
async function siapkan(u: U, a: AdapterPalsu): Promise<string> {
  pasang(a, "/kasir");
  await tambah(u, "lem", 1);
  await tambah(u, "hpl putih", 2);
  await tahanDengan(u, "Pak Contoh");
  await waitFor(() => expect(a.log.filter((x) => x.aksi === "tahan_nota")).toHaveLength(1));
  await waitFor(() => expect(screen.queryAllByTestId("baris-keranjang")).toHaveLength(0));
  await tambah(u, "hpl putih", 1);
  await u.type(screen.getByLabelText("Uang diterima"), "200000");
  await u.click(screen.getByRole("button", { name: /Proses/ }));
  const nomor = (await screen.findByTestId("nomor-nota")).textContent!;
  await u.click(screen.getByRole("button", { name: "Kembali" }));
  await waitFor(() => expect(lokasi()).toBe("/kasir"));
  return nomor;
}
async function keDitahan(u: U) {
  await u.click(screen.getByRole("link", { name: /Ditahan/ }));
  await screen.findByText("Pak Contoh");
}
/** Riwayat, the nota's detail, "Koreksi nota" (a Koreksi arrives in Kasir, or the message shows in the detail). */
async function koreksiNota(u: U, nomor: string) {
  await u.click(screen.getByRole("link", { name: "Riwayat" }));
  await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(nomor));
  const detail = await screen.findByRole("dialog", { name: "Detail nota" });
  await u.click(await within(detail).findByRole("button", { name: "Koreksi nota" }));
  return detail;
}
/** Opens the panel over the current page, puts one "hpl putih" line in the cart and closes it again. */
async function isiKeranjangCepat(u: U) {
  const p = await bukaPanel(u);
  await tambah(u, "hpl putih", 1);
  await u.click(within(p).getByRole("button", { name: "Tutup" }));
}
/** The held cart is still in Ditahan's list and nothing was asked of the server for it. */
function tahananUtuh(a: AdapterPalsu) {
  expect(screen.getByText("Pak Contoh")).toBeTruthy();
  expect(lanjutkanLog(a)).toHaveLength(0);
  expect(lokasi()).toBe("/ditahan");
}

describe("a held cart or a Koreksi arriving while Kasir still holds work", () => {
  afterEach(() => { vi.restoreAllMocks(); pindah = null; });

  it("an unfinished Koreksi: Lanjutkan is refused with the message and Buka Kasir; after Batal koreksi the held cart is an ordinary sale (one simpan_nota, no koreksi_nota)", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    const nomor = await siapkan(u, a);
    await koreksiNota(u, nomor);
    await screen.findByRole("region", { name: "Koreksi nota" });
    await keDitahan(u);
    await u.click(screen.getByRole("button", { name: "Lanjutkan" }));
    expect(await screen.findByText(PESAN_KOREKSI)).toBeTruthy();
    tahananUtuh(a);
    // "Buka Kasir" opens the quick-Kasir panel, where the Koreksi is still exactly as it was
    await u.click(screen.getByRole("button", { name: "Buka Kasir" }));
    const p = await screen.findByRole("dialog", { name: "Kasir cepat" });
    expect(within(p).getByRole("region", { name: "Koreksi nota" }).textContent).toContain(nomor);
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);
    // the way out: Batal koreksi, then the same Kasir is free and the message is gone
    await u.click(within(p).getByRole("button", { name: "Batal koreksi" }));
    expect(region()).toBeNull();
    expect(screen.queryAllByTestId("baris-keranjang")).toHaveLength(0);
    await u.click(within(p).getByRole("button", { name: "Tutup" }));
    expect(screen.queryByText(PESAN_KOREKSI)).toBeNull();
    await u.click(screen.getByRole("button", { name: "Lanjutkan" }));
    await waitFor(() => expect(lokasi()).toBe("/kasir"));
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(2));
    expect(region()).toBeNull();
    await u.type(screen.getByLabelText("Uang diterima"), "5000000");
    await u.click(screen.getByRole("button", { name: /Proses/ }));
    await screen.findByTestId("nomor-nota");
    expect(koreksiLog(a)).toHaveLength(0);
    const jual = a.log.filter((x) => x.aksi === "simpan_nota");
    expect(jual).toHaveLength(2);   // the first sale, then the held cart: one ordinary simpan_nota each
    expect((jual[1]!.muatan.baris as unknown[]).length).toBe(2);
  }, 40_000);

  it("a cart with lines: Lanjutkan changes nothing, shows the message, and the held cart stays in Ditahan", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    await siapkan(u, a);
    await keDitahan(u);
    await isiKeranjangCepat(u);
    await u.click(screen.getByRole("button", { name: "Lanjutkan" }));
    expect(await screen.findByText(PESAN_PENUH)).toBeTruthy();
    tahananUtuh(a);
    expect(screen.getByTestId("lencana-kasir-cepat").textContent).toBe("1");
    await bukaPanel(u);
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);
    expect(region()).toBeNull();
  }, 40_000);

  it("a cart with lines: Koreksi nota changes nothing, the message shows in the nota's detail, the nota is untouched", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    const nomor = await siapkan(u, a);
    await u.click(screen.getByRole("link", { name: "Riwayat" }));
    await screen.findByRole("table", { name: "Daftar nota" });
    await isiKeranjangCepat(u);
    const detail = await koreksiNota(u, nomor);
    expect(await within(detail).findByText(PESAN_PENUH)).toBeTruthy();
    expect(lokasi()).toBe("/riwayat");
    expect(screen.getByTestId("lencana-kasir-cepat").textContent).toBe("1");
    // the detail is still the nota's (not closed, not changed) and "Buka Kasir" shows the cart as it was
    expect(within(detail).getByRole("button", { name: "Koreksi nota" })).toBeTruthy();
    await u.click(within(detail).getByRole("button", { name: "Buka Kasir" }));
    await screen.findByRole("dialog", { name: "Kasir cepat" });
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);
    expect(region()).toBeNull();
    expect(koreksiLog(a)).toHaveLength(0);
  }, 40_000);

  it("an unfinished Koreksi: another Koreksi nota is refused too, the first Koreksi stays", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    const nomor = await siapkan(u, a);
    await koreksiNota(u, nomor);
    await screen.findByRole("region", { name: "Koreksi nota" });
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah harga");
    const detail = await koreksiNota(u, nomor);
    expect(await within(detail).findByText(PESAN_KOREKSI)).toBeTruthy();
    expect(lokasi()).toBe("/riwayat");
    await u.click(within(detail).getByRole("button", { name: "Buka Kasir" }));
    await screen.findByRole("dialog", { name: "Kasir cepat" });
    expect((screen.getByLabelText("Alasan koreksi") as HTMLInputElement).value).toBe("salah harga");
  }, 40_000);

  it("a save whose outcome is unknown (the cart emptied meanwhile): Lanjutkan is refused and Periksa nota ini stays", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    await siapkan(u, a);
    const asli = a.aksiSekali.bind(a);
    a.aksiSekali = async (...x) => {
      const j = await asli(...x);
      if (x[0] === "simpan_nota") throw new Error("network lost after commit");
      return j;
    };
    await keDitahan(u);
    const p = await bukaPanel(u);
    await tambah(u, "hpl putih", 1);
    await u.type(within(p).getByLabelText("Uang diterima"), "200000");
    await u.keyboard("{F9}");
    await within(p).findByRole("button", { name: "Periksa nota ini" });
    expect(within(p).getByLabelText("Hapus baris 1").matches(":disabled")).toBe(true);   // the line stays while the doubt does
    await u.click(within(p).getByRole("button", { name: "Tutup" }));
    await u.click(screen.getByRole("button", { name: "Lanjutkan" }));
    expect(await screen.findByText(PESAN_MENUNGGU)).toBeTruthy();
    tahananUtuh(a);
    await bukaPanel(u);
    expect(screen.queryAllByTestId("baris-keranjang")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Periksa nota ini" })).toBeTruthy();
  }, 40_000);

  it("a save in flight when the panel is closed: Lanjutkan is refused, the save completes and goes to print", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    await siapkan(u, a);
    let lepas!: () => void;
    const tahanan = new Promise<void>((r) => { lepas = r; });
    const asli = a.aksiSekali.bind(a);
    a.aksiSekali = async (...x) => {
      if (x[0] === "simpan_nota") await tahanan;
      return asli(...x);
    };
    await keDitahan(u);
    const p = await bukaPanel(u);
    await tambah(u, "hpl putih", 1);
    await u.type(within(p).getByLabelText("Uang diterima"), "200000");
    await u.keyboard("{F9}");
    await u.click(within(p).getByRole("button", { name: "Tutup" }));
    await u.click(screen.getByRole("button", { name: "Lanjutkan" }));
    expect(await screen.findByText(PESAN_MENUNGGU)).toBeTruthy();
    tahananUtuh(a);
    lepas();
    await screen.findByTestId("nomor-nota");
    expect(lokasi()).toBe("/cetak");
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(2);
    await u.click(screen.getByRole("button", { name: "Kembali" }));
    await waitFor(() => expect(lokasi()).toBe("/ditahan"));
    await screen.findByText("Pak Contoh");   // still held
    expect(lanjutkanLog(a)).toHaveLength(0);
  }, 40_000);

  it("if the state reaches Kasir some other way (history replay) Kasir ignores it, clears it and says the same", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    const nomor = await siapkan(u, a);
    const tahanan = (await a.notaDitahan(CV))[0]!;
    const nota = (await a.notaByNomor(CV, nomor))!;
    await tambah(u, "hpl putih", 1);
    act(() => pindah!("/kasir", { keranjang: tahanan.muatan, toko: CV }));
    expect(await screen.findByText(PESAN_PENUH)).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("state-lokasi").textContent).toBe("null"));
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);
    expect(region()).toBeNull();
    // the same for a Koreksi
    const koreksi: ModeKoreksi = { nota, dibayar: nota.total, sisaTempo: 0 };
    act(() => pindah!("/kasir", { koreksi }));
    await waitFor(() => expect(screen.getByTestId("state-lokasi").textContent).toBe("null"));
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);
    expect(region()).toBeNull();
    expect(screen.getByText(PESAN_PENUH)).toBeTruthy();
    expect(lokasi()).toBe("/kasir");
    // the cart is the cashier's own and saves as one ordinary nota
    await u.type(screen.getByLabelText("Uang diterima"), "200000");
    await u.click(screen.getByRole("button", { name: /Proses/ }));
    await screen.findByTestId("nomor-nota");
    expect(koreksiLog(a)).toHaveLength(0);
  }, 40_000);

  it("Kasir free: a held cart arrives after a full reset (no leftover message), and a Koreksi after a cancelled Koreksi carries no reason", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    const nomor = await siapkan(u, a);
    // a Koreksi with a reason typed, cancelled; a second Koreksi starts clean
    await koreksiNota(u, nomor);
    await u.type(await screen.findByLabelText("Alasan koreksi"), "salah harga");
    await u.click(screen.getByRole("button", { name: "Batal koreksi" }));
    expect(region()).toBeNull();
    expect(screen.queryAllByTestId("baris-keranjang")).toHaveLength(0);
    await koreksiNota(u, nomor);
    expect((await screen.findByLabelText("Alasan koreksi") as HTMLInputElement).value).toBe("");
    await u.click(screen.getByRole("button", { name: "Batal koreksi" }));
    // a refused save leaves a message; the line is removed, the message is still there, and a held cart must not inherit it
    await tambah(u, "hpl putih", 1);
    await u.type(screen.getByLabelText("Uang diterima"), "1000");
    await u.click(screen.getByRole("button", { name: /Proses/ }));
    expect(await screen.findByText(/kurang dari jumlah/i)).toBeTruthy();
    await u.click(screen.getByLabelText("Hapus baris 1"));
    expect(screen.getByText(/kurang dari jumlah/i)).toBeTruthy();
    await keDitahan(u);
    await u.click(screen.getByRole("button", { name: "Lanjutkan" }));
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(2));
    expect(screen.queryByText(/kurang dari jumlah/i)).toBeNull();
    expect(screen.queryByText(PESAN_PENUH)).toBeNull();
    expect(lanjutkanLog(a)).toHaveLength(1);
  }, 60_000);
});

// ---------------------------------------------------------------------------------------------------------------------------
// Lanjutkan uses the held cart up on the server before it reaches Kasir, so Kasir is reserved for the length of that request.
// ---------------------------------------------------------------------------------------------------------------------------
/** Delays the answer of one action until `lepas()`; the call itself is made as usual. */
function tahanJawaban(a: AdapterPalsu, aksi: string) {
  let lepas!: () => void;
  const tahanan = new Promise<void>((r) => { lepas = r; });
  const asli = a.aksiSekali.bind(a);
  a.aksiSekali = async (...x) => {
    if (x[0] === aksi) await tahanan;
    return asli(...x);
  };
  return lepas;
}
const tempatKasir = () => document.querySelector(".kasir-tempat") as HTMLElement;
const tombolLanjutkan = () => screen.getByRole("button", { name: "Lanjutkan" }) as HTMLButtonElement;

describe("Lanjutkan reserves Kasir while its request is on its way", () => {
  afterEach(() => vi.restoreAllMocks());

  it("F7 and the floating button do nothing, Kasir's place is inert and the buttons are off; the held cart lands in an empty Kasir", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    await siapkan(u, a);
    const lepas = tahanJawaban(a, "lanjutkan_nota_ditahan");
    await keDitahan(u);
    await u.click(tombolLanjutkan());
    await waitFor(() => expect(tombolLanjutkan().disabled).toBe(true));
    expect((screen.getByRole("button", { name: "Buang" }) as HTMLButtonElement).disabled).toBe(true);
    expect((tombol() as HTMLButtonElement).disabled).toBe(true);
    expect(tempatKasir().hasAttribute("inert")).toBe(true);
    await u.keyboard("{F7}");
    expect(panel()).toBeNull();
    lepas();
    await waitFor(() => expect(lokasi()).toBe("/kasir"));
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(2));
    await waitFor(() => expect(tempatKasir().hasAttribute("inert")).toBe(false));   // released once the cart was taken
    expect(screen.queryByText(/Kasir masih/)).toBeNull();
    expect(lanjutkanLog(a)).toHaveLength(1);
    await u.type(screen.getByLabelText("Uang diterima"), "5000000");
    await u.click(screen.getByRole("button", { name: /Proses/ }));
    await screen.findByTestId("nomor-nota");
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(2);
  }, 40_000);

  it("going to Kasir by the sidebar meanwhile finds it inert; the held cart still arrives and is not refused", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    await siapkan(u, a);
    const lepas = tahanJawaban(a, "lanjutkan_nota_ditahan");
    await keDitahan(u);
    await u.click(tombolLanjutkan());
    await waitFor(() => expect(tombolLanjutkan().disabled).toBe(true));
    await u.click(screen.getByRole("link", { name: "Kasir" }));
    await waitFor(() => expect(lokasi()).toBe("/kasir"));
    expect(tempatKasir().hasAttribute("inert")).toBe(true);   // nothing can be typed or added there while the request runs
    await u.keyboard("{F9}");   // and its keys are off
    lepas();
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(2));
    expect(screen.queryByText(/Kasir masih/)).toBeNull();
    await waitFor(() => expect(tempatKasir().hasAttribute("inert")).toBe(false));
    expect(lanjutkanLog(a)).toHaveLength(1);
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(1);   // only the first sale: F9 did nothing
  }, 40_000);

  it("a refused request releases Kasir and the held cart is still listed", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    await siapkan(u, a);
    const lepas = tahanJawaban(a, "lanjutkan_nota_ditahan");
    await keDitahan(u);
    (a as unknown as { ditahan: { status: string }[] }).ditahan[0]!.status = "dibuang";   // used elsewhere meanwhile: the database refuses
    await u.click(tombolLanjutkan());
    await waitFor(() => expect(tombolLanjutkan().disabled).toBe(true));
    expect((tombol() as HTMLButtonElement).disabled).toBe(true);
    lepas();
    await waitFor(() => expect(tombolLanjutkan().disabled).toBe(false));
    expect((tombol() as HTMLButtonElement).disabled).toBe(false);
    expect(tempatKasir().hasAttribute("inert")).toBe(false);
    expect(lokasi()).toBe("/ditahan");
    expect(screen.getByText("Pak Contoh")).toBeTruthy();
    await u.keyboard("{F7}");
    expect(await screen.findByRole("dialog", { name: "Kasir cepat" })).toBeTruthy();
  }, 40_000);
});

// ---------------------------------------------------------------------------------------------------------------------------
// While a save is in flight or its outcome is unknown, the cart and its key must stay: nothing may reset, replace or hold the cart.
// ---------------------------------------------------------------------------------------------------------------------------
describe("Kosongkan, Tahan and Batal koreksi wait for a save to be settled", () => {
  afterEach(() => vi.restoreAllMocks());
  const kos = () => screen.getByRole("button", { name: "Kosongkan" }) as HTMLButtonElement;
  const tah = () => screen.getByRole("button", { name: "Tahan" }) as HTMLButtonElement;
  /** The first answer of simpan_nota is lost: after the sale was written (`sesudah`), or before it was. */
  const jawabanHilang = (a: AdapterPalsu, sesudah: boolean) => {
    const asli = a.aksiSekali.bind(a);
    a.aksiSekali = async (...x) => {
      if (x[0] !== "simpan_nota") return asli(...x);
      if (sesudah) await asli(...x);
      throw new Error("network lost");
    };
  };

  it("unknown outcome (answer lost after the sale was written): Kosongkan and Tahan are off, Periksa finds the one nota", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    pasang(a, "/kasir");
    jawabanHilang(a, true);
    await tambah(u, "hpl putih", 1);
    await u.type(screen.getByLabelText("Uang diterima"), "200000");
    await u.keyboard("{F9}");
    await screen.findByRole("button", { name: "Periksa nota ini" });
    expect(kos().disabled).toBe(true);
    expect(kos().title).toBe(CATATAN_TUNGGU);
    expect(tah().disabled).toBe(true);
    expect(tah().title).toBe(CATATAN_TUNGGU);
    await u.click(kos());   // a press does nothing: the cart and its key stay
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);
    await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
    await screen.findByTestId("nomor-nota");
    expect(await a.riwayatHariIni(CV, 100, 0)).toHaveLength(1);   // one nota written (the lost answer was resent under its one key)
    expect(new Set(saves(a).map((x) => x.kunci)).size).toBe(1);
  }, 40_000);

  it("the way out after Periksa: the nota was never written, Periksa says so, then Kosongkan works", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    pasang(a, "/kasir");
    jawabanHilang(a, false);
    await tambah(u, "hpl putih", 1);
    await u.type(screen.getByLabelText("Uang diterima"), "200000");
    await u.keyboard("{F9}");
    await u.click(await screen.findByRole("button", { name: "Periksa nota ini" }));
    expect(await screen.findByText(/Nota belum tersimpan/)).toBeTruthy();
    // [rev 3.56] the request may still land: Periksa stays on offer while its record is there, on a cart that is free again
    expect((screen.getByRole("button", { name: "Periksa nota ini" }) as HTMLButtonElement).disabled).toBe(false);
    await waitFor(() => expect(kos().disabled).toBe(false));
    // [rev 3.56] (k7K-2) Tahan is not: a held copy would outlive the sale when that request lands, and be sold again
    expect([tah().disabled, tah().title]).toEqual([true, CATATAN_TUNGGU]);
    await u.click(kos());
    await waitFor(() => expect(screen.queryAllByTestId("baris-keranjang")).toHaveLength(0));
    expect(saves(a)).toHaveLength(0);
  }, 40_000);

  it("a save in flight: Kosongkan and Tahan are off, so the cart cannot be emptied and entered again; the one save completes", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    pasang(a, "/kasir");
    const lepas = tahanJawaban(a, "simpan_nota");
    await tambah(u, "hpl putih", 1);
    await u.type(screen.getByLabelText("Uang diterima"), "200000");
    await u.keyboard("{F9}");
    await screen.findByRole("button", { name: "Memproses…" });
    expect(kos().disabled).toBe(true);
    expect(kos().title).toBe(CATATAN_TUNGGU);
    expect(tah().disabled).toBe(true);
    await u.click(kos());
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);
    lepas();
    await screen.findByTestId("nomor-nota");
    expect(saves(a)).toHaveLength(1);
  }, 40_000);

  it("a Koreksi whose save is in flight: Batal koreksi is off until the answer is in", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    const nomor = await siapkan(u, a);
    const lepas = tahanJawaban(a, "koreksi_nota");
    await koreksiNota(u, nomor);
    await screen.findByRole("region", { name: "Koreksi nota" });
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah harga");
    await u.click(screen.getByRole("button", { name: /Proses koreksi/ }));
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(pilih, "uid-senior-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "111111");
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    await screen.findByRole("button", { name: "Memproses…" });
    const batal = screen.getByRole("button", { name: "Batal koreksi" }) as HTMLButtonElement;
    expect(batal.disabled).toBe(true);
    expect(batal.title).toBe(CATATAN_TUNGGU);
    expect(kos().disabled).toBe(true);
    lepas();
    await screen.findByTestId("kertas-nota");
    expect(koreksiLog(a)).toHaveLength(1);
  }, 40_000);
});

// ---------------------------------------------------------------------------------------------------------------------------
// The refusal fits the cause, and goes when Kasir is free; it does not come back by itself.
// ---------------------------------------------------------------------------------------------------------------------------
describe("the refusal message", () => {
  afterEach(() => vi.restoreAllMocks());

  it("Ditahan: it goes when Kasir is emptied and does not return when Kasir gets work again", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    await siapkan(u, a);
    await keDitahan(u);
    await isiKeranjangCepat(u);
    await u.click(tombolLanjutkan());
    expect(await screen.findByText(PESAN_PENUH)).toBeTruthy();
    const p = await bukaPanel(u);
    await u.click(within(p).getByRole("button", { name: "Kosongkan" }));
    await u.click(within(p).getByRole("button", { name: "Tutup" }));
    expect(screen.queryByText(PESAN_PENUH)).toBeNull();
    await isiKeranjangCepat(u);   // work again, nothing was pressed on the page
    expect(screen.queryByText(PESAN_PENUH)).toBeNull();
    expect(lanjutkanLog(a)).toHaveLength(0);
  }, 40_000);

  it("Riwayat: the same inside one open detail", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    const nomor = await siapkan(u, a);
    await u.click(screen.getByRole("link", { name: "Riwayat" }));
    await screen.findByRole("table", { name: "Daftar nota" });
    await isiKeranjangCepat(u);
    const detail = await koreksiNota(u, nomor);
    expect(await within(detail).findByText(PESAN_PENUH)).toBeTruthy();
    await u.click(within(detail).getByRole("button", { name: "Buka Kasir" }));
    const p = await screen.findByRole("dialog", { name: "Kasir cepat" });
    await u.click(within(p).getByRole("button", { name: "Kosongkan" }));
    await u.click(within(p).getByRole("button", { name: "Tutup" }));
    expect(within(detail).queryByText(PESAN_PENUH)).toBeNull();
    await isiKeranjangCepat(u);
    expect(within(detail).queryByText(PESAN_PENUH)).toBeNull();
  }, 40_000);
});
