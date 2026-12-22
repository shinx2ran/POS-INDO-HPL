// The commission payment of the fake backend (spec [rev 3.53], decisions 389-392): bayar_komisi and batalkan_bayar_komisi, written to the
// order and the refusals of `_aksi_bayar_komisi` and `_aksi_batalkan_bayar_komisi` (db/migrations/0485_aksi_komisi.sql): the roles (kas and
// rekening are the owner's), the drawer's open session of today for 'laci', the recipient (never Umum), the nota of this store naming him,
// PPh 21 and the neto by potongKomisi from the tax row in force, the balance (commissions of notas that have not ended minus the bruto of
// payments not cancelled), the identity PPh 21 needs (whenever the rate is above 0), the refusal of an ended nota, the neto the screen showed, and the money row 'komisi_dibayar' of -neto (the drawer's
// expected cash follows). The cancellation is the plus mirror row (owner only). [Builder decision] The fake is not the authority: no store
// lock and no audit rows; a refused action is rolled back by the adapter (palsu.ts cadangkan). All data is invented.
// [rev 3.54] (decisions 400-406, 412-414) Also the bound per nota, the balance the screen showed, the held business, the warning after Batalkan and Koreksi (_peringatan_komisi_lebih)
// and the views the fake reads: VKomisiNota, VKomisiMargin, VKomisiBelumDibayar, VBayarKomisi, VSaldoKomisi.
import { type Jawaban, PERAN_AKSI, PESAN_KODE } from "@pos/kontrak";
import { potongKomisi } from "@pos/hitung";
import { PELANGGAN_UMUM_ID, type NotaLengkap } from "./jenis.ts";
import type {
  BarisBayarKomisi, BarisKomisiBelumDibayar, BarisKomisiMargin, BarisKomisiNota, BarisSaldoKomisi, FilterBayarKomisi, FilterKomisiMargin,
  FilterKomisiNota,
} from "./jenis-laporan.ts";
import { cekSaldoKas, type Ctx, type M, type MutasiPalsu, Tolak } from "./palsu-dasar.ts";
import { bacaPilihan, bacaTeks, bacaUuid, uang } from "./palsu-keuangan.ts";
import type { PelangganPalsu } from "./palsu-pelanggan.ts";

/** One payment (a bayar_komisi row). */
export interface BayarKomisiPalsu {
  id: string;
  tokoId: string;
  penerimaId: string;
  tanggal: string;
  bruto: number;
  dasarPersen: number;
  tarifBp: number;
  kodeObjek: string | null;
  pph21: number;
  neto: number;
  tempat: "laci" | "kas" | "rekening";
  sesiKasId: string | null;
  notaId: string | null;
  penerimaNama: string;
  jenisIdentitas: string | null;
  nomorIdentitas: string | null;
  catatan: string | null;
  dibuatOleh: string;
  /** the paying user's name when the payment was made (the real view joins the user's name now) */
  dibuatOlehNama: string;
  permintaanAksiId: string;
  dibuatPada: string;
  /** who cancelled it (the mirror row's dibuat_oleh and that user's name); absent while it stands */
  dibatalkanOleh?: { uid: string; nama: string };
}

/** A nota as this file reads it: status 'aktif' = not ended; berakhirTanggal is the kejadian_nota date (absent on a nota a test pushed in). */
type NotaKomisi = NotaLengkap & { status: string; penggantiId?: string | null; berakhirTanggal?: string };

/** _id16: a 16-digit NPWP or NIK. */
const identitas16 = (p: PelangganPalsu): boolean => (p.jenisIdentitas === "npwp" || p.jenisIdentitas === "nik") && /^[0-9]{16}$/.test(p.nomorIdentitas ?? "");
const banding = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export interface IndukKomisi {
  mutasi: MutasiPalsu[];
  /** the notas of every store (status 'aktif' = not ended) */
  nota: readonly NotaKomisi[];
  pelanggan: readonly PelangganPalsu[];
  /** today (WIB) */
  hari: () => string;
  idBaru: (awal: string) => string;
  /** the store's first selling day (toko.mulai_jual) */
  mulaiJual: (toko: string) => string;
  /** _sesi_hari_ini: today's open session id; SESI_KAS_BELUM_DIBUKA / SESI_KAS_HARI_LALU */
  sesiHariIni: (c: Ctx) => string;
  /** _pengaturan_pajak_berlaku */
  pajakBerlaku: (toko: string, tanggal: string) => { komisiDasarPersen: number; komisiTarifBp: number; komisiKodeObjek: string | null } | null;
}

export class KomisiPalsu {
  private readonly bayar: BayarKomisiPalsu[] = [];
  private readonly i: IndukKomisi;
  constructor(induk: IndukKomisi) {
    this.i = induk;
  }

  /** The arrays a refused action puts back (palsu.ts cadangkan). */
  daftar(): unknown[][] {
    return [this.bayar];
  }

  /** The payments of the store (a test hook and the reads of a later phase). */
  daftarBayar(toko: string): BayarKomisiPalsu[] {
    return this.bayar.filter((b) => b.tokoId === toko).map((b) => ({ ...b }));
  }

  /** The body of one action; null when the action is not one of this file's. */
  jalankan(aksi: string, c: Ctx, m: M): unknown {
    if (aksi === "bayar_komisi") return this.bayarKomisi(c, m);
    if (aksi === "batalkan_bayar_komisi") return this.batalkan(c, m);
    return null;
  }

  private cekPeran(aksi: string, c: Ctx): void {
    if (!(PERAN_AKSI as Record<string, readonly string[]>)[aksi]!.includes(c.peran)) throw new Tolak("PERAN_TIDAK_BOLEH", { peran: c.peran, aksi });
  }
  private versi(m: M): void {
    if (m.versi !== 1) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "versi" });
  }

  /** The cancellation row of a payment (a 'komisi_dibayar' row of the payment that mirrors another), if any. */
  private pembatalan(b: BayarKomisiPalsu): MutasiPalsu | undefined {
    return this.i.mutasi.find((x) => x.bayarKomisiId === b.id && x.membalikMutasiId !== undefined);
  }

  /** _saldo_komisi: commissions of the store's notas naming him that have not ended minus the bruto of his payments not cancelled. */
  saldo(toko: string, penerima: string): number {
    const lahir = this.i.nota.filter((n) => n.toko_id === toko && n.komisi?.penerima_id === penerima && n.status === "aktif")
      .reduce((a, n) => a + n.komisi!.jumlah, 0);
    const dibayar = this.bayar.filter((b) => b.tokoId === toko && b.penerimaId === penerima && !this.pembatalan(b)).reduce((a, b) => a + b.bruto, 0);
    return lahir - dibayar;
  }

  /** _komisi_dibayar_nota: the bruto of the payments to the nota's recipient, not cancelled, that name it or a nota it replaced. */
  private dibayarNota(notaId: string): number {
    const penerima = this.i.nota.find((n) => n.id === notaId)?.komisi?.penerima_id;
    const rantai = new Set([notaId]);
    for (let x = this.i.nota.find((n) => n.penggantiId === notaId); x; x = this.i.nota.find((n) => n.penggantiId === x!.id)) rantai.add(x.id);
    return this.bayar.filter((b) => b.penerimaId === penerima && b.notaId !== null && rantai.has(b.notaId) && !this.pembatalan(b)).reduce((a, b) => a + b.bruto, 0);
  }
  /** _komisi_dibayar_sejak_nota (decision 414): the bruto of his payments in the store that name no nota, not cancelled, made since the first nota of the chain. */
  private dibayarSejakNota(notaId: string): number {
    const n = this.i.nota.find((x) => x.id === notaId)!;
    let awal = n;
    for (let x: NotaKomisi | undefined = n; x; x = this.i.nota.find((y) => y.penggantiId === awal.id)) awal = x;
    return this.bayar.filter((b) => b.tokoId === n.toko_id && b.penerimaId === n.komisi?.penerima_id && b.notaId === null && b.dibuatPada >= awal.waktu
      && !this.pembatalan(b)).reduce((a, b) => a + b.bruto, 0);
  }
  /** The date the nota ended (kejadian_nota.tanggal); null while it counts. */
  private berakhir(n: NotaKomisi): string | null {
    if (n.status === "aktif") return null;
    return n.berakhirTanggal ?? this.i.nota.find((x) => x.id === n.penggantiId)?.tanggal ?? this.i.hari();
  }
  /** A bayar_komisi row of any store, cancelled or not (simpan_pelanggan, decision 402). */
  pernahDibayar(penerima: string): boolean {
    return this.bayar.some((b) => b.penerimaId === penerima);
  }
  /** The nota a payment names, for Laporan pengeluaran (decision 408). */
  notaBayar(bayarKomisiId: string): { id: string; nomor: string } | null {
    const b = this.bayar.find((x) => x.id === bayarKomisiId);
    const n = b?.notaId ? this.i.nota.find((x) => x.id === b.notaId) : undefined;
    return n ? { id: n.id, nomor: n.nomor } : null;
  }

  /** _peringatan_komisi_lebih (decision 403): after a nota has ended, the warning when its recipient has been paid more than his notas still give. */
  peringatanLebih(toko: string, penerima: string | null): Jawaban["peringatan"] {
    if (penerima === null) return [];
    const lebih = -this.saldo(toko, penerima);
    if (lebih <= 0) return [];
    const nama = this.i.pelanggan.find((x) => x.id === penerima)?.nama ?? "";
    const angka = String(lebih).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return [{
      kode: "KOMISI_LEBIH_BAYAR", pesan: PESAN_KODE.KOMISI_LEBIH_BAYAR!.replace("{lebih}", angka).replace("{nama}", () => nama),
      rincian: { penerima_id: penerima, nama, lebih },
    }];
  }

  /**
   * KomisiNota (VKomisiNota): one row per nota of the store that names a commission recipient or a project, on the nota's own date, with its
   * status now, the names, the total, the commission (null when none), the tukang (the recipient, else the project's), what was paid for the
   * nota and the date it ended; filters by date range, tukang, project and status; in date, number and id order. The caller checks the role.
   */
  bacaNota(toko: string, proyek: readonly { id: string; nama: string; tukangId: string }[], f: FilterKomisiNota): BarisKomisiNota[] {
    const nama = (id: string | null) => this.i.pelanggan.find((x) => x.id === id)?.nama ?? null;
    return this.i.nota
      .filter((n) => n.toko_id === toko && (n.komisi !== null || (n.proyek_id ?? null) !== null)
        && n.tanggal >= f.dari && n.tanggal <= f.sampai && (!f.proyek || n.proyek_id === f.proyek) && (!f.status || n.status === f.status))
      .map((n): BarisKomisiNota => {
        const pr = proyek.find((x) => x.id === n.proyek_id);
        const tukang = n.komisi?.penerima_id ?? pr?.tukangId ?? "";
        return {
          tokoId: n.toko_id, notaId: n.id, nomor: n.nomor, tanggal: n.tanggal, status: n.status as BarisKomisiNota["status"],
          pelangganId: n.pelanggan_id, pembeliNama: n.pembeli.nama, proyekId: n.proyek_id ?? null, proyekNama: pr?.nama ?? null,
          penerimaId: n.komisi?.penerima_id ?? null, penerimaNama: nama(n.komisi?.penerima_id ?? null), total: BigInt(n.total),
          komisiJumlah: n.komisi ? BigInt(n.komisi.jumlah) : null, kasirUid: n.kasir_uid, kasirNama: n.kasir_nama,
          tukangId: tukang, tukangNama: nama(tukang) ?? "", dibayarNota: BigInt(this.dibayarNota(n.id)), berakhirTanggal: this.berakhir(n),
        };
      })
      .filter((r) => !f.penerima || r.tukangId === f.penerima)
      .sort((a, b) => banding(a.tanggal, b.tanggal) || banding(a.nomor, b.nomor) || banding(a.notaId, b.notaId));
  }

  /** KomisiMargin (VKomisiMargin, decision 404): +commission on the nota's date, -commission on the date it ended. The caller checks the role. */
  bacaMargin(toko: string, f: FilterKomisiMargin): BarisKomisiMargin[] {
    return this.i.nota.filter((n) => n.toko_id === toko && n.komisi)
      .flatMap((n) => {
        const dasar = {
          notaId: n.id, nomor: n.nomor, penerimaId: n.komisi!.penerima_id,
          penerimaNama: this.i.pelanggan.find((x) => x.id === n.komisi!.penerima_id)?.nama ?? "",
        };
        const jual: BarisKomisiMargin = { ...dasar, tanggal: n.tanggal, arah: "jual", jumlah: BigInt(n.komisi!.jumlah) };
        const akhir = this.berakhir(n);
        return akhir === null ? [jual] : [jual, { ...dasar, tanggal: akhir, arah: "balik", jumlah: -jual.jumlah } as BarisKomisiMargin];
      })
      .filter((r) => r.tanggal >= f.dari && r.tanggal <= f.sampai)
      .sort((a, b) => banding(a.tanggal, b.tanggal) || banding(a.arah, b.arah) || banding(a.nomor, b.nomor) || banding(a.notaId, b.notaId));
  }

  /** (decision 412) the newest payment not cancelled, of one store and recipient */
  private terakhir(toko: string, penerima: string): { terakhirBayarPada: string | null; terakhirBayarBruto: bigint | null } {
    const b = this.bayar.filter((x) => x.tokoId === toko && x.penerimaId === penerima && !this.pembatalan(x))
      .sort((x, y) => banding(y.dibuatPada, x.dibuatPada) || banding(y.id, x.id))[0];
    return { terakhirBayarPada: b?.dibuatPada ?? null, terakhirBayarBruto: b ? BigInt(b.bruto) : null };
  }

  /**
   * KomisiBelumDibayar (VKomisiBelumDibayar, decision 406): the recipients whose balance in the store is at least 1, the newest nota with a
   * commission that has not ended first, then by name and id. The caller checks the role.
   */
  bacaBelumDibayar(toko: string): BarisKomisiBelumDibayar[] {
    const terakhir = new Map<string, string>();
    for (const n of this.i.nota) {
      if (n.toko_id !== toko || !n.komisi || n.status !== "aktif") continue;
      const id = n.komisi.penerima_id;
      if (n.tanggal > (terakhir.get(id) ?? "")) terakhir.set(id, n.tanggal);
    }
    return [...terakhir]
      .flatMap(([id, notaTerakhir]) => {
        const p = this.i.pelanggan.find((x) => x.id === id);
        const saldo = this.saldo(toko, id);
        return p && saldo >= 1 ? [{ penerimaId: id, nama: p.nama, orangBadan: p.orangBadan, identitasLengkap: identitas16(p), saldo: BigInt(saldo), notaTerakhir, ...this.terakhir(toko, id) }] : [];
      })
      .sort((a, b) => banding(b.notaTerakhir, a.notaTerakhir) || a.nama.localeCompare(b.nama, "id") || banding(a.penerimaId, b.penerimaId));
  }

  /**
   * BayarKomisi (VBayarKomisi): the store's payments dated in the range, filtered by recipient and status ('dibayar' | 'dibatalkan'), in date,
   * time and id order. A cancelled payment is the one whose money row has its mirror: the mirror's note is the reason. The caller checks the role.
   */
  bacaBayar(toko: string, f: FilterBayarKomisi): BarisBayarKomisi[] {
    return this.bayar
      .filter((b) => b.tokoId === toko && b.tanggal >= f.dari && b.tanggal <= f.sampai && (!f.penerima || b.penerimaId === f.penerima))
      .map((b): BarisBayarKomisi => {
        const batal = this.pembatalan(b);
        const nota = this.i.nota.find((n) => n.id === b.notaId);
        return {
          tokoId: b.tokoId, bayarKomisiId: b.id, tanggal: b.tanggal, dibuatPada: b.dibuatPada, penerimaId: b.penerimaId, penerimaNama: b.penerimaNama,
          jenisIdentitas: b.jenisIdentitas, nomorIdentitas: b.nomorIdentitas, bruto: BigInt(b.bruto), dasarPersen: b.dasarPersen, tarifBp: b.tarifBp,
          kodeObjek: b.kodeObjek, pph21: BigInt(b.pph21), neto: BigInt(b.neto), tempat: b.tempat, sesiKasId: b.sesiKasId, notaId: b.notaId,
          notaNomor: nota?.nomor ?? null, status: batal ? "dibatalkan" : "dibayar",
          dibatalkanPada: batal?.waktu ?? null, alasanBatal: batal?.catatan ?? null, dibatalkanOleh: b.dibatalkanOleh?.uid ?? null, catatan: b.catatan,
          dibuatOleh: b.dibuatOleh, dibuatOlehNama: b.dibuatOlehNama,
          notaStatus: (nota?.status ?? null) as BarisBayarKomisi["notaStatus"], orangBadan: this.i.pelanggan.find((x) => x.id === b.penerimaId)?.orangBadan ?? "",
          dibatalkanOlehNama: b.dibatalkanOleh?.nama ?? null,
        };
      })
      .filter((b) => !f.status || b.status === f.status)
      .sort((a, b) => banding(a.tanggal, b.tanggal) || banding(a.dibuatPada, b.dibuatPada) || banding(a.bayarKomisiId, b.bayarKomisiId));
  }

  /**
   * SaldoKomisi (VSaldoKomisi): one row per recipient that has a commission on one of the store's notas (whatever its status) or a payment (cancelled
   * too) in the store; akrual = commissions of notas not ended, dibayar and pph21 = the payments not cancelled, saldo = akrual - dibayar (may be
   * negative); by name. The caller checks the role.
   */
  bacaSaldo(toko: string, penerima: string | null): BarisSaldoKomisi[] {
    const ids = new Set<string>();
    for (const n of this.i.nota) if (n.toko_id === toko && n.komisi) ids.add(n.komisi.penerima_id);
    for (const b of this.bayar) if (b.tokoId === toko) ids.add(b.penerimaId);
    return [...ids]
      .filter((id) => !penerima || id === penerima)
      .flatMap((id) => {
        const p = this.i.pelanggan.find((x) => x.id === id);
        if (!p) return [];
        const sah = this.bayar.filter((b) => b.tokoId === toko && b.penerimaId === id && !this.pembatalan(b));
        const akrual = this.i.nota.filter((n) => n.toko_id === toko && n.komisi?.penerima_id === id && n.status === "aktif").reduce((a, n) => a + n.komisi!.jumlah, 0);
        const dibayar = sah.reduce((a, b) => a + b.bruto, 0);
        return [{
          tokoId: toko, penerimaId: id, nama: p.nama, terimaKomisi: p.terimaKomisi,
          identitasLengkap: (p.jenisIdentitas === "npwp" || p.jenisIdentitas === "nik") && /^[0-9]{16}$/.test(p.nomorIdentitas ?? ""),
          akrual: BigInt(akrual), dibayar: BigInt(dibayar), pph21: BigInt(sah.reduce((a, b) => a + b.pph21, 0)), saldo: BigInt(akrual - dibayar),
          ...this.terakhir(toko, id),
        } satisfies BarisSaldoKomisi];
      })
      .sort((a, b) => a.nama.localeCompare(b.nama, "id") || (a.penerimaId < b.penerimaId ? -1 : a.penerimaId > b.penerimaId ? 1 : 0));
  }

  private jsonBayar(b: BayarKomisiPalsu): M {
    return {
      id: b.id, toko_id: b.tokoId, penerima_id: b.penerimaId, tanggal: b.tanggal, bruto: b.bruto, dasar_persen: b.dasarPersen, tarif_bp: b.tarifBp,
      kode_objek: b.kodeObjek, pph21: b.pph21, neto: b.neto, tempat: b.tempat, sesi_kas_id: b.sesiKasId, nota_id: b.notaId, penerima_nama: b.penerimaNama,
      jenis_identitas: b.jenisIdentitas, nomor_identitas: b.nomorIdentitas, catatan: b.catatan, dibuat_oleh: b.dibuatOleh,
      permintaan_aksi_id: b.permintaanAksiId, dibuat_pada: b.dibuatPada,
    };
  }
  private jsonMutasi(c: Ctx, x: MutasiPalsu): M {
    return {
      id: x.id, toko_id: x.tokoId, tempat: x.tempat, sesi_kas_id: x.sesiId, jenis: x.jenis, jumlah: x.jumlah, tanggal: c.tanggal, waktu: x.waktu, catatan: x.catatan,
      utang_supplier_lama: false, retur_toqoo: false, dibuat_oleh: c.uid, dibuat_pada: x.waktu, membalik_mutasi_id: x.membalikMutasiId ?? null,
      bayar_komisi_id: x.bayarKomisiId ?? null, bayar_komisi_dibayar: x.bayarKomisiDibayar ?? null,
    };
  }

  private bayarKomisi(c: Ctx, m: M): unknown {
    this.cekPeran("bayar_komisi", c);                                                       // 1
    this.versi(m);                                                                          // 2
    const penerimaId = bacaUuid(m, "penerima_id", true, "penerima_id")!;
    const bruto = uang(m, "bruto", true, "bruto", 1)!;
    const tempat = bacaPilihan(m, "tempat", true, "tempat", ["laci", "kas", "rekening"]) as "laci" | "kas" | "rekening";
    const notaId = bacaUuid(m, "nota_id", false, "nota_id");
    const catatan = bacaTeks(m, "catatan", false, "catatan", 200);
    const tampil = uang(m, "neto_tampil", true, "neto_tampil", 0)!;
    const saldoTampil = uang(m, "saldo_tampil", notaId === null, "saldo_tampil", -9_000_000_000_000);   // [rev 3.54] (decision 413)
    if (tempat !== "laci" && c.peran !== "pemilik") throw new Tolak("PERAN_TIDAK_BOLEH", { kolom: "tempat", peran: c.peran, toko_id: c.toko });
    let sesiId: string | null = null;                                                       // 4
    if (tempat === "laci") sesiId = this.i.sesiHariIni(c);
    else if (c.tanggal < this.i.mulaiJual(c.toko)) throw new Tolak("BELUM_MULAI_JUAL", { mulai_jual: this.i.mulaiJual(c.toko) });
    const p = this.i.pelanggan.find((x) => x.id === penerimaId);                            // 5
    if (!p || p.id === PELANGGAN_UMUM_ID) throw new Tolak("KOMISI_PENERIMA_TIDAK_VALID", { penerima_id: penerimaId });
    if (p.orangBadan === "badan") throw new Tolak("KOMISI_BADAN_DITAHAN", { penerima_id: p.id });   // [rev 3.54] (decision 401)
    if (notaId !== null && !this.i.nota.some((n) => n.id === notaId && n.toko_id === c.toko && n.komisi?.penerima_id === p.id)) {   // 6
      throw new Tolak("NOTA_TIDAK_DITEMUKAN", { nota_id: notaId });
    }
    if (notaId !== null && this.i.nota.some((n) => n.id === notaId && n.status !== "aktif")) throw new Tolak("NOTA_SUDAH_BERAKHIR", { nota_id: notaId });   // 6b (decision 399)
    const pj = this.i.pajakBerlaku(c.toko, c.tanggal);                                      // 7
    if (!pj) throw new Tolak("PENGATURAN_PAJAK_TIDAK_ADA", { tanggal: c.tanggal });
    let potong;
    try { potong = potongKomisi(bruto, pj.komisiDasarPersen, pj.komisiTarifBp); } catch (e) { throw new Tolak((e as { kode?: string }).kode ?? "MUATAN_TIDAK_VALID"); }
    const saldo = this.saldo(c.toko, p.id);                                                 // 8
    if (saldoTampil !== null && saldoTampil !== saldo) {                                    // [rev 3.54] (decision 413)
      const t = this.terakhir(c.toko, p.id);
      throw new Tolak("KOMISI_SALDO_BERUBAH", { saldo, terakhir_bayar_pada: t.terakhirBayarPada, terakhir_bayar_bruto: t.terakhirBayarBruto === null ? null : Number(t.terakhirBayarBruto) });
    }
    let batas = saldo;                                                                      // [rev 3.54] (decisions 400, 414) and by its nota
    if (notaId !== null) batas = Math.min(saldo, this.i.nota.find((n) => n.id === notaId)!.komisi!.jumlah - this.dibayarNota(notaId) - this.dibayarSejakNota(notaId));
    if (bruto > batas) throw new Tolak("KOMISI_MELEBIHI_SALDO", { saldo: batas });
    if (pj.komisiDasarPersen > 0 && pj.komisiTarifBp > 0 && !((p.jenisIdentitas === "npwp" || p.jenisIdentitas === "nik") && /^[0-9]{16}$/.test(p.nomorIdentitas ?? ""))) {   // 9 (decision 399: judged on the rate, not on this payment's pph21)
      throw new Tolak("KOMISI_PERLU_IDENTITAS", { penerima_id: p.id });
    }
    if (potong.neto < 1) throw new Tolak("KOMISI_TIDAK_VALID", { bruto, pph21: potong.pph21 });
    if (tampil !== potong.neto) throw new Tolak("KOMISI_BERUBAH", { bruto, pph21: potong.pph21, neto: potong.neto });   // 10
    if (tempat === "kas") cekSaldoKas(this.i.mutasi, c.toko, potong.neto);                  // 11
    const b: BayarKomisiPalsu = {                                                           // 12
      id: this.i.idBaru("c9b"), tokoId: c.toko, penerimaId: p.id, tanggal: c.tanggal, bruto, dasarPersen: pj.komisiDasarPersen, tarifBp: pj.komisiTarifBp,
      kodeObjek: pj.komisiKodeObjek ?? null, pph21: potong.pph21, neto: potong.neto, tempat, sesiKasId: sesiId, notaId, penerimaNama: p.nama,
      jenisIdentitas: p.jenisIdentitas, nomorIdentitas: p.nomorIdentitas, catatan, dibuatOleh: c.uid, dibuatOlehNama: c.nama, permintaanAksiId: c.kunci, dibuatPada: c.waktu,
    };
    this.bayar.push(b);
    const u: MutasiPalsu = {
      id: this.i.idBaru("f9"), tokoId: c.toko, tempat, sesiId, jenis: "komisi_dibayar", jumlah: -potong.neto, waktu: c.waktu, dibuatOleh: c.nama,
      catatan: `Komisi ${p.nama}${catatan ? `; ${catatan}` : ""}`.slice(0, 200), bayarKomisiId: b.id, bayarKomisiDibayar: b.id,
    };
    this.i.mutasi.push(u);
    return { bayar_komisi: this.jsonBayar(b), mutasi_uang: this.jsonMutasi(c, u), saldo: this.saldo(c.toko, p.id) };
  }

  private batalkan(c: Ctx, m: M): unknown {
    this.cekPeran("batalkan_bayar_komisi", c);                                              // 1
    this.versi(m);                                                                          // 2
    const id = bacaUuid(m, "bayar_komisi_id", true, "bayar_komisi_id")!;
    const alasan = bacaTeks(m, "alasan", false, "alasan", 200);
    if (alasan === null) throw new Tolak("ALASAN_WAJIB", { kolom: "alasan" });
    const b = this.bayar.find((x) => x.id === id && x.tokoId === c.toko);                  // 4
    if (!b) throw new Tolak("BAYAR_KOMISI_TIDAK_DITEMUKAN", { bayar_komisi_id: id });
    const batal = this.pembatalan(b);                                                       // 5
    if (batal) throw new Tolak("BAYAR_KOMISI_SUDAH_BATAL", { bayar_komisi_id: b.id, pembatalan_id: batal.id });
    const asal = this.i.mutasi.find((x) => x.bayarKomisiDibayar === b.id)!;
    const sesiId = b.tempat === "laci" ? this.i.sesiHariIni(c) : null;                      // 6
    const u: MutasiPalsu = {                                                                // 7
      id: this.i.idBaru("f9"), tokoId: c.toko, tempat: asal.tempat, sesiId, jenis: "komisi_dibayar", jumlah: -asal.jumlah, waktu: c.waktu, dibuatOleh: c.nama,
      catatan: alasan, membalikMutasiId: asal.id, bayarKomisiId: b.id, bayarKomisiDibayar: null,
    };
    this.i.mutasi.push(u);
    b.dibatalkanOleh = { uid: c.uid, nama: c.nama };
    return { bayar_komisi_id: b.id, mutasi_uang: this.jsonMutasi(c, u), saldo: this.saldo(c.toko, b.penerimaId) };
  }
}
