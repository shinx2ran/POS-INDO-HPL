// The printed delivery note (Surat jalan): one per nota, one copy or (when the screen's "Rangkap dua" is ticked) two copies, one of which stays with the store. Display-only:
// it is laid out from the 5.4 nota object alone and writes nothing. It carries NO prices, discounts, totals or
// tax, only what goes on the truck: the item names, quantities and units. The header (brand and store lines)
// is the one the nota prints for that nota's store, taken from notaUntukCetak so the two never drift apart.
// The delivery address and the note are typed on the print page and are not saved anywhere.
import { notaUntukCetak, jamWib, qtyTampil, tanggalTampil, type PasanganCetak } from "./cetak.ts";
import type { NotaLengkap } from "./jawaban.ts";

export type UkuranSuratJalan = "thermal" | "a5";

export interface BarisSuratJalan {
  /** item name (and code), as the nota prints it */
  nama: string;
  /** "2,5" (a decimal comma, no trailing zeros) */
  qty: string;
  /** "lembar"; empty when the line has no unit */
  satuan: string;
}
export interface SuratJalanCetak {
  merek: string | null;
  kepala: string[];
  judul: string;
  info: PasanganCetak[];
  pelanggan: string;
  /** "" = a blank line to write on */
  alamatKirim: string;
  baris: BarisSuratJalan[];
  /** "" = a blank line to write on */
  catatan: string;
  /** the three signature boxes, in order */
  tandaTangan: string[];
  /** "Lembar 1 dari 2" */
  lembar: string;
}

export const LEMBAR_SURAT_JALAN = 2;
export const TANDA_TANGAN_SURAT_JALAN = ["Pengirim", "Sopir", "Penerima"] as const;

export interface OpsiSuratJalan {
  /** typed on the print page; undefined = the customer's address on the nota (blank when it has none) */
  alamatKirim?: string;
  catatan?: string;
}

/** The delivery address the print page starts with: the buyer's address saved on the nota, or "". */
export const alamatKirimAwal = (n: NotaLengkap): string => n.pembeli.alamat ?? "";

/** One sheet ("Lembar `lembar` dari 2") of the surat jalan of a nota. */
export function suratJalanUntukCetak(n: NotaLengkap, opsi: OpsiSuratJalan = {}, lembar = 1): SuratJalanCetak {
  const c = notaUntukCetak(n);
  const baris: BarisSuratJalan[] = n.baris.filter((b) => b.jenis_baris === "barang").map((b) => ({
    nama: b.kode_barang ? `${b.nama_barang} (${b.kode_barang})` : b.nama_barang,
    qty: qtyTampil(b.qty),
    satuan: b.satuan ?? "",
  }));
  return {
    merek: c.merek, kepala: c.kepala, judul: "SURAT JALAN",
    info: [{ label: "No. nota", nilai: n.nomor }, { label: "Tanggal", nilai: `${tanggalTampil(n.tanggal)} ${jamWib(n.waktu)}` }],
    pelanggan: n.pembeli.nama,
    alamatKirim: (opsi.alamatKirim ?? alamatKirimAwal(n)).trim(),
    baris,
    catatan: (opsi.catatan ?? "").trim(),
    tandaTangan: [...TANDA_TANGAN_SURAT_JALAN],
    lembar: `Lembar ${lembar} dari ${LEMBAR_SURAT_JALAN}`,
  };
}

/** The two sheets of one nota's surat jalan. */
export const suratJalanLembar = (n: NotaLengkap, opsi: OpsiSuratJalan = {}): SuratJalanCetak[] =>
  Array.from({ length: LEMBAR_SURAT_JALAN }, (_, i) => suratJalanUntukCetak(n, opsi, i + 1));

/** One surat jalan per nota (a two-store cart gives two, each under its own store): never a combined one. */
export const suratJalanUntukNota = (notas: NotaLengkap[]): SuratJalanCetak[][] => notas.map((n) => suratJalanLembar(n));
