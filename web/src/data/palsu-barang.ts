// The item-master import of the fake backend (spec 4.5 impor_barang), written to the order and the refusals of `_aksi_impor_barang`
// (db/migrations/0420_aksi_master.sql): the payload checks, every row error collected (IMPOR_ADA_GALAT, nothing saved), then the
// apply (new items, changed fields, units, price rows only where the price differs, Toqoo IDs). [Builder decision] The fake is not the
// authority; where it is looser than the database it says so here: it has no supplier link on an item (every named supplier is
// reported "belum cocok"), no audit rows, no store locks, and "SATUAN_DASAR_TERKUNCI" is judged by the item's stock figure (the fake
// has no stock movements per item). All names and figures are invented.
import { KODE_POLA, PERAN_AKSI, PESAN_KODE } from "@pos/kontrak";
import { desimalTeks, kodeTokoDariLabel, sel as selCell } from "./barang-impor.ts";
import type { Sel } from "./xlsx.ts";
import { type BarangPalsu, type Ctx, type M, Tolak } from "./palsu-dasar.ts";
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
}

const sel = (v: unknown) => selCell(v as Sel);
const dec = (v: unknown, skala: number, min: number, maks: number) => desimalTeks(v as Sel, skala, min, maks);
const TINGKAT: [string, TingkatHarga][] = [["d", "standar"], ["e", "tukang"], ["f", "langganan"]];
const ya = (t: string | null) => (t === null ? null : t.toLowerCase() === "ya" ? true : t.toLowerCase() === "tidak" ? false : undefined);
const teksAngka = (n: number) => String(n);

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

  /** The body of one action; null when the action is not impor_barang. */
  jalankan(aksi: string, c: Ctx, m: M, per: Peringatan): unknown {
    if (aksi !== "impor_barang") return null;
    if (!PERAN_AKSI.impor_barang.includes(c.peran)) throw new Tolak("PERAN_TIDAK_BOLEH", { peran: c.peran, aksi });
    return this.impor(m, per, c.waktu);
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
    const rBarang = lembar("barang", ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m"]).sort((x, y) => Number(x.baris) - Number(y.baris));
    const rHarga = lembar("satuan_harga", ["a", "b", "c", "d", "e", "f", "h"]).sort((x, y) => Number(x.baris) - Number(y.baris));
    const rToqoo = lembar("toqoo", ["kode_toqoo", "nama_toqoo"]);
    if (rHarga.some((r) => "g" in r)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "satuan_harga.g" });

    const pemilik = new Set(this.i.toko.filter((t) => this.i.peranDi(t.id) === "pemilik").map((t) => t.id));
    const galat: M[] = [];
    const g = (lembarNama: string, baris: number, kolom: string, kode: string, sebab?: string) =>
      galat.push({ lembar: lembarNama, baris, kolom, kode, pesan: (PESAN_KODE[kode] ?? kode) + (sebab ? ` (${sebab})` : "") });
    const marka = (a: string | null, b: string | null, l: string | null) =>
      (a ?? "").toUpperCase().startsWith("CONTOH") ? "A" : (b ?? "").toUpperCase().startsWith("CONTOH") ? "B" : (l ?? "").includes("CONTOH - hapus") ? "L" : null;

    // 1. sheet Barang
    interface PB { baris: number; kode: string; id: string | null; tokoId: string | null; nama: string | null; kategori: string | null; dasar: string | null; dasarAkhir: string | null;
      tebal: number | null; ukuran: string | null; volume: number | null; stok: number | null; supplier: string | null; pecahan: boolean | null; toqoo: string[]; lama: BarangPalsu | null }
    const brg = new Map<string, PB>();
    const toqooDilihat: string[] = [];
    for (const r of rBarang) {
      const baris = Number(r.baris);
      const [a, b, cc, d, e, f, , h, , j, k, l, mm] = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m"].map((x) => sel(r[x]));
      if ([a, b, cc, d, e, f, sel(r.g), h, sel(r.i), j, k, l, mm].every((x) => x === null)) continue;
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
      brg.set(kunci, {
        baris, kode: a, id: lama?.id ?? null, tokoId: tokoB, nama: b, kategori: d === null ? null
          : (this.i.barang.find((x) => x.kategori.toLowerCase() === d.toLowerCase())?.kategori ?? [...brg.values()].find((x) => x.kategori?.toLowerCase() === d.toLowerCase())?.kategori ?? d),
        dasar: f?.toLowerCase() ?? null, dasarAkhir: f?.toLowerCase() ?? lama?.satuanDasar ?? null, tebal, ukuran: h, volume, stok,
        supplier: k === null ? null : k.replace(/ {2,}/g, " "), pecahan: ya(mm) ?? null, toqoo: ids, lama,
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
      const isi = dec(r.c, 3, 0.001, 99999999999.999);
      if (typeof r.c === "string" && cc !== null && /^[1-9][0-9]{0,2}([.,][0-9]{3})+$/.test(cc)) g("Satuan & Harga", baris, "C", "BARIS_TIDAK_VALID", `Isi ${cc} bisa dibaca ribuan atau desimal; ketik sebagai angka`);
      else if (isi === null) g("Satuan & Harga", baris, "C", "BARIS_TIDAK_VALID", "Isi > 0, 3 desimal");
      else if (b.toLowerCase() === dasar && isi !== 1) g("Satuan & Harga", baris, "C", "SATUAN_DASAR_WAJIB_ISI_1");
      const harga = { standar: null, tukang: null, langganan: null } as Record<TingkatHarga, number | null>;
      for (const [x, tingkat] of TINGKAT) {
        if (sel(r[x]) !== null && dec(r[x], 0, 0, 9_000_000_000_000) === null) g("Satuan & Harga", baris, x.toUpperCase(), "HARGA_TIDAK_VALID", "rupiah bulat, tanpa titik atau koma");
        harga[tingkat] = dec(r[x], 0, 0, 9_000_000_000_000);
      }
      if (d === null) {
        const sj = barangId ? this.i.barang.find((x) => x.id === barangId)?.satuan.find((x) => x.satuan === b.toLowerCase()) : undefined;
        if (!sj || sj.harga.standar === undefined) g("Satuan & Harga", baris, "D", "HARGA_STANDAR_WAJIB");
      }
      adaSh.add(kunci);
      shp.push({ baris, kunci, satuan: b.toLowerCase(), isi, harga, barangId });
    }
    for (const [kunci, p] of brg) {
      if (!p.id && !adaSh.has(kunci)) g("Barang", p.baris, "A", "BARIS_TIDAK_VALID", "barang baru tanpa baris Satuan & Harga");
    }
    if (galat.length) {
      throw new Tolak("IMPOR_ADA_GALAT", {
        baris: galat.sort((x, y) => String(x.lembar).localeCompare(String(y.lembar)) || Number(x.baris) - Number(y.baris) || String(x.kolom).localeCompare(String(y.kolom))),
      });
    }

    // 4. apply: the items, then the units and prices
    let baru = 0, diubah = 0, satuanBaru = 0, hargaBaru = 0;
    const idDari = new Map<string, BarangPalsu>();
    for (const [kunci, p] of [...brg].sort((x, y) => x[1].baris - y[1].baris)) {
      let b = p.lama;
      if (!b) {
        b = {
          id: this.i.idBaru("b9"), tokoId: p.tokoId!, kode: p.kode, nama: p.nama!, kategori: p.kategori!, satuanDasar: p.dasar!, tebalMm: p.tebal === null ? null : teksAngka(p.tebal),
          ukuranLembar: p.ukuran, stokMilli: 0n, stokMinimum: p.stok === null ? null : teksAngka(p.stok), qtyPecahanBoleh: p.pecahan ?? p.dasar === "meter",
          namaToqoo: null, volumeM3: p.volume === null ? null : teksAngka(p.volume), aktif: true, satuan: [], diubah: waktu,
        };
        this.i.barang.push(b);
        baru += 1;
      } else {
        const sebelum = JSON.stringify(b, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
        b.nama = p.nama ?? b.nama;
        b.kategori = p.kategori ?? b.kategori;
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
        else if (ada.barangId !== b.id) ada.barangId = b.id;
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
    return {
      laporan: {
        barang_baru: baru, barang_diubah: diubah, satuan_baru: satuanBaru, harga_baru: hargaBaru, kode_toqoo_dipindah: [],
        supplier_belum_cocok: [...brg.values()].filter((p) => p.supplier !== null).map((p) => ({ baris: p.baris, kode: p.kode, nama: p.supplier })),
        peringatan: [],
      },
    };
  }
}
