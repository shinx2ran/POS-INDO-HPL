// [rev 3.21] (decision 291) Counting on the PC through the emulator (spec 4.9 kirim_hitung_pc, 8.2 HitungPc; 10.4): the
// item list for counting on the PC (baca.gql HitungPc, class operasional) as a kasir, a kasir_senior, a konsultan and the
// owner: the running count, the store's items, the caller's own PC calls only, and no stock, cost or price field
// anywhere (a blind count); a stranger and a CV cashier on TOKO2 are BUKAN_ANGGOTA. The owner's links list
// (TautanOpname) marks a PC call. posdb keeps its rows between runs: the count made here carries a run tag in its
// judul and is cancelled at the end (no stock changes).
//
// kirim_hitung_pc reaches its body only once 0300_amplop.sql's _jalankan_badan sends it there; until then the action
// answers AKSI_BELUM_TERSEDIA through AksiLangsung, and the parts that need a recorded PC call are skipped with that reason.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { type TestContext, afterAll, beforeAll, describe, expect, it } from "vitest";
import { BRG, CV, KASIR, KONSULTAN, LUAR, PEMILIK, SENIOR, TOKO2 } from "../../db/tests/isi-uji.ts";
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
let op = "";
let terdaftar = false;
const BELUM = "0300_amplop.sql: _jalankan_badan has no WHEN 'kirim_hitung_pc' yet (the action answers AKSI_BELUM_TERSEDIA)";
const perlu = (c: TestContext) => c.skip(!terdaftar, BELUM);

const langsung = (p: Perangkat, aksi: string, muatan: unknown, toko = CV) => {
  expect(MUATAN[aksi as keyof typeof MUATAN]?.safeParse(muatan).success, `zod ${aksi}`).toBe(true);
  return mutasi<{ hasil: { jawaban: J } }>(p.dc, "AksiLangsung", { aksi, toko, kunci: randomUUID(), muatan }).then((d) => d.hasil.jawaban);
};
const rapi = <T>(x: T): T => JSON.parse(JSON.stringify(x), (_k, v) => (typeof v === "string" && /^[0-9a-f]{32}$/i.test(v) ? normalUuid(v) : v));
const baca = async (p: Perangkat, nama: string, v: J): Promise<J> => rapi(await kueri<J>(p.dc, nama, v));
/** An Any column (jsonb) may come back as its JSON text. */
const json = (x: unknown) => (typeof x === "string" ? JSON.parse(x) : x);
/** Every key of an answer, at any depth. */
const kunciSemua = (x: unknown, acc = new Set<string>()): Set<string> => {
  if (Array.isArray(x)) for (const y of x) kunciSemua(y, acc);
  else if (x && typeof x === "object") for (const [a, b] of Object.entries(x)) { acc.add(a); kunciSemua(b, acc); }
  return acc;
};
/** A field that would tell a counter the system stock, a cost, a price or a value. */
const RAHASIA = /stok(?!_?opname)|sistem|biaya|harga|nilai|hpp|selisih|lapisan|mutasi/i;

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, senior, kasir, konsultan, luar] = await Promise.all([masuk(PEMILIK), masuk(SENIOR), masuk(KASIR), masuk(KONSULTAN), masuk(LUAR)]);
  terdaftar = (await k.query("SELECT strpos(prosrc, '_aksi_kirim_hitung_pc') > 0 AS ada FROM pg_proc WHERE oid = '_jalankan_badan(jsonb,jsonb)'::regprocedure"))
    .rows[0].ada;
  // a count left open by an earlier run (or another file) would refuse the start (one open count per store): cancel it
  const lama = await k.query("SELECT o.id FROM stok_opname o WHERE o.toko_id = $1 AND _status_opname(o.id) IN ('dibuka', 'ditutup')", [CV]);
  for (const r of lama.rows) {
    expect((await langsung(pemilik, "batalkan_opname", { versi: 1, stok_opname_id: r.id, alasan: `Sisa uji ${TAG}` })).ok).toBe(true);
  }
  const j = await langsung(pemilik, "mulai_opname", { versi: 1, jenis: "stok", lengkap: false, area: ["Gudang", "Toko"],
    judul: `Opname PC ${TAG}`, catatan: null });
  expect(j.ok, JSON.stringify(j)).toBe(true);
  op = j.data.stok_opname.id;
}, 60_000);
afterAll(async () => {
  if (pemilik && op) await langsung(pemilik, "batalkan_opname", { versi: 1, stok_opname_id: op, alasan: `Selesai uji ${TAG}` }).catch(() => undefined);
  await Promise.all([pemilik, senior, kasir, konsultan, luar].map((p) => p?.tutup()));
  await k?.end();
});

describe("HitungPc (baca.gql, operasional)", () => {
  it("a kasir, a kasir_senior, a konsultan and the owner read the running count and the store's items, with no stock, cost or price field", async () => {
    for (const p of [kasir, senior, konsultan, pemilik]) {
      const d = await baca(p, "HitungPc", { toko: CV });
      expect((d.vStokOpnames as J[]).map((x) => ({ ...x, area: json(x.area) }))).toEqual([{ stokOpnameId: op, jenis: "stok", lengkap: false,
        area: ["Gudang", "Toko"], judul: `Opname PC ${TAG}`, tanggal: expect.any(String), status: "dibuka" }]);
      const b = (d.barangs as J[]).find((x) => x.id === BRG.trip);
      expect(b).toMatchObject({ kode: "UJI-TRP9", satuanDasar: "lembar", qtyPecahanBoleh: expect.any(Boolean) });
      expect((d.barangs as J[]).every((x) => typeof x.id === "string")).toBe(true);
      const rahasia = [...kunciSemua(d)].filter((x) => RAHASIA.test(x));
      expect(rahasia).toEqual([]);
    }
  });

  it("a stranger is BUKAN_ANGGOTA on both stores; a CV cashier on TOKO2 BUKAN_ANGGOTA", async () => {
    for (const toko of [CV, TOKO2]) expect((await galat(kueri(luar.dc, "HitungPc", { toko }))).message).toContain("BUKAN_ANGGOTA");
    expect((await galat(kueri(kasir.dc, "HitungPc", { toko: TOKO2 }))).message).toContain("BUKAN_ANGGOTA");
  });

  it("a phone link's rows are nobody's own: HitungPc lists only calls the caller typed on the PC", async () => {
    // every listed call is the caller's own (penghitung_uid = auth.uid) and of a count that has not ended
    for (const [p, uid] of [[kasir, KASIR], [senior, SENIOR], [pemilik, PEMILIK]] as const) {
      const t = (await baca(p, "HitungPc", { toko: CV })).tautanHitungs as J[];
      if (t.length === 0) continue;
      const r = await k.query(`SELECT t.id::text, t.penghitung_uid, _status_opname(t.stok_opname_id) AS s FROM tautan_hitung t WHERE t.id = ANY ($1::uuid[])`,
        [t.map((x) => x.id)]);
      expect(r.rows.every((x) => x.penghitung_uid === uid && ["dibuka", "ditutup"].includes(x.s))).toBe(true);
    }
  });

  it("until 0300_amplop.sql registers it, kirim_hitung_pc through AksiLangsung answers AKSI_BELUM_TERSEDIA", async (c) => {
    c.skip(terdaftar, "registered: the describe below records PC calls");
    const j = await langsung(kasir, "kirim_hitung_pc", { versi: 1, stok_opname_id: op, baris: [{ barang_id: BRG.trip, qty: "1", area: "Gudang" }] });
    expect(j).toMatchObject({ ok: false, kode: "AKSI_BELUM_TERSEDIA" });
  });
});

describe("a PC call recorded through AksiLangsung", () => {
  let tautan = "";
  it("a kasir's call: the kasir reads back its rows; the senior and the konsultan do not see them; the answer holds no stock", async (c) => {
    perlu(c);
    const j = await langsung(kasir, "kirim_hitung_pc", { versi: 1, stok_opname_id: op,
      baris: [{ barang_id: BRG.trip, qty: "4", area: "Gudang", catatan: "Rak uji" }, { barang_id: BRG.kabel, qty: "12.5", area: "Gudang" }] });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect([...kunciSemua(j.data)].filter((x) => RAHASIA.test(x))).toEqual([]);
    tautan = String(normalUuid(j.data.tautan_hitung_id));
    const sendiri = ((await baca(kasir, "HitungPc", { toko: CV })).tautanHitungs as J[]).filter((x) => x.id === tautan)
      .map((x) => ({ ...x, area: json(x.area),
        barisHitungs_on_tautanHitung: (x.barisHitungs_on_tautanHitung as J[]).map((y) => ({ ...y, qtyDasar: Number(y.qtyDasar) })) }));
    expect(sendiri).toEqual([{ id: tautan, stokOpnameId: op, area: ["Gudang"], dipakaiPada: expect.any(String), ditarikPada: null,
      barisHitungs_on_tautanHitung: [
        { noBaris: 1, barangId: BRG.trip, area: "Gudang", qtyDasar: 4, catatan: "Rak uji" },
        { noBaris: 2, barangId: BRG.kabel, area: "Gudang", qtyDasar: 12.5, catatan: null }] }]);
    for (const p of [senior, konsultan, pemilik]) {
      expect(((await baca(p, "HitungPc", { toko: CV })).tautanHitungs as J[]).filter((x) => x.id === tautan)).toEqual([]);
    }
  });

  it("the owner's TautanOpname marks it diketikDiPc; a kasir is PERAN_TIDAK_BOLEH there", async (c) => {
    perlu(c);
    const t = ((await baca(pemilik, "TautanOpname", { toko: CV, opname: op })).vTautanHitungs as J[]).filter((x) => x.tautanHitungId === tautan)
      .map((x) => ({ ...x, area: json(x.area) }));
    expect(t).toMatchObject([{ namaPenghitung: "Kasir Uji", area: ["Gudang"], hitungUlang: false, ikatPonsel: false, jumlahBaris: 2,
      berlaku: false, dikirimDariPonselLain: false, diketikDiPc: true }]);
    expect((await galat(kueri(kasir.dc, "TautanOpname", { toko: CV, opname: op }))).message).toContain("PERAN_TIDAK_BOLEH");
  });

  it("once the count is cancelled, the call leaves the kasir's list", async (c) => {
    perlu(c);
    expect((await langsung(pemilik, "batalkan_opname", { versi: 1, stok_opname_id: op, alasan: `Batal ${TAG}` })).ok).toBe(true);
    expect(((await baca(kasir, "HitungPc", { toko: CV })).tautanHitungs as J[]).filter((x) => x.id === tautan)).toEqual([]);
    expect((await baca(kasir, "HitungPc", { toko: CV })).vStokOpnames).toEqual([]);
    op = "";
  });
});
