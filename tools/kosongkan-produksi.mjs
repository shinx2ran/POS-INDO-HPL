#!/usr/bin/env node
// Empties production before the first real nota (spec 11.2 "kosongkan-produksi guards", decision 46). The
// tool and its job are deleted after the first selling day (Sun 3 Jan 2027).
//
//   node tools/kosongkan-produksi.mjs --cloud --lingkungan produksi --ketik-proyek <project id> --ketik-kata KOSONGKAN
//        (the manual rilis.yml job passes the two typed values; production refuses to run anywhere else)
//   node tools/kosongkan-produksi.mjs --cloud --lingkungan latihan  ...same, for the practice project
//   node tools/kosongkan-produksi.mjs --lingkungan lokal --url <pg url> [--peran <role>] ...  a local database
//   --tanpa-pulih   only empties: staff and store settings are NOT put back (an escape hatch, see below)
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
// Then, in one transaction, as the owner role: the 49 tables of schema.gql are emptied, periksa_aturan runs.
// Firebase Auth and rahasia_pengguna (PIN hashes), _migrasi_sql and [rev 3.56] kunci_urut (the lock counters) are not touched, so users
// and PINs survive.
// In that same transaction the staff (users, memberships) and the stores (same ids, same settings) are put back, unless
// --tanpa-pulih is given or the database has no active owner. What does not come back: the rehearsal nota header, the
// tax settings (one fresh non-PKP row per store) and mulai jual (2027-01-01). A failure there undoes the emptying too.
import { parseArgs } from "node:util";
import readline from "node:readline/promises";
import { adalahSkripUtama } from "./lib/koneksi.mjs";
import { KATA_KONFIRMASI, TABEL_DIKOSONGKAN, ambilPotret, kosongkan, pemilikPotret, periksaKosongkan, tolakBukanJobManual, tolakKonfirmasi } from "./lib/kosongkan.mjs";
import { bukaSesuaiLingkungan, periksaPilihan } from "./lib/lingkungan.mjs";
import { MULAI_JUAL_ASLI } from "./lib/tahap.mjs";

const OPSI = {
  url: { type: "string" },
  cloud: { type: "boolean", default: false },
  lingkungan: { type: "string" },
  peran: { type: "string" },
  instance: { type: "string" },
  pengguna: { type: "string" },
  coba: { type: "boolean", default: false },
  "tanpa-pulih": { type: "boolean", default: false },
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
    console.log(`  ${TABEL_DIKOSONGKAN.length} tables, ${baris} rows would be removed; rahasia_pengguna (${s.pin} PIN rows), _migrasi_sql and kunci_urut stay`);
    for (const [t, n] of Object.entries(s.jumlah)) if (n > 0) console.log(`    ${t}: ${n}`);
    if (s.notaNyata > 0) {
      throw new Error(`refusing: ${s.notaNyata} nota dated 2027-01-01 or later exist (e.g. ${s.contohNota}); production can no longer be emptied`);
    }
    console.log("  guard: no nota dated 2027-01-01 or later");
    const potret = await ambilPotret(klien);
    if (!a["tanpa-pulih"] && pemilikPotret(potret)) {
      console.log(`  put back in the same step: ${potret.toko.length} stores with their settings, ${potret.pengguna.length} users, ${potret.anggota.length} memberships`);
      console.log(`  reset: the rehearsal nota header, the tax settings (non-PKP) and mulai jual (${MULAI_JUAL_ASLI})`);
    } else {
      console.log(`  NOT put back: stores, users and memberships (${a["tanpa-pulih"] ? "--tanpa-pulih" : "the database has no active owner"})`);
    }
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
    const hasil = await kosongkan(klien, { lingkungan, pulihkan: !a["tanpa-pulih"] });
    console.log(`kosongkan-produksi: COMMIT, ${TABEL_DIKOSONGKAN.length} tables emptied, periksa_aturan('${lingkungan}'): ${hasil.ok ? "ok" : "not ok"}`);
    const p = hasil.pulih;
    if (p) {
      console.log(`  Staff put back: ${p.pengguna} users, ${p.anggota} memberships. PINs and Firebase accounts are unchanged.`);
      // [rev 3.56] only when nobody owns every store: the stores are set up through one owner, who then has a row in a store that was not theirs
      if (p.anggotaSisa > 0) console.log(`  ${p.anggotaSisa} switched-off membership (role kasir, no access) was made for the owner the stores were set up through, in a store that was not theirs. Leave it switched off.`);
      console.log(`  Store settings were kept. Nota header reset in ${p.judulDireset} store(s), where it held the rehearsal text.`);
      console.log(`  Tax settings (the commission rules on them included) were reset to the standard non-PKP ones from ${p.pajakMulai}. The owner adds the PKP date in the app.`);
      console.log(`  Mulai jual is now ${MULAI_JUAL_ASLI} in every store.`);
      console.log("  Next (11.2 step 3): check Pengaturan toko (the real nota header) in the app, then load items, prices and customers again.");
      // [rev 3.56] the stores keep their ids, so a till's own copy of the item list is not thrown away by itself
      console.log("  On EVERY till, phone and PC that was used before: open Kasir and press 'Muat ulang katalog' once the items are loaded again (else removed items stay in the search for up to 12 hours).");
    } else {
      console.log("  Stores, users and memberships were NOT put back. PINs and Firebase accounts are unchanged.");
      console.log("  Next (11.2 step 3): set the stores and the owner up again (pasang-awal, with only the owner's sign-in account enabled), add the staff one by one, then items, prices and customers.");
    }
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
