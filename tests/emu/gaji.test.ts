// [rev 3.51] The payroll through the emulator (decisions 372-381, spec 8.1 class penggajian, 8.2 DaftarKaryawan,
// SlipGajiPeriode and DetailSlipGaji, 4.10 "Penggajian"): who reads them (the owner on both stores; ANY admin member, with
// admin_penuh off; a kasir never; a stranger BUKAN_ANGGOTA; the CV's admin on TOKO2 BUKAN_ANGGOTA), and the admin's
// employee and slip through route A (AksiLangsung) read back by the three reads. posdb keeps its rows between runs: the
// employee carries a run tag, the slip is cancelled and the employee switched off at the end, and admin_penuh of the CV
// is left off. [rev 3.51] Part 2: the admin's payment of a slip from the bank account with the owner's approval (asked,
// listed in PersetujuanMenungguPemilik, decided as the PIN function does), read back as paid; the owner cancels it at
// the end (the money back to the bank account). Every name and figure is invented.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CV, KASIR, LUAR, PEMILIK, TOKO2 } from "../../db/tests/isi-uji.ts";
import { MUATAN, hitungSlipGaji, normalUuid } from "../../packages/kontrak/src/index.ts";
import { type Perangkat, galat, klienPosdb, kueri, masuk, mutasi, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let pemilik: Perangkat;
let admin: Perangkat;
let kasir: Perangkat;
let luar: Perangkat;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

const TAG = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
let PERIODE = "";
let KARYAWAN = "";
let SLIP = "";
let SLIP_BAYAR = "";

const langsung = (p: Perangkat, aksi: string, muatan: unknown, toko = CV) => {
  expect(MUATAN[aksi as keyof typeof MUATAN]?.safeParse(muatan).success, `zod ${aksi}`).toBe(true);
  return mutasi<{ hasil: { jawaban: J } }>(p.dc, "AksiLangsung", { aksi, toko, kunci: randomUUID(), muatan }).then((d) => d.hasil.jawaban);
};
/** SQL Connect answers a UUID as 32 hex digits: every such string in a read, dashed (kontrak normalUuid). */
const rapi = <T>(x: T): T => JSON.parse(JSON.stringify(x), (_k, v) => (typeof v === "string" && /^[0-9a-f]{32}$/i.test(v) ? normalUuid(v) : v));
const karyawan = async (p: Perangkat, toko: string): Promise<J[]> => rapi((await kueri<J>(p.dc, "DaftarKaryawan", { toko })).karyawans as J[]);
const periode = async (p: Perangkat, toko: string, per: string): Promise<J[]> =>
  rapi((await kueri<J>(p.dc, "SlipGajiPeriode", { toko, periode: per })).vSlipGajis as J[]);
const detail = async (p: Perangkat, toko: string, id: string): Promise<J[]> =>
  rapi((await kueri<J>(p.dc, "DetailSlipGaji", { toko, id })).vSlipGajis as J[]);
const setelAdmin = (nyala: boolean) => langsung(pemilik, "simpan_toko", { versi: 1, admin_penuh: nyala });
/** All three reads for one user on one store (each must answer, or each must be refused the same way). */
const ketiga = (p: Perangkat, toko: string): (() => Promise<unknown>)[] =>
  [() => karyawan(p, toko), () => periode(p, toko, PERIODE), () => detail(p, toko, randomUUID())];

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, admin, kasir, luar] = await Promise.all([masuk(PEMILIK), masuk(ADMIN), masuk(KASIR), masuk(LUAR)]);
  // the current month (WIB): always inside the allowed periods (from 2026-12 to next month)
  PERIODE = (await k.query("SELECT to_char(tanggal_wib(now()), 'YYYY-MM') AS p")).rows[0].p;
  expect((await setelAdmin(false)).ok).toBe(true);
}, 60_000);
afterAll(async () => {
  if (admin && SLIP) {
    await langsung(admin, "batalkan_slip_gaji", { versi: 1, slip_id: SLIP, alasan: "Uji emu selesai", sudah_dibayar: false }).catch(() => undefined);
  }
  if (pemilik && SLIP_BAYAR) {
    // paid or not, depending on where the test stopped (decision 382: sudah_dibayar must match)
    for (const sudah of [true, false]) {
      const j = await langsung(pemilik, "batalkan_slip_gaji", { versi: 1, slip_id: SLIP_BAYAR, alasan: "Uji emu selesai", sudah_dibayar: sudah })
        .catch(() => undefined);
      if (j?.ok) break;
    }
  }
  if (admin && KARYAWAN) await langsung(admin, "simpan_karyawan", { versi: 1, karyawan: { id: KARYAWAN, aktif: false } }).catch(() => undefined);
  await Promise.all([pemilik, admin, kasir, luar].map((p) => p?.tutup()));
  await k?.end();
});

describe("DaftarKaryawan, SlipGajiPeriode and DetailSlipGaji are class penggajian (8.1)", () => {
  it("the owner reads them on both stores", async () => {
    for (const toko of [CV, TOKO2]) {
      const [a, b, c] = await Promise.all(ketiga(pemilik, toko).map((f) => f()));
      expect(Array.isArray(a), toko).toBe(true);
      expect(Array.isArray(b), toko).toBe(true);
      expect(c, toko).toEqual([]);
    }
  });
  it("the admin reads them on the CV with admin_penuh off; never on TOKO2 (BUKAN_ANGGOTA)", async () => {
    for (const q of ketiga(admin, CV)) await q();
    for (const q of ketiga(admin, TOKO2)) expect((await galat(q())).message).toContain("BUKAN_ANGGOTA");
  });
  it("a kasir never (PERAN_TIDAK_BOLEH); a stranger BUKAN_ANGGOTA", async () => {
    for (const q of ketiga(kasir, CV)) expect((await galat(q())).message).toContain("PERAN_TIDAK_BOLEH");
    for (const q of ketiga(luar, CV)) expect((await galat(q())).message).toContain("BUKAN_ANGGOTA");
  });
});

describe("the admin's employee and slip through route A (AksiLangsung), admin_penuh off", () => {
  it("the admin adds an employee: in DaftarKaryawan", async () => {
    const j = await langsung(admin, "simpan_karyawan", { versi: 1, karyawan: { id: null, nama: `Emu Karyawan ${TAG}`, jabatan: "Gudang",
      tanggal_masuk: "2026-12-01", gaji_pokok: 2_000_000, uang_hadir_per_hari: 15_000 } });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    KARYAWAN = j.data.karyawan.id;
    const d = (await karyawan(admin, CV)).filter((x) => x.id === KARYAWAN);
    expect(d.map((x) => [x.nama, x.jabatan, x.tanggalMasuk, Number(x.gajiPokok), Number(x.uangHadirPerHari), x.aktif, x.diubahOleh]))
      .toEqual([[`Emu Karyawan ${TAG}`, "Gudang", "2026-12-01", 2_000_000, 15_000, true, ADMIN]]);
    // the CV's employee is not in TOKO2's list
    expect((await karyawan(pemilik, TOKO2)).filter((x) => x.id === KARYAWAN)).toEqual([]);
  });

  it("the admin makes a slip: 2,000,000 + 20 x 15,000 + 50,000 - 100,000 = 2,250,000; SlipGajiPeriode and DetailSlipGaji show it", async () => {
    const m = { versi: 1, karyawan_id: KARYAWAN, periode: PERIODE, hari_kerja: 22, hari_hadir: 20, gaji_pokok: 2_000_000,
      uang_hadir_per_hari: 15_000, insentif: 50_000, potongan: 100_000, potongan_catatan: "Kasbon", total_tampil: 2_250_000 };
    expect(hitungSlipGaji(m).total).toBe(2_250_000);
    const j = await langsung(admin, "simpan_slip_gaji", m);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    SLIP = j.data.slip_gaji.id;
    expect(j.data.slip_gaji.nomor).toMatch(new RegExp(`^CV-GJ-${PERIODE.slice(2, 4)}${PERIODE.slice(5, 7)}-\\d{3,}$`));
    const p = (await periode(pemilik, CV, PERIODE)).filter((x) => x.id === SLIP);
    expect(p.map((x) => [x.karyawanNama, x.status, Number(x.uangKehadiran), Number(x.total), x.dibuatOleh, x.tokoNamaNota]))
      .toEqual([[`Emu Karyawan ${TAG}`, "belum_dibayar", 300_000, 2_250_000, ADMIN, "CV UJI SENTOSA"]]);
    const d = await detail(admin, CV, SLIP);
    expect(d.map((x) => [x.nomor, x.periode, x.hariKerja, x.hariHadir, Number(x.insentif), Number(x.potongan), x.potonganCatatan, x.batalId]))
      .toEqual([[j.data.slip_gaji.nomor, PERIODE, 22, 20, 50_000, 100_000, "Kasbon", null]]);
    // the CV's slip named on TOKO2 by the owner: not there
    expect(await detail(pemilik, TOKO2, SLIP)).toEqual([]);
  });

  it("a kasir cannot make one (PERAN_TIDAK_BOLEH); the admin cancels it (posdb tidy-up): dibatalkan in DetailSlipGaji", async () => {
    expect(await langsung(kasir, "batalkan_slip_gaji", { versi: 1, slip_id: SLIP, alasan: "Coba", sudah_dibayar: false }))
      .toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    const j = await langsung(admin, "batalkan_slip_gaji", { versi: 1, slip_id: SLIP, alasan: "Uji emu selesai", sudah_dibayar: false });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    SLIP = "";
    const d = await detail(pemilik, CV, j.data.slip_gaji.id);
    expect(d.map((x) => [x.status, x.batalAlasan, x.batalOleh])).toEqual([["dibatalkan", "Uji emu selesai", ADMIN]]);
  });
});

describe("[rev 3.51] the admin pays a slip with the owner's approval (decisions 378-381), admin_penuh off", () => {
  it("refused without the approval; asked, listed for the owner, decided, paid from the bank account; read back as paid; the owner cancels it", async () => {
    const s = await langsung(admin, "simpan_slip_gaji", { versi: 1, karyawan_id: KARYAWAN, periode: PERIODE, hari_kerja: 22,
      hari_hadir: 22, gaji_pokok: 2_000_000, uang_hadir_per_hari: 15_000, total_tampil: 2_330_000 });
    expect(s.ok, JSON.stringify(s)).toBe(true);
    SLIP_BAYAR = s.data.slip_gaji.id;
    const m = { versi: 1, slip_ids: [SLIP_BAYAR], tempat: "rekening" };
    expect(await langsung(admin, "bayar_gaji", m)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID",
      rincian: { kolom: "persetujuan_id", jumlah: 2_330_000 } });
    const minta = await langsung(admin, "minta_persetujuan", { versi: 1, jenis_aksi: "gaji", alasan: `Gaji ${PERIODE} ${TAG}`,
      rincian: { slip_ids: m.slip_ids, tempat: m.tempat } });
    expect(minta.ok, JSON.stringify(minta)).toBe(true);
    const pid = minta.data.permintaan_persetujuan.id as string;
    const daftar = rapi((await kueri<J>(pemilik.dc, "PersetujuanMenungguPemilik", { toko: CV })).vPersetujuanMenunggus as J[]);
    expect(daftar.filter((x) => x.permintaanId === pid).map((x) => [x.jenisAksi, Number(x.nilaiBanding), x.dimintaOleh, x.rincian]))
      .toEqual([["gaji", 2_330_000, ADMIN, { slip_ids: [SLIP_BAYAR], tempat: "rekening" }]]);
    // putuskan_persetujuan is jalur S only (the PIN function): decided as the server does after the owner's PIN
    const pt = await k.query("SELECT jalankan_aksi_server('putuskan_persetujuan', $1, $2::uuid, $3::uuid, $4::jsonb) AS j",
      [PEMILIK, CV, randomUUID(), JSON.stringify({ versi: 1, permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir" })]);
    expect(pt.rows[0].j.ok, JSON.stringify(pt.rows[0].j)).toBe(true);
    const b = await langsung(admin, "bayar_gaji", { ...m, persetujuan_id: pid });
    expect(b.ok, JSON.stringify(b)).toBe(true);
    expect(b.data.mutasi_uang.map((u: J) => [u.jenis, u.tempat, Number(u.jumlah), u.persetujuan_id, u.slip_gaji_id]))
      .toEqual([["gaji", "rekening", -2_330_000, pid, SLIP_BAYAR]]);
    const hari = (await k.query("SELECT tanggal_wib(now())::text AS h")).rows[0].h;
    const p = (await periode(admin, CV, PERIODE)).filter((x) => x.id === SLIP_BAYAR);
    expect(p.map((x) => [x.status, x.bayarTempat, x.bayarTanggal, x.bayarOleh, x.bayarPersetujuanId]))
      .toEqual([["dibayar", "rekening", hari, ADMIN, pid]]);
    // only the owner cancels a paid slip; the money goes back to the bank account (posdb tidy-up)
    expect(await langsung(admin, "batalkan_slip_gaji", { versi: 1, slip_id: SLIP_BAYAR, alasan: "Coba", sudah_dibayar: true }))
      .toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { status: "dibayar" } });
    const c = await langsung(pemilik, "batalkan_slip_gaji", { versi: 1, slip_id: SLIP_BAYAR, alasan: "Uji emu selesai", sudah_dibayar: true });
    expect(c.ok, JSON.stringify(c)).toBe(true);
    expect([c.data.mutasi_uang.tempat, Number(c.data.mutasi_uang.jumlah)]).toEqual(["rekening", 2_330_000]);
    SLIP_BAYAR = "";
    const d = await detail(pemilik, CV, c.data.slip_gaji.id);
    expect(d.map((x) => [x.status, x.bayarTempat, x.batalOleh])).toEqual([["dibatalkan", "rekening", PEMILIK]]);
  });
});
