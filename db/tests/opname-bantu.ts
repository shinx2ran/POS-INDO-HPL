// Helpers for the stock count and count-link tests (spec 4.9, 7.6; 10.2 opname.test.ts, tautan.test.ts). The
// link actions run as the link ('tautan:<id>') through _jalankan_aksi_pada (jalur T at a fixed time) or as a
// jalur-H slip insert (the route the function uses). Every name here is invented.
import { createHmac, randomBytes } from "node:crypto";
import type pg from "pg";
import { type Jawaban, type OpsiAksi, PEMILIK, aksi, aksiOk, kunciBaru } from "./isi-uji.ts";

/** An instant from a WIB wall-clock time (default day 2027-01-05), as ISO text in UTC. */
export const WIB = (jam: string, tgl = "2027-01-05") => new Date(`${tgl}T${jam.length === 5 ? `${jam}:00` : jam}+07:00`).toISOString();
/** OpsiAksi at a WIB time. */
export const pada = (jam: string, tgl?: string): OpsiAksi => ({ waktu: WIB(jam, tgl) });

const PEPPER = "pepper-tautan-uji";
/** A link code as the function makes it: 32 random bytes, base64url (43 characters). */
export const kodeBaru = () => randomBytes(32).toString("base64url");
/** hex(HMAC-SHA256(pepper, s)), the stored form of a code or a device secret (7.6). */
export const hmac = (s: string) => createHmac("sha256", PEPPER).update(s).digest("hex");
export const PONSEL1 = hmac("perangkat-uji-1"), PONSEL2 = hmac("perangkat-uji-2");

export interface BarisKirim { barang_id: string; satuan_jual_id: string; qty: string; area: string; diketik_pada: string }

export async function mulai(k: pg.Client, toko: string, m: Record<string, unknown>, opsi: OpsiAksi): Promise<Jawaban> {
  return aksi(k, PEMILIK, toko, "mulai_opname", { versi: 1, jenis: "stok", lengkap: false, area: ["Gudang", "Toko"],
    judul: "Opname uji", catatan: null, ...m }, opsi);
}
export async function mulaiOk(k: pg.Client, toko: string, m: Record<string, unknown>, opsi: OpsiAksi): Promise<string> {
  const j = await mulai(k, toko, m, opsi);
  if (!j.ok) throw new Error(`mulai_opname: ${j.kode} ${JSON.stringify(j.rincian)}`);
  return j.data.stok_opname.id;
}

/** buat_tautan_hitung through jalur T (the function's route is S; both are SV). Returns the answer and the code. */
export async function buatTautan(k: pg.Client, toko: string, opname: string, m: Record<string, unknown>, opsi: OpsiAksi,
  uid = PEMILIK): Promise<Jawaban & { kode_tautan: string }> {
  const kode = kodeBaru();
  const j = await aksi(k, uid, toko, "buat_tautan_hitung", { versi: 1, stok_opname_id: opname, nama_penghitung: "Penghitung Uji",
    area: ["Gudang"], hitung_ulang: false, ikat_ponsel: false, kode_hash: hmac(kode), berlaku_sampai: null, ...m },
  { jalur: "T", ...opsi });
  return { ...j, kode_tautan: kode };
}
export async function buatTautanOk(k: pg.Client, toko: string, opname: string, m: Record<string, unknown>, opsi: OpsiAksi): Promise<string> {
  const j = await buatTautan(k, toko, opname, m, opsi);
  if (!j.ok) throw new Error(`buat_tautan_hitung: ${j.kode} ${JSON.stringify(j.rincian)}`);
  return j.data.tautan_hitung.id;
}

/** buka_tautan_hitung as the link, jalur T at a fixed time. */
export function buka(k: pg.Client, toko: string, tautan: string, opsi: OpsiAksi, perangkat = PONSEL1): Promise<Jawaban> {
  return aksi(k, `tautan:${tautan}`, toko, "buka_tautan_hitung", { versi: 1, tautan_hitung_id: tautan, perangkat_hash: perangkat },
    { jalur: "T", ...opsi });
}

/** kirim_hitung as the link, jalur T at a fixed time; waktu_kirim_ponsel defaults to the server's time. */
export function kirim(k: pg.Client, toko: string, tautan: string, baris: BarisKirim[], opsi: OpsiAksi,
  lain: { perangkat?: string; waktu_kirim_ponsel?: string } = {}): Promise<Jawaban> {
  return aksi(k, `tautan:${tautan}`, toko, "kirim_hitung", { versi: 1, tautan_hitung_id: tautan,
    perangkat_hash: lain.perangkat ?? PONSEL1, waktu_kirim_ponsel: lain.waktu_kirim_ponsel ?? opsi.waktu ?? new Date().toISOString(),
    baris }, { jalur: "T", ...opsi });
}
export async function kirimOk(k: pg.Client, toko: string, tautan: string, baris: BarisKirim[], opsi: OpsiAksi): Promise<Jawaban> {
  const j = await kirim(k, toko, tautan, baris, opsi);
  if (!j.ok) throw new Error(`kirim_hitung: ${j.kode} ${JSON.stringify(j.rincian)}`);
  return j;
}

export function tutup(k: pg.Client, toko: string, opname: string, opsi: OpsiAksi, bukaLagi = false): Promise<Jawaban> {
  return aksi(k, PEMILIK, toko, "tutup_hitung_opname", { versi: 1, stok_opname_id: opname, buka_lagi: bukaLagi }, opsi);
}
export function setujui(k: pg.Client, toko: string, opname: string, opsi: OpsiAksi, m: Record<string, unknown> = {}): Promise<Jawaban> {
  return aksi(k, PEMILIK, toko, "setujui_opname", { versi: 1, stok_opname_id: opname, tidak_dihitung: [], catatan: null, ...m }, opsi);
}
export function batalkan(k: pg.Client, toko: string, opname: string, opsi: OpsiAksi, alasan: string | null = "Salah mulai"): Promise<Jawaban> {
  return aksi(k, PEMILIK, toko, "batalkan_opname", { versi: 1, stok_opname_id: opname, alasan }, opsi);
}
export function tarik(k: pg.Client, toko: string, tautan: string, opsi: OpsiAksi): Promise<Jawaban> {
  return aksi(k, PEMILIK, toko, "tarik_tautan_hitung", { versi: 1, tautan_hitung_id: tautan }, opsi);
}
export { aksiOk, kunciBaru };

/** A jalur-H slip as AjukanAksiTautan inserts it (route B trigger, the database clock), by `k` (the writer). */
export async function slipH(k: pg.Client, nama: string, uid: string, toko: string, muatan: unknown, kunci = kunciBaru()): Promise<Jawaban> {
  const r = await k.query(
    "INSERT INTO permintaan_aksi SELECT * FROM jsonb_populate_record(NULL::permintaan_aksi, $1::jsonb) RETURNING jawaban",
    [JSON.stringify({ id: kunciBaru(), kunci, aksi: nama, toko_id: toko, uid_pemanggil: uid, jalur: "H", muatan,
      dibuat_pada: "2000-01-01T00:00:00Z" })]);
  return r.rows[0].jawaban as Jawaban;
}

/** Σ mutasi_stok.qty of an item, as text with 3 decimals. */
export async function stok(k: pg.Client, barang: string): Promise<string> {
  const r = await k.query("SELECT coalesce(sum(qty), 0)::numeric(14,3)::text AS s FROM mutasi_stok WHERE barang_id = $1", [barang]);
  return r.rows[0].s;
}

/** Row counts of the count's tables and the stock ledgers (a refusal leaves them unchanged). */
export async function jejakOpname(k: pg.Client): Promise<Record<string, number>> {
  const t = ["stok_opname", "kejadian_opname", "tautan_hitung", "baris_hitung", "hasil_opname", "lapisan_stok", "mutasi_stok",
    "penyelesaian_stok", "log_audit"];
  const r = await k.query(t.map((x) => `SELECT '${x}' AS t, count(*)::int AS n FROM ${x}`).join(" UNION ALL "));
  return Object.fromEntries(r.rows.map((x) => [x.t, x.n]));
}
