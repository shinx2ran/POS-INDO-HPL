// The public count-link function (spec 7.6, jalur H): the one door without a sign-in. The link's code reaches
// only this function; SQL Connect, the database, permintaan_aksi and the logs see at most its keyed hash
// (hex HMAC-SHA256 with the secret PEPPER_TAUTAN, separate from the PIN pepper). The device secret is stored
// the same way. Database work goes through exactly three server.gql NO_ACCESS operations as admin (7.4, 7.6),
// behind the PortalTautan interface so tests can run the same code against a test database:
//
//   buka   {metode, kode, perangkat}
//          -> lookup by hash; buka_tautan_hitung under a fresh key every time (_cek_tautan decides every open);
//             only on a fresh ok: the store's active items (names, codes, categories, units; no price, cost or
//             stock). Answer {jawaban, barang?, waktu_server?}; [rev 3.56] waktu_server is this function's clock as it
//             answers (ISO), from which the page measures how wrong the phone's clock is.
//   kirim  {metode, kode, perangkat, kunci, waktu_kirim_ponsel, selisih_jam_ms?, baris}
//          -> lookup by hash; kirim_hitung under the phone's key (a resend replays). Answer {jawaban}.
//
// Throttle (7.6, per instance, in memory): (a) per client IP, 20 non-ok answers (lookup misses and link
// refusals alike) in 10 minutes block that IP for 15 minutes; (b) per link id, 10 non-ok answers in 10 minutes,
// or more than 5 distinct devices seen in 10 minutes, block that link for 15 minutes. A blocked call gets
// HttpsError('resource-exhausted', 'SIBUK'). A lookup miss writes nothing to the database.
// [rev 3.10] (decision 243) A call is counted before its first await: the calls in flight of an IP and of a link
// count against their limits like failures (so parallel calls cannot all pass before the first fails), at most
// 2 calls of one link run at once, and a link answers at most 30 opens and 10 sends that succeed (replays too)
// in 10 minutes. Each map holds at most 10,000 keys and drops the least recently used one before adding.
// All of it is per instance: N instances allow up to N times these numbers, which the limits allow for.
// [rev 3.10] (decision 249) The map never drops a key that is blocked or has calls in flight; when every key is
// one of those, a new key is refused (SIBUK). Each server operation is raced against a 25 s timer (GALAT_SISTEM
// on timeout), so a call that never answers cannot hold its slots.
// [rev 3.10] (decision 244) CariTautan finds only a live link (not withdrawn, not past kedaluwarsa_pada at the
// function's clock, its count not ended); any other code is answered like an unknown one, with no database row.
// [rev 3.10] (decision 246) The client IP is ipKlien's: never the leftmost X-Forwarded-For entry; (decision 249)
// an IPv6 client is keyed by its /64, so one /64 cannot fill the IP map with 10,000 keys.
//
// Builder decisions:
//   * a body that fails the schema (invalid-argument) also counts as a non-ok answer for its IP;
//   * a lookup miss answers like the database would (TAUTAN_TIDAK_BERLAKU, rincian null), built here, with
//     aksi set to the action the method stands for (no request is made);
//   * buka and kirim both answer an object {jawaban, barang?} so the page reads one shape.
// The functions never log req.data, the code or the device secret; each logs {metode, kode, ms} only.
import { createHmac, randomUUID } from "node:crypto";
import { BarisHitungMuatan, Id, type Jawaban, PESAN_KODE, SelisihJam, Waktu } from "@pos/kontrak";
import { getApps, initializeApp } from "firebase-admin/app";
import { getDataConnect } from "firebase-admin/data-connect";
import { type CallableRequest, HttpsError } from "firebase-functions/https";
import { logger } from "firebase-functions/logger";
import { z } from "zod";

/** One item the counter's phone may pick (7.6 buka step 5). */
export interface BarangTautan {
  barang_id: string;
  kode: string;
  nama: string;
  kategori: string;
  /** [rev 3.12] (decision 256) the old Toqoo name(s), shown small under the name (4.9), or null */
  nama_toqoo: string | null;
  /** [rev 3.12] (decision 256) whether a fraction may be typed (barang.qty_pecahan_boleh) */
  pecahan_boleh: boolean;
  satuan: { satuan_jual_id: string; satuan: string; isi: number }[];
}

/** The three server operations of the public function (7.6). */
export interface PortalTautan {
  /** CariTautan(kodeHash, sekarang): the live link and its store, or null (decision 244) */
  cariTautan(kodeHash: string, sekarang: string): Promise<{ id: string; toko_id: string } | null>;
  /** AjukanAksiTautan: a jalur H slip, uid 'tautan:<id>' */
  ajukanAksiTautan(aksi: "buka_tautan_hitung" | "kirim_hitung", uid: string, toko: string, kunci: string,
    muatan: Record<string, unknown>): Promise<Jawaban>;
  /** DaftarBarangTautan(toko) */
  daftarBarangTautan(toko: string): Promise<BarangTautan[]>;
}

const konektor = () => {
  if (getApps().length === 0) initializeApp();
  return getDataConnect({ location: "asia-southeast2", serviceId: "pos", connector: "kasir" });
};

/** The production portal: the connector "kasir" of service "pos", as admin without impersonate. */
export function portalDataConnectTautan(): PortalTautan {
  const dc = konektor();
  return {
    async cariTautan(kodeHash, sekarang) {
      const r = await dc.executeQuery<{ tautan: { id: string; toko_id: string } | null }, object>("CariTautan", { kodeHash, sekarang });
      const t = r.data.tautan;
      return t ? { id: t.id, toko_id: t.toko_id } : null;
    },
    async ajukanAksiTautan(aksi, uid, toko, kunci, muatan) {
      const r = await dc.executeMutation<{ query: { permintaanAksi: { jawaban: Jawaban } } }, object>("AjukanAksiTautan",
        { aksi, uid, toko, kunci, muatan });
      return r.data.query.permintaanAksi.jawaban;
    },
    async daftarBarangTautan(toko) {
      const r = await dc.executeQuery<{ barangs: { id: string; kode: string; nama: string; kategori: string; qtyPecahanBoleh: boolean;
        satuanJuals_on_barang: { id: string; satuan: string; isi: number }[]; barangToqoos_on_barang: { namaToqoo: string | null }[] }[] }, object>(
        "DaftarBarangTautan", { toko });
      return r.data.barangs.map((b) => ({ barang_id: b.id, kode: b.kode, nama: b.nama, kategori: b.kategori,
        nama_toqoo: b.barangToqoos_on_barang.map((t) => t.namaToqoo?.trim()).filter((n): n is string => !!n).join(", ") || null, pecahan_boleh: b.qtyPecahanBoleh === true,
        satuan: b.satuanJuals_on_barang.map((s) => ({ satuan_jual_id: s.id, satuan: s.satuan, isi: Number(s.isi) })) }));
    },
  };
}

/** The pepper from its secret text: hex or base64, at least 32 bytes. */
export function bacaPepperTautan(teks: string): Buffer {
  const t = teks.trim();
  const b = /^[0-9a-fA-F]{64,}$/.test(t) ? Buffer.from(t, "hex") : Buffer.from(t, "base64");
  if (b.length < 32) throw new Error("PEPPER_TAUTAN must hold at least 32 bytes");
  return b;
}

/** hex(HMAC-SHA256(pepper, s)): the stored form of a link code or a device secret (7.6). */
export const hashTautan = (pepper: Buffer, s: string): string => createHmac("sha256", pepper).update(s).digest("hex");

/** The process environment the runtime gives (a stand-in in tests). */
export type Lingkungan = Record<string, string | undefined>;

/** [rev 3.10] (decision 240) The app's own origins, read at request time from the project the runtime names
 *  (GCLOUD_PROJECT, else FIREBASE_CONFIG's projectId): its two Hosting sites, plus the local web server under
 *  the emulator. null when the project cannot be determined: the caller then refuses the request. */
export function asalApp(env: Lingkungan = process.env): string[] | null {
  let proyek = env.GCLOUD_PROJECT;
  if (!proyek && env.FIREBASE_CONFIG) {
    try {
      proyek = (JSON.parse(env.FIREBASE_CONFIG) as { projectId?: string }).projectId;
    } catch {
      proyek = undefined;
    }
  }
  if (!proyek || !/^[a-z][a-z0-9-]{4,29}$/.test(proyek)) return null;
  const asal = [`https://${proyek}.web.app`, `https://${proyek}.firebaseapp.com`];
  return env.FUNCTIONS_EMULATOR === "true" ? [...asal, "http://localhost:5173", "http://127.0.0.1:5173"] : asal;
}

/** The origin check of both count-link functions (fail closed): no project -> failed-precondition; a browser
 *  Origin header that is not one of the app's origins -> permission-denied. A call without an Origin header (not
 *  a browser) passes. Returns the origins. */
export function cekAsal(origin: unknown, env: Lingkungan, metode: string | null): string[] {
  const asal = asalApp(env);
  if (!asal) {
    logger.error("tautan: no project, so no app origin", { metode });
    throw new HttpsError("failed-precondition", "GALAT_SISTEM");
  }
  if (origin !== undefined && (typeof origin !== "string" || !asal.includes(origin))) {
    logger.warn("tautan: origin refused", { metode });
    throw new HttpsError("permission-denied", "ASAL_TIDAK_BOLEH");
  }
  return asal;
}

/** A link code or a device secret: 32 random bytes in base64url, 43 characters. */
const Rahasia43 = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const PERMINTAAN = z.discriminatedUnion("metode", [
  z.object({ metode: z.literal("buka"), kode: Rahasia43, perangkat: Rahasia43 }),
  z.object({ metode: z.literal("kirim"), kode: Rahasia43, perangkat: Rahasia43, kunci: Id, waktu_kirim_ponsel: Waktu,
    selisih_jam_ms: SelisihJam, baris: z.array(BarisHitungMuatan).min(1).max(1500) }),
]);

export type PermintaanTautan = Pick<CallableRequest<unknown>, "data"> & { rawRequest?: { ip?: string; headers?: Record<string, unknown> } };
export interface HasilTautan {
  jawaban: Jawaban;
  barang?: BarangTautan[];
  /** [rev 3.56] with `barang`: the function's clock at the moment it answers (ISO) */
  waktu_server?: string;
}

/** [rev 3.10] (decision 246) The client's IP, the throttle's key: the rightmost X-Forwarded-For entry, the one
 *  Google's front end appends for the connection it received (any entry to its left is whatever the client sent),
 *  else the request's own address. Never the leftmost entry, which Express's req.ip gives under "trust proxy".
 *  The header as Cloud Functions passes it is confirmed on the trial project (12.3 #17). */
export function ipKlien(raw: { ip?: string; headers?: Record<string, unknown> } | undefined): string {
  const h = raw?.headers?.["x-forwarded-for"];
  const teks = Array.isArray(h) ? h.filter((x) => typeof x === "string").join(",") : typeof h === "string" ? h : "";
  const bagian = teks.split(",").map((x) => x.trim()).filter((x) => x !== "");
  return kunciIp(bagian.at(-1) ?? (raw?.ip || "?"));
}

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const ipv4Sah = (a: string) => {
  const m = IPV4.exec(a);
  return m !== null && m.slice(1).every((x) => Number(x) <= 255);
};

/** [rev 3.10] (decision 249) The throttle key of an address. One IPv6 client usually holds a whole /64, so an
 *  IPv6 address is keyed by its /64: '::' expanded, lower case, the first 4 hextets without leading zeros, as
 *  "a:b:c:d::/64". The IPv4-mapped form (::ffff:1.2.3.4) is its IPv4 address; IPv4 is the whole address.
 *  Anything malformed is keyed as sent. */
export function kunciIp(alamat: string): string {
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(alamat);
  if (mapped && ipv4Sah(mapped[1]!)) return mapped[1]!;
  if (ipv4Sah(alamat) || !alamat.includes(":")) return alamat;
  const potong = alamat.split("::");
  if (potong.length > 2) return alamat;
  const hextet = (bagian: string): number[] | null => {
    if (bagian === "") return [];
    const hasil: number[] = [];
    const xs = bagian.split(":");
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i]!;
      if (i === xs.length - 1 && x.includes(".")) {     // an embedded IPv4 tail: two hextets
        if (!ipv4Sah(x)) return null;
        const o = x.split(".").map(Number);
        hasil.push(o[0]! * 256 + o[1]!, o[2]! * 256 + o[3]!);
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(x)) return null;
        hasil.push(parseInt(x, 16));
      }
    }
    return hasil;
  };
  const kiri = hextet(potong[0]!);
  const kanan = potong.length === 2 ? hextet(potong[1]!) : [];
  if (!kiri || !kanan) return alamat;
  const isi = kiri.length + kanan.length;
  if (potong.length === 2 ? isi > 7 : isi !== 8) return alamat;
  const penuh = [...kiri, ...Array<number>(8 - isi).fill(0), ...kanan];
  return `${penuh.slice(0, 4).map((x) => x.toString(16)).join(":")}::/64`;
}

/** One key's state: failures and successes in the window, devices seen, blocked until, calls in flight. */
export interface Jejak {
  gagal: number[];
  perangkat: Map<string, number>;
  sampai: number;
  jalan: number;
  buka: number[];
  kirim: number[];
}

/** The throttle of one instance (7.6): per IP and per link id. */
export class PembatasTautan {
  private readonly ip = new Map<string, Jejak>();
  private readonly tautan = new Map<string, Jejak>();
  readonly maksGagalIp: number;
  readonly maksGagalTautan: number;
  readonly maksPerangkat: number;
  readonly jendelaMs: number;
  readonly hukumanMs: number;
  /** keys per map (decision 243) */
  readonly maksKunci: number;
  /** calls of one link at once, and its successful opens and sends per window (decision 243) */
  readonly maksJalanTautan = 2;
  readonly maksBuka = 30;
  readonly maksKirim = 10;
  constructor(maksGagalIp = 20, maksGagalTautan = 10, maksPerangkat = 5, jendelaMs = 10 * 60_000, hukumanMs = 15 * 60_000,
    maksKunci = 10_000) {
    this.maksGagalIp = maksGagalIp;
    this.maksGagalTautan = maksGagalTautan;
    this.maksPerangkat = maksPerangkat;
    this.jendelaMs = jendelaMs;
    this.hukumanMs = hukumanMs;
    this.maksKunci = maksKunci;
  }
  /** The key's state, now the most recently used. A new key first makes room by dropping the least recently
   *  used key that is neither blocked nor in flight (never the key being added); [rev 3.10] (decision 249) when
   *  every key is blocked or in flight, null: the new key is refused (SIBUK) rather than the map grown. */
  private ambil(peta: Map<string, Jejak>, kunci: string, sekarang: number): Jejak | null {
    let j = peta.get(kunci);
    if (j) {
      peta.delete(kunci);
    } else {
      if (peta.size >= this.maksKunci) {
        let buang: string | null = null;
        for (const [k, x] of peta) {
          if (x.sampai <= sekarang && x.jalan === 0) {
            buang = k;
            break;
          }
        }
        if (buang === null) return null;
        peta.delete(buang);
      }
      j = { gagal: [], perangkat: new Map(), sampai: 0, jalan: 0, buka: [], kirim: [] };
    }
    peta.set(kunci, j);
    const batas = sekarang - this.jendelaMs;
    j.gagal = j.gagal.filter((t) => t > batas);
    j.buka = j.buka.filter((t) => t > batas);
    j.kirim = j.kirim.filter((t) => t > batas);
    for (const [p, t] of j.perangkat) if (t <= batas) j.perangkat.delete(p);
    return j;
  }
  private gagal(peta: Map<string, Jejak>, kunci: string, maks: number, sekarang: number): void {
    const j = this.ambil(peta, kunci, sekarang);
    if (!j) return; // a full map of blocked and busy keys: this failure is not recorded
    j.gagal.push(sekarang);
    if (j.gagal.length >= maks) {
      j.sampai = sekarang + this.hukumanMs;
      j.gagal = [];
    }
  }
  /** Blocked, or as many failures plus calls in flight as its limit. */
  ipDiblok(ip: string, sekarang: number): boolean {
    const j = this.ambil(this.ip, ip, sekarang);
    return !j || j.sampai > sekarang || j.gagal.length + j.jalan >= this.maksGagalIp;
  }
  /** Lets a call of this IP in (counted in flight until keluar), or null when the IP is blocked. */
  masukIp(ip: string, sekarang: number): Jejak | null {
    if (this.ipDiblok(ip, sekarang)) return null;
    const j = this.ambil(this.ip, ip, sekarang);
    if (!j) return null;
    j.jalan++;
    return j;
  }
  gagalIp(ip: string, sekarang: number): void {
    this.gagal(this.ip, ip, this.maksGagalIp, sekarang);
  }
  /** Lets a call of this link in (counted in flight until keluar), or null: the link blocked, its failures plus
   *  calls in flight at the limit, 2 calls already in flight, its successes of this method at their cap, or a
   *  device that makes more than maksPerangkat (which blocks the link). */
  masukTautan(id: string, metode: "buka" | "kirim", perangkatHash: string, sekarang: number): Jejak | null {
    const j = this.ambil(this.tautan, id, sekarang);
    if (!j || j.sampai > sekarang || j.gagal.length + j.jalan >= this.maksGagalTautan || j.jalan >= this.maksJalanTautan
      || j[metode].length >= (metode === "buka" ? this.maksBuka : this.maksKirim)) return null;
    j.perangkat.set(perangkatHash, sekarang);
    if (j.perangkat.size > this.maksPerangkat) {
      j.sampai = sekarang + this.hukumanMs;
      j.perangkat.clear();
      return null;
    }
    j.jalan++;
    return j;
  }
  gagalTautan(id: string, sekarang: number): void {
    this.gagal(this.tautan, id, this.maksGagalTautan, sekarang);
  }
  /** A successful answer of a link (counted against its cap). */
  berhasil(j: Jejak, metode: "buka" | "kirim", sekarang: number): void {
    j[metode].push(sekarang);
  }
  /** The call is over (always, in finally). */
  keluar(j: Jejak | null): void {
    if (j && j.jalan > 0) j.jalan--;
  }
}
const PEMBATAS = new PembatasTautan();

export interface OpsiTautan {
  pembatas?: PembatasTautan;
  /** the function's clock (ms), for the throttle, CariTautan and [rev 3.56] waktu_server */
  sekarang?: () => number;
  /** the environment the app's origins are read from at request time (default process.env) */
  env?: Lingkungan;
  /** [rev 3.10] (decision 249) how long one server operation may take before the call answers GALAT_SISTEM */
  tenggatMs?: number;
}

/** [rev 3.10] (decision 249) A server operation raced against a timer: a call that never answers would hold its
 *  IP and link slots for the instance's life. On timeout the caller's finally releases them once; a late answer
 *  settles nothing (the race is over) and is dropped. */
export async function dalamTenggat<T>(janji: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const habis = new Promise<never>((_r, tolak) => {
    timer = setTimeout(() => tolak(new Error(`server operation over ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([janji, habis]);
  } finally {
    clearTimeout(timer);
    janji.catch(() => undefined); // a late failure is not an unhandled rejection
  }
}

const AKSI_METODE = { buka: "buka_tautan_hitung", kirim: "kirim_hitung" } as const;

/** The answer to a code that finds no link, as the database words TAUTAN_TIDAK_BERLAKU (kunci: the phone's
 *  key for kirim, empty for buka, whose key would have been made here). */
function tidakBerlaku(aksi: string, kunci: string): Jawaban {
  return { ok: false, kode: "TAUTAN_TIDAK_BERLAKU", pesan: PESAN_KODE.TAUTAN_TIDAK_BERLAKU ?? "", aksi, kunci, ulangan: false,
    ref_galat: null, data: null, rincian: null, peringatan: [] };
}

export async function tanganiTautan(req: PermintaanTautan, portal: PortalTautan, pepper: Buffer, opsi: OpsiTautan = {}): Promise<HasilTautan> {
  const mulai = Date.now();
  const sekarang = (opsi.sekarang ?? Date.now)();
  const pembatas = opsi.pembatas ?? PEMBATAS;
  const tenggat = opsi.tenggatMs ?? 25_000;
  const ip = ipKlien(req.rawRequest);
  cekAsal(req.rawRequest?.headers?.origin, opsi.env ?? process.env, null);
  const p = PERMINTAAN.safeParse(req.data);
  if (!p.success) {
    pembatas.gagalIp(ip, sekarang);
    logger.info("tautan", { metode: null, kode: "MUATAN_TIDAK_VALID", ms: Date.now() - mulai });
    throw new HttpsError("invalid-argument", "MUATAN_TIDAK_VALID");
  }
  const d = p.data;
  const log = (kode: string) => logger.info("tautan", { metode: d.metode, kode, ms: Date.now() - mulai });
  // counted before the first await (decision 243)
  const jalanIp = pembatas.masukIp(ip, sekarang);
  if (!jalanIp) {
    log("SIBUK");
    throw new HttpsError("resource-exhausted", "SIBUK");
  }
  let jalanTautan: Jejak | null = null;
  const aksi = AKSI_METODE[d.metode];
  try {
    const t = await dalamTenggat(portal.cariTautan(hashTautan(pepper, d.kode), new Date(sekarang).toISOString()), tenggat);
    if (!t) {
      pembatas.gagalIp(ip, sekarang);
      log("TAUTAN_TIDAK_BERLAKU");
      return { jawaban: tidakBerlaku(aksi, d.metode === "kirim" ? d.kunci : "") };
    }
    const perangkat_hash = hashTautan(pepper, d.perangkat);
    jalanTautan = pembatas.masukTautan(t.id, d.metode, perangkat_hash, sekarang);
    if (!jalanTautan) {
      log("SIBUK");
      throw new HttpsError("resource-exhausted", "SIBUK");
    }
    const uid = `tautan:${t.id}`;
    const j = await dalamTenggat(d.metode === "buka"
      ? portal.ajukanAksiTautan(aksi, uid, t.toko_id, randomUUID(), { versi: 1, tautan_hitung_id: t.id, perangkat_hash })
      : portal.ajukanAksiTautan(aksi, uid, t.toko_id, d.kunci, { versi: 1, tautan_hitung_id: t.id, perangkat_hash,
        waktu_kirim_ponsel: d.waktu_kirim_ponsel, ...(d.selisih_jam_ms === undefined ? {} : { selisih_jam_ms: d.selisih_jam_ms }),
        baris: d.baris }), tenggat);
    log(j.kode);
    if (!j.ok) {
      pembatas.gagalIp(ip, sekarang);
      pembatas.gagalTautan(t.id, sekarang);
      return { jawaban: j };
    }
    pembatas.berhasil(jalanTautan, d.metode, sekarang);
    if (d.metode === "buka" && j.ulangan === false) {
      const barang = await dalamTenggat(portal.daftarBarangTautan(t.toko_id), tenggat);
      // [rev 3.56] read last, so the time spent here is not taken for an error of the phone's clock
      return { jawaban: j, barang, waktu_server: new Date((opsi.sekarang ?? Date.now)()).toISOString() };
    }
    return { jawaban: j };
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error("tautan: server operation failed", { metode: d.metode, message: (e as Error).message });
    throw new HttpsError("unavailable", "GALAT_SISTEM");
  } finally {
    pembatas.keluar(jalanIp);
    pembatas.keluar(jalanTautan);
  }
}
