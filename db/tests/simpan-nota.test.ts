// simpan_nota (spec 5): the happy paths (cash, transfer, tempo, faktur pajak, commission, fee, discount,
// approvals), every refusal code of 5.3 with nothing written, idempotent replay, the two stores kept apart,
// PKP vs non-PKP tax from the dated setting, fractional meter quantities, stock below zero (peringatan) and
// blokir mode, the print list, and the nota totals cross-checked with packages/hitung.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hitungNota } from "../../packages/hitung/src/index.ts";
import type { DbUji } from "./hitung-bantu.ts";
import { PERAN_PENULIS_UJI } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, PLG1, SENIOR, SJ, TOKO2, UMUM, W1, aksi, aksiOk, hitungBaris, isiUji, kunciBaru } from "./isi-uji.ts";
import { buatPersetujuan, isiPiutangAwal, isiStok, muatanNota, simpanNota, sisaStok } from "./jual-bantu.ts";

let db: DbUji;
let k: pg.Client;
let penulis: pg.Client;
/** 2027-02-03 10:00 WIB: store 2 sells from 2027-02-01 */
const W2 = "2027-02-03T03:00:00.000Z";
const o1 = { waktu: W1 };
const o2 = { waktu: W2 };
let PLG_FAKTUR = "", PLG_TANPA = "", PLG_KOMISI = "", PLG_MATI = "";
/** The WIB day of the one nota of this file that is saved on the real clock ("through the writer role and route A, at
 *  the real clock"): "" until then. On that real day the CV's counter of the day has moved before the tests further down
 *  save their nota at a fixed time on the same day (31 Dec 2026, 1 Jan 2027 and 3 Feb 2027 are such fixed days). */
let HARI_NOTA_NYATA = "";
/** The number the next counted CV nota of that day gets, read from the rows. */
const nomorCvBerikut = async (tanggal: string): Promise<string> => {
  const r = await k.query("SELECT coalesce(max(nomor_urut), 0)::int + 1 AS n FROM nota WHERE toko_id = $1 AND tanggal = $2", [CV, tanggal]);
  return `CV-${tanggal.slice(2).replace(/-/g, "")}-${String(r.rows[0].n).padStart(3, "0")}`;
};

/** CV's tax setting as hitung_nota takes it (tambah_pengaturan_pajak defaults, pkp true) */
let PAJAK_CV: Parameters<typeof hitungNota>[0]["pajak"];

beforeAll(async () => {
  db = await isiUji("simpan_nota");
  k = db.klien;
  penulis = await db.bukaSebagai(PERAN_PENULIS_UJI);
  await isiStok(k, CV, BRG.trip, "40", 80000);
  await isiStok(k, CV, BRG.trip, "40", 82000, "2026-11-26T03:00:00.000Z");
  await isiStok(k, CV, BRG.kabel, "500", 5000);
  await isiStok(k, TOKO2, BRG.cat, "20", 150000);
  await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, o1);
  const p = async (kode: string, nama: string, x: Record<string, unknown>) =>
    (await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode, nama, jenis: "langganan",
      orang_badan: "badan", ...x } }, { waktu: "2026-11-20T03:00:00.000Z" })).data.pelanggan.id as string;
  PLG_FAKTUR = await p("PLG-UJI2", "PT Uji Faktur", { jenis_identitas: "npwp", nomor_identitas: "0101010101010101", alamat: "Jl. Uji 2" });
  PLG_TANPA = await p("PLG-UJI3", "Toko Uji Tanpa Syarat", {});
  PLG_KOMISI = await p("PLG-UJI4", "Tukang Uji Komisi", { terima_komisi: true, jenis_identitas: "nik", nomor_identitas: "1111000011110000" });
  PLG_MATI = await p("PLG-UJI5", "Pelanggan Uji Nonaktif", { aktif: false });
  const r = await k.query(`SELECT pkp, aturan_pembulatan, tarif_ppn_bp, dpp_pembilang, dpp_penyebut, dasar_ppn_faktur, dasar_ppn_eceran
    FROM pengaturan_pajak WHERE toko_id = $1`, [CV]);
  PAJAK_CV = r.rows[0];
});
afterAll(async () => {
  await db?.tutup();
});

const trip = (qty: string) => ({ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty });
const kabel = (qty: string) => ({ barang_id: BRG.kabel, satuan_jual_id: SJ.kabel_meter, qty });

describe("simpan_nota: a cash sale to Umum (5.3, 5.4)", () => {
  it("saves the nota, its lines, payment, drawer money and stock; the answer is the 5.4 object", async () => {
    const sebelum = await sisaStok(k, BRG.trip);
    const j = await simpanNota(k, KASIR, CV, { baris: [trip("2"), kabel("2.5")], uang_diterima: 300000 }, o1);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const n = j.data.nota;
    expect(n.nomor).toBe("CV-270105-001");
    expect(n).toMatchObject({ tanggal: "2027-01-05", waktu: W1, toko_id: CV, asal: "kasir", jenis_nota: "eceran",
      kode_transaksi: "04", nomor_kertas: null, tanggal_dimasukkan: null, mengganti_nota_id: null, kasir_uid: KASIR,
      kasir_nama: "Kasir Uji", pelanggan_id: UMUM, tingkat_harga: "standar", jatuh_tempo: null, komisi: null,
      pembeli: { nama: "Umum", alamat: null, jenis_identitas: null, nomor_identitas: null },
      toko: { nama_nota: "CV UJI SENTOSA", alamat: "Jl. Uji Raya 1", npwp: null, telepon: "0210000000", rekening_bank: null, pkp: true } });
    expect(Object.keys(n).sort()).toEqual(["asal", "baris", "diskon", "dpp_nilai_lain", "harga_jual", "id", "jatuh_tempo",
      "jenis_nota", "kasir_nama", "kasir_uid", "kode_transaksi", "komisi", "mengganti_nota_id", "nomor", "nomor_kertas",
      "ongkir", "pelanggan_id", "pembayaran", "pembeli", "pembulatan", "ppn", "proyek_id", "subtotal", "tanggal", "tanggal_dimasukkan",
      "tingkat_harga", "toko", "toko_id", "total", "waktu"]);
    // the totals are packages/hitung's, from the same inputs
    const h = hitungNota({ pajak: PAJAK_CV, jenis_nota: "eceran", baris: [{ qty: "2", harga_satuan: 120000 }, { qty: "2.5", harga_satuan: 9000 }],
      diskon: 0, ongkir: 0 });
    expect(n).toMatchObject({ subtotal: h.subtotal, diskon: 0, ongkir: 0, total: h.total, harga_jual: h.harga_jual,
      dpp_nilai_lain: h.dpp_nilai_lain, ppn: h.ppn, pembulatan: h.pembulatan });
    expect(n.total).toBe(262500);
    expect(n.ppn).toBeGreaterThan(0);
    expect(n.baris).toHaveLength(2);
    expect(n.baris[0]).toEqual({ no_baris: 1, jenis_baris: "barang", barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar,
      kode_barang: "UJI-TRP9", nama_barang: "Triplek Uji 9 mm", satuan: "lembar", isi: "1.000", qty: "2.000", harga_satuan: 120000,
      sumber_harga: "tingkat", tingkat_dipakai: "standar", bruto: 240000, diskon_bagian: 0, jumlah: 240000,
      harga_jual: h.baris[0].harga_jual, dpp_nilai_lain: h.baris[0].dpp_nilai_lain, ppn: h.baris[0].ppn, pembulatan: h.baris[0].pembulatan });
    expect(n.baris[1]).toMatchObject({ qty: "2.500", satuan: "meter", bruto: 22500 });
    expect(n.pembayaran).toEqual([{ id: expect.any(String), jenis: "pada_nota", metode: "tunai", jumlah: 262500,
      uang_diterima: 300000, kembalian: 37500, referensi: null, nota_asal_id: null }]);
    expect(j.data.antrian_cetak_id).toBeNull();
    // the rows
    const u = await k.query("SELECT tempat, jenis, jumlah::int, sesi_kas_id IS NOT NULL AS sesi FROM mutasi_uang WHERE nota_id = $1", [n.id]);
    expect(u.rows).toEqual([{ tempat: "laci", jenis: "penjualan", jumlah: 262500, sesi: true }]);
    expect(await sisaStok(k, BRG.trip)).toBe((Number(sebelum) - 2).toFixed(3));
    const ms = await k.query("SELECT qty::text, biaya_satuan::int, nilai::int, terbuka FROM mutasi_stok WHERE nota_id = $1 ORDER BY barang_id = $2 DESC", [n.id, BRG.trip]);
    expect(ms.rows[0]).toEqual({ qty: "-2.000", biaya_satuan: 80000, nilai: -160000, terbuka: false });
    expect(await hitungBaris(k, "log_audit", "tabel = 'nota' AND rekaman_id = $1", [n.id])).toBe(1);
    // the stored rows give the same object again (a reprint)
    const r = await k.query("SELECT _nota_json($1) AS j", [n.id]);
    expect(r.rows[0].j).toEqual(JSON.parse(JSON.stringify(n)));
  });

  it("replays the stored answer for the same key and payload, and writes nothing again", async () => {
    const kunci = kunciBaru();
    const a = await simpanNota(k, KASIR, CV, { baris: [trip("1")] }, { ...o1, kunci });
    const nota = await hitungBaris(k, "nota");
    const b = await aksi(k, KASIR, CV, "simpan_nota", muatanNota({ baris: [trip("1")] }, a.data.nota.total), { ...o1, kunci });
    expect(b).toMatchObject({ ok: true, ulangan: true });
    expect(b.data.nota.id).toBe(a.data.nota.id);
    expect(await hitungBaris(k, "nota")).toBe(nota);
    const c = await aksi(k, KASIR, CV, "simpan_nota", muatanNota({ baris: [trip("2")] }, 240000), { ...o1, kunci });
    expect(c).toMatchObject({ ok: false, kode: "KUNCI_SUDAH_DIPAKAI" });
  });

  it("numbers follow on per store and day", async () => {
    const r = await k.query("SELECT nomor FROM nota WHERE toko_id = $1 AND tanggal = '2027-01-05' ORDER BY nomor_urut", [CV]);
    expect(r.rows.map((x) => x.nomor)).toEqual(["CV-270105-001", "CV-270105-002"]);
  });

  it("through the writer role and route A, at the real clock", async () => {
    // today (2026-12-07 on the test machine or later) is in the CV's selling period; paid by transfer, which needs no
    // drawer of today
    // (the day in Jakarta by PostgreSQL's own time zone table, not by tanggal_wib, which the action itself uses)
    const hariDb = async (): Promise<string> => (await k.query("SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date::text AS h")).rows[0].h;
    const sebelum = await hariDb();
    const j = await simpanNota(penulis, SENIOR, CV, { baris: [trip("1")], bayar: "transfer" });
    const sesudah = await hariDb();
    expect(j.ok, JSON.stringify(j)).toBe(true);
    HARI_NOTA_NYATA = j.data.nota.tanggal;
    // booked on the database's own WIB day (either of the two, if midnight passed while the nota was saved): the tests
    // further down lean on this day, so it is checked here and not taken on trust
    expect(sebelum).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect([sebelum, sesudah]).toContain(HARI_NOTA_NYATA);
    expect(j.data.nota.pembayaran[0]).toMatchObject({ metode: "transfer", uang_diterima: null, kembalian: null });
    const u = await k.query("SELECT tempat, sesi_kas_id FROM mutasi_uang WHERE nota_id = $1", [j.data.nota.id]);
    expect(u.rows).toEqual([{ tempat: "rekening", sesi_kas_id: null }]);
  });
});

describe("simpan_nota: prices, tiers, discount, fee, approvals", () => {
  it("a registered customer gets their own tier", async () => {
    const j = await simpanNota(k, KASIR, CV, { pelanggan_id: PLG1, baris: [trip("1"), kabel("10")] }, o1);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota.tingkat_harga).toBe("tukang");
    expect(j.data.nota.baris.map((b: { harga_satuan: number }) => b.harga_satuan)).toEqual([115000, 8500]);
    expect(j.data.nota.pembeli.nama).toBe("Bengkel Uji Makmur");
  });

  it("a cheaper tier than the customer's own needs an approval (TINGKAT_PERLU_PERSETUJUAN), and takes one", async () => {
    const j = await simpanNota(k, KASIR, CV, { tingkat_harga: "tukang", baris: [trip("1")] }, o1);
    expect(j).toMatchObject({ ok: false, kode: "TINGKAT_PERLU_PERSETUJUAN", rincian: { baris: 1, harga_tingkat: 115000, harga_sendiri: 120000 } });
    const kunci = kunciBaru(); // [rev 3.7] a cart approval names the cart's save key
    const id = await buatPersetujuan(k, "tingkat_murah", { diminta: KASIR, diputuskan: SENIOR, rincian: { tingkat_harga: "tukang", kunci_perangkat: kunci } });
    const ok = await simpanNota(k, KASIR, CV, { tingkat_harga: "tukang", persetujuan_tingkat_id: id, baris: [trip("1")] }, { ...o1, kunci });
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
    expect(ok.data.nota.total).toBe(115000);
    const d = await k.query("SELECT jenis_aksi, nilai_banding::int, permintaan_aksi_id FROM permintaan_persetujuan WHERE kunci_pakai = $1", [id]);
    expect(d.rows[0]).toMatchObject({ jenis_aksi: "tingkat_murah", nilai_banding: 115000 });
    // the approval is used once
    const lagi = await simpanNota(k, KASIR, CV, { tingkat_harga: "tukang", persetujuan_tingkat_id: id, baris: [trip("1")] }, o1);
    expect(lagi).toMatchObject({ ok: false, kode: "PERSETUJUAN_SUDAH_DIPAKAI" });
  });

  it("a dearer tier needs nothing", async () => {
    const j = await simpanNota(k, KASIR, CV, { pelanggan_id: PLG1, tingkat_harga: "standar", baris: [trip("1")] }, o1);
    expect(j.ok).toBe(true);
    expect(j.data.nota.total).toBe(120000);
  });

  // [rev 3.16] (decision 286) a manual price needs no approval. Worked example, CV (PKP from 2026-12-01; defaults
  // urutan_coretax, tarif 12.00 %, DPP 11/12, eceran on the total), Triplek Uji 2 lembar at a typed Rp 95,000
  // (its Standar price is Rp 120,000):
  //   bruto = subtotal = total = 2 x 95,000 = 190,000 (no discount, no fee)
  //   harga_jual = bb(190,000 x 12 x 10,000 / (12 x 10,000 + 11 x 1,200)) = bb(22,800,000,000 / 133,200) = bb(171,171.17) = 171,171
  //   dpp_nilai_lain = bb(171,171 x 11 / 12) = bb(156,906.75) = 156,907
  //   ppn = bb(156,907 x 1,200 / 10,000) = bb(18,828.84) = 18,829
  //   pembulatan = 190,000 - 171,171 - 18,829 = 0
  it("[rev 3.16] a kasir saves a manual price with no approval: sumber 'manual', the typed price, the tax of hitung", async () => {
    const j = await simpanNota(k, KASIR, CV, { baris: [{ ...trip("2"), harga_manual: { harga: 95000 } }] }, o1);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const n = j.data.nota;
    expect(n).toMatchObject({ subtotal: 190000, diskon: 0, ongkir: 0, total: 190000, harga_jual: 171171, dpp_nilai_lain: 156907,
      ppn: 18829, pembulatan: 0, kasir_uid: KASIR, toko: { pkp: true } });
    expect(n.baris).toHaveLength(1);
    expect(n.baris[0]).toMatchObject({ qty: "2.000", harga_satuan: 95000, sumber_harga: "manual", tingkat_dipakai: null, bruto: 190000,
      jumlah: 190000, harga_jual: 171171, dpp_nilai_lain: 156907, ppn: 18829, pembulatan: 0 });
    // the same figures as packages/hitung for that price
    const h = hitungNota({ pajak: PAJAK_CV, jenis_nota: "eceran", baris: [{ qty: "2", harga_satuan: 95000 }], diskon: 0, ongkir: 0 });
    expect({ subtotal: n.subtotal, total: n.total, harga_jual: n.harga_jual, dpp_nilai_lain: n.dpp_nilai_lain, ppn: n.ppn, pembulatan: n.pembulatan })
      .toEqual({ subtotal: h.subtotal, total: h.total, harga_jual: h.harga_jual, dpp_nilai_lain: h.dpp_nilai_lain, ppn: h.ppn, pembulatan: h.pembulatan });
    // no approval is referenced or used; the stock is taken as for any line
    const r = await k.query("SELECT harga_persetujuan_id FROM baris_nota WHERE nota_id = $1", [n.id]);
    expect(r.rows).toEqual([{ harga_persetujuan_id: null }]);
    expect(await hitungBaris(k, "permintaan_persetujuan", `permintaan_aksi_id = (SELECT permintaan_aksi_id FROM nota WHERE id = '${n.id}')`)).toBe(0);
    const ms = await k.query("SELECT qty::text FROM mutasi_stok WHERE nota_id = $1 AND jenis = 'penjualan'", [n.id]);
    expect(ms.rows.map((x) => x.qty)).toEqual(["-2.000"]);
  });

  it("[rev 3.16] who typed a manual price stays recorded: the nota's kasir, the line's sumber 'manual', the audit row's user", async () => {
    const kunci = kunciBaru();
    const j = await simpanNota(k, KASIR, CV, { baris: [trip("1"), { ...trip("1"), harga_manual: { harga: 99000 } }] }, { ...o1, kunci });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const n = (await k.query("SELECT kasir_uid, kasir_nama, kunci_perangkat FROM nota WHERE id = $1", [j.data.nota.id])).rows[0];
    expect(n).toMatchObject({ kasir_uid: KASIR, kunci_perangkat: kunci });
    expect(n.kasir_nama).toEqual(expect.any(String));
    const b = await k.query("SELECT no_baris, harga_satuan::int, sumber_harga, harga_persetujuan_id FROM baris_nota WHERE nota_id = $1 ORDER BY no_baris",
      [j.data.nota.id]);
    expect(b.rows).toEqual([{ no_baris: 1, harga_satuan: 120000, sumber_harga: "tingkat", harga_persetujuan_id: null },
      { no_baris: 2, harga_satuan: 99000, sumber_harga: "manual", harga_persetujuan_id: null }]);
    const a = await k.query("SELECT uid, aksi, kunci FROM log_audit WHERE tabel = 'nota' AND rekaman_id = $1", [j.data.nota.id]);
    expect(a.rows).toEqual([{ uid: KASIR, aksi: "simpan_nota", kunci }]);
  });

  it("[rev 3.16] a manual price that makes the total Rp 0 is still refused (TOTAL_TIDAK_VALID), nothing written", async () => {
    const nota = await hitungBaris(k, "nota");
    const j = await simpanNota(k, KASIR, CV, { baris: [{ ...trip("1"), harga_manual: { harga: 0 } }] }, o1);
    expect(j).toMatchObject({ ok: false, kode: "TOTAL_TIDAK_VALID" });
    expect(await hitungBaris(k, "nota")).toBe(nota);
  });

  it("a manual price that still carries an approval (an older device) is checked and used as before", async () => {
    const kunci = kunciBaru();
    const id = await buatPersetujuan(k, "harga_manual", { rincian: { satuan_jual_id: SJ.trip_lembar, harga: 100000, kunci_perangkat: kunci } });
    const ok = await simpanNota(k, KASIR, CV, { baris: [{ ...trip("1"), harga_manual: { harga: 100000, persetujuan_id: id } }, trip("1")] }, { ...o1, kunci });
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
    expect(ok.data.nota.baris[0]).toMatchObject({ harga_satuan: 100000, sumber_harga: "manual", tingkat_dipakai: null });
    expect(ok.data.nota.baris[1]).toMatchObject({ harga_satuan: 120000, sumber_harga: "tingkat" });
    const r = await k.query("SELECT harga_persetujuan_id FROM baris_nota WHERE nota_id = $1 AND no_baris = 1", [ok.data.nota.id]);
    expect(r.rows[0].harga_persetujuan_id).toBe(id);
  });

  it("approval refusals: not found, other store, other kind, undecided, refused, expired, above the approved value", async () => {
    const m = (id: string) => ({ baris: [{ ...trip("1"), harga_manual: { harga: 100000, persetujuan_id: id } }] });
    const hm = { satuan_jual_id: SJ.trip_lembar, harga: 100000 };
    expect((await simpanNota(k, KASIR, CV, m(kunciBaru()), o1)).kode).toBe("PERSETUJUAN_TIDAK_DITEMUKAN");
    const lain = await buatPersetujuan(k, "harga_manual", { toko: TOKO2 });
    expect((await simpanNota(k, KASIR, CV, m(lain), o1)).kode).toBe("PERSETUJUAN_TIDAK_DITEMUKAN");
    const jenis = await buatPersetujuan(k, "diskon");
    expect(await simpanNota(k, KASIR, CV, m(jenis), o1)).toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK",
      rincian: { jenis_aksi: "diskon", diharapkan: "harga_manual" } });
    expect((await simpanNota(k, KASIR, CV, m(await buatPersetujuan(k, "harga_manual", { keputusan: null, rincian: hm })), o1)).kode).toBe("PERSETUJUAN_BELUM_DIPUTUSKAN");
    expect((await simpanNota(k, KASIR, CV, m(await buatPersetujuan(k, "harga_manual", { keputusan: "ditolak", rincian: hm })), o1)).kode).toBe("PERSETUJUAN_DITOLAK");
    expect((await simpanNota(k, KASIR, CV, m(await buatPersetujuan(k, "harga_manual", { waktu: "2027-01-05T02:00:00.000Z", rincian: hm })), o1)).kode)
      .toBe("PERSETUJUAN_KEDALUWARSA");
    // [rev 3.56] undecided AND past its time: it can never be decided (putuskan_persetujuan refuses it), so the answer is "expired",
    // not "not decided yet": the till stops waiting and the cashier asks again. One minute before its time it is still "not decided yet".
    const basi = await buatPersetujuan(k, "harga_manual", { keputusan: null, waktu: "2027-01-05T02:00:00.000Z", rincian: hm });
    expect(await simpanNota(k, KASIR, CV, m(basi), { waktu: "2027-01-05T02:29:00.000Z" })).toMatchObject({ kode: "PERSETUJUAN_BELUM_DIPUTUSKAN" });
    expect(await simpanNota(k, KASIR, CV, m(basi), o1)).toMatchObject({ kode: "PERSETUJUAN_KEDALUWARSA",
      rincian: { persetujuan_id: basi, kedaluwarsa_pada: "2027-01-05T02:30:00.000Z" } });
    expect(await aksi(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: basi, keputusan: "disetujui", cara: "pin_di_kasir" }, o1))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_KEDALUWARSA" });
    expect(await simpanNota(k, KASIR, CV, m(await buatPersetujuan(k, "harga_manual", { nilai: 99999, rincian: hm })), o1)).toMatchObject({
      kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { nilai_banding: 100000, disetujui: 99999 } });
    // nothing of a refused request was kept: no 'dipakai' row of these
    expect(await hitungBaris(k, "permintaan_persetujuan", "jenis_baris = 'dipakai' AND jenis_aksi = 'diskon'")).toBe(0);
  });

  it("a discount up to 10 % of the goods is free; above it needs an approval; the shares follow hitung", async () => {
    const free = await simpanNota(k, KASIR, CV, { baris: [trip("2"), kabel("4")], diskon_nota: { jumlah: 27600, persetujuan_id: null } }, o1);
    expect(free.ok, JSON.stringify(free)).toBe(true);
    const h = hitungNota({ pajak: PAJAK_CV, jenis_nota: "eceran", baris: [{ qty: "2", harga_satuan: 120000 }, { qty: "4", harga_satuan: 9000 }],
      diskon: 27600, ongkir: 0 });
    expect(free.data.nota).toMatchObject({ subtotal: 276000, diskon: 27600, total: h.total, ppn: h.ppn, harga_jual: h.harga_jual });
    expect(free.data.nota.baris.map((b: { diskon_bagian: number }) => b.diskon_bagian)).toEqual(h.baris.map((b) => b.diskon_bagian));
    const lebih = await simpanNota(k, KASIR, CV, { baris: [trip("2"), kabel("4")], diskon_nota: { jumlah: 27601, persetujuan_id: null } }, o1);
    expect(lebih).toMatchObject({ ok: false, kode: "DISKON_PERLU_PERSETUJUAN", rincian: { batas: 0, batas_persen: 10, subtotal: 276000 } });
    const kunci = kunciBaru();
    const id = await buatPersetujuan(k, "diskon", { rincian: { jumlah: 50000, kunci_perangkat: kunci } });
    const ok = await simpanNota(k, KASIR, CV, { baris: [trip("2"), kabel("4")], diskon_nota: { jumlah: 50000, persetujuan_id: id } }, { ...o1, kunci });
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
    const n = await k.query("SELECT diskon_persetujuan_id FROM nota WHERE id = $1", [ok.data.nota.id]);
    expect(n.rows[0].diskon_persetujuan_id).toBe(id);
    // a discount above the goods is hitung's DISKON_TIDAK_VALID (an approval does not change that)
    const terlalu = await simpanNota(k, KASIR, CV, { baris: [trip("1")], diskon_nota: { jumlah: 120001, persetujuan_id: await buatPersetujuan(k, "diskon", { rincian: { jumlah: 120001 } }) } }, o1);
    expect(terlalu.kode).toBe("DISKON_TIDAK_VALID");
  });

  it("[rev 3.16] a manual price with a discount above the free limit still needs the discount approval", async () => {
    // subtotal 2 x 95,000 = 190,000; the free limit is 10 % = 19,000, so 19,001 needs an approval
    const m = (id: string | null) => ({ baris: [{ ...trip("2"), harga_manual: { harga: 95000 } }], diskon_nota: { jumlah: 19001, persetujuan_id: id } });
    expect(await simpanNota(k, KASIR, CV, m(null), o1)).toMatchObject({ ok: false, kode: "DISKON_PERLU_PERSETUJUAN",
      rincian: { batas: 0, batas_persen: 10, subtotal: 190000 } });
    const kunci = kunciBaru();
    const id = await buatPersetujuan(k, "diskon", { rincian: { jumlah: 19001, kunci_perangkat: kunci } });
    const ok = await simpanNota(k, KASIR, CV, m(id), { ...o1, kunci });
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
    expect(ok.data.nota).toMatchObject({ subtotal: 190000, diskon: 19001, total: 170999 });
    expect(ok.data.nota.baris[0]).toMatchObject({ harga_satuan: 95000, sumber_harga: "manual" });
    expect(await hitungBaris(k, "permintaan_persetujuan", `jenis_baris = 'dipakai' AND permintaan_id = '${id}'`)).toBe(1);
  });

  it("a delivery fee: a last line 'Ongkos kirim'; above the free limit needs an approval; outside 0..100,000,000 is refused", async () => {
    const j = await simpanNota(k, KASIR, CV, { baris: [trip("1")], ongkir: 30000 }, o1);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota).toMatchObject({ subtotal: 120000, ongkir: 30000, total: 150000 });
    expect(j.data.nota.baris[1]).toMatchObject({ no_baris: 2, jenis_baris: "ongkir", barang_id: null, satuan_jual_id: null,
      nama_barang: "Ongkos kirim", qty: "1.000", isi: null, harga_satuan: 30000, sumber_harga: "ongkir", tingkat_dipakai: null });
    expect((await simpanNota(k, KASIR, CV, { baris: [trip("1")], ongkir: 500001 }, o1))).toMatchObject({
      kode: "ONGKIR_PERLU_PERSETUJUAN", rincian: { batas: 500000 } });
    expect((await simpanNota(k, KASIR, CV, { baris: [trip("1")], ongkir: 100000001, persetujuan_ongkir_id: kunciBaru() }, o1)).kode)
      .toBe("ONGKIR_TIDAK_VALID");
    expect((await simpanNota(k, KASIR, CV, { baris: [trip("1")], ongkir: -1 }, o1)).kode).toBe("ONGKIR_TIDAK_VALID");
    const kunci = kunciBaru();
    const id = await buatPersetujuan(k, "ongkir", { rincian: { ongkir: 600000, kunci_perangkat: kunci } });
    const ok = await simpanNota(k, KASIR, CV, { baris: [trip("1")], ongkir: 600000, persetujuan_ongkir_id: id }, { ...o1, kunci });
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
  });

  it("a missing tier price falls back to Standar with the warning HARGA_STANDAR_DIPAKAI; no price at all is HARGA_TIDAK_ADA", async () => {
    const b = await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: null, kode: "UJI-LEM", nama: "Lem Uji",
      kategori: "Lem", satuan_dasar: "botol" }, satuan: [{ id: null, satuan: "botol", isi: "1" }, { id: null, satuan: "dus", isi: "12" }] },
      { waktu: "2026-11-20T03:00:00.000Z" });
    const [botol, dus] = ["botol", "dus"].map((s) => b.data.satuan.find((x: { satuan: string }) => x.satuan === s).id);
    await aksiOk(k, PEMILIK, CV, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: botol, tingkat: "standar", harga: 15000 }] },
      { waktu: "2026-11-20T03:00:00.000Z" });
    const j = await simpanNota(k, KASIR, CV, { pelanggan_id: PLG1, baris: [{ barang_id: b.data.barang.id, satuan_jual_id: botol, qty: "2" }] }, o1);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota.baris[0]).toMatchObject({ harga_satuan: 15000, sumber_harga: "standar_pengganti", tingkat_dipakai: "standar" });
    expect(j.peringatan.map((p) => p.kode)).toEqual(["HARGA_STANDAR_DIPAKAI", "BIAYA_TIDAK_DIKETAHUI", "STOK_MINUS"]);
    const t = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: b.data.barang.id, satuan_jual_id: dus, qty: "1" }] }, o1);
    expect(t.kode).toBe("HARGA_TIDAK_ADA");
  });
});

describe("simpan_nota: quantities (2.1 rule 7, rev 3.4)", () => {
  it("a meter item sells 0.5 and 2.7 m; a sheet item and a fraction of 2.25 m are refused", async () => {
    const j = await simpanNota(k, KASIR, CV, { baris: [kabel("0.5"), kabel("2.7"), { barang_id: BRG.kabel, satuan_jual_id: SJ.kabel_rol, qty: "0.5" }] }, o1);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota.baris.map((b: { qty: string; bruto: number }) => [b.qty, b.bruto])).toEqual([["0.500", 4500], ["2.700", 24300], ["0.500", 210000]]);
    const q = await k.query("SELECT qty_dasar::text FROM baris_nota WHERE nota_id = $1 ORDER BY no_baris", [j.data.nota.id]);
    expect(q.rows.map((x) => x.qty_dasar)).toEqual(["0.500", "2.700", "25.000"]);
    expect(await simpanNota(k, KASIR, CV, { baris: [kabel("2.25")] }, o1)).toMatchObject({ kode: "QTY_PECAHAN_TIDAK_VALID", rincian: { baris: 1 } });
    expect(await simpanNota(k, KASIR, CV, { baris: [trip("1"), trip("1.5")] }, o1)).toMatchObject({ kode: "QTY_HARUS_BULAT", rincian: { baris: 2 } });
    expect((await simpanNota(k, KASIR, CV, { baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_ikat, qty: "0.5" }] }, o1)).kode).toBe("QTY_HARUS_BULAT");
    expect((await simpanNota(k, KASIR, CV, { baris: [{ barang_id: BRG.kabel, satuan_jual_id: SJ.kabel_rol, qty: "99999999999" }] }, o1)).kode).toBe("QTY_TIDAK_VALID");
    expect((await simpanNota(k, KASIR, CV, { baris: [kabel("0")] }, o1))).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "baris[1].qty" } });
    expect((await simpanNota(k, KASIR, CV, { baris: [trip("1"), { ...kabel("1"), qty: 1 as unknown as string }] }, o1)))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "baris[2].qty" } });
  });
});

describe("simpan_nota: stock", () => {
  it("FIFO across layers, at each layer's cost; below zero leaves an open movement and STOK_MINUS", async () => {
    const sisa = Number(await sisaStok(k, BRG.trip));
    const j = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_ikat, qty: String(Math.floor(sisa / 10) + 1) }] }, o1);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const kurang = (Math.floor(sisa / 10) + 1) * 10 - sisa;
    expect(j.peringatan).toEqual([{ kode: "STOK_MINUS", pesan: expect.any(String), rincian: { barang_id: BRG.trip, kode: "UJI-TRP9", kurang: kurang.toFixed(3) } }]);
    expect(await sisaStok(k, BRG.trip)).toBe("0.000");
    const ms = await k.query("SELECT biaya_satuan::int, terbuka, biaya_sementara, qty::numeric FROM mutasi_stok WHERE nota_id = $1 ORDER BY terbuka, waktu", [j.data.nota.id]);
    expect(ms.rows.at(-1)).toMatchObject({ terbuka: true, biaya_sementara: true, biaya_satuan: 82000 });
    expect(ms.rows.filter((x) => !x.terbuka).map((x) => x.biaya_satuan)).toEqual(expect.arrayContaining([82000]));
  });

  it("blokir mode refuses STOK_TIDAK_CUKUP with what is needed and what is there; nothing is written", async () => {
    await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, stok_minus: "blokir" }, o1);
    try {
      const nota = await hitungBaris(k, "nota");
      const j = await simpanNota(k, KASIR, CV, { baris: [kabel("1"), trip("1"), kabel("1000")] }, o1);
      const kbl = await sisaStok(k, BRG.kabel);
      expect(j).toMatchObject({ ok: false, kode: "STOK_TIDAK_CUKUP" });
      // per item, the lines summed (kabel 1 + 1000 m), in barang_id order
      expect(j.rincian.baris).toEqual([{ barang_id: BRG.trip, kode: "UJI-TRP9", butuh: "1.000", ada: "0.000" },
        { barang_id: BRG.kabel, kode: "UJI-KBL", butuh: "1001.000", ada: kbl }].sort((a, b) => (a.barang_id < b.barang_id ? -1 : 1)));
      expect(await hitungBaris(k, "nota")).toBe(nota);
      const kb = await simpanNota(k, KASIR, CV, { baris: [kabel("1")] }, o1);
      expect(kb.ok).toBe(true);
    } finally {
      await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, stok_minus: "peringatan" }, o1);
    }
  });
});

describe("simpan_nota: payments (step 13)", () => {
  it("tempo for a customer with terms: no money row, due after the terms; over the limit or for Umum is refused", async () => {
    const j = await simpanNota(k, KASIR, CV, { pelanggan_id: PLG1, baris: [kabel("100")], bayar: "tempo" }, o1);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota.jatuh_tempo).toBe("2027-02-04");
    expect(await hitungBaris(k, "mutasi_uang", "nota_id = $1", [j.data.nota.id])).toBe(0);
    const lebih = await simpanNota(k, KASIR, CV, { pelanggan_id: PLG1, baris: [{ barang_id: BRG.kabel, satuan_jual_id: SJ.kabel_rol, qty: "12" }], bayar: "tempo" }, o1);
    expect(lebih).toMatchObject({ ok: false, kode: "TEMPO_LEWAT_LIMIT", rincian: { limit: 5000000, saldo: 850000, jumlah: 4800000 } });
    expect((await simpanNota(k, KASIR, CV, { baris: [trip("1")], bayar: "tempo" }, o1)).kode).toBe("TEMPO_PERLU_PELANGGAN");
    expect((await simpanNota(k, KASIR, CV, { pelanggan_id: PLG_TANPA, baris: [trip("1")], bayar: "tempo" }, o1)).kode).toBe("TEMPO_TIDAK_DIIZINKAN");
    // a tempo_lewat approval lets it through; with no terms the nota is due the same day
    const kunci = kunciBaru();
    const id = await buatPersetujuan(k, "tempo_lewat", { rincian: { pelanggan_id: PLG_TANPA, kunci_perangkat: kunci } });
    const ok = await simpanNota(k, KASIR, CV, { pelanggan_id: PLG_TANPA, baris: [trip("1")], bayar: "tempo", persetujuan_tempo_id: id }, { ...o1, kunci });
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
    expect(ok.data.nota.jatuh_tempo).toBe("2027-01-05");
  });

  it("an overdue balance refuses TEMPO_JATUH_TEMPO; an overdue balance in the other store is only a warning", async () => {
    const plg = (await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: "PLG-UJI6", nama: "Bengkel Uji Lama",
      jenis: "tukang", orang_badan: "orang_pribadi" } }, { waktu: "2026-11-20T03:00:00.000Z" })).data.pelanggan.id;
    for (const t of [CV, TOKO2]) {
      await aksiOk(k, PEMILIK, t, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: plg, tingkat_harga: "tukang", tempo_boleh: true,
        limit_tempo: 10000000, lama_tempo_hari: 30 }, { waktu: "2026-11-20T03:00:00.000Z" });
    }
    await isiPiutangAwal(k, TOKO2, plg, 400000, "2026-12-01", "AWAL-T2-1");
    const j = await simpanNota(k, KASIR, CV, { pelanggan_id: plg, baris: [trip("1")], bayar: "tempo" }, o1);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    // [rev 3.29, decision 301] a cashier of the CV only is warned, without the other store's id or the amount
    expect(j.peringatan).toContainEqual({ kode: "TEMPO_JATUH_TEMPO_TOKO_LAIN", pesan: expect.any(String), rincian: {} });
    expect(JSON.stringify(j)).not.toContain("400000");
    expect(JSON.stringify(j)).not.toContain(TOKO2);
    // a member of both stores is told which store and how much
    const jp = await simpanNota(k, PEMILIK, CV, { pelanggan_id: plg, baris: [trip("1")], bayar: "tempo" }, o1);
    expect(jp.ok, JSON.stringify(jp)).toBe(true);
    expect(jp.peringatan).toContainEqual({ kode: "TEMPO_JATUH_TEMPO_TOKO_LAIN", pesan: expect.any(String), rincian: { toko_id: TOKO2, saldo_lewat: 400000 } });
    await isiPiutangAwal(k, CV, plg, 250000, "2026-12-15", "AWAL-CV-1");
    expect(await simpanNota(k, KASIR, CV, { pelanggan_id: plg, baris: [trip("1")], bayar: "tempo" }, o1))
      .toMatchObject({ ok: false, kode: "TEMPO_JATUH_TEMPO", rincian: { saldo_lewat: 250000 } });
    // the other store's debt was never written on the CV, nor the CV's on store 2
    const r = await k.query("SELECT toko_id, sum(jumlah)::int AS j FROM piutang_awal WHERE pelanggan_id = $1 GROUP BY 1 ORDER BY 1", [plg]);
    expect(r.rows).toEqual([{ toko_id: CV, j: 250000 }, { toko_id: TOKO2, j: 400000 }]);
  });

  it("cash refusals: UANG_KURANG; one method per nota; the sum must be the total; transfer takes no cash given", async () => {
    expect(await simpanNota(k, KASIR, CV, { baris: [trip("1")], uang_diterima: 100000 }, o1))
      .toMatchObject({ kode: "UANG_KURANG", rincian: { jumlah: 120000, uang_diterima: 100000 } });
    expect((await simpanNota(k, KASIR, CV, { baris: [trip("1")], bayar: [{ metode: "tunai", jumlah: 60000 }, { metode: "transfer", jumlah: 60000 }],
      total_tampil: 120000 }, o1)).kode).toBe("BAYAR_CAMPUR_BELUM");
    expect(await simpanNota(k, KASIR, CV, { baris: [trip("1")], bayar: [{ metode: "tunai", jumlah: 100000 }], total_tampil: 120000 }, o1))
      .toMatchObject({ kode: "BAYAR_TIDAK_SAMA_TOTAL", rincian: { total: 120000, dibayar: 100000 } });
    expect(await simpanNota(k, KASIR, CV, { baris: [trip("1")], bayar: [{ metode: "transfer", jumlah: 120000, uang_diterima: 120000 }], total_tampil: 120000 }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pembayaran[1].uang_diterima" } });
    expect(await simpanNota(k, KASIR, CV, { baris: [trip("1")], bayar: [{ metode: "tunai", jumlah: 120000, referensi: "x" }], total_tampil: 120000 }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pembayaran[1].referensi" } });
  });

  it("METODE_TIDAK_AKTIF when the store has switched transfer or tempo off", async () => {
    await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, transfer_aktif: false, tempo_aktif: false }, o1);
    try {
      expect(await simpanNota(k, KASIR, CV, { baris: [trip("1")], bayar: "transfer" }, o1)).toMatchObject({ kode: "METODE_TIDAK_AKTIF", rincian: { metode: "transfer" } });
      expect(await simpanNota(k, KASIR, CV, { pelanggan_id: PLG1, baris: [trip("1")], bayar: "tempo" }, o1)).toMatchObject({ kode: "METODE_TIDAK_AKTIF", rincian: { metode: "tempo" } });
    } finally {
      await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, transfer_aktif: true, tempo_aktif: true }, o1);
    }
  });

  it("cash needs today's open drawer: SESI_KAS_HARI_LALU the next day, SESI_KAS_BELUM_DIBUKA with none", async () => {
    const besok = { waktu: "2027-01-06T03:00:00.000Z" };
    expect(await simpanNota(k, KASIR, CV, { baris: [trip("1")] }, besok)).toMatchObject({ kode: "SESI_KAS_HARI_LALU", rincian: { tanggal: "2027-01-05" } });
    // transfer needs no drawer
    expect((await simpanNota(k, KASIR, CV, { baris: [trip("1")], bayar: "transfer" }, besok)).ok).toBe(true);
    const s = await k.query("SELECT id FROM sesi_kas WHERE toko_terbuka = $1", [CV]);
    await aksiOk(k, KASIR, CV, "tutup_sesi_kas", { versi: 1, sesi_kas_id: s.rows[0].id, uang_dihitung: 0 }, besok);
    expect((await simpanNota(k, KASIR, CV, { baris: [trip("1")] }, besok)).kode).toBe("SESI_KAS_BELUM_DIBUKA");
    await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, besok);
    expect((await simpanNota(k, KASIR, CV, { baris: [trip("1")] }, besok)).ok).toBe(true);
  });
});

describe("simpan_nota: customer, faktur pajak and commission", () => {
  it("faktur pajak for a customer with NPWP and address; the refusals of step 6", async () => {
    const j = await simpanNota(k, KASIR, CV, { jenis_nota: "faktur_pajak", pelanggan_id: PLG_FAKTUR, baris: [trip("3")], bayar: "transfer" }, o1);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const h = hitungNota({ pajak: PAJAK_CV, jenis_nota: "faktur_pajak", baris: [{ qty: "3", harga_satuan: 120000 }], diskon: 0, ongkir: 0 });
    expect(j.data.nota).toMatchObject({ jenis_nota: "faktur_pajak", ppn: h.ppn, dpp_nilai_lain: h.dpp_nilai_lain,
      pembeli: { nama: "PT Uji Faktur", alamat: "Jl. Uji 2", jenis_identitas: "npwp", nomor_identitas: "0101010101010101" } });
    expect((await simpanNota(k, KASIR, CV, { jenis_nota: "faktur_pajak", baris: [trip("1")] }, o1)).kode).toBe("FAKTUR_PERLU_PELANGGAN");
    expect((await simpanNota(k, KASIR, CV, { jenis_nota: "faktur_pajak", pelanggan_id: PLG1, baris: [trip("1")] }, o1)).kode).toBe("FAKTUR_IDENTITAS_KURANG");
    await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: PLG_TANPA, jenis_identitas: "nik", nomor_identitas: "1010101010101010" } }, o1);
    expect((await simpanNota(k, KASIR, CV, { jenis_nota: "faktur_pajak", pelanggan_id: PLG_TANPA, baris: [trip("1")] }, o1)).kode).toBe("FAKTUR_ALAMAT_KURANG");
  });

  it("PELANGGAN_TIDAK_DITEMUKAN, PELANGGAN_NONAKTIF", async () => {
    expect((await simpanNota(k, KASIR, CV, { pelanggan_id: kunciBaru(), baris: [trip("1")] }, o1)).kode).toBe("PELANGGAN_TIDAK_DITEMUKAN");
    expect((await simpanNota(k, KASIR, CV, { pelanggan_id: PLG_MATI, baris: [trip("1")] }, o1)).kode).toBe("PELANGGAN_NONAKTIF");
  });

  // [rev 3.52] (decisions 383, 384) the commission is computed: the price difference against the recipient's own tier,
  // without its PPN on the PKP CV; terima_komisi is no longer required. db/tests/komisi-proyek.test.ts covers it in full.
  it("a commission is recorded on the nota; its recipient is checked and its amount computed", async () => {
    // PLG1 (tier tukang 115,000) on a sheet at Standar 120,000: selisih 5,000, komisi bb(5,000 x 120,000, 133,200) = 4,505
    const j = await simpanNota(k, KASIR, CV, { baris: [trip("1")], komisi: { penerima_id: PLG1, jumlah: 4505 } }, o1);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota.komisi).toEqual({ penerima_id: PLG1, jumlah: 4505 });
    expect((await simpanNota(k, KASIR, CV, { baris: [trip("1")], komisi: { penerima_id: UMUM, jumlah: 5000 } }, o1)).kode).toBe("KOMISI_PENERIMA_TIDAK_VALID");
    const salah = await simpanNota(k, KASIR, CV, { baris: [trip("1")], komisi: { penerima_id: PLG1, jumlah: 120001 } }, o1);
    expect([salah.kode, salah.rincian]).toEqual(["KOMISI_BERUBAH", { komisi: 4505, selisih: 5000 }]);
    expect((await simpanNota(k, KASIR, CV, { baris: [trip("1")], komisi: { penerima_id: PLG1, jumlah: 0 } }, o1)).kode).toBe("KOMISI_BERUBAH");
    // PLG_KOMISI has no terms row: Standar, so a sale at Standar gives no commission
    const nol = await simpanNota(k, KASIR, CV, { baris: [trip("1")], komisi: { penerima_id: PLG_KOMISI, jumlah: 5000 } }, o1);
    expect([nol.kode, nol.rincian]).toEqual(["KOMISI_BERUBAH", { komisi: 0, selisih: 0 }]);
  });
});

describe("simpan_nota: the two stores never mix", () => {
  it("an item of store 2 on a CV nota is BARANG_TOKO_LAIN; nothing of either store moves", async () => {
    const stok = await sisaStok(k, BRG.cat);
    const nota = await hitungBaris(k, "nota");
    const j = await simpanNota(k, PEMILIK, CV, { baris: [trip("1"), { barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "1" }] }, o2);
    expect(j).toMatchObject({ ok: false, kode: "BARANG_TOKO_LAIN", rincian: { baris: 2, kode: "UJI-CAT", toko_pemilik: "TOKO2" } });
    expect(await sisaStok(k, BRG.cat)).toBe(stok);
    expect(await hitungBaris(k, "nota")).toBe(nota);
    // a CV item on a store 2 nota likewise
    expect((await simpanNota(k, PEMILIK, TOKO2, { baris: [trip("1")], bayar: "transfer" }, o2)).kode).toBe("BARANG_TOKO_LAIN");
  });

  it("store 2 sells nothing before its start (BELUM_MULAI_JUAL); from then on with its own number, no PPN (non-PKP)", async () => {
    expect(await simpanNota(k, PEMILIK, TOKO2, { baris: [{ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "1" }], bayar: "transfer" }, o1))
      .toMatchObject({ kode: "BELUM_MULAI_JUAL", rincian: { mulai_jual: "2027-02-01" } });
    const j = await simpanNota(k, PEMILIK, TOKO2, { baris: [{ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "2" }], bayar: "transfer" }, o2);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota).toMatchObject({ nomor: "TD-270203-001", toko_id: TOKO2, total: 500000, harga_jual: 500000, dpp_nilai_lain: 0,
      ppn: 0, pembulatan: 0, toko: { pkp: false, nama_nota: "TOKO UJI DUA" } });
    expect(await sisaStok(k, BRG.cat)).toBe("18.000");
    const r = await k.query("SELECT DISTINCT toko_id FROM mutasi_stok WHERE nota_id = $1 UNION SELECT DISTINCT toko_id FROM mutasi_uang WHERE nota_id = $1", [j.data.nota.id]);
    expect(r.rows).toEqual([{ toko_id: TOKO2 }]);
    // a faktur pajak from the non-PKP store
    expect((await simpanNota(k, PEMILIK, TOKO2, { jenis_nota: "faktur_pajak", pelanggan_id: PLG_FAKTUR,
      baris: [{ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "1" }], bayar: "transfer" }, o2)).kode).toBe("FAKTUR_TOKO_NON_PKP");
    // the CV's own numbering is untouched by store 2's: after store 2's nota the CV's next number is still the day's
    // first (except on the real 3 Feb 2027, when the nota saved on the real clock above took the first)
    const berikut = await nomorCvBerikut("2027-02-03");
    const cv = await simpanNota(k, PEMILIK, CV, { baris: [kabel("1")], bayar: "transfer" }, o2);
    expect(cv.data.nota.nomor).toBe(berikut);
    if (HARI_NOTA_NYATA !== "2027-02-03") expect(berikut).toBe("CV-270203-001");
    expect(cv.data.nota.ppn).toBeGreaterThan(0);
  });

  it("a cashier of the CV is no member of store 2 (BUKAN_ANGGOTA)", async () => {
    expect((await simpanNota(k, KASIR, TOKO2, { baris: [{ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "1" }], bayar: "transfer" }, o2)).kode)
      .toBe("BUKAN_ANGGOTA");
  });
});

describe("simpan_nota: the other refusals of 5.3, each writing nothing", () => {
  it.each([
    ["BARIS_KOSONG", { baris: [] }],
    ["BARANG_TIDAK_DITEMUKAN", { baris: [{ barang_id: "00000000-0000-4000-8000-000000009999", satuan_jual_id: "00000000-0000-4000-8000-000000009999", qty: "1" }] }],
    ["SATUAN_TIDAK_VALID", { baris: [{ barang_id: "trip", satuan_jual_id: "kabel_meter", qty: "1" }] }],
  ])("%s", async (kode, n) => {
    const b = (n.baris as { barang_id: string; satuan_jual_id: string; qty: string }[]).map((x) => ({ ...x,
      barang_id: x.barang_id === "trip" ? BRG.trip : x.barang_id, satuan_jual_id: x.satuan_jual_id === "kabel_meter" ? SJ.kabel_meter : x.satuan_jual_id }));
    const sebelum = await hitungBaris(k, "nota");
    const j = await simpanNota(k, KASIR, CV, { baris: b, total_tampil: 1 }, o1);
    expect(j.kode).toBe(kode);
    expect(await hitungBaris(k, "nota")).toBe(sebelum);
    const g = await k.query("SELECT kode FROM daftar_galat WHERE id = $1", [j.ref_galat]);
    expect(g.rows[0].kode).toBe(kode);
  });

  it("BARIS_TERLALU_BANYAK above 150 lines", async () => {
    expect((await simpanNota(k, KASIR, CV, { baris: Array.from({ length: 151 }, () => trip("1")), total_tampil: 1 }, o1)).kode).toBe("BARIS_TERLALU_BANYAK");
  });

  it("BARANG_NONAKTIF", async () => {
    const b = await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: null, kode: "UJI-MATI", nama: "Barang Uji Mati",
      kategori: "Lain", satuan_dasar: "pcs", aktif: false }, satuan: [{ id: null, satuan: "pcs", isi: "1" }] }, o1);
    expect((await simpanNota(k, KASIR, CV, { baris: [{ barang_id: b.data.barang.id, satuan_jual_id: b.data.satuan[0].id, qty: "1" }], total_tampil: 1 }, o1)).kode)
      .toBe("BARANG_NONAKTIF");
  });

  it("HARGA_BERUBAH carries the prices the database used", async () => {
    const j = await simpanNota(k, KASIR, CV, { baris: [trip("1"), kabel("2")], total_tampil: 5 }, o1);
    expect(j).toMatchObject({ kode: "HARGA_BERUBAH", pesan: "Harga berubah, muat ulang",
      rincian: { total_tampil: 5, total: 138000, baris: [{ no_baris: 1, harga_satuan: 120000 }, { no_baris: 2, harga_satuan: 9000 }] } });
  });

  it("payload refusals name the field", async () => {
    const m = muatanNota({ baris: [trip("1")] }, 120000);
    for (const [ubah, kolom] of [
      [{ jenis_nota: "struk" }, "jenis_nota"], [{ baris: "x" }, "baris"], [{ pembayaran: [] }, "pembayaran"],
      [{ total_tampil: null }, "total_tampil"], [{ salinan: 6 }, "salinan"], [{ perangkat: "x".repeat(41) }, "perangkat"],
      [{ pelanggan_id: "bukan" }, "pelanggan_id"], [{ diskon_nota: { jumlah: -1, persetujuan_id: null } }, "diskon_nota.jumlah"],
    ] as const) {
      expect(await aksi(k, KASIR, CV, "simpan_nota", { ...m, ...ubah }, o1), JSON.stringify(ubah))
        .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom } });
    }
    expect((await aksi(k, KASIR, CV, "simpan_nota", { ...m, versi: 2 }, o1)).kode).toBe("VERSI_MUATAN_TIDAK_DIDUKUNG");
  });

  it("the konsultan role runs no action (PERAN_TIDAK_BOLEH)", async () => {
    expect((await simpanNota(k, "uid-konsultan", CV, { baris: [trip("1")], total_tampil: 1 }, o1)).kode).toBe("PERAN_TIDAK_BOLEH");
  });
});

describe("simpan_nota: the print list", () => {
  it("minta_cetak puts the nota on the list with the store's copies, or the asked number", async () => {
    const j = await simpanNota(k, KASIR, CV, { baris: [trip("1")], minta_cetak: true, perangkat: "HP Uji" }, o1);
    expect(j.ok).toBe(true);
    const a = await k.query("SELECT * FROM antrian_cetak WHERE id = $1", [j.data.antrian_cetak_id]);
    expect(a.rows[0]).toMatchObject({ jenis_dokumen: "nota", nota_id: j.data.nota.id, salinan: 1, cetak_ulang: false, status: "menunggu",
      perangkat: "HP Uji", diminta_oleh: KASIR });
    const b = await simpanNota(k, KASIR, CV, { baris: [trip("1")], minta_cetak: true, salinan: 2 }, o1);
    expect((await k.query("SELECT salinan FROM antrian_cetak WHERE id = $1", [b.data.antrian_cetak_id])).rows[0].salinan).toBe(2);
  });
});

describe("simpan_nota: the WIB day (9)", () => {
  it("16:30Z on 31 Dec is still 2026-12-31; 17:30Z is 2027-01-01 with its own counter", async () => {
    // both read before either nota is saved: the second day's number must not move when the first day's nota is saved
    const [na, nb] = [await nomorCvBerikut("2026-12-31"), await nomorCvBerikut("2027-01-01")];
    const a = await simpanNota(k, KASIR, CV, { baris: [kabel("1")], bayar: "transfer" }, { waktu: "2026-12-31T16:30:00.000Z" });
    expect(a.data.nota).toMatchObject({ tanggal: "2026-12-31", nomor: na });
    const b = await simpanNota(k, KASIR, CV, { baris: [kabel("1")], bayar: "transfer" }, { waktu: "2026-12-31T17:30:00.000Z" });
    expect(b.data.nota).toMatchObject({ tanggal: "2027-01-01", nomor: nb });
    // the first nota of their own day, unless the nota of this file that is saved on the real clock fell on that day
    if (HARI_NOTA_NYATA !== "2026-12-31") expect(na).toBe("CV-261231-001");
    if (HARI_NOTA_NYATA !== "2027-01-01") expect(nb).toBe("CV-270101-001");
  });
});
