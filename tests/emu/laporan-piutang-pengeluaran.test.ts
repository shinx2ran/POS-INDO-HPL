// Laporan piutang and Laporan pengeluaran through the emulator (spec 8.1, 8.2, 8.4, 10.4; phase R4 of docs/PLAN.md):
// the reads of baca.gql (PiutangUmur, LaporanPengeluaran: class laporan; LaporanPengeluaranNilai: class pemilik) on
// both stores: who reads (the owner everywhere; every CV member the laporan reads while laporan_pemilik_saja is off)
// and who is refused; and today's cash-outs read back against the database. posdb keeps its rows between runs: the
// rows made here carry a run tag in their catatan, and laporan_pemilik_saja of the CV is put back off at the end.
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

const BACA: [string, string, (toko: string) => J][] = [
  ["PiutangUmur", "vPiutangUmurs", (toko) => ({ toko, batas: 5000, lewati: 0 })],
  ["LaporanPengeluaran", "vLaporanPengeluarans", (toko) => ({ toko, dari: "2026-11-01", sampai: "2099-12-31", batas: 5000, lewati: 0 })],
  ["LaporanPengeluaranNilai", "vLaporanPengeluaranNilais", (toko) => ({ toko, dari: "2026-11-01", sampai: "2099-12-31", batas: 5000, lewati: 0 })],
];
const LAPORAN = BACA.slice(0, 2);

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, senior, kasir, konsultan, luar] = await Promise.all([masuk(PEMILIK), masuk(SENIOR), masuk(KASIR), masuk(KONSULTAN), masuk(LUAR)]);
  HARI = (await k.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
  // today's drawer session (opened here when none is; yesterday's is closed at its expected amount)
  const s = await k.query(`SELECT s.id, s.tanggal = tanggal_wib(now()) AS hari_ini,
      s.modal_awal + coalesce((SELECT sum(u.jumlah) FROM mutasi_uang u WHERE u.sesi_kas_id = s.id AND u.tempat = 'laci'), 0) AS seharusnya
    FROM sesi_kas s WHERE s.toko_id = $1 AND s.toko_terbuka IS NOT NULL`, [CV]);
  if (s.rows[0] && !s.rows[0].hari_ini) {
    expect((await langsung(pemilik, "tutup_sesi_kas", { versi: 1, sesi_kas_id: s.rows[0].id, uang_dihitung: Number(s.rows[0].seharusnya) })).ok).toBe(true);
  }
  if (!s.rows[0]?.hari_ini) expect((await langsung(kasir, "buka_sesi_kas", { versi: 1, modal_awal: 500_000 })).ok).toBe(true);
  expect((await setelLaporan(false)).ok).toBe(true);
}, 60_000);
afterAll(async () => {
  if (pemilik) await setelLaporan(false).catch(() => undefined);
  await Promise.all([pemilik, senior, kasir, konsultan, luar].map((p) => p?.tutup()));
  await k?.end();
});

describe("today's cash-outs read back", () => {
  it("a drawer biaya of 1,000 in both reads; the owner's bank biaya of 2,000 in LaporanPengeluaranNilai only", async () => {
    const a = await langsung(kasir, "catat_kas_keluar", { versi: 1, jenis: "biaya", jumlah: 1000, catatan: `Parkir ${TAG}` });
    expect(a.ok, JSON.stringify(a)).toBe(true);
    const b = await langsung(pemilik, "catat_kas_keluar", { versi: 1, jenis: "biaya", tempat: "rekening", jumlah: 2000, catatan: `Admin ${TAG}` });
    expect(b.ok, JSON.stringify(b)).toBe(true);
    const ids = [a.data.mutasi_uang.id, b.data.mutasi_uang.id];
    const v = { toko: CV, dari: HARI, sampai: HARI, jenis: "biaya", batas: 5000, lewati: 0 };
    const l = ((await baca(kasir, "LaporanPengeluaran", v)).vLaporanPengeluarans as J[]).filter((x) => ids.includes(x.mutasiUangId));
    expect(l.map((x) => [x.mutasiUangId, x.tempat, x.jenis, Number(x.jumlah), x.catatan])).toEqual([[ids[0], "laci", "biaya", 1000, `Parkir ${TAG}`]]);
    expect(Object.keys(l[0]!)).not.toContain("supplierNama");
    const n = ((await baca(pemilik, "LaporanPengeluaranNilai", v)).vLaporanPengeluaranNilais as J[]).filter((x) => ids.includes(x.mutasiUangId));
    expect(n.map((x) => [x.mutasiUangId, x.tempat, Number(x.jumlah)]).sort()).toEqual([[ids[0], "laci", 1000], [ids[1], "rekening", 2000]].sort());
    const db = (await k.query("SELECT id, jumlah FROM mutasi_uang WHERE id = ANY($1)", [ids])).rows;
    for (const x of n) expect(Number(x.jumlah)).toBe(-Number(db.find((y) => y.id === x.mutasiUangId)!.jumlah));
    // the place filter narrows the owner's read
    const r = ((await baca(pemilik, "LaporanPengeluaranNilai", { ...v, tempat: "rekening" })).vLaporanPengeluaranNilais as J[]);
    expect(r.some((x) => x.mutasiUangId === ids[0])).toBe(false);
    expect(r.some((x) => x.mutasiUangId === ids[1])).toBe(true);
  });

  it("PiutangUmur equals the open bills of VTagihanTerbuka's sums, row by row", async () => {
    const r = (await baca(kasir, "PiutangUmur", { toko: CV, batas: 5000, lewati: 0 })).vPiutangUmurs as J[];
    const t = (await k.query(`SELECT coalesce(sum(sisa), 0)::bigint AS s, count(*)::int AS n FROM (SELECT
        (coalesce((SELECT sum(b.jumlah) FROM pembayaran b WHERE b.nota_id = n.id AND b.jenis = 'pada_nota' AND b.metode = 'tempo'), 0)
         - coalesce((SELECT sum(b.jumlah) FROM pembayaran b WHERE b.nota_id = n.id AND b.jenis = 'pelunasan'), 0)) AS sisa
        FROM nota n WHERE n.toko_id = $1 AND NOT EXISTS (SELECT 1 FROM kejadian_nota k WHERE k.nota_akhir = n.id)
      UNION ALL SELECT a.jumlah - coalesce((SELECT sum(b.jumlah) FROM pembayaran b WHERE b.piutang_awal_id = a.id AND b.jenis = 'pelunasan'), 0)
        FROM piutang_awal a WHERE a.toko_id = $1) x WHERE sisa > 0`, [CV])).rows[0];
    expect([r.length, r.reduce((a, x) => a + Number(x.sisa), 0)]).toEqual([t.n, Number(t.s)]);
    for (const x of r) expect(["belum", "1-30", "31-60", "61-90", ">90"]).toContain(x.kelompokUmur);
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

  it("LaporanPengeluaranNilai (pemilik): a kasir, a kasir_senior and a konsultan are PERAN_TIDAK_BOLEH", async () => {
    for (const p of [kasir, senior, konsultan]) {
      expect((await galat(kueri(p.dc, "LaporanPengeluaranNilai", BACA[2]![2](CV)))).message).toContain("PERAN_TIDAK_BOLEH");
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
