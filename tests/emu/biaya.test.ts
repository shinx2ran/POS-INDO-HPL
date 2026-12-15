// [rev 3.49] The office expenses through the emulator (decisions 343-347, spec 8.1 class admin, 8.2 BiayaKantor and
// KategoriBiayaToko, 4.10 catat_biaya, batalkan_biaya, simpan_kategori_biaya, tandai_kategori_biaya): who reads the two
// reads (the owner; the admin only while admin_penuh is on and only in its own store; never a kasir or the consultant;
// a stranger BUKAN_ANGGOTA), and the admin's expense through route A (AksiLangsung) read back. posdb keeps its rows
// between runs: the expense here is cancelled by the owner and the money moved back to rekening, the run's category is
// switched off at the end, and admin_penuh of the CV is put back off.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CV, KASIR, KONSULTAN, LUAR, PEMILIK, TOKO2 } from "../../db/tests/isi-uji.ts";
import { MUATAN, normalUuid } from "../../packages/kontrak/src/index.ts";
import { type Perangkat, galat, klienPosdb, kueri, masuk, mutasi, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let pemilik: Perangkat;
let admin: Perangkat;
let kasir: Perangkat;
let konsultan: Perangkat;
let luar: Perangkat;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

const TAG = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
let HARI = "";
let KAT = "";

const langsung = (p: Perangkat, aksi: string, muatan: unknown, toko = CV) => {
  expect(MUATAN[aksi as keyof typeof MUATAN]?.safeParse(muatan).success, `zod ${aksi}`).toBe(true);
  return mutasi<{ hasil: { jawaban: J } }>(p.dc, "AksiLangsung", { aksi, toko, kunci: randomUUID(), muatan }).then((d) => d.hasil.jawaban);
};
/** SQL Connect answers a UUID as 32 hex digits: every such string in a read, dashed (kontrak normalUuid). */
const rapi = <T>(x: T): T => JSON.parse(JSON.stringify(x), (_k, v) => (typeof v === "string" && /^[0-9a-f]{32}$/i.test(v) ? normalUuid(v) : v));
const daftar = async (p: Perangkat, toko = CV): Promise<J[]> =>
  rapi((await kueri<J>(p.dc, "BiayaKantor", { toko, dari: HARI, sampai: HARI, batas: 200, lewati: 0 })).vBiayas as J[]);
const kategori = async (p: Perangkat, toko = CV): Promise<J[]> => rapi((await kueri<J>(p.dc, "KategoriBiayaToko", { toko })).kategoriBiayas as J[]);
const setelAdmin = (nyala: boolean) => langsung(pemilik, "simpan_toko", { versi: 1, admin_penuh: nyala });
const saldoDb = async () => Number((await k.query("SELECT _saldo_kas($1::uuid) AS s", [CV])).rows[0].s);

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, admin, kasir, konsultan, luar] = await Promise.all([masuk(PEMILIK), masuk(ADMIN), masuk(KASIR), masuk(KONSULTAN), masuk(LUAR)]);
  HARI = (await k.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
  expect((await setelAdmin(false)).ok).toBe(true);
}, 60_000);
afterAll(async () => {
  if (pemilik && KAT) await langsung(pemilik, "simpan_kategori_biaya", { versi: 1, kategori: { id: KAT, aktif: false } }).catch(() => undefined);
  if (pemilik) await setelAdmin(false).catch(() => undefined);
  await Promise.all([pemilik, admin, kasir, konsultan, luar].map((p) => p?.tutup()));
  await k?.end();
});

describe("BiayaKantor and KategoriBiayaToko are class admin (8.1)", () => {
  it("the owner reads both on both stores", async () => {
    for (const toko of [CV, TOKO2]) {
      expect(Array.isArray(await daftar(pemilik, toko)), toko).toBe(true);
      expect(Array.isArray(await kategori(pemilik, toko)), toko).toBe(true);
    }
  });
  it("the admin: PERAN_TIDAK_BOLEH while admin_penuh is off, reads while it is on; never on TOKO2 (BUKAN_ANGGOTA)", async () => {
    expect((await galat(daftar(admin))).message).toContain("PERAN_TIDAK_BOLEH");
    expect((await galat(kategori(admin))).message).toContain("PERAN_TIDAK_BOLEH");
    expect((await setelAdmin(true)).ok).toBe(true);
    expect(Array.isArray(await daftar(admin))).toBe(true);
    expect(Array.isArray(await kategori(admin))).toBe(true);
    expect((await galat(daftar(admin, TOKO2))).message).toContain("BUKAN_ANGGOTA");
    expect((await galat(kategori(admin, TOKO2))).message).toContain("BUKAN_ANGGOTA");
  });
  it("a kasir and the consultant never (PERAN_TIDAK_BOLEH); a stranger BUKAN_ANGGOTA", async () => {
    for (const p of [kasir, konsultan]) {
      expect((await galat(daftar(p))).message).toContain("PERAN_TIDAK_BOLEH");
      expect((await galat(kategori(p))).message).toContain("PERAN_TIDAK_BOLEH");
    }
    expect((await galat(daftar(luar))).message).toContain("BUKAN_ANGGOTA");
    expect((await galat(kategori(luar))).message).toContain("BUKAN_ANGGOTA");
  });
});

describe("the admin's expense through route A (AksiLangsung)", () => {
  it("the admin adds a category and records 1,000 from kas; both reads show it; the owner cancels it; the balance is the database's", async () => {
    expect((await setelAdmin(true)).ok).toBe(true);
    const kb = await langsung(admin, "simpan_kategori_biaya", { versi: 1, kategori: { id: null, nama: `Emu ${TAG}` } });
    expect(kb.ok, JSON.stringify(kb)).toBe(true);
    KAT = kb.data.kategori_biaya.id;
    expect((await kategori(admin)).filter((x) => x.id === KAT).map((x) => [x.nama, x.aktif])).toEqual([[`Emu ${TAG}`, true]]);
    const isi = await langsung(pemilik, "pindah_uang", { versi: 1, dari: "rekening", ke: "kas", jumlah: 1000, catatan: `Emu ${TAG}` });
    expect(isi.ok, JSON.stringify(isi)).toBe(true);
    const awal = await saldoDb();
    const j = await langsung(admin, "catat_biaya", { versi: 1, tempat: "kas", kategori_biaya_id: KAT, jumlah: 1000, penerima: "Toko Emu",
      nomor_bukti: `KW-${TAG}`.slice(0, 40), catatan: `Emu ${TAG}` });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const id = j.data.mutasi_uang.id as string;
    expect(await saldoDb()).toBe(awal - 1000);
    const satu = (await daftar(admin)).filter((x) => x.mutasiUangId === id);
    expect(satu.map((x) => [x.tempat, x.jenis, Number(x.jumlah), x.penerima, x.kategoriBiayaId, x.kategoriBiaya, x.dibuatOleh, x.tanggal,
      x.dibatalkan, x.pembatalan])).toEqual([["kas", "biaya", 1000, "Toko Emu", KAT, `Emu ${TAG}`, ADMIN, HARI, false, false]]);
    // the admin may not cancel; the owner does, and the money is back on kas
    expect(await langsung(admin, "batalkan_biaya", { versi: 1, mutasi_uang_id: id, alasan: "Emu" })).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    const b = await langsung(pemilik, "batalkan_biaya", { versi: 1, mutasi_uang_id: id, alasan: `Emu ${TAG} batal` });
    expect(b.ok, JSON.stringify(b)).toBe(true);
    expect(await saldoDb()).toBe(awal);
    const dua = (await daftar(pemilik)).filter((x) => x.mutasiUangId === id || x.membalikMutasiId === id);
    expect(dua.map((x) => [Number(x.jumlah), x.dibatalkan, x.pembatalan, x.alasanBatal, x.kategoriBiaya]).sort((a, c) => (a[0] as number) - (c[0] as number)))
      .toEqual([[-1000, false, true, null, `Emu ${TAG}`], [1000, true, false, `Emu ${TAG} batal`, `Emu ${TAG}`]]);
    const balik = await langsung(pemilik, "pindah_uang", { versi: 1, dari: "kas", ke: "rekening", jumlah: 1000, catatan: `Emu ${TAG} kembali` });
    expect(balik.ok, JSON.stringify(balik)).toBe(true);
  });
  it("above the free limit without the owner's approval: MUATAN_TIDAK_VALID {kolom: 'persetujuan_id'}; nothing written", async () => {
    const batas = Number((await k.query("SELECT batas_kas_keluar_bebas AS b FROM toko WHERE id = $1", [CV])).rows[0].b);
    const awal = await saldoDb();
    expect(await langsung(admin, "catat_biaya", { versi: 1, tempat: "rekening", kategori_biaya_id: KAT, jumlah: batas + 1 }))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "persetujuan_id", batas, jumlah: batas + 1 } });
    expect(await saldoDb()).toBe(awal);
  });
});
