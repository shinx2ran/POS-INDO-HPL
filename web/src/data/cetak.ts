// The printed nota (1.6, 5.4): laid out from the 5.4 object alone. `notaDariBaca` turns a NotaById /
// NotaByKunci / NotaByNomor / AntrianCetak read into the 5.4 shape, so a reprint is the same nota; the
// printed layout is kontrak's `notaUntukCetak` (the only mapper, 1.6), re-exported here, so the web prints
// exactly what kontrak's tests check (review of the cashier core: the web's own twin is gone).
// [rev 3.7] A kwitansi is printed only through kontrak's `kwitansiUntukCetak`: from the answer of
// terima_pembayaran_tempo (its `kwitansi`), and from a payment read of the print list through kontrak's
// `kwitansiDariBaca`, which gives the same Kwitansi object (1.6). The web keeps no kwitansi layout.
import { type NotaBaca, type NotaLengkap as NotaKontrak, notaDariBaris, notaUntukCetak as notaKontrak } from "@pos/kontrak";
import type { NotaLengkap } from "./jenis.ts";
export type { KwitansiCetak, NotaCetak } from "@pos/kontrak";
export { kwitansiDariBaca, kwitansiUntukCetak } from "@pos/kontrak";
export type { NotaLengkap as NotaLengkapKontrak } from "@pos/kontrak";
export { alamatKirimAwal, suratJalanLembar, suratJalanUntukCetak, suratJalanUntukNota, type SuratJalanCetak, type UkuranSuratJalan } from "@pos/kontrak";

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
    tokoRekeningBank: isi("tokoRekeningBank", null), tokoMerek: isi("tokoMerek", null), tokoPesanNota: isi("tokoPesanNota", null),
    pembeliAlamat: isi("pembeliAlamat", null),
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
