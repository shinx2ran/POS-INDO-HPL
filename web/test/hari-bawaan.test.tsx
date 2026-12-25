// The day a list screen starts on is today in WIB, not the UTC day. The test clock (jam-uji.ts) starts every file at
// 05:40 WIB on 25 Dec 2026, when the UTC day is still the 24th: a screen that took its day from UTC
// (new Date().toISOString().slice(0, 10)) shows the 24th here. Found missing on 25 Dec 2026: with that fault put into
// any of these five screens, no test failed. The other screens with a day of their own are listed in
// docs/backlog-after-opening.md ("Tests and the calendar").
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { tanggalWib } from "../src/data/waktu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { SEKARANG } from "./bantu.ts";

describe("the day a list screen starts on", () => {
  it("the test clock is where these tests need it: the WIB day is not the UTC day", () => {
    expect(tanggalWib(new Date())).toBe("2026-12-25");
    expect(new Date().toISOString().slice(0, 10)).toBe("2026-12-24");
  });

  it.each([
    ["/riwayat", "Sampai"],
    ["/laporan/penjualan", "Sampai"],
    ["/pembelian", "Sampai tanggal"],
    ["/riwayat-perubahan", "Sampai"],
    ["/galat", "Sampai"],
  ])("%s: the range ends today in WIB", async (jalur, label) => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("pemilik@contoh.test", "sandi123");
    render(<MemoryRouter initialEntries={[jalur]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
    expect((await screen.findByLabelText<HTMLInputElement>(label)).value).toBe("2026-12-25");
    cleanup();
  });
});
