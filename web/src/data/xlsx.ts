// A small reader of one sheet of an .xlsx file, for the template imports (4.6 impor_supplier). [Builder
// decision] No spreadsheet library is in the repository; an .xlsx is a ZIP of XML parts, so this reads the
// ZIP central directory, inflates the parts with the platform's DecompressionStream ('deflate-raw'), and
// reads workbook.xml (sheet name -> part), sharedStrings.xml and the sheet with DOMParser. Cells come back
// as the spreadsheet stored them: text as a string, a number as a number (so an NPWP typed as a number is
// sent as a number and refused NPWP_SEBAGAI_ANGKA by the database, never silently turned into text), a
// boolean as "TRUE"/"FALSE", an empty cell as null. Formulas give their cached value. Nothing is executed.

export type Sel = string | number | null;

export class GalatXlsx extends Error {}

const u16 = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8);
const u32 = (b: Uint8Array, o: number) => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;

interface Entri {
  nama: string;
  metode: number;
  ukuran: number;
  offset: number;
}

function daftarZip(b: Uint8Array): Map<string, Entri> {
  let e = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65_557); i--) {
    if (u32(b, i) === 0x06054b50) { e = i; break; }
  }
  if (e < 0) throw new GalatXlsx("Berkas bukan .xlsx");
  const jumlah = u16(b, e + 10);
  let p = u32(b, e + 16);
  const hasil = new Map<string, Entri>();
  const dek = new TextDecoder();
  for (let k = 0; k < jumlah; k++) {
    if (u32(b, p) !== 0x02014b50) throw new GalatXlsx("Berkas .xlsx rusak");
    const metode = u16(b, p + 10);
    const ukuran = u32(b, p + 20);
    const pn = u16(b, p + 28);
    const pe = u16(b, p + 30);
    const pk = u16(b, p + 32);
    const offset = u32(b, p + 42);
    const nama = dek.decode(b.subarray(p + 46, p + 46 + pn));
    hasil.set(nama, { nama, metode, ukuran, offset });
    p += 46 + pn + pe + pk;
  }
  return hasil;
}

async function bacaEntri(b: Uint8Array, e: Entri): Promise<string> {
  if (u32(b, e.offset) !== 0x04034b50) throw new GalatXlsx("Berkas .xlsx rusak");
  const awal = e.offset + 30 + u16(b, e.offset + 26) + u16(b, e.offset + 28);
  const data = b.subarray(awal, awal + e.ukuran);
  if (e.metode === 0) return new TextDecoder().decode(data);
  if (e.metode !== 8) throw new GalatXlsx("Kompresi .xlsx tidak dikenal");
  const ds = new DecompressionStream("deflate-raw");
  // a Response body, not Blob.stream(): the same in a browser and in the test environment (jsdom's Blob has no stream())
  const keluar = new Response(data.slice()).body!.pipeThrough(ds);
  return await new Response(keluar).text();
}

const xml = (s: string) => new DOMParser().parseFromString(s, "application/xml");
/** Elements by local name (namespaces vary between writers). */
const el = (n: Document | Element, nama: string) => [...n.getElementsByTagNameNS("*", nama)];

/** "C12" -> column index 2 (A = 0). */
function kolom(ref: string): number {
  const h = /^[A-Z]+/.exec(ref)?.[0] ?? "A";
  let n = 0;
  for (const c of h) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

/** The sheet names of a workbook, in order. */
export async function namaLembar(berkas: ArrayBuffer): Promise<string[]> {
  const b = new Uint8Array(berkas);
  const z = daftarZip(b);
  const wb = z.get("xl/workbook.xml");
  if (!wb) throw new GalatXlsx("Berkas bukan .xlsx");
  return el(xml(await bacaEntri(b, wb)), "sheet").map((s) => s.getAttribute("name") ?? "");
}

/** The largest file the web reads (the item template is about 1.5 MB with its prepared rows). */
export const BATAS_BERKAS_BYTE = 10 * 1024 * 1024;

type Zip = Map<string, Entri>;

async function bacaBersama(b: Uint8Array, z: Zip): Promise<string[]> {
  const ss = z.get("xl/sharedStrings.xml");
  return ss ? el(xml(await bacaEntri(b, ss)), "si").map((si) => el(si, "t").map((t) => t.textContent ?? "").join("")) : [];
}

/** The rows of one sheet part: each row an array of cells from column A; missing rows are empty arrays. */
async function bacaBagianLembar(b: Uint8Array, z: Zip, wbXml: Document, rels: Document, lembar: string, bersama: readonly string[]): Promise<Sel[][]> {
  const sheet = el(wbXml, "sheet").find((s) => s.getAttribute("name") === lembar);
  if (!sheet) throw new GalatXlsx(`Lembar "${lembar}" tidak ada di berkas`);
  const rid = sheet.getAttribute("r:id") ?? [...sheet.attributes].find((a) => a.localName === "id")?.value;
  const rel = el(rels, "Relationship").find((r) => r.getAttribute("Id") === rid);
  const target = rel?.getAttribute("Target") ?? "";
  const jalur = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
  const part = z.get(jalur);
  if (!part) throw new GalatXlsx("Berkas .xlsx rusak");
  const baris: Sel[][] = [];
  for (const r of el(xml(await bacaEntri(b, part)), "row")) {
    const nr = Number(r.getAttribute("r") ?? baris.length + 1);
    const isi: Sel[] = [];
    let k = 0;
    for (const c of el(r, "c")) {
      const ref = c.getAttribute("r");
      const ki = ref ? kolom(ref) : k;
      k = ki + 1;
      const t = c.getAttribute("t");
      const v = el(c, "v")[0]?.textContent ?? null;
      let nilai: Sel = null;
      if (t === "s") nilai = v === null ? null : (bersama[Number(v)] ?? null);
      else if (t === "inlineStr") nilai = el(c, "t").map((x) => x.textContent ?? "").join("");
      else if (t === "str" || t === "e") nilai = v;
      else if (t === "b") nilai = v === null ? null : v === "1" ? "TRUE" : "FALSE";
      else if (v !== null && v !== "") nilai = Number.isFinite(Number(v)) ? Number(v) : v;
      if (nilai === "") nilai = null;
      isi[ki] = nilai;
    }
    for (let i = 0; i < isi.length; i++) if (isi[i] === undefined) isi[i] = null;
    while (baris.length < nr - 1) baris.push([]);
    baris[nr - 1] = isi;
  }
  return baris;
}

/** The rows of the named sheet (row 1 first), each an array of cells from column A. Missing rows are empty arrays. */
export async function bacaLembar(berkas: ArrayBuffer, lembar: string): Promise<Sel[][]> {
  const b = new Uint8Array(berkas);
  const z = daftarZip(b);
  const wb = z.get("xl/workbook.xml");
  const rels = z.get("xl/_rels/workbook.xml.rels");
  if (!wb || !rels) throw new GalatXlsx("Berkas bukan .xlsx");
  const wbXml = xml(await bacaEntri(b, wb));
  // the sheet is looked up before the shared strings are read, so a wrong name is the first thing said
  if (!el(wbXml, "sheet").some((s) => s.getAttribute("name") === lembar)) throw new GalatXlsx(`Lembar "${lembar}" tidak ada di berkas`);
  return bacaBagianLembar(b, z, wbXml, xml(await bacaEntri(b, rels)), lembar, await bacaBersama(b, z));
}

/**
 * Several sheets of one workbook in one pass (the zip directory, the workbook and the shared strings are read once): sheet name ->
 * rows, as bacaLembar gives them. A pure function of the bytes; nothing is executed. A file over 10 MB, one that is not a zip, one
 * without a workbook, or a required sheet that is not there is refused with a message for the owner (GalatXlsx).
 */
export async function bacaXlsx(berkas: ArrayBuffer, lembar: readonly string[], pilihan: readonly string[] = []): Promise<Map<string, Sel[][]>> {
  if (berkas.byteLength > BATAS_BERKAS_BYTE) throw new GalatXlsx("Berkas lebih dari 10 MB: pakai templat barang yang asli");
  const b = new Uint8Array(berkas);
  const z = daftarZip(b);
  const wb = z.get("xl/workbook.xml");
  const rels = z.get("xl/_rels/workbook.xml.rels");
  if (!wb || !rels) throw new GalatXlsx("Berkas bukan .xlsx");
  const wbXml = xml(await bacaEntri(b, wb));
  const ada = el(wbXml, "sheet").map((s) => s.getAttribute("name") ?? "");
  for (const l of lembar) if (!ada.includes(l)) throw new GalatXlsx(`Lembar "${l}" tidak ada di berkas`);
  const relsXml = xml(await bacaEntri(b, rels));
  const bersama = await bacaBersama(b, z);
  const hasil = new Map<string, Sel[][]>();
  for (const l of lembar) hasil.set(l, await bacaBagianLembar(b, z, wbXml, relsXml, l, bersama));
  // `pilihan`: sheets that are read when the file has them and left out of the answer when it does not
  for (const l of pilihan) if (ada.includes(l)) hasil.set(l, await bacaBagianLembar(b, z, wbXml, relsXml, l, bersama));
  return hasil;
}
