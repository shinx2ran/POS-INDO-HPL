// The customer master of the fake backend (spec 4.5: simpan_pelanggan, simpan_syarat_pelanggan, impor_pelanggan), written to the order and the
// refusals of `_aksi_simpan_pelanggan`, `_aksi_simpan_syarat_pelanggan` and `_aksi_impor_pelanggan` (db/migrations/0420_aksi_master.sql).
// [Builder decision] The fake is not the authority; it has no audit rows and no store locks (a refused action is rolled back by the adapter,
// as the database does). Where `impor_pelanggan` is looser than the database it says so there. All data is invented.
import { KODE_POLA, PERAN_AKSI, PESAN_KODE } from "@pos/kontrak";
import { desimalTeks, sel as selCell } from "./barang-impor.ts";
import type { Sel } from "./xlsx.ts";
import { type Ctx, type M, Tolak, UUID } from "./palsu-dasar.ts";
import { PELANGGAN_UMUM_ID, type TingkatHarga, type Toko } from "./jenis.ts";

/** One customer (a global row) with its terms per store. */
export interface PelangganPalsu {
  id: string;
  kode: string;
  nama: string;
  alamat: string | null;
  telepon: string | null;
  jenis: string;
  orangBadan: string;
  jenisIdentitas: string | null;
  nomorIdentitas: string | null;
  jenisNotaBiasa: "eceran" | "faktur_pajak";
  terimaKomisi: boolean;
  catatanKasir: string | null;
  aktif: boolean;
  /** the terms in a store (syarat_pelanggan_toko); no entry = Standar and no tempo. limit and hari are null when not set. */
  syarat: Record<string, { tingkat: TingkatHarga; tempoBoleh: boolean; limit: number | null; hari: number | null }>;
}

const salah = (kolom: string, sebab?: string) => new Tolak("MUATAN_TIDAK_VALID", sebab ? { kolom, sebab } : { kolom });
/** _m_jenis: null for an absent key or a JSON null. */
const ada = (o: M, k: string) => o[k] !== undefined && o[k] !== null;

/** _m_teks: a string, trimmed, "" is null (refused when `wajib`), at most `maks` characters. */
function teks(o: M, k: string, wajib: boolean, label: string, maks: number): string | null {
  const v = o[k];
  if (v !== undefined && v !== null && typeof v !== "string") throw salah(label);
  const t = typeof v === "string" ? v.replace(/^[ \t\r\n ]+|[ \t\r\n ]+$/g, "") : "";
  if (t === "") { if (wajib) throw salah(label); return null; }
  if ([...t].length > maks) throw salah(label);
  return t;
}
function pilihan(o: M, k: string, wajib: boolean, label: string, daftar: readonly string[]): string | null {
  if (!ada(o, k)) { if (wajib) throw salah(label); return null; }
  if (typeof o[k] !== "string" || !daftar.includes(o[k] as string)) throw salah(label);
  return o[k] as string;
}
function bool(o: M, k: string, label: string, bawaan: boolean): boolean {
  if (!ada(o, k)) return bawaan;
  if (typeof o[k] !== "boolean") throw salah(label);
  return o[k] as boolean;
}
/** _m_uang / _m_int: a JSON number with an integer value in min..maks. */
function bilangan(o: M, k: string, label: string, min: number, maks: number): number | null {
  if (!ada(o, k)) return null;
  const v = o[k];
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > maks) throw salah(label);
  return v;
}
/** _id16: a 16-digit NPWP or NIK. */
const id16 = (jenis: string | null, nomor: string | null) => (jenis === "npwp" || jenis === "nik") && nomor !== null && /^[0-9]{16}$/.test(nomor);

/** The row as the answer shows it (_json_baris: the columns by their database names). */
function baris(p: PelangganPalsu): M {
  return {
    id: p.id, kode: p.kode, nama: p.nama, telepon: p.telepon, alamat: p.alamat, jenis: p.jenis, orang_badan: p.orangBadan,
    jenis_identitas: p.jenisIdentitas, nomor_identitas: p.nomorIdentitas, jenis_nota_biasa: p.jenisNotaBiasa, terima_komisi: p.terimaKomisi,
    catatan_kasir: p.catatanKasir, aktif: p.aktif,
  };
}

export interface IndukPelanggan {
  pelanggan: PelangganPalsu[];
  idBaru: (awal: string) => string;
  toko: readonly Toko[];
  /** the signed-in user's role in a store, undefined when not a member */
  peranDi: (toko: string) => string | undefined;
  /** [rev 3.54] (decision 402) a commission was ever paid to him (any store, cancelled or not) */
  dibayarKomisi: (pelangganId: string) => boolean;
  /** [rev 3.56] he has an open tempo balance in some store (absent: the adapter does not say, and nothing is refused) */
  masihBerutang?: (pelangganId: string) => boolean;
}

/** The body of one action; null when the action is not one of the customer master's. */
export function jalankanPelanggan(i: IndukPelanggan, aksi: string, c: Ctx, m: M): unknown {
  if (aksi !== "simpan_pelanggan" && aksi !== "simpan_syarat_pelanggan" && aksi !== "impor_pelanggan") return null;
  if (!PERAN_AKSI[aksi].includes(c.peran)) throw new Tolak("PERAN_TIDAK_BOLEH", { peran: c.peran, aksi });
  return aksi === "simpan_pelanggan" ? simpanPelanggan(i, c, m) : aksi === "simpan_syarat_pelanggan" ? simpanSyarat(i, c, m) : imporPelanggan(i, m);
}

function simpanPelanggan(i: IndukPelanggan, c: Ctx, m: M) {
  const p = m.pelanggan;
  if (typeof p !== "object" || p === null || Array.isArray(p)) throw salah("pelanggan");
  const o = p as M;
  let id: string | null = null;
  if (ada(o, "id")) {
    if (typeof o.id !== "string" || !UUID.test(o.id)) throw salah("pelanggan.id");
    id = o.id.toLowerCase();
  }
  if (id === PELANGGAN_UMUM_ID) throw salah("pelanggan.id", "umum");
  const lama = id === null ? null : i.pelanggan.find((x) => x.id === id) ?? null;
  let baru: PelangganPalsu;
  if (id !== null) {
    if (!lama) throw new Tolak("PELANGGAN_TIDAK_DITEMUKAN", { pelanggan_id: id });
    baru = { ...lama, syarat: lama.syarat };
    if ("kode" in o && teks(o, "kode", true, "pelanggan.kode", 20) !== lama.kode) throw salah("pelanggan.kode", "tidak_boleh_berubah");
  } else {
    const kode = teks(o, "kode", true, "pelanggan.kode", 20)!;
    if (!KODE_POLA.test(kode)) throw salah("pelanggan.kode");
    if (i.pelanggan.some((x) => x.kode.toLowerCase() === kode.toLowerCase())) throw new Tolak("KODE_SUDAH_DIPAKAI", { kode });
    baru = {
      id: i.idBaru("c9"), kode, nama: "", alamat: null, telepon: null, jenis: "", orangBadan: "", jenisIdentitas: null, nomorIdentitas: null,
      jenisNotaBiasa: "eceran", terimaKomisi: false, catatanKasir: null, aktif: true, syarat: {},
    };
  }
  const baruAda = lama !== null;
  if ("nama" in o || !baruAda) baru.nama = teks(o, "nama", true, "pelanggan.nama", 100)!;
  if ("telepon" in o) baru.telepon = teks(o, "telepon", false, "pelanggan.telepon", 40);
  if ("alamat" in o) baru.alamat = teks(o, "alamat", false, "pelanggan.alamat", 250);
  if ("jenis" in o || !baruAda) baru.jenis = pilihan(o, "jenis", true, "pelanggan.jenis", ["langganan", "tukang", "kontraktor", "internal"])!;
  if ("orang_badan" in o || !baruAda) baru.orangBadan = pilihan(o, "orang_badan", true, "pelanggan.orang_badan", ["orang_pribadi", "badan"])!;
  if ("jenis_identitas" in o) baru.jenisIdentitas = pilihan(o, "jenis_identitas", false, "pelanggan.jenis_identitas", ["npwp", "nik", "paspor", "lainnya"]);
  if ("nomor_identitas" in o) baru.nomorIdentitas = teks(o, "nomor_identitas", false, "pelanggan.nomor_identitas", 40);
  if ("jenis_nota_biasa" in o) baru.jenisNotaBiasa = (pilihan(o, "jenis_nota_biasa", false, "pelanggan.jenis_nota_biasa", ["eceran", "faktur_pajak"]) ?? "eceran") as "eceran" | "faktur_pajak";
  baru.terimaKomisi = bool(o, "terima_komisi", "pelanggan.terima_komisi", baru.terimaKomisi);
  if ("catatan_kasir" in o) baru.catatanKasir = teks(o, "catatan_kasir", false, "pelanggan.catatan_kasir", 200);
  baru.aktif = bool(o, "aktif", "pelanggan.aktif", baru.aktif);
  // [rev 3.56] a debt in any store; the answer names no store and no amount
  if (lama?.aktif && !baru.aktif && i.masihBerutang?.(lama.id)) throw new Tolak("PELANGGAN_MASIH_BERUTANG");

  const pemilik = c.peran === "pemilik";
  if (baru.terimaKomisi !== (lama?.terimaKomisi ?? false) && !pemilik) throw new Tolak("UBAH_KHUSUS_PEMILIK", { kolom: "terima_komisi" });
  if (lama && !pemilik && lama.jenisNotaBiasa === "faktur_pajak" && baru.jenisNotaBiasa !== "faktur_pajak") throw new Tolak("UBAH_KHUSUS_PEMILIK", { kolom: "jenis_nota_biasa" });
  if (lama && !pemilik && (lama.terimaKomisi || baru.terimaKomisi || lama.jenisNotaBiasa === "faktur_pajak" || baru.jenisNotaBiasa === "faktur_pajak"
    || (id16(lama.jenisIdentitas, lama.nomorIdentitas) && i.dibayarKomisi(lama.id)))) {
    const kolom: [string, keyof PelangganPalsu][] = [["jenis_identitas", "jenisIdentitas"], ["nomor_identitas", "nomorIdentitas"], ["nama", "nama"], ["orang_badan", "orangBadan"]];
    for (const [nama, kunci] of kolom) if (baru[kunci] !== lama[kunci]) throw new Tolak("UBAH_KHUSUS_PEMILIK", { kolom: nama });
  }
  if (baru.nomorIdentitas !== null && baru.jenisIdentitas === null) throw new Tolak("IDENTITAS_TIDAK_VALID", { kolom: "jenis_identitas" });
  if ((baru.jenisIdentitas === "npwp" || baru.jenisIdentitas === "nik") && !/^[0-9]{16}$/.test(baru.nomorIdentitas ?? "")) throw new Tolak("IDENTITAS_TIDAK_VALID", { kolom: "nomor_identitas" });
  if (baru.jenisNotaBiasa === "faktur_pajak") {
    if (!id16(baru.jenisIdentitas, baru.nomorIdentitas)) throw new Tolak("IDENTITAS_TIDAK_VALID", { kolom: "nomor_identitas", sebab: "faktur_pajak" });
    if ((baru.alamat ?? "").trim() === "") throw new Tolak("IDENTITAS_TIDAK_VALID", { kolom: "alamat", sebab: "faktur_pajak" });
  }
  if (baru.terimaKomisi && !id16(baru.jenisIdentitas, baru.nomorIdentitas)) throw new Tolak("IDENTITAS_TIDAK_VALID", { kolom: "terima_komisi" });

  if (lama) Object.assign(lama, baru);
  else i.pelanggan.push(baru);
  return { pelanggan: baris(lama ?? baru) };
}

/** simpan_syarat_pelanggan: the whole row of the envelope store (an absent key is the default: standar, false, null, null). */
function simpanSyarat(i: IndukPelanggan, c: Ctx, m: M) {
  if (!ada(m, "pelanggan_id") || typeof m.pelanggan_id !== "string" || !UUID.test(m.pelanggan_id)) throw salah("pelanggan_id");
  const id = m.pelanggan_id.toLowerCase();
  const p = id === PELANGGAN_UMUM_ID ? undefined : i.pelanggan.find((x) => x.id === id);
  if (!p) throw new Tolak("PELANGGAN_TIDAK_DITEMUKAN", { pelanggan_id: id });
  const tingkat = (pilihan(m, "tingkat_harga", false, "tingkat_harga", ["standar", "tukang", "langganan"]) ?? "standar") as TingkatHarga;
  const tempoBoleh = bool(m, "tempo_boleh", "tempo_boleh", false);
  const limit = bilangan(m, "limit_tempo", "limit_tempo", 0, 9_000_000_000_000);
  const hari = bilangan(m, "lama_tempo_hari", "lama_tempo_hari", 1, 365);
  p.syarat[c.toko] = { tingkat, tempoBoleh, limit, hari };
  return { syarat: { pelanggan_id: p.id, toko_id: c.toko, tingkat_harga: tingkat, tempo_boleh: tempoBoleh, limit_tempo: limit, lama_tempo_hari: hari } };
}

// ---------------------------------------------------------------- impor_pelanggan

const sel = (v: unknown) => selCell(v as Sel);
/** _sel: a cell as trimmed text; null when blank, and for anything that is not a string, number or boolean. */
const selR = (r: M, k: string): string | null => (typeof r[k] === "string" || typeof r[k] === "number" || typeof r[k] === "boolean" ? sel(r[k]) : null);
const yaTidak = (t: string | null): boolean | null => (t === null ? null : t.toLowerCase() === "ya" ? true : t.toLowerCase() === "tidak" ? false : null);
const pilih = <T extends string>(t: string | null, daftar: readonly T[]): T | null => (t === null ? null : daftar.find((x) => x === t.toLowerCase()) ?? null);
/** The Orang/Badan and Jenis nota biasa cells: runs of whitespace and underscores read as one space, without case. */
const kata = (t: string | null) => (t ?? "").replace(/[\s_]+/g, " ").toLowerCase();

interface Gabung {
  baru: PelangganPalsu;
  galat: M[];
  turun: M[];
}

/** _impor_pelanggan_gabung: one row of the file merged onto the stored customer (null for a new code): the cells' errors and the faktur/komisi downgrade. */
function gabungBaris(r: M, lama: PelangganPalsu | null, baris: number): Gabung {
  const ada = lama !== null;
  const s = selR(r, "s")!;
  const baru: PelangganPalsu = lama ? { ...lama, syarat: lama.syarat } : {
    id: "", kode: s, nama: "", alamat: null, telepon: null, jenis: "", orangBadan: "", jenisIdentitas: null, nomorIdentitas: null,
    jenisNotaBiasa: "eceran", terimaKomisi: false, catatanKasir: null, aktif: true, syarat: {},
  };
  const galat: M[] = [];
  const turun: M[] = [];
  const g = (kolom: string, kode: string, sebab?: string) => galat.push({ lembar: "Pelanggan", baris, kolom, kode, pesan: (PESAN_KODE[kode] ?? kode) + (sebab ? ` (${sebab})` : "") });
  const panjang = (t: string | null) => (t === null ? 0 : [...t].length);
  const a = selR(r, "a");
  if ((a === null && !ada) || panjang(a) > 100) g("A", "BARIS_TIDAK_VALID", "Nama");
  baru.nama = a ?? baru.nama;
  const b = selR(r, "b");
  if (typeof r.b === "number") g("B", "BARIS_TIDAK_VALID", "Telepon tersimpan sebagai angka");
  else if (panjang(b) > 40) g("B", "BARIS_TIDAK_VALID", "Telepon");
  baru.telepon = b ?? baru.telepon;
  const c = selR(r, "c");
  if (panjang(c) > 250) g("C", "BARIS_TIDAK_VALID", "Alamat");
  baru.alamat = c ?? baru.alamat;
  const d = selR(r, "d");
  const jenis = pilih(d, ["langganan", "tukang", "kontraktor", "internal"] as const);
  if ((d !== null && jenis === null) || (d === null && !ada)) g("D", "BARIS_TIDAK_VALID", "Jenis");
  baru.jenis = jenis ?? baru.jenis;
  const e = selR(r, "e");
  const ob = kata(e) === "orang pribadi" ? "orang_pribadi" : kata(e) === "badan" ? "badan" : null;
  if ((e !== null && ob === null) || (e === null && !ada)) g("E", "BARIS_TIDAK_VALID", "Orang/Badan");
  baru.orangBadan = ob ?? baru.orangBadan;
  const f = selR(r, "f");
  const ji = pilih(f, ["npwp", "nik", "paspor", "lainnya"] as const);
  if (f !== null && ji === null) g("F", "BARIS_TIDAK_VALID", "Jenis identitas");
  baru.jenisIdentitas = ji ?? baru.jenisIdentitas;
  if (typeof r.g === "number") g("G", "IDENTITAS_TIDAK_VALID", "tersimpan sebagai angka");
  baru.nomorIdentitas = selR(r, "g") ?? baru.nomorIdentitas;
  if (baru.nomorIdentitas !== null && (baru.jenisIdentitas === null || ((baru.jenisIdentitas === "npwp" || baru.jenisIdentitas === "nik") && !/^[0-9]{16}$/.test(baru.nomorIdentitas)) || panjang(baru.nomorIdentitas) > 40)) {
    g("G", "IDENTITAS_TIDAK_VALID");
  }
  const h = selR(r, "h");
  const jn = kata(h) === "eceran" ? "eceran" : kata(h) === "faktur pajak" ? "faktur_pajak" : null;
  if (h !== null && jn === null) g("H", "BARIS_TIDAK_VALID", "Jenis nota biasa");
  baru.jenisNotaBiasa = jn ?? baru.jenisNotaBiasa;
  const ik = selR(r, "i");
  const tk = yaTidak(ik);
  if (ik !== null && tk === null) g("I", "BARIS_TIDAK_VALID", "Ya atau Tidak");
  baru.terimaKomisi = tk ?? baru.terimaKomisi;
  const cr = selR(r, "r");
  if (panjang(cr) > 200) g("R", "BARIS_TIDAK_VALID", "Catatan kasir");
  baru.catatanKasir = cr ?? baru.catatanKasir;
  // the downgrade (templates note: the copy sent without identity numbers)
  if (baru.jenisNotaBiasa === "faktur_pajak" && !(id16(baru.jenisIdentitas, baru.nomorIdentitas) && (baru.alamat ?? "").trim() !== "")) {
    baru.jenisNotaBiasa = "eceran";
    turun.push({ baris, kode: s, kolom: "H", dari: "faktur_pajak", ke: "eceran" });
  }
  if (baru.terimaKomisi && !id16(baru.jenisIdentitas, baru.nomorIdentitas)) {
    baru.terimaKomisi = false;
    turun.push({ baris, kode: s, kolom: "I", dari: true, ke: false });
  }
  return { baru, galat, turun };
}

/** One store's terms of a row: the store's four columns (J-M, N-Q). A value that is null is not in the row (the stored one stays). */
interface SyaratBaris {
  tokoId: string;
  tingkat: TingkatHarga | null;
  tempoBoleh: boolean | null;
  limit: number | null;
  hari: number | null;
}

/**
 * impor_pelanggan (_aksi_impor_pelanggan): the payload checks, every row error collected (IMPOR_ADA_GALAT, nothing saved), then the apply
 * (new customers, changed fields, terms per store). [Builder decision] No store locks, no audit rows, and the "merged again at write time"
 * step is the one merge of the check (nothing runs between the two in the fake).
 */
function imporPelanggan(i: IndukPelanggan, m: M) {
  teks(m, "batch_impor", true, "batch_impor", 100);
  const daftar = m.pelanggan ?? [];
  const huruf = "abcdefghijklmnopqrs".split("");
  if (!Array.isArray(daftar) || daftar.some((e) => typeof e !== "object" || e === null || Array.isArray(e)
    || typeof (e as M).baris !== "number" || !Number.isInteger((e as M).baris) || ((e as M).baris as number) < 1 || ((e as M).baris as number) > 1_000_000
    || huruf.some((k) => typeof (e as M)[k] === "object" && (e as M)[k] !== null))) throw salah("pelanggan");
  const rows = daftar as M[];
  if (rows.some((e) => "t" in e)) throw salah("pelanggan.t");

  const pemilik = new Set(i.toko.filter((t) => i.peranDi(t.id) === "pemilik").map((t) => t.id));
  const galat: M[] = [];
  const g = (baris: number, kolom: string, kode: string, sebab?: string) =>
    galat.push({ lembar: "Pelanggan", baris, kolom, kode, pesan: (PESAN_KODE[kode] ?? kode) + (sebab ? ` (${sebab})` : "") });

  // 1. check every row and plan the merge
  interface Rencana { baris: number; kunci: string; kode: string; baru: PelangganPalsu; lama: PelangganPalsu | null; syarat: SyaratBaris[] }
  const rencana: Rencana[] = [];
  const dilihat = new Set<string>();
  const turun: M[] = [];
  for (const r of rows) {
    const baris = r.baris as number;
    if (huruf.every((k) => selR(r, k) === null)) continue;
    const s = selR(r, "s");
    const a = selR(r, "a");
    if ((s ?? "").toUpperCase().startsWith("CONTOH") || (a ?? "").toUpperCase().startsWith("CONTOH") || (selR(r, "r") ?? "").includes("CONTOH - hapus")) {
      g(baris, (s ?? "").toUpperCase().startsWith("CONTOH") ? "S" : (a ?? "").toUpperCase().startsWith("CONTOH") ? "A" : "R", "BARIS_CONTOH");
      continue;
    }
    if (s === null || !KODE_POLA.test(s) || s.toLowerCase() === "umum") { g(baris, "S", "BARIS_TIDAK_VALID", "Kode pelanggan"); continue; }
    const kunci = s.toLowerCase();
    if (dilihat.has(kunci)) { g(baris, "S", "KODE_SUDAH_DIPAKAI", "dua kali di berkas"); continue; }
    dilihat.add(kunci);
    const lama = i.pelanggan.find((x) => x.kode.toLowerCase() === kunci) ?? null;
    const gb = gabungBaris(r, lama, baris);
    galat.push(...gb.galat);
    turun.push(...gb.turun);
    // terms per store
    const syarat: SyaratBaris[] = [];
    for (const [kodeToko, kolom] of [["CV", ["j", "k", "l", "m"]], ["TOKO2", ["n", "o", "p", "q"]]] as const) {
      if (kolom.every((k) => selR(r, k) === null)) continue;
      const huruf0 = kolom[0].toUpperCase();
      const toko = i.toko.find((t) => t.kode === kodeToko);
      if (!toko) { g(baris, huruf0, "TOKO_TIDAK_DIKENAL", kodeToko); continue; }
      if (!pemilik.has(toko.id)) { g(baris, huruf0, "PERAN_TIDAK_BOLEH"); continue; }
      const t = selR(r, kolom[0]);
      const tingkat = pilih(t, ["standar", "tukang", "langganan"] as const);
      if (t !== null && tingkat === null) g(baris, huruf0, "BARIS_TIDAK_VALID", "Tingkat harga");
      const tbT = selR(r, kolom[1]);
      const tb = yaTidak(tbT);
      if (tbT !== null && tb === null) g(baris, kolom[1].toUpperCase(), "BARIS_TIDAK_VALID", "Ya atau Tidak");
      const limit = desimalTeks(r[kolom[2]] as Sel, 0, 0, 9_000_000_000_000);
      if (selR(r, kolom[2]) !== null && limit === null) g(baris, kolom[2].toUpperCase(), "BARIS_TIDAK_VALID", "Limit bilangan bulat");
      const hari = desimalTeks(r[kolom[3]] as Sel, 0, 1, 365);
      if (selR(r, kolom[3]) !== null && hari === null) g(baris, kolom[3].toUpperCase(), "BARIS_TIDAK_VALID", "Lama tempo 1-365 hari");
      syarat.push({ tokoId: toko.id, tingkat, tempoBoleh: tb, limit, hari });
    }
    rencana.push({ baris, kunci, kode: s, baru: gb.baru, lama, syarat });
  }
  if (galat.length) {
    throw new Tolak("IMPOR_ADA_GALAT", {
      baris: galat.sort((x, y) => Number(x.baris) - Number(y.baris) || (String(x.kolom) < String(y.kolom) ? -1 : String(x.kolom) > String(y.kolom) ? 1 : 0)),
    });
  }

  // 2. apply
  let baruN = 0, ubahN = 0, syaratBaru = 0, syaratUbah = 0;
  const sama = (x: PelangganPalsu, y: PelangganPalsu) => (["nama", "telepon", "alamat", "jenis", "orangBadan", "jenisIdentitas", "nomorIdentitas", "jenisNotaBiasa", "terimaKomisi", "catatanKasir"] as const)
    .every((k) => x[k] === y[k]);
  for (const p of rencana) {
    let kini: PelangganPalsu;
    if (!p.lama) {
      kini = { ...p.baru, id: i.idBaru("c9"), aktif: true, syarat: {} };
      i.pelanggan.push(kini);
      baruN += 1;
    } else {
      kini = p.lama;
      if (!sama(p.baru, p.lama)) {
        Object.assign(kini, { nama: p.baru.nama, telepon: p.baru.telepon, alamat: p.baru.alamat, jenis: p.baru.jenis, orangBadan: p.baru.orangBadan,
          jenisIdentitas: p.baru.jenisIdentitas, nomorIdentitas: p.baru.nomorIdentitas, jenisNotaBiasa: p.baru.jenisNotaBiasa, terimaKomisi: p.baru.terimaKomisi,
          catatanKasir: p.baru.catatanKasir });
        ubahN += 1;
      }
    }
    for (const x of p.syarat) {
      const st = kini.syarat[x.tokoId];
      const sb = { tingkat: x.tingkat ?? st?.tingkat ?? "standar", tempoBoleh: x.tempoBoleh ?? st?.tempoBoleh ?? false, limit: x.limit ?? st?.limit ?? null, hari: x.hari ?? st?.hari ?? null };
      if (!st) { kini.syarat[x.tokoId] = sb; syaratBaru += 1; }
      else if (sb.tingkat !== st.tingkat || sb.tempoBoleh !== st.tempoBoleh || sb.limit !== st.limit || sb.hari !== st.hari) { kini.syarat[x.tokoId] = sb; syaratUbah += 1; }
    }
  }
  return { laporan: { pelanggan_baru: baruN, pelanggan_diubah: ubahN, syarat_baru: syaratBaru, syarat_diubah: syaratUbah, diturunkan: turun, peringatan: [] } };
}
