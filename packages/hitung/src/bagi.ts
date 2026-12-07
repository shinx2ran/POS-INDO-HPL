// Integer division and proportional split (spec 3.2, 3.6). Mirrored by bagi_bulat (0010_dasar.sql)
// and bagi_proporsional (0100_hitung.sql).
//
// Rules (spec 3.6): money is bigint inside this package; numbers only at the public boundary,
// after Number.isSafeInteger. No Math.round / Math.floor / float division anywhere here.
import { GalatHitung } from "./galat.ts";

/** Every money input is capped at this (spec 3.6, 2.1 rule 6). */
export const MAKS_UANG = 9_000_000_000_000n;

/**
 * Half-up division of integers, symmetric for negatives (spec 3.2):
 * bagi_bulat(a, b) = sign(a) * floor((2|a| + b) / (2b)), for b > 0.
 * SQL twin: bagi_bulat(a numeric, b numeric) RETURNS numeric (raises PT422 when b <= 0).
 */
export function bagiBulat(a: bigint, b: bigint): bigint {
  if (typeof a !== "bigint" || typeof b !== "bigint") throw new TypeError("bagiBulat: bigint arguments only");
  if (b <= 0n) throw new RangeError(`bagiBulat: pembagi harus > 0 (b = ${b})`);
  const s = a < 0n ? -1n : a > 0n ? 1n : 0n;
  const x = a < 0n ? -a : a;
  // BigInt division truncates toward zero; both operands are >= 0 here, so it is floor.
  return s * ((2n * x + b) / (2n * b));
}

/** A public money argument: a safe integer within [min, MAKS_UANG], else GalatHitung(kode). */
export function keUang(n: unknown, kode: string, min: bigint = 0n): bigint {
  if (typeof n !== "number" || !Number.isSafeInteger(n)) throw new GalatHitung(kode);
  const b = BigInt(n);
  if (b < min || b > MAKS_UANG) throw new GalatHitung(kode);
  return b;
}

/**
 * Back to number at the boundary. Every result of this package is a safe integer by the caps; a
 * RangeError here is a bug (an input cap missing), never a refusal. Results that an input can push
 * past the cap go through hasilUang first.
 */
export function keAngka(b: bigint): number {
  const n = Number(b);
  if (!Number.isSafeInteger(n)) throw new RangeError(`hasil di luar bilangan bulat aman: ${b}`);
  return n;
}

/** A money result: within ±MAKS_UANG, else GalatHitung(kode) (the helper's own refusal code). */
export function hasilUang(b: bigint, kode: string): number {
  if (b > MAKS_UANG || b < -MAKS_UANG) throw new GalatHitung(kode);
  return keAngka(b);
}

const POLA_QTY = /^[0-9]{1,11}(\.[0-9]{1,3})?$/;

/**
 * Quantity decimal string -> exact integer thousandths ("0.034" -> 34n), never through Number
 * (spec 3.6). Same pattern as the SQL reader _m_qty: ^[0-9]{1,11}(\.[0-9]{1,3})?$ and > 0.
 */
export function qtyMilli(qty: unknown, kode = "QTY_TIDAK_VALID", rincian?: Record<string, unknown>): bigint {
  if (typeof qty !== "string" || !POLA_QTY.test(qty)) throw new GalatHitung(kode, rincian);
  const [utuh, pecahan = ""] = qty.split(".");
  const m = BigInt(utuh!) * 1000n + BigInt(pecahan.padEnd(3, "0") || "0");
  if (m <= 0n) throw new GalatHitung(kode, rincian);
  return m;
}

/** Integer thousandths -> "N.ddd" (the qty text of hitung_nota's answer, numeric(14,3)::text). */
export function teksMilli(m: bigint): string {
  const neg = m < 0n;
  const x = neg ? -m : m;
  return `${neg ? "-" : ""}${x / 1000n}.${(x % 1000n).toString().padStart(3, "0")}`;
}

// At most 8 significant decimals (the numeric(22,8) of baris_pembagian_ongkir.bobot: a qty_dasar with
// 3 decimals times a 5-decimal volume, spec 3.6, 12.3 #19); trailing zeros after them are accepted,
// because the SQL twin checks the value (v·10^8 = trunc(v·10^8)), not the text. Parity contract (0100_hitung.sql header): canonical
// decimal text as JS String(n) and numeric::text produce it; '.5', '1.', '1e2', ' 1' are outside it
// (refused here, read as numbers by PostgreSQL).
const POLA_BOBOT = /^[0-9]{1,17}(\.[0-9]{1,8}0*)?$/;

/** Weight decimal string (>= 0, at most 8 significant decimals) -> integer x 10^8 (spec 3.6). */
export function bobotSkala(bobot: unknown): bigint {
  if (typeof bobot !== "string" || !POLA_BOBOT.test(bobot)) throw new GalatHitung("MUATAN_TIDAK_VALID");
  const [utuh, pecahan = ""] = bobot.split(".");
  return BigInt(utuh!) * 100_000_000n + BigInt(pecahan.padEnd(8, "0").slice(0, 8) || "0");
}

/**
 * Integer core of the proportional split: floor(jumlah * w_i / Σw), the leftover
 * jumlah − Σ share to the largest weight (ties: lowest index). Used by bagiProporsional (scaled
 * weights) and by the nota discount (3.4, weights = bruto).
 * jumlah >= 0. Σw = 0 is allowed only with jumlah = 0 (all shares 0).
 */
export function bagiProporsionalBig(jumlah: bigint, bobot: readonly bigint[]): bigint[] {
  if (bobot.length === 0) throw new GalatHitung("MUATAN_TIDAK_VALID");
  if (jumlah < 0n) throw new GalatHitung("MUATAN_TIDAK_VALID");
  let total = 0n;
  let iMaks = 0;
  for (let i = 0; i < bobot.length; i++) {
    const w = bobot[i]!;
    if (w < 0n) throw new GalatHitung("MUATAN_TIDAK_VALID");
    total += w;
    if (w > bobot[iMaks]!) iMaks = i;
  }
  if (total === 0n) {
    if (jumlah !== 0n) throw new GalatHitung("MUATAN_TIDAK_VALID");
    return bobot.map(() => 0n);
  }
  const hasil = bobot.map((w) => (jumlah * w) / total); // all >= 0: truncation is floor
  let jumlahBagian = 0n;
  for (const h of hasil) jumlahBagian += h;
  hasil[iMaks] = hasil[iMaks]! + (jumlah - jumlahBagian);
  return hasil;
}

/**
 * bagiProporsional(jumlah, bobot) (spec 3.6): weights are decimal strings >= 0 with at most
 * 8 decimals, scaled to integers x 10^8 first so the floor is exact (one common scale for every
 * weight, so the shares are those of the exact values). Floor shares, leftover to the
 * largest weight (ties: lowest index). Σ result = jumlah exactly.
 * SQL twin: bagi_proporsional(p_jumlah bigint, p_bobot numeric[]) RETURNS bigint[].
 */
export function bagiProporsional(jumlah: number, bobot: string[]): number[] {
  const j = keUang(jumlah, "MUATAN_TIDAK_VALID");
  if (!Array.isArray(bobot) || bobot.length === 0) throw new GalatHitung("MUATAN_TIDAK_VALID");
  return bagiProporsionalBig(j, bobot.map(bobotSkala)).map(keAngka);
}
