// The fake backend's settings actions (db/migrations/0420_aksi_master.sql): the payload readers of simpan_toko as the database's _m_* readers
// (0010_dasar.sql) take them, the store fields SiapaSaya does not carry, and tambah_pengaturan_pajak. All data is invented.
// [Builder decision] The fake's sales keep their own tax constants (palsu.ts PAJAK): a row added here shows in the Pengaturan pajak list and in the
// purchase total (palsu-beli.ts), not in the fake's sales.
import type { PengaturanPajakBaris, PengaturanTokoBaris } from "./jenis.ts";
import { type Ctx, type M, Tolak } from "./palsu-dasar.ts";

/** The store fields only PengaturanToko reads (SiapaSaya's Toko has the others). */
export type TokoLain = Pick<PengaturanTokoBaris, "npwp" | "alamat" | "telepon" | "rekeningBank" | "awalanNota" | "modalAwalDefault" | "batasPersetujuanSenior" | "batasKasKeluarBebas" | "diubahPada">;

const tolakKolom = (kolom: string): never => { throw new Tolak("MUATAN_TIDAK_VALID", { kolom }); };
/** _m_jenis: the JSON type at m[k], null when absent or JSON null */
const jenis = (m: M, k: string): string | null => {
  const v = m[k];
  return v === undefined || v === null ? null : Array.isArray(v) ? "array" : typeof v;
};
const panjang = (s: string) => [...s].length;

/** _m_teks: a string, trimmed of spaces (btrim); '' is null (refused when wajib); at most maks characters. */
export function bacaTeks(m: M, k: string, wajib: boolean, maks: number): string | null {
  const j = jenis(m, k);
  if (j !== null && j !== "string") tolakKolom(k);
  const t = j === null ? "" : (m[k] as string).replace(/^ +| +$/g, "");
  if (t === "") {
    if (wajib) tolakKolom(k);
    return null;
  }
  if (panjang(t) > maks) tolakKolom(k);
  return t;
}

/** _m_uang / _m_int: a JSON number with an integer value, min..maks (null when absent and not wajib). */
export function bacaAngka(m: M, k: string, wajib: boolean, min: number, maks: number): number | null {
  const j = jenis(m, k);
  if (j === null) {
    if (wajib) tolakKolom(k);
    return null;
  }
  const v = m[k];
  if (j !== "number" || !Number.isInteger(v) || (v as number) < min || (v as number) > maks) tolakKolom(k);
  return v as number;
}

/** _m_pilihan: a string equal to one of the choices. */
export function bacaPilihan<T extends string>(m: M, k: string, wajib: boolean, pilihan: readonly T[]): T | null {
  const j = jenis(m, k);
  if (j === null) {
    if (wajib) tolakKolom(k);
    return null;
  }
  if (j !== "string" || !(pilihan as readonly string[]).includes(m[k] as string)) tolakKolom(k);
  return m[k] as T;
}

/** _m_bool: a JSON boolean; absent gives the default. */
export function bacaBool(m: M, k: string, bawaan: boolean): boolean {
  const j = jenis(m, k);
  if (j === null) return bawaan;
  if (j !== "boolean") tolakKolom(k);
  return m[k] as boolean;
}

/** _m_tanggal: a string YYYY-MM-DD that is a real calendar date. */
export function bacaTanggal(m: M, k: string): string {
  const j = jenis(m, k);
  if (j === null || j !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(m[k] as string)) return tolakKolom(k);
  const t = m[k] as string;
  const d = new Date(`${t}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== t) tolakKolom(k);
  return t;
}

/** The other fields of simpan_toko this fake stores beyond SiapaSaya's Toko: read, checked as the database checks them (0420 _aksi_simpan_toko, 0040 _cek_toko). */
export function bacaTokoLain(m: M, lama: TokoLain, waktu: string): TokoLain {
  const baru = { ...lama };
  if ("npwp" in m) {
    baru.npwp = bacaTeks(m, "npwp", false, 16);
    if (baru.npwp !== null && !/^[0-9]{16}$/.test(baru.npwp)) tolakKolom("npwp");
  }
  if ("alamat" in m) baru.alamat = bacaTeks(m, "alamat", false, 250);
  if ("telepon" in m) baru.telepon = bacaTeks(m, "telepon", false, 40);
  if ("rekening_bank" in m) baru.rekeningBank = bacaTeks(m, "rekening_bank", false, 200);
  if ("modal_awal_default" in m) baru.modalAwalDefault = bacaAngka(m, "modal_awal_default", true, 0, 100_000_000)!;
  if ("batas_persetujuan_senior" in m) baru.batasPersetujuanSenior = bacaAngka(m, "batas_persetujuan_senior", true, 0, 9_000_000_000_000)!;
  if ("batas_kas_keluar_bebas" in m) baru.batasKasKeluarBebas = bacaAngka(m, "batas_kas_keluar_bebas", true, 0, 9_000_000_000_000)!;
  baru.diubahPada = waktu;
  return baru;
}

/** The part of a settings row simpan_toko changes in SiapaSaya's Toko: the name fields, the limits, the switches. */
export interface BagianToko {
  nama: string;
  namaNota: string;
  batasDiskonBebas: number;
  batasDiskonBebasPersen: number;
  batasOngkirBebas: number;
  ongkirCepat: number;
  stokMinus: "peringatan" | "blokir";
  kunciLayarMenit: number;
  bayarCampurBoleh: boolean;
  transferAktif: boolean;
  tempoAktif: boolean;
  laporanPemilikSaja: boolean;
  pembelianOlehSenior: boolean;
  /** [rev 3.47] (decision 329) */
  adminPenuh: boolean;
}

export function bacaBagianToko(m: M, lama: BagianToko): BagianToko {
  const b = { ...lama };
  if ("nama" in m) b.nama = bacaTeks(m, "nama", true, 100)!;
  if ("nama_nota" in m) b.namaNota = bacaTeks(m, "nama_nota", true, 100)!;
  if ("batas_diskon_bebas" in m) b.batasDiskonBebas = bacaAngka(m, "batas_diskon_bebas", true, 0, 9_000_000_000_000)!;
  if ("batas_diskon_bebas_persen" in m) b.batasDiskonBebasPersen = bacaAngka(m, "batas_diskon_bebas_persen", true, 0, 100)!;
  if ("batas_ongkir_bebas" in m) b.batasOngkirBebas = bacaAngka(m, "batas_ongkir_bebas", true, 0, 100_000_000)!;
  if ("ongkir_cepat" in m) b.ongkirCepat = bacaAngka(m, "ongkir_cepat", true, 0, 100_000_000)!;
  if ("stok_minus" in m) b.stokMinus = bacaPilihan(m, "stok_minus", true, ["peringatan", "blokir"] as const)!;
  if ("kunci_layar_menit" in m) b.kunciLayarMenit = bacaAngka(m, "kunci_layar_menit", true, 1, 60)!;
  b.bayarCampurBoleh = bacaBool(m, "bayar_campur_boleh", lama.bayarCampurBoleh);
  b.transferAktif = bacaBool(m, "transfer_aktif", lama.transferAktif);
  b.tempoAktif = bacaBool(m, "tempo_aktif", lama.tempoAktif);
  b.laporanPemilikSaja = bacaBool(m, "laporan_pemilik_saja", lama.laporanPemilikSaja);
  b.pembelianOlehSenior = bacaBool(m, "pembelian_oleh_senior", lama.pembelianOlehSenior);
  b.adminPenuh = bacaBool(m, "admin_penuh", lama.adminPenuh);   // [rev 3.47] decision 329
  return b;
}

/**
 * tambah_pengaturan_pajak (_aksi_tambah_pengaturan_pajak): the payload is read in the database's order (the date, back-dating, pkp, each
 * parameter with its default when absent, the note), the date is judged last (TANGGAL_BERLAKU_LAMPAU), then the row is added; a refusal adds nothing.
 */
export function tambahPengaturanPajak(
  pajak: Record<string, PengaturanPajakBaris[]>, idBaru: () => string, c: Ctx, m: M,
): { pengaturan_pajak: Record<string, unknown> } {
  if (c.peran !== "pemilik") throw new Tolak("PERAN_TIDAK_BOLEH", { aksi: "tambah_pengaturan_pajak", peran: c.peran });
  const berlakuMulai = bacaTanggal(m, "berlaku_mulai");
  if (bacaBool(m, "berlaku_surut", false)) throw new Tolak("PERSETUJUAN_BELUM_DIDUKUNG", { kolom: "berlaku_surut" });
  if (jenis(m, "pkp") === null) tolakKolom("pkp");
  const pkp = bacaBool(m, "pkp", false);
  const tarif = bacaAngka(m, "tarif_ppn_bp", false, 0, 10000) ?? 1200;
  const pembilang = bacaAngka(m, "dpp_pembilang", false, 1, 1000) ?? 11;
  const penyebut = bacaAngka(m, "dpp_penyebut", false, 1, 1000) ?? 12;
  if (penyebut < pembilang) tolakKolom("dpp_penyebut");
  if (!bacaBool(m, "harga_termasuk_ppn", true)) throw new Tolak("PENGATURAN_PAJAK_TIDAK_DIDUKUNG", { kolom: "harga_termasuk_ppn" });
  const pembulatan = bacaPilihan(m, "aturan_pembulatan", false, ["urutan_coretax", "urutan_brief"] as const) ?? "urutan_coretax";
  const dasarFaktur = bacaPilihan(m, "dasar_ppn_faktur", false, ["per_baris", "total"] as const) ?? "per_baris";
  const dasarEceran = bacaPilihan(m, "dasar_ppn_eceran", false, ["per_baris", "total"] as const) ?? "total";
  const koreksi = bacaBool(m, "koreksi_bulan_lalu_kurangi_ppn", false);
  const komisiPersen = bacaAngka(m, "komisi_dasar_persen", false, 0, 100) ?? 50;
  const komisiBp = bacaAngka(m, "komisi_tarif_bp", false, 0, 10000) ?? 500;
  const kodeObjek = bacaTeks(m, "komisi_kode_objek", false, 20);
  const selisihPenuh = bacaBool(m, "komisi_selisih_penuh", false);   // [rev 3.52] (decision 387): false when absent
  const kodeTransaksi = bacaTeks(m, "kode_transaksi_default", false, 2) ?? "04";
  if (!/^[0-9]{2}$/.test(kodeTransaksi)) tolakKolom("kode_transaksi_default");
  const ongkir = bacaBool(m, "ppn_ongkir_dikreditkan", false);
  const catatan = bacaTeks(m, "catatan", false, 200);
  if (berlakuMulai < c.tanggal) throw new Tolak("TANGGAL_BERLAKU_LAMPAU", { berlaku_mulai: berlakuMulai, hari_ini: c.tanggal });
  const baris: PengaturanPajakBaris = {
    id: idBaru(), berlakuMulai, pkp, tarifPpnBp: tarif, dppPembilang: pembilang, dppPenyebut: penyebut, aturanPembulatan: pembulatan,
    ppnOngkirDikreditkan: ongkir, dibuatPada: c.waktu, hargaTermasukPpn: true, dasarPpnFaktur: dasarFaktur, dasarPpnEceran: dasarEceran,
    koreksiBulanLaluKurangiPpn: koreksi, komisiDasarPersen: komisiPersen, komisiTarifBp: komisiBp, komisiKodeObjek: kodeObjek,
    kodeTransaksiDefault: kodeTransaksi, catatan, berlakuSurut: false, komisiSelisihPenuh: selisihPenuh,
  };
  (pajak[c.toko] ??= []).push(baris);
  return {
    pengaturan_pajak: {
      id: baris.id, toko_id: c.toko, berlaku_mulai: berlakuMulai, pkp, tarif_ppn_bp: tarif, dpp_pembilang: pembilang, dpp_penyebut: penyebut,
      harga_termasuk_ppn: true, aturan_pembulatan: pembulatan, dasar_ppn_faktur: dasarFaktur, dasar_ppn_eceran: dasarEceran,
      koreksi_bulan_lalu_kurangi_ppn: koreksi, komisi_dasar_persen: komisiPersen, komisi_tarif_bp: komisiBp, komisi_kode_objek: kodeObjek, komisi_selisih_penuh: selisihPenuh,
      kode_transaksi_default: kodeTransaksi, ppn_ongkir_dikreditkan: ongkir, catatan, berlaku_surut: false, dibuat_pada: c.waktu,
    },
  };
}
