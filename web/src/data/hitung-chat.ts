// The count-link phone page's chat reader (spec 4.9, decisions 277 and 279): a message is split into lines; a line
// names a rack (any of the link's areas, case and spaces ignored) that holds for the lines after it, and/or item
// entries `<code> <qty>`, several per line separated by commas, with `=`, `:` or `x` allowed between code and qty.
// Pure: no storage, no network, no clock. The page adds what is read to the typed list; a line this reader cannot
// read goes to the count assistant (decision 278) and is never half-added (a line is read whole or not at all).
//
// The code: a code may contain spaces; in each entry the LAST number token is the quantity (read by kontrak's
// bacaQty, the page's own reader) and everything before it is the code. A code is matched to the link's item list in
// this order, and the first step that finds anything decides:
//   1. exactly equal to an item code;
//   2. equal after dropping every character that is not a letter or digit, ignoring case, and dropping leading
//      zeros of each run of digits ("hpl 12" = "HPL-0012"; "HPL-0120" stays another item);
//   3. as 2, with the letter O read as zero on both sides ("HPL-OO12" = "HPL-0012");
//   4. [owner, 8 Dec] a suffix: the typed code, normalised as in 2 but WITHOUT dropping zeros, is the end of an item
//      code that is cut at a word boundary of the original code (the start, or after a space, dash, dot or slash),
//      the typed code having at least 3 such characters and at least one digit ("106 aa" finds "XY 106 AA"; "06 aa"
//      does not); one item = read, 2 to 8 items = the device asks which (no assistant), more than 8 = unread;
//   5. as 4, with the letter O read as zero.
// [rev 3.13 review] (decision 277) A code may itself contain a size or a number ("HPL 4X8", "XY 731 2"), so before an
// entry is split into code and quantity, its whole text is tried as a code by the first steps above (exact; equal once
// separators are ignored; with O read as zero) and "×" is read as "x" ("hpl4x8" and "HPL 4×8" are item "HPL 4X8").
// Unlike step 2, the whole-text check keeps digit groups apart and keeps zeros: "AB-1 5" is "AB 1 5", not item "AB-15";
// "HPL-0012 0" is not item "HPL-0120". When it is an item's code:
//   - and splitting off the last number also leaves a code of another item (HPL 4 + 8, with HPL 4X8 an item too), the
//     device asks on the screen with two buttons, "<kode A> jumlah <n>" and "<kode B> (jumlah belum ditulis)"; the
//     second puts nothing in the list and shows "Jumlah belum ditulis untuk <kode B>". Never picked silently, no assistant;
//   - else the counter left out the quantity: the entry is unread with "Jumlah belum ditulis untuk <kode>"
//     ("jumlah_belum"), not sent to the assistant, and the counter writes it again with its quantity.
// A step that finds two or more items (steps 2 and 3) leaves the entry unread ("kode_ambigu"). An entry before any
// rack is known is unread ("rak_belum"); a quantity the reader refuses is "qty_salah" with the reader's text, and
// is NOT sent to the assistant (it must never invent a number).
import { bacaQty, PESAN_KODE } from "@pos/kontrak";
import { type BarangTautanHitung, type BarisKirimHitung, satuanAwal } from "./hitung.ts";

/** One entry the device read: the quantity is the text the list takes ("5", "12.5"), in the item's first unit. */
export interface EntriChat {
  barang_id: string;
  kode: string;
  area: string;
  qty: string;
  satuan_jual_id: string;
}

/** A code that fits 2 to 8 items by its end (step 4): the device asks. `qty` and `area` wait with the question. */
export interface PertanyaanKode {
  /** the code as typed, upper case, single spaces ("106 AA"): the question reads "<kodeKetik> yang mana?" */
  kodeKetik: string;
  /** `tanpaJumlah` (only on the last candidate of a two-readings question, [rev 3.13 review]): this reading is the whole
   *  text as the item's code, with no quantity; the others read the typed number as the quantity */
  kandidat: { barang_id: string; kode: string; nama: string; tanpaJumlah?: true }[];
  area: string;
  qty: string;
}

export type SebabBelum = "rak_belum" | "kode_tidak_dikenal" | "kode_ambigu" | "format" | "qty_salah" | "jumlah_belum";

export interface BarisChat {
  /** the line as typed (trimmed) */
  teks: string;
  /** the rack this line names, or null (the racks of the lines before it still hold) */
  rak: string | null;
  /** the rack in effect after this line (its own, else the one before; null when none was named yet) */
  rakBerlaku: string | null;
  /** the line names a rack that fits several areas of the link (same name once spaces, dashes and dots are ignored): the
   *  device asks which, and nothing of this line or the lines after it is read until it is answered (`HasilChat.tertunda`) */
  rakTanya: string[] | null;
  entri: EntriChat[];
  tanya: PertanyaanKode[];
  /** set when the line is not read: nothing of it is in `entri` or `tanya` */
  belum: { sebab: SebabBelum; pesan?: string; kirimAsisten: boolean } | null;
}

export interface HasilChat {
  baris: BarisChat[];
  /** the rack in effect after the last line read */
  rakAkhir: string | null;
  /** when a line names an ambiguous rack: the rest of that line and the lines after it, still to be read once the
   *  counter has chosen the rack (read them again with `bacaPesan(tertunda, ..., rakPilihan)`); else null */
  tertunda: string | null;
}

/** The text of a quantity the reader refuses: its own sentence when it made one, else the code's (spec Appendix A). */
export const teksQtySalah = (q: { kode: string; pesan?: string }): string =>
  q.pesan ?? (q.kode === "KETIKAN_SALAH" ? "Tulis angka saja, misalnya 12 atau 12,5" : PESAN_KODE[q.kode] ?? PESAN_KODE.GALAT_SISTEM ?? q.kode);

/** The most candidates the device asks about; more is unread. */
export const KANDIDAT_MAKS_PERANGKAT = 8;

// "×" (the multiplication sign) is read as the letter x everywhere a code is normalised ("HPL 4×8" = "HPL 4x8").
const plain = (s: string): string => s.toUpperCase().replaceAll("×", "X").replace(/[^A-Z0-9]/g, "");
const tanpaNol = (s: string): string => s.replace(/\d+/g, (m) => m.replace(/^0+(?=\d)/, ""));
const nolO = (s: string): string => s.replace(/O/g, "0");
/** A rack's key: lower case, with spaces, dashes, dots and any other mark dropped ("Rak A-2" = "rak a2" = "RAK A 2"). */
const kunciAreaTeks = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, "");

interface ItemIndeks {
  b: BarangTautanHitung;
  /** the whole-entry check's keys: `pisahan` of the code, and with the letter O read as zero */
  k1: string;
  k1o: string;
  /** step 2 and step 3 keys */
  k2: string;
  k3: string;
  /** the suffix keys: for each word boundary of the code, its rest normalised (no zero dropping) */
  akhiran: Set<string>;
  akhiranO: Set<string>;
}

const BATAS_KATA = new Set([" ", "-", ".", "/"]);

function indeks(barang: readonly BarangTautanHitung[]): ItemIndeks[] {
  return barang.filter((b) => b.satuan.length > 0).map((b) => {
    const akhiran = new Set<string>();
    const akhiranO = new Set<string>();
    for (let i = 0; i < b.kode.length; i++) {
      if (i > 0 && !BATAS_KATA.has(b.kode[i - 1]!)) continue;
      const sisa = plain(b.kode.slice(i));
      if (sisa === "") continue;
      akhiran.add(sisa);
      akhiranO.add(nolO(sisa));
    }
    const p = plain(b.kode);
    return { b, k1: pisahan(b.kode), k1o: pisahan(b.kode, true), k2: tanpaNol(p), k3: tanpaNol(nolO(p)), akhiran, akhiranO };
  });
}

type CocokKode = { j: "ok"; b: BarangTautanHitung } | { j: "tanya"; kandidat: BarangTautanHitung[] } | { j: "ambigu" } | { j: "tidak" };

/** A code for the whole-entry check: upper case, "×" as x, every run of letters and every run of digits one word, any
 *  other character a separator (the typed text may only hold spaces, dashes, dots and slashes besides letters and digits) ("HPL 4X8" = "hpl4x8" = "HPL 4×8" = "HPL 4 x 8"). Digit groups are never joined across a
 *  separator ("AB-1 5" is not "AB-15") and zeros are not dropped. `nolOhuruf`: the letter O is read as zero first. */
const pisahan = (s: string, nolOhuruf = false): string => {
  const t = s.toUpperCase().replaceAll("×", "X");
  return ((nolOhuruf ? nolO(t) : t).match(/[A-Z]+|\d+/g) ?? []).join(" ");
};

/** The whole text of an entry as an item's code, by the first steps of `cocokKode` (exact; then without separators; then
 *  with O read as zero) but with digit groups kept apart and zeros kept (see `pisahan`). */
function kodeUtuh(ketik: string, idx: ItemIndeks[]): CocokKode {
  const t = ketik.trim();
  if (t === "") return { j: "tidak" };
  const pilih = (cocok: ItemIndeks[]): CocokKode => (cocok.length === 1 ? { j: "ok", b: cocok[0]!.b } : cocok.length > 1 ? { j: "ambigu" } : { j: "tidak" });
  const persis = pilih(idx.filter((x) => x.b.kode === t));
  if (persis.j !== "tidak") return persis;
  // a "=" or ":" (or any mark but a space, dash, dot or slash) is the counter's own sign for the quantity: not a separator here
  if (/[^A-Za-z0-9×\s\-./]/.test(t)) return { j: "tidak" };
  const p = pisahan(t);
  if (p === "") return { j: "tidak" };
  const dua = pilih(idx.filter((x) => x.k1 === p));
  if (dua.j !== "tidak") return dua;
  return pilih(idx.filter((x) => x.k1o === pisahan(t, true)));
}

function cocokKode(ketik: string, idx: ItemIndeks[]): CocokKode {
  const t = ketik.trim();
  if (t === "") return { j: "tidak" };
  const persis = idx.filter((x) => x.b.kode === t);
  if (persis.length === 1) return { j: "ok", b: persis[0]!.b };
  if (persis.length > 1) return { j: "ambigu" };
  const p = plain(t);
  if (p === "") return { j: "tidak" };
  const dua = idx.filter((x) => x.k2 === tanpaNol(p));
  if (dua.length === 1) return { j: "ok", b: dua[0]!.b };
  if (dua.length > 1) return { j: "ambigu" };
  const pO = nolO(p);
  const tiga = idx.filter((x) => x.k3 === tanpaNol(pO));
  if (tiga.length === 1) return { j: "ok", b: tiga[0]!.b };
  if (tiga.length > 1) return { j: "ambigu" };
  for (const [kunci, ambil] of [[p, (x: ItemIndeks) => x.akhiran], [pO, (x: ItemIndeks) => x.akhiranO]] as const) {
    if (kunci.length < 3 || !/\d/.test(kunci)) continue;
    const cocok = idx.filter((x) => ambil(x).has(kunci));
    if (cocok.length === 1) return { j: "ok", b: cocok[0]!.b };
    if (cocok.length > KANDIDAT_MAKS_PERANGKAT) return { j: "tidak" };
    if (cocok.length >= 2) return { j: "tanya", kandidat: cocok.map((x) => x.b) };
  }
  return { j: "tidak" };
}

/** The rack a line starts with: its area (or, when several areas have the same key, all of them) and the rest of the
 *  line. A rack is an area's whole name at the start of the line (case, spaces, dashes and dots ignored, so the word
 *  "rak" is there whenever the area's name has it: a bare "A2" is never the rack "Rak A-2") followed by the end, a
 *  space, or `:` `,` `;` (so "rak ab" is not rack "Rak A"). The longest name wins. */
function ambilRak(baris: string, area: readonly string[]): { area: string[]; sisa: string } | null {
  const peta = new Map<string, string[]>();
  for (const a of area) {
    const k = kunciAreaTeks(a);
    if (k !== "") peta.set(k, [...(peta.get(k) ?? []), a]);
  }
  let kunci = "";
  let terbaik: { area: string[]; akhir: number } | null = null;
  for (let i = 0; i < baris.length; i++) {
    const c = baris[i]!.toLowerCase();
    if (!/[a-z0-9]/.test(c)) continue;
    kunci += c;
    const a = peta.get(kunci);
    const berikut = baris[i + 1];
    if (a !== undefined && (berikut === undefined || /[\s:,;]/.test(berikut))) terbaik = { area: a, akhir: i + 1 };
  }
  if (!terbaik) return null;
  return { area: terbaik.area, sisa: baris.slice(terbaik.akhir).replace(/^[\s:,;=-]+/, "") };
}

/** The entries of a line's text: split at commas, except the comma of a decimal quantity ("2,5"). */
function pecahEntri(teks: string): string[] {
  const aman = teks.replace(/(?<=(?:^|[\s=:xX×])\d+),(?=\d{1,2}(?!\d))/g, "\u0001");
  return aman.split(",").map((x) => x.replaceAll("\u0001", ",").trim()).filter((x) => x !== "");
}

const EKOR_QTY = /^(.*?)(?:\s*[=:]\s*|\s+[xX×]\s+|(?<=\d)[xX×]\s*|\s+)(\d+(?:[.,]\d+)?)$/;

/**
 * Reads one message. `area` are the link's areas (their names as the link has them), `barang` its item list,
 * `rakSekarang` the rack in effect before the message (null when none was named yet).
 */
export function bacaPesan(teks: string, area: readonly string[], barang: readonly BarangTautanHitung[], rakSekarang: string | null): HasilChat {
  const idx = indeks(barang);
  let rak = rakSekarang;
  const baris: BarisChat[] = [];
  const mentahan = teks.split(/\r?\n/);
  for (let n = 0; n < mentahan.length; n++) {
    const line = mentahan[n]!.trim();
    if (line === "") continue;
    const rakBaris = ambilRak(line, area);
    if (rakBaris && rakBaris.area.length > 1) {
      baris.push({ teks: line, rak: null, rakBerlaku: rak, rakTanya: rakBaris.area, entri: [], tanya: [], belum: null });
      const tertunda = [rakBaris.sisa, ...mentahan.slice(n + 1)].map((x) => x.trim()).filter((x) => x !== "").join("\n");
      return { baris, rakAkhir: rak, tertunda: tertunda === "" ? null : tertunda };
    }
    if (rakBaris) rak = rakBaris.area[0]!;
    const hasil: BarisChat = { teks: line, rak: rakBaris?.area[0] ?? null, rakBerlaku: rak, rakTanya: null, entri: [], tanya: [], belum: null };
    const sisa = rakBaris ? rakBaris.sisa : line;
    if (rakBaris && sisa === "") {
      baris.push(hasil);
      continue;
    }
    const belum = (sebab: SebabBelum, pesan?: string): void => {
      hasil.entri = [];
      hasil.tanya = [];
      hasil.belum = { sebab, ...(pesan ? { pesan } : {}), kirimAsisten: sebab !== "qty_salah" && sebab !== "jumlah_belum" };
    };
    for (const e of pecahEntri(sisa)) {
      // the whole entry is itself an item's code: the quantity is missing, or two readings fit items: never pick one
      const utuh = kodeUtuh(e, idx);
      if (utuh.j !== "tidak") {
        const mm = EKOR_QTY.exec(e);
        const cc = mm ? cocokKode(mm[1]!.trim(), idx) : null;
        if (utuh.j === "ok" && mm && cc?.j === "ok" && cc.b.barang_id !== utuh.b.barang_id && rak !== null
          && bacaQty(mm[2]!, cc.b.pecahan_boleh, satuanAwal(cc.b)?.isi ?? 1).jenis === "ok") {
          hasil.tanya.push({ kodeKetik: e.replace(/\s+/g, " ").toUpperCase(), area: rak, qty: mm[2]!,
            kandidat: [{ barang_id: cc.b.barang_id, kode: cc.b.kode, nama: cc.b.nama },
              { barang_id: utuh.b.barang_id, kode: utuh.b.kode, nama: utuh.b.nama, tanpaJumlah: true }] });
          continue;
        }
        belum("jumlah_belum", `Jumlah belum ditulis untuk ${utuh.j === "ok" ? utuh.b.kode : e.replace(/\s+/g, " ")}`);
        break;
      }
      const m = EKOR_QTY.exec(e);
      if (!m) {
        belum("format");
        break;
      }
      const kodeKetik = m[1]!.trim();
      const c = cocokKode(kodeKetik, idx);
      if (c.j === "ambigu") {
        belum("kode_ambigu");
        break;
      }
      if (c.j === "tidak") {
        belum("kode_tidak_dikenal");
        break;
      }
      if (rak === null) {
        belum("rak_belum");
        break;
      }
      const kandidat = c.j === "ok" ? [c.b] : c.kandidat;
      // each candidate reads the quantity with its own unit and decimal rule; one that refuses it is not offered
      const terbaca = kandidat.map((b) => ({ b, s: satuanAwal(b), q: bacaQty(m[2]!, b.pecahan_boleh, satuanAwal(b)?.isi ?? 1) }));
      const baik = terbaca.filter((x) => x.q.jenis === "ok");
      if (baik.length === 0) {
        const q = terbaca[0]!.q;
        belum("qty_salah", q.jenis === "salah" ? teksQtySalah(q) : undefined);
        break;
      }
      if (c.j === "ok") {
        const x = baik[0]!;
        hasil.entri.push({ barang_id: x.b.barang_id, kode: x.b.kode, area: rak, qty: (x.q as { qty: string }).qty, satuan_jual_id: x.s!.satuan_jual_id });
      } else {
        hasil.tanya.push({ kodeKetik: kodeKetik.replace(/\s+/g, " ").toUpperCase(), area: rak, qty: m[2]!,
          kandidat: baik.map((x) => ({ barang_id: x.b.barang_id, kode: x.b.kode, nama: x.b.nama })) });
      }
    }
    baris.push(hasil);
  }
  return { baris, rakAkhir: rak, tertunda: null };
}

/** The entry for a candidate the counter picked from a question: the quantity text read again with that item's own
 *  decimal rule (the first candidate's rule was used to read it). Null when this item refuses the quantity. */
export function entriDariPilihan(t: PertanyaanKode, barangId: string, barang: ReadonlyMap<string, BarangTautanHitung>):
  { entri: EntriChat } | { salah: string } | null {
  const b = barang.get(barangId);
  const s = b ? satuanAwal(b) : undefined;
  if (!b || !s) return null;
  const q = bacaQty(t.qty, b.pecahan_boleh, s.isi);
  if (q.jenis !== "ok") return { salah: q.jenis === "salah" ? (q.pesan ?? q.kode) : q.jenis };
  return { entri: { barang_id: b.barang_id, kode: b.kode, area: t.area, qty: q.qty, satuan_jual_id: s.satuan_jual_id } };
}

// ---- decision 279: the same item twice in one rack ----

/** Thousandths of a quantity text ("12.5", "12,5", "7") as a BigInt; null when it is not a plain decimal. */
function milli(q: string): bigint | null {
  const m = /^(\d+)(?:[.,](\d{1,3}))?$/.exec(q.trim());
  return m ? BigInt(m[1]!) * 1000n + BigInt((m[2] ?? "").padEnd(3, "0")) : null;
}

/** The exact decimal sum of two quantity texts as the list takes it ("5" + "2.5" = "7.5"); null when either is not
 *  a plain decimal. No floating point is used. */
export function tambahQty(a: string, b: string): string | null {
  const x = milli(a);
  const y = milli(b);
  if (x === null || y === null) return null;
  const n = x + y;
  const bulat = n / 1000n;
  const sisa = (n % 1000n).toString().padStart(3, "0").replace(/0+$/, "");
  return sisa === "" ? bulat.toString() : `${bulat}.${sisa}`;
}

/** [rev 3.56] The rows of a send as the counter knows them: the parts of a "Tambah" (rows of one item, unit and area) are
 *  one line with their sum. Only for showing; the send keeps the parts. */
export function gabungBagian(baris: readonly BarisKirimHitung[]): BarisKirimHitung[] {
  const hasil: BarisKirimHitung[] = [];
  for (const r of baris) {
    const i = hasil.findIndex((x) => x.barang_id === r.barang_id && x.satuan_jual_id === r.satuan_jual_id && x.area === r.area);
    const qty = i < 0 ? null : tambahQty(hasil[i]!.qty, r.qty);
    if (qty === null) hasil.push(r);
    else hasil[i] = { ...hasil[i]!, qty };
  }
  return hasil;
}

/** A quantity text for the counter: a comma for the decimal mark ("12.5" -> "12,5"). */
export const qtyTampil = (q: string): string => q.trim().replace(".", ",");

/** The one number in a line ("walnut 5" -> "5"), or null when there is none or more than one. Used to give a
 *  candidate of the assistant's question its quantity (the assistant never supplies one for a question). */
export function angkaTunggal(teks: string): string | null {
  const a = teks.match(/\d+(?:[.,]\d+)?/g);
  return a && a.length === 1 ? a[0]! : null;
}

/** Decision 279's question, in the owner's words. `lama`, `jumlah` and `baru` are quantity texts. */
export const pesanGanda = (kode: string, rak: string, lama: string, jumlah: string, baru: string): string =>
  `${kode} sudah ditulis di ${rak} (${qtyTampil(lama)}). Tambah jadi ${qtyTampil(jumlah)}, atau ganti jadi ${qtyTampil(baru)}?`;

/** The read-back of an entry: "HPL-0012 Walnut · Rak A · 5 lembar". */
export const bacaanEntri = (kode: string, nama: string, area: string, qty: string, satuan: string): string =>
  `${kode} ${nama} · ${area} · ${qtyTampil(qty)} ${satuan}`;
