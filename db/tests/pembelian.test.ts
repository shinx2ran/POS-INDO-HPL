// Purchases (spec 4.6 simpan_pembelian, catat_faktur_masukan, koreksi_pembelian, batalkan_pembelian,
// simpan_pembagian_ongkir, batalkan_pembagian_ongkir, putuskan_ppn_masukan; 3.7 fixture 4; 10.2
// pembelian.test.ts): fixture 4 in SQL against packages/hitung, PPN creditable or in cost by the store's tax
// row on tanggal_nota, every refusal code with nothing written, the senior path with the owner's approval,
// the faktur rules, freight split and its reversal, the quantity rule, replay and the two stores apart.
// Every name and figure here is invented.
import { bagiOngkir, hitungPembelian } from "@pos/hitung";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  SUP, W2, barangBaru, beli, jejak, lapisan, muatanBeli, muatanFikstur4, nilaiBarang, nomorBaru, o1, o2, setuju, siapkanBeli, sisaUtang,
  zodMenerima,
} from "./beli-bantu.ts";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, SENIOR, SJ, TOKO2, W0, aksi, aksiOk, hitungBaris, isiUji, kunciBaru } from "./isi-uji.ts";
import { isiStok, simpanNota } from "./jual-bantu.ts";

let db: DbUji;
let k: pg.Client;
/** TOKO2 after its pkp true row of 2027-03-01 (added in beforeAll). */
const W3 = "2027-03-05T03:00:00.000Z";
const o3 = { waktu: W3 };

beforeAll(async () => {
  db = await isiUji("pembelian");
  k = db.klien;
  await siapkanBeli(k, false);
  await aksiOk(k, PEMILIK, TOKO2, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2027-03-01", pkp: true }, { waktu: W0 });
});
afterAll(async () => {
  await db?.tutup();
});

const pajakCv = async (tanggal: string) => {
  const r = await k.query("SELECT (p).* FROM (SELECT _pengaturan_pajak_berlaku($1, $2::date) AS p) x", [CV, tanggal]);
  const p = r.rows[0];
  return { pkp: p.pkp, aturan_pembulatan: p.aturan_pembulatan, tarif_ppn_bp: p.tarif_ppn_bp, dpp_pembilang: p.dpp_pembilang, dpp_penyebut: p.dpp_penyebut };
};

describe("TOKO2 before its opening stock", () => {
  it("STOK_AWAL_BELUM_DIMUAT for a purchase and a freight bill; nothing written; then the batch is loaded", async () => {
    const a = await jejak(k);
    expect(await aksi(k, PEMILIK, TOKO2, "simpan_pembelian", muatanBeli(SUP.non, BRG.cat, SJ.cat_kaleng, "1", 1000, { total_tampil: 1000,
      tanggal_nota: "2027-02-03", tanggal_terima: "2027-02-03" }), o2)).toMatchObject({ kode: "STOK_AWAL_BELUM_DIMUAT", rincian: { toko_id: TOKO2 } });
    expect((await aksi(k, PEMILIK, TOKO2, "simpan_pembagian_ongkir", { versi: 1, supplier_id: SUP.eks, nomor_tagihan: "E-0", tanggal_tagihan: "2027-02-03",
      jumlah: 1000, cara_bayar: "tempo", pembelian_id: [CV] }, o2)).kode).toBe("STOK_AWAL_BELUM_DIMUAT");
    expect(await jejak(k)).toEqual(a);
    await isiStok(k, TOKO2, BRG.cat, "10", 200000);
  });
  it("[rev 3.45] a purchase before TOKO2's mulai_jual paid from the bank: BELUM_MULAI_JUAL; nothing written", async () => {
    const a = await jejak(k);
    expect(await beli(k, PEMILIK, TOKO2, muatanBeli(SUP.non, BRG.cat, SJ.cat_kaleng, "1", 1000, { total_tampil: 1000,
      cara_bayar: "tunai", bayar: { tempat: "rekening", jumlah: 1000 } }), o1))
      .toMatchObject({ kode: "BELUM_MULAI_JUAL", rincian: { mulai_jual: "2027-02-01" } });
    expect(await jejak(k)).toEqual(a);
  });
});

describe("fixture 4 (3.7) through simpan_pembelian and simpan_pembagian_ongkir", () => {
  it("lines, PPN, cost and freight equal packages/hitung to the rupiah; money paid = stock value + rounding", async () => {
    const m = muatanFikstur4();
    const j = await aksiOk(k, PEMILIK, CV, "simpan_pembelian", m, o1);
    const ts = hitungPembelian({ pajak: await pajakCv("2027-01-04"), supplier_pkp: true, harga_termasuk_ppn: true,
      baris: [{ qty: "80", isi: "1", harga_satuan: 209_000 }, { qty: "100", isi: "1", harga_satuan: 181_000 }] });
    const p = j.data.pembelian;
    expect(p).toMatchObject({ total: 34_820_000, ppn: 3_450_631, harga_jual: 31_369_369, dasar_biaya: 31_369_369, nilai_stok: 31_369_340,
      pembulatan_nilai: 29, ppn_dapat_dikreditkan: true, sisa_utang: 34_820_000, jatuh_tempo: "2027-02-03" });
    for (const kunci of ["total", "ppn", "harga_jual", "dasar_biaya", "nilai_stok", "pembulatan_nilai", "pembulatan_pajak"] as const) {
      expect(p[kunci]).toBe(ts[kunci]);
    }
    const r = await k.query(`SELECT no_baris, qty::text, isi::text, qty_dasar::text, harga_satuan::int, jumlah::int, harga_jual::int,
        dpp_nilai_lain::int, ppn::int, pembulatan::int, dasar_biaya::int, biaya_satuan::int, pembulatan_nilai::int
      FROM baris_pembelian WHERE pembelian_id = $1 ORDER BY no_baris`, [p.id]);
    expect(r.rows).toEqual(ts.baris);
    expect(r.rows.map((x) => [x.harga_jual, x.ppn, x.biaya_satuan])).toEqual([[15_063_063, 1_656_937, 188_288], [16_306_306, 1_793_694, 163_063]]);
    // a layer and an inbound movement per line, at biaya_satuan
    for (const b of p.baris) {
      expect(await lapisan(k, b.lapisan_stok_id)).toMatchObject({ qty_masuk: b.qty_dasar, qty_sisa: b.qty_dasar, biaya_satuan: b.biaya_satuan, biaya_tambahan: 0 });
      const mv = await k.query("SELECT jenis, qty::text, nilai::int, terbuka FROM mutasi_stok WHERE lapisan_stok_id = $1", [b.lapisan_stok_id]);
      expect(mv.rows).toEqual([{ jenis: "pembelian", qty: b.qty_dasar, nilai: Math.round(Number(b.qty_dasar) * b.biaya_satuan), terbuka: false }]);
    }
    // freight 6.995 m3 × 700,000 + 25,000 = 4,921,500 by volume, from a non-PKP expedition (nothing credited)
    const o = await aksiOk(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: SUP.eks, nomor_tagihan: nomorBaru("EKS"),
      tanggal_tagihan: "2027-01-05", jumlah: 4_921_500, ppn_tertera: 0, metode: "volume", cara_bayar: "tempo", jatuh_tempo: "2027-01-20",
      baris_pembelian_id: p.baris.map((b: { id: string }) => b.id) }, o1);
    const tsO = bagiOngkir({ nilai_dibagi: 4_921_500, metode: "volume", baris: [{ qty_dasar: "80", volume_m3: "0.04465" }, { qty_dasar: "100", volume_m3: "0.03423" }] });
    expect(o.data.pembagian_ongkir).toMatchObject({ jumlah: 4_921_500, nilai_dibagi: 4_921_500, ppn_dikreditkan: false, pembulatan_nilai: 0,
      jatuh_tempo: "2027-01-20", sisa_utang: 4_921_500 });
    expect(o.data.pembagian_ongkir.baris.map((b: Record<string, unknown>) => [b.bobot, b.bagian, b.ongkir_satuan, b.modal]))
      .toEqual([["3.57200000", 2_513_167, 31_415, 219_703], ["3.42300000", 2_408_333, 24_083, 187_146]]);
    expect(o.data.pembagian_ongkir.baris.map((b: Record<string, unknown>) => [b.bobot, b.bagian, b.ongkir_satuan]))
      .toEqual(tsO.baris.map((b) => [b.bobot, b.bagian, b.ongkir_satuan]));
    const bo = await k.query("SELECT pembulatan_nilai::int FROM baris_pembagian_ongkir WHERE pembagian_ongkir_id = $1 ORDER BY bagian DESC", [o.data.pembagian_ongkir.id]);
    expect(bo.rows.map((x) => x.pembulatan_nilai)).toEqual(tsO.baris.map((b) => b.pembulatan_nilai));
    expect(bo.rows.map((x) => x.pembulatan_nilai)).toEqual([-33, 33]);
    // nothing of the layers was sold: the freight is all stock value (ongkir_susulan s = 0)
    const ps = await k.query("SELECT jenis, qty::text, nilai_hpp::int, nilai_stok::int, ongkir_satuan::int FROM penyelesaian_stok WHERE baris_pembagian_ongkir_id IS NOT NULL ORDER BY nilai_stok DESC");
    expect(ps.rows).toEqual([{ jenis: "ongkir_susulan", qty: "0.000", nilai_hpp: 0, nilai_stok: 2_513_200, ongkir_satuan: 31_415 },
      { jenis: "ongkir_susulan", qty: "0.000", nilai_hpp: 0, nilai_stok: 2_408_300, ongkir_satuan: 24_083 }]);
    const nilai = (await k.query(`SELECT sum(bagi_bulat(qty_sisa * 1000 * (biaya_satuan + biaya_tambahan), 1000))::bigint AS v
      FROM lapisan_stok WHERE id = ANY($1)`, [p.baris.map((b: { lapisan_stok_id: string }) => b.lapisan_stok_id)])).rows[0].v;
    expect(Number(nilai)).toBe(36_290_840);
    expect(p.dasar_biaya + o.data.pembagian_ongkir.nilai_dibagi).toBe(Number(nilai) + 29);
    // the ledger of these layers: Σ nilai + Σ nilai_stok = layer value
    const buku = (await k.query(`SELECT (SELECT sum(nilai) FROM mutasi_stok WHERE lapisan_stok_id = ANY($1))
        + (SELECT sum(nilai_stok) FROM penyelesaian_stok WHERE lapisan_stok_id = ANY($1)) AS v`,
      [p.baris.map((b: { lapisan_stok_id: string }) => b.lapisan_stok_id)])).rows[0].v;
    expect(Number(buku)).toBe(36_290_840); // the purchase's 29 rupiah of rounding stays out of the layers
  });

  it("replay of simpan_pembelian returns the same answer and writes nothing", async () => {
    const kunci = kunciBaru();
    const m = muatanFikstur4();
    const j = await aksiOk(k, PEMILIK, CV, "simpan_pembelian", m, { ...o1, kunci });
    const a = await jejak(k);
    const r = await aksi(k, PEMILIK, CV, "simpan_pembelian", m, { ...o1, kunci });
    expect(r.ulangan).toBe(true);
    expect(r.data).toEqual(j.data);
    expect(await jejak(k)).toEqual(a);
    expect((await aksi(k, PEMILIK, CV, "simpan_pembelian", { ...m, catatan: "beda" }, { ...o1, kunci })).kode).toBe("KUNCI_SUDAH_DIPAKAI");
  });
});

describe("PPN on purchases (3.7, 4.6 step 8)", () => {
  it("a non-PKP supplier: no PPN, cost = amount; prices typed excluding PPN from a PKP supplier add PPN on top", async () => {
    const a = await beli(k, PEMILIK, CV, muatanBeli(SUP.non, BRG.trip, SJ.trip_ikat, "2", 1_000_000, { harga_termasuk_ppn: true }));
    expect(a.data.pembelian).toMatchObject({ total: 2_000_000, ppn: 0, harga_jual: 2_000_000, dasar_biaya: 2_000_000, ppn_dapat_dikreditkan: false });
    expect(a.data.pembelian.baris[0]).toMatchObject({ qty_dasar: "20.000", biaya_satuan: 100_000 });
    const b = await beli(k, PEMILIK, CV, muatanBeli(SUP.pkp, BRG.trip, SJ.trip_lembar, "10", 100_000, { harga_termasuk_ppn: false }));
    const ts = hitungPembelian({ pajak: await pajakCv("2027-01-05"), supplier_pkp: true, harga_termasuk_ppn: false, baris: [{ qty: "10", isi: "1", harga_satuan: 100_000 }] });
    expect(b.data.pembelian).toMatchObject({ total: ts.total, ppn: ts.ppn, dasar_biaya: 1_000_000, ppn_dapat_dikreditkan: true });
    expect(ts.total).toBe(1_110_000);
  });

  it("the store's tax row on tanggal_nota decides: before the CV's PKP date the PPN is cost, after it it is credited", async () => {
    const m = { harga_termasuk_ppn: true, tanggal_terima: "2027-01-05" };
    const a = await beli(k, PEMILIK, CV, muatanBeli(SUP.pkp, BRG.trip, SJ.trip_lembar, "10", 111_000, { ...m, tanggal_nota: "2026-11-30" }));
    expect(a.data.pembelian).toMatchObject({ total: 1_110_000, ppn_dapat_dikreditkan: false, dasar_biaya: 1_110_000 });
    expect(a.data.pembelian.baris[0].biaya_satuan).toBe(111_000);
    const pa = (await k.query("SELECT pkp_pembeli, pengaturan_pajak_id FROM pembelian WHERE id = $1", [a.data.pembelian.id])).rows[0];
    expect(pa.pkp_pembeli).toBe(false);
    expect(pa.pengaturan_pajak_id).not.toBeNull();
    const b = await beli(k, PEMILIK, CV, muatanBeli(SUP.pkp, BRG.trip, SJ.trip_lembar, "10", 111_000, { ...m, tanggal_nota: "2026-12-01" }));
    expect(b.data.pembelian).toMatchObject({ total: 1_110_000, ppn_dapat_dikreditkan: true });
    expect(b.data.pembelian.dasar_biaya).toBeLessThan(1_110_000);
    // a non-PKP store (TOKO2 in February) pays the PKP supplier's PPN and carries it in cost
    const c = await beli(k, PEMILIK, TOKO2, muatanBeli(SUP.pkp, BRG.cat, SJ.cat_kaleng, "2", 222_000,
      { harga_termasuk_ppn: true, tanggal_nota: "2027-02-03", tanggal_terima: "2027-02-03" }), o2);
    expect(c.data.pembelian).toMatchObject({ total: 444_000, ppn_dapat_dikreditkan: false, dasar_biaya: 444_000 });
    expect(c.data.pembelian.ppn).toBeGreaterThan(0);
  });

  it("SUPPLIER_PKP_BELUM_DIKETAHUI, then the purchase's answer is stored on the supplier; a different answer later is ignored", async () => {
    const a = await jejak(k);
    const m = muatanBeli(SUP.kosong, BRG.trip, SJ.trip_lembar, "1", 50_000);
    expect(await beli(k, PEMILIK, CV, m)).toMatchObject({ kode: "SUPPLIER_PKP_BELUM_DIKETAHUI", rincian: { supplier_id: SUP.kosong } });
    expect(await jejak(k)).toEqual(a);
    const j = await beli(k, PEMILIK, CV, { ...m, supplier_pkp: false });
    expect(j.ok).toBe(true);
    expect((await k.query("SELECT pkp FROM supplier WHERE id = $1", [SUP.kosong])).rows[0].pkp).toBe(false);
    expect(await hitungBaris(k, "log_audit", "tabel = 'supplier' AND rekaman_id = $1 AND aksi = 'simpan_pembelian'", [SUP.kosong])).toBe(1);
    const j2 = await beli(k, PEMILIK, CV, muatanBeli(SUP.kosong, BRG.trip, SJ.trip_lembar, "1", 50_000, { supplier_pkp: true }));
    expect(j2.data.pembelian.ppn_dapat_dikreditkan).toBe(false);
    expect((await k.query("SELECT supplier_pkp FROM pembelian WHERE id = $1", [j2.data.pembelian.id])).rows[0].supplier_pkp).toBe(false);
  });
});

describe("simpan_pembelian refusals (each leaves no layer, movement, debt or money row)", () => {
  const kasus: [string, () => Record<string, unknown>, string, Record<string, unknown>?][] = [
    ["TOTAL_BEDA", () => muatanFikstur4({ total_tampil: 34_819_999 }), "TOTAL_BEDA", { total: 34_820_000, total_tampil: 34_819_999 }],
    ["SUPPLIER_TIDAK_DITEMUKAN", () => muatanFikstur4({ supplier_id: "00000000-0000-4000-8000-0000000fffff" }), "SUPPLIER_TIDAK_DITEMUKAN"],
    ["BARANG_TOKO_LAIN", () => muatanBeli(SUP.non, BRG.cat, SJ.cat_kaleng, "1", 1000, { total_tampil: 1000 }), "BARANG_TOKO_LAIN",
      { baris: 1, toko_pemilik: "TOKO2" }],
    ["BARANG_TIDAK_DITEMUKAN", () => muatanBeli(SUP.non, "00000000-0000-4000-8000-0000000fffff", SJ.trip_lembar, "1", 1000, { total_tampil: 1000 }),
      "BARANG_TIDAK_DITEMUKAN", { baris: 1 }],
    ["SATUAN_TIDAK_VALID", () => muatanBeli(SUP.non, BRG.trip, SJ.kabel_meter, "1", 1000, { total_tampil: 1000 }), "SATUAN_TIDAK_VALID", { baris: 1 }],
    ["QTY_HARUS_BULAT", () => muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "0.5", 1000, { total_tampil: 500 }), "QTY_HARUS_BULAT", { baris: 1 }],
    ["QTY_PECAHAN_TIDAK_VALID", () => muatanBeli(SUP.non, BRG.kabel, SJ.kabel_meter, "2.25", 1000, { total_tampil: 2250 }), "QTY_PECAHAN_TIDAK_VALID"],
    ["BARIS_KOSONG", () => ({ ...muatanFikstur4(), baris: [] }), "BARIS_KOSONG"],
    ["BARIS_TERLALU_BANYAK", () => ({ ...muatanFikstur4(), baris: Array.from({ length: 151 }, () => ({ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar,
      qty: "1", harga_satuan: 1 })) }), "BARIS_TERLALU_BANYAK", { maks: 150 }],
    ["TANGGAL nota future", () => muatanFikstur4({ tanggal_nota: "2027-01-06" }), "TANGGAL_DOKUMEN_TIDAK_VALID", { kolom: "tanggal_nota" }],
    ["TANGGAL nota > 366 days back", () => muatanFikstur4({ tanggal_nota: "2026-01-03", tanggal_terima: "2026-01-04" }), "TANGGAL_DOKUMEN_TIDAK_VALID",
      { kolom: "tanggal_nota" }],
    ["TANGGAL terima future", () => muatanFikstur4({ tanggal_terima: "2027-01-06" }), "TANGGAL_DOKUMEN_TIDAK_VALID", { kolom: "tanggal_terima" }],
    ["TANGGAL terima 32 days before nota", () => muatanFikstur4({ tanggal_nota: "2027-01-04", tanggal_terima: "2026-12-03" }), "TANGGAL_DOKUMEN_TIDAK_VALID",
      { kolom: "tanggal_terima" }],
    ["TANGGAL jatuh_tempo before nota", () => muatanFikstur4({ jatuh_tempo: "2027-01-03" }), "TANGGAL_DOKUMEN_TIDAK_VALID", { kolom: "jatuh_tempo" }],
    ["TANGGAL faktur future", () => muatanFikstur4({ faktur: { nomor_faktur: "0100002712345678", tanggal_faktur: "2027-01-06", dpp: 1, ppn: 1 } }),
      "TANGGAL_DOKUMEN_TIDAK_VALID", { kolom: "faktur.tanggal_faktur" }],
    ["FAKTUR_SUPPLIER_NON_PKP", () => muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "1", 1000, { total_tampil: 1000,
      faktur: { nomor_faktur: "0100002712345678", tanggal_faktur: "2027-01-05", dpp: 1, ppn: 1 } }), "FAKTUR_SUPPLIER_NON_PKP"],
    ["MUATAN harga_termasuk_ppn", () => muatanFikstur4({ harga_termasuk_ppn: "ya" }), "MUATAN_TIDAK_VALID", { kolom: "harga_termasuk_ppn" }],
    ["MUATAN cara_bayar", () => muatanFikstur4({ cara_bayar: "kredit" }), "MUATAN_TIDAK_VALID", { kolom: "cara_bayar" }],
    ["MUATAN nomor_faktur", () => muatanFikstur4({ faktur: { nomor_faktur: "12-34", tanggal_faktur: "2027-01-05", dpp: 1, ppn: 1 } }), "MUATAN_TIDAK_VALID",
      { kolom: "faktur.nomor_faktur" }],
    ["MUATAN kas_tunai", () => muatanFikstur4({ kas_tunai: [{ mutasi_uang_id: "x", jumlah: 1 }] }), "MUATAN_TIDAK_VALID"],
    ["NPWP_TIDAK_VALID faktur", () => muatanFikstur4({ faktur: { nomor_faktur: "0100002712345678", tanggal_faktur: "2027-01-05", dpp: 1, ppn: 1,
      npwp_penjual: "123" } }), "NPWP_TIDAK_VALID", { kolom: "faktur.npwp_penjual" }],
    ["BAYAR_LEBIH_DARI_SISA", () => muatanFikstur4({ bayar: { tempat: "rekening", jumlah: 34_820_001 } }), "BAYAR_LEBIH_DARI_SISA", { kolom: "bayar", sisa: 34_820_000 }],
    ["SESI_KAS_BELUM_DIBUKA", () => muatanFikstur4({ bayar: { tempat: "laci", jumlah: 1 } }), "SESI_KAS_BELUM_DIBUKA"],
    ["KAS_BUKAN_PEMBELIAN_TUNAI", () => muatanFikstur4({ kas_tunai: [{ mutasi_uang_id: "00000000-0000-4000-8000-0000000fffff", jumlah: 1 }] }),
      "KAS_BUKAN_PEMBELIAN_TUNAI", { indeks: 1 }],
  ];
  for (const [nama, m, kode, rincian] of kasus) {
    it(nama, async () => {
      const a = await jejak(k);
      const j = await aksi(k, PEMILIK, CV, "simpan_pembelian", m(), o1);
      expect(j.kode).toBe(kode);
      if (rincian) expect(j.rincian).toMatchObject(rincian);
      expect(await jejak(k)).toEqual(a);
    });
  }

  it("SUPPLIER_NONAKTIF; BARANG_NONAKTIF is a warning only", async () => {
    const s = (await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "PT Nonaktif Uji", pkp: false,
      harga_termasuk_ppn: false, aktif: false } }, o1)).data.supplier.id;
    expect((await beli(k, PEMILIK, CV, muatanBeli(s, BRG.trip, SJ.trip_lembar, "1", 1000))).kode).toBe("SUPPLIER_NONAKTIF");
    const b = await barangBaru(k, CV);
    await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: b.id, aktif: false } }, o1);
    const j = await beli(k, PEMILIK, CV, muatanBeli(SUP.non, b.id, b.sj, "3", 1000));
    expect(j.ok).toBe(true);
    expect(j.peringatan.map((p) => p.kode)).toEqual(["BARANG_NONAKTIF"]);
  });

  it("PEMBELIAN_GANDA for the same supplier and number (trimmed, any case); the same number from another supplier saves", async () => {
    const m = muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "1", 1000, { nomor_nota: "Ganda-77" });
    const j = await beli(k, PEMILIK, CV, m);
    expect(j.ok).toBe(true);
    const a = await jejak(k);
    expect(await beli(k, PEMILIK, CV, { ...m, nomor_nota: " ganda-77 " }))
      .toMatchObject({ kode: "PEMBELIAN_GANDA", rincian: { pembelian_id: j.data.pembelian.id, tanggal: "2027-01-05" } });
    expect(await jejak(k)).toEqual(a);
    expect((await beli(k, PEMILIK, CV, { ...m, supplier_id: SUP.pkp })).ok).toBe(true);
  });

  it("DOKUMEN_ADA_DI_TOKO_LAIN: refused, saved with the owner's confirmation (warning), refused from a senior", async () => {
    const m = muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "1", 1000, { nomor_nota: "LINTAS-1", total_tampil: 1000 });
    expect((await aksi(k, PEMILIK, CV, "simpan_pembelian", m, o1)).ok).toBe(true);
    const m2 = { ...muatanBeli(SUP.non, BRG.cat, SJ.cat_kaleng, "1", 1000, { nomor_nota: "lintas-1", total_tampil: 1000 }),
      tanggal_nota: "2027-02-03", tanggal_terima: "2027-02-03" };
    expect(await aksi(k, PEMILIK, TOKO2, "simpan_pembelian", m2, o2)).toMatchObject({ kode: "DOKUMEN_ADA_DI_TOKO_LAIN",
      rincian: { toko_kode: "CV", tanggal: "2027-01-05" } });
    const j = await aksi(k, PEMILIK, TOKO2, "simpan_pembelian", { ...m2, dokumen_lain_dikonfirmasi: true }, o2);
    expect(j.ok).toBe(true);
    expect(j.peringatan).toEqual([expect.objectContaining({ kode: "DOKUMEN_ADA_DI_TOKO_LAIN", rincian: { toko_kode: "CV", tanggal: "2027-01-05", dikonfirmasi: true } })]);
    await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, pembelian_oleh_senior: true }, o1);
    try {
      const m3 = muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "1", 1000, { nomor_nota: "LINTAS-1", total_tampil: 1000,
        dokumen_lain_dikonfirmasi: true, persetujuan_id: "00000000-0000-4000-8000-0000000fffff" });
      expect(await aksi(k, SENIOR, CV, "simpan_pembelian", m3, o1)).toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "dokumen_lain_dikonfirmasi" } });
    } finally {
      await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, pembelian_oleh_senior: false }, o1);
    }
  });

  it("roles: a kasir never; a senior only with pembelian_oleh_senior; a non-member of TOKO2", async () => {
    expect((await aksi(k, KASIR, CV, "simpan_pembelian", muatanFikstur4(), o1)).kode).toBe("PERAN_TIDAK_BOLEH");
    expect(await aksi(k, SENIOR, CV, "simpan_pembelian", muatanFikstur4(), o1))
      .toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "pembelian_oleh_senior" } });
    expect((await aksi(k, SENIOR, TOKO2, "simpan_pembelian", muatanFikstur4(), o2)).kode).toBe("BUKAN_ANGGOTA");
  });
});

describe("tunai purchases, terms, quantities", () => {
  it("PEMBELIAN_TUNAI_BELUM_DIBAYAR for a cash purchase with nothing attached; jatuh_tempo = tanggal_nota", async () => {
    const j = await beli(k, PEMILIK, CV, muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "2", 5000, { cara_bayar: "tunai", jatuh_tempo: "2027-03-01" }));
    expect(j.data.pembelian).toMatchObject({ jatuh_tempo: "2027-01-05", sisa_utang: 10_000 });
    expect(j.peringatan.map((p) => p.kode)).toEqual(["PEMBELIAN_TUNAI_BELUM_DIBAYAR"]);
  });

  it("a store's simpan_syarat_supplier row sets a tempo purchase's due date there; the other store keeps supplier.tempo_hari", async () => {
    await aksiOk(k, PEMILIK, CV, "simpan_syarat_supplier", { versi: 1, supplier_id: SUP.non, tempo_hari: 3 }, o1);
    const a = await beli(k, PEMILIK, CV, muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "1", 1000));
    expect(a.data.pembelian.jatuh_tempo).toBe("2027-01-08");
    const b = await beli(k, PEMILIK, TOKO2, muatanBeli(SUP.non, BRG.cat, SJ.cat_kaleng, "1", 1000, { tanggal_nota: "2027-02-03", tanggal_terima: "2027-02-03" }), o2);
    expect(b.data.pembelian.jatuh_tempo).toBe("2027-02-17");
    const c = await beli(k, PEMILIK, CV, muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "1", 1000, { jatuh_tempo: "2027-04-01" }));
    expect(c.data.pembelian.jatuh_tempo).toBe("2027-04-01");
  });

  it("the quantity rule (rev 3.4): 0.5 m of a meter item at the line's cost per meter; a unit of isi 0.5 of a whole item is QTY_HARUS_BULAT", async () => {
    const j = await beli(k, PEMILIK, CV, muatanBeli(SUP.non, BRG.kabel, SJ.kabel_meter, "0.5", 7001));
    expect(j.data.pembelian).toMatchObject({ total: 3501 });
    expect(j.data.pembelian.baris[0]).toMatchObject({ qty_dasar: "0.500", biaya_satuan: 7002 }) // bb(3,501 · 1000, 500);
    expect(await lapisan(k, j.data.pembelian.baris[0].lapisan_stok_id)).toMatchObject({ qty_masuk: "0.500", qty_sisa: "0.500" });
    const b = await barangBaru(k, CV);
    const half = (await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: b.id },
      satuan: [{ id: b.sj, satuan: "lembar", isi: "1" }, { id: null, satuan: "setengah", isi: "0.5" }] }, o1)).data.satuan
      .find((s: { satuan: string }) => s.satuan === "setengah").id;
    expect((await beli(k, PEMILIK, CV, muatanBeli(SUP.non, b.id, half, "1", 1000))).kode).toBe("QTY_HARUS_BULAT");
    expect((await beli(k, PEMILIK, CV, muatanBeli(SUP.non, b.id, half, "2", 1000))).data.pembelian.baris[0].qty_dasar).toBe("1.000");
  });
});

describe("faktur masukan (catat_faktur_masukan, 4.6)", () => {
  let P = "";
  beforeAll(async () => {
    P = (await aksiOk(k, PEMILIK, CV, "simpan_pembelian", muatanFikstur4(), o1)).data.pembelian.id;
  });
  const faktur = (m: Record<string, unknown>, uid = PEMILIK) => aksi(k, uid, CV, "catat_faktur_masukan", { versi: 1, pembelian_id: P, jenis: "diterima",
    nomor_faktur: "010.000-27.12345678", tanggal_faktur: "2027-01-04", dpp: 28_755_255, ppn: 3_450_631, ...m }, o1);

  it("receipt: creditable on the store's row; FAKTUR_SUDAH_DITERIMA; dibatalkan needs alasan; then a new receipt saves", async () => {
    const j = await faktur({});
    expect(j.data.faktur_masukan).toMatchObject({ jenis: "diterima", dapat_dikreditkan: true, kredit_efektif: true });
    expect(j.peringatan).toEqual([]);
    const f = (await k.query("SELECT nomor_faktur, pkp_pembeli_pada_faktur FROM faktur_masukan WHERE id = $1", [j.data.faktur_masukan.id])).rows[0];
    expect(f).toEqual({ nomor_faktur: "0100002712345678", pkp_pembeli_pada_faktur: true });
    expect(await faktur({ nomor_faktur: "0100002799999999" })).toMatchObject({ kode: "FAKTUR_SUDAH_DITERIMA", rincian: { nomor_faktur: "0100002712345678" } });
    expect(await faktur({ jenis: "dibatalkan" })).toMatchObject({ kode: "ALASAN_WAJIB", rincian: { kolom: "alasan" } });
    const b = await faktur({ jenis: "dibatalkan", alasan: "Salah nomor", nomor_faktur: undefined });
    expect(b.data.faktur_masukan).toMatchObject({ jenis: "dibatalkan", dapat_dikreditkan: false });
    const r = (await k.query("SELECT nomor_faktur, ppn::int FROM faktur_masukan WHERE id = $1", [b.data.faktur_masukan.id])).rows[0];
    expect(r).toEqual({ nomor_faktur: "0100002712345678", ppn: 3_450_631 });
    expect((await faktur({ jenis: "dibatalkan", alasan: "lagi" })).kode).toBe("FAKTUR_BELUM_DITERIMA");
    const c = await faktur({ nomor_faktur: "0100002799999999", ppn: 3_450_000 });
    expect(c.ok).toBe(true);
    expect(c.peringatan).toEqual([expect.objectContaining({ kode: "PPN_FAKTUR_BEDA", rincian: { dihitung: 3_450_631, tertera: 3_450_000 } })]);
  });

  it("refusals: TANGGAL_DOKUMEN_TIDAK_VALID, PEMBELIAN_TIDAK_DITEMUKAN (also another store's), FAKTUR_SUPPLIER_NON_PKP, MUATAN_TIDAK_VALID", async () => {
    const baru = (await aksiOk(k, PEMILIK, CV, "simpan_pembelian", muatanFikstur4(), o1)).data.pembelian.id;
    expect(await faktur({ pembelian_id: baru, tanggal_faktur: "2027-01-06" })).toMatchObject({ kode: "TANGGAL_DOKUMEN_TIDAK_VALID", rincian: { kolom: "tanggal_faktur" } });
    expect((await faktur({ pembelian_id: "00000000-0000-4000-8000-0000000fffff" })).kode).toBe("PEMBELIAN_TIDAK_DITEMUKAN");
    const t2 = await beli(k, PEMILIK, TOKO2, muatanBeli(SUP.pkp, BRG.cat, SJ.cat_kaleng, "1", 1000, { tanggal_nota: "2027-02-03", tanggal_terima: "2027-02-03" }), o2);
    expect((await faktur({ pembelian_id: t2.data.pembelian.id })).kode).toBe("PEMBELIAN_TIDAK_DITEMUKAN");
    const non = await beli(k, PEMILIK, CV, muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "1", 1000));
    expect((await faktur({ pembelian_id: non.data.pembelian.id })).kode).toBe("FAKTUR_SUPPLIER_NON_PKP");
    expect(await aksi(k, PEMILIK, CV, "catat_faktur_masukan", { versi: 1, pembelian_id: P, pembagian_ongkir_id: P, jenis: "diterima" }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "dokumen" } });
    expect((await faktur({ nomor_faktur: "123" })).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await faktur({}, KASIR)).kode).toBe("PERAN_TIDAK_BOLEH");
    expect(await faktur({}, SENIOR)).toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "pembelian_oleh_senior" } });
  });

  it("a 16-digit npwp_penjual upgrades a 15-digit supplier NPWP (NPWP_SUPPLIER_DIPERBARUI); any other difference only warns", async () => {
    const s = (await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "PT Npwp Lima Belas Uji", npwp: "012345678901234",
      pkp: true, harga_termasuk_ppn: true } }, o1)).data.supplier.id;
    const p = (await beli(k, PEMILIK, CV, muatanBeli(s, BRG.trip, SJ.trip_lembar, "1", 111_000, { harga_termasuk_ppn: true }))).data.pembelian;
    const j = await aksiOk(k, PEMILIK, CV, "catat_faktur_masukan", { versi: 1, pembelian_id: p.id, jenis: "diterima", nomor_faktur: "0100002700000001",
      tanggal_faktur: "2027-01-05", dpp: 1, ppn: p.ppn, npwp_penjual: "0012345678901234" }, o1);
    expect(j.peringatan).toEqual([expect.objectContaining({ kode: "NPWP_SUPPLIER_DIPERBARUI",
      rincian: { supplier_id: s, npwp_lama: "012345678901234", npwp: "0012345678901234" } })]);
    expect((await k.query("SELECT npwp FROM supplier WHERE id = $1", [s])).rows[0].npwp).toBe("0012345678901234");
    const p2 = (await beli(k, PEMILIK, CV, muatanBeli(s, BRG.trip, SJ.trip_lembar, "1", 111_000, { harga_termasuk_ppn: true }))).data.pembelian;
    const j2 = await aksiOk(k, PEMILIK, CV, "catat_faktur_masukan", { versi: 1, pembelian_id: p2.id, jenis: "diterima", nomor_faktur: "0100002700000002",
      tanggal_faktur: "2027-01-05", dpp: 1, ppn: p2.ppn, npwp_penjual: "9999999999999999" }, o1);
    expect(j2.peringatan).toEqual([expect.objectContaining({ kode: "NPWP_FAKTUR_BEDA", rincian: { npwp_supplier: "0012345678901234", npwp_faktur: "9999999999999999" } })]);
    expect((await k.query("SELECT npwp FROM supplier WHERE id = $1", [s])).rows[0].npwp).toBe("0012345678901234");
  });
});

describe("PKP dates and putuskan_ppn_masukan (review R-E2)", () => {
  it("invoice before the store's PKP date, faktur after: PPN in cost, PKP_TANGGAL_BEDA, then dikreditkan; the reverse pair dibebankan", async () => {
    const m = { harga_termasuk_ppn: true, tanggal_terima: "2027-03-02" };
    const a = (await beli(k, PEMILIK, TOKO2, muatanBeli(SUP.pkp, BRG.cat, SJ.cat_kaleng, "10", 222_000, { ...m, tanggal_nota: "2027-02-27" }), o3)).data.pembelian;
    expect(a).toMatchObject({ total: 2_220_000, ppn_dapat_dikreditkan: false, dasar_biaya: 2_220_000 });
    const f = await aksiOk(k, PEMILIK, TOKO2, "catat_faktur_masukan", { versi: 1, pembelian_id: a.id, jenis: "diterima", nomor_faktur: "0100002700000101",
      tanggal_faktur: "2027-03-02", dpp: 1, ppn: a.ppn }, o3);
    expect(f.data.faktur_masukan).toMatchObject({ dapat_dikreditkan: false, kredit_efektif: false });
    expect(f.peringatan).toEqual([expect.objectContaining({ kode: "PKP_TANGGAL_BEDA", rincian: { pkp_nota: false, pkp_faktur: true } })]);
    const tidak = await aksi(k, PEMILIK, TOKO2, "putuskan_ppn_masukan", { versi: 1, pembelian_id: a.id, jenis: "dibebankan", alasan: "uji" }, o3);
    expect(tidak).toMatchObject({ kode: "KEPUTUSAN_PPN_TIDAK_SESUAI", rincian: { jenis: "dibebankan" } });
    expect((await aksi(k, PEMILIK, TOKO2, "putuskan_ppn_masukan", { versi: 1, pembelian_id: a.id, jenis: "dikreditkan" }, o3)).kode).toBe("ALASAN_WAJIB");
    const d = await aksiOk(k, PEMILIK, TOKO2, "putuskan_ppn_masukan", { versi: 1, pembelian_id: a.id, jenis: "dikreditkan", alasan: "Konsultan setuju" }, o3);
    expect(d.data.keputusan_ppn_masukan).toMatchObject({ jenis: "dikreditkan", jumlah: a.ppn, kredit_efektif: true });
    expect(await aksi(k, PEMILIK, TOKO2, "putuskan_ppn_masukan", { versi: 1, pembelian_id: a.id, jenis: "dikreditkan", alasan: "lagi" }, o3))
      .toMatchObject({ kode: "KEPUTUSAN_PPN_SUDAH_ADA", rincian: { keputusan_id: d.data.keputusan_ppn_masukan.id } });
    expect((await aksi(k, PEMILIK, TOKO2, "putuskan_ppn_masukan", { versi: 1, pembelian_id: a.id, jenis: "pembalikan",
      keputusan_id: "00000000-0000-4000-8000-0000000fffff", alasan: "x" }, o3)).kode).toBe("KEPUTUSAN_TIDAK_DITEMUKAN");
    const r = await aksiOk(k, PEMILIK, TOKO2, "putuskan_ppn_masukan", { versi: 1, pembelian_id: a.id, jenis: "pembalikan",
      keputusan_id: d.data.keputusan_ppn_masukan.id, alasan: "Salah" }, o3);
    expect(r.data.keputusan_ppn_masukan).toMatchObject({ jenis: "pembalikan", jumlah: a.ppn, kredit_efektif: false });
    // the reverse pair: invoice after the date (credited), faktur dated before
    const b = (await beli(k, PEMILIK, TOKO2, muatanBeli(SUP.pkp, BRG.cat, SJ.cat_kaleng, "10", 222_000, { ...m, tanggal_nota: "2027-03-02" }), o3)).data.pembelian;
    expect(b.ppn_dapat_dikreditkan).toBe(true);
    const f2 = await aksiOk(k, PEMILIK, TOKO2, "catat_faktur_masukan", { versi: 1, pembelian_id: b.id, jenis: "diterima", nomor_faktur: "0100002700000102",
      tanggal_faktur: "2027-02-27", dpp: 1, ppn: b.ppn }, o3);
    expect(f2.data.faktur_masukan).toMatchObject({ dapat_dikreditkan: true, kredit_efektif: true });
    expect(f2.peringatan.map((p) => p.kode)).toEqual(["PKP_TANGGAL_BEDA"]);
    const e = await aksiOk(k, PEMILIK, TOKO2, "putuskan_ppn_masukan", { versi: 1, pembelian_id: b.id, jenis: "dibebankan", alasan: "Faktur sebelum PKP" }, o3);
    expect(e.data.keputusan_ppn_masukan).toMatchObject({ jenis: "dibebankan", jumlah: b.ppn, kredit_efektif: false });
    // a non-PKP supplier's document cannot be credited; no PPN means nothing to decide
    const n = (await beli(k, PEMILIK, TOKO2, muatanBeli(SUP.non, BRG.cat, SJ.cat_kaleng, "1", 1000, { tanggal_nota: "2027-03-02", tanggal_terima: "2027-03-02" }), o3)).data.pembelian;
    expect((await aksi(k, PEMILIK, TOKO2, "putuskan_ppn_masukan", { versi: 1, pembelian_id: n.id, jenis: "dikreditkan", alasan: "x" }, o3)).kode)
      .toBe("KEPUTUSAN_PPN_TIDAK_SESUAI");
    expect((await aksi(k, SENIOR, CV, "putuskan_ppn_masukan", { versi: 1, pembelian_id: n.id, jenis: "dikreditkan", alasan: "x" }, o1)).kode)
      .toBe("PERAN_TIDAK_BOLEH");
  });

  it("[rev 3.8] (decision 220) TOKO2 while non-PKP: a PKP supplier's PPN is in its cost and dikreditkan is refused, with or without the faktur", async () => {
    // TOKO2 is non-PKP until its pkp true row of 2027-03-01: invoice and faktur in February
    const a = (await beli(k, PEMILIK, TOKO2, muatanBeli(SUP.pkp, BRG.cat, SJ.cat_kaleng, "2", 111_000,
      { harga_termasuk_ppn: true, tanggal_nota: "2027-02-03", tanggal_terima: "2027-02-03" }), o2)).data.pembelian;
    expect(a).toMatchObject({ total: 222_000, ppn: 22_000, ppn_dapat_dikreditkan: false, dasar_biaya: 222_000 });
    const tolak = { kode: "KEPUTUSAN_PPN_TIDAK_SESUAI", rincian: { jenis: "dikreditkan", sebab: "pembeli_non_pkp" } };
    const putus = () => aksi(k, PEMILIK, TOKO2, "putuskan_ppn_masukan", { versi: 1, pembelian_id: a.id, jenis: "dikreditkan", alasan: "Uji" }, o2);
    const n0 = await hitungBaris(k, "keputusan_ppn_masukan");
    expect(await putus()).toMatchObject(tolak);
    const f = await aksiOk(k, PEMILIK, TOKO2, "catat_faktur_masukan", { versi: 1, pembelian_id: a.id, jenis: "diterima", nomor_faktur: "0100002700000201",
      tanggal_faktur: "2027-02-03", dpp: 1, ppn: a.ppn }, o2);
    expect(f.data.faktur_masukan).toMatchObject({ dapat_dikreditkan: false, kredit_efektif: false });
    expect(await putus()).toMatchObject(tolak);
    expect(await hitungBaris(k, "keputusan_ppn_masukan")).toBe(n0);
    expect((await k.query("SELECT _kredit_ppn_efektif($1::uuid, NULL) AS x", [a.id])).rows[0].x).toBe(false);
  });
});

describe("the senior path (review R-F4)", () => {
  it("setting on: no approval -> MUATAN_TIDAK_VALID; rincian differs -> PERSETUJUAN_TIDAK_COCOK; the owner's matching approval saves", async () => {
    await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, pembelian_oleh_senior: true }, o1);
    try {
      const m = muatanFikstur4();
      expect(await aksi(k, SENIOR, CV, "simpan_pembelian", m, o1)).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "persetujuan_id" } });
      const rincian = { ...m } as Record<string, unknown>;
      delete rincian.versi;
      // a kasir may not ask; a senior's decision on this kind is refused
      expect((await aksi(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "pembelian", alasan: "x", rincian }, o1)).kode).toBe("PERAN_TIDAK_BOLEH");
      const minta = await aksiOk(k, SENIOR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "pembelian", alasan: "Nota supplier", rincian }, o1);
      const id = minta.data.permintaan_persetujuan.id;
      expect(minta.data.permintaan_persetujuan.nilai_banding).toBe(34_820_000);
      expect((await aksi(k, SENIOR, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir" }, o1)).kode)
        .toBe("PERAN_TIDAK_BOLEH");
      const n0 = await jejak(k);
      expect((await aksi(k, SENIOR, CV, "simpan_pembelian", { ...m, persetujuan_id: id }, o1)).kode).toBe("PERSETUJUAN_BELUM_DIPUTUSKAN");
      await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "ponsel" }, o1);
      expect(await aksi(k, SENIOR, CV, "simpan_pembelian", { ...m, catatan: "diubah", persetujuan_id: id }, o1))
        .toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "muatan" } });
      expect(await jejak(k)).toMatchObject({ pembelian: n0.pembelian, lapisan_stok: n0.lapisan_stok });
      const j = await aksi(k, SENIOR, CV, "simpan_pembelian", { ...m, persetujuan_id: id }, o1);
      expect(j.ok).toBe(true);
      expect((await aksi(k, SENIOR, CV, "simpan_pembelian", { ...muatanFikstur4(), persetujuan_id: id }, o1)).kode).toBe("PERSETUJUAN_SUDAH_DIPAKAI");
      // a freight bill and a payment the same way
      const og = { supplier_id: SUP.eks, nomor_tagihan: nomorBaru("EKS"), tanggal_tagihan: "2027-01-05", jumlah: 100_000, cara_bayar: "tempo",
        pembelian_id: [j.data.pembelian.id] };
      const s1 = await setuju(k, SENIOR, CV, "pembagian_ongkir", og);
      expect((await aksi(k, SENIOR, CV, "simpan_pembagian_ongkir", { versi: 1, ...og, persetujuan_id: s1 }, o1)).ok).toBe(true);
      const by = { supplier_id: SUP.pkp, tempat: "rekening", jumlah: 1000, alokasi: [{ pembelian_id: j.data.pembelian.id, jumlah: 1000 }] };
      const s2 = await setuju(k, SENIOR, CV, "bayar_supplier", by);
      expect((await aksi(k, SENIOR, CV, "bayar_supplier", { versi: 1, ...by, jumlah: 999, alokasi: [{ pembelian_id: j.data.pembelian.id, jumlah: 999 }],
        persetujuan_id: s2 }, o1)).kode).toBe("PERSETUJUAN_TIDAK_COCOK");
      expect((await aksi(k, SENIOR, CV, "bayar_supplier", { versi: 1, ...by, persetujuan_id: s2 }, o1)).ok).toBe(true);
      // reversal kinds stay the owner's
      expect((await aksi(k, SENIOR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "batalkan_pembelian", alasan: "x", rincian: {},
        rujukan_id: j.data.pembelian.id }, o1)).kode).toBe("PERAN_TIDAK_BOLEH");
      expect((await aksi(k, SENIOR, CV, "batalkan_pembelian", { versi: 1, pembelian_id: j.data.pembelian.id, alasan: "x", persetujuan_id: id }, o1)).kode)
        .toBe("PERAN_TIDAK_BOLEH");
    } finally {
      await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, pembelian_oleh_senior: false }, o1);
    }
  });
});

describe("freight bills (simpan_pembagian_ongkir, batalkan_pembagian_ongkir)", () => {
  it("refusals: SUPPLIER_BUKAN_EKSPEDISI, VOLUME_BARANG_KOSONG, TAGIHAN_ONGKIR_GANDA, ONGKIR_TOKO_LAIN, PEMBELIAN_TIDAK_DITEMUKAN, MUATAN", async () => {
    const p = (await aksiOk(k, PEMILIK, CV, "simpan_pembelian", muatanFikstur4(), o1)).data.pembelian;
    const b = await barangBaru(k, CV);
    const tanpaVol = (await beli(k, PEMILIK, CV, muatanBeli(SUP.non, b.id, b.sj, "2", 1000))).data.pembelian;
    const t2 = (await beli(k, PEMILIK, TOKO2, muatanBeli(SUP.non, BRG.cat, SJ.cat_kaleng, "1", 1000, { tanggal_nota: "2027-02-03", tanggal_terima: "2027-02-03" }), o2)).data.pembelian;
    const og = (m: Record<string, unknown>) => aksi(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: SUP.eks, nomor_tagihan: "EKS-R1",
      tanggal_tagihan: "2027-01-05", jumlah: 10_000, cara_bayar: "tempo", pembelian_id: [p.id], ...m }, o1);
    // a line of bonus goods (harga_satuan 0) beside a paid one
    const bonus = (await beli(k, PEMILIK, CV, { ...muatanBeli(SUP.non, b.id, b.sj, "5", 0), baris: [
      { barang_id: b.id, satuan_jual_id: b.sj, qty: "5", harga_satuan: 0 }, { barang_id: b.id, satuan_jual_id: b.sj, qty: "1", harga_satuan: 10 }] })).data.pembelian;
    const a = await jejak(k);
    expect(await og({ supplier_id: SUP.pkp })).toMatchObject({ kode: "SUPPLIER_BUKAN_EKSPEDISI", rincian: { supplier_id: SUP.pkp } });
    expect(await og({ pembelian_id: [p.id, tanpaVol.id] })).toMatchObject({ kode: "VOLUME_BARANG_KOSONG", rincian: { kode: [expect.stringMatching(/^UJI-B/)] } });
    expect(await og({ pembelian_id: [p.id, t2.id] })).toMatchObject({ kode: "ONGKIR_TOKO_LAIN", rincian: { pembelian_id: t2.id } });
    expect(await og({ pembelian_id: undefined, baris_pembelian_id: [t2.baris[0].id] })).toMatchObject({ kode: "ONGKIR_TOKO_LAIN" });
    expect((await og({ pembelian_id: ["00000000-0000-4000-8000-0000000fffff"] })).kode).toBe("PEMBELIAN_TIDAK_DITEMUKAN");
    expect((await og({ pembelian_id: [p.id, p.id] })).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await og({ baris_pembelian_id: [p.baris[0].id] })).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await og({ pembelian_id: [] })).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await og({ ppn_tertera: 10_001 })).kode).toBe("MUATAN_TIDAK_VALID");
    expect(await og({ tanggal_tagihan: "2027-01-06" })).toMatchObject({ kode: "TANGGAL_DOKUMEN_TIDAK_VALID", rincian: { kolom: "tanggal_tagihan" } });
    expect(await og({ jatuh_tempo: "2027-01-04" })).toMatchObject({ kode: "TANGGAL_DOKUMEN_TIDAK_VALID", rincian: { kolom: "jatuh_tempo" } });
    expect((await og({ supplier_id: "00000000-0000-4000-8000-0000000fffff" })).kode).toBe("SUPPLIER_TIDAK_DITEMUKAN");
    expect((await aksi(k, KASIR, CV, "simpan_pembagian_ongkir", { versi: 1 }, o1)).kode).toBe("PERAN_TIDAK_BOLEH");
    // [rev 3.8] (decision 222) metode 'nilai' over goods bought at 0 only: every weight 0, a readable refusal
    expect(await og({ metode: "nilai", pembelian_id: undefined, baris_pembelian_id: [bonus.baris[0].id] }))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "metode", metode: "nilai", sebab: "bobot_nol" } });
    expect((await og({})).ok).toBe(true);
    expect(await og({ nomor_tagihan: " eks-r1" })).toMatchObject({ kode: "TAGIHAN_ONGKIR_GANDA" });
    // by value and by quantity (no volume needed)
    const v = await og({ nomor_tagihan: "EKS-R2", metode: "nilai", pembelian_id: [p.id, tanpaVol.id] });
    expect(v.data.pembagian_ongkir.baris.map((x: { bagian: number }) => x.bagian).reduce((s: number, x: number) => s + x, 0)).toBe(10_000);
    const q = await og({ nomor_tagihan: "EKS-R3", metode: "qty", pembelian_id: [tanpaVol.id] });
    expect(q.data.pembagian_ongkir.baris[0]).toMatchObject({ bagian: 10_000, ongkir_satuan: 5000 });
    // the same bill number in the other store: DOKUMEN_ADA_DI_TOKO_LAIN unless confirmed
    const og2 = { versi: 1, supplier_id: SUP.eks, nomor_tagihan: "EKS-R1", tanggal_tagihan: "2027-02-03", jumlah: 1000, metode: "qty", cara_bayar: "tempo", pembelian_id: [t2.id] };
    expect((await aksi(k, PEMILIK, TOKO2, "simpan_pembagian_ongkir", og2, o2)).kode).toBe("DOKUMEN_ADA_DI_TOKO_LAIN");
    expect((await aksi(k, PEMILIK, TOKO2, "simpan_pembagian_ongkir", { ...og2, dokumen_lain_dikonfirmasi: true }, o2)).ok).toBe(true);
  });

  it("ONGKIR_NOL writes no susulan row; a PKP expedition's PPN is credited only with the store's ppn_ongkir_dikreditkan", async () => {
    const p = (await beli(k, PEMILIK, CV, muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "1000", 10))).data.pembelian;
    const n = await hitungBaris(k, "penyelesaian_stok");
    const j = await aksiOk(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: SUP.eks, nomor_tagihan: nomorBaru("EKS"),
      tanggal_tagihan: "2027-01-05", jumlah: 1, cara_bayar: "tempo", pembelian_id: [p.id] }, o1);
    expect(j.peringatan).toEqual([expect.objectContaining({ kode: "ONGKIR_NOL" })]);
    expect(j.data.pembagian_ongkir).toMatchObject({ pembulatan_nilai: 1, baris: [expect.objectContaining({ bagian: 1, ongkir_satuan: 0, modal: 10 })] });
    expect(await hitungBaris(k, "penyelesaian_stok")).toBe(n);
    const ekspkp = (await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "PT Ekspedisi Pkp Uji", pkp: true,
      harga_termasuk_ppn: true, ekspedisi: true } }, o1)).data.supplier.id;
    const t = await aksiOk(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: ekspkp, nomor_tagihan: nomorBaru("EKS"),
      tanggal_tagihan: "2027-01-05", jumlah: 111_000, ppn_tertera: 11_000, cara_bayar: "tempo", pembelian_id: [p.id] }, o1);
    expect(t.data.pembagian_ongkir).toMatchObject({ ppn_dikreditkan: false, nilai_dibagi: 111_000 });
  });

  it("PEMBELIAN_ADA_ONGKIR until the freight bill is reversed; batalkan_pembagian_ongkir takes the freight back off the layers", async () => {
    const p = (await aksiOk(k, PEMILIK, CV, "simpan_pembelian", muatanFikstur4(), o1)).data.pembelian;
    const o = (await aksiOk(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: SUP.eks, nomor_tagihan: nomorBaru("EKS"),
      tanggal_tagihan: "2027-01-05", jumlah: 4_921_500, cara_bayar: "tempo", pembelian_id: [p.id] }, o1)).data.pembagian_ongkir;
    const sb = await setuju(k, PEMILIK, CV, "batalkan_pembelian", {}, p.id);
    expect(await aksi(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: p.id, alasan: "Salah", persetujuan_id: sb }, o1))
      .toMatchObject({ kode: "PEMBELIAN_ADA_ONGKIR", rincian: { pembagian_ongkir_id: [o.id] } });
    const so = await setuju(k, PEMILIK, CV, "batalkan_pembagian_ongkir", {}, o.id);
    expect((await aksi(k, PEMILIK, CV, "batalkan_pembagian_ongkir", { versi: 1, pembagian_ongkir_id: o.id, persetujuan_id: so }, o1)).kode).toBe("ALASAN_WAJIB");
    expect((await aksi(k, PEMILIK, CV, "batalkan_pembagian_ongkir", { versi: 1, pembagian_ongkir_id: o.id, alasan: "x", persetujuan_id: sb }, o1)).kode)
      .toBe("PERSETUJUAN_TIDAK_COCOK");
    const r = await aksiOk(k, PEMILIK, CV, "batalkan_pembagian_ongkir", { versi: 1, pembagian_ongkir_id: o.id, alasan: "Tagihan salah", persetujuan_id: so }, o1);
    expect(r.data).toMatchObject({ pembagian_ongkir: { id: o.id, status: "dibalik" }, kredit_supplier: 0 });
    expect(await sisaUtang(k, null, o.id)).toBe(0);
    for (const b of p.baris) expect((await lapisan(k, b.lapisan_stok_id)).biaya_tambahan).toBe(0);
    const ps = await k.query("SELECT sum(nilai_stok)::int AS s, sum(nilai_hpp)::int AS h FROM penyelesaian_stok WHERE lapisan_stok_id = ANY($1)",
      [p.baris.map((b: { lapisan_stok_id: string }) => b.lapisan_stok_id)]);
    expect(ps.rows[0]).toEqual({ s: 0, h: 0 });
    const so2 = await setuju(k, PEMILIK, CV, "batalkan_pembagian_ongkir", {}, o.id).catch((e: Error) => e.message);
    expect(so2).toContain("PEMBAGIAN_ONGKIR_SUDAH_DIBALIK");
    expect((await aksi(k, PEMILIK, CV, "batalkan_pembagian_ongkir", { versi: 1, pembagian_ongkir_id: p.id, alasan: "x", persetujuan_id: so }, o1)).kode)
      .toBe("PEMBAGIAN_ONGKIR_TIDAK_DITEMUKAN");
    // a freight bill can no longer name the reversed purchase's lines once it is reversed
    expect((await aksiOk(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: p.id, alasan: "Salah", persetujuan_id: sb }, o1)).data.pembelian.status)
      .toBe("dibalik");
    expect((await aksi(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: SUP.eks, nomor_tagihan: nomorBaru("EKS"),
      tanggal_tagihan: "2027-01-05", jumlah: 1000, cara_bayar: "tempo", pembelian_id: [p.id] }, o1)).kode).toBe("PEMBELIAN_SUDAH_DIBALIK");
  });

  it("a freight bill split by volume over a 12.3 m line and a whole-unit line: 8-decimal weights, shares add up exactly", async () => {
    const m = muatanBeli(SUP.non, BRG.kabel, SJ.kabel_meter, "12.3", 7000);
    (m.baris as unknown[]).push({ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "3", harga_satuan: 150_000 });
    const p = (await beli(k, PEMILIK, CV, m)).data.pembelian;
    const j = await aksiOk(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: SUP.eks, nomor_tagihan: nomorBaru("EKS"),
      tanggal_tagihan: "2027-01-05", jumlah: 123_457, cara_bayar: "tempo", pembelian_id: [p.id] }, o1);
    const ts = bagiOngkir({ nilai_dibagi: 123_457, metode: "volume", baris: [{ qty_dasar: "12.3", volume_m3: "0.03423" }, { qty_dasar: "3", volume_m3: "0.04465" }] });
    expect(j.data.pembagian_ongkir.baris.map((b: Record<string, unknown>) => [b.bobot, b.bagian, b.ongkir_satuan]))
      .toEqual(ts.baris.map((b) => [b.bobot, b.bagian, b.ongkir_satuan]));
    expect(j.data.pembagian_ongkir.pembulatan_nilai).toBe(ts.pembulatan_nilai);
    expect(ts.baris[0]!.bobot).toBe("0.42102900");
  });
});

describe("reversal and Koreksi of a purchase (4.6)", () => {
  it("batalkan_pembelian: needs an owner approval bound to the purchase; empties the layers; cancels the faktur; LEBIH_BAYAR_SUPPLIER", async () => {
    const p = (await aksiOk(k, PEMILIK, CV, "simpan_pembelian", muatanFikstur4({ faktur: { nomor_faktur: "0100002700000201",
      tanggal_faktur: "2027-01-04", dpp: 28_755_255, ppn: 3_450_631 }, bayar: { tempat: "rekening", jumlah: 1_000_000 } }), o1)).data.pembelian;
    const lain = (await aksiOk(k, PEMILIK, CV, "simpan_pembelian", muatanFikstur4(), o1)).data.pembelian;
    expect(await aksi(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: p.id, alasan: "x" }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "persetujuan_id" } });
    const salah = await setuju(k, PEMILIK, CV, "batalkan_pembelian", {}, lain.id);
    expect(await aksi(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: p.id, alasan: "x", persetujuan_id: salah }, o1))
      .toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "rujukan_id" } });
    const tolak = await setuju(k, PEMILIK, CV, "batalkan_pembelian", {}, p.id, o1, "ditolak");
    expect((await aksi(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: p.id, alasan: "x", persetujuan_id: tolak }, o1)).kode)
      .toBe("PERSETUJUAN_DITOLAK");
    const id = await setuju(k, PEMILIK, CV, "batalkan_pembelian", {}, p.id);
    expect((await aksi(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: p.id, persetujuan_id: id }, o1)).kode).toBe("ALASAN_WAJIB");
    const kunci = kunciBaru();
    const j = await aksiOk(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: p.id, alasan: "Nota dobel", persetujuan_id: id }, { ...o1, kunci });
    expect(j.data).toMatchObject({ pembelian: { id: p.id, status: "dibalik" }, kredit_supplier: 1_000_000 });
    expect(j.peringatan).toEqual([expect.objectContaining({ kode: "LEBIH_BAYAR_SUPPLIER", rincian: { jumlah: 1_000_000 } })]);
    expect((await aksi(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: p.id, alasan: "Nota dobel", persetujuan_id: id }, { ...o1, kunci })).ulangan).toBe(true);
    const rb = (await k.query("SELECT jenis, total::int, membalik_pembelian_id FROM pembelian WHERE id = $1", [j.data.pembalikan_id])).rows[0];
    expect(rb).toEqual({ jenis: "pembalikan", total: -34_820_000, membalik_pembelian_id: p.id });
    expect(await sisaUtang(k, p.id)).toBe(-1_000_000);
    for (const b of p.baris) {
      expect(await lapisan(k, b.lapisan_stok_id)).toMatchObject({ qty_sisa: "0.000" });
      const mv = await k.query("SELECT jenis, qty::text FROM mutasi_stok WHERE lapisan_stok_id = $1 ORDER BY qty DESC", [b.lapisan_stok_id]);
      expect(mv.rows).toEqual([{ jenis: "pembelian", qty: b.qty_dasar }, { jenis: "balik_pembelian", qty: `-${b.qty_dasar}` }]);
    }
    const f = await k.query("SELECT jenis FROM faktur_masukan WHERE pembelian_id = $1 ORDER BY dibuat_pada, jenis DESC", [p.id]);
    expect(f.rows.map((x) => x.jenis)).toEqual(["diterima", "dibatalkan"]);
    const s2 = await setuju(k, PEMILIK, CV, "batalkan_pembelian", {}, lain.id);
    expect((await aksi(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: p.id, alasan: "x", persetujuan_id: s2 }, o1)).kode).toBe("PEMBELIAN_SUDAH_DIBALIK");
    expect((await aksi(k, PEMILIK, CV, "catat_faktur_masukan", { versi: 1, pembelian_id: p.id, jenis: "diterima", nomor_faktur: "0100002700000209",
      tanggal_faktur: "2027-01-04", dpp: 1, ppn: 1 }, o1)).kode).toBe("PEMBELIAN_SUDAH_DIBALIK");
    // the same number saves again after the reversal
    expect((await beli(k, PEMILIK, CV, { ...muatanFikstur4(), nomor_nota: p.nomor_nota })).ok).toBe(true);
    // the other store never sees it
    const s3 = await setuju(k, PEMILIK, TOKO2, "batalkan_pembelian", {}, null, o2).catch((e: Error) => e.message);
    expect(s3).toContain("MUATAN_TIDAK_VALID");
    expect((await aksi(k, PEMILIK, TOKO2, "batalkan_pembelian", { versi: 1, pembelian_id: lain.id, alasan: "x", persetujuan_id: s2 }, o2)).kode)
      .toBe("PEMBELIAN_TIDAK_DITEMUKAN");
    expect((await aksi(k, SENIOR, CV, "batalkan_pembelian", { versi: 1, pembelian_id: lain.id, alasan: "x", persetujuan_id: s2 }, o1)).kode).toBe("PERAN_TIDAK_BOLEH");
  });

  it("koreksi_pembelian: the approval binds the replacement; KOREKSI_SUPPLIER_BEDA; the faktur is copied; payments carried up to the new total", async () => {
    const m = muatanFikstur4({ faktur: { nomor_faktur: "0100002700000301", tanggal_faktur: "2027-01-04", dpp: 28_755_255, ppn: 3_450_631 },
      bayar: { tempat: "rekening", jumlah: 30_000_000 } });
    const p = (await aksiOk(k, PEMILIK, CV, "simpan_pembelian", m, o1)).data.pembelian;
    const pengganti = { ...muatanFikstur4({ nomor_nota: p.nomor_nota }) } as Record<string, unknown>;
    delete pengganti.versi;
    (pengganti.baris as { qty: string }[])[1]!.qty = "50";
    pengganti.total_tampil = 80 * 209_000 + 50 * 181_000;
    const id = await setuju(k, PEMILIK, CV, "koreksi_pembelian", { pengganti }, p.id);
    expect((await aksi(k, PEMILIK, CV, "koreksi_pembelian", { versi: 1, pembelian_id: p.id, alasan: "Qty salah", persetujuan_id: id,
      pengganti: { ...pengganti, catatan: "lain" } }, o1))).toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "pengganti" } });
    expect((await aksi(k, PEMILIK, CV, "koreksi_pembelian", { versi: 1, pembelian_id: p.id, alasan: "x", persetujuan_id: id,
      pengganti: { ...pengganti, supplier_id: SUP.non } }, o1))).toMatchObject({ kode: "KOREKSI_SUPPLIER_BEDA", rincian: { supplier_id: SUP.pkp } });
    expect((await aksi(k, PEMILIK, CV, "koreksi_pembelian", { versi: 1, pembelian_id: p.id, alasan: "x", persetujuan_id: id,
      pengganti: { ...pengganti, bayar: { tempat: "rekening", jumlah: 1 } } }, o1)).kode).toBe("MUATAN_TIDAK_VALID");
    const j = await aksiOk(k, PEMILIK, CV, "koreksi_pembelian", { versi: 1, pembelian_id: p.id, alasan: "Qty salah", persetujuan_id: id, pengganti }, o1);
    const baru = j.data.pembelian_baru.pembelian;
    expect(baru.total).toBe(25_770_000);
    expect(j.data).toMatchObject({ pembelian_lama: { id: p.id, status: "dibalik" }, pindahan: 25_770_000, kredit_supplier: 4_230_000 });
    // the copied faktur still carries the old PPN: the replacement warns until the owner records the new one
    expect(j.peringatan).toEqual([expect.objectContaining({ kode: "PPN_FAKTUR_BEDA", rincian: { dihitung: baru.ppn, tertera: 3_450_631 } }),
      expect.objectContaining({ kode: "LEBIH_BAYAR_SUPPLIER", rincian: { jumlah: 4_230_000 } })]);
    expect(await sisaUtang(k, baru.id)).toBe(0);
    expect(await sisaUtang(k, p.id)).toBe(-4_230_000);
    expect((await k.query("SELECT mengganti_pembelian_id FROM pembelian WHERE id = $1", [baru.id])).rows[0].mengganti_pembelian_id).toBe(p.id);
    const f = await k.query("SELECT nomor_faktur, jenis FROM faktur_masukan WHERE pembelian_id = $1", [baru.id]);
    expect(f.rows).toEqual([{ nomor_faktur: "0100002700000301", jenis: "diterima" }]);
    expect(j.data.pembelian_baru.faktur_masukan_id).toBeTruthy();
  });
});

describe("the two stores never mix", () => {
  it("TOKO2's purchases, layers and debts stay in TOKO2; a CV document id is not found from TOKO2", async () => {
    const c = (await aksiOk(k, PEMILIK, CV, "simpan_pembelian", muatanFikstur4(), o1)).data.pembelian;
    const t = (await beli(k, PEMILIK, TOKO2, muatanBeli(SUP.pkp, BRG.cat, SJ.cat_kaleng, "3", 222_000, { harga_termasuk_ppn: true,
      tanggal_nota: "2027-02-03", tanggal_terima: "2027-02-03" }), o2)).data.pembelian;
    const r = await k.query(`SELECT DISTINCT b.toko_id AS a, l.toko_id AS b, m.toko_id AS c, br.toko_id AS d
      FROM pembelian b JOIN baris_pembelian bp ON bp.pembelian_id = b.id JOIN lapisan_stok l ON l.id = bp.lapisan_stok_id
      JOIN mutasi_stok m ON m.lapisan_stok_id = l.id JOIN barang br ON br.id = bp.barang_id WHERE b.id = ANY($1)`, [[c.id, t.id]]);
    for (const x of r.rows) expect(new Set([x.a, x.b, x.c, x.d]).size).toBe(1);
    expect((await aksi(k, PEMILIK, TOKO2, "catat_faktur_masukan", { versi: 1, pembelian_id: c.id, jenis: "diterima", nomor_faktur: "0100002700000401",
      tanggal_faktur: "2027-01-04", dpp: 1, ppn: 1 }, o2)).kode).toBe("PEMBELIAN_TIDAK_DITEMUKAN");
    expect((await aksi(k, PEMILIK, TOKO2, "putuskan_ppn_masukan", { versi: 1, pembelian_id: c.id, jenis: "dibebankan", alasan: "x" }, o2)).kode)
      .toBe("PEMBELIAN_TIDAK_DITEMUKAN");
    expect((await aksi(k, PEMILIK, TOKO2, "simpan_pembagian_ongkir", { versi: 1, supplier_id: SUP.eks, nomor_tagihan: nomorBaru("EKS"),
      tanggal_tagihan: "2027-02-03", jumlah: 1000, cara_bayar: "tempo", pembelian_id: [c.id] }, o2)).kode).toBe("ONGKIR_TOKO_LAIN");
    expect(await sisaUtang(k, t.id)).toBe(666_000);
    void W2;
  });
});

describe("sales below zero settled by a purchase (4.7)", () => {
  it("a sale past the stock leaves an open part at the last cost; the next purchase settles it exactly (STOK_MINUS_DISELESAIKAN)", async () => {
    const b = await barangBaru(k, CV, { harga: 300_000 });
    await beli(k, PEMILIK, CV, muatanBeli(SUP.non, b.id, b.sj, "10", 100_000));
    await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 0 }, o1);
    const n = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: b.id, satuan_jual_id: b.sj, qty: "15" }] }, o1);
    expect(n.ok).toBe(true);
    expect(n.peringatan.map((p) => p.kode)).toContain("STOK_MINUS");
    expect(await nilaiBarang(k, b.id)).toMatchObject({ hpp: 1_500_000, qty: "0.000", terbuka: "5.000" });
    const j = await beli(k, PEMILIK, CV, muatanBeli(SUP.non, b.id, b.sj, "20", 120_000));
    expect(j.data.penyelesaian).toEqual([{ barang_id: b.id, qty: "5.000", nilai_hpp: 100_000 }]);
    expect(j.peringatan).toEqual([expect.objectContaining({ kode: "STOK_MINUS_DISELESAIKAN" })]);
    expect(await nilaiBarang(k, b.id)).toEqual({ hpp: 1_600_000, stok: 1_800_000, buku: 1_800_000, qty: "15.000", terbuka: "0.000" });
  });
});

describe("packages/kontrak", () => {
  it("the zod schemas accept every payload the routines accepted in this file", async () => {
    const { ditolak, aksi: dilihat } = await zodMenerima(k);
    expect(ditolak).toEqual([]);
    for (const a of ["simpan_pembelian", "catat_faktur_masukan", "koreksi_pembelian", "batalkan_pembelian", "simpan_pembagian_ongkir",
      "batalkan_pembagian_ongkir", "putuskan_ppn_masukan", "minta_persetujuan", "bayar_supplier", "simpan_syarat_supplier"]) expect(dilihat).toContain(a);
  });
});
