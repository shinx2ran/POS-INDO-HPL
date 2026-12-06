// hitungNota (spec 3.3–3.6). SQL twin: hitung_nota(p_masukan jsonb) RETURNS jsonb (0100_hitung.sql).
// Input and output are the same snake_case JSON on both sides.
import { MAKS_UANG, bagiBulat, bagiProporsionalBig, keAngka, qtyMilli, teksMilli } from "./bagi.ts";
import { GalatHitung } from "./galat.ts";
import { type DasarPpn, type PajakNota, type PecahanPpnBig, pecahPpnBig, periksaPajak } from "./pajak.ts";

export const MAKS_BARIS_NOTA = 150;

export interface PajakHitungNota extends PajakNota {
  dasar_ppn_faktur: DasarPpn;
  dasar_ppn_eceran: DasarPpn;
}

export type JenisNota = "eceran" | "faktur_pajak";

export interface MasukanBarisNota {
  qty: string; // decimal string, ^[0-9]{1,11}(\.[0-9]{1,3})?$, > 0
  harga_satuan: number; // whole rupiah 0..9e12
}

export interface MasukanHitungNota {
  pajak: PajakHitungNota;
  jenis_nota: JenisNota;
  baris: MasukanBarisNota[];
  diskon: number;
  ongkir: number;
}

export interface HasilBarisNota {
  no_baris: number;
  jenis_baris: "barang" | "ongkir";
  qty: string; // "2.000"
  harga_satuan: number;
  bruto: number;
  diskon_bagian: number;
  jumlah: number;
  harga_jual: number;
  dpp_nilai_lain: number;
  ppn: number;
  pembulatan: number;
}

export interface HasilHitungNota {
  subtotal: number;
  diskon: number;
  ongkir: number;
  total: number;
  harga_jual: number;
  dpp_nilai_lain: number;
  ppn: number;
  pembulatan: number;
  baris: HasilBarisNota[];
}

function uangMasukan(v: unknown, kode: string, rincian?: Record<string, unknown>): bigint {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0 || BigInt(v) > MAKS_UANG) {
    throw new GalatHitung(kode, rincian);
  }
  return BigInt(v);
}

function dasarSah(v: unknown): DasarPpn {
  if (v !== "per_baris" && v !== "total") throw new GalatHitung("PENGATURAN_PAJAK_TIDAK_DIDUKUNG");
  return v;
}

/** Index of the largest value, ties to the lowest index. */
export function indeksTerbesar(nilai: readonly bigint[]): number {
  let iMaks = 0;
  for (let i = 1; i < nilai.length; i++) if (nilai[i]! > nilai[iMaks]!) iMaks = i;
  return iMaks;
}

/**
 * Eceran on the total (3.3 'total'): split T, split each line, carry each component's difference to
 * the largest line (ties: lowest no_baris); refuse PECAHAN_NEGATIF if that line's harga_jual,
 * dpp_nilai_lain or ppn would go negative. pembulatan is never checked.
 */
export function pecahPadaTotal(
  jumlah: readonly bigint[],
  pecah: (t: bigint) => PecahanPpnBig,
): PecahanPpnBig[] {
  let total = 0n;
  for (const j of jumlah) total += j;
  const s = pecah(total);
  const per = jumlah.map(pecah);
  const sum = { harga_jual: 0n, dpp_nilai_lain: 0n, ppn: 0n, pembulatan: 0n };
  for (const x of per) {
    sum.harga_jual += x.harga_jual;
    sum.dpp_nilai_lain += x.dpp_nilai_lain;
    sum.ppn += x.ppn;
    sum.pembulatan += x.pembulatan;
  }
  const k = indeksTerbesar(jumlah);
  const b = per[k]!;
  const baru: PecahanPpnBig = {
    harga_jual: b.harga_jual + (s.harga_jual - sum.harga_jual),
    dpp_nilai_lain: b.dpp_nilai_lain + (s.dpp_nilai_lain - sum.dpp_nilai_lain),
    ppn: b.ppn + (s.ppn - sum.ppn),
    pembulatan: b.pembulatan + (s.pembulatan - sum.pembulatan),
  };
  if (baru.harga_jual < 0n || baru.dpp_nilai_lain < 0n || baru.ppn < 0n) {
    throw new GalatHitung("PECAHAN_NEGATIF", {
      no_baris: k + 1,
      harga_jual: keAngka(baru.harga_jual),
      dpp_nilai_lain: keAngka(baru.dpp_nilai_lain),
      ppn: keAngka(baru.ppn),
    });
  }
  per[k] = baru;
  return per;
}

/** hitungNota (spec 3.6 algorithm, steps 1–7). Throws GalatHitung(kode) on a refusal. */
export function hitungNota(m: MasukanHitungNota): HasilHitungNota {
  if (typeof m !== "object" || m === null || Array.isArray(m)) throw new GalatHitung("MUATAN_TIDAK_VALID");
  // Settings first (they come from the database, not from the cashier).
  const pajak = periksaPajak(m.pajak);
  const p = m.pajak as unknown as Record<string, unknown>;
  const dasarFaktur = dasarSah(p.dasar_ppn_faktur);
  const dasarEceran = dasarSah(p.dasar_ppn_eceran);
  if (m.jenis_nota !== "eceran" && m.jenis_nota !== "faktur_pajak") throw new GalatHitung("MUATAN_TIDAK_VALID");

  // 1. Validate.
  if (!Array.isArray(m.baris)) throw new GalatHitung("MUATAN_TIDAK_VALID");
  if (m.baris.length === 0) throw new GalatHitung("BARIS_KOSONG");
  if (m.baris.length > MAKS_BARIS_NOTA) throw new GalatHitung("BARIS_TERLALU_BANYAK");
  const qty: bigint[] = [];
  const harga: bigint[] = [];
  m.baris.forEach((b, i) => {
    const o = (typeof b === "object" && b !== null && !Array.isArray(b) ? b : {}) as Record<string, unknown>;
    qty.push(qtyMilli(o.qty, "QTY_TIDAK_VALID", { baris: i + 1 }));
    harga.push(uangMasukan(o.harga_satuan, "HARGA_TIDAK_VALID", { baris: i + 1 }));
  });
  const diskon = uangMasukan(m.diskon, "DISKON_TIDAK_VALID");
  const ongkir = uangMasukan(m.ongkir, "ONGKIR_TIDAK_VALID");

  // 2. bruto_i = bb(qty_milli · harga_satuan, 1000); subtotal = Σ bruto.
  const bruto = qty.map((q, i) => bagiBulat(q * harga[i]!, 1000n));
  let subtotal = 0n;
  for (const b of bruto) {
    // SPEC-QUESTION: the spec caps money inputs at 9e12 but names no code for a line or subtotal
    // above it (qty x price can exceed it); TOTAL_TIDAK_VALID is used on both sides.
    if (b > MAKS_UANG) throw new GalatHitung("TOTAL_TIDAK_VALID");
    subtotal += b;
  }
  if (subtotal > MAKS_UANG) throw new GalatHitung("TOTAL_TIDAK_VALID");

  // 3. Discount shares (3.4): floor(D·G_i/ΣG), leftover to the largest G_i (ties: lowest no_baris).
  if (diskon > subtotal) throw new GalatHitung("DISKON_TIDAK_VALID");
  const bagianDiskon = bagiProporsionalBig(diskon, bruto);
  const jumlah = bruto.map((b, i) => b - bagianDiskon[i]!);
  // This CAN fire with 0 <= D <= ΣG: the leftover D − Σ floor is up to n − 1 rupiah and all of it
  // goes to the largest line, which may hold less than its floor share plus the leftover.
  // G = [1, 1, 1], D = 2: shares 0, 0, 0, leftover 2 -> line 1 jumlah −1; G = [10000, 1, 1, 1, 1],
  // D = 10003: line 1 share 9996 + 7 > 10000. Unreachable when G_max·(1 − D/ΣG) >= n − 1 (e.g. a
  // discount up to 90 % of the subtotal with a largest line of at least 10·(n − 1) rupiah).
  // SPEC-QUESTION (3.4, for the owner): spread the leftover one rupiah per line by largest
  // remainder, or cap each share at G_i, so that every D <= ΣG is accepted? Until answered, the
  // rule as written stands: refuse DISKON_TIDAK_VALID (same in hitung_nota).
  if (jumlah.some((j) => j < 0n)) throw new GalatHitung("DISKON_TIDAK_VALID");

  // 5. total = subtotal − diskon + ongkir > 0.
  const total = subtotal - diskon + ongkir;
  if (total <= 0n || total > MAKS_UANG) throw new GalatHitung("TOTAL_TIDAK_VALID");

  // 4. The ongkir line (3.5), last.
  const semuaJumlah = ongkir > 0n ? [...jumlah, ongkir] : jumlah;

  // 6. Split per 3.3 with the basis of this jenis_nota.
  const dasar = m.jenis_nota === "faktur_pajak" ? dasarFaktur : dasarEceran;
  const pecah = (t: bigint) => pecahPpnBig(t, pajak);
  const pecahan = dasar === "per_baris" ? semuaJumlah.map(pecah) : pecahPadaTotal(semuaJumlah, pecah);

  // 7. Nota = Σ lines; check the identity.
  const hasilBaris: HasilBarisNota[] = semuaJumlah.map((j, i) => {
    const s = pecahan[i]!;
    const adalahOngkir = i >= jumlah.length;
    return {
      no_baris: i + 1,
      jenis_baris: adalahOngkir ? "ongkir" : "barang",
      qty: adalahOngkir ? "1.000" : teksMilli(qty[i]!),
      harga_satuan: keAngka(adalahOngkir ? ongkir : harga[i]!),
      bruto: keAngka(adalahOngkir ? ongkir : bruto[i]!),
      diskon_bagian: keAngka(adalahOngkir ? 0n : bagianDiskon[i]!),
      jumlah: keAngka(j),
      harga_jual: keAngka(s.harga_jual),
      dpp_nilai_lain: keAngka(s.dpp_nilai_lain),
      ppn: keAngka(s.ppn),
      pembulatan: keAngka(s.pembulatan),
    };
  });
  let hj = 0n, dpp = 0n, ppn = 0n, pb = 0n;
  for (const s of pecahan) {
    hj += s.harga_jual;
    dpp += s.dpp_nilai_lain;
    ppn += s.ppn;
    pb += s.pembulatan;
  }
  if (hj + ppn + pb !== total) throw new Error("hitungNota: harga_jual + ppn + pembulatan <> total (bug)");
  return {
    subtotal: keAngka(subtotal),
    diskon: keAngka(diskon),
    ongkir: keAngka(ongkir),
    total: keAngka(total),
    harga_jual: keAngka(hj),
    dpp_nilai_lain: keAngka(dpp),
    ppn: keAngka(ppn),
    pembulatan: keAngka(pb),
    baris: hasilBaris,
  };
}
