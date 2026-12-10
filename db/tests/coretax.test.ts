// catat_coretax (spec 4.5 row and "catat_coretax"; 2.3.17 kejadian_nota): one 'coretax' row with the number, date
// and status typed from Coretax, on a faktur_pajak nota of the envelope store; a later row supersedes an earlier
// one. Covered: the stored values exactly; every refusal with its code, each writing nothing; owner only; the
// routes; replay and a reused key; the two stores apart, both ways; two calls on one nota at once (the store
// lock); nothing else of the nota, its stock or its money changes; an ended nota and the Coretax task of
// Batalkan; zod and the database agree. Every name and number here is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MUATAN } from "../../packages/kontrak/src/index.ts";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, KONSULTAN, LUAR, PEMILIK, SENIOR, SJ, TGL1, TOKO2, W0, W1, aksi, aksiOk, hitungBaris, isiUji, kunciBaru,
  type Jawaban } from "./isi-uji.ts";
import { isiStok, simpanNota } from "./jual-bantu.ts";

let db: DbUji;
let k: pg.Client;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

/** A time on the CV's day 2027-01-05 (WIB). */
const jam = (j: string) => ({ waktu: `2027-01-05T${j}:00+07:00` });
/** A time on 2027-03-02 (WIB): store 2 sells with PPN from 2027-03-01 in this file. */
const jamT2 = (j: string) => ({ waktu: `2027-03-02T${j}:00+07:00` });
const o1 = { waktu: W1 };

let PLG_FAKTUR = "";
let FAKTUR: J;      // the CV's faktur nota of the happy path
let ECERAN: J;      // a CV eceran nota
let FAKTUR_T2: J;   // store 2's faktur nota
let ECERAN_T2: J;   // store 2's eceran nota

const jual = async (toko: string, jenis: "eceran" | "faktur_pajak", opsi: J): Promise<J> => {
  const baris = toko === CV ? [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1" }]
    : [{ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "1" }];
  const j = await simpanNota(k, toko === CV ? KASIR : PEMILIK, toko, { jenis_nota: jenis, pelanggan_id: jenis === "faktur_pajak" ? PLG_FAKTUR : null,
    baris, bayar: "transfer" }, opsi);
  if (!j.ok) throw new Error(`simpan_nota: ${j.kode} ${JSON.stringify(j.rincian)}`);
  return j.data.nota;
};
/** A catat_coretax payload for `nota`. */
const M = (nota: string, lain: J = {}): J => ({ versi: 1, nota_id: nota, coretax_nomor: "04002700000001", coretax_tanggal: TGL1,
  coretax_status: "Approved", ...lain });
const catat = (m: unknown, opsi: J = o1, uid = PEMILIK, toko = CV): Promise<Jawaban> => aksi(k, uid, toko, "catat_coretax", m, opsi);
const coretaxRows = async (nota: string) => (await k.query(`SELECT id, toko_id, nota_id, jenis, nota_akhir, nota_pengganti_id, alasan,
    persetujuan_id, coretax_nomor, coretax_tanggal::text AS coretax_tanggal, coretax_status, tanggal::text AS tanggal, waktu, dibuat_oleh,
    permintaan_aksi_id, dibuat_pada FROM kejadian_nota WHERE nota_id = $1 AND jenis = 'coretax' ORDER BY dibuat_pada, id`, [nota])).rows;
const idPermintaan = async (kunci: string) => (await k.query("SELECT id FROM permintaan_aksi WHERE kunci = $1", [kunci])).rows[0]?.id as string;

/** The tables an action on a nota could touch besides kejadian_nota and the logs: one digest per table. */
const TABEL = ["nota", "baris_nota", "pembayaran", "mutasi_stok", "lapisan_stok", "penyelesaian_stok", "mutasi_uang", "sesi_kas",
  "antrian_cetak", "permintaan_persetujuan", "penghitung_nota", "pelanggan", "syarat_pelanggan_toko", "barang", "harga", "toko",
  "pengaturan_pajak"];
async function sidik(): Promise<Record<string, string>> {
  const h: Record<string, string> = {};
  for (const t of TABEL) {
    h[t] = (await k.query(`SELECT count(*)::text || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, ',' ORDER BY to_jsonb(x)::text), ''))
      AS h FROM ${k.escapeIdentifier(t)} x`)).rows[0].h;
  }
  return h;
}
/** What a refused call may not change: every row of kejadian_nota and log_audit, and the digests above. */
async function jejak(): Promise<J> {
  return { kejadian: await hitungBaris(k, "kejadian_nota"), audit: await hitungBaris(k, "log_audit"), sidik: await sidik() };
}

beforeAll(async () => {
  db = await isiUji("coretax");
  k = db.klien;
  await isiStok(k, CV, BRG.trip, "100", 80000);
  await isiStok(k, TOKO2, BRG.cat, "20", 200000);
  // store 2 becomes PKP from 2027-03-01, so it can have faktur notas of its own
  await aksiOk(k, PEMILIK, TOKO2, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2027-03-01", pkp: true }, { waktu: W0 });
  PLG_FAKTUR = (await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: "PLG-UJI-CTX",
    nama: "PT Uji Coretax", jenis: "kontraktor", orang_badan: "badan", jenis_identitas: "npwp", nomor_identitas: "0123456789012345",
    alamat: "Jl. Uji Coretax 7", jenis_nota_biasa: "faktur_pajak" } }, { waktu: W0 })).data.pelanggan.id;
  FAKTUR = await jual(CV, "faktur_pajak", jam("09:00"));
  ECERAN = await jual(CV, "eceran", jam("09:01"));
  FAKTUR_T2 = await jual(TOKO2, "faktur_pajak", jamT2("09:00"));
  ECERAN_T2 = await jual(TOKO2, "eceran", jamT2("09:01"));
}, 120_000);
afterAll(async () => {
  await db?.tutup();
});

describe("catat_coretax: the record", () => {
  let j: Jawaban;
  let kunci = "";
  let sebelum: J;
  let notaSebelum: J;
  beforeAll(async () => {
    sebelum = await sidik();
    notaSebelum = (await k.query("SELECT to_jsonb(n) AS n FROM nota n WHERE id = $1", [FAKTUR.id])).rows[0].n;
    kunci = kunciBaru();
    // spaces around the typed texts are trimmed; the date may be today (the business date of the call)
    j = await catat(M(FAKTUR.id, { coretax_nomor: "  04002700000001 ", coretax_status: " Approved  " }), { ...o1, kunci });
  });

  it("answers {kejadian_nota: {id}} and writes exactly one 'coretax' row with the typed values", async () => {
    expect(j).toMatchObject({ ok: true, kode: "OK", aksi: "catat_coretax", ulangan: false, peringatan: [],
      data: { kejadian_nota: { id: expect.any(String) } } });
    expect(Object.keys(j.data)).toEqual(["kejadian_nota"]);
    expect(Object.keys(j.data.kejadian_nota)).toEqual(["id"]);
    const r = await coretaxRows(FAKTUR.id);
    expect(r).toEqual([{ id: j.data.kejadian_nota.id, toko_id: CV, nota_id: FAKTUR.id, jenis: "coretax", nota_akhir: null,
      nota_pengganti_id: null, alasan: null, persetujuan_id: null, coretax_nomor: "04002700000001", coretax_tanggal: "2027-01-05",
      coretax_status: "Approved", tanggal: "2027-01-05", waktu: new Date(W1), dibuat_oleh: PEMILIK,
      permintaan_aksi_id: await idPermintaan(kunci), dibuat_pada: new Date(W1) }]);
    // no other kind of row on the nota: it is not ended and has no task
    expect((await k.query("SELECT jenis FROM kejadian_nota WHERE nota_id = $1", [FAKTUR.id])).rows).toEqual([{ jenis: "coretax" }]);
  });

  it("changes nothing else: the nota row, its lines, payments, stock, cash, numbering and every other table", async () => {
    expect((await k.query("SELECT to_jsonb(n) AS n FROM nota n WHERE id = $1", [FAKTUR.id])).rows[0].n).toEqual(notaSebelum);
    expect(await sidik()).toEqual(sebelum);
  });

  it("leaves one audit row on the store: kejadian_nota of the nota, with what was typed", async () => {
    const a = await k.query(`SELECT a.toko_id, a.uid, a.aksi, a.tabel, a.rekaman_id, a.sebelum, a.sesudah, a.jalur, a.kunci
      FROM log_audit a JOIN permintaan_aksi p ON p.id = a.permintaan_aksi_id WHERE p.kunci = $1`, [kunci]);
    expect(a.rows).toEqual([{ toko_id: CV, uid: PEMILIK, aksi: "catat_coretax", tabel: "kejadian_nota", rekaman_id: FAKTUR.id, sebelum: null,
      sesudah: { jenis: "coretax", kejadian_nota_id: j.data.kejadian_nota.id, nomor: FAKTUR.nomor, coretax_nomor: "04002700000001",
        coretax_tanggal: "2027-01-05", coretax_status: "Approved" }, jalur: "T", kunci }]);
  });

  it("a resend of the same key replays the answer and writes nothing", async () => {
    const t = await jejak();
    const r = await catat(M(FAKTUR.id, { coretax_nomor: "  04002700000001 ", coretax_status: " Approved  " }), { ...o1, kunci });
    expect(r).toMatchObject({ ok: true, ulangan: true, data: j.data });
    expect(await jejak()).toEqual(t);
    expect(await coretaxRows(FAKTUR.id)).toHaveLength(1);
  });

  it("the same key with another payload is KUNCI_SUDAH_DIPAKAI and writes nothing", async () => {
    const t = await jejak();
    const r = await catat(M(FAKTUR.id, { coretax_status: "Rejected" }), { ...o1, kunci });
    expect(r).toMatchObject({ ok: false, kode: "KUNCI_SUDAH_DIPAKAI" });
    // the refusal is logged (daftar_galat), nothing else
    expect(await jejak()).toEqual(t);
    expect(await coretaxRows(FAKTUR.id)).toHaveLength(1);
  });

  it("a later record of the same nota adds a row; both stay, the newer one by dibuat_pada supersedes", async () => {
    const r = await catat(M(FAKTUR.id, { coretax_nomor: "04002700000002", coretax_tanggal: "2027-01-04", coretax_status: "Amended" }), jam("15:00"));
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const rows = await coretaxRows(FAKTUR.id);
    expect(rows.map((x) => [x.coretax_nomor, x.coretax_tanggal, x.coretax_status])).toEqual([
      ["04002700000001", "2027-01-05", "Approved"], ["04002700000002", "2027-01-04", "Amended"]]);
    expect(rows[1].id).toBe(r.data.kejadian_nota.id);
  });

  it("through the public entry catat_coretax(...) (route A, at the real clock)", async () => {
    // a date on or before the machine's today (the CV sells from 2026-12-01)
    const r = (await k.query("SELECT catat_coretax($1, $2::uuid, $3::uuid, $4::jsonb) AS j",
      [PEMILIK, CV, kunciBaru(), JSON.stringify(M(FAKTUR.id, { coretax_tanggal: "2026-12-01", coretax_status: "Approved lagi" }))])).rows[0].j as Jawaban;
    expect(r).toMatchObject({ ok: true, kode: "OK" });
    const p = await k.query("SELECT jalur FROM permintaan_aksi WHERE kunci = $1", [r.kunci]);
    expect(p.rows).toEqual([{ jalur: "A" }]);
  });
});

describe("catat_coretax: refusals, each writing nothing", () => {
  const x41 = "1".repeat(41);
  it.each([
    ["another payload version", { versi: 2 }, "VERSI_MUATAN_TIDAK_DIDUKUNG", null],
    ["no nota_id", { nota_id: undefined }, "MUATAN_TIDAK_VALID", { kolom: "nota_id" }],
    ["a nota_id that is not a uuid", { nota_id: "nota-1" }, "MUATAN_TIDAK_VALID", { kolom: "nota_id" }],
    ["no coretax_nomor", { coretax_nomor: undefined }, "MUATAN_TIDAK_VALID", { kolom: "coretax_nomor" }],
    ["a blank coretax_nomor", { coretax_nomor: "   " }, "MUATAN_TIDAK_VALID", { kolom: "coretax_nomor" }],
    ["a coretax_nomor of 41 characters", { coretax_nomor: x41 }, "MUATAN_TIDAK_VALID", { kolom: "coretax_nomor" }],
    ["a coretax_nomor as a number", { coretax_nomor: 4002700000001 }, "MUATAN_TIDAK_VALID", { kolom: "coretax_nomor" }],
    ["no coretax_status", { coretax_status: undefined }, "MUATAN_TIDAK_VALID", { kolom: "coretax_status" }],
    ["a null coretax_status", { coretax_status: null }, "MUATAN_TIDAK_VALID", { kolom: "coretax_status" }],
    ["a blank coretax_status", { coretax_status: "" }, "MUATAN_TIDAK_VALID", { kolom: "coretax_status" }],
    ["a coretax_status of 41 characters", { coretax_status: "s".repeat(41) }, "MUATAN_TIDAK_VALID", { kolom: "coretax_status" }],
    ["no coretax_tanggal", { coretax_tanggal: undefined }, "MUATAN_TIDAK_VALID", { kolom: "coretax_tanggal" }],
    ["a date that does not exist", { coretax_tanggal: "2027-02-30" }, "MUATAN_TIDAK_VALID", { kolom: "coretax_tanggal" }],
    ["a date in another format", { coretax_tanggal: "05-01-2027" }, "MUATAN_TIDAK_VALID", { kolom: "coretax_tanggal" }],
    ["tomorrow (a date in the future)", { coretax_tanggal: "2027-01-06" }, "MUATAN_TIDAK_VALID", { kolom: "coretax_tanggal", sebab: "masa_depan" }],
    ["an unknown nota", { nota_id: "20000000-0000-4000-8000-000000000001" }, "NOTA_TIDAK_DITEMUKAN",
      { nota_id: "20000000-0000-4000-8000-000000000001" }],
  ] as const)("%s: %s", async (_n, lain, kode, rincian) => {
    const t = await jejak();
    const m = M(FAKTUR.id, lain);
    const j = await catat(JSON.parse(JSON.stringify(m)), jam("11:00"));
    expect(j).toMatchObject({ ok: false, kode, data: null });
    if (rincian) expect(j.rincian).toMatchObject(rincian);
    expect(await jejak()).toEqual(t);
  });

  it("the limits themselves pass: 40 characters each, and a date long before today", async () => {
    const j = await catat(M(FAKTUR.id, { coretax_nomor: "9".repeat(40), coretax_status: "s".repeat(40), coretax_tanggal: "2026-12-01" }), jam("11:01"));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const r = (await coretaxRows(FAKTUR.id)).find((x) => x.id === j.data.kejadian_nota.id);
    expect([r.coretax_nomor, r.coretax_status, r.coretax_tanggal]).toEqual(["9".repeat(40), "s".repeat(40), "2026-12-01"]);
  });

  it("the future is judged against the call's own business date (WIB): 2027-01-06 is fine at 00:30 WIB on that day", async () => {
    // 2027-01-05T17:30Z is 2027-01-06 00:30 WIB
    const j = await catat(M(FAKTUR.id, { coretax_tanggal: "2027-01-06" }), { waktu: "2027-01-05T17:30:00.000Z" });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect((await coretaxRows(FAKTUR.id)).find((x) => x.id === j.data.kejadian_nota.id).tanggal).toBe("2027-01-06");
  });

  it("an eceran nota is NOTA_BUKAN_FAKTUR {nota_id, nomor}", async () => {
    const t = await jejak();
    const j = await catat(M(ECERAN.id), jam("11:02"));
    expect(j).toMatchObject({ ok: false, kode: "NOTA_BUKAN_FAKTUR", rincian: { nota_id: ECERAN.id, nomor: ECERAN.nomor } });
    expect(await jejak()).toEqual(t);
  });

  it.each([
    ["kasir_senior", SENIOR, "PERAN_TIDAK_BOLEH"],
    ["kasir", KASIR, "PERAN_TIDAK_BOLEH"],
    ["konsultan (runs no actions)", KONSULTAN, "PERAN_TIDAK_BOLEH"],
    ["a user with no membership", LUAR, "BUKAN_ANGGOTA"],
    ["an unknown user", "uid-tidak-ada", "PENGGUNA_TIDAK_DIKENAL"],
  ])("owner only: %s gets %s", async (_n, uid, kode) => {
    const t = await jejak();
    const j = await catat(M(FAKTUR.id), jam("11:03"), uid);
    expect(j).toMatchObject({ ok: false, kode });
    expect(await jejak()).toEqual(t);
  });

  it("the server route (jalur S) is not one of its routes: JALUR_TIDAK_BOLEH", async () => {
    const t = await jejak();
    const j = await catat(M(FAKTUR.id), { jalur: "S" });
    expect(j).toMatchObject({ ok: false, kode: "JALUR_TIDAK_BOLEH" });
    expect(await jejak()).toEqual(t);
  });

  it("zod (packages/kontrak) and the database agree on the payload's shape", async () => {
    const skema = MUATAN.catat_coretax!;
    expect(skema.safeParse(M(FAKTUR.id)).success).toBe(true);
    expect(skema.safeParse(M(FAKTUR.id, { coretax_nomor: "9".repeat(40), coretax_status: "s".repeat(40) })).success).toBe(true);
    for (const lain of [{ versi: 2 }, { nota_id: "nota-1" }, { coretax_nomor: "   " }, { coretax_nomor: "1".repeat(41) }, { coretax_status: null },
      { coretax_status: "s".repeat(41) }, { coretax_tanggal: "05-01-2027" }, { coretax_tanggal: undefined }]) {
      expect([lain, skema.safeParse(JSON.parse(JSON.stringify(M(FAKTUR.id, lain)))).success]).toEqual([lain, false]);
    }
  });
});

describe("catat_coretax: the two stores apart", () => {
  it("the CV cannot record store 2's nota, faktur or eceran: NOTA_TIDAK_DITEMUKAN, nothing written", async () => {
    for (const n of [FAKTUR_T2, ECERAN_T2]) {
      const t = await jejak();
      const j = await catat(M(n.id), jamT2("10:00"), PEMILIK, CV);
      expect(j).toMatchObject({ ok: false, kode: "NOTA_TIDAK_DITEMUKAN", rincian: { nota_id: n.id } });
      expect(await jejak()).toEqual(t);
    }
  });

  it("store 2 cannot record the CV's nota, faktur or eceran: NOTA_TIDAK_DITEMUKAN, nothing written", async () => {
    for (const n of [FAKTUR, ECERAN]) {
      const t = await jejak();
      const j = await catat(M(n.id), jamT2("10:01"), PEMILIK, TOKO2);
      expect(j).toMatchObject({ ok: false, kode: "NOTA_TIDAK_DITEMUKAN", rincian: { nota_id: n.id } });
      expect(await jejak()).toEqual(t);
    }
  });

  it("store 2 records its own faktur nota on store 2 only; the CV's rows are untouched", async () => {
    const cvSebelum = (await k.query("SELECT count(*)::int AS n FROM kejadian_nota WHERE toko_id = $1", [CV])).rows[0].n;
    const kunci = kunciBaru();
    const j = await catat(M(FAKTUR_T2.id, { coretax_nomor: "04002700000901", coretax_tanggal: "2027-03-02" }), { ...jamT2("10:02"), kunci },
      PEMILIK, TOKO2);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect((await coretaxRows(FAKTUR_T2.id)).map((x) => [x.id, x.toko_id, x.coretax_nomor])).toEqual([
      [j.data.kejadian_nota.id, TOKO2, "04002700000901"]]);
    expect((await k.query("SELECT count(*)::int AS n FROM kejadian_nota WHERE toko_id = $1", [CV])).rows[0].n).toBe(cvSebelum);
    const a = await k.query(`SELECT a.toko_id FROM log_audit a JOIN permintaan_aksi p ON p.id = a.permintaan_aksi_id WHERE p.kunci = $1`, [kunci]);
    expect(a.rows).toEqual([{ toko_id: TOKO2 }]);
    // store 2's eceran nota is not a faktur in its own store either
    expect((await catat(M(ECERAN_T2.id), jamT2("10:03"), PEMILIK, TOKO2)).kode).toBe("NOTA_BUKAN_FAKTUR");
  });
});

describe("catat_coretax: two calls on one nota at once", () => {
  it("the second waits for the first's store lock, then writes its own row; both rows stay", async () => {
    const n = await jual(CV, "faktur_pajak", jam("12:00"));
    const k2 = await db.bukaLagi();
    const k3 = await db.bukaLagi();   // reads while k waits (a pg client runs one query at a time)
    try {
      await k2.query("BEGIN");
      const a = await aksi(k2, PEMILIK, CV, "catat_coretax", M(n.id, { coretax_nomor: "04002700000011" }), jam("12:01"));
      expect(a.ok, JSON.stringify(a)).toBe(true);
      // k2's transaction holds the store lock until COMMIT: the second call waits
      let selesai = false;
      const b = catat(M(n.id, { coretax_nomor: "04002700000012" }), jam("12:02")).then((x) => { selesai = true; return x; });
      await new Promise((r) => setTimeout(r, 400));
      expect(selesai).toBe(false);
      // the first row is not committed yet, and the waiting call has written nothing
      expect((await k3.query("SELECT count(*)::int AS n FROM kejadian_nota WHERE nota_id = $1", [n.id])).rows[0].n).toBe(0);
      await k2.query("COMMIT");
      const jb = await b;
      expect(jb.ok, JSON.stringify(jb)).toBe(true);
      const rows = await coretaxRows(n.id);
      expect(rows.map((x) => [x.id, x.coretax_nomor])).toEqual([[a.data.kejadian_nota.id, "04002700000011"], [jb.data.kejadian_nota.id, "04002700000012"]]);
      expect(new Set(rows.map((x) => x.permintaan_aksi_id)).size).toBe(2);
    } finally {
      await k2.query("ROLLBACK").catch(() => undefined);
      await k2.end();
      await k3.end();
    }
  });

  it("two connections at once: both answer OK, each with exactly its own row, and nothing else changes", async () => {
    const n = await jual(CV, "faktur_pajak", jam("12:10"));
    const t = await sidik();
    const k2 = await db.bukaLagi();
    let x: Jawaban, y: Jawaban;
    try {
      [x, y] = await Promise.all([
        aksi(k, PEMILIK, CV, "catat_coretax", M(n.id, { coretax_nomor: "04002700000021" }), jam("12:11")),
        aksi(k2, PEMILIK, CV, "catat_coretax", M(n.id, { coretax_nomor: "04002700000022" }), jam("12:12")),
      ]);
    } finally {
      await k2.end();
    }
    expect([x.kode, y.kode]).toEqual(["OK", "OK"]);
    const rows = await coretaxRows(n.id);
    expect(rows.map((r) => [r.id, r.coretax_nomor]).sort()).toEqual([[x.data.kejadian_nota.id, "04002700000021"],
      [y.data.kejadian_nota.id, "04002700000022"]].sort());
    expect(await sidik()).toEqual(t);
  });
});

describe("catat_coretax and the end of a nota (2.3.17)", () => {
  /** An approval asked by the cashier and decided by the owner (jalur T at a fixed time). */
  async function setujui(jenis: string, notaId: string, rincian: J, opsi: J): Promise<string> {
    const m = await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: jenis, nota_id: notaId, alasan: "Uji Coretax", rincian }, opsi);
    const id = m.data.permintaan_persetujuan.id as string;
    await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir" }, opsi);
    return id;
  }

  it("a recorded faktur gets a 'perlu_pembatalan' task on Batalkan; the old, ended nota may then be recorded as dibatalkan", async () => {
    const n = await jual(CV, "faktur_pajak", jam("13:00"));
    expect((await catat(M(n.id, { coretax_nomor: "04002700000031" }), jam("13:01"))).ok).toBe(true);
    const s = await setujui("batalkan", n.id, {}, jam("13:05"));
    const b = await aksi(k, KASIR, CV, "batalkan_nota", { versi: 1, nota_id: n.id, alasan: "Batal uji", persetujuan_id: s,
      pengembalian: { metode: "transfer", referensi: "TRF-CTX-1" } }, jam("13:05"));
    expect(b).toMatchObject({ ok: true, data: { tugas_coretax: true } });
    const t = await sidik();
    const j = await catat(M(n.id, { coretax_nomor: "04002700000031", coretax_status: "dibatalkan" }), jam("13:10"));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect((await k.query(`SELECT jenis, coretax_status FROM kejadian_nota WHERE nota_id = $1 ORDER BY dibuat_pada, jenis`, [n.id])).rows)
      .toEqual([{ jenis: "coretax", coretax_status: "Approved" }, { jenis: "dibatalkan", coretax_status: null },
        { jenis: "tugas_coretax", coretax_status: "perlu_pembatalan" }, { jenis: "coretax", coretax_status: "dibatalkan" }]);
    expect(await sidik()).toEqual(t);
  });

  it("a faktur never recorded needs no task: Batalkan answers tugas_coretax false", async () => {
    const n = await jual(CV, "faktur_pajak", jam("13:20"));
    const s = await setujui("batalkan", n.id, {}, jam("13:21"));
    const b = await aksi(k, KASIR, CV, "batalkan_nota", { versi: 1, nota_id: n.id, alasan: "Batal uji", persetujuan_id: s,
      pengembalian: { metode: "transfer", referensi: "TRF-CTX-2" } }, jam("13:21"));
    expect(b).toMatchObject({ ok: true, data: { tugas_coretax: false } });
  });
});
