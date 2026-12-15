// [rev 3.50] The purchase order (decisions 352-357; spec 2.3.49-2.3.51, 4.6 "Purchase order", 8.4 VPo and VPoBaris):
// simpan_po (the owner, and the admin where admin_penuh), putuskan_po (the owner only, no expiry), batalkan_po (before
// anything is received) and tutup_po (an approved PO whose rest is not coming). The status is computed (_status_po):
// 'menunggu', 'ditolak', 'dibatalkan', 'disetujui', 'selesai', 'ditutup'; received = the linked lines of ACTIVE purchases,
// so a reversed receipt gives its quantity back. Numbers '<awalan_nota>-PO-<YYMM>-<n>' per store and month, under the
// store lock. The two stores never mix. Every name and figure here is invented.
//
// The realisation (simpan_pembelian with po_id and po_baris_id) is phase DB 2 of A4 and is not built yet: `terima` below
// stands in for it, a purchase saved by the owner and then linked to the PO by a direct write with the append-only
// guards of pembelian and baris_pembelian switched off (the link's row rules are tested in cek.test.ts). DB 2 replaces it.
//
// Worked estimates (3.7, CV pkp, 12% on DPP 11/12):
//   * fixture 4, incl. PPN: 80 × 209,000 (trip) + 100 × 181,000 (kabel) = total 34,820,000 (as the purchase of beli-bantu);
//   * excl. PPN, 10 × 100,000: HJ 1,000,000, DPP bb(1,000,000·11, 12) = 916,667, PPN bb(916,667·1200, 10000) = 110,000,
//     total 1,110,000;
//   * a non-PKP supplier, 3 × 50,000: total 150,000 (no PPN).
import { readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MUATAN } from "../../packages/kontrak/src/index.ts";
import { SUP, beli, muatanBeli, setuju, siapkanBeli } from "./beli-bantu.ts";
import type { DbUji } from "./hitung-bantu.ts";
import { ADMIN, BRG, CV, type Jawaban, KASIR, KONSULTAN, LUAR, type OpsiAksi, PEMILIK, SENIOR, SJ, TOKO2, aksi, aksiOk, aturAdminPenuh,
  isiUji, kunciBaru } from "./isi-uji.ts";

let db: DbUji;
let k: pg.Client;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

/** Increasing instants on 5 January 2027 from 11:00 WIB (the CV's selling period), one second apart. */
let detik = 0;
const t = (): OpsiAksi => ({ waktu: new Date(Date.parse("2027-01-05T04:00:00.000Z") + 1000 * detik++).toISOString() });
const AWAL = { waktu: "2026-11-20T03:00:00.000Z" };

const SKEMA = readFileSync(new URL("../../dataconnect/schema/schema.gql", import.meta.url), "utf8");
const sqlView = (nama: string) => new RegExp(`type ${nama} @view\\(sql: """([\\s\\S]*?)"""\\)`).exec(SKEMA)![1]!;
/** The VPo row of a PO (its SQL read from schema.gql), the date as text and money as numbers. */
async function vPo(id: string): Promise<J> {
  const r = await k.query(`SELECT v.*, v.tanggal::text AS tanggal FROM (${sqlView("VPo")}) v WHERE v.id = $1`, [id]);
  expect(r.rows).toHaveLength(1);
  const x = r.rows[0];
  return { ...x, total: Number(x.total), total_diterima: Number(x.total_diterima) };
}
/** The VPoBaris rows of a PO by urutan: [urutan, qty, qty_diterima, qty_sisa, qty_dasar, qty_dasar_diterima, qty_dasar_sisa]. */
async function vBaris(po: string): Promise<unknown[][]> {
  const r = await k.query(`SELECT v.* FROM (${sqlView("VPoBaris")}) v WHERE v.po_id = $1 ORDER BY v.urutan`, [po]);
  return r.rows.map((x) => [x.urutan, x.qty, x.qty_diterima, x.qty_sisa, x.qty_dasar, x.qty_dasar_diterima, x.qty_dasar_sisa]);
}
const status = async (id: string): Promise<string | null> => (await k.query("SELECT _status_po($1::uuid) AS s", [id])).rows[0].s;

interface Baris { barang: string; sj: string; qty: string; harga: number }
const TRIP = (qty = "10", harga = 100_000): Baris => ({ barang: BRG.trip, sj: SJ.trip_lembar, qty, harga });
const muatanPo = (baris: Baris[] = [TRIP()], lain: J = {}): J => ({
  versi: 1, supplier_id: SUP.pkp, harga_termasuk_ppn: false, catatan: null,
  baris: baris.map((b) => ({ barang_id: b.barang, satuan_jual_id: b.sj, qty: b.qty, harga_satuan: b.harga })), ...lain,
});
const simpan = (uid: string, m: J, toko = CV, opsi: OpsiAksi = t()) => aksi(k, uid, toko, "simpan_po", m, opsi);
/** simpan_po that must succeed; the PO of its answer. */
async function poOk(uid: string, m: J = muatanPo(), toko = CV, opsi: OpsiAksi = t()): Promise<J> {
  const j = await simpan(uid, m, toko, opsi);
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return j.data.pesanan_pembelian;
}
const putus = (po: string, keputusan: string, uid = PEMILIK, catatan: string | null = null, toko = CV) =>
  aksi(k, uid, toko, "putuskan_po", { versi: 1, po_id: po, keputusan, catatan }, t());
const batal = (po: string, uid = PEMILIK, alasan: string | null = "Tidak jadi pesan", toko = CV) =>
  aksi(k, uid, toko, "batalkan_po", { versi: 1, po_id: po, alasan }, t());
const tutup = (po: string, uid = PEMILIK, alasan: string | null = "Sisa tidak dikirim", toko = CV) =>
  aksi(k, uid, toko, "tutup_po", { versi: 1, po_id: po, alasan }, t());
/** Row counts of what the PO actions write (a refusal leaves them all unchanged). */
async function jejak(): Promise<Record<string, number>> {
  const r = await k.query(["pesanan_pembelian", "baris_pesanan_pembelian", "kejadian_po", "log_audit"]
    .map((x) => `SELECT '${x}' AS t, count(*)::int AS n FROM ${x}`).join(" UNION ALL "));
  return Object.fromEntries(r.rows.map((x) => [x.t, x.n]));
}
const kejadian = async (po: string) =>
  (await k.query("SELECT jenis, po_akhir, catatan, dibuat_oleh FROM kejadian_po WHERE po_id = $1 ORDER BY dibuat_pada, id", [po])).rows;

/**
 * Stand-in for DB 2's realisation (see the header): the owner's purchase of the PO's supplier with these lines, each
 * line linked to a PO line (or null), the purchase linked to the PO. Returns the purchase id.
 */
async function terima(po: string, baris: (Baris & { poBaris: string | null })[]): Promise<string> {
  const m = { ...muatanBeli(SUP.pkp, BRG.trip, SJ.trip_lembar, "1", 0),
    baris: baris.map((b) => ({ barang_id: b.barang, satuan_jual_id: b.sj, qty: b.qty, harga_satuan: b.harga })) };
  const j = await beli(k, PEMILIK, CV, m, t());
  expect(j.ok, JSON.stringify(j)).toBe(true);
  const p = j.data.pembelian;
  await k.query("BEGIN");
  try {
    await k.query("ALTER TABLE pembelian DISABLE TRIGGER pembelian_penjaga");
    await k.query("ALTER TABLE baris_pembelian DISABLE TRIGGER baris_pembelian_penjaga");
    await k.query("UPDATE pembelian SET po_id = $1 WHERE id = $2", [po, p.id]);
    for (const [i, b] of baris.entries()) {
      const bp = (p.baris as J[]).find((x) => x.no_baris === i + 1)!;
      await k.query("UPDATE baris_pembelian SET po_baris_id = $1 WHERE id = $2", [b.poBaris, bp.id]);
    }
    await k.query("ALTER TABLE pembelian ENABLE TRIGGER pembelian_penjaga");
    await k.query("ALTER TABLE baris_pembelian ENABLE TRIGGER baris_pembelian_penjaga");
    await k.query("COMMIT");
  } catch (e) {
    await k.query("ROLLBACK");
    throw e;
  }
  return p.id;
}
/** The owner reverses a purchase (batalkan_pembelian with its approval). */
async function balik(pembelian: string): Promise<void> {
  const s = await setuju(k, PEMILIK, CV, "batalkan_pembelian", {}, pembelian, t());
  await aksiOk(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: pembelian, alasan: "Barang dikembalikan", persetujuan_id: s }, t());
}

beforeAll(async () => {
  db = await isiUji("po");
  k = db.klien;
  await siapkanBeli(k);
  await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, npwp: "0123456789012345" }, AWAL);
  await aksiOk(k, PEMILIK, TOKO2, "simpan_toko", { versi: 1, npwp: "0987654321098765", alamat: "Jl. Uji Dua 2" }, AWAL);
  await aturAdminPenuh(k, CV, true, AWAL);
}, 120_000);
afterAll(async () => {
  await db?.tutup();
});

describe("simpan_po: the owner's PO is approved at once, the admin's waits", () => {
  it("the owner's PO: numbered CV-PO-2701-001, the fixture-4 estimate 34,820,000, approved by the owner in the same action", async () => {
    const n0 = await jejak();
    const j = await simpan(PEMILIK, muatanPo([
      { barang: BRG.trip, sj: SJ.trip_lembar, qty: "80", harga: 209_000 }, { barang: BRG.kabel, sj: SJ.kabel_meter, qty: "100", harga: 181_000 },
    ], { harga_termasuk_ppn: true, catatan: "  Stok Januari " }));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const p = j.data.pesanan_pembelian;
    expect(p).toMatchObject({ nomor: "CV-PO-2701-001", tanggal: "2027-01-05", supplier_id: SUP.pkp, harga_termasuk_ppn: true,
      catatan: "Stok Januari", total: 34_820_000, status: "disetujui" });
    expect(p.baris.map((b: J) => [b.urutan, b.barang_id, b.qty, b.qty_dasar, b.harga_satuan])).toEqual([
      [1, BRG.trip, "80.000", "80.000", 209_000], [2, BRG.kabel, "100.000", "100.000", 181_000]]);
    expect(await kejadian(p.id)).toEqual([{ jenis: "disetujui", po_akhir: null, catatan: null, dibuat_oleh: PEMILIK }]);
    expect(j.data.kejadian_po_id).toEqual(expect.any(String));
    // one header, two lines, one event, two audit rows (the PO and its approval)
    expect(await jejak()).toEqual({ ...n0, pesanan_pembelian: n0.pesanan_pembelian + 1, baris_pesanan_pembelian: n0.baris_pesanan_pembelian + 2,
      kejadian_po: n0.kejadian_po + 1, log_audit: n0.log_audit + 2 });
    const a = await k.query("SELECT tabel, uid FROM log_audit WHERE rekaman_id IN ($1, $2) ORDER BY tabel", [p.id, j.data.kejadian_po_id]);
    expect(a.rows).toEqual([{ tabel: "kejadian_po", uid: PEMILIK }, { tabel: "pesanan_pembelian", uid: PEMILIK }]);
  });

  it("the estimate is hitung_pembelian's: excl. PPN 10 x 100,000 = 1,110,000; a non-PKP supplier 3 x 50,000 = 150,000", async () => {
    expect((await poOk(PEMILIK, muatanPo([TRIP("10", 100_000)]))).total).toBe(1_110_000);
    expect((await poOk(PEMILIK, muatanPo([TRIP("3", 50_000)], { supplier_id: SUP.non }))).total).toBe(150_000);
  });

  it("the admin's PO waits (menunggu), with no event row; it reads back as VPo", async () => {
    const p = await poOk(ADMIN, muatanPo([TRIP("10", 100_000)]));
    expect(p.status).toBe("menunggu");
    expect(await kejadian(p.id)).toEqual([]);
    const v = await vPo(p.id);
    expect(v).toMatchObject({ nomor: p.nomor, status: "menunggu", total: 1_110_000, total_diterima: 0, jumlah_baris: 1, baris_selesai: 0,
      dibuat_oleh: ADMIN, dibuat_oleh_nama: "Admin Uji", keputusan: null, akhir: null, supplier_nama: "PT Kayu Uji Jaya",
      toko_nama_nota: "CV UJI SENTOSA", toko_alamat: "Jl. Uji Raya 1", toko_telepon: "0210000000", toko_npwp: "0123456789012345" });
  });

  it("a fractional line of a meter item, in rolls: 0.5 rol = 25 m (qty_dasar)", async () => {
    const p = await poOk(PEMILIK, muatanPo([{ barang: BRG.kabel, sj: SJ.kabel_rol, qty: "0.5", harga: 400_000 }]));
    expect(p.baris.map((b: J) => [b.qty, b.qty_dasar])).toEqual([["0.500", "25.000"]]);
    expect(p.total).toBe(222_000); // HJ 200,000 -> PPN 22,000
  });
});

describe("simpan_po refusals (nothing is written)", () => {
  const KASUS: [string, () => Promise<Jawaban>, string, J?][] = [
    ["a kasir", () => simpan(KASIR, muatanPo()), "PERAN_TIDAK_BOLEH"],
    ["a senior", () => simpan(SENIOR, muatanPo()), "PERAN_TIDAK_BOLEH"],
    ["a konsultan", () => simpan(KONSULTAN, muatanPo()), "PERAN_TIDAK_BOLEH"],
    ["a stranger", () => simpan(LUAR, muatanPo()), "BUKAN_ANGGOTA"],
    ["the admin on TOKO2 (not a member)", () => simpan(ADMIN, muatanPo([{ barang: BRG.cat, sj: SJ.cat_kaleng, qty: "1", harga: 1 }]), TOKO2), "BUKAN_ANGGOTA"],
    ["another payload version", () => simpan(PEMILIK, muatanPo([TRIP()], { versi: 2 })), "VERSI_MUATAN_TIDAK_DIDUKUNG"],
    ["no supplier_id", () => simpan(PEMILIK, muatanPo([TRIP()], { supplier_id: null })), "MUATAN_TIDAK_VALID", { kolom: "supplier_id" }],
    ["harga_termasuk_ppn not a boolean", () => simpan(PEMILIK, muatanPo([TRIP()], { harga_termasuk_ppn: "ya" })), "MUATAN_TIDAK_VALID",
      { kolom: "harga_termasuk_ppn" }],
    ["catatan over 200", () => simpan(PEMILIK, muatanPo([TRIP()], { catatan: "x".repeat(201) })), "MUATAN_TIDAK_VALID", { kolom: "catatan" }],
    ["baris not a list", () => simpan(PEMILIK, muatanPo([TRIP()], { baris: {} })), "MUATAN_TIDAK_VALID", { kolom: "baris" }],
    ["no line", () => simpan(PEMILIK, muatanPo([])), "BARIS_KOSONG"],
    ["151 lines", () => simpan(PEMILIK, muatanPo(Array.from({ length: 151 }, () => TRIP("1")))), "BARIS_TERLALU_BANYAK", { maks: 150 }],
    ["a qty of 4 decimals", () => simpan(PEMILIK, muatanPo([TRIP("1.0001")])), "MUATAN_TIDAK_VALID", { kolom: "baris[1].qty" }],
    ["a negative price", () => simpan(PEMILIK, muatanPo([TRIP("1", -1)])), "MUATAN_TIDAK_VALID", { kolom: "baris[1].harga_satuan" }],
    ["an unknown supplier", () => simpan(PEMILIK, muatanPo([TRIP()], { supplier_id: BRG.trip })), "SUPPLIER_TIDAK_DITEMUKAN"],
    ["a supplier whose PKP is not known", () => simpan(PEMILIK, muatanPo([TRIP()], { supplier_id: SUP.kosong })), "SUPPLIER_PKP_BELUM_DIKETAHUI"],
    ["an unknown item", () => simpan(PEMILIK, muatanPo([{ ...TRIP(), barang: SUP.pkp }])), "BARANG_TIDAK_DITEMUKAN", { baris: 1 }],
    ["the other store's item (the two stores never mix)", () => simpan(PEMILIK, muatanPo([TRIP(), { barang: BRG.cat, sj: SJ.cat_kaleng, qty: "1", harga: 1 }])),
      "BARANG_TOKO_LAIN", { baris: 2, kode: "UJI-CAT" }],
    ["a unit of another item", () => simpan(PEMILIK, muatanPo([{ ...TRIP(), sj: SJ.kabel_meter }])), "SATUAN_TIDAK_VALID", { baris: 1 }],
    ["half a sheet of an item without fractions", () => simpan(PEMILIK, muatanPo([TRIP("0.5")])), "QTY_HARUS_BULAT", { baris: 1 }],
    ["two decimals of a meter item", () => simpan(PEMILIK, muatanPo([{ barang: BRG.kabel, sj: SJ.kabel_meter, qty: "1.25", harga: 1 }])),
      "QTY_PECAHAN_TIDAK_VALID", { baris: 1 }],
  ];
  it.each(KASUS)("%s", async (_n, f, kode, rincian) => {
    const n0 = await jejak();
    const j = await f();
    expect(j, JSON.stringify(j)).toMatchObject({ ok: false, kode, ...(rincian ? { rincian } : {}) });
    expect(await jejak()).toEqual(n0);
  });

  it("the admin while admin_penuh is off: PERAN_TIDAK_BOLEH {kolom: 'admin_penuh'}; a senior with pembelian_oleh_senior still none", async () => {
    await aturAdminPenuh(k, CV, false, t());
    try {
      expect(await simpan(ADMIN, muatanPo())).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "admin_penuh" } });
    } finally {
      await aturAdminPenuh(k, CV, true, t());
    }
    await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, pembelian_oleh_senior: true }, t());
    try {
      expect(await simpan(SENIOR, muatanPo())).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { peran: "kasir_senior" } });
    } finally {
      await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, pembelian_oleh_senior: false }, t());
    }
  });

  it("an inactive supplier: SUPPLIER_NONAKTIF", async () => {
    const s = (await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "PT Tidur Uji", pkp: false,
      harga_termasuk_ppn: false } }, AWAL)).data.supplier.id;
    await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: s, aktif: false } }, AWAL);
    expect(await simpan(PEMILIK, muatanPo([TRIP()], { supplier_id: s }))).toMatchObject({ ok: false, kode: "SUPPLIER_NONAKTIF" });
  });
});

describe("numbering: '<awalan_nota>-PO-<YYMM>-<n>' per store and per month (WIB)", () => {
  it("March in the CV and TOKO2, then the first instant of April (WIB) starts again at 001", async () => {
    const cat = [{ barang: BRG.cat, sj: SJ.cat_kaleng, qty: "2", harga: 150_000 }];
    const akhirMaret = "2027-03-31T16:59:59.000Z"; // 23:59:59 WIB, 31 March
    const awalApril = "2027-03-31T17:00:00.000Z"; // 00:00:00 WIB, 1 April
    const a = await poOk(PEMILIK, muatanPo(), CV, { waktu: "2027-03-02T03:00:00.000Z" });
    const b = await poOk(ADMIN, muatanPo(), CV, { waktu: akhirMaret });
    const c = await poOk(PEMILIK, muatanPo(cat), TOKO2, { waktu: akhirMaret });
    const d = await poOk(ADMIN, muatanPo(), CV, { waktu: awalApril });
    const e = await poOk(PEMILIK, muatanPo(cat), TOKO2, { waktu: awalApril });
    const f = await poOk(PEMILIK, muatanPo(), CV, { waktu: awalApril });
    expect([a, b, c, d, e, f].map((x) => [x.nomor, x.tanggal])).toEqual([
      ["CV-PO-2703-001", "2027-03-02"], ["CV-PO-2703-002", "2027-03-31"], ["TD-PO-2703-001", "2027-03-31"],
      ["CV-PO-2704-001", "2027-04-01"], ["TD-PO-2704-001", "2027-04-01"], ["CV-PO-2704-002", "2027-04-01"]]);
    // TOKO2's PO: its own item and store; the letterhead shows no NPWP while TOKO2 is not PKP
    expect(await vPo(c.id)).toMatchObject({ toko_id: TOKO2, toko_nama_nota: "TOKO UJI DUA", toko_alamat: "Jl. Uji Dua 2", toko_npwp: null,
      status: "disetujui", total: 333_000 }); // 2 x 150,000 excl. PPN from the PKP supplier: + 11% = 333,000
  });

  it.each([0, 1, 2])("round %i: three simpan_po at once (owner, admin, owner on three connections) get three different numbers", async (n) => {
    const waktu = `2027-05-1${n}T03:00:00.000Z`;
    const k2 = await db.bukaLagi();
    const k3 = await db.bukaLagi();
    try {
      const js: Jawaban[] = await Promise.all([
        aksi(k, PEMILIK, CV, "simpan_po", muatanPo(), { waktu }),
        aksi(k2, ADMIN, CV, "simpan_po", muatanPo(), { waktu }),
        aksi(k3, PEMILIK, CV, "simpan_po", muatanPo(), { waktu }),
      ]);
      expect(js.every((j) => j.ok), JSON.stringify(js)).toBe(true);
      const nomor = js.map((j) => j.data.pesanan_pembelian.nomor as string).sort();
      expect(nomor).toEqual([1, 2, 3].map((i) => `CV-PO-2705-${String(3 * n + i).padStart(3, "0")}`));
    } finally {
      await k2.end();
      await k3.end();
    }
  });
});

describe("putuskan_po: the owner decides a waiting PO, once; no one else", () => {
  it("approve with a note: disetujui; again, or a rejection after it: PO_SUDAH_DIPUTUSKAN {status}", async () => {
    const p = await poOk(ADMIN);
    const j = await putus(p.id, "disetujui", PEMILIK, "Oke, pesan");
    expect(j, JSON.stringify(j)).toMatchObject({ ok: true, data: { pesanan_pembelian: { id: p.id, status: "disetujui" } } });
    expect(await kejadian(p.id)).toEqual([{ jenis: "disetujui", po_akhir: null, catatan: "Oke, pesan", dibuat_oleh: PEMILIK }]);
    const n0 = await jejak();
    expect(await putus(p.id, "disetujui")).toMatchObject({ ok: false, kode: "PO_SUDAH_DIPUTUSKAN", rincian: { po_id: p.id, status: "disetujui" } });
    expect(await putus(p.id, "ditolak")).toMatchObject({ ok: false, kode: "PO_SUDAH_DIPUTUSKAN", rincian: { status: "disetujui" } });
    expect(await jejak()).toEqual(n0);
    expect((await vPo(p.id))).toMatchObject({ status: "disetujui", keputusan: "disetujui", keputusan_catatan: "Oke, pesan",
      keputusan_oleh: PEMILIK, keputusan_oleh_nama: "Pemilik Uji" });
  });

  it("reject: ditolak (ends the PO); approving it later: PO_SUDAH_DIPUTUSKAN {status: 'ditolak'}; it cannot be cancelled or closed", async () => {
    const p = await poOk(ADMIN);
    expect(await putus(p.id, "ditolak", PEMILIK, "Harga terlalu tinggi")).toMatchObject({ ok: true,
      data: { pesanan_pembelian: { status: "ditolak" } } });
    expect(await kejadian(p.id)).toEqual([{ jenis: "ditolak", po_akhir: p.id, catatan: "Harga terlalu tinggi", dibuat_oleh: PEMILIK }]);
    expect(await putus(p.id, "disetujui")).toMatchObject({ ok: false, kode: "PO_SUDAH_DIPUTUSKAN", rincian: { status: "ditolak" } });
    expect(await batal(p.id, ADMIN)).toMatchObject({ ok: false, kode: "PO_TIDAK_TERBUKA", rincian: { status: "ditolak" } });
    expect(await tutup(p.id)).toMatchObject({ ok: false, kode: "PO_TIDAK_TERBUKA", rincian: { status: "ditolak" } });
    expect(await vPo(p.id)).toMatchObject({ status: "ditolak", keputusan: "ditolak", akhir: "ditolak", akhir_catatan: "Harga terlalu tinggi" });
  });

  it("a cancelled PO: PO_TIDAK_TERBUKA {status: 'dibatalkan'}", async () => {
    const p = await poOk(ADMIN);
    expect((await batal(p.id, ADMIN)).ok).toBe(true);
    expect(await putus(p.id, "disetujui")).toMatchObject({ ok: false, kode: "PO_TIDAK_TERBUKA", rincian: { status: "dibatalkan" } });
  });

  it("the admin (admin_penuh on), a senior, a kasir: PERAN_TIDAK_BOLEH; nothing written", async () => {
    const p = await poOk(ADMIN);
    const n0 = await jejak();
    for (const uid of [ADMIN, SENIOR, KASIR]) {
      expect(await putus(p.id, "disetujui", uid), uid).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    }
    expect(await jejak()).toEqual(n0);
    expect(await status(p.id)).toBe("menunggu");
  });

  it("refusals of the payload and the id: MUATAN_TIDAK_VALID {kolom}, PO_TIDAK_DITEMUKAN (unknown, or of the other store)", async () => {
    const p = await poOk(ADMIN);
    expect(await putus(p.id, "ya")).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "keputusan" } });
    expect(await aksi(k, PEMILIK, CV, "putuskan_po", { versi: 1, keputusan: "disetujui" }, t()))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "po_id" } });
    expect(await putus(SUP.pkp, "disetujui")).toMatchObject({ ok: false, kode: "PO_TIDAK_DITEMUKAN", rincian: { po_id: SUP.pkp } });
    // the CV's PO named on TOKO2 (the owner is a member of both): not found there
    expect(await putus(p.id, "disetujui", PEMILIK, null, TOKO2)).toMatchObject({ ok: false, kode: "PO_TIDAK_DITEMUKAN" });
    expect(await status(p.id)).toBe("menunggu");
  });

  it("no expiry: a PO made a month earlier is still decided", async () => {
    const p = await poOk(ADMIN, muatanPo(), CV, { waktu: "2027-06-01T03:00:00.000Z" });
    const j = await aksi(k, PEMILIK, CV, "putuskan_po", { versi: 1, po_id: p.id, keputusan: "disetujui" }, { waktu: "2027-07-05T03:00:00.000Z" });
    expect(j).toMatchObject({ ok: true, data: { pesanan_pembelian: { status: "disetujui" } } });
  });
});

describe("batalkan_po, tutup_po and the status through receipts", () => {
  it("the admin cancels its waiting PO: dibatalkan, with its alasan; again: PO_TIDAK_TERBUKA; a blank alasan: ALASAN_WAJIB", async () => {
    const p = await poOk(ADMIN);
    expect(await batal(p.id, ADMIN, "  ")).toMatchObject({ ok: false, kode: "ALASAN_WAJIB", rincian: { kolom: "alasan" } });
    expect(await batal(p.id, ADMIN, null)).toMatchObject({ ok: false, kode: "ALASAN_WAJIB" });
    expect(await batal(p.id, ADMIN)).toMatchObject({ ok: true, data: { pesanan_pembelian: { status: "dibatalkan" } } });
    expect(await kejadian(p.id)).toEqual([{ jenis: "dibatalkan", po_akhir: p.id, catatan: "Tidak jadi pesan", dibuat_oleh: ADMIN }]);
    expect(await batal(p.id, ADMIN)).toMatchObject({ ok: false, kode: "PO_TIDAK_TERBUKA", rincian: { status: "dibatalkan" } });
    expect(await tutup(p.id, ADMIN)).toMatchObject({ ok: false, kode: "PO_TIDAK_TERBUKA", rincian: { status: "dibatalkan" } });
  });

  it("a waiting PO cannot be closed (PO_TIDAK_TERBUKA {status: 'menunggu'}); the owner may cancel an approved one before any receipt", async () => {
    const p = await poOk(ADMIN);
    expect(await tutup(p.id)).toMatchObject({ ok: false, kode: "PO_TIDAK_TERBUKA", rincian: { status: "menunggu" } });
    const q = await poOk(PEMILIK);
    expect(await batal(q.id)).toMatchObject({ ok: true, data: { pesanan_pembelian: { status: "dibatalkan" } } });
    expect(await kejadian(q.id)).toEqual([
      { jenis: "disetujui", po_akhir: null, catatan: null, dibuat_oleh: PEMILIK },
      { jenis: "dibatalkan", po_akhir: q.id, catatan: "Tidak jadi pesan", dibuat_oleh: PEMILIK }]);
  });

  it("receipts: partly received stays disetujui (no cancel: PO_SUDAH_DITERIMA), all received is selesai, a reversed receipt opens it again, then tutup", async () => {
    // 10 lembar trip and 2 rol kabel (= 100 m)
    const p = await poOk(PEMILIK, muatanPo([TRIP("10", 100_000), { barang: BRG.kabel, sj: SJ.kabel_rol, qty: "2", harga: 400_000 }]));
    const [b1, b2] = p.baris as J[];
    expect(await vBaris(p.id)).toEqual([[1, "10.000", "0.000", "10.000", "10.000", "0.000", "10.000"],
      [2, "2.000", "0.000", "2.000", "100.000", "0.000", "100.000"]]);
    // a first receipt: 4 lembar, plus an unlinked line (not counted)
    await terima(p.id, [{ ...TRIP("4", 100_000), poBaris: b1!.id }, { ...TRIP("1", 90_000), poBaris: null }]);
    expect(await status(p.id)).toBe("disetujui");
    expect(await vBaris(p.id)).toEqual([[1, "10.000", "4.000", "6.000", "10.000", "4.000", "6.000"],
      [2, "2.000", "0.000", "2.000", "100.000", "0.000", "100.000"]]);
    expect(await vPo(p.id)).toMatchObject({ status: "disetujui", baris_selesai: 0, total_diterima: 444_000 });
    const n0 = await jejak();
    expect(await batal(p.id)).toMatchObject({ ok: false, kode: "PO_SUDAH_DITERIMA", rincian: { po_id: p.id, status: "disetujui" } });
    expect(await batal(p.id, ADMIN)).toMatchObject({ ok: false, kode: "PO_SUDAH_DITERIMA" });
    expect(await jejak()).toEqual(n0);
    // the rest: 6 lembar and 2 rol -> selesai
    const kedua = await terima(p.id, [{ ...TRIP("6", 100_000), poBaris: b1!.id },
      { barang: BRG.kabel, sj: SJ.kabel_rol, qty: "2", harga: 400_000, poBaris: b2!.id }]);
    expect(await status(p.id)).toBe("selesai");
    expect(await vPo(p.id)).toMatchObject({ status: "selesai", jumlah_baris: 2, baris_selesai: 2, total_diterima: 1_110_000 + 888_000 });
    expect(await tutup(p.id)).toMatchObject({ ok: false, kode: "PO_TIDAK_TERBUKA", rincian: { status: "selesai" } });
    expect(await batal(p.id)).toMatchObject({ ok: false, kode: "PO_SUDAH_DITERIMA", rincian: { status: "selesai" } });
    expect(await putus(p.id, "ditolak")).toMatchObject({ ok: false, kode: "PO_SUDAH_DIPUTUSKAN", rincian: { status: "selesai" } });
    // the second receipt reversed: its quantity comes back, the PO is open again
    await balik(kedua);
    expect(await status(p.id)).toBe("disetujui");
    expect(await vBaris(p.id)).toEqual([[1, "10.000", "4.000", "6.000", "10.000", "4.000", "6.000"],
      [2, "2.000", "0.000", "2.000", "100.000", "0.000", "100.000"]]);
    // the rest is not coming: the admin closes it
    expect(await tutup(p.id, ADMIN, " ")).toMatchObject({ ok: false, kode: "ALASAN_WAJIB", rincian: { kolom: "alasan" } });
    expect(await tutup(p.id, ADMIN)).toMatchObject({ ok: true, data: { pesanan_pembelian: { status: "ditutup" } } });
    expect(await vPo(p.id)).toMatchObject({ status: "ditutup", akhir: "ditutup", akhir_catatan: "Sisa tidak dikirim", akhir_oleh: ADMIN,
      keputusan: "disetujui", total_diterima: 444_000 });
    expect(await tutup(p.id)).toMatchObject({ ok: false, kode: "PO_TIDAK_TERBUKA", rincian: { status: "ditutup" } });
    expect(await batal(p.id)).toMatchObject({ ok: false, kode: "PO_TIDAK_TERBUKA", rincian: { status: "ditutup" } });
    expect(await putus(p.id, "disetujui")).toMatchObject({ ok: false, kode: "PO_SUDAH_DIPUTUSKAN", rincian: { status: "ditutup" } });
  });

  it("a PO whose only receipt was reversed has nothing received: it may be cancelled", async () => {
    const p = await poOk(PEMILIK);
    const r = await terima(p.id, [{ ...TRIP("3", 100_000), poBaris: (p.baris as J[])[0]!.id }]);
    expect(await batal(p.id)).toMatchObject({ ok: false, kode: "PO_SUDAH_DITERIMA" });
    await balik(r);
    expect(await batal(p.id)).toMatchObject({ ok: true, data: { pesanan_pembelian: { status: "dibatalkan" } } });
  });

  it("an approved PO with nothing received may be closed", async () => {
    const p = await poOk(PEMILIK);
    expect(await tutup(p.id)).toMatchObject({ ok: true, data: { pesanan_pembelian: { status: "ditutup" } } });
  });

  it("the admin with admin_penuh off, a kasir: PERAN_TIDAK_BOLEH; the other store's PO: PO_TIDAK_DITEMUKAN", async () => {
    const p = await poOk(ADMIN);
    await aturAdminPenuh(k, CV, false, t());
    try {
      expect(await batal(p.id, ADMIN)).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "admin_penuh" } });
      expect(await tutup(p.id, ADMIN)).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "admin_penuh" } });
    } finally {
      await aturAdminPenuh(k, CV, true, t());
    }
    expect(await batal(p.id, KASIR)).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    expect(await tutup(p.id, SENIOR)).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    expect(await batal(p.id, PEMILIK, "Salah toko", TOKO2)).toMatchObject({ ok: false, kode: "PO_TIDAK_DITEMUKAN" });
    expect(await tutup(p.id, PEMILIK, "Salah toko", TOKO2)).toMatchObject({ ok: false, kode: "PO_TIDAK_DITEMUKAN" });
    expect(await status(p.id)).toBe("menunggu");
  });

  it("_status_po of an unknown id is NULL", async () => {
    expect(await status(SUP.pkp)).toBeNull();
  });
});

describe("replay (the envelope)", () => {
  it("simpan_po again under the same key answers the same, ulangan true, writes nothing (no second number); another payload: KUNCI_SUDAH_DIPAKAI", async () => {
    const o = { ...t(), kunci: kunciBaru() };
    const a = await simpan(ADMIN, muatanPo(), CV, o);
    expect(a.ok, JSON.stringify(a)).toBe(true);
    const n0 = await jejak();
    const b = await simpan(ADMIN, muatanPo(), CV, o);
    expect(b).toEqual({ ...a, ulangan: true });
    expect(await jejak()).toEqual(n0);
    expect((await simpan(ADMIN, muatanPo([TRIP("11")]), CV, o)).kode).toBe("KUNCI_SUDAH_DIPAKAI");
    expect(await jejak()).toEqual(n0);
  });

  it("putuskan_po, batalkan_po and tutup_po again under the same key answer the same and write nothing", async () => {
    const p = await poOk(ADMIN);
    const q = await poOk(PEMILIK);
    const r = await poOk(ADMIN);
    for (const [nama, m] of [["putuskan_po", { versi: 1, po_id: p.id, keputusan: "disetujui" }],
      ["tutup_po", { versi: 1, po_id: q.id, alasan: "Cukup" }], ["batalkan_po", { versi: 1, po_id: r.id, alasan: "Batal" }]] as const) {
      const o = { ...t(), kunci: kunciBaru() };
      const a = await aksi(k, PEMILIK, CV, nama, m, o);
      expect(a.ok, JSON.stringify(a)).toBe(true);
      const n0 = await jejak();
      expect(await aksi(k, PEMILIK, CV, nama, m, o)).toEqual({ ...a, ulangan: true });
      expect(await jejak()).toEqual(n0);
    }
  });
});

describe("packages/kontrak", () => {
  it("every accepted PO payload parses with its zod schema", async () => {
    const r = await k.query("SELECT aksi, muatan FROM permintaan_aksi WHERE hasil = 'ok' AND aksi = ANY ($1)",
      [["simpan_po", "putuskan_po", "batalkan_po", "tutup_po"]]);
    expect(new Set(r.rows.map((x) => x.aksi))).toEqual(new Set(["simpan_po", "putuskan_po", "batalkan_po", "tutup_po"]));
    const salah = r.rows.filter((x) => !MUATAN[x.aksi as keyof typeof MUATAN]!.safeParse(x.muatan).success);
    expect(salah).toEqual([]);
  });
  it("zod refuses what the database refuses as MUATAN_TIDAK_VALID or ALASAN_WAJIB", () => {
    expect(MUATAN.simpan_po!.safeParse(muatanPo([TRIP("1.0001")])).success).toBe(false);
    expect(MUATAN.simpan_po!.safeParse(muatanPo([])).success).toBe(false);
    expect(MUATAN.simpan_po!.safeParse(muatanPo([TRIP()], { harga_termasuk_ppn: "ya" })).success).toBe(false);
    expect(MUATAN.putuskan_po!.safeParse({ versi: 1, po_id: CV, keputusan: "ya" }).success).toBe(false);
    expect(MUATAN.batalkan_po!.safeParse({ versi: 1, po_id: CV, alasan: "  " }).success).toBe(false);
    expect(MUATAN.tutup_po!.safeParse({ versi: 1, po_id: CV }).success).toBe(false);
  });
});
