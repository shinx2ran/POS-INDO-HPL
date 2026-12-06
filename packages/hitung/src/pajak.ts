// PPN split of an amount including PPN (spec 3.2), and the small tax helpers of 3.6.
// SQL twin of pecahPpn: pecah_ppn(p_jumlah bigint, p_pajak jsonb) RETURNS jsonb (0100_hitung.sql).
import { MAKS_UANG, bagiBulat, hasilUang, keAngka, keUang } from "./bagi.ts";
import { GalatHitung } from "./galat.ts";

export type AturanPembulatan = "urutan_coretax" | "urutan_brief";
export type DasarPpn = "per_baris" | "total";

/** The tax parameters pecah_ppn needs (a pengaturan_pajak row, 2.3.2). */
export interface PajakNota {
  pkp: boolean;
  aturan_pembulatan: AturanPembulatan;
  tarif_ppn_bp: number; // 1200 = 12.00 %
  dpp_pembilang: number; // 11
  dpp_penyebut: number; // 12
}

export interface PecahanPpn {
  harga_jual: number;
  dpp_nilai_lain: number;
  ppn: number;
  pembulatan: number;
}

export interface PecahanPpnBig {
  harga_jual: bigint;
  dpp_nilai_lain: bigint;
  ppn: bigint;
  pembulatan: bigint;
}

/** Validated parameters as bigint. */
export interface PajakSah {
  pkp: boolean;
  aturan: AturanPembulatan;
  bp: bigint;
  n: bigint;
  d: bigint;
}

function bulatDalam(v: unknown, min: number, maks: number): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= maks;
}

/**
 * Checks the settings against the 2.3.2 ranges: tarif_ppn_bp 0..10000, dpp_pembilang 1..1000,
 * dpp_penyebut pembilang..1000, aturan one of the two orders. Else PENGATURAN_PAJAK_TIDAK_DIDUKUNG.
 */
export function periksaPajak(p: unknown): PajakSah {
  const tolak = () => new GalatHitung("PENGATURAN_PAJAK_TIDAK_DIDUKUNG");
  if (typeof p !== "object" || p === null) throw tolak();
  const o = p as Record<string, unknown>;
  if (typeof o.pkp !== "boolean") throw tolak();
  if (o.aturan_pembulatan !== "urutan_coretax" && o.aturan_pembulatan !== "urutan_brief") throw tolak();
  if (!bulatDalam(o.tarif_ppn_bp, 0, 10000)) throw tolak();
  if (!bulatDalam(o.dpp_pembilang, 1, 1000)) throw tolak();
  if (!bulatDalam(o.dpp_penyebut, 1, 1000) || o.dpp_penyebut < o.dpp_pembilang) throw tolak();
  return {
    pkp: o.pkp,
    aturan: o.aturan_pembulatan,
    bp: BigInt(o.tarif_ppn_bp),
    n: BigInt(o.dpp_pembilang),
    d: BigInt(o.dpp_penyebut),
  };
}

/**
 * pecah_ppn on bigint (spec 3.2 table). T may be negative (a reversal is the mirror image:
 * bagi_bulat is symmetric). |T| <= 9e12 is the caller's job.
 */
export function pecahPpnBig(t: bigint, p: PajakSah): PecahanPpnBig {
  if (!p.pkp) return { harga_jual: t, dpp_nilai_lain: 0n, ppn: 0n, pembulatan: 0n };
  if (p.aturan === "urutan_coretax") {
    const hj = bagiBulat(t * p.d * 10000n, p.d * 10000n + p.n * p.bp);
    const dpp = bagiBulat(hj * p.n, p.d);
    const ppn = bagiBulat(dpp * p.bp, 10000n);
    return { harga_jual: hj, dpp_nilai_lain: dpp, ppn, pembulatan: t - hj - ppn };
  }
  const ppn = bagiBulat(t * p.n * p.bp, p.d * 10000n + p.n * p.bp);
  const hj = t - ppn;
  const dpp = bagiBulat(hj * p.n, p.d);
  return { harga_jual: hj, dpp_nilai_lain: dpp, ppn, pembulatan: 0n };
}

export function pecahanKeAngka(s: PecahanPpnBig): PecahanPpn {
  return {
    harga_jual: keAngka(s.harga_jual),
    dpp_nilai_lain: keAngka(s.dpp_nilai_lain),
    ppn: keAngka(s.ppn),
    pembulatan: keAngka(s.pembulatan),
  };
}

/**
 * pecahPpn(jumlah, pajak) (spec 3.2, 3.6): {harga_jual, dpp_nilai_lain, ppn, pembulatan}
 * with harga_jual + ppn + pembulatan = jumlah.
 * jumlah: a safe integer with |jumlah| <= 9e12 (negative = a reversal), else TOTAL_TIDAK_VALID.
 */
export function pecahPpn(jumlah: number, pajak: PajakNota): PecahanPpn {
  // SPEC-QUESTION: the spec names no code for an amount outside ±9e12 given to pecah_ppn directly;
  // TOTAL_TIDAK_VALID is used here and in SQL (hitung_nota refuses such totals before this anyway).
  const t = keUang(jumlah, "TOTAL_TIDAK_VALID", -MAKS_UANG);
  return pecahanKeAngka(pecahPpnBig(t, periksaPajak(pajak)));
}

/** hargaSebelumPpn(total) = bb(total·100, 111), for purchases (fixtures 4, 5). TS only (3.6). */
export function hargaSebelumPpn(total: number): number {
  const t = keUang(total, "TOTAL_TIDAK_VALID", -MAKS_UANG);
  return keAngka(bagiBulat(t * 100n, 111n));
}

export interface HasilPpnBulanan {
  keluaran: number; // Σ output PPN (corrections may be negative)
  masukan: number; // input PPN credited
  kurang_bayar: number; // keluaran − masukan; negative = lebih bayar
}

/**
 * ppnBulanan(keluaran[], masukan) (fixture 8). TS only (3.6). Each amount and the sum of the
 * keluaran are within ±9e12, else MUATAN_TIDAK_VALID (kurang_bayar is then within ±1.8e13, safe).
 */
export function ppnBulanan(keluaran: number[], masukan: number): HasilPpnBulanan {
  if (!Array.isArray(keluaran)) throw new GalatHitung("MUATAN_TIDAK_VALID");
  let k = 0n;
  for (const x of keluaran) k += keUang(x, "MUATAN_TIDAK_VALID", -MAKS_UANG);
  const m = keUang(masukan, "MUATAN_TIDAK_VALID", -MAKS_UANG);
  return { keluaran: hasilUang(k, "MUATAN_TIDAK_VALID"), masukan: keAngka(m), kurang_bayar: keAngka(k - m) };
}
