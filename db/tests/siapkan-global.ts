// Vitest globalSetup for the "db" and "fungsi" projects (spec 10.2).
// Starts the local PostgreSQL 16 cluster if needed (or, with POS_PG_URL set, uses that server)
// and makes sure the databases posdb and pos_templat exist.
// Builders extend this (spec 10.2 harness): recreate pos_templat from db/skema/skema.sql, create the
// roles pos_pemilik_uji / pos_penulis_uji / pos_peran_fungsi, then run terapkanSql on pos_templat.
import { pastikan } from "../../tools/pg-lokal.mjs";

export default async function siapkanGlobal(): Promise<void> {
  await pastikan({ diam: true });
}
