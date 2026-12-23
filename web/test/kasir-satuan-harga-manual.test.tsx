// [rev 3.56] A typed price ("harga manual") belongs to the unit it was typed for: another unit goes back to the list price of that unit, and
// the cashier is told. "Lem" sells by the kaleng (list 52,000) and by the dus of 12 (list 600,000). Every name and number is invented.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, hargaManual } from "./bantu.ts";

const PESAN = "Harga manual dilepas karena satuan diganti. Ketik lagi bila perlu.";

async function siap() {
  const u = userEvent.setup();
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("kasir@contoh.test", "sandi123");
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  render(<MemoryRouter initialEntries={["/kasir"]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  await u.type(cari, "lem");
  await screen.findAllByRole("option");
  await u.keyboard("{Enter}");
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
  return { u, a };
}
const total = () => screen.getByTestId("total").textContent;

it("a price typed for one kaleng is dropped when the line becomes a dus of 12: the list price of the dus is shown, said and saved", async () => {
  const { u, a } = await siap();
  await hargaManual(u, screen.getByTitle("Harga manual"), "50000");
  await waitFor(() => expect(total()).toBe("Total Rp 50.000"));
  await u.selectOptions(screen.getByLabelText("Satuan baris 1"), "dus");
  await waitFor(() => expect(total()).toBe("Total Rp 600.000"));
  expect(screen.queryByTestId("harga-manual")).toBeNull();
  expect(screen.getByText(PESAN)).toBeTruthy();
  await u.click(screen.getByRole("button", { name: /Proses/ }));
  await screen.findByTestId("nomor-nota");
  const m = a.log.find((x) => x.aksi === "simpan_nota")!.muatan as { total_tampil: number; baris: { harga_manual: unknown }[] };
  expect(m.total_tampil).toBe(600_000);
  expect(m.baris[0]!.harga_manual).toBeNull();
});

it("the same unit picked again keeps the typed price, and a unit change of a line without one says nothing", async () => {
  const { u } = await siap();
  const satuan = screen.getByLabelText("Satuan baris 1") as HTMLSelectElement;
  await u.selectOptions(satuan, "dus");
  await waitFor(() => expect(total()).toBe("Total Rp 600.000"));
  expect(screen.queryByText(PESAN)).toBeNull();
  await hargaManual(u, screen.getByTitle("Harga manual"), "590000");
  await waitFor(() => expect(total()).toBe("Total Rp 590.000"));
  fireEvent.change(satuan, { target: { value: satuan.value } });
  await u.selectOptions(satuan, "dus");
  expect(total()).toBe("Total Rp 590.000");
  expect(screen.queryByText(PESAN)).toBeNull();
});
