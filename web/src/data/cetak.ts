// The printed nota (1.6, 5.4): laid out from the 5.4 object alone. `notaDariBaca` turns a NotaById /
// NotaByKunci / NotaByNomor / AntrianCetak read into the 5.4 shape, so a reprint is the same nota; the
// printed layout is kontrak's `notaUntukCetak` (the only mapper, 1.6), re-exported here, so the web prints
// exactly what kontrak's tests check (review of the cashier core: the web's own twin is gone).
// A kwitansi from the answer of terima_pembayaran_tempo is kontrak's `kwitansiUntukCetak`;
// `kwitansiDariBaca` lays out one from a payment read (a reprint from the print list, or the fake backend,
// which carry no bill snapshot) in the same KwitansiCetak shape.
import { type KwitansiCetak, type NotaBaca, type NotaLengkap as NotaKontrak, notaDariBaris, notaUntukCetak as notaKontrak,
  kwitansiUntukCetak, rupiah, tanggalTampil, jamWib } from "@pos/kontrak";
import type { NotaLengkap, PembayaranKwitansi } from "./jenis.ts";
export type { KwitansiCetak, NotaCetak } from "@pos/kontrak";
export { kwitansiUntukCetak };

type R = Record<string, unknown>;
/** A NotaLengkap selection of a read (camelCase, 8.2) -> the 5.4 object. Delegates to kontrak's
 *  `notaDariBaris` (1.6), so a reprint deep-equals the saving answer's data.nota the same way the
 *  emulator test of kontrak checks it (payments by id, waktu as _iso, komisi from komisiPenerimaId). */
export function notaDariBaca(r: R): NotaLengkap {
  const isi = (k: string, v: unknown) => (r[k] === undefined ? v : r[k]);
  const lengkap = {
    ...r,
    tokoId: isi("tokoId", (r.toko as R | undefined)?.id), pelangganId: isi("pelangganId", (r.pelanggan as R | undefined)?.id),
    tanggalDimasukkan: isi("tanggalDimasukkan", null), nomorKertas: isi("nomorKertas", null), kodeTransaksi: isi("kodeTransaksi", null),
    tingkatHarga: isi("tingkatHarga", null), jatuhTempo: isi("jatuhTempo", null), komisiPenerimaId: isi("komisiPenerimaId", null),
    komisiJumlah: isi("komisiJumlah", null), menggantiNotaId: isi("menggantiNotaId", null), pkp: r.pkp === true,
    tokoAlamat: isi("tokoAlamat", null), tokoNpwp: isi("tokoNpwp", null), tokoTelepon: isi("tokoTelepon", null),
    tokoRekeningBank: isi("tokoRekeningBank", null), pembeliAlamat: isi("pembeliAlamat", null),
    pembeliJenisIdentitas: isi("pembeliJenisIdentitas", null), pembeliNomorIdentitas: isi("pembeliNomorIdentitas", null),
    barisNotas_on_nota: ((r.barisNotas_on_nota as R[] | undefined) ?? []).map((b) => ({
      barangId: null, satuanJualId: null, tingkatDipakai: null, kodeBarang: null, satuan: null, isi: null, ...b,
    })),
    pembayarans_on_nota: ((r.pembayarans_on_nota as R[] | undefined) ?? []).map((p) => ({
      uangDiterima: null, kembalian: null, referensi: null, notaAsalId: null, ...p,
    })),
  };
  return notaDariBaris(lengkap as unknown as NotaBaca) as unknown as NotaLengkap;
}


/** The only mapper from a nota to its printed layout (1.6): kontrak's. */
export const notaUntukCetak = (nota: NotaLengkap) => notaKontrak(nota as unknown as NotaKontrak);

const METODE: Record<string, string> = { tunai: "Tunai", transfer: "Transfer", tempo: "Tempo" };

/** A kwitansi laid out from a payment read (no bill snapshot): the same KwitansiCetak shape as kontrak's. */
export function kwitansiDariBaca(p: PembayaranKwitansi): KwitansiCetak {
  const info = [{ label: "Tanggal", nilai: `${tanggalTampil(p.tanggal)} ${jamWib(p.waktu)}` }, { label: "Kasir", nilai: p.kasirNama }];
  if (p.pelangganNama) info.push({ label: "Diterima dari", nilai: p.pelangganNama });
  info.push(p.notaNomor ? { label: "Untuk nota", nilai: p.notaNomor } : { label: "Untuk piutang", nilai: p.piutangNomor ?? "" });
  const rincian = [{ label: `Dibayar (${METODE[p.metode] ?? p.metode})`, nilai: rupiah(p.jumlah) }];
  if (p.metode === "tunai" && p.uangDiterima !== null) {
    rincian.push({ label: "Diterima", nilai: rupiah(p.uangDiterima) }, { label: "Kembali", nilai: rupiah(p.kembalian ?? 0) });
  }
  if (p.referensi) rincian.push({ label: "Ref.", nilai: p.referensi });
  if (p.sisaSesudah !== null) rincian.push({ label: "Sisa", nilai: rupiah(p.sisaSesudah) });
  return { kepala: [p.tokoNamaNota], judul: "KWITANSI", info, rincian, kaki: [p.sisaSesudah === 0 ? "LUNAS" : "Terima kasih"] };
}
