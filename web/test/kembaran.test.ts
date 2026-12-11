// Old stock first, the cart's pure part (data/kembaran.ts): the twin pairs, the old stock that can be sold, the one result per pair for
// the search, and the split of a pair's quantity into an old-stock (X) line and a twin (Y) line. Every item, code and number is invented.
import { describe, expect, it } from "vitest";
import type { BarisKatalog } from "../src/data/jenis.ts";
import {
  hargaiUlangBagi, type ItemKembaran, lepasBagi, pasanganKembaran, rapikanKembaran, type SumberKembaran, stokLamaDasar, tampilKembaran,
} from "../src/data/kembaran.ts";
import { type BarisKeranjang, hitungKeranjang, keranjangKosong, muatanNota, tambahBaris } from "../src/data/keranjang.ts";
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
  it("an item with fractions sells what is above 0", () => {
    expect(stokLamaDasar({ qtyPecahanBoleh: true, aktif: true }, baris("200.500", "1"))).toBe(200_500n);
    expect(stokLamaDasar({ qtyPecahanBoleh: true, aktif: true }, baris("0.050", "1"))).toBe(50n);
    expect(stokLamaDasar({ qtyPecahanBoleh: true, aktif: true }, baris("0", "1"))).toBe(0n);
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
