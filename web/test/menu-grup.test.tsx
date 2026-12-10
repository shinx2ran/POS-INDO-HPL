// The sidebar groups (Kerangka): defaults, open and closed, remembered, the active page's group, roles, one-item groups, icon-only.
// The shared setup stores "all groups open" before each test; here that is cleared first.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { palsuMasuk } from "./bantu.ts";

beforeEach(() => {
  localStorage.removeItem("pos:menu:grup");
  localStorage.setItem("pos:perangkat", "PC kasir");
});

async function pasang(email: string, awal = "/kasir") {
  const a = await palsuMasuk(email);
  return render(
    <MemoryRouter initialEntries={[awal]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}

const grup = (nama: string) => screen.findByRole("button", { name: nama });
const ADA = (nama: string) => screen.queryByRole("link", { name: nama, exact: true } as never);

describe("menu groups", () => {
  it("opens PENJUALAN and KEUANGAN by default and keeps the others closed", async () => {
    await pasang("pemilik@contoh.test");
    expect((await grup("PENJUALAN")).getAttribute("aria-expanded")).toBe("true");
    expect((await grup("KEUANGAN")).getAttribute("aria-expanded")).toBe("true");
    for (const g of ["PEMBELIAN", "BARANG & STOK", "PENGATURAN"]) expect((await grup(g)).getAttribute("aria-expanded")).toBe("false");
    for (const t of ["Riwayat", "Ditahan", "Daftar cetak", "Pelanggan", "Kas harian", "Bayar tempo", "Utang supplier", "Sesi kas"]) expect(ADA(t)).not.toBeNull();
    for (const t of ["Pembelian", "Supplier", "Barang", "Stok opname", "Penyesuaian stok", "Pengaturan toko", "Pengaturan pajak", "Pengaturan nota", "Riwayat perubahan", "Galat", "Kartu stok"]) expect(ADA(t)).toBeNull();
    // the top-level links are always there, in the stated order
    const nama = within(document.querySelector(".app-sisi-menu") as HTMLElement).getAllByRole("link").map((l) => l.textContent);
    expect(nama.slice(0, 2)).toEqual(["Kasir", "Persetujuan"]);
    expect(nama).toContain("Laporan");
  });

  it("shows a closed group's links only after its row is clicked, and hides them again", async () => {
    const u = userEvent.setup();
    await pasang("pemilik@contoh.test");
    const g = await grup("PEMBELIAN");
    expect(ADA("Supplier")).toBeNull();
    await u.click(g);
    expect(g.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(g.getAttribute("aria-controls") ?? "")).not.toBeNull();
    expect(ADA("Pembelian")).not.toBeNull();
    expect(ADA("Supplier")).not.toBeNull();
    expect((await grup("PENJUALAN")).getAttribute("aria-expanded")).toBe("true"); // opening one closes none
    await u.click(g);
    expect(ADA("Supplier")).toBeNull();
  });

  it("toggles with the keyboard (Enter and Space)", async () => {
    const u = userEvent.setup();
    await pasang("pemilik@contoh.test");
    const g = await grup("BARANG & STOK");
    g.focus();
    await u.keyboard("{Enter}");
    expect(ADA("Stok opname")).not.toBeNull();
    await u.keyboard(" ");
    expect(ADA("Stok opname")).toBeNull();
  });

  it("remembers the open groups across a remount", async () => {
    const u = userEvent.setup();
    const { unmount } = await pasang("pemilik@contoh.test");
    await u.click(await grup("PEMBELIAN"));
    await u.click(await grup("PENJUALAN"));
    expect(JSON.parse(localStorage.getItem("pos:menu:grup") ?? "{}")).toMatchObject({ pembelian: true, penjualan: false });
    unmount();
    await pasang("pemilik@contoh.test");
    expect((await grup("PEMBELIAN")).getAttribute("aria-expanded")).toBe("true");
    expect((await grup("PENJUALAN")).getAttribute("aria-expanded")).toBe("false");
    expect(ADA("Supplier")).not.toBeNull();
    expect(ADA("Ditahan")).toBeNull();
  });

  it("opens the group of the current page on load, and tints it when the user closes it", async () => {
    const u = userEvent.setup();
    await pasang("pemilik@contoh.test", "/galat");
    const g = await grup("PENGATURAN");
    expect(g.getAttribute("aria-expanded")).toBe("true");
    expect(ADA("Galat")?.className).toContain("aktif");
    expect(g.className).toContain("berisi-aktif");
    await u.click(g);
    expect(g.getAttribute("aria-expanded")).toBe("false");
    expect(g.className).toContain("berisi-aktif"); // still marked as holding the page
    expect((await grup("PEMBELIAN")).className).not.toContain("berisi-aktif");
  });

  it("hides a group with no item for the role, and shows a one-item group as a plain link", async () => {
    await pasang("senior@contoh.test");
    expect(await screen.findByRole("link", { name: "Kasir" })).toBeTruthy();
    for (const g of ["PEMBELIAN", "PENGATURAN"]) expect(screen.queryByRole("button", { name: g })).toBeNull();
    // the senior's stock items are Penyesuaian stok and (since the PC count) Hitung stok: a group again
    expect(screen.getByRole("button", { name: "BARANG & STOK" })).toBeTruthy();
    expect(ADA("Barang")).toBeNull();
    expect(ADA("Galat")).toBeNull();
    expect(screen.getByRole("button", { name: "KEUANGAN" })).toBeTruthy(); // Kas harian and Bayar tempo: still a group
    expect(ADA("Utang supplier")).toBeNull();
  });

  it("shows Sesi kas (KEUANGAN) and Kartu stok (BARANG & STOK) to the owner only", async () => {
    const u = userEvent.setup();
    const pemilik = await pasang("pemilik@contoh.test");
    await u.click(await grup("BARANG & STOK"));
    expect(ADA("Sesi kas")).not.toBeNull();
    expect(ADA("Kartu stok")).not.toBeNull();
    pemilik.unmount();
    for (const email of ["senior@contoh.test", "kasir@contoh.test", "konsultan@contoh.test"]) {
      const { unmount } = await pasang(email);
      await screen.findAllByRole("link", { name: "Kasir" });
      expect(ADA("Sesi kas")).toBeNull();
      expect(ADA("Kartu stok")).toBeNull();
      unmount();
    }
  });

  it("gives the cashier PENJUALAN and KEUANGAN only", async () => {
    await pasang("kasir@contoh.test");
    await grup("PENJUALAN");
    expect([...document.querySelectorAll(".app-sisi-grup-tombol")].map((b) => b.textContent)).toEqual(["PENJUALAN", "KEUANGAN"]);
    expect(ADA("Penyesuaian stok")).toBeNull();
  });

  it("icon-only: group icons show, no group links, and a click widens the sidebar and opens that group", async () => {
    const u = userEvent.setup();
    localStorage.setItem("pos:menu:ciut", "1");
    await pasang("pemilik@contoh.test");
    const g = await grup("PEMBELIAN");
    expect(document.querySelector(".app-rangka")?.getAttribute("data-ciut")).toBe("ya");
    expect(g.getAttribute("title")).toBe("PEMBELIAN");
    expect(g.querySelector("svg")).not.toBeNull();
    expect(ADA("Kasir")).not.toBeNull(); // top-level links stay
    expect(ADA("Riwayat")).toBeNull(); // even the default-open group's links are not listed
    await u.click(g);
    expect(document.querySelector(".app-rangka")?.getAttribute("data-ciut")).toBeNull();
    expect(localStorage.getItem("pos:menu:ciut")).toBe("0");
    expect(ADA("Supplier")).not.toBeNull();
  });

  it("uses line icons, not the old two-letter marks", async () => {
    await pasang("pemilik@contoh.test");
    await grup("PENJUALAN");
    for (const ikon of document.querySelectorAll(".app-sisi-menu .app-sisi-ikon")) {
      expect(ikon.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
      expect(ikon.textContent).toBe("");
    }
  });

  it("is still left out of a print: the sidebar is jangan-cetak and the print CSS hides it", async () => {
    await pasang("pemilik@contoh.test");
    await grup("PENJUALAN");
    expect(screen.getByLabelText("Menu samping").className).toContain("jangan-cetak");
    const css = readFileSync(join(import.meta.dirname, "../src/gaya/app.css"), "utf8");
    expect(css).toMatch(/@media print \{\s*\.app-sisi,\s*\.app-strip,\s*\.app-latar \{\s*display: none !important;/);
  });
});
