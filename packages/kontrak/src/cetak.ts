// The printed documents (spec 1.6, 5.4). notaDariBaca turns the NotaById read (8.2, <NotaLengkap>) into the
// 5.4 shape that simpan_nota answers, so a reprint is the same object as the first print; notaUntukCetak is
// the only mapper from a nota to the printed layout; kwitansiUntukCetak does the same for a tempo receipt.
// The layout is plain data (lines of text and amounts), so the 58/80 mm printer, the screen preview and the
// tests share it. Nothing here reads the clock or a device setting.
import type { BarisNotaLengkap, Kwitansi, NotaLengkap, PembayaranNota } from "./jawaban.ts";
import { normalUuid } from "./uuid.ts";

// ---- The read side: <NotaLengkap> of 8.2 as SQL Connect returns it.

type Int64 = number | string;
/** A baris_nota row of the read (camelCase; numerics as JSON numbers, Int64 as number or string). */
export interface BarisNotaBaca {
  noBaris: number;
  jenisBaris: string;
  barangId?: string | null;
  satuanJualId?: string | null;
  kodeBarang: string | null;
  namaBarang: string;
  satuan: string | null;
  isi: number | string | null;
  qty: number | string;
  hargaSatuan: Int64;
  sumberHarga: string;
  tingkatDipakai: string | null;
  bruto: Int64;
  diskonBagian: Int64;
  jumlah: Int64;
  hargaJual: Int64;
  dppNilaiLain: Int64;
  ppn: Int64;
  pembulatan: Int64;
  [lain: string]: unknown;
}
export interface PembayaranBaca {
  id: string;
  jenis: string;
  metode: string;
  jumlah: Int64;
  uangDiterima: Int64 | null;
  kembalian: Int64 | null;
  referensi: string | null;
  notaAsalId: string | null;
  [lain: string]: unknown;
}
/** One nota of the NotaById / NotaByKunci / NotaByNomor reads. */
export interface NotaBaca {
  id: string;
  tokoId: string;
  nomor: string;
  asal: string;
  tanggal: string;
  waktu: string;
  tanggalDimasukkan: string | null;
  nomorKertas: string | null;
  kasirUid: string;
  kasirNama: string;
  pelangganId: string;
  jenisNota: string;
  kodeTransaksi: string;
  tingkatHarga: string;
  jatuhTempo: string | null;
  subtotal: Int64;
  diskon: Int64;
  ongkir: Int64;
  total: Int64;
  hargaJual: Int64;
  dppNilaiLain: Int64;
  ppn: Int64;
  pembulatan: Int64;
  komisiPenerimaId: string | null;
  komisiJumlah: Int64 | null;
  /** [rev 3.52] (decision 385) the project (absent in a read made before it: none) */
  proyekId?: string | null;
  menggantiNotaId: string | null;
  pkp: boolean;
  tokoNamaNota: string;
  tokoAlamat: string | null;
  tokoNpwp: string | null;
  tokoTelepon: string | null;
  tokoRekeningBank: string | null;
  /** [rev 3.13] snapshot of the store's brand and nota message (absent in a read made before them: none) */
  tokoMerek?: string | null;
  tokoPesanNota?: string | null;
  pembeliNama: string;
  pembeliAlamat: string | null;
  pembeliJenisIdentitas: string | null;
  pembeliNomorIdentitas: string | null;
  barisNotas_on_nota: BarisNotaBaca[];
  pembayarans_on_nota: PembayaranBaca[];
  [lain: string]: unknown;
}
export interface HasilNotaById {
  notas: NotaBaca[];
}

const uang = (x: Int64): number => {
  const n = typeof x === "number" ? x : Number(x);
  if (!Number.isSafeInteger(n)) throw new Error(`not a whole rupiah amount: ${String(x)}`);
  return n;
};
const uangNull = (x: Int64 | null | undefined): number | null => (x === null || x === undefined ? null : uang(x));
const id = (x: string): string => normalUuid(x) as string;
const idNull = (x: string | null | undefined): string | null => (x === null || x === undefined ? null : id(x));
/** numeric(14,3) as the SQL text: three decimals */
const qty3 = (x: number | string): string => {
  const n = typeof x === "number" ? x : Number(x);
  if (!Number.isFinite(n)) throw new Error(`not a quantity: ${String(x)}`);
  return n.toFixed(3);
};
/** _iso: UTC with milliseconds and Z */
const iso = (x: string): string => new Date(x).toISOString();

/** The rank of a payment method in a nota's payment list (_nota_json); any other (pindahan) after these. */
const URUT_METODE: Record<string, number> = { tunai: 0, transfer: 1, tempo: 2 };

/** One read nota in the 5.4 shape (the same object as data.nota of simpan_nota). */
export function notaDariBaris(r: NotaBaca): NotaLengkap {
  // [rev 3.17] _nota_json orders by method (tunai, transfer, tempo, then pindahan), then waktu, then id (uuid order =
  // the order of the dashed lower-case text), so a mixed nota prints Tunai before Transfer (decision 287)
  const urut = (b: PembayaranBaca): [number, number, string] => [URUT_METODE[b.metode] ?? 3,
    typeof b.waktu === "string" ? new Date(b.waktu).getTime() || 0 : 0, id(b.id)];
  const pembayaran: PembayaranNota[] = r.pembayarans_on_nota
    .filter((b) => b.jenis === "pada_nota" || b.jenis === "pindahan")
    .map((b) => ({ b, k: urut(b) }))
    .sort((x, y) => x.k[0] - y.k[0] || x.k[1] - y.k[1] || (x.k[2] < y.k[2] ? -1 : x.k[2] > y.k[2] ? 1 : 0))
    .map(({ b }) => ({
      id: id(b.id), jenis: b.jenis, metode: b.metode, jumlah: uang(b.jumlah), uang_diterima: uangNull(b.uangDiterima),
      kembalian: uangNull(b.kembalian), referensi: b.referensi, nota_asal_id: idNull(b.notaAsalId),
    }));
  const baris: BarisNotaLengkap[] = [...r.barisNotas_on_nota].sort((a, b) => a.noBaris - b.noBaris).map((x) => ({
    no_baris: x.noBaris, jenis_baris: x.jenisBaris, barang_id: idNull(x.barangId), satuan_jual_id: idNull(x.satuanJualId),
    kode_barang: x.kodeBarang, nama_barang: x.namaBarang, satuan: x.satuan, isi: x.isi === null ? null : qty3(x.isi),
    qty: qty3(x.qty), harga_satuan: uang(x.hargaSatuan), sumber_harga: x.sumberHarga, tingkat_dipakai: x.tingkatDipakai,
    bruto: uang(x.bruto), diskon_bagian: uang(x.diskonBagian), jumlah: uang(x.jumlah), harga_jual: uang(x.hargaJual),
    dpp_nilai_lain: uang(x.dppNilaiLain), ppn: uang(x.ppn), pembulatan: uang(x.pembulatan),
  }));
  return {
    id: id(r.id), nomor: r.nomor, tanggal: r.tanggal, waktu: iso(r.waktu), toko_id: id(r.tokoId), asal: r.asal,
    jenis_nota: r.jenisNota, kode_transaksi: r.kodeTransaksi, nomor_kertas: r.nomorKertas,
    tanggal_dimasukkan: r.tanggalDimasukkan, mengganti_nota_id: idNull(r.menggantiNotaId),
    kasir_uid: r.kasirUid, kasir_nama: r.kasirNama,
    toko: { nama_nota: r.tokoNamaNota, alamat: r.tokoAlamat, npwp: r.tokoNpwp, telepon: r.tokoTelepon,
      rekening_bank: r.tokoRekeningBank, pkp: r.pkp, merek: r.tokoMerek ?? null, pesan_nota: r.tokoPesanNota ?? null },
    pelanggan_id: id(r.pelangganId),
    pembeli: { nama: r.pembeliNama, alamat: r.pembeliAlamat, jenis_identitas: r.pembeliJenisIdentitas,
      nomor_identitas: r.pembeliNomorIdentitas },
    tingkat_harga: r.tingkatHarga,
    subtotal: uang(r.subtotal), diskon: uang(r.diskon), ongkir: uang(r.ongkir), total: uang(r.total),
    harga_jual: uang(r.hargaJual), dpp_nilai_lain: uang(r.dppNilaiLain), ppn: uang(r.ppn), pembulatan: uang(r.pembulatan),
    jatuh_tempo: r.jatuhTempo,
    pembayaran,
    komisi: r.komisiPenerimaId === null || r.komisiPenerimaId === undefined ? null
      : { penerima_id: id(r.komisiPenerimaId), jumlah: uang(r.komisiJumlah ?? 0) },
    proyek_id: idNull(r.proyekId ?? null),
    baris,
  };
}

/** NotaById (8.2) in the 5.4 shape; throws when the read found no nota. */
export function notaDariBaca(r: HasilNotaById): NotaLengkap {
  const n = r.notas[0];
  if (!n) throw new Error("NotaById: no nota");
  return notaDariBaris(n);
}

// ---- The printed layout.

/** "1.234.567" (Indonesian thousands dots); a minus sign in front of a negative amount. */
export function rupiah(n: number): string {
  const s = Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return n < 0 ? `-${s}` : s;
}
/** "2.500" -> "2,5", "3.000" -> "3" (a decimal comma, no trailing zeros). */
export function qtyTampil(q: string): string {
  const [bulat, pecahan = ""] = q.split(".");
  const p = pecahan.replace(/0+$/, "");
  return p ? `${bulat},${p}` : bulat!;
}
/** "2027-01-05" -> "05-01-2027" */
export const tanggalTampil = (t: string): string => `${t.slice(8, 10)}-${t.slice(5, 7)}-${t.slice(0, 4)}`;
/** An instant as "HH:MM" in WIB (UTC+7, no daylight saving). */
export function jamWib(waktu: string): string {
  const d = new Date(new Date(waktu).getTime() + 7 * 3600_000);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

export interface BarisCetak {
  /** item name (and code) */
  nama: string;
  /** "2 lembar x 120.000"; null for a line with no quantity text (Ongkos kirim) */
  rincian: string | null;
  jumlah: string;
}
export interface PasanganCetak {
  label: string;
  nilai: string;
}
export interface NotaCetak {
  /** [rev 3.13] the store's brand, printed large above kepala in the brand font; null = none */
  merek: string | null;
  kepala: string[];
  judul: string;
  info: PasanganCetak[];
  pembeli: string[];
  baris: BarisCetak[];
  ringkasan: PasanganCetak[];
  pajak: PasanganCetak[];
  pembayaran: PasanganCetak[];
  kaki: string[];
}

const METODE: Record<string, string> = { tunai: "Tunai", transfer: "Transfer", tempo: "Tempo", pindahan: "Pindahan" };

/**
 * The only mapper from a nota to its printed layout (1.6, 5.4): the first print takes data.nota of
 * simpan_nota, a reprint notaDariBaca(NotaById); the same nota prints the same lines.
 * [Builder decision] The spec fixes the data, not the layout: store header from the snapshot, the
 * PPN block only on a PKP store's nota, and the bank account only when part of the nota is transfer or tempo.
 * [rev 3.6] The delivery fee is printed once, in the summary ("Ongkos kirim" under Subtotal), not also as
 * an item line: the item lines then add up to the printed Subtotal (review of the cashier core). The title
 * says NOTA PENGGANTI on a Koreksi replacement and (FAKTUR PAJAK) on a faktur nota; a faktur nota of a PKP
 * store says the faktur follows from Coretax.
 * [rev 3.13] The store's brand (merek, from the snapshot) is its own field above kepala, so the renderer can
 * style it; the store's nota message (pesan_nota) is printed line by line in kaki, after the other footer
 * lines and before "Terima kasih".
 */
export function notaUntukCetak(n: NotaLengkap): NotaCetak {
  const kepala = [n.toko.nama_nota];
  if (n.toko.alamat) kepala.push(n.toko.alamat);
  if (n.toko.telepon) kepala.push(`Telp. ${n.toko.telepon}`);
  if (n.toko.pkp && n.toko.npwp) kepala.push(`NPWP ${n.toko.npwp}`);

  const info: PasanganCetak[] = [
    { label: "No.", nilai: n.nomor },
    { label: "Tanggal", nilai: `${tanggalTampil(n.tanggal)} ${jamWib(n.waktu)}` },
    { label: "Kasir", nilai: n.kasir_nama },
  ];
  if (n.nomor_kertas) info.push({ label: "No. nota kertas", nilai: n.nomor_kertas });

  const pembeli = [n.pembeli.nama];
  if (n.pembeli.alamat) pembeli.push(n.pembeli.alamat);
  if (n.jenis_nota === "faktur_pajak" && n.pembeli.jenis_identitas && n.pembeli.nomor_identitas) {
    pembeli.push(`${n.pembeli.jenis_identitas.toUpperCase()} ${n.pembeli.nomor_identitas}`);
  }

  const baris: BarisCetak[] = n.baris.filter((b) => b.jenis_baris !== "ongkir").map((b) => b.jenis_baris === "barang"
    ? { nama: b.kode_barang ? `${b.nama_barang} (${b.kode_barang})` : b.nama_barang,
        rincian: `${qtyTampil(b.qty)} ${b.satuan ?? ""} x ${rupiah(b.harga_satuan)}`.replace("  ", " "),
        jumlah: rupiah(b.bruto) }
    : { nama: b.nama_barang, rincian: null, jumlah: rupiah(b.bruto) });

  const ringkasan: PasanganCetak[] = [{ label: "Subtotal", nilai: rupiah(n.subtotal) }];
  if (n.diskon > 0) ringkasan.push({ label: "Diskon", nilai: rupiah(-n.diskon) });
  if (n.ongkir > 0) ringkasan.push({ label: "Ongkos kirim", nilai: rupiah(n.ongkir) });
  ringkasan.push({ label: "TOTAL", nilai: rupiah(n.total) });

  const pajak: PasanganCetak[] = n.toko.pkp
    ? [{ label: "Harga jual", nilai: rupiah(n.harga_jual) }, { label: "DPP nilai lain", nilai: rupiah(n.dpp_nilai_lain) },
        { label: "PPN", nilai: rupiah(n.ppn) }]
    : [];

  const pembayaran: PasanganCetak[] = [];
  for (const p of n.pembayaran) {
    const nama = p.jenis === "pindahan" ? `${METODE[p.metode] ?? p.metode} (dari nota lama)` : (METODE[p.metode] ?? p.metode);
    pembayaran.push({ label: nama, nilai: rupiah(p.jumlah) });
    if (p.metode === "tunai" && p.uang_diterima !== null) {
      pembayaran.push({ label: "Diterima", nilai: rupiah(p.uang_diterima) });
      pembayaran.push({ label: "Kembali", nilai: rupiah(p.kembalian ?? 0) });
    }
    if (p.referensi) pembayaran.push({ label: "Ref.", nilai: p.referensi });
  }
  if (n.jatuh_tempo) pembayaran.push({ label: "Jatuh tempo", nilai: tanggalTampil(n.jatuh_tempo) });

  const kaki: string[] = [];
  if (n.toko.pkp) kaki.push("Harga sudah termasuk PPN");
  if (n.toko.pkp && n.jenis_nota === "faktur_pajak") kaki.push("Faktur pajak menyusul dari Coretax");
  if (n.toko.rekening_bank && n.pembayaran.some((p) => p.metode === "transfer" || p.metode === "tempo")) {
    kaki.push(`Transfer ke ${n.toko.rekening_bank}`);
  }
  if (n.toko.pesan_nota) kaki.push(...n.toko.pesan_nota.split("\n"));
  kaki.push("Terima kasih");

  const judul = `${n.mengganti_nota_id ? "NOTA PENGGANTI" : "NOTA"}${n.jenis_nota === "faktur_pajak" ? " (FAKTUR PAJAK)" : ""}`;
  return { merek: n.toko.merek ?? null, kepala, judul, info, pembeli, baris, ringkasan, pajak, pembayaran, kaki };
}

export interface KwitansiCetak {
  /** [rev 3.13] the store's brand, printed large above kepala; null = none */
  merek: string | null;
  kepala: string[];
  judul: string;
  info: PasanganCetak[];
  rincian: PasanganCetak[];
  kaki: string[];
}

/** The printed tempo receipt, from the kwitansi data of terima_pembayaran_tempo. */
export function kwitansiUntukCetak(k: Kwitansi): KwitansiCetak {
  const kepala = [k.toko.nama_nota];
  if (k.toko.alamat) kepala.push(k.toko.alamat);
  if (k.toko.telepon) kepala.push(`Telp. ${k.toko.telepon}`);
  const info: PasanganCetak[] = [
    { label: "Tanggal", nilai: `${tanggalTampil(k.tanggal)} ${jamWib(k.waktu)}` },
    { label: "Kasir", nilai: k.kasir_nama },
    { label: "Diterima dari", nilai: k.pembeli_nama },
    { label: k.nota_id ? "Untuk nota" : "Untuk piutang", nilai: `${k.nomor} (${tanggalTampil(k.tanggal_dokumen)})` },
  ];
  if (k.jatuh_tempo) info.push({ label: "Jatuh tempo", nilai: tanggalTampil(k.jatuh_tempo) });
  const rincian: PasanganCetak[] = [
    { label: "Tagihan", nilai: rupiah(k.tagihan) },
    { label: "Sisa sebelum", nilai: rupiah(k.sisa_sebelum) },
    { label: `Dibayar (${METODE[k.metode] ?? k.metode})`, nilai: rupiah(k.jumlah) },
  ];
  if (k.metode === "tunai" && k.uang_diterima !== null) {
    rincian.push({ label: "Diterima", nilai: rupiah(k.uang_diterima) }, { label: "Kembali", nilai: rupiah(k.kembalian ?? 0) });
  }
  if (k.referensi) rincian.push({ label: "Ref.", nilai: k.referensi });
  rincian.push({ label: "Sisa", nilai: rupiah(k.sisa_sesudah) });
  return { merek: k.toko.merek ?? null, kepala, judul: "KWITANSI", info, rincian, kaki: [k.sisa_sesudah === 0 ? "LUNAS" : "Terima kasih"] };
}

// ---- [rev 3.7] A kwitansi from a payment read (the print list), the same Kwitansi as the answer's.

/** One payment row of a pelunasan's bill, as the read returns it. */
export interface PelunasanBaca {
  id: string;
  jenis: string;
  metode?: string;
  jumlah: Int64;
  waktu: string;
}
/** The `pembayaran { … }` selection of AntrianCetak (8.2) for a kwitansi: the payment, its bill and the store. */
export interface PembayaranKwitansiBaca {
  id: string;
  tokoId?: string | null;
  tanggal: string;
  waktu: string;
  kasirUid: string;
  kasirNama: string;
  metode: string;
  jumlah: Int64;
  uangDiterima: Int64 | null;
  kembalian: Int64 | null;
  referensi: string | null;
  notaId: string | null;
  piutangAwalId: string | null;
  nota?: {
    nomor: string; tanggal: string; jatuhTempo: string | null; pelangganId: string; pembeliNama: string;
    tokoNamaNota: string; tokoAlamat: string | null; tokoNpwp: string | null; tokoTelepon: string | null; tokoRekeningBank: string | null;
    tokoMerek?: string | null;
    pembayarans_on_nota: PelunasanBaca[];
  } | null;
  piutangAwal?: {
    nomorAsal: string; tanggalAsal: string; jatuhTempo: string; jumlah: Int64; pelangganId: string; pelanggan?: { nama: string } | null;
    pembayarans_on_piutangAwal: PelunasanBaca[];
  } | null;
  toko?: { id?: string; namaNota: string; alamat: string | null; npwp: string | null; telepon: string | null; rekeningBank: string | null;
    merekCetak?: string | null } | null;
  [lain: string]: unknown;
}

/** (waktu, id) order of the payment rows, as _kwitansi_json compares them. */
function sebelum(a: { waktu: string; id: string }, b: { waktu: string; id: string }): boolean {
  const ta = new Date(a.waktu).getTime();
  const tb = new Date(b.waktu).getTime();
  if (ta !== tb) return ta < tb;
  // the same millisecond: the text keeps the microseconds when the read gives them
  const wa = a.waktu.replace(/Z$/, "").padEnd(26, "0");
  const wb = b.waktu.replace(/Z$/, "").padEnd(26, "0");
  if (wa !== wb) return wa < wb;
  return id(a.id) < id(b.id);
}

/**
 * [rev 3.7] The kwitansi of a pelunasan from a payment read (the print list, AntrianCetak), in the same
 * Kwitansi shape as the answer of terima_pembayaran_tempo (_kwitansi_json): the bill is the nota's tempo
 * part or the Piutang awal amount, and sisa counts the pelunasan rows up to and including this one in
 * (waktu, id) order, so a reprint prints exactly what the first print did through kwitansiUntukCetak.
 */
export function kwitansiDariBaca(p: PembayaranKwitansiBaca): Kwitansi {
  const n = p.nota ?? null;
  const a = p.piutangAwal ?? null;
  if (!n && !a) throw new Error("kwitansiDariBaca: the payment has no nota and no Piutang awal");
  const baris = (n ? n.pembayarans_on_nota : a!.pembayarans_on_piutangAwal) ?? [];
  const tagihan = n
    ? baris.filter((x) => x.jenis === "pada_nota" && x.metode === "tempo").reduce((s, x) => s + uang(x.jumlah), 0)
    : uang(a!.jumlah);
  const ini = { waktu: p.waktu, id: p.id };
  const dibayarSebelum = baris.filter((x) => x.jenis === "pelunasan" && sebelum(x, ini)).reduce((s, x) => s + uang(x.jumlah), 0);
  const jumlah = uang(p.jumlah);
  const t = p.toko ?? null;
  return {
    pembayaran_id: id(p.id), toko_id: id(p.tokoId ?? t?.id ?? ""), tanggal: p.tanggal, waktu: iso(p.waktu),
    kasir_uid: p.kasirUid, kasir_nama: p.kasirNama,
    metode: p.metode, jumlah, uang_diterima: uangNull(p.uangDiterima), kembalian: uangNull(p.kembalian), referensi: p.referensi,
    nota_id: idNull(p.notaId), piutang_awal_id: idNull(p.piutangAwalId),
    nomor: n ? n.nomor : a!.nomorAsal, tanggal_dokumen: n ? n.tanggal : a!.tanggalAsal, jatuh_tempo: n ? n.jatuhTempo : a!.jatuhTempo,
    pelanggan_id: id(n ? n.pelangganId : a!.pelangganId), pembeli_nama: n ? n.pembeliNama : (a!.pelanggan?.nama ?? ""),
    toko: n
      ? { nama_nota: n.tokoNamaNota, alamat: n.tokoAlamat, npwp: n.tokoNpwp, telepon: n.tokoTelepon, rekening_bank: n.tokoRekeningBank,
          merek: n.tokoMerek ?? null }
      : { nama_nota: t?.namaNota ?? "", alamat: t?.alamat ?? null, npwp: t?.npwp ?? null, telepon: t?.telepon ?? null, rekening_bank: t?.rekeningBank ?? null,
          merek: t?.merekCetak ?? null },
    tagihan, sisa_sebelum: tagihan - dibayarSebelum, sisa_sesudah: tagihan - dibayarSebelum - jumlah,
  };
}
