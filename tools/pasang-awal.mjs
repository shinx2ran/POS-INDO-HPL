#!/usr/bin/env node
// First setup of a database (spec 4.5 "pasang_awal", 7.1, 11.2 steps 1 and 3): makes the one sign-in account the owner
// added in the Firebase console the owner (pemilik) of both stores; on the practice copy it also loads invented sample
// data. With --tambah-anggota it adds one new member to a database that is already set up.
//
//   node tools/pasang-awal.mjs --cloud --lingkungan latihan [--nama "Pemilik"] [--tanpa-contoh] [--tambah-kasir] [--salinan-satu]
//   node tools/pasang-awal.mjs --cloud --lingkungan latihan --atur-ulang --ketik-kata KOSONGKAN [same options]
//   node tools/pasang-awal.mjs --url <pg url> --lingkungan lokal       (tests; Auth emulator through
//                                                                       FIREBASE_AUTH_EMULATOR_HOST)
//   node tools/pasang-awal.mjs --cloud --lingkungan produksi --tahap gladi|asli      (only from the manual workflow
//                                                                       .github/workflows/siapkan-produksi.yml)
//   node tools/pasang-awal.mjs ... --tambah-anggota --peran kasir|kasir_senior|admin|konsultan|pemilik
//                              --toko keduanya|CV|TOKO2 --nama "<display name>"      (every environment)
//   The name may also come from the environment variable POS_NAMA, so a workflow never writes it in a public log.
//   --peran is the database role to work as, except with --tambah-anggota (then --peran-db is).
//
// [Builder decision] The repository and its Actions logs are public, so this tool takes NO e-mail address and
// prints none, and no uid either. The owner adds their own account in the Firebase console (Authentication ->
// Users -> Add user), typing the e-mail and a password only they know. The tool then accepts the project only
// when it holds EXACTLY ONE enabled account with an e-mail: that account becomes the owner. Zero accounts, or
// more than one, is refused with nothing written.
// Production (--tahap): the real store identity (names, NPWP, address) must not sit in a public repository, so the stores
// start with neutral names and a nota header that is wrong on purpose (tools/lib/tahap.mjs); the owner types the real
// ones in the app. gladi = the dress rehearsal, asli = real selling. Stores, first tax rows and TOKO2's Stok minus Blokir
// are one transaction. No sample data, ever, and it prints fixed sentences only.
// --tambah-anggota: the one enabled account with an e-mail that has no pengguna row becomes a member, one per run, so the
// owner decides who gets which name and role without any e-mail or uid being typed or printed.
// [Builder decision] --tambah-kasir (practice only, like the whole tool): every OTHER enabled account with an
// e-mail that the owner added in the console and that has no pengguna row yet becomes "Kasir <n>" with role kasir
// in both stores, through simpan_pengguna and ubah_keanggotaan on the pipeline route, and gets the claim. Until
// the staff screen exists this is how a cashier tries the practice app with their own sign-in.
// Running it again is safe: pasang_awal refuses a second run, so the tool only repairs the claim and loads the
// sample data when the item list is still empty.
// [Builder decision, owner 13 Dec 2026] --atur-ulang --ketik-kata KOSONGKAN (practice and local only): starts the
// practice copy again. It remembers the current owner (uid and name) and whether cashiers existed, empties the 49
// tables with the same transaction as kosongkan-produksi (tools/lib/kosongkan.mjs; Firebase accounts and PIN hashes
// stay) and sets up the same owner and fresh stores (pasang_awal) in that SAME transaction, so a failure never leaves a
// database with no owner; then it loads the sample data and makes the other accounts cashiers again when there were
// cashiers before. It never needs an e-mail and never picks a different owner. Nota dated 2027 do not stop it here.
import { parseArgs } from "node:util";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { adalahSkripUtama } from "./lib/koneksi.mjs";
import { bukaSesuaiLingkungan, periksaPilihan } from "./lib/lingkungan.mjs";
import { KLAIM, aturKlaim, daftarPengguna } from "./pengguna.mjs";
import { KATA_KONFIRMASI, aksiPipa, kosongkan, tolakBukanJobManual } from "./lib/kosongkan.mjs";
import { MULAI_JUAL_ASLI, MULAI_JUAL_GLADI_PALING_LAMBAT, NAMA_NOTA_GLADI, NAMA_NOTA_KOSONG, TOKO_PRODUKSI } from "./lib/tahap.mjs";

/** The two practice stores. Invented names; the nota header says plainly that it is not a real nota. */
export const TOKO_LATIHAN = [
  { kode: "CV", nama: "CV Latihan", nama_nota: "LATIHAN - BUKAN NOTA ASLI", awalan_nota: "CV", mulai_jual: "2026-12-01" },
  { kode: "TOKO2", nama: "Toko Kedua Latihan", nama_nota: "LATIHAN - BUKAN NOTA ASLI", awalan_nota: "TD", mulai_jual: "2026-12-01" },
];

export const PESAN_TIDAK_ADA_AKUN =
  "No sign-in account exists yet. Add yours first: Firebase console -> the practice project -> Authentication -> Users -> Add user (your e-mail and a password only you know). Then run this again.";
export const PESAN_TIDAK_ADA_AKUN_PRODUKSI = PESAN_TIDAK_ADA_AKUN.replace("the practice project", "the production project");
export const PESAN_BANYAK_AKUN =
  "More than one sign-in account exists, so the tool cannot tell which one is the owner. Nothing was changed. Tell the agent.";
export const PESAN_TIDAK_ADA_AKUN_BARU =
  "No new sign-in account found. Add it first in the Firebase console (Authentication, Users, Add user), then run this again.";
export const pesanBanyakAkunBaru = (n) =>
  `More than one new sign-in account exists (${n}). Disable all but one in the Firebase console (the three dots, Disable account), run this again, then enable the next one. Nothing was changed.`;

export const TAHAP = ["gladi", "asli"];
export const PERAN_ANGGOTA = ["kasir", "kasir_senior", "admin", "konsultan", "pemilik"];
export const PILIHAN_TOKO = ["keduanya", "CV", "TOKO2"];

/**
 * The one account that becomes the owner. Disabled accounts and accounts without an e-mail do not count.
 * @param {{ uid: string, email: string | null, nonaktif: boolean }[]} daftar
 * @param {string} [lingkungan] only for the words: which Firebase project to open
 */
export function pilihAkun(daftar, lingkungan) {
  const calon = daftar.filter((u) => !u.nonaktif && u.email);
  if (calon.length === 0) throw new Error(lingkungan === "produksi" ? PESAN_TIDAK_ADA_AKUN_PRODUKSI : PESAN_TIDAK_ADA_AKUN);
  if (calon.length > 1) throw new Error(PESAN_BANYAK_AKUN);
  return calon[0].uid;
}

/** pasang_awal: the owner and both stores in one call (it refuses a database that already has a user). */
async function pasangPemilik(klien, uid, nama, toko = TOKO_LATIHAN) {
  await klien.query("SELECT pasang_awal($1, $2, $3::jsonb)", [uid, nama, JSON.stringify(toko)]);
}

/** The display name, trimmed; refused when empty or too long. The message never repeats it. */
function rapikanNama(nama) {
  const bersih = String(nama ?? "").trim();
  if (!bersih || bersih.length > 60) throw new Error("--nama must be 1 to 60 characters");
  return bersih;
}

const sudahDipasang = async (klien) => (await klien.query("SELECT count(*)::int AS n FROM pengguna")).rows[0].n > 0;

/**
 * An active user who is an active pemilik of every store in `idToko`, or null: the one who owns the most stores, among
 * equals the earliest-created. [rev 3.56] The number of stores comes first because an emptying gives every user the same
 * creation time (see pemilikPotret in lib/kosongkan.mjs).
 */
async function pemilikUrut(klien, idToko) {
  const r = await klien.query(`SELECT p.uid FROM pengguna p
    WHERE p.aktif AND EXISTS (SELECT 1 FROM keanggotaan_toko k WHERE k.pengguna_uid = p.uid AND k.peran = 'pemilik' AND k.aktif)
      AND NOT EXISTS (SELECT 1 FROM unnest($1::uuid[]) AS t(id) WHERE _peran_di(p.uid, t.id) IS DISTINCT FROM 'pemilik')
    ORDER BY (SELECT count(*) FROM keanggotaan_toko k WHERE k.pengguna_uid = p.uid AND k.peran = 'pemilik' AND k.aktif) DESC,
             p.dibuat_pada, p.uid`, [idToko]);
  return r.rows.map((x) => x.uid);
}
const pemilikPertama = async (klien, idToko) => (await pemilikUrut(klien, idToko))[0] ?? null;

/** The counts of a repair in one fixed sentence (never a name, a uid or the cause: the log is public). */
const pesanPerbaikan = ({ diperbaiki, gagal }) =>
  `The right to sign in was set for ${diperbaiki} member(s) but could not be set for ${gagal}.`;
const SARAN_GAGAL =
  "Run this again; if it keeps failing, disable that sign-in account in the Firebase console (Authentication, Users, the three dots, Disable account) and tell the agent.";

/**
 * [rev 3.56] Sets the right to sign in for every enabled account that the database knows as an active user with an active
 * membership but that lacks it. A run that saved a member and then lost its connection (or was cancelled) leaves that
 * state, and no later run found the account again, because it was no longer new.
 * Left alone: a disabled account, a switched-off member, an account the database does not know, and an account whose
 * right was TAKEN AWAY on purpose (`pengguna.mjs klaim --cabut` stores false: `dicabut`). One account that cannot be set
 * does not stop the others: it is counted in `gagal`, and the caller decides what that means.
 * @param {import("firebase-admin/auth").Auth} auth
 * @param {import("pg").Client} klien
 * @param {Awaited<ReturnType<typeof daftarPengguna>>} akun
 * @returns {Promise<{ diperbaiki: number, gagal: number }>}
 */
export async function perbaikiKlaim(auth, klien, akun) {
  const anggota = new Set((await klien.query(`SELECT p.uid FROM pengguna p
    WHERE p.aktif AND EXISTS (SELECT 1 FROM keanggotaan_toko k WHERE k.pengguna_uid = p.uid AND k.aktif)`)).rows.map((r) => r.uid));
  let diperbaiki = 0;
  let gagal = 0;
  for (const u of akun) {
    if (u.nonaktif || u[KLAIM] || u.dicabut || !anggota.has(u.uid)) continue;
    try {
      await aturKlaim(auth, u.uid, true);
      diperbaiki += 1;
    } catch {
      gagal += 1; // the cause may name the account: never repeated
    }
  }
  return { diperbaiki, gagal };
}

/** Runs `kerja` in one transaction: all or nothing. */
async function dalamTransaksi(klien, kerja) {
  await klien.query("BEGIN ISOLATION LEVEL READ COMMITTED");
  try {
    const hasil = await kerja();
    await klien.query("COMMIT");
    return hasil;
  } catch (err) {
    await klien.query("ROLLBACK").catch(() => {});
    throw err;
  }
}

/**
 * What a production store gets in the rehearsal (gladi) and for real selling (asli), given today's WIB date.
 * The tax row never starts before today: tambah_pengaturan_pajak refuses a past date.
 * @param {string} tahap
 * @param {string} hariIni YYYY-MM-DD
 */
export function aturanTahap(tahap, hariIni) {
  if (!TAHAP.includes(tahap)) throw new Error(`--tahap must be one of ${TAHAP.join(", ")}`);
  const gladi = tahap === "gladi";
  const mulaiJual = !gladi ? MULAI_JUAL_ASLI : hariIni < MULAI_JUAL_GLADI_PALING_LAMBAT ? hariIni : MULAI_JUAL_GLADI_PALING_LAMBAT;
  return {
    toko: TOKO_PRODUKSI.map((t) => ({ ...t, nama_nota: gladi ? NAMA_NOTA_GLADI : NAMA_NOTA_KOSONG, mulai_jual: mulaiJual })),
    pajakMulai: hariIni > mulaiJual ? hariIni : mulaiJual,
    pkp: { CV: gladi, TOKO2: false },
  };
}

/**
 * The first setup of PRODUCTION: owner, both stores, one tax row per store and TOKO2's Stok minus Blokir, all or nothing.
 * On a database that is already set up only the right to sign in is set again: the owner's, and [rev 3.56] that of every
 * member who lacks it (perbaikiKlaim).
 * @param {{ auth: import("firebase-admin/auth").Auth, klien: import("pg").Client, nama: string, tahap: string }} o
 * @returns {Promise<{ baru: boolean, diperbaiki?: number }>}
 */
export async function pasangProduksi({ auth, klien, nama, tahap }) {
  const namaBersih = rapikanNama(nama);
  if (!TAHAP.includes(tahap)) throw new Error(`--tahap must be one of ${TAHAP.join(", ")}`);
  const akun = await daftarPengguna(auth);
  if (await sudahDipasang(klien)) {
    const semua = await pemilikUrut(klien, []);
    if (semua.length === 0) throw new Error("Production is already set up, with no active owner. Nothing was changed. Tell the agent.");
    // [rev 3.56] the first owner whose sign-in account is there and enabled: one disabled owner account must not
    // stop the repair of the others
    const uid = semua.find((x) => akun.some((u) => u.uid === x && !u.nonaktif));
    if (!uid) {
      throw new Error("Production is already set up, but no owner's sign-in account exists and is enabled. Nothing was changed. Tell the agent.");
    }
    try {
      // the owner's right is set whatever it was: this run is the way back in for an owner who is shut out
      await aturKlaim(auth, uid, true);
    } catch {
      throw new Error("Production is already set up, but the owner's right to sign in could not be set again. Nothing else was changed. Run this again; if it happens again, tell the agent.");
    }
    const r = await perbaikiKlaim(auth, klien, akun.filter((u) => u.uid !== uid));
    if (r.gagal > 0) throw new Error(`Production is already set up. The owner's right to sign in was set again. ${pesanPerbaikan(r)} ${SARAN_GAGAL}`);
    return { baru: false, diperbaiki: r.diperbaiki };
  }
  const uid = pilihAkun(akun, "produksi");
  await dalamTransaksi(klien, async () => {
    const hariIni = (await klien.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
    const a = aturanTahap(tahap, hariIni);
    await pasangPemilik(klien, uid, namaBersih, a.toko);
    for (const { id, kode } of (await klien.query("SELECT id, kode FROM toko ORDER BY kode")).rows) {
      await aksiPipa(klien, "tambah_pengaturan_pajak", uid, id, { versi: 1, berlaku_mulai: a.pajakMulai, pkp: a.pkp[kode] });
      // the agreed rule for the old stock: TOKO2 never sells below zero
      if (kode === "TOKO2") await aksiPipa(klien, "simpan_toko", uid, id, { versi: 1, stok_minus: "blokir" });
    }
  });
  try {
    await aturKlaim(auth, uid, true);
  } catch {
    // [rev 3.56] the database IS set up at this point; the next run takes the "already set up" path and sets the right
    throw new Error("The owner and the stores were saved, but the right to sign in could not be set. Run this again: it only sets that right.");
  }
  return { baru: true };
}

/**
 * --tambah-anggota: the ONE new sign-in account (enabled, with an e-mail, no pengguna row) becomes a member with one role.
 * @param {{ auth: import("firebase-admin/auth").Auth, klien: import("pg").Client, nama: string, peran: string, toko: string }} o
 * [rev 3.56] First the right to sign in is set for members who lack it (perbaikiKlaim). A run that repaired anybody ends
 * well and adds NOBODY (`toko` null), whatever new account is there; the next run adds the next person.
 * @returns {Promise<{ toko: string[] | null, menunggu: number, diperbaiki: number }>} the stores (null: nobody was added), how many
 *   new accounts are not members yet (after an add: the disabled ones), and how many members got their right to sign in
 */
export async function tambahAnggota({ auth, klien, nama, peran, toko }) {
  const namaBersih = rapikanNama(nama);
  if (!PERAN_ANGGOTA.includes(peran)) throw new Error(`--peran must be one of ${PERAN_ANGGOTA.join(", ")}`);
  if (!PILIHAN_TOKO.includes(toko)) throw new Error(`--toko must be one of ${PILIHAN_TOKO.join(", ")}`);
  if (!(await sudahDipasang(klien))) throw new Error("The database is not set up yet: run the first setup (the owner and the stores) first. Nothing was changed.");
  const kode = toko === "keduanya" ? ["CV", "TOKO2"] : [toko];
  const tujuan = (await klien.query("SELECT id, kode FROM toko WHERE kode = ANY ($1) ORDER BY kode", [kode])).rows;
  if (tujuan.length !== kode.length) throw new Error("A chosen store does not exist in this database. Nothing was changed. Tell the agent.");
  const pemilik = await pemilikPertama(klien, tujuan.map((t) => t.id));
  if (!pemilik) throw new Error("No active owner of every chosen store was found. Nothing was changed. Tell the agent.");

  const kenal = new Set((await klien.query("SELECT uid FROM pengguna")).rows.map((r) => r.uid));
  const akun = await daftarPengguna(auth);
  const baru = akun.filter((u) => u.email && !kenal.has(u.uid));
  const calon = baru.filter((u) => !u.nonaktif);
  // [rev 3.56] Repair first, and a run that repaired anybody adds NOBODY: the retry "with the same choices" after a
  // member was saved without the right must never give that name and role to the next person's account, which may have
  // been added in the console meanwhile. While a right is missing and cannot be set, nobody is added either.
  const r = await perbaikiKlaim(auth, klien, akun);
  if (r.gagal > 0) throw new Error(`${pesanPerbaikan(r)} Nobody was added. ${SARAN_GAGAL}`);
  if (r.diperbaiki > 0) return { toko: null, menunggu: baru.length, diperbaiki: r.diperbaiki };
  if (calon.length > 1) throw new Error(pesanBanyakAkunBaru(calon.length));
  if (calon.length === 0) throw new Error(PESAN_TIDAK_ADA_AKUN_BARU);
  // an explicit add sets the right whatever it was before (also after a removal with klaim --cabut): the owner chose this account
  const { uid } = calon[0];

  await dalamTransaksi(klien, async () => {
    await aksiPipa(klien, "simpan_pengguna", pemilik, tujuan[0].id, { versi: 1, uid, nama: namaBersih });
    for (const t of tujuan) await aksiPipa(klien, "ubah_keanggotaan", pemilik, t.id, { versi: 1, pengguna_uid: uid, peran });
  });
  try {
    await aturKlaim(auth, uid, true);
  } catch {
    // [rev 3.56] the next run sets it (perbaikiKlaim) and adds nobody twice: the account is no longer new
    throw new Error("The member was saved, but the right to sign in could not be set. Run this again with the same choices: it only sets that right and adds nobody twice.");
  }
  return { toko: tujuan.map((t) => t.kode), menunggu: baru.length - 1, diperbaiki: 0 };
}

/**
 * Makes every enabled e-mail account without a pengguna row a kasir of every store. All or nothing per run.
 * @returns {Promise<number>} how many were added
 */
export async function tambahKasir({ auth, klien, uidPemilik, toko }) {
  const kenal = new Set((await klien.query("SELECT uid FROM pengguna")).rows.map((r) => r.uid));
  const baru = (await daftarPengguna(auth)).filter((u) => !u.nonaktif && u.email && !kenal.has(u.uid));
  if (baru.length === 0) return 0;
  const idToko = Object.values(toko);
  let n = (await klien.query("SELECT count(*)::int AS n FROM pengguna WHERE nama ~ '^Kasir [0-9]+$'")).rows[0].n;
  await klien.query("BEGIN ISOLATION LEVEL READ COMMITTED");
  try {
    for (const u of baru) {
      n += 1;
      await aksiPipa(klien, "simpan_pengguna", uidPemilik, idToko[0], { versi: 1, uid: u.uid, nama: `Kasir ${n}` });
      for (const t of idToko) await aksiPipa(klien, "ubah_keanggotaan", uidPemilik, t, { versi: 1, pengguna_uid: u.uid, peran: "kasir" });
    }
    await klien.query("COMMIT");
  } catch (err) {
    await klien.query("ROLLBACK").catch(() => {});
    throw err;
  }
  // the claim only after the rows exist: an account with the claim and no membership can do nothing anyway
  let gagal = 0;
  for (const u of baru) {
    try {
      await aturKlaim(auth, u.uid, true);
    } catch {
      gagal += 1; // [rev 3.56] the cause may name the account: never repeated; the next run sets it (perbaikiKlaim)
    }
  }
  if (gagal > 0) throw new Error(`${baru.length} cashier(s) were saved, but the right to sign in could not be set for ${gagal}. Run this again: it only sets that right.`);
  return baru.length;
}

/**
 * @param {{ auth: import("firebase-admin/auth").Auth, klien: import("pg").Client, nama: string, kasir?: boolean, uidTetap?: string | null,
 *           muatContoh?: null | ((klien: import("pg").Client, o: { uid: string, toko: Record<string, string> }) => Promise<any>) }} o
 * @returns {Promise<{ baru: boolean, toko: string[], contoh: any }>} `baru` false: the database was set up before
 */
export async function pasang({ auth, klien, nama, muatContoh = null, kasir = false, salinanSatu = false, uidTetap = null }) {
  const namaBersih = rapikanNama(nama);
  const sudah = await sudahDipasang(klien);
  const akun = await daftarPengguna(auth);
  let uid;
  if (sudah) {
    // set up before: the owner is the active pemilik of the stores; anything else is not for this tool
    const p = await klien.query("SELECT DISTINCT pengguna_uid AS uid FROM keanggotaan_toko WHERE peran = 'pemilik' AND aktif");
    if (p.rows.length !== 1) throw new Error("The database is already set up, with no single owner. Nothing was changed. Tell the agent.");
    uid = p.rows[0].uid;
    if (!akun.some((u) => u.uid === uid && !u.nonaktif)) {
      throw new Error("The database is already set up, but its owner's sign-in account no longer exists or is disabled. Nothing was changed. Tell the agent.");
    }
  } else {
    // after --atur-ulang the owner is the one remembered before emptying, never a new pick
    uid = uidTetap ?? pilihAkun(akun);
    await pasangPemilik(klien, uid, namaBersih);
  }
  // the claim every operation's @auth asks for; setting it again changes nothing
  await aturKlaim(auth, uid, true);
  // [rev 3.56] and that of every member who was saved by an earlier run that was cut off before the right was set
  const r = await perbaikiKlaim(auth, klien, akun.filter((u) => u.uid !== uid));
  if (r.gagal > 0) throw new Error(`${pesanPerbaikan(r)} ${SARAN_GAGAL}`);
  const t = await klien.query("SELECT id, kode FROM toko ORDER BY kode");
  const toko = Object.fromEntries(t.rows.map((r) => [r.kode, r.id]));
  // [rev 3.17] the practice stores take cash + transfer on one nota (decision 287); setting it again changes nothing
  for (const id of Object.values(toko)) await aksiPipa(klien, "simpan_toko", uid, id, { versi: 1, bayar_campur_boleh: true });
  // [rev 3.18] --salinan-satu: one printed copy per document (decision 288), for practice stores made when the default was two
  if (salinanSatu) for (const id of Object.values(toko)) await aksiPipa(klien, "simpan_toko", uid, id, { versi: 1, salinan_cetak: 1 });
  const contoh = muatContoh ? await muatContoh(klien, { uid, toko }) : null;
  const kasirBaru = kasir ? await tambahKasir({ auth, klien, uidPemilik: uid, toko }) : null;
  return { baru: !sudah, toko: Object.keys(toko), contoh, kasirBaru, diperbaiki: r.diperbaiki };
}

/**
 * --atur-ulang: remembers the owner and whether cashiers existed, then empties the practice copy (kosongkan).
 * Refused, with nothing removed, when the word is not KOSONGKAN, when there is no single active owner, or when that
 * owner's sign-in account no longer exists or is disabled.
 * @param {{ auth: import("firebase-admin/auth").Auth, klien: import("pg").Client, lingkungan: string, kata: string }} o
 * @returns {Promise<{ uid: string, nama: string, kasirAda: boolean }>}
 */
export async function aturUlang({ auth, klien, lingkungan, kata }) {
  if (lingkungan === "produksi") throw new Error("--atur-ulang is for the practice copy only");
  if (kata !== KATA_KONFIRMASI) throw new Error(`--atur-ulang needs --ketik-kata ${KATA_KONFIRMASI}. Nothing was removed.`);
  const p = await klien.query(`SELECT DISTINCT k.pengguna_uid AS uid, g.nama FROM keanggotaan_toko k
    JOIN pengguna g ON g.uid = k.pengguna_uid WHERE k.peran = 'pemilik' AND k.aktif`);
  if (p.rows.length !== 1) throw new Error("The practice copy has no single owner, so it cannot be started again safely. Nothing was removed. Tell the agent.");
  const { uid, nama } = p.rows[0];
  const akun = await daftarPengguna(auth);
  if (!akun.some((u) => u.uid === uid && !u.nonaktif)) {
    throw new Error("The owner's sign-in account no longer exists or is disabled. Nothing was removed. Tell the agent.");
  }
  const kasirAda = (await klien.query("SELECT count(*)::int AS n FROM keanggotaan_toko WHERE peran <> 'pemilik' AND aktif")).rows[0].n > 0;
  // [owner 13 Dec 2026] emptying and the owner's pasang_awal are ONE transaction: a failure in between can never leave a
  // database with no owner. The practice copy may hold nota dated 2027 (its clock moves on), so that guard is skipped here.
  await kosongkan(klien, { lingkungan, abaikanNotaNyata: true, sebelumCommit: (k) => pasangPemilik(k, uid, nama.trim()) });
  return { uid, nama, kasirAda };
}

/** Options that do not go together, refused before anything is opened. */
function periksaOpsi(a, lingkungan, env) {
  const latihanSaja = ["tambah-kasir", "atur-ulang", "salinan-satu", "tanpa-contoh"].filter((o) => a[o]);
  if (a["tambah-anggota"]) {
    if (latihanSaja.length) throw new Error(`--tambah-anggota does not go with --${latihanSaja[0]}. Nothing was changed.`);
    if (a.tahap !== undefined) throw new Error("--tambah-anggota does not go with --tahap. Nothing was changed.");
  } else {
    if (a.toko !== undefined) throw new Error("--toko goes with --tambah-anggota only. Nothing was changed.");
    if (lingkungan === "produksi") {
      if (latihanSaja.length) throw new Error(`--${latihanSaja[0]} is for the practice copy only, never for production. Nothing was changed.`);
      if (!TAHAP.includes(a.tahap)) throw new Error("--lingkungan produksi needs --tahap gladi or --tahap asli. Nothing was changed.");
    } else if (a.tahap !== undefined) {
      throw new Error("--tahap is for --lingkungan produksi only. Nothing was changed.");
    }
  }
  if (lingkungan === "produksi") {
    const tolak = tolakBukanJobManual(env, { kerja: "set up", alur: "Siapkan produksi" });
    if (tolak) throw new Error(tolak);
  }
}

/**
 * The command line. `auth` and `cetak` are replaced only by the tests (a fake Auth, captured output).
 * @param {string[]} argv
 * @param {{ env?: NodeJS.ProcessEnv, auth?: any, cetak?: (baris: string) => void }} [o]
 */
export async function utama(argv, { env = process.env, auth: authLuar = null, cetak = console.log } = {}) {
  const { values: a } = parseArgs({
    args: argv,
    options: {
      nama: { type: "string" },
      tahap: { type: "string" },
      "tambah-anggota": { type: "boolean", default: false },
      toko: { type: "string" },
      "tanpa-contoh": { type: "boolean", default: false },
      "tambah-kasir": { type: "boolean", default: false },
      "salinan-satu": { type: "boolean", default: false },
      url: { type: "string" },
      cloud: { type: "boolean", default: false },
      lingkungan: { type: "string" },
      instance: { type: "string" },
      pengguna: { type: "string" },
      peran: { type: "string" },
      "peran-db": { type: "string" },
      "atur-ulang": { type: "boolean", default: false },
      "ketik-kata": { type: "string" },
    },
    strict: true,
  });
  const { lingkungan, proyek } = periksaPilihan(a);
  periksaOpsi(a, lingkungan, env);
  const namaDiketik = a.nama ?? (env.POS_NAMA?.trim() || undefined);
  const projectId = proyek ?? env.GCLOUD_PROJECT ?? env.POS_PROYEK_EMU;
  const auth = authLuar ?? getAuth(initializeApp(projectId ? { projectId } : undefined));
  // with --tambah-anggota --peran is the member's role, so it must never reach SET ROLE
  const sambungan = { ...a, peran: a["peran-db"] ?? (a["tambah-anggota"] ? undefined : a.peran) };

  if (a["tambah-anggota"]) {
    const { klien, tutup } = await bukaSesuaiLingkungan(sambungan);
    try {
      const h = await tambahAnggota({ auth, klien, nama: namaDiketik ?? "", peran: a.peran ?? "", toko: a.toko ?? "" });
      if (h.diperbaiki > 0) cetak(`The right to sign in was set for ${h.diperbaiki} member(s) who are active in the app but lacked it.`);
      if (h.toko) {
        cetak(`One member was added (${lingkungan}): role ${a.peran}, store ${h.toko.join(" and ")}. They can sign in to the app now.`);
        cetak(`New sign-in accounts still waiting (disabled in the Firebase console): ${h.menunggu}.`);
      } else {
        cetak("So nobody was added in this run. To add the next person, run this again with that person's name, role and store.");
        cetak(`New sign-in accounts that are not members yet: ${h.menunggu}.`);
      }
      return 0;
    } finally {
      await tutup();
    }
  }
  if (lingkungan === "produksi") {
    const { klien, tutup } = await bukaSesuaiLingkungan(sambungan);
    try {
      const h = await pasangProduksi({ auth, klien, nama: namaDiketik ?? "Pemilik", tahap: a.tahap });
      if (!h.baru) {
        cetak("Production was already set up. Nothing was changed, except that the owner's right to sign in was set again.");
        if (h.diperbaiki > 0) cetak(`The right to sign in was also set for ${h.diperbaiki} member(s) who lacked it.`);
      } else if (a.tahap === "gladi") {
        cetak("Production is set up for the dress rehearsal: the owner and the stores CV and TOKO2. The nota header says that it is not a real nota.");
        cetak("CV sells as PKP and TOKO2 as non-PKP during the rehearsal. TOKO2 does not sell below zero stock.");
      } else {
        cetak(`Production is set up for real selling: the owner and the stores CV and TOKO2, first selling day ${MULAI_JUAL_ASLI}, both non-PKP.`);
        cetak("TOKO2 does not sell below zero stock. Now type the real nota header in the app (Pengaturan toko): until then every nota says that it is missing.");
      }
      cetak("The owner can sign in to the app with the e-mail and password typed in the Firebase console.");
      return 0;
    } finally {
      await tutup();
    }
  }

  // --tanpa-contoh: no sample items, but still the practice settings (tax rows, TOKO2 Stok minus Blokir)
  const contohLatihan = await import("./lib/contoh-latihan.mjs");
  const muatContoh = a["tanpa-contoh"] ? async (k, o) => ({ dasar: await contohLatihan.aturDasarLatihan(k, o) }) : contohLatihan.muatContoh;
  // --atur-ulang empties the database: like kosongkan-produksi, it must be of the practice kind (_jalankan_aksi_pada)
  const { klien, tutup, label } = await bukaSesuaiLingkungan(sambungan, { wajibLatihan: a["atur-ulang"] });
  try {
    let ulang = null;
    if (a["atur-ulang"]) {
      ulang = await aturUlang({ auth, klien, lingkungan, kata: a["ketik-kata"] ?? "" });
      cetak(`pasang-awal on ${label}: emptied (accounts and PINs kept); the same owner and fresh stores were set up in the same step`);
    }
    const h = await pasang({ auth, klien, nama: ulang?.nama ?? namaDiketik ?? "Pemilik", muatContoh, kasir: a["tambah-kasir"] || (ulang?.kasirAda ?? false),
      salinanSatu: a["salinan-satu"], uidTetap: ulang?.uid ?? null });
    cetak(`pasang-awal on ${label}:`);
    cetak(h.baru || ulang ? `  owner and stores created: ${h.toko.join(", ")}` : `  already set up before (stores ${h.toko.join(", ")}); the sign-in claim was set again`);
    if (h.contoh?.dasar) cetak(`  no sample items (--tanpa-contoh); practice settings set: tax rows added ${h.contoh.dasar.pajak}, Toko kedua Stok minus Blokir`);
    else if (h.contoh) cetak(h.contoh.dilewati ? "  sample data: items already exist, nothing loaded" : `  sample data loaded: ${JSON.stringify(h.contoh)}`);
    if (h.kasirBaru !== null) cetak(`  cashier accounts added: ${h.kasirBaru}`);
    if (h.diperbaiki > 0) cetak(`  right to sign in set for ${h.diperbaiki} member(s) who lacked it`);
    cetak("  The owner can now sign in to the practice app with the e-mail and password they typed in the Firebase console.");
    return 0;
  } finally {
    await tutup();
  }
}

if (adalahSkripUtama(import.meta.url)) {
  utama(process.argv.slice(2)).then(
    (kode) => process.exit(kode),
    (err) => {
      console.error(`pasang-awal: ${err instanceof Error ? err.message : err}`);
      process.exit(1);
    },
  );
}
