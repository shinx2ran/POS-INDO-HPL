// Helpers for the tests of muat-saldo-awal and kosongkan-produksi: a small .xlsx writer, a seeded test
// database (two stores, items, customers; every name invented) and the owner's uid. Nothing real is used.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { gantiDb, urlDb } from "../lib/koneksi.mjs";
import { terapkanSql } from "../lib/migrasi.mjs";
import { PEMILIK_UJI, bukaKlien, dbBaru, folderSementara } from "./bantu.mjs";

export const UID = "uid-pemilik-uji";
export const W0 = "2026-11-20T03:00:00.000Z";

// ------------------------------------------------------------------------------------------- xlsx writer

function crc32(b) {
  let c = ~0;
  for (const x of b) {
    c ^= x;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
const le = (n, len) => Array.from({ length: len }, (_, i) => (n >>> (8 * i)) & 0xff);

export function zip(berkas, { deflate = false, ukuranPalsu = null } = {}) {
  const lokal = [];
  const pusat = [];
  let n = 0;
  for (const [nama, isi] of Object.entries(berkas)) {
    const nm = Buffer.from(nama);
    const data = Buffer.from(isi);
    const mampat = deflate ? zlib.deflateRawSync(data) : data;
    const metode = deflate ? 8 : 0;
    const crc = crc32(data);
    const off = lokal.length;
    lokal.push(...le(0x04034b50, 4), ...le(20, 2), 0, 0, ...le(metode, 2), 0, 0, 0, 0, ...le(crc, 4), ...le(mampat.length, 4), ...le(data.length, 4), ...le(nm.length, 2), 0, 0, ...nm, ...mampat);
    pusat.push(...le(0x02014b50, 4), ...le(20, 2), ...le(20, 2), 0, 0, ...le(metode, 2), 0, 0, 0, 0, ...le(crc, 4), ...le(mampat.length, 4), ...le(ukuranPalsu ?? data.length, 4), ...le(nm.length, 2),
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...le(off, 4), ...nm);
    n++;
  }
  const akhir = [...le(0x06054b50, 4), 0, 0, 0, 0, ...le(n, 2), ...le(n, 2), ...le(pusat.length, 4), ...le(lokal.length, 4), 0, 0];
  return Buffer.from([...lokal, ...pusat, ...akhir]);
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const kol = (i) => String.fromCharCode(65 + i);

/**
 * An .xlsx with the given sheets: [{ nama, baris: [[cell, ...], ...] }], row 1 first. A cell is a string (a
 * shared string), a number, null (no cell) or { f: "<formula>", v: <cached value> }.
 * `barisKe` lets a sheet start rows at given numbers: pass a row as { r: 12, sel: [...] }.
 */
export function buatXlsx(lembar, opsi = {}) {
  const sembunyi = opsi.sembunyi ?? {};
  const bersama = [];
  const idx = (s) => {
    let i = bersama.indexOf(s);
    if (i < 0) i = bersama.push(s) - 1;
    return i;
  };
  const bagian = {
    "xl/workbook.xml": `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${lembar.map((l, i) => `<sheet name="${esc(l.nama)}" sheetId="${i + 1}"${sembunyi[l.nama] ? ` state="${sembunyi[l.nama]}"` : ""} r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${lembar.map((_, i) => `<Relationship Id="rId${i + 1}" Type="ws" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`,
  };
  lembar.forEach((l, i) => {
    const rows = l.baris.map((b, k) => {
      const r = b && !Array.isArray(b) ? b.r : k + 1;
      const sel = Array.isArray(b) ? b : (b?.sel ?? []);
      const cells = sel.map((c, j) => {
        if (c === null || c === undefined) return "";
        const ref = `${kol(j)}${r}`;
        if (typeof c === "number") return `<c r="${ref}"><v>${c}</v></c>`;
        if (typeof c === "object") return `<c r="${ref}"><f>${esc(c.f)}</f><v>${esc(c.v)}</v></c>`;
        return `<c r="${ref}" t="s"><v>${idx(c)}</v></c>`;
      });
      return `<row r="${r}">${cells.join("")}</row>`;
    });
    bagian[`xl/worksheets/sheet${i + 1}.xml`] = `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.join("")}</sheetData></worksheet>`;
  });
  bagian["xl/sharedStrings.xml"] = `<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${bersama.map((s) => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join("")}</sst>`;
  return zip(bagian, opsi);
}

/** Excel's date serial (1900 system) of an ISO date. */
export const serial = (iso) => Math.round((Date.UTC(...iso.split("-").map((x, i) => (i === 1 ? Number(x) - 1 : Number(x)))) - Date.UTC(1899, 11, 30)) / 86_400_000);

export const HEADER_HITUNG = ["Kode barang", "Nama barang", "Qty (satuan dasar)", "Jam"];
export const HEADER_HARGA = ["Kode barang", "Satuan jual", "Isi (berapa satuan dasar)", "Harga Standar", "Harga Tukang", "Harga Langganan", "Harga modal", "Catatan"];
export const HEADER_PIUTANG = ["Kode pelanggan", "Nama pelanggan (otomatis)", "Toko", "Nomor nota / catatan", "Tanggal jual", "Jatuh tempo",
  "Sisa yang masih harus dibayar (Rp)", "Sudah dicek dengan pelanggan?", "Catatan", "Cek (otomatis)"];

/** Writes a file into a scratch folder and returns its path. */
export function tulisBerkas(folder, nama, isi) {
  const p = path.join(folder, nama);
  fs.writeFileSync(p, isi);
  return p;
}

/** The count file: sheets [{ nama, baris: [[kode, qty], ...] }] starting at row 2. */
export function berkasHitung(lembar) {
  return buatXlsx(lembar.map((l) => ({ nama: l.nama, baris: [HEADER_HITUNG, ...l.baris.map(([k, q]) => [k, null, q])] })));
}
/** The item file's sheet Satuan & Harga: rows [[kode, satuan, isi, modal, catatan?], ...]. */
export function berkasBarang(baris) {
  return buatXlsx([{ nama: "Satuan & Harga", baris: [HEADER_HARGA, ...baris.map(([k, s, isi, modal, cat]) => [k, s, isi, 1000, null, null, modal ?? null, cat ?? null])] }]);
}
/** The customer file's sheet Piutang awal: rows [[kode, toko, nomor, tanggal(iso|serial|text), jatuh, sisa, dicek, catatan], ...]. */
export function berkasPiutang(baris, opsi) {
  const sel = (t) => (typeof t === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t) ? serial(t) : t);
  return buatXlsx([{ nama: "Piutang awal", baris: [HEADER_PIUTANG, ...baris.map(([k, toko, no, tgl, jt, sisa, cek, cat]) =>
    [k, null, toko, no ?? null, sel(tgl ?? null), sel(jt ?? null), sisa ?? null, cek ?? null, cat ?? null])] }], opsi);
}

// ------------------------------------------------------------------------------------------- database

/** Runs an action at a fixed time as the owner of `toko`; throws unless it is ok. */
export async function aksiPada(k, toko, nama, muatan, waktu = W0) {
  const r = await k.query("SELECT _jalankan_aksi_pada($1::timestamptz, $2, $3, $4::uuid, $5::uuid, $6::jsonb) AS j",
    [waktu, nama, UID, toko, crypto.randomUUID(), JSON.stringify(muatan)]);
  const j = r.rows[0].j;
  if (!j.ok) throw new Error(`${nama}: ${j.kode} ${JSON.stringify(j.rincian)}`);
  return j;
}

export const TOKO_ID = { CV: "00000000-0000-4000-8000-000000000001", TOKO2: "00000000-0000-4000-8000-000000000002" };

/** Items: [store, kode, nama, satuanDasar, [[satuan, isi], ...]]. */
export const BARANG_UJI = [
  ["CV", "UJI-PLF", "Plafon Uji", "batang", [["batang", "1"], ["dus", "15"]]],
  ["CV", "UJI-LEM", "Lem Uji 1 kg", "kaleng", [["kaleng", "1"], ["dus", "12"]]],
  ["CV", "UJI-EDG", "Edging Uji", "meter", [["meter", "1"], ["rol", "50"]]],
  ["CV", "UJI-NOL", "Paku Uji", "kotak", [["kotak", "1"]]],
  ["CV", "UJI-TNP", "Sekrup Uji", "kotak", [["kotak", "1"]]],
  ["CV", "UJI-HM0", "Stiker Uji", "lembar", [["lembar", "1"]]],
  ["CV", "UJI-GDA", "Triplek Uji A", "lembar", [["lembar", "1"]]],
  ["CV", "UJI-GDB", "Triplek Uji B", "lembar", [["lembar", "1"]]],
  ["TOKO2", "UJI-T2", "Cat Uji Dua", "kaleng", [["kaleng", "1"]]],
];
export const PELANGGAN_UJI = ["PLG-A", "PLG-B", "PLG-C", "PLG-D", "PLG-E", "PLG-F"];

/**
 * A database with every migration (as lokal, db/latihan included), two stores CV (mulai_jual 2027-01-01) and
 * TOKO2 (2027-02-01), the owner, the items of BARANG_UJI and six customers. Returns the db and a `salin()` that
 * makes a private copy of it (a template copy), so a test can change it freely.
 * @param {string} nama
 */
export async function dbDunia(nama) {
  const db = await dbBaru(nama);
  const k = await bukaKlien(db.url);
  try {
    await k.query(`SET ROLE ${PEMILIK_UJI}`);
    await terapkanSql(k, { lingkungan: "lokal", cetak: () => {} });
    await k.query("SELECT pasang_awal($1, $2, $3::jsonb)", [UID, "Pemilik Uji", JSON.stringify([
      { id: TOKO_ID.CV, kode: "CV", nama: "CV Uji Sentosa", nama_nota: "CV UJI SENTOSA", awalan_nota: "CV", mulai_jual: "2027-01-01", laporan_pemilik_saja: false },
      { id: TOKO_ID.TOKO2, kode: "TOKO2", nama: "Toko Uji Dua", nama_nota: "TOKO UJI DUA", awalan_nota: "TD", mulai_jual: "2027-02-01", laporan_pemilik_saja: true },
    ])]);
    for (const [toko, kode, nm, dasar, satuan] of BARANG_UJI) {
      await aksiPada(k, TOKO_ID[toko], "simpan_barang", { versi: 1,
        barang: { id: null, kode, nama: nm, kategori: "Uji", satuan_dasar: dasar },
        satuan: satuan.map(([s, isi]) => ({ id: null, satuan: s, isi })) });
    }
    for (const kode of PELANGGAN_UJI) {
      await aksiPada(k, TOKO_ID.CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode, nama: `Pelanggan Uji ${kode}`, jenis: "langganan", orang_badan: "orang_pribadi" } });
    }
  } finally {
    await k.end();
  }
  return db;
}

/** A copy of `db` under a new name (a template copy; nobody may be connected to `db`). */
export async function salinDb(db, nama) {
  const server = urlDb("postgres");
  const baru = `uji_alat_${nama}_${process.pid}`;
  const su = await bukaKlien(server);
  try {
    await su.query(`DROP DATABASE IF EXISTS ${su.escapeIdentifier(baru)} WITH (FORCE)`);
    await su.query(`CREATE DATABASE ${su.escapeIdentifier(baru)} TEMPLATE ${su.escapeIdentifier(db.db)} OWNER ${PEMILIK_UJI}`);
  } finally {
    await su.end();
  }
  const url = gantiDb(server, baru);
  return {
    db: baru,
    url,
    hapus: async () => {
      const s = await bukaKlien(server);
      try {
        await s.query(`DROP DATABASE IF EXISTS ${s.escapeIdentifier(baru)} WITH (FORCE)`);
      } finally {
        await s.end();
      }
    },
  };
}

export { PEMILIK_UJI, bukaKlien, folderSementara };

/**
 * Everything a real nota needs, committed: tax setting from 2027-01-01, a price, the float batch (which opens the
 * day's session). Returns `simpan(k)`, which saves the nota dated 2027-01-05 through the actions on `k` (so a test can
 * hold it inside an open transaction). Needs dbDunia's world.
 */
export async function siapkanNotaNyata(k) {
  const waktu = "2027-01-05T03:00:00.000Z"; // 10:00 WIB
  const cv = TOKO_ID.CV;
  await aksiPada(k, cv, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2027-01-01", pkp: true }, W0);
  const sj = await k.query(`SELECT s.id AS satuan, b.id AS barang FROM satuan_jual s JOIN barang b ON b.id = s.barang_id WHERE b.kode = 'UJI-PLF' AND s.satuan = 'batang'`);
  const { satuan, barang } = sj.rows[0];
  await aksiPada(k, cv, "ubah_harga", { versi: 1, harga: ["standar", "tukang", "langganan"].map((tingkat) => ({ satuan_jual_id: satuan, tingkat, harga: 30000 })) }, W0);
  await aksiPada(k, cv, "muat_saldo_awal", { versi: 1, jenis: "modal_awal", nomor_batch: "NOTA-MODAL", berkas_sha256: "ab".repeat(32), tanggal: "2027-01-05",
    jumlah_baris: 1, total_nilai: 100000, baris: [{ no: 1, jumlah: 100000 }] }, waktu);
  const muatan = (total) => ({ versi: 1, jenis_nota: "eceran", pelanggan_id: null, tingkat_harga: null, persetujuan_tingkat_id: null,
    baris: [{ barang_id: barang, satuan_jual_id: satuan, qty: "1", harga_manual: null }], diskon_nota: null, ongkir: 0, persetujuan_ongkir_id: null,
    pembayaran: [{ metode: "tunai", jumlah: total, uang_diterima: null, referensi: null }], persetujuan_tempo_id: null, komisi: null,
    total_tampil: total, minta_cetak: false, salinan: null, perangkat: null, catatan: null });
  return async (klien) => {
    const kunci = crypto.randomUUID();
    const kirim = async (total) => (await klien.query("SELECT _jalankan_aksi_pada($1::timestamptz, 'simpan_nota', $2, $3::uuid, $4::uuid, $5::jsonb) AS j",
      [waktu, UID, cv, kunci, JSON.stringify(muatan(total))])).rows[0].j;
    let j = await kirim(1);
    if (j.kode === "HARGA_BERUBAH") j = await kirim(j.rincian.total);
    if (!j.ok) throw new Error(`simpan_nota: ${j.kode} ${JSON.stringify(j.rincian)}`);
    return j;
  };
}

/** Saves one real nota dated 2027-01-05 in the CV (committed, as the cashier would). */
export async function buatNotaNyata(k) {
  return (await siapkanNotaNyata(k))(k);
}
