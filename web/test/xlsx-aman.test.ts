// The .xlsx reader against files built to hurt it: formula errors and date cells that must not pass as plain values, a zip that inflates
// into far more than it declares, and row or column numbers no Excel sheet has. Every file here is built by hand from invented cells.
import { afterEach, describe, expect, it } from "vitest";
import { bacaLembar, bacaXlsx, batasXlsx, GalatXlsx, SelTandai } from "../src/data/xlsx.ts";
import { xlsxDuaLembar, zipLengkap } from "./xlsx-bantu.ts";

const LEMBAR = ["Barang", "Satuan & Harga"];
const BATAS_ASLI = { ...batasXlsx };
afterEach(() => { batasXlsx.entri = BATAS_ASLI.entri; batasXlsx.total = BATAS_ASLI.total; });
const sel = (r: string, t: string | null, v: string, s?: number) => `<c r="${r}"${t ? ` t="${t}"` : ""}${s !== undefined ? ` s="${s}"` : ""}><v>${v}</v></c>`;
const baca = async (b: ArrayBuffer) => (await bacaXlsx(b, LEMBAR)).get("Barang")!;

describe("bacaXlsx: a formula error is marked, not passed as text", () => {
  const berkas = () => xlsxDuaLembar({ barang: `<row r="1">${sel("A1", "e", "#N/A")}${sel("B1", "str", "#N/A")}${sel("C1", null, "5")}</row>` });

  it("gives a cell of type error as a SelTandai galat with the cached error, and leaves text and numbers as they were", async () => {
    const r = (await baca(berkas()))[0]!;
    expect(r[0]).toBeInstanceOf(SelTandai);
    expect(r[0]).toMatchObject({ jenis: "galat", teks: "#N/A" });
    expect(String(r[0])).toBe("#N/A");
    expect(r[1]).toBe("#N/A");   // a formula result that is the text "#N/A" is text (the check refuses that by its value)
    expect(r[2]).toBe(5);
  });

  it("bacaLembar (the supplier import) is unchanged: plain values only", async () => {
    const r = (await bacaLembar(berkas(), "Barang"))[0]!;
    expect(r).toEqual(["#N/A", "#N/A", 5]);
  });
});

describe("bacaXlsx: a number in a date format is marked", () => {
  const gaya = `<numFmts count="3"><numFmt numFmtId="164" formatCode="[$-409]d/m/yyyy"/><numFmt numFmtId="165" formatCode="#,##0 &quot;hari&quot;"/><numFmt numFmtId="166" formatCode="&quot;Rp&quot; #,##0"/></numFmts>`
    + `<cellXfs count="8"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="3"/><xf numFmtId="166"/><xf numFmtId="22"/><xf numFmtId="47"/></cellXfs>`;

  it("marks ids 14-22 and 45-47 and a custom code with d, m, y or h, and nothing else", async () => {
    const r = (await baca(xlsxDuaLembar({ gaya, barang: `<row r="1">${[0, 1, 2, 3, 4, 5, 6, 7].map((s) => sel(`${"ABCDEFGH"[s]}1`, null, "45000", s)).join("")}</row>` })))[0]!;
    expect(r.map((x) => (x instanceof SelTandai ? x.jenis : x))).toEqual([45000, "tanggal", "tanggal", 45000, 45000, 45000, "tanggal", "tanggal"]);
    expect(String(r[1])).toBe("45000");
  });

  it("marks a cell of type d (an ISO date), and a file without styles gives plain numbers", async () => {
    const r = (await baca(xlsxDuaLembar({ gaya, barang: `<row r="1">${sel("A1", "d", "2026-12-09")}</row>` })))[0]!;
    expect(r[0]).toMatchObject({ jenis: "tanggal" });
    const tanpa = (await baca(xlsxDuaLembar({ barang: `<row r="1">${sel("A1", null, "45000", 1)}</row>` })))[0]!;
    expect(tanpa[0]).toBe(45000);
  });

  it("does not mark text or a number in a plain format, and bacaLembar never marks", async () => {
    const b = xlsxDuaLembar({ gaya, barang: `<row r="1">${sel("A1", "str", "14", 1)}${sel("B1", null, "7", 4)}${sel("C1", null, "45000", 1)}</row>` });
    expect((await baca(b))[0]).toEqual(["14", 7, expect.any(SelTandai)]);
    expect((await bacaLembar(b, "Barang"))[0]).toEqual(["14", 7, 45000]);
  });
});

describe("bacaXlsx: a zip that is bigger than it looks", () => {
  const MB = 1024 * 1024;
  const kecil = { nama: "xl/besar.bin", isi: "x" };

  it("refuses a part that declares more than 100 MB inflated, before inflating anything", async () => {
    const b = xlsxDuaLembar({ tambahan: [{ ...kecil, tak: 100 * MB + 1 }] });
    await expect(bacaXlsx(b, LEMBAR)).rejects.toThrow("Berkas terlalu besar setelah dibuka");
    await expect(bacaXlsx(b, LEMBAR)).rejects.toBeInstanceOf(GalatXlsx);
    // 100 MB declared is still allowed (the data here is tiny, so only the declaration is looked at)
    await expect(bacaXlsx(xlsxDuaLembar({ tambahan: [{ ...kecil, tak: 100 * MB }] }), LEMBAR)).resolves.toBeInstanceOf(Map);
  });

  it("refuses parts that declare more than 200 MB together, though each is under 100 MB", async () => {
    const b = xlsxDuaLembar({ tambahan: [{ nama: "xl/a.bin", isi: "x", tak: 70 * MB }, { nama: "xl/b.bin", isi: "x", tak: 70 * MB }, { nama: "xl/c.bin", isi: "x", tak: 61 * MB }] });
    await expect(bacaXlsx(b, LEMBAR)).rejects.toThrow("Berkas terlalu besar setelah dibuka");
    const ok = xlsxDuaLembar({ tambahan: [{ nama: "xl/a.bin", isi: "x", tak: 70 * MB }, { nama: "xl/b.bin", isi: "x", tak: 70 * MB }, { nama: "xl/c.bin", isi: "x", tak: 59 * MB }] });
    await expect(bacaXlsx(ok, LEMBAR)).resolves.toBeInstanceOf(Map);
  });

  it("stops inflating a part that is bigger than it declared (the declared size lied)", async () => {
    batasXlsx.entri = 2_000;
    const isi = `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><!--${"a".repeat(50_000)}--><sheetData/></worksheet>`;
    const b = zipLengkap([
      ...[
        { nama: "xl/workbook.xml", isi: `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Barang" sheetId="1" r:id="rId1"/><sheet name="Satuan &amp; Harga" sheetId="2" r:id="rId2"/></sheets></workbook>` },
        { nama: "xl/_rels/workbook.xml.rels", isi: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="ws" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="ws" Target="worksheets/sheet2.xml"/></Relationships>` },
      ].map((e) => ({ ...e, deflate: true })),
      { nama: "xl/worksheets/sheet1.xml", isi, deflate: true, tak: 100 },   // declares 100 bytes, inflates to over 50,000
      { nama: "xl/worksheets/sheet2.xml", isi: "<worksheet/>", deflate: true },
    ]);
    await expect(bacaXlsx(b, LEMBAR)).rejects.toThrow("Berkas terlalu besar setelah dibuka");
  });

  it("stops when the parts together inflate past the total, each under the part limit", async () => {
    batasXlsx.total = 3_000;
    const isi = (n: number) => `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><!--${"a".repeat(n)}--><sheetData/></worksheet>`;
    const b = xlsxDuaLembar({ deflate: true, barang: "", harga: "", tambahan: [] });
    // the workbook, rels and two small sheets fit; a sheet of 4,000 bytes (declared 10) does not
    await expect(bacaXlsx(b, LEMBAR)).resolves.toBeInstanceOf(Map);
    const grande = zipLengkap([
      { nama: "xl/workbook.xml", isi: `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Barang" sheetId="1" r:id="rId1"/><sheet name="Satuan &amp; Harga" sheetId="2" r:id="rId2"/></sheets></workbook>`, deflate: true },
      { nama: "xl/_rels/workbook.xml.rels", isi: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="ws" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="ws" Target="worksheets/sheet2.xml"/></Relationships>`, deflate: true },
      { nama: "xl/worksheets/sheet1.xml", isi: isi(1_500), deflate: true, tak: 10 },
      { nama: "xl/worksheets/sheet2.xml", isi: isi(1_500), deflate: true, tak: 10 },
    ]);
    await expect(bacaXlsx(grande, LEMBAR)).rejects.toThrow("Berkas terlalu besar setelah dibuka");
  });

  it("also counts a stored part against the total", async () => {
    batasXlsx.total = 500;
    await expect(bacaXlsx(xlsxDuaLembar({ barang: `<row r="1">${sel("A1", "str", "x".repeat(600))}</row>` }), LEMBAR)).rejects.toThrow("Berkas terlalu besar setelah dibuka");
  });
});

describe("bacaXlsx: rows and columns an Excel sheet cannot have", () => {
  it.each([
    ["row 1,048,577", `<row r="1048577">${sel("A1048577", null, "1")}</row>`, /baris/],
    ["a row number of 4 billion", `<row r="4294967295">${sel("A1", null, "1")}</row>`, /baris/],
    ["a row number that is not a number", `<row r="abc">${sel("A1", null, "1")}</row>`, /baris/],
    ["row 0", `<row r="0">${sel("A1", null, "1")}</row>`, /baris/],
    ["column XFE (16,385)", `<row r="1">${sel("XFE1", null, "1")}</row>`, /kolom/],
    ["a column of seven letters", `<row r="1">${sel("ZZZZZZZ1", null, "1")}</row>`, /kolom/],
  ])("refuses %s", async (_n, baris, teks) => {
    const t0 = Date.now();
    await expect(bacaXlsx(xlsxDuaLembar({ barang: baris }), LEMBAR)).rejects.toThrow(teks);
    await expect(bacaXlsx(xlsxDuaLembar({ barang: baris }), LEMBAR)).rejects.toBeInstanceOf(GalatXlsx);
    expect(Date.now() - t0).toBeLessThan(2_000);
  });

  it("accepts the last row (1,048,576) and the last column (XFD)", async () => {
    const r = await baca(xlsxDuaLembar({ barang: `<row r="1">${sel("XFD1", null, "7")}</row><row r="1048576">${sel("A1048576", null, "9")}</row>` }));
    expect(r).toHaveLength(1_048_576);
    expect(r[0]).toHaveLength(16_384);
    expect(r[0]![16_383]).toBe(7);
    expect(r[1_048_575]).toEqual([9]);
  });
});
