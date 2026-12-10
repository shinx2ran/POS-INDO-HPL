// The fake backend's purchase and input-PPN report reads (8.4, class pembelian and pajak), computed from the
// purchases, lines, freight bills, fakturs and payments the fake keeps (palsu-beli.ts). The fake has no PPN
// decisions (putuskan_ppn_masukan, palsu-beli.ts) are read here: an active decision sets the status (dibebankan, or its
// verdict on the credit), `perlu_keputusan` is "waiting for the faktur for more than 60 days, no decision" or "a decision
// on a document whose PPN is now 0"; beda_pkp is only its first clause (the standing faktur's day has another PKP than the document's). The cost rows of the decisions are
// the decisions kept; a store that has no purchase, freight bill or decision at all gets two fixed invented rows (the report
// screens' sample). NOT the authority. All data is invented.
import type {
  BarisKeputusanPpn,
  BarisOngkir,
  BarisPembelian,
  BarisPembelianBaris,
  BarisPerluKeputusan,
  BarisPpnMasukan,
  FilterKeputusanPpn,
  FilterOngkir,
  FilterPembelian,
  FilterPembelianBaris,
  FilterPpnMasukan,
  KeadaanPpn,
} from "./jenis-laporan.ts";
import type { BarangPalsu } from "./palsu-dasar.ts";
import { selisihHari } from "./palsu-dasar.ts";
import type { PembelianPalsu } from "./palsu-beli.ts";
import { qty3 } from "./palsu-laporan.ts";

export interface DataBeli {
  toko: string;
  hari: string;
  tetap: boolean;
  beli: PembelianPalsu;
  barang: BarangPalsu[];
}

type Beli = PembelianPalsu["pembelian"][number];
type Ongkir = PembelianPalsu["ongkir"][number];

const big = (n: number): bigint => BigInt(n);

function keadaan(d: DataBeli, dok: { pembelian_id: string | null; pembagian_ongkir_id: string | null }, ppnDok: number, kredit: boolean, tanggalNota: string, dibalik: boolean, pkpDok: boolean): KeadaanPpn {
  const faktur = d.beli.fakturBerlaku(dok);
  const ppn = faktur?.ppn ?? ppnDok;
  const k = d.beli.keputusanAktif(dok);
  const kreditEfektif = k ? k.jenis === "dikreditkan" : kredit;
  const status = dibalik ? "dibalik" : ppn === 0 ? (k?.jenis ?? "tanpa_ppn") : k?.jenis === "dibebankan" ? "dibebankan" : !kreditEfektif ? "biaya" : faktur ? "dikreditkan" : "menunggu_faktur";
  const umur = status === "menunggu_faktur" ? selisihHari(tanggalNota, d.hari) : null;
  // beda_pkp, its first clause: the standing faktur's day has another PKP than the document's (PKP_TANGGAL_BEDA)
  const bedaPkp = !!faktur && (d.beli.berlaku(d.toko, faktur.tanggalFaktur ?? "")?.pkp ?? false) !== pkpDok;
  return {
    fakturDiterima: !!faktur, nomorFaktur: faktur?.nomorFaktur ?? null, tanggalFaktur: faktur?.tanggalFaktur ?? null, kreditEfektif, statusPpnMasukan: status,
    keputusanPpn: k?.jenis ?? null, keputusanPpnJumlah: k ? big(k.jumlah) : null, keputusanPpnTanggal: k?.tanggal ?? null, keputusanPpnAlasan: k?.alasan ?? null,
    bedaPkp, umurHari: umur,
    perluKeputusan: status !== "dibalik" && status !== "tanpa_ppn" && ((!k && (bedaPkp || (umur !== null && umur > 60))) || (!!k && ppn === 0)),
  };
}

/** the standing faktur's PPN, null without one */
const faktur = (d: DataBeli, dok: { pembelian_id: string | null; pembagian_ongkir_id: string | null }): bigint | null => {
  const p = d.beli.fakturBerlaku(dok)?.ppn;
  return p === null || p === undefined ? null : big(p);
};
const supNama = (d: DataBeli, id: string) => d.beli.supplier.find((s) => s.id === id)?.nama ?? "";
const dibalikBeli = (d: DataBeli, b: Beli) => b.jenis === "pembalikan" || d.beli.pembelian.some((r) => r.membalikId === b.id);
const dibalikOngkir = (d: DataBeli, o: Ongkir) => o.jenis === "pembalikan" || d.beli.ongkir.some((r) => r.membalikId === o.id);
const ongkirAktif = (d: DataBeli) => d.beli.ongkir.filter((o) => o.jenis === "ongkir" && !dibalikOngkir(d, o));

function urut<T>(a: T[], ...k: ((x: T) => string)[]): T[] {
  return [...a].sort((x, y) => {
    for (const f of k) {
      const c = f(x).localeCompare(f(y));
      if (c) return c;
    }
    return 0;
  });
}

function dalam(tgl: string | null, dari?: string | null, sampai?: string | null): boolean {
  if (!dari && !sampai) return true;
  if (!tgl) return false;
  return (!dari || tgl >= dari) && (!sampai || tgl <= sampai);
}

export function laporanPembelian(d: DataBeli, f: FilterPembelian): BarisPembelian[] {
  const hasil = d.beli.pembelian.filter((b) => b.tokoId === d.toko).map((b): BarisPembelian => {
    const dok = { pembelian_id: b.id, pembagian_ongkir_id: null };
    const balik = dibalikBeli(d, b);
    const ids = new Set(b.baris.map((x) => x.id));
    const ongkir = b.jenis === "pembelian" ? ongkirAktif(d).flatMap((o) => o.baris).filter((x) => ids.has(x.barisPembelianId)).reduce((a, x) => a + x.bagian, 0) : 0;
    return {
      ...keadaan(d, dok, b.ppn, b.ppnDapatDikreditkan, b.tanggalNota, balik, b.pkpPembeli), pembelianId: b.id, jenis: b.jenis, status: balik ? "dibalik" : b.menggantiId ? "pengganti" : "aktif",
      supplierId: b.supplierId, supplierNama: supNama(d, b.supplierId), nomorNota: b.nomorNota, tanggalNota: b.tanggalNota, tanggalTerima: b.tanggalTerima, tanggal: b.tanggal,
      caraBayar: b.caraBayar, jatuhTempo: b.jatuhTempo, hargaJual: big(b.hargaJual), dppNilaiLain: 0n, ppn: big(b.ppn), pembulatanPajak: big(b.pembulatanPajak),
      total: big(b.total), dasarBiaya: big(b.dasarBiaya), ongkir: big(ongkir), pembulatanNilai: big(b.pembulatanNilai), ppnDapatDikreditkan: b.ppnDapatDikreditkan,
      ppnFaktur: faktur(d, dok), fakturDapatDikreditkan: d.beli.fakturBerlaku(dok)?.dapatDikreditkan ?? null, sisaUtang: b.jenis === "pembelian" ? big(d.beli.sisa(dok)) : null,
      membalikPembelianId: b.membalikId, menggantiPembelianId: b.menggantiId,
    };
  });
  return urut(hasil.filter((r) => r.tanggal >= f.dari && r.tanggal <= f.sampai && dalam(r.tanggalNota, f.dokumenDari, f.dokumenSampai)
    && (!f.supplier || r.supplierId === f.supplier) && (f.fakturDiterima === undefined || r.fakturDiterima === f.fakturDiterima)
    && (!f.status || r.status === f.status) && (!f.statusPpn || r.statusPpnMasukan === f.statusPpn)),
  (r) => r.tanggal, (r) => r.nomorNota, (r) => (r.jenis === "pembelian" ? "0" : "1"), (r) => r.pembelianId);
}

export function laporanPembelianBaris(d: DataBeli, f: FilterPembelianBaris): BarisPembelianBaris[] {
  const aktif = ongkirAktif(d).flatMap((o) => o.baris);
  const hasil = d.beli.pembelian.filter((b) => b.tokoId === d.toko && b.jenis === "pembelian").flatMap((b) => b.baris.map((x): BarisPembelianBaris => {
    const bagian = aktif.filter((o) => o.barisPembelianId === x.id);
    const ongkirSatuan = big(bagian.reduce((a, o) => a + o.ongkirSatuan, 0));
    return {
      pembelianId: b.id, barisPembelianId: x.id, noBaris: x.noBaris, status: dibalikBeli(d, b) ? "dibalik" : b.menggantiId ? "pengganti" : "aktif", supplierId: b.supplierId,
      supplierNama: supNama(d, b.supplierId), nomorNota: b.nomorNota, tanggalNota: b.tanggalNota, tanggal: b.tanggal, fakturDiterima: !!d.beli.fakturBerlaku({ pembelian_id: b.id, pembagian_ongkir_id: null }),
      barangId: x.barangId, kodeBarang: x.kodeBarang, namaBarang: x.namaBarang, kategori: d.barang.find((y) => y.id === x.barangId)?.kategori ?? null, satuan: x.satuan, isi: x.isi,
      qty: qty3(BigInt(Math.round(Number(x.qty) * 1000))), qtyDasar: qty3(BigInt(Math.round(Number(x.qtyDasar) * 1000))), hargaSatuan: big(x.hargaSatuan), jumlah: big(x.jumlah),
      hargaJual: big(x.hargaJual), dppNilaiLain: 0n, ppn: big(x.ppn), pembulatan: big(x.pembulatan), dasarBiaya: big(x.dasarBiaya), biayaSatuan: big(x.biayaSatuan), ongkirSatuan,
      modal: big(x.biayaSatuan) + ongkirSatuan, ongkir: big(bagian.reduce((a, o) => a + o.bagian, 0)), pembulatanNilai: big(b.pembulatanNilai), lapisanStokId: null,
      // the fake keeps no layers: what is left is the whole base quantity
      qtySisa: qty3(BigInt(Math.round(Number(x.qtyDasar) * 1000))),
    };
  }));
  return urut(hasil.filter((r) => r.tanggal >= f.dari && r.tanggal <= f.sampai && dalam(r.tanggalNota, f.dokumenDari, f.dokumenSampai)
    && (!f.supplier || r.supplierId === f.supplier) && (!f.barang || r.barangId === f.barang) && (f.fakturDiterima === undefined || r.fakturDiterima === f.fakturDiterima)
    && (!f.status || r.status === f.status)), (r) => r.tanggal, (r) => r.nomorNota, (r) => r.pembelianId, (r) => String(r.noBaris).padStart(5, "0"));
}

export function laporanOngkir(d: DataBeli, f: FilterOngkir): BarisOngkir[] {
  const hasil: BarisOngkir[] = [];
  for (const o of d.beli.ongkir.filter((x) => x.tokoId === d.toko)) {
    const dok = { pembelian_id: null, pembagian_ongkir_id: o.id };
    const balik = dibalikOngkir(d, o);
    const asli = o.jenis === "pembalikan" ? d.beli.ongkir.find((x) => x.id === o.membalikId) : undefined;
    const sumber = asli ? asli.baris : o.baris;
    const tanda = asli ? -1 : 1;
    const barisFix = sumber.length ? sumber : [null];
    barisFix.forEach((x, i) => {
      const bl = x ? d.beli.pembelian.flatMap((b) => b.baris.map((y) => ({ b, y }))).find((e) => e.y.id === x.barisPembelianId) : undefined;
      hasil.push({
        ...keadaan(d, dok, o.ppnTertera, o.ppnDikreditkan, o.tanggalTagihan, balik, d.beli.berlaku(d.toko, o.tanggalTagihan)?.pkp ?? false), pembagianOngkirId: o.id, jenis: o.jenis, status: balik ? "dibalik" : "aktif", supplierId: o.supplierId,
        supplierNama: supNama(d, o.supplierId), nomorTagihan: o.nomorTagihan, tanggalTagihan: o.tanggalTagihan, tanggal: o.tanggal, caraBayar: o.caraBayar, jatuhTempo: o.jatuhTempo,
        jumlah: big(o.jumlah), ppnTertera: big(o.ppnTertera), ppnDikreditkan: o.ppnDikreditkan, nilaiDibagi: big(o.nilaiDibagi), metode: "nilai", pembulatanNilai: 0n,
        ppnFaktur: faktur(d, dok), fakturDapatDikreditkan: d.beli.fakturBerlaku(dok)?.dapatDikreditkan ?? null, sisaUtang: o.jenis === "ongkir" ? big(d.beli.sisa(dok)) : null, membalikPembagianId: o.membalikId,
        barisKe: i + 1, barisPembagianOngkirId: x?.id ?? null, barisPembelianId: x?.barisPembelianId ?? null, pembelianId: bl?.b.id ?? null, nomorNota: bl?.b.nomorNota ?? null,
        noBaris: bl?.y.noBaris ?? null, barangId: bl?.y.barangId ?? null, kodeBarang: bl?.y.kodeBarang ?? null, namaBarang: bl?.y.namaBarang ?? null, qtyDasar: bl ? bl.y.qtyDasar : null,
        bobot: x?.bobot ?? null, bagian: big(tanda * (x?.bagian ?? 0)), ongkirSatuan: big(tanda * (x?.ongkirSatuan ?? 0)), pembulatanNilaiBaris: 0n, lapisanStokId: null,
      });
    });
  }
  return urut(hasil.filter((r) => r.tanggal >= f.dari && r.tanggal <= f.sampai && dalam(r.tanggalTagihan, f.dokumenDari, f.dokumenSampai)
    && (!f.supplier || r.supplierId === f.supplier) && (!f.barang || r.barangId === f.barang) && (f.fakturDiterima === undefined || r.fakturDiterima === f.fakturDiterima)
    && (!f.status || r.status === f.status) && (!f.statusPpn || r.statusPpnMasukan === f.statusPpn)),
  (r) => r.tanggal, (r) => r.nomorTagihan, (r) => r.jenis, (r) => r.pembagianOngkirId, (r) => String(r.barisKe).padStart(5, "0"));
}

/** The cost sign of a decision row (decision 264): + for dibebankan, - for dikreditkan, and an undone decision the opposite. */
const tandaBiaya = (jenis: string, jumlah: number): number => (jenis === "dibebankan" ? jumlah : jenis === "dikreditkan" ? -jumlah : 0);

/**
 * The decisions kept, oldest first (VKeputusanPpn: tanggal, waktu). A store with no purchase, freight bill or decision at all gets two fixed
 * invented rows for the CV, dated today: a charge to cost (+12.000) and a later credit (-5.000).
 */
export function laporanKeputusanPpn(d: DataBeli, f: FilterKeputusanPpn): BarisKeputusanPpn[] {
  const milik = d.beli.keputusan.filter((k) => k.tokoId === d.toko);
  if (milik.length || d.beli.pembelian.some((b) => b.tokoId === d.toko) || d.beli.ongkir.some((o) => o.tokoId === d.toko)) {
    return milik.filter((k) => k.tanggal >= f.dari && k.tanggal <= f.sampai).sort((a, b) => a.tanggal.localeCompare(b.tanggal) || a.waktu.localeCompare(b.waktu) || a.urut - b.urut).map((k): BarisKeputusanPpn => {
      const asli = k.jenis === "pembalikan" ? d.beli.keputusan.find((x) => x.id === k.membalikId) : undefined;
      const beli = k.pembelianId ? d.beli.pembelian.find((b) => b.id === k.pembelianId) : undefined;
      const ongkir = k.ongkirId ? d.beli.ongkir.find((o) => o.id === k.ongkirId) : undefined;
      const supplierId = beli?.supplierId ?? ongkir?.supplierId ?? "";
      return {
        keputusanId: k.id, tanggal: k.tanggal, waktu: k.waktu, jenis: k.jenis, jenisDokumen: k.pembelianId ? "pembelian" : "ongkir", dokumenId: k.pembelianId ?? k.ongkirId ?? "",
        nomor: beli?.nomorNota ?? ongkir?.nomorTagihan ?? "", supplierId, supplierNama: supNama(d, supplierId), jumlah: big(k.jumlah),
        biaya: big(asli ? -tandaBiaya(asli.jenis, k.jumlah) : tandaBiaya(k.jenis, k.jumlah)), alasan: k.alasan, membalikKeputusanId: k.membalikId, dibuatOleh: k.dibuatOleh,
      };
    });
  }
  if (!d.tetap || d.hari < f.dari || d.hari > f.sampai) return [];
  const sup = d.beli.supplier[0]!;
  const baris = (n: number, jenis: string, jumlah: bigint, biaya: bigint, alasan: string): BarisKeputusanPpn => ({
    keputusanId: `0c0f0000-0000-4000-8000-ec0000000${n}00`, tanggal: d.hari, waktu: `${d.hari}T03:0${n}:00Z`, jenis, jenisDokumen: "pembelian",
    dokumenId: `0c0f0000-0000-4000-8000-ed0000000${n}00`, nomor: `INV-CONTOH-${n}`, supplierId: sup.id, supplierNama: sup.nama, jumlah, biaya, alasan,
    membalikKeputusanId: null, dibuatOleh: "Pemilik Contoh",
  });
  return [baris(1, "dibebankan", 12_000n, 12_000n, "faktur tidak datang"), baris(2, "dikreditkan", 5_000n, -5_000n, "faktur datang terlambat")];
}

interface Dokumen {
  jenisDokumen: "pembelian" | "ongkir";
  id: string;
  supplierId: string;
  nomor: string;
  tanggalNota: string;
  tanggal: string;
  ppn: number;
  kredit: boolean;
  dibalik: boolean;
  pkp: boolean;
}

function dokumen(d: DataBeli): Dokumen[] {
  return [
    ...d.beli.pembelian.filter((b) => b.tokoId === d.toko && b.jenis === "pembelian").map((b): Dokumen => ({
      jenisDokumen: "pembelian", id: b.id, supplierId: b.supplierId, nomor: b.nomorNota, tanggalNota: b.tanggalNota, tanggal: b.tanggal, ppn: b.ppn, kredit: b.ppnDapatDikreditkan, dibalik: dibalikBeli(d, b), pkp: b.pkpPembeli,
    })),
    ...d.beli.ongkir.filter((o) => o.tokoId === d.toko && o.jenis === "ongkir").map((o): Dokumen => ({
      jenisDokumen: "ongkir", id: o.id, supplierId: o.supplierId, nomor: o.nomorTagihan, tanggalNota: o.tanggalTagihan, tanggal: o.tanggal, ppn: o.ppnTertera, kredit: o.ppnDikreditkan, dibalik: dibalikOngkir(d, o), pkp: d.beli.berlaku(d.toko, o.tanggalTagihan)?.pkp ?? false,
    })),
  ];
}

const dokKunci = (x: Dokumen) => ({ pembelian_id: x.jenisDokumen === "pembelian" ? x.id : null, pembagian_ongkir_id: x.jenisDokumen === "ongkir" ? x.id : null });

export function ppnMasukan(d: DataBeli, f: FilterPpnMasukan): BarisPpnMasukan[] {
  const hasil = dokumen(d).map((x): BarisPpnMasukan => {
    const k = keadaan(d, dokKunci(x), x.ppn, x.kredit, x.tanggalNota, x.dibalik, x.pkp);
    const faktur = d.beli.fakturBerlaku(dokKunci(x));
    return {
      jenisDokumen: x.jenisDokumen, dokumenId: x.id, supplierId: x.supplierId, supplierNama: supNama(d, x.supplierId), supplierNpwp: d.beli.supplier.find((s) => s.id === x.supplierId)?.npwp ?? null,
      nomorNota: x.nomor, tanggalNota: x.tanggalNota, tanggal: x.tanggal, nomorFaktur: k.nomorFaktur, tanggalFaktur: k.tanggalFaktur,
      dppFaktur: faktur?.dpp === null || faktur?.dpp === undefined ? null : big(faktur.dpp), ppnFaktur: faktur?.ppn === null || faktur?.ppn === undefined ? null : big(faktur.ppn),
      ppnDihitung: big(x.ppn), fakturDiterima: k.fakturDiterima, statusPpnMasukan: k.statusPpnMasukan, keputusanPpn: null, keputusanPpnJumlah: null, keputusanPpnTanggal: null,
      keputusanPpnAlasan: null, umurHari: k.umurHari, perluKeputusan: k.perluKeputusan,
    };
  });
  return urut(hasil.filter((r) => r.tanggalNota >= f.dari && r.tanggalNota <= f.sampai && dalam(r.tanggalFaktur, f.fakturDari, f.fakturSampai) && (!f.statusPpn || r.statusPpnMasukan === f.statusPpn)),
  (r) => r.tanggalNota, (r) => (r.jenisDokumen === "pembelian" ? "0" : "1"), (r) => r.nomorNota, (r) => r.dokumenId);
}

export function perluKeputusanPpn(d: DataBeli): BarisPerluKeputusan[] {
  return dokumen(d).flatMap((x): BarisPerluKeputusan[] => {
    const k = keadaan(d, dokKunci(x), x.ppn, x.kredit, x.tanggalNota, x.dibalik, x.pkp);
    if (!k.perluKeputusan) return [];
    return [{
      jenisDokumen: x.jenisDokumen, dokumenId: x.id, supplierNama: supNama(d, x.supplierId), nomor: x.nomor, tanggalNota: x.tanggalNota, tanggal: x.tanggal, ppn: big(x.ppn),
      ppnDapatDikreditkan: x.kredit, fakturDiterima: k.fakturDiterima, nomorFaktur: k.nomorFaktur, tanggalFaktur: k.tanggalFaktur, kreditEfektif: k.kreditEfektif,
      statusPpnMasukan: k.statusPpnMasukan, bedaPkp: k.bedaPkp, umurHari: k.umurHari,
    }];
  });
}
