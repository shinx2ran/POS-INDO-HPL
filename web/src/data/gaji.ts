// [rev 3.51] (decisions 372-381) The payroll ("Karyawan", "Gaji karyawan"): the types and mapping of the reads DaftarKaryawan, SlipGajiPeriode
// and DetailSlipGaji (class penggajian: the owner, or ANY admin member of the store, also where admin_penuh is off), the status words, the
// payloads of simpan_karyawan, simpan_slip_gaji, batalkan_slip_gaji and bayar_gaji, the slip form pre-filled from the employee, and the live
// total of a slip in BigInt, the database's formula (0475 simpan_slip_gaji): uang_kehadiran = hari_hadir x uang_hadir_per_hari; total =
// gaji_pokok + uang_kehadiran + insentif + tambahan - potongan - pph21. The database computes and checks it (total_tampil must equal it,
// TOTAL_BEDA). Pure functions; nothing here reads a clock (the screens pass today's WIB date).
import { normalUuid, type StatusSlip } from "@pos/kontrak";
import { rupiah, tanggalTampil } from "./waktu.ts";

type R = Record<string, unknown>;
export type { StatusSlip };
export { terbilangRupiah } from "./po.ts";

/** One employee as DaftarKaryawan gives it (the karyawan table). Money in whole rupiah. */
export interface Karyawan {
  id: string;
  nama: string;
  jabatan: string | null;
  tanggalMasuk: string;
  gajiPokok: number;
  uangHadirPerHari: number;
  aktif: boolean;
  catatan: string | null;
  dibuatPada: string;
  diubahPada: string;
  diubahOleh: string;
}

/** The store's letterhead of the slip print: the NPWP only while the store is PKP on the slip's date (VSlipGaji). */
export interface KopSlip {
  namaNota: string;
  alamat: string | null;
  telepon: string | null;
  npwp: string | null;
}

/** One pay slip as VSlipGaji gives it (SlipGajiPeriode and DetailSlipGaji). Money in whole rupiah. */
export interface SlipGaji {
  id: string;
  tokoId: string;
  karyawanId: string;
  /** the employee's name and position now (the slip keeps no copy) */
  karyawanNama: string;
  karyawanJabatan: string | null;
  nomor: string;
  periode: string;
  hariKerja: number;
  hariHadir: number;
  gajiPokok: number;
  uangHadirPerHari: number;
  uangKehadiran: number;
  insentif: number;
  tambahan: number;
  tambahanCatatan: string | null;
  potongan: number;
  potonganCatatan: string | null;
  pph21: number;
  total: number;
  catatan: string | null;
  dibuatOleh: string;
  dibuatOlehNama: string | null;
  dibuatPada: string;
  /** the WIB date the slip was made */
  tanggal: string;
  status: StatusSlip;
  batalId: string | null;
  batalAlasan: string | null;
  batalOleh: string | null;
  batalOlehNama: string | null;
  batalPada: string | null;
  /** the payment (bayar_gaji); null while unpaid. A paid slip that was cancelled keeps them. */
  bayarMutasiUangId: string | null;
  bayarTempat: "kas" | "rekening" | null;
  bayarTanggal: string | null;
  bayarOleh: string | null;
  bayarOlehNama: string | null;
  bayarPersetujuanId: string | null;
  kop: KopSlip;
}

/** The status words of the screens. */
export const LABEL_STATUS_SLIP: Record<StatusSlip, string> = { belum_dibayar: "Belum dibayar", dibayar: "Dibayar", dibatalkan: "Dibatalkan" };
export const WARNA_STATUS_SLIP: Record<StatusSlip, "hijau" | "merah" | "kuning"> = { belum_dibayar: "kuning", dibayar: "hijau", dibatalkan: "merah" };
export const LABEL_TEMPAT_GAJI: Record<"kas" | "rekening", string> = { kas: "Kas kantor", rekening: "Rekening" };

const u = (v: unknown): string => String(normalUuid(v));
const uN = (v: unknown): string | null => (v === null || v === undefined || v === "" ? null : String(normalUuid(v)));
const uang = (v: unknown): number => (v === null || v === undefined || v === "" ? 0 : Number(v));
const teks = (v: unknown): string => (v === null || v === undefined ? "" : String(v));
const teksN = (v: unknown): string | null => (v === null || v === undefined || v === "" ? null : String(v));
const status = (v: unknown): StatusSlip => (v === "dibayar" || v === "dibatalkan" ? v : "belum_dibayar");

export function keKaryawan(r: R): Karyawan {
  return {
    id: u(r.id), nama: teks(r.nama), jabatan: teksN(r.jabatan), tanggalMasuk: teks(r.tanggalMasuk), gajiPokok: uang(r.gajiPokok),
    uangHadirPerHari: uang(r.uangHadirPerHari), aktif: r.aktif === true, catatan: teksN(r.catatan), dibuatPada: teks(r.dibuatPada),
    diubahPada: teks(r.diubahPada), diubahOleh: teks(r.diubahOleh),
  };
}

export function keSlipGaji(r: R): SlipGaji {
  return {
    id: u(r.id), tokoId: u(r.tokoId), karyawanId: u(r.karyawanId), karyawanNama: teks(r.karyawanNama), karyawanJabatan: teksN(r.karyawanJabatan),
    nomor: teks(r.nomor), periode: teks(r.periode), hariKerja: uang(r.hariKerja), hariHadir: uang(r.hariHadir), gajiPokok: uang(r.gajiPokok),
    uangHadirPerHari: uang(r.uangHadirPerHari), uangKehadiran: uang(r.uangKehadiran), insentif: uang(r.insentif), tambahan: uang(r.tambahan),
    tambahanCatatan: teksN(r.tambahanCatatan), potongan: uang(r.potongan), potonganCatatan: teksN(r.potonganCatatan), pph21: uang(r.pph21),
    total: uang(r.total), catatan: teksN(r.catatan), dibuatOleh: teks(r.dibuatOleh), dibuatOlehNama: teksN(r.dibuatOlehNama), dibuatPada: teks(r.dibuatPada),
    tanggal: teks(r.tanggal), status: status(r.status), batalId: uN(r.batalId), batalAlasan: teksN(r.batalAlasan), batalOleh: teksN(r.batalOleh),
    batalOlehNama: teksN(r.batalOlehNama), batalPada: teksN(r.batalPada), bayarMutasiUangId: uN(r.bayarMutasiUangId),
    bayarTempat: r.bayarTempat === "kas" || r.bayarTempat === "rekening" ? r.bayarTempat : null, bayarTanggal: teksN(r.bayarTanggal),
    bayarOleh: teksN(r.bayarOleh), bayarOlehNama: teksN(r.bayarOlehNama), bayarPersetujuanId: uN(r.bayarPersetujuanId),
    kop: { namaNota: teks(r.tokoNamaNota), alamat: teksN(r.tokoAlamat), telepon: teksN(r.tokoTelepon), npwp: teksN(r.tokoNpwp) },
  };
}

/** Who may open "Karyawan" and "Gaji karyawan" (class penggajian, decision 372): the owner, and ANY admin of the store (no admin_penuh). */
export const bolehPenggajian = (k: { peran: string } | null | undefined): boolean => k?.peran === "pemilik" || k?.peran === "admin";

// ------------------------------------------------------------------------------------------------ periods

/** The first payroll period (0475: a periode before it is MUATAN_TIDAK_VALID {kolom: 'periode'}). */
export const PERIODE_AWAL = "2026-12";
const PERIODE = /^[0-9]{4}-(0[1-9]|1[0-2])$/;
const NAMA_BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

/** The period of a WIB date (YYYY-MM-DD). */
export const periodeDari = (tanggal: string): string => tanggal.slice(0, 7);
/** The month after `p` ('YYYY-MM'). */
export function periodeBerikut(p: string): string {
  const t = Number(p.slice(0, 4));
  const b = Number(p.slice(5, 7));
  return b === 12 ? `${t + 1}-01` : `${t}-${String(b + 1).padStart(2, "0")}`;
}
/** The last period a slip may be made for: the month after today's (0475). */
export const periodeAkhir = (hariIni: string): string => periodeBerikut(periodeDari(hariIni));
/** May a slip be made for this period today (0475's check: 'YYYY-MM', from PERIODE_AWAL to the month after today's)? */
export const periodeBoleh = (p: string, hariIni: string): boolean => PERIODE.test(p) && p >= PERIODE_AWAL && p <= periodeAkhir(hariIni);
/** "Desember 2026". */
export function namaPeriode(p: string): string {
  if (!PERIODE.test(p)) return p;
  return `${NAMA_BULAN[Number(p.slice(5, 7)) - 1]} ${p.slice(0, 4)}`;
}

// ------------------------------------------------------------------------------------------------ the employee form

/** "Tambah karyawan" / "Ubah karyawan": id null adds one. Money in whole rupiah; tanggalMasuk YYYY-MM-DD. */
export interface FormKaryawan {
  id: string | null;
  nama: string;
  jabatan: string;
  tanggalMasuk: string;
  gajiPokok: number;
  uangHadirPerHari: number;
  aktif: boolean;
  catatan: string;
}
export const formKaryawanKosong = (hariIni: string): FormKaryawan =>
  ({ id: null, nama: "", jabatan: "", tanggalMasuk: hariIni, gajiPokok: 0, uangHadirPerHari: 0, aktif: true, catatan: "" });
export const formKaryawanDari = (k: Karyawan): FormKaryawan => ({
  id: k.id, nama: k.nama, jabatan: k.jabatan ?? "", tanggalMasuk: k.tanggalMasuk, gajiPokok: k.gajiPokok, uangHadirPerHari: k.uangHadirPerHari,
  aktif: k.aktif, catatan: k.catatan ?? "",
});
const TANGGAL = /^(\d{4})-(\d{2})-(\d{2})$/;
const tanggalSah = (t: string): boolean => {
  const x = TANGGAL.exec(t);
  if (!x) return false;
  const d = new Date(Date.UTC(Number(x[1]), Number(x[2]) - 1, Number(x[3])));
  return d.getUTCFullYear() === Number(x[1]) && d.getUTCMonth() === Number(x[2]) - 1 && d.getUTCDate() === Number(x[3]);
};
const MAKS_UANG = 9_000_000_000_000;

type HasilMuatan = { ok: true; muatan: R } | { ok: false; pesan: string };

/** simpan_karyawan {versi, karyawan: {id?, nama, jabatan, tanggal_masuk, gaji_pokok, uang_hadir_per_hari, aktif, catatan}}: the whole form, so an
 *  emptied jabatan or catatan is sent as null (cleared). Deterministic, no undefined key. */
export function muatanKaryawan(f: FormKaryawan): HasilMuatan {
  if (!f.nama.trim()) return { ok: false, pesan: "Isi nama karyawan." };
  if (!tanggalSah(f.tanggalMasuk)) return { ok: false, pesan: "Isi tanggal masuk." };
  if (f.gajiPokok > MAKS_UANG || f.uangHadirPerHari > MAKS_UANG) return { ok: false, pesan: "Jumlah terlalu besar." };
  return {
    ok: true,
    muatan: {
      versi: 1,
      karyawan: {
        ...(f.id ? { id: f.id } : {}), nama: f.nama.trim(), jabatan: f.jabatan.trim() || null, tanggal_masuk: f.tanggalMasuk, gaji_pokok: f.gajiPokok,
        uang_hadir_per_hari: f.uangHadirPerHari, aktif: f.aktif, catatan: f.catatan.trim() || null,
      },
    },
  };
}
/** The active switch: simpan_karyawan with the id and `aktif` only (every other value is kept by the database). */
export const muatanAktifKaryawan = (id: string, aktif: boolean): R => ({ versi: 1, karyawan: { id, aktif } });

// ------------------------------------------------------------------------------------------------ the slip form and its total

/** "Buat slip": the days as typed (digits), the amounts in whole rupiah (pre-filled from the employee, may be typed: a part month). */
export interface FormSlip {
  karyawanId: string;
  periode: string;
  hariKerja: string;
  hariHadir: string;
  gajiPokok: number;
  uangHadirPerHari: number;
  insentif: number;
  tambahan: number;
  tambahanCatatan: string;
  potongan: number;
  potonganCatatan: string;
  pph21: number;
  catatan: string;
}
/** The form pre-filled from the employee: its gaji_pokok and uang_hadir_per_hari; the days are typed; PPh 21 0 (typed, decision 374). */
export const formSlipDari = (k: Pick<Karyawan, "id" | "gajiPokok" | "uangHadirPerHari">, periode: string): FormSlip => ({
  karyawanId: k.id, periode, hariKerja: "", hariHadir: "", gajiPokok: k.gajiPokok, uangHadirPerHari: k.uangHadirPerHari, insentif: 0, tambahan: 0,
  tambahanCatatan: "", potongan: 0, potonganCatatan: "", pph21: 0, catatan: "",
});

const hari = (s: string): bigint | null => (/^\d{1,2}$/.test(s.trim()) ? BigInt(s.trim()) : null);
/** The slip's amounts as the database computes them, in BigInt (an empty or invalid day count counts as 0 here; the payload refuses it). */
export function hitungSlip(f: Pick<FormSlip, "hariHadir" | "gajiPokok" | "uangHadirPerHari" | "insentif" | "tambahan" | "potongan" | "pph21">): { uangKehadiran: bigint; total: bigint } {
  const uangKehadiran = (hari(f.hariHadir) ?? 0n) * BigInt(f.uangHadirPerHari);
  const total = BigInt(f.gajiPokok) + uangKehadiran + BigInt(f.insentif) + BigInt(f.tambahan) - BigInt(f.potongan) - BigInt(f.pph21);
  return { uangKehadiran, total };
}

/**
 * simpan_slip_gaji {versi, karyawan_id, periode, hari_kerja, hari_hadir, gaji_pokok, uang_hadir_per_hari, insentif, tambahan, tambahan_catatan,
 * potongan, potongan_catatan, pph21, catatan, total_tampil}: the checks of 0475 the screen can make before sending (days, the notes of tambahan
 * and potongan, a total not below 0); total_tampil = the total shown (the database computes it again). Deterministic, no undefined key.
 */
export function muatanSlip(f: FormSlip): HasilMuatan {
  const kerja = hari(f.hariKerja);
  const hadir = hari(f.hariHadir);
  if (kerja === null || kerja > 31n) return { ok: false, pesan: "Hari kerja 0 sampai 31." };
  if (hadir === null || hadir > kerja) return { ok: false, pesan: "Hari hadir 0 sampai hari kerja." };
  for (const n of [f.gajiPokok, f.uangHadirPerHari, f.insentif, f.tambahan, f.potongan, f.pph21]) {
    if (!Number.isSafeInteger(n) || n < 0 || n > MAKS_UANG) return { ok: false, pesan: "Jumlah terlalu besar." };
  }
  if (f.tambahan > 0 && !f.tambahanCatatan.trim()) return { ok: false, pesan: "Isi keterangan tambahan." };
  if (f.potongan > 0 && !f.potonganCatatan.trim()) return { ok: false, pesan: "Isi keterangan potongan." };
  const { total } = hitungSlip(f);
  if (total < 0n) return { ok: false, pesan: "Total gaji tidak boleh minus." };
  if (total > BigInt(MAKS_UANG)) return { ok: false, pesan: "Total gaji terlalu besar." };
  return {
    ok: true,
    muatan: {
      versi: 1, karyawan_id: f.karyawanId, periode: f.periode, hari_kerja: Number(kerja), hari_hadir: Number(hadir), gaji_pokok: f.gajiPokok,
      uang_hadir_per_hari: f.uangHadirPerHari, insentif: f.insentif, tambahan: f.tambahan, tambahan_catatan: f.tambahanCatatan.trim() || null,
      potongan: f.potongan, potongan_catatan: f.potonganCatatan.trim() || null, pph21: f.pph21, catatan: f.catatan.trim() || null,
      total_tampil: Number(total),
    },
  };
}
/** batalkan_slip_gaji {versi, slip_id, alasan, sudah_dibayar}. `sudahDibayar`: the status the dialog showed (decision 382: a slip paid
 *  meanwhile is refused SLIP_GAJI_SUDAH_DIBAYAR, never reversed unseen). */
export const muatanBatalSlip = (slipId: string, alasan: string, sudahDibayar: boolean): R =>
  ({ versi: 1, slip_id: slipId, alasan: alasan.trim(), sudah_dibayar: sudahDibayar });
/** bayar_gaji {versi, slip_ids, tempat, persetujuan_id?} (the admin's approval of kind 'gaji' binds the payload without versi and persetujuan_id). */
export const muatanBayarGaji = (slipIds: string[], tempat: "kas" | "rekening", persetujuanId: string | null = null): R =>
  ({ versi: 1, slip_ids: [...slipIds], tempat, ...(persetujuanId ? { persetujuan_id: persetujuanId } : {}) });

/** The most slips one bayar_gaji takes (0475 _m_slip_ids). */
export const BATAS_SLIP_BAYAR = 200;
/** May this slip be ticked in "Bayar gaji" (0475 _jumlah_slip_bayar): unpaid, not cancelled, its total above 0. */
export const slipBisaDibayar = (s: Pick<SlipGaji, "status" | "total">): boolean => s.status === "belum_dibayar" && s.total > 0;
/** The sum of slips' totals (whole rupiah; at most 200 x 9e12, inside 2^53). */
export const jumlahSlip = (slip: readonly Pick<SlipGaji, "total">[]): number => slip.reduce((a, s) => a + s.total, 0);
/** "Gaji Desember 2026 · 2 slip · Rp 7.300.000 · Kas kantor": the label of a payment, also the keterangan of the admin's approval dialog. */
export const keteranganBayarGaji = (periode: string, n: number, total: number, tempat: "kas" | "rekening"): string =>
  `Gaji ${namaPeriode(periode)} · ${n} slip · ${rupiah(total)} · ${LABEL_TEMPAT_GAJI[tempat]}`;
/** An admin's bayar_gaji without an approval (0475 step 7): MUATAN_TIDAK_VALID {kolom: 'persetujuan_id', jumlah}; the screen asks the owner. */
export const perluPersetujuanGaji = (j: { kode?: string | null; rincian?: Record<string, unknown> | null }): boolean =>
  j.kode === "MUATAN_TIDAK_VALID" && j.rincian?.kolom === "persetujuan_id";

/** May the caller cancel this slip (decisions 375, 380)? Unpaid: the owner or the admin; paid: the owner only; a cancelled one never. */
export const bolehBatalSlip = (s: Pick<SlipGaji, "status">, peran: string): boolean =>
  s.status === "belum_dibayar" ? peran === "pemilik" || peran === "admin" : s.status === "dibayar" && peran === "pemilik";

/** The employee's active slip of the period (not cancelled; at most one, decision 374). */
export const slipAktif = (slip: readonly SlipGaji[], karyawanId: string): SlipGaji | null =>
  slip.find((s) => s.karyawanId === karyawanId && s.status !== "dibatalkan") ?? null;

/** "12-12-2026 · Kas kantor": the payment line of a paid slip. */
export const keteranganBayar = (s: Pick<SlipGaji, "bayarTanggal" | "bayarTempat">): string =>
  [s.bayarTanggal ? tanggalTampil(s.bayarTanggal) : null, s.bayarTempat ? LABEL_TEMPAT_GAJI[s.bayarTempat] : null].filter(Boolean).join(" · ");

/** The heading of a payroll refusal where the code alone says too little (the rest: PESAN_KODE's text). */
export function judulTolakGaji(j: { aksi?: string; kode: string; rincian?: unknown } | null): string | undefined {
  const r = (j?.rincian ?? {}) as Record<string, unknown>;
  // decision 382: the cancel dialog showed the slip unpaid, but it was paid meanwhile
  if (j?.kode === "SLIP_GAJI_SUDAH_DIBAYAR" && j.aksi === "batalkan_slip_gaji") return "Slip ini baru saja dibayar. Periksa lagi sebelum membatalkan.";
  if (j?.kode === "MUATAN_TIDAK_VALID") {
    if (r.kolom === "periode") return "Periode slip tidak boleh: mulai Desember 2026 sampai bulan depan.";
    if (r.kolom === "total") return "Total gaji tidak boleh minus.";
    if (r.kolom === "hari_hadir") return "Hari hadir 0 sampai hari kerja.";
  }
  if (j?.kode === "ALASAN_WAJIB") {
    if (r.kolom === "tambahan_catatan") return "Isi keterangan tambahan.";
    if (r.kolom === "potongan_catatan") return "Isi keterangan potongan.";
    if (r.kolom === "alasan") return "Alasan wajib diisi";
  }
  if (j?.kode === "MUATAN_TIDAK_VALID" && r.kolom === "slip_ids" && r.total !== undefined) return "Slip dengan total 0 tidak dibayar.";
  if (j?.kode === "PERAN_TIDAK_BOLEH" && r.status === "dibayar") return "Slip yang sudah dibayar hanya bisa dibatalkan pemilik.";
  if (j?.kode === "SALDO_KAS_KURANG" && typeof r.saldo === "number" && typeof r.jumlah === "number") {
    return `Saldo kas kantor tidak cukup: ada ${rupiah(r.saldo)}, gaji ${rupiah(r.jumlah)}.`;
  }
  return undefined;
}
