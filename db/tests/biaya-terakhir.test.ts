// [rev 3.20] (decision 290) The latest cost when two layers tie on (tanggal_masuk, dibuat_pada): one purchase with the
// same item on two lines (a bonus line at Rp 0 and a paid line) writes two layers in the same action, so they share
// ctx.tanggal and ctx.waktu. The layer with the higher effective cost (biaya_satuan + biaya_tambahan) wins; id is
// only the last tie-break. Proved on _biaya_terakhir (the provisional cost of a sale below zero, the cost of a
// sesuaikan_stok tambah without a cost, the report's biaya_terakhir) and on VBiayaTerakhirBarang (its SQL read from
// schema.gql), over 12 items each, since a random id would pick the bonus layer about half the time.
// Every name and figure is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, TOKO2, aksiOk, isiUji } from "./isi-uji.ts";
import { SUP, barangBaru, beli, muatanBeli, nomorBaru, o2, setuju, siapkanBeli } from "./beli-bantu.ts";
import { simpanNota } from "./jual-bantu.ts";
import { bacaView, mintaSetuju } from "./saldo-bantu.ts";
import { pada } from "./opname-bantu.ts";

let db: DbUji;
let k: pg.Client;
beforeAll(async () => {
  db = await isiUji("biaya_terakhir");
  k = db.klien;
  await siapkanBeli(k);
  await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300_000 }, pada("07:00"));
});
afterAll(async () => {
  await db?.tutup();
});

const N = 12;
const helper = async (barang: string) => {
  const b = (await k.query("SELECT _biaya_terakhir($1)::bigint AS b", [barang])).rows[0].b;
  return b === null ? null : Number(b);
};
const view = async (barang: string) =>
  (await bacaView(k, "VBiayaTerakhirBarang", "barang_id = $1", [barang])).map((x) => ({
    biaya_satuan: Number(x.biaya_satuan), biaya_tambahan: Number(x.biaya_tambahan), biaya_terakhir: Number(x.biaya_terakhir) }));
const laporan = async (barang: string) => {
  const x = (await bacaView(k, "VLaporanStokNilai", "barang_id = $1", [barang]))[0]!;
  return x.biaya_terakhir === null ? null : Number(x.biaya_terakhir);
};

/**
 * A non-PKP purchase (no PPN: biaya_satuan = the price) of one item on two lines in one action: 5 × Rp 0 (bonus) and
 * 10 × Rp 50,000, in the given line order. Both layers get tanggal_masuk 2027-01-05 and dibuat_pada = ctx.waktu.
 */
const beliBonus = async (b: { id: string; sj: string }, jam: string, bonusDulu: boolean) => {
  const bonus = { barang_id: b.id, satuan_jual_id: b.sj, qty: "5", harga_satuan: 0 };
  const bayar = { barang_id: b.id, satuan_jual_id: b.sj, qty: "10", harga_satuan: 50_000 };
  const j = await beli(k, PEMILIK, CV, { ...muatanBeli(SUP.non, b.id, b.sj, "5", 0), baris: bonusDulu ? [bonus, bayar] : [bayar, bonus] },
    pada(jam));
  expect(j.ok, JSON.stringify(j)).toBe(true);
  // the two layers do tie on (tanggal_masuk, dibuat_pada): the case under test
  const l = await k.query(`SELECT count(DISTINCT (tanggal_masuk, dibuat_pada))::int AS n, count(*)::int AS c,
      array_agg(biaya_satuan + biaya_tambahan ORDER BY biaya_satuan) AS biaya FROM lapisan_stok WHERE barang_id = $1`, [b.id]);
  expect(l.rows[0]).toEqual({ n: 1, c: 2, biaya: ["0", "50000"] });
  return j;
};

describe("two tied layers of one purchase (bonus 5 × 0, paid 10 × 50,000): the paid layer is the latest cost", () => {
  const X: { id: string; sj: string }[] = [];

  it(`${N} items: _biaya_terakhir, VBiayaTerakhirBarang and the stock report's biaya_terakhir are 50,000 for every one`, async () => {
    for (let i = 0; i < N; i++) {
      const b = await barangBaru(k, CV);
      X.push(b);
      await beliBonus(b, "09:00", i % 2 === 0);
    }
    const hasil = [];
    for (const b of X) hasil.push({ helper: await helper(b.id), view: await view(b.id), laporan: await laporan(b.id) });
    expect(hasil).toEqual(X.map(() => ({ helper: 50_000, laporan: 50_000,
      view: [{ biaya_satuan: 50_000, biaya_tambahan: 0, biaya_terakhir: 50_000 }] })));
  });

  it("a sesuaikan_stok tambah without a cost, right after, is costed 50,000 on each item", async () => {
    for (const b of X) {
      const s = await mintaSetuju(k, PEMILIK, CV, "penyesuaian_stok", { barang_id: b.id, arah: "tambah", qty: "2" }, pada("09:30"));
      const j = await aksiOk(k, PEMILIK, CV, "sesuaikan_stok", { versi: 1, barang_id: b.id, arah: "tambah", qty: "2",
        alasan: "Barang ditemukan di gudang", persetujuan_id: s }, pada("09:30"));
      expect(j.data.mutasi_stok).toEqual([expect.objectContaining({ qty: "2.000", terbuka: false, biaya_satuan: 50_000, nilai: 100_000 })]);
    }
    const r = await k.query(`SELECT l.barang_id, l.biaya_satuan::int AS b FROM lapisan_stok l WHERE l.barang_id = ANY ($1)
      AND l.sumber = 'penyesuaian'`, [X.map((b) => b.id)]);
    expect(r.rows.map((x) => x.b)).toEqual(X.map(() => 50_000));
  });
});

describe("a sale below zero after the tied purchase: the open part's provisional cost is 50,000", () => {
  it(`${N} items each bought as bonus 5 × 0 + 10 × 50,000 and sold 16: 15 from the layers, 1 open at 50,000`, async () => {
    const Y: { id: string; sj: string }[] = [];
    for (let i = 0; i < N; i++) {
      const b = await barangBaru(k, CV);
      Y.push(b);
      await beliBonus(b, "10:00", i % 2 === 1);
    }
    for (const b of Y) {
      const j = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: b.id, satuan_jual_id: b.sj, qty: "16" }] }, pada("11:00"));
      expect(j.ok, JSON.stringify(j)).toBe(true);
    }
    const r = await k.query(`SELECT barang_id, qty::text, biaya_satuan::int AS b, nilai::int FROM mutasi_stok
      WHERE barang_id = ANY ($1) AND terbuka AND qty < 0`, [Y.map((b) => b.id)]);
    const per = new Map(r.rows.map((x) => [x.barang_id, { qty: x.qty, biaya_satuan: x.b, nilai: x.nilai }]));
    expect(Y.map((b) => per.get(b.id))).toEqual(Y.map(() => ({ qty: "-1.000", biaya_satuan: 50_000, nilai: -50_000 })));
  });
});

describe("the tie-break uses the effective cost (biaya_satuan + biaya_tambahan), worked by hand", () => {
  it("lines 10 × 50,000 and 10 × 49,000 in one purchase, freight 20,000 on the 49,000 line only: 49,000 + 2,000 = 51,000 wins", async () => {
    const b = await barangBaru(k, CV);
    const j = await beli(k, PEMILIK, CV, { ...muatanBeli(SUP.non, b.id, b.sj, "10", 50_000), baris: [
      { barang_id: b.id, satuan_jual_id: b.sj, qty: "10", harga_satuan: 50_000 },
      { barang_id: b.id, satuan_jual_id: b.sj, qty: "10", harga_satuan: 49_000 }] }, pada("12:00"));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const murah = j.data.pembelian.baris.find((x: { biaya_satuan: number }) => x.biaya_satuan === 49_000);
    // before the freight: 50,000 > 49,000
    expect(await helper(b.id)).toBe(50_000);
    expect(await view(b.id)).toEqual([{ biaya_satuan: 50_000, biaya_tambahan: 0, biaya_terakhir: 50_000 }]);
    // freight 20,000 (expedition, not PKP: nilai_dibagi 20,000) by qty over the 49,000 line's 10 units:
    // ongkir_satuan = bb(20,000 × 1000, 10 × 1000) = 2,000; effective 49,000 + 2,000 = 51,000 > 50,000.
    await aksiOk(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: SUP.eks, nomor_tagihan: nomorBaru("EKS"),
      tanggal_tagihan: "2027-01-05", jumlah: 20_000, ppn_tertera: 0, metode: "qty", cara_bayar: "tempo",
      baris_pembelian_id: [murah.id] }, pada("12:10"));
    expect(await helper(b.id)).toBe(51_000);
    expect(await view(b.id)).toEqual([{ biaya_satuan: 49_000, biaya_tambahan: 2_000, biaya_terakhir: 51_000 }]);
    expect(await laporan(b.id)).toBe(51_000);
  });
});

describe("helper and view agree row by row on a mixed world", () => {
  it("every item of both stores: one view row per item with a non-reversed layer, its cost = _biaya_terakhir", async () => {
    // add a reversed tied purchase (both of its layers skipped) and a TOKO2 tied purchase to the world above
    const z = await barangBaru(k, CV);
    await beliBonus(z, "13:00", true);
    const p = await beli(k, PEMILIK, CV, { ...muatanBeli(SUP.non, z.id, z.sj, "1", 0), baris: [
      { barang_id: z.id, satuan_jual_id: z.sj, qty: "1", harga_satuan: 0 },
      { barang_id: z.id, satuan_jual_id: z.sj, qty: "1", harga_satuan: 90_000 }] }, pada("13:10"));
    expect(p.ok, JSON.stringify(p)).toBe(true);
    const s = await setuju(k, PEMILIK, CV, "batalkan_pembelian", {}, p.data.pembelian.id, pada("13:20"));
    await aksiOk(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: p.data.pembelian.id, alasan: "Harga salah",
      persetujuan_id: s }, pada("13:20"));
    expect(await helper(z.id)).toBe(50_000);
    const t = await barangBaru(k, TOKO2);
    const j2 = await beli(k, PEMILIK, TOKO2, { ...muatanBeli(SUP.non, t.id, t.sj, "3", 0, { tanggal_nota: "2027-02-03",
      tanggal_terima: "2027-02-03" }), baris: [{ barang_id: t.id, satuan_jual_id: t.sj, qty: "3", harga_satuan: 0 },
      { barang_id: t.id, satuan_jual_id: t.sj, qty: "4", harga_satuan: 70_000 }] }, o2);
    expect(j2.ok, JSON.stringify(j2)).toBe(true);
    expect(await helper(t.id)).toBe(70_000);

    const rows = await bacaView(k, "VBiayaTerakhirBarang");
    const fungsi = (await k.query(`SELECT b.id, b.toko_id, _biaya_terakhir(b.id)::bigint AS b FROM barang b`)).rows;
    const harap = fungsi.filter((x) => x.b !== null).map((x) => ({ toko_id: x.toko_id, barang_id: x.id, biaya_terakhir: Number(x.b) }))
      .sort((a, c) => a.barang_id.localeCompare(c.barang_id));
    const nyata = rows.map((x) => ({ toko_id: x.toko_id, barang_id: x.barang_id as string, biaya_terakhir: Number(x.biaya_terakhir) }))
      .sort((a, c) => a.barang_id.localeCompare(c.barang_id));
    expect(nyata).toEqual(harap);
    expect(nyata.length).toBeGreaterThan(2 * N);
    expect(nyata.some((x) => x.barang_id === BRG.cat && x.toko_id === TOKO2)).toBe(true);
  });
});
