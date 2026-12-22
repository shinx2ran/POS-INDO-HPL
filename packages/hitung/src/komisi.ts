// Commission: the computed commission of a nota (hitungKomisi, [rev 3.52] spec 3.6, decisions 383, 387, 388; SQL twin
// hitung_komisi in 0100_hitung.sql), the PPh 21 withheld from a payment (potongKomisi, [rev 3.53] decision 390; SQL twin
// potong_komisi) and the gross-up (fixture 7; spec 3.6, TS only for now).
import { MAKS_UANG, bagiBulat, hasilUang, keAngka, keUang, qtyMilli } from "./bagi.ts";
import { GalatHitung } from "./galat.ts";
import { type PajakNota, pecahPpnBig, periksaPajak } from "./pajak.ts";
import { MAKS_BARIS_NOTA } from "./nota.ts";

/** One goods line of a nota for hitungKomisi (the ongkir line never counts). */
export interface MasukanBarisKomisi {
  jumlah: number; // the line's net amount of hitungNota (after its share of the nota discount), 0..9e12
  qty: string; // the line's quantity, ^[0-9]{1,11}(\.[0-9]{1,3})?$, > 0
  harga_dasar: number | null; // the recipient's tier price of the selling unit; null = no price (no difference)
}

export interface MasukanHitungKomisi {
  pajak: PajakNota; // the nota's settings (hitungNota's object; other keys ignored)
  selisih_penuh: boolean; // pengaturan_pajak.komisi_selisih_penuh
  baris: MasukanBarisKomisi[];
}

export interface HasilHitungKomisi {
  selisih: number; // Σ (jumlah_i − dasar_i); may be <= 0
  komisi: number; // 0 when selisih <= 0
}

/**
 * hitungKomisi (spec 3.6 [rev 3.52]): dasar_i = bb(qty_milli·harga_dasar, 1000) (= jumlah_i when harga_dasar is null);
 * selisih = Σ (jumlah_i − dasar_i); komisi = 0 when selisih <= 0, else selisih when selisih_penuh or not pkp, else
 * pecah_ppn(selisih).harga_jual. Same check order and codes as hitung_komisi.
 */
export function hitungKomisi(m: MasukanHitungKomisi): HasilHitungKomisi {
  if (typeof m !== "object" || m === null || Array.isArray(m)) throw new GalatHitung("MUATAN_TIDAK_VALID");
  const pajak = periksaPajak(m.pajak);
  if (typeof m.selisih_penuh !== "boolean") throw new GalatHitung("MUATAN_TIDAK_VALID");
  if (!Array.isArray(m.baris)) throw new GalatHitung("MUATAN_TIDAK_VALID");
  if (m.baris.length === 0) throw new GalatHitung("BARIS_KOSONG");
  if (m.baris.length > MAKS_BARIS_NOTA) throw new GalatHitung("BARIS_TERLALU_BANYAK");
  const baris = m.baris.map((b, i) => {
    const o = (typeof b === "object" && b !== null && !Array.isArray(b) ? b : null) as Record<string, unknown> | null;
    const rincian = { baris: i + 1 };
    const j = o?.jumlah;
    if (typeof j !== "number" || !Number.isSafeInteger(j) || j < 0 || BigInt(j) > MAKS_UANG) {
      throw new GalatHitung("MUATAN_TIDAK_VALID", rincian);
    }
    const qty = qtyMilli(o!.qty, "QTY_TIDAK_VALID", rincian);
    const h = o!.harga_dasar;
    let harga: bigint | null = null;
    if (h !== null && h !== undefined) {
      if (typeof h !== "number" || !Number.isSafeInteger(h) || h < 0 || BigInt(h) > MAKS_UANG) {
        throw new GalatHitung("HARGA_TIDAK_VALID", rincian);
      }
      harga = BigInt(h);
    }
    return { jumlah: BigInt(j), qty, harga };
  });
  let jumlah = 0n;
  let selisih = 0n;
  for (const b of baris) {
    const dasar = b.harga === null ? b.jumlah : bagiBulat(b.qty * b.harga, 1000n);
    // SPEC-QUESTION: no code is named for a recipient's line price above 9e12; TOTAL_TIDAK_VALID (as SQL).
    if (dasar > MAKS_UANG) throw new GalatHitung("TOTAL_TIDAK_VALID");
    jumlah += b.jumlah;
    selisih += b.jumlah - dasar;
  }
  if (jumlah > MAKS_UANG) throw new GalatHitung("TOTAL_TIDAK_VALID");
  let komisi = 0n;
  if (selisih > 0n) komisi = m.selisih_penuh || !pajak.pkp ? selisih : pecahPpnBig(selisih, pajak).harga_jual;
  return { selisih: keAngka(selisih), komisi: keAngka(komisi) };
}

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

export interface HasilPotongKomisi {
  pph21: number; // PPh 21 withheld
  neto: number; // what the recipient receives = bruto − pph21
}

/**
 * potongKomisi (spec 3.6 [rev 3.53], decision 390): pph21 = bb(bruto · dasarPersen · tarifBp, 1,000,000), neto =
 * bruto − pph21 (dasarPersen in percent 0..100, tarifBp in basis points 0..10000: 50 × 500 = 2.5 %). Same check order
 * and codes as potong_komisi: bruto not a whole rupiah 0..9e12 KOMISI_TIDAK_VALID; a setting out of range
 * PENGATURAN_PAJAK_TIDAK_DIDUKUNG. (10000, 50, 500) -> {250, 9750}; (11100, 50, 500) -> 277.5 rounds half up -> {278, 10822}.
 */
export function potongKomisi(bruto: number, dasarPersen: number, tarifBp: number): HasilPotongKomisi {
  const b = keUang(bruto, "KOMISI_TIDAK_VALID");
  const bulat = (n: unknown, maks: number): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= maks;
  if (!bulat(dasarPersen, 100) || !bulat(tarifBp, 10000)) throw new GalatHitung("PENGATURAN_PAJAK_TIDAK_DIDUKUNG");
  const pph = bagiBulat(b * BigInt(dasarPersen) * BigInt(tarifBp), 1_000_000n);
  return { pph21: keAngka(pph), neto: keAngka(b - pph) };
}
