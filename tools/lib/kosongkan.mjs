// kosongkan-produksi (spec 11.2 "kosongkan-produksi guards"): the pure guards and the one transaction that
// empties the 49 tables of schema.gql. Used by tools/kosongkan-produksi.mjs.
import fs from "node:fs";
import path from "node:path";
import { AKAR } from "./koneksi.mjs";

/** The 49 managed tables of schema.gql (all of 2.3 except the hand-written rahasia_pengguna); the literal
 *  list of periksa_aturan (db/migrations/0990_periksa.sql) without rahasia_pengguna. */
export const TABEL_DIKOSONGKAN = /** @type {const} */ ([
  "toko", "pengaturan_pajak", "pengguna", "keanggotaan_toko", "penghitung_nota",
  "barang", "barang_toqoo", "satuan_jual", "harga", "pelanggan", "syarat_pelanggan_toko",
  "piutang_awal", "nota", "baris_nota", "pembayaran", "kejadian_nota", "nota_ditahan",
  "lapisan_stok", "mutasi_stok", "sesi_kas", "mutasi_uang", "permintaan_aksi", "permintaan_persetujuan",
  "log_audit", "daftar_galat", "antrian_cetak", "batch_saldo_awal", "supplier", "syarat_supplier_toko",
  "pembelian", "baris_pembelian", "faktur_masukan", "pembagian_ongkir", "baris_pembagian_ongkir", "penyelesaian_stok",
  "pembayaran_supplier", "alokasi_utang_supplier", "stok_opname", "kejadian_opname", "tautan_hitung", "baris_hitung",
  "hasil_opname", "kategori_biaya", "kategori_mutasi_uang", "keputusan_ppn_masukan",
  "aset_tetap", "pinjaman", "saldo_awal_neraca", "posisi_awal_lain", // rev 3.45, spec 8.6 L1
  "cek_faktur_masukan", // rev 3.48, spec 2.3.47
  "pindah_uang", // rev 3.49, spec 2.3.48
  "pesanan_pembelian", "baris_pesanan_pembelian", "kejadian_po", // rev 3.50, spec 2.3.49-2.3.51
  "karyawan", "slip_gaji", "slip_gaji_batal", // rev 3.51, spec 2.3.52-2.3.54
  "proyek", // rev 3.52, spec 2.3.55
  "bayar_komisi", // rev 3.53, spec 2.3.56
]);
/** Never touched: the PIN hashes (spec 11.2 step 3) and the migration ledger. */
export const TABEL_TETAP = ["rahasia_pengguna", "_migrasi_sql"];
/** The first real selling day of any store: a nota dated on or after it closes the emptying window. */
export const AWAL_NOTA_NYATA = "2027-01-01";
export const KATA_KONFIRMASI = "KOSONGKAN";

/**
 * Production only runs from the manual workflow (spec 11.2): GitHub sets these in a runner.
 * @param {NodeJS.ProcessEnv} env
 * @returns {string | null} the refusal, or null when allowed
 */
export function tolakBukanJobManual(env) {
  if (env.GITHUB_ACTIONS !== "true" || env.GITHUB_EVENT_NAME !== "workflow_dispatch") {
    return "production is emptied only from the manual rilis.yml job (Run workflow), never from a terminal";
  }
  if (env.GITHUB_RUN_ATTEMPT && env.GITHUB_RUN_ATTEMPT !== "1") {
    return "production refuses a re-run: press Run workflow again instead";
  }
  return null;
}

/**
 * The typed confirmation: the environment's project id (for lokal, the database name) and the word.
 * @param {{ proyek: string, kata: string }} diketik
 * @param {{ proyek: string }} harapan
 * @returns {string | null}
 */
export function tolakKonfirmasi(diketik, harapan) {
  if (diketik.proyek !== harapan.proyek) return `the typed project id does not match (expected ${harapan.proyek})`;
  if (diketik.kata !== KATA_KONFIRMASI) return `the typed word must be ${KATA_KONFIRMASI}`;
  return null;
}

/**
 * Reads what is there and what would go; throws on a real nota or an unexpected table list.
 * @param {import("pg").Client} klien
 */
export async function periksaKosongkan(klien) {
  const nota = await klien.query("SELECT count(*)::int AS n, min(nomor) AS contoh FROM nota WHERE tanggal >= $1::date", [AWAL_NOTA_NYATA]);
  const ada = await klien.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'");
  const nama = new Set(ada.rows.map((r) => r.tablename));
  const kurang = TABEL_DIKOSONGKAN.filter((t) => !nama.has(t));
  const lebih = [...nama].filter((t) => !TABEL_DIKOSONGKAN.includes(/** @type {any} */ (t)) && !TABEL_TETAP.includes(t));
  const jumlah = {};
  for (const t of TABEL_DIKOSONGKAN) {
    if (nama.has(t)) jumlah[t] = (await klien.query(`SELECT count(*)::int AS n FROM ${klien.escapeIdentifier(t)}`)).rows[0].n;
  }
  const pin = nama.has("rahasia_pengguna") ? (await klien.query("SELECT count(*)::int AS n FROM rahasia_pengguna")).rows[0].n : 0;
  return { notaNyata: nota.rows[0].n, contohNota: nota.rows[0].contoh, kurang, lebih, jumlah, pin };
}

/**
 * Empties the 49 tables in one transaction (spec 11.2): DISABLE TRIGGER USER on each, delete the rows,
 * re-enable the triggers, put the built-in customer Umum back, then periksa_aturan; any failure rolls it all back.
 * [Builder decision] The rows are removed with one TRUNCATE of all 49 tables (the same result as deleting
 * every row, and the only way past the foreign keys among them without a delete order); the TRUNCATE guard
 * trigger is a user trigger, disabled for the statement like the row guards.
 * [Builder decision] The seed of db/migrations/0900_isi_awal.sql (the customer Umum, which periksa_aturan
 * requires) is run again right after the triggers are enabled: it is the file's own text, re-runnable.
 * [Builder decision, owner 13 Dec 2026] Two options exist for the practice reset (tools/pasang-awal.mjs --atur-ulang) and
 * nobody else:
 *  - `sebelumCommit(klien)`: an async callback run INSIDE the transaction after periksa_aturan and before COMMIT; if it
 *    throws, everything is rolled back, so a failed reset never leaves a database without its owner. Without it the
 *    behaviour is exactly as before.
 *  - `abaikanNotaNyata`: skips the guard "no nota dated 2027-01-01 or later" (the practice copy may hold nota dated in
 *    2027 because the practice database's clock moves on). Refused when `lingkungan` is 'produksi'.
 * @param {import("pg").Client} klien
 * @param {{ lingkungan: string, sebelumCommit?: (klien: import("pg").Client) => Promise<void>, abaikanNotaNyata?: boolean }} o
 */
export async function kosongkan(klien, o) {
  if (o.abaikanNotaNyata && o.lingkungan === "produksi") throw new Error("abaikanNotaNyata is never allowed for production");
  await klien.query("BEGIN");
  try {
    await klien.query("SET LOCAL lock_timeout = '5s'");
    await klien.query("SELECT pg_advisory_xact_lock(7100, 1)"); // the migration lock: no terapkan-sql run meanwhile
    // Every table's lock first, in ONE statement (so two runs cannot deadlock), under the lock_timeout above: a sale
    // that is still being saved holds row locks and finishes (or the lock times out) before this goes on, and a
    // new save waits behind us. Only then is the nota guard read, so it sees every nota committed before the lock.
    const q = (t) => klien.escapeIdentifier(t);
    await klien.query(`LOCK TABLE ${TABEL_DIKOSONGKAN.map(q).join(", ")} IN ACCESS EXCLUSIVE MODE`);
    if (!o.abaikanNotaNyata) {
      const nota = await klien.query("SELECT count(*)::int AS n FROM nota WHERE tanggal >= $1::date", [AWAL_NOTA_NYATA]);
      if (nota.rows[0].n > 0) throw new Error(`refusing: ${nota.rows[0].n} nota dated ${AWAL_NOTA_NYATA} or later exist`);
    }
    for (const t of TABEL_DIKOSONGKAN) await klien.query(`ALTER TABLE ${q(t)} DISABLE TRIGGER USER`);
    await klien.query(`TRUNCATE ${TABEL_DIKOSONGKAN.map(q).join(", ")}`);
    for (const t of TABEL_DIKOSONGKAN) await klien.query(`ALTER TABLE ${q(t)} ENABLE TRIGGER USER`);
    await klien.query(fs.readFileSync(path.join(AKAR, "db", "migrations", "0900_isi_awal.sql"), "utf8"));
    const p = await klien.query("SELECT periksa_aturan($1) AS hasil", [o.lingkungan]);
    const hasil = p.rows[0].hasil;
    if (!hasil || hasil.ok !== true) {
      throw new Error(`periksa_aturan('${o.lingkungan}') is not ok after emptying; hilang: ${JSON.stringify(hasil?.hilang ?? hasil)}`);
    }
    if (o.sebelumCommit) await o.sebelumCommit(klien);
    await klien.query("COMMIT");
    return hasil;
  } catch (err) {
    await klien.query("ROLLBACK").catch(() => {});
    throw err;
  }
}
