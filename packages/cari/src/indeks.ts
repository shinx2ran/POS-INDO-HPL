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
/** Name words looked at by the leading-run tie-break (2 bits of the sort key). */
const AWAL_NAMA = 3;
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
    const posisi = new Map<string, number>();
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
      const tambah = (w: string, info: number): number => {
        const k = idKata(w);
        const kunci = k * 128 + info;
        if (!sudah.has(kunci)) {
          sudah.add(kunci);
          okurKata.push(k);
          okurInfo.push(info);
        }
        return k;
      };
      BIDANG.forEach((b, bi) => {
        const primer = b === "nama" || b === "kode" ? F_PRIMER : 0;
        const kode = b === "kode" || b === "kodeLain";
        const kodeF = kode ? F_KODE : 0;
        for (const teks of teksBidang(x, b)) {
          const tokens = tokenkan(teks);
          kataIndeks(tokens, kode).forEach((kata, k) => {
            const [w, ...alias] = kata;
            if (w === undefined) return; // the lone "x" of "20cm x 4m"
            const hitung = b === "nama" && tokens[k]!.jenis === "kata" && w.length >= 3 && !SATUAN_UKUR.has(w) ? F_NAMA : 0;
            const kw = tambah(w, bi | primer | kodeF | hitung);
            if (b === "nama" && kataPertama[i] === -1) kataPertama[i] = kw;
            if (b === "nama" && nNama < AWAL_NAMA) kataAwalNama[i * AWAL_NAMA + nNama++] = kw;
            for (const a of alias) tambah(a, bi | primer | kodeF | F_ALIAS);
          });
          if (kode) tambahKode(kompak(teks), i);
        }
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
          for (let w = 0; w < V; w++) {
            const kata = this.kosakata[w]!;
            let v = 0;
            if (kata === lain) v = pemicu * 2;
            else if (kata.startsWith(lain)) v = Math.min(pemicu, TINGKAT.AWALAN) * 2;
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
    const kodeCocok = new Set(this.kodeKompak.get(kompak(teks)) ?? []);
    const n = this.item.length;
    const kunciCalon = new Float64Array(n);
    const idxCalon = new Int32Array(n);
    const tierItem = new Uint8Array(n);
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
      if (gagal || minT === 9) continue;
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
      const kode = kodeCocok.has(i) ? 1 : 0;
      const pin = fav.has(i) ? 2 : baru.has(i) ? 1 : 0;
      const f = bacaFrekuensi(opsi.frekuensi, this.item[i]!.id);
      // 1 + 3 + 6 + 5 + 2 + 12 + 1 + 4 + 2 + 17 = 53 bits, exact in a double.
      let kunci = kode;
      kunci = kunci * 8 + minT;
      kunci = kunci * 64 + Math.min(63, sumT);
      kunci = kunci * 32 + Math.min(31, sumber);
      kunci = kunci * 4 + pin;
      kunci = kunci * 4_096 + f;
      kunci = kunci * 2 + awal;
      kunci = kunci * 16 + (15 - Math.min(15, sisa));
      kunci = kunci * 4 + lari;
      kunci = kunci * 131_072 + (MAKS_ITEM - this.peringkatNama[i]!);
      kunciCalon[jumlah] = kunci;
      idxCalon[jumlah] = i;
      tierItem[i] = minT;
      jumlah++;
    }
    const pilih = ambilTeratas(kunciCalon, idxCalon, jumlah, batas);
    const hasil = pilih.map((i) => this.baris(i, kodeCocok.has(i) ? "kode" : NAMA_TINGKAT[tierItem[i]!]!, fav, baru, kata, tabel));
    return { hasil, jumlahCocok: jumlah, kata: kata.map((q) => q.teks), qty };
  }

  /** One result row; `sorot` and `bidangLain` are worked out when first read. */
  private baris(
    i: number,
    tingkat: NamaTingkat,
    fav: Set<number>,
    baru: Set<number>,
    kata: readonly KataKueri[],
    tabel: readonly Uint8Array[],
  ): HasilCari<T> {
    let memo: { bagian: Sorot[]; lain: Bidang[] } | undefined;
    const hitung = (): { bagian: Sorot[]; lain: Bidang[] } => (memo ??= this.sorotItem(i, kata, tabel));
    return {
      item: this.item[i]!,
      tingkat,
      favorit: fav.has(i),
      terbaru: baru.has(i),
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
        sorot: [],
        bidangLain: [],
      })),
      jumlahCocok: urutan.length,
      kata: [],
      qty,
    };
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
    const semua: { bidang: Bidang; ke: number; t: Token; ids: number[]; kata: string[]; ujung: number | null }[] = [];
    for (const b of BIDANG) {
      const kode = b === "kode" || b === "kodeLain";
      teksBidang(x, b).forEach((teks, ke) => {
        const tokens = tokenkan(teks);
        // ids[0] is the written word; the rest are its aliases (all are in the vocabulary).
        kataIndeks(tokens, kode).forEach((kataT, k) => {
          if (kataT.length === 0) return;
          const u = ukuranBersatuan(tokens, k);
          semua.push({ bidang: b, ke, t: tokens[k]!, ids: kataT.map((w) => this.kataId.get(w)!), kata: kataT, ujung: u === null ? null : tokens[u.akhir]!.akhir });
        });
      });
    }
    const utama = (b: Bidang): boolean => b === "nama" || b === "kode";
    for (let j = 0; j < kata.length; j++) {
      const q = kata[j]!;
      const tb = tabel[j]!;
      const tier = (s: { bidang: Bidang }, v: number): number => (v === 0 ? 0 : nilaiOkur(v, s.bidang === "kode" || s.bidang === "kodeLain" ? F_KODE : 0) >> 2);
      let terbaik = 0;
      let diUtama = false;
      for (const s of semua)
        for (const id of s.ids) {
          const v = tb[id]!;
          if (v === 0) continue;
          if (utama(s.bidang)) diUtama = true;
          terbaik = Math.max(terbaik, tier(s, v));
        }
      if (terbaik === 0) continue;
      for (const s of semua) {
        let cocok = false;
        let tulisan = false;
        let ukuranPenuh = false;
        for (let k = 0; k < s.ids.length; k++) {
          const v = tb[s.ids[k]!]!;
          if (v !== 0 && tier(s, v) === terbaik) {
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
 * match in nama or kode, 1 for a synonym match there or a direct match in an old name or Toqoo code,
 * and 0 for a match only in teksTambahan (kategori, sizes) or a synonym outside nama and kode.
 */
function nilaiOkur(v: number, info: number): number {
  let tier = v >> 1;
  if ((info & F_KODE) !== 0 && tier > TINGKAT.SEBAGIAN) tier = TINGKAT.SEBAGIAN;
  const langsung = (v & 1) === 1;
  const bi = info & 7;
  const sumber = (info & F_PRIMER) !== 0 ? (langsung ? 2 : 1) : langsung && (bi === B_NAMA_LAIN || bi === B_KODE_LAIN) ? 1 : 0;
  return tier * 4 + sumber;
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
    case "kodeLain":
      return x.kodeLain ?? [];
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
