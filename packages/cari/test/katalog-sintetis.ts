// A synthetic catalogue for the golden and benchmark tests (spec 8.5.7): Indonesian
// building-material item names with sizes, thicknesses, colours, finishes and brand-like words.
// The brand-like words are ordinary Indonesian words, not real trademarks. Seeded, so every run
// gives the same catalogue.
import type { ItemCari } from "../src/index.ts";

export function mulberry32(benih: number): () => number {
  let a = benih >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Satuan {
  readonly satuan: string;
  readonly isi: string;
  readonly harga: readonly [number, number | null, number | null];
}

export interface ItemUji extends ItemCari {
  readonly tokoId: string;
  readonly kategori: string;
  readonly satuan: readonly Satuan[];
  readonly stok: number;
  /** Toqoo IDs (barang_toqoo.kode_toqoo): still in the KatalogKasir rows, never given to the search (rev 3.4). */
  readonly kodeToqoo: readonly string[];
}

export const TOKO_CV = "11111111-1111-4111-8111-111111111111";
export const TOKO_2 = "22222222-2222-4222-8222-222222222222";

const MEREK = ["Arsa", "Bintang", "Delta", "Garda", "Kirana", "Lestari", "Mega", "Nusa", "Prima", "Sinar", "Surya", "Tunas"];
const WARNA = [
  "Putih", "Hitam", "Abu", "Abu Muda", "Krem", "Coklat", "Coklat Tua", "Merah", "Biru", "Hijau", "Kuning", "Walnut",
  "Jati", "Oak", "Mahoni", "Sonokeling", "Marmer Putih", "Granit", "Beton", "Maple",
];
const FINISH = ["Doff", "Glossy", "Texture", "Super Gloss", "Emboss"];
const KAYU = ["Meranti", "Sengon", "Falcata", "Albasia", "Jati"];
const GRADE = ["A", "B", "OVL"];

type Pola = { kategori: string; nama: string; ukuran?: string; satuan: string[]; dasar: number; toko: string };

function kumpulan(): Pola[] {
  const p: Pola[] = [];
  for (const m of MEREK)
    for (const w of WARNA)
      for (const f of FINISH)
        for (const t of ["0,7", "0,8", "1,0"])
          p.push({ kategori: "HPL", nama: `HPL ${m} ${w} ${f} ${t} mm`, ukuran: "122 x 244 cm", satuan: ["lembar", "dus"], dasar: 285_000, toko: TOKO_CV });
  for (const j of ["Plywood", "Triplek", "Multiplek", "Blockboard", "MDF"])
    for (const t of [3, 4, 6, 9, 12, 15, 18])
      for (const k of KAYU)
        for (const g of GRADE)
          p.push({ kategori: "Plywood", nama: `${j} ${k} ${t}mm Grade ${g}`, ukuran: "1220x2440 mm", satuan: ["lembar"], dasar: 60_000 + t * 9_000, toko: TOKO_CV });
  for (const m of MEREK)
    for (const t of [3, 5, 8, 10, 15, 18])
      for (const w of ["Putih", "Hitam", "Abu", "Krem", "Coklat", "Biru"])
        p.push({ kategori: "PVC Board", nama: `PVC Board ${m} ${t} mm ${w}`, ukuran: "122x244", satuan: ["lembar"], dasar: 90_000 + t * 15_000, toko: TOKO_2 });
  for (const m of MEREK.slice(0, 6))
    for (const w of WARNA)
      for (const l of [16, 20, 25, 30])
        p.push({ kategori: "Wall Panel", nama: `Wall Panel PVC ${m} ${w} ${l} cm x 2,9 m`, satuan: ["batang", "dus"], dasar: 45_000 + l * 1_000, toko: TOKO_2 });
  for (const m of MEREK.slice(6))
    for (const w of WARNA)
      for (const l of [20, 25])
        for (const pj of [3, 4, 6])
          p.push({ kategori: "Plafon", nama: `Plafon PVC ${m} ${w} ${l}cm x ${pj}m`, satuan: ["batang", "dus"], dasar: 25_000 + l * pj * 400, toko: TOKO_2 });
  for (const w of WARNA)
    for (const l of [19, 22, 30, 45])
      for (const t of ["0,45", "1", "2"])
        p.push({ kategori: "Edging", nama: `Edging PVC ${w} ${l} x ${t} mm`, satuan: ["meter", "roll"], dasar: 1_500 + l * 50, toko: TOKO_CV });
  for (const m of MEREK)
    for (const [j, uk] of [
      ["Lem Kuning", "1 kg"], ["Lem Kuning", "600 gr"], ["Lem Kuning", "300 ml"], ["Lem Putih PVAc", "1 kg"], ["Lem Kayu", "500 gr"],
      ["Lem Kontak", "3 kg"], ["Lem Silikon Bening", "300 ml"], ["Lem Sealant Abu", "300 ml"], ["Lem Pipa PVC", "100 gr"],
    ] as const)
      p.push({ kategori: "Lem", nama: `${j} ${m} ${uk}`, satuan: ["kaleng", "dus"], dasar: 35_000, toko: TOKO_CV });
  for (const [j, ukuran] of [
    ["Engsel Sendok", ["Lurus", "Bengkok", "Slow Motion"]], ["Rel Laci", ["30 cm", "35 cm", "40 cm", "45 cm", "50 cm"]],
    ["Handle Lemari", ["96 mm Hitam", "128 mm Hitam", "128 mm Gold", "160 mm Silver", "192 mm Hitam"]],
    ["Sekrup Gypsum", ["6x1", "6x1,5", "6x2", "8x2"]], ["Paku Tembak", ["F15", "F20", "F25", "F30", "422J"]],
    ["Siku L", ["2 cm", "3 cm", "4 cm", "5 cm"]], ["Baut Roofing", ["12x50", "12x65"]], ["Kunci Lemari", ["Putar", "Dorong"]],
  ] as const)
    for (const u of ukuran)
      for (const m of MEREK.slice(0, 8))
        p.push({ kategori: "Hardware", nama: `${j} ${u} ${m}`, satuan: ["pcs", "dus"], dasar: 5_000, toko: TOKO_CV });
  return p;
}

const AWALAN_KODE: Record<string, string> = { HPL: "HPL", Plywood: "PLY", "PVC Board": "PVC", "Wall Panel": "WP", Plafon: "PLF", Edging: "EDG", Lem: "LEM", Hardware: "HW" };

/** Items every golden test relies on, always first in the catalogue (codes HPL-0001 ...). */
export const ITEM_TETAP = [
  { kategori: "HPL", nama: "HPL Putih Doff 0,8 mm", ukuran: "122 x 244 cm", namaLain: ["HPL PTH DOF 0.8"], kodeToqoo: ["TQ1001"] },
  { kategori: "HPL", nama: "HPL Putih Glossy 0,8 mm", ukuran: "122 x 244 cm", namaLain: [], kodeToqoo: ["TQ1002"] },
  { kategori: "Plywood", nama: "Plywood 9 mm 1220x2440", ukuran: "1220x2440 mm", namaLain: ["TRIPLEK 9MM"], kodeToqoo: ["TQ2009"] },
  { kategori: "Plywood", nama: "Plywood 19 mm 1220x2440", ukuran: "1220x2440 mm", namaLain: [], kodeToqoo: ["TQ2019"] },
  { kategori: "Lem", nama: "Lem Kuning Kaleng 1 kg", ukuran: undefined, namaLain: ["LEM KUNING 1KG"], kodeToqoo: ["TQ3001"] },
  { kategori: "PVC Board", nama: "PVC Board Putih 3 mm 122x244", ukuran: undefined, namaLain: [], kodeToqoo: [] },
] as const;

/** `jumlah` items: the fixed ones first, then a seeded sample of the pool. */
export function katalogSintetis(jumlah: number, benih = 20261207): ItemUji[] {
  const rng = mulberry32(benih);
  const pool = kumpulan();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  if (jumlah > pool.length + ITEM_TETAP.length) throw new RangeError(`pool has ${pool.length} items`);
  const nomor: Record<string, number> = {};
  const kodeBaru = (kat: string): string => {
    const a = AWALAN_KODE[kat]!;
    nomor[a] = (nomor[a] ?? 0) + 1;
    return `${a}-${String(nomor[a]).padStart(4, "0")}`;
  };
  const hasil: ItemUji[] = [];
  let tq = 5000;
  const satuanDari = (nama: readonly string[], dasar: number): Satuan[] =>
    nama.map((s, k) => {
      const isi = k === 0 ? 1 : s === "dus" ? 10 : s === "roll" ? 100 : 5;
      const std = dasar * isi;
      return { satuan: s, isi: String(isi), harga: [std, Math.round(std * 0.97), rng() < 0.5 ? Math.round(std * 0.95) : null] };
    });
  for (const t of ITEM_TETAP) {
    const pola = kumpulan().find((p) => p.kategori === t.kategori)!;
    hasil.push({
      id: `barang-${hasil.length + 1}`,
      kode: kodeBaru(t.kategori),
      nama: t.nama,
      tokoId: pola.toko,
      kategori: t.kategori,
      namaLain: t.namaLain,
      kodeToqoo: t.kodeToqoo,
      ...(t.ukuran === undefined ? {} : { teksTambahan: t.ukuran }),
      satuan: satuanDari(pola.satuan, pola.dasar),
      stok: 40,
    });
  }
  for (const p of pool) {
    if (hasil.length >= jumlah) break;
    const punyaToqoo = rng() < 0.85;
    const namaToqoo = punyaToqoo && rng() < 0.3 ? [p.nama.toUpperCase().replace(/ (\d+) ?MM/, " $1MM").replace("PUTIH", "PTH")] : [];
    hasil.push({
      id: `barang-${hasil.length + 1}`,
      kode: kodeBaru(p.kategori),
      nama: p.nama,
      tokoId: p.toko,
      kategori: p.kategori,
      namaLain: namaToqoo,
      kodeToqoo: punyaToqoo ? [`TQ${tq++}`] : [],
      ...(p.ukuran === undefined ? {} : { teksTambahan: p.ukuran }),
      satuan: satuanDari(p.satuan, p.dasar),
      stok: Math.floor(rng() * 200) - 5,
    });
  }
  return hasil;
}

/**
 * The rows `KatalogKasir` would return for these items (spec 8.5.1 field list), for the size
 * estimate: one row per selling unit, field names as the generated SDK gives them.
 */
export function barisKatalog(items: readonly ItemUji[]): Record<string, unknown>[] {
  const rng = mulberry32(7);
  const uuid = (): string =>
    "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = Math.floor(rng() * 16);
      return (c === "x" ? r : (r & 3) | 8).toString(16);
    });
  const rows: Record<string, unknown>[] = [];
  for (const x of items) {
    const barangId = uuid();
    x.satuan.forEach((s, k) => {
      rows.push({
        barangId,
        satuanJualId: uuid(),
        kode: x.kode,
        nama: x.nama,
        kategori: x.kategori,
        ukuranLembar: x.teksTambahan ?? null,
        tebalMm: null,
        satuan: s.satuan,
        isi: `${s.isi}.000`,
        urutan: k + 1,
        aktif: true,
        hargaStandar: String(s.harga[0]),
        hargaTukang: s.harga[1] === null ? null : String(s.harga[1]),
        hargaLangganan: s.harga[2] === null ? null : String(s.harga[2]),
        stokDasar: `${x.stok}.000`,
        stokMinimum: null,
        kodeToqoo: x.kodeToqoo.length === 0 ? null : x.kodeToqoo.join("\n"),
        namaToqoo: x.namaLain === undefined || x.namaLain.length === 0 ? null : x.namaLain.join("\n"),
        diubahTerakhir: "2026-12-20T03:14:15.926535Z",
      });
    });
  }
  return rows;
}
