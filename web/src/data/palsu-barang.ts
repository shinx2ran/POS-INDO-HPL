// The item master of the fake backend (spec 4.5: simpan_barang, ubah_harga, impor_barang), written to the order and the refusals of `_aksi_impor_barang`
// (db/migrations/0420_aksi_master.sql): the payload checks, every row error collected (IMPOR_ADA_GALAT, nothing saved), then the
// apply (new items, changed fields, units, price rows only where the price differs, Toqoo IDs). [Builder decision] The fake is not the
// authority; where it is looser than the database it says so here: it has no supplier link on an item (every named supplier is
// reported "belum cocok"), no audit rows, no store locks, and "SATUAN_DASAR_TERKUNCI" is judged by the item's stock figure (the fake
// has no stock movements per item). All names and figures are invented.
import { KODE_POLA, PERAN_AKSI, PESAN_KODE } from "@pos/kontrak";
import { desimalTeks, kodeTokoDariLabel, sel as selCell } from "./barang-impor.ts";
import type { Sel } from "./xlsx.ts";
import { type BarangPalsu, type Ctx, type M, type SatuanPalsu, Tolak, UUID } from "./palsu-dasar.ts";
import type { TingkatHarga, Toko } from "./jenis.ts";

type Peringatan = (kode: string, rincian?: unknown) => void;

export interface IndukBarang {
  toko: readonly Toko[];
  barang: BarangPalsu[];
  idBaru: (awal: string) => string;
  /** the signed-in user's role in a store, undefined when not a member */
  peranDi: (toko: string) => string | undefined;
}

/** A Toqoo ID kept on an item (barang_toqoo). */
export interface ToqooPalsu {
  kunci: string;
  kode: string;
  barangId: string;
  /** the item's name in Toqoo (nama_toqoo); absent until an import gives one */
  nama?: string;
}

const sel = (v: unknown) => selCell(v as Sel);
const dec = (v: unknown, skala: number, min: number, maks: number) => desimalTeks(v as Sel, skala, min, maks);
/** [rev 3.56] Why a twin of column O is refused, in the words of _aksi_impor_barang. */
const SEBAB_KEMBARAN = {
  tidak_ditemukan: "kode tidak ditemukan", diri_sendiri: "barang itu sendiri", toko_sama: "kembaran harus barang toko lain",
  satuan: "satuan dasar atau Boleh dijual pecahan berbeda", berantai: "salah satu sudah berkembaran", sudah_dipakai: "sudah menjadi kembaran barang lain",
} as const;
const TINGKAT: [string, TingkatHarga][] = [["d", "standar"], ["e", "tukang"], ["f", "langganan"]];
const ya = (t: string | null) => (t === null ? null : t.toLowerCase() === "ya" ? true : t.toLowerCase() === "tidak" ? false : undefined);
const teksAngka = (n: number) => String(n);
const teksIsi = (n: number) => String(n).replace(".", ",");

export class BarangMasterPalsu {
  readonly toqoo: ToqooPalsu[] = [];
  private readonly i: IndukBarang;

  constructor(i: IndukBarang) {
    this.i = i;
  }

  /** the mutable arrays (the adapter's cadangkan() copies and restores them) */
  daftar(): unknown[][] {
    return [this.toqoo];
  }

  /** The body of one action; null when the action is not one of the item master's. */
  jalankan(aksi: string, c: Ctx, m: M, per: Peringatan): unknown {
    if (aksi !== "impor_barang" && aksi !== "simpan_barang" && aksi !== "ubah_harga") return null;
    if (!PERAN_AKSI[aksi].includes(c.peran)) throw new Tolak("PERAN_TIDAK_BOLEH", { peran: c.peran, aksi });
    if (aksi === "simpan_barang") return this.simpan(c, m);
    if (aksi === "ubah_harga") return this.ubahHarga(c, m);
    return this.impor(m, per, c.waktu);
  }

  /**
   * simpan_barang (0420_aksi_master.sql _aksi_simpan_barang): one item and the units named in the payload. Absent keys keep what is
   * stored; `merek` null or blank clears it; a unit not in the payload is left as it is. [Builder decision] No supplier link and no Toqoo
   * IDs are kept (the fake has neither); their keys are read and checked, then dropped.
   */
  private simpan(c: Ctx, m: M) {
    const salah = (kolom: string, sebab?: string) => new Tolak("MUATAN_TIDAK_VALID", sebab ? { kolom, sebab } : { kolom });
    const b = m.barang;
    if (typeof b !== "object" || b === null || Array.isArray(b)) throw salah("barang");
    const bm = b as M;
    const daftarSatuan = m.satuan ?? [];
    if (!Array.isArray(daftarSatuan) || daftarSatuan.some((e) => typeof e !== "object" || e === null || Array.isArray(e))) throw salah("satuan");
    const daftarToqoo = m.kode_toqoo ?? [];
    if (!Array.isArray(daftarToqoo) || daftarToqoo.some((e) => typeof e !== "string")) throw salah("kode_toqoo");
    /** _m_teks: a string, trimmed, 1..maks characters (or null/absent/blank when not required) */
    const teks = (o: M, k: string, wajib: boolean, label: string, maks: number): string | null => {
      const v = o[k];
      if (v === undefined || v === null) { if (wajib) throw salah(label); return null; }
      if (typeof v !== "string") throw salah(label);
      const t = v.replace(/^[ \t\r\n\u00a0]+|[ \t\r\n\u00a0]+$/g, "");
      if (t === "") { if (wajib) throw salah(label); return null; }
      if ([...t].length > maks) throw salah(label);
      return t;
    };
    const bool = (o: M, k: string, label: string, awal: boolean): boolean => {
      const v = o[k];
      if (v === undefined || v === null) return awal;
      if (typeof v !== "boolean") throw salah(label);
      return v;
    };
    const idAtauNull = (o: M, k: string, label: string): string | null => {
      const v = o[k];
      if (v === undefined || v === null) return null;
      if (typeof v !== "string" || !UUID.test(v)) throw salah(label);
      return v.toLowerCase();
    };

    const id = idAtauNull(bm, "id", "barang.id");
    let lama: BarangPalsu | null = null;
    if (id !== null) {
      lama = this.i.barang.find((x) => x.id === id) ?? null;
      if (!lama) throw new Tolak("BARANG_TIDAK_DITEMUKAN", { barang_id: id });
      if (lama.tokoId !== c.toko) throw new Tolak("BARANG_TOKO_LAIN", { barang_id: id });
      if ("kode" in bm && teks(bm, "kode", true, "barang.kode", 20) !== lama.kode) throw salah("barang.kode", "tidak_boleh_berubah");
    } else {
      const kode = teks(bm, "kode", true, "barang.kode", 20)!;
      if (!KODE_POLA.test(kode)) throw salah("barang.kode");
      if (this.i.barang.some((x) => x.kode.toLowerCase() === kode.toLowerCase())) throw new Tolak("KODE_SUDAH_DIPAKAI", { kode });
    }
    const baru: BarangPalsu = lama ? structuredClone(lama) : {
      id: this.i.idBaru("b9"), tokoId: c.toko, kode: teks(bm, "kode", true, "barang.kode", 20)!, nama: "", kategori: "", merek: null, satuanDasar: "",
      tebalMm: null, ukuranLembar: null, stokMilli: 0n, stokMinimum: null, qtyPecahanBoleh: false, namaToqoo: null, volumeM3: null, aktif: true, satuan: [], diubah: c.waktu,
    };
    if ("nama" in bm || !lama) baru.nama = teks(bm, "nama", true, "barang.nama", 100)!;
    if ("kategori" in bm || !lama) baru.kategori = teks(bm, "kategori", true, "barang.kategori", 40)!;
    if ("merek" in bm) baru.merek = teks(bm, "merek", false, "barang.merek", 40);
    if ("satuan_dasar" in bm || !lama) baru.satuanDasar = teks(bm, "satuan_dasar", true, "barang.satuan_dasar", 20)!.toLowerCase();
    if ("stok_minimum" in bm) {
      const v = bm.stok_minimum;
      if (typeof v === "number") throw salah("barang.stok_minimum");
      const t = teks(bm, "stok_minimum", false, "barang.stok_minimum", 20);
      if (t !== null && !/^[0-9]{1,11}$/.test(t)) throw salah("barang.stok_minimum");
      baru.stokMinimum = t;
    }
    if ("supplier_utama_id" in bm) idAtauNull(bm, "supplier_utama_id", "barang.supplier_utama_id");
    // [rev 3.28] the twin's code: a code of an item of the OTHER store sets the link, null or blank removes it, absent keeps it. [Builder decision]
    // The fake checks only that the code exists in the other store (no pemilik-of-both rule, no rules (a)-(d) of 2.3.7).
    if ("kembaran_kode" in bm) {
      const kode = teks(bm, "kembaran_kode", false, "barang.kembaran_kode", 20);
      if (kode === null) baru.kembaranId = null;
      else {
        const y = this.i.barang.find((x) => x.tokoId !== c.toko && x.kode.toLowerCase() === kode.toLowerCase());
        if (!y) throw new Tolak("KEMBARAN_TIDAK_VALID", { kolom: "barang.kembaran_kode", sebab: "tidak_ditemukan" });
        baru.kembaranId = y.id;
      }
    }
    baru.qtyPecahanBoleh = bool(bm, "qty_pecahan_boleh", "barang.qty_pecahan_boleh", lama ? lama.qtyPecahanBoleh : baru.satuanDasar === "meter");
    baru.aktif = bool(bm, "aktif", "barang.aktif", baru.aktif);
    if (lama && baru.satuanDasar !== lama.satuanDasar && lama.stokMilli !== 0n) throw new Tolak("SATUAN_DASAR_TERKUNCI", { barang_id: lama.id });

    // the units of the payload: all checked before anything is written
    const dilihat: string[] = [];
    const satuanMuatan = (daftarSatuan as M[]).map((u) => {
      const nama = teks(u, "satuan", true, "satuan.satuan", 20)!.toLowerCase();
      if (dilihat.includes(nama)) throw salah("satuan.satuan", "ganda");
      dilihat.push(nama);
      const isi = u.isi;
      if (typeof isi !== "string" || !/^[0-9]{1,11}(\.[0-9]{1,3})?$/.test(isi) || Number(isi) <= 0) throw salah("satuan.isi");
      if (nama === baru.satuanDasar && Number(isi) !== 1) throw new Tolak("SATUAN_DASAR_WAJIB_ISI_1", { satuan: nama });
      const urutan = u.urutan === undefined || u.urutan === null ? null : u.urutan;
      if (urutan !== null && (typeof urutan !== "number" || !Number.isInteger(urutan) || urutan < 1 || urutan > 1000)) throw salah("satuan.urutan");
      const aktif = bool(u, "aktif", "satuan.aktif", true);
      const sid = idAtauNull(u, "id", "satuan.id");
      if (sid !== null && !baru.satuan.some((x) => x.id === sid && x.satuan === nama)) throw new Tolak("SATUAN_TIDAK_VALID", { satuan_jual_id: sid });
      return { nama, isi, urutan, aktif, tentukanAktif: "aktif" in u && u.aktif !== null };
    });
    if (!lama && satuanMuatan.length === 0) throw salah("satuan");
    if (lama && baru.satuan.some((s) => s.satuan === baru.satuanDasar && Number(s.isi) !== 1 && !dilihat.includes(s.satuan))) {
      throw new Tolak("SATUAN_DASAR_WAJIB_ISI_1", { satuan: baru.satuanDasar });
    }

    // write
    let berubah = lama === null;
    for (const u of satuanMuatan) {
      const ada = baru.satuan.find((x) => x.satuan === u.nama);
      if (ada) {
        const urutan = u.urutan ?? ada.urutan;
        const aktif = u.tentukanAktif ? u.aktif : ada.aktif;
        if (Number(ada.isi) !== Number(u.isi) || ada.urutan !== urutan || ada.aktif !== aktif) berubah = true;
        ada.isi = u.isi;
        ada.urutan = urutan;
        ada.aktif = aktif;
      } else {
        baru.satuan.push({ id: this.i.idBaru("59"), satuan: u.nama, isi: u.isi, urutan: u.urutan ?? Math.max(0, ...baru.satuan.map((x) => x.urutan)) + 1, harga: {}, aktif: u.aktif });
        berubah = true;
      }
    }
    const kini = lama ? JSON.stringify({ ...lama, satuan: undefined, diubah: undefined }, (_k, v) => (typeof v === "bigint" ? v.toString() : v)) : "";
    const sesudah = JSON.stringify({ ...baru, satuan: undefined, diubah: undefined }, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    if (kini !== sesudah) berubah = true;
    if (berubah) baru.diubah = c.waktu;
    if (lama) this.i.barang.splice(this.i.barang.indexOf(lama), 1, baru);
    else this.i.barang.push(baru);
    return {
      barang: {
        id: baru.id, toko_id: baru.tokoId, kode: baru.kode, nama: baru.nama, kategori: baru.kategori, merek: baru.merek ?? null, satuan_dasar: baru.satuanDasar,
        stok_minimum: baru.stokMinimum, qty_pecahan_boleh: baru.qtyPecahanBoleh, aktif: baru.aktif,
      },
      satuan: [...baru.satuan].sort((x, y) => x.urutan - y.urutan || x.satuan.localeCompare(y.satuan)).map((s) => ({
        id: s.id, barang_id: baru.id, satuan: s.satuan, isi: s.isi, urutan: s.urutan, aktif: s.aktif,
      })),
      kode_toqoo_dipindah: [],
    };
  }

  /**
   * ubah_harga (_aksi_ubah_harga): a price row is added only where the price differs from the current one; null withdraws a tier; the
   * Standar of a unit touched must exist after the call (HARGA_STANDAR_WAJIB), so one unit's Standar cannot be withdrawn.
   */
  private ubahHarga(c: Ctx, m: M) {
    const salah = (kolom: string, sebab?: string) => new Tolak("MUATAN_TIDAK_VALID", sebab ? { kolom, sebab } : { kolom });
    const daftar = m.harga;
    if (!Array.isArray(daftar) || daftar.length === 0 || daftar.some((e) => typeof e !== "object" || e === null || Array.isArray(e))) throw salah("harga");
    const dilihat = new Set<string>();
    const tersentuh: { b: BarangPalsu; sj: SatuanPalsu }[] = [];
    const hasil: M[] = [];
    // a refusal part-way leaves no trace: the adapter puts the arrays back (cadangkan)
    for (const h of daftar as M[]) {
      const sid = h.satuan_jual_id;
      if (typeof sid !== "string" || !UUID.test(sid)) throw salah("harga.satuan_jual_id");
      const tingkat = h.tingkat;
      if (tingkat !== "standar" && tingkat !== "tukang" && tingkat !== "langganan") throw salah("harga.tingkat");
      if (!("harga" in h)) throw salah("harga.harga");
      const nilai = h.harga;
      if (nilai !== null && (typeof nilai !== "number" || !Number.isInteger(nilai) || nilai < 0 || nilai > 9_000_000_000_000)) throw salah("harga.harga");
      const b = this.i.barang.find((x) => x.satuan.some((s) => s.id === sid.toLowerCase()));
      const sj = b?.satuan.find((s) => s.id === sid.toLowerCase());
      if (!b || !sj || b.tokoId !== c.toko) throw new Tolak("SATUAN_TIDAK_VALID", { satuan_jual_id: sid });
      if (tingkat === "standar" && nilai === null) throw new Tolak("HARGA_STANDAR_WAJIB", { satuan_jual_id: sid });
      if (dilihat.has(`${sid}/${tingkat}`)) throw salah("harga", "ganda");
      dilihat.add(`${sid}/${tingkat}`);
      if (!tersentuh.some((x) => x.sj === sj)) tersentuh.push({ b, sj });
      const sekarang = sj.harga[tingkat];
      if (sekarang === undefined && nilai === null) continue; // withdrawing a tier that has no price
      if (sekarang === nilai) continue;
      // the price history (what a paper nota is priced from): the old price holds until now
      sj.riwayatHarga ??= [{ sejak: Number.NEGATIVE_INFINITY, harga: { ...sj.harga } }];
      if (nilai === null) delete sj.harga[tingkat]; else sj.harga[tingkat] = nilai;
      sj.riwayatHarga.push({ sejak: Date.parse(c.waktu), harga: { ...sj.harga } });
      b.diubah = c.waktu;
      hasil.push({ id: this.i.idBaru("48"), satuan_jual_id: sj.id, tingkat, harga: nilai });
    }
    for (const { sj } of tersentuh) if (sj.harga.standar === undefined) throw new Tolak("HARGA_STANDAR_WAJIB", { satuan_jual_id: sj.id });
    return { harga: hasil };
  }

  private toqooDari(barangId: string): ToqooPalsu[] {
    return this.toqoo.filter((x) => x.barangId === barangId).sort((x, y) => x.kunci.localeCompare(y.kunci));
  }
  /** [rev 3.56] kodeToqoo as the catalogue view gives it (VKatalog): every stored Toqoo ID of the item, one per line, by key; null without one. */
  kodeToqoo(barangId: string): string | null {
    return this.toqooDari(barangId).map((x) => x.kode).join("\n") || null;
  }
  /** namaToqoo as the catalogue view gives it: every name of the item, one per line, in the order of the IDs; null without one. */
  private susunNamaToqoo(b: BarangPalsu): void {
    b.namaToqoo = this.toqooDari(b.id).flatMap((x) => x.nama || []).join("\n") || null;
  }

  private impor(m: M, per: Peringatan, waktu: string) {
    const batch = typeof m.batch_impor === "string" ? m.batch_impor : "";
    if (batch.length < 1 || [...batch].length > 100) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "batch_impor" });
    const lembar = (nama: string, kolom: readonly string[]): M[] => {
      const v = m[nama] ?? [];
      const salah = !Array.isArray(v) || v.some((e) => typeof e !== "object" || e === null || Array.isArray(e)
        || typeof (e as M).baris !== "number" || !Number.isInteger((e as M).baris) || (e as M).baris as number < 1 || (e as M).baris as number > 1_000_000
        || kolom.some((k) => typeof (e as M)[k] === "object" && (e as M)[k] !== null));
      if (salah) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: nama });
      return v as M[];
    };
    const rBarang = lembar("barang", ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n", "o"]).sort((x, y) => Number(x.baris) - Number(y.baris));
    const rHarga = lembar("satuan_harga", ["a", "b", "c", "d", "e", "f", "h"]).sort((x, y) => Number(x.baris) - Number(y.baris));
    const rToqoo = lembar("toqoo", ["kode_toqoo", "nama_toqoo"]);
    if (rHarga.some((r) => "g" in r)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "satuan_harga.g" });
    if (rHarga.some((r) => "ubah_isi" in r && typeof r.ubah_isi !== "boolean")) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "satuan_harga.ubah_isi" });

    const pemilik = new Set(this.i.toko.filter((t) => this.i.peranDi(t.id) === "pemilik").map((t) => t.id));
    const galat: M[] = [];
    const g = (lembarNama: string, baris: number, kolom: string, kode: string, sebab?: string) =>
      galat.push({ lembar: lembarNama, baris, kolom, kode, pesan: (PESAN_KODE[kode] ?? kode) + (sebab ? ` (${sebab})` : "") });
    const marka = (a: string | null, b: string | null, l: string | null) =>
      (a ?? "").toUpperCase().startsWith("CONTOH") ? "A" : (b ?? "").toUpperCase().startsWith("CONTOH") ? "B" : (l ?? "").includes("CONTOH - hapus") ? "L" : null;

    // 1. sheet Barang
    interface PB { baris: number; kode: string; id: string | null; tokoId: string | null; nama: string | null; kategori: string | null; merek: string | null; dasar: string | null; dasarAkhir: string | null;
      tebal: number | null; ukuran: string | null; volume: number | null; stok: number | null; supplier: string | null; pecahan: boolean | null; kembaran: string | null; toqoo: string[]; lama: BarangPalsu | null }
    const brg = new Map<string, PB>();
    const toqooDilihat: string[] = [];
    for (const r of rBarang) {
      const baris = Number(r.baris);
      const [a, b, cc, d, e, f, , h, , j, k, l, mm, nn, oo] = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n", "o"].map((x) => sel(r[x]));
      if ([a, b, cc, d, e, f, sel(r.g), h, sel(r.i), j, k, l, mm, nn, oo].every((x) => x === null)) continue;
      const ct = marka(a, b, l);
      if (ct) { g("Barang", baris, ct, "BARIS_CONTOH"); continue; }
      if (a === null || !KODE_POLA.test(a)) { g("Barang", baris, "A", "BARIS_TIDAK_VALID", "Kode barang"); continue; }
      const kunci = a.toLowerCase();
      if (brg.has(kunci)) { g("Barang", baris, "A", "KODE_SUDAH_DIPAKAI", "dua kali di berkas"); continue; }
      const lama = this.i.barang.find((x) => x.kode.toLowerCase() === kunci) ?? null;
      let tokoB: string | null = lama?.tokoId ?? null;
      if (e !== null) {
        const kode = kodeTokoDariLabel(e);
        if (kode === null) { g("Barang", baris, "E", "BARIS_TIDAK_VALID", "Toko pemilik"); }
        else {
          const t = this.i.toko.find((x) => x.kode === kode);
          if (!t) { g("Barang", baris, "E", "TOKO_TIDAK_DIKENAL", e); tokoB = null; }
          else if (lama && lama.tokoId !== t.id) { g("Barang", baris, "E", "TOKO_TIDAK_BOLEH_BERUBAH"); tokoB = null; }
          else tokoB = t.id;
        }
      } else if (!lama) g("Barang", baris, "E", "BARIS_TIDAK_VALID", "Toko pemilik wajib");
      if (tokoB !== null && !pemilik.has(tokoB)) g("Barang", baris, "E", "PERAN_TIDAK_BOLEH");
      if ((b === null && !lama) || (b?.length ?? 0) > 100) g("Barang", baris, "B", "BARIS_TIDAK_VALID", "Nama barang");
      if ((d === null && !lama) || (d?.length ?? 0) > 40) g("Barang", baris, "D", "BARIS_TIDAK_VALID", "Kategori");
      if ((f === null && !lama) || (f?.length ?? 0) > 20) g("Barang", baris, "F", "BARIS_TIDAK_VALID", "Satuan dasar");
      else if (lama && f !== null && f.toLowerCase() !== lama.satuanDasar && lama.stokMilli !== 0n) g("Barang", baris, "F", "SATUAN_DASAR_TERKUNCI");
      const tebal = dec(r.g, 2, 0, 200);
      if (sel(r.g) !== null && tebal === null) g("Barang", baris, "G", "BARIS_TIDAK_VALID", "Tebal 0-200, 2 desimal");
      if ((h?.length ?? 0) > 40) g("Barang", baris, "H", "BARIS_TIDAK_VALID", "Ukuran lembar");
      const volume = dec(r.i, 5, 0, 9.99999);
      if (sel(r.i) !== null && (volume === null || volume === 0)) g("Barang", baris, "I", "BARIS_TIDAK_VALID", "Volume > 0 dan < 10, 5 desimal");
      const stok = dec(r.j, 0, 0, 99999999999);
      if (j !== null && stok === null) g("Barang", baris, "J", "BARIS_TIDAK_VALID", "Stok minimum bilangan bulat, tanpa titik atau koma");
      if ((k?.replace(/ {2,}/g, " ").length ?? 0) > 100) g("Barang", baris, "K", "BARIS_TIDAK_VALID", "Supplier utama");
      if (mm !== null && ya(mm) === undefined) g("Barang", baris, "M", "BARIS_TIDAK_VALID", "Ya atau Tidak");
      if ((nn !== null && [...nn].length > 40)) g("Barang", baris, "N", "BARIS_TIDAK_VALID", "Merek");
      if (oo !== null && !KODE_POLA.test(oo)) g("Barang", baris, "O", "BARIS_TIDAK_VALID", "Kode kembaran");
      const ids: string[] = [];
      for (const x of (cc ?? "").split(",").map((t) => t.trim()).filter((t) => t !== "")) {
        if (x.length > 100) g("Barang", baris, "C", "BARIS_TIDAK_VALID", "ID Toqoo terlalu panjang");
        else if (toqooDilihat.includes(x.toLowerCase())) g("Barang", baris, "C", "KODE_TOQOO_GANDA", x);
        else {
          toqooDilihat.push(x.toLowerCase());
          const t = this.toqoo.find((y) => y.kunci === x.toLowerCase());
          const pemBarang = t ? this.i.barang.find((y) => y.id === t.barangId) : undefined;
          if (pemBarang && pemBarang.tokoId !== tokoB && !pemilik.has(pemBarang.tokoId)) g("Barang", baris, "C", "BARANG_TOKO_LAIN", x);
          else ids.push(x);
        }
      }
      // [rev 3.19] Merek keeps the spelling already stored for it among the items of the row's own store (never the other store's)
      const merekEja = nn === null ? null
        : (this.i.barang.find((x) => x.tokoId === tokoB && x.merek?.toLowerCase() === nn.toLowerCase())?.merek
          ?? [...brg.values()].find((x) => x.tokoId === tokoB && x.merek?.toLowerCase() === nn.toLowerCase())?.merek ?? nn);
      brg.set(kunci, {
        baris, kode: a, id: lama?.id ?? null, tokoId: tokoB, nama: b, merek: merekEja, kategori: d === null ? null
          : (this.i.barang.find((x) => x.kategori.toLowerCase() === d.toLowerCase())?.kategori ?? [...brg.values()].find((x) => x.kategori?.toLowerCase() === d.toLowerCase())?.kategori ?? d),
        dasar: f?.toLowerCase() ?? null, dasarAkhir: f?.toLowerCase() ?? lama?.satuanDasar ?? null, tebal, ukuran: h, volume, stok,
        supplier: k === null ? null : k.replace(/ {2,}/g, " "), pecahan: ya(mm) ?? null, kembaran: oo, toqoo: ids, lama,
      });
    }

    // 2. sheet Satuan & Harga
    interface PS { baris: number; kunci: string; satuan: string; isi: number | null; harga: Record<TingkatHarga, number | null>; barangId: string | null }
    const shp: PS[] = [];
    const dilihat = new Set<string>();
    const adaSh = new Set<string>();
    for (const r of rHarga) {
      const baris = Number(r.baris);
      const [a, b, cc, d, e, f, h] = ["a", "b", "c", "d", "e", "f", "h"].map((x) => sel(r[x]));
      if ([a, b, cc, d, e, f, h].every((x) => x === null)) continue;
      if ((a ?? "").toUpperCase().startsWith("CONTOH") || (h ?? "").includes("CONTOH - hapus")) { g("Satuan & Harga", baris, (a ?? "").toUpperCase().startsWith("CONTOH") ? "A" : "H", "BARIS_CONTOH"); continue; }
      if (a === null) { g("Satuan & Harga", baris, "A", "BARIS_TIDAK_VALID", "Kode barang"); continue; }
      const kunci = a.toLowerCase();
      let dasar: string | null;
      let barangId: string | null = null;
      const p = brg.get(kunci);
      if (p) { dasar = p.dasarAkhir; barangId = p.id; }
      else {
        const lama = this.i.barang.find((x) => x.kode.toLowerCase() === kunci);
        if (!lama) { g("Satuan & Harga", baris, "A", "BARANG_TIDAK_DITEMUKAN", a); continue; }
        if (!pemilik.has(lama.tokoId)) { g("Satuan & Harga", baris, "A", "PERAN_TIDAK_BOLEH"); continue; }
        dasar = lama.satuanDasar;
        barangId = lama.id;
      }
      if (b === null || b.length > 20) { g("Satuan & Harga", baris, "B", "BARIS_TIDAK_VALID", "Satuan jual"); continue; }
      if (dilihat.has(`${kunci}/${b.toLowerCase()}`)) { g("Satuan & Harga", baris, "B", "KODE_SUDAH_DIPAKAI", "dua kali di berkas"); continue; }
      dilihat.add(`${kunci}/${b.toLowerCase()}`);
      const tersimpan = barangId ? this.i.barang.find((x) => x.id === barangId)?.satuan.find((x) => x.satuan === b.toLowerCase()) : undefined;
      const isi = dec(r.c, 3, 0.001, 99999999999.999);
      if (typeof r.c === "string" && cc !== null && /^[1-9][0-9]{0,2}([.,][0-9]{3})+$/.test(cc)) g("Satuan & Harga", baris, "C", "BARIS_TIDAK_VALID", `Isi ${cc} bisa dibaca ribuan atau desimal; ketik sebagai angka`);
      else if (isi === null) g("Satuan & Harga", baris, "C", "BARIS_TIDAK_VALID", "Isi > 0, 3 desimal");
      else if (b.toLowerCase() === dasar && isi !== 1) g("Satuan & Harga", baris, "C", "SATUAN_DASAR_WAJIB_ISI_1");
      else if (tersimpan && Number(tersimpan.isi) !== isi && r.ubah_isi !== true) { // [rev 3.56]
        g("Satuan & Harga", baris, "C", "ISI_SATUAN_BERUBAH", `tersimpan ${teksIsi(Number(tersimpan.isi))}, di berkas ${teksIsi(isi)}`);
      }
      const harga = { standar: null, tukang: null, langganan: null } as Record<TingkatHarga, number | null>;
      for (const [x, tingkat] of TINGKAT) {
        harga[tingkat] = dec(r[x], 0, 1, 9_000_000_000_000);
        if (sel(r[x]) !== null && harga[tingkat] === null) { // [rev 3.56] 0 is no price
          g("Satuan & Harga", baris, x.toUpperCase(), "HARGA_TIDAK_VALID", dec(r[x], 0, 0, 0) === 0 ? "harga 0; kosongkan sel bila tidak ada harga" : "rupiah bulat, tanpa titik atau koma");
        }
      }
      if (d === null) {
        if (!tersimpan || tersimpan.harga.standar === undefined) g("Satuan & Harga", baris, "D", "HARGA_STANDAR_WAJIB");
      }
      adaSh.add(kunci);
      shp.push({ baris, kunci, satuan: b.toLowerCase(), isi, harga, barangId });
    }
    for (const [kunci, p] of brg) {
      if (!p.id && !adaSh.has(kunci)) g("Barang", p.baris, "A", "BARIS_TIDAK_VALID", "barang baru tanpa baris Satuan & Harga");
      // [rev 3.56] k7M-2, k7M-5: a new base unit has Isi 1, and every stored unit has a row in the call
      const lama = p.tokoId !== null && pemilik.has(p.tokoId) ? p.lama : null;
      const kurang = (lama?.satuan ?? []).filter((x) => !shp.some((z) => z.kunci === kunci && z.satuan === x.satuan));
      if (kurang.some((x) => x.satuan === p.dasarAkhir && Number(x.isi) !== 1)) g("Barang", p.baris, "F", "SATUAN_DASAR_WAJIB_ISI_1");
      else if (kurang.length && p.dasarAkhir !== lama!.satuanDasar) g("Barang", p.baris, "F", "BARIS_TIDAK_VALID", "Satuan dasar berubah: semua satuan tersimpan harus ada di lembar Satuan & Harga");
    }
    if (galat.length) {
      throw new Tolak("IMPOR_ADA_GALAT", {
        baris: galat.sort((x, y) => String(x.lembar).localeCompare(String(y.lembar)) || Number(x.baris) - Number(y.baris) || String(x.kolom).localeCompare(String(y.kolom))),
      });
    }

    // 4. apply: the items, then the units and prices
    let baru = 0, diubah = 0, satuanBaru = 0, satuanDiubah = 0, hargaBaru = 0;
    const idDari = new Map<string, BarangPalsu>();
    const dipindah: M[] = [];
    for (const [kunci, p] of [...brg].sort((x, y) => x[1].baris - y[1].baris)) {
      let b = p.lama;
      if (!b) {
        b = {
          id: this.i.idBaru("b9"), tokoId: p.tokoId!, kode: p.kode, nama: p.nama!, kategori: p.kategori!, merek: p.merek, satuanDasar: p.dasar!, tebalMm: p.tebal === null ? null : teksAngka(p.tebal),
          ukuranLembar: p.ukuran, stokMilli: 0n, stokMinimum: p.stok === null ? null : teksAngka(p.stok), qtyPecahanBoleh: p.pecahan ?? p.dasar === "meter",
          namaToqoo: null, volumeM3: p.volume === null ? null : teksAngka(p.volume), aktif: true, satuan: [], diubah: waktu,
        };
        this.i.barang.push(b);
        baru += 1;
      } else {
        const sebelum = JSON.stringify(b, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
        b.nama = p.nama ?? b.nama;
        b.kategori = p.kategori ?? b.kategori;
        if (p.merek !== null) b.merek = p.merek; // an import never clears a brand
        if (p.tebal !== null) b.tebalMm = teksAngka(p.tebal);
        b.ukuranLembar = p.ukuran ?? b.ukuranLembar;
        if (p.volume !== null) b.volumeM3 = teksAngka(p.volume);
        if (p.stok !== null) b.stokMinimum = teksAngka(p.stok);
        b.qtyPecahanBoleh = p.pecahan ?? b.qtyPecahanBoleh;
        b.satuanDasar = p.dasar ?? b.satuanDasar;
        if (JSON.stringify(b, (_k, v) => (typeof v === "bigint" ? v.toString() : v)) !== sebelum) { b.diubah = waktu; diubah += 1; }
      }
      if (p.pecahan === null && b.satuanDasar === "meter" && !b.qtyPecahanBoleh) per("PECAHAN_KOSONG_TETAP", { baris: p.baris, kode: p.kode });
      idDari.set(kunci, b);
      for (const kode of p.toqoo) {
        const ada = this.toqoo.find((x) => x.kunci === kode.toLowerCase());
        if (!ada) this.toqoo.push({ kunci: kode.toLowerCase(), kode, barangId: b.id });
        else if (ada.barangId !== b.id) { // [rev 3.56] the row moves with its name, as _pasang_toqoo moves it, and both items change
          const dari = this.i.barang.find((x) => x.id === ada.barangId)!;
          ada.barangId = b.id;
          ada.kode = kode;
          if (ada.nama) for (const x of [dari, b]) this.susunNamaToqoo(x);
          dari.diubah = waktu;
          b.diubah = waktu;
          dipindah.push({ baris: p.baris, kode_toqoo: kode, dari_barang: dari.kode, dari_barang_id: dari.id, ke_barang_id: b.id });
        }
      }
    }
    for (const s of [...shp].sort((x, y) => x.baris - y.baris)) {
      const b = idDari.get(s.kunci) ?? this.i.barang.find((x) => x.id === s.barangId)!;
      let sj = b.satuan.find((x) => x.satuan === s.satuan);
      if (!sj) {
        sj = { id: this.i.idBaru("59"), satuan: s.satuan, isi: teksAngka(s.isi!), urutan: Math.max(0, ...b.satuan.map((x) => x.urutan)) + 1, harga: {}, aktif: true };
        b.satuan.push(sj);
        b.diubah = waktu;
        satuanBaru += 1;
      } else if (Number(sj.isi) !== s.isi) {
        sj.isi = teksAngka(s.isi!);
        b.diubah = waktu;
        satuanDiubah += 1;
      }
      for (const tingkat of ["standar", "tukang", "langganan"] as const) {
        const v = s.harga[tingkat];
        if (v === null || sj.harga[tingkat] === v) continue;
        // the price history (what a paper nota is priced from): the old price holds until now
        sj.riwayatHarga ??= [{ sejak: Number.NEGATIVE_INFINITY, harga: { ...sj.harga } }];
        sj.harga[tingkat] = v;
        sj.riwayatHarga.push({ sejak: Date.parse(waktu), harga: { ...sj.harga } });
        b.diubah = waktu;
        hargaBaru += 1;
      }
    }
    // [rev 3.28] the twins of column O, once every item of the file is written (a twin may be a new item of the file). [Builder decision]
    // Mirrors _cari_kembaran's refusals (not found, itself, same store, unit/fraction differ, chained, already used); no pemilik-of-both rule.
    // A refusal collects a row error and the whole call is refused (IMPOR_ADA_GALAT); the adapter puts the arrays back (cadangkan).
    for (const p of [...brg.values()].filter((x) => x.kembaran !== null).sort((x, y) => x.baris - y.baris)) {
      const b = idDari.get(p.kode.toLowerCase())!;
      const y = this.i.barang.find((x) => x.kode.toLowerCase() === p.kembaran!.toLowerCase());
      const sebab = !y ? "tidak_ditemukan" : y.id === b.id ? "diri_sendiri" : y.tokoId === b.tokoId ? "toko_sama"
        : y.satuanDasar !== b.satuanDasar || y.qtyPecahanBoleh !== b.qtyPecahanBoleh ? "satuan"
          : (y.kembaranId ?? null) !== null || this.i.barang.some((x) => x.kembaranId === b.id) ? "berantai"
            : this.i.barang.some((x) => x.kembaranId === y.id && x.id !== b.id) ? "sudah_dipakai" : null;
      if (sebab !== null) { g("Barang", p.baris, "O", "KEMBARAN_TIDAK_VALID", SEBAB_KEMBARAN[sebab]); continue; }
      if ((b.kembaranId ?? null) === y!.id) continue;
      b.kembaranId = y!.id;
      b.diubah = waktu;
    }
    if (galat.length) {
      throw new Tolak("IMPOR_ADA_GALAT", {
        baris: galat.sort((x, y) => String(x.lembar).localeCompare(String(y.lembar)) || Number(x.baris) - Number(y.baris) || String(x.kolom).localeCompare(String(y.kolom))),
      });
    }
    // [rev 3.56] the stored units of the file's items that the file does not have: noted, never changed
    const peringatan: M[] = [];
    for (const [kunci, p] of [...brg].sort((x, y) => x[1].baris - y[1].baris)) {
      for (const s of [...idDari.get(kunci)!.satuan].sort((x, y) => x.urutan - y.urutan)) {
        if (shp.some((x) => x.kunci === kunci && x.satuan === s.satuan)) continue;
        peringatan.push({ lembar: "Satuan & Harga", baris: p.baris, pesan: `Satuan "${s.satuan}" barang ${p.kode} tidak ada di berkas; tidak diubah` });
      }
    }
    // 5. Toqoo names: never a row error; an ID on no item, or on another store's, is warned and skipped
    const catat = (baris: unknown, pesan: string) => peringatan.push({ lembar: "Toqoo", baris, pesan });
    for (const r of rToqoo) {
      const a = sel(r.kode_toqoo);
      if (a === null) continue;
      const t = this.toqoo.find((x) => x.kunci === a.toLowerCase());
      if (!t) { catat(r.baris, `ID Toqoo ${a} tidak ada pada barang mana pun; diabaikan`); continue; }
      const b = this.i.barang.find((x) => x.id === t.barangId)!;
      if (!pemilik.has(b.tokoId)) { catat(r.baris, `ID Toqoo ${a} ada pada barang toko lain; diabaikan`); continue; }
      let n = sel(r.nama_toqoo);
      if (n === null) continue;
      if ([...n].length > 100) {
        n = [...n].slice(0, 100).join("");
        catat(r.baris, `Nama Toqoo ${a} lebih dari 100 karakter; dipotong`);
      }
      if (t.nama === n) continue;
      t.nama = n;
      this.susunNamaToqoo(b);
      b.diubah = waktu;
    }
    return {
      laporan: {
        barang_baru: baru, barang_diubah: diubah, satuan_baru: satuanBaru, satuan_diubah: satuanDiubah, harga_baru: hargaBaru, kode_toqoo_dipindah: dipindah,
        supplier_belum_cocok: [...brg.values()].filter((p) => p.supplier !== null).map((p) => ({ baris: p.baris, kode: p.kode, nama: p.supplier })),
        peringatan,
      },
    };
  }
}
