// simpan_keranjang (spec 4.5 row and "simpan_keranjang and the envelope store", 4.3 lock order, 5.2 p_opsi
// keranjang_id, decision 182): one press saves a cart of both stores as two notas, one per owning store, both
// or none. Each part has its own number series, tax settings, customer terms, drawer, start date and approvals;
// every refusal names the part's store (rincian.toko_id) and leaves nothing of the other part; replay, a reused
// keranjang_id, and two connections at once (a cart against a single-store nota on each store, two carts listed
// in opposite order). Every name and figure here is invented.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MUATAN } from "../../packages/kontrak/src/index.ts";
import { hitungNota } from "../../packages/hitung/src/index.ts";
import { type DbUji } from "./hitung-bantu.ts";
import {
  BRG, CV, ID, type Jawaban, KASIR, KONSULTAN, LUAR, type OpsiAksi, PEMILIK, PLG1, SENIOR, SJ, TOKO2, W0, W1, aksi, aksiOk, isiUji,
  kunciBaru,
} from "./isi-uji.ts";
import { type NotaUji, buatPersetujuan, isiStok, muatanNota, sisaStok } from "./jual-bantu.ts";
import { jejakStok, zodTerima } from "./saldo-bantu.ts";

let db: DbUji;
let k: pg.Client;
let SESI_CV = "", SESI_T2 = "";
/** 2027-02-03 10:mm WIB (both stores sell; the CV is PKP, store 2 is not). */
const jam = (m: number, tgl = "2027-02-03"): OpsiAksi => ({ waktu: `${tgl}T03:${String(m).padStart(2, "0")}:00.000Z` });
const trip = (qty: string) => ({ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty });
const kabel = (qty: string) => ({ barang_id: BRG.kabel, satuan_jual_id: SJ.kabel_meter, qty });
const cat = (qty: string) => ({ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty });

interface Bagian { toko: string; n: NotaUji; total: number }
/** The payload: each part is a simpan_nota payload without versi, plus its store. */
function muatanKeranjang(bagian: Bagian[], keranjang: string = randomUUID()): Record<string, unknown> {
  return {
    versi: 1, keranjang_id: keranjang,
    bagian: bagian.map((b) => {
      const { versi: _v, ...isi } = muatanNota(b.n, b.total);
      return { toko_id: b.toko, ...isi };
    }),
  };
}
const kirim = (uid: string, toko: string, m: Record<string, unknown>, opsi: OpsiAksi) => aksi(k, uid, toko, "simpan_keranjang", m, opsi);

/** The row counts a refused cart must leave unchanged, and the number counters of both stores. */
async function jejak(): Promise<Record<string, unknown>> {
  const c = await k.query("SELECT toko_id, tanggal::text, nomor_terakhir FROM penghitung_nota ORDER BY toko_id, tanggal");
  return { ...(await jejakStok(k)), penghitung: c.rows };
}

/** A plain CV part (two lines, 262,500 incl. PPN) and a plain store 2 part (two cans, 500,000, no PPN). */
const BAGIAN_CV = (bayar: NotaUji["bayar"] = "transfer", lain: Partial<NotaUji> = {}): Bagian =>
  ({ toko: CV, n: { baris: [trip("2"), kabel("2.5")], bayar, ...lain }, total: 262500 });
const BAGIAN_T2 = (bayar: NotaUji["bayar"] = "transfer", lain: Partial<NotaUji> = {}): Bagian =>
  ({ toko: TOKO2, n: { baris: [cat("2")], bayar, ...lain }, total: 500000 });

beforeAll(async () => {
  db = await isiUji("keranjang");
  k = db.klien;
  // the cashier works in both stores; the senior stays a CV member only
  await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: KASIR, peran: "kasir" }, { waktu: W0 });
  await isiStok(k, CV, BRG.trip, "40", 80000);
  await isiStok(k, CV, BRG.kabel, "500", 5000);
  await isiStok(k, TOKO2, BRG.cat, "100", 150000);
  const buka = { waktu: "2027-02-03T01:00:00.000Z" };
  SESI_CV = (await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, buka)).data.sesi_kas.id;
  SESI_T2 = (await aksiOk(k, KASIR, TOKO2, "buka_sesi_kas", { versi: 1, modal_awal: 200000 }, buka)).data.sesi_kas.id;
});
afterAll(async () => {
  await db?.tutup();
});

describe("a two-store cart: two notas, each on its own store", () => {
  let jawab: Jawaban;
  let kunci = "";
  let muatan: Record<string, unknown> = {};
  it("worked example: CV cash with change (PPN inside), store 2 transfer with its reference (no PPN)", async () => {
    kunci = kunciBaru();
    // the envelope is store 2 and the parts are listed store 2 first: the answer is still in ascending toko_id
    muatan = muatanKeranjang([
      BAGIAN_T2([{ metode: "transfer", jumlah: 500000, referensi: "TRF-UJI-01" }]),
      { ...BAGIAN_CV([{ metode: "tunai", jumlah: 262500, uang_diterima: 300000 }], { minta_cetak: true, perangkat: "K1" }) },
    ]);
    jawab = await kirim(KASIR, TOKO2, muatan, { ...jam(0), kunci });
    expect(jawab.ok, JSON.stringify(jawab)).toBe(true);
    expect(jawab.ulangan).toBe(false);
    const [a, b] = jawab.data.nota;
    expect(jawab.data.keranjang_id).toBe(muatan.keranjang_id);
    // each store's own prefix and counter, number 1 of the day in both
    expect([a.toko_id, a.nomor, b.toko_id, b.nomor]).toEqual([CV, "CV-270203-001", TOKO2, "TD-270203-001"]);
    // CV: 2 x 120,000 + 2.5 x 9,000 = 262,500; T = 262,500 -> HJ 236,486, DPP 216,779, PPN 26,013, P 1 (3.2)
    expect(a).toMatchObject({ tanggal: "2027-02-03", jenis_nota: "eceran", kasir_uid: KASIR, pelanggan_id: "00000000-0000-0000-0000-000000000001",
      subtotal: 262500, diskon: 0, ongkir: 0, total: 262500, harga_jual: 236486, dpp_nilai_lain: 216779, ppn: 26013, pembulatan: 1,
      toko: { pkp: true, nama_nota: "CV UJI SENTOSA" } });
    const r = await k.query(`SELECT pkp, aturan_pembulatan, tarif_ppn_bp, dpp_pembilang, dpp_penyebut, dasar_ppn_faktur, dasar_ppn_eceran
      FROM pengaturan_pajak WHERE toko_id = $1`, [CV]);
    const h = hitungNota({ pajak: r.rows[0], jenis_nota: "eceran", baris: [{ qty: "2", harga_satuan: 120000 }, { qty: "2.5", harga_satuan: 9000 }],
      diskon: 0, ongkir: 0 });
    expect([h.total, h.harga_jual, h.dpp_nilai_lain, h.ppn, h.pembulatan]).toEqual([262500, 236486, 216779, 26013, 1]);
    expect(a.pembayaran).toEqual([{ id: expect.any(String), jenis: "pada_nota", metode: "tunai", jumlah: 262500, uang_diterima: 300000,
      kembalian: 37500, referensi: null, nota_asal_id: null }]);
    // store 2: 2 x 250,000 = 500,000; non-PKP: HJ = T, no DPP, no PPN
    expect(b).toMatchObject({ subtotal: 500000, total: 500000, harga_jual: 500000, dpp_nilai_lain: 0, ppn: 0, pembulatan: 0,
      toko: { pkp: false, nama_nota: "TOKO UJI DUA" } });
    expect(b.pembayaran).toEqual([{ id: expect.any(String), jenis: "pada_nota", metode: "transfer", jumlah: 500000, uang_diterima: null,
      kembalian: null, referensi: "TRF-UJI-01", nota_asal_id: null }]);
    // per part: its print-list id (the CV part asked to print) and its warnings
    expect(jawab.data.bagian).toEqual([{ toko_id: CV, antrian_cetak_id: expect.any(String), peringatan: [] },
      { toko_id: TOKO2, antrian_cetak_id: null, peringatan: [] }]);
    expect(jawab.peringatan).toEqual([]);
  });

  it("both notas carry the cart id and the save key; stock, FIFO and money stay on the owning store", async () => {
    const [a, b] = jawab.data.nota;
    const n = await k.query("SELECT id, toko_id, keranjang_id, kunci_perangkat, permintaan_aksi_id, sesi_kas_id FROM nota WHERE id = ANY($1::uuid[]) ORDER BY toko_id",
      [[a.id, b.id]]);
    expect(n.rows.map((x) => [x.toko_id, x.keranjang_id, x.kunci_perangkat])).toEqual([[CV, muatan.keranjang_id, kunci], [TOKO2, muatan.keranjang_id, kunci]]);
    expect(n.rows[0].permintaan_aksi_id).toBe(n.rows[1].permintaan_aksi_id);
    expect([n.rows[0].sesi_kas_id, n.rows[1].sesi_kas_id]).toEqual([SESI_CV, null]);
    // the request is found under the envelope store
    const p = await k.query("SELECT toko_id, hasil FROM permintaan_aksi WHERE id = $1", [n.rows[0].permintaan_aksi_id]);
    expect(p.rows).toEqual([{ toko_id: TOKO2, hasil: "ok" }]);
    // stock: FIFO out of each store's own layers, the movement on the item's store
    const s = await k.query(`SELECT m.toko_id, b.kode, m.qty::text, m.biaya_satuan::int, m.nilai::int, m.terbuka FROM mutasi_stok m
      JOIN barang b ON b.id = m.barang_id WHERE m.nota_id = ANY($1::uuid[]) ORDER BY m.toko_id, b.kode`, [[a.id, b.id]]);
    expect(s.rows).toEqual([
      { toko_id: CV, kode: "UJI-KBL", qty: "-2.500", biaya_satuan: 5000, nilai: -12500, terbuka: false },
      { toko_id: CV, kode: "UJI-TRP9", qty: "-2.000", biaya_satuan: 80000, nilai: -160000, terbuka: false },
      { toko_id: TOKO2, kode: "UJI-CAT", qty: "-2.000", biaya_satuan: 150000, nilai: -300000, terbuka: false }]);
    expect([await sisaStok(k, BRG.trip), await sisaStok(k, BRG.kabel), await sisaStok(k, BRG.cat)]).toEqual(["38.000", "497.500", "98.000"]);
    // money: the CV's cash in the CV drawer, store 2's transfer on store 2's account; nothing in store 2's drawer
    const u = await k.query("SELECT toko_id, tempat, sesi_kas_id, jenis, jumlah::int FROM mutasi_uang WHERE nota_id = ANY($1::uuid[]) ORDER BY toko_id",
      [[a.id, b.id]]);
    expect(u.rows).toEqual([{ toko_id: CV, tempat: "laci", sesi_kas_id: SESI_CV, jenis: "penjualan", jumlah: 262500 },
      { toko_id: TOKO2, tempat: "rekening", sesi_kas_id: null, jenis: "penjualan", jumlah: 500000 }]);
    expect((await k.query("SELECT count(*)::int AS n FROM mutasi_uang WHERE sesi_kas_id = $1", [SESI_T2])).rows[0].n).toBe(0);
    // the print list: the CV part only, on the CV
    const c = await k.query("SELECT toko_id, nota_id, perangkat FROM antrian_cetak WHERE id = $1", [jawab.data.bagian[0].antrian_cetak_id]);
    expect(c.rows).toEqual([{ toko_id: CV, nota_id: a.id, perangkat: "K1" }]);
    // the audit: one nota row per store
    const l = await k.query("SELECT toko_id FROM log_audit WHERE tabel = 'nota' AND rekaman_id = ANY($1::text[]) ORDER BY toko_id", [[a.id, b.id]]);
    expect(l.rows).toEqual([{ toko_id: CV }, { toko_id: TOKO2 }]);
  });

  it("replay: the same key and payload return the same two notas and write nothing", async () => {
    const a = await jejak();
    const j = await kirim(KASIR, TOKO2, muatan, { ...jam(5), kunci });
    expect(j).toEqual({ ...jawab, ulangan: true });
    expect(await jejak()).toEqual(a);
  });

  it("the same key with a changed payload or another envelope store: KUNCI_SUDAH_DIPAKAI; a new key with a saved keranjang_id: KERANJANG_TIDAK_VALID", async () => {
    const a = await jejak();
    const ubah = { ...muatan, bagian: (muatan.bagian as Record<string, unknown>[]).map((x) => ({ ...x, catatan: "ubah" })) };
    expect((await kirim(KASIR, TOKO2, ubah, { ...jam(6), kunci })).kode).toBe("KUNCI_SUDAH_DIPAKAI");
    expect((await kirim(KASIR, CV, muatan, { ...jam(6), kunci })).kode).toBe("KUNCI_SUDAH_DIPAKAI");
    const lagi = await kirim(KASIR, CV, muatan, jam(6));
    expect(lagi).toMatchObject({ ok: false, kode: "KERANJANG_TIDAK_VALID", rincian: { sebab: "sudah_disimpan",
      keranjang_id: muatan.keranjang_id, toko_id: CV, nota_id: jawab.data.nota[0].id, nomor: "CV-270203-001" } });
    expect(await jejak()).toEqual(a);
  });
});

describe("the cart's shape and its caller (KERANJANG_TIDAK_VALID, roles J in each store)", () => {
  it("one part, three parts, the same store twice, an envelope store that is not a part: KERANJANG_TIDAK_VALID", async () => {
    const a = await jejak();
    const [c, t] = [BAGIAN_CV(), BAGIAN_T2()];
    expect(await kirim(KASIR, CV, muatanKeranjang([c]), jam(10)))
      .toMatchObject({ kode: "KERANJANG_TIDAK_VALID", rincian: { sebab: "jumlah_bagian", jumlah: 1 } });
    expect(await kirim(KASIR, CV, muatanKeranjang([c, t, c]), jam(10)))
      .toMatchObject({ kode: "KERANJANG_TIDAK_VALID", rincian: { sebab: "jumlah_bagian", jumlah: 3 } });
    expect(await kirim(KASIR, CV, { ...muatanKeranjang([c]), bagian: [] }, jam(10)))
      .toMatchObject({ kode: "KERANJANG_TIDAK_VALID", rincian: { sebab: "jumlah_bagian", jumlah: 0 } });
    expect(await kirim(KASIR, CV, muatanKeranjang([c, { ...c, n: { baris: [kabel("1")], bayar: "transfer" }, total: 9000 }]), jam(10)))
      .toMatchObject({ kode: "KERANJANG_TIDAK_VALID", rincian: { sebab: "toko_sama", toko_bagian: CV } });
    // [review 8 Dec] one cart is one buyer: a named customer in one part and none (Umum) in the other is refused
    expect(await kirim(KASIR, CV, muatanKeranjang([BAGIAN_CV("transfer", { pelanggan_id: PLG1 }), t]), jam(10)))
      .toMatchObject({ kode: "KERANJANG_TIDAK_VALID", rincian: { sebab: "pelanggan_beda" } });
    // an unknown store as a part: with store 2 as the envelope it is not one of the parts
    const asing = ID(9);
    expect(await kirim(KASIR, TOKO2, muatanKeranjang([c, { ...t, toko: asing }]), jam(10)))
      .toMatchObject({ kode: "KERANJANG_TIDAK_VALID", rincian: { sebab: "toko_amplop", toko_amplop: TOKO2, toko_bagian: [CV, asing] } });
    // ... and with the CV as the envelope the unknown store fails the caller check of its part
    expect(await kirim(KASIR, CV, muatanKeranjang([c, { ...t, toko: asing }]), jam(10)))
      .toMatchObject({ kode: "TOKO_TIDAK_DIKENAL", rincian: { toko_id: asing } });
    expect(await jejak()).toEqual(a);
  });

  it("payload errors: keranjang_id, bagian, a part's toko_id, a part with versi, a part's own fields (with its toko_id)", async () => {
    const a = await jejak();
    const m = muatanKeranjang([BAGIAN_CV(), BAGIAN_T2()]);
    const bag = m.bagian as Record<string, unknown>[];
    const cek = async (x: Record<string, unknown>, harap: Record<string, unknown>) =>
      expect(await kirim(KASIR, CV, x, jam(11)), JSON.stringify(harap)).toMatchObject(harap);
    await cek({ ...m, keranjang_id: "bukan-uuid" }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "keranjang_id" } });
    await cek({ ...m, keranjang_id: undefined }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "keranjang_id" } });
    await cek({ ...m, bagian: bag[0] }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "bagian" } });
    await cek({ ...m, bagian: [bag[0], "x"] }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "bagian[2]" } });
    await cek({ ...m, bagian: [bag[0], { ...bag[1], toko_id: null }] }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "bagian[2].toko_id" } });
    await cek({ ...m, versi: 2 }, { kode: "VERSI_MUATAN_TIDAK_DIDUKUNG" });
    await cek({ ...m, bagian: [bag[0], { ...bag[1], versi: 1 }] }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "versi", toko_id: TOKO2 } });
    await cek({ ...m, bagian: [bag[0], { ...bag[1], baris: [] }] }, { kode: "BARIS_KOSONG", rincian: { toko_id: TOKO2 } });
    await cek({ ...m, bagian: [{ ...bag[0], baris: [{ ...trip("1"), qty: "abc" }] }, bag[1]] },
      { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "baris[1].qty", toko_id: CV } });
    expect(await jejak()).toEqual(a);
  });

  it("the caller in each store: a member of the CV only is refused for store 2's part, with rincian.toko_id", async () => {
    const a = await jejak();
    const m = muatanKeranjang([BAGIAN_CV(), BAGIAN_T2()]);
    const s = await kirim(SENIOR, CV, m, jam(12));
    expect(s).toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA", rincian: { toko_id: TOKO2 } });
    // the error log lands on the store that refused (4.2 step 4)
    expect((await k.query("SELECT toko_id FROM daftar_galat WHERE id = $1", [s.ref_galat])).rows).toEqual([{ toko_id: TOKO2 }]);
    // through store 2 as the envelope: the envelope's own caller check
    expect(await kirim(SENIOR, TOKO2, m, jam(12))).toMatchObject({ kode: "BUKAN_ANGGOTA", rincian: { toko_id: TOKO2 } });
    expect(await kirim(KONSULTAN, CV, m, jam(12))).toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { toko_id: CV, peran: "konsultan" } });
    expect(await kirim(LUAR, CV, m, jam(12))).toMatchObject({ kode: "BUKAN_ANGGOTA", rincian: { toko_id: CV } });
    expect(await jejak()).toEqual(a);
  });
});

describe("store separation and all-or-nothing: a refusal of either part leaves nothing of the other", () => {
  it("an item of the CV inside store 2's part: BARANG_TOKO_LAIN, nothing saved", async () => {
    const a = await jejak();
    const j = await kirim(KASIR, CV, muatanKeranjang([BAGIAN_CV(), { toko: TOKO2, n: { baris: [cat("1"), kabel("1")], bayar: "transfer" },
      total: 259000 }]), jam(13));
    expect(j).toMatchObject({ ok: false, kode: "BARANG_TOKO_LAIN", rincian: { toko_id: TOKO2, baris: 2, kode: "UJI-KBL", toko_pemilik: "CV" } });
    expect(await jejak()).toEqual(a);
  });

  it("store 2's part refused after the CV's part was written: stock short, a changed total, no open drawer, before mulai_jual", async () => {
    // each refusal below leaves every counted table and both number counters as they were
    const tanpaJejak = async (j: Promise<Jawaban>, harap: Record<string, unknown>) => {
      const a = await jejak();
      expect(await j, JSON.stringify(harap)).toMatchObject({ ok: false, ...harap });
      expect(await jejak()).toEqual(a);
    };
    // blokir mode on store 2 only
    await aksiOk(k, PEMILIK, TOKO2, "simpan_toko", { versi: 1, stok_minus: "blokir" }, jam(14));
    await tanpaJejak(kirim(KASIR, CV, muatanKeranjang([BAGIAN_CV("tunai"), { toko: TOKO2, n: { baris: [cat("150")], bayar: "transfer" },
      total: 37500000 }]), jam(15)),
    { kode: "STOK_TIDAK_CUKUP", rincian: { toko_id: TOKO2, baris: [{ barang_id: BRG.cat, kode: "UJI-CAT", butuh: "150.000", ada: "98.000" }] } });
    await aksiOk(k, PEMILIK, TOKO2, "simpan_toko", { versi: 1, stok_minus: "peringatan" }, jam(16));
    // the total store 2's screen showed is wrong (the CV part is right)
    await tanpaJejak(kirim(KASIR, CV, muatanKeranjang([BAGIAN_CV("tunai"), { ...BAGIAN_T2(), total: 499999 }]), jam(17)),
      { kode: "HARGA_BERUBAH", rincian: { toko_id: TOKO2, total: 500000, total_tampil: 499999 } });
    // ... and the CV's (the lower store is checked first, and named)
    await tanpaJejak(kirim(KASIR, TOKO2, muatanKeranjang([{ ...BAGIAN_CV(), total: 1 }, BAGIAN_T2()]), jam(17)),
      { kode: "HARGA_BERUBAH", rincian: { toko_id: CV, total: 262500, total_tampil: 1 } });
    // store 2's drawer closed: its cash part is refused, the CV's cash part is not kept
    await aksiOk(k, KASIR, TOKO2, "tutup_sesi_kas", { versi: 1, sesi_kas_id: SESI_T2, uang_dihitung: 200000 }, jam(18));
    await tanpaJejak(kirim(KASIR, CV, muatanKeranjang([BAGIAN_CV("tunai"), BAGIAN_T2("tunai")]), jam(19)),
      { kode: "SESI_KAS_BELUM_DIBUKA", rincian: { toko_id: TOKO2 } });
    SESI_T2 = (await aksiOk(k, KASIR, TOKO2, "buka_sesi_kas", { versi: 1, modal_awal: 200000 }, jam(20))).data.sesi_kas.id;
    // before store 2's mulai_jual (2027-02-01): the CV part alone would save, the cart does not
    await tanpaJejak(kirim(KASIR, CV, muatanKeranjang([BAGIAN_CV(), BAGIAN_T2()]), { waktu: W1 }),
      { kode: "BELUM_MULAI_JUAL", rincian: { toko_id: TOKO2, mulai_jual: "2027-02-01" } });
    expect((await k.query("SELECT count(*)::int AS n FROM penghitung_nota WHERE tanggal = '2027-01-05'")).rows[0].n).toBe(0);
    // no refusal used a number: the next cart takes number 2 of the day in both stores
    const j = await kirim(KASIR, CV, muatanKeranjang([BAGIAN_CV("tunai"), BAGIAN_T2("tunai")]), jam(21));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota.map((n: { nomor: string }) => n.nomor)).toEqual(["CV-270203-002", "TD-270203-002"]);
    const u = await k.query("SELECT toko_id, sesi_kas_id FROM mutasi_uang WHERE nota_id = ANY($1::uuid[]) ORDER BY toko_id",
      [[j.data.nota[0].id, j.data.nota[1].id]]);
    expect(u.rows).toEqual([{ toko_id: CV, sesi_kas_id: SESI_CV }, { toko_id: TOKO2, sesi_kas_id: SESI_T2 }]);
  });
});

describe("tempo: each part uses its own store's customer terms", () => {
  it("CV terms (tukang, 30 days) on the CV part; store 2 has none: standard price there, and tempo refused with its toko_id", async () => {
    const j = await kirim(KASIR, CV, muatanKeranjang([
      { toko: CV, n: { pelanggan_id: PLG1, baris: [trip("1")], bayar: "tempo" }, total: 115000 },
      { toko: TOKO2, n: { pelanggan_id: PLG1, baris: [cat("1")], bayar: "transfer" }, total: 250000 }]), jam(22));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota[0]).toMatchObject({ toko_id: CV, tingkat_harga: "tukang", total: 115000, jatuh_tempo: "2027-03-05" });
    expect(j.data.nota[1]).toMatchObject({ toko_id: TOKO2, tingkat_harga: "standar", total: 250000, jatuh_tempo: null });
    const a = await jejak();
    expect(await kirim(KASIR, CV, muatanKeranjang([
      { toko: CV, n: { pelanggan_id: PLG1, baris: [trip("1")], bayar: "tempo" }, total: 115000 },
      { toko: TOKO2, n: { pelanggan_id: PLG1, baris: [cat("1")], bayar: "tempo" }, total: 250000 }]), jam(23)))
      .toMatchObject({ ok: false, kode: "TEMPO_TIDAK_DIIZINKAN", rincian: { toko_id: TOKO2 } });
    expect(await jejak()).toEqual(a);
  });

  it("store 2's own terms (langganan, 7 days, limit 300,000): its own due date, and its limit counts its own debt only", async () => {
    await aksiOk(k, PEMILIK, TOKO2, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: PLG1, tingkat_harga: "langganan", tempo_boleh: true,
      limit_tempo: 300000, lama_tempo_hari: 7 }, jam(24));
    const tempo2 = (): Bagian[] => [
      { toko: CV, n: { pelanggan_id: PLG1, baris: [trip("1")], bayar: "tempo" }, total: 115000 },
      { toko: TOKO2, n: { pelanggan_id: PLG1, baris: [cat("1")], bayar: "tempo" }, total: 235000 }];
    const j = await kirim(KASIR, CV, muatanKeranjang(tempo2()), jam(25));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota[0]).toMatchObject({ toko_id: CV, tingkat_harga: "tukang", total: 115000, jatuh_tempo: "2027-03-05" });
    expect(j.data.nota[1]).toMatchObject({ toko_id: TOKO2, tingkat_harga: "langganan", total: 235000, jatuh_tempo: "2027-02-10" });
    // store 2 owes 235,000 + 235,000 > 300,000; the CV's 230,000 tempo debt is not in store 2's sum
    const a = await jejak();
    expect(await kirim(KASIR, CV, muatanKeranjang(tempo2()), jam(26)))
      .toMatchObject({ ok: false, kode: "TEMPO_LEWAT_LIMIT", rincian: { toko_id: TOKO2, limit: 300000, saldo: 235000, jumlah: 235000 } });
    expect(await jejak()).toEqual(a);
  });
});

describe("approvals belong to their own store (decision 182: bound to the cart's key and customer)", () => {
  it("a discount approval of the CV serves the CV part, not store 2's part; each part uses its own store's approval", async () => {
    const kunci = kunciBaru();
    const minta = (toko: string) => buatPersetujuan(k, "diskon", { toko, waktu: "2027-02-03T03:20:00.000Z",
      rincian: { jumlah: 30000, kunci_perangkat: kunci, pelanggan_id: null } });
    const setujuCv = await minta(CV);
    const bagian = (p2: string | null): Bagian[] => [
      { toko: CV, n: { baris: [trip("1")], bayar: "transfer", diskon_nota: { jumlah: 30000, persetujuan_id: setujuCv } }, total: 90000 },
      { toko: TOKO2, n: { baris: [cat("1")], bayar: "transfer", diskon_nota: { jumlah: 30000, persetujuan_id: p2 } }, total: 220000 }];
    const a = await jejak();
    // 30,000 off 250,000 is above store 2's free 10 %: it needs an approval of store 2
    expect(await kirim(KASIR, CV, muatanKeranjang(bagian(null)), { ...jam(30), kunci }))
      .toMatchObject({ ok: false, kode: "DISKON_PERLU_PERSETUJUAN", rincian: { toko_id: TOKO2 } });
    expect(await kirim(KASIR, CV, muatanKeranjang(bagian(setujuCv)), { ...jam(30), kunci }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_DITEMUKAN", rincian: { toko_id: TOKO2, persetujuan_id: setujuCv } });
    // nothing used: the CV approval is still free
    expect(await jejak()).toEqual(a);
    const setujuT2 = await minta(TOKO2);
    const j = await kirim(KASIR, CV, muatanKeranjang(bagian(setujuT2)), { ...jam(31), kunci });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota.map((n: { diskon: number; total: number }) => [n.diskon, n.total])).toEqual([[30000, 90000], [30000, 220000]]);
    const p = await k.query("SELECT toko_id, kunci_pakai FROM permintaan_persetujuan WHERE jenis_baris = 'dipakai' AND kunci_pakai = ANY($1::uuid[]) ORDER BY toko_id",
      [[setujuCv, setujuT2]]);
    expect(p.rows).toEqual([{ toko_id: CV, kunci_pakai: setujuCv }, { toko_id: TOKO2, kunci_pakai: setujuT2 }]);
  });

  it("[rev 3.16] a manual price needs no approval in either part (decision 286); each line stays on its own store", async () => {
    const kunci = kunciBaru();
    const bagian: Bagian[] = [
      { toko: CV, n: { baris: [{ ...trip("1"), harga_manual: { harga: 100000 } }], bayar: "transfer" }, total: 100000 },
      { toko: TOKO2, n: { baris: [{ ...cat("1"), harga_manual: { harga: 200000 } }], bayar: "transfer" }, total: 200000 }];
    const j = await kirim(KASIR, CV, muatanKeranjang(bagian), { ...jam(32), kunci });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const [a, b] = j.data.nota;
    expect([a.toko_id, a.total, b.toko_id, b.total, b.ppn]).toEqual([CV, 100000, TOKO2, 200000, 0]);
    expect([a.baris[0], b.baris[0]]).toMatchObject([{ harga_satuan: 100000, sumber_harga: "manual", tingkat_dipakai: null },
      { harga_satuan: 200000, sumber_harga: "manual", tingkat_dipakai: null }]);
    const r = await k.query("SELECT r.toko_id, r.harga_persetujuan_id FROM baris_nota r WHERE r.nota_id = ANY($1::uuid[]) ORDER BY r.toko_id", [[a.id, b.id]]);
    expect(r.rows).toEqual([{ toko_id: CV, harga_persetujuan_id: null }, { toko_id: TOKO2, harga_persetujuan_id: null }]);
  });
});

describe("two connections at once (4.3 lock order: both store locks ascending)", () => {
  let a: pg.Client, b: pg.Client, c: pg.Client, su: pg.Client;
  const HARI = "2027-02-04";
  const o = (m: number): OpsiAksi => jam(m, HARI);
  const notaCv = () => muatanNota({ baris: [kabel("1")], bayar: "transfer" }, 9000);
  const notaT2 = () => muatanNota({ baris: [cat("1")], bayar: "transfer" }, 250000);
  const kartu = (urutan: "naik" | "turun") => {
    const p = [{ toko: CV, n: { baris: [kabel("2")], bayar: "transfer" as const }, total: 18000 },
      { toko: TOKO2, n: { baris: [cat("1")], bayar: "transfer" as const }, total: 250000 }];
    return muatanKeranjang(urutan === "naik" ? p : p.reverse());
  };
  async function tungguMenunggu(n = 1) {
    for (let i = 0; i < 300; i++) {
      const r = await su.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
      if (r.rows[0].n >= n) return;
      await new Promise((s) => setTimeout(s, 10));
    }
    throw new Error("no call is waiting on a lock");
  }
  beforeAll(async () => {
    [a, b, c] = [await db.bukaLagi(), await db.bukaLagi(), await db.bukaLagi()];
    su = await db.bukaSebagai("postgres");
  });

  it.each([[CV], [TOKO2]])("a cart holding both stores and a single-store simpan_nota on %s: the nota waits, then saves", async (toko) => {
    await a.query("BEGIN");
    const kartuJ = await aksi(a, KASIR, CV, "simpan_keranjang", kartu("naik"), o(1));
    const nota = aksi(b, KASIR, toko, "simpan_nota", toko === CV ? notaCv() : notaT2(), o(1));
    await tungguMenunggu();
    await a.query("COMMIT");
    expect(kartuJ.ok, JSON.stringify(kartuJ)).toBe(true);
    const n = await nota;
    expect(n.ok, JSON.stringify(n)).toBe(true);
  });

  it("a single-store nota holding store 2, a cart waiting for it while holding the CV, a CV nota waiting for the cart: no deadlock", async () => {
    await a.query("BEGIN");
    const satu = await aksi(a, KASIR, TOKO2, "simpan_nota", notaT2(), o(2));
    const kartuJ = aksi(b, KASIR, TOKO2, "simpan_keranjang", kartu("turun"), o(2));
    await tungguMenunggu(1);
    const cv = aksi(c, KASIR, CV, "simpan_nota", notaCv(), o(2));
    await tungguMenunggu(2);
    await a.query("COMMIT");
    const [x, y] = await Promise.all([kartuJ, cv]);
    expect([satu.ok, x.ok, y.ok], JSON.stringify([x, y])).toEqual([true, true, true]);
  });

  it("two carts with the stores listed in opposite order: the second waits, both save", async () => {
    await a.query("BEGIN");
    const p = await aksi(a, KASIR, TOKO2, "simpan_keranjang", kartu("turun"), o(3));
    const q = aksi(b, KASIR, CV, "simpan_keranjang", kartu("naik"), o(3));
    await tungguMenunggu();
    await a.query("COMMIT");
    const qj = await q;
    expect([p.ok, qj.ok], JSON.stringify(qj)).toEqual([true, true]);
    expect([p.data.nota[0].toko_id, qj.data.nota[0].toko_id]).toEqual([CV, CV]);
  });

  it("a burst: carts in both orders and single notas on both stores at once; all finish, numbers per store stay gapless", async () => {
    const putaran = 8;
    const jalan = (f: (i: number) => Promise<Jawaban>) => (async () => {
      const hasil: Jawaban[] = [];
      for (let i = 0; i < putaran; i++) hasil.push(await f(i));
      return hasil;
    })();
    const d = await db.bukaLagi();
    const semua = (await Promise.all([
      jalan(() => aksi(a, KASIR, CV, "simpan_keranjang", kartu("naik"), o(4))),
      jalan(() => aksi(b, KASIR, TOKO2, "simpan_keranjang", kartu("turun"), o(4))),
      jalan(() => aksi(c, KASIR, CV, "simpan_nota", notaCv(), o(4))),
      jalan(() => aksi(d, KASIR, TOKO2, "simpan_nota", notaT2(), o(4))),
    ])).flat();
    expect(semua.filter((x) => !x.ok).map((x) => x.kode)).toEqual([]);
    // every nota number of the day, per store: 1..n without a gap, n = the notas saved
    const r = await k.query(`SELECT toko_id, array_agg(nomor_urut ORDER BY nomor_urut) AS u, count(*)::int AS n,
        (SELECT nomor_terakhir FROM penghitung_nota c WHERE c.toko_id = nota.toko_id AND c.tanggal = $1) AS akhir
      FROM nota WHERE tanggal = $1 GROUP BY toko_id ORDER BY toko_id`, [HARI]);
    for (const x of r.rows) {
      expect(x.u, x.toko_id).toEqual(Array.from({ length: x.n }, (_, i) => i + 1));
      expect(x.akhir).toBe(x.n);
    }
    // per store: 7 notas from the tests above (5 carts, 2 single notas), then this burst's 2 x 8 carts and 8 single notas
    expect(r.rows.map((x) => [x.toko_id, x.n])).toEqual([[CV, 7 + 3 * putaran], [TOKO2, 7 + 3 * putaran]]);
    // the two notas of each cart share one keranjang_id, one per store
    const kk = await k.query(`SELECT count(*)::int AS n FROM (SELECT keranjang_id FROM nota WHERE keranjang_id IS NOT NULL
      GROUP BY keranjang_id HAVING count(*) <> 2 OR count(DISTINCT toko_id) <> 2) x`);
    expect(kk.rows[0].n).toBe(0);
  });
});

describe("packages/kontrak", () => {
  it("zod accepts every simpan_keranjang payload the database accepted, and refuses the shapes the database refuses", async () => {
    const z = await zodTerima(k, ["simpan_keranjang"]);
    expect(z.ditolak).toEqual([]);
    expect(z.aksi).toEqual(["simpan_keranjang"]);
    const skema = MUATAN.simpan_keranjang!;
    const m = muatanKeranjang([BAGIAN_CV(), BAGIAN_T2()]);
    const bag = m.bagian as Record<string, unknown>[];
    expect(skema.safeParse(m).success).toBe(true);
    expect(skema.safeParse({ ...m, bagian: [bag[0]] }).success).toBe(false);
    expect(skema.safeParse({ ...m, bagian: [bag[0], bag[1], bag[0]] }).success).toBe(false);
    expect(skema.safeParse({ ...m, bagian: [bag[0], bag[0]] }).success).toBe(false);
    expect(skema.safeParse({ ...m, bagian: [bag[0], { ...bag[1], versi: 1 }] }).success).toBe(false);
    expect(skema.safeParse({ ...m, bagian: [bag[0], { ...bag[1], toko_id: undefined }] }).success).toBe(false);
    expect(skema.safeParse({ ...m, keranjang_id: "x" }).success).toBe(false);
  });
});
