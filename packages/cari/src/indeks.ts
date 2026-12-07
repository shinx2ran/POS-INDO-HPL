// The index and the search (spec 8.5.3). Built once from the device copy of the catalogue and
// rebuilt when the copy changes; searched on every keystroke.
//
// Every query word must match some word of the item (a "soft" unit word right after a number,
// such as "mm" in "9 mm", may stay unmatched). Per query word the best match counts:
//   PERSIS     the item word equals it (a one-letter word: counted as AWALAN);
//   PERSIS_NOL a name number equals it once its leading zeros are dropped ("48" -> "048");
//   AWALAN     the item word starts with it;
//   AWALAN_NOL a name number without its leading zeros starts with it ("4" -> "048");
//   SEBAGIAN   the item word contains it (letter words of 3+ characters only);
//   MIRIP      within the typo limit of jarak.ts (letter words of 4+ characters, same first letter
//              or the first two swapped), or a word without vowels that starts the item word's
//              consonant skeleton ("kng" -> kuning).
// Numbers and sizes match only PERSIS or AWALAN (or their _NOL forms), so "9" never finds "19"; a
// typed number with leading zeros also finds a name number with more or fewer of them ("01" ->
// "001") as PERSIS_NOL.
// A text of letters and digits also matches a name read without spaces ("trk05" -> "TR K05"),
// from a token start: PERSIS when it ends at a token end, AWALAN otherwise (PERSIS_NOL / AWALAN_NOL
// against the name read with its numbers' leading zeros dropped: "trk5" -> "TR K05"); it is used
// when the word-by-word match failed or was weaker. A joined text that runs from one number of the
// name into the next counts only when it ends at a token end, and then as PERSIS_NOL ("tb17128" ->
// "TB 17 128"); one that stops inside the second number is only a guess. When nothing matches at
// all, those guesses come back, or else such a text may differ from a name, code or old name read
// without spaces by one letter edit (never a digit); either way the rows are marked `perkiraan`
// ("tk001as" -> "TK 001 AB").
// Ranking (spec 8.5.3): whole code typed > weakest word's tier > sum of tiers > where the words
// matched (name or code, old name, kategori; synonyms count less) > favourite > recent > use count >
// name starts with a query word > fewer unmatched name words > natural name order > id.

import { batasSuntingan, jarakAwalan, jarakAwalanUjung } from "./jarak.ts";
import {
  SATUAN_UKUR,
  buangNolDesimal,
  kataIndeks,
  kompak,
  kompakBertanda,
  tanpaNolDepan,
  tokenTanpaNol,
  tokenkan,
  ukuranBersatuan,
  type Token,
} from "./normalisasi.ts";
import { pisahQty } from "./qty.ts";
import { SINONIM_BAWAAN, SINONIM_PENDEK } from "./sinonim.ts";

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
  /** Searchable extras ranked like namaLain, e.g. ukuran_lembar and the thickness. */
  readonly teksTambahan?: string;
  /** Items with aktif false are left out of the index. */
  readonly aktif?: boolean;
}

// rev 3.4: Toqoo IDs are no longer searched (decision 140), so there is no "kodeLain" field.
export type Bidang = "nama" | "kode" | "namaLain" | "teksTambahan";
/** Name words looked at by the leading-run tie-break (2 bits of the sort key). */
const AWAL_NAMA = 3;
const BIDANG: readonly Bidang[] = ["nama", "kode", "namaLain", "teksTambahan"];

/**
 * Match tiers, best first. `PERSIS_NOL` and `AWALAN_NOL` are a name number matched only once its
 * leading zeros are dropped: below the same kind of match on the number as written, above the next
 * kind ("tk 1 ab" puts TK 001 AB above TK 101 AB; "list 2" keeps "2CM" above "V02").
 */
export const TINGKAT = { KODE: 7, PERSIS: 6, PERSIS_NOL: 5, AWALAN: 4, AWALAN_NOL: 3, SEBAGIAN: 2, MIRIP: 1 } as const;
export type NamaTingkat = "kode" | "persis" | "awalan" | "sebagian" | "mirip" | "favorit" | "terbaru";
const NAMA_TINGKAT: readonly NamaTingkat[] = ["mirip", "mirip", "sebagian", "awalan", "awalan", "persis", "persis", "kode"];

/** A part of a field to highlight: `[mulai, akhir)` in the original string. */
export interface Sorot {
  readonly bidang: Bidang;
  /** Which entry of namaLain; 0 for the other fields. */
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
  /**
   * A guess: listed only because nothing matched, either a joined text that stops inside the name's
   * next number ("tb1712" -> TB 17 128) or one letter edit away from the name, code or old name
   * read without spaces ("tk001as" -> TK 001 AB). Shown under "Mungkin maksud:"; Enter never adds
   * such a row unless the cashier moved to it (8.5.5).
   */
  readonly perkiraan: boolean;
  /** Parts to draw in bold. Computed when first read, so only drawn rows pay for it. */
  readonly sorot: readonly Sorot[];
  /**
   * The fields other than nama and kode that some query word was found only in (old name,
   * kategori/size text), in field order; the row shows those fields (8.5.5). Lazy like `sorot`.
   */
  readonly bidangLain: readonly Bidang[];
}

export interface HasilPencarian<T> {
  readonly hasil: readonly HasilCari<T>[];
  /** How many items matched before the limit. */
  readonly jumlahCocok: number;
  /**
   * How many matched items match as well as the first row (ranking rules 1-4: code, weakest tier,
   * sum of tiers, where the words matched); the rest of the order is use and name order. The
   * screen shows "N barang cocok – ketik ukuran/finishing" when a code is typed and this is above 1
   * (8.5.5). 0 for an empty query.
   */
  readonly jumlahSetara: number;
  /** Every row is a `perkiraan` guess (nothing matched the text itself). */
  readonly perkiraan: boolean;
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
const F_KODE = 32; // kode: a word matched only here counts at most as SEBAGIAN
const F_NAMA = 64; // a written letter word of nama of 3+ letters that is not a unit: counted by the "unmatched name words" tie-break
const F_NOL = 128; // a number of a name without its leading zeros: PERSIS and AWALAN count as PERSIS_NOL and AWALAN_NOL
const B_NAMA_LAIN = 2;
/** The four ranking rules that say how well an item matches sit above this many bits of the key. */
const KUNCI_BAWAH = 2 ** 38;
/** Shortest text tried as a code typed joined (S1) and as a code with a letter slip (the fallback). */
const KOMPAK_MIN = 3;
const PERKIRAAN_MIN = 4;

/** A text read without spaces, with a mark at every token start and at its end (`kompakBertanda`). */
interface Rapat {
  readonly teks: string;
  readonly tanda: Uint8Array;
}

/** One field of an item read without spaces, for the code rules (nama, kode, each old name). */
interface EntriKompak extends Rapat {
  readonly bidang: Bidang;
  readonly ke: number;
  /** The same with every number's leading zeros dropped ("tk1ab"); null for a code or when no number has them. */
  readonly nol: Rapat | null;
}

/**
 * Where a joined text was found: entry index in the item's EntriKompak list, which form (`nol`: the
 * zero-dropped one) and the span in that form's `teks`.
 */
interface TempatKompak {
  readonly e: number;
  readonly nol: boolean;
  readonly mulai: number;
  readonly akhir: number;
}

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


export class IndeksCari<T extends ItemCari> {
  readonly item: readonly T[];
  /** Distinct normalised words of all items. */
  readonly kosakata: readonly string[];
  private readonly kataId: Map<string, number>;
  private readonly kataAngka: Uint8Array;
  private readonly kerangkaKata: readonly string[];
  private readonly okurAwal: Int32Array;
  private readonly okurKata: Int32Array;
  private readonly okurInfo: Uint8Array;
  /** Per item, the word id of the first token of nama, or -1. */
  private readonly kataPertama: Int32Array;
  /** The first AWAL_NAMA words of each item's name (vocabulary ids, -1 = none), for the leading-run tie-break. */
  private readonly kataAwalNama: Int32Array;
  private readonly kodeKompak: Map<string, number[]>;
  /** Per item: nama, kode and each old name without separators, with token-start marks. */
  private readonly kompakItem: readonly (readonly EntriKompak[])[];
  /**
   * Per first digit 0-9, every number token of every entry as (item, entry, start in `teks`)
   * triples, in item and entry order: the code fallback looks only there.
   */
  private readonly angkaAwal: readonly Int32Array[];
  /**
   * The joined name and old names of every item in one text per form (as written; numbers without
   * leading zeros), entries separated by a newline, with each entry's start and item: one scan finds
   * the few items a joined text can match, instead of a search per item (rev 3.4 review).
   */
  private readonly rapatSemua: readonly { teks: string; mulai: Int32Array; item: Int32Array }[];
  private readonly peringkatNama: Int32Array;
  private readonly posisi: Map<string, number>;
  private readonly sinonim: readonly (readonly string[])[];
  private readonly simpanan = new Map<string, Uint8Array>();

  constructor(items: readonly T[], opsi: OpsiIndeks = {}) {
    this.sinonim = (opsi.sinonim ?? SINONIM_BAWAAN).map((g) => g.map((s) => kompak(s)).filter((s) => s !== ""));
    const id = new Set<string>();
    for (const x of items) {
      // One ItemCari per barangId (8.5.1): a list of selling-unit rows passed by mistake fails here.
      if (id.has(x.id)) throw new RangeError(`duplicate item id ${JSON.stringify(x.id)}: group the rows by barangId (spec 8.5.1)`);
      id.add(x.id);
    }
    const aktif = items.filter((x) => x.aktif !== false);
    if (aktif.length > MAKS_ITEM) throw new RangeError("too many items for the ranking key");
    this.item = aktif;
    const kosakata: string[] = [];
    const kataId = new Map<string, number>();
    const idKata = (w: string): number => {
      let k = kataId.get(w);
      if (k === undefined) {
        k = kosakata.length;
        kosakata.push(w);
        kataId.set(w, k);
      }
      return k;
    };
    const okurAwal = new Int32Array(aktif.length + 1);
    const okurKata: number[] = [];
    const okurInfo: number[] = [];
    const kataPertama = new Int32Array(aktif.length).fill(-1);
    const kataAwalNama = new Int32Array(aktif.length * AWAL_NAMA).fill(-1);
    const kodeKompak = new Map<string, number[]>();
    const kompakItem: EntriKompak[][] = [];
    const posisi = new Map<string, number>();
    const angkaAwal: number[][] = Array.from({ length: 10 }, () => []);
    const tambahKode = (k: string, i: number): void => {
      if (k === "") return;
      const ada = kodeKompak.get(k);
      if (ada === undefined) kodeKompak.set(k, [i]);
      else if (ada[ada.length - 1] !== i) ada.push(i);
    };
    for (let i = 0; i < aktif.length; i++) {
      const x = aktif[i]!;
      posisi.set(x.id, i);
      okurAwal[i] = okurKata.length;
      const sudah = new Set<number>();
      let nNama = 0;
      const entri: EntriKompak[] = [];
      kompakItem.push(entri);
      const tambah = (w: string, info: number): number => {
        const k = idKata(w);
        const kunci = k * 256 + info;
        if (!sudah.has(kunci)) {
          sudah.add(kunci);
          okurKata.push(k);
          okurInfo.push(info);
        }
        return k;
      };
      BIDANG.forEach((b, bi) => {
        const primer = b === "nama" || b === "kode" ? F_PRIMER : 0;
        const kode = b === "kode";
        const kodeF = kode ? F_KODE : 0;
        teksBidang(x, b).forEach((teks, ke) => {
          const tokens = tokenkan(teks);
          kataIndeks(tokens, kode).forEach((kata, k) => {
            const [w, ...alias] = kata;
            if (w === undefined) return; // the lone "x" of "20cm x 4m"
            const hitung = b === "nama" && tokens[k]!.jenis === "kata" && w.length >= 3 && !SATUAN_UKUR.has(w) ? F_NAMA : 0;
            const kw = tambah(w, bi | primer | kodeF | hitung);
            if (b === "nama" && kataPertama[i] === -1) kataPertama[i] = kw;
            if (b === "nama" && nNama < AWAL_NAMA) kataAwalNama[i * AWAL_NAMA + nNama++] = kw;
            // Every zero-dropped form of a name number ranks as _NOL, the measurement alias of
            // aliasAngka included ("TK 014 G": the G reads as grams; "14" must not rank it first).
            const nol = kode || tokens[k]!.jenis !== "angka" ? null : tanpaNolDepan(w);
            for (const a of alias) tambah(a, bi | primer | kodeF | F_ALIAS | (a === nol ? F_NOL : 0));
            if (nol !== null && !alias.includes(nol)) tambah(nol, bi | primer | F_ALIAS | F_NOL);
          });
          if (kode) tambahKode(kompak(teks), i);
          if (b !== "teksTambahan" && tokens.length > 0) {
            const tn = kode ? null : tokenTanpaNol(tokens);
            // Every number token's start, by its first digit, for the code fallback.
            let o = 0;
            for (const t of tokens) {
              if (t.jenis === "angka") {
                const d = t.teks.charCodeAt(0) - 48;
                if (d >= 0 && d <= 9) angkaAwal[d]!.push(i, entri.length, o);
              }
              o += t.teks.length;
            }
            entri.push({ bidang: b, ke, ...kompakBertanda(tokens), nol: tn === null ? null : kompakBertanda(tn) });
          }
        });
      });
    }
    okurAwal[aktif.length] = okurKata.length;
    this.kosakata = kosakata;
    this.kataId = kataId;
    this.kataAngka = new Uint8Array(kosakata.length);
    for (let w = 0; w < kosakata.length; w++) {
      const c = kosakata[w]!.charCodeAt(0);
      this.kataAngka[w] = c >= 48 && c <= 57 ? 1 : 0;
    }
    this.kerangkaKata = kosakata.map((w) => kerangka(w));
    this.okurAwal = okurAwal;
    this.okurKata = Int32Array.from(okurKata);
    this.okurInfo = Uint8Array.from(okurInfo);
    this.kataPertama = kataPertama;
    this.kataAwalNama = kataAwalNama;
    this.kodeKompak = kodeKompak;
    this.kompakItem = kompakItem;
    this.angkaAwal = angkaAwal.map((a) => Int32Array.from(a));
    this.rapatSemua = [false, true].map((nol) => {
      const bagian: string[] = [];
      const mulai: number[] = [];
      const item: number[] = [];
      let o = 0;
      kompakItem.forEach((entri, i) => {
        for (const x of entri) {
          const r = nol ? x.nol : x;
          if (x.bidang === "kode" || r === null) continue;
          bagian.push(r.teks);
          mulai.push(o);
          item.push(i);
          o += r.teks.length + 1;
        }
      });
      return { teks: bagian.join("\n"), mulai: Int32Array.from(mulai), item: Int32Array.from(item) };
    });
    this.posisi = posisi;
    // Name order for the last tie-breaks: natural order of the normalised name (numbers by value,
    // "1,5 mm" < "6 mm" < "12 mm"), then the code without separators, then the id, so the order never
    // depends on the order of the input list.
    const urut = aktif.map((x, i) => ({ i, n: kunciNama(x.nama), k: kompak(x.kode), id: x.id }));
    urut.sort((a, b) => banding(a.n, b.n) || banding(a.k, b.k) || banding(a.id, b.id));
    this.peringkatNama = new Int32Array(aktif.length);
    urut.forEach((u, r) => (this.peringkatNama[u.i] = r));
  }

  /** Index of an item by barang id, or -1. */
  indeksDari(id: string): number {
    return this.posisi.get(id) ?? -1;
  }

  /**
   * For one query word, the match of every vocabulary word: `tier * 2 + langsung`, where
   * `langsung` is 1 unless the match came through a synonym; 0 = no match. Cached per word.
   */
  tingkatKata(q: KataKueri): Uint8Array {
    const kunci = (q.angka ? "#" : "a") + q.teks;
    const ada = this.simpanan.get(kunci);
    if (ada !== undefined) return ada;
    const V = this.kosakata.length;
    const hasil = new Uint8Array(V);
    const t = q.teks;
    const k = q.angka ? 0 : batasSuntingan(t.length);
    const persis = !q.angka && t.length === 1 ? TINGKAT.AWALAN : TINGKAT.PERSIS;
    const tanpaVokal = !q.angka && t.length >= 2 && !/[aiueo]/.test(t);
    // "08" also means 0,8 (the cashier's short form of a thickness).
    const nolKoma = q.angka && /^0\d$/.test(t) ? `0.${t[1]}` : null;
    // A typed number with leading zeros also finds a name number with other leading zeros, once both
    // drop them ("01" ~ "001"), as PERSIS_NOL; never a number written without zeros, and never as a
    // prefix ("007" does not find "071": the zeros say the number is complete).
    const nolQ = q.angka ? tanpaNolDepan(t) : null;
    const t0 = t.charCodeAt(0);
    const t1 = t.length > 1 ? t.charCodeAt(1) : -1;
    // A typo keeps the first letter; the one exception is the first two letters swapped
    // ("lpywood"), which uses one of the allowed edits.
    const tukar = k > 0 && t.length >= 2 && t1 !== t0 ? t[1]! + t[0]! + t.slice(2) : null;
    for (let w = 0; w < V; w++) {
      const kata = this.kosakata[w]!;
      if (kata === t) hasil[w] = persis * 2 + 1;
      else if (kata.startsWith(t)) hasil[w] = TINGKAT.AWALAN * 2 + 1;
      else if (nolKoma !== null && kata.startsWith(nolKoma)) hasil[w] = (kata === nolKoma ? TINGKAT.PERSIS : TINGKAT.AWALAN) * 2 + 1;
      else if (nolQ !== null && this.kataAngka[w] === 1 && tanpaNolDepan(kata) === nolQ) hasil[w] = TINGKAT.PERSIS_NOL * 2 + 1;
      else if (q.angka || this.kataAngka[w] === 1) continue;
      else if (t.length >= 3 && kata.includes(t)) hasil[w] = TINGKAT.SEBAGIAN * 2 + 1;
      else if (k > 0 && kata.charCodeAt(0) === t0 && jarakAwalan(t, kata, k) <= k) hasil[w] = TINGKAT.MIRIP * 2 + 1;
      else if (k > 0 && tukar !== null && kata.charCodeAt(0) === t1 && jarakAwalan(tukar, kata, k - 1) <= k - 1) hasil[w] = TINGKAT.MIRIP * 2 + 1;
      else if (tanpaVokal && kata.charCodeAt(0) === t0 && this.kerangkaKata[w]!.startsWith(t)) hasil[w] = TINGKAT.MIRIP * 2 + 1;
    }
    if (!q.angka && t.length >= 3) {
      for (const grup of this.sinonim) {
        // What the typed word is to the group: a member (PERSIS), the start of one (AWALAN), or, from
        // 5 letters, a typo of one with the same first letter and a length within 1 (MIRIP).
        let pemicu = 0;
        for (const m of grup) {
          if (m === t) pemicu = TINGKAT.PERSIS;
          else if (pemicu < TINGKAT.AWALAN && m.startsWith(t)) pemicu = TINGKAT.AWALAN;
          else if (pemicu === 0 && t.length >= 5 && m.charCodeAt(0) === t0 && Math.abs(m.length - t.length) <= 1 && jarakAwalan(t, m, k) <= k) pemicu = TINGKAT.MIRIP;
        }
        if (pemicu === 0) continue;
        for (const lain of grup) {
          if (lain === t) continue;
          // A short member finds only an equal word: "multi" must not find "multifungsi".
          const pendek = lain.length <= SINONIM_PENDEK;
          for (let w = 0; w < V; w++) {
            const kata = this.kosakata[w]!;
            let v = 0;
            if (kata === lain) v = pemicu * 2;
            else if (!pendek && kata.startsWith(lain)) v = Math.min(pemicu, TINGKAT.AWALAN) * 2;
            if (v > hasil[w]!) hasil[w] = v;
          }
        }
      }
    }
    if (this.simpanan.size >= 256) this.simpanan.clear();
    this.simpanan.set(kunci, hasil);
    return hasil;
  }

  /** The search. Pure apart from the per-word cache. */
  cari(teksMasuk: string, opsi: OpsiCari = {}): HasilPencarian<T> {
    const { qty, teks } = pisahQty(teksMasuk);
    const b = opsi.batas;
    const batas = typeof b === "number" && !Number.isNaN(b) ? Math.max(0, Math.floor(b)) : BATAS_BAWAAN;
    const tokoBoleh = opsi.toko === undefined ? null : new Set(opsi.toko);
    const lolosToko = (i: number): boolean => tokoBoleh === null || tokoBoleh.has(this.item[i]!.tokoId ?? "");
    const fav = new Set<number>();
    const baru = new Set<number>();
    for (const id of opsi.favorit ?? []) {
      const i = this.indeksDari(id);
      if (i >= 0) fav.add(i);
    }
    for (const id of opsi.terbaru ?? []) {
      const i = this.indeksDari(id);
      if (i >= 0) baru.add(i);
    }
    const kata = kataKueri(teks);
    if (kata.length === 0) return this.daftarKosong(opsi, fav, baru, lolosToko, batas, qty);

    const tabel = kata.map((q) => this.tingkatKata(q));
    const kq = kompak(teks);
    // A text of letters and digits may be a code typed joined ("trk05", "tb17128"); a lone "x"
    // (a size being typed) is not a letter here.
    const tokenQ = tokenkan(teks);
    const kodeKetik = tokenQ.some((t) => t.jenis === "angka") && tokenQ.some((t) => t.jenis === "kata" && t.teks !== "x");
    const pakaiKompak = kodeKetik && kq.length >= KOMPAK_MIN;
    // The same with every typed number's leading zeros dropped ("tk01ab" -> "tk1ab").
    // The ends of the numbers that lost zeros must be the ends of the name's numbers: "tk001" is a
    // complete number and does not find "TK 016".
    let kqNol = "";
    const nolUjung: number[] = [];
    for (const t of tokenQ) {
      const tn = t.jenis === "angka" ? tanpaNolDepan(t.teks) : null;
      kqNol += tn ?? t.teks;
      if (tn !== null) nolUjung.push(kqNol.length);
    }
    /** Items found only by a joined text that stops inside a name's second number: guesses. */
    const tebakan: number[] = [];
    const kodeCocok = new Set(this.kodeKompak.get(kq) ?? []);
    const n = this.item.length;
    // Items whose joined name or old name holds the typed text somewhere: the only ones worth the
    // per-item joined match below.
    const adaRapat = pakaiKompak ? this.itemRapat(kq, kqNol) : null;
    const kunciCalon = new Float64Array(n);
    const idxCalon = new Int32Array(n);
    const tierItem = new Uint8Array(n);
    const tempat = new Map<number, TempatKompak>();
    let jumlah = 0;
    const m = kata.length;
    for (let i = 0; i < n; i++) {
      if (!lolosToko(i)) continue;
      const a = this.okurAwal[i]!;
      const b = this.okurAwal[i + 1]!;
      let minT = 9;
      let sumT = 0;
      let sumber = 0;
      let gagal = false;
      for (let j = 0; j < m; j++) {
        const tb = tabel[j]!;
        let terbaik = 0;
        for (let o = a; o < b; o++) {
          const v = tb[this.okurKata[o]!]!;
          if (v === 0) continue;
          const nilai = nilaiOkur(v, this.okurInfo[o]!);
          if (nilai > terbaik) terbaik = nilai;
        }
        if (terbaik === 0) {
          if (kata[j]!.lunak) continue;
          gagal = true;
          break;
        }
        const tier = terbaik >> 2;
        if (!kata[j]!.lunak && tier < minT) minT = tier;
        sumT += tier;
        sumber += terbaik & 3;
      }
      const kataCocok = !gagal && minT !== 9;
      // A code typed joined, when the words alone failed or matched less well.
      let kompakIni: TempatKompak | null = null;
      if (adaRapat !== null && adaRapat[i] === 1 && (!kataCocok || minT < TINGKAT.PERSIS)) {
        const { cocok: k, tebak } = this.cariKompak(i, kq, kqNol, nolUjung);
        if (k !== null && (!kataCocok || k.tier > minT)) {
          kompakIni = k;
          minT = k.tier;
          sumT = k.tier * m;
          sumber = (this.kompakItem[i]![k.e]!.bidang === "nama" ? 2 : 1) * m;
          tempat.set(i, k);
        } else if (!kataCocok && k === null && tebak !== null) {
          tebakan.push(i);
          tempat.set(i, tebak);
        }
      }
      if (!kataCocok && kompakIni === null) continue;
      // Name words no query word matched: fewer means a closer name. Numbers, units and words of
      // one or two letters (vendor codes such as "TH", "AA") are not counted.
      let sisa = 0;
      for (let o = a; o < b; o++) {
        if ((this.okurInfo[o]! & F_NAMA) === 0) continue;
        let kena = false;
        for (let j = 0; j < m && !kena; j++) kena = tabel[j]![this.okurKata[o]!]! !== 0;
        if (!kena) sisa++;
      }
      const pertama = this.kataPertama[i]!;
      let awal = 0;
      for (let j = 0; j < m && awal === 0 && pertama >= 0; j++) if (tabel[j]![pertama]! !== 0) awal = 1;
      // How many words at the start of the name the query covers, without a gap: "putih hpl" covers
      // 2 of "HPL Putih Doff" but 1 of "HPL Postforming Putih", so the first is the closer name.
      let lari = 0;
      for (let r = 0; r < AWAL_NAMA; r++) {
        const w = this.kataAwalNama[i * AWAL_NAMA + r]!;
        if (w < 0) break;
        let kena = false;
        for (let j = 0; j < m && !kena; j++) kena = tabel[j]![w]! !== 0;
        if (!kena) break;
        lari++;
      }
      if (kompakIni !== null && kompakIni.mulai === 0 && this.kompakItem[i]![kompakIni.e]!.bidang === "nama") {
        // The joined text starts the name: it covers the tokens up to where it ends.
        awal = 1;
        const tanda = bentuk(this.kompakItem[i]![kompakIni.e]!, kompakIni.nol).tanda;
        let tutup = 0;
        for (let p = 1; p <= kompakIni.akhir; p++) if (tanda[p] === 1) tutup++;
        lari = Math.max(lari, Math.min(AWAL_NAMA, tutup));
      }
      kunciCalon[jumlah] = this.kunci(i, kodeCocok.has(i) ? 1 : 0, minT, sumT, sumber, fav, baru, opsi.frekuensi, awal, sisa, lari);
      idxCalon[jumlah] = i;
      tierItem[i] = minT;
      jumlah++;
    }
    let perkiraan = false;
    if (jumlah === 0 && tebakan.length > 0) {
      // Nothing matched, but a joined text ran on into a name's next number ("tb1712" -> TB 17 128):
      // listed as guesses, never added by Enter on its own (8.5.5).
      for (const i of tebakan) {
        const sumber = (this.kompakItem[i]![tempat.get(i)!.e]!.bidang === "namaLain" ? 1 : 2) * m;
        kunciCalon[jumlah] = this.kunci(i, 0, TINGKAT.MIRIP, TINGKAT.MIRIP * m, sumber, fav, baru, opsi.frekuensi, 0, 0, 0);
        idxCalon[jumlah] = i;
        tierItem[i] = TINGKAT.MIRIP;
        jumlah++;
      }
      perkiraan = true;
    } else if (jumlah === 0 && kodeKetik && kq.length >= PERKIRAAN_MIN) {
      // The first run of typed digits, and where it starts.
      const d0 = kq.search(/\d/);
      let d1 = d0;
      while (d1 < kq.length && kq.charCodeAt(d1) >= 48 && kq.charCodeAt(d1) <= 57) d1++;
      const angka = kq.slice(d0, d1);
      // Nothing matched: a code with one letter slipped (never a digit).
      for (const [i, k] of this.cariPerkiraan(kq, d0, angka, lolosToko)) {
        const sumber = (this.kompakItem[i]![k.e]!.bidang === "namaLain" ? 1 : 2) * m;
        kunciCalon[jumlah] = this.kunci(i, 0, TINGKAT.MIRIP, TINGKAT.MIRIP * m, sumber, fav, baru, opsi.frekuensi, 0, 0, 0);
        idxCalon[jumlah] = i;
        tierItem[i] = TINGKAT.MIRIP;
        tempat.set(i, k);
        jumlah++;
      }
      perkiraan = jumlah > 0;
    }
    let teratas = -1;
    let setara = 0;
    for (let p = 0; p < jumlah; p++) {
      const kuat = Math.floor(kunciCalon[p]! / KUNCI_BAWAH);
      if (kuat > teratas) {
        teratas = kuat;
        setara = 1;
      } else if (kuat === teratas) setara++;
    }
    const pilih = ambilTeratas(kunciCalon, idxCalon, jumlah, batas);
    const hasil = pilih.map((i) =>
      this.baris(i, kodeCocok.has(i) ? "kode" : NAMA_TINGKAT[tierItem[i]!]!, fav, baru, kata, tabel, perkiraan, tempat.get(i) ?? null),
    );
    return { hasil, jumlahCocok: jumlah, jumlahSetara: setara, perkiraan, kata: kata.map((q) => q.teks), qty };
  }

  /**
   * The ranking key: 1 + 3 + 6 + 5 + 2 + 12 + 1 + 4 + 2 + 17 = 53 bits, exact in a double. The
   * first four parts (code, weakest tier, sum, source) say how well the item matches; `jumlahSetara`
   * counts the items equal to the best in them.
   */
  private kunci(
    i: number,
    kode: number,
    minT: number,
    sumT: number,
    sumber: number,
    fav: Set<number>,
    baru: Set<number>,
    frekuensi: Readonly<Record<string, number>> | undefined,
    awal: number,
    sisa: number,
    lari: number,
  ): number {
    const pin = fav.has(i) ? 2 : baru.has(i) ? 1 : 0;
    const f = bacaFrekuensi(frekuensi, this.item[i]!.id);
    let k = kode;
    k = k * 8 + minT;
    k = k * 64 + Math.min(63, sumT);
    k = k * 32 + Math.min(31, sumber);
    k = k * 4 + pin;
    k = k * 4_096 + f;
    k = k * 2 + awal;
    k = k * 16 + (15 - Math.min(15, sisa));
    k = k * 4 + lari;
    k = k * 131_072 + (MAKS_ITEM - this.peringkatNama[i]!);
    return k;
  }

  /** Marks the items whose joined name or old name (as written, or without zeros) contains `kq` (`kqNol`). */
  private itemRapat(kq: string, kqNol: string): Uint8Array {
    const ada = new Uint8Array(this.item.length);
    for (let f = 0; f < 2; f++) {
      const { teks, mulai, item } = this.rapatSemua[f]!;
      const q = f === 0 ? kq : kqNol;
      for (let p = teks.indexOf(q); p >= 0; p = teks.indexOf(q, p + 1)) {
        // The entry holding p: the last start at or before it (a query has no newline, so it never
        // runs into the next entry).
        let lo = 0;
        let hi = mulai.length - 1;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (mulai[mid]! <= p) lo = mid;
          else hi = mid - 1;
        }
        ada[item[lo]!] = 1;
      }
    }
    return ada;
  }

  /**
   * A text typed joined ("trk05") in the name or an old name read without spaces ("trk05polos"),
   * starting at a token start: PERSIS when it ends at a token end, else AWALAN; against the form with
   * the numbers' leading zeros dropped (the typed text's too: "tk01ab" -> "tk1ab", where a typed
   * number that lost zeros must end where a name number ends), PERSIS_NOL and AWALAN_NOL. A text that runs from one number of the name into the next (a digit on both sides of
   * a token start: "tb17128" over "tb" "17" "128") is at most PERSIS_NOL, and only when it ends at a
   * token end; stopping inside that number it is only `tebak`, a guess listed when nothing matched.
   * The best place wins (name before old name, then the first). Codes are left out: a whole code
   * typed is rule 1, and a word found only in a code counts at most as SEBAGIAN.
   */
  private cariKompak(i: number, kq: string, kqNol: string, nolUjung: readonly number[]): { cocok: (TempatKompak & { tier: number }) | null; tebak: TempatKompak | null } {
    let cocok: (TempatKompak & { tier: number }) | null = null;
    let tebak: TempatKompak | null = null;
    let tierCocok = 0;
    const entri = this.kompakItem[i]!;
    for (let e = 0; e < entri.length && tierCocok !== TINGKAT.PERSIS; e++) {
      const x = entri[e]!;
      if (x.bidang === "kode") continue;
      for (let f = 0; f < 2; f++) {
        const nol = f === 1;
        const r = nol ? x.nol : x;
        if (r === null || tierCocok === TINGKAT.PERSIS) continue;
        const q = nol ? kqNol : kq;
        for (let p = r.teks.indexOf(q); p >= 0; p = r.teks.indexOf(q, p + 1)) {
          if (r.tanda[p] !== 1 || (nol && !nolUjung.every((u) => r.tanda[p + u] === 1))) continue;
          const akhir = p + q.length;
          const ujung = r.tanda[akhir] === 1;
          const silang = lintasAngka(r, p, akhir);
          if (silang && !ujung) {
            tebak ??= { e, nol, mulai: p, akhir };
            continue;
          }
          const tier: number = silang || nol ? (ujung ? TINGKAT.PERSIS_NOL : TINGKAT.AWALAN_NOL) : ujung ? TINGKAT.PERSIS : TINGKAT.AWALAN;
          if (tier > tierCocok) {
            cocok = { e, nol, mulai: p, akhir, tier };
            tierCocok = tier;
          }
          if (tier === TINGKAT.PERSIS) break;
        }
      }
    }
    return { cocok, tebak };
  }

  /**
   * The fallback when nothing matched: from a token start of the name, the code or an old name read
   * without spaces, a prefix within one edit of the typed text, where the edit only touches letters
   * (jarakAwalan with `hurufSaja`). Digits are never edited, so the first run of the typed digits
   * (`angka`, from `d0`) must stand at the start of a number token of the field, the token start
   * tried must lie within one place of `d0` before it, and the letters typed before the digits must
   * be within one edit of the field's letters there; those checks skip almost every place before the
   * distance is worked out. Per item the first place found counts (name, code, old names; then the
   * first place). The span ends where the best prefix ends ("ttrk05" bolds "TR K05").
   */
  private cariPerkiraan(kq: string, d0: number, angka: string, lolosToko: (i: number) => boolean): Map<number, TempatKompak> {
    const hasil = new Map<number, TempatKompak>();
    const ember = this.angkaAwal[angka.charCodeAt(0) - 48]!;
    let dapat = -1;
    for (let k = 0; k < ember.length; k += 3) {
      const i = ember[k]!;
      if (i === dapat || !lolosToko(i)) continue;
      const e = ember[k + 1]!;
      const o = ember[k + 2]!;
      const x = this.kompakItem[i]![e]!;
      if (!x.teks.startsWith(angka, o)) continue;
      for (let p = Math.max(0, o - d0 - 1); p <= o - d0 + 1 && p < x.teks.length; p++) {
        if (x.tanda[p] !== 1 || !satuSuntingan(kq, d0, x.teks, p, o - p)) continue;
        const { jarak, ujung } = jarakAwalanUjung(kq, x.teks, 1, p, true, (j) => x.tanda[p + j] === 1);
        if (jarak > 1) continue;
        hasil.set(i, { e, nol: false, mulai: p, akhir: p + ujung });
        dapat = i;
        break;
      }
    }
    return hasil;
  }

  /** One result row; `sorot` and `bidangLain` are worked out when first read. */
  private baris(
    i: number,
    tingkat: NamaTingkat,
    fav: Set<number>,
    baru: Set<number>,
    kata: readonly KataKueri[],
    tabel: readonly Uint8Array[],
    perkiraan: boolean,
    tempat: TempatKompak | null,
  ): HasilCari<T> {
    let memo: { bagian: Sorot[]; lain: Bidang[] } | undefined;
    const hitung = (): { bagian: Sorot[]; lain: Bidang[] } =>
      (memo ??= tempat === null ? this.sorotItem(i, kata, tabel) : this.sorotKompak(i, tempat));
    return {
      item: this.item[i]!,
      tingkat,
      favorit: fav.has(i),
      terbaru: baru.has(i),
      perkiraan,
      get sorot(): readonly Sorot[] {
        return hitung().bagian;
      },
      get bidangLain(): readonly Bidang[] {
        return hitung().lain;
      },
    };
  }

  private daftarKosong(
    opsi: OpsiCari,
    fav: Set<number>,
    baru: Set<number>,
    lolosToko: (i: number) => boolean,
    batas: number,
    qty: string | null,
  ): HasilPencarian<T> {
    const urutan: { i: number; tingkat: NamaTingkat }[] = [];
    const sudah = new Set<number>();
    for (const id of opsi.favorit ?? []) {
      const i = this.indeksDari(id);
      if (i >= 0 && !sudah.has(i) && lolosToko(i)) {
        sudah.add(i);
        urutan.push({ i, tingkat: "favorit" });
      }
    }
    for (const id of opsi.terbaru ?? []) {
      const i = this.indeksDari(id);
      if (i >= 0 && !sudah.has(i) && lolosToko(i)) {
        sudah.add(i);
        urutan.push({ i, tingkat: "terbaru" });
      }
    }
    return {
      hasil: urutan.slice(0, batas).map(({ i, tingkat }) => ({
        item: this.item[i]!,
        tingkat,
        favorit: fav.has(i),
        terbaru: baru.has(i),
        perkiraan: false,
        sorot: [],
        bidangLain: [],
      })),
      jumlahCocok: urutan.length,
      jumlahSetara: 0,
      perkiraan: false,
      kata: [],
      qty,
    };
  }

  /**
   * Highlights for a row found as a joined text (or the fallback): the span of the joined field,
   * mapped back to the tokens it covers ("trk05" bolds "TR K05" of "TR K05 Polos").
   */
  private sorotKompak(i: number, t: TempatKompak): { bagian: Sorot[]; lain: Bidang[] } {
    const x = this.item[i]!;
    const entri = this.kompakItem[i]![t.e]!;
    const tokens = tokenkan(teksBidang(x, entri.bidang)[entri.ke]!);
    // In the zero-dropped form a number is shorter; a span from its start bolds its zeros too.
    const bentukT = t.nol ? (tokenTanpaNol(tokens) ?? tokens) : tokens;
    const bagian: Sorot[] = [];
    let o = 0;
    bentukT.forEach((tk, k) => {
      const dari = Math.max(t.mulai, o);
      const sampai = Math.min(t.akhir, o + tk.teks.length);
      const mulai = dari === o ? tokens[k]!.mulai : tk.asal[dari - o]!;
      if (dari < sampai) bagian.push({ bidang: entri.bidang, ke: entri.ke, mulai, akhir: tk.asal[sampai - o - 1]! + 1 });
      o += tk.teks.length;
    });
    return { bagian: gabungSorot(bagian), lain: entri.bidang === "namaLain" ? ["namaLain"] : [] };
  }

  /**
   * Highlights for one result: every item word that gives a query word its best tier. A size written
   * with units ("20cm x 4m") matched through its plain alias ("20x4") is highlighted whole. Also the
   * fields outside nama and kode that some query word matched only in.
   */
  private sorotItem(i: number, kata: readonly KataKueri[], tabel: readonly Uint8Array[]): { bagian: Sorot[]; lain: Bidang[] } {
    const x = this.item[i]!;
    const bagian: Sorot[] = [];
    const lain = new Set<Bidang>();
    // Every indexed token of every field, once.
    // `nol` is the index in ids of the number without its leading zeros (F_NOL), or -1.
    const semua: { bidang: Bidang; ke: number; t: Token; ids: number[]; kata: string[]; ujung: number | null; nol: number }[] = [];
    for (const b of BIDANG) {
      const kode = b === "kode";
      teksBidang(x, b).forEach((teks, ke) => {
        const tokens = tokenkan(teks);
        // ids[0] is the written word; the rest are its aliases (all are in the vocabulary).
        kataIndeks(tokens, kode).forEach((kataT, k) => {
          if (kataT.length === 0) return;
          const u = ukuranBersatuan(tokens, k);
          const kata = [...kataT];
          const tn = kode || tokens[k]!.jenis !== "angka" ? null : tanpaNolDepan(kataT[0]!);
          // As in the index: the zero-dropped form is _NOL whether it is an alias already or not.
          const nol = tn === null ? -1 : kataT.includes(tn) ? kataT.indexOf(tn) : kata.push(tn) - 1;
          semua.push({ bidang: b, ke, t: tokens[k]!, ids: kata.map((w) => this.kataId.get(w)!), kata, ujung: u === null ? null : tokens[u.akhir]!.akhir, nol });
        });
      });
    }
    const utama = (b: Bidang): boolean => b === "nama" || b === "kode";
    for (let j = 0; j < kata.length; j++) {
      const q = kata[j]!;
      const tb = tabel[j]!;
      const tier = (s: { bidang: Bidang; nol: number }, v: number, k: number): number =>
        v === 0 ? 0 : nilaiOkur(v, (s.bidang === "kode" ? F_KODE : 0) | (k === s.nol ? F_NOL : 0)) >> 2;
      let terbaik = 0;
      let diUtama = false;
      for (const s of semua)
        for (let k = 0; k < s.ids.length; k++) {
          const v = tb[s.ids[k]!]!;
          if (v === 0) continue;
          if (utama(s.bidang)) diUtama = true;
          terbaik = Math.max(terbaik, tier(s, v, k));
        }
      if (terbaik === 0) continue;
      for (const s of semua) {
        let cocok = false;
        let tulisan = false;
        let ukuranPenuh = false;
        for (let k = 0; k < s.ids.length; k++) {
          const v = tb[s.ids[k]!]!;
          if (v !== 0 && tier(s, v, k) === terbaik) {
            cocok = true;
            if (k === 0 && (v & 1) === 1) tulisan = true;
            if (k > 0 && s.ujung !== null && s.kata[k]!.includes("x")) ukuranPenuh = true;
          }
        }
        if (!cocok) continue;
        if (!diUtama) lain.add(s.bidang);
        const t = s.t;
        let mulai = t.mulai;
        let akhir = t.akhir;
        if (tulisan && terbaik === TINGKAT.AWALAN && t.teks.startsWith(q.teks)) {
          akhir = t.asal[q.teks.length - 1]! + 1;
        } else if (tulisan && terbaik === TINGKAT.SEBAGIAN) {
          const p = t.teks.indexOf(q.teks);
          if (p >= 0) {
            mulai = t.asal[p]!;
            akhir = t.asal[p + q.teks.length - 1]! + 1;
          }
        } else if (!tulisan && ukuranPenuh) akhir = s.ujung!;
        bagian.push({ bidang: s.bidang, ke: s.ke, mulai, akhir });
      }
    }
    return { bagian: gabungSorot(bagian), lain: BIDANG.filter((b) => lain.has(b)) };
  }
}

/**
 * An occurrence's value for one query word: `tier * 4 + sumber`, where `sumber` is 2 for a direct
 * match in nama or kode, 1 for a synonym match there or a direct match in an old name, and 0 for a
 * match only in teksTambahan (kategori, sizes) or a synonym outside nama and kode. A number found
 * only without its leading zeros drops from PERSIS to PERSIS_NOL and from AWALAN to AWALAN_NOL.
 */
function nilaiOkur(v: number, info: number): number {
  let tier = v >> 1;
  if ((info & F_KODE) !== 0 && tier > TINGKAT.SEBAGIAN) tier = TINGKAT.SEBAGIAN;
  if ((info & F_NOL) !== 0) tier = tier === TINGKAT.PERSIS ? TINGKAT.PERSIS_NOL : tier === TINGKAT.AWALAN ? TINGKAT.AWALAN_NOL : tier;
  const langsung = (v & 1) === 1;
  const bi = info & 7;
  const sumber = (info & F_PRIMER) !== 0 ? (langsung ? 2 : 1) : langsung && bi === B_NAMA_LAIN ? 1 : 0;
  return tier * 4 + sumber;
}

/** The literal form of an entry, or its zero-dropped form. */
function bentuk(x: EntriKompak, nol: boolean): Rapat {
  return nol && x.nol !== null ? x.nol : x;
}

function digitDi(s: string, p: number): boolean {
  const c = s.charCodeAt(p);
  return c >= 48 && c <= 57;
}

/** Whether `[mulai, akhir)` of a joined text crosses a token start with a digit on both sides (one number into the next). */
function lintasAngka(r: Rapat, mulai: number, akhir: number): boolean {
  for (let b = mulai + 1; b < akhir; b++) if (r.tanda[b] === 1 && digitDi(r.teks, b - 1) && digitDi(r.teks, b)) return true;
  return false;
}

/**
 * Whether the letters `a[0, la)` are within one edit (OSA) of `b[b0, b0 + lb)`, which may hold no
 * digit (a digit is never edited). The cheap check before the fallback's full distance.
 */
function satuSuntingan(a: string, la: number, b: string, b0: number, lb: number): boolean {
  if (la - lb > 1 || lb - la > 1) return false;
  for (let k = 0; k < lb; k++) if (digitDi(b, b0 + k)) return false;
  let i = 0;
  while (i < la && i < lb && a.charCodeAt(i) === b.charCodeAt(b0 + i)) i++;
  if (i === la && i === lb) return true;
  if (la === lb)
    return (
      samaPotong(a, i + 1, b, b0 + i + 1, la - i - 1) ||
      (i + 1 < la && a.charCodeAt(i) === b.charCodeAt(b0 + i + 1) && a.charCodeAt(i + 1) === b.charCodeAt(b0 + i) && samaPotong(a, i + 2, b, b0 + i + 2, la - i - 2))
    );
  return la > lb ? samaPotong(a, i + 1, b, b0 + i, la - i - 1) : samaPotong(a, i, b, b0 + i + 1, lb - i - 1);
}

/** Whether `a[ai, ai + n)` equals `b[bi, bi + n)`. */
function samaPotong(a: string, ai: number, b: string, bi: number, n: number): boolean {
  for (let k = 0; k < n; k++) if (a.charCodeAt(ai + k) !== b.charCodeAt(bi + k)) return false;
  return true;
}

/** A use count from the caller's object: own keys only, finite numbers only, else 0. */
function bacaFrekuensi(f: Readonly<Record<string, number>> | undefined, id: string): number {
  if (f === undefined || !Object.hasOwn(f, id)) return 0;
  const v: unknown = f[id];
  return typeof v === "number" && Number.isFinite(v) ? Math.min(MAKS_FREKUENSI, Math.max(0, Math.floor(v))) : 0;
}

/** The name's sort key: normalised, with the whole part of every number zero-padded. */
function kunciNama(nama: string): string {
  return tokenkan(nama)
    .map((t) => (t.jenis === "angka" ? t.teks.replace(/\d+(?:\.\d+)?/g, (d) => d.replace(/^\d+/, (a) => a.padStart(12, "0"))) : t.teks))
    .join(" ");
}

function banding(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function teksBidang(x: ItemCari, b: Bidang): readonly string[] {
  switch (b) {
    case "nama":
      return [x.nama];
    case "kode":
      return [x.kode];
    case "namaLain":
      return x.namaLain ?? [];
    case "teksTambahan":
      return x.teksTambahan === undefined ? [] : [x.teksTambahan];
  }
}

/** Merges overlapping highlights of the same field entry, sorted by position. */
function gabungSorot(s: Sorot[]): Sorot[] {
  const urut = [...s].sort((a, b) =>
    a.bidang !== b.bidang ? BIDANG.indexOf(a.bidang) - BIDANG.indexOf(b.bidang) : a.ke - b.ke || a.mulai - b.mulai || a.akhir - b.akhir,
  );
  const hasil: Sorot[] = [];
  for (const x of urut) {
    const akhir = hasil[hasil.length - 1];
    if (akhir !== undefined && akhir.bidang === x.bidang && akhir.ke === x.ke && x.mulai <= akhir.akhir) {
      if (x.akhir > akhir.akhir) hasil[hasil.length - 1] = { ...akhir, akhir: x.akhir };
    } else hasil.push(x);
  }
  return hasil;
}

/**
 * Indices of the `batas` largest keys, largest first. Keys are distinct (the name rank is in them).
 * Up to 64 rows: one pass keeping the best in a small sorted array; above that, or when every
 * match fits, a full sort (the small array would cost items x limit).
 */
function ambilTeratas(kunci: Float64Array, idx: Int32Array, jumlah: number, batas: number): number[] {
  if (batas === 0 || jumlah === 0) return [];
  if (jumlah <= batas || batas > 64) {
    const semua = Array.from({ length: jumlah }, (_, p) => p);
    semua.sort((a, b) => kunci[b]! - kunci[a]!);
    return semua.slice(0, Math.min(batas, jumlah)).map((p) => idx[p]!);
  }
  const kk = new Float64Array(batas);
  const ii = new Int32Array(batas);
  let isi = 0;
  for (let p = 0; p < jumlah; p++) {
    const k = kunci[p]!;
    if (isi === batas && k <= kk[batas - 1]!) continue;
    let q = isi < batas ? isi++ : batas - 1;
    while (q > 0 && kk[q - 1]! < k) {
      kk[q] = kk[q - 1]!;
      ii[q] = ii[q - 1]!;
      q--;
    }
    kk[q] = k;
    ii[q] = idx[p]!;
  }
  return Array.from(ii.subarray(0, isi));
}

/** Builds the index from the active items (spec 8.5.3). Throws RangeError on a repeated id. */
export function buatIndeks<T extends ItemCari>(items: readonly T[], opsi?: OpsiIndeks): IndeksCari<T> {
  return new IndeksCari(items, opsi);
}

/**
 * Searches the index. A quantity prefix ("5*") is taken off first and returned as `qty`; an empty
 * text (or one with no letter or digit) lists favourites, then recents.
 */
export function cari<T extends ItemCari>(indeks: IndeksCari<T>, teks: string, opsi?: OpsiCari): HasilPencarian<T> {
  return indeks.cari(teks, opsi);
}
