// The public count-link function (spec 7.6, jalur H): the one door without a sign-in. The link's code reaches
// only this function; SQL Connect, the database, permintaan_aksi and the logs see at most its keyed hash
// (hex HMAC-SHA256 with the secret PEPPER_TAUTAN, separate from the PIN pepper). The device secret is stored
// the same way. Database work goes through exactly three server.gql NO_ACCESS operations as admin (7.4, 7.6),
// behind the PortalTautan interface so tests can run the same code against a test database:
//
//   buka   {metode, kode, perangkat}
//          -> lookup by hash; buka_tautan_hitung under a fresh key every time (_cek_tautan decides every open);
//             only on a fresh ok: the store's active items (names, codes, categories, units; no price, cost or
//             stock). Answer {jawaban, barang?}.
//   kirim  {metode, kode, perangkat, kunci, waktu_kirim_ponsel, baris}
//          -> lookup by hash; kirim_hitung under the phone's key (a resend replays). Answer {jawaban}.
//
// Throttle (7.6, per instance, in memory): (a) per client IP, 20 non-ok answers (lookup misses and link
// refusals alike) in 10 minutes block that IP for 15 minutes; (b) per link id, 10 non-ok answers in 10 minutes,
// or more than 5 distinct devices seen in 10 minutes, block that link for 15 minutes. A blocked call gets
// HttpsError('resource-exhausted', 'SIBUK'). A lookup miss writes nothing to the database.
//
// Builder decisions:
//   * a body that fails the schema (invalid-argument) also counts as a non-ok answer for its IP;
//   * a lookup miss answers like the database would (TAUTAN_TIDAK_BERLAKU, rincian null), built here, with
//     aksi set to the action the method stands for (no request is made);
//   * buka and kirim both answer an object {jawaban, barang?} so the page reads one shape.
// The functions never log req.data, the code or the device secret; each logs {metode, kode, ms} only.
import { createHmac, randomUUID } from "node:crypto";
import { BarisHitungMuatan, Id, type Jawaban, PESAN_KODE, Waktu } from "@pos/kontrak";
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
  satuan: { satuan_jual_id: string; satuan: string; isi: number }[];
}

/** The three server operations of the public function (7.6). */
export interface PortalTautan {
  /** CariTautan(kodeHash): the link and its store, or null */
  cariTautan(kodeHash: string): Promise<{ id: string; toko_id: string } | null>;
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
    async cariTautan(kodeHash) {
      const r = await dc.executeQuery<{ tautanHitungs: { id: string; toko: { id: string } }[] }, object>("CariTautan", { kodeHash });
      const t = r.data.tautanHitungs[0];
      return t ? { id: t.id, toko_id: t.toko.id } : null;
    },
    async ajukanAksiTautan(aksi, uid, toko, kunci, muatan) {
      const r = await dc.executeMutation<{ query: { permintaanAksi: { jawaban: Jawaban } } }, object>("AjukanAksiTautan",
        { aksi, uid, toko, kunci, muatan });
      return r.data.query.permintaanAksi.jawaban;
    },
    async daftarBarangTautan(toko) {
      const r = await dc.executeQuery<{ barangs: { id: string; kode: string; nama: string; kategori: string;
        satuanJuals_on_barang: { id: string; satuan: string; isi: number }[] }[] }, object>("DaftarBarangTautan", { toko });
      return r.data.barangs.map((b) => ({ barang_id: b.id, kode: b.kode, nama: b.nama, kategori: b.kategori,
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
    baris: z.array(BarisHitungMuatan).min(1).max(1500) }),
]);

export type PermintaanTautan = Pick<CallableRequest<unknown>, "data"> & { rawRequest?: { ip?: string; headers?: Record<string, unknown> } };
export interface HasilTautan {
  jawaban: Jawaban;
  barang?: BarangTautan[];
}

interface Jejak {
  gagal: number[];
  perangkat: Map<string, number>;
  sampai: number;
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
  constructor(maksGagalIp = 20, maksGagalTautan = 10, maksPerangkat = 5, jendelaMs = 10 * 60_000, hukumanMs = 15 * 60_000) {
    this.maksGagalIp = maksGagalIp;
    this.maksGagalTautan = maksGagalTautan;
    this.maksPerangkat = maksPerangkat;
    this.jendelaMs = jendelaMs;
    this.hukumanMs = hukumanMs;
  }
  private ambil(peta: Map<string, Jejak>, kunci: string, sekarang: number): Jejak {
    let j = peta.get(kunci);
    if (!j) {
      j = { gagal: [], perangkat: new Map(), sampai: 0 };
      peta.set(kunci, j);
      if (peta.size > 10_000) {
        for (const [k, x] of peta) if (x.sampai <= sekarang && x.gagal.every((t) => t <= sekarang - this.jendelaMs)) peta.delete(k);
      }
    }
    j.gagal = j.gagal.filter((t) => t > sekarang - this.jendelaMs);
    for (const [p, t] of j.perangkat) if (t <= sekarang - this.jendelaMs) j.perangkat.delete(p);
    return j;
  }
  private gagal(peta: Map<string, Jejak>, kunci: string, maks: number, sekarang: number): void {
    const j = this.ambil(peta, kunci, sekarang);
    j.gagal.push(sekarang);
    if (j.gagal.length >= maks) {
      j.sampai = sekarang + this.hukumanMs;
      j.gagal = [];
    }
  }
  ipDiblok(ip: string, sekarang: number): boolean {
    return this.ambil(this.ip, ip, sekarang).sampai > sekarang;
  }
  gagalIp(ip: string, sekarang: number): void {
    this.gagal(this.ip, ip, this.maksGagalIp, sekarang);
  }
  tautanDiblok(id: string, sekarang: number): boolean {
    return this.ambil(this.tautan, id, sekarang).sampai > sekarang;
  }
  gagalTautan(id: string, sekarang: number): void {
    this.gagal(this.tautan, id, this.maksGagalTautan, sekarang);
  }
  /** Records a device seen for a link; false (and the link blocked) when that makes more than maksPerangkat. */
  perangkat(id: string, perangkatHash: string, sekarang: number): boolean {
    const j = this.ambil(this.tautan, id, sekarang);
    j.perangkat.set(perangkatHash, sekarang);
    if (j.perangkat.size > this.maksPerangkat) {
      j.sampai = sekarang + this.hukumanMs;
      j.perangkat.clear();
      return false;
    }
    return true;
  }
}
const PEMBATAS = new PembatasTautan();

export interface OpsiTautan {
  pembatas?: PembatasTautan;
  /** the function's clock (ms), for the throttle only */
  sekarang?: () => number;
  /** the environment the app's origins are read from at request time (default process.env) */
  env?: Lingkungan;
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
  const ip = req.rawRequest?.ip ?? "?";
  cekAsal(req.rawRequest?.headers?.origin, opsi.env ?? process.env, null);
  const p = PERMINTAAN.safeParse(req.data);
  if (!p.success) {
    pembatas.gagalIp(ip, sekarang);
    logger.info("tautan", { metode: null, kode: "MUATAN_TIDAK_VALID", ms: Date.now() - mulai });
    throw new HttpsError("invalid-argument", "MUATAN_TIDAK_VALID");
  }
  const d = p.data;
  const log = (kode: string) => logger.info("tautan", { metode: d.metode, kode, ms: Date.now() - mulai });
  if (pembatas.ipDiblok(ip, sekarang)) {
    log("SIBUK");
    throw new HttpsError("resource-exhausted", "SIBUK");
  }
  const aksi = AKSI_METODE[d.metode];
  try {
    const t = await portal.cariTautan(hashTautan(pepper, d.kode));
    if (!t) {
      pembatas.gagalIp(ip, sekarang);
      log("TAUTAN_TIDAK_BERLAKU");
      return { jawaban: tidakBerlaku(aksi, d.metode === "kirim" ? d.kunci : "") };
    }
    const perangkat_hash = hashTautan(pepper, d.perangkat);
    if (pembatas.tautanDiblok(t.id, sekarang) || !pembatas.perangkat(t.id, perangkat_hash, sekarang)) {
      log("SIBUK");
      throw new HttpsError("resource-exhausted", "SIBUK");
    }
    const uid = `tautan:${t.id}`;
    const j = d.metode === "buka"
      ? await portal.ajukanAksiTautan(aksi, uid, t.toko_id, randomUUID(), { versi: 1, tautan_hitung_id: t.id, perangkat_hash })
      : await portal.ajukanAksiTautan(aksi, uid, t.toko_id, d.kunci, { versi: 1, tautan_hitung_id: t.id, perangkat_hash,
        waktu_kirim_ponsel: d.waktu_kirim_ponsel, baris: d.baris });
    log(j.kode);
    if (!j.ok) {
      pembatas.gagalIp(ip, sekarang);
      pembatas.gagalTautan(t.id, sekarang);
      return { jawaban: j };
    }
    if (d.metode === "buka" && j.ulangan === false) return { jawaban: j, barang: await portal.daftarBarangTautan(t.toko_id) };
    return { jawaban: j };
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error("tautan: server operation failed", { metode: d.metode, message: (e as Error).message });
    throw new HttpsError("unavailable", "GALAT_SISTEM");
  }
}
