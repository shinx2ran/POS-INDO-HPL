// kosongkan-produksi (spec 11.2 "kosongkan-produksi guards"): the pure guards and the one transaction that
// empties the 49 tables of schema.gql, and puts the staff and the store settings back in that same transaction.
// Used by tools/kosongkan-produksi.mjs and tools/pasang-awal.mjs.
import fs from "node:fs";
import path from "node:path";
import { AKAR } from "./koneksi.mjs";
import { MULAI_JUAL_ASLI, NAMA_NOTA_GLADI, NAMA_NOTA_KOSONG } from "./tahap.mjs";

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
/** Never touched: the PIN hashes (spec 11.2 step 3), the migration ledger and [rev 3.56] the lock counters
 *  (kunci_urut, spec 2.3.57: they mean nothing by themselves and must never go back). */
export const TABEL_TETAP = ["rahasia_pengguna", "_migrasi_sql", "kunci_urut"];
/** The first real selling day of any store: a nota dated on or after it closes the emptying window. */
export const AWAL_NOTA_NYATA = "2027-01-01";
export const KATA_KONFIRMASI = "KOSONGKAN";

/**
 * Production only runs from the manual workflow (spec 11.2): GitHub sets these in a runner.
 * @param {NodeJS.ProcessEnv} env
 * @param {{ kerja?: string, alur?: string }} [o] the words of the refusal: what is done, and by which job
 * @returns {string | null} the refusal, or null when allowed
 */
export function tolakBukanJobManual(env, { kerja = "emptied", alur = "rilis.yml" } = {}) {
  if (env.GITHUB_ACTIONS !== "true" || env.GITHUB_EVENT_NAME !== "workflow_dispatch") {
    return `production is ${kerja} only from the manual ${alur} job (Run workflow), never from a terminal`;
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

/** One action on the pipeline route (jalur T); a refusal throws with its code only (no uid, no name). */
export async function aksiPipa(klien, aksi, uid, tokoId, muatan) {
  const r = await klien.query("SELECT jalankan_aksi_pipa($1, $2, $3::uuid, gen_random_uuid(), $4::jsonb) AS j", [aksi, uid, tokoId, JSON.stringify(muatan)]);
  const j = r.rows[0].j;
  if (!j?.ok) throw new Error(`${aksi}: ${j?.kode ?? "refused"}`);
  return j;
}

/** The store columns pasang_awal takes as they were (id and kode too, so every device keeps pointing at its store). */
const KOLOM_PASANG = ["id", "kode", "nama", "nama_nota", "npwp", "alamat", "telepon", "rekening_bank", "awalan_nota",
  "modal_awal_default", "batas_persetujuan_senior", "batas_kas_keluar_bebas", "batas_diskon_bebas", "batas_diskon_bebas_persen",
  "batas_ongkir_bebas", "ongkir_cepat", "stok_minus", "salinan_cetak", "kunci_layar_menit", "transfer_aktif", "tempo_aktif",
  "laporan_pemilik_saja", "pembelian_oleh_senior"];
/** The settings pasang_awal does not take: set back with simpan_toko. */
const KOLOM_SUSULAN = ["bayar_campur_boleh", "merek_cetak", "pesan_nota", "admin_penuh"];

/**
 * Staff and store settings as they are now, users in the order they were made. Inside kosongkan it is read under the locks.
 * @param {import("pg").Client} klien
 */
export async function ambilPotret(klien) {
  const pengguna = (await klien.query("SELECT uid, nama, aktif FROM pengguna ORDER BY dibuat_pada, uid")).rows;
  const anggota = (await klien.query(`SELECT k.pengguna_uid AS uid, t.kode, k.peran, k.aktif
    FROM keanggotaan_toko k JOIN toko t ON t.id = k.toko_id ORDER BY t.kode, k.pengguna_uid`)).rows;
  const toko = (await klien.query("SELECT to_jsonb(t) AS t FROM toko t ORDER BY kode")).rows.map((r) => r.t);
  return { pengguna, anggota, toko };
}

/**
 * The owner a snapshot is put back through: an active user with an active pemilik membership, the one who owns the MOST
 * stores (normally: every store); among equals the earliest-created. Null when there is none.
 * [rev 3.56] Not simply the earliest-created one: an emptying gives every user the same creation time, so after it the
 * order fell to the uid, and a co-owner of one store could be taken. pasang_awal makes its owner pemilik of every store,
 * which left that co-owner a switched-off owner row in a store they never belonged to.
 */
export function pemilikPotret(potret) {
  const milik = (uid) => potret.anggota.filter((a) => a.uid === uid && a.peran === "pemilik" && a.aktif).length;
  let terbaik = null;
  let terbanyak = 0;
  for (const p of potret.pengguna) {
    const n = p.aktif ? milik(p.uid) : 0;
    if (n > terbanyak) {
      terbaik = p;
      terbanyak = n;
    }
  }
  return terbaik;
}

/**
 * Puts the snapshot back into the emptied database (inside the caller's transaction): the same stores (ids, codes,
 * settings), every user and every membership. The rehearsal's values do not come back: mulai_jual is the real first day,
 * the rehearsal nota header becomes the "not filled in" one, and each store gets one fresh non-PKP tax row.
 * @returns {Promise<{ pengguna: number, anggota: number, anggotaSisa: number, judulDireset: number, pajakMulai: string } | null>} null: no active
 *   owner, nothing put back; anggotaSisa: switched-off kasir rows made for the owner the stores were set up through
 */
async function pulihkan(klien, potret) {
  const pemilik = pemilikPotret(potret);
  if (!pemilik) return null;
  // no action switches a store off or on, so it would come back switched on: that is not "as it was"
  if (potret.toko.some((t) => !t.aktif)) throw new Error("a store is switched off");
  let judulDireset = 0;
  const toko = potret.toko.map((t) => {
    const b = Object.fromEntries(KOLOM_PASANG.map((k) => [k, t[k]]));
    if (b.nama_nota === NAMA_NOTA_GLADI) {
      b.nama_nota = NAMA_NOTA_KOSONG;
      judulDireset++;
    }
    return { ...b, mulai_jual: MULAI_JUAL_ASLI };
  });
  await klien.query("SELECT pasang_awal($1, $2, $3::jsonb)", [pemilik.uid, pemilik.nama, JSON.stringify(toko)]);
  const aksi = (nama, tokoId, muatan) => aksiPipa(klien, nama, pemilik.uid, tokoId, { versi: 1, ...muatan });
  const idToko = Object.fromEntries(potret.toko.map((t) => [t.kode, t.id]));

  const segar = (await klien.query("SELECT to_jsonb(t) AS t FROM toko t")).rows.map((r) => r.t);
  for (const t of potret.toko) {
    const b = segar.find((x) => x.id === t.id);
    const beda = Object.fromEntries(KOLOM_SUSULAN.filter((k) => t[k] !== b[k]).map((k) => [k, t[k]]));
    if (Object.keys(beda).length) await aksi("simpan_toko", t.id, beda);
  }

  const amplop = potret.toko[0].id;
  for (const p of potret.pengguna) {
    if (p.uid === pemilik.uid) continue;
    const milik = potret.anggota.filter((a) => a.uid === p.uid);
    // simpan_pengguna changes an existing user only through a store where they are a member: a switched-off user
    // without any membership is therefore made switched off at once
    await aksi("simpan_pengguna", amplop, { uid: p.uid, nama: p.nama, ...(!p.aktif && milik.length === 0 ? { aktif: false } : {}) });
    for (const a of milik) await aksi("ubah_keanggotaan", idToko[a.kode], { pengguna_uid: p.uid, peran: a.peran, aktif: a.aktif });
    if (!p.aktif && milik.length > 0) await aksi("simpan_pengguna", idToko[milik[0].kode], { uid: p.uid, aktif: false });
  }

  // the tax rows before the first owner's own memberships: that owner may lose a store there
  const hariIni = (await klien.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
  const pajakMulai = hariIni > MULAI_JUAL_ASLI ? hariIni : MULAI_JUAL_ASLI;
  for (const t of potret.toko) await aksi("tambah_pengaturan_pajak", t.id, { berlaku_mulai: pajakMulai, pkp: false });

  // last, so no store is ever left without an owner. pasang_awal made the first owner pemilik of every store; where the
  // snapshot had no membership at all the row stays (memberships are never deleted), switched off and
  // [rev 3.56] with the role kasir: switching such a row on in the app must never make an owner of a store the person
  // did not belong to. It happens only when nobody owns every store.
  let anggotaSisa = 0;
  for (const t of potret.toko) {
    let a = potret.anggota.find((x) => x.uid === pemilik.uid && x.kode === t.kode);
    if (!a) {
      a = { peran: "kasir", aktif: false };
      anggotaSisa++;
    }
    if (a.peran !== "pemilik" || !a.aktif) await aksi("ubah_keanggotaan", t.id, { pengguna_uid: pemilik.uid, peran: a.peran, aktif: a.aktif });
  }
  return { pengguna: potret.pengguna.length, anggota: potret.anggota.length, anggotaSisa, judulDireset, pajakMulai };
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
 * `pulihkan` (tools/kosongkan-produksi.mjs, its default): staff and store settings are read under the locks and put back
 * after periksa_aturan, in this same transaction; a failure there rolls the emptying back too. Without an active owner
 * there is nothing to put back with, so it only empties.
 * @param {import("pg").Client} klien
 * @param {{ lingkungan: string, pulihkan?: boolean, sebelumCommit?: (klien: import("pg").Client) => Promise<void>, abaikanNotaNyata?: boolean }} o
 * @returns {Promise<{ ok: boolean, pulih: Awaited<ReturnType<typeof pulihkan>> }>} the answer of periksa_aturan, plus what was put back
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
    const potret = o.pulihkan ? await ambilPotret(klien) : null;
    for (const t of TABEL_DIKOSONGKAN) await klien.query(`ALTER TABLE ${q(t)} DISABLE TRIGGER USER`);
    await klien.query(`TRUNCATE ${TABEL_DIKOSONGKAN.map(q).join(", ")}`);
    for (const t of TABEL_DIKOSONGKAN) await klien.query(`ALTER TABLE ${q(t)} ENABLE TRIGGER USER`);
    await klien.query(fs.readFileSync(path.join(AKAR, "db", "migrations", "0900_isi_awal.sql"), "utf8"));
    const p = await klien.query("SELECT periksa_aturan($1) AS hasil", [o.lingkungan]);
    const hasil = p.rows[0].hasil;
    if (!hasil || hasil.ok !== true) {
      throw new Error(`periksa_aturan('${o.lingkungan}') is not ok after emptying; hilang: ${JSON.stringify(hasil?.hilang ?? hasil)}`);
    }
    let pulih = null;
    if (potret) {
      try {
        pulih = await pulihkan(klien, potret);
      } catch (err) {
        throw new Error(`putting the staff and the stores back failed (${err instanceof Error ? err.message : err}). Nothing was removed. Tell the agent.`, { cause: err });
      }
    }
    if (o.sebelumCommit) await o.sebelumCommit(klien);
    await klien.query("COMMIT");
    return { ...hasil, pulih };
  } catch (err) {
    await klien.query("ROLLBACK").catch(() => {});
    throw err;
  }
}
