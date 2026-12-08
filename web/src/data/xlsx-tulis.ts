// A small, dependency-free .xlsx writer for the report downloads. [Builder decision, docs/PLAN.md "Export
// decision"] An .xlsx is a ZIP of XML parts; this writes a store-only ZIP (no compression) with its own
// CRC-32. Money is written as numeric cells (whole rupiah, `#,##0`), quantities as numeric cells with up to
// three decimals, dates as Excel date serials, text as inline strings. Anything that could lose precision or
// is not in the expected form throws (GalatTulisXlsx) instead of writing a wrong number.

export class GalatTulisXlsx extends Error {}

export type JenisKolom = "teks" | "rupiah" | "qty" | "tanggal";
export interface KolomXlsx {
  judul: string;
  jenis: JenisKolom;
  /** Width in characters. */
  lebar?: number;
}
export type SelTulis = string | bigint | null;
export interface LembarXlsx {
  nama: string;
  kolom: KolomXlsx[];
  baris: SelTulis[][];
}

/** CRC-32 (IEEE, the ZIP one), table based. */
const TABEL_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = TABEL_CRC[(c ^ b[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Stored (method 0) ZIP of the given parts, in order. */
function zipSimpan(bagian: [string, Uint8Array][]): Uint8Array {
  const enc = new TextEncoder();
  const info = bagian.map(([nama, data]) => ({ nm: enc.encode(nama), data, crc: crc32(data), off: 0 }));
  let total = 22;
  for (const i of info) total += 30 + i.nm.length + i.data.length + 46 + i.nm.length;
  if (total > 0xffffffff) throw new GalatTulisXlsx("Berkas terlalu besar");
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  const DOS_TANGGAL = 0x0021; // 1980-01-01, time 00:00
  let p = 0;
  for (const i of info) {
    i.off = p;
    v.setUint32(p, 0x04034b50, true);
    v.setUint16(p + 4, 20, true);
    v.setUint16(p + 6, 0, true);
    v.setUint16(p + 8, 0, true); // method: store
    v.setUint16(p + 10, 0, true);
    v.setUint16(p + 12, DOS_TANGGAL, true);
    v.setUint32(p + 14, i.crc, true);
    v.setUint32(p + 18, i.data.length, true);
    v.setUint32(p + 22, i.data.length, true);
    v.setUint16(p + 26, i.nm.length, true);
    v.setUint16(p + 28, 0, true);
    out.set(i.nm, p + 30);
    out.set(i.data, p + 30 + i.nm.length);
    p += 30 + i.nm.length + i.data.length;
  }
  const awalPusat = p;
  for (const i of info) {
    v.setUint32(p, 0x02014b50, true);
    v.setUint16(p + 4, 20, true);
    v.setUint16(p + 6, 20, true);
    v.setUint16(p + 8, 0, true);
    v.setUint16(p + 10, 0, true);
    v.setUint16(p + 12, 0, true);
    v.setUint16(p + 14, DOS_TANGGAL, true);
    v.setUint32(p + 16, i.crc, true);
    v.setUint32(p + 20, i.data.length, true);
    v.setUint32(p + 24, i.data.length, true);
    v.setUint16(p + 28, i.nm.length, true);
    // extra, comment, disk, internal and external attributes stay 0
    v.setUint32(p + 42, i.off, true);
    out.set(i.nm, p + 46);
    p += 46 + i.nm.length;
  }
  v.setUint32(p, 0x06054b50, true);
  v.setUint16(p + 8, info.length, true);
  v.setUint16(p + 10, info.length, true);
  v.setUint32(p + 12, p - awalPusat, true);
  v.setUint32(p + 16, awalPusat, true);
  return out;
}

/** Control characters XML 1.0 cannot carry (tab, line feed and carriage return are kept), and lone surrogates. */
// eslint-disable-next-line no-control-regex
const TAK_SAH = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

function esc(s: string): string {
  return s
    .replace(TAK_SAH, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** 0 -> A, 25 -> Z, 26 -> AA. */
function hurufKolom(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** Excel's sheet-name rules: at most 31 characters, none of []:*?/\, not empty, no leading or trailing apostrophe. Unique ignoring case. */
/** At most `maks` UTF-16 units (Excel counts those), never splitting a surrogate pair. */
function potong(s: string, maks: number): string {
  let hasil = "";
  for (const c of s) {
    if (hasil.length + c.length > maks) break;
    hasil += c;
  }
  return hasil;
}

function namaLembarSah(nama: string, dipakai: Set<string>): string {
  let n = nama.replace(TAK_SAH, "").replace(/[[\]:*?/\\]/g, " ").trim().replace(/^'+|'+$/g, "");
  n = potong(n, 31).trim();
  if (n === "") n = "Lembar";
  let hasil = n;
  for (let k = 2; dipakai.has(hasil.toLowerCase()); k++) {
    const akhiran = ` (${k})`;
    hasil = potong(n, 31 - akhiran.length) + akhiran;
  }
  dipakai.add(hasil.toLowerCase());
  return hasil;
}

const QTY = /^-?\d{1,12}(\.\d{1,3})?$/;
const TGL = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Excel date serial (1900 system) of "YYYY-MM-DD", for dates from 1900-03-01. */
function serialTanggal(s: string): number {
  const m = TGL.exec(s);
  if (!m) throw new GalatTulisXlsx(`Tanggal bukan YYYY-MM-DD: ${s}`);
  const [t, b, h] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(t, b - 1, h));
  if (d.getUTCFullYear() !== t || d.getUTCMonth() !== b - 1 || d.getUTCDate() !== h || t < 1900 || (t === 1900 && b < 3)) {
    throw new GalatTulisXlsx(`Tanggal tidak sah: ${s}`);
  }
  return Math.round((d.getTime() - Date.UTC(1899, 11, 30)) / 86_400_000);
}

// Style ids in styles.xml: 0 normal, 1 bold header, 2 rupiah, 3 qty, 4 date.
const GAYA = { rupiah: 2, qty: 3, tanggal: 4 } as const;

function sel(ref: string, jenis: JenisKolom, nilai: SelTulis | undefined): string {
  if (nilai === null || nilai === undefined) return "";
  if (jenis === "rupiah") {
    if (typeof nilai !== "bigint") throw new GalatTulisXlsx(`Rupiah harus bigint (${ref})`);
    // Excel keeps 15 significant digits: anything longer would be shown rounded
    if (nilai > 999_999_999_999_999n || nilai < -999_999_999_999_999n) {
      throw new GalatTulisXlsx(`Rupiah terlalu besar untuk Excel (${ref})`);
    }
    return `<c r="${ref}" s="${GAYA.rupiah}"><v>${nilai.toString()}</v></c>`;
  }
  if (typeof nilai !== "string") throw new GalatTulisXlsx(`Isi sel harus teks (${ref})`);
  if (jenis === "qty") {
    if (!QTY.test(nilai)) throw new GalatTulisXlsx(`Jumlah tidak sah (${ref}): ${nilai}`);
    return `<c r="${ref}" s="${GAYA.qty}"><v>${nilai}</v></c>`;
  }
  if (jenis === "tanggal") return `<c r="${ref}" s="${GAYA.tanggal}"><v>${serialTanggal(nilai)}</v></c>`;
  return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(nilai)}</t></is></c>`;
}

function xmlLembar(l: LembarXlsx): string {
  if (l.baris.length + 1 > 1_048_576) throw new GalatTulisXlsx("Terlalu banyak baris untuk Excel");
  if (l.kolom.length > 16_384) throw new GalatTulisXlsx("Terlalu banyak kolom untuk Excel");
  const lebar = l.kolom
    .map((k, i) => {
      const w = k.lebar ?? (k.jenis === "teks" ? 30 : k.jenis === "tanggal" ? 12 : 16);
      if (!(w > 0 && w <= 255)) throw new GalatTulisXlsx(`Lebar kolom tidak sah: ${k.judul}`);
      return `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`;
    })
    .join("");
  const kepala = l.kolom
    .map((k, i) => `<c r="${hurufKolom(i)}1" s="1" t="inlineStr"><is><t xml:space="preserve">${esc(k.judul)}</t></is></c>`)
    .join("");
  const isi = l.baris
    .map((r, bi) => {
      if (r.length > l.kolom.length) throw new GalatTulisXlsx(`Baris ${bi + 1} punya lebih banyak sel daripada kolom`);
      const nr = bi + 2;
      return `<row r="${nr}">${l.kolom.map((k, i) => sel(`${hurufKolom(i)}${nr}`, k.jenis, r[i])).join("")}</row>`;
    })
    .join("");
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="15"/>` +
    (lebar ? `<cols>${lebar}</cols>` : "") +
    `<sheetData><row r="1">${kepala}</row>${isi}</sheetData></worksheet>`
  );
}

const STYLES =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
  `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
  `<numFmts count="1"><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts>` +
  `<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
  `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
  `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
  `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
  `<cellXfs count="5">` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
  `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
  `<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
  `<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
  `</cellXfs>` +
  `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
  `</styleSheet>`;

/** Build an .xlsx (one or more sheets; first row bold and frozen). Throws GalatTulisXlsx on a value it cannot write exactly. */
export function tulisXlsx(lembar: LembarXlsx[]): Uint8Array {
  if (lembar.length === 0) throw new GalatTulisXlsx("Minimal satu lembar");
  const enc = new TextEncoder();
  const dipakai = new Set<string>();
  const nama = lembar.map((l) => namaLembarSah(l.nama, dipakai));
  const NS = `xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"`;
  const R = `http://schemas.openxmlformats.org/officeDocument/2006/relationships`;
  const PR = `http://schemas.openxmlformats.org/package/2006/relationships`;
  const kepala = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`;
  const n = lembar.length;
  const seq = (f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i + 1)).join("");
  const bagian: [string, string][] = [
    [
      "[Content_Types].xml",
      `${kepala}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
        seq((i) => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`) +
        `</Types>`,
    ],
    [
      "_rels/.rels",
      `${kepala}<Relationships xmlns="${PR}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ],
    [
      "xl/workbook.xml",
      `${kepala}<workbook ${NS} xmlns:r="${R}"><sheets>` +
        nama.map((s, i) => `<sheet name="${esc(s)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("") +
        `</sheets></workbook>`,
    ],
    [
      "xl/_rels/workbook.xml.rels",
      `${kepala}<Relationships xmlns="${PR}">` +
        seq((i) => `<Relationship Id="rId${i}" Type="${R}/worksheet" Target="worksheets/sheet${i}.xml"/>`) +
        `<Relationship Id="rId${n + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`,
    ],
    ["xl/styles.xml", STYLES],
    ...lembar.map((l, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, xmlLembar(l)]),
  ];
  return zipSimpan(bagian.map(([k, isi]) => [k, enc.encode(isi)]));
}
