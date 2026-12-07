// The 3.7 runs as SQL tests on the real routines (spec 4.7, 10.2 penyelesaian.test.ts): the worked example
// (settlement, late freight, Batalkan), the wrong purchase (HPP 480,000 by the 4.7 formula), the review's case
// R-E4 and its direct-path twin, and _sisa_terbuka of a reversed open movement. Each run uses its own item, so
// the figures are exactly the spec's. Every name here is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUP, barangBaru, beli, muatanBeli, nilaiBarang, nomorBaru, o1, setuju, siapkanBeli } from "./beli-bantu.ts";
import type { DbUji } from "./hitung-bantu.ts";
import { CV, type Jawaban, KASIR, PEMILIK, aksi, aksiOk, isiUji } from "./isi-uji.ts";
import { simpanNota } from "./jual-bantu.ts";

let db: DbUji;
let k: pg.Client;

beforeAll(async () => {
  db = await isiUji("penyelesaian");
  k = db.klien;
  await siapkanBeli(k);
  await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 0 }, o1);
});
afterAll(async () => {
  await db?.tutup();
});

const jual = async (b: { id: string; sj: string }, qty: string): Promise<string> => {
  const j = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: b.id, satuan_jual_id: b.sj, qty }] }, o1);
  if (!j.ok) throw new Error(`simpan_nota ${j.kode}`);
  return j.data.nota.id;
};
const batalNota = async (nota: string): Promise<Jawaban> => {
  const m = await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "batalkan", nota_id: nota, alasan: "Uji", rincian: {} }, o1);
  const id = m.data.permintaan_persetujuan.id;
  await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir" }, o1);
  return aksiOk(k, KASIR, CV, "batalkan_nota", { versi: 1, nota_id: nota, alasan: "Uji batal", persetujuan_id: id, pengembalian: { metode: "tunai" } }, o1);
};
const balikBeli = async (pembelian: string): Promise<Jawaban> => {
  const id = await setuju(k, PEMILIK, CV, "batalkan_pembelian", {}, pembelian);
  return aksiOk(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: pembelian, alasan: "Harga salah", persetujuan_id: id }, o1);
};
const beliId = async (b: { id: string; sj: string }, qty: string, harga: number) =>
  (await beli(k, PEMILIK, CV, muatanBeli(SUP.non, b.id, b.sj, qty, harga))).data.pembelian;
/** No layer of a reversed purchase line holds stock, and no live outgoing movement or settlement balance points to one. */
const tanpaLapisanDibalik = async (barang: string) => {
  const r = await k.query(`SELECT
      (SELECT count(*) FROM lapisan_stok l WHERE l.barang_id = $1 AND _lapisan_dibalik(l.id) AND l.qty_sisa <> 0)::int AS stok,
      (SELECT count(*) FROM mutasi_stok m WHERE m.barang_id = $1 AND m.qty < 0 AND m.jenis <> 'balik_pembelian' AND _lapisan_dibalik(m.lapisan_stok_id)
         AND NOT EXISTS (SELECT 1 FROM mutasi_stok r WHERE r.membalik_mutasi_id = m.id))::int AS keluar,
      (SELECT count(*) FROM (SELECT p.lapisan_stok_id FROM penyelesaian_stok p WHERE p.barang_id = $1 AND p.jenis IN ('stok_minus', 'balik_stok_minus')
         AND _lapisan_dibalik(p.lapisan_stok_id) GROUP BY p.lapisan_stok_id HAVING sum(p.qty) <> 0) x)::int AS selesai`, [barang]);
  expect(r.rows[0]).toEqual({ stok: 0, keluar: 0, selesai: 0 });
};

describe("3.7 worked example", () => {
  it("settlement 5 units +100,000; late freight +15,000 / +45,000; Batalkan -> HPP 0, stock 3,460,000 = money paid", async () => {
    const b = await barangBaru(k, CV, { harga: 300_000 });
    await beliId(b, "10", 100_000);
    const nota = await jual(b, "15");
    expect(await nilaiBarang(k, b.id)).toMatchObject({ hpp: 1_500_000, qty: "0.000", terbuka: "5.000" });
    const p = await beliId(b, "20", 120_000);
    const ps = await k.query("SELECT qty::text, biaya_sementara::int, biaya_sebenarnya::int, nilai_hpp::int FROM penyelesaian_stok WHERE barang_id = $1", [b.id]);
    expect(ps.rows).toEqual([{ qty: "5.000", biaya_sementara: 100_000, biaya_sebenarnya: 120_000, nilai_hpp: 100_000 }]);
    expect(await nilaiBarang(k, b.id)).toEqual({ hpp: 1_600_000, stok: 1_800_000, buku: 1_800_000, qty: "15.000", terbuka: "0.000" });
    // late freight 3,000 per unit on the 120,000 layer (by quantity over the 20 units)
    const o = await aksiOk(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: SUP.eks, nomor_tagihan: nomorBaru("EKS"),
      tanggal_tagihan: "2027-01-05", jumlah: 60_000, metode: "qty", cara_bayar: "tempo", pembelian_id: [p.id] }, o1);
    expect(o.data.pembagian_ongkir.baris[0]).toMatchObject({ ongkir_satuan: 3000, modal: 123_000 });
    const su = await k.query("SELECT qty::text, nilai_hpp::int, nilai_stok::int FROM penyelesaian_stok WHERE barang_id = $1 AND jenis = 'ongkir_susulan'", [b.id]);
    expect(su.rows).toEqual([{ qty: "5.000", nilai_hpp: 15_000, nilai_stok: 45_000 }]);
    expect(await nilaiBarang(k, b.id)).toEqual({ hpp: 1_615_000, stok: 1_845_000, buku: 1_845_000, qty: "15.000", terbuka: "0.000" });
    expect(1_615_000 + 1_845_000).toBe(1_000_000 + 2_400_000 + 60_000);
    // Batalkan of the sale: 10 back to layer 1 at 100,000; the settlement undone at 123,000 now; the open part reversed
    await batalNota(nota);
    expect(await nilaiBarang(k, b.id)).toEqual({ hpp: 0, stok: 3_460_000, buku: 3_460_000, qty: "30.000", terbuka: "0.000" });
    const bs = await k.query("SELECT qty::text, nilai_hpp::int FROM penyelesaian_stok WHERE barang_id = $1 AND jenis = 'balik_stok_minus'", [b.id]);
    expect(bs.rows).toEqual([{ qty: "-5.000", nilai_hpp: -115_000 }]);
  });
});

describe("the wrong purchase (rev 3.1, review R-E1)", () => {
  it("10 @ 100,000 (true 120,000), 4 sold, reversed, re-entered: settlement +80,000, HPP 480,000, stock 720,000", async () => {
    const b = await barangBaru(k, CV, { harga: 300_000 });
    const p = await beliId(b, "10", 100_000);
    await jual(b, "4");
    const r = await balikBeli(p.id);
    expect(r.data.penyelesaian).toEqual([]);
    const pl = await k.query(`SELECT qty::text, terbuka, nilai::int, (lapisan_stok_id IS NULL) AS tanpa_lapisan, baris_nota_id IS NOT NULL AS nota
      FROM mutasi_stok WHERE barang_id = $1 AND jenis = 'pindah_lapisan' ORDER BY qty DESC`, [b.id]);
    expect(pl.rows).toEqual([{ qty: "4.000", terbuka: false, nilai: 400_000, tanpa_lapisan: false, nota: true },
      { qty: "-4.000", terbuka: true, nilai: -400_000, tanpa_lapisan: true, nota: true }]);
    const bb = await k.query("SELECT qty::text FROM mutasi_stok WHERE barang_id = $1 AND jenis = 'balik_pembelian'", [b.id]);
    expect(bb.rows).toEqual([{ qty: "-10.000" }]);
    expect(await nilaiBarang(k, b.id)).toEqual({ hpp: 400_000, stok: 0, buku: -400_000, qty: "0.000", terbuka: "4.000" });
    await tanpaLapisanDibalik(b.id);
    const j = await beli(k, PEMILIK, CV, muatanBeli(SUP.non, b.id, b.sj, "10", 120_000));
    expect(j.data.penyelesaian).toEqual([{ barang_id: b.id, qty: "4.000", nilai_hpp: 80_000 }]);
    expect(await nilaiBarang(k, b.id)).toEqual({ hpp: 480_000, stok: 720_000, buku: 720_000, qty: "6.000", terbuka: "0.000" });
    expect(480_000 + 720_000).toBe(1_200_000);
    await tanpaLapisanDibalik(b.id);
  });
});

describe("review case R-E4 and its direct-path twin", () => {
  it("2 @ 90, sell 6, 10 @ 100 settles 4, reverse, 10 @ 120, Batalkan -> reversed layer 0, HPP 0, stock 1,380", async () => {
    const b = await barangBaru(k, CV, { harga: 500 });
    await beliId(b, "2", 90);
    const nota = await jual(b, "6");
    const salah = await beliId(b, "10", 100);
    expect(await nilaiBarang(k, b.id)).toMatchObject({ hpp: 580, qty: "6.000", terbuka: "0.000" });
    const r = await balikBeli(salah.id);
    expect(r.ok).toBe(true);
    expect(await nilaiBarang(k, b.id)).toMatchObject({ qty: "0.000", terbuka: "4.000", hpp: 540 });
    await tanpaLapisanDibalik(b.id);
    await beliId(b, "10", 120);
    expect(await nilaiBarang(k, b.id)).toMatchObject({ hpp: 660, stok: 720, qty: "6.000", terbuka: "0.000" });
    await batalNota(nota);
    expect(await nilaiBarang(k, b.id)).toEqual({ hpp: 0, stok: 1_380, buku: 1_380, qty: "12.000", terbuka: "0.000" });
    expect((await k.query("SELECT qty_sisa::text FROM lapisan_stok WHERE id = $1", [salah.baris[0].lapisan_stok_id])).rows[0].qty_sisa).toBe("0.000");
    await tanpaLapisanDibalik(b.id);
  });

  it("direct path: buy 10 @ 100, sell 2 from it, reverse, re-enter 10 @ 120, Batalkan -> HPP 0, stock 1,200", async () => {
    const b = await barangBaru(k, CV, { harga: 500 });
    const salah = await beliId(b, "10", 100);
    const nota = await jual(b, "2");
    await balikBeli(salah.id);
    expect(await nilaiBarang(k, b.id)).toMatchObject({ hpp: 200, terbuka: "2.000", qty: "0.000" });
    await beliId(b, "10", 120);
    expect(await nilaiBarang(k, b.id)).toMatchObject({ hpp: 240, stok: 960 });
    await batalNota(nota);
    expect(await nilaiBarang(k, b.id)).toEqual({ hpp: 0, stok: 1_200, buku: 1_200, qty: "10.000", terbuka: "0.000" });
    await tanpaLapisanDibalik(b.id);
  });
});

describe("_sisa_terbuka", () => {
  it("is 0 for a reversed open movement and the uncovered quantity otherwise", async () => {
    const b = await barangBaru(k, CV, { harga: 500 });
    const nota = await jual(b, "3");
    const m = (await k.query("SELECT id FROM mutasi_stok WHERE barang_id = $1 AND terbuka", [b.id])).rows[0].id;
    const s = async () => (await k.query("SELECT _sisa_terbuka($1)::text AS s", [m])).rows[0].s;
    expect(await s()).toBe("3.000");
    expect((await k.query("SELECT biaya_satuan::int, biaya_sementara FROM mutasi_stok WHERE id = $1", [m])).rows[0]).toEqual({ biaya_satuan: 0, biaya_sementara: true });
    await beliId(b, "1", 77);
    expect(await s()).toBe("2.000");
    await batalNota(nota);
    expect(await s()).toBe("0");
    expect(await nilaiBarang(k, b.id)).toMatchObject({ hpp: 0, qty: "1.000", stok: 77 });
  });

  it("a reversal never puts units back into a reversed purchase's layer (the 4.6 last guard)", async () => {
    const b = await barangBaru(k, CV, { harga: 500 });
    const p = await beliId(b, "5", 100);
    const nota = await jual(b, "2");
    await balikBeli(p.id);
    await batalNota(nota);
    expect((await k.query("SELECT qty_sisa::text FROM lapisan_stok WHERE id = $1", [p.baris[0].lapisan_stok_id])).rows[0].qty_sisa).toBe("0.000");
    expect(await nilaiBarang(k, b.id)).toEqual({ hpp: 0, stok: 0, buku: 0, qty: "0.000", terbuka: "0.000" });
    void aksi;
  });
});
