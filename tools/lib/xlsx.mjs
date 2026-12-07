// A small reader of .xlsx files for the owner tools (spec 4.5 "Opening load"). [Builder decision] No
// spreadsheet library is in the repository (web/src/data/xlsx.ts says the same for the browser), so this reads
// the ZIP central directory, inflates the parts with node:zlib and picks the cells out of the XML with plain
// patterns: an .xlsx written by Excel, LibreOffice or openpyxl is regular enough for that. Cells come back as
// the spreadsheet stored them, like the web reader: text as a string, a number as a number, a boolean as
// "TRUE"/"FALSE", an empty cell as null; a formula gives its cached value. Nothing is executed.
//
// Dates are numbers (serials) in a file; `date1904` is reported by `bacaBuku` so a caller can convert.
import fs from "node:fs";
import zlib from "node:zlib";

export class GalatXlsx extends Error {}

/** No part of an .xlsx unzips to more than this (a zip bomb would otherwise fill the memory). */
export const UKURAN_BAGIAN_MAKS = 50 * 2 ** 20;
const TERLALU_BESAR = "Berkas .xlsx terlalu besar (satu bagiannya lebih dari 50 MB setelah dibuka)";

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/** @param {Buffer} b @returns {Map<string, {nama: string, metode: number, ukuran: number, offset: number}>} */
function daftarZip(b) {
  let e = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65_557); i--) {
    if (u32(b, i) === 0x06054b50) {
      e = i;
      break;
    }
  }
  if (e < 0) throw new GalatXlsx("Berkas bukan .xlsx");
  const jumlah = u16(b, e + 10);
  let p = u32(b, e + 16);
  const hasil = new Map();
  for (let k = 0; k < jumlah; k++) {
    if (u32(b, p) !== 0x02014b50) throw new GalatXlsx("Berkas .xlsx rusak");
    const metode = u16(b, p + 10);
    const ukuran = u32(b, p + 20);
    const ukuranAsli = u32(b, p + 24);
    const pn = u16(b, p + 28);
    const pe = u16(b, p + 30);
    const pk = u16(b, p + 32);
    const offset = u32(b, p + 42);
    const nama = b.toString("utf8", p + 46, p + 46 + pn);
    hasil.set(nama, { nama, metode, ukuran, ukuranAsli, offset });
    p += 46 + pn + pe + pk;
  }
  return hasil;
}

function bacaEntri(b, e) {
  if (u32(b, e.offset) !== 0x04034b50) throw new GalatXlsx("Berkas .xlsx rusak");
  if (e.ukuranAsli > UKURAN_BAGIAN_MAKS) throw new GalatXlsx(TERLALU_BESAR);
  const awal = e.offset + 30 + u16(b, e.offset + 26) + u16(b, e.offset + 28);
  const data = b.subarray(awal, awal + e.ukuran);
  if (e.metode === 0) {
    if (data.length > UKURAN_BAGIAN_MAKS) throw new GalatXlsx(TERLALU_BESAR);
    return data.toString("utf8");
  }
  if (e.metode !== 8) throw new GalatXlsx("Kompresi .xlsx tidak dikenal");
  try {
    return zlib.inflateRawSync(data, { maxOutputLength: UKURAN_BAGIAN_MAKS }).toString("utf8");
  } catch (err) {
    if (/** @type {any} */ (err)?.code === "ERR_BUFFER_TOO_LARGE") throw new GalatXlsx(TERLALU_BESAR);
    throw new GalatXlsx("Berkas .xlsx rusak");
  }
}

const ENTITAS = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
/** XML character data to text (the five named entities and numeric references). */
function buka(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (_, e) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    }
    return ENTITAS[e];
  });
}

/** The attributes of one start tag, by local name ("r:id" is "id"). */
function atribut(tag) {
  const hasil = {};
  for (const m of tag.matchAll(/([A-Za-z_][\w.:-]*)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
    const nama = m[1].includes(":") ? m[1].slice(m[1].lastIndexOf(":") + 1) : m[1];
    hasil[nama] = buka(m[3] ?? m[4] ?? "");
  }
  return hasil;
}

/** The text of every <t> in a fragment (phonetic runs <rPh> left out). */
function teksT(frag) {
  const tanpa = frag.replace(/<(\w+:)?rPh\b[\s\S]*?<\/(\w+:)?rPh>/g, "");
  let s = "";
  for (const m of tanpa.matchAll(/<(?:\w+:)?t\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?t>)/g)) s += buka(m[1] ?? "");
  return s;
}

/** "C12" -> column index 2 (A = 0). */
function kolom(ref) {
  const h = /^[A-Z]+/.exec(ref)?.[0] ?? "A";
  let n = 0;
  for (const c of h) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

/**
 * Opens a workbook.
 * @param {Buffer | string} sumber the file's bytes, or its path
 */
export function bukaBuku(sumber) {
  const b = typeof sumber === "string" ? fs.readFileSync(sumber) : sumber;
  const z = daftarZip(b);
  const bacaBagian = (nama) => {
    const e = z.get(nama);
    return e ? bacaEntri(b, e) : null;
  };
  const wb = bacaBagian("xl/workbook.xml");
  const rels = bacaBagian("xl/_rels/workbook.xml.rels");
  if (wb === null || rels === null) throw new GalatXlsx("Berkas bukan .xlsx");
  const lembar = [...wb.matchAll(/<(?:\w+:)?sheet\b([^>]*?)\/?>/g)].map((m) => {
    const a = atribut(m[1]);
    return { nama: a.name ?? "", rid: a.id, status: a.state ?? "visible" };
  });
  const rel = new Map([...rels.matchAll(/<(?:\w+:)?Relationship\b([^>]*?)\/?>/g)].map((m) => {
    const a = atribut(m[1]);
    return [a.Id, a.Target ?? ""];
  }));
  const date1904 = /<(?:\w+:)?workbookPr\b[^>]*\bdate1904\s*=\s*["'](1|true)["']/.test(wb);
  let bersama = null;
  const stringBersama = () => {
    if (bersama) return bersama;
    const ss = bacaBagian("xl/sharedStrings.xml");
    bersama = ss ? [...ss.matchAll(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)].map((m) => teksT(m[1] ?? "")) : [];
    return bersama;
  };

  return {
    date1904,
    /** the sheet names, in order */
    namaLembar: () => lembar.map((l) => l.nama),
    /** the names of the sheets that are hidden or very hidden (not shown in Excel's tab bar) */
    lembarTersembunyi: () => lembar.filter((l) => l.status !== "visible").map((l) => l.nama),
    /**
     * The rows of the named sheet: an array indexed by row number - 1, each an array of cells from column A
     * (missing rows are empty arrays).
     * @param {string} nama
     * @returns {(string | number | null)[][]}
     */
    bacaLembar(nama) {
      const l = lembar.find((x) => x.nama === nama);
      if (!l) throw new GalatXlsx(`Lembar "${nama}" tidak ada di berkas`);
      const target = rel.get(l.rid) ?? "";
      const jalur = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
      const xml = bacaBagian(jalur);
      if (xml === null) throw new GalatXlsx("Berkas .xlsx rusak");
      const ss = stringBersama();
      const baris = [];
      for (const r of xml.matchAll(/<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
        const nr = Number(atribut(r[1]).r ?? baris.length + 1);
        const isi = [];
        let k = 0;
        for (const c of (r[2] ?? "").matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
          const a = atribut(c[1]);
          const ki = a.r ? kolom(a.r) : k;
          k = ki + 1;
          const dalam = c[2] ?? "";
          const v = /<(?:\w+:)?v\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?v>)/.exec(dalam);
          const teksV = v ? buka(v[1] ?? "") : null;
          let nilai = null;
          if (a.t === "s") nilai = teksV === null ? null : (ss[Number(teksV)] ?? null);
          else if (a.t === "inlineStr") nilai = teksT(dalam);
          else if (a.t === "str" || a.t === "e") nilai = teksV;
          else if (a.t === "b") nilai = teksV === null ? null : teksV === "1" ? "TRUE" : "FALSE";
          else if (teksV !== null && teksV !== "") nilai = Number.isFinite(Number(teksV)) ? Number(teksV) : teksV;
          if (nilai === "") nilai = null;
          isi[ki] = nilai;
        }
        for (let i = 0; i < isi.length; i++) if (isi[i] === undefined) isi[i] = null;
        while (baris.length < nr - 1) baris.push([]);
        baris[nr - 1] = isi;
      }
      return baris;
    },
  };
}
