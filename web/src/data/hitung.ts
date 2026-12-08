// The count-link phone page's own logic (spec 4.9, 7.6): the device secret, the link code from the address,
// the kept list (localStorage), the quantity entry rule and the shapes the two function calls speak.
// Nothing here knows about sign-in: the page is the one route served without it.
import type { DataBukaTautanHitung, DataKirimHitung, Jawaban } from "@pos/kontrak";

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

/** One typed count: the item, its area, the unit and the text as typed; `pada` is when it was last typed. */
export interface IsianHitung {
  area: string;
  barang_id: string;
  satuan_jual_id: string;
  teks: string;
  pada: string;
  /** the item's name when typed, so a later page can name an entry whose item left the list */
  nama?: string;
}

/** A send made ready: the key and the exact body stay together until an ok answer, so a resend replays (4.2). */
export interface KirimTertunda {
  kunci: string;
  waktu_kirim_ponsel: string;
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
}

export interface Simpanan {
  versi: 1;
  isian: IsianHitung[];
  kirim: KirimTertunda | null;
  tautan?: MetaTautan;
}

export const simpananKosong = (): Simpanan => ({ versi: 1, isian: [], kirim: null });

export function bacaSimpanan(kode: string): Simpanan {
  try {
    const t = localStorage.getItem(kunciSimpanan(kode));
    if (!t) return simpananKosong();
    const s = JSON.parse(t) as Partial<Simpanan>;
    if (s.versi !== 1 || !Array.isArray(s.isian)) return simpananKosong();
    return { versi: 1, isian: s.isian, kirim: s.kirim ?? null, ...(s.tautan ? { tautan: s.tautan } : {}) };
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

export type HasilQty =
  | { jenis: "kosong" }
  | { jenis: "ok"; qty: string }
  /** `pesan` is set when the text is the page's own (TITIK_RIBUAN names what to type instead) */
  | { jenis: "salah"; kode: "QTY_HARUS_BULAT" | "QTY_PECAHAN_TIDAK_VALID" | "QTY_TIDAK_VALID" | "KETIKAN_SALAH" | "TITIK_RIBUAN"; pesan?: string };

/**
 * Reads what the counter typed ([rev 3.12] decision 259):
 *   * a comma is the decimal mark; a dot followed by 1 or 2 digits at the end is one too (a phone with an English
 *     keypad has no comma); a dot followed by 3 or more digits ("1.000", "2.500", "1.0000") is refused as ambiguous
 *     (a thousands dot or decimals?) and the counter is told what to type (the digits without the dot; no example
 *     when that reads 0); a dot and a comma together, or two marks, are refused; inner spaces are refused ("1 2");
 *   * at most one decimal (rule 7.2), and a whole number when the item does not take decimals (rule 7.1:
 *     `pecahanBoleh` false, or the base quantity `qty * isi` not whole). `pecahanBoleh` undefined means the page
 *     does not know: one decimal is accepted and the server decides.
 * The answer is the text the function takes ("12.5", "0", "7").
 */
export function bacaQty(teks: string, pecahanBoleh: boolean | undefined, isi = 1): HasilQty {
  const t = teks.trim();
  if (t === "") return { jenis: "kosong" };
  const salah = (kode: "KETIKAN_SALAH" | "QTY_TIDAK_VALID" | "QTY_HARUS_BULAT" | "QTY_PECAHAN_TIDAK_VALID"): HasilQty => ({ jenis: "salah", kode });
  if (/\s/.test(t) || (t.includes(",") && t.includes("."))) return salah("KETIKAN_SALAH");
  const m = /^(\d*)(?:[.,](\d*))?$/.exec(t);
  if (!m || (m[1] === "" && !m[2])) return salah("KETIKAN_SALAH");
  const bulat = m[1]!.replace(/^0+(?=\d)/, "") || "0";
  const mentah = m[2] ?? "";
  if (t.includes(".") && mentah.length >= 3) {
    // "1.000", "1.0000": a thousands dot or decimals; the page does not guess
    const sisa = mentah.replace(/0+$/, "");
    const bacaanDesimal = pecahanBoleh !== false && sisa.length === 1 ? `, atau ${bulat},${sisa}` : "";
    const tanpaTitik = BigInt(bulat + mentah);
    const contoh = tanpaTitik === 0n ? "" : `, misalnya ${tanpaTitik}${bacaanDesimal}`;
    return { jenis: "salah", kode: "TITIK_RIBUAN", pesan: `Tulis tanpa titik ribuan${contoh}` };
  }
  const pecahan = mentah.replace(/0+$/, "");
  if (bulat.length > 11) return salah("QTY_TIDAK_VALID");
  if (pecahan.length > 1) return salah("QTY_PECAHAN_TIDAK_VALID");
  if (pecahanBoleh === false) {
    if (pecahan !== "") return salah("QTY_HARUS_BULAT");
    // the base quantity too (decision 151): qty * isi in thousandths of a unit must be whole
    const isiMili = BigInt(Math.round(isi * 1000));
    if ((BigInt(bulat) * isiMili) % 1000n !== 0n) return salah("QTY_HARUS_BULAT");
  }
  return { jenis: "ok", qty: pecahan ? `${bulat}.${pecahan}` : bulat };
}

/** The unit the page starts with: the base unit (isi 1) when the item has one, else the first. */
export const satuanAwal = (b: BarangTautanHitung): SatuanTautan | undefined => b.satuan.find((s) => s.isi === 1) ?? b.satuan[0];

/** The rows of kirim_hitung from the typed list; null when an entry is not valid yet or the list is empty. */
export function susunBaris(isian: IsianHitung[], barang: Map<string, BarangTautanHitung>): BarisKirimHitung[] | null {
  const baris: BarisKirimHitung[] = [];
  for (const x of isian) {
    const b = barang.get(x.barang_id);
    if (!b) return null;
    const isi = b.satuan.find((s) => s.satuan_jual_id === x.satuan_jual_id)?.isi ?? 1;
    const q = bacaQty(x.teks, b.pecahan_boleh, isi);
    if (q.jenis === "salah") return null;
    if (q.jenis === "ok") baris.push({ barang_id: x.barang_id, satuan_jual_id: x.satuan_jual_id, qty: q.qty, area: x.area, diketik_pada: x.pada });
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
export const pengaturanHitung: { jeda: readonly number[]; acak: () => number; tidur: (ms: number) => Promise<void> } = {
  jeda: [1000, 2000, 4000],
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
      hasil.push({ kunci, simpanan: { versi: 1, isian: s.isian, kirim: s.kirim ?? null, tautan: s.tautan } });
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
