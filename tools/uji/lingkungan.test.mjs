// The connection guards (tools/lib/lingkungan.mjs) and the pure readers behind the opening-load tools: a local URL
// that is not local, hidden sheets, the unzip cap. No database is needed here.
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { describe, it } from "node:test";
import { parseQty } from "../lib/angka.mjs";
import { periksaPilihan } from "../lib/lingkungan.mjs";
import { bukaBuku } from "../lib/xlsx.mjs";
import { buatXlsx, zip } from "./saldo-bantu.mjs";

describe("--url must really be this machine", () => {
  it("a ?host= or ?hostaddr= in the query would send the connection elsewhere: refused", () => {
    for (const q of ["host=192.0.2.1&connect_timeout=3", "hostaddr=192.0.2.1", "sslmode=disable&host=db.example.com"]) {
      assert.throws(() => periksaPilihan({ url: `postgresql://x@127.0.0.1:5432/posdb?${q}`, lingkungan: "lokal" }), /host|hostaddr/, q);
    }
    assert.deepEqual(periksaPilihan({ url: "postgresql://x@127.0.0.1:5432/posdb?sslmode=disable", lingkungan: "lokal" }), { lingkungan: "lokal", proyek: null });
  });
});

describe("a quantity with dot groups takes only a comma as its decimal sign", () => {
  const q = (x) => parseQty(x);
  it('"1.500.5" is not 1500.5; "1.500,5" is', () => {
    assert.equal(q("1.500.5").ok, false);
    assert.match(q("1.500.5").sebab, /titik dan koma|tidak jelas/);
    assert.equal(q("1.000.000.5").ok, false);
    const ok = q("1.500,5");
    assert.deepEqual(ok, { ok: true, milli: 1_500_500n });
    assert.deepEqual(q("12.5"), { ok: true, milli: 12_500n }); // no groups: a point is a decimal point
  });
});

describe("the .xlsx reader caps what it unzips", () => {
  const MB = 2 ** 20;
  /** An .xlsx whose sheet part is `mb` MB of spaces (deflated: a few KB); `palsu` lies about the size in the directory. */
  const bom = (mb, palsu = null) => zip({
    "xl/workbook.xml": '<workbook xmlns:r="x"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${" ".repeat(mb * MB)}</sheetData></worksheet>`,
  }, { deflate: true, ukuranPalsu: palsu });

  it("a part that declares more than 50 MB is refused before it is inflated", () => {
    const b = bukaBuku(bom(60));
    assert.throws(() => b.bacaLembar("S"), /terlalu besar/);
  });
  it("a part that lies about its size is stopped while inflating, with the same message", () => {
    const b = bukaBuku(bom(60, 1000));
    assert.throws(() => b.bacaLembar("S"), /terlalu besar/);
  });
  it("an ordinary file still reads", () => {
    assert.deepEqual(bukaBuku(buatXlsx([{ nama: "S", baris: [["a", 1]] }], { deflate: true })).bacaLembar("S"), [["a", 1]]);
    assert.ok(zlib.deflateRawSync(Buffer.alloc(10)).length > 0);
  });
});
