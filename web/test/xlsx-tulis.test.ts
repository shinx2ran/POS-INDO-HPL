import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bacaLembar, namaLembar } from "../src/data/xlsx.ts";
import { crc32, GalatTulisXlsx, tulisXlsx, type LembarXlsx } from "../src/data/xlsx-tulis.ts";

const ab = (u: Uint8Array): ArrayBuffer => u.slice().buffer;

const contoh: LembarXlsx = {
  nama: "Laporan",
  kolom: [
    { judul: "Nama & <Jenis>", jenis: "teks" },
    { judul: "Harga", jenis: "rupiah" },
    { judul: "Jumlah", jenis: "qty" },
    { judul: "Tanggal", jenis: "tanggal" },
  ],
  baris: [
    ["Kayu & \"papan\" <A> 'b' 🙂", 0n, "1.5", "2027-01-03"],
    ["Satu", 1n, "0.333", "2027-02-01"],
    ["Besar", 1234567n, "12", "2027-12-31"],
    ["Minus", -5000n, "-2.5", null],
    [null, null, null, null],
  ],
};

describe("tulisXlsx", () => {
  it("CRC-32 of 123456789 is 0xCBF43926", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("starts with the ZIP signature", () => {
    const b = tulisXlsx([contoh]);
    expect([...b.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
  });

  it("round-trips through the reader: headers, text, rupiah, qty, date, null", async () => {
    const b = tulisXlsx([contoh]);
    expect(await namaLembar(ab(b))).toEqual(["Laporan"]);
    const r = await bacaLembar(ab(b), "Laporan");
    expect(r[0]).toEqual(["Nama & <Jenis>", "Harga", "Jumlah", "Tanggal"]);
    expect(r[1]).toEqual(["Kayu & \"papan\" <A> 'b' 🙂", 0, 1.5, 46_390]); // 2027-01-03
    expect(r[2]).toEqual(["Satu", 1, 0.333, 46_419]);
    expect(r[3]).toEqual(["Besar", 1_234_567, 12, 46_752]);
    expect(r[4]).toEqual(["Minus", -5000, -2.5]); // the reader drops trailing empty cells
    expect(r[5] ?? []).toEqual([]);
  });

  it("writes several sheets", async () => {
    const b = tulisXlsx([
      contoh,
      { nama: "Dua", kolom: [{ judul: "X", jenis: "teks" }], baris: [["a"], ["b"]] },
    ]);
    expect(await namaLembar(ab(b))).toEqual(["Laporan", "Dua"]);
    expect(await bacaLembar(ab(b), "Dua")).toEqual([["X"], ["a"], ["b"]]);
    expect((await bacaLembar(ab(b), "Laporan")).length).toBe(6);
  });

  it("strips control characters and keeps tab and newline", async () => {
    const b = tulisXlsx([{ nama: "T", kolom: [{ judul: "A\u0001", jenis: "teks" }], baris: [["x\u0000y\tz\nw\u000B"]] }]);
    expect(await bacaLembar(ab(b), "T")).toEqual([["A"], ["xy\tz\nw"]]);
  });

  it("sanitises sheet names", async () => {
    const b = tulisXlsx([
      { nama: "A[b]:c*d?e/f\\g", kolom: [], baris: [] },
      { nama: "x".repeat(40), kolom: [], baris: [] },
      { nama: "", kolom: [], baris: [] },
      { nama: "'x'", kolom: [], baris: [] },
      { nama: "X", kolom: [], baris: [] },
      { nama: "x", kolom: [], baris: [] },
    ]);
    const n = await namaLembar(ab(b));
    expect(n[0]).toBe("A b  c d e f g");
    expect(n[1]).toBe("x".repeat(31));
    expect(n[2]).toBe("Lembar");
    expect(n[3]).toBe("x");
    expect(n[4]).toBe("X (2)");
    expect(n[5]).toBe("x (3)");
    for (const s of n) expect(s.length).toBeLessThanOrEqual(31);
  });

  it("has a bold header, a frozen pane, column widths and number formats", () => {
    const t = new TextDecoder().decode(tulisXlsx([{ ...contoh, kolom: contoh.kolom.map((k, i) => (i === 0 ? { ...k, lebar: 40 } : k)) }]));
    expect(t).toContain('<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>');
    expect(t).toContain('width="40" customWidth="1"');
    expect(t).not.toContain('formatCode="#,##0.###"'); // Excel would show "12." for whole quantities
    expect(t).toContain('<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>');
    expect(t).toContain('formatCode="dd/mm/yyyy"');
    expect(t).toContain("<b/>");
  });

  it("refuses a rupiah beyond Excel's 15 digits and a non-bigint rupiah", () => {
    const k = [{ judul: "R", jenis: "rupiah" as const }];
    expect(() => tulisXlsx([{ nama: "a", kolom: k, baris: [[1_000_000_000_000_000n]] }])).toThrow(GalatTulisXlsx);
    expect(() => tulisXlsx([{ nama: "a", kolom: k, baris: [[-1_000_000_000_000_000n]] }])).toThrow(GalatTulisXlsx);
    expect(() => tulisXlsx([{ nama: "a", kolom: k, baris: [["100"]] }])).toThrow(GalatTulisXlsx);
    const t = new TextDecoder().decode(tulisXlsx([{ nama: "a", kolom: k, baris: [[999_999_999_999_999n]] }]));
    expect(t).toContain("<v>999999999999999</v>");
  });

  it("cuts a sheet name to 31 UTF-16 units without splitting an emoji", () => {
    const t = new TextDecoder().decode(tulisXlsx([{ nama: "😀".repeat(20), kolom: [], baris: [] }]));
    const nama = /<sheet name="([^"]*)"/.exec(t)![1]!;
    expect(nama).toBe("😀".repeat(15));
    expect(nama.length).toBe(30);
  });

  it("refuses a bad qty", () => {
    for (const q of ["1,5", "1.5555", "abc", "", "1e3", " 1", "1.", ".5", "0x10", "NaN", "Infinity"]) {
      expect(() => tulisXlsx([{ nama: "a", kolom: [{ judul: "Q", jenis: "qty" }], baris: [[q]] }]), q).toThrow(GalatTulisXlsx);
    }
  });

  it("refuses a bad date", () => {
    for (const d of ["2027-02-30", "2027-13-01", "03/01/2027", "2027-1-3", "", "abc", "1899-12-31", "1900-02-28"]) {
      expect(() => tulisXlsx([{ nama: "a", kolom: [{ judul: "D", jenis: "tanggal" }], baris: [[d]] }]), d).toThrow(GalatTulisXlsx);
    }
  });

  it("refuses a row longer than the columns, and no sheets", () => {
    expect(() => tulisXlsx([{ nama: "a", kolom: [{ judul: "A", jenis: "teks" }], baris: [["x", "y"]] }])).toThrow(GalatTulisXlsx);
    expect(() => tulisXlsx([])).toThrow(GalatTulisXlsx);
  });

  it("agrees with LibreOffice when it is installed", () => {
    let soffice = "";
    try {
      soffice = execFileSync("which", ["soffice"], { encoding: "utf8" }).trim();
    } catch {
      return; // not installed: skipped
    }
    const dir = mkdtempSync(join(tmpdir(), "xlsx-tulis-"));
    const f = join(dir, "contoh.xlsx");
    writeFileSync(f, tulisXlsx([{ ...contoh, baris: contoh.baris.slice(0, 4) }]));
    execFileSync(soffice, ["--headless", "--convert-to", "csv", "--outdir", dir, f], { stdio: "ignore", timeout: 120_000 });
    const csv = readFileSync(join(dir, "contoh.csv"), "utf8").trim().split(/\r?\n/);
    // LibreOffice's CSV export writes dates in its own US order, so the date column is checked on the HTML export below.
    const tanpaTanggal = csv.map((x) => x.replace(/,[^,]*$/, ""));
    expect(tanpaTanggal[0]).toBe("Nama & <Jenis>,Harga,Jumlah");
    expect(tanpaTanggal[1]).toBe('"Kayu & ""papan"" <A> \'b\' 🙂",0,1.5');
    expect(tanpaTanggal[2]).toBe("Satu,1,0.333");
    expect(tanpaTanggal[3]).toBe("Besar,1234567,12");
    expect(tanpaTanggal[4]).toBe("Minus,-5000,-2.5");
    execFileSync(soffice, ["--headless", "--convert-to", "html", "--outdir", dir, f], { stdio: "ignore", timeout: 120_000 });
    const html = readFileSync(join(dir, "contoh.html"), "utf8");
    for (const d of ["1,234,567", "-5,000", "03/01/2027", "01/02/2027", "31/12/2027"]) expect(html).toContain(`>${d}<`);
  }, 150_000);
});
