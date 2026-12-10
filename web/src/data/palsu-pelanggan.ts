// The customer master of the fake backend (spec 4.5: simpan_pelanggan, simpan_syarat_pelanggan), written to the order and the refusals of
// `_aksi_simpan_pelanggan` and `_aksi_simpan_syarat_pelanggan` (db/migrations/0420_aksi_master.sql). [Builder decision] The fake is not the
// authority; it has no audit rows and no store locks (a refused action is rolled back by the adapter, as the database does). All data is invented.
import { KODE_POLA, PERAN_AKSI } from "@pos/kontrak";
import { type Ctx, type M, Tolak, UUID } from "./palsu-dasar.ts";
import { PELANGGAN_UMUM_ID, type TingkatHarga } from "./jenis.ts";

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
}

/** The body of one action; null when the action is not one of the customer master's. */
export function jalankanPelanggan(i: IndukPelanggan, aksi: string, c: Ctx, m: M): unknown {
  if (aksi !== "simpan_pelanggan" && aksi !== "simpan_syarat_pelanggan") return null;
  if (!PERAN_AKSI[aksi].includes(c.peran)) throw new Tolak("PERAN_TIDAK_BOLEH", { peran: c.peran, aksi });
  return aksi === "simpan_pelanggan" ? simpanPelanggan(i, c, m) : simpanSyarat(i, c, m);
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

  const pemilik = c.peran === "pemilik";
  if (baru.terimaKomisi !== (lama?.terimaKomisi ?? false) && !pemilik) throw new Tolak("UBAH_KHUSUS_PEMILIK", { kolom: "terima_komisi" });
  if (lama && !pemilik && lama.jenisNotaBiasa === "faktur_pajak" && baru.jenisNotaBiasa !== "faktur_pajak") throw new Tolak("UBAH_KHUSUS_PEMILIK", { kolom: "jenis_nota_biasa" });
  if (lama && !pemilik && (lama.terimaKomisi || baru.terimaKomisi || lama.jenisNotaBiasa === "faktur_pajak" || baru.jenisNotaBiasa === "faktur_pajak")) {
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
