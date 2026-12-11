// [rev 3.31] Old stock first (decision 303; spec 2.3.7, 4.5 simpan_nota / simpan_keranjang / koreksi_nota, 10.2
// kembaran-jual.test.ts): an item Y that an item X of the other store names as its twin (X.kembaran_id = Y) is not
// sold while X still has sellable stock, checked once every nota of the request has taken its stock
// (_cek_kembaran_jual). A cart that empties X and takes the rest from Y passes (decision C); a paper nota is
// exempt; a Koreksi is refused only when it sells more of Y; X inactive or X's store not selling yet lets Y sell;
// [rev 3.33] (decision 305) a non-fraction X holds Y back only while its stock reaches its smallest active selling
// unit, and every caller gets the same rincian (Y only); the refusal writes nothing, is logged, and a resend runs
// again; two tills at once. Here X lives in store 2 (not PKP, the old stock) and Y in the CV (PKP), as in the
// owner's set-up. Every name, code and figure is invented.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hitungNota } from "../../packages/hitung/src/index.ts";
import { type DbUji } from "./hitung-bantu.ts";
import { CV, type Jawaban, KASIR, type OpsiAksi, PEMILIK, TOKO2, W0, aksi, aksiOk, isiUji, kunciBaru } from "./isi-uji.ts";
import { type NotaUji, isiStok, muatanNota, simpanNota } from "./jual-bantu.ts";
import { jejakStok, mintaSetuju, muatOk, muatanStok } from "./saldo-bantu.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
let db: DbUji;
let k: pg.Client;
/** a kasir of both stores (KASIR is a member of the CV only) */
const KASIR_DUA = "uid-kasir-dua-kjl";
/** 2027-02-dd 10:mm WIB: both stores sell (store 2 from 2027-02-01). */
const jam = (m: number, hari = 3): OpsiAksi => ({ waktu: `2027-02-${String(hari).padStart(2, "0")}T03:${String(m).padStart(2, "0")}:00.000Z` });

interface Barang { id: string; sj: string; kode: string }
interface Pasangan { x: Barang; y: Barang }
/** A pair: Y on the CV (`KJL-<nama>`), X on store 2 (`KJL-<nama>-P`) naming Y; prices from W0; opening stock loaded. */
async function pasangan(nama: string, o: { pecahan?: boolean; hargaX?: number; hargaY?: number; stokX?: string; stokY?: string;
  biayaX?: number; biayaY?: number; satuanX?: { satuan: string; isi: string; aktif?: boolean }[] } = {}): Promise<Pasangan> {
  const satuan = o.pecahan ? "meter" : "lembar";
  const buat = async (toko: string, kode: string, harga: number, lain: J = {}, units: J[] = [{ satuan, isi: "1" }]): Promise<Barang> => {
    const j = await aksiOk(k, PEMILIK, toko, "simpan_barang", { versi: 1, barang: { id: null, kode, nama: `Barang Kembar Jual ${kode}`,
      kategori: "Uji Kembar", satuan_dasar: satuan, qty_pecahan_boleh: o.pecahan ?? false, ...lain }, satuan: units }, { waktu: W0 });
    const aktif = (j.data.satuan as J[]).filter((u) => u.aktif !== false);
    const sj = (aktif[0] ?? (j.data.satuan as J[])[0]!).id as string;
    if (aktif.length > 0) await aksiOk(k, PEMILIK, toko, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: sj, tingkat: "standar", harga }] }, { waktu: W0 });
    return { id: j.data.barang.id, sj, kode };
  };
  const y = await buat(CV, `KJL-${nama}`, o.hargaY ?? 133000);
  const x = await buat(TOKO2, `KJL-${nama}-P`, o.hargaX ?? 130000, { kembaran_kode: `KJL-${nama}` }, o.satuanX);
  if (o.stokY !== "0") await muatOk(k, CV, muatanStok([{ kode: y.kode, qty: o.stokY ?? "50", biaya: o.biayaY ?? 100000 }]));
  if (o.stokX && o.stokX !== "0") await muatOk(k, TOKO2, muatanStok([{ kode: x.kode, qty: o.stokX, biaya: o.biayaX ?? 90000 }]));
  return { x, y };
}
const baris = (b: Barang, qty: string) => ({ barang_id: b.id, satuan_jual_id: b.sj, qty });
const stok = async (b: Barang) =>
  (await k.query("SELECT coalesce(sum(qty), 0)::numeric(14,3)::text AS s FROM mutasi_stok WHERE barang_id = $1", [b.id])).rows[0].s as string;
/** A one-store nota of `b` paid by transfer (total from the database, 5.3 step 12). */
const jual = (uid: string, toko: string, b: Barang, qty: string, opsi: OpsiAksi, lain: Partial<NotaUji> = {}) =>
  simpanNota(k, uid, toko, { baris: [baris(b, qty)], bayar: "transfer", ...lain }, opsi);

interface Bagian { toko: string; n: NotaUji; total: number }
function muatanKeranjang(bagian: Bagian[], keranjang: string = randomUUID()): J {
  return { versi: 1, keranjang_id: keranjang, bagian: bagian.map((b) => {
    const { versi: _v, ...isi } = muatanNota(b.n, b.total);
    return { toko_id: b.toko, ...isi };
  }) };
}
/** A cart: X lines on store 2, Y lines on the CV, both paid by transfer at the standard prices given. */
const keranjang = (p: Pasangan, qtyX: string, qtyY: string, hargaX = 130000, hargaY = 133000, id?: string) => muatanKeranjang([
  { toko: TOKO2, n: { baris: [baris(p.x, qtyX)], bayar: "transfer" }, total: Math.round(Number(qtyX) * hargaX) },
  { toko: CV, n: { baris: [baris(p.y, qtyY)], bayar: "transfer" }, total: Math.round(Number(qtyY) * hargaY) },
], id);
const galatDari = async (ref: string) => (await k.query("SELECT toko_id, uid, aksi, kunci, jenis, kode, rincian FROM daftar_galat WHERE id = $1", [ref])).rows[0];

beforeAll(async () => {
  db = await isiUji("kembaran_jual");
  k = db.klien;
  await aksiOk(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: KASIR_DUA, nama: "Kasir Dua Kembar" }, { jalur: "T" });
  for (const toko of [CV, TOKO2]) {
    await aksiOk(k, PEMILIK, toko, "ubah_keanggotaan", { versi: 1, pengguna_uid: KASIR_DUA, peran: "kasir" }, { waktu: W0 });
  }
});
afterAll(async () => {
  await db?.tutup();
});

describe("Y alone while X has stock", () => {
  let p: Pasangan;
  beforeAll(async () => {
    p = await pasangan("A", { stokX: "200", stokY: "50" });
  });

  it("is refused KEMBARAN_MASIH_ADA and nothing is written; a cashier of the CV only learns Y's id and code alone", async () => {
    const sebelum = await jejakStok(k);
    const j = await jual(KASIR, CV, p.y, "10", jam(1));
    expect(j).toMatchObject({ ok: false, kode: "KEMBARAN_MASIH_ADA", pesan: "Stok lama barang ini masih ada; jual stok lama dulu" });
    expect(j.rincian).toEqual({ baris: [{ barang_id: p.y.id, kode: "KJL-A" }] });
    expect(await jejakStok(k)).toEqual(sebelum);
    expect([await stok(p.x), await stok(p.y)]).toEqual(["200.000", "50.000"]);
    // logged on the CV as a refusal, with the same rincian
    expect(await galatDari(j.ref_galat!)).toMatchObject({ toko_id: CV, uid: KASIR, aksi: "simpan_nota", kunci: j.kunci,
      jenis: "penolakan", kode: "KEMBARAN_MASIH_ADA", rincian: { baris: [{ barang_id: p.y.id, kode: "KJL-A" }] } });
  });

  it("[rev 3.33] every caller gets the same rincian: a member of X's store (a kasir of both stores, the owner) learns neither X's id nor its stock", async () => {
    for (const uid of [KASIR_DUA, PEMILIK]) {
      const j = await jual(uid, CV, p.y, "1", jam(2));
      expect(j.kode, uid).toBe("KEMBARAN_MASIH_ADA");
      expect(j.rincian, uid).toEqual({ baris: [{ barang_id: p.y.id, kode: "KJL-A" }] });
      // nor does the CV's error log
      expect((await galatDari(j.ref_galat!)).rincian, uid).toEqual({ baris: [{ barang_id: p.y.id, kode: "KJL-A" }] });
    }
  });

  it("a resend on the same key runs again (only an ok answer is final): refused while X lasts, saved once X is gone, then replayed", async () => {
    const q = await jual(KASIR, CV, p.y, "1", jam(4));       // the HARGA_BERUBAH round trip happened inside: q is the real send
    expect(q.kode).toBe("KEMBARAN_MASIH_ADA");
    const muatan = muatanNota({ baris: [baris(p.y, "1")], bayar: "transfer" }, 133000);
    const kunci = kunciBaru();
    const a = await aksi(k, KASIR, CV, "simpan_nota", muatan, { ...jam(5), kunci });
    const b = await aksi(k, KASIR, CV, "simpan_nota", muatan, { ...jam(5), kunci });
    expect([a.kode, b.kode]).toEqual(["KEMBARAN_MASIH_ADA", "KEMBARAN_MASIH_ADA"]);
    expect(b.ref_galat).not.toBe(a.ref_galat);
    // X is sold out in its own store, unchanged by the rule
    const x = await jual(KASIR_DUA, TOKO2, p.x, "200", jam(6));
    expect(x.ok, JSON.stringify(x)).toBe(true);
    expect(await stok(p.x)).toBe("0.000");
    const c = await aksi(k, KASIR, CV, "simpan_nota", muatan, { ...jam(7), kunci });
    expect(c.ok, JSON.stringify(c)).toBe(true);
    const d = await aksi(k, KASIR, CV, "simpan_nota", muatan, { ...jam(8), kunci });
    expect(d).toMatchObject({ ok: true, ulangan: true });
    expect(d.data).toEqual(c.data);
    expect(await stok(p.y)).toBe("49.000");
  });
});

describe("a cart that empties X and takes the rest from Y (decision C)", () => {
  // Worked example (whole rupiah, 3.2): store 2 (not PKP): X 200 x 130,000 = 26,000,000 = T = HJ; no DPP, no PPN.
  // The CV (PKP, PPN inside, eceran on the total): Y 10 x 133,000 = 1,330,000 = T;
  //   HJ = 1,330,000 x 100/111 = 1,198,198.19.. -> 1,198,198; DPP nilai lain = 1,198,198 x 11/12 = 1,098,348.16.. -> 1,098,348;
  //   PPN = 12 % x 1,098,348 = 131,801.76 -> 131,802; pembulatan = T - HJ - PPN = 1,330,000 - 1,198,198 - 131,802 = 0.
  // FIFO: X 200 at 90,000 = 18,000,000 out of store 2's layer; Y 10 at 100,000 = 1,000,000 out of the CV's.
  // Money: 26,000,000 to store 2's bank account, 1,330,000 to the CV's; nothing crosses.
  let p: Pasangan;
  beforeAll(async () => {
    p = await pasangan("B", { stokX: "200", stokY: "50" });
  });

  it("X 150 + Y 10 leaves X stock: refused, named on the CV part, nothing written in either store", async () => {
    const sebelum = await jejakStok(k);
    const j = await aksi(k, KASIR_DUA, CV, "simpan_keranjang", keranjang(p, "150", "10"), jam(10));
    expect(j.kode, JSON.stringify(j)).toBe("KEMBARAN_MASIH_ADA");
    // the check runs after both parts took their stock: X shows 50 left
    expect(j.rincian).toEqual({ baris: [{ barang_id: p.y.id, kode: "KJL-B" }], toko_id: CV });
    expect(await jejakStok(k)).toEqual(sebelum);
    expect([await stok(p.x), await stok(p.y)]).toEqual(["200.000", "50.000"]);
    expect(await galatDari(j.ref_galat!)).toMatchObject({ toko_id: CV, aksi: "simpan_keranjang", kode: "KEMBARAN_MASIH_ADA" });
  });

  it("X 200 + Y 10: saved; exact rupiah, stock, cost and money on each store", async () => {
    const j = await aksi(k, KASIR_DUA, CV, "simpan_keranjang", keranjang(p, "200", "10"), jam(11));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const [cv, t2] = j.data.nota as J[];
    expect(cv).toMatchObject({ toko_id: CV, subtotal: 1330000, total: 1330000, harga_jual: 1198198, dpp_nilai_lain: 1098348, ppn: 131802,
      pembulatan: 0, toko: { pkp: true } });
    expect(t2).toMatchObject({ toko_id: TOKO2, subtotal: 26000000, total: 26000000, harga_jual: 26000000, dpp_nilai_lain: 0, ppn: 0,
      pembulatan: 0, toko: { pkp: false } });
    // SQL and packages/hitung agree on the CV part
    const pajak = (await k.query(`SELECT pkp, aturan_pembulatan, tarif_ppn_bp, dpp_pembilang, dpp_penyebut, dasar_ppn_faktur, dasar_ppn_eceran
      FROM pengaturan_pajak WHERE toko_id = $1`, [CV])).rows[0];
    const h = hitungNota({ pajak, jenis_nota: "eceran", baris: [{ qty: "10", harga_satuan: 133000 }], diskon: 0, ongkir: 0 });
    expect([h.total, h.harga_jual, h.dpp_nilai_lain, h.ppn, h.pembulatan]).toEqual([1330000, 1198198, 1098348, 131802, 0]);
    // stock and FIFO cost, per store
    expect([await stok(p.x), await stok(p.y)]).toEqual(["0.000", "40.000"]);
    const m = await k.query(`SELECT toko_id, barang_id, sum(qty)::numeric(14,3)::text AS qty, sum(nilai)::bigint AS nilai FROM mutasi_stok
      WHERE nota_id = ANY($1::uuid[]) GROUP BY 1, 2 ORDER BY 1`, [[cv.id, t2.id]]);
    expect(m.rows).toEqual([{ toko_id: CV, barang_id: p.y.id, qty: "-10.000", nilai: "-1000000" },
      { toko_id: TOKO2, barang_id: p.x.id, qty: "-200.000", nilai: "-18000000" }]);
    const u = await k.query(`SELECT toko_id, tempat, sum(jumlah)::bigint AS jumlah FROM mutasi_uang WHERE nota_id = ANY($1::uuid[])
      GROUP BY 1, 2 ORDER BY 1`, [[cv.id, t2.id]]);
    expect(u.rows).toEqual([{ toko_id: CV, tempat: "rekening", jumlah: "1330000" }, { toko_id: TOKO2, tempat: "rekening", jumlah: "26000000" }]);
  });

  it("with X at exactly 0, Y alone sells", async () => {
    const j = await jual(KASIR, CV, p.y, "3", jam(12));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(await stok(p.y)).toBe("37.000");
  });
});

describe("what counts as stock left", () => {
  it("X not sold by fractions with 0.5 left: Y sells (half a sheet cannot be sold)", async () => {
    const p = await pasangan("C", { stokY: "10" });
    await isiStok(k, TOKO2, p.x.id, "0.5", 90000);           // a leftover a count can produce; no selling unit takes it
    expect(await stok(p.x)).toBe("0.500");
    const j = await jual(KASIR, CV, p.y, "1", jam(20));
    expect(j.ok, JSON.stringify(j)).toBe(true);
  });

  it("X sold by fractions (meter) with 0.5 left: Y is refused; once the 0.5 is sold, Y sells", async () => {
    const p = await pasangan("D", { pecahan: true, stokX: "0.5", stokY: "10", hargaX: 20000, hargaY: 21000 });
    const j = await jual(KASIR_DUA, CV, p.y, "1.5", jam(21));
    expect(j.kode).toBe("KEMBARAN_MASIH_ADA");
    expect(j.rincian).toEqual({ baris: [{ barang_id: p.y.id, kode: "KJL-D" }] });
    const c = await aksi(k, KASIR_DUA, CV, "simpan_keranjang", keranjang(p, "0.5", "1", 20000, 21000), jam(22));
    expect(c.ok, JSON.stringify(c)).toBe(true);
    expect(await stok(p.x)).toBe("0.000");
    expect((await jual(KASIR_DUA, CV, p.y, "1.5", jam(23))).ok).toBe(true);
  });

  it("[rev 3.34] X sold by fractions with 0.05 left (less than the 0.1 a nota can sell): Y sells; with 0.1 left it is refused", async () => {
    const p = await pasangan("DK", { pecahan: true, stokY: "10", hargaX: 20000, hargaY: 21000 });
    await isiStok(k, TOKO2, p.x.id, "0.05", 15000);
    expect(await stok(p.x)).toBe("0.050");
    const j = await jual(KASIR_DUA, CV, p.y, "1", jam(23));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    await isiStok(k, TOKO2, p.x.id, "0.05", 15000);
    expect(await stok(p.x)).toBe("0.100");
    expect((await jual(KASIR_DUA, CV, p.y, "1", jam(24))).kode).toBe("KEMBARAN_MASIH_ADA");
  });

  it("X below zero (sold on an open movement in peringatan mode): Y sells", async () => {
    const p = await pasangan("E", { stokX: "1", stokY: "10" });
    const x = await jual(KASIR_DUA, TOKO2, p.x, "3", jam(24));
    expect(x.ok, JSON.stringify(x)).toBe(true);
    expect(await stok(p.x)).toBe("-2.000");
    expect((await jual(KASIR, CV, p.y, "1", jam(25))).ok).toBe(true);
  });
});

describe("[rev 3.33] (decision 305) a non-fraction X holds Y back only while its stock reaches its smallest active unit", () => {
  const dus = { satuan: "dus", isi: "10" };
  it("X sold only by the dus of 10, 7 left: Y sells", async () => {
    const p = await pasangan("P1", { stokX: "7", stokY: "10", satuanX: [dus] });
    expect((await jual(KASIR, CV, p.y, "1", jam(10, 7))).ok).toBe(true);
  });
  it("the same X with 10 left: Y is refused", async () => {
    const p = await pasangan("P2", { stokX: "10", stokY: "10", satuanX: [dus] });
    expect((await jual(KASIR, CV, p.y, "1", jam(11, 7))).kode).toBe("KEMBARAN_MASIH_ADA");
  });
  it("X sold by the piece (isi 1) and by the dus of 10, 7 left: Y is refused", async () => {
    const p = await pasangan("P3", { stokX: "7", stokY: "10", satuanX: [{ satuan: "lembar", isi: "1" }, dus] });
    expect((await jual(KASIR, CV, p.y, "1", jam(12, 7))).kode).toBe("KEMBARAN_MASIH_ADA");
  });
  it("X whose piece unit is switched off and whose dus of 10 is on, 7 left: Y sells", async () => {
    const p = await pasangan("P4", { stokX: "7", stokY: "10", satuanX: [{ satuan: "lembar", isi: "1", aktif: false }, dus] });
    expect((await k.query("SELECT isi::text, aktif FROM satuan_jual WHERE barang_id = $1 ORDER BY isi", [p.x.id])).rows)
      .toEqual([{ isi: "1.000", aktif: false }, { isi: "10.000", aktif: true }]);
    expect((await jual(KASIR, CV, p.y, "1", jam(13, 7))).ok).toBe(true);
  });
  it("X with no active selling unit, 7 left: Y sells", async () => {
    const p = await pasangan("P5", { stokX: "7", stokY: "10", satuanX: [{ satuan: "lembar", isi: "1", aktif: false }] });
    expect((await k.query("SELECT count(*)::int AS n FROM satuan_jual WHERE barang_id = $1 AND aktif", [p.x.id])).rows[0].n).toBe(0);
    expect((await jual(KASIR, CV, p.y, "1", jam(14, 7))).ok).toBe(true);
  });
});

describe("X not sellable: Y sells", () => {
  it("X inactive", async () => {
    const p = await pasangan("F", { stokX: "20", stokY: "10" });
    expect((await jual(KASIR, CV, p.y, "1", jam(30))).kode).toBe("KEMBARAN_MASIH_ADA");
    await aksiOk(k, PEMILIK, TOKO2, "simpan_barang", { versi: 1, barang: { id: p.x.id, aktif: false } }, { waktu: W0 });
    expect((await jual(KASIR, CV, p.y, "1", jam(31))).ok).toBe(true);
  });

  it("X's store not selling yet on the nota's date (store 2 sells from 2027-02-01)", async () => {
    const p = await pasangan("G", { stokX: "20", stokY: "10" });
    const j = await jual(KASIR, CV, p.y, "1", { waktu: "2027-01-20T03:00:00.000Z" });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect((await jual(KASIR, CV, p.y, "1", jam(32))).kode).toBe("KEMBARAN_MASIH_ADA");
  });
});

describe("items the rule does not touch", () => {
  it("an item with no twin sells while a twin pair has old stock; X itself sells as before", async () => {
    const p = await pasangan("H", { stokX: "20", stokY: "10" });
    const sendiri = await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: null, kode: "KJL-TUNGGAL", nama: "Barang Tunggal",
      kategori: "Uji Kembar", satuan_dasar: "lembar" }, satuan: [{ satuan: "lembar", isi: "1" }] }, { waktu: W0 });
    const sj = (sendiri.data.satuan as J[])[0]!.id as string;
    await aksiOk(k, PEMILIK, CV, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: sj, tingkat: "standar", harga: 50000 }] }, { waktu: W0 });
    await muatOk(k, CV, muatanStok([{ kode: "KJL-TUNGGAL", qty: "5", biaya: 30000 }]));
    expect((await simpanNota(k, KASIR, CV, { baris: [{ barang_id: sendiri.data.barang.id, satuan_jual_id: sj, qty: "1" }], bayar: "transfer" }, jam(33))).ok).toBe(true);
    expect((await jual(KASIR_DUA, TOKO2, p.x, "2", jam(34))).ok).toBe(true);
    expect(await stok(p.x)).toBe("18.000");
  });

  it("a paper nota of Y while X has stock is saved (it already happened)", async () => {
    const p = await pasangan("I", { stokX: "20", stokY: "10" });
    const opsi = jam(35, 4);
    const nota = (total: number) => { const { versi: _v, ...n } = muatanNota({ baris: [baris(p.y, "2")], bayar: "transfer" }, total); return n; };
    const isi = (total: number, s: string) => ({ versi: 1, nomor_kertas: "KJL-0001", tanggal_kertas: "2027-02-03", persetujuan_id: s, nota: nota(total) });
    const t = await aksi(k, KASIR, CV, "simpan_nota_kertas", isi(1, kunciBaru()), opsi);
    expect(t.kode).toBe("HARGA_BERUBAH");
    const total = t.rincian.total as number;
    const kunci = kunciBaru();
    const s = await mintaSetuju(k, KASIR, CV, "nota_kertas", { total_tampil: total, nomor_kertas: "KJL-0001", tanggal_kertas: "2027-02-03",
      kunci_perangkat: kunci, pelanggan_id: null }, opsi);
    const j = await aksi(k, KASIR, CV, "simpan_nota_kertas", isi(total, s), { ...opsi, kunci });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota).toMatchObject({ asal: "kertas", tanggal: "2027-02-03", total: 266000 });
    expect([await stok(p.x), await stok(p.y)]).toEqual(["20.000", "8.000"]);
    // the same goods on a till nota are still refused
    expect((await jual(KASIR, CV, p.y, "2", jam(36, 4))).kode).toBe("KEMBARAN_MASIH_ADA");
  });
});

/** An approval of `jenis` asked by `diminta` in `toko`, decided by the owner at the till. */
async function setujui(toko: string, jenis: string, notaId: string, rincian: J, diminta: string, opsi: OpsiAksi): Promise<string> {
  const m = await aksiOk(k, diminta, toko, "minta_persetujuan", { versi: 1, jenis_aksi: jenis, nota_id: notaId, alasan: "Uji kembaran", rincian }, opsi);
  const id = m.data.permintaan_persetujuan.id as string;
  await aksiOk(k, PEMILIK, toko, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir" }, opsi);
  return id;
}
const pengganti = (n: NotaUji, total: number): J => {
  const { versi: _v, pembayaran: _p, ...p } = muatanNota(n, total);
  return p;
};
/** A Koreksi of a CV nota as the device prepares it: the total, then the approval; `kirim` sends koreksi_nota. */
async function koreksi(notaId: string, n: NotaUji, selisih: J | null, opsi: OpsiAksi): Promise<{ kirim: () => Promise<Jawaban> }> {
  const t = await aksi(k, KASIR, CV, "koreksi_nota", { versi: 1, nota_id: notaId, alasan: "Uji", persetujuan_id: kunciBaru(),
    pengganti: pengganti(n, 1), selisih: null }, opsi);
  expect(t.kode, JSON.stringify(t)).toBe("HARGA_BERUBAH");
  const total = t.rincian.total as number;
  const id = await setujui(CV, "koreksi", notaId, { pengganti: { total_tampil: total } }, KASIR, opsi);
  return { kirim: () => aksi(k, KASIR, CV, "koreksi_nota", { versi: 1, nota_id: notaId, alasan: "Salah ketik uji", persetujuan_id: id,
    pengganti: pengganti(n, total), selisih }, opsi) };
}

describe("Koreksi of a Y nota while X has stock again", () => {
  let p: Pasangan;
  let nota = "";
  beforeAll(async () => {
    p = await pasangan("K", { stokY: "20" });
    const j = await jual(KASIR, CV, p.y, "3", jam(40, 5));                 // X has nothing yet: Y sells
    expect(j.ok, JSON.stringify(j)).toBe(true);
    nota = j.data.nota.id;
    await muatOk(k, TOKO2, muatanStok([{ kode: p.x.kode, qty: "10", biaya: 90000 }]));
  });

  it("the same quantity of Y (another note): saved", async () => {
    const j = await (await koreksi(nota, { baris: [baris(p.y, "3")], catatan: "dikoreksi" }, null, jam(41, 5))).kirim();
    expect(j.ok, JSON.stringify(j)).toBe(true);
    nota = j.data.nota_baru.id;
  });

  it("a lower quantity of Y: saved, money back by transfer", async () => {
    const j = await (await koreksi(nota, { baris: [baris(p.y, "2")] }, { metode: "transfer", referensi: "TRF-KJL-1" }, jam(42, 5))).kirim();
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.selisih).toMatchObject({ arah: "kembali", jumlah: 133000 });
    nota = j.data.nota_baru.id;
    expect(await stok(p.y)).toBe("18.000");
  });

  it("a higher quantity of Y (split over two lines): refused, nothing written; the old nota stays active", async () => {
    const siap = await koreksi(nota, { baris: [baris(p.y, "2"), baris(p.y, "1")] }, { metode: "transfer", referensi: "TRF-KJL-2" }, jam(43, 5));
    const sebelum = await jejakStok(k);
    const j = await siap.kirim();
    expect(j.kode, JSON.stringify(j)).toBe("KEMBARAN_MASIH_ADA");
    expect(j.rincian).toEqual({ baris: [{ barang_id: p.y.id, kode: "KJL-K" }] });
    const n = await k.query("SELECT count(*)::int AS n FROM kejadian_nota WHERE nota_id = $1", [nota]);
    expect(n.rows[0].n).toBe(0);
    // the approval was not used, no stock or money moved
    expect(await jejakStok(k)).toEqual(sebelum);
    expect(await stok(p.y)).toBe("18.000");
  });
});

describe("Batalkan of an X nota gives the old stock back, and Y waits again", () => {
  it("X sold out, Y sells; the X nota is cancelled; the next Y-only sale is refused", async () => {
    const p = await pasangan("L", { stokX: "4", stokY: "10" });
    const x = await jual(KASIR_DUA, TOKO2, p.x, "4", jam(50, 6));
    expect(x.ok, JSON.stringify(x)).toBe(true);
    expect((await jual(KASIR, CV, p.y, "1", jam(51, 6))).ok).toBe(true);
    const o = jam(52, 6);
    const s = await setujui(TOKO2, "batalkan", x.data.nota.id, {}, KASIR_DUA, o);
    const b = await aksi(k, KASIR_DUA, TOKO2, "batalkan_nota", { versi: 1, nota_id: x.data.nota.id, alasan: "Batal uji", persetujuan_id: s,
      pengembalian: { metode: "transfer", referensi: "TRF-KJL-B" } }, o);
    expect(b.ok, JSON.stringify(b)).toBe(true);
    expect(await stok(p.x)).toBe("4.000");
    const y = await jual(KASIR_DUA, CV, p.y, "1", jam(53, 6));
    expect(y.kode).toBe("KEMBARAN_MASIH_ADA");
    expect(y.rincian).toEqual({ baris: [{ barang_id: p.y.id, kode: "KJL-L" }] });
  });
});

describe("two tills at once", () => {
  let a: pg.Client, b: pg.Client, su: pg.Client;
  async function tungguMenunggu(n = 1) {
    for (let i = 0; i < 300; i++) {
      const r = await su.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
      if (r.rows[0].n >= n) return;
      await new Promise((s) => setTimeout(s, 10));
    }
    throw new Error("no call is waiting on a lock");
  }
  beforeAll(async () => {
    [a, b] = [await db.bukaLagi(), await db.bukaLagi()];
    su = await db.bukaSebagai("postgres");
  });
  afterAll(async () => {
    await Promise.all([a, b, su].map((c) => c?.end()));
  });

  it("both send 'all of X + the rest from Y' with store 2 on blokir: one saves, the other is STOK_TIDAK_CUKUP and writes nothing", async () => {
    await aksiOk(k, PEMILIK, TOKO2, "simpan_toko", { versi: 1, stok_minus: "blokir" }, { waktu: W0 });
    try {
      const p = await pasangan("M", { stokX: "3", stokY: "10" });
      const [ka, kb] = [randomUUID(), randomUUID()];
      await a.query("BEGIN");
      const pertama = await aksi(a, KASIR_DUA, CV, "simpan_keranjang", keranjang(p, "3", "2", 130000, 133000, ka), jam(0, 8));
      const kedua = aksi(b, KASIR_DUA, TOKO2, "simpan_keranjang", keranjang(p, "3", "2", 130000, 133000, kb), jam(0, 8));
      await tungguMenunggu();
      await a.query("COMMIT");
      const j = await kedua;
      expect(pertama.ok, JSON.stringify(pertama)).toBe(true);
      expect(j.kode, JSON.stringify(j)).toBe("STOK_TIDAK_CUKUP");
      expect(j.rincian).toMatchObject({ toko_id: TOKO2, baris: [{ barang_id: p.x.id, butuh: "3.000", ada: "0.000" }] });
      expect((await k.query("SELECT count(*)::int AS n FROM nota WHERE keranjang_id = $1", [kb])).rows[0].n).toBe(0);
      expect([await stok(p.x), await stok(p.y)]).toEqual(["0.000", "8.000"]);
      const m = await k.query("SELECT count(*)::int AS n FROM mutasi_stok WHERE barang_id = ANY($1::uuid[]) AND jenis = 'penjualan'", [[p.x.id, p.y.id]]);
      expect(m.rows[0].n).toBe(2);
    } finally {
      await aksiOk(k, PEMILIK, TOKO2, "simpan_toko", { versi: 1, stok_minus: "peringatan" }, { waktu: W0 });
    }
  });

  it("a Y-only sale while store 2 cancels the X nota: no wait, no deadlock; it counts as before the cancel, the next one after", async () => {
    const p = await pasangan("N", { stokX: "5", stokY: "10" });
    const x = await jual(KASIR_DUA, TOKO2, p.x, "5", jam(1, 8));
    expect(x.ok, JSON.stringify(x)).toBe(true);
    const o = jam(2, 8);
    const s = await setujui(TOKO2, "batalkan", x.data.nota.id, {}, KASIR_DUA, o);
    await a.query("BEGIN");
    const batal = await aksi(a, KASIR_DUA, TOKO2, "batalkan_nota", { versi: 1, nota_id: x.data.nota.id, alasan: "Batal uji", persetujuan_id: s,
      pengembalian: { metode: "transfer", referensi: "TRF-KJL-N" } }, o);
    expect(batal.ok, JSON.stringify(batal)).toBe(true);
    // store 2 is held by the uncommitted cancel; the CV sale reads X's committed stock (0) and does not wait
    const y = await aksi(b, KASIR, CV, "simpan_nota", muatanNota({ baris: [baris(p.y, "1")], bayar: "transfer" }, 133000), jam(3, 8));
    expect(y.ok, JSON.stringify(y)).toBe(true);
    await a.query("COMMIT");
    expect([await stok(p.x), await stok(p.y)]).toEqual(["5.000", "9.000"]);
    expect((await jual(KASIR, CV, p.y, "1", jam(4, 8))).kode).toBe("KEMBARAN_MASIH_ADA");
  });

  it("a Y-only sale while a cart holding both stores takes all of X: the sale waits for the CV, then sells", async () => {
    const p = await pasangan("O", { stokX: "2", stokY: "10" });
    await a.query("BEGIN");
    const c = await aksi(a, KASIR_DUA, CV, "simpan_keranjang", keranjang(p, "2", "1"), jam(5, 8));
    expect(c.ok, JSON.stringify(c)).toBe(true);
    const y = aksi(b, KASIR, CV, "simpan_nota", muatanNota({ baris: [baris(p.y, "1")], bayar: "transfer" }, 133000), jam(6, 8));
    await tungguMenunggu();
    await a.query("COMMIT");
    const j = await y;
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect([await stok(p.x), await stok(p.y)]).toEqual(["0.000", "8.000"]);
  });
});
