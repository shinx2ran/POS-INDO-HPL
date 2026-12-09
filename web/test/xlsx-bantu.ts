// Test helper: a tiny stored (uncompressed) ZIP writer that builds .xlsx files for the import tests.
import { deflateRawSync } from "node:zlib";

function crc32(b: Uint8Array): number {
  let c = ~0;
  for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
  return ~c >>> 0;
}
function zip(berkas: Record<string, string>): ArrayBuffer {
  const enc = new TextEncoder();
  const lokal: number[] = [];
  const pusat: number[] = [];
  const le = (n: number, len: number) => Array.from({ length: len }, (_, i) => (n >>> (8 * i)) & 0xff);
  let n = 0;
  for (const [nama, isi] of Object.entries(berkas)) {
    const nm = enc.encode(nama);
    const data = enc.encode(isi);
    const crc = crc32(data);
    const off = lokal.length;
    lokal.push(...le(0x04034b50, 4), ...le(20, 2), 0, 0, 0, 0, 0, 0, 0, 0, ...le(crc, 4), ...le(data.length, 4), ...le(data.length, 4), ...le(nm.length, 2), 0, 0, ...nm, ...data);
    pusat.push(...le(0x02014b50, 4), ...le(20, 2), ...le(20, 2), 0, 0, 0, 0, 0, 0, 0, 0, ...le(crc, 4), ...le(data.length, 4), ...le(data.length, 4), ...le(nm.length, 2),
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...le(off, 4), ...nm);
    n++;
  }
  const akhir = [...le(0x06054b50, 4), 0, 0, 0, 0, ...le(n, 2), ...le(n, 2), ...le(pusat.length, 4), ...le(lokal.length, 4), 0, 0];
  return new Uint8Array([...lokal, ...pusat, ...akhir]).buffer;
}

export function xlsxSupplier(baris: string): ArrayBuffer {
  return zip({
    "xl/workbook.xml": `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Barang" sheetId="1" r:id="rId1"/><sheet name="Supplier" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="ws" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="ws" Target="worksheets/sheet2.xml"/></Relationships>`,
    "xl/sharedStrings.xml": `<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Nama</t></si><si><r><t>PT Contoh </t></r><r><t>Kayu</t></r></si></sst>`,
    "xl/worksheets/sheet1.xml": `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/></worksheet>`,
    "xl/worksheets/sheet2.xml": `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${baris}</sheetData></worksheet>`,
  });
}


// ---------------------------------------------------------------- a zip with the parts made by hand (deflated, or with a size that lies)

export interface EntriZip {
  nama: string;
  isi: string | Uint8Array;
  /** the part is deflated (else stored) */
  deflate?: boolean;
  /** the uncompressed size written in the central directory (default: the real one) */
  tak?: number;
}

export function zipLengkap(entri: EntriZip[]): ArrayBuffer {
  const enc = new TextEncoder();
  const lokal: number[] = [];
  const pusat: number[] = [];
  const le = (n: number, len: number) => Array.from({ length: len }, (_, i) => Math.floor(n / 2 ** (8 * i)) % 256);
  for (const e of entri) {
    const nm = enc.encode(e.nama);
    const asli = typeof e.isi === "string" ? enc.encode(e.isi) : e.isi;
    const data = e.deflate ? new Uint8Array(deflateRawSync(asli)) : asli;
    const tak = e.tak ?? asli.length;
    const metode = e.deflate ? 8 : 0;
    const crc = crc32(asli);
    const off = lokal.length;
    lokal.push(...le(0x04034b50, 4), ...le(20, 2), 0, 0, ...le(metode, 2), 0, 0, 0, 0, ...le(crc, 4), ...le(data.length, 4), ...le(tak, 4), ...le(nm.length, 2), 0, 0, ...nm);
    for (const x of data) lokal.push(x);
    pusat.push(...le(0x02014b50, 4), ...le(20, 2), ...le(20, 2), 0, 0, ...le(metode, 2), 0, 0, 0, 0, ...le(crc, 4), ...le(data.length, 4), ...le(tak, 4), ...le(nm.length, 2),
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...le(off, 4), ...nm);
  }
  const akhir = [...le(0x06054b50, 4), 0, 0, 0, 0, ...le(entri.length, 2), ...le(entri.length, 2), ...le(pusat.length, 4), ...le(lokal.length, 4), 0, 0];
  return new Uint8Array([...lokal, ...pusat, ...akhir]).buffer;
}

const NS = `xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"`;
/**
 * A workbook with the sheets "Barang" and "Satuan & Harga" whose <sheetData> is given as XML text, an optional styles part, and extra parts.
 * `deflate`: every part is deflated, as Excel writes it.
 */
export function xlsxDuaLembar(o: { barang?: string; harga?: string; gaya?: string; tambahan?: EntriZip[]; deflate?: boolean }): ArrayBuffer {
  const d = o.deflate ?? false;
  const entri: EntriZip[] = [
    { nama: "xl/workbook.xml", isi: `<?xml version="1.0"?><workbook ${NS} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Barang" sheetId="1" r:id="rId1"/><sheet name="Satuan &amp; Harga" sheetId="2" r:id="rId2"/></sheets></workbook>` },
    { nama: "xl/_rels/workbook.xml.rels", isi: `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="ws" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="ws" Target="worksheets/sheet2.xml"/></Relationships>` },
    { nama: "xl/worksheets/sheet1.xml", isi: `<?xml version="1.0"?><worksheet ${NS}><sheetData>${o.barang ?? ""}</sheetData></worksheet>` },
    { nama: "xl/worksheets/sheet2.xml", isi: `<?xml version="1.0"?><worksheet ${NS}><sheetData>${o.harga ?? ""}</sheetData></worksheet>` },
  ];
  if (o.gaya !== undefined) entri.push({ nama: "xl/styles.xml", isi: `<?xml version="1.0"?><styleSheet ${NS}>${o.gaya}</styleSheet>` });
  return zipLengkap([...entri.map((e) => ({ ...e, deflate: d })), ...(o.tambahan ?? [])]);
}
