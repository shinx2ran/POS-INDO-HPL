// [rev 3.19] (decision 289) The item's brand (barang.merek: simpan_barang, impor_barang column N) and the owner's
// latest cost per item (VBiayaTerakhirBarang, its SQL read from schema.gql; the owner-only check of its read
// BiayaTerakhirBarang is proved through the emulator, tests/emu/biaya-terakhir.test.ts). Every name and figure is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, PEMILIK, TOKO2, aksi, aksiOk, hitungBaris, isiUji, kunciBaru } from "./isi-uji.ts";
import { SUP, barangBaru, beli, muatanBeli, nomorBaru, setuju, siapkanBeli } from "./beli-bantu.ts";
import { bacaView } from "./saldo-bantu.ts";
import { pada } from "./opname-bantu.ts";

let db: DbUji;
let k: pg.Client;
beforeAll(async () => {
  db = await isiUji("merek_biaya");
  k = db.klien;
  await siapkanBeli(k);
});
afterAll(async () => {
  await db?.tutup();
});

const brg = async (id: string) => (await k.query("SELECT * FROM barang WHERE id = $1", [id])).rows[0];
const baru = (kode: string, lain: Record<string, unknown> = {}) => ({
  versi: 1, barang: { id: null, kode, nama: `Barang ${kode}`, kategori: "Uji", satuan_dasar: "lembar", ...lain },
  satuan: [{ id: null, satuan: "lembar", isi: "1" }],
});

describe("simpan_barang: merek like kategori (trimmed, at most 40), optional", () => {
  it("saved trimmed on a new item; absent on a new item = NULL", async () => {
    const j = await aksiOk(k, PEMILIK, CV, "simpan_barang", baru("MRK-1", { merek: "  Merek Uji Satu  " }));
    expect(j.data.barang.merek).toBe("Merek Uji Satu");
    expect((await brg(j.data.barang.id)).merek).toBe("Merek Uji Satu");
    const t = await aksiOk(k, PEMILIK, CV, "simpan_barang", baru("MRK-2"));
    expect(t.data.barang.merek).toBeNull();
  });
  it("updated; absent on an update keeps it; null or blank clears it; each change is audited, an unchanged one is not", async () => {
    const id = (await k.query("SELECT id FROM barang WHERE kode = 'MRK-1'")).rows[0].id as string;
    const audit = () => hitungBaris(k, "log_audit", "tabel = 'barang' AND rekaman_id = $1", [id]);
    const a0 = await audit();
    await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id, merek: "Merek Uji Dua" } });
    expect((await brg(id)).merek).toBe("Merek Uji Dua");
    expect(await audit()).toBe(a0 + 1);
    const log = (await k.query(`SELECT sebelum ->> 'merek' AS dari, sesudah ->> 'merek' AS ke FROM log_audit
      WHERE tabel = 'barang' AND rekaman_id = $1 ORDER BY waktu DESC, id DESC LIMIT 1`, [id])).rows[0];
    expect(log).toEqual({ dari: "Merek Uji Satu", ke: "Merek Uji Dua" });
    await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id, nama: "Barang MRK-1 Ganti" } });
    expect((await brg(id)).merek).toBe("Merek Uji Dua");
    await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id, merek: "Merek Uji Dua" } });
    expect(await audit()).toBe(a0 + 2);
    await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id, merek: "   " } });
    expect((await brg(id)).merek).toBeNull();
    await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id, merek: "Merek Uji Tiga" } });
    await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id, merek: null } });
    expect((await brg(id)).merek).toBeNull();
  });
  it("40 characters after trim are accepted; 41 or a non-string are MUATAN_TIDAK_VALID {kolom: barang.merek}", async () => {
    const empat = "M".repeat(40);
    expect((await aksiOk(k, PEMILIK, CV, "simpan_barang", baru("MRK-3", { merek: ` ${empat} ` }))).data.barang.merek).toBe(empat);
    for (const merek of ["M".repeat(41), 5, ["X"]]) {
      expect(await aksi(k, PEMILIK, CV, "simpan_barang", baru("MRK-4", { merek })))
        .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "barang.merek" } });
    }
  });
  it("a replay of simpan_barang with merek gives the first answer and writes nothing", async () => {
    const id = (await k.query("SELECT id FROM barang WHERE kode = 'MRK-2'")).rows[0].id as string;
    const kunci = kunciBaru();
    const m = { versi: 1, barang: { id, merek: "Merek Ulang Uji" } };
    const a = await aksiOk(k, PEMILIK, CV, "simpan_barang", m, { kunci });
    const n = await hitungBaris(k, "log_audit");
    const b = await aksi(k, PEMILIK, CV, "simpan_barang", m, { kunci });
    expect(b).toMatchObject({ ok: true, ulangan: true, data: a.data });
    expect(await hitungBaris(k, "log_audit")).toBe(n);
  });
  it("store separation: an item of the other store is BARANG_TOKO_LAIN, its brand untouched", async () => {
    await aksiOk(k, PEMILIK, TOKO2, "simpan_barang", { versi: 1, barang: { id: BRG.cat, merek: "Merek Toko Dua" } });
    const j = await aksi(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: BRG.cat, merek: "Merek CV" } });
    expect(j.kode).toBe("BARANG_TOKO_LAIN");
    expect(JSON.stringify(j)).not.toContain("Merek Toko Dua");
    expect((await brg(BRG.cat)).merek).toBe("Merek Toko Dua");
  });
});

describe("impor_barang: column N (Merek)", () => {
  const impor = (barang: Record<string, unknown>[], satuan_harga: Record<string, unknown>[] = []) =>
    aksi(k, PEMILIK, CV, "impor_barang", { versi: 1, batch_impor: "uji-merek", barang, satuan_harga, toqoo: [] });
  const B = (baris: number, a: string, lain: Record<string, unknown> = {}) =>
    ({ baris, a, b: `Barang ${a}`, d: "Uji", e: "CV", f: "lembar", ...lain });
  const S = (baris: number, a: string) => ({ baris, a, b: "lembar", c: "1", d: "10000" });
  const merek = async (kode: string) => (await k.query("SELECT merek FROM barang WHERE kode_kunci = lower($1)", [kode])).rows[0]?.merek;

  it("loads N trimmed; a file without N (version 5) loads with no brand; the first spelling in the store wins", async () => {
    const j = await impor([B(2, "IM-1", { n: "  Merek Impor  " }), B(3, "IM-2"), B(4, "IM-3", { n: "MEREK IMPOR" })],
      [S(2, "IM-1"), S(3, "IM-2"), S(4, "IM-3")]);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect([await merek("IM-1"), await merek("IM-2"), await merek("IM-3")]).toEqual(["Merek Impor", null, "Merek Impor"]);
  });
  it("a re-run without N, or with N empty, keeps the stored brand; a new N replaces it; a change is audited", async () => {
    expect((await impor([B(2, "IM-1")])).ok).toBe(true);
    expect((await impor([B(2, "IM-1", { n: "" })])).ok).toBe(true);
    expect(await merek("IM-1")).toBe("Merek Impor");
    const n = await hitungBaris(k, "log_audit", "tabel = 'barang'");
    const j = await impor([B(2, "IM-1", { n: "Merek Lain Uji" })]);
    expect(j.data.laporan.barang_diubah).toBe(1);
    expect(await merek("IM-1")).toBe("Merek Lain Uji");
    expect(await hitungBaris(k, "log_audit", "tabel = 'barang'")).toBe(n + 1);
  });
  it("N longer than 40 is a row error Barang:N:BARIS_TIDAK_VALID; an object in N refuses the call", async () => {
    const j = await impor([B(2, "IM-4", { n: "M".repeat(41) })], [S(2, "IM-4")]);
    expect(j.kode).toBe("IMPOR_ADA_GALAT");
    expect(j.rincian.baris.map((g: { lembar: string; baris: number; kolom: string; kode: string }) => `${g.lembar}:${g.baris}:${g.kolom}:${g.kode}`))
      .toEqual(["Barang:2:N:BARIS_TIDAK_VALID"]);
    expect((await impor([B(2, "IM-4", { n: { x: 1 } })], [S(2, "IM-4")])).kode).toBe("MUATAN_TIDAK_VALID");
  });
  it("a row with only N filled is not a blank row (it is checked)", async () => {
    const j = await impor([{ baris: 2, n: "Merek Saja" }]);
    expect(j.kode).toBe("IMPOR_ADA_GALAT");
  });
  it("the spelling is taken from the row's own store only, never from the other store's items", async () => {
    // TOKO2's cat carries "Merek Toko Dua" (above); a CV item imported as "MEREK TOKO DUA" keeps its own spelling
    const j = await impor([B(2, "IM-5", { n: "MEREK TOKO DUA" })], [S(2, "IM-5")]);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(await merek("IM-5")).toBe("MEREK TOKO DUA");
  });
});

describe("VBiayaTerakhirBarang: the newest layer's cost with its freight (3.7 Modal)", () => {
  const biaya = async (toko: string, barang: string) =>
    (await bacaView(k, "VBiayaTerakhirBarang", "toko_id = $1 AND barang_id = $2", [toko, barang])).map((x) => ({
      biaya_satuan: Number(x.biaya_satuan), biaya_tambahan: Number(x.biaya_tambahan), biaya_terakhir: Number(x.biaya_terakhir),
      tanggal_masuk: x.tanggal_masuk instanceof Date
        ? new Date(x.tanggal_masuk.getTime() - x.tanggal_masuk.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
        : String(x.tanggal_masuk),
    }));
  let X = { id: "", sj: "" };
  let p2 = "";

  it("an item without a layer has no row", async () => {
    X = await barangBaru(k, CV);
    expect(await biaya(CV, X.id)).toEqual([]);
  });
  it("picks the newest layer: two purchases on 5 Jan 2027, the later one counts", async () => {
    // non-PKP supplier: biaya_satuan = the price (no PPN). 10:00 4 × 22,000; 11:00 3 × 25,000.
    expect((await beli(k, PEMILIK, CV, muatanBeli(SUP.non, X.id, X.sj, "4", 22_000), pada("10:00"))).ok).toBe(true);
    const j = await beli(k, PEMILIK, CV, muatanBeli(SUP.non, X.id, X.sj, "3", 25_000), pada("11:00"));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    p2 = j.data.pembelian.id;
    expect(await biaya(CV, X.id)).toEqual([{ biaya_satuan: 25_000, biaya_tambahan: 0, biaya_terakhir: 25_000, tanggal_masuk: "2027-01-05" }]);
  });
  it("includes the split freight, exact to the rupiah (worked by hand)", async () => {
    // Freight bill 10,000 (expedition, not PKP: nilai_dibagi = 10,000), metode qty, over the 11:00 purchase only (3 units):
    // ongkir_satuan = bb(10,000 × 1000, 3 × 1000) = bb(10,000,000, 3,000) = 3,333.33 → 3,333 (half up).
    // Latest cost = biaya_satuan 25,000 + biaya_tambahan 3,333 = 28,333 per lembar.
    await aksiOk(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: SUP.eks, nomor_tagihan: nomorBaru("EKS"),
      tanggal_tagihan: "2027-01-05", jumlah: 10_000, ppn_tertera: 0, metode: "qty", cara_bayar: "tempo", pembelian_id: [p2] },
    pada("12:00"));
    expect(await biaya(CV, X.id)).toEqual([{ biaya_satuan: 25_000, biaya_tambahan: 3_333, biaya_terakhir: 28_333, tanggal_masuk: "2027-01-05" }]);
    // the same figure as _biaya_terakhir (the report's biaya_terakhir and the provisional cost)
    expect(Number((await k.query("SELECT _biaya_terakhir($1) AS b", [X.id])).rows[0].b)).toBe(28_333);
  });
  it("a reversed purchase's layer is skipped, as _biaya_terakhir skips it", async () => {
    const j = await beli(k, PEMILIK, CV, muatanBeli(SUP.non, X.id, X.sj, "2", 99_000), pada("13:00"));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect((await biaya(CV, X.id))[0]!.biaya_terakhir).toBe(99_000);
    const s = await setuju(k, PEMILIK, CV, "batalkan_pembelian", {}, j.data.pembelian.id, pada("14:00"));
    await aksiOk(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: j.data.pembelian.id, alasan: "Harga salah",
      persetujuan_id: s }, pada("14:00"));
    expect((await biaya(CV, X.id))[0]!.biaya_terakhir).toBe(28_333);
  });
  it("store separation: one row per item, under the item's own store; TOKO2 never reads a CV item, nor the CV a TOKO2 item", async () => {
    const cv = await bacaView(k, "VBiayaTerakhirBarang", "toko_id = $1", [CV]);
    const t2 = await bacaView(k, "VBiayaTerakhirBarang", "toko_id = $1", [TOKO2]);
    expect(cv.some((x) => x.barang_id === BRG.cat)).toBe(false);
    expect(t2.map((x) => x.barang_id)).toEqual([BRG.cat]);
    expect(Number(t2[0]!.biaya_terakhir)).toBe(200_000);
    expect(t2.some((x) => x.barang_id === X.id)).toBe(false);
    const semua = await bacaView(k, "VBiayaTerakhirBarang");
    const toko = new Map((await k.query("SELECT id, toko_id FROM barang")).rows.map((x) => [x.id, x.toko_id]));
    expect(semua.every((x) => toko.get(x.barang_id) === x.toko_id)).toBe(true);
    expect(new Set(semua.map((x) => x.barang_id)).size).toBe(semua.length);
  });
  it("no item action writes a cost: simpan_barang ignores a cost key, the import refuses Harga modal", async () => {
    await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: X.id, biaya_satuan: 1, biaya_terakhir: 1 } });
    expect((await biaya(CV, X.id))[0]!.biaya_terakhir).toBe(28_333);
    expect((await aksi(k, PEMILIK, CV, "impor_barang", { versi: 1, batch_impor: "uji-modal", barang: [],
      satuan_harga: [{ baris: 2, a: "IM-1", b: "lembar", c: "1", d: "10000", g: "5000" }] })).kode).toBe("MUATAN_TIDAK_VALID");
  });
});
