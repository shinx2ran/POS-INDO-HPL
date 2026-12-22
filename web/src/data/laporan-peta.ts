// Maps the rows of the report queries (baca.gql, 8.4) to the types of jenis-laporan.ts. Money comes back as
// Int64 (a string or a number depending on the SDK) and is kept exact as bigint.
import { normalUuid } from "@pos/kontrak";
import type {
  BarisKeputusanPpn,
  BarisOngkir,
  BarisOpname,
  BarisOpnameBaris,
  BarisOpnameNilai,
  BarisPembelian,
  BarisPembelianBaris,
  BarisPengeluaran,
  BarisPerluKeputusan,
  BarisPpnMasukan,
  BarisCekFaktur,
  KeadaanPpn,
  RincianArea,
  BarisBayarKomisi,
  BarisHarian,
  BarisKomisiBelumDibayar,
  BarisKomisiMargin,
  BarisKomisiNota,
  BarisSaldoKomisi,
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

const nN = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const bB = (v: unknown): boolean | null => (v === null || v === undefined ? null : v === true);

const keadaanPpn = (r: R): KeadaanPpn => ({
  fakturDiterima: b(r.fakturDiterima), nomorFaktur: s(r.nomorFaktur), tanggalFaktur: s(r.tanggalFaktur), kreditEfektif: b(r.kreditEfektif),
  statusPpnMasukan: t(r.statusPpnMasukan), keputusanPpn: s(r.keputusanPpn), keputusanPpnJumlah: bigN(r.keputusanPpnJumlah),
  keputusanPpnTanggal: s(r.keputusanPpnTanggal), keputusanPpnAlasan: s(r.keputusanPpnAlasan), bedaPkp: b(r.bedaPkp), umurHari: nN(r.umurHari),
  perluKeputusan: b(r.perluKeputusan),
});

/** rincian_area (jsonb: a list, or its text) as written by the approval: {area, qty, penghitung, diterima_pada}. */
function rincianArea(v: unknown): RincianArea[] {
  let x = v;
  if (typeof x === "string") {
    try { x = JSON.parse(x); } catch { x = null; }
  }
  if (!Array.isArray(x)) return [];
  return x.map((e: R) => ({ area: t(e.area), qty: q(e.qty), penghitung: s(e.penghitung), diterimaPada: s(e.diterima_pada ?? e.diterimaPada) }));
}

export const peta = {
  stok: (r: R): BarisStok => ({
    barangId: u(r.barangId), kode: t(r.kode), nama: t(r.nama), kategori: s(r.kategori), satuanDasar: t(r.satuanDasar), aktif: r.aktif !== false,
    stok: q(r.stok), stokMinimum: s(r.stokMinimum), diBawahMinimum: b(r.diBawahMinimum), qtyTerbuka: q(r.qtyTerbuka), adaStokMinus: b(r.adaStokMinus),
    supplierUtamaId: uN(r.supplierUtamaId), supplierUtama: s(r.supplierUtama), supplierUtamaTertunda: r.supplierUtamaTertunda === true || r.supplierUtamaTertunda === "true",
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
  komisiNota: (r: R): BarisKomisiNota => ({
    tokoId: u(r.tokoId), notaId: u(r.notaId), nomor: t(r.nomor), tanggal: t(r.tanggal), status: t(r.status) as BarisKomisiNota["status"],
    pelangganId: uN(r.pelangganId), pembeliNama: t(r.pembeliNama), proyekId: uN(r.proyekId), proyekNama: s(r.proyekNama), penerimaId: uN(r.penerimaId),
    penerimaNama: s(r.penerimaNama), total: big(r.total), komisiJumlah: bigN(r.komisiJumlah), kasirUid: s(r.kasirUid), kasirNama: t(r.kasirNama),
    tukangId: u(r.tukangId), tukangNama: t(r.tukangNama), dibayarNota: big(r.dibayarNota), berakhirTanggal: s(r.berakhirTanggal),
  }),
  komisiMargin: (r: R): BarisKomisiMargin => ({
    tanggal: t(r.tanggal), arah: r.arah === "balik" ? "balik" : "jual", notaId: u(r.notaId), nomor: t(r.nomor), penerimaId: u(r.penerimaId),
    penerimaNama: t(r.penerimaNama), jumlah: big(r.jumlah),
  }),
  komisiBelumDibayar: (r: R): BarisKomisiBelumDibayar => ({
    penerimaId: u(r.penerimaId), nama: t(r.nama), orangBadan: t(r.orangBadan), identitasLengkap: b(r.identitasLengkap), saldo: big(r.saldo),
    notaTerakhir: t(r.notaTerakhir), terakhirBayarPada: s(r.terakhirBayarPada), terakhirBayarBruto: bigN(r.terakhirBayarBruto),
  }),
  bayarKomisi: (r: R): BarisBayarKomisi => ({
    tokoId: u(r.tokoId), bayarKomisiId: u(r.bayarKomisiId), tanggal: t(r.tanggal), dibuatPada: t(r.dibuatPada), penerimaId: u(r.penerimaId),
    penerimaNama: t(r.penerimaNama), jenisIdentitas: s(r.jenisIdentitas), nomorIdentitas: s(r.nomorIdentitas), bruto: big(r.bruto),
    dasarPersen: Number(r.dasarPersen ?? 0), tarifBp: Number(r.tarifBp ?? 0), kodeObjek: s(r.kodeObjek), pph21: big(r.pph21), neto: big(r.neto),
    tempat: r.tempat === "kas" || r.tempat === "rekening" ? r.tempat : "laci", sesiKasId: uN(r.sesiKasId), notaId: uN(r.notaId), notaNomor: s(r.notaNomor),
    status: r.status === "dibatalkan" ? "dibatalkan" : "dibayar", dibatalkanPada: s(r.dibatalkanPada), alasanBatal: s(r.alasanBatal),
    dibatalkanOleh: s(r.dibatalkanOleh), catatan: s(r.catatan), dibuatOleh: t(r.dibuatOleh), dibuatOlehNama: s(r.dibuatOlehNama),
    notaStatus: s(r.notaStatus) as BarisBayarKomisi["notaStatus"], orangBadan: t(r.orangBadan), dibatalkanOlehNama: s(r.dibatalkanOlehNama),
  }),
  saldoKomisi: (r: R): BarisSaldoKomisi => ({
    tokoId: u(r.tokoId), penerimaId: u(r.penerimaId), nama: t(r.nama), terimaKomisi: b(r.terimaKomisi), identitasLengkap: b(r.identitasLengkap),
    akrual: big(r.akrual), dibayar: big(r.dibayar), pph21: big(r.pph21), saldo: big(r.saldo),
    terakhirBayarPada: s(r.terakhirBayarPada), terakhirBayarBruto: bigN(r.terakhirBayarBruto),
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
  pembelian: (r: R): BarisPembelian => ({
    ...keadaanPpn(r), pembelianId: u(r.pembelianId), jenis: r.jenis === "pembalikan" ? "pembalikan" : "pembelian", status: t(r.status), supplierId: u(r.supplierId),
    supplierNama: t(r.supplierNama), nomorNota: t(r.nomorNota), tanggalNota: t(r.tanggalNota), tanggalTerima: t(r.tanggalTerima), tanggal: t(r.tanggal),
    caraBayar: t(r.caraBayar), jatuhTempo: s(r.jatuhTempo), hargaJual: big(r.hargaJual), dppNilaiLain: big(r.dppNilaiLain), ppn: big(r.ppn),
    pembulatanPajak: big(r.pembulatanPajak), total: big(r.total), dasarBiaya: big(r.dasarBiaya), ongkir: big(r.ongkir), pembulatanNilai: big(r.pembulatanNilai),
    ppnDapatDikreditkan: b(r.ppnDapatDikreditkan), ppnFaktur: bigN(r.ppnFaktur), fakturDapatDikreditkan: bB(r.fakturDapatDikreditkan), sisaUtang: bigN(r.sisaUtang),
    membalikPembelianId: uN(r.membalikPembelianId), menggantiPembelianId: uN(r.menggantiPembelianId),
  }),
  pembelianBaris: (r: R): BarisPembelianBaris => ({
    pembelianId: u(r.pembelianId), barisPembelianId: u(r.barisPembelianId), noBaris: Number(r.noBaris ?? 0), status: t(r.status), supplierId: u(r.supplierId),
    supplierNama: t(r.supplierNama), nomorNota: t(r.nomorNota), tanggalNota: t(r.tanggalNota), tanggal: t(r.tanggal), fakturDiterima: b(r.fakturDiterima),
    barangId: u(r.barangId), kodeBarang: t(r.kodeBarang), namaBarang: t(r.namaBarang), kategori: s(r.kategori), satuan: t(r.satuan), isi: t(r.isi),
    qty: q(r.qty), qtyDasar: q(r.qtyDasar), hargaSatuan: big(r.hargaSatuan), jumlah: big(r.jumlah), hargaJual: big(r.hargaJual), dppNilaiLain: big(r.dppNilaiLain),
    ppn: big(r.ppn), pembulatan: big(r.pembulatan), dasarBiaya: big(r.dasarBiaya), biayaSatuan: big(r.biayaSatuan), ongkirSatuan: big(r.ongkirSatuan),
    modal: big(r.modal), ongkir: big(r.ongkir), pembulatanNilai: big(r.pembulatanNilai), lapisanStokId: uN(r.lapisanStokId), qtySisa: q(r.qtySisa),
  }),
  ongkir: (r: R): BarisOngkir => ({
    ...keadaanPpn(r), pembagianOngkirId: u(r.pembagianOngkirId), jenis: t(r.jenis), status: t(r.status), supplierId: u(r.supplierId), supplierNama: t(r.supplierNama),
    nomorTagihan: t(r.nomorTagihan), tanggalTagihan: t(r.tanggalTagihan), tanggal: t(r.tanggal), caraBayar: t(r.caraBayar), jatuhTempo: s(r.jatuhTempo),
    jumlah: big(r.jumlah), ppnTertera: big(r.ppnTertera), ppnDikreditkan: b(r.ppnDikreditkan), nilaiDibagi: big(r.nilaiDibagi), metode: t(r.metode),
    pembulatanNilai: big(r.pembulatanNilai), ppnFaktur: bigN(r.ppnFaktur), fakturDapatDikreditkan: bB(r.fakturDapatDikreditkan), sisaUtang: bigN(r.sisaUtang),
    membalikPembagianId: uN(r.membalikPembagianId), barisKe: Number(r.barisKe ?? 1), barisPembagianOngkirId: uN(r.barisPembagianOngkirId),
    barisPembelianId: uN(r.barisPembelianId), pembelianId: uN(r.pembelianId), nomorNota: s(r.nomorNota), noBaris: nN(r.noBaris), barangId: uN(r.barangId),
    kodeBarang: s(r.kodeBarang), namaBarang: s(r.namaBarang), qtyDasar: s(r.qtyDasar), bobot: s(r.bobot), bagian: big(r.bagian), ongkirSatuan: big(r.ongkirSatuan),
    pembulatanNilaiBaris: big(r.pembulatanNilaiBaris), lapisanStokId: uN(r.lapisanStokId),
  }),
  keputusanPpn: (r: R): BarisKeputusanPpn => ({
    keputusanId: u(r.keputusanId), tanggal: t(r.tanggal), waktu: t(r.waktu), jenis: t(r.jenis), jenisDokumen: t(r.jenisDokumen), dokumenId: u(r.dokumenId),
    nomor: t(r.nomor), supplierId: u(r.supplierId), supplierNama: t(r.supplierNama), jumlah: big(r.jumlah), biaya: big(r.biaya), alasan: s(r.alasan),
    membalikKeputusanId: uN(r.membalikKeputusanId), dibuatOleh: t(r.dibuatOleh),
  }),
  ppnMasukan: (r: R): BarisPpnMasukan => ({
    jenisDokumen: r.jenisDokumen === "ongkir" ? "ongkir" : "pembelian", dokumenId: u(r.dokumenId), supplierId: u(r.supplierId), supplierNama: t(r.supplierNama),
    supplierNpwp: s(r.supplierNpwp), nomorNota: t(r.nomorNota), tanggalNota: t(r.tanggalNota), tanggal: t(r.tanggal), nomorFaktur: s(r.nomorFaktur),
    tanggalFaktur: s(r.tanggalFaktur), dppFaktur: bigN(r.dppFaktur), ppnFaktur: bigN(r.ppnFaktur), ppnDihitung: bigN(r.ppnDihitung), fakturDiterima: b(r.fakturDiterima),
    statusPpnMasukan: t(r.statusPpnMasukan), keputusanPpn: s(r.keputusanPpn), keputusanPpnJumlah: bigN(r.keputusanPpnJumlah),
    keputusanPpnTanggal: s(r.keputusanPpnTanggal), keputusanPpnAlasan: s(r.keputusanPpnAlasan), umurHari: nN(r.umurHari), perluKeputusan: b(r.perluKeputusan),
  }),
  cekFaktur: (r: R): BarisCekFaktur => ({
    jenis: r.jenis === "ongkir" ? "ongkir" : "pembelian", dokumenId: u(r.dokumenId), nomor: t(r.nomor), tanggalDokumen: t(r.tanggalDokumen), tanggal: t(r.tanggal),
    supplierId: u(r.supplierId), supplierNama: t(r.supplierNama), supplierNpwp: s(r.supplierNpwp), dppInvoice: bigN(r.dppInvoice), ppnInvoice: big(r.ppnInvoice),
    totalInvoice: big(r.totalInvoice), fakturMasukanId: uN(r.fakturMasukanId), nomorFaktur: s(r.nomorFaktur), tanggalFaktur: s(r.tanggalFaktur),
    npwpPenjual: s(r.npwpPenjual), dppFaktur: bigN(r.dppFaktur), ppnFaktur: bigN(r.ppnFaktur), npwpBeda: bB(r.npwpBeda), selisihDpp: bigN(r.selisihDpp),
    dppBeda: bB(r.dppBeda), selisihPpn: bigN(r.selisihPpn), ppnBeda: bB(r.ppnBeda), fakturSetelahInvoice: bB(r.fakturSetelahInvoice), adaSelisih: bB(r.adaSelisih),
    status: (["menunggu_faktur", "belum_dicek", "cocok", "beda"] as const).find((x) => x === r.status) ?? "menunggu_faktur",
    cekId: uN(r.cekId), cekCatatan: s(r.cekCatatan), cekAdaSelisih: bB(r.cekAdaSelisih), cekOleh: s(r.cekOleh), cekOlehNama: s(r.cekOlehNama), cekPada: s(r.cekPada),
  }),
  perluPembelian: (r: R): BarisPerluKeputusan => ({
    jenisDokumen: "pembelian", dokumenId: u(r.pembelianId), supplierNama: t(r.supplierNama), nomor: t(r.nomorNota), tanggalNota: t(r.tanggalNota), tanggal: t(r.tanggal),
    ppn: big(r.ppn), ppnDapatDikreditkan: b(r.ppnDapatDikreditkan), fakturDiterima: b(r.fakturDiterima), nomorFaktur: s(r.nomorFaktur), tanggalFaktur: s(r.tanggalFaktur),
    kreditEfektif: b(r.kreditEfektif), statusPpnMasukan: t(r.statusPpnMasukan), bedaPkp: b(r.bedaPkp), umurHari: nN(r.umurHari),
  }),
  perluOngkir: (r: R): BarisPerluKeputusan => ({
    jenisDokumen: "ongkir", dokumenId: u(r.pembagianOngkirId), supplierNama: t(r.supplierNama), nomor: t(r.nomorTagihan), tanggalNota: t(r.tanggalTagihan), tanggal: t(r.tanggal),
    ppn: big(r.ppnTertera), ppnDapatDikreditkan: b(r.ppnDikreditkan), fakturDiterima: b(r.fakturDiterima), nomorFaktur: s(r.nomorFaktur), tanggalFaktur: s(r.tanggalFaktur),
    kreditEfektif: b(r.kreditEfektif), statusPpnMasukan: t(r.statusPpnMasukan), bedaPkp: b(r.bedaPkp), umurHari: nN(r.umurHari),
  }),
  pengeluaran: (r: R): BarisPengeluaran => ({
    mutasiUangId: u(r.mutasiUangId), tanggal: t(r.tanggal), waktu: t(r.waktu), tempat: t(r.tempat), sesiKasId: uN(r.sesiKasId), jenis: t(r.jenis), jumlah: big(r.jumlah),
    catatan: s(r.catatan), dibuatOleh: t(r.dibuatOleh), persetujuanId: uN(r.persetujuanId), returToqoo: b(r.returToqoo), utangSupplierLama: b(r.utangSupplierLama),
    notaId: uN(r.notaId), nomorNota: s(r.nomorNota), kategoriBiayaId: uN(r.kategoriBiayaId), kategoriBiaya: s(r.kategoriBiaya), supplierNama: s(r.supplierNama),
  }),
  opname: (r: R): BarisOpname => ({
    stokOpnameId: u(r.stokOpnameId), judul: t(r.judul), jenis: t(r.jenis), lengkap: b(r.lengkap), area: s(r.area), catatan: s(r.catatan), tanggal: t(r.tanggal),
    status: t(r.status), dimulaiOleh: t(r.dimulaiOleh), dimulaiOlehNama: t(r.dimulaiOlehNama), dimulaiPada: t(r.dimulaiPada), ditutupPada: s(r.ditutupPada),
    disetujuiOleh: s(r.disetujuiOleh), disetujuiOlehNama: s(r.disetujuiOlehNama), disetujuiPada: s(r.disetujuiPada), tanggalDisetujui: s(r.tanggalDisetujui),
    dibatalkanPada: s(r.dibatalkanPada), alasanDibatalkan: s(r.alasanDibatalkan), jumlahBarang: nN(r.jumlahBarang), jumlahSelisih: nN(r.jumlahSelisih),
  }),
  opnameBaris: (r: R): BarisOpnameBaris => ({
    stokOpnameId: u(r.stokOpnameId), judul: t(r.judul), jenis: t(r.jenis), tanggalDisetujui: t(r.tanggalDisetujui), disetujuiPada: t(r.disetujuiPada),
    hasilOpnameId: u(r.hasilOpnameId), barangId: u(r.barangId), kode: t(r.kode), nama: t(r.nama), kategori: s(r.kategori), satuanDasar: t(r.satuanDasar),
    sumber: t(r.sumber), qtyHitung: q(r.qtyHitung), waktuAcuan: s(r.waktuAcuan), qtySistem: s(r.qtySistem), selisih: s(r.selisih), adaSelisih: bB(r.adaSelisih),
    penghitung: s(r.penghitung), area: s(r.area), diterimaPada: s(r.diterimaPada), rincianArea: rincianArea(r.rincianArea),
  }),
  opnameNilai: (r: R): BarisOpnameNilai => ({
    ...peta.opnameBaris(r), nilaiSelisih: bigN(r.nilaiSelisih), nilaiPlus: bigN(r.nilaiPlus), nilaiMinus: bigN(r.nilaiMinus), nilaiSelisihOpname: bigN(r.nilaiSelisihOpname),
  }),
};

/** [rev 3.54] (decision 407) A typed search text as the LIKE pattern of CariPelanggan, CariPenerimaKomisi and DaftarProyek: "%text%",
 *  without outer spaces, its \, % and _ escaped so that they are matched as typed. */
export function polaCari(cari: string): string {
  return `%${cari.trim().replace(/[\\%_]/g, "\\$&")}%`;
}

/** Optional query variables: a filter left out (undefined, null or "") is not sent, so the query drops its condition. */
export function tanpaKosong(o: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ""));
}
