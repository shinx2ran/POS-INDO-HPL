// [rev 3.54] (decision 403) The warnings of a Koreksi's answer, handed from Kasir to Riwayat: a Koreksi ends on the print view and goes back to
// Riwayat, where Kasir's own notice is not on show. Kept in memory only, per store, and read once.
const titipan = new Map<string, string>();

export function titipPeringatan(tokoId: string, teks: string): void {
  titipan.set(tokoId, teks);
}

export function ambilPeringatan(tokoId: string): string | null {
  const teks = titipan.get(tokoId) ?? null;
  titipan.delete(tokoId);
  return teks;
}
