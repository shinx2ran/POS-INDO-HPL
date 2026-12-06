// Yearly PPh badan with the Pasal 31E facility (fixture 9; spec 3.6, TS only for now).
import { bagiBulat, keAngka, keUang } from "./bagi.ts";

/** The turnover part that gets the 50 % reduction (Rp 4.8 billion). */
export const BATAS_FASILITAS = 4_800_000_000n;
/** Turnover above which there is no facility (Rp 50 billion). */
export const BATAS_PEREDARAN = 50_000_000_000n;

export interface HasilPphBadan {
  bagian_fasilitas: number; // taxable income at 11 %
  pajak_fasilitas: number;
  sisa: number; // taxable income at 22 %
  pajak_sisa: number;
  pajak: number;
}

/**
 * pphBadanFasilitas(peredaran, pkp): share = bb(pkp·4,800,000,000, peredaran) at 11 %, the rest at
 * 22 %; each tax = bb(x·rate, 100). Fixture 9: (7e9, 950e6) -> 651,428,571 / 71,657,143 +
 * 298,571,429 / 65,685,714 = 137,342,857.
 */
export function pphBadanFasilitas(peredaran: number, pkp: number): HasilPphBadan {
  const per = keUang(peredaran, "MUATAN_TIDAK_VALID", 1n);
  const p = keUang(pkp, "MUATAN_TIDAK_VALID");
  // SPEC-QUESTION: the spec gives only the share formula. Pasal 31E limits: turnover above
  // Rp 50 billion gets no facility (share 0), and at a turnover <= Rp 4.8 billion the share is all of
  // pkp (min(pkp, share)). A loss (pkp <= 0) is refused as input here (pkp >= 0 required).
  let bagian = per > BATAS_PEREDARAN ? 0n : bagiBulat(p * BATAS_FASILITAS, per);
  if (bagian > p) bagian = p;
  const sisa = p - bagian;
  const pajakFasilitas = bagiBulat(bagian * 11n, 100n);
  const pajakSisa = bagiBulat(sisa * 22n, 100n);
  return {
    bagian_fasilitas: keAngka(bagian),
    pajak_fasilitas: keAngka(pajakFasilitas),
    sisa: keAngka(sisa),
    pajak_sisa: keAngka(pajakSisa),
    pajak: keAngka(pajakFasilitas + pajakSisa),
  };
}
