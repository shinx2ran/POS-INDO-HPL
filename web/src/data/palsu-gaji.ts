// [rev 3.51] (decisions 372-381) The payroll of the fake backend: simpan_karyawan, simpan_slip_gaji, batalkan_slip_gaji and bayar_gaji
// (0475_aksi_gaji.sql), written to the order and the refusals of those routines: the caller (_cek_pemanggil_gaji: the pemilik or ANY admin of
// the store, never admin_penuh), the payload readers, the store's own employee and slip (another store's is "not found"), one active slip per
// employee and period, the number (<awalan_nota>-GJ-<YYMM of periode>-<n>, n = the store's slips of that period, cancelled ones included, + 1,
// three digits), the computed status (_status_slip: dibatalkan, else dibayar when the payment row exists, else belum_dibayar), the payment
// (mulai_jual, the slips of this store, active, unpaid, total above 0, the kas balance for the sum before any approval is used, the admin's
// approval of kind 'gaji' bound to the whole payload, one 'gaji' row per slip), the cancellation of a paid slip (the owner only, with the
// payment's mirror row), the request of an approval of kind 'gaji' (its rincian and nilai_banding, the sum of the slips) and the three reads
// (DaftarKaryawan, SlipGajiPeriode, DetailSlipGaji: VSlipGaji; the caller checks class penggajian).
// [Builder decision] The fake is not the authority: no store lock, no audit rows; a refused action is rolled back by the adapter (palsu.ts
// cadangkan), as the database does. All data is invented.
import { normalUuid, PERAN_AKSI } from "@pos/kontrak";
import type { Karyawan, SlipGaji } from "./gaji.ts";
import type { Toko } from "./jenis.ts";
import { cekSaldoKas, type Ctx, type M, type MutasiPalsu, Tolak, UUID } from "./palsu-dasar.ts";
import { bacaBilangan, bacaBool, bacaPilihan, bacaTanggal, bacaTeks, bacaUuid, uang } from "./palsu-keuangan.ts";
import type { TokoLain } from "./palsu-pengaturan.ts";
import { tanggalWib } from "./waktu.ts";

const salah = (kolom: string) => new Tolak("MUATAN_TIDAK_VALID", { kolom });
const MAKS = 9_000_000_000_000;
const PERIODE = /^[0-9]{4}-(0[1-9]|1[0-2])$/;
const AKSI_GAJI = ["simpan_karyawan", "simpan_slip_gaji", "batalkan_slip_gaji", "bayar_gaji"] as const;

export interface IndukGaji {
  readonly toko: Toko[];
  mutasi: MutasiPalsu[];
  idBaru: (awal: string) => string;
  /** the store's settings row (alamat, telepon, npwp, awalan_nota) */
  tokoLain(toko: string): Pick<TokoLain, "alamat" | "telepon" | "npwp" | "awalanNota">;
  /** pengaturan_pajak.pkp in force on a date (false when none) */
  pkp(toko: string, tanggal: string): boolean;
  /** pengguna.nama of a uid, null when unknown */
  nama(uid: string): string | null;
  /** _pakai_persetujuan (key 'muatan') */
  pakai: (c: Ctx, idP: string, jenis: string, nilai: number | null, cocok: M) => void;
}

interface KaryawanPalsu {
  id: string; tokoId: string; nama: string; jabatan: string | null; tanggalMasuk: string; gajiPokok: number; uangHadirPerHari: number; aktif: boolean;
  catatan: string | null; dibuatPada: string; dibuatOleh: string; diubahPada: string; diubahOleh: string;
}
interface SlipPalsu {
  id: string; tokoId: string; karyawanId: string; nomor: string; periode: string; hariKerja: number; hariHadir: number; gajiPokok: number;
  uangHadirPerHari: number; uangKehadiran: number; insentif: number; tambahan: number; tambahanCatatan: string | null; potongan: number;
  potonganCatatan: string | null; pph21: number; total: number; catatan: string | null; dibuatOleh: string; permintaanAksiId: string;
  dibuatPada: string; tanggal: string;
}
interface BatalPalsu {
  id: string; slipGajiId: string; tokoId: string; alasan: string; dibuatOleh: string; permintaanAksiId: string; dibuatPada: string;
}

/** Test data of one employee (simpanKaryawan's create, without the action). */
export interface KaryawanBaru {
  nama: string; jabatan?: string | null; tanggalMasuk?: string; gajiPokok: number; uangHadirPerHari: number; aktif?: boolean; catatan?: string | null;
}

export class GajiPalsu {
  readonly karyawan: KaryawanPalsu[] = [];
  readonly slip: SlipPalsu[] = [];
  readonly batal: BatalPalsu[] = [];
  private readonly i: IndukGaji;
  constructor(induk: IndukGaji) {
    this.i = induk;
  }

  /** The arrays a refused action puts back (palsu.ts cadangkan). */
  daftar(): unknown[][] {
    return [this.karyawan, this.slip, this.batal];
  }

  /** Test helper: an employee of the store as simpan_karyawan would store it (invented names only). */
  tambahKaryawan(toko: string, k: KaryawanBaru): string {
    const id = this.i.idBaru("6a");
    const kini = new Date().toISOString();
    this.karyawan.push({
      id, tokoId: toko, nama: k.nama, jabatan: k.jabatan ?? null, tanggalMasuk: k.tanggalMasuk ?? "2026-01-01", gajiPokok: k.gajiPokok,
      uangHadirPerHari: k.uangHadirPerHari, aktif: k.aktif ?? true, catatan: k.catatan ?? null, dibuatPada: kini, dibuatOleh: "uid-pemilik-1",
      diubahPada: kini, diubahOleh: "uid-pemilik-1",
    });
    return id;
  }

  // ---------------------------------------------------------------- the computed parts

  /** _status_slip */
  status(s: SlipPalsu): SlipGaji["status"] {
    if (this.batal.some((b) => b.slipGajiId === s.id)) return "dibatalkan";
    if (this.bayarnya(s.id)) return "dibayar";
    return "belum_dibayar";
  }
  /** the payment row of a slip (slip_gaji_dibayar = the slip) */
  private bayarnya(slipId: string): MutasiPalsu | undefined {
    return this.i.mutasi.find((x) => x.slipGajiDibayar === slipId);
  }
  /** _nomor_slip_berikut */
  private nomorBerikut(toko: string, periode: string): string {
    const n = this.slip.filter((s) => s.tokoId === toko && s.periode === periode).length + 1;
    return `${this.i.tokoLain(toko).awalanNota}-GJ-${periode.slice(2, 4)}${periode.slice(5, 7)}-${n < 1000 ? String(n).padStart(3, "0") : String(n)}`;
  }
  /** _slip_json */
  private json(s: SlipPalsu): M {
    return {
      id: s.id, toko_id: s.tokoId, karyawan_id: s.karyawanId, nomor: s.nomor, periode: s.periode, hari_kerja: s.hariKerja, hari_hadir: s.hariHadir,
      gaji_pokok: s.gajiPokok, uang_hadir_per_hari: s.uangHadirPerHari, uang_kehadiran: s.uangKehadiran, insentif: s.insentif, tambahan: s.tambahan,
      tambahan_catatan: s.tambahanCatatan, potongan: s.potongan, potongan_catatan: s.potonganCatatan, pph21: s.pph21, total: s.total, catatan: s.catatan,
      dibuat_oleh: s.dibuatOleh, permintaan_aksi_id: s.permintaanAksiId, dibuat_pada: s.dibuatPada, status: this.status(s),
    };
  }
  private jsonKaryawan(k: KaryawanPalsu): M {
    return {
      id: k.id, toko_id: k.tokoId, nama: k.nama, jabatan: k.jabatan, tanggal_masuk: k.tanggalMasuk, gaji_pokok: k.gajiPokok,
      uang_hadir_per_hari: k.uangHadirPerHari, aktif: k.aktif, catatan: k.catatan, dibuat_pada: k.dibuatPada, dibuat_oleh: k.dibuatOleh,
      diubah_pada: k.diubahPada, diubah_oleh: k.diubahOleh,
    };
  }
  private jsonMutasi(x: MutasiPalsu, tanggal: string): M {
    return {
      id: x.id, toko_id: x.tokoId, tempat: x.tempat, sesi_kas_id: null, jenis: x.jenis, jumlah: x.jumlah, tanggal, waktu: x.waktu, catatan: x.catatan,
      utang_supplier_lama: false, retur_toqoo: false, dibuat_oleh: x.dibuatOleh, dibuat_pada: x.waktu, persetujuan_id: x.persetujuanId ?? null,
      penerima: x.penerima ?? null, nomor_bukti: x.nomorBukti ?? null, membalik_mutasi_id: x.membalikMutasiId ?? null, slip_gaji_id: x.slipGajiId ?? null,
      slip_gaji_dibayar: x.slipGajiDibayar ?? null,
    };
  }

  // ---------------------------------------------------------------- reads (the caller checks class penggajian)

  /** DaftarKaryawan: aktif DESC, nama ASC, id ASC, at most 500 */
  daftarKaryawan(toko: string): Karyawan[] {
    return this.karyawan.filter((k) => k.tokoId === toko)
      .sort((a, b) => Number(b.aktif) - Number(a.aktif) || a.nama.localeCompare(b.nama) || a.id.localeCompare(b.id)).slice(0, 500)
      .map((k) => ({
        id: k.id, nama: k.nama, jabatan: k.jabatan, tanggalMasuk: k.tanggalMasuk, gajiPokok: k.gajiPokok, uangHadirPerHari: k.uangHadirPerHari, aktif: k.aktif,
        catatan: k.catatan, dibuatPada: k.dibuatPada, diubahPada: k.diubahPada, diubahOleh: k.diubahOleh,
      }));
  }
  /** VSlipGaji */
  private vSlip(s: SlipPalsu): SlipGaji {
    const k = this.karyawan.find((x) => x.id === s.karyawanId)!;
    const b = this.batal.find((x) => x.slipGajiId === s.id);
    const u = this.bayarnya(s.id);
    const t = this.i.toko.find((x) => x.id === s.tokoId)!;
    const l = this.i.tokoLain(s.tokoId);
    return {
      id: s.id, tokoId: s.tokoId, karyawanId: k.id, karyawanNama: k.nama, karyawanJabatan: k.jabatan, nomor: s.nomor, periode: s.periode,
      hariKerja: s.hariKerja, hariHadir: s.hariHadir, gajiPokok: s.gajiPokok, uangHadirPerHari: s.uangHadirPerHari, uangKehadiran: s.uangKehadiran,
      insentif: s.insentif, tambahan: s.tambahan, tambahanCatatan: s.tambahanCatatan, potongan: s.potongan, potonganCatatan: s.potonganCatatan,
      pph21: s.pph21, total: s.total, catatan: s.catatan, dibuatOleh: s.dibuatOleh, dibuatOlehNama: this.i.nama(s.dibuatOleh), dibuatPada: s.dibuatPada,
      tanggal: s.tanggal, status: this.status(s), batalId: b?.id ?? null, batalAlasan: b?.alasan ?? null, batalOleh: b?.dibuatOleh ?? null,
      batalOlehNama: b ? this.i.nama(b.dibuatOleh) : null, batalPada: b?.dibuatPada ?? null, bayarMutasiUangId: u?.id ?? null,
      bayarTempat: u ? (u.tempat === "rekening" ? "rekening" : "kas") : null, bayarTanggal: u ? tanggalWib(new Date(u.waktu)) : null, bayarOleh: u?.dibuatOleh ?? null,
      bayarOlehNama: u ? this.i.nama(u.dibuatOleh) : null, bayarPersetujuanId: u?.persetujuanId ?? null,
      kop: { namaNota: t.namaNota, alamat: l.alamat, telepon: l.telepon, npwp: this.i.pkp(s.tokoId, s.tanggal) ? l.npwp : null },
    };
  }
  /** SlipGajiPeriode: karyawan_nama ASC, nomor ASC, id ASC, at most 500 */
  slipGajiPeriode(toko: string, periode: string): SlipGaji[] {
    return this.slip.filter((s) => s.tokoId === toko && s.periode === periode).map((s) => this.vSlip(s))
      .sort((a, b) => a.karyawanNama.localeCompare(b.karyawanNama) || a.nomor.localeCompare(b.nomor) || a.id.localeCompare(b.id)).slice(0, 500);
  }
  detailSlipGaji(toko: string, idSlip: string): SlipGaji | null {
    const s = this.slip.find((x) => x.id === idSlip.toLowerCase() && x.tokoId === toko);
    return s ? this.vSlip(s) : null;
  }

  // ---------------------------------------------------------------- actions

  /** The body of one payroll action; null when the action is not one of this part. */
  jalankan(aksi: string, c: Ctx, m: M): unknown {
    if (!(AKSI_GAJI as readonly string[]).includes(aksi)) return null;
    // _cek_pemanggil_gaji: the matrix, then the role named again (no admin_penuh check)
    if (!(PERAN_AKSI as Record<string, readonly string[]>)[aksi]!.includes(c.peran) || (c.peran !== "pemilik" && c.peran !== "admin")) {
      throw new Tolak("PERAN_TIDAK_BOLEH", { toko_id: c.toko, peran: c.peran, aksi });
    }
    switch (aksi) {
      case "simpan_karyawan": return this.simpanKaryawan(c, m);
      case "simpan_slip_gaji": return this.simpanSlip(c, m);
      case "batalkan_slip_gaji": return this.batalkanSlip(c, m);
      default: return this.bayar(c, m);
    }
  }

  /** simpan_karyawan (decision 373) */
  private simpanKaryawan(c: Ctx, m: M): unknown {
    if (typeof m.karyawan !== "object" || m.karyawan === null || Array.isArray(m.karyawan)) throw salah("karyawan");
    const p = m.karyawan as M;
    const id = bacaUuid(p, "id", false, "karyawan.id");
    const baru = id === null;
    const nama = bacaTeks(p, "nama", baru, "karyawan.nama", 100);
    const jabatan = bacaTeks(p, "jabatan", false, "karyawan.jabatan", 60);
    const masuk = bacaTanggal(p, "tanggal_masuk", baru, "karyawan.tanggal_masuk");
    const pokok = uang(p, "gaji_pokok", baru, "karyawan.gaji_pokok", 0);
    const hadir = uang(p, "uang_hadir_per_hari", baru, "karyawan.uang_hadir_per_hari", 0);
    const aktif = bacaBool(p, "aktif", "karyawan.aktif", null);
    const catatan = bacaTeks(p, "catatan", false, "karyawan.catatan", 200);
    let k: KaryawanPalsu;
    if (!baru) {
      const n = normalUuid(id) as string;
      const lama = this.karyawan.find((x) => x.id === n && x.tokoId === c.toko);
      if (!lama) throw new Tolak("KARYAWAN_TIDAK_DITEMUKAN", { karyawan_id: n });
      lama.nama = nama ?? lama.nama;
      lama.jabatan = "jabatan" in p ? jabatan : lama.jabatan;
      lama.tanggalMasuk = masuk ?? lama.tanggalMasuk;
      lama.gajiPokok = pokok ?? lama.gajiPokok;
      lama.uangHadirPerHari = hadir ?? lama.uangHadirPerHari;
      lama.aktif = aktif ?? lama.aktif;
      lama.catatan = "catatan" in p ? catatan : lama.catatan;
      lama.diubahPada = c.waktu;
      lama.diubahOleh = c.uid;
      k = lama;
    } else {
      k = {
        id: this.i.idBaru("6a"), tokoId: c.toko, nama: nama!, jabatan, tanggalMasuk: masuk!, gajiPokok: pokok!, uangHadirPerHari: hadir!, aktif: aktif ?? true,
        catatan, dibuatPada: c.waktu, dibuatOleh: c.uid, diubahPada: c.waktu, diubahOleh: c.uid,
      };
      this.karyawan.push(k);
    }
    return { karyawan: this.jsonKaryawan(k) };
  }

  /** simpan_slip_gaji (decision 374) */
  private simpanSlip(c: Ctx, m: M): unknown {
    const karId = normalUuid(bacaUuid(m, "karyawan_id", true, "karyawan_id")) as string;
    const periode = bacaTeks(m, "periode", true, "periode", 7)!;
    const bulanDepan = (() => {
      const t = Number(c.tanggal.slice(0, 4));
      const b = Number(c.tanggal.slice(5, 7));
      return b === 12 ? `${t + 1}-01` : `${t}-${String(b + 1).padStart(2, "0")}`;
    })();
    if (!PERIODE.test(periode) || periode < "2026-12" || periode > bulanDepan) throw salah("periode");
    const kerja = bacaBilangan(m, "hari_kerja", true, "hari_kerja", 0, 31)!;
    const hadir = bacaBilangan(m, "hari_hadir", true, "hari_hadir", 0, 31)!;
    if (hadir > kerja) throw salah("hari_hadir");
    const pokok = uang(m, "gaji_pokok", true, "gaji_pokok", 0)!;
    const rate = uang(m, "uang_hadir_per_hari", true, "uang_hadir_per_hari", 0)!;
    const insentif = uang(m, "insentif", false, "insentif", 0) ?? 0;
    const tambahan = uang(m, "tambahan", false, "tambahan", 0) ?? 0;
    const tambahanCat = bacaTeks(m, "tambahan_catatan", false, "tambahan_catatan", 200);
    const potongan = uang(m, "potongan", false, "potongan", 0) ?? 0;
    const potonganCat = bacaTeks(m, "potongan_catatan", false, "potongan_catatan", 200);
    const pph = uang(m, "pph21", false, "pph21", 0) ?? 0;
    const catatan = bacaTeks(m, "catatan", false, "catatan", 200);
    const tampil = bacaBilangan(m, "total_tampil", true, "total_tampil", 0, MAKS)!;
    if (tambahan > 0 && tambahanCat === null) throw new Tolak("ALASAN_WAJIB", { kolom: "tambahan_catatan" });
    if (potongan > 0 && potonganCat === null) throw new Tolak("ALASAN_WAJIB", { kolom: "potongan_catatan" });
    // in BigInt, as bigint in the database (each amount is at most 9e12; the sum stays exact)
    const kehadiran = BigInt(hadir) * BigInt(rate);
    const total = BigInt(pokok) + kehadiran + BigInt(insentif) + BigInt(tambahan) - BigInt(potongan) - BigInt(pph);
    if (total < 0n) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "total", total: Number(total) });
    if (total !== BigInt(tampil)) throw new Tolak("TOTAL_BEDA", { total: Number(total), total_tampil: tampil });
    const k = this.karyawan.find((x) => x.id === karId && x.tokoId === c.toko);
    if (!k) throw new Tolak("KARYAWAN_TIDAK_DITEMUKAN", { karyawan_id: karId });
    if (!k.aktif) throw new Tolak("KARYAWAN_TIDAK_AKTIF", { karyawan_id: k.id });
    const ada = this.slip.filter((s) => s.karyawanId === k.id && s.periode === periode && !this.batal.some((b) => b.slipGajiId === s.id))
      .sort((a, b) => a.dibuatPada.localeCompare(b.dibuatPada))[0];
    if (ada) throw new Tolak("SLIP_GAJI_SUDAH_ADA", { slip_id: ada.id, nomor: ada.nomor });
    const s: SlipPalsu = {
      id: this.i.idBaru("6b"), tokoId: c.toko, karyawanId: k.id, nomor: this.nomorBerikut(c.toko, periode), periode, hariKerja: kerja, hariHadir: hadir,
      gajiPokok: pokok, uangHadirPerHari: rate, uangKehadiran: Number(kehadiran), insentif, tambahan, tambahanCatatan: tambahanCat, potongan,
      potonganCatatan: potonganCat, pph21: pph, total: Number(total), catatan, dibuatOleh: c.uid, permintaanAksiId: c.kunci, dibuatPada: c.waktu,
      tanggal: c.tanggal,
    };
    this.slip.push(s);
    return { slip_gaji: this.json(s) };
  }

  /** batalkan_slip_gaji (decisions 375, 380, 382) */
  private batalkanSlip(c: Ctx, m: M): unknown {
    const id = normalUuid(bacaUuid(m, "slip_id", true, "slip_id")) as string;
    const alasan = bacaTeks(m, "alasan", false, "alasan", 200);
    if (alasan === null) throw new Tolak("ALASAN_WAJIB", { kolom: "alasan" });
    // decision 382: the status the screen showed, required
    const sudah = bacaBool(m, "sudah_dibayar", "sudah_dibayar", null);
    if (sudah === null) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "sudah_dibayar" });
    const s = this.slip.find((x) => x.id === id && x.tokoId === c.toko);
    if (!s) throw new Tolak("SLIP_GAJI_TIDAK_DITEMUKAN", { slip_id: id });
    const st = this.status(s);
    if (st === "dibatalkan") throw new Tolak("SLIP_GAJI_SUDAH_DIBATALKAN", { slip_id: s.id, batal_id: this.batal.find((b) => b.slipGajiId === s.id)!.id });
    let cermin: MutasiPalsu | null = null;
    if (st === "dibayar") {
      if (c.peran !== "pemilik") throw new Tolak("PERAN_TIDAK_BOLEH", { slip_id: s.id, status: st, peran: c.peran, aksi: "batalkan_slip_gaji" });
      const o = this.bayarnya(s.id)!;
      // paid after the screen read it: never reversed unseen
      if (!sudah) throw new Tolak("SLIP_GAJI_SUDAH_DIBAYAR", { slip_id: s.id, mutasi_uang_id: o.id });
      cermin = {
        id: this.i.idBaru("6d"), tokoId: c.toko, tempat: o.tempat, sesiId: null, jenis: "gaji", jumlah: -o.jumlah, catatan: alasan, waktu: c.waktu,
        dibuatOleh: c.uid, membalikMutasiId: o.id!, slipGajiId: s.id, slipGajiDibayar: null,
      };
      this.i.mutasi.push(cermin);
    } else if (sudah) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "sudah_dibayar", slip_id: s.id });
    const b: BatalPalsu = { id: this.i.idBaru("6c"), slipGajiId: s.id, tokoId: c.toko, alasan, dibuatOleh: c.uid, permintaanAksiId: c.kunci, dibuatPada: c.waktu };
    this.batal.push(b);
    return { slip_gaji: this.json(s), slip_gaji_batal_id: b.id, mutasi_uang: cermin ? this.jsonMutasi(cermin, c.tanggal) : null };
  }

  /** _m_slip_ids: an array of 1..200 uuid strings, none twice; the ids normalised, in payload order. */
  slipIds(o: M, k: string, label: string): string[] {
    const a = o[k];
    if (!Array.isArray(a)) throw salah(label);
    if (a.length < 1 || a.length > 200) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: label, batas: 200 });
    const hasil: string[] = [];
    a.forEach((x, n) => {
      if (typeof x !== "string" || !UUID.test(x)) throw salah(`${label}[${n + 1}]`);
      const id = normalUuid(x) as string;
      if (hasil.includes(id)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: label, slip_id: id });
      hasil.push(id);
    });
    return hasil;
  }
  /** _jumlah_slip_bayar: each a slip of this store, not cancelled, not paid, total above 0; the sum of their totals. */
  jumlahBayar(toko: string, ids: string[], label: string): number {
    let jumlah = 0;
    for (const id of ids) {
      const s = this.slip.find((x) => x.id === id && x.tokoId === toko);
      if (!s) throw new Tolak("SLIP_GAJI_TIDAK_DITEMUKAN", { slip_id: id });
      const st = this.status(s);
      if (st === "dibatalkan") throw new Tolak("SLIP_GAJI_SUDAH_DIBATALKAN", { slip_id: s.id, batal_id: this.batal.find((b) => b.slipGajiId === s.id)!.id });
      if (st === "dibayar") throw new Tolak("SLIP_GAJI_SUDAH_DIBAYAR", { slip_id: s.id, mutasi_uang_id: this.bayarnya(s.id)!.id });
      if (s.total <= 0) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: label, slip_id: s.id, total: s.total });
      jumlah += s.total;
    }
    return jumlah;
  }

  /** minta_persetujuan of kind 'gaji' (decision 379): the rincian without versi and persetujuan_id, its tempat and slips checked now, the sum as
   *  nilai_banding. The caller (palsu.ts) has checked the role, nota_id, alasan, rincian an object and rujukan_id. */
  rincianMinta(c: Ctx, r: M): { rincian: M; nilai: number } {
    const { versi: _v, persetujuan_id: _p, ...rincian } = r;
    bacaPilihan(rincian, "tempat", true, "rincian.tempat", ["kas", "rekening"]);
    const nilai = this.jumlahBayar(c.toko, this.slipIds(rincian, "slip_ids", "rincian.slip_ids"), "rincian.slip_ids");
    return { rincian, nilai };
  }

  /** bayar_gaji (decisions 378, 379) */
  private bayar(c: Ctx, m: M): unknown {
    const ids = this.slipIds(m, "slip_ids", "slip_ids");
    const tempat = bacaPilihan(m, "tempat", true, "tempat", ["kas", "rekening"]) as "kas" | "rekening";
    let setuju = bacaUuid(m, "persetujuan_id", false, "persetujuan_id");
    if (c.peran !== "admin") setuju = null;
    const mulai = this.i.toko.find((t) => t.id === c.toko)!.mulaiJual;
    if (c.tanggal < mulai) throw new Tolak("BELUM_MULAI_JUAL", { mulai_jual: mulai });
    const jumlah = this.jumlahBayar(c.toko, ids, "slip_ids");
    if (tempat === "kas") cekSaldoKas(this.i.mutasi, c.toko, jumlah);
    if (c.peran === "admin") {
      if (setuju === null) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "persetujuan_id", jumlah });
      const { versi: _v, persetujuan_id: _p, ...muatan } = m;
      this.i.pakai(c, setuju, "gaji", jumlah, { muatan });
    }
    const baris: M[] = [];
    const slip: M[] = [];
    for (const id of ids) {
      const s = this.slip.find((x) => x.id === id)!;
      const k = this.karyawan.find((x) => x.id === s.karyawanId)!;
      const x: MutasiPalsu = {
        id: this.i.idBaru("6e"), tokoId: c.toko, tempat, sesiId: null, jenis: "gaji", jumlah: -s.total, catatan: null, waktu: c.waktu,
        dibuatOleh: c.uid, persetujuanId: setuju, penerima: [...k.nama].slice(0, 80).join("").trim(), nomorBukti: s.nomor, slipGajiId: s.id,
        slipGajiDibayar: s.id,
      };
      this.i.mutasi.push(x);
      baris.push(this.jsonMutasi(x, c.tanggal));
      slip.push(this.json(s));
    }
    return { mutasi_uang: baris, slip_gaji: slip, jumlah };
  }
}
