// Test helpers: a signed-in fake adapter with invented data and a few lookups.
import { act } from "@testing-library/react";
import { vi } from "vitest";
import { AdapterPalsu, CV, TOKO2 } from "../src/data/palsu.ts";
import type { BarisKatalog } from "../src/data/jenis.ts";

export { CV, TOKO2 };
/** 2026-12-07 10:00 WIB: after CV's first selling day (1 Dec), before Toko Dua's (1 Feb). */
export const SEKARANG = new Date("2026-12-07T03:00:00Z");

export async function palsuMasuk(email = "kasir@contoh.test", sekarang = SEKARANG): Promise<AdapterPalsu> {
  const a = new AdapterPalsu({ sekarang: () => sekarang });
  await a.masuk(email, "sandi123");
  return a;
}

export async function satuanDari(a: AdapterPalsu, toko: string, kode: string, satuan?: string): Promise<BarisKatalog> {
  const rows = await a.katalogKasir(toko, 1000, 0);
  const r = rows.find((x) => x.kode === kode && (!satuan || x.satuan === satuan));
  if (!r) throw new Error(`no ${kode} ${satuan ?? ""}`);
  return r;
}

export function muatanTunai(s: BarisKatalog, qty: string, total: number, ekstra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    versi: 1, jenis_nota: "eceran", pelanggan_id: null, tingkat_harga: null, persetujuan_tingkat_id: null,
    baris: [{ barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty, harga_manual: null }],
    diskon_nota: null, ongkir: 0, persetujuan_ongkir_id: null,
    pembayaran: [{ metode: "tunai", jumlah: total, uang_diterima: total, referensi: null }],
    persetujuan_tempo_id: null, komisi: null, total_tampil: total, minta_cetak: false, salinan: null, perangkat: "PC kasir", catatan: null,
    ...ekstra,
  };
}

/** Kasir: opens the "Harga manual per satuan" dialog of a line (its price button), types `teks` and confirms with Enter. */
export async function hargaManual(u: { click: (e: Element) => Promise<void>; clear: (e: Element) => Promise<void>; type: (e: Element, t: string) => Promise<void>; paste: (t: string) => Promise<void>; keyboard: (t: string) => Promise<void> }, tombol: HTMLElement, teks: string): Promise<void> {
  const { screen } = await import("@testing-library/react");
  await u.click(tombol);
  const kotak = (await screen.findByRole("dialog", { name: "Harga manual" })).querySelector("input")!;
  await u.clear(kotak);
  if (teks.replace(/\D/g, "").length >= 8) {
    // a long number is pasted and confirmed a moment later: 8 digits in a flash before Enter would be read as a barcode scanner
    await u.click(kotak);
    await u.paste(teks);
    await new Promise((r) => setTimeout(r, 130));
    await u.keyboard("{Enter}");
  } else await u.type(kotak, teks === "" ? "{Enter}" : `${teks}{Enter}`);
}

/** Kasir: presses Tahan and gives the cart's name in the small dialog (Enter holds it). */
export async function tahanDengan(u: { click: (e: Element) => Promise<void>; clear: (e: Element) => Promise<void>; paste: (t: string) => Promise<void>; keyboard: (t: string) => Promise<void> }, nama: string): Promise<void> {
  const { screen } = await import("@testing-library/react");
  await u.click(screen.getByRole("button", { name: "Tahan" }));
  const kotak = (await screen.findByRole("dialog", { name: "Nama nota ditahan" })).querySelector("input")!;
  await u.clear(kotak);
  await u.click(kotak);
  await u.paste(nama);   // one change: typing every letter in a flash would look like a barcode scanner
  await u.keyboard("{Enter}");
}

/** The PIN function's answer to the next decision is held back (the decision is taken, the till has not heard yet) until the returned function is called. */
export function tahanPin(a: AdapterPalsu): () => Promise<void> {
  const asli = a.putuskanPersetujuan.bind(a);
  let lepas!: () => void;
  const gerbang = new Promise<void>((r) => { lepas = r; });
  let pertama = true;
  vi.spyOn(a, "putuskanPersetujuan").mockImplementation(async (m) => {
    const tahan = pertama;
    pertama = false;
    const j = await asli(m);
    if (tahan) await gerbang;
    return j;
  });
  return () => act(async () => { lepas(); await new Promise((r) => setTimeout(r, 100)); });
}
