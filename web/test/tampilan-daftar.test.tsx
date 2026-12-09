// Display polish: list tables (headings, scroll container), the green success notice and the date style on Kas harian,
// the outline style of the dangerous buttons. Every name and number is invented.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { SEKARANG } from "./bantu.ts";

afterEach(() => vi.restoreAllMocks());

async function pasang(email: string, jalur: string) {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk(email, "sandi123");
  localStorage.setItem("pos:perangkat", "PC kasir");
  render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  return a;
}

describe("list tables", () => {
  it("Pembelian: Sisa and Jatuh tempo are two separate headings, inside a sideways-scrolling card", async () => {
    await pasang("pemilik@contoh.test", "/pembelian");
    const tabel = await screen.findByRole("table", { name: "Daftar pembelian" });
    const sisa = within(tabel).getByRole("columnheader", { name: "Sisa" });
    const tempo = within(tabel).getByRole("columnheader", { name: "Jatuh tempo" });
    expect(sisa).not.toBe(tempo);
    expect(sisa.textContent).toBe("Sisa");
    expect(tempo.textContent).toBe("Jatuh tempo");
    expect(tabel.parentElement?.className).toContain("overflow-x-auto");
  });

  it("Riwayat: the last column is headed Status; the table scrolls sideways inside a card", async () => {
    await pasang("kasir@contoh.test", "/riwayat");
    const tabel = await screen.findByRole("table", { name: "Daftar nota" });
    const kepala = within(tabel).getAllByRole("columnheader").map((h) => h.textContent);
    expect(kepala).toEqual(["Nomor", "Waktu", "Pembeli", "Kasir", "Bayar", "Total", "Status"]);
    expect(tabel.parentElement?.className).toContain("overflow-x-auto");
    expect(tabel.parentElement?.className).toContain("bg-white");
  });
});

describe("Kas harian", () => {
  it("shows the opened drawer as a green success notice, the date as 07 Des 2026 and Tutup laci as an outline button", async () => {
    const u = userEvent.setup();
    await pasang("kasir@contoh.test", "/kas");
    await u.type(await screen.findByLabelText("Modal awal (uang di laci)"), "50000");
    await u.click(screen.getByRole("button", { name: "Buka laci" }));
    const notice = await screen.findByText("Laci dibuka");
    expect(notice.className).toContain("bg-green-50");
    expect(notice.className).not.toContain("amber");
    const sesi = await screen.findByRole("region", { name: "Sesi kas" });
    expect(within(sesi).getByText("07 Des 2026")).toBeTruthy();
    expect(sesi.textContent).not.toContain("2026-12-07");
    expect(screen.getByRole("button", { name: "Tutup laci" }).className).toContain("tombol-bahaya-garis");
  });
});
