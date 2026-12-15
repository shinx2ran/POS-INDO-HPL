// [rev 3.51] The payroll, part 1 (decisions 372-377; spec 2.3.52-2.3.54, 4.10 "Penggajian", 8.3 VSlipGaji): the owner and
// ANY admin member of a store (admin_penuh is off in the fixtures: payroll is the one admin job that does not need it)
// keep the store's employees and make and cancel (unpaid) its pay slips; kasir, kasir_senior and konsultan never; a
// member acts per store and nothing of one store names the other's employee or slip. The database computes
// uang_kehadiran and the total, numbers the slips per store and period under the store lock, and holds one active slip
// per employee and period. Every name and figure here is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MUATAN, hitungSlipGaji } from "../../packages/kontrak/src/index.ts";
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
/** Increasing instants on 5 January 2027 from 11:00 WIB, one second apart. */
let detik = 0;
const t = (): OpsiAksi => ({ waktu: new Date(Date.parse("2027-01-05T04:00:00.000Z") + 1000 * detik++).toISOString() });

const muatanKaryawan = (lain: J = {}): J => ({ versi: 1, karyawan: { id: null, nama: "Budi Uji Gudang", jabatan: "Gudang",
  tanggal_masuk: "2026-12-01", gaji_pokok: 3_000_000, uang_hadir_per_hari: 25_000, ...lain } });
const simpanKar = (uid: string, m: J, toko = CV, o: OpsiAksi = t()) => aksi(k, uid, toko, "simpan_karyawan", m, o);
async function karyawanBaru(lain: J = {}, toko = CV, uid = PEMILIK): Promise<string> {
  return (await aksiOk(k, uid, toko, "simpan_karyawan", muatanKaryawan(lain), t())).data.karyawan.id;
}
/** A slip payload: 24 of 26 days at 25,000, insentif 150,000, lembur 75,000, kasbon 250,000, PPh 21 0: total 3,575,000. */
const muatanSlip = (karyawan: string, lain: J = {}): J => {
  const m: J = { versi: 1, karyawan_id: karyawan, periode: "2027-01", hari_kerja: 26, hari_hadir: 24, gaji_pokok: 3_000_000,
    uang_hadir_per_hari: 25_000, insentif: 150_000, tambahan: 75_000, tambahan_catatan: "Lembur Minggu", potongan: 250_000,
    potongan_catatan: "Kasbon 3 Jan", pph21: 0, catatan: null, ...lain };
  if (!("total_tampil" in lain)) m.total_tampil = hitungSlipGaji(m as never).total;
  return m;
};
const simpanSlip = (uid: string, m: J, toko = CV, o: OpsiAksi = t()) => aksi(k, uid, toko, "simpan_slip_gaji", m, o);
async function slipOk(uid: string, m: J, toko = CV, o: OpsiAksi = t()): Promise<J> {
  const j = await simpanSlip(uid, m, toko, o);
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return j.data.slip_gaji;
}
/** Every slip cancelled in this file is unpaid: sudah_dibayar false, the status the screen showed (decision 382). */
const batal = (uid: string, slip: string, alasan: unknown = "Salah hari hadir", toko = CV, o: OpsiAksi = t()) =>
  aksi(k, uid, toko, "batalkan_slip_gaji", { versi: 1, slip_id: slip, alasan, sudah_dibayar: false }, o);
const hitung = async (tabel: string, where = "true", p: unknown[] = []) =>
  Number((await k.query(`SELECT count(*) FROM ${tabel} WHERE ${where}`, p)).rows[0].count);
const jejak = async () => ({ kar: await hitung("karyawan"), slip: await hitung("slip_gaji"), batal: await hitung("slip_gaji_batal"),
  audit: await hitung("log_audit", "tabel IN ('karyawan', 'slip_gaji', 'slip_gaji_batal')") });
/** The money and day columns as numbers (pg gives bigint as text); dates as YYYY-MM-DD. */
const UANG = new Set(["gaji_pokok", "uang_hadir_per_hari", "uang_kehadiran", "insentif", "tambahan", "potongan", "pph21", "total",
  "hari_kerja", "hari_hadir"]);
const angka = (r: J): J => Object.fromEntries(Object.entries(r).map(([a, b]) => [a,
  UANG.has(a) && b != null ? Number(b) : b instanceof Date && a === "tanggal" ? new Date(b.getTime() - b.getTimezoneOffset() * 60_000).toISOString().slice(0, 10) : b]));
const vSlip = async (id: string): Promise<J> => angka((await bacaView(k, "VSlipGaji", "v.id = $1", [id]))[0]!);
/** zod agrees with the database on a refused payload. */
const zodTolak = (aksiNama: "simpan_karyawan" | "simpan_slip_gaji" | "batalkan_slip_gaji", m: J) =>
  expect(MUATAN[aksiNama]!.safeParse(m).success, JSON.stringify(m)).toBe(false);
const zodTerima = (aksiNama: "simpan_karyawan" | "simpan_slip_gaji" | "batalkan_slip_gaji", m: J) =>
  expect(MUATAN[aksiNama]!.safeParse(m).success, JSON.stringify(m)).toBe(true);

let KAR = "";     // CV "Budi Uji Gudang", active
let KAR_T2 = "";  // TOKO2 "Sari Uji Kasir"

beforeAll(async () => {
  db = await isiUji("gaji");
  k = db.klien;
  const o = { waktu: "2026-11-20T03:00:00.000Z" };
  await aksiOk(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: ADMIN2, nama: "Admin Uji Dua" }, o);
  await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: ADMIN2, peran: "admin" }, o);
  await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, npwp: "0123456789012345" }, o);
  await aksiOk(k, PEMILIK, TOKO2, "simpan_toko", { versi: 1, npwp: "0987654321098765", alamat: "Jl. Uji Dua 2" }, o);
  const r = await k.query("SELECT kode, admin_penuh FROM toko ORDER BY kode");
  expect(r.rows).toEqual([{ kode: "CV", admin_penuh: false }, { kode: "TOKO2", admin_penuh: false }]);
  KAR = await karyawanBaru();
  KAR_T2 = await karyawanBaru({ nama: "Sari Uji Kasir", jabatan: null, gaji_pokok: 2_400_000, uang_hadir_per_hari: 20_000 }, TOKO2, ADMIN2);
}, 120_000);
afterAll(async () => {
  await db?.tutup();
});

describe("simpan_karyawan", () => {
  it("the owner and the admin (admin_penuh off) create; the answer is the row; one audit row each", async () => {
    const a = await simpanKar(ADMIN, muatanKaryawan({ nama: "  Andi Uji  ", catatan: "Shift pagi" }));
    expect(a.ok, JSON.stringify(a)).toBe(true);
    expect(a.data.karyawan).toMatchObject({ toko_id: CV, nama: "Andi Uji", jabatan: "Gudang", tanggal_masuk: "2026-12-01",
      gaji_pokok: 3_000_000, uang_hadir_per_hari: 25_000, aktif: true, catatan: "Shift pagi", dibuat_oleh: ADMIN, diubah_oleh: ADMIN });
    const au = await k.query("SELECT uid, aksi, sebelum, sesudah ->> 'nama' AS nama FROM log_audit WHERE tabel = 'karyawan' AND rekaman_id = $1",
      [a.data.karyawan.id]);
    expect(au.rows).toEqual([{ uid: ADMIN, aksi: "simpan_karyawan", sebelum: null, nama: "Andi Uji" }]);
    const b = await simpanKar(PEMILIK, muatanKaryawan({ nama: "Citra Uji", jabatan: undefined, aktif: false }));
    expect(b.data.karyawan).toMatchObject({ nama: "Citra Uji", jabatan: null, aktif: false, dibuat_oleh: PEMILIK });
  });

  it("an edit changes what is sent, keeps what is left out, clears jabatan and catatan sent as null; the store never changes", async () => {
    const id = await karyawanBaru({ nama: "Dodi Uji", catatan: "Lama" });
    const j = await simpanKar(ADMIN, { versi: 1, karyawan: { id, gaji_pokok: 3_200_000, jabatan: null, catatan: null } });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.karyawan).toMatchObject({ id, toko_id: CV, nama: "Dodi Uji", jabatan: null, catatan: null, gaji_pokok: 3_200_000,
      uang_hadir_per_hari: 25_000, tanggal_masuk: "2026-12-01", aktif: true, dibuat_oleh: PEMILIK, diubah_oleh: ADMIN });
    const au = await k.query(`SELECT sebelum ->> 'gaji_pokok' AS a, sesudah ->> 'gaji_pokok' AS b FROM log_audit
      WHERE tabel = 'karyawan' AND rekaman_id = $1 AND sebelum IS NOT NULL`, [id]);
    expect(au.rows).toEqual([{ a: "3000000", b: "3200000" }]);
    // a key left out keeps; aktif false switches off
    const m = await simpanKar(PEMILIK, { versi: 1, karyawan: { id, aktif: false } });
    expect(m.data.karyawan).toMatchObject({ nama: "Dodi Uji", gaji_pokok: 3_200_000, aktif: false });
  });

  it("kasir, senior and konsultan PERAN_TIDAK_BOLEH; a stranger and the CV admin on TOKO2 BUKAN_ANGGOTA; TOKO2's admin on the CV too", async () => {
    const a = await jejak();
    for (const uid of [KASIR, SENIOR, KONSULTAN]) {
      expect(await simpanKar(uid, muatanKaryawan()), uid).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH",
        rincian: { aksi: "simpan_karyawan" } });
    }
    expect(await simpanKar(LUAR, muatanKaryawan())).toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA" });
    expect(await simpanKar(ADMIN, muatanKaryawan(), TOKO2)).toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA" });
    expect(await simpanKar(ADMIN2, muatanKaryawan(), CV)).toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA" });
    expect(await jejak()).toEqual(a);
  });

  it("another store's employee, or an unknown id: KARYAWAN_TIDAK_DITEMUKAN {karyawan_id}, nothing written", async () => {
    const a = await jejak();
    expect(await simpanKar(PEMILIK, { versi: 1, karyawan: { id: KAR_T2, nama: "Pindah" } }, CV))
      .toMatchObject({ ok: false, kode: "KARYAWAN_TIDAK_DITEMUKAN", rincian: { karyawan_id: KAR_T2 } });
    expect(await simpanKar(ADMIN2, { versi: 1, karyawan: { id: KAR, nama: "Pindah" } }, TOKO2))
      .toMatchObject({ ok: false, kode: "KARYAWAN_TIDAK_DITEMUKAN", rincian: { karyawan_id: KAR } });
    expect(await simpanKar(PEMILIK, { versi: 1, karyawan: { id: "00000000-0000-4000-8000-00000000dead", nama: "X" } }))
      .toMatchObject({ ok: false, kode: "KARYAWAN_TIDAK_DITEMUKAN" });
    expect(await jejak()).toEqual(a);
  });

  it.each([
    ["karyawan.nama", { nama: null }], ["karyawan.nama", { nama: "   " }], ["karyawan.nama", { nama: "N".repeat(101) }],
    ["karyawan.jabatan", { jabatan: "J".repeat(61) }], ["karyawan.tanggal_masuk", { tanggal_masuk: "2027-02-30" }],
    ["karyawan.tanggal_masuk", { tanggal_masuk: null }], ["karyawan.gaji_pokok", { gaji_pokok: -1 }],
    ["karyawan.gaji_pokok", { gaji_pokok: 1.5 }], ["karyawan.uang_hadir_per_hari", { uang_hadir_per_hari: "25000" }],
    ["karyawan.uang_hadir_per_hari", { uang_hadir_per_hari: null }], ["karyawan.aktif", { aktif: "ya" }],
    ["karyawan.catatan", { catatan: "C".repeat(201) }],
  ] as [string, J][])("create refused MUATAN_TIDAK_VALID {kolom: %s}; zod refuses it too", async (kolom, lain) => {
    const m = muatanKaryawan(lain);
    const a = await jejak();
    expect(await simpanKar(PEMILIK, m)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom } });
    expect(await jejak()).toEqual(a);
    if (kolom !== "karyawan.tanggal_masuk" || lain.tanggal_masuk === null) zodTolak("simpan_karyawan", m);
  });
});

describe("simpan_slip_gaji: the amounts", () => {
  it("24 of 26 days x 25,000 = 600,000; total 3,000,000 + 600,000 + 150,000 + 75,000 - 250,000 - 0 = 3,575,000 (by hand)", async () => {
    const m = muatanSlip(KAR);
    expect(m.total_tampil).toBe(3_575_000);
    zodTerima("simpan_slip_gaji", m);
    const s = await slipOk(ADMIN, m);
    expect(s).toMatchObject({ toko_id: CV, karyawan_id: KAR, nomor: "CV-GJ-2701-001", periode: "2027-01", hari_kerja: 26, hari_hadir: 24,
      gaji_pokok: 3_000_000, uang_hadir_per_hari: 25_000, uang_kehadiran: 600_000, insentif: 150_000, tambahan: 75_000,
      tambahan_catatan: "Lembur Minggu", potongan: 250_000, potongan_catatan: "Kasbon 3 Jan", pph21: 0, total: 3_575_000,
      status: "belum_dibayar", dibuat_oleh: ADMIN });
    const au = await k.query("SELECT sesudah FROM log_audit WHERE tabel = 'slip_gaji' AND rekaman_id = $1", [s.id]);
    expect(au.rows.map((x) => angka(x.sesudah))).toEqual([expect.objectContaining({ nomor: "CV-GJ-2701-001", total: 3_575_000,
      uang_kehadiran: 600_000, nama: "Budi Uji Gudang" })]);
    expect(await vSlip(s.id)).toMatchObject({ status: "belum_dibayar", karyawan_nama: "Budi Uji Gudang", karyawan_jabatan: "Gudang",
      total: 3_575_000, tanggal: "2027-01-05", dibuat_oleh_nama: "Admin Uji", batal_id: null, toko_nama_nota: "CV UJI SENTOSA",
      toko_alamat: "Jl. Uji Raya 1", toko_telepon: "0210000000", toko_npwp: "0123456789012345" });
  });

  it("a part month with PPh 21 and no extras (the optional amounts left out are 0): 1,500,000 + 10 x 25,000 - 37,500 = 1,712,500", async () => {
    const id = await karyawanBaru({ nama: "Eko Uji Baru" });
    const m = { versi: 1, karyawan_id: id, periode: "2027-01", hari_kerja: 12, hari_hadir: 10, gaji_pokok: 1_500_000,
      uang_hadir_per_hari: 25_000, pph21: 37_500, total_tampil: 1_712_500 };
    zodTerima("simpan_slip_gaji", m);
    expect(await slipOk(PEMILIK, m)).toMatchObject({ uang_kehadiran: 250_000, insentif: 0, tambahan: 0, tambahan_catatan: null,
      potongan: 0, potongan_catatan: null, pph21: 37_500, total: 1_712_500 });
  });

  it("a total of exactly 0 is accepted; below 0 MUATAN_TIDAK_VALID {kolom: 'total', total}; a wrong total_tampil TOTAL_BEDA", async () => {
    const id = await karyawanBaru({ nama: "Fajar Uji Nol" });
    const nol = muatanSlip(id, { hari_kerja: 0, hari_hadir: 0, gaji_pokok: 100_000, insentif: 0, tambahan: 0, tambahan_catatan: null,
      potongan: 100_000, potongan_catatan: "Kasbon lunas" });
    expect(nol.total_tampil).toBe(0);
    expect(await slipOk(ADMIN, nol)).toMatchObject({ total: 0, uang_kehadiran: 0 });
    const a = await jejak();
    const minus = muatanSlip(KAR_T2, { periode: "2027-02", potongan: 9_000_000, potongan_catatan: "Kasbon besar", total_tampil: 0 });
    expect(await simpanSlip(ADMIN2, minus, TOKO2)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID",
      rincian: { kolom: "total", total: 3_000_000 + 600_000 + 150_000 + 75_000 - 9_000_000 } });
    zodTolak("simpan_slip_gaji", minus);
    const beda = muatanSlip(KAR_T2, { periode: "2027-02", total_tampil: 3_575_001 });
    expect(await simpanSlip(ADMIN2, beda, TOKO2)).toMatchObject({ ok: false, kode: "TOTAL_BEDA",
      rincian: { total: 3_575_000, total_tampil: 3_575_001 } });
    zodTolak("simpan_slip_gaji", beda);
    expect(await jejak()).toEqual(a);
  });

  it.each([
    ["MUATAN_TIDAK_VALID", { kolom: "periode" }, { periode: "2026-11" }],
    ["MUATAN_TIDAK_VALID", { kolom: "periode" }, { periode: "2027-03" }],
    ["MUATAN_TIDAK_VALID", { kolom: "periode" }, { periode: "2027-1" }],
    ["MUATAN_TIDAK_VALID", { kolom: "periode" }, { periode: "2027-13" }],
    ["MUATAN_TIDAK_VALID", { kolom: "periode" }, { periode: null }],
    ["MUATAN_TIDAK_VALID", { kolom: "hari_kerja" }, { hari_kerja: 32 }],
    ["MUATAN_TIDAK_VALID", { kolom: "hari_hadir" }, { hari_hadir: 27 }],
    ["MUATAN_TIDAK_VALID", { kolom: "hari_hadir" }, { hari_hadir: -1 }],
    ["MUATAN_TIDAK_VALID", { kolom: "gaji_pokok" }, { gaji_pokok: null }],
    ["MUATAN_TIDAK_VALID", { kolom: "uang_hadir_per_hari" }, { uang_hadir_per_hari: -5 }],
    ["MUATAN_TIDAK_VALID", { kolom: "insentif" }, { insentif: 10.5 }],
    ["MUATAN_TIDAK_VALID", { kolom: "pph21" }, { pph21: "0" }],
    ["MUATAN_TIDAK_VALID", { kolom: "total_tampil" }, { total_tampil: null }],
    ["MUATAN_TIDAK_VALID", { kolom: "karyawan_id" }, { karyawan_id: "bukan-id" }],
    ["MUATAN_TIDAK_VALID", { kolom: "catatan" }, { catatan: "C".repeat(201) }],
    ["ALASAN_WAJIB", { kolom: "tambahan_catatan" }, { tambahan_catatan: "  " }],
    ["ALASAN_WAJIB", { kolom: "potongan_catatan" }, { potongan_catatan: null }],
  ] as [string, J, J][])("%s %j for %j (made on 5 Jan 2027: from 2026-12 to 2027-02); zod refuses it too", async (kode, rincian, lain) => {
    const m = muatanSlip(KAR_T2, { periode: "2027-02", ...lain });
    const a = await jejak();
    expect(await simpanSlip(ADMIN2, m, TOKO2)).toMatchObject({ ok: false, kode, rincian });
    expect(await jejak()).toEqual(a);
    // the bounds hang on the database's date: zod checks the form only
    if (!["2026-11", "2027-03"].includes(String(lain.periode))) zodTolak("simpan_slip_gaji", m);
  });

  it("the first and the last period allowed on 5 Jan 2027: 2026-12 and 2027-02", async () => {
    const id = await karyawanBaru({ nama: "Gita Uji Batas" });
    expect((await slipOk(PEMILIK, muatanSlip(id, { periode: "2026-12" }))).nomor).toBe("CV-GJ-2612-001");
    expect((await slipOk(PEMILIK, muatanSlip(id, { periode: "2027-02" }))).nomor).toBe("CV-GJ-2702-001");
  });
});

describe("simpan_slip_gaji: the employee, one active slip, numbering", () => {
  it("an employee switched off: KARYAWAN_TIDAK_AKTIF; another store's or an unknown one: KARYAWAN_TIDAK_DITEMUKAN; nothing written", async () => {
    const mati = await karyawanBaru({ nama: "Hadi Uji Keluar", aktif: false });
    const a = await jejak();
    expect(await simpanSlip(PEMILIK, muatanSlip(mati))).toMatchObject({ ok: false, kode: "KARYAWAN_TIDAK_AKTIF", rincian: { karyawan_id: mati } });
    expect(await simpanSlip(PEMILIK, muatanSlip(KAR_T2), CV)).toMatchObject({ ok: false, kode: "KARYAWAN_TIDAK_DITEMUKAN",
      rincian: { karyawan_id: KAR_T2 } });
    expect(await simpanSlip(ADMIN2, muatanSlip(KAR), TOKO2)).toMatchObject({ ok: false, kode: "KARYAWAN_TIDAK_DITEMUKAN",
      rincian: { karyawan_id: KAR } });
    expect(await jejak()).toEqual(a);
  });

  it("a second slip of an employee and period: SLIP_GAJI_SUDAH_ADA {slip_id, nomor}; cancelled, a new one is made with the next number", async () => {
    const id = await karyawanBaru({ nama: "Indra Uji Ulang" });
    const p = await slipOk(ADMIN, muatanSlip(id, { periode: "2026-12" }));
    const a = await jejak();
    expect(await simpanSlip(PEMILIK, muatanSlip(id, { periode: "2026-12", hari_hadir: 25 }))).toMatchObject({ ok: false,
      kode: "SLIP_GAJI_SUDAH_ADA", rincian: { slip_id: p.id, nomor: p.nomor } });
    expect(await jejak()).toEqual(a);
    const b = await batal(ADMIN, p.id);
    expect(b, JSON.stringify(b)).toMatchObject({ ok: true, data: { slip_gaji: { id: p.id, status: "dibatalkan" } } });
    const q = await slipOk(ADMIN, muatanSlip(id, { periode: "2026-12", hari_hadir: 25 }));
    const n = Number(p.nomor.slice(-3));
    expect(q).toMatchObject({ uang_kehadiran: 625_000, total: 3_600_000, nomor: `CV-GJ-2612-${String(n + 1).padStart(3, "0")}` });
    // the next new slip is the employee's again: SLIP_GAJI_SUDAH_ADA names the new one
    expect(await simpanSlip(ADMIN, muatanSlip(id, { periode: "2026-12" }))).toMatchObject({ ok: false, kode: "SLIP_GAJI_SUDAH_ADA",
      rincian: { slip_id: q.id } });
    expect(await vSlip(p.id)).toMatchObject({ status: "dibatalkan", batal_id: b.data.slip_gaji_batal_id, batal_alasan: "Salah hari hadir",
      batal_oleh: ADMIN, batal_oleh_nama: "Admin Uji" });
    expect(await vSlip(q.id)).toMatchObject({ status: "belum_dibayar", batal_id: null });
  });

  it("numbers per store and period: the CV's and TOKO2's count apart (prefixes CV and TD)", async () => {
    const t2 = await slipOk(ADMIN2, muatanSlip(KAR_T2, { periode: "2027-01" }), TOKO2);
    expect(t2).toMatchObject({ toko_id: TOKO2, nomor: "TD-GJ-2701-001" });
    const id = await karyawanBaru({ nama: "Joko Uji Nomor" });
    const cv = await slipOk(PEMILIK, muatanSlip(id, { periode: "2027-01" }));
    const ada = await hitung("slip_gaji", "toko_id = $1 AND periode = '2027-01'", [CV]);
    expect(cv.nomor).toBe(`CV-GJ-2701-${String(ada).padStart(3, "0")}`);
    // TOKO2 is not PKP: no NPWP on its slip
    expect(await vSlip(t2.id)).toMatchObject({ toko_nama_nota: "TOKO UJI DUA", toko_alamat: "Jl. Uji Dua 2", toko_npwp: null,
      karyawan_nama: "Sari Uji Kasir", dibuat_oleh_nama: "Admin Uji Dua" });
  });

  it.each([0, 1, 2])("round %i: three slips at once (owner, admin, owner on three connections, three employees) get three numbers", async (n) => {
    const ids = [await karyawanBaru({ nama: `Kurnia Uji ${n}a` }), await karyawanBaru({ nama: `Kurnia Uji ${n}b` }),
      await karyawanBaru({ nama: `Kurnia Uji ${n}c` })];
    const waktu = `2027-01-1${n}T03:00:00.000Z`;
    const sebelum = await hitung("slip_gaji", "toko_id = $1 AND periode = '2026-12'", [CV]);
    const k2 = await db.bukaLagi();
    const k3 = await db.bukaLagi();
    try {
      const js: Jawaban[] = await Promise.all([
        aksi(k, PEMILIK, CV, "simpan_slip_gaji", muatanSlip(ids[0]!, { periode: "2026-12" }), { waktu }),
        aksi(k2, ADMIN, CV, "simpan_slip_gaji", muatanSlip(ids[1]!, { periode: "2026-12" }), { waktu }),
        aksi(k3, PEMILIK, CV, "simpan_slip_gaji", muatanSlip(ids[2]!, { periode: "2026-12" }), { waktu }),
      ]);
      expect(js.every((j) => j.ok), JSON.stringify(js)).toBe(true);
      expect(js.map((j) => j.data.slip_gaji.nomor as string).sort())
        .toEqual([1, 2, 3].map((i) => `CV-GJ-2612-${String(sebelum + i).padStart(3, "0")}`));
    } finally {
      await k2.end();
      await k3.end();
    }
  });

  it("two slips of ONE employee and period at once on two connections: exactly one is saved, the other SLIP_GAJI_SUDAH_ADA", async () => {
    const id = await karyawanBaru({ nama: "Lina Uji Balapan" });
    const k2 = await db.bukaLagi();
    try {
      const waktu = "2027-01-20T03:00:00.000Z";
      const js = await Promise.all([aksi(k, PEMILIK, CV, "simpan_slip_gaji", muatanSlip(id), { waktu }),
        aksi(k2, ADMIN, CV, "simpan_slip_gaji", muatanSlip(id), { waktu })]);
      expect(js.map((j) => j.ok).sort()).toEqual([false, true]);
      expect(js.find((j) => !j.ok)).toMatchObject({ kode: "SLIP_GAJI_SUDAH_ADA" });
      expect(await hitung("slip_gaji", "karyawan_id = $1", [id])).toBe(1);
    } finally {
      await k2.end();
    }
  });

  it("kasir, senior and konsultan PERAN_TIDAK_BOLEH; a stranger BUKAN_ANGGOTA; nothing written", async () => {
    const a = await jejak();
    for (const uid of [KASIR, SENIOR, KONSULTAN]) {
      expect(await simpanSlip(uid, muatanSlip(KAR, { periode: "2027-02" })), uid).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH",
        rincian: { aksi: "simpan_slip_gaji" } });
    }
    expect(await simpanSlip(LUAR, muatanSlip(KAR, { periode: "2027-02" }))).toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA" });
    expect(await jejak()).toEqual(a);
  });
});

describe("batalkan_slip_gaji (unpaid)", () => {
  it("the owner and the admin cancel; a second cancel SLIP_GAJI_SUDAH_DIBATALKAN {slip_id, batal_id}; one audit row", async () => {
    const id = await karyawanBaru({ nama: "Mira Uji Batal" });
    const p = await slipOk(PEMILIK, muatanSlip(id));
    const j = await batal(PEMILIK, p.id, "  Hari hadir salah  ");
    expect(j, JSON.stringify(j)).toMatchObject({ ok: true, data: { slip_gaji: { id: p.id, status: "dibatalkan", total: 3_575_000 } } });
    zodTerima("batalkan_slip_gaji", { versi: 1, slip_id: p.id, alasan: "  Hari hadir salah  ", sudah_dibayar: false });
    const r = await k.query("SELECT alasan, dibuat_oleh, toko_id FROM slip_gaji_batal WHERE slip_gaji_id = $1", [p.id]);
    expect(r.rows).toEqual([{ alasan: "Hari hadir salah", dibuat_oleh: PEMILIK, toko_id: CV }]);
    const au = await k.query("SELECT sebelum, sesudah FROM log_audit WHERE tabel = 'slip_gaji_batal' AND rekaman_id = $1",
      [j.data.slip_gaji_batal_id]);
    expect(au.rows).toEqual([{ sebelum: { status: "belum_dibayar" }, sesudah: expect.objectContaining({ slip_gaji_id: p.id,
      nomor: p.nomor, status: "dibatalkan", alasan: "Hari hadir salah" }) }]);
    const a = await jejak();
    expect(await batal(ADMIN, p.id)).toMatchObject({ ok: false, kode: "SLIP_GAJI_SUDAH_DIBATALKAN",
      rincian: { slip_id: p.id, batal_id: j.data.slip_gaji_batal_id } });
    expect(await jejak()).toEqual(a);
  });

  it("refusals: ALASAN_WAJIB; another store's or an unknown slip SLIP_GAJI_TIDAK_DITEMUKAN; kasir, senior, konsultan PERAN_TIDAK_BOLEH", async () => {
    const id = await karyawanBaru({ nama: "Nina Uji Tolak" });
    const p = await slipOk(ADMIN, muatanSlip(id));
    const t2 = (await k.query("SELECT id FROM slip_gaji WHERE toko_id = $1 LIMIT 1", [TOKO2])).rows[0].id as string;
    const a = await jejak();
    expect(await batal(ADMIN, p.id, "   ")).toMatchObject({ ok: false, kode: "ALASAN_WAJIB", rincian: { kolom: "alasan" } });
    zodTolak("batalkan_slip_gaji", { versi: 1, slip_id: p.id, alasan: "   ", sudah_dibayar: false });
    expect(await batal(ADMIN, p.id, null)).toMatchObject({ ok: false, kode: "ALASAN_WAJIB", rincian: { kolom: "alasan" } });
    expect(await batal(PEMILIK, t2, "Salah toko", CV)).toMatchObject({ ok: false, kode: "SLIP_GAJI_TIDAK_DITEMUKAN", rincian: { slip_id: t2 } });
    expect(await batal(ADMIN2, p.id, "Salah toko", TOKO2)).toMatchObject({ ok: false, kode: "SLIP_GAJI_TIDAK_DITEMUKAN", rincian: { slip_id: p.id } });
    expect(await batal(ADMIN, "00000000-0000-4000-8000-00000000beef")).toMatchObject({ ok: false, kode: "SLIP_GAJI_TIDAK_DITEMUKAN" });
    for (const uid of [KASIR, SENIOR, KONSULTAN]) {
      expect(await batal(uid, p.id), uid).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { aksi: "batalkan_slip_gaji" } });
    }
    expect(await batal(ADMIN, p.id, "Salah toko", TOKO2)).toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA" });
    expect(await jejak()).toEqual(a);
    expect(await vSlip(p.id)).toMatchObject({ status: "belum_dibayar" });
  });

  it("[decision 382] sudah_dibayar is required and must match: missing or not a boolean MUATAN_TIDAK_VALID {kolom: 'sudah_dibayar'}; true on an unpaid slip MUATAN_TIDAK_VALID {kolom, slip_id}; zod agrees", async () => {
    const id = await karyawanBaru({ nama: "Rina Uji Status" });
    const p = await slipOk(ADMIN, muatanSlip(id));
    const a = await jejak();
    for (const [uid, m] of [[ADMIN, { versi: 1, slip_id: p.id, alasan: "Salah" }], [PEMILIK, { versi: 1, slip_id: p.id, alasan: "Salah", sudah_dibayar: null }],
      [ADMIN, { versi: 1, slip_id: p.id, alasan: "Salah", sudah_dibayar: "false" }], [PEMILIK, { versi: 1, slip_id: p.id, alasan: "Salah", sudah_dibayar: 0 }]] as const) {
      const j = await aksi(k, uid, CV, "batalkan_slip_gaji", m, t());
      expect(j, JSON.stringify(m)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID" });
      expect(j.rincian, JSON.stringify(m)).toEqual({ kolom: "sudah_dibayar" });
      zodTolak("batalkan_slip_gaji", m);
    }
    for (const uid of [PEMILIK, ADMIN]) {
      expect(await aksi(k, uid, CV, "batalkan_slip_gaji", { versi: 1, slip_id: p.id, alasan: "Salah", sudah_dibayar: true }, t()))
        .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "sudah_dibayar", slip_id: p.id } });
    }
    zodTerima("batalkan_slip_gaji", { versi: 1, slip_id: p.id, alasan: "Salah", sudah_dibayar: true });
    expect(await jejak()).toEqual(a);
    expect(await vSlip(p.id)).toMatchObject({ status: "belum_dibayar" });
  });
});

describe("replay (the envelope) and the role check", () => {
  it("the three actions again under the same key answer the same, ulangan true, write nothing; another payload KUNCI_SUDAH_DIPAKAI", async () => {
    const o1 = { ...t(), kunci: kunciBaru() };
    const kar = muatanKaryawan({ nama: "Oki Uji Ulang" });
    const a = await simpanKar(ADMIN, kar, CV, o1);
    expect(a.ok, JSON.stringify(a)).toBe(true);
    const n0 = await jejak();
    expect(await simpanKar(ADMIN, kar, CV, o1)).toEqual({ ...a, ulangan: true });
    expect(await jejak()).toEqual(n0);
    expect((await simpanKar(ADMIN, muatanKaryawan({ nama: "Lain" }), CV, o1)).kode).toBe("KUNCI_SUDAH_DIPAKAI");
    const o2 = { ...t(), kunci: kunciBaru() };
    const m = muatanSlip(a.data.karyawan.id);
    const s = await simpanSlip(ADMIN, m, CV, o2);
    expect(s.ok, JSON.stringify(s)).toBe(true);
    const n1 = await jejak();
    expect(await simpanSlip(ADMIN, m, CV, o2)).toEqual({ ...s, ulangan: true });
    expect(await jejak()).toEqual(n1);
    const o3 = { ...t(), kunci: kunciBaru() };
    const b = await batal(ADMIN, s.data.slip_gaji.id, "Ulang", CV, o3);
    expect(b.ok, JSON.stringify(b)).toBe(true);
    const n2 = await jejak();
    expect(await batal(ADMIN, s.data.slip_gaji.id, "Ulang", CV, o3)).toEqual({ ...b, ulangan: true });
    expect(await jejak()).toEqual(n2);
  });

  it("an admin with admin_penuh on does payroll the same; the payroll caller check names pemilik and admin only", async () => {
    await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, admin_penuh: true }, t());
    try {
      expect((await simpanKar(ADMIN, muatanKaryawan({ nama: "Putri Uji Penuh" }))).ok).toBe(true);
    } finally {
      await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, admin_penuh: false }, t());
    }
    const r = await k.query("SELECT prosrc FROM pg_proc WHERE proname = '_cek_pemanggil_gaji'");
    expect(r.rows[0].prosrc).toContain("NOT IN ('pemilik', 'admin')");
    expect(r.rows[0].prosrc).not.toContain("admin_penuh");
  });
});
