#!/usr/bin/env node
// The owner's user tool (spec 7.1): Firebase Authentication accounts through the Admin SDK, with the
// custom claim pos_anggota: true that every SQL Connect operation's @auth and the server functions require.
// Account creation by users is off in Firebase Authentication, so this tool is the only way in.
//
//   node tools/pengguna.mjs buat --email <e> --nama <n>                 create an account with the claim; prints its uid
//   node tools/pengguna.mjs klaim --uid <uid> [--cabut]                  set the claim of an account, or take it away
//                                                                       ([rev 3.56] --cabut stores pos_anggota: false, a mark
//                                                                       the setup tools respect: see below)
//   node tools/pengguna.mjs daftar                                       list accounts: uid, email, claim, disabled
//   options: --proyek <project id> (default GCLOUD_PROJECT); with FIREBASE_AUTH_EMULATOR_HOST set the
//            Admin SDK talks to the Auth emulator (tools/emu.mjs jalankan -- node tools/pengguna.mjs ...)
//
// [rev 3.56] A right taken away with --cabut comes back in two ways only: this command, and the setup run when otherwise NO
// owner of a store could sign in and no disabled owner's account could simply be enabled (it says so). No repair of missing
// rights, no bulk step (--tambah-kasir, --atur-ulang) and no one-member step gives it back: pasang-awal.mjs --tambah-anggota
// takes NEW accounts only (no member row and no mark of the right in any state). An account made with `buat` carries the
// mark from the start, so that step never picks it either: its row and memberships are written as said below.
// [Builder decision] The tool touches only Authentication. The database user row and the memberships are
// written by actions: simpan_pengguna (jalur S or T) with the uid printed here, then ubah_keanggotaan.
// A user without a pengguna row or a membership gets PENGGUNA_TIDAK_DIKENAL / BUKAN_ANGGOTA from every
// action, whatever the claim says.
// [Builder decision] The password is never a command-line argument (shell history, the process list, CI
// logs). By default a random password is set and not printed: the user signs in after a password reset
// ("Lupa sandi" on the sign-in screen sends Firebase's reset e-mail), or by phone in the PIN phase. Only
// where a known first password is needed (the emulator, a rehearsal) it is read from the environment
// variable POS_SANDI, which is never echoed.
import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { adalahSkripUtama } from "./lib/koneksi.mjs";

export const KLAIM = "pos_anggota";

/** @param {import("firebase-admin/auth").Auth} auth */
export async function buatPengguna(auth, { email, nama, sandi }) {
  if (!email || !nama) throw new Error("buat needs --email and --nama");
  const u = await auth.createUser({
    email,
    displayName: nama,
    password: sandi ?? randomBytes(24).toString("base64url"),
    emailVerified: false,
    disabled: false,
  });
  await auth.setCustomUserClaims(u.uid, { [KLAIM]: true });
  return u.uid;
}

/**
 * Sets the claim or takes it away, keeping any other custom claim.
 * [rev 3.56] Taking it away stores `false`, not nothing: every check asks for exactly `true`, so the account is shut out
 * all the same, and the setup tools can tell "taken away on purpose" (false: left alone) from "never set, a run was cut
 * off" (absent: repaired by perbaikiKlaim in pasang-awal.mjs).
 */
export async function aturKlaim(auth, uid, ada = true) {
  if (!uid) throw new Error("klaim needs --uid");
  const u = await auth.getUser(uid);
  const klaim = { ...(u.customClaims ?? {}), [KLAIM]: ada === true };
  await auth.setCustomUserClaims(uid, klaim);
  // a removed claim takes effect when the device's ID token is next refreshed (at most an hour);
  // revoking the refresh tokens forces a new sign-in
  if (!ada) await auth.revokeRefreshTokens(uid);
}

/**
 * [rev 3.56] Sets the claim only where it was NEVER set (the key is not there), keeping any other custom claim. The account is
 * read again just before: a removal made a moment ago (klaim --cabut by somebody else), or an account disabled meanwhile, is
 * not undone by a repair that read its list earlier.
 * @returns {Promise<boolean>} whether the claim was set
 */
export async function aturKlaimBilaBelum(auth, uid) {
  const u = await auth.getUser(uid);
  const klaim = u.customClaims ?? {};
  if (u.disabled === true || Object.hasOwn(klaim, KLAIM)) return false;
  await auth.setCustomUserClaims(uid, { ...klaim, [KLAIM]: true });
  return true;
}

/**
 * Every sign-in account. The claim is one of three things: `pos_anggota` (exactly true: the account may sign in), `belum`
 * (the key is not there: never set, so a setup run that was cut off may set it), or anything else (`dicabut` for the false
 * that klaim --cabut stores; a value no tool here writes counts the same: it lets nobody in and no repair touches it).
 */
export async function daftarPengguna(auth) {
  const hasil = [];
  let halaman;
  do {
    const r = await auth.listUsers(1000, halaman);
    for (const u of r.users) {
      const klaim = u.customClaims ?? {};
      hasil.push({ uid: u.uid, email: u.email ?? null, nama: u.displayName ?? null,
        [KLAIM]: klaim[KLAIM] === true, dicabut: klaim[KLAIM] === false, belum: !Object.hasOwn(klaim, KLAIM), nonaktif: u.disabled });
    }
    halaman = r.pageToken;
  } while (halaman);
  return hasil;
}

async function utama() {
  const { values: arg, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      email: { type: "string" },
      nama: { type: "string" },
      uid: { type: "string" },
      cabut: { type: "boolean", default: false },
      proyek: { type: "string" },
    },
    strict: true,
  });
  const projectId = arg.proyek ?? process.env.GCLOUD_PROJECT ?? process.env.POS_PROYEK_EMU;
  const auth = getAuth(initializeApp(projectId ? { projectId } : undefined));
  switch (positionals[0]) {
    case "buat":
      console.log(await buatPengguna(auth, { email: arg.email, nama: arg.nama, sandi: process.env.POS_SANDI || undefined }));
      return 0;
    case "klaim":
      await aturKlaim(auth, arg.uid, !arg.cabut);
      console.log(`${arg.uid}: ${KLAIM} ${arg.cabut ? "taken away (no repair by the setup tools gives it back; this command without --cabut does)" : "set"}`);
      return 0;
    case "daftar":
      console.log(JSON.stringify(await daftarPengguna(auth), null, 2));
      return 0;
    default:
      throw new Error("usage: node tools/pengguna.mjs buat|klaim|daftar [options]");
  }
}

if (adalahSkripUtama(import.meta.url)) {
  utama().then(
    (kode) => process.exit(kode),
    (err) => {
      console.error(`pengguna: ${err instanceof Error ? err.message : err}`);
      process.exit(1);
    },
  );
}
