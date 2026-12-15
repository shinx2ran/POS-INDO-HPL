import { randomBytes } from "node:crypto";
// The seeded world of the action tests (spec 10.2 "db/tests/isi-uji.ts"), built only through pasang_awal and
// actions, never by hand:
//   * two stores, CV (mulai_jual 2026-12-01, laporan_pemilik_saja false) and TOKO2 (2027-02-01, true);
//   * tax settings as test data through tambah_pengaturan_pajak: CV pkp true from 2026-12-01, TOKO2 pkp false;
//   * users pemilik, senior, kasir, konsultan (members of the CV; pemilik also owns TOKO2), and luar with no
//     membership; [rev 3.47] admin, an 'admin' member of the CV only, with the CV's admin_penuh off (aturAdminPenuh);
//   * items with 2 units and three prices (a sheet item and a meter item on the CV, one item on TOKO2);
//   * a customer with tempo terms on the CV; Umum (0900).
// [Builder decision] The opening stock batch and the layers of 10.2 come with muat_saldo_awal and the
// purchase actions (later milestones); nothing in milestone 1b reads stock.
// Every name here is invented.
import type pg from "pg";
import { type DbUji, siapkanDbUji } from "./hitung-bantu.ts";

export const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const UMUM = "00000000-0000-0000-0000-000000000001";
export const CV = ID(1), TOKO2 = ID(2);
export const PEMILIK = "uid-pemilik", SENIOR = "uid-senior", KASIR = "uid-kasir", KONSULTAN = "uid-konsultan", LUAR = "uid-luar";
/** [rev 3.47] (decision 328) the back-office role: a member of the CV only. */
export const ADMIN = "uid-admin";
/** The seeding time: 2026-11-20 10:00 WIB, before both stores open. */
export const W0 = "2026-11-20T03:00:00.000Z";
/** A time in the CV's selling period: 2027-01-05 10:00 WIB. */
export const W1 = "2027-01-05T03:00:00.000Z";
export const TGL1 = "2027-01-05";

export interface Jawaban {
  ok: boolean;
  kode: string;
  pesan: string;
  aksi: string;
  kunci: string;
  ulangan: boolean;
  ref_galat: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rincian: any;
  peringatan: { kode: string; pesan: string; rincian: unknown }[];
}

export interface OpsiAksi {
  /** a fixed time: _jalankan_aksi_pada (jalur T, db/latihan) */
  waktu?: string;
  kunci?: string;
  /** A (default): jalankan_aksi; S: jalankan_aksi_server; T: jalankan_aksi_pipa */
  jalur?: "A" | "S" | "T";
}

let urutKunci = 0;
// A random prefix per process, not the pid: the local database outlives a run, and after a container restart
// the same small pid came back, so a key of an earlier run was sent again with another payload
// (KUNCI_SUDAH_DIPAKAI in whichever test drew it).
const awalKunci = randomBytes(3).toString("hex");
/** A fresh idempotency key, unique within the run and, in practice, across runs on one database. */
export const kunciBaru = () => `10000000-0000-4000-8000-${awalKunci}${(++urutKunci).toString(16).padStart(6, "0")}`;

/** Runs one action through an entry point as the client's role; returns the 4.2 envelope. */
export async function aksi(k: pg.Client, uid: string, toko: string | null, nama: string, muatan: unknown,
  opsi: OpsiAksi = {}): Promise<Jawaban> {
  const kunci = opsi.kunci ?? kunciBaru();
  const m = JSON.stringify(muatan);
  let r;
  if (opsi.waktu) {
    r = await k.query("SELECT _jalankan_aksi_pada($1::timestamptz, $2, $3, $4::uuid, $5::uuid, $6::jsonb) AS j",
      [opsi.waktu, nama, uid, toko, kunci, m]);
  } else {
    const fn = { A: "jalankan_aksi", S: "jalankan_aksi_server", T: "jalankan_aksi_pipa" }[opsi.jalur ?? "A"];
    r = await k.query(`SELECT ${fn}($1, $2, $3::uuid, $4::uuid, $5::jsonb) AS j`, [nama, uid, toko, kunci, m]);
  }
  return r.rows[0].j as Jawaban;
}

/** Like aksi, but throws unless the answer is ok. */
export async function aksiOk(k: pg.Client, uid: string, toko: string | null, nama: string, muatan: unknown,
  opsi: OpsiAksi = {}): Promise<Jawaban> {
  const j = await aksi(k, uid, toko, nama, muatan, opsi);
  if (!j.ok) throw new Error(`${nama}: ${j.kode} ${JSON.stringify(j.rincian)}`);
  return j;
}

export const SJ = { trip_lembar: "", trip_ikat: "", kabel_meter: "", kabel_rol: "", cat_kaleng: "" };
export const BRG = { trip: "", kabel: "", cat: "" };
export let PLG1 = "";
/** Sets PLG1 when the world was seeded earlier (tests/emu finds it again on posdb). */
export function aturPlg1(id: string): void {
  PLG1 = id;
}

/** The seeded world on a fresh test database (owner client). */
export async function isiUji(nama: string): Promise<DbUji> {
  const db = await siapkanDbUji(nama);
  await isiDunia(db.klien);
  return db;
}

/** Seeds the world through `k` (the owner, or a superuser: tests/emu seeds posdb this way). */
export async function isiDunia(k: pg.Client): Promise<void> {
  await k.query("SELECT pasang_awal($1, $2, $3::jsonb)", [PEMILIK, "Pemilik Uji", JSON.stringify([
    { id: CV, kode: "CV", nama: "CV Uji Sentosa", nama_nota: "CV UJI SENTOSA", awalan_nota: "CV", mulai_jual: "2026-12-01",
      laporan_pemilik_saja: false, telepon: "0210000000", alamat: "Jl. Uji Raya 1" },
    { id: TOKO2, kode: "TOKO2", nama: "Toko Uji Dua", nama_nota: "TOKO UJI DUA", awalan_nota: "TD", mulai_jual: "2027-02-01",
      laporan_pemilik_saja: true },
  ])]);
  const o = { waktu: W0 };
  for (const [uid, n] of [[SENIOR, "Senior Uji"], [KASIR, "Kasir Uji"], [KONSULTAN, "Konsultan Uji"], [LUAR, "Luar Uji"]]) {
    await aksiOk(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid, nama: n }, o);
  }
  for (const [uid, peran] of [[SENIOR, "kasir_senior"], [KASIR, "kasir"], [KONSULTAN, "konsultan"]]) {
    await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: uid, peran }, o);
  }
  await isiAdmin(k);
  await aksiOk(k, PEMILIK, CV, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2026-12-01", pkp: true }, o);
  await aksiOk(k, PEMILIK, TOKO2, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2027-02-01", pkp: false }, o);

  const trip = await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1,
    barang: { id: null, kode: "UJI-TRP9", nama: "Triplek Uji 9 mm", kategori: "Triplek", satuan_dasar: "lembar", tebal_mm: 9 },
    satuan: [{ id: null, satuan: "lembar", isi: "1" }, { id: null, satuan: "ikat", isi: "10" }], kode_toqoo: ["TQ-UJI-001"] }, o);
  const kabel = await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1,
    barang: { id: null, kode: "UJI-KBL", nama: "Kabel Uji 2x1,5", kategori: "Listrik", satuan_dasar: "meter" },
    satuan: [{ id: null, satuan: "meter", isi: "1" }, { id: null, satuan: "rol", isi: "50" }] }, o);
  const cat = await aksiOk(k, PEMILIK, TOKO2, "simpan_barang", { versi: 1,
    barang: { id: null, kode: "UJI-CAT", nama: "Cat Uji Putih 5 kg", kategori: "Cat", satuan_dasar: "kaleng" },
    satuan: [{ id: null, satuan: "kaleng", isi: "1" }] }, o);
  BRG.trip = trip.data.barang.id; BRG.kabel = kabel.data.barang.id; BRG.cat = cat.data.barang.id;
  const sj = (j: Jawaban, s: string) => (j.data.satuan as { id: string; satuan: string }[]).find((x) => x.satuan === s)!.id;
  SJ.trip_lembar = sj(trip, "lembar"); SJ.trip_ikat = sj(trip, "ikat");
  SJ.kabel_meter = sj(kabel, "meter"); SJ.kabel_rol = sj(kabel, "rol"); SJ.cat_kaleng = sj(cat, "kaleng");
  const harga = (s: string, a: number, b: number, c: number) => [
    { satuan_jual_id: s, tingkat: "standar", harga: a }, { satuan_jual_id: s, tingkat: "tukang", harga: b },
    { satuan_jual_id: s, tingkat: "langganan", harga: c }];
  await aksiOk(k, PEMILIK, CV, "ubah_harga", { versi: 1, harga: [
    ...harga(SJ.trip_lembar, 120000, 115000, 112000), ...harga(SJ.trip_ikat, 1150000, 1100000, 1080000),
    ...harga(SJ.kabel_meter, 9000, 8500, 8200), ...harga(SJ.kabel_rol, 420000, 400000, 390000)] }, o);
  await aksiOk(k, PEMILIK, TOKO2, "ubah_harga", { versi: 1, harga: harga(SJ.cat_kaleng, 250000, 240000, 235000) }, o);

  const plg = await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: "PLG-UJI1",
    nama: "Bengkel Uji Makmur", jenis: "tukang", orang_badan: "orang_pribadi", telepon: "081200000001" } }, o);
  PLG1 = plg.data.pelanggan.id;
  await aksiOk(k, PEMILIK, CV, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: PLG1, tingkat_harga: "tukang",
    tempo_boleh: true, limit_tempo: 5000000, lama_tempo_hari: 30 }, o);
}

/** [rev 3.47] The admin user and its 'admin' membership of the CV (also run by tests/emu on a posdb seeded before). */
export async function isiAdmin(k: pg.Client): Promise<void> {
  const o = { waktu: W0 };
  await aksiOk(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: ADMIN, nama: "Admin Uji" }, o);
  await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: ADMIN, peran: "admin" }, o);
}

/** [rev 3.47] (decision 329) Sets the store's admin_penuh through simpan_toko as the owner. */
export async function aturAdminPenuh(k: pg.Client, toko: string, nyala: boolean, opsi: OpsiAksi = {}): Promise<Jawaban> {
  return aksiOk(k, PEMILIK, toko, "simpan_toko", { versi: 1, admin_penuh: nyala }, opsi);
}

/** Row count of a table. */
export async function hitungBaris(k: pg.Client, tabel: string, where = "true", param: unknown[] = []): Promise<number> {
  const r = await k.query(`SELECT count(*)::int AS n FROM ${k.escapeIdentifier(tabel)} WHERE ${where}`, param);
  return r.rows[0].n;
}
