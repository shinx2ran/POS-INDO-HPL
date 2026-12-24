// Text lint of the hand-written SQL (spec 1.5 "file rules", 4.1 "No routine body reads the clock",
// 4.2 error codes). Pure file reads, no database. Comments are stripped before every scan; single-quoted
// strings are stripped for the DDL-shape rules (0990 holds expected index/trigger texts as literals) but
// kept for the clock rule (an EXECUTE format('... now() ...') would read the clock too).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AKAR } from "../../tools/lib/koneksi.mjs";

const DIR_MIGRASI = path.join(AKAR, "db", "migrations");
const DIR_LATIHAN = path.join(AKAR, "db", "latihan");
const sqlDi = (dir: string) =>
  fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().map((f) => path.join(dir, f)) : [];
const MIGRASI = sqlDi(DIR_MIGRASI);
const SEMUA = [...MIGRASI, ...sqlDi(DIR_LATIHAN)];
const nama = (f: string) => path.relative(AKAR, f);

/** Removes -- and block comments, keeping string and dollar-quoted text (and line count) intact. */
export function tanpaKomentar(sql: string): string {
  let out = "";
  let i = 0;
  let dolar: string | null = null; // the open $tag$, if any
  while (i < sql.length) {
    if (dolar) {
      if (sql.startsWith(dolar, i)) { out += dolar; i += dolar.length; dolar = null; continue; }
      // inside a body: comments of the body are code comments too
    }
    const c = sql[i];
    if (c === "-" && sql[i + 1] === "-") {
      while (i < sql.length && sql[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && sql[i + 1] === "*") {
      const j = sql.indexOf("*/", i + 2);
      const potong = sql.slice(i, j < 0 ? sql.length : j + 2);
      out += potong.replace(/[^\n]/g, " ");
      i += potong.length;
      continue;
    }
    if (c === "'") {
      let j = i + 1;
      while (j < sql.length && !(sql[j] === "'" && sql[j + 1] !== "'")) j += sql[j] === "'" ? 2 : 1;
      out += sql.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (!dolar && c === "$") {
      const m = /^\$[A-Za-z_]*\$/.exec(sql.slice(i));
      if (m) { dolar = m[0]; out += dolar; i += dolar.length; continue; }
    }
    out += c;
    i++;
  }
  return out;
}
/** Replaces the contents of single-quoted strings by spaces. */
const tanpaString = (sql: string) => sql.replace(/'(?:[^']|'')*'/g, (s) => `'${" ".repeat(s.length - 2)}'`);

/** The CREATE [OR REPLACE] FUNCTION statements of a file: name and the whole text up to the closing $tag$. */
function fungsiDi(sql: string): { nama: string; teks: string }[] {
  const hasil: { nama: string; teks: string }[] = [];
  const re = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?([a-z_0-9]+)\s*\(/gi;
  for (let m = re.exec(sql); m; m = re.exec(sql)) {
    const buka = /\$[A-Za-z_]*\$/.exec(sql.slice(m.index));
    if (!buka) continue;
    const awal = m.index + buka.index + buka[0].length;
    const akhir = sql.indexOf(buka[0], awal);
    hasil.push({ nama: m[1].toLowerCase(), teks: sql.slice(m.index, akhir + buka[0].length) });
  }
  return hasil;
}

const teks = new Map(SEMUA.map((f) => [f, tanpaKomentar(fs.readFileSync(f, "utf8"))]));

describe("the stripper itself", () => {
  it("drops comments, keeps strings and bodies", () => {
    expect(tanpaKomentar("a -- now()\nb /* now() */ c 'x -- y' $$ d -- e\n $$")).toBe("a \nb             c 'x -- y' $$ d \n $$");
  });
  it("finds the migration files", () => {
    expect(MIGRASI.map((f) => path.basename(f))).toContain("0040_cek.sql");
  });
});

/** The hand-written tables (0020_tabel_tangan.sql): rahasia_pengguna (2.3.5) and [rev 3.56] kunci_urut (2.3.57). */
const TABEL_TANGAN = ["rahasia_pengguna", "kunci_urut"];

describe("file rules (1.5): every file is re-runnable and never reshapes a managed table", () => {
  it.each(SEMUA.map((f) => [nama(f), f]))("%s", (_n, f) => {
    const s = tanpaString(teks.get(f)!);
    const salah: string[] = [];
    if (/\bDROP\s+TABLE\b/i.test(s)) salah.push("DROP TABLE");
    // CHECK / UNIQUE / FK / ADD CONSTRAINT only inside a hand-written table's CREATE TABLE
    const tanpaTabelTangan = TABEL_TANGAN.reduce((x, t) => x.replace(new RegExp(`CREATE\\s+TABLE\\s+IF\\s+NOT\\s+EXISTS\\s+${t}\\s*\\([\\s\\S]*?\\n\\);`, "i"), ""), s);
    for (const [label, re] of [["ADD CONSTRAINT", /\bADD\s+CONSTRAINT\b/i], ["CHECK (", /\bCHECK\s*\(/i],
      ["UNIQUE constraint", /\bUNIQUE\s*\(/i], ["FOREIGN KEY", /\bFOREIGN\s+KEY\b/i], ["REFERENCES", /\bREFERENCES\b/i],
      ["ALTER CONSTRAINT / DROP CONSTRAINT", /\b(ALTER|DROP)\s+CONSTRAINT\b/i]] as const) {
      if (re.test(tanpaTabelTangan)) salah.push(label);
    }
    // (a CREATE TRIGGER ... EXECUTE FUNCTION is not a function definition)
    for (const m of s.matchAll(/\bCREATE\s+(?!OR\s+REPLACE\b)(?:(?!TRIGGER\b|EXECUTE\b)\w+\s+)*?FUNCTION\b/gi)) salah.push(`not OR REPLACE: ${m[0]}`);
    for (const m of s.matchAll(/\bCREATE\s+(?:UNIQUE\s+)?INDEX\s+(?!IF\s+NOT\s+EXISTS\b)(\w+)/gi)) salah.push(`index without IF NOT EXISTS: ${m[1]}`);
    for (const m of s.matchAll(/\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)/gi)) {
      if (!/IF\s+NOT\s+EXISTS/i.test(m[0]) || !TABEL_TANGAN.includes(m[1]!)) salah.push(`CREATE TABLE ${m[1]}`);
    }
    // a literal CREATE TRIGGER x ON t is preceded by DROP TRIGGER IF EXISTS x ON t (dynamic %I ones are in DO loops)
    for (const m of s.matchAll(/\bCREATE\s+TRIGGER\s+([a-z_0-9]+)\s[\s\S]*?\bON\s+(?:public\.)?([a-z_0-9]+)/gi)) {
      const sebelum = s.slice(0, m.index);
      if (!new RegExp(`DROP\\s+TRIGGER\\s+IF\\s+EXISTS\\s+${m[1]}\\s+ON\\s+(?:public\\.)?${m[2]}\\b`, "i").test(sebelum)) {
        salah.push(`CREATE TRIGGER ${m[1]} without DROP TRIGGER IF EXISTS before it`);
      }
    }
    expect(salah).toEqual([]);
  });
  it("only 0020_tabel_tangan.sql creates a table, and it holds the only CHECKs", () => {
    const pembuat = SEMUA.filter((f) => /\bCREATE\s+TABLE\b/i.test(tanpaString(teks.get(f)!))).map(nama);
    expect(pembuat).toEqual([path.join("db", "migrations", "0020_tabel_tangan.sql")]);
  });
});

// 4.1: the clock is read only in the entry points, the route B trigger, the duration measurement in
// _proses_aksi (clock_timestamp only) and view SQL. None of these exists before milestone 2, so today no
// migration may read the clock at all; the allowance is written now so those files pass unchanged.
const JAM = /\b(now\s*\(|current_date\b|current_timestamp\b|current_time\b|localtimestamp\b|localtime\b|clock_timestamp\s*\(|statement_timestamp\s*\(|transaction_timestamp\s*\(|timeofday\s*\()/gi;
const BOLEH_JAM: Record<string, RegExp> = {
  jalankan_aksi: JAM, jalankan_aksi_server: JAM, jalankan_aksi_pipa: JAM, _permintaan_aksi_proses: JAM,
  // [Builder decision] the bootstrap (0300) has no ctx and no action to take its time from: it reads now()
  pasang_awal: JAM,
  _proses_aksi: /\bclock_timestamp\s*\(/gi,
};
describe("no routine body reads the clock (4.1)", () => {
  it.each(MIGRASI.map((f) => [nama(f), f]))("%s", (_n, f) => {
    let s = teks.get(f)!;
    const salah: string[] = [];
    for (const fn of fungsiDi(s)) {
      const boleh = BOLEH_JAM[fn.nama];
      if (boleh) s = s.replace(fn.teks, fn.teks.replace(boleh, (x) => " ".repeat(x.length)));
    }
    s = s.replace(/\bCREATE\s+(?:OR\s+REPLACE\s+)?VIEW\b[\s\S]*?;/gi, ""); // view SQL may say tanggal_wib(now())
    for (const m of s.matchAll(JAM)) salah.push(`${m[0]} at line ${s.slice(0, m.index).split("\n").length}`);
    expect(salah).toEqual([]);
  });
  it("the scan catches a clock call in a body, and spares the allowed ones", () => {
    const contoh = tanpaKomentar(`CREATE OR REPLACE FUNCTION _proses_aksi() RETURNS int LANGUAGE plpgsql AS $$
      BEGIN PERFORM clock_timestamp(); PERFORM now(); END $$;
      CREATE OR REPLACE FUNCTION jalankan_aksi() RETURNS int LANGUAGE sql AS $f$ SELECT now() $f$;`);
    let s = contoh;
    for (const fn of fungsiDi(s)) s = s.replace(fn.teks, fn.teks.replace(BOLEH_JAM[fn.nama], (x) => " ".repeat(x.length)));
    expect([...s.matchAll(JAM)].map((m) => m[0])).toEqual(["now("]); // the now() in _proses_aksi
  });
});

describe("the time-shifted entry stays out of production files (4.1, 11.3)", () => {
  it("no file in db/migrations creates _jalankan_aksi_pada", () => {
    const ada = MIGRASI.filter((f) => /\bFUNCTION\s+(?:public\.)?_jalankan_aksi_pada\b/i.test(tanpaString(teks.get(f)!)));
    expect(ada.map(nama)).toEqual([]);
  });
});

describe("every code raised has an Appendix A message (4.2)", () => {
  const dasar = teks.get(path.join(DIR_MIGRASI, "0010_dasar.sql"))!;
  const badan = /FUNCTION\s+pesan_kode\s*\([\s\S]*?\$\$([\s\S]*?)\$\$/i.exec(dasar)![1];
  const DIKENAL = new Set([...badan.matchAll(/\(\s*'([A-Z][A-Z0-9_]*)'\s*,\s*'/g)].map((m) => m[1]));
  it("pesan_kode holds the 230 Appendix A codes plus the 5 guard codes (rev 3.56; kode.test.ts compares them)", () => {
    expect(DIKENAL.size).toBe(235);
  });
  it("every _tolak('KODE' literal in db/**/*.sql is one of them", () => {
    const tidak: string[] = [];
    for (const [f, s] of teks) {
      for (const m of s.matchAll(/_tolak\s*\(\s*'([A-Z][A-Z0-9_]*)'/g)) if (!DIKENAL.has(m[1])) tidak.push(`${nama(f)}: ${m[1]}`);
    }
    expect(tidak).toEqual([]);
    expect([...teks.values()].some((s) => /_tolak\s*\(\s*'/.test(s))).toBe(true);
  });
  // PT422 invariants that are not Appendix A codes: they reach the caller as ATURAN_DILANGGAR (4.2) with the
  // literal kept in daftar_galat. ATURAN:<t>:<rule> (0040) and bagi_bulat's argument check (0010, hitung build).
  const INVARIAN = new Set(["ATURAN", "BAGI_BULAT_TIDAK_VALID"]);
  it("every RAISE EXCEPTION '<KODE>: literal is one of them, or a listed PT422 invariant", () => {
    const tidak: string[] = [];
    for (const [f, s] of teks) {
      for (const m of s.matchAll(/RAISE\s+EXCEPTION\s+'([A-Z][A-Z0-9_]*):/g)) {
        if (!INVARIAN.has(m[1]) && !DIKENAL.has(m[1])) tidak.push(`${nama(f)}: ${m[1]}`);
      }
    }
    expect(tidak).toEqual([]);
  });
});

// 4.1 "Privileges" item 2: the writer's allowlist. The view helpers are STABLE or IMMUTABLE, take no lock
// and write nothing. [Builder decision] jalankan_aksi and jalankan_aksi_server are the two action entries
// on the same list: they write by design (SECURITY DEFINER), so this rule covers the rest of the list.
const IZIN_PENULIS = ["jalankan_aksi", "jalankan_aksi_server", "tanggal_wib", "bagi_bulat", "_saldo_tempo", "_iso",
  "_sisa_utang", "_sisa_terbuka", "_stok_pada", "_biaya_terakhir", "_baris_hitung_berlaku", "_nilai_fifo_pratinjau",
  "_status_opname", "_kredit_ppn_efektif", "_selisih_faktur", "_saldo_kas", "_diterima_po_baris", "_status_po", "_status_slip", "_saldo_komisi",
  "_komisi_dibayar_nota"];
const ENTRI = new Set(["jalankan_aksi", "jalankan_aksi_server"]);
describe("the writer's allowlist (4.1): every view helper is STABLE or IMMUTABLE, takes no lock and writes nothing", () => {
  const ditemukan = new Map<string, string[]>();
  for (const f of MIGRASI) {
    for (const fn of fungsiDi(tanpaString(teks.get(f)!))) {
      if (IZIN_PENULIS.includes(fn.nama)) ditemukan.set(fn.nama, [...(ditemukan.get(fn.nama) ?? []), fn.teks]);
    }
  }
  it("the helpers that exist now are found (tanggal_wib, bagi_bulat, _iso, _saldo_tempo)", () => {
    expect([...ditemukan.keys()].filter((n) => !ENTRI.has(n)).sort()).toEqual(
      expect.arrayContaining(["_iso", "_saldo_tempo", "bagi_bulat", "tanggal_wib"]));
  });
  it.each(IZIN_PENULIS.filter((n) => !ENTRI.has(n)))("%s", (n) => {
    const salah: string[] = [];
    for (const t of ditemukan.get(n) ?? []) {
      if (!/\b(STABLE|IMMUTABLE)\b/i.test(t)) salah.push("not STABLE or IMMUTABLE");
      if (/\bSECURITY\s+DEFINER\b/i.test(t)) salah.push("SECURITY DEFINER");
      for (const [label, re] of [["FOR UPDATE", /\bFOR\s+(NO\s+KEY\s+)?UPDATE\b/i], ["INSERT", /\bINSERT\s+INTO\b/i],
        ["UPDATE", /\bUPDATE\s+\w+\s+SET\b/i], ["DELETE", /\bDELETE\s+FROM\b/i]] as const) {
        if (re.test(t)) salah.push(label);
      }
    }
    expect(salah).toEqual([]);
  });
});

// 9 rule 4: the client-facing code never names the time-shifted entry, the pipeline entry, the processor,
// or the routine marker.
const DILARANG = /(_jalankan_aksi_pada|jalankan_aksi_pipa|_proses_aksi|pos\.rutin)/;
function berkasDi(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" || e.name === ".dataconnect" || e.name === "lib" ? [] : berkasDi(p);
    return [p];
  });
}
describe("client-facing files never name the internal entries (9 rule 4)", () => {
  const BERKAS = ["dataconnect", path.join("functions", "src"), path.join("web", "src")].flatMap((d) => berkasDi(path.join(AKAR, d)));
  it("finds the connector files", () => {
    expect(BERKAS.map((f) => path.basename(f))).toContain("aksi.gql");
  });
  it.each(BERKAS.map((f) => [nama(f), f]))("%s", (_n, f) => {
    const s = fs.readFileSync(f, "utf8");
    expect(DILARANG.exec(s)?.[0] ?? null).toBeNull();
  });
  it("the scan catches a mention", () => {
    expect(DILARANG.test("SELECT _jalankan_aksi_pada(now(), ...)")).toBe(true);
    expect(DILARANG.test("set_config('pos.rutin', 'x', true)")).toBe(true);
  });
});
