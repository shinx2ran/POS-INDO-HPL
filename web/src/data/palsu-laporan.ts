// The fake backend's report reads (spec 8.4), computed from the fake's in-memory data where it keeps it (stock
// from the items, sales lines and the money per day from the notas and payments, receivables from the tempo
// notas) and from a few fixed invented rows where it keeps none (month-end stock, opening debts, the stock
// settlement rows). The fake has no cost layers: the invented cost of an item is 70% of its first selling unit's
// standard price. NOT the authority: the real rules live in the views of schema.gql. All data is invented.
import type {
  BarisHarian,
  BarisMargin,
  BarisPenjualan,
  BarisPiutang,
  BarisStok,
  BarisStokBulan,
  BarisStokBulanNilai,
  BarisStokNilai,
  FilterHarian,
  FilterMargin,
  FilterPenjualan,
  FilterPiutang,
  FilterStok,
  FilterStokBulan,
  KelompokUmur,
} from "./jenis-laporan.ts";
import type { NotaLengkap } from "./jenis.ts";
import { type BarangPalsu, bb, milli } from "./palsu-dasar.ts";

export interface NotaLap extends NotaLengkap {
  status: "aktif" | "diganti" | "dibatalkan";
  penggantiId?: string | null;
  /** the WIB date of the Koreksi or Batalkan that ended it (kejadian_nota.tanggal) */
  berakhirTanggal?: string;
}

export interface DataLaporan {
  /** the store read */
  toko: string;
  /** today, WIB */
  hari: string;
  /** true for the store that carries the fixed invented rows (the CV) */
  tetap: boolean;
  barang: BarangPalsu[];
  nota: NotaLap[];
  pelunasan: { notaId: string; metode: string; jumlah: number; tanggal: string }[];
  pelanggan: { id: string; kode: string; nama: string }[];
}

/** numeric(14,3) text of thousandths */
export function qty3(m: bigint): string {
  const neg = m < 0n;
  const x = neg ? -m : m;
  return `${neg ? "-" : ""}${x / 1000n}.${(x % 1000n).toString().padStart(3, "0")}`;
}

/** The invented cost per base unit of an item. */
export function biaya(b: BarangPalsu): bigint {
  const h = b.satuan[0]?.harga.standar ?? 0;
  return BigInt(Math.floor((h * 70) / 100));
}

const nilaiQty = (m: bigint, b: bigint): bigint => bb(m * b, 1000n);

function urut<T>(a: T[], ...kunci: ((x: T) => string)[]): T[] {
  return [...a].sort((x, y) => {
    for (const k of kunci) {
      const c = k(x).localeCompare(k(y));
      if (c) return c;
    }
    return 0;
  });
}

function barangToko(d: DataLaporan, f: { kategori?: string | null; aktif?: boolean }): BarangPalsu[] {
  return d.barang.filter((b) => b.tokoId === d.toko && (!f.kategori || b.kategori === f.kategori) && (f.aktif === undefined || b.aktif === f.aktif));
}

export function laporanStok(d: DataLaporan, f: FilterStok): BarisStok[] {
  const baris = barangToko(d, f).map((b): BarisStok => {
    const min = b.stokMinimum === null ? null : milli(b.stokMinimum);
    const terbuka = b.stokMilli < 0n ? -b.stokMilli : 0n;
    return {
      barangId: b.id, kode: b.kode, nama: b.nama, kategori: b.kategori, satuanDasar: b.satuanDasar, aktif: b.aktif, stok: qty3(b.stokMilli),
      stokMinimum: b.stokMinimum === null ? null : qty3(min!), diBawahMinimum: min !== null && b.stokMilli < min, qtyTerbuka: qty3(terbuka),
      adaStokMinus: terbuka > 0n, supplierUtamaId: null, supplierUtama: null, supplierUtamaTertunda: false,
    };
  }).filter((r) => (f.diBawahMinimum === undefined || r.diBawahMinimum === f.diBawahMinimum) && (f.adaStokMinus === undefined || r.adaStokMinus === f.adaStokMinus));
  return urut(baris, (r) => r.kategori ?? "", (r) => r.kode);
}

export function laporanStokNilai(d: DataLaporan, f: FilterStok): BarisStokNilai[] {
  return laporanStok(d, f).map((r) => {
    const b = d.barang.find((x) => x.id === r.barangId)!;
    const c = biaya(b);
    const nilai = b.stokMilli > 0n ? nilaiQty(b.stokMilli, c) : 0n;
    const terbuka = nilaiQty(milli(r.qtyTerbuka), c);
    return { ...r, nilaiStok: nilai - terbuka, nilaiLapisan: nilai, nilaiTerbukaSementara: terbuka, biayaTerakhir: c };
  });
}

/** Fixed invented month ends: Nov 2026 (10 more than now) and Dec 2026 (now), per item of the CV. */
export function stokAkhirBulan(d: DataLaporan, f: FilterStokBulan): BarisStokBulan[] {
  if (!d.tetap) return [];
  const bulan = [{ bulan: "2026-11-01", akhir: "2026-11-30", lebih: 10_000n }, { bulan: "2026-12-01", akhir: "2026-12-31", lebih: 0n }];
  const baris = barangToko(d, f).flatMap((b) => bulan.filter((m) => m.akhir >= f.dari && m.akhir <= f.sampai).map((m): BarisStokBulan => ({
    barangId: b.id, kode: b.kode, nama: b.nama, kategori: b.kategori, satuanDasar: b.satuanDasar, aktif: b.aktif, bulan: m.bulan, akhirBulan: m.akhir,
    stokAkhir: qty3(b.stokMilli + m.lebih),
  })));
  return urut(baris, (r) => r.kode, (r) => r.akhirBulan);
}

export function stokAkhirBulanNilai(d: DataLaporan, f: FilterStokBulan): BarisStokBulanNilai[] {
  return stokAkhirBulan(d, f).map((r) => ({ ...r, nilaiAkhir: nilaiQty(milli(r.stokAkhir), biaya(d.barang.find((x) => x.id === r.barangId)!)) }));
}

function tanggalAkhir(d: DataLaporan, n: NotaLap): string {
  return n.berakhirTanggal ?? (n.penggantiId ? d.nota.find((x) => x.id === n.penggantiId)?.tanggal : null) ?? d.hari;
}

/** The nota line events: 'jual' on the nota's date and, for an ended nota, the mirrored 'balik' on its end date. */
export function laporanPenjualan(d: DataLaporan, f: FilterPenjualan): BarisPenjualan[] {
  const hasil: BarisPenjualan[] = [];
  for (const n of d.nota.filter((x) => x.toko_id === d.toko)) {
    const metode = [...new Set(n.pembayaran.filter((p) => p.jenis === "pada_nota" || p.jenis === "pindahan").map((p) => p.metode))].sort().join(",") || null;
    const acara: { arah: "jual" | "balik"; tanggal: string; tanda: bigint }[] = [{ arah: "jual", tanggal: n.tanggal, tanda: 1n }];
    if (n.status !== "aktif") acara.push({ arah: "balik", tanggal: tanggalAkhir(d, n), tanda: -1n });
    for (const e of acara) {
      for (const bn of n.baris) {
        const br = d.barang.find((x) => x.id === bn.barang_id);
        const qtyM = milli(bn.qty) * e.tanda;
        hasil.push({
          tanggal: e.tanggal, arah: e.arah, notaId: n.id, barisNotaId: `${n.id}:${bn.no_baris}`, nomor: n.nomor, tanggalNota: n.tanggal, asal: n.asal,
          jenisNota: n.jenis_nota, status: n.status, kasirUid: n.kasir_uid, kasirNama: n.kasir_nama, diakhiriOleh: e.arah === "balik" ? n.kasir_uid : null,
          pelangganId: n.pelanggan_id, pembeliNama: n.pembeli.nama, metode, jenisBaris: bn.jenis_baris, barangId: bn.barang_id, kodeBarang: bn.kode_barang,
          namaBarang: bn.nama_barang, kategori: br?.kategori ?? null, satuan: bn.satuan, qty: qty3(qtyM), qtyDasar: qty3((qtyM * milli(bn.isi ?? "1")) / 1000n),
          jumlah: e.tanda * BigInt(bn.jumlah), hargaJual: e.tanda * BigInt(bn.harga_jual), dppNilaiLain: e.tanda * BigInt(bn.dpp_nilai_lain),
          ppn: e.tanda * BigInt(bn.ppn), ppnTidakDikurangi: 0n, pembulatan: e.tanda * BigInt(bn.pembulatan),
        });
      }
    }
  }
  return urut(hasil.filter((r) => r.tanggal >= f.dari && r.tanggal <= f.sampai
    && (!f.kasir || r.kasirUid === f.kasir) && (!f.pelanggan || r.pelangganId === f.pelanggan) && (!f.barang || r.barangId === f.barang)
    && (!f.kategori || r.kategori === f.kategori) && (!f.metode || (r.metode ?? "").includes(f.metode)) && (!f.jenisNota || r.jenisNota === f.jenisNota)),
  (r) => r.tanggal, (r) => r.nomor, (r) => (r.arah === "jual" ? "0" : "1"), (r) => r.barisNotaId);
}

/** Per day and method (decision 262): pada_nota in, pengembalian and an ended nota's credit back, pindahan and pelunasan apart. */
export function penjualanHarian(d: DataLaporan, f: FilterHarian): BarisHarian[] {
  const peta = new Map<string, BarisHarian>();
  const ambil = (tanggal: string, metode: string): BarisHarian => {
    const k = `${tanggal}|${metode}`;
    let r = peta.get(k);
    if (!r) peta.set(k, (r = { tanggal, metode, masuk: 0n, kembali: 0n, jumlah: 0n, pindahan: 0n, pelunasan: 0n }));
    return r;
  };
  const notaToko = d.nota.filter((x) => x.toko_id === d.toko);
  for (const n of notaToko) {
    for (const p of n.pembayaran) {
      const r = ambil(n.tanggal, p.metode);
      if (p.jenis === "pada_nota") r.masuk += BigInt(p.jumlah);
      else if (p.jenis === "pengembalian") r.kembali += BigInt(p.jumlah);
      else if (p.jenis === "pindahan") r.pindahan += BigInt(p.jumlah);
      else if (p.jenis === "pelunasan") r.pelunasan += BigInt(p.jumlah);
    }
    if (n.status !== "aktif") {
      const kredit = n.pembayaran.filter((p) => p.jenis === "pada_nota" && p.metode === "tempo").reduce((a, p) => a + BigInt(p.jumlah), 0n);
      if (kredit > 0n) ambil(tanggalAkhir(d, n), "tempo").kembali += kredit;
    }
  }
  for (const p of d.pelunasan.filter((x) => notaToko.some((n) => n.id === x.notaId))) ambil(p.tanggal, p.metode).pelunasan += BigInt(p.jumlah);
  const hasil = [...peta.values()].map((r) => ({ ...r, jumlah: r.masuk - r.kembali }));
  return urut(hasil.filter((r) => r.tanggal >= f.dari && r.tanggal <= f.sampai && (!f.metode || r.metode === f.metode)), (r) => r.tanggal, (r) => r.metode);
}

/** Margin: the line events at the invented cost, plus two fixed settlement rows dated today (decision 258). */
export function penjualanMargin(d: DataLaporan, f: FilterMargin): BarisMargin[] {
  const garis = laporanPenjualan(d, { dari: f.dari, sampai: f.sampai, kasir: f.kasir, pelanggan: f.pelanggan, barang: f.barang, kategori: f.kategori, jenisNota: f.jenisNota })
    .map((r): BarisMargin => {
      const b = d.barang.find((x) => x.id === r.barangId);
      const hpp = r.jenisBaris === "barang" && b ? nilaiQty(milli(r.qtyDasar), biaya(b)) : 0n;
      return {
        tanggal: r.tanggal, arah: r.arah, notaId: r.notaId, barisNotaId: r.barisNotaId, nomor: r.nomor, jenisNota: r.jenisNota, kasirUid: r.kasirUid,
        pelangganId: r.pelangganId, jenisBaris: r.jenisBaris, barangId: r.barangId, kodeBarang: r.kodeBarang, namaBarang: r.namaBarang, kategori: r.kategori,
        qtyDasar: r.qtyDasar, hargaJual: r.hargaJual, hpp, margin: r.hargaJual - hpp, selisihStok: 0n,
      };
    });
  const tetap: BarisMargin[] = [];
  const b = d.tetap ? d.barang.find((x) => x.tokoId === d.toko && x.kode === "HPL-0001") : undefined;
  if (b && d.hari >= f.dari && d.hari <= f.sampai) {
    const dasar = { tanggal: d.hari, notaId: null, barisNotaId: null, nomor: null, jenisNota: null, kasirUid: null, pelangganId: null, jenisBaris: null,
      barangId: b.id, kodeBarang: b.kode, namaBarang: b.nama, kategori: b.kategori, qtyDasar: "0.000", hargaJual: 0n };
    tetap.push({ ...dasar, arah: "penyesuaian_hpp", hpp: 3000n, margin: -3000n, selisihStok: 0n });
    tetap.push({ ...dasar, arah: "selisih_stok", hpp: 0n, margin: 0n, selisihStok: -1500n });
  }
  const ada = (v: string | null | undefined, w: string | null | undefined) => !w || v === w;
  return [...garis, ...tetap].filter((r) => ada(r.arah, f.arah) && ada(r.kasirUid, f.kasir) && ada(r.pelangganId, f.pelanggan) && ada(r.barangId, f.barang)
    && ada(r.kategori, f.kategori) && ada(r.jenisNota, f.jenisNota));
}

export function kelompokUmur(umur: number): KelompokUmur {
  return umur <= 0 ? "belum" : umur <= 30 ? "1-30" : umur <= 60 ? "31-60" : umur <= 90 ? "61-90" : ">90";
}

const hariAntara = (a: string, b: string): number => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);

/** The tempo notas still owing, plus two fixed opening debts (one loaded later) for the CV. */
export function piutangUmur(d: DataLaporan, f: FilterPiutang): BarisPiutang[] {
  const hasil: BarisPiutang[] = [];
  for (const n of d.nota.filter((x) => x.toko_id === d.toko && x.status === "aktif")) {
    const awal = n.pembayaran.filter((p) => p.metode === "tempo" && p.jenis === "pada_nota").reduce((a, p) => a + BigInt(p.jumlah), 0n);
    const lunas = d.pelunasan.filter((p) => p.notaId === n.id).reduce((a, p) => a + BigInt(p.jumlah), 0n);
    if (awal - lunas <= 0n) continue;
    const pel = d.pelanggan.find((x) => x.id === n.pelanggan_id);
    const jt = n.jatuh_tempo ?? n.tanggal;
    const umur = hariAntara(d.hari, jt);
    hasil.push({
      pelangganId: n.pelanggan_id, pelangganKode: pel?.kode ?? "", pelangganNama: pel?.nama ?? n.pembeli.nama, jenis: "nota", notaId: n.id, piutangAwalId: null,
      nomor: n.nomor, tanggal: n.tanggal, jatuhTempo: jt, jumlahAwal: awal, sisa: awal - lunas, umurHari: umur, kelompokUmur: kelompokUmur(umur),
      lewat: jt < d.hari, batchSaldoAwalId: null, nomorBatch: null, dimuatPada: null, dimuatKemudian: false,
    });
  }
  if (d.tetap) {
    const pel = d.pelanggan.find((x) => x.kode === "P-001");
    if (pel) {
      const awal = (id: string, nomor: string, tanggal: string, jt: string, jumlah: bigint, sisa: bigint, batch: string, kemudian: boolean): BarisPiutang => ({
        pelangganId: pel.id, pelangganKode: pel.kode, pelangganNama: pel.nama, jenis: "piutang_awal", notaId: null, piutangAwalId: id, nomor, tanggal,
        jatuhTempo: jt, jumlahAwal: jumlah, sisa, umurHari: hariAntara(d.hari, jt), kelompokUmur: kelompokUmur(hariAntara(d.hari, jt)), lewat: jt < d.hari,
        batchSaldoAwalId: `0c0f0000-0000-4000-8000-ba0000000${kemudian ? "2" : "1"}00`, nomorBatch: batch, dimuatPada: kemudian ? "2026-12-03T03:00:00Z" : "2026-12-01T03:00:00Z",
        dimuatKemudian: kemudian,
      });
      hasil.push(awal("0c0f0000-0000-4000-8000-a00000000001", "PA-001", "2026-10-15", "2026-11-15", 1_500_000n, 1_250_000n, "B-001", false));
      hasil.push(awal("0c0f0000-0000-4000-8000-a00000000002", "PA-002", "2026-07-01", "2026-08-01", 400_000n, 400_000n, "B-002", true));
    }
  }
  return urut(hasil.filter((r) => (!f.pelanggan || r.pelangganId === f.pelanggan) && (!f.jenis || r.jenis === f.jenis)
    && (!f.kelompokUmur || r.kelompokUmur === f.kelompokUmur) && (f.dimuatKemudian === undefined || r.dimuatKemudian === f.dimuatKemudian)),
  (r) => r.pelangganNama, (r) => r.jatuhTempo ?? "", (r) => r.nomor);
}
