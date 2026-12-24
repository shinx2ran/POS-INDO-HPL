// Old stock first at the till (spec 2.3.7, 5.2 `_cek_kembaran_jual`, decisions 300 and 303). An item X of one store (the owner's old stock, in
// practice Toko kedua's item) names its twin Y, the item of the other store that is the same goods (`kembaranId` on X). While X has
// sellable stock the database refuses a sale of Y (KEMBARAN_MASIH_ADA), unless the same request takes all of X's stock. The till makes
// that easy for the cashier:
//  * the search shows ONE result per pair: X while X has sellable stock, else Y (`tampilKembaran`);
//  * a quantity typed for the pair is split by stock into an X line (old stock, X's own price) and a Y line (the rest, Y's own price)
//    (`rapikanKembaran`); a unit larger than the old stock left is "filled from both" (decision C, below).
// Pure functions: the screen passes the catalogue (`SumberKembaran`) and the cart; nothing here reads the clock or the network.
// Quantities are decimal strings with up to 3 decimals, handled in integer thousandths; a quantity in base units times the
// unit's `isi` is in millionths. No float is ever used. The database decides again on saving: this only prepares the cart.
import type { BarisKatalog, TingkatHarga } from "./jenis.ts";
import { asalBaris, type BarisKeranjang, type Keranjang, hargaUntuk } from "./keranjang.ts";

/** What the twin logic needs from an item (the catalogue's `ItemKatalog` has it). */
export interface ItemKembaran {
  readonly id: string;
  readonly tokoId: string;
  readonly kembaranId: string | null;
  readonly qtyPecahanBoleh: boolean;
  readonly aktif: boolean;
}

/** x: the old-stock item (names its twin); y: the twin, the item of the other store. */
export interface PasanganKembaran<T extends ItemKembaran = ItemKembaran> {
  readonly x: T;
  readonly y: T;
}

/** What `rapikanKembaran` reads of the catalogue (the `Katalog` class has all three). */
export interface SumberKembaran {
  pasangan(): readonly PasanganKembaran[];
  /** the active selling units of an item, default unit first */
  satuan(barangId: string): readonly BarisKatalog[];
  barisSatuan(satuanJualId: string): BarisKatalog | null;
}

/**
 * The twin pairs among the catalogue items the cashier can sell: X names Y (`x.kembaranId === y.id`) and both are in the catalogue and
 * in different stores. A cashier of one store only holds one store's catalogue, so has no pair and nothing changes for them.
 */
export function pasanganKembaran<T extends ItemKembaran>(items: readonly T[]): PasanganKembaran<T>[] {
  const peta = new Map(items.map((i) => [i.id, i] as const));
  const hasil: PasanganKembaran<T>[] = [];
  for (const x of items) {
    if (!x.kembaranId || x.kembaranId === x.id) continue;
    const y = peta.get(x.kembaranId);
    if (!y || y.tokoId === x.tokoId) continue;
    hasil.push({ x, y });
  }
  return hasil;
}

const POLA = /^-?[0-9]{1,11}(\.[0-9]{1,3})?$/;
/** A decimal text (up to 3 decimals, a minus sign allowed) as integer thousandths; 0 for anything else. */
export function milliAman(t: string | null | undefined): bigint {
  if (typeof t !== "string" || !POLA.test(t)) return 0n;
  const neg = t.startsWith("-");
  const [u, p = ""] = (neg ? t.slice(1) : t).split(".");
  const m = BigInt(u!) * 1000n + BigInt(p.padEnd(3, "0") || "0");
  return neg ? -m : m;
}

/** Integer thousandths (not negative) as the cart's quantity text: "200", "0.5", "1.25". */
export function teksQtyMilli(m: bigint): string {
  const p = (m % 1000n).toString().padStart(3, "0").replace(/0+$/, "");
  return `${m / 1000n}${p ? "." + p : ""}`;
}

const isiTerkecil = (satuan: readonly BarisKatalog[]): bigint => satuan.reduce((a, r) => { const i = milliAman(r.isi); return i > 0n && (a === 0n || i < a) ? i : a; }, 0n);

/**
 * Whether X holds its twin Y back: exactly the database's rule (`_cek_kembaran_jual`, 0400_aksi_nota.sql): X is active, has an active
 * selling unit, its stock (the raw figure) is above 0 and at least the smallest `isi` of its active selling units times m, where m is
 * 0.1 for an item that sells fractions (steps of 0.1 unit) and 1 for one that does not. `satuan`: X's active selling units (every
 * row carries the item's stock).
 */
export function menahanKembaran(x: Pick<ItemKembaran, "qtyPecahanBoleh" | "aktif">, satuan: readonly BarisKatalog[]): boolean {
  if (!x.aktif || satuan.length === 0) return false;
  const stok = milliAman(satuan[0]!.stokDasar);
  const terkecil = isiTerkecil(satuan);
  if (stok <= 0n || terkecil <= 0n) return false;
  return x.qtyPecahanBoleh ? stok * 10n >= terkecil : stok >= terkecil;
}

/**
 * The old stock of X that a cart can take, in base units as integer thousandths (never negative): 0 unless X holds Y back
 * (`menahanKembaran`), else the stock; an item that does not sell fractions gives whole base units only (rounded down). What a line can
 * express is applied by the split (whole units, or steps of 0.1 unit for an item with fractions). The one definition used by the
 * search, the split and the fake backend.
 */
export function stokLamaDasar(x: Pick<ItemKembaran, "qtyPecahanBoleh" | "aktif">, satuan: readonly BarisKatalog[]): bigint {
  if (!menahanKembaran(x, satuan)) return 0n;
  const stok = milliAman(satuan[0]!.stokDasar);
  return x.qtyPecahanBoleh ? stok : stok - (stok % 1000n);
}

/** The search's view of the pairs: `ganti` maps the id of the hidden item of a pair to the item shown instead; `lama` holds the ids of the old-stock items shown. */
export interface TampilKembaran<T extends ItemKembaran = ItemKembaran> {
  readonly ganti: ReadonlyMap<string, T>;
  readonly lama: ReadonlySet<string>;
}

/**
 * One result per pair: X while X holds Y back (`menahanKembaran`: it has sellable old stock), else Y; the other is hidden. Where `tokoDicari` is
 * given, only a pair with both stores in it is touched (a search of one store shows what it finds).
 */
export function tampilKembaran<T extends ItemKembaran>(pasangan: readonly PasanganKembaran<T>[], satuan: (barangId: string) => readonly BarisKatalog[], tokoDicari?: readonly string[]): TampilKembaran<T> {
  const ganti = new Map<string, T>();
  const lama = new Set<string>();
  for (const { x, y } of pasangan) {
    if (tokoDicari && !(tokoDicari.includes(x.tokoId) && tokoDicari.includes(y.tokoId))) continue;
    if (menahanKembaran(x, satuan(x.id))) {
      ganti.set(y.id, x);
      lama.add(x.id);
    } else ganti.set(x.id, y);
  }
  return { ganti, lama };
}

/** The line without the marks of the split and without the price the split worked out (a line the cashier changes becomes the cashier's own); a price the cashier typed stays. */
export function lepasBagi(b: BarisKeranjang): BarisKeranjang {
  const sisa = tanpaTandaBagi(b);
  return b.hargaBagi ? { ...sisa, hargaManual: null } : sisa;
}
/** The line without the marks of the split, its price kept (whoever made it). */
export function tanpaTandaBagi(b: BarisKeranjang): BarisKeranjang {
  if (!b.bagiKembaran && !b.hargaBagi && !b.satuanAsal) return b;
  const { bagiKembaran: _a, hargaBagi: _b, satuanAsal: _c, ...sisa } = b;
  return sisa;
}
/**
 * [rev 3.56] The line with a price the cashier typed. A half of a unit filled from both keeps the big unit it came from (`satuanAsal`): a dus sold at a
 * negotiated price is still a dus, so its commission is measured against the dus price.
 */
export function ketikHarga(b: BarisKeranjang, harga: number): BarisKeranjang {
  const asal = asalBaris(b);
  return { ...tanpaTandaBagi(b), hargaManual: { harga }, ...(asal ? { satuanAsal: asal } : {}) };
}

export interface OpsiRapikan {
  /** the price tier of a store's part of the cart (for the price of the two halves of a unit filled from both) */
  tingkat: (tokoId: string) => TingkatHarga;
  /**
   * The index (in `k.baris`) of the line whose quantity the cashier just typed (the new number is already in the line). One rule for
   * a typed number on a pair, the same everywhere:
   *  a. on a PLAIN X (old-stock) line, not a half: it is the total wanted of THAT UNIT's pool, and only that pool is made again. What
   *     the split made in it (the Y line, and the halves of a unit filled from both whose big unit it is) is dropped and rebuilt from
   *     the number; the pools of the pair's other units keep their totals. X 200 + Y 10, type 250 on X -> X 200 + Y 50; type 150 ->
   *     X 150 only. With X pcs 190 and 3 dus (X dus 1 + Y dus 2), type 195 on the pcs line -> X pcs 195, and the dus pool of 3 dus is
   *     split again by the 5 pieces left (halves 5 + 5, Y dus 2).
   *  b. on any other line of the pair (a Y line, an X half, a Y half): it is that line's OWN quantity. Nothing is dropped; the pair
   *     is then split by stock as usual (a half that no longer completes its unit loses its mark and becomes a plain line of its own
   *     base unit, priced at that unit's list price, and joins that unit's pool; the pair's total base quantity is exactly the
   *     lines' sum, and the lines may be made again). X 200 + Y 10, type 50 on Y -> X 200 +
   *     Y 50; the Y line removed -> X 200 alone.
   * The old stock is shared across the pools of a pair in a fixed order: the pool whose first line is higher in the cart takes its
   * share first (so the same cart always splits the same way). A line with a price the cashier typed is never an X line in this
   * sense (it is never moved).
   */
  diubah?: number;
  /**
   * [rev 3.56] The database just refused the cart for its stock (the cashier is told that the cart changes). Only then may a half that still has the
   * split's own price leave the half whose price was typed (`rapikanPasangan`).
   */
  stokDitolak?: boolean;
}

export interface HasilRapikan {
  keranjang: Keranjang;
  /** the lines changed (quantity, price, item or number of lines; the marks alone do not count) */
  berubah: boolean;
  /** a Y line (or half) was made or changed by the split: "Stok lama tidak cukup; sisanya diambil dari stok CV" */
  terbagi: boolean;
  /** old stock is left below one selling unit and could not be filled from both: the cashier is told to sell the small unit first */
  sisa: boolean;
}

/** A selling unit by what makes it the same in both stores: its name and its isi. */
const kunciSatuan = (r: Pick<BarisKatalog, "satuan" | "isi">): string => `${r.satuan.trim().toLowerCase()}|${milliAman(r.isi)}`;
const SKALA = 1_000_000n;

interface Kolam {
  kunci: string;
  isi: bigint;
  rowX: BarisKatalog;
  rowY: BarisKatalog;
  /** indexes of the pool's lines in the working cart (plain lines, and the lines of a valid pair of halves) */
  indeks: number[];
  /** plain lines: the cashier's own and the Y line the split made earlier */
  polos: number[];
  /** a valid pair of halves of a unit filled from both: index of the X half and of the Y half */
  separuh: [number, number] | null;
}

/** The sort key of a line without its marks, to tell whether anything changed. */
const tanda = (b: BarisKeranjang): string => `${b.barangId}|${b.satuanJualId}|${b.tokoId}|${milliAman(b.qty)}|${b.hargaManual?.harga ?? ""}`;
const tandaPenuh = (b: BarisKeranjang): string => `${tanda(b)}|${b.bagiKembaran ? 1 : 0}|${b.hargaBagi ? `${b.hargaBagi.besar}/${b.hargaBagi.tingkat}/${b.hargaBagi.harga}` : ""}`;

/** Half up to whole rupiah: price / n, n a whole number above 0, price at least 0 (BigInt, no float). */
const bagiBulatAtas = (harga: number, n: bigint): number => Number((2n * BigInt(harga) + n) / (2n * n));

/**
 * The cart's twin pairs made right: for every pair with lines in the cart and each selling unit the two items share (same name and
 * same isi), the pair's quantity of that unit T (the X lines and the Y lines, in base units) is split by X's sellable old stock:
 * X gets what the old stock covers, Y the rest, each at its own list price. Whole selling units first. When the old stock left is
 * below one unit and Y still supplies a whole unit, one unit is filled from both (decision C, the owner's rule): an X line in X's
 * base unit (isi 1) for what is left, and a Y line in Y's base unit for the rest of the unit, each at that store's own price of the
 * big unit for the cart's tier divided by isi, half up to whole rupiah (`hargaManual`, marked `hargaBagi`). Items that sell
 * fractions are not filled from both: X is given its share in steps of 0.1 unit, and a rest below that stays unsold.
 *
 *  * Lines of items without a twin, a line the cashier gave a price by hand (never moved, never repriced; it counts as sold stock of
 *    its item), and lines of a unit the twin does not have are left as they are.
 *  * [rev 3.56] So is a pair of halves with a price typed on one of them or on both: it still is one big unit, so the other half keeps the price
 *    of the split and both keep the unit they came from. A typed half that completes no big unit any more is an ordinary line at its typed price.
 *  * Idempotent: a cart made right is returned as it is (`berubah` false, the same object).
 *  * The new lines keep the position of the pool's first line; the Y line sits right after its X line.
 */
export function rapikanKembaran(k: Keranjang, sumber: SumberKembaran, opsi: OpsiRapikan): HasilRapikan {
  const tetap: HasilRapikan = { keranjang: k, berubah: false, terbagi: false, sisa: false };
  const semua = sumber.pasangan();
  if (!semua.length || !k.baris.length) return tetap;
  const diubah: BarisKeranjang | null = opsi.diubah === undefined ? null : (k.baris[opsi.diubah] ?? null);
  let baris: BarisKeranjang[] = k.baris.slice();
  let terbagi = false;
  let sisa = false;
  for (const p of semua) {
    const h = rapikanPasangan(baris, p, sumber, opsi, diubah);
    baris = h.baris;
    terbagi ||= h.terbagi;
    sisa ||= h.sisa;
  }
  const sebelum = k.baris.map(tanda);
  const sesudah = baris.map(tanda);
  const berubah = sebelum.length !== sesudah.length || sebelum.some((t, i) => t !== sesudah[i]);
  if (!berubah) {
    // [rev 3.56] a typed half without its partner only stops naming the big unit: nothing the cashier sees changes
    const asalLain = baris.some((b, i) => asalBaris(b) !== asalBaris(k.baris[i]!));
    return { ...tetap, sisa, ...(asalLain ? { keranjang: { ...k, baris } } : {}) };
  }
  return { keranjang: { ...k, baris }, berubah, terbagi, sisa };
}

/**
 * [rev 3.56] The lines of pair {x, y} that still are one big unit together with a typed price: a typed half (`satuanAsal`) and its partner, the line of the
 * other item that came from the same big unit, both in the base unit. Two typed halves make whole big units; a partner still at the split's own price is a
 * half of exactly one (a number typed on it is split again). `campuran`: such a partner counts too, else only a pair with both prices typed.
 * `sah`: which big units count (all of them, unless the caller says otherwise).
 */
function separuhKetik(
  baris: readonly BarisKeranjang[], { x, y }: PasanganKembaran, sumber: Pick<SumberKembaran, "barisSatuan">, campuran: boolean, sah: (besar: BarisKatalog) => boolean = () => true,
): Set<BarisKeranjang> {
  const besarDari = (b: BarisKeranjang): BarisKatalog | null => {
    const id = b.barangId === x.id || b.barangId === y.id ? asalBaris(b) : null;
    const besar = id ? sumber.barisSatuan(id) : null;
    if (!besar || besar.barangId !== b.barangId || milliAman(sumber.barisSatuan(b.satuanJualId)?.isi) !== 1000n) return null;
    return milliAman(besar.isi) > 0n && milliAman(b.qty) > 0n && sah(besar) ? besar : null;
  };
  const ketik = new Set<BarisKeranjang>();
  for (const b of baris) {
    const besar = b.satuanAsal && !ketik.has(b) ? besarDari(b) : null;
    if (!besar) continue;
    const isi = milliAman(besar.isi);
    const cocok = baris.filter((o) => {
      const lain = !ketik.has(o) && o.barangId !== b.barangId ? besarDari(o) : null;
      const jumlah = milliAman(o.qty) + milliAman(b.qty);
      return !!lain && kunciSatuan(lain) === kunciSatuan(besar) && (o.satuanAsal ? jumlah % isi === 0n : jumlah === isi);
    });
    const pasangannya = cocok.find((o) => o.satuanAsal) ?? (campuran ? cocok[0] : undefined);
    if (pasangannya) ketik.add(b).add(pasangannya);
  }
  return ketik;
}

/**
 * [rev 3.56] The cart with the big unit of a typed half (`satuanAsal`) only where it still counts: its partner half is in the cart and the two make whole
 * big units. Without it (deleted, another unit or quantity) the line keeps its typed price and is an ordinary line of its own unit: its commission is
 * measured against that unit and no `satuan_asal_id` is sent. The till reads its cart through this (Kasir.tsx), whichever edit changed it. A half still at
 * the split's own price (`hargaBagi`) is not touched: the buyer pays the big unit's rate. The same object when nothing changes.
 */
export function lepasAsalYatim(k: Keranjang, sumber: Pick<SumberKembaran, "pasangan" | "barisSatuan">): Keranjang {
  if (!k.baris.some((b) => b.satuanAsal)) return k;
  const utuh = new Set(sumber.pasangan().flatMap((p) => [...separuhKetik(k.baris, p, sumber, true)]));
  const yatim = (b: BarisKeranjang): boolean => !!b.satuanAsal && !utuh.has(b);
  return k.baris.some(yatim) ? { ...k, baris: k.baris.map((b) => (yatim(b) ? tanpaTandaBagi(b) : b)) } : k;
}

interface HasilPasangan { baris: BarisKeranjang[]; terbagi: boolean; sisa: boolean }

/** [rev 3.56] The database would refuse these lines for the pair's stock: they take more of X than there is, or sell Y while X still holds it back. */
function ditolakStok(baris: readonly BarisKeranjang[], { x, y }: PasanganKembaran, sumber: SumberKembaran): boolean {
  const satuanX = sumber.satuan(x.id);
  const stok = menahanKembaran(x, satuanX) ? milliAman(satuanX[0]!.stokDasar) * 1000n : 0n;
  const ambil = baris.reduce((a, b) => a + (b.barangId === x.id ? milliAman(b.qty) * milliAman(sumber.barisSatuan(b.satuanJualId)?.isi) : 0n), 0n);
  return ambil > stok || (stok - ambil >= (x.qtyPecahanBoleh ? 100n : 1000n) * isiTerkecil(satuanX) && baris.some((b) => b.barangId === y.id && milliAman(b.qty) > 0n));
}

/**
 * [rev 3.56] A pair of halves with a typed price stays as it is. When the database refused the cart because the stock moved, and the pair is in the way,
 * a half that still has the split's own price becomes a plain line that is split again (as every half without its partner), if that ends the refusal.
 */
function rapikanPasangan(asal: BarisKeranjang[], p: PasanganKembaran, sumber: SumberKembaran, opsi: OpsiRapikan, diubah: BarisKeranjang | null): HasilPasangan {
  const h = susunPasangan(asal, p, sumber, opsi, diubah, true);
  if (!opsi.stokDitolak || !ditolakStok(h.baris, p, sumber)) return h;
  const lepas = susunPasangan(asal, p, sumber, opsi, diubah, false);
  return ditolakStok(lepas.baris, p, sumber) ? h : lepas;
}

/** `campuran`: a pair with one typed price is kept (else only a pair with both prices typed). */
function susunPasangan(
  asal: BarisKeranjang[], p: PasanganKembaran, sumber: SumberKembaran, opsi: OpsiRapikan, diubah: BarisKeranjang | null, campuran: boolean,
): HasilPasangan {
  const tidak = { baris: asal, terbagi: false, sisa: false };
  const { x, y } = p;
  const barisX = sumber.satuan(x.id);
  const barisY = sumber.satuan(y.id);
  if (!barisX.length || !barisY.length || !asal.some((b) => b.barangId === x.id || b.barangId === y.id)) return tidak;
  const sisiDari = (b: BarisKeranjang): "x" | "y" | null => (b.barangId === x.id ? "x" : b.barangId === y.id ? "y" : null);
  const kunciX = new Map(barisX.map((r) => [kunciSatuan(r), r] as const));
  const kunciY = new Map(barisY.map((r) => [kunciSatuan(r), r] as const));
  const kunciKolam = [...kunciX.keys()].filter((c) => kunciY.has(c));

  // [rev 3.56] the halves of a pair with a typed price: kept as they are, whatever happens to the other lines
  const ketik = separuhKetik(asal, p, sumber, campuran, (besar) => besar.aktif && kunciKolam.includes(kunciSatuan(besar)));

  // 0. a number typed on a plain X line is the total wanted of that unit's pool: what the split made in THAT pool is dropped (it is made
  //    again below); the other pools keep their lines. A half belongs to the pool of its big unit. Any other typed line is just a number.
  let baris = asal.slice();
  if (diubah && diubah.barangId === x.id && !diubah.hargaManual && !diubah.hargaBagi) {
    const rowD = sumber.barisSatuan(diubah.satuanJualId);
    if (rowD && barisX.some((r) => r.satuanJualId === rowD.satuanJualId) && kunciKolam.includes(kunciSatuan(rowD))) {
      const kolamDi = kunciSatuan(rowD);
      const kolamDari = (b: BarisKeranjang): string | null => {
        const r = sumber.barisSatuan(b.hargaBagi ? b.hargaBagi.besar : b.satuanJualId);
        return r ? kunciSatuan(r) : null;
      };
      baris = baris.filter((b) => b === diubah || ketik.has(b) || !((b.barangId === x.id || b.barangId === y.id) && (b.bagiKembaran || b.hargaBagi) && kolamDari(b) === kolamDi));
    }
  }

  // 1. the halves of a unit filled from both: a valid pair stays (it counts as one unit of its pool); any other half becomes a plain line again
  const separuhPer = new Map<string, { xi: number; yi: number }>();
  const tolak = new Set<number>();
  baris.forEach((b, i) => {
    if (ketik.has(b) || !sisiDari(b)) return;
    if (b.satuanAsal) { tolak.add(i); return; }   // [rev 3.56] a typed half without its partner: its price stays, the big unit goes
    if (!b.hargaBagi) return;
    const besar = sumber.barisSatuan(b.hargaBagi.besar);
    const kunci = besar && besar.barangId === b.barangId ? kunciSatuan(besar) : null;
    if (!kunci || !kunciKolam.includes(kunci)) { tolak.add(i); return; }
    const g = separuhPer.get(kunci) ?? { xi: -1, yi: -1 };
    const sisi = sisiDari(b)!;
    if (sisi === "x" ? g.xi >= 0 : g.yi >= 0) { tolak.add(i); return; }
    separuhPer.set(kunci, sisi === "x" ? { ...g, xi: i } : { ...g, yi: i });
  });
  for (const [kunci, g] of separuhPer) {
    const isi = milliAman(kunciX.get(kunci)!.isi);
    const lengkap = g.xi >= 0 && g.yi >= 0;
    const dasarX = (r: BarisKatalog | null) => !!r && milliAman(r.isi) === 1000n;
    const sah = lengkap && dasarX(sumber.barisSatuan(baris[g.xi]!.satuanJualId)) && dasarX(sumber.barisSatuan(baris[g.yi]!.satuanJualId))
      && milliAman(baris[g.xi]!.qty) + milliAman(baris[g.yi]!.qty) === isi;
    if (!sah) {
      if (g.xi >= 0) tolak.add(g.xi);
      if (g.yi >= 0) tolak.add(g.yi);
      separuhPer.delete(kunci);
    }
  }
  baris = baris.map((b, i) => (tolak.has(i) ? lepasBagi(b) : b));
  const dipakaiSeparuh = (i: number): boolean => [...separuhPer.values()].some((g) => g.xi === i || g.yi === i);

  // 2. the pools, the lines that stay as they are, and what the fixed X lines take of the old stock
  const kolam = new Map<string, Kolam>();
  let tetapX = 0n;
  baris.forEach((b, i) => {
    const sisi = sisiDari(b);
    if (!sisi || dipakaiSeparuh(i)) return;
    const baris1 = sumber.barisSatuan(b.satuanJualId);
    const q = milliAman(b.qty);
    const kunci = baris1 && (sisi === "x" ? barisX : barisY).some((r) => r.satuanJualId === b.satuanJualId) ? kunciSatuan(baris1) : null;
    if (b.hargaManual || q <= 0n || !kunci || !kunciKolam.includes(kunci)) {
      if (sisi === "x" && baris1 && q > 0n) tetapX += q * milliAman(baris1.isi);
      return;
    }
    let k = kolam.get(kunci);
    if (!k) {
      k = { kunci, isi: milliAman(kunciX.get(kunci)!.isi), rowX: kunciX.get(kunci)!, rowY: kunciY.get(kunci)!, indeks: [], polos: [], separuh: null };
      kolam.set(kunci, k);
    }
    k.indeks.push(i);
    k.polos.push(i);
  });
  for (const [kunci, g] of separuhPer) {
    const k = kolam.get(kunci) ?? { kunci, isi: milliAman(kunciX.get(kunci)!.isi), rowX: kunciX.get(kunci)!, rowY: kunciY.get(kunci)!, indeks: [], polos: [], separuh: null };
    k.indeks.push(g.xi, g.yi);
    k.separuh = [g.xi, g.yi];
    kolam.set(kunci, k);
  }
  if (!kolam.size) return { baris, terbagi: false, sisa: false };

  // 3. each pool, in the order of its first line, takes its share of the old stock that is left
  let rest = stokLamaDasar(x, barisX) * 1000n - tetapX;
  if (rest < 0n) rest = 0n;
  // what X still holds back against Y once this pair's lines have taken their share: the raw stock (millionths), as the database reads it
  let mentah = menahanKembaran(x, barisX) ? milliAman(barisX[0]!.stokDasar) * 1000n - tetapX : 0n;
  const ambang = (x.qtyPecahanBoleh ? 100n : 1000n) * isiTerkecil(barisX);
  const urut = [...kolam.values()].sort((a, b) => Math.min(...a.indeks) - Math.min(...b.indeks));
  const blok = new Map<number, BarisKeranjang[]>();
  const buang = new Set<number>();
  let sisaSisa = false;
  for (const kl of urut) {
    // every plain line of the pool counts, and a valid pair of halves counts as one unit
    const unit = kl.polos.reduce((a, i) => a + milliAman(baris[i]!.qty), 0n) + (kl.separuh ? 1000n : 0n);
    kl.indeks.forEach((i) => buang.add(i));
    const keluar: BarisKeranjang[] = [];
    const baru = (row: BarisKatalog, item: ItemKembaran, q: bigint, lebih: Partial<BarisKeranjang> = {}): BarisKeranjang => ({
      barangId: row.barangId, satuanJualId: row.satuanJualId, tokoId: item.tokoId, qty: teksQtyMilli(q), hargaManual: null, ...lebih,
    });
    const dasar = unit * kl.isi;   // millionths of a base unit
    const pecahan = x.qtyPecahanBoleh;
    let unitX = 0n;
    let unitY = 0n;
    let separuh: BarisKeranjang[] = [];
    if (dasar <= rest) {
      unitX = unit;
      rest -= dasar;
      mentah -= dasar;
    } else {
      const langkah = pecahan ? 100n : 1000n;
      let utuh = rest / kl.isi;
      utuh -= utuh % langkah;
      if (utuh > unit) utuh = unit;
      // an item without fractions is sold in whole base units, so each part must be whole too (a unit of isi 2.5: 3 units are 7.5):
      // X's share is lowered until both are; when no cut is valid X gets none of this unit
      const sah = (u: bigint): boolean => (x.qtyPecahanBoleh || (u * kl.isi) % SKALA === 0n) && (y.qtyPecahanBoleh || ((unit - u) * kl.isi) % SKALA === 0n);
      while (utuh > 0n && !sah(utuh)) utuh -= langkah;
      if (!sah(utuh)) utuh = 0n;
      const sisaMikro = rest - utuh * kl.isi;
      unitX = utuh;
      unitY = unit - utuh;
      let isi = false;
      if (sisaMikro > 0n && unitY >= 1000n && !pecahan && !y.qtyPecahanBoleh && kl.isi > 1000n && kl.isi % 1000n === 0n && sisaMikro % SKALA === 0n) {
        const kecilX = barisX.find((r) => milliAman(r.isi) === 1000n);
        const kecilY = barisY.find((r) => milliAman(r.isi) === 1000n);
        const hargaX = hargaUntuk(kl.rowX, opsi.tingkat(x.tokoId)).harga;
        const hargaY = hargaUntuk(kl.rowY, opsi.tingkat(y.tokoId)).harga;
        if (kecilX && kecilY && hargaX !== null && hargaY !== null) {
          const n = kl.isi / 1000n;              // base units in one selling unit
          const a = sisaMikro / SKALA;           // base units of old stock left
          separuh = [
            baru(kecilX, x, a * 1000n, { hargaManual: { harga: bagiBulatAtas(hargaX, n) }, bagiKembaran: true, hargaBagi: { besar: kl.rowX.satuanJualId, tingkat: opsi.tingkat(x.tokoId), harga: hargaX } }),
            baru(kecilY, y, (n - a) * 1000n, { hargaManual: { harga: bagiBulatAtas(hargaY, n) }, bagiKembaran: true, hargaBagi: { besar: kl.rowY.satuanJualId, tingkat: opsi.tingkat(y.tokoId), harga: hargaY } }),
          ];
          unitY -= 1000n;
          isi = true;
          rest = 0n;
          mentah -= utuh * kl.isi + sisaMikro;
        }
      }
      if (!isi) {
        rest -= utuh * kl.isi;
        mentah -= utuh * kl.isi;
        // what is left would still hold Y back in the database: the cashier is told
        if (unitY > 0n && mentah > 0n && mentah >= ambang) sisaSisa = true;
      }
    }
    if (unitX > 0n) keluar.push(baru(kl.rowX, x, unitX));
    if (unitY > 0n) keluar.push(baru(kl.rowY, y, unitY, unitX > 0n || separuh.length ? { bagiKembaran: true } : {}));
    keluar.push(...separuh);
    // an unchanged line stays the same object
    const lama = kl.indeks.map((i) => baris[i]!);
    blok.set(Math.min(...kl.indeks), keluar.map((n) => lama.find((o) => tandaPenuh(o) === tandaPenuh(n)) ?? n));
  }

  const hasil: BarisKeranjang[] = [];
  baris.forEach((b, i) => {
    const isi = blok.get(i);
    if (isi) hasil.push(...isi);
    else if (!buang.has(i)) hasil.push(b);
  });
  // a Y line (or half) made or changed: the Y lines of the pair now against before
  const yTanda = (l: readonly BarisKeranjang[]) => l.filter((b) => b.barangId === y.id).map(tanda).sort().join(",");
  const yBaru = hasil.some((b) => b.barangId === y.id);
  return { baris: hasil, terbagi: yBaru && yTanda(hasil) !== yTanda(asal), sisa: sisaSisa };
}

/**
 * The two halves of a unit filled from both carry the big unit's list price and tier they were priced from. When the tier of their
 * store's part changes, or the catalogue's list price of the big unit is not that price any more (a refresh after a price change),
 * the price of a half is worked out again from the big unit as it is now. Quantities are never touched here.
 */
export function hargaiUlangBagi(k: Keranjang, sumber: Pick<SumberKembaran, "barisSatuan">, tingkat: (tokoId: string) => TingkatHarga): { keranjang: Keranjang; berubah: boolean } {
  let berubah = false;
  const baris = k.baris.map((b) => {
    if (!b.hargaBagi) return b;
    const t = tingkat(b.tokoId);
    const besar = sumber.barisSatuan(b.hargaBagi.besar);
    const isi = besar ? milliAman(besar.isi) : 0n;
    const harga = besar ? hargaUntuk(besar, t).harga : null;
    if (!besar || harga === null || isi <= 0n || isi % 1000n !== 0n) return b;
    if (t === b.hargaBagi.tingkat && harga === b.hargaBagi.harga) return b;
    berubah = true;
    return { ...b, hargaManual: { harga: bagiBulatAtas(harga, isi / 1000n) }, hargaBagi: { besar: b.hargaBagi.besar, tingkat: t, harga } };
  });
  return berubah ? { keranjang: { ...k, baris }, berubah } : { keranjang: k, berubah };
}
