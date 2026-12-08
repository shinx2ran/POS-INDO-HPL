#!/usr/bin/env node
// Load check for the reports (spec 8.4 "Cost", 11.1, Open 12.3 #21; plan phase R7).
//
//   node tools/beban.mjs isi [--hari 365] [--skala 1] [--db pos_beban] [--json]
//       Builds a fresh database (schema + migrations, like the db tests) and fills it with one synthetic year of
//       store activity, ONLY through the real actions (simpan_nota, simpan_pembelian, ...), so every ledger is
//       realistic. Seeded PRNG: the same arguments give the same data (ids and clock times aside).
//   node tools/beban.mjs ukur [--db pos_beban] [--anggaran 2000] [--json]
//       For every report view of dataconnect/schema/schema.gql (names starting with VLaporan, VStokAkhirBulan,
//       VPenjualan, VPpnMasukan, VPiutangUmur, VUtangSupplier, VSaldoSupplier, VTagihanTerbuka) runs the query a
//       screen would run (one store; a 1-month date range where the view has a date; LIMIT 200) three times under
//       EXPLAIN (ANALYZE, BUFFERS), prints the median, and exits 1 when any view is over the budget (ms).
//
// Volumes (spec 11.1 "synthetic year": about 15,000 notas, 30,000 stock movements, 1,200 items, 500 customers):
// 1,200 items and 500 customers in the CV, 41 notas a day (about 15,000 a year) of 2 lines (about 30,000 movements).
// The spec gives no purchase volume, so: 10 purchases a day of 2 lines. The second store (from its own start date)
// gets a quarter of everything. --skala multiplies all of these. Invented names only.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AKAR, adalahSkripUtama, bukaKlien, gantiDb, urlDb } from "./lib/koneksi.mjs";
import { terapkanSql } from "./lib/migrasi.mjs";
import { pastikan } from "./pg-lokal.mjs";

export const DB_BEBAN = "pos_beban";
export const ANGGARAN_MS = 2000;
export const BATAS_BARIS = 200;
export const ULANG = 3;
const SKEMA_GQL = path.join(AKAR, "dataconnect", "schema", "schema.gql");
const SKEMA_SQL = path.join(AKAR, "db", "skema", "skema.sql");
/** The report views to time: by name prefix. */
export const AWALAN_VIEW = ["VLaporan", "VStokAkhirBulan", "VPenjualan", "VPpnMasukan", "VPiutangUmur", "VUtangSupplier",
  "VSaldoSupplier", "VTagihanTerbuka"];

// ---------------------------------------------------------------------------------------------- views

const snake = (s) => s.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase());

/**
 * The report views in schema.gql text: [{ nama, sql, kolom: [{ nama (snake_case), tipe }] }], in file order.
 * The SQL is read the way db/tests/utang.test.ts's sqlView() reads it.
 * @param {string} teks
 */
export function temukanView(teks) {
  const hasil = [];
  const re = /type (V\w+) @view\((?:[^"]*?)sql: """([\s\S]*?)"""\)\s*\{([\s\S]*?)\n\}/g;
  for (const m of teks.matchAll(re)) {
    const nama = m[1];
    if (!AWALAN_VIEW.some((a) => nama.startsWith(a))) continue;
    const kolom = [...m[3].matchAll(/(\w+):\s*(\w+)/g)].map((k) => ({ nama: snake(k[1]), tipe: k[2] }));
    hasil.push({ nama, sql: m[2], kolom });
  }
  return hasil;
}

/** The date column a screen would filter a view by, or null. */
export function kolomTanggal(v) {
  const tgl = v.kolom.filter((k) => k.tipe === "Date");
  return (tgl.find((k) => k.nama === "tanggal") ?? tgl.find((k) => k.nama.startsWith("tanggal") && !k.nama.includes("jatuh"))
    ?? tgl.find((k) => k.nama === "bulan"))?.nama ?? null;
}

/** The query a screen runs for a view: one store, an optional date range [dari, sampai], LIMIT 200. Literals are inlined. */
export function kueriLayar(v, tokoId, dari, sampai) {
  const kutip = (s) => `'${String(s).replace(/'/g, "''")}'`;
  const kondisi = [];
  if (v.kolom.some((k) => k.nama === "toko_id")) kondisi.push(`toko_id = ${kutip(tokoId)}`);
  const tgl = kolomTanggal(v);
  if (tgl) kondisi.push(`${tgl} >= ${kutip(dari)}::date AND ${tgl} <= ${kutip(sampai)}::date`);
  return `SELECT * FROM (${v.sql}) v${kondisi.length ? ` WHERE ${kondisi.join(" AND ")}` : ""} LIMIT ${BATAS_BARIS}`;
}

export const median = (angka) => {
  const a = [...angka].sort((x, y) => x - y);
  return a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2;
};

/** PASS / FAIL of each measured row against the budget (ms): FAIL when over it. */
export function nilaiAnggaran(baris, anggaran = ANGGARAN_MS) {
  return baris.map((b) => ({ ...b, status: b.ms <= anggaran && !b.galat ? "PASS" : "FAIL" }));
}

/** Process exit code: 1 when any row failed or the list is empty. */
export const kodeKeluar = (baris) => (baris.length > 0 && baris.every((b) => b.status === "PASS") ? 0 : 1);

function jumlahBuffer(rencana) {
  return ["Shared Hit Blocks", "Shared Read Blocks", "Local Hit Blocks", "Local Read Blocks"].reduce((t, k) => t + (rencana[k] ?? 0), 0);
}

/** One EXPLAIN (ANALYZE, BUFFERS) of `sql`: { ms (planning + execution), baris, buffer }. */
async function jelaskan(klien, sql) {
  const r = await klien.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql}`);
  const x = r.rows[0]["QUERY PLAN"][0];
  return { ms: x["Execution Time"] + (x["Planning Time"] ?? 0), baris: x.Plan["Actual Rows"], buffer: jumlahBuffer(x.Plan) };
}

// ---------------------------------------------------------------------------------------------- ukur

async function bukaDb(db) {
  const k = await bukaKlien(gantiDb(urlDb("postgres"), db));
  await k.query("SET ROLE pos_pemilik_uji");
  return k;
}

/** Times every report view of schema.gql on database `db`. Returns the rows (without PASS/FAIL). */
export async function ukur(db, { ulang = ULANG } = {}) {
  const views = temukanView(fs.readFileSync(SKEMA_GQL, "utf8"));
  const k = await bukaDb(db);
  try {
    const toko = (await k.query("SELECT id FROM toko WHERE kode = 'CV'")).rows[0].id;
    const akhir = (await k.query("SELECT coalesce(max(tanggal), tanggal_wib(now())) AS t FROM nota WHERE toko_id = $1", [toko])).rows[0].t;
    const sampai = new Date(akhir.getTime ? akhir : akhir).toISOString().slice(0, 10);
    const dari = new Date(Date.parse(sampai) - 29 * 86400000).toISOString().slice(0, 10);
    const baris = [];
    for (const v of views) {
      const sql = kueriLayar(v, toko, dari, sampai);
      const catatan = { view: v.nama, tanggal: kolomTanggal(v), dari, sampai };
      try {
        const lari = [];
        for (let i = 0; i < ulang; i++) lari.push(await jelaskan(k, sql));
        const ms = median(lari.map((x) => x.ms));
        const tengah = lari.find((x) => x.ms === ms) ?? lari[0];
        baris.push({ ...catatan, ms: Math.round(ms * 10) / 10, baris: tengah.baris, buffer: tengah.buffer });
      } catch (e) {
        baris.push({ ...catatan, ms: Infinity, baris: 0, buffer: 0, galat: e instanceof Error ? e.message : String(e) });
      }
    }
    return baris;
  } finally {
    await k.end();
  }
}

export function tabel(baris, anggaran) {
  const lebar = Math.max(4, ...baris.map((b) => b.view.length));
  const garis = (v, ms, br, bf, st) => `${v.padEnd(lebar)}  ${ms.padStart(10)}  ${br.padStart(6)}  ${bf.padStart(10)}  ${st}`;
  return [garis("view", "ms", "rows", "buffers", `status (budget ${anggaran} ms)`),
    ...baris.map((b) => garis(b.view, b.galat ? "ERROR" : b.ms.toFixed(1), String(b.baris), String(b.buffer),
      b.status + (b.galat ? `  ${b.galat.split("\n")[0]}` : "")))].join("\n");
}

// ---------------------------------------------------------------------------------------------- isi

/** mulberry32: a small seeded PRNG (the unseeded built-in is never used). */
export function acak(benih) {
  let a = benih >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MULAI = "2027-01-03"; // the first selling day
const wib = (tanggal, jam, menit = 0) => new Date(Date.parse(`${tanggal}T00:00:00Z`) + ((jam - 7) * 60 + menit) * 60000).toISOString();
const tambahHari = (tanggal, n) => new Date(Date.parse(`${tanggal}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

async function siapkanDatabase(db) {
  // this drops and recreates the database: only ever a load-test one, never the test or another database
  if (!/^(pos_beban|uji_alat_beban)[a-z0-9_]*$/.test(db)) throw new Error(`--db harus diawali pos_beban (diberi: ${db})`);
  const server = urlDb("postgres");
  const siapkan = await import("../db/tests/siapkan-global.ts");
  await siapkan.default(); // starts local PG if needed, creates the test roles
  const su = await bukaKlien(server);
  try {
    await su.query(`DROP DATABASE IF EXISTS ${su.escapeIdentifier(db)} WITH (FORCE)`);
    await su.query(`CREATE DATABASE ${su.escapeIdentifier(db)} OWNER pos_pemilik_uji`);
  } finally {
    await su.end();
  }
  const k = await bukaDb(db);
  await k.query(fs.readFileSync(SKEMA_SQL, "utf8"));
  await terapkanSql(k, { lingkungan: "lokal", cetak: () => {} });
  await k.query(`GRANT USAGE ON SCHEMA public TO ${siapkan.PERAN_PENULIS_UJI};
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${siapkan.PERAN_PENULIS_UJI}`);
  return k;
}

/**
 * Fills a fresh database `db` through the actions. Returns a summary (counts and sums) that is the same for the same arguments.
 * @param {{ db?: string, hari?: number, skala?: number, benih?: number, log?: (s: string) => void }} opsi
 */
export async function isi({ db = DB_BEBAN, hari = 365, skala = 1, benih = 20270103, log = () => {} } = {}) {
  const t0 = Date.now();
  const iu = await import("../db/tests/isi-uji.ts");
  const jb = await import("../db/tests/jual-bantu.ts");
  const bb = await import("../db/tests/beli-bantu.ts");
  const { aksiOk, isiDunia, CV, TOKO2, PEMILIK, KASIR, BRG, SJ } = iu;
  const k = await siapkanDatabase(db);
  try {
    await isiDunia(k);
    const rnd = acak(benih);
    const pilih = (n) => Math.floor(rnd() * n);
    const w0 = { waktu: "2026-11-20T03:00:00.000Z" };
    const banyak = (n) => Math.max(1, Math.round(n * skala));
    const tak = { barang: 0, pelanggan: 0, supplier: 0, nota: 0, ditolakNota: 0, pembelian: 0, ditolakBeli: 0, pelunasan: 0 };

    // The two stores: the CV from the first selling day, the second store a quarter of the size from 1 Feb 2027.
    const toko = [
      { id: CV, kode: "CV", uid: KASIR, bagian: 1, mulai: MULAI, barang: [], pelanggan: [], supplier: [], piutang: [] },
      { id: TOKO2, kode: "T2", uid: PEMILIK, bagian: 0.25, mulai: "2027-02-01", barang: [], pelanggan: [], supplier: [], piutang: [] },
    ];

    // Catalogue: items with one or two units and three prices, customers (some with tempo terms), suppliers.
    for (const t of toko) {
      const nBarang = Math.max(3, Math.round(1200 * skala * t.bagian));
      const baris = [];
      for (let i = 1; i <= nBarang; i++) {
        const dua = i % 5 !== 0;
        const j = await aksiOk(k, PEMILIK, t.id, "simpan_barang", { versi: 1,
          barang: { id: null, kode: `BB-${t.kode}-${String(i).padStart(4, "0")}`, nama: `Barang Beban ${t.kode} ${String(i).padStart(4, "0")}`,
            kategori: `Kategori Beban ${1 + (i % 12)}`, satuan_dasar: "lembar" },
          satuan: dua ? [{ id: null, satuan: "lembar", isi: "1" }, { id: null, satuan: "ikat", isi: "10" }] : [{ id: null, satuan: "lembar", isi: "1" }] }, w0);
        const sj = Object.fromEntries(j.data.satuan.map((s) => [s.satuan, s.id]));
        const harga = 5000 + pilih(400) * 1000;
        t.barang.push({ id: j.data.barang.id, lembar: sj.lembar, ikat: sj.ikat ?? null, harga });
        baris.push(...["standar", "tukang", "langganan"].map((tingkat, n) => ({ satuan_jual_id: sj.lembar, tingkat, harga: harga - n * 500 })));
        if (sj.ikat) baris.push(...["standar", "tukang", "langganan"].map((tingkat, n) => ({ satuan_jual_id: sj.ikat, tingkat, harga: harga * 10 - n * 5000 })));
        tak.barang++;
        if (baris.length >= 120 || i === nBarang) {
          await aksiOk(k, PEMILIK, t.id, "ubah_harga", { versi: 1, harga: baris.splice(0) }, w0);
        }
        await jb.isiStok(k, t.id, j.data.barang.id, "150", Math.round(harga * 0.7)); // the opening stock batch
      }
      const nPlg = Math.max(2, Math.round(500 * skala * t.bagian));
      for (let i = 1; i <= nPlg; i++) {
        const j = await aksiOk(k, PEMILIK, t.id, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: `PB-${t.kode}-${String(i).padStart(4, "0")}`,
          nama: `Pelanggan Beban ${t.kode} ${String(i).padStart(4, "0")}`, jenis: i % 3 === 0 ? "tukang" : "langganan", orang_badan: "orang_pribadi",
          telepon: `0812${String(i).padStart(8, "0")}` } }, w0);
        const tempo = i % 4 === 0;
        if (tempo) {
          await aksiOk(k, PEMILIK, t.id, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: j.data.pelanggan.id, tingkat_harga: "tukang",
            tempo_boleh: true, limit_tempo: 2_000_000_000, lama_tempo_hari: 30 }, w0);
        }
        t.pelanggan.push({ id: j.data.pelanggan.id, tempo });
        tak.pelanggan++;
      }
      for (let i = 1; i <= Math.max(2, Math.round(20 * skala)); i++) {
        const pkp = i % 2 === 0;
        const j = await aksiOk(k, PEMILIK, t.id, "simpan_supplier", { versi: 1, supplier: { id: null, nama: `Pemasok Beban ${t.kode} ${i}`,
          ...(pkp ? { npwp: `01234567890${String(10000 + i).slice(-5)}` } : {}), pkp, harga_termasuk_ppn: pkp, tempo_hari: 30 } }, w0);
        t.supplier.push({ id: j.data.supplier.id, pkp });
        tak.supplier++;
      }
      log(`catalogue ${t.kode}: ${t.barang.length} items, ${t.pelanggan.length} customers (${Math.round((Date.now() - t0) / 1000)} s)`);
    }

    // The days.
    for (let d = 0; d < hari; d++) {
      const tgl = tambahHari(MULAI, d);
      for (const t of toko) {
        if (tgl < t.mulai) continue;
        const sesi = (await aksiOk(k, t.uid, t.id, "buka_sesi_kas", { versi: 1, modal_awal: 500000 }, { waktu: wib(tgl, 7, 30) })).data.sesi_kas.id;
        const nBeli = Math.max(1, Math.round(10 * skala * t.bagian));
        for (let i = 0; i < nBeli; i++) {
          const sup = t.supplier[pilih(t.supplier.length)];
          const baris = [0, 1].map(() => {
            const b = t.barang[pilih(t.barang.length)];
            return { barang_id: b.id, satuan_jual_id: b.lembar, qty: String(10 + pilih(40)), harga_satuan: Math.round(b.harga * 0.7) };
          });
          const m = { versi: 1, supplier_id: sup.id, nomor_nota: bb.nomorBaru(`BB-${t.kode}`), tanggal_nota: tgl, tanggal_terima: tgl,
            cara_bayar: i % 10 < 7 ? "tempo" : "tunai", harga_termasuk_ppn: sup.pkp, baris: baris.filter((x, n, a) => a.findIndex((y) => y.barang_id === x.barang_id) === n) };
          const j = await bb.beli(k, PEMILIK, t.id, m, { waktu: wib(tgl, 9, i) });
          if (j.ok) tak.pembelian++; else tak.ditolakBeli++;
        }
        // Tempo customers pay each bill in full 20 to 28 days after the nota, so none is overdue (an overdue
        // customer needs an approval) and the bills of the last month stay open for VTagihanTerbuka.
        for (const p of t.piutang.filter((x) => x.bayarPada <= tgl)) {
          const j = await aksiOk(k, t.uid, t.id, "terima_pembayaran_tempo", { versi: 1, nota_id: p.id, metode: "tunai", jumlah: p.jumlah,
            uang_diterima: p.jumlah }, { waktu: wib(tgl, 8, 0) });
          tak.pelunasan += j.ok ? 1 : 0;
        }
        t.piutang = t.piutang.filter((x) => x.bayarPada > tgl);
        const nNota = Math.max(1, Math.round(41 * skala * t.bagian));
        for (let i = 0; i < nNota; i++) {
          const plg = rnd() < 0.4 ? t.pelanggan[pilih(t.pelanggan.length)] : null;
          const baris = [];
          for (let n = 0; n < 2; n++) {
            const b = t.barang[pilih(t.barang.length)];
            if (baris.some((x) => x.barang_id === b.id)) continue;
            const ikat = b.ikat && rnd() < 0.15;
            baris.push({ barang_id: b.id, satuan_jual_id: ikat ? b.ikat : b.lembar, qty: String(1 + pilih(4)) });
          }
          const tempo = plg?.tempo && rnd() < 0.5;
          const j = await jb.simpanNota(k, t.uid, t.id, { pelanggan_id: plg?.id ?? null, baris,
            bayar: tempo ? "tempo" : rnd() < 0.8 ? "tunai" : "transfer" }, { waktu: wib(tgl, 8, 5 + i * 3) });
          if (j.ok) {
            tak.nota++;
            if (tempo) t.piutang.push({ id: j.data.nota.id, jumlah: Number(j.data.nota.total), bayarPada: tambahHari(tgl, 20 + pilih(9)) });
          } else tak.ditolakNota++;
        }
        const harusnya = (await k.query(`SELECT (modal_awal + coalesce((SELECT sum(u.jumlah) FROM mutasi_uang u WHERE u.sesi_kas_id = s.id AND u.tempat = 'laci'), 0))::bigint AS n
          FROM sesi_kas s WHERE s.id = $1`, [sesi])).rows[0].n;
        await aksiOk(k, t.uid, t.id, "tutup_sesi_kas", { versi: 1, sesi_kas_id: sesi, uang_dihitung: Number(harusnya) }, { waktu: wib(tgl, 17, 30) });
      }
      if ((d + 1) % 30 === 0 || d === hari - 1) log(`day ${d + 1}/${hari}: ${tak.nota} notas, ${tak.pembelian} purchases (${Math.round((Date.now() - t0) / 1000)} s)`);
    }
    await k.query("ANALYZE");
    const r = (await k.query(`SELECT
      (SELECT count(*) FROM nota)::int AS nota, (SELECT coalesce(sum(total), 0) FROM nota)::bigint AS nota_total,
      (SELECT count(*) FROM baris_nota)::int AS baris_nota, (SELECT count(*) FROM pembelian)::int AS pembelian,
      (SELECT coalesce(sum(total), 0) FROM pembelian)::bigint AS pembelian_total, (SELECT count(*) FROM mutasi_stok)::int AS mutasi_stok,
      (SELECT coalesce(sum(qty), 0) FROM mutasi_stok)::numeric(18,3)::text AS stok_qty, (SELECT coalesce(sum(nilai), 0) FROM mutasi_stok)::bigint AS stok_nilai,
      (SELECT count(*) FROM lapisan_stok)::int AS lapisan, (SELECT count(*) FROM mutasi_uang)::int AS mutasi_uang, (SELECT count(*) FROM pembayaran WHERE jenis = 'pelunasan')::int AS pelunasan,
      (SELECT count(*) FROM barang)::int AS barang, (SELECT count(*) FROM pelanggan)::int AS pelanggan,
      (SELECT pg_database_size(current_database()))::bigint AS ukuran_db`)).rows[0];
    const { ukuran_db: ukuran, ...sidikJari } = r;
    return { db, hari, skala, detik: Math.round((Date.now() - t0) / 100) / 10, ukuran_db: Number(ukuran), ditolak: { nota: tak.ditolakNota, pembelian: tak.ditolakBeli },
      sidik_jari: Object.fromEntries(Object.entries(sidikJari).map(([a, b]) => [a, typeof b === "string" ? b : Number(b)])) };
  } finally {
    await k.end();
  }
}

// ---------------------------------------------------------------------------------------------- CLI

function baca(argv) {
  const o = { json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") o.json = true;
    else if (["--hari", "--skala", "--db", "--anggaran", "--benih"].includes(a)) o[a.slice(2)] = argv[++i];
    else throw new Error(`unknown argument ${a}`);
  }
  return o;
}

async function utama(argv) {
  const [perintah, ...sisa] = argv;
  if (perintah !== "isi" && perintah !== "ukur") {
    console.error("usage: node tools/beban.mjs isi [--hari 365] [--skala 1] [--db pos_beban] [--json]\n       node tools/beban.mjs ukur [--db pos_beban] [--anggaran 2000] [--json]");
    return 2;
  }
  const o = baca(sisa);
  const db = o.db ?? DB_BEBAN;
  await pastikan({ diam: true });
  if (perintah === "isi") {
    const hari = o.hari === undefined ? 365 : Number(o.hari);
    const skala = o.skala === undefined ? 1 : Number(o.skala);
    if (!Number.isInteger(hari) || hari < 1 || !(skala > 0)) throw new Error("--hari must be a whole number >= 1 and --skala > 0");
    const h = await isi({ db, hari, skala, benih: o.benih === undefined ? undefined : Number(o.benih), log: o.json ? () => {} : (s) => console.log(s) });
    console.log(o.json ? JSON.stringify(h) : `done in ${h.detik} s: ${JSON.stringify(h.sidik_jari)}; database ${(h.ukuran_db / 1e6).toFixed(0)} MB; refused ${JSON.stringify(h.ditolak)}`);
    return 0;
  }
  const anggaran = o.anggaran === undefined ? ANGGARAN_MS : Number(o.anggaran);
  const baris = nilaiAnggaran(await ukur(db), anggaran);
  console.log(o.json ? JSON.stringify({ anggaran_ms: anggaran, hasil: baris.map((b) => ({ ...b, ms: Number.isFinite(b.ms) ? b.ms : null })) }) : tabel(baris, anggaran));
  return kodeKeluar(baris);
}

if (adalahSkripUtama(import.meta.url)) {
  utama(process.argv.slice(2)).then(
    (kode) => process.exit(kode),
    (err) => {
      console.error(`beban: ${err instanceof Error ? err.message : err}`);
      process.exit(1);
    },
  );
}

// kept for the tests: running this file as a child process
export const SKRIP = fileURLToPath(import.meta.url);
export const jalankanSkrip = (args, opsi = {}) => spawnSync(process.execPath, [SKRIP, ...args], { encoding: "utf8", ...opsi });
