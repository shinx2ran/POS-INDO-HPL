// Count-day sales (spec 4.9 "Count-day sales", decisions 137, 153, 154): reads Toqoo's Laporan Penjualan of
// the count day (`--penjualan`) and Laporan Stok Aktual (`--stok-toqoo`, its Nama SKU and Satuan only), and
// works out, per counted item, the base units sold after the item's reference time (waktu_acuan), so the
// opening load can take them out. Every line that is not subtracted for a reason the owner must check is
// listed with its Excel row (`Penjualan!57`); a line that cannot be read stops the run.
//
// Numbers: quantities are BigInt thousandths (tools/lib/angka.mjs); instants are BigInt microseconds since the
// epoch, so the database's waktu_acuan (microseconds) is compared exactly. Toqoo's times are WIB wall clock.
import path from "node:path";
import { isoDariUtc, parseQty, tambahHari, tampilQty } from "./angka.mjs";
import { bukaBuku } from "./xlsx.mjs";

/** The labels of the two files in the report (`Penjualan!57`), whatever Toqoo names its sheet. */
export const LABEL_PENJUALAN = "Penjualan";
export const LABEL_STOK_TOQOO = "Stok Toqoo";

/** Toqoo's short unit forms (decision 153), applied after the unit as written fails to match. */
export const PETA_SATUAN = { kpg: "keping", btg: "batang", ktk: "kotak", perktk: "kotak", lbr: "lembar", rol: "roll", klg: "kaleng", klng: "kaleng", mtr: "meter", m: "meter" };

/** Nama SKU normalised (decision 137): lower case, trimmed, inner runs of white space made one space. */
export const normNama = (s) => String(s ?? "").replace(/\s+/g, " ").trim().toLowerCase();
const teks = (sel) => (sel === null || sel === undefined ? "" : String(sel).trim());
const kosong = (sel) => sel === null || sel === undefined || (typeof sel === "string" && sel.trim() === "");

const WIB_MS = 7 * 3_600_000;
const pad = (n) => String(n).padStart(2, "0");

/**
 * A Toqoo date or date-time cell. A number is an Excel serial (its fraction the time of day, to the second; a whole
 * number is a date without a time); text
 * is YYYY-MM-DD or DD/MM/YYYY (also with "-"), optionally followed by HH:MM or HH:MM:SS. [Builder decision] The
 * export's own format was not seen by the builder (private data); anything else is refused, not guessed.
 * @returns {{ ok: true, hari: string, us: bigint | null, tampil: string } | { ok: false }} `us` the WIB instant in
 *   microseconds (null when the cell holds a date only), `hari` the WIB date
 */
export function waktuToqoo(sel, date1904 = false) {
  let y, mo, d, h = null, mi = 0, s = 0;
  if (typeof sel === "number") {
    if (!Number.isFinite(sel) || sel < 1) return { ok: false };
    const detik = Math.round(sel * 86_400);
    const asal = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
    const t = new Date(asal + detik * 1000);
    [y, mo, d, h, mi, s] = [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate(), t.getUTCHours(), t.getUTCMinutes(), t.getUTCSeconds()];
    if (Number.isInteger(sel)) h = null; // a whole serial is a date without a time, not midnight
  } else if (typeof sel === "string") {
    const m = /^(?:(\d{4})-(\d{1,2})-(\d{1,2})|(\d{1,2})[/-](\d{1,2})[/-](\d{4}))(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(sel.trim());
    if (!m) return { ok: false };
    if (m[1]) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    else [y, mo, d] = [Number(m[6]), Number(m[5]), Number(m[4])];
    if (m[7] !== undefined) [h, mi, s] = [Number(m[7]), Number(m[8]), Number(m[9] ?? 0)];
    if (h !== null && (h > 23 || mi > 59 || s > 59)) return { ok: false };
  } else return { ok: false };
  const dinding = Date.UTC(y, mo - 1, d, h ?? 0, mi, s);
  const hari = isoDariUtc(new Date(dinding));
  if (hari !== `${String(y).padStart(4, "0")}-${pad(mo)}-${pad(d)}` || hari < "2000-01-01" || hari > "2100-12-31") return { ok: false };
  return {
    ok: true, hari, us: h === null ? null : BigInt(dinding - WIB_MS) * 1000n,
    tampil: h === null ? hari : `${hari} ${pad(h)}:${pad(mi)}:${pad(s)}`,
  };
}

/** The first row (of the first 30) holding every heading in `wajib`; the columns by normalised heading. */
function cariJudul(rows, wajib) {
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const judul = (rows[i] ?? []).map(normNama);
    if (wajib.every((w) => judul.includes(w))) return { i, kol: (nama) => judul.indexOf(nama) };
  }
  return null;
}

/** The first visible sheet that carries the headings; else a thrown reason naming the file and the headings. */
function bukaLaporan(berkas, wajib, jenisLaporan) {
  const buku = bukaBuku(berkas);
  const sembunyi = new Set(buku.lembarTersembunyi());
  for (const nama of buku.namaLembar().filter((n) => !sembunyi.has(n))) {
    const rows = buku.bacaLembar(nama);
    const j = cariJudul(rows, wajib);
    if (j) return { buku, rows, j };
  }
  throw new Error(`${path.basename(berkas)}: bukan ${jenisLaporan} Toqoo: tidak ada baris judul dengan kolom ${wajib.map((w) => `"${w}"`).join(", ")} (huruf besar/kecil tidak dibedakan). Apakah ini berkas yang benar?`);
}

/**
 * Reads Laporan Penjualan: the lines with a Nama SKU. A line whose Tgl Transaksi or Tgl Input cannot be read stops
 * the run (a problem), since its day or time decides whether it is taken out.
 * @param {string} berkas
 */
export function bacaPenjualan(berkas) {
  const { buku, rows, j } = bukaLaporan(berkas, ["tgl input", "tgl transaksi", "no invoice", "nama sku", "qty", "kode retur/inv"], "Laporan Penjualan");
  const k = { input: j.kol("tgl input"), trx: j.kol("tgl transaksi"), inv: j.kol("no invoice"), nama: j.kol("nama sku"), qty: j.kol("qty"), retur: j.kol("kode retur/inv") };
  const baris = [];
  const masalah = [];
  for (let i = j.i + 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    if (kosong(r[k.nama])) continue; // blank rows and a total row carry no product
    const lok = { lembar: LABEL_PENJUALAN, baris: i + 1 };
    const trx = waktuToqoo(r[k.trx], buku.date1904);
    const input = waktuToqoo(r[k.input], buku.date1904);
    if (!trx.ok) {
      masalah.push({ kode: "tgl_transaksi_tidak_terbaca", ...lok, skip: false, pesan: `Tgl Transaksi "${teks(r[k.trx])}" tidak terbaca sebagai tanggal` });
      continue;
    }
    if (!input.ok || input.us === null) {
      masalah.push({ kode: "tgl_input_tidak_terbaca", ...lok, skip: false, pesan: `Tgl Input "${teks(r[k.input])}" tidak terbaca sebagai tanggal dan jam` });
      continue;
    }
    baris.push({ ...lok, trx, input, invoice: teks(r[k.inv]), nama: teks(r[k.nama]), kunci: normNama(r[k.nama]), qtyMentah: r[k.qty] ?? null, retur: teks(r[k.retur]) });
  }
  // Kode Retur/Inv is a nota column: one filled cell marks every line of that No Invoice
  const notaRetur = new Map();
  for (const b of baris) if (b.retur && b.invoice) notaRetur.set(b.invoice, b.retur);
  for (const b of baris) if (!b.retur && b.invoice && notaRetur.has(b.invoice)) b.retur = notaRetur.get(b.invoice);
  return { baris, masalah };
}

/**
 * Reads Laporan Stok Aktual for each product's Satuan, by normalised Nama SKU (ID/Kode SKU is not needed here).
 * @param {string} berkas
 * @returns {Map<string, Set<string>>} normalised Nama SKU -> the Satuan values written for it (trimmed, lower case)
 */
export function bacaStokToqoo(berkas) {
  const { rows, j } = bukaLaporan(berkas, ["nama sku", "satuan"], "Laporan Stok Aktual");
  const kNama = j.kol("nama sku");
  const kSatuan = j.kol("satuan");
  const peta = new Map();
  for (let i = j.i + 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    if (kosong(r[kNama])) continue;
    const n = normNama(r[kNama]);
    if (!peta.has(n)) peta.set(n, new Set());
    if (!kosong(r[kSatuan])) peta.get(n).add(normNama(r[kSatuan]));
  }
  return peta;
}

/** The WIB date of an instant in microseconds. */
const hariWib = (us) => isoDariUtc(new Date(Number(us / 1000n) + WIB_MS));
/** The clock's precision of a count time (decision 254): a link's typed time to the second, a paper Jam to the minute. */
const PRESISI = { detik: 1_000_000n, menit: 60_000_000n };
/** [rev 3.56] How many days before this load's first count day an earlier load may have been counted (as a Tanggal may differ). */
const HARI_SUSULAN = 14;

/**
 * The count-day subtraction (4.9, decisions 137, 153, 154, 253, 254).
 * [rev 3.11] (decision 254) The count days are every WIB day from the earliest count time of any item to the latest,
 * inclusive, and a count day that neither date of any line names is returned in `hariTanpaBaris` (the caller warns).
 * [rev 3.56] A line is ignored only when both its Tgl Transaksi and its Tgl Input fall before the first count day; a line
 * after the last one is judged like a count-day line (the shop may still sell in Toqoo between the count and the load), and
 * those whose Tgl Transaksi is after it are returned in `setelahHariTerakhir`.
 * [rev 3.56] (decision 154 amended) A line typed on another day than its Tgl Transaksi is listed, unless both dates are after
 * the item's latest count day: then it is certainly after the count and is judged like any other line.
 * Otherwise, per item, instants alone decide: in the same second (link) or minute (paper Jam) as the earliest or the
 * latest time: listed ("sama detik/menit dengan jam hitung"); before the earliest: before; between the earliest and the
 * latest: listed ("antara dua jam hitung"); after the latest: taken out.
 * [rev 3.56] Two stores: a name that also belongs to an item of the other store (`namaLain`) that is not the twin is listed as
 * matching more than one item. In a twin pair (`kembaran`) the sale is taken out at the old stock only: for the other side a sale
 * not typed before its count is listed with the old stock's kode, never taken out.
 * [rev 3.56] A late sheet of an item already loaded (`sudahDimuat`): its sales typed before this count, from HARI_SUSULAN days
 * before the first count day on, are listed as between two count times, as one combined file would list them.
 * @param {{
 *   hitung: Map<string, { kode: string, acuan: { us: bigint, hari: string, tampil: string, awalUs?: bigint, awalTampil?: string,
 *     presisi?: "detik" | "menit" } }>,  // counted items by barang id
 *   namaToqoo: { barang_id: string, kode: string, nama_toqoo: string }[],                        // the store's items' Toqoo names
 *   satuan: Map<string, Map<string, bigint>>,                                                     // barang id -> unit -> isi (thousandths)
 *   kodeBarang: Map<string, string>,                                                              // barang id -> kode
 *   namaLain?: { barang_id: string, kode: string, toko: string, nama_toqoo: string }[],           // the other store's items' Toqoo names
 *   kembaran?: Map<string, { id: string, kode: string, toko: string, stokLama: boolean }>,        // barang id -> its twin; stokLama: the twin is the old stock
 *   sudahDimuat?: Set<string>,                                                                    // barang ids with an opening layer (a late sheet)
 *   penjualan: ReturnType<typeof bacaPenjualan>, stokToqoo: Map<string, Set<string>>,
 * }} o
 */
export function hitungPenjualan(o) {
  // [rev 3.11] (decision 254) the count days: every WIB day from the earliest count time of any item to the latest,
  // inclusive (a middle day with no count of its own still has sales after some items were counted)
  const acuan = [...o.hitung.values()].map((h) => h.acuan);
  const hariHitung = new Set();
  let pertama = null;
  let terakhir = null;
  if (acuan.length > 0) {
    pertama = hariWib(acuan.reduce((m, a) => ((a.awalUs ?? a.us) < m ? (a.awalUs ?? a.us) : m), acuan[0].awalUs ?? acuan[0].us));
    terakhir = hariWib(acuan.reduce((m, a) => (a.us > m ? a.us : m), acuan[0].us));
    for (let d = pertama; d <= terakhir; d = tambahHari(d, 1)) hariHitung.add(d);
  }
  const keBarang = new Map();
  for (const t of o.namaToqoo) {
    const n = normNama(t.nama_toqoo);
    if (!keBarang.has(n)) keBarang.set(n, new Set());
    keBarang.get(n).add(t.barang_id);
  }
  /** @type {Map<string, Map<string, { kode: string, toko: string }>>} */
  const keLain = new Map();
  for (const t of o.namaLain ?? []) {
    const n = normNama(t.nama_toqoo);
    if (!keLain.has(n)) keLain.set(n, new Map());
    keLain.get(n).set(t.barang_id, t);
  }
  const awalSusulan = pertama === null ? null : tambahHari(pertama, -HARI_SUSULAN);
  /** @type {Map<string, { milli: bigint, baris: { lembar: string, baris: number, milli: bigint }[] }>} */
  const dikurangi = new Map();
  /** @type {{ lembar: string, baris: number, nama: string, qty: string, invoice: string, sebab: string }[]} */
  const didaftar = [];
  const masalah = [...o.penjualan.masalah];
  let sebelum = 0;
  let hariLain = 0;
  /** @type {{ lembar: string, baris: number }[]} */
  const setelahHariTerakhir = [];
  const daftar = (b, sebab) => didaftar.push({ lembar: b.lembar, baris: b.baris, nama: b.nama, qty: teks(b.qtyMentah), invoice: b.invoice, sebab });
  for (const b of o.penjualan.baris) {
    const tglInput = b.input.hari;
    const cocok = [...(keBarang.get(b.kunci) ?? [])];
    // [rev 3.56] a late sheet of an item that is already in the books: counted before, at a time the books do not hold
    const susulan = cocok.length === 1 && o.hitung.has(cocok[0]) && (o.sudahDimuat?.has(cocok[0]) ?? false);
    // [rev 3.56] ignored only when both dates fall before the first count day: a later sale is off the shelf at the load too
    if (pertama === null || (b.trx.hari < pertama && tglInput < pertama && !(susulan && b.trx.hari >= awalSusulan))) {
      hariLain++;
      continue;
    }
    if (b.trx.hari > terakhir) setelahHariTerakhir.push({ lembar: b.lembar, baris: b.baris });
    if (b.retur) {
      daftar(b, `nota dengan Kode Retur/Inv "${b.retur}"`);
      continue;
    }
    if (tglInput !== b.trx.hari) {
      // [rev 3.56] (decision 154 amended) no doubt only when both dates are after the item's latest count day
      const dihitung = cocok.length === 1 ? o.hitung.get(cocok[0]) : undefined;
      const hariAkhir = dihitung && hariWib(dihitung.acuan.us);
      if (!hariAkhir || b.trx.hari <= hariAkhir || tglInput <= hariAkhir) {
        daftar(b, `diinput belakangan (Tgl Transaksi ${b.trx.hari}, Tgl Input ${b.input.tampil})`);
        continue;
      }
    }
    if (cocok.length === 0) {
      daftar(b, "Nama SKU tidak cocok dengan barang mana pun di toko ini");
      continue;
    }
    // [rev 3.56] the other store's items of that name, the item's own twin left out: one sale is never taken out in two stores
    const lain = [...(keLain.get(b.kunci) ?? new Map())].filter(([x]) => !cocok.some((id) => o.kembaran?.get(id)?.id === x));
    if (cocok.length + lain.length > 1) {
      daftar(b, `Nama SKU cocok dengan lebih dari satu barang (${[...cocok.map((id) => o.kodeBarang.get(id)).sort(), ...lain.map(([, x]) => `${x.kode} di toko ${x.toko}`).sort()].join(", ")})`);
      continue;
    }
    const id = cocok[0];
    const kode = o.kodeBarang.get(id);
    const h = o.hitung.get(id);
    const masuk = /** @type {bigint} */ (b.input.us);
    const presisi = h?.acuan.presisi ?? "detik";
    const p = PRESISI[presisi];
    const kembar = o.kembaran?.get(id);
    if (kembar?.stokLama && !(h && !susulan && masuk / p < (h.acuan.awalUs ?? h.acuan.us) / p)) {
      // [rev 3.56] old stock first: only the old stock's own load takes this sale out (typed before this item's count: below)
      daftar(b, keLain.get(b.kunci)?.has(kembar.id)
        ? `penjualan ini dikurangi di muatan toko ${kembar.toko}, dari stok lama ${kembar.kode} (kembaran ${kode}), bukan di sini. Bila stok lama itu sudah habis terjual, betulkan ${kode} dengan tangan`
        : `barang ${kode} punya stok lama ${kembar.kode} di toko ${kembar.toko} dengan nama Toqoo lain, jadi penjualan ini tidak dikurangi di toko mana pun. Stok lama dijual lebih dulu: betulkan ${kembar.kode} dengan tangan`);
      continue;
    }
    if (!h) {
      daftar(b, `barang ${kode} tidak ada di hitungan ini`);
      continue;
    }
    const awal = h.acuan.awalUs ?? h.acuan.us;
    const akhir = h.acuan.us;
    const kenaJam = [[awal, h.acuan.awalTampil ?? h.acuan.tampil], [akhir, h.acuan.tampil]].find(([t]) => masuk / p === t / p);
    if (kenaJam) {
      // inside the clock's precision of a count time: neither before nor after can be told (decision 254)
      daftar(b, `sama ${presisi} dengan jam hitung (${kenaJam[1]})`);
      continue;
    }
    if (masuk < awal && susulan) {
      // [rev 3.56] after the first count: maybe taken out by that load, maybe sold from this shelf before it was counted
      daftar(b, `antara dua jam hitung (muatan yang sudah ada, jamnya tidak tercatat, dan hitungan susulan ini ${h.acuan.awalTampil ?? h.acuan.tampil})`);
      continue;
    }
    if (masuk < awal) {
      sebelum++; // typed before the item was (first) counted: not on the shelf when counted
      continue;
    }
    if (masuk < akhir) {
      // [rev 3.11] (decision 253) counted at several times: whether this sale was counted depends on the shelf it
      // came from, which the export cannot tell
      daftar(b, `antara dua jam hitung (${h.acuan.awalTampil} dan ${h.acuan.tampil})`);
      continue;
    }
    const unit = o.satuan.get(id) ?? new Map();
    let isi;
    // [rev 3.11] (decision 153 amended) one selling unit: QTY is in that unit, converted by its isi (1 only for the base
    // unit), when Laporan Stok Aktual does not name the product; when it does, its one Satuan must be that unit
    const tertulis = o.stokToqoo.get(b.kunci);
    if (unit.size === 1 && (!tertulis || tertulis.size === 0)) isi = [...unit.values()][0];
    else {
      if (!tertulis || tertulis.size === 0) {
        daftar(b, `Nama SKU tidak ada di Laporan Stok Aktual, jadi satuannya tidak diketahui (barang ${kode} punya ${unit.size} satuan)`);
        continue;
      }
      if (tertulis.size > 1) {
        daftar(b, `Laporan Stok Aktual memberi lebih dari satu Satuan untuk nama ini (${[...tertulis].join(", ")})`);
        continue;
      }
      const s = [...tertulis][0];
      isi = unit.get(s) ?? (PETA_SATUAN[s] ? unit.get(PETA_SATUAN[s]) : undefined);
      if (isi === undefined) {
        daftar(b, `Satuan "${s}" (Laporan Stok Aktual) tidak cocok dengan satuan barang ${kode} (${[...unit.keys()].sort().join(", ")})`);
        continue;
      }
    }
    const q = parseQty(b.qtyMentah);
    if (!q.ok) {
      masalah.push({ kode: "qty_penjualan_tidak_valid", lembar: b.lembar, baris: b.baris, skip: false, pesan: `QTY "${teks(b.qtyMentah)}" untuk "${b.nama}": ${q.sebab}` });
      continue;
    }
    const kali = q.milli * isi;
    if (kali % 1000n !== 0n) {
      masalah.push({ kode: "qty_penjualan_tidak_valid", lembar: b.lembar, baris: b.baris, skip: false,
        pesan: `QTY ${tampilQty(q.milli)} x isi ${tampilQty(isi)} untuk "${b.nama}" tidak tepat dalam satuan dasar (lebih dari 3 desimal)` });
      continue;
    }
    const milli = kali / 1000n;
    const e = dikurangi.get(id) ?? { milli: 0n, baris: [] };
    e.milli += milli;
    e.baris.push({ lembar: b.lembar, baris: b.baris, milli });
    dikurangi.set(id, e);
  }
  // a count day on which no line was typed or dated: the export may not cover it (a warning, not a stop)
  const hariAda = new Set(o.penjualan.baris.flatMap((b) => [b.trx.hari, b.input.hari]));
  const hariTanpaBaris = [...hariHitung].filter((d) => !hariAda.has(d)).sort();
  return { dikurangi, didaftar, masalah, sebelum, hariLain, setelahHariTerakhir, hariHitung: [...hariHitung].sort(), hariTanpaBaris };
}
