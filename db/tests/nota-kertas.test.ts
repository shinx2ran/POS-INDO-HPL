// simpan_nota_kertas (spec 4.5 row and "Paper nota", section 9 exception, decision 49): the paper's number and
// date, the tax settings and prices of the paper date (never after the entry), today's drawer and overdue
// checks, the due date from the paper date, the nota_kertas approval bound to this entry (decision 228), every
// refusal code with nothing written, replay, two connections at once and the two stores apart.
// Every name and figure here is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import {
  BRG, CV, type Jawaban, KASIR, KONSULTAN, type OpsiAksi, PEMILIK, PLG1, SENIOR, SJ, TOKO2, W0, W1, aksi, aksiOk, isiUji, kunciBaru,
} from "./isi-uji.ts";
import { type NotaUji, isiStok, muatanNota, simpanNota } from "./jual-bantu.ts";
import { denganMasaTerkunci, jejakStok, mintaSetuju, muatOk, muatanPiutang, muatanStok, zodTerima } from "./saldo-bantu.ts";

let db: DbUji;
let k: pg.Client;
let SESI = "";
const W2 = "2027-02-03T03:00:00.000Z";
/** Minute m after W1 (10:0m WIB, 2027-01-05). */
const om = (m: number): OpsiAksi => ({ waktu: `2027-01-05T03:${String(m).padStart(2, "0")}:00.000Z` });
const satuTrip: NotaUji = { baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1" }] };

beforeAll(async () => {
  db = await isiUji("nota_kertas");
  k = db.klien;
  satuTrip.baris[0] = { barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1" };
  await muatOk(k, CV, muatanStok([{ kode: "UJI-TRP9", qty: "40", biaya: 90000 }, { kode: "UJI-KBL", qty: "50", biaya: 7000 }]));
  await muatOk(k, TOKO2, muatanStok([{ kode: "UJI-CAT", qty: "10", biaya: 200000 }]));
  // the CV is non-PKP from 2027-01-05 (a second tax row), so a paper nota keeps the tax of its own date
  await aksiOk(k, PEMILIK, CV, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2027-01-05", pkp: false }, { waktu: W0 });
  // the standard sheet price: 120,000 until 2027-01-04 12:00 WIB, then 125,000
  await aksiOk(k, PEMILIK, CV, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: SJ.trip_lembar, tingkat: "standar", harga: 125000 }] },
    { waktu: "2027-01-04T05:00:00.000Z" });
  SESI = (await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, { waktu: W1 })).data.sesi_kas.id;
});
afterAll(async () => {
  await db?.tutup();
});

interface Kertas { nomor: string; tanggal: string; nota?: NotaUji; uid?: string; toko?: string; opsi?: OpsiAksi; kunci?: string }
/** The payload: the paper fields and the nota part (a simpan_nota payload without versi). */
function muatanKertas(x: Kertas, total: number, persetujuan: string): Record<string, unknown> {
  const { versi: _v, ...nota } = muatanNota(x.nota ?? satuTrip, total);
  return { versi: 1, nomor_kertas: x.nomor, tanggal_kertas: x.tanggal, persetujuan_id: persetujuan, nota };
}
/** The total the database computes for this paper nota (the HARGA_BERUBAH answer of a first send). */
async function totalKertas(x: Kertas): Promise<number> {
  const j = await aksi(k, x.uid ?? KASIR, x.toko ?? CV, "simpan_nota_kertas", muatanKertas(x, 1, kunciBaru()), { ...(x.opsi ?? om(10)), kunci: kunciBaru() });
  expect(j.kode, JSON.stringify(j)).toBe("HARGA_BERUBAH");
  return j.rincian.total as number;
}
/** The nota_kertas approval for this entry: asked by the cashier, decided by the owner at the till. */
async function setujuKertas(x: Kertas, kunci: string, total: number, ubah: Record<string, unknown> = {},
  keputusan: "disetujui" | "ditolak" | null = "disetujui"): Promise<string> {
  return mintaSetuju(k, x.uid ?? KASIR, x.toko ?? CV, "nota_kertas", { total_tampil: total, nomor_kertas: x.nomor, tanggal_kertas: x.tanggal,
    kunci_perangkat: kunci, pelanggan_id: x.nota?.pelanggan_id ?? null, ...ubah }, x.opsi ?? om(10), keputusan);
}
/** A paper nota entered as the screen does: the total from the database, the approval, then the save on one key. */
async function simpanKertas(x: Kertas): Promise<Jawaban & { persetujuan: string }> {
  const total = await totalKertas(x);
  const kunci = x.kunci ?? kunciBaru();
  const s = await setujuKertas(x, kunci, total);
  const j = await aksi(k, x.uid ?? KASIR, x.toko ?? CV, "simpan_nota_kertas", muatanKertas(x, total, s), { ...(x.opsi ?? om(10)), kunci });
  return { ...j, persetujuan: s };
}

describe("a paper nota", () => {
  it("keeps the paper's number and date; tanggal_dimasukkan, payment, drawer and stock are today's; no counter number is used", async () => {
    const j = await simpanKertas({ nomor: " 0457 ", tanggal: "2027-01-03" });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const n = j.data.nota;
    expect(n).toMatchObject({ nomor: "0457", asal: "kertas", nomor_kertas: "0457", tanggal: "2027-01-03", tanggal_dimasukkan: "2027-01-05",
      waktu: "2027-01-05T03:10:00.000Z", total: 120000, jatuh_tempo: null });
    expect(n.baris[0]).toMatchObject({ harga_satuan: 120000, sumber_harga: "tingkat" });
    const r = await k.query(`SELECT n.nomor_urut, b.tanggal::text AS bayar, b.sesi_kas_id, u.tanggal::text AS uang, u.sesi_kas_id AS sesi_uang,
        (SELECT tanggal::text FROM mutasi_stok WHERE nota_id = n.id) AS stok
      FROM nota n JOIN pembayaran b ON b.nota_id = n.id JOIN mutasi_uang u ON u.pembayaran_id = b.id WHERE n.id = $1`, [n.id]);
    expect(r.rows[0]).toEqual({ nomor_urut: null, bayar: "2027-01-05", sesi_kas_id: SESI, uang: "2027-01-05", sesi_uang: SESI, stok: "2027-01-05" });
    // the approval: used once, bound to the paper's number and date, nilai_banding the total
    const p = await k.query("SELECT nilai_banding::int, rincian FROM permintaan_persetujuan WHERE kunci_pakai = $1", [j.persetujuan]);
    expect(p.rows[0]).toMatchObject({ nilai_banding: 120000, rincian: { nomor_kertas: "0457", tanggal_kertas: "2027-01-03" } });
    // the day's counter is untouched: the next cashier nota is number 1 of the day
    const s = await simpanNota(k, KASIR, CV, satuTrip, om(11));
    expect(s.ok, JSON.stringify(s)).toBe(true);
    expect((await k.query("SELECT nomor_urut FROM nota WHERE id = $1", [s.data.nota.id])).rows[0].nomor_urut).toBe(1);
  });

  it("prices in force at the end of the paper date, never after the entry; the tax settings of the paper date", async () => {
    const kemarin = await simpanKertas({ nomor: "0458", tanggal: "2027-01-04" });
    expect(kemarin.ok, JSON.stringify(kemarin)).toBe(true);
    // 2027-01-04 ends after the 12:00 change: 125,000; PKP on that date (PPN inside the total)
    expect(kemarin.data.nota).toMatchObject({ total: 125000, toko: { pkp: true } });
    expect(kemarin.data.nota.ppn).toBeGreaterThan(0);
    // a price that starts after the entry is not used for today's paper nota
    await aksiOk(k, PEMILIK, CV, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: SJ.trip_lembar, tingkat: "standar", harga: 130000 }] },
      { waktu: "2027-01-05T04:00:00.000Z" });
    const hariIni = await simpanKertas({ nomor: "0459", tanggal: "2027-01-05", opsi: om(12) });
    expect(hariIni.ok, JSON.stringify(hariIni)).toBe(true);
    expect(hariIni.data.nota).toMatchObject({ total: 125000, ppn: 0, toko: { pkp: false } });
    const t = await k.query("SELECT n.pengaturan_pajak_id = p.id AS sama FROM nota n, LATERAL (SELECT (_pengaturan_pajak_berlaku(n.toko_id, n.tanggal)).id) p WHERE n.id = ANY($1::uuid[])",
      [[kemarin.data.nota.id, hariIni.data.nota.id]]);
    expect(t.rows).toEqual([{ sama: true }, { sama: true }]);
  });

  it("tempo: the due date runs from the paper date; overdue and limit are judged as of today", async () => {
    const j = await simpanKertas({ nomor: "T-0001", tanggal: "2027-01-02", nota: { ...satuTrip, pelanggan_id: PLG1, bayar: "tempo" } });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota).toMatchObject({ tanggal: "2027-01-02", jatuh_tempo: "2027-02-01" });
    // an old debt due 2027-01-04: not overdue on the paper date (2027-01-03), overdue today
    await muatOk(k, CV, muatanPiutang([{ kode: "PLG-UJI1", nomor: "Lama 1", tanggal_asal: "2026-11-01", jatuh_tempo: "2027-01-04", jumlah: 50000 }],
      { tanggal: "2027-01-05" }), om(13));
    const x: Kertas = { nomor: "T-0002", tanggal: "2027-01-03", nota: { ...satuTrip, pelanggan_id: PLG1, bayar: "tempo" } };
    const total = await totalKertas(x);
    const kunci = kunciBaru();
    const s = await setujuKertas(x, kunci, total);
    expect(await aksi(k, KASIR, CV, "simpan_nota_kertas", muatanKertas(x, total, s), { ...om(14), kunci }))
      .toMatchObject({ ok: false, kode: "TEMPO_JATUH_TEMPO", rincian: { saldo_lewat: 50000 } });
  });
});

describe("refusals: every code of the paper nota, nothing written", () => {
  it("TANGGAL_KERTAS_TIDAK_VALID (after today, before mulai_jual), NOMOR_KERTAS_SUDAH_ADA, a machine number (pola_mesin)", async () => {
    const mesin = (await k.query("SELECT nomor FROM nota WHERE toko_id = $1 AND asal = 'kasir' LIMIT 1", [CV])).rows[0].nomor as string;
    const a = await jejakStok(k);
    const kirim = (x: Kertas) => aksi(k, KASIR, CV, "simpan_nota_kertas", muatanKertas(x, 120000, kunciBaru()), om(20));
    expect(await kirim({ nomor: "B-1", tanggal: "2027-01-06" }))
      .toMatchObject({ kode: "TANGGAL_KERTAS_TIDAK_VALID", rincian: { tanggal_kertas: "2027-01-06", mulai_jual: "2026-12-01", hari_ini: "2027-01-05" } });
    expect((await kirim({ nomor: "B-1", tanggal: "2026-11-30" })).kode).toBe("TANGGAL_KERTAS_TIDAK_VALID");
    expect(await kirim({ nomor: "0457", tanggal: "2027-01-04" })).toMatchObject({ kode: "NOMOR_KERTAS_SUDAH_ADA", rincian: { nomor_kertas: "0457" } });
    // [rev 3.9] (decision 232) a number in the till's own pattern is refused before it is looked up
    expect(await kirim({ nomor: mesin, tanggal: "2027-01-04" }))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "nomor_kertas", sebab: "pola_mesin" } });
    expect(await jejakStok(k)).toEqual(a);
  });

  it("payload codes and every simpan_nota code through the nota part (BARANG_TOKO_LAIN, HARGA_BERUBAH, a role)", async () => {
    const a = await jejakStok(k);
    const x: Kertas = { nomor: "C-1", tanggal: "2027-01-04" };
    const m = muatanKertas(x, 125000, kunciBaru());
    const cek = async (lain: Record<string, unknown>, harap: Record<string, unknown>, uid = KASIR) =>
      expect(await aksi(k, uid, CV, "simpan_nota_kertas", { ...m, ...lain }, om(20))).toMatchObject(harap);
    await cek({ nomor_kertas: "  " }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "nomor_kertas" } });
    await cek({ nomor_kertas: "9".repeat(41) }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "nomor_kertas" } });
    await cek({ tanggal_kertas: "2027-01-32" }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "tanggal_kertas" } });
    await cek({ persetujuan_id: undefined }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "persetujuan_id" } });
    await cek({ nota: undefined }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "nota" } });
    await cek({ nota: { ...(m.nota as object), baris: [] } }, { kode: "BARIS_KOSONG" });
    await cek({ nota: { ...(m.nota as object), baris: [{ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "1" }] } },
      { kode: "BARANG_TOKO_LAIN" });
    await cek({ nota: { ...(m.nota as object), total_tampil: 1 } }, { kode: "HARGA_BERUBAH", rincian: { total: 125000 } });
    await cek({}, { kode: "PERAN_TIDAK_BOLEH" }, KONSULTAN);
    expect((await aksi(k, KASIR, CV, "simpan_nota_kertas", { ...m, versi: 2 }, om(20))).kode).toBe("VERSI_MUATAN_TIDAK_DIDUKUNG");
    expect(await jejakStok(k)).toEqual(a);
  });

  it("PERSETUJUAN_*: not found (also TOKO2's), another kind, another number / date / cart key / customer, a lower total, undecided, refused, expired, used", async () => {
    const x: Kertas = { nomor: "D-1", tanggal: "2027-01-04", opsi: om(20) };
    const total = await totalKertas(x);
    const kunci = kunciBaru();
    const toko2 = await mintaSetuju(k, PEMILIK, TOKO2, "nota_kertas", { total_tampil: total, nomor_kertas: "D-1", tanggal_kertas: "2027-01-04",
      kunci_perangkat: kunci }, { waktu: "2027-02-03T03:00:00.000Z" });
    const diskon = await mintaSetuju(k, KASIR, CV, "diskon", { total_tampil: total, jumlah: 1000, kunci_perangkat: kunci }, om(20));
    const nomor = await setujuKertas(x, kunci, total, { nomor_kertas: "D-2" });
    const tanggal = await setujuKertas(x, kunci, total, { tanggal_kertas: "2027-01-03" });
    const kunciLain = await setujuKertas(x, kunciBaru(), total);
    const pelanggan = await setujuKertas(x, kunci, total, { pelanggan_id: PLG1 });
    const rendah = await setujuKertas(x, kunci, total - 1);
    const belum = await setujuKertas(x, kunci, total, {}, null);
    const tolak = await setujuKertas(x, kunci, total, {}, "ditolak");
    const benar = await setujuKertas(x, kunci, total);
    const a = await jejakStok(k);
    const cek = async (id: string, harap: Record<string, unknown>, opsi = om(20)) =>
      expect(await aksi(k, KASIR, CV, "simpan_nota_kertas", muatanKertas(x, total, id), { ...opsi, kunci })).toMatchObject(harap);
    await cek(kunciBaru(), { kode: "PERSETUJUAN_TIDAK_DITEMUKAN" });
    await cek(toko2, { kode: "PERSETUJUAN_TIDAK_DITEMUKAN" });
    await cek(diskon, { kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { jenis_aksi: "diskon", diharapkan: "nota_kertas" } });
    await cek(nomor, { kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "nomor_kertas", nilai: "D-1", disetujui: "D-2" } });
    await cek(tanggal, { kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "tanggal_kertas", nilai: "2027-01-04", disetujui: "2027-01-03" } });
    await cek(kunciLain, { kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "kunci_perangkat" } });
    await cek(pelanggan, { kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "pelanggan_id" } });
    await cek(rendah, { kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { nilai_banding: total, disetujui: total - 1 } });
    await cek(belum, { kode: "PERSETUJUAN_BELUM_DIPUTUSKAN" });
    await cek(tolak, { kode: "PERSETUJUAN_DITOLAK" });
    await cek(benar, { kode: "PERSETUJUAN_KEDALUWARSA" }, om(51));
    expect(await jejakStok(k)).toEqual(a);
    const j = await aksi(k, KASIR, CV, "simpan_nota_kertas", muatanKertas(x, total, benar), { ...om(21), kunci });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    // replay on the same key; the same approval under another key and number is used already
    expect(await aksi(k, KASIR, CV, "simpan_nota_kertas", muatanKertas(x, total, benar), { ...om(22), kunci })).toEqual({ ...j, ulangan: true });
    expect((await aksi(k, KASIR, CV, "simpan_nota_kertas", muatanKertas({ ...x, nomor: "D-9" }, total, benar), { ...om(22), kunci })).kode)
      .toBe("KUNCI_SUDAH_DIPAKAI");
    expect((await aksi(k, KASIR, CV, "simpan_nota_kertas", muatanKertas({ ...x, nomor: "D-9" }, total, benar), om(22))).kode)
      .toBe("PERSETUJUAN_SUDAH_DIPAKAI");
  });

  it("minta_persetujuan nota_kertas: no nota_id; nomor_kertas, tanggal_kertas, kunci_perangkat and total_tampil required", async () => {
    const r = { total_tampil: 1000, nomor_kertas: "E-1", tanggal_kertas: "2027-01-04", kunci_perangkat: kunciBaru() };
    const minta = (rincian: Record<string, unknown>, lain: Record<string, unknown> = {}) =>
      aksi(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "nota_kertas", alasan: "Nota kertas", rincian, ...lain }, om(20));
    const nota = (await k.query("SELECT id FROM nota WHERE toko_id = $1 LIMIT 1", [CV])).rows[0].id;
    expect(await minta(r, { nota_id: nota })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "nota_id" } });
    for (const kolom of ["total_tampil", "nomor_kertas", "tanggal_kertas", "kunci_perangkat"]) {
      const { [kolom]: _x, ...tanpa } = r as Record<string, unknown>;
      expect(await minta(tanpa)).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: `rincian.${kolom}` } });
    }
    const j = await minta({ ...r, nomor_kertas: "  E-1  " });
    expect(j.data.permintaan_persetujuan).toMatchObject({ jenis_aksi: "nota_kertas", nilai_banding: 1000 });
    const p = await k.query("SELECT rincian FROM permintaan_persetujuan WHERE id = $1", [j.data.permintaan_persetujuan.id]);
    expect(p.rows[0].rincian).toMatchObject({ nomor_kertas: "E-1", tanggal_kertas: "2027-01-04", pelanggan_id: "00000000-0000-0000-0000-000000000001" });
    // the senior limit applies to its decision (nilai_banding = the paper nota's total)
    const besar = await minta({ ...r, total_tampil: 999_000_000 });
    expect((await aksi(k, SENIOR, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: besar.data.permintaan_persetujuan.id,
      keputusan: "disetujui", cara: "pin_di_kasir" }, om(20))).kode).toBe("BATAS_PERSETUJUAN_LEWAT");
  });
});

describe("HARGA_BERUBAH of a paper nota: the prices of the paper date, not today's", () => {
  it("carries rincian.total and every line's harga_satuan at the end of the paper date (120,000, today's catalog says 125,000); a resend at those prices saves on the same approval", async () => {
    const x: Kertas = { nomor: "J-1", tanggal: "2027-01-03", opsi: om(35) };
    const kunci = kunciBaru();
    // the till shows today's price (125,000) and the approval is asked at that total
    const s = await setujuKertas(x, kunci, 125000);
    const a = await jejakStok(k);
    for (const menit of [36, 37]) {          // however often it is sent at today's price, the answer is the same and nothing is written
      expect(await aksi(k, KASIR, CV, "simpan_nota_kertas", muatanKertas(x, 125000, s), { ...om(menit), kunci }))
        .toMatchObject({ ok: false, kode: "HARGA_BERUBAH", rincian: { total_tampil: 125000, total: 120000, baris: [{ no_baris: 1, harga_satuan: 120000 }] } });
    }
    expect(await jejakStok(k)).toEqual(a);
    // the line prices of the answer, sent as the total, pass: the database accepts a total below the one approved
    const j = await aksi(k, KASIR, CV, "simpan_nota_kertas", muatanKertas(x, 120000, s), { ...om(38), kunci });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota).toMatchObject({ nomor: "J-1", tanggal: "2027-01-03", total: 120000 });
    expect(j.data.nota.baris[0]).toMatchObject({ harga_satuan: 120000, sumber_harga: "tingkat" });
  });
});

describe("[rev 3.9] paper numbers and the till's numbers (decisions 232, 233)", () => {
  const kirim = (x: Kertas) => aksi(k, KASIR, CV, "simpan_nota_kertas", muatanKertas(x, 125000, kunciBaru()), om(40));
  /** The till's next number today (2027-01-05) in the CV, and the one after. */
  const nomorBerikut = async (lompat = 1) => {
    const r = await k.query("SELECT nomor_terakhir FROM penghitung_nota WHERE toko_id = $1 AND tanggal = '2027-01-05'", [CV]);
    return `CV-270105-${String(Number(r.rows[0]?.nomor_terakhir ?? 0) + lompat).padStart(3, "0")}`;
  };

  it("a paper number in the till's pattern (the next number, another day, without case, a -K replacement) is MUATAN_TIDAK_VALID pola_mesin", async () => {
    const a = await jejakStok(k);
    for (const nomor of [await nomorBerikut(), "cv-270106-001", " Cv-270105-1 ", "CV-270105-001-K2", "CV-270105-0001-k"]) {
      expect(await kirim({ nomor, tanggal: "2027-01-04" }), nomor)
        .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "nomor_kertas", sebab: "pola_mesin" } });
    }
    expect(await jejakStok(k)).toEqual(a);
    // only this store's prefix is the till's: TOKO2's pattern and near misses are ordinary paper numbers
    for (const nomor of ["TD-270105-001", "CV-2701-001", "CV-270105-", "XCV-270105-001"]) {
      // past the number checks and the nota's own checks, refused only for the made-up approval
      expect((await kirim({ nomor, tanggal: "2027-01-04" })).kode, nomor).toBe("PERSETUJUAN_TIDAK_DITEMUKAN");
    }
  });

  it("the till's counter skips a number already taken in the store, so the next sale still saves", async () => {
    const j = await simpanKertas({ nomor: "G-1", tanggal: "2027-01-04", opsi: om(41) });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    // a nota holding the till's next number (no action writes one any more: set here as the superuser, guards off)
    const dipakai = await nomorBerikut();
    const berikut = await nomorBerikut(2);
    const su = await db.bukaSebagai("postgres");
    await su.query("BEGIN");
    await su.query("SET LOCAL session_replication_role = replica");
    await su.query("UPDATE nota SET nomor = $1, nomor_kertas = $1 WHERE id = $2", [dipakai, j.data.nota.id]);
    await su.query("COMMIT");
    await su.end();
    const s = await simpanNota(k, KASIR, CV, satuTrip, om(42));
    expect(s.ok, JSON.stringify(s)).toBe(true);
    expect(s.data.nota.nomor).toBe(berikut);
    const r = await k.query("SELECT nomor, nomor_urut FROM nota WHERE id = $1", [s.data.nota.id]);
    expect(r.rows[0]).toEqual({ nomor: berikut, nomor_urut: Number(berikut.slice(-3)) });
  });

  it("paper numbers are one per store without case or outer spaces: PK-77 then pk-77 is NOMOR_KERTAS_SUDAH_ADA", async () => {
    const j = await simpanKertas({ nomor: "PK-77", tanggal: "2027-01-04", opsi: om(43) });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const a = await jejakStok(k);
    for (const nomor of ["pk-77", " Pk-77 "]) {
      expect(await kirim({ nomor, tanggal: "2027-01-04" }), nomor)
        .toMatchObject({ ok: false, kode: "NOMOR_KERTAS_SUDAH_ADA", rincian: { nomor_kertas: nomor.trim(), nota_id: j.data.nota.id } });
    }
    expect(await jejakStok(k)).toEqual(a);
  });

  it("the month lock hook (4.6): _cek_masa_terbuka(toko, tanggal_kertas) after the store lock", async () => {
    const j = await denganMasaTerkunci(k, () => kirim({ nomor: "H-1", tanggal: "2027-01-04" }));
    expect(j).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "masa_uji", toko_id: CV, tanggal: "2027-01-04" } });
  });
});

describe("two stores never mix", () => {
  it("TOKO2 keeps its own paper numbers (0457 again is free there) and its own nota", async () => {
    const j = await simpanKertas({ nomor: "0457", tanggal: "2027-02-02", uid: PEMILIK, toko: TOKO2, opsi: { waktu: W2 },
      nota: { baris: [{ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "2" }], bayar: "transfer" } });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota).toMatchObject({ toko_id: TOKO2, nomor: "0457", tanggal: "2027-02-02", total: 500000 });
    const r = await k.query("SELECT toko_id, count(*)::int AS n FROM nota WHERE nomor = '0457' GROUP BY toko_id ORDER BY toko_id", []);
    expect(r.rows).toEqual([{ toko_id: CV, n: 1 }, { toko_id: TOKO2, n: 1 }]);
    // before TOKO2's mulai_jual (2027-02-01) its paper date is refused
    expect((await aksi(k, PEMILIK, TOKO2, "simpan_nota_kertas", muatanKertas({ nomor: "0458", tanggal: "2027-01-31",
      nota: { baris: [{ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "1" }], bayar: "transfer" } }, 250000, kunciBaru()),
    { waktu: W2 })).kode).toBe("TANGGAL_KERTAS_TIDAK_VALID");
    // a CV cashier is not a TOKO2 member
    expect((await aksi(k, KASIR, TOKO2, "simpan_nota_kertas", { versi: 1 }, { waktu: W2 })).kode).toBe("BUKAN_ANGGOTA");
  });
});

describe("two connections at once", () => {
  it("two paper notas with one number: the second waits on the store lock, then NOMOR_KERTAS_SUDAH_ADA", async () => {
    const a = await db.bukaSebagai("postgres");
    const b = await db.bukaSebagai("postgres");
    const su = await db.bukaSebagai("postgres");
    const x: Kertas = { nomor: "F-1", tanggal: "2027-01-04", opsi: om(30) };
    const total = await totalKertas(x);
    const [ka, kb] = [kunciBaru(), kunciBaru()];
    const [sa, sb] = [await setujuKertas(x, ka, total), await setujuKertas(x, kb, total)];
    await a.query("BEGIN");
    const p = await aksi(a, KASIR, CV, "simpan_nota_kertas", muatanKertas(x, total, sa), { ...om(30), kunci: ka });
    const q = aksi(b, SENIOR, CV, "simpan_nota_kertas", muatanKertas(x, total, sb), { ...om(30), kunci: kb });
    for (let i = 0; i < 200; i++) {
      const r = await su.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
      if (r.rows[0].n >= 1) break;
      await new Promise((s) => setTimeout(s, 10));
    }
    await a.query("COMMIT");
    expect([p.ok, (await q).kode]).toEqual([true, "NOMOR_KERTAS_SUDAH_ADA"]);
    expect((await k.query("SELECT count(*)::int AS n FROM nota WHERE toko_id = $1 AND nomor = 'F-1'", [CV])).rows[0].n).toBe(1);
  });
});

describe("packages/kontrak", () => {
  it("zod accepts every simpan_nota_kertas and minta_persetujuan payload the database accepted", async () => {
    const z = await zodTerima(k, ["simpan_nota_kertas", "minta_persetujuan"]);
    expect(z.ditolak).toEqual([]);
    expect(z.aksi).toEqual(["minta_persetujuan", "simpan_nota_kertas"]);
  });
});

describe("[rev 3.13] the store's brand and message", () => {
  it("a paper nota keeps the store's brand and message as they are when it is entered", async () => {
    await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, merek_cetak: "Contoh HPL", pesan_nota: "Pesan kertas" }, { waktu: W1 });
    const j = await simpanKertas({ nomor: "M-313", tanggal: "2027-01-04" });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota.toko).toMatchObject({ merek: "Contoh HPL", pesan_nota: "Pesan kertas" });
    await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, merek_cetak: null, pesan_nota: null }, { waktu: W1 });
    expect((await k.query("SELECT toko_merek, toko_pesan_nota FROM nota WHERE id = $1", [j.data.nota.id])).rows[0])
      .toEqual({ toko_merek: "Contoh HPL", toko_pesan_nota: "Pesan kertas" });
  });
});

describe("[rev 3.56] a paper nota under Stok minus 'blokir'", () => {
  it("is saved with the shortage open and STOK_MINUS (the sale already happened); a till sale of the same item is still refused", async () => {
    const om2 = (m: number): OpsiAksi => ({ waktu: `2027-02-03T04:${String(m).padStart(2, "0")}:00.000Z` });
    const b = await aksiOk(k, PEMILIK, TOKO2, "simpan_barang", { versi: 1, barang: { id: null, kode: "KTB-1", nama: "Papan Uji Kertas", kategori: "Uji",
      satuan_dasar: "lembar" }, satuan: [{ id: null, satuan: "lembar", isi: "1" }] }, { waktu: W0 });
    const papan = (qty: string): NotaUji => ({ baris: [{ barang_id: b.data.barang.id, satuan_jual_id: b.data.satuan[0].id, qty }], bayar: "transfer" });
    await aksiOk(k, PEMILIK, TOKO2, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: b.data.satuan[0].id, tingkat: "standar", harga: 130000 }] }, { waktu: W0 });
    await isiStok(k, TOKO2, b.data.barang.id, "8", 90000);
    await aksiOk(k, PEMILIK, TOKO2, "simpan_toko", { versi: 1, stok_minus: "blokir" }, om2(0));
    try {
      // the book holds 8; the app sells 5; then the paper nota of 5 from the same morning is typed in
      const kasir = await simpanNota(k, PEMILIK, TOKO2, papan("5"), om2(1));
      expect(kasir.ok, JSON.stringify([kasir.kode, kasir.rincian])).toBe(true);
      const j = await simpanKertas({ nomor: "TPB-0001", tanggal: "2027-02-03", nota: papan("5"), uid: PEMILIK, toko: TOKO2, opsi: om2(2) });
      expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
      expect(j.data.nota).toMatchObject({ asal: "kertas", nomor: "TPB-0001", total: 650000 });
      expect(j.peringatan.map((p) => p.kode)).toEqual(["STOK_MINUS"]);
      const m = await k.query("SELECT qty::text, terbuka FROM mutasi_stok WHERE nota_id = $1 ORDER BY terbuka", [j.data.nota.id]);
      expect(m.rows).toEqual([{ qty: "-3.000", terbuka: false }, { qty: "-2.000", terbuka: true }]);
      const s = await k.query("SELECT sum(qty)::text AS n FROM mutasi_stok WHERE barang_id = $1", [b.data.barang.id]);
      expect(s.rows[0].n).toBe("-2.000");
      const lagi = await simpanNota(k, PEMILIK, TOKO2, papan("1"), om2(3));
      expect([lagi.kode, lagi.rincian]).toEqual(["STOK_TIDAK_CUKUP",
        { baris: [{ barang_id: b.data.barang.id, kode: "KTB-1", butuh: "1.000", ada: "0.000" }] }]);
    } finally {
      await aksiOk(k, PEMILIK, TOKO2, "simpan_toko", { versi: 1, stok_minus: "peringatan" }, om2(4));
    }
  });
});
