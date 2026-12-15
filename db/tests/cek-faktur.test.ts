// [rev 3.48] The faktur check (decisions 332-335; spec 2.3.47, 4.6 cek_faktur_masukan, 8.4 VCekFaktur): the owner, and an
// admin where the store's admin_penuh is on, mark the standing faktur of a purchase or a freight bill 'cocok' or 'beda';
// the database computes the differences (_selisih_faktur, the same definitions as the warnings of catat_faktur_masukan),
// requires a note on 'beda' and on 'cocok' while it sees a difference, and changes no money, credit or PPN decision.
// VCekFaktur (its SQL read from schema.gql) shows the four statuses; a faktur cancelled and received again needs a new
// check; a reversed document drops out; the two stores never mix. Every name and figure here is invented.
//
// Purchase PPN (3.7, CV pkp, 12% on DPP 11/12), prices typed excluding PPN: a line of HJ has DPP = bb(HJ·11, 12) and
// PPN = bb(DPP·1200, 10000): HJ 200,000 -> DPP 183,333, PPN 22,000; HJ 100,000 -> DPP 91,667, PPN 11,000.
// The tolerance of PPN_FAKTUR_BEDA (and of the DPP check) is Rp 1 per purchase line, at least 1; a freight bill 1.
import { readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MUATAN } from "../../packages/kontrak/src/index.ts";
import { SUP, beli, muatanBeli, nomorBaru, o2, setuju, siapkanBeli } from "./beli-bantu.ts";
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
/** TOKO2 sells from 2027-02-01: instants on 3 February 2027. */
let detik2 = 0;
const t2 = (): OpsiAksi => ({ waktu: new Date(Date.parse("2027-02-03T04:00:00.000Z") + 1000 * detik2++).toISOString() });

const SKEMA = readFileSync(new URL("../../dataconnect/schema/schema.gql", import.meta.url), "utf8");
const SQL_VIEW = new RegExp(`type VCekFaktur @view\\(sql: """([\\s\\S]*?)"""\\)`).exec(SKEMA)![1]!;
const UANG = ["dpp_invoice", "ppn_invoice", "total_invoice", "dpp_faktur", "ppn_faktur", "selisih_dpp", "selisih_ppn"];
/** VCekFaktur rows, dates as text and money as numbers. */
async function v(where = "true", args: unknown[] = []): Promise<J[]> {
  const r = await k.query(`SELECT v.*, v.tanggal_dokumen::text AS tanggal_dokumen, v.tanggal::text AS tanggal,
      v.tanggal_faktur::text AS tanggal_faktur FROM (${SQL_VIEW}) v WHERE ${where} ORDER BY v.tanggal, v.nomor, v.dokumen_id`, args);
  return r.rows.map((x) => Object.fromEntries(Object.entries(x).map(([a, b]) => [a, UANG.includes(a) && b !== null ? Number(b) : b])));
}
const satu = async (dokumen: string) => {
  const r = await v("v.dokumen_id = $1", [dokumen]);
  expect(r).toHaveLength(1);
  return r[0]!;
};
const SELISIH = ["npwp_beda", "selisih_dpp", "dpp_beda", "selisih_ppn", "ppn_beda", "faktur_setelah_invoice", "ada_selisih"] as const;
const pilih = (x: J, kunci: readonly string[]) => Object.fromEntries(kunci.map((a) => [a, x[a]]));

/** A purchase saved by the owner on the CV (or TOKO2); its id and figures. */
async function beliOk(baris: { barang: string; sj: string; qty: string; harga: number }[], lain: J = {}, toko = CV,
  opsi: OpsiAksi = t()): Promise<J> {
  const m = { ...muatanBeli(SUP.pkp, baris[0]!.barang, baris[0]!.sj, baris[0]!.qty, baris[0]!.harga, lain),
    baris: baris.map((b) => ({ barang_id: b.barang, satuan_jual_id: b.sj, qty: b.qty, harga_satuan: b.harga })) };
  const j = await beli(k, PEMILIK, toko, m, opsi);
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return j.data.pembelian;
}
const TRIP2 = { barang: "", sj: "", qty: "2", harga: 100_000 };
let urutFaktur = 0;
const nomorFaktur = () => `01000027${String(++urutFaktur).padStart(8, "0")}`;
/** catat_faktur_masukan 'diterima' on a purchase (or a freight bill with ongkir = true). */
const terima = (dok: string, f: J, uid = PEMILIK, toko = CV, opsi: OpsiAksi = t(), ongkir = false) =>
  aksi(k, uid, toko, "catat_faktur_masukan", { versi: 1, [ongkir ? "pembagian_ongkir_id" : "pembelian_id"]: dok, jenis: "diterima",
    nomor_faktur: nomorFaktur(), tanggal_faktur: "2027-01-05", ...f }, opsi);
const terimaOk = async (dok: string, f: J, uid = PEMILIK, toko = CV, opsi: OpsiAksi = t(), ongkir = false) => {
  const j = await terima(dok, f, uid, toko, opsi, ongkir);
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return { id: j.data.faktur_masukan.id as string, peringatan: j.peringatan.map((p) => p.kode).sort() };
};
const batalFaktur = (dok: string, uid = PEMILIK, opsi: OpsiAksi = t()) =>
  aksi(k, uid, CV, "catat_faktur_masukan", { versi: 1, pembelian_id: dok, jenis: "dibatalkan", alasan: "Faktur salah ketik" }, opsi);
/** cek_faktur_masukan. */
const cek = (uid: string, faktur: string, hasil: string, catatan: string | null = null, toko = CV, opsi: OpsiAksi = t()) =>
  aksi(k, uid, toko, "cek_faktur_masukan", { versi: 1, faktur_masukan_id: faktur, hasil, catatan }, opsi);
const cekOk = async (uid: string, faktur: string, hasil: string, catatan: string | null = null, toko = CV, opsi: OpsiAksi = t()) => {
  const j = await cek(uid, faktur, hasil, catatan, toko, opsi);
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return j;
};
const jumlahCek = async () => Number((await k.query("SELECT count(*) FROM cek_faktur_masukan")).rows[0].count);

/** Every money, stock, faktur and PPN-decision row, and the CV's VPpnMasukan rows: a check must leave all of them unchanged. */
async function sidik(): Promise<string> {
  const tabel = ["faktur_masukan", "keputusan_ppn_masukan", "pembelian", "baris_pembelian", "pembagian_ongkir", "mutasi_uang",
    "pembayaran_supplier", "alokasi_utang_supplier", "lapisan_stok", "mutasi_stok", "supplier"];
  const r = await k.query(tabel.map((x) => `SELECT '${x}' AS t, coalesce(jsonb_agg(to_jsonb(z) ORDER BY z.id), '[]') AS j FROM ${x} z`).join(" UNION ALL "));
  const ppn = readFileSync(new URL("../../dataconnect/schema/schema.gql", import.meta.url), "utf8");
  const sql = new RegExp(`type VPpnMasukan @view\\(sql: """([\\s\\S]*?)"""\\)`).exec(ppn)![1]!;
  const p = await k.query(`SELECT jsonb_agg(to_jsonb(x) ORDER BY x.dokumen_id) AS j FROM (${sql}) x`);
  return JSON.stringify([r.rows, p.rows[0].j]);
}

const P: Record<string, J> = {};
const F: Record<string, string> = {};
let EKS_PKP = "";
let SUP15 = "";

beforeAll(async () => {
  db = await isiUji("cek_faktur");
  k = db.klien;
  await siapkanBeli(k);
  TRIP2.barang = BRG.trip;
  TRIP2.sj = SJ.trip_lembar;
  const w0 = { waktu: "2026-11-20T03:00:00.000Z" };
  EKS_PKP = (await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "Ekspedisi PKP Uji",
    npwp: "123456789012345", pkp: true, harga_termasuk_ppn: false, ekspedisi: true } }, w0)).data.supplier.id;
  // a PKP supplier with a 15-digit NPWP, used by both stores (the admin may not fill its NPWP from a faktur)
  SUP15 = (await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "PT Lima Belas Uji",
    npwp: "987654321098765", pkp: true, harga_termasuk_ppn: false } }, w0)).data.supplier.id;
  await aksiOk(k, PEMILIK, TOKO2, "simpan_syarat_supplier", { versi: 1, supplier_id: SUP15, tempo_hari: 7 }, w0);
  await aturAdminPenuh(k, CV, true, w0);
}, 120_000);
afterAll(async () => {
  await db?.tutup();
});

describe("npwp_penjual is stored on the 'diterima' row, never on a 'dibatalkan' row", () => {
  it("as typed (digits only), NULL when not typed, NULL on the cancelling row", async () => {
    P.npwp = await beliOk([TRIP2]);
    const a = await terimaOk(P.npwp.id, { dpp: 183_333, ppn: 22_000, npwp_penjual: "01.234.567.8-901.234-5" });
    const b = await batalFaktur(P.npwp.id);
    expect(b.ok).toBe(true);
    const c = await terimaOk(P.npwp.id, { dpp: 183_333, ppn: 22_000 });
    const r = await k.query("SELECT id, jenis, npwp_penjual FROM faktur_masukan WHERE pembelian_id = $1 ORDER BY dibuat_pada", [P.npwp.id]);
    expect(r.rows).toEqual([{ id: a.id, jenis: "diterima", npwp_penjual: "0123456789012345" },
      { id: b.data.faktur_masukan.id, jenis: "dibatalkan", npwp_penjual: null }, { id: c.id, jenis: "diterima", npwp_penjual: null }]);
  });

  it("a Koreksi's copy of the cancelled faktur keeps its NPWP (and warns nothing new)", async () => {
    const p = await beliOk([TRIP2]);
    await terimaOk(p.id, { dpp: 183_333, ppn: 22_000, npwp_penjual: "9999999999999999" });
    const pengganti = { ...muatanBeli(SUP.pkp, BRG.trip, SJ.trip_lembar, "3", 100_000, { nomor_nota: p.nomor_nota }), total_tampil: 333_000 } as J;
    delete pengganti.versi;
    const sk = await setuju(k, PEMILIK, CV, "koreksi_pembelian", { pengganti }, p.id, t());
    const j = await aksiOk(k, PEMILIK, CV, "koreksi_pembelian", { versi: 1, pembelian_id: p.id, alasan: "Qty salah", persetujuan_id: sk,
      pengganti }, t());
    expect(j.peringatan.map((x) => x.kode)).not.toContain("NPWP_FAKTUR_BEDA");
    const baru = j.data.pembelian_baru.pembelian.id as string;
    const r = await k.query("SELECT jenis, npwp_penjual FROM faktur_masukan WHERE pembelian_id = $1", [baru]);
    expect(r.rows).toEqual([{ jenis: "diterima", npwp_penjual: "9999999999999999" }]);
    // the corrected purchase left the list, the replacement is there with its copied faktur, not checked yet
    expect(await v("v.dokumen_id = $1", [p.id])).toEqual([]);
    expect(pilih(await satu(baru), ["status", "npwp_penjual", "npwp_beda", "ppn_invoice", "ppn_faktur", "selisih_ppn", "ppn_beda"]))
      .toEqual({ status: "belum_dicek", npwp_penjual: "9999999999999999", npwp_beda: true, ppn_invoice: 33_000, ppn_faktur: 22_000,
        selisih_ppn: -11_000, ppn_beda: true });
  });
});

describe("the differences are the database's, with the definitions of the catat_faktur_masukan warnings", () => {
  it("nothing different: all false, selisih 0 (the faktur DPP is the invoice's DPP nilai lain)", async () => {
    P.sama = await beliOk([TRIP2]);
    const f = await terimaOk(P.sama.id, { dpp: 183_333, ppn: 22_000, npwp_penjual: "0123456789012345" });
    expect(f.peringatan).toEqual([]);
    expect(pilih(await satu(P.sama.id), ["jenis", "nomor", "tanggal_dokumen", "tanggal", "supplier_id", "supplier_npwp", "dpp_invoice",
      "ppn_invoice", "total_invoice", "faktur_masukan_id", "npwp_penjual", "dpp_faktur", "ppn_faktur", ...SELISIH, "status"])).toEqual({
      jenis: "pembelian", nomor: P.sama.nomor_nota, tanggal_dokumen: "2027-01-05", tanggal: "2027-01-05", supplier_id: SUP.pkp,
      supplier_npwp: "0123456789012345", dpp_invoice: 183_333, ppn_invoice: 22_000, total_invoice: 222_000, faktur_masukan_id: f.id,
      npwp_penjual: "0123456789012345", dpp_faktur: 183_333, ppn_faktur: 22_000, npwp_beda: false, selisih_dpp: 0, dpp_beda: false,
      selisih_ppn: 0, ppn_beda: false, faktur_setelah_invoice: false, ada_selisih: false, status: "belum_dicek" });
  });

  it("PPN and DPP: Rp 1 per line is no difference, Rp 1 more is (two lines: tolerance 2); PPN_FAKTUR_BEDA warned exactly then", async () => {
    // two lines of HJ 100,000: DPP 91,667 + 91,667 = 183,334, PPN 11,000 + 11,000 = 22,000
    const dua = [{ ...TRIP2, qty: "1" }, { barang: BRG.kabel, sj: SJ.kabel_meter, qty: "1", harga: 100_000 }];
    const kasus: [J, J, string[]][] = [
      [{ dpp: 183_332, ppn: 22_002 }, { selisih_dpp: -2, dpp_beda: false, selisih_ppn: 2, ppn_beda: false, ada_selisih: false }, []],
      [{ dpp: 183_337, ppn: 21_997 }, { selisih_dpp: 3, dpp_beda: true, selisih_ppn: -3, ppn_beda: true, ada_selisih: true }, ["PPN_FAKTUR_BEDA"]],
      [{ dpp: 183_334, ppn: 22_003 }, { selisih_dpp: 0, dpp_beda: false, selisih_ppn: 3, ppn_beda: true, ada_selisih: true }, ["PPN_FAKTUR_BEDA"]],
      [{ dpp: 183_331, ppn: 22_000 }, { selisih_dpp: -3, dpp_beda: true, selisih_ppn: 0, ppn_beda: false, ada_selisih: true }, []],
    ];
    for (const [f, harap, warn] of kasus) {
      const p = await beliOk(dua);
      expect((await k.query("SELECT dpp_nilai_lain::int AS d, ppn::int AS p FROM pembelian WHERE id = $1", [p.id])).rows).toEqual([{ d: 183_334, p: 22_000 }]);
      const r = await terimaOk(p.id, f);
      expect(r.peringatan).toEqual(warn);
      expect(pilih(await satu(p.id), ["selisih_dpp", "dpp_beda", "selisih_ppn", "ppn_beda", "ada_selisih"]), JSON.stringify(f)).toEqual(harap);
    }
  });

  it("one line: |selisih_ppn| 1 is no difference, 2 is", async () => {
    for (const [ppn, beda] of [[22_001, false], [21_999, false], [22_002, true], [21_998, true]] as const) {
      const p = await beliOk([TRIP2]);
      const r = await terimaOk(p.id, { dpp: 183_333, ppn });
      expect(r.peringatan).toEqual(beda ? ["PPN_FAKTUR_BEDA"] : []);
      expect(pilih(await satu(p.id), ["selisih_ppn", "ppn_beda", "ada_selisih"])).toEqual({ selisih_ppn: ppn - 22_000, ppn_beda: beda, ada_selisih: beda });
    }
  });

  it("NPWP: NPWP_FAKTUR_BEDA cases are npwp_beda; '0' + a 15-digit supplier NPWP is the same NPWP; none typed is no difference", async () => {
    // SUP.pkp holds 16 digits 0123456789012345
    const kasus: [string | undefined, boolean][] = [["9999999999999999", true], ["123456789012345", true], ["0123456789012345", false],
      [undefined, false]];
    for (const [np, beda] of kasus) {
      const p = await beliOk([TRIP2]);
      const r = await terimaOk(p.id, { dpp: 183_333, ppn: 22_000, ...(np ? { npwp_penjual: np } : {}) });
      expect(r.peringatan, String(np)).toEqual(beda ? ["NPWP_FAKTUR_BEDA"] : []);
      expect(pilih(await satu(p.id), ["npwp_beda", "ada_selisih"]), String(np)).toEqual({ npwp_beda: beda, ada_selisih: beda });
    }
    // SUP15 holds 15 digits and is used by TOKO2: the admin's 16-digit faktur NPWP is not stored on the supplier, yet the
    // same NPWP ('0' + 15 digits): no difference
    const p = await beliOk([TRIP2], { supplier_id: SUP15 });
    const r = await terimaOk(p.id, { dpp: 183_333, ppn: 22_000, npwp_penjual: "0987654321098765" }, ADMIN);
    expect(r.peringatan).toEqual(["NPWP_SUPPLIER_TIDAK_DIPERBARUI"]);
    expect(pilih(await satu(p.id), ["supplier_npwp", "npwp_penjual", "npwp_beda", "ada_selisih"]))
      .toEqual({ supplier_npwp: "987654321098765", npwp_penjual: "0987654321098765", npwp_beda: false, ada_selisih: false });
  });

  it("a faktur dated after the invoice date is a difference", async () => {
    const p = await beliOk([TRIP2], { tanggal_nota: "2027-01-03", tanggal_terima: "2027-01-04" });
    await terimaOk(p.id, { dpp: 183_333, ppn: 22_000, tanggal_faktur: "2027-01-04" });
    expect(pilih(await satu(p.id), ["tanggal_dokumen", "tanggal_faktur", "faktur_setelah_invoice", "ada_selisih"]))
      .toEqual({ tanggal_dokumen: "2027-01-03", tanggal_faktur: "2027-01-04", faktur_setelah_invoice: true, ada_selisih: true });
    const q = await beliOk([TRIP2], { tanggal_nota: "2027-01-04", tanggal_terima: "2027-01-04" });
    await terimaOk(q.id, { dpp: 183_333, ppn: 22_000, tanggal_faktur: "2027-01-03" });
    expect(pilih(await satu(q.id), ["faktur_setelah_invoice", "ada_selisih"])).toEqual({ faktur_setelah_invoice: false, ada_selisih: false });
  });

  it("a freight bill of a PKP ekspedisi: PPN against ppn_tertera (tolerance 1), no DPP of its own", async () => {
    const p = await beliOk([TRIP2]);
    let nomor = "";
    const ongkir = async (ppn: number) => (await aksiOk(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: EKS_PKP,
      nomor_tagihan: (nomor = nomorBaru("EKS")), tanggal_tagihan: "2027-01-05", jumlah: 111_000, ppn_tertera: ppn, cara_bayar: "tempo",
      pembelian_id: [p.id] }, t())).data.pembagian_ongkir;
    P.o1 = await ongkir(11_000);
    expect(pilih(await satu(P.o1.id), ["jenis", "nomor", "tanggal_dokumen", "supplier_id", "dpp_invoice", "ppn_invoice", "total_invoice",
      "faktur_masukan_id", "status"])).toEqual({ jenis: "ongkir", nomor, tanggal_dokumen: "2027-01-05", supplier_id: EKS_PKP,
      dpp_invoice: null, ppn_invoice: 11_000, total_invoice: 111_000, faktur_masukan_id: null, status: "menunggu_faktur" });
    const a = await terimaOk(P.o1.id, { dpp: 100_000, ppn: 11_001, npwp_penjual: "123456789012345" }, PEMILIK, CV, t(), true);
    expect(a.peringatan).toEqual([]);
    expect(pilih(await satu(P.o1.id), [...SELISIH, "status"])).toEqual({ npwp_beda: false, selisih_dpp: null, dpp_beda: null, selisih_ppn: 1,
      ppn_beda: false, faktur_setelah_invoice: false, ada_selisih: false, status: "belum_dicek" });
    F.o1 = a.id;
    const o2b = await ongkir(11_000);
    await terimaOk(o2b.id, { dpp: 100_000, ppn: 11_002 }, PEMILIK, CV, t(), true);
    expect(pilih(await satu(o2b.id), ["selisih_ppn", "ppn_beda", "ada_selisih"])).toEqual({ selisih_ppn: 2, ppn_beda: true, ada_selisih: true });
    // a non-PKP ekspedisi's bill with no PPN printed is not listed
    const o3 = (await aksiOk(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: SUP.eks, nomor_tagihan: nomorBaru("EKS"),
      tanggal_tagihan: "2027-01-05", jumlah: 50_000, cara_bayar: "tempo", pembelian_id: [p.id] }, t())).data.pembagian_ongkir;
    expect(await v("v.dokumen_id = $1", [o3.id])).toEqual([]);
  });

  it("the helper is the view's: for every listed faktur, _selisih_faktur gives the row's differences", async () => {
    const r = await v("v.faktur_masukan_id IS NOT NULL");
    expect(r.length).toBeGreaterThan(10);
    for (const x of r) {
      const h = (await k.query("SELECT * FROM _selisih_faktur($1)", [x.faktur_masukan_id])).rows[0];
      expect({ ...h, selisih_dpp: h.selisih_dpp === null ? null : Number(h.selisih_dpp), selisih_ppn: Number(h.selisih_ppn) })
        .toEqual(pilih(x, SELISIH));
    }
  });
});

describe("cek_faktur_masukan and the four statuses", () => {
  it("menunggu_faktur -> belum_dicek -> cocok (owner, no note needed when nothing differs) -> beda (admin, with its note)", async () => {
    const p = await beliOk([TRIP2]);
    expect((await satu(p.id)).status).toBe("menunggu_faktur");
    const f = await terimaOk(p.id, { dpp: 183_333, ppn: 22_000 });
    expect(pilih(await satu(p.id), ["status", "cek_id", "cek_catatan", "cek_oleh", "cek_pada"]))
      .toEqual({ status: "belum_dicek", cek_id: null, cek_catatan: null, cek_oleh: null, cek_pada: null });
    const a = await cekOk(PEMILIK, f.id, "cocok");
    expect(a.data).toEqual({ cek_faktur_masukan: { id: a.data.cek_faktur_masukan.id, faktur_masukan_id: f.id, hasil: "cocok", catatan: null,
      ada_selisih: false }, selisih: { npwp_beda: false, selisih_dpp: 0, dpp_beda: false, selisih_ppn: 0, ppn_beda: false,
      faktur_setelah_invoice: false } });
    expect(pilih(await satu(p.id), ["status", "cek_id", "cek_catatan", "cek_ada_selisih", "cek_oleh", "cek_oleh_nama"]))
      .toEqual({ status: "cocok", cek_id: a.data.cek_faktur_masukan.id, cek_catatan: null, cek_ada_selisih: false, cek_oleh: PEMILIK,
        cek_oleh_nama: expect.any(String) });
    const b = await cekOk(ADMIN, f.id, "beda", "  Nomor faktur di kertas lain  ");
    expect(b.data.cek_faktur_masukan).toMatchObject({ hasil: "beda", catatan: "Nomor faktur di kertas lain", ada_selisih: false });
    expect(pilih(await satu(p.id), ["status", "cek_catatan", "cek_oleh", "cek_oleh_nama"]))
      .toEqual({ status: "beda", cek_catatan: "Nomor faktur di kertas lain", cek_oleh: ADMIN, cek_oleh_nama: "Admin Uji" });
    // audited
    const au = await k.query("SELECT tabel, (sesudah ->> 'hasil') AS hasil FROM log_audit WHERE rekaman_id = $1", [b.data.cek_faktur_masukan.id]);
    expect(au.rows).toEqual([{ tabel: "cek_faktur_masukan", hasil: "beda" }]);
  });

  it("a faktur cancelled and received again is belum_dicek again; the old row can no longer be checked (FAKTUR_SUDAH_DIGANTI)", async () => {
    const p = await beliOk([TRIP2]);
    const f1 = await terimaOk(p.id, { dpp: 183_333, ppn: 22_000 });
    await cekOk(ADMIN, f1.id, "cocok");
    expect((await satu(p.id)).status).toBe("cocok");
    const b = await batalFaktur(p.id, ADMIN);
    expect(b.ok).toBe(true);
    expect(pilih(await satu(p.id), ["status", "faktur_masukan_id", "cek_id"])).toEqual({ status: "menunggu_faktur", faktur_masukan_id: null, cek_id: null });
    expect(await cek(ADMIN, f1.id, "cocok")).toMatchObject({ ok: false, kode: "FAKTUR_SUDAH_DIGANTI",
      rincian: { faktur_masukan_id: f1.id, faktur_berlaku_id: null } });
    expect(await cek(ADMIN, b.data.faktur_masukan.id, "cocok")).toMatchObject({ ok: false, kode: "FAKTUR_SUDAH_DIGANTI" });
    const f2 = await terimaOk(p.id, { dpp: 183_333, ppn: 22_000 }, ADMIN);
    expect(pilih(await satu(p.id), ["status", "faktur_masukan_id", "cek_id"])).toEqual({ status: "belum_dicek", faktur_masukan_id: f2.id, cek_id: null });
    expect(await cek(PEMILIK, f1.id, "cocok")).toMatchObject({ ok: false, kode: "FAKTUR_SUDAH_DIGANTI",
      rincian: { faktur_masukan_id: f1.id, faktur_berlaku_id: f2.id } });
    await cekOk(PEMILIK, f2.id, "cocok");
    expect((await satu(p.id)).status).toBe("cocok");
  });

  it("a reversed purchase drops out of the list; its faktur is PEMBELIAN_SUDAH_DIBALIK", async () => {
    const p = await beliOk([TRIP2]);
    const f = await terimaOk(p.id, { dpp: 183_333, ppn: 22_000 });
    await cekOk(PEMILIK, f.id, "cocok");
    const s = await setuju(k, PEMILIK, CV, "batalkan_pembelian", {}, p.id, t());
    await aksiOk(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: p.id, alasan: "Barang tidak jadi", persetujuan_id: s }, t());
    expect(await v("v.dokumen_id = $1", [p.id])).toEqual([]);
    expect(await cek(PEMILIK, f.id, "cocok")).toMatchObject({ ok: false, kode: "PEMBELIAN_SUDAH_DIBALIK", rincian: { pembelian_id: p.id } });
  });

  it("a reversed freight bill drops out too: PEMBAGIAN_ONGKIR_SUDAH_DIBALIK", async () => {
    const s = await setuju(k, PEMILIK, CV, "batalkan_pembagian_ongkir", {}, P.o1.id, t());
    await aksiOk(k, PEMILIK, CV, "batalkan_pembagian_ongkir", { versi: 1, pembagian_ongkir_id: P.o1.id, alasan: "Tagihan salah",
      persetujuan_id: s }, t());
    expect(await v("v.dokumen_id = $1", [P.o1.id])).toEqual([]);
    expect(await cek(PEMILIK, F.o1!, "cocok")).toMatchObject({ ok: false, kode: "PEMBAGIAN_ONGKIR_SUDAH_DIBALIK",
      rincian: { pembagian_ongkir_id: P.o1.id } });
  });

  it("a freight bill's faktur is checked like a purchase's", async () => {
    const p = await beliOk([TRIP2]);
    const o = (await aksiOk(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: EKS_PKP, nomor_tagihan: nomorBaru("EKS"),
      tanggal_tagihan: "2027-01-05", jumlah: 55_500, ppn_tertera: 5_500, cara_bayar: "tempo", pembelian_id: [p.id] }, t())).data.pembagian_ongkir;
    const f = await terimaOk(o.id, { dpp: 50_000, ppn: 5_500 }, ADMIN, CV, t(), true);
    await cekOk(ADMIN, f.id, "cocok");
    expect(pilih(await satu(o.id), ["jenis", "status", "cek_oleh"])).toEqual({ jenis: "ongkir", status: "cocok", cek_oleh: ADMIN });
  });
});

describe("the note (catatan): required on 'beda', and on 'cocok' while the database sees a difference", () => {
  let fBeda = "";
  let fSama = "";
  beforeAll(async () => {
    fBeda = (await terimaOk((await beliOk([TRIP2])).id, { dpp: 183_333, ppn: 22_005 })).id;
    fSama = (await terimaOk((await beliOk([TRIP2])).id, { dpp: 183_333, ppn: 22_000 })).id;
  });
  it.each([
    ["beda without a note", () => fSama, "beda", null, false],
    ["beda with spaces only", () => fSama, "beda", "   ", false],
    ["cocok on a faktur with a difference", () => fBeda, "cocok", null, true],
    ["beda on a faktur with a difference", () => fBeda, "beda", "", true],
  ] as const)("%s: ALASAN_WAJIB {kolom: 'catatan'}, nothing written", async (_n, f, hasil, catatan, ada) => {
    const n = await jumlahCek();
    expect(await cek(ADMIN, f(), hasil, catatan)).toMatchObject({ ok: false, kode: "ALASAN_WAJIB", rincian: { kolom: "catatan", ada_selisih: ada } });
    expect(await jumlahCek()).toBe(n);
  });
  it("cocok on a faktur with a difference, with a note: recorded with ada_selisih true", async () => {
    const j = await cekOk(ADMIN, fBeda, "cocok", "Supplier salah hitung, faktur benar");
    expect(j.data.cek_faktur_masukan).toMatchObject({ hasil: "cocok", ada_selisih: true });
    expect(j.data.selisih).toMatchObject({ selisih_ppn: 5, ppn_beda: true });
    const r = await k.query("SELECT ada_selisih, catatan FROM cek_faktur_masukan WHERE id = $1", [j.data.cek_faktur_masukan.id]);
    expect(r.rows).toEqual([{ ada_selisih: true, catatan: "Supplier salah hitung, faktur benar" }]);
  });
});

describe("refusals", () => {
  let f = "";
  let fToko2 = "";
  beforeAll(async () => {
    f = (await terimaOk((await beliOk([TRIP2])).id, { dpp: 183_333, ppn: 22_000 })).id;
    // a purchase of TOKO2 from the same PKP supplier, with its faktur
    const p2 = await beliOk([{ barang: BRG.cat, sj: SJ.cat_kaleng, qty: "1", harga: 100_000 }], { tanggal_nota: "2027-02-03",
      tanggal_terima: "2027-02-03" }, TOKO2, t2());
    fToko2 = (await terimaOk(p2.id, { dpp: 91_667, ppn: 11_000, tanggal_faktur: "2027-02-03" }, PEMILIK, TOKO2, t2())).id;
  });

  it.each([
    ["versi 2", { versi: 2 }, "VERSI_MUATAN_TIDAK_DIDUKUNG", {}],
    ["no faktur_masukan_id", { faktur_masukan_id: undefined }, "MUATAN_TIDAK_VALID", { kolom: "faktur_masukan_id" }],
    ["faktur_masukan_id not a uuid", { faktur_masukan_id: "F-1" }, "MUATAN_TIDAK_VALID", { kolom: "faktur_masukan_id" }],
    ["no hasil", { hasil: undefined }, "MUATAN_TIDAK_VALID", { kolom: "hasil" }],
    ["hasil not in the list", { hasil: "ok" }, "MUATAN_TIDAK_VALID", { kolom: "hasil" }],
    ["hasil in capitals", { hasil: "COCOK" }, "MUATAN_TIDAK_VALID", { kolom: "hasil" }],
    ["catatan not text", { hasil: "beda", catatan: 5 }, "MUATAN_TIDAK_VALID", { kolom: "catatan" }],
    ["catatan over 200", { hasil: "beda", catatan: "x".repeat(201) }, "MUATAN_TIDAK_VALID", { kolom: "catatan" }],
    ["an unknown faktur", { faktur_masukan_id: "00000000-0000-4000-8000-00000000abcd" }, "DOKUMEN_TIDAK_DITEMUKAN", { kolom: "faktur_masukan_id" }],
  ] as const)("%s: %s", async (_n, ubah, kode, rincian) => {
    const n = await jumlahCek();
    const m: J = { versi: 1, faktur_masukan_id: f, hasil: "cocok", catatan: null, ...ubah };
    for (const [a, b] of Object.entries(m)) if (b === undefined) delete m[a];
    expect(await aksi(k, PEMILIK, CV, "cek_faktur_masukan", m, t())).toMatchObject({ ok: false, kode, rincian });
    expect(await jumlahCek()).toBe(n);
  });

  it("a key the action does not know is ignored, as every reader does (4.3)", async () => {
    expect((await aksi(k, PEMILIK, CV, "cek_faktur_masukan", { versi: 1, faktur_masukan_id: f, hasil: "cocok", lain: 1 }, t())).ok).toBe(true);
  });

  it("the roles: kasir, senior, konsultan and a stranger never; the admin only while admin_penuh is on", async () => {
    for (const uid of [KASIR, SENIOR, KONSULTAN]) {
      expect(await cek(uid, f, "cocok")).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { aksi: "cek_faktur_masukan" } });
    }
    expect((await cek(LUAR, f, "cocok")).kode).toBe("BUKAN_ANGGOTA");
    await aturAdminPenuh(k, CV, false, t());
    const n = await jumlahCek();
    expect(await cek(ADMIN, f, "cocok")).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "admin_penuh", peran: "admin" } });
    expect(await jumlahCek()).toBe(n);
    await aturAdminPenuh(k, CV, true, t());
    expect((await cek(ADMIN, f, "cocok")).ok).toBe(true);
  });

  it("two stores never mix: the CV's admin on TOKO2 is BUKAN_ANGGOTA; TOKO2's faktur through the CV is DOKUMEN_TIDAK_DITEMUKAN", async () => {
    const n = await jumlahCek();
    expect((await cek(ADMIN, fToko2, "cocok", null, TOKO2, t2())).kode).toBe("BUKAN_ANGGOTA");
    expect(await cek(ADMIN, fToko2, "cocok")).toMatchObject({ ok: false, kode: "DOKUMEN_TIDAK_DITEMUKAN",
      rincian: { kolom: "faktur_masukan_id", faktur_masukan_id: fToko2 } });
    expect(await cek(PEMILIK, fToko2, "cocok")).toMatchObject({ ok: false, kode: "DOKUMEN_TIDAK_DITEMUKAN" });
    expect(await cek(PEMILIK, f, "cocok", null, TOKO2, t2())).toMatchObject({ ok: false, kode: "DOKUMEN_TIDAK_DITEMUKAN" });
    expect(await jumlahCek()).toBe(n);
    // the owner checks it on its own store; the CV's list does not show it, TOKO2's does
    await cekOk(PEMILIK, fToko2, "cocok", null, TOKO2, t2());
    expect((await v("v.faktur_masukan_id = $1 AND v.toko_id = $2", [fToko2, CV]))).toEqual([]);
    expect((await v("v.faktur_masukan_id = $1 AND v.toko_id = $2", [fToko2, TOKO2])).map((x) => x.status)).toEqual(["cocok"]);
  });
});

describe("a record, not a tax decision; replay; two users at once", () => {
  it("a check changes no money, stock, faktur, credit or PPN-decision row, nor the input-PPN list", async () => {
    const p = await beliOk([TRIP2]);
    const f = await terimaOk(p.id, { dpp: 183_333, ppn: 22_009 });
    const sebelum = await sidik();
    await cekOk(ADMIN, f.id, "beda", "PPN beda Rp 9");
    await cekOk(PEMILIK, f.id, "cocok", "Dicek ulang: faktur benar");
    expect(await sidik()).toBe(sebelum);
    const r = await k.query("SELECT dapat_dikreditkan, _kredit_ppn_efektif($1::uuid, NULL) AS efektif FROM faktur_masukan WHERE id = $2", [p.id, f.id]);
    expect(r.rows).toEqual([{ dapat_dikreditkan: true, efektif: true }]);
  });

  it("the same request again answers the same, ulangan true, and writes no second row", async () => {
    const f = (await terimaOk((await beliOk([TRIP2])).id, { dpp: 183_333, ppn: 22_000 })).id;
    const kunci = kunciBaru();
    const o = { ...t(), kunci };
    const a = await cek(ADMIN, f, "beda", "Tanggal di kertas lain", CV, o);
    const n = await jumlahCek();
    const b = await cek(ADMIN, f, "beda", "Tanggal di kertas lain", CV, o);
    expect(a.ok).toBe(true);
    expect(b).toEqual({ ...a, ulangan: true });
    expect(await jumlahCek()).toBe(n);
    expect((await cek(ADMIN, f, "cocok", null, CV, o)).kode).toBe("KUNCI_SUDAH_DIPAKAI");
    expect(await jumlahCek()).toBe(n);
  });

  it("two users check one faktur at once: both recorded, the newer one counts", async () => {
    const p = await beliOk([TRIP2]);
    const f = (await terimaOk(p.id, { dpp: 183_333, ppn: 22_000 })).id;
    const k2 = await db.bukaLagi();
    const w1 = t(), w2 = t();
    const [a, b] = await Promise.all([
      aksi(k, ADMIN, CV, "cek_faktur_masukan", { versi: 1, faktur_masukan_id: f, hasil: "beda", catatan: "Kata admin" }, w1),
      aksi(k2, PEMILIK, CV, "cek_faktur_masukan", { versi: 1, faktur_masukan_id: f, hasil: "cocok", catatan: null }, w2),
    ]);
    expect([a.ok, b.ok]).toEqual([true, true]);
    expect(pilih(await satu(p.id), ["status", "cek_id", "cek_oleh"])).toEqual({ status: "cocok", cek_id: b.data.cek_faktur_masukan.id, cek_oleh: PEMILIK });
    expect(Number((await k.query("SELECT count(*) FROM cek_faktur_masukan WHERE faktur_masukan_id = $1", [f])).rows[0].count)).toBe(2);
  });

  it("a check racing the faktur's cancellation: either the check came first, or it is refused FAKTUR_SUDAH_DIGANTI", async () => {
    for (let i = 0; i < 4; i++) {
      const p = await beliOk([TRIP2]);
      const f = (await terimaOk(p.id, { dpp: 183_333, ppn: 22_000 })).id;
      const k2 = await db.bukaLagi();
      const w = t();
      const [c, b]: Jawaban[] = await Promise.all([
        aksi(k, ADMIN, CV, "cek_faktur_masukan", { versi: 1, faktur_masukan_id: f, hasil: "cocok" }, w),
        aksi(k2, PEMILIK, CV, "catat_faktur_masukan", { versi: 1, pembelian_id: p.id, jenis: "dibatalkan", alasan: "Salah" }, w),
      ]);
      expect(b.ok, JSON.stringify(b)).toBe(true);
      const ada = Number((await k.query("SELECT count(*) FROM cek_faktur_masukan WHERE faktur_masukan_id = $1", [f])).rows[0].count);
      if (c.ok) expect(ada).toBe(1);
      else expect([c.kode, ada]).toEqual(["FAKTUR_SUDAH_DIGANTI", 0]);
      expect((await satu(p.id)).status).toBe("menunggu_faktur");
      await k2.end();
    }
  });
});

describe("a cancellation names its faktur: catat_faktur_masukan 'dibatalkan' with faktur_masukan_id (decision 336)", () => {
  /** catat_faktur_masukan 'dibatalkan' on a CV purchase, naming the faktur when `faktur` is given. */
  const batalNama = (dok: string, faktur: unknown, uid = PEMILIK, opsi: OpsiAksi = t(), ongkir = false) =>
    aksi(k, uid, CV, "catat_faktur_masukan", { versi: 1, [ongkir ? "pembagian_ongkir_id" : "pembelian_id"]: dok, jenis: "dibatalkan",
      alasan: "Faktur salah ketik", ...(faktur === undefined ? {} : { faktur_masukan_id: faktur }) }, opsi);
  const jumlahFaktur = async () => Number((await k.query("SELECT count(*) FROM faktur_masukan")).rows[0].count);
  const berlaku = async (dok: string) => (await satu(dok)).faktur_masukan_id as string | null;
  let fToko2 = "";
  beforeAll(async () => {
    const p2 = await beliOk([{ barang: BRG.cat, sj: SJ.cat_kaleng, qty: "1", harga: 100_000 }], { tanggal_nota: "2027-02-03",
      tanggal_terima: "2027-02-03" }, TOKO2, t2());
    fToko2 = (await terimaOk(p2.id, { dpp: 91_667, ppn: 11_000, tanggal_faktur: "2027-02-03" }, PEMILIK, TOKO2, t2())).id;
  });

  it("a stale cancel (the faktur the user saw was replaced meanwhile) is refused FAKTUR_SUDAH_DIGANTI; the new faktur stands", async () => {
    const p = await beliOk([TRIP2]);
    const f1 = await terimaOk(p.id, { dpp: 183_333, ppn: 22_000 });
    // someone else cancels f1 and receives f2 while the first user's screen still shows f1
    expect((await batalFaktur(p.id, ADMIN)).ok).toBe(true);
    const f2 = await terimaOk(p.id, { dpp: 183_333, ppn: 22_000 }, ADMIN);
    const n = await jumlahFaktur();
    expect(await batalNama(p.id, f1.id)).toMatchObject({ ok: false, kode: "FAKTUR_SUDAH_DIGANTI",
      rincian: { faktur_masukan_id: f1.id, faktur_berlaku_id: f2.id } });
    expect(await jumlahFaktur()).toBe(n);
    expect(pilih(await satu(p.id), ["status", "faktur_masukan_id"])).toEqual({ status: "belum_dicek", faktur_masukan_id: f2.id });
    // the cancelling row itself is no faktur to cancel either
    const r = await k.query("SELECT id FROM faktur_masukan WHERE pembelian_id = $1 AND jenis = 'dibatalkan'", [p.id]);
    expect(await batalNama(p.id, r.rows[0].id)).toMatchObject({ ok: false, kode: "FAKTUR_SUDAH_DIGANTI",
      rincian: { faktur_masukan_id: r.rows[0].id, faktur_berlaku_id: f2.id } });
    // the faktur the user means, named: cancelled
    const b = await batalNama(p.id, f2.id);
    expect(b.ok, JSON.stringify(b)).toBe(true);
    expect(pilih(await satu(p.id), ["status", "faktur_masukan_id"])).toEqual({ status: "menunggu_faktur", faktur_masukan_id: null });
    expect(await jumlahFaktur()).toBe(n + 1);
    // f2 again, now that nothing stands: FAKTUR_SUDAH_DIGANTI (not FAKTUR_BELUM_DITERIMA), faktur_berlaku_id null
    expect(await batalNama(p.id, f2.id)).toMatchObject({ ok: false, kode: "FAKTUR_SUDAH_DIGANTI",
      rincian: { faktur_masukan_id: f2.id, faktur_berlaku_id: null } });
    expect(await jumlahFaktur()).toBe(n + 1);
  });

  it("the old payload without the key (older app versions) still cancels whatever stands", async () => {
    const p = await beliOk([TRIP2]);
    await terimaOk(p.id, { dpp: 183_333, ppn: 22_000 });
    const b = await batalNama(p.id, undefined);
    expect(b.ok, JSON.stringify(b)).toBe(true);
    expect(await berlaku(p.id)).toBeNull();
    expect((await batalNama(p.id, undefined)).kode).toBe("FAKTUR_BELUM_DITERIMA");
    expect((await batalNama(p.id, null)).kode).toBe("FAKTUR_BELUM_DITERIMA");
  });

  it("a freight bill's faktur named: cancelled; a purchase's faktur named on the freight bill is not found", async () => {
    const p = await beliOk([TRIP2]);
    const fp = await terimaOk(p.id, { dpp: 183_333, ppn: 22_000 });
    const o = (await aksiOk(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: EKS_PKP, nomor_tagihan: nomorBaru("EKS"),
      tanggal_tagihan: "2027-01-05", jumlah: 111_000, ppn_tertera: 11_000, cara_bayar: "tempo", pembelian_id: [p.id] }, t())).data.pembagian_ongkir;
    const fo = await terimaOk(o.id, { dpp: 100_000, ppn: 11_000 }, PEMILIK, CV, t(), true);
    expect(await batalNama(o.id, fp.id, PEMILIK, t(), true)).toMatchObject({ ok: false, kode: "DOKUMEN_TIDAK_DITEMUKAN",
      rincian: { kolom: "faktur_masukan_id", faktur_masukan_id: fp.id } });
    expect(await batalNama(p.id, fo.id)).toMatchObject({ ok: false, kode: "DOKUMEN_TIDAK_DITEMUKAN", rincian: { kolom: "faktur_masukan_id" } });
    expect([await berlaku(p.id), await berlaku(o.id)]).toEqual([fp.id, fo.id]);
    expect((await batalNama(o.id, fo.id, PEMILIK, t(), true)).ok).toBe(true);
    expect([await berlaku(p.id), await berlaku(o.id)]).toEqual([fp.id, null]);
  });

  it("refused before any write: another document's faktur, another store's faktur, an unknown id, not a uuid", async () => {
    const p = await beliOk([TRIP2]);
    const f = await terimaOk(p.id, { dpp: 183_333, ppn: 22_000 });
    const q = await beliOk([TRIP2]);
    const g = await terimaOk(q.id, { dpp: 183_333, ppn: 22_000 });
    const n = await jumlahFaktur();
    expect(await batalNama(p.id, g.id)).toMatchObject({ ok: false, kode: "DOKUMEN_TIDAK_DITEMUKAN",
      rincian: { kolom: "faktur_masukan_id", faktur_masukan_id: g.id } });
    expect(await batalNama(p.id, fToko2)).toMatchObject({ ok: false, kode: "DOKUMEN_TIDAK_DITEMUKAN",
      rincian: { kolom: "faktur_masukan_id", faktur_masukan_id: fToko2 } });
    expect(await batalNama(p.id, "00000000-0000-4000-8000-00000000abcd")).toMatchObject({ ok: false, kode: "DOKUMEN_TIDAK_DITEMUKAN",
      rincian: { kolom: "faktur_masukan_id" } });
    expect(await batalNama(p.id, "F-1")).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "faktur_masukan_id" } });
    expect(await batalNama(p.id, 5)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "faktur_masukan_id" } });
    expect(await jumlahFaktur()).toBe(n);
    expect([await berlaku(p.id), await berlaku(q.id)]).toEqual([f.id, g.id]);
  });

  it("on 'diterima' the key is ignored, as every unknown key (4.3)", async () => {
    const p = await beliOk([TRIP2]);
    const a = await terimaOk(p.id, { dpp: 183_333, ppn: 22_000, faktur_masukan_id: "F-1" });
    expect(await berlaku(p.id)).toBe(a.id);
  });

  it("replay: the same request again answers the same, ulangan true, even after the faktur was received again", async () => {
    const p = await beliOk([TRIP2]);
    const f = await terimaOk(p.id, { dpp: 183_333, ppn: 22_000 });
    const o = { ...t(), kunci: kunciBaru() };
    const a = await batalNama(p.id, f.id, PEMILIK, o);
    expect(a.ok, JSON.stringify(a)).toBe(true);
    const n = await jumlahFaktur();
    expect(await batalNama(p.id, f.id, PEMILIK, o)).toEqual({ ...a, ulangan: true });
    const f2 = await terimaOk(p.id, { dpp: 183_333, ppn: 22_000 });
    expect(await batalNama(p.id, f.id, PEMILIK, o)).toEqual({ ...a, ulangan: true });
    expect(await jumlahFaktur()).toBe(n + 1);
    expect(await berlaku(p.id)).toBe(f2.id);
  });

  it("packages/kontrak: the 'dibatalkan' payload takes an optional faktur_masukan_id (a uuid or null)", () => {
    const m = { versi: 1, pembelian_id: kunciBaru(), jenis: "dibatalkan", alasan: "Salah" };
    expect(MUATAN.catat_faktur_masukan!.safeParse(m).success).toBe(true);
    expect(MUATAN.catat_faktur_masukan!.safeParse({ ...m, faktur_masukan_id: kunciBaru() }).success).toBe(true);
    expect(MUATAN.catat_faktur_masukan!.safeParse({ ...m, faktur_masukan_id: null }).success).toBe(true);
    expect(MUATAN.catat_faktur_masukan!.safeParse({ ...m, faktur_masukan_id: "F-1" }).success).toBe(false);
  });
});

describe("packages/kontrak", () => {
  it("every accepted cek_faktur_masukan payload parses with MuatanCekFakturMasukan; a 'beda' without a note is refused by both", async () => {
    const r = await k.query("SELECT muatan FROM permintaan_aksi WHERE aksi = 'cek_faktur_masukan' AND hasil = 'ok'");
    expect(r.rows.length).toBeGreaterThan(10);
    for (const x of r.rows) expect(MUATAN.cek_faktur_masukan!.safeParse(x.muatan).success, JSON.stringify(x.muatan)).toBe(true);
    expect(MUATAN.cek_faktur_masukan!.safeParse({ versi: 1, faktur_masukan_id: kunciBaru(), hasil: "beda", catatan: " " }).success).toBe(false);
    expect(MUATAN.cek_faktur_masukan!.safeParse({ versi: 1, faktur_masukan_id: kunciBaru(), hasil: "ok" }).success).toBe(false);
  });
});
