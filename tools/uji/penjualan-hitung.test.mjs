// tools/lib/penjualan-hitung.mjs hitungPenjualan on its own (spec 4.9 "Count-day sales", decision 254): which WIB days
// are count days, and which count days have no line in Laporan Penjualan. Invented items and names; times are WIB.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hitungPenjualan } from "../lib/penjualan-hitung.mjs";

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
