// [rev 3.50] The realisation of a purchase order (decision 358; spec 4.6 "Purchase order", simpan_pembelian step 9a and
// 5a): simpan_pembelian and the Koreksi `pengganti` take po_id and per line po_baris_id. The database checks the PO
// (this store's, 'disetujui', same supplier and price basis) and each linked line (a line of that PO, same item and unit);
// a purchase that MATCHES (every line linked, qty within what is open, price at most the PO's, no money attached) needs
// no 'pembelian' approval from the admin or the senior; any difference needs it as before; the owner never does. Received
// = linked lines of ACTIVE purchases, so a reversal or a Koreksi gives the quantity back; a PO is 'selesai' when every
// line is fully received and opens again when a receipt is reversed. All under the store lock (the race test below).
// Every name and figure here is invented.
//
// Worked example (3.7, the CV PKP on 5 Jan 2027, 12% on DPP 11/12), excl. PPN:
//   4 lembar × 100,000 = 400,000; DPP bb(400,000·11, 12) = 366,667; PPN bb(366,667·1200, 10000) = 44,000;
//   total 444,000 (the trip receipt below; the same as hitung_pembelian of its line).
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUP, barangBaru, beli, jejak, muatanBeli, setuju, siapkanBeli, zodMenerima } from "./beli-bantu.ts";
import type { DbUji } from "./hitung-bantu.ts";
import { ADMIN, BRG, CV, type Jawaban, KASIR, type OpsiAksi, PEMILIK, SENIOR, SJ, TOKO2, aksi, aksiOk, aturAdminPenuh, isiUji,
  kunciBaru } from "./isi-uji.ts";
import { readFileSync } from "node:fs";

let db: DbUji;
let k: pg.Client;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

/** Increasing instants on 5 January 2027 from 11:00 WIB, one second apart. */
let detik = 0;
const t = (): OpsiAksi => ({ waktu: new Date(Date.parse("2027-01-05T04:00:00.000Z") + 1000 * detik++).toISOString() });
/** TOKO2 sells from 1 February 2027: instants on 3 February. */
let detik2 = 0;
const t2 = (): OpsiAksi => ({ waktu: new Date(Date.parse("2027-02-03T04:00:00.000Z") + 1000 * detik2++).toISOString() });
const AWAL = { waktu: "2026-11-20T03:00:00.000Z" };

const SKEMA = readFileSync(new URL("../../dataconnect/schema/schema.gql", import.meta.url), "utf8");
const sqlView = (nama: string) => new RegExp(`type ${nama} @view\\(sql: """([\\s\\S]*?)"""\\)`).exec(SKEMA)![1]!;

interface BarisPo { barang: string; sj: string; qty: string; harga: number }
const TRIP = (qty = "10", harga = 100_000): BarisPo => ({ barang: BRG.trip, sj: SJ.trip_lembar, qty, harga });
const KABEL = (qty = "100", harga = 7_000): BarisPo => ({ barang: BRG.kabel, sj: SJ.kabel_meter, qty, harga });

/**
 * An approved PO of `toko` (SUP.pkp, excl. PPN unless `lain` says otherwise). `oleh` ADMIN: saved by the admin and
 * approved by the owner (putuskan_po); PEMILIK: approved in the same action. Returns the PO answer.
 */
async function poDisetujui(baris: BarisPo[] = [TRIP()], lain: J = {}, oleh = ADMIN, toko = CV, opsi: () => OpsiAksi = t): Promise<J> {
  const m = { versi: 1, supplier_id: SUP.pkp, harga_termasuk_ppn: false, catatan: null,
    baris: baris.map((b) => ({ barang_id: b.barang, satuan_jual_id: b.sj, qty: b.qty, harga_satuan: b.harga })), ...lain };
  const j = await aksiOk(k, oleh, toko, "simpan_po", m, opsi());
  const po = j.data.pesanan_pembelian;
  if (oleh !== PEMILIK) await aksiOk(k, PEMILIK, toko, "putuskan_po", { versi: 1, po_id: po.id, keputusan: "disetujui" }, opsi());
  return po;
}

interface BarisTerima { pb: string | null; qty: string; harga: number; barang?: string; sj?: string }
/** A receipt payload of `po`: its supplier and price basis, each line linked to a PO line (or not: pb null). */
function muatanTerima(po: J, baris: BarisTerima[], lain: J = {}): J {
  const pertama = muatanBeli(po.supplier_id, BRG.trip, SJ.trip_lembar, "1", 0);
  return { ...pertama, harga_termasuk_ppn: po.harga_termasuk_ppn, po_id: po.id,
    baris: baris.map((b) => {
      const pl = (po.baris as J[]).find((x) => x.id === b.pb);
      return { barang_id: b.barang ?? pl?.barang_id ?? BRG.trip, satuan_jual_id: b.sj ?? pl?.satuan_jual_id ?? SJ.trip_lembar,
        qty: b.qty, harga_satuan: b.harga, po_baris_id: b.pb };
    }), ...lain };
}
/** The payload with its right total_tampil (from the database's TOTAL_BEDA answer to the same purchase without the PO
 *  links: a link changes no figure, and the PO checks come before the total). */
async function denganTotal(m: J, toko = CV, opsi: OpsiAksi = t()): Promise<J> {
  const tanpa = { ...m, po_id: undefined, baris: (m.baris as J[]).map((b) => ({ ...b, po_baris_id: undefined })), total_tampil: 1 };
  const j = await aksi(k, PEMILIK, toko, "simpan_pembelian", tanpa, opsi);
  expect(j.kode, JSON.stringify(j)).toBe("TOTAL_BEDA");
  return { ...m, total_tampil: j.rincian.total };
}
const simpan = (uid: string, m: J, toko = CV, opsi: OpsiAksi = t()) => aksi(k, uid, toko, "simpan_pembelian", m, opsi);
async function simpanOk(uid: string, m: J, toko = CV, opsi: OpsiAksi = t()): Promise<J> {
  const j = await simpan(uid, m, toko, opsi);
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return j.data;
}
const rincianDari = (m: J): J => {
  const r = { ...m };
  delete r.versi;
  delete r.persetujuan_id;
  return r;
};
const status = async (id: string): Promise<string | null> => (await k.query("SELECT _status_po($1::uuid) AS s", [id])).rows[0].s;
/** VPoBaris of a PO by urutan: [urutan, qty_diterima, qty_sisa]. */
async function vBaris(po: string): Promise<unknown[][]> {
  const r = await k.query(`SELECT v.* FROM (${sqlView("VPoBaris")}) v WHERE v.po_id = $1 ORDER BY v.urutan`, [po]);
  return r.rows.map((x) => [x.urutan, x.qty_diterima, x.qty_sisa]);
}
const pakai = async (persetujuan: string): Promise<number> =>
  (await k.query("SELECT count(*)::int AS n FROM permintaan_persetujuan WHERE kunci_pakai = $1", [persetujuan])).rows[0].n;
const balik = async (pembelian: string, opsi: OpsiAksi = t(), toko = CV): Promise<void> => {
  const s = await setuju(k, PEMILIK, toko, "batalkan_pembelian", {}, pembelian, opsi);
  await aksiOk(k, PEMILIK, toko, "batalkan_pembelian", { versi: 1, pembelian_id: pembelian, alasan: "Barang dikembalikan", persetujuan_id: s }, opsi);
};

/** The owner's Koreksi of `pembelian` with `pengganti` (a purchase payload; versi is dropped), approved for exactly it. */
async function koreksi(pembelian: string, pengganti: J, toko = CV): Promise<Jawaban> {
  const p = { ...pengganti };
  delete p.versi;
  const s = await setuju(k, PEMILIK, toko, "koreksi_pembelian", { pengganti: p }, pembelian, t());
  return aksi(k, PEMILIK, toko, "koreksi_pembelian", { versi: 1, pembelian_id: pembelian, alasan: "Qty salah", persetujuan_id: s,
    pengganti: p }, t());
}

/** hitung_pembelian (3.7) of `baris` ({qty, isi, harga_satuan}) with the store's tax settings on `tanggal`. */
async function hitung(toko: string, tanggal: string, supplierPkp: boolean, incl: boolean, baris: J[]): Promise<J> {
  const r = await k.query(`SELECT hitung_pembelian(jsonb_build_object('pajak', jsonb_build_object('pkp', coalesce(p.pkp, false),
      'aturan_pembulatan', p.aturan_pembulatan, 'tarif_ppn_bp', p.tarif_ppn_bp, 'dpp_pembilang', p.dpp_pembilang,
      'dpp_penyebut', p.dpp_penyebut), 'supplier_pkp', $3::boolean, 'harga_termasuk_ppn', $4::boolean, 'baris', $5::jsonb)) AS h
    FROM _pengaturan_pajak_berlaku($1::uuid, $2::date) p`, [toko, tanggal, supplierPkp, incl, JSON.stringify(baris)]);
  return r.rows[0].h;
}

beforeAll(async () => {
  db = await isiUji("po_terima");
  k = db.klien;
  await siapkanBeli(k);
  await aturAdminPenuh(k, CV, true, AWAL);
}, 120_000);
afterAll(async () => {
  await db?.tutup();
});

describe("a matching receipt: the admin saves it without an approval; the PO follows what is received", () => {
  it("partial receipt, the rest, selesai; a further receipt PO_TIDAK_TERBUKA; a reversal opens the PO again", async () => {
    const po = await poDisetujui([TRIP("10", 100_000), KABEL("100", 7_000)]);
    const [pTrip, pKabel] = po.baris.map((b: J) => b.id as string);
    // 4 of 10 lembar at the PO price, and all 100 m of kabel cheaper than ordered: matches, no persetujuan_id
    const m1 = await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "4", harga: 100_000 }, { pb: pKabel, qty: "100", harga: 6_500 }]));
    const d1 = await simpanOk(ADMIN, m1);
    expect(d1.po).toEqual({ id: po.id, nomor: po.nomor, status: "disetujui", cocok: true });
    expect(d1.pembelian.po_id).toBe(po.id);
    expect(d1.pembelian.baris.map((b: J) => b.po_baris_id)).toEqual([pTrip, pKabel]);
    expect((await k.query("SELECT dibuat_oleh, po_id FROM pembelian WHERE id = $1", [d1.pembelian.id])).rows[0])
      .toEqual({ dibuat_oleh: ADMIN, po_id: po.id });
    const au = (await k.query(`SELECT sesudah FROM log_audit WHERE tabel = 'pembelian' AND rekaman_id = $1`, [d1.pembelian.id])).rows[0].sesudah;
    expect(au).toMatchObject({ po_id: po.id, po_cocok: true, persetujuan_id: null });
    expect(await vBaris(po.id)).toEqual([[1, "4.000", "6.000"], [2, "100.000", "0.000"]]);
    // the rest of the trip: selesai
    const d2 = await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "6", harga: 100_000 }])));
    expect(d2.po).toMatchObject({ status: "selesai", cocok: true });
    expect(await status(po.id)).toBe("selesai");
    // a fully received PO takes no further receipt, not even the owner's
    const a = await jejak(k);
    for (const uid of [ADMIN, PEMILIK]) {
      expect(await simpan(uid, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "1", harga: 100_000 }]))))
        .toMatchObject({ ok: false, kode: "PO_TIDAK_TERBUKA", rincian: { po_id: po.id, status: "selesai" } });
    }
    expect(await jejak(k)).toEqual(a);
    // the owner reverses the second receipt: the PO is open again with 6 lembar to come
    await balik(d2.pembelian.id);
    expect(await status(po.id)).toBe("disetujui");
    expect(await vBaris(po.id)).toEqual([[1, "4.000", "6.000"], [2, "100.000", "0.000"]]);
    // received, so it cannot be cancelled; it can be closed, and a closed PO refuses a receipt
    expect(await aksi(k, ADMIN, CV, "batalkan_po", { versi: 1, po_id: po.id, alasan: "Tidak jadi" }, t()))
      .toMatchObject({ ok: false, kode: "PO_SUDAH_DITERIMA", rincian: { po_id: po.id, status: "disetujui" } });
    await aksiOk(k, ADMIN, CV, "tutup_po", { versi: 1, po_id: po.id, alasan: "Sisa tidak dikirim" }, t());
    expect(await simpan(ADMIN, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "1", harga: 100_000 }]))))
      .toMatchObject({ ok: false, kode: "PO_TIDAK_TERBUKA", rincian: { po_id: po.id, status: "ditutup" } });
    expect(await vBaris(po.id)).toEqual([[1, "4.000", "6.000"], [2, "100.000", "0.000"]]);
  });

  it("money: the receipt's figures are hitung_pembelian of its lines (worked example 444,000); the PO estimate is hitung_pembelian of the PO lines", async () => {
    const po = await poDisetujui([TRIP("10", 100_000), KABEL("40", 7_000)]);
    const hPo = await hitung(CV, "2027-01-05", true, false, [{ qty: "10", isi: "1", harga_satuan: 100_000 }, { qty: "40", isi: "1", harga_satuan: 7_000 }]);
    expect(po.total).toBe(Number(hPo.total));
    // 10 × 100,000 → 1,110,000; 40 × 7,000 = 280,000, DPP 256,667, PPN 30,800 → 310,800
    expect(po.total).toBe(1_420_800);
    // a matching receipt of 4 lembar: the purchase is computed as any purchase (the PO changes no figure)
    const d = await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: po.baris[0].id, qty: "4", harga: 100_000 }])));
    expect(d.po).toMatchObject({ cocok: true, status: "disetujui" });
    const h = await hitung(CV, "2027-01-05", true, false, [{ qty: "4", isi: "1", harga_satuan: 100_000 }]);
    for (const f of ["harga_jual", "ppn", "pembulatan_pajak", "total", "dasar_biaya", "nilai_stok", "pembulatan_nilai"]) {
      expect([f, d.pembelian[f]]).toEqual([f, Number(h[f])]);
    }
    expect(d.pembelian).toMatchObject({ harga_jual: 400_000, ppn: 44_000, total: 444_000, sisa_utang: 444_000 });
    expect(d.pembelian.baris).toEqual([expect.objectContaining({ qty_dasar: "4.000", biaya_satuan: Number(h.baris[0].biaya_satuan),
      po_baris_id: po.baris[0].id })]);
    const l = (await k.query("SELECT qty_masuk::text AS q, biaya_satuan::int AS b FROM lapisan_stok WHERE id = $1",
      [d.pembelian.baris[0].lapisan_stok_id])).rows[0];
    expect(l).toEqual({ q: "4.000", b: Number(h.baris[0].biaya_satuan) });
  });

  it("the senior with pembelian_oleh_senior saves a matching receipt without an approval; without the setting PERAN_TIDAK_BOLEH; a kasir never", async () => {
    const po = await poDisetujui([TRIP("5", 100_000)]);
    const m = await denganTotal(muatanTerima(po, [{ pb: po.baris[0].id, qty: "2", harga: 100_000 }]));
    expect(await simpan(SENIOR, m)).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "pembelian_oleh_senior" } });
    expect((await simpan(KASIR, m)).kode).toBe("PERAN_TIDAK_BOLEH");
    await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, pembelian_oleh_senior: true }, t());
    try {
      const d = await simpanOk(SENIOR, m);
      expect(d.po).toMatchObject({ id: po.id, cocok: true });
      // a difference still needs the owner's approval
      expect(await simpan(SENIOR, await denganTotal(muatanTerima(po, [{ pb: po.baris[0].id, qty: "4", harga: 100_000 }]))))
        .toMatchObject({ ok: false, kode: "PO_TIDAK_COCOK", rincian: { kolom: "qty", baris: 1, po_id: po.id, perlu_persetujuan: true } });
    } finally {
      await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, pembelian_oleh_senior: false }, t());
    }
  });
});

describe("a difference needs the owner's 'pembelian' approval (the admin); the owner never needs one", () => {
  it("more than is open, a higher price, a line not in the PO, two lines over one PO line, money attached: PO_TIDAK_COCOK {perlu_persetujuan}; nothing written", async () => {
    const po = await poDisetujui([TRIP("10", 100_000), KABEL("50", 7_000)]);
    const [pTrip, pKabel] = po.baris.map((b: J) => b.id as string);
    const kasus: [BarisTerima[], J, J][] = [
      [[{ pb: pTrip, qty: "11", harga: 100_000 }], {}, { kolom: "qty", baris: 1 }],
      [[{ pb: pKabel, qty: "10", harga: 7_000 }, { pb: pTrip, qty: "1", harga: 100_001 }], {}, { kolom: "harga_satuan", baris: 2 }],
      [[{ pb: pTrip, qty: "1", harga: 100_000 }, { pb: null, qty: "3", harga: 150_000, barang: BRG.trip, sj: SJ.trip_lembar }], {},
        { kolom: "po_baris_id", baris: 2 }],
      [[{ pb: pTrip, qty: "6", harga: 100_000 }, { pb: pTrip, qty: "5", harga: 90_000 }], {}, { kolom: "qty", baris: 2 }],
      [[{ pb: pTrip, qty: "1", harga: 100_000 }], { cara_bayar: "tunai", bayar: { tempat: "rekening", jumlah: 1_000 } }, { kolom: "bayar", baris: null }],
    ];
    const a = await jejak(k);
    for (const [baris, lain, beda] of kasus) {
      const m = await denganTotal(muatanTerima(po, baris, lain));
      expect(await simpan(ADMIN, m)).toMatchObject({ ok: false, kode: "PO_TIDAK_COCOK",
        rincian: { ...beda, po_id: po.id, perlu_persetujuan: true } });
    }
    expect(await jejak(k)).toEqual(a);
    expect(await vBaris(po.id)).toEqual([[1, "0.000", "10.000"], [2, "0.000", "50.000"]]);
  });

  it("the owner's approval of exactly that payload saves it (cocok false, the approval used once); a changed payload PERSETUJUAN_TIDAK_COCOK", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)]);
    const pTrip = po.baris[0].id as string;
    const m = await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "12", harga: 101_000 }]));
    const s = await setuju(k, ADMIN, CV, "pembelian", rincianDari(m), null, t());
    expect(await simpan(ADMIN, { ...m, catatan: "diubah", persetujuan_id: s }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK" });
    const d = await simpanOk(ADMIN, { ...m, persetujuan_id: s });
    expect(d.po).toEqual({ id: po.id, nomor: po.nomor, status: "selesai", cocok: false });
    expect(await pakai(s)).toBe(1);
    expect(await vBaris(po.id)).toEqual([[1, "12.000", "0.000"]]);
    const au = (await k.query(`SELECT sesudah FROM log_audit WHERE tabel = 'pembelian' AND rekaman_id = $1`, [d.pembelian.id])).rows[0].sesudah;
    expect(au).toMatchObject({ po_id: po.id, po_cocok: false, persetujuan_id: s });
  });

  it("an approval sent with a matching purchase is not used (it stays unused); the purchase saves as matching", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)]);
    const m = await denganTotal(muatanTerima(po, [{ pb: po.baris[0].id, qty: "3", harga: 100_000 }]));
    const s = await setuju(k, ADMIN, CV, "pembelian", rincianDari(m), null, t());
    const d = await simpanOk(ADMIN, { ...m, persetujuan_id: s });
    expect(d.po).toMatchObject({ cocok: true });
    expect(await pakai(s)).toBe(0);
  });

  it("the owner saves a difference without any approval (more than ordered, a line not in the PO)", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)], {}, PEMILIK);
    const d = await simpanOk(PEMILIK, await denganTotal(muatanTerima(po, [{ pb: po.baris[0].id, qty: "15", harga: 120_000 },
      { pb: null, qty: "2", harga: 7_000, barang: BRG.kabel, sj: SJ.kabel_meter }])));
    expect(d.po).toMatchObject({ status: "selesai", cocok: false });
    expect(d.pembelian.baris.map((b: J) => b.po_baris_id)).toEqual([po.baris[0].id, null]);
    expect(await vBaris(po.id)).toEqual([[1, "15.000", "0.000"]]);
  });
});

describe("refusals that no approval lifts: the PO, its supplier, price basis and lines (nothing written)", () => {
  it("unknown PO, another store's PO, a waiting, rejected or cancelled PO", async () => {
    const lain = await poDisetujui([{ barang: BRG.cat, sj: SJ.cat_kaleng, qty: "2", harga: 150_000 }], {}, PEMILIK, TOKO2, t2);
    const tunggu = (await aksiOk(k, ADMIN, CV, "simpan_po", { versi: 1, supplier_id: SUP.pkp, harga_termasuk_ppn: false,
      baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "5", harga_satuan: 100_000 }] }, t())).data.pesanan_pembelian;
    const tolak = (await aksiOk(k, ADMIN, CV, "simpan_po", { versi: 1, supplier_id: SUP.pkp, harga_termasuk_ppn: false,
      baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "5", harga_satuan: 100_000 }] }, t())).data.pesanan_pembelian;
    await aksiOk(k, PEMILIK, CV, "putuskan_po", { versi: 1, po_id: tolak.id, keputusan: "ditolak" }, t());
    const batal = await poDisetujui([TRIP("5")]);
    await aksiOk(k, ADMIN, CV, "batalkan_po", { versi: 1, po_id: batal.id, alasan: "Tidak jadi" }, t());
    const a = await jejak(k);
    const baris = (po: J) => [{ pb: po.baris[0].id, qty: "1", harga: 100_000, barang: BRG.trip, sj: SJ.trip_lembar }];
    for (const uid of [ADMIN, PEMILIK]) {
      const hilang = { ...tunggu, id: "00000000-0000-4000-8000-00000000abcd" };
      expect(await simpan(uid, await denganTotal(muatanTerima(hilang, baris(tunggu)))))
        .toMatchObject({ kode: "PO_TIDAK_DITEMUKAN", rincian: { po_id: hilang.id } });
      expect(await simpan(uid, await denganTotal(muatanTerima({ ...lain, supplier_id: SUP.pkp, harga_termasuk_ppn: false }, baris(lain)))))
        .toMatchObject({ kode: "PO_TIDAK_DITEMUKAN", rincian: { po_id: lain.id } });
      for (const [po, st] of [[tunggu, "menunggu"], [tolak, "ditolak"], [batal, "dibatalkan"]] as const) {
        expect(await simpan(uid, await denganTotal(muatanTerima(po, baris(po)))))
          .toMatchObject({ kode: "PO_TIDAK_TERBUKA", rincian: { po_id: po.id, status: st } });
      }
    }
    expect(await jejak(k)).toEqual(a);
  });

  it("another supplier, another price basis; a line of another PO, of another item, or in another unit", async () => {
    const po = await poDisetujui([TRIP("10", 100_000), KABEL("10", 7_000)]);
    const [pTrip, pKabel] = po.baris.map((b: J) => b.id as string);
    const poLain = await poDisetujui([TRIP("10", 100_000)]);
    const a = await jejak(k);
    for (const uid of [ADMIN, PEMILIK]) {
      expect(await simpan(uid, await denganTotal(muatanTerima({ ...po, supplier_id: SUP.non }, [{ pb: pTrip, qty: "1", harga: 100_000 }]))))
        .toMatchObject({ kode: "PO_TIDAK_COCOK", rincian: { kolom: "supplier_id", baris: null, po_id: po.id } });
      // the price basis: the same lines with prices incl. PPN against a PO excl. PPN
      expect(await simpan(uid, await denganTotal(muatanTerima({ ...po, harga_termasuk_ppn: true }, [{ pb: pTrip, qty: "1", harga: 100_000 }]))))
        .toMatchObject({ kode: "PO_TIDAK_COCOK", rincian: { kolom: "harga_termasuk_ppn", baris: null, po_id: po.id } });
      expect(await simpan(uid, await denganTotal(muatanTerima(po, [{ pb: pKabel, qty: "1", harga: 7_000 },
        { pb: poLain.baris[0].id, qty: "1", harga: 100_000, barang: BRG.trip, sj: SJ.trip_lembar }]))))
        .toMatchObject({ kode: "PO_TIDAK_COCOK", rincian: { kolom: "po_baris_id", baris: 2, po_id: po.id } });
      expect(await simpan(uid, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "1", harga: 7_000, barang: BRG.kabel, sj: SJ.kabel_meter }]))))
        .toMatchObject({ kode: "PO_TIDAK_COCOK", rincian: { kolom: "po_baris_id", baris: 1 } });
      // the unit: an ikat of trip (isi 10?) against the PO's lembar line
      expect(await simpan(uid, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "1", harga: 100_000, sj: SJ.trip_ikat }]))))
        .toMatchObject({ kode: "PO_TIDAK_COCOK", rincian: { kolom: "po_baris_id", baris: 1 } });
    }
    expect(await jejak(k)).toEqual(a);
  });

  it("payload: po_baris_id without po_id, a po_id or po_baris_id that is not a uuid: MUATAN_TIDAK_VALID {kolom}", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)]);
    const m = muatanTerima(po, [{ pb: po.baris[0].id, qty: "1", harga: 100_000 }], { total_tampil: 111_000 });
    expect(await simpan(PEMILIK, { ...m, po_id: null })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "baris[1].po_baris_id" } });
    expect(await simpan(PEMILIK, { ...m, po_id: "bukan-uuid" })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "po_id" } });
    expect(await simpan(PEMILIK, { ...m, baris: [{ ...m.baris[0], po_baris_id: 7 }] }))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "baris[1].po_baris_id" } });
  });
});

describe("reversal and Koreksi give the quantity back; the replacement may link the same PO lines", () => {
  it("a Koreksi of a receipt: the old lines stop counting, the replacement's count; po_id written on the replacement", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)]);
    const pTrip = po.baris[0].id as string;
    const d = await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "7", harga: 100_000 }])));
    expect(d.po.status).toBe("disetujui");
    // the owner corrects the quantity to 9: the old 7 is given back first, so the PO is open for the replacement
    // ([rev 3.50] decision 371: a Koreksi may keep or raise what the PO received, never lower it)
    const pengganti = await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "9", harga: 100_000 }]));
    delete pengganti.versi;
    const s = await setuju(k, PEMILIK, CV, "koreksi_pembelian", { pengganti }, d.pembelian.id, t());
    const j = await aksiOk(k, PEMILIK, CV, "koreksi_pembelian", { versi: 1, pembelian_id: d.pembelian.id, alasan: "Qty salah",
      persetujuan_id: s, pengganti }, t());
    expect(j.data.pembelian_baru.po).toEqual({ id: po.id, nomor: po.nomor, status: "disetujui", cocok: true });
    expect(j.data.pembelian_baru.pembelian.po_id).toBe(po.id);
    expect(await vBaris(po.id)).toEqual([[1, "9.000", "1.000"]]);
    // [rev 3.50] (decision 362) a Koreksi of a receipt of a closed PO is still possible: it keeps the link, and the closed
    // PO is a difference (cocok false) that the owner's Koreksi approval covers; the PO stays closed
    await aksiOk(k, PEMILIK, CV, "tutup_po", { versi: 1, po_id: po.id, alasan: "Sisa tidak dikirim" }, t());
    const baru = j.data.pembelian_baru.pembelian.id as string;
    const j2 = await koreksi(baru, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "10", harga: 100_000 }])));
    expect(j2.ok, JSON.stringify(j2)).toBe(true);
    expect(j2.data.pembelian_baru.po).toEqual({ id: po.id, nomor: po.nomor, status: "ditutup", cocok: false });
    expect(await vBaris(po.id)).toEqual([[1, "10.000", "0.000"]]);
  });

  it("a reversed receipt lets the PO be cancelled again", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)]);
    const d = await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: po.baris[0].id, qty: "2", harga: 100_000 }])));
    expect((await aksi(k, ADMIN, CV, "batalkan_po", { versi: 1, po_id: po.id, alasan: "Tidak jadi" }, t())).kode).toBe("PO_SUDAH_DITERIMA");
    await balik(d.pembelian.id);
    expect(await vBaris(po.id)).toEqual([[1, "0.000", "10.000"]]);
    await aksiOk(k, ADMIN, CV, "batalkan_po", { versi: 1, po_id: po.id, alasan: "Tidak jadi" }, t());
    expect(await status(po.id)).toBe("dibatalkan");
  });
});

describe("[rev 3.50] review fixes: the supplier's PKP, the unit's isi and the nota date are part of the match (decisions 359-361)", () => {
  it("F1: a PO of a non-PKP supplier that is PKP at the receipt: PO_TIDAK_COCOK {supplier_pkp} for the admin; the owner's approval saves it", async () => {
    const sup = (await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "Toko Ganti Status Uji",
      pkp: false, harga_termasuk_ppn: false, tempo_hari: 14 } }, t())).data.supplier.id as string;
    const po = await poDisetujui([TRIP("10", 100_000)], { supplier_id: sup });
    expect(po.total).toBe(1_000_000);
    expect(po.supplier_pkp).toBe(false);
    expect((await k.query("SELECT supplier_pkp FROM pesanan_pembelian WHERE id = $1", [po.id])).rows[0].supplier_pkp).toBe(false);
    await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: sup, pkp: true, npwp: "0123456789012399" } }, t());
    const m = await denganTotal(muatanTerima(po, [{ pb: po.baris[0].id, qty: "10", harga: 100_000 }]));
    expect(m.total_tampil).toBe(1_110_000);
    const a = await jejak(k);
    expect(await simpan(ADMIN, m)).toMatchObject({ ok: false, kode: "PO_TIDAK_COCOK",
      rincian: { kolom: "supplier_pkp", baris: null, po_id: po.id, perlu_persetujuan: true } });
    expect(await jejak(k)).toEqual(a);
    const s = await setuju(k, ADMIN, CV, "pembelian", rincianDari(m), null, t());
    const d = await simpanOk(ADMIN, { ...m, persetujuan_id: s });
    expect(d.po).toMatchObject({ id: po.id, cocok: false, status: "selesai" });
    expect(d.pembelian.total).toBe(1_110_000);
  });

  it("F2: the PO line keeps its isi; a unit whose isi changed since is a difference (kolom isi); VPoBaris counts in the PO's unit", async () => {
    const b = await barangBaru(k, CV, { satuan: "lembar" });
    await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: b.id }, satuan: [{ id: null, satuan: "ikat", isi: "10" }] }, t());
    const ikat = (await k.query("SELECT id FROM satuan_jual WHERE barang_id = $1 AND satuan = 'ikat'", [b.id])).rows[0].id as string;
    const po = await poDisetujui([{ barang: b.id, sj: ikat, qty: "2", harga: 900_000 }]);
    expect(po.baris[0]).toMatchObject({ qty: "2.000", qty_dasar: "20.000", isi: "10.000" });
    // the owner makes an ikat 5 lembar: 4 ikat at the PO's price per ikat is the same 20 lembar at twice the price per lembar
    await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: b.id }, satuan: [{ id: ikat, satuan: "ikat", isi: "5" }] }, t());
    const m = await denganTotal(muatanTerima(po, [{ pb: po.baris[0].id, qty: "4", harga: 900_000 }]));
    expect(m.total_tampil).toBe(3_996_000);
    const a = await jejak(k);
    expect(await simpan(ADMIN, m)).toMatchObject({ ok: false, kode: "PO_TIDAK_COCOK",
      rincian: { kolom: "isi", baris: 1, po_id: po.id, perlu_persetujuan: true } });
    expect(await jejak(k)).toEqual(a);
    // the owner receives 2 ikat of 5 (10 lembar): one ikat of the PO's 10 received, one open; the open check stays in base units
    const d = await simpanOk(PEMILIK, await denganTotal(muatanTerima(po, [{ pb: po.baris[0].id, qty: "2", harga: 900_000 }])));
    expect(d.po).toMatchObject({ status: "disetujui", cocok: false });
    expect(await vBaris(po.id)).toEqual([[1, "1.000", "1.000"]]);
    const v = (await k.query(`SELECT v.isi, v.qty_dasar_diterima, v.qty_dasar_sisa FROM (${sqlView("VPoBaris")}) v WHERE v.po_id = $1`, [po.id])).rows;
    expect(v).toEqual([{ isi: "10.000", qty_dasar_diterima: "10.000", qty_dasar_sisa: "10.000" }]);
  });

  it("F3: a nota dated before the PO is a difference (kolom tanggal_nota); the PO's own date matches", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)]);
    expect(po.tanggal).toBe("2027-01-05");
    const a = await jejak(k);
    expect(await simpan(ADMIN, await denganTotal(muatanTerima(po, [{ pb: po.baris[0].id, qty: "1", harga: 100_000 }],
      { tanggal_nota: "2027-01-04", tanggal_terima: "2027-01-05" })))).toMatchObject({ ok: false, kode: "PO_TIDAK_COCOK",
      rincian: { kolom: "tanggal_nota", baris: null, po_id: po.id, perlu_persetujuan: true } });
    expect(await jejak(k)).toEqual(a);
    const d = await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: po.baris[0].id, qty: "1", harga: 100_000 }],
      { tanggal_nota: "2027-01-05", tanggal_terima: "2027-01-05" })));
    expect(d.po).toMatchObject({ cocok: true });
  });
});

describe("[rev 3.50] review fix F4: a Koreksi keeps the PO link of the purchase it replaces (decision 362)", () => {
  it("a Koreksi keeping the link: the quantity is not counted twice and the PO stays selesai", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)]);
    const d = await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: po.baris[0].id, qty: "10", harga: 100_000 }])));
    expect(d.po.status).toBe("selesai");
    const j = await koreksi(d.pembelian.id, await denganTotal(muatanTerima(po, [{ pb: po.baris[0].id, qty: "10", harga: 95_000 }])));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.pembelian_baru.po).toEqual({ id: po.id, nomor: po.nomor, status: "selesai", cocok: true });
    expect(await vBaris(po.id)).toEqual([[1, "10.000", "0.000"]]);
    expect((await k.query(`SELECT count(*)::int AS n FROM pembelian b WHERE b.po_id = $1 AND b.jenis = 'pembelian'
      AND NOT EXISTS (SELECT 1 FROM pembelian r WHERE r.membalik_pembelian_id = b.id)`, [po.id])).rows[0].n).toBe(1);
  });

  it("a Koreksi that drops the PO, adds one, or unlinks a linked line: MUATAN_TIDAK_VALID {kolom}; nothing written", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)]);
    const d = await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: po.baris[0].id, qty: "10", harga: 100_000 }])));
    // the screen's replacement without po_id (the review's repro)
    const tanpa = await denganTotal(muatanBeli(SUP.pkp, BRG.trip, SJ.trip_lembar, "10", 100_000));
    expect(await koreksi(d.pembelian.id, tanpa)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pengganti.po_id" } });
    // the same PO, the line unlinked
    const lepas = await denganTotal(muatanTerima(po, [{ pb: null, qty: "10", harga: 100_000, barang: BRG.trip, sj: SJ.trip_lembar }]));
    expect(await koreksi(d.pembelian.id, lepas)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID",
      rincian: { kolom: "pengganti.po_baris_id", po_baris_id: po.baris[0].id, diterima_sebelum: "10", diterima_sesudah: "0" } });
    expect(await status(po.id)).toBe("selesai");
    expect(await vBaris(po.id)).toEqual([[1, "10.000", "0.000"]]);
    // so the admin cannot receive the same goods again without an approval
    expect(await simpan(ADMIN, await denganTotal(muatanTerima(po, [{ pb: po.baris[0].id, qty: "10", harga: 100_000 }]))))
      .toMatchObject({ ok: false, kode: "PO_TIDAK_TERBUKA", rincian: { status: "selesai" } });
    // a purchase without a PO is not linked to one by a Koreksi
    const po2 = await poDisetujui([TRIP("10", 100_000)]);
    const tanpaPo = await simpanOk(PEMILIK, await denganTotal(muatanBeli(SUP.pkp, BRG.trip, SJ.trip_lembar, "3", 100_000)));
    expect(await koreksi(tanpaPo.pembelian.id, await denganTotal(muatanTerima(po2, [{ pb: po2.baris[0].id, qty: "3", harga: 100_000 }]))))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pengganti.po_id" } });
    expect(await vBaris(po2.id)).toEqual([[1, "0.000", "10.000"]]);
  });

  it("the review's scenario: after a Koreksi, the admin's further matching receipt cannot take more than the PO", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)]);
    const pTrip = po.baris[0].id as string;
    const d = await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "10", harga: 100_000 }])));
    // [rev 3.50] (decision 371) 10 -> 8 would open the PO line again: refused (cancel and enter again instead)
    expect(await koreksi(d.pembelian.id, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "8", harga: 100_000 }]))))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pengganti.po_baris_id", po_baris_id: pTrip,
        diterima_sebelum: "10", diterima_sesudah: "8" } });
    expect(await vBaris(po.id)).toEqual([[1, "10.000", "0.000"]]);
    expect(await simpan(ADMIN, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "2", harga: 100_000 }]))))
      .toMatchObject({ ok: false, kode: "PO_TIDAK_TERBUKA", rincian: { status: "selesai" } });
  });

  it("a Koreksi of a receipt of a PO still selesai after the reversal (another receipt filled it): allowed, a difference (cocok false)", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)], {}, PEMILIK);
    const pTrip = po.baris[0].id as string;
    const a = await simpanOk(PEMILIK, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "2", harga: 100_000 }])));
    const b = await simpanOk(PEMILIK, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "10", harga: 100_000 }])));
    expect(b.po).toMatchObject({ status: "selesai", cocok: false });
    // [rev 3.50] (decision 371) 2 -> 1 lowers what the over-received line received (12 -> 11): refused
    expect(await koreksi(a.pembelian.id, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "1", harga: 100_000 }]))))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pengganti.po_baris_id", po_baris_id: pTrip,
        diterima_sebelum: "12", diterima_sesudah: "11" } });
    // the same 2 at another price: the line still received 12
    const j = await koreksi(a.pembelian.id, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "2", harga: 95_000 }])));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.pembelian_baru.po).toEqual({ id: po.id, nomor: po.nomor, status: "selesai", cocok: false });
    expect(await vBaris(po.id)).toEqual([[1, "12.000", "0.000"]]);
  });
});

describe("[rev 3.50] re-check fixes: a Koreksi lowers a PO's received quantity only by holding less of the item (decisions 367-368)", () => {
  /** jejak without log_audit: the Koreksi's approval request is logged before the action's refusal */
  const tanpaAudit = async () => {
    const { log_audit: _l, ...r } = await jejak(k);
    return r;
  };
  it("G1: a replacement keeping only part of the quantity linked (1 linked + 9 unlinked of 10): MUATAN_TIDAK_VALID; the admin cannot receive 9 more", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)]);
    const pTrip = po.baris[0].id as string;
    const d = await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "10", harga: 100_000 }])));
    expect(d.po.status).toBe("selesai");
    const pecah = await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "1", harga: 100_000 },
      { pb: null, qty: "9", harga: 100_000, barang: BRG.trip, sj: SJ.trip_lembar }]));
    const a = await tanpaAudit();
    // [rev 3.50] (decision 371) the refusal names the PO line whose received quantity would fall, with it before and after
    expect(await koreksi(d.pembelian.id, pecah)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID",
      rincian: { kolom: "pengganti.po_baris_id", po_baris_id: pTrip, diterima_sebelum: "10", diterima_sesudah: "1" } });
    expect(await tanpaAudit()).toEqual(a);
    expect(await status(po.id)).toBe("selesai");
    expect(await vBaris(po.id)).toEqual([[1, "10.000", "0.000"]]);
    expect(await simpan(ADMIN, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "9", harga: 100_000 }]))))
      .toMatchObject({ ok: false, kode: "PO_TIDAK_TERBUKA", rincian: { status: "selesai" } });
  });

  it("G1: a Koreksi that holds less (10 -> 7, all linked) is refused (decision 371); one that holds more keeps the PO's quantity linked", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)]);
    const pTrip = po.baris[0].id as string;
    const d = await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "10", harga: 100_000 }])));
    const a = await tanpaAudit();
    expect(await koreksi(d.pembelian.id, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "7", harga: 100_000 }]))))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pengganti.po_baris_id", po_baris_id: pTrip,
        diterima_sebelum: "10", diterima_sesudah: "7" } });
    expect(await tanpaAudit()).toEqual(a);
    expect(await vBaris(po.id)).toEqual([[1, "10.000", "0.000"]]);
    // holding more than before: the old 10 stay linked, the extra 2 may be unlinked (a difference the owner's approval covers)
    const po2 = await poDisetujui([TRIP("10", 100_000)]);
    const p2 = po2.baris[0].id as string;
    const e = await simpanOk(ADMIN, await denganTotal(muatanTerima(po2, [{ pb: p2, qty: "10", harga: 100_000 }])));
    const j2 = await koreksi(e.pembelian.id, await denganTotal(muatanTerima(po2, [{ pb: p2, qty: "10", harga: 100_000 },
      { pb: null, qty: "2", harga: 100_000, barang: BRG.trip, sj: SJ.trip_lembar }])));
    expect(j2.ok, JSON.stringify(j2)).toBe(true);
    expect(j2.data.pembelian_baru.po).toMatchObject({ status: "selesai", cocok: false });
    expect(await vBaris(po2.id)).toEqual([[1, "10.000", "0.000"]]);
  });

  it("G2: a unit change in a Koreksi keeps the link across units (a difference 'isi'); unlinked it is refused; the admin cannot receive past the PO", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)]);
    const pTrip = po.baris[0].id as string;
    const d = await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "10", harga: 100_000 }])));
    // 1 ikat (isi 10) unlinked: the PO would open 10 lembar again while the same goods stay in stock
    const a = await tanpaAudit();
    expect(await koreksi(d.pembelian.id, await denganTotal(muatanTerima(po, [{ pb: null, qty: "1", harga: 1_000_000, barang: BRG.trip,
      sj: SJ.trip_ikat }])))).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pengganti.po_baris_id", po_baris_id: pTrip,
      diterima_sebelum: "10", diterima_sesudah: "0" } });
    expect(await tanpaAudit()).toEqual(a);
    expect(await vBaris(po.id)).toEqual([[1, "10.000", "0.000"]]);
    // linked across units: counted in base units against the lembar line, still selesai
    const j = await koreksi(d.pembelian.id, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "1", harga: 1_000_000, sj: SJ.trip_ikat }])));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.pembelian_baru.po).toMatchObject({ status: "selesai", cocok: false });
    expect(await vBaris(po.id)).toEqual([[1, "10.000", "0.000"]]);
    expect(await simpan(ADMIN, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "10", harga: 100_000 }]))))
      .toMatchObject({ ok: false, kode: "PO_TIDAK_TERBUKA", rincian: { status: "selesai" } });
    // outside a Koreksi another unit is still refused, also for the owner
    const po2 = await poDisetujui([TRIP("10", 100_000)]);
    expect(await simpan(PEMILIK, await denganTotal(muatanTerima(po2, [{ pb: po2.baris[0].id, qty: "1", harga: 1_000_000, sj: SJ.trip_ikat }]))))
      .toMatchObject({ ok: false, kode: "PO_TIDAK_COCOK", rincian: { kolom: "po_baris_id", baris: 1 } });
  });

  it("G2: kabel 100 m -> 2 rol unlinked refused; 1 rol (50 m) linked refused (decision 371); 2 rol linked kept; the admin cannot receive more", async () => {
    const po = await poDisetujui([KABEL("100", 7_000)]);
    const pK = po.baris[0].id as string;
    const d = await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: pK, qty: "100", harga: 7_000 }])));
    expect(d.po.status).toBe("selesai");
    expect(await koreksi(d.pembelian.id, await denganTotal(muatanTerima(po, [{ pb: null, qty: "2", harga: 350_000, barang: BRG.kabel,
      sj: SJ.kabel_rol }])))).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pengganti.po_baris_id", po_baris_id: pK,
      diterima_sebelum: "100", diterima_sesudah: "0" } });
    expect(await koreksi(d.pembelian.id, await denganTotal(muatanTerima(po, [{ pb: pK, qty: "1", harga: 350_000, sj: SJ.kabel_rol }]))))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pengganti.po_baris_id", po_baris_id: pK,
        diterima_sebelum: "100", diterima_sesudah: "50" } });
    expect(await vBaris(po.id)).toEqual([[1, "100.000", "0.000"]]);
    const j = await koreksi(d.pembelian.id, await denganTotal(muatanTerima(po, [{ pb: pK, qty: "2", harga: 350_000, sj: SJ.kabel_rol }])));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.pembelian_baru.po).toMatchObject({ status: "selesai", cocok: false });
    const v = (await k.query(`SELECT v.qty_dasar_diterima, v.qty_dasar_sisa FROM (${sqlView("VPoBaris")}) v WHERE v.po_id = $1`, [po.id])).rows;
    expect(v).toEqual([{ qty_dasar_diterima: "100.000", qty_dasar_sisa: "0.000" }]);
    expect(await simpan(ADMIN, await denganTotal(muatanTerima(po, [{ pb: pK, qty: "1", harga: 7_000 }]))))
      .toMatchObject({ ok: false, kode: "PO_TIDAK_TERBUKA", rincian: { status: "selesai" } });
  });

  it("G3: a receipt dated before the PO is a difference (kolom tanggal_terima, after tanggal_nota); the PO's own date matches", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)]);
    expect(po.tanggal).toBe("2027-01-05");
    const pTrip = po.baris[0].id as string;
    const a = await jejak(k);
    expect(await simpan(ADMIN, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "1", harga: 100_000 }],
      { tanggal_nota: "2027-01-05", tanggal_terima: "2027-01-04" })))).toMatchObject({ ok: false, kode: "PO_TIDAK_COCOK",
      rincian: { kolom: "tanggal_terima", baris: null, po_id: po.id, perlu_persetujuan: true } });
    expect(await simpan(ADMIN, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "1", harga: 100_000 }],
      { tanggal_nota: "2027-01-04", tanggal_terima: "2027-01-04" })))).toMatchObject({ ok: false, kode: "PO_TIDAK_COCOK",
      rincian: { kolom: "tanggal_nota", baris: null } });
    expect(await jejak(k)).toEqual(a);
    const d = await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: pTrip, qty: "1", harga: 100_000 }],
      { tanggal_nota: "2027-01-05", tanggal_terima: "2027-01-05" })));
    expect(d.po).toMatchObject({ cocok: true });
  });
});

describe("[rev 3.50] (decisions 370-371) a Koreksi never makes a PO line more open than before (the after-state rule)", () => {
  /** jejak without log_audit: the Koreksi's approval request is logged before the action's refusal */
  const tanpaAudit = async () => {
    const { log_audit: _l, ...r } = await jejak(k);
    return r;
  };
  it("(1)+(7) two PO lines of one item, A10+B10 received: a Koreksi to A 20 linked would open B again: refused {po_baris_id: B}; the same links at another price pass", async () => {
    const po = await poDisetujui([TRIP("10", 100_000), TRIP("10", 100_000)]);
    const [pA, pB] = (po.baris as J[]).map((b) => b.id as string);
    const d = await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: pA!, qty: "10", harga: 100_000 }, { pb: pB!, qty: "10", harga: 100_000 }])));
    expect(d.po.status).toBe("selesai");
    const a = await tanpaAudit();
    expect(await koreksi(d.pembelian.id, await denganTotal(muatanTerima(po, [{ pb: pA!, qty: "20", harga: 100_000 }]))))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pengganti.po_baris_id", po_baris_id: pB, diterima_sebelum: "10",
        diterima_sesudah: "0" } });
    expect(await tanpaAudit()).toEqual(a);
    expect(await vBaris(po.id)).toEqual([[1, "10.000", "0.000"], [2, "10.000", "0.000"]]);
    // so the admin cannot receive 10 more on B without an approval
    expect(await simpan(ADMIN, await denganTotal(muatanTerima(po, [{ pb: pB!, qty: "10", harga: 100_000 }]))))
      .toMatchObject({ ok: false, kode: "PO_TIDAK_TERBUKA", rincian: { status: "selesai" } });
    // (7) the same links, only the price changed: nothing opens
    const j = await koreksi(d.pembelian.id, await denganTotal(muatanTerima(po, [{ pb: pA!, qty: "10", harga: 95_000 }, { pb: pB!, qty: "10", harga: 95_000 }])));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.pembelian_baru.po).toMatchObject({ status: "selesai", cocok: true });
    expect(await vBaris(po.id)).toEqual([[1, "10.000", "0.000"], [2, "10.000", "0.000"]]);
  });

  it("(2) across units: PO [10 lembar A, 1 ikat B] received; a Koreksi to 2 ikat cross-linked to A would open B: refused {po_baris_id: B}", async () => {
    const po = await poDisetujui([TRIP("10", 100_000), { barang: BRG.trip, sj: SJ.trip_ikat, qty: "1", harga: 1_000_000 }]);
    const [pA, pB] = (po.baris as J[]).map((b) => b.id as string);
    const d = await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: pA!, qty: "10", harga: 100_000 }, { pb: pB!, qty: "1", harga: 1_000_000 }])));
    expect(d.po.status).toBe("selesai");
    const a = await tanpaAudit();
    expect(await koreksi(d.pembelian.id, await denganTotal(muatanTerima(po, [{ pb: pA!, qty: "2", harga: 1_000_000, sj: SJ.trip_ikat }]))))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pengganti.po_baris_id", po_baris_id: pB, diterima_sebelum: "10",
        diterima_sesudah: "0" } });
    expect(await tanpaAudit()).toEqual(a);
    expect(await vBaris(po.id)).toEqual([[1, "10.000", "0.000"], [2, "1.000", "0.000"]]);
    expect(await simpan(ADMIN, await denganTotal(muatanTerima(po, [{ pb: pB!, qty: "1", harga: 1_000_000 }]))))
      .toMatchObject({ ok: false, kode: "PO_TIDAK_TERBUKA", rincian: { status: "selesai" } });
  });

  it("(8) a PO also received by another purchase: the Koreksi is judged by its own effect only (before/after)", async () => {
    // 6 + 4 of 10: unlinking the 6 lowers the line 10 -> 4 (refused); holding 3, linked, 10 -> 7 (refused, decision 371)
    const po = await poDisetujui([TRIP("10", 100_000)]);
    const p = po.baris[0].id as string;
    const d1 = await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: p, qty: "6", harga: 100_000 }])));
    await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: p, qty: "4", harga: 100_000 }])));
    expect(await koreksi(d1.pembelian.id, await denganTotal(muatanTerima(po, [{ pb: null, qty: "6", harga: 100_000, barang: BRG.trip,
      sj: SJ.trip_lembar }])))).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pengganti.po_baris_id", po_baris_id: p,
      diterima_sebelum: "10", diterima_sesudah: "4" } });
    expect(await vBaris(po.id)).toEqual([[1, "10.000", "0.000"]]);
    expect(await koreksi(d1.pembelian.id, await denganTotal(muatanTerima(po, [{ pb: p, qty: "3", harga: 100_000 }]))))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pengganti.po_baris_id", po_baris_id: p,
        diterima_sebelum: "10", diterima_sesudah: "7" } });
    expect(await vBaris(po.id)).toEqual([[1, "10.000", "0.000"]]);
    // 2 + 10 of 10 (the owner over-received): unlinking the 2 lowers what the line received (12 -> 10) although its open
    // quantity stays 0: refused (decision 371, received not open). Else cancelling the 10 would open 10 while the 2 stay in
    // stock, and the admin could receive 10 more without an approval (12 active on a PO of 10).
    const po2 = await poDisetujui([TRIP("10", 100_000)], {}, PEMILIK);
    const p2 = po2.baris[0].id as string;
    const e1 = await simpanOk(PEMILIK, await denganTotal(muatanTerima(po2, [{ pb: p2, qty: "2", harga: 100_000 }])));
    const e2 = await simpanOk(PEMILIK, await denganTotal(muatanTerima(po2, [{ pb: p2, qty: "10", harga: 100_000 }])));
    const a2 = await tanpaAudit();
    expect(await koreksi(e1.pembelian.id, await denganTotal(muatanTerima(po2, [{ pb: null, qty: "2", harga: 100_000, barang: BRG.trip,
      sj: SJ.trip_lembar }])))).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pengganti.po_baris_id",
      po_baris_id: p2, diterima_sebelum: "12", diterima_sesudah: "10" } });
    expect(await tanpaAudit()).toEqual(a2);
    expect(await vBaris(po2.id)).toEqual([[1, "12.000", "0.000"]]);
    await balik(e2.pembelian.id);
    expect(await vBaris(po2.id)).toEqual([[1, "2.000", "8.000"]]);
    expect(await simpan(ADMIN, await denganTotal(muatanTerima(po2, [{ pb: p2, qty: "10", harga: 100_000 }]))))
      .toMatchObject({ ok: false, kode: "PO_TIDAK_COCOK", rincian: { kolom: "qty", baris: 1, po_id: po2.id, perlu_persetujuan: true } });
  });

  it("(9) the clamp variant: 6 + 4 of 10, P2 raised to 8 (over-received), then P1 to 2 linked + 4 unlinked lowers the line 14 -> 10: refused; cancelling P2 leaves 4 open", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)]);
    const p = po.baris[0].id as string;
    const d1 = await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: p, qty: "6", harga: 100_000 }])));
    const d2 = await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: p, qty: "4", harga: 100_000 }])));
    // raising a linked quantity is allowed (received 10 -> 14, open stays 0)
    const j2 = await koreksi(d2.pembelian.id, await denganTotal(muatanTerima(po, [{ pb: p, qty: "8", harga: 100_000 }])));
    expect(j2.ok, JSON.stringify(j2)).toBe(true);
    expect(await vBaris(po.id)).toEqual([[1, "14.000", "0.000"]]);
    const a = await tanpaAudit();
    expect(await koreksi(d1.pembelian.id, await denganTotal(muatanTerima(po, [{ pb: p, qty: "2", harga: 100_000 },
      { pb: null, qty: "4", harga: 100_000, barang: BRG.trip, sj: SJ.trip_lembar }])))).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID",
      rincian: { kolom: "pengganti.po_baris_id", po_baris_id: p, diterima_sebelum: "14", diterima_sesudah: "10" } });
    expect(await tanpaAudit()).toEqual(a);
    await balik(j2.data.pembelian_baru.pembelian.id as string);
    expect(await vBaris(po.id)).toEqual([[1, "6.000", "4.000"]]);
    expect(await simpan(ADMIN, await denganTotal(muatanTerima(po, [{ pb: p, qty: "8", harga: 100_000 }]))))
      .toMatchObject({ ok: false, kode: "PO_TIDAK_COCOK", rincian: { kolom: "qty", baris: 1, po_id: po.id, perlu_persetujuan: true } });
  });
});

describe("[rev 3.50] (decision 371) the strict rule: a Koreksi never makes any line of the PO more open than before", () => {
  /** jejak without log_audit: the Koreksi's approval request is logged before the action's refusal */
  const tanpaAudit = async () => {
    const { log_audit: _l, ...r } = await jejak(k);
    return r;
  };
  const lepas = (qty: string) => ({ pb: null, qty, harga: 100_000, barang: BRG.trip, sj: SJ.trip_lembar });

  it("A: two Koreksis in a row (10 linked -> 10 linked + 9 unlinked -> 1 linked + 9 unlinked): the second is refused; the admin cannot receive 9 more", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)]);
    const p = po.baris[0].id as string;
    const d = await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: p, qty: "10", harga: 100_000 }])));
    // the first keeps the 10 linked and adds 9 unlinked: nothing opens, allowed
    const j1 = await koreksi(d.pembelian.id, await denganTotal(muatanTerima(po, [{ pb: p, qty: "10", harga: 100_000 }, lepas("9")])));
    expect(j1.ok, JSON.stringify(j1)).toBe(true);
    expect(await vBaris(po.id)).toEqual([[1, "10.000", "0.000"]]);
    const kedua = j1.data.pembelian_baru.pembelian.id as string;
    const a = await tanpaAudit();
    expect(await koreksi(kedua, await denganTotal(muatanTerima(po, [{ pb: p, qty: "1", harga: 100_000 }, lepas("9")]))))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pengganti.po_baris_id", po_baris_id: p,
        diterima_sebelum: "10", diterima_sesudah: "1" } });
    expect(await tanpaAudit()).toEqual(a);
    expect(await vBaris(po.id)).toEqual([[1, "10.000", "0.000"]]);
    expect(await simpan(ADMIN, await denganTotal(muatanTerima(po, [{ pb: p, qty: "9", harga: 100_000 }]))))
      .toMatchObject({ ok: false, kode: "PO_TIDAK_TERBUKA", rincian: { status: "selesai" } });
  });

  it("B: the owner's purchase of 10 linked + 9 unlinked -> 1 linked + 9 unlinked: refused; the admin cannot receive 9 more", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)], {}, PEMILIK);
    const p = po.baris[0].id as string;
    const d = await simpanOk(PEMILIK, await denganTotal(muatanTerima(po, [{ pb: p, qty: "10", harga: 100_000 }, lepas("9")])));
    expect(d.po).toMatchObject({ status: "selesai", cocok: false });
    const a = await tanpaAudit();
    expect(await koreksi(d.pembelian.id, await denganTotal(muatanTerima(po, [{ pb: p, qty: "1", harga: 100_000 }, lepas("9")]))))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pengganti.po_baris_id", po_baris_id: p,
        diterima_sebelum: "10", diterima_sesudah: "1" } });
    expect(await tanpaAudit()).toEqual(a);
    expect(await vBaris(po.id)).toEqual([[1, "10.000", "0.000"]]);
    expect(await simpan(ADMIN, await denganTotal(muatanTerima(po, [{ pb: p, qty: "9", harga: 100_000 }]))))
      .toMatchObject({ ok: false, kode: "PO_TIDAK_TERBUKA", rincian: { status: "selesai" } });
  });

  it("C: to lower 10 -> 7 the Koreksi is refused; batalkan_pembelian then the admin's new receipt of 7 matches (no approval)", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)]);
    const p = po.baris[0].id as string;
    const d = await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: p, qty: "10", harga: 100_000 }])));
    expect(await koreksi(d.pembelian.id, await denganTotal(muatanTerima(po, [{ pb: p, qty: "7", harga: 100_000 }]))))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pengganti.po_baris_id", po_baris_id: p,
        diterima_sebelum: "10", diterima_sesudah: "7" } });
    await balik(d.pembelian.id);
    expect(await vBaris(po.id)).toEqual([[1, "0.000", "10.000"]]);
    const d2 = await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: p, qty: "7", harga: 100_000 }])));
    expect(d2.po).toMatchObject({ id: po.id, status: "disetujui", cocok: true });
    expect(await vBaris(po.id)).toEqual([[1, "7.000", "3.000"]]);
  });
});

describe("two stores, replay, an older app", () => {
  it("TOKO2's PO is received in TOKO2 only; each store's PO is unknown in the other", async () => {
    const po2 = await poDisetujui([{ barang: BRG.cat, sj: SJ.cat_kaleng, qty: "4", harga: 150_000 }], {}, PEMILIK, TOKO2, t2);
    const m2 = await denganTotal(muatanTerima(po2, [{ pb: po2.baris[0].id, qty: "4", harga: 150_000 }], { tanggal_nota: "2027-02-03",
      tanggal_terima: "2027-02-03" }), TOKO2, t2());
    // TOKO2's PO named by a CV purchase of a CV item: not found (the same answer as a missing PO)
    expect(await simpan(PEMILIK, await denganTotal(muatanTerima(po2, [{ pb: po2.baris[0].id, qty: "1", harga: 150_000, barang: BRG.trip,
      sj: SJ.trip_lembar }], { tanggal_nota: "2027-02-03", tanggal_terima: "2027-02-03" }), CV, t2()), CV, t2()))
      .toMatchObject({ ok: false, kode: "PO_TIDAK_DITEMUKAN", rincian: { po_id: po2.id } });
    const d = await simpanOk(PEMILIK, m2, TOKO2, t2());
    expect(d.po).toMatchObject({ id: po2.id, status: "selesai", cocok: true });
    expect((await k.query("SELECT toko_id FROM pembelian WHERE id = $1", [d.pembelian.id])).rows[0].toko_id).toBe(TOKO2);
    // a CV PO named in TOKO2
    const po1 = await poDisetujui([TRIP("3", 100_000)]);
    expect(await simpan(PEMILIK, await denganTotal(muatanTerima(po1, [{ pb: po1.baris[0].id, qty: "1", harga: 150_000,
      barang: BRG.cat, sj: SJ.cat_kaleng }], { tanggal_nota: "2027-02-03", tanggal_terima: "2027-02-03" }), TOKO2, t2()), TOKO2, t2()))
      .toMatchObject({ ok: false, kode: "PO_TIDAK_DITEMUKAN", rincian: { po_id: po1.id } });
    // the admin is no member of TOKO2 in this world
    expect(await simpan(ADMIN, m2, TOKO2, t2())).toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA" });
    expect(await vBaris(po1.id)).toEqual([[1, "0.000", "3.000"]]);
  });

  it("replay: the same key answers the same, one purchase; the PO counts it once", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)]);
    const m = await denganTotal(muatanTerima(po, [{ pb: po.baris[0].id, qty: "5", harga: 100_000 }]));
    const opsi = { ...t(), kunci: kunciBaru() };
    const j1 = await simpan(ADMIN, m, CV, opsi);
    const j2 = await simpan(ADMIN, m, CV, opsi);
    expect(j1.ok, JSON.stringify(j1)).toBe(true);
    expect(j2).toMatchObject({ ok: true, ulangan: true, data: j1.data });
    expect((await k.query("SELECT count(*)::int AS n FROM pembelian WHERE po_id = $1", [po.id])).rows[0].n).toBe(1);
    expect(await vBaris(po.id)).toEqual([[1, "5.000", "5.000"]]);
  });

  it("an older app's purchase (no po_id): saved as before, no link; the admin still needs an approval (MUATAN_TIDAK_VALID before the lock)", async () => {
    const m = await denganTotal(muatanBeli(SUP.pkp, BRG.trip, SJ.trip_lembar, "2", 100_000));
    const d = await simpanOk(PEMILIK, m);
    expect(d.po).toBeNull();
    expect(d.pembelian.po_id).toBeNull();
    expect(d.pembelian.baris[0].po_baris_id).toBeNull();
    const m2 = await denganTotal(muatanBeli(SUP.pkp, BRG.trip, SJ.trip_lembar, "2", 100_000));
    expect(await simpan(ADMIN, m2)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "persetujuan_id" } });
    const s = await setuju(k, ADMIN, CV, "pembelian", rincianDari(m2), null, t());
    expect((await simpanOk(ADMIN, { ...m2, persetujuan_id: s })).po).toBeNull();
    expect(await pakai(s)).toBe(1);
  });
});

describe("the store lock: two receipts of one PO at once on two connections", () => {
  it.each([0, 1, 2])("round %i: both take 6 of 10 without an approval; one saves (cocok), the other PO_TIDAK_COCOK {qty}", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)]);
    const ma = await denganTotal(muatanTerima(po, [{ pb: po.baris[0].id, qty: "6", harga: 100_000 }]));
    const mb = await denganTotal(muatanTerima(po, [{ pb: po.baris[0].id, qty: "6", harga: 100_000 }]));
    const k2 = await db.bukaLagi();
    try {
      const waktu = t().waktu!;
      const js: Jawaban[] = await Promise.all([
        aksi(k, ADMIN, CV, "simpan_pembelian", ma, { waktu }),
        aksi(k2, ADMIN, CV, "simpan_pembelian", mb, { waktu }),
      ]);
      expect(js.filter((j) => j.ok)).toHaveLength(1);
      expect(js.find((j) => j.ok)!.data.po).toMatchObject({ cocok: true, status: "disetujui" });
      expect(js.find((j) => !j.ok)).toMatchObject({ kode: "PO_TIDAK_COCOK", rincian: { kolom: "qty", baris: 1, perlu_persetujuan: true } });
      expect(await vBaris(po.id)).toEqual([[1, "6.000", "4.000"]]);
    } finally {
      await k2.end();
    }
  });

  it("both take all 10: one saves, the other PO_TIDAK_TERBUKA {selesai}", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)]);
    const ma = await denganTotal(muatanTerima(po, [{ pb: po.baris[0].id, qty: "10", harga: 100_000 }]));
    const mb = await denganTotal(muatanTerima(po, [{ pb: po.baris[0].id, qty: "10", harga: 100_000 }]));
    const k2 = await db.bukaLagi();
    try {
      const waktu = t().waktu!;
      const js: Jawaban[] = await Promise.all([
        aksi(k, PEMILIK, CV, "simpan_pembelian", ma, { waktu }),
        aksi(k2, ADMIN, CV, "simpan_pembelian", mb, { waktu }),
      ]);
      expect(js.filter((j) => j.ok)).toHaveLength(1);
      expect(js.find((j) => !j.ok)).toMatchObject({ kode: "PO_TIDAK_TERBUKA", rincian: { status: "selesai" } });
      expect(await vBaris(po.id)).toEqual([[1, "10.000", "0.000"]]);
    } finally {
      await k2.end();
    }
  });
});

describe("reports and the contract", () => {
  it("VLaporanPembelian and VLaporanPembelianBaris name the PO; a purchase without one shows null", async () => {
    const po = await poDisetujui([TRIP("10", 100_000)]);
    const d = await simpanOk(ADMIN, await denganTotal(muatanTerima(po, [{ pb: po.baris[0].id, qty: "1", harga: 100_000 }])));
    const h = (await k.query(`SELECT v.po_id, v.po_nomor FROM (${sqlView("VLaporanPembelian")}) v WHERE v.pembelian_id = $1`, [d.pembelian.id])).rows;
    expect(h).toEqual([{ po_id: po.id, po_nomor: po.nomor }]);
    const b = (await k.query(`SELECT v.po_id, v.po_nomor, v.po_baris_id FROM (${sqlView("VLaporanPembelianBaris")}) v WHERE v.pembelian_id = $1`,
      [d.pembelian.id])).rows;
    expect(b).toEqual([{ po_id: po.id, po_nomor: po.nomor, po_baris_id: po.baris[0].id }]);
    // its reversal row carries the reversed purchase's PO
    await balik(d.pembelian.id);
    const r = (await k.query(`SELECT v.jenis, v.po_id FROM (${sqlView("VLaporanPembelian")}) v WHERE v.membalik_pembelian_id = $1`,
      [d.pembelian.id])).rows;
    expect(r).toEqual([{ jenis: "pembalikan", po_id: po.id }]);
    const tanpa = (await k.query(`SELECT count(*)::int AS n FROM (${sqlView("VLaporanPembelian")}) v WHERE v.po_id IS NULL AND v.jenis = 'pembelian'`)).rows[0].n;
    expect(tanpa).toBeGreaterThan(0);
  });

  it("every accepted purchase payload of this file (po_id, po_baris_id, Koreksi pengganti) parses with its zod schema", async () => {
    const z = await zodMenerima(k);
    expect(z.ditolak).toEqual([]);
    expect(z.aksi).toEqual(expect.arrayContaining(["simpan_pembelian", "koreksi_pembelian"]));
  });
});
