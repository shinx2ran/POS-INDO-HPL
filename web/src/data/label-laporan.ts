// Display labels of the raw codes the report views carry (8.4). The screens and the Excel sheets show these; the
// filter boxes still send the raw code. An unknown code is shown as it is.

const pilih = (peta: Record<string, string>, kode: string | null | undefined): string => (kode === null || kode === undefined ? "" : (peta[kode] ?? kode));

const STATUS_PPN: Record<string, string> = {
  dikreditkan: "Dikreditkan",
  menunggu_faktur: "Menunggu faktur",
  dibebankan: "Dibebankan (tidak dikreditkan)",
  biaya: "Tidak dapat dikreditkan (masuk biaya)",
  tanpa_ppn: "Tanpa PPN",
  dibalik: "Dibalik",
};
export const labelStatusPpn = (k: string | null | undefined) => pilih(STATUS_PPN, k);

export const labelStatusBeli = (k: string | null | undefined) => pilih({ aktif: "Aktif", dibalik: "Dibalik", pengganti: "Pengganti" }, k);
export const labelKeputusanPpn = (k: string | null | undefined) => pilih({ dibebankan: "Dibebankan", dikreditkan: "Dikreditkan", pembalikan: "Pembalikan" }, k);
export const labelStatusOpname = (k: string | null | undefined) => pilih({ dibuka: "Dibuka", ditutup: "Ditutup", disetujui: "Disetujui", dibatalkan: "Dibatalkan" }, k);
export const labelJenisOpname = (k: string | null | undefined) => pilih({ stok: "Stok", awal: "Awal" }, k);
export const labelSumberOpname = (k: string | null | undefined) => pilih({ dihitung: "Dihitung", tidak_dihitung_nol: "Tidak dihitung (nol)" }, k);
/** [rev 3.49] 'kas': the office cash, "Kas kantor" (spec 8.4). */
export const labelTempat = (k: string | null | undefined) => pilih({ laci: "Laci", kas: "Kas kantor", rekening: "Rekening" }, k);

/** A money-out kind as KasHarian shows it ("Bayar supplier"; otherwise underscores become spaces), first letter capital. */
export function labelJenisKeluar(k: string | null | undefined): string {
  if (!k) return "";
  if (k === "bayar_supplier") return "Bayar supplier";
  const t = k.replaceAll("_", " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}
