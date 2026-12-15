// [rev 3.47] The admin role through the emulator (decisions 328-331, spec 8.1): an admin member of the CV reads the
// class pembelian (DaftarSupplier) and the class pajak (PpnMasukan) only while the CV's admin_penuh is on, and never the
// till's reads (class jual: NotaById, RiwayatHariIni, SesiKasAktif) nor the reports (class laporan: Riwayat,
// LaporanPenjualan); the catalogue (operasional) it reads, for its purchase orders. SiapaSaya shows the role and the
// setting. posdb keeps its rows between runs: admin_penuh of the CV is put back off at the end.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CV, PEMILIK, TOKO2 } from "../../db/tests/isi-uji.ts";
import { type Perangkat, galat, klienPosdb, kueri, masuk, mutasi, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let pemilik: Perangkat;
let admin: Perangkat;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

const langsung = (p: Perangkat, aksi: string, muatan: unknown, toko = CV) =>
  mutasi<{ hasil: { jawaban: J } }>(p.dc, "AksiLangsung", { aksi, toko, kunci: randomUUID(), muatan }).then((d) => d.hasil.jawaban);
const setelAdmin = (nyala: boolean) => langsung(pemilik, "simpan_toko", { versi: 1, admin_penuh: nyala });
const RENTANG = (toko: string) => ({ toko, dari: "2026-11-01", sampai: "2099-12-31", batas: 50, lewati: 0 });

/** The reads of the purchase path (class pembelian, class pajak): open to the admin only while admin_penuh is on. */
const KANTOR: [string, (toko: string) => J, string][] = [
  ["DaftarSupplier", (toko) => ({ toko, cari: "", batas: 5, lewati: 0 }), "suppliers"],
  ["PpnMasukan", (toko) => RENTANG(toko), "vPpnMasukans"],
];
/** The till's reads (class jual) and the reports (class laporan): never the admin's. */
const BUKAN: [string, (toko: string) => J][] = [
  ["NotaById", (toko) => ({ toko, id: randomUUID() })],
  ["RiwayatHariIni", (toko) => ({ toko, batas: 10, lewati: 0 })],
  ["SesiKasAktif", (toko) => ({ toko })],
  ["Riwayat", (toko) => RENTANG(toko)],
  ["LaporanPenjualan", (toko) => RENTANG(toko)],
];

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, admin] = await Promise.all([masuk(PEMILIK), masuk(ADMIN)]);
  expect((await setelAdmin(false)).ok).toBe(true);
}, 60_000);
afterAll(async () => {
  if (pemilik) await setelAdmin(false).catch(() => undefined);
  await Promise.all([pemilik, admin].map((p) => p?.tutup()));
  await k?.end();
});

describe("the admin's reads on the CV", () => {
  it("SiapaSaya shows the admin membership of the CV and the store's adminPenuh", async () => {
    const d = await kueri<{ pengguna: J }>(admin.dc, "SiapaSaya");
    expect(d.pengguna.keanggotaanTokos_on_pengguna).toEqual([
      expect.objectContaining({ peran: "admin", toko: expect.objectContaining({ id: CV.replace(/-/g, ""), kode: "CV", adminPenuh: false }) }),
    ]);
  });

  it("admin_penuh off: DaftarSupplier and PpnMasukan are PERAN_TIDAK_BOLEH; the catalogue reads", async () => {
    for (const [nama, v] of KANTOR) expect((await galat(kueri(admin.dc, nama, v(CV)))).message, nama).toContain("PERAN_TIDAK_BOLEH");
    expect(Array.isArray((await kueri<J>(admin.dc, "KatalogKasir", { toko: CV, batas: 10, lewati: 0 })).vKatalogs)).toBe(true);
  });

  it("admin_penuh on: DaftarSupplier and PpnMasukan read; SiapaSaya shows it on", async () => {
    expect((await setelAdmin(true)).ok).toBe(true);
    for (const [nama, v, daftar] of KANTOR) expect(Array.isArray((await kueri<J>(admin.dc, nama, v(CV)))[daftar]), nama).toBe(true);
    const d = await kueri<{ pengguna: J }>(admin.dc, "SiapaSaya");
    expect(d.pengguna.keanggotaanTokos_on_pengguna[0].toko.adminPenuh).toBe(true);
  });

  it.each([true, false])("admin_penuh %s: the till's reads and the reports are PERAN_TIDAK_BOLEH; the owner's settings too", async (nyala) => {
    expect((await setelAdmin(nyala)).ok).toBe(true);
    for (const [nama, v] of BUKAN) expect((await galat(kueri(admin.dc, nama, v(CV)))).message, nama).toContain("PERAN_TIDAK_BOLEH");
    expect((await galat(kueri(admin.dc, "PengaturanToko", { toko: CV }))).message).toContain("PERAN_TIDAK_BOLEH");
    expect(Array.isArray((await kueri<J>(admin.dc, "KatalogKasir", { toko: CV, batas: 10, lewati: 0 })).vKatalogs)).toBe(true);
  });

  it("the owner still reads them all (the admin check does not close a read to the others)", async () => {
    for (const [nama, v] of [...BUKAN, ...KANTOR.map(([n, f]) => [n, f] as const)]) await expect(kueri(pemilik.dc, nama, v(CV)), nama).resolves.toBeTruthy();
  });

  it("an admin's till action through AksiLangsung is PERAN_TIDAK_BOLEH", async () => {
    const j = await langsung(admin, "buka_sesi_kas", { versi: 1, modal_awal: 100_000 });
    expect(j).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { peran: "admin", aksi: "buka_sesi_kas" } });
  });
});

describe("two stores never mix", () => {
  it("on TOKO2, where the admin is no member, every read is BUKAN_ANGGOTA, admin_penuh on the CV or not", async () => {
    expect((await setelAdmin(true)).ok).toBe(true);
    for (const [nama, v] of [...KANTOR.map(([n, f]) => [n, f] as const), ...BUKAN, ["KatalogKasir", (toko: string) => ({ toko, batas: 10, lewati: 0 })] as const]) {
      expect((await galat(kueri(admin.dc, nama, v(TOKO2)))).message, nama).toContain("BUKAN_ANGGOTA");
    }
    expect((await setelAdmin(false)).ok).toBe(true);
  });
});
