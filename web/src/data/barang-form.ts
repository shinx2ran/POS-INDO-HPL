// The owner's item form and price grid (Barang screen, spec 2.3.7 and 4.5): what the form holds, the checks the device makes before anything is
// sent, and the exact payloads of simpan_barang and ubah_harga. [Builder decision] The database decides (it refuses what is wrong with a code);
// these checks only keep an obviously wrong request from leaving the device and say, in the spec's own words (PESAN_KODE), what is wrong.
//   * simpan_barang: a new item sends every field it has; an existing item sends ONLY what changed (`merek` left out when unchanged, null when
//     cleared, as the action reads it), and only the units that are new or changed. Cost is never in the payload (decision 289).
//   * ubah_harga: only the cells that changed; an emptied cell is null (the tier is withdrawn), and a unit's Standar can never be emptied.
import { KODE_POLA, PESAN_KODE } from "@pos/kontrak";
import type { BarisKatalog, TingkatHarga } from "./jenis.ts";
import { rupiah } from "./waktu.ts";

type M = Record<string, unknown>;

// ---------------------------------------------------------------- the item form

/** One selling unit in the form. An existing unit keeps its id and its name (the action never renames a unit). */
export interface SatuanForm {
  /** a key for the row in the list (the unit's id, or a new one for a row that is not saved yet) */
  kunci: string;
  id: string | null;
  satuan: string;
  /** the isi as the owner types it ("12", "0,5") */
  isi: string;
  aktif: boolean;
  /** an existing unit as loaded: what to compare with */
  awal: { isi: string; aktif: boolean } | null;
}

/** The item as loaded (an existing item), to find what changed. */
export interface AwalBarang {
  nama: string;
  kategori: string;
  merek: string | null;
  satuanDasar: string;
  stokMinimum: string;
  pecahan: boolean | null;
  aktif: boolean;
}

export const SUPPLIER_KOSONGKAN = "__kosong";

export interface FormBarang {
  /** null: a new item */
  id: string | null;
  kode: string;
  nama: string;
  kategori: string;
  merek: string;
  satuanDasar: string;
  /** whole units as digits, "" = none */
  stokMinimum: string;
  /** "" = unchanged (an existing item) or none (a new one); SUPPLIER_KOSONGKAN = clear the supplier; else a supplier id */
  supplier: string;
  /** null: not chosen (a new item then follows the action's default: Ya for the base unit meter) */
  pecahan: boolean | null;
  aktif: boolean;
  /**
   * The catalogue only has the COMBINED flag of a unit (the item's flag AND the unit's own). With no active row left, the item's own flag and
   * each unit's own flag are not known: `aktif` and the units' flags are then placeholders that are never sent, and the form offers only
   * "Aktifkan lagi" (`aktifkanLagi`).
   */
  aktifTidakPasti: boolean;
  /**
   * [rev 3.56] "Aktifkan lagi" is ticked (only with `aktifTidakPasti`): the item is sent active, and EVERY stored unit is sent with the flag the
   * form shows, so that what is active afterwards is exactly what the owner ticked. Set with aturAktifkanLagi.
   */
  aktifkanLagi: boolean;
  satuan: SatuanForm[];
  /** the item as loaded; null for a new item */
  awal: AwalBarang | null;
}

let urut = 0;
export const kunciSatuanBaru = () => `baru-${++urut}`;

/** "12.000" -> "12", "0.500" -> "0.5": a quantity text without trailing zeros, with a point (the payload's form). */
export function isiRapi(q: string): string {
  const [u, p = ""] = q.split(".");
  const pp = p.replace(/0+$/, "");
  return pp ? `${u}.${pp}` : (u ?? "");
}
/** What the owner typed in an Isi box ("12", "0,5") -> the payload form, or null when it is not a quantity above 0 with at most 3 decimals. */
export function isiMasukan(s: string): string | null {
  const t = s.trim().replace(",", ".");
  if (!/^[0-9]{1,11}(\.[0-9]{1,3})?$/.test(t)) return null;
  const r = isiRapi(t);
  return Number(r) > 0 ? r : null;
}
/** An isi for the box: the comma as decimal mark, no trailing zeros. */
export const isiTampil = (q: string): string => isiRapi(q).replace(".", ",");

/** stok_minimum as the box shows it: whole units, "5.000" -> "5", none -> "". */
const stokTampil = (q: string | null): string => (q === null ? "" : (q.split(".")[0] ?? ""));

/** An empty form for a new item: the first unit is the base unit (its name follows "Satuan dasar", its isi is 1). */
export function formBaru(): FormBarang {
  return {
    id: null, kode: "", nama: "", kategori: "", merek: "", satuanDasar: "", stokMinimum: "", supplier: "", pecahan: null, aktif: true, aktifTidakPasti: false, aktifkanLagi: false,
    satuan: [{ kunci: kunciSatuanBaru(), id: null, satuan: "", isi: "1", aktif: true, awal: null }], awal: null,
  };
}

/** The form of an existing item, from its rows of the catalogue copy (one per unit, inactive ones too). */
export function formDari(rows: readonly BarisKatalog[]): FormBarang {
  const urutan = [...rows].sort((a, b) => a.urutan - b.urutan);
  const r = urutan[0]!;
  // one active row proves the item and that unit are active (the row's flag is item AND unit); the other units of the item are then off by themselves.
  // No active row: either the item or all its units are off, and the catalogue cannot say which.
  const aktif = rows.some((x) => x.aktif);
  const awal: AwalBarang = {
    nama: r.nama, kategori: r.kategori ?? "", merek: r.merek ?? null, satuanDasar: r.satuanDasar, stokMinimum: stokTampil(r.stokMinimum), pecahan: r.qtyPecahanBoleh, aktif,
  };
  return {
    id: r.barangId, kode: r.kode, nama: awal.nama, kategori: awal.kategori, merek: awal.merek ?? "", satuanDasar: awal.satuanDasar, stokMinimum: awal.stokMinimum,
    supplier: "", pecahan: awal.pecahan, aktif, aktifTidakPasti: !aktif, aktifkanLagi: false,
    satuan: urutan.map((x) => ({ kunci: x.satuanJualId, id: x.satuanJualId, satuan: x.satuan, isi: isiTampil(x.isi), aktif: x.aktif, awal: { isi: isiRapi(x.isi), aktif: x.aktif } })),
    awal,
  };
}

/**
 * [rev 3.56] The form with "Aktifkan lagi" ticked or not. An item's only unit is ticked with it; of several, which ones were on is not known, so
 * the owner ticks them. Taken back, the stored units' flags are placeholders again.
 */
export function aturAktifkanLagi(f: FormBarang, ya: boolean): FormBarang {
  const satu = f.satuan.filter((s) => s.id !== null).length === 1;
  return { ...f, aktifkanLagi: ya, satuan: f.satuan.map((s) => (s.id === null ? s : { ...s, aktif: ya && satu })) };
}

const rapiTeks = (s: string) => s.replace(/^[ \t\r\n ]+|[ \t\r\n ]+$/g, "");
const panjang = (s: string) => [...s].length;

export interface HasilMuatan {
  /** the payload to send, null when there is nothing to send or something is wrong */
  muatan: M | null;
  /** a sentence for the owner when `muatan` is null */
  masalah: string | null;
}

/**
 * The simpan_barang payload of the form, or the sentence saying what is wrong. An existing item sends only what changed (and says
 * "Tidak ada yang berubah" when nothing did); a new item sends all it has.
 */
export function muatanSimpan(f: FormBarang): HasilMuatan {
  const gagal = (masalah: string): HasilMuatan => ({ muatan: null, masalah });
  const baru = f.id === null;
  const kode = rapiTeks(f.kode);
  const nama = rapiTeks(f.nama);
  const kategori = rapiTeks(f.kategori);
  const merek = rapiTeks(f.merek);
  const dasar = rapiTeks(f.satuanDasar).toLowerCase();
  if (baru && (kode === "" || !KODE_POLA.test(kode))) return gagal("Kode barang wajib: 1 sampai 20 karakter, tanpa spasi");
  if (nama === "" || panjang(nama) > 100) return gagal("Nama barang wajib, paling banyak 100 karakter");
  if (kategori === "" || panjang(kategori) > 40) return gagal("Kategori wajib, paling banyak 40 karakter");
  if (panjang(merek) > 40) return gagal("Merek paling banyak 40 karakter");
  if (dasar === "" || panjang(dasar) > 20) return gagal("Satuan dasar wajib, paling banyak 20 karakter");
  if (f.stokMinimum !== "" && !/^[0-9]{1,11}$/.test(f.stokMinimum)) return gagal("Stok minimum: bilangan bulat, 0 atau lebih");

  // the units: the new item's first row IS the base unit
  const satuan = f.satuan.map((s, i) => (baru && i === 0 ? { ...s, satuan: dasar, isi: "1" } : s));
  const nama2 = new Set<string>();
  const dikirim: M[] = [];
  for (const s of satuan) {
    const sn = rapiTeks(s.satuan).toLowerCase();
    if (sn === "" || panjang(sn) > 20) return gagal("Setiap satuan jual perlu nama, paling banyak 20 karakter");
    if (nama2.has(sn)) return gagal(`Satuan "${sn}" tertulis dua kali`);
    nama2.add(sn);
    const isi = isiMasukan(s.isi);
    if (isi === null) return gagal(`Isi satuan "${sn}": angka lebih dari 0, paling banyak 3 desimal`);
    if (sn === dasar && isi !== "1") return gagal(PESAN_KODE.SATUAN_DASAR_WAJIB_ISI_1!);
    if (s.id === null) { dikirim.push({ id: null, satuan: sn, isi, ...(s.aktif ? {} : { aktif: false }) }); continue; }
    const a = s.awal!;
    const sama = Number(isi) === Number(a.isi) && s.aktif === a.aktif;
    if (f.aktifkanLagi) dikirim.push({ id: s.id, satuan: sn, isi, aktif: s.aktif });
    else if (!sama) dikirim.push({ id: s.id, satuan: sn, isi, ...(s.aktif === a.aktif ? {} : { aktif: s.aktif }) });
  }
  if (f.aktifkanLagi && !satuan.some((s) => s.aktif)) return gagal("Centang paling sedikit satu satuan yang dijual lagi");
  if (baru && dikirim.length === 0) return gagal("Barang baru perlu satuan jual");

  const barang: M = { id: f.id };
  if (baru) {
    Object.assign(barang, { kode, nama, kategori, satuan_dasar: dasar });
    if (merek !== "") barang.merek = merek;
    if (f.stokMinimum !== "") barang.stok_minimum = f.stokMinimum;
    if (f.supplier !== "" && f.supplier !== SUPPLIER_KOSONGKAN) barang.supplier_utama_id = f.supplier;
    if (f.pecahan !== null) barang.qty_pecahan_boleh = f.pecahan;
    if (!f.aktif) barang.aktif = false;
  } else {
    const a = f.awal!;
    if (nama !== a.nama) barang.nama = nama;
    if (kategori !== a.kategori) barang.kategori = kategori;
    // merek: left out when unchanged, null when cleared
    const mAwal = a.merek ?? null;
    const mBaru = merek === "" ? null : merek;
    if (mBaru !== mAwal) barang.merek = mBaru;
    if (dasar !== a.satuanDasar) barang.satuan_dasar = dasar;
    if (f.stokMinimum !== a.stokMinimum) barang.stok_minimum = f.stokMinimum === "" ? null : f.stokMinimum;
    if (f.supplier === SUPPLIER_KOSONGKAN) barang.supplier_utama_id = null;
    else if (f.supplier !== "") barang.supplier_utama_id = f.supplier;
    if (f.pecahan !== null && f.pecahan !== a.pecahan) barang.qty_pecahan_boleh = f.pecahan;
    if (f.aktifkanLagi) barang.aktif = true;
    else if (f.aktif !== a.aktif) barang.aktif = f.aktif;
    if (Object.keys(barang).length === 1 && dikirim.length === 0) return gagal("Tidak ada yang berubah");
  }
  const muatan: M = { versi: 1, barang };
  if (dikirim.length) muatan.satuan = dikirim;
  return { muatan, masalah: null };
}

// ---------------------------------------------------------------- the price grid

export const TINGKAT: readonly { kunci: TingkatHarga; nama: string }[] = [
  { kunci: "standar", nama: "Standar" },
  { kunci: "tukang", nama: "Tukang" },
  { kunci: "langganan", nama: "Langganan" },
];

/** One selling unit of the grid with its prices as loaded (null: no price in that tier). */
export interface SatuanHarga {
  satuanJualId: string;
  satuan: string;
  isi: string;
  aktif: boolean;
  lama: Record<TingkatHarga, number | null>;
}

/** The units of an item for the grid, from the rows of the catalogue copy. */
export function satuanHargaDari(rows: readonly BarisKatalog[]): SatuanHarga[] {
  return [...rows].sort((a, b) => a.urutan - b.urutan).map((x) => ({
    satuanJualId: x.satuanJualId, satuan: x.satuan, isi: x.isi, aktif: x.aktif,
    lama: { standar: x.hargaStandar, tukang: x.hargaTukang, langganan: x.hargaLangganan },
  }));
}

/** The key of a cell in the grid's text map. */
export const kunciSel = (satuanJualId: string, tingkat: TingkatHarga) => `${satuanJualId}/${tingkat}`;
const MAKS_HARGA = 9_000_000_000_000;

/** An amount as typed: digits only, or dot-separated thousands (the first group 1-3 digits, every later group exactly 3); no leading zero. */
const POLA_HARGA = /^(?:rp\.?\s*)?(0|[1-9][0-9]*|[1-9][0-9]{0,2}(?:\.[0-9]{3})+)$/i;
/** The hint of a price of 0. */
export const PESAN_HARGA_NOL = "Harga harus lebih dari 0. Kosongkan untuk mencabut harga.";

/**
 * What is in a price cell: a price (whole rupiah: "190000", "190.000", with an optional "Rp" in front), null when empty (the tier is withdrawn),
 * "nol" for 0, or "salah" for anything else (commas, decimals, a minus, letters, "Rp" or "." alone, grouping that is not thousands, a leading zero,
 * more than the limit). What is read here is the number that is shown in the confirmation and sent.
 */
export function bacaHarga(teks: string): number | null | "salah" | "nol" {
  const t = teks.trim();
  if (t === "") return null;
  const m = POLA_HARGA.exec(t);
  if (!m) return "salah";
  const digit = m[1]!.replace(/\./g, "");
  if (digit.length > 13) return "salah";
  const n = Number(digit);
  if (n > MAKS_HARGA) return "salah";
  return n === 0 ? "nol" : n;
}

/** The text a price cell starts with. */
export const teksHarga = (n: number | null): string => (n === null ? "" : n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, "."));

export interface PerubahanHarga {
  satuanJualId: string;
  satuan: string;
  tingkat: TingkatHarga;
  lama: number | null;
  /** null: the tier is withdrawn */
  baru: number | null;
  /** the current price (`lama`) is not the one the grid showed when it opened: another device or an import changed it meanwhile */
  diubahLuar?: boolean;
}

/** The grid's units with the CURRENT prices: a unit that was active when the grid opened and is now gone or off is dropped (and named). */
function satuanSekarang(dibuka: readonly SatuanHarga[], kini: readonly SatuanHarga[]): { satuan: SatuanHarga[]; dibuang: string[] } {
  const peta = new Map(kini.map((s) => [s.satuanJualId, s]));
  const satuan: SatuanHarga[] = [];
  const dibuang: string[] = [];
  for (const s of dibuka) {
    const c = peta.get(s.satuanJualId);
    if (!c || (s.aktif && !c.aktif)) dibuang.push(s.satuan);
    else satuan.push(c);
  }
  return { satuan, dibuang };
}

/** A cell is edited when its text reads as another price than the one the grid showed when it opened (a blur writes the unchanged text too). */
function disunting(t: string | undefined, dibuka: number | null): boolean {
  if (t === undefined) return false;
  const v = bacaHarga(t);
  return v !== dibuka;
}

/**
 * The grid after the catalogue was refreshed: the units with their current prices, and the text map without the cells of dropped units and
 * without the cells that were not edited (they show the current price).
 */
export function rapikanGrid(dibuka: readonly SatuanHarga[], kini: readonly SatuanHarga[], teks: Readonly<Record<string, string>>): { satuan: SatuanHarga[]; teks: Record<string, string>; dibuang: string[] } {
  const { satuan, dibuang } = satuanSekarang(dibuka, kini);
  const baru: Record<string, string> = {};
  for (const s of satuan) {
    const awal = dibuka.find((x) => x.satuanJualId === s.satuanJualId)!;
    for (const t of TINGKAT) {
      const k = kunciSel(s.satuanJualId, t.kunci);
      if (disunting(teks[k], awal.lama[t.kunci])) baru[k] = teks[k]!;
    }
  }
  return { satuan, teks: baru, dibuang };
}

/**
 * The changed cells of the grid, in the grid's order (unit by unit, Standar, Tukang, Langganan), or the sentence saying what is wrong.
 * `satuan` holds the prices as they are NOW; `dibuka` the prices the grid showed when it opened (default: the same). Only edited cells are compared,
 * against the current price; an edited cell whose current price is not the one that was shown is marked `diubahLuar`.
 */
export function hitungPerubahan(satuan: readonly SatuanHarga[], teks: Readonly<Record<string, string>>, dibuka: readonly SatuanHarga[] = satuan): { perubahan: PerubahanHarga[]; masalah: string | null; dibuang: string[] } {
  const perubahan: PerubahanHarga[] = [];
  const { satuan: ada, dibuang } = satuanSekarang(dibuka, satuan);
  for (const s of ada) {
    const awal = dibuka.find((x) => x.satuanJualId === s.satuanJualId)!;
    const sesudah: Record<TingkatHarga, number | null> = { ...s.lama };
    for (const t of TINGKAT) {
      const teksSel = teks[kunciSel(s.satuanJualId, t.kunci)];
      const v = teksSel === undefined ? awal.lama[t.kunci] : bacaHarga(teksSel);
      if (v === "salah") return { perubahan: [], masalah: `Harga ${t.nama} ${s.satuan}: rupiah bulat, angka saja (paling banyak Rp 9.000.000.000.000)`, dibuang: [] };
      if (v === "nol") return { perubahan: [], masalah: `Harga ${t.nama} ${s.satuan}: ${PESAN_HARGA_NOL}`, dibuang: [] };
      if (v === awal.lama[t.kunci]) continue;       // not edited: never sent, the current price stays
      sesudah[t.kunci] = v;
      if (v !== s.lama[t.kunci]) {
        perubahan.push({ satuanJualId: s.satuanJualId, satuan: s.satuan, tingkat: t.kunci, lama: s.lama[t.kunci], baru: v, ...(s.lama[t.kunci] !== awal.lama[t.kunci] ? { diubahLuar: true } : {}) });
      }
    }
    // the action refuses a unit that ends without a Standar price (a tier price cannot be a unit's only price)
    if (perubahan.some((p) => p.satuanJualId === s.satuanJualId) && sesudah.standar === null) {
      return { perubahan: [], masalah: `${PESAN_KODE.HARGA_STANDAR_WAJIB!} (satuan ${s.satuan})`, dibuang: [] };
    }
  }
  return { perubahan, masalah: null, dibuang };
}

const namaTingkat = (t: TingkatHarga) => TINGKAT.find((x) => x.kunci === t)!.nama;
const uang = (n: number | null) => (n === null ? "–" : rupiah(n));

/** One line of the confirmation list: "Standar · lembar: Rp 250.000 → Rp 260.000" ("dicabut" when the tier is withdrawn). */
export function barisKonfirmasi(p: PerubahanHarga): string {
  return `${namaTingkat(p.tingkat)} · ${p.satuan}: ${uang(p.lama)} → ${p.baru === null ? "dicabut" : rupiah(p.baru)}`;
}

/** The ubah_harga payload: only the changed cells. */
export function muatanHarga(perubahan: readonly PerubahanHarga[]): M {
  return { versi: 1, harga: perubahan.map((p) => ({ satuan_jual_id: p.satuanJualId, tingkat: p.tingkat, harga: p.baru })) };
}
