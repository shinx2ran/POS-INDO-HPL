#!/usr/bin/env node
// Applies db/migrations (and, except on produksi, db/latihan) in one transaction, every file on every
// run, then runs periksa_aturan (spec 1.5). See tools/lib/migrasi.mjs for the exact steps.
//
//   node tools/terapkan-sql.mjs                                   local posdb (or POS_PG_URL), lingkungan lokal
//   node tools/terapkan-sql.mjs --url <pg url> [--peran <role>] [--lingkungan lokal|latihan|produksi]
//   node tools/terapkan-sql.mjs --cloud --lingkungan latihan|produksi --peran firebaseowner_posdb_public \
//        [--instance <project>:asia-southeast2:pos-instance] [--pengguna <iam db user>] [--darurat]
//
// --cloud connects through the Cloud SQL Node.js Connector with IAM database auth
// (POS_SQL_INSTANCE, POS_SQL_USER, POS_SQL_IP_TYPE). On produksi it refuses to run between
// 07:00 and 18:00 WIB (store hours) unless --darurat is given: re-creating triggers takes table
// locks until COMMIT.
import { parseArgs } from "node:util";
import { DB_EMU, adalahSkripUtama, bukaKlien, bukaKlienCloud, samarkan, urlDb } from "./lib/koneksi.mjs";
import { LINGKUNGAN, terapkanSql } from "./lib/migrasi.mjs";
import { tolakJamToko, waktuSekarang } from "./lib/rilis.mjs";

const { values: arg } = parseArgs({
  options: {
    url: { type: "string" },
    cloud: { type: "boolean", default: false },
    peran: { type: "string" },
    lingkungan: { type: "string" },
    instance: { type: "string" },
    pengguna: { type: "string" },
    darurat: { type: "boolean", default: false },
  },
  strict: true,
});

async function utama() {
  const lingkungan = arg.lingkungan ?? (arg.cloud ? undefined : "lokal");
  if (!lingkungan) throw new Error("--cloud needs --lingkungan latihan|produksi");
  if (!LINGKUNGAN.includes(/** @type {any} */ (lingkungan))) throw new Error(`--lingkungan must be one of ${LINGKUNGAN.join(", ")}`);
  if (arg.cloud && lingkungan === "lokal") throw new Error("--cloud with --lingkungan lokal makes no sense");
  if (arg.cloud && arg.url) throw new Error("give either --cloud or --url, not both");
  // Spec 1.5: production runs outside store hours unless --darurat. [rev 3.8] Checked for every run on
  // produksi (not only --cloud), so the local tests prove the gate with POS_WAKTU_UJI.
  const tolak = tolakJamToko({ lingkungan, darurat: arg.darurat, waktu: waktuSekarang() });
  if (tolak) throw new Error(tolak);

  let klien, tutup, label;
  if (arg.cloud) {
    ({ klien, tutup, label } = await bukaKlienCloud({ instance: arg.instance, pengguna: arg.pengguna, db: DB_EMU }));
  } else {
    const url = arg.url ?? urlDb(DB_EMU);
    klien = await bukaKlien(url);
    tutup = () => klien.end();
    label = samarkan(url);
  }
  klien.on("notice", (n) => console.log(`  NOTICE: ${n.message}`));
  console.log(`terapkan-sql: lingkungan ${lingkungan} -> ${label}${arg.peran ? ` (SET ROLE ${arg.peran})` : ""}`);
  try {
    const { berkas } = await terapkanSql(klien, { lingkungan, peran: arg.peran });
    const baru = berkas.filter((b) => b.status !== "sama").length;
    console.log(`terapkan-sql: COMMIT, ${berkas.length} file(s) applied (${baru} new or changed)`);
  } finally {
    await tutup();
  }
}

if (adalahSkripUtama(import.meta.url)) {
  utama().then(
    () => process.exit(0),
    (err) => {
      console.error(`terapkan-sql: ROLLBACK: ${err instanceof Error ? err.message : err}`);
      process.exit(1);
    },
  );
}
