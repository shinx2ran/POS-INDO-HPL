// Daftar galat (owner only): the date range is checked before any read, so a cleared date field is a message and not
// a "Tidak ada koneksi" (a read that throws marks the whole app offline). Every name and number is invented.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { SEKARANG } from "./bantu.ts";

async function siap() {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("pemilik@contoh.test", "sandi123");
  render(
    <MemoryRouter initialEntries={["/galat"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  await screen.findByRole("table", { name: "Galat" });
  return a;
}

describe("Daftar galat: the date range", () => {
  it("reads for a good range", async () => {
    const a = await siap();
    const mata = vi.spyOn(a, "daftarGalat");
    fireEvent.change(screen.getByLabelText("Dari"), { target: { value: "2026-12-01" } });
    await waitFor(() => expect(mata).toHaveBeenCalled());
    expect(screen.queryByText("Isi tanggal Dari dan Sampai")).toBeNull();
  });

  it("sends no read and shows a message for an empty date, not 'Tidak ada koneksi'", async () => {
    const a = await siap();
    await screen.findByText("Tidak ada galat");
    const mata = vi.spyOn(a, "daftarGalat");
    fireEvent.change(screen.getByLabelText("Dari"), { target: { value: "" } });
    expect(await screen.findByText("Isi tanggal Dari dan Sampai")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Dari"), { target: { value: "2026-12-07" } });
    await waitFor(() => expect(mata).toHaveBeenCalled());       // a good range reads again
    mata.mockClear();
    fireEvent.change(screen.getByLabelText("Sampai"), { target: { value: "" } });
    expect(await screen.findByText("Isi tanggal Dari dan Sampai")).toBeTruthy();
    expect(mata).not.toHaveBeenCalled();
    expect(screen.queryByText("Tidak ada koneksi")).toBeNull();
    expect(screen.queryByText("Tidak ada galat")).toBeNull();
  });

  it("drops a read that is still pending when the date is cleared: the old range's list never shows next to the message", async () => {
    const a = await siap();
    await screen.findByText("Tidak ada galat");
    let lepas: (() => void) | null = null;
    vi.spyOn(a, "daftarGalat").mockImplementation(async () => {
      await new Promise<void>((r) => { lepas = r; });
      return [{ id: "g-1", waktu: SEKARANG.toISOString(), jenis: "penolakan", kode: "ZZKODE", pesan: "uji", aksi: null, jalur: null, uid: null, kunci: null, rincian: null, sqlstate: null }] as never;
    });
    fireEvent.change(screen.getByLabelText("Dari"), { target: { value: "2026-12-01" } });
    await waitFor(() => expect(lepas).not.toBeNull());
    fireEvent.change(screen.getByLabelText("Dari"), { target: { value: "" } });
    expect(await screen.findByText("Isi tanggal Dari dan Sampai")).toBeTruthy();
    lepas!();
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText("ZZKODE")).toBeNull();
  });

  it("sends no read when Dari is after Sampai", async () => {
    const a = await siap();
    const mata = vi.spyOn(a, "daftarGalat");
    fireEvent.change(screen.getByLabelText("Sampai"), { target: { value: "2026-12-01" } });
    fireEvent.change(screen.getByLabelText("Dari"), { target: { value: "2026-12-05" } });
    expect(await screen.findByText("Tanggal Dari harus sebelum atau sama dengan Sampai")).toBeTruthy();
    expect(screen.queryByText("Tidak ada koneksi")).toBeNull();
    mata.mockClear();
    fireEvent.change(screen.getByLabelText("Dari"), { target: { value: "2026-12-01" } });
    await waitFor(() => expect(mata).toHaveBeenCalled());
    expect(screen.queryByText("Tanggal Dari harus sebelum atau sama dengan Sampai")).toBeNull();
  });
});
