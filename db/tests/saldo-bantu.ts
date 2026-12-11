// Helpers for the tests of the last cashier-core actions (spec 4.5 rows "by Sat 26 Dec"): the opening load
// (muat_saldo_awal, jalur T at a fixed time), the paper nota and the stock adjustment. Every name is invented.
import { readFileSync } from "node:fs";
import type pg from "pg";
import { type Jawaban, type OpsiAksi, PEMILIK, aksi, aksiOk } from "./isi-uji.ts";
import { MUATAN } from "../../packages/kontrak/src/index.ts";

/** The CV's opening-load time: 2026-11-25 10:00 WIB, before its mulai_jual (2026-12-01). */
export const W_MUAT = "2026-11-25T03:00:00.000Z";
export const TGL_MUAT = "2026-11-25";

let urut = 0;
/** A fresh sha256-shaped file hash and batch number. */
export const shaBaru = () => (0x5a000 + ++urut).toString(16).padStart(64, "0");
export const nomorBatchBaru = (awal = "B") => `${awal}-${process.pid}-${++urut}`;

export interface BarisStok { kode: string; qty: string; biaya: number; tanggal_masuk?: string | null }

/** bagi_bulat(qty × 1000 × biaya, 1000): the value of a stock row, half up (3.2). */
export function nilaiBaris(qty: string, biaya: number): number {
  const [i, d = ""] = qty.split(".");
  const milli = BigInt(i) * 1000n + BigInt((d + "000").slice(0, 3));
  const n = milli * BigInt(biaya);
  return Number((n + 500n) / 1000n);
}

/** A muat_saldo_awal 'stok' payload whose control totals match its rows (unless overridden). */
export function muatanStok(baris: BarisStok[], lain: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    versi: 1, jenis: "stok", nomor_batch: nomorBatchBaru("STOK"), berkas_sha256: shaBaru(), tanggal: TGL_MUAT,
    jumlah_baris: baris.length, total_nilai: baris.reduce((s, b) => s + nilaiBaris(b.qty, b.biaya), 0),
    baris: baris.map((b, i) => ({ no: i + 1, kode_barang: b.kode, qty: b.qty, biaya_satuan: b.biaya,
      ...(b.tanggal_masuk !== undefined ? { tanggal_masuk: b.tanggal_masuk } : {}) })),
    ...lain,
  };
}

export interface BarisPiutang {
  kode: string; nomor: string; tanggal_asal: string; jatuh_tempo: string; jumlah: number; catatan?: string | null;
}

/** A muat_saldo_awal 'piutang_awal' payload whose control totals match its rows (unless overridden). */
export function muatanPiutang(baris: BarisPiutang[], lain: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    versi: 1, jenis: "piutang_awal", nomor_batch: nomorBatchBaru("PIU"), berkas_sha256: shaBaru(), tanggal: TGL_MUAT,
    jumlah_baris: baris.length, total_nilai: baris.reduce((s, b) => s + b.jumlah, 0),
    baris: baris.map((b, i) => ({ no: i + 1, kode_pelanggan: b.kode, nomor_asal: b.nomor, tanggal_asal: b.tanggal_asal,
      jatuh_tempo: b.jatuh_tempo, jumlah: b.jumlah, catatan: b.catatan ?? null })),
    ...lain,
  };
}

/** A muat_saldo_awal 'modal_awal' payload. */
export function muatanModal(jumlah: number, lain: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    versi: 1, jenis: "modal_awal", nomor_batch: nomorBatchBaru("MODAL"), berkas_sha256: shaBaru(), tanggal: TGL_MUAT,
    jumlah_baris: 1, total_nilai: jumlah, baris: [{ no: 1, jumlah }], ...lain,
  };
}

/** muat_saldo_awal as the owner through jalur T at a fixed time (W_MUAT by default). */
export function muat(k: pg.Client, toko: string, muatan: unknown, opsi: OpsiAksi = {}): Promise<Jawaban> {
  return aksi(k, PEMILIK, toko, "muat_saldo_awal", muatan, { waktu: W_MUAT, ...opsi });
}
export async function muatOk(k: pg.Client, toko: string, muatan: unknown, opsi: OpsiAksi = {}): Promise<Jawaban> {
  const j = await muat(k, toko, muatan, opsi);
  if (!j.ok) throw new Error(`muat_saldo_awal: ${j.kode} ${JSON.stringify(j.rincian)}`);
  return j;
}

/** Asks an approval as `uid` (minta_persetujuan) and has the owner decide it at the till; returns the request id. */
export async function mintaSetuju(k: pg.Client, uid: string, toko: string, jenis: string, rincian: Record<string, unknown>,
  opsi: OpsiAksi, keputusan: "disetujui" | "ditolak" | null = "disetujui", pemutus = PEMILIK): Promise<string> {
  const m = await aksiOk(k, uid, toko, "minta_persetujuan", { versi: 1, jenis_aksi: jenis, alasan: "Uji stok dan kertas", rincian }, opsi);
  const id = m.data.permintaan_persetujuan.id as string;
  if (keputusan) {
    await aksiOk(k, pemutus, toko, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan, cara: "pin_di_kasir",
      catatan: null }, opsi);
  }
  return id;
}

/** Every ok request of `aksiList` in this database parses with its packages/kontrak schema; returns the failures. */
export async function zodTerima(k: pg.Client, aksiList: string[]): Promise<{ ditolak: string[]; aksi: string[] }> {
  const r = await k.query(`SELECT aksi, muatan FROM permintaan_aksi WHERE hasil = 'ok' AND aksi = ANY ($1) ORDER BY dibuat_pada`, [aksiList]);
  const ditolak: string[] = [];
  for (const x of r.rows) {
    const h = MUATAN[x.aksi as keyof typeof MUATAN]?.safeParse(x.muatan);
    if (!h?.success) ditolak.push(`${x.aksi}: ${JSON.stringify(x.muatan).slice(0, 300)} ${h?.error.message ?? "tanpa skema"}`);
  }
  return { ditolak, aksi: [...new Set(r.rows.map((x) => x.aksi as string))].sort() };
}

/** Row counts of every table the three actions write (a refusal must leave them all unchanged). */
export async function jejakStok(k: pg.Client): Promise<Record<string, number>> {
  const t = ["batch_saldo_awal", "lapisan_stok", "mutasi_stok", "penyelesaian_stok", "piutang_awal", "sesi_kas", "nota", "baris_nota",
    "pembayaran", "mutasi_uang", "antrian_cetak", "log_audit"];
  const r = await k.query(t.map((x) => `SELECT '${x}' AS t, count(*)::int AS n FROM ${x}`).join(" UNION ALL "));
  const a = Object.fromEntries(r.rows.map((x) => [x.t, x.n]));
  const p = await k.query("SELECT count(*)::int AS n FROM permintaan_persetujuan WHERE jenis_baris = 'dipakai'");
  return { ...a, dipakai: p.rows[0].n };
}

/** The 4.7 identities of an item: layers' qty = Σ movement qty + Σ open remainder; ledger value = layers' value
 *  + the value of the open part at its provisional cost. Returns the figures for exact assertions. */
export async function identitas(k: pg.Client, barang: string): Promise<{ lapis: string; buku_qty: string; terbuka: string;
  nilai_lapis: number; buku: number; nilai_terbuka: number }> {
  const r = await k.query(`SELECT
      (SELECT coalesce(sum(qty_sisa), 0) FROM lapisan_stok WHERE barang_id = $1)::numeric(14,3)::text AS lapis,
      (SELECT coalesce(sum(qty), 0) FROM mutasi_stok WHERE barang_id = $1)::numeric(14,3)::text AS buku_qty,
      (SELECT coalesce(sum(_sisa_terbuka(id)), 0) FROM mutasi_stok WHERE barang_id = $1 AND terbuka)::numeric(14,3)::text AS terbuka,
      (SELECT coalesce(sum(bagi_bulat(qty_sisa * 1000 * (biaya_satuan + biaya_tambahan), 1000)), 0) FROM lapisan_stok WHERE barang_id = $1)::bigint AS nilai_lapis,
      ((SELECT coalesce(sum(nilai), 0) FROM mutasi_stok WHERE barang_id = $1)
       + (SELECT coalesce(sum(nilai_stok), 0) FROM penyelesaian_stok WHERE barang_id = $1))::bigint AS buku,
      (SELECT coalesce(sum(bagi_bulat(_sisa_terbuka(id) * 1000 * biaya_satuan, 1000)), 0) FROM mutasi_stok WHERE barang_id = $1 AND terbuka)::bigint AS nilai_terbuka`,
  [barang]);
  const x = r.rows[0];
  return { lapis: x.lapis, buku_qty: x.buku_qty, terbuka: x.terbuka, nilai_lapis: Number(x.nilai_lapis), buku: Number(x.buku),
    nilai_terbuka: Number(x.nilai_terbuka) };
}

/** Runs `fn` with the Phase 3 month lock standing in as a refusal (MUATAN_TIDAK_VALID {kolom: 'masa_uji', toko_id,
 *  tanggal}), in one transaction on `k` that is rolled back after: proves an action calls _cek_masa_terbuka and with
 *  which date. `k` must own the schema (db.klien). */
export async function denganMasaTerkunci<T>(k: pg.Client, fn: () => Promise<T>): Promise<T> {
  await k.query("BEGIN");
  try {
    await k.query(`CREATE OR REPLACE FUNCTION _cek_masa_terbuka(p_toko uuid, p_tanggal date) RETURNS void LANGUAGE plpgsql AS $f$
      BEGIN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'masa_uji', 'toko_id', p_toko, 'tanggal', p_tanggal)); END $f$`);
    return await fn();
  } finally {
    await k.query("ROLLBACK");
  }
}

const SKEMA = readFileSync(new URL("../../dataconnect/schema/schema.gql", import.meta.url), "utf8");
/** The rows of a @view of schema.gql, its SQL read from the file (as utang.test.ts does). */
export async function bacaView(k: pg.Client, nama: string, where = "true", args: unknown[] = []): Promise<Record<string, unknown>[]> {
  const m = new RegExp(`type ${nama} @view\\((?:plural: "\\w+", )?sql: """([\\s\\S]*?)"""\\)`).exec(SKEMA);
  if (!m) throw new Error(`view ${nama} tidak ada di schema.gql`);
  return (await k.query(`SELECT * FROM (${m[1]}) v WHERE ${where}`, args)).rows;
}
