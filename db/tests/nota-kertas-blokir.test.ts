// [rev 3.56] The paper nota and "Stok minus: Blokir" (spec 4.5 simpan_nota_kertas; re-check 2, finding kN-2). A paper nota
// records a sale that already happened, so it is never refused for stock (step 15 leaves it out). In a Blokir store that
// would let a senior alone sell below zero with an approval of their own, so there a paper nota that takes any item below
// zero is entered only on an approval decided by the pemilik of that store. Every name here is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { type Jawaban, KASIR, PEMILIK, SENIOR, TOKO2, W0, aksi, aksiOk, isiUji, kunciBaru } from "./isi-uji.ts";
import { isiStok, muatanNota } from "./jual-bantu.ts";
import { mintaSetuju } from "./saldo-bantu.ts";

let db: DbUji;
let k: pg.Client;
const HARI = "2027-02-03";
const jam = (m: number) => ({ waktu: `2027-02-03T03:${String(m).padStart(2, "0")}:00.000Z` });
const HARGA = 130000;

/** An invented item of Toko kedua with `qty` lembar in stock at cost 90.000. */
async function barang(kode: string, qty: string) {
  const b = await aksiOk(k, PEMILIK, TOKO2, "simpan_barang", { versi: 1, barang: { id: null, kode, nama: `Papan uji ${kode}`, kategori: "Uji",
    satuan_dasar: "lembar" }, satuan: [{ id: null, satuan: "lembar", isi: "1" }] }, { waktu: W0 });
  const s = b.data.satuan[0].id as string;
  await aksiOk(k, PEMILIK, TOKO2, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: s, tingkat: "standar", harga: HARGA }] }, { waktu: W0 });
  await isiStok(k, TOKO2, b.data.barang.id, qty, 90000);
  return { barang_id: b.data.barang.id as string, satuan_jual_id: s, kode };
}
/** A paper nota of `qty` lembar entered by `pengetik`, its approval asked by `pengetik` and decided by `pemutus`. */
async function kertas(pengetik: string, pemutus: string, nomor: string, b: { barang_id: string; satuan_jual_id: string }, qty: string, m: number): Promise<Jawaban> {
  const total = Number(qty) * HARGA;
  const kunci = kunciBaru();
  const setuju = await mintaSetuju(k, pengetik, TOKO2, "nota_kertas", { total_tampil: total, nomor_kertas: nomor, tanggal_kertas: HARI,
    kunci_perangkat: kunci, pelanggan_id: null }, jam(m), "disetujui", pemutus);
  const { versi: _v, ...nota } = muatanNota({ bayar: "transfer", baris: [{ barang_id: b.barang_id, satuan_jual_id: b.satuan_jual_id, qty }] }, total);
  return aksi(k, pengetik, TOKO2, "simpan_nota_kertas", { versi: 1, nomor_kertas: nomor, tanggal_kertas: HARI, persetujuan_id: setuju, nota }, { ...jam(m), kunci });
}
const buku = async (id: string) => (await k.query(`SELECT (SELECT coalesce(sum(qty), 0)::text FROM mutasi_stok WHERE barang_id = $1) AS buku,
  (SELECT coalesce(sum(qty_sisa), 0)::text FROM lapisan_stok WHERE barang_id = $1) AS lapis`, [id])).rows[0];
const adaNota = async (nomor: string) => (await k.query("SELECT count(*)::int AS n FROM nota WHERE toko_id = $1 AND nomor = $2", [TOKO2, nomor])).rows[0].n;
const atur = (stokMinus: "blokir" | "peringatan", m: number) => aksiOk(k, PEMILIK, TOKO2, "simpan_toko", { versi: 1, stok_minus: stokMinus }, jam(m));

beforeAll(async () => {
  db = await isiUji("nota_kertas_blokir");
  k = db.klien;
  await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: SENIOR, peran: "kasir_senior" }, { waktu: W0 });
  await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: KASIR, peran: "kasir" }, { waktu: W0 });
  await atur("blokir", 0);
});
afterAll(async () => {
  await db?.tutup();
});

describe("Blokir store: a paper nota that takes an item below zero needs the owner's approval", () => {
  it("a senior's own approval: PERSETUJUAN_SENDIRI_DILARANG {sebab: 'stok_kurang', baris}, nothing is saved and the stock stays", async () => {
    const b = await barang("KB-A", "3");
    const j = await kertas(SENIOR, SENIOR, "BUKU-A1", b, "20", 2);
    expect([j.ok, j.kode], JSON.stringify(j)).toEqual([false, "PERSETUJUAN_SENDIRI_DILARANG"]);
    expect(j.rincian).toMatchObject({ jenis_aksi: "nota_kertas", diputuskan_oleh: SENIOR, sebab: "stok_kurang",
      baris: [{ barang_id: b.barang_id, kode: "KB-A", kurang: "17.000" }] });
    expect(await adaNota("BUKU-A1")).toBe(0);
    expect(await buku(b.barang_id)).toEqual({ buku: "3.000", lapis: "3.000" });
    // the refusal rolled the use back: the approval is not marked as used
    expect((await k.query("SELECT count(*)::int AS n FROM permintaan_persetujuan WHERE toko_id = $1 AND jenis_baris = 'dipakai' AND jenis_aksi = 'nota_kertas'", [TOKO2])).rows[0].n).toBe(0);
  });

  it("a cashier's request approved by a senior: refused the same way", async () => {
    const b = await barang("KB-B", "3");
    const j = await kertas(KASIR, SENIOR, "BUKU-B1", b, "5", 4);
    expect([j.ok, j.kode], JSON.stringify(j)).toEqual([false, "PERSETUJUAN_SENDIRI_DILARANG"]);
    expect(j.rincian).toMatchObject({ sebab: "stok_kurang", diputuskan_oleh: SENIOR, baris: [{ kode: "KB-B", kurang: "2.000" }] });
    expect(await adaNota("BUKU-B1")).toBe(0);
    expect(await buku(b.barang_id)).toEqual({ buku: "3.000", lapis: "3.000" });
  });

  it("approved by the owner: saved with the STOK_MINUS warning; 3 in stock, 20 sold, the book says -17", async () => {
    const b = await barang("KB-C", "3");
    const j = await kertas(KASIR, PEMILIK, "BUKU-C1", b, "20", 6);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota.total).toBe(20 * HARGA);
    expect(j.peringatan?.map((p: { kode: string }) => p.kode)).toContain("STOK_MINUS");
    expect(await buku(b.barang_id)).toEqual({ buku: "-17.000", lapis: "0.000" });
  });

  it("not short: a senior's own approval enters the paper nota as before", async () => {
    const b = await barang("KB-D", "3");
    const j = await kertas(SENIOR, SENIOR, "BUKU-D1", b, "2", 8);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(await buku(b.barang_id)).toEqual({ buku: "1.000", lapis: "1.000" });
  });

  it("exactly the stock (3 of 3) is not short", async () => {
    const b = await barang("KB-E", "3");
    const j = await kertas(SENIOR, SENIOR, "BUKU-E1", b, "3", 10);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(await buku(b.barang_id)).toEqual({ buku: "0.000", lapis: "0.000" });
  });
});

describe("Peringatan store: the paper nota keeps its rule", () => {
  it("short, a senior's own approval: saved with the STOK_MINUS warning", async () => {
    const b = await barang("KB-F", "3");
    await atur("peringatan", 20);
    const j = await kertas(SENIOR, SENIOR, "BUKU-F1", b, "4", 21);
    await atur("blokir", 22);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.peringatan?.map((p: { kode: string }) => p.kode)).toContain("STOK_MINUS");
    expect(await buku(b.barang_id)).toEqual({ buku: "-1.000", lapis: "0.000" });
  });
});
