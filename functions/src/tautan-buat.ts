// The signed-in owner's count-link maker (spec 7.6 [rev 3.1, review R-E7]): makes the link's code, sends only
// its keyed hash to buat_tautan_hitung (jalur S, through its own operation whose aksi is a literal), and returns
// the code once, inside the link. Two server.gql NO_ACCESS operations, as admin (7.4), behind PortalBuatTautan:
// BuatTautanServer, and TautanDariKunci for a lost answer.
//
//   {toko, kunci, stok_opname_id, nama_penghitung, area, hitung_ulang?, ikat_ponsel?, berlaku_sampai?}
//     ok (not ulangan)        -> {jawaban, tautan: "<app origin>/hitung#k=<code>"}
//     KUNCI_SUDAH_DIPAKAI and that key made a link (the first answer was lost; the resend carries a new code, so
//     its payload differs)    -> {jawaban, tautan_hitung_id, kode_hilang: true}: no code; the screen offers
//                                "Tarik & buat ulang"
//     anything else           -> {jawaban}
//
// Builder decisions:
//   * the link's origin is the caller's Origin header (checked against the app's origins, read at request time,
//     [rev 3.10] decision 240), else the project's Hosting site, so the QR code points at the app the owner uses;
//   * the role (P) is the routine's check (_cek_pemanggil on jalur S); this function checks only the sign-in
//     and the pos_anggota claim, as pinPos does.
// The function never logs req.data or the code; it logs {metode, kode, ms} only.
import { randomBytes } from "node:crypto";
import { Id, type Jawaban, MuatanBuatTautanHitung } from "@pos/kontrak";
import { getApps, initializeApp } from "firebase-admin/app";
import { getDataConnect } from "firebase-admin/data-connect";
import { type CallableRequest, HttpsError } from "firebase-functions/https";
import { logger } from "firebase-functions/logger";
import { type Lingkungan, cekAsal, hashTautan } from "./tautan-hitung.ts";

/** The two server operations of the link maker (7.6). */
export interface PortalBuatTautan {
  /** BuatTautanServer: a jalur S slip of buat_tautan_hitung */
  buatTautanServer(uid: string, toko: string, kunci: string, muatan: Record<string, unknown>): Promise<Jawaban>;
  /** TautanDariKunci: the link the caller's request with this key made, or null */
  tautanDariKunci(uid: string, toko: string, kunci: string): Promise<string | null>;
}

/** The production portal: the connector "kasir" of service "pos", as admin without impersonate. */
export function portalDataConnectBuatTautan(): PortalBuatTautan {
  if (getApps().length === 0) initializeApp();
  const dc = getDataConnect({ location: "asia-southeast2", serviceId: "pos", connector: "kasir" });
  return {
    async buatTautanServer(uid, toko, kunci, muatan) {
      const r = await dc.executeMutation<{ query: { permintaanAksi: { jawaban: Jawaban } } }, object>("BuatTautanServer",
        { uid, toko, kunci, muatan });
      return r.data.query.permintaanAksi.jawaban;
    },
    async tautanDariKunci(uid, toko, kunci) {
      const r = await dc.executeQuery<{ tautan: { id: string } | null }, object>("TautanDariKunci", { uid, toko, kunci });
      return r.data.tautan?.id ?? null;
    },
  };
}

const PERMINTAAN = MuatanBuatTautanHitung.omit({ versi: true, kode_hash: true }).extend({ toko: Id, kunci: Id });

export type PermintaanBuatTautan = Pick<CallableRequest<unknown>, "auth" | "data"> & { rawRequest?: { headers?: Record<string, unknown> } };
export interface HasilBuatTautan {
  jawaban: Jawaban;
  tautan?: string;
  tautan_hitung_id?: string;
  kode_hilang?: true;
}

export interface OpsiBuatTautan {
  /** the environment the app's origins are read from at request time (default process.env) */
  env?: Lingkungan;
}

export async function tanganiBuatTautan(req: PermintaanBuatTautan, portal: PortalBuatTautan, pepper: Buffer,
  opsi: OpsiBuatTautan = {}): Promise<HasilBuatTautan> {
  const mulai = Date.now();
  const uid = req.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "MASUK_DULU");
  if (req.auth?.token?.pos_anggota !== true) throw new HttpsError("permission-denied", "BUKAN_ANGGOTA");
  const p = PERMINTAAN.safeParse(req.data);
  if (!p.success) throw new HttpsError("invalid-argument", "MUATAN_TIDAK_VALID");
  const { toko, kunci, ...isi } = p.data;
  const origin = req.rawRequest?.headers?.origin;
  const asal = cekAsal(origin, opsi.env ?? process.env, "buat");
  const dasar = typeof origin === "string" ? origin : asal[0]!;
  const kode = randomBytes(32).toString("base64url");
  try {
    const j = await portal.buatTautanServer(uid, toko, kunci, { versi: 1, ...isi, kode_hash: hashTautan(pepper, kode) });
    logger.info("tautan", { metode: "buat", kode: j.kode, ms: Date.now() - mulai });
    if (j.ok && j.ulangan === false) return { jawaban: j, tautan: `${dasar}/hitung#k=${kode}` };
    if (j.kode === "KUNCI_SUDAH_DIPAKAI") {
      const id = await portal.tautanDariKunci(uid, toko, kunci);
      if (id) return { jawaban: j, tautan_hitung_id: id, kode_hilang: true };
    }
    return { jawaban: j };
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error("tautan: server operation failed", { metode: "buat", message: (e as Error).message });
    throw new HttpsError("unavailable", "GALAT_SISTEM");
  }
}
