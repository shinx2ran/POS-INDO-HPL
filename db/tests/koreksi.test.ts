// Koreksi and Batalkan of a nota (spec 4.5 "Koreksi and Batalkan", "Koreksi money", "Batalkan money"; 4.7 stock
// back into layers and the settlement of sales below zero; 2.3.16-2.3.17). The replacement's number chain and
// tax, the money in each direction (tunai, transfer, tempo), every refusal, the approval (kind, value, expiry,
// single use), replay, two corrections at once, the two stores apart, the Coretax task, and stock back into
// exactly the layers it came from. Every name here is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, PLG1, SENIOR, SJ, TOKO2, TGL1, W1, aksi, aksiOk, hitungBaris, isiUji, kunciBaru, type Jawaban } from "./isi-uji.ts";
import { type NotaUji, buatPersetujuan, isiStok, muatanNota, rutin, simpanNota } from "./jual-bantu.ts";

let db: DbUji;
let k: pg.Client;
const o1 = { waktu: W1 };
const W2 = "2027-02-03T03:00:00.000Z";
const HARI2 = "2027-01-06T03:00:00.000Z";
let SESI = "";
let PKU = "";      // an item with little stock, for sales below zero
let SJ_PKU = "";
let BAUT = "";
let SJ_BAUT = "";
let PLG_NPWP = "";
let L_TRIP = "";
let L_KABEL_A = "";
let L_KABEL_B = "";

const trip = (qty: string) => ({ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty });
const kabel = (qty: string) => ({ barang_id: BRG.kabel, satuan_jual_id: SJ.kabel_meter, qty });
const pku = (qty: string) => ({ barang_id: PKU, satuan_jual_id: SJ_PKU, qty });
const baut = (qty: string) => ({ barang_id: BAUT, satuan_jual_id: SJ_BAUT, qty });

async function barangBaru(kode: string, harga: number): Promise<[string, string]> {
  const b = await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1,
    barang: { id: null, kode, nama: `Barang ${kode}`, kategori: "Uji", satuan_dasar: "kg" }, satuan: [{ id: null, satuan: "kg", isi: "1" }] }, o1);
  const sj = b.data.satuan[0].id as string;
  await aksiOk(k, PEMILIK, CV, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: sj, tingkat: "standar", harga }] }, o1);
  return [b.data.barang.id, sj];
}

beforeAll(async () => {
  db = await isiUji("koreksi");
  k = db.klien;
  L_TRIP = await isiStok(k, CV, BRG.trip, "100", 80000);
  L_KABEL_A = await isiStok(k, CV, BRG.kabel, "10", 5000, "2026-11-25T03:00:00.000Z");
  L_KABEL_B = await isiStok(k, CV, BRG.kabel, "50", 6000, "2026-11-26T03:00:00.000Z");
  await isiStok(k, TOKO2, BRG.cat, "20", 200000);
  [PKU, SJ_PKU] = await barangBaru("UJI-PKU", 30000);
  [BAUT, SJ_BAUT] = await barangBaru("UJI-BAUT", 2000);
  await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, transfer_aktif: true }, o1);
  PLG_NPWP = (await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: "PLG-UJI-NPWP",
    nama: "PT Uji Faktur", jenis: "kontraktor", orang_badan: "badan", jenis_identitas: "npwp", nomor_identitas: "0123456789012345",
    alamat: "Jl. Uji Faktur 9", jenis_nota_biasa: "faktur_pajak" } }, o1)).data.pelanggan.id;
  SESI = (await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 5000000 }, o1)).data.sesi_kas.id;
});
afterAll(async () => {
  await db?.tutup();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
const jual = async (n: NotaUji, uid = KASIR, opsi: J = o1): Promise<J> => {
  const j = await simpanNota(k, uid, CV, n, opsi);
  if (!j.ok) throw new Error(`simpan_nota: ${j.kode} ${JSON.stringify(j.rincian)}`);
  return j.data.nota;
};
/** The replacement payload of a Koreksi: a simpan_nota payload without versi and pembayaran. */
const pengganti = (n: NotaUji, total: number): J => {
  const { versi: _v, pembayaran: _p, ...p } = muatanNota(n, total);
  return p;
};
/** An approval of `jenis` asked by `diminta`, decided by `penyetuju` through the server path. */
async function setujui(jenis: string, notaId: string, rincian: J = {}, diminta = KASIR, penyetuju = PEMILIK, opsi: J = o1): Promise<string> {
  const m = await aksiOk(k, diminta, CV, "minta_persetujuan", { versi: 1, jenis_aksi: jenis, nota_id: notaId, alasan: "Salah ketik uji", rincian }, opsi);
  const id = m.data.permintaan_persetujuan.id as string;
  await aksiOk(k, penyetuju, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir" },
    { ...opsi, jalur: opsi.waktu ? undefined : "S" });
  return id;
}
/** The replacement's total, from the HARGA_BERUBAH answer of a send with total_tampil 1 (nothing is written). */
async function totalPengganti(notaId: string, n: NotaUji, opsi: J = o1): Promise<number> {
  const j = await aksi(k, KASIR, CV, "koreksi_nota", { versi: 1, nota_id: notaId, alasan: "Uji", persetujuan_id: kunciBaru(),
    pengganti: pengganti(n, 1), selisih: null }, opsi);
  expect(j.kode).toBe("HARGA_BERUBAH");
  return j.rincian.total;
}
/** A full Koreksi as the device does it: total, approval, then koreksi_nota. */
async function koreksi(notaId: string, n: NotaUji, selisih: J | null, opsi: J = o1, uid = KASIR): Promise<Jawaban> {
  const total = await totalPengganti(notaId, n, opsi);
  const id = await setujui("koreksi", notaId, { pengganti: { total_tampil: total } }, uid, PEMILIK, opsi);
  return aksi(k, uid, CV, "koreksi_nota", { versi: 1, nota_id: notaId, alasan: "Salah ketik uji", persetujuan_id: id,
    pengganti: pengganti(n, total), selisih }, opsi);
}
async function batalkan(notaId: string, pengembalian: J | null, opsi: J = o1, uid = KASIR): Promise<Jawaban> {
  const id = await setujui("batalkan", notaId, {}, uid, PEMILIK, opsi);
  return aksi(k, uid, CV, "batalkan_nota", { versi: 1, nota_id: notaId, alasan: "Batal uji", persetujuan_id: id, pengembalian }, opsi);
}
const dibayar = async (id: string) => Number((await k.query("SELECT _dibayar($1) AS d", [id])).rows[0].d);
const tempoSisa = async (id: string) => Number((await k.query(`SELECT coalesce(sum(jumlah), 0) - coalesce((SELECT sum(jumlah)
  FROM pembayaran WHERE nota_id = $1 AND jenis = 'pelunasan'), 0) AS s FROM pembayaran WHERE nota_id = $1 AND jenis = 'pada_nota'
  AND metode = 'tempo'`, [id])).rows[0].s);
const laci = async () => Number((await k.query(`SELECT s.modal_awal + coalesce(sum(u.jumlah), 0) AS j FROM sesi_kas s
  LEFT JOIN mutasi_uang u ON u.sesi_kas_id = s.id AND u.tempat = 'laci' WHERE s.id = $1 GROUP BY s.id`, [SESI])).rows[0].j);
const qtySisa = async (lapisan: string) => (await k.query("SELECT qty_sisa::text AS q FROM lapisan_stok WHERE id = $1", [lapisan])).rows[0].q as string;
const kejadian = async (id: string) => (await k.query("SELECT * FROM kejadian_nota WHERE nota_id = $1 ORDER BY jenis", [id])).rows;
/** Σ stock movements and Σ layer remainders of an item, and the identity of 4.7 (Σ qty_sisa = stock + open). */
async function identitas(barang: string): Promise<{ stok: string; lapisan: string; terbuka: string }> {
  const r = await k.query(`SELECT (SELECT coalesce(sum(qty), 0) FROM mutasi_stok WHERE barang_id = $1)::numeric(14,3)::text AS stok,
      (SELECT coalesce(sum(qty_sisa), 0) FROM lapisan_stok WHERE barang_id = $1)::numeric(14,3)::text AS lapisan,
      (SELECT coalesce(sum(_sisa_terbuka(id)), 0) FROM mutasi_stok WHERE barang_id = $1 AND terbuka AND qty < 0)::numeric(14,3)::text AS terbuka`, [barang]);
  return r.rows[0];
}
/** HPP of a nota (4.7): -Σ nilai of its line movements + Σ nilai_hpp of the settlements of its open movements. */
const hpp = async (nota: string) => Number((await k.query(`SELECT -coalesce((SELECT sum(nilai) FROM mutasi_stok WHERE nota_id = $1
  AND baris_nota_id IS NOT NULL), 0) + coalesce((SELECT sum(p.nilai_hpp) FROM penyelesaian_stok p JOIN mutasi_stok m ON m.id = p.mutasi_stok_id
  WHERE m.nota_id = $1), 0) AS h`, [nota])).rows[0].h);

describe("koreksi_nota: more to pay (tunai)", () => {
  let lama: J;
  let j: Jawaban;
  let laciSebelum = 0;
  beforeAll(async () => {
    lama = await jual({ baris: [trip("2")] });
    laciSebelum = await laci();
    j = await koreksi(lama.id, { baris: [trip("3"), kabel("2")] }, { metode: "tunai", uang_diterima: 200000 });
  });

  it("saves the replacement <old>-K, asal pengganti, pointing to the old nota; the old nota ends 'diganti'", async () => {
    expect(j).toMatchObject({ ok: true, kode: "OK" });
    const baru = j.data.nota_baru;
    expect(j.data.nota_lama).toEqual({ id: lama.id, nomor: lama.nomor });
    expect(baru).toMatchObject({ nomor: `${lama.nomor}-K`, asal: "pengganti", mengganti_nota_id: lama.id, tanggal: TGL1, toko_id: CV });
    expect((await k.query("SELECT nomor_urut FROM nota WHERE id = $1", [baru.id])).rows[0].nomor_urut).toBeNull();
    const [e] = await kejadian(lama.id);
    expect(e).toMatchObject({ jenis: "diganti", nota_akhir: lama.id, nota_pengganti_id: baru.id, alasan: "Salah ketik uji",
      dibuat_oleh: KASIR, tanggal: expect.any(Date) });
    expect(j.data.tugas_coretax).toBe(false);
  });

  it("the money: the old payment carried (pindahan, no money row), the difference paid in cash on the new nota", async () => {
    const T = j.data.nota_baru.total as number;
    expect(T).toBe(3 * 120000 + 2 * 9000);
    expect(j.data.pindahan).toEqual({ jumlah: 240000, pembayaran_id: expect.any(String) });
    expect(j.data.selisih).toEqual({ arah: "tambah", jumlah: T - 240000, pembayaran_id: expect.any(String) });
    const p = (await k.query("SELECT jenis, metode, jumlah::int, nota_asal_id, uang_diterima::int, kembalian::int, sesi_kas_id FROM pembayaran WHERE nota_id = $1 ORDER BY jenis",
      [j.data.nota_baru.id])).rows;
    expect(p).toEqual([
      { jenis: "pada_nota", metode: "tunai", jumlah: T - 240000, nota_asal_id: null, uang_diterima: 200000, kembalian: 200000 - (T - 240000), sesi_kas_id: SESI },
      { jenis: "pindahan", metode: "pindahan", jumlah: 240000, nota_asal_id: lama.id, uang_diterima: null, kembalian: null, sesi_kas_id: null }]);
    expect(await dibayar(j.data.nota_baru.id)).toBe(T);
    expect(await laci()).toBe(laciSebelum + (T - 240000));
    expect(j.data.nota_baru.pembayaran.map((x: J) => x.jenis).sort()).toEqual(["pada_nota", "pindahan"]);
  });

  it("the tax of the replacement is that of the same cart saved new (hitung of 5.3 step 11, nothing carried over)", async () => {
    const segar = await jual({ baris: [trip("3"), kabel("2")] });
    for (const f of ["subtotal", "total", "harga_jual", "dpp_nilai_lain", "ppn", "pembulatan", "pkp"]) {
      expect([f, j.data.nota_baru[f]]).toEqual([f, segar[f]]);
    }
    expect(j.data.nota_baru.baris.map((b: J) => [b.ppn, b.harga_jual])).toEqual(segar.baris.map((b: J) => [b.ppn, b.harga_jual]));
  });

  it("the stock: the old movement reversed into its own layer at the layer's cost, the replacement taken FIFO", async () => {
    const m = (await k.query(`SELECT jenis, qty::text, nilai::int, lapisan_stok_id, membalik_mutasi_id IS NOT NULL AS balik, nota_id, baris_nota_id IS NOT NULL AS baris
      FROM mutasi_stok WHERE nota_id = $1 ORDER BY qty`, [lama.id])).rows;
    expect(m).toEqual([
      { jenis: "penjualan", qty: "-2.000", nilai: -160000, lapisan_stok_id: L_TRIP, balik: false, nota_id: lama.id, baris: true },
      { jenis: "koreksi", qty: "2.000", nilai: 160000, lapisan_stok_id: L_TRIP, balik: true, nota_id: lama.id, baris: true }]);
    expect(await hpp(lama.id)).toBe(0);
    expect(await qtySisa(L_TRIP)).toBe(`${100 - 3 - 3}.000`); // the replacement and the fresh nota of the tax check
    expect(await hpp(j.data.nota_baru.id)).toBe(3 * 80000 + 2 * 5000);
  });

  it("the approval is used once, with nilai_banding = the larger total", async () => {
    const r = (await k.query("SELECT d.nilai_banding::int, m.jenis_aksi FROM permintaan_persetujuan d JOIN permintaan_persetujuan m ON m.id = d.kunci_pakai WHERE d.jenis_baris = 'dipakai' AND m.nota_id = $1",
      [lama.id])).rows;
    expect(r).toEqual([{ nilai_banding: j.data.nota_baru.total, jenis_aksi: "koreksi" }]);
    expect((await kejadian(lama.id))[0].persetujuan_id).toBe((await k.query("SELECT kunci_pakai FROM permintaan_persetujuan WHERE jenis_baris = 'dipakai' AND nota_id = $1", [lama.id])).rows[0].kunci_pakai);
  });

  it("the number chain: a Koreksi of <n>-K is <n>-K2, then <n>-K3; the ended notas say NOTA_SUDAH_BERAKHIR", async () => {
    const k2 = await koreksi(j.data.nota_baru.id, { baris: [trip("3"), kabel("2")] }, null);
    expect(k2).toMatchObject({ ok: true, data: { nota_baru: { nomor: `${lama.nomor}-K2` }, selisih: { arah: "nol", jumlah: 0, pembayaran_id: null },
      pindahan: { jumlah: j.data.nota_baru.total } } });
    const k3 = await koreksi(k2.data.nota_baru.id, { baris: [trip("3")] }, { metode: "transfer", referensi: "TRF-UJI-1" });
    expect(k3).toMatchObject({ ok: true, data: { nota_baru: { nomor: `${lama.nomor}-K3` }, selisih: { arah: "kembali", jumlah: 18000 } } });
    for (const id of [lama.id, j.data.nota_baru.id]) {
      expect(await aksi(k, KASIR, CV, "koreksi_nota", { versi: 1, nota_id: id, alasan: "Lagi", persetujuan_id: kunciBaru(),
        pengganti: pengganti({ baris: [trip("1")] }, 120000), selisih: null }, o1)).toMatchObject({ kode: "NOTA_SUDAH_BERAKHIR", rincian: { jenis: "diganti" } });
      expect((await aksi(k, KASIR, CV, "batalkan_nota", { versi: 1, nota_id: id, alasan: "Lagi", persetujuan_id: kunciBaru() }, o1)).kode).toBe("NOTA_SUDAH_BERAKHIR");
    }
    // the transfer refund is a pengembalian on the old nota and a minus on the bank account, not the drawer
    const r = (await k.query("SELECT b.jenis, b.metode, b.referensi, u.tempat, u.jumlah::int, u.jenis AS uj FROM pembayaran b JOIN mutasi_uang u ON u.pembayaran_id = b.id WHERE b.nota_id = $1 AND b.jenis = 'pengembalian'",
      [k2.data.nota_baru.id])).rows;
    expect(r).toEqual([{ jenis: "pengembalian", metode: "transfer", referensi: "TRF-UJI-1", tempat: "rekening", jumlah: -18000, uj: "pengembalian" }]);
  });
});

describe("koreksi_nota: money back and the direction checks", () => {
  it("money back in cash: a pengembalian on the old nota from today's drawer, the rest carried", async () => {
    const lama = await jual({ baris: [trip("3")] });
    const sebelum = await laci();
    const j = await koreksi(lama.id, { baris: [trip("1")] }, { metode: "tunai" });
    expect(j.data).toMatchObject({ pindahan: { jumlah: 120000 }, selisih: { arah: "kembali", jumlah: 240000, pembayaran_id: expect.any(String) } });
    expect(await laci()).toBe(sebelum - 240000);
    expect(await dibayar(j.data.nota_baru.id)).toBe(120000);
    expect(await dibayar(lama.id)).toBe(120000); // 360,000 paid, 240,000 back: what was carried
    const p = (await k.query("SELECT jenis, metode, jumlah::int, sesi_kas_id, uang_diterima FROM pembayaran WHERE id = $1", [j.data.selisih.pembayaran_id])).rows[0];
    expect(p).toEqual({ jenis: "pengembalian", metode: "tunai", jumlah: 240000, sesi_kas_id: SESI, uang_diterima: null });
  });

  it("KOREKSI_SELISIH_TIDAK_VALID when selisih does not match the direction; nothing is written", async () => {
    const lama = await jual({ baris: [trip("2")] });
    const n = [await hitungBaris(k, "nota"), await hitungBaris(k, "mutasi_stok"), await hitungBaris(k, "pembayaran"), await hitungBaris(k, "kejadian_nota")];
    expect(await koreksi(lama.id, { baris: [trip("3")] }, null)).toMatchObject({ kode: "KOREKSI_SELISIH_TIDAK_VALID", rincian: { arah: "tambah", jumlah: 120000 } });
    expect(await koreksi(lama.id, { baris: [trip("1")] }, null)).toMatchObject({ kode: "KOREKSI_SELISIH_TIDAK_VALID", rincian: { arah: "kembali", jumlah: 120000 } });
    expect(await koreksi(lama.id, { baris: [trip("1")] }, { metode: "tempo" })).toMatchObject({ kode: "KOREKSI_SELISIH_TIDAK_VALID", rincian: { arah: "kembali" } });
    expect(await koreksi(lama.id, { baris: [trip("2")] }, { metode: "tunai" })).toMatchObject({ kode: "KOREKSI_SELISIH_TIDAK_VALID", rincian: { arah: "nol", jumlah: 0 } });
    expect(await koreksi(lama.id, { baris: [trip("3")] }, { metode: "tunai", uang_diterima: 1000 })).toMatchObject({ kode: "UANG_KURANG" });
    expect(await koreksi(lama.id, { baris: [trip("3")] }, { metode: "transfer", uang_diterima: 1000 }))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "selisih.uang_diterima" } });
    expect(await koreksi(lama.id, { baris: [trip("3")] }, { metode: "tempo" })).toMatchObject({ kode: "TEMPO_PERLU_PELANGGAN" });
    expect([await hitungBaris(k, "nota"), await hitungBaris(k, "mutasi_stok"), await hitungBaris(k, "pembayaran"), await hitungBaris(k, "kejadian_nota")]).toEqual(n);
  });

  it("a cash difference needs today's drawer (SESI_KAS_HARI_LALU the next day); a transfer refund does not", async () => {
    const lama = await jual({ baris: [trip("2")] });
    expect((await koreksi(lama.id, { baris: [trip("1")] }, { metode: "tunai" }, { waktu: HARI2 })).kode).toBe("SESI_KAS_HARI_LALU");
    expect((await koreksi(lama.id, { baris: [trip("3")] }, { metode: "tunai" }, { waktu: HARI2 })).kode).toBe("SESI_KAS_HARI_LALU");
    const j = await koreksi(lama.id, { baris: [trip("1")] }, { metode: "transfer" }, { waktu: HARI2 });
    expect(j).toMatchObject({ ok: true, data: { nota_baru: { tanggal: "2027-01-06" }, selisih: { arah: "kembali" } } });
    expect((await kejadian(lama.id))[0]).toMatchObject({ jenis: "diganti" });
  });

  it("[rev 3.16] a replacement line with a manual price needs only the Koreksi approval, no manual-price approval", async () => {
    // old: 2 lembar at 120,000 = 240,000 paid in cash; new: 2 lembar at a typed 95,000 = 190,000, 50,000 back in cash
    const lama = await jual({ baris: [trip("2")] });
    const sebelum = await laci();
    const j = await koreksi(lama.id, { baris: [{ ...trip("2"), harga_manual: { harga: 95000 } }] }, { metode: "tunai" });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota_baru).toMatchObject({ subtotal: 190000, total: 190000, mengganti_nota_id: lama.id, kasir_uid: KASIR });
    expect(j.data.nota_baru.baris[0]).toMatchObject({ harga_satuan: 95000, sumber_harga: "manual", tingkat_dipakai: null });
    expect(j.data).toMatchObject({ pindahan: { jumlah: 190000 }, selisih: { arah: "kembali", jumlah: 50000 } });
    expect(await laci()).toBe(sebelum - 50000);
    const r = await k.query("SELECT harga_persetujuan_id FROM baris_nota WHERE nota_id = $1", [j.data.nota_baru.id]);
    expect(r.rows).toEqual([{ harga_persetujuan_id: null }]);
    // only the koreksi approval was used by this save
    const d = await k.query(`SELECT jenis_aksi FROM permintaan_persetujuan WHERE jenis_baris = 'dipakai'
      AND permintaan_aksi_id = (SELECT permintaan_aksi_id FROM nota WHERE id = $1)`, [j.data.nota_baru.id]);
    expect(d.rows).toEqual([{ jenis_aksi: "koreksi" }]);
  });
});

describe("koreksi_nota: tempo", () => {
  it("an unpaid tempo nota: the amount owed changes (P = 0, the whole new total is tempo); the old tempo leaves the balance", async () => {
    const lama = await jual({ pelanggan_id: PLG1, baris: [trip("1")], bayar: "tempo" });
    const saldo = async () => Number((await k.query("SELECT saldo FROM _saldo_tempo($1, $2, $3)", [CV, PLG1, TGL1])).rows[0].saldo);
    const s0 = await saldo();
    const j = await koreksi(lama.id, { pelanggan_id: PLG1, baris: [trip("2")] }, { metode: "tempo" });
    expect(j).toMatchObject({ ok: true, data: { pindahan: null, selisih: { arah: "tambah", jumlah: 230000 } } });
    expect(await saldo()).toBe(s0 - 115000 + 230000);
    expect(await dibayar(j.data.nota_baru.id) + await tempoSisa(j.data.nota_baru.id)).toBe(j.data.nota_baru.total);
    expect(j.data.nota_baru.jatuh_tempo).toBe("2027-02-04");
  });

  it("a part-paid tempo nota: what was paid is carried, the rest stays tempo; _dibayar + tempo owed = T", async () => {
    const lama = await jual({ pelanggan_id: PLG1, baris: [trip("2")], bayar: "tempo" });
    await aksiOk(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, nota_id: lama.id, metode: "tunai", jumlah: 50000 }, o1);
    const j = await koreksi(lama.id, { pelanggan_id: PLG1, baris: [trip("3")] }, { metode: "tempo" });
    expect(j.data).toMatchObject({ pindahan: { jumlah: 50000 }, selisih: { arah: "tambah", jumlah: 345000 - 50000 } });
    expect(await dibayar(j.data.nota_baru.id)).toBe(50000);
    expect(await dibayar(j.data.nota_baru.id) + await tempoSisa(j.data.nota_baru.id)).toBe(345000);
  });

  it("the old nota's own tempo is not counted twice against the limit (p_kecuali), the approval applies as in simpan_nota", async () => {
    // limit 5,000,000: the old nota uses most of the room; one more lembar fits only when the old one is left out
    const s0 = Number((await k.query("SELECT saldo FROM _saldo_tempo($1, $2, $3)", [CV, PLG1, TGL1])).rows[0].saldo);
    const muat = Math.floor((5000000 - s0) / 115000);
    const lama = await jual({ pelanggan_id: PLG1, baris: [trip(String(muat - 1))], bayar: "tempo" });
    const j = await koreksi(lama.id, { pelanggan_id: PLG1, baris: [trip(String(muat + 1))] }, { metode: "tempo" });
    expect(j.kode).toBe("TEMPO_LEWAT_LIMIT");
    const kecil = await koreksi(lama.id, { pelanggan_id: PLG1, baris: [trip(String(muat))] }, { metode: "tempo" });
    // nothing was paid, so the whole new total is the tempo of the replacement
    expect(kecil).toMatchObject({ ok: true, data: { pindahan: null, selisih: { arah: "tambah", jumlah: muat * 115000 } } });
    expect((await batalkan(kecil.data.nota_baru.id, null)).ok).toBe(true); // frees the room for the next tests
  });
});

describe("koreksi_nota and batalkan_nota: refusals", () => {
  let lama: J;
  beforeAll(async () => {
    lama = await jual({ baris: [trip("1")] });
  });
  const kirim = (m: J, opsi: J = o1) => aksi(k, KASIR, CV, "koreksi_nota", { versi: 1, nota_id: lama.id, alasan: "Uji",
    pengganti: pengganti({ baris: [trip("1")] }, 120000), selisih: null, ...m }, opsi);

  it("the approval: not found, wrong kind, not decided, refused, value too low, expired, already used", async () => {
    expect((await kirim({ persetujuan_id: kunciBaru() })).kode).toBe("PERSETUJUAN_TIDAK_DITEMUKAN");
    const batal = await setujui("batalkan", lama.id);
    expect(await kirim({ persetujuan_id: batal })).toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { jenis_aksi: "batalkan", diharapkan: "koreksi" } });
    const belum = (await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "koreksi", nota_id: lama.id, alasan: "Uji",
      rincian: { pengganti: { total_tampil: 120000 } } }, o1)).data.permintaan_persetujuan.id;
    expect((await kirim({ persetujuan_id: belum })).kode).toBe("PERSETUJUAN_BELUM_DIPUTUSKAN");
    await aksiOk(k, SENIOR, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: belum, keputusan: "ditolak", cara: "pin_di_kasir" }, o1);
    expect((await kirim({ persetujuan_id: belum })).kode).toBe("PERSETUJUAN_DITOLAK");
    const rendah = await buatPersetujuan(k, "koreksi", { nilai: 100000, waktu: "2027-01-05T02:55:00.000Z" });
    expect(await kirim({ persetujuan_id: rendah, pengganti: pengganti({ baris: [trip("2")] }, 240000), selisih: { metode: "tunai" } }))
      .toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { nilai_banding: 240000, disetujui: 100000 } });
    const lewat = await buatPersetujuan(k, "koreksi", { nilai: 120000, waktu: "2027-01-05T02:00:00.000Z" });
    expect((await kirim({ persetujuan_id: lewat })).kode).toBe("PERSETUJUAN_KEDALUWARSA");
    const pakai = await setujui("koreksi", lama.id, { pengganti: { total_tampil: 120000 } });
    expect((await kirim({ persetujuan_id: pakai })).ok).toBe(true);
    const lain = await jual({ baris: [trip("1")] });
    expect(await aksi(k, KASIR, CV, "koreksi_nota", { versi: 1, nota_id: lain.id, alasan: "Uji", persetujuan_id: pakai,
      pengganti: pengganti({ baris: [trip("1")] }, 120000), selisih: null }, o1)).toMatchObject({ kode: "PERSETUJUAN_SUDAH_DIPAKAI" });
  });

  it("payload: ALASAN_WAJIB, the replacement's own codes, pembayaran refused in the replacement, NOTA_TIDAK_DITEMUKAN", async () => {
    const n = await jual({ baris: [trip("1")] });
    const m = (x: J) => aksi(k, KASIR, CV, "koreksi_nota", { versi: 1, nota_id: n.id, alasan: "Uji", persetujuan_id: kunciBaru(),
      pengganti: pengganti({ baris: [trip("1")] }, 120000), selisih: null, ...x }, o1);
    expect(await m({ alasan: " " })).toMatchObject({ kode: "ALASAN_WAJIB" });
    expect(await m({ persetujuan_id: null })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "persetujuan_id" } });
    expect(await m({ pengganti: { ...pengganti({ baris: [trip("1")] }, 120000), pembayaran: [] } }))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pembayaran" } });
    expect(await m({ pengganti: pengganti({ baris: [] }, 1) })).toMatchObject({ kode: "BARIS_KOSONG" });
    expect(await m({ pengganti: pengganti({ baris: [{ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "1" }] }, 1) }))
      .toMatchObject({ kode: "BARANG_TOKO_LAIN", rincian: { toko_pemilik: "TOKO2" } });
    expect(await m({ selisih: { metode: "cek" } })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "selisih.metode" } });
    expect(await m({ nota_id: kunciBaru() })).toMatchObject({ kode: "NOTA_TIDAK_DITEMUKAN" });
    expect(await aksi(k, KASIR, CV, "batalkan_nota", { versi: 1, nota_id: n.id, alasan: "", persetujuan_id: kunciBaru() }, o1))
      .toMatchObject({ kode: "ALASAN_WAJIB" });
  });

  it("the two stores apart: a CV nota is not found under TOKO2 and a TOKO2 nota not under the CV", async () => {
    await aksiOk(k, PEMILIK, TOKO2, "buka_sesi_kas", { versi: 1, modal_awal: 0 }, { waktu: W2 });
    const t2 = await simpanNota(k, PEMILIK, TOKO2, { baris: [{ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "1" }] }, { waktu: W2 });
    const cv = await jual({ baris: [trip("1")] });
    expect(await aksi(k, PEMILIK, TOKO2, "batalkan_nota", { versi: 1, nota_id: cv.id, alasan: "Uji", persetujuan_id: kunciBaru(),
      pengembalian: { metode: "tunai" } }, { waktu: W2 })).toMatchObject({ kode: "NOTA_TIDAK_DITEMUKAN", rincian: { nota_id: cv.id } });
    expect(await aksi(k, PEMILIK, CV, "koreksi_nota", { versi: 1, nota_id: t2.data.nota.id, alasan: "Uji", persetujuan_id: kunciBaru(),
      pengganti: pengganti({ baris: [trip("1")] }, 120000), selisih: null }, { waktu: W2 })).toMatchObject({ kode: "NOTA_TIDAK_DITEMUKAN" });
    // and a TOKO2 Batalkan with its own approval moves only TOKO2's money and stock
    const m = await aksiOk(k, PEMILIK, TOKO2, "minta_persetujuan", { versi: 1, jenis_aksi: "batalkan", nota_id: t2.data.nota.id, alasan: "Uji" }, { waktu: W2 });
    await aksiOk(k, PEMILIK, TOKO2, "putuskan_persetujuan", { versi: 1, permintaan_id: m.data.permintaan_persetujuan.id, keputusan: "disetujui",
      cara: "pin_di_kasir" }, { waktu: W2 });
    const b = await aksiOk(k, PEMILIK, TOKO2, "batalkan_nota", { versi: 1, nota_id: t2.data.nota.id, alasan: "Uji",
      persetujuan_id: m.data.permintaan_persetujuan.id, pengembalian: { metode: "tunai" } }, { waktu: W2 });
    const toko = (await k.query(`SELECT DISTINCT toko_id FROM (SELECT toko_id FROM mutasi_uang WHERE permintaan_aksi_id = (SELECT id FROM permintaan_aksi WHERE kunci = $1)
      UNION ALL SELECT toko_id FROM mutasi_stok WHERE permintaan_aksi_id = (SELECT id FROM permintaan_aksi WHERE kunci = $1)) x`, [b.kunci])).rows;
    expect(toko).toEqual([{ toko_id: TOKO2 }]);
  });

  it("a resend replays; two Koreksi of one nota at once: one ends it, the other gets NOTA_SUDAH_BERAKHIR", async () => {
    const n = await jual({ baris: [trip("1")] });
    const a1 = await setujui("koreksi", n.id, { pengganti: { total_tampil: 240000 } });
    const a2 = await setujui("koreksi", n.id, { pengganti: { total_tampil: 240000 } });
    const m = (id: string) => ({ versi: 1, nota_id: n.id, alasan: "Uji", persetujuan_id: id, pengganti: pengganti({ baris: [trip("2")] }, 240000),
      selisih: { metode: "tunai" } });
    const k2 = await db.bukaLagi();
    let x: Jawaban, y: Jawaban;
    try {
      [x, y] = await Promise.all([aksi(k, KASIR, CV, "koreksi_nota", m(a1), o1), aksi(k2, SENIOR, CV, "koreksi_nota", m(a2), o1)]);
    } finally {
      await k2.end();
    }
    expect([x.kode, y.kode].sort()).toEqual(["NOTA_SUDAH_BERAKHIR", "OK"]);
    expect(await hitungBaris(k, "nota", "mengganti_nota_id = $1", [n.id])).toBe(1);
    // the winner's resend replays its answer and writes nothing
    const [uid, id, menang] = x.ok ? [KASIR, a1, x] : [SENIOR, a2, y];
    const c = [await hitungBaris(k, "nota"), await hitungBaris(k, "mutasi_stok"), await hitungBaris(k, "pembayaran")];
    expect(await aksi(k, uid, CV, "koreksi_nota", m(id), { ...o1, kunci: menang.kunci })).toMatchObject({ ok: true, ulangan: true, data: menang.data });
    expect([await hitungBaris(k, "nota"), await hitungBaris(k, "mutasi_stok"), await hitungBaris(k, "pembayaran")]).toEqual(c);
  });
});

describe("batalkan_nota", () => {
  it("FIFO layers back exactly: a sale across two layers returns each part to its layer, HPP 0, cash back", async () => {
    const awal = [await qtySisa(L_KABEL_A), await qtySisa(L_KABEL_B)];
    const a = Number(awal[0]);
    expect(a).toBeGreaterThan(0);
    const n = await jual({ baris: [kabel("15")] });
    expect([await qtySisa(L_KABEL_A), await qtySisa(L_KABEL_B)]).toEqual(["0.000", `${Number(awal[1]) - (15 - a)}.000`]);
    const sebelum = await laci();
    expect(await aksi(k, KASIR, CV, "batalkan_nota", { versi: 1, nota_id: n.id, alasan: "Uji",
      persetujuan_id: await setujui("batalkan", n.id), pengembalian: null }, o1)).toMatchObject({ kode: "PENGEMBALIAN_WAJIB", rincian: { jumlah: n.total } });
    const kunci = kunciBaru();
    const id = await setujui("batalkan", n.id);
    const m = { versi: 1, nota_id: n.id, alasan: "Pembeli batal", persetujuan_id: id, pengembalian: { metode: "tunai" } };
    const j = await aksiOk(k, KASIR, CV, "batalkan_nota", m, { ...o1, kunci });
    expect(j.data).toEqual({ nota: { id: n.id, nomor: n.nomor, status: "dibatalkan" },
      pengembalian: { jumlah: n.total, pembayaran_id: expect.any(String), metode: "tunai" }, tugas_coretax: false });
    expect([await qtySisa(L_KABEL_A), await qtySisa(L_KABEL_B)]).toEqual(awal);
    const balik = (await k.query(`SELECT r.lapisan_stok_id, r.qty::text, r.biaya_satuan::int, r.jenis FROM mutasi_stok r JOIN mutasi_stok m ON m.id = r.membalik_mutasi_id
      WHERE m.nota_id = $1 ORDER BY r.biaya_satuan`, [n.id])).rows;
    expect(balik).toEqual([{ lapisan_stok_id: L_KABEL_A, qty: `${a}.000`, biaya_satuan: 5000, jenis: "pembatalan" },
      { lapisan_stok_id: L_KABEL_B, qty: `${15 - a}.000`, biaya_satuan: 6000, jenis: "pembatalan" }]);
    expect(await hpp(n.id)).toBe(0);
    expect(await laci()).toBe(sebelum - n.total);
    expect(await dibayar(n.id)).toBe(0);
    expect((await kejadian(n.id))[0]).toMatchObject({ jenis: "dibatalkan", nota_akhir: n.id, nota_pengganti_id: null, alasan: "Pembeli batal", persetujuan_id: id });
    // replay: the same answer, nothing written again
    const c = [await hitungBaris(k, "mutasi_stok"), await hitungBaris(k, "pembayaran"), await hitungBaris(k, "mutasi_uang")];
    expect(await aksi(k, KASIR, CV, "batalkan_nota", m, { ...o1, kunci })).toMatchObject({ ok: true, ulangan: true, data: j.data });
    expect([await hitungBaris(k, "mutasi_stok"), await hitungBaris(k, "pembayaran"), await hitungBaris(k, "mutasi_uang")]).toEqual(c);
  });

  it("an unpaid tempo nota: no pengembalian (MUATAN_TIDAK_VALID if one is given); it leaves the tempo balance", async () => {
    const n = await jual({ pelanggan_id: PLG1, baris: [trip("1")], bayar: "tempo" });
    const saldo = async () => Number((await k.query("SELECT saldo FROM _saldo_tempo($1, $2, $3)", [CV, PLG1, TGL1])).rows[0].saldo);
    const s0 = await saldo();
    expect(await batalkan(n.id, { metode: "tunai" })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pengembalian" } });
    const j = await batalkan(n.id, null);
    expect(j).toMatchObject({ ok: true, data: { pengembalian: null } });
    expect(await saldo()).toBe(s0 - 115000);
  });

  it("a transfer refund goes to the bank account, with its reference; no drawer is needed", async () => {
    const n = await jual({ baris: [trip("1")], bayar: "transfer" });
    const j = await batalkan(n.id, { metode: "transfer", referensi: "TRF-BATAL-UJI" }, { waktu: HARI2 });
    expect(j.ok).toBe(true);
    const r = (await k.query("SELECT b.referensi, b.tanggal::text, u.tempat, u.jumlah::int, u.sesi_kas_id FROM pembayaran b JOIN mutasi_uang u ON u.pembayaran_id = b.id WHERE b.id = $1",
      [j.data.pengembalian.pembayaran_id])).rows[0];
    expect(r).toEqual({ referensi: "TRF-BATAL-UJI", tanggal: "2027-01-06", tempat: "rekening", jumlah: -120000, sesi_kas_id: null });
    expect((await batalkan((await jual({ baris: [trip("1")] })).id, { metode: "tunai" }, { waktu: HARI2 })).kode).toBe("SESI_KAS_HARI_LALU");
  });
});

describe("the Coretax task (2.3.17)", () => {
  async function coretax(notaId: string): Promise<void> {
    await rutin(k, () => k.query(`INSERT INTO kejadian_nota (id, toko_id, nota_id, jenis, coretax_nomor, coretax_tanggal, coretax_status,
        tanggal, waktu, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
      VALUES (gen_random_uuid(), $1, $2, 'coretax', '04002500000001', '2027-01-05', 'Approved', $3, $4, $5, gen_random_uuid(), $4)`,
    [CV, notaId, TGL1, W1, PEMILIK]));
  }
  it("a faktur already in Coretax gets 'perlu_pengganti' on Koreksi and 'perlu_pembatalan' on Batalkan; others none", async () => {
    const f1 = await jual({ jenis_nota: "faktur_pajak", pelanggan_id: PLG_NPWP, baris: [trip("1")] });
    await coretax(f1.id);
    const j = await koreksi(f1.id, { jenis_nota: "faktur_pajak", pelanggan_id: PLG_NPWP, baris: [trip("1")] }, null);
    expect(j.data.tugas_coretax).toBe(true);
    expect((await kejadian(f1.id)).map((e: J) => [e.jenis, e.coretax_status])).toEqual([["coretax", "Approved"], ["diganti", null],
      ["tugas_coretax", "perlu_pengganti"]]);
    const f2 = await jual({ jenis_nota: "faktur_pajak", pelanggan_id: PLG_NPWP, baris: [trip("1")] });
    await coretax(f2.id);
    expect((await batalkan(f2.id, { metode: "tunai" })).data.tugas_coretax).toBe(true);
    expect((await kejadian(f2.id)).find((e: J) => e.jenis === "tugas_coretax").coretax_status).toBe("perlu_pembatalan");
    // the replacement of f1 has no coretax row of its own: its Batalkan needs no task
    expect((await batalkan(j.data.nota_baru.id, { metode: "tunai" })).data.tugas_coretax).toBe(false);
  });
});

describe("sales below zero (4.7): reversal of an open movement and settlement", () => {
  const ctxSelesai = (waktu: string) => JSON.stringify({ waktu, tanggal: TGL1, uid: PEMILIK, permintaan_id: null, aksi: "uji" });
  it("Batalkan of a sale partly below zero, settled since: settlements undone, layers back, HPP 0 (the R-E4 shape)", async () => {
    const l1 = await isiStok(k, CV, PKU, "2", 90, "2026-11-25T03:00:00.000Z");
    const n = await jual({ baris: [pku("6")] });
    const m = (await k.query("SELECT id, qty::text, biaya_satuan::int, terbuka FROM mutasi_stok WHERE nota_id = $1 ORDER BY terbuka", [n.id])).rows;
    expect(m.map((x: J) => [x.qty, x.biaya_satuan, x.terbuka])).toEqual([["-2.000", 90, false], ["-4.000", 90, true]]);
    const l2 = await isiStok(k, CV, PKU, "10", 100, "2027-01-05T02:00:00.000Z");
    await rutin(k, () => k.query("SELECT _selesaikan_stok_minus($1::jsonb, $2)", [ctxSelesai("2027-01-05T03:01:00.000Z"), PKU]));
    expect(await qtySisa(l2)).toBe("6.000");
    expect(await identitas(PKU)).toEqual({ stok: "6.000", lapisan: "6.000", terbuka: "0.000" });
    expect(await hpp(n.id)).toBe(6 * 90 + 4 * 10);
    const j = await batalkan(n.id, { metode: "tunai" });
    expect(j.ok).toBe(true);
    expect([await qtySisa(l1), await qtySisa(l2)]).toEqual(["2.000", "10.000"]);
    const p = (await k.query("SELECT jenis, qty::text, nilai_hpp::int, nilai_stok::int, membalik_penyelesaian_id IS NOT NULL AS balik FROM penyelesaian_stok WHERE mutasi_stok_id = $1 ORDER BY qty DESC",
      [m[1].id])).rows;
    expect(p).toEqual([{ jenis: "stok_minus", qty: "4.000", nilai_hpp: 40, nilai_stok: -40, balik: false },
      { jenis: "balik_stok_minus", qty: "-4.000", nilai_hpp: -40, nilai_stok: 40, balik: true }]);
    const r = (await k.query("SELECT qty::text, terbuka, biaya_sementara, biaya_satuan::int, nilai::int, lapisan_stok_id FROM mutasi_stok WHERE membalik_mutasi_id = $1", [m[1].id])).rows;
    expect(r).toEqual([{ qty: "4.000", terbuka: true, biaya_sementara: true, biaya_satuan: 90, nilai: 360, lapisan_stok_id: null }]);
    expect(await hpp(n.id)).toBe(0);
    expect(await identitas(PKU)).toEqual({ stok: "12.000", lapisan: "12.000", terbuka: "0.000" });
    expect(Number((await k.query("SELECT _sisa_terbuka($1) AS s", [m[1].id])).rows[0].s)).toBe(0);
    // stock value: movements + settlements = layers at their cost
    const nilai = (await k.query(`SELECT (SELECT sum(nilai) FROM mutasi_stok WHERE barang_id = $1) + (SELECT coalesce(sum(nilai_stok), 0) FROM penyelesaian_stok WHERE barang_id = $1) AS buku,
      (SELECT sum(qty_sisa * (biaya_satuan + biaya_tambahan)) FROM lapisan_stok WHERE barang_id = $1) AS lapisan`, [PKU])).rows[0];
    expect(Number(nilai.buku)).toBe(Number(nilai.lapisan));
  });

  it("a Koreksi that returns stock into a layer settles another sale's open quantity", async () => {
    const l = await isiStok(k, CV, BAUT, "5", 1500, "2026-11-25T03:00:00.000Z");
    const x = await jual({ baris: [baut("5")] });
    const y = await jual({ baris: [baut("3")] });
    const terbuka = (await k.query("SELECT id FROM mutasi_stok WHERE nota_id = $1 AND terbuka", [y.id])).rows[0].id;
    expect(Number((await k.query("SELECT _sisa_terbuka($1) AS s", [terbuka])).rows[0].s)).toBe(3);
    const j = await koreksi(x.id, { baris: [baut("2")] }, { metode: "tunai" });
    expect(j.ok).toBe(true);
    expect(Number((await k.query("SELECT _sisa_terbuka($1) AS s", [terbuka])).rows[0].s)).toBe(0);
    expect(await qtySisa(l)).toBe("0.000");
    const p = (await k.query("SELECT jenis, qty::text, lapisan_stok_id, nilai_hpp::int FROM penyelesaian_stok WHERE mutasi_stok_id = $1", [terbuka])).rows;
    expect(p).toEqual([{ jenis: "stok_minus", qty: "3.000", lapisan_stok_id: l, nilai_hpp: 0 }]);
    expect(await identitas(BAUT)).toEqual({ stok: "0.000", lapisan: "0.000", terbuka: "0.000" });
    expect(await hpp(j.data.nota_baru.id) + await hpp(y.id) + await hpp(x.id)).toBe(5 * 1500);
  });
});

describe("[rev 3.13] the replacement keeps the store's brand and message of the Koreksi's moment", () => {
  it("the old nota keeps its own; the replacement takes the store's values when it is saved", async () => {
    await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, merek_cetak: "Contoh HPL", pesan_nota: "Pesan lama" }, o1);
    const lama = await jual({ baris: [trip("1")] });
    expect(lama.toko).toMatchObject({ merek: "Contoh HPL", pesan_nota: "Pesan lama" });
    await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, merek_cetak: null, pesan_nota: "Pesan baru\nBaris dua" }, o1);
    const j = await koreksi(lama.id, { baris: [trip("1"), kabel("1")] }, { metode: "tunai", uang_diterima: 100000 });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota_baru.toko).toMatchObject({ merek: null, pesan_nota: "Pesan baru\nBaris dua" });
    expect((await k.query("SELECT _nota_json($1) AS j", [lama.id])).rows[0].j.toko).toMatchObject({ merek: "Contoh HPL", pesan_nota: "Pesan lama" });
    await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, merek_cetak: null, pesan_nota: null }, o1);
  });
});
