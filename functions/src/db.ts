// The function's line to PostgreSQL (spec 7.3 db.ts). Locally POS_PG_URL; in production the Cloud SQL
// connector with IAM authentication. max 2 connections per instance (maxInstances 2: at most 4 in all).
import { AuthTypes, Connector, IpAddressTypes } from "@google-cloud/cloud-sql-connector";
import pg from "pg";

/** What tanganiAksiPos needs from a pool: one client at a time. */
export interface KolamPg {
  connect(): Promise<pg.PoolClient>;
}

let terpasang = false;
/** Type parsers (7.3): a date stays text (Spike Q8 pitfall 4); bigint (20) and numeric (1700) stay strings. */
export function pasangParserTipe(): void {
  if (terpasang) return;
  pg.types.setTypeParser(1082, (v: string) => v);
  pg.types.setTypeParser(20, (v: string) => v);
  pg.types.setTypeParser(1700, (v: string) => v);
  terpasang = true;
}

/** A plain pool on a connection string (local, tests). */
export function buatPoolLokal(url: string, max = 2): pg.Pool {
  pasangParserTipe();
  return new pg.Pool({ connectionString: url, max });
}

/**
 * The production pool: the Cloud SQL connector's options are asynchronous, so the pool is made at the
 * first connect and kept. POS_SQL_INSTANCE is "project:region:instance"; POS_SQL_USER the function's IAM
 * database user (a member of pos_peran_fungsi); POS_SQL_DB the database (default posdb).
 * [Builder decision] POS_SQL_IP = "PRIVATE" switches to a private IP once the trial sets up a VPC.
 */
function buatPoolCloud(): KolamPg {
  pasangParserTipe();
  let janji: Promise<pg.Pool> | undefined;
  const buat = async () => {
    const instance = process.env.POS_SQL_INSTANCE;
    const user = process.env.POS_SQL_USER;
    if (!instance || !user) throw new Error("POS_SQL_INSTANCE and POS_SQL_USER must be set");
    const connector = new Connector();
    const opsi = await connector.getOptions({
      instanceConnectionName: instance,
      ipType: process.env.POS_SQL_IP === "PRIVATE" ? IpAddressTypes.PRIVATE : IpAddressTypes.PUBLIC,
      authType: AuthTypes.IAM,
    });
    return new pg.Pool({ ...opsi, user, database: process.env.POS_SQL_DB ?? "posdb", max: 2 });
  };
  return {
    connect: async () => {
      janji ??= buat().catch((e: unknown) => {
        janji = undefined; // the next call tries again
        throw e;
      });
      return (await janji).connect();
    },
  };
}

let kolam: KolamPg | undefined;
/** The pool of this instance: POS_PG_URL when set (local, the Functions emulator), else Cloud SQL. */
export function ambilPool(): KolamPg {
  kolam ??= process.env.POS_PG_URL ? buatPoolLokal(process.env.POS_PG_URL) : buatPoolCloud();
  return kolam;
}
