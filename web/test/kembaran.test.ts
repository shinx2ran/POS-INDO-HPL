// Old stock first, the cart's pure part (data/kembaran.ts): the twin pairs, the old stock that can be sold, the one result per pair for
// the search, and the split of a pair's quantity into an old-stock (X) line and a twin (Y) line. Every item, code and number is invented.
import { describe, expect, it } from "vitest";
import type { BarisKatalog } from "../src/data/jenis.ts";
import {
  hargaiUlangBagi, type ItemKembaran, ketikHarga, lepasAsalYatim, lepasBagi, menahanKembaran, pasanganKembaran, rapikanKembaran, type SumberKembaran, stokLamaDasar, tampilKembaran,
} from "../src/data/kembaran.ts";
import { asalBaris, type BarisKeranjang, hitungKeranjang, keranjangKosong, muatanNota, tambahBaris } from "../src/data/keranjang.ts";
import type { TingkatHarga } from "../src/data/jenis.ts";

const TX = "toko-x";
const TY = "toko-y";
const X = "item-x";
const Y = "item-y";

const item = (id: string, tokoId: string, o: Partial<ItemKembaran> = {}): ItemKembaran => ({ id, tokoId, kembaranId: null, qtyPecahanBoleh: false, aktif: true, ...o });
const satu = (barangId: string, satuanJualId: string, satuan: string, isi: string, harga: number, o: Partial<BarisKatalog> = {}): BarisKatalog => ({
  barangId, satuanJualId, kode: barangId === X ? "UJI-P" : "UJI", nama: "Papan Uji 12mm", kategori: null, satuanDasar: "lembar", tebalMm: null, ukuranLembar: null,
  satuan, isi, urutan: Number(isi), aktif: true, hargaStandar: harga, hargaTukang: null, hargaLangganan: null, stokDasar: "0", stokMinimum: null, qtyPecahanBoleh: false,
  kodeToqoo: null, namaToqoo: null, kembaranId: null, diubahTerakhir: "2027-01-03T00:00:00Z", ...o,
});
/** A catalogue of rows and the items (X names Y); `stokX` is X's stock. */
function katalogUji(rows: BarisKatalog[], opsi: { pecahan?: boolean; stokX?: string } = {}) {
  const stok = opsi.stokX ?? "0";
  const isi = rows.map((r) => (r.barangId === X ? { ...r, stokDasar: stok, qtyPecahanBoleh: !!opsi.pecahan } : { ...r, qtyPecahanBoleh: !!opsi.pecahan }));
  const items = [item(X, TX, { kembaranId: Y, qtyPecahanBoleh: !!opsi.pecahan }), item(Y, TY, { qtyPecahanBoleh: !!opsi.pecahan })];
  const sumber: SumberKembaran = {
    pasangan: () => pasanganKembaran(items),
    satuan: (id) => isi.filter((r) => r.barangId === id && r.aktif).sort((a, b) => a.urutan - b.urutan),
    barisSatuan: (sid) => isi.find((r) => r.satuanJualId === sid) ?? null,
  };
  return { sumber, rows: isi, items, satuan: (sid: string) => sumber.barisSatuan(sid) };
}
const garis = (sid: string, toko: string, barang: string, qty: string, o: Partial<BarisKeranjang> = {}): BarisKeranjang => ({ barangId: barang, satuanJualId: sid, tokoId: toko, qty, hargaManual: null, ...o });
const cart = (baris: BarisKeranjang[]) => ({ ...keranjangKosong("kunci-uji", "keranjang-uji"), baris });
const standar = () => "standar" as TingkatHarga;
const rapi = (k: ReturnType<typeof cart>, s: SumberKembaran, diubah?: number, tingkat: (t: string) => TingkatHarga = standar) => rapikanKembaran(k, s, { tingkat, ...(diubah === undefined ? {} : { diubah }) });
const ringkas = (b: readonly BarisKeranjang[]) => b.map((x) => [x.satuanJualId, x.qty, x.hargaManual?.harga ?? null]);

// a plain sheet item: one selling unit "lembar"; X 130.000, Y 133.000
const lembar = () => [satu(X, "x-lbr", "lembar", "1", 130_000), satu(Y, "y-lbr", "lembar", "1", 133_000)];
// a boxed item: "pcs" (isi 1) and "dus" (isi 10); X dus 125.000, Y dus 128.000
const dus = () => [
  satu(X, "x-pcs", "pcs", "1", 13_000), satu(X, "x-dus", "dus", "10", 125_000),
  satu(Y, "y-pcs", "pcs", "1", 13_500), satu(Y, "y-dus", "dus", "10", 128_000),
];

describe("pasanganKembaran", () => {
  it("pairs X with the twin it names, when both are in the catalogue and in different stores", () => {
    const a = item(X, TX, { kembaranId: Y });
    const b = item(Y, TY);
    expect(pasanganKembaran([a, b])).toEqual([{ x: a, y: b }]);
    // a cashier of one store holds one store's copy only: no pair, nothing changes for them
    expect(pasanganKembaran([b])).toEqual([]);
    expect(pasanganKembaran([a])).toEqual([]);
    // the same store is no pair; an item with no twin is none
    expect(pasanganKembaran([a, item(Y, TX)])).toEqual([]);
    expect(pasanganKembaran([item(X, TX), b])).toEqual([]);
    expect(pasanganKembaran([item(X, TX, { kembaranId: X })])).toEqual([]);
  });
});

describe("stokLamaDasar: the old stock that can be sold, in base units (thousandths)", () => {
  const baris = (stok: string, ...isi: string[]) => isi.map((i, n) => satu(X, `u${n}`, `u${i}`, i, 1000, { stokDasar: stok }));
  it("an item with fractions holds Y back from 0.1 of its smallest unit (steps of 0.1 unit), as the database does", () => {
    const pecah = { qtyPecahanBoleh: true, aktif: true };
    expect(stokLamaDasar(pecah, baris("200.500", "1"))).toBe(200_500n);
    expect(stokLamaDasar(pecah, baris("0.100", "1"))).toBe(100n);
    expect(menahanKembaran(pecah, baris("0.100", "1"))).toBe(true);
    // 0.05 m is less than a step of 0.1 of the smallest unit (1 m): no old stock
    expect(stokLamaDasar(pecah, baris("0.050", "1"))).toBe(0n);
    expect(menahanKembaran(pecah, baris("0.050", "1"))).toBe(false);
    expect(stokLamaDasar(pecah, baris("0", "1"))).toBe(0n);
    // smallest unit 100 (a roll): 10 m is a step, 9.9 m is not
    expect(menahanKembaran(pecah, baris("10", "100"))).toBe(true);
    expect(menahanKembaran(pecah, baris("9.900", "100"))).toBe(false);
  });
  it("an item without fractions: the RAW stock decides (0.7 against a smallest unit of 0.5 holds Y back), what a cart can take is whole units", () => {
    const kini = { qtyPecahanBoleh: false, aktif: true };
    expect(menahanKembaran(kini, baris("0.700", "0.5", "1"))).toBe(true);
    expect(stokLamaDasar(kini, baris("0.700", "0.5", "1"))).toBe(0n);
    expect(menahanKembaran(kini, baris("0.400", "0.5", "1"))).toBe(false);
    expect(menahanKembaran(kini, baris("7", "10"))).toBe(false);
    expect(menahanKembaran({ qtyPecahanBoleh: false, aktif: false }, baris("7", "1"))).toBe(false);
    expect(menahanKembaran(kini, [])).toBe(false);
  });
  it("an item without fractions sells whole base units, and only when they reach its smallest unit; never negative", () => {
    const kini = { qtyPecahanBoleh: false, aktif: true };
    expect(stokLamaDasar(kini, baris("200", "1", "10"))).toBe(200_000n);
    expect(stokLamaDasar(kini, baris("7.500", "1", "10"))).toBe(7_000n);
    expect(stokLamaDasar(kini, baris("0.500", "1"))).toBe(0n);
    expect(stokLamaDasar(kini, baris("-3", "1"))).toBe(0n);
    // sold by the dus (isi 10) only: 7 left cannot be sold, 25 can (whole base units, the database's rule)
    expect(stokLamaDasar(kini, baris("7", "10"))).toBe(0n);
    expect(stokLamaDasar(kini, baris("25", "10"))).toBe(25_000n);
    expect(stokLamaDasar({ qtyPecahanBoleh: false, aktif: false }, baris("25", "1"))).toBe(0n);
    expect(stokLamaDasar(kini, [])).toBe(0n);
  });
});

describe("tampilKembaran: one search result per pair", () => {
  it("shows X (marked old stock) while it has sellable stock, else Y", () => {
    const ada = katalogUji(lembar(), { stokX: "5" });
    const t1 = tampilKembaran(ada.sumber.pasangan(), (id) => ada.sumber.satuan(id));
    expect([...t1.ganti.entries()].map(([k, v]) => [k, v.id])).toEqual([[Y, X]]);
    expect([...t1.lama]).toEqual([X]);
    const habis = katalogUji(lembar(), { stokX: "0" });
    const t2 = tampilKembaran(habis.sumber.pasangan(), (id) => habis.sumber.satuan(id));
    expect([...t2.ganti.entries()].map(([k, v]) => [k, v.id])).toEqual([[X, Y]]);
    expect(t2.lama.size).toBe(0);
  });
  it("X sold only by the dus (isi 10) with 7 left is no old stock: Y is shown", () => {
    const k = katalogUji([satu(X, "x-dus", "dus", "10", 125_000), satu(Y, "y-dus", "dus", "10", 128_000)], { stokX: "7" });
    const t = tampilKembaran(k.sumber.pasangan(), (id) => k.sumber.satuan(id));
    expect(t.ganti.get(X)?.id).toBe(Y);
    expect(t.lama.size).toBe(0);
  });
  it("an item with fractions and 0.05 left shows Y; an item without fractions and 0.7 left (smallest unit 0.5) still shows X, as the database holds Y back", () => {
    const pecah = katalogUji([satu(X, "x-m", "meter", "1", 3_500), satu(Y, "y-m", "meter", "1", 3_700)], { stokX: "0.050", pecahan: true });
    expect(tampilKembaran(pecah.sumber.pasangan(), (id) => pecah.sumber.satuan(id)).ganti.get(X)?.id).toBe(Y);
    const utuh = katalogUji([satu(X, "x-s", "setengah", "0.5", 3_500), satu(X, "x-m", "meter", "1", 7_000), satu(Y, "y-s", "setengah", "0.5", 3_700)], { stokX: "0.700" });
    const t = tampilKembaran(utuh.sumber.pasangan(), (id) => utuh.sumber.satuan(id));
    expect(t.ganti.get(Y)?.id).toBe(X);
    expect(t.lama.has(X)).toBe(true);
  });
  it("leaves a pair alone when a store is not searched", () => {
    const k = katalogUji(lembar(), { stokX: "5" });
    expect(tampilKembaran(k.sumber.pasangan(), (id) => k.sumber.satuan(id), [TY]).ganti.size).toBe(0);
  });
});

describe("rapikanKembaran: the split by stock", () => {
  it("leaves a cart without a twin pair untouched (the same object)", () => {
    const k = katalogUji(lembar(), { stokX: "200" });
    const baris = [garis("z-1", "toko-z", "item-z", "3")];
    const c = cart(baris);
    const r = rapi(c, k.sumber);
    expect(r).toEqual({ keranjang: c, berubah: false, terbagi: false, sisa: false });
    expect(r.keranjang).toBe(c);
    // no pair at all (a cashier of one store)
    const satuToko: SumberKembaran = { ...k.sumber, pasangan: () => [] };
    expect(rapi(cart([garis("x-lbr", TX, X, "300")]), satuToko).berubah).toBe(false);
  });

  it("T up to the old stock: X only, one line, at X's own price", () => {
    const k = katalogUji(lembar(), { stokX: "200" });
    const c = cart([garis("x-lbr", TX, X, "150")]);
    expect(rapi(c, k.sumber).keranjang).toBe(c);
    // X 100 and Y 50 typed apart come together on X (150 in all is covered by the 200)
    const r = rapi(cart([garis("x-lbr", TX, X, "100"), garis("y-lbr", TY, Y, "50")]), k.sumber);
    expect(ringkas(r.keranjang.baris)).toEqual([["x-lbr", "150", null]]);
    expect(r.berubah).toBe(true);
    expect(r.terbagi).toBe(false);
  });

  it("no old stock: all of it on Y, at Y's own price (X lines move over)", () => {
    const k = katalogUji(lembar(), { stokX: "0" });
    const r = rapi(cart([garis("x-lbr", TX, X, "10")]), k.sumber);
    expect(r.keranjang.baris).toEqual([garis("y-lbr", TY, Y, "10")]);
    expect(r.terbagi).toBe(true);
  });

  it("the worked example: X has 200 at Rp 130.000, Y at Rp 133.000, 210 asked -> X 200 + Y 10, total Rp 27.330.000", () => {
    const k = katalogUji(lembar(), { stokX: "200" });
    const r = rapi(cart([garis("x-lbr", TX, X, "210")]), k.sumber);
    expect(r.berubah).toBe(true);
    expect(r.terbagi).toBe(true);
    expect(r.sisa).toBe(false);
    expect(ringkas(r.keranjang.baris)).toEqual([["x-lbr", "200", null], ["y-lbr", "10", null]]);
    expect(r.keranjang.baris.map((b) => b.tokoId)).toEqual([TX, TY]);
    const h = hitungKeranjang(r.keranjang, k.satuan);
    expect(h.harga.map((x) => x.harga)).toEqual([130_000, 133_000]);
    expect(h.total).toBe(200 * 130_000 + 10 * 133_000);
    expect(h.total).toBe(27_330_000);
    // the marks stay on the screen: nothing of them is sent
    expect(r.keranjang.baris[1]!.bagiKembaran).toBe(true);
    const muat = muatanNota(r.keranjang, h, { mintaCetak: false, perangkat: null });
    expect(JSON.stringify(muat)).not.toMatch(/bagiKembaran|hargaBagi/);
  });

  it("is idempotent: a cart made right comes back as it is", () => {
    const k = katalogUji(lembar(), { stokX: "200" });
    const satu1 = rapi(cart([garis("x-lbr", TX, X, "210")]), k.sumber);
    const dua = rapi(satu1.keranjang, k.sumber);
    expect(dua.berubah).toBe(false);
    expect(dua.keranjang).toBe(satu1.keranjang);
    expect(dua.terbagi).toBe(false);
  });

  it("adding to the pair adds to its quantity: X 205 with Y 10 is 215 in all", () => {
    const k = katalogUji(lembar(), { stokX: "200" });
    const r1 = rapi(cart([garis("x-lbr", TX, X, "210")]), k.sumber);
    const tambah = { ...r1.keranjang, baris: tambahBaris(r1.keranjang.baris, { barangId: X, satuanJualId: "x-lbr", tokoId: TX, qty: "5" }) };
    expect(ringkas(rapi(tambah, k.sumber).keranjang.baris)).toEqual([["x-lbr", "200", null], ["y-lbr", "15", null]]);
  });

  it("typing a quantity in a line of the pair is the pair's quantity: the parts the split made are made again, not added", () => {
    const k = katalogUji(lembar(), { stokX: "200" });
    const r1 = rapi(cart([garis("x-lbr", TX, X, "210")]), k.sumber).keranjang;   // X 200, Y 10
    const ubah = (i: number, q: string) => ({ ...r1, baris: r1.baris.map((b, j) => (j === i ? { ...b, qty: q } : b)) });
    expect(ringkas(rapi(ubah(0, "300"), k.sumber, 0).keranjang.baris)).toEqual([["x-lbr", "200", null], ["y-lbr", "100", null]]);
    // less than the old stock: the Y line goes
    expect(ringkas(rapi(ubah(0, "150"), k.sumber, 0).keranjang.baris)).toEqual([["x-lbr", "150", null]]);
    // the cashier's own number in the Y line: X keeps its 200 and Y is what was typed
    expect(ringkas(rapi(ubah(1, "15"), k.sumber, 1).keranjang.baris)).toEqual([["x-lbr", "200", null], ["y-lbr", "15", null]]);
  });

  it("a number typed on the Y line is that line's own quantity: X 200 + Y 10, type 50 on Y -> X 200 + Y 50; the Y line gone leaves X 200 alone", () => {
    const k = katalogUji(lembar(), { stokX: "200" });
    const r1 = rapi(cart([garis("x-lbr", TX, X, "210")]), k.sumber).keranjang;   // X 200, Y 10
    const ubah = (i: number, q: string) => ({ ...r1, baris: r1.baris.map((b, j) => (j === i ? { ...b, qty: q } : b)) });
    const y50 = rapi(ubah(1, "50"), k.sumber, 1);
    expect(ringkas(y50.keranjang.baris)).toEqual([["x-lbr", "200", null], ["y-lbr", "50", null]]);
    expect(hitungKeranjang(y50.keranjang, k.satuan).total).toBe(200 * 130_000 + 50 * 133_000);
    // typed again on X afterwards: that is the pair's TOTAL again, the Y 50 is made again from it
    const x250 = { ...y50.keranjang, baris: y50.keranjang.baris.map((b, j) => (j === 0 ? { ...b, qty: "250" } : b)) };
    expect(ringkas(rapi(x250, k.sumber, 0).keranjang.baris)).toEqual([["x-lbr", "200", null], ["y-lbr", "50", null]]);
    const x150 = { ...y50.keranjang, baris: y50.keranjang.baris.map((b, j) => (j === 0 ? { ...b, qty: "150" } : b)) };
    expect(ringkas(rapi(x150, k.sumber, 0).keranjang.baris)).toEqual([["x-lbr", "150", null]]);
    // the Y line removed: X 200 alone is a cart made right
    const sendiri = { ...r1, baris: [r1.baris[0]!] };
    expect(rapi(sendiri, k.sumber).keranjang).toBe(sendiri);
  });

  it("the same rule with halves (dus isi 10, 7 pieces of old stock, 2 dus: Y dus 1 + X 7 pcs + Y 3 pcs): X typed is the total, Y typed is its own", () => {
    const k = katalogUji(dus(), { stokX: "7" });
    const r1 = rapi(cart([garis("x-dus", TX, X, "2")]), k.sumber).keranjang;
    expect(ringkas(r1.baris)).toEqual([["y-dus", "1", null], ["x-pcs", "7", 12_500], ["y-pcs", "3", 12_800]]);
    const ubah = (i: number, q: string) => ({ ...r1, baris: r1.baris.map((b, j) => (j === i ? { ...b, qty: q } : b)) });
    // 3 typed on the X half: that half's own quantity, nothing is dropped. Y dus 1 + X 3 + Y 3 pieces are 16 pieces in all, split by the
    // 7 pieces of old stock again (the pool of the dus first, as its line is first): 1 dus filled from both (7 + 3), the other 6 pieces from Y
    const x3 = rapi(ubah(1, "3"), k.sumber, 1);
    expect(ringkas(x3.keranjang.baris)).toEqual([["x-pcs", "7", 12_500], ["y-pcs", "3", 12_800], ["y-pcs", "6", null]]);
    expect(hitungKeranjang(x3.keranjang, k.satuan).total).toBe(7 * 12_500 + 3 * 12_800 + 6 * 13_500);
    expect(rapi(x3.keranjang, k.sumber).keranjang).toBe(x3.keranjang);
    // 3 typed on the Y dus line: its own quantity; the halves stay (1 dus filled from both) -> Y dus 3 + the halves
    const y3 = rapi(ubah(0, "3"), k.sumber, 0);
    expect(ringkas(y3.keranjang.baris)).toEqual([["y-dus", "3", null], ["x-pcs", "7", 12_500], ["y-pcs", "3", 12_800]]);
    expect(hitungKeranjang(y3.keranjang, k.satuan).total).toBe(3 * 128_000 + 7 * 12_500 + 3 * 12_800);
    // 4 typed on the Y half: that half's own quantity (7 + 4 + the dus' 10 = 21 pieces in all), then the pair is split by stock again: the 7 old pieces fill the dus, Y gives the rest
    expect(ringkas(rapi(ubah(2, "4"), k.sumber, 2).keranjang.baris)).toEqual([["x-pcs", "7", 12_500], ["y-pcs", "3", 12_800], ["y-pcs", "11", null]]);
  });

  it("a number typed on a plain X line is the total of THAT unit's pool only: X pcs 190 + 3 dus, type 195 on the pcs line, the dus pool keeps its 3 dus", () => {
    const k = katalogUji(dus(), { stokX: "200" });
    const r0 = rapi(cart([garis("x-pcs", TX, X, "190")]), k.sumber).keranjang;
    const r1 = rapi({ ...r0, baris: tambahBaris(r0.baris, garis("x-dus", TX, X, "3")) }, k.sumber).keranjang;
    expect(ringkas(r1.baris)).toEqual([["x-pcs", "190", null], ["x-dus", "1", null], ["y-dus", "2", null]]);
    const r2 = rapi({ ...r1, baris: r1.baris.map((b, j) => (j === 0 ? { ...b, qty: "195" } : b)) }, k.sumber, 0);
    expect(ringkas(r2.keranjang.baris)).toEqual([["x-pcs", "195", null], ["y-dus", "2", null], ["x-pcs", "5", 12_500], ["y-pcs", "5", 12_800]]);
    expect(hitungKeranjang(r2.keranjang, k.satuan).total).toBe(195 * 13_000 + 5 * 12_500 + 5 * 12_800 + 2 * 128_000);
    expect(hitungKeranjang(r2.keranjang, k.satuan).total).toBe(2_917_500);
    expect(rapi(r2.keranjang, k.sumber).keranjang).toBe(r2.keranjang);
    // typed on the X dus line: only the dus pool is made again (5 dus: X pcs 190 stays, old stock 10 -> X dus 1 + Y dus 4)
    const r3 = rapi({ ...r1, baris: r1.baris.map((b, j) => (j === 1 ? { ...b, qty: "5" } : b)) }, k.sumber, 1);
    expect(ringkas(r3.keranjang.baris)).toEqual([["x-pcs", "190", null], ["x-dus", "1", null], ["y-dus", "4", null]]);
  });

  it("an item without fractions whose unit has a decimal isi (a roll of 2.5): both parts of the split are whole base units", () => {
    const rows = [satu(X, "x-rol", "rol", "2.5", 100_000), satu(Y, "y-rol", "rol", "2.5", 110_000)];
    const k = katalogUji(rows, { stokX: "8" });
    const r = rapi(cart([garis("x-rol", TX, X, "4")]), k.sumber);
    expect(ringkas(r.keranjang.baris)).toEqual([["x-rol", "2", null], ["y-rol", "2", null]]);
    expect(rapi(r.keranjang, k.sumber).keranjang).toBe(r.keranjang);
    // stock 7: 2 rolls (5) is the largest whole cut; stock 2: no cut gives whole parts below 1 roll -> X gets none
    expect(ringkas(rapi(cart([garis("x-rol", TX, X, "4")]), katalogUji(rows, { stokX: "7" }).sumber).keranjang.baris)).toEqual([["x-rol", "2", null], ["y-rol", "2", null]]);
    expect(ringkas(rapi(cart([garis("x-rol", TX, X, "1")]), katalogUji(rows, { stokX: "2" }).sumber).keranjang.baris)).toEqual([["y-rol", "1", null]]);
    // 3 rolls is 7.5 base units: not a quantity the database takes, so X is not given a cut that makes a part of it
    expect(ringkas(rapi(cart([garis("x-rol", TX, X, "2")]), katalogUji(rows, { stokX: "8" }).sumber).keranjang.baris)).toEqual([["x-rol", "2", null]]);
  });

  it("an item with fractions: 2.55 m of old stock, 3 m asked -> X 2.5 + Y 0.5 and no leftover message (0.05 m does not hold Y back)", () => {
    const rows = [satu(X, "x-m", "meter", "1", 3_500, { qtyPecahanBoleh: true }), satu(Y, "y-m", "meter", "1", 3_700, { qtyPecahanBoleh: true })];
    const k = katalogUji(rows, { stokX: "2.550", pecahan: true });
    const r = rapi(cart([garis("x-m", TX, X, "3")]), k.sumber);
    expect(ringkas(r.keranjang.baris)).toEqual([["x-m", "2.5", null], ["y-m", "0.5", null]]);
    expect(r.sisa).toBe(false);
    expect(r.terbagi).toBe(true);
  });

  it("an item without fractions, 0.7 left against a smallest unit of 0.5: it cannot be sold in whole units, Y holds the lot, and the cashier is told", () => {
    const rows = [satu(X, "x-s", "setengah", "0.5", 3_500), satu(X, "x-m", "meter", "1", 7_000), satu(Y, "y-s", "setengah", "0.5", 3_700), satu(Y, "y-m", "meter", "1", 7_400)];
    const k = katalogUji(rows, { stokX: "0.700" });
    const r = rapi(cart([garis("x-m", TX, X, "2")]), k.sumber);
    expect(ringkas(r.keranjang.baris)).toEqual([["y-m", "2", null]]);
    expect(r.sisa).toBe(true);
  });

  it("splits again by the new stock (the stock changed under a refused save)", () => {
    const k = katalogUji(lembar(), { stokX: "200" });
    const r1 = rapi(cart([garis("x-lbr", TX, X, "210")]), k.sumber).keranjang;
    const menipis = katalogUji(lembar(), { stokX: "150" });
    const r2 = rapi(r1, menipis.sumber);
    expect(ringkas(r2.keranjang.baris)).toEqual([["x-lbr", "150", null], ["y-lbr", "60", null]]);
    expect(r2.terbagi).toBe(true);
    // the old stock came back: the Y line goes back to X
    const penuh = katalogUji(lembar(), { stokX: "500" });
    expect(ringkas(rapi(r1, penuh.sumber).keranjang.baris)).toEqual([["x-lbr", "210", null]]);
  });

  it("a unit the twin does not have, and a price the cashier typed, are never moved or repriced", () => {
    const k = katalogUji([...lembar(), satu(X, "x-pak", "pak", "5", 600_000)], { stokX: "200" });
    // the X-only unit stays on X (it takes 5 of the old stock); the rest of the lembar splits on what is left
    const r = rapi(cart([garis("x-pak", TX, X, "1"), garis("x-lbr", TX, X, "198")]), k.sumber);
    expect(ringkas(r.keranjang.baris)).toEqual([["x-pak", "1", null], ["x-lbr", "195", null], ["y-lbr", "3", null]]);
    // a hand price on an X line keeps its line and its price; it counts as sold old stock
    const m = rapi(cart([garis("x-lbr", TX, X, "50", { hargaManual: { harga: 120_000 } }), garis("x-lbr", TX, X, "200")]), k.sumber);
    expect(ringkas(m.keranjang.baris)).toEqual([["x-lbr", "50", 120_000], ["x-lbr", "150", null], ["y-lbr", "50", null]]);
    // a hand price on a Y line: kept, and the X line is not touched
    const y = rapi(cart([garis("x-lbr", TX, X, "200"), garis("y-lbr", TY, Y, "10", { hargaManual: { harga: 140_000 } })]), k.sumber);
    expect(y.berubah).toBe(false);
  });
});

describe("rapikanKembaran: a unit larger than the old stock left is filled from both (decision C)", () => {
  it("dus isi 10, X dus 125.000, Y dus 128.000, X has 7 pieces, 1 dus asked -> X 7 x 12.500 + Y 3 x 12.800 = 125.900", () => {
    const k = katalogUji(dus(), { stokX: "7" });
    const r = rapi(cart([garis("x-dus", TX, X, "1")]), k.sumber);
    expect(r.sisa).toBe(false);
    expect(r.terbagi).toBe(true);
    expect(ringkas(r.keranjang.baris)).toEqual([["x-pcs", "7", 12_500], ["y-pcs", "3", 12_800]]);
    expect(r.keranjang.baris.map((b) => b.tokoId)).toEqual([TX, TY]);
    const h = hitungKeranjang(r.keranjang, k.satuan);
    expect(h.harga.map((x) => x.harga)).toEqual([12_500, 12_800]);
    expect(h.total).toBe(7 * 12_500 + 3 * 12_800);
    expect(h.total).toBe(125_900);
    // idempotent, and the halves are not sent as such
    expect(rapi(r.keranjang, k.sumber).keranjang).toBe(r.keranjang);
    expect(JSON.stringify(muatanNota(r.keranjang, h, { mintaCetak: false, perangkat: null }))).not.toMatch(/bagiKembaran|hargaBagi/);
  });

  it("whole units first: 25 pieces left, 3 dus asked -> X 2 dus + X 5 pieces + Y 5 pieces", () => {
    const k = katalogUji(dus(), { stokX: "25" });
    const r = rapi(cart([garis("x-dus", TX, X, "3")]), k.sumber);
    expect(ringkas(r.keranjang.baris)).toEqual([["x-dus", "2", null], ["x-pcs", "5", 12_500], ["y-pcs", "5", 12_800]]);
  });

  it("rounds the price of a piece half up to whole rupiah", () => {
    const rows = [
      satu(X, "x-pcs", "pcs", "1", 13_000), satu(X, "x-dus", "dus", "10", 125_005),   // 12.500,5 -> 12.501
      satu(Y, "y-pcs", "pcs", "1", 13_500), satu(Y, "y-dus", "dus", "10", 128_004),   // 12.800,4 -> 12.800
    ];
    const k = katalogUji(rows, { stokX: "7" });
    const r = rapi(cart([garis("x-dus", TX, X, "1")]), k.sumber);
    expect(ringkas(r.keranjang.baris)).toEqual([["x-pcs", "7", 12_501], ["y-pcs", "3", 12_800]]);
  });

  it("prices the halves by the cart's tier of each store", () => {
    const rows = [
      satu(X, "x-pcs", "pcs", "1", 13_000), satu(X, "x-dus", "dus", "10", 125_000, { hargaTukang: 120_000 }),
      satu(Y, "y-pcs", "pcs", "1", 13_500), satu(Y, "y-dus", "dus", "10", 128_000),   // no tukang price: Standar
    ];
    const k = katalogUji(rows, { stokX: "7" });
    const r = rapi(cart([garis("x-dus", TX, X, "1")]), k.sumber, undefined, () => "tukang");
    expect(ringkas(r.keranjang.baris)).toEqual([["x-pcs", "7", 12_000], ["y-pcs", "3", 12_800]]);
    // the tier changes: the halves are priced again from the big unit
    const standarLagi = hargaiUlangBagi(r.keranjang, k.sumber, () => "standar");
    expect(standarLagi.berubah).toBe(true);
    expect(ringkas(standarLagi.keranjang.baris)).toEqual([["x-pcs", "7", 12_500], ["y-pcs", "3", 12_800]]);
    expect(hargaiUlangBagi(standarLagi.keranjang, k.sumber, () => "standar").berubah).toBe(false);
    // a tier cannot be mistaken for the cashier's price: the halves are marked
    expect(r.keranjang.baris.every((b) => b.hargaBagi && b.bagiKembaran)).toBe(true);
  });

  it("the halves are priced again when the list price of the big unit changes in the catalogue (a refresh), not only when the tier changes", () => {
    const k = katalogUji(dus(), { stokX: "7" });
    const r = rapi(cart([garis("x-dus", TX, X, "1")]), k.sumber).keranjang;
    expect(r.baris.map((b) => b.hargaBagi?.harga)).toEqual([125_000, 128_000]);
    expect(hargaiUlangBagi(r, k.sumber, standar).berubah).toBe(false);
    // the CV's dus goes to 130.000 and the old stock's to 126.000 in the catalogue
    const baru = katalogUji(dus().map((b) => (b.satuanJualId === "y-dus" ? { ...b, hargaStandar: 130_000 } : b.satuanJualId === "x-dus" ? { ...b, hargaStandar: 126_004 } : b)), { stokX: "7" });
    const h = hargaiUlangBagi(r, baru.sumber, standar);
    expect(h.berubah).toBe(true);
    expect(ringkas(h.keranjang.baris)).toEqual([["x-pcs", "7", 12_600], ["y-pcs", "3", 13_000]]);
    expect(h.keranjang.baris.map((b) => b.hargaBagi?.harga)).toEqual([126_004, 130_000]);
    expect(hitungKeranjang(h.keranjang, baru.satuan).total).toBe(7 * 12_600 + 3 * 13_000);
    expect(hargaiUlangBagi(h.keranjang, baru.sumber, standar).berubah).toBe(false);
  });

  it("a half the cashier changes (a quantity typed in it) turns both halves into plain lines again", () => {
    const k = katalogUji(dus(), { stokX: "7" });
    const r = rapi(cart([garis("x-dus", TX, X, "1")]), k.sumber).keranjang;
    const ubah = { ...r, baris: r.baris.map((b, j) => (j === 1 ? { ...b, qty: "4" } : b)) };   // Y half 3 -> 4
    const h = rapi(ubah, k.sumber, 1);
    // 7 + 4 pieces at the list price of a piece: X keeps the 7, the rest goes to Y
    expect(ringkas(h.keranjang.baris)).toEqual([["x-pcs", "7", null], ["y-pcs", "4", null]]);
    // a half left alone (its partner removed) is a plain line again at its list price
    const sendiri = rapi({ ...r, baris: [r.baris[1]!] }, k.sumber);
    expect(sendiri.keranjang.baris.map((b) => b.hargaManual)).toEqual([null]);
    expect(lepasBagi(r.baris[0]!).hargaManual).toBeNull();
  });

  it("X sold only by the dus with 7 left is no old stock: the dus is sold from Y, no fill from both", () => {
    const k = katalogUji([satu(X, "x-dus", "dus", "10", 125_000), satu(Y, "y-dus", "dus", "10", 128_000)], { stokX: "7" });
    const r = rapi(cart([garis("x-dus", TX, X, "1")]), k.sumber);
    expect(r.keranjang.baris).toEqual([garis("y-dus", TY, Y, "1")]);
    expect(r.sisa).toBe(false);
    expect(hitungKeranjang(r.keranjang, k.satuan).total).toBe(128_000);
  });

  it("no base unit on one side and old stock left that still holds Y back: X leftover stays unsold and the cashier is told", () => {
    // X sold by dus (10) and pak (4) only, 15 left: 1 dus on X, 5 left (more than a pak) cannot be filled from both
    const rows = [
      satu(X, "x-dus", "dus", "10", 125_000), satu(X, "x-pak", "pak", "4", 50_000),
      satu(Y, "y-dus", "dus", "10", 128_000), satu(Y, "y-pak", "pak", "4", 52_000),
    ];
    const k = katalogUji(rows, { stokX: "15" });
    const r = rapi(cart([garis("x-dus", TX, X, "2")]), k.sumber);
    expect(ringkas(r.keranjang.baris)).toEqual([["x-dus", "1", null], ["y-dus", "1", null]]);
    expect(r.sisa).toBe(true);
    expect(r.terbagi).toBe(true);
    // a leftover below X's smallest unit does not hold Y back: no message
    const k2 = katalogUji([satu(X, "x-dus", "dus", "10", 125_000), satu(Y, "y-dus", "dus", "10", 128_000)], { stokX: "25" });
    const r2 = rapi(cart([garis("x-dus", TX, X, "3")]), k2.sumber);
    expect(ringkas(r2.keranjang.baris)).toEqual([["x-dus", "2", null], ["y-dus", "1", null]]);
    expect(r2.sisa).toBe(false);
  });
});

describe("[rev 3.56] a price typed on a half of a unit filled from both", () => {
  // 1 dus with 7 pieces of old stock: X 7 x 12.500, Y 3 x 12.800
  const mulai = (stokX = "7") => { const k = katalogUji(dus(), { stokX }); return { k, r: rapi(cart([garis("x-dus", TX, X, "1")]), k.sumber).keranjang }; };
  const ketik = (k: ReturnType<typeof cart>, i: number, harga: number) => ({ ...k, baris: k.baris.map((b, j) => (j === i ? ketikHarga(b, harga) : b)) });
  const asal = (k: ReturnType<typeof cart>) => k.baris.map((b) => asalBaris(b));
  const lain = garis("z-1", "toko-z", "item-z", "2");

  it("the pair stays one dus: the other half keeps its price, both keep the dus they came from, the same cart object", () => {
    for (const i of [0, 1]) {
      const { k, r } = mulai();
      const t = { ...ketik(r, i, 12_000), baris: [...ketik(r, i, 12_000).baris, lain] };
      const h = rapi(t, k.sumber);
      expect(h).toMatchObject({ berubah: false, terbagi: false, sisa: false });
      expect(h.keranjang).toBe(t);
      expect(asal(t)).toEqual(["x-dus", "y-dus", null]);
      expect(t.baris[i]).not.toHaveProperty("hargaBagi");
    }
    // both typed; a price typed twice
    const { k, r } = mulai();
    const dua = ketik(ketik(ketik(r, 0, 12_000), 1, 12_100), 1, 12_050);
    expect(rapi(dua, k.sumber).keranjang).toBe(dua);
    // (another unit chosen on the line: lepasBagi) no dus, the typed price is the caller's to drop
    expect(lepasBagi(dua.baris[0]!)).toEqual(garis("x-pcs", TX, X, "7", { hargaManual: { harga: 12_000 } }));
    expect([asal(dua), ringkas(dua.baris)]).toEqual([["x-dus", "y-dus"], [["x-pcs", "7", 12_000], ["y-pcs", "3", 12_050]]]);
  });

  it("the dus is still counted against the old stock: one more dus, and one more piece, come from Y at their own price", () => {
    const { k, r } = mulai();
    const t = ketik(r, 1, 12_000);
    const h = rapi({ ...t, baris: [...t.baris, garis("x-dus", TX, X, "1"), garis("x-pcs", TX, X, "2")] }, k.sumber);
    expect(ringkas(h.keranjang.baris)).toEqual([["x-pcs", "7", 12_500], ["y-pcs", "3", 12_000], ["y-dus", "1", null], ["y-pcs", "2", null]]);
    expect(asal(h.keranjang)).toEqual(["x-dus", "y-dus", null, null]);
    expect(rapi(h.keranjang, k.sumber).keranjang).toBe(h.keranjang);
  });

  it("a number typed on the plain dus line makes only that pool again: the pair with the typed price stays whole", () => {
    // 27 pieces of old stock, 3 dus: X 2 dus, then X 7 + Y 3
    const k = katalogUji(dus(), { stokX: "27" });
    const r = rapi(cart([garis("x-dus", TX, X, "3")]), k.sumber).keranjang;
    expect(ringkas(r.baris)).toEqual([["x-dus", "2", null], ["x-pcs", "7", 12_500], ["y-pcs", "3", 12_800]]);
    const t = ketik(r, 2, 12_000);
    const h = rapi({ ...t, baris: t.baris.map((b, i) => (i === 0 ? { ...b, qty: "4" } : b)) }, k.sumber, 0);
    expect(ringkas(h.keranjang.baris)).toEqual([["x-dus", "2", null], ["y-dus", "2", null], ["x-pcs", "7", 12_500], ["y-pcs", "3", 12_000]]);
    expect(asal(h.keranjang)).toEqual([null, null, "x-dus", "y-dus"]);
  });

  it("a typed half that completes no dus any more keeps its price and names no dus; the half still at the dus price is a plain line", () => {
    const { k, r } = mulai();
    const t = ketik(r, 1, 12_000);
    const sendiri = rapi({ ...t, baris: [t.baris[1]!] }, katalogUji(dus(), { stokX: "0" }).sumber);
    expect([ringkas(sendiri.keranjang.baris), asal(sendiri.keranjang), sendiri.berubah]).toEqual([[["y-pcs", "3", 12_000]], [null], false]);
    // the quantity of the other half typed: 7 -> 6
    const ubah = rapi({ ...t, baris: t.baris.map((b, i) => (i === 0 ? { ...b, qty: "6" } : b)) }, k.sumber, 0);
    expect([ringkas(ubah.keranjang.baris), asal(ubah.keranjang)]).toEqual([[["x-pcs", "6", null], ["y-pcs", "3", 12_000]], [null, null]]);
  });

  it("the big unit switched off in one store: no half names a dus, a typed price stays", () => {
    const { r } = mulai();
    const mati = katalogUji(dus().map((b) => (b.satuanJualId === "y-dus" ? { ...b, aktif: false } : b)), { stokX: "7" });
    const dua = rapi(ketik(ketik(r, 0, 12_000), 1, 12_000), mati.sumber);
    expect([ringkas(dua.keranjang.baris), asal(dua.keranjang)]).toEqual([[["x-pcs", "7", 12_000], ["y-pcs", "3", 12_000]], [null, null]]);
  });

  it("the old stock moved: only after the database's refusal is the half at the dus price split again; the typed one stays", () => {
    const { r } = mulai();
    const t = ketik(r, 1, 12_000);
    const lima = katalogUji(dus(), { stokX: "5" });   // two of the 7 old pieces are gone
    expect(rapi(t, lima.sumber).keranjang).toBe(t);
    const h = rapikanKembaran(t, lima.sumber, { tingkat: standar, stokDitolak: true });
    expect(h.berubah).toBe(true);
    expect(ringkas(h.keranjang.baris)).toEqual([["x-pcs", "5", null], ["y-pcs", "2", null], ["y-pcs", "3", 12_000]]);
    expect(asal(h.keranjang)).toEqual([null, null, null]);
    // the typed half is the old stock's and more of it came back (9): the CV's 3 pieces go to X while they last
    const x = ketik(r, 0, 12_000);
    const naik = rapikanKembaran(x, katalogUji(dus(), { stokX: "9" }).sumber, { tingkat: standar, stokDitolak: true });
    expect(ringkas(naik.keranjang.baris)).toEqual([["x-pcs", "7", 12_000], ["x-pcs", "2", null], ["y-pcs", "1", null]]);
    // a refusal that leaving the pair would not end (the typed half takes more than there is): the pair stays
    const tetap = rapikanKembaran(x, lima.sumber, { tingkat: standar, stokDitolak: true });
    expect(tetap.keranjang).toBe(x);
    // the pair is not in the way: it stays, whatever the refusal was about
    expect(rapikanKembaran(t, katalogUji(dus(), { stokX: "7" }).sumber, { tingkat: standar, stokDitolak: true }).keranjang).toBe(t);
  });

  it("lepasAsalYatim: the dus counts only while the partner half is in the cart and the two make whole dus", () => {
    const { k, r } = mulai();
    const [satuKetik, duaKetik] = [ketik(r, 0, 13_000), ketik(ketik(r, 0, 13_000), 1, 13_500)];
    const nilai = (t: ReturnType<typeof cart>) => asal(lepasAsalYatim(t, k.sumber));
    // whole: the same cart object, one price typed or both
    for (const t of [r, satuKetik, duaKetik]) expect(lepasAsalYatim(t, k.sumber)).toBe(t);
    // the partner deleted; the typed price stays, the line is an ordinary one
    const sendiri = lepasAsalYatim({ ...satuKetik, baris: [satuKetik.baris[0]!] }, k.sumber);
    expect(sendiri.baris).toEqual([garis("x-pcs", TX, X, "7", { hargaManual: { harga: 13_000 } })]);
    // the typed half deleted: the one still at the split's price keeps its dus (the buyer pays the dus rate)
    const sisa = { ...satuKetik, baris: [satuKetik.baris[1]!] };
    expect(lepasAsalYatim(sisa, k.sumber)).toBe(sisa);
    // the partner in another unit, or a piece short, then right again
    const ganti = (t: ReturnType<typeof cart>, i: number, o: Partial<BarisKeranjang>) => ({ ...t, baris: t.baris.map((b, j) => (j === i ? { ...b, ...o } : b)) });
    expect(nilai({ ...satuKetik, baris: [satuKetik.baris[0]!, garis("y-dus", TY, Y, "1")] })).toEqual([null, null]);
    expect(nilai(ganti(duaKetik, 1, { qty: "2" }))).toEqual([null, null]);
    expect(nilai(ganti(ganti(duaKetik, 1, { qty: "2" }), 1, { qty: "3" }))).toEqual(["x-dus", "y-dus"]);
    // two whole dus (8 + 12), and 8 + 11
    expect(nilai(ganti(ganti(duaKetik, 0, { qty: "8" }), 1, { qty: "12" }))).toEqual(["x-dus", "y-dus"]);
    expect(nilai(ganti(ganti(duaKetik, 0, { qty: "8" }), 1, { qty: "11" }))).toEqual([null, null]);
    // plain pieces that happen to fill the dus are no partner half
    expect(nilai({ ...satuKetik, baris: [satuKetik.baris[0]!, garis("y-pcs", TY, Y, "3")] })).toEqual([null, null]);
    // the dus switched off in the catalogue is not judged here: the database's refusal says it (Kasir `lepasBesarMati`)
    const mati = katalogUji(dus().map((b) => ({ ...b, aktif: b.isi === "1" })), { stokX: "7" });
    expect(lepasAsalYatim(duaKetik, mati.sumber)).toBe(duaKetik);
  });

  it("the half of another item's dus is no partner, also when the units have the same name and the numbers fit", () => {
    const { k, r } = mulai();
    const lain = [satu("item-v", "v-pcs", "pcs", "1", 13_000), satu("item-v", "v-dus", "dus", "10", 125_000)];
    const v: SumberKembaran = { ...k.sumber,
      pasangan: () => [...k.sumber.pasangan(), { x: item("item-u", TX, { kembaranId: "item-v" }), y: item("item-v", TY) }],
      barisSatuan: (id) => k.sumber.barisSatuan(id) ?? lain.find((b) => b.satuanJualId === id) ?? null };
    const t = cart([ketik(r, 0, 13_000).baris[0]!, garis("v-pcs", TY, "item-v", "3", { hargaManual: { harga: 13_000 }, satuanAsal: "v-dus" })]);
    expect(asal(lepasAsalYatim(t, v))).toEqual([null, null]);
  });

  it("another tier: the half at the dus price follows it, the typed one does not", () => {
    const rows = dus().map((b) => (b.satuanJualId === "x-dus" ? { ...b, hargaTukang: 120_000 } : b));
    const k = katalogUji(rows, { stokX: "7" });
    const t = ketik(rapi(cart([garis("x-dus", TX, X, "1")]), k.sumber).keranjang, 1, 12_100);
    expect(ringkas(hargaiUlangBagi(t, k.sumber, () => "tukang").keranjang.baris)).toEqual([["x-pcs", "7", 12_000], ["y-pcs", "3", 12_100]]);
  });
});

describe("rapikanKembaran: an item that sells fractions", () => {
  it("is not filled from both: X is given its share in steps of 0.1 unit, the rest goes to Y", () => {
    const rows = [
      satu(X, "x-m", "meter", "1", 3_500, { qtyPecahanBoleh: true }), satu(X, "x-roll", "roll", "100", 300_000, { qtyPecahanBoleh: true }),
      satu(Y, "y-m", "meter", "1", 3_700, { qtyPecahanBoleh: true }), satu(Y, "y-roll", "roll", "100", 310_000, { qtyPecahanBoleh: true }),
    ];
    const k = katalogUji(rows, { stokX: "200.500", pecahan: true });
    // 210 m: X takes all the 200.5 m, Y the other 9.5 m
    const m = rapi(cart([garis("x-m", TX, X, "210")]), k.sumber);
    expect(ringkas(m.keranjang.baris)).toEqual([["x-m", "200.5", null], ["y-m", "9.5", null]]);
    expect(hitungKeranjang(m.keranjang, k.satuan).total).toBe(Math.round(200.5 * 3_500) + Math.round(9.5 * 3_700));
    // 3 rolls with 200.5 m left: 2 rolls on X (steps of 0.1 roll, no halves of a unit in pieces) and the other roll on Y; the 0.5 m left stays unsold
    const roll = rapi(cart([garis("x-roll", TX, X, "3")]), k.sumber);
    expect(ringkas(roll.keranjang.baris)).toEqual([["x-roll", "2", null], ["y-roll", "1", null]]);
    expect(roll.keranjang.baris.some((b) => b.hargaManual)).toBe(false);
    expect(roll.terbagi).toBe(true);
    expect(roll.sisa).toBe(true);
  });
});

describe("the twin of a pair in two stores: lines stay in order", () => {
  it("the Y line sits right after its X line, other lines keep their places", () => {
    const k = katalogUji(lembar(), { stokX: "10" });
    const lain = garis("z-1", "toko-z", "item-z", "2");
    const r = rapi(cart([lain, garis("x-lbr", TX, X, "30"), garis("z-2", "toko-z", "item-z", "1")]), k.sumber);
    expect(ringkas(r.keranjang.baris)).toEqual([["z-1", "2", null], ["x-lbr", "10", null], ["y-lbr", "20", null], ["z-2", "1", null]]);
  });
});
