// The commission payment of the fake backend (spec [rev 3.53], decisions 389-392): bayar_komisi and batalkan_bayar_komisi, written to the
// order and the refusals of `_aksi_bayar_komisi` and `_aksi_batalkan_bayar_komisi` (db/migrations/0485_aksi_komisi.sql): the roles (kas and
// rekening are the owner's), the drawer's open session of today for 'laci', the recipient (never Umum), the nota of this store naming him,
// PPh 21 and the neto by potongKomisi from the tax row in force, the balance (commissions of notas that have not ended minus the bruto of
// payments not cancelled), the identity PPh 21 needs (whenever the rate is above 0), the refusal of an ended nota, the neto the screen showed, and the money row 'komisi_dibayar' of -neto (the drawer's
// expected cash follows). The cancellation is the plus mirror row (owner only). [Builder decision] The fake is not the authority: no store
// lock and no audit rows; a refused action is rolled back by the adapter (palsu.ts cadangkan). All data is invented.
// [rev 3.54] (decision 400) A payment by anyone but the pemilik needs the approval of kind 'komisi' (judged last); `rincianMinta` is the komisi
// branch of minta_persetujuan (`_minta_persetujuan_pembelian`). [review of rev 3.54] Both read the payload's six keys in one fixed form
// (_rincian_komisi) and run the same checks (_periksa_komisi); the request stores the recipient's name and identity with the six keys, and a
// recipient changed since, or a decider who is no longer pemilik, stops the payment.
import { PERAN_AKSI } from "@pos/kontrak";
import { potongKomisi } from "@pos/hitung";
import { PELANGGAN_UMUM_ID, type NotaLengkap } from "./jenis.ts";
import type { BarisBayarKomisi, BarisKomisiNota, BarisSaldoKomisi, FilterBayarKomisi, FilterKomisiNota } from "./jenis-laporan.ts";
import { cekSaldoKas, type Ctx, kanon, type M, type MutasiPalsu, Tolak } from "./palsu-dasar.ts";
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
}

export interface IndukKomisi {
  mutasi: MutasiPalsu[];
  /** the notas of every store (status 'aktif' = not ended) */
  nota: readonly (NotaLengkap & { status: string })[];
  pelanggan: readonly PelangganPalsu[];
  idBaru: (awal: string) => string;
  /** the store's first selling day (toko.mulai_jual) */
  mulaiJual: (toko: string) => string;
  /** _sesi_hari_ini: today's open session id; SESI_KAS_BELUM_DIBUKA / SESI_KAS_HARI_LALU */
  sesiHariIni: (c: Ctx) => string;
  /** _pengaturan_pajak_berlaku */
  pajakBerlaku: (toko: string, tanggal: string) => { komisiDasarPersen: number; komisiTarifBp: number; komisiKodeObjek: string | null } | null;
  /** _pakai_persetujuan (keys 'muatan', 'oleh_pemilik') */
  pakai: (c: Ctx, idP: string, jenis: string, nilai: number | null, cocok: M) => void;
  /** the approval request of this store, if any */
  permintaan: (toko: string, id: string) => { jenisAksi: string; rincian: unknown; dipakai: boolean } | undefined;
}

/** _potret_penerima_komisi: the recipient as the owner sees him in the request. */
const potret = (p: PelangganPalsu) => ({ penerima_nama: p.nama, jenis_identitas: p.jenisIdentitas, nomor_identitas: p.nomorIdentitas });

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

  /** _rincian_komisi: the payload's six keys in one fixed form (absent, null or blank = null; any other key dropped). */
  private bentuk(m: M, awalan: string) {
    return {
      penerima_id: bacaUuid(m, "penerima_id", true, `${awalan}penerima_id`)!,
      bruto: uang(m, "bruto", true, `${awalan}bruto`, 1)!,
      tempat: bacaPilihan(m, "tempat", true, `${awalan}tempat`, ["laci", "kas", "rekening"]) as "laci" | "kas" | "rekening",
      nota_id: bacaUuid(m, "nota_id", false, `${awalan}nota_id`),
      catatan: bacaTeks(m, "catatan", false, `${awalan}catatan`, 200),
      neto_tampil: uang(m, "neto_tampil", true, `${awalan}neto_tampil`, 0)!,
    };
  }

  /** _periksa_komisi: steps 5-10 of bayar_komisi, run by the payment and by the request of its approval. */
  private periksa(c: Ctx, r: ReturnType<KomisiPalsu["bentuk"]>) {
    const { penerima_id: penerimaId, bruto, nota_id: notaId } = r;
    const p = this.i.pelanggan.find((x) => x.id === penerimaId);                            // 5
    if (!p || p.id === PELANGGAN_UMUM_ID) throw new Tolak("KOMISI_PENERIMA_TIDAK_VALID", { penerima_id: penerimaId });
    if (notaId !== null && !this.i.nota.some((n) => n.id === notaId && n.toko_id === c.toko && n.komisi?.penerima_id === p.id)) {   // 6
      throw new Tolak("NOTA_TIDAK_DITEMUKAN", { nota_id: notaId });
    }
    if (notaId !== null && this.i.nota.some((n) => n.id === notaId && n.status !== "aktif")) throw new Tolak("NOTA_SUDAH_BERAKHIR", { nota_id: notaId });   // 6b (decision 399)
    const pj = this.i.pajakBerlaku(c.toko, c.tanggal);                                      // 7
    if (!pj) throw new Tolak("PENGATURAN_PAJAK_TIDAK_ADA", { tanggal: c.tanggal });
    let potong;
    try { potong = potongKomisi(bruto, pj.komisiDasarPersen, pj.komisiTarifBp); } catch (e) { throw new Tolak((e as { kode?: string }).kode ?? "MUATAN_TIDAK_VALID"); }
    const saldo = this.saldo(c.toko, p.id);                                                 // 8
    if (bruto > saldo) throw new Tolak("KOMISI_MELEBIHI_SALDO", { saldo });
    // [review of rev 3.54] the payments naming a nota may not together exceed that nota's commission
    if (notaId !== null) {
      const sisa = this.i.nota.find((n) => n.id === notaId)!.komisi!.jumlah
        - this.bayar.filter((b) => b.notaId === notaId && !this.pembatalan(b)).reduce((a, b) => a + b.bruto, 0);
      if (bruto > sisa) throw new Tolak("KOMISI_MELEBIHI_SALDO", { saldo: sisa, nota_id: notaId });
    }
    if (pj.komisiDasarPersen > 0 && pj.komisiTarifBp > 0 && !((p.jenisIdentitas === "npwp" || p.jenisIdentitas === "nik") && /^[0-9]{16}$/.test(p.nomorIdentitas ?? ""))) {   // 9 (decision 399: judged on the rate, not on this payment's pph21)
      throw new Tolak("KOMISI_PERLU_IDENTITAS", { penerima_id: p.id });
    }
    if (potong.neto < 1) throw new Tolak("KOMISI_TIDAK_VALID", { bruto, pph21: potong.pph21 });
    if (r.neto_tampil !== potong.neto) throw new Tolak("KOMISI_BERUBAH", { bruto, pph21: potong.pph21, neto: potong.neto });   // 10
    return { p, pj, potong };
  }

  /** minta_persetujuan of kind 'komisi' (the caller checked the role): the six keys (the place: laci for anyone but the pemilik), the
   *  payment's own checks, and the recipient's name and identity as they are now; nilai_banding = bruto. */
  rincianMinta(c: Ctx, rincian: M): { rincian: M; nilai: number } {
    const r = this.bentuk(rincian, "rincian.");
    if (r.tempat !== "laci" && c.peran !== "pemilik") throw new Tolak("PERAN_TIDAK_BOLEH", { kolom: "tempat", peran: c.peran, toko_id: c.toko });
    const { p } = this.periksa(c, r);
    return { rincian: { ...r, ...potret(p) }, nilai: r.bruto };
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

  /**
   * BayarKomisi (VBayarKomisi): the store's payments dated in the range, filtered by recipient and status ('dibayar' | 'dibatalkan'), in date,
   * time and id order. A cancelled payment is the one whose money row has its mirror: the mirror's note is the reason. The caller checks the role.
   */
  bacaBayar(toko: string, f: FilterBayarKomisi): BarisBayarKomisi[] {
    const urut = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    return this.bayar
      .filter((b) => b.tokoId === toko && b.tanggal >= f.dari && b.tanggal <= f.sampai && (!f.penerima || b.penerimaId === f.penerima))
      .map((b): BarisBayarKomisi => {
        const batal = this.pembatalan(b);
        return {
          tokoId: b.tokoId, bayarKomisiId: b.id, tanggal: b.tanggal, dibuatPada: b.dibuatPada, penerimaId: b.penerimaId, penerimaNama: b.penerimaNama,
          jenisIdentitas: b.jenisIdentitas, nomorIdentitas: b.nomorIdentitas, bruto: BigInt(b.bruto), dasarPersen: b.dasarPersen, tarifBp: b.tarifBp,
          kodeObjek: b.kodeObjek, pph21: BigInt(b.pph21), neto: BigInt(b.neto), tempat: b.tempat, sesiKasId: b.sesiKasId, notaId: b.notaId,
          notaNomor: this.i.nota.find((n) => n.id === b.notaId)?.nomor ?? null, status: batal ? "dibatalkan" : "dibayar",
          dibatalkanPada: batal?.waktu ?? null, alasanBatal: batal?.catatan ?? null, dibatalkanOleh: batal?.dibuatOleh ?? null, catatan: b.catatan,
          dibuatOleh: b.dibuatOleh, dibuatOlehNama: b.dibuatOlehNama,
        };
      })
      .filter((b) => !f.status || b.status === f.status)
      .sort((a, b) => urut(a.tanggal, b.tanggal) || urut(a.dibuatPada, b.dibuatPada) || urut(a.bayarKomisiId, b.bayarKomisiId));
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
      bayar_komisi_id: x.bayarKomisiId ?? null, bayar_komisi_dibayar: x.bayarKomisiDibayar ?? null, persetujuan_id: x.persetujuanId ?? null,
    };
  }

  private bayarKomisi(c: Ctx, m: M): unknown {
    this.cekPeran("bayar_komisi", c);                                                       // 1
    this.versi(m);                                                                          // 2
    const r = this.bentuk(m, "");
    const { bruto, tempat, nota_id: notaId, catatan } = r;
    const setuju = bacaUuid(m, "persetujuan_id", false, "persetujuan_id");
    if (tempat !== "laci" && c.peran !== "pemilik") throw new Tolak("PERAN_TIDAK_BOLEH", { kolom: "tempat", peran: c.peran, toko_id: c.toko });
    let sesiId: string | null = null;                                                       // 4
    if (tempat === "laci") sesiId = this.i.sesiHariIni(c);
    else if (c.tanggal < this.i.mulaiJual(c.toko)) throw new Tolak("BELUM_MULAI_JUAL", { mulai_jual: this.i.mulaiJual(c.toko) });
    const { p, pj, potong } = this.periksa(c, r);                                           // 5-10
    if (tempat === "kas") cekSaldoKas(this.i.mutasi, c.toko, potong.neto);                  // 11
    // [rev 3.54] the approval last, so a payment refused above keeps it; a persetujuan_id sent is used, by any role
    if (c.peran !== "pemilik" && setuju === null) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "persetujuan_id" });
    if (setuju !== null) {
      const kini = potret(p);
      const q = this.i.permintaan(c.toko, setuju);
      const x = (q?.rincian ?? {}) as M;
      if (q && q.jenisAksi === "komisi" && !q.dipakai && x.penerima_id === p.id
        && kanon({ penerima_nama: x.penerima_nama ?? null, jenis_identitas: x.jenis_identitas ?? null, nomor_identitas: x.nomor_identitas ?? null }) !== kanon(kini)) {
        throw new Tolak("PERSETUJUAN_TIDAK_COCOK", { persetujuan_id: setuju, kolom: "penerima" });
      }
      this.i.pakai(c, setuju, "komisi", bruto, { muatan: { ...r, ...kini }, oleh_pemilik: true });
    }
    const b: BayarKomisiPalsu = {                                                           // 12
      id: this.i.idBaru("c9b"), tokoId: c.toko, penerimaId: p.id, tanggal: c.tanggal, bruto, dasarPersen: pj.komisiDasarPersen, tarifBp: pj.komisiTarifBp,
      kodeObjek: pj.komisiKodeObjek ?? null, pph21: potong.pph21, neto: potong.neto, tempat, sesiKasId: sesiId, notaId, penerimaNama: p.nama,
      jenisIdentitas: p.jenisIdentitas, nomorIdentitas: p.nomorIdentitas, catatan, dibuatOleh: c.uid, dibuatOlehNama: c.nama, permintaanAksiId: c.kunci, dibuatPada: c.waktu,
    };
    this.bayar.push(b);
    const u: MutasiPalsu = {
      id: this.i.idBaru("f9"), tokoId: c.toko, tempat, sesiId, jenis: "komisi_dibayar", jumlah: -potong.neto, waktu: c.waktu, dibuatOleh: c.nama,
      catatan: `Komisi ${p.nama}${catatan ? `; ${catatan}` : ""}`.slice(0, 200), bayarKomisiId: b.id, bayarKomisiDibayar: b.id, persetujuanId: setuju,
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
    return { bayar_komisi_id: b.id, mutasi_uang: this.jsonMutasi(c, u), saldo: this.saldo(c.toko, b.penerimaId) };
  }
}

/**
 * KomisiNota (VKomisiNota, schema.gql): one row per nota of the store that names a commission recipient or a project, on the nota's own
 * date, with its status now, the recipient's and the project's names, the total and the commission (null when none); filters by date range,
 * recipient, project and status; in date, number and id order. The caller checks the role (the owner only).
 */
export function komisiNota(
  toko: string,
  nota: readonly (NotaLengkap & { status: string })[],
  pelanggan: readonly { id: string; nama: string }[],
  proyek: readonly { id: string; nama: string }[],
  f: FilterKomisiNota,
): BarisKomisiNota[] {
  return nota
    .filter((n) => n.toko_id === toko && (n.komisi !== null || (n.proyek_id ?? null) !== null)
      && n.tanggal >= f.dari && n.tanggal <= f.sampai
      && (!f.penerima || n.komisi?.penerima_id === f.penerima) && (!f.proyek || n.proyek_id === f.proyek) && (!f.status || n.status === f.status))
    .map((n): BarisKomisiNota => ({
      tokoId: n.toko_id, notaId: n.id, nomor: n.nomor, tanggal: n.tanggal, status: n.status as BarisKomisiNota["status"],
      pelangganId: n.pelanggan_id, pembeliNama: n.pembeli.nama, proyekId: n.proyek_id ?? null,
      proyekNama: proyek.find((x) => x.id === n.proyek_id)?.nama ?? null, penerimaId: n.komisi?.penerima_id ?? null,
      penerimaNama: pelanggan.find((x) => x.id === n.komisi?.penerima_id)?.nama ?? null, total: BigInt(n.total),
      komisiJumlah: n.komisi ? BigInt(n.komisi.jumlah) : null, kasirUid: n.kasir_uid, kasirNama: n.kasir_nama,
    }))
    .sort((a, b) => (a.tanggal < b.tanggal ? -1 : a.tanggal > b.tanggal ? 1 : 0) || (a.nomor < b.nomor ? -1 : a.nomor > b.nomor ? 1 : 0)
      || (a.notaId < b.notaId ? -1 : a.notaId > b.notaId ? 1 : 0));
}
