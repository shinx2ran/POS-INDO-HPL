// [rev 3.49] The office cash through the emulator (decisions 337-341, spec 8.1 class admin, 8.2 SaldoKasKantor and
// MutasiKasKantor, 4.5 pindah_uang): who reads the two reads (the owner; the admin only while admin_penuh is on and only
// in its own store; never a kasir or the consultant; a stranger BUKAN_ANGGOTA), and the owner's transfer through route A
// (AksiLangsung) read back. posdb keeps its rows between runs: every transfer into kas here is moved back to rekening at
// the end, and admin_penuh of the CV is put back off.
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

const langsung = (p: Perangkat, aksi: string, muatan: unknown, toko = CV) => {
  expect(MUATAN[aksi as keyof typeof MUATAN]?.safeParse(muatan).success, `zod ${aksi}`).toBe(true);
  return mutasi<{ hasil: { jawaban: J } }>(p.dc, "AksiLangsung", { aksi, toko, kunci: randomUUID(), muatan }).then((d) => d.hasil.jawaban);
};
/** SQL Connect answers a UUID as 32 hex digits: every such string in a read, dashed (kontrak normalUuid). */
const rapi = <T>(x: T): T => JSON.parse(JSON.stringify(x), (_k, v) => (typeof v === "string" && /^[0-9a-f]{32}$/i.test(v) ? normalUuid(v) : v));
const saldo = async (p: Perangkat, toko = CV): Promise<J[]> => rapi((await kueri<J>(p.dc, "SaldoKasKantor", { toko })).vSaldoKases as J[]);
const buku = async (p: Perangkat, toko = CV): Promise<J[]> =>
  rapi((await kueri<J>(p.dc, "MutasiKasKantor", { toko, dari: HARI, sampai: HARI, batas: 50, lewati: 0 })).mutasiUangs as J[]);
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
  if (pemilik) await setelAdmin(false).catch(() => undefined);
  await Promise.all([pemilik, admin, kasir, konsultan, luar].map((p) => p?.tutup()));
  await k?.end();
});

describe("SaldoKasKantor and MutasiKasKantor are class admin (8.1)", () => {
  it("the owner reads both on both stores", async () => {
    for (const toko of [CV, TOKO2]) {
      expect((await saldo(pemilik, toko)).map((x) => x.tokoId), toko).toEqual([toko]);
      expect(Array.isArray(await buku(pemilik, toko)), toko).toBe(true);
    }
  });
  it("the admin: PERAN_TIDAK_BOLEH while admin_penuh is off, reads while it is on; never on TOKO2 (BUKAN_ANGGOTA)", async () => {
    expect((await galat(saldo(admin))).message).toContain("PERAN_TIDAK_BOLEH");
    expect((await galat(buku(admin))).message).toContain("PERAN_TIDAK_BOLEH");
    expect((await setelAdmin(true)).ok).toBe(true);
    expect((await saldo(admin)).map((x) => x.tokoId)).toEqual([CV]);
    expect(Array.isArray(await buku(admin))).toBe(true);
    expect((await galat(saldo(admin, TOKO2))).message).toContain("BUKAN_ANGGOTA");
    expect((await galat(buku(admin, TOKO2))).message).toContain("BUKAN_ANGGOTA");
  });
  it("a kasir and the consultant never (PERAN_TIDAK_BOLEH); a stranger BUKAN_ANGGOTA", async () => {
    for (const p of [kasir, konsultan]) {
      expect((await galat(saldo(p))).message).toContain("PERAN_TIDAK_BOLEH");
      expect((await galat(buku(p))).message).toContain("PERAN_TIDAK_BOLEH");
    }
    expect((await galat(saldo(luar))).message).toContain("BUKAN_ANGGOTA");
    expect((await galat(buku(luar))).message).toContain("BUKAN_ANGGOTA");
  });
});

describe("pindah_uang through route A (AksiLangsung)", () => {
  it("the owner moves 1,000 from rekening to kas and back; both reads show it; the balance is the database's", async () => {
    const awal = Number((await saldo(pemilik))[0]!.saldo);
    expect(awal).toBe(await saldoDb());
    const masukKas = await langsung(pemilik, "pindah_uang", { versi: 1, dari: "rekening", ke: "kas", jumlah: 1000, catatan: `Emu ${TAG}` });
    expect(masukKas.ok, JSON.stringify(masukKas)).toBe(true);
    const h = masukKas.data.pindah_uang;
    expect(Number((await saldo(admin))[0]!.saldo)).toBe(awal + 1000);
    const baris = (await buku(admin)).filter((x) => x.pindahUang?.id === h.id);
    expect(baris.map((x) => [x.jenis, Number(x.jumlah), x.catatan, x.dibuatOleh, x.pindahUang.dari, x.pindahUang.ke, x.tanggal]))
      .toEqual([["pindah", 1000, `Emu ${TAG}`, PEMILIK, "rekening", "kas", HARI]]);
    const keluar = await langsung(pemilik, "pindah_uang", { versi: 1, dari: "kas", ke: "rekening", jumlah: 1000, catatan: `Emu ${TAG} kembali` });
    expect(keluar.ok, JSON.stringify(keluar)).toBe(true);
    expect(Number((await saldo(pemilik))[0]!.saldo)).toBe(awal);
    expect((await buku(pemilik)).filter((x) => x.pindahUang?.id === keluar.data.pindah_uang.id).map((x) => Number(x.jumlah))).toEqual([-1000]);
  });
  it("the admin may not move money (PERAN_TIDAK_BOLEH); more than the balance is SALDO_KAS_KURANG; nothing written", async () => {
    const awal = await saldoDb();
    expect(await langsung(admin, "pindah_uang", { versi: 1, dari: "rekening", ke: "kas", jumlah: 1000 }))
      .toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    expect(await langsung(pemilik, "pindah_uang", { versi: 1, dari: "kas", ke: "rekening", jumlah: awal + 1 }))
      .toMatchObject({ ok: false, kode: "SALDO_KAS_KURANG", rincian: { saldo: awal, jumlah: awal + 1 } });
    expect(await saldoDb()).toBe(awal);
  });
});
