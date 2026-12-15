// [rev 3.51] The payroll, part 2 (decisions 378-381; spec 2.3.22 slip_gaji_id / slip_gaji_dibayar, 4.10 "Penggajian"
// bayar_gaji and the cancellation of a paid slip, 4.5 the approval kind 'gaji', 8.3 VSlipGaji and
// VLaporanPengeluaranNilai): the owner pays a store's unpaid slips from the office cash (kas) or the bank account, one
// 'gaji' money row per slip; ANY admin of the store (admin_penuh is off in the fixtures) pays only with the owner's
// approval bound to the exact payload; kas never goes below 0; one payment per slip, also when two users pay at once;
// only the owner cancels a paid slip, which gives the money back with a mirror row dated that day. The two stores never
// mix. Every name and figure here is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MUATAN } from "../../packages/kontrak/src/index.ts";
import type { DbUji } from "./hitung-bantu.ts";
import { ADMIN, CV, type Jawaban, KASIR, KONSULTAN, LUAR, type OpsiAksi, PEMILIK, SENIOR, TOKO2, aksi, aksiOk, isiUji,
  kunciBaru } from "./isi-uji.ts";
import { bacaView } from "./saldo-bantu.ts";

let db: DbUji;
let k: pg.Client;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

/** An admin of TOKO2 only (the CV's ADMIN is not a member there). */
const ADMIN2 = "uid-admin-dua";
/** Increasing instants on 5 January 2027 from 11:00 WIB (the CV sells from 1 December 2026), one second apart. */
let detik = 0;
const t = (): OpsiAksi => ({ waktu: new Date(Date.parse("2027-01-05T04:00:00.000Z") + 1000 * detik++).toISOString() });
/** Instants on 6 January 2027 (a cancellation is dated the day it is made). */
let detik6 = 0;
const t6 = (): OpsiAksi => ({ waktu: new Date(Date.parse("2027-01-06T04:00:00.000Z") + 1000 * detik6++).toISOString() });
/** TOKO2 sells from 2027-02-01: instants on 3 February 2027. */
let detik2 = 0;
const t2 = (): OpsiAksi => ({ waktu: new Date(Date.parse("2027-02-03T04:00:00.000Z") + 1000 * detik2++).toISOString() });
/** An instant on 7 January 2027, `menit` minutes after 11:00 WIB (the approval's 30 minutes). */
const t7 = (menit: number): OpsiAksi => ({ waktu: new Date(Date.parse("2027-01-07T04:00:00.000Z") + 60_000 * menit).toISOString() });

let nKar = 0;
/** A fresh employee of `toko` and its slip of `periode` whose total is exactly `total` (the base pay, nothing else). */
async function slipBaru(total: number, toko = CV, o: OpsiAksi = toko === CV ? t() : t2(), periode = "2027-01"): Promise<J> {
  const nama = `Karyawan Bayar ${++nKar}`;
  const kar = (await aksiOk(k, PEMILIK, toko, "simpan_karyawan", { versi: 1, karyawan: { nama, tanggal_masuk: "2026-12-01",
    gaji_pokok: total, uang_hadir_per_hari: 0 } }, o)).data.karyawan;
  const s = (await aksiOk(k, PEMILIK, toko, "simpan_slip_gaji", { versi: 1, karyawan_id: kar.id, periode, hari_kerja: 26,
    hari_hadir: 0, gaji_pokok: total, uang_hadir_per_hari: 0, total_tampil: total }, o)).data.slip_gaji;
  expect(s).toMatchObject({ total, status: "belum_dibayar" });
  return { ...s, nama };
}
const muatanBayar = (ids: string[], lain: J = {}): J => ({ versi: 1, slip_ids: ids, tempat: "kas", ...lain });
const bayar = (uid: string, ids: string[], lain: J = {}, toko = CV, o: OpsiAksi = toko === CV ? t() : t2()) =>
  aksi(k, uid, toko, "bayar_gaji", muatanBayar(ids, lain), o);
/** `sudah`: the status the screen showed (sudah_dibayar, decision 382); here a paid slip unless said otherwise. */
const batal = (uid: string, slip: string, alasan = "Salah bayar", toko = CV, o: OpsiAksi = t6(), sudah = true) =>
  aksi(k, uid, toko, "batalkan_slip_gaji", { versi: 1, slip_id: slip, alasan, sudah_dibayar: sudah }, o);
/** The payload without versi and persetujuan_id: what the owner approves (rincian, key 'muatan'). */
const rincianDari = (m: J): J => {
  const r = { ...m };
  delete r.versi;
  delete r.persetujuan_id;
  return r;
};
const minta = (uid: string, rincian: unknown, toko = CV, o: OpsiAksi = toko === CV ? t() : t2(), lain: J = {}) =>
  aksi(k, uid, toko, "minta_persetujuan", { versi: 1, jenis_aksi: "gaji", alasan: "Gaji Januari", rincian, ...lain }, o);
const putus = (id: string, keputusan = "disetujui", toko = CV, o: OpsiAksi = toko === CV ? t() : t2(), uid = PEMILIK) =>
  aksi(k, uid, toko, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan, cara: "ponsel" }, o);
/** The admin asks for the owner's approval of this payload and the owner approves it: the request's id. */
async function setujuGaji(m: J, uid = ADMIN, toko = CV, o?: OpsiAksi): Promise<string> {
  const id = (await aksiOk(k, uid, toko, "minta_persetujuan", { versi: 1, jenis_aksi: "gaji", alasan: "Gaji Januari",
    rincian: rincianDari(m) }, o ?? (toko === CV ? t() : t2()))).data.permintaan_persetujuan.id as string;
  expect((await putus(id, "disetujui", toko, o ?? (toko === CV ? t() : t2()))).ok).toBe(true);
  return id;
}
/** The office cash of a store, by the database's own helper. */
const saldoKas = async (toko = CV) => Number((await k.query("SELECT _saldo_kas($1::uuid) AS s", [toko])).rows[0].s);
/** Brings the CV's kas to exactly `jumlah` through the owner's actions (setoran_modal in, pindah to rekening out). */
async function aturKas(jumlah: number): Promise<void> {
  const s = await saldoKas();
  if (s > jumlah) await aksiOk(k, PEMILIK, CV, "pindah_uang", { versi: 1, dari: "kas", ke: "rekening", jumlah: s - jumlah }, t());
  if (s < jumlah) {
    await aksiOk(k, PEMILIK, CV, "catat_uang_pemilik", { versi: 1, jenis: "setoran_modal", tempat: "kas", jumlah: jumlah - s,
      catatan: "Isi kas uji" }, t());
  }
  expect(await saldoKas()).toBe(jumlah);
}
const hitung = async (tabel: string, where = "true", p: unknown[] = []) =>
  Number((await k.query(`SELECT count(*) FROM ${tabel} WHERE ${where}`, p)).rows[0].count);
const jejak = async () => ({ uang: await hitung("mutasi_uang"), setuju: await hitung("permintaan_persetujuan"),
  batal: await hitung("slip_gaji_batal"), audit: await hitung("log_audit") });
const status = async (id: string) => (await k.query("SELECT _status_slip($1::uuid) AS s", [id])).rows[0].s as string;
/** Money and day columns as numbers (pg gives bigint as text); dates as YYYY-MM-DD. */
const rapi = (r: J): J => Object.fromEntries(Object.entries(r).map(([a, b]) => [a,
  typeof b === "string" && /^-?\d+$/.test(b) ? Number(b)
    : b instanceof Date && /tanggal/.test(a) ? new Date(b.getTime() - b.getTimezoneOffset() * 60_000).toISOString().slice(0, 10) : b]));
const vSlip = async (id: string): Promise<J> => rapi((await bacaView(k, "VSlipGaji", "v.id = $1", [id]))[0]!);
const pembayaran = async (slip: string): Promise<J> => (await k.query("SELECT * FROM mutasi_uang WHERE slip_gaji_dibayar = $1", [slip])).rows[0];
const zod = (m: J) => MUATAN.bayar_gaji!.safeParse(m).success;
const zodMinta = (rincian: unknown, lain: J = {}) =>
  MUATAN.minta_persetujuan!.safeParse({ versi: 1, jenis_aksi: "gaji", alasan: "Gaji Januari", rincian, ...lain }).success;

beforeAll(async () => {
  db = await isiUji("gaji_bayar");
  k = db.klien;
  const o = { waktu: "2026-11-20T03:00:00.000Z" };
  await aksiOk(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: ADMIN2, nama: "Admin Uji Dua" }, o);
  await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: ADMIN2, peran: "admin" }, o);
  const r = await k.query("SELECT kode, admin_penuh FROM toko ORDER BY kode");
  expect(r.rows).toEqual([{ kode: "CV", admin_penuh: false }, { kode: "TOKO2", admin_penuh: false }]);
}, 120_000);
afterAll(async () => {
  await db?.tutup();
});

describe("bayar_gaji by the owner", () => {
  it("from kas: one 'gaji' row per slip in list order, dated today, with the employee and the slip number; kas goes down by the sum", async () => {
    await aturKas(1_000_000);
    const s1 = await slipBaru(300_000);
    const s2 = await slipBaru(200_000);
    const a = await jejak();
    // a persetujuan_id the owner sends is ignored: neither used nor stored
    const j = await bayar(PEMILIK, [s2.id, s1.id], { persetujuan_id: kunciBaru() });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.jumlah).toBe(500_000);
    expect(j.data.mutasi_uang).toHaveLength(2);
    const pola = (s: J) => ({ toko_id: CV, tempat: "kas", sesi_kas_id: null, jenis: "gaji", jumlah: -s.total, tanggal: "2027-01-05",
      penerima: s.nama, nomor_bukti: s.nomor, slip_gaji_id: s.id, slip_gaji_dibayar: s.id, persetujuan_id: null,
      membalik_mutasi_id: null, catatan: null, dibuat_oleh: PEMILIK });
    expect(j.data.mutasi_uang[0]).toMatchObject(pola(s2));
    expect(j.data.mutasi_uang[1]).toMatchObject(pola(s1));
    expect(j.data.slip_gaji.map((s: J) => [s.id, s.status])).toEqual([[s2.id, "dibayar"], [s1.id, "dibayar"]]);
    expect(await saldoKas()).toBe(500_000);
    expect(await jejak()).toEqual({ ...a, uang: a.uang + 2, audit: a.audit + 2 });
    const au = await k.query(`SELECT uid, aksi, sesudah ->> 'slip_gaji_id' AS slip, sesudah ->> 'nomor' AS nomor, (sesudah ->> 'jumlah')::bigint AS jumlah
      FROM log_audit WHERE tabel = 'mutasi_uang' AND rekaman_id = ANY ($1::text[]) ORDER BY waktu, id`, [j.data.mutasi_uang.map((x: J) => x.id)]);
    expect(au.rows.map(rapi).sort((x, y) => x.slip.localeCompare(y.slip))).toEqual([
      { uid: PEMILIK, aksi: "bayar_gaji", slip: s1.id, nomor: s1.nomor, jumlah: -300_000 },
      { uid: PEMILIK, aksi: "bayar_gaji", slip: s2.id, nomor: s2.nomor, jumlah: -200_000 },
    ].sort((x, y) => x.slip.localeCompare(y.slip)));
    expect(await vSlip(s1.id)).toMatchObject({ status: "dibayar", bayar_mutasi_uang_id: j.data.mutasi_uang[1].id, bayar_tempat: "kas",
      bayar_tanggal: "2027-01-05", bayar_oleh: PEMILIK, bayar_oleh_nama: "Pemilik Uji", bayar_persetujuan_id: null, batal_id: null });
  });

  it("from rekening: no balance needed (kas 0 stays 0); VSlipGaji shows the place", async () => {
    await aturKas(0);
    const s = await slipBaru(2_750_000);
    const j = await bayar(PEMILIK, [s.id], { tempat: "rekening" });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.mutasi_uang[0]).toMatchObject({ tempat: "rekening", jumlah: -2_750_000, sesi_kas_id: null });
    expect(await saldoKas()).toBe(0);
    expect(await vSlip(s.id)).toMatchObject({ status: "dibayar", bayar_tempat: "rekening" });
  });

  it("kas exactly to 0 passes; 1 rupiah short is SALDO_KAS_KURANG {saldo, jumlah: the sum}, nothing written", async () => {
    const a1 = await slipBaru(300_000);
    const a2 = await slipBaru(200_000);
    await aturKas(499_999);
    const a = await jejak();
    expect(await bayar(PEMILIK, [a1.id, a2.id])).toMatchObject({ ok: false, kode: "SALDO_KAS_KURANG",
      rincian: { saldo: 499_999, jumlah: 500_000 } });
    expect(await jejak()).toEqual({ ...a, audit: a.audit });
    expect([await status(a1.id), await status(a2.id)]).toEqual(["belum_dibayar", "belum_dibayar"]);
    await aturKas(500_000);
    expect((await bayar(PEMILIK, [a1.id, a2.id])).ok).toBe(true);
    expect(await saldoKas()).toBe(0);
  });

  it("every slip must be payable, checked in list order; one bad slip refuses the whole payment (nothing written)", async () => {
    await aturKas(10_000_000);
    const baik = await slipBaru(100_000);
    const lunas = await slipBaru(110_000);
    const lunasBayar = (await aksiOk(k, PEMILIK, CV, "bayar_gaji", muatanBayar([lunas.id], { tempat: "rekening" }), t())).data.mutasi_uang[0].id;
    const batalS = await slipBaru(120_000);
    const batalId = (await aksiOk(k, PEMILIK, CV, "batalkan_slip_gaji", { versi: 1, slip_id: batalS.id, alasan: "Salah", sudah_dibayar: false }, t())).data.slip_gaji_batal_id;
    const nol = await slipBaru(0);
    const t2Slip = await slipBaru(130_000, TOKO2);
    const asing = kunciBaru();
    const a = await jejak();
    const kasus: [string[], J][] = [
      [[baik.id, asing], { kode: "SLIP_GAJI_TIDAK_DITEMUKAN", rincian: { slip_id: asing } }],
      [[baik.id, t2Slip.id], { kode: "SLIP_GAJI_TIDAK_DITEMUKAN", rincian: { slip_id: t2Slip.id } }],   // another store's alike
      [[baik.id, batalS.id], { kode: "SLIP_GAJI_SUDAH_DIBATALKAN", rincian: { slip_id: batalS.id, batal_id: batalId } }],
      [[baik.id, lunas.id], { kode: "SLIP_GAJI_SUDAH_DIBAYAR", rincian: { slip_id: lunas.id, mutasi_uang_id: lunasBayar } }],
      [[baik.id, nol.id], { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "slip_ids", slip_id: nol.id, total: 0 } }],
    ];
    for (const [ids, harap] of kasus) {
      expect(await bayar(PEMILIK, ids), JSON.stringify(ids)).toMatchObject({ ok: false, ...harap });
      expect(zod(muatanBayar(ids)), "zod cannot know the slips").toBe(true);
    }
    expect(await jejak()).toEqual(a);
    expect(await status(baik.id)).toBe("belum_dibayar");
    expect(await status(nol.id)).toBe("belum_dibayar");   // a 0 slip moves no money and stays unpaid
  });

  it("payload refusals: slip_ids (none, more than 200, not a list, not ids, one id twice), tempat (laci or unknown); zod agrees", async () => {
    const s = await slipBaru(50_000);
    const dua01 = Array.from({ length: 201 }, () => kunciBaru());
    const a = await jejak();
    const kasus: [J, J][] = [
      [{ slip_ids: undefined }, { kolom: "slip_ids" }],
      [{ slip_ids: [] }, { kolom: "slip_ids", batas: 200 }],
      [{ slip_ids: dua01 }, { kolom: "slip_ids", batas: 200 }],
      [{ slip_ids: s.id }, { kolom: "slip_ids" }],
      [{ slip_ids: [s.id, 7] }, { kolom: "slip_ids[2]" }],
      [{ slip_ids: ["bukan-id"] }, { kolom: "slip_ids[1]" }],
      [{ slip_ids: [s.id, s.id] }, { kolom: "slip_ids", slip_id: s.id }],
      [{ slip_ids: [s.id, s.id.toUpperCase()] }, { kolom: "slip_ids", slip_id: s.id }],
      [{ tempat: "laci" }, { kolom: "tempat" }],   // the drawer never pays salaries
      [{ tempat: "bank" }, { kolom: "tempat" }],
      [{ tempat: undefined }, { kolom: "tempat" }],
      [{ persetujuan_id: "bukan-id" }, { kolom: "persetujuan_id" }],
    ];
    for (const [ubah, rincian] of kasus) {
      const m = { ...muatanBayar([s.id]), ...ubah };
      expect(await aksi(k, PEMILIK, CV, "bayar_gaji", m, t()), JSON.stringify(ubah)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian });
      expect(zod(m), JSON.stringify(ubah)).toBe(false);
    }
    expect(await jejak()).toEqual(a);
    expect(zod(muatanBayar([s.id], { tempat: "rekening", persetujuan_id: null }))).toBe(true);
  });

  it("kasir, senior and konsultan PERAN_TIDAK_BOLEH; a stranger, the CV admin on TOKO2 and TOKO2's admin on the CV BUKAN_ANGGOTA", async () => {
    const s = await slipBaru(60_000);
    const s2 = await slipBaru(60_000, TOKO2);
    const a = await jejak();
    for (const uid of [KASIR, SENIOR, KONSULTAN]) {
      expect(await bayar(uid, [s.id]), uid).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { aksi: "bayar_gaji" } });
    }
    expect(await bayar(LUAR, [s.id])).toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA" });
    expect(await bayar(ADMIN, [s2.id], { persetujuan_id: kunciBaru() }, TOKO2)).toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA" });
    expect(await bayar(ADMIN2, [s.id], { persetujuan_id: kunciBaru() }, CV)).toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA" });
    expect(await jejak()).toEqual(a);
  });

  it("before the store's first selling day BELUM_MULAI_JUAL {mulai_jual}; from that day the owner pays TOKO2's slip from TOKO2's money", async () => {
    const s = await slipBaru(800_000, TOKO2, t());   // made on 5 January: TOKO2 sells from 1 February
    const cvKas = await saldoKas(CV);
    expect(await bayar(PEMILIK, [s.id], { tempat: "rekening" }, TOKO2, t())).toMatchObject({ ok: false, kode: "BELUM_MULAI_JUAL",
      rincian: { mulai_jual: "2027-02-01" } });
    const j = await bayar(PEMILIK, [s.id], { tempat: "rekening" }, TOKO2, t2());
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.mutasi_uang[0]).toMatchObject({ toko_id: TOKO2, tanggal: "2027-02-03", jumlah: -800_000, nomor_bukti: s.nomor });
    expect(s.nomor).toMatch(/^TD-GJ-2701-\d{3}$/);
    expect(await saldoKas(CV)).toBe(cvKas);
  });

  it("the same key again answers the same and writes nothing (replay)", async () => {
    const s = await slipBaru(70_000);
    const kunci = kunciBaru();
    const o = t();
    const j1 = await aksi(k, PEMILIK, CV, "bayar_gaji", muatanBayar([s.id], { tempat: "rekening" }), { ...o, kunci });
    expect(j1.ok).toBe(true);
    const a = await jejak();
    const j2 = await aksi(k, PEMILIK, CV, "bayar_gaji", muatanBayar([s.id], { tempat: "rekening" }), { ...o, kunci });
    expect(j2.data).toEqual(j1.data);
    expect((await jejak()).uang).toBe(a.uang);
    expect(await hitung("mutasi_uang", "slip_gaji_id = $1", [s.id])).toBe(1);
  });
});

describe("bayar_gaji by an admin (admin_penuh off): always with the owner's approval of exactly this payload", () => {
  it("without persetujuan_id MUATAN_TIDAK_VALID {kolom: 'persetujuan_id', jumlah}; nothing written", async () => {
    await aturKas(1_000_000);
    const s = await slipBaru(90_000);
    const a = await jejak();
    expect(await bayar(ADMIN, [s.id])).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID",
      rincian: { kolom: "persetujuan_id", jumlah: 90_000 } });
    expect(await jejak()).toEqual(a);
  });

  it("asked by the admin (nilai_banding = the database's sum, rincian = the payload), approved by the owner: written once, the approval on every row", async () => {
    await aturKas(1_000_000);
    const s1 = await slipBaru(150_000);
    const s2 = await slipBaru(250_000);
    const m = muatanBayar([s1.id, s2.id]);
    const r = await minta(ADMIN, rincianDari(m));
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.data.permintaan_persetujuan).toMatchObject({ jenis_aksi: "gaji", nilai_banding: 400_000 });
    const id = r.data.permintaan_persetujuan.id;
    const pp = await k.query("SELECT nilai_banding::int AS n, rincian, rujukan_id, nota_id FROM permintaan_persetujuan WHERE id = $1", [id]);
    expect(pp.rows[0]).toEqual({ n: 400_000, rincian: { slip_ids: [s1.id, s2.id], tempat: "kas" }, rujukan_id: null, nota_id: null });
    // not approved yet
    expect(await bayar(ADMIN, [s1.id, s2.id], { persetujuan_id: id })).toMatchObject({ ok: false, kode: "PERSETUJUAN_BELUM_DIPUTUSKAN" });
    expect((await putus(id)).ok).toBe(true);
    const j = await bayar(ADMIN, [s1.id, s2.id], { persetujuan_id: id });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.mutasi_uang.map((x: J) => [x.persetujuan_id, x.dibuat_oleh, x.jumlah])).toEqual([[id, ADMIN, -150_000], [id, ADMIN, -250_000]]);
    expect(await hitung("permintaan_persetujuan", "kunci_pakai = $1", [id])).toBe(1);
    expect(await saldoKas()).toBe(600_000);
    expect(await vSlip(s2.id)).toMatchObject({ status: "dibayar", bayar_oleh: ADMIN, bayar_persetujuan_id: id });
    // the same payload again: the slips are paid now (the approval is used besides); nothing more written
    const a = await jejak();
    expect(await bayar(ADMIN, [s1.id, s2.id], { persetujuan_id: id })).toMatchObject({ ok: false, kode: "SLIP_GAJI_SUDAH_DIBAYAR",
      rincian: { slip_id: s1.id } });
    expect(await jejak()).toEqual(a);
  });

  it("an approval of another payload is PERSETUJUAN_TIDAK_COCOK: fewer slips, another order or place ('muatan'); more slips (nilai_banding)", async () => {
    await aturKas(1_000_000);
    const s1 = await slipBaru(10_000);
    const s2 = await slipBaru(20_000);
    const id = await setujuGaji(muatanBayar([s1.id, s2.id]));
    const a = await jejak();
    for (const ubah of [{ slip_ids: [s1.id] }, { slip_ids: [s2.id, s1.id] }, { tempat: "rekening" }]) {
      expect(await aksi(k, ADMIN, CV, "bayar_gaji", { ...muatanBayar([s1.id, s2.id]), ...ubah, persetujuan_id: id }, t()), JSON.stringify(ubah))
        .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { persetujuan_id: id, kolom: "muatan" } });
    }
    const satu = await setujuGaji(muatanBayar([s1.id]));
    expect(await bayar(ADMIN, [s1.id, s2.id], { persetujuan_id: satu })).toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK",
      rincian: { nilai_banding: 30_000, disetujui: 10_000 } });
    expect((await jejak()).uang).toBe(a.uang);
    // the exact payload still goes through: a refused use leaves the approval unused
    expect((await bayar(ADMIN, [s1.id, s2.id], { persetujuan_id: id })).ok).toBe(true);
  });

  it("an approval of another kind, of the other store, refused or expired is not used", async () => {
    await aturKas(1_000_000);
    const s = await slipBaru(40_000);
    const m = muatanBayar([s.id]);
    // another kind: the cashier's kas_keluar approved by the owner
    const kk = (await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "kas_keluar", alasan: "Uji", rincian: { jumlah: 40_000 } }, t()))
      .data.permintaan_persetujuan.id;
    await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: kk, keputusan: "disetujui", cara: "ponsel" }, t());
    expect(await bayar(ADMIN, [s.id], { persetujuan_id: kk })).toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK",
      rincian: { jenis_aksi: "kas_keluar", diharapkan: "gaji" } });
    // the other store: TOKO2's admin asks for a TOKO2 slip; that approval is unknown on the CV
    const sT2 = await slipBaru(40_000, TOKO2);
    const idT2 = await setujuGaji(muatanBayar([sT2.id], { tempat: "rekening" }), ADMIN2, TOKO2);
    expect(await bayar(ADMIN, [s.id], { persetujuan_id: idT2 })).toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_DITEMUKAN" });
    // the CV admin cannot ask for TOKO2's slip on the CV
    expect(await minta(ADMIN, rincianDari(muatanBayar([sT2.id])))).toMatchObject({ ok: false, kode: "SLIP_GAJI_TIDAK_DITEMUKAN",
      rincian: { slip_id: sT2.id } });
    // refused by the owner
    const r = (await minta(ADMIN, rincianDari(m))).data.permintaan_persetujuan.id;
    await putus(r, "ditolak");
    expect(await bayar(ADMIN, [s.id], { persetujuan_id: r })).toMatchObject({ ok: false, kode: "PERSETUJUAN_DITOLAK" });
    // expired: asked at 11:00, approved at 11:10, used at 11:31 (7 January)
    const e = (await minta(ADMIN, rincianDari(m), CV, t7(0))).data.permintaan_persetujuan.id;
    expect((await putus(e, "disetujui", CV, t7(10))).ok).toBe(true);
    expect(await bayar(ADMIN, [s.id], { persetujuan_id: e }, CV, t7(31))).toMatchObject({ ok: false, kode: "PERSETUJUAN_KEDALUWARSA" });
    expect(await status(s.id)).toBe("belum_dibayar");
    // TOKO2's admin pays TOKO2's slip with TOKO2's approval: TOKO2's bank account, the CV's money untouched
    const cv = await saldoKas(CV);
    const j = await bayar(ADMIN2, [sT2.id], { tempat: "rekening", persetujuan_id: idT2 }, TOKO2);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.mutasi_uang[0]).toMatchObject({ toko_id: TOKO2, tempat: "rekening", jumlah: -40_000, persetujuan_id: idT2 });
    expect(await saldoKas(CV)).toBe(cv);
  });

  it("SALDO_KAS_KURANG comes before the approval is used, so the approval stays for the retry", async () => {
    const s = await slipBaru(500_000);
    const id = await setujuGaji(muatanBayar([s.id]));
    await aturKas(499_999);
    expect(await bayar(ADMIN, [s.id], { persetujuan_id: id })).toMatchObject({ ok: false, kode: "SALDO_KAS_KURANG",
      rincian: { saldo: 499_999, jumlah: 500_000 } });
    expect(await hitung("permintaan_persetujuan", "kunci_pakai = $1", [id])).toBe(0);
    await aturKas(500_000);
    expect((await bayar(ADMIN, [s.id], { persetujuan_id: id })).ok).toBe(true);
    expect(await saldoKas()).toBe(0);
  });

  it("minta_persetujuan 'gaji': asked by the owner or the admin, never a cashier; the slips and the payload checked; decided by the owner only", async () => {
    const s = await slipBaru(33_000);
    const lunas = await slipBaru(34_000);
    await aksiOk(k, PEMILIK, CV, "bayar_gaji", muatanBayar([lunas.id], { tempat: "rekening" }), t());
    const batalS = await slipBaru(35_000);
    await aksiOk(k, PEMILIK, CV, "batalkan_slip_gaji", { versi: 1, slip_id: batalS.id, alasan: "Salah", sudah_dibayar: false }, t());
    const nol = await slipBaru(0);
    const r = rincianDari(muatanBayar([s.id]));
    for (const uid of [KASIR, SENIOR, KONSULTAN]) {
      expect(await minta(uid, r), uid).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    }
    expect((await minta(KASIR, r)).rincian).toMatchObject({ jenis_aksi: "gaji" });
    const a = await jejak();
    const kasus: [unknown, J, J?][] = [
      [null, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian" } }],
      [{ ...r, slip_ids: [] }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian.slip_ids", batas: 200 } }],
      [{ ...r, slip_ids: [s.id, s.id] }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian.slip_ids", slip_id: s.id } }],
      [{ ...r, tempat: "laci" }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian.tempat" } }],
      [r, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rujukan_id" } }, { rujukan_id: s.id }],
      [r, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "nota_id" } }, { nota_id: kunciBaru() }],
    ];
    for (const [rincian, harap, lain] of kasus) {
      expect(await minta(ADMIN, rincian, CV, t(), lain ?? {}), JSON.stringify([rincian, lain])).toMatchObject({ ok: false, ...harap });
      expect(zodMinta(rincian, lain ?? {}), JSON.stringify([rincian, lain])).toBe(false);
    }
    // what only the database knows: the slips' state (zod accepts these)
    for (const [ids, harap] of [[[lunas.id], "SLIP_GAJI_SUDAH_DIBAYAR"], [[batalS.id], "SLIP_GAJI_SUDAH_DIBATALKAN"],
      [[kunciBaru()], "SLIP_GAJI_TIDAK_DITEMUKAN"], [[nol.id], "MUATAN_TIDAK_VALID"]] as const) {
      expect(await minta(ADMIN, { ...r, slip_ids: ids }), harap).toMatchObject({ ok: false, kode: harap });
      expect(zodMinta({ ...r, slip_ids: ids })).toBe(true);
    }
    expect(await jejak()).toEqual(a);
    // the owner may ask too (and decide its own); the admin's request is decided by the owner only
    const sendiri = await minta(PEMILIK, r);
    expect(sendiri.ok, JSON.stringify(sendiri)).toBe(true);
    const id = (await minta(ADMIN, r)).data.permintaan_persetujuan.id;
    for (const uid of [ADMIN, SENIOR, KASIR]) {
      expect(await putus(id, "disetujui", CV, t(), uid), uid).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    }
    // the admin and the kasir are not on putuskan_persetujuan at all (4.5 matrix); the senior is, and the kind refuses it
    expect(await putus(id, "disetujui", CV, t(), SENIOR)).toMatchObject({ rincian: { jenis_aksi: "gaji", peran: "kasir_senior" } });
    expect(await hitung("permintaan_persetujuan", "kunci_putusan = $1", [id])).toBe(0);
    expect((await putus(id)).ok).toBe(true);
  });
});

describe("two users at once: one payment per slip, one balance", () => {
  it.each([0, 1, 2])("round %i: two payments of the same slip on two connections: exactly one; the other SLIP_GAJI_SUDAH_DIBAYAR", async () => {
    const s = await slipBaru(45_000);
    const k2 = await db.bukaLagi();
    try {
      const [a, b]: Jawaban[] = await Promise.all([
        aksi(k, PEMILIK, CV, "bayar_gaji", muatanBayar([s.id], { tempat: "rekening" }), t()),
        aksi(k2, PEMILIK, CV, "bayar_gaji", muatanBayar([s.id], { tempat: "rekening" }), t()),
      ]);
      expect([a.ok, b.ok].filter(Boolean), JSON.stringify([a, b])).toHaveLength(1);
      expect(a.ok ? b : a).toMatchObject({ kode: "SLIP_GAJI_SUDAH_DIBAYAR", rincian: { slip_id: s.id } });
      expect(await hitung("mutasi_uang", "slip_gaji_id = $1", [s.id])).toBe(1);
    } finally {
      await k2.end();
    }
  });

  it.each([0, 1, 2])("round %i: the owner pays while the admin cancels the same slip: exactly one; the slip's money and status agree", async () => {
    const s = await slipBaru(55_000);
    const k2 = await db.bukaLagi();
    try {
      const [p, c]: Jawaban[] = await Promise.all([
        aksi(k, PEMILIK, CV, "bayar_gaji", muatanBayar([s.id], { tempat: "rekening" }), t()),
        aksi(k2, ADMIN, CV, "batalkan_slip_gaji", { versi: 1, slip_id: s.id, alasan: "Dobel", sudah_dibayar: false }, t()),
      ]);
      expect([p.ok, c.ok].filter(Boolean), JSON.stringify([p, c])).toHaveLength(1);
      if (p.ok) {
        // paid first: only the owner cancels a paid slip
        expect(c).toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { slip_id: s.id, status: "dibayar", peran: "admin" } });
        expect(await status(s.id)).toBe("dibayar");
        expect(await hitung("mutasi_uang", "slip_gaji_id = $1", [s.id])).toBe(1);
      } else {
        expect(p).toMatchObject({ kode: "SLIP_GAJI_SUDAH_DIBATALKAN", rincian: { slip_id: s.id } });
        expect(await status(s.id)).toBe("dibatalkan");
        expect(await hitung("mutasi_uang", "slip_gaji_id = $1", [s.id])).toBe(0);
      }
    } finally {
      await k2.end();
    }
  });

  it.each([0, 1])("round %i: two payments of different slips on one kas (60,000 each of 100,000): exactly one", async () => {
    const s1 = await slipBaru(60_000);
    const s2 = await slipBaru(60_000);
    await aturKas(100_000);
    const k2 = await db.bukaLagi();
    try {
      const [a, b]: Jawaban[] = await Promise.all([
        aksi(k, PEMILIK, CV, "bayar_gaji", muatanBayar([s1.id]), t()),
        aksi(k2, PEMILIK, CV, "bayar_gaji", muatanBayar([s2.id]), t()),
      ]);
      expect([a.ok, b.ok].filter(Boolean), JSON.stringify([a, b])).toHaveLength(1);
      expect(a.ok ? b : a).toMatchObject({ kode: "SALDO_KAS_KURANG", rincian: { saldo: 40_000, jumlah: 60_000 } });
      expect(await saldoKas()).toBe(40_000);
    } finally {
      await k2.end();
    }
  });
});

describe("batalkan_slip_gaji of a paid slip: the owner only; the money comes back", () => {
  it("the admin PERAN_TIDAK_BOLEH {slip_id, status: 'dibayar', peran}; nothing written", async () => {
    const s = await slipBaru(65_000);
    await aksiOk(k, PEMILIK, CV, "bayar_gaji", muatanBayar([s.id], { tempat: "rekening" }), t());
    const a = await jejak();
    expect(await batal(ADMIN, s.id)).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH",
      rincian: { slip_id: s.id, status: "dibayar", peran: "admin", aksi: "batalkan_slip_gaji" } });
    expect(await jejak()).toEqual(a);
    expect(await status(s.id)).toBe("dibayar");
  });

  it("an unpaid slip cancelled by the admin writes no money row (mutasi_uang null)", async () => {
    const s = await slipBaru(66_000);
    const a = await jejak();
    const j = await batal(ADMIN, s.id, "Salah bayar", CV, t6(), false);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.mutasi_uang).toBeNull();
    expect((await jejak()).uang).toBe(a.uang);
  });

  it("the owner, a day later: the mirror row (plus, same place, dated that day) gives kas back; the slip is cancelled; a new slip of that month may be made and paid; the reports read it", async () => {
    await aturKas(1_000_000);
    const s = await slipBaru(400_000);
    const bayarJ = await aksiOk(k, PEMILIK, CV, "bayar_gaji", muatanBayar([s.id]), t());
    const pay = bayarJ.data.mutasi_uang[0];
    expect(await saldoKas()).toBe(600_000);
    const a = await jejak();
    const j = await batal(PEMILIK, s.id, "Salah orang", CV, t6());
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.slip_gaji).toMatchObject({ id: s.id, status: "dibatalkan" });
    expect(j.data.mutasi_uang).toMatchObject({ toko_id: CV, jenis: "gaji", jumlah: 400_000, tempat: "kas", sesi_kas_id: null,
      tanggal: "2027-01-06", membalik_mutasi_id: pay.id, slip_gaji_id: s.id, slip_gaji_dibayar: null, catatan: "Salah orang",
      penerima: null, nomor_bukti: null, persetujuan_id: null, dibuat_oleh: PEMILIK });
    expect(await saldoKas()).toBe(1_000_000);
    expect(await jejak()).toEqual({ ...a, uang: a.uang + 1, batal: a.batal + 1, audit: a.audit + 2 });
    const au = await k.query(`SELECT tabel, aksi, sebelum ->> 'status' AS sebelum, sesudah ->> 'mutasi_uang_id' AS mu,
        sesudah ->> 'membalik_mutasi_id' AS membalik FROM log_audit WHERE rekaman_id = ANY ($1::text[]) ORDER BY tabel`,
      [[j.data.mutasi_uang.id, j.data.slip_gaji_batal_id]]);
    expect(au.rows).toEqual([
      { tabel: "mutasi_uang", aksi: "batalkan_slip_gaji", sebelum: null, mu: null, membalik: pay.id },
      { tabel: "slip_gaji_batal", aksi: "batalkan_slip_gaji", sebelum: "dibayar", mu: j.data.mutasi_uang.id, membalik: null },
    ]);
    // the slip keeps its payment and shows the cancellation
    expect(await vSlip(s.id)).toMatchObject({ status: "dibatalkan", bayar_mutasi_uang_id: pay.id, bayar_tempat: "kas",
      bayar_tanggal: "2027-01-05", batal_id: j.data.slip_gaji_batal_id, batal_alasan: "Salah orang" });
    // once only; never paid again
    expect(await batal(PEMILIK, s.id)).toMatchObject({ ok: false, kode: "SLIP_GAJI_SUDAH_DIBATALKAN" });
    expect(await bayar(PEMILIK, [s.id], {}, CV, t6())).toMatchObject({ ok: false, kode: "SLIP_GAJI_SUDAH_DIBATALKAN" });
    // a new slip for the employee and month, then paid
    const baru = await aksiOk(k, PEMILIK, CV, "simpan_slip_gaji", { versi: 1, karyawan_id: s.karyawan_id, periode: "2027-01",
      hari_kerja: 26, hari_hadir: 0, gaji_pokok: 390_000, uang_hadir_per_hari: 0, total_tampil: 390_000 }, t6());
    expect(baru.data.slip_gaji.nomor).not.toBe(s.nomor);
    const b2 = await aksiOk(k, PEMILIK, CV, "bayar_gaji", muatanBayar([baru.data.slip_gaji.id]), t6());
    expect(b2.data.mutasi_uang[0]).toMatchObject({ jumlah: -390_000, tanggal: "2027-01-06" });
    expect(await saldoKas()).toBe(610_000);
    // the owner's expense report: category "Gaji"; the cancellation a minus in its own period
    const lap = (await bacaView(k, "VLaporanPengeluaranNilai", "v.mutasi_uang_id = ANY ($1::uuid[])",
      [[pay.id, j.data.mutasi_uang.id, b2.data.mutasi_uang[0].id]])).map(rapi).sort((x, y) => String(x.waktu).localeCompare(String(y.waktu)));
    expect(lap.map((r) => [r.jenis, r.tanggal, r.tempat, r.jumlah, r.kategori_biaya, r.kategori_biaya_id])).toEqual([
      ["gaji", "2027-01-05", "kas", 400_000, "Gaji", null],
      ["gaji", "2027-01-06", "kas", -400_000, "Gaji", null],
      ["gaji", "2027-01-06", "kas", 390_000, "Gaji", null],
    ]);
    // the back office's expense list is about 'biaya' and 'kas_keluar_lain' only
    expect(await bacaView(k, "VBiaya", "v.jenis = 'gaji'")).toEqual([]);
  });

  it("[decision 382] the owner's screen showed 'Belum dibayar' (sudah_dibayar false) but the slip is paid: SLIP_GAJI_SUDAH_DIBAYAR {slip_id, mutasi_uang_id}; no mirror row; the admin still PERAN_TIDAK_BOLEH", async () => {
    await aturKas(500_000);
    const s = await slipBaru(81_000);
    // the owner opens "Batalkan slip": the screen reads the slip unpaid
    expect(await vSlip(s.id)).toMatchObject({ status: "belum_dibayar" });
    // another device pays it meanwhile
    const pay = (await aksiOk(k, PEMILIK, CV, "bayar_gaji", muatanBayar([s.id]), t())).data.mutasi_uang[0];
    expect(await saldoKas()).toBe(419_000);
    const a = await jejak();
    // the owner confirms with the status the dialog showed
    const j = await batal(PEMILIK, s.id, "Salah orang", CV, t6(), false);
    expect(j).toMatchObject({ ok: false, kode: "SLIP_GAJI_SUDAH_DIBAYAR" });
    expect(j.rincian).toEqual({ slip_id: s.id, mutasi_uang_id: pay.id });
    expect(await jejak()).toEqual(a);
    expect(await hitung("mutasi_uang", "membalik_mutasi_id = $1", [pay.id])).toBe(0);
    expect(await saldoKas()).toBe(419_000);
    expect(await status(s.id)).toBe("dibayar");
    // an admin whose screen showed it unpaid or paid: the role rule comes first
    for (const sudah of [false, true]) {
      expect(await batal(ADMIN, s.id, "Salah orang", CV, t6(), sudah)).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH",
        rincian: { slip_id: s.id, status: "dibayar", peran: "admin" } });
    }
    expect(await jejak()).toEqual(a);
    // read again (now 'Dibayar'), the owner's cancel gives the money back
    const ok = await batal(PEMILIK, s.id, "Salah orang", CV, t6(), true);
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
    expect(ok.data.mutasi_uang).toMatchObject({ jumlah: 81_000, membalik_mutasi_id: pay.id });
    expect(await saldoKas()).toBe(500_000);
  });

  it("[decision 382] the race on two connections: the owner's cancel (sudah_dibayar false) and a payment at once: never a payment cancelled unseen", async () => {
    await aturKas(500_000);
    const s = await slipBaru(82_000);
    const k2 = await db.bukaLagi();
    try {
      const [p, c]: Jawaban[] = await Promise.all([
        aksi(k, PEMILIK, CV, "bayar_gaji", muatanBayar([s.id]), t()),
        aksi(k2, PEMILIK, CV, "batalkan_slip_gaji", { versi: 1, slip_id: s.id, alasan: "Dobel", sudah_dibayar: false }, t6()),
      ]);
      expect([p.ok, c.ok].filter(Boolean), JSON.stringify([p, c])).toHaveLength(1);
      expect(await hitung("mutasi_uang", "slip_gaji_id = $1 AND membalik_mutasi_id IS NOT NULL", [s.id])).toBe(0);
      if (p.ok) {
        expect(c).toMatchObject({ kode: "SLIP_GAJI_SUDAH_DIBAYAR", rincian: { slip_id: s.id, mutasi_uang_id: p.data.mutasi_uang[0].id } });
        expect(await status(s.id)).toBe("dibayar");
        expect(await saldoKas()).toBe(418_000);
      } else {
        expect(p).toMatchObject({ kode: "SLIP_GAJI_SUDAH_DIBATALKAN", rincian: { slip_id: s.id } });
        expect(await status(s.id)).toBe("dibatalkan");
        expect(await saldoKas()).toBe(500_000);
      }
    } finally {
      await k2.end();
    }
  });

  it("a slip paid from the bank account comes back to the bank account", async () => {
    const s = await slipBaru(77_000);
    const pay = (await aksiOk(k, PEMILIK, CV, "bayar_gaji", muatanBayar([s.id], { tempat: "rekening" }), t())).data.mutasi_uang[0];
    const j = await batal(PEMILIK, s.id);
    expect(j.data.mutasi_uang).toMatchObject({ tempat: "rekening", jumlah: 77_000, membalik_mutasi_id: pay.id });
    expect((await pembayaran(s.id)).id).toBe(pay.id);
  });
});
