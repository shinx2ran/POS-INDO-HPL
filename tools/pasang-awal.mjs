#!/usr/bin/env node
// First setup of the PRACTICE copy (spec 4.5 "pasang_awal", 7.1, 11.2 step 1): makes the one sign-in account
// the owner added in the Firebase console the owner (pemilik) of both stores, and loads invented sample data.
//
//   node tools/pasang-awal.mjs --cloud --lingkungan latihan [--nama "Pemilik"] [--tanpa-contoh] [--tambah-kasir] [--salinan-satu]
//   node tools/pasang-awal.mjs --cloud --lingkungan latihan --atur-ulang --ketik-kata KOSONGKAN [same options]
//   node tools/pasang-awal.mjs --url <pg url> --lingkungan lokal       (tests; Auth emulator through
//                                                                       FIREBASE_AUTH_EMULATOR_HOST)
//
// [Builder decision] The repository and its Actions logs are public, so this tool takes NO e-mail address and
// prints none, and no uid either. The owner adds their own account in the Firebase console (Authentication ->
// Users -> Add user), typing the e-mail and a password only they know. The tool then accepts the project only
// when it holds EXACTLY ONE enabled account with an e-mail: that account becomes the owner. Zero accounts, or
// more than one, is refused with nothing written.
// [Builder decision] Practice only for now. Production needs the real store identity (names, NPWP, address),
// which must not sit in a public repository; that path is built with the owner-only store settings screen.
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
import { aturKlaim, daftarPengguna } from "./pengguna.mjs";
import { KATA_KONFIRMASI, kosongkan } from "./lib/kosongkan.mjs";

/** The two practice stores. Invented names; the nota header says plainly that it is not a real nota. */
export const TOKO_LATIHAN = [
  { kode: "CV", nama: "CV Latihan", nama_nota: "LATIHAN - BUKAN NOTA ASLI", awalan_nota: "CV", mulai_jual: "2026-12-01" },
  { kode: "TOKO2", nama: "Toko Kedua Latihan", nama_nota: "LATIHAN - BUKAN NOTA ASLI", awalan_nota: "TD", mulai_jual: "2026-12-01" },
];

export const PESAN_TIDAK_ADA_AKUN =
  "No sign-in account exists yet. Add yours first: Firebase console -> the practice project -> Authentication -> Users -> Add user (your e-mail and a password only you know). Then run this again.";
export const PESAN_BANYAK_AKUN =
  "More than one sign-in account exists, so the tool cannot tell which one is the owner. Nothing was changed. Tell the agent.";

/**
 * The one account that becomes the owner. Disabled accounts and accounts without an e-mail do not count.
 * @param {{ uid: string, email: string | null, nonaktif: boolean }[]} daftar
 */
export function pilihAkun(daftar) {
  const calon = daftar.filter((u) => !u.nonaktif && u.email);
  if (calon.length === 0) throw new Error(PESAN_TIDAK_ADA_AKUN);
  if (calon.length > 1) throw new Error(PESAN_BANYAK_AKUN);
  return calon[0].uid;
}

/** One action on the pipeline route (jalur T); a refusal throws with its code. */
async function aksiPipa(klien, aksi, uid, tokoId, muatan) {
  const r = await klien.query("SELECT jalankan_aksi_pipa($1, $2, $3::uuid, gen_random_uuid(), $4::jsonb) AS j", [aksi, uid, tokoId, JSON.stringify(muatan)]);
  const j = r.rows[0].j;
  if (!j?.ok) throw new Error(`${aksi}: ${j?.kode ?? "refused"}`);
  return j;
}

/** pasang_awal: the owner and both practice stores in one call (it refuses a database that already has a user). */
async function pasangPemilik(klien, uid, nama) {
  await klien.query("SELECT pasang_awal($1, $2, $3::jsonb)", [uid, nama, JSON.stringify(TOKO_LATIHAN)]);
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
  for (const u of baru) await aturKlaim(auth, u.uid, true);
  return baru.length;
}

/**
 * @param {{ auth: import("firebase-admin/auth").Auth, klien: import("pg").Client, nama: string, kasir?: boolean, uidTetap?: string | null,
 *           muatContoh?: null | ((klien: import("pg").Client, o: { uid: string, toko: Record<string, string> }) => Promise<any>) }} o
 * @returns {Promise<{ baru: boolean, toko: string[], contoh: any }>} `baru` false: the database was set up before
 */
export async function pasang({ auth, klien, nama, muatContoh = null, kasir = false, salinanSatu = false, uidTetap = null }) {
  const namaBersih = String(nama ?? "").trim();
  if (!namaBersih || namaBersih.length > 60) throw new Error("--nama must be 1 to 60 characters");
  const sudah = (await klien.query("SELECT count(*)::int AS n FROM pengguna")).rows[0].n > 0;
  let uid;
  if (sudah) {
    // set up before: the owner is the active pemilik of the stores; anything else is not for this tool
    const p = await klien.query("SELECT DISTINCT pengguna_uid AS uid FROM keanggotaan_toko WHERE peran = 'pemilik' AND aktif");
    if (p.rows.length !== 1) throw new Error("The database is already set up, with no single owner. Nothing was changed. Tell the agent.");
    uid = p.rows[0].uid;
    const akun = await daftarPengguna(auth);
    if (!akun.some((u) => u.uid === uid && !u.nonaktif)) {
      throw new Error("The database is already set up, but its owner's sign-in account no longer exists or is disabled. Nothing was changed. Tell the agent.");
    }
  } else {
    // after --atur-ulang the owner is the one remembered before emptying, never a new pick
    uid = uidTetap ?? pilihAkun(await daftarPengguna(auth));
    await pasangPemilik(klien, uid, namaBersih);
  }
  // the claim every operation's @auth asks for; setting it again changes nothing
  await aturKlaim(auth, uid, true);
  const t = await klien.query("SELECT id, kode FROM toko ORDER BY kode");
  const toko = Object.fromEntries(t.rows.map((r) => [r.kode, r.id]));
  // [rev 3.17] the practice stores take cash + transfer on one nota (decision 287); setting it again changes nothing
  for (const id of Object.values(toko)) await aksiPipa(klien, "simpan_toko", uid, id, { versi: 1, bayar_campur_boleh: true });
  // [rev 3.18] --salinan-satu: one printed copy per document (decision 288), for practice stores made when the default was two
  if (salinanSatu) for (const id of Object.values(toko)) await aksiPipa(klien, "simpan_toko", uid, id, { versi: 1, salinan_cetak: 1 });
  const contoh = muatContoh ? await muatContoh(klien, { uid, toko }) : null;
  const kasirBaru = kasir ? await tambahKasir({ auth, klien, uidPemilik: uid, toko }) : null;
  return { baru: !sudah, toko: Object.keys(toko), contoh, kasirBaru };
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

async function utama() {
  const { values: a } = parseArgs({
    options: {
      nama: { type: "string", default: "Pemilik" },
      "tanpa-contoh": { type: "boolean", default: false },
      "tambah-kasir": { type: "boolean", default: false },
      "salinan-satu": { type: "boolean", default: false },
      url: { type: "string" },
      cloud: { type: "boolean", default: false },
      lingkungan: { type: "string" },
      instance: { type: "string" },
      pengguna: { type: "string" },
      peran: { type: "string" },
      "atur-ulang": { type: "boolean", default: false },
      "ketik-kata": { type: "string" },
    },
    strict: true,
  });
  const { lingkungan, proyek } = periksaPilihan(a);
  if (lingkungan === "produksi") {
    throw new Error("pasang-awal is for the practice copy only for now (production needs the real store identity, which is not built yet)");
  }
  const projectId = proyek ?? process.env.GCLOUD_PROJECT ?? process.env.POS_PROYEK_EMU;
  const auth = getAuth(initializeApp(projectId ? { projectId } : undefined));
  // --tanpa-contoh: no sample items, but still the practice settings (tax rows, TOKO2 Stok minus Blokir)
  const contohLatihan = await import("./lib/contoh-latihan.mjs");
  const muatContoh = a["tanpa-contoh"] ? async (k, o) => ({ dasar: await contohLatihan.aturDasarLatihan(k, o) }) : contohLatihan.muatContoh;
  // --atur-ulang empties the database: like kosongkan-produksi, it must be of the practice kind (_jalankan_aksi_pada)
  const { klien, tutup, label } = await bukaSesuaiLingkungan(a, { wajibLatihan: a["atur-ulang"] });
  try {
    let ulang = null;
    if (a["atur-ulang"]) {
      ulang = await aturUlang({ auth, klien, lingkungan, kata: a["ketik-kata"] ?? "" });
      console.log(`pasang-awal on ${label}: emptied (accounts and PINs kept); the same owner and fresh stores were set up in the same step`);
    }
    const h = await pasang({ auth, klien, nama: ulang?.nama ?? a.nama, muatContoh, kasir: a["tambah-kasir"] || (ulang?.kasirAda ?? false),
      salinanSatu: a["salinan-satu"], uidTetap: ulang?.uid ?? null });
    console.log(`pasang-awal on ${label}:`);
    console.log(h.baru || ulang ? `  owner and stores created: ${h.toko.join(", ")}` : `  already set up before (stores ${h.toko.join(", ")}); the sign-in claim was set again`);
    if (h.contoh?.dasar) console.log(`  no sample items (--tanpa-contoh); practice settings set: tax rows added ${h.contoh.dasar.pajak}, Toko kedua Stok minus Blokir`);
    else if (h.contoh) console.log(h.contoh.dilewati ? "  sample data: items already exist, nothing loaded" : `  sample data loaded: ${JSON.stringify(h.contoh)}`);
    if (h.kasirBaru !== null) console.log(`  cashier accounts added: ${h.kasirBaru}`);
    console.log("  The owner can now sign in to the practice app with the e-mail and password they typed in the Firebase console.");
    return 0;
  } finally {
    await tutup();
  }
}

if (adalahSkripUtama(import.meta.url)) {
  utama().then(
    (kode) => process.exit(kode),
    (err) => {
      console.error(`pasang-awal: ${err instanceof Error ? err.message : err}`);
      process.exit(1);
    },
  );
}
