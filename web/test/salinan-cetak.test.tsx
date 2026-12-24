// [rev 3.18, decision 288] One printed copy by default. The owner's switch "Cetak nota rangkap dua" (Pengaturan nota)
// saves salinan_cetak 1 or 2 through simpan_toko and the print view follows without a reload; a stored 3 to 5 is kept
// while ticked. The automatic print dialog opens once per saved document (cetakan), also across Cetak → Surat jalan →
// Back. Every name here is invented.
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NotaLengkap } from "../src/data/jenis.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { Cetak } from "../src/hal/Cetak.tsx";
import { PengaturanNota } from "../src/hal/PengaturanNota.tsx";
import { SuratJalan } from "../src/hal/SuratJalan.tsx";
import { PenyediaApp, useApp } from "../src/konteks.tsx";
import { CV, muatanTunai, palsuMasuk, satuanDari } from "./bantu.ts";

/** Buttons that stand in for what Kasir does after a save (a new cetakan with the store's copies) and for the browser's Back. */
function Alat({ nota }: { nota: NotaLengkap }) {
  const { aturCetakan, tokoAktif } = useApp();
  const navigate = useNavigate();
  return (
    <div>
      <button onClick={() => { aturCetakan({ jenis: "nota", nota, salinan: tokoAktif?.toko.salinanCetak ?? 1, kembaliKe: "/kasir" }); navigate("/cetak"); }}>Cetakan baru</button>
      <button onClick={() => navigate(-1)}>Mundur</button>
    </div>
  );
}
function pasang(a: AdapterPalsu, nota: NotaLengkap, awal = "/pengaturan-nota") {
  return render(
    <MemoryRouter initialEntries={[awal]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji">
        <Alat nota={nota} />
        <Routes>
          <Route path="/pengaturan-nota" element={<PengaturanNota />} />
          <Route path="/cetak" element={<Cetak />} />
          <Route path="/surat-jalan" element={<SuratJalan />} />
        </Routes>
      </PenyediaApp>
    </MemoryRouter>,
  );
}
async function nota(a: AdapterPalsu): Promise<NotaLengkap> {
  const s = await satuanDari(a, CV, "HPL-0001");
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "2", 370_000));
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return (j.data as { nota: NotaLengkap }).nota;
}
const tokoSaya = async (a: AdapterPalsu) => (await a.siapaSaya())!.keanggotaan.find((k) => k.toko.id === CV)!.toko;
const kotak = () => screen.getByLabelText(/Cetak nota rangkap dua/) as HTMLInputElement;

beforeEach(() => localStorage.setItem("pos:perangkat", "PC kasir"));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); localStorage.removeItem("pos:terkunci"); document.documentElement.classList.remove("layar-terkunci"); });

describe("Pengaturan nota: Cetak nota rangkap dua", () => {
  it("is off by default (one copy), shows its helper text, and ticking then saving stores 2; the print view shows Salinan 2 without a reload", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("pemilik@contoh.test");
    const n = await nota(a);
    pasang(a, n);
    await screen.findByLabelText(/Merek di nota/);
    expect(kotak().checked).toBe(false);
    expect(screen.getByText("Mati: satu lembar per nota. Hidup: dua lembar (satu untuk toko).")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Simpan" }) as HTMLButtonElement).disabled).toBe(true);
    // before: one copy
    await u.click(screen.getByRole("button", { name: "Cetakan baru" }));
    expect(await screen.findAllByTestId("kertas-nota")).toHaveLength(1);
    expect(screen.getByText(/Salinan/).textContent).toBe("Salinan 1");
    await u.click(screen.getByRole("button", { name: "Mundur" }));
    await u.click(await screen.findByLabelText(/Cetak nota rangkap dua/));
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText(/Pengaturan nota tersimpan/)).toBeTruthy();
    expect((await tokoSaya(a)).salinanCetak).toBe(2);
    expect(a.log.filter((x) => x.aksi === "simpan_toko").map((x) => x.muatan)).toEqual([{ versi: 1, merek_cetak: null, pesan_nota: null, salinan_cetak: 2 }]);
    // after, in the same app session: two copies
    await u.click(screen.getByRole("button", { name: "Cetakan baru" }));
    expect(await screen.findAllByTestId("kertas-nota")).toHaveLength(2);
    expect(screen.getByText(/Salinan/).textContent).toBe("Salinan 2");
  });

  it("unticking saves 1 and the print view goes back to Salinan 1", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("pemilik@contoh.test");
    const n = await nota(a);
    await a.aksiSekali("simpan_toko", CV, kunciBaru(), { versi: 1, salinan_cetak: 2 });
    pasang(a, n);
    await screen.findByLabelText(/Merek di nota/);
    await waitFor(() => expect(kotak().checked).toBe(true));
    await u.click(kotak());
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText(/Pengaturan nota tersimpan/)).toBeTruthy();
    expect((await tokoSaya(a)).salinanCetak).toBe(1);
    await u.click(screen.getByRole("button", { name: "Cetakan baru" }));
    expect(await screen.findAllByTestId("kertas-nota")).toHaveLength(1);
    expect(screen.getByText(/Salinan/).textContent).toBe("Salinan 1");
  });

  it("a stored 3 to 5 shows ticked with 'Saat ini N lembar'; unticking saves 1, and ticked leaves the number alone", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("pemilik@contoh.test");
    const n = await nota(a);
    await a.aksiSekali("simpan_toko", CV, kunciBaru(), { versi: 1, salinan_cetak: 3 });
    pasang(a, n);
    await screen.findByLabelText(/Merek di nota/);
    await waitFor(() => expect(kotak().checked).toBe(true));
    expect(screen.getByText("Saat ini 3 lembar")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Simpan" }) as HTMLButtonElement).disabled).toBe(true); // ticked = unchanged
    await u.click(kotak());
    await u.click(kotak()); // untick and tick again: still 3, nothing to save
    expect((screen.getByRole("button", { name: "Simpan" }) as HTMLButtonElement).disabled).toBe(true);
    await u.click(kotak());
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText(/Pengaturan nota tersimpan/)).toBeTruthy();
    expect((await tokoSaya(a)).salinanCetak).toBe(1);
  });

  it("the fake backend refuses a copy count outside 1 to 5", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    for (const v of [0, 6, 1.5, "2"]) {
      const j = await a.aksiSekali("simpan_toko", CV, kunciBaru(), { versi: 1, salinan_cetak: v });
      expect(j.ok).toBe(false);
    }
    expect((await tokoSaya(a)).salinanCetak).toBe(1);
  });
});

describe("the automatic print dialog opens once per cetakan", () => {
  it("once across Cetak → Surat jalan → Back, again for a new cetakan, and the Cetak button always prints", async () => {
    vi.stubEnv("MODE", "production");
    const u = userEvent.setup();
    const a = await palsuMasuk("kasir@contoh.test");
    const n = await nota(a);
    const cetak = vi.spyOn(window, "print").mockImplementation(() => undefined);
    pasang(a, n, "/surat-jalan");
    await u.click(await screen.findByRole("button", { name: "Cetakan baru" }));
    await waitFor(() => expect(cetak).toHaveBeenCalledTimes(1));
    await u.click(await screen.findByRole("button", { name: "Surat jalan" }));
    await screen.findAllByTestId("kertas-surat-jalan");
    await u.click(screen.getByRole("button", { name: "Mundur" })); // Cetak remounts
    await screen.findAllByTestId("kertas-nota");
    await new Promise((r) => setTimeout(r, 700));
    expect(cetak).toHaveBeenCalledTimes(1);
    // the manual button still works, any number of times
    await u.click(screen.getByRole("button", { name: "Cetak" }));
    await u.click(screen.getByRole("button", { name: "Cetak" }));
    await waitFor(() => expect(cetak).toHaveBeenCalledTimes(3));
    // a new cetakan opens the dialog by itself again
    await u.click(screen.getByRole("button", { name: "Cetakan baru" }));
    await waitFor(() => expect(cetak).toHaveBeenCalledTimes(4));
    await new Promise((r) => setTimeout(r, 700));
    expect(cetak).toHaveBeenCalledTimes(4);
  });

  // [rev 3.56] While the screen lock shows, print gives an empty page (KunciLayar, k6K-7): a nota answered under the lock waits for it.
  it("waits while the screen lock shows and opens by itself once the lock is gone", async () => {
    vi.stubEnv("MODE", "production");
    const u = userEvent.setup();
    const a = await palsuMasuk("kasir@contoh.test");
    const n = await nota(a);
    const cetak = vi.spyOn(window, "print").mockImplementation(() => undefined);
    localStorage.setItem("pos:terkunci", "uid-kasir-1");
    pasang(a, n, "/surat-jalan");
    await u.click(await screen.findByRole("button", { name: "Cetakan baru" }));
    await screen.findAllByTestId("kertas-nota");
    await new Promise((r) => setTimeout(r, 700));
    expect(cetak).not.toHaveBeenCalled();
    act(() => { localStorage.removeItem("pos:terkunci"); window.dispatchEvent(new StorageEvent("storage", { key: "pos:terkunci", newValue: null })); });
    await waitFor(() => expect(cetak).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 700));
    expect(cetak).toHaveBeenCalledTimes(1);
  });

  it("never opens by itself while the page carries the lock's print mark, whatever else is known", async () => {
    vi.stubEnv("MODE", "production");
    const u = userEvent.setup();
    const a = await palsuMasuk("kasir@contoh.test");
    const n = await nota(a);
    const cetak = vi.spyOn(window, "print").mockImplementation(() => undefined);
    pasang(a, n, "/surat-jalan");
    document.documentElement.classList.add("layar-terkunci");
    await u.click(await screen.findByRole("button", { name: "Cetakan baru" }));
    await screen.findAllByTestId("kertas-nota");
    await new Promise((r) => setTimeout(r, 700));
    expect(cetak).not.toHaveBeenCalled();
  });
});
