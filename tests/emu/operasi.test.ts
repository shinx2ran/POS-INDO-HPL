// The operation allowlist lint (spec 7.2, 7.4, 10.4) over every .gql file of the connector, plus
// deliberately bad fixtures that must fail. It needs no emulator (it parses the files), but lives with
// the emulator tests as 10.4 places it.
// The cashier-core reads add the KatalogKasir field list (8.1 a) and the cost deny-list of the operasional
// reads (8.1 b); the approval actions add the PersetujuanMenunggu jenisAksi filter check (8.1 c, decision 123).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AKAR } from "../../tools/lib/koneksi.mjs";
import { type FieldNode, Kind, type SelectionSetNode } from "graphql";
import { KLAIM, bacaOperasi, periksaOperasi } from "./operasi-lint.ts";

const FOLDER = path.join(AKAR, "dataconnect", "connector");
const BERKAS = fs.readdirSync(FOLDER).filter((f) => f.endsWith(".gql")).sort()
  .map((nama) => ({ nama, teks: fs.readFileSync(path.join(FOLDER, nama), "utf8") }));
const AUTH = `@auth(expr: "${KLAIM}")`;

describe("the connector's operations", () => {
  it("pass the allowlist lint", () => {
    expect(periksaOperasi(BERKAS)).toEqual([]);
  });
  it("are the operations of 7.1, 7.2, 7.4 and SiapaSaya, in their files", () => {
    const ops = bacaOperasi(BERKAS).map((o) => `${o.berkas}:${o.nama}`).sort();
    expect(ops).toEqual(["aksi.gql:AjukanAksi", "aksi.gql:AksiLangsung", "aksi.gql:AksiLangsungDml", "aksi.gql:JawabanAksi",
      "baca.gql:AntrianCetak", "baca.gql:AsetTetapToko", "baca.gql:BayarKomisi", "baca.gql:BiayaKantor", "baca.gql:BiayaTerakhirBarang", "baca.gql:CariPelanggan", "baca.gql:CariPenerimaKomisi", "baca.gql:CekFaktur", "baca.gql:DaftarGalat", "baca.gql:DaftarHarga", "baca.gql:DaftarKaryawan", "baca.gql:DaftarOpname",
      "baca.gql:DaftarPelanggan", "baca.gql:DaftarPembayaranSupplier", "baca.gql:DaftarPembelian", "baca.gql:DaftarPo", "baca.gql:DaftarProyek", "baca.gql:DaftarSupplier", "baca.gql:DetailPo", "baca.gql:DetailSlipGaji",
      "baca.gql:HasilHitungAwal", "baca.gql:HitungPc", "baca.gql:KartuStok", "baca.gql:KasPembelianTunai", "baca.gql:KatalogKasir", "baca.gql:KatalogKasirSejak", "baca.gql:KategoriBiayaToko", "baca.gql:KomisiBelumDibayar", "baca.gql:KomisiMargin", "baca.gql:KomisiNota",
      "baca.gql:LaporanKeputusanPpn", "baca.gql:LaporanOngkir", "baca.gql:LaporanOpname", "baca.gql:LaporanOpnameBaris",
      "baca.gql:LaporanOpnameNilai", "baca.gql:LaporanPembelian", "baca.gql:LaporanPembelianBaris",
      "baca.gql:LaporanPengeluaran", "baca.gql:LaporanPengeluaranNilai", "baca.gql:LaporanPenjualan", "baca.gql:LaporanStok", "baca.gql:LaporanStokNilai", "baca.gql:LembarHitung", "baca.gql:LogAudit", "baca.gql:MutasiKasKantor", "baca.gql:MutasiSesiKas", "baca.gql:NamaAnggota", "baca.gql:NotaById", "baca.gql:NotaByKunci", "baca.gql:NotaByNomor",
      "baca.gql:NotaDitahan", "baca.gql:PajakKasir", "baca.gql:PelangganById", "baca.gql:PembelianById", "baca.gql:PembelianByNomor", "baca.gql:PengaturanPajakToko", "baca.gql:PengaturanToko", "baca.gql:PenjualanHarian", "baca.gql:PenjualanMargin", "baca.gql:PenyetujuToko",
      "baca.gql:PerluKeputusanPpn",
      "baca.gql:PersetujuanMenunggu", "baca.gql:PersetujuanMenungguPemilik", "baca.gql:PinjamanToko", "baca.gql:PiutangUmur", "baca.gql:PoMenunggu", "baca.gql:PpnMasukan", "baca.gql:ProyekById", "baca.gql:Riwayat", "baca.gql:RiwayatHariIni", "baca.gql:RiwayatNota", "baca.gql:RiwayatStokOpname",
      "baca.gql:SaldoAwalNeracaToko", "baca.gql:SaldoKasKantor", "baca.gql:SaldoKomisi", "baca.gql:SaldoSupplier", "baca.gql:SesiKasAktif", "baca.gql:SesiKasTutup", "baca.gql:SiapaSaya", "baca.gql:SlipGajiPeriode", "baca.gql:StokAkhirBulan", "baca.gql:StokAkhirBulanNilai",
      "baca.gql:TagihanPelanggan", "baca.gql:TagihanSupplier",
      "baca.gql:TagihanSupplierSemua", "baca.gql:TautanOpname", "baca.gql:TinjauOpname", "baca.gql:TugasCoretax",
      "server.gql:AjukanAksiServer", "server.gql:AjukanAksiTautan", "server.gql:AksiLangsungServer", "server.gql:AmbilHashPin",
      "server.gql:BuatTautanServer", "server.gql:CariTautan", "server.gql:DaftarBarangTautan", "server.gql:TautanDariKunci"]);
  });
});

// 8.1: the class of every read (the check fields it starts with), the 23 catalogue fields ([rev 3.19] merek; [rev 3.28]
// kembaranId, decision 300), no cost field.
const KATALOG_23 = ["barangId", "satuanJualId", "kode", "nama", "kategori", "merek", "satuanDasar", "tebalMm", "ukuranLembar", "satuan", "isi",
  "urutan", "aktif", "hargaStandar", "hargaTukang", "hargaLangganan", "stokDasar", "stokMinimum", "qtyPecahanBoleh", "kodeToqoo",
  "namaToqoo", "kembaranId", "diubahTerakhir"];
/** 8.1 (b): fields no operasional read may select. */
const BIAYA_TERLARANG = ["biayaSatuan", "biayaTambahan", "biayaSementara", "biayaSebenarnya", "biayaTerakhir", "nilai", "nilaiStok",
  "nilaiHpp", "nilaiDibagi", "pembulatanNilai", "dasarBiaya", "ongkirSatuan", "bagian", "qtyTerbuka"];
const KELAS: Record<string, string[]> = {
  operasional: ["KatalogKasir", "KatalogKasirSejak", "DaftarHarga", "PenyetujuToko"],
  // [rev 3.47] 8.1 class jual (decision 331): the till's operational reads; every member but an admin
  jual: ["DaftarPelanggan", "NotaByKunci", "NotaById", "NotaByNomor", "RiwayatHariIni", "RiwayatNota", "TagihanPelanggan", "AntrianCetak",
    "SesiKasAktif", "PersetujuanMenunggu", "NotaDitahan", "PelangganById", "LembarHitung", "HitungPc",
    "DaftarProyek", // [rev 3.52] (decision 385)
    "PajakKasir", // [rev 3.53] (decision 396)
    "CariPelanggan", "CariPenerimaKomisi", "ProyekById", "KomisiBelumDibayar"], // [rev 3.54] (decisions 406, 407)
  laporan: ["Riwayat", "LaporanStok", "StokAkhirBulan", "LaporanPenjualan", "PenjualanHarian", "PiutangUmur", "LaporanPengeluaran",
    "LaporanOpname", "LaporanOpnameBaris"],
  pemilik: ["DaftarGalat", "LogAudit", "NamaAnggota", "PengaturanToko", "PersetujuanMenungguPemilik", "DaftarOpname", "TinjauOpname", "TautanOpname", "HasilHitungAwal", "RiwayatStokOpname",
    "LaporanStokNilai", "StokAkhirBulanNilai", "PenjualanMargin", "PerluKeputusanPpn",
    "LaporanPengeluaranNilai", "LaporanOpnameNilai", "BiayaTerakhirBarang", "SesiKasTutup", "MutasiSesiKas", "KartuStok",
    "TugasCoretax", "AsetTetapToko", "PinjamanToko", "SaldoAwalNeracaToko",
    "KomisiNota", // [rev 3.52] (decision 385)
    "BayarKomisi", "SaldoKomisi", // [rev 3.53] (decisions 389-392)
    "KomisiMargin"], // [rev 3.54] (decision 404)
  // [rev 3.1] 8.1 class pembelian (review R-F4): the owner, and the senior where pembelian_oleh_senior
  pembelian: ["DaftarSupplier", "PembelianById", "PembelianByNomor", "KasPembelianTunai", "TagihanSupplier", "SaldoSupplier",
    "PengaturanPajakToko", "DaftarPembelian", "DaftarPembayaranSupplier", "TagihanSupplierSemua", "LaporanPembelian",
    "LaporanPembelianBaris", "LaporanOngkir", "LaporanKeputusanPpn",
    // [rev 3.50] the purchase order (decision 356)
    "DaftarPo", "DetailPo", "PoMenunggu"],
  // [rev 3.1] 8.1 class pajak (review R-F12): the owner, or the consultant on a store not laporan_pemilik_saja
  // ([rev 3.47] and the admin where admin_penuh); [rev 3.48] CekFaktur, the faktur check (decision 335)
  pajak: ["PpnMasukan", "CekFaktur"],
  // [rev 3.49] 8.1 class admin (decision 341): the office cash reads; the owner, or the admin where admin_penuh
  // [rev 3.49] (decision 347) the expenses and the expense categories
  admin: ["SaldoKasKantor", "MutasiKasKantor", "BiayaKantor", "KategoriBiayaToko"],
  // [rev 3.51] 8.1 class penggajian (decision 376): the owner, or ANY admin member of the store (no admin_penuh)
  penggajian: ["DaftarKaryawan", "SlipGajiPeriode", "DetailSlipGaji"],
};
const CEK: Record<string, string[]> = { operasional: ["anggota"], laporan: ["anggota", "laporan"], pemilik: ["anggota", "wewenang"],
  pembelian: ["anggota", "pembeli"], pajak: ["anggota", "pajak"], jual: ["anggota", "penjual"], admin: ["anggota", "kantor"],
  penggajian: ["anggota", "penggajian"] };
const namaField = (ss: SelectionSetNode | undefined): FieldNode[] =>
  (ss?.selections ?? []).filter((s): s is FieldNode => s.kind === Kind.FIELD);
const semua = (ss: SelectionSetNode | undefined, keluar: FieldNode[] = []): FieldNode[] => {
  for (const f of namaField(ss)) { keluar.push(f); semua(f.selectionSet, keluar); }
  return keluar;
};

describe("8.1 checks of the reads", () => {
  const ops = new Map(bacaOperasi(BERKAS).filter((o) => o.berkas === "baca.gql").map((o) => [o.nama, o.node]));
  it.each(Object.entries(KELAS).flatMap(([k, d]) => d.map((n) => [n, k])))("%s is %s: its first fields are the checks", (nama, kelas) => {
    const atas = namaField(ops.get(nama)!.selectionSet).map((f) => f.alias?.value ?? f.name.value);
    expect(atas.slice(0, CEK[kelas]!.length)).toEqual(CEK[kelas]);
    expect(atas.slice(CEK[kelas]!.length).some((a) => ["anggota", "laporan", "wewenang", "pembeli", "pajak", "penjual", "kantor", "penggajian"].includes(a))).toBe(false);
  });
  it.each(KELAS.laporan!)("%s checks the laporan rule of 8.1 word for word", (nama) => {
    const f = namaField(ops.get(nama)!.selectionSet).find((x) => x.alias?.value === "laporan")!;
    const cek = f.directives?.find((d) => d.name.value === "check")?.arguments?.find((a) => a.name.value === "expr")?.value;
    // [rev 3.47] (decision 331) an admin reads no report
    expect(cek?.kind === Kind.STRING ? cek.value : "").toBe(
      "this != null && this.peran != 'admin' && (this.peran == 'pemilik' || !this.toko.laporanPemilikSaja)");
  });
  it.each(KELAS.pemilik!)("%s checks the wewenang rule of 8.1 word for word", (nama) => {
    const f = namaField(ops.get(nama)!.selectionSet).find((x) => x.alias?.value === "wewenang")!;
    const cek = f.directives?.find((d) => d.name.value === "check")?.arguments?.find((a) => a.name.value === "expr")?.value;
    expect(cek?.kind === Kind.STRING ? cek.value : "").toBe("this != null && this.peran == 'pemilik'");
  });
  // A paged report read (limit $batas, offset $lewati) orders by a key unique per row, else two reads of the pages can
  // skip or repeat a row that ties (review of R4: a nota's nomor and a Piutang awal's nomor_asal on one due date).
  const KUNCI_URUT: Record<string, string[]> = {
    PiutangUmur: ["notaId", "piutangAwalId"], LaporanPengeluaran: ["mutasiUangId"], LaporanPengeluaranNilai: ["mutasiUangId"],
    LaporanOpname: ["stokOpnameId"], LaporanOpnameBaris: ["stokOpnameId", "barangId"], LaporanOpnameNilai: ["stokOpnameId", "barangId"],
    SesiKasTutup: ["sesiKasId"], KartuStok: ["id"], TugasCoretax: ["tugasId"], CekFaktur: ["dokumenId"], MutasiKasKantor: ["id"],
    BiayaKantor: ["mutasiUangId"], KategoriBiayaToko: ["id"], DaftarPo: ["id"], DaftarKaryawan: ["id"], SlipGajiPeriode: ["id"],
    BayarKomisi: ["bayarKomisiId"], SaldoKomisi: ["penerimaId"], // [rev 3.53]
    KomisiMargin: ["arah", "notaId"], KomisiBelumDibayar: ["penerimaId"], CariPelanggan: ["pelangganId"], CariPenerimaKomisi: ["pelangganId"], // [rev 3.54]
  };
  it.each(Object.entries(KUNCI_URUT))("%s orders by a unique row key (%j)", (nama, kunci) => {
    const daftar = namaField(ops.get(nama)!.selectionSet).find((f) => f.arguments?.some((a) => a.name.value === "orderBy"))!;
    const urut = daftar.arguments!.find((a) => a.name.value === "orderBy")!.value;
    const kolom = urut.kind === Kind.LIST ? urut.values.flatMap((v) => (v.kind === Kind.OBJECT ? v.fields.map((f) => f.name.value) : [])) : [];
    expect(kunci.filter((x) => !kolom.includes(x))).toEqual([]);
  });
  // 8.4: cost and value are owner only everywhere; a laporan read may show the open quantity (VLaporanStok's
  // qty_terbuka), which 8.1 (b) keeps out of the till's reads only, and a count's difference in units
  // (VLaporanOpnameBaris.selisih = qty_hitung − qty_sistem, 8.4; its value is VLaporanOpnameNilai's nilai_selisih).
  const KUANTITAS: Record<string, string[]> = { LaporanOpnameBaris: ["selisih"] };
  it.each(KELAS.laporan!)("%s selects no cost or value field and no ...Nilai view (8.4)", (nama) => {
    const f = semua(ops.get(nama)!.selectionSet).map((x) => x.name.value).filter((x) => !(KUANTITAS[nama] ?? []).includes(x));
    expect(f.filter((x) => (BIAYA_TERLARANG.includes(x) && x !== "qtyTerbuka") || /^(nilai|biaya|hpp|margin|selisih)/.test(x) || /(Nilais|Margins)$/.test(x))).toEqual([]);
  });
  it.each(KELAS.pembelian!)("%s checks the pembelian rule of 8.1 word for word", (nama) => {
    const f = namaField(ops.get(nama)!.selectionSet).find((x) => x.alias?.value === "pembeli")!;
    const cek = f.directives?.find((d) => d.name.value === "check")?.arguments?.find((a) => a.name.value === "expr")?.value;
    // [rev 3.47] (decision 331) and the admin where admin_penuh
    expect(cek?.kind === Kind.STRING ? cek.value : "").toBe("this != null && (this.peran == 'pemilik' || "
      + "(this.peran == 'kasir_senior' && this.toko.pembelianOlehSenior) || (this.peran == 'admin' && this.toko.adminPenuh))");
  });
  it.each(KELAS.pajak!)("%s checks the pajak rule of 8.1 word for word", (nama) => {
    const f = namaField(ops.get(nama)!.selectionSet).find((x) => x.alias?.value === "pajak")!;
    const cek = f.directives?.find((d) => d.name.value === "check")?.arguments?.find((a) => a.name.value === "expr")?.value;
    // [rev 3.47] (decision 331) and the admin where admin_penuh
    expect(cek?.kind === Kind.STRING ? cek.value : "").toBe("this != null && (this.peran == 'pemilik' || "
      + "(this.peran == 'konsultan' && !this.toko.laporanPemilikSaja) || (this.peran == 'admin' && this.toko.adminPenuh))");
  });
  it.each(KELAS.admin!)("%s checks the admin rule of 8.1 word for word (decision 341)", (nama) => {
    const f = namaField(ops.get(nama)!.selectionSet).find((x) => x.alias?.value === "kantor")!;
    const cek = f.directives?.find((d) => d.name.value === "check")?.arguments?.find((a) => a.name.value === "expr")?.value;
    const pesan = f.directives?.find((d) => d.name.value === "check")?.arguments?.find((a) => a.name.value === "message")?.value;
    expect(cek?.kind === Kind.STRING ? cek.value : "").toBe(
      "this != null && (this.peran == 'pemilik' || (this.peran == 'admin' && this.toko.adminPenuh))");
    expect(pesan?.kind === Kind.STRING ? pesan.value : "").toBe("PERAN_TIDAK_BOLEH");
  });
  it.each(KELAS.penggajian!)("%s checks the penggajian rule of 8.1 word for word (decision 376: any admin, no admin_penuh)", (nama) => {
    const f = namaField(ops.get(nama)!.selectionSet).find((x) => x.alias?.value === "penggajian")!;
    const cek = f.directives?.find((d) => d.name.value === "check")?.arguments?.find((a) => a.name.value === "expr")?.value;
    const pesan = f.directives?.find((d) => d.name.value === "check")?.arguments?.find((a) => a.name.value === "message")?.value;
    expect(cek?.kind === Kind.STRING ? cek.value : "").toBe("this != null && (this.peran == 'pemilik' || this.peran == 'admin')");
    expect(pesan?.kind === Kind.STRING ? pesan.value : "").toBe("PERAN_TIDAK_BOLEH");
  });
  it.each(KELAS.jual!)("%s checks the jual rule of 8.1 word for word (an admin is never at the till)", (nama) => {
    const f = namaField(ops.get(nama)!.selectionSet).find((x) => x.alias?.value === "penjual")!;
    const cek = f.directives?.find((d) => d.name.value === "check")?.arguments?.find((a) => a.name.value === "expr")?.value;
    const pesan = f.directives?.find((d) => d.name.value === "check")?.arguments?.find((a) => a.name.value === "message")?.value;
    expect(cek?.kind === Kind.STRING ? cek.value : "").toBe("this != null && this.peran != 'admin'");
    expect(pesan?.kind === Kind.STRING ? pesan.value : "").toBe("PERAN_TIDAK_BOLEH");
  });
  // 8.4 (review R-F12): the input-PPN list carries no cost, freight share, modal or stock value
  it.each(KELAS.pajak!)("%s selects no cost, freight or stock value field", (nama) => {
    const f = semua(ops.get(nama)!.selectionSet).map((x) => x.name.value);
    expect(f.filter((x) => BIAYA_TERLARANG.includes(x) || /^(nilai|biaya|hpp|margin|modal|ongkir|bagian|dasar)/.test(x) || /Nilais$/.test(x))).toEqual([]);
  });
  it("every baca.gql read but SiapaSaya has a class", () => {
    expect([...ops.keys()].filter((n) => n !== "SiapaSaya").sort()).toEqual(Object.values(KELAS).flat().sort());
  });
  it.each(["KatalogKasir", "KatalogKasirSejak"])("%s selects exactly the 23 fields (8.1 a)", (nama) => {
    const v = namaField(ops.get(nama)!.selectionSet).find((f) => f.name.value === "vKatalogs")!;
    expect(namaField(v.selectionSet).map((f) => f.name.value)).toEqual(KATALOG_23);
  });
  it.each([...KELAS.operasional!, ...KELAS.jual!])("%s selects no cost field (8.1 b)", (nama) => {
    const f = semua(ops.get(nama)!.selectionSet).map((x) => x.name.value);
    expect(f.filter((x) => BIAYA_TERLARANG.includes(x) || /Nilai$/.test(x) && x.startsWith("v"))).toEqual([]);
  });
  // 8.1 (c), 8.2, decision 123: rincian is type Any, so the counter's read is limited by kind; the owner's read
  // takes exactly the other kinds; together they are every kind of 2.3.24, once.
  const KASIR = ["koreksi", "batalkan", "harga_manual", "diskon", "ongkir", "tingkat_murah", "tempo_lewat", "kas_keluar", "nota_kertas"];
  const PEMILIK = ["penyesuaian_stok", "pembelian", "pembagian_ongkir", "bayar_supplier", "koreksi_pembelian", "batalkan_pembelian",
    "batalkan_pembagian_ongkir", "batalkan_pembayaran_supplier", "pajak_surut", "biaya", "pindah_uang",   // [rev 3.49] 'biaya' decision 344, 'pindah_uang' 348
    "gaji"];   // [rev 3.51] decision 379
  const jenisFilter = (nama: string): string[] | undefined => {
    const v = namaField(ops.get(nama)!.selectionSet).find((f) => f.name.value === "vPersetujuanMenunggus");
    const where = v?.arguments?.find((a) => a.name.value === "where")?.value;
    if (where?.kind !== Kind.OBJECT) return undefined;
    const toko = where.fields.find((f) => f.name.value === "tokoId");
    const jenis = where.fields.find((f) => f.name.value === "jenisAksi")?.value;
    if (!toko || jenis?.kind !== Kind.OBJECT) return undefined;
    const daftar = jenis.fields.find((f) => f.name.value === "in")?.value;
    return daftar?.kind === Kind.LIST ? daftar.values.map((x) => (x.kind === Kind.STRING ? x.value : "?")) : undefined;
  };
  it("PersetujuanMenunggu carries the jenisAksi filter of 8.2 (the counter's kinds only)", () => {
    expect(jenisFilter("PersetujuanMenunggu")).toEqual(KASIR);
  });
  it("PersetujuanMenungguPemilik reads exactly the other kinds, and no other read selects vPersetujuanMenunggus", () => {
    expect(jenisFilter("PersetujuanMenungguPemilik")).toEqual(PEMILIK);
    expect(new Set([...KASIR, ...PEMILIK]).size).toBe(21);   // [rev 3.49] + biaya, + pindah_uang (decision 348); [rev 3.51] + gaji (decision 379)
    const lain = [...ops.entries()].filter(([n]) => !n.startsWith("PersetujuanMenunggu"))
      .filter(([, o]) => semua(o.selectionSet).some((f) => f.name.value === "vPersetujuanMenunggus")).map(([n]) => n);
    expect(lain).toEqual([]);
  });
  it("a PersetujuanMenunggu without the filter is caught", () => {
    const d = bacaOperasi([{ nama: "baca.gql", teks: `query PersetujuanMenunggu($toko: UUID!) ${AUTH} { vPersetujuanMenunggus(where: { tokoId: { eq: $toko } }, limit: 1) { rincian } }` }]);
    const v = namaField(d[0]!.node.selectionSet)[0]!;
    const where = v.arguments!.find((a) => a.name.value === "where")!.value;
    expect(where.kind === Kind.OBJECT && where.fields.some((f) => f.name.value === "jenisAksi")).toBe(false);
  });
  it("a bad fixture selecting biayaTerakhir is caught", () => {
    const d = bacaOperasi([{ nama: "baca.gql", teks: `query X($toko: UUID!) ${AUTH} { vKatalogs(where: { tokoId: { eq: $toko } }, limit: 1) { kode biayaTerakhir } }` }]);
    expect(semua(d[0]!.node.selectionSet).map((x) => x.name.value).filter((x) => BIAYA_TERLARANG.includes(x))).toEqual(["biayaTerakhir"]);
  });
});

describe("bad fixtures fail", () => {
  const satu = (teks: string, nama = "aksi.gql") => periksaOperasi([{ nama, teks }]);
  it("a $pemanggil variable feeding uidPemanggil and a jalur variable", () => {
    const s = satu(`mutation Jahat($aksi: String!, $toko: UUID!, $kunci: UUID!, $muatan: Any!, $pemanggil: String!, $jalur: String!)
      ${AUTH} { permintaanAksi_insert(data: { aksi: $aksi, tokoId: $toko, kunci: $kunci, muatan: $muatan, uidPemanggil: $pemanggil, jalur: $jalur }) }`);
    expect(s).toEqual(expect.arrayContaining([
      "Jahat: variable $pemanggil outside server.gql NO_ACCESS",
      "Jahat: variable $jalur outside server.gql NO_ACCESS",
      "Jahat: permintaanAksi_insert: key uidPemanggil fed by $pemanggil",
      "Jahat: permintaanAksi_insert: key jalur fed by $jalur",
      "Jahat: permintaanAksi_insert: writes a request slip outside the allowlist",
    ]));
  });
  it("AjukanAksi with jalur S, or in another file", () => {
    const op = (j: string) => `mutation AjukanAksi($aksi: String!, $toko: UUID!, $kunci: UUID!, $muatan: Any!) ${AUTH} {
      permintaanAksi_insert(data: { aksi: $aksi, tokoId: $toko, kunci: $kunci, muatan: $muatan, uidPemanggil_expr: "auth.uid", jalur: "${j}" }) }`;
    expect(satu(op("B"))).toEqual([]);
    expect(satu(op("S"))).toEqual(["AjukanAksi: permintaanAksi_insert: writes a request slip outside the allowlist"]);
    expect(satu(op("B"), "baca.gql")).toEqual(["AjukanAksi: permintaanAksi_insert: writes a request slip outside the allowlist"]);
  });
  it("AksiLangsung with the uid from a variable, or jalankan_aksi elsewhere", () => {
    expect(satu(`mutation AksiLangsung($aksi: String!, $toko: UUID!, $kunci: UUID!, $muatan: Any!, $siapa: String!) ${AUTH} {
      hasil: _executeReturningFirst(sql: "SELECT jalankan_aksi($1::text, $2::text, $3::uuid, $4::uuid, $5::jsonb) AS jawaban",
        params: [$aksi, $siapa, $toko, $kunci, $muatan]) }`)).toEqual(["AksiLangsung: jalankan_aksi: the uid param is not {_expr: \"auth.uid\"}"]);
    expect(satu(`mutation Lain($aksi: String!, $toko: UUID!, $kunci: UUID!, $muatan: Any!) ${AUTH} {
      hasil: _executeReturningFirst(sql: "SELECT jalankan_aksi($1::text, $2::text, $3::uuid, $4::uuid, $5::jsonb) AS jawaban",
        params: [$aksi, { _expr: "auth.uid" }, $toko, $kunci, $muatan]) }`)).toEqual([
      "Lain: _executeReturningFirst: native SQL outside the allowlist", "Lain: jalankan_aksi outside AksiLangsung"]);
  });
  it("AksiLangsungDml with jalur S or a uid variable", () => {
    const dml = (jalur: string, uid: string) => `mutation AksiLangsungDml($aksi: String!, $toko: UUID!, $kunci: UUID!, $muatan: Any!, $u: String) ${AUTH} {
      hasil: _executeReturningFirst(sql: "INSERT INTO permintaan_aksi (id, kunci, toko_id, aksi, muatan, uid_pemanggil, jalur, dibuat_pada) VALUES (gen_random_uuid(), $3::uuid, $2::uuid, $1::text, $4::jsonb, $5::text, ${jalur}, now()) RETURNING jawaban"
        params: [$aksi, $toko, $kunci, $muatan, ${uid}]) }`;
    expect(satu(dml("'S'", `{ _expr: "auth.uid" }`))).toContain("AksiLangsungDml: native slip: jalur is not the literal 'B'");
    expect(satu(dml("'B'", "$u"))).toContain("AksiLangsungDml: native slip: uid_pemanggil is not {_expr: \"auth.uid\"}");
  });
  it("level: USER, no @auth, a server operation outside NO_ACCESS, names that belong to no client operation", () => {
    expect(satu(`query A @auth(level: USER) { pengguna(key: { uid_expr: "auth.uid" }) { uid } }`))
      .toEqual(["A: @auth is not the pos_anggota claim expression"]);
    expect(satu(`query B { pengguna(key: { uid_expr: "auth.uid" }) { uid } }`)).toEqual(["B: @auth is not the pos_anggota claim expression"]);
    expect(satu(`mutation C($uid: String!) ${AUTH} { hasil: _executeReturningFirst(sql: "SELECT jalankan_aksi_server($1::text)", params: [$uid]) }`, "server.gql"))
      .toEqual(expect.arrayContaining(["C: a server.gql operation without @auth(level: NO_ACCESS)",
        "C: mentions jalankan_aksi_server without NO_ACCESS", "C: jalankan_aksi_server outside AksiLangsungServer"]));
    expect(satu(`query D @auth(level: NO_ACCESS) { x: _selectFirst(sql: "SELECT _jalankan_aksi_pada(now())", params: []) }`, "server.gql"))
      .toEqual(["D: mentions _jalankan_aksi_pada"]);
    expect(satu(`query E ${AUTH} { x: _selectFirst(sql: "SELECT pin_hash FROM rahasia_pengguna", params: []) }`))
      .toEqual(expect.arrayContaining(["E: mentions rahasia_pengguna without NO_ACCESS", "E: _selectFirst: native SQL outside the allowlist"]));
  });
  it("[rev 3] a link or device hash selected anywhere, or filtered on outside server.gql NO_ACCESS (7.6)", () => {
    expect(satu(`query H($t: UUID!) ${AUTH} { tautanHitungs(where: { tokoId: { eq: $t } }, limit: 5) { id kodeHash perangkatHash } }`, "baca.gql"))
      .toEqual(["H: selects kodeHash", "H: selects perangkatHash"]);
    expect(satu(`query I($h: String!) ${AUTH} { tautanHitungs(where: { kodeHash: { eq: $h } }, limit: 1) { id } }`, "baca.gql"))
      .toEqual(["I: tautanHitungs: filters on kodeHash outside server.gql NO_ACCESS"]);
    expect(satu(`query J($h: String!) @auth(level: NO_ACCESS) { tautanHitungs(where: { kodeHash: { eq: $h } }, limit: 1) { id perangkatKirimHash } }`,
      "server.gql")).toEqual(["J: selects perangkatKirimHash"]);
  });
  it("a list field without limit; a pengguna key fed by a variable", () => {
    expect(satu(`query F($t: UUID!) ${AUTH} { permintaanAksis(where: { tokoId: { eq: $t } }) { id } }`))
      .toEqual(["F: permintaanAksis: a list field without limit"]);
    expect(satu(`query G($p: String!) ${AUTH} { pengguna(key: { uid: $p }) { uid } }`))
      .toEqual(["G: pengguna: key uid fed by $p"]);
  });
});
