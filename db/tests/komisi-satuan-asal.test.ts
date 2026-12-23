// [rev 3.56] The commission on a selling unit the till split over both stores (old stock first, 2.3.7): such a line names the
// big unit it came from (satuan_asal_id), and its commission base is the recipient's price of that unit per unit of the line,
// rounded as the buyer's split price is (5.3 step 14). The field changes the commission only. Every name here is invented.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BarisNotaMuatan } from "../../packages/kontrak/src/index.ts";
import type { DbUji } from "./hitung-bantu.ts";
import { CV, type Jawaban, KASIR, PEMILIK, PLG1, TOKO2, W0, aksi, aksiOk, isiUji } from "./isi-uji.ts";
import { type NotaUji, isiStok, muatanNota } from "./jual-bantu.ts";
import { jejakStok, zodTerima } from "./saldo-bantu.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
type Harga = Record<string, [isi: string, standar: number | null, tukang: number | null]>;
interface Brg { id: string; toko: string; sj: Record<string, string> }
let db: DbUji;
let k: pg.Client;
const o0 = { waktu: W0 };
/** 2027-02-03 10:00 WIB: both stores sell; the CV is PKP, store 2 is not */
const W2 = "2027-02-03T03:00:00.000Z";
const DUS: Harga = { pcs: ["1", 130000, 118000], dus: ["10", 1150000, 1100000] };
let A: Brg, X: Brg, Y: Brg;

async function buat(toko: string, kode: string, satuan: Harga, lain: J = {}): Promise<Brg> {
  const j = await aksiOk(k, PEMILIK, toko, "simpan_barang", { versi: 1, barang: { id: null, kode, nama: `Barang Uji ${kode}`, kategori: "Uji",
    satuan_dasar: "pcs", qty_pecahan_boleh: false, ...lain }, satuan: Object.entries(satuan).map(([s, [isi]]) => ({ satuan: s, isi })) }, o0);
  const b: Brg = { id: j.data.barang.id, toko, sj: Object.fromEntries((j.data.satuan as J[]).map((s) => [s.satuan, s.id])) };
  await aksiOk(k, PEMILIK, toko, "ubah_harga", { versi: 1, harga: Object.entries(satuan).flatMap(([s, [, standar, tukang]]) => [
    ...(standar === null ? [] : [{ satuan_jual_id: b.sj[s], tingkat: "standar", harga: standar }]),
    ...(tukang === null ? [] : [{ satuan_jual_id: b.sj[s], tingkat: "tukang", harga: tukang }])]) }, o0);
  await isiStok(k, toko, b.id, toko === TOKO2 ? "4" : "1000", 80000);
  return b;
}
type Baris = NotaUji["baris"][number] & { satuan_asal_id?: string | null };
const baris = (b: Brg, satuan: string, qty: string, harga: number | null = null, asal?: string | null): Baris => ({
  barang_id: b.id, satuan_jual_id: b.sj[satuan]!, qty, ...(harga === null ? {} : { harga_manual: { harga } }), ...(asal === undefined ? {} : { satuan_asal_id: asal }) });
/** One nota of the CV, with (jumlah) or without (null) the tukang as recipient. */
const jual = (b: Baris[], total: number, jumlah: number | null): Promise<Jawaban> =>
  aksi(k, KASIR, CV, "simpan_nota", muatanNota({ baris: b, bayar: "transfer", komisi: jumlah === null ? null : { penerima_id: PLG1, jumlah } }, total), { waktu: W2 });
/** What the database computes: the answer to a figure that is certainly wrong. */
async function hitung(b: Baris[], total: number): Promise<{ komisi: number; selisih: number }> {
  const j = await jual(b, total, 8_999_999_999_999);
  expect(j.kode, JSON.stringify(j)).toBe("KOMISI_BERUBAH");
  return j.rincian;
}
/** The two-store cart as the till splits 1 dus: 4 pcs of X (store 2) and 6 pcs of Y (CV), each at the dus price / 10. */
const belah = (x: Brg, y: Brg, asalX: string, asalY: string, komX: number, komY: number) => {
  const bagian = (b: Brg, asal: string, qty: string, total: number, jumlah: number) => {
    const { versi: _v, ...isi } = muatanNota({ baris: [baris(b, "pcs", qty, 115000, asal)], bayar: "transfer", komisi: { penerima_id: PLG1, jumlah } }, total);
    return { toko_id: b.toko, ...isi };
  };
  return aksi(k, KASIR, CV, "simpan_keranjang", { versi: 1, keranjang_id: randomUUID(),
    bagian: [bagian(x, asalX, "4", 460000, komX), bagian(y, asalY, "6", 690000, komY)] }, { waktu: W2 });
};
const komisiPer = (j: Jawaban) => Object.fromEntries((j.data.nota as J[]).map((n) => [n.toko_id, n.komisi?.jumlah ?? 0]));

beforeAll(async () => {
  db = await isiUji("komisi_satuan_asal");
  k = db.klien;
  await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: KASIR, peran: "kasir" }, o0);
  await aksiOk(k, PEMILIK, TOKO2, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: PLG1, tingkat_harga: "tukang", tempo_boleh: false,
    limit_tempo: 0, lama_tempo_hari: null }, o0);
  A = await buat(CV, "KSA-A", { ...DUS, pak: ["2", 250000, 235000], peti: ["12.5", 1500000, 1400000], krat: ["20", null, null] });
  Y = await buat(CV, "KSA-Y", DUS);
  X = await buat(TOKO2, "KSA-X", DUS, { kembaran_kode: "KSA-Y" });
});
afterAll(async () => {
  await db?.tutup();
});

describe("1 dus at 1,150,000 (Standar), the tukang's dus price 1,100,000", () => {
  it("filled from both stores (4 pcs + 6 pcs at 115,000): each nota stores its share of the dus difference", async () => {
    // base 1,100,000 / 10 = 110,000 a piece. Store 2 (not PKP): 4 x 5,000 = 20,000. CV (PKP): 6 x 5,000 = 30,000, without its PPN 27,027
    const j = await belah(X, Y, X.sj.dus!, Y.sj.dus!, 20000, 27027);
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    expect(komisiPer(j)).toEqual({ [TOKO2]: 20000, [CV]: 27027 });
    const n = await k.query("SELECT toko_id, total::int, komisi_penerima_id AS p, komisi_jumlah::int AS j FROM nota WHERE id = ANY ($1) ORDER BY toko_id",
      [(j.data.nota as J[]).map((x) => x.id)]);
    expect(n.rows).toEqual([{ toko_id: CV, total: 690000, p: PLG1, j: 27027 }, { toko_id: TOKO2, total: 460000, p: PLG1, j: 20000 }]);
  });

  it("in one store the split pieces earn exactly what the unsplit dus earns (45,045)", async () => {
    expect(await hitung([baris(A, "dus", "1")], 1150000)).toEqual({ komisi: 45045, selisih: 50000 });
    const pecah = [baris(A, "pcs", "4", 115000, A.sj.dus), baris(A, "pcs", "6", 115000, A.sj.dus)];
    expect(await hitung(pecah, 1150000)).toEqual({ komisi: 45045, selisih: 50000 });
    expect((await jual(pecah, 1150000, 45045)).data.nota.komisi).toEqual({ penerima_id: PLG1, jumlah: 45045 });
  });

  it("the split pieces no longer eat the commission of the other goods on the nota", async () => {
    // 50,000 (a whole dus) + 6 x 5,000 = 80,000, without its PPN 72,072
    expect(await hitung([baris(A, "dus", "1"), baris(A, "pcs", "6", 115000, A.sj.dus)], 1840000)).toEqual({ komisi: 72072, selisih: 80000 });
  });

  it("a line without the field (or with null) is computed as before: against the price of its own unit", async () => {
    const dulu = { komisi: 28829, selisih: 32000 };   // 50,000 + 6 x (115,000 - 118,000)
    expect(await hitung([baris(A, "dus", "1"), baris(A, "pcs", "6", 115000)], 1840000)).toEqual(dulu);
    expect(await hitung([baris(A, "dus", "1"), baris(A, "pcs", "6", 115000, null)], 1840000)).toEqual(dulu);
  });
});

describe("the base of the big unit", () => {
  it("no Tukang price on the dus: Standar is his price (decision 384), so the split dus earns 0 like the whole one, not 47,027", async () => {
    const harga: Harga = { pcs: ["1", 130000, 110000], dus: ["10", 1150000, null] };
    const y = await buat(CV, "KSA-LY", harga);
    const x = await buat(TOKO2, "KSA-LX", harga, { kembaran_kode: "KSA-LY" });
    const j = await belah(x, y, x.sj.dus!, y.sj.dus!, 0, 0);
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    expect(komisiPer(j)).toEqual({ [TOKO2]: 0, [CV]: 0 });
  });

  it("no price at all on the big unit: the line gives no difference", async () => {
    expect(await hitung([baris(A, "pcs", "1", 125000, A.sj.krat)], 125000)).toEqual({ komisi: 0, selisih: 0 });
  });

  it("rounds half up per unit of the line, as the buyer's split price does", async () => {
    // 1,000,005 / 10 = 100,000.5 -> 100,001; 1,000,004 / 10 = 100,000.4 -> 100,000
    const naik = await buat(CV, "KSA-R5", { pcs: ["1", 130000, null], dus: ["10", 1150000, 1000005] });
    const turun = await buat(CV, "KSA-R4", { pcs: ["1", 130000, null], dus: ["10", 1150000, 1000004] });
    expect((await hitung([baris(naik, "pcs", "3", 115000, naik.sj.dus)], 345000)).selisih).toBe(3 * (115000 - 100001));
    expect((await hitung([baris(turun, "pcs", "3", 115000, turun.sj.dus)], 345000)).selisih).toBe(3 * (115000 - 100000));
  });

  it("a line in a middle unit takes its own share of the big unit (a pak of 2 out of a dus of 10)", async () => {
    expect((await hitung([baris(A, "pak", "1", 230000, A.sj.dus)], 230000)).selisih).toBe(230000 - 220000);
  });
});

describe("the field itself", () => {
  it("must be an active unit of the same item with a whole isi above the line's: SATUAN_TIDAK_VALID naming the line, nothing written", async () => {
    const mati = await buat(CV, "KSA-M", DUS);
    await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: mati.id }, satuan: [{ id: mati.sj.dus, satuan: "dus", isi: "10", aktif: false }] }, o0);
    const sebelum = await jejakStok(k);
    const kasus: [string, Baris, number][] = [
      ["another item's dus", baris(A, "pcs", "1", 115000, Y.sj.dus), 115000],
      ["the twin's dus of the other store", baris(Y, "pcs", "1", 115000, X.sj.dus), 115000],
      ["an unknown unit", baris(A, "pcs", "1", 115000, randomUUID()), 115000],
      ["a unit switched off", baris(mati, "pcs", "1", 115000, mati.sj.dus), 115000],
      ["the line's own unit", baris(A, "pcs", "1", 115000, A.sj.pcs), 115000],
      ["a smaller unit", baris(A, "dus", "1", 1150000, A.sj.pcs), 1150000],
      ["a unit whose isi is not whole", baris(A, "pcs", "1", 115000, A.sj.peti), 115000],
    ];
    for (const [nama, b, total] of kasus) {
      for (const jumlah of [1, null]) {   // with and without a recipient
        const j = await jual([baris(A, "pcs", "1", 100000), b], 100000 + total, jumlah);
        expect([nama, j.kode, j.rincian]).toEqual([nama, "SATUAN_TIDAK_VALID", { baris: 2 }]);
      }
    }
    const kk = await belah(X, Y, Y.sj.dus!, Y.sj.dus!, 20000, 27027);
    expect([kk.kode, kk.rincian]).toEqual(["SATUAN_TIDAK_VALID", { baris: 1, toko_id: TOKO2 }]);
    const teks = await jual([baris(A, "pcs", "1", 115000, "dus")], 115000, null);
    expect([teks.kode, teks.rincian]).toEqual(["MUATAN_TIDAK_VALID", { kolom: "baris[1].satuan_asal_id" }]);
    expect(await jejakStok(k)).toEqual(sebelum);
  });

  it("changes nothing but the commission: price, total, tax and stock are those of the same line without it", async () => {
    const tanpa = await jual([baris(A, "pcs", "6", 115000)], 690000, null);
    const dengan = await jual([baris(A, "pcs", "6", 115000, A.sj.dus)], 690000, 27027);
    expect([tanpa.ok, dengan.ok], JSON.stringify([tanpa.rincian, dengan.rincian])).toEqual([true, true]);
    const inti = (j: Jawaban) => {
      const { id: _i, nomor: _n, pembayaran: _p, komisi: _k, ...sisa } = j.data.nota as J;
      return sisa;
    };
    expect(inti(dengan)).toEqual(inti(tanpa));
    const stok = async (j: Jawaban) => (await k.query("SELECT qty::text, nilai::int FROM mutasi_stok WHERE nota_id = $1", [j.data.nota.id])).rows;
    expect(await stok(dengan)).toEqual(await stok(tanpa));
    expect(tanpa.data.nota.komisi).toBeNull();
  });

  it("packages/kontrak keeps it, optional: absent, null or an id; every payload the database accepted parses", async () => {
    const b = { barang_id: A.id, satuan_jual_id: A.sj.pcs, qty: "6" };
    expect(BarisNotaMuatan.parse({ ...b, satuan_asal_id: A.sj.dus }).satuan_asal_id).toBe(A.sj.dus);
    expect(BarisNotaMuatan.safeParse(b).success).toBe(true);
    expect(BarisNotaMuatan.safeParse({ ...b, satuan_asal_id: null }).success).toBe(true);
    expect(BarisNotaMuatan.safeParse({ ...b, satuan_asal_id: "dus" }).success).toBe(false);
    expect((await zodTerima(k, ["simpan_nota", "simpan_keranjang"])).ditolak).toEqual([]);
  });
});
