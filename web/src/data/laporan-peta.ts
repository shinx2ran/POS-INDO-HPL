// Maps the rows of the report queries (baca.gql, 8.4) to the types of jenis-laporan.ts. Money comes back as
// Int64 (a string or a number depending on the SDK) and is kept exact as bigint.
import { normalUuid } from "@pos/kontrak";
import type {
  BarisHarian,
  BarisMargin,
  BarisPenjualan,
  BarisPiutang,
  BarisStok,
  BarisStokBulan,
  BarisStokBulanNilai,
  BarisStokNilai,
  KelompokUmur,
} from "./jenis-laporan.ts";

type R = Record<string, unknown>;

const u = (v: unknown): string => String(normalUuid(v));
const uN = (v: unknown): string | null => (v === null || v === undefined ? null : u(v));
const s = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));
const t = (v: unknown): string => String(v ?? "");
const q = (v: unknown): string => String(v ?? "0.000");
const b = (v: unknown): boolean => v === true;
const big = (v: unknown): bigint => (v === null || v === undefined ? 0n : BigInt(v as string | number | bigint));
const bigN = (v: unknown): bigint | null => (v === null || v === undefined ? null : big(v));

export const peta = {
  stok: (r: R): BarisStok => ({
    barangId: u(r.barangId), kode: t(r.kode), nama: t(r.nama), kategori: s(r.kategori), satuanDasar: t(r.satuanDasar), aktif: r.aktif !== false,
    stok: q(r.stok), stokMinimum: s(r.stokMinimum), diBawahMinimum: b(r.diBawahMinimum), qtyTerbuka: q(r.qtyTerbuka), adaStokMinus: b(r.adaStokMinus),
    supplierUtamaId: uN(r.supplierUtamaId), supplierUtama: s(r.supplierUtama), supplierUtamaTertunda: b(r.supplierUtamaTertunda),
  }),
  stokNilai: (r: R): BarisStokNilai => ({
    ...peta.stok(r), nilaiStok: big(r.nilaiStok), nilaiLapisan: big(r.nilaiLapisan), nilaiTerbukaSementara: big(r.nilaiTerbukaSementara),
    biayaTerakhir: bigN(r.biayaTerakhir),
  }),
  stokBulan: (r: R): BarisStokBulan => ({
    barangId: u(r.barangId), kode: t(r.kode), nama: t(r.nama), kategori: s(r.kategori), satuanDasar: t(r.satuanDasar), aktif: r.aktif !== false,
    bulan: t(r.bulan), akhirBulan: t(r.akhirBulan), stokAkhir: q(r.stokAkhir),
  }),
  stokBulanNilai: (r: R): BarisStokBulanNilai => ({ ...peta.stokBulan(r), nilaiAkhir: big(r.nilaiAkhir) }),
  penjualan: (r: R): BarisPenjualan => ({
    tanggal: t(r.tanggal), arah: r.arah === "balik" ? "balik" : "jual", notaId: u(r.notaId), barisNotaId: u(r.barisNotaId), nomor: t(r.nomor),
    tanggalNota: t(r.tanggalNota), asal: t(r.asal), jenisNota: t(r.jenisNota), status: t(r.status), kasirUid: t(r.kasirUid), kasirNama: t(r.kasirNama),
    diakhiriOleh: s(r.diakhiriOleh), pelangganId: u(r.pelangganId), pembeliNama: t(r.pembeliNama), metode: s(r.metode),
    jenisBaris: r.jenisBaris === "ongkir" ? "ongkir" : "barang", barangId: uN(r.barangId), kodeBarang: s(r.kodeBarang), namaBarang: t(r.namaBarang),
    kategori: s(r.kategori), satuan: s(r.satuan), qty: q(r.qty), qtyDasar: q(r.qtyDasar), jumlah: big(r.jumlah), hargaJual: big(r.hargaJual),
    dppNilaiLain: big(r.dppNilaiLain), ppn: big(r.ppn), ppnTidakDikurangi: big(r.ppnTidakDikurangi), pembulatan: big(r.pembulatan),
  }),
  harian: (r: R): BarisHarian => ({
    tanggal: t(r.tanggal), metode: t(r.metode), masuk: big(r.masuk), kembali: big(r.kembali), jumlah: big(r.jumlah), pindahan: big(r.pindahan),
    pelunasan: big(r.pelunasan),
  }),
  margin: (r: R): BarisMargin => ({
    tanggal: t(r.tanggal), arah: t(r.arah) as BarisMargin["arah"], notaId: uN(r.notaId), barisNotaId: uN(r.barisNotaId), nomor: s(r.nomor),
    jenisNota: s(r.jenisNota), kasirUid: s(r.kasirUid), pelangganId: uN(r.pelangganId), jenisBaris: s(r.jenisBaris), barangId: uN(r.barangId),
    kodeBarang: s(r.kodeBarang), namaBarang: t(r.namaBarang), kategori: s(r.kategori), qtyDasar: q(r.qtyDasar), hargaJual: big(r.hargaJual),
    hpp: big(r.hpp), margin: big(r.margin), selisihStok: big(r.selisihStok),
  }),
  piutang: (r: R): BarisPiutang => ({
    pelangganId: u(r.pelangganId), pelangganKode: t(r.pelangganKode), pelangganNama: t(r.pelangganNama),
    jenis: r.jenis === "piutang_awal" ? "piutang_awal" : "nota", notaId: uN(r.notaId), piutangAwalId: uN(r.piutangAwalId), nomor: t(r.nomor),
    tanggal: t(r.tanggal), jatuhTempo: s(r.jatuhTempo), jumlahAwal: big(r.jumlahAwal), sisa: big(r.sisa), umurHari: Number(r.umurHari ?? 0),
    kelompokUmur: t(r.kelompokUmur) as KelompokUmur, lewat: b(r.lewat), batchSaldoAwalId: uN(r.batchSaldoAwalId), nomorBatch: s(r.nomorBatch),
    dimuatPada: s(r.dimuatPada), dimuatKemudian: b(r.dimuatKemudian),
  }),
};

/** Optional query variables: a filter left out (undefined, null or "") is not sent, so the query drops its condition. */
export function tanpaKosong(o: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ""));
}
