#!/usr/bin/env node
// Empties production before the first real nota (spec 11.2 "kosongkan-produksi guards", decision 46). The
// tool and its job are deleted after the first selling day (Sun 3 Jan 2027).
//
//   node tools/kosongkan-produksi.mjs --cloud --lingkungan produksi --ketik-proyek <project id> --ketik-kata KOSONGKAN
//        (the manual rilis.yml job passes the two typed values; production refuses to run anywhere else)
//   node tools/kosongkan-produksi.mjs --cloud --lingkungan latihan  ...same, for the practice project
//   node tools/kosongkan-produksi.mjs --lingkungan lokal --url <pg url> [--peran <role>] ...  a local database
//   --coba   shows what would be removed and checks the guards; removes nothing, needs no typed words
//
// The guards, in this order, all before anything is deleted:
//   1. --lingkungan names the environment; produksi and latihan need --cloud and an instance of that same
//      project, lokal needs a local --url: the practice or local name never reaches production or back;
//   2. the database must be of that kind (production has no _jalankan_aksi_pada, practice and local have);
//   3. production only from the manual workflow (GITHUB_ACTIONS and workflow_dispatch, a first attempt);
//   4. the typed project id (for lokal: the database name) and the word KOSONGKAN, as flags or at a prompt;
//   5. no nota dated 2027-01-01 or later (the 1 Jan test nota closes the window), checked again inside the
//      deleting transaction.
// Then, in one transaction, as the owner role: the 45 tables of schema.gql are emptied, periksa_aturan runs.
// Firebase Auth and rahasia_pengguna (PIN hashes) and _migrasi_sql are not touched, so users and PINs survive.
import { parseArgs } from "node:util";
import readline from "node:readline/promises";
import { adalahSkripUtama } from "./lib/koneksi.mjs";
import { KATA_KONFIRMASI, TABEL_DIKOSONGKAN, kosongkan, periksaKosongkan, tolakBukanJobManual, tolakKonfirmasi } from "./lib/kosongkan.mjs";
import { bukaSesuaiLingkungan, periksaPilihan } from "./lib/lingkungan.mjs";

const OPSI = {
  url: { type: "string" },
  cloud: { type: "boolean", default: false },
  lingkungan: { type: "string" },
  peran: { type: "string" },
  instance: { type: "string" },
  pengguna: { type: "string" },
  coba: { type: "boolean", default: false },
  "ketik-proyek": { type: "string" },
  "ketik-kata": { type: "string" },
};

async function tanya(pertanyaan) {
  if (!process.stdin.isTTY) return null;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(pertanyaan)).trim();
  } finally {
    rl.close();
  }
}

async function utama(argv, env = process.env) {
  const { values: a } = parseArgs({ args: argv, options: OPSI, strict: true });
  if (!a.lingkungan) throw new Error("--lingkungan is needed (lokal, latihan or produksi): it is never guessed");
  const { lingkungan, proyek } = periksaPilihan(a, { urlBolehLatihan: false });
  if (lingkungan === "produksi" && !a.coba) {
    const tolak = tolakBukanJobManual(env);
    if (tolak) throw new Error(tolak);
  }
  // what must be typed: the project id, or for a local database its name
  const harapan = proyek ?? decodeURIComponent(new URL(a.url ?? env.POS_PG_URL ?? "postgresql://x@127.0.0.1/posdb").pathname.slice(1));
  if (!harapan) throw new Error("cannot tell the database name from --url");

  const { klien, tutup, label } = await bukaSesuaiLingkungan(a, { urlBolehLatihan: false, wajibLatihan: true });
  try {
    console.log(`kosongkan-produksi: ${lingkungan} -> ${label}${a.coba ? " (--coba: nothing is removed)" : ""}`);
    const s = await periksaKosongkan(klien);
    if (s.kurang.length) throw new Error(`the database lacks table(s) of schema.gql: ${s.kurang.join(", ")} (is this the right database?)`);
    if (s.lebih.length) throw new Error(`the database has table(s) this tool does not know: ${s.lebih.join(", ")}: refusing to empty it`);
    const baris = Object.values(s.jumlah).reduce((x, y) => x + y, 0);
    console.log(`  ${TABEL_DIKOSONGKAN.length} tables, ${baris} rows would be removed; rahasia_pengguna (${s.pin} PIN rows) and _migrasi_sql stay`);
    for (const [t, n] of Object.entries(s.jumlah)) if (n > 0) console.log(`    ${t}: ${n}`);
    if (s.notaNyata > 0) {
      throw new Error(`refusing: ${s.notaNyata} nota dated 2027-01-01 or later exist (e.g. ${s.contohNota}); production can no longer be emptied`);
    }
    console.log("  guard: no nota dated 2027-01-01 or later");
    if (a.coba) {
      console.log("kosongkan-produksi: --coba done, nothing removed");
      return 0;
    }
    console.log("  Reminder: an approved opening count (HasilHitungAwal) must be exported BEFORE this, because it is removed too (11.2 step 4).");
    const diketik = {
      proyek: a["ketik-proyek"] ?? (await tanya(`Type the project id (${harapan}) to confirm: `)) ?? "",
      kata: a["ketik-kata"] ?? (await tanya(`Type ${KATA_KONFIRMASI} to confirm: `)) ?? "",
    };
    const tolak = tolakKonfirmasi(diketik, { proyek: harapan });
    if (tolak) throw new Error(`not confirmed: ${tolak}`);
    const hasil = await kosongkan(klien, { lingkungan });
    console.log(`kosongkan-produksi: COMMIT, ${TABEL_DIKOSONGKAN.length} tables emptied, periksa_aturan('${lingkungan}'): ${hasil.ok ? "ok" : "not ok"}`);
    console.log("  Next (11.2 step 3): pasang_awal, settings, users, items, prices, customers through the pipeline; PINs and Firebase accounts are unchanged.");
    return 0;
  } finally {
    await tutup();
  }
}

if (adalahSkripUtama(import.meta.url)) {
  utama(process.argv.slice(2)).then(
    (kode) => process.exit(kode),
    (err) => {
      console.error(`kosongkan-produksi: ${err instanceof Error ? err.message : err}`);
      process.exit(1);
    },
  );
}
