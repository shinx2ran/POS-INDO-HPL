// Helpers of the emulator tests (spec 10.4): the seeded world on posdb (the same seeding as 10.2, through
// db/tests/isi-uji.ts), Auth emulator accounts (Admin SDK createUser, then the web SDK signs in), and one
// web app per user with SQL Connect and Functions pointed at the emulators.
// posdb keeps its rows between emulator runs (the emulator reconciles the schema, it does not empty the
// tables), so the world is seeded once and found again by its fixed ids and codes; the Auth emulator
// starts empty on every run.
import { type FirebaseApp, deleteApp, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import {
  type DataConnect,
  connectDataConnectEmulator,
  executeMutation,
  executeQuery,
  getDataConnect,
  mutationRef,
  queryRef,
} from "firebase/data-connect";
import { type Functions, connectFunctionsEmulator, getFunctions } from "firebase/functions";
import { getApps as getAdminApps, initializeApp as initAdmin } from "firebase-admin/app";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import type pg from "pg";
import { ADMIN, BRG, CV, KASIR, KONSULTAN, LUAR, PEMILIK, SENIOR, SJ, aturPlg1, isiAdmin, isiDunia } from "../../db/tests/isi-uji.ts";
import { bukaKlien } from "../../tools/lib/koneksi.mjs";

export const PROYEK = process.env.GCLOUD_PROJECT ?? "demo-pos";
export const KONEKTOR = { connector: "kasir", service: "pos", location: "asia-southeast2" };
/** A signed-in account without the pos_anggota claim (a stranger's self-made account, E7). */
export const TANPA_KLAIM = "uid-tanpa-klaim";
/** [rev 3.56] An account whose right was taken away on purpose: tools/pengguna.mjs klaim --cabut stores pos_anggota: false. */
export const KLAIM_DICABUT = "uid-klaim-dicabut";
const SANDI = "sandi-uji-rahasia";
const surel = (uid: string) => `${uid}@uji.invalid`;

/** A superuser client on posdb (POS_PG_URL, set by tools/emu.mjs). */
export async function klienPosdb(): Promise<pg.Client> {
  const url = process.env.POS_PG_URL;
  if (!url) throw new Error("POS_PG_URL is not set: run through npm run test:emu");
  return bukaKlien(url);
}

/** Seeds posdb once (stores, users, memberships, items, a customer) and fills the exported ids. */
export async function pastikanDunia(k: pg.Client): Promise<void> {
  const ada = await k.query("SELECT 1 FROM toko WHERE id = $1", [CV]);
  if (ada.rowCount === 0) {
    await isiDunia(k);
    return;
  }
  const brg = await k.query("SELECT id, kode FROM barang WHERE kode IN ('UJI-TRP9', 'UJI-KBL', 'UJI-CAT')");
  const id = (kode: string) => brg.rows.find((x) => x.kode === kode)!.id as string;
  BRG.trip = id("UJI-TRP9"); BRG.kabel = id("UJI-KBL"); BRG.cat = id("UJI-CAT");
  const sj = await k.query("SELECT id, barang_id, satuan FROM satuan_jual WHERE barang_id = ANY($1::uuid[])", [[BRG.trip, BRG.kabel, BRG.cat]]);
  const s = (b: string, n: string) => sj.rows.find((x) => x.barang_id === b && x.satuan === n)!.id as string;
  SJ.trip_lembar = s(BRG.trip, "lembar"); SJ.trip_ikat = s(BRG.trip, "ikat");
  SJ.kabel_meter = s(BRG.kabel, "meter"); SJ.kabel_rol = s(BRG.kabel, "rol"); SJ.cat_kaleng = s(BRG.cat, "kaleng");
  const p = await k.query("SELECT id FROM pelanggan WHERE kode_kunci = 'plg-uji1'");
  aturPlg1(p.rows[0].id);
  // [rev 3.47] a posdb seeded before the admin role came has no admin yet
  if ((await k.query("SELECT 1 FROM keanggotaan_toko WHERE pengguna_uid = $1 AND toko_id = $2", [ADMIN, CV])).rowCount === 0) await isiAdmin(k);
}

/** The Admin SDK app (Auth emulator through FIREBASE_AUTH_EMULATOR_HOST). */
export function adminApp() {
  return getAdminApps()[0] ?? initAdmin({ projectId: PROYEK });
}

/** Auth accounts for every seeded uid (with the claim) and TANPA_KLAIM (without); `lain`: more uids a file
 *  seeds itself (with the claim). */
export async function pastikanAkun(lain: string[] = []): Promise<void> {
  const auth = getAdminAuth(adminApp());
  for (const uid of [PEMILIK, SENIOR, KASIR, KONSULTAN, LUAR, ADMIN, TANPA_KLAIM, KLAIM_DICABUT, ...lain]) {
    try {
      await auth.getUser(uid);
    } catch {
      await auth.createUser({ uid, email: surel(uid), password: SANDI });
    }
    await auth.setCustomUserClaims(uid, uid === TANPA_KLAIM ? {} : { pos_anggota: uid !== KLAIM_DICABUT });
  }
}

export interface Perangkat {
  app: FirebaseApp;
  dc: DataConnect;
  fungsi: Functions;
  tutup: () => Promise<void>;
}

const [hostDc, portDc] = (process.env.DATA_CONNECT_EMULATOR_HOST ?? "127.0.0.1:9399").split(":");
const [hostFn, portFn] = (process.env.POS_EMU_FUNCTIONS ?? "127.0.0.1:5001").split(":");

/** A device signed in as `uid` (web SDK, emulators). */
export async function masuk(uid: string): Promise<Perangkat> {
  const app = initializeApp({ projectId: PROYEK, apiKey: "demo-key", appId: "demo-app" }, `uji-${uid}-${Math.random()}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099"}`, { disableWarnings: true });
  await signInWithEmailAndPassword(auth, surel(uid), SANDI);
  const dc = getDataConnect(app, KONEKTOR);
  connectDataConnectEmulator(dc, hostDc!, Number(portDc));
  const fungsi = getFunctions(app, "asia-southeast2");
  connectFunctionsEmulator(fungsi, hostFn!, Number(portFn));
  return { app, dc, fungsi, tutup: () => deleteApp(app) };
}

/** Runs a named connector mutation; the data or the thrown error. */
export async function mutasi<T = Record<string, unknown>>(dc: DataConnect, nama: string, vars: Record<string, unknown>): Promise<T> {
  const r = await executeMutation(mutationRef<T, Record<string, unknown>>(dc, nama, vars));
  return r.data;
}
/** A named connector query, always from the server (the SDK's cache would answer a repeated read with old data). */
export async function kueri<T = Record<string, unknown>>(dc: DataConnect, nama: string, vars?: Record<string, unknown>): Promise<T> {
  const r = await executeQuery(queryRef<T, Record<string, unknown> | undefined>(dc, nama, vars), { fetchPolicy: "SERVER_ONLY" });
  return r.data;
}
/** The error of a call that must fail (code and message), or a failure if it succeeded. */
export async function galat(p: Promise<unknown>): Promise<{ code: string; message: string }> {
  try {
    await p;
  } catch (e) {
    return { code: String((e as { code?: unknown }).code), message: String((e as Error).message) };
  }
  throw new Error("expected the call to fail");
}
