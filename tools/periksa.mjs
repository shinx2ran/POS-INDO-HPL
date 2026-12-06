#!/usr/bin/env node
// Runs periksa_aturan(<lingkungan>) and prints its JSON (spec 1.5, 4.x). Exit 1 when ok is not true.
//
//   node tools/periksa.mjs [--lingkungan lokal|latihan|produksi] [--url <pg url>]
//   node tools/periksa.mjs --cloud --lingkungan produksi [--instance ...] [--pengguna ...]
import { parseArgs } from "node:util";
import { DB_EMU, adalahSkripUtama, bukaKlien, bukaKlienCloud, urlDb } from "./lib/koneksi.mjs";
import { LINGKUNGAN } from "./lib/migrasi.mjs";

const { values: arg } = parseArgs({
  options: {
    url: { type: "string" },
    cloud: { type: "boolean", default: false },
    lingkungan: { type: "string", default: "lokal" },
    instance: { type: "string" },
    pengguna: { type: "string" },
  },
  strict: true,
});

async function utama() {
  if (!LINGKUNGAN.includes(/** @type {any} */ (arg.lingkungan))) throw new Error(`--lingkungan must be one of ${LINGKUNGAN.join(", ")}`);
  let klien, tutup;
  if (arg.cloud) {
    ({ klien, tutup } = await bukaKlienCloud({ instance: arg.instance, pengguna: arg.pengguna, db: DB_EMU }));
  } else {
    klien = await bukaKlien(arg.url ?? urlDb(DB_EMU));
    tutup = () => klien.end();
  }
  try {
    const ada = await klien.query("SELECT to_regprocedure('periksa_aturan(text)') IS NOT NULL AS ada");
    if (!ada.rows[0].ada) throw new Error("periksa_aturan(text) does not exist (db/migrations/0990_periksa.sql not applied)");
    const r = await klien.query("SELECT periksa_aturan($1) AS hasil", [arg.lingkungan]);
    const hasil = r.rows[0].hasil;
    console.log(JSON.stringify(hasil, null, 2));
    return hasil && hasil.ok === true ? 0 : 1;
  } finally {
    await tutup();
  }
}

if (adalahSkripUtama(import.meta.url)) {
  utama().then(
    (kode) => process.exit(kode),
    (err) => {
      console.error(`periksa: ${err instanceof Error ? err.message : err}`);
      process.exit(1);
    },
  );
}
