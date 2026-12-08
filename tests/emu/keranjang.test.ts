// The two-store cart (simpan_keranjang, spec 4.5, decision 182) through the app's real route: a cashier device
// signed in on the Auth emulator sends the cart through SQL Connect (AjukanAksi, route B, the web app's default;
// AksiLangsung for the replay; aksiPos on the Functions emulator for one refusal), with the lower store as the
// envelope as the Kasir screen does. Proven here: two notas, each numbered by its own store and readable through
// NotaById for its own store only; exact rupiah (the CV with PPN inside, store 2 without); stock and money on the
// owning store only; a resend with the same key replays and adds nothing; a refusal of either part saves nothing
// in either store and names the store; a member of one store only is refused; two customers are refused.
// The direct-SQL proofs of the same action (locks, approvals, tempo terms, every refusal) are db/tests/keranjang.test.ts.
//
// Dates and the shared posdb (the emulator reads the real clock; every route uses now()):
//   * the seeded world opens store 2 on 2027-02-01 with its tax settings from that day, so before then no cart can
//     save through the connector. This file moves store 2's mulai_jual to 2026-12-01 (the CV's) and adds a store 2
//     tax row (pkp false) from 2026-12-01, through the owner's own actions on the time-shifted test entry, once on
//     posdb (found again afterwards). This cannot be undone once store 2 has a nota (mulai_jual_terkunci): posdb's
//     store 2 sells from 2026-12-01 from the first run of this file on. No production rule is changed.
//   * the cashier is a user of its own, uid-kasir-dua, a kasir of both stores, so the seeded KASIR stays a member of
//     the CV only (klaim, laporan-* and web-adapter tests read its memberships).
//   * two items of its own (one per store, fixed codes), topped up with opening stock (a batch of its own, as
//     jual-bantu.ts isiStok writes it; pembelian.test.ts seeds the CV the same way) at one cost per unit, so the
//     FIFO cost of a sale is exact on every run; keys and cart ids are fresh each run; every check is a delta.
//   * store 2's stok_minus is switched to blokir for one refusal and put back (also in afterAll); the print request
//     made here is marked printed. The CV drawer is today's (opened if none, as nota.test.ts does); store 2's part is
//     a transfer, so store 2 gets no drawer session.
// Every name and figure here is invented.
import { randomBytes, randomUUID } from "node:crypto";
import { httpsCallable } from "firebase/functions";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CV, KASIR, PEMILIK, PLG1, TOKO2, W0, aksiOk } from "../../db/tests/isi-uji.ts";
import { rutin } from "../../db/tests/jual-bantu.ts";
import { hitungNota, type PajakHitungNota } from "../../packages/hitung/src/index.ts";
import { type HasilNotaById, MUATAN, normalUuid, notaDariBaca } from "../../packages/kontrak/src/index.ts";
import { type Perangkat, galat, klienPosdb, kueri, masuk, mutasi, pastikanAkun, pastikanDunia } from "./bantu.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

/** A kasir of both stores (seeded by this file). */
const KASIR2 = "uid-kasir-dua";
/** Store 2's first selling day on posdb after this file's setup (the CV's). */
const MULAI_T2 = "2026-12-01";
/** The two items of this file: a CV item sold by the metre and a store 2 item sold by the can. */
const ITEM = {
  cv: { toko: CV, kode: "EMU-KRJ-A", nama: "Papan Uji Keranjang", satuan: "meter", harga: [105_000, 100_000, 98_000], biaya: 60_000, barang: "", sj: "" },
  t2: { toko: TOKO2, kode: "EMU-KRJ-B", nama: "Lem Uji Keranjang", satuan: "kaleng", harga: [250_000, 240_000, 235_000], biaya: 150_000, barang: "", sj: "" },
};

// ---- the worked example (whole rupiah) ----
// CV (PKP, PPN inside, 3.2): 2.5 m x 105,000 = 262,500 = T; HJ = 262,500 x 100/111 = 236,486; DPP nilai lain =
// 236,486 x 11/12 = 216,779; PPN = 12 % x 216,779 = 26,013; pembulatan = T - HJ - PPN = 1. Paid cash 300,000: change 37,500.
// FIFO: 2.5 m out of layers at 60,000 = 150,000.
// Store 2 (not PKP): 2 cans x 250,000 = 500,000 = HJ; no DPP, no PPN. Paid by transfer. FIFO: 2 x 150,000 = 300,000.
const CV_QTY = "2.5", CV_TOTAL = 262_500, CV_HJ = 236_486, CV_DPP = 216_779, CV_PPN = 26_013, CV_BULAT = 1, CV_UANG = 300_000;
const T2_QTY = "2", T2_TOTAL = 500_000;

let k: pg.Client;
let kasir2: Perangkat;
let kasir: Perangkat;
let pemilik: Perangkat;
let HARI = "";
let YYMMDD = "";
let SESI_CV = "";
let stokMinusT2 = "";

const rapi = <T>(x: T): T => JSON.parse(JSON.stringify(x), (_k, v) => (typeof v === "string" && /^[0-9a-f]{32}$/i.test(v) ? normalUuid(v) : v));
/** Route B (AjukanAksi): the stored request's answer. */
const ajukan = (p: Perangkat, aksi: string, muatan: unknown, kunci: string = randomUUID(), toko: string = CV) =>
  mutasi<{ query: { permintaanAksi: { hasil: string; jawaban: J } } }>(p.dc, "AjukanAksi", { aksi, toko, kunci, muatan })
    .then((d) => d.query.permintaanAksi);
/** Route A (AksiLangsung): the answer envelope. */
const langsung = (p: Perangkat, aksi: string, muatan: unknown, kunci: string = randomUUID(), toko: string = CV) =>
  mutasi<{ hasil: { jawaban: J } }>(p.dc, "AksiLangsung", { aksi, toko, kunci, muatan }).then((d) => d.hasil.jawaban);
/** Route C (aksiPos on the Functions emulator). */
const aksiPos = (p: Perangkat, data: unknown) => httpsCallable<unknown, J>(p.fungsi, "aksiPos")(data).then((r) => r.data);
/** World preparation on the time-shifted test entry (as isi-uji.ts seeds the world), with a fresh key. */
const siapkan = (uid: string, toko: string, aksi: string, muatan: unknown) => aksiOk(k, uid, toko, aksi, muatan, { waktu: W0, kunci: randomUUID() });

interface Bagian { toko: string; qty: string; total: number; bayar: J; pelanggan_id?: string | null; minta_cetak?: boolean }
/** One part: a simpan_nota payload (5.1) without versi, plus its store. */
function bagian(b: Bagian): J {
  const it = b.toko === CV ? ITEM.cv : ITEM.t2;
  return {
    toko_id: b.toko, jenis_nota: "eceran", pelanggan_id: b.pelanggan_id ?? null, tingkat_harga: null, persetujuan_tingkat_id: null,
    baris: [{ barang_id: it.barang, satuan_jual_id: it.sj, qty: b.qty, harga_manual: null }], diskon_nota: null, ongkir: 0,
    persetujuan_ongkir_id: null, persetujuan_tempo_id: null, komisi: null, total_tampil: b.total, minta_cetak: b.minta_cetak ?? false,
    salinan: b.minta_cetak ? 1 : null, perangkat: "uji-emu-keranjang", catatan: null, pembayaran: [b.bayar],
  };
}
const tunaiCv = (total = CV_TOTAL): J => ({ metode: "tunai", jumlah: total, uang_diterima: CV_UANG, referensi: null });
const transferT2 = (total = T2_TOTAL): J => ({ metode: "transfer", jumlah: total, uang_diterima: null, referensi: `TRF-KRJ-${randomUUID().slice(0, 8)}` });
/** The cart payload; the zod schema of packages/kontrak must take it as the database does. */
function keranjang(cv: Partial<Bagian> = {}, t2: Partial<Bagian> = {}, keranjangId = randomUUID()): J {
  const m = { versi: 1, keranjang_id: keranjangId, bagian: [
    bagian({ toko: CV, qty: CV_QTY, total: CV_TOTAL, bayar: tunaiCv(), ...cv }),
    bagian({ toko: TOKO2, qty: T2_QTY, total: T2_TOTAL, bayar: transferT2(), ...t2 })] };
  const z = MUATAN.simpan_keranjang!.safeParse(m);
  expect(z.success, `zod simpan_keranjang: ${JSON.stringify(z.error ?? null).slice(0, 300)}`).toBe(true);
  return m;
}

/** Everything a cart writes, per store: rows of each ledger and today's number counter, and the items' stock. */
async function jejak(): Promise<J> {
  const r = await k.query(`SELECT t.id AS toko,
      (SELECT count(*) FROM nota WHERE toko_id = t.id)::int AS nota,
      (SELECT count(*) FROM pembayaran WHERE toko_id = t.id)::int AS pembayaran,
      (SELECT count(*) FROM mutasi_stok WHERE toko_id = t.id)::int AS stok,
      (SELECT count(*) FROM mutasi_uang WHERE toko_id = t.id)::int AS uang,
      (SELECT count(*) FROM antrian_cetak WHERE toko_id = t.id)::int AS cetak,
      (SELECT nomor_terakhir FROM penghitung_nota WHERE toko_id = t.id AND tanggal = $1) AS nomor
    FROM toko t WHERE t.id = ANY($2::uuid[]) ORDER BY t.id`, [HARI, [CV, TOKO2]]);
  return { toko: r.rows, sisa: [await sisa(ITEM.cv.barang), await sisa(ITEM.t2.barang)] };
}
const sisa = async (barang: string) =>
  (await k.query("SELECT coalesce(sum(qty_sisa), 0)::numeric(14,3)::text AS s FROM lapisan_stok WHERE barang_id = $1", [barang])).rows[0].s as string;

/** The item of this file (created once on posdb, prices from W0), topped up to at least 20 units at its one cost. */
async function pastikanBarang(it: typeof ITEM.cv): Promise<void> {
  let b = await k.query("SELECT b.id, s.id AS sj FROM barang b JOIN satuan_jual s ON s.barang_id = b.id WHERE b.kode = $1", [it.kode]);
  if (b.rowCount === 0) {
    const j = await siapkan(PEMILIK, it.toko, "simpan_barang", { versi: 1,
      barang: { id: null, kode: it.kode, nama: it.nama, kategori: "Uji", satuan_dasar: it.satuan }, satuan: [{ id: null, satuan: it.satuan, isi: "1" }] });
    const sj = (j.data.satuan as J[])[0]!.id as string;
    await siapkan(PEMILIK, it.toko, "ubah_harga", { versi: 1, harga: [
      { satuan_jual_id: sj, tingkat: "standar", harga: it.harga[0] }, { satuan_jual_id: sj, tingkat: "tukang", harga: it.harga[1] },
      { satuan_jual_id: sj, tingkat: "langganan", harga: it.harga[2] }] });
    b = await k.query("SELECT b.id, s.id AS sj FROM barang b JOIN satuan_jual s ON s.barang_id = b.id WHERE b.kode = $1", [it.kode]);
  }
  it.barang = b.rows[0].id; it.sj = b.rows[0].sj;
  if (Number(await sisa(it.barang)) < 20) await isiStokUnik(it.toko, it.barang, "20", it.biaya);
}
/** An opening-stock layer as db/tests/jual-bantu.ts isiStok writes it (owner rows inside pos.rutin), with a batch
 *  number and file hash of its own: posdb keeps the batches of earlier runs and of other files (isiStok's S-<n>). */
async function isiStokUnik(toko: string, barang: string, qty: string, biaya: number, waktu = "2026-11-25T03:00:00.000Z"): Promise<void> {
  await rutin(k, async () => {
    const b = await k.query(`INSERT INTO batch_saldo_awal (id, toko_id, jenis, nomor_batch, berkas_sha256, jumlah_baris, total_qty,
        total_nilai, catatan, dibuat_oleh, dibuat_pada)
      VALUES (gen_random_uuid(), $1, 'stok', $2, $3, 1, $4::numeric, round($4::numeric * $5::bigint)::bigint, NULL, $6, $7) RETURNING id`,
      [toko, `KRJ-${randomUUID().slice(0, 8)}`, randomBytes(32).toString("hex"), qty, biaya, PEMILIK, waktu]);
    const l = await k.query(`INSERT INTO lapisan_stok (id, toko_id, barang_id, sumber, batch_saldo_awal_id, tanggal_masuk, qty_masuk,
        qty_sisa, biaya_satuan, biaya_tambahan, dibuat_pada)
      VALUES (gen_random_uuid(), $1, $2, 'saldo_awal', $3, tanggal_wib($6::timestamptz), $4, $4, $5, 0, $6) RETURNING id`,
      [toko, barang, b.rows[0].id, qty, biaya, waktu]);
    await k.query(`INSERT INTO mutasi_stok (id, toko_id, barang_id, lapisan_stok_id, tanggal, waktu, jenis, qty, biaya_satuan, nilai,
        terbuka, biaya_sementara, batch_saldo_awal_id, retur_toqoo, dibuat_oleh, dibuat_pada)
      VALUES (gen_random_uuid(), $1, $2, $3, tanggal_wib($7::timestamptz), $7, 'saldo_awal', $4::numeric, $5::bigint,
        bagi_bulat($4::numeric * 1000 * $5::bigint, 1000), false, false, $6, false, $8, $7)`,
      [toko, barang, l.rows[0].id, qty, biaya, b.rows[0].id, waktu, PEMILIK]);
  });
}

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  HARI = (await k.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
  YYMMDD = HARI.slice(2).replace(/-/g, "");
  // the cashier of both stores
  if ((await k.query("SELECT 1 FROM pengguna WHERE uid = $1", [KASIR2])).rowCount === 0) {
    await siapkan(PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: KASIR2, nama: "Kasir Dua Uji" });
  }
  for (const toko of [CV, TOKO2]) {
    const a = await k.query("SELECT peran, aktif FROM keanggotaan_toko WHERE pengguna_uid = $1 AND toko_id = $2", [KASIR2, toko]);
    if (a.rows[0]?.peran !== "kasir" || !a.rows[0]?.aktif) {
      await siapkan(PEMILIK, toko, "ubah_keanggotaan", { versi: 1, pengguna_uid: KASIR2, peran: "kasir", aktif: true });
    }
  }
  await pastikanAkun([KASIR2]);
  // store 2 sells from MULAI_T2 with its own tax row (not PKP): once on posdb
  const t = (await k.query("SELECT mulai_jual::text AS m, stok_minus FROM toko WHERE id = $1", [TOKO2])).rows[0];
  if (t.m > MULAI_T2) await siapkan(PEMILIK, TOKO2, "simpan_toko", { versi: 1, mulai_jual: MULAI_T2 });
  if ((await k.query("SELECT 1 FROM pengaturan_pajak WHERE toko_id = $1 AND berlaku_mulai <= $2::date", [TOKO2, HARI])).rowCount === 0) {
    await siapkan(PEMILIK, TOKO2, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: MULAI_T2, pkp: false });
  }
  stokMinusT2 = t.stok_minus;
  await pastikanBarang(ITEM.cv);
  await pastikanBarang(ITEM.t2);
  [kasir2, kasir, pemilik] = await Promise.all([masuk(KASIR2), masuk(KASIR), masuk(PEMILIK)]);
  // the CV drawer: a session left open on an earlier day is closed first, then today's is opened (or kept)
  const s = await k.query(`SELECT s.id, s.tanggal = tanggal_wib(now()) AS hari_ini,
      s.modal_awal + coalesce((SELECT sum(u.jumlah) FROM mutasi_uang u WHERE u.sesi_kas_id = s.id AND u.tempat = 'laci'), 0) AS seharusnya
    FROM sesi_kas s WHERE s.toko_id = $1 AND s.toko_terbuka IS NOT NULL`, [CV]);
  if (s.rows[0] && !s.rows[0].hari_ini) {
    const x = await langsung(pemilik, "tutup_sesi_kas", { versi: 1, sesi_kas_id: s.rows[0].id, uang_dihitung: Number(s.rows[0].seharusnya) });
    expect(x.ok, JSON.stringify(x)).toBe(true);
  }
  if (s.rows[0]?.hari_ini) SESI_CV = s.rows[0].id;
  else {
    const b = await langsung(kasir2, "buka_sesi_kas", { versi: 1, modal_awal: 500_000 });
    expect(b.ok, JSON.stringify(b)).toBe(true);
    SESI_CV = b.data.sesi_kas.id;
  }
}, 120_000);
afterAll(async () => {
  // store 2's stock rule as it was (also when a test stopped half-way)
  if (k && stokMinusT2) {
    const now = (await k.query("SELECT stok_minus FROM toko WHERE id = $1", [TOKO2])).rows[0].stok_minus;
    if (now !== stokMinusT2) await aksiOk(k, PEMILIK, TOKO2, "simpan_toko", { versi: 1, stok_minus: stokMinusT2 }, { kunci: randomUUID() });
  }
  await Promise.all([kasir2, kasir, pemilik].map((p) => p?.tutup()));
  await k?.end();
});

describe("one cart of both stores through AjukanAksi: two notas, each on its own store", () => {
  let kunci = "";
  let muatan: J = {};
  let jawab: J = {};
  let awal: J = {};

  beforeAll(async () => {
    awal = await jejak();
    kunci = randomUUID();
    muatan = keranjang({ minta_cetak: true });
    // the envelope is the lower store id of the two (the CV), as the Kasir screen sends it
    const s = await ajukan(kasir2, "simpan_keranjang", muatan, kunci, CV);
    expect(s.hasil).toBe("ok");
    jawab = rapi(s.jawaban);
  });

  it("the worked example: CV cash with PPN inside, store 2 transfer without PPN, each its own number", async () => {
    expect(jawab.ok, JSON.stringify(jawab)).toBe(true);
    expect(jawab).toMatchObject({ kode: "OK", ulangan: false, kunci, peringatan: [] });
    const [a, b] = jawab.data.nota as J[];
    expect(jawab.data.keranjang_id).toBe(muatan.keranjang_id);
    expect([a!.toko_id, b!.toko_id]).toEqual([CV, TOKO2]);
    expect(a!.nomor).toMatch(new RegExp(`^CV-${YYMMDD}-\\d{3}$`));
    expect(b!.nomor).toMatch(new RegExp(`^TD-${YYMMDD}-\\d{3}$`));
    expect(a).toMatchObject({ tanggal: HARI, kasir_uid: KASIR2, kasir_nama: "Kasir Dua Uji", jenis_nota: "eceran", subtotal: CV_TOTAL, diskon: 0,
      ongkir: 0, total: CV_TOTAL, harga_jual: CV_HJ, dpp_nilai_lain: CV_DPP, ppn: CV_PPN, pembulatan: CV_BULAT, toko: { pkp: true, nama_nota: "CV UJI SENTOSA" } });
    expect(b).toMatchObject({ tanggal: HARI, kasir_uid: KASIR2, subtotal: T2_TOTAL, diskon: 0, ongkir: 0, total: T2_TOTAL, harga_jual: T2_TOTAL,
      dpp_nilai_lain: 0, ppn: 0, pembulatan: 0, toko: { pkp: false, nama_nota: "TOKO UJI DUA" } });
    // the hand figures are packages/hitung's on the CV's tax settings in force today
    const p = (await k.query(`SELECT pkp, aturan_pembulatan, tarif_ppn_bp, dpp_pembilang, dpp_penyebut, dasar_ppn_faktur, dasar_ppn_eceran
      FROM pengaturan_pajak WHERE toko_id = $1 AND berlaku_mulai <= $2::date ORDER BY berlaku_mulai DESC LIMIT 1`, [CV, HARI])).rows[0] as PajakHitungNota;
    const h = hitungNota({ pajak: p, jenis_nota: "eceran", baris: [{ qty: CV_QTY, harga_satuan: ITEM.cv.harga[0]! }], diskon: 0, ongkir: 0 });
    expect([h.total, h.harga_jual, h.dpp_nilai_lain, h.ppn, h.pembulatan]).toEqual([CV_TOTAL, CV_HJ, CV_DPP, CV_PPN, CV_BULAT]);
    expect(a!.pembayaran).toEqual([{ id: expect.any(String), jenis: "pada_nota", metode: "tunai", jumlah: CV_TOTAL, uang_diterima: CV_UANG,
      kembalian: CV_UANG - CV_TOTAL, referensi: null, nota_asal_id: null }]);
    expect(b!.pembayaran).toEqual([{ id: expect.any(String), jenis: "pada_nota", metode: "transfer", jumlah: T2_TOTAL, uang_diterima: null,
      kembalian: null, referensi: (muatan.bagian as J[])[1]!.pembayaran[0].referensi, nota_asal_id: null }]);
    expect(jawab.data.bagian).toEqual([{ toko_id: CV, antrian_cetak_id: expect.any(String), peringatan: [] },
      { toko_id: TOKO2, antrian_cetak_id: null, peringatan: [] }]);
    // each store's counter moved by one, to the number on its nota
    const sesudah = await jejak();
    expect(sesudah.toko.map((x: J) => Number(x.nomor))).toEqual([a!.nomor, b!.nomor].map((n: string) => Number(n.slice(-3))));
    expect(sesudah.toko.map((x: J, i: number) => Number(x.nomor) - Number(awal.toko[i].nomor ?? 0))).toEqual([1, 1]);
  });

  it("the request is route B under the envelope store with the token's uid; both notas carry the cart id and the key", async () => {
    const r = await k.query("SELECT id, jalur, toko_id, uid_pemanggil, hasil FROM permintaan_aksi WHERE kunci = $1", [kunci]);
    expect(r.rows.map(({ id: _i, ...x }) => x)).toEqual([{ jalur: "B", toko_id: CV, uid_pemanggil: KASIR2, hasil: "ok" }]);
    const [a, b] = jawab.data.nota as J[];
    const n = await k.query(`SELECT toko_id, keranjang_id, kunci_perangkat, permintaan_aksi_id, sesi_kas_id FROM nota WHERE id = ANY($1::uuid[])
      ORDER BY toko_id`, [[a!.id, b!.id]]);
    expect(n.rows).toEqual([
      { toko_id: CV, keranjang_id: muatan.keranjang_id, kunci_perangkat: kunci, permintaan_aksi_id: r.rows[0].id, sesi_kas_id: SESI_CV },
      { toko_id: TOKO2, keranjang_id: muatan.keranjang_id, kunci_perangkat: kunci, permintaan_aksi_id: r.rows[0].id, sesi_kas_id: null }]);
  });

  it("NotaById gives each nota back on its own store only; a member of the CV only cannot read store 2's", async () => {
    const [a, b] = jawab.data.nota as J[];
    expect(notaDariBaca(await kueri<HasilNotaById>(kasir2.dc, "NotaById", { toko: CV, id: a!.id }))).toEqual(a);
    expect(notaDariBaca(await kueri<HasilNotaById>(kasir2.dc, "NotaById", { toko: TOKO2, id: b!.id }))).toEqual(b);
    // asked under the other store: nothing
    expect((await kueri<HasilNotaById>(kasir2.dc, "NotaById", { toko: TOKO2, id: a!.id })).notas).toEqual([]);
    expect((await kueri<HasilNotaById>(kasir2.dc, "NotaById", { toko: CV, id: b!.id })).notas).toEqual([]);
    expect((await galat(kueri(kasir.dc, "NotaById", { toko: TOKO2, id: b!.id }))).message).toMatch(/BUKAN_ANGGOTA/);
    // today's list of each store holds its own nota only
    const h = async (toko: string) => (await kueri<{ vRiwayatNotas: J[] }>(kasir2.dc, "RiwayatHariIni", { toko, batas: 1000, lewati: 0 }))
      .vRiwayatNotas.map((x) => x.nomor as string);
    const [hCv, hT2] = [await h(CV), await h(TOKO2)];
    expect([hCv.includes(a!.nomor), hCv.includes(b!.nomor), hT2.includes(b!.nomor), hT2.includes(a!.nomor)]).toEqual([true, false, true, false]);
  });

  it("stock: FIFO out of each item's own store only; money: the CV's cash in the CV drawer, store 2's transfer on store 2's account", async () => {
    const [a, b] = jawab.data.nota as J[];
    const s = await k.query(`SELECT m.toko_id, b.toko_id AS toko_barang, b.kode, m.jenis, m.qty::text, m.biaya_satuan::int, m.nilai::int, m.terbuka
      FROM mutasi_stok m JOIN barang b ON b.id = m.barang_id WHERE m.nota_id = ANY($1::uuid[]) ORDER BY m.toko_id`, [[a!.id, b!.id]]);
    expect(s.rows).toEqual([
      { toko_id: CV, toko_barang: CV, kode: ITEM.cv.kode, jenis: "penjualan", qty: "-2.500", biaya_satuan: 60_000, nilai: -150_000, terbuka: false },
      { toko_id: TOKO2, toko_barang: TOKO2, kode: ITEM.t2.kode, jenis: "penjualan", qty: "-2.000", biaya_satuan: 150_000, nilai: -300_000, terbuka: false }]);
    const sesudah = await jejak();
    expect([Number(awal.sisa[0]) - Number(sesudah.sisa[0]), Number(awal.sisa[1]) - Number(sesudah.sisa[1])]).toEqual([2.5, 2]);
    // per store: one nota, one payment, one stock movement and one money row more; the print request on the CV only
    const beda = sesudah.toko.map((x: J, i: number) => ({ nota: x.nota - awal.toko[i].nota, pembayaran: x.pembayaran - awal.toko[i].pembayaran,
      stok: x.stok - awal.toko[i].stok, uang: x.uang - awal.toko[i].uang, cetak: x.cetak - awal.toko[i].cetak }));
    expect(beda).toEqual([{ nota: 1, pembayaran: 1, stok: 1, uang: 1, cetak: 1 }, { nota: 1, pembayaran: 1, stok: 1, uang: 1, cetak: 0 }]);
    const u = await k.query(`SELECT toko_id, tempat, sesi_kas_id, jenis, jumlah::int FROM mutasi_uang WHERE nota_id = ANY($1::uuid[]) ORDER BY toko_id`,
      [[a!.id, b!.id]]);
    expect(u.rows).toEqual([{ toko_id: CV, tempat: "laci", sesi_kas_id: SESI_CV, jenis: "penjualan", jumlah: CV_TOTAL },
      { toko_id: TOKO2, tempat: "rekening", sesi_kas_id: null, jenis: "penjualan", jumlah: T2_TOTAL }]);
    // the drawer read of the app shows the cash sale on the CV
    const d = await kueri<{ mutasiUangs: J[] }>(kasir2.dc, "SesiKasAktif", { toko: CV });
    expect(d.mutasiUangs.some((m) => m.jenis === "penjualan" && Number(m.jumlah) === CV_TOTAL && m.dibuatOleh === KASIR2)).toBe(true);
  });

  it("the CV's print request is on the CV's print list with its nota; marked printed", async () => {
    const id = jawab.data.bagian[0].antrian_cetak_id as string;
    const l = rapi(await kueri<{ antrianCetaks: J[] }>(kasir2.dc, "AntrianCetak", { toko: CV })).antrianCetaks;
    expect(l.find((r) => r.id === id)?.nota?.id).toBe(jawab.data.nota[0].id);
    const l2 = rapi(await kueri<{ antrianCetaks: J[] }>(kasir2.dc, "AntrianCetak", { toko: TOKO2 })).antrianCetaks;
    expect(l2.some((r) => r.id === id)).toBe(false);
    expect(await langsung(kasir2, "tandai_cetak", { versi: 1, antrian_cetak_id: id, status: "dicetak" })).toMatchObject({ ok: true });
  });

  it("a resend with the same key and payload (route B, then route A) returns the same answer and adds nothing", async () => {
    const a = await jejak();
    const s = await ajukan(kasir2, "simpan_keranjang", muatan, kunci, CV);
    expect(s.hasil).toBe("ulangan");
    expect(rapi(s.jawaban)).toEqual({ ...jawab, ulangan: true });
    expect(rapi(await langsung(kasir2, "simpan_keranjang", muatan, kunci, CV))).toEqual({ ...jawab, ulangan: true });
    expect(await jejak()).toEqual(a);
    // the same cart id under a new key: refused, nothing added
    expect(rapi(await langsung(kasir2, "simpan_keranjang", muatan, randomUUID(), CV))).toMatchObject({ ok: false, kode: "KERANJANG_TIDAK_VALID",
      rincian: { sebab: "sudah_disimpan", keranjang_id: muatan.keranjang_id, toko_id: CV, nota_id: jawab.data.nota[0].id } });
    expect(await jejak()).toEqual(a);
  });
});

describe("refusals through the route: nothing saved in either store", () => {
  /** A refused cart: the answer, and every counted row and both counters as they were. */
  async function ditolak(kirim: () => Promise<J>, harap: J): Promise<J> {
    const a = await jejak();
    const j = rapi(await kirim());
    expect(j, JSON.stringify(j)).toMatchObject({ ok: false, ...harap });
    expect(await jejak()).toEqual(a);
    return j;
  }

  it("store 2's part with a changed total, after the CV's part was written: HARGA_BERUBAH naming store 2", async () => {
    await ditolak(async () => (await ajukan(kasir2, "simpan_keranjang", keranjang({}, { total: T2_TOTAL - 1, bayar: transferT2(T2_TOTAL - 1) }))).jawaban,
      { kode: "HARGA_BERUBAH", rincian: { toko_id: TOKO2, total: T2_TOTAL, total_tampil: T2_TOTAL - 1 } });
  });

  it("store 2 short of stock under blokir, after the CV's part was written: STOK_TIDAK_CUKUP naming store 2", async () => {
    expect(await langsung(pemilik, "simpan_toko", { versi: 1, stok_minus: "blokir" }, randomUUID(), TOKO2)).toMatchObject({ ok: true });
    try {
      const ada = await sisa(ITEM.t2.barang);
      const qty = "100000", total = 100_000 * ITEM.t2.harga[0]!;
      await ditolak(async () => (await ajukan(kasir2, "simpan_keranjang", keranjang({}, { qty, total, bayar: transferT2(total) }))).jawaban,
        { kode: "STOK_TIDAK_CUKUP", rincian: { toko_id: TOKO2, baris: [{ barang_id: ITEM.t2.barang, kode: ITEM.t2.kode, butuh: "100000.000", ada }] } });
    } finally {
      expect(await langsung(pemilik, "simpan_toko", { versi: 1, stok_minus: stokMinusT2 }, randomUUID(), TOKO2)).toMatchObject({ ok: true });
    }
  });

  it("a device of a member of the CV only: BUKAN_ANGGOTA naming store 2 (CV envelope) and store 2 (its own envelope)", async () => {
    const j = await ditolak(async () => (await ajukan(kasir, "simpan_keranjang", keranjang())).jawaban,
      { kode: "BUKAN_ANGGOTA", rincian: { toko_id: TOKO2 } });
    // the error log lands on the store that refused
    expect((await k.query("SELECT toko_id, uid FROM daftar_galat WHERE id = $1", [j.ref_galat])).rows).toEqual([{ toko_id: TOKO2, uid: KASIR }]);
    await ditolak(() => langsung(kasir, "simpan_keranjang", keranjang(), randomUUID(), TOKO2), { kode: "BUKAN_ANGGOTA", rincian: { toko_id: TOKO2 } });
  });

  it("a different customer in each part (through aksiPos on the Functions emulator): KERANJANG_TIDAK_VALID pelanggan_beda", async () => {
    await ditolak(() => aksiPos(kasir2, { aksi: "simpan_keranjang", toko: CV, kunci: randomUUID(), muatan: keranjang({ pelanggan_id: PLG1 }) }),
      { kode: "KERANJANG_TIDAK_VALID", rincian: { sebab: "pelanggan_beda" } });
  });
});
