import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";

// CV's first selling day is 1 Dec 2026 (the fake backend's data). Before it no store sells: Kasir shows a message only.
const SEBELUM = new Date("2026-11-30T16:30:00Z");   // 30 Nov 23:30 WIB
const SESUDAH = new Date("2026-11-30T17:30:00Z");   // 1 Dec 00:30 WIB

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: SEBELUM }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

it("the first selling day arrives while Kasir stays open: the message gives way to the cashier screen without a hook-count error", async () => {
  const galat = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const a = new AdapterPalsu({ sekarang: () => new Date() });
  await a.masuk("kasir@contoh.test", "sandi123");
  localStorage.setItem("pos:perangkat", "PC kasir");
  const pohon = () => (
    <MemoryRouter initialEntries={["/kasir"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>
  );
  const { rerender } = render(pohon());
  await screen.findByText(/Belum ada toko yang mulai berjualan/);
  expect(screen.queryByRole("textbox", { name: "Cari barang" })).toBeNull();

  // the clock passes midnight; the provider reads the date at its next render (any re-render of the app does it)
  vi.setSystemTime(SESUDAH);
  rerender(pohon());
  await screen.findByRole("textbox", { name: "Cari barang" });
  expect(screen.queryByText(/Belum ada toko yang mulai berjualan/)).toBeNull();
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  expect(galat.mock.calls.flat().map(String).join("\n")).not.toMatch(/Rendered more hooks|Rendered fewer hooks/);
});

// [rev 3.56] nothing re-renders the app here: the till itself must notice the new day
it.each([
  ["within 30 seconds, by itself", async () => { await vi.advanceTimersByTimeAsync(30_000); }],
  ["when the window gets the focus", async () => { window.dispatchEvent(new Event("focus")); }],
  ["when the tab is shown again", async () => { document.dispatchEvent(new Event("visibilitychange")); }],
])("a till left open across the start date opens for selling %s", async (_nama, pemicu) => {
  vi.useRealTimers();
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"], now: SEBELUM });
  const a = new AdapterPalsu({ sekarang: () => new Date() });
  await a.masuk("kasir@contoh.test", "sandi123");
  localStorage.setItem("pos:perangkat", "PC kasir");
  render(
    <MemoryRouter initialEntries={["/kasir"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  await screen.findByText(/Belum ada toko yang mulai berjualan/);
  await act(async () => { vi.setSystemTime(SESUDAH); });
  await act(pemicu);
  expect(screen.queryByText(/Belum ada toko yang mulai berjualan/)).toBeNull();
  expect(await screen.findByRole("textbox", { name: "Cari barang" })).toBeTruthy();
});
