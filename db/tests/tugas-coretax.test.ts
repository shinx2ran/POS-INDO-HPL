// [rev 3.27] (decision 299) VTugasCoretax: the owner's Coretax tasks with "open or done" decided by the database
// (2.3.17 with decisions 298 and 299). One row per 'tugas_coretax' row; the stored kind and the kind Coretax needs
// now (the replacement chain); the nota whose 'coretax' row closes it; done by state only. Covered: both kinds,
// open and done; both call orders of decision 298; Koreksi into an eceran nota; a chain of two Koreksi (the middle
// nota recorded or not); a chain ending in Batalkan or in an eceran nota; the old nota's newest 'coretax' row among
// several (ties on dibuat_pada by id); the two stores never mixing. The expected rows are written by hand from the
// actions' answers, not from the view's SQL. Every name and number here is invented.
import { readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, SJ, TGL1, TOKO2, W0, aksi, aksiOk, isiUji, kunciBaru, type Jawaban } from "./isi-uji.ts";
import { type NotaUji, isiStok, muatanNota, simpanNota } from "./jual-bantu.ts";

let db: DbUji;
let k: pg.Client;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

const SKEMA = readFileSync(new URL("../../dataconnect/schema/schema.gql", import.meta.url), "utf8");
const sqlView = (nama: string) => new RegExp(`type ${nama} @view\\(sql: """([\\s\\S]*?)"""\\)`).exec(SKEMA)![1]!;

/** A time on the CV's day 2027-01-05 (WIB), and on store 2's day 2027-03-02. */
const jam = (j: string) => ({ waktu: `2027-01-05T${j}:00+07:00` });
const jamT2 = (j: string) => ({ waktu: `2027-03-02T${j}:00+07:00` });
/** The instant of jam(j), as the database returns a timestamptz. */
const saat = (j: string) => new Date(`2027-01-05T${j}:00+07:00`);

let PLG_FAKTUR = "";
const notaUji = (toko: string, jenis: "eceran" | "faktur_pajak"): NotaUji => ({ jenis_nota: jenis,
  pelanggan_id: jenis === "faktur_pajak" ? PLG_FAKTUR : null, bayar: "transfer",
  baris: toko === CV ? [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1" }]
    : [{ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "1" }] });
/** The selling, asking and approving user of a store: the CV's cashier asks and its owner decides; store 2 has only its owner. */
const kasirDi = (toko: string) => (toko === CV ? KASIR : PEMILIK);
const jual = async (jenis: "eceran" | "faktur_pajak", opsi: J, toko = CV): Promise<J> => {
  const j = await simpanNota(k, kasirDi(toko), toko, notaUji(toko, jenis), opsi);
  if (!j.ok) throw new Error(`simpan_nota: ${j.kode} ${JSON.stringify(j.rincian)}`);
  return j.data.nota;
};
const catat = async (nota: string, opsi: J, lain: J = {}, toko = CV): Promise<Jawaban> => {
  const j = await aksi(k, PEMILIK, toko, "catat_coretax", { versi: 1, nota_id: nota, coretax_nomor: "04002700000001",
    coretax_tanggal: toko === CV ? TGL1 : "2027-03-02", coretax_status: "Approved", ...lain }, opsi);
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return j;
};
async function setujui(jenis: string, notaId: string, rincian: J, opsi: J, toko = CV): Promise<string> {
  const m = await aksiOk(k, kasirDi(toko), toko, "minta_persetujuan", { versi: 1, jenis_aksi: jenis, nota_id: notaId, alasan: "Uji tugas",
    rincian }, opsi);
  const id = m.data.permintaan_persetujuan.id as string;
  await aksiOk(k, PEMILIK, toko, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir" }, opsi);
  return id;
}
/** A full Batalkan of a nota paid by transfer. */
async function batalkan(nota: J, opsi: J, toko = CV): Promise<Jawaban> {
  const s = await setujui("batalkan", nota.id, {}, opsi, toko);
  const j = await aksi(k, kasirDi(toko), toko, "batalkan_nota", { versi: 1, nota_id: nota.id, alasan: "Batal uji", persetujuan_id: s,
    pengembalian: { metode: "transfer", referensi: "TRF-TGS-B" } }, opsi);
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return j;
}
/** A full Koreksi of `lama` (paid in full by transfer) into a nota of `jenis`; returns the answer (data.nota_baru). */
async function koreksi(lama: J, jenis: "eceran" | "faktur_pajak", opsi: J, toko = CV): Promise<Jawaban> {
  const pengganti = (total: number): J => {
    const { versi: _v, pembayaran: _p, ...p } = muatanNota(notaUji(toko, jenis), total);
    return p;
  };
  const coba = await aksi(k, kasirDi(toko), toko, "koreksi_nota", { versi: 1, nota_id: lama.id, alasan: "Uji", persetujuan_id: kunciBaru(),
    pengganti: pengganti(1), selisih: null }, opsi);
  expect(coba.kode, JSON.stringify(coba)).toBe("HARGA_BERUBAH");
  const total = Number(coba.rincian.total);
  // [rev 3.56] the request carries the replacement as the till sends it: the approval is for that customer
  const s = await setujui("koreksi", lama.id, { pengganti: pengganti(total) }, opsi, toko);
  const selisih = total === Number(lama.total) ? null : { metode: "transfer", referensi: "TRF-TGS-K" };
  const j = await aksi(k, kasirDi(toko), toko, "koreksi_nota", { versi: 1, nota_id: lama.id, alasan: "Koreksi uji", persetujuan_id: s,
    pengganti: pengganti(total), selisih }, opsi);
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return j;
}

/** The view's rows of the old nota `nota`, whole. */
const baris = async (nota: string): Promise<J[]> =>
  (await k.query(`SELECT v.* FROM (${sqlView("VTugasCoretax")}) v WHERE v.nota_id = $1 ORDER BY v.tugas_id`, [nota])).rows;
/** The one row of `nota`, in the short shape of the checks below. */
async function satu(nota: string): Promise<J> {
  const r = await baris(nota);
  expect(r).toHaveLength(1);
  const x = r[0]!;
  return { jenis_tugas: x.jenis_tugas, jenis_efektif: x.jenis_efektif, tujuan: x.nota_tujuan_id, pengganti: x.nota_pengganti_id,
    selesai: x.selesai, selesai_pada: x.selesai_pada };
}
/** The task row of `nota` as stored (id and dibuat_pada). */
const tugasDb = async (nota: string) => (await k.query(`SELECT id, dibuat_pada, coretax_status FROM kejadian_nota
  WHERE nota_id = $1 AND jenis = 'tugas_coretax'`, [nota])).rows;

beforeAll(async () => {
  db = await isiUji("tugas_coretax");
  k = db.klien;
  await isiStok(k, CV, BRG.trip, "200", 80000);
  await isiStok(k, TOKO2, BRG.cat, "20", 200000);
  await aksiOk(k, PEMILIK, TOKO2, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2027-03-01", pkp: true }, { waktu: W0 });
  PLG_FAKTUR = (await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: "PLG-UJI-TGS",
    nama: "PT Uji Tugas Coretax", jenis: "kontraktor", orang_badan: "badan", jenis_identitas: "npwp", nomor_identitas: "0123456789012345",
    alamat: "Jl. Uji Tugas 3", jenis_nota_biasa: "faktur_pajak" } }, { waktu: W0 })).data.pelanggan.id;
}, 120_000);
afterAll(async () => {
  await db?.tutup();
});

describe("VTugasCoretax: one row per task, its columns", () => {
  it("a recorded faktur cancelled: every column of the row, open until the old nota is recorded 'dibatalkan'", async () => {
    const n = await jual("faktur_pajak", jam("09:00"));
    await catat(n.id, jam("09:01"), { coretax_nomor: "04002700000101" });
    await batalkan(n, jam("09:02"));
    const [t] = await tugasDb(n.id);
    const harap = { toko_id: CV, tugas_id: t.id, nota_id: n.id, nomor: n.nomor, tanggal: TGL1, total: String(n.total),
      pelanggan_id: PLG_FAKTUR, pembeli_nama: "PT Uji Tugas Coretax", jenis_tugas: "perlu_pembatalan", jenis_efektif: "perlu_pembatalan",
      dibuka_pada: saat("09:02"), coretax_nomor: "04002700000101", coretax_tanggal: TGL1, coretax_status: "Approved",
      nota_pengganti_id: null, nota_pengganti_nomor: null, nota_tujuan_id: n.id, nota_tujuan_nomor: n.nomor, selesai: false, selesai_pada: null };
    const pakai = async () => (await k.query(`SELECT v.toko_id, v.tugas_id, v.nota_id, v.nomor, v.tanggal::text AS tanggal,
      v.total::text AS total, v.pelanggan_id, v.pembeli_nama, v.jenis_tugas, v.jenis_efektif, v.dibuka_pada, v.coretax_nomor,
      v.coretax_tanggal::text AS coretax_tanggal, v.coretax_status, v.nota_pengganti_id, v.nota_pengganti_nomor, v.nota_tujuan_id,
      v.nota_tujuan_nomor, v.selesai, v.selesai_pada FROM (${sqlView("VTugasCoretax")}) v WHERE v.nota_id = $1`, [n.id])).rows;
    expect(await pakai()).toEqual([harap]);
    // another record that is not 'dibatalkan' leaves it open and becomes the newest
    await catat(n.id, jam("09:03"), { coretax_nomor: "04002700000102", coretax_status: "Menunggu" });
    expect(await pakai()).toEqual([{ ...harap, coretax_nomor: "04002700000102", coretax_status: "Menunggu" }]);
    // the closing record, in any letter case (stored as 'dibatalkan')
    await catat(n.id, jam("09:04"), { coretax_status: "DIBATALKAN" });
    expect(await pakai()).toEqual([{ ...harap, coretax_nomor: "04002700000001", coretax_status: "dibatalkan", selesai: true,
      selesai_pada: saat("09:04") }]);
    // [rev 3.27] (decision 299) the newest row decides: a later record with another status reopens it (the owner's
    // correction of a wrongly typed 'dibatalkan'), and a later 'dibatalkan' closes it again at that row's time
    await catat(n.id, jam("09:05"), { coretax_status: "Approved" });
    expect(await pakai()).toEqual([{ ...harap, coretax_nomor: "04002700000001", coretax_status: "Approved" }]);
    await catat(n.id, jam("09:06"), { coretax_status: "dibatalkan" });
    expect(await pakai()).toEqual([{ ...harap, coretax_nomor: "04002700000001", coretax_status: "dibatalkan", selesai: true,
      selesai_pada: saat("09:06") }]);
  });

  it("the newest 'coretax' row is by dibuat_pada, then by id when two share the time", async () => {
    const n = await jual("faktur_pajak", jam("09:10"));
    const a = await catat(n.id, jam("09:11"), { coretax_nomor: "04002700000111" });
    const b = await catat(n.id, jam("09:11"), { coretax_nomor: "04002700000112" });
    await batalkan(n, jam("09:12"));
    const terbesar = [a, b].map((x) => x.data.kejadian_nota.id as string).sort().at(-1);
    const nomor = terbesar === a.data.kejadian_nota.id ? "04002700000111" : "04002700000112";
    expect((await baris(n.id)).map((x) => x.coretax_nomor)).toEqual([nomor]);
  });

  it("every task row has exactly one view row; a nota without a task has none", async () => {
    const n = await jual("faktur_pajak", jam("09:20"));
    await catat(n.id, jam("09:21"));
    expect(await baris(n.id)).toEqual([]);
    const t = (await k.query("SELECT count(*)::int AS n FROM kejadian_nota WHERE jenis = 'tugas_coretax'")).rows[0].n;
    const v = (await k.query(`SELECT count(*)::int AS n, count(DISTINCT tugas_id)::int AS d FROM (${sqlView("VTugasCoretax")}) v`)).rows[0];
    expect(v).toEqual({ n: t, d: t });
  });
});

describe("VTugasCoretax: the kinds and when each is done", () => {
  it("Koreksi into another faktur: perlu_pengganti on the replacement; a 'dibatalkan' row on the old nota does not close it", async () => {
    const n = await jual("faktur_pajak", jam("10:00"));
    await catat(n.id, jam("10:01"));
    const n1 = (await koreksi(n, "faktur_pajak", jam("10:02"))).data.nota_baru;
    const buka = { jenis_tugas: "perlu_pengganti", jenis_efektif: "perlu_pengganti", tujuan: n1.id, pengganti: n1.id, selesai: false,
      selesai_pada: null };
    expect(await satu(n.id)).toEqual(buka);
    await catat(n.id, jam("10:03"), { coretax_status: "dibatalkan" });
    expect(await satu(n.id)).toEqual(buka);
    await catat(n1.id, jam("10:04"), { coretax_nomor: "04002700000201" });
    expect(await satu(n.id)).toEqual({ ...buka, selesai: true, selesai_pada: saat("10:04") });
    expect((await baris(n.id))[0]!.nota_pengganti_nomor).toBe(n1.nomor);
  });

  it("Koreksi into an eceran nota: perlu_pembatalan, closed by 'dibatalkan' on the old nota", async () => {
    const n = await jual("faktur_pajak", jam("10:10"));
    await catat(n.id, jam("10:11"));
    const n1 = (await koreksi(n, "eceran", jam("10:12"))).data.nota_baru;
    const buka = { jenis_tugas: "perlu_pembatalan", jenis_efektif: "perlu_pembatalan", tujuan: n.id, pengganti: n1.id, selesai: false,
      selesai_pada: null };
    expect(await satu(n.id)).toEqual(buka);
    await catat(n.id, jam("10:13"), { coretax_status: "Dibatalkan" });
    expect(await satu(n.id)).toEqual({ ...buka, selesai: true, selesai_pada: saat("10:13") });
  });

  it("decision 298, the other order: Batalkan first, then recorded (the task from catat_coretax), then 'dibatalkan'", async () => {
    const n = await jual("faktur_pajak", jam("10:20"));
    await batalkan(n, jam("10:21"));
    expect(await baris(n.id)).toEqual([]);
    await catat(n.id, jam("10:22"));
    const buka = { jenis_tugas: "perlu_pembatalan", jenis_efektif: "perlu_pembatalan", tujuan: n.id, pengganti: null, selesai: false,
      selesai_pada: null };
    expect(await satu(n.id)).toEqual(buka);
    expect((await baris(n.id))[0]!.dibuka_pada).toEqual(saat("10:22"));
    await catat(n.id, jam("10:23"), { coretax_status: "dibatalkan" });
    expect(await satu(n.id)).toEqual({ ...buka, selesai: true, selesai_pada: saat("10:23") });
  });

  it("decision 298, the other order: Koreksi into a faktur first, then the old nota recorded, then the replacement", async () => {
    const n = await jual("faktur_pajak", jam("10:30"));
    const n1 = (await koreksi(n, "faktur_pajak", jam("10:31"))).data.nota_baru;
    await catat(n.id, jam("10:32"));
    const buka = { jenis_tugas: "perlu_pengganti", jenis_efektif: "perlu_pengganti", tujuan: n1.id, pengganti: n1.id, selesai: false,
      selesai_pada: null };
    expect(await satu(n.id)).toEqual(buka);
    await catat(n1.id, jam("10:33"));
    expect(await satu(n.id)).toEqual({ ...buka, selesai: true, selesai_pada: saat("10:33") });
  });

  it("decision 298, the other order: Koreksi into an eceran nota first, then the old nota recorded", async () => {
    const n = await jual("faktur_pajak", jam("10:40"));
    const n1 = (await koreksi(n, "eceran", jam("10:41"))).data.nota_baru;
    await catat(n.id, jam("10:42"));
    expect(await satu(n.id)).toEqual({ jenis_tugas: "perlu_pembatalan", jenis_efektif: "perlu_pembatalan", tujuan: n.id, pengganti: n1.id,
      selesai: false, selesai_pada: null });
  });

  it("perlu_pembatalan: the newest 'coretax' row of the old nota decides (by dibuat_pada, then id), not any 'dibatalkan' row", async () => {
    const n = await jual("faktur_pajak", jam("10:45"));
    await catat(n.id, jam("10:46"));
    await batalkan(n, jam("10:47"));
    await catat(n.id, jam("10:48"), { coretax_status: "dibatalkan" });
    const tutup = { jenis_tugas: "perlu_pembatalan", jenis_efektif: "perlu_pembatalan", tujuan: n.id, pengganti: null, selesai: true,
      selesai_pada: saat("10:48") };
    expect(await satu(n.id)).toEqual(tutup);
    // the owner corrects a wrongly typed 'dibatalkan': open again
    await catat(n.id, jam("10:49"), { coretax_status: "Approved" });
    expect(await satu(n.id)).toEqual({ ...tutup, selesai: false, selesai_pada: null });
    // two rows at the same time: the larger id is the newer one
    const x = await catat(n.id, jam("10:50"), { coretax_status: "dibatalkan" });
    const y = await catat(n.id, jam("10:50"), { coretax_status: "Menunggu" });
    const baru = [x, y].map((r) => r.data.kejadian_nota.id as string).sort().at(-1) === x.data.kejadian_nota.id ? "dibatalkan" : "Menunggu";
    expect(await satu(n.id)).toEqual(baru === "dibatalkan" ? { ...tutup, selesai_pada: saat("10:50") } : { ...tutup, selesai: false,
      selesai_pada: null });
    expect((await baris(n.id))[0]!.coretax_status).toBe(baru);
  });

  it("a 'dibatalkan' row recorded before the nota ended still counts: the state decides, not the order", async () => {
    const n = await jual("faktur_pajak", jam("10:50"));
    await catat(n.id, jam("10:51"));
    await catat(n.id, jam("10:52"), { coretax_status: "dibatalkan" });
    await batalkan(n, jam("10:53"));
    expect(await satu(n.id)).toEqual({ jenis_tugas: "perlu_pembatalan", jenis_efektif: "perlu_pembatalan", tujuan: n.id, pengganti: null,
      selesai: true, selesai_pada: saat("10:52") });
  });
});

describe("VTugasCoretax: replacement chains (2.3.17 [rev 3.27])", () => {
  it("two Koreksi into fakturs, the middle one never recorded: the task points at the live end and is closed by it", async () => {
    const n = await jual("faktur_pajak", jam("11:00"));
    await catat(n.id, jam("11:01"));
    const n1 = (await koreksi(n, "faktur_pajak", jam("11:02"))).data.nota_baru;
    const n2 = (await koreksi(n1, "faktur_pajak", jam("11:03"))).data.nota_baru;
    // n1 had no Coretax record: its Koreksi opened no task of its own
    expect(await tugasDb(n1.id)).toEqual([]);
    const buka = { jenis_tugas: "perlu_pengganti", jenis_efektif: "perlu_pengganti", tujuan: n2.id, pengganti: n1.id, selesai: false,
      selesai_pada: null };
    expect(await satu(n.id)).toEqual(buka);
    expect((await baris(n.id))[0]!.nota_tujuan_nomor).toBe(n2.nomor);
    await catat(n2.id, jam("11:04"));
    expect(await satu(n.id)).toEqual({ ...buka, selesai: true, selesai_pada: saat("11:04") });
  });

  it("the middle nota recorded after it ended: the old task is done by it, and the middle nota's own task points at the end", async () => {
    const n = await jual("faktur_pajak", jam("11:10"));
    await catat(n.id, jam("11:11"));
    const n1 = (await koreksi(n, "faktur_pajak", jam("11:12"))).data.nota_baru;
    const n2 = (await koreksi(n1, "faktur_pajak", jam("11:13"))).data.nota_baru;
    const c = await catat(n1.id, jam("11:14"));
    expect(c.data.tugas_coretax).toBe(true);
    expect(await satu(n.id)).toEqual({ jenis_tugas: "perlu_pengganti", jenis_efektif: "perlu_pengganti", tujuan: n1.id, pengganti: n1.id,
      selesai: true, selesai_pada: saat("11:14") });
    expect(await satu(n1.id)).toEqual({ jenis_tugas: "perlu_pengganti", jenis_efektif: "perlu_pengganti", tujuan: n2.id, pengganti: n2.id,
      selesai: false, selesai_pada: null });
  });

  it("the middle nota recorded before its Koreksi: the same two tasks, the second from koreksi_nota", async () => {
    const n = await jual("faktur_pajak", jam("11:20"));
    await catat(n.id, jam("11:21"));
    const n1 = (await koreksi(n, "faktur_pajak", jam("11:22"))).data.nota_baru;
    await catat(n1.id, jam("11:23"));
    const k2 = await koreksi(n1, "faktur_pajak", jam("11:24"));
    expect(k2.data.tugas_coretax).toBe(true);
    const n2 = k2.data.nota_baru;
    expect((await satu(n.id))).toMatchObject({ tujuan: n1.id, selesai: true, selesai_pada: saat("11:23") });
    expect(await satu(n1.id)).toEqual({ jenis_tugas: "perlu_pengganti", jenis_efektif: "perlu_pengganti", tujuan: n2.id, pengganti: n2.id,
      selesai: false, selesai_pada: null });
  });

  it("a chain ending in Batalkan: the stored perlu_pengganti becomes perlu_pembatalan of the old nota", async () => {
    const n = await jual("faktur_pajak", jam("11:30"));
    await catat(n.id, jam("11:31"));
    const n1 = (await koreksi(n, "faktur_pajak", jam("11:32"))).data.nota_baru;
    const b = await batalkan(n1, jam("11:33"));
    expect(b.data.tugas_coretax).toBe(false);
    const buka = { jenis_tugas: "perlu_pengganti", jenis_efektif: "perlu_pembatalan", tujuan: n.id, pengganti: n1.id, selesai: false,
      selesai_pada: null };
    expect(await satu(n.id)).toEqual(buka);
    // the cancelled replacement may still be recorded: that is not what closes it
    expect((await baris(n.id))[0]!.nota_tujuan_nomor).toBe(n.nomor);
    await catat(n.id, jam("11:34"), { coretax_status: "dibatalkan" });
    expect(await satu(n.id)).toEqual({ ...buka, selesai: true, selesai_pada: saat("11:34") });
  });

  it("a chain of two Koreksi ending in Batalkan: perlu_pembatalan of the old nota", async () => {
    const n = await jual("faktur_pajak", jam("11:40"));
    await catat(n.id, jam("11:41"));
    const n1 = (await koreksi(n, "faktur_pajak", jam("11:42"))).data.nota_baru;
    const n2 = (await koreksi(n1, "faktur_pajak", jam("11:43"))).data.nota_baru;
    await batalkan(n2, jam("11:44"));
    expect(await satu(n.id)).toEqual({ jenis_tugas: "perlu_pengganti", jenis_efektif: "perlu_pembatalan", tujuan: n.id, pengganti: n1.id,
      selesai: false, selesai_pada: null });
  });

  // [rev 3.27] (decision 299) the walk stops at an eceran nota: from then on the old faktur needs a pembatalan,
  // whatever happens to the eceran nota afterwards; a faktur it is corrected into is a new faktur of its own
  it("Koreksi into eceran, then the eceran nota corrected back into a faktur: still perlu_pembatalan of the old nota", async () => {
    const n = await jual("faktur_pajak", jam("12:00"));
    await catat(n.id, jam("12:01"));
    const n1 = (await koreksi(n, "eceran", jam("12:02"))).data.nota_baru;
    const n2 = (await koreksi(n1, "faktur_pajak", jam("12:03"))).data.nota_baru;
    const buka = { jenis_tugas: "perlu_pembatalan", jenis_efektif: "perlu_pembatalan", tujuan: n.id, pengganti: n1.id, selesai: false,
      selesai_pada: null };
    expect(await satu(n.id)).toEqual(buka);
    // the new faktur recorded: the old nota's task is unaffected, and the new one has no task (it has not ended)
    await catat(n2.id, jam("12:04"));
    expect(await satu(n.id)).toEqual(buka);
    expect(await baris(n2.id)).toEqual([]);
    await catat(n.id, jam("12:05"), { coretax_status: "dibatalkan" });
    expect(await satu(n.id)).toEqual({ ...buka, selesai: true, selesai_pada: saat("12:05") });
  });

  it("the old nota recorded 'dibatalkan' while its replacement was eceran stays done after the eceran nota becomes a faktur", async () => {
    const n = await jual("faktur_pajak", jam("12:10"));
    await catat(n.id, jam("12:11"));
    const n1 = (await koreksi(n, "eceran", jam("12:12"))).data.nota_baru;
    await catat(n.id, jam("12:13"), { coretax_status: "dibatalkan" });
    const selesai = { jenis_tugas: "perlu_pembatalan", jenis_efektif: "perlu_pembatalan", tujuan: n.id, pengganti: n1.id, selesai: true,
      selesai_pada: saat("12:13") };
    expect(await satu(n.id)).toEqual(selesai);
    const n2 = (await koreksi(n1, "faktur_pajak", jam("12:14"))).data.nota_baru;
    expect(await satu(n.id)).toEqual(selesai);
    await catat(n2.id, jam("12:15"));
    expect(await satu(n.id)).toEqual(selesai);
  });

  it("a chain ending in an eceran nota: perlu_pembatalan of the old nota", async () => {
    const n = await jual("faktur_pajak", jam("11:50"));
    await catat(n.id, jam("11:51"));
    const n1 = (await koreksi(n, "faktur_pajak", jam("11:52"))).data.nota_baru;
    await koreksi(n1, "eceran", jam("11:53"));
    expect(await satu(n.id)).toEqual({ jenis_tugas: "perlu_pengganti", jenis_efektif: "perlu_pembatalan", tujuan: n.id, pengganti: n1.id,
      selesai: false, selesai_pada: null });
  });
});

describe("VTugasCoretax: the two stores never mix", () => {
  it("store 2's task is a store-2 row about store-2 notas; each store's rows are exactly its own task rows", async () => {
    const n = await jual("faktur_pajak", jamT2("09:00"), TOKO2);
    await catat(n.id, jamT2("09:01"), {}, TOKO2);
    const n1 = (await koreksi(n, "faktur_pajak", jamT2("09:02"), TOKO2)).data.nota_baru;
    const r = await baris(n.id);
    expect(r.map((x) => [x.toko_id, x.jenis_efektif, x.nota_tujuan_id, x.selesai])).toEqual([[TOKO2, "perlu_pengganti", n1.id, false]]);
    await catat(n1.id, jamT2("09:03"), {}, TOKO2);
    expect((await baris(n.id))[0]!.selesai).toBe(true);
    for (const toko of [CV, TOKO2]) {
      const v = (await k.query(`SELECT v.tugas_id, v.nota_id, v.nota_tujuan_id, v.nota_pengganti_id FROM (${sqlView("VTugasCoretax")}) v
        WHERE v.toko_id = $1 ORDER BY v.tugas_id`, [toko])).rows;
      const t = (await k.query(`SELECT id FROM kejadian_nota WHERE jenis = 'tugas_coretax' AND toko_id = $1 ORDER BY id`, [toko])).rows;
      expect(v.map((x) => x.tugas_id)).toEqual(t.map((x) => x.id));
      // every nota a row names belongs to the row's store
      const ids = v.flatMap((x) => [x.nota_id, x.nota_tujuan_id, x.nota_pengganti_id]).filter(Boolean);
      const lain = (await k.query("SELECT count(*)::int AS n FROM nota WHERE id = ANY($1::uuid[]) AND toko_id <> $2", [ids, toko])).rows[0].n;
      expect([toko, lain]).toEqual([toko, 0]);
    }
    expect((await k.query(`SELECT count(*)::int AS n FROM (${sqlView("VTugasCoretax")}) v WHERE v.toko_id = $1`, [TOKO2])).rows[0].n).toBe(1);
  });
});
