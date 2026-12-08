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
