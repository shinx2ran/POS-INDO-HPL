// A barcode scanner types into the focused box and ends with Enter. One shared rule tells that from a person typing, for the small dialogs of the till
// (Harga manual, the name of a held cart): 8 or more changes of the box (the text differs from the one before) within 300 ms before the Enter are no
// person typing (a paste is one change). Every change counts, also the first, which replaces a selected old text. The text to put back is what the box
// held before the burst: from the Enter, walk back through changes less than 100 ms apart; the entry before the first of them.
// Known and accepted: a scanner slower than about 37 ms a character, or one that sends no Enter, is not caught.
export interface KetikanBox { t: number; teks: string }

/** What the box held before the burst, when the changes up to `akhir` (ms) look like a scan; null when they do not. */
export function teksSebelumPindaian(riwayat: readonly KetikanBox[], akhir: number): KetikanBox | null {
  const ubah = riwayat.filter((x, j) => j > 0 && x.t >= akhir - 300 && x.teks !== riwayat[j - 1]!.teks).length;
  if (ubah < 8 || riwayat.length === 0) return null;
  let i = riwayat.length - 1;
  while (i > 0 && riwayat[i]!.t - riwayat[i - 1]!.t < 100) i--;
  return i > 0 ? riwayat[i - 1]! : riwayat[0]!;
}
