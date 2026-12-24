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
// --tambah-anggota: the one NEW enabled account with an e-mail becomes a member, one per run, so the owner decides who
// gets which name and role without any e-mail or uid being typed or printed.
// [rev 3.56] "New" means: no pengguna row AND no mark of the right to sign in in any state. An account that was a member
// before (the mark is still on it after an emptying), that `pengguna.mjs buat` made, or whose right was taken away, is never
// picked: nobody chose THAT account in this run, and the tool cannot see whose it is. To let such a person in again the
// owner deletes that sign-in account in the Firebase console and adds it again (then it is new).
// [rev 3.56] A name that a member already has adds NOBODY. Names are compared by their letters and digits only (no capitals,
// accents, spaces, punctuation or characters that cannot be seen), and a typed name may hold Latin letters only, so two
// spellings that look the same are the same name. The name is what ties a run to a person: the retry of a run that saved
// the member but could not set the right to sign in ("run this again with the same choices") can then never give that
// name and role to the next person's account. Two people therefore need names that tell them apart. The limit: a member
// who was renamed between the failed run and its retry is not recognised (nothing in the app renames a member today).
// The same name ends well only for a true retry (the same role and stores, and no new account waiting); otherwise the run
// ends with an error that says which of the two it is, so a green run always means "nothing more is needed".
// [Builder decision] --tambah-kasir (practice only, like the whole tool): every OTHER enabled account with an
// e-mail that the owner added in the console and that has no pengguna row yet becomes "Kasir <n>" with role kasir
// in both stores, through simpan_pengguna and ubah_keanggotaan on the pipeline route, and gets the claim. Until
// the staff screen exists this is how a cashier tries the practice app with their own sign-in.
// [rev 3.56] An account whose right to sign in was taken away on purpose (pengguna.mjs klaim --cabut) is left out of this
// bulk step, also when --atur-ulang makes the cashiers again, and so is a member who was switched off in the app before
// that --atur-ulang; the run says how many. No step here adds such an account again (see "New" above). A LATER run with
// --tambah-kasir alone sees a switched-off member's account like any other account without a row: it becomes a cashier.
// Running it again is safe: pasang_awal refuses a second run, so the tool only repairs the claim and loads the
// sample data when the item list is still empty.
// [rev 3.56] The right to sign in. A run sets it where it was NEVER set (a run that was cut off), and leaves a right that
// was taken away alone. One account that cannot be set stops nothing else: the run does the rest, tells what it did, and
// ends with an error that gives counts only (never a name, a uid or Firebase's own words: the log is public). The one
// exception to "left alone": a store whose every owner is shut out gets the right back for one owner (the way back in),
// but never while enabling a disabled owner's account in the console would do; a store left without any owner who can
// sign in is always told, with what to do.
// [rev 3.56] The public log. Every error leaves through one net (pesanLog): words that hold an e-mail address, or a uid or
// e-mail this run read, are replaced by fixed words with the error's kind and code.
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
import { KLAIM, aturKlaim, aturKlaimBilaBelum, daftarPengguna } from "./pengguna.mjs";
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
/** [rev 3.56] (k7A-2) The first setup of production: the one account it could pick carries a mark that is not "may sign in". */
export const PESAN_AKUN_DICABUT =
  "The one enabled sign-in account had its right to sign in taken away, so it is not made the owner. Nothing was changed. In the Firebase console (Authentication, Users) enable the owner's own account and disable this one, then run this again. If this IS the owner's account, tell the agent.";
export const PESAN_TIDAK_ADA_AKUN_BARU =
  "No new sign-in account found. Add it first in the Firebase console (Authentication, Users, Add user), then run this again.";
export const pesanBanyakAkunBaru = (n) =>
  `More than one new sign-in account exists (${n}). Disable all but one in the Firebase console (the three dots, Disable account), run this again, then enable the next one. Nothing was changed.`;
/** [rev 3.56] Enabled accounts without a member row that carry a mark of the right to sign in: never "the one new account". */
const pesanAkunBekas = (n) =>
  `${n} sign-in account(s) without a member are not new: they were members before, or their right to sign in was taken away, and this step never picks such an account. To let such a person in again, delete that sign-in account in the Firebase console, add it again, then run this again with that person's name.`;

// ---- [rev 3.56] the public log: what this run read is never printed
const dikenal = new Set();
/** Remembers uids and e-mail addresses this run read, so that no error text can carry them into the log. */
function ingat(...teks) {
  for (const t of teks) if (typeof t === "string" && t.length >= 6) dikenal.add(t.toLowerCase());
}
const AKUN_DEPLOY = /\bgithub-deploy@[a-z0-9-]+\.iam(?:\.gserviceaccount\.com)?\b/gi; // the tool's own login, no person
/**
 * The words of an error as they may go into the public log: as they are, unless they hold an e-mail address (the deploy
 * login apart) or a uid or e-mail this run read. Then fixed words with the error's kind and code, when those are plain.
 * Display names are not looked for: a name is often a common word, and the tool's own messages would be hidden with it.
 * @param {unknown} err
 */
export function pesanLog(err) {
  const pesan = err instanceof Error ? err.message : String(err);
  const kecil = pesan.replace(AKUN_DEPLOY, " ").toLowerCase();
  if (!/[^\s@]@[^\s@]/.test(kecil) && ![...dikenal].some((t) => kecil.includes(t))) return pesan;
  const [jenis, kode] = jenisKode(err);
  return `Stopped by an error whose words are not printed here, because they may name an account and this log is public (kind ${jenis}, code ${kode}). What this run printed above was done; nothing after it. Tell the agent.`;
}
/** The kind and the code of an error, when they are plain (a name of letters; a Firebase, system or database code); never its words. */
function jenisKode(err) {
  const e = /** @type {any} */ (err);
  const jenis = typeof e?.name === "string" && /^[A-Za-z]{1,40}$/.test(e.name) ? e.name : "Error";
  const kode = typeof e?.code === "string" && /^(?:(?:auth|app)\/[a-z-]{1,60}|E[A-Z_]{2,30}|[0-9A-Z]{5})$/.test(e.code) ? e.code : "none";
  return [jenis, kode];
}
/**
 * [rev 3.56] (k7A-5) The words for an error that reached nobody. In practice: the server ended the database session while the tool
 * waited for Firebase, and the database client raised its 'error' event outside every promise. Node would then print the server's
 * own message and a stack trace into the public log, and nothing about what was saved. Never the error's own words.
 * @param {unknown} err
 */
export function pesanTakTerduga(err) {
  const [jenis, kode] = jenisKode(err);
  return `Stopped by an error outside the tool's own steps, most likely a lost connection to the database (kind ${jenis}, code ${kode}). `
    + "What this run printed above was done; whether the step it was working on was saved is not known. Run this again with the same choices; if it stops the same way, tell the agent.";
}

/** [rev 3.56] The listing failed. Fixed words: Firebase's own may name an account. The caller adds what was (not) done. */
export class GalatAkun extends Error {}
const PESAN_AKUN_TAK_TERBACA = "The sign-in accounts could not be read from Firebase.";
const LAGI_ATAU_AGEN = "Run this again; if it keeps failing, tell the agent.";
/** daftarPengguna with fixed words on failure; `lalu` says what was or was not done. */
async function daftarAkun(auth, lalu) {
  let akun;
  try {
    akun = await daftarPengguna(auth);
  } catch {
    throw new GalatAkun(lalu ? `${PESAN_AKUN_TAK_TERBACA} ${lalu}` : PESAN_AKUN_TAK_TERBACA);
  }
  for (const u of akun) ingat(u.uid, u.email);
  return akun;
}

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

/**
 * The display name as it is stored. [rev 3.56] Characters that cannot be seen are removed, every kind of space becomes one
 * plain space, and an accent typed as its own character joins its letter. Refused: an empty or too long name, a name
 * without any letter or digit, and a letter that is not Latin (a look-alike of another alphabet cannot be told from the
 * Latin letter by eye, and the name is what tells two people apart). The message never repeats the name.
 */
export function rapikanNama(nama) {
  const bersih = String(nama ?? "")
    .replace(/\p{Cf}/gu, "") // zero-width and other format characters (before the spaces: U+FEFF counts as both)
    .replace(/[\s\p{Z}]+/gu, " ")
    .replace(/\p{C}/gu, "")
    .replace(/ {2,}/g, " ")
    .trim()
    .normalize("NFC");
  if (!bersih || bersih.length > 60) throw new Error("--nama must be 1 to 60 characters");
  if (!/[\p{L}\p{N}]/u.test(bersih)) throw new Error("--nama must hold at least one letter or digit");
  if (/(?!\p{Script=Latin})\p{L}/u.test(bersih)) {
    throw new Error("--nama may hold Latin letters only (a to z, with or without accents), beside digits, spaces and punctuation");
  }
  return bersih;
}

/**
 * [rev 3.56] What two names are compared by: their letters and digits only, without capitals and accents. Spaces,
 * punctuation (a straight or a curly apostrophe) and characters that cannot be seen do not make a name another name.
 */
export const kerangkaNama = (nama) =>
  String(nama ?? "").normalize("NFKD").toUpperCase().toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "");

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
  for (const x of r.rows) ingat(x.uid);
  return r.rows.map((x) => x.uid);
}
const pemilikPertama = async (klien, idToko) => (await pemilikUrut(klien, idToko))[0] ?? null;

/** The counts of a repair in one fixed sentence (never a name, a uid or the cause: the log is public). */
const pesanPerbaikan = ({ diperbaiki, gagal }) =>
  `The right to sign in was set for ${diperbaiki} member(s) but could not be set for ${gagal}.`;
const SARAN_GAGAL =
  "Run this again; if it keeps failing, disable that sign-in account in the Firebase console (Authentication, Users, the three dots, Disable account) and tell the agent.";
// [rev 3.56] never that advice for an owner's account: with the only owner's account disabled the setup run refuses, and the
// reader cannot tell which account is meant
const SARAN_GAGAL_PEMILIK =
  "This is about an owner's account: do NOT disable any sign-in account. Run this again; if it keeps failing, tell the agent.";
const saranGagal = (r) => (r.gagalPemilik > 0 ? SARAN_GAGAL_PEMILIK : SARAN_GAGAL);
/** [rev 3.56] A right that was taken away is never given back without saying so, whether the run ends well or not. */
const pesanKembali = (n) =>
  `The right to sign in of ${n} owner(s) had been taken away and was given back, because otherwise no owner of a store could sign in.`;
// [rev 3.56] a store that is left without an owner who can sign in is never passed over in silence
const PESAN_TAK_TERBACA_KEDUA =
  "The sign-in accounts could not be read a second time, so it was not checked that every store has an owner who can sign in.";
const pesanPerluAktif = (n) =>
  `${n} store(s) have no owner who can sign in, and no right was given back for them: the sign-in account of an owner of such a store is only disabled. Enable it in the Firebase console (Authentication, Users, the three dots, Enable account), then run this again.`;
const pesanBuntu = (n) =>
  `${n} store(s) have no owner who can sign in, and this run cannot change that: every owner's sign-in account there is gone, or is disabled with the right to sign in taken away. Tell the agent.`;

/**
 * [rev 3.56] Sets the right to sign in for every enabled account that the database knows as an active user with an active
 * membership and whose right was NEVER set. A run that saved a member and then lost its connection (or was cancelled)
 * leaves that state, and no later run found the account again, because it was no longer new.
 * Left alone: a disabled account, a switched-off member, an account the database does not know, and an account whose
 * claim is there with any value but true: taken away on purpose (`pengguna.mjs klaim --cabut` stores false), or a value no
 * tool here writes. Each account is read again just before it is set (aturKlaimBilaBelum), so a removal made after `akun`
 * was read is not undone. One account that cannot be set does not stop the others: it is counted in `gagal` (and in
 * `gagalPemilik` when it is an owner's), and the caller decides what that means.
 * @param {import("firebase-admin/auth").Auth} auth
 * @param {import("pg").Client} klien
 * @param {Awaited<ReturnType<typeof daftarPengguna>>} akun
 * @returns {Promise<{ diperbaiki: number, gagal: number, gagalPemilik: number }>}
 */
export async function perbaikiKlaim(auth, klien, akun) {
  const anggota = new Map((await klien.query(`SELECT p.uid,
      EXISTS (SELECT 1 FROM keanggotaan_toko k WHERE k.pengguna_uid = p.uid AND k.aktif AND k.peran = 'pemilik') AS pemilik
    FROM pengguna p
    WHERE p.aktif AND EXISTS (SELECT 1 FROM keanggotaan_toko k WHERE k.pengguna_uid = p.uid AND k.aktif)`)).rows.map((r) => [r.uid, r.pemilik]));
  let diperbaiki = 0;
  let gagal = 0;
  let gagalPemilik = 0;
  for (const u of akun) {
    if (u.nonaktif || !u.belum || !anggota.has(u.uid)) continue;
    try {
      if (await aturKlaimBilaBelum(auth, u.uid)) diperbaiki += 1;
    } catch {
      gagal += 1; // the cause may name the account: never repeated
      if (anggota.get(u.uid)) gagalPemilik += 1;
    }
  }
  return { diperbaiki, gagal, gagalPemilik };
}

/**
 * [rev 3.56] The way back in. A store whose EVERY owner is shut out (no owner with an enabled sign-in account and the right)
 * is looked at, in this order:
 *  1. it has an enabled owner whose right was NEVER set: nothing here. The repair above tried that owner, and its failure is
 *     told by the caller; the next run tries again. Nobody else's right is given back for the store meanwhile.
 *  2. it has an owner whose account is only DISABLED (the right in place, or never set): nothing is given back, because
 *     enabling that account in the console is the way in that gives nobody access who was removed (`perluAktif`).
 *  3. otherwise the first of `urut` who owns the store, has an enabled account and whose right was taken away (or holds a
 *     value no tool here writes) gets the right back (`dikembalikan`).
 *  4. no such owner: every owner's account is gone, or disabled with the right taken away (`buntu`).
 * A store with an owner who can sign in is left alone, so a right taken away on purpose stays away while somebody else can
 * run the store. When the accounts cannot be read again, nothing is looked at and `takTerbaca` says so.
 * @param {string[]} urut the owners, in the order of pemilikUrut
 * @returns {Promise<{ dikembalikan: number, gagal: number, perluAktif: number, buntu: number, takTerbaca: boolean }>}
 */
async function bukaJalanPemilik(auth, klien, urut) {
  const hasil = { dikembalikan: 0, gagal: 0, perluAktif: 0, buntu: 0, takTerbaca: false };
  let akun;
  try {
    akun = new Map((await daftarAkun(auth)).map((u) => [u.uid, u])); // read again: the repair may have set some
  } catch (err) {
    if (!(err instanceof GalatAkun)) throw err;
    return { ...hasil, takTerbaca: true };
  }
  const bisa = new Set(urut.filter((uid) => akun.has(uid) && !akun.get(uid).nonaktif && akun.get(uid)[KLAIM]));
  const milik = (await klien.query(`SELECT k.toko_id, k.pengguna_uid AS uid FROM keanggotaan_toko k
    JOIN pengguna p ON p.uid = k.pengguna_uid JOIN toko t ON t.id = k.toko_id
    WHERE k.peran = 'pemilik' AND k.aktif AND p.aktif ORDER BY t.kode`)).rows;
  const dicoba = new Set();
  for (const toko of new Set(milik.map((m) => m.toko_id))) {
    const pemilik = urut.filter((uid) => milik.some((m) => m.toko_id === toko && m.uid === uid));
    if (pemilik.some((uid) => bisa.has(uid))) continue;
    const ada = pemilik.filter((x) => akun.has(x));
    const hidup = ada.filter((x) => !akun.get(x).nonaktif);
    if (hidup.some((x) => akun.get(x).belum)) continue; // 1
    if (ada.some((x) => akun.get(x).nonaktif && (akun.get(x)[KLAIM] || akun.get(x).belum))) { // 2
      hasil.perluAktif += 1;
      continue;
    }
    if (hidup.length === 0) { // 4
      hasil.buntu += 1;
      continue;
    }
    const uid = hidup.find((x) => !dicoba.has(x)); // 3
    if (!uid) continue; // every enabled owner here was tried for another store and failed: counted there, once
    dicoba.add(uid);
    try {
      await aturKlaim(auth, uid, true);
      bisa.add(uid);
      hasil.dikembalikan += 1;
    } catch {
      hasil.gagal += 1; // the cause may name the account: never repeated
    }
  }
  return hasil;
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
 * On a database that is already set up nothing in the database is changed. [rev 3.56] Only the right to sign in is looked
 * at: it is set for every member, owners included, for whom it was never set (perbaikiKlaim), and a store whose every owner
 * is shut out gets it back for one owner (bukaJalanPemilik). An owner whose right is in place is not written again, and a
 * right taken away on purpose stays away while another owner of the store can sign in, or could after their account is
 * enabled in the console. The run ends with an error while a store has no owner who can sign in.
 * @param {{ auth: import("firebase-admin/auth").Auth, klien: import("pg").Client, nama: string, tahap: string }} o
 * @returns {Promise<{ baru: boolean, diperbaiki?: number, dikembalikan?: number }>}
 */
export async function pasangProduksi({ auth, klien, nama, tahap }) {
  const namaBersih = rapikanNama(nama);
  if (!TAHAP.includes(tahap)) throw new Error(`--tahap must be one of ${TAHAP.join(", ")}`);
  const akun = await daftarAkun(auth, `Nothing was changed. ${LAGI_ATAU_AGEN}`);
  if (await sudahDipasang(klien)) {
    const semua = await pemilikUrut(klien, []);
    if (semua.length === 0) throw new Error("Production is already set up, with no active owner. Nothing was changed. Tell the agent.");
    // [rev 3.56] one disabled owner account must not stop the others: any owner with an enabled account will do
    if (!semua.some((x) => akun.some((u) => u.uid === x && !u.nonaktif))) {
      throw new Error("Production is already set up, but no owner's sign-in account exists and is enabled. Nothing was changed. Tell the agent.");
    }
    const r = await perbaikiKlaim(auth, klien, akun);
    const jalan = await bukaJalanPemilik(auth, klien, semua);
    const takBisa = r.gagal > 0 || jalan.gagal > 0; // a right could not be set
    if (takBisa || jalan.takTerbaca || jalan.perluAktif > 0 || jalan.buntu > 0) {
      // [rev 3.56] everything that was done is told too, in counts: the run ends with an error, and this is all it prints
      const pemilik = r.gagalPemilik > 0 || jalan.gagal > 0;
      const bagian = [`Production is already set up${pemilik ? ", but an owner's right to sign in could not be set" : ""}.`];
      if (r.gagal > 0 || r.diperbaiki > 0) bagian.push(pesanPerbaikan(r));
      if (jalan.dikembalikan > 0) bagian.push(pesanKembali(jalan.dikembalikan));
      if (jalan.takTerbaca) bagian.push(takBisa ? PESAN_TAK_TERBACA_KEDUA : `${PESAN_TAK_TERBACA_KEDUA} Run this again.`);
      if (jalan.perluAktif > 0) bagian.push(pesanPerluAktif(jalan.perluAktif));
      if (jalan.buntu > 0) bagian.push(pesanBuntu(jalan.buntu));
      if (takBisa) bagian.push(pemilik ? SARAN_GAGAL_PEMILIK : SARAN_GAGAL);
      throw new Error(bagian.join(" "));
    }
    return { baru: false, diperbaiki: r.diperbaiki, dikembalikan: jalan.dikembalikan };
  }
  const uid = pilihAkun(akun, "produksi");
  // [rev 3.56] (k7A-2) After an emptying without the staff put back, the database knows nobody, and the account that is enabled may
  // be one that was shut out on purpose (klaim --cabut) while the owner's own is the disabled one. The mark on the account is all
  // that is left to tell them apart: only an account that never carried one (new) or that may sign in becomes the owner. A right
  // that was taken away is never given back without saying so.
  const terpilih = akun.find((u) => u.uid === uid);
  if (!terpilih?.belum && !terpilih?.[KLAIM]) throw new Error(PESAN_AKUN_DICABUT);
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
 * --tambah-anggota: the ONE new sign-in account (enabled, with an e-mail, no pengguna row, no mark of the right to sign in)
 * becomes a member with one role.
 * @param {{ auth: import("firebase-admin/auth").Auth, klien: import("pg").Client, nama: string, peran: string, toko: string }} o
 * [rev 3.56] First the right to sign in is set for members who lack it (perbaikiKlaim). A run that repaired anybody ends
 * well and adds NOBODY (`toko` null), whatever new account is there; the next run adds the next person.
 * [rev 3.56] Then the name: when a member already has it (kerangkaNama), nobody is added either. The run ends well
 * (`senama` true) only for a true retry: that member can sign in, has exactly the chosen role in exactly the chosen stores,
 * and no enabled new account is waiting. Otherwise it is refused, with words that say which case it is.
 * @returns {Promise<{ toko: string[] | null, menunggu: number, diperbaiki: number, senama: boolean }>} the stores (null: nobody was
 *   added), how many new accounts are not members yet (after an add: the disabled ones), how many members got their right to
 *   sign in, and whether nobody was added because the name is a member's already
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

  const orang = (await klien.query(`SELECT p.uid, p.nama, (p.aktif AND EXISTS (SELECT 1 FROM keanggotaan_toko k WHERE k.pengguna_uid = p.uid AND k.aktif)) AS anggota,
      COALESCE((SELECT jsonb_object_agg(t.kode, k.peran) FROM keanggotaan_toko k JOIN toko t ON t.id = k.toko_id
                WHERE k.pengguna_uid = p.uid AND k.aktif), '{}'::jsonb) AS peran
    FROM pengguna p`)).rows;
  for (const p of orang) ingat(p.uid);
  const kenal = new Set(orang.map((p) => p.uid));
  const akun = await daftarAkun(auth, `Nobody was added. ${LAGI_ATAU_AGEN}`);
  // [rev 3.56] new = no row AND no mark of the right in any state. An account with a mark was a member before (an emptying
  // removes the rows, never the mark), was made by `pengguna.mjs buat`, or had its right taken away: nobody chose it in THIS
  // run, so it never gets the name and role typed here. `bekas` counts the enabled ones, for the refusal's words only.
  const tanpaBaris = akun.filter((u) => u.email && !kenal.has(u.uid));
  const baru = tanpaBaris.filter((u) => u.belum);
  const bekas = tanpaBaris.filter((u) => !u.belum && !u.nonaktif).length;
  const calon = baru.filter((u) => !u.nonaktif);
  // [rev 3.56] Repair first, and a run that repaired anybody adds NOBODY: the retry "with the same choices" after a
  // member was saved without the right must never give that name and role to the next person's account, which may have
  // been added in the console meanwhile. While a right is missing and cannot be set, nobody is added either.
  const r = await perbaikiKlaim(auth, klien, akun);
  if (r.gagal > 0) throw new Error(`${pesanPerbaikan(r)} Nobody was added. ${saranGagal(r)}`);
  if (r.diperbaiki > 0) return { toko: null, menunggu: baru.length, diperbaiki: r.diperbaiki, senama: false };
  // [rev 3.56] The name ties a run to a person (see the header). The guard above works only while the first person's right
  // is still missing when the retry starts; the right may have been set after all (its answer was lost), set by another
  // run in between, or the account disabled. With a member of this name already there, the "one new account" is somebody
  // else's: nobody is added. Every user row counts, switched off or not.
  const kerangka = kerangkaNama(namaBersih);
  const senama = orang.filter((p) => kerangkaNama(p.nama) === kerangka);
  if (senama.length > 0) {
    if (!senama.every((x) => x.anggota && akun.some((u) => u.uid === x.uid && !u.nonaktif && u[KLAIM]))) {
      throw new Error("A member with this name already exists, but cannot sign in to the app: the sign-in account is disabled or gone, the right to sign in was taken away, or the member is switched off. Nobody was added. For the same person, tell the agent. For another person, run this again with a name that tells them apart.");
    }
    // [rev 3.56] a green run must mean "nothing more is needed": only the same role in the same stores is a retry ...
    const sama = (x) => Object.keys(x.peran).length === kode.length && kode.every((kd) => x.peran[kd] === peran);
    if (!senama.some(sama)) {
      throw new Error("A member with this name already exists and can sign in, but with another role or store than chosen here. Nobody was added and nothing was changed. To change that member's role or store, tell the agent. For another person, run this again with a name that tells them apart.");
    }
    // ... and only while no new account waits: otherwise the owner may take the green run for "that account was added"
    if (calon.length > 0) {
      throw new Error("A member with this name already exists and can sign in, with the chosen role and store: for that person nothing more is needed. But a new sign-in account is waiting, and nobody was added to it in this run. For another person, run this again with that person's own name (two people need names that tell them apart).");
    }
    return { toko: null, menunggu: baru.length, diperbaiki: 0, senama: true };
  }
  if (calon.length > 1) throw new Error(pesanBanyakAkunBaru(calon.length));
  if (calon.length === 0) throw new Error(bekas > 0 ? `${PESAN_TIDAK_ADA_AKUN_BARU} ${pesanAkunBekas(bekas)}` : PESAN_TIDAK_ADA_AKUN_BARU);
  const { uid } = calon[0];

  await dalamTransaksi(klien, async () => {
    // [rev 3.56] still new HERE: simpan_pengguna on a uid that has a row renames that member. The row list above was read
    // before the accounts; another run may have added this very account meanwhile (the workflows run one at a time, a
    // run by hand need not)
    if ((await klien.query("SELECT 1 FROM pengguna WHERE uid = $1", [uid])).rowCount > 0) {
      throw new Error("The new sign-in account became a member in another run while this one was working. Nobody was added in this run. Run this again.");
    }
    await aksiPipa(klien, "simpan_pengguna", pemilik, tujuan[0].id, { versi: 1, uid, nama: namaBersih });
    for (const t of tujuan) await aksiPipa(klien, "ubah_keanggotaan", pemilik, t.id, { versi: 1, pengguna_uid: uid, peran });
  });
  try {
    await aturKlaim(auth, uid, true);
  } catch {
    // [rev 3.56] the next run sets it (perbaikiKlaim) and adds nobody twice: the account is no longer new, and its name is taken
    throw new Error("The member was saved, but the right to sign in could not be set. Run this again with the same choices (the same name): it only sets that right and adds nobody twice.");
  }
  return { toko: tujuan.map((t) => t.kode), menunggu: baru.length - 1, diperbaiki: 0, senama: false };
}

/**
 * Makes every enabled e-mail account without a pengguna row a kasir of every store. The rows are all or nothing per run.
 * [rev 3.56] Left out (`dilewati`): an account whose right to sign in was taken away on purpose, or holds a value no tool here
 * writes. This is a bulk step, and nobody chose that account: after --atur-ulang emptied the member list the mark on the
 * account is all that is left of the removal. Left out too: the uids in `lewati`, the members who were switched off in the
 * app before --atur-ulang emptied the list (aturUlang remembers them; their accounts carry no mark of that).
 * A right that cannot be set is counted (`gagal`), not thrown: the rows are saved. A listing that fails throws GalatAkun
 * before anything is written.
 * @returns {Promise<{ baru: number, gagal: number, dilewati: number }>} how many were added, for how many of them the right to
 *   sign in could not be set, and how many accounts were left out
 */
export async function tambahKasir({ auth, klien, uidPemilik, toko, lewati = [] }) {
  const kenal = new Set((await klien.query("SELECT uid FROM pengguna")).rows.map((r) => r.uid));
  const tinggal = new Set(lewati);
  const calon = (await daftarAkun(auth)).filter((u) => !u.nonaktif && u.email && !kenal.has(u.uid));
  const baru = calon.filter((u) => (u[KLAIM] || u.belum) && !tinggal.has(u.uid));
  const dilewati = calon.length - baru.length;
  if (baru.length === 0) return { baru: 0, gagal: 0, dilewati };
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
    if (u[KLAIM]) continue; // in place already (the cashiers made again after --atur-ulang): nothing to write
    try {
      await aturKlaimBilaBelum(auth, u.uid);
    } catch {
      gagal += 1; // [rev 3.56] the cause may name the account: never repeated; the next run sets it (perbaikiKlaim)
    }
  }
  return { baru: baru.length, gagal, dilewati };
}

/**
 * @param {{ auth: import("firebase-admin/auth").Auth, klien: import("pg").Client, nama: string, kasir?: boolean, uidTetap?: string | null,
 *           lewati?: string[], salinanSatu?: boolean,
 *           muatContoh?: null | ((klien: import("pg").Client, o: { uid: string, toko: Record<string, string> }) => Promise<any>) }} o
 * @returns {Promise<{ baru: boolean, toko: string[], contoh: any, kasirBaru: number | null, kasirGagal: number, kasirDilewati: number,
 *   diperbaiki: number, gagal: number, dikembalikan: boolean }>} `baru` false: the database was set up before
 * [rev 3.56] A right to sign in that cannot be set for a MEMBER stops nothing: the settings, the sample data and the cashiers
 * are done all the same, and only then the call throws, with fixed words and the same result on the error as `hasil`, so the
 * command line can tell what was done. The owner's own right failing stops the run at once (fixed words too): the next run
 * finishes the setup.
 */
export async function pasang({ auth, klien, nama, muatContoh = null, kasir = false, salinanSatu = false, uidTetap = null, lewati = [] }) {
  // after --atur-ulang the name is the one remembered from this database: it is not judged again (the copy is empty by now)
  const namaBersih = uidTetap ? String(nama ?? "").trim() || "Pemilik" : rapikanNama(nama);
  const sudah = await sudahDipasang(klien);
  // [rev 3.56] fixed words when the accounts cannot be listed; after --atur-ulang they say what state the copy is in
  const akun = await daftarAkun(auth, uidTetap
    ? "The practice copy was emptied and has its owner and fresh stores again, but the rest of the setup was not done. Run this again WITHOUT atur_ulang (tick tambah_kasir if the other accounts should be cashiers again)."
    : `Nothing was changed. ${LAGI_ATAU_AGEN}`);
  ingat(uidTetap);
  let uid;
  if (sudah) {
    // set up before: the owner is the active pemilik of the stores; anything else is not for this tool
    const p = await klien.query("SELECT DISTINCT pengguna_uid AS uid FROM keanggotaan_toko WHERE peran = 'pemilik' AND aktif");
    if (p.rows.length !== 1) throw new Error("The database is already set up, with no single owner. Nothing was changed. Tell the agent.");
    uid = p.rows[0].uid;
    ingat(uid);
    if (!akun.some((u) => u.uid === uid && !u.nonaktif)) {
      throw new Error("The database is already set up, but its owner's sign-in account no longer exists or is disabled. Nothing was changed. Tell the agent.");
    }
  } else {
    // after --atur-ulang the owner is the one remembered before emptying, never a new pick
    uid = uidTetap ?? pilihAkun(akun);
    await pasangPemilik(klien, uid, namaBersih);
  }
  // the claim every operation's @auth asks for. [rev 3.56] Written only when it is not in place. This database has ONE owner, so
  // a right that was taken away comes back here (there is no other way in), and the run says so.
  const milik = akun.find((u) => u.uid === uid);
  let dikembalikan = false;
  if (!milik?.[KLAIM]) {
    try {
      await aturKlaim(auth, uid, true);
    } catch {
      // the cause may name the account: never repeated (the practice workflow's log is public too)
      const lagi = uidTetap ? " WITHOUT atur_ulang (the practice copy is emptied already; tick tambah_kasir if the other accounts should be cashiers again)" : "";
      throw new Error(`The owner and the stores are saved, but the owner's right to sign in could not be set. Run this again${lagi}: it sets that right and finishes the setup. If it keeps failing, tell the agent.`);
    }
    dikembalikan = milik ? !milik.belum : false;
  }
  // [rev 3.56] and that of every member who was saved by an earlier run that was cut off before the right was set
  const r = await perbaikiKlaim(auth, klien, akun.filter((u) => u.uid !== uid));
  const t = await klien.query("SELECT id, kode FROM toko ORDER BY kode");
  const toko = Object.fromEntries(t.rows.map((r) => [r.kode, r.id]));
  // [rev 3.17] the practice stores take cash + transfer on one nota (decision 287); setting it again changes nothing
  for (const id of Object.values(toko)) await aksiPipa(klien, "simpan_toko", uid, id, { versi: 1, bayar_campur_boleh: true });
  // [rev 3.18] --salinan-satu: one printed copy per document (decision 288), for practice stores made when the default was two
  if (salinanSatu) for (const id of Object.values(toko)) await aksiPipa(klien, "simpan_toko", uid, id, { versi: 1, salinan_cetak: 1 });
  const contoh = muatContoh ? await muatContoh(klien, { uid, toko }) : null;
  // [rev 3.56] the cashier step reads the accounts again; when that fails, everything above is done and is told all the same
  let k = null;
  let kasirTakTerbaca = false;
  if (kasir) {
    try {
      k = await tambahKasir({ auth, klien, uidPemilik: uid, toko, lewati });
    } catch (err) {
      if (!(err instanceof GalatAkun)) throw err;
      kasirTakTerbaca = true;
    }
  }
  const hasil = { baru: !sudah, toko: Object.keys(toko), contoh, kasirBaru: k ? k.baru : null, kasirGagal: k?.gagal ?? 0, kasirDilewati: k?.dilewati ?? 0,
    diperbaiki: r.diperbaiki, gagal: r.gagal, dikembalikan };
  const masalah = [];
  if (kasirTakTerbaca) {
    masalah.push(`The sign-in accounts could not be read from Firebase a second time, so no cashier was added. Run this again${uidTetap ? " WITHOUT atur_ulang and with tambah_kasir ticked" : ""}: it adds the cashiers. If it keeps failing, tell the agent.`);
  }
  if (r.gagal > 0) masalah.push(`${pesanPerbaikan(r)} ${saranGagal(r)}`);
  if (hasil.kasirGagal > 0) masalah.push(`${hasil.kasirBaru} cashier(s) were saved, but the right to sign in could not be set for ${hasil.kasirGagal}. Run this again: it only sets that right.`);
  if (masalah.length > 0) throw Object.assign(new Error(masalah.join(" ")), { hasil });
  return hasil;
}

/**
 * --atur-ulang: remembers the owner and whether cashiers existed, then empties the practice copy (kosongkan).
 * Refused, with nothing removed, when the word is not KOSONGKAN, when there is no single active owner, or when that
 * owner's sign-in account no longer exists or is disabled.
 * [rev 3.56] It also remembers who was switched off in the app (`dimatikan`: a user switched off, or without any active
 * membership): the emptying removes every trace of that from the database, and the cashier step must not bring them back.
 * @param {{ auth: import("firebase-admin/auth").Auth, klien: import("pg").Client, lingkungan: string, kata: string }} o
 * @returns {Promise<{ uid: string, nama: string, kasirAda: boolean, dimatikan: string[] }>}
 */
export async function aturUlang({ auth, klien, lingkungan, kata }) {
  if (lingkungan === "produksi") throw new Error("--atur-ulang is for the practice copy only");
  if (kata !== KATA_KONFIRMASI) throw new Error(`--atur-ulang needs --ketik-kata ${KATA_KONFIRMASI}. Nothing was removed.`);
  const p = await klien.query(`SELECT DISTINCT k.pengguna_uid AS uid, g.nama FROM keanggotaan_toko k
    JOIN pengguna g ON g.uid = k.pengguna_uid WHERE k.peran = 'pemilik' AND k.aktif`);
  if (p.rows.length !== 1) throw new Error("The practice copy has no single owner, so it cannot be started again safely. Nothing was removed. Tell the agent.");
  const { uid, nama } = p.rows[0];
  ingat(uid);
  const akun = await daftarAkun(auth, `Nothing was removed. ${LAGI_ATAU_AGEN}`);
  if (!akun.some((u) => u.uid === uid && !u.nonaktif)) {
    throw new Error("The owner's sign-in account no longer exists or is disabled. Nothing was removed. Tell the agent.");
  }
  const kasirAda = (await klien.query("SELECT count(*)::int AS n FROM keanggotaan_toko WHERE peran <> 'pemilik' AND aktif")).rows[0].n > 0;
  const dimatikan = (await klien.query(`SELECT p.uid FROM pengguna p
    WHERE NOT p.aktif OR NOT EXISTS (SELECT 1 FROM keanggotaan_toko k WHERE k.pengguna_uid = p.uid AND k.aktif) ORDER BY p.uid`)).rows.map((x) => x.uid);
  // [owner 13 Dec 2026] emptying and the owner's pasang_awal are ONE transaction: a failure in between can never leave a
  // database with no owner. The practice copy may hold nota dated 2027 (its clock moves on), so that guard is skipped here.
  await kosongkan(klien, { lingkungan, abaikanNotaNyata: true, sebelumCommit: (k) => pasangPemilik(k, uid, nama.trim()) });
  return { uid, nama, kasirAda, dimatikan };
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
 * [rev 3.56] Whatever stops the run leaves through pesanLog: no account's e-mail or uid in the words that are thrown.
 * @param {string[]} argv
 * @param {{ env?: NodeJS.ProcessEnv, auth?: any, cetak?: (baris: string) => void }} [o]
 */
export async function utama(argv, o = {}) {
  dikenal.clear();
  try {
    return await jalankan(argv, o);
  } catch (err) {
    // [rev 3.56] the last net before the public log (see pesanLog)
    const pesan = pesanLog(err);
    if (err instanceof Error && pesan === err.message) throw err;
    throw new Error(pesan);
  }
}

async function jalankan(argv, { env = process.env, auth: authLuar = null, cetak = console.log } = {}) {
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
      } else if (h.senama) {
        cetak("A member with this name already exists and can sign in to the app. So nobody was added in this run: for the same person nothing more is needed.");
        cetak("For another person with the same name, run this again with a name that tells them apart.");
        cetak(`New sign-in accounts that are not members yet: ${h.menunggu}.`);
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
        cetak("Production was already set up. Nothing in the database was changed.");
        if (h.diperbaiki > 0) cetak(`The right to sign in was set for ${h.diperbaiki} member(s) who lacked it.`);
        if (h.dikembalikan > 0) cetak(pesanKembali(h.dikembalikan));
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
    let h;
    let galat = null;
    try {
      h = await pasang({ auth, klien, nama: ulang?.nama ?? namaDiketik ?? "Pemilik", muatContoh, kasir: a["tambah-kasir"] || (ulang?.kasirAda ?? false),
        salinanSatu: a["salinan-satu"], uidTetap: ulang?.uid ?? null, lewati: ulang?.dimatikan ?? [] });
    } catch (err) {
      // [rev 3.56] a member's right that could not be set, or a cashier step that could not read the accounts, stopped nothing:
      // what WAS done is told first, then the run ends with the error
      if (!err?.hasil) throw err;
      h = err.hasil;
      galat = err;
    }
    cetak(`pasang-awal on ${label}:`);
    cetak(h.baru || ulang ? `  owner and stores created: ${h.toko.join(", ")}` : `  already set up before (stores ${h.toko.join(", ")})`);
    if (h.dikembalikan) cetak("  the owner's right to sign in had been taken away and was given back: this database has no other owner");
    if (h.contoh?.dasar) cetak(`  no sample items (--tanpa-contoh); practice settings set: tax rows added ${h.contoh.dasar.pajak}, Toko kedua Stok minus Blokir`);
    else if (h.contoh) cetak(h.contoh.dilewati ? "  sample data: items already exist, nothing loaded" : `  sample data loaded: ${JSON.stringify(h.contoh)}`);
    if (h.kasirBaru !== null) cetak(`  cashier accounts added: ${h.kasirBaru}`);
    if (h.kasirDilewati > 0) cetak(`  left out: ${h.kasirDilewati} account(s): the right to sign in was taken away, or the member was switched off in the app before this copy was started again. To let such a person in again, delete that sign-in account in the Firebase console, add it again, then use the one-member step.`);
    if (h.diperbaiki > 0) cetak(`  right to sign in set for ${h.diperbaiki} member(s) who lacked it`);
    cetak("  The owner can now sign in to the practice app with the e-mail and password they typed in the Firebase console.");
    if (galat) throw galat;
    return 0;
  } finally {
    await tutup();
  }
}

if (adalahSkripUtama(import.meta.url)) {
  // [rev 3.56] (k7A-5) the last net under the last net: an error raised outside every promise (pesanTakTerduga)
  process.on("uncaughtException", (err) => {
    console.error(`pasang-awal: ${pesanTakTerduga(err)}`);
    process.exit(1);
  });
  utama(process.argv.slice(2)).then(
    (kode) => process.exit(kode),
    (err) => {
      console.error(`pasang-awal: ${err instanceof Error ? err.message : err}`);
      process.exit(1);
    },
  );
}
