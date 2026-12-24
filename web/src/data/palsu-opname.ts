// The fake backend's stock-count part (4.9, 7.6): the in-memory twin of 0460_aksi_opname.sql and of the signed-in
// function buatTautanHitung, so the owner's Stok opname screens can be driven and tested, and so a link made on
// that screen opens on the phone page /hitung (palsu-hitung.ts asks this module first for a code it does not know).
// It follows the routines' checks and their order where a screen meets them (one open count per store, the
// status path dibuka -> ditutup <-> dibuka -> disetujui | dibatalkan, a link's liveness, the effective rows,
// "every area counted or declared empty", the full count's uncounted items, replay by the request key). It is NOT
// the authority; the database is. Simplifications: no costs (every value is null), and the review flags that need
// more than the stock figures are set by a test (`tandaTinjau`).
// [rev 3.13] (decision 280) The system quantity "at the time of the count" is, as the database's _stok_pada, the sum
// of the fake's movement list (MutasiStokPalsu, written by every action that changes a stock figure, and here by the
// approval with the result it belongs to) up to the item's count time; the review shows it and the approval compares
// with it and posts the difference (review of decision 280: it compared with the stock at the approval, so a sale
// between the count and the approval made the next count's history not add up). The stock history of the review
// (riwayatStokOpname) follows VRiwayatStokOpname's rules on the same list, split at the item's count time.
// All data here is invented.
import type { DataBukaTautanHitung, DataKirimHitung, DataSetujuiOpname, Jawaban } from "@pos/kontrak";
import { CATATAN_HITUNG_PC_MAKS, PESAN_KODE, UMUR_HITUNG_PC_MAKS_MS, Waktu } from "@pos/kontrak";
import type { BarangTautanHitung, HasilBukaTautan, HasilKirimTautan, MasukanKirimTautan } from "./hitung.ts";
import { rahasiaBaru } from "./hitung.ts";
import type { Toko } from "./jenis.ts";
import type { BarisRiwayatStok, BarisTinjau, DataHitungPc, HasilBuatTautan, MasukanBuatTautan, OpnameRingkas, StatusAreaBaris, TautanOpnameBaris } from "./opname.ts";
import { amplopHitung, salahBarisHitung, type TautanDinamis } from "./palsu-hitung.ts";
import { type BarangPalsu, type Ctx, type M, milli, type MutasiStokPalsu, tambahHari, teksQty, Tolak } from "./palsu-dasar.ts";

type Peringatan = (kode: string, rincian?: unknown) => void;
type Status = OpnameRingkas["status"];

interface Kejadian { jenis: "ditutup" | "dibuka_lagi" | "disetujui" | "dibatalkan"; waktu: string }

interface OpnameRow {
  id: string;
  tokoId: string;
  jenis: "stok" | "awal";
  lengkap: boolean;
  area: string[];
  judul: string;
  catatan: string | null;
  tanggal: string;
  dimulaiPada: string;
  dimulaiOleh: string;
  kejadian: Kejadian[];
  alasan: string | null;
  /** hasil_opname: written by the approval, one per item */
  hasil: HasilRow[];
}

interface HasilRow { id: string; barangId: string; qtyHitung: bigint; waktuAcuan: string }

/** `isi` is the unit's size when the row was written (the database keeps it on the row: a unit may be resized later) */
interface BarisHitungRow { catatan?: string | null; barang_id: string; satuan_jual_id: string; qty: string; area: string; diketik_pada: string; qtyDasar: bigint; disesuaikan: boolean; isi?: string }

interface TautanRow {
  id: string;
  /** the secret code: kept by the fake only to find the link (the real database keeps its HMAC) */
  kode: string;
  tokoId: string;
  opnameId: string;
  nama: string;
  area: string[];
  hitungUlang: boolean;
  ikatPonsel: boolean;
  dibuat: string;
  kedaluwarsa: string;
  dibuka: string | null;
  perangkat: string | null;
  perangkatKirim: string | null;
  dipakai: string | null;
  ditarik: string | null;
  baris: BarisHitungRow[];
  /** [rev 3.21] a PC call (kirim_hitung_pc): the caller's uid; null for a phone link */
  penghitungUid?: string | null;
  kirim: { kunci: string; sidik: string; jawaban: Jawaban<DataKirimHitung> } | null;
}

/** What a test may set on an item of a review (flags the fake cannot produce, since it has no stock history). */
export type TandaTinjau = Partial<Pick<BarisTinjau, "terjualDiAntara" | "dicatatSetelahHitung" | "nilaiPerkiraan">>;

const tiga = (m: bigint): string => {
  const neg = m < 0n;
  const x = neg ? -m : m;
  return `${neg ? "-" : ""}${x / 1000n}.${(x % 1000n).toString().padStart(3, "0")}`;
};

export interface OpsiOpnamePalsu {
  toko: Toko[];
  barang: BarangPalsu[];
  sekarang: () => Date;
  idBaru: (awal: string) => string;
  /** any stock movement of the store (the opening count's rule, 4.9 step 4) */
  adaMutasiStok: (toko: string) => boolean;
  /** the adapter's stock movements (read for the history, appended by the approval) */
  mutasiStok: MutasiStokPalsu[];
}

export class OpnamePalsu implements TautanDinamis {
  private readonly o: OpsiOpnamePalsu;
  private readonly opname: OpnameRow[] = [];
  private readonly tautan: TautanRow[] = [];
  /** buat_tautan_hitung by request key: a resend of a key that made a link answers "kode hilang" (7.6) */
  private readonly buatKunci = new Map<string, string>();
  /** the links made (tests read it): the owner-side answer with its code */
  readonly dibuat: { tautanId: string; url: string; kunci: string }[] = [];
  /** tests: warnings the next approvals carry (the fake cannot see a reversal after a count) */
  peringatanSetujui: { kode: string; rincian: unknown }[] = [];
  /** tests: flags on the review rows by item id */
  readonly tandaTinjau = new Map<string, TandaTinjau>();

  constructor(o: OpsiOpnamePalsu) {
    this.o = o;
  }

  /** the mutable arrays (the adapter's cadangkan() copies and restores them) */
  daftar(): unknown[][] {
    return [this.opname, this.tautan];
  }

  private sekarang(): number {
    return this.o.sekarang().getTime();
  }
  private waktu(): string {
    return this.o.sekarang().toISOString();
  }

  // ------------------------------------------------------------------ the status and the effective rows

  private status(o: OpnameRow): Status {
    if (o.kejadian.some((k) => k.jenis === "disetujui")) return "disetujui";
    if (o.kejadian.some((k) => k.jenis === "dibatalkan")) return "dibatalkan";
    const tutup = o.kejadian.filter((k) => k.jenis === "ditutup").length;
    const buka = o.kejadian.filter((k) => k.jenis === "dibuka_lagi").length;
    return tutup > buka ? "ditutup" : "dibuka";
  }
  private selesai(o: OpnameRow): boolean {
    const s = this.status(o);
    return s === "disetujui" || s === "dibatalkan";
  }
  private cariOpname(toko: string, idO: unknown): OpnameRow {
    const x = this.opname.find((r) => r.tokoId === toko && r.id === String(idO).toLowerCase());
    if (!x) throw new Tolak("OPNAME_TIDAK_DITEMUKAN");
    return x;
  }
  private tautanDari(o: OpnameRow): TautanRow[] {
    return this.tautan.filter((t) => t.opnameId === o.id);
  }

  /**
   * `_baris_hitung_berlaku`: per area, the rows of one unwithdrawn, used link that sent a row for that area: PC calls and
   * recount links first (4.9 [rev 3.22], decision 292), then the most recently used (then the later made).
   */
  private efektif(o: OpnameRow): { t: TautanRow; r: BarisHitungRow }[] {
    const hasil: { t: TautanRow; r: BarisHitungRow }[] = [];
    for (const a of o.area) {
      const calon = this.tautanDari(o).filter((t) => t.dipakai && !t.ditarik && t.baris.some((r) => r.area === a))
        .sort((x, y) => Number(y.hitungUlang || (y.penghitungUid ?? null) !== null) - Number(x.hitungUlang || (x.penghitungUid ?? null) !== null) || (y.dipakai ?? "").localeCompare(x.dipakai ?? "") || this.tautan.indexOf(y) - this.tautan.indexOf(x));
      const t = calon[0];
      if (t) for (const r of t.baris) if (r.area === a) hasil.push({ t, r });
    }
    return hasil;
  }
  private stokBarang(b: BarangPalsu): bigint {
    return b.stokMilli;
  }
  /** `_stok_pada(item, waktu)`: Σ of the item's recorded movements with waktu <= `waktu`. */
  private stokPada(b: BarangPalsu, waktu: string): bigint {
    const w = Date.parse(waktu);
    return this.o.mutasiStok.filter((m) => m.tokoId === b.tokoId && m.barangId === b.id && Date.parse(m.waktu) <= w).reduce((n, m) => n + m.qtyMilli, 0n);
  }

  // ------------------------------------------------------------------ reads (class pemilik; the adapter checks the role)

  daftarOpname(toko: string): OpnameRingkas[] {
    return this.opname.filter((o) => o.tokoId === toko).sort((a, b) => b.dimulaiPada.localeCompare(a.dimulaiPada) || b.id.localeCompare(a.id)).map((o) => {
      const akhir = o.kejadian.find((k) => k.jenis === "disetujui" || k.jenis === "dibatalkan");
      return {
        stokOpnameId: o.id, jenis: o.jenis, lengkap: o.lengkap, area: [...o.area], judul: o.judul, catatan: o.catatan, tanggal: o.tanggal,
        dimulaiPada: o.dimulaiPada, dimulaiOleh: o.dimulaiOleh, status: this.status(o), selesaiPada: akhir?.waktu ?? null,
        jumlahTautan: this.tautanDari(o).length, jumlahBaris: this.tautanDari(o).reduce((n, t) => n + t.baris.length, 0),
      };
    });
  }

  tautanOpname(toko: string, idO: string): TautanOpnameBaris[] {
    const o = this.opname.find((r) => r.tokoId === toko && r.id === idO);
    if (!o) return [];
    return this.tautanDari(o).sort((a, b) => b.dibuat.localeCompare(a.dibuat)).slice(0, 200).map((t) => ({
      tautanHitungId: t.id, namaPenghitung: t.nama, area: [...t.area], hitungUlang: t.hitungUlang, ikatPonsel: t.ikatPonsel, dibuatPada: t.dibuat,
      dibukaPada: t.dibuka, dipakaiPada: t.dipakai, ditarikPada: t.ditarik, kedaluwarsaPada: t.kedaluwarsa, jumlahBaris: t.baris.length,
      berlaku: this.hidup(o, t) && !t.dipakai, dikirimDariPonselLain: t.perangkatKirim !== null && t.perangkatKirim !== t.perangkat,
      diketikDiPc: (t.penghitungUid ?? null) !== null,
    }));
  }

  /** HitungPc (any member): the newest count not ended, the items (no stock, no cost) and every used link of the counts not ended (PC calls and phone links, withdrawn too), newest first. */
  hitungPc(toko: string): DataHitungPc {
    const o = this.opname.filter((r) => r.tokoId === toko && !this.selesai(r)).sort((a, b) => b.dimulaiPada.localeCompare(a.dimulaiPada) || b.id.localeCompare(a.id))[0];
    const aktif = (id: string) => { const x = this.opname.find((r) => r.id === id); return !!x && !this.selesai(x); };
    return {
      opname: o ? [{ stokOpnameId: o.id, jenis: o.jenis, lengkap: o.lengkap, area: [...o.area], judul: o.judul, catatan: null, tanggal: o.tanggal, dimulaiPada: "",
        dimulaiOleh: "", status: this.status(o), selesaiPada: null, jumlahTautan: 0, jumlahBaris: 0 }] : [],
      barang: this.o.barang.filter((b) => b.tokoId === toko && b.aktif).sort((a, b) => a.kategori.localeCompare(b.kategori) || a.kode.localeCompare(b.kode)).map((b) => ({
        id: b.id, kode: b.kode, nama: b.nama, kategori: b.kategori, merek: b.merek ?? null, satuanDasar: b.satuanDasar, qtyPecahanBoleh: b.qtyPecahanBoleh,
        namaToqoo: b.namaToqoo ? [b.namaToqoo] : [],
        satuan: [...b.satuan].sort((x, y) => x.urutan - y.urutan || x.satuan.localeCompare(y.satuan)).map((x) => ({ id: x.id, satuan: x.satuan, isi: x.isi, aktif: x.aktif })),
      })),
      kiriman: this.tautan.filter((t) => t.tokoId === toko && t.dipakai !== null && aktif(t.opnameId))
        .sort((a, b) => (b.dipakai ?? "").localeCompare(a.dipakai ?? "") || this.tautan.indexOf(b) - this.tautan.indexOf(a)).map((t) => ({
          id: t.id, stokOpnameId: t.opnameId, area: [...t.area], namaPenghitung: t.nama, hitungUlang: t.hitungUlang, diketikDiPc: (t.penghitungUid ?? null) !== null,
          dipakaiPada: t.dipakai, ditarikPada: t.ditarik,
          baris: t.baris.map((r, i) => {
            const x = this.o.barang.find((c) => c.id === r.barang_id)?.satuan.find((c) => c.id === r.satuan_jual_id);
            return { noBaris: i + 1, barangId: r.barang_id, satuanJualId: x ? x.id : null, satuan: x?.satuan ?? null, isi: r.isi ?? x?.isi ?? null, qty: r.qty, area: r.area, qtyDasar: tiga(r.qtyDasar), catatan: r.catatan ?? null, diketikPada: r.diketik_pada, waktuDisesuaikan: r.disesuaikan === true };
          }),
        })),
    };
  }

  tinjauOpname(toko: string, idO: string): BarisTinjau[] {
    const o = this.opname.find((r) => r.tokoId === toko && r.id === idO);
    if (!o) return [];
    const eff = this.efektif(o);
    const terisi = new Set(eff.map((e) => e.r.area));
    const statusArea: StatusAreaBaris[] = o.area.map((a) => ({ area: a, status: terisi.has(a) ? "dihitung" : "belum" }));
    const ditarik = this.tautanDari(o).filter((t) => t.ditarik);
    const ulangTanpa = new Set<string>();
    for (const t of this.tautanDari(o)) {
      if (t.hitungUlang && t.dipakai && !t.ditarik) for (const a of t.area) if (!t.baris.some((r) => r.area === a)) ulangTanpa.add(a);
    }
    const idBarang = new Set<string>([...eff.map((e) => e.r.barang_id), ...ditarik.flatMap((t) => t.baris.map((r) => r.barang_id))]);
    if (o.lengkap && o.jenis === "stok") for (const b of this.o.barang) if (b.tokoId === toko && this.stokBarang(b) !== 0n) idBarang.add(b.id);
    const hasil: BarisTinjau[] = [];
    for (const idB of idBarang) {
      const b = this.o.barang.find((x) => x.id === idB && x.tokoId === toko);
      if (!b) continue;
      const baris = eff.filter((e) => e.r.barang_id === idB);
      const tarik = ditarik.flatMap((t) => t.baris).filter((r) => r.barang_id === idB);
      const stok = this.stokBarang(b);
      if (!baris.length && !tarik.length && stok === 0n) continue;
      const hitung = baris.length ? baris.reduce((n, e) => n + e.r.qtyDasar, 0n) : null;
      const acuan = baris.length ? baris.map((e) => e.r.diketik_pada).sort().at(-1)! : null;
      const sistem = o.jenis === "stok" && hitung !== null && acuan !== null ? this.stokPada(b, acuan) : null;
      const tanda = this.tandaTinjau.get(idB) ?? {};
      hasil.push({
        barangId: idB, kode: b.kode, nama: b.nama, qtyHitung: hitung === null ? null : tiga(hitung),
        waktuAcuan: acuan,
        qtySistemSaatItu: sistem === null ? null : tiga(sistem), selisih: sistem === null || hitung === null ? null : tiga(hitung - sistem),
        stokSekarang: tiga(stok), nilaiPerkiraan: tanda.nilaiPerkiraan ?? null,
        area: baris.length ? o.area.filter((a) => baris.some((e) => e.r.area === a)).join(", ") : null,
        penghitung: baris.length ? [...new Set(baris.map((e) => e.t.nama))].sort().join(", ") : null,
        waktuDisesuaikan: baris.some((e) => e.r.disesuaikan), tidakDihitung: hitung === null,
        terjualDiAntara: tanda.terjualDiAntara ?? null, tidakDihitungUlang: ulangTanpa.size ? [...ulangTanpa].sort().join(", ") : null,
        dariTautanDitarik: tarik.length ? tiga(tarik.reduce((n, r) => n + r.qtyDasar, 0n)) : null,
        dikirimDariPonselLain: baris.some((e) => e.t.perangkatKirim !== null && e.t.perangkatKirim !== e.t.perangkat),
        dicatatSetelahHitung: tanda.dicatatSetelahHitung ?? false, statusArea,
      });
    }
    return hasil.sort((a, b) => a.kode.localeCompare(b.kode));
  }

  /**
   * VRiwayatStokOpname (decision 280): per item of the review, the base (the item's result in the latest earlier
   * approved 'stok' count of the store, else its opening load, else 0), the movements since it by kind split at the
   * item's count time (the latest typed time of its effective rows; else its result's waktuAcuan in this count; else
   * the approval's instant; else none: "now"), the stock at the count, the stock now and whether they add up.
   * This count's own result is always after the split. Ascending barangId, as the connector orders it.
   */
  riwayatStokOpname(toko: string, idO: string): BarisRiwayatStok[] {
    const o = this.opname.find((r) => r.tokoId === toko && r.id === idO);
    if (!o) return [];
    const ids = new Set<string>([...this.tautanDari(o).flatMap((t) => t.baris.map((r) => r.barang_id)), ...o.hasil.map((h) => h.barangId)]);
    if (o.lengkap && o.jenis === "stok") for (const b of this.o.barang) if (b.tokoId === toko && this.stokBarang(b) !== 0n) ids.add(b.id);
    const sebelum = this.opname
      .filter((x) => x.tokoId === toko && x.jenis === "stok" && x.id !== o.id && x.dimulaiPada < o.dimulaiPada && this.status(x) === "disetujui")
      .sort((a, b) => b.dimulaiPada.localeCompare(a.dimulaiPada) || b.id.localeCompare(a.id));
    const eff = this.efektif(o);
    const disetujui = o.kejadian.find((k) => k.jenis === "disetujui")?.waktu ?? null;
    const hasil: BarisRiwayatStok[] = [];
    for (const idB of [...ids].sort()) {
      const b = this.o.barang.find((x) => x.id === idB && x.tokoId === toko);
      if (!b) continue;
      const dasar = sebelum.map((x) => ({ x, h: x.hasil.find((h) => h.barangId === idB) })).find((d) => d.h !== undefined);
      const sendiri = o.hasil.find((h) => h.barangId === idB) ?? null;
      const acuan = sendiri?.waktuAcuan ?? eff.filter((e) => e.r.barang_id === idB).map((e) => e.r.diketik_pada).sort().at(-1) ?? disetujui;   // the posted time wins once approved
      const sesudahHitung = (m: MutasiStokPalsu) => (sendiri !== null && m.hasilOpnameId === sendiri.id) || (acuan !== null && Date.parse(m.waktu) > Date.parse(acuan));
      const milik = this.o.mutasiStok.filter((m) => m.tokoId === toko && m.barangId === idB);
      const awal = milik.filter((m) => m.jenis === "saldo_awal");
      const sejak = dasar
        ? milik.filter((m) => Date.parse(m.waktu) > Date.parse(dasar.h!.waktuAcuan) && m.hasilOpnameId !== dasar.h!.id)
        : milik.filter((m) => m.jenis !== "saldo_awal");
      const kelompok = (daftar: MutasiStokPalsu[]) => {
        const jumlah = (jenis: readonly string[]) => daftar.filter((m) => jenis.includes(m.jenis)).reduce((n, m) => n + m.qtyMilli, 0n);
        return {
          pembelian: jumlah(["pembelian"]), pembalikanPembelian: jumlah(["balik_pembelian"]), penjualan: jumlah(["penjualan"]),
          kembaliNota: jumlah(["koreksi", "pembatalan"]), penyesuaian: jumlah(["penyesuaian"]), opname: jumlah(["opname"]),
          lain: jumlah(["saldo_awal"]),
        };
      };
      const g = kelompok(sejak.filter((m) => !sesudahHitung(m)));
      const gs = kelompok(sejak.filter(sesudahHitung));
      const dasarQty = dasar ? dasar.h!.qtyHitung : awal.reduce((n, m) => n + m.qtyMilli, 0n);
      const saat = milik.filter((m) => !sesudahHitung(m)).reduce((n, m) => n + m.qtyMilli, 0n);
      const stok = this.stokBarang(b);
      const total = (x: Record<string, bigint>, awalan: bigint) => Object.values(x).reduce((n, q) => n + q, awalan);
      hasil.push({
        barangId: idB, kode: b.kode, nama: b.nama, satuanDasar: b.satuanDasar,
        dasarJenis: dasar ? "opname" : awal.length ? "saldo_awal" : "kosong", dasarStokOpnameId: dasar?.x.id ?? null, dasarJudul: dasar?.x.judul ?? null,
        dasarWaktu: dasar ? dasar.h!.waktuAcuan : awal.length ? awal.map((m) => m.waktu).sort().at(-1)! : null, dasarQty: tiga(dasarQty),
        waktuHitung: acuan,
        pembelian: tiga(g.pembelian), pembalikanPembelian: tiga(g.pembalikanPembelian), penjualan: tiga(g.penjualan), kembaliNota: tiga(g.kembaliNota),
        penyesuaian: tiga(g.penyesuaian), opname: tiga(g.opname), lain: tiga(g.lain), stokSaatDihitung: tiga(saat),
        pembelianSesudah: tiga(gs.pembelian), pembalikanPembelianSesudah: tiga(gs.pembalikanPembelian), penjualanSesudah: tiga(gs.penjualan),
        kembaliNotaSesudah: tiga(gs.kembaliNota), penyesuaianSesudah: tiga(gs.penyesuaian), opnameSesudah: tiga(gs.opname), lainSesudah: tiga(gs.lain),
        stokSistem: tiga(stok),
        cocok: total(g, dasarQty) === saat && total(gs, saat) === stok,
      });
    }
    return hasil;
  }

  // ------------------------------------------------------------------ the owner's actions (P, jalur D)

  /** The six actions of 4.9 the owner screen sends through the envelope; null when the action is not one of them. */
  jalankan(aksi: string, c: Ctx, m: M, per: Peringatan): unknown | null {
    switch (aksi) {
      case "mulai_opname": return this.mulai(c, m);
      case "kirim_hitung_pc": return this.kirimPc(c, m);
      case "tarik_tautan_hitung": return this.tarik(c, m);
      case "tutup_hitung_opname": return this.tutup(c, m);
      case "setujui_opname": return this.setujui(c, m, per);
      case "batalkan_opname": return this.batalkan(c, m);
      default: return null;
    }
  }

  private pemilik(c: Ctx, aksi: string): void {
    if (c.peran !== "pemilik") throw new Tolak("PERAN_TIDAK_BOLEH", { aksi, peran: c.peran, toko_id: c.toko });
  }

  private mulai(c: Ctx, m: M) {
    this.pemilik(c, "mulai_opname");
    const jenis = m.jenis === "awal" ? "awal" : m.jenis === "stok" ? "stok" : null;
    if (!jenis) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "jenis" });
    const area = Array.isArray(m.area) ? m.area.map((a) => String(a).trim()) : null;
    if (!area || area.length < 1 || area.length > 50) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "area" });
    area.forEach((a, i) => { if (a.length < 1 || a.length > 40 || area.indexOf(a) !== i) throw new Tolak("AREA_TIDAK_VALID", { indeks: i + 1 }); });
    const judul = String(m.judul ?? "").trim();
    if (judul.length < 1 || judul.length > 60) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "judul" });
    const terbuka = this.opname.find((x) => x.tokoId === c.toko && !this.selesai(x));
    if (terbuka) throw new Tolak("OPNAME_MASIH_TERBUKA", { stok_opname_id: terbuka.id, judul: terbuka.judul });
    if (jenis === "awal" && this.o.adaMutasiStok(c.toko)) throw new Tolak("OPNAME_AWAL_ADA_STOK");
    const x: OpnameRow = {
      id: this.o.idBaru("7c"), tokoId: c.toko, jenis, lengkap: m.lengkap === true, area, judul,
      catatan: typeof m.catatan === "string" && m.catatan.trim() ? m.catatan.trim() : null, tanggal: c.tanggal, dimulaiPada: c.waktu, dimulaiOleh: c.uid,
      kejadian: [], alasan: null, hasil: [],
    };
    this.opname.push(x);
    return { stok_opname: { id: x.id, jenis: x.jenis, lengkap: x.lengkap, area: [...x.area], judul: x.judul, tanggal: x.tanggal } };
  }

  /** kirim_hitung_pc: one call = one internal used link; any counter may replace any area (decision 292): per area a PC call or recount link counts before a phone link, the newest first. */
  private kirimPc(c: Ctx, m: M) {
    if (c.peran !== "kasir" && c.peran !== "kasir_senior" && c.peran !== "pemilik") throw new Tolak("PERAN_TIDAK_BOLEH", { aksi: "kirim_hitung_pc", peran: c.peran, toko_id: c.toko });
    const kosong = (x: unknown) => x === undefined || x === null;
    if (!kosong(m.waktu_kirim_pc) && !Waktu.safeParse(m.waktu_kirim_pc).success) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "waktu_kirim_pc" });
    const baris = Array.isArray(m.baris) ? (m.baris as M[]) : null;
    if (!baris) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "baris" });
    if (baris.length > 1500) throw new Tolak("BARIS_HITUNG_TERLALU_BANYAK", { jumlah: baris.length, batas: 1500 });
    if (baris.length === 0) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "baris" });
    // the readers of the row, in the database's order: qty, note, then [rev 3.22] the optional satuan_jual_id (a uuid)
    baris.forEach((r, i) => {
      if (typeof r.qty !== "string" || !/^[0-9]{1,11}(\.[0-9]{1,3})?$/.test(r.qty)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: `baris[${i + 1}].qty` });
      if (typeof r.catatan === "string" && [...r.catatan.trim()].length > CATATAN_HITUNG_PC_MAKS) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: `baris[${i + 1}].catatan` });
      const su = r.satuan_jual_id;
      if (su !== undefined && su !== null && (typeof su !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(su))) {
        throw new Tolak("MUATAN_TIDAK_VALID", { kolom: `baris[${i + 1}].satuan_jual_id` });
      }
      // [rev 3.56] the row's count time: at most one of diketik_pada and umur_ms
      if (!kosong(r.diketik_pada) && !Waktu.safeParse(r.diketik_pada).success) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: `baris[${i + 1}].diketik_pada` });
      const umur = r.umur_ms;
      if (!kosong(umur) && (typeof umur !== "number" || !Number.isInteger(umur) || umur < 0 || umur > UMUR_HITUNG_PC_MAKS_MS || !kosong(r.diketik_pada))) {
        throw new Tolak("MUATAN_TIDAK_VALID", { kolom: `baris[${i + 1}].umur_ms` });
      }
      if (!kosong(r.waktu_ragu) && typeof r.waktu_ragu !== "boolean") throw new Tolak("MUATAN_TIDAK_VALID", { kolom: `baris[${i + 1}].waktu_ragu` });
    });
    // [rev 3.22] berlaku_sebelum (optional; an absent key is no check): an object, a link id or null per key, keys exactly the call's areas (the rows' trimmed areas)
    const sebelum = m.berlaku_sebelum === undefined ? null : m.berlaku_sebelum;
    const adaSebelum = m.berlaku_sebelum !== undefined;
    let berlakuSebelum: Record<string, string | null> | null = null;
    if (adaSebelum) {
      if (typeof sebelum !== "object" || sebelum === null || Array.isArray(sebelum)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "berlaku_sebelum" });
      const peta = sebelum as Record<string, unknown>;
      for (const k of Object.keys(peta).sort()) {
        const v = peta[k];
        if (v !== null && (typeof v !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v))) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: `berlaku_sebelum.${k}` });
      }
      const areaBaris: string[] = [];
      for (const r of baris) { const a = String(r.area).trim(); if (!areaBaris.includes(a)) areaBaris.push(a); }
      const kurang = areaBaris.find((a) => !Object.hasOwn(peta, a));
      if (kurang !== undefined) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: `berlaku_sebelum.${kurang}` });
      const lebih = Object.keys(peta).sort().find((k) => !areaBaris.includes(k));
      if (lebih !== undefined) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: `berlaku_sebelum.${lebih}` });
      berlakuSebelum = Object.fromEntries(Object.entries(peta).map(([k, v]) => [k, v === null ? null : String(v).toLowerCase()]));
    }
    const o = this.cariOpname(c.toko, m.stok_opname_id);
    const st = this.status(o);
    if (st !== "dibuka") throw new Tolak("OPNAME_TIDAK_TERBUKA", { stok_opname_id: o.id, status: st });
    // at most 100 PC sends per count (before the row checks, as the database)
    if (this.tautanDari(o).filter((x) => (x.penghitungUid ?? null) !== null).length >= 100) throw new Tolak("TAUTAN_TERLALU_BANYAK", { stok_opname_id: o.id, batas: 100 });
    // the row's unit: the one named (a unit of that item, active or not), else the unit named as the item's base unit
    const satuanBaris = (r: M, b: BarangPalsu | undefined) => (!b ? undefined
      : r.satuan_jual_id === undefined || r.satuan_jual_id === null ? b.satuan.find((x) => x.satuan === b.satuanDasar)
        : b.satuan.find((x) => x.id === String(r.satuan_jual_id).toLowerCase()));
    const salah: { indeks: number; kode: string; barang_id: string }[] = [];
    baris.forEach((r, i) => {
      const b = this.o.barang.find((x) => x.id === String(r.barang_id) && x.tokoId === c.toko);
      const su = satuanBaris(r, b);
      const qm = milli(String(r.qty));
      const im = su ? milli(su.isi) : 1000n;
      const dasar = qm * im;   // millionths of a base unit
      let kode: string | null = null;
      if (!b) kode = "BARANG_TOKO_LAIN";
      else if (!su) kode = "SATUAN_TIDAK_VALID";
      else if (!o.area.includes(String(r.area).trim())) kode = "BARIS_HITUNG_AREA_LAIN";
      else if (!b.qtyPecahanBoleh && (qm % 1000n !== 0n || dasar % 1_000_000n !== 0n)) kode = "QTY_HARUS_BULAT";
      else if (qm % 100n !== 0n) kode = "QTY_PECAHAN_TIDAK_VALID";
      else if (dasar % 1000n !== 0n || dasar / 1000n > 99999999999999n) kode = "QTY_TIDAK_VALID";
      if (kode) salah.push({ indeks: i + 1, kode, barang_id: String(r.barang_id) });
    });
    if (salah.length) throw new Tolak(salah[0]!.kode, { indeks: salah[0]!.indeks, baris: salah });
    // the count the call replaces: per area in the count's order, the link whose rows count for it now (the pick the review uses) must be the stated one
    if (berlakuSebelum) {
      const eff = this.efektif(o);
      for (const a of o.area) {
        if (!Object.hasOwn(berlakuSebelum, a)) continue;
        const t = eff.find((e) => e.r.area === a)?.t ?? null;
        if ((t?.id ?? null) !== berlakuSebelum[a]) {
          throw new Tolak("TAUTAN_AREA_BENTROK", { area: a, nama_penghitung: t?.nama ?? null, tautan_hitung_id: t?.id ?? null, dipakai_pada: t?.dipakai ?? null });
        }
      }
    }
    const area = o.area.filter((a) => baris.some((r) => String(r.area).trim() === a));
    // [rev 3.56] step 6: the count time of a row, kept inside [the count's start - 5 minutes, the call]; marked when moved by that, when the press was
    // over 2 minutes from the call or its age is at the limit (umur_ms rows), when the page says so (waktu_ragu), or when its diketik_pada is the time
    // of a marked row of the count this call replaces (same area, item and unit)
    const kini = Date.parse(c.waktu);
    const bawah = Date.parse(o.dimulaiPada) - 5 * 60_000;
    const ragu = !kosong(m.waktu_kirim_pc) && Math.abs(kini - Date.parse(String(m.waktu_kirim_pc))) > 120_000;
    const bertanda = this.efektif(o).filter((e) => e.r.disesuaikan).map((e) => e.r);
    const waktuBaris = (r: M, satuanId: string) => {
      const tetapRagu = !kosong(r.diketik_pada) && bertanda.some((x) => x.area === String(r.area).trim() && x.barang_id === String(r.barang_id)
        && x.satuan_jual_id === satuanId && Date.parse(x.diketik_pada) === Date.parse(String(r.diketik_pada)));
      const hitung = !kosong(r.diketik_pada) ? Date.parse(String(r.diketik_pada)) : !kosong(r.umur_ms) ? kini - Number(r.umur_ms) : kini;
      return { diketik_pada: new Date(Math.max(Math.min(hitung, kini), bawah)).toISOString(),
        disesuaikan: (!kosong(r.umur_ms) && (ragu || r.umur_ms === UMUR_HITUNG_PC_MAKS_MS)) || r.waktu_ragu === true || tetapRagu || hitung > kini || hitung < bawah };
    };
    const t: TautanRow = {
      id: this.o.idBaru("7d"), kode: `pc:${c.kunci}`, tokoId: c.toko, opnameId: o.id, nama: c.nama.slice(0, 40), area, hitungUlang: false, ikatPonsel: false,
      dibuat: c.waktu, kedaluwarsa: c.waktu, dibuka: null, perangkat: null, perangkatKirim: null, dipakai: c.waktu, ditarik: null, penghitungUid: c.uid, kirim: null,
      baris: baris.map((r) => {
        const su = satuanBaris(r, this.o.barang.find((x) => x.id === String(r.barang_id) && x.tokoId === c.toko))!;   // checked above
        return { barang_id: String(r.barang_id), satuan_jual_id: su.id, qty: String(r.qty), area: String(r.area).trim(), ...waktuBaris(r, su.id),
          qtyDasar: (milli(String(r.qty)) * milli(su.isi)) / 1000n, isi: su.isi, catatan: typeof r.catatan === "string" && r.catatan.trim() ? r.catatan.trim() : null };
      }),
    };
    this.tautan.push(t);
    return { tautan_hitung_id: t.id, stok_opname_id: o.id, area: [...area], jumlah_baris: baris.length, diterima_pada: c.waktu };
  }

  private tarik(c: Ctx, m: M) {
    this.pemilik(c, "tarik_tautan_hitung");
    const t = this.tautan.find((x) => x.tokoId === c.toko && x.id === String(m.tautan_hitung_id).toLowerCase());
    if (!t) throw new Tolak("TAUTAN_TIDAK_DITEMUKAN");
    if (t.ditarik) throw new Tolak("TAUTAN_SUDAH_DITARIK");
    t.ditarik = c.waktu;
    return { tautan_hitung: { id: t.id, ditarik_pada: c.waktu } };
  }

  private tutup(c: Ctx, m: M) {
    this.pemilik(c, "tutup_hitung_opname");
    const o = this.cariOpname(c.toko, m.stok_opname_id);
    if (this.selesai(o)) throw new Tolak("OPNAME_SUDAH_SELESAI");
    const st = this.status(o);
    if (m.buka_lagi === true) {
      if (st === "dibuka") throw new Tolak("OPNAME_MASIH_TERBUKA", { stok_opname_id: o.id, judul: o.judul, status: st });
      o.kejadian.push({ jenis: "dibuka_lagi", waktu: c.waktu });
    } else {
      if (st !== "dibuka") throw new Tolak("OPNAME_TIDAK_TERBUKA");
      o.kejadian.push({ jenis: "ditutup", waktu: c.waktu });
    }
    return { stok_opname: { id: o.id, status: this.status(o) } };
  }

  private batalkan(c: Ctx, m: M) {
    this.pemilik(c, "batalkan_opname");
    const o = this.cariOpname(c.toko, m.stok_opname_id);
    if (this.selesai(o)) throw new Tolak("OPNAME_SUDAH_SELESAI");
    const alasan = String(m.alasan ?? "").trim();
    if (!alasan) throw new Tolak("ALASAN_WAJIB", { kolom: "alasan" });
    o.kejadian.push({ jenis: "dibatalkan", waktu: c.waktu });
    o.alasan = alasan;
    return { stok_opname: { id: o.id, status: "dibatalkan" } };
  }

  private setujui(c: Ctx, m: M, per: Peringatan): DataSetujuiOpname {
    this.pemilik(c, "setujui_opname");
    const o = this.cariOpname(c.toko, m.stok_opname_id);
    if (this.selesai(o)) throw new Tolak("OPNAME_SUDAH_SELESAI");
    if (this.status(o) !== "ditutup") throw new Tolak("OPNAME_BELUM_DITUTUP");
    if (o.jenis === "awal" && this.o.adaMutasiStok(c.toko)) throw new Tolak("OPNAME_AWAL_ADA_STOK");
    const eff = this.efektif(o);
    if (!eff.length) throw new Tolak("OPNAME_KOSONG");
    // [rev 3.10] (decision 247) every area counted or declared empty
    const kosong = Array.isArray(m.area_kosong) ? m.area_kosong.map((a) => String(a).trim()) : [];
    kosong.forEach((a, i) => { if (!o.area.includes(a)) throw new Tolak("AREA_TIDAK_VALID", { indeks: i + 1, area: a }); });
    for (const a of kosong) {
      if (this.tautanDari(o).some((t) => t.baris.some((r) => r.area === a))) {
        throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "area_kosong", sebab: "area_kosong_berisi", area: a });
      }
    }
    const terisi = new Set(eff.map((e) => e.r.area));
    const belum = o.area.filter((a) => !terisi.has(a) && !kosong.includes(a));
    if (belum.length) throw new Tolak("OPNAME_AREA_BELUM_DIHITUNG", { area: belum });
    const nol = Array.isArray(m.tidak_dihitung) ? (m.tidak_dihitung as { barang_id: string }[]).map((x) => String(x.barang_id).toLowerCase()) : [];
    if (nol.length && !(o.jenis === "stok" && o.lengkap)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "tidak_dihitung" });
    // counted items, ascending id
    const dihitung = new Map<string, bigint>();
    for (const e of eff) dihitung.set(e.r.barang_id, (dihitung.get(e.r.barang_id) ?? 0n) + e.r.qtyDasar);
    const waktuAcuan = (idB: string) => eff.filter((e) => e.r.barang_id === idB).map((e) => e.r.diketik_pada).sort().at(-1)!;
    const hasil: DataSetujuiOpname["hasil"] = [];
    let plus = 0n;
    let minus = 0n;
    let beda = 0;
    const tulis = (b: BarangPalsu, hitung: bigint, sumber: "dihitung" | "tidak_dihitung_nol", acuan: string) => {
      // the stock at the count's time (_stok_pada(item, waktu_acuan)), as the database compares; the movements after it
      // (a sale between the count and the approval) stay in the stock
      const sistem = this.stokPada(b, acuan);
      const idH = this.o.idBaru("7e");
      o.hasil.push({ id: idH, barangId: b.id, qtyHitung: hitung, waktuAcuan: acuan });
      if (o.jenis === "stok") {
        const sel = hitung - sistem;
        if (sel !== 0n) beda += 1;
        if (sel > 0n) plus += sel; else minus -= sel;
        b.stokMilli += sel;
        if (sel !== 0n) this.o.mutasiStok.push({ tokoId: c.toko, barangId: b.id, waktu: c.waktu, jenis: "opname", qtyMilli: sel, hasilOpnameId: idH, oleh: c.uid });
        hasil.push({ barang_id: b.id, kode: b.kode, nama: b.nama, qty_hitung: teksQty(hitung), qty_sistem: teksQty(sistem), selisih: teksQty(sel), nilai_selisih: null,
          sumber, waktu_acuan: acuan });
      } else {
        hasil.push({ barang_id: b.id, kode: b.kode, nama: b.nama, qty_hitung: teksQty(hitung), qty_sistem: null, selisih: null, nilai_selisih: null, sumber, waktu_acuan: acuan });
      }
    };
    for (const idB of [...dihitung.keys()].sort()) {
      const b = this.o.barang.find((x) => x.id === idB && x.tokoId === c.toko);
      if (b) tulis(b, dihitung.get(idB)!, "dihitung", waktuAcuan(idB));
    }
    // 4.9 step 6: a `nol` answer names an uncounted item of this store (stock 0 is fine), once; then the uncounted items with stock
    nol.forEach((idN, i) => {
      if (nol.indexOf(idN) !== i || dihitung.has(idN) || !this.o.barang.some((b) => b.id === idN && b.tokoId === c.toko)) {
        throw new Tolak("MUATAN_TIDAK_VALID", { kolom: `tidak_dihitung[${i + 1}].barang_id` });
      }
    });
    if (o.jenis === "stok" && o.lengkap) {
      const kurang = this.o.barang.filter((b) => b.tokoId === c.toko && !dihitung.has(b.id) && !nol.includes(b.id) && this.stokBarang(b) !== 0n);
      if (kurang.length) {
        throw new Tolak("OPNAME_BELUM_LENGKAP", { barang: kurang.map((b) => ({ barang_id: b.id, kode: b.kode, nama: b.nama, stok: teksQty(this.stokBarang(b)) })) });
      }
      for (const idN of nol) tulis(this.o.barang.find((b) => b.id === idN)!, 0n, "tidak_dihitung_nol", c.waktu);
    }
    o.kejadian.push({ jenis: "disetujui", waktu: c.waktu });
    for (const p of this.peringatanSetujui) per(p.kode, p.rincian);
    const nolBelum = o.jenis === "awal" && o.lengkap
      ? this.o.barang.filter((b) => b.tokoId === c.toko && b.aktif && !dihitung.has(b.id)).map((b) => ({ barang_id: b.id, kode: b.kode, nama: b.nama })) : [];
    return {
      stok_opname: { id: o.id, status: "disetujui" },
      ringkasan: { barang_dihitung: hasil.length, barang_selisih: beda, qty_plus: teksQty(plus), qty_minus: teksQty(minus), nilai_plus: null, nilai_minus: null, nilai_selisih: null },
      hasil, terjual_di_antara: [], belum_dihitung: nolBelum, area_kosong: kosong,
    };
  }

  // ------------------------------------------------------------------ the signed-in function buatTautanHitung (7.6)

  /** `buat_tautan_hitung` (jalur SV) behind the function: refusals come back as the answer, never as a code. */
  buat(c: Ctx, m: MasukanBuatTautan): HasilBuatTautan {
    const aksi = "buat_tautan_hitung";
    const tolak = (kode: string, rincian: M | null = null): HasilBuatTautan => ({ jawaban: amplopHitung(aksi, m.kunci, false, kode, null, rincian) as Jawaban<never> });
    const kunciKey = `${c.toko}|${m.kunci}`;
    // the function's answer for a resend: its new code makes the payload differ, so the envelope says KUNCI_SUDAH_DIPAKAI
    const lama = this.buatKunci.get(kunciKey);
    if (lama) return { jawaban: amplopHitung(aksi, m.kunci, false, "KUNCI_SUDAH_DIPAKAI", null) as Jawaban<never>, tautan_hitung_id: lama, kode_hilang: true };
    try {
      this.pemilik(c, aksi);
      const nama = m.nama_penghitung.trim();
      if (nama.length < 1 || nama.length > 40) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "nama_penghitung" });
      const o = this.cariOpname(c.toko, m.stok_opname_id);
      const area = m.area.map((a) => a.trim());
      if (!area.length || area.some((a, i) => !o.area.includes(a) || area.indexOf(a) !== i)) {
        const salah = area.findIndex((a, i) => !o.area.includes(a) || area.indexOf(a) !== i);
        throw new Tolak("AREA_TIDAK_VALID", { indeks: salah < 0 ? 1 : salah + 1 });
      }
      if (this.status(o) !== "dibuka") throw new Tolak("OPNAME_TIDAK_TERBUKA");
      if (!m.hitung_ulang) {
        const tutupTerakhir = o.kejadian.filter((k) => k.jenis === "ditutup").map((k) => k.waktu).sort().at(-1) ?? "";
        for (const t of this.tautanDari(o)) {
          if (t.hitungUlang || t.ditarik) continue;
          const bisa = t.dipakai !== null || (Date.parse(t.kedaluwarsa) > this.sekarang() && t.dibuat > tutupTerakhir);
          const bentrok = t.area.find((a) => area.includes(a));
          if (bisa && bentrok) throw new Tolak("TAUTAN_AREA_BENTROK", { area: bentrok, nama_penghitung: t.nama });
        }
      }
      // [Builder decision of the routine] the end of the WIB day, or earlier when the owner chose; at least 15 minutes ahead
      const akhirHari = new Date(`${tambahHari(c.tanggal, 1)}T00:00:00+07:00`).getTime();
      let kedaluwarsa = akhirHari;
      if (m.berlaku_sampai !== null) {
        const w = Date.parse(m.berlaku_sampai);
        if (!Number.isFinite(w) || w <= this.sekarang() + 15 * 60_000 || w > akhirHari) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "berlaku_sampai" });
        kedaluwarsa = w;
      }
      if (this.tautanDari(o).length >= 30) throw new Tolak("TAUTAN_TERLALU_BANYAK");
      const kode = rahasiaBaru();
      const t: TautanRow = {
        id: this.o.idBaru("7d"), kode, tokoId: c.toko, opnameId: o.id, nama, area, hitungUlang: m.hitung_ulang, ikatPonsel: m.ikat_ponsel,
        dibuat: c.waktu, kedaluwarsa: new Date(kedaluwarsa).toISOString(), dibuka: null, perangkat: null, perangkatKirim: null, dipakai: null, ditarik: null,
        baris: [], kirim: null,
      };
      this.tautan.push(t);
      this.buatKunci.set(kunciKey, t.id);
      const asal = typeof location !== "undefined" && location.origin && location.origin !== "null" ? location.origin : "https://pos.contoh.test";
      const url = `${asal}/hitung#k=${kode}`;
      this.dibuat.push({ tautanId: t.id, url, kunci: m.kunci });
      const data = { tautan_hitung: { id: t.id, nama_penghitung: t.nama, area: [...t.area], kedaluwarsa_pada: t.kedaluwarsa } };
      return { jawaban: amplopHitung(aksi, m.kunci, true, "OK", data) as Jawaban<never>, tautan: url };
    } catch (e) {
      if (!(e instanceof Tolak)) throw e;
      return tolak(e.kode, e.rincian);
    }
  }

  // ------------------------------------------------------------------ the phone side (jalur H, through palsu-hitung.ts)

  /** `_cek_tautan` steps 2 to 4 for a link that is not yet used (and, for a used one, steps 2 and 3's first part). */
  private hidup(o: OpnameRow | undefined, t: TautanRow): boolean {
    if (!o || t.ditarik || this.status(o) !== "dibuka") return false;
    if (o.kejadian.some((k) => k.jenis === "ditutup" && k.waktu >= t.dibuat)) return false;
    return Date.parse(t.kedaluwarsa) > this.sekarang();
  }
  private cekTautan(o: OpnameRow | undefined, t: TautanRow, perangkat: string): string | null {
    if (!o || t.ditarik || this.status(o) !== "dibuka" || o.kejadian.some((k) => k.jenis === "ditutup" && k.waktu >= t.dibuat)) return "TAUTAN_TIDAK_BERLAKU";
    if (Date.parse(t.kedaluwarsa) <= this.sekarang()) return "TAUTAN_KEDALUWARSA";
    if (t.dipakai) return "TAUTAN_SUDAH_DIPAKAI";
    if (t.ikatPonsel && t.perangkat !== null && t.perangkat !== perangkat) return "TAUTAN_PERANGKAT_LAIN";
    return null;
  }

  buka(kode: string, perangkat: string): HasilBukaTautan | null {
    const t = this.tautan.find((x) => x.kode === kode);
    if (!t) return null;
    const o = this.opname.find((x) => x.id === t.opnameId);
    const salah = this.cekTautan(o, t, perangkat);
    if (salah) return { jawaban: amplopHitung("buka_tautan_hitung", "", false, salah, null) as Jawaban<DataBukaTautanHitung> };
    t.perangkat ??= perangkat;
    t.dibuka ??= this.waktu();
    const data: DataBukaTautanHitung = {
      tautan: { id: t.id, nama_penghitung: t.nama, area: [...t.area], kedaluwarsa_pada: t.kedaluwarsa,
        toko_nama: this.o.toko.find((x) => x.id === t.tokoId)?.nama ?? "", judul: o!.judul, stok_opname_id: o!.id, hitung_ulang: t.hitungUlang },
    };
    const barang: BarangTautanHitung[] = this.o.barang.filter((b) => b.tokoId === t.tokoId && b.aktif).map((b) => ({
      barang_id: b.id, kode: b.kode, nama: b.nama, kategori: b.kategori,
      satuan: b.satuan.filter((s) => s.aktif).map((s) => ({ satuan_jual_id: s.id, satuan: s.satuan, isi: Number(s.isi) })),
      nama_toqoo: b.namaToqoo, pecahan_boleh: b.qtyPecahanBoleh,
    }));
    return { jawaban: amplopHitung("buka_tautan_hitung", "fresh", true, "OK", data) as Jawaban<DataBukaTautanHitung>, barang };
  }

  kirim(m: MasukanKirimTautan): HasilKirimTautan | null {
    const t = this.tautan.find((x) => x.kode === m.kode);
    if (!t) return null;
    const aksi = "kirim_hitung";
    const o = this.opname.find((x) => x.id === t.opnameId);
    const tolak = (kode: string, rincian: M | null = null): HasilKirimTautan => ({ jawaban: amplopHitung(aksi, m.kunci, false, kode, null, rincian) as Jawaban<DataKirimHitung> });
    const sidik = JSON.stringify([m.waktu_kirim_ponsel, m.selisih_jam_ms, m.baris]);
    // a send replays by its key (4.2) while the link is not withdrawn and the count has not ended
    if (t.kirim && o && !t.ditarik && !this.selesai(o) && t.kirim.kunci === m.kunci) {
      return t.kirim.sidik === sidik ? { jawaban: { ...structuredClone(t.kirim.jawaban), ulangan: true } } : tolak("KUNCI_SUDAH_DIPAKAI");
    }
    const salah = this.cekTautan(o, t, m.perangkat);
    if (salah) return tolak(salah);
    if (m.baris.length > 1500) return tolak("BARIS_HITUNG_TERLALU_BANYAK", { jumlah: m.baris.length, batas: 1500 });
    const bad = salahBarisHitung(this.o.barang, t.tokoId, t.area, m.baris);
    if (bad.length) return tolak(bad[0]!.kode, { indeks: bad[0]!.indeks, baris: bad });
    // a refusal binds nothing, so the first device is recorded only now
    t.perangkat ??= m.perangkat;
    t.dibuka ??= this.waktu();
    // phone time (4.9 step 4), [rev 3.56] as kirim_hitung: the shift is the offset measured at the open; without it arrival minus
    // waktu_kirim_ponsel, and over 2 minutes every row is then marked. The row is kept inside [the count's start - 5 minutes, now].
    const sekarang = this.sekarang();
    let geser = m.selisih_jam_ms ?? sekarang - Date.parse(m.waktu_kirim_ponsel);
    if (Math.abs(geser) <= 120_000) geser = 0;
    const ragu = m.selisih_jam_ms === undefined && geser !== 0;
    const bawah = Date.parse(o!.dimulaiPada) - 5 * 60_000;
    let disesuaikan = 0;
    const baris: BarisHitungRow[] = m.baris.map((r) => {
      const b = this.o.barang.find((x) => x.id === r.barang_id)!;
      const s = b.satuan.find((x) => x.id === r.satuan_jual_id)!;
      let w = Date.parse(r.diketik_pada) + geser;
      const jepit = Math.min(Math.max(w, bawah), sekarang);
      const kena = ragu || jepit !== w;
      if (kena) disesuaikan += 1;
      w = jepit;
      return { barang_id: r.barang_id, satuan_jual_id: r.satuan_jual_id, qty: r.qty, area: r.area.trim(), diketik_pada: new Date(w).toISOString(),
        qtyDasar: (milli(r.qty) * milli(s.isi)) / 1000n, disesuaikan: kena, isi: s.isi };
    });
    t.baris = baris;
    t.dipakai = this.waktu();
    t.perangkatKirim = m.perangkat;
    const data: DataKirimHitung = { tautan_hitung_id: t.id, jumlah_baris: baris.length, diterima_pada: t.dipakai };
    const peringatan: Jawaban["peringatan"] = disesuaikan
      ? [{ kode: "WAKTU_PONSEL_DISESUAIKAN", pesan: PESAN_KODE.WAKTU_PONSEL_DISESUAIKAN ?? "", rincian: { jumlah_baris: disesuaikan } }] : [];
    const j = amplopHitung(aksi, m.kunci, true, "OK", data, null, peringatan) as Jawaban<DataKirimHitung>;
    t.kirim = { kunci: m.kunci, sidik, jawaban: j };
    return { jawaban: j };
  }
}
