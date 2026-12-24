// tools/lib/penjualan-hitung.mjs hitungPenjualan on its own (spec 4.9 "Count-day sales", decision 254): which WIB days
// are count days, and which count days have no line in Laporan Penjualan; and the reading of Toqoo's two reports [rev 3.56].
// Invented items and names; times are WIB.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bacaPenjualan, bacaStokToqoo, hitungPenjualan } from "../lib/penjualan-hitung.mjs";
import { buatXlsx, folderSementara, serial, tulisBerkas } from "./saldo-bantu.mjs";

/** An instant in microseconds from WIB wall-clock text "YYYY-MM-DDTHH:MM:SS". */
const us = (wib) => BigInt(Date.parse(`${wib}+07:00`)) * 1000n;
/** An item's reference time(s): the latest, and optionally the earliest. */
const acuan = (akhir, awal) => ({ us: us(akhir), hari: akhir.slice(0, 10), tampil: akhir.replace("T", " "), presisi: "detik",
  ...(awal ? { awalUs: us(awal), awalTampil: awal.replace("T", " ") } : {}) });
/** A Laporan Penjualan line typed at `wib` on its own Tgl Transaksi. */
const baris = (n, nama, wib, qty = 1) => ({ lembar: "Penjualan", baris: n, trx: { hari: wib.slice(0, 10) }, input: { hari: wib.slice(0, 10), us: us(wib), tampil: wib },
  invoice: `INV-${n}`, nama, kunci: nama.toLowerCase(), qtyMentah: qty, retur: "" });

/** hitungPenjualan over one-unit (buah) items `hitung` {kode: acuan}, each named its kode in Toqoo, and `lines`. */
function jalan(hitung, lines) {
  const ids = Object.keys(hitung);
  return hitungPenjualan({
    hitung: new Map(ids.map((id) => [id, { kode: id, acuan: hitung[id] }])),
    namaToqoo: ids.map((id) => ({ barang_id: id, kode: id, nama_toqoo: id })),
    satuan: new Map(ids.map((id) => [id, new Map([["buah", 1000n]])])),
    kodeBarang: new Map(ids.map((id) => [id, id])),
    penjualan: { masalah: [], baris: lines },
    stokToqoo: new Map(),
  });
}

describe("[rev 3.11] (decision 254) count days: every WIB day from the earliest count time to the latest, inclusive", () => {
  // UJI-A counted on 26 Nov 20:00 only, UJI-B on 28 Nov 08:00 only: the count runs over 26, 27 and 28 Nov. UJI-A sold 2 on
  // 27 Nov 10:00 (after its count): taken out, not ignored as another day.
  const r = jalan({ "UJI-A": acuan("2026-11-26T20:00:00"), "UJI-B": acuan("2026-11-28T08:00:00") }, [baris(4, "UJI-A", "2026-11-27T10:00:00", 2)]);

  it("a day between two items' count days is a count day", () => {
    assert.deepEqual(r.hariHitung, ["2026-11-26", "2026-11-27", "2026-11-28"]);
    assert.equal(r.hariLain, 0);
  });
  it("a sale on that middle day after the item's count is taken out", () => {
    assert.equal(r.dikurangi.get("UJI-A")?.milli, 2000n);
    assert.deepEqual(r.didaftar, []);
  });
  it("one item counted at two times on 26 and 28 Nov also makes 27 Nov a count day (between its times: listed)", () => {
    const s = jalan({ "UJI-C": acuan("2026-11-28T08:00:00", "2026-11-26T20:00:00") }, [baris(4, "UJI-C", "2026-11-27T10:00:00")]);
    assert.deepEqual(s.hariHitung, ["2026-11-26", "2026-11-27", "2026-11-28"]);
    assert.match(s.didaftar[0]?.sebab ?? "", /^antara dua jam hitung/);
  });
});

describe("[rev 3.11] (decision 254) a count day with no line in Laporan Penjualan is named (a warning, not a stop)", () => {
  it("lists the count days on which no line was typed or dated; a day before the count does not cover one", () => {
    const r = jalan({ "UJI-A": acuan("2026-11-26T20:00:00"), "UJI-B": acuan("2026-11-28T08:00:00") },
      [baris(4, "UJI-A", "2026-11-27T10:00:00"), baris(5, "UJI-A", "2026-11-25T10:00:00")]);
    assert.deepEqual(r.hariTanpaBaris, ["2026-11-26", "2026-11-28"]);
  });
  it("a line typed late on a count day (Tgl Input) covers that day too", () => {
    const telat = { ...baris(4, "UJI-A", "2026-11-26T21:00:00"), trx: { hari: "2026-11-25" } };
    const r = jalan({ "UJI-A": acuan("2026-11-26T20:00:00") }, [telat]);
    assert.deepEqual(r.hariTanpaBaris, []);
  });
  it("every count day with a line: none named", () => {
    const r = jalan({ "UJI-A": acuan("2026-11-27T10:00:00") }, [baris(4, "UJI-A", "2026-11-27T09:00:00")]);
    assert.deepEqual(r.hariTanpaBaris, []);
  });
});

describe("[rev 3.56] a line is ignored only when both its dates fall before the first count day", () => {
  // UJI-A counted on Wed 30 Dec 15:00 and the whole count ends there; the shop still sells in Toqoo on Thu 31 Dec.
  const hitung = { "UJI-A": acuan("2026-12-30T15:00:00") };

  it("a sale on the day after the last count time is taken out, and named as dated after the last count day", () => {
    const r = jalan(hitung, [baris(2, "UJI-A", "2026-12-30T15:30:00", 1), baris(3, "UJI-A", "2026-12-31T10:00:00", 3)]);
    assert.equal(r.dikurangi.get("UJI-A")?.milli, 4000n, "1 sold on 30 Dec 15:30 and 3 sold on 31 Dec 10:00 are off the shelf");
    assert.deepEqual(r.setelahHariTerakhir.map((b) => b.baris), [3]);
    assert.equal(r.hariLain, 0);
    assert.deepEqual(r.hariHitung, ["2026-12-30"]); // still the count days only: the missing-day warning is about them
  });
  it("a line after the last count day that cannot be taken out is listed like a count-day line", () => {
    const retur = { ...baris(4, "UJI-A", "2026-12-31T11:00:00"), retur: "RT-1" };
    const r = jalan(hitung, [baris(3, "UJI-X", "2026-12-31T10:00:00"), retur]);
    assert.deepEqual(r.didaftar.map((d) => d.baris), [3, 4]);
    assert.match(r.didaftar[0].sebab, /^Nama SKU tidak cocok/);
    assert.match(r.didaftar[1].sebab, /Kode Retur\/Inv "RT-1"/);
    assert.equal(r.dikurangi.size, 0);
  });
  it("dated before the first count day but typed after the last one: listed as typed late, not ignored", () => {
    const telat = { ...baris(3, "UJI-A", "2026-12-31T10:00:00"), trx: { hari: "2026-12-29" } };
    const r = jalan(hitung, [telat]);
    assert.match(r.didaftar[0]?.sebab ?? "", /^diinput belakangan/);
    assert.equal(r.hariLain, 0);
    assert.deepEqual(r.setelahHariTerakhir, []); // the sale's own date (Tgl Transaksi) is not after the count
  });
  it("both dates before the first count day: ignored and counted, as before", () => {
    const r = jalan(hitung, [baris(2, "UJI-A", "2026-12-29T16:00:00", 5)]);
    assert.equal(r.hariLain, 1);
    assert.equal(r.dikurangi.size + r.didaftar.length + r.setelahHariTerakhir.length, 0);
    assert.deepEqual(r.hariTanpaBaris, ["2026-12-30"]);
  });
});

describe("[rev 3.56] (decision 154 amended) a line typed late whose two dates are both after the item's latest count day", () => {
  // UJI-A counted on Thu 26 Nov 15:00, UJI-B on Sat 28 Nov 15:00 (the last count day). Each line is 3 units of UJI-A or UJI-B.
  const hitung = { "UJI-A": acuan("2026-11-26T15:00:00"), "UJI-B": acuan("2026-11-28T15:00:00") };
  /** A line dated `trx` and typed at `ketik`. */
  const telat = (n, nama, trx, ketik) => ({ ...baris(n, nama, ketik, 3), trx: { hari: trx } });

  it("is taken out: nobody can have counted those goods (dated 27 Nov, typed 28 Nov 09:00)", () => {
    const r = jalan(hitung, [telat(2, "UJI-A", "2026-11-27", "2026-11-28T09:00:00")]);
    assert.equal(r.dikurangi.get("UJI-A")?.milli, 3000n);
    assert.deepEqual(r.didaftar, []);
  });
  it("dated after the last count day of all: taken out and in the list of sales after it", () => {
    const r = jalan(hitung, [telat(2, "UJI-B", "2026-11-29", "2026-11-30T09:00:00")]);
    assert.equal(r.dikurangi.get("UJI-B")?.milli, 3000n);
    assert.deepEqual(r.setelahHariTerakhir.map((b) => b.baris), [2]);
  });
  it("one date on or before the item's latest count day: still listed for a hand check", () => {
    const r = jalan({ ...hitung, "UJI-C": acuan("2026-11-28T08:00:00", "2026-11-26T08:00:00") }, [
      telat(2, "UJI-A", "2026-11-26", "2026-11-27T09:00:00"), // sold on its count day: before or after 15:00 is not known
      telat(3, "UJI-A", "2026-11-25", "2026-11-27T09:00:00"),
      telat(4, "UJI-B", "2026-11-27", "2026-11-29T09:00:00"), // after UJI-A's day, not after UJI-B's own
      telat(5, "UJI-C", "2026-11-27", "2026-11-29T09:00:00"), // between its two count days
      telat(6, "UJI-X", "2026-11-29", "2026-11-30T09:00:00"), // no such item
    ]);
    assert.deepEqual(r.didaftar.map((d) => d.baris), [2, 3, 4, 5, 6]);
    for (const d of r.didaftar) assert.match(d.sebab, /^diinput belakangan/);
    assert.equal(r.dikurangi.size, 0);
  });
});

// ------------------------------------------------------------------------------- Toqoo's two reports as files [rev 3.56]

const H = "2026-12-30"; // the count day; UJI-A 10 at 15:00
const JUDUL_JUAL = ["Tgl Input", "Tgl Transaksi", "No Invoice", "Nama SKU", "QTY", "Kode Retur/Inv"];
let dir;
let ke = 0;
const buku = (lembar, opsi) => {
  dir ??= folderSementara("penjualan-hitung");
  return tulisBerkas(dir, `buku-${++ke}.xlsx`, buatXlsx(lembar, opsi));
};
/** A line of Laporan Penjualan on the count day: [jam, No Invoice, Nama SKU, QTY, Kode Retur/Inv]. */
const garis = ([jam, inv, nama, qty, retur]) => [`${H} ${jam}:00`, serial(H), inv, nama, qty, retur ?? null];
const jual = (...rows) => buku([{ nama: "Sheet1", baris: [JUDUL_JUAL, ...rows.map(garis)] }]);
/** Reads `berkas` and works it out against UJI-A (10 at 15:00, Toqoo ID TQ-A) and UJI-B (counted 15:00, TQ-B), or counted at the
 *  times `jam` gives; `lain`: more of hitungPenjualan's own input. */
function jalanBerkas(berkas, stokToqoo = new Map(), { jam = {}, ...lain } = {}) {
  const ids = ["UJI-A", "UJI-B"];
  return hitungPenjualan({
    ...lain,
    hitung: new Map(ids.map((id) => [id, { kode: id, acuan: acuan(jam[id] ?? `${H}T15:00:00`) }])),
    namaToqoo: ids.map((id) => ({ barang_id: id, kode: id, nama_toqoo: id })),
    kodeToqoo: new Map([["UJI-A", new Set(["tq-a"])], ["UJI-B", new Set(["tq-b"])]]),
    satuan: new Map(ids.map((id) => [id, new Map([["buah", 1000n]])])),
    kodeBarang: new Map(ids.map((id) => [id, id])),
    penjualan: bacaPenjualan(berkas), stokToqoo,
  });
}
const keluar = (r) => Object.fromEntries([...r.dikurangi].map(([id, d]) => [id, Number(d.milli) / 1000]));

describe("[rev 3.56] a Toqoo report is one sheet: any other sheet with content stops the run", () => {
  const SATU = { nama: "Sheet1", baris: [JUDUL_JUAL, garis(["16:00", "I-1", "UJI-A", 1])] };
  const DUA = { nama: "Tempelan pemilik", baris: [JUDUL_JUAL, garis(["17:00", "I-2", "UJI-A", 3])] };

  it("Laporan Penjualan with a second sheet, visible or hidden, with or without the headings: 3 sold there would stay in the stock", () => {
    for (const [lembar, opsi] of [[[SATU, DUA]], [[SATU, DUA], { sembunyi: { "Tempelan pemilik": "hidden" } }], [[SATU, DUA], { sembunyi: { "Tempelan pemilik": "veryHidden" } }],
      [[{ nama: "Catatan", baris: [[null], [null, "x"]] }, SATU]]]) {
      const berkas = buku(lembar, opsi);
      let r;
      try {
        r = bacaPenjualan(berkas);
      } catch (err) {
        assert.equal(err.message, "Laporan Penjualan: berkasnya punya lembar lain yang berisi (1 lembar, terlihat atau tersembunyi), dan isinya tidak dibaca. Ekspor lagi Laporan Penjualan untuk seluruh periodenya dari Toqoo sebagai SATU berkas dengan satu lembar; jangan menempelkan beberapa ekspor menjadi satu. Tidak ada yang dimuat");
        continue;
      }
      assert.fail(`only ${r.baris.length} line was read and nothing said so`);
    }
  });
  it("Laporan Stok Aktual too, in its own words", () => {
    const stok = { nama: "Sheet1", baris: [["ID/Kode SKU", "Nama SKU", "Satuan"], ["TQ-A", "UJI-A", "bh"]] };
    assert.throws(() => bacaStokToqoo(buku([stok, { nama: "Sheet2", baris: [["TQ-Z"]] }, { nama: "Sheet3", baris: [[5]] }])),
      { message: "Laporan Stok Aktual: berkasnya punya lembar lain yang berisi (2 lembar, terlihat atau tersembunyi), dan isinya tidak dibaca. Ekspor lagi Laporan Stok Aktual dari Toqoo sebagai SATU berkas dengan satu lembar; jangan menempelkan beberapa ekspor menjadi satu. Tidak ada yang dimuat" });
  });
  it("an empty other sheet (Excel's own Sheet2, or cells with only spaces) is no reason to stop", () => {
    assert.equal(bacaPenjualan(buku([SATU, { nama: "Sheet2", baris: [] }, { nama: "Sheet3", baris: [[null, "  "]] }])).baris.length, 1);
  });
});

describe("[rev 3.56] a nota whose every line is in Laporan Penjualan k times (pasted twice?) is listed, never taken out", () => {
  // I-1: A 2 and B 1, pasted twice; I-2: A 3 once; I-3: A 1 twice and B 1 once, so not every line is repeated.
  const rows = [["16:00", "I-1", "UJI-A", 2], ["16:00", "I-1", "UJI-B", 1], ["16:10", "I-2", "UJI-A", 3], ["16:00", "I-1", "UJI-A", 2], ["16:00", "I-1", "UJI-B", 1],
    ["16:20", "I-3", "UJI-A", 1], ["16:20", "I-3", "UJI-A", 1], ["16:20", "I-3", "UJI-B", 1]];
  it("its 4 rows are listed with the number of times, and so are the 2 equal rows of I-3; the other rows are taken out: A 3, B 1", () => {
    const f = jual(...rows);
    const r = jalanBerkas(f);
    assert.deepEqual(keluar(r), { "UJI-A": 3, "UJI-B": 1 }, "the pasted rows were taken out twice");
    assert.deepEqual(r.didaftar.map((d) => d.baris), [2, 3, 5, 6, 7, 8]);
    assert.equal(r.didaftar[4].sebab, "baris ini ada 2 kali di Laporan Penjualan, sama persis: mungkin tertempel dua kali, mungkin memang begitu di Toqoo. Tidak dikurangi; cocokkan dengan nota aslinya di Toqoo");
    assert.equal(r.didaftar[0].sebab, "semua baris nota ini ada 2 kali di Laporan Penjualan: mungkin tertempel dua kali, mungkin memang begitu di Toqoo. Tidak dikurangi; cocokkan dengan nota aslinya di Toqoo");
    assert.deepEqual([...bacaPenjualan(f).notaBerulang], [["I-1", 2]]);
    assert.deepEqual(r.masalah, []);
  });
  it("k is the largest number that divides every line's count: A twice and B four times is 2; A twice and B three times is none", () => {
    const n = (nama, kali, inv) => Array.from({ length: kali }, () => ["16:00", inv, nama, 1]);
    assert.deepEqual([...bacaPenjualan(jual(...n("UJI-A", 2, "X"), ...n("UJI-B", 4, "X"), ...n("UJI-A", 2, "Y"), ...n("UJI-B", 3, "Y"))).notaBerulang], [["X", 2]]);
  });
  it("one export with the date as text and the other as a date: still the same line", () => {
    const f = buku([{ nama: "Sheet1", baris: [JUDUL_JUAL, [`${H} 16:00:00`, serial(H), "I-1", "UJI-A", 2, null], [serial(H) + 16 / 24, "30/12/2026", "I-1", " uji-a ", "2", null]] }]);
    assert.deepEqual([...bacaPenjualan(f).notaBerulang], [["I-1", 2]]);
  });
  it("[rev 3.56] (n1L-1) a line is told apart by what is read and by its money (Harga Jual, Gross Price, Total Diskon/SKU, by value); no other column says anything", () => {
    const f = (judul, ...ekor) => buku([{ nama: "Sheet1", baris: [[...JUDUL_JUAL, ...judul], ...ekor.map((x) => [`${H} 16:00:00`, serial(H), "I-1", "UJI-A", 1, null, ...x])] }]);
    const baca = (judul, ...ekor) => { const p = bacaPenjualan(f(judul, ...ekor)); return [p.notaBerulang.size, p.barisBerulang.size]; };
    // one item on two lines at two prices, two gross amounts or two line discounts: two lines
    assert.deepEqual(baca(["Harga Jual"], [10000], [8000]), [0, 0]);
    assert.deepEqual(baca(["Gross Price"], [10000], [8000]), [0, 0]);
    assert.deepEqual(baca(["Total Diskon/SKU"], [0], [500]), [0, 0]);
    assert.deepEqual(baca(["harga  jual"], ["10.000"], ["8.000"]), [0, 0]);
    // the same amount written another way is the same line, as in a copy pasted as shown
    for (const lain of ["10000", "10.000", "Rp 10.000", "10,000", "10.000,00", 10000.4, 9999.5]) assert.deepEqual(baca(["Harga Jual"], [10000], [lain]), [1, 2], String(lain));
    assert.deepEqual(baca(["Harga Jual"], [33333.3333], [33333.33]), [1, 2]);
    for (const nol of [null, "", "-", "0", " "]) assert.deepEqual(baca(["Harga Jual", "Total Diskon/SKU"], [10000, 0], [10000, nol]), [1, 2], String(nol));
    // a column that is not a line's money says nothing: Faktur Pajak filled in later, a net price shown shorter, an own note
    assert.deepEqual(baca(["Harga Jual", "Faktur Pajak"], [10000, null], [10000, "sudah"]), [1, 2]);
    assert.deepEqual(baca(["Harga Jual", "Net Price"], [10000, 33333.3333], [10000, 33333.33]), [1, 2]);
    assert.deepEqual(baca(["Harga Jual"], [10000], [10000, "potongan"]), [1, 2]);
    assert.deepEqual(baca(["Harga Jual"], [10000], [10000, null, " "]), [1, 2]);
    // an export without these columns: the cells read decide alone, as before
    assert.deepEqual(baca(["Harga"], [10000], [8000]), [1, 2]);
  });
  it("[rev 3.56] (n2L-1, n3L-1) a money column tells two lines apart only when each of them has a filled cell in it that can be read", () => {
    const f = (judul, ...ekor) => buku([{ nama: "Sheet1", baris: [[...JUDUL_JUAL, ...judul], ...ekor.map((x) => [`${H} 16:00:00`, serial(H), "I-1", "UJI-A", 1, null, ...x])] }]);
    const baca = (judul, ...ekor) => { const p = bacaPenjualan(f(judul, ...ekor)); return [p.notaBerulang.size, p.barisBerulang.size]; };
    // a copy whose amount is written in a form that is not read: no evidence of another price
    for (const lain of ["Rp 10.000,-", "10.000,-", "IDR 10.000", "Rp: 10.000", "#####", "sepuluh ribu", "1.5E+06", true]) assert.deepEqual(baca(["Harga Jual"], [10000], [lain]), [1, 2], String(lain));
    assert.deepEqual(baca(["Harga Jual", "Total Diskon/SKU"], [10000, -500], [10000, "-Rp500"]), [1, 2]);
    assert.deepEqual(baca(["Harga Jual", "Total Diskon/SKU"], [10000, 500], ["Rp 10.000,-", "(500)"]), [1, 2]);
    // two amounts that are both not read say nothing either, the same text or not
    assert.deepEqual(baca(["Harga Jual"], ["sepuluh ribu"], ["Sepuluh Ribu"]), [1, 2]);
    assert.deepEqual(baca(["Harga Jual"], ["sepuluh ribu"], ["delapan ribu"]), [1, 2]);
    // a copy pasted without its money columns: every money cell of the line is empty
    assert.deepEqual(baca(["Harga Jual"], [10000], [null]), [1, 2]);
    assert.deepEqual(baca(["Harga Jual"], [10000], []), [1, 2]);
    assert.deepEqual(baca(["Harga Jual", "Gross Price", "Total Diskon/SKU"], [10000, 10000, 0], [null, " ", ""]), [1, 2]);
    // one such line beside two that differ in a price that is read: all three are one line three times
    assert.deepEqual(baca(["Harga Jual"], [10000], [8000], ["Rp 10.000,-"]), [1, 3]);
    assert.deepEqual(baca(["Harga Jual"], [10000], [8000], [null]), [1, 3]);
    // it reaches no other line: another quantity, product or nota keeps its own money
    const g = buku([{ nama: "Sheet1", baris: [[...JUDUL_JUAL, "Harga Jual"], ...[["I-1", "UJI-A", 1, 10000], ["I-1", "UJI-A", 1, 8000], ["I-1", "UJI-A", 2, null], ["I-1", "UJI-B", 1, "?"], ["I-2", "UJI-A", 1, null]]
      .map(([inv, nama, qty, harga]) => [`${H} 16:00:00`, serial(H), inv, nama, qty, null, harga])] }]);
    assert.deepEqual([bacaPenjualan(g).notaBerulang.size, bacaPenjualan(g).barisBerulang.size], [0, 0]);
    // each column on its own: one that is filled and read in both lines still tells them apart, and "-" is a filled 0
    assert.deepEqual(baca(["Harga Jual", "Total Diskon/SKU"], [10000, null], [8000, null]), [0, 0]);
    assert.deepEqual(baca(["Harga Jual", "Total Diskon/SKU"], [null, 0], [null, 500]), [0, 0]);
    assert.deepEqual(baca(["Total Diskon/SKU"], ["-"], [500]), [0, 0]);
    assert.deepEqual(baca(["Total Diskon/SKU"], ["-"], [0]), [1, 2]);
    assert.deepEqual(baca(["Harga Jual"], [10000], ["Rp"]), [1, 2]); // a currency sign without a number is no amount
    // (n3L-1) a copy that lost only some of its amounts (cut after QTY, which stands behind Harga Jual in Toqoo's order; or
    // one column not pasted): the columns it still has are equal, the others say nothing
    const TIGA = ["Harga Jual", "Gross Price", "Total Diskon/SKU"];
    assert.deepEqual(baca(TIGA, [10000, 10000, 0], [10000, null, null]), [1, 2]);
    assert.deepEqual(baca(TIGA, [10000, 10000, 0], [10000, null, 0]), [1, 2]);
    assert.deepEqual(baca(TIGA, [10000, 10000, 0], [null, 10000, 0]), [1, 2]);
    assert.deepEqual(baca(TIGA, [10000, 9500, 500], [10000, 9500, null]), [1, 2]);
    assert.deepEqual(baca(TIGA, [10000, 9500, 500], [10000, 9500, "Rp 500,-"]), [1, 2]);
    // so an empty discount beside a filled one is no evidence either: the same price and gross amount are one line twice
    assert.deepEqual(baca(TIGA, [10000, 10000, null], [10000, 10000, 500]), [1, 2]);
    // (n3L-2) and a column that is not read does not hide two prices that are: one item at 10,000 and at 8,000
    assert.deepEqual(baca(TIGA, [10000, 10000, "Rp 0,-"], [8000, 8000, "Rp 0,-"]), [0, 0]);
    assert.deepEqual(baca(TIGA, [10000, "#VALUE!", 0], [8000, 8000, 0]), [0, 0]);
    assert.deepEqual(baca(TIGA, [10000, null, null], [8000, 8000, 0]), [0, 0]);
    // three lines: the copy without amounts takes the column from all three, the price that is read still parts them
    assert.deepEqual(baca(TIGA, [10000, 10000, 0], [8000, 8000, 0], [10000, null, null]), [0, 2]);
    assert.deepEqual(baca(TIGA, [10000, 10000, 0], [8000, 8000, 0], [null, null, null]), [1, 3]);
  });
  it("two such notas do not stop the load, three do, with the advice to export again as one file", () => {
    const dobel = (inv) => [["16:00", inv, "UJI-A", 1], ["16:00", inv, "UJI-A", 1]];
    assert.deepEqual(jalanBerkas(jual(...dobel("P"), ...dobel("Q"))).masalah, []);
    const m = jalanBerkas(jual(...dobel("P"), ...dobel("Q"), ...dobel("R"))).masalah;
    assert.deepEqual(m.map((x) => [x.lembar, x.baris, x.skip, x.pesan]), [["Penjualan", null, false, "ada 3 nota yang semua barisnya muncul dua kali atau lebih: kelihatannya beberapa ekspor tertempel menjadi satu. Ekspor lagi Laporan Penjualan untuk seluruh periodenya dari Toqoo sebagai SATU berkas dengan satu lembar; jangan menempelkan beberapa ekspor menjadi satu"]]);
  });

  /** Each [No Invoice, date, hour, Nama SKU, date of Tgl Input when typed on another day] as a nota of one line of 1, in the file twice. */
  const dobelPada = (...nota) => buku([{ nama: "Sheet1", baris: [JUDUL_JUAL, ...nota.flatMap(([inv, hari, jam, nama = "UJI-A", ketik = hari]) =>
    Array.from({ length: 2 }, () => [`${ketik} ${jam}:00`, serial(hari), inv, nama, 1, null]))] }]);
  const LAMA = [["L-1", "2026-12-02", "10:00"], ["L-2", "2026-12-09", "10:00"], ["L-3", "2026-12-29", "23:59"]];
  const berhenti = (r) => r.masalah.map((m) => /^ada (\d+) nota/.exec(m.pesan)?.[1]);

  it("three of them before the first count day do not stop the load and are not listed: 6 rows of another day", () => {
    const f = dobelPada(...LAMA, ["B-1", H, "16:00"]);
    const r = jalanBerkas(f);
    assert.deepEqual(r.masalah.map((m) => m.pesan), [], "old notas that have nothing to do with the stock stop the load");
    assert.deepEqual(r.didaftar.map((d) => d.baris), [8, 9]); // the one of the count day still is
    assert.deepEqual([r.hariLain, r.dikurangi.size], [6, 0]);
    assert.equal(bacaPenjualan(f).notaBerulang.size, 4);
  });
  it("three on or after the first count day stop it, before or after the hour of the count; the older ones are not in the number", () => {
    assert.deepEqual(berhenti(jalanBerkas(dobelPada(...LAMA, ["B-1", H, "00:00"], ["B-2", H, "16:00"], ["B-3", "2026-12-31", "09:00"]))), ["3"]);
    assert.deepEqual(berhenti(jalanBerkas(dobelPada(...LAMA, ["B-1", H, "00:00"], ["B-2", H, "16:00"]))), []);
  });
  it("one dated before that day but typed on it counts, like a row without a Nama SKU of that day", () => {
    const r = jalanBerkas(dobelPada(["B-1", "2026-12-29", "16:00", "UJI-A", H], ["B-2", H, "16:00", null], ["B-3", H, "16:00"]));
    assert.deepEqual(berhenti(r), ["3"]);
  });
  it("a count over two days: the first of them decides, also for a nota of an item counted on the second", () => {
    // UJI-B counted on 30 Dec 15:00 or not until 31 Dec 08:00; the three notas are UJI-B's of 30 Dec, before its own count.
    const nota = (hari) => dobelPada(["B-1", hari, "10:00", "UJI-B"], ["B-2", hari, "11:00", "UJI-B"], ["B-3", hari, "12:00", "UJI-B"]);
    const jam = { "UJI-B": "2026-12-31T08:00:00" };
    assert.deepEqual(berhenti(jalanBerkas(nota(H), new Map(), { jam })), ["3"]);
    assert.deepEqual(berhenti(jalanBerkas(nota("2026-12-29"), new Map(), { jam })), []);
    // with every item counted on 31 Dec, 30 Dec is before the count
    assert.deepEqual(berhenti(jalanBerkas(nota(H), new Map(), { jam: { "UJI-A": "2026-12-31T08:00:00", ...jam } })), []);
  });
  it("a late sheet of an item already loaded: its doubled sales of the days before are still listed, as between two count times", () => {
    const r = jalanBerkas(dobelPada(...LAMA.map(([inv, , jam]) => [inv, "2026-12-28", jam])), new Map(), { sudahDimuat: new Set(["UJI-A"]) });
    assert.deepEqual(berhenti(r), []);
    assert.deepEqual([...new Set(r.didaftar.map((d) => d.sebab.split(" (")[0]))], ["antara dua jam hitung"]);
    assert.deepEqual([r.didaftar.length, r.dikurangi.size], [6, 0]);
  });
  // [rev 3.56] 3 sold once, the row pasted twice: 3 is right, 6 was taken out
  it("two equal rows without a No Invoice are listed too; another second, QTY or name is another row", () => {
    const f = buku([{ nama: "Sheet1", baris: [JUDUL_JUAL, garis(["16:00", null, "UJI-A", 3]), garis(["16:00", null, "UJI-A", 3]),
      [`${H} 16:00:01`, serial(H), null, "UJI-A", 3, null], garis(["16:00", null, "UJI-A", 4]), garis(["16:00", null, "UJI-B", 3])] }]);
    const r = jalanBerkas(f);
    assert.deepEqual(keluar(r), { "UJI-A": 7, "UJI-B": 3 });
    assert.deepEqual(r.didaftar.map((d) => [d.baris, d.sebab.slice(0, 20)]), [[2, "baris ini ada 2 kali"], [3, "baris ini ada 2 kali"]]);
    assert.deepEqual([bacaPenjualan(f).baris.length, bacaPenjualan(f).notaBerulang.size], [5, 0]); // the rows themselves stay as they are (replay tool)
  });
  it("an equal row counts to the three notas like a whole nota; without a No Invoice each time of typing is a nota", () => {
    const satu = (jam, inv) => [[jam, inv, "UJI-A", 1], [jam, inv, "UJI-A", 1], [jam, inv, "UJI-B", 1]];
    const PESAN = (n) => `ada ${n} nota yang semua atau sebagian barisnya muncul dua kali atau lebih: kelihatannya beberapa ekspor tertempel menjadi satu. Ekspor lagi Laporan Penjualan untuk seluruh periodenya dari Toqoo sebagai SATU berkas dengan satu lembar; jangan menempelkan beberapa ekspor menjadi satu`;
    assert.deepEqual(jalanBerkas(jual(...satu("16:00", "P"), ...satu("16:10", "Q"), ...satu("16:10", "Q").slice(0, 2))).masalah, []); // two notas
    assert.deepEqual(jalanBerkas(jual(...satu("16:00", "P"), ...satu("16:10", "Q"), ...satu("16:20", "R"))).masalah.map((m) => m.pesan), [PESAN(3)]);
    assert.deepEqual(jalanBerkas(jual(...satu("16:00", null), ...satu("16:10", null), ...satu("16:20", "R"))).masalah.map((m) => m.pesan), [PESAN(3)]);
    assert.deepEqual(jalanBerkas(jual(...satu("16:00", null), ["16:00", null, "UJI-B", 1])).masalah, []); // one nota without a number
  });
  it("equal rows from before the first count day are neither listed nor counted", () => {
    const f = dobelPada(...["L-1", "L-2", "L-3"].map((inv) => [inv, "2026-12-29", "10:00"]));
    const rows = ["L-1", "L-2", "L-3"].map((inv) => ["2026-12-29 10:00:00", serial("2026-12-29"), inv, "UJI-B", 5, null]);
    const g = buku([{ nama: "Sheet1", baris: [JUDUL_JUAL, ...rows, ...rows.flatMap((x) => Array.from({ length: 2 }, () => [...x.slice(0, 3), "UJI-A", 1, null]))] }]);
    for (const x of [f, g]) assert.deepEqual([jalanBerkas(x).masalah, jalanBerkas(x).didaftar], [[], []]);
  });
});

describe("[rev 3.56] a sales row above the heading row", () => {
  const DI_ATAS = "baris penjualan ini ada di atas baris judul, jadi tidak dibaca (mungkin lembarnya diurutkan bersama judulnya, atau baris baru ditempel di atasnya). Ekspor lagi Laporan Penjualan untuk seluruh periodenya dari Toqoo sebagai SATU berkas dengan satu lembar; jangan menempelkan beberapa ekspor menjadi satu";
  it("a date and a Nama SKU or a QTY there: each such row is a problem with its number", () => {
    const f = buku([{ nama: "Sheet1", baris: [garis(["16:00", "I-1", "UJI-A", 3]), [null, serial(H), null, null, 2, null], [`${H} 16:00:00`, null, null, "UJI-B", null, null], JUDUL_JUAL, garis(["16:30", "I-2", "UJI-A", 1])] }]);
    const b = bacaPenjualan(f);
    assert.deepEqual(b.masalah.map((m) => [m.lembar, m.baris, m.skip, m.pesan]), [1, 2, 3].map((n) => ["Penjualan", n, false, DI_ATAS]));
    assert.deepEqual(b.baris.map((x) => x.baris), [5]);
    assert.equal(jalanBerkas(f).masalah.length, 3);
  });
  it("a title, a period and a total above the headings are none", () => {
    const f = buku([{ nama: "Sheet1", baris: [["Laporan Penjualan"], ["Periode", serial(H), "s/d", null], [`${H} 07:00:00`, "dicetak", "oleh", null, null], [null, null, "Total", "UJI-A", 12], JUDUL_JUAL, garis(["16:30", "I-2", "UJI-A", 1])] }]);
    assert.deepEqual(bacaPenjualan(f).masalah, []);
  });
});

describe("[rev 3.56] a placeholder in Kode Retur/Inv is no return code", () => {
  it("each of them is an ordinary sale: 10 rows of 1 are taken out", () => {
    const isi = ["-", "0", 0, "n", "No", "FALSE", " Tidak ", "tidak  ada", "", null];
    const r = jalanBerkas(jual(...isi.map((x, i) => ["16:00", `I-${i}`, "UJI-A", 1, x])));
    assert.deepEqual(keluar(r), { "UJI-A": 10 }, r.didaftar.map((d) => d.sebab).join("; "));
  });
  it("a real code still marks every line of its nota, also the lines that hold a placeholder, whatever the order", () => {
    for (const kode of [["RT-1", "-", null], ["-", "RT-1", null], [null, "-", "RT-1"]]) {
      const r = jalanBerkas(jual(...kode.map((x, i) => ["16:00", "I-1", "UJI-A", i + 1, x]), ["16:00", "I-2", "UJI-A", 4, "-"]));
      assert.deepEqual(keluar(r), { "UJI-A": 4 });
      assert.deepEqual(r.didaftar.map((d) => d.sebab), Array(3).fill('nota dengan Kode Retur/Inv "RT-1"'));
    }
  });
  it("bacaPenjualan itself still gives the cell as it is (the replay tool reads it too)", () => {
    assert.deepEqual(bacaPenjualan(jual(["16:00", "I-1", "UJI-A", 1, "-"], ["16:00", "I-1", "UJI-B", 1])).baris.map((b) => b.retur), ["-", "-"]);
  });
});

describe("[rev 3.56] a sales row with a QTY but without a Nama SKU", () => {
  it("is listed when it has a No Invoice or a date; a blank row and a total row are skipped", () => {
    const f = buku([{ nama: "Sheet1", baris: [JUDUL_JUAL, garis(["16:00", "I-1", "UJI-A", 1]),
      /* 3 */ garis(["17:00", "I-1", null, 3]), /* 4 */ [null, null, "I-2", "  ", 2, null], /* 5 */ [null, serial(H), null, null, 4, null],
      /* 6 */ [], /* 7 */ [null, null, null, null, 23, null], /* 8 */ ["Total", null, null, null, 23, null], /* 9 */ [null, null, "Grand Total", null, 23, null],
      /* 10 */ garis(["17:00", "I-3", null, null])] }]);
    const r = jalanBerkas(f);
    assert.deepEqual(r.didaftar.map((d) => [d.baris, d.sebab, d.qty, d.invoice]), [[3, "Nama SKU kosong", "3", "I-1"], [4, "Nama SKU kosong", "2", "I-2"], [5, "Nama SKU kosong", "4", ""]],
      "a sold line was dropped without a word");
    assert.deepEqual(keluar(r), { "UJI-A": 1 });
    const b = bacaPenjualan(f);
    assert.deepEqual([b.baris.map((x) => x.baris), b.tanpaNama.map((x) => x.baris), b.masalah], [[2], [3, 4, 5], []]);
  });
  it("one of a day before the count is another day's row, like any line", () => {
    const r = jalanBerkas(buku([{ nama: "Sheet1", baris: [JUDUL_JUAL, ["2026-12-29 10:00:00", serial("2026-12-29"), "I-1", null, 3, null]] }]));
    assert.deepEqual([r.didaftar.length, r.hariLain], [0, 1]);
  });
});

describe("[rev 3.56] a sold name that Laporan Stok Aktual also gives to a product the item does not have", () => {
  const stok = (...rows) => bacaStokToqoo(buku([{ nama: "Sheet1", baris: [["ID/Kode SKU", "Nama SKU", "Satuan"], ...rows] }]));
  const f = () => jual(["16:00", "I-1", "UJI-A", 3], ["16:00", "I-2", "UJI-B", 2]);
  it("two products named UJI-A, one of them unknown: the 3 are listed with that ID, not taken out; UJI-B is", () => {
    const r = jalanBerkas(f(), stok(["TQ-A", "UJI-A", "buah"], ["TQ-Lain", "uji-a", "buah"], [" tq-b ", "UJI-B", "buah"]));
    assert.deepEqual(keluar(r), { "UJI-B": 2 }, "taken out although it may be the other product");
    assert.deepEqual(r.didaftar.map((d) => [d.baris, d.sebab]), [[2, "Laporan Stok Aktual memuat nama ini dengan ID/Kode SKU yang bukan milik UJI-A (TQ-Lain): mungkin produk lain yang namanya sama"]]);
  });
  it("without the ID column, or with a blank ID, the names decide as before", () => {
    const tanpaKolom = bacaStokToqoo(buku([{ nama: "Sheet1", baris: [["Nama SKU", "Satuan"], ["UJI-A", "buah"]] }]));
    for (const s of [tanpaKolom, stok([null, "UJI-A", "buah"])]) assert.deepEqual(keluar(jalanBerkas(f(), s)), { "UJI-A": 3, "UJI-B": 2 });
    assert.deepEqual([...tanpaKolom], [["uji-a", new Set(["buah"])]]); // still name -> Satuan for the replay tool
  });
});
