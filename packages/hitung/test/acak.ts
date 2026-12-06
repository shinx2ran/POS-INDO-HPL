// Seeded generators shared by the hitung tests and the SQL cross-check (db/tests/hitung-silang.test.ts).
// Test code only: floats are fine here (they only pick inputs; every amount stays an integer).
import { bagiBulat } from "../src/bagi.ts";
import type { MasukanHitungNota, PajakHitungNota } from "../src/nota.ts";
import type { AturanPembulatan, DasarPpn, PajakNota } from "../src/pajak.ts";
import type { MasukanBagiOngkir, MasukanHitungPembelian } from "../src/pembelian.ts";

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

/** One random freight split for bagiOngkir (all three metode; whole and fractional qty_dasar). */
export function ongkirAcak(rng: () => number): MasukanBagiOngkir {
  const metode = pilih(rng, ["volume", "volume", "nilai", "qty"] as const);
  const n = acakInt(rng, 1, 12);
  return {
    nilai_dibagi: rng() < 0.1 ? acakInt(rng, 0, 50) : acakInt(rng, 0, 50_000_000),
    metode,
    baris: Array.from({ length: n }, () => {
      const r = rng();
      // 85 % whole qty with any 5-decimal volume; 10 % qty x.25 / x.5 / x.75 with a 3-decimal volume
      // (the weight stays within 5 decimals); 5 % any 3-decimal qty with any volume (for 'volume' the
      // weight usually needs > 5 decimals: refused QTY_HARUS_BULAT, as SQL's bagi_proporsional refuses it)
      if (r < 0.85) return { qty_dasar: String(acakInt(rng, 1, 500)), volume_m3: `0.${String(acakInt(rng, 1, 99_999)).padStart(5, "0")}`, dasar_biaya: acakInt(rng, 0, 50_000_000) };
      if (r < 0.95) return { qty_dasar: `${acakInt(rng, 0, 40)}.${pilih(rng, ["5", "25", "75"])}`, volume_m3: `0.${String(acakInt(rng, 1, 999)).padStart(3, "0")}00`, dasar_biaya: acakInt(rng, 0, 50_000_000) };
      return { qty_dasar: `${acakInt(rng, 0, 40)}.${String(acakInt(rng, 1, 999)).padStart(3, "0")}`, volume_m3: `0.${String(acakInt(rng, 1, 99_999)).padStart(5, "0")}`, dasar_biaya: acakInt(rng, 0, 50_000_000) };
    }),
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

/** Refusal cases shared by pengaturan.test.ts (TS) and hitung-silang.test.ts (SQL): [name, input, code]. */
export function kasusGalatNota(): [string, unknown, string][] {
  const ok = {
    pajak: pajakNota("urutan_coretax"),
    jenis_nota: "eceran",
    baris: [{ qty: "2", harga_satuan: 150_000 }, { qty: "1", harga_satuan: 5_000 }],
    diskon: 0,
    ongkir: 0,
  };
  const ganti = (lain: Record<string, unknown>) => ({ ...ok, ...lain });
  const pajak = (lain: Record<string, unknown>) => ganti({ pajak: { ...ok.pajak, ...lain } });
  const baris1 = (b: unknown) => ganti({ baris: [ok.baris[0], b] });
  return [
    ["bukan objek", [], "MUATAN_TIDAK_VALID"],
    ["pajak hilang", ganti({ pajak: null }), "PENGATURAN_PAJAK_TIDAK_DIDUKUNG"],
    ["pkp bukan boolean", pajak({ pkp: "ya" }), "PENGATURAN_PAJAK_TIDAK_DIDUKUNG"],
    ["aturan tak dikenal", pajak({ aturan_pembulatan: "urutan_lain" }), "PENGATURAN_PAJAK_TIDAK_DIDUKUNG"],
    ["tarif 10001", pajak({ tarif_ppn_bp: 10001 }), "PENGATURAN_PAJAK_TIDAK_DIDUKUNG"],
    ["tarif pecahan", pajak({ tarif_ppn_bp: 1200.5 }), "PENGATURAN_PAJAK_TIDAK_DIDUKUNG"],
    ["tarif teks", pajak({ tarif_ppn_bp: "1200" }), "PENGATURAN_PAJAK_TIDAK_DIDUKUNG"],
    ["pembilang 0", pajak({ dpp_pembilang: 0 }), "PENGATURAN_PAJAK_TIDAK_DIDUKUNG"],
    ["penyebut < pembilang", pajak({ dpp_penyebut: 10 }), "PENGATURAN_PAJAK_TIDAK_DIDUKUNG"],
    ["penyebut 1001", pajak({ dpp_penyebut: 1001 }), "PENGATURAN_PAJAK_TIDAK_DIDUKUNG"],
    ["dasar faktur salah", pajak({ dasar_ppn_faktur: "nota" }), "PENGATURAN_PAJAK_TIDAK_DIDUKUNG"],
    ["dasar eceran hilang", pajak({ dasar_ppn_eceran: undefined }), "PENGATURAN_PAJAK_TIDAK_DIDUKUNG"],
    ["jenis nota salah", ganti({ jenis_nota: "faktur" }), "MUATAN_TIDAK_VALID"],
    ["baris bukan array", ganti({ baris: {} }), "MUATAN_TIDAK_VALID"],
    ["baris kosong", ganti({ baris: [] }), "BARIS_KOSONG"],
    ["151 baris", ganti({ baris: Array.from({ length: 151 }, () => ok.baris[1]) }), "BARIS_TERLALU_BANYAK"],
    ["150 baris boleh", ganti({ baris: Array.from({ length: 150 }, () => ok.baris[1]) }), ""],
    ["qty angka", baris1({ qty: 1, harga_satuan: 1 }), "QTY_TIDAK_VALID"],
    ["qty 0", baris1({ qty: "0", harga_satuan: 1 }), "QTY_TIDAK_VALID"],
    ["qty 4 desimal", baris1({ qty: "1.0005", harga_satuan: 1 }), "QTY_TIDAK_VALID"],
    ["qty 1e3", baris1({ qty: "1e3", harga_satuan: 1 }), "QTY_TIDAK_VALID"],
    ["qty spasi", baris1({ qty: " 1", harga_satuan: 1 }), "QTY_TIDAK_VALID"],
    ["qty negatif", baris1({ qty: "-1", harga_satuan: 1 }), "QTY_TIDAK_VALID"],
    ["qty hilang", baris1({ harga_satuan: 1 }), "QTY_TIDAK_VALID"],
    ["baris bukan objek", baris1("x"), "QTY_TIDAK_VALID"],
    ["harga negatif", baris1({ qty: "1", harga_satuan: -1 }), "HARGA_TIDAK_VALID"],
    ["harga pecahan", baris1({ qty: "1", harga_satuan: 1.5 }), "HARGA_TIDAK_VALID"],
    ["harga teks", baris1({ qty: "1", harga_satuan: "1000" }), "HARGA_TIDAK_VALID"],
    ["harga di atas 9e12", baris1({ qty: "1", harga_satuan: 9_000_000_000_001 }), "HARGA_TIDAK_VALID"],
    ["harga hilang", baris1({ qty: "1" }), "HARGA_TIDAK_VALID"],
    ["diskon negatif", ganti({ diskon: -1 }), "DISKON_TIDAK_VALID"],
    ["diskon pecahan", ganti({ diskon: 0.5 }), "DISKON_TIDAK_VALID"],
    ["diskon hilang", ganti({ diskon: undefined }), "DISKON_TIDAK_VALID"],
    ["diskon > subtotal", ganti({ diskon: 305_001 }), "DISKON_TIDAK_VALID"],
    // 3.4 as written: the leftover D − Σ floor all goes to the largest line and can exceed it
    // although D <= ΣG (review finding; SPEC-QUESTION in nota.ts).
    ["diskon 2 atas [1,1,1]: sisa melebihi baris terbesar", ganti({ baris: [1, 1, 1].map((h) => ({ qty: "1", harga_satuan: h })), diskon: 2, ongkir: 10 }), "DISKON_TIDAK_VALID"],
    ["diskon 10003 atas [10000,1,1,1,1]", ganti({ baris: [10_000, 1, 1, 1, 1].map((h) => ({ qty: "1", harga_satuan: h })), diskon: 10_003, ongkir: 10 }), "DISKON_TIDAK_VALID"],
    ["diskon 1 atas [1,1,1] boleh", ganti({ baris: [1, 1, 1].map((h) => ({ qty: "1", harga_satuan: h })), diskon: 1, ongkir: 10 }), ""],
    ["ongkir negatif", ganti({ ongkir: -5 }), "ONGKIR_TIDAK_VALID"],
    ["ongkir null", ganti({ ongkir: null }), "ONGKIR_TIDAK_VALID"],
    ["total nol (diskon penuh)", ganti({ diskon: 305_000 }), "TOTAL_TIDAK_VALID"],
    ["total nol (harga 0)", ganti({ baris: [{ qty: "1", harga_satuan: 0 }] }), "TOTAL_TIDAK_VALID"],
    ["diskon penuh + ongkir boleh", ganti({ diskon: 305_000, ongkir: 10_000 }), ""],
    ["baris di atas 9e12", ganti({ baris: [{ qty: "2", harga_satuan: 9_000_000_000_000 }] }), "TOTAL_TIDAK_VALID"],
    ["subtotal di atas 9e12", ganti({ baris: [{ qty: "1", harga_satuan: 9_000_000_000_000 }, { qty: "1", harga_satuan: 1 }] }), "TOTAL_TIDAK_VALID"],
    ["total di atas 9e12", ganti({ baris: [{ qty: "1", harga_satuan: 9_000_000_000_000 }], ongkir: 1 }), "TOTAL_TIDAK_VALID"],
    ["7 x 16 brief", { ...ok, pajak: pajakNota("urutan_brief"), baris: Array.from({ length: 7 }, () => ({ qty: "1", harga_satuan: 16 })) }, "PECAHAN_NEGATIF"],
    ["40 x 16 coretax", { ...ok, baris: Array.from({ length: 40 }, () => ({ qty: "1", harga_satuan: 16 })) }, "PECAHAN_NEGATIF"],
    ["40 x 16 faktur per baris boleh", { ...ok, jenis_nota: "faktur_pajak", baris: Array.from({ length: 40 }, () => ({ qty: "1", harga_satuan: 16 })) }, ""],
  ];
}

/** Refusal cases for hitung_pembelian / hitungPembelian: [name, input, code] ("" = accepted). */
export function kasusGalatPembelian(): [string, unknown, string][] {
  const ok = {
    pajak: pajakDasar("urutan_coretax"),
    supplier_pkp: true,
    harga_termasuk_ppn: true,
    baris: [{ qty: "80", isi: "1", harga_satuan: 209_000 }],
  };
  const ganti = (lain: Record<string, unknown>) => ({ ...ok, ...lain });
  const baris = (b: unknown) => ganti({ baris: [b] });
  return [
    ["bukan objek", "x", "MUATAN_TIDAK_VALID"],
    ["pajak salah", ganti({ pajak: { ...ok.pajak, aturan_pembulatan: "x" } }), "PENGATURAN_PAJAK_TIDAK_DIDUKUNG"],
    ["supplier_pkp null", ganti({ supplier_pkp: null }), "MUATAN_TIDAK_VALID"],
    ["harga_termasuk_ppn hilang", ganti({ harga_termasuk_ppn: undefined }), "MUATAN_TIDAK_VALID"],
    ["baris kosong", ganti({ baris: [] }), "BARIS_KOSONG"],
    ["151 baris", ganti({ baris: Array.from({ length: 151 }, () => ok.baris[0]) }), "BARIS_TERLALU_BANYAK"],
    ["qty salah", baris({ qty: "1.2345", isi: "1", harga_satuan: 1 }), "QTY_TIDAK_VALID"],
    ["isi 0", baris({ qty: "1", isi: "0", harga_satuan: 1 }), "SATUAN_TIDAK_VALID"],
    ["isi angka", baris({ qty: "1", isi: 1, harga_satuan: 1 }), "SATUAN_TIDAK_VALID"],
    ["harga salah", baris({ qty: "1", isi: "1", harga_satuan: -1 }), "HARGA_TIDAK_VALID"],
    ["qty dasar 4 desimal", baris({ qty: "0.001", isi: "0.5", harga_satuan: 1 }), "QTY_TIDAK_VALID"],
    ["qty dasar terlalu besar", baris({ qty: "99999999999", isi: "10", harga_satuan: 1 }), "QTY_TIDAK_VALID"],
    ["jumlah di atas 9e12", baris({ qty: "2", isi: "1", harga_satuan: 9_000_000_000_000 }), "TOTAL_TIDAK_VALID"],
    ["total 0", baris({ qty: "1", isi: "1", harga_satuan: 0 }), "TOTAL_TIDAK_VALID"],
    ["total di atas 9e12 (excl PPN)", ganti({ harga_termasuk_ppn: false, baris: [{ qty: "1", isi: "1", harga_satuan: 9_000_000_000_000 }] }), "TOTAL_TIDAK_VALID"],
    // Review finding: a refused total whose biaya_satuan is past 2^53 (isi 0.001) gave a RangeError in
    // TS and TOTAL_TIDAK_VALID in SQL.
    ["total di atas 9e12, isi 0.001 (biaya_satuan > 2^53)", { ...ok, pajak: pajakDasar("urutan_coretax", false), harga_termasuk_ppn: false, baris: [{ qty: "1", isi: "0.001", harga_satuan: 9_000_000_000_000 }] }, "TOTAL_TIDAK_VALID"],
    ["total di atas 9e12, isi 0.001, harga 8.5e12", { ...ok, pajak: pajakDasar("urutan_coretax", false), harga_termasuk_ppn: false, baris: [{ qty: "1", isi: "0.001", harga_satuan: 8_500_000_000_000 }] }, "TOTAL_TIDAK_VALID"],
    ["total di atas 9e12, tarif 10000 N/D 1/1, pembeli non-PKP, isi 0.001", { ...ok, pajak: { pkp: false, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 10000, dpp_pembilang: 1, dpp_penyebut: 1 }, harga_termasuk_ppn: false, baris: [{ qty: "1", isi: "0.001", harga_satuan: 5_000_000_000_000 }] }, "TOTAL_TIDAK_VALID"],
    ["total tepat 9e12, isi 0.001 boleh (biaya_satuan 9e15)", { ...ok, supplier_pkp: false, baris: [{ qty: "1", isi: "0.001", harga_satuan: 9_000_000_000_000 }] }, ""],
    ["pecahan qty boleh", baris({ qty: "1.5", isi: "2", harga_satuan: 1000 }), ""],
  ];
}
