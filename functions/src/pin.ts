// The PIN function (spec 2.3.5, 7.4): sets and checks PINs. The PIN never leaves this function; only the
// peppered hash reaches SQL Connect. Database work goes through the server.gql NO_ACCESS operations as
// admin (no own pg line, 7.4 [Builder decision]), behind the PortalServer interface so tests can run the
// same code against a test database.
//
//   atur     {metode, toko, kunci, pin, pengguna_uid?}  -> the simpan_pin answer (own PIN; another member's
//            PIN only by a pemilik, checked by the routine)
//   periksa  {metode, toko, kunci, tujuan_uid, pin}     -> the catat_coba_pin answer plus data.cocok; the try
//            is counted against the asker (req.auth.uid), never the PIN's owner. While the asker is locked
//            the answer is ok with data.terkunci true and no cocok (no verdict; the device words it).
//   putuskan {metode, toko, kunci, permintaan_id, keputusan, catatan?, cara, penyetuju_uid?, pin?}
//            -> decides an approval request (putuskan_persetujuan, jalur S, 4.5; decisions 22, 160-164):
//            cara 'ponsel': the approver is the signed-in caller (req.auth.uid, the phone sign-in is the
//              check); the routine answers.
//            cara 'pin_di_kasir': the approver penyetuju_uid typed their PIN at the till. The PIN is checked
//              exactly as 'periksa' (counted against the asker, under a fresh key of this function); only on
//              a fresh verdict cocok true is putuskan_persetujuan run, as penyetuju_uid, under the device's
//              key (so a resend after a lost answer replays the decision, ulangan true). Otherwise the
//              catat_coba_pin answer is returned as 'periksa' returns it, and nothing is decided: the device
//              tells the two apart by Jawaban.aksi ('catat_coba_pin' or 'putuskan_persetujuan').
//
// Builder decisions:
//   * a PIN is exactly 6 digits (2.3.5: "a 6-digit PIN has only 10^6 values");
//   * the salt is HMAC-SHA256(pepper, "garam|" + kunci + "|" + uid), first 16 bytes: the device's random
//     key makes it unique per setting, and a resend of the same request (same key, same PIN) gives the
//     same hash, so the envelope replays it (ulangan) instead of answering KUNCI_SUDAH_DIPAKAI;
//   * 'periksa' ignores the device's key and records every check under a fresh random key of its own.
//     A device key would let the envelope replay an earlier answer for every wrong guess sent under it
//     (same payload, so nothing counted and no lock), and let an old key answer while the asker is
//     locked. A resend after a lost answer is therefore counted again; that can only cost the asker a
//     try. A verdict (cocok) is given only on a fresh ok answer (ulangan false) that is not terkunci;
//   * the asker's lock is read first (AmbilHashPin of the asker, with 5 s of margin for the clocks): while
//     locked no scrypt runs, the routine is asked with berhasil false and answers terkunci without
//     counting. The routine stays the authority on the lock (at the very end of a lock, inside the margin,
//     that call may count one wrong try; it never gives a verdict);
//   * per instance, in memory: more than 10 calls of one uid in 60 s are refused
//     HttpsError('resource-exhausted', 'SIBUK') for 5 minutes (each call costs a 32 MiB scrypt);
//   * the pepper secret PEPPER_PIN holds at least 32 bytes, base64 or hex;
//   * a user without a PIN never matches (no oracle on whether a PIN is set), and the try is counted;
//   * the routine refuses a tujuan_uid that is not an approver (kasir_senior or pemilik) of the envelope
//     store (BUKAN_ANGGOTA); the refusal is returned as it is, with no verdict;
//   * 'putuskan' goes through AksiLangsungServer like the other two methods: no server.gql operation of its
//     own is needed (7.4 lists none for it), and the routine's own checks (_cek_pemanggil with the S roles,
//     the senior limit, self-approval) stay the authority.
import { createHmac, randomUUID, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { Id, type Jawaban } from "@pos/kontrak";
import { getApps, initializeApp } from "firebase-admin/app";
import { getDataConnect } from "firebase-admin/data-connect";
import { type CallableRequest, HttpsError } from "firebase-functions/https";
import { logger } from "firebase-functions/logger";
import { z } from "zod";

const scrypt = promisify(scryptCb) as (pw: Buffer, salt: Buffer, len: number, opsi: object) => Promise<Buffer>;
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const BENTUK_HASH = /^v1\$([A-Za-z0-9_-]{22})\$([A-Za-z0-9_-]{43})$/;

/** The PIN state as AmbilHashPin returns it (null: no row). */
export interface RahasiaPin {
  pin_hash: string | null;
  salah_berturut: number;
  terkunci_sampai: string | null;
}

/** The server operations of 7.4 this function uses. */
export interface PortalServer {
  /** AksiLangsungServer: jalankan_aksi_server(aksi, uid, toko, kunci, muatan) */
  aksiServer(aksi: string, uid: string, toko: string, kunci: string, muatan: Record<string, unknown>): Promise<Jawaban>;
  /** AmbilHashPin(uid) */
  ambilHashPin(uid: string): Promise<RahasiaPin | null>;
}

/** The production portal: the connector "kasir" of service "pos", as admin without impersonate. */
export function portalDataConnect(): PortalServer {
  if (getApps().length === 0) initializeApp();
  const dc = getDataConnect({ location: "asia-southeast2", serviceId: "pos", connector: "kasir" });
  return {
    async aksiServer(aksi, uid, toko, kunci, muatan) {
      const r = await dc.executeMutation<{ hasil: { jawaban: Jawaban } }, object>("AksiLangsungServer",
        { aksi, uid, toko, kunci, muatan });
      return r.data.hasil.jawaban;
    },
    async ambilHashPin(uid) {
      const r = await dc.executeQuery<{ rahasia: RahasiaPin | null }, object>("AmbilHashPin", { uid });
      return r.data.rahasia ?? null;
    },
  };
}

/** The pepper from its secret text: hex or base64, at least 32 bytes. */
export function bacaPepper(teks: string): Buffer {
  const t = teks.trim();
  const b = /^[0-9a-fA-F]{64,}$/.test(t) ? Buffer.from(t, "hex") : Buffer.from(t, "base64");
  if (b.length < 32) throw new Error("PEPPER_PIN must hold at least 32 bytes");
  return b;
}

const garam = (pepper: Buffer, kunci: string, uid: string) =>
  createHmac("sha256", pepper).update(`garam|${kunci}|${uid}`).digest().subarray(0, 16);
const inti = (pepper: Buffer, pin: string, salt: Buffer) =>
  scrypt(createHmac("sha256", pepper).update(pin).digest(), salt, 32, SCRYPT);

/** 'v1$' + base64url(salt) + '$' + base64url(scrypt(HMAC-SHA256(pepper, PIN), salt, N=2^15, r=8, p=1)) (2.3.5). */
export async function hashPin(pin: string, pepper: Buffer, salt: Buffer): Promise<string> {
  return `v1$${salt.toString("base64url")}$${(await inti(pepper, pin, salt)).toString("base64url")}`;
}

/** Whether `pin` matches `hash`; false for a missing or malformed hash. Constant time over the digest. */
export async function cocokPin(pin: string, hash: string | null | undefined, pepper: Buffer): Promise<boolean> {
  const m = hash ? BENTUK_HASH.exec(hash) : null;
  if (!m) {
    await inti(pepper, pin, Buffer.alloc(16)); // the same work either way
    return false;
  }
  const hitung = await inti(pepper, pin, Buffer.from(m[1]!, "base64url"));
  return timingSafeEqual(hitung, Buffer.from(m[2]!, "base64url"));
}

const Pin = z.string().regex(/^[0-9]{6}$/);
const Uid = z.string().min(1).max(128);
const PERMINTAAN = z.discriminatedUnion("metode", [
  z.object({ metode: z.literal("atur"), toko: Id, kunci: Id, pin: Pin, pengguna_uid: Uid.optional() }),
  z.object({ metode: z.literal("periksa"), toko: Id, kunci: Id, pin: Pin, tujuan_uid: Uid }),
  z.object({
    metode: z.literal("putuskan"), toko: Id, kunci: Id, permintaan_id: Id, keputusan: z.enum(["disetujui", "ditolak"]),
    catatan: z.union([z.string().max(200), z.null()]).optional(), cara: z.enum(["pin_di_kasir", "ponsel"]),
    penyetuju_uid: Uid.optional(), pin: Pin.optional(),
  }),
]);

export type PermintaanPin = Pick<CallableRequest<unknown>, "auth" | "data">;

/** The per-uid throttle of one instance: at most `maks` calls in `jendelaMs`, then refused for `hukumanMs`. */
export class PembatasPin {
  private readonly jejak = new Map<string, { panggilan: number[]; sampai: number }>();
  readonly maks: number;
  readonly jendelaMs: number;
  readonly hukumanMs: number;
  constructor(maks = 10, jendelaMs = 60_000, hukumanMs = 5 * 60_000) {
    this.maks = maks;
    this.jendelaMs = jendelaMs;
    this.hukumanMs = hukumanMs;
  }
  /** true when the call may go on (and counts it). */
  boleh(uid: string, sekarang: number): boolean {
    const j = this.jejak.get(uid) ?? { panggilan: [], sampai: 0 };
    if (j.sampai > sekarang) return false;
    j.panggilan = j.panggilan.filter((t) => t > sekarang - this.jendelaMs);
    j.panggilan.push(sekarang);
    if (j.panggilan.length > this.maks) {
      j.sampai = sekarang + this.hukumanMs;
      j.panggilan = [];
    }
    this.jejak.set(uid, j);
    if (this.jejak.size > 10_000) {
      for (const [u, x] of this.jejak) if (x.sampai <= sekarang && x.panggilan.every((t) => t <= sekarang - this.jendelaMs)) this.jejak.delete(u);
    }
    return j.sampai <= sekarang;
  }
}
const PEMBATAS = new PembatasPin();

export interface OpsiPin {
  pembatas?: PembatasPin;
  /** the function's clock (ms), for the throttle and the early lock check only */
  sekarang?: () => number;
}

/** [rev 3.23] How old the sign-in (or re-authentication) may be when a PIN is set. */
export const BATAS_MASUK_ATUR_MS = 5 * 60_000;

/** Margin for the early lock check: the database's clock decides at the edge. */
const MARGIN_KUNCI_MS = 5_000;

type DataCoba = { terkunci: boolean; terkunci_sampai: string | null; salah_berturut: number };

export async function tanganiPin(req: PermintaanPin, portal: PortalServer, pepper: Buffer, opsi: OpsiPin = {}): Promise<Jawaban> {
  const uid = req.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "MASUK_DULU");
  if (req.auth?.token?.pos_anggota !== true) throw new HttpsError("permission-denied", "BUKAN_ANGGOTA");
  const p = PERMINTAAN.safeParse(req.data);
  if (!p.success) throw new HttpsError("invalid-argument", "MUATAN_TIDAK_VALID");
  const d = p.data;
  const sekarang = (opsi.sekarang ?? Date.now)();
  if (!(opsi.pembatas ?? PEMBATAS).boleh(uid, sekarang)) {
    logger.warn("pin: throttled", { metode: d.metode });
    throw new HttpsError("resource-exhausted", "SIBUK");
  }
  try {
    if (d.metode === "atur") {
      // [rev 3.23] (decision 294) A PIN is set only right after the password was typed: the ID token's auth_time
      // (the last sign-in or re-authentication, seconds) must be recent. The app re-authenticates before it calls;
      // a session left open at the till, or its stored token used outside the app, cannot replace a PIN.
      const masuk = Number((req.auth?.token as { auth_time?: unknown } | undefined)?.auth_time);
      if (!Number.isFinite(masuk) || sekarang - masuk * 1000 > BATAS_MASUK_ATUR_MS) {
        logger.warn("pin: stale sign-in for atur");
        throw new HttpsError("failed-precondition", "SANDI_DULU");
      }
      const pemilikPin = d.pengguna_uid ?? uid;
      const pin_hash = await hashPin(d.pin, pepper, garam(pepper, d.kunci, pemilikPin));
      const muatan: Record<string, unknown> = { versi: 1, pin_hash };
      if (d.pengguna_uid !== undefined) muatan.pengguna_uid = d.pengguna_uid;
      const j = await portal.aksiServer("simpan_pin", uid, d.toko, d.kunci, muatan);
      logger.info("pin", { metode: d.metode, kode: j.kode });
      return j;
    }
    if (d.metode === "periksa") return await periksaPin(portal, pepper, uid, d.toko, d.tujuan_uid, d.pin, sekarang);
    // putuskan
    const muatan = { versi: 1, permintaan_id: d.permintaan_id, keputusan: d.keputusan, cara: d.cara, catatan: d.catatan ?? null };
    if (d.cara === "ponsel") {
      if (d.penyetuju_uid !== undefined || d.pin !== undefined) throw new HttpsError("invalid-argument", "MUATAN_TIDAK_VALID");
      const j = await portal.aksiServer("putuskan_persetujuan", uid, d.toko, d.kunci, muatan);
      logger.info("pin", { metode: d.metode, cara: d.cara, kode: j.kode });
      return j;
    }
    if (d.penyetuju_uid === undefined || d.pin === undefined) throw new HttpsError("invalid-argument", "MUATAN_TIDAK_VALID");
    const coba = await periksaPin(portal, pepper, uid, d.toko, d.penyetuju_uid, d.pin, sekarang);
    if (!coba.ok || (coba.data as { cocok?: boolean } | null)?.cocok !== true) return coba;
    const j = await portal.aksiServer("putuskan_persetujuan", d.penyetuju_uid, d.toko, d.kunci, muatan);
    logger.info("pin", { metode: d.metode, cara: d.cara, kode: j.kode });
    return j;
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error("pin: server operation failed", { metode: d.metode, message: (e as Error).message });
    throw new HttpsError("unavailable", "GALAT_SISTEM");
  }
}

/** A PIN check (2.3.5 "Checking a PIN"): the asker's lock first, so a locked asker costs no scrypt; the try is
 * recorded under a fresh key of this function; a verdict (data.cocok) only on a fresh ok answer that is not
 * terkunci, while the asker was not found locked. */
async function periksaPin(portal: PortalServer, pepper: Buffer, uid: string, toko: string, tujuanUid: string, pin: string,
  sekarang: number): Promise<Jawaban> {
  const penanya = await portal.ambilHashPin(uid);
  const terkunci = penanya?.terkunci_sampai != null && Date.parse(penanya.terkunci_sampai) > sekarang + MARGIN_KUNCI_MS;
  let cocok = false;
  if (!terkunci) {
    const tujuan = await portal.ambilHashPin(tujuanUid);
    cocok = await cocokPin(pin, tujuan?.pin_hash, pepper);
  }
  const j = await portal.aksiServer("catat_coba_pin", uid, toko, randomUUID(), { versi: 1, berhasil: cocok, tujuan_uid: tujuanUid });
  logger.info("pin", { metode: "periksa", kode: j.kode });
  if (!j.ok || j.ulangan !== false) return { ...j, data: j.ok ? stripCocok(j.data) : j.data };
  const data = j.data as DataCoba;
  if (terkunci || data.terkunci) return { ...j, data: stripCocok(data) };
  return { ...j, data: { ...data, cocok } };
}

/** The answer's data without any verdict. */
function stripCocok(data: unknown): unknown {
  if (data === null || typeof data !== "object") return data;
  const { cocok: _abaikan, ...lain } = data as Record<string, unknown>;
  return lain;
}
