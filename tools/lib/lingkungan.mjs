// Which database a tool talks to, and the checks that stop it talking to the wrong one (spec 1.5, 11.2).
// Shared by tools/muat-saldo-awal.mjs and tools/kosongkan-produksi.mjs. The same rule as terapkan-sql:
// `--lingkungan lokal` goes to a local server with --url (or the default local database); `latihan` and
// `produksi` go to Cloud SQL with --cloud, and the instance must belong to that environment's project, so the
// practice name can never reach production or the other way round. After connecting, the database itself is
// asked which kind it is: `_jalankan_aksi_pada` (db/latihan) exists on lokal and latihan databases and never on
// production (periksa_aturan refuses it there), so a database of the other kind is refused too.
import { DB_EMU, bukaKlien, bukaKlienCloud, samarkan, urlDb } from "./koneksi.mjs";
import { LINGKUNGAN } from "./migrasi.mjs";
import { PERAN_PEMILIK_AWAN, idProyek, nama } from "./rilis.mjs";

const HOST_LOKAL = ["127.0.0.1", "localhost", "::1", "[::1]"];

/**
 * Checks the connection options of a tool before any connection is opened. Throws Error with the reason.
 * @param {{ url?: string, cloud?: boolean, lingkungan?: string, instance?: string }} a
 * @param {{ urlBolehLatihan?: boolean }} [opsi] latihan with --url is accepted (the release tests and the
 *   practice copy's local twin); kosongkan-produksi never accepts it
 * @returns {{ lingkungan: string, proyek: string | null }}
 */
export function periksaPilihan(a, opsi = {}) {
  const lingkungan = a.lingkungan ?? (a.cloud ? undefined : "lokal");
  if (!lingkungan) throw new Error("--cloud needs --lingkungan latihan|produksi");
  if (!LINGKUNGAN.includes(/** @type {any} */ (lingkungan))) throw new Error(`--lingkungan must be one of ${LINGKUNGAN.join(", ")}`);
  if (a.cloud && a.url) throw new Error("give either --cloud or --url, not both");
  if (a.cloud && lingkungan === "lokal") throw new Error("--cloud with --lingkungan lokal makes no sense");
  if (!a.cloud) {
    if (lingkungan === "produksi") throw new Error("--lingkungan produksi needs --cloud (production is never reached through --url)");
    if (lingkungan === "latihan" && !opsi.urlBolehLatihan) throw new Error("--lingkungan latihan needs --cloud");
    const url = a.url ?? process.env.POS_PG_URL ?? urlDb(DB_EMU);
    let host;
    let u;
    try {
      u = new URL(url);
      host = u.hostname;
    } catch {
      throw new Error("--url is not a valid connection URL");
    }
    // pg lets ?host= and ?hostaddr= override the host of the URL, which would slip past the check below
    for (const k of u.searchParams.keys()) {
      if (/^host(addr)?$/i.test(k)) throw new Error(`--url must not carry ${k}= in its query: it can send the connection to another machine`);
    }
    if (!HOST_LOKAL.includes(host)) throw new Error(`--url must point at this machine (127.0.0.1 or localhost), not ${host}`);
    return { lingkungan, proyek: null };
  }
  const proyek = idProyek(lingkungan);
  if (a.instance && !a.instance.startsWith(`${proyek}:`)) {
    throw new Error(`--instance ${a.instance} is not in the ${lingkungan} project ${proyek}`);
  }
  return { lingkungan, proyek };
}

/**
 * Opens the connection (after periksaPilihan), sets the owner role and checks the kind of database.
 * @param {{ url?: string, cloud?: boolean, lingkungan?: string, instance?: string, pengguna?: string, peran?: string }} a
 * @param {{ urlBolehLatihan?: boolean, wajibLatihan?: boolean }} [opsi] wajibLatihan: a lokal database must also be of the
 *   practice kind (have _jalankan_aksi_pada), as latihan must (kosongkan-produksi)
 * @returns {Promise<{ klien: import("pg").Client, tutup: () => Promise<void>, label: string, lingkungan: string, proyek: string | null }>}
 */
export async function bukaSesuaiLingkungan(a, opsi = {}) {
  const { lingkungan, proyek } = periksaPilihan(a, opsi);
  let klien, tutup, label, peran;
  if (a.cloud) {
    const n = nama(/** @type {string} */ (proyek));
    ({ klien, tutup, label } = await bukaKlienCloud({ instance: a.instance ?? n.instance, pengguna: a.pengguna ?? n.dbDeploy, db: DB_EMU }));
    peran = a.peran ?? PERAN_PEMILIK_AWAN;
  } else {
    const url = a.url ?? process.env.POS_PG_URL ?? urlDb(DB_EMU);
    klien = await bukaKlien(url);
    tutup = () => klien.end();
    label = samarkan(url);
    peran = a.peran;
  }
  try {
    if (peran) await klien.query(`SET ROLE ${klien.escapeIdentifier(peran)}`);
    const ada = await klien.query("SELECT to_regprocedure('_jalankan_aksi_pada(timestamptz,text,text,uuid,uuid,jsonb)') IS NOT NULL AS ada");
    const latihanAda = ada.rows[0].ada === true;
    if (lingkungan === "produksi" && latihanAda) {
      throw new Error(`${label} has _jalankan_aksi_pada, so it is a practice or local database, not production: refusing`);
    }
    if ((lingkungan === "latihan" || (lingkungan === "lokal" && opsi.wajibLatihan)) && !latihanAda) {
      throw new Error(`${label} has no _jalankan_aksi_pada, so it is not the practice database: refusing`);
    }
  } catch (err) {
    await tutup().catch(() => {});
    throw err;
  }
  return { klien, tutup, label, lingkungan, proyek };
}
