// The owner's money kinds, fixed assets, loans and opening position of the fake backend (spec 8.6 (2)-(5), decision 325): catat_uang_pemilik,
// simpan_aset_tetap, lepas_aset_tetap, simpan_pinjaman and simpan_saldo_awal_neraca, written to the order and the refusals of
// `db/migrations/0480_aksi_keuangan.sql` (the payload readers, the pemilik-only role, mulai_jual, the session of the day, the loan balance, the asset
// money fields locked once paid or released), and the three reads the screens need (the connector has none yet: see Adapter.daftarAsetTetap).
// [Builder decision] The fake is not the authority; it has no store locks and no audit rows of its own (palsu.ts writes the short log rows, and a refused
// action is rolled back by the adapter, as the database does). All data is invented.
import { PERAN_AKSI } from "@pos/kontrak";
import type { AsetTetap, Pinjaman, SaldoAwal } from "./keuangan.ts";
import { cekSaldoKas, type Ctx, type M, type MutasiPalsu, type TempatUang, Tolak, UUID } from "./palsu-dasar.ts";

const salah = (kolom: string, sebab?: string) => new Tolak("MUATAN_TIDAK_VALID", sebab ? { kolom, sebab } : { kolom });
/** _m_jenis: null for an absent key or a JSON null. */
const ada = (o: M, k: string) => o[k] !== undefined && o[k] !== null;
const TGL = /^(\d{4})-(\d{2})-(\d{2})$/;

/** _m_teks: a string, trimmed, "" is null (refused when `wajib`), at most `maks` characters. */
export function bacaTeks(o: M, k: string, wajib: boolean, label: string, maks: number): string | null {
  const v = o[k];
  if (v !== undefined && v !== null && typeof v !== "string") throw salah(label);
  const t = typeof v === "string" ? v.trim() : "";
  if (t === "") { if (wajib) throw salah(label); return null; }
  if ([...t].length > maks) throw salah(label);
  return t;
}
/** _m_pilihan */
export function bacaPilihan(o: M, k: string, wajib: boolean, label: string, daftar: readonly string[]): string | null {
  if (!ada(o, k)) { if (wajib) throw salah(label); return null; }
  if (typeof o[k] !== "string" || !daftar.includes(o[k] as string)) throw salah(label);
  return o[k] as string;
}
/** _m_bool */
export function bacaBool(o: M, k: string, label: string, bawaan: boolean | null): boolean | null {
  if (!ada(o, k)) return bawaan;
  if (typeof o[k] !== "boolean") throw salah(label);
  return o[k] as boolean;
}
/** _m_uang / _m_int: a JSON number with an integer value in min..maks. */
export function bacaBilangan(o: M, k: string, wajib: boolean, label: string, min: number, maks: number): number | null {
  if (!ada(o, k)) { if (wajib) throw salah(label); return null; }
  const v = o[k];
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > maks) throw salah(label);
  return v;
}
const MAKS_UANG = 9_000_000_000_000;
export const uang = (o: M, k: string, wajib: boolean, label: string, min: number) => bacaBilangan(o, k, wajib, label, min, MAKS_UANG);
export function bacaUuid(o: M, k: string, wajib: boolean, label: string): string | null {
  if (!ada(o, k)) { if (wajib) throw salah(label); return null; }
  if (typeof o[k] !== "string" || !UUID.test(o[k] as string)) throw salah(label);
  return (o[k] as string).toLowerCase();
}
/** _m_tanggal: a real calendar date, yyyy-mm-dd. */
export function bacaTanggal(o: M, k: string, wajib: boolean, label: string): string | null {
  if (!ada(o, k)) { if (wajib) throw salah(label); return null; }
  const v = o[k];
  const x = typeof v === "string" ? TGL.exec(v) : null;
  if (!x) throw salah(label);
  const d = new Date(Date.UTC(Number(x[1]), Number(x[2]) - 1, Number(x[3])));
  if (d.getUTCFullYear() !== Number(x[1]) || d.getUTCMonth() !== Number(x[2]) - 1 || d.getUTCDate() !== Number(x[3])) throw salah(label);
  return v as string;
}

const TEMPAT = ["laci", "rekening"] as const;
/** [rev 3.49] (decision 342) catat_uang_pemilik takes the office cash too (the asset actions keep laci | rekening) */
const TEMPAT_PEMILIK = ["laci", "rekening", "kas"] as const;
const KELOMPOK = ["1", "2", "3", "4", "bangunan_permanen", "bangunan_tidak_permanen"] as const;
const METODE = ["garis_lurus", "saldo_menurun"] as const;
const PAJAK = ["ppn", "pph21", "pph23", "pph25", "pph29", "pph_final_umkm", "pph4_2", "sanksi"] as const;
const POSISI = ["piutang_lain", "uang_muka", "utang_lain", "utang_pajak"] as const;
/** The kinds of money rows that catat_uang_pemilik does not record (other actions do, or no action in this phase). */
const BUKAN_UANG_PEMILIK = ["beli_aset", "jual_aset", "penjualan", "pelunasan_tempo", "pelunasan_piutang_awal", "kas_masuk_lain", "pengembalian", "biaya",
  "pembelian_tunai", "prive", "komisi_dibayar", "kas_keluar_lain", "bayar_supplier", "setor_bank", "deposit", "pindah"];   // 'pindah': [rev 3.49]

export interface IndukKeuangan {
  mutasi: MutasiPalsu[];
  idBaru: (awal: string) => string;
  /** the store's first selling day (toko.mulai_jual) */
  mulaiJual: (toko: string) => string;
  /** _sesi_hari_ini: the id of today's open session; refuses SESI_KAS_BELUM_DIBUKA / SESI_KAS_HARI_LALU */
  sesiHariIni: (c: Ctx) => string;
}

export class KeuanganPalsu {
  private readonly aset: (AsetTetap & { tokoId: string })[] = [];
  private readonly pinjaman: (Omit<Pinjaman, "sisa"> & { tokoId: string })[] = [];
  private readonly saldo: (SaldoAwal & { tokoId: string })[] = [];
  private readonly i: IndukKeuangan;
  constructor(induk: IndukKeuangan) {
    this.i = induk;
  }

  /** The arrays a refused action puts back (palsu.ts cadangkan). */
  daftar(): unknown[][] {
    return [this.aset, this.pinjaman, this.saldo];
  }

  // ---- reads (pemilik; the caller checked the role) ----
  daftarAsetTetap(toko: string): AsetTetap[] {
    return this.aset.filter((a) => a.tokoId === toko).map(({ tokoId: _t, ...a }) => structuredClone(a))
      .sort((x, y) => x.tanggalPerolehan.localeCompare(y.tanggalPerolehan) || x.id.localeCompare(y.id));   // as AsetTetapToko
  }
  daftarPinjaman(toko: string): Pinjaman[] {
    return this.pinjaman.filter((p) => p.tokoId === toko).map(({ tokoId: _t, ...p }) => ({ ...structuredClone(p), sisa: this.sisa(p.id) }))
      .sort((x, y) => Number(x.lunas) - Number(y.lunas) || x.tanggal.localeCompare(y.tanggal) || x.id.localeCompare(y.id));   // as PinjamanToko: running loans first
  }
  saldoAwalNeraca(toko: string): SaldoAwal | null {
    const x = this.saldo.filter((s) => s.tokoId === toko).sort((a, b) => b.versi - a.versi)[0];
    if (!x) return null;
    const { tokoId: _t, ...s } = structuredClone(x);
    return s;
  }
  /** _sisa_pinjaman: saldo_awal + the signed money rows of the loan. */
  private sisa(pinjamanId: string): number {
    const p = this.pinjaman.find((x) => x.id === pinjamanId)!;
    return p.saldoAwal + this.i.mutasi.filter((x) => x.pinjamanId === pinjamanId).reduce((a, x) => a + x.jumlah, 0);
  }

  // ---- actions ----
  /** The answer's data when `aksi` is one of this module's, else null. */
  jalankan(aksi: string, c: Ctx, m: M): unknown | null {
    switch (aksi) {
      case "catat_uang_pemilik": return this.catatUangPemilik(aksi, c, m);
      case "simpan_aset_tetap": return this.simpanAset(aksi, c, m);
      case "lepas_aset_tetap": return this.lepasAset(aksi, c, m);
      case "simpan_pinjaman": return this.simpanPinjaman(aksi, c, m);
      case "simpan_saldo_awal_neraca": return this.simpanSaldoAwal(aksi, c, m);
      default: return null;
    }
  }

  private cekPeran(aksi: string, c: Ctx): void {
    if (!(PERAN_AKSI as Record<string, readonly string[]>)[aksi]!.includes(c.peran)) throw new Tolak("PERAN_TIDAK_BOLEH", { peran: c.peran, aksi });
  }

  /** _tulis_uang_pemilik: one money row of these kinds dated today; the answer's row (as _json_baris). */
  private tulis(c: Ctx, jenis: string, tempat: TempatUang, sesi: string | null, jumlah: number, catatan: string,
    tambahan: Pick<MutasiPalsu, "pinjamanId" | "asetTetapId" | "jenisPajak" | "masa">): M {
    const x: MutasiPalsu = { id: this.i.idBaru("f"), tokoId: c.toko, tempat, sesiId: tempat === "laci" ? sesi : null, jenis, jumlah, catatan, waktu: c.waktu,
      dibuatOleh: c.nama, ...tambahan };
    this.i.mutasi.push(x);
    return {
      id: x.id, toko_id: c.toko, tempat, sesi_kas_id: x.sesiId, jenis, jumlah, tanggal: c.tanggal, waktu: c.waktu, catatan, utang_supplier_lama: false, retur_toqoo: false,
      dibuat_oleh: c.nama, dibuat_pada: c.waktu, pinjaman_id: tambahan.pinjamanId ?? null, aset_tetap_id: tambahan.asetTetapId ?? null,
      jenis_pajak: tambahan.jenisPajak ?? null, masa: tambahan.masa ?? null, sumber: null, utang_lama: false,
    };
  }

  private catatUangPemilik(aksi: string, c: Ctx, m: M): unknown {
    this.cekPeran(aksi, c);
    if (typeof m.jenis === "string" && BUKAN_UANG_PEMILIK.includes(m.jenis)) throw new Tolak("JENIS_KAS_TIDAK_BOLEH", { jenis: m.jenis });
    const jenis = bacaPilihan(m, "jenis", true, "jenis", ["setoran_modal", "terima_pinjaman", "bayar_pinjaman", "setor_pajak"])!;
    const tempat = bacaPilihan(m, "tempat", true, "tempat", TEMPAT_PEMILIK)! as TempatUang;
    const jumlah = uang(m, "jumlah", true, "jumlah", 1)!;
    const catatan = bacaTeks(m, "catatan", true, "catatan", 200)!;
    const kunciPinjaman = jenis === "terima_pinjaman" || jenis === "bayar_pinjaman";
    const idPinjaman = bacaUuid(m, "pinjaman_id", kunciPinjaman, "pinjaman_id");
    if (idPinjaman !== null && !kunciPinjaman) throw salah("pinjaman_id");
    const pajak = bacaPilihan(m, "jenis_pajak", jenis === "setor_pajak", "jenis_pajak", PAJAK);
    const masa = bacaTeks(m, "masa", jenis === "setor_pajak", "masa", 7);
    if (masa !== null && !/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(masa)) throw salah("masa");
    if (jenis !== "setor_pajak" && pajak !== null) throw salah("jenis_pajak");
    if (jenis !== "setor_pajak" && masa !== null) throw salah("masa");
    const mulai = this.i.mulaiJual(c.toko);
    if (c.tanggal < mulai) throw new Tolak("BELUM_MULAI_JUAL", { mulai_jual: mulai });
    const sesi = tempat === "laci" ? this.i.sesiHariIni(c) : null;
    let sisaSebelum = 0;
    if (idPinjaman !== null) {
      const p = this.pinjaman.find((x) => x.id === idPinjaman && x.tokoId === c.toko);
      if (!p) throw new Tolak("PINJAMAN_TIDAK_DITEMUKAN", { pinjaman_id: idPinjaman });
      if (p.lunas) throw new Tolak("PINJAMAN_SUDAH_LUNAS", { pinjaman_id: idPinjaman });
      sisaSebelum = this.sisa(idPinjaman);
      if (jenis === "bayar_pinjaman" && jumlah > sisaSebelum) throw new Tolak("PINJAMAN_LEBIH_BAYAR", { pinjaman_id: idPinjaman, sisa: sisaSebelum });
    }
    // [rev 3.49] (decision 338) money out of the office cash needs its balance
    if (tempat === "kas" && (jenis === "bayar_pinjaman" || jenis === "setor_pajak")) cekSaldoKas(this.i.mutasi, c.toko, jumlah);
    const tanda = jenis === "setoran_modal" || jenis === "terima_pinjaman" ? 1 : -1;
    const baris = this.tulis(c, jenis, tempat, sesi, tanda * jumlah, catatan, { pinjamanId: idPinjaman ?? undefined, jenisPajak: pajak ?? undefined, masa: masa ?? undefined });
    return { mutasi_uang: baris, pinjaman: idPinjaman !== null ? { id: idPinjaman, sisa_sesudah: this.sisa(idPinjaman) } : null };
  }

  private jsonAset(a: AsetTetap & { tokoId: string }): M {
    return {
      id: a.id, toko_id: a.tokoId, nama: a.nama, tanggal_perolehan: a.tanggalPerolehan, harga_perolehan: a.hargaPerolehan, kelompok_fiskal: a.kelompokFiskal,
      umur_komersial_bulan: a.umurKomersialBulan, metode_fiskal: a.metodeFiskal, akumulasi_komersial_awal: a.akumulasiKomersialAwal,
      akumulasi_fiskal_awal: a.akumulasiFiskalAwal, tanggal_dilepas: a.tanggalDilepas, harga_jual: a.hargaJual, dibuat_pada: a.dibuatPada,
      dibuat_oleh: a.dibuatOleh, diubah_pada: a.diubahPada, diubah_oleh: a.diubahOleh,
    };
  }

  private simpanAset(aksi: string, c: Ctx, m: M): unknown {
    this.cekPeran(aksi, c);
    if (!ada(m, "aset_tetap") || typeof m.aset_tetap !== "object" || Array.isArray(m.aset_tetap)) throw salah("aset_tetap");
    const a = m.aset_tetap as M;
    const id = bacaUuid(a, "id", false, "aset_tetap.id");
    const baru = id === null;
    // 1. the payload: required on a create, optional (absent = keep) on an edit
    const n = {
      nama: bacaTeks(a, "nama", baru, "aset_tetap.nama", 100),
      tanggalPerolehan: bacaTanggal(a, "tanggal_perolehan", baru, "aset_tetap.tanggal_perolehan"),
      hargaPerolehan: uang(a, "harga_perolehan", baru, "aset_tetap.harga_perolehan", 0),
      kelompokFiskal: bacaPilihan(a, "kelompok_fiskal", baru, "aset_tetap.kelompok_fiskal", KELOMPOK),
      umurKomersialBulan: bacaBilangan(a, "umur_komersial_bulan", baru, "aset_tetap.umur_komersial_bulan", 1, 1200),
      metodeFiskal: bacaPilihan(a, "metode_fiskal", baru, "aset_tetap.metode_fiskal", METODE),
      akumulasiKomersialAwal: uang(a, "akumulasi_komersial_awal", false, "aset_tetap.akumulasi_komersial_awal", 0),
      akumulasiFiskalAwal: uang(a, "akumulasi_fiskal_awal", false, "aset_tetap.akumulasi_fiskal_awal", 0),
    };
    let bayar: { tempat: "laci" | "rekening"; jumlah: number; catatan: string } | null = null;
    if (ada(m, "bayar")) {
      if (!baru || typeof m.bayar !== "object" || Array.isArray(m.bayar)) throw salah("bayar");
      const b = m.bayar as M;
      bayar = {
        tempat: bacaPilihan(b, "tempat", true, "bayar.tempat", TEMPAT)! as "laci" | "rekening",
        jumlah: uang(b, "jumlah", true, "bayar.jumlah", 1)!, catatan: bacaTeks(b, "catatan", true, "bayar.catatan", 200)!,
      };
    }
    // 2. the store, the stored row
    const mulai = this.i.mulaiJual(c.toko);
    const lama = baru ? undefined : this.aset.find((x) => x.id === id && x.tokoId === c.toko);
    let terkunci = false;
    if (!baru) {
      if (!lama) throw new Tolak("ASET_TIDAK_DITEMUKAN", { aset_tetap_id: id });
      terkunci = lama.tanggalDilepas !== null || this.i.mutasi.some((x) => x.asetTetapId === id);
      if (terkunci) {
        const beda: [string, boolean][] = [
          ["tanggal_perolehan", n.tanggalPerolehan !== null && n.tanggalPerolehan !== lama.tanggalPerolehan],
          ["harga_perolehan", n.hargaPerolehan !== null && n.hargaPerolehan !== lama.hargaPerolehan],
          ["kelompok_fiskal", n.kelompokFiskal !== null && n.kelompokFiskal !== lama.kelompokFiskal],
          ["umur_komersial_bulan", n.umurKomersialBulan !== null && n.umurKomersialBulan !== lama.umurKomersialBulan],
          ["metode_fiskal", n.metodeFiskal !== null && n.metodeFiskal !== lama.metodeFiskal],
          ["akumulasi_komersial_awal", n.akumulasiKomersialAwal !== null && n.akumulasiKomersialAwal !== lama.akumulasiKomersialAwal],
          ["akumulasi_fiskal_awal", n.akumulasiFiskalAwal !== null && n.akumulasiFiskalAwal !== lama.akumulasiFiskalAwal],
        ];
        const kolom = beda.find(([, b]) => b)?.[0];
        if (kolom) throw new Tolak("ASET_SUDAH_DIBAYAR", { aset_tetap_id: id, kolom: `aset_tetap.${kolom}` });
      }
    }
    const baris: AsetTetap & { tokoId: string } = lama
      ? { ...lama, nama: n.nama ?? lama.nama, tanggalPerolehan: n.tanggalPerolehan ?? lama.tanggalPerolehan, hargaPerolehan: n.hargaPerolehan ?? lama.hargaPerolehan,
          kelompokFiskal: n.kelompokFiskal ?? lama.kelompokFiskal, umurKomersialBulan: n.umurKomersialBulan ?? lama.umurKomersialBulan,
          metodeFiskal: n.metodeFiskal ?? lama.metodeFiskal, akumulasiKomersialAwal: n.akumulasiKomersialAwal ?? lama.akumulasiKomersialAwal,
          akumulasiFiskalAwal: n.akumulasiFiskalAwal ?? lama.akumulasiFiskalAwal, diubahPada: c.waktu, diubahOleh: c.nama }
      : { id: this.i.idBaru("a7"), tokoId: c.toko, nama: n.nama!, tanggalPerolehan: n.tanggalPerolehan!, hargaPerolehan: n.hargaPerolehan!, kelompokFiskal: n.kelompokFiskal!,
          umurKomersialBulan: n.umurKomersialBulan!, metodeFiskal: n.metodeFiskal!, akumulasiKomersialAwal: n.akumulasiKomersialAwal ?? 0,
          akumulasiFiskalAwal: n.akumulasiFiskalAwal ?? 0, tanggalDilepas: null, hargaJual: null, dibuatPada: c.waktu, dibuatOleh: c.nama, diubahPada: c.waktu, diubahOleh: c.nama };
    // 3. the rules of the whole row
    if (baris.tanggalPerolehan > c.tanggal) throw salah("aset_tetap.tanggal_perolehan");
    if (baris.kelompokFiskal.startsWith("bangunan") && baris.metodeFiskal !== "garis_lurus") throw salah("aset_tetap.metode_fiskal");
    if (baris.akumulasiKomersialAwal > baris.hargaPerolehan) throw salah("aset_tetap.akumulasi_komersial_awal");
    if (baris.akumulasiFiskalAwal > baris.hargaPerolehan) throw salah("aset_tetap.akumulasi_fiskal_awal");
    const awal = baris.tanggalPerolehan < mulai;
    let sesi: string | null = null;
    if (baru && !awal) {                                        // bought now: paid in this action
      if (baris.akumulasiKomersialAwal !== 0) throw salah("aset_tetap.akumulasi_komersial_awal");
      if (baris.akumulasiFiskalAwal !== 0) throw salah("aset_tetap.akumulasi_fiskal_awal");
      if (baris.hargaPerolehan === 0) throw salah("aset_tetap.harga_perolehan");
      if (!bayar) throw salah("bayar");
      if (bayar.jumlah !== baris.hargaPerolehan) throw salah("bayar.jumlah");
      if (bayar.tempat === "laci") sesi = this.i.sesiHariIni(c);
    } else if (baru) {                                          // an opening asset: no money row
      if (bayar) throw salah("bayar");
    } else if (!terkunci && !awal) {                            // an edit keeps an opening asset an opening one
      throw salah("aset_tetap.tanggal_perolehan");
    }
    // 4. write
    if (lama) this.aset.splice(this.aset.indexOf(lama), 1, baris);
    else this.aset.push(baris);
    const uangBaris = baru && !awal ? this.tulis(c, "beli_aset", bayar!.tempat, sesi, -baris.hargaPerolehan, bayar!.catatan, { asetTetapId: baris.id }) : null;
    return { aset_tetap: this.jsonAset(baris), mutasi_uang: uangBaris };
  }

  private lepasAset(aksi: string, c: Ctx, m: M): unknown {
    this.cekPeran(aksi, c);
    const id = bacaUuid(m, "aset_tetap_id", true, "aset_tetap_id")!;
    const harga = uang(m, "harga_jual", true, "harga_jual", 0)!;
    const tempat = bacaPilihan(m, "tempat", harga > 0, "tempat", TEMPAT) as "laci" | "rekening" | null;
    if (harga === 0 && tempat !== null) throw salah("tempat");
    const catatan = bacaTeks(m, "catatan", true, "catatan", 200)!;
    const a = this.aset.find((x) => x.id === id && x.tokoId === c.toko);
    if (!a) throw new Tolak("ASET_TIDAK_DITEMUKAN", { aset_tetap_id: id });
    if (a.tanggalDilepas !== null) throw new Tolak("ASET_SUDAH_DILEPAS", { aset_tetap_id: id, tanggal_dilepas: a.tanggalDilepas });
    let sesi: string | null = null;
    if (harga > 0) {
      const mulai = this.i.mulaiJual(c.toko);
      if (c.tanggal < mulai) throw new Tolak("BELUM_MULAI_JUAL", { mulai_jual: mulai });
      if (tempat === "laci") sesi = this.i.sesiHariIni(c);
    }
    a.tanggalDilepas = c.tanggal;
    a.hargaJual = harga;
    a.diubahPada = c.waktu;
    a.diubahOleh = c.nama;
    const baris = harga > 0 ? this.tulis(c, "jual_aset", tempat!, sesi, harga, catatan, { asetTetapId: id }) : null;
    return { aset_tetap: this.jsonAset(a), mutasi_uang: baris };
  }

  private simpanPinjaman(aksi: string, c: Ctx, m: M): unknown {
    this.cekPeran(aksi, c);
    if (!ada(m, "pinjaman") || typeof m.pinjaman !== "object" || Array.isArray(m.pinjaman)) throw salah("pinjaman");
    const p = m.pinjaman as M;
    const id = bacaUuid(p, "id", false, "pinjaman.id");
    const baru = id === null;
    const pemberi = bacaTeks(p, "pemberi", baru, "pinjaman.pemberi", 100);
    const tanggal = bacaTanggal(p, "tanggal", baru, "pinjaman.tanggal");
    const saldoAwal = uang(p, "saldo_awal", false, "pinjaman.saldo_awal", 0);
    const catatan = bacaTeks(p, "catatan", false, "pinjaman.catatan", 200);
    const lunas = bacaBool(p, "lunas", "pinjaman.lunas", null);
    const mulai = this.i.mulaiJual(c.toko);
    const lama = baru ? undefined : this.pinjaman.find((x) => x.id === id && x.tokoId === c.toko);
    if (!baru && !lama) throw new Tolak("PINJAMAN_TIDAK_DITEMUKAN", { pinjaman_id: id });
    const n: Omit<Pinjaman, "sisa"> & { tokoId: string } = lama
      ? { ...lama, pemberi: pemberi ?? lama.pemberi, tanggal: tanggal ?? lama.tanggal, saldoAwal: saldoAwal ?? lama.saldoAwal,
          catatan: "catatan" in p ? catatan : lama.catatan, lunas: lunas ?? lama.lunas, diubahPada: c.waktu, diubahOleh: c.nama }
      : { id: this.i.idBaru("a8"), tokoId: c.toko, pemberi: pemberi!, tanggal: tanggal!, saldoAwal: saldoAwal ?? 0, catatan, lunas: lunas ?? false,
          dibuatPada: c.waktu, dibuatOleh: c.nama, diubahPada: c.waktu, diubahOleh: c.nama };
    if (n.tanggal > c.tanggal) throw salah("pinjaman.tanggal");
    const adaUang = !baru && this.i.mutasi.some((x) => x.pinjamanId === n.id);
    if (lama && adaUang) {
      if ((n.tanggal < mulai) !== (lama.tanggal < mulai)) throw salah("pinjaman.tanggal");
      if (lama.saldoAwal === 0 && n.saldoAwal > 0) throw salah("pinjaman.saldo_awal");
    }
    if (n.saldoAwal > 0 && n.tanggal >= mulai) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "pinjaman.saldo_awal", mulai_jual: mulai });
    const sisa = n.saldoAwal + this.i.mutasi.filter((x) => x.pinjamanId === n.id).reduce((a, x) => a + x.jumlah, 0);
    if (sisa < 0) throw new Tolak("PINJAMAN_LEBIH_BAYAR", { pinjaman_id: n.id, sisa });
    if (n.lunas && sisa !== 0) throw new Tolak("PINJAMAN_BELUM_LUNAS", { pinjaman_id: n.id, sisa });
    if (lama) this.pinjaman.splice(this.pinjaman.indexOf(lama), 1, n);
    else this.pinjaman.push(n);
    return { pinjaman: { id: n.id, toko_id: c.toko, pemberi: n.pemberi, tanggal: n.tanggal, saldo_awal: n.saldoAwal, catatan: n.catatan, lunas: n.lunas,
      dibuat_pada: n.dibuatPada, dibuat_oleh: n.dibuatOleh, diubah_pada: n.diubahPada, diubah_oleh: n.diubahOleh, sisa } };
  }

  private simpanSaldoAwal(aksi: string, c: Ctx, m: M): unknown {
    this.cekPeran(aksi, c);
    const bank = uang(m, "saldo_bank", true, "saldo_bank", 0)!;
    if (!Array.isArray(m.baris)) throw salah("baris");
    if (m.baris.length > 200) throw salah("baris");
    const baris = m.baris.map((e, k) => {
      const label = `baris[${k + 1}]`;
      if (e === null || typeof e !== "object" || Array.isArray(e)) throw salah(label);
      const o = e as M;
      return { noBaris: k + 1, jenis: bacaPilihan(o, "jenis", true, `${label}.jenis`, POSISI)!, nama: bacaTeks(o, "nama", true, `${label}.nama`, 100)!, jumlah: uang(o, "jumlah", true, `${label}.jumlah`, 1)! };
    });
    const versi = 1 + Math.max(0, ...this.saldo.filter((s) => s.tokoId === c.toko).map((s) => s.versi));
    const x = { id: this.i.idBaru("a9"), tokoId: c.toko, versi, saldoBank: bank, baris, dibuatPada: c.waktu };
    this.saldo.push(x);
    return { saldo_awal_neraca: { id: x.id, toko_id: c.toko, versi, saldo_bank: bank, baris: baris.map((b) => ({ no_baris: b.noBaris, jenis: b.jenis, nama: b.nama, jumlah: b.jumlah })) } };
  }
}
