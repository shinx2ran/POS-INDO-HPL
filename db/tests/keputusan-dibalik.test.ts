// [rev 3.12] A reversed document never keeps an active input-PPN decision (spec 4.6, 2.3.46): batalkan_pembelian,
// koreksi_pembelian (through _balik_pembelian) and batalkan_pembagian_ongkir write the `pembalikan` row of the
// document's active keputusan_ppn_masukan in the same action, dated the reversal's day, so VKeputusanPpn nets to 0
// over the period. putuskan_ppn_masukan itself still refuses a reversed document. Every name and figure is invented.
//
// Worked example (CV pkp, 12% on DPP 11/12, prices typed excluding PPN): 2 × 100,000 -> HJ 200,000, DPP 183,333,
// PPN bb(183,333·1200, 10000) = 22,000, total 222,000. `dibebankan` on 20 Jan: VKeputusanPpn +22,000 that day;
// batalkan_pembelian on 3 Feb: a `pembalikan` row of jumlah 22,000, biaya −22,000 on 3 Feb; Σ biaya = 0.
// TOKO2 (pkp from 1 March): 10 × 222,000 typed including PPN -> HJ 2,000,000, PPN 220,000; `dikreditkan` on
// 6 March: −220,000; batalkan on 8 March: +220,000. A PKP expedition's bill of 111,000 with PPN 11,000 (CV,
// ppn_ongkir_dikreditkan false, so its own flag is not creditable): `dikreditkan` −11,000, its reversal +11,000.
import { readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type DbUji } from "./hitung-bantu.ts";
import { BRG, CV, PEMILIK, SJ, TOKO2, W0, aksi, aksiOk, hitungBaris, isiUji, kunciBaru } from "./isi-uji.ts";
import { SUP, barangBaru, beli, muatanBeli, nomorBaru, setuju, siapkanBeli } from "./beli-bantu.ts";
import { pada } from "./opname-bantu.ts";

let db: DbUji;
let k: pg.Client;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
const JAN = "2027-01-05", JAN2 = "2027-01-20", FEB = "2027-02-03";
let A = { id: "", sj: "" };

const SKEMA = readFileSync(new URL("../../dataconnect/schema/schema.gql", import.meta.url), "utf8");
const VKEPUTUSAN = /type VKeputusanPpn @view\(sql: """([\s\S]*?)"""\)/.exec(SKEMA)![1]!;
/** VKeputusanPpn rows of one document, oldest first, with the date as text and the money as numbers. */
async function keputusan(dokumen: string): Promise<J[]> {
  const r = await k.query(`SELECT v.toko_id, v.tanggal::text AS tanggal, v.jenis, v.jumlah::bigint AS jumlah, v.biaya::bigint AS biaya,
      v.alasan, v.membalik_keputusan_id, v.dibuat_oleh, v.keputusan_id
    FROM (${VKEPUTUSAN}) v WHERE v.dokumen_id = $1 ORDER BY v.waktu, v.jenis <> 'pembalikan'`, [dokumen]);
  return r.rows.map((x) => ({ ...x, jumlah: Number(x.jumlah), biaya: Number(x.biaya) }));
}
const ringkas = (r: J[]) => r.map((y) => [y.tanggal, y.jenis, y.jumlah, y.biaya]);
const ok = (j: J) => {
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return j.data;
};

/** A CV purchase of 2 × 100,000 from the PKP supplier (PPN 22,000), dated 5 Jan. */
const beliCv = async () => ok(await beli(k, PEMILIK, CV, muatanBeli(SUP.pkp, A.id, A.sj, "2", 100000, { tanggal_nota: JAN, tanggal_terima: JAN }),
  pada("10:00", JAN))).pembelian as J;
const putuskan = async (toko: string, m: J, opsi = pada("09:00", JAN2)) =>
  ok(await aksiOk(k, PEMILIK, toko, "putuskan_ppn_masukan", { versi: 1, ...m }, opsi)).keputusan_ppn_masukan as J;
/** Asks the approval and runs batalkan_pembelian; returns the answer and the payload sent. */
async function batalkan(toko: string, id: string, opsi = pada("09:00", FEB), kunci = kunciBaru()): Promise<{ j: J; m: J }> {
  const s = await setuju(k, PEMILIK, toko, "batalkan_pembelian", {}, id, opsi);
  const m = { versi: 1, pembelian_id: id, alasan: "Nota salah", persetujuan_id: s };
  return { j: await aksiOk(k, PEMILIK, toko, "batalkan_pembelian", m, { ...opsi, kunci }), m };
}

beforeAll(async () => {
  db = await isiUji("keputusan_dibalik");
  k = db.klien;
  await siapkanBeli(k);
  A = await barangBaru(k, CV, { harga: 150000 });
  // TOKO2 becomes PKP on 2027-03-01
  await aksiOk(k, PEMILIK, TOKO2, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2027-03-01", pkp: true }, { waktu: W0 });
});
afterAll(async () => {
  await db?.tutup();
});

describe("a reversal undoes the document's active PPN decision in the same action", () => {
  it("batalkan_pembelian with a dibebankan decision: the undo on the reversal's day, Σ biaya 0; a replay writes no second undo", async () => {
    const p = await beliCv();
    expect(p).toMatchObject({ ppn: 22000, total: 222000, ppn_dapat_dikreditkan: true });
    const d = await putuskan(CV, { pembelian_id: p.id, jenis: "dibebankan", alasan: "Faktur tidak pernah diterima" });
    expect(ringkas(await keputusan(p.id))).toEqual([[JAN2, "dibebankan", 22000, 22000]]);
    const kunci = kunciBaru();
    const { j, m } = await batalkan(CV, p.id, pada("09:00", FEB), kunci);
    // the answer shape is unchanged
    expect(Object.keys(j.data).sort()).toEqual(["kredit_supplier", "pembalikan_id", "pembelian", "penyelesaian"]);
    const r = await keputusan(p.id);
    expect(ringkas(r)).toEqual([[JAN2, "dibebankan", 22000, 22000], [FEB, "pembalikan", 22000, -22000]]);
    expect(r[1]).toMatchObject({ toko_id: CV, membalik_keputusan_id: d.id, dibuat_oleh: PEMILIK, alasan: "pembelian dibalik" });
    expect(r.reduce((a, y) => a + y.biaya, 0)).toBe(0);
    // written by the reversal's own request, with an audit row
    const q = await k.query(`SELECT k.permintaan_aksi_id = p.id AS sama FROM keputusan_ppn_masukan k, permintaan_aksi p
      WHERE k.membalik_keputusan_id = $1 AND p.kunci = $2 AND p.aksi = 'batalkan_pembelian'`, [d.id, kunci]);
    expect(q.rows).toEqual([{ sama: true }]);
    expect(await hitungBaris(k, "log_audit", "tabel = 'keputusan_ppn_masukan' AND rekaman_id = $1", [r[1]!.keputusan_id])).toBe(1);
    // the replay answers the same and writes nothing
    const n = await hitungBaris(k, "keputusan_ppn_masukan");
    const ulang = await aksi(k, PEMILIK, CV, "batalkan_pembelian", m, { ...pada("09:05", FEB), kunci });
    expect(ulang).toMatchObject({ ok: true, data: j.data });
    expect(await hitungBaris(k, "keputusan_ppn_masukan")).toBe(n);
    // putuskan_ppn_masukan still refuses the reversed document, and there is nothing left to undo
    expect((await aksi(k, PEMILIK, CV, "putuskan_ppn_masukan", { versi: 1, pembelian_id: p.id, jenis: "pembalikan", keputusan_id: d.id,
      alasan: "x" }, pada("10:00", FEB))).kode).toBe("PEMBELIAN_SUDAH_DIBALIK");
    expect((await k.query("SELECT _kredit_ppn_efektif($1::uuid, NULL) AS e", [p.id])).rows[0].e).toBe(true);
  });

  it("koreksi_pembelian with a dibebankan decision: the old document's undo; the replacement starts with no decision", async () => {
    const p = await beliCv();
    const d = await putuskan(CV, { pembelian_id: p.id, jenis: "dibebankan", alasan: "Faktur tidak pernah diterima" });
    const pengganti = { ...muatanBeli(SUP.pkp, A.id, A.sj, "3", 100000, { nomor_nota: p.nomor_nota ?? nomorBaru(), tanggal_nota: JAN,
      tanggal_terima: JAN }), total_tampil: 333000 } as J;
    delete pengganti.versi;
    const s = await setuju(k, PEMILIK, CV, "koreksi_pembelian", { pengganti }, p.id, pada("09:30", FEB));
    const j = ok(await aksiOk(k, PEMILIK, CV, "koreksi_pembelian", { versi: 1, pembelian_id: p.id, alasan: "Qty salah", persetujuan_id: s,
      pengganti }, pada("09:30", FEB)));
    expect(Object.keys(j).sort()).toEqual(["kredit_supplier", "pembalikan_id", "pembelian_baru", "pembelian_lama", "pindahan"]);
    const r = await keputusan(p.id);
    expect(ringkas(r)).toEqual([[JAN2, "dibebankan", 22000, 22000], [FEB, "pembalikan", 22000, -22000]]);
    expect(r[1]).toMatchObject({ toko_id: CV, membalik_keputusan_id: d.id, dibuat_oleh: PEMILIK });
    expect(await keputusan(j.pembelian_baru.pembelian.id)).toEqual([]);
    expect((await k.query("SELECT _kredit_ppn_efektif($1::uuid, NULL) AS e", [j.pembelian_baru.pembelian.id])).rows[0].e).toBe(true);
  });

  it("TOKO2: batalkan_pembelian with a dikreditkan decision: +220,000 on the reversal's day, in TOKO2 only", async () => {
    const t = ok(await beli(k, PEMILIK, TOKO2, muatanBeli(SUP.pkp, BRG.cat, SJ.cat_kaleng, "10", 222000, { harga_termasuk_ppn: true,
      tanggal_nota: "2027-02-27", tanggal_terima: "2027-03-02" }), pada("10:00", "2027-03-05"))).pembelian as J;
    ok(await aksiOk(k, PEMILIK, TOKO2, "catat_faktur_masukan", { versi: 1, pembelian_id: t.id, jenis: "diterima", nomor_faktur: "0100002700000031",
      tanggal_faktur: "2027-03-02", dpp: 1833333, ppn: 220000 }, pada("10:10", "2027-03-05")));
    const d = await putuskan(TOKO2, { pembelian_id: t.id, jenis: "dikreditkan", alasan: "Konsultan setuju" }, pada("09:00", "2027-03-06"));
    const cv = await hitungBaris(k, "keputusan_ppn_masukan", "toko_id = $1", [CV]);
    await batalkan(TOKO2, t.id, pada("09:00", "2027-03-08"));
    const r = await keputusan(t.id);
    expect(ringkas(r)).toEqual([["2027-03-06", "dikreditkan", 220000, -220000], ["2027-03-08", "pembalikan", 220000, 220000]]);
    expect(r[1]).toMatchObject({ toko_id: TOKO2, membalik_keputusan_id: d.id });
    expect(await hitungBaris(k, "keputusan_ppn_masukan", "toko_id = $1", [CV])).toBe(cv);
  });

  it("batalkan_pembagian_ongkir with a dikreditkan decision: the bill's undo, Σ biaya 0", async () => {
    const p = ok(await beli(k, PEMILIK, CV, muatanBeli(SUP.non, A.id, A.sj, "4", 25000, { tanggal_nota: JAN, tanggal_terima: JAN }),
      pada("10:30", JAN))).pembelian as J;
    const eks = ok(await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "PT Ekspedisi Pkp Uji Balik", pkp: true,
      harga_termasuk_ppn: true, ekspedisi: true } }, pada("10:40", JAN))).supplier.id as string;
    const o = ok(await aksiOk(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: eks, nomor_tagihan: nomorBaru("EKS"),
      tanggal_tagihan: JAN, jumlah: 111000, ppn_tertera: 11000, metode: "qty", cara_bayar: "tempo", pembelian_id: [p.id] },
    pada("11:00", JAN))).pembagian_ongkir as J;
    expect(o).toMatchObject({ ppn_dikreditkan: false });
    const d = await putuskan(CV, { pembagian_ongkir_id: o.id, jenis: "dikreditkan", alasan: "Faktur ekspedisi diterima" });
    const s = await setuju(k, PEMILIK, CV, "batalkan_pembagian_ongkir", {}, o.id, pada("11:00", FEB));
    const j = ok(await aksiOk(k, PEMILIK, CV, "batalkan_pembagian_ongkir", { versi: 1, pembagian_ongkir_id: o.id, alasan: "Tagihan salah",
      persetujuan_id: s }, pada("11:00", FEB)));
    expect(Object.keys(j).sort()).toEqual(["kredit_supplier", "pembagian_ongkir", "pembalikan_id"]);
    const r = await keputusan(o.id);
    expect(ringkas(r)).toEqual([[JAN2, "dikreditkan", 11000, -11000], [FEB, "pembalikan", 11000, 11000]]);
    expect(r[1]).toMatchObject({ toko_id: CV, membalik_keputusan_id: d.id, dibuat_oleh: PEMILIK, alasan: "pembagian ongkir dibalik" });
    expect(r.reduce((a, y) => a + y.biaya, 0)).toBe(0);
  });

  it("a document without an active decision (none, or one already undone) writes no decision row", async () => {
    const p = await beliCv();
    const n = await hitungBaris(k, "keputusan_ppn_masukan");
    await batalkan(CV, p.id);
    expect(await hitungBaris(k, "keputusan_ppn_masukan")).toBe(n);
    const q = await beliCv();
    const d = await putuskan(CV, { pembelian_id: q.id, jenis: "dibebankan", alasan: "Faktur tidak pernah diterima" });
    await putuskan(CV, { pembelian_id: q.id, jenis: "pembalikan", keputusan_id: d.id, alasan: "Faktur ternyata ada" }, pada("10:00", JAN2));
    const m = await hitungBaris(k, "keputusan_ppn_masukan");
    await batalkan(CV, q.id);
    expect(await hitungBaris(k, "keputusan_ppn_masukan")).toBe(m);
    expect(ringkas(await keputusan(q.id))).toEqual([[JAN2, "dibebankan", 22000, 22000], [JAN2, "pembalikan", 22000, -22000]]);
  });
});
