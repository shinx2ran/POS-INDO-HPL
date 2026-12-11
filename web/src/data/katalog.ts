// The device copy of the catalogue and its search index (8.5.1, 8.5.2).
//  * Source: KatalogKasir (paged by 1,000), then KatalogKasirSejak with $sejak = newest diubahTerakhir
//    minus 5 minutes; a full page (1,000 rows) of changes means "reload".
//  * Kept in IndexedDB per project and store, not per user; a copy younger than 12 hours from the same
//    app version is refreshed, not reloaded. Copies of stores outside the user's memberships are deleted
//    at sign-in.
//  * Rows are keyed by satuanJualId; aktif false removes the unit; an item without an active unit leaves
//    the search. The index is rebuilt only when a searchable field changed, off the keystroke path
//    (idle callback, at most 10 s later); prices and stock are read from the copy when a row is drawn.
import { buatIndeks, type IndeksCari, type ItemCari } from "@pos/cari";
import type { Adapter } from "./adapter.ts";
import type { BarisKatalog } from "./jenis.ts";
import { type PasanganKembaran, pasanganKembaran } from "./kembaran.ts";

export const HALAMAN = 1000;
export const JEDA_TUMPANG_MS = 5 * 60_000;
export const UMUR_PENUH_MS = 12 * 3600_000;

export interface SalinanTersimpan {
  toko: string;
  baris: BarisKatalog[];
  versiApp: string;
  muatPenuhPada: number;
  segarPada: number;
}

export interface PenyimpanKatalog {
  baca(kunci: string): Promise<SalinanTersimpan | null>;
  tulis(kunci: string, s: SalinanTersimpan): Promise<void>;
  hapus(kunci: string): Promise<void>;
  daftar(): Promise<string[]>;
}

export class PenyimpanMemori implements PenyimpanKatalog {
  private readonly m = new Map<string, SalinanTersimpan>();
  async baca(k: string) {
    return this.m.get(k) ?? null;
  }
  async tulis(k: string, s: SalinanTersimpan) {
    this.m.set(k, structuredClone(s));
  }
  async hapus(k: string) {
    this.m.delete(k);
  }
  async daftar() {
    return [...this.m.keys()];
  }
}

/** IndexedDB store "salinan" of database "pos-katalog"; falls back to memory where IndexedDB is missing. */
export class PenyimpanIdb implements PenyimpanKatalog {
  private db: Promise<IDBDatabase> | null = null;
  private buka(): Promise<IDBDatabase> {
    this.db ??= new Promise((ok, gagal) => {
      const r = indexedDB.open("pos-katalog", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("salinan");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => gagal(r.error);
    });
    return this.db;
  }
  private async jalan<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
    const db = await this.buka();
    return new Promise((ok, gagal) => {
      const r = f(db.transaction("salinan", mode).objectStore("salinan"));
      r.onsuccess = () => ok(r.result as T);
      r.onerror = () => gagal(r.error);
    });
  }
  async baca(k: string) {
    return (await this.jalan<SalinanTersimpan | undefined>("readonly", (s) => s.get(k))) ?? null;
  }
  async tulis(k: string, s: SalinanTersimpan) {
    await this.jalan("readwrite", (st) => st.put(s, k));
  }
  async hapus(k: string) {
    await this.jalan("readwrite", (s) => s.delete(k));
  }
  async daftar() {
    return (await this.jalan<IDBValidKey[]>("readonly", (s) => s.getAllKeys())).map(String);
  }
}

export function penyimpanBawaan(): PenyimpanKatalog {
  return typeof indexedDB !== "undefined" ? new PenyimpanIdb() : new PenyimpanMemori();
}

/** One item of the search (rows grouped by barangId), with its active units. */
export interface ItemKatalog extends ItemCari {
  readonly id: string;
  readonly kode: string;
  readonly nama: string;
  readonly tokoId: string;
  readonly namaLain: string[];
  readonly teksTambahan: string;
  readonly aktif: boolean;
  readonly satuanDasar: string;
  readonly qtyPecahanBoleh: boolean;
  readonly kategori: string | null;
  /** [rev 3.28] the item's twin (the item of the other store that takes over selling once this item's stock is gone), or null */
  readonly kembaranId: string | null;
}

const CARI_BIDANG = ["nama", "kode", "kategori", "ukuranLembar", "tebalMm", "namaToqoo", "aktif"] as const;
/** A stored copy from before the twin link existed has no `kembaranId`: it reads as null. */
const lengkapi = (b: BarisKatalog): BarisKatalog => (b.kembaranId === undefined ? { ...b, kembaranId: null } : b);

interface Salinan {
  baris: Map<string, BarisKatalog>;
  muatPenuhPada: number;
  segarPada: number;
}

export interface OpsiKatalog {
  projek: string;
  versiApp: string;
  penyimpan?: PenyimpanKatalog;
  /** the device clock (only for the age of the copy) */
  jam?: () => number;
  /** how a rebuild is scheduled (tests run it at once) */
  jadwal?: (f: () => void) => void;
}

const jadwalBawaan = (f: () => void) => {
  const w = globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(f, { timeout: 10_000 });
  else setTimeout(f, 1000);
};

export class Katalog {
  private readonly salinan = new Map<string, Salinan>();
  private indeks: IndeksCari<ItemKatalog> = buatIndeks<ItemKatalog>([]);
  private item = new Map<string, ItemKatalog>();
  private satuanPerBarang = new Map<string, BarisKatalog[]>();
  private pasanganKini: PasanganKembaran<ItemKatalog>[] = [];
  private pendengar = new Set<() => void>();
  private versi = 0;
  private bangunTertunda = false;
  private readonly penyimpan: PenyimpanKatalog;
  private readonly jam: () => number;
  private readonly jadwal: (f: () => void) => void;

  private readonly adapter: Adapter;
  private readonly opsi: OpsiKatalog;

  constructor(adapter: Adapter, opsi: OpsiKatalog) {
    this.adapter = adapter;
    this.opsi = opsi;
    this.penyimpan = opsi.penyimpan ?? penyimpanBawaan();
    this.jam = opsi.jam ?? Date.now;
    this.jadwal = opsi.jadwal ?? jadwalBawaan;
  }

  private kunci(toko: string): string {
    return `${this.opsi.projek}:${toko}`;
  }

  /** Listen for a change of the copy (prices, stock) or of the index. */
  dengar(f: () => void): () => void {
    this.pendengar.add(f);
    return () => this.pendengar.delete(f);
  }
  /** Bumped on every change, for React's useSyncExternalStore. */
  get nomorVersi(): number {
    return this.versi;
  }
  private ubah(): void {
    this.versi += 1;
    for (const f of this.pendengar) f();
  }

  /** At sign-in: delete the copies of stores that are not in the user's memberships (8.5.1). */
  async bersihkan(tokoAnggota: readonly string[]): Promise<void> {
    const boleh = new Set(tokoAnggota.map((t) => this.kunci(t)));
    for (const k of await this.penyimpan.daftar()) if (k.startsWith(`${this.opsi.projek}:`) && !boleh.has(k)) await this.penyimpan.hapus(k);
    for (const t of [...this.salinan.keys()]) if (!tokoAnggota.includes(t)) this.salinan.delete(t);
  }

  /** Load the copy of a store: refresh a stored young copy of this app version, else a full load. */
  async pastikan(toko: string): Promise<void> {
    if (!this.salinan.has(toko)) {
      const s = await this.penyimpan.baca(this.kunci(toko));
      if (s && s.versiApp === this.opsi.versiApp && this.jam() - s.muatPenuhPada < UMUR_PENUH_MS) {
        this.salinan.set(toko, { baris: new Map(s.baris.map((b) => [b.satuanJualId, lengkapi(b)])), muatPenuhPada: s.muatPenuhPada, segarPada: s.segarPada });
        this.bangunSekarang();
        await this.segarkan(toko);
        return;
      }
      await this.muatPenuh(toko);
      return;
    }
    const s = this.salinan.get(toko)!;
    if (this.jam() - s.muatPenuhPada >= UMUR_PENUH_MS) await this.muatPenuh(toko);
    else await this.segarkan(toko);
  }

  /** KatalogKasir page by page (8.5.1); "Muat ulang katalog". */
  async muatPenuh(toko: string): Promise<void> {
    const baris = new Map<string, BarisKatalog>();
    for (let lewati = 0; ; lewati += HALAMAN) {
      const hal = await this.adapter.katalogKasir(toko, HALAMAN, lewati);
      for (const b of hal) baris.set(b.satuanJualId, lengkapi(b));
      if (hal.length < HALAMAN) break;
    }
    const kini = this.jam();
    this.salinan.set(toko, { baris, muatPenuhPada: kini, segarPada: kini });
    await this.simpan(toko);
    this.bangunSekarang();
  }

  /** KatalogKasirSejak with the 5-minute overlap (8.5.2). */
  async segarkan(toko: string): Promise<void> {
    const s = this.salinan.get(toko);
    if (!s) return this.muatPenuh(toko);
    let terbaru = "";
    for (const b of s.baris.values()) if (b.diubahTerakhir > terbaru) terbaru = b.diubahTerakhir;
    if (!terbaru) return this.muatPenuh(toko);
    const sejak = new Date(new Date(terbaru).getTime() - JEDA_TUMPANG_MS).toISOString();
    const hal = await this.adapter.katalogKasirSejak(toko, sejak, HALAMAN);
    if (hal.length >= HALAMAN) return this.muatPenuh(toko);
    let perluBangun = false;
    for (const b of hal) {
      const lama = s.baris.get(b.satuanJualId);
      const baru = lengkapi(b);
      if (!lama || CARI_BIDANG.some((k) => lama[k] !== baru[k]) || (lama.kembaranId ?? null) !== baru.kembaranId) perluBangun = true;
      s.baris.set(b.satuanJualId, baru);
    }
    s.segarPada = this.jam();
    await this.simpan(toko);
    if (perluBangun) this.jadwalkanBangun();
    else this.ubah();
  }

  private async simpan(toko: string): Promise<void> {
    const s = this.salinan.get(toko)!;
    await this.penyimpan.tulis(this.kunci(toko), {
      toko, baris: [...s.baris.values()], versiApp: this.opsi.versiApp, muatPenuhPada: s.muatPenuhPada, segarPada: s.segarPada,
    });
  }

  private jadwalkanBangun(): void {
    this.ubah(); // prices and stock show at once; the old index keeps answering until the swap
    if (this.bangunTertunda) return;
    this.bangunTertunda = true;
    this.jadwal(() => {
      this.bangunTertunda = false;
      this.bangunSekarang();
    });
  }

  /** Rebuild the index from every store's copy and swap it in one assignment. */
  bangunSekarang(): void {
    const perBarang = new Map<string, BarisKatalog[]>();
    const tokoDari = new Map<string, string>();
    for (const [toko, s] of this.salinan) {
      for (const b of s.baris.values()) {
        if (!perBarang.has(b.barangId)) perBarang.set(b.barangId, []);
        perBarang.get(b.barangId)!.push(b);
        tokoDari.set(b.barangId, toko);
      }
    }
    const item = new Map<string, ItemKatalog>();
    const satuan = new Map<string, BarisKatalog[]>();
    for (const [barangId, rows] of perBarang) {
      const aktif = rows.filter((r) => r.aktif).sort((a, b) => a.urutan - b.urutan);
      const r = (aktif[0] ?? rows[0])!;
      const tambahan = [r.kategori, r.ukuranLembar, r.tebalMm ? `${r.tebalMm} mm` : null].filter(Boolean).join(" ");
      item.set(barangId, {
        id: barangId, kode: r.kode, nama: r.nama, tokoId: tokoDari.get(barangId)!,
        namaLain: (r.namaToqoo ?? "").split("\n").map((x) => x.trim()).filter(Boolean),
        teksTambahan: tambahan, aktif: aktif.length > 0, satuanDasar: r.satuanDasar, qtyPecahanBoleh: r.qtyPecahanBoleh, kategori: r.kategori,
        kembaranId: r.kembaranId ?? null,
      });
      satuan.set(barangId, aktif);
    }
    this.indeks = buatIndeks([...item.values()]);
    this.item = item;
    this.satuanPerBarang = satuan;
    this.pasanganKini = pasanganKembaran([...item.values()]);
    this.ubah();
  }

  get indeksCari(): IndeksCari<ItemKatalog> {
    return this.indeks;
  }
  /** [rev 3.28] The twin pairs among the items of the copies held (a cashier of one store only holds one store's copy, so has none). Rebuilt with the index. */
  pasangan(): readonly PasanganKembaran<ItemKatalog>[] {
    return this.pasanganKini;
  }
  /** The active selling units of an item, default unit first (lowest urutan). Read fresh from the copy. */
  satuan(barangId: string): BarisKatalog[] {
    const item = this.item.get(barangId);
    if (!item) return [];
    const s = this.salinan.get(item.tokoId);
    const ids = (this.satuanPerBarang.get(barangId) ?? []).map((b) => b.satuanJualId);
    return ids.map((i) => s?.baris.get(i)).filter((b): b is BarisKatalog => !!b && b.aktif).sort((a, b) => a.urutan - b.urutan);
  }
  barisSatuan(satuanJualId: string): BarisKatalog | null {
    for (const s of this.salinan.values()) {
      const b = s.baris.get(satuanJualId);
      if (b) return b;
    }
    return null;
  }
  /** Every row of a store's copy, units active or not (the owner's item list); empty while the store has no copy. */
  semuaBaris(toko: string): BarisKatalog[] {
    return [...(this.salinan.get(toko)?.baris.values() ?? [])];
  }
  barang(barangId: string): ItemKatalog | null {
    return this.item.get(barangId) ?? null;
  }
  /** Device ms since the last successful ask for this store (8.5.2 badge), or null without a copy. */
  umur(toko: string): number | null {
    const s = this.salinan.get(toko);
    return s ? this.jam() - Math.max(s.segarPada, s.muatPenuhPada) : null;
  }
  adaSalinan(toko: string): boolean {
    return this.salinan.has(toko);
  }
}
