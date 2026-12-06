// Seeded generators shared by the hitung tests and the SQL cross-check (db/tests/hitung-silang.test.ts).
// Test code only: floats are fine here (they only pick inputs; every amount stays an integer).
import { bagiBulat } from "../src/bagi.ts";
import type { MasukanHitungNota, PajakHitungNota } from "../src/nota.ts";
import type { AturanPembulatan, DasarPpn, PajakNota } from "../src/pajak.ts";
import type { MasukanHitungPembelian } from "../src/pembelian.ts";

/** mulberry32 PRNG (spec 10.1: seed 20261206). Returns floats in [0, 1). */
export function mulberry32(benih: number): () => number {
  let a = benih >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer in [min, max] (both safe integers). */
export function acakInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

export function pilih<T>(rng: () => number, daftar: readonly T[]): T {
  return daftar[acakInt(rng, 0, daftar.length - 1)]!;
}

export const BENIH_NOTA = 20261206;

export function pajakDasar(aturan: AturanPembulatan, pkp = true): PajakNota {
  return { pkp, aturan_pembulatan: aturan, tarif_ppn_bp: 1200, dpp_pembilang: 11, dpp_penyebut: 12 };
}

export function pajakNota(
  aturan: AturanPembulatan,
  pkp = true,
  dasarFaktur: DasarPpn = "per_baris",
  dasarEceran: DasarPpn = "total",
): PajakHitungNota {
  return { ...pajakDasar(aturan, pkp), dasar_ppn_faktur: dasarFaktur, dasar_ppn_eceran: dasarEceran };
}

/** A quantity text: whole 1..20, or a 3-decimal value 0.001..20.999 (spec 10.1 nota-acak). */
export function qtyAcak(rng: () => number): string {
  if (rng() < 0.6) return String(acakInt(rng, 1, 20));
  return `${acakInt(rng, 0, 20)}.${String(acakInt(rng, 1, 999)).padStart(3, "0")}`;
}

/**
 * One random nota (spec 10.1): 1–8 lines, prices 1,000–5,000,000, discount 0..subtotal/10,
 * ongkir 0..200,000 (half of them 0), both jenis_nota, both orders, PKP true and false, both bases.
 */
export function notaAcak(rng: () => number): MasukanHitungNota {
  const n = acakInt(rng, 1, 8);
  const baris = Array.from({ length: n }, () => ({ qty: qtyAcak(rng), harga_satuan: acakInt(rng, 1000, 5_000_000) }));
  let subtotal = 0n;
  for (const b of baris) {
    const [u, p = ""] = b.qty.split(".");
    const milli = BigInt(u!) * 1000n + BigInt(p.padEnd(3, "0") || "0");
    subtotal += bagiBulat(milli * BigInt(b.harga_satuan), 1000n);
  }
  const diskon = rng() < 0.5 ? 0 : acakInt(rng, 0, Number(subtotal / 10n));
  const ongkir = rng() < 0.5 ? 0 : acakInt(rng, 0, 200_000);
  return {
    pajak: pajakNota(
      pilih(rng, ["urutan_coretax", "urutan_brief"] as const),
      rng() < 0.8,
      pilih(rng, ["per_baris", "total"] as const),
      pilih(rng, ["per_baris", "total"] as const),
    ),
    jenis_nota: pilih(rng, ["eceran", "faktur_pajak"] as const),
    baris,
    diskon,
    ongkir,
  };
}

export function daftarNotaAcak(jumlah = 5000, benih = BENIH_NOTA): MasukanHitungNota[] {
  const rng = mulberry32(benih);
  return Array.from({ length: jumlah }, () => notaAcak(rng));
}

/** One random purchase (spec 10.1 pembelian.test.ts): 1–10 lines, whole or 3-decimal quantities. */
export function pembelianAcak(rng: () => number): MasukanHitungPembelian {
  const n = acakInt(rng, 1, 10);
  return {
    pajak: pajakDasar(pilih(rng, ["urutan_coretax", "urutan_brief"] as const), rng() < 0.7),
    supplier_pkp: rng() < 0.8,
    harga_termasuk_ppn: rng() < 0.7,
    baris: Array.from({ length: n }, () => ({
      qty: rng() < 0.8 ? String(acakInt(rng, 1, 500)) : `${acakInt(rng, 0, 50)}.${String(acakInt(rng, 1, 999)).padStart(3, "0")}`,
      isi: pilih(rng, ["1", "1", "1", "2", "10", "0.5", "12.000"]),
      harga_satuan: rng() < 0.05 ? 0 : acakInt(rng, 1, 5_000_000),
    })),
  };
}

/** Weights as decimal strings with 0..5 decimals (some zero), for bagiProporsional. */
export function bobotAcak(rng: () => number): string[] {
  const n = acakInt(rng, 1, 12);
  const w = Array.from({ length: n }, () => {
    if (rng() < 0.1) return "0";
    const des = acakInt(rng, 0, 5);
    const u = acakInt(rng, 0, rng() < 0.5 ? 10 : 1_000_000);
    return des === 0 ? String(u) : `${u}.${String(acakInt(rng, 0, 10 ** des - 1)).padStart(des, "0")}`;
  });
  if (w.every((x) => /^0(\.0*)?$/.test(x))) w[0] = "1";
  return w;
}
