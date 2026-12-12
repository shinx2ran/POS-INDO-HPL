import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG } from "./bantu.ts";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: SEKARANG }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

it("ordinary sale: the send landed but its answer was lost, the cart is edited and saved again: KUNCI_SUDAH_DIPAKAI keeps the Periksa banner", async () => {
  const u = userEvent.setup();
  const a = new AdapterPalsu({ sekarang: () => new Date() });
  await a.masuk("kasir@contoh.test", "sandi123");
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  const asli = a.aksiSekali.bind(a);
  let putus = true; let pertama = true; const kode: string[] = [];
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
    if (ak === "simpan_nota" && putus) {
      if (pertama) { pertama = false; await asli(ak, toko, kunci, muatan); }
      throw new GalatTransport("Failed to fetch");
    }
    const j = await asli(ak, toko, kunci, muatan);
    if (ak === "simpan_nota") kode.push(j.kode);
    return j;
  });
  render(<MemoryRouter initialEntries={["/kasir"]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  await u.type(cari, "LEM-0001");
  await screen.findByRole("option", { name: /Lem Kuning/ });
  await u.keyboard("{Enter}");
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang").length).toBeGreaterThan(0));
  await u.click(screen.getByRole("button", { name: "Proses (F9)" }));
  await screen.findByText(/Hasil simpan belum diketahui/, {}, { timeout: 25_000 });
  const q = screen.getByLabelText("Qty baris 1");
  expect(q.matches(":disabled")).toBe(true);   // the entry is locked while the outcome is unknown (the cart is what was sent)
  // defence in depth: should the cart still change (the lock is lifted by hand in the DOM), the database's KUNCI_SUDAH_DIPAKAI still holds
  q.closest("fieldset")!.removeAttribute("disabled");
  await u.clear(q); await u.type(q, "2{Enter}");
  putus = false;
  await u.click(screen.getByRole("button", { name: "Proses (F9)" }));
  await waitFor(() => expect(kode.length).toBe(1));
  await new Promise((r) => setTimeout(r, 300));
  expect(kode).toEqual(["KUNCI_SUDAH_DIPAKAI"]);
  // the earlier send did land: the way to its nota stays, and Periksa opens it (one nota, qty 1)
  const kunci = a.log.find((l) => l.aksi === "simpan_nota")!.kunci;
  expect(await a.notaByKunci(CV, kunci)).toHaveLength(1);
  expect(screen.queryByText(/Hasil simpan belum diketahui/)).not.toBeNull();
  await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
  await screen.findByTestId("kertas-nota");
  expect(new Set(a.log.filter((l) => l.aksi === "simpan_nota").map((l) => l.kunci)).size).toBe(1);
}, 60_000);
