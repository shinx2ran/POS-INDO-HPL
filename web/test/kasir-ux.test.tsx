// Cashier screen usability (layout, focus order and display only; nothing that is saved changes): the cart list keeps a minimum
// height, row controls are tall enough to hit, the change is as prominent as the Total and shows in the print bar, Tab goes from the
// search box to the cart, F4 jumps to "Uang diterima", a chosen option is not drawn like the main action. Sizes jsdom cannot measure
// are checked with Playwright against the fake backend (see the report of this change). Every name and number is invented.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { Tombol } from "../src/komponen/umum.tsx";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;

function pasang(a: AdapterPalsu, awal = "/kasir") {
  return render(
    <MemoryRouter initialEntries={[awal]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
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
/** Types a search and adds the first result (Enter); leaves the focus in the search box. */
async function tambah(u: U, teks: string, baris: number) {
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  await u.type(cari, teks);
  await screen.findByRole("option", { name: new RegExp(teks, "i") });
  await u.keyboard("{Enter}");
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(baris));
  return cari;
}
const kelas = (e: HTMLElement) => e.className.split(/\s+/);

/** jsdom has no scrollIntoView: a spy that remembers which element it was called on. */
function mataScroll() {
  const sp = vi.fn();
  (Element.prototype as unknown as { scrollIntoView: unknown }).scrollIntoView = sp;
  return { sp, pada: () => sp.mock.contexts as HTMLElement[] };
}
afterEach(() => {
  vi.useRealTimers();
  delete (Element.prototype as unknown as { scrollIntoView?: unknown }).scrollIntoView;
});

describe("A1 the cart list never collapses", () => {
  it("has a minimum height of about three rows, inside a panel that scrolls as a whole", async () => {
    const u = userEvent.setup();
    pasang(await masuk());
    await tambah(u, "hpl putih", 1);
    const daftar = screen.getByTestId("daftar-keranjang");
    expect(kelas(daftar)).toContain("min-h-[10.5rem]");
    expect(kelas(daftar)).not.toContain("min-h-0");
    const panel = screen.getByRole("region", { name: "Keranjang" });
    expect(kelas(panel)).toContain("lg:overflow-y-auto");
  });
});

describe("A2 row controls and money boxes are big enough to hit", () => {
  it("row controls are 36px (44px on a phone), the price reads as a box, the delete is a 36x36 target", async () => {
    const u = userEvent.setup();
    pasang(await masuk());
    await tambah(u, "hpl putih", 1);
    for (const e of [screen.getByLabelText("Qty baris 1"), screen.getByLabelText("Satuan baris 1"), screen.getByTitle("Harga manual"), screen.getByLabelText("Hapus baris 1")]) {
      expect(kelas(e), e.outerHTML).toContain("h-9");
      expect(kelas(e), e.outerHTML).toContain("max-[799px]:h-11");
    }
    expect(kelas(screen.getByTitle("Harga manual"))).toContain("harga-ubah");
    expect(kelas(screen.getByLabelText("Hapus baris 1"))).toContain("w-9");
    // the manual price keeps its mark and behaviour
    vi.spyOn(window, "prompt").mockReturnValue("170000");
    await u.click(screen.getByTitle("Harga manual"));
    expect((await screen.findByTestId("harga-manual")).textContent).toBe("harga manual");
  });
});

describe("A3 the change is as prominent as the Total", () => {
  it("is on its own line under Uang diterima with the Total's size, weight and tabular numbers", async () => {
    const u = userEvent.setup();
    pasang(await masuk());
    await tambah(u, "hpl putih", 1);
    await u.type(screen.getByLabelText("Uang diterima"), "200000");
    const kembali = screen.getByTestId("kembalian");
    expect(kembali.textContent).toBe("Rp 15.000");
    const baris = kembali.parentElement!;
    for (const k of ["text-2xl", "font-bold", "tabular-nums"]) {
      expect(kelas(baris)).toContain(k);
      expect(kelas(screen.getByTestId("total"))).toContain(k);
    }
    // not inside the row of the money box: it follows that row
    expect(baris.contains(screen.getByLabelText("Uang diterima"))).toBe(false);
  });

  it("the print view's top bar shows the change of a cash nota next to the nota number", async () => {
    const u = userEvent.setup();
    pasang(await masuk());
    await tambah(u, "hpl putih", 1);
    await u.type(screen.getByLabelText("Uang diterima"), "200000");
    await u.click(screen.getByRole("button", { name: /Simpan/ }));
    const nomor = await screen.findByTestId("nomor-nota");
    const kembali = await screen.findByTestId("kembali-cetak");
    expect(kembali.textContent).toBe("Kembali Rp 15.000");
    expect(nomor.parentElement).toBe(kembali.parentElement);
    // the same figure the paper prints
    expect((await screen.findByTestId("kertas-nota")).textContent).toContain("15.000");
  });

  it("a transfer nota has no change in the bar", async () => {
    const u = userEvent.setup();
    pasang(await masuk());
    await tambah(u, "hpl putih", 1);
    await u.click(screen.getByRole("button", { name: "Transfer" }));
    await u.type(screen.getByLabelText("Referensi transfer"), "REF-1");
    await u.click(screen.getByRole("button", { name: /Simpan/ }));
    await screen.findByTestId("nomor-nota");
    expect(screen.queryByTestId("kembali-cetak")).toBeNull();
  });
});

describe("A4 keyboard path", () => {
  it("the favourite star and the unit chips are not tab stops, but still clickable", async () => {
    const u = userEvent.setup();
    pasang(await masuk());
    const cari = await screen.findByRole("textbox", { name: "Cari barang" });
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await u.type(cari, "lem kuning");
    const opsi = await screen.findByRole("option", { name: /Lem Kuning/ });
    const bintang = opsi.querySelector("button[aria-label='Jadikan favorit']") as HTMLElement;
    const chip = Array.from(opsi.querySelectorAll("button")).find((b) => /^dus/.test(b.textContent ?? ""))!;
    expect(bintang.getAttribute("tabindex")).toBe("-1");
    expect(chip.getAttribute("tabindex")).toBe("-1");
    await u.tab();
    expect(document.activeElement).not.toBe(bintang);
    expect(document.activeElement).not.toBe(chip);
    expect(opsi.contains(document.activeElement)).toBe(false);
    await u.click(bintang);
    expect(screen.getByRole("button", { name: "Hapus favorit" })).toBeTruthy();
    await u.click(chip);
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
  });

  it("F4 focuses Uang diterima while cash is chosen, and does nothing when the box is not shown", async () => {
    const u = userEvent.setup();
    pasang(await masuk());
    const cari = await tambah(u, "hpl putih", 1);
    expect(document.activeElement).toBe(cari);
    await u.keyboard("{F4}");
    expect(document.activeElement).toBe(screen.getByLabelText("Uang diterima"));
    await u.click(screen.getByRole("button", { name: "Transfer" }));
    expect(screen.queryByLabelText("Uang diterima")).toBeNull();
    cari.focus();
    await u.keyboard("{F4}");
    expect(document.activeElement).toBe(cari);
  });

  it("F4 does nothing while an approval dialog is open", async () => {
    const u = userEvent.setup();
    pasang(await masuk());
    const cari = await tambah(u, "hpl putih", 1);
    await u.click(screen.getByRole("button", { name: "Nota kertas" }));
    fireEvent.change(screen.getByLabelText("Nomor nota kertas"), { target: { value: "K-001" } });
    fireEvent.change(screen.getByLabelText("Tanggal nota kertas"), { target: { value: "2026-12-01" } });
    await u.click(screen.getByRole("button", { name: /Simpan nota kertas/ }));
    await screen.findByRole("dialog");
    (document.activeElement as HTMLElement | null)?.blur();
    cari.focus();
    await u.keyboard("{F4}");
    expect(document.activeElement).not.toBe(screen.getByLabelText("Uang diterima"));
  });

  it("F4 does not reach the screen while the lock is up", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    pasang(await masuk());
    const cari = await tambah(u, "hpl putih", 1);
    await act(async () => { vi.advanceTimersByTime(5 * 60_000 + 6_000); });
    await screen.findByRole("dialog", { name: "Layar terkunci" });
    cari.focus();
    await u.keyboard("{F4}");
    expect(document.activeElement).not.toBe(screen.getByLabelText("Uang diterima"));
  });
});

describe("A5 a chosen option is not drawn like the main action", () => {
  it("the chosen payment method is a pressed green-tint button with a check, Simpan keeps the solid green", async () => {
    const u = userEvent.setup();
    pasang(await masuk());
    await tambah(u, "hpl putih", 1);
    const tunai = screen.getByRole("button", { name: "Tunai" });
    const transfer = screen.getByRole("button", { name: "Transfer" });
    expect(tunai.getAttribute("aria-pressed")).toBe("true");
    expect(transfer.getAttribute("aria-pressed")).toBe("false");
    expect(kelas(tunai)).toContain("tombol-pilih");
    expect(kelas(tunai)).not.toContain("bg-blue-800");
    expect(tunai.querySelector("[aria-hidden='true']")?.textContent).toBe("✓");
    expect(kelas(transfer)).not.toContain("tombol-pilih");
    expect(transfer.querySelector("[aria-hidden='true']")).toBeNull();
    await u.click(transfer);
    expect(screen.getByRole("button", { name: "Transfer" }).getAttribute("aria-pressed")).toBe("true");
    expect(kelas(screen.getByRole("button", { name: "Transfer" }))).toContain("tombol-pilih");
    expect(kelas(screen.getByRole("button", { name: "Tunai" }))).not.toContain("tombol-pilih");
    expect(kelas(screen.getByRole("button", { name: /Simpan/ }))).toContain("bg-blue-800");
  });

  it("the Nota kertas toggle is tinted while on, not solid", async () => {
    const u = userEvent.setup();
    pasang(await masuk());
    await tambah(u, "hpl putih", 1);
    const kertas = screen.getByRole("button", { name: "Nota kertas" });
    expect(kertas.getAttribute("aria-pressed")).toBe("false");
    expect(kelas(kertas)).not.toContain("tombol-pilih");
    await u.click(kertas);
    const hidup = screen.getByRole("button", { name: "Nota kertas" });
    expect(hidup.getAttribute("aria-pressed")).toBe("true");
    expect(kelas(hidup)).toContain("tombol-pilih");
    expect(kelas(hidup)).not.toContain("bg-blue-800");
  });
});

describe("review fixes: messages in view, no sticky bar, modifiers, reprint, disabled chosen option", () => {
  it("the Simpan row is not sticky: it sits at the natural end of the panel", async () => {
    const u = userEvent.setup();
    pasang(await masuk());
    await tambah(u, "hpl putih", 1);
    const baris = screen.getByRole("button", { name: /Simpan/ }).parentElement!;
    expect(kelas(baris).some((k) => k.includes("sticky"))).toBe(false);
  });

  it("a refusal after Simpan or F9 is scrolled into view inside the panel, every time it is pressed", async () => {
    const u = userEvent.setup();
    const { sp, pada } = mataScroll();
    pasang(await masuk());
    await tambah(u, "hpl putih", 1);
    await u.type(screen.getByLabelText("Uang diterima"), "1000");
    sp.mockClear();
    await u.click(screen.getByRole("button", { name: /Simpan/ }));
    const pesan = await screen.findByText(/Uang diterima kurang/i);
    await waitFor(() => expect(pada().some((e) => e.contains(pesan))).toBe(true));
    expect(screen.getByRole("status").textContent).toMatch(/Uang diterima kurang/i);   // role kept
    expect(sp).toHaveBeenCalledWith({ block: "nearest" });
    // the same refusal again (F9): the text did not change, the press still brings it into view
    sp.mockClear();
    await u.keyboard("{F9}");
    await waitFor(() => expect(sp).toHaveBeenCalledWith({ block: "nearest" }));
  });

  it("F4 brings Uang diterima to the centre of the panel as well as focusing it", async () => {
    const u = userEvent.setup();
    const { sp, pada } = mataScroll();
    pasang(await masuk());
    await tambah(u, "hpl putih", 1);
    sp.mockClear();
    await u.keyboard("{F4}");
    const kotak = screen.getByLabelText("Uang diterima");
    expect(document.activeElement).toBe(kotak);
    expect(pada()).toContain(kotak);
    expect(sp).toHaveBeenCalledWith({ block: "center" });
  });

  it("F4 and F9 with Ctrl, Alt or Meta held do nothing (Alt+F4 keeps its system meaning)", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    pasang(a);
    const cari = await tambah(u, "hpl putih", 1);
    await u.type(screen.getByLabelText("Uang diterima"), "200000");
    cari.focus();
    await u.keyboard("{Alt>}{F4}{/Alt}");
    await u.keyboard("{Control>}{F4}{/Control}");
    expect(document.activeElement).toBe(cari);
    await u.keyboard("{Control>}{F9}{/Control}");
    await u.keyboard("{Alt>}{F9}{/Alt}");
    await u.keyboard("{Meta>}{F9}{/Meta}");
    expect(a.log.some((x) => x.aksi === "simpan_nota")).toBe(false);
    await u.keyboard("{F9}");
    await screen.findByTestId("nomor-nota");
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(1);
  });

  it("the change shows in the print bar only for a sale just saved, not for a reprint from Riwayat", async () => {
    const u = userEvent.setup();
    pasang(await masuk());
    await tambah(u, "hpl putih", 1);
    await u.type(screen.getByLabelText("Uang diterima"), "200000");
    await u.click(screen.getByRole("button", { name: /Simpan/ }));
    const nomor = (await screen.findByTestId("nomor-nota")).textContent!;
    expect(screen.getByTestId("kembali-cetak").textContent).toBe("Kembali Rp 15.000");
    await u.click(screen.getByRole("button", { name: "Kembali" }));
    await u.click(await screen.findByRole("link", { name: "Riwayat" }));
    await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(nomor));
    await u.click(await within(await screen.findByRole("dialog", { name: "Detail nota" })).findByRole("button", { name: "Cetak ulang" }));
    expect((await screen.findByTestId("nomor-nota")).textContent).toBe(nomor);
    expect(screen.queryByTestId("kembali-cetak")).toBeNull();
  });

  it("a chosen option has no colour utilities of its own (one source: .tombol-pilih) and a disabled one keeps its tick", () => {
    render(<Tombol varian="pilih" disabled aria-pressed>Tempo</Tombol>);
    const t = screen.getByRole("button", { name: "Tempo" }) as HTMLButtonElement;
    expect(t.disabled).toBe(true);
    expect(kelas(t)).toContain("tombol-pilih");
    expect(kelas(t).filter((k) => /^(hover:|disabled:)?(bg-|text-(blue|slate|white|green))/.test(k))).toEqual([]);
    expect(t.querySelector("[aria-hidden='true']")?.textContent).toBe("\u2713");
  });
});
