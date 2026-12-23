// The frame's two marks (Kerangka): the bar of the practice copy and the dress rehearsal, and the number of approval requests
// waiting on the Persetujuan entry and the tab title (useJumlahPersetujuan).
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import type { Persetujuan, Saya } from "../src/data/jenis.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, palsuMasuk, TOKO2 } from "./bantu.ts";

const LATIHAN = "LATIHAN - BUKAN NOTA ASLI";
const GLADI = "GLADI - BUKAN NOTA ASLI";

beforeEach(() => {
  localStorage.setItem("pos:perangkat", "PC kasir");
  document.title = "POS Kasir";
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** SiapaSaya as the fake answers it, changed by `ubah`. */
function ubahSaya(a: AdapterPalsu, ubah: (s: Saya) => Saya) {
  const asli = a.siapaSaya.bind(a);
  vi.spyOn(a, "siapaSaya").mockImplementation(async () => {
    const s = await asli();
    return s ? ubah(s) : s;
  });
}
const namaNota = (a: AdapterPalsu, nama: Record<string, string>) => ubahSaya(a, (s) => ({
  ...s, keanggotaan: s.keanggotaan.map((k) => ({ ...k, toko: { ...k.toko, namaNota: nama[k.toko.id] ?? k.toko.namaNota } })),
}));

/** The two approval reads answer `jumlah` rows per store; `gagal` makes them fail for the stores named in it. */
function palsukanMenunggu(a: AdapterPalsu, jumlah: { kasir: Record<string, number>; pemilik?: Record<string, number> }) {
  const gagal = new Set<string>();
  const baris = (n: number) => async () => Array.from({ length: n }, (_, i) => ({ id: `p${i}` }) as unknown as Persetujuan);
  const jawab = (isi: Record<string, number>) => (toko: string) => (gagal.has(toko)
    ? Promise.reject(new GalatTransport("Failed to fetch", "other", null))
    : baris(isi[toko] ?? 0)());
  const kasir = vi.spyOn(a, "persetujuanMenunggu").mockImplementation((t) => jawab(jumlah.kasir)(t));
  const pemilik = vi.spyOn(a, "persetujuanMenungguPemilik").mockImplementation((t) => jawab(jumlah.pemilik ?? {})(t));
  return { jumlah, gagal, kasir, pemilik };
}

function pasang(a: AdapterPalsu, awal = "/pin") {
  return render(
    <MemoryRouter initialEntries={[awal]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}

const menu = () => screen.findByRole("link", { name: /^Persetujuan/ });
const angka = () => screen.queryByTestId("angka-persetujuan")?.textContent ?? null;
const bilah = () => screen.queryByTestId("tanda-salinan");
let tampak = "visible";
function jadiTampak(v: "visible" | "hidden") {
  tampak = v;
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
}
function awasiTampak() {
  tampak = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => tampak as DocumentVisibilityState);
}

describe("the bar of a copy that is not the real app", () => {
  for (const teks of [LATIHAN, GLADI]) {
    it(`shows "${teks}" on every page, not in print`, async () => {
      const a = await palsuMasuk("pemilik@contoh.test");
      namaNota(a, { [CV]: teks });
      const u = userEvent.setup();
      pasang(a, "/kasir");
      await menu();
      expect(bilah()?.textContent).toBe(teks);
      expect(bilah()?.className).toContain("jangan-cetak");
      expect(document.querySelector(".app-rangka")?.getAttribute("data-tanda")).toBe("ya");
      await u.click(await menu());
      await screen.findByRole("heading", { name: "Persetujuan" });
      expect(bilah()?.textContent).toBe(teks);
    });
  }

  it("is absent for a real header, also one that only resembles the two texts", async () => {
    for (const nama of ["CV CONTOH JAYA", "Latihan - Bukan Nota Asli", `${LATIHAN} 2`, "GLADI"]) {
      const a = await palsuMasuk("pemilik@contoh.test");
      namaNota(a, { [CV]: nama });
      const { unmount } = pasang(a);
      await menu();
      expect(bilah()).toBeNull();
      expect(document.querySelector(".app-rangka")?.hasAttribute("data-tanda")).toBe(false);
      unmount();
    }
  });

  it("follows the active store", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    namaNota(a, { [CV]: LATIHAN, [TOKO2]: GLADI });
    const u = userEvent.setup();
    pasang(a);
    await menu();
    expect(bilah()?.textContent).toBe(LATIHAN);
    await u.selectOptions(screen.getByLabelText("Toko"), TOKO2);
    expect(bilah()?.textContent).toBe(GLADI);
  });

  it("goes when the next store has a real header", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    namaNota(a, { [CV]: LATIHAN });
    const u = userEvent.setup();
    pasang(a);
    await menu();
    await u.selectOptions(screen.getByLabelText("Toko"), TOKO2);
    expect(bilah()).toBeNull();
    await u.selectOptions(screen.getByLabelText("Toko"), CV);
    expect(bilah()?.textContent).toBe(LATIHAN);
  });

  it("is a screen rule only, so no print is moved by it", () => {
    const css = readFileSync(join(import.meta.dirname, "../src/gaya/app.css"), "utf8");
    expect(css).toMatch(/@media screen \{\s*\.app-rangka\[data-tanda\] \{\s*--tanda: 16px;\s*padding-top: var\(--tanda\);/);
  });
});

describe("the number of approval requests waiting", () => {
  it("is the sum of both stores for their owner, with both reads, on the menu and the tab title", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const m = palsukanMenunggu(a, { kasir: { [CV]: 2, [TOKO2]: 1 }, pemilik: { [CV]: 3, [TOKO2]: 4 } });
    pasang(a);
    await waitFor(() => expect(angka()).toBe("10"));
    expect(within(await menu()).getByTestId("angka-persetujuan")).toBeTruthy();
    expect(document.title).toBe("(10) POS Kasir");
    expect(m.kasir.mock.calls.map((c) => c[0]).sort()).toEqual([CV, TOKO2].sort());
    expect(m.pemilik.mock.calls.map((c) => c[0]).sort()).toEqual([CV, TOKO2].sort());
  });

  it("also counts the purchase orders waiting for the owner, and never reads them for a senior cashier", async () => {
    const po = (toko: string) => ({
      id: `po-${toko}`, tokoId: toko, nomor: "PO-CONTOH-1", supplierNama: "Supplier Contoh", total: 250_000, jumlahBaris: 1, hargaTermasukPpn: false, catatan: null,
      dibuatOlehNama: "Admin Contoh", dibuatPada: "2026-12-07T02:00:00Z", status: "menunggu", keputusan: null, akhir: null,
    }) as never;
    const a = await palsuMasuk("pemilik@contoh.test");
    palsukanMenunggu(a, { kasir: { [TOKO2]: 1 } });
    vi.spyOn(a, "poMenunggu").mockImplementation(async (t) => (t === CV ? [po(CV)] : []));
    const { unmount } = pasang(a);
    await waitFor(() => expect(angka()).toBe("2"));
    expect(document.title).toBe("(2) POS Kasir");
    unmount();

    const b = await palsuMasuk("senior@contoh.test");
    palsukanMenunggu(b, { kasir: { [CV]: 1 } });
    const baca = vi.spyOn(b, "poMenunggu").mockResolvedValue([po(CV)]);
    pasang(b);
    await waitFor(() => expect(angka()).toBe("1"));
    expect(baca).not.toHaveBeenCalled();
  });

  it("still counts the requests when only the purchase-order read fails, and keeps the last known purchase orders", async () => {
    awasiTampak();
    const a = await palsuMasuk("pemilik@contoh.test");
    const m = palsukanMenunggu(a, { kasir: { [CV]: 1, [TOKO2]: 1 } });
    const po = vi.spyOn(a, "poMenunggu").mockRejectedValue(new GalatTransport("Failed to fetch", "other", null));
    pasang(a);
    await waitFor(() => expect(angka()).toBe("2"));
    expect(document.title).toBe("(2) POS Kasir");
    po.mockImplementation(async (t) => (t === CV ? [{ id: "po-1" }, { id: "po-2" }] : []) as never);
    jadiTampak("visible");
    await waitFor(() => expect(angka()).toBe("4"));
    po.mockRejectedValue(new GalatTransport("Failed to fetch", "other", null));
    m.jumlah.kasir[CV] = 3;
    jadiTampak("visible");
    await waitFor(() => expect(angka()).toBe("6"));
    // a purchase-order read that does not answer holds nothing up either
    po.mockImplementation(() => new Promise(() => undefined));
    m.jumlah.kasir[CV] = 0;
    jadiTampak("visible");
    await waitFor(() => expect(angka()).toBe("3"));
  });

  it("counts for a senior cashier only the stores where they are senior, without the owner's read", async () => {
    const a = await palsuMasuk("senior@contoh.test");
    ubahSaya(a, (s) => ({ ...s, keanggotaan: s.keanggotaan.map((k) => (k.toko.id === TOKO2 ? { ...k, peran: "kasir" as const } : k)) }));
    const m = palsukanMenunggu(a, { kasir: { [CV]: 2, [TOKO2]: 5 }, pemilik: { [CV]: 7 } });
    const u = userEvent.setup();
    pasang(a);
    await waitFor(() => expect(angka()).toBe("2"));
    expect(m.kasir.mock.calls.map((c) => c[0])).toEqual([CV]);
    expect(m.pemilik).not.toHaveBeenCalled();
    // the same number while the store in the top bar is one where they are only a cashier
    await u.selectOptions(screen.getByLabelText("Toko"), TOKO2);
    expect(angka()).toBe("2");
  });

  it("makes no read and shows nothing for a plain cashier", async () => {
    for (const email of ["kasir@contoh.test", "konsultan@contoh.test", "admin@contoh.test"]) {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const a = await palsuMasuk(email);
      const m = palsukanMenunggu(a, { kasir: { [CV]: 2 }, pemilik: { [CV]: 2 } });
      const { unmount } = pasang(a);
      await screen.findByRole("button", { name: "Keluar" });
      await act(() => vi.advanceTimersByTimeAsync(95_000));
      jadiTampak("visible");
      expect(m.kasir).not.toHaveBeenCalled();
      expect(m.pemilik).not.toHaveBeenCalled();
      expect(angka()).toBeNull();
      expect(document.title).toBe("POS Kasir");
      unmount();
      vi.useRealTimers();
    }
  });

  it("reads every 30 seconds while the page is visible, not while hidden, and at once when visible again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    awasiTampak();
    const a = await palsuMasuk("senior@contoh.test");
    const m = palsukanMenunggu(a, { kasir: { [CV]: 1 } });
    pasang(a);
    await waitFor(() => expect(angka()).toBe("1"));
    m.jumlah.kasir[CV] = 2;
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    await waitFor(() => expect(angka()).toBe("2"));
    jadiTampak("hidden");
    const sebelum = m.kasir.mock.calls.length;
    m.jumlah.kasir[CV] = 6;
    await act(() => vi.advanceTimersByTimeAsync(90_000));
    expect(m.kasir.mock.calls.length).toBe(sebelum);
    expect(angka()).toBe("2");
    jadiTampak("visible");
    expect(m.kasir.mock.calls.length).toBe(sebelum + 2);   // one round: both stores
    await waitFor(() => expect(angka()).toBe("6"));
  });

  it("keeps the last number of a store whose read fails, says nothing, and takes the next good read", async () => {
    awasiTampak();
    const a = await palsuMasuk("pemilik@contoh.test");
    const m = palsukanMenunggu(a, { kasir: { [CV]: 2, [TOKO2]: 1 } });
    pasang(a);
    await waitFor(() => expect(angka()).toBe("3"));
    const layar = document.body.textContent;
    m.gagal.add(CV);
    m.jumlah.kasir[TOKO2] = 0;
    m.jumlah.kasir[CV] = 4;
    jadiTampak("visible");
    // the other store's read went through; the failed one keeps its 2
    await waitFor(() => expect(angka()).toBe("2"));
    expect(screen.queryByText(/Tidak ada koneksi/)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    m.gagal.add(TOKO2);
    m.jumlah.kasir[TOKO2] = 9;
    jadiTampak("visible");
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(angka()).toBe("2");
    expect(document.title).toBe("(2) POS Kasir");
    expect(document.body.textContent).toBe(layar?.replace("Persetujuan3", "Persetujuan2"));
    m.gagal.clear();
    jadiTampak("visible");
    await waitFor(() => expect(angka()).toBe("13"));
  });

  it("shows nothing at zero and restores the tab title", async () => {
    awasiTampak();
    const a = await palsuMasuk("pemilik@contoh.test");
    const m = palsukanMenunggu(a, { kasir: { [CV]: 1 } });
    const { unmount } = pasang(a);
    await waitFor(() => expect(document.title).toBe("(1) POS Kasir"));
    m.jumlah.kasir[CV] = 3;
    jadiTampak("visible");
    await waitFor(() => expect(document.title).toBe("(3) POS Kasir"));
    m.jumlah.kasir[CV] = 0;
    jadiTampak("visible");
    await waitFor(() => expect(angka()).toBeNull());
    expect(document.title).toBe("POS Kasir");
    expect((await menu()).textContent).toBe("Persetujuan");
    m.jumlah.kasir[CV] = 2;
    jadiTampak("visible");
    await waitFor(() => expect(document.title).toBe("(2) POS Kasir"));
    unmount();
    expect(document.title).toBe("POS Kasir");
  });
});
