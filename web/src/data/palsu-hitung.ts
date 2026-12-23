// The fake backend's count-link part (4.9, 7.6): one sample link of the CV's store, so `npm run web:dev -- --mode palsu`
// and the tests can drive the phone page at /hitung#k=<KODE_HITUNG_PALSU>. It follows the function's answers and
// the routine's checks that the page meets (link state, replay of a send by its key, the row checks in their
// order, the phone-time warning). It is NOT the authority; the database is. All data here is invented.
import { type DataBukaTautanHitung, type DataKirimHitung, type HasilBacaBaris, type Jawaban, PESAN_ASISTEN, PESAN_KODE } from "@pos/kontrak";
import type { BarangTautanHitung, HasilBukaTautan, HasilKirimTautan, MasukanKirimTautan } from "./hitung.ts";
import { type BarangPalsu, id, type M } from "./palsu-dasar.ts";
import { bacaBarisPalsu } from "./palsu-asisten.ts";

/** The sample link's code (43 base64url characters; invented). */
export const KODE_HITUNG_PALSU = "ContohKodeTautanHitungUntukDemoSaja01234567";
export const AREA_HITUNG_PALSU = ["Gudang", "Toko"] as const;

interface BarisSimpan { barang_id: string; satuan_jual_id: string; qty: string; area: string; diketik_pada: string }

/** The envelope of an answer of the count-link function (the fake has no request log of its own). */
export function amplopHitung(aksi: string, kunci: string, ok: boolean, kode: string, data: unknown, rincian: M | null = null,
  peringatan: Jawaban["peringatan"] = []): Jawaban<never> {
  return { ok, kode, pesan: PESAN_KODE[kode] ?? kode, aksi, kunci, ulangan: false, ref_galat: null, data: data as never, rincian, peringatan };
}

/**
 * The row checks of `kirim_hitung` step 3, each bad row with its first failing check. `area` are the link's areas.
 * An empty result means every row is good.
 */
export function salahBarisHitung(barang: readonly BarangPalsu[], toko: string, area: readonly string[],
  baris: readonly { barang_id: string; satuan_jual_id: string; qty: string; area: string }[]): { indeks: number; kode: string; barang_id: string }[] {
  const salah: { indeks: number; kode: string; barang_id: string }[] = [];
  baris.forEach((r, i) => {
    const b = barang.find((x) => x.id === r.barang_id && x.tokoId === toko);
    const s = b?.satuan.find((x) => x.id === r.satuan_jual_id);
    const q = Number(r.qty);
    const isi = Number(s?.isi ?? 1);
    let kode: string | null = null;
    if (!b) kode = "BARANG_TOKO_LAIN";
    else if (!s) kode = "SATUAN_TIDAK_VALID";
    else if (!area.includes(r.area.trim())) kode = "BARIS_HITUNG_AREA_LAIN";
    else if (!b.qtyPecahanBoleh && (q !== Math.trunc(q) || Math.round(q * isi * 1000) % 1000 !== 0)) kode = "QTY_HARUS_BULAT";
    else if (Math.round(q * 10) !== q * 10 && Math.abs(q * 10 - Math.round(q * 10)) > 1e-9) kode = "QTY_PECAHAN_TIDAK_VALID";
    if (kode) salah.push({ indeks: i + 1, kode, barang_id: r.barang_id });
  });
  return salah;
}

/** The links made on the owner's screen (palsu-opname.ts), opened and sent from the same phone page as the sample link. */
export interface TautanDinamis {
  buka(kode: string, perangkat: string): HasilBukaTautan | null;
  kirim(m: MasukanKirimTautan): HasilKirimTautan | null;
}

export class HitungPalsu {
  readonly tautanId = id(1, "7a");
  /** the sample link's count ([rev 3.12] decision 261: the open answer carries it) */
  readonly opnameId = id(1, "7b");
  /** whether the sample link is a recount (tests set it) */
  hitungUlang = false;
  /** the sends the fake received (tests read it) */
  readonly kiriman: MasukanKirimTautan[] = [];
  /** the opens the fake received (tests read it) */
  readonly pembukaan: { kode: string; perangkat: string }[] = [];
  /** the lines the count assistant stand-in received, one array per call (tests read it) */
  readonly barisAsisten: string[][] = [];
  /** whether the assistant is configured: false answers ASISTEN_TIDAK_TERSEDIA, as the function does without a key */
  asistenAktif = true;
  /** the rows accepted from the sample link, `diketik_pada` the count time as kirim_hitung stores it */
  barisTerima: BarisSimpan[] = [];
  /** "Tautan sudah dipakai": the sample link has had its count sent */
  private dipakai: { kunci: string; sidik: string; jawaban: Jawaban<DataKirimHitung> } | null = null;
  private readonly toko: string;
  private readonly barang: BarangPalsu[];
  private readonly sekarang: () => Date;
  private readonly jaringan: () => void;
  /** the links made on the owner's screen; set by the fake adapter */
  dinamis: TautanDinamis | null = null;

  constructor(o: { toko: string; barang: BarangPalsu[]; sekarang: () => Date; jaringan: () => void }) {
    this.toko = o.toko;
    this.barang = o.barang;
    this.sekarang = o.sekarang;
    this.jaringan = o.jaringan;
  }

  private amplop(aksi: string, kunci: string, ok: boolean, kode: string, data: unknown, rincian: M | null = null,
    peringatan: Jawaban["peringatan"] = []): Jawaban<never> {
    return amplopHitung(aksi, kunci, ok, kode, data, rincian, peringatan);
  }

  private daftar(): BarangTautanHitung[] {
    return this.barang.filter((b) => b.tokoId === this.toko && b.aktif).map((b) => ({
      barang_id: b.id, kode: b.kode, nama: b.nama, kategori: b.kategori,
      satuan: b.satuan.filter((s) => s.aktif).map((s) => ({ satuan_jual_id: s.id, satuan: s.satuan, isi: Number(s.isi) })),
      nama_toqoo: b.namaToqoo, pecahan_boleh: b.qtyPecahanBoleh,
    }));
  }

  /** The count assistant's stand-in (bacaBarisHitung): the link is checked as an open is, the lines are read by
   *  `bacaBarisPalsu` (number words and item names, no AI). */
  async bacaBaris(kode: string, perangkat: string, baris: string[]): Promise<HasilBacaBaris> {
    this.jaringan();
    const h = await this.bukaIsi(kode, perangkat);
    if (!h.jawaban.ok || !h.jawaban.data) return { ok: false, kode: h.jawaban.kode, pesan: h.jawaban.pesan };
    if (!this.asistenAktif) return { ok: false, kode: "ASISTEN_TIDAK_TERSEDIA", pesan: PESAN_ASISTEN.ASISTEN_TIDAK_TERSEDIA ?? "" };
    this.barisAsisten.push([...baris]);
    return { ok: true, hasil: bacaBarisPalsu(baris, h.jawaban.data.tautan.area, h.barang ?? []) };
  }

  async buka(kode: string, perangkat: string): Promise<HasilBukaTautan> {
    this.jaringan();
    this.pembukaan.push({ kode, perangkat });
    return this.bukaIsi(kode, perangkat);
  }

  private async bukaIsi(kode: string, perangkat: string): Promise<HasilBukaTautan> {
    const waktu_server = this.sekarang().toISOString();      // [rev 3.56] with every ok, as the function
    if (kode !== KODE_HITUNG_PALSU) {
      const h = this.dinamis?.buka(kode, perangkat) ?? { jawaban: this.amplop("buka_tautan_hitung", "", false, "TAUTAN_TIDAK_BERLAKU", null) };
      return h.jawaban.ok ? { ...h, waktu_server } : h;
    }
    if (this.dipakai) return { jawaban: this.amplop("buka_tautan_hitung", "", false, "TAUTAN_SUDAH_DIPAKAI", null) };
    const data: DataBukaTautanHitung = {
      tautan: {
        id: this.tautanId, nama_penghitung: "Pak Contoh", area: [...AREA_HITUNG_PALSU],
        kedaluwarsa_pada: new Date(this.sekarang().getTime() + 8 * 3_600_000).toISOString(),
        toko_nama: "CV Contoh Jaya", judul: "Hitung contoh akhir tahun", stok_opname_id: this.opnameId, hitung_ulang: this.hitungUlang,
      },
    };
    return { jawaban: this.amplop("buka_tautan_hitung", "fresh", true, "OK", data), barang: this.daftar(), waktu_server };
  }

  async kirim(m: MasukanKirimTautan): Promise<HasilKirimTautan> {
    this.jaringan();
    this.kiriman.push(structuredClone(m));
    const aksi = "kirim_hitung";
    if (m.kode !== KODE_HITUNG_PALSU) return this.dinamis?.kirim(m) ?? { jawaban: this.amplop(aksi, m.kunci, false, "TAUTAN_TIDAK_BERLAKU", null) };
    const sidik = JSON.stringify([m.waktu_kirim_ponsel, m.selisih_jam_ms, m.baris]);
    // a send replays by its key (4.2): the stored answer; another key after use is TAUTAN_SUDAH_DIPAKAI
    if (this.dipakai) {
      if (this.dipakai.kunci === m.kunci) {
        if (this.dipakai.sidik === sidik) return { jawaban: { ...structuredClone(this.dipakai.jawaban), ulangan: true } };
        return { jawaban: this.amplop(aksi, m.kunci, false, "KUNCI_SUDAH_DIPAKAI", null) };
      }
      return { jawaban: this.amplop(aksi, m.kunci, false, "TAUTAN_SUDAH_DIPAKAI", null) };
    }
    if (m.baris.length > 1500) return { jawaban: this.amplop(aksi, m.kunci, false, "BARIS_HITUNG_TERLALU_BANYAK", { jumlah: m.baris.length, batas: 1500 }) };
    // the row checks of step 3, each bad row with its first failing check; the first bad row's code answers
    const salah = salahBarisHitung(this.barang, this.toko, AREA_HITUNG_PALSU, m.baris);
    if (salah.length > 0) {
      // a refusal binds nothing: the same key may be sent again
      return { jawaban: this.amplop(aksi, m.kunci, false, salah[0]!.kode, null, { indeks: salah[0]!.indeks, baris: salah }) };
    }
    // [rev 3.56] step 4: the shift is the offset measured at the open; without it arrival minus waktu_kirim_ponsel, and
    // then every row is marked when that is over 2 minutes. A row later than now is clamped and marked; the sample
    // count has no start, so the lower clamp is not modelled.
    const kini = this.sekarang().getTime();
    let geser = m.selisih_jam_ms ?? kini - Date.parse(m.waktu_kirim_ponsel);
    if (Math.abs(geser) <= 120_000) geser = 0;
    const ragu = m.selisih_jam_ms === undefined && geser !== 0;
    let disesuaikan = 0;
    this.barisTerima = m.baris.map((r) => {
      const ketik = Date.parse(r.diketik_pada) + geser;
      if (ragu || ketik > kini) disesuaikan += 1;
      return { barang_id: r.barang_id, satuan_jual_id: r.satuan_jual_id, qty: r.qty, area: r.area.trim(),
        diketik_pada: new Date(Math.min(ketik, kini)).toISOString() };
    });
    const peringatan: Jawaban["peringatan"] = disesuaikan
      ? [{ kode: "WAKTU_PONSEL_DISESUAIKAN", pesan: PESAN_KODE.WAKTU_PONSEL_DISESUAIKAN ?? "", rincian: { jumlah_baris: disesuaikan } }]
      : [];
    const data: DataKirimHitung = { tautan_hitung_id: this.tautanId, jumlah_baris: m.baris.length, diterima_pada: this.sekarang().toISOString() };
    const j = this.amplop(aksi, m.kunci, true, "OK", data, null, peringatan);
    this.dipakai = { kunci: m.kunci, sidik, jawaban: j };
    return { jawaban: j };
  }
}
