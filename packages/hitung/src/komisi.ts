// Commission gross-up (fixture 7; spec 3.6, TS only for now).
import { bagiBulat, hasilUang, keUang } from "./bagi.ts";
import { GalatHitung } from "./galat.ts";

export interface HasilGrossUpKomisi {
  bruto: number; // gross commission
  pph: number; // PPh 21 withheld = bruto − diterima
}

/**
 * grossUpKomisi(diterima, tarifBp) = {bruto: bb(diterima·10000, 10000 − tarifBp), pph: bruto − diterima}.
 * tarifBp is the effective rate in basis points (250 = 2.5 %), 0..9999. A gross amount above 9e12
 * (a large amount with a rate near 100 %) is refused KOMISI_TIDAK_VALID, never a RangeError.
 */
export function grossUpKomisi(diterima: number, tarifBp: number): HasilGrossUpKomisi {
  const d = keUang(diterima, "KOMISI_TIDAK_VALID");
  if (typeof tarifBp !== "number" || !Number.isSafeInteger(tarifBp) || tarifBp < 0 || tarifBp > 9999) {
    throw new GalatHitung("KOMISI_TIDAK_VALID");
  }
  const bruto = bagiBulat(d * 10000n, 10000n - BigInt(tarifBp));
  return { bruto: hasilUang(bruto, "KOMISI_TIDAK_VALID"), pph: hasilUang(bruto - d, "KOMISI_TIDAK_VALID") };
}
