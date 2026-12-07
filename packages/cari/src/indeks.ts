// The index and the search (spec 8.5.3). Built once from the device copy of the catalogue and
// rebuilt when the copy changes; searched on every keystroke.
//
// Every query word must match some word of the item (a "soft" unit word right after a number,
// such as "mm" in "9 mm", may stay unmatched). Per query word the best match counts:
//   PERSIS   the item word equals it (a one-letter word: counted as AWALAN);
//   AWALAN   the item word starts with it;
//   SEBAGIAN the item word contains it (letter words of 3+ characters only);
//   MIRIP    within the typo limit of jarak.ts (letter words of 4+ characters, same first letter
//            or the first two swapped), or a word without vowels that starts the item word's
//            consonant skeleton ("kng" -> kuning).
// Numbers and sizes match only PERSIS or AWALAN, so "9" never finds "19" or "2490".
// Ranking (spec 8.5.3): whole code typed > weakest word's tier > sum of tiers > where the words
// matched (name or code, old name, kategori; synonyms count less) > favourite > recent > use count >
// name starts with a query word > fewer unmatched name words > natural name order > id.

import { batasSuntingan, jarakAwalan } from "./jarak.ts";
import { SATUAN_UKUR, buangNolDesimal, kataIndeks, kompak, tokenkan, ukuranBersatuan, type Token } from "./normalisasi.ts";
import { pisahQty } from "./qty.ts";
import { SINONIM_BAWAAN } from "./sinonim.ts";

/** What the search needs from an item. The web passes its own row type, which may carry more. */
export interface ItemCari {
  /** barang id: unique in the list, stable (recents and favourites keep it). */
  readonly id: string;
  readonly kode: string;
  readonly nama: string;
  /** Owning store (toko_id); used by the `toko` filter and shown as a badge. */
  readonly tokoId?: string;
  /** Old names, e.g. the name in Toqoo (barang_toqoo.nama_toqoo). Ranked below nama. */
  readonly namaLain?: readonly string[];
  /** Other codes, e.g. Toqoo IDs (barang_toqoo.kode_toqoo). Ranked below kode. */
  readonly kodeLain?: readonly string[];
  /** Searchable extras ranked like namaLain, e.g. ukuran_lembar and the thickness. */
  readonly teksTambahan?: string;
  /** Items with aktif false are left out of the index. */
  readonly aktif?: boolean;
}

export type Bidang = "nama" | "kode" | "namaLain" | "kodeLain" | "teksTambahan";
const BIDANG: readonly Bidang[] = ["nama", "kode", "namaLain", "kodeLain", "teksTambahan"];

export const TINGKAT = { KODE: 5, PERSIS: 4, AWALAN: 3, SEBAGIAN: 2, MIRIP: 1 } as const;
export type NamaTingkat = "kode" | "persis" | "awalan" | "sebagian" | "mirip" | "favorit" | "terbaru";
const NAMA_TINGKAT: readonly NamaTingkat[] = ["mirip", "mirip", "sebagian", "awalan", "persis", "kode"];

/** A part of a field to highlight: `[mulai, akhir)` in the original string. */
export interface Sorot {
  readonly bidang: Bidang;
  /** Which entry of namaLain / kodeLain; 0 for the other fields. */
  readonly ke: number;
  readonly mulai: number;
  readonly akhir: number;
}

export interface HasilCari<T> {
  readonly item: T;
  /** The weakest query word's match, or why the item is listed for an empty query. */
  readonly tingkat: NamaTingkat;
  readonly favorit: boolean;
  readonly terbaru: boolean;
  /** Parts to draw in bold. Computed when first read, so only drawn rows pay for it. */
  readonly sorot: readonly Sorot[];
  /**
   * The fields other than nama and kode that some query word was found only in (old name, Toqoo
   * code, kategori/size text), in field order; the row shows those fields (8.5.5). Lazy like `sorot`.
   */
  readonly bidangLain: readonly Bidang[];
}

export interface HasilPencarian<T> {
  readonly hasil: readonly HasilCari<T>[];
  /** How many items matched before the limit. */
  readonly jumlahCocok: number;
  /** The normalised query words used. */
  readonly kata: readonly string[];
  /** The quantity prefix ("5*hpl" -> "5", `pisahQty`), or null; the text after it was searched. */
  readonly qty: string | null;
}

export interface OpsiIndeks {
  /** Synonym groups (normalised single words); default `SINONIM_BAWAAN`; [] for none. */
  readonly sinonim?: readonly (readonly string[])[];
}

export interface OpsiCari {
  /** barang ids, most recent first. */
  readonly terbaru?: readonly string[];
  /** barang ids in the order they were starred. */
  readonly favorit?: readonly string[];
  /** barang id -> times used. */
  readonly frekuensi?: Readonly<Record<string, number>>;
  /** Shown results; default 30. */
  readonly batas?: number;
  /** Only items of these stores (toko_id). Default: every store in the index. */
  readonly toko?: readonly string[];
}

export const BATAS_BAWAAN = 30;
/** The ranking key holds the name rank in 17 bits. */
export const MAKS_ITEM = 131_071;
/** Use counts above this rank the same (riwayat.ts halves every count when one reaches 4,096). */
export const MAKS_FREKUENSI = 4_095;
/** Query words beyond this are ignored. */
export const KATA_MAKS = 8;

// Occurrence flags; bits 0-2 hold the field's index in BIDANG.
const F_ALIAS = 8; // a size alias or a size part, not the written token
const F_PRIMER = 16; // nama or kode
const F_KODE = 32; // kode or kodeLain: a word matched only here counts at most as SEBAGIAN
const F_NAMA = 64; // a written letter word of nama of 3+ letters that is not a unit: counted by the "unmatched name words" tie-break
const B_NAMA_LAIN = 2;
const B_KODE_LAIN = 3;

/** The consonant skeleton of a word: vowels dropped, repeated letters merged ("kuning" -> "kng"). */
export function kerangka(w: string): string {
  let r = "";
  for (const c of w) if (!"aiueo".includes(c) && c !== r[r.length - 1]) r += c;
  return r;
}

/** A query word: its text, whether it is a number or size, whether it is a soft unit word. */
export interface KataKueri {
  readonly teks: string;
  readonly angka: boolean;
  readonly lunak: boolean;
}

/**
 * The query words of a typed text (at most `KATA_MAKS`). A lone "x" right after a number joins it
 * ("1220 x" -> "1220x"), so a size being typed keeps matching. A unit word (`SATUAN_UKUR`) right
 * after a number is soft. A "2" typed right after a letter word of 3+ letters repeats that word,
 * the Indonesian shorthand ("abu2" -> "abu abu", "kupu2" -> "kupu kupu"). Trailing decimal zeros
 * are dropped from numbers ("1,50" -> "1.5", "1,0" -> "1").
 */
export function kataKueri(teks: string): KataKueri[] {
  const token = tokenkan(teks).map((t) => (t.jenis === "angka" ? { ...t, teks: t.teks.split("x").map(buangNolDesimal).join("x") } : t));
  const kata: KataKueri[] = [];
  let sebelum: Token | undefined;
  for (const t of token) {
    const akhir = kata[kata.length - 1];
    if (
      t.teks === "x" &&
      akhir !== undefined &&
      sebelum !== undefined &&
      akhir.angka &&
      !akhir.teks.endsWith("x") &&
      teks.slice(sebelum.akhir, t.mulai).trim() === ""
    ) {
      kata[kata.length - 1] = { teks: akhir.teks + "x", angka: true, lunak: false };
      sebelum = t;
      continue;
    }
    if (kata.length >= KATA_MAKS) break;
    if (t.teks === "2" && akhir !== undefined && !akhir.angka && akhir.teks.length >= 3 && sebelum !== undefined && sebelum.akhir === t.mulai) {
      kata.push({ teks: akhir.teks, angka: false, lunak: false });
      sebelum = t;
      continue;
    }
    const lunak = t.jenis === "kata" && SATUAN_UKUR.has(t.teks) && akhir !== undefined && akhir.angka;
    kata.push({ teks: t.teks, angka: t.jenis === "angka", lunak });
    sebelum = t;
  }
  return kata;
}

