// Recents, favourites and use counts (spec 8.5.4). Kept per user on each device (the web app stores
// the JSON in localStorage under `pos:cari:v1:<uid>`); no table and no action in Phase 1. These
// functions are pure: they return a new value and never touch storage.

export interface RiwayatCari {
  readonly versi: 1;
  /** barang ids, most recent first, at most `BATAS_TERBARU`. */
  readonly terbaru: readonly string[];
  /** barang ids in the order they were starred, at most `BATAS_FAVORIT`. */
  readonly favorit: readonly string[];
  /** barang id -> times added to a cart, at most `BATAS_FREKUENSI` entries. */
  readonly frekuensi: Readonly<Record<string, number>>;
}

export const BATAS_TERBARU = 30;
export const BATAS_FAVORIT = 60;
export const BATAS_FREKUENSI = 500;
/** When a count reaches this, every count is halved, so old habits fade. */
export const PUNCAK_FREKUENSI = 4_096;

export function riwayatKosong(): RiwayatCari {
  return { versi: 1, terbaru: [], favorit: [], frekuensi: {} };
}

function daftarId(x: unknown, batas: number): string[] {
  if (!Array.isArray(x)) return [];
  const hasil: string[] = [];
  const ada = new Set<string>();
  for (const v of x) {
    if (typeof v === "string" && v !== "" && !ada.has(v)) {
      ada.add(v);
      hasil.push(v);
      if (hasil.length >= batas) break;
    }
  }
  return hasil;
}

/** Reads a stored value (already JSON-parsed); anything malformed gives an empty or trimmed history. */
export function bacaRiwayat(x: unknown): RiwayatCari {
  if (typeof x !== "object" || x === null) return riwayatKosong();
  const o = x as Record<string, unknown>;
  if (o["versi"] !== 1) return riwayatKosong();
  const frekuensi: Record<string, number> = {};
  const f = o["frekuensi"];
  if (typeof f === "object" && f !== null && !Array.isArray(f)) {
    const pasangan = Object.entries(f as Record<string, unknown>)
      .filter((e): e is [string, number] => typeof e[1] === "number" && Number.isSafeInteger(e[1]) && e[1] > 0)
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .slice(0, BATAS_FREKUENSI);
    for (const [k, v] of pasangan) frekuensi[k] = v;
  }
  return { versi: 1, terbaru: daftarId(o["terbaru"], BATAS_TERBARU), favorit: daftarId(o["favorit"], BATAS_FAVORIT), frekuensi };
}

/** Records that an item was added to a cart: it moves to the front of the recents and its count grows. */
export function catatPakai(r: RiwayatCari, barangId: string): RiwayatCari {
  const terbaru = [barangId, ...r.terbaru.filter((id) => id !== barangId)].slice(0, BATAS_TERBARU);
  let frekuensi: Record<string, number> = { ...r.frekuensi, [barangId]: (r.frekuensi[barangId] ?? 0) + 1 };
  if (frekuensi[barangId]! >= PUNCAK_FREKUENSI) {
    const separuh: Record<string, number> = {};
    for (const [k, v] of Object.entries(frekuensi)) if (v >= 2) separuh[k] = Math.floor(v / 2);
    frekuensi = separuh;
  }
  const kunci = Object.keys(frekuensi);
  if (kunci.length > BATAS_FREKUENSI) {
    // Drop the smallest counts, never the item just used.
    const urut = kunci
      .filter((k) => k !== barangId)
      .sort((a, b) => frekuensi[a]! - frekuensi[b]! || (a < b ? -1 : 1));
    for (const k of urut.slice(0, kunci.length - BATAS_FREKUENSI)) delete frekuensi[k];
  }
  return { versi: 1, terbaru, favorit: r.favorit, frekuensi };
}

/**
 * Stars or unstars an item. When `BATAS_FAVORIT` items are already starred, starring another
 * changes nothing and `penuh` is true (the screen says "Favorit penuh").
 */
export function ubahFavorit(r: RiwayatCari, barangId: string): { riwayat: RiwayatCari; favorit: boolean; penuh: boolean } {
  if (r.favorit.includes(barangId)) {
    return { riwayat: { ...r, favorit: r.favorit.filter((id) => id !== barangId) }, favorit: false, penuh: false };
  }
  if (r.favorit.length >= BATAS_FAVORIT) return { riwayat: r, favorit: false, penuh: true };
  return { riwayat: { ...r, favorit: [...r.favorit, barangId] }, favorit: true, penuh: false };
}
