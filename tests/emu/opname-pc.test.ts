// [rev 3.21] (decision 291) Counting on the PC through the emulator (spec 4.9 kirim_hitung_pc, 8.2 HitungPc; 10.4): the
// item list for counting on the PC (baca.gql HitungPc, class operasional) as a kasir, a kasir_senior, a konsultan and the
// owner: the running count, the store's items, [rev 3.22] (decision 292) every used link of the running count (PC calls in
// pcs, phone links in ponsels, another user's included, with their rows) and no stock, cost or price field, no hash and
// no uid anywhere (a blind count); a stranger and a CV cashier on TOKO2 are BUKAN_ANGGOTA. The owner's links list
// (TautanOpname) marks a PC call and, [rev 3.21 review], lists the newest first, every one of more than 50. HitungPc's
// count filter through the emulator: a running ('dibuka') and a closed-for-review ('ditutup') count and their calls are
// listed; an approved or a cancelled one is not. posdb keeps its rows between runs: the counts made here carry a run
// tag in their judul; the approved one counts only an item of its own (UJI-PC-EMU, never stocked) at 0, so no stock moves.
import { randomBytes, randomUUID } from "node:crypto";
import { httpsCallable } from "firebase/functions";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
/** UJI-PC-EMU: an item of the CV made by this file, never stocked, counted at 0 only; EMU_SJ its one unit (lembar, isi 1) */
let EMU = "";
let EMU_SJ = "";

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
/** [rev 3.22] the keys of a listed link and of its rows: no hash, no code, no uid of another user */
const KUNCI_TAUTAN = ["area", "barisHitungs_on_tautanHitung", "dipakaiPada", "ditarikPada", "hitungUlang", "id", "namaPenghitung", "stokOpnameId"];
// [rev 3.56] diketikPada and waktuDisesuaikan: a revision of the area sends an untouched row back with its own count time and keeps its mark (4.9)
const KUNCI_BARIS = ["area", "barangId", "catatan", "diketikPada", "isi", "noBaris", "qty", "qtyDasar", "satuan", "satuanJualId", "waktuDisesuaikan"];
/** [rev 3.22] the keys of an item's selling unit in HitungPc: no price, no cost */
const KUNCI_SATUAN = ["aktif", "id", "isi", "satuan"];

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, senior, kasir, konsultan, luar] = await Promise.all([masuk(PEMILIK), masuk(SENIOR), masuk(KASIR), masuk(KONSULTAN), masuk(LUAR)]);
  const ada = await k.query("SELECT id::text FROM barang WHERE toko_id = $1 AND kode = 'UJI-PC-EMU'", [CV]);
  if (ada.rows.length) EMU = ada.rows[0].id;
  else {
    const b = await langsung(pemilik, "simpan_barang", { versi: 1, barang: { id: null, kode: "UJI-PC-EMU", nama: "Barang Uji Hitung PC",
      kategori: "Uji", satuan_dasar: "lembar" }, satuan: [{ id: null, satuan: "lembar", isi: "1" }] });
    expect(b.ok, JSON.stringify(b)).toBe(true);
    EMU = String(normalUuid(b.data.barang.id));
  }
  EMU_SJ = (await k.query("SELECT id::text FROM satuan_jual WHERE barang_id = $1 AND satuan = 'lembar'", [EMU])).rows[0].id;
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
      // [rev 3.22] (decision 292) every item gives its selling units, exactly these keys
      const emu = (d.barangs as J[]).find((x) => x.id === EMU)!;
      expect(emu.satuanJuals_on_barang.map((x: J) => ({ ...x, isi: Number(x.isi) }))).toEqual([{ id: EMU_SJ, satuan: "lembar", isi: 1, aktif: true }]);
      for (const x of d.barangs as J[]) for (const y of x.satuanJuals_on_barang as J[]) expect(Object.keys(y).sort()).toEqual(KUNCI_SATUAN);
      expect((d.barangs as J[]).every((x) => typeof x.id === "string")).toBe(true);
      const rahasia = [...kunciSemua(d)].filter((x) => RAHASIA.test(x));
      expect(rahasia).toEqual([]);
    }
  });

  it("a stranger is BUKAN_ANGGOTA on both stores; a CV cashier on TOKO2 BUKAN_ANGGOTA", async () => {
    for (const toko of [CV, TOKO2]) expect((await galat(kueri(luar.dc, "HitungPc", { toko }))).message).toContain("BUKAN_ANGGOTA");
    expect((await galat(kueri(kasir.dc, "HitungPc", { toko: TOKO2 }))).message).toContain("BUKAN_ANGGOTA");
  });

  it("[rev 3.22] every listed link is a used link of a running count of the store: pcs the PC calls, ponsels the phone links", async () => {
    for (const p of [kasir, senior, konsultan, pemilik]) {
      const d = await baca(p, "HitungPc", { toko: CV });
      const daftar = [...(d.pcs as J[]).map((x) => ({ id: x.id, pc: true })), ...(d.ponsels as J[]).map((x) => ({ id: x.id, pc: false }))];
      if (daftar.length === 0) continue;
      const r = await k.query(`SELECT t.id::text, t.penghitung_uid IS NOT NULL AS pc, t.toko_id::text AS toko, t.dipakai_pada IS NOT NULL AS dipakai,
          _status_opname(t.stok_opname_id) AS s FROM tautan_hitung t WHERE t.id = ANY ($1::uuid[])`, [daftar.map((x) => x.id)]);
      expect(r.rows).toHaveLength(daftar.length);
      for (const x of daftar) {
        expect(r.rows.find((y) => y.id === x.id)).toMatchObject({ pc: x.pc, toko: CV, dipakai: true, s: expect.stringMatching(/^(dibuka|ditutup)$/) });
      }
    }
  });
});

describe("PC calls recorded through AksiLangsung", () => {
  let tautan = "";
  /** [rev 3.22] the senior's PC call and the phone link of the test above, newest first */
  let tambahan: string[] = [];
  const kirimPc = (p: Perangkat, opname: string, baris: J[]) => langsung(p, "kirim_hitung_pc", { versi: 1, stok_opname_id: opname, baris });
  const hitungPc = async (p: Perangkat) => baca(p, "HitungPc", { toko: CV });
  const milik = async (p: Perangkat, id: string) => ((await hitungPc(p)).pcs as J[]).filter((x) => x.id === id);
  const rapikan = (x: J) => ({ ...x, area: json(x.area),
    barisHitungs_on_tautanHitung: (x.barisHitungs_on_tautanHitung as J[]).map((y) => ({ ...y, qtyDasar: Number(y.qtyDasar), qty: Number(y.qty), isi: Number(y.isi) })) });
  /** a row as HitungPc gives it, of EMU counted at 0 in its one unit */
  const nol = (noBaris: number, area: string, catatan: string | null) =>
    ({ noBaris, barangId: EMU, satuanJualId: EMU_SJ, satuan: "lembar", isi: 1, qty: 0, area, qtyDasar: 0, catatan,
      diketikPada: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/), waktuDisesuaikan: false });   // [rev 3.56] the row's count time and its mark

  it("a kasir's call: the kasir reads back its rows, and so do the senior, the konsultan and the owner ([rev 3.22]); the answer holds no stock", async () => {
    const j = await kirimPc(kasir, op, [{ barang_id: EMU, qty: "0", area: "Gudang", catatan: "Rak uji" }, { barang_id: EMU, qty: "0", area: "Gudang" }]);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect([...kunciSemua(j.data)].filter((x) => RAHASIA.test(x))).toEqual([]);
    tautan = String(normalUuid(j.data.tautan_hitung_id));
    const harap = [{ id: tautan, stokOpnameId: op, area: ["Gudang"], namaPenghitung: "Kasir Uji", hitungUlang: false, dipakaiPada: expect.any(String),
      ditarikPada: null, barisHitungs_on_tautanHitung: [
        nol(1, "Gudang", "Rak uji"), nol(2, "Gudang", null)] }];
    for (const p of [kasir, senior, konsultan, pemilik]) expect((await milik(p, tautan)).map(rapikan)).toEqual(harap);
  });

  it("[rev 3.22] a kasir reads another user's PC call and a used phone link of the running count with their rows; no hash or uid field; a stranger gets nothing", async () => {
    // a phone link for Toko (made by buatTautanHitung, opened and sent through tautanHitung); EMU has one unit, lembar (isi 1)
    const buat = await httpsCallable<J, J>(pemilik.fungsi, "buatTautanHitung")({ toko: CV, kunci: randomUUID(), stok_opname_id: op,
      nama_penghitung: "Penghitung Toko", area: ["Toko"] });
    expect(buat.data.jawaban.ok, JSON.stringify(buat.data)).toBe(true);
    const ponselId = String(normalUuid(buat.data.jawaban.data.tautan_hitung.id));
    const kode = /#k=([A-Za-z0-9_-]{43})$/.exec(String(buat.data.tautan))?.[1];
    const perangkat = randomBytes(32).toString("base64url");
    const hitung = httpsCallable<J, J>(kasir.fungsi, "tautanHitung");
    expect((await hitung({ metode: "buka", kode, perangkat })).data.jawaban.ok).toBe(true);
    const t = new Date().toISOString();
    const kirim = await hitung({ metode: "kirim", kode, perangkat, kunci: randomUUID(), waktu_kirim_ponsel: t, baris: [
      { barang_id: EMU, satuan_jual_id: EMU_SJ, qty: "0", area: "Toko", diketik_pada: t }] });
    expect(kirim.data.jawaban.ok, JSON.stringify(kirim.data.jawaban)).toBe(true);
    // the senior revises the kasir's Gudang
    const j = await kirimPc(senior, op, [{ barang_id: EMU, satuan_jual_id: EMU_SJ, qty: "0", area: "Gudang", catatan: "Revisi" }]); // a named unit
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const seniorId = String(normalUuid(j.data.tautan_hitung_id));
    const d = await hitungPc(kasir);
    const pcs = d.pcs as J[], ponsels = d.ponsels as J[];
    expect(pcs.map((x) => x.id)).toEqual([seniorId, tautan]); // newest sent first
    expect(rapikan(pcs[0]!)).toEqual({ id: seniorId, stokOpnameId: op, area: ["Gudang"], namaPenghitung: "Senior Uji", hitungUlang: false,
      dipakaiPada: expect.any(String), ditarikPada: null,
      barisHitungs_on_tautanHitung: [nol(1, "Gudang", "Revisi")] });
    expect(ponsels.map(rapikan)).toEqual([{ id: ponselId, stokOpnameId: op, area: ["Toko"], namaPenghitung: "Penghitung Toko", hitungUlang: false,
      dipakaiPada: expect.any(String), ditarikPada: null,
      barisHitungs_on_tautanHitung: [nol(1, "Toko", null)] }]);
    for (const x of [...pcs, ...ponsels]) {
      expect(Object.keys(x).sort()).toEqual(KUNCI_TAUTAN);
      for (const y of x.barisHitungs_on_tautanHitung as J[]) expect(Object.keys(y).sort()).toEqual(KUNCI_BARIS);
    }
    expect([...kunciSemua(d)].filter((x) => /hash|uid|perangkat/i.test(x))).toEqual([]);
    for (const toko of [CV, TOKO2]) expect((await galat(kueri(luar.dc, "HitungPc", { toko }))).message).toContain("BUKAN_ANGGOTA");
    tambahan = [seniorId, ponselId];
  });

  it("[rev 3.22] berlaku_sebelum through AksiLangsung: a kasir's sheet started on their own call, the senior's call since: TAUTAN_AREA_BENTROK naming it; nothing written", async () => {
    const [seniorId] = tambahan;
    const n = async () => Number((await k.query("SELECT count(*) AS n FROM tautan_hitung WHERE stok_opname_id = $1", [op])).rows[0].n);
    const sebelum = await n();
    const j = await langsung(kasir, "kirim_hitung_pc", { versi: 1, stok_opname_id: op, baris: [{ barang_id: EMU, qty: "0", area: "Gudang" }],
      berlaku_sebelum: { Gudang: tautan } });
    expect({ ok: j.ok, kode: j.kode }).toEqual({ ok: false, kode: "TAUTAN_AREA_BENTROK" });
    expect(rapi(j.rincian)).toEqual({ area: "Gudang", nama_penghitung: "Senior Uji", tautan_hitung_id: seniorId, dipakai_pada: expect.any(String) });
    expect(await n()).toBe(sebelum);
  });

  it("the owner's TautanOpname marks it diketikDiPc; a kasir is PERAN_TIDAK_BOLEH there", async () => {
    const t = ((await baca(pemilik, "TautanOpname", { toko: CV, opname: op })).vTautanHitungs as J[]).filter((x) => x.tautanHitungId === tautan)
      .map((x) => ({ ...x, area: json(x.area) }));
    expect(t).toMatchObject([{ namaPenghitung: "Kasir Uji", area: ["Gudang"], hitungUlang: false, ikatPonsel: false, jumlahBaris: 2,
      berlaku: false, dikirimDariPonselLain: false, diketikDiPc: true }]);
    expect((await galat(kueri(kasir.dc, "TautanOpname", { toko: CV, opname: op }))).message).toContain("PERAN_TIDAK_BOLEH");
  });

  it("[rev 3.21 review] with 58 links TautanOpname lists every one, newest first: the call that decides an area is on the owner's list", async () => {
    const id: string[] = [];
    for (let i = 0; i < 55; i++) {
      const j = await kirimPc(pemilik, op, [{ barang_id: EMU, qty: "0", area: "Toko", catatan: `Ulang ${i}` }]);
      expect(j.ok, JSON.stringify(j)).toBe(true);
      id.push(String(normalUuid(j.data.tautan_hitung_id)));
    }
    const penentu = (await k.query("SELECT DISTINCT tautan_hitung_id::text AS t FROM _baris_hitung_berlaku($1) WHERE area = 'Toko'", [op])).rows;
    expect(penentu).toEqual([{ t: id[54] }]);
    const t = (await baca(pemilik, "TautanOpname", { toko: CV, opname: op })).vTautanHitungs as J[];
    expect(t).toHaveLength(58);
    expect(t.map((x) => x.tautanHitungId)).toEqual([...id].reverse().concat(tambahan, tautan));
    expect(t[0]).toMatchObject({ tautanHitungId: id[54], diketikDiPc: true, namaPenghitung: "Pemilik Uji" });
  });

  it("a count closed for review ('ditutup') is still listed with its calls; once approved, neither is (no stock moves)", async () => {
    const stok0 = (await k.query("SELECT coalesce(sum(qty), 0)::text AS s FROM mutasi_stok WHERE barang_id = $1", [EMU])).rows[0].s;
    expect((await langsung(pemilik, "tutup_hitung_opname", { versi: 1, stok_opname_id: op, buka_lagi: false })).ok).toBe(true);
    const d = await hitungPc(kasir);
    expect((d.vStokOpnames as J[]).map((x) => [x.stokOpnameId, x.status])).toEqual([[op, "ditutup"]]);
    expect(await milik(kasir, tautan)).toHaveLength(1);
    const s = await langsung(pemilik, "setujui_opname", { versi: 1, stok_opname_id: op, tidak_dihitung: [], catatan: null });
    expect(s.ok, JSON.stringify(s)).toBe(true);
    expect((await hitungPc(kasir)).vStokOpnames).toEqual([]);
    expect(await milik(kasir, tautan)).toEqual([]);
    expect((await k.query("SELECT _status_opname($1) AS s", [op])).rows[0].s).toBe("disetujui");
    expect((await k.query("SELECT coalesce(sum(qty), 0)::text AS s FROM mutasi_stok WHERE barang_id = $1", [EMU])).rows[0].s).toBe(stok0);
    op = "";
  });

  it("a running count ('dibuka') is listed with its calls; once cancelled, neither is", async () => {
    const m = await langsung(pemilik, "mulai_opname", { versi: 1, jenis: "stok", lengkap: false, area: ["Gudang"], judul: `Opname PC batal ${TAG}`, catatan: null });
    expect(m.ok, JSON.stringify(m)).toBe(true);
    op = String(normalUuid(m.data.stok_opname.id));
    const j = await kirimPc(kasir, op, [{ barang_id: EMU, qty: "0", area: "Gudang" }]);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const id = String(normalUuid(j.data.tautan_hitung_id));
    expect(((await hitungPc(kasir)).vStokOpnames as J[]).map((x) => [x.stokOpnameId, x.status])).toEqual([[op, "dibuka"]]);
    expect(await milik(kasir, id)).toHaveLength(1);
    expect((await langsung(pemilik, "batalkan_opname", { versi: 1, stok_opname_id: op, alasan: `Batal ${TAG}` })).ok).toBe(true);
    expect((await hitungPc(kasir)).vStokOpnames).toEqual([]);
    expect(await milik(kasir, id)).toEqual([]);
    op = "";
  });
});
