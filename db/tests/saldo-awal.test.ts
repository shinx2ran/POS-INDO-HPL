// muat_saldo_awal (spec 4.5 row, 2.3.13, 2.3.28, 4.7; 10.2 saldo-awal.test.ts; decisions 30, 134, 152): the
// stock batch (layers, movements, the quantity rule as BARIS_TIDAK_VALID, the settlement of a sale below zero),
// Piutang awal (first and later batches, dates, duplicate numbers, catatan, the customer by code, the two stores
// apart, _saldo_tempo and VTagihanTerbuka), the float (the store's first session), every refusal code with
// nothing written, the role and route checks, replay and two connections at once. The tool parts of the 10.2
// row (muat-saldo-awal.mjs --coba) are a later job. Every name and figure here is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, PLG1, SJ, TOKO2, W1, aksi, aksiOk, isiUji, kunciBaru } from "./isi-uji.ts";
import { simpanNota } from "./jual-bantu.ts";
import {
  TGL_MUAT, W_MUAT, bacaView, denganMasaTerkunci, identitas, jejakStok, muat, muatOk, muatanModal, muatanPiutang, muatanStok, zodTerima,
} from "./saldo-bantu.ts";

let db: DbUji;
let k: pg.Client;
let PLG2 = "";
const W2 = "2027-02-03T03:00:00.000Z";
/** Minute m after W1 (10:0m WIB, 2027-01-05). */
const om = (m: number) => ({ waktu: `2027-01-05T03:${String(m).padStart(2, "0")}:00.000Z` });

beforeAll(async () => {
  db = await isiUji("saldo_awal");
  k = db.klien;
  PLG2 = (await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: "PLG-UJI2", nama: "Toko Uji Bangunan Dua",
    jenis: "tukang", orang_badan: "badan" } }, { waktu: "2026-11-20T03:00:00.000Z" })).data.pelanggan.id;
});
afterAll(async () => {
  await db?.tutup();
});

describe("stok", () => {
  it("[rev 3.4] the CV's first batch: 20 lembar @150,000 and 12.5 m of a meter item @7,000, layers dated the load day", async () => {
    const m = muatanStok([{ kode: " uji-trp9 ", qty: "20", biaya: 150000, tanggal_masuk: "2026-11-24" },
      { kode: "UJI-KBL", qty: "12.5", biaya: 7000 }]);
    expect(m.total_nilai).toBe(3_087_500);
    const j = await muatOk(k, CV, m);
    expect(j.data.batch).toEqual({ id: expect.any(String), jenis: "stok", nomor_batch: m.nomor_batch, jumlah_baris: 2,
      total_qty: "32.500", total_nilai: 3_087_500, sesi_kas_id: null });
    expect(j.peringatan).toEqual([]);
    const b = await k.query("SELECT toko_id, jenis, jumlah_baris, total_qty::text, total_nilai::int, berkas_sha256, dibuat_oleh FROM batch_saldo_awal WHERE id = $1",
      [j.data.batch.id]);
    expect(b.rows[0]).toEqual({ toko_id: CV, jenis: "stok", jumlah_baris: 2, total_qty: "32.500", total_nilai: 3_087_500,
      berkas_sha256: m.berkas_sha256, dibuat_oleh: PEMILIK });
    const l = await k.query(`SELECT l.barang_id, l.sumber, l.qty_masuk::text, l.qty_sisa::text, l.biaya_satuan::int, l.tanggal_masuk::text,
        ms.jenis, ms.qty::text, ms.nilai::int, ms.tanggal::text, ms.batch_saldo_awal_id = l.batch_saldo_awal_id AS sama
      FROM lapisan_stok l JOIN mutasi_stok ms ON ms.lapisan_stok_id = l.id WHERE l.batch_saldo_awal_id = $1 ORDER BY l.biaya_satuan`, [j.data.batch.id]);
    expect(l.rows).toEqual([
      { barang_id: BRG.kabel, sumber: "saldo_awal", qty_masuk: "12.500", qty_sisa: "12.500", biaya_satuan: 7000, tanggal_masuk: TGL_MUAT,
        jenis: "saldo_awal", qty: "12.500", nilai: 87_500, tanggal: TGL_MUAT, sama: true },
      { barang_id: BRG.trip, sumber: "saldo_awal", qty_masuk: "20.000", qty_sisa: "20.000", biaya_satuan: 150000, tanggal_masuk: TGL_MUAT,
        jenis: "saldo_awal", qty: "20.000", nilai: 3_000_000, tanggal: TGL_MUAT, sama: true },
    ]);
    const a = await k.query("SELECT tabel, sesudah FROM log_audit WHERE rekaman_id = $1", [j.data.batch.id]);
    expect(a.rows[0]).toMatchObject({ tabel: "batch_saldo_awal", sesudah: { jenis: "stok", tanggal: TGL_MUAT, total_nilai: 3_087_500 } });
    expect(await identitas(k, BRG.trip)).toMatchObject({ lapis: "20.000", buku: 3_000_000, nilai_lapis: 3_000_000 });
  });

  it("biaya_satuan 0 is accepted; an empty stock batch too", async () => {
    const j = await muatOk(k, CV, muatanStok([{ kode: "UJI-KBL", qty: "5", biaya: 0 }]));
    expect(j.data.batch).toMatchObject({ total_qty: "5.000", total_nilai: 0 });
    expect((await muatOk(k, CV, muatanStok([]))).data.batch).toMatchObject({ jumlah_baris: 0, total_qty: "0.000", total_nilai: 0 });
  });

  it("BARIS_TIDAK_VALID lists every failing row: 12.5 unflagged, 12.25, an unknown code, a code twice, tanggal_masuk after the batch; nothing written", async () => {
    const a = await jejakStok(k);
    const j = await muat(k, CV, muatanStok([
      { kode: "UJI-TRP9", qty: "12.5", biaya: 1000 }, { kode: "UJI-KBL", qty: "12.25", biaya: 1000 },
      { kode: "TIDAK-ADA", qty: "1", biaya: 1000 }, { kode: "uji-kbl", qty: "1", biaya: 1000 },
      { kode: "UJI-TRP9", qty: "1", biaya: 1000, tanggal_masuk: "2026-11-26" }]));
    expect(j).toMatchObject({ ok: false, kode: "BARIS_TIDAK_VALID" });
    expect(j.rincian.baris).toEqual([
      { no: 1, kolom: "kode_barang" }, { no: 1, kolom: "qty" }, { no: 2, kolom: "kode_barang" }, { no: 2, kolom: "qty" },
      { no: 3, kolom: "kode_barang" }, { no: 4, kolom: "kode_barang" }, { no: 5, kolom: "kode_barang" }, { no: 5, kolom: "tanggal_masuk" }]);
    expect(await jejakStok(k)).toEqual(a);
  });

  it("BARANG_TOKO_LAIN (another store's item), TOTAL_KONTROL_BEDA (rows or value), BATCH_SUDAH_DIMUAT; nothing written", async () => {
    const a = await jejakStok(k);
    expect(await muat(k, CV, muatanStok([{ kode: "UJI-TRP9", qty: "1", biaya: 1 }, { kode: "UJI-CAT", qty: "2", biaya: 1 }])))
      .toMatchObject({ kode: "BARANG_TOKO_LAIN", rincian: { baris: [2], kode: ["UJI-CAT"] } });
    expect(await muat(k, CV, muatanStok([{ kode: "UJI-TRP9", qty: "3", biaya: 1001 }], { total_nilai: 3002 })))
      .toMatchObject({ kode: "TOTAL_KONTROL_BEDA", rincian: { total_nilai: 3002, total_nilai_dihitung: 3003 } });
    expect(await muat(k, CV, muatanStok([{ kode: "UJI-TRP9", qty: "3", biaya: 1001 }], { jumlah_baris: 2 })))
      .toMatchObject({ kode: "TOTAL_KONTROL_BEDA", rincian: { jumlah_baris: 2, jumlah_baris_dihitung: 1 } });
    const m = muatanStok([{ kode: "UJI-TRP9", qty: "1", biaya: 1 }]);
    await muatOk(k, CV, m);
    const b = await jejakStok(k);
    expect(await muat(k, CV, { ...m, baris: [] })).toMatchObject({ kode: "BATCH_SUDAH_DIMUAT", rincian: { jenis: "stok", nomor_batch: m.nomor_batch } });
    expect(await jejakStok(k)).toEqual(b);
    expect(b.batch_saldo_awal).toBe(a.batch_saldo_awal + 1);
  });

  it("payload shapes are MUATAN_TIDAK_VALID", async () => {
    const m = muatanStok([{ kode: "UJI-TRP9", qty: "1", biaya: 1 }]);
    const cek = async (lain: Record<string, unknown>, kolom: string) =>
      expect(await muat(k, CV, { ...m, ...lain })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom } });
    await cek({ jenis: "utang" }, "jenis");
    await cek({ nomor_batch: "  " }, "nomor_batch");
    await cek({ berkas_sha256: "abc" }, "berkas_sha256");
    await cek({ tanggal: "2026-02-30" }, "tanggal");
    await cek({ jumlah_baris: -1 }, "jumlah_baris");
    await cek({ total_nilai: 1.5 }, "total_nilai");
    await cek({ baris: {} }, "baris");
    await cek({ baris: [{ no: 1, kode_barang: "UJI-TRP9", qty: 1, biaya_satuan: 1 }] }, "baris[1].qty");
    await cek({ baris: [{ no: 1, kode_barang: "UJI-TRP9", qty: "0.0005", biaya_satuan: 1 }] }, "baris[1].qty");
    await cek({ baris: [{ no: 0, kode_barang: "UJI-TRP9", qty: "1", biaya_satuan: 1 }] }, "baris[1].no");
    await cek({ baris: [{ no: 1, kode_barang: "UJI-TRP9", qty: "1", biaya_satuan: 1 }, { no: 1, kode_barang: "UJI-KBL", qty: "1", biaya_satuan: 1 }] },
      "baris[2].no");
    await cek({ baris: [{ no: 1, kode_barang: "UJI-TRP9", qty: "1", biaya_satuan: -1 }] }, "baris[1].biaya_satuan");
    expect((await muat(k, CV, { ...m, versi: 2 })).kode).toBe("VERSI_MUATAN_TIDAK_DIDUKUNG");
  });

  it("the opening load settles a sale below zero (4.7): TOKO2 sold 3 before its stock was loaded", async () => {
    const n = await simpanNota(k, PEMILIK, TOKO2, { baris: [{ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "3" }], bayar: "transfer" },
      { waktu: W2 });
    expect(n.ok, JSON.stringify(n)).toBe(true);
    expect(n.peringatan.map((p) => p.kode).sort()).toEqual(["BIAYA_TIDAK_DIKETAHUI", "STOK_MINUS"]);
    expect(await identitas(k, BRG.cat)).toMatchObject({ lapis: "0.000", terbuka: "3.000", buku: 0 });
    const j = await muatOk(k, TOKO2, muatanStok([{ kode: "UJI-CAT", qty: "10", biaya: 200000 }], { tanggal: "2027-02-03" }), { waktu: W2 });
    expect(j.peringatan).toEqual([expect.objectContaining({ kode: "STOK_MINUS_DISELESAIKAN",
      rincian: { barang: [{ barang_id: BRG.cat, qty: "3.000", nilai_hpp: 600_000 }] } })]);
    // 10 in at 2,000,000, the open 3 settled at 200,000 each: 7 left = 1,400,000 on both sides
    expect(await identitas(k, BRG.cat)).toEqual({ lapis: "7.000", buku_qty: "7.000", terbuka: "0.000", nilai_lapis: 1_400_000,
      buku: 1_400_000, nilai_terbuka: 0 });
    const r = await k.query("SELECT DISTINCT toko_id FROM lapisan_stok WHERE batch_saldo_awal_id = $1", [j.data.batch.id]);
    expect(r.rows).toEqual([{ toko_id: TOKO2 }]);
  });
});

describe("piutang_awal [rev 3.3]", () => {
  let pertama = "";
  it("the CV's first batch: codes without case, nomor_asal trimmed, catatan kept (250 characters accepted)", async () => {
    const m = muatanPiutang([
      { kode: "PLG-UJI1", nomor: "Nota 0457", tanggal_asal: "2026-11-10", jatuh_tempo: "2027-02-10", jumlah: 1_250_000,
        catatan: "Belum dicek dengan pelanggan saat dimuat; buku hijau" },
      { kode: " plg-uji2 ", nomor: "  AWAL-PLG-UJI2-1 ", tanggal_asal: "2026-10-01", jatuh_tempo: "2027-01-31", jumlah: 800_000,
        catatan: "c".repeat(250) }]);
    const j = await muatOk(k, CV, m);
    pertama = j.data.batch.id;
    expect(j.data.batch).toEqual({ id: expect.any(String), jenis: "piutang_awal", nomor_batch: m.nomor_batch, jumlah_baris: 2,
      total_qty: null, total_nilai: 2_050_000, sesi_kas_id: null });
    const r = await k.query(`SELECT toko_id, pelanggan_id, nomor_asal, tanggal_asal::text, jatuh_tempo::text, jumlah::int, char_length(catatan) AS c
      FROM piutang_awal WHERE batch_saldo_awal_id = $1 ORDER BY jumlah`, [pertama]);
    expect(r.rows).toEqual([
      { toko_id: CV, pelanggan_id: PLG2, nomor_asal: "AWAL-PLG-UJI2-1", tanggal_asal: "2026-10-01", jatuh_tempo: "2027-01-31", jumlah: 800_000, c: 250 },
      { toko_id: CV, pelanggan_id: PLG1, nomor_asal: "Nota 0457", tanggal_asal: "2026-11-10", jatuh_tempo: "2027-02-10", jumlah: 1_250_000, c: 52 },
    ]);
    const v = (await bacaView(k, "VTagihanTerbuka", "piutang_awal_id IS NOT NULL AND toko_id = $1", [CV]))
      .map((x) => ({ nomor: x.nomor, batch_saldo_awal_id: x.batch_saldo_awal_id, dimuat_kemudian: x.dimuat_kemudian }))
      .sort((x, y) => String(x.nomor).localeCompare(String(y.nomor)));
    expect(v).toEqual([{ nomor: "AWAL-PLG-UJI2-1", batch_saldo_awal_id: pertama, dimuat_kemudian: false },
      { nomor: "Nota 0457", batch_saldo_awal_id: pertama, dimuat_kemudian: false }]);
    expect((await muat(k, CV, { ...m, baris: [] })).kode).toBe("BATCH_SUDAH_DIMUAT");
  });

  it("a later batch after the store's notas exist: accepted, no nota or sale, counted at once in _saldo_tempo and the overdue check", async () => {
    const n = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1" }], bayar: "transfer" }, om(0));
    expect(n.ok, JSON.stringify(n)).toBe(true);
    const nota = await k.query("SELECT count(*)::int AS n, sum(total)::bigint AS t, sum(ppn)::bigint AS p FROM nota WHERE toko_id = $1", [CV]);
    const saldo = async () => (await k.query("SELECT saldo::bigint AS s, saldo_lewat::bigint AS l FROM _saldo_tempo($1, $2, '2027-01-05')", [CV, PLG1])).rows[0];
    expect(await saldo()).toEqual({ s: "1250000", l: "0" });
    const j = await muatOk(k, CV, muatanPiutang([{ kode: "PLG-UJI1", nomor: "Buku 12", tanggal_asal: "2026-11-20", jatuh_tempo: "2026-12-31",
      jumlah: 300_000 }], { tanggal: "2027-01-05" }), om(1));
    expect(j.data.batch.total_nilai).toBe(300_000);
    const a = await k.query("SELECT tanggal_asal::text FROM piutang_awal WHERE batch_saldo_awal_id = $1", [j.data.batch.id]);
    expect(a.rows).toEqual([{ tanggal_asal: "2026-11-20" }]);
    expect((await k.query("SELECT count(*)::int AS n, sum(total)::bigint AS t, sum(ppn)::bigint AS p FROM nota WHERE toko_id = $1", [CV])).rows)
      .toEqual(nota.rows);
    expect(await saldo()).toEqual({ s: "1550000", l: "300000" });
    const v = (await bacaView(k, "VTagihanTerbuka", "nomor = 'Buku 12'"))
      .map((x) => ({ batch_saldo_awal_id: x.batch_saldo_awal_id, dimuat_kemudian: x.dimuat_kemudian }));
    expect(v).toEqual([{ batch_saldo_awal_id: j.data.batch.id, dimuat_kemudian: true }]);
    // the next tempo nota of that customer meets the overdue row
    const t = await simpanNota(k, KASIR, CV, { pelanggan_id: PLG1, bayar: "tempo",
      baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1" }] }, om(2));
    expect(t).toMatchObject({ ok: false, kode: "TEMPO_JATUH_TEMPO", rincian: { saldo_lewat: 300_000 } });
  });

  it("BARIS_TIDAK_VALID with every failing row, nothing written: numbers already loaded or twice (trim, case), dates, catatan 251, Umum, 0", async () => {
    const a = await jejakStok(k);
    const r = (no: number, x: Partial<{ kode: string; nomor: string; tanggal_asal: string; jatuh_tempo: string; jumlah: number; catatan: string }>) =>
      ({ kode: "PLG-UJI2", nomor: `Baris ${no}`, tanggal_asal: "2026-11-01", jatuh_tempo: "2026-12-15", jumlah: 1000, ...x });
    const j = await muat(k, CV, muatanPiutang([
      r(1, { nomor: " nota 0457" }), r(2, { nomor: "Nota 0458" }), r(3, { nomor: " nota 0458 " }), r(4, { tanggal_asal: "2026-12-01" }),
      r(5, { catatan: "d".repeat(251) }), r(6, { jatuh_tempo: "2026-10-31" }), r(7, { kode: "umum" }), r(8, { jumlah: 0 }), r(9, {}),
      r(10, { tanggal_asal: "2027-01-06", jatuh_tempo: "2027-01-31" })], { tanggal: "2027-01-05" }), om(3));
    expect(j).toMatchObject({ ok: false, kode: "BARIS_TIDAK_VALID" });
    expect(j.rincian.baris).toEqual([{ no: 1, kolom: "nomor_asal" }, { no: 2, kolom: "nomor_asal" }, { no: 3, kolom: "nomor_asal" },
      { no: 4, kolom: "tanggal_asal" }, { no: 5, kolom: "catatan" }, { no: 6, kolom: "jatuh_tempo" }, { no: 7, kolom: "kode_pelanggan" },
      { no: 8, kolom: "jumlah" }, { no: 10, kolom: "tanggal_asal" }]);
    // tanggal_asal after the batch tanggal; the batch tanggal after today
    expect((await muat(k, CV, muatanPiutang([r(1, { tanggal_asal: "2026-11-21" })], { tanggal: "2026-11-20" }))).rincian)
      .toEqual({ baris: [{ no: 1, kolom: "tanggal_asal" }] });
    expect(await muat(k, CV, muatanPiutang([r(1, {})], { tanggal: "2026-11-26" })))
      .toMatchObject({ kode: "BARIS_TIDAK_VALID", rincian: { kolom: "tanggal", baris: [], tanggal: "2026-11-26", hari_ini: TGL_MUAT } });
    // a stock or float batch dated after today too
    expect(await muat(k, CV, muatanStok([], { tanggal: "2026-11-26" }))).toMatchObject({ kode: "BARIS_TIDAK_VALID", rincian: { kolom: "tanggal" } });
    expect(await jejakStok(k)).toEqual(a);
  });

  it("PELANGGAN_TIDAK_DITEMUKAN for an unknown code (rows listed); nothing written", async () => {
    const a = await jejakStok(k);
    expect(await muat(k, CV, muatanPiutang([{ kode: "PLG-UJI2", nomor: "X-1", tanggal_asal: "2026-11-01", jatuh_tempo: "2026-12-01", jumlah: 5 },
      { kode: "PLG-TIDAK-ADA", nomor: "X-2", tanggal_asal: "2026-11-01", jatuh_tempo: "2026-12-01", jumlah: 5 }])))
      .toMatchObject({ kode: "PELANGGAN_TIDAK_DITEMUKAN", rincian: { baris: [2], kode: ["PLG-TIDAK-ADA"] } });
    expect(await jejakStok(k)).toEqual(a);
  });

  // [rev 3.56] kM-3: a switched-off customer has no open debt, so none is loaded onto him either
  it("PELANGGAN_NONAKTIF for customers who are switched off (rows listed, as an unknown code); nothing written; loads once he is on again", async () => {
    const plg = (p: Record<string, unknown>) => aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: p }, { waktu: "2026-11-20T03:00:00.000Z" });
    const id = (await plg({ id: null, kode: "PLG-LIBUR", nama: "Toko Uji Libur", jenis: "langganan", orang_badan: "orang_pribadi" })).data.pelanggan.id;
    await plg({ id, aktif: false });
    const r = (kode: string, nomor: string, jumlah = 750_000) => ({ kode, nomor, tanggal_asal: "2026-10-01", jatuh_tempo: "2026-12-20", jumlah });
    const m = muatanPiutang([r("PLG-UJI2", "OFF-1", 5), r("plg-libur", "OFF-2"), r("PLG-UJI2", "OFF-3", 5), r("PLG-LIBUR", "OFF-4", 5)]);
    const a = await jejakStok(k);
    for (const toko of [CV, TOKO2]) {
      expect(await muat(k, toko, m)).toMatchObject({ ok: false, kode: "PELANGGAN_NONAKTIF", rincian: { baris: [2, 4], kode: ["plg-libur", "PLG-LIBUR"] } });
    }
    // an unknown code in the same file is reported first, as before; a bad cell before both
    expect(await muat(k, CV, muatanPiutang([r("PLG-LIBUR", "OFF-5"), r("PLG-TIDAK-ADA", "OFF-6")])))
      .toMatchObject({ kode: "PELANGGAN_TIDAK_DITEMUKAN", rincian: { baris: [2], kode: ["PLG-TIDAK-ADA"] } });
    expect(await muat(k, CV, muatanPiutang([r("PLG-LIBUR", "OFF-5", 0)]))).toMatchObject({ kode: "BARIS_TIDAK_VALID", rincian: { baris: [{ no: 1, kolom: "jumlah" }] } });
    expect(await jejakStok(k)).toEqual(a);
    await plg({ id, aktif: true });
    expect((await muatOk(k, CV, m)).data.batch).toMatchObject({ jumlah_baris: 4, total_nilai: 750_015 });
  });

  it("a CV customer in a TOKO2 batch lands in TOKO2 only; TOKO2's own mulai_jual bounds its rows (first batch)", async () => {
    const cv = (await k.query("SELECT saldo::bigint AS s FROM _saldo_tempo($1, $2, '2027-02-03')", [CV, PLG1])).rows[0].s;
    expect((await muat(k, TOKO2, muatanPiutang([{ kode: "PLG-UJI1", nomor: "T2-1", tanggal_asal: "2027-02-01", jatuh_tempo: "2027-02-28",
      jumlah: 5000 }], { tanggal: "2027-02-03" }), { waktu: W2 })).rincian).toEqual({ baris: [{ no: 1, kolom: "tanggal_asal" }] });
    // the same number as a CV row is free in TOKO2: numbers are per store
    const j = await muatOk(k, TOKO2, muatanPiutang([{ kode: "PLG-UJI1", nomor: "Nota 0457", tanggal_asal: "2027-01-15", jatuh_tempo: "2027-02-28",
      jumlah: 450_000 }], { tanggal: "2027-02-03" }), { waktu: W2 });
    const r = await k.query("SELECT toko_id FROM piutang_awal WHERE batch_saldo_awal_id = $1", [j.data.batch.id]);
    expect(r.rows).toEqual([{ toko_id: TOKO2 }]);
    expect((await k.query("SELECT saldo::bigint AS s FROM _saldo_tempo($1, $2, '2027-02-03')", [TOKO2, PLG1])).rows[0].s).toBe("450000");
    expect((await k.query("SELECT saldo::bigint AS s FROM _saldo_tempo($1, $2, '2027-02-03')", [CV, PLG1])).rows[0].s).toBe(cv);
  });
});

describe("modal_awal (decision 30)", () => {
  it("opens the store's first session with the float; a second float is SESI_SUDAH_PERNAH_ADA, the same batch BATCH_SUDAH_DIMUAT", async () => {
    const a = await jejakStok(k);
    expect(await muat(k, CV, muatanModal(500_000, { baris: [{ no: 1, jumlah: 500_000 }, { no: 2, jumlah: 1 }], jumlah_baris: 2 })))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "baris" } });
    expect(await muat(k, CV, muatanModal(500_000, { total_nilai: 400_000 })))
      .toMatchObject({ kode: "TOTAL_KONTROL_BEDA", rincian: { total_nilai: 400_000, total_nilai_dihitung: 500_000 } });
    // [rev 3.9] (decision 234) the float is capped as buka_sesi_kas caps it: 100,000,000, the same refusal code
    expect(await muat(k, CV, muatanModal(100_000_001)))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "baris[1].jumlah" } });
    expect(await jejakStok(k)).toEqual(a);
    const m = muatanModal(500_000);
    const j = await muatOk(k, CV, m);
    expect(j.data.batch).toEqual({ id: expect.any(String), jenis: "modal_awal", nomor_batch: m.nomor_batch, jumlah_baris: 1, total_qty: null,
      total_nilai: 500_000, sesi_kas_id: expect.any(String) });
    const s = await k.query("SELECT toko_id, tanggal::text, modal_awal::int, toko_terbuka, batch_saldo_awal_id, dibuka_oleh FROM sesi_kas WHERE id = $1",
      [j.data.batch.sesi_kas_id]);
    expect(s.rows[0]).toEqual({ toko_id: CV, tanggal: TGL_MUAT, modal_awal: 500_000, toko_terbuka: CV, batch_saldo_awal_id: j.data.batch.id,
      dibuka_oleh: PEMILIK });
    const b = await jejakStok(k);
    expect(await muat(k, CV, muatanModal(100_000))).toMatchObject({ kode: "SESI_SUDAH_PERNAH_ADA", rincian: { sesi_kas_id: j.data.batch.sesi_kas_id } });
    // the cap itself is allowed: past the payload check, refused only for the session
    expect((await muat(k, CV, muatanModal(100_000_000))).kode).toBe("SESI_SUDAH_PERNAH_ADA");
    expect((await muat(k, CV, m)).kode).toBe("BATCH_SUDAH_DIMUAT");
    expect(await jejakStok(k)).toEqual(b);
  });
});

describe("[rev 3.9] one file loads once; the month lock hook", () => {
  it("the same file (berkas_sha256) under a new batch number is BATCH_SUDAH_DIMUAT {sebab: 'berkas_sama', nomor_batch} (decision 235)", async () => {
    const m = muatanStok([]);
    const j = await muatOk(k, CV, m);
    const a = await jejakStok(k);
    const lagi = { ...m, nomor_batch: `${m.nomor_batch}-LAGI` };
    expect(await muat(k, CV, lagi)).toMatchObject({ ok: false, kode: "BATCH_SUDAH_DIMUAT",
      rincian: { jenis: "stok", sebab: "berkas_sama", nomor_batch: m.nomor_batch, batch_saldo_awal_id: j.data.batch.id } });
    // the hash compared without case, as it is stored
    expect(await muat(k, CV, { ...lagi, berkas_sha256: (m.berkas_sha256 as string).toUpperCase() }))
      .toMatchObject({ kode: "BATCH_SUDAH_DIMUAT", rincian: { sebab: "berkas_sama" } });
    expect(await jejakStok(k)).toEqual(a);
    // another jenis or another store may carry the same hash (a different file kind, a different store's load)
    expect((await muatOk(k, CV, muatanPiutang([], { berkas_sha256: m.berkas_sha256 }))).ok).toBe(true);
  });

  it("muat_saldo_awal calls _cek_masa_terbuka(toko, the batch tanggal) after the store lock", async () => {
    const j = await denganMasaTerkunci(k, () => muat(k, CV, muatanStok([], { tanggal: "2026-11-24" })));
    expect(j).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "masa_uji", toko_id: CV, tanggal: "2026-11-24" } });
  });
});

describe("role, route, replay", () => {
  it("a kasir gets PERAN_TIDAK_BOLEH; jalankan_aksi and the public entry (route A) JALUR_TIDAK_BOLEH; nothing written", async () => {
    const a = await jejakStok(k);
    const m = muatanStok([{ kode: "UJI-TRP9", qty: "1", biaya: 1 }]);
    expect((await aksi(k, KASIR, CV, "muat_saldo_awal", m, { waktu: W_MUAT })).kode).toBe("PERAN_TIDAK_BOLEH");
    expect((await aksi(k, PEMILIK, CV, "muat_saldo_awal", m)).kode).toBe("JALUR_TIDAK_BOLEH");
    const r = await k.query("SELECT muat_saldo_awal($1, $2::uuid, $3::uuid, $4::jsonb) AS j", [PEMILIK, CV, kunciBaru(), JSON.stringify(m)]);
    expect(r.rows[0].j.kode).toBe("JALUR_TIDAK_BOLEH");
    expect(await jejakStok(k)).toEqual(a);
  });
  it("the same key and payload replays (one batch); the same key with another payload is KUNCI_SUDAH_DIPAKAI", async () => {
    const kunci = kunciBaru();
    const m = muatanStok([{ kode: "UJI-KBL", qty: "2", biaya: 7000 }]);
    const j = await muatOk(k, CV, m, { kunci });
    const a = await jejakStok(k);
    expect(await muat(k, CV, m, { kunci })).toEqual({ ...j, ulangan: true });
    expect((await muat(k, CV, { ...m, total_nilai: 1 }, { kunci })).kode).toBe("KUNCI_SUDAH_DIPAKAI");
    expect(await jejakStok(k)).toEqual(a);
  });
});

describe("[rev 3.11] the batch catatan (decision 250)", () => {
  const catatanBatch = async (id: string) => (await k.query("SELECT catatan FROM batch_saldo_awal WHERE id = $1", [id])).rows[0].catatan;
  it("is stored trimmed in the batch row; absent or null is none; 200 characters are accepted", async () => {
    const a = await muatOk(k, CV, muatanStok([], { catatan: "  Opname 0b6c7d1e-uji  " }));
    expect(await catatanBatch(a.data.batch.id)).toBe("Opname 0b6c7d1e-uji");
    const b = await muatOk(k, CV, muatanPiutang([], { catatan: null }));
    expect(await catatanBatch(b.data.batch.id)).toBeNull();
    const c = await muatOk(k, CV, muatanStok([]));
    expect(await catatanBatch(c.data.batch.id)).toBeNull();
    const d = await muatOk(k, CV, muatanStok([], { catatan: "c".repeat(200) }));
    expect(await catatanBatch(d.data.batch.id)).toBe("c".repeat(200));
  });
  it("an empty, blank, too long or non-text catatan is MUATAN_TIDAK_VALID {kolom: 'catatan'}; nothing written", async () => {
    const a = await jejakStok(k);
    for (const catatan of ["", "   ", "c".repeat(201), 5, true, { a: 1 }, ["x"]]) {
      expect(await muat(k, CV, muatanStok([], { catatan })), JSON.stringify(catatan))
        .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "catatan" } });
    }
    expect(await jejakStok(k)).toEqual(a);
  });
  it("is part of the replayed payload: the same key with another catatan is KUNCI_SUDAH_DIPAKAI, the same catatan replays", async () => {
    const kunci = kunciBaru();
    const m = muatanStok([], { catatan: "Opname pertama" });
    const j = await muatOk(k, CV, m, { kunci });
    const a = await jejakStok(k);
    expect(await muat(k, CV, m, { kunci })).toEqual({ ...j, ulangan: true });
    expect((await muat(k, CV, { ...m, catatan: "Opname kedua" }, { kunci })).kode).toBe("KUNCI_SUDAH_DIPAKAI");
    expect((await muat(k, CV, { ...m, catatan: null }, { kunci })).kode).toBe("KUNCI_SUDAH_DIPAKAI");
    expect(await jejakStok(k)).toEqual(a);
    expect(await catatanBatch(j.data.batch.id)).toBe("Opname pertama");
  });
});

describe("two connections at once", () => {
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
  const balapan = async (ma: unknown, mb: unknown, toko = CV) => {
    await a.query("BEGIN");
    const x = await aksi(a, PEMILIK, toko, "muat_saldo_awal", ma, { waktu: W_MUAT });
    const y = aksi(b, PEMILIK, toko, "muat_saldo_awal", mb, { waktu: W_MUAT });
    await tungguMenunggu();
    await a.query("COMMIT");
    return [x, await y];
  };
  it("one stock batch sent twice under two keys: one loads, the other is BATCH_SUDAH_DIMUAT", async () => {
    const m = muatanStok([{ kode: "UJI-TRP9", qty: "4", biaya: 150000 }]);
    const [x, y] = await balapan(m, m);
    expect([x.ok, y.kode]).toEqual([true, "BATCH_SUDAH_DIMUAT"]);
    expect((await k.query("SELECT count(*)::int AS n FROM lapisan_stok WHERE batch_saldo_awal_id = $1", [x.data.batch.id])).rows[0].n).toBe(1);
  });
  it("two Piutang awal batches naming one nomor_asal: one loads, the other is BARIS_TIDAK_VALID", async () => {
    const r = { kode: "PLG-UJI2", nomor: "Balap 1", tanggal_asal: "2026-11-01", jatuh_tempo: "2026-12-01", jumlah: 7000 };
    const [x, y] = await balapan(muatanPiutang([r]), muatanPiutang([{ ...r, nomor: "BALAP 1" }]));
    expect([x.ok, y.kode, y.rincian]).toEqual([true, "BARIS_TIDAK_VALID", { baris: [{ no: 1, kolom: "nomor_asal" }] }]);
  });
  it("[rev 3.56] a customer switched off while his debt is loaded: the second of the two is refused, whichever it is", async () => {
    const o = { waktu: "2026-11-24T03:00:00.000Z" };
    const baru = async (kode: string) => (await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode, nama: `Pelanggan ${kode}`,
      jenis: "langganan", orang_badan: "orang_pribadi" } }, o)).data.pelanggan.id as string;
    const mati = (c: pg.Client, id: string) => aksi(c, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id, aktif: false } }, { waktu: W_MUAT });
    const utang = (c: pg.Client, kode: string) => muat(c, TOKO2, muatanPiutang([{ kode, nomor: `BLP-${kode}`, tanggal_asal: "2026-11-01", jatuh_tempo: "2026-12-01", jumlah: 9000 }]));
    const lomba = async (satu: () => Promise<{ kode: string }>, dua: () => Promise<{ kode: string }>) => {
      await a.query("BEGIN");
      const x = await satu();
      const y = dua();
      await tungguMenunggu();
      await a.query("COMMIT");
      return [x.kode, (await y).kode];
    };
    const p1 = await baru("PLG-BLP1"), p2 = await baru("PLG-BLP2");
    expect(await lomba(() => mati(a, p1), () => utang(b, "PLG-BLP1"))).toEqual(["OK", "PELANGGAN_NONAKTIF"]);
    expect(await lomba(() => utang(a, "PLG-BLP2"), () => mati(b, p2))).toEqual(["OK", "PELANGGAN_MASIH_BERUTANG"]);
  });
  it("[rev 3.9] one file under two batch numbers at once: one loads, the other is BATCH_SUDAH_DIMUAT berkas_sama", async () => {
    const m = muatanStok([{ kode: "UJI-KBL", qty: "1", biaya: 7000 }]);
    const [x, y] = await balapan(m, { ...m, nomor_batch: `${m.nomor_batch}-B` });
    expect([x.ok, y.kode, y.rincian?.sebab, y.rincian?.nomor_batch]).toEqual([true, "BATCH_SUDAH_DIMUAT", "berkas_sama", m.nomor_batch]);
    expect((await k.query("SELECT count(*)::int AS n FROM batch_saldo_awal WHERE berkas_sha256 = $1", [m.berkas_sha256])).rows[0].n).toBe(1);
  });
  it("two floats for TOKO2 at once: one opens the session, the other is SESI_SUDAH_PERNAH_ADA", async () => {
    const [x, y] = await balapan(muatanModal(200_000), muatanModal(300_000), TOKO2);
    expect([x.ok, y.kode]).toEqual([true, "SESI_SUDAH_PERNAH_ADA"]);
    expect((await k.query("SELECT count(*)::int AS n FROM sesi_kas WHERE toko_id = $1", [TOKO2])).rows[0].n).toBe(1);
  });
});

describe("packages/kontrak", () => {
  it("zod accepts every muat_saldo_awal payload the database accepted", async () => {
    const z = await zodTerima(k, ["muat_saldo_awal"]);
    expect(z.ditolak).toEqual([]);
    expect(z.aksi).toEqual(["muat_saldo_awal"]);
  });
});
