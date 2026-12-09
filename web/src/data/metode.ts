// [rev 3.17] (decision 287) A nota's methods as the views give them (VRiwayatNota, VLaporanPenjualan): a sorted comma
// list ("transfer,tunai"). One method is shown as it comes; several are named and joined, cash first ("Tunai + Transfer").
const URUT_METODE = ["tunai", "transfer", "tempo", "pindahan"];
const NAMA_METODE: Record<string, string> = { tunai: "Tunai", transfer: "Transfer", tempo: "Tempo", pindahan: "Pindahan" };

/** True when the list names more than one method (a mixed nota, or a Koreksi replacement with a carried part and a difference). */
export const metodeGanda = (metode: string | null): boolean => (metode ?? "").split(",").filter(Boolean).length > 1;

export function metodeTampil(metode: string | null): string {
  if (metode === null) return "";
  const m = metode.split(",").filter(Boolean);
  if (m.length < 2) return metode;
  const urut = (x: string) => { const i = URUT_METODE.indexOf(x); return i < 0 ? URUT_METODE.length : i; };
  return m.sort((a, b) => urut(a) - urut(b)).map((x) => NAMA_METODE[x] ?? x).join(" + ");
}
