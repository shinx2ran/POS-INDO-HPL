// Purchases, freight split and the fixture-4/5/6 helpers (spec 3.6, 3.7).
// SQL twin of hitungPembelian: hitung_pembelian(p_masukan jsonb) RETURNS jsonb (0100_hitung.sql).
// The freight split (bagiOngkir) is computed in SQL by simpan_pembagian_ongkir with
// bagi_proporsional and bagi_bulat (4.6); its TS form here is for the fixtures and the tests.
import { MAKS_UANG, bagiBulat, bagiProporsional, bagiProporsionalBig, hasilUang, keAngka, keUang, qtyMilli, teksMilli } from "./bagi.ts";
import { GalatHitung } from "./galat.ts";
import { MAKS_BARIS_NOTA } from "./nota.ts";
import { type PajakNota, type PecahanPpnBig, pecahPpnBig, periksaPajak } from "./pajak.ts";

/** numeric(14,3) upper bound, in thousandths. */
const MAKS_QTY_MILLI = 99_999_999_999_999n;

export interface MasukanBarisPembelian {
  qty: string; // in the unit bought, as _m_qty
  isi: string; // base units per unit bought (satuan_jual.isi snapshot), numeric(14,3) text, > 0
  harga_satuan: number; // per unit bought, incl. or excl. PPN per harga_termasuk_ppn; 0 allowed (bonus goods)
}

export interface MasukanHitungPembelian {
  /** The buying store's pengaturan_pajak row on tanggal_nota (pkp = pkp_pembeli), 4.6 step 8. */
  pajak: PajakNota;
  supplier_pkp: boolean;
  harga_termasuk_ppn: boolean;
  baris: MasukanBarisPembelian[];
}

export interface HasilBarisPembelian {
  no_baris: number;
  qty: string;
  isi: string;
  qty_dasar: string;
  harga_satuan: number;
  jumlah: number;
  harga_jual: number;
  dpp_nilai_lain: number;
  ppn: number;
  pembulatan: number;
  dasar_biaya: number;
  biaya_satuan: number;
  pembulatan_nilai: number;
}

export interface HasilHitungPembelian {
  ppn_dapat_dikreditkan: boolean;
  harga_jual: number;
  dpp_nilai_lain: number;
  ppn: number;
  pembulatan_pajak: number;
  total: number;
  dasar_biaya: number;
  nilai_stok: number;
  pembulatan_nilai: number;
  baris: HasilBarisPembelian[];
}

/** Purchase line split (3.7 table) for one line amount L. */
export function pecahBarisPembelian(
  l: bigint,
  pajak: ReturnType<typeof periksaPajak>,
  supplierPkp: boolean,
  hargaTermasukPpn: boolean,
): PecahanPpnBig {
  if (!supplierPkp) return { harga_jual: l, dpp_nilai_lain: 0n, ppn: 0n, pembulatan: 0n };
  // A non-PKP buyer still pays the supplier's PPN: split with pkp = true (3.7).
  if (hargaTermasukPpn) return pecahPpnBig(l, { ...pajak, pkp: true });
  const dpp = bagiBulat(l * pajak.n, pajak.d);
  return { harga_jual: l, dpp_nilai_lain: dpp, ppn: bagiBulat(dpp * pajak.bp, 10000n), pembulatan: 0n };
}

/**
 * hitungPembelian (3.7, 4.6 step 10): per line jumlah = bb(qty_milli·harga_satuan, 1000), the PPN
 * split per line, dasar_biaya (HJ when ppn_dapat_dikreditkan, else the payable amount),
 * biaya_satuan = bb(dasar_biaya·1000, qty_milli_dasar), pembulatan_nilai = dasar_biaya −
 * bb(qty_milli_dasar·biaya_satuan, 1000); header = sums. total <= 0 -> TOTAL_TIDAK_VALID.
 * Order as in SQL: every line is computed in bigint, the total is checked, and only then are the
 * values turned into numbers. (A refused total above 9e12 can carry a biaya_satuan above 2^53, e.g.
 * isi 0.001 with prices excluding PPN; it must be TOTAL_TIDAK_VALID, as in SQL, not a RangeError.
 * Within the cap every line's payable is <= the total <= 9e12, so biaya_satuan <= 9e12·1000 / 1
 * = 9e15 < 2^53.)
 */
export function hitungPembelian(m: MasukanHitungPembelian): HasilHitungPembelian {
  if (typeof m !== "object" || m === null || Array.isArray(m)) throw new GalatHitung("MUATAN_TIDAK_VALID");
  const pajak = periksaPajak(m.pajak);
  if (typeof m.supplier_pkp !== "boolean" || typeof m.harga_termasuk_ppn !== "boolean") {
    throw new GalatHitung("MUATAN_TIDAK_VALID");
  }
  if (!Array.isArray(m.baris)) throw new GalatHitung("MUATAN_TIDAK_VALID");
  if (m.baris.length === 0) throw new GalatHitung("BARIS_KOSONG");
  if (m.baris.length > MAKS_BARIS_NOTA) throw new GalatHitung("BARIS_TERLALU_BANYAK");
  const kredit = m.supplier_pkp && pajak.pkp;

  const baris: (() => HasilBarisPembelian)[] = [];
  let hj = 0n, dpp = 0n, ppn = 0n, pb = 0n, total = 0n, dasar = 0n, stok = 0n;
  m.baris.forEach((b, i) => {
    const o = (typeof b === "object" && b !== null && !Array.isArray(b) ? b : {}) as Record<string, unknown>;
    const rincian = { baris: i + 1 };
    const q = qtyMilli(o.qty, "QTY_TIDAK_VALID", rincian);
    const isi = qtyMilli(o.isi, "SATUAN_TIDAK_VALID", rincian);
    const h = o.harga_satuan;
    if (typeof h !== "number" || !Number.isSafeInteger(h) || h < 0 || BigInt(h) > MAKS_UANG) {
      throw new GalatHitung("HARGA_TIDAK_VALID", rincian);
    }
    const harga = BigInt(h);
    // qty_dasar = qty × isi, exact to 3 decimals (4.6 step 9).
    // SPEC-QUESTION: no code is named for a qty × isi with more than 3 decimals; QTY_TIDAK_VALID.
    if ((q * isi) % 1000n !== 0n) throw new GalatHitung("QTY_TIDAK_VALID", rincian);
    const qDasar = (q * isi) / 1000n;
    if (qDasar > MAKS_QTY_MILLI) throw new GalatHitung("QTY_TIDAK_VALID", rincian);
    const l = bagiBulat(q * harga, 1000n);
    if (l > MAKS_UANG) throw new GalatHitung("TOTAL_TIDAK_VALID", rincian);
    const s = pecahBarisPembelian(l, pajak, m.supplier_pkp, m.harga_termasuk_ppn);
    const bayar = s.harga_jual + s.ppn + s.pembulatan;
    const dasarBiaya = kredit ? s.harga_jual : bayar;
    const biayaSatuan = bagiBulat(dasarBiaya * 1000n, qDasar);
    const nilai = bagiBulat(qDasar * biayaSatuan, 1000n);
    hj += s.harga_jual;
    dpp += s.dpp_nilai_lain;
    ppn += s.ppn;
    pb += s.pembulatan;
    total += bayar;
    dasar += dasarBiaya;
    stok += nilai;
    baris.push(() => ({
      no_baris: i + 1,
      qty: teksMilli(q),
      isi: teksMilli(isi),
      qty_dasar: teksMilli(qDasar),
      harga_satuan: keAngka(harga),
      jumlah: keAngka(l),
      harga_jual: keAngka(s.harga_jual),
      dpp_nilai_lain: keAngka(s.dpp_nilai_lain),
      ppn: keAngka(s.ppn),
      pembulatan: keAngka(s.pembulatan),
      dasar_biaya: keAngka(dasarBiaya),
      biaya_satuan: keAngka(biayaSatuan),
      pembulatan_nilai: keAngka(dasarBiaya - nilai),
    }));
  });
  if (total <= 0n || total > MAKS_UANG) throw new GalatHitung("TOTAL_TIDAK_VALID");
  return {
    ppn_dapat_dikreditkan: kredit,
    harga_jual: keAngka(hj),
    dpp_nilai_lain: keAngka(dpp),
    ppn: keAngka(ppn),
    pembulatan_pajak: keAngka(pb),
    total: keAngka(total),
    dasar_biaya: keAngka(dasar),
    nilai_stok: keAngka(stok),
    pembulatan_nilai: keAngka(dasar - stok),
    baris: baris.map((b) => b()),
  };
}

// ---------------------------------------------------------------- freight split (3.7)

export type MetodeOngkir = "volume" | "nilai" | "qty";

export interface MasukanBarisOngkir {
  qty_dasar: string; // the purchase line's qty_dasar
  volume_m3?: string | null; // barang.volume_m3, numeric(12,5) text ('volume' only)
  dasar_biaya?: number; // the purchase line's dasar_biaya ('nilai' only)
}

export interface MasukanBagiOngkir {
  nilai_dibagi: number;
  metode: MetodeOngkir;
  baris: MasukanBarisOngkir[];
}

export interface HasilBarisOngkir {
  no_baris: number;
  bobot: string; // numeric(22,8) text
  bagian: number;
  qty_dasar: string;
  ongkir_satuan: number;
  pembulatan_nilai: number;
}

export interface HasilBagiOngkir {
  nilai_dibagi: number;
  pembulatan_nilai: number;
  baris: HasilBarisOngkir[];
}

const POLA_VOLUME = /^[0-9]{1,7}(\.[0-9]{1,5})?$/;

function volumeE5(v: unknown, rincian: Record<string, unknown>): bigint {
  if (v === null || v === undefined || v === "") throw new GalatHitung("VOLUME_BARANG_KOSONG", rincian);
  if (typeof v !== "string" || !POLA_VOLUME.test(v)) throw new GalatHitung("MUATAN_TIDAK_VALID", rincian);
  const [u, p = ""] = v.split(".");
  const e5 = BigInt(u!) * 100_000n + BigInt(p.padEnd(5, "0") || "0");
  if (e5 <= 0n) throw new GalatHitung("VOLUME_BARANG_KOSONG", rincian);
  return e5;
}

/** Integer scaled by 10^8 -> numeric(22,8) text. */
function teksE8(x: bigint): string {
  return `${x / 100_000_000n}.${(x % 100_000_000n).toString().padStart(8, "0")}`;
}

/**
 * bagiOngkir (3.7 "Freight split"): weights by metode (volume = qty_dasar × volume_m3,
 * nilai = dasar_biaya, qty = qty_dasar), shares by bagi_proporsional (floor, leftover to the largest
 * weight, ties to the lowest line), per line ongkir_satuan = bb(bagian·1000, qty_milli_dasar) and
 * pembulatan_nilai = bagian − bb(qty_milli_dasar·ongkir_satuan, 1000).
 * The weights are kept as integers ×10^8 (3 decimals of qty × 5 of volume) and bobot is their
 * numeric(22,8) text (2.3.35). The split itself must equal SQL's bagi_proporsional, which takes at
 * most 5 decimals (3.6): a 'volume' weight with digits past the 5th decimal (a fractional qty_dasar,
 * 12.3 #19, unreachable in Phase 1) is refused QTY_HARUS_BULAT {baris}. When 12.3 #19 is taken up,
 * bagi_proporsional and bagiProporsional get a scale parameter together and this refusal goes.
 */
export function bagiOngkir(m: MasukanBagiOngkir): HasilBagiOngkir {
  if (typeof m !== "object" || m === null || !Array.isArray(m.baris)) throw new GalatHitung("MUATAN_TIDAK_VALID");
  const nilai = keUang(m.nilai_dibagi, "MUATAN_TIDAK_VALID");
  if (m.metode !== "volume" && m.metode !== "nilai" && m.metode !== "qty") throw new GalatHitung("MUATAN_TIDAK_VALID");
  if (m.baris.length === 0) throw new GalatHitung("BARIS_KOSONG");
  const qDasar: bigint[] = [];
  const bobotE8: bigint[] = m.baris.map((b, i) => {
    const rincian = { baris: i + 1 };
    const q = qtyMilli(b?.qty_dasar, "QTY_TIDAK_VALID", rincian);
    qDasar.push(q);
    if (m.metode === "volume") {
      const w = q * volumeE5(b.volume_m3, rincian); // 10^3 · 10^5
      if (w % 1000n !== 0n) throw new GalatHitung("QTY_HARUS_BULAT", rincian); // > 5 decimals
      return w;
    }
    if (m.metode === "qty") return q * 100_000n;
    return keUang(b.dasar_biaya, "MUATAN_TIDAK_VALID") * 100_000_000n;
  });
  const bagian = bagiProporsionalBig(nilai, bobotE8);
  let pembulatan = 0n;
  const baris = bagian.map((g, i) => {
    const q = qDasar[i]!;
    const satuan = bagiBulat(g * 1000n, q);
    const sisa = g - bagiBulat(q * satuan, 1000n);
    pembulatan += sisa;
    return {
      no_baris: i + 1,
      bobot: teksE8(bobotE8[i]!),
      bagian: keAngka(g),
      qty_dasar: teksMilli(q),
      ongkir_satuan: keAngka(satuan),
      pembulatan_nilai: keAngka(sisa),
    };
  });
  return { nilai_dibagi: keAngka(nilai), pembulatan_nilai: keAngka(pembulatan), baris };
}

// ---------------------------------------------------------------- fixture helpers (TS only, 3.6)

/**
 * ongkosAngkut(volume_milli, tarif_per_m3, biaya_tetap) = bb(volume_milli·tarif, 1000) + biaya_tetap
 * (fixture 4). A result above 9e12 is refused MUATAN_TIDAK_VALID.
 */
export function ongkosAngkut(volumeMilli: number, tarifPerM3: number, biayaTetap: number): number {
  const v = keUang(volumeMilli, "MUATAN_TIDAK_VALID");
  const t = keUang(tarifPerM3, "MUATAN_TIDAK_VALID");
  const b = keUang(biayaTetap, "MUATAN_TIDAK_VALID");
  return hasilUang(bagiBulat(v * t, 1000n) + b, "MUATAN_TIDAK_VALID");
}

/** bagiOngkosAngkut(ongkos, volumes[]) = bagiProporsional (fixture 4). */
export function bagiOngkosAngkut(ongkos: number, volume: string[]): number[] {
  return bagiProporsional(ongkos, volume);
}

/** biayaPerLembar(bagian, qty) = bb(bagian, qty), qty a whole number of sheets > 0 (fixture 4). */
export function biayaPerLembar(bagian: number, qty: number): number {
  const g = keUang(bagian, "MUATAN_TIDAK_VALID", -MAKS_UANG);
  const q = keUang(qty, "QTY_TIDAK_VALID", 1n);
  return keAngka(bagiBulat(g, q));
}

/** marginPermil(hargaJual, modal) = bb((hj − modal)·1000, hj), hj > 0 (fixture 6: 97 = 9.7 %). */
export function marginPermil(hargaJual: number, modal: number): number {
  const hj = keUang(hargaJual, "HARGA_TIDAK_VALID", 1n);
  const md = keUang(modal, "MUATAN_TIDAK_VALID");
  return keAngka(bagiBulat((hj - md) * 1000n, hj));
}
