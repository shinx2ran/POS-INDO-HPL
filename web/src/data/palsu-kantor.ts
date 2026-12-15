// [rev 3.49] (decisions 337-347) The office cash ("Kas kantor") and the office expenses of the fake backend: pindah_uang (0480),
// catat_biaya, batalkan_biaya, simpan_kategori_biaya and tandai_kategori_biaya (0470_aksi_biaya.sql), written to the order and the
// refusals of those routines (the payload readers, the roles and admin_penuh, mulai_jual, today's session for a laci side, the
// category of the store and active, the kas balance before any approval is used, the admin's approval of kind 'biaya' above the free
// limit; decision 348: a cashier's drawer-to-kas transfer and its approval of kind 'pindah_uang' above that limit; decisions 350, 351: the
// drawer never below 0, the cashiers' free total of the day), and the four reads
// (SaldoKasKantor, MutasiKasKantor, BiayaKantor, KategoriBiayaToko; the caller checks class admin).
// [Builder decision] The fake is not the authority: no store lock, no audit rows of its own; a refused action is rolled back by the
// adapter (palsu.ts cadangkan), as the database does. All data is invented.
import { PERAN_AKSI } from "@pos/kontrak";
import type { BiayaKantorBaris, KategoriBiaya } from "./biaya.ts";
import type { MutasiKasKantorBaris, SaldoKasKantor, TempatUang } from "./kas-kantor.ts";
import { cekSaldoKas, type Ctx, type M, type MutasiPalsu, saldoKas, Tolak } from "./palsu-dasar.ts";
import { bacaBilangan, bacaBool, bacaPilihan, bacaTeks, bacaUuid, uang } from "./palsu-keuangan.ts";
import { tanggalWib } from "./waktu.ts";

const salah = (kolom: string) => new Tolak("MUATAN_TIDAK_VALID", { kolom });

export interface IndukKantor {
  mutasi: MutasiPalsu[];
  idBaru: (awal: string) => string;
  /** toko.mulai_jual */
  mulaiJual: (toko: string) => string;
  /** toko.batas_kas_keluar_bebas */
  batasKasKeluarBebas: (toko: string) => number;
  /** _sesi_hari_ini: today's open session id; SESI_KAS_BELUM_DIBUKA / SESI_KAS_HARI_LALU */
  sesiHariIni: (c: Ctx) => string;
  /** [rev 3.49] (decision 350) _uang_seharusnya_sesi: the session's expected drawer (modal plus its rows) */
  uangSeharusnya: (sesiId: string) => number;
  /** [rev 3.49] (decision 351) the user holds a pemilik membership of the store (switched off or not, as keanggotaan_toko) */
  pemilikToko: (toko: string, uid: string) => boolean;
  /** _cek_senior_pembelian: an admin only where admin_penuh is on (PERAN_TIDAK_BOLEH {kolom: 'admin_penuh'}) */
  senior: (c: Ctx) => void;
  /** _pakai_persetujuan (the purchase bindings: key 'muatan') */
  pakai: (c: Ctx, idP: string, jenis: string, nilai: number | null, cocok: M) => void;
  /** a supplier payment's reference and supplier name (MutasiKasKantor) */
  infoBayar: (toko: string, id: string) => { id: string; referensi: string | null; supplierNama: string } | null;
}

interface PindahPalsu {
  id: string; tokoId: string; dari: TempatUang; ke: TempatUang; jumlah: number; catatan: string | null; tanggal: string; dibuatOleh: string;
  permintaanAksiId: string; dibuatPada: string;
}
interface KategoriPalsu {
  id: string; tokoId: string; nama: string; namaKunci: string; urutan: number; aktif: boolean; dibuatPada: string; diubahPada: string; diubahOleh: string;
}
interface TandaPalsu {
  id: string; mutasiUangId: string; tokoId: string; kategoriBiayaId: string | null; dibuatOleh: string; permintaanAksiId: string; dibuatPada: string;
}

/** _nama_kunci: trimmed, repeated spaces one, lower case. */
const namaKunci = (s: string) => s.replace(/^ +| +$/g, "").replace(/ {2,}/g, " ").toLowerCase();
const tanggalBaris = (x: MutasiPalsu) => tanggalWib(new Date(x.waktu));

export class KantorPalsu {
  /** pindah_uang headers (2.3.48) */
  readonly pindah: PindahPalsu[] = [];
  /** kategori_biaya (2.3.44) */
  readonly kategori: KategoriPalsu[] = [];
  /** kategori_mutasi_uang (2.3.45): the newest row of a money row is its category */
  readonly tanda: TandaPalsu[] = [];
  private readonly i: IndukKantor;
  constructor(induk: IndukKantor) {
    this.i = induk;
  }

  /** The arrays a refused action puts back (palsu.ts cadangkan). */
  daftar(): unknown[][] {
    return [this.pindah, this.kategori, this.tanda];
  }

  /** Test helper: a category of the store as simpan_kategori_biaya would store it (invented names only). */
  tambahKategori(toko: string, nama: string, aktif = true): string {
    const id = this.i.idBaru("cb");
    const urutan = Math.min(Math.max(0, ...this.kategori.filter((k) => k.tokoId === toko).map((k) => k.urutan)) + 1, 9999);
    const kini = new Date().toISOString();
    this.kategori.push({ id, tokoId: toko, nama, namaKunci: namaKunci(nama), urutan, aktif, dibuatPada: kini, diubahPada: kini, diubahOleh: "uid-pemilik-1" });
    return id;
  }

  // ---- reads (class admin; the caller checked it) ----
  saldoKasKantor(toko: string): SaldoKasKantor {
    const baris = this.i.mutasi.filter((x) => x.tokoId === toko && x.tempat === "kas");
    const terakhir = baris.reduce<string | null>((a, x) => (a === null || x.waktu > a ? x.waktu : a), null);
    return { tokoId: toko, saldo: saldoKas(this.i.mutasi, toko), jumlahBaris: baris.length, terakhir };
  }
  /** The store's kas rows with tanggal in dari..sampai, newest first (waktu DESC, then the later row first). */
  mutasiKasKantor(toko: string, dari: string, sampai: string): MutasiKasKantorBaris[] {
    return this.i.mutasi.map((x, n) => ({ x, n })).filter(({ x }) => x.tokoId === toko && x.tempat === "kas" && tanggalBaris(x) >= dari && tanggalBaris(x) <= sampai)
      .sort((p, q) => q.x.waktu.localeCompare(p.x.waktu) || q.n - p.n)
      .map(({ x, n }) => {
        const h = x.pindahUangId ? this.pindah.find((p) => p.id === x.pindahUangId) : undefined;
        return {
          id: x.id ?? `0c0f0000-0000-4000-8000-ea${String(n).padStart(10, "0")}`, jenis: x.jenis, jumlah: x.jumlah, tanggal: tanggalBaris(x), waktu: x.waktu,
          catatan: x.catatan, dibuatOleh: x.dibuatOleh, pindahUang: h ? { id: h.id, dari: h.dari, ke: h.ke } : null,
          pembayaranSupplier: x.pembayaranSupplierId ? this.i.infoBayar(toko, x.pembayaranSupplierId) : null,
        };
      });
  }
  /** The newest category row of a money row (of the expense it cancels, on a cancellation): its id and name, or null. */
  kategoriMutasi(x: Pick<MutasiPalsu, "id" | "membalikMutasiId">): { id: string; nama: string } | null {
    const kunci = x.membalikMutasiId ?? x.id;
    if (!kunci) return null;
    const t = [...this.tanda].reverse().find((r) => r.mutasiUangId === kunci);
    const k = t?.kategoriBiayaId ? this.kategori.find((r) => r.id === t.kategoriBiayaId) : undefined;
    return k ? { id: k.id, nama: k.nama } : null;
  }
  /** VBiaya: the 'biaya' and 'kas_keluar_lain' rows on kas and rekening with tanggal in dari..sampai, newest first. */
  biayaKantor(toko: string, dari: string, sampai: string): BiayaKantorBaris[] {
    return this.i.mutasi.filter((x) => x.tokoId === toko && (x.tempat === "kas" || x.tempat === "rekening") && (x.jenis === "biaya" || x.jenis === "kas_keluar_lain")
      && x.id && tanggalBaris(x) >= dari && tanggalBaris(x) <= sampai)
      .sort((p, q) => q.waktu.localeCompare(p.waktu) || q.id!.localeCompare(p.id!))
      .map((x) => {
        const k = this.kategoriMutasi(x);
        const b = this.i.mutasi.find((y) => y.membalikMutasiId === x.id);
        return {
          mutasiUangId: x.id!, tanggal: tanggalBaris(x), waktu: x.waktu, tempat: x.tempat === "rekening" ? "rekening" : "kas", jenis: x.jenis, jumlah: -x.jumlah,
          penerima: x.penerima ?? null, nomorBukti: x.nomorBukti ?? null, catatan: x.catatan, dibuatOleh: x.dibuatOleh, persetujuanId: x.persetujuanId ?? null,
          kategoriBiayaId: k?.id ?? null, kategoriBiaya: k?.nama ?? null, dibatalkan: !!b, pembatalanId: b?.id ?? null, alasanBatal: b?.catatan ?? null,
          tanggalBatal: b ? tanggalBaris(b) : null, pembatalan: !!x.membalikMutasiId, membalikMutasiId: x.membalikMutasiId ?? null,
        };
      });
  }
  kategoriBiayaToko(toko: string): KategoriBiaya[] {
    return this.kategori.filter((k) => k.tokoId === toko)
      .sort((a, b) => a.urutan - b.urutan || a.nama.localeCompare(b.nama) || a.id.localeCompare(b.id))
      .map((k) => ({ id: k.id, nama: k.nama, urutan: k.urutan, aktif: k.aktif, diubahPada: k.diubahPada, diubahOleh: k.diubahOleh }));
  }

  // ---- actions ----
  /** The answer's data when `aksi` is one of this module's, else null. */
  jalankan(aksi: string, c: Ctx, m: M): unknown | null {
    switch (aksi) {
      case "pindah_uang": return this.pindahUang(aksi, c, m);
      case "catat_biaya": return this.catatBiaya(aksi, c, m);
      case "batalkan_biaya": return this.batalkanBiaya(aksi, c, m);
      case "simpan_kategori_biaya": return this.simpanKategori(aksi, c, m);
      case "tandai_kategori_biaya": return this.tandaiKategori(aksi, c, m);
      default: return null;
    }
  }

  /** _cek_pemanggil (the 4.5 matrix) */
  private cekPeran(aksi: string, c: Ctx): void {
    if (!(PERAN_AKSI as Record<string, readonly string[]>)[aksi]!.includes(c.peran)) throw new Tolak("PERAN_TIDAK_BOLEH", { peran: c.peran, aksi });
  }
  private cekMulai(c: Ctx): void {
    const mulai = this.i.mulaiJual(c.toko);
    if (c.tanggal < mulai) throw new Tolak("BELUM_MULAI_JUAL", { mulai_jual: mulai });
  }
  private kategoriAktif(c: Ctx, id: string): void {
    if (!this.kategori.some((k) => k.id === id && k.tokoId === c.toko && k.aktif)) throw new Tolak("KATEGORI_TIDAK_DITEMUKAN", { kategori_biaya_id: id });
  }
  /** a mutasi_uang row as _json_baris answers it */
  private jsonMutasi(c: Ctx, x: MutasiPalsu): M {
    return {
      id: x.id, toko_id: x.tokoId, tempat: x.tempat, sesi_kas_id: x.sesiId, jenis: x.jenis, jumlah: x.jumlah, tanggal: c.tanggal, waktu: x.waktu, catatan: x.catatan,
      utang_supplier_lama: false, retur_toqoo: false, dibuat_oleh: c.uid, dibuat_pada: x.waktu, persetujuan_id: x.persetujuanId ?? null,
      pindah_uang_id: x.pindahUangId ?? null, penerima: x.penerima ?? null, nomor_bukti: x.nomorBukti ?? null, membalik_mutasi_id: x.membalikMutasiId ?? null,
    };
  }
  private tulis(c: Ctx, x: Omit<MutasiPalsu, "id" | "tokoId" | "waktu" | "dibuatOleh">): MutasiPalsu {
    const r: MutasiPalsu = { id: this.i.idBaru("f2"), tokoId: c.toko, waktu: c.waktu, dibuatOleh: c.nama, ...x };
    this.i.mutasi.push(r);
    return r;
  }
  private jsonTanda(t: TandaPalsu): M {
    return { id: t.id, mutasi_uang_id: t.mutasiUangId, toko_id: t.tokoId, kategori_biaya_id: t.kategoriBiayaId, dibuat_oleh: t.dibuatOleh,
      permintaan_aksi_id: t.permintaanAksiId, dibuat_pada: t.dibuatPada };
  }
  private tandai(c: Ctx, mutasiUangId: string, kategori: string | null): TandaPalsu {
    const t: TandaPalsu = { id: this.i.idBaru("c4"), mutasiUangId, tokoId: c.toko, kategoriBiayaId: kategori, dibuatOleh: c.uid, permintaanAksiId: c.kunci, dibuatPada: c.waktu };
    this.tanda.push(t);
    return t;
  }

  /** pindah_uang (decision 339): one side kas, the sides different; mulai_jual; today's session for a laci side; the balance out of kas.
   *  [rev 3.49] (decision 348) a kasir or kasir_senior laci to kas only (PERAN_TIDAK_BOLEH {kolom: 'dari' | 'ke'}, dari first, before the
   *  shape); above batas_kas_keluar_bebas the owner's approval of kind 'pindah_uang' (key 'muatan'), else MUATAN_TIDAK_VALID
   *  {kolom: 'persetujuan_id', batas, jumlah}; a persetujuan_id sent at or below the limit is used too; the owner's is ignored.
   *  [rev 3.49] (decision 350) out of laci (any role) SALDO_LACI_KURANG {saldo, jumlah} when the session's expected drawer holds less (0 left
   *  is allowed), before any approval is used; (decision 351) a cashier's transfer without persetujuan_id is free while the store's free
   *  total of the day (sudah: laci -> kas transfers dated today, laci row without an approval, maker not the store's pemilik) plus this one
   *  stays at or below the limit, else MUATAN_TIDAK_VALID {kolom: 'persetujuan_id', batas, jumlah, sudah}. */
  private pindahUang(aksi: string, c: Ctx, m: M): unknown {
    this.cekPeran(aksi, c);
    const daftar = ["laci", "kas", "rekening"] as const;
    const dari = bacaPilihan(m, "dari", true, "dari", daftar) as TempatUang;
    const ke = bacaPilihan(m, "ke", true, "ke", daftar) as TempatUang;
    const jumlah = uang(m, "jumlah", true, "jumlah", 1)!;
    const catatan = bacaTeks(m, "catatan", false, "catatan", 200);
    let setuju = bacaUuid(m, "persetujuan_id", false, "persetujuan_id");
    if (c.peran !== "pemilik") {
      if (dari !== "laci") throw new Tolak("PERAN_TIDAK_BOLEH", { kolom: "dari", peran: c.peran, toko_id: c.toko });
      if (ke !== "kas") throw new Tolak("PERAN_TIDAK_BOLEH", { kolom: "ke", peran: c.peran, toko_id: c.toko });
    } else setuju = null;
    if (dari === ke || (dari !== "kas" && ke !== "kas")) throw salah("ke");
    this.cekMulai(c);
    const sesi = dari === "laci" || ke === "laci" ? this.i.sesiHariIni(c) : null;
    if (dari === "kas") cekSaldoKas(this.i.mutasi, c.toko, jumlah);
    if (dari === "laci") {
      const saldo = this.i.uangSeharusnya(sesi!);
      if (saldo < jumlah) throw new Tolak("SALDO_LACI_KURANG", { saldo, jumlah });
    }
    const batas = this.i.batasKasKeluarBebas(c.toko);
    if (c.peran !== "pemilik" && setuju === null) {
      const sudah = this.pindah.filter((h) => h.tokoId === c.toko && h.tanggal === c.tanggal && h.dari === "laci" && h.ke === "kas"
        && this.i.mutasi.some((x) => x.pindahUangId === h.id && x.tempat === "laci" && !x.persetujuanId) && !this.i.pemilikToko(c.toko, h.dibuatOleh))
        .reduce((a, h) => a + h.jumlah, 0);
      if (sudah + jumlah > batas) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "persetujuan_id", batas, jumlah, sudah });
    }
    if (setuju !== null) {
      const { versi: _v, persetujuan_id: _p, ...muatan } = m;
      this.i.pakai(c, setuju, "pindah_uang", jumlah, { muatan });
    }
    const h: PindahPalsu = { id: this.i.idBaru("bd"), tokoId: c.toko, dari, ke, jumlah, catatan, tanggal: c.tanggal, dibuatOleh: c.uid, permintaanAksiId: c.kunci, dibuatPada: c.waktu };
    this.pindah.push(h);
    const a = this.tulis(c, { tempat: dari, sesiId: dari === "laci" ? sesi : null, jenis: "pindah", jumlah: -jumlah, catatan, pindahUangId: h.id, persetujuanId: setuju });
    const b = this.tulis(c, { tempat: ke, sesiId: ke === "laci" ? sesi : null, jenis: "pindah", jumlah, catatan, pindahUangId: h.id });
    return {
      pindah_uang: { id: h.id, toko_id: h.tokoId, dari, ke, jumlah, catatan, tanggal: h.tanggal, dibuat_oleh: h.dibuatOleh, permintaan_aksi_id: h.permintaanAksiId, dibuat_pada: h.dibuatPada },
      mutasi_uang: [this.jsonMutasi(c, a), this.jsonMutasi(c, b)],
    };
  }

  /** catat_biaya (decisions 343, 344) */
  private catatBiaya(aksi: string, c: Ctx, m: M): unknown {
    this.cekPeran(aksi, c);
    this.i.senior(c);
    const tempat = bacaPilihan(m, "tempat", true, "tempat", ["kas", "rekening"]) as "kas" | "rekening";
    const kategori = bacaUuid(m, "kategori_biaya_id", true, "kategori_biaya_id")!;
    const jumlah = uang(m, "jumlah", true, "jumlah", 1)!;
    const penerima = bacaTeks(m, "penerima", false, "penerima", 80);
    const bukti = bacaTeks(m, "nomor_bukti", false, "nomor_bukti", 40);
    const catatan = bacaTeks(m, "catatan", false, "catatan", 200);
    let setuju = bacaUuid(m, "persetujuan_id", false, "persetujuan_id");
    if (c.peran !== "admin") setuju = null;
    this.cekMulai(c);
    this.kategoriAktif(c, kategori);
    if (tempat === "kas") cekSaldoKas(this.i.mutasi, c.toko, jumlah);
    const batas = this.i.batasKasKeluarBebas(c.toko);
    if (c.peran === "admin" && setuju === null && jumlah > batas) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "persetujuan_id", batas, jumlah });
    if (setuju !== null) {
      const { versi: _v, persetujuan_id: _p, ...muatan } = m;
      this.i.pakai(c, setuju, "biaya", jumlah, { muatan });
    }
    const x = this.tulis(c, { tempat, sesiId: null, jenis: "biaya", jumlah: -jumlah, catatan, penerima, nomorBukti: bukti, persetujuanId: setuju });
    const t = this.tandai(c, x.id!, kategori);
    return { mutasi_uang: this.jsonMutasi(c, x), kategori_mutasi_uang: this.jsonTanda(t) };
  }

  /** batalkan_biaya (decision 345): one mirror row, plus, the same place, dated today, catatan = alasan. */
  private batalkanBiaya(aksi: string, c: Ctx, m: M): unknown {
    this.cekPeran(aksi, c);
    const idM = bacaUuid(m, "mutasi_uang_id", true, "mutasi_uang_id")!;
    const alasan = bacaTeks(m, "alasan", false, "alasan", 200);
    if (alasan === null) throw new Tolak("ALASAN_WAJIB", { kolom: "alasan" });
    const o = this.i.mutasi.find((x) => x.id === idM && x.tokoId === c.toko && x.jenis === "biaya" && (x.tempat === "kas" || x.tempat === "rekening") && !x.membalikMutasiId);
    if (!o) throw new Tolak("BIAYA_TIDAK_DITEMUKAN", { mutasi_uang_id: idM });
    const b = this.i.mutasi.find((x) => x.membalikMutasiId === idM);
    if (b) throw new Tolak("BIAYA_SUDAH_DIBATALKAN", { mutasi_uang_id: idM, pembatalan_id: b.id });
    const x = this.tulis(c, { tempat: o.tempat, sesiId: null, jenis: "biaya", jumlah: -o.jumlah, catatan: alasan, membalikMutasiId: o.id! });
    return { mutasi_uang: this.jsonMutasi(c, x) };
  }

  /** simpan_kategori_biaya (decision 346) */
  private simpanKategori(aksi: string, c: Ctx, m: M): unknown {
    this.cekPeran(aksi, c);
    this.i.senior(c);
    if (typeof m.kategori !== "object" || m.kategori === null || Array.isArray(m.kategori)) throw salah("kategori");
    const p = m.kategori as M;
    const idK = bacaUuid(p, "id", false, "kategori.id");
    const baru = idK === null;
    const nama = bacaTeks(p, "nama", baru, "kategori.nama", 60);
    const urutan = bacaBilangan(p, "urutan", false, "kategori.urutan", 0, 9999);
    const aktif = bacaBool(p, "aktif", "kategori.aktif", null);
    let k: KategoriPalsu;
    if (!baru) {
      const lama = this.kategori.find((x) => x.id === idK && x.tokoId === c.toko);
      if (!lama) throw new Tolak("KATEGORI_TIDAK_DITEMUKAN", { kategori_biaya_id: idK });
      k = { ...lama, nama: nama ?? lama.nama, urutan: urutan ?? lama.urutan, aktif: aktif ?? lama.aktif };
    } else {
      const maks = this.kategori.filter((x) => x.tokoId === c.toko).reduce<number | null>((a, x) => (a === null || x.urutan > a ? x.urutan : a), null);
      k = { id: this.i.idBaru("cb"), tokoId: c.toko, nama: nama!, namaKunci: "", urutan: urutan ?? Math.min(maks === null ? 1 : maks + 1, 9999), aktif: aktif ?? true,
        dibuatPada: c.waktu, diubahPada: c.waktu, diubahOleh: c.uid };
    }
    k.namaKunci = namaKunci(k.nama);
    k.diubahPada = c.waktu;
    k.diubahOleh = c.uid;
    const lain = this.kategori.find((x) => x.tokoId === c.toko && x.namaKunci === k.namaKunci && x.id !== k.id);
    if (lain) throw new Tolak("KATEGORI_SUDAH_ADA", { kategori_biaya_id: lain.id });
    if (baru) this.kategori.push(k);
    else this.kategori.splice(this.kategori.findIndex((x) => x.id === k.id), 1, k);
    return { kategori_biaya: { id: k.id, toko_id: k.tokoId, nama: k.nama, nama_kunci: k.namaKunci, urutan: k.urutan, aktif: k.aktif, dibuat_pada: k.dibuatPada,
      diubah_pada: k.diubahPada, diubah_oleh: k.diubahOleh } };
  }

  /** tandai_kategori_biaya (decision 346): the newest row is the category, null removes it; an admin tags only kas and rekening rows. */
  private tandaiKategori(aksi: string, c: Ctx, m: M): unknown {
    this.cekPeran(aksi, c);
    this.i.senior(c);
    const mu = bacaUuid(m, "mutasi_uang_id", true, "mutasi_uang_id")!;
    const kat = bacaUuid(m, "kategori_biaya_id", false, "kategori_biaya_id");
    const u = this.i.mutasi.find((x) => x.id === mu && x.tokoId === c.toko && (x.jenis === "biaya" || x.jenis === "kas_keluar_lain") && !x.membalikMutasiId);
    if (!u) throw new Tolak("MUTASI_BUKAN_BIAYA", { mutasi_uang_id: mu });
    if (c.peran === "admin" && u.tempat !== "kas" && u.tempat !== "rekening") throw new Tolak("PERAN_TIDAK_BOLEH", { kolom: "tempat", peran: c.peran });
    if (kat !== null) this.kategoriAktif(c, kat);
    return { kategori_mutasi_uang: this.jsonTanda(this.tandai(c, mu, kat)) };
  }
}
