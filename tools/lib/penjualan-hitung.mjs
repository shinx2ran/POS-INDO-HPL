// Count-day sales (spec 4.9 "Count-day sales", decisions 137, 153, 154): reads Toqoo's Laporan Penjualan of
// the count day (`--penjualan`) and Laporan Stok Aktual (`--stok-toqoo`, its Nama SKU, Satuan and ID/Kode SKU only), and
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

/** [rev 3.56] What Toqoo's Kode Retur/Inv holds for "no return" (normalised): the same list as KATA_KOSONG in tools/lib/putar-ulang.mjs. */
const RETUR_KOSONG = new Set(["", "-", "0", "n", "no", "false", "tidak", "tidak ada"]);
/** [rev 3.56] This many notas from the first count day on with rows that are in the file more than once are a pasted file: the load stops. */
const NOTA_BERULANG_MAKS = 3;
/** [rev 3.56] The advice for a report that is not one whole export on one sheet. */
const eksporLagi = (jenisLaporan) => `Ekspor lagi ${jenisLaporan} ${jenisLaporan === "Laporan Penjualan" ? "untuk seluruh periodenya " : ""}dari Toqoo sebagai SATU berkas dengan satu lembar; jangan menempelkan beberapa ekspor menjadi satu`;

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

/** The first visible sheet that carries the headings; else a thrown reason naming the file and the headings.
 *  [rev 3.56] Any other sheet with a filled cell, visible or hidden, stops the run too: it would not be read. */
function bukaLaporan(berkas, wajib, jenisLaporan) {
  const buku = bukaBuku(berkas);
  const sembunyi = new Set(buku.lembarTersembunyi());
  for (const nama of buku.namaLembar().filter((n) => !sembunyi.has(n))) {
    const rows = buku.bacaLembar(nama);
    const j = cariJudul(rows, wajib);
    if (!j) continue;
    const lain = buku.namaLembar().filter((n) => n !== nama && buku.bacaLembar(n).some((r) => (r ?? []).some((sel) => !kosong(sel)))).length;
    if (lain > 0) {
      throw new Error(`${jenisLaporan}: berkasnya punya lembar lain yang berisi (${lain} lembar, terlihat atau tersembunyi), dan isinya tidak dibaca. ${eksporLagi(jenisLaporan)}. Tidak ada yang dimuat`);
    }
    return { buku, rows, j };
  }
  throw new Error(`${path.basename(berkas)}: bukan ${jenisLaporan} Toqoo: tidak ada baris judul dengan kolom ${wajib.map((w) => `"${w}"`).join(", ")} (huruf besar/kecil tidak dibedakan). Apakah ini berkas yang benar?`);
}

/**
 * [rev 3.56] (n1L-1) The money of one line, where the export has these columns (the per-line ones of KOLOM_UANG in
 * tools/lib/putar-ulang.mjs). Two lines with the same nota, dates, product and quantity are one line twice unless one of
 * these differs: one item at two prices is two lines, a pasted copy is not, whatever its other columns hold.
 * (n2L-1, n3L-1) Only two amounts that are both there and both read are evidence of two prices: a column counts for such
 * lines only when each of them has a filled cell in it that can be read. A copy pasted without some or all of its amounts, or
 * with an amount in a form that is not read ("Rp 10.000,-"), is the same line as often as it stands there.
 */
const KOLOM_UANG_BARIS = ["harga jual", "gross price", "total diskon/sku"];
/**
 * A filled money cell by its value, in whole rupiah: 10000, "10000", "10.000", "Rp 10.000" and 10000.4 are the same amount,
 * and "-" is 0 (a copy pasted as shown writes amounts so). Null for a text that is no amount: it says nothing.
 */
function nilaiUang(sel) {
  if (typeof sel === "number") return Number.isFinite(sel) ? String(Math.round(sel)) : null;
  const t = teks(sel).replace(/^rp\.?/i, "").replace(/\s+/g, "");
  if (t === "-") return "0";
  let angka;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) angka = t.replace(/\./g, "").replace(",", "."); // 10.000 or 10.000,50
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) angka = t.replace(/,/g, ""); // 10,000 or 10,000.50
  else if (/^-?\d+([.,]\d+)?$/.test(t)) angka = t.replace(",", "."); // 10000, 10000,5 or 10000.5
  else return null;
  return String(Math.round(Number(angka)));
}

/** [rev 3.56] A total row's own label, which is no invoice number and no date (as LABEL_TOTAL in tools/lib/putar-ulang.mjs). */
const LABEL_TOTAL = /^((sub|grand)[ -]?)?(total|jumlah)\b/i;
const bagiBersama = (a, b) => (b === 0 ? a : bagiBersama(b, a % b));

/**
 * Reads Laporan Penjualan: the lines with a Nama SKU. A line whose Tgl Transaksi or Tgl Input cannot be read stops
 * the run (a problem), since its day or time decides whether it is taken out.
 * [rev 3.56] The replay tool uses `baris` and `masalah` too, so what was added stands beside them: `tanpaNama`, the rows with a
 * QTY and a No Invoice or a date but no Nama SKU (`trx` or `input` null when it cannot be read), and `notaBerulang`, the
 * No Invoice whose every line is in the file a multiple of k >= 2 times -> that k (a pasted nota, or really sold so), and
 * `barisBerulang`, the Excel row of every line that is in the file more than once (every cell read of it and its money,
 * KOLOM_UANG_BARIS by value; a blank No Invoice too) -> how many times. A column that is neither says nothing: a copy of a
 * line stays a copy when its Faktur Pajak was filled in later or its amounts were pasted as text, in a form that is read or not.
 * A row above the headings with a date and a Nama SKU or a QTY is a sale that is not read: a problem.
 * @param {string} berkas
 */
export function bacaPenjualan(berkas) {
  const { buku, rows, j } = bukaLaporan(berkas, ["tgl input", "tgl transaksi", "no invoice", "nama sku", "qty", "kode retur/inv"], "Laporan Penjualan");
  const k = { input: j.kol("tgl input"), trx: j.kol("tgl transaksi"), inv: j.kol("no invoice"), nama: j.kol("nama sku"), qty: j.kol("qty"), retur: j.kol("kode retur/inv") };
  const baris = [];
  const masalah = [];
  const tanpaNama = [];
  const kUang = KOLOM_UANG_BARIS.map((n) => j.kol(n)).filter((c) => c >= 0);
  /** @type {Map<string, Map<string, number>>} No Invoice -> a line, every cell read of it and its money -> how many times */
  const garisNota = new Map();
  /** @type {Map<string, number[]>} a No Invoice (or none) and such a line -> its Excel rows */
  const garisSama = new Map();
  /** @type {{ n: number, invoice: string, dasar: string, uang: (string | null)[] }[]} every sale row: what is read of it, and its money per column (null: empty or not read) */
  const garisBaris = [];
  for (let i = 0; i < j.i; i++) {
    const r = rows[i] ?? [];
    if (![r[k.trx], r[k.input]].some((sel) => waktuToqoo(sel, buku.date1904).ok) || (kosong(r[k.nama]) && kosong(r[k.qty]))) continue;
    masalah.push({ kode: "baris_di_atas_judul", lembar: LABEL_PENJUALAN, baris: i + 1, skip: false,
      pesan: `baris penjualan ini ada di atas baris judul, jadi tidak dibaca (mungkin lembarnya diurutkan bersama judulnya, atau baris baru ditempel di atasnya). ${eksporLagi("Laporan Penjualan")}` });
  }
  for (let i = j.i + 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    const tanpa = kosong(r[k.nama]);
    // blank rows and a total row carry no product and are no sale
    if (tanpa && (kosong(r[k.qty]) || [r[k.inv], r[k.trx], r[k.input]].every((sel) => kosong(sel) || LABEL_TOTAL.test(teks(sel))))) continue;
    const lok = { lembar: LABEL_PENJUALAN, baris: i + 1 };
    const trx = waktuToqoo(r[k.trx], buku.date1904);
    const input = waktuToqoo(r[k.input], buku.date1904);
    const invoice = teks(r[k.inv]);
    // [rev 3.56] (n1L-1) what is read, and the line's money by value: one item on two lines at two prices is no repeat, and a
    // pasted copy is one whatever its other columns hold
    garisBaris.push({ n: i + 1, invoice, uang: kUang.map((c) => (kosong(r[c]) ? null : nilaiUang(r[c]))),
      dasar: JSON.stringify([trx.ok ? trx.tampil : teks(r[k.trx]), input.ok ? input.tampil : teks(r[k.input]), normNama(r[k.nama]), teks(r[k.qty]), teks(r[k.retur])]) });
    if (tanpa) {
      tanpaNama.push({ ...lok, trx: trx.ok ? trx : null, input: input.ok ? input : null, invoice, nama: "", qtyMentah: r[k.qty], retur: teks(r[k.retur]) });
      continue;
    }
    if (!trx.ok) {
      masalah.push({ kode: "tgl_transaksi_tidak_terbaca", ...lok, skip: false, pesan: `Tgl Transaksi "${teks(r[k.trx])}" tidak terbaca sebagai tanggal` });
      continue;
    }
    if (!input.ok || input.us === null) {
      masalah.push({ kode: "tgl_input_tidak_terbaca", ...lok, skip: false, pesan: `Tgl Input "${teks(r[k.input])}" tidak terbaca sebagai tanggal dan jam` });
      continue;
    }
    baris.push({ ...lok, trx, input, invoice, nama: teks(r[k.nama]), kunci: normNama(r[k.nama]), qtyMentah: r[k.qty] ?? null, retur: teks(r[k.retur]) });
  }
  // [rev 3.56] (n2L-1, n3L-1) lines that are the same in what is read: a money column tells them apart only when every one of
  // them has a filled cell in it that is read. A copy pasted without some of its amounts, or with amounts in a form that is
  // not read, is a copy still; and a column of text does not hide two prices that are read
  /** @type {Map<string, Set<number>>} a No Invoice (or none) and what is read of a line -> the money columns that say nothing for it */
  const diam = new Map();
  for (const g of garisBaris) {
    const kunciDasar = JSON.stringify([g.invoice, g.dasar]);
    const d = diam.get(kunciDasar) ?? new Set();
    g.uang.forEach((u, x) => u === null && d.add(x));
    diam.set(kunciDasar, d);
  }
  for (const g of garisBaris) {
    const d = diam.get(JSON.stringify([g.invoice, g.dasar])) ?? new Set();
    const garis = JSON.stringify([g.dasar, ...g.uang.map((u, x) => (d.has(x) ? null : u))]);
    const kunciGaris = JSON.stringify([g.invoice, garis]);
    garisSama.set(kunciGaris, [...(garisSama.get(kunciGaris) ?? []), g.n]);
    if (g.invoice) {
      const per = garisNota.get(g.invoice) ?? new Map();
      garisNota.set(g.invoice, per.set(garis, (per.get(garis) ?? 0) + 1));
    }
  }
  // Kode Retur/Inv is a nota column: one filled cell marks every line of that No Invoice
  const notaRetur = new Map();
  for (const b of baris) if (b.retur && b.invoice) notaRetur.set(b.invoice, b.retur);
  for (const b of baris) if (!b.retur && b.invoice && notaRetur.has(b.invoice)) b.retur = notaRetur.get(b.invoice);
  const notaBerulang = new Map([...garisNota].map(([inv, per]) => /** @type {const} */ ([inv, [...per.values()].reduce(bagiBersama)])).filter(([, kali]) => kali >= 2));
  const barisBerulang = new Map([...garisSama.values()].filter((x) => x.length > 1).flatMap((x) => x.map((n) => /** @type {const} */ ([n, x.length]))));
  return { baris, masalah, tanpaNama, notaBerulang, barisBerulang };
}

/**
 * Reads Laporan Stok Aktual for each product's Satuan, by normalised Nama SKU. [rev 3.56] `idSku` of the map: the ID/Kode SKU
 * values of each name (trimmed and lower case, as barang_toqoo.kode_kunci -> as written); empty when that column is missing.
 * @param {string} berkas
 * @returns {Map<string, Set<string>> & { idSku: Map<string, Map<string, string>> }} normalised Nama SKU -> the Satuan values written for it (trimmed, lower case)
 */
export function bacaStokToqoo(berkas) {
  const { rows, j } = bukaLaporan(berkas, ["nama sku", "satuan"], "Laporan Stok Aktual");
  const kNama = j.kol("nama sku");
  const kSatuan = j.kol("satuan");
  const kId = j.kol("id/kode sku");
  const peta = new Map();
  const idSku = new Map();
  for (let i = j.i + 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    if (kosong(r[kNama])) continue;
    const n = normNama(r[kNama]);
    if (!peta.has(n)) peta.set(n, new Set());
    if (!kosong(r[kSatuan])) peta.get(n).add(normNama(r[kSatuan]));
    if (kId >= 0 && !kosong(r[kId])) idSku.set(n, (idSku.get(n) ?? new Map()).set(teks(r[kId]).toLowerCase(), teks(r[kId])));
  }
  return Object.assign(peta, { idSku });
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
 * matching more than one item. In a twin pair (`kembaran`) the sale is taken out at the old stock only, and there only when it was
 * typed after the old stock's count: for the other side every sale is listed with that condition, never taken out; the old
 * stock's own load returns the pair's sales typed before its count in `kembarSebelum`. An item that goes by its twin's name
 * (`pinjam`) takes QTY in its one unit only when the twin has that same one unit.
 * [rev 3.56] A late sheet of an item already loaded (`sudahDimuat`): its sales typed before this count, from HARI_SUSULAN days
 * before the first count day on, are listed as between two count times, as one combined file would list them. An item without
 * an opening layer may have been sold out in the earlier load: with `tambahan` its count-day sales typed before this count are listed too.
 * [rev 3.56] A nota in `notaBerulang` counts as one only when a row of it has a date on or after the first count day (or one that
 * cannot be read): what is in Toqoo twice from the weeks before has nothing to do with the stock that is loaded.
 * [rev 3.56] In the load of a counted item whose twin is old stock, the pair's sales of the HARI_SUSULAN days before the first
 * count day are listed too: the old stock may have been counted in between, and its load then took them out.
 * [rev 3.56] `penjualanTerakhir`: the last Tgl Input in the export; `hitunganSesudahEkspor`: the last count time when the export ends
 * before it, else null: a sale after the export was made is not in it.
 * [rev 3.56] Listed, never taken out: every row of such a nota, a row that is in the file twice though its nota is not
 * (`barisBerulang`, from the first count day on; rows without a No Invoice are one nota per Tgl Input; NOTA_BERULANG_MAKS notas
 * of the two kinds together stop the load), a row of `tanpaNama`, and a name that Laporan Stok Aktual gives an ID/Kode SKU that
 * is not the item's own or its twin's (`kodeToqoo`).
 * @param {{
 *   hitung: Map<string, { kode: string, acuan: { us: bigint, hari: string, tampil: string, awalUs?: bigint, awalTampil?: string,
 *     presisi?: "detik" | "menit" } }>,  // counted items by barang id
 *   namaToqoo: { barang_id: string, kode: string, nama_toqoo: string }[],                        // the store's items' Toqoo names
 *   satuan: Map<string, Map<string, bigint>>,                                                     // barang id -> unit -> isi (thousandths)
 *   kodeBarang: Map<string, string>,                                                              // barang id -> kode
 *   namaLain?: { barang_id: string, kode: string, toko: string, nama_toqoo: string }[],           // the other store's items' Toqoo names
 *   kembaran?: Map<string, { id: string, kode: string, toko: string, stokLama: boolean }>,        // barang id -> its twin; stokLama: the twin is the old stock
 *   sudahDimuat?: Set<string>,                                                                    // barang ids with an opening layer (a late sheet)
 *   tambahan?: boolean,                                                                           // a load on top of one that had rows
 *   kodeToqoo?: Map<string, Set<string>>,                                                         // barang id (both stores) -> its Toqoo IDs (kode_kunci)
 *   pinjam?: Map<string, unknown>,                                                                // the barang ids that go by their twin's names
 *   penjualan: Pick<ReturnType<typeof bacaPenjualan>, "baris" | "masalah"> & Partial<ReturnType<typeof bacaPenjualan>>,
 *   stokToqoo: Map<string, Set<string>> & { idSku?: Map<string, Map<string, string>> },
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
  const tanpaNama = o.penjualan.tanpaNama ?? [];
  // [rev 3.56] both dates of the row fall before the first count day; without a count time every row does
  const sebelumHariPertama = (b) => pertama === null || [b.trx?.hari, b.input?.hari].every((d) => d !== undefined && d < pertama);
  const barisHitung = [...o.penjualan.baris, ...tanpaNama].filter((b) => !sebelumHariPertama(b));
  const notaHitung = new Set(barisHitung.map((b) => b.invoice));
  const berulang = new Map([...(o.penjualan.notaBerulang ?? [])].filter(([inv]) => notaHitung.has(inv)));
  // [rev 3.56] and those of which only a part is there twice (a pasted overlap that ends inside a nota)
  const barisBerulang = o.penjualan.barisBerulang ?? new Map();
  const sebagian = new Set(barisHitung.filter((b) => barisBerulang.has(b.baris) && !berulang.has(b.invoice)).map((b) => JSON.stringify([b.invoice, b.invoice ? "" : b.input?.tampil])));
  if (berulang.size + sebagian.size >= NOTA_BERULANG_MAKS) {
    masalah.push({ kode: "nota_berulang", lembar: LABEL_PENJUALAN, baris: null, skip: false,
      pesan: `ada ${berulang.size + sebagian.size} nota yang semua ${sebagian.size > 0 ? "atau sebagian " : ""}barisnya muncul dua kali atau lebih: kelihatannya beberapa ekspor tertempel menjadi satu. ${eksporLagi("Laporan Penjualan")}` });
  }
  // [rev 3.56] a nota is returned when any of its lines holds a code; "-" and the like are none
  const berkode = (b) => !RETUR_KOSONG.has(normNama(b.retur));
  const notaRetur = new Map([...o.penjualan.baris, ...tanpaNama].filter((b) => b.invoice && berkode(b)).map((b) => /** @type {const} */ ([b.invoice, b.retur])));
  /** @type {{ lembar: string, baris: number, kode: string, kembar: { kode: string, toko: string } }[]} */
  const kembarSebelum = [];
  const isiSatuan = (unit) => [...unit].map(([s, isi]) => `${s} isi ${tampilQty(isi)}`).sort().join(", ") || "tidak ada";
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
    // [rev 3.56] the CV side of a pair: the old stock may have been counted on an earlier day than this load's first
    const stokLamaDulu = cocok.length === 1 && o.hitung.has(cocok[0]) && (o.kembaran?.get(cocok[0])?.stokLama ?? false);
    // [rev 3.56] ignored only when both dates fall before the first count day: a later sale is off the shelf at the load too
    if (sebelumHariPertama(b) && !((susulan || stokLamaDulu) && awalSusulan !== null && b.trx.hari >= awalSusulan)) {
      hariLain++;
      continue;
    }
    if (b.trx.hari > terakhir) setelahHariTerakhir.push({ lembar: b.lembar, baris: b.baris });
    const retur = berkode(b) ? b.retur : notaRetur.get(b.invoice);
    if (retur) {
      daftar(b, `nota dengan Kode Retur/Inv "${retur}"`);
      continue;
    }
    if (berulang.has(b.invoice)) {
      daftar(b, `semua baris nota ini ada ${berulang.get(b.invoice)} kali di Laporan Penjualan: mungkin tertempel dua kali, mungkin memang begitu di Toqoo. Tidak dikurangi; cocokkan dengan nota aslinya di Toqoo`);
      continue;
    }
    if (barisBerulang.has(b.baris) && !sebelumHariPertama(b)) {
      daftar(b, `baris ini ada ${barisBerulang.get(b.baris)} kali di Laporan Penjualan, sama persis: mungkin tertempel dua kali, mungkin memang begitu di Toqoo. Tidak dikurangi; cocokkan dengan nota aslinya di Toqoo`);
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
    // [rev 3.56] one name on two Toqoo products, one of them not linked to this item: which of the two was sold is not known
    const idAsing = o.kodeToqoo ? [...(o.stokToqoo.idSku?.get(b.kunci) ?? [])].filter(([x]) => ![id, kembar?.id].some((y) => o.kodeToqoo?.get(y ?? "")?.has(x))) : [];
    if (idAsing.length > 0) {
      daftar(b, `Laporan Stok Aktual memuat nama ini dengan ID/Kode SKU yang bukan milik ${kode} (${idAsing.map(([, x]) => x).join(", ")}): mungkin produk lain yang namanya sama`);
      continue;
    }
    const sebelumHitung = h !== undefined && masuk / p < (h.acuan.awalUs ?? h.acuan.us) / p;
    if (kembar?.stokLama && !(sebelumHitung && susulan)) {
      // [rev 3.56] old stock first: only the old stock's own load takes this sale out, and only when that item was counted
      // before it. This load does not know that count's time, so it never says that the sale was taken out
      const lama = `stok lama ${kembar.kode} di toko ${kembar.toko}`;
      const samaNama = keLain.get(b.kunci)?.has(kembar.id) ?? false;
      if (sebelumHitung) {
        const sebelumnya = `diketik sebelum ${kode} dihitung (${h.acuan.awalTampil ?? h.acuan.tampil}), jadi tidak dikurangi di sini`;
        daftar(b, samaNama
          ? `${sebelumnya}. ${kode} punya ${lama}, dan muatan toko itu mengurangi penjualan ini bila ${kembar.kode} dihitung di sana sebelum penjualan ini. Itu benar hanya bila barangnya diambil dari rak stok lama; bila diambil dari rak ${kode}, penjualan ini terpotong dua kali: betulkan ${kembar.kode} dengan tangan`
          : `${sebelumnya}. ${kode} punya ${lama} dengan nama Toqoo lain, jadi penjualan ini tidak dikurangi di toko mana pun. Itu benar hanya bila barangnya diambil dari rak ${kode}; bila diambil dari rak stok lama yang sudah dihitung, betulkan ${kembar.kode} dengan tangan`);
      } else {
        daftar(b, samaNama
          ? `tidak dikurangi di sini: ${kode} punya ${lama}, dan penjualan ini dikurangi di muatan toko itu hanya bila ${kembar.kode} dihitung di sana sebelum penjualan ini. Bila ${kembar.kode} dihitung sesudahnya atau tidak dihitung, tidak ada muatan yang menguranginya: betulkan hitungannya dengan tangan. Bila ${kembar.kode} sudah habis terjual, betulkan ${kode} dengan tangan`
          : `barang ${kode} punya ${lama} dengan nama Toqoo lain, jadi penjualan ini tidak dikurangi di toko mana pun. Stok lama dijual lebih dulu: betulkan ${kembar.kode} dengan tangan`);
      }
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
    // [rev 3.56] the old stock's load: the other side of the pair may have been counted before this sale, on its own shelf
    if (masuk < awal && kembar && !kembar.stokLama) kembarSebelum.push({ lembar: b.lembar, baris: b.baris, kode: /** @type {string} */ (kode), kembar: { kode: kembar.kode, toko: kembar.toko } });
    if (masuk < awal && susulan) {
      // [rev 3.56] after the first count: maybe taken out by that load, maybe sold from this shelf before it was counted
      daftar(b, `antara dua jam hitung (muatan yang sudah ada, jamnya tidak tercatat, dan hitungan susulan ini ${h.acuan.awalTampil ?? h.acuan.tampil})`);
      continue;
    }
    if (masuk < awal && o.tambahan) {
      // [rev 3.56] no opening layer does not say "never loaded": an earlier load may have sold this item out with this very sale
      daftar(b, `diketik sebelum hitungan susulan ini (${h.acuan.awalTampil ?? h.acuan.tampil}): bila barang ini ada di muatan sebelumnya, penjualan ini antara dua jam hitung dan mungkin sudah dikurangi di sana`);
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
    const satuanKembar = kembar && o.pinjam?.has(id) ? (o.satuan.get(kembar.id) ?? new Map()) : null;
    if (satuanKembar && (!tertulis || tertulis.size === 0) && unit.size === 1 && isiSatuan(satuanKembar) !== isiSatuan(unit)) {
      // [rev 3.56] the name is the twin's, so QTY is in the unit the twin is sold in, which may be another one
      daftar(b, `Laporan Stok Aktual tidak memberi Satuan untuk nama ini, jadi satuannya tidak diketahui: namanya milik kembarannya ${kembar.kode}, yang satuan jualnya (${isiSatuan(satuanKembar)}) lain dari ${kode} (${isiSatuan(unit)})`);
      continue;
    }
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
      if (satuanKembar && (satuanKembar.get(s) ?? satuanKembar.get(PETA_SATUAN[s])) !== isi) {
        // [rev 3.56] the name is the twin's: a "dus" of the twin (15) may not be the dus of this item (12)
        daftar(b, `Satuan "${s}" (Laporan Stok Aktual) tidak sama di kedua barang kembar, jadi jumlahnya tidak diketahui: namanya milik kembarannya ${kembar.kode} (${isiSatuan(satuanKembar)}), sedangkan barang ini ${kode} (${isiSatuan(unit)})`);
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
  // [rev 3.56] a sold line without a name matches no item; both its dates before the first count day: another day's line
  for (const b of tanpaNama) {
    if (sebelumHariPertama(b)) hariLain++;
    else daftar(b, "Nama SKU kosong");
  }
  didaftar.sort((a, b) => a.baris - b.baris);
  // a count day on which no line was typed or dated: the export may not cover it (a warning, not a stop)
  const hariAda = new Set(o.penjualan.baris.flatMap((b) => [b.trx.hari, b.input.hari]));
  const hariTanpaBaris = [...hariHitung].filter((d) => !hariAda.has(d)).sort();
  const jual = [...o.penjualan.baris, ...tanpaNama].map((b) => b.input).filter((x) => x?.us).reduce((m, x) => (m === null || x.us > m.us ? x : m), null);
  const hitunganAkhir = acuan.reduce((m, a) => (m === null || a.us > m.us ? a : m), null);
  return { dikurangi, didaftar, masalah, sebelum, hariLain, setelahHariTerakhir, kembarSebelum, hariHitung: [...hariHitung].sort(), hariTanpaBaris,
    penjualanTerakhir: jual?.tampil ?? null, hitunganSesudahEkspor: hitunganAkhir && !(jual?.us >= hitunganAkhir.us) ? hitunganAkhir.tampil : null };
}
