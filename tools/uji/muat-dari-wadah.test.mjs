// tools/muat-dari-wadah.mjs and tools/lib/wadah.mjs: the tool as a real child process with an in-memory bucket behind the
// injected fetch, and the load tool's cloud route against a scratch local database (POS_SQL_PALSU_URL). The point of
// most checks: what is private reaches the uploaded report and NEVER the tool's own output. Invented data only.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import YAML from "yaml";
import { urlDb } from "../lib/koneksi.mjs";
import { idProyek, nama } from "../lib/rilis.mjs";
import { BATAS_BYTE, GalatWadah, bukaWadah } from "../lib/wadah.mjs";
import { susunArgumen } from "../muat-dari-wadah.mjs";
import { AKAR, PEMILIK_UJI, bukaKlien, folderSementara, siapkanServer } from "./bantu.mjs";
import { berkasBarang, berkasHitung, berkasPiutang, dbDunia } from "./saldo-bantu.mjs";

const RAHASIA_BADAN = "BADAN-JAWABAN-RAHASIA"; // in every refusal's body: must never be printed

/**
 * A fake Cloud Storage: `s.isi` maps object names to base64 text (or { besar: bytes }), pages of 2 names.
 * `s.tolak` maps list | download | upload to a status to answer. Self-contained: its source also runs in the child.
 */
function ambilPalsu(s) {
  s.panggilan = [];
  return async (alamat, init = {}) => {
    const u = new URL(alamat);
    const kerja = u.pathname.startsWith("/upload/") ? "upload" : u.searchParams.get("alt") === "media" ? "download" : "list";
    s.panggilan.push(`${kerja} ${u.pathname.split("/b/")[1].split("/")[0]}`);
    if (init.headers?.authorization !== "Bearer token-uji") return new Response(s.badan, { status: 401 });
    if (s.tolak?.[kerja]) return new Response(s.badan, { status: s.tolak[kerja] });
    if (kerja === "upload") {
      s.isi[u.searchParams.get("name")] = Buffer.from(init.body).toString("base64");
      return Response.json({ rahasia: s.badan });
    }
    if (kerja === "download") {
      const o = s.isi[decodeURIComponent(u.pathname.split("/o/")[1])];
      if (o === undefined) return new Response(s.badan, { status: 404 });
      const data = typeof o === "string" ? Buffer.from(o, "base64") : Buffer.alloc(o.besar);
      return new Response(data, { headers: s.tanpaUkuran ? {} : { "content-length": String(data.length) } });
    }
    const semua = Object.keys(s.isi).filter((n) => n.startsWith(u.searchParams.get("prefix"))).sort();
    const mulai = Number(u.searchParams.get("pageToken") ?? 0);
    const lagi = mulai + 2 < semua.length ? { nextPageToken: String(mulai + 2) } : {};
    return Response.json({ ...(semua.length ? { items: semua.slice(mulai, mulai + 2).map((name) => ({ name })) } : {}), ...lagi });
  };
}

const b64 = (x) => Buffer.from(x).toString("base64");
const DEPLOY = nama(idProyek("latihan")).dbDeploy;
const DEPLOY_PRODUKSI = nama(idProyek("produksi")).dbDeploy;
const PEMILIK = "firebaseowner_posdb_public"; // the role the load tool takes on the cloud route
const GITHUB = { GITHUB_ACTIONS: "true", GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_RUN_ATTEMPT: "1" };
const LUAR_GITHUB = { GITHUB_ACTIONS: "", GITHUB_EVENT_NAME: "", GITHUB_RUN_ATTEMPT: "" };

let dir;
let supir;
before(() => {
  dir = folderSementara("wadah");
  supir = path.join(dir, "supir.mjs");
  // the real tool with only the network and the sign-in replaced; the bucket's end state goes back in a file
  fs.writeFileSync(supir, `import fs from "node:fs";
import { utama } from ${JSON.stringify(pathToFileURL(path.join(AKAR, "tools", "muat-dari-wadah.mjs")).href)};
${ambilPalsu.toString()}
const [berkas, ...argv] = process.argv.slice(2);
const s = JSON.parse(fs.readFileSync(berkas, "utf8"));
const kode = await utama(argv, { ambil: ambilPalsu(s), token: async () => "token-uji" });
fs.writeFileSync(berkas, JSON.stringify(s));
process.exit(kode);
`);
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

let db;
let k;
let su;
const rolDibuat = [];
before(async () => {
  await siapkanServer();
  db = await dbDunia("wadah");
  k = await bukaKlien(db.url);
  su = await bukaKlien(urlDb("postgres"));
  for (const [r, opsi] of [[PEMILIK, "NOLOGIN"], [DEPLOY, "LOGIN"], [DEPLOY_PRODUKSI, "LOGIN"]]) {
    const ada = await su.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [r]);
    if (ada.rowCount) continue;
    await su.query(`CREATE ROLE ${su.escapeIdentifier(r)} ${opsi} NOSUPERUSER`);
    rolDibuat.push(r);
  }
  await su.query(`GRANT ${PEMILIK_UJI} TO ${PEMILIK}`);
  for (const r of [DEPLOY, DEPLOY_PRODUKSI]) await su.query(`GRANT ${PEMILIK} TO ${su.escapeIdentifier(r)}`);
});
after(async () => {
  await k?.end();
  await db?.hapus();
  if (!su) return;
  if (!rolDibuat.includes(PEMILIK)) await su.query(`REVOKE ${PEMILIK_UJI} FROM ${PEMILIK}`).catch(() => {});
  for (const r of rolDibuat.reverse()) await su.query(`DROP ROLE IF EXISTS ${su.escapeIdentifier(r)}`).catch(() => {});
  await su.end();
});

let ke = 0;
/** Runs the tool; `isi` maps object names to their bytes. Also proves, every time, that the temp folder is gone. */
function jalan(args, isi = {}, { env = LUAR_GITHUB, ...keadaan } = {}) {
  const berkas = path.join(dir, `keadaan-${++ke}.json`);
  const tmp = path.join(dir, `tmp-${ke}`);
  fs.mkdirSync(tmp);
  fs.writeFileSync(berkas, JSON.stringify({ badan: RAHASIA_BADAN, ...keadaan, isi: Object.fromEntries(Object.entries(isi).map(([n, x]) => [n, x.besar ? x : b64(x)])) }));
  const h = spawnSync(process.execPath, [supir, berkas, ...args], { cwd: AKAR, encoding: "utf8", timeout: 300_000,
    env: { ...process.env, POS_SQL_PALSU_URL: urlDb("postgres"), POS_SQL_PALSU_DB: db.db, TMPDIR: tmp, ...env } });
  const s = JSON.parse(fs.readFileSync(berkas, "utf8"));
  const publik = `${h.stdout}\n${h.stderr}`;
  assert.deepEqual(fs.readdirSync(tmp), [], "the temp folder is gone");
  assert.ok(!publik.includes(RAHASIA_BADAN), publik);
  const laporan = Object.keys(s.isi).filter((n) => n.startsWith("keluar/"));
  return { status: h.status, publik, laporan, teks: laporan.length ? Buffer.from(s.isi[laporan[0]], "base64").toString("utf8") : null, panggilan: s.panggilan, tmp };
}
const latihan = (jenis, toko, ...lain) => ["--lingkungan", "latihan", "--jenis", jenis, "--toko", toko, ...lain];

const TABEL = ["batch_saldo_awal", "lapisan_stok", "mutasi_stok", "piutang_awal", "sesi_kas", "permintaan_aksi", "log_audit"];
async function jejak() {
  const r = await k.query(TABEL.map((t) => `SELECT '${t}' AS t, count(*)::int AS n FROM ${t}`).join(" UNION ALL "));
  return Object.fromEntries(r.rows.map((x) => [x.t, x.n]));
}

// 7 kaleng at Rp 61.237 = Rp 428.659
const HITUNG = berkasHitung([{ nama: "Hitung", baris: [["UJI-T2", 7]] }]);
const BARANG = berkasBarang([["UJI-T2", "kaleng", 1, 61237]]);

describe("the load through the bucket, against a database", () => {
  it("a dry run writes nothing to the database, ignores unknown files and uploads the full report", async () => {
    const awal = await jejak();
    const h = jalan(latihan("stok", "TOKO2"), { "masuk/TOKO2/": "", "masuk/TOKO2/hitung.xlsx": HITUNG, "masuk/TOKO2/templat-barang.xlsx": BARANG,
      "masuk/TOKO2/Daftar Rahasia.xlsx": "x", "masuk/TOKO2/lama/hitung.xlsx": "x", "masuk/CV/templat-pelanggan.xlsx": "x" });
    assert.equal(h.status, 0, h.publik + h.teks);
    assert.deepEqual(await jejak(), awal);
    assert.equal(h.laporan.length, 1);
    assert.match(h.laporan[0], /^keluar\/TOKO2\/\d{8}-\d{6}Z-stok-coba\.txt$/);
    // the whole public output, word for word
    assert.equal(h.publik.trim(), [
      "Opening load: environment latihan, jenis stok, toko TOKO2, dry run (nothing is written to the database)",
      "Files found in masuk/TOKO2/: hitung.xlsx, templat-barang.xlsx; other names ignored: 2",
      "Result: OK",
      `Report: ${h.laporan[0]} in the bucket indo-hpl-pos-latihan-saldo-awal`,
    ].join("\n"));
    assert.ok(h.panggilan.every((p) => p.endsWith(" indo-hpl-pos-latihan-saldo-awal")));
    assert.match(h.teks, /exit code 0/);
    assert.match(h.teks, /SIMULASI SELESAI/);
    assert.match(h.teks, /Rp 428\.659/);
    assert.ok(h.teks.includes(`${h.tmp}/saldo-awal-`), "the files lay in a fresh folder under the temp folder, which is empty now");
  });

  it("an item name, an amount and a customer's row from the files reach the report and never the public output", () => {
    const barang = jalan(latihan("stok", "TOKO2"), {
      "masuk/TOKO2/hitung.xlsx": berkasHitung([{ nama: "Hitung", baris: [["Lampu Karangan Zamrud", 3], ["UJI-T2", 7]] }]),
      "masuk/TOKO2/templat-barang.xlsx": berkasBarang([["UJI-T2", "kaleng", 1, "61237,5"]]) });
    assert.equal(barang.status, 1);
    const piutang = jalan(latihan("piutang_awal", "CV"), {
      "masuk/CV/templat-pelanggan.xlsx": berkasPiutang([["Bapak Karangan Zamrud", "CV", "NK-7731", "2026-11-03", null, 7654321, "Ya", null], ["PLG-A", "CV", "NK-7732", "2026-11-04", null, 1234567, "Ya", null]]) });
    assert.equal(piutang.status, 1);
    // the load tool quotes a bad line of a row-number file in its error output
    const galat = jalan(latihan("piutang_awal", "CV"), {
      "masuk/CV/templat-pelanggan.xlsx": berkasPiutang([["PLG-A", "CV", "x", "2026-11-04", null, 1000, "Ya", null]]), "masuk/CV/muat-juga.txt": "utang Karangan Zamrud 7.654.321\n" });
    assert.equal(galat.status, 1);
    for (const [h, rahasia] of [[barang, ["lampu karangan zamrud", "61237,5"]], [piutang, ["karangan zamrud", "1.234.567"]], [galat, ["karangan zamrud", "7.654.321"]]]) {
      for (const r of rahasia) {
        assert.ok(h.teks.toLowerCase().includes(r), `${r} is not in the report:\n${h.teks}`);
        assert.ok(!h.publik.toLowerCase().includes(r), h.publik);
      }
      assert.match(h.publik, /Result: MASALAH or refused/);
      assert.doesNotMatch(h.publik, /zamrud|karangan|UJI-|PLG-|NK-|Rp|Error/i);
    }
  });

  it("a real run loads; the same files again are refused with the reason only in the report", async () => {
    const isi = { "masuk/TOKO2/hitung.xlsx": HITUNG, "masuk/TOKO2/templat-barang.xlsx": BARANG };
    const h = jalan(latihan("stok", "TOKO2", "--muat", "--nomor-batch", "WADAH-1"), isi);
    assert.equal(h.status, 0, h.publik + h.teks);
    assert.match(h.publik, /REAL RUN[^]*Result: OK/);
    assert.match(h.laporan[0], /Z-stok-muat\.txt$/);
    const b = await k.query("SELECT nomor_batch, total_nilai::text AS nilai FROM batch_saldo_awal WHERE jenis = 'stok'");
    assert.deepEqual(b.rows, [{ nomor_batch: "WADAH-1", nilai: "428659" }]);
    const awal = await jejak();
    const lagi = jalan(latihan("stok", "TOKO2", "--muat"), isi);
    assert.equal(lagi.status, 1);
    assert.match(lagi.teks, /sudah punya muatan stok awal: batch WADAH-1/);
    assert.doesNotMatch(lagi.publik, /WADAH-1/);
    assert.deepEqual(await jejak(), awal);
  });

  it("modal_awal and stok-nol need no file; the float is the store's own Modal awal laci; a failed upload after a real load is exit 2", async () => {
    const nol = jalan(latihan("stok-nol", "CV"));
    assert.equal(nol.status, 0, nol.publik + nol.teks);
    assert.match(nol.teks, /muatan stok KOSONG untuk toko CV/);
    const h = jalan(latihan("modal_awal", "CV", "--muat"), {}, { tolak: { upload: 403 } });
    assert.equal(h.status, 2, h.publik);
    assert.deepEqual(h.laporan, []);
    assert.match(h.publik, /Result: OK\nThe report could NOT be uploaded: upload: refused by Cloud Storage \(HTTP 403\)\nThe load itself was done: do not run it again\n/);
    assert.doesNotMatch(h.publik, /Rp|300/);
    const s = await k.query("SELECT modal_awal::text AS m FROM sesi_kas s JOIN toko t ON t.id = s.toko_id WHERE t.kode = 'CV'");
    assert.deepEqual(s.rows, [{ m: "300000" }]); // the default of pasang_awal
  });
});

describe("refusals before the load tool runs", () => {
  it("a missing needed file ends the run with its fixed name; nothing is fetched or uploaded", () => {
    const h = jalan(latihan("stok", "CV"), { "masuk/CV/templat-barang.xlsx": "x", "masuk/CV/Hitung.xlsx": "x" }); // names must match exactly
    assert.equal(h.status, 1);
    assert.match(h.publik, /Refused: needed file missing in masuk\/CV\/: hitung\.xlsx\. Nothing was run\./);
    assert.ok(h.panggilan.every((p) => p.startsWith("list ")), h.panggilan.join());
  });

  it("an object over 20 MB, a refused list and a refused download stop the run", () => {
    const besar = jalan(latihan("piutang_awal", "CV"), { "masuk/CV/templat-pelanggan.xlsx": { besar: BATAS_BYTE + 1 } });
    assert.equal(besar.status, 1);
    assert.match(besar.publik, /Refused: templat-pelanggan\.xlsx could not be fetched: download: the object is larger than 20 MB\. Nothing was run\./);
    const daftar = jalan(latihan("modal_awal", "CV"), {}, { tolak: { list: 404 } });
    assert.equal(daftar.status, 1);
    assert.match(daftar.publik, /Refused or stopped: list: refused by Cloud Storage \(HTTP 404\)/);
    const unduh = jalan(latihan("piutang_awal", "CV"), { "masuk/CV/templat-pelanggan.xlsx": "x" }, { tolak: { download: 403 } });
    assert.equal(unduh.status, 1);
    assert.match(unduh.publik, /templat-pelanggan\.xlsx could not be fetched: download: refused by Cloud Storage \(HTTP 403\)/);
    for (const h of [besar, daftar, unduh]) assert.deepEqual(h.laporan, []);
  });

  it("production runs only from the manual workflow, dry run included; elsewhere the bucket is not even asked", async () => {
    const args = ["--lingkungan", "produksi", "--jenis", "modal_awal", "--toko", "CV"];
    for (const env of [LUAR_GITHUB, { ...GITHUB, GITHUB_EVENT_NAME: "push" }, { ...GITHUB, GITHUB_RUN_ATTEMPT: "2" }]) {
      for (const lain of [[], ["--muat"]]) {
        const h = jalan([...args, ...lain], {}, { env });
        assert.equal(h.status, 1);
        assert.match(h.publik, /production is loaded only from the manual job/);
        assert.deepEqual(h.panggilan, []);
      }
    }
    // from the workflow it goes on, with production's own bucket; the load tool then refuses this practice-kind database
    const h = jalan(args, {}, { env: GITHUB });
    assert.equal(h.status, 1);
    assert.match(h.teks, /practice or local database, not production/);
    assert.ok(h.panggilan.length > 0 && h.panggilan.every((p) => p.endsWith(" kasir-toko-ih-saldo-awal")));
  });

  it("wrong options are refused without repeating what was typed", () => {
    for (const a of [latihan("stok", "TOKO-ZAMRUD"), latihan("zamrud", "CV"), ["--zamrud"], latihan("stok", "CV", "--opname", "zamrud"), latihan("stok", "CV", "--tanggal", "zamrud"),
      latihan("modal_awal", "CV", "--stok-tambahan"), latihan("piutang_awal", "CV", "--tanggal-hitung", "2026-12-31"), ["--lingkungan", "lokal", "--jenis", "stok", "--toko", "CV"]]) {
      const h = jalan(a);
      assert.equal(h.status, 1, a.join(" "));
      assert.match(h.publik, /Refused or stopped: (--|the options are not valid)/);
      assert.doesNotMatch(h.publik, /zamrud/i);
      assert.deepEqual(h.panggilan, []);
    }
  });
});

describe("the arguments of tools/muat-saldo-awal.mjs", () => {
  const OPNAME = "00000000-0000-4000-8000-0000000000aa";
  const susun = (a, ...ada) => susunArgumen({ lingkungan: "latihan", toko: "TOKO2", muat: false, ...a }, new Set(ada), (n) => `/t/${n}`);
  const AKHIR = ["--cloud", "--lingkungan", "latihan", "--laporan", "/t/laporan.txt"];
  const stok = (...tengah) => ({ args: ["stok", "--toko", "TOKO2", ...tengah, ...AKHIR], kurang: [] });
  const H = ["--hitung", "/t/hitung.xlsx"];
  const B = ["--barang", "/t/templat-barang.xlsx"];
  const DUA = ["hitung.xlsx", "templat-barang.xlsx"];

  it("stok: the count file or the count's id (never both), the two Toqoo reports only together, and the options", () => {
    assert.deepEqual(susun({ jenis: "stok" }, ...DUA), stok(...H, ...B));
    assert.deepEqual(susun({ jenis: "stok", opname: OPNAME }, ...DUA), stok("--dari-opname", OPNAME, ...B));
    assert.deepEqual(susun({ jenis: "stok", opname: OPNAME }, "templat-barang.xlsx"), stok("--dari-opname", OPNAME, ...B));
    assert.deepEqual(susun({ jenis: "stok" }, ...DUA, "laporan-penjualan.xlsx"), stok(...H, ...B));
    assert.deepEqual(susun({ jenis: "stok" }, ...DUA, "laporan-stok-aktual.xlsx"), stok(...H, ...B));
    assert.deepEqual(susun({ jenis: "stok", "tanggal-hitung": "2026-12-31", "stok-tambahan": true, "nomor-batch": "B 1", tanggal: "2027-01-01", muat: true },
      ...DUA, "laporan-penjualan.xlsx", "laporan-stok-aktual.xlsx", "lanjut-tanpa.txt", "muat-juga.txt", "templat-pelanggan.xlsx").args,
    ["stok", "--toko", "TOKO2", ...H, ...B, "--penjualan", "/t/laporan-penjualan.xlsx", "--stok-toqoo", "/t/laporan-stok-aktual.xlsx", "--tanggal-hitung", "2026-12-31",
      "--stok-tambahan", "--lanjut-tanpa", "/t/lanjut-tanpa.txt", "--nomor-batch", "B 1", "--tanggal", "2027-01-01", ...AKHIR, "--muat"]);
    assert.deepEqual(susun({ jenis: "stok" }).kurang, DUA);
    assert.deepEqual(susun({ jenis: "stok", opname: OPNAME }, "hitung.xlsx").kurang, ["templat-barang.xlsx"]);
  });

  it("stok-nol and modal_awal pass no file, whatever lies in the folder", () => {
    const semua = [...DUA, "templat-pelanggan.xlsx", "laporan-penjualan.xlsx", "laporan-stok-aktual.xlsx", "lanjut-tanpa.txt", "muat-juga.txt"];
    assert.deepEqual(susun({ jenis: "stok-nol" }, ...semua), stok("--stok-nol"));
    assert.deepEqual(susun({ jenis: "modal_awal", muat: true }, ...semua), { args: ["modal_awal", "--toko", "TOKO2", ...AKHIR, "--muat"], kurang: [] });
  });

  it("piutang_awal: the customer file, with muat-juga.txt and lanjut-tanpa.txt when present", () => {
    const P = ["piutang_awal", "--toko", "TOKO2", "--pelanggan", "/t/templat-pelanggan.xlsx"];
    assert.deepEqual(susun({ jenis: "piutang_awal" }, "templat-pelanggan.xlsx", "hitung.xlsx"), { args: [...P, ...AKHIR], kurang: [] });
    assert.deepEqual(susun({ jenis: "piutang_awal" }, "templat-pelanggan.xlsx", "muat-juga.txt", "lanjut-tanpa.txt").args,
      [...P, "--muat-juga", "/t/muat-juga.txt", "--lanjut-tanpa", "/t/lanjut-tanpa.txt", ...AKHIR]);
    assert.deepEqual(susun({ jenis: "piutang_awal" }, "muat-juga.txt").kurang, ["templat-pelanggan.xlsx"]);
  });
});

describe("tools/lib/wadah.mjs", () => {
  const buka = (s, token = async () => "token-uji") => bukaWadah("wadah-uji", { ambil: ambilPalsu(Object.assign(s, { badan: RAHASIA_BADAN })), token });

  it("lists every page, and writes and reads back an object with spaces and slashes in its name", async () => {
    const w = buka({ isi: { "a/1": "", "a/2": "", "a/3": "", "a/4": "", "a/5": "", "b/1": "" } });
    assert.deepEqual(await w.daftar("a/"), ["a/1", "a/2", "a/3", "a/4", "a/5"]);
    assert.deepEqual(await w.daftar("tidak/"), []);
    await w.unggah("a/b c&d?.txt", "isi é");
    assert.equal((await w.unduh("a/b c&d?.txt")).toString("utf8"), "isi é");
  });

  it("20 MB is read; one byte more is refused, by the size header and, without one, while reading; so is an upload", async () => {
    const isi = { pas: { besar: BATAS_BYTE }, lebih: { besar: BATAS_BYTE + 1 } };
    assert.equal((await buka({ isi }).unduh("pas")).length, BATAS_BYTE);
    for (const tanpaUkuran of [false, true]) await assert.rejects(buka({ isi, tanpaUkuran }).unduh("lebih"), { message: "download: the object is larger than 20 MB" });
    await assert.rejects(buka({ isi: {} }).unggah("x", Buffer.alloc(BATAS_BYTE + 1)), { message: "upload: the object is larger than 20 MB" });
  });

  it("an error carries a fixed text and the HTTP status only: no body, no address, no cause", async () => {
    const galatDari = async (janji) => {
      const e = await janji.then(() => assert.fail("must be refused"), (x) => x);
      assert.ok(e instanceof GalatWadah);
      assert.equal(e.cause, undefined);
      return e.message;
    };
    const tolak = { list: 403, download: 500, upload: 412 };
    assert.equal(await galatDari(buka({ isi: {}, tolak }).daftar("a")), "list: refused by Cloud Storage (HTTP 403)");
    assert.equal(await galatDari(buka({ isi: {}, tolak }).unduh("a")), "download: refused by Cloud Storage (HTTP 500)");
    assert.equal(await galatDari(buka({ isi: {}, tolak }).unggah("a", "b")), "upload: refused by Cloud Storage (HTTP 412)");
    assert.equal(await galatDari(buka({ isi: {} }, async () => { throw new Error(RAHASIA_BADAN); }).daftar("a")), "no Google access token");
    const dengan = (ambil) => bukaWadah("wadah-uji", { ambil, token: async () => "t" });
    assert.equal(await galatDari(dengan(async () => { throw new TypeError(RAHASIA_BADAN); }).daftar("a")), "list: no answer from Cloud Storage");
    assert.equal(await galatDari(dengan(async () => new Response(RAHASIA_BADAN)).daftar("a")), "list: the answer was cut off or is not JSON (HTTP 200)");
  });
});

describe(".github/workflows/muat-saldo-awal.yml", () => {
  const teks = fs.readFileSync(path.join(AKAR, ".github", "workflows", "muat-saldo-awal.yml"), "utf8");
  const alur = YAML.parse(teks);
  const cek = alur.jobs["periksa-awal"];
  const muat = alur.jobs.muat;
  const auth = (l) => muat.steps.find((s) => s.with?.project_id === idProyek(l));

  it("started only by hand, no default rights, no secret, every action pinned, every shell block parses, no input pasted into one", () => {
    assert.deepEqual(Object.keys(alur.on), ["workflow_dispatch"]);
    assert.deepEqual(alur.permissions, {});
    assert.deepEqual(alur.concurrency, { group: "rilis", "cancel-in-progress": false });
    assert.doesNotMatch(teks, /\$\{\{\s*secrets\.|credentials_json/);
    for (const [, u] of teks.matchAll(/uses:\s*(\S+)/g)) assert.match(u, /^[\w-]+\/[\w-]+@[0-9a-f]{40}$/);
    for (const s of [...cek.steps, ...muat.steps]) {
      if (!s.run) continue;
      assert.doesNotMatch(s.run, /\$\{\{/);
      const h = spawnSync("bash", ["-n"], { input: s.run, encoding: "utf8" });
      assert.equal(h.status, 0, `${s.name}: ${h.stderr}`);
    }
    assert.equal(alur.on.workflow_dispatch.inputs.muat.default, false);
  });

  it("the sign-in values are those of the release (rilis.yml); each only for its own environment, after the precheck", () => {
    const rilis = YAML.parse(fs.readFileSync(path.join(AKAR, ".github", "workflows", "rilis.yml"), "utf8"));
    for (const l of ["latihan", "produksi"]) {
      assert.deepEqual(auth(l).with, rilis.jobs[l].steps.find((s) => String(s.uses).startsWith("google-github-actions/auth@")).with);
      assert.equal(auth(l).if, `inputs.lingkungan == '${l}'`);
      assert.ok(muat.steps.findIndex((s) => s.id === "precheck") < muat.steps.indexOf(auth(l)));
    }
    assert.equal(muat.needs, "periksa-awal");
    assert.deepEqual(cek.permissions, {});
  });

  it("both checks accept the owner's first attempt from the default branch and refuse everything else", () => {
    const baik = { LINGKUNGAN: "latihan", KONFIRMASI: "", RUN_ATTEMPT: "1", ACTOR_ID: "6465917", EVENT_NAME: "workflow_dispatch", REF: "refs/heads/utama", DEFAULT_BRANCH: "utama" };
    const produksi = { ...baik, LINGKUNGAN: "produksi", KONFIRMASI: "kasir-toko-ih" };
    for (const run of [cek.steps[0].run, muat.steps.find((s) => s.id === "precheck").run]) {
      const kode = (env) => spawnSync("bash", ["-e", "-c", run], { env: { PATH: process.env.PATH, ...env }, encoding: "utf8" }).status;
      assert.equal(kode(baik), 0);
      assert.equal(kode(produksi), 0);
      for (const beda of [{ RUN_ATTEMPT: "2" }, { ACTOR_ID: "1" }, { EVENT_NAME: "push" }, { REF: "refs/heads/lain" }, { DEFAULT_BRANCH: "" }, { LINGKUNGAN: "lokal" }]) {
        assert.equal(kode({ ...baik, ...beda }), 1, JSON.stringify(beda));
        assert.equal(kode({ ...produksi, ...beda }), 1, JSON.stringify(beda));
      }
      for (const KONFIRMASI of ["", "indo-hpl-pos-latihan"]) assert.equal(kode({ ...produksi, KONFIRMASI }), 1);
    }
  });
});
