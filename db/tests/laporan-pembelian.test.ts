// Laporan pembelian and input PPN (spec 8.4, phase R3 of docs/PLAN.md): the five views of schema.gql
// (VLaporanPembelian, VLaporanPembelianBaris, VLaporanOngkir, VKeputusanPpn, VPpnMasukan; their SQL read from the file)
// on hand-worked documents: purchases from a PKP supplier (faktur received, waiting, written off by a decision) and
// from a non-PKP one, a freight bill split by quantity with its rounding, a second freight bill reversed, a Koreksi of
// a purchase, a decision undone; on TOKO2 an invoice before its PKP date with the faktur after (PKP_TANGGAL_BEDA, then
// credited by a decision) and a snapshot that differs from a settings row added later; a past period unchanged after
// the later events; and the two stores apart. Every name and figure here is invented.
//
// Purchase PPN (3.7, CV pkp, 12% on DPP 11/12): prices typed excluding PPN, a line of HJ has DPP = bb(HJ·11, 12) and
// PPN = bb(DPP·1200, 10000):
//   HJ 1,000,000 -> DPP 916,667, PPN 110,000 (total 1,110,000);  HJ 500,000 -> DPP 458,333, PPN 55,000 (555,000);
//   HJ 200,000   -> DPP 183,333, PPN 22,000  (222,000);           HJ 100,000 -> DPP 91,667,  PPN 11,000 (111,000).
// Typed including PPN (TOKO2): T = 2,220,000 -> HJ = bb(T·120000, 133200) = 2,000,000, DPP 1,833,333, PPN 220,000.
// A non-PKP supplier's line has no PPN and DPP 0.
import { readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type DbUji, PERAN_PENULIS_UJI } from "./hitung-bantu.ts";
import { BRG, CV, PEMILIK, SJ, TOKO2, W0, aksi, aksiOk, isiUji } from "./isi-uji.ts";
import { SUP, barangBaru, beli, muatanBeli, nomorBaru, setuju, siapkanBeli } from "./beli-bantu.ts";
import { pada } from "./opname-bantu.ts";

let db: DbUji;
let k: pg.Client;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
const JAN = "2027-01-05", JAN2 = "2027-01-20", FEB = "2027-02-03";
let HARI = "";
/** A, B: CV items bought here; no stock of their own before. */
let A = { id: "", sj: "" };
let B = { id: "", sj: "" };
const P: Record<string, J> = {};
const O: Record<string, J> = {};

const SKEMA = readFileSync(new URL("../../dataconnect/schema/schema.gql", import.meta.url), "utf8");
const sqlView = (nama: string) => new RegExp(`type ${nama} @view\\(sql: """([\\s\\S]*?)"""\\)`).exec(SKEMA)![1]!;
const TEKS = ["qty", "qty_dasar", "qty_sisa", "isi", "bobot", "nomor_nota", "nomor_faktur", "nomor_tagihan", "nomor", "supplier_npwp"];
/** The rows of a view with every date as text and every bigint as a number. */
async function view(nama: string, where = "true", args: unknown[] = []): Promise<J[]> {
  const r = await k.query(`SELECT * FROM (${sqlView(nama)}) v WHERE ${where}`, args);
  return r.rows.map((x) => Object.fromEntries(Object.entries(x).map(([a, b]) => [a,
    b instanceof Date ? b.toISOString() : typeof b === "string" && /^-?\d+$/.test(b) && !TEKS.includes(a) ? Number(b) : b])));
}
const pilih = (x: J, kunci: readonly string[]) => Object.fromEntries(kunci.map((a) => [a, x[a]]));
const tgl = async (sql: string) => (await k.query(`SELECT (${sql})::text AS t`)).rows[0].t as string;
/** Dates come back from pg as Date objects at local midnight; read them as text in SQL instead. */
const TANGGAL = ["tanggal", "tanggal_nota", "tanggal_terima", "jatuh_tempo", "tanggal_faktur", "keputusan_ppn_tanggal", "tanggal_tagihan"];
async function baris(nama: string, where = "true", args: unknown[] = []): Promise<J[]> {
  const kol = (await k.query(`SELECT * FROM (${sqlView(nama)}) v LIMIT 0`)).fields.map((f) => f.name);
  const pilihan = kol.map((c) => (TANGGAL.includes(c) ? `v.${c}::text AS ${c}` : `v.${c}`)).join(", ");
  const r = await k.query(`SELECT ${pilihan} FROM (${sqlView(nama)}) v WHERE ${where}`, args);
  return r.rows.map((x) => Object.fromEntries(Object.entries(x).map(([a, b]) =>
    [a, typeof b === "string" && /^-?\d+$/.test(b) && !TEKS.includes(a) ? Number(b) : b])));
}
const umur = (t: string) => Math.round((Date.parse(HARI) - Date.parse(t)) / 86_400_000);

const UANG = ["harga_jual", "dpp_nilai_lain", "ppn", "pembulatan_pajak", "total", "dasar_biaya"] as const;
/** Σ per posting day of VLaporanPembelian's money columns, for "a past period never changes". */
const perHari = async (toko: string) => (await k.query(`SELECT tanggal::text AS t, ${UANG.map((c) => `sum(${c})::bigint AS ${c}`).join(", ")}
  FROM (${sqlView("VLaporanPembelian")}) v WHERE toko_id = $1 GROUP BY tanggal ORDER BY tanggal`, [toko])).rows;

beforeAll(async () => {
  db = await isiUji("laporan_pembelian");
  k = db.klien;
  await siapkanBeli(k);
  HARI = await tgl("tanggal_wib(now())");
  A = await barangBaru(k, CV, { harga: 150000 });
  B = await barangBaru(k, CV, { harga: 150000 });
  // a CV settings row from 2026-06-01 (pkp true), so an invoice of August 2026 is creditable and its faktur has been
  // awaited for more than 60 days whatever day the test runs
  await aksiOk(k, PEMILIK, CV, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2026-06-01", pkp: true }, { waktu: "2026-06-01T03:00:00.000Z" });
  // TOKO2 becomes PKP on 2027-03-01
  await aksiOk(k, PEMILIK, TOKO2, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2027-03-01", pkp: true }, { waktu: W0 });
});
afterAll(async () => {
  await db?.tutup();
});

const ok = (j: J) => {
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return j.data;
};

describe("January: the documents on their own day", () => {
  it("P1 (PKP, 10 × 100,000 excl. PPN): HJ 1,000,000 + PPN 110,000 = 1,110,000, cost basis 1,000,000, due 3 Feb", async () => {
    P.p1 = ok(await beli(k, PEMILIK, CV, muatanBeli(SUP.pkp, A.id, A.sj, "10", 100000, { tanggal_nota: "2027-01-04" }), pada("10:00", JAN))).pembelian;
    expect(pilih((await baris("VLaporanPembelian", "pembelian_id = $1", [P.p1.id]))[0]!, ["jenis", "status", "tanggal_nota", "tanggal_terima",
      "tanggal", "cara_bayar", "jatuh_tempo", ...UANG, "ongkir", "pembulatan_nilai", "ppn_dapat_dikreditkan", "faktur_diterima", "sisa_utang",
      "kredit_efektif", "status_ppn_masukan"])).toEqual({ jenis: "pembelian", status: "aktif", tanggal_nota: "2027-01-04",
      tanggal_terima: JAN, tanggal: JAN, cara_bayar: "tempo", jatuh_tempo: "2027-02-03", harga_jual: 1000000, dpp_nilai_lain: 916667,
      ppn: 110000, pembulatan_pajak: 0, total: 1110000, dasar_biaya: 1000000, ongkir: 0, pembulatan_nilai: 0, ppn_dapat_dikreditkan: true,
      faktur_diterima: false, sisa_utang: 1110000, kredit_efektif: true, status_ppn_masukan: "menunggu_faktur" });
  });

  it("P2 (PKP, 5 × 100,000): 555,000; P3 (non-PKP, 4 × 25,000): 100,000, no PPN or DPP, status biaya; P4 (PKP, 2 × 100,000): 222,000", async () => {
    P.p2 = ok(await beli(k, PEMILIK, CV, muatanBeli(SUP.pkp, B.id, B.sj, "5", 100000), pada("10:10", JAN))).pembelian;
    P.p3 = ok(await beli(k, PEMILIK, CV, muatanBeli(SUP.non, A.id, A.sj, "4", 25000), pada("10:20", JAN))).pembelian;
    P.p4 = ok(await beli(k, PEMILIK, CV, muatanBeli(SUP.pkp, B.id, B.sj, "2", 100000), pada("10:30", JAN))).pembelian;
    const r = await baris("VLaporanPembelian", "pembelian_id = ANY($1)", [[P.p2.id, P.p3.id, P.p4.id]]);
    expect(r.map((y) => pilih(y, ["nomor_nota", ...UANG, "ppn_dapat_dikreditkan", "status_ppn_masukan", "jatuh_tempo"]))
      .sort((a, b) => a.nomor_nota.localeCompare(b.nomor_nota))).toEqual([
      { nomor_nota: P.p2.nomor_nota, harga_jual: 500000, dpp_nilai_lain: 458333, ppn: 55000, pembulatan_pajak: 0, total: 555000,
        dasar_biaya: 500000, ppn_dapat_dikreditkan: true, status_ppn_masukan: "menunggu_faktur", jatuh_tempo: "2027-02-04" },
      { nomor_nota: P.p3.nomor_nota, harga_jual: 100000, dpp_nilai_lain: 0, ppn: 0, pembulatan_pajak: 0, total: 100000,
        dasar_biaya: 100000, ppn_dapat_dikreditkan: false, status_ppn_masukan: "tanpa_ppn", jatuh_tempo: "2027-01-19" },
      { nomor_nota: P.p4.nomor_nota, harga_jual: 200000, dpp_nilai_lain: 183333, ppn: 22000, pembulatan_pajak: 0, total: 222000,
        dasar_biaya: 200000, ppn_dapat_dikreditkan: true, status_ppn_masukan: "menunggu_faktur", jatuh_tempo: "2027-02-04" }]);
  });

  it("P6, an August 2026 invoice (1 × 100,000 → 111,000) still without its faktur: menunggu_faktur > 60 days, perlu_keputusan", async () => {
    P.p6 = ok(await beli(k, PEMILIK, CV, muatanBeli(SUP.pkp, A.id, A.sj, "1", 100000, { tanggal_nota: "2026-08-03", tanggal_terima: "2026-08-03" }),
      pada("10:40", JAN))).pembelian;
    const [y] = await baris("VLaporanPembelian", "pembelian_id = $1", [P.p6.id]);
    expect(pilih(y!, ["total", "ppn", "status_ppn_masukan", "umur_hari", "beda_pkp", "perlu_keputusan"])).toEqual({ total: 111000, ppn: 11000,
      status_ppn_masukan: "menunggu_faktur", umur_hari: umur("2026-08-03"), beda_pkp: false, perlu_keputusan: true });
    expect(umur("2026-08-03")).toBeGreaterThan(60);
    // P2 waits from 5 January: flagged only once more than 60 days have passed (today is read, not fixed)
    const [p2] = await baris("VLaporanPembelian", "pembelian_id = $1", [P.p2.id]);
    expect([p2!.umur_hari, p2!.perlu_keputusan]).toEqual([umur(JAN), umur(JAN) > 60]);
  });

  it("freight O1 70,000 by quantity over P1 (10) and P2 (5): shares 46,667 / 23,333, 4,667 per unit, rounding −3 / −2", async () => {
    const n1 = nomorBaru("EKS");
    O.o1 = ok(await aksiOk(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: SUP.eks, nomor_tagihan: n1,
      tanggal_tagihan: JAN, jumlah: 70000, ppn_tertera: 0, metode: "qty", cara_bayar: "tempo", jatuh_tempo: JAN2,
      baris_pembelian_id: [P.p1.baris[0].id, P.p2.baris[0].id] }, pada("11:00", JAN))).pembagian_ongkir;
    O.o1.nomor_tagihan = n1;
    const r = await baris("VLaporanOngkir", "pembagian_ongkir_id = $1", [O.o1.id]);
    expect(r.map((y) => pilih(y, ["baris_ke", "jenis", "status", "jumlah", "nilai_dibagi", "pembulatan_nilai", "sisa_utang", "status_ppn_masukan",
      "pembelian_id", "qty_dasar", "bobot", "bagian", "ongkir_satuan", "pembulatan_nilai_baris"])).sort((a, b) => a.baris_ke - b.baris_ke))
      .toEqual([P.p1.id, P.p2.id].sort().map((id, i) => ({ baris_ke: i + 1, jenis: "ongkir", status: "aktif", jumlah: 70000, nilai_dibagi: 70000,
        pembulatan_nilai: -5, sisa_utang: 70000, status_ppn_masukan: "tanpa_ppn", pembelian_id: id,
        ...(id === P.p1.id ? { qty_dasar: "10.000", bobot: "10.00000000", bagian: 46667, ongkir_satuan: 4667, pembulatan_nilai_baris: -3 }
          : { qty_dasar: "5.000", bobot: "5.00000000", bagian: 23333, ongkir_satuan: 4667, pembulatan_nilai_baris: -2 }) })));
    // the bill's totals from its baris_ke 1 row; its lines' shares sum to nilai_dibagi
    expect(r.reduce((a, y) => a + y.bagian, 0)).toBe(70000);
  });

  it("freight O2 10,000 on P3's 4 units: 2,500 per unit; the lines: modal = biaya_satuan + ongkir_satuan = the layer's cost now", async () => {
    const n2 = nomorBaru("EKS");
    O.o2 = ok(await aksiOk(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: SUP.eks, nomor_tagihan: n2,
      tanggal_tagihan: JAN, jumlah: 10000, ppn_tertera: 0, metode: "qty", cara_bayar: "tempo", jatuh_tempo: JAN2,
      baris_pembelian_id: [P.p3.baris[0].id] }, pada("11:10", JAN))).pembagian_ongkir;
    O.o2.nomor_tagihan = n2;
    const r = await baris("VLaporanPembelianBaris", "pembelian_id = ANY($1)", [[P.p1.id, P.p2.id, P.p3.id]]);
    expect(r.map((y) => pilih(y, ["nomor_nota", "qty", "satuan", "qty_dasar", "harga_satuan", "harga_jual", "ppn", "biaya_satuan", "ongkir_satuan",
      "modal", "ongkir", "qty_sisa"])).sort((a, b) => a.nomor_nota.localeCompare(b.nomor_nota))).toEqual([
      { nomor_nota: P.p1.nomor_nota, qty: "10.000", satuan: "lembar", qty_dasar: "10.000", harga_satuan: 100000, harga_jual: 1000000, ppn: 110000,
        biaya_satuan: 100000, ongkir_satuan: 4667, modal: 104667, ongkir: 46667, qty_sisa: "10.000" },
      { nomor_nota: P.p2.nomor_nota, qty: "5.000", satuan: "lembar", qty_dasar: "5.000", harga_satuan: 100000, harga_jual: 500000, ppn: 55000,
        biaya_satuan: 100000, ongkir_satuan: 4667, modal: 104667, ongkir: 23333, qty_sisa: "5.000" },
      { nomor_nota: P.p3.nomor_nota, qty: "4.000", satuan: "lembar", qty_dasar: "4.000", harga_satuan: 25000, harga_jual: 100000, ppn: 0,
        biaya_satuan: 25000, ongkir_satuan: 2500, modal: 27500, ongkir: 10000, qty_sisa: "4.000" }]);
    for (const y of r) {
      const l = (await k.query("SELECT biaya_satuan + biaya_tambahan AS c FROM lapisan_stok WHERE id = $1", [y.lapisan_stok_id])).rows[0];
      expect([y.nomor_nota, y.modal]).toEqual([y.nomor_nota, Number(l.c)]);
    }
    expect((await baris("VLaporanPembelian", "pembelian_id = ANY($1)", [[P.p1.id, P.p2.id, P.p3.id]])).map((y) => y.ongkir).sort((a, b) => a - b))
      .toEqual([10000, 23333, 46667]);
  });

  it("20 January: P1's faktur received (dikreditkan); P4's PPN written off by a decision (dibebankan, a cost of 22,000 that day)", async () => {
    ok(await aksiOk(k, PEMILIK, CV, "catat_faktur_masukan", { versi: 1, pembelian_id: P.p1.id, jenis: "diterima", nomor_faktur: "0100002700000011",
      tanggal_faktur: "2027-01-04", dpp: 916667, ppn: 110000 }, pada("09:00", JAN2)));
    P.k4 = ok(await aksiOk(k, PEMILIK, CV, "putuskan_ppn_masukan", { versi: 1, pembelian_id: P.p4.id, jenis: "dibebankan",
      alasan: "Faktur tidak pernah diterima" }, pada("09:10", JAN2))).keputusan_ppn_masukan;
    const r = await baris("VLaporanPembelian", "pembelian_id = ANY($1)", [[P.p1.id, P.p4.id]]);
    const kol = ["faktur_diterima", "nomor_faktur", "tanggal_faktur", "faktur_dapat_dikreditkan", "kredit_efektif", "status_ppn_masukan",
      "keputusan_ppn", "keputusan_ppn_jumlah", "keputusan_ppn_tanggal", "keputusan_ppn_alasan", "umur_hari", "perlu_keputusan"];
    expect(pilih(r.find((y) => y.pembelian_id === P.p1.id)!, kol)).toEqual({ faktur_diterima: true, nomor_faktur: "0100002700000011",
      tanggal_faktur: "2027-01-04", faktur_dapat_dikreditkan: true, kredit_efektif: true, status_ppn_masukan: "dikreditkan", keputusan_ppn: null,
      keputusan_ppn_jumlah: null, keputusan_ppn_tanggal: null, keputusan_ppn_alasan: null, umur_hari: null, perlu_keputusan: false });
    expect(pilih(r.find((y) => y.pembelian_id === P.p4.id)!, kol)).toEqual({ faktur_diterima: false, nomor_faktur: null, tanggal_faktur: null,
      faktur_dapat_dikreditkan: false, kredit_efektif: false, status_ppn_masukan: "dibebankan", keputusan_ppn: "dibebankan",
      keputusan_ppn_jumlah: 22000, keputusan_ppn_tanggal: JAN2, keputusan_ppn_alasan: "Faktur tidak pernah diterima", umur_hari: null,
      perlu_keputusan: false });
    expect((await baris("VKeputusanPpn", "toko_id = $1", [CV])).map((y) => pilih(y, ["tanggal", "jenis", "jenis_dokumen", "dokumen_id", "nomor",
      "jumlah", "biaya"]))).toEqual([{ tanggal: JAN2, jenis: "dibebankan", jenis_dokumen: "pembelian", dokumen_id: P.p4.id, nomor: P.p4.nomor_nota,
      jumlah: 22000, biaya: 22000 }]);
  });

  it("5 January in total: 1,110,000 + 555,000 + 100,000 + 222,000 + 111,000 = 2,098,000; freight 80,000 over the lines", async () => {
    const [h] = (await perHari(CV)).filter((y) => y.t === JAN);
    expect(Object.fromEntries(UANG.map((c) => [c, Number(h![c])]))).toEqual({ harga_jual: 1900000, dpp_nilai_lain: 1650000, ppn: 198000,
      pembulatan_pajak: 0, total: 2098000, dasar_biaya: 1900000 });
    expect((await baris("VLaporanOngkir", "toko_id = $1 AND tanggal = $2", [CV, JAN])).reduce((a, y) => a + y.bagian, 0)).toBe(80000);
  });
});

describe("later events: a past period never changes", () => {
  let jan: J[] = [];
  let janOngkir = 0;
  beforeAll(async () => {
    jan = (await perHari(CV)).filter((y) => y.t <= JAN2);
    janOngkir = (await baris("VLaporanOngkir", "toko_id = $1 AND tanggal <= $2", [CV, JAN2])).reduce((a, y) => a + y.bagian, 0);
  });

  it("3 February: O2 reversed (its line mirrored −10,000 that day; P3's active freight 0), then P3 corrected 4 -> 5 units", async () => {
    const so = await setuju(k, PEMILIK, CV, "batalkan_pembagian_ongkir", {}, O.o2.id, pada("09:00", FEB));
    ok(await aksiOk(k, PEMILIK, CV, "batalkan_pembagian_ongkir", { versi: 1, pembagian_ongkir_id: O.o2.id, alasan: "Tagihan salah",
      persetujuan_id: so }, pada("09:00", FEB)));
    const r = await baris("VLaporanOngkir", "toko_id = $1 AND (pembagian_ongkir_id = $2 OR membalik_pembagian_id = $2)", [CV, O.o2.id]);
    expect(r.map((y) => pilih(y, ["tanggal", "jenis", "status", "jumlah", "nilai_dibagi", "sisa_utang", "status_ppn_masukan", "perlu_keputusan",
      "pembelian_id", "qty_dasar", "bagian", "ongkir_satuan", "pembulatan_nilai_baris"])).sort((a, b) => a.tanggal.localeCompare(b.tanggal))).toEqual([
      { tanggal: JAN, jenis: "ongkir", status: "dibalik", jumlah: 10000, nilai_dibagi: 10000, sisa_utang: 0, status_ppn_masukan: "dibalik",
        perlu_keputusan: false, pembelian_id: P.p3.id, qty_dasar: "4.000", bagian: 10000, ongkir_satuan: 2500, pembulatan_nilai_baris: 0 },
      { tanggal: FEB, jenis: "pembalikan", status: "dibalik", jumlah: -10000, nilai_dibagi: -10000, sisa_utang: null, status_ppn_masukan: "dibalik",
        perlu_keputusan: false, pembelian_id: P.p3.id, qty_dasar: "4.000", bagian: -10000, ongkir_satuan: -2500, pembulatan_nilai_baris: 0 }]);
    // the Koreksi (non-PKP: no PPN): 5 × 25,000 = 125,000
    const pengganti = { ...muatanBeli(SUP.non, A.id, A.sj, "5", 25000, { nomor_nota: P.p3.nomor_nota }), total_tampil: 125000 } as J;
    delete pengganti.versi;
    const sk = await setuju(k, PEMILIK, CV, "koreksi_pembelian", { pengganti }, P.p3.id, pada("09:30", FEB));
    const j = ok(await aksiOk(k, PEMILIK, CV, "koreksi_pembelian", { versi: 1, pembelian_id: P.p3.id, alasan: "Qty salah", persetujuan_id: sk,
      pengganti }, pada("09:30", FEB)));
    P.p3b = j.pembelian;
    const v = await baris("VLaporanPembelian", "nomor_nota = $1", [P.p3.nomor_nota]);
    expect(v.map((y) => pilih(y, ["tanggal", "jenis", "status", "harga_jual", "total", "dasar_biaya", "ongkir", "sisa_utang", "status_ppn_masukan",
      "membalik_pembelian_id", "mengganti_pembelian_id"])).sort((a, b) => `${a.tanggal}${a.jenis}`.localeCompare(`${b.tanggal}${b.jenis}`))).toEqual([
      { tanggal: JAN, jenis: "pembelian", status: "dibalik", harga_jual: 100000, total: 100000, dasar_biaya: 100000, ongkir: 0, sisa_utang: 0,
        status_ppn_masukan: "dibalik", membalik_pembelian_id: null, mengganti_pembelian_id: null },
      { tanggal: FEB, jenis: "pembalikan", status: "dibalik", harga_jual: -100000, total: -100000, dasar_biaya: -100000, ongkir: 0, sisa_utang: null,
        status_ppn_masukan: "dibalik", membalik_pembelian_id: P.p3.id, mengganti_pembelian_id: null },
      { tanggal: FEB, jenis: "pembelian", status: "pengganti", harga_jual: 125000, total: 125000, dasar_biaya: 125000, ongkir: 0, sisa_utang: 125000,
        status_ppn_masukan: "tanpa_ppn", membalik_pembelian_id: null, mengganti_pembelian_id: P.p3.id }]);
    // the old line: status dibalik, its freight gone (O2 reversed), its layer emptied by the reversal
    expect((await baris("VLaporanPembelianBaris", "pembelian_id = $1", [P.p3.id])).map((y) => pilih(y, ["status", "ongkir_satuan", "modal",
      "ongkir", "qty_sisa"]))).toEqual([{ status: "dibalik", ongkir_satuan: 0, modal: 25000, ongkir: 0, qty_sisa: "0.000" }]);
  });

  it("3 February: P4's decision undone (a cost of −22,000 that day); P4 waits for its faktur again", async () => {
    ok(await aksiOk(k, PEMILIK, CV, "putuskan_ppn_masukan", { versi: 1, pembelian_id: P.p4.id, jenis: "pembalikan", keputusan_id: P.k4.id,
      alasan: "Faktur ternyata ada" }, pada("10:00", FEB)));
    expect((await baris("VKeputusanPpn", "toko_id = $1", [CV])).map((y) => [y.tanggal, y.jenis, y.jumlah, y.biaya])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])))).toEqual([[JAN2, "dibebankan", 22000, 22000], [FEB, "pembalikan", 22000, -22000]]);
    const [y] = await baris("VLaporanPembelian", "pembelian_id = $1", [P.p4.id]);
    expect(pilih(y!, ["status_ppn_masukan", "keputusan_ppn", "kredit_efektif", "umur_hari"])).toEqual({ status_ppn_masukan: "menunggu_faktur",
      keputusan_ppn: null, kredit_efektif: true, umur_hari: umur(JAN) });
  });

  it("3 February in total: −100,000 + 125,000 = 25,000; freight −10,000; January as it was before", async () => {
    const h = await perHari(CV);
    expect(h.filter((y) => y.t === FEB).map((y) => [Number(y.harga_jual), Number(y.total), Number(y.dasar_biaya)])).toEqual([[25000, 25000, 25000]]);
    expect(h.filter((y) => y.t <= JAN2)).toEqual(jan);
    expect((await baris("VLaporanOngkir", "toko_id = $1 AND tanggal <= $2", [CV, JAN2])).reduce((a, y) => a + y.bagian, 0)).toBe(janOngkir);
    expect((await baris("VLaporanOngkir", "toko_id = $1 AND tanggal = $2", [CV, FEB])).reduce((a, y) => a + y.bagian, 0)).toBe(-10000);
  });
});

describe("TOKO2: PKP dates and decisions", () => {
  it("an invoice of 27 Feb (before TOKO2's PKP date, PPN in cost), its faktur dated 2 March: PKP_TANGGAL_BEDA, perlu_keputusan", async () => {
    P.t1 = ok(await beli(k, PEMILIK, TOKO2, muatanBeli(SUP.pkp, BRG.cat, SJ.cat_kaleng, "10", 222000, { harga_termasuk_ppn: true,
      tanggal_nota: "2027-02-27", tanggal_terima: "2027-03-02" }), pada("10:00", "2027-03-05"))).pembelian;
    ok(await aksiOk(k, PEMILIK, TOKO2, "catat_faktur_masukan", { versi: 1, pembelian_id: P.t1.id, jenis: "diterima", nomor_faktur: "0100002700000021",
      tanggal_faktur: "2027-03-02", dpp: 1833333, ppn: 220000 }, pada("10:10", "2027-03-05")));
    const kol = ["harga_jual", "dpp_nilai_lain", "ppn", "total", "dasar_biaya", "ppn_dapat_dikreditkan", "faktur_diterima",
      "faktur_dapat_dikreditkan", "kredit_efektif", "status_ppn_masukan", "beda_pkp", "perlu_keputusan"];
    expect(pilih((await baris("VLaporanPembelian", "pembelian_id = $1", [P.t1.id]))[0]!, kol)).toEqual({ harga_jual: 2000000,
      dpp_nilai_lain: 1833333, ppn: 220000, total: 2220000, dasar_biaya: 2220000, ppn_dapat_dikreditkan: false, faktur_diterima: true,
      faktur_dapat_dikreditkan: false, kredit_efektif: false, status_ppn_masukan: "biaya", beda_pkp: true, perlu_keputusan: true });
    // the owner credits it on 6 March: no longer perlu_keputusan, a cost row of −220,000 ("dikreditkan kemudian") that day
    ok(await aksiOk(k, PEMILIK, TOKO2, "putuskan_ppn_masukan", { versi: 1, pembelian_id: P.t1.id, jenis: "dikreditkan", alasan: "Konsultan setuju" },
      pada("09:00", "2027-03-06")));
    expect(pilih((await baris("VLaporanPembelian", "pembelian_id = $1", [P.t1.id]))[0]!, kol)).toMatchObject({ kredit_efektif: true,
      status_ppn_masukan: "dikreditkan", beda_pkp: true, perlu_keputusan: false });
    expect((await baris("VKeputusanPpn", "toko_id = $1", [TOKO2])).map((y) => [y.tanggal, y.jenis, y.jumlah, y.biaya]))
      .toEqual([["2027-03-06", "dikreditkan", 220000, -220000]]);
  });

  it("a snapshot that differs from a settings row added later (as a back-dated row would): perlu_keputusan, not for a document without PPN", async () => {
    P.t3 = ok(await beli(k, PEMILIK, TOKO2, muatanBeli(SUP.non, BRG.cat, SJ.cat_kaleng, "1", 50000, { tanggal_nota: "2027-02-10",
      tanggal_terima: "2027-02-10" }), pada("10:05", "2027-02-10"))).pembelian;
    P.t2 = ok(await beli(k, PEMILIK, TOKO2, muatanBeli(SUP.pkp, BRG.cat, SJ.cat_kaleng, "1", 111000, { harga_termasuk_ppn: true,
      tanggal_nota: "2027-02-10", tanggal_terima: "2027-02-10" }), pada("10:00", "2027-02-10"))).pembelian;
    const kol = ["ppn", "ppn_dapat_dikreditkan", "status_ppn_masukan", "beda_pkp", "perlu_keputusan"];
    expect(pilih((await baris("VLaporanPembelian", "pembelian_id = $1", [P.t2.id]))[0]!, kol)).toEqual({ ppn: 11000, ppn_dapat_dikreditkan: false,
      status_ppn_masukan: "biaya", beda_pkp: false, perlu_keputusan: false });
    // a row pkp true from 8 Feb, written on 8 Feb's clock: the row in force on the invoice date is now PKP
    await aksiOk(k, PEMILIK, TOKO2, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2027-02-08", pkp: true }, pada("08:00", "2027-02-08"));
    expect(pilih((await baris("VLaporanPembelian", "pembelian_id = $1", [P.t2.id]))[0]!, kol)).toEqual({ ppn: 11000, ppn_dapat_dikreditkan: false,
      status_ppn_masukan: "biaya", beda_pkp: true, perlu_keputusan: true });
    // T3, from a non-PKP supplier, has no PPN: nothing to decide, whatever the settings say (review of R3)
    expect(pilih((await baris("VLaporanPembelian", "pembelian_id = $1", [P.t3.id]))[0]!, kol)).toEqual({ ppn: 0, ppn_dapat_dikreditkan: false,
      status_ppn_masukan: "tanpa_ppn", beda_pkp: false, perlu_keputusan: false });
    // T1 has its decision: not listed again
    expect((await baris("VLaporanPembelian", "pembelian_id = $1", [P.t1.id]))[0]!.perlu_keputusan).toBe(false);
  });
});

describe("VPpnMasukan (pajak): the faktur list without cost", () => {
  it("one row per purchase and freight bill, with the faktur as typed and the same PPN state as the report views", async () => {
    const r = await baris("VPpnMasukan", "toko_id = $1", [CV]);
    const kol = ["jenis_dokumen", "nomor_nota", "tanggal_nota", "nomor_faktur", "tanggal_faktur", "dpp_faktur", "ppn_faktur", "ppn_dihitung",
      "faktur_diterima", "status_ppn_masukan", "keputusan_ppn"];
    const urut = (x: J[]) => x.sort((a, b) => `${a.jenis_dokumen}${a.nomor_nota}${a.status_ppn_masukan}`.localeCompare(`${b.jenis_dokumen}${b.nomor_nota}${b.status_ppn_masukan}`));
    const kosong = { nomor_faktur: null, tanggal_faktur: null, dpp_faktur: null, ppn_faktur: null, faktur_diterima: false, keputusan_ppn: null };
    expect(urut(r.map((y) => pilih(y, kol)))).toEqual(urut([
      { jenis_dokumen: "ongkir", nomor_nota: O.o1.nomor_tagihan, tanggal_nota: JAN, ppn_dihitung: 0, status_ppn_masukan: "tanpa_ppn", ...kosong },
      { jenis_dokumen: "ongkir", nomor_nota: O.o2.nomor_tagihan, tanggal_nota: JAN, ppn_dihitung: 0, status_ppn_masukan: "dibalik", ...kosong },
      { jenis_dokumen: "pembelian", nomor_nota: P.p1.nomor_nota, tanggal_nota: "2027-01-04", nomor_faktur: "0100002700000011",
        tanggal_faktur: "2027-01-04", dpp_faktur: 916667, ppn_faktur: 110000, ppn_dihitung: 110000, faktur_diterima: true,
        status_ppn_masukan: "dikreditkan", keputusan_ppn: null },
      { jenis_dokumen: "pembelian", nomor_nota: P.p2.nomor_nota, tanggal_nota: JAN, ppn_dihitung: 55000, status_ppn_masukan: "menunggu_faktur", ...kosong },
      { jenis_dokumen: "pembelian", nomor_nota: P.p3.nomor_nota, tanggal_nota: JAN, ppn_dihitung: 0, status_ppn_masukan: "dibalik", ...kosong },
      { jenis_dokumen: "pembelian", nomor_nota: P.p3.nomor_nota, tanggal_nota: JAN, ppn_dihitung: 0, status_ppn_masukan: "tanpa_ppn", ...kosong },
      { jenis_dokumen: "pembelian", nomor_nota: P.p4.nomor_nota, tanggal_nota: JAN, ppn_dihitung: 22000, status_ppn_masukan: "menunggu_faktur", ...kosong },
      { jenis_dokumen: "pembelian", nomor_nota: P.p6.nomor_nota, tanggal_nota: "2026-08-03", ppn_dihitung: 11000, status_ppn_masukan: "menunggu_faktur",
        ...kosong }]));
    expect(r.find((y) => y.dokumen_id === P.p1.id)!.supplier_npwp).toBe("0123456789012345");
    // no cost, freight share, modal or stock value in it (8.4, review R-F12)
    expect(Object.keys(r[0]!).filter((a) => /dasar_biaya|biaya|ongkir|modal|nilai|bagian|qty_sisa|hpp/.test(a))).toEqual([]);
    // the PPN state of each document is the one VLaporanPembelian (its 'pembelian' row) and VLaporanOngkir (baris_ke 1) show
    const lp = await baris("VLaporanPembelian", "jenis = 'pembelian'");
    const lo = await baris("VLaporanOngkir", "jenis = 'ongkir' AND baris_ke = 1");
    for (const y of await baris("VPpnMasukan")) {
      const z = y.jenis_dokumen === "pembelian" ? lp.find((x) => x.pembelian_id === y.dokumen_id) : lo.find((x) => x.pembagian_ongkir_id === y.dokumen_id);
      expect([y.dokumen_id, ...["status_ppn_masukan", "keputusan_ppn", "umur_hari", "perlu_keputusan", "faktur_diterima", "nomor_faktur"].map((c) => y[c])])
        .toEqual([y.dokumen_id, ...["status_ppn_masukan", "keputusan_ppn", "umur_hari", "perlu_keputusan", "faktur_diterima", "nomor_faktur"].map((c) => z![c])]);
    }
    expect((await baris("VPpnMasukan", "perlu_keputusan")).map((y) => y.dokumen_id).sort())
      .toEqual([P.p6.id, P.t2.id, ...(umur(JAN) > 60 ? [P.p2.id, P.p4.id] : [])].sort());
  });
});

describe("a document without PPN is never awaited or decided (review of R3)", () => {
  it("a PKP expedition's bill with ppn_tertera 0 while freight PPN is creditable: tanpa_ppn, never perlu_keputusan, also after a disagreeing settings row", async () => {
    // CV freight PPN creditable from 2026-07-01 (a row written on that day's clock)
    await aksiOk(k, PEMILIK, CV, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2026-07-01", pkp: true, ppn_ongkir_dikreditkan: true },
      { waktu: "2026-07-01T03:00:00.000Z" });
    const eks = (await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "PT Ekspedisi PKP Uji", npwp: "0987654321098765",
      pkp: true, harga_termasuk_ppn: true, ekspedisi: true } }, pada("08:00", FEB))).data.supplier.id;
    const n3 = nomorBaru("EKS");
    O.o3 = ok(await aksiOk(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: eks, nomor_tagihan: n3, tanggal_tagihan: "2026-08-10",
      jumlah: 5000, ppn_tertera: 0, metode: "qty", cara_bayar: "tempo", jatuh_tempo: "2026-09-10", baris_pembelian_id: [P.p6.baris[0].id] },
      pada("12:00", FEB))).pembagian_ongkir;
    expect(O.o3.ppn_dikreditkan).toBe(true);
    const cek = async () => {
      const [o] = await baris("VLaporanOngkir", "pembagian_ongkir_id = $1 AND baris_ke = 1", [O.o3.id]);
      const [v] = await baris("VPpnMasukan", "dokumen_id = $1", [O.o3.id]);
      return [pilih(o!, ["kredit_efektif", "status_ppn_masukan", "umur_hari", "beda_pkp", "perlu_keputusan"]),
        pilih(v!, ["status_ppn_masukan", "umur_hari", "perlu_keputusan"])];
    };
    const harap = [{ kredit_efektif: true, status_ppn_masukan: "tanpa_ppn", umur_hari: null, beda_pkp: false, perlu_keputusan: false },
      { status_ppn_masukan: "tanpa_ppn", umur_hari: null, perlu_keputusan: false }];
    expect(await cek()).toEqual(harap);
    // a row from 2026-08-05 turning freight credit off: the bill's flag now differs from the row in force, but there is no PPN
    await aksiOk(k, PEMILIK, CV, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2026-08-05", pkp: true, ppn_ongkir_dikreditkan: false },
      { waktu: "2026-08-05T03:00:00.000Z" });
    expect(await cek()).toEqual(harap);
    // and the action has nothing to decide on it
    expect((await aksi(k, PEMILIK, CV, "putuskan_ppn_masukan", { versi: 1, pembagian_ongkir_id: O.o3.id, jenis: "dibebankan", alasan: "Uji" },
      pada("12:10", FEB))).rincian).toMatchObject({ sebab: "ppn_nol" });
  });

  // review of the R3 fixes: a faktur with PPN may stand on a document typed with PPN 0 (_catat_faktur warns
  // PPN_FAKTUR_BEDA only), and putuskan_ppn_masukan then decides coalesce(the faktur's ppn, the document's)
  it("a freight bill of 50,000 with ppn_tertera 0 and a faktur of PPN 5,000: not tanpa_ppn; decided 'dikreditkan' for 5,000", async () => {
    const eks = (await k.query("SELECT id FROM supplier WHERE nama = 'PT Ekspedisi PKP Uji'")).rows[0].id as string;
    // dated 2027-01-10: the CV's settings row from 2026-12-01 (pkp, freight PPN not creditable) is in force
    O.o4 = ok(await aksiOk(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: eks, nomor_tagihan: nomorBaru("EKS"),
      tanggal_tagihan: "2027-01-10", jumlah: 50000, ppn_tertera: 0, metode: "qty", cara_bayar: "tempo", jatuh_tempo: "2027-02-10",
      baris_pembelian_id: [P.p6.baris[0].id] }, pada("12:20", FEB))).pembagian_ongkir;
    expect(O.o4.ppn_dikreditkan).toBe(false);
    const kol = ["status_ppn_masukan", "keputusan_ppn", "perlu_keputusan"];
    const cek = async () => {
      const [o] = await baris("VLaporanOngkir", "pembagian_ongkir_id = $1 AND baris_ke = 1", [O.o4.id]);
      const [v] = await baris("VPpnMasukan", "dokumen_id = $1", [O.o4.id]);
      return [pilih(o!, kol), pilih(v!, [...kol, "ppn_faktur"])];
    };
    expect(await cek()).toEqual([{ status_ppn_masukan: "tanpa_ppn", keputusan_ppn: null, perlu_keputusan: false },
      { status_ppn_masukan: "tanpa_ppn", keputusan_ppn: null, perlu_keputusan: false, ppn_faktur: null }]);
    const f = await aksiOk(k, PEMILIK, CV, "catat_faktur_masukan", { versi: 1, pembagian_ongkir_id: O.o4.id, jenis: "diterima",
      nomor_faktur: "0100002700000041", tanggal_faktur: "2027-01-10", dpp: 45000, ppn: 5000 }, pada("12:30", FEB));
    expect(f.peringatan.map((p: J) => p.kode)).toContain("PPN_FAKTUR_BEDA");
    // the faktur's 5,000 stands: not creditable on this bill, so in cost ('biaya') until decided
    expect(await cek()).toEqual([{ status_ppn_masukan: "biaya", keputusan_ppn: null, perlu_keputusan: false },
      { status_ppn_masukan: "biaya", keputusan_ppn: null, perlu_keputusan: false, ppn_faktur: 5000 }]);
    const d = ok(await aksiOk(k, PEMILIK, CV, "putuskan_ppn_masukan", { versi: 1, pembagian_ongkir_id: O.o4.id, jenis: "dikreditkan",
      alasan: "Faktur ongkir uji" }, pada("12:40", FEB))).keputusan_ppn_masukan;
    expect(d.jumlah).toBe(5000);
    expect(await cek()).toEqual([{ status_ppn_masukan: "dikreditkan", keputusan_ppn: "dikreditkan", perlu_keputusan: false },
      { status_ppn_masukan: "dikreditkan", keputusan_ppn: "dikreditkan", perlu_keputusan: false, ppn_faktur: 5000 }]);
  });

  it("the purchase twin: a PKP supplier's purchase whose PPN rounds to 0, a faktur of PPN 5,000, decided 'dibebankan' for 5,000", async () => {
    P.p9 = ok(await beli(k, PEMILIK, CV, muatanBeli(SUP.pkp, A.id, A.sj, "1", 1, { tanggal_nota: "2027-01-10", tanggal_terima: "2027-01-10" }),
      pada("12:50", FEB))).pembelian;
    expect([P.p9.ppn, P.p9.ppn_dapat_dikreditkan]).toEqual([0, true]);
    const kol = ["status_ppn_masukan", "keputusan_ppn", "beda_pkp", "perlu_keputusan"];
    const cek = async () => {
      const [o] = await baris("VLaporanPembelian", "pembelian_id = $1", [P.p9.id]);
      const [v] = await baris("VPpnMasukan", "dokumen_id = $1", [P.p9.id]);
      const { beda_pkp: _b, ...lain } = pilih(o!, kol);
      expect(pilih(v!, kol.slice(0, -2).concat("perlu_keputusan"))).toEqual(lain);   // VPpnMasukan has no beda_pkp column
      return pilih(o!, kol);
    };
    const tanpa = { status_ppn_masukan: "tanpa_ppn", keputusan_ppn: null, beda_pkp: false, perlu_keputusan: false };
    expect(await cek()).toEqual(tanpa);
    ok(await aksiOk(k, PEMILIK, CV, "catat_faktur_masukan", { versi: 1, pembelian_id: P.p9.id, jenis: "diterima",
      nomor_faktur: "0100002700000042", tanggal_faktur: "2027-01-10", dpp: 45000, ppn: 5000 }, pada("13:00", FEB)));
    const kredit = { status_ppn_masukan: "dikreditkan", keputusan_ppn: null, beda_pkp: false, perlu_keputusan: false };
    expect(await cek()).toEqual(kredit);
    const d = ok(await aksiOk(k, PEMILIK, CV, "putuskan_ppn_masukan", { versi: 1, pembelian_id: P.p9.id, jenis: "dibebankan",
      alasan: "Faktur salah uji" }, pada("13:10", FEB))).keputusan_ppn_masukan;
    expect(d.jumlah).toBe(5000);
    const beban = { status_ppn_masukan: "dibebankan", keputusan_ppn: "dibebankan", beda_pkp: false, perlu_keputusan: false };
    expect(await cek()).toEqual(beban);
    P.k9 = d;
  });

  // review of R5 and the PPN fix: the faktur that carried the PPN cancelled while its decision stands
  it("P9's and O4's fakturs cancelled under their decisions: the status still shows the decision, and the owner is asked to review", async () => {
    ok(await aksiOk(k, PEMILIK, CV, "catat_faktur_masukan", { versi: 1, pembelian_id: P.p9.id, jenis: "dibatalkan", alasan: "Faktur salah uji" },
      pada("13:20", FEB)));
    ok(await aksiOk(k, PEMILIK, CV, "catat_faktur_masukan", { versi: 1, pembagian_ongkir_id: O.o4.id, jenis: "dibatalkan", alasan: "Faktur salah uji" },
      pada("13:21", FEB)));
    const kol = ["status_ppn_masukan", "keputusan_ppn", "keputusan_ppn_jumlah", "umur_hari", "perlu_keputusan"];
    const baca = async () => {
      const [p] = await baris("VLaporanPembelian", "pembelian_id = $1", [P.p9.id]);
      const [o] = await baris("VLaporanOngkir", "pembagian_ongkir_id = $1 AND baris_ke = 1", [O.o4.id]);
      const v = await baris("VPpnMasukan", "dokumen_id = ANY($1)", [[P.p9.id, O.o4.id]]);
      const perlu = (await baris("VLaporanPembelian", "toko_id = $1 AND perlu_keputusan", [CV])).map((y) => y.pembelian_id)
        .concat((await baris("VLaporanOngkir", "toko_id = $1 AND perlu_keputusan AND baris_ke = 1", [CV])).map((y) => y.pembagian_ongkir_id));
      return { p: pilih(p!, kol), o: pilih(o!, kol), v: Object.fromEntries(v.map((y) => [y.dokumen_id, pilih(y, kol)])),
        perlu: [P.p9.id, O.o4.id].filter((id) => perlu.includes(id)) };
    };
    const p9 = { status_ppn_masukan: "dibebankan", keputusan_ppn: "dibebankan", keputusan_ppn_jumlah: 5000, umur_hari: null, perlu_keputusan: true };
    const o4 = { status_ppn_masukan: "dikreditkan", keputusan_ppn: "dikreditkan", keputusan_ppn_jumlah: 5000, umur_hari: null, perlu_keputusan: true };
    expect(await baca()).toEqual({ p: p9, o: o4, v: { [P.p9.id]: p9, [O.o4.id]: o4 }, perlu: [P.p9.id, O.o4.id] });
    // undone by the owner: nothing left to decide
    ok(await aksiOk(k, PEMILIK, CV, "putuskan_ppn_masukan", { versi: 1, pembelian_id: P.p9.id, jenis: "pembalikan", keputusan_id: P.k9.id,
      alasan: "Faktur dibatalkan" }, pada("13:30", FEB)));
    const [p] = await baris("VLaporanPembelian", "pembelian_id = $1", [P.p9.id]);
    expect(pilih(p!, kol)).toEqual({ status_ppn_masukan: "tanpa_ppn", keputusan_ppn: null, keputusan_ppn_jumlah: null, umur_hari: null,
      perlu_keputusan: false });
  });
});

describe("totals and the two stores apart", () => {
  it("every row: ppn_dapat_dikreditkan decides the cost basis; Σ bagian of a period's freight rows = Σ nilai_dibagi of its bills", async () => {
    for (const y of await baris("VLaporanPembelian")) {
      expect([y.pembelian_id, y.dasar_biaya]).toEqual([y.pembelian_id, y.ppn_dapat_dikreditkan ? y.harga_jual : y.total]);
      expect([y.pembelian_id, y.harga_jual + y.ppn + y.pembulatan_pajak]).toEqual([y.pembelian_id, y.total]);
    }
    const o = await baris("VLaporanOngkir");
    for (const t of new Set(o.map((y) => `${y.toko_id}|${y.tanggal}`))) {
      const r = o.filter((y) => `${y.toko_id}|${y.tanggal}` === t);
      expect([t, r.reduce((a, y) => a + y.bagian, 0)]).toEqual([t, r.filter((y) => y.baris_ke === 1).reduce((a, y) => a + y.nilai_dibagi, 0)]);
    }
    // VLaporanPembelian's ongkir = Σ the active lines' ongkir of VLaporanPembelianBaris
    const lb = await baris("VLaporanPembelianBaris");
    for (const y of await baris("VLaporanPembelian", "jenis = 'pembelian'")) {
      expect([y.pembelian_id, y.ongkir]).toEqual([y.pembelian_id, lb.filter((z) => z.pembelian_id === y.pembelian_id).reduce((a, z) => a + z.ongkir, 0)]);
    }
  });

  it("TOKO2's documents are under TOKO2 only; every row's store is its document's", async () => {
    expect((await baris("VLaporanPembelian", "toko_id = $1", [TOKO2])).map((y) => y.pembelian_id).sort()).toEqual([P.t1.id, P.t2.id, P.t3.id].sort());
    expect((await baris("VPpnMasukan", "toko_id = $1", [TOKO2])).map((y) => [y.dokumen_id, y.status_ppn_masukan]).sort())
      .toEqual([[P.t1.id, "dikreditkan"], [P.t2.id, "biaya"], [P.t3.id, "tanpa_ppn"]].sort());
    const toko = new Map((await k.query("SELECT id, toko_id FROM pembelian UNION ALL SELECT id, toko_id FROM pembagian_ongkir")).rows.map((y) => [y.id, y.toko_id]));
    for (const [v, kol] of [["VLaporanPembelian", "pembelian_id"], ["VLaporanPembelianBaris", "pembelian_id"], ["VLaporanOngkir", "pembagian_ongkir_id"],
      ["VPpnMasukan", "dokumen_id"], ["VKeputusanPpn", "dokumen_id"]] as const) {
      for (const y of await baris(v)) expect([v, y[kol], y.toko_id]).toEqual([v, y[kol], toko.get(y[kol])]);
    }
    expect((await baris("VLaporanPembelianBaris", "toko_id = $1", [CV])).some((y) => y.barang_id === BRG.cat)).toBe(false);
  });
});

describe("the writer role (SQL Connect's) reads every view", () => {
  it("each view's SQL runs as the writer: it calls only functions on the writer's allowlist (4.1)", async () => {
    const penulis = await db.bukaSebagai(PERAN_PENULIS_UJI);
    try {
      for (const v of ["VLaporanPembelian", "VLaporanPembelianBaris", "VLaporanOngkir", "VKeputusanPpn", "VPpnMasukan"]) {
        const r = await penulis.query(`SELECT count(*)::int AS n FROM (${sqlView(v)}) v WHERE toko_id = $1`, [CV]);
        expect([v, r.rows[0].n > 0]).toEqual([v, true]);
      }
    } finally {
      await penulis.end();
    }
  });
});
