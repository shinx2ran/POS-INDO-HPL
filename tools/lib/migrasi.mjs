// The migration applier (spec 1.5), shared by tools/terapkan-sql.mjs, tools/emu.mjs and db/tests.
//
// Every run applies EVERY file again, in one transaction:
//   1. SET LOCAL lock_timeout = '5s'; pg_advisory_xact_lock(7100, 1)
//   2. CREATE TABLE IF NOT EXISTS _migrasi_sql (...)
//   3. db/migrations/*.sql in name order, then (not on produksi) db/latihan/*.sql; each file's whole
//      text runs as one simple query, then its _migrasi_sql row is upserted (sha256, now(), kali + 1)
//   4. SELECT periksa_aturan('<lingkungan>'); ok = false -> ROLLBACK and fail, printing `hilang`
//   5. COMMIT
// So the files must be re-runnable (CREATE OR REPLACE, DROP TRIGGER IF EXISTS + CREATE TRIGGER,
// CREATE INDEX IF NOT EXISTS, seeds with ON CONFLICT DO NOTHING inside pos.rutin = 'isi_awal'), and
// must not contain transaction control (BEGIN; COMMIT; ROLLBACK;) or CREATE INDEX CONCURRENTLY.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { AKAR } from "./koneksi.mjs";

export const LINGKUNGAN = /** @type {const} */ (["lokal", "latihan", "produksi"]);
const POLA_NAMA = /^\d{4}_[a-z0-9_]+\.sql$/;

/**
 * The files a run applies, in order, as paths relative to db/ ("migrations/0010_dasar.sql").
 * @param {{ akar?: string, lingkungan?: string }} [opsi]
 * @returns {string[]}
 */
export function daftarBerkas(opsi = {}) {
  const akar = opsi.akar ?? AKAR;
  const lingkungan = opsi.lingkungan ?? "lokal";
  const folder = ["migrations", ...(lingkungan === "produksi" ? [] : ["latihan"])];
  const hasil = [];
  for (const sub of folder) {
    const dir = path.join(akar, "db", sub);
    if (!fs.existsSync(dir)) continue;
    const nama = fs.readdirSync(dir).filter((n) => n.endsWith(".sql")).sort();
    for (const n of nama) {
      if (!POLA_NAMA.test(n)) {
        throw new Error(`db/${sub}/${n}: file names must be NNNN_nama.sql (four digits, lower-case, underscores)`);
      }
      hasil.push(`${sub}/${n}`);
    }
  }
  if (lingkungan === "produksi" && hasil.some((n) => n.startsWith("latihan/"))) {
    throw new Error("refusing: db/latihan is never applied to produksi");
  }
  return hasil;
}

function nomorBaris(teks, posisi) {
  if (!posisi) return undefined;
  return teks.slice(0, Number(posisi) - 1).split("\n").length;
}

/**
 * Applies the migrations through an open pg client (spec 1.5). Throws on any failure, after ROLLBACK.
 * @param {import("pg").Client} klien an open client; not ended here
 * @param {{ lingkungan?: string, peran?: string, akar?: string, cetak?: (baris: string) => void }} [opsi]
 * @returns {Promise<{ berkas: { nama: string, status: string, kali: number }[], periksa: unknown }>}
 */
export async function terapkanSql(klien, opsi = {}) {
  const lingkungan = opsi.lingkungan ?? "lokal";
  const akar = opsi.akar ?? AKAR;
  const cetak = opsi.cetak ?? ((b) => console.log(b));
  if (!LINGKUNGAN.includes(/** @type {any} */ (lingkungan))) {
    throw new Error(`--lingkungan must be one of ${LINGKUNGAN.join(", ")}`);
  }
  const berkas = daftarBerkas({ akar, lingkungan });
  const hasil = [];
  let periksa = null;

  if (opsi.peran) await klien.query(`SET ROLE ${klien.escapeIdentifier(opsi.peran)}`);
  await klien.query("BEGIN");
  try {
    await klien.query("SET LOCAL lock_timeout = '5s'");
    await klien.query("SELECT pg_advisory_xact_lock(7100, 1)");
    await klien.query(`CREATE TABLE IF NOT EXISTS _migrasi_sql (
      nama text PRIMARY KEY,
      sha256 text NOT NULL,
      diterapkan_pada timestamptz NOT NULL,
      kali integer NOT NULL
    )`);

    const lebar = Math.max(10, ...berkas.map((n) => n.length));
    for (const nama of berkas) {
      const teks = fs.readFileSync(path.join(akar, "db", nama), "utf8");
      const sha = crypto.createHash("sha256").update(teks).digest("hex");
      const lama = await klien.query("SELECT sha256 FROM _migrasi_sql WHERE nama = $1", [nama]);
      try {
        await klien.query(teks); // no parameters: simple query protocol, many statements allowed
      } catch (err) {
        const e = /** @type {any} */ (err);
        const baris = nomorBaris(teks, e.position);
        const letak = baris ? ` (line ${baris})` : "";
        const konteks = e.where ? `\n  where: ${e.where}` : "";
        throw new Error(`db/${nama}${letak}: ${e.message} [${e.code ?? "?"}]${konteks}`, { cause: err });
      }
      const r = await klien.query(
        `INSERT INTO _migrasi_sql (nama, sha256, diterapkan_pada, kali) VALUES ($1, $2, now(), 1)
         ON CONFLICT (nama) DO UPDATE SET sha256 = EXCLUDED.sha256, diterapkan_pada = now(), kali = _migrasi_sql.kali + 1
         RETURNING kali`,
        [nama, sha],
      );
      const status = lama.rowCount === 0 ? "baru" : lama.rows[0].sha256 === sha ? "sama" : "berubah";
      const kali = Number(r.rows[0].kali);
      hasil.push({ nama, status, kali });
      cetak(`  ${nama.padEnd(lebar)}  ${status.padEnd(7)}  sha256 ${sha.slice(0, 12)}  kali ${kali}`);
    }
    if (berkas.length === 0) cetak("  (db/migrations is empty)");

    const ada = await klien.query("SELECT to_regprocedure('periksa_aturan(text)') IS NOT NULL AS ada");
    if (ada.rows[0].ada) {
      const p = await klien.query("SELECT periksa_aturan($1) AS hasil", [lingkungan]);
      periksa = p.rows[0].hasil;
      const ok = periksa && typeof periksa === "object" && /** @type {any} */ (periksa).ok === true;
      if (!ok) {
        const hilang = JSON.stringify(/** @type {any} */ (periksa)?.hilang ?? periksa, null, 2);
        throw new Error(`periksa_aturan('${lingkungan}') is not ok; hilang:\n${hilang}`);
      }
      cetak(`  periksa_aturan('${lingkungan}'): ok`);
    } else if (lingkungan === "lokal") {
      cetak("  periksa_aturan(text) does not exist yet (db/migrations/0990_periksa.sql): check skipped on lokal");
    } else {
      throw new Error(`periksa_aturan(text) does not exist; refusing to commit on ${lingkungan}`);
    }
    await klien.query("COMMIT");
  } catch (err) {
    await klien.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    if (opsi.peran) await klien.query("RESET ROLE").catch(() => {});
  }
  return { berkas: hasil, periksa };
}
