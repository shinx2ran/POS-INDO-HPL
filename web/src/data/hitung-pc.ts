// Counting on the PC (4.9 kirim_hitung_pc, decision 291): the draft kept on this device while the cashier types, the search over the
// item list, and the rows of the payload. The quantity rule is the phone page's (`bacaQty` of kontrak). The database decides every
// rule again; nothing here knows a stock or a cost (the read HitungPc gives none).
import { bacaQty, CATATAN_HITUNG_PC_MAKS } from "@pos/kontrak";
import { BATAS_BARIS_PC, type BarangHitungPc } from "./opname.ts";

/** What is typed for one item: the count as text and an optional short note. */
export interface IsianPc { teks: string; catatan: string }
export type DrafPc = Record<string, IsianPc>;

/** One draft per user, store, count and area: another user on the same PC never reads it. */
export const kunciDraf = (uid: string, toko: string, opname: string, area: string): string => `pos:hitungpc:${uid}:${toko}:${opname}:${area}`;

export function bacaDraf(kunci: string): DrafPc {
  try {
    const x: unknown = JSON.parse(localStorage.getItem(kunci) ?? "null");
    const isian = x && typeof x === "object" ? (x as { isian?: unknown }).isian : null;
    if (!isian || typeof isian !== "object") return {};
    const hasil: DrafPc = {};
    for (const [id, v] of Object.entries(isian as Record<string, unknown>)) {
      const o = (v ?? {}) as { teks?: unknown; catatan?: unknown };
      if (typeof o.teks === "string" && typeof o.catatan === "string" && (o.teks !== "" || o.catatan !== "")) hasil[id] = { teks: o.teks, catatan: o.catatan };
    }
    return hasil;
  } catch { return {}; }
}

export function tulisDraf(kunci: string, d: DrafPc): void {
  try {
    if (Object.keys(d).length === 0) localStorage.removeItem(kunci);
    else localStorage.setItem(kunci, JSON.stringify({ versi: 1, isian: d }));
  } catch { /* storage full or refused: the draft then lives in memory only */ }
}

export const hapusDraf = (kunci: string): void => {
  try { localStorage.removeItem(kunci); } catch { /* nothing to remove */ }
};

/** The search box: every word must be in the code, name, brand, category or an old Toqoo name of the item. */
export function cocokBarangPc(b: BarangHitungPc, cari: string): boolean {
  const kata = cari.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (kata.length === 0) return true;
  const jerami = [b.kode, b.nama, b.merek ?? "", b.kategori ?? "", ...b.namaToqoo].join(" ").toLowerCase();
  return kata.every((k) => jerami.includes(k));
}

/** The longest note per row: the constant of the payload schema (kontrak). */
export const BATAS_CATATAN_PC = CATATAN_HITUNG_PC_MAKS;

export interface BarisPc { barang_id: string; qty: string; area: string; catatan?: string }

/**
 * The rows of one area from the draft, in the item list's order. An item with no count typed is left out (with its note);
 * `salah` are the items whose count is not valid yet; `terlaluBanyak` is set over the 1,500 rows one call takes.
 */
export function susunBarisPc(barang: readonly BarangHitungPc[], draf: DrafPc, area: string): { baris: BarisPc[]; salah: string[]; terlaluBanyak: boolean } {
  const baris: BarisPc[] = [];
  const salah: string[] = [];
  for (const b of barang) {
    const x = draf[b.id];
    if (!x) continue;
    const q = bacaQty(x.teks, b.qtyPecahanBoleh, 1);
    if (q.jenis === "kosong") continue;
    if (q.jenis === "salah") { salah.push(b.id); continue; }
    const catatan = x.catatan.trim();
    baris.push(catatan ? { barang_id: b.id, qty: q.qty, area, catatan } : { barang_id: b.id, qty: q.qty, area });
  }
  return { baris, salah, terlaluBanyak: baris.length > BATAS_BARIS_PC };
}
