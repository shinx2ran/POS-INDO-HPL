// Refusal of a calculation (spec 3.6 "Errors"). The SQL twins call _tolak(kode) with the same codes
// (Appendix A): QTY_TIDAK_VALID, HARGA_TIDAK_VALID, DISKON_TIDAK_VALID, ONGKIR_TIDAK_VALID,
// TOTAL_TIDAK_VALID, BARIS_KOSONG, BARIS_TERLALU_BANYAK, PECAHAN_NEGATIF, plus
// PENGATURAN_PAJAK_TIDAK_DIDUKUNG, MUATAN_TIDAK_VALID and VOLUME_BARANG_KOSONG for malformed settings,
// weights and freight inputs.
export class GalatHitung extends Error {
  readonly kode: string;
  readonly rincian: Record<string, unknown> | undefined;

  constructor(kode: string, rincian?: Record<string, unknown>) {
    super(kode);
    this.name = "GalatHitung";
    this.kode = kode;
    this.rincian = rincian;
  }
}
