// Counting on the PC (4.9 kirim_hitung_pc, decision 291): the draft kept on this device while the cashier types, the search over the
// item list, and the rows of the payload. The quantity rule is the phone page's (`bacaQty` of kontrak). The database decides every
// rule again; nothing here knows a stock or a cost (the read HitungPc gives none).
import { bacaQty, CATATAN_HITUNG_PC_MAKS, UMUR_HITUNG_PC_MAKS_MS } from "@pos/kontrak";
import { BATAS_BARIS_PC, type BarangHitungPc, type BarisKirimanPc, type KirimanPc, type SatuanHitungPc } from "./opname.ts";

/** The key of the base-unit box in `IsianPc.jumlah`; any other key is a selling unit's id. */
export const SATUAN_DASAR = "";

/**
 * What is typed for one item: the count per box as text (`jumlah`, keyed by `SATUAN_DASAR` or by selling unit id; [rev 3.22] an item with no
 * selling unit in its base unit has one box per active unit) and an optional short note, which is per item. [rev 3.56] `waktu` is when each box
 * was counted, with the keys of `jumlah`: a number is this device's clock (ms) when the box was last edited on the sheet, a text the count time
 * of the earlier row(s) the box was prefilled from, as read, while it was not touched. A box without one has no known time. Correcting one box
 * of an item does not move the time of its other boxes, and a note is not a count: it moves none. [rev 3.56] `ragu` (same keys) names the
 * prefilled boxes whose one time does not tell when all of their quantity was counted (`drafDariKiriman`); an edit of the box ends it.
 */
export interface IsianPc { jumlah: Record<string, string>; catatan: string; waktu?: Record<string, number | string>; ragu?: Record<string, true> }
export type DrafPc = Record<string, IsianPc>;

/**
 * An item the sheet could not fill exactly from the earlier count (`dasar`: the earlier quantity in base units, as text) and whether the user
 * chose "Tidak dihitung ulang" for it. Kept with the draft.
 */
export type PerluPc = Record<string, { dasar: string; lewati: boolean }>;

/** `waktu` and `ragu` of an `IsianPc`, each left out when no box has one. */
export const denganWaktu = (waktu: Record<string, number | string>, ragu: Record<string, true>): Pick<IsianPc, "waktu" | "ragu"> =>
  ({ ...(Object.keys(waktu).length > 0 ? { waktu } : {}), ...(Object.keys(ragu).length > 0 ? { ragu } : {}) });

const adaIsi = (x: IsianPc): boolean => Object.values(x.jumlah).some((t) => t.trim() !== "");

/**
 * [rev 3.56] The two clocks of the sheet (ms), replaced by tests: `dinding` is the wall clock, which can be corrected at any moment; `monoton` only
 * runs on, whatever is done to the wall clock. `acuan` holds, per draft key and box, both clocks at the box's last edit. It lives in memory: it
 * outlasts leaving the sheet, not a reload of the page (the monotonic clock then starts again).
 */
export const jamPc: { dinding: () => number; monoton: () => number; acuan: Map<string, Map<string, { diubah: number; monoton: number }>> } = {
  dinding: () => Date.now(), monoton: () => performance.now(), acuan: new Map(),
};
/** The two clocks further apart than this between an edit and the press, or the edit further than this after the press: the wall clock was corrected in between. */
const GESER_JAM_PC_MS = 120_000;
const kunciAcuan = (barangId: string, kotak: string): string => `${barangId}:${kotak}`;

/** One box is edited now: gives the wall clock for `IsianPc.waktu` and remembers the monotonic clock beside it. */
export function catatSuntingan(kunci: string, barangId: string, kotak: string): number {
  const diubah = jamPc.dinding();
  if (!jamPc.acuan.has(kunci)) jamPc.acuan.set(kunci, new Map());
  jamPc.acuan.get(kunci)!.set(kunciAcuan(barangId, kotak), { diubah, monoton: jamPc.monoton() });
  return diubah;
}

/** One draft per user, store, count and area: another user on the same PC never reads it. */
export const kunciDraf = (uid: string, toko: string, opname: string, area: string): string => `pos:hitungpc:${uid}:${toko}:${opname}:${area}`;

/**
 * The draft of a sheet, the id of the count it was started against (`awal`: the send whose rows filled the sheet, or null when the sheet
 * started empty) and the items that need typing again (`perlu`). A draft stored before `awal` existed has none: it reads as null, so a count
 * that exists by then is told to the user at the send rather than overwritten unseen. An older draft with one `teks` per item reads as the
 * base-unit box; one with a single time per item (`diubah` or `asal`) gives it to each of the item's boxes. `ada` is false when nothing is stored.
 */
export function bacaDrafLengkap(kunci: string): { draf: DrafPc; awal: string | null; perlu: PerluPc; ada: boolean } {
  const kosong = { draf: {}, awal: null, perlu: {}, ada: false };
  try {
    const x: unknown = JSON.parse(localStorage.getItem(kunci) ?? "null");
    const o = x && typeof x === "object" ? (x as { isian?: unknown; awal?: unknown; perlu?: unknown }) : null;
    const isian = o?.isian;
    if (!o || !isian || typeof isian !== "object") return kosong;
    const draf: DrafPc = {};
    for (const [id, v] of Object.entries(isian as Record<string, unknown>)) {
      const t = (v ?? {}) as { teks?: unknown; jumlah?: unknown; catatan?: unknown; waktu?: unknown; ragu?: unknown; diubah?: unknown; asal?: unknown };
      if (typeof t.catatan !== "string") continue;
      const jumlah: Record<string, string> = {};
      if (t.jumlah && typeof t.jumlah === "object") {
        for (const [k, q] of Object.entries(t.jumlah as Record<string, unknown>)) if (typeof q === "string" && q !== "") jumlah[k] = q;
      } else if (typeof t.teks === "string" && t.teks !== "") jumlah[SATUAN_DASAR] = t.teks;
      if (Object.keys(jumlah).length > 0 || t.catatan !== "") {
        const satu = typeof t.diubah === "number" ? t.diubah : t.asal;
        const per = t.waktu && typeof t.waktu === "object" ? (t.waktu as Record<string, unknown>) : null;
        const waktu: Record<string, number | string> = {};
        for (const k of Object.keys(jumlah)) { const w = per ? per[k] : satu; if (typeof w === "number" || typeof w === "string") waktu[k] = w; }
        const perRagu = t.ragu && typeof t.ragu === "object" ? (t.ragu as Record<string, unknown>) : {};
        const ragu: Record<string, true> = {};
        for (const k of Object.keys(jumlah)) if (perRagu[k] === true) ragu[k] = true;
        draf[id] = { jumlah, catatan: t.catatan, ...denganWaktu(waktu, ragu) };
      }
    }
    const perlu: PerluPc = {};
    if (o.perlu && typeof o.perlu === "object") {
      for (const [id, v] of Object.entries(o.perlu as Record<string, unknown>)) {
        const t = (v ?? {}) as { dasar?: unknown; lewati?: unknown };
        if (typeof t.dasar === "string") perlu[id] = { dasar: t.dasar, lewati: t.lewati === true };
      }
    }
    return { draf, awal: typeof o.awal === "string" ? o.awal : null, perlu, ada: Object.keys(draf).length > 0 || Object.keys(perlu).length > 0 };
  } catch { return kosong; }
}

export const bacaDraf = (kunci: string): DrafPc => bacaDrafLengkap(kunci).draf;

export function tulisDraf(kunci: string, d: DrafPc, awal: string | null = null, perlu: PerluPc = {}): void {
  try {
    if (Object.keys(d).length === 0 && Object.keys(perlu).length === 0) localStorage.removeItem(kunci);
    else localStorage.setItem(kunci, JSON.stringify({ versi: 1, isian: d, awal, perlu }));
  } catch { /* storage full or refused: the draft then lives in memory only */ }
}

export const hapusDraf = (kunci: string): void => {
  jamPc.acuan.delete(kunci);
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

export interface BarisPc { barang_id: string; satuan_jual_id?: string; qty: string; area: string; catatan?: string }

/**
 * [rev 3.56] The rows of the draft kept under `kunci` as they are sent at `kini` (this device's clock at the press of "Kirim"), each with when its
 * own box was counted: `umur_ms` for a box edited on the sheet (press minus last edit, one clock, so its error drops out; kept inside what the
 * database takes: a clock set back gives 0, a draft older than 7 days gives 7 days, which the database marks as uncertain), `diketik_pada` for a
 * prefilled box nobody touched, neither for a box of a draft stored before this revision or prefilled from a read without the time (the
 * database then uses the time of the call). `waktu_ragu`: the wall clock and the monotonic clock ran apart by more than 2 minutes since the
 * edit, so the wall clock was corrected in between and `umur_ms` is wrong by that; the database marks the row. An edit made before the page
 * was loaded again has no monotonic clock to compare with and is judged by the wall clock alone: [rev 3.56] an edit more than 2 minutes in the
 * future proves the correction by itself. [rev 3.56] An untouched prefilled box named in `ragu` goes with `waktu_ragu` too.
 */
export function barisDenganWaktu(baris: readonly BarisPc[], draf: DrafPc, kini: number, kunci: string): (BarisPc & { umur_ms?: number; waktu_ragu?: true; diketik_pada?: string })[] {
  const acuan = jamPc.acuan.get(kunci);
  const monoton = jamPc.monoton();
  return baris.map((r) => {
    const kotak = r.satuan_jual_id ?? SATUAN_DASAR;
    const isian = draf[r.barang_id];
    const w = isian?.waktu?.[kotak];
    if (typeof w !== "number") return { ...r, ...(w === undefined ? {} : { diketik_pada: w }), ...(isian?.ragu?.[kotak] ? { waktu_ragu: true as const } : {}) };
    const a = acuan?.get(kunciAcuan(r.barang_id, kotak));
    // the remembered clock is of this very edit, not of another one (the draft can be written by a second tab)
    const ragu = kini - w < -GESER_JAM_PC_MS || (a !== undefined && a.diubah === w && Math.abs((kini - w) - (monoton - a.monoton)) > GESER_JAM_PC_MS);
    return { ...r, umur_ms: Math.min(Math.max(Math.round(kini - w), 0), UMUR_HITUNG_PC_MAKS_MS), ...(ragu ? { waktu_ragu: true as const } : {}) };
  });
}

/** One box of an item's row on the sheet: `kunci` is `SATUAN_DASAR` or the selling unit's id; `isi` is the base units in one. */
export interface KotakPc { kunci: string; label: string; satuan: string; isi: string }

/**
 * How an item is counted ([rev 3.22], decision 292). With a selling unit named as its base unit (active or not, as the database looks for it): one
 * box in the base unit and no `satuan_jual_id` is sent. Without one: a box per ACTIVE selling unit (`satuan`); none active: nothing can be
 * typed (`kotak` is empty).
 */
export function kotakBarang(b: BarangHitungPc): { dasar: boolean; kotak: KotakPc[] } {
  if (b.satuan.some((s) => s.satuan === b.satuanDasar)) return { dasar: true, kotak: [{ kunci: SATUAN_DASAR, label: b.satuanDasar, satuan: b.satuanDasar, isi: "1" }] };
  return { dasar: false, kotak: b.satuan.filter((s) => s.aktif).map((s) => ({ kunci: s.id, label: `${s.satuan} (isi ${qtyDasarKeTeks(s.isi) ?? s.isi})`, satuan: s.satuan, isi: s.isi })) };
}

const isiAngka = (isi: string): number => { const n = Number(isi); return Number.isFinite(n) && n > 0 ? n : 1; };

/** The most base units one row may hold (`qty x isi`): 99,999,999,999.999 in thousandths, as the database's QTY_TIDAK_VALID. */
const MAKS_DASAR_MILI = 99_999_999_999_999n;

/**
 * What `bacaQty` says of one box of an item: the quantity is read in the box's unit, as the phone page does. Then, as the database's
 * QTY_TIDAK_VALID, `qty x isi` (exact, in thousandths: no float) must have at most 3 decimals and stay within `MAKS_DASAR_MILI`.
 */
export function bacaKotak(b: BarangHitungPc, k: KotakPc, teks: string): ReturnType<typeof bacaQty> {
  const q = bacaQty(teks, b.qtyPecahanBoleh, isiAngka(k.isi));
  if (q.jenis !== "ok") return q;
  const qm = milliDariDasar(q.qty);
  const im = milliDariDasar(k.isi);
  if (qm === null || im === null) return { jenis: "salah", kode: "QTY_TIDAK_VALID" };
  const dasar = qm * im;   // millionths of a base unit
  if (dasar % 1000n !== 0n || dasar / 1000n > MAKS_DASAR_MILI) return { jenis: "salah", kode: "QTY_TIDAK_VALID" };
  return q;
}

/** The distinct items in the rows (a unit-typed item can have several rows in one area). */
export const jumlahBarangPc = (baris: readonly BarisPc[]): number => new Set(baris.map((r) => r.barang_id)).size;

/**
 * The total of an item's boxes in base units, as the text the box shows ("32"), for an item counted in selling units; null when no box holds
 * a valid quantity, or a box is not valid.
 */
export function totalDasarPc(b: BarangHitungPc, isian: IsianPc | undefined): string | null {
  if (!isian) return null;
  let total = 0n;
  let ada = false;
  for (const k of kotakBarang(b).kotak) {
    const t = isian.jumlah[k.kunci] ?? "";
    const q = bacaKotak(b, k, t);
    if (q.jenis === "kosong") continue;
    if (q.jenis === "salah") return null;
    const qm = milliDariDasar(q.qty);
    const im = milliDariDasar(k.isi);
    if (qm === null || im === null) return null;
    total += (qm * im) / 1000n;   // exact: `bacaKotak` has refused a product with more than 3 decimals
    ada = true;
  }
  return ada ? tulisMilli(total) : null;
}

/** The ids of the items still to be settled: they had an earlier count that the sheet could not fill, and have no quantity typed and no "Tidak dihitung ulang". */
export function perluBelum(barang: readonly BarangHitungPc[], draf: DrafPc, perlu: PerluPc): string[] {
  const ada = new Set(barang.map((b) => b.id));
  return Object.entries(perlu).filter(([id, p]) => ada.has(id) && !p.lewati && !(draf[id] && adaIsi(draf[id]!))).map(([id]) => id);
}

/** The items ticked "Tidak dihitung ulang" that still have no quantity typed: left out of the send, their earlier count no longer used. */
export function tidakDihitung(barang: readonly BarangHitungPc[], draf: DrafPc, perlu: PerluPc): string[] {
  const ada = new Set(barang.map((b) => b.id));
  return Object.entries(perlu).filter(([id, p]) => ada.has(id) && p.lewati && !(draf[id] && adaIsi(draf[id]!))).map(([id]) => id);
}

/**
 * The rows of one area from the draft, in the item list's order. An item with no count typed is left out (with its note); an item counted in
 * selling units gives one row per filled box with its `satuan_jual_id`, the note on the first. `salah` are the items with a box that is not valid
 * yet; `terlaluBanyak` is set over the 1,500 rows one call takes; `hilang` are the draft's item ids that carry a count but are not in the item
 * list (an item switched off during the count): they cannot be sent.
 */
export function susunBarisPc(barang: readonly BarangHitungPc[], draf: DrafPc, area: string): { baris: BarisPc[]; salah: string[]; terlaluBanyak: boolean; hilang: string[] } {
  const baris: BarisPc[] = [];
  const salah: string[] = [];
  for (const b of barang) {
    const x = draf[b.id];
    if (!x) continue;
    const catatan = x.catatan.trim();
    const item: BarisPc[] = [];
    let rusak = false;
    for (const k of kotakBarang(b).kotak) {
      const q = bacaKotak(b, k, x.jumlah[k.kunci] ?? "");
      if (q.jenis === "kosong") continue;
      if (q.jenis === "salah") { rusak = true; continue; }
      item.push(k.kunci === SATUAN_DASAR ? { barang_id: b.id, qty: q.qty, area } : { barang_id: b.id, satuan_jual_id: k.kunci, qty: q.qty, area });
    }
    if (rusak) { salah.push(b.id); continue; }
    if (item.length === 0) continue;
    if (catatan) item[0]!.catatan = catatan;
    baris.push(...item);
  }
  const ada = new Set(barang.map((b) => b.id));
  const hilang = Object.entries(draf).filter(([id, x]) => !ada.has(id) && Object.values(x.jumlah).some((t) => bacaQty(t, true, 1).jenis !== "kosong")).map(([id]) => id);
  return { baris, salah, terlaluBanyak: baris.length > BATAS_BARIS_PC, hilang };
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
 * The sheet of an area from the rows of the send that counts for it (`kirimanBerlaku`), whoever typed them: rows of this area only; the note is
 * the first non-empty one; an item in several rows is added (exact, in thousandths).
 *   * An item with a base-unit selling unit (or one the list lacks): the sum of the rows' base quantity into the base-unit box.
 *   * An item without one: the rows' typed quantities (`qty`) per selling unit into that unit's box when the unit is still active. Rows whose
 *     unit is inactive, gone or unknown, or whose stored `isi` is not the unit's `isi` now (the unit was resized), cannot be entered as they
 *     were: their base quantity is put into the active unit with the smallest `isi` when it divides exactly (at most 3 decimals) and the box
 *     then passes that unit's quantity rule. Otherwise NO box of the item is filled and the item's whole earlier total (base units) is returned in
 *     `perlu` (the screen asks to type it again or to tick "Tidak dihitung ulang"), so no part of the count is lost unseen.
 * Nothing is written to the device from here. [rev 3.56] Each filled box keeps its count time (`waktu`): of several rows put into one box the
 * latest, which is the one the review compares the item at; none when one of them came without it. [rev 3.56] The box is `ragu` when it was filled
 * from rows counted at different times (one row goes back, so the review can no longer see what was sold between them) or from a row that carries
 * the mark "Waktu hitung tidak pasti", whichever of its rows that is.
 */
export function drafDariKiriman(baris: readonly BarisKirimanPc[], area: string, barang: readonly BarangHitungPc[] = []): { draf: DrafPc; perlu: PerluPc } {
  const peta = new Map(barang.map((b) => [b.id, b]));
  const urut: string[] = [];
  const perItem = new Map<string, BarisKirimanPc[]>();
  for (const r of baris) {
    if (r.area !== area) continue;
    if (!perItem.has(r.barangId)) { perItem.set(r.barangId, []); urut.push(r.barangId); }
    perItem.get(r.barangId)!.push(r);
  }
  const draf: DrafPc = {};
  const perlu: PerluPc = {};
  for (const id of urut) {
    const rows = perItem.get(id)!;
    const b = peta.get(id);
    const jumlah: Record<string, string> = {};
    const asal = new Map<string, BarisKirimanPc[]>();   // the rows that went into each box
    const catat = (kotak: string, r: BarisKirimanPc) => asal.set(kotak, [...(asal.get(kotak) ?? []), r]);
    let catatan = "";
    for (const r of rows) { const c = (r.catatan ?? "").trim(); if (c && !catatan) catatan = c; }
    const cara = b ? kotakBarang(b) : null;
    if (!b || !cara || cara.dasar) {
      let m = 0n;
      let ada = false;
      for (const r of rows) { const q = milliDariDasar(r.qtyDasar); if (q !== null) { m += q; ada = true; catat(SATUAN_DASAR, r); } }
      if (ada) jumlah[SATUAN_DASAR] = tulisMilli(m);
    } else {
      const aktif = new Map(cara.kotak.map((k) => [k.kunci, k]));
      const perSatuan = new Map<string, bigint>();
      let sisa = 0n;
      let jumlahSemua = 0n;
      const barisSisa: BarisKirimanPc[] = [];
      for (const r of rows) {
        const qd = milliDariDasar(r.qtyDasar);
        const qs = r.qty === null ? null : milliDariDasar(r.qty);
        const unit = r.satuanJualId === null ? undefined : aktif.get(r.satuanJualId);
        const isiLama = r.isi === null ? null : milliDariDasar(r.isi);
        const sama = unit !== undefined && isiLama !== null && isiLama === milliDariDasar(unit.isi);
        if (qd !== null) jumlahSemua += qd;
        if (unit && sama && qs !== null) { perSatuan.set(unit.kunci, (perSatuan.get(unit.kunci) ?? 0n) + qs); catat(unit.kunci, r); }
        else if (qd !== null) { sisa += qd; barisSisa.push(r); }
      }
      for (const [k, m] of perSatuan) jumlah[k] = tulisMilli(m);
      if (barisSisa.length > 0) {
        const kecil = [...cara.kotak].sort((x, y) => isiAngka(x.isi) - isiAngka(y.isi))[0];
        const im = kecil ? milliDariDasar(kecil.isi) : null;
        let ok = false;
        if (kecil && im !== null && im > 0 && (sisa * 1000n) % im === 0n) {
          const total = (perSatuan.get(kecil.kunci) ?? 0n) + (sisa * 1000n) / im;
          const teks = tulisMilli(total);
          if (bacaKotak(b, kecil, teks).jenis === "ok") { jumlah[kecil.kunci] = teks; for (const r of barisSisa) catat(kecil.kunci, r); ok = true; }
        }
        if (!ok) {
          for (const k of Object.keys(jumlah)) delete jumlah[k];
          perlu[id] = { dasar: tulisMilli(jumlahSemua), lewati: false };
        }
      }
    }
    const waktu: Record<string, string> = {};
    const ragu: Record<string, true> = {};
    for (const k of Object.keys(jumlah)) {
      const dari = asal.get(k) ?? [];
      const w = dari.map((r) => r.diketikPada);
      if (new Set(w).size > 1 || dari.some((r) => r.waktuDisesuaikan)) ragu[k] = true;
      if (w.length > 0 && w.every((x): x is string => x !== null)) waktu[k] = w.reduce((x, y) => (waktuMs(y) - waktuMs(x) || y.localeCompare(x)) > 0 ? y : x);
    }
    if (Object.keys(jumlah).length > 0 || catatan) draf[id] = { jumlah, catatan, ...denganWaktu(waktu, ragu) };
  }
  return { draf, perlu };
}
