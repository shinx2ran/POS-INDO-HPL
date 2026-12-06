// The index and the search (spec 8.5.3). Built once from the device copy of the catalogue and
// rebuilt when the copy changes; searched on every keystroke.
//
// Every query word must match some word of the item (a "soft" unit word right after a number,
// such as "mm" in "9 mm", may stay unmatched). Per query word the best match counts:
//   PERSIS   the item word equals it;
//   AWALAN   the item word starts with it;
//   SEBAGIAN the item word contains it (letter words of 3+ characters only);
//   MIRIP    within the typo limit of jarak.ts (letter words of 4+ characters only).
// Numbers and sizes match only PERSIS or AWALAN, so "9" never finds "19" or "2490".
// Ranking: whole code typed > weakest word's tier > sum of tiers > words matched in nama/kode
// (not through a synonym) > favourite > recent > use count > name order.

import { batasSuntingan, jarakAwalan } from "./jarak.ts";
import { SATUAN_UKUR, kataIndeks, kompak, tokenkan, type Token } from "./normalisasi.ts";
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
  readonly sorot: readonly Sorot[];
}

export interface HasilPencarian<T> {
  readonly hasil: readonly HasilCari<T>[];
  /** How many items matched before the limit. */
  readonly jumlahCocok: number;
  /** The normalised query words used. */
  readonly kata: readonly string[];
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
const F_NAMA = 64; // a written word of nama (not an alias), for the "unmatched name words" tie-break

/** A query word: its text, whether it is a number or size, whether it is a soft unit word. */
export interface KataKueri {
  readonly teks: string;
  readonly angka: boolean;
  readonly lunak: boolean;
}

/**
 * The query words of a typed text (at most `KATA_MAKS`). A lone "x" right after a number joins it
 * ("1220 x" -> "1220x"), so a size being typed keeps matching. A unit word (`SATUAN_UKUR`) right
 * after a number is soft.
 */
export function kataKueri(teks: string): KataKueri[] {
  const token = tokenkan(teks);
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
  private readonly okurAwal: Int32Array;
  private readonly okurKata: Int32Array;
  private readonly okurInfo: Uint8Array;
  private readonly kodeKompak: Map<string, number[]>;
  private readonly peringkatNama: Int32Array;
  private readonly posisi: Map<string, number>;
  private readonly sinonim: readonly (readonly string[])[];
  private readonly simpanan = new Map<string, Uint8Array>();

  constructor(items: readonly T[], opsi: OpsiIndeks = {}) {
    this.sinonim = (opsi.sinonim ?? SINONIM_BAWAAN).map((g) => g.map((s) => kompak(s)).filter((s) => s !== ""));
    const aktif = items.filter((x) => x.aktif !== false);
    if (aktif.length > MAKS_ITEM) throw new RangeError("too many items for the ranking key");
    this.item = aktif;
    const kosakata: string[] = [];
    const kataId = new Map<string, number>();
    const idKata = (w: string): number => {
      let id = kataId.get(w);
      if (id === undefined) {
        id = kosakata.length;
        kosakata.push(w);
        kataId.set(w, id);
      }
      return id;
    };
    const okurAwal = new Int32Array(aktif.length + 1);
    const okurKata: number[] = [];
    const okurInfo: number[] = [];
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
      const tambah = (w: string, info: number): void => {
        const id = idKata(w);
        const kunci = id * 128 + info;
        if (sudah.has(kunci)) return;
        sudah.add(kunci);
        okurKata.push(id);
        okurInfo.push(info);
      };
      BIDANG.forEach((b, bi) => {
        const primer = b === "nama" || b === "kode" ? F_PRIMER : 0;
        const kodeF = b === "kode" || b === "kodeLain" ? F_KODE : 0;
        for (const teks of teksBidang(x, b)) {
          for (const [w, ...alias] of kataIndeks(tokenkan(teks))) {
            tambah(w!, bi | primer | kodeF | (b === "nama" ? F_NAMA : 0));
            for (const a of alias) tambah(a, bi | primer | kodeF | F_ALIAS);
          }
          if (b === "kode" || b === "kodeLain") tambahKode(kompak(teks), i);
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
    this.okurAwal = okurAwal;
    this.okurKata = Int32Array.from(okurKata);
    this.okurInfo = Uint8Array.from(okurInfo);
    this.kodeKompak = kodeKompak;
    this.posisi = posisi;
    // Name order for the last tie-break: normalised name, then code.
    const urut = aktif.map((x, i) => ({ i, n: tokenkan(x.nama).map((t) => t.teks).join(" "), k: kompak(x.kode) }));
    urut.sort((a, b) => (a.n < b.n ? -1 : a.n > b.n ? 1 : a.k < b.k ? -1 : a.k > b.k ? 1 : a.i - b.i));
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
    for (let w = 0; w < V; w++) {
      const kata = this.kosakata[w]!;
      if (kata === t) hasil[w] = TINGKAT.PERSIS * 2 + 1;
      else if (kata.startsWith(t)) hasil[w] = TINGKAT.AWALAN * 2 + 1;
      else if (q.angka || this.kataAngka[w] === 1) continue;
      else if (t.length >= 3 && kata.includes(t)) hasil[w] = TINGKAT.SEBAGIAN * 2 + 1;
      else if (k > 0 && jarakAwalan(t, kata, k) <= k) hasil[w] = TINGKAT.MIRIP * 2 + 1;
    }
    if (!q.angka && t.length >= 3) {
      for (const grup of this.sinonim) {
        let pemicu = 0;
        for (const m of grup) {
          if (m === t) pemicu = TINGKAT.PERSIS;
          else if (pemicu === 0 && m.startsWith(t)) pemicu = TINGKAT.AWALAN;
        }
        if (pemicu === 0) continue;
        for (const lain of grup) {
          if (lain === t) continue;
          for (let w = 0; w < V; w++) {
            const kata = this.kosakata[w]!;
            let v = 0;
            if (kata === lain) v = pemicu * 2;
            else if (kata.startsWith(lain)) v = TINGKAT.AWALAN * 2;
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
  cari(teks: string, opsi: OpsiCari = {}): HasilPencarian<T> {
    const batas = Math.max(0, Math.floor(opsi.batas ?? BATAS_BAWAAN));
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
    if (kata.length === 0) return this.daftarKosong(opsi, fav, baru, lolosToko, batas);

    const tabel = kata.map((q) => this.tingkatKata(q));
    const kodeCocok = new Set(this.kodeKompak.get(kompak(teks)) ?? []);
    const frek = opsi.frekuensi ?? {};
    const n = this.item.length;
    const kunciCalon = new Float64Array(n);
    const idxCalon = new Int32Array(n);
    let jumlah = 0;
    const m = kata.length;
    for (let i = 0; i < n; i++) {
      if (!lolosToko(i)) continue;
      const a = this.okurAwal[i]!;
      const b = this.okurAwal[i + 1]!;
      let minT = 9;
      let sumT = 0;
      let primer = 0;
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
        const tier = terbaik >> 1;
        if (!kata[j]!.lunak && tier < minT) minT = tier;
        sumT += tier;
        primer += terbaik & 1;
      }
      if (gagal || minT === 9) continue;
      // Name words no query word matched: fewer means a closer name.
      let sisa = 0;
      for (let o = a; o < b; o++) {
        if ((this.okurInfo[o]! & F_NAMA) === 0) continue;
        let kena = false;
        for (let j = 0; j < m && !kena; j++) kena = tabel[j]![this.okurKata[o]!]! !== 0;
        if (!kena) sisa++;
      }
      const kode = kodeCocok.has(i) ? 1 : 0;
      const pin = fav.has(i) ? 2 : baru.has(i) ? 1 : 0;
      const f = Math.min(MAKS_FREKUENSI, Math.max(0, Math.floor(frek[this.item[i]!.id] ?? 0)));
      // 1 + 3 + 6 + 4 + 2 + 12 + 4 + 17 = 49 bits, exact in a double.
      let kunci = kode;
      kunci = kunci * 8 + minT;
      kunci = kunci * 64 + Math.min(63, sumT);
      kunci = kunci * 16 + Math.min(15, primer);
      kunci = kunci * 4 + pin;
      kunci = kunci * 4_096 + f;
      kunci = kunci * 16 + (15 - Math.min(15, sisa));
      kunci = kunci * 131_072 + (MAKS_ITEM - this.peringkatNama[i]!);
      kunciCalon[jumlah] = kunci;
      idxCalon[jumlah] = i;
      jumlah++;
    }
    const pilih = ambilTeratas(kunciCalon, idxCalon, jumlah, batas);
    const hasil = pilih.map((i) => {
      const kode = kodeCocok.has(i);
      const sorot = this.sorotItem(i, kata, tabel);
      return {
        item: this.item[i]!,
        tingkat: kode ? ("kode" as const) : NAMA_TINGKAT[sorot.minTier]!,
        favorit: fav.has(i),
        terbaru: baru.has(i),
        sorot: sorot.bagian,
      };
    });
    return { hasil, jumlahCocok: jumlah, kata: kata.map((q) => q.teks) };
  }

  private daftarKosong(
    opsi: OpsiCari,
    fav: Set<number>,
    baru: Set<number>,
    lolosToko: (i: number) => boolean,
    batas: number,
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
      })),
      jumlahCocok: urutan.length,
      kata: [],
    };
  }

  /** Highlights for one result: every item word that gives a query word its best tier. */
  private sorotItem(i: number, kata: readonly KataKueri[], tabel: readonly Uint8Array[]): { minTier: number; bagian: Sorot[] } {
    const x = this.item[i]!;
    const bagian: Sorot[] = [];
    let minTier = 9;
    // Every token of every field, once.
    const semua: { bidang: Bidang; ke: number; t: Token; ids: number[] }[] = [];
    for (const b of BIDANG) {
      teksBidang(x, b).forEach((teks, ke) => {
        const tokens = tokenkan(teks);
        // ids[0] is the written word; the rest are its aliases (all are in the vocabulary).
        kataIndeks(tokens).forEach((kata, k) => {
          semua.push({ bidang: b, ke, t: tokens[k]!, ids: kata.map((w) => this.kataId.get(w)!) });
        });
      });
    }
    for (let j = 0; j < kata.length; j++) {
      const q = kata[j]!;
      const tb = tabel[j]!;
      const tier = (s: { bidang: Bidang }, v: number): number => (v === 0 ? 0 : nilaiOkur(v, s.bidang === "kode" || s.bidang === "kodeLain" ? F_KODE : 0) >> 1);
      let terbaik = 0;
      for (const s of semua) for (const id of s.ids) terbaik = Math.max(terbaik, tier(s, tb[id]!));
      if (terbaik === 0) continue;
      if (!q.lunak && terbaik < minTier) minTier = terbaik;
      for (const s of semua) {
        let cocok = false;
        let tulisan = false;
        for (let k = 0; k < s.ids.length; k++) {
          const v = tb[s.ids[k]!]!;
          if (v !== 0 && tier(s, v) === terbaik) {
            cocok = true;
            if (k === 0 && (v & 1) === 1) tulisan = true;
          }
        }
        if (!cocok) continue;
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
        }
        bagian.push({ bidang: s.bidang, ke: s.ke, mulai, akhir });
      }
    }
    return { minTier: minTier === 9 ? 0 : minTier, bagian: gabungSorot(bagian) };
  }
}

/** An occurrence's value for one query word: `tier * 2 + (direct match in nama/kode)`. */
function nilaiOkur(v: number, info: number): number {
  let tier = v >> 1;
  if ((info & F_KODE) !== 0 && tier > TINGKAT.SEBAGIAN) tier = TINGKAT.SEBAGIAN;
  return tier * 2 + ((v & 1) === 1 && (info & F_PRIMER) !== 0 ? 1 : 0);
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

/** Indices of the `batas` largest keys, largest first. Keys are distinct (the name rank is in them). */
function ambilTeratas(kunci: Float64Array, idx: Int32Array, jumlah: number, batas: number): number[] {
  if (batas === 0 || jumlah === 0) return [];
  if (jumlah <= batas) {
    const semua = Array.from(idx.subarray(0, jumlah).keys());
    semua.sort((a, b) => kunci[b]! - kunci[a]!);
    return semua.map((p) => idx[p]!);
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

/** Builds the index from the active items (spec 8.5.3). */
export function buatIndeks<T extends ItemCari>(items: readonly T[], opsi?: OpsiIndeks): IndeksCari<T> {
  return new IndeksCari(items, opsi);
}

/** Searches the index; an empty text lists favourites, then recents. */
export function cari<T extends ItemCari>(indeks: IndeksCari<T>, teks: string, opsi?: OpsiCari): HasilPencarian<T> {
  return indeks.cari(teks, opsi);
}
