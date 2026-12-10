// catat_coretax through the emulator ([rev 3.26] decision 298): the owner records a faktur nota's Coretax number
// through the app's routes (A: AksiLangsung, B: AjukanAksi), and a cashier is refused on both (PERAN_TIDAK_BOLEH,
// nothing written). [rev 3.27] (decision 299) The owner's read TugasCoretax (VTugasCoretax): its rows equal the
// view's SQL run on posdb, three tasks made here match rows written by hand, $selesai filters, paging is stable,
// only the owner reads, and the store in the variables bounds the rows.
// The faktur notas are sold here today (WIB, the real clock) on the CV, of an item of this file (made once on
// posdb, stocked by a purchase) to a faktur customer of this file (made once); Koreksi and Batalkan go through route
// A with approvals decided on the server route (jalur S, as the PIN function does). Store 2 cannot sell before its
// mulai_jual, so it has no task of its own here: its read is compared with the SQL and never holds a CV task.
// Every check compares with the database as it is, so rows of earlier runs do not matter. Every name and figure
// here is invented.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BRG, CV, KASIR, KONSULTAN, LUAR, PEMILIK, SENIOR, TOKO2, aksiOk } from "../../db/tests/isi-uji.ts";
import { isiStok } from "../../db/tests/jual-bantu.ts";
import { MUATAN, normalUuid } from "../../packages/kontrak/src/index.ts";
import { type Perangkat, galat, klienPosdb, kueri, masuk, mutasi, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let pemilik: Perangkat;
let kasir: Perangkat;
let senior: Perangkat;
let konsultan: Perangkat;
let luar: Perangkat;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
const TAG = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
let HARI = "";
const BARANG = { kode: "EMU-CTX-CV", nama: "Papan Uji Coretax", id: "", sj: "" };
const PLG_KODE = "EMU-CTX-PLG";
const SUPPLIER_NAMA = "CV Emu Uji Coretax";
let PLG = "";
let NOTA: J = {};

/** An action through route A (AksiLangsung); the answer envelope. The payload is checked by its zod schema first. */
const langsung = (p: Perangkat, aksi: string, muatan: unknown, kunci: string = randomUUID()) => {
  expect(MUATAN[aksi as keyof typeof MUATAN]?.safeParse(muatan).success, `zod ${aksi}`).toBe(true);
  return mutasi<{ hasil: { jawaban: J } }>(p.dc, "AksiLangsung", { aksi, toko: CV, kunci, muatan }).then((d) => d.hasil.jawaban);
};
/** The same through route B (AjukanAksi): the saved request's row, with its answer. */
const ajukan = (p: Perangkat, aksi: string, muatan: unknown, kunci: string = randomUUID()) => {
  expect(MUATAN[aksi as keyof typeof MUATAN]?.safeParse(muatan).success, `zod ${aksi}`).toBe(true);
  return mutasi<{ query: { permintaanAksi: { id: string; hasil: string; kode: string; jawaban: J } } }>(p.dc, "AjukanAksi",
    { aksi, toko: CV, kunci, muatan }).then((d) => d.query.permintaanAksi);
};
const ok = async (p: Perangkat, aksi: string, muatan: unknown): Promise<J> => {
  const j = await langsung(p, aksi, muatan);
  expect(j.ok, `${aksi} ${JSON.stringify(j)}`).toBe(true);
  return j.data;
};
const M = (lain: J = {}): J => ({ versi: 1, nota_id: NOTA.id, coretax_nomor: `0400${TAG}`.slice(0, 40), coretax_tanggal: HARI,
  coretax_status: "Approved", ...lain });
/** A faktur nota of one sheet sold today by the cashier on route A, paid by transfer (the total from HARGA_BERUBAH). */
async function jual(): Promise<J> {
  const nota = (total: number) => ({ versi: 1, jenis_nota: "faktur_pajak", pelanggan_id: PLG, tingkat_harga: null, persetujuan_tingkat_id: null,
    baris: [{ barang_id: BARANG.id, satuan_jual_id: BARANG.sj, qty: "1", harga_manual: null }], diskon_nota: null, ongkir: 0,
    persetujuan_ongkir_id: null, pembayaran: [{ metode: "transfer", jumlah: total, uang_diterima: null, referensi: null }],
    persetujuan_tempo_id: null, komisi: null, total_tampil: total, minta_cetak: false, salinan: null, perangkat: null, catatan: `Coretax ${TAG}` });
  const coba = await langsung(kasir, "simpan_nota", nota(1));
  expect(coba.kode, JSON.stringify(coba)).toBe("HARGA_BERUBAH");
  return (await ok(kasir, "simpan_nota", nota(coba.rincian.total))).nota;
}
const rows = async () => (await k.query(`SELECT jenis, coretax_nomor, coretax_status, dibuat_oleh, permintaan_aksi_id FROM kejadian_nota
  WHERE nota_id = $1 ORDER BY dibuat_pada, id`, [NOTA.id])).rows;

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, kasir, senior, konsultan, luar] = await Promise.all([masuk(PEMILIK), masuk(KASIR), masuk(SENIOR), masuk(KONSULTAN), masuk(LUAR)]);
  HARI = (await k.query("SELECT tanggal_wib(now())::text AS h")).rows[0].h;
  // the CV's first stock batch (4.6 step 4a, needed by a purchase), once on posdb
  if ((await k.query("SELECT 1 FROM batch_saldo_awal WHERE toko_id = $1 AND jenis = 'stok'", [CV])).rowCount === 0) await isiStok(k, CV, BRG.trip, "10", 150_000);
  // the item, the faktur customer and the supplier of this file, made once
  const b = await k.query(`SELECT b.id, s.id AS sj FROM barang b JOIN satuan_jual s ON s.barang_id = b.id WHERE b.toko_id = $1 AND b.kode = $2`,
    [CV, BARANG.kode]);
  if (b.rows[0]) {
    BARANG.id = b.rows[0].id; BARANG.sj = b.rows[0].sj;
  } else {
    const x = await ok(pemilik, "simpan_barang", { versi: 1, barang: { id: null, kode: BARANG.kode, nama: BARANG.nama, kategori: "Uji",
      satuan_dasar: "lembar" }, satuan: [{ id: null, satuan: "lembar", isi: "1" }] });
    BARANG.id = x.barang.id; BARANG.sj = x.satuan[0].id;
    await ok(pemilik, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: BARANG.sj, tingkat: "standar", harga: 60_000 },
      { satuan_jual_id: BARANG.sj, tingkat: "tukang", harga: 58_000 }, { satuan_jual_id: BARANG.sj, tingkat: "langganan", harga: 57_000 }] });
  }
  PLG = (await k.query("SELECT id FROM pelanggan WHERE kode = $1", [PLG_KODE])).rows[0]?.id
    ?? (await ok(pemilik, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: PLG_KODE, nama: "PT Emu Uji Coretax", jenis: "kontraktor",
      orang_badan: "badan", jenis_identitas: "npwp", nomor_identitas: "0123456789012345", alamat: "Jl. Emu Uji 9",
      jenis_nota_biasa: "faktur_pajak" } })).pelanggan.id;
  const supplier = (await k.query("SELECT id FROM supplier WHERE nama = $1", [SUPPLIER_NAMA])).rows[0]?.id
    ?? (await ok(pemilik, "simpan_supplier", { versi: 1, supplier: { id: null, nama: SUPPLIER_NAMA, pkp: false, harga_termasuk_ppn: false,
      tempo_hari: 30 } })).supplier.id;
  // stock in: a purchase on tempo of ten sheets (the notas of this file, their replacements)
  const beli = { versi: 1, supplier_id: supplier, nomor_nota: `EMU-CTX-${TAG}`, tanggal_nota: HARI, tanggal_terima: HARI, cara_bayar: "tempo",
    harga_termasuk_ppn: false, total_tampil: 300_000, catatan: null,
    baris: [{ barang_id: BARANG.id, satuan_jual_id: BARANG.sj, qty: "10", harga_satuan: 30_000 }] };
  let jb = await langsung(pemilik, "simpan_pembelian", beli);
  if (jb.kode === "TOTAL_BEDA") jb = await langsung(pemilik, "simpan_pembelian", { ...beli, total_tampil: jb.rincian.total });
  expect(jb.ok, JSON.stringify(jb)).toBe(true);
  NOTA = await jual();
}, 180_000);
afterAll(async () => {
  await Promise.all([pemilik, kasir, senior, konsultan, luar].map((p) => p?.tutup()));
  await k?.end();
});

describe("catat_coretax through the app's routes", () => {
  it("the cashier is refused on route B (PERAN_TIDAK_BOLEH, a daftar_galat row) and on route A; nothing is written", async () => {
    const s = await ajukan(kasir, "catat_coretax", M());
    expect(s).toMatchObject({ hasil: "ditolak", kode: "PERAN_TIDAK_BOLEH" });
    expect(s.jawaban).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { toko_id: CV, peran: "kasir", aksi: "catat_coretax" } });
    const g = await k.query("SELECT kode, uid FROM daftar_galat WHERE id = $1", [s.jawaban.ref_galat]);
    expect(g.rows).toEqual([{ kode: "PERAN_TIDAK_BOLEH", uid: KASIR }]);
    expect(await langsung(kasir, "catat_coretax", M())).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    expect(await rows()).toEqual([]);
  });

  it("the owner records on route B: ok, tugas_coretax false, one 'coretax' row by the owner, the request on jalur B", async () => {
    const kunci = randomUUID();
    const s = await ajukan(pemilik, "catat_coretax", M({ coretax_status: " Approved " }), kunci);
    expect(s).toMatchObject({ hasil: "ok", kode: "OK" });
    expect(s.jawaban).toMatchObject({ ok: true, kunci, ulangan: false, data: { kejadian_nota: { id: expect.any(String) }, tugas_coretax: false } });
    const r = await k.query("SELECT jalur, uid_pemanggil FROM permintaan_aksi WHERE id = $1", [normalUuid(s.id)]);
    expect(r.rows).toEqual([{ jalur: "B", uid_pemanggil: PEMILIK }]);
    expect(await rows()).toEqual([{ jenis: "coretax", coretax_nomor: M().coretax_nomor, coretax_status: "Approved", dibuat_oleh: PEMILIK,
      permintaan_aksi_id: normalUuid(s.id) }]);
    const id = (await k.query("SELECT id FROM kejadian_nota WHERE nota_id = $1 AND jenis = 'coretax'", [NOTA.id])).rows[0].id;
    expect(s.jawaban.data.kejadian_nota.id).toBe(id);
  });

  it("the owner records again on route A: a second row, the status 'dibatalkan' in one spelling", async () => {
    const j = await langsung(pemilik, "catat_coretax", M({ coretax_status: "DIBATALKAN" }));
    expect(j).toMatchObject({ ok: true, data: { tugas_coretax: false } });
    expect((await rows()).map((x) => x.coretax_status)).toEqual(["Approved", "dibatalkan"]);
  });
});

// ---- [rev 3.27] (decision 299) the read TugasCoretax ---------------------------------------------------------

const SKEMA = readFileSync(new URL("../../dataconnect/schema/schema.gql", import.meta.url), "utf8");
const sqlView = (nama: string) => new RegExp(`type ${nama} @view\\(sql: """([\\s\\S]*?)"""\\)`).exec(SKEMA)![1]!;
/** SQL Connect answers a UUID as 32 hex digits: every such string in a read, dashed (kontrak normalUuid). */
const rapi = <T>(x: T): T => JSON.parse(JSON.stringify(x), (_k, v) => (typeof v === "string" && /^[0-9a-f]{32}$/i.test(v) ? normalUuid(v) : v));
/** A Timestamp as whole microseconds since 1970 (text), from the ISO text SQL Connect answers. */
const mikro = (s: string | null): string | null => {
  if (s === null) return null;
  const m = /^(.*T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/.exec(s);
  if (!m) throw new Error(`not a timestamp: ${s}`);
  return (BigInt(Date.parse(`${m[1]}${m[3]}`)) * 1000n + BigInt((m[2] ?? "").padEnd(6, "0").slice(0, 6))).toString();
};
const MIKRO = (kolom: string) => `(extract(epoch FROM ${kolom}) * 1000000)::bigint::text`;
const teks = (x: unknown) => (x === null || x === undefined ? null : String(x));
const KOLOM = ["coretaxNomor", "coretaxStatus", "coretaxTanggal", "dibukaPada", "jenisEfektif", "jenisTugas", "nomor", "notaId",
  "notaPenggantiId", "notaPenggantiNomor", "notaTujuanId", "notaTujuanNomor", "pelangganId", "pembeliNama", "selesai", "selesaiPada",
  "tanggal", "total", "tugasId"];

/** A TugasCoretax row in the shape of tugasDb. */
const bentuk = (x: J): J => ({ tugas_id: x.tugasId, nota_id: x.notaId, nomor: x.nomor, tanggal: x.tanggal, total: teks(x.total),
  pelanggan_id: x.pelangganId, pembeli_nama: x.pembeliNama, jenis_tugas: x.jenisTugas, jenis_efektif: x.jenisEfektif,
  dibuka_pada: mikro(x.dibukaPada), coretax_nomor: x.coretaxNomor, coretax_tanggal: x.coretaxTanggal, coretax_status: x.coretaxStatus,
  nota_pengganti_id: x.notaPenggantiId, nota_pengganti_nomor: x.notaPenggantiNomor, nota_tujuan_id: x.notaTujuanId,
  nota_tujuan_nomor: x.notaTujuanNomor, selesai: x.selesai, selesai_pada: mikro(x.selesaiPada) });
/** The rows TugasCoretax must give for `toko` (and `selesai` when given), from the view's SQL on posdb, in the read's order. */
async function tugasDb(toko: string, selesai?: boolean): Promise<J[]> {
  return (await k.query(`SELECT v.tugas_id, v.nota_id, v.nomor, v.tanggal::text AS tanggal, v.total::text AS total, v.pelanggan_id,
      v.pembeli_nama, v.jenis_tugas, v.jenis_efektif, ${MIKRO("v.dibuka_pada")} AS dibuka_pada, v.coretax_nomor,
      v.coretax_tanggal::text AS coretax_tanggal, v.coretax_status, v.nota_pengganti_id, v.nota_pengganti_nomor, v.nota_tujuan_id,
      v.nota_tujuan_nomor, v.selesai, CASE WHEN v.selesai_pada IS NULL THEN NULL ELSE ${MIKRO("v.selesai_pada")} END AS selesai_pada
    FROM (${sqlView("VTugasCoretax")}) v WHERE v.toko_id = $1 AND ($2::boolean IS NULL OR v.selesai = $2)
    ORDER BY v.selesai ASC, v.dibuka_pada DESC, v.tugas_id ASC`, [toko, selesai ?? null])).rows;
}
const tugas = async (p: Perangkat, v: J): Promise<J[]> => rapi((await kueri<J>(p.dc, "TugasCoretax", v)).vTugasCoretaxes as J[]);
/** Every page of the read (batas `n`), until a short page. */
async function semuaHalaman(v: J, n: number): Promise<J[]> {
  const hasil: J[] = [];
  for (let lewati = 0; ; lewati += n) {
    const h = await tugas(pemilik, { ...v, batas: n, lewati });
    hasil.push(...h);
    if (h.length < n) return hasil;
  }
}

describe("TugasCoretax (the owner's Coretax tasks)", () => {
  /** The three tasks made here: open pembatalan, done pembatalan, open pengganti. */
  const T: Record<"batal" | "selesai" | "ganti", { nota: J; pengganti?: J; tugas: string; dibuka: string }> = {} as never;
  /** An approval asked by the cashier on route A and decided by the owner on the server route (jalur S). */
  async function setujui(jenis: string, nota: string, rincian: J): Promise<string> {
    const id = (await ok(kasir, "minta_persetujuan", { versi: 1, jenis_aksi: jenis, nota_id: nota, alasan: `Uji tugas ${TAG}`, rincian }))
      .permintaan_persetujuan.id as string;
    await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir" }, { jalur: "S" });
    return id;
  }
  async function batalkan(nota: J): Promise<void> {
    const s = await setujui("batalkan", nota.id, {});
    await ok(kasir, "batalkan_nota", { versi: 1, nota_id: nota.id, alasan: `Batal uji ${TAG}`, persetujuan_id: s,
      pengembalian: { metode: "transfer", referensi: `TRF-${TAG}` } });
  }
  const catat = (nota: J, status = "Approved", nomor = `0400${TAG}`) => ok(pemilik, "catat_coretax", { versi: 1, nota_id: nota.id,
    coretax_nomor: nomor.slice(0, 40), coretax_tanggal: HARI, coretax_status: status });
  const tugasNota = async (nota: string) => (await k.query(`SELECT id, ${MIKRO("dibuat_pada")} AS dibuka FROM kejadian_nota
    WHERE nota_id = $1 AND jenis = 'tugas_coretax'`, [nota])).rows[0] as { id: string; dibuka: string };
  const ambil = (r: J[], tugasId: string) => r.find((x) => x.tugas_id === tugasId);

  beforeAll(async () => {
    // open 'perlu_pembatalan': recorded, then cancelled
    const a = await jual();
    await catat(a);
    await batalkan(a);
    T.batal = { nota: a, ...(await tugasNota(a.id).then((x) => ({ tugas: x.id, dibuka: x.dibuka }))) };
    // done 'perlu_pembatalan': cancelled first, then recorded (the task from catat_coretax), then recorded 'dibatalkan'
    const b = await jual();
    await batalkan(b);
    expect((await catat(b)).tugas_coretax).toBe(true);
    await catat(b, "DIBATALKAN");
    T.selesai = { nota: b, ...(await tugasNota(b.id).then((x) => ({ tugas: x.id, dibuka: x.dibuka }))) };
    // open 'perlu_pengganti': recorded, then corrected into another faktur nota
    const c = await jual();
    await catat(c);
    const pengganti = (total: number) => ({ jenis_nota: "faktur_pajak", pelanggan_id: PLG, tingkat_harga: null, persetujuan_tingkat_id: null,
      baris: [{ barang_id: BARANG.id, satuan_jual_id: BARANG.sj, qty: "1", harga_manual: null }], diskon_nota: null, ongkir: 0,
      persetujuan_ongkir_id: null, persetujuan_tempo_id: null, komisi: null, total_tampil: total, minta_cetak: false, salinan: null,
      perangkat: null, catatan: `Koreksi ${TAG}` });
    const s = await setujui("koreksi", c.id, { pengganti: { total_tampil: Number(c.total) } });
    const kor = await ok(kasir, "koreksi_nota", { versi: 1, nota_id: c.id, alasan: `Koreksi uji ${TAG}`, persetujuan_id: s,
      pengganti: pengganti(Number(c.total)), selisih: null });
    expect(kor.tugas_coretax).toBe(true);
    T.ganti = { nota: c, pengganti: kor.nota_baru, ...(await tugasNota(c.id).then((x) => ({ tugas: x.id, dibuka: x.dibuka }))) };
  }, 180_000);

  it("gives exactly the view's rows of the store, open first then newest, with every field", async () => {
    const r = await tugas(pemilik, { toko: CV, batas: 5000, lewati: 0 });
    expect(Object.keys(r[0]!).sort()).toEqual(KOLOM);
    expect(r.map(bentuk)).toEqual(await tugasDb(CV));
  });

  it("the three tasks made here, as written by hand", async () => {
    const r = (await tugas(pemilik, { toko: CV, batas: 5000, lewati: 0 })).map(bentuk);
    const umum = (t: (typeof T)["batal"]) => ({ tugas_id: t.tugas, nota_id: t.nota.id, nomor: t.nota.nomor, tanggal: HARI,
      total: String(t.nota.total), pelanggan_id: PLG, pembeli_nama: "PT Emu Uji Coretax", dibuka_pada: t.dibuka,
      coretax_nomor: `0400${TAG}`.slice(0, 40), coretax_tanggal: HARI });
    expect(ambil(r, T.batal.tugas)).toEqual({ ...umum(T.batal), jenis_tugas: "perlu_pembatalan", jenis_efektif: "perlu_pembatalan",
      coretax_status: "Approved", nota_pengganti_id: null, nota_pengganti_nomor: null, nota_tujuan_id: T.batal.nota.id,
      nota_tujuan_nomor: T.batal.nota.nomor, selesai: false, selesai_pada: null });
    const tutup = (await k.query(`SELECT ${MIKRO("dibuat_pada")} AS w FROM kejadian_nota WHERE nota_id = $1 AND jenis = 'coretax'
      AND coretax_status = 'dibatalkan'`, [T.selesai.nota.id])).rows[0].w;
    expect(ambil(r, T.selesai.tugas)).toEqual({ ...umum(T.selesai), jenis_tugas: "perlu_pembatalan", jenis_efektif: "perlu_pembatalan",
      coretax_status: "dibatalkan", nota_pengganti_id: null, nota_pengganti_nomor: null, nota_tujuan_id: T.selesai.nota.id,
      nota_tujuan_nomor: T.selesai.nota.nomor, selesai: true, selesai_pada: tutup });
    expect(ambil(r, T.ganti.tugas)).toEqual({ ...umum(T.ganti), jenis_tugas: "perlu_pengganti", jenis_efektif: "perlu_pengganti",
      coretax_status: "Approved", nota_pengganti_id: T.ganti.pengganti!.id, nota_pengganti_nomor: T.ganti.pengganti!.nomor,
      nota_tujuan_id: T.ganti.pengganti!.id, nota_tujuan_nomor: T.ganti.pengganti!.nomor, selesai: false, selesai_pada: null });
    // the order: every open row before every done row
    const urut = r.map((x) => x.selesai);
    expect(urut).toEqual([...urut].sort((a, b) => Number(a) - Number(b)));
  });

  it("$selesai false gives the open rows, true the done rows, and left out both", async () => {
    const buka = (await tugas(pemilik, { toko: CV, selesai: false, batas: 5000, lewati: 0 })).map(bentuk);
    const tutup = (await tugas(pemilik, { toko: CV, selesai: true, batas: 5000, lewati: 0 })).map(bentuk);
    expect(buka).toEqual(await tugasDb(CV, false));
    expect(tutup).toEqual(await tugasDb(CV, true));
    expect(buka.map((x) => x.tugas_id)).toEqual(expect.arrayContaining([T.batal.tugas, T.ganti.tugas]));
    expect(tutup.map((x) => x.tugas_id)).toContain(T.selesai.tugas);
    expect([...buka, ...tutup]).toEqual(await tugasDb(CV));
  });

  it("paging: pages of 1 and of 2 put together are the whole list, in the same order", async () => {
    const semua = (await tugas(pemilik, { toko: CV, batas: 5000, lewati: 0 })).map(bentuk);
    expect((await semuaHalaman({ toko: CV }, 1)).map(bentuk)).toEqual(semua);
    expect((await semuaHalaman({ toko: CV }, 2)).map(bentuk)).toEqual(semua);
  });

  it("store 2's read is store 2's rows only: none of the CV's tasks", async () => {
    const r = (await tugas(pemilik, { toko: TOKO2, batas: 5000, lewati: 0 })).map(bentuk);
    expect(r).toEqual(await tugasDb(TOKO2));
    const cv = new Set((await tugasDb(CV)).map((x) => x.tugas_id));
    expect(r.filter((x) => cv.has(x.tugas_id))).toEqual([]);
  });

  it("only the owner reads: a kasir_senior, a kasir and a konsultan are PERAN_TIDAK_BOLEH; a stranger BUKAN_ANGGOTA", async () => {
    const v = { toko: CV, batas: 10, lewati: 0 };
    for (const p of [senior, kasir, konsultan]) expect((await galat(kueri(p.dc, "TugasCoretax", v))).message).toContain("PERAN_TIDAK_BOLEH");
    expect((await galat(kueri(luar.dc, "TugasCoretax", v))).message).toContain("BUKAN_ANGGOTA");
    // a CV cashier asking with store 2's id is no member there
    expect((await galat(kueri(kasir.dc, "TugasCoretax", { ...v, toko: TOKO2 }))).message).toContain("BUKAN_ANGGOTA");
  });
});
