// The count-link phone page's own logic (spec 4.9, 7.6): the device secret, the link code from the address,
// the kept list (localStorage), the quantity entry rule and the shapes the two function calls speak.
// Nothing here knows about sign-in: the page is the one route served without it.
import { type DataBukaTautanHitung, type DataKirimHitung, type Jawaban, SELISIH_JAM_MAKS_MS } from "@pos/kontrak";

// ---- what the function sends and takes (functions/src/tautan-hitung.ts) ----

export interface SatuanTautan {
  satuan_jual_id: string;
  satuan: string;
  isi: number;
}

/** One item of the link's store (7.6 buka step 5: no price, cost or stock).
 *  `nama_toqoo` and `pecahan_boleh` are NOT sent by the function today (spec 4.9 asks the page to show the old
 *  Toqoo name and to know which items take a decimal); the page shows and uses them when they arrive, and
 *  without `pecahan_boleh` leaves the decimal rule to the server (QTY_HARUS_BULAT). */
export interface BarangTautanHitung {
  barang_id: string;
  kode: string;
  nama: string;
  kategori: string;
  satuan: SatuanTautan[];
  nama_toqoo?: string | null;
  pecahan_boleh?: boolean;
}

export type InfoTautanHitung = DataBukaTautanHitung["tautan"];

export interface HasilBukaTautan {
  jawaban: Jawaban<DataBukaTautanHitung>;
  barang?: BarangTautanHitung[];
  /** [rev 3.56] the function's clock as it answered an ok (ISO) */
  waktu_server?: string;
}

/** One row of kirim_hitung (kontrak's BarisHitungMuatan): qty is text with up to 3 decimals. */
export interface BarisKirimHitung {
  barang_id: string;
  satuan_jual_id: string;
  qty: string;
  area: string;
  diketik_pada: string;
}

export interface MasukanKirimTautan {
  kode: string;
  perangkat: string;
  kunci: string;
  waktu_kirim_ponsel: string;
  /** [rev 3.56] server time minus phone time, measured when the link was opened (ukurSelisihJam) */
  selisih_jam_ms?: number;
  baris: BarisKirimHitung[];
}

export interface HasilKirimTautan {
  jawaban: Jawaban<DataKirimHitung>;
}

// ---- the link code and the device secret ----

/** A link code or a device secret: 32 random bytes in base64url, 43 characters (7.6). */
export const RAHASIA_43 = /^[A-Za-z0-9_-]{43}$/;

const KUNCI_PERANGKAT = "pos:hitung:perangkat";
const KUNCI_KODE = "pos:hitung:kode";

/** 32 random bytes as 43 base64url characters. */
export function rahasiaBaru(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The device secret for ikat_ponsel: made once, kept in localStorage. */
export function perangkatHitung(): string {
  try {
    const ada = localStorage.getItem(KUNCI_PERANGKAT);
    if (ada && RAHASIA_43.test(ada)) return ada;
    const baru = rahasiaBaru();
    localStorage.setItem(KUNCI_PERANGKAT, baru);
    return baru;
  } catch {
    return rahasiaBaru();     // storage refused (private mode): a secret for this page load only
  }
}

/** The code of "#k=<code>"; null when the fragment has none or it is not 43 base64url characters. */
export function kodeDariHash(hash: string): string | null {
  const m = /^#?k=([^&]*)/.exec(hash);
  return m && RAHASIA_43.test(m[1]!) ? m[1]! : null;
}

/** The code kept for this tab (the fragment is removed from the address after it is read, so a reload
 *  would otherwise lose it). sessionStorage only: it goes with the tab. */
export const kodeTersimpan = (): string | null => {
  try {
    const k = sessionStorage.getItem(KUNCI_KODE);
    return k && RAHASIA_43.test(k) ? k : null;
  } catch {
    return null;
  }
};
export const simpanKode = (kode: string): void => {
  try {
    sessionStorage.setItem(KUNCI_KODE, kode);
  } catch { /* the page still works until it is reloaded */ }
};

// ---- [rev 3.56] the phone's clock ----

/** An open whose answer took longer than this on the phone's clock measures nothing (the phone slept, or its clock was
 *  set meanwhile). It is the 2 minutes under which kirim_hitung treats an offset as none. */
const UKUR_JAM_MAKS_MS = 120_000;

/** [rev 3.56] Server time minus phone time (ms) as an open measured it, however large; undefined when the open measured nothing. */
export function ukurBedaJam(waktuServer: string | undefined, dikirim: number, tiba: number): number | undefined {
  const server = Date.parse(waktuServer ?? "");
  const lama = tiba - dikirim;
  return Number.isNaN(server) || lama < 0 || lama > UKUR_JAM_MAKS_MS ? undefined : server - tiba;
}

/** [rev 3.56] The page's own text for a phone whose clock was measured more than 2 minutes wrong (`beda`: ukurBedaJam): the list then takes
 *  no new typing. null within 2 minutes. */
export function pesanJamSalah(beda: number): string | null {
  if (Math.abs(beda) <= UKUR_JAM_MAKS_MS) return null;
  const menit = Math.round(Math.abs(beda) / 60_000);
  return `Jam ponsel ini berbeda ${menit >= 120 ? "lebih dari 2 jam" : `sekitar ${menit} menit`} dari jam server. Setel tanggal dan waktu ponsel ke otomatis, lalu muat ulang halaman ini. Sebelum itu hitungan tidak bisa diketik.`;
}

/**
 * [rev 3.56] Server time minus phone time, in whole milliseconds, when the answer of an open arrives. Measured at the
 * open and never at a send: a send may arrive long after it was made, and that delay is not an error of the clock.
 * `tersimpan` (the offset kept with the list) stands when this open measured none. An offset over 24 hours is not
 * sent (kirim_hitung refuses it): undefined, and the database then goes by the time of the send and marks the rows.
 */
export function ukurSelisihJam(waktuServer: string | undefined, dikirim: number, tiba: number, tersimpan?: number): number | undefined {
  const selisih = ukurBedaJam(waktuServer, dikirim, tiba);
  if (selisih === undefined) return tersimpan;
  return Math.abs(selisih) <= SELISIH_JAM_MAKS_MS ? selisih : undefined;
}

/**
 * [rev 3.56] The phone's two clocks (ms) at one moment: `dinding` is the wall clock, which can be moved at any time; `monoton` only runs on,
 * whatever is done to the wall clock, but on many phones it stands still while the phone sleeps. Since the offset was measured the two can have
 * run apart in two ways. The wall clock fell behind: it was set back, for certain (`mundur`, 0 or less). The wall clock got ahead: it was set
 * forward, or the phone slept (`maju`, 0 or more; see `majukanJam` and `geserJam`). Both live in memory: a page loaded again measures anew. A
 * browser without performance.now() has no second clock: both then stay 0.
 */
export interface AcuanJam { dinding: number; monoton: number; mundur: number; maju: number }
export const acuanJam = (): AcuanJam => {
  const dinding = Date.now();
  return { dinding, monoton: typeof performance === "undefined" ? dinding : performance.now(), mundur: 0, maju: 0 };
};
/**
 * [rev 3.56] The reference taken on to now. `tampak` = the page was visible all the time since `a`. When it was not, the phone may have slept:
 * a wall clock that got ahead then counts as no move (the measured offset stands). A wall clock that fell behind was set back in any case.
 */
export const majukanJam = (a: AcuanJam, tampak: boolean): AcuanJam => {
  const kini = acuanJam();
  const beda = (kini.dinding - a.dinding) - (kini.monoton - a.monoton);
  return { ...kini, mundur: a.mundur + Math.min(beda, 0), maju: a.maju + (tampak ? Math.max(beda, 0) : 0) };
};
/**
 * [rev 3.56] How far the wall clock was moved since the offset `terukur` (server minus phone) was measured (+ = set forward). Set back counts in
 * full. Set forward counts only as far as the clock was slow: a slow clock that jumps ahead was corrected (the phone took network time), but a
 * clock that was right does not jump ahead by itself. What looks like that is a sleep the page was not told of (a visibility event that came late
 * or not at all), and counting it would date every row typed afterwards too early by the length of that sleep, on a phone whose clock is right.
 */
export const geserJam = (a: AcuanJam, terukur: number): number => a.mundur + Math.min(a.maju, Math.max(terukur - a.mundur, 0));

/** [rev 3.56] When something was typed: the phone's clock at that moment and the offset in force then (server minus phone;
 *  absent = none was measured yet). The two stay together: a later measurement never re-dates what was typed before it. */
export interface WaktuKetik {
  pada: string;
  selisih_jam_ms?: number;
}
/** Now, with the offset in force: the measured one (`terukur`) less what the wall clock was moved since (`jam`: the reference of that measurement). */
export const waktuKetik = (terukur: number | undefined, jam: AcuanJam | null): WaktuKetik => {
  const pada = new Date().toISOString();
  if (terukur === undefined) return { pada };
  return { pada, selisih_jam_ms: Math.round(terukur - (jam ? geserJam(majukanJam(jam, true), terukur) : 0)) };
};
/** `w` with the given offset when it has none of its own. */
const lengkapi = <T extends WaktuKetik>(w: T, selisih: number | undefined): T =>
  (w.selisih_jam_ms !== undefined || selisih === undefined ? w : { ...w, selisih_jam_ms: selisih });

/** The offset as kirim_hitung applies it: at most 2 minutes counts as none. */
const selisihBerlaku = (s: number): number => (Math.abs(s) <= UKUR_JAM_MAKS_MS ? 0 : s);
/** The time to send for `w` in a body that carries the offset `dikirim`, so that kirim_hitung (row time + offset) gets the
 *  time by w's own offset. Without either offset the time goes as typed. */
const waktuKirim = (w: WaktuKetik, dikirim: number | undefined): string => {
  if (w.selisih_jam_ms === undefined || dikirim === undefined) return w.pada;
  const geser = selisihBerlaku(w.selisih_jam_ms) - selisihBerlaku(dikirim);
  return geser === 0 ? w.pada : new Date(Date.parse(w.pada) + geser).toISOString();
};

// ---- the kept list (per link) ----

/** A short fingerprint of the code (cyrb53), so the code itself is not a storage key. Not a secret-keeping
 *  hash: it only names the list of this link. */
export function sidikKode(kode: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < kode.length; i++) {
    const c = kode.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export const AWALAN_DAFTAR = "pos:hitung:daftar:";
export const kunciSimpanan = (kode: string): string => `${AWALAN_DAFTAR}${sidikKode(kode)}`;

/** One typed count: the item, its area, the unit and the text as typed; `pada` is when its quantity was last typed (an entry
 *  of the chat: when its message was written). Choosing another unit does not move it. */
export interface IsianHitung extends WaktuKetik {
  area: string;
  barang_id: string;
  satuan_jual_id: string;
  teks: string;
  /** the item's name when typed, so a later page can name an entry whose item left the list */
  nama?: string;
  /** [rev 3.56] after "Tambah": the quantities `teks` is the sum of, each with its own time. Each is a row of the send, so
   *  the review can tell that something was sold between them ("Ada penjualan di antara waktu hitung"). */
  bagian?: BagianHitung[];
}
export interface BagianHitung extends WaktuKetik {
  teks: string;
}

/** The entry after "Tambah": one line with the sum, the parts kept. */
export const denganTambahan = (x: IsianHitung, jumlah: string, tambahan: BagianHitung): IsianHitung => {
  const { bagian, selisih_jam_ms, ...dasar } = x;
  const pertama: BagianHitung = { teks: x.teks, pada: x.pada, ...(selisih_jam_ms === undefined ? {} : { selisih_jam_ms }) };
  const { teks: _teks, ...saat } = tambahan;
  return { ...dasar, ...saat, teks: jumlah, bagian: [...(bagian ?? [pertama]), tambahan] };
};

/** A send made ready: the key and the exact body stay together until an ok answer, so a resend replays (4.2). */
export interface KirimTertunda {
  kunci: string;
  waktu_kirim_ponsel: string;
  /** [rev 3.56] frozen with the key like the rest of the body: a resend that arrives late says the same */
  selisih_jam_ms?: number;
  baris: BarisKirimHitung[];
  /** [rev 3.12] (decision 260) true from the first try until a definite answer (a refusal): the send may have
   *  arrived, so the list is locked and only a resend with this key is allowed */
  tak_pasti?: boolean;
  /** [rev 3.12] (decision 260) true once any try of this key ended with an unknown outcome: a later try's refusal
   *  that the function throws before writing (KODE_TRANSPORT_PASTI) is then no longer definite, since the earlier
   *  copy may have arrived; the list stays locked */
  pernah_ragu?: boolean;
}

/** What the page knew of the link when the list was written: [rev 3.12] (decision 261) the count is told by its id
 *  (`stok_opname_id`, absent in lists written by older builds, which are never offered), and the areas say which
 *  rows another link may take over. */
export interface MetaTautan {
  toko_nama: string;
  judul: string;
  area: string[];
  stok_opname_id?: string;
  /** [rev 3.56] the phone's clock offset of the newest open that measured one */
  selisih_jam_ms?: number;
}

// ---- the chat (decisions 277-279): kept with the typed list of the link ----

/** A proposal of the count assistant, read back on a card the counter taps ("Pakai"); `area` null = the rack in effect. */
export interface UsulanChat {
  id: string;
  barang_id: string;
  kode: string;
  nama: string;
  area: string | null;
  qty: string;
  satuan_jual_id: string;
  satuan: string;
  status: "baru" | "dipakai" | "dilewati";
}
export interface KandidatChat {
  barang_id: string;
  kode: string;
  nama: string;
}
/** One thing the chat answered under a message. `id` is unique within the message. */
export type LaporChat =
  | { j: "rak"; id: string; area: string }
  /** a rack that fits several areas of the link: the device asks which; `sisa` is the text still to be read after the answer */
  | { j: "rak_tanya"; id: string; teks: string; kandidat: string[]; sisa: string | null }
  /** an entry the device read and put in the list; `ket` is what decision 279 did with it */
  | { j: "baca"; id: string; teks: string; entri: { barang_id: string; kode: string; area: string; qty: string; satuan_jual_id: string };
      ket: "menunggu" | "ditambah" | "diganti" | "dibatalkan" | null }
  /** a code that fits several items by its end: the device asks, no assistant (decision 277) */
  | { j: "kode"; id: string; kodeKetik: string; area: string; qty: string; kandidat: KandidatChat[] }
  /** a line the device cannot read: "belum terbaca", then the assistant's proposals or question, or a hint */
  | { j: "belum"; id: string; teks: string; rak: string | null; pesan: string | null; kirimAsisten: boolean; menunggu: boolean;
      petunjuk: boolean; alasan: string | null; usulan: UsulanChat[]; tanya: { teks: string; kandidat: KandidatChat[]; selesai: boolean } | null };
export interface PesanChat extends WaktuKetik {
  id: string;
  teks: string;
  laporan: LaporChat[];
  /** the rack in effect after this message (the next message starts from it) */
  rakAkhir: string | null;
}
/** The chat keeps this many of the newest messages. */
export const PESAN_CHAT_MAKS = 100;

export interface Simpanan {
  versi: 1;
  isian: IsianHitung[];
  kirim: KirimTertunda | null;
  tautan?: MetaTautan;
  /** the chat history of this link (decision 277), kept and cleared with the list */
  obrolan?: PesanChat[];
}

export const simpananKosong = (): Simpanan => ({ versi: 1, isian: [], kirim: null });

/** [rev 3.56] The typed rows, their parts and the chat messages that have no clock offset of their own get this one. */
export const isianBerselisih = (isian: IsianHitung[], selisih: number | undefined): IsianHitung[] =>
  isian.map((x) => {
    const y = lengkapi(x, selisih);
    return y.bagian?.some((b) => b.selisih_jam_ms === undefined) ? { ...y, bagian: y.bagian.map((b) => lengkapi(b, selisih)) } : y;
  });
export const simpananBerselisih = (s: Simpanan, selisih: number | undefined): Simpanan =>
  ({ ...s, isian: isianBerselisih(s.isian, selisih), ...(s.obrolan ? { obrolan: s.obrolan.map((p) => lengkapi(p, selisih)) } : {}) });
export const adaTanpaSelisih = (s: Simpanan): boolean =>
  s.isian.some((x) => x.selisih_jam_ms === undefined || x.bagian?.some((b) => b.selisih_jam_ms === undefined)) || (s.obrolan ?? []).some((p) => p.selisih_jam_ms === undefined);

export function bacaSimpanan(kode: string): Simpanan {
  try {
    const t = localStorage.getItem(kunciSimpanan(kode));
    if (!t) return simpananKosong();
    const s = JSON.parse(t) as Partial<Simpanan>;
    if (s.versi !== 1 || !Array.isArray(s.isian)) return simpananKosong();
    // a call to the assistant cannot outlive the page: nothing is "menunggu" after a reload
    const obrolan = Array.isArray(s.obrolan)
      ? s.obrolan.map((p) => ({ ...p, laporan: p.laporan.map((l) => (l.j === "belum" && l.menunggu ? { ...l, menunggu: false, petunjuk: true } : l)) }))
      : null;
    // [rev 3.56] what was kept before each row had its own offset uses the list's kept one
    return simpananBerselisih({ versi: 1, isian: s.isian, kirim: s.kirim ?? null, ...(s.tautan ? { tautan: s.tautan } : {}), ...(obrolan ? { obrolan } : {}) },
      s.tautan?.selisih_jam_ms);
  } catch {
    return simpananKosong();
  }
}

export function tulisSimpanan(kode: string, s: Simpanan): void {
  try {
    localStorage.setItem(kunciSimpanan(kode), JSON.stringify(s));
  } catch { /* storage full or refused: the list stays on screen */ }
}

export function hapusSimpanan(kode: string): void {
  try {
    localStorage.removeItem(kunciSimpanan(kode));
  } catch { /* nothing to do */ }
}

// ---- the quantity entry rule (2.1 rule 7, on the phone) ----
// The reader itself lives in @pos/kontrak (qty-hitung.ts) so the count assistant function applies the same rules.
export { bacaQty, type HasilQty } from "@pos/kontrak";
import { bacaQty, type HasilQty } from "@pos/kontrak";

/** The unit the page starts with: the base unit (isi 1) when the item has one, else the first. */
export const satuanAwal = (b: BarangTautanHitung): SatuanTautan | undefined => b.satuan.find((s) => s.isi === 1) ?? b.satuan[0];

/** An entry read by the page's reader; an entry of several parts ("Tambah") is good only when each part is. */
export function bacaIsian(x: IsianHitung, b: BarangTautanHitung): HasilQty {
  const isi = b.satuan.find((s) => s.satuan_jual_id === x.satuan_jual_id)?.isi ?? 1;
  const salah = x.bagian?.map((p) => bacaQty(p.teks, b.pecahan_boleh, isi)).find((q) => q.jenis === "salah");
  return salah ?? bacaQty(x.teks, b.pecahan_boleh, isi);
}

/** [rev 3.56] The one offset of a send: the newest measured. When the clock is now too far off to measure (over 24 hours),
 *  any row's own offset will do as long as every row has one (one over 24 hours is refused by the database, so then 0: the
 *  rows' times are made to fit whatever is sent); else none is sent and the database marks the rows. */
export function selisihKirim(isian: IsianHitung[], terukur: number | undefined): number | undefined {
  if (terukur !== undefined) return terukur;
  const waktu = isian.filter((x) => x.teks.trim() !== "").flatMap((x): WaktuKetik[] => x.bagian ?? [x]);
  if (waktu.length === 0 || waktu.some((w) => w.selisih_jam_ms === undefined)) return undefined;
  return waktu.map((w) => w.selisih_jam_ms!).filter((s) => Math.abs(s) <= SELISIH_JAM_MAKS_MS).at(-1) ?? 0;
}

/** The rows of kirim_hitung from the typed list; null when an entry is not valid yet or the list is empty.
 *  [rev 3.56] `selisih` is the offset the send carries: a row typed under another offset gets its time corrected for it. */
export function susunBaris(isian: IsianHitung[], barang: Map<string, BarangTautanHitung>, selisih?: number): BarisKirimHitung[] | null {
  const baris: BarisKirimHitung[] = [];
  for (const x of isian) {
    const b = barang.get(x.barang_id);
    if (!b) return null;
    if (bacaIsian(x, b).jenis === "salah") return null;
    const isi = b.satuan.find((s) => s.satuan_jual_id === x.satuan_jual_id)?.isi ?? 1;
    for (const p of x.bagian ?? [x]) {
      const q = bacaQty(p.teks, b.pecahan_boleh, isi);
      if (q.jenis === "ok") baris.push({ barang_id: x.barang_id, satuan_jual_id: x.satuan_jual_id, qty: q.qty, area: x.area, diketik_pada: waktuKirim(p, selisih) });
    }
  }
  return baris.length > 0 ? baris : null;
}

/** [rev 3.12] The most rows one send may carry: the function's schema (`baris` max 1500 in
 *  functions/src/tautan-hitung.ts and kontrak's MuatanKirimHitung) and kirim_hitung's BARIS_HITUNG_TERLALU_BANYAK. */
export const BATAS_BARIS_KIRIM = 1500;

const ribuan = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
/** The page's own text for a list over the cap (decision 260): said before a key is made. */
export const pesanTerlaluBanyak = (n: number): string =>
  `Terlalu banyak baris (${ribuan(n)}). Maksimal ${ribuan(BATAS_BARIS_KIRIM)} baris per kiriman.`;

/** [rev 3.12] (decision 260) Transport codes the function throws before it writes anything (a body that fails its
 *  schema, an origin that is not the app's, origins it cannot determine): a definite refusal, not an unknown
 *  outcome. Every other thrown error (network, timeout, unavailable, internal, ...) may have arrived. */
export const KODE_TRANSPORT_PASTI: ReadonlySet<string> = new Set(["invalid-argument", "permission-denied", "failed-precondition"]);

/** The waits between resends of a send whose answer was lost (6.3 rule 2); tests make them short. */
export const pengaturanHitung: { jeda: readonly number[]; acak: () => number; tidur: (ms: number) => Promise<void>; batasTry: number } = {
  jeda: [1000, 2000, 4000],
  /** one try is given up after this long and counts as a failed try (decision 281); 60 s here, as the count-link function may take up to about 50 s */
  batasTry: 60_000,
  acak: Math.random,
  tidur: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
};

/** The codes of a link that is dead: the page keeps the list and tells the counter to ask the owner (7.6). */
export const KODE_TAUTAN_MATI: ReadonlySet<string> = new Set(["TAUTAN_TIDAK_BERLAKU", "TAUTAN_KEDALUWARSA", "TAUTAN_SUDAH_DIPAKAI", "TAUTAN_PERANGKAT_LAIN"]);

// ---- entries whose item left the list, and lists of other links ----

/** Entries whose item, or unit, is not on the opened list any more. An entry with no count typed is dropped
 *  without a word; `hilang` holds the typed ones, to be named to the counter. */
export function pisahHilang(isian: IsianHitung[], barang: Map<string, BarangTautanHitung>): { sisa: IsianHitung[]; hilang: IsianHitung[] } {
  const sisa: IsianHitung[] = [];
  const hilang: IsianHitung[] = [];
  for (const x of isian) {
    const b = barang.get(x.barang_id);
    if (b && b.satuan.some((s) => s.satuan_jual_id === x.satuan_jual_id)) sisa.push(x);
    else if (x.teks.trim() !== "") hilang.push(x);
  }
  return { sisa, hilang };
}

/** "N isian lama dihapus karena barangnya tidak ada lagi di daftar: names or codes" */
export const pesanHilang = (hilang: IsianHitung[], barang: Map<string, BarangTautanHitung>): string =>
  `${hilang.length} isian lama dihapus karena barangnya tidak ada lagi di daftar: ${hilang.map((x) => x.nama ?? barang.get(x.barang_id)?.kode ?? x.barang_id.slice(0, 8)).join(", ")}`;

const kunciTidak = (baru: string, lama: string) => `pos:hitung:tidak:${baru}|${lama}`;

/**
 * Unsent lists of OTHER links on this device for the same count, with a typed row in an area the opened link
 * covers (spec 7.6). [rev 3.12] (decision 261) The count is told by its id (`stok_opname_id` of the open answer): a
 * monthly count with a recurring title is another count; a list written without the id (an older build) is never
 * offered. A list whose send is uncertain is never offered (its rows may have arrived), nor one the counter
 * already said "Tidak" to in this tab. The caller offers nothing on a recount link (`hitung_ulang`).
 */
export function daftarTautanLain(kode: string, meta: MetaTautan): { kunci: string; simpanan: Simpanan }[] {
  const sendiri = kunciSimpanan(kode);
  const hasil: { kunci: string; simpanan: Simpanan }[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const kunci = localStorage.key(i);
      if (!kunci || !kunci.startsWith(AWALAN_DAFTAR) || kunci === sendiri) continue;
      if (sessionStorage.getItem(kunciTidak(sendiri, kunci))) continue;
      let s: Partial<Simpanan>;
      try {
        s = JSON.parse(localStorage.getItem(kunci) ?? "null") as Partial<Simpanan>;
      } catch {
        continue;
      }
      if (!s || s.versi !== 1 || !Array.isArray(s.isian) || s.kirim?.tak_pasti) continue;
      if (!meta.stok_opname_id || s.tautan?.stok_opname_id !== meta.stok_opname_id) continue;
      if (!s.isian.some((x) => x.teks.trim() !== "" && meta.area.includes(x.area))) continue;
      // [rev 3.56] its rows keep that list's own clock offsets, never this link's
      hasil.push({ kunci, simpanan: { versi: 1, isian: isianBerselisih(s.isian, s.tautan?.selisih_jam_ms), kirim: s.kirim ?? null, tautan: s.tautan } });
    }
  } catch { /* storage refused: no offer */ }
  return hasil;
}

/** A list under its storage key as it is (another link's list: the page only has its key). */
export function tulisKunci(kunci: string, s: Simpanan): void {
  try {
    localStorage.setItem(kunci, JSON.stringify(s));
  } catch { /* storage refused */ }
}
export function hapusKunci(kunci: string): void {
  try {
    localStorage.removeItem(kunci);
  } catch { /* nothing to do */ }
}

export function tolakTawaran(kode: string, kunciLama: string): void {
  try {
    sessionStorage.setItem(kunciTidak(kunciSimpanan(kode), kunciLama), "1");
  } catch { /* asked again next time */ }
}

/** The old list's rows in the new link's areas folded into `baru`: what is typed on the new link wins; rows of the
 *  old list for an item that is not on the new list are dropped (`hilang`). `sisaLama` is what stays in the old
 *  list: its rows in areas the new link does not cover. */
export function gabungDaftar(baru: IsianHitung[], lama: IsianHitung[], area: string[], barang: Map<string, BarangTautanHitung>):
  { isian: IsianHitung[]; hilang: IsianHitung[]; sisaLama: IsianHitung[] } {
  const ada = new Set(baru.filter((x) => x.teks.trim() !== "").map((x) => `${x.area}\u0000${x.barang_id}`));
  const sisaLama = lama.filter((x) => !area.includes(x.area));
  const { sisa, hilang } = pisahHilang(lama.filter((x) => area.includes(x.area) && x.teks.trim() !== ""), barang);
  const isian = [
    ...baru.filter((x) => x.teks.trim() !== "" || !sisa.some((y) => y.area === x.area && y.barang_id === x.barang_id)),
    ...sisa.filter((x) => !ada.has(`${x.area}\u0000${x.barang_id}`)),
  ];
  return { isian, hilang, sisaLama };
}
