// Laporan stok opname through the emulator (spec 8.1, 8.2, 8.4, 10.4; phase R5 of docs/PLAN.md): the reads of baca.gql
// (LaporanOpname, LaporanOpnameBaris: class laporan; LaporanOpnameNilai: class pemilik) on both stores: who reads (the
// owner everywhere; every CV member the laporan reads while laporan_pemilik_saja is off) and who is refused; a count
// started and cancelled today read back; the approved item rows read back against hasil_opname. posdb keeps its rows
// between runs: the count made here carries a run tag in its judul and is cancelled (no stock changes), and
// laporan_pemilik_saja of the CV is put back off at the end.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CV, KASIR, KONSULTAN, LUAR, PEMILIK, SENIOR, TOKO2 } from "../../db/tests/isi-uji.ts";
import { MUATAN, normalUuid } from "../../packages/kontrak/src/index.ts";
import { type Perangkat, galat, klienPosdb, kueri, masuk, mutasi, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let pemilik: Perangkat;
let senior: Perangkat;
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
const rapi = <T>(x: T): T => JSON.parse(JSON.stringify(x), (_k, v) => (typeof v === "string" && /^[0-9a-f]{32}$/i.test(v) ? normalUuid(v) : v));
const baca = async (p: Perangkat, nama: string, v: J): Promise<J> => rapi(await kueri<J>(p.dc, nama, v));
const setelLaporan = (nyala: boolean) => langsung(pemilik, "simpan_toko", { versi: 1, laporan_pemilik_saja: nyala });

const RENTANG = { dari: "2026-11-01", sampai: "2099-12-31", batas: 5000, lewati: 0 };
const BACA: [string, string, (toko: string) => J][] = [
  ["LaporanOpname", "vLaporanOpnames", (toko) => ({ toko, ...RENTANG })],
  ["LaporanOpnameBaris", "vLaporanOpnameBarises", (toko) => ({ toko, ...RENTANG })],
  ["LaporanOpnameNilai", "vLaporanOpnameNilais", (toko) => ({ toko, ...RENTANG })],
];
const LAPORAN = BACA.slice(0, 2);

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, senior, kasir, konsultan, luar] = await Promise.all([masuk(PEMILIK), masuk(SENIOR), masuk(KASIR), masuk(KONSULTAN), masuk(LUAR)]);
  HARI = (await k.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
  expect((await setelLaporan(false)).ok).toBe(true);
}, 60_000);
afterAll(async () => {
  if (pemilik) await setelLaporan(false).catch(() => undefined);
  await Promise.all([pemilik, senior, kasir, konsultan, luar].map((p) => p?.tutup()));
  await k?.end();
});

describe("read back", () => {
  it("a count started today reads 'dibuka' for a cashier, then 'dibatalkan' with its reason; no item rows", async () => {
    // a count left open by an earlier failed run would refuse the start (one open count per store): cancel it
    const lama = await k.query(`SELECT o.id FROM stok_opname o WHERE o.toko_id = $1 AND _status_opname(o.id) IN ('dibuka', 'ditutup')`, [CV]);
    for (const r of lama.rows) {
      expect((await langsung(pemilik, "batalkan_opname", { versi: 1, stok_opname_id: r.id, alasan: `Sisa uji ${TAG}` })).ok).toBe(true);
    }
    const j = await langsung(pemilik, "mulai_opname", { versi: 1, jenis: "stok", lengkap: false, area: ["Gudang"],
      judul: `Opname ${TAG}`, catatan: null });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const op = j.data.stok_opname.id as string;
    const v = { toko: CV, dari: HARI, sampai: HARI, batas: 5000, lewati: 0 };
    const a = ((await baca(kasir, "LaporanOpname", v)).vLaporanOpnames as J[]).filter((x) => x.stokOpnameId === op);
    expect(a).toMatchObject([{ judul: `Opname ${TAG}`, jenis: "stok", lengkap: false, tanggal: HARI, status: "dibuka", dimulaiOleh: PEMILIK,
      ditutupPada: null, disetujuiOleh: null, jumlahBarang: null, jumlahSelisih: null }]);
    expect((await langsung(pemilik, "batalkan_opname", { versi: 1, stok_opname_id: op, alasan: `Batal ${TAG}` })).ok).toBe(true);
    const b = ((await baca(kasir, "LaporanOpname", { ...v, status: "dibatalkan" })).vLaporanOpnames as J[]).filter((x) => x.stokOpnameId === op);
    expect(b).toMatchObject([{ status: "dibatalkan", alasanDibatalkan: `Batal ${TAG}`, jumlahBarang: null }]);
    expect(((await baca(pemilik, "LaporanOpnameBaris", { ...v, opname: op })).vLaporanOpnameBarises as J[])).toEqual([]);
  });

  it("the approved item rows equal hasil_opname of the store, and the value rows its nilai_selisih", async () => {
    const r = ((await baca(kasir, "LaporanOpnameBaris", BACA[1]![2](CV))).vLaporanOpnameBarises as J[]);
    const n = ((await baca(pemilik, "LaporanOpnameNilai", BACA[2]![2](CV))).vLaporanOpnameNilais as J[]);
    const h = (await k.query(`SELECT h.id, h.qty_hitung::numeric(14,3)::text AS qty, h.nilai_selisih FROM hasil_opname h
      JOIN kejadian_opname s ON s.stok_opname_id = h.stok_opname_id AND s.jenis = 'disetujui'
     WHERE h.toko_id = $1 AND s.tanggal BETWEEN $2 AND $3`, [CV, RENTANG.dari, RENTANG.sampai])).rows;
    const kunci = (x: J[]) => x.map((y) => y.hasilOpnameId ?? y.id).sort();
    expect(kunci(r)).toEqual(kunci(h));
    expect(kunci(n)).toEqual(kunci(h));
    for (const x of n) {
      const y = h.find((z) => z.id === x.hasilOpnameId)!;
      expect([x.qtyHitung, x.nilaiSelisih == null ? null : Number(x.nilaiSelisih)])
        .toEqual([y.qty, y.nilai_selisih == null ? null : Number(y.nilai_selisih)]);
    }
    if (r[0]) expect(Object.keys(r[0]).filter((c) => c.startsWith("nilai"))).toEqual([]);
  });
});

describe("8.1 classes on both stores", () => {
  it.each(BACA)("%s: the owner reads on both stores; a stranger BUKAN_ANGGOTA; a CV cashier on TOKO2 BUKAN_ANGGOTA", async (nama, daftar, v) => {
    for (const toko of [CV, TOKO2]) {
      expect(Array.isArray((await kueri<J>(pemilik.dc, nama, v(toko)))[daftar]), `${nama} ${toko}`).toBe(true);
      expect((await galat(kueri(luar.dc, nama, v(toko)))).message).toContain("BUKAN_ANGGOTA");
    }
    expect((await galat(kueri(kasir.dc, nama, v(TOKO2)))).message).toContain("BUKAN_ANGGOTA");
  });

  it.each(LAPORAN)("%s (laporan): every CV member reads while laporan_pemilik_saja is off", async (nama, daftar, v) => {
    for (const p of [kasir, senior, konsultan]) expect(Array.isArray((await kueri<J>(p.dc, nama, v(CV)))[daftar])).toBe(true);
  });

  it("LaporanOpnameNilai (pemilik): a kasir, a kasir_senior and a konsultan are PERAN_TIDAK_BOLEH", async () => {
    for (const p of [kasir, senior, konsultan]) {
      expect((await galat(kueri(p.dc, "LaporanOpnameNilai", BACA[2]![2](CV)))).message).toContain("PERAN_TIDAK_BOLEH");
    }
  });

  it("RiwayatStokOpname (pemilik, decision 280): the owner reads; a kasir, a senior and a konsultan PERAN_TIDAK_BOLEH; a stranger BUKAN_ANGGOTA", async () => {
    const v = { toko: CV, opname: randomUUID() };
    expect((await kueri<J>(pemilik.dc, "RiwayatStokOpname", v)).vRiwayatStokOpnames).toEqual([]);
    expect(Array.isArray((await kueri<J>(pemilik.dc, "RiwayatStokOpname", { ...v, toko: TOKO2 })).vRiwayatStokOpnames)).toBe(true);
    for (const p of [kasir, senior, konsultan]) {
      expect((await galat(kueri(p.dc, "RiwayatStokOpname", v))).message).toContain("PERAN_TIDAK_BOLEH");
    }
    expect((await galat(kueri(luar.dc, "RiwayatStokOpname", v))).message).toContain("BUKAN_ANGGOTA");
    // a count of the CV with items, if posdb has one: the rows read back with the view's figures as text, in barangId order
    const ada = (await k.query(`SELECT h.stok_opname_id AS id, count(*)::int AS n FROM hasil_opname h WHERE h.toko_id = $1
      GROUP BY h.stok_opname_id ORDER BY max(h.dibuat_pada) DESC LIMIT 1`, [CV])).rows[0];
    if (ada) {
      const r = (await baca(pemilik, "RiwayatStokOpname", { toko: CV, opname: ada.id })).vRiwayatStokOpnames as J[];
      expect(r.length).toBeGreaterThanOrEqual(ada.n);
      expect(r.map((x) => x.barangId)).toEqual([...r.map((x) => x.barangId)].sort());
      for (const x of r) expect([typeof x.dasarQty, typeof x.stokSistem, typeof x.cocok]).toEqual(["string", "string", "boolean"]);
    }
  });

  it("laporan_pemilik_saja on: the laporan reads are the owner's only; off again: the members read", async () => {
    expect((await setelLaporan(true)).ok).toBe(true);
    try {
      for (const [nama, daftar, v] of LAPORAN) {
        for (const p of [kasir, senior, konsultan]) expect((await galat(kueri(p.dc, nama, v(CV)))).message, nama).toContain("PERAN_TIDAK_BOLEH");
        expect(Array.isArray((await kueri<J>(pemilik.dc, nama, v(CV)))[daftar])).toBe(true);
      }
    } finally {
      expect((await setelLaporan(false)).ok).toBe(true);
    }
    for (const [nama, daftar, v] of LAPORAN) expect(Array.isArray((await kueri<J>(kasir.dc, nama, v(CV)))[daftar])).toBe(true);
  });
});
