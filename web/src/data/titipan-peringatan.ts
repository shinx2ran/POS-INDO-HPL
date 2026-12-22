// [rev 3.54] (decision 403) The warnings of a Koreksi's answer, handed from Kasir to Riwayat: a Koreksi ends on the print view and goes back to
// Riwayat, where Kasir's own notice is not on show. Kept in memory only, for the user who made the Koreksi and per store, and read once; each
// names its nota, since it may be read later than it was made (another store was chosen in between).
const titipan = new Map<string, string[]>();
const kunci = (uid: string, toko: string) => `${uid}|${toko}`;

export function titipPeringatan(x: { uid: string; toko: string; nomor: string; teks: string }): void {
  const k = kunci(x.uid, x.toko);
  titipan.set(k, [...(titipan.get(k) ?? []), `Nota ${x.nomor}: ${x.teks}`]);
}

export function ambilPeringatan(uid: string, toko: string): string | null {
  const k = kunci(uid, toko);
  const teks = titipan.get(k)?.join("; ") ?? null;
  titipan.delete(k);
  return teks;
}
