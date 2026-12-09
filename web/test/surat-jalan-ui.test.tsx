import { existsSync, readFileSync } from "node:fs";
// The "Surat jalan" button and print view: shown for a saved nota (after a save and in Riwayat), hidden for a
// cancelled one, the size switch (Thermal / A5, remembered), the typed address shown in the printout, and one
// surat jalan per nota of a two-store cart. Display-only: no write is sent. Every name is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "../src/App.tsx";
import type { NotaLengkap } from "../src/data/jenis.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { Cetak } from "../src/hal/Cetak.tsx";
import { SuratJalan } from "../src/hal/SuratJalan.tsx";
import { PenyediaApp, useApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";

const FEB = new Date("2027-02-02T03:00:00Z");
type M = Record<string, unknown>;

async function masuk(sekarang = SEKARANG) {
  const a = new AdapterPalsu({ sekarang: () => sekarang });
  await a.masuk("kasir@contoh.test", "sandi123");
  for (const t of sekarang === FEB ? [CV, TOKO2] : [CV]) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
async function jual(a: AdapterPalsu, ekstra: M = {}, total = 370_000): Promise<NotaLengkap> {
  const s = await satuanDari(a, CV, "HPL-0001");
  const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "2", total, ekstra));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return (j.data as { nota: NotaLengkap }).nota;
}

/** Puts notas on the print state like Kasir does after a save, then shows the print routes. */
function Semai({ nota, lain }: { nota: NotaLengkap; lain?: NotaLengkap }) {
  const { aturCetakan } = useApp();
  useEffect(() => { aturCetakan({ jenis: "nota", nota, salinan: 1, kembaliKe: "/kasir", ...(lain ? { lain: { nota: lain, salinan: 1 } } : {}) }); }, [aturCetakan, nota, lain]);
  return null;
}
function pasangCetak(a: AdapterPalsu, nota: NotaLengkap, lain?: NotaLengkap, awal = "/cetak") {
  return render(
    <MemoryRouter initialEntries={[awal]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji">
        <Semai nota={nota} {...(lain ? { lain } : {})} />
        <Routes><Route path="/cetak" element={<Cetak />} /><Route path="/surat-jalan" element={<SuratJalan />} /></Routes>
      </PenyediaApp>
    </MemoryRouter>,
  );
}
function pasangApp(a: AdapterPalsu) {
  return render(
    <MemoryRouter initialEntries={["/riwayat"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}

beforeEach(() => { localStorage.removeItem("pos:surat-jalan:ukuran"); localStorage.removeItem("pos:sj:rangkap"); });

/** The surat jalan screen with "Rangkap dua" ticked, as the owner's cashier would have it on this device. */
const rangkap = () => localStorage.setItem("pos:sj:rangkap", "2");

describe("Surat jalan button and print view", () => {
  it("shows next to Cetak after a save and opens one surat jalan of two sheets when Rangkap dua is on", async () => {
    const u = userEvent.setup();
    rangkap();
    const a = await masuk();
    const n = await jual(a);
    pasangCetak(a, n);
    await u.click(await screen.findByRole("button", { name: "Surat jalan" }));
    expect(await screen.findAllByTestId("kertas-surat-jalan")).toHaveLength(2);
    expect(screen.getAllByTestId("judul-surat-jalan")[0]!.textContent).toBe("SURAT JALAN");
    expect(screen.getAllByTestId("lembar-surat-jalan").map((x) => x.textContent)).toEqual(["Lembar 1 dari 2", "Lembar 2 dari 2"]);
    const baris = within(screen.getAllByTestId("kertas-surat-jalan")[0]!).getAllByTestId("baris-surat-jalan");
    expect(baris).toHaveLength(1);
    expect(baris[0]!.textContent).toContain("2");
    // no write was sent by opening it
    expect(a.log.filter((x) => x.aksi !== "buka_sesi_kas" && x.aksi !== "simpan_nota")).toEqual([]);
  });

  it("prints one copy by default: one sheet, no Lembar line, no cut line, and nothing reserved for a second", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    pasangCetak(a, await jual(a), undefined, "/surat-jalan");
    expect(await screen.findAllByTestId("kertas-surat-jalan")).toHaveLength(1);
    expect(screen.queryByTestId("lembar-surat-jalan")).toBeNull();
    expect((screen.getByLabelText("Rangkap dua") as HTMLInputElement).checked).toBe(false);
    await u.selectOptions(screen.getByLabelText("Ukuran"), "A5");
    expect(screen.getByTestId("kertas-surat-jalan").hasAttribute("data-tunggal")).toBe(true);
    const css = readFileSync(existsSync("web/src/gaya/app.css") ? "web/src/gaya/app.css" : "src/gaya/app.css", "utf8");
    expect(css).toMatch(/\.kertas-a5\[data-tunggal\]::before\s*\{\s*content:\s*none/);
  });

  it("ticking Rangkap dua restores the two-copy layout and is remembered across a remount; unticking goes back to one", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    const n = await jual(a);
    const { unmount } = pasangCetak(a, n, undefined, "/surat-jalan");
    await u.click(await screen.findByLabelText("Rangkap dua"));
    expect(screen.getAllByTestId("kertas-surat-jalan")).toHaveLength(2);
    expect(screen.getAllByTestId("lembar-surat-jalan").map((l) => l.textContent)).toEqual(["Lembar 1 dari 2", "Lembar 2 dari 2"]);
    expect(screen.getAllByTestId("kertas-surat-jalan").every((e) => !e.hasAttribute("data-tunggal"))).toBe(true);
    expect(localStorage.getItem("pos:sj:rangkap")).toBe("2");
    unmount();
    pasangCetak(a, n, undefined, "/surat-jalan");
    expect(((await screen.findByLabelText("Rangkap dua")) as HTMLInputElement).checked).toBe(true);
    expect(screen.getAllByTestId("kertas-surat-jalan")).toHaveLength(2);
    await u.click(screen.getByLabelText("Rangkap dua"));
    expect(screen.getAllByTestId("kertas-surat-jalan")).toHaveLength(1);
    expect(localStorage.getItem("pos:sj:rangkap")).toBe("1");
  });

  it("an unreadable stored value means one copy", async () => {
    localStorage.setItem("pos:sj:rangkap", "banyak");
    const a = await masuk();
    pasangCetak(a, await jual(a), undefined, "/surat-jalan");
    expect(await screen.findAllByTestId("kertas-surat-jalan")).toHaveLength(1);
  });

  it("a two-store cart keeps one surat jalan per store with one copy, and two each with the tick", async () => {
    const u = userEvent.setup();
    const a = await masuk(FEB);
    const h = await satuanDari(a, CV, "HPL-0001");
    const c = await satuanDari(a, TOKO2, "CAT-0005");
    const { versi: _v, ...nCv } = muatanTunai(h, "1", 185_000);
    const { versi: _w, ...nT2 } = muatanTunai(c, "2", 190_000);
    const j = await a.aksiSekali("simpan_keranjang", CV, kunciBaru(), { versi: 1, keranjang_id: crypto.randomUUID(), bagian: [{ toko_id: CV, ...nCv }, { toko_id: TOKO2, ...nT2 }] });
    const [n1, n2] = [...(j.data as { nota: NotaLengkap[] }).nota].sort((x, y) => (x.toko_id < y.toko_id ? -1 : 1));
    pasangCetak(a, n1!, n2!, "/surat-jalan");
    const satu = await screen.findAllByTestId("kertas-surat-jalan");
    expect(satu).toHaveLength(2);
    expect(satu[0]!.textContent).toContain(n1!.nomor);
    expect(satu[1]!.textContent).toContain(n2!.nomor);
    await u.click(screen.getByLabelText("Rangkap dua"));
    expect(screen.getAllByTestId("kertas-surat-jalan")).toHaveLength(4);
  });

  it("is offered on the till's PC only: a phone sees no Surat jalan button on the print page", async () => {
    const a = await masuk();
    const n = await jual(a);
    localStorage.setItem("pos:perangkat", "Ponsel");
    pasangCetak(a, n);
    await screen.findAllByTestId("kertas-nota");
    expect(screen.queryByRole("button", { name: "Surat jalan" })).toBeNull();
  });

  it("the size switch changes the paper and is remembered on the device; the default is Thermal", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    const n = await jual(a);
    pasangCetak(a, n, undefined, "/surat-jalan");
    const pilih = (await screen.findByLabelText("Ukuran")) as HTMLSelectElement;
    expect(pilih.value).toBe("thermal");
    expect(screen.getAllByTestId("kertas-surat-jalan")[0]!.className).toBe("surat-jalan kertas-nota");
    expect(screen.queryByTestId("gaya-a5")).toBeNull();
    await u.selectOptions(pilih, "A5");
    expect(screen.getAllByTestId("kertas-surat-jalan")[0]!.className).toBe("surat-jalan kertas-a5");
    expect(screen.getByTestId("gaya-a5").textContent).toContain("size: A5 portrait");
    expect(screen.getByTestId("gaya-a5").textContent).toContain("margin: 6mm");
    expect(localStorage.getItem("pos:surat-jalan:ukuran")).toBe("a5");
  });

  it("A5 copies share paper: no forced page break class or style on the sheets, and the CSS has none between copies", async () => {
    const u = userEvent.setup();
    rangkap();
    const a = await masuk();
    pasangCetak(a, await jual(a), undefined, "/surat-jalan");
    await u.selectOptions(await screen.findByLabelText("Ukuran"), "A5");
    const lembar = screen.getAllByTestId("kertas-surat-jalan");
    expect(lembar).toHaveLength(2);
    for (const x of lembar) {
      expect(x.className).toBe("surat-jalan kertas-a5");
      expect(x.getAttribute("style") ?? "").not.toMatch(/break|page-break/);
      expect(x.querySelectorAll("[style*='break']")).toHaveLength(0);
    }
    const css = readFileSync(existsSync("web/src/gaya/app.css") ? "web/src/gaya/app.css" : "src/gaya/app.css", "utf8");
    expect(css).not.toMatch(/\.kertas-a5\s*\+\s*\.kertas-a5\s*\{[^}]*break-before/);
    expect(css).toMatch(/\.kertas-a5\s*\{[^}]*break-inside:\s*avoid/);
  });

  it("starts on the remembered size", async () => {
    localStorage.setItem("pos:surat-jalan:ukuran", "a5");
    const a = await masuk();
    pasangCetak(a, await jual(a), undefined, "/surat-jalan");
    expect(((await screen.findByLabelText("Ukuran")) as HTMLSelectElement).value).toBe("a5");
  });

  it("the address starts from the customer's saved one, an edit shows in the printout, and the note too", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    const andi = (await a.daftarPelanggan(CV, "Andi", 10, 0))[0]!;
    const n = await jual(a, { pelanggan_id: andi.pelangganId }, 356_000);
    pasangCetak(a, n, undefined, "/surat-jalan");
    const alamat = (await screen.findByLabelText("Alamat kirim")) as HTMLTextAreaElement;
    expect(alamat.value).toBe("Jl. Contoh No. 1");
    expect(screen.getAllByTestId("alamat-kirim-cetak")[0]!.textContent).toBe("Jl. Contoh No. 1");
    await u.clear(alamat);
    await u.type(alamat, "Gudang Baru, Jl. Uji 7");
    await u.type(screen.getByLabelText("Catatan"), "Bawa troli");
    for (const x of screen.getAllByTestId("alamat-kirim-cetak")) expect(x.textContent).toBe("Gudang Baru, Jl. Uji 7");
    for (const x of screen.getAllByTestId("catatan-cetak")) expect(x.textContent).toBe("Bawa troli");
    expect(screen.getAllByTestId("kertas-surat-jalan")[0]!.textContent).toContain("Pak Andi Tukang");
  });

  it("a walk-in customer has a blank address line", async () => {
    const a = await masuk();
    pasangCetak(a, await jual(a), undefined, "/surat-jalan");
    expect(((await screen.findByLabelText("Alamat kirim")) as HTMLTextAreaElement).value).toBe("");
    expect(screen.getAllByTestId("alamat-kirim-cetak")[0]!.textContent).toBe("");
  });

  it("a two-store cart gives one surat jalan per nota, each under its own store and number, with no price", async () => {
    const u = userEvent.setup();
    rangkap();
    const a = await masuk(FEB);
    const h = await satuanDari(a, CV, "HPL-0001");
    const c = await satuanDari(a, TOKO2, "CAT-0005");
    const { versi: _v, ...nCv } = muatanTunai(h, "1", 185_000);
    const { versi: _w, ...nT2 } = muatanTunai(c, "2", 190_000);
    const j = await a.aksiSekali("simpan_keranjang", CV, kunciBaru(), { versi: 1, keranjang_id: crypto.randomUUID(), bagian: [{ toko_id: CV, ...nCv }, { toko_id: TOKO2, ...nT2 }] });
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    const [n1, n2] = [...(j.data as { nota: NotaLengkap[] }).nota].sort((x, y) => (x.toko_id < y.toko_id ? -1 : 1));
    pasangCetak(a, n1!, n2!);
    await u.click(await screen.findByRole("button", { name: "Surat jalan" }));
    const lembar = await screen.findAllByTestId("kertas-surat-jalan");
    expect(lembar).toHaveLength(4);
    expect(lembar.map((x) => x.querySelector("header div:last-child")?.textContent)).toEqual(["SURAT JALAN", "SURAT JALAN", "SURAT JALAN", "SURAT JALAN"]);
    expect(lembar[0]!.textContent).toContain(n1!.toko.nama_nota);
    expect(lembar[1]!.textContent).toContain(n1!.nomor);
    expect(lembar[2]!.textContent).toContain(n2!.toko.nama_nota);
    expect(lembar[3]!.textContent).toContain(n2!.nomor);
    expect(lembar[0]!.textContent).not.toContain(n2!.nomor);
    for (const x of lembar) expect(x.textContent).not.toMatch(/Rp|TOTAL|Subtotal|PPN|185\.000|190\.000/);
    expect(screen.getByLabelText("Alamat kirim 1")).toBeTruthy();
    expect(screen.getByLabelText("Alamat kirim 2")).toBeTruthy();
  });

  it("Riwayat: shown for an active nota and opens the surat jalan; hidden for a cancelled one", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    const aktif = await jual(a);
    const batal = await jual(a);
    pasangApp(a);
    const tabel = await screen.findByRole("table", { name: "Daftar nota" });
    await u.click(await within(tabel).findByText(aktif.nomor));
    const detail = await screen.findByRole("dialog", { name: "Detail nota" });
    await u.click(await within(detail).findByRole("button", { name: "Surat jalan" }));
    expect((await screen.findAllByTestId("kertas-surat-jalan")).length).toBe(1);
    await u.click(screen.getByRole("button", { name: "Kembali" }));

    // cancel the second nota (the owner's approval at the counter), then its detail has no Surat jalan button
    await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(batal.nomor));
    const d2 = await screen.findByRole("dialog", { name: "Detail nota" });
    await u.type(await within(d2).findByLabelText("Alasan batal"), "pembeli batal");
    await u.click(within(d2).getByRole("button", { name: "Batalkan nota" }));
    const p = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.click(within(p).getByRole("button", { name: "Minta persetujuan" }));
    const penyetuju = await within(p).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(penyetuju).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(penyetuju, "uid-pemilik-1");
    await u.type(within(p).getByLabelText("PIN penyetuju"), "222222");
    await u.click(within(p).getByRole("button", { name: "Setujui" }));
    expect(await within(d2).findByText(`Nota ${batal.nomor} dibatalkan`)).toBeTruthy();
    await waitFor(() => expect(within(d2).queryByRole("button", { name: "Surat jalan" })).toBeNull());
    expect(within(d2).getByRole("button", { name: "Cetak ulang" })).toBeTruthy();
  }, 30_000);
});
