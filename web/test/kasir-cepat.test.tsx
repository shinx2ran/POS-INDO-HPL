// The quick Kasir (Kerangka): a floating "Kasir" button on every signed-in page but Kasir and the print view, and the REAL Kasir
// screen as a slide-over panel. One Kasir instance only (the page and the panel show the same cart), the page under the panel is
// inert, Kasir's keys work only where it is on show, the screen lock covers the panel, and a sale saved in the panel prints and
// returns to the page it was opened over. Every name and number is invented.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;

/** The current path, so a test can say where the cashier is. */
function Lokasi() {
  const l = useLocation();
  return <output data-testid="lokasi">{l.pathname}{l.search}</output>;
}

function pasang(a: AdapterPalsu, awal = "/riwayat") {
  return render(
    <MemoryRouter initialEntries={[awal]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
      <Lokasi />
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
    await u.click(screen.getByRole("button", { name: /Simpan/ }));
    await screen.findByTestId("nomor-nota");
    await u.click(screen.getByRole("button", { name: "Kembali" }));
    await waitFor(() => expect(lokasi()).toBe("/riwayat?x=1"));
  });

  it("the same sale made on the Kasir page still returns to /kasir", async () => {
    const u = userEvent.setup();
    pasang(await masuk(), "/kasir");
    await tambah(u, "hpl putih", 1);
    await u.type(screen.getByLabelText("Uang diterima"), "200000");
    await u.click(screen.getByRole("button", { name: /Simpan/ }));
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
