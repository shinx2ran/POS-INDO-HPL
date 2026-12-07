// Unit tests of the exact number, date and .xlsx readers the opening-load tool stands on (spec 3.2, 4.5),
// and of the file formats against the owner's real templates in docs/templat (sheet and column names).
import assert from "node:assert/strict";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { bagiBulat, biayaSatuan, nilaiBaris, parseQty, parseRupiah, parseTanggal, tampilRupiah, teksQty } from "../lib/angka.mjs";
import { bukaBuku } from "../lib/xlsx.mjs";
import { AKAR, bukaKlien, siapkanServer } from "./bantu.mjs";
import { HEADER_HARGA, HEADER_PIUTANG, buatXlsx, dbDunia, serial } from "./saldo-bantu.mjs";

const uang = (x) => {
  const h = parseRupiah(x);
  return h.ok ? h.nilai : `salah: ${h.sebab}`;
};

describe("money parses exactly, whatever the spelling", () => {
  it('"Rp 150.000", "150000", 150000, "150.000", "Rp150.000,-" and "150.000,00" are all 150000', () => {
    for (const x of ["Rp 150.000", "150000", 150000, "150.000", "Rp150.000,-", "150.000,00", " rp. 150.000 ", "Rp 150.000"]) {
      assert.equal(uang(x), 150000n, JSON.stringify(x));
    }
  });
  it("zero is a figure; large figures stay exact (no floats)", () => {
    assert.equal(uang(0), 0n);
    assert.equal(uang("0"), 0n);
    assert.equal(uang("8.999.999.999.999"), 8_999_999_999_999n);
    assert.equal(uang("9.000.000.000.001"), "salah: terlalu besar");
  });
  it("a fractional rupiah, a negative, text and an unclear separator are refused", () => {
    assert.match(uang(150000.5), /pecahan/);
    assert.match(uang("150.000,5"), /pecahan/);
    assert.match(uang("150000.5"), /pecahan/);
    assert.match(uang("1,5"), /pecahan/);
    assert.match(uang("150,000"), /tidak jelas/); // English thousands comma: refused, never read as 150
    assert.match(uang(-1), /negatif/);
    assert.match(uang("-5"), /negatif/);
    assert.match(uang("seratus"), /bukan angka/);
    assert.match(uang(null), /kosong/);
    assert.match(uang("  "), /kosong/);
    assert.match(uang(Number.NaN), /bukan angka/);
  });
});

describe("quantities are exact decimals with at most 3 decimals", () => {
  const q = (x) => {
    const h = parseQty(x);
    return h.ok ? teksQty(h.milli) : `salah: ${h.sebab}`;
  };
  it("whole, decimal point or comma, numbers and text agree", () => {
    assert.equal(q(12), "12");
    assert.equal(q("12"), "12");
    assert.equal(q(12.5), "12.5");
    assert.equal(q("12,5"), "12.5");
    assert.equal(q("12.5"), "12.5");
    assert.match(q("0,125"), /tidak jelas/); // three decimals in text could be a thousands sign: typed as a number it is exact
    assert.equal(q(0.125), "0.125");
    assert.equal(q("0"), "0");
    assert.equal(q("1.000,5"), "1000.5");
  });
  it("more than 3 decimals, float noise, negatives, thousands dots and text are refused", () => {
    assert.match(q(1.2345), /3 desimal/);
    assert.match(q(0.1 + 0.2), /3 desimal/);
    assert.match(q("1.250"), /tidak jelas/);
    assert.match(q("-1"), /negatif/);
    assert.match(q("dua"), /bukan angka/);
    assert.match(q(null), /kosong/);
    assert.match(q("100.000.000.000"), /tidak jelas|terlalu besar/);
    assert.match(q("100000000000"), /terlalu besar/);
  });
});

describe("rounding agrees with the spec's examples", () => {
  it("a dus of 15 at Rp 300,000 is Rp 20,000 per batang; a dus of 12 at Rp 100,000 is Rp 8,333", () => {
    assert.equal(biayaSatuan(300_000n, 15_000n), 20_000n);
    assert.equal(biayaSatuan(100_000n, 12_000n), 8_333n);
    assert.equal(biayaSatuan(100_002n, 12_000n), 8_334n); // 8333.5 rounds half up
  });
  it("a stock row's value is bb(qty x cost, 1000) half up", () => {
    assert.equal(nilaiBaris(12_500n, 8_333n), 104_163n); // 12.5 x 8333 = 104162.5 -> 104163
    assert.equal(nilaiBaris(1_000n, 20_000n), 20_000n);
    assert.equal(bagiBulat(5n, 2n), 3n);
    assert.equal(tampilRupiah(874995n), "Rp 874.995");
  });
});

describe("dates", () => {
  it("Excel serials and ISO text parse; text such as '3 Jan 2027' and nonsense do not", () => {
    assert.deepEqual(parseTanggal(serial("2026-12-31")), { ok: true, iso: "2026-12-31" });
    assert.equal(parseTanggal(serial("2026-12-31"), true).ok, true); // the 1904 system gives another date, not an error
    assert.notEqual(parseTanggal(serial("2026-12-31"), true).iso, "2026-12-31");
    assert.deepEqual(parseTanggal("2027-01-03"), { ok: true, iso: "2027-01-03" });
    assert.equal(parseTanggal("3 Jan 2027").ok, false);
    assert.equal(parseTanggal("2027-02-30").ok, false);
    assert.equal(parseTanggal(null).ok, false);
    assert.equal(parseTanggal(5).ok, false);
  });
});

describe("the .xlsx reader", () => {
  it("reads shared strings, numbers, formulas' cached values and gaps, stored or deflated", () => {
    for (const deflate of [false, true]) {
      const b = bukaBuku(buatXlsx([{ nama: "Satu & Dua", baris: [["Kode", "Jumlah"], ["A&B <1>", 1500000], [null, null, "x"], { r: 6, sel: ["jauh", { f: "1+1", v: 2 }] }] }], { deflate }));
      assert.deepEqual(b.namaLembar(), ["Satu & Dua"]);
      const r = b.bacaLembar("Satu & Dua");
      assert.deepEqual(r[0], ["Kode", "Jumlah"]);
      assert.deepEqual(r[1], ["A&B <1>", 1500000]);
      assert.deepEqual(r[2], [null, null, "x"]);
      assert.deepEqual(r[3], []);
      assert.deepEqual(r[5], ["jauh", 2]);
      assert.throws(() => b.bacaLembar("Tidak ada"), /tidak ada di berkas/);
    }
  });
  it("a file that is not an .xlsx is refused", () => {
    assert.throws(() => bukaBuku(Buffer.from("bukan zip")), /bukan \.xlsx/);
  });
});

describe("the tool's sheets and columns are the owner templates' (docs/templat)", () => {
  const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  it("templat-pelanggan sheet Piutang awal: the header row the tool reads", () => {
    const r = bukaBuku(path.join(AKAR, "docs", "templat", "templat-pelanggan.xlsx")).bacaLembar("Piutang awal");
    assert.deepEqual(r[0].map(norm), HEADER_PIUTANG);
  });
  it("templat-barang sheet Satuan & Harga: Kode barang, Satuan jual and Harga modal (column G) are where the tool reads them", () => {
    const r = bukaBuku(path.join(AKAR, "docs", "templat", "templat-barang.xlsx")).bacaLembar("Satuan & Harga");
    assert.deepEqual(r[0].slice(0, 8).map(norm), HEADER_HARGA);
    assert.equal(norm(r[0][6]), "Harga modal");
    // the template's own example rows carry the marker the tool skips
    assert.match(String(r[1][7]), /CONTOH - hapus/);
  });
});

describe("the integer rounding is the database's bagi_bulat", () => {
  let db;
  before(async () => {
    await siapkanServer();
    db = await dbDunia("angka");
  });
  after(async () => db?.hapus());
  it("biayaSatuan and nilaiBaris equal bagi_bulat for a spread of figures, half cases included", async () => {
    const k = await bukaKlien(db.url);
    try {
      const modal = [0n, 1n, 100_000n, 100_002n, 300_000n, 123_457n, 999_999_999n, 9_000_000_000_000n];
      const isi = [1_000n, 12_000n, 15_000n, 50_000n, 1_500n, 7_000n, 333n];
      for (const m of modal) {
        for (const i of isi) {
          const r = await k.query("SELECT bagi_bulat($1::numeric * 1000, $2::numeric) AS x", [m.toString(), i.toString()]);
          assert.equal(biayaSatuan(m, i).toString(), r.rows[0].x.toString(), `${m} / ${i}`);
        }
      }
      for (const q of [1n, 500n, 12_500n, 3_333n, 99_999_999_999_999n]) {
        for (const c of [0n, 1n, 8_333n, 20_000n, 123_457n]) {
          const r = await k.query("SELECT bagi_bulat($1::numeric * $2::numeric, 1000) AS x", [q.toString(), c.toString()]);
          assert.equal(nilaiBaris(q, c).toString(), r.rows[0].x.toString(), `${q} x ${c}`);
        }
      }
    } finally {
      await k.end();
    }
  });
});
