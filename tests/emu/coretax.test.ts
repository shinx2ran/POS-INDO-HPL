// catat_coretax through the emulator ([rev 3.26] decision 298): the owner records a faktur nota's Coretax number
// through the app's routes (A: AksiLangsung, B: AjukanAksi), and a cashier is refused on both (PERAN_TIDAK_BOLEH,
// nothing written). The faktur nota is sold here today (WIB, the real clock) on the CV, of an item of this file
// (made once on posdb, stocked by a purchase) to a faktur customer of this file (made once). Every check compares
// with the database as it is, so rows of earlier runs do not matter. Every name and figure here is invented.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BRG, CV, KASIR, PEMILIK } from "../../db/tests/isi-uji.ts";
import { isiStok } from "../../db/tests/jual-bantu.ts";
import { MUATAN, normalUuid } from "../../packages/kontrak/src/index.ts";
import { type Perangkat, klienPosdb, masuk, mutasi, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let pemilik: Perangkat;
let kasir: Perangkat;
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
const rows = async () => (await k.query(`SELECT jenis, coretax_nomor, coretax_status, dibuat_oleh, permintaan_aksi_id FROM kejadian_nota
  WHERE nota_id = $1 ORDER BY dibuat_pada, id`, [NOTA.id])).rows;

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, kasir] = await Promise.all([masuk(PEMILIK), masuk(KASIR)]);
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
  // stock in: a purchase on tempo of one sheet
  const beli = { versi: 1, supplier_id: supplier, nomor_nota: `EMU-CTX-${TAG}`, tanggal_nota: HARI, tanggal_terima: HARI, cara_bayar: "tempo",
    harga_termasuk_ppn: false, total_tampil: 30_000, catatan: null,
    baris: [{ barang_id: BARANG.id, satuan_jual_id: BARANG.sj, qty: "1", harga_satuan: 30_000 }] };
  let jb = await langsung(pemilik, "simpan_pembelian", beli);
  if (jb.kode === "TOTAL_BEDA") jb = await langsung(pemilik, "simpan_pembelian", { ...beli, total_tampil: jb.rincian.total });
  expect(jb.ok, JSON.stringify(jb)).toBe(true);
  // the faktur nota, sold today by the cashier, paid by transfer
  const nota = (total: number) => ({ versi: 1, jenis_nota: "faktur_pajak", pelanggan_id: PLG, tingkat_harga: null, persetujuan_tingkat_id: null,
    baris: [{ barang_id: BARANG.id, satuan_jual_id: BARANG.sj, qty: "1", harga_manual: null }], diskon_nota: null, ongkir: 0,
    persetujuan_ongkir_id: null, pembayaran: [{ metode: "transfer", jumlah: total, uang_diterima: null, referensi: null }],
    persetujuan_tempo_id: null, komisi: null, total_tampil: total, minta_cetak: false, salinan: null, perangkat: null, catatan: `Coretax ${TAG}` });
  const coba = await langsung(kasir, "simpan_nota", nota(1));
  expect(coba.kode, JSON.stringify(coba)).toBe("HARGA_BERUBAH");
  NOTA = (await ok(kasir, "simpan_nota", nota(coba.rincian.total))).nota;
}, 180_000);
afterAll(async () => {
  await Promise.all([pemilik, kasir].map((p) => p?.tutup()));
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
