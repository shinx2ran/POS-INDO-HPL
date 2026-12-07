// sesuaikan_stok (spec 4.5 row, 4.7; 10.2 opname.test.ts "sesuaikan_stok (in base units)"): tambah at the
// newest layer's cost or the owner's cost, kurang by FIFO and never beyond the stock on hand (decision 231), the
// settlement of sales below zero after a tambah, the retur_toqoo flag, cost shown to pemilik only, every refusal code with nothing
// written, the penyesuaian_stok approval (asked, decided by pemilik, bound to item, direction and quantity),
// replay, two connections at once and the two stores apart. Every name and figure here is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, KONSULTAN, PEMILIK, SENIOR, SJ, TOKO2, W1, aksi, aksiOk, isiUji, kunciBaru } from "./isi-uji.ts";
import { buatPersetujuan, simpanNota } from "./jual-bantu.ts";
import { barangBaru } from "./beli-bantu.ts";
import { denganMasaTerkunci, identitas, jejakStok, mintaSetuju, muatOk, muatanStok, zodTerima } from "./saldo-bantu.ts";

let db: DbUji;
let k: pg.Client;
const o1 = { waktu: W1 };
/** 31 minutes after W1: an approval asked at W1 has expired. */
const W1_LEWAT = "2027-01-05T03:31:00.000Z";
const W2 = "2027-02-03T03:00:00.000Z";
const o2 = { waktu: W2 };
/** Minute m after W1 (10:0m WIB): each step its own time, so the layers' FIFO order is fixed. */
const om = (m: number) => ({ waktu: `2027-01-05T03:${String(m).padStart(2, "0")}:00.000Z` });

beforeAll(async () => {
  db = await isiUji("stok");
  k = db.klien;
  // TOKO2's opening stock (its own batch): cat 10 @200,000
  await muatOk(k, TOKO2, muatanStok([{ kode: "UJI-CAT", qty: "10", biaya: 200000 }]));
});
afterAll(async () => {
  await db?.tutup();
});

/** The penyesuaian_stok approval for this item, direction and quantity, asked by `uid`, decided by the owner. */
const setujuStok = (uid: string, barang: string, arah: string, qty: string, opsi = o1, toko = CV, lain: Record<string, unknown> = {}) =>
  mintaSetuju(k, uid, toko, "penyesuaian_stok", { barang_id: barang, arah, qty, ...lain }, opsi);
const sesuaikan = (uid: string, m: Record<string, unknown>, opsi: { waktu?: string; kunci?: string } = o1, toko = CV) =>
  aksi(k, uid, toko, "sesuaikan_stok", { versi: 1, alasan: "Barang rusak terkena air", ...m }, opsi);

describe("before the store's opening stock", () => {
  it("STOK_AWAL_BELUM_DIMUAT {toko_id}, after the payload checks and before the approval is used; nothing written", async () => {
    const s = await setujuStok(SENIOR, BRG.trip, "tambah", "2");
    const a = await jejakStok(k);
    expect(await sesuaikan(SENIOR, { barang_id: BRG.trip, arah: "tambah", qty: "2", persetujuan_id: s }))
      .toMatchObject({ ok: false, kode: "STOK_AWAL_BELUM_DIMUAT", rincian: { toko_id: CV } });
    expect(await jejakStok(k)).toEqual(a);
    // the opening load starts the store: trip 20 at 150,000 and kabel 50 m at 7,000
    await muatOk(k, CV, muatanStok([{ kode: "UJI-TRP9", qty: "20", biaya: 150000 }, { kode: "UJI-KBL", qty: "50", biaya: 7000 }]));
    const j = await sesuaikan(SENIOR, { barang_id: BRG.trip, arah: "tambah", qty: "2", persetujuan_id: s });
    expect(j.ok, JSON.stringify(j)).toBe(true);
  });
});

describe("tambah and kurang (4.7)", () => {
  it("a senior's tambah takes the newest layer's cost; the answer shows no cost; the approval is used once", async () => {
    // trip now: layer 20 @150,000 (opening) and 2 @150,000 (the first test's tambah)
    const s = await setujuStok(SENIOR, BRG.trip, "tambah", "3", om(1));
    const j = await sesuaikan(SENIOR, { barang_id: BRG.trip, arah: "tambah", qty: "3", persetujuan_id: s }, om(1));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.mutasi_stok).toHaveLength(1);
    expect(j.data.mutasi_stok[0]).toEqual({ id: expect.any(String), qty: "3.000", terbuka: false });
    expect(j.peringatan).toEqual([]);
    const r = await k.query(`SELECT m.jenis, m.qty::text, m.biaya_satuan::int, m.nilai::int, m.persetujuan_id, m.alasan, m.retur_toqoo,
        m.toko_id, l.sumber, l.qty_masuk::text, l.qty_sisa::text, l.tanggal_masuk::text
      FROM mutasi_stok m JOIN lapisan_stok l ON l.id = m.lapisan_stok_id WHERE m.id = $1`, [j.data.mutasi_stok[0].id]);
    expect(r.rows[0]).toEqual({ jenis: "penyesuaian", qty: "3.000", biaya_satuan: 150000, nilai: 450000, persetujuan_id: s,
      alasan: "Barang rusak terkena air", retur_toqoo: false, toko_id: CV, sumber: "penyesuaian", qty_masuk: "3.000", qty_sisa: "3.000",
      tanggal_masuk: "2027-01-05" });
    const p = await k.query("SELECT count(*)::int AS n, min(nilai_banding)::int AS b FROM permintaan_persetujuan WHERE kunci_pakai = $1", [s]);
    expect(p.rows[0]).toEqual({ n: 1, b: 0 });
  });

  it("the owner's tambah at its own cost, flagged retur_toqoo; the answer carries biaya_satuan and nilai", async () => {
    const s = await setujuStok(PEMILIK, BRG.trip, "tambah", "2", om(2), CV, { retur_toqoo: true });
    const j = await sesuaikan(PEMILIK, { barang_id: BRG.trip, arah: "tambah", qty: "2", biaya_satuan: 120000, retur_toqoo: true,
      persetujuan_id: s }, om(2));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.mutasi_stok).toEqual([{ id: expect.any(String), qty: "2.000", terbuka: false, biaya_satuan: 120000, nilai: 240000 }]);
    const r = await k.query("SELECT retur_toqoo, jenis FROM mutasi_stok WHERE id = $1", [j.data.mutasi_stok[0].id]);
    expect(r.rows[0]).toEqual({ retur_toqoo: true, jenis: "penyesuaian" });
  });

  it("kurang by FIFO across layers: 22 of 20 @150,000 + 2 @150,000 + 3 @150,000 + 2 @120,000", async () => {
    const sebelum = await identitas(k, BRG.trip);
    expect(sebelum).toMatchObject({ lapis: "27.000", buku_qty: "27.000", terbuka: "0.000", nilai_lapis: 3_990_000, buku: 3_990_000 });
    const s = await setujuStok(SENIOR, BRG.trip, "kurang", "22", om(3));
    const j = await sesuaikan(SENIOR, { barang_id: BRG.trip, arah: "kurang", qty: "22", persetujuan_id: s }, om(3));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.mutasi_stok.map((x: { qty: string; terbuka: boolean }) => [x.qty, x.terbuka])).toEqual([["-20.000", false], ["-2.000", false]]);
    expect(j.data.mutasi_stok[0]).not.toHaveProperty("nilai");
    // 22 × 150,000 out; left 3 @150,000 + 2 @120,000 = 690,000, and the ledger says the same
    expect(await identitas(k, BRG.trip)).toMatchObject({ lapis: "5.000", buku_qty: "5.000", terbuka: "0.000", nilai_lapis: 690_000, buku: 690_000 });
  });

  it("[rev 3.9] kurang beyond the stock on hand is STOK_TIDAK_CUKUP {barang_id, kode, butuh, tersedia}; nothing written (decision 231)", async () => {
    // the reviewers' case: 5 on hand (3 @150,000 + 2 @120,000), kurang 8 used to leave 3 open, and a later tambah
    // wrote a settlement (nilai_hpp) with no sale behind it
    const s = await setujuStok(PEMILIK, BRG.trip, "kurang", "8", om(4));
    const a = await jejakStok(k);
    const j = await sesuaikan(PEMILIK, { barang_id: BRG.trip, arah: "kurang", qty: "8", persetujuan_id: s }, om(4));
    expect(j).toMatchObject({ ok: false, kode: "STOK_TIDAK_CUKUP",
      rincian: { barang_id: BRG.trip, kode: "UJI-TRP9", butuh: "8.000", tersedia: "5.000" } });
    expect(await jejakStok(k)).toEqual(a);
    expect(await identitas(k, BRG.trip)).toMatchObject({ lapis: "5.000", buku_qty: "5.000", terbuka: "0.000", nilai_lapis: 690_000, buku: 690_000 });
  });

  it("kurang of exactly the stock on hand empties the layers by FIFO; no open movement, no warning", async () => {
    const s = await setujuStok(PEMILIK, BRG.trip, "kurang", "5", om(4));
    const j = await sesuaikan(PEMILIK, { barang_id: BRG.trip, arah: "kurang", qty: "5", persetujuan_id: s }, om(4));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.mutasi_stok).toEqual([
      { id: expect.any(String), qty: "-3.000", terbuka: false, biaya_satuan: 150000, nilai: -450000 },
      { id: expect.any(String), qty: "-2.000", terbuka: false, biaya_satuan: 120000, nilai: -240000 },
    ]);
    expect(j.peringatan).toEqual([]);
    expect(await identitas(k, BRG.trip)).toMatchObject({ lapis: "0.000", buku_qty: "0.000", terbuka: "0.000", nilai_lapis: 0, buku: 0 });
  });

  it("a tambah with nothing open writes no settlement: 4 @130,000 is a layer worth 520,000", async () => {
    const s = await setujuStok(PEMILIK, BRG.trip, "tambah", "4", om(5));
    const j = await sesuaikan(PEMILIK, { barang_id: BRG.trip, arah: "tambah", qty: "4", biaya_satuan: 130000, persetujuan_id: s }, om(5));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.peringatan).toEqual([]);
    expect((await k.query("SELECT count(*)::int AS n FROM penyelesaian_stok WHERE barang_id = $1", [BRG.trip])).rows[0].n).toBe(0);
    expect(await identitas(k, BRG.trip)).toMatchObject({ lapis: "4.000", buku_qty: "4.000", terbuka: "0.000", nilai_lapis: 520_000, buku: 520_000 });
  });

  it("a senior's tambah settling a sale below zero: the warning carries no nilai_hpp", async () => {
    await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, o1);
    // kabel 50 m @7,000: sell 60 m, 10 m open at 7,000
    const n = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: BRG.kabel, satuan_jual_id: SJ.kabel_meter, qty: "60" }] }, om(6));
    expect(n.ok, JSON.stringify(n)).toBe(true);
    expect(await identitas(k, BRG.kabel)).toMatchObject({ lapis: "0.000", terbuka: "10.000", buku: -70_000 });
    // [rev 3.9] (decision 231) below zero there is nothing on hand to take: tersedia 0
    const kr = await setujuStok(SENIOR, BRG.kabel, "kurang", "1", om(7));
    expect(await sesuaikan(SENIOR, { barang_id: BRG.kabel, arah: "kurang", qty: "1", persetujuan_id: kr }, om(7)))
      .toMatchObject({ ok: false, kode: "STOK_TIDAK_CUKUP", rincian: { barang_id: BRG.kabel, kode: "UJI-KBL", butuh: "1.000", tersedia: "0.000" } });
    const s = await setujuStok(SENIOR, BRG.kabel, "tambah", "12.5", om(7));
    const j = await sesuaikan(SENIOR, { barang_id: BRG.kabel, arah: "tambah", qty: "12.5", persetujuan_id: s }, om(7));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.mutasi_stok).toEqual([{ id: expect.any(String), qty: "12.500", terbuka: false }]);
    expect(j.peringatan).toEqual([expect.objectContaining({ kode: "STOK_MINUS_DISELESAIKAN",
      rincian: { barang: [{ barang_id: BRG.kabel, qty: "10.000" }] } })]);
    // at the newest layer's cost 7,000: nothing to adjust; 2.5 m left = 17,500 on both sides
    expect(await identitas(k, BRG.kabel)).toMatchObject({ lapis: "2.500", buku_qty: "2.500", terbuka: "0.000", nilai_lapis: 17_500, buku: 17_500 });
  });

  it("[rev 3.4] the quantity rule in base units: kurang 0.5 of a flagged meter item ok; 0.5 unflagged QTY_HARUS_BULAT; 2.25 QTY_PECAHAN_TIDAK_VALID", async () => {
    const s = await setujuStok(SENIOR, BRG.kabel, "kurang", "0.5", om(8));
    expect((await sesuaikan(SENIOR, { barang_id: BRG.kabel, arah: "kurang", qty: "0.5", persetujuan_id: s }, om(8))).ok).toBe(true);
    expect(await identitas(k, BRG.kabel)).toMatchObject({ lapis: "2.000", nilai_lapis: 14_000, buku: 14_000 });
    const t = await setujuStok(SENIOR, BRG.trip, "kurang", "0.5");
    const u = await setujuStok(SENIOR, BRG.kabel, "kurang", "2.25");
    const a = await jejakStok(k);
    expect(await sesuaikan(SENIOR, { barang_id: BRG.trip, arah: "kurang", qty: "0.5", persetujuan_id: t }))
      .toMatchObject({ kode: "QTY_HARUS_BULAT", rincian: { barang_id: BRG.trip } });
    expect((await sesuaikan(SENIOR, { barang_id: BRG.kabel, arah: "kurang", qty: "2.25", persetujuan_id: u })).kode).toBe("QTY_PECAHAN_TIDAK_VALID");
    // [rev 3.9] (decision 230) 0.0005 has 4 decimals: the qty reader refuses it before the rule
    // (MUATAN_TIDAK_VALID); QTY_TIDAK_VALID cannot occur in base units (isi 1) after the rule's step 2
    expect(await sesuaikan(SENIOR, { barang_id: BRG.kabel, arah: "kurang", qty: "0.0005", persetujuan_id: u }))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "qty" } });
    expect(await jejakStok(k)).toEqual(a);
  });

  it("tambah of an item with no layer at all: cost 0 with BIAYA_TIDAK_DIKETAHUI", async () => {
    const b = await barangBaru(k, CV);
    const s = await setujuStok(PEMILIK, b.id, "tambah", "4", om(9));
    const j = await sesuaikan(PEMILIK, { barang_id: b.id, arah: "tambah", qty: "4", persetujuan_id: s }, om(9));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.mutasi_stok).toEqual([{ id: expect.any(String), qty: "4.000", terbuka: false, biaya_satuan: 0, nilai: 0 }]);
    expect(j.peringatan).toEqual([expect.objectContaining({ kode: "BIAYA_TIDAK_DIKETAHUI", rincian: { barang_id: b.id, kode: expect.any(String) } })]);
  });
});

describe("refusals: every code, nothing written", () => {
  it("payload, role and item codes", async () => {
    const s = await setujuStok(SENIOR, BRG.trip, "tambah", "1");
    const a = await jejakStok(k);
    const cek = async (uid: string, m: Record<string, unknown>, harap: Record<string, unknown>) =>
      expect(await sesuaikan(uid, { barang_id: BRG.trip, arah: "tambah", qty: "1", persetujuan_id: s, ...m })).toMatchObject(harap);
    await cek(SENIOR, { alasan: "   " }, { kode: "ALASAN_WAJIB", rincian: { kolom: "alasan" } });
    await cek(SENIOR, { alasan: undefined }, { kode: "ALASAN_WAJIB" });
    await cek(SENIOR, { biaya_satuan: 100000 }, { kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "biaya_satuan", peran: "kasir_senior" } });
    await cek(SENIOR, { arah: "kurang", biaya_satuan: 100000 }, { kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "biaya_satuan" } });
    await cek(PEMILIK, { arah: "kurang", biaya_satuan: 100000 }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "biaya_satuan" } });
    await cek(SENIOR, { arah: "kurang", retur_toqoo: true }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "retur_toqoo" } });
    await cek(SENIOR, { arah: "naik" }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "arah" } });
    await cek(SENIOR, { qty: 1 }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "qty" } });
    await cek(SENIOR, { qty: "0" }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "qty" } });
    await cek(SENIOR, { persetujuan_id: null }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "persetujuan_id" } });
    await cek(SENIOR, { barang_id: kunciBaru() }, { kode: "BARANG_TIDAK_DITEMUKAN" });
    // another store's item reads as not found (two stores never mix)
    await cek(PEMILIK, { barang_id: BRG.cat }, { kode: "BARANG_TIDAK_DITEMUKAN", rincian: { barang_id: BRG.cat } });
    await cek(KASIR, {}, { kode: "PERAN_TIDAK_BOLEH" });
    await cek(KONSULTAN, {}, { kode: "PERAN_TIDAK_BOLEH" });
    expect(await jejakStok(k)).toEqual(a);
  });

  it("PERSETUJUAN_*: not found (also another store's), wrong kind, other item / direction / quantity, undecided, refused, used, expired, decided by a senior", async () => {
    const m = { barang_id: BRG.trip, arah: "tambah", qty: "1" };
    const lain = await mintaSetuju(k, PEMILIK, TOKO2, "penyesuaian_stok", { barang_id: BRG.cat, arah: "tambah", qty: "1" }, o2);
    const kas = await mintaSetuju(k, SENIOR, CV, "kas_keluar", { jumlah: 1000 }, o1);
    const kabel = await setujuStok(SENIOR, BRG.kabel, "tambah", "1");
    const kurang = await setujuStok(SENIOR, BRG.trip, "kurang", "1");
    const dua = await setujuStok(SENIOR, BRG.trip, "tambah", "2");
    const belum = await mintaSetuju(k, SENIOR, CV, "penyesuaian_stok", m, o1, null);
    const tolak = await mintaSetuju(k, SENIOR, CV, "penyesuaian_stok", m, o1, "ditolak");
    const basi = await setujuStok(SENIOR, BRG.trip, "tambah", "1");
    // decided by a senior (written directly: putuskan_persetujuan refuses it, next test): the use refuses it too
    const olehSenior = await buatPersetujuan(k, "penyesuaian_stok", { diminta: SENIOR, diputuskan: SENIOR, nilai: 0,
      waktu: "2027-01-05T02:50:00.000Z", rincian: m });
    // [rev 3.9] (decision 229) the retur_toqoo flag is approved too (false when not asked)
    const tanpaRetur = await setujuStok(SENIOR, BRG.trip, "tambah", "1");
    const denganRetur = await setujuStok(SENIOR, BRG.trip, "tambah", "1", o1, CV, { retur_toqoo: true });
    // the quantity is compared as a number: "1.0" approves "1"
    const satu = await setujuStok(SENIOR, BRG.trip, "tambah", "1.0");
    const a = await jejakStok(k);
    const cek = async (id: string, harap: Record<string, unknown>, opsi = o1) =>
      expect(await sesuaikan(SENIOR, { ...m, persetujuan_id: id }, opsi)).toMatchObject(harap);
    await cek(kunciBaru(), { kode: "PERSETUJUAN_TIDAK_DITEMUKAN" });
    await cek(lain, { kode: "PERSETUJUAN_TIDAK_DITEMUKAN" });
    await cek(kas, { kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { jenis_aksi: "kas_keluar", diharapkan: "penyesuaian_stok" } });
    await cek(kabel, { kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "barang_id" } });
    await cek(kurang, { kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "arah" } });
    await cek(dua, { kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "qty" } });
    expect(await sesuaikan(SENIOR, { ...m, retur_toqoo: true, persetujuan_id: tanpaRetur }))
      .toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "retur_toqoo", nilai: true, disetujui: false } });
    expect(await sesuaikan(SENIOR, { ...m, persetujuan_id: denganRetur }))
      .toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "retur_toqoo", nilai: false, disetujui: true } });
    await cek(belum, { kode: "PERSETUJUAN_BELUM_DIPUTUSKAN" });
    await cek(tolak, { kode: "PERSETUJUAN_DITOLAK" });
    await cek(basi, { kode: "PERSETUJUAN_KEDALUWARSA" }, { waktu: W1_LEWAT });
    await cek(olehSenior, { kode: "PERSETUJUAN_SENDIRI_DILARANG", rincian: { jenis_aksi: "penyesuaian_stok", diputuskan_oleh: SENIOR } });
    expect(await jejakStok(k)).toEqual(a);
    expect((await sesuaikan(SENIOR, { ...m, persetujuan_id: satu })).ok).toBe(true);
    const b = await jejakStok(k);
    expect(b).toEqual({ ...a, mutasi_stok: a.mutasi_stok + 1, lapisan_stok: a.lapisan_stok + 1, log_audit: a.log_audit + 1, dipakai: a.dipakai + 1 });
    await cek(satu, { kode: "PERSETUJUAN_SUDAH_DIPAKAI" });
    expect(await jejakStok(k)).toEqual(b);
  });

  it("minta_persetujuan penyesuaian_stok: rincian shape, no nota_id; only pemilik decides it", async () => {
    const minta = (r: unknown, lain: Record<string, unknown> = {}) =>
      aksi(k, SENIOR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "penyesuaian_stok", alasan: "Uji", rincian: r, ...lain }, o1);
    expect(await minta({ arah: "tambah", qty: "1" })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian.barang_id" } });
    expect(await minta({ barang_id: BRG.trip, arah: "x", qty: "1" })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian.arah" } });
    expect(await minta({ barang_id: BRG.trip, arah: "tambah", qty: 1 })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian.qty" } });
    expect(await minta({ barang_id: BRG.trip, arah: "tambah", qty: "1", retur_toqoo: "ya" }))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian.retur_toqoo" } });
    expect(await minta({ barang_id: BRG.trip, arah: "kurang", qty: "1", retur_toqoo: true }))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian.retur_toqoo" } });
    expect(await minta({ barang_id: BRG.trip, arah: "tambah", qty: "1" }, { nota_id: kunciBaru() }))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "nota_id" } });
    const j = await minta({ barang_id: BRG.trip, arah: "tambah", qty: "1" });
    expect(j.data.permintaan_persetujuan).toMatchObject({ jenis_aksi: "penyesuaian_stok", nilai_banding: 0, nilai_selisih: null });
    // the flag is stored in canonical form: false when not asked
    const r = await k.query("SELECT rincian FROM permintaan_persetujuan WHERE id = $1", [j.data.permintaan_persetujuan.id]);
    expect(r.rows[0].rincian).toEqual({ barang_id: BRG.trip, arah: "tambah", qty: "1", retur_toqoo: false });
    expect(await aksi(k, SENIOR, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: j.data.permintaan_persetujuan.id,
      keputusan: "disetujui", cara: "pin_di_kasir" }, o1)).toMatchObject({ kode: "PERSETUJUAN_SENDIRI_DILARANG", rincian: { jenis_aksi: "penyesuaian_stok" } });
  });
});

describe("[rev 3.9] the month lock hook (4.6)", () => {
  it("sesuaikan_stok calls _cek_masa_terbuka(toko, ctx.tanggal) after the store lock", async () => {
    const s = await setujuStok(SENIOR, BRG.trip, "tambah", "1");
    const j = await denganMasaTerkunci(k, () => sesuaikan(SENIOR, { barang_id: BRG.trip, arah: "tambah", qty: "1", persetujuan_id: s }));
    expect(j).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "masa_uji", toko_id: CV, tanggal: "2027-01-05" } });
  });
});

describe("replay and keys", () => {
  it("the same key and payload replays (one movement); the same key with another payload is KUNCI_SUDAH_DIPAKAI", async () => {
    const s = await setujuStok(SENIOR, BRG.trip, "tambah", "1");
    const kunci = kunciBaru();
    const m = { barang_id: BRG.trip, arah: "tambah", qty: "1", persetujuan_id: s };
    const a = await sesuaikan(SENIOR, m, { ...o1, kunci });
    expect(a.ok, JSON.stringify(a)).toBe(true);
    const n = await jejakStok(k);
    expect(await sesuaikan(SENIOR, m, { ...o1, kunci })).toEqual({ ...a, ulangan: true });
    expect((await sesuaikan(SENIOR, { ...m, qty: "2" }, { ...o1, kunci })).kode).toBe("KUNCI_SUDAH_DIPAKAI");
    expect(await jejakStok(k)).toEqual(n);
  });
});

describe("two stores never mix", () => {
  it("TOKO2's adjustment lands in TOKO2 only; a CV approval is not found in TOKO2", async () => {
    const cv = await setujuStok(PEMILIK, BRG.trip, "tambah", "1");
    expect((await sesuaikan(PEMILIK, { barang_id: BRG.cat, arah: "tambah", qty: "1", persetujuan_id: cv }, o2, TOKO2)).kode)
      .toBe("PERSETUJUAN_TIDAK_DITEMUKAN");
    // a CV item named in a TOKO2 call reads as not found
    const t2 = await mintaSetuju(k, PEMILIK, TOKO2, "penyesuaian_stok", { barang_id: BRG.trip, arah: "tambah", qty: "1" }, o2);
    expect((await sesuaikan(PEMILIK, { barang_id: BRG.trip, arah: "tambah", qty: "1", persetujuan_id: t2 }, o2, TOKO2)).kode)
      .toBe("BARANG_TIDAK_DITEMUKAN");
    const t3 = await mintaSetuju(k, PEMILIK, TOKO2, "penyesuaian_stok", { barang_id: BRG.cat, arah: "kurang", qty: "3" }, o2);
    const j = await sesuaikan(PEMILIK, { barang_id: BRG.cat, arah: "kurang", qty: "3", persetujuan_id: t3 }, o2, TOKO2);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const r = await k.query("SELECT DISTINCT toko_id FROM mutasi_stok WHERE permintaan_aksi_id = (SELECT id FROM permintaan_aksi WHERE kunci = $1)",
      [j.kunci]);
    expect(r.rows).toEqual([{ toko_id: TOKO2 }]);
    expect(await identitas(k, BRG.cat)).toMatchObject({ lapis: "7.000", nilai_lapis: 1_400_000, buku: 1_400_000 });
    // a CV senior is not a TOKO2 member
    expect((await sesuaikan(SENIOR, { barang_id: BRG.cat, arah: "kurang", qty: "1", persetujuan_id: t3 }, o2, TOKO2)).kode).toBe("BUKAN_ANGGOTA");
  });
});

describe("two connections at once (4.3 lock order)", () => {
  // [Builder decision] at fixed times, as the purchase races: two owner connections stand in for two devices
  let a: pg.Client;
  let b: pg.Client;
  let su: pg.Client;
  beforeAll(async () => {
    a = await db.bukaSebagai("postgres");
    b = await db.bukaSebagai("postgres");
    su = await db.bukaSebagai("postgres");
  });
  const tungguMenunggu = async () => {
    for (let i = 0; i < 200; i++) {
      const r = await su.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
      if (r.rows[0].n >= 1) return;
      await new Promise((s) => setTimeout(s, 10));
    }
    throw new Error("no call is waiting on a lock");
  };
  it("a kurang and a sale of the same item: the sale waits on the store lock, both save, each takes its own units", async () => {
    const s = await setujuStok(PEMILIK, BRG.trip, "tambah", "10");
    expect((await sesuaikan(PEMILIK, { barang_id: BRG.trip, arah: "tambah", qty: "10", biaya_satuan: 100000, persetujuan_id: s })).ok).toBe(true);
    const sebelum = await identitas(k, BRG.trip);
    const t = await setujuStok(SENIOR, BRG.trip, "kurang", "4");
    await a.query("BEGIN");
    const x = await aksi(a, SENIOR, CV, "sesuaikan_stok", { versi: 1, barang_id: BRG.trip, arah: "kurang", qty: "4", alasan: "Pecah",
      persetujuan_id: t }, o1);
    const y = simpanNota(b, KASIR, CV, { baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "3" }] }, o1);
    await tungguMenunggu();
    await a.query("COMMIT");
    expect([x.ok, (await y).ok]).toEqual([true, true]);
    const sesudah = await identitas(k, BRG.trip);
    expect(Number(sesudah.lapis)).toBe(Number(sebelum.lapis) - 7);
    expect(sesudah.buku_qty).toBe(sesudah.lapis);
    expect(sesudah.buku).toBe(sesudah.nilai_lapis);
  });
  it("one approval used by two calls at once: one saves, the other PERSETUJUAN_SUDAH_DIPAKAI", async () => {
    const s = await setujuStok(SENIOR, BRG.trip, "kurang", "1");
    const m = { versi: 1, barang_id: BRG.trip, arah: "kurang", qty: "1", alasan: "Hilang", persetujuan_id: s };
    await a.query("BEGIN");
    const x = await aksi(a, SENIOR, CV, "sesuaikan_stok", m, o1);
    const y = aksi(b, SENIOR, CV, "sesuaikan_stok", m, o1);
    await tungguMenunggu();
    await a.query("COMMIT");
    expect([x.ok, (await y).kode]).toEqual([true, "PERSETUJUAN_SUDAH_DIPAKAI"]);
  });
});

describe("packages/kontrak", () => {
  it("zod accepts every sesuaikan_stok and minta_persetujuan payload the database accepted", async () => {
    const z = await zodTerima(k, ["sesuaikan_stok", "minta_persetujuan", "muat_saldo_awal"]);
    expect(z.ditolak).toEqual([]);
    expect(z.aksi).toEqual(["minta_persetujuan", "muat_saldo_awal", "sesuaikan_stok"]);
  });
});
