// The dress rehearsal (gladi) through the emulators: the go-live sequence as one continuous story on the CV, then every
// figure reconciled to the rupiah through the connector queries the web app reads (spec 0.1, 4.x, 8.4, 11.2).
//   1. Opening: two fresh items with their opening stock and one fresh customer with Piutang awal, loaded by the
//      opening-load tool itself (tools/muat-saldo-awal.mjs run as a child process with --muat, from .xlsx files
//      written here); the float as buka_sesi_kas (the tool's modal_awal opens a store's FIRST session only, and posdb
//      has had sessions since its first run: SESI_SUDAH_PERNAH_ADA).
//   2. A selling day: cash, transfer, tempo, a nota discount with a delivery fee, a non-base unit, a manual price, a
//      Koreksi and a Batalkan (senior approvals), a paper nota dated yesterday, two kwitansi (on the tempo nota and on
//      the Piutang awal), a cash-out, a phone's print request marked printed.
//   3. A purchase with PPN from a PKP supplier, part paid from the drawer, then a supplier payment from the bank.
//   4. The drawer closed at float + cash sales - refunds - cash-outs + cash tempo payments (2.3.22: modal_awal +
//      Σ mutasi_uang of the session on 'laci').
//   5. A stock count through the count-link functions (buatTautanHitung, tautanHitung), one item miscounted, approved.
//   6. Reconciliation: sales, daily money, receivables, purchases and supplier debt, stock quantity and FIFO value,
//      HPP, cash-outs, the count's difference, nota numbering.
//   7. Store separation: the story sells nothing of TOKO2 (keranjang.test.ts lets TOKO2 sell in this world; the files run one at a time);
//      every TOKO2 figure is read before and after the story and must not move.
// Expected figures are plain arithmetic on the inputs written out below; the per-nota tax split is packages/hitung's.
// posdb keeps its rows between runs: items, customer, supplier and numbers carry a run tag; store-wide figures are
// compared as deltas from the start of this file (the emulator runs files one at a time); the debts made here are
// paid off at the end. Every name is invented.
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import path from "node:path";
import { httpsCallable } from "firebase/functions";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BRG, CV, KASIR, PEMILIK, SENIOR, SJ, TOKO2 } from "../../db/tests/isi-uji.ts";
import { type MasukanHitungNota, type PajakHitungNota, hitungNota } from "../../packages/hitung/src/index.ts";
import { MUATAN, normalUuid } from "../../packages/kontrak/src/index.ts";
import { folderSementara } from "../../tools/uji/bantu.mjs";
import { berkasBarang, berkasHitung, berkasPiutang, tulisBerkas } from "../../tools/uji/saldo-bantu.mjs";
import { type Perangkat, klienPosdb, kueri, masuk, mutasi, pastikanAkun, pastikanDunia } from "./bantu.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

const AKAR = path.resolve(import.meta.dirname, "..", "..");
const TAG = `${Date.now().toString(36).slice(-6)}${randomBytes(2).toString("hex")}`.toUpperCase();
const KODE = { A: `GLA-${TAG}`, B: `GLB-${TAG}`, P: `GLP-${TAG}` };
const KATEGORI = `Gladi ${TAG}`;
const AREA = "Rak Gladi";

// ---- the story's inputs (whole rupiah) ----
// item A, base unit lembar, a unit ikat = 10 lembar; item B, base unit kaleng
const HARGA_A = { lembar: { standar: 100_000, tukang: 95_000, langganan: 90_000 }, ikat: { standar: 950_000, tukang: 920_000, langganan: 900_000 } };
const HARGA_B = { kaleng: { standar: 50_000, tukang: 48_000, langganan: 46_000 } };
const AWAL = { A: { qty: 40, biaya: 80_000 }, B: { qty: 20, biaya: 30_000 } };
const PIUTANG_AWAL = 750_000;
const MODAL = 300_000;
const BELI = { A: { qty: 10, harga: 70_000 }, B: { qty: 6, harga: 25_000 } };
const DISKON_S4 = 50_000;
const ONGKIR_S4 = 35_000;
const MANUAL_B = 45_000;
const BAYAR_TEMPO_TUNAI = 100_000;
const BAYAR_AWAL_TRANSFER = 250_000;
const BIAYA = 15_000;
const KAS_BELI = 200_000;
const BANK_BELI = 300_000;

let k: pg.Client;
let pemilik: Perangkat;
let senior: Perangkat;
let kasir: Perangkat;
let HARI = "";
let KEMARIN = "";
let PAJAK: PajakHitungNota;
const ID: J = {}; // ids made in the story
const N: J = {}; // the notas as saved: S1..S7, S1K (the Koreksi replacement), KERTAS
let hargaKertas = 0; // the trip price in force at the end of the paper date
const awal: J = {}; // store-wide figures read at the start

/** SQL Connect answers a UUID as 32 hex digits: every such string in a read, dashed (kontrak normalUuid). */
const rapi = <T>(x: T): T => JSON.parse(JSON.stringify(x), (_k, v) => (typeof v === "string" && /^[0-9a-f]{32}$/i.test(v) ? normalUuid(v) : v));
const baca = async (p: Perangkat, nama: string, v: J): Promise<J> => rapi(await kueri<J>(p.dc, nama, v));
/** Every row of a paged read. */
async function semua(p: Perangkat, nama: string, daftar: string, v: J): Promise<J[]> {
  const hasil: J[] = [];
  for (let lewati = 0; ; lewati += 1000) {
    const r = (await baca(p, nama, { ...v, batas: 1000, lewati }))[daftar] as J[];
    hasil.push(...r);
    if (r.length < 1000) return hasil;
  }
}
const n = (x: unknown) => Number(x ?? 0);
const jumlahkan = (xs: J[], f: string) => xs.reduce((s, x) => s + n(x[f]), 0);

/** An action through route A (AksiLangsung); the answer envelope. The payload is checked by its zod schema (soft:
 *  a schema that refuses what the database takes is a finding, not a stop). */
async function langsung(p: Perangkat, aksi: string, muatan: unknown, kunci: string = randomUUID(), toko: string = CV): Promise<J> {
  const skema = MUATAN[aksi as keyof typeof MUATAN] as { safeParse: (x: unknown) => { success: boolean; error?: unknown } } | undefined;
  if (skema) {
    const z = skema.safeParse(muatan);
    expect.soft(z.success, `zod ${aksi}: ${JSON.stringify(z.error ?? null).slice(0, 400)}`).toBe(true);
  }
  return mutasi<{ hasil: { jawaban: J } }>(p.dc, "AksiLangsung", { aksi, toko, kunci, muatan }).then((d) => d.hasil.jawaban);
}
async function ok(p: Perangkat, aksi: string, muatan: unknown, kunci?: string, toko?: string): Promise<J> {
  const j = await langsung(p, aksi, muatan, kunci, toko);
  expect(j.ok, `${aksi}: ${JSON.stringify(j)}`).toBe(true);
  return j;
}
/** An approval asked by the cashier and decided by the senior, as the PIN function does it (putuskan_persetujuan is
 *  jalur S only: jalankan_aksi_server, as nota-kertas.test.ts and pembelian.test.ts do). */
async function setujuSenior(jenis: string, m: J): Promise<string> {
  const a = await ok(kasir, "minta_persetujuan", { versi: 1, jenis_aksi: jenis, alasan: `Gladi ${jenis}`, ...m });
  const pid = a.data.permintaan_persetujuan.id as string;
  const r = await k.query("SELECT jalankan_aksi_server('putuskan_persetujuan', $1, $2::uuid, $3::uuid, $4::jsonb) AS j",
    [SENIOR, CV, randomUUID(), JSON.stringify({ versi: 1, permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir" })]);
  expect(r.rows[0].j.ok, JSON.stringify(r.rows[0].j)).toBe(true);
  return pid;
}

interface Keranjang {
  baris: J[];
  metode: "tunai" | "transfer" | "tempo";
  uang?: number;
  pelanggan_id?: string | null;
  diskon_nota?: J | null;
  ongkir?: number;
  persetujuan_ongkir_id?: string | null;
}
/** The simpan_nota payload (5.1) of a cart, one payment of the whole total. */
function muatanNota(c: Keranjang, total: number): J {
  return {
    versi: 1, jenis_nota: "eceran", pelanggan_id: c.pelanggan_id ?? null, tingkat_harga: null, persetujuan_tingkat_id: null,
    baris: c.baris, diskon_nota: c.diskon_nota ?? null, ongkir: c.ongkir ?? 0, persetujuan_ongkir_id: c.persetujuan_ongkir_id ?? null,
    persetujuan_tempo_id: null, komisi: null, total_tampil: total, minta_cetak: false, salinan: null, perangkat: "kasir-gladi",
    catatan: `Gladi ${TAG}`,
    pembayaran: [{ metode: c.metode, jumlah: total, uang_diterima: c.metode === "tunai" ? (c.uang ?? total) : null,
      referensi: c.metode === "transfer" ? `TRF-${TAG}` : null }],
  };
}
const baris = (barang: string, sj: string, qty: string, manual: J | null = null) => ({ barang_id: barang, satuan_jual_id: sj, qty, harga_manual: manual });

/** Saves a cart as the till does: total 1 first, the database's total from HARGA_BERUBAH, the same key again. The
 *  database's total must be the hand total `harap`. */
async function jual(c: Keranjang, harap: number): Promise<J> {
  const kunci = randomUUID();
  const coba = await langsung(kasir, "simpan_nota", muatanNota(c, 1), kunci);
  expect(coba.kode, JSON.stringify(coba)).toBe("HARGA_BERUBAH");
  expect.soft(coba.rincian.total, "the database's total against the hand total").toBe(harap);
  return (await ok(kasir, "simpan_nota", muatanNota(c, coba.rincian.total), kunci)).data.nota;
}

/** The tax split of a nota by packages/hitung (the tested twin), for the CV's settings in force. */
function pecah(b: { qty: string; harga: number }[], diskon = 0, ongkir = 0) {
  const m: MasukanHitungNota = { pajak: PAJAK, jenis_nota: "eceran", baris: b.map((x) => ({ qty: x.qty, harga_satuan: x.harga })), diskon, ongkir };
  return hitungNota(m);
}
const RINGKAS = ["total", "harga_jual", "dpp_nilai_lain", "ppn", "pembulatan"] as const;
const ringkas = (x: J) => Object.fromEntries(RINGKAS.map((f) => [f, n(x[f])]));

/** Runs the opening-load tool as the owner does at go-live (spec 11.2 step 5), against posdb (POS_PG_URL). */
function alatMuat(args: string[]): { status: number | null; semua: string } {
  const h = spawnSync(process.execPath, [path.join(AKAR, "tools", "muat-saldo-awal.mjs"), ...args], { cwd: AKAR, encoding: "utf8",
    env: process.env, timeout: 120_000 });
  return { status: h.status, semua: `${h.stdout}\n${h.stderr}` };
}

/** Closes the CV drawer left open (counted = expected), as the other emulator tests do. */
async function tutupLaciTerbuka(): Promise<void> {
  const s = await k.query(`SELECT s.id, s.modal_awal + coalesce((SELECT sum(u.jumlah) FROM mutasi_uang u WHERE u.sesi_kas_id = s.id
      AND u.tempat = 'laci'), 0) AS seharusnya FROM sesi_kas s WHERE s.toko_id = $1 AND s.toko_terbuka IS NOT NULL`, [CV]);
  if (s.rows[0]) await ok(pemilik, "tutup_sesi_kas", { versi: 1, sesi_kas_id: s.rows[0].id, uang_dihitung: Number(s.rows[0].seharusnya) });
}

/** Store-wide daily figures of PenjualanHarian, by "tanggal|metode". */
async function harian(toko: string): Promise<Map<string, J>> {
  const r = await semua(pemilik, "PenjualanHarian", "vPenjualanHarians", { toko, dari: "2026-11-01", sampai: "2099-12-31" });
  return new Map(r.map((x) => [`${x.tanggal}|${x.metode}`, x]));
}
/** Σ of the LaporanPenjualan money columns of a store on one day. */
async function penjualanHari(tanggal: string): Promise<J> {
  const r = await semua(kasir, "LaporanPenjualan", "vLaporanPenjualans", { toko: CV, dari: tanggal, sampai: tanggal });
  return { jumlah: jumlahkan(r, "jumlah"), harga_jual: jumlahkan(r, "hargaJual"), dpp_nilai_lain: jumlahkan(r, "dppNilaiLain"),
    ppn: jumlahkan(r, "ppn") + jumlahkan(r, "ppnTidakDikurangi"), pembulatan: jumlahkan(r, "pembulatan") };
}
/** Everything of TOKO2 the owner can read, plus its ledger row counts (store separation). */
async function potretToko2(): Promise<J> {
  const rentang = { toko: TOKO2, dari: "2026-11-01", sampai: "2099-12-31" };
  const baris = await k.query(`SELECT (SELECT count(*) FROM nota WHERE toko_id = $1)::int AS nota,
      (SELECT count(*) FROM pembayaran WHERE toko_id = $1)::int AS pembayaran, (SELECT count(*) FROM mutasi_uang WHERE toko_id = $1)::int AS uang,
      (SELECT count(*) FROM mutasi_stok WHERE toko_id = $1)::int AS stok, (SELECT count(*) FROM lapisan_stok WHERE toko_id = $1)::int AS lapisan,
      (SELECT count(*) FROM sesi_kas WHERE toko_id = $1)::int AS sesi, (SELECT count(*) FROM piutang_awal WHERE toko_id = $1)::int AS piutang,
      (SELECT count(*) FROM pembelian WHERE toko_id = $1)::int AS pembelian, (SELECT count(*) FROM stok_opname WHERE toko_id = $1)::int AS opname,
      (SELECT count(*) FROM kejadian_nota WHERE toko_id = $1)::int AS kejadian`, [TOKO2]);
  return {
    baris: baris.rows[0],
    stok: await semua(pemilik, "LaporanStokNilai", "vLaporanStokNilais", { toko: TOKO2 }),
    piutang: await semua(pemilik, "PiutangUmur", "vPiutangUmurs", { toko: TOKO2 }),
    harian: await semua(pemilik, "PenjualanHarian", "vPenjualanHarians", rentang),
    penjualan: await semua(pemilik, "LaporanPenjualan", "vLaporanPenjualans", rentang),
    pengeluaran: await semua(pemilik, "LaporanPengeluaranNilai", "vLaporanPengeluaranNilais", rentang),
    pembelian: await semua(pemilik, "LaporanPembelian", "vLaporanPembelians", rentang),
    supplier: (await baca(pemilik, "SaldoSupplier", { toko: TOKO2 })).vSaldoSuppliers,
  };
}

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, senior, kasir] = await Promise.all([masuk(PEMILIK), masuk(SENIOR), masuk(KASIR)]);
  HARI = (await k.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
  // the paper date: the day before today, never before the store's first selling day (as nota-kertas.test.ts)
  KEMARIN = (await k.query("SELECT greatest(tanggal_wib(now()) - 1, mulai_jual)::text AS t FROM toko WHERE id = $1", [CV])).rows[0].t;
  const p = (await k.query(`SELECT pkp, aturan_pembulatan, tarif_ppn_bp, dpp_pembilang, dpp_penyebut, dasar_ppn_faktur, dasar_ppn_eceran
    FROM pengaturan_pajak WHERE toko_id = $1 AND berlaku_mulai <= $2::date ORDER BY berlaku_mulai DESC LIMIT 1`, [CV, HARI])).rows[0];
  PAJAK = p as PajakHitungNota;
  // the store-wide figures before the story (deltas are compared at the end)
  awal.harian = await harian(CV);
  awal.hari = await penjualanHari(HARI);
  awal.kemarin = await penjualanHari(KEMARIN);
  awal.piutang = jumlahkan(await semua(kasir, "PiutangUmur", "vPiutangUmurs", { toko: CV }), "sisa");
  awal.trip = (await semua(kasir, "LaporanStok", "vLaporanStoks", { toko: CV })).find((x) => x.barangId === BRG.trip)?.stok;
  awal.toko2 = await potretToko2();
}, 120_000);
afterAll(async () => {
  await Promise.all([pemilik, senior, kasir].map((x) => x?.tutup()));
  await k?.end();
});

describe("gladi: the go-live sequence on the CV, reconciled", () => {
  // ---------------------------------------------------------------------------------------------- 1. opening
  it("1a. the owner makes two items with prices and a tempo customer (master data before the load)", async () => {
    const a = await ok(pemilik, "simpan_barang", { versi: 1, barang: { id: null, kode: KODE.A, nama: `Triplek Gladi ${TAG}`, kategori: KATEGORI,
      satuan_dasar: "lembar" }, satuan: [{ id: null, satuan: "lembar", isi: "1" }, { id: null, satuan: "ikat", isi: "10" }] });
    const b = await ok(pemilik, "simpan_barang", { versi: 1, barang: { id: null, kode: KODE.B, nama: `Lem Gladi ${TAG}`, kategori: KATEGORI,
      satuan_dasar: "kaleng" }, satuan: [{ id: null, satuan: "kaleng", isi: "1" }] });
    const sj = (j: J, s: string) => (j.data.satuan as J[]).find((x) => x.satuan === s)!.id as string;
    Object.assign(ID, { A: a.data.barang.id, B: b.data.barang.id, A_lembar: sj(a, "lembar"), A_ikat: sj(a, "ikat"), B_kaleng: sj(b, "kaleng") });
    const harga = (s: string, h: J) => Object.entries(h).map(([tingkat, x]) => ({ satuan_jual_id: s, tingkat, harga: x }));
    await ok(pemilik, "ubah_harga", { versi: 1, harga: [...harga(ID.A_lembar, HARGA_A.lembar), ...harga(ID.A_ikat, HARGA_A.ikat),
      ...harga(ID.B_kaleng, HARGA_B.kaleng)] });
    const p = await ok(pemilik, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: KODE.P, nama: `Toko Bangunan Gladi ${TAG}`,
      jenis: "tukang", orang_badan: "orang_pribadi", telepon: "081200009999" } });
    ID.P = p.data.pelanggan.id;
    await ok(pemilik, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: ID.P, tingkat_harga: "tukang", tempo_boleh: true,
      limit_tempo: 5_000_000, lama_tempo_hari: 30 });
  });

  it("1b. opening stock through the opening-load tool (--stok-tambahan: posdb's CV already has a stock load)", () => {
    const dir = folderSementara("gladi");
    const hitung = tulisBerkas(dir, "hitung.xlsx", berkasHitung([{ nama: "Hitung", baris: [[KODE.A, AWAL.A.qty], [KODE.B, AWAL.B.qty]] }]));
    const barang = tulisBerkas(dir, "barang.xlsx", berkasBarang([[KODE.A, "lembar", 1, AWAL.A.biaya], [KODE.B, "kaleng", 1, AWAL.B.biaya]]));
    const h = alatMuat(["stok", "--toko", "CV", "--hitung", hitung, "--barang", barang, "--stok-tambahan", "--nomor-batch", `GLADI-STOK-${TAG}`, "--muat"]);
    expect(h.status, h.semua).toBe(0);
    // control total: 40 x 80,000 + 20 x 30,000 = 3,800,000
    expect(h.semua).toMatch(/batch GLADI-STOK-\S+ dimuat/);
    expect(h.semua).toContain("Rp 3.800.000");
  });

  it("1c. the customer's Piutang awal through the opening-load tool", async () => {
    const dir = folderSementara("gladi");
    const jatuh = (await k.query("SELECT (tanggal_wib(now()) + 30)::text AS t")).rows[0].t as string;
    const f = tulisBerkas(dir, "pelanggan.xlsx", berkasPiutang([[KODE.P, "CV", `GLD-${TAG}`, "2026-11-15", jatuh, PIUTANG_AWAL, "Ya", null]]));
    const h = alatMuat(["piutang_awal", "--toko", "CV", "--pelanggan", f, "--nomor-batch", `GLADI-PIU-${TAG}`, "--muat"]);
    expect(h.status, h.semua).toBe(0);
    const r = await k.query("SELECT id, jumlah::bigint AS j FROM piutang_awal WHERE toko_id = $1 AND pelanggan_id = $2", [CV, ID.P]);
    expect(r.rows.map((x) => Number(x.j))).toEqual([PIUTANG_AWAL]);
    ID.piutangAwal = r.rows[0].id;
  });

  it("1d. the float: the drawer left open is closed, today's opened with the float", async () => {
    await tutupLaciTerbuka();
    const s = await ok(kasir, "buka_sesi_kas", { versi: 1, modal_awal: MODAL });
    ID.sesi = s.data.sesi_kas.id;
  });

  // ---------------------------------------------------------------------------------------------- 2. selling day
  it("2a. S1 cash: A 2 lembar + B 1 kaleng at the standard prices", async () => {
    N.S1 = await jual({ metode: "tunai", uang: 300_000, baris: [baris(ID.A, ID.A_lembar, "2"), baris(ID.B, ID.B_kaleng, "1")] },
      2 * 100_000 + 1 * 50_000);
  });
  it("2b. S2 transfer: B 3 kaleng", async () => {
    N.S2 = await jual({ metode: "transfer", baris: [baris(ID.B, ID.B_kaleng, "3")] }, 3 * 50_000);
  });
  it("2c. S3 tempo to the customer at its tukang prices: A 3 lembar", async () => {
    N.S3 = await jual({ metode: "tempo", pelanggan_id: ID.P, baris: [baris(ID.A, ID.A_lembar, "3")] }, 3 * 95_000);
    expect(N.S3.tingkat_harga).toBe("tukang");
  });
  it("2d. S4 cash with a nota discount above the free limit (senior approval) and a delivery fee: A 4 lembar", async () => {
    const total = 4 * 100_000 - DISKON_S4 + ONGKIR_S4; // 385,000
    const kunci = randomUUID();
    const pid = await setujuSenior("diskon", { nota_id: null, rincian: { total_tampil: total, jumlah: DISKON_S4, kunci_perangkat: kunci, pelanggan_id: null } });
    const c: Keranjang = { metode: "tunai", baris: [baris(ID.A, ID.A_lembar, "4")], diskon_nota: { jumlah: DISKON_S4, persetujuan_id: pid }, ongkir: ONGKIR_S4 };
    N.S4 = (await ok(kasir, "simpan_nota", muatanNota(c, total), kunci)).data.nota;
    expect([N.S4.subtotal, N.S4.diskon, N.S4.ongkir, N.S4.total]).toEqual([400_000, DISKON_S4, ONGKIR_S4, total]);
  });
  it("2e. S5 cash in a non-base unit: A 1 ikat (10 lembar)", async () => {
    N.S5 = await jual({ metode: "tunai", uang: 1_000_000, baris: [baris(ID.A, ID.A_ikat, "1")] }, 950_000);
    expect(N.S5.baris[0]).toMatchObject({ satuan: "ikat", qty: "1.000" });
    expect(Number(N.S5.baris[0].isi)).toBe(10);
    // the stock went out in base units: 10 lembar of A
    const m = await k.query("SELECT sum(qty)::numeric(14,3)::text AS q FROM mutasi_stok WHERE nota_id = $1", [N.S5.id]);
    expect(m.rows[0].q).toBe("-10.000");
  });
  it("2f. S6 cash at a manual price with the senior's approval: B 2 kaleng at 45,000", async () => {
    const total = 2 * MANUAL_B; // 90,000
    const kunci = randomUUID();
    const pid = await setujuSenior("harga_manual", { nota_id: null, rincian: { total_tampil: total, satuan_jual_id: ID.B_kaleng, harga: MANUAL_B,
      kunci_perangkat: kunci, pelanggan_id: null } });
    const c: Keranjang = { metode: "tunai", baris: [baris(ID.B, ID.B_kaleng, "2", { harga: MANUAL_B, persetujuan_id: pid })] };
    N.S6 = (await ok(kasir, "simpan_nota", muatanNota(c, total), kunci)).data.nota;
    expect(N.S6.baris[0]).toMatchObject({ sumber_harga: "manual", harga_satuan: MANUAL_B });
  });
  it("2g. S7 cash: B 1 kaleng (to be cancelled)", async () => {
    N.S7 = await jual({ metode: "tunai", baris: [baris(ID.B, ID.B_kaleng, "1")] }, 50_000);
  });

  it("2h. Koreksi of S1 (senior approval): A 2 + B 2 = 300,000; 250,000 carried, 50,000 more in cash", async () => {
    const c: Keranjang = { metode: "tunai", baris: [baris(ID.A, ID.A_lembar, "2"), baris(ID.B, ID.B_kaleng, "2")] };
    const total = 2 * 100_000 + 2 * 50_000;
    const { versi: _v, pembayaran: _p, ...pengganti } = muatanNota(c, total);
    const pid = await setujuSenior("koreksi", { nota_id: N.S1.id, rincian: { pengganti: { ...pengganti, total_tampil: total } } });
    const j = await ok(kasir, "koreksi_nota", { versi: 1, nota_id: N.S1.id, alasan: "Gladi: salah jumlah lem", persetujuan_id: pid, pengganti,
      selisih: { metode: "tunai", uang_diterima: total - 250_000, referensi: null } });
    expect(j.data.selisih).toMatchObject({ arah: "tambah", jumlah: total - 250_000 });
    expect(j.data.pindahan).toMatchObject({ jumlah: 250_000 });
    N.S1K = j.data.nota_baru;
    expect(N.S1K).toMatchObject({ asal: "pengganti", mengganti_nota_id: N.S1.id, total });
  });

  it("2i. Batalkan of S7 (senior approval): the 50,000 back in cash", async () => {
    const pid = await setujuSenior("batalkan", { nota_id: N.S7.id, rincian: {} });
    const j = await ok(kasir, "batalkan_nota", { versi: 1, nota_id: N.S7.id, alasan: "Gladi: pembeli batal", persetujuan_id: pid,
      pengembalian: { metode: "tunai", referensi: null } });
    expect(j.data.pengembalian).toMatchObject({ jumlah: 50_000, metode: "tunai" });
  });

  it("2j. a paper nota dated yesterday (senior approval): 1 lembar of the seeded trip at yesterday's standard price", async () => {
    // the price in force at the end of the paper date (harga is append-only, each row from its dibuat_pada)
    hargaKertas = Number((await k.query(`SELECT h.harga FROM harga h WHERE h.satuan_jual_id = $1 AND h.tingkat = 'standar'
        AND h.dibuat_pada < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Jakarta') ORDER BY h.dibuat_pada DESC LIMIT 1`, [SJ.trip_lembar, KEMARIN])).rows[0].harga);
    const nomor = `PK-GL-${TAG}`;
    const kunci = randomUUID();
    const c: Keranjang = { metode: "tunai", baris: [baris(BRG.trip, SJ.trip_lembar, "1")] };
    const kertas = (total: number, pid: string) => { const { versi: _v, ...nota } = muatanNota(c, total); return { versi: 1, nomor_kertas: nomor,
      tanggal_kertas: KEMARIN, persetujuan_id: pid, nota }; };
    const coba = await langsung(kasir, "simpan_nota_kertas", kertas(1, randomUUID()), randomUUID());
    expect(coba.kode, JSON.stringify(coba)).toBe("HARGA_BERUBAH");
    expect.soft(coba.rincian.total, "paper total = 1 x the price in force at the end of the paper date").toBe(hargaKertas);
    const total = coba.rincian.total as number;
    const pid = await setujuSenior("nota_kertas", { nota_id: null, rincian: { total_tampil: total, nomor_kertas: nomor, tanggal_kertas: KEMARIN,
      kunci_perangkat: kunci, pelanggan_id: null } });
    N.KERTAS = (await ok(kasir, "simpan_nota_kertas", kertas(total, pid), kunci)).data.nota;
    expect(N.KERTAS).toMatchObject({ asal: "kertas", tanggal: KEMARIN, tanggal_dimasukkan: HARI });
  });

  it("2k. kwitansi: 100,000 cash on the tempo nota S3, 250,000 by transfer on the Piutang awal", async () => {
    const a = await ok(kasir, "terima_pembayaran_tempo", { versi: 1, nota_id: N.S3.id, metode: "tunai", jumlah: BAYAR_TEMPO_TUNAI,
      uang_diterima: BAYAR_TEMPO_TUNAI, referensi: null, minta_cetak: false, perangkat: "kasir-gladi" });
    expect(a.data.pembayaran.sisa_sesudah).toBe(3 * 95_000 - BAYAR_TEMPO_TUNAI);
    const b = await ok(kasir, "terima_pembayaran_tempo", { versi: 1, piutang_awal_id: ID.piutangAwal, metode: "transfer", jumlah: BAYAR_AWAL_TRANSFER,
      uang_diterima: null, referensi: `TRF-AWAL-${TAG}`, minta_cetak: false, perangkat: "kasir-gladi" });
    expect(b.data.pembayaran.sisa_sesudah).toBe(PIUTANG_AWAL - BAYAR_AWAL_TRANSFER);
  });

  it("2l. a cash-out from the drawer (biaya 15,000)", async () => {
    await ok(kasir, "catat_kas_keluar", { versi: 1, jenis: "biaya", jumlah: BIAYA, catatan: `Parkir gladi ${TAG}` });
  });

  it("2m. a phone asks a reprint of S4 (minta_cetak); the till lists it and marks it printed", async () => {
    const m = await ok(senior, "minta_cetak", { versi: 1, jenis_dokumen: "nota", nota_id: N.S4.id, salinan: 1, perangkat: "ponsel-gladi" });
    const id = m.data.antrian_cetak.id as string;
    const l = (await baca(kasir, "AntrianCetak", { toko: CV })).antrianCetaks as J[];
    expect(l.find((x) => x.id === id)).toMatchObject({ jenisDokumen: "nota", perangkat: "ponsel-gladi", cetakUlang: true,
      nota: { id: N.S4.id, nomor: N.S4.nomor } });
    expect((await ok(kasir, "tandai_cetak", { versi: 1, antrian_cetak_id: id, status: "dicetak" })).data.antrian_cetak)
      .toMatchObject({ status: "dicetak", dicetak_oleh: KASIR });
    expect(((await baca(kasir, "AntrianCetak", { toko: CV })).antrianCetaks as J[]).some((x) => x.id === id)).toBe(false);
  });

  // ---------------------------------------------------------------------------------------------- 3. purchase
  it("3. a purchase with PPN from a PKP supplier (prices excl. PPN), 200,000 paid from the drawer, then 300,000 from the bank", async () => {
    const npwp = `9${String(Date.now()).slice(-15).padStart(15, "0")}`;
    const s = await ok(pemilik, "simpan_supplier", { versi: 1, supplier: { id: null, nama: `PT Pemasok Gladi ${TAG}`, npwp, pkp: true,
      harga_termasuk_ppn: false, tempo_hari: 30 } });
    ID.supplier = s.data.supplier.id;
    // per line (3.7, supplier PKP, excl. PPN): L, DPP = bb(L·11, 12), PPN = bb(DPP·1200, 10000), payable L + PPN
    //   A 10 x 70,000 = 700,000: DPP 641,667 (7,700,000/12 = 641,666.67), PPN 77,000 (77,000.04), payable 777,000
    //   B  6 x 25,000 = 150,000: DPP 137,500, PPN 16,500, payable 166,500
    const total = 777_000 + 166_500; // 943,500
    const p = await ok(pemilik, "simpan_pembelian", { versi: 1, supplier_id: ID.supplier, nomor_nota: `GLD-BELI-${TAG}`, tanggal_nota: HARI,
      tanggal_terima: HARI, cara_bayar: "tempo", harga_termasuk_ppn: false, total_tampil: total, catatan: null,
      baris: [{ barang_id: ID.A, satuan_jual_id: ID.A_lembar, qty: String(BELI.A.qty), harga_satuan: BELI.A.harga },
        { barang_id: ID.B, satuan_jual_id: ID.B_kaleng, qty: String(BELI.B.qty), harga_satuan: BELI.B.harga }] });
    ID.pembelian = p.data.pembelian.id;
    // the answer carries no dpp_nilai_lain; LaporanPembelian does (6e)
    const x = p.data.pembelian;
    expect.soft([n(x.total), n(x.harga_jual), n(x.ppn), n(x.pembulatan_pajak), n(x.dasar_biaya), n(x.sisa_utang), x.ppn_dapat_dikreditkan], "purchase answer")
      .toEqual([total, 850_000, 77_000 + 16_500, 0, 850_000, total, true]);
    const kas = await ok(kasir, "catat_kas_keluar", { versi: 1, jenis: "pembelian_tunai", jumlah: KAS_BELI, catatan: `Bayar sopir gladi ${TAG}` });
    const kt = await ok(pemilik, "kaitkan_kas_pembelian", { versi: 1, mutasi_uang_id: kas.data.mutasi_uang.id, pembelian_id: ID.pembelian, jumlah: KAS_BELI });
    expect.soft(kt.data.sisa_utang).toBe(total - KAS_BELI);
    const b = await ok(pemilik, "bayar_supplier", { versi: 1, supplier_id: ID.supplier, tempat: "rekening", jumlah: BANK_BELI,
      referensi: `TRF-BELI-${TAG}`, alokasi: [{ pembelian_id: ID.pembelian, jumlah: BANK_BELI }] });
    expect.soft(b.data.tagihan).toEqual([expect.objectContaining({ id: ID.pembelian, sisa_sesudah: total - KAS_BELI - BANK_BELI })]);
  });

  // ---------------------------------------------------------------------------------------------- 4. closing
  // The drawer: float + cash taken on notas (S1, S4, S5, S6, S7, the Koreksi difference, the paper nota) - the S7 refund
  // + the cash kwitansi - the cash-outs (biaya, pembelian_tunai).
  const tunaiNota = () => 250_000 + 385_000 + 950_000 + 90_000 + 50_000 + 50_000 + hargaKertas;
  const kasKeluar = 50_000 + BIAYA + KAS_BELI;
  const seharusnya = () => MODAL + tunaiNota() - kasKeluar + BAYAR_TEMPO_TUNAI;

  it("4. the drawer report before closing, then the closing: expected = float + cash sales - refunds - cash-outs + cash kwitansi", async () => {
    const s = await baca(kasir, "SesiKasAktif", { toko: CV });
    const v = s.vSesiKases[0] as J;
    expect(v.sesiKasId).toBe(ID.sesi);
    expect.soft({ modal: n(v.modalAwal), penjualanTunai: n(v.penjualanTunai), pelunasan: n(v.pelunasan), kasKeluar: n(v.kasKeluar),
      kasMasuk: n(v.kasMasuk), setorBank: n(v.setorBank), seharusnya: n(v.uangSeharusnya) }, "SesiKasAktif").toEqual({ modal: MODAL,
      penjualanTunai: tunaiNota(), pelunasan: BAYAR_TEMPO_TUNAI, kasKeluar: -kasKeluar, kasMasuk: 0, setorBank: 0, seharusnya: seharusnya() });
    expect.soft(jumlahkan(s.mutasiUangs, "jumlah"), "Σ the drawer's rows").toBe(seharusnya() - MODAL);
    const t = await ok(kasir, "tutup_sesi_kas", { versi: 1, sesi_kas_id: ID.sesi, uang_dihitung: seharusnya(), catatan: null, minta_cetak: false, perangkat: null });
    expect.soft([n(t.data.sesi_kas.uang_seharusnya), n(t.data.sesi_kas.selisih)], "closing").toEqual([seharusnya(), 0]);
    expect.soft(t.data.ringkasan.per_jenis, "closing per kind").toEqual({ penjualan: tunaiNota(), pengembalian: -50_000,
      pelunasan_tempo: BAYAR_TEMPO_TUNAI, biaya: -BIAYA, pembelian_tunai: -KAS_BELI });
    const kb = (t.data.ringkasan.koreksi_batal as J[]).filter((x) => [N.S1.nomor, N.S7.nomor].includes(x.nomor));
    expect.soft(kb.map((x) => [x.nomor, x.jenis, x.nota_pengganti])).toEqual([[N.S1.nomor, "diganti", N.S1K.nomor], [N.S7.nomor, "dibatalkan", null]]);
  });

  // ---------------------------------------------------------------------------------------------- 5. stock count
  // System stock before the count (base units): A 40 - 2 (S1K) - 3 - 4 - 10 + 10 = 31; B 20 - 2 (S1K) - 3 - 2 + 6 = 19
  // (S1's own units came back with the Koreksi, S7's with the Batalkan). B is counted one short.
  const TERJUAL = { A: 2 + 3 + 4 + 10, B: 2 + 3 + 2 }; // net units sold of the standing notas: 19 and 7
  const STOK_A = AWAL.A.qty - TERJUAL.A + BELI.A.qty;
  const STOK_B = AWAL.B.qty - TERJUAL.B + BELI.B.qty;

  it("5. a count: link made by buatTautanHitung, opened and sent through tautanHitung, closed, approved", async () => {
    const lama = await k.query("SELECT o.id FROM stok_opname o WHERE o.toko_id = $1 AND _status_opname(o.id) IN ('dibuka', 'ditutup')", [CV]);
    for (const r of lama.rows) await ok(pemilik, "batalkan_opname", { versi: 1, stok_opname_id: r.id, alasan: `Sisa uji, gladi ${TAG}` });
    const m = await ok(pemilik, "mulai_opname", { versi: 1, jenis: "stok", lengkap: false, area: [AREA], judul: `Gladi ${TAG}`, catatan: null });
    ID.opname = m.data.stok_opname.id;
    const buat = await httpsCallable<J, J>(pemilik.fungsi, "buatTautanHitung")({ toko: CV, kunci: randomUUID(), stok_opname_id: ID.opname,
      nama_penghitung: "Penghitung Gladi", area: [AREA] });
    expect(buat.data.jawaban.ok, JSON.stringify(buat.data)).toBe(true);
    const kode = /#k=([A-Za-z0-9_-]{43})$/.exec(String(buat.data.tautan))?.[1];
    expect(kode, String(buat.data.tautan)).toBeTruthy();
    const ponsel = randomBytes(32).toString("base64url");
    const hitung = httpsCallable<J, J>(kasir.fungsi, "tautanHitung");
    const b = await hitung({ metode: "buka", kode, perangkat: ponsel });
    expect(b.data.jawaban.ok, JSON.stringify(b.data.jawaban)).toBe(true);
    expect((b.data.barang as J[]).map((x) => normalUuid(x.barang_id))).toEqual(expect.arrayContaining([ID.A, ID.B]));
    const t = new Date().toISOString();
    const kirim = await hitung({ metode: "kirim", kode, perangkat: ponsel, kunci: randomUUID(), waktu_kirim_ponsel: t, baris: [
      { barang_id: ID.A, satuan_jual_id: ID.A_lembar, qty: String(STOK_A), area: AREA, diketik_pada: t },
      { barang_id: ID.B, satuan_jual_id: ID.B_kaleng, qty: String(STOK_B - 1), area: AREA, diketik_pada: t }] });
    expect(kirim.data.jawaban.ok, JSON.stringify(kirim.data.jawaban)).toBe(true);
    await ok(pemilik, "tutup_hitung_opname", { versi: 1, stok_opname_id: ID.opname, buka_lagi: false });
    await ok(pemilik, "setujui_opname", { versi: 1, stok_opname_id: ID.opname, tidak_dihitung: [], catatan: null });
  });

  // ---------------------------------------------------------------------------------------------- 6. reconciliation
  // The notas that stand (S1 replaced by S1K, S7 cancelled) and their tax split by packages/hitung.
  const berdiri = () => [
    { nota: N.S1K, h: pecah([{ qty: "2", harga: 100_000 }, { qty: "2", harga: 50_000 }]) },
    { nota: N.S2, h: pecah([{ qty: "3", harga: 50_000 }]) },
    { nota: N.S3, h: pecah([{ qty: "3", harga: 95_000 }]) },
    { nota: N.S4, h: pecah([{ qty: "4", harga: 100_000 }], DISKON_S4, ONGKIR_S4) },
    { nota: N.S5, h: pecah([{ qty: "1", harga: 950_000 }]) },
    { nota: N.S6, h: pecah([{ qty: "2", harga: MANUAL_B }]) },
    { nota: N.KERTAS, h: pecah([{ qty: "1", harga: hargaKertas }]) },
  ];
  const berakhir = () => [
    { nota: N.S1, h: pecah([{ qty: "2", harga: 100_000 }, { qty: "1", harga: 50_000 }]) },
    { nota: N.S7, h: pecah([{ qty: "1", harga: 50_000 }]) },
  ];
  const TOTAL_HARI = 300_000 + 150_000 + 285_000 + 385_000 + 950_000 + 90_000; // 2,160,000: the standing notas of today

  it("6a. each nota's saved tax split is packages/hitung's", () => {
    for (const { nota, h } of [...berdiri(), ...berakhir()]) expect.soft(ringkas(nota), nota.nomor).toEqual(ringkas(h));
    expect.soft(berdiri().reduce((s, x) => s + x.h.total, 0) - hargaKertas, "Σ standing totals of today").toBe(TOTAL_HARI);
  });

  it("6b. LaporanPenjualan: per nota, + on its date and - when ended; Σ = the standing notas, tax split included", async () => {
    const r = await semua(kasir, "LaporanPenjualan", "vLaporanPenjualans", { toko: CV, dari: KEMARIN, sampai: HARI });
    const per = (id: string) => r.filter((x) => x.notaId === id);
    for (const { nota, h } of berdiri()) {
      const x = per(nota.id);
      expect.soft(x.every((y) => y.arah === "jual" && y.status === "aktif" && y.tanggal === nota.tanggal), `${nota.nomor} rows`).toBe(true);
      expect.soft({ total: jumlahkan(x, "jumlah"), harga_jual: jumlahkan(x, "hargaJual"), dpp_nilai_lain: jumlahkan(x, "dppNilaiLain"),
        ppn: jumlahkan(x, "ppn"), pembulatan: jumlahkan(x, "pembulatan") }, nota.nomor).toEqual(ringkas(h));
    }
    for (const { nota } of berakhir()) {
      const x = per(nota.id);
      expect.soft(x.length, `${nota.nomor}: a jual and a balik row per line`).toBe(2 * nota.baris.length);
      expect.soft(x.map((y) => y.arah).sort(), `${nota.nomor} arah`).toEqual([...x.filter((y) => y.arah === "jual").map(() => "balik"),
        ...x.filter((y) => y.arah === "jual").map(() => "jual")]);
      expect.soft(["jumlah", "hargaJual", "dppNilaiLain", "ppn", "pembulatan"].map((f) => jumlahkan(x, f)), `${nota.nomor} nets to 0`).toEqual([0, 0, 0, 0, 0]);
    }
    expect.soft(per(N.S1.id)[0]?.status).toBe("diganti");
    expect.soft(per(N.S7.id)[0]?.status).toBe("dibatalkan");
    // store-wide: the change of each day's sums since the start is exactly the story's
    const sum = (xs: { h: J }[], f: string) => xs.reduce((s, x) => s + n(x.h[f]), 0);
    const hari = berdiri().filter((x) => x.nota.tanggal === HARI);
    const delta = (a: J, b: J) => Object.fromEntries(Object.keys(a).map((f) => [f, a[f] - b[f]]));
    expect.soft(delta(await penjualanHari(HARI), awal.hari), `LaporanPenjualan ${HARI} delta`).toEqual({ jumlah: TOTAL_HARI,
      harga_jual: sum(hari, "harga_jual"), dpp_nilai_lain: sum(hari, "dpp_nilai_lain"), ppn: sum(hari, "ppn"), pembulatan: sum(hari, "pembulatan") });
    const k1 = berdiri().find((x) => x.nota === N.KERTAS)!.h;
    expect.soft(delta(await penjualanHari(KEMARIN), awal.kemarin), `LaporanPenjualan ${KEMARIN} delta (the paper nota)`).toEqual({
      jumlah: hargaKertas, harga_jual: k1.harga_jual, dpp_nilai_lain: k1.dpp_nilai_lain, ppn: k1.ppn, pembulatan: k1.pembulatan });
  });

  it("6c. PenjualanHarian: the money taken today by method (the paper nota's cash is today's)", async () => {
    const sekarang = await harian(CV);
    const beda = (tanggal: string, metode: string) => {
      const a = sekarang.get(`${tanggal}|${metode}`) ?? {};
      const b = awal.harian.get(`${tanggal}|${metode}`) ?? {};
      return Object.fromEntries(["masuk", "kembali", "jumlah", "pindahan", "pelunasan"].map((f) => [f, n(a[f]) - n(b[f])]));
    };
    const masukTunai = tunaiNota();
    expect.soft(beda(HARI, "tunai"), "tunai").toEqual({ masuk: masukTunai, kembali: 50_000, jumlah: masukTunai - 50_000, pindahan: 0,
      pelunasan: BAYAR_TEMPO_TUNAI });
    expect.soft(beda(HARI, "transfer"), "transfer").toEqual({ masuk: 150_000, kembali: 0, jumlah: 150_000, pindahan: 0, pelunasan: BAYAR_AWAL_TRANSFER });
    expect.soft(beda(HARI, "tempo"), "tempo").toEqual({ masuk: 285_000, kembali: 0, jumlah: 285_000, pindahan: 0, pelunasan: 0 });
    expect.soft(beda(HARI, "pindahan"), "pindahan (the Koreksi's carried 250,000)").toEqual({ masuk: 0, kembali: 0, jumlah: 0, pindahan: 250_000, pelunasan: 0 });
    for (const m of ["tunai", "transfer", "tempo", "pindahan"]) {
      expect.soft(beda(KEMARIN, m), `${KEMARIN} ${m} unchanged`).toEqual({ masuk: 0, kembali: 0, jumlah: 0, pindahan: 0, pelunasan: 0 });
    }
  });

  it("6d. PiutangUmur: credit sales + Piutang awal - payments, per bill and store-wide", async () => {
    const r = await semua(kasir, "PiutangUmur", "vPiutangUmurs", { toko: CV, pelanggan: ID.P });
    expect.soft(r.map((x) => [x.jenis, x.notaId ?? x.piutangAwalId, n(x.jumlahAwal), n(x.sisa)]).sort(), "the customer's bills").toEqual([
      ["nota", N.S3.id, 285_000, 285_000 - BAYAR_TEMPO_TUNAI], ["piutang_awal", ID.piutangAwal, PIUTANG_AWAL, PIUTANG_AWAL - BAYAR_AWAL_TRANSFER]].sort());
    const harap = 285_000 + PIUTANG_AWAL - BAYAR_TEMPO_TUNAI - BAYAR_AWAL_TRANSFER; // 685,000
    expect.soft(jumlahkan(r, "sisa")).toBe(harap);
    expect.soft(jumlahkan(await semua(kasir, "PiutangUmur", "vPiutangUmurs", { toko: CV }), "sisa") - awal.piutang, "store-wide delta").toBe(harap);
    const t = (await baca(kasir, "TagihanPelanggan", { toko: CV, pelanggan: ID.P })).vTagihanTerbukas as J[];
    expect.soft(jumlahkan(t, "sisa"), "the till's open bills (TagihanPelanggan)").toBe(harap);
    const d = (await baca(kasir, "DaftarPelanggan", { toko: CV, cari: KODE.P, batas: 10, lewati: 0 })).vPelangganTokos as J[];
    expect.soft(n(d.find((x) => x.kode === KODE.P)?.saldoTempo), "the till's tempo balance").toBe(harap);
  });

  it("6e. purchases and supplier debt: LaporanPembelian, its lines, TagihanSupplier, SaldoSupplier", async () => {
    const v = { toko: CV, dari: HARI, sampai: HARI, supplier: ID.supplier };
    const p = await semua(pemilik, "LaporanPembelian", "vLaporanPembelians", v);
    const sisa = 943_500 - KAS_BELI - BANK_BELI; // 443,500
    expect.soft(p.map((x) => [x.pembelianId, x.status, n(x.hargaJual), n(x.dppNilaiLain), n(x.ppn), n(x.total), n(x.dasarBiaya), n(x.sisaUtang),
      x.ppnDapatDikreditkan])).toEqual([[ID.pembelian, "aktif", 850_000, 641_667 + 137_500, 93_500, 943_500, 850_000, sisa, true]]);
    const l = await semua(pemilik, "LaporanPembelianBaris", "vLaporanPembelianBarises", v);
    expect.soft(l.map((x) => [x.barangId, x.qtyDasar, n(x.biayaSatuan), n(x.modal), n(x.dasarBiaya)]).sort()).toEqual([
      [ID.A, "10.000", 70_000, 70_000, 700_000], [ID.B, "6.000", 25_000, 25_000, 150_000]].sort());
    const t = (await baca(pemilik, "TagihanSupplier", { toko: CV, supplier: ID.supplier })).vUtangSuppliers as J[];
    expect.soft(t.map((x) => [x.pembelianId, n(x.total), n(x.dibayar), n(x.sisa)])).toEqual([[ID.pembelian, 943_500, KAS_BELI + BANK_BELI, sisa]]);
    const s = ((await baca(pemilik, "SaldoSupplier", { toko: CV })).vSaldoSuppliers as J[]).find((x) => x.supplierId === ID.supplier);
    expect.soft([n(s?.utang), n(s?.kredit)]).toEqual([sisa, 0]);
  });

  it("6f. LaporanPengeluaran: the drawer's money-out rows of the session = the closing's cash-outs", async () => {
    const r = (await semua(kasir, "LaporanPengeluaran", "vLaporanPengeluarans", { toko: CV, dari: HARI, sampai: HARI }))
      .filter((x) => x.sesiKasId === ID.sesi);
    expect.soft(r.map((x) => [x.jenis, n(x.jumlah), x.notaId ?? null]).sort()).toEqual([["biaya", BIAYA, null], ["pembelian_tunai", KAS_BELI, null],
      ["pengembalian", 50_000, N.S7.id]].sort());
  });

  // stock: opening + purchase - net sales - the count's shortfall; value by FIFO (sales took the oldest layer, the opening)
  const AKHIR = { A: STOK_A, B: STOK_B - 1 };
  const NILAI = {
    A: (AWAL.A.qty - TERJUAL.A) * AWAL.A.biaya + BELI.A.qty * BELI.A.harga, // 21 x 80,000 + 10 x 70,000 = 2,380,000
    B: (AWAL.B.qty - TERJUAL.B - 1) * AWAL.B.biaya + BELI.B.qty * BELI.B.harga, // 12 x 30,000 + 6 x 25,000 = 510,000
  };
  const HPP = { A: TERJUAL.A * AWAL.A.biaya, B: TERJUAL.B * AWAL.B.biaya }; // net units sold x the opening layer's cost

  it("6g. the count's report: A matches, B one short valued FIFO at the opening layer's cost", async () => {
    const v = { toko: CV, dari: HARI, sampai: HARI, opname: ID.opname };
    const r = await semua(kasir, "LaporanOpnameBaris", "vLaporanOpnameBarises", v);
    expect.soft(r.map((x) => [x.barangId, x.qtyHitung, x.qtySistem, x.selisih]).sort()).toEqual([
      [ID.A, `${STOK_A}.000`, `${STOK_A}.000`, "0.000"], [ID.B, `${STOK_B - 1}.000`, `${STOK_B}.000`, "-1.000"]].sort());
    const nl = await semua(pemilik, "LaporanOpnameNilai", "vLaporanOpnameNilais", v);
    expect.soft(nl.map((x) => [x.barangId, n(x.nilaiSelisih)]).sort()).toEqual([[ID.A, 0], [ID.B, -AWAL.B.biaya]].sort());
    const o = (await semua(kasir, "LaporanOpname", "vLaporanOpnames", { toko: CV, dari: HARI, sampai: HARI })).filter((x) => x.stokOpnameId === ID.opname);
    expect.soft(o.map((x) => [x.status, x.jumlahBarang, x.jumlahSelisih])).toEqual([["disetujui", 2, 1]]);
  });

  it("6h. LaporanStok and LaporanStokNilai: quantity and FIFO value; the seeded trip moved by the paper nota only", async () => {
    const s = await semua(kasir, "LaporanStok", "vLaporanStoks", { toko: CV, kategori: KATEGORI });
    expect.soft(s.map((x) => [x.barangId, x.stok, x.qtyTerbuka]).sort()).toEqual([[ID.A, `${AKHIR.A}.000`, "0.000"], [ID.B, `${AKHIR.B}.000`, "0.000"]].sort());
    const nl = await semua(pemilik, "LaporanStokNilai", "vLaporanStokNilais", { toko: CV, kategori: KATEGORI });
    for (const [x, id] of [["A", ID.A], ["B", ID.B]] as const) {
      const y = nl.find((z) => z.barangId === id)!;
      expect.soft([n(y.nilaiStok), n(y.nilaiLapisan), n(y.nilaiTerbukaSementara)], `value of ${x}`).toEqual([NILAI[x], NILAI[x], 0]);
    }
    // this month's end (every row of the story is dated this month or yesterday, both in it unless today is the 1st)
    const bulan = await semua(pemilik, "StokAkhirBulanNilai", "vStokAkhirBulanNilais", { toko: CV, dari: HARI, sampai: "2099-12-31", kategori: KATEGORI });
    const ini = bulan.filter((x) => x.akhirBulan === bulan.map((y) => y.akhirBulan as string).sort()[0]);
    expect.soft(ini.map((x) => [x.barangId, x.stokAkhir, n(x.nilaiAkhir)]).sort(), "StokAkhirBulanNilai, this month")
      .toEqual([[ID.A, `${AKHIR.A}.000`, NILAI.A], [ID.B, `${AKHIR.B}.000`, NILAI.B]].sort());
    const trip = (await semua(kasir, "LaporanStok", "vLaporanStoks", { toko: CV })).find((x) => x.barangId === BRG.trip)!;
    expect.soft(Number(trip.stok) - Number(awal.trip), "trip delta").toBe(-1);
  });

  it("6i. HPP of the story's notas (PenjualanMargin) and money paid = stock value + HPP + the count's loss", async () => {
    const ids = new Set([...berdiri(), ...berakhir()].map((x) => x.nota.id));
    const m = (await semua(pemilik, "PenjualanMargin", "vPenjualanMargins", { toko: CV, dari: KEMARIN, sampai: HARI }))
      .filter((x) => ids.has(x.notaId));
    const hpp = (id: string) => jumlahkan(m.filter((x) => x.barangId === id), "hpp");
    expect.soft([hpp(ID.A), hpp(ID.B)], "HPP of A and B").toEqual([HPP.A, HPP.B]);
    expect.soft(AWAL.A.qty * AWAL.A.biaya + BELI.A.qty * BELI.A.harga, "A: money = stock + HPP").toBe(NILAI.A + HPP.A);
    expect.soft(AWAL.B.qty * AWAL.B.biaya + BELI.B.qty * BELI.B.harga, "B: money = stock + HPP + count loss").toBe(NILAI.B + HPP.B + AWAL.B.biaya);
  });

  it("6j. nota numbers: unique per store, today's till numbers 1..N with no gap, the story's seven consecutive", async () => {
    const kasirNota = [N.S1, N.S2, N.S3, N.S4, N.S5, N.S6, N.S7];
    const urut = kasirNota.map((x) => Number(/-(\d+)$/.exec(x.nomor)![1]));
    expect.soft(urut.map((x) => x - urut[0]!), "the story's numbers").toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect.soft(N.S1K.nomor).toMatch(new RegExp(`^${N.S1.nomor}-K\\d*$`));
    const h = (await semua(kasir, "RiwayatHariIni", "vRiwayatNotas", { toko: CV })).map((x) => x.nomor as string);
    expect.soft(new Set(h).size, "RiwayatHariIni numbers unique").toBe(h.length);
    expect.soft(h).toEqual(expect.arrayContaining([...kasirNota, N.S1K].map((x) => x.nomor)));
    const d = (await k.query(`SELECT count(*)::int AS n, count(DISTINCT lower(btrim(nomor)))::int AS u FROM nota WHERE toko_id = $1`, [CV])).rows[0];
    expect.soft(d.u, "every CV nota number unique").toBe(d.n);
    const u = (await k.query(`SELECT array_agg(nomor_urut ORDER BY nomor_urut) AS a FROM nota WHERE toko_id = $1 AND tanggal = $2 AND nomor_urut IS NOT NULL`,
      [CV, HARI])).rows[0].a as number[];
    expect.soft(u, "today's till numbers 1..N").toEqual(u.map((_, i) => i + 1));
  });

  // ---------------------------------------------------------------------------------------------- 7. store separation
  it("7. TOKO2 (the story sells nothing there): none of its figures moved; nothing of the story is on it", async () => {
    expect.soft(await potretToko2()).toEqual(awal.toko2);
    const lain = await k.query(`SELECT (SELECT count(*) FROM nota WHERE toko_id <> $1 AND id = ANY($2::uuid[]))::int AS nota,
        (SELECT count(*) FROM barang WHERE toko_id <> $1 AND id = ANY($3::uuid[]))::int AS barang,
        (SELECT count(*) FROM mutasi_stok WHERE toko_id <> $1 AND barang_id = ANY($3::uuid[]))::int AS stok,
        (SELECT count(*) FROM mutasi_uang WHERE toko_id <> $1 AND nota_id = ANY($2::uuid[]))::int AS uang`,
    [CV, [...berdiri(), ...berakhir()].map((x) => x.nota.id), [ID.A, ID.B]]);
    expect.soft(lain.rows[0]).toEqual({ nota: 0, barang: 0, stok: 0, uang: 0 });
  });

  // ---------------------------------------------------------------------------------------------- posdb tidy-up
  it("tidy-up: the debts made here are paid off by transfer (posdb's balances do not grow run after run)", async () => {
    await ok(kasir, "terima_pembayaran_tempo", { versi: 1, nota_id: N.S3.id, metode: "transfer", jumlah: 285_000 - BAYAR_TEMPO_TUNAI,
      uang_diterima: null, referensi: `TRF-LUNAS-${TAG}`, minta_cetak: false, perangkat: "kasir-gladi" });
    await ok(kasir, "terima_pembayaran_tempo", { versi: 1, piutang_awal_id: ID.piutangAwal, metode: "transfer", jumlah: PIUTANG_AWAL - BAYAR_AWAL_TRANSFER,
      uang_diterima: null, referensi: `TRF-LUNAS-AWAL-${TAG}`, minta_cetak: false, perangkat: "kasir-gladi" });
    const sisa = 943_500 - KAS_BELI - BANK_BELI;
    await ok(pemilik, "bayar_supplier", { versi: 1, supplier_id: ID.supplier, tempat: "rekening", jumlah: sisa, referensi: `TRF-LUNAS-${TAG}`,
      alokasi: [{ pembelian_id: ID.pembelian, jumlah: sisa }] });
    expect(await semua(kasir, "PiutangUmur", "vPiutangUmurs", { toko: CV, pelanggan: ID.P })).toEqual([]);
  });
});
