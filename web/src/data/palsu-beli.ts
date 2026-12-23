// The fake backend's Supplier and Pembelian part (4.6-4.8): the in-memory twin of 0450_aksi_pembelian.sql
// that the purchase screens are driven and tested with. It follows the routines' checks and their order
// where a screen meets them (the senior path, duplicates, dates, the total, the attachments, the bills'
// remaining amounts, credit moves, the payment reversal's "moved" rule). It keeps no stock layers: stock is
// the item's quantity, and a settlement of sales below zero is reported with nilai_hpp 0. It is NOT the
// authority; the database is. All data here is invented.
import { bagiOngkir, GalatHitung, hitungPembelian } from "@pos/hitung";
import { PERAN_AKSI, PESAN_KODE, type Aksi } from "@pos/kontrak";
import type {
  KasPembelianTunai,
  PembayaranSupplierBaris,
  PembelianDetail,
  PembelianNomor,
  PengaturanPajakBaris,
  SaldoSupplier,
  Supplier,
  TagihanSupplier,
  Toko,
} from "./jenis.ts";
import type { BarisCekFaktur, FilterCekFaktur } from "./jenis-laporan.ts";
import type { PoFake } from "./palsu-po.ts";
import {
  type BarangPalsu,
  type Ctx,
  id,
  type M,
  milli,
  type MutasiPalsu,
  type MutasiStokPalsu,
  selisihHari,
  tambahHari,
  teksQty,
  type TempatUang,
  Tolak,
  cekSaldoKas,
} from "./palsu-dasar.ts";

type Peringatan = (kode: string, rincian?: unknown) => void;

interface SupplierPalsu {
  id: string;
  nama: string;
  npwp: string | null;
  pkp: boolean | null;
  alamat: string | null;
  telepon: string | null;
  tempoHari: number;
  hargaTermasukPpn: boolean | null;
  ekspedisi: boolean;
  catatan: string | null;
  aktif: boolean;
  /** syarat_supplier_toko per store */
  syarat: Record<string, { tempoHari: number; catatan: string | null }>;
}

export interface BarisBeliPalsu {
  id: string;
  noBaris: number;
  barangId: string;
  satuanJualId: string;
  kodeBarang: string;
  namaBarang: string;
  satuan: string;
  isi: string;
  qty: string;
  qtyDasar: string;
  hargaSatuan: number;
  jumlah: number;
  hargaJual: number;
  ppn: number;
  pembulatan: number;
  dasarBiaya: number;
  biayaSatuan: number;
  /** [rev 3.50] (decision 358) baris_pembelian.po_baris_id: the PO line this line receives, null when none */
  poBarisId: string | null;
}

export interface BeliPalsu {
  id: string;
  tokoId: string;
  supplierId: string;
  jenis: "pembelian" | "pembalikan";
  nomorNota: string;
  nomorKunci: string;
  tanggalNota: string;
  tanggalTerima: string;
  tanggal: string;
  waktu: string;
  caraBayar: "tunai" | "tempo";
  jatuhTempo: string;
  hargaTermasukPpn: boolean;
  supplierPkp: boolean;
  pkpPembeli: boolean;
  ppnDapatDikreditkan: boolean;
  hargaJual: number;
  /** [rev 3.48] the DPP a Coretax faktur prints (dpp_nilai_lain), compared with the faktur's DPP by the faktur check */
  dppNilaiLain: number;
  ppn: number;
  pembulatanPajak: number;
  total: number;
  dasarBiaya: number;
  nilaiStok: number;
  pembulatanNilai: number;
  membalikId: string | null;
  menggantiId: string | null;
  alasan: string | null;
  catatan: string | null;
  /** [rev 3.50] (decision 358) pembelian.po_id: the purchase order this purchase realises, null when none */
  poId: string | null;
  baris: BarisBeliPalsu[];
}

interface OngkirPalsu {
  id: string;
  tokoId: string;
  supplierId: string;
  jenis: "ongkir" | "pembalikan";
  nomorTagihan: string;
  tanggalTagihan: string;
  tanggal: string;
  waktu: string;
  jumlah: number;
  ppnTertera: number;
  ppnDikreditkan: boolean;
  nilaiDibagi: number;
  caraBayar: "tunai" | "tempo";
  jatuhTempo: string;
  membalikId: string | null;
  baris: { id: string; barisPembelianId: string; bagian: number; ongkirSatuan: number; bobot: string }[];
}

interface BayarPalsu {
  id: string;
  tokoId: string;
  supplierId: string;
  jenis: "bayar" | "pembalikan";
  /** 'kas': [rev 3.49] the office cash (decision 342) */
  tempat: TempatUang;
  jumlah: number;
  tanggal: string;
  waktu: string;
  referensi: string | null;
  catatan: string | null;
  alasan: string | null;
  membalikId: string | null;
  /** the action (its key) that wrote it */
  aksi: string;
}

interface AlokasiPalsu {
  id: string;
  tokoId: string;
  supplierId: string;
  pembelianId: string | null;
  ongkirId: string | null;
  sumber: "pembayaran" | "kas_tunai" | "pindahan";
  jumlah: number;
  pembayaranId: string | null;
  mutasiId: string | null;
  dariPembelianId: string | null;
  dariOngkirId: string | null;
  waktu: string;
  aksi: string;
}

interface FakturPalsu {
  id: string;
  tokoId: string;
  pembelianId: string | null;
  ongkirId: string | null;
  jenis: "diterima" | "dibatalkan";
  nomorFaktur: string | null;
  tanggalFaktur: string | null;
  dpp: number | null;
  ppn: number | null;
  /** [rev 3.48] (decision 332) the NPWP typed from the faktur, digits only, on a 'diterima' row; null when not typed and on 'dibatalkan' */
  npwpPenjual: string | null;
  dapatDikreditkan: boolean;
  tanggal: string;
  alasan: string | null;
  dibuatPada: string;
  urut: number;
}

/** [rev 3.48] One cek_faktur_masukan row (2.3.47): a check of a standing 'diterima' faktur row; the newest per row counts. */
export interface CekFakturPalsu {
  id: string;
  tokoId: string;
  fakturMasukanId: string;
  hasil: "cocok" | "beda";
  catatan: string | null;
  adaSelisih: boolean;
  dibuatOleh: string;
  /** pengguna.nama of the checker (the view joins pengguna) */
  namaOleh: string;
  dibuatPada: string;
  urut: number;
}

/** [rev 3.48] _selisih_faktur: the differences between a 'diterima' faktur row and its document, as the database computes them. */
export interface SelisihFaktur {
  npwp_beda: boolean;
  selisih_dpp: number | null;
  dpp_beda: boolean | null;
  selisih_ppn: number;
  ppn_beda: boolean;
  faktur_setelah_invoice: boolean;
  ada_selisih: boolean;
}

/** One keputusan_ppn_masukan row (2.3.46): a decision, or the 'pembalikan' row that undoes one. */
export interface KeputusanPalsu {
  id: string;
  tokoId: string;
  pembelianId: string | null;
  ongkirId: string | null;
  jenis: "dibebankan" | "dikreditkan" | "pembalikan";
  jumlah: number;
  alasan: string;
  membalikId: string | null;
  tanggal: string;
  waktu: string;
  dibuatOleh: string;
  urut: number;
}

/** A bill: a purchase or a freight bill. */
interface Dok {
  pembelian_id: string | null;
  pembagian_ongkir_id: string | null;
}

/** What the adapter hands to this part (its shared state and helpers). */
export interface IndukBeli {
  readonly toko: Toko[];
  readonly barang: BarangPalsu[];
  readonly mutasi: MutasiPalsu[];
  idBaru(awal: string): string;
  /** _sesi_hari_ini: today's open session id, else SESI_KAS_BELUM_DIBUKA / SESI_KAS_HARI_LALU */
  sesiHariIni(c: Ctx): string;
  /** _pakai_persetujuan with the purchase bindings (rujukan_id, muatan, pengganti) */
  pakai(c: Ctx, idP: string, jenis: string, nilai: number | null, cocok: M): void;
  /** [rev 3.13] records a stock movement beside each change of stokMilli (decision 280); absent: nothing recorded */
  catatStok?(m: MutasiStokPalsu): void;
}

/** The actions this part answers. */
export const AKSI_BELI = ["simpan_supplier", "simpan_syarat_supplier", "impor_supplier", "simpan_pembelian", "catat_faktur_masukan",
  "koreksi_pembelian", "batalkan_pembelian", "simpan_pembagian_ongkir", "batalkan_pembagian_ongkir", "kaitkan_kas_pembelian",
  "bayar_supplier", "batalkan_pembayaran_supplier", "putuskan_ppn_masukan", "cek_faktur_masukan"] as const;

const namaSupplier = (s: string) => s.replace(/^ +| +$/g, "").replace(/ {2,}/g, " ");
const namaKunci = (s: string) => namaSupplier(s).toLowerCase();
const namaMirip = (s: string) => s.replace(/[\s  -   　﻿]+/g, " ").trim().toLowerCase();
const npwpDigit = (s: string) => s.replace(/[-.  ]/g, "") || null;
const dokKunci = (d: Dok) => (d.pembelian_id ?? d.pembagian_ongkir_id)!;
const POLA_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** [rev 3.50] (decision 358) _baca_muatan_pembelian's po_id and each line's po_baris_id: uuids or null (absent in an older app's payload); a
 *  line linked without po_id is MUATAN_TIDAK_VALID {kolom: '<awalan>baris[i].po_baris_id'}. */
function bacaPo(m: M, awalan: string): void {
  const ada = (v: unknown) => v !== undefined && v !== null;
  if (ada(m.po_id) && (typeof m.po_id !== "string" || !POLA_UUID.test(m.po_id))) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: `${awalan}po_id` });
  if (!Array.isArray(m.baris)) return;
  (m.baris as unknown[]).forEach((b, k) => {
    const pb = typeof b === "object" && b !== null ? (b as M).po_baris_id : undefined;
    if (!ada(pb)) return;
    if (typeof pb !== "string" || !POLA_UUID.test(pb) || !ada(m.po_id)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: `${awalan}baris[${k + 1}].po_baris_id` });
  });
}

function supplierAwal(): SupplierPalsu[] {
  const s = (n: number, nama: string, lain: Partial<SupplierPalsu>): SupplierPalsu => ({
    id: id(n, "5e"), nama, npwp: null, pkp: null, alamat: null, telepon: null, tempoHari: 0, hargaTermasukPpn: null, ekspedisi: false,
    catatan: null, aktif: true, syarat: {}, ...lain,
  });
  return [
    s(1, "PT Contoh Laminasi", { npwp: "0123456789012340", pkp: true, hargaTermasukPpn: false, tempoHari: 30, alamat: "Jl. Contoh Industri 1" }),
    s(2, "Toko Contoh Bangunan", { pkp: false, tempoHari: 0, telepon: "0800-0000-002" }),
    s(3, "CV Contoh Ekspedisi", { pkp: false, ekspedisi: true, tempoHari: 14 }),
    s(4, "UD Contoh Baru", { pkp: null, tempoHari: 7 }),
  ];
}

function pajakAwal(cv: string, toko2: string, waktu: string): Record<string, PengaturanPajakBaris[]> {
  const p = (n: number, pkp: boolean, ongkir: boolean): PengaturanPajakBaris => ({
    id: id(n, "7a"), berlakuMulai: "2026-01-01", pkp, tarifPpnBp: 1200, dppPembilang: 11, dppPenyebut: 12,
    aturanPembulatan: "urutan_coretax", ppnOngkirDikreditkan: ongkir, dibuatPada: waktu,
    hargaTermasukPpn: true, dasarPpnFaktur: "per_baris", dasarPpnEceran: "total", koreksiBulanLaluKurangiPpn: false, komisiDasarPersen: 50,
    komisiTarifBp: 500, komisiKodeObjek: null, kodeTransaksiDefault: "04", catatan: null, berlakuSurut: false,
  });
  return { [cv]: [p(1, true, true)], [toko2]: [p(2, false, false)] };
}

export class PembelianPalsu {
  readonly supplier = supplierAwal();
  readonly pembelian: BeliPalsu[] = [];
  readonly ongkir: OngkirPalsu[] = [];
  readonly bayar: BayarPalsu[] = [];
  readonly alokasi: AlokasiPalsu[] = [];
  readonly faktur: FakturPalsu[] = [];
  /** [rev 3.48] cek_faktur_masukan rows (append-only) */
  readonly cek: CekFakturPalsu[] = [];
  /** [rev 3.1] the input-PPN decisions (keputusan_ppn_masukan), oldest first */
  readonly keputusan: KeputusanPalsu[] = [];
  readonly pajak: Record<string, PengaturanPajakBaris[]>;
  /** the stores whose opening stock is loaded (batch_saldo_awal jenis 'stok') */
  readonly stokAwal: string[];
  private urutFaktur = 0;
  private urutCek = 0;
  private urutKeputusan = 0;

  private readonly i: IndukBeli;
  /** [rev 3.50] (decision 358) the purchase orders, for step 9a of simpan_pembelian (set by the adapter) */
  po: PoFake | null = null;

  constructor(i: IndukBeli, cv: string, toko2: string, waktu: string) {
    this.i = i;
    this.pajak = pajakAwal(cv, toko2, waktu);
    this.stokAwal = [cv];
  }

  /** the mutable arrays (the adapter's cadangkan() copies and restores them) */
  daftar(): unknown[][] {
    return [this.supplier, this.pembelian, this.ongkir, this.bayar, this.alokasi, this.faktur, this.keputusan, this.cek];
  }

  // ---------------------------------------------------------------- reads (class pembelian)

  private keSupplier(s: SupplierPalsu, toko: string): Supplier {
    const st = s.syarat[toko];
    return {
      id: s.id, nama: s.nama, npwp: s.npwp, pkp: s.pkp, alamat: s.alamat, telepon: s.telepon, tempoHari: s.tempoHari,
      hargaTermasukPpn: s.hargaTermasukPpn, ekspedisi: s.ekspedisi, catatan: s.catatan, aktif: s.aktif,
      syaratToko: st ? { ...st } : null,
    };
  }
  daftarSupplier(toko: string, cari: string, batas: number, lewati: number): Supplier[] {
    // As DaftarSupplier: nama contains $cari (case-sensitive in SQL Connect)
    return this.supplier.filter((s) => s.nama.includes(cari)).sort((a, b) => a.nama.localeCompare(b.nama))
      .slice(lewati, lewati + batas).map((s) => this.keSupplier(s, toko));
  }
  /** As PengaturanPajakToko: berlaku_mulai then dibuat_pada, oldest first (rows made at the same instant keep the order they were added in). */
  pengaturanPajak(toko: string): PengaturanPajakBaris[] {
    return (this.pajak[toko] ?? []).map((p) => ({ ...p }))
      .sort((a, b) => a.berlakuMulai.localeCompare(b.berlakuMulai) || a.dibuatPada.localeCompare(b.dibuatPada));
  }
  /** _sisa_utang */
  sisa(d: Dok): number {
    if (d.pembelian_id) {
      const b = this.pembelian.find((x) => x.id === d.pembelian_id && x.jenis === "pembelian");
      if (!b) return 0;
      return b.total + this.pembelian.filter((r) => r.membalikId === b.id).reduce((a, r) => a + r.total, 0)
        - this.alokasi.filter((a) => a.pembelianId === b.id).reduce((a, x) => a + x.jumlah, 0);
    }
    const o = this.ongkir.find((x) => x.id === d.pembagian_ongkir_id && x.jenis === "ongkir");
    if (!o) return 0;
    return o.jumlah + this.ongkir.filter((r) => r.membalikId === o.id).reduce((a, r) => a + r.jumlah, 0)
      - this.alokasi.filter((a) => a.ongkirId === o.id).reduce((a, x) => a + x.jumlah, 0);
  }
  private tagihanSemua(toko: string, hari: string): TagihanSupplier[] {
    const nama = (sid: string) => this.supplier.find((s) => s.id === sid)?.nama ?? "";
    const baris = (d: Dok, sid: string, jenis: "pembelian" | "ongkir", nomor: string, tgl: string, jt: string, total: number, dibalik: boolean,
      dibayar: number): TagihanSupplier => {
      const sisa = this.sisa(d);
      return {
        supplierId: sid, supplierNama: nama(sid), jenis, tagihanId: dokKunci(d), pembelianId: d.pembelian_id, pembagianOngkirId: d.pembagian_ongkir_id,
        nomor, tanggalDokumen: tgl, jatuhTempo: jt, total, dibalik, dibayar, sisa, lewat: sisa > 0 && jt < hari, umurHari: selisihHari(jt, hari),
      };
    };
    return [
      ...this.pembelian.filter((b) => b.tokoId === toko && b.jenis === "pembelian").map((b) => baris({ pembelian_id: b.id, pembagian_ongkir_id: null },
        b.supplierId, "pembelian", b.nomorNota, b.tanggalNota, b.jatuhTempo, b.total, this.pembelian.some((r) => r.membalikId === b.id),
        this.alokasi.filter((a) => a.pembelianId === b.id).reduce((a, x) => a + x.jumlah, 0))),
      ...this.ongkir.filter((o) => o.tokoId === toko && o.jenis === "ongkir").map((o) => baris({ pembelian_id: null, pembagian_ongkir_id: o.id },
        o.supplierId, "ongkir", o.nomorTagihan, o.tanggalTagihan, o.jatuhTempo, o.jumlah, this.ongkir.some((r) => r.membalikId === o.id),
        this.alokasi.filter((a) => a.ongkirId === o.id).reduce((a, x) => a + x.jumlah, 0))),
    ];
  }
  daftarPembelian(toko: string, dari: string, sampai: string, batas: number, lewati: number, hari: string): TagihanSupplier[] {
    return this.tagihanSemua(toko, hari).filter((t) => t.tanggalDokumen >= dari && t.tanggalDokumen <= sampai)
      .sort((a, b) => b.tanggalDokumen.localeCompare(a.tanggalDokumen) || a.nomor.localeCompare(b.nomor)).slice(lewati, lewati + batas);
  }
  tagihanSupplier(toko: string, supplier: string, hari: string): TagihanSupplier[] {
    return this.tagihanSemua(toko, hari).filter((t) => t.supplierId === supplier && t.sisa !== 0)
      .sort((a, b) => (a.jatuhTempo ?? "").localeCompare(b.jatuhTempo ?? ""));
  }
  tagihanSupplierSemua(toko: string, supplier: string, hari: string): TagihanSupplier[] {
    return this.tagihanSemua(toko, hari).filter((t) => t.supplierId === supplier)
      .sort((a, b) => b.tanggalDokumen.localeCompare(a.tanggalDokumen) || a.nomor.localeCompare(b.nomor)).slice(0, 500);
  }
  saldoSupplier(toko: string, hari: string): SaldoSupplier[] {
    const per = new Map<string, SaldoSupplier>();
    for (const t of this.tagihanSemua(toko, hari)) {
      if (t.sisa === 0) continue;
      const s = per.get(t.supplierId) ?? { supplierId: t.supplierId, supplierNama: t.supplierNama, utang: 0, kredit: 0, lewat: 0, jumlahTagihan: 0, jatuhTempoTerdekat: null };
      if (t.sisa > 0) {
        s.utang += t.sisa;
        s.jumlahTagihan += 1;
        if (t.lewat) s.lewat += t.sisa;
        if (t.jatuhTempo && (!s.jatuhTempoTerdekat || t.jatuhTempo < s.jatuhTempoTerdekat)) s.jatuhTempoTerdekat = t.jatuhTempo;
      } else s.kredit += -t.sisa;
      per.set(t.supplierId, s);
    }
    return [...per.values()].sort((a, b) => b.lewat - a.lewat || b.utang - a.utang);
  }
  pembelianById(toko: string, idB: string): PembelianDetail | null {
    const b = this.pembelian.find((x) => x.tokoId === toko && x.id === idB);
    if (!b) return null;
    return {
      id: b.id, supplierId: b.supplierId, supplierNama: this.supplier.find((s) => s.id === b.supplierId)?.nama ?? "", jenis: b.jenis,
      nomorNota: b.nomorNota, tanggalNota: b.tanggalNota, tanggalTerima: b.tanggalTerima, tanggal: b.tanggal, caraBayar: b.caraBayar,
      jatuhTempo: b.jatuhTempo, hargaTermasukPpn: b.hargaTermasukPpn, supplierPkp: b.supplierPkp, pkpPembeli: b.pkpPembeli,
      ppnDapatDikreditkan: b.ppnDapatDikreditkan, hargaJual: b.hargaJual, ppn: b.ppn, pembulatanPajak: b.pembulatanPajak, total: b.total,
      dasarBiaya: b.dasarBiaya, menggantiPembelianId: b.menggantiId, catatan: b.catatan, poId: b.poId,
      baris: b.baris.map((x) => ({
        ...x,
        ongkir: this.ongkir.flatMap((o) => o.baris.filter((ob) => ob.barisPembelianId === x.id)
          .map((ob) => ({ pembagianOngkirId: o.id, nomorTagihan: o.nomorTagihan, jenis: o.jenis, bagian: ob.bagian, ongkirSatuan: ob.ongkirSatuan }))),
      })),
      faktur: this.faktur.filter((f) => f.pembelianId === b.id).sort((a, x) => x.urut - a.urut).map((f) => ({
        id: f.id, jenis: f.jenis, nomorFaktur: f.nomorFaktur, tanggalFaktur: f.tanggalFaktur, dpp: f.dpp, ppn: f.ppn,
        dapatDikreditkan: f.dapatDikreditkan, tanggal: f.tanggal, alasan: f.alasan, dibuatPada: f.dibuatPada,
      })),
    };
  }
  pembelianByNomor(toko: string, supplier: string, nomor: string): PembelianNomor[] {
    return this.pembelian.filter((b) => b.tokoId === toko && b.supplierId === supplier && b.nomorKunci === nomor).map((b) => ({
      id: b.id, jenis: b.jenis, nomorNota: b.nomorNota, tanggalNota: b.tanggalNota, tanggal: b.tanggal, total: b.total, membalikPembelianId: b.membalikId,
    }));
  }
  kasPembelianTunai(toko: string, dari: string): KasPembelianTunai[] {
    return this.i.mutasi.filter((u) => u.tokoId === toko && u.jenis === "pembelian_tunai" && u.jumlah < 0 && u.id && u.waktu.slice(0, 10) >= dari)
      .map((u) => {
        const dikaitkan = this.alokasi.filter((a) => a.mutasiId === u.id && a.sumber === "kas_tunai").reduce((a, x) => a + x.jumlah, 0);
        return { mutasiUangId: u.id!, tanggal: u.waktu.slice(0, 10), waktu: u.waktu, jumlah: -u.jumlah, catatan: u.catatan, dibuatOleh: u.dibuatOleh, dikaitkan, sisa: -u.jumlah - dikaitkan };
      }).filter((k) => k.sisa > 0);
  }
  daftarPembayaranSupplier(toko: string, dari: string): PembayaranSupplierBaris[] {
    return this.bayar.filter((p) => p.tokoId === toko && p.tanggal >= dari).sort((a, b) => b.waktu.localeCompare(a.waktu)).map((p) => ({
      id: p.id, supplierId: p.supplierId, supplierNama: this.supplier.find((s) => s.id === p.supplierId)?.nama ?? "", jenis: p.jenis,
      tempat: p.tempat, jumlah: p.jumlah, referensi: p.referensi, catatan: p.catatan, tanggal: p.tanggal, waktu: p.waktu,
      membalikPembayaranId: p.membalikId, alasan: p.alasan,
      alokasi: this.alokasi.filter((a) => a.pembayaranId === p.id).map((a) => ({ pembelianId: a.pembelianId, pembagianOngkirId: a.ongkirId, jumlah: a.jumlah })),
    }));
  }

  // ---------------------------------------------------------------- approvals (minta_persetujuan)

  /** _minta_persetujuan_pembelian's document checks: nilai_banding of a reversal kind (the codes of its action). */
  nilaiRujukan(toko: string, jenis: string, rujukan: string, rincian: M): number {
    if (jenis === "koreksi_pembelian" || jenis === "batalkan_pembelian") {
      const b = this.pembelian.find((x) => x.id === rujukan && x.tokoId === toko && x.jenis === "pembelian");
      if (!b) throw new Tolak("PEMBELIAN_TIDAK_DITEMUKAN", { pembelian_id: rujukan });
      if (this.pembelian.some((r) => r.membalikId === b.id)) throw new Tolak("PEMBELIAN_SUDAH_DIBALIK", { pembelian_id: rujukan });
      if (jenis === "batalkan_pembelian") return b.total;
      const pg = rincian.pengganti as M | undefined;
      if (!pg || typeof pg !== "object" || Array.isArray(pg)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "rincian.pengganti" });
      if (typeof pg.total_tampil !== "number") throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "rincian.pengganti.total_tampil" });
      return Math.max(b.total, pg.total_tampil);
    }
    if (jenis === "batalkan_pembagian_ongkir") {
      const o = this.ongkir.find((x) => x.id === rujukan && x.tokoId === toko && x.jenis === "ongkir");
      if (!o) throw new Tolak("PEMBAGIAN_ONGKIR_TIDAK_DITEMUKAN", { pembagian_ongkir_id: rujukan });
      if (this.ongkir.some((r) => r.membalikId === o.id)) throw new Tolak("PEMBAGIAN_ONGKIR_SUDAH_DIBALIK", { pembagian_ongkir_id: rujukan });
      return o.jumlah;
    }
    const p = this.bayar.find((x) => x.id === rujukan && x.tokoId === toko && x.jenis === "bayar");
    if (!p) throw new Tolak("PEMBAYARAN_SUPPLIER_TIDAK_DITEMUKAN", { pembayaran_supplier_id: rujukan });
    if (this.bayar.some((r) => r.membalikId === p.id)) throw new Tolak("PEMBAYARAN_SUPPLIER_SUDAH_DIBALIK", { pembayaran_supplier_id: rujukan });
    return p.jumlah;
  }

  // ---------------------------------------------------------------- actions

  private tokoDari(c: Ctx): Toko {
    return this.i.toko.find((t) => t.id === c.toko)!;
  }
  /** _cek_pemanggil (the role list of the action) */
  private pemanggil(aksi: Aksi, c: Ctx): void {
    if (!PERAN_AKSI[aksi].includes(c.peran)) throw new Tolak("PERAN_TIDAK_BOLEH", { peran: c.peran, aksi });
  }
  /** _cek_senior_pembelian; [rev 3.47] (decisions 329, 330) the admin likewise, only where the store's admin_penuh is on */
  senior(c: Ctx): void {
    if (c.peran === "kasir_senior" && !this.tokoDari(c).pembelianOlehSenior) {
      throw new Tolak("PERAN_TIDAK_BOLEH", { kolom: "pembelian_oleh_senior", peran: c.peran, toko_id: c.toko });
    }
    if (c.peran === "admin" && !this.tokoDari(c).adminPenuh) {
      throw new Tolak("PERAN_TIDAK_BOLEH", { kolom: "admin_penuh", peran: c.peran, toko_id: c.toko });
    }
  }
  /** [rev 3.47] (decision 330) _cek_admin_bukan_laci: no money of the drawer is paid by an admin */
  private bukanLaci(c: Ctx, tempat: unknown): void {
    if (c.peran === "admin" && tempat === "laci") throw new Tolak("PERAN_TIDAK_BOLEH", { kolom: "tempat", peran: c.peran });
  }
  /** the non-owner purchase path (kasir_senior and admin): each action needs the owner's approval */
  private bukanPemilik(c: Ctx): boolean {
    return c.peran === "kasir_senior" || c.peran === "admin";
  }
  private alasan(m: M): string {
    const a = typeof m.alasan === "string" ? m.alasan.trim() : "";
    if (!a) throw new Tolak("ALASAN_WAJIB", { kolom: "alasan" });
    return a;
  }
  private dok(m: M): Dok {
    const p = (m.pembelian_id as string | null | undefined) ?? null;
    const o = (m.pembagian_ongkir_id as string | null | undefined) ?? null;
    if ((p === null) === (o === null)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "dokumen" });
    return { pembelian_id: p, pembagian_ongkir_id: o };
  }
  /** _tagihan: a bill of this store, or null */
  private tagihan(toko: string, d: Dok): { supplierId: string; nomor: string; total: number; dibalik: boolean; sisa: number } | null {
    if (d.pembelian_id) {
      const b = this.pembelian.find((x) => x.id === d.pembelian_id && x.tokoId === toko && x.jenis === "pembelian");
      return b ? { supplierId: b.supplierId, nomor: b.nomorNota, total: b.total, dibalik: this.pembelian.some((r) => r.membalikId === b.id), sisa: this.sisa(d) } : null;
    }
    const o = this.ongkir.find((x) => x.id === d.pembagian_ongkir_id && x.tokoId === toko && x.jenis === "ongkir");
    return o ? { supplierId: o.supplierId, nomor: o.nomorTagihan, total: o.jumlah, dibalik: this.ongkir.some((r) => r.membalikId === o.id), sisa: this.sisa(d) } : null;
  }
  private tagihanAda(c: Ctx, d: Dok) {
    const t = this.tagihan(c.toko, d);
    if (!t) throw new Tolak(d.pembelian_id ? "PEMBELIAN_TIDAK_DITEMUKAN" : "PEMBAGIAN_ONGKIR_TIDAK_DITEMUKAN", { ...d });
    if (t.dibalik) throw new Tolak(d.pembelian_id ? "PEMBELIAN_SUDAH_DIBALIK" : "PEMBAGIAN_ONGKIR_SUDAH_DIBALIK", { ...d });
    return t;
  }
  private alokasiBaru(c: Ctx, sup: string, d: Dok, jumlah: number, sumber: AlokasiPalsu["sumber"], pembayaranId: string | null, mutasiId: string | null,
    dari: Dok | null): void {
    this.alokasi.push({
      id: this.i.idBaru("a1"), tokoId: c.toko, supplierId: sup, pembelianId: d.pembelian_id, ongkirId: d.pembagian_ongkir_id, sumber, jumlah,
      pembayaranId, mutasiId, dariPembelianId: dari?.pembelian_id ?? null, dariOngkirId: dari?.pembagian_ongkir_id ?? null, waktu: c.waktu, aksi: c.kunci,
    });
  }
  /** _tulis_pembayaran_supplier: the payment row and its money row (jumlah = −payment) */
  private tulisBayar(c: Ctx, sup: string, jenis: BayarPalsu["jenis"], tempat: BayarPalsu["tempat"], sesi: string | null, jumlah: number,
    referensi: string | null, catatan: string | null, alasan: string | null, membalik: string | null): { ps: string; mu: string } {
    const ps = this.i.idBaru("ba");
    this.bayar.push({ id: ps, tokoId: c.toko, supplierId: sup, jenis, tempat, jumlah, tanggal: c.tanggal, waktu: c.waktu, referensi, catatan, alasan, membalikId: membalik, aksi: c.kunci });
    const mu = this.i.idBaru("f1");
    const nama = this.supplier.find((s) => s.id === sup)?.nama ?? "";
    this.i.mutasi.push({ id: mu, tokoId: c.toko, tempat, sesiId: tempat === "laci" ? sesi : null, jenis: "bayar_supplier", jumlah: -jumlah,
      catatan: `${nama}${referensi ? " " + referensi : ""}`.slice(0, 200), waktu: c.waktu, dibuatOleh: c.nama, pembayaranSupplierId: ps });
    return { ps, mu };
  }

  /** _baca_lampiran (the payload's shape is checked by kontrak's zod first) */
  private lampiran(m: M): { kas: { mutasi_uang_id: string; jumlah: number }[]; bayar: { tempat: "laci" | "rekening"; jumlah: number; referensi: string | null } | null } {
    const kas = ((m.kas_tunai ?? []) as { mutasi_uang_id: string; jumlah: number }[]).map((k) => ({ mutasi_uang_id: k.mutasi_uang_id.toLowerCase(), jumlah: k.jumlah }));
    const b = (m.bayar ?? null) as { tempat: "laci" | "rekening"; jumlah: number; referensi?: string | null } | null;
    return { kas, bayar: b ? { tempat: b.tempat, jumlah: b.jumlah, referensi: b.referensi ?? null } : null };
  }
  /** _cek_lampiran: kas_tunai entries, then bayar (today's session for laci); returns the session for bayar laci */
  private cekLampiran(c: Ctx, total: number, l: ReturnType<PembelianPalsu["lampiran"]>): string | null {
    let sisa = total;
    const lalu: { mutasi_uang_id: string; jumlah: number }[] = [];
    l.kas.forEach((e, i) => {
      const mu = this.i.mutasi.find((u) => u.id === e.mutasi_uang_id && u.tokoId === c.toko);
      if (!mu || mu.jenis !== "pembelian_tunai" || mu.jumlah >= 0) throw new Tolak("KAS_BUKAN_PEMBELIAN_TUNAI", { indeks: i + 1, mutasi_uang_id: e.mutasi_uang_id });
      const dipakai = this.alokasi.filter((a) => a.mutasiId === mu.id && a.sumber === "kas_tunai").reduce((a, x) => a + x.jumlah, 0)
        + lalu.filter((x) => x.mutasi_uang_id === mu.id).reduce((a, x) => a + x.jumlah, 0);
      if (dipakai + e.jumlah > -mu.jumlah) throw new Tolak("KAS_SUDAH_DIKAITKAN", { indeks: i + 1, mutasi_uang_id: mu.id, sisa: -mu.jumlah - dipakai });
      if (e.jumlah > sisa) throw new Tolak("BAYAR_LEBIH_DARI_SISA", { kolom: "kas_tunai", indeks: i + 1, sisa });
      sisa -= e.jumlah;
      lalu.push(e);
    });
    let sesi: string | null = null;
    if (l.bayar) {
      if (l.bayar.tempat === "laci") sesi = this.i.sesiHariIni(c);
      if (l.bayar.jumlah > sisa) throw new Tolak("BAYAR_LEBIH_DARI_SISA", { kolom: "bayar", sisa });
    }
    return sesi;
  }
  private tulisLampiran(c: Ctx, sup: string, d: Dok, l: ReturnType<PembelianPalsu["lampiran"]>, sesi: string | null): string | null {
    for (const e of l.kas) this.alokasiBaru(c, sup, d, e.jumlah, "kas_tunai", null, e.mutasi_uang_id, null);
    if (!l.bayar) return null;
    const r = this.tulisBayar(c, sup, "bayar", l.bayar.tempat, sesi, l.bayar.jumlah, l.bayar.referensi, null, null, null);
    this.alokasiBaru(c, sup, d, l.bayar.jumlah, "pembayaran", r.ps, null, null);
    return r.ps;
  }

  /** _pengaturan_pajak_berlaku: the row in force on a date (berlaku_mulai DESC, dibuat_pada DESC) */
  berlaku(toko: string, tgl: string): PengaturanPajakBaris | null {
    return [...(this.pajak[toko] ?? [])].filter((p) => p.berlakuMulai <= tgl)
      .sort((a, b) => b.berlakuMulai.localeCompare(a.berlakuMulai) || b.dibuatPada.localeCompare(a.dibuatPada))[0] ?? null;
  }

  /** _keputusan_ppn_aktif: the newest decision of a document that is not a 'pembalikan' and not undone, or null */
  keputusanAktif(d: Dok): KeputusanPalsu | null {
    return this.keputusan.filter((k) => k.jenis !== "pembalikan" && k.pembelianId === d.pembelian_id && k.ongkirId === d.pembagian_ongkir_id
      && !this.keputusan.some((r) => r.membalikId === k.id)).sort((a, b) => b.waktu.localeCompare(a.waktu) || b.urut - a.urut)[0] ?? null;
  }
  /** _tulis_keputusan_ppn (the audit row aside) */
  private tulisKeputusan(c: Ctx, d: Dok, jenis: KeputusanPalsu["jenis"], jumlah: number, alasan: string, membalik: string | null): string {
    const idK = this.i.idBaru("0c");
    this.urutKeputusan += 1;
    this.keputusan.push({ id: idK, tokoId: c.toko, pembelianId: d.pembelian_id, ongkirId: d.pembagian_ongkir_id, jenis, jumlah, alasan,
      membalikId: jenis === "pembalikan" ? membalik : null, tanggal: c.tanggal, waktu: c.waktu, dibuatOleh: c.nama, urut: this.urutKeputusan });
    return idK;
  }
  /** _balik_keputusan_ppn: a reversed document keeps no active decision (decision 270) */
  private balikKeputusan(c: Ctx, d: Dok, alasan: string): void {
    const k = this.keputusanAktif(d);
    if (k) this.tulisKeputusan(c, d, "pembalikan", k.jumlah, alasan, k.id);
  }
  /** _kredit_ppn_efektif: the active decision's verdict, else the document's own flag */
  private kreditEfektif(d: Dok, flag: boolean): boolean {
    const k = this.keputusanAktif(d);
    return k ? k.jenis === "dikreditkan" : flag;
  }

  /** _faktur_berlaku */
  fakturBerlaku(d: Dok): FakturPalsu | null {
    const fs = this.faktur.filter((f) => f.pembelianId === d.pembelian_id && f.ongkirId === d.pembagian_ongkir_id);
    if (fs.filter((f) => f.jenis === "diterima").length <= fs.filter((f) => f.jenis === "dibatalkan").length) return null;
    return fs.filter((f) => f.jenis === "diterima").sort((a, b) => b.urut - a.urut)[0] ?? null;
  }

  /**
   * [rev 3.48] _selisih_faktur (0455): the differences between a 'diterima' faktur row and its document now, with the definitions of
   * _catat_faktur's warnings (NPWP_FAKTUR_BEDA with the 15/16-digit equivalence, PPN_FAKTUR_BEDA's tolerance of Rp 1 per purchase line,
   * at least 1; a bill 1), the DPP against the purchase's dpp_nilai_lain (null on a freight bill), and a faktur dated after the document.
   * Null for a 'dibatalkan' row.
   */
  selisihFaktur(f: FakturPalsu): SelisihFaktur | null {
    if (f.jenis !== "diterima") return null;
    let sup: string, dppDok: number | null, ppnDok: number, tglDok: string, toleransi: number;
    if (f.pembelianId) {
      const b = this.pembelian.find((x) => x.id === f.pembelianId)!;
      sup = b.supplierId; dppDok = b.dppNilaiLain; ppnDok = b.ppn; tglDok = b.tanggalNota; toleransi = b.baris.length;
    } else {
      const o = this.ongkir.find((x) => x.id === f.ongkirId)!;
      sup = o.supplierId; dppDok = null; ppnDok = o.ppnTertera; tglDok = o.tanggalTagihan; toleransi = 1;
    }
    const npwp = this.supplier.find((x) => x.id === sup)?.npwp ?? null;
    const fn = f.npwpPenjual;
    const npwpBeda = fn !== null && npwp !== null && fn !== npwp && !(fn.length === 16 && npwp.length === 15 && fn === "0" + npwp);
    const batas = Math.max(toleransi, 1);
    const selisihDpp = dppDok === null || f.dpp === null ? null : f.dpp - dppDok;
    const dppBeda = selisihDpp === null ? null : Math.abs(selisihDpp) > batas;
    const selisihPpn = (f.ppn ?? 0) - ppnDok;
    const ppnBeda = Math.abs(selisihPpn) > batas;
    const setelah = f.tanggalFaktur !== null && f.tanggalFaktur > tglDok;
    return { npwp_beda: npwpBeda, selisih_dpp: selisihDpp, dpp_beda: dppBeda, selisih_ppn: selisihPpn, ppn_beda: ppnBeda, faktur_setelah_invoice: setelah,
      ada_selisih: npwpBeda || dppBeda === true || ppnBeda || setelah };
  }

  /** [rev 3.48] the newest check of a faktur row (the view's lateral: dibuat_pada, then id, descending; here the write order) */
  private cekTerbaru(fakturId: string): CekFakturPalsu | null {
    return this.cek.filter((x) => x.fakturMasukanId === fakturId).sort((a, b) => b.urut - a.urut)[0] ?? null;
  }

  /**
   * [rev 3.48] VCekFaktur (8.4, decisions 332-335) of one store: every active purchase of a supplier PKP at entry (or with a standing faktur),
   * every active freight bill whose ekspedisi is PKP, shows PPN or has a standing faktur; the posting date in [dari, sampai], ordered by
   * tanggal, nomor, dokumenId. Read class pajak (the adapter checks it).
   */
  cekFakturBaris(toko: string, f: FilterCekFaktur): BarisCekFaktur[] {
    const big = (n: number | null) => (n === null ? null : BigInt(n));
    const baris: BarisCekFaktur[] = [];
    const tambah = (jenis: "pembelian" | "ongkir", d: Dok, x: { id: string; nomor: string; tglDok: string; tanggal: string; supplierId: string;
      dpp: number | null; ppn: number; total: number }) => {
      const s = this.supplier.find((y) => y.id === x.supplierId)!;
      const fk = this.fakturBerlaku(d);
      const sl = fk ? this.selisihFaktur(fk) : null;
      const c = fk ? this.cekTerbaru(fk.id) : null;
      baris.push({
        jenis, dokumenId: x.id, nomor: x.nomor, tanggalDokumen: x.tglDok, tanggal: x.tanggal, supplierId: s.id, supplierNama: s.nama, supplierNpwp: s.npwp,
        dppInvoice: big(x.dpp), ppnInvoice: BigInt(x.ppn), totalInvoice: BigInt(x.total),
        fakturMasukanId: fk?.id ?? null, nomorFaktur: fk?.nomorFaktur ?? null, tanggalFaktur: fk?.tanggalFaktur ?? null, npwpPenjual: fk?.npwpPenjual ?? null,
        dppFaktur: big(fk?.dpp ?? null), ppnFaktur: big(fk?.ppn ?? null),
        npwpBeda: sl?.npwp_beda ?? null, selisihDpp: big(sl?.selisih_dpp ?? null), dppBeda: sl?.dpp_beda ?? null, selisihPpn: big(sl?.selisih_ppn ?? null),
        ppnBeda: sl?.ppn_beda ?? null, fakturSetelahInvoice: sl?.faktur_setelah_invoice ?? null, adaSelisih: sl?.ada_selisih ?? null,
        status: !fk ? "menunggu_faktur" : !c ? "belum_dicek" : c.hasil,
        cekId: c?.id ?? null, cekCatatan: c?.catatan ?? null, cekAdaSelisih: c?.adaSelisih ?? null, cekOleh: c?.dibuatOleh ?? null, cekOlehNama: c?.namaOleh ?? null,
        cekPada: c?.dibuatPada ?? null,
      });
    };
    for (const b of this.pembelian) {
      if (b.tokoId !== toko || b.jenis !== "pembelian" || this.pembelian.some((r) => r.membalikId === b.id)) continue;
      const d: Dok = { pembelian_id: b.id, pembagian_ongkir_id: null };
      if (!b.supplierPkp && !this.fakturBerlaku(d)) continue;
      tambah("pembelian", d, { id: b.id, nomor: b.nomorNota, tglDok: b.tanggalNota, tanggal: b.tanggal, supplierId: b.supplierId, dpp: b.dppNilaiLain, ppn: b.ppn, total: b.total });
    }
    for (const o of this.ongkir) {
      if (o.tokoId !== toko || o.jenis !== "ongkir" || this.ongkir.some((r) => r.membalikId === o.id)) continue;
      const d: Dok = { pembelian_id: null, pembagian_ongkir_id: o.id };
      const pkp = this.supplier.find((y) => y.id === o.supplierId)?.pkp ?? false;
      if (!pkp && !(o.ppnTertera > 0) && !this.fakturBerlaku(d)) continue;
      tambah("ongkir", d, { id: o.id, nomor: o.nomorTagihan, tglDok: o.tanggalTagihan, tanggal: o.tanggal, supplierId: o.supplierId, dpp: null, ppn: o.ppnTertera, total: o.jumlah });
    }
    const urut = (a: BarisCekFaktur, b: BarisCekFaktur) => a.tanggal.localeCompare(b.tanggal) || (a.nomor < b.nomor ? -1 : a.nomor > b.nomor ? 1 : 0) || a.dokumenId.localeCompare(b.dokumenId);
    return baris.filter((r) => r.tanggal >= f.dari && r.tanggal <= f.sampai && (!f.jenis || r.jenis === f.jenis) && (!f.status || r.status === f.status)).sort(urut);
  }

  /**
   * [rev 3.48] _aksi_cek_faktur_masukan (0455), in its order: caller (the role list, then admin_penuh), payload, the faktur row of this store,
   * its document not reversed, the row the document's standing 'diterima' faktur, catatan where 'beda' or a difference; then the row.
   * A record only: no money, no dapat_dikreditkan, no PPN decision changes.
   */
  private cekFaktur(c: Ctx, m: M) {
    this.senior(c);
    const salah = (kolom: string) => new Tolak("MUATAN_TIDAK_VALID", { kolom });
    const idF = typeof m.faktur_masukan_id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(m.faktur_masukan_id)
      ? m.faktur_masukan_id.toLowerCase() : null;
    if (!idF) throw salah("faktur_masukan_id");
    if (m.hasil !== "cocok" && m.hasil !== "beda") throw salah("hasil");
    const hasil = m.hasil;
    if (m.catatan !== undefined && m.catatan !== null && typeof m.catatan !== "string") throw salah("catatan");
    const catatan = typeof m.catatan === "string" ? (m.catatan.trim() || null) : null;
    if (catatan !== null && [...catatan].length > 200) throw salah("catatan");
    const f = this.faktur.find((x) => x.id === idF && x.tokoId === c.toko);
    if (!f) throw new Tolak("DOKUMEN_TIDAK_DITEMUKAN", { kolom: "faktur_masukan_id", faktur_masukan_id: idF });
    const d: Dok = { pembelian_id: f.pembelianId, pembagian_ongkir_id: f.ongkirId };
    if (this.tagihan(c.toko, d)?.dibalik) {
      throw f.pembelianId ? new Tolak("PEMBELIAN_SUDAH_DIBALIK", { pembelian_id: f.pembelianId }) : new Tolak("PEMBAGIAN_ONGKIR_SUDAH_DIBALIK", { pembagian_ongkir_id: f.ongkirId });
    }
    const berlaku = this.fakturBerlaku(d);
    if (f.jenis !== "diterima" || berlaku?.id !== f.id) throw new Tolak("FAKTUR_SUDAH_DIGANTI", { faktur_masukan_id: f.id, faktur_berlaku_id: berlaku?.id ?? null });
    const sl = this.selisihFaktur(f)!;
    if (catatan === null && (hasil === "beda" || sl.ada_selisih)) throw new Tolak("ALASAN_WAJIB", { kolom: "catatan", ada_selisih: sl.ada_selisih });
    this.urutCek += 1;
    const x: CekFakturPalsu = { id: this.i.idBaru("cf"), tokoId: c.toko, fakturMasukanId: f.id, hasil, catatan, adaSelisih: sl.ada_selisih, dibuatOleh: c.uid,
      namaOleh: c.nama, dibuatPada: c.waktu, urut: this.urutCek };
    this.cek.push(x);
    const { ada_selisih: _a, ...selisih } = sl;
    return { cek_faktur_masukan: { id: x.id, faktur_masukan_id: f.id, hasil, catatan, ada_selisih: x.adaSelisih }, selisih };
  }

  /** _catat_faktur */
  private catatFaktur(c: Ctx, d: Dok, f: M, per: Peringatan): { id: string; dapat: boolean } {
    let pkpSup: boolean, flag: boolean, pkpDok: boolean, ppnHitung: number, toleransi: number, sup: string;
    if (d.pembelian_id) {
      const b = this.pembelian.find((x) => x.id === d.pembelian_id)!;
      pkpSup = b.supplierPkp; flag = b.ppnDapatDikreditkan; pkpDok = b.pkpPembeli; ppnHitung = b.ppn; toleransi = b.baris.length; sup = b.supplierId;
    } else {
      const o = this.ongkir.find((x) => x.id === d.pembagian_ongkir_id)!;
      pkpSup = this.supplier.find((s) => s.id === o.supplierId)?.pkp ?? false; flag = o.ppnDikreditkan;
      pkpDok = this.berlaku(c.toko, o.tanggalTagihan)?.pkp ?? false; ppnHitung = o.ppnTertera; toleransi = 1; sup = o.supplierId;
    }
    const s = this.supplier.find((x) => x.id === sup)!;
    const st = this.fakturBerlaku(d);
    const jenis = f.jenis as "diterima" | "dibatalkan";
    let nomor: string | null, tgl: string | null, dpp: number | null, ppn: number | null;
    if (jenis === "diterima") {
      if (!pkpSup) throw new Tolak("FAKTUR_SUPPLIER_NON_PKP", { supplier_id: s.id });
      if (st) throw new Tolak("FAKTUR_SUDAH_DITERIMA", { nomor_faktur: st.nomorFaktur });
      nomor = String(f.nomor_faktur).replace(/[-.\s ]/g, ""); tgl = String(f.tanggal_faktur); dpp = Number(f.dpp); ppn = Number(f.ppn);
      if (tgl > c.tanggal) throw new Tolak("TANGGAL_DOKUMEN_TIDAK_VALID", { kolom: "tanggal_faktur" });
    } else {
      if (!st) throw new Tolak("FAKTUR_BELUM_DITERIMA");
      if (!String(f.alasan ?? "").trim()) throw new Tolak("ALASAN_WAJIB", { kolom: "alasan" });
      nomor = st.nomorFaktur; tgl = st.tanggalFaktur; dpp = st.dpp; ppn = st.ppn;
    }
    const pkpF = this.berlaku(c.toko, tgl!)?.pkp ?? false;
    const np = jenis === "diterima" && typeof f.npwp_penjual === "string" ? npwpDigit(f.npwp_penjual) : null;
    const idF = this.i.idBaru("fa");
    this.urutFaktur += 1;
    this.faktur.push({ id: idF, tokoId: c.toko, pembelianId: d.pembelian_id, ongkirId: d.pembagian_ongkir_id, jenis, nomorFaktur: nomor, tanggalFaktur: tgl,
      dpp, ppn, npwpPenjual: np, dapatDikreditkan: jenis === "diterima" && flag, tanggal: c.tanggal, alasan: (f.alasan as string | null) ?? null, dibuatPada: c.waktu, urut: this.urutFaktur });
    if (jenis === "diterima") {
      if (pkpF !== pkpDok) per("PKP_TANGGAL_BEDA", { pkp_nota: pkpDok, pkp_faktur: pkpF });
      // [rev 3.48] a Koreksi's copy keeps the NPWP of the faktur it copies, without step 6a's warnings again
      if (np && f.salinan !== true) {
        if (s.npwp === null || (np.length === 16 && s.npwp.length === 15 && np === "0" + s.npwp)) {
          // [rev 3.47] (decision 330) a caller who is not the owner never writes the shared row: the faktur is recorded, the NPWP is not stored
          if (s.npwp !== np && c.peran !== "pemilik" && this.dipakaiTokoLain(s.id, c.toko)) {
            per("NPWP_SUPPLIER_TIDAK_DIPERBARUI", { supplier_id: s.id, npwp: np });
          } else if (s.npwp !== np) {
            per("NPWP_SUPPLIER_DIPERBARUI", { supplier_id: s.id, npwp_lama: s.npwp, npwp: np });
            s.npwp = np;
          }
        } else if (np !== s.npwp) per("NPWP_FAKTUR_BEDA", { npwp_supplier: s.npwp, npwp_faktur: np });
      }
      if (Math.abs(ppn! - ppnHitung) > Math.max(toleransi, 1)) per("PPN_FAKTUR_BEDA", { dihitung: ppnHitung, tertera: ppn });
    }
    return { id: idF, dapat: jenis === "diterima" && flag };
  }

  /** _simpan_satu_pembelian (4.6 steps 4a-19), shared by simpan_pembelian and koreksi_pembelian */
  private simpanSatu(c: Ctx, n: M, per: Peringatan, opsi: { mengganti?: string; fakturSalin?: FakturPalsu | null; bukanPemilik?: boolean; persetujuan?: string; muatan?: M } = {}) {
    if (!this.stokAwal.includes(c.toko)) throw new Tolak("STOK_AWAL_BELUM_DIMUAT", { toko_id: c.toko });
    const s = this.supplier.find((x) => x.id === String(n.supplier_id).toLowerCase());
    if (!s) throw new Tolak("SUPPLIER_TIDAK_DITEMUKAN", { supplier_id: n.supplier_id });
    if (!s.aktif) throw new Tolak("SUPPLIER_NONAKTIF", { supplier_id: s.id });
    const isiPkp = s.pkp === null;
    const pkpSup = s.pkp ?? (typeof n.supplier_pkp === "boolean" ? n.supplier_pkp : null);
    if (pkpSup === null) throw new Tolak("SUPPLIER_PKP_BELUM_DIKETAHUI", { supplier_id: s.id });
    // [rev 3.47] (decision 330) storing the answer on the shared row: not by a caller who is not the owner while another store uses the
    // supplier; refused before the approval is used and before any write
    if (isiPkp && c.peran !== "pemilik" && this.dipakaiTokoLain(s.id, c.toko)) {
      throw new Tolak("PERAN_TIDAK_BOLEH", { kolom: "supplier_pkp", toko_lain: true, supplier_id: s.id });
    }
    const kunci = String(n.nomor_nota).trim().toLowerCase();
    const aktif = (b: BeliPalsu) => b.supplierId === s.id && b.jenis === "pembelian" && b.nomorKunci === kunci && !this.pembelian.some((r) => r.membalikId === b.id);
    const sini = this.pembelian.find((b) => b.tokoId === c.toko && aktif(b));
    if (sini) throw new Tolak("PEMBELIAN_GANDA", { pembelian_id: sini.id, tanggal: sini.tanggal });
    const lain = this.pembelian.find((b) => b.tokoId !== c.toko && aktif(b));
    if (lain) {
      const kode = this.i.toko.find((t) => t.id === lain.tokoId)?.kode;
      if (n.dokumen_lain_dikonfirmasi !== true) throw new Tolak("DOKUMEN_ADA_DI_TOKO_LAIN", { toko_kode: kode, tanggal: lain.tanggal });
      per("DOKUMEN_ADA_DI_TOKO_LAIN", { toko_kode: kode, tanggal: lain.tanggal, dikonfirmasi: true });
    }
    const tglNota = String(n.tanggal_nota);
    const tglTerima = String(n.tanggal_terima);
    if (tglNota > c.tanggal || tglNota < tambahHari(c.tanggal, -366)) throw new Tolak("TANGGAL_DOKUMEN_TIDAK_VALID", { kolom: "tanggal_nota" });
    if (tglTerima > c.tanggal || tglTerima < tambahHari(tglNota, -31)) throw new Tolak("TANGGAL_DOKUMEN_TIDAK_VALID", { kolom: "tanggal_terima" });
    const berlaku = this.berlaku(c.toko, tglNota);
    const pkpBeli = berlaku?.pkp ?? false;
    const p = berlaku ?? [...(this.pajak[c.toko] ?? [])].sort((a, b) => a.berlakuMulai.localeCompare(b.berlakuMulai))[0];
    if (!p) throw new Tolak("PENGATURAN_PAJAK_TIDAK_ADA", { tanggal: tglNota });
    const nonaktif: M[] = [];
    const info = (n.baris as M[]).map((bn, i) => {
      const b = this.i.barang.find((x) => x.id === String(bn.barang_id).toLowerCase());
      if (!b) throw new Tolak("BARANG_TIDAK_DITEMUKAN", { baris: i + 1 });
      if (b.tokoId !== c.toko) throw new Tolak("BARANG_TOKO_LAIN", { baris: i + 1, kode: b.kode, toko_pemilik: this.i.toko.find((t) => t.id === b.tokoId)?.kode });
      const sj = b.satuan.find((x) => x.id === String(bn.satuan_jual_id).toLowerCase());
      if (!sj) throw new Tolak("SATUAN_TIDAK_VALID", { baris: i + 1 });
      const q = milli(String(bn.qty));
      const qi = q * milli(sj.isi);
      if (!b.qtyPecahanBoleh && (q % 1000n !== 0n || qi % 1_000_000n !== 0n)) throw new Tolak("QTY_HARUS_BULAT", { baris: i + 1 });
      if (q % 100n !== 0n) throw new Tolak("QTY_PECAHAN_TIDAK_VALID", { baris: i + 1 });
      if (qi % 1000n !== 0n) throw new Tolak("QTY_TIDAK_VALID", { baris: i + 1 });
      if (!b.aktif) nonaktif.push({ baris: i + 1, kode: b.kode });
      return { b, sj, qty: String(bn.qty), harga: Number(bn.harga_satuan) };
    });
    for (const x of nonaktif) per("BARANG_NONAKTIF", x);
    // 9a. [rev 3.50] (decision 358) the purchase order this purchase realises
    const real = this.po?.realisasi(c, n, info, { supplierId: s.id, supplierPkp: pkpSup, koreksi: opsi.mengganti !== undefined }) ?? null;
    let h;
    try {
      h = hitungPembelian({
        pajak: { pkp: pkpBeli, aturan_pembulatan: p.aturanPembulatan, tarif_ppn_bp: p.tarifPpnBp, dpp_pembilang: p.dppPembilang, dpp_penyebut: p.dppPenyebut },
        supplier_pkp: pkpSup, harga_termasuk_ppn: n.harga_termasuk_ppn === true,
        baris: info.map((x) => ({ qty: x.qty, isi: x.sj.isi, harga_satuan: x.harga })),
      });
    } catch (e) {
      if (e instanceof GalatHitung) throw new Tolak(e.kode, e.rincian ?? null);
      throw e;
    }
    if (h.total !== n.total_tampil) {
      throw new Tolak("TOTAL_BEDA", { total: h.total, total_tampil: n.total_tampil, baris: h.baris.map((x) => ({ no_baris: x.no_baris, jumlah: x.jumlah, ppn: x.ppn })) });
    }
    // 5a. the senior's or the admin's entry: the owner approved exactly this payload; [rev 3.50] (decision 358) not when it matches its PO
    if (opsi.bukanPemilik && real?.cocok !== true) {
      if (!opsi.persetujuan) throw new Tolak("PO_TIDAK_COCOK", { ...real!.beda, po_id: real!.poId, perlu_persetujuan: true });
      this.i.pakai(c, opsi.persetujuan, "pembelian", h.total, { muatan: opsi.muatan });
    }
    let jt: string;
    if (n.cara_bayar === "tunai") jt = tglNota;
    else {
      jt = (n.jatuh_tempo as string | null | undefined) ?? tambahHari(tglNota, s.syarat[c.toko]?.tempoHari ?? s.tempoHari);
      if (jt < tglNota) throw new Tolak("TANGGAL_DOKUMEN_TIDAK_VALID", { kolom: "jatuh_tempo" });
    }
    const fk = (n.faktur ?? null) as M | null;
    if (fk) {
      if (!pkpSup) throw new Tolak("FAKTUR_SUPPLIER_NON_PKP", { supplier_id: s.id });
      if (String(fk.tanggal_faktur) > c.tanggal) throw new Tolak("TANGGAL_DOKUMEN_TIDAK_VALID", { kolom: "faktur.tanggal_faktur" });
    }
    const l = this.lampiran(n);
    const sesi = this.cekLampiran(c, h.total, l);
    const idB = this.i.idBaru("be");
    const beli: BeliPalsu = {
      id: idB, tokoId: c.toko, supplierId: s.id, jenis: "pembelian", nomorNota: String(n.nomor_nota), nomorKunci: kunci, tanggalNota: tglNota,
      tanggalTerima: tglTerima, tanggal: c.tanggal, waktu: c.waktu, caraBayar: n.cara_bayar as "tunai" | "tempo", jatuhTempo: jt,
      hargaTermasukPpn: n.harga_termasuk_ppn === true, supplierPkp: pkpSup, pkpPembeli: pkpBeli, ppnDapatDikreditkan: h.ppn_dapat_dikreditkan,
      hargaJual: h.harga_jual, dppNilaiLain: h.dpp_nilai_lain, ppn: h.ppn, pembulatanPajak: h.pembulatan_pajak, total: h.total, dasarBiaya: h.dasar_biaya, nilaiStok: h.nilai_stok,
      pembulatanNilai: h.pembulatan_nilai, membalikId: null, menggantiId: opsi.mengganti ?? null, alasan: null,
      catatan: (n.catatan as string | null | undefined) ?? null, poId: real?.poId ?? null,
      baris: h.baris.map((x, i) => ({
        id: this.i.idBaru("bf"), noBaris: x.no_baris, barangId: info[i]!.b.id, satuanJualId: info[i]!.sj.id, kodeBarang: info[i]!.b.kode,
        namaBarang: info[i]!.b.nama, satuan: info[i]!.sj.satuan, isi: x.isi, qty: x.qty, qtyDasar: x.qty_dasar, hargaSatuan: x.harga_satuan,
        jumlah: x.jumlah, hargaJual: x.harga_jual, ppn: x.ppn, pembulatan: x.pembulatan, dasarBiaya: x.dasar_biaya, biayaSatuan: x.biaya_satuan,
        poBarisId: real && typeof (n.baris as M[])[i]!.po_baris_id === "string" ? String((n.baris as M[])[i]!.po_baris_id).toLowerCase() : null,
      })),
    };
    this.pembelian.push(beli);
    if (isiPkp) s.pkp = pkpSup;
    // 14-15 stock in; a quantity below zero is settled by it
    const selesai: { barang_id: string; qty: string; nilai_hpp: number }[] = [];
    for (const x of beli.baris) {
      const b = this.i.barang.find((y) => y.id === x.barangId)!;
      const sebelum = b.stokMilli;
      const masuk = milli(x.qtyDasar);
      b.stokMilli += masuk;
      b.diubah = c.waktu;
      this.i.catatStok?.({ tokoId: b.tokoId, barangId: b.id, waktu: c.waktu, jenis: "pembelian", qtyMilli: masuk, hasilOpnameId: null, oleh: c.uid });
      if (sebelum < 0n) {
        const q = -sebelum < masuk ? -sebelum : masuk;
        const ada = selesai.find((z) => z.barang_id === b.id);
        if (ada) ada.qty = teksQty(milli(ada.qty) + q);
        else selesai.push({ barang_id: b.id, qty: teksQty(q), nilai_hpp: 0 });
      }
    }
    if (selesai.length) per("STOK_MINUS_DISELESAIKAN", { barang: selesai });
    const d: Dok = { pembelian_id: idB, pembagian_ongkir_id: null };
    let fakturId: string | null = null;
    if (fk) fakturId = this.catatFaktur(c, d, { ...fk, jenis: "diterima" }, per).id;
    else if (opsi.fakturSalin && pkpSup) {
      const f = opsi.fakturSalin;
      fakturId = this.catatFaktur(c, d, { jenis: "diterima", nomor_faktur: f.nomorFaktur, tanggal_faktur: f.tanggalFaktur, dpp: f.dpp, ppn: f.ppn,
        npwp_penjual: f.npwpPenjual, salinan: true }, per).id;
    }
    const bayarId = this.tulisLampiran(c, s.id, d, l, sesi);
    if (n.cara_bayar === "tunai" && l.kas.length === 0 && !l.bayar) per("PEMBELIAN_TUNAI_BELUM_DIBAYAR", { pembelian_id: idB });
    return {
      pembelian: this.pembelianJson(idB), penyelesaian: selesai, faktur_masukan_id: fakturId, pembayaran_supplier_id: bayarId,
      po: real ? { id: real.poId, nomor: real.nomor, status: this.po!.statusId(real.poId), cocok: real.cocok } : null,
    };
  }

  private pembelianJson(idB: string) {
    const b = this.pembelian.find((x) => x.id === idB)!;
    return {
      id: b.id, nomor_nota: b.nomorNota, tanggal: b.tanggal, jatuh_tempo: b.jatuhTempo, harga_jual: b.hargaJual, ppn: b.ppn,
      pembulatan_pajak: b.pembulatanPajak, total: b.total, dasar_biaya: b.dasarBiaya, nilai_stok: b.nilaiStok, pembulatan_nilai: b.pembulatanNilai,
      ppn_dapat_dikreditkan: b.ppnDapatDikreditkan, sisa_utang: this.sisa({ pembelian_id: b.id, pembagian_ongkir_id: null }), po_id: b.poId,
      baris: b.baris.map((x) => ({ id: x.id, no_baris: x.noBaris, lapisan_stok_id: x.id, qty_dasar: x.qtyDasar, biaya_satuan: x.biayaSatuan, po_baris_id: x.poBarisId })),
    };
  }

  /** _balik_pembelian (the layers aside: the stock goes out again) */
  private balikPembelian(c: Ctx, idLama: string, alasan: string, persetujuan: string, jenis: string, nilai: number, cocok: M) {
    const b = this.pembelian.find((x) => x.id === idLama && x.tokoId === c.toko && x.jenis === "pembelian");
    if (!b) throw new Tolak("PEMBELIAN_TIDAK_DITEMUKAN", { pembelian_id: idLama });
    if (this.pembelian.some((r) => r.membalikId === b.id)) throw new Tolak("PEMBELIAN_SUDAH_DIBALIK", { pembelian_id: b.id });
    const ids = new Set(b.baris.map((x) => x.id));
    const ongkir = this.ongkir.filter((o) => o.jenis === "ongkir" && !this.ongkir.some((r) => r.membalikId === o.id) && o.baris.some((x) => ids.has(x.barisPembelianId)))
      .map((o) => o.id).sort();
    if (ongkir.length) throw new Tolak("PEMBELIAN_ADA_ONGKIR", { pembagian_ongkir_id: ongkir });
    this.i.pakai(c, persetujuan, jenis, nilai, cocok);
    const idR = this.i.idBaru("be");
    this.pembelian.push({
      ...structuredClone(b), id: idR, jenis: "pembalikan", tanggal: c.tanggal, waktu: c.waktu, hargaJual: -b.hargaJual, dppNilaiLain: -b.dppNilaiLain, ppn: -b.ppn,
      pembulatanPajak: -b.pembulatanPajak, total: -b.total, dasarBiaya: -b.dasarBiaya, nilaiStok: -b.nilaiStok, pembulatanNilai: -b.pembulatanNilai,
      membalikId: b.id, menggantiId: null, alasan, catatan: null, poId: null, baris: [],
    });
    for (const x of b.baris) {
      const br = this.i.barang.find((y) => y.id === x.barangId)!;
      br.stokMilli -= milli(x.qtyDasar);
      br.diubah = c.waktu;
      this.i.catatStok?.({ tokoId: br.tokoId, barangId: br.id, waktu: c.waktu, jenis: "balik_pembelian", qtyMilli: -milli(x.qtyDasar), hasilOpnameId: null, oleh: c.uid });
    }
    const d: Dok = { pembelian_id: b.id, pembagian_ongkir_id: null };
    const f = this.fakturBerlaku(d);
    if (f) this.catatFaktur(c, d, { jenis: "dibatalkan", alasan: "pembelian dibalik" }, () => {});
    this.balikKeputusan(c, d, "pembelian dibalik");
    return { pembalikanId: idR, dibayar: this.alokasi.filter((a) => a.pembelianId === b.id).reduce((a, x) => a + x.jumlah, 0), faktur: f, lama: b };
  }

  /** The body of one purchase action; null when the action is not one of this part. */
  jalankan(aksi: string, c: Ctx, m: M, per: Peringatan): unknown {
    if (!(AKSI_BELI as readonly string[]).includes(aksi)) return null;
    this.pemanggil(aksi as Aksi, c);
    switch (aksi) {
      case "simpan_supplier": this.senior(c); return this.simpanSupplier(c, m, per);   // [rev 3.47] admin only where admin_penuh
      case "simpan_syarat_supplier": {
        this.senior(c);
        const s = this.supplier.find((x) => x.id === String(m.supplier_id).toLowerCase());
        if (!s) throw new Tolak("SUPPLIER_TIDAK_DITEMUKAN", { supplier_id: m.supplier_id });
        s.syarat[c.toko] = { tempoHari: Number(m.tempo_hari), catatan: (m.catatan as string | null | undefined) ?? null };
        return { syarat_supplier_toko: { id: `${s.id}/${c.toko}`, toko_id: c.toko, supplier_id: s.id, tempo_hari: s.syarat[c.toko]!.tempoHari, catatan: s.syarat[c.toko]!.catatan } };
      }
      case "impor_supplier": return this.imporSupplier(c, m);
      case "simpan_pembelian": {
        this.senior(c);
        bacaPo(m, "");
        const opsi: { bukanPemilik?: boolean; persetujuan?: string; muatan?: M } = {};
        if (this.bukanPemilik(c)) {
          this.bukanLaci(c, (m.bayar as M | null | undefined)?.tempat);
          if (m.dokumen_lain_dikonfirmasi === true) throw new Tolak("PERAN_TIDAK_BOLEH", { kolom: "dokumen_lain_dikonfirmasi", peran: c.peran });
          // [rev 3.50] (decision 358) with po_id, whether an approval is needed is known only at step 9a
          if (!m.persetujuan_id && !m.po_id) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "persetujuan_id" });
          const { versi: _v, persetujuan_id: _p, ...muatan } = m;
          opsi.bukanPemilik = true;
          if (m.persetujuan_id) opsi.persetujuan = String(m.persetujuan_id);
          opsi.muatan = muatan;
        }
        return this.simpanSatu(c, m, per, opsi);
      }
      case "catat_faktur_masukan": {
        this.senior(c);
        const d = this.dok(m);
        // [rev 3.48] (decision 336) a cancellation may name its faktur (optional; read on 'dibatalkan' only, ignored on 'diterima')
        let idF: string | null = null;
        if (m.jenis === "dibatalkan" && m.faktur_masukan_id !== undefined && m.faktur_masukan_id !== null) {
          if (typeof m.faktur_masukan_id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(m.faktur_masukan_id)) {
            throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "faktur_masukan_id" });
          }
          idF = m.faktur_masukan_id.toLowerCase();
        }
        this.tagihanAda(c, d);
        if (idF !== null) {
          // a faktur row of this store and of this exact document, else DOKUMEN_TIDAK_DITEMUKAN; the standing one, else FAKTUR_SUDAH_DIGANTI
          const f = this.faktur.find((x) => x.id === idF && x.tokoId === c.toko && x.pembelianId === d.pembelian_id && x.ongkirId === d.pembagian_ongkir_id);
          if (!f) throw new Tolak("DOKUMEN_TIDAK_DITEMUKAN", { kolom: "faktur_masukan_id", faktur_masukan_id: idF });
          const berlaku = this.fakturBerlaku(d);
          if (f.jenis !== "diterima" || berlaku?.id !== f.id) throw new Tolak("FAKTUR_SUDAH_DIGANTI", { faktur_masukan_id: f.id, faktur_berlaku_id: berlaku?.id ?? null });
        }
        const r = this.catatFaktur(c, d, m, per);
        // _kredit_ppn_efektif: the active decision's verdict, else the document's own flag
        const flag = d.pembelian_id ? this.pembelian.find((b) => b.id === d.pembelian_id)!.ppnDapatDikreditkan : this.ongkir.find((o) => o.id === d.pembagian_ongkir_id)!.ppnDikreditkan;
        return { faktur_masukan: { id: r.id, jenis: m.jenis, dapat_dikreditkan: r.dapat, kredit_efektif: this.kreditEfektif(d, flag) } };
      }
      case "cek_faktur_masukan": return this.cekFaktur(c, m);
      case "batalkan_pembelian": {
        const alasan = this.alasan(m);
        const idB = String(m.pembelian_id).toLowerCase();
        const total = this.pembelian.find((b) => b.id === idB && b.tokoId === c.toko && b.jenis === "pembelian")?.total ?? 0;
        const r = this.balikPembelian(c, idB, alasan, String(m.persetujuan_id), "batalkan_pembelian", total, { rujukan_id: idB });
        // [rev 3.56] the drawer cash that paid this bill is freed, up to the bill's credit: its own, then that of the bills it
        // replaced by Koreksi (nearest first, at most what each Koreksi carried); that money first goes back to the bill that
        // holds the cash row. As _aksi_batalkan_pembelian
        let kredit = r.dibayar;
        let batas = kredit;
        for (let di: BeliPalsu | undefined = r.lama; di && batas > 0;) {
          const dok: Dok = { pembelian_id: di.id, pembagian_ongkir_id: null };
          const kas = new Map<string, number>();
          for (const x of this.alokasi) if (x.pembelianId === di.id && x.sumber === "kas_tunai") kas.set(x.mutasiId!, (kas.get(x.mutasiId!) ?? 0) + x.jumlah);
          for (const [mu, jumlah] of kas) {
            const j = Math.min(jumlah, batas);
            if (j <= 0) continue;
            if (di.id !== idB) {
              const batal: Dok = { pembelian_id: idB, pembagian_ongkir_id: null };
              this.alokasiBaru(c, r.lama.supplierId, batal, -j, "pindahan", null, null, batal);
              this.alokasiBaru(c, r.lama.supplierId, dok, j, "pindahan", null, null, batal);
            }
            this.alokasiBaru(c, r.lama.supplierId, dok, -j, "kas_tunai", null, mu, null);
            kredit -= j;
            batas -= j;
          }
          const { id: idDi, menggantiId: idLama }: BeliPalsu = di;
          const dibawa = this.alokasi.find((x) => x.pembelianId === idDi && x.sumber === "pindahan" && x.jumlah > 0 && x.dariPembelianId === idLama)?.jumlah ?? 0;
          batas = Math.min(batas, dibawa);
          di = this.pembelian.find((x) => x.id === idLama);
        }
        if (kredit > 0) per("LEBIH_BAYAR_SUPPLIER", { jumlah: kredit });
        return { pembelian: { id: idB, status: "dibalik" }, pembalikan_id: r.pembalikanId, kredit_supplier: kredit, penyelesaian: [] };
      }
      case "koreksi_pembelian": {
        const alasan = this.alasan(m);
        const idB = String(m.pembelian_id).toLowerCase();
        const pg = m.pengganti as M;
        if (pg.bayar != null || pg.versi != null) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "pengganti" });
        bacaPo(pg, "pengganti.");
        const lama = this.pembelian.find((b) => b.id === idB && b.tokoId === c.toko && b.jenis === "pembelian");
        if (!lama) throw new Tolak("PEMBELIAN_TIDAK_DITEMUKAN", { pembelian_id: idB });
        if (String(pg.supplier_id).toLowerCase() !== lama.supplierId) throw new Tolak("KOREKSI_SUPPLIER_BEDA", { supplier_id: lama.supplierId });
        // 2a. [rev 3.50] (decision 362) the replacement keeps the old purchase's PO link: the same po_id (none when it had none).
        // [rev 3.50] (decision 371, replacing decisions 367 and 370) the received base quantity of each PO line before the
        // reversal (not clamped to the ordered quantity)
        if ((typeof pg.po_id === "string" ? pg.po_id.toLowerCase() : null) !== lama.poId) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "pengganti.po_id" });
        const garisPo = lama.poId !== null && this.po ? this.po.baris.filter((o) => o.poId === lama.poId).sort((x, y) => x.urutan - y.urutan) : [];
        const diterima = (o: (typeof garisPo)[number]): bigint => this.po!.diterima(o.id).qtyDasar;
        const diterimaSebelum = new Map(garisPo.map((o) => [o.id, diterima(o)]));
        const r = this.balikPembelian(c, idB, alasan, String(m.persetujuan_id), "koreksi_pembelian", Math.max(lama.total, Number(pg.total_tampil)),
          { rujukan_id: idB, pengganti: pg });
        const sendiri: { kode: string; rincian: unknown }[] = [];
        const d = this.simpanSatu(c, pg, (kode, rincian = null) => sendiri.push({ kode, rincian }), { mengganti: idB, fakturSalin: r.faktur });
        const baru = d.pembelian.id;
        // 4a. [rev 3.50] (decision 371, replacing decisions 367 and 370) the strict rule: no PO line ends with a smaller received
        // base quantity than before the Koreksi (unclamped: a clamp on an over-received line hid a decrease); else
        // MUATAN_TIDAK_VALID {kolom: 'pengganti.po_baris_id', po_baris_id: the first PO line (PO line order) that fell,
        // diterima_sebelum, diterima_sesudah}; the adapter puts everything back (cadangkan)
        for (const o of garisPo) {
          const sebelum = diterimaSebelum.get(o.id) ?? 0n;
          const sesudah = diterima(o);
          if (sesudah < sebelum) {
            throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "pengganti.po_baris_id", po_baris_id: o.id, diterima_sebelum: teksQty(sebelum),
              diterima_sesudah: teksQty(sesudah) });
          }
        }
        const pd = r.dibayar;
        const pindah = Math.max(Math.min(pd, this.sisa({ pembelian_id: baru, pembagian_ongkir_id: null })), 0);
        if (pindah > 0) {
          this.alokasiBaru(c, lama.supplierId, { pembelian_id: baru, pembagian_ongkir_id: null }, pindah, "pindahan", null, null, { pembelian_id: idB, pembagian_ongkir_id: null });
          this.alokasiBaru(c, lama.supplierId, { pembelian_id: idB, pembagian_ongkir_id: null }, -pindah, "pindahan", null, null, { pembelian_id: idB, pembagian_ongkir_id: null });
        }
        const lunas = this.sisa({ pembelian_id: baru, pembagian_ongkir_id: null }) === 0;
        for (const x of sendiri) if (!(lunas && x.kode === "PEMBELIAN_TUNAI_BELUM_DIBAYAR")) per(x.kode, x.rincian);
        if (pd > pindah) per("LEBIH_BAYAR_SUPPLIER", { jumlah: pd - pindah });
        return {
          pembelian_lama: { id: idB, status: "dibalik" }, pembalikan_id: r.pembalikanId,
          pembelian_baru: { ...d, pembelian: this.pembelianJson(baru) }, pindahan: pindah, kredit_supplier: pd - pindah,
        };
      }
      case "simpan_pembagian_ongkir": return this.simpanOngkir(c, m, per);
      case "batalkan_pembagian_ongkir": {
        const alasan = this.alasan(m);
        const idO = String(m.pembagian_ongkir_id).toLowerCase();
        const o = this.ongkir.find((x) => x.id === idO && x.tokoId === c.toko && x.jenis === "ongkir");
        if (!o) throw new Tolak("PEMBAGIAN_ONGKIR_TIDAK_DITEMUKAN", { pembagian_ongkir_id: idO });
        if (this.ongkir.some((r) => r.membalikId === idO)) throw new Tolak("PEMBAGIAN_ONGKIR_SUDAH_DIBALIK", { pembagian_ongkir_id: idO });
        this.i.pakai(c, String(m.persetujuan_id), "batalkan_pembagian_ongkir", o.jumlah, { rujukan_id: idO });
        const idR = this.i.idBaru("0e");
        this.ongkir.push({ ...structuredClone(o), id: idR, jenis: "pembalikan", tanggal: c.tanggal, waktu: c.waktu, jumlah: -o.jumlah,
          ppnTertera: -o.ppnTertera, nilaiDibagi: -o.nilaiDibagi, membalikId: idO, baris: [] });
        const d: Dok = { pembelian_id: null, pembagian_ongkir_id: idO };
        if (this.fakturBerlaku(d)) this.catatFaktur(c, d, { jenis: "dibatalkan", alasan: "pembagian ongkir dibalik" }, () => {});
        this.balikKeputusan(c, d, "pembagian ongkir dibalik");
        const dibayar = this.alokasi.filter((a) => a.ongkirId === idO).reduce((a, x) => a + x.jumlah, 0);
        if (dibayar > 0) per("LEBIH_BAYAR_SUPPLIER", { jumlah: dibayar });
        return { pembagian_ongkir: { id: idO, status: "dibalik" }, pembalikan_id: idR, kredit_supplier: dibayar };
      }
      case "kaitkan_kas_pembelian": {
        const d = this.dok(m);
        const jumlah = Number(m.jumlah);
        const t = this.tagihanAda(c, d);
        const mu = String(m.mutasi_uang_id).toLowerCase();
        this.cekLampiran(c, t.sisa, { kas: [{ mutasi_uang_id: mu, jumlah }], bayar: null });
        this.alokasiBaru(c, t.supplierId, d, jumlah, "kas_tunai", null, mu, null);
        return { alokasi_utang_supplier: { id: this.alokasi.at(-1)!.id, jumlah }, sisa_utang: this.sisa(d) };
      }
      case "bayar_supplier": return this.bayarSupplier(c, m);
      case "batalkan_pembayaran_supplier": return this.batalkanBayar(c, m);
      case "putuskan_ppn_masukan": return this.putuskanPpn(c, m);
    }
    return null;
  }

  /**
   * putuskan_ppn_masukan (4.6): the refusals in the SQL's order, then one decision row. Not mirrored: the audit row; the closed-period check is
   * empty in the SQL too. The buyer's PKP is read from the pengaturan_pajak rows the fake keeps.
   */
  private putuskanPpn(c: Ctx, m: M) {
    const salah = (kolom: string) => new Tolak("MUATAN_TIDAK_VALID", { kolom });
    if (m.versi !== 1) throw salah("versi");
    const d = this.dok(m);
    const jenis = m.jenis;
    if (jenis !== "dibebankan" && jenis !== "dikreditkan" && jenis !== "pembalikan") throw salah("jenis");
    const kid = typeof m.keputusan_id === "string" ? m.keputusan_id.toLowerCase() : null;
    if (jenis === "pembalikan" && kid === null) throw salah("keputusan_id");
    const alasan = this.alasan(m);
    if ([...alasan].length > 200) throw salah("alasan");
    this.tagihanAda(c, d);
    let flag: boolean, supPkp: boolean, ppn: number, tglDok: string;
    if (d.pembelian_id) {
      const b = this.pembelian.find((x) => x.id === d.pembelian_id)!;
      flag = b.ppnDapatDikreditkan; supPkp = b.supplierPkp === true; ppn = b.ppn; tglDok = b.tanggalNota;
    } else {
      const o = this.ongkir.find((x) => x.id === d.pembagian_ongkir_id)!;
      flag = o.ppnDikreditkan; supPkp = this.supplier.find((s) => s.id === o.supplierId)?.pkp === true; ppn = o.ppnTertera; tglDok = o.tanggalTagihan;
    }
    const aktif = this.keputusanAktif(d);
    let jumlah: number;
    if (jenis === "pembalikan") {
      if (!aktif || aktif.id !== kid) throw new Tolak("KEPUTUSAN_TIDAK_DITEMUKAN", { keputusan_id: kid });
      jumlah = aktif.jumlah;
    } else {
      if (aktif) throw new Tolak("KEPUTUSAN_PPN_SUDAH_ADA", { keputusan_id: aktif.id, jenis: aktif.jenis });
      if ((jenis === "dibebankan" && !flag) || (jenis === "dikreditkan" && (flag || !supPkp))) {
        throw new Tolak("KEPUTUSAN_PPN_TIDAK_SESUAI", { jenis, ppn_dapat_dikreditkan: flag, supplier_pkp: supPkp });
      }
      const f = this.fakturBerlaku(d);
      // [rev 3.8] (decision 220) a credit needs a PKP buyer: the standing faktur's day, else the document's own day
      if (jenis === "dikreditkan" && !(this.berlaku(c.toko, f ? f.tanggalFaktur! : tglDok)?.pkp ?? false)) {
        throw new Tolak("KEPUTUSAN_PPN_TIDAK_SESUAI", { jenis, sebab: "pembeli_non_pkp" });
      }
      jumlah = f?.ppn ?? ppn;
      if (jumlah < 1) throw new Tolak("KEPUTUSAN_PPN_TIDAK_SESUAI", { jenis, sebab: "ppn_nol" });
    }
    const idK = this.tulisKeputusan(c, d, jenis, jumlah, alasan, kid);
    return { keputusan_ppn_masukan: { id: idK, jenis, jumlah, kredit_efektif: this.kreditEfektif(d, flag) } };
  }

  /**
   * _supplier_dipakai_toko_lain: does a store other than `toko` use the supplier (its purchases, freight bills, supplier payments and their
   * allocations, or its own terms)? [rev 3.47] (decision 330) A caller who is not the owner never writes the shared row while it does. The fake
   * keeps no item's main supplier and no item waiting for a supplier by name, so those two uses of the database are not seen here.
   */
  private dipakaiTokoLain(idS: string, toko: string): boolean {
    const lain = (x: { tokoId: string; supplierId: string }) => x.tokoId !== toko && x.supplierId === idS;
    return this.pembelian.some(lain) || this.ongkir.some(lain) || this.bayar.some(lain) || this.alokasi.some(lain)
      || Object.keys(this.supplier.find((x) => x.id === idS)?.syarat ?? {}).some((t) => t !== toko);
  }

  private simpanSupplier(c: Ctx, m: M, per: Peringatan) {
    const s = m.supplier as M;
    const idS = (s.id as string | null | undefined)?.toLowerCase() ?? null;
    let row: SupplierPalsu;
    let lama: SupplierPalsu | null = null;
    if (idS) {
      const ada = this.supplier.find((x) => x.id === idS);
      if (!ada) throw new Tolak("SUPPLIER_TIDAK_DITEMUKAN", { supplier_id: idS });
      // [rev 3.47] a supplier is one row for both stores: only the owner changes one another store uses
      if (c.peran !== "pemilik" && this.dipakaiTokoLain(idS, c.toko)) {
        throw new Tolak("PERAN_TIDAK_BOLEH", { kolom: "supplier_id", toko_lain: true, supplier_id: idS });
      }
      lama = structuredClone(ada);
      row = { ...structuredClone(ada) };
    } else {
      row = { id: this.i.idBaru("5e"), nama: "", npwp: null, pkp: null, alamat: null, telepon: null, tempoHari: 0, hargaTermasukPpn: null, ekspedisi: false,
        catatan: null, aktif: true, syarat: {} };
    }
    const teks = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
    if (typeof s.nama === "string") row.nama = namaSupplier(s.nama);
    if ("npwp" in s) row.npwp = typeof s.npwp === "string" ? npwpDigit(s.npwp) : null;
    if ("pkp" in s) row.pkp = (s.pkp as boolean | null) ?? null;
    if ("harga_termasuk_ppn" in s) row.hargaTermasukPpn = (s.harga_termasuk_ppn as boolean | null) ?? null;
    if ("alamat" in s) row.alamat = teks(s.alamat);
    if ("telepon" in s) row.telepon = teks(s.telepon);
    if ("catatan" in s) row.catatan = teks(s.catatan);
    if (typeof s.tempo_hari === "number") row.tempoHari = s.tempo_hari;
    if (typeof s.ekspedisi === "boolean") row.ekspedisi = s.ekspedisi;
    if (typeof s.aktif === "boolean") row.aktif = s.aktif;
    if (!row.nama) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "supplier.nama" });
    const sama = this.supplier.find((x) => x.id !== row.id && namaKunci(x.nama) === namaKunci(row.nama));
    if (sama) throw new Tolak("NAMA_SUPPLIER_SUDAH_ADA", { supplier_id: sama.id });
    for (const x of this.supplier.filter((y) => y.id !== row.id && namaMirip(y.nama) === namaMirip(row.nama)).sort((a, b) => a.nama.localeCompare(b.nama))) {
      per("NAMA_SUPPLIER_MIRIP", { supplier_id: x.id, nama: x.nama });
    }
    if (lama) this.supplier.splice(this.supplier.findIndex((x) => x.id === row.id), 1, row);
    else this.supplier.push(row);
    if (row.npwp?.length === 15 && (!lama || lama.npwp !== row.npwp)) per("NPWP_15_DIGIT", { npwp: row.npwp });
    return { supplier: this.supplierJson(row), barang_ditautkan: 0 };
  }
  private supplierJson(s: SupplierPalsu) {
    return { id: s.id, nama: s.nama, npwp: s.npwp, pkp: s.pkp, alamat: s.alamat, telepon: s.telepon, tempo_hari: s.tempoHari,
      harga_termasuk_ppn: s.hargaTermasukPpn, ekspedisi: s.ekspedisi, catatan: s.catatan, aktif: s.aktif };
  }

  /** impor_supplier (4.6), all or nothing */
  private imporSupplier(_c: Ctx, m: M) {
    const sel = (r: M, k: string): string | null => {
      const v = r[k];
      if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean") return null;
      const t = String(v).replace(/^[ \t\r\n ]+|[ \t\r\n ]+$/g, "");
      return t === "" ? null : t;
    };
    const yaTidak = (v: string | null) => (v === null ? null : v.toLowerCase() === "ya" ? true : v.toLowerCase() === "tidak" ? false : undefined);
    const galat: M[] = [];
    const g = (baris: number, kolom: string, kode: string, pesan?: string) => galat.push({ lembar: "Supplier", baris, kolom, kode, pesan: pesan ?? PESAN_KODE[kode] ?? kode });
    const dilihat = new Set<string>();
    type Rencana = { baris: number; nama: string; kunci: string; npwp: string | null; pkp: boolean | null; alamat: string | null; telepon: string | null;
      tempo: number | null; htp: boolean | null; eks: boolean | null };
    const rencana: Rencana[] = [];
    const npwp15: M[] = [];
    const telnum: M[] = [];
    const daftar = [...((m.supplier ?? []) as M[])].sort((a, b) => Number(a.baris) - Number(b.baris));
    for (const r of daftar) {
      const baris = Number(r.baris);
      if (["a", "b", "c", "d", "e", "f", "g", "h"].every((k) => sel(r, k) === null)) continue;
      const a = sel(r, "a");
      if ((a ?? "").toUpperCase().startsWith("CONTOH")) { g(baris, "A", "BARIS_CONTOH"); continue; }
      if ((sel(r, "i") ?? "").includes("CONTOH - hapus")) { g(baris, "I", "BARIS_CONTOH"); continue; }
      const nama = typeof r.a === "string" || typeof r.a === "number" ? namaSupplier(String(r.a)) : "";
      if (a === null || nama.length < 1 || nama.length > 100) { g(baris, "A", "BARIS_TIDAK_VALID", "Nama 1-100 huruf"); continue; }
      const kunci = namaKunci(nama);
      if (dilihat.has(kunci)) { g(baris, "A", "NAMA_SUPPLIER_GANDA"); continue; }
      dilihat.add(kunci);
      let salah = false;
      let np: string | null = null;
      if (typeof r.b === "number") { g(baris, "B", "NPWP_SEBAGAI_ANGKA"); salah = true; }
      else if (sel(r, "b") !== null) {
        np = npwpDigit(sel(r, "b")!);
        if (!np || !/^[0-9]{15,16}$/.test(np)) { g(baris, "B", "NPWP_TIDAK_VALID"); salah = true; }
        else if (np.length === 15) npwp15.push({ baris, nama, npwp: np });
      }
      const pkp = yaTidak(sel(r, "c"));
      const htp = yaTidak(sel(r, "g"));
      const eks = yaTidak(sel(r, "h"));
      for (const [k, v] of [["C", pkp], ["G", htp], ["H", eks]] as const) if (v === undefined) { g(baris, k, "BARIS_TIDAK_VALID", "Ya atau Tidak"); salah = true; }
      const alamat = sel(r, "d");
      if ((alamat?.length ?? 0) > 200) { g(baris, "D", "BARIS_TIDAK_VALID", "Alamat paling panjang 200"); salah = true; }
      let tel = sel(r, "e");
      if (typeof r.e === "number") {
        if (!Number.isInteger(r.e) || r.e < 0) { g(baris, "E", "BARIS_TIDAK_VALID", "Telepon"); salah = true; }
        else { tel = String(r.e); telnum.push({ baris, nama, telepon: tel }); }
      }
      if ((tel?.length ?? 0) > 40) { g(baris, "E", "BARIS_TIDAK_VALID", "Telepon paling panjang 40"); salah = true; }
      let tempo: number | null = null;
      const f = sel(r, "f");
      if (f !== null) {
        const x = Number(f.replace(",", "."));
        if (!/^[0-9]+([.,]0+)?$/.test(f) || !Number.isInteger(x) || x < 0 || x > 365) { g(baris, "F", "BARIS_TIDAK_VALID", "Tempo 0-365 hari"); salah = true; }
        else tempo = x;
      }
      if (salah) continue;
      rencana.push({ baris, nama, kunci, npwp: np, pkp: pkp ?? null, alamat, telepon: tel, tempo, htp: htp ?? null, eks: eks ?? null });
    }
    if (galat.length) {
      throw new Tolak("IMPOR_ADA_GALAT", { baris: galat.sort((x, y) => Number(x.baris) - Number(y.baris) || String(x.kolom).localeCompare(String(y.kolom))) });
    }
    const mirip: M[] = [];
    for (const p of rencana) {
      const semua = [...rencana.map((x) => ({ nama: x.nama, kunci: x.kunci })), ...this.supplier.map((s) => ({ nama: s.nama, kunci: namaKunci(s.nama) }))];
      const sudah = new Set<string>();
      for (const x of semua.filter((x) => x.kunci !== p.kunci && namaMirip(x.nama) === namaMirip(p.nama)).sort((a, b) => a.nama.localeCompare(b.nama))) {
        if (sudah.has(x.nama)) continue;
        sudah.add(x.nama);
        mirip.push({ baris: p.baris, nama: p.nama, mirip_dengan: x.nama });
      }
    }
    let baru = 0;
    let ubah = 0;
    for (const p of rencana) {
      const ada = this.supplier.find((s) => namaKunci(s.nama) === p.kunci);
      if (!ada) {
        this.supplier.push({ id: this.i.idBaru("5e"), nama: p.nama, npwp: p.npwp, pkp: p.pkp, alamat: p.alamat, telepon: p.telepon, tempoHari: p.tempo ?? 0,
          hargaTermasukPpn: p.htp, ekspedisi: p.eks ?? false, catatan: null, aktif: true, syarat: {} });
        baru += 1;
      } else {
        const sebelum = JSON.stringify(ada);
        ada.nama = p.nama; ada.npwp = p.npwp ?? ada.npwp; ada.pkp = p.pkp ?? ada.pkp; ada.alamat = p.alamat ?? ada.alamat;
        ada.telepon = p.telepon ?? ada.telepon; ada.tempoHari = p.tempo ?? ada.tempoHari; ada.hargaTermasukPpn = p.htp ?? ada.hargaTermasukPpn;
        ada.ekspedisi = p.eks ?? ada.ekspedisi;
        if (JSON.stringify(ada) !== sebelum) ubah += 1;
      }
    }
    return {
      laporan: {
        supplier_baru: baru, supplier_diubah: ubah, barang_ditautkan: 0, mirip, npwp_15: npwp15, telepon_angka: telnum,
        tidak_ada_di_berkas: this.supplier.filter((s) => !dilihat.has(namaKunci(s.nama))).sort((a, b) => a.nama.localeCompare(b.nama))
          .map((s) => ({ supplier_id: s.id, nama: s.nama })),
        barang_belum_cocok: [], peringatan: [],
      },
    };
  }

  /** simpan_pembagian_ongkir (4.6) */
  private simpanOngkir(c: Ctx, m: M, per: Peringatan) {
    this.senior(c);
    const ids = ((m.baris_pembelian_id ?? m.pembelian_id) as string[]).map((x) => x.toLowerCase());
    const perPembelian = m.pembelian_id !== undefined;
    if (this.bukanPemilik(c)) {
      this.bukanLaci(c, (m.bayar as M | null | undefined)?.tempat);
      if (m.dokumen_lain_dikonfirmasi === true) throw new Tolak("PERAN_TIDAK_BOLEH", { kolom: "dokumen_lain_dikonfirmasi", peran: c.peran });
      if (!m.persetujuan_id) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "persetujuan_id" });
    }
    if (!this.stokAwal.includes(c.toko)) throw new Tolak("STOK_AWAL_BELUM_DIMUAT", { toko_id: c.toko });
    const sup = String(m.supplier_id).toLowerCase();
    const s = this.supplier.find((x) => x.id === sup);
    if (!s) throw new Tolak("SUPPLIER_TIDAK_DITEMUKAN", { supplier_id: sup });
    if (!s.aktif) throw new Tolak("SUPPLIER_NONAKTIF", { supplier_id: sup });
    if (!s.ekspedisi) throw new Tolak("SUPPLIER_BUKAN_EKSPEDISI", { supplier_id: sup });
    const nomor = String(m.nomor_tagihan);
    const aktif = (o: OngkirPalsu) => o.supplierId === sup && o.jenis === "ongkir" && o.nomorTagihan.trim().toLowerCase() === nomor.toLowerCase()
      && !this.ongkir.some((r) => r.membalikId === o.id);
    const sini = this.ongkir.find((o) => o.tokoId === c.toko && aktif(o));
    if (sini) throw new Tolak("TAGIHAN_ONGKIR_GANDA", { pembagian_ongkir_id: sini.id, tanggal: sini.tanggal });
    const lain = this.ongkir.find((o) => o.tokoId !== c.toko && aktif(o));
    if (lain) {
      const kode = this.i.toko.find((t) => t.id === lain.tokoId)?.kode;
      if (m.dokumen_lain_dikonfirmasi !== true) throw new Tolak("DOKUMEN_ADA_DI_TOKO_LAIN", { toko_kode: kode, tanggal: lain.tanggal });
      per("DOKUMEN_ADA_DI_TOKO_LAIN", { toko_kode: kode, tanggal: lain.tanggal, dikonfirmasi: true });
    }
    const tgl = String(m.tanggal_tagihan);
    if (tgl > c.tanggal) throw new Tolak("TANGGAL_DOKUMEN_TIDAK_VALID", { kolom: "tanggal_tagihan" });
    let barisIds: string[];
    if (perPembelian) {
      for (const p of ids) {
        const b = this.pembelian.find((x) => x.id === p && x.jenis === "pembelian");
        if (!b) throw new Tolak("PEMBELIAN_TIDAK_DITEMUKAN", { pembelian_id: p });
        if (b.tokoId !== c.toko) throw new Tolak("ONGKIR_TOKO_LAIN", { pembelian_id: p });
      }
      barisIds = this.pembelian.filter((b) => ids.includes(b.id)).sort((a, b) => a.id.localeCompare(b.id)).flatMap((b) => b.baris.map((x) => x.id));
    } else barisIds = ids;
    const metode = ((m.metode as string | null | undefined) ?? "volume") as "volume" | "nilai" | "qty";
    const kosong: string[] = [];
    const lines = barisIds.map((bid) => {
      const b = this.pembelian.find((x) => x.baris.some((y) => y.id === bid));
      if (!b) throw new Tolak("PEMBELIAN_TIDAK_DITEMUKAN", { baris_pembelian_id: bid });
      if (b.tokoId !== c.toko) throw new Tolak("ONGKIR_TOKO_LAIN", { baris_pembelian_id: bid });
      if (this.pembelian.some((r) => r.membalikId === b.id)) throw new Tolak("PEMBELIAN_SUDAH_DIBALIK", { pembelian_id: b.id, baris_pembelian_id: bid });
      const x = b.baris.find((y) => y.id === bid)!;
      const br = this.i.barang.find((y) => y.id === x.barangId)!;
      if (metode === "volume" && !br.volumeM3 && !kosong.includes(br.kode)) kosong.push(br.kode);
      return { x, br };
    });
    if (kosong.length) throw new Tolak("VOLUME_BARANG_KOSONG", { kode: kosong });
    const jumlah = Number(m.jumlah);
    const ppn = Number(m.ppn_tertera ?? 0);
    const pp = this.berlaku(c.toko, tgl);
    const dikreditkan = (s.pkp ?? false) && (pp?.pkp ?? false) && (pp?.ppnOngkirDikreditkan ?? false);
    const dibagi = jumlah - (dikreditkan ? ppn : 0);
    let bagi;
    try {
      bagi = bagiOngkir({ nilai_dibagi: dibagi, metode, baris: lines.map((l) => ({ qty_dasar: l.x.qtyDasar, volume_m3: l.br.volumeM3 ?? null, dasar_biaya: l.x.dasarBiaya })) });
    } catch (e) {
      if (e instanceof GalatHitung) throw new Tolak(e.kode, e.rincian ?? null);
      throw e;
    }
    bagi.baris.forEach((r, i) => { if (r.ongkir_satuan === 0) per("ONGKIR_NOL", { baris_pembelian_id: lines[i]!.x.id }); });
    if (this.bukanPemilik(c)) {
      const { versi: _v, persetujuan_id: _p, ...muatan } = m;
      this.i.pakai(c, String(m.persetujuan_id), "pembagian_ongkir", jumlah, { muatan });
    }
    let jt: string;
    if (m.cara_bayar === "tunai") jt = tgl;
    else {
      jt = (m.jatuh_tempo as string | null | undefined) ?? tambahHari(tgl, s.syarat[c.toko]?.tempoHari ?? s.tempoHari);
      if (jt < tgl) throw new Tolak("TANGGAL_DOKUMEN_TIDAK_VALID", { kolom: "jatuh_tempo" });
    }
    const l = this.lampiran(m);
    const sesi = this.cekLampiran(c, jumlah, l);
    const idO = this.i.idBaru("0e");
    const o: OngkirPalsu = {
      id: idO, tokoId: c.toko, supplierId: sup, jenis: "ongkir", nomorTagihan: nomor, tanggalTagihan: tgl, tanggal: c.tanggal, waktu: c.waktu, jumlah,
      ppnTertera: ppn, ppnDikreditkan: dikreditkan, nilaiDibagi: dibagi, caraBayar: m.cara_bayar as "tunai" | "tempo", jatuhTempo: jt, membalikId: null,
      baris: bagi.baris.map((r, i) => ({ id: this.i.idBaru("0f"), barisPembelianId: lines[i]!.x.id, bagian: r.bagian, ongkirSatuan: r.ongkir_satuan, bobot: r.bobot })),
    };
    this.ongkir.push(o);
    const bayarId = this.tulisLampiran(c, sup, { pembelian_id: null, pembagian_ongkir_id: idO }, l, sesi);
    const modal = (barisId: string, biaya: number) => biaya + this.ongkir.filter((x) => x.jenis === "ongkir" && !this.ongkir.some((r) => r.membalikId === x.id))
      .flatMap((x) => x.baris).filter((b) => b.barisPembelianId === barisId).reduce((a, b) => a + b.ongkirSatuan, 0);
    return {
      pembagian_ongkir: {
        id: idO, jumlah, nilai_dibagi: dibagi, ppn_dikreditkan: dikreditkan, pembulatan_nilai: bagi.pembulatan_nilai, jatuh_tempo: jt,
        sisa_utang: this.sisa({ pembelian_id: null, pembagian_ongkir_id: idO }),
        baris: o.baris.map((b, i) => ({ baris_pembelian_id: b.barisPembelianId, bobot: b.bobot, bagian: b.bagian, ongkir_satuan: b.ongkirSatuan,
          modal: modal(b.barisPembelianId, lines[i]!.x.biayaSatuan) })),
      },
      pembayaran_supplier_id: bayarId,
    };
  }

  /** [rev 3.49] MutasiKasKantor's `pembayaranSupplier { id referensi supplier { nama } }` of a store's payment row. */
  infoBayar(toko: string, id: string): { id: string; referensi: string | null; supplierNama: string } | null {
    const p = this.bayar.find((x) => x.id === id && x.tokoId === toko);
    return p ? { id: p.id, referensi: p.referensi, supplierNama: this.supplier.find((x) => x.id === p.supplierId)?.nama ?? "" } : null;
  }

  /** bayar_supplier (4.8) */
  private bayarSupplier(c: Ctx, m: M) {
    this.senior(c);
    const sup = String(m.supplier_id).toLowerCase();
    const tempat = m.tempat as TempatUang;
    const jumlah = Number(m.jumlah);
    const norm = (t: M): Dok => ({ pembelian_id: (t.pembelian_id as string | null | undefined)?.toLowerCase() ?? null,
      pembagian_ongkir_id: (t.pembagian_ongkir_id as string | null | undefined)?.toLowerCase() ?? null });
    const alok = ((m.alokasi ?? []) as M[]).map((a) => ({ ...norm(a), jumlah: Number(a.jumlah) }));
    const kredit = ((m.kredit ?? []) as M[]).map((k) => ({ dari: norm(k.dari as M), ke: norm(k.ke as M), jumlah: Number(k.jumlah) }));
    // [rev 3.49] (decision 342) the office cash: the owner and the admin only
    if (tempat === "kas" && c.peran !== "pemilik" && c.peran !== "admin") throw new Tolak("PERAN_TIDAK_BOLEH", { kolom: "tempat", peran: c.peran });
    if (this.bukanPemilik(c)) {
      this.bukanLaci(c, tempat);
      if (kredit.length) throw new Tolak("PERAN_TIDAK_BOLEH", { kolom: "kredit", peran: c.peran });
      if (!m.persetujuan_id) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "persetujuan_id" });
    }
    const tot = alok.reduce((a, x) => a + x.jumlah, 0);
    if (jumlah !== tot) throw new Tolak("BAYAR_ALOKASI_TIDAK_SAMA", { jumlah, dialokasikan: tot });
    if (jumlah === 0 && kredit.length === 0) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "jumlah" });
    if (!this.supplier.some((s) => s.id === sup)) throw new Tolak("SUPPLIER_TIDAK_DITEMUKAN", { supplier_id: sup });
    // [rev 3.49] (decisions 337, 338) kas before the first selling day is refused as the database does (the fake checks no rekening date),
    // and a payment from kas needs the balance, before any approval is used
    if (jumlah > 0 && tempat === "kas" && c.tanggal < this.tokoDari(c).mulaiJual) throw new Tolak("BELUM_MULAI_JUAL", { mulai_jual: this.tokoDari(c).mulaiJual });
    const sesi = jumlah > 0 && tempat === "laci" ? this.i.sesiHariIni(c) : null;
    if (jumlah > 0 && tempat === "kas") cekSaldoKas(this.i.mutasi, c.toko, jumlah);
    const sisa = new Map<string, number>();
    alok.forEach((e, i) => {
      const t = this.tagihan(c.toko, e);
      if (!t || t.supplierId !== sup) throw new Tolak("TAGIHAN_TIDAK_DITEMUKAN", { indeks: i + 1 });
      if (t.dibalik) throw new Tolak(e.pembelian_id ? "PEMBELIAN_SUDAH_DIBALIK" : "PEMBAGIAN_ONGKIR_SUDAH_DIBALIK", { indeks: i + 1 });
      if (e.jumlah > t.sisa) throw new Tolak("BAYAR_LEBIH_DARI_SISA", { indeks: i + 1, sisa: t.sisa });
      sisa.set(dokKunci(e), t.sisa - e.jumlah);
    });
    kredit.forEach((k, i) => {
      const t = this.tagihan(c.toko, k.dari);
      const t2 = this.tagihan(c.toko, k.ke);
      if (!t || !t2 || t.supplierId !== sup || t2.supplierId !== sup) throw new Tolak("TAGIHAN_TIDAK_DITEMUKAN", { indeks: i + 1, kolom: "kredit" });
      if (t2.dibalik) throw new Tolak(k.ke.pembelian_id ? "PEMBELIAN_SUDAH_DIBALIK" : "PEMBAGIAN_ONGKIR_SUDAH_DIBALIK", { indeks: i + 1, kolom: "kredit" });
      const a = dokKunci(k.dari);
      const b = dokKunci(k.ke);
      if (!sisa.has(a)) sisa.set(a, t.sisa);
      if (!sisa.has(b)) sisa.set(b, t2.sisa);
      if (a === b || sisa.get(a)! >= 0 || k.jumlah > -sisa.get(a)! || k.jumlah > sisa.get(b)!) {
        throw new Tolak("KREDIT_TIDAK_CUKUP", { indeks: i + 1, kredit: Math.max(-sisa.get(a)!, 0), sisa: sisa.get(b) });
      }
      sisa.set(a, sisa.get(a)! + k.jumlah);
      sisa.set(b, sisa.get(b)! - k.jumlah);
    });
    if (this.bukanPemilik(c)) {
      const { versi: _v, persetujuan_id: _p, ...muatan } = m;
      this.i.pakai(c, String(m.persetujuan_id), "bayar_supplier", jumlah, { muatan });
    }
    let r: { ps: string; mu: string } | null = null;
    if (jumlah > 0) {
      r = this.tulisBayar(c, sup, "bayar", tempat, sesi, jumlah, (m.referensi as string | null | undefined) ?? null, (m.catatan as string | null | undefined) ?? null, null, null);
      for (const e of alok) this.alokasiBaru(c, sup, e, e.jumlah, "pembayaran", r.ps, null, null);
    }
    for (const k of kredit) {
      this.alokasiBaru(c, sup, k.dari, -k.jumlah, "pindahan", null, null, k.dari);
      this.alokasiBaru(c, sup, k.ke, k.jumlah, "pindahan", null, null, k.dari);
    }
    const ke = (kunci: string): Dok => (this.pembelian.some((b) => b.id === kunci) ? { pembelian_id: kunci, pembagian_ongkir_id: null } : { pembelian_id: null, pembagian_ongkir_id: kunci });
    return {
      pembayaran_supplier: jumlah > 0 ? { id: r!.ps, jumlah, tempat } : null, mutasi_uang_id: r?.mu ?? null,
      tagihan: [...sisa.keys()].sort().map((k) => ({ id: k, sisa_sesudah: this.sisa(ke(k)) })),
    };
  }

  /** batalkan_pembayaran_supplier (4.8) */
  private batalkanBayar(c: Ctx, m: M) {
    const alasan = this.alasan(m);
    const idP = String(m.pembayaran_supplier_id).toLowerCase();
    const tarik = m.tarik == null ? null : (m.tarik as M[]).map((t) => ({
      pembelian_id: (t.pembelian_id as string | null | undefined)?.toLowerCase() ?? null,
      pembagian_ongkir_id: (t.pembagian_ongkir_id as string | null | undefined)?.toLowerCase() ?? null, jumlah: Number(t.jumlah),
    }));
    const ps = this.bayar.find((x) => x.id === idP && x.tokoId === c.toko);
    if (!ps || ps.jenis !== "bayar") throw new Tolak("PEMBAYARAN_SUPPLIER_TIDAK_DITEMUKAN", { pembayaran_supplier_id: idP });
    if (this.bayar.some((r) => r.membalikId === idP)) throw new Tolak("PEMBAYARAN_SUPPLIER_SUDAH_DIBALIK", { pembayaran_supplier_id: idP });
    this.i.pakai(c, String(m.persetujuan_id), "batalkan_pembayaran_supplier", ps.jumlah, { rujukan_id: idP });
    const sesi = ps.tempat === "laci" ? this.i.sesiHariIni(c) : null;
    let bills: (Dok & { jumlah: number })[];
    if (!tarik) {
      const pindah: M[] = [];
      bills = [];
      for (const a of this.alokasi.filter((x) => x.pembayaranId === idP)) {
        const d: Dok = { pembelian_id: a.pembelianId, pembagian_ongkir_id: a.ongkirId };
        const t = this.tagihan(c.toko, d)!;
        const keluar = this.alokasi.some((x) => x.sumber === "pindahan" && x.jumlah < 0 && x.pembelianId === a.pembelianId && x.ongkirId === a.ongkirId
          && x.waktu >= ps.waktu && x.aksi !== ps.aksi);
        // [rev 3.56] or the bill has been paid less than what is taken back (an earlier tarik took it)
        if (t.dibalik || keluar || t.total - t.sisa < a.jumlah) {
          pindah.push({ id: dokKunci(d), nomor: t.nomor, dipindah_ke: [...new Set(this.alokasi.filter((y) => y.sumber === "pindahan" && y.jumlah > 0
            && ((a.pembelianId && y.dariPembelianId === a.pembelianId) || (a.ongkirId && y.dariOngkirId === a.ongkirId)))
            .map((y) => (y.pembelianId ?? y.ongkirId)!))] });
        }
        bills.push({ ...d, jumlah: a.jumlah });
      }
      if (pindah.length) throw new Tolak("PEMBAYARAN_SUDAH_DIPINDAH", { tagihan: pindah });
    } else {
      let tot = 0;
      const dipakai = new Map<string, number>();
      tarik.forEach((e, i) => {
        const t = this.tagihan(c.toko, e);
        if (!t || t.supplierId !== ps.supplierId) throw new Tolak("TAGIHAN_TIDAK_DITEMUKAN", { indeks: i + 1 });
        // a bill named twice counts with the sum of its entries; a reversed bill at most its credit, [rev 3.8] (decision 221)
        // any other at most what it has been paid
        const j = (dipakai.get(dokKunci(e)) ?? 0) + e.jumlah;
        dipakai.set(dokKunci(e), j);
        if (t.dibalik && j > -t.sisa) throw new Tolak("TARIK_LEBIH_DARI_KREDIT", { indeks: i + 1, kredit: Math.max(-t.sisa, 0) });
        if (!t.dibalik && j > t.total - t.sisa) throw new Tolak("TARIK_LEBIH_DARI_KREDIT", { indeks: i + 1, dibayar: Math.max(t.total - t.sisa, 0) });
        tot += e.jumlah;
      });
      if (tot !== ps.jumlah) throw new Tolak("TARIK_TIDAK_SAMA", { jumlah: ps.jumlah, ditarik: tot });
      bills = tarik;
    }
    const r = this.tulisBayar(c, ps.supplierId, "pembalikan", ps.tempat, sesi, -ps.jumlah, ps.referensi, null, alasan, idP);
    for (const e of bills) this.alokasiBaru(c, ps.supplierId, e, -e.jumlah, "pembayaran", r.ps, null, null);
    return {
      pembayaran_supplier: { id: r.ps, membalik_pembayaran_id: idP, jumlah: -ps.jumlah, tempat: ps.tempat }, mutasi_uang_id: r.mu,
      tagihan: bills.map((e) => ({ id: dokKunci(e), sisa_sesudah: this.sisa(e) })),
    };
  }
}
