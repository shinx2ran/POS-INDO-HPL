// Counting on the PC (4.9 kirim_hitung_pc, decision 291): the draft kept on this device while the cashier types, the search over the
// item list, and the rows of the payload. The quantity rule is the phone page's (`bacaQty` of kontrak). The database decides every
// rule again; nothing here knows a stock or a cost (the read HitungPc gives none).
import { bacaQty, CATATAN_HITUNG_PC_MAKS } from "@pos/kontrak";
import { BATAS_BARIS_PC, type BarangHitungPc, type BarisKirimanPc, type KirimanPc } from "./opname.ts";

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

const MILI = /^(\d+)(?:\.(\d{1,3}))?$/;

/** The database's quantity text ("12.000", "2.500") as thousandths; null when it is not a plain non-negative number. */
function milliDariDasar(teks: string): bigint | null {
  const m = MILI.exec(teks.trim());
  if (!m) return null;
  return BigInt(m[1]!) * 1000n + BigInt((m[2] ?? "").padEnd(3, "0"));
}

/** Thousandths as the text the box and `bacaQty` take: no trailing zero decimals, a decimal comma ("12", "2,5", "0"). */
function tulisMilli(m: bigint): string {
  const bulat = m / 1000n;
  const sisa = (m % 1000n).toString().padStart(3, "0").replace(/0+$/, "");
  return sisa ? `${bulat},${sisa}` : `${bulat}`;
}

/** One stored quantity as the box shows it: "12.000" gives "12", "2.500" gives "2,5", "0.000" gives "0". Null when unreadable. */
export const qtyDasarKeTeks = (qtyDasar: string): string | null => {
  const m = milliDariDasar(qtyDasar);
  return m === null ? null : tulisMilli(m);
};

/** What `kirimanBerlaku` reads of a send. */
export type KirimanUrut = Pick<KirimanPc, "id" | "hitungUlang" | "diketikDiPc" | "dipakaiPada" | "ditarikPada"> & { baris: readonly Pick<BarisKirimanPc, "area">[] };

const waktuMs = (t: string | null): number => (t ? Date.parse(t) : Number.NEGATIVE_INFINITY);

/**
 * The send whose rows count for an area: the twin of the database's `_baris_hitung_berlaku` (4.9 [rev 3.22], decision 292). Among the
 * sends that are used, not withdrawn and have a row for the area, PC calls and recount links rank first, then the newest `dipakaiPada`
 * (a tie goes to the larger id: the read does not give the creation time the database breaks it with). So a PC call or a recount link
 * always beats a regular phone link, and among those two kinds the newest counts. Null when no send counts for the area.
 */
export function kirimanBerlaku<T extends KirimanUrut>(kiriman: readonly T[], area: string): T | null {
  const kelas = (k: T) => (k.hitungUlang || k.diketikDiPc ? 1 : 0);
  let menang: T | null = null;
  for (const k of kiriman) {
    if (k.ditarikPada !== null || k.dipakaiPada === null || !k.baris.some((r) => r.area === area)) continue;
    if (menang === null) { menang = k; continue; }
    const selisih = kelas(k) - kelas(menang) || waktuMs(k.dipakaiPada) - waktuMs(menang.dipakaiPada) || ((k.dipakaiPada ?? "").localeCompare(menang.dipakaiPada ?? ""))
      || k.id.localeCompare(menang.id);
    if (selisih > 0) menang = k;
  }
  return menang;
}

/**
 * The sheet of an area from the rows of the send that counts for it (`kirimanBerlaku`), whoever typed them: rows of this area only; an item in several rows is added
 * (exact, in thousandths); the note is the first non-empty one. Nothing is written to the device from here.
 */
export function drafDariKiriman(baris: readonly BarisKirimanPc[], area: string): DrafPc {
  const jumlah = new Map<string, bigint>();
  const catatan = new Map<string, string>();
  for (const r of baris) {
    if (r.area !== area) continue;
    const m = milliDariDasar(r.qtyDasar);
    if (m === null) continue;
    jumlah.set(r.barangId, (jumlah.get(r.barangId) ?? 0n) + m);
    const c = (r.catatan ?? "").trim();
    if (c && !catatan.has(r.barangId)) catatan.set(r.barangId, c);
  }
  const hasil: DrafPc = {};
  for (const [id, m] of jumlah) hasil[id] = { teks: tulisMilli(m), catatan: catatan.get(id) ?? "" };
  return hasil;
}
