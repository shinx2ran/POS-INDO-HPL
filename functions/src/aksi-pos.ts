// Route C (spec 7.3): an action through the server function, over its own pg line. The database sees
// jalur 'C' because the function's login is a member of pos_peran_fungsi (4.1); nothing here sets a
// session variable. The uid is only ever req.auth.uid.
import { AKSI_RUTE_C, type Jawaban, permintaanRuteC } from "@pos/kontrak";
import { logger } from "firebase-functions/logger";
import { type CallableRequest, HttpsError } from "firebase-functions/https";
import type { KolamPg } from "./db.ts";

const PERMINTAAN = permintaanRuteC(AKSI_RUTE_C);

/** The part of a callable request this handler reads (fake requests in functions/test). */
export type PermintaanAksiPos = Pick<CallableRequest<unknown>, "auth" | "data">;

/** pg errors after which a resend may succeed: class 40 (serialization, deadlock), a cancelled statement,
 *  a lost or refused connection. */
export function bolehUlang(e: unknown): boolean {
  const kode = String((e as { code?: unknown })?.code ?? "");
  return kode.startsWith("40") || kode === "57014" || kode.startsWith("08") || kode === "57P01"
    || ["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EPIPE", "ENOTFOUND"].includes(kode)
    || /Connection terminated|connection timeout/i.test(String((e as { message?: unknown })?.message ?? ""));
}

export async function tanganiAksiPos(req: PermintaanAksiPos, pool: KolamPg): Promise<Jawaban> {
  // 1-2. signed in, with the pos_anggota claim (the same claim as the SQL Connect operations, 7.1)
  const uid = req.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "MASUK_DULU");
  if (req.auth?.token?.pos_anggota !== true) throw new HttpsError("permission-denied", "BUKAN_ANGGOTA");
  // 3. the envelope (1.6 rules); any other key, a uid included, is dropped by z.object
  const p = PERMINTAAN.safeParse(req.data);
  if (!p.success) throw new HttpsError("invalid-argument", "MUATAN_TIDAK_VALID");
  const { aksi, toko, kunci, muatan } = p.data;
  // 4. one READ COMMITTED transaction, whatever the database default is
  let klien;
  try {
    klien = await pool.connect();
  } catch (e) {
    logger.error("aksiPos: no connection", { code: (e as { code?: unknown }).code, message: (e as Error).message });
    throw new HttpsError("unavailable", "GALAT_SISTEM");
  }
  let rusak: Error | undefined;
  try {
    await klien.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    const r = await klien.query("SELECT jalankan_aksi($1, $2, $3, $4, $5::jsonb) AS jawaban",
      [aksi, uid, toko, kunci, JSON.stringify(muatan)]);
    await klien.query("COMMIT");
    return r.rows[0].jawaban as Jawaban; // 5.
  } catch (e) {
    // 6. roll back, log the code and message only (never the payload)
    await klien.query("ROLLBACK").catch((x: Error) => {
      rusak = x;
    });
    const kode = (e as { code?: unknown }).code;
    logger.error("aksiPos: pg error", { aksi, code: kode, message: (e as Error).message });
    if (bolehUlang(e)) rusak ??= e as Error;
    throw new HttpsError(bolehUlang(e) ? "unavailable" : "internal", "GALAT_SISTEM");
  } finally {
    // a connection that failed is not given back to the pool
    klien.release(rusak);
  }
}
