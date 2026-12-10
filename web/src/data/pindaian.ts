// A barcode scanner types into the focused box and ends with Enter. One shared rule tells that from a person typing, for the small dialogs of the till
// (Harga manual, the name of a held cart): 8 or more digit-adding changes of the box within 300 ms before the Enter are no person typing (a paste is
// one change). Counted by changes, not digits gained: a scan replaces the selected old text.
export interface KetikanBox { t: number; teks: string }

/** What the box held before the burst, when the changes up to `akhir` (ms) look like a scan; null when they do not. */
export function teksSebelumPindaian(riwayat: readonly KetikanBox[], akhir: number): KetikanBox | null {
  const digit = (t: string) => t.replace(/\D/g, "").length;
  const tambah = riwayat.filter((x, j) => j > 0 && x.t >= akhir - 300 && digit(x.teks) > digit(riwayat[j - 1]!.teks)).length;
  if (tambah < 8) return null;
  return [...riwayat].reverse().find((x) => x.t < akhir - 300) ?? riwayat[0]!;
}
