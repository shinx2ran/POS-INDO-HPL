#!/usr/bin/env node
// Rehearsal of the release order (spec 1.5, rev 3.8) against the LOCAL emulators: `npm run uji:rilis-emu`.
// What stands in for what:
//   1. dataconnect:sql:migrate   -> the SQL Connect emulator starts and reconciles posdb from schema.gql
//      setup step               -> tools/rilis.mjs siapkan-db on a local login standing in for pos-fungsi
//   2. terapkan-sql              -> tools/rilis.mjs terapkan --url posdb --lingkungan latihan
//   3. firebase deploy           -> the emulators restart (a second reconcile), and one hand-written trigger is
//                                   dropped, as a production reconcile could; the smoke test must then FAIL
//   4. terapkan-sql again        -> must restore it
//   5. smoke test                -> tools/rilis.mjs asap --lokal: periksa_aturan, route C's login, and both
//                                   callables answering UNAUTHENTICATED from the Functions emulator
// Always stops the emulators. Exit 0 only if every expectation held. Invented data only.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { henti, mulai } from "../emu.mjs";
import { AKAR, DB_EMU, EMU, bukaKlien, urlDb } from "../lib/koneksi.mjs";
import { asapDb } from "../lib/rilis.mjs";

const LOGIN = "uji_rilis_emu_fungsi";
const URL_DB = urlDb(DB_EMU);
const hasil = [];

function rilis(args) {
  const h = spawnSync(process.execPath, [path.join(AKAR, "tools", "rilis.mjs"), ...args], {
    cwd: AKAR,
    encoding: "utf8",
    env: { ...process.env, POS_PG_URL: URL_DB, POS_EMU_FUNCTIONS: EMU.functions },
  });
  return { status: h.status, semua: `${h.stdout}${h.stderr}` };
}

function harus(syarat, teks, rincian = "") {
  hasil.push({ ok: Boolean(syarat), teks });
  console.log(`${syarat ? "  ok  " : "  GAGAL"} ${teks}${!syarat && rincian ? `\n${rincian}` : ""}`);
}

async function denganDb(fn) {
  const k = await bukaKlien(URL_DB);
  try {
    return await fn(k);
  } finally {
    await k.end();
  }
}

async function utama() {
  try {
    console.log("1. emulators start: SQL Connect reconciles posdb (stands in for dataconnect:sql:migrate)");
    await mulai({ terapkan: false });

    console.log("1. setup step (siapkan-db)");
    await denganDb((k) => k.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${LOGIN}') THEN
      CREATE ROLE ${LOGIN} LOGIN NOSUPERUSER; END IF; END $$`));
    const s = rilis(["siapkan-db", "--url", URL_DB, "--login-fungsi", LOGIN]);
    harus(s.status === 0, "siapkan-db: pos_peran_fungsi and its member", s.semua);

    console.log("2. terapkan-sql");
    const t1 = rilis(["terapkan", "--url", URL_DB, "--lingkungan", "latihan"]);
    harus(t1.status === 0 && /periksa_aturan\('latihan'\): ok/.test(t1.semua), "step 2: terapkan-sql, periksa_aturan ok", t1.semua);

    console.log("3. deploy: the emulators restart (reconcile again); one trigger is dropped as a reconcile could");
    await henti();
    await mulai({ terapkan: false });
    await denganDb((k) => k.query("DROP TRIGGER IF EXISTS toko_penjaga ON toko"));
    const sebelum = await denganDb((k) => asapDb(k, { lingkungan: "latihan", loginFungsi: LOGIN }));
    harus(sebelum.some((g) => /periksa_aturan\('latihan'\) not ok/.test(g) && /toko_penjaga/.test(g)), "after the deploy, before step 4: the smoke test reports the missing trigger", JSON.stringify(sebelum));

    console.log("4. terapkan-sql again");
    const t2 = rilis(["terapkan", "--url", URL_DB, "--lingkungan", "latihan"]);
    harus(t2.status === 0 && /periksa_aturan\('latihan'\): ok/.test(t2.semua), "step 4: terapkan-sql restores it, periksa_aturan ok", t2.semua);

    console.log("5. smoke test");
    const a = rilis(["asap", "--lokal", "--lingkungan", "latihan", "--login-fungsi", LOGIN]);
    harus(a.status === 0 && /asap: latihan: passed/.test(a.semua), "step 5: smoke test passes (database; aksiPos, pinPos and buatTautanHitung answer UNAUTHENTICATED, tautanHitung and bacaBarisHitung MUATAN_TIDAK_VALID)", a.semua);
  } finally {
    await henti().catch(() => {});
    await denganDb(async (k) => {
      await k.query(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${LOGIN}') THEN
        EXECUTE 'REVOKE pos_peran_fungsi FROM ${LOGIN}'; EXECUTE 'DROP ROLE ${LOGIN}'; END IF; END $$`);
    }).catch((e) => console.log(`(cleanup: ${e.message})`));
  }
  const gagal = hasil.filter((h) => !h.ok).length;
  console.log(`\nuji:rilis-emu: ${hasil.length - gagal} of ${hasil.length} expectations held`);
  return gagal === 0 && hasil.length === 5 ? 0 : 1;
}

utama().then(
  (kode) => process.exit(kode),
  (err) => {
    console.error(`uji:rilis-emu: ${err instanceof Error ? err.stack : err}`);
    process.exit(1);
  },
);
