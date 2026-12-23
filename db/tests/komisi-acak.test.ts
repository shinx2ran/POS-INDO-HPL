// The commission "bug killer": a seeded random run of the REAL actions against an independent model (docs/PLAN.md
// "Projects and commissions", spec revisions 3.52 to 3.54, decisions 383-414). Every step draws an action with a mostly
// valid payload (some with one fault), the model says what must happen (ok, or which refusal code), the action runs, and
// the two are compared; every PERIKSA_TIAP steps and at the end the whole database is compared with the model.
//
// The model is written from the design text and computes with BigInt by itself: it never calls packages/hitung or a SQL
// helper to get an expected value. It is a second opinion; when the two disagree, one of them is wrong: read the design.
//
//   npx vitest run --project db db/tests/komisi-acak.test.ts                    the default seeds (part of test:db)
//   KOMISI_ACAK_BENIH=7,8 KOMISI_ACAK_LANGKAH=800 npx vitest run ... --silent=false      a longer hunt
// A failure prints the seed, the step and the last steps with their payloads. The same seed always draws the same
// steps (only ids differ), whatever the number of steps, so KOMISI_ACAK_LANGKAH=<step> replays it up to the failure.
//
// Covered: simpan_nota, simpan_keranjang, koreksi_nota and batalkan_nota with their approvals, terima_pembayaran_tempo,
// bayar_komisi, batalkan_bayar_komisi, simpan_proyek, catat_kas_masuk, catat_kas_keluar, pindah_uang, the drawer
// (buka / tutup, past day, automatic close), tax rows, prices, tiers, inactive recipients, identity, a recipient who is a
// business, edits of a recipient by a cashier, the warning of an overpaid commission, replays, wrong users.
// Not covered: two requests at the same time (komisi-bayar.test.ts), paper notas, faktur pajak, twin items (kembaran),
// the PPN split of a nota, the value of the stock. Every name here is invented.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import {
  ADMIN, BRG, CV, type Jawaban, KASIR, KONSULTAN, LUAR, PEMILIK, PLG1, SENIOR, SJ, TOKO2, UMUM, W0, aksi, aksiOk, isiUji, kunciBaru,
} from "./isi-uji.ts";
import { isiStok } from "./jual-bantu.ts";
import { bacaView } from "./saldo-bantu.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

const BENIH_BAWAAN = [383, 389, 391, 399, 2027];
const LANGKAH_BAWAAN = 320;
const PERIKSA_TIAP = 20;
const BENIH = (process.env.KOMISI_ACAK_BENIH ?? "").split(",").map((x) => x.trim()).filter(Boolean).map(Number);
const LANGKAH = Number(process.env.KOMISI_ACAK_LANGKAH ?? "") || LANGKAH_BAWAAN;
const KASIR_DUA = "uid-kasir-dua-acak";
const TOKO = [CV, TOKO2];
/** 2027-01-31 08:00 WIB: the CV sells, store 2 does not until the next day (mulai_jual and its tax row 2027-02-01). */
const MULAI = Date.parse("2027-01-31T01:00:00.000Z");
const WIB = 7 * 3600_000, HARI = 86400_000;
const MULAI_JUAL: Record<string, string> = { [CV]: "2026-12-01", [TOKO2]: "2027-02-01" };
const BATAS_KAS_KELUAR = 500_000n, BATAS_ONGKIR = 500_000n;
const TINGKAT = ["standar", "tukang", "langganan"] as const;
type Tingkat = (typeof TINGKAT)[number];

// ------------------------------------------------------------------------------------------- numbers and chance

/** a / b rounded half up, a >= 0, b > 0 (spec 3.2 bagi_bulat). */
const bb = (a: bigint, b: bigint): bigint => (2n * a + b) / (2n * b);
const maks = (a: bigint, b: bigint) => (a > b ? a : b);
const min = (a: bigint, b: bigint) => (a < b ? a : b);
/** "2.5" -> 2500 (thousandths). */
const milli = (qty: string): bigint => {
  const [i, d = ""] = qty.split(".");
  return BigInt(i!) * 1000n + BigInt((d + "000").slice(0, 3));
};
const tanggalWib = (ms: number) => new Date(ms + WIB).toISOString().slice(0, 10);
const tambahHari = (tanggal: string, n: number) => new Date(Date.parse(`${tanggal}T00:00:00Z`) + n * HARI).toISOString().slice(0, 10);

/** A seeded source of chance (mulberry32); never Math.random, so a seed always draws the same run. */
class Acak {
  private s: number;
  constructor(benih: number) { this.s = benih >>> 0; }
  angka(): number {
    this.s = (this.s + 0x6d2b79f5) | 0;
    let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(a: number, b: number): number { return a + Math.floor(this.angka() * (b - a + 1)); }
  uang(a: bigint, b: bigint): bigint { return BigInt(this.int(Number(a), Number(b))); }
  peluang(p: number): boolean { return this.angka() < p; }
  pilih<T>(x: readonly T[]): T { return x[this.int(0, x.length - 1)]!; }
  bobot<T>(x: readonly (readonly [T, number])[]): T {
    let r = this.angka() * x.reduce((s, y) => s + y[1], 0);
    for (const [v, w] of x) if ((r -= w) < 0) return v;
    return x.at(-1)![0];
  }
}

// --------------------------------------------------------------------------------------------- the model's state

interface Satuan { id: string; isi: bigint; harga: Record<Tingkat, bigint | null> }
interface Barang { nama: string; id: string; toko: string; pecahan: boolean; satuan: Satuan[]; stok: bigint }
interface Syarat { tingkat: Tingkat; tempo: boolean; limit: bigint; hari: number }
interface Orang {
  nama: string; id: string; internal: boolean; aktif: boolean; badan: boolean;
  identitas: { jenis: string; nomor: string } | null; syarat: Record<string, Syarat | undefined>;
}
interface Proyek { id: string; nama: string; tukang: string; aktif: boolean }
interface Pajak {
  berlaku: string; urut: number; pkp: boolean; aturan: "urutan_coretax" | "urutan_brief"; penuh: boolean; dasar: bigint; tarif: bigint;
}
interface Sesi {
  id: string; toko: string; tanggal: string; modal: bigint; isi: bigint;
  tutup: { seharusnya: bigint; dihitung: bigint | null } | null;
}
interface Nota {
  id: string; toko: string; tanggal: string; total: bigint; dibayar: bigint; tempo: bigint; lunas: bigint; jatuhTempo: string | null;
  pelanggan: string; penerima: string | null; komisi: bigint | null; proyek: string | null; keranjang: string | null;
  akhir: "diganti" | "dibatalkan" | null; tanggalAkhir: string | null; stok: [Barang, bigint][]; muatan: J;
  /** The nota a Koreksi replaced with this one. */
  menggantikan: Nota | null;
  /** The instant it was saved (ms). */
  dibuat: number;
}
interface Bayar {
  id: string; toko: string; penerima: string; tanggal: string; bruto: bigint; pph21: bigint; neto: bigint; tempat: string; nota: string | null;
  dasar: bigint; tarif: bigint; identitas: string | null; batal: boolean; dibuat: number;
}
interface Setuju {
  id: string; toko: string; jenis: "koreksi" | "batalkan"; nota: string; putusan: string | null; terpakai: boolean; sampai: number;
  banding: bigint; tampil: bigint; kembali: bigint;
  /** [rev 3.56] The customer of the replacement a Koreksi was asked for (compared at use); unused for a cancellation. */
  pelanggan: string;
}
/** What the model expects: 'OK', or a refusal code with the rincian keys that must match. */
interface Harap { kode: string; rincian?: J }
const OK: Harap = { kode: "OK" };
const tolak = (kode: string, rincian?: J): Harap => ({ kode, rincian });
/** The nota the model expects a save to write. */
interface Rencana {
  total: bigint; komisi: bigint | null; penerima: string | null; proyek: string | null; pelanggan: string; jatuhTempo: string | null;
  tunai: bigint; transfer: bigint; tempo: bigint; pindahan: bigint; stok: [Barang, bigint][];
}
type HasilNota = { harap: Harap; rencana?: Rencana };
type CaraBayar = "tunai" | "transfer" | "tempo" | "campur" | "salah_campur";

const JUAL = ["kasir", "kasir_senior", "pemilik"];
const PERAN: Record<string, string[]> = {
  simpan_nota: JUAL, simpan_keranjang: JUAL, koreksi_nota: JUAL, batalkan_nota: JUAL, terima_pembayaran_tempo: JUAL, bayar_komisi: JUAL,
  simpan_proyek: JUAL, catat_kas_masuk: JUAL, catat_kas_keluar: JUAL, buka_sesi_kas: JUAL, tutup_sesi_kas: JUAL, pindah_uang: JUAL,
  simpan_pelanggan: JUAL, batalkan_bayar_komisi: ["pemilik"], tambah_pengaturan_pajak: ["pemilik"], ubah_harga: ["pemilik"], simpan_syarat_pelanggan: ["pemilik"],
};
const ANGGOTA: Record<string, Record<string, string>> = {
  [PEMILIK]: { [CV]: "pemilik", [TOKO2]: "pemilik" }, [KASIR]: { [CV]: "kasir", [TOKO2]: "kasir" }, [SENIOR]: { [CV]: "kasir_senior" },
  [KASIR_DUA]: { [TOKO2]: "kasir" }, [ADMIN]: { [CV]: "admin" }, [KONSULTAN]: { [CV]: "konsultan" }, [LUAR]: {},
};
const NAMA_PROYEK = ["Rumah Uji Kenanga", "Ruko Uji Mawar", "Gudang Uji Anggrek", "Kos Uji Melati"];

// ----------------------------------------------------------------------------------------------- one random run

class Dunia {
  readonly r: Acak;
  readonly hitungan = new Map<string, number>();
  private jam = MULAI;
  private barang: Barang[] = [];
  private orang: Orang[] = [];
  private proyek: Proyek[] = [];
  private pajak: Record<string, Pajak[]> = { [CV]: [], [TOKO2]: [] };
  private sesi: Sesi[] = [];
  private nota: Nota[] = [];
  private bayar: Bayar[] = [];
  private setuju: Setuju[] = [];
  private kas: Record<string, bigint> = { [CV]: 0n, [TOKO2]: 0n };
  private rekening: Record<string, bigint> = { [CV]: 0n, [TOKO2]: 0n };
  private riwayat: { uid: string; toko: string; nama: string; muatan: J; kunci: string; data: unknown; peringatan: unknown }[] = [];
  private jejak: string[] = [];
  private urut = 0;
  private langkah = 0;

  private readonly k: pg.Client;
  private readonly benih: number;
  constructor(k: pg.Client, benih: number) { this.k = k; this.benih = benih; this.r = new Acak(benih); }

  // ---- setup

  async siapkan(): Promise<void> {
    const { k } = this, o = { waktu: W0 };
    await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: KASIR, peran: "kasir" }, o);
    await aksiOk(k, PEMILIK, TOKO2, "simpan_pengguna", { versi: 1, uid: KASIR_DUA, nama: "Kasir Uji Dua" }, o);
    await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: KASIR_DUA, peran: "kasir" }, o);
    await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, bayar_campur_boleh: true }, o);
    await aksiOk(k, PEMILIK, TOKO2, "simpan_toko", { versi: 1, stok_minus: "blokir" }, o);
    const pajak = { urut: 0, aturan: "urutan_coretax" as const, penuh: false, dasar: 50n, tarif: 500n };
    this.pajak[CV]!.push({ ...pajak, berlaku: "2026-12-01", pkp: true });
    this.pajak[TOKO2]!.push({ ...pajak, berlaku: "2027-02-01", pkp: false });

    const h = (a: number, b: number | null, c: number | null) => ({ standar: BigInt(a), tukang: b === null ? null : BigInt(b),
      langganan: c === null ? null : BigInt(c) });
    const tanpa = { standar: null, tukang: null, langganan: null };
    const baru = async (toko: string, kode: string, satuan: string, harga: Record<Tingkat, bigint | null>): Promise<Barang> => {
      const b = await aksiOk(k, PEMILIK, toko, "simpan_barang", { versi: 1, barang: { id: null, kode, nama: `Barang ${kode}`,
        kategori: "Uji", satuan_dasar: satuan }, satuan: [{ satuan, isi: "1" }] }, o);
      const id = b.data.satuan[0].id as string;
      const isi = TINGKAT.filter((t) => harga[t] !== null).map((t) => ({ satuan_jual_id: id, tingkat: t, harga: Number(harga[t]) }));
      if (isi.length > 0) await aksiOk(k, PEMILIK, toko, "ubah_harga", { versi: 1, harga: isi }, o);
      return { nama: kode, id: b.data.barang.id, toko, pecahan: satuan === "meter", satuan: [{ id, isi: 1n, harga }], stok: 0n };
    };
    this.barang = [
      { nama: "triplek", id: BRG.trip, toko: CV, pecahan: false, stok: 0n, satuan: [
        { id: SJ.trip_lembar, isi: 1n, harga: h(120000, 115000, 112000) }, { id: SJ.trip_ikat, isi: 10n, harga: h(1150000, 1100000, 1080000) }] },
      { nama: "kabel", id: BRG.kabel, toko: CV, pecahan: true, stok: 0n, satuan: [
        { id: SJ.kabel_meter, isi: 1n, harga: h(9000, 8500, 8200) }, { id: SJ.kabel_rol, isi: 50n, harga: h(420000, 400000, 390000) }] },
      await baru(CV, "ACK-PAPAN", "lembar", h(73450, null, null)),       // one price: every tier falls back to Standar
      await baru(CV, "ACK-LEM", "kaleng", tanpa),                         // no price at all: sold at a manual price only
      { nama: "cat", id: BRG.cat, toko: TOKO2, pecahan: false, stok: 0n, satuan: [{ id: SJ.cat_kaleng, isi: 1n, harga: h(250000, 240000, 235000) }] },
      await baru(TOKO2, "ACK-SELANG", "meter", h(7350, 6990, null)),
    ];
    for (const [i, qty] of [[0, 300], [1, 900], [2, 25], [3, 10], [4, 60], [5, 400]] as const) await this.tambahStok(this.barang[i]!, qty);

    const orang = async (nama: string, x: J, syarat: Record<string, Syarat | undefined>, id?: string) => {
      id ??= (await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: `ACK-${this.orang.length}`, nama,
        jenis: "tukang", orang_badan: "orang_pribadi", ...x } }, o)).data.pelanggan.id as string;
      this.orang.push({ nama, id, internal: x.jenis === "internal", aktif: true, badan: false, syarat,
        identitas: x.nomor_identitas ? { jenis: x.jenis_identitas, nomor: x.nomor_identitas } : null });
      for (const toko of TOKO) if (syarat[toko] && id !== PLG1) await this.kirimSyarat(id, toko, syarat[toko]!, W0);
    };
    const t = (tingkat: Tingkat, limit = 0, hari = 0): Syarat => ({ tingkat, tempo: limit > 0, limit: BigInt(limit), hari });
    const nik = (n: number) => ({ jenis_identitas: "nik", nomor_identitas: `32010000000000${n}` });
    this.orang.push({ nama: "Umum", id: UMUM, internal: false, aktif: true, badan: false, identitas: null, syarat: {} });
    await orang("Tukang Akar", nik(11), { [CV]: t("tukang"), [TOKO2]: t("tukang") });
    await orang("Tukang Bambu", { jenis_identitas: "npwp", nomor_identitas: "0100000000000012" }, { [CV]: t("langganan") });
    await orang("Tukang Cemara", nik(13), {});                            // no terms at all: standar in both stores
    await orang("Tukang Damar", {}, { [CV]: t("tukang"), [TOKO2]: t("langganan") });          // no identity
    await orang("Pakai Sendiri", { jenis: "internal", ...nik(15) }, { [CV]: t("langganan") });
    await orang("Bengkel Uji Makmur", {}, { [CV]: t("tukang", 5000000, 30) }, PLG1);          // isi-uji's tempo customer
    await orang("Kontraktor Gaharu", nik(17), { [CV]: t("standar", 3000000, 1), [TOKO2]: t("langganan", 2000000, 2) });
  }

  private kirimSyarat(id: string, toko: string, s: Syarat, waktu: string) {
    return aksiOk(this.k, PEMILIK, toko, "simpan_syarat_pelanggan", this.muatanSyarat(id, s), { waktu });
  }
  private muatanSyarat(id: string, s: Syarat): J {
    return { versi: 1, pelanggan_id: id, tingkat_harga: s.tingkat, tempo_boleh: s.tempo, limit_tempo: Number(s.limit), lama_tempo_hari: s.hari || null };
  }
  private async tambahStok(b: Barang, qty: number, waktu?: string): Promise<void> {
    await isiStok(this.k, b.toko, b.id, String(qty), 5000, waktu);
    b.stok += BigInt(qty) * 1000n;
  }

  // ---- the rules, from the design text

  private get hariIni(): string { return tanggalWib(this.jam); }
  private org(id: string): Orang | undefined { return this.orang.find((x) => x.id === id); }
  private pajakPada(toko: string): Pajak | undefined {
    return this.pajak[toko]!.filter((p) => p.berlaku <= this.hariIni)
      .sort((a, b) => (a.berlaku === b.berlaku ? b.urut - a.urut : a.berlaku < b.berlaku ? 1 : -1))[0];
  }
  private sesiTerbuka(toko: string): Sesi | undefined { return this.sesi.find((s) => s.toko === toko && !s.tutup); }
  /** The drawer rule: today's open session, or why not. */
  private laci(toko: string): Harap {
    const s = this.sesiTerbuka(toko);
    return !s ? tolak("SESI_KAS_BELUM_DIBUKA") : s.tanggal < this.hariIni ? tolak("SESI_KAS_HARI_LALU", { tanggal: s.tanggal }) : OK;
  }
  private izin(uid: string, toko: string, nama: string): Harap {
    const peran = ANGGOTA[uid]![toko];
    return !peran ? tolak("BUKAN_ANGGOTA", { toko_id: toko }) : PERAN[nama]!.includes(peran) ? OK : tolak("PERAN_TIDAK_BOLEH", { peran });
  }
  /** Decision 389: accrued on the store's notas that have not ended, less the bruto paid and not cancelled. */
  private saldo(toko: string, penerima: string): bigint {
    return this.nota.reduce((s, n) => (n.toko === toko && n.penerima === penerima && !n.akhir ? s + n.komisi! : s), 0n)
      - this.bayar.reduce((s, b) => (b.toko === toko && b.penerima === penerima && !b.batal ? s + b.bruto : s), 0n);
  }
  /** Decision 400: what its recipient was paid, not cancelled, in the name of the nota or of one it replaced (a Koreksi carries it over). */
  private dibayarNota(n: Nota): bigint {
    let jumlah = 0n;
    for (let x: Nota | null = n; x; x = x.menggantikan) for (const b of this.bayar) if (b.nota === x.id && b.penerima === n.penerima && !b.batal) jumlah += b.bruto;
    return jumlah;
  }
  /** Decision 414: what he was paid from the balance (no nota named), not cancelled, in the store since the first nota of the chain was sold. */
  private dibayarSejak(n: Nota): bigint {
    let awal = n;
    while (awal.menggantikan) awal = awal.menggantikan;
    return this.bayar.reduce((s, b) => (b.toko === n.toko && b.penerima === n.penerima && b.nota === null && !b.batal && b.dibuat >= awal.dibuat ? s + b.bruto : s), 0n);
  }
  /** Decision 412: his newest payment in the store that is not cancelled. */
  private bayarAkhir(toko: string, penerima: string): Bayar | undefined {
    return this.bayar.filter((b) => b.toko === toko && b.penerima === penerima && !b.batal).at(-1);
  }
  /** Decision 403: after a nota that named a recipient has ended, the warning when he has been paid more than he has earned in the store. */
  private cekLebihBayar(nama: string, lama: Nota, j: Jawaban): void {
    const saldo = lama.penerima ? this.saldo(lama.toko, lama.penerima) : 0n, org = lama.penerima ? this.org(lama.penerima)!.nama : "";
    if (saldo < 0n) this.hitungan.set(`${nama}:lebih bayar`, (this.hitungan.get(`${nama}:lebih bayar`) ?? 0) + 1);
    expect(j.peringatan.filter((x) => x.kode === "KOMISI_LEBIH_BAYAR"), "KOMISI_LEBIH_BAYAR").toEqual(saldo >= 0n ? [] : [{ kode: "KOMISI_LEBIH_BAYAR",
      pesan: `Komisi ${org} sudah terbayar lebih Rp ${new Intl.NumberFormat("id-ID").format(-saldo)}. Kelebihannya dipotong dari komisi berikutnya.`,
      rincian: { penerima_id: lama.penerima, nama: org, lebih: Number(-saldo) } }]);
  }
  private tingkatDi(o: Orang, toko: string): Tingkat { return o.syarat[toko]?.tingkat ?? "standar"; }

  /**
   * Saving one nota (spec 5.3 steps 4-15). With `isi` the payload's computed figures (total_tampil, the payments, the
   * commission) are filled in on the way, as a device that knows every price would.
   */
  private nilaiNota(toko: string, n: J, o: { isi?: CaraBayar | true; koreksi?: { lama: Nota; selisih: J | null } } = {}): HasilNota {
    const gagal = (kode: string, rincian?: J): HasilNota => ({ harap: tolak(kode, rincian) });
    const hari = this.hariIni;
    if (hari < MULAI_JUAL[toko]!) return gagal("BELUM_MULAI_JUAL");
    const pj = this.pajakPada(toko);
    if (!pj) return gagal("PENGATURAN_PAJAK_TIDAK_ADA");
    const plg = this.org(n.pelanggan_id ?? UMUM);
    if (!plg) return gagal("PELANGGAN_TIDAK_DITEMUKAN");
    if (!plg.aktif) return gagal("PELANGGAN_NONAKTIF");
    const sendiri = this.tingkatDi(plg, toko), tingkat: Tingkat = n.tingkat_harga ?? sendiri;
    const harga = (s: Satuan, t: Tingkat) => s.harga[t] ?? s.harga.standar;

    // the lines
    const baris: { b: Barang; s: Satuan; qty: bigint; harga: bigint; manual: boolean; bruto: bigint; jumlah: bigint }[] = [];
    for (const [i, x] of (n.baris as J[]).entries()) {
      const b = this.barang.find((y) => y.id === x.barang_id)!, s = b.satuan.find((y) => y.id === x.satuan_jual_id)!, qty = milli(x.qty);
      if (b.toko !== toko) return gagal("BARANG_TOKO_LAIN", { baris: i + 1 });
      if (!b.pecahan && qty % 1000n !== 0n) return gagal("QTY_HARUS_BULAT", { baris: i + 1 });
      if (qty % 100n !== 0n) return gagal("QTY_PECAHAN_TIDAK_VALID", { baris: i + 1 });
      const h = x.harga_manual ? BigInt(x.harga_manual.harga) : harga(s, tingkat);
      if (h === null) return gagal("HARGA_TIDAK_ADA", { satuan_jual_id: s.id });
      const bruto = bb(qty * h, 1000n);
      baris.push({ b, s, qty, harga: h, manual: !!x.harga_manual, bruto, jumlah: bruto });
    }
    for (const [i, x] of baris.entries()) {
      if (!x.manual && x.harga < harga(x.s, sendiri)!) return gagal("TINGKAT_PERLU_PERSETUJUAN", { baris: i + 1 });
    }
    const subtotal = baris.reduce((s, x) => s + x.bruto, 0n);
    const diskon = BigInt(n.diskon_nota?.jumlah ?? 0), ongkir = BigInt(n.ongkir);
    if (diskon * 100n > 10n * subtotal) return gagal("DISKON_PERLU_PERSETUJUAN");
    if (ongkir > BATAS_ONGKIR) return gagal("ONGKIR_PERLU_PERSETUJUAN");
    // the discount shared by weight, the leftover on the largest line (3.4)
    if (diskon > 0n) {
      const besar = baris.reduce((m, x) => (x.bruto > m.bruto ? x : m));
      let sisa = diskon;
      for (const x of baris) { const d = (diskon * x.bruto) / subtotal; x.jumlah -= d; sisa -= d; }
      besar.jumlah -= sisa;
    }
    const total = subtotal - diskon + ongkir;
    if (o.isi) n.total_tampil = Number(total);
    if (BigInt(n.total_tampil) !== total) return gagal("HARGA_BERUBAH", { total: Number(total) });

    // the payments
    const byr: { metode: string; jumlah: bigint; uang: bigint | null }[] = [];
    if (o.koreksi) {
      const p = o.koreksi.lama.dibayar, s = o.koreksi.selisih;
      const arah = total > p ? "tambah" : p > total ? "kembali" : "nol";
      if (arah === "nol" ? s : !s || (arah === "kembali" && s.metode === "tempo")) return gagal("KOREKSI_SELISIH_TIDAK_VALID", { arah });
      if (min(p, total) > 0n) byr.push({ metode: "pindahan", jumlah: min(p, total), uang: null });
      if (arah === "tambah") byr.push({ metode: s!.metode, jumlah: total - p, uang: null });
    } else {
      if (o.isi && o.isi !== true) n.pembayaran = this.isiBayar(o.isi, total);
      for (const x of n.pembayaran as J[]) byr.push({ metode: x.metode, jumlah: BigInt(x.jumlah), uang: x.uang_diterima == null ? null : BigInt(x.uang_diterima) });
    }
    const cara = byr.filter((x) => x.metode !== "pindahan").map((x) => x.metode).sort().join("+");
    if (cara.includes("+") && (toko !== CV || cara !== "transfer+tunai")) return gagal("BAYAR_CAMPUR_BELUM");
    const dibayar = byr.reduce((s, x) => s + x.jumlah, 0n);
    if (dibayar !== total) return gagal("BAYAR_TIDAK_SAMA_TOTAL", { total: Number(total), dibayar: Number(dibayar) });
    const jum = (m: string) => byr.reduce((s, x) => (x.metode === m ? s + x.jumlah : s), 0n);
    for (const x of byr) {
      if (x.metode === "tunai") {
        if (x.uang !== null && x.uang < x.jumlah) return gagal("UANG_KURANG");
        const l = this.laci(toko);
        if (l !== OK) return { harap: l };
      } else if (x.metode === "tempo" && plg.id === UMUM) return gagal("TEMPO_PERLU_PELANGGAN");
    }
    const tempo = jum("tempo");
    let jatuhTempo: string | null = null;
    if (tempo > 0n) {
      const s = plg.syarat[toko];
      if (!s?.tempo) return gagal("TEMPO_TIDAK_DIIZINKAN");
      const utang = this.nota.filter((x) => x.toko === toko && x.pelanggan === plg.id && !x.akhir && x.tempo > x.lunas);
      const lewat = utang.reduce((a, x) => (x.jatuhTempo! < hari ? a + x.tempo - x.lunas : a), 0n);
      const saldo = utang.reduce((a, x) => (x === o.koreksi?.lama ? a : a + x.tempo - x.lunas), 0n);
      if (lewat > 0n) return gagal("TEMPO_JATUH_TEMPO", { saldo_lewat: Number(lewat) });
      if (saldo + tempo > s.limit) return gagal("TEMPO_LEWAT_LIMIT", { saldo: Number(saldo), jumlah: Number(tempo) });
      jatuhTempo = tambahHari(hari, s.hari);
    }

    // the project and the commission (decisions 383-388, 398)
    const pr = n.proyek_id ? this.proyek.find((x) => x.id === n.proyek_id) : undefined;
    if (n.proyek_id && !pr) return gagal("PROYEK_TIDAK_VALID", { proyek_id: n.proyek_id });
    let komisi: bigint | null = null, penerima: string | null = null;
    if (n.komisi) {
      const p = this.org(n.komisi.penerima_id);
      if (!p || !p.aktif || p.id === UMUM || p.internal || (pr && pr.tukang !== p.id)) {
        return gagal("KOMISI_PENERIMA_TIDAK_VALID", { penerima_id: n.komisi.penerima_id });
      }
      let selisih = 0n;
      for (const x of baris) {
        const h = harga(x.s, this.tingkatDi(p, toko));
        if (h !== null) selisih += x.jumlah - bb(x.qty * h, 1000n);
      }
      let hasil = selisih > 0n ? selisih : 0n;
      if (hasil > 0n && pj.pkp && !pj.penuh) {                            // the PPN in it stays with the store: 12 % of 11/12
        hasil = pj.aturan === "urutan_coretax" ? bb(hasil * 12n * 10000n, 12n * 10000n + 11n * 1200n)
          : hasil - bb(hasil * 11n * 1200n, 12n * 10000n + 11n * 1200n);
      }
      if (o.isi) n.komisi.jumlah = Number(hasil);
      if (BigInt(n.komisi.jumlah) !== hasil) return gagal("KOMISI_BERUBAH", { komisi: Number(hasil), selisih: Number(selisih) });
      if (hasil > 0n) { komisi = hasil; penerima = p.id; }
    }

    // the stock (store 2 refuses a sale below zero; a Koreksi has the old nota's stock back first)
    const stok = new Map<Barang, bigint>();
    for (const x of baris) stok.set(x.b, (stok.get(x.b) ?? 0n) + x.qty * x.s.isi);
    if (toko === TOKO2) {
      for (const [b, q] of stok) {
        const kembali = o.koreksi?.lama.stok.find((x) => x[0] === b)?.[1] ?? 0n;
        if (q > b.stok + kembali) return gagal("STOK_TIDAK_CUKUP");
      }
    }
    return { harap: OK, rencana: { total, komisi, penerima, proyek: pr?.id ?? null, pelanggan: plg.id, jatuhTempo, stok: [...stok],
      tunai: jum("tunai"), transfer: jum("transfer"), tempo, pindahan: jum("pindahan") } };
  }

  private isiBayar(cara: CaraBayar, total: bigint): J[] {
    const x = (metode: string, jumlah: bigint, uang: bigint | null = null) => ({ metode, jumlah: Number(jumlah),
      uang_diterima: uang === null ? null : Number(uang), referensi: null });
    if (cara === "campur" && total > 1n) return [x("tunai", total / 2n), x("transfer", total - total / 2n)];
    if (cara === "salah_campur" && total > 1n) return [x("tunai", total / 2n), x("tempo", total - total / 2n)];
    if (cara === "tunai" || cara === "campur" || cara === "salah_campur") return [x("tunai", total, total % 3n === 0n ? total + 50000n : null)];
    return [x(cara, total)];
  }

  /** The use of an approval by koreksi_nota or batalkan_nota (the owner decides every one, so never a self-approval). */
  private pakaiSetuju(id: string, toko: string, jenis: string, nota: Nota, nilai: bigint, kembali: bigint, totalBaru?: bigint, pelanggan?: string): Harap {
    const s = this.setuju.find((x) => x.id === id && x.toko === toko);
    if (!s) return tolak("PERSETUJUAN_TIDAK_DITEMUKAN");
    if (s.jenis !== jenis) return tolak("PERSETUJUAN_TIDAK_COCOK");
    if (!s.putusan) return tolak("PERSETUJUAN_BELUM_DIPUTUSKAN");
    if (s.putusan !== "disetujui") return tolak("PERSETUJUAN_DITOLAK");
    if (s.terpakai) return tolak("PERSETUJUAN_SUDAH_DIPAKAI");
    if (this.jam > s.sampai) return tolak("PERSETUJUAN_KEDALUWARSA");
    if (nilai > s.banding || s.nota !== nota.id || (totalBaru !== undefined && totalBaru < s.tampil) || kembali > s.kembali) return tolak("PERSETUJUAN_TIDAK_COCOK");
    if (pelanggan !== undefined && s.pelanggan !== pelanggan) return tolak("PERSETUJUAN_TIDAK_COCOK");   // [rev 3.56]
    return OK;
  }

  // ---- sending

  private maju(): void { this.jam += this.r.int(2, 25) * 1000; }
  private get waktu(): string { return new Date(this.jam).toISOString(); }

  /** Row counts and sums of everything the actions write, except the request record and the error log. */
  private async sidik(): Promise<J> {
    const jum: Record<string, string> = { nota: "sum(total)", baris_nota: "sum(jumlah)", pembayaran: "sum(jumlah)", kejadian_nota: "0",
      mutasi_uang: "sum(jumlah)", mutasi_stok: "sum(qty)", lapisan_stok: "sum(qty_sisa)", penyelesaian_stok: "0", bayar_komisi: "sum(bruto)",
      sesi_kas: "count(ditutup_pada)", proyek: "md5(string_agg(proyek::text, '' ORDER BY id))", permintaan_persetujuan: "0", log_audit: "0",
      pengaturan_pajak: "0", harga: "0", penghitung_nota: "sum(nomor_terakhir)", pindah_uang: "0", antrian_cetak: "0",
      pelanggan: "md5(string_agg(pelanggan::text, '' ORDER BY id))", syarat_pelanggan_toko: "md5(string_agg(syarat_pelanggan_toko::text, '' ORDER BY pelanggan_id, toko_id))" };
    return (await this.k.query(`SELECT ${Object.entries(jum).map(([t, s]) => `(SELECT count(*) || '/' || coalesce((${s})::text, '') FROM ${t}) AS ${t}`).join(", ")}`)).rows[0];
  }

  /** Sends one request at the model's time and compares the answer with what the model expects. */
  private async kirim(uid: string, toko: string, nama: string, muatan: J, harap: Harap, kunci = kunciBaru(), ulangan = false): Promise<Jawaban> {
    this.jejak.push(`#${this.langkah} ${this.waktu} ${uid} ${this.sebut(toko)} ${nama} -> expected ${harap.kode}${ulangan ? " (replay)" : ""}\n      ${this.sebut(JSON.stringify(muatan))}`);
    const tetap = harap !== OK || ulangan, sebelum = tetap ? await this.sidik() : null;
    const j = await aksi(this.k, uid, toko, nama, muatan, { waktu: this.waktu, kunci });
    this.jejak[this.jejak.length - 1] += `\n      = ${j.kode}${j.ok ? "" : ` ${this.sebut(JSON.stringify(j.rincian))}`}`;
    const label = `${nama}:${ulangan ? "ulangan" : j.kode}`;
    this.hitungan.set(label, (this.hitungan.get(label) ?? 0) + 1);
    expect({ ok: j.ok, kode: j.kode }, `${nama}: ${j.pesan}`).toEqual({ ok: harap === OK, kode: harap.kode });
    expect(j.ulangan).toBe(ulangan);
    if (harap.rincian) expect(j.rincian).toMatchObject(harap.rincian);
    if (sebelum) expect(await this.sidik(), `${nama} ${j.kode} must leave nothing behind`).toEqual(sebelum);
    if (j.ok && !ulangan) this.riwayat.push({ uid, toko, nama, muatan, kunci, data: j.data, peringatan: j.peringatan });
    return j;
  }

  /** Ids in a text replaced by the invented names, so a failure can be read. */
  private sebut(teks: string): string {
    const nama = new Map<string, string>([[CV, "CV"], [TOKO2, "TOKO2"]]);
    for (const o of this.orang) nama.set(o.id, `<${o.nama}>`);
    for (const p of this.proyek) nama.set(p.id, `<proyek ${p.nama}>`);
    for (const b of this.barang) { nama.set(b.id, `<${b.nama}>`); b.satuan.forEach((s) => nama.set(s.id, `<${b.nama} x${s.isi}>`)); }
    this.nota.forEach((n, i) => nama.set(n.id, `<nota ${i}>`));
    this.bayar.forEach((b, i) => nama.set(b.id, `<bayar ${i}>`));
    this.sesi.forEach((s, i) => nama.set(s.id, `<sesi ${i}>`));
    this.setuju.forEach((s, i) => nama.set(s.id, `<setuju ${i}>`));
    return teks.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (x) => nama.get(x) ?? x);
  }

  private tunai(toko: string, jumlah: bigint): void { if (jumlah !== 0n) this.sesiTerbuka(toko)!.isi += jumlah; }
  private uang(toko: string, tempat: string, jumlah: bigint): void {
    if (tempat === "laci") this.tunai(toko, jumlah);
    else if (tempat === "kas") this.kas[toko]! += jumlah;
    else this.rekening[toko]! += jumlah;
  }

  /** Books a nota the database saved, after comparing its answer with the plan. */
  private catatNota(toko: string, muatan: J, r: Rencana, j: J, keranjang: string | null = null): Nota {
    expect({ toko: j.toko_id, tanggal: j.tanggal, total: j.total, komisi: j.komisi, proyek: j.proyek_id, jatuh_tempo: j.jatuh_tempo }).toEqual({
      toko, tanggal: this.hariIni, total: Number(r.total), proyek: r.proyek, jatuh_tempo: r.jatuhTempo,
      komisi: r.penerima ? { penerima_id: r.penerima, jumlah: Number(r.komisi) } : null });
    for (const [b, q] of r.stok) b.stok -= q;
    this.tunai(toko, r.tunai);
    this.rekening[toko]! += r.transfer;
    const n: Nota = { id: j.id, toko, tanggal: this.hariIni, total: r.total, dibayar: r.tunai + r.transfer + r.pindahan, tempo: r.tempo, lunas: 0n,
      jatuhTempo: r.jatuhTempo, pelanggan: r.pelanggan, penerima: r.penerima, komisi: r.komisi, proyek: r.proyek, keranjang, akhir: null, tanggalAkhir: null,
      stok: r.stok, muatan, menggantikan: null, dibuat: this.jam };
    this.nota.push(n);
    return n;
  }
  private akhiri(n: Nota, jenis: "diganti" | "dibatalkan", kembali: bigint, metode: string | undefined): void {
    n.akhir = jenis;
    n.tanggalAkhir = this.hariIni;
    n.dibayar -= kembali;
    if (kembali > 0n) this.uang(n.toko, metode === "tunai" ? "laci" : "rekening", -kembali);
  }

  // ---- drawing payloads

  private toko(): string { return this.r.peluang(this.hariIni < MULAI_JUAL[TOKO2]! ? 0.85 : 0.55) ? CV : TOKO2; }
  /** Mostly someone who may; now and then anyone at all (another store's cashier, the admin, a stranger). */
  private siapa(toko: string, biasa = toko === CV ? [KASIR, KASIR, SENIOR, PEMILIK] : [KASIR, KASIR_DUA, PEMILIK]): string {
    return this.r.peluang(0.04) ? this.r.pilih([KASIR_DUA, SENIOR, ADMIN, KONSULTAN, LUAR]) : this.r.pilih(biasa);
  }
  private buatBaris(toko: string): J {
    const { r } = this, b = r.bobot(this.barang.filter((x) => x.toko === toko).map((x) => [x, x.nama === "ACK-LEM" ? 1 : 4] as const)), s = r.pilih(b.satuan);
    const qty = !b.pecahan ? String(r.int(1, s.isi > 1n ? 2 : 6)) : s.isi > 1n ? r.pilih(["0.1", "0.5", "1", "1.3"])
      : r.peluang(0.6) ? `${r.int(0, 30)}.${r.int(1, 9)}` : String(r.int(1, 40));
    const std = s.harga.standar;
    let manual: J | null = null;
    if (std === null ? r.peluang(0.95) : r.peluang(0.35)) {
      const h = std ?? 50000n;
      manual = { harga: Number(r.bobot([[h + r.uang(1n, h / 5n), 6], [h + r.uang(1n, 99n), 2], [h - r.uang(0n, h / 10n), 2]] as const)) };
    }
    return { barang_id: b.id, satuan_jual_id: s.id, qty, harga_manual: manual };
  }
  /** A payload without its computed figures (nilaiNota fills them). */
  private buatNota(toko: string, pelanggan?: string | null): J {
    const { r } = this;
    if (pelanggan === undefined) pelanggan = r.peluang(0.45) ? null : r.pilih(this.orang.slice(1)).id;
    const pr = this.proyek.length > 0 && r.peluang(0.4) ? r.pilih(this.proyek) : undefined;
    const penerima = r.bobot<string | null>([[pr?.tukang ?? r.pilih(this.orang.slice(1, 5)).id, 65], [null, 25],
      [r.pilih(this.orang).id, 6], [randomUUIDSemu(r), 1]]);
    return { versi: 1, jenis_nota: "eceran", pelanggan_id: pelanggan, tingkat_harga: r.peluang(0.08) ? r.pilih(TINGKAT) : null, persetujuan_tingkat_id: null,
      baris: Array.from({ length: r.int(1, r.peluang(0.2) ? 6 : 3) }, () => this.buatBaris(toko)),
      diskon_nota: r.peluang(0.3) ? { jumlah: r.bobot([[r.int(1, 999), 3], [r.int(1000, 9000), 4], [r.int(20000, 200000), 1]] as const), persetujuan_id: null } : null,
      ongkir: r.peluang(0.25) ? r.bobot([[r.int(1, 60) * 1000, 9], [500001, 1]] as const) : 0, persetujuan_ongkir_id: null,
      pembayaran: [{ metode: "transfer", jumlah: 1, uang_diterima: null, referensi: null }], persetujuan_tempo_id: null,
      komisi: penerima ? { penerima_id: penerima, jumlah: 0 } : null, total_tampil: 1, minta_cetak: false,
      ...(pr ? { proyek_id: pr.id } : r.peluang(0.02) ? { proyek_id: randomUUIDSemu(r) } : {}) };
  }
  private cara(n: J, toko: string): CaraBayar {
    const bon = this.orang.filter((o) => o.syarat[toko]?.tempo);          // a sale on terms: mostly to a customer who has them
    if (this.r.peluang(0.12) && bon.length > 0) { n.pelanggan_id = this.r.pilih(bon).id; return "tempo"; }
    return this.r.bobot<CaraBayar>([["tunai", 50], ["transfer", 30], ["tempo", 6], ["campur", 9], ["salah_campur", 2]]);
  }
  /** One wrong figure or line in a filled payload, as a stale or careless device would send. */
  private rusak(n: J, toko: string): void {
    const { r } = this, geser = r.pilih([-1, 1]), b = r.pilih(n.baris as J[]);
    r.bobot<() => void>([
      [() => { n.total_tampil = Math.max(0, n.total_tampil + geser); }, 3],
      [() => { if (n.komisi) n.komisi.jumlah = r.pilih([0, Math.max(0, n.komisi.jumlah + geser), n.komisi.jumlah + 5000]); }, 6],
      [() => { if (n.pembayaran) n.pembayaran[0].jumlah += 1; }, 1],
      [() => { if (n.pembayaran?.[0].metode === "tunai") n.pembayaran[0].uang_diterima = Math.max(0, n.pembayaran[0].jumlah - 1); }, 1],
      [() => { b.qty = r.pilih(["1.5", "2.05"]); }, 1],
      [() => { const x = r.pilih(this.barang.filter((y) => y.toko !== toko)); b.barang_id = x.id; b.satuan_jual_id = x.satuan[0]!.id; }, 1],
    ])();
  }

  // ---- the steps

  private async simpanNota(): Promise<void> {
    const toko = this.toko(), uid = this.siapa(toko), n = this.buatNota(toko), kunci = kunciBaru();
    this.nilaiNota(toko, n, { isi: this.cara(n, toko) });
    const benar = structuredClone(n);
    if (this.r.peluang(0.16)) this.rusak(n, toko);
    for (const m of [n, benar]) {
      const boleh = this.izin(uid, toko, "simpan_nota"), h = boleh === OK ? this.nilaiNota(toko, m) : { harap: boleh };
      const j = await this.kirim(uid, toko, "simpan_nota", m, h.harap, kunci);
      if (h.rencana) { this.catatNota(toko, m, h.rencana, j.data.nota); return; }
      if (!["HARGA_BERUBAH", "KOMISI_BERUBAH"].includes(h.harap.kode)) return;
      this.maju();                                                        // the device shows the new figure and sends the same key again
    }
  }

  private async simpanKeranjang(): Promise<void> {
    const { r } = this, plg = r.peluang(0.5) ? null : r.pilih(this.orang.slice(1)).id;
    const amplop = this.toko(), uid = this.siapa(amplop, [KASIR, KASIR, PEMILIK]);
    const lama = r.peluang(0.05) ? this.nota.find((n) => n.keranjang) : undefined, keranjang = lama?.keranjang ?? randomUUID();
    const bagian = TOKO.map((toko) => {
      const n = this.buatNota(toko, r.peluang(0.03) ? UMUM : plg);
      this.nilaiNota(toko, n, { isi: r.bobot<CaraBayar>([["tunai", 50], ["transfer", 40], ["tempo", 10]]) });
      if (r.peluang(0.07)) this.rusak(n, toko);
      return { toko, n };
    });
    let harap = this.izin(uid, amplop, "simpan_keranjang");
    for (const toko of TOKO) if (harap === OK) harap = this.izin(uid, toko, "simpan_keranjang");       // ascending toko_id
    if (harap === OK && (bagian[0]!.n.pelanggan_id ?? UMUM) !== (bagian[1]!.n.pelanggan_id ?? UMUM)) harap = tolak("KERANJANG_TIDAK_VALID", { sebab: "pelanggan_beda" });
    if (harap === OK && lama) harap = tolak("KERANJANG_TIDAK_VALID", { sebab: "sudah_disimpan" });
    const rencana: Rencana[] = [];
    for (const { toko, n } of bagian) {
      if (harap !== OK) break;
      const h = this.nilaiNota(toko, n);
      if (h.rencana) rencana.push(h.rencana);
      else harap = tolak(h.harap.kode, { ...h.harap.rincian, toko_id: toko });
    }
    const kirim = bagian.map(({ toko, n: { versi: _v, ...isi } }) => ({ toko_id: toko, ...isi }));
    if (r.peluang(0.5)) kirim.reverse();
    const j = await this.kirim(uid, amplop, "simpan_keranjang", { versi: 1, keranjang_id: keranjang, bagian: kirim }, harap);
    if (harap === OK) bagian.forEach(({ toko, n }, i) => this.catatNota(toko, n, rencana[i]!, j.data.nota[i], keranjang));
  }

  /** Asks and decides an approval through the actions; now and then it is refused, left open, or another one is used. */
  private async mintaSetuju(jenis: "koreksi" | "batalkan", n: Nota, tampil: bigint, pengganti?: J): Promise<string> {
    const { r } = this;
    if (this.setuju.length > 0 && r.peluang(0.07)) return r.pilih(this.setuju).id;
    // [rev 3.56] a Koreksi request names the replacement's customer (null is the walk-in customer); every fourth step leaves
    // the key out, and the approval is then for the old nota's own customer (no random draw: the runs keep their numbers)
    const sebut = pengganti !== undefined && this.langkah % 4 !== 0;
    const s: Setuju = { id: "", toko: n.toko, jenis, nota: n.id, putusan: r.bobot<string | null>([["disetujui", 94], ["ditolak", 3], [null, 3]]),
      terpakai: false, sampai: 0, banding: jenis === "koreksi" ? maks(n.total, tampil) : n.total, tampil,
      kembali: maks(0n, n.dibayar - (jenis === "koreksi" ? tampil : 0n)),
      pelanggan: (sebut ? pengganti!.pelanggan_id : n.muatan.pelanggan_id) ?? UMUM };
    this.maju();
    s.sampai = this.jam + 30 * 60_000;
    const m = await this.kirim(KASIR, n.toko, "minta_persetujuan", { versi: 1, jenis_aksi: jenis, nota_id: n.id, alasan: "Uji acak",
      rincian: jenis === "koreksi" ? { pengganti: { total_tampil: Number(tampil), ...(sebut ? { pelanggan_id: pengganti!.pelanggan_id ?? null } : {}) } } : {} }, OK);
    s.id = m.data.permintaan_persetujuan.id;
    this.setuju.push(s);
    if (s.putusan) {
      this.maju();
      await this.kirimPutusan(n.toko, s.id, s.putusan);
    }
    this.maju();
    return s.id;
  }
  private kirimPutusan(toko: string, id: string, keputusan: string) {
    return aksiOk(this.k, PEMILIK, toko, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan, cara: "pin_di_kasir", catatan: "Uji acak" }, { waktu: this.waktu });
  }

  /** A nota to act on: mostly a live one, now and then an ended one or one of the other store. */
  private pilihNota(toko: string, saring: (n: Nota) => boolean = () => true): Nota | undefined {
    const { r } = this, semua = this.nota.filter((n) => n.toko === toko && saring(n));
    const lunas = semua.filter((n) => !n.akhir && this.dibayarNota(n) > 0n);            // now and then one whose commission was paid
    const sendiri = lunas.length > 0 && r.peluang(0.25) ? lunas : semua;
    const kolam = r.bobot([[sendiri.filter((n) => !n.akhir), 90], [sendiri.filter((n) => n.akhir), 6], [this.nota.filter((n) => n.toko !== toko), 4]] as const);
    return kolam.length > 0 ? r.pilih(kolam) : undefined;
  }
  private bisaDiakhiri(n: Nota, toko: string): Harap {
    return n.toko !== toko ? tolak("NOTA_TIDAK_DITEMUKAN") : n.akhir ? tolak("NOTA_SUDAH_BERAKHIR") : OK;
  }

  private async koreksiNota(): Promise<void> {
    const { r } = this, toko = this.toko(), lama = this.pilihNota(toko), uid = this.siapa(toko);
    if (!lama) return;
    // the replacement: the old payload with something changed, or a new one
    let n = r.peluang(0.75) ? structuredClone(lama.muatan) : this.buatNota(toko);
    if (r.peluang(0.5)) n.baris[r.int(0, n.baris.length - 1)] = this.buatBaris(toko);
    if (n.baris.length > 1 && r.peluang(0.3)) n.baris.pop();
    if (r.peluang(this.dibayarNota(lama) > 0n ? 0.6 : 0.3)) n.komisi = r.peluang(0.4) ? null : { penerima_id: r.pilih(this.orang.slice(1, 5)).id, jumlah: 0 };
    if (r.peluang(0.2)) n.proyek_id = null;
    if (toko === lama.toko) this.nilaiNota(toko, n, { isi: true, koreksi: { lama, selisih: { metode: "transfer" } } });
    const tampil = BigInt(n.total_tampil), beda = tampil - lama.dibayar;
    let selisih: J | null = beda === 0n ? null : { metode: beda < 0n ? r.pilih(["tunai", "transfer"]) : lama.tempo > 0n ? "tempo" : r.pilih(["tunai", "transfer"]) };
    if (r.peluang(0.04)) selisih = selisih ? null : { metode: "tunai" };
    // fill once more: with the wrong selisih above the commission could not be reached
    if (toko === lama.toko && selisih) this.nilaiNota(toko, n, { isi: true, koreksi: { lama, selisih } });
    const setuju = lama.akhir || lama.toko !== toko || tampil < 1n ? randomUUIDSemu(r) : await this.mintaSetuju("koreksi", lama, tampil, n);
    if (r.peluang(0.08)) this.rusak(n, toko);
    ({ ...n } = n);
    delete n.versi; delete n.pembayaran;
    let harap = this.izin(uid, toko, "koreksi_nota");
    if (harap === OK) harap = this.bisaDiakhiri(lama, toko);
    let h: HasilNota = { harap };
    if (harap === OK) h = this.nilaiNota(toko, n, { koreksi: { lama, selisih } });
    const t = h.rencana?.total ?? 0n, kembali = maks(0n, lama.dibayar - t);
    if (h.rencana) {
      harap = this.pakaiSetuju(setuju, toko, "koreksi", lama, maks(lama.total, t), kembali, t, n.pelanggan_id ?? UMUM);
      if (harap === OK && kembali > 0n && selisih!.metode === "tunai") harap = this.laci(toko);
    } else harap = h.harap;
    const j = await this.kirim(uid, toko, "koreksi_nota", { versi: 1, nota_id: lama.id, alasan: "Koreksi uji acak", persetujuan_id: setuju,
      pengganti: n, selisih }, harap);
    if (harap !== OK) return;
    this.setuju.find((s) => s.id === setuju)!.terpakai = true;
    for (const [b, q] of lama.stok) b.stok += q;
    this.akhiri(lama, "diganti", kembali, selisih?.metode);
    this.catatNota(toko, { versi: 1, ...n, pembayaran: lama.muatan.pembayaran }, h.rencana!, j.data.nota_baru).menggantikan = lama;
    this.cekLebihBayar("koreksi_nota", lama, j);
    if (lama.penerima && h.rencana!.penerima !== lama.penerima && this.saldo(toko, lama.penerima) < 0n) this.hitungan.set("koreksi_nota:lebih bayar, penerima lain", 1);
  }

  private async batalkanNota(): Promise<void> {
    const { r } = this, toko = this.toko(), n = this.pilihNota(toko), uid = this.siapa(toko);
    if (!n) return;
    const setuju = n.akhir || n.toko !== toko ? randomUUIDSemu(r) : await this.mintaSetuju("batalkan", n, 0n);
    const kembali = n.dibayar, metode = r.pilih(["tunai", "transfer"]), isi = r.peluang(0.05) ? kembali === 0n : kembali > 0n;
    let harap = this.izin(uid, toko, "batalkan_nota");
    if (harap === OK) harap = this.bisaDiakhiri(n, toko);
    if (harap === OK && isi !== kembali > 0n) harap = kembali > 0n ? tolak("PENGEMBALIAN_WAJIB", { jumlah: Number(kembali) }) : tolak("MUATAN_TIDAK_VALID");
    if (harap === OK) harap = this.pakaiSetuju(setuju, toko, "batalkan", n, n.total, kembali);
    if (harap === OK && isi && metode === "tunai") harap = this.laci(toko);
    const j = await this.kirim(uid, toko, "batalkan_nota", { versi: 1, nota_id: n.id, alasan: "Batal uji acak", persetujuan_id: setuju,
      pengembalian: isi ? { metode } : null }, harap);
    if (harap !== OK) return;
    this.setuju.find((s) => s.id === setuju)!.terpakai = true;
    for (const [b, q] of n.stok) b.stok += q;
    this.akhiri(n, "dibatalkan", kembali, metode);
    this.cekLebihBayar("batalkan_nota", n, j);
  }

  private async pelunasan(): Promise<void> {
    const { r } = this, toko = this.toko(), n = this.pilihNota(toko, (x) => x.tempo > 0n), uid = this.siapa(toko);
    if (!n) return;
    const sisa = n.tempo - n.lunas, jumlah = maks(1n, r.bobot([[sisa, 6], [sisa / 2n, 3], [sisa + 1n, 1]] as const)), metode = r.pilih(["tunai", "transfer"]);
    let harap = this.izin(uid, toko, "terima_pembayaran_tempo");
    if (harap === OK && (n.toko !== toko || n.tempo === 0n)) harap = tolak("TAGIHAN_TIDAK_DITEMUKAN");
    if (harap === OK && n.akhir) harap = tolak("NOTA_SUDAH_BERAKHIR");
    if (harap === OK && sisa <= 0n) harap = tolak("TAGIHAN_SUDAH_LUNAS");
    if (harap === OK && jumlah > sisa) harap = tolak("BAYAR_LEBIH_DARI_SISA", { sisa: Number(sisa) });
    if (harap === OK && metode === "tunai") harap = this.laci(toko);
    await this.kirim(uid, toko, "terima_pembayaran_tempo", { versi: 1, nota_id: n.id, metode, jumlah: Number(jumlah) }, harap);
    if (harap !== OK) return;
    n.lunas += jumlah; n.dibayar += jumlah;
    this.uang(toko, metode === "tunai" ? "laci" : "rekening", jumlah);
  }

  /** bayar_komisi (4.10 "Komisi", decisions 389-391, 399-401, 413, 414). */
  private async bayarKomisi(): Promise<void> {
    const { r } = this, toko = this.toko(), hari = this.hariIni;
    const berhak = this.orang.filter((o) => this.saldo(toko, o.id) > 0n);
    const o = berhak.length > 0 && r.peluang(0.88) ? r.bobot(berhak.map((x) => [x, x.identitas ? 5 : 1] as const)) : r.pilih(this.orang), id = r.peluang(0.01) ? randomUUIDSemu(r) : o.id;
    const saldo = this.saldo(toko, id);
    const tempat = r.bobot([["laci", 60], ["rekening", 22], ["kas", 18]] as const);
    const uid = r.peluang(0.94) ? (tempat === "laci" ? this.siapa(toko) : PEMILIK) : this.siapa(toko);
    const punya = this.nota.filter((n) => n.toko === toko && n.penerima === id);
    const kolam = r.bobot<Nota[] | null>([[null, 45], [punya.filter((n) => !n.akhir), 40], [punya.filter((n) => n.akhir), 7], [this.nota, 8]]);
    const nota = kolam && kolam.length > 0 ? r.pilih(kolam) : null;
    // decisions 400 and 414: a payment that names a nota is bounded by that nota too, less what was paid from the balance since it was sold
    const ruangNota = nota?.komisi ? nota.komisi - this.dibayarNota(nota) : saldo, ruang = nota?.komisi ? ruangNota - this.dibayarSejak(nota) : saldo;
    const batas = min(saldo, ruang);
    const bruto = r.bobot([[maks(1n, batas), 40], [r.uang(1n, maks(1n, batas)), 30], [r.uang(1n, 60n), o.identitas ? 6 : 40], [maks(1n, batas) + r.uang(1n, 500n), 12],
      [r.uang(1n, 30000n), 9], [maks(1n, saldo), nota ? 8 : 0], [0n, 1]] as const);
    const pj = this.pajakPada(toko), pph21 = pj ? bb(bruto * pj.dasar * pj.tarif, 1_000_000n) : 0n, neto = bruto - pph21;
    const tampil = r.peluang(0.05) ? neto + 1n : neto, org = this.org(id);
    // decision 413: the balance the screen showed: right, not sent, or wrong (often the one from before his newest payment)
    const akhir = this.bayarAkhir(toko, id);
    const saldoTampil = r.bobot<() => bigint | null | undefined>([[() => saldo, nota ? 40 : 90], [() => r.pilih([undefined, null]), nota ? 50 : 3],
      [() => r.pilih([saldo + (akhir?.bruto ?? 1n), saldo + (akhir?.bruto ?? 1n), saldo + 1n, saldo - 1n, 0n, -saldo]), 8]])();

    let harap = this.izin(uid, toko, "bayar_komisi");
    if (harap === OK && bruto === 0n) harap = tolak("MUATAN_TIDAK_VALID", { kolom: "bruto" });
    if (harap === OK && !nota && saldoTampil == null) harap = tolak("MUATAN_TIDAK_VALID", { kolom: "saldo_tampil" });
    if (harap === OK && tempat !== "laci" && ANGGOTA[uid]![toko] !== "pemilik") harap = tolak("PERAN_TIDAK_BOLEH", { kolom: "tempat" });
    if (harap === OK) harap = tempat === "laci" ? this.laci(toko) : hari < MULAI_JUAL[toko]! ? tolak("BELUM_MULAI_JUAL") : OK;
    if (harap === OK && (!org || org.id === UMUM)) harap = tolak("KOMISI_PENERIMA_TIDAK_VALID");
    if (harap === OK && org!.badan) harap = tolak("KOMISI_BADAN_DITAHAN", { penerima_id: id });              // decision 401
    if (harap === OK && nota && (nota.toko !== toko || nota.penerima !== id)) harap = tolak("NOTA_TIDAK_DITEMUKAN");
    if (harap === OK && nota?.akhir) harap = tolak("NOTA_SUDAH_BERAKHIR");
    if (harap === OK && !pj) harap = tolak("PENGATURAN_PAJAK_TIDAK_ADA");
    if (harap === OK && saldoTampil != null && saldoTampil !== saldo) {
      harap = tolak("KOMISI_SALDO_BERUBAH", { saldo: Number(saldo), terakhir_bayar_pada: akhir ? new Date(akhir.dibuat).toISOString() : null,
        terakhir_bayar_bruto: akhir ? Number(akhir.bruto) : null });
    }
    if (harap === OK && bruto > batas) {
      harap = tolak("KOMISI_MELEBIHI_SALDO", { saldo: Number(batas) });
      const sebab = bruto <= min(saldo, ruangNota) ? "bayar_komisi:batas sejak nota" : bruto <= saldo ? "bayar_komisi:batas nota" : null;
      if (sebab) this.hitungan.set(sebab, (this.hitungan.get(sebab) ?? 0) + 1);
    }
    if (harap === OK && pj!.dasar > 0n && pj!.tarif > 0n && !org!.identitas) harap = tolak("KOMISI_PERLU_IDENTITAS");
    if (harap === OK && neto < 1n) harap = tolak("KOMISI_TIDAK_VALID");
    if (harap === OK && tampil !== neto) harap = tolak("KOMISI_BERUBAH", { bruto: Number(bruto), pph21: Number(pph21), neto: Number(neto) });
    if (harap === OK && tempat === "kas" && this.kas[toko]! < neto) harap = tolak("SALDO_KAS_KURANG", { saldo: Number(this.kas[toko]) });
    const j = await this.kirim(uid, toko, "bayar_komisi", { versi: 1, penerima_id: id, bruto: Number(bruto), tempat, nota_id: nota?.id ?? null,
      catatan: null, neto_tampil: Number(tampil), ...(saldoTampil === undefined ? {} : { saldo_tampil: saldoTampil === null ? null : Number(saldoTampil) }) }, harap);
    if (harap !== OK) return;
    const sesi = tempat === "laci" ? this.sesiTerbuka(toko)!.id : null;
    expect(j.data.saldo).toBe(Number(saldo - bruto));
    expect(j.data.bayar_komisi).toMatchObject({ toko_id: toko, penerima_id: id, tanggal: hari, bruto: Number(bruto), pph21: Number(pph21),
      neto: Number(neto), tempat, sesi_kas_id: sesi, nota_id: nota?.id ?? null });
    expect(j.data.mutasi_uang).toMatchObject({ toko_id: toko, jenis: "komisi_dibayar", jumlah: -Number(neto), tempat, sesi_kas_id: sesi });
    this.uang(toko, tempat, -neto);
    this.bayar.push({ id: j.data.bayar_komisi.id, toko, penerima: id, tanggal: hari, bruto, pph21, neto, tempat, nota: nota?.id ?? null,
      dasar: pj!.dasar, tarif: pj!.tarif, identitas: org!.identitas?.nomor ?? null, batal: false, dibuat: this.jam });
  }

  private async batalkanBayar(): Promise<void> {
    const { r } = this, toko = this.toko();
    const sini = this.bayar.filter((x) => x.toko === toko);
    const kolam = r.bobot([[sini.filter((x) => !x.batal), 78], [sini.filter((x) => x.batal), 12], [this.bayar, 10]] as const);
    if (kolam.length === 0) return;
    const b = r.pilih(kolam), uid = r.peluang(0.9) ? PEMILIK : this.siapa(toko);
    let harap = this.izin(uid, toko, "batalkan_bayar_komisi");
    if (harap === OK && b.toko !== toko) harap = tolak("BAYAR_KOMISI_TIDAK_DITEMUKAN");
    if (harap === OK && b.batal) harap = tolak("BAYAR_KOMISI_SUDAH_BATAL");
    if (harap === OK && b.tempat === "laci") harap = this.laci(toko);
    const j = await this.kirim(uid, toko, "batalkan_bayar_komisi", { versi: 1, bayar_komisi_id: b.id, alasan: "Salah bayar uji" }, harap);
    if (harap !== OK) return;
    b.batal = true;
    this.uang(toko, b.tempat, b.neto);
    expect(j.data.saldo).toBe(Number(this.saldo(toko, b.penerima)));
    expect(j.data.mutasi_uang).toMatchObject({ jumlah: Number(b.neto), tempat: b.tempat, tanggal: this.hariIni });
  }

  private async simpanProyek(): Promise<void> {
    const { r } = this, toko = this.toko(), uid = this.siapa(toko);
    const kunci = (x: string) => x.trim().replace(/ {2,}/g, " ").toLowerCase();
    const nama = r.bobot<(x: string) => string>([[(x) => x, 6], [(x) => x.toUpperCase(), 1], [(x) => ` ${x.replace(" ", "  ")} `, 1]])(
      `${r.pilih(NAMA_PROYEK)}${r.peluang(0.5) ? ` ${r.int(1, 9)}` : ""}`);
    const lama = this.proyek.length > 0 && r.peluang(0.5) ? r.pilih(this.proyek) : undefined;
    const isi: J = lama ? { id: lama.id } : { id: r.peluang(0.03) ? randomUUIDSemu(r) : null, nama, tukang_id: r.peluang(0.88) ? r.pilih(this.orang.slice(1, 5)).id : r.pilih(this.orang).id };
    if (lama && r.peluang(0.4)) isi.nama = nama;
    if (lama && r.peluang(0.4)) isi.aktif = r.peluang(0.5);
    if (lama && r.peluang(0.1)) isi.tukang_id = r.pilih(this.orang).id;
    if (r.peluang(0.3)) isi.pemilik_rumah = `Tuan Rumah Uji ${r.int(1, 9)}`;
    const tukang = this.org(lama?.tukang ?? isi.tukang_id)!, kembar = "nama" in isi
      ? this.proyek.find((p) => p !== lama && p.tukang === tukang.id && kunci(p.nama) === kunci(nama)) : undefined;
    let harap = this.izin(uid, toko, "simpan_proyek");
    if (harap === OK && !lama && isi.id) harap = tolak("PROYEK_TIDAK_VALID");
    if (harap === OK && lama && isi.tukang_id && isi.tukang_id !== lama.tukang) harap = tolak("PROYEK_TUKANG_TETAP", { tukang_id: lama.tukang });
    if (harap === OK && !lama && (!tukang.aktif || tukang.id === UMUM || tukang.internal)) harap = tolak("PROYEK_TUKANG_TIDAK_VALID");
    if (harap === OK && kembar) harap = tolak("PROYEK_SUDAH_ADA", { proyek_id: kembar.id });
    const j = await this.kirim(uid, toko, "simpan_proyek", { versi: 1, proyek: isi }, harap);
    if (harap !== OK) return;
    const p = lama ?? { id: j.data.proyek.id, nama: "", tukang: tukang.id, aktif: true };
    if (!lama) this.proyek.push(p);
    if ("nama" in isi) p.nama = nama.trim();
    if ("aktif" in isi) p.aktif = isi.aktif;
    expect(j.data.proyek).toMatchObject({ id: p.id, nama: p.nama, tukang_id: p.tukang, aktif: p.aktif });
  }

  private async kasMasuk(): Promise<void> {
    const { r } = this, toko = this.toko(), uid = this.siapa(toko), tempat = r.peluang(0.75) ? "laci" : "rekening", jumlah = r.uang(1n, 900000n);
    let harap = this.izin(uid, toko, "catat_kas_masuk");
    if (harap === OK) harap = tempat === "laci" ? this.laci(toko) : this.rekeningBoleh(uid, toko);
    await this.kirim(uid, toko, "catat_kas_masuk", { versi: 1, jenis: "kas_masuk_lain", tempat, jumlah: Number(jumlah), catatan: "Uji acak" }, harap);
    if (harap === OK) this.uang(toko, tempat, jumlah);
  }
  private rekeningBoleh(uid: string, toko: string): Harap {
    return ANGGOTA[uid]![toko] !== "pemilik" ? tolak("PERAN_TIDAK_BOLEH", { kolom: "tempat" })
      : this.hariIni < MULAI_JUAL[toko]! ? tolak("BELUM_MULAI_JUAL") : OK;
  }
  private async kasKeluar(): Promise<void> {
    const { r } = this, toko = this.toko(), uid = this.siapa(toko), tempat = r.peluang(0.75) ? "laci" : "rekening";
    const jumlah = r.bobot([[r.uang(1n, 300000n), 9], [BATAS_KAS_KELUAR + 1n, 1]] as const), jenis = r.bobot([["biaya", 6], ["kas_keluar_lain", 2], ["komisi_dibayar", 2]] as const);
    let harap = this.izin(uid, toko, "catat_kas_keluar");
    if (harap === OK && jenis === "komisi_dibayar") harap = tolak("KOMISI_LEWAT_MENU_KOMISI");
    if (harap === OK) harap = tempat === "laci" ? this.laci(toko) : this.rekeningBoleh(uid, toko);
    if (harap === OK && tempat === "laci" && jumlah > BATAS_KAS_KELUAR) harap = tolak("KAS_KELUAR_PERLU_PERSETUJUAN");
    await this.kirim(uid, toko, "catat_kas_keluar", { versi: 1, jenis, tempat, jumlah: Number(jumlah), catatan: "Uji acak" }, harap);
    if (harap === OK) this.uang(toko, tempat, -jumlah);
  }
  /** The owner moves money to and from the office cash (without it no commission is ever paid from 'kas'). */
  private async pindahUang(): Promise<void> {
    const { r } = this, toko = this.toko(), [dari, ke] = r.bobot([[["rekening", "kas"], 5], [["laci", "kas"], 3], [["kas", "laci"], 1]] as const);
    const jumlah = r.uang(1n, 400000n), s = this.sesiTerbuka(toko);
    let harap = this.hariIni < MULAI_JUAL[toko]! ? tolak("BELUM_MULAI_JUAL") : dari === "rekening" ? OK : this.laci(toko);
    if (harap === OK && dari === "kas" && this.kas[toko]! < jumlah) harap = tolak("SALDO_KAS_KURANG");
    if (harap === OK && dari === "laci" && s!.modal + s!.isi < jumlah) harap = tolak("SALDO_LACI_KURANG", { saldo: Number(s!.modal + s!.isi) });
    await this.kirim(PEMILIK, toko, "pindah_uang", { versi: 1, dari, ke, jumlah: Number(jumlah) }, harap);
    if (harap === OK) { this.uang(toko, dari, -jumlah); this.uang(toko, ke, jumlah); }
  }

  private async bukaSesi(toko: string): Promise<void> {
    const s = this.sesiTerbuka(toko), modal = BigInt(this.r.int(0, 10)) * 50000n;
    const harap = s && s.tanggal >= this.hariIni ? tolak("SESI_SUDAH_DIBUKA", { sesi_kas_id: s.id }) : OK;
    const j = await this.kirim(toko === CV ? KASIR : KASIR_DUA, toko, "buka_sesi_kas", { versi: 1, modal_awal: Number(modal) }, harap);
    if (harap !== OK) return;
    expect(j.data.sesi_ditutup_otomatis?.id ?? null).toBe(s?.id ?? null);
    if (s) s.tutup = { seharusnya: s.modal + s.isi, dihitung: null };     // not counted (decision 310)
    this.sesi.push({ id: j.data.sesi_kas.id, toko, tanggal: this.hariIni, modal, isi: 0n, tutup: null });
  }
  private async tutupSesi(): Promise<void> {
    const { r } = this, toko = this.toko(), uid = this.siapa(toko);
    if (this.sesi.length === 0) return;
    const s = r.peluang(0.9) ? this.sesiTerbuka(toko) : r.pilih(this.sesi);
    if (!s) return;
    const seharusnya = s.modal + s.isi, dihitung = maks(0n, seharusnya + BigInt(r.pilih([0, 0, -500, 1000])));
    let harap = this.izin(uid, toko, "tutup_sesi_kas");
    if (harap === OK && s.toko !== toko) harap = tolak("SESI_TIDAK_DITEMUKAN");
    if (harap === OK && s.tutup) harap = tolak("SESI_SUDAH_DITUTUP");
    await this.kirim(uid, toko, "tutup_sesi_kas", { versi: 1, sesi_kas_id: s.id, uang_dihitung: Number(dihitung) }, harap);
    if (harap === OK) s.tutup = { seharusnya, dihitung };
  }
  private besok(): void {
    this.jam = Date.parse(`${tambahHari(this.hariIni, this.r.peluang(0.9) ? 1 : 3)}T01:00:00.000Z`);
    this.jejak.push(`#${this.langkah} the next day: ${this.hariIni}`);
  }

  /** A new tax row, from today, tomorrow or later: another PPh 21 rate, the whole difference, sometimes another PPN rule. */
  private async pajakBaru(): Promise<void> {
    const { r } = this, toko = this.toko(), uid = r.peluang(0.92) ? PEMILIK : KASIR, kini = this.pajak[toko]!.at(-1)!;
    const berlaku = tambahHari(this.hariIni, r.pilih([0, 0, 1, 2, -1]));
    const [dasar, tarif] = r.bobot([[[50, 500], 5], [[50, 600], 3], [[33, 777], 2], [[50, 0], 2], [[0, 500], 1], [[100, 3000], 1], [[100, 10000], 0.4]] as const);
    const p: Pajak = { berlaku, urut: ++this.urut, pkp: r.peluang(0.2) ? !kini.pkp : kini.pkp, penuh: r.peluang(0.35),
      aturan: r.peluang(0.25) ? "urutan_brief" : "urutan_coretax", dasar: BigInt(dasar), tarif: BigInt(tarif) };
    let harap = this.izin(uid, toko, "tambah_pengaturan_pajak");
    if (harap === OK && berlaku < this.hariIni) harap = tolak("TANGGAL_BERLAKU_LAMPAU");
    await this.kirim(uid, toko, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: berlaku, pkp: p.pkp, aturan_pembulatan: p.aturan,
      komisi_selisih_penuh: p.penuh, komisi_dasar_persen: dasar, komisi_tarif_bp: tarif }, harap);
    if (harap === OK) this.pajak[toko]!.push(p);
  }
  private async hargaBaru(): Promise<void> {
    const { r } = this, b = r.pilih(this.barang.filter((x) => x.nama !== "ACK-LEM")), s = r.pilih(b.satuan), t = r.pilih(TINGKAT), std = s.harga.standar!;
    const harga = t !== "standar" && r.peluang(0.2) ? null : std + (t === "standar" ? 1n : -1n) * r.uang(0n, std / 12n);
    await this.kirim(PEMILIK, b.toko, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: s.id, tingkat: t, harga: harga === null ? null : Number(harga) }] }, OK);
    s.harga[t] = harga;
  }
  private async syaratBaru(): Promise<void> {
    const { r } = this, toko = this.toko(), o = r.pilih(this.orang.filter((x) => x.syarat[toko]));
    const s = { ...o.syarat[toko]!, tingkat: r.pilih(TINGKAT) };
    await this.kirim(PEMILIK, toko, "simpan_syarat_pelanggan", this.muatanSyarat(o.id, s), OK);
    o.syarat[toko] = s;
  }
  /**
   * A recipient switched off or on, given / losing / changing his NIK, renamed, or turned into a business and back; by the owner or a cashier.
   * Decision 402: once he has a payment (cancelled or not, of any store) and a stored 16-digit number, his identity, name and kind are the
   * owner's; the first number may be entered by any selling role.
   */
  private async pelangganBaru(): Promise<void> {
    const { r } = this, mati = this.orang.find((o) => !o.aktif), o = mati ?? r.pilih(this.orang.slice(1, 5));
    const uid = r.peluang(0.5) ? PEMILIK : this.siapa(CV), isi: J = { id: o.id }, nik = { jenis_identitas: "nik", nomor_identitas: `32010000000000${r.int(50, 99)}` };
    if (mati || r.peluang(0.3)) isi.aktif = !o.aktif;
    else if (o.badan && r.peluang(0.8)) isi.orang_badan = "orang_pribadi";
    else {
      r.bobot<() => void>([[() => Object.assign(isi, o.identitas && r.peluang(0.5) ? { jenis_identitas: null, nomor_identitas: null } : nik), 6],
        [() => { isi.nama = o.nama.endsWith(" Uji") ? o.nama.slice(0, -4) : `${o.nama} Uji`; }, 2], [() => { isi.orang_badan = "badan"; }, 2],
        [() => { isi.telepon = `0800-${r.int(1000, 9999)}`; }, 1]])();
    }
    const baru = "nomor_identitas" in isi ? (isi.nomor_identitas ? { jenis: "nik", nomor: isi.nomor_identitas as string } : null) : o.identitas;
    const ubah = [["jenis_identitas", baru?.jenis !== o.identitas?.jenis], ["nomor_identitas", baru?.nomor !== o.identitas?.nomor],
      ["nama", (isi.nama ?? o.nama) !== o.nama], ["orang_badan", "orang_badan" in isi && (isi.orang_badan === "badan") !== o.badan]].find((x) => x[1])?.[0];
    let harap = this.izin(uid, CV, "simpan_pelanggan");
    if (harap === OK && uid !== PEMILIK && ubah && o.identitas && this.bayar.some((b) => b.penerima === o.id)) harap = tolak("UBAH_KHUSUS_PEMILIK", { kolom: ubah });
    await this.kirim(uid, CV, "simpan_pelanggan", { versi: 1, pelanggan: isi }, harap);
    if (harap !== OK) return;
    if ("aktif" in isi) o.aktif = isi.aktif;
    if ("orang_badan" in isi) o.badan = isi.orang_badan === "badan";
    o.nama = isi.nama ?? o.nama;
    o.identitas = baru;
  }
  private async stokBaru(): Promise<void> {
    const b = this.r.pilih(this.barang), qty = this.r.int(5, 80);
    this.jejak.push(`#${this.langkah} ${this.waktu} opening stock added: ${b.nama} ${qty}`);
    await this.tambahStok(b, qty, this.waktu);
  }

  /** An earlier request again with its key: the stored answer, or KUNCI_SUDAH_DIPAKAI when the request is not the same. */
  private async ulang(): Promise<void> {
    if (this.riwayat.length === 0) return;
    const { r } = this, x = r.pilih(this.riwayat.slice(-r.pilih([5, 60])));
    if (r.peluang(0.75)) {
      const j = await this.kirim(x.uid, x.toko, x.nama, x.muatan, OK, x.kunci, true);
      expect(j.data).toEqual(x.data);
      expect(j.peringatan).toEqual(x.peringatan);
    } else if (r.peluang(0.5)) await this.kirim(x.uid === PEMILIK ? KASIR : PEMILIK, x.toko, x.nama, x.muatan, tolak("KUNCI_SUDAH_DIPAKAI"), x.kunci);
    else await this.kirim(x.uid, x.toko, x.nama, { ...x.muatan, catatan: "Lain dari yang pertama" }, tolak("KUNCI_SUDAH_DIPAKAI"), x.kunci);
  }

  private async satuLangkah(): Promise<void> {
    const { r } = this;
    this.maju();
    if (new Date(this.jam + WIB).getUTCHours() >= 21) this.besok();
    const tertutup = TOKO.filter((t) => this.laci(t) !== OK);
    if (tertutup.length > 0 && r.peluang(0.25)) return this.bukaSesi(r.pilih(tertutup));
    await r.bobot<() => void | Promise<void>>([
      [() => this.simpanNota(), 27], [() => this.simpanKeranjang(), 6], [() => this.koreksiNota(), 9], [() => this.batalkanNota(), 6],
      [() => this.pelunasan(), 3], [() => this.bayarKomisi(), 21], [() => this.batalkanBayar(), 5], [() => this.simpanProyek(), 5],
      [() => this.kasMasuk(), 1.5], [() => this.kasKeluar(), 2.5], [() => this.pindahUang(), 2.5], [() => this.pajakBaru(), 1.5],
      [() => this.hargaBaru(), 1.5], [() => this.syaratBaru(), 1], [() => this.pelangganBaru(), 3], [() => this.stokBaru(), 1],
      [() => this.bukaSesi(this.toko()), 0.5], [() => this.tutupSesi(), 1.5], [() => this.besok(), 2], [() => this.ulang(), 4],
    ])();
  }

  // ---- the whole database against the model

  private async periksaSemua(): Promise<void> {
    const { k } = this, q = async (sql: string, p: unknown[] = []) => (await k.query(sql, p)).rows as J[];
    const peta = (x: (readonly [string, unknown])[]) => Object.fromEntries([...x].sort((a, b) => (a[0] < b[0] ? -1 : 1)));

    // the balances: _saldo_komisi of every pair, and VSaldoKomisi (a row per store and recipient with a nota or a payment)
    const saldo = await q(`SELECT t.id AS toko, p.id AS org, _saldo_komisi(t.id, p.id)::text AS s FROM toko t CROSS JOIN pelanggan p`);
    expect(peta(saldo.map((x) => [`${x.toko}/${x.org}`, x.s])), "_saldo_komisi").toEqual(
      peta(TOKO.flatMap((t) => this.orang.map((o) => [`${t}/${o.id}`, String(this.saldo(t, o.id))] as const))));
    const jumlahBayar = (t: string, o: string, f: (b: Bayar) => bigint) =>
      this.bayar.reduce((s, b) => (b.toko === t && b.penerima === o && !b.batal ? s + f(b) : s), 0n);
    // decision 412: the newest payment that is not cancelled (payments of one instant have no order: then any of them)
    const terakhir = (t: string, o: string) => this.bayarAkhir(t, o)?.bruto ?? null;
    expect(peta((await bacaView(k, "VSaldoKomisi")).map((x) => [`${x.toko_id}/${x.penerima_id}`,
      [x.akrual, x.dibayar, x.pph21, x.saldo, x.identitas_lengkap, x.terakhir_bayar_bruto].map(String)])), "VSaldoKomisi").toEqual(
      peta(TOKO.flatMap((t) => this.orang.filter((o) => [...this.nota, ...this.bayar].some((x) => x.toko === t && x.penerima === o.id))
        .map((o) => [`${t}/${o.id}`, [this.saldo(t, o.id) + jumlahBayar(t, o.id, (b) => b.bruto), jumlahBayar(t, o.id, (b) => b.bruto),
          jumlahBayar(t, o.id, (b) => b.pph21), this.saldo(t, o.id), !!o.identitas, terakhir(t, o.id)].map(String)] as const))));

    // every payment, and its money rows: −neto, and the plus mirror once when cancelled
    expect(peta((await bacaView(k, "VBayarKomisi", "true")).map((x) => [String(x.bayar_komisi_id), [x.toko_id, x.penerima_id, x.bruto, x.dasar_persen,
      x.tarif_bp, x.pph21, x.neto, x.tempat, x.nota_id, x.nomor_identitas, x.status, x.nota_status, x.orang_badan].map(String)])), "VBayarKomisi").toEqual(
      peta(this.bayar.map((b) => [b.id, [b.toko, b.penerima, b.bruto, b.dasar, b.tarif, b.pph21, b.neto, b.tempat, b.nota, b.identitas,
        b.batal ? "dibatalkan" : "dibayar", b.nota && (this.nota.find((n) => n.id === b.nota)!.akhir ?? "aktif"),
        this.org(b.penerima)!.badan ? "badan" : "orang_pribadi"].map(String)])));
    expect(peta((await q(`SELECT bayar_komisi_id AS id, string_agg(jumlah::text, ',' ORDER BY jumlah) AS u FROM mutasi_uang
      WHERE bayar_komisi_id IS NOT NULL OR jenis = 'komisi_dibayar' GROUP BY 1`)).map((x) => [String(x.id), x.u])), "komisi_dibayar rows").toEqual(
      peta(this.bayar.map((b) => [b.id, b.batal ? `-${b.neto},${b.neto}` : `-${b.neto}`])));

    // every nota: which still count, the commission, the project, what was paid
    expect(peta((await bacaView(k, "VKomisiNota")).map((x) => [String(x.nota_id), [x.toko_id, x.status, x.penerima_id, x.komisi_jumlah, x.proyek_id,
      x.pelanggan_id, x.total, x.tukang_id, x.tukang_nama, x.dibayar_nota, hariDb(x.berakhir_tanggal)].map(String)])), "VKomisiNota").toEqual(
      peta(this.nota.filter((n) => n.penerima || n.proyek).map((n) => [n.id, [n.toko, n.akhir ?? "aktif", n.penerima, n.komisi, n.proyek,
        n.pelanggan, n.total, ...((t) => [t.id, t.nama])(this.org(n.penerima ?? this.proyek.find((p) => p.id === n.proyek)!.tukang)!), this.dibayarNota(n),
        n.tanggalAkhir].map(String)])));
    // decision 404: + on the day of the sale, - on the day it ended
    expect(peta((await bacaView(k, "VKomisiMargin")).map((x) => [`${x.nota_id}/${x.arah}`, [x.toko_id, hariDb(x.tanggal), x.penerima_id, x.jumlah].map(String)])),
      "VKomisiMargin").toEqual(peta(this.nota.filter((n) => n.penerima).flatMap((n) => [[`${n.id}/jual`, [n.toko, n.tanggal, n.penerima, n.komisi].map(String)] as const,
        ...(n.akhir ? [[`${n.id}/balik`, [n.toko, n.tanggalAkhir, n.penerima, -n.komisi!].map(String)] as const] : [])])));
    // decision 406: who still has a balance, with the day of his newest nota that counts
    expect(peta((await bacaView(k, "VKomisiBelumDibayar")).map((x) => [`${x.toko_id}/${x.penerima_id}`,
      [x.nama, x.orang_badan, x.identitas_lengkap, x.saldo, hariDb(x.nota_terakhir), x.terakhir_bayar_bruto].map(String)])), "VKomisiBelumDibayar").toEqual(
      peta(TOKO.flatMap((t) => this.orang.filter((o) => this.saldo(t, o.id) >= 1n).map((o) => [`${t}/${o.id}`, [o.nama, o.badan ? "badan" : "orang_pribadi",
        !!o.identitas, this.saldo(t, o.id), this.nota.filter((n) => n.toko === t && n.penerima === o.id && !n.akhir).map((n) => n.tanggal).sort().at(-1), terakhir(t, o.id)].map(String)] as const))));
    // decision 409: the audit row of a nota with a commission holds its recipient and amount
    expect(peta((await q(`SELECT rekaman_id AS id, sesudah -> 'komisi' AS x FROM log_audit WHERE tabel = 'nota' AND (sesudah -> 'komisi' ->> 'komisi')::bigint > 0`))
      .map((x) => [x.id, `${x.x.penerima_id}/${x.x.komisi}`])), "audit").toEqual(peta(this.nota.filter((n) => n.penerima).map((n) => [n.id, `${n.penerima}/${n.komisi}`])));
    expect(peta((await q(`SELECT id, total::text || '/' || _dibayar(id) || '/' || coalesce(komisi_jumlah, 0) AS x FROM nota`)).map((x) => [x.id, x.x])), "nota").toEqual(
      peta(this.nota.map((n) => [n.id, `${n.total}/${n.dibayar}/${n.komisi ?? 0n}`])));
    // a refused save burns no number: each store's day counts 1, 2, 3 ...
    expect(await q(`SELECT toko_id, tanggal FROM nota WHERE nomor_urut IS NOT NULL GROUP BY 1, 2 HAVING max(nomor_urut) <> count(*)`), "nota numbers").toEqual([]);

    // the money: every drawer, open and closed, the office cash and the bank account
    expect(peta((await q(`SELECT id, _uang_seharusnya_sesi(id) AS u, uang_seharusnya AS s, uang_dihitung AS d, selisih, toko_terbuka IS NOT NULL AS buka FROM sesi_kas`))
      .map((x) => [x.id, [x.u, x.s, x.d, x.selisih, x.buka].map(String)])), "sesi_kas").toEqual(
      peta(this.sesi.map((s) => [s.id, [s.modal + s.isi, s.tutup?.seharusnya ?? null, s.tutup?.dihitung ?? null,
        s.tutup?.dihitung == null ? null : s.tutup.dihitung - s.tutup.seharusnya, !s.tutup].map(String)])));
    expect(peta((await q(`SELECT t.id, _saldo_kas(t.id) AS kas, coalesce((SELECT sum(u.jumlah) FROM mutasi_uang u WHERE u.toko_id = t.id AND u.tempat = 'rekening'), 0) AS rek
      FROM toko t`)).map((x) => [x.id, [x.kas, x.rek].map(String)])), "kas and rekening").toEqual(
      peta(TOKO.map((t) => [t, [this.kas[t], this.rekening[t]].map(String)])));

    // the stock: the movements add up to the model's stock, and the layers to the movements plus what is sold below zero
    expect(peta((await q(`SELECT b.id, (SELECT coalesce(sum(qty), 0) * 1000 FROM mutasi_stok WHERE barang_id = b.id)::bigint::text AS buku,
        ((SELECT coalesce(sum(qty_sisa), 0) FROM lapisan_stok WHERE barang_id = b.id)
         - (SELECT coalesce(sum(_sisa_terbuka(id)), 0) FROM mutasi_stok WHERE barang_id = b.id AND terbuka)) * 1000 AS lapis FROM barang b`))
      .map((x) => [x.id, [x.buku, String(BigInt(Math.round(Number(x.lapis))))]])), "stock").toEqual(
      peta(this.barang.map((b) => [b.id, [String(b.stok), String(b.stok)]])));

    // the stores never mix: no row of one refers to a row of the other
    expect(await q(`
      SELECT 'baris_nota' AS t, x.id FROM baris_nota x JOIN nota n ON n.id = x.nota_id LEFT JOIN barang b ON b.id = x.barang_id
        WHERE n.toko_id <> x.toko_id OR b.toko_id <> x.toko_id
      UNION ALL SELECT 'nota', x.id FROM nota x JOIN pengaturan_pajak p ON p.id = x.pengaturan_pajak_id LEFT JOIN sesi_kas s ON s.id = x.sesi_kas_id
        LEFT JOIN nota g ON g.id = x.mengganti_nota_id WHERE p.toko_id <> x.toko_id OR s.toko_id <> x.toko_id OR g.toko_id <> x.toko_id
      UNION ALL SELECT 'pembayaran', x.id FROM pembayaran x LEFT JOIN nota n ON n.id = x.nota_id LEFT JOIN nota a ON a.id = x.nota_asal_id
        LEFT JOIN sesi_kas s ON s.id = x.sesi_kas_id WHERE n.toko_id <> x.toko_id OR a.toko_id <> x.toko_id OR s.toko_id <> x.toko_id
      UNION ALL SELECT 'kejadian_nota', x.id FROM kejadian_nota x JOIN nota n ON n.id = x.nota_id LEFT JOIN nota g ON g.id = x.nota_pengganti_id
        WHERE n.toko_id <> x.toko_id OR g.toko_id <> x.toko_id
      UNION ALL SELECT 'bayar_komisi', x.id FROM bayar_komisi x LEFT JOIN nota n ON n.id = x.nota_id LEFT JOIN sesi_kas s ON s.id = x.sesi_kas_id
        WHERE n.toko_id <> x.toko_id OR s.toko_id <> x.toko_id
      UNION ALL SELECT 'mutasi_uang', x.id FROM mutasi_uang x LEFT JOIN nota n ON n.id = x.nota_id LEFT JOIN sesi_kas s ON s.id = x.sesi_kas_id
        LEFT JOIN bayar_komisi b ON b.id = x.bayar_komisi_id LEFT JOIN mutasi_uang m ON m.id = x.membalik_mutasi_id LEFT JOIN pembayaran p ON p.id = x.pembayaran_id
        WHERE n.toko_id <> x.toko_id OR s.toko_id <> x.toko_id OR b.toko_id <> x.toko_id OR m.toko_id <> x.toko_id OR p.toko_id <> x.toko_id
      UNION ALL SELECT 'mutasi_stok', x.id FROM mutasi_stok x JOIN barang b ON b.id = x.barang_id LEFT JOIN nota n ON n.id = x.nota_id
        LEFT JOIN lapisan_stok l ON l.id = x.lapisan_stok_id WHERE b.toko_id <> x.toko_id OR n.toko_id <> x.toko_id OR l.toko_id <> x.toko_id`), "stores").toEqual([]);
    // nothing failed inside: every refusal logged is a rule, never an error of the database
    expect(await q(`SELECT kode, aksi, count(*)::int AS n FROM permintaan_aksi WHERE hasil = 'galat' GROUP BY 1, 2`), "errors").toEqual([]);
    expect((await q("SELECT periksa_aturan('lokal') AS h"))[0]!.h, "periksa_aturan").toEqual({ ok: true, hilang: [] });
  }

  async jalan(langkah: number): Promise<void> {
    try {
      for (this.langkah = 1; this.langkah <= langkah; this.langkah++) {
        await this.satuLangkah();
        if (this.langkah % PERIKSA_TIAP === 0) await this.periksaSemua();
      }
      this.langkah = langkah;
      await this.periksaSemua();
    } catch (e) {
      throw new Error(`komisi-acak: benih ${this.benih}, step ${this.langkah}. Replay: KOMISI_ACAK_BENIH=${this.benih} KOMISI_ACAK_LANGKAH=${this.langkah} `
        + `npx vitest run --project db db/tests/komisi-acak.test.ts --silent=false\n${this.sebut(`${(e as Error).message}${beda(e)}`)}\n`
        + `the last steps:\n${this.jejak.slice(-10).join("\n")}`, { cause: e });
    }
  }
}

/** The keys in which the two compared objects of a failed expect differ (the message itself only counts them). */
function beda(e: unknown): string {
  const { actual: a, expected: b } = e as { actual?: J; expected?: J };
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return "";
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((x) => JSON.stringify(a[x]) !== JSON.stringify(b[x])).slice(0, 8)
    .map((x) => `\n  ${x}: database ${JSON.stringify(a[x])}, model ${JSON.stringify(b[x])}`).join("");
}

/** An id drawn from the seed that no row has. */
function randomUUIDSemu(r: Acak): string {
  return `00000000-0000-4000-8000-0000${r.int(0x10000000, 0x7fffffff).toString(16).padStart(8, "0")}`;
}

/** A date column as pg reads it (a Date at local midnight) as its text; null stays null. */
const hariDb = (x: unknown): string | null => (x instanceof Date ? [x.getFullYear(), x.getMonth() + 1, x.getDate()].map((n) => String(n).padStart(2, "0")).join("-") : null);

/** One run in its own database; `siapkan` may change that database first (used to prove that the run catches a mistake). */
export async function jalankanAcak(benih: number, langkah: number, siapkan?: (k: pg.Client) => Promise<void>): Promise<Map<string, number>> {
  const db = await isiUji(`komisi_acak_${benih}`);
  try {
    const d = new Dunia(db.klien, benih);
    await d.siapkan();
    await siapkan?.(db.klien);
    await d.jalan(langkah);
    return d.hitungan;
  } finally {
    await db.tutup();
  }
}

describe("komisi: random runs against the model", () => {
  const jumlah = new Map<string, number>();
  it.each(BENIH.length > 0 ? BENIH : BENIH_BAWAAN)(`benih %i, ${LANGKAH} steps`, async (benih) => {
    for (const [x, n] of await jalankanAcak(benih, LANGKAH)) jumlah.set(x, (jumlah.get(x) ?? 0) + n);
  }, Math.max(60_000, LANGKAH * 200));

  // The run is worth something only while it reaches what it says it covers.
  it.runIf(BENIH.length === 0 && LANGKAH >= LANGKAH_BAWAAN)("the default seeds reach every action and the refusals that matter", () => {
    const wajib = ["simpan_nota:OK", "simpan_nota:KOMISI_BERUBAH", "simpan_nota:KOMISI_PENERIMA_TIDAK_VALID", "simpan_nota:HARGA_BERUBAH",
      "simpan_keranjang:OK", "koreksi_nota:OK", "batalkan_nota:OK", "terima_pembayaran_tempo:OK", "bayar_komisi:OK", "bayar_komisi:ulangan",
      "bayar_komisi:KOMISI_MELEBIHI_SALDO", "bayar_komisi:KOMISI_PERLU_IDENTITAS", "bayar_komisi:KOMISI_BERUBAH", "bayar_komisi:NOTA_SUDAH_BERAKHIR",
      "bayar_komisi:NOTA_TIDAK_DITEMUKAN", "bayar_komisi:SALDO_KAS_KURANG", "bayar_komisi:BUKAN_ANGGOTA", "batalkan_bayar_komisi:OK",
      "batalkan_bayar_komisi:BAYAR_KOMISI_SUDAH_BATAL", "simpan_proyek:OK", "simpan_proyek:PROYEK_SUDAH_ADA", "tambah_pengaturan_pajak:OK",
      "bayar_komisi:batas nota", "bayar_komisi:batas sejak nota", "bayar_komisi:KOMISI_SALDO_BERUBAH", "bayar_komisi:MUATAN_TIDAK_VALID", "bayar_komisi:KOMISI_BADAN_DITAHAN", "simpan_pelanggan:OK", "simpan_pelanggan:UBAH_KHUSUS_PEMILIK",
      "koreksi_nota:lebih bayar", "koreksi_nota:lebih bayar, penerima lain", "batalkan_nota:lebih bayar", "catat_kas_keluar:KOMISI_LEWAT_MENU_KOMISI", "tutup_sesi_kas:OK", "buka_sesi_kas:OK"];
    expect(wajib.filter((x) => !jumlah.has(x))).toEqual([]);
  });

  afterAll(() => {                                                        // what a hunt reached
    if (BENIH.length > 0 || LANGKAH !== LANGKAH_BAWAAN) console.log([...jumlah].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([x, n]) => `${x} ${n}`).join("\n"));
  });
});
