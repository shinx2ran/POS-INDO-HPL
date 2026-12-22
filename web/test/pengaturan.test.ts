// The pure logic of the owner's settings screens (data/pengaturan.ts): the store form's limits, the diff and the exact simpan_toko payload, which tax row
// is in force on a date (the rule of _pengaturan_pajak_berlaku, with its tie-break), the list badges, and the tambah_pengaturan_pajak payload that
// carries every parameter forward. Every name and number is invented.
import { MuatanSimpanToko, MuatanTambahPengaturanPajak } from "@pos/kontrak";
import { describe, expect, it } from "vitest";
import type { PengaturanPajakBaris, PengaturanTokoBaris } from "../src/data/jenis.ts";
import {
  analisisToko, barisBerlaku, BIDANG_TOKO, daftarPajak, type FormPajak, type FormToko, formToko, galatPajak, muatanPajak, persenDariBp, teksKonfirmasiPajak, teksPpn,
  terapkanUbah, urutBaru,
} from "../src/data/pengaturan.ts";

const toko = (lain: Partial<PengaturanTokoBaris> = {}): PengaturanTokoBaris => ({
  id: "t1", kode: "CV", nama: "CV Contoh Jaya", namaNota: "CV CONTOH JAYA", npwp: null, alamat: "Jl. Contoh No. 10", telepon: null, rekeningBank: null, awalanNota: "INV",
  mulaiJual: "2026-12-01", modalAwalDefault: 300_000, batasPersetujuanSenior: 3_000_000, batasKasKeluarBebas: 500_000, batasDiskonBebas: 0, batasDiskonBebasPersen: 10,
  batasOngkirBebas: 500_000, ongkirCepat: 30_000, stokMinus: "peringatan", kunciLayarMenit: 5, bayarCampurBoleh: false, transferAktif: true, tempoAktif: true,
  laporanPemilikSaja: false, pembelianOlehSenior: false, adminPenuh: false, diubahPada: "2026-12-01T00:00:00.000Z", ...lain,
});
const ubahForm = (t: PengaturanTokoBaris, p: Partial<FormToko>): FormToko => ({ ...formToko(t), ...p });

describe("the store form", () => {
  it("starts as the stored row, money with thousands dots, and has nothing to save", () => {
    const f = formToko(toko());
    expect(f).toMatchObject({ nama: "CV Contoh Jaya", npwp: "", alamat: "Jl. Contoh No. 10", modalAwalDefault: "300.000", batasPersetujuanSenior: "3.000.000", batasDiskonBebas: "0",
      kunciLayarMenit: "5", stokMinus: "peringatan", transferAktif: true, bayarCampurBoleh: false });
    const a = analisisToko(toko(), f);
    expect(a).toEqual({ galat: {}, ubah: [], muatan: null });
  });

  it("sends only the changed keys, with their types, and never the keys the screen does not own", () => {
    const t = toko();
    const f = ubahForm(t, { nama: "  CV Baru  ", npwp: "1234567890123456", alamat: "  ", modalAwalDefault: "Rp 1.250.000", kunciLayarMenit: "10", stokMinus: "blokir", ongkirCepat: "0",
      transferAktif: false, batasDiskonBebasPersen: "15", laporanPemilikSaja: true });
    const a = analisisToko(t, f);
    expect(a.galat).toEqual({});
    expect(a.muatan).toEqual({ versi: 1, nama: "CV Baru", npwp: "1234567890123456", alamat: null, modal_awal_default: 1_250_000, kunci_layar_menit: 10, stok_minus: "blokir",
      ongkir_cepat: 0, transfer_aktif: false, batas_diskon_bebas_persen: 15, laporan_pemilik_saja: true });
    expect(MuatanSimpanToko.safeParse(a.muatan).success).toBe(true);
    for (const k of ["awalan_nota", "mulai_jual", "merek_cetak", "pesan_nota", "salinan_cetak", "kode"]) expect(a.muatan).not.toHaveProperty(k);
  });

  it("lists each change as label, old and new", () => {
    const t = toko();
    const a = analisisToko(t, ubahForm(t, { namaNota: "CV BARU", batasOngkirBebas: "750000", transferAktif: false, stokMinus: "blokir", telepon: "0800-0000-010", batasDiskonBebasPersen: "20", kunciLayarMenit: "15" }));
    expect(a.ubah.map((u) => `${u.bidang.label}: ${u.lama} → ${u.baru}`)).toEqual([
      "Nama di nota: CV CONTOH JAYA → CV BARU", "Telepon: (kosong) → 0800-0000-010", "Kunci layar setelah: 5 menit → 15 menit", "Stok minus: Peringatan → Blokir",
      "Transfer: Hidup → Mati", "Diskon bebas sampai (persen): 10% → 20%", "Ongkir bebas sampai: Rp 500.000 → Rp 750.000",
    ]);
  });

  it("an unchanged value typed in another way is not a change (spaces, dots, the same text)", () => {
    const t = toko({ telepon: "0800" });
    expect(analisisToko(t, ubahForm(t, { nama: " CV Contoh Jaya ", modalAwalDefault: "300000", telepon: "0800 ", kunciLayarMenit: "05" })).ubah).toEqual([]);
  });

  it.each<[string, Partial<FormToko>, string]>([
    ["nama", { nama: "  " }, "nama"], ["nama too long", { nama: "x".repeat(101) }, "nama"], ["nama_nota", { namaNota: "" }, "namaNota"], ["npwp short", { npwp: "123456789012345" }, "npwp"],
    ["npwp dots", { npwp: "12.345.678.9-012.345" }, "npwp"], ["alamat", { alamat: "x".repeat(251) }, "alamat"], ["telepon", { telepon: "1".repeat(41) }, "telepon"],
    ["rekening", { rekeningBank: "x".repeat(201) }, "rekeningBank"], ["modal over", { modalAwalDefault: "100.000.001" }, "modalAwalDefault"], ["modal empty", { modalAwalDefault: "" }, "modalAwalDefault"],
    ["modal letters", { modalAwalDefault: "12abc" }, "modalAwalDefault"], ["modal decimal", { modalAwalDefault: "1,5" }, "modalAwalDefault"], ["kunci 0", { kunciLayarMenit: "0" }, "kunciLayarMenit"],
    ["kunci 61", { kunciLayarMenit: "61" }, "kunciLayarMenit"], ["kunci decimal", { kunciLayarMenit: "2,5" }, "kunciLayarMenit"], ["persen 101", { batasDiskonBebasPersen: "101" }, "batasDiskonBebasPersen"],
    ["persen minus", { batasDiskonBebasPersen: "-1" }, "batasDiskonBebasPersen"], ["ongkir over", { batasOngkirBebas: "100000001" }, "batasOngkirBebas"], ["ongkir cepat over", { ongkirCepat: "100000001" }, "ongkirCepat"],
    ["diskon over", { batasDiskonBebas: "9000000000001" }, "batasDiskonBebas"], ["kas keluar", { batasKasKeluarBebas: "abc" }, "batasKasKeluarBebas"], ["senior", { batasPersetujuanSenior: "" }, "batasPersetujuanSenior"],
  ])("refuses %s on the device, under its own field, and sends nothing", (_n, p, field) => {
    const t = toko();
    const a = analisisToko(t, ubahForm(t, p));
    expect(Object.keys(a.galat)).toEqual([field]);
    expect(a.muatan).toBeNull();
  });

  it("takes the limits themselves", () => {
    const t = toko();
    const a = analisisToko(t, ubahForm(t, { modalAwalDefault: "100.000.000", kunciLayarMenit: "60", batasDiskonBebasPersen: "100", batasOngkirBebas: "100000000", ongkirCepat: "100000000",
      batasDiskonBebas: "9000000000000", batasKasKeluarBebas: "9000000000000", batasPersetujuanSenior: "0" }));
    expect(a.galat).toEqual({});
    expect(a.muatan).toMatchObject({ modal_awal_default: 100_000_000, kunci_layar_menit: 60, batas_diskon_bebas_persen: 100, batas_ongkir_bebas: 100_000_000, ongkir_cepat: 100_000_000,
      batas_diskon_bebas: 9_000_000_000_000, batas_kas_keluar_bebas: 9_000_000_000_000, batas_persetujuan_senior: 0 });
  });

  it("covers every field of the brief once, and the changes can be applied to the stored row", () => {
    expect(BIDANG_TOKO.map((b) => b.kunci).sort()).toEqual(["admin_penuh", "alamat", "batas_diskon_bebas", "batas_diskon_bebas_persen", "batas_kas_keluar_bebas", "batas_ongkir_bebas", "batas_persetujuan_senior",
      "bayar_campur_boleh", "kunci_layar_menit", "laporan_pemilik_saja", "modal_awal_default", "nama", "nama_nota", "npwp", "ongkir_cepat", "pembelian_oleh_senior", "rekening_bank",
      "stok_minus", "telepon", "tempo_aktif", "transfer_aktif"]);
    const t = toko();
    const a = analisisToko(t, ubahForm(t, { nama: "Baru", modalAwalDefault: "1000", pembelianOlehSenior: true, alamat: "" }));
    expect(terapkanUbah(t, a.ubah)).toEqual({ ...t, nama: "Baru", modalAwalDefault: 1000, pembelianOlehSenior: true, alamat: null });
  });
});

// ------------------------------------------------------------------ tax

let nomor = 0;
const pajak = (berlakuMulai: string, pkp: boolean, lain: Partial<PengaturanPajakBaris> = {}): PengaturanPajakBaris => ({
  id: lain.id ?? `p${++nomor}`, berlakuMulai, pkp, tarifPpnBp: 1200, dppPembilang: 11, dppPenyebut: 12, aturanPembulatan: "urutan_coretax", ppnOngkirDikreditkan: false,
  dibuatPada: "2026-12-01T00:00:00.000Z", hargaTermasukPpn: true, dasarPpnFaktur: "per_baris", dasarPpnEceran: "total", koreksiBulanLaluKurangiPpn: false, komisiDasarPersen: 50,
  komisiTarifBp: 500, komisiKodeObjek: null, kodeTransaksiDefault: "04", catatan: null, berlakuSurut: false, ...lain,
});
const HARI = "2027-01-10";

describe("which tax row is in force", () => {
  it("is the newest row with berlaku_mulai <= date, none when every row starts later", () => {
    const d = [pajak("2027-01-01", false, { id: "a" }), pajak("2027-01-15", true, { id: "b" }), pajak("2027-03-01", false, { id: "c" })];
    expect(barisBerlaku(d, "2026-12-31")).toBeNull();
    expect(barisBerlaku(d, "2027-01-01")?.id).toBe("a");
    expect(barisBerlaku(d, "2027-01-14")?.id).toBe("a");
    expect(barisBerlaku(d, "2027-01-15")?.id).toBe("b");
    expect(barisBerlaku(d, "2027-02-28")?.id).toBe("b");
    expect(barisBerlaku(d, "2030-01-01")?.id).toBe("c");
    expect(barisBerlaku([], HARI)).toBeNull();
  });

  it("on the same date the row made later wins, whatever order the rows come in", () => {
    const awal = pajak("2027-01-10", false, { id: "awal", dibuatPada: "2027-01-05T03:00:00.000Z" });
    const lanjut = pajak("2027-01-10", true, { id: "lanjut", dibuatPada: "2027-01-05T03:00:01.250Z" });
    expect(barisBerlaku([awal, lanjut], HARI)?.id).toBe("lanjut");
    expect(barisBerlaku([lanjut, awal], HARI)?.id).toBe("lanjut");
    expect(urutBaru([awal, lanjut]).map((b) => b.id)).toEqual(["lanjut", "awal"]);
  });

  it("timestamps of different widths are compared as instants, not as text", () => {
    const a = pajak("2027-01-10", false, { id: "a", dibuatPada: "2027-01-05T03:00:00.5Z" });
    const b = pajak("2027-01-10", true, { id: "b", dibuatPada: "2027-01-05T03:00:00.123456Z" });
    expect(barisBerlaku([b, a], HARI)?.id).toBe("a");
  });

  it("a tie to the millisecond goes to the row that comes later in the read's order", () => {
    const a = pajak("2027-01-10", false, { id: "a", dibuatPada: "2027-01-05T03:00:00.000Z" });
    const b = pajak("2027-01-10", true, { id: "b", dibuatPada: "2027-01-05T03:00:00.000Z" });
    expect(barisBerlaku([a, b], HARI)?.id).toBe("b");
  });
});

describe("the list and its badges", () => {
  it("newest date first; berlaku, akan, diganti and lalu", () => {
    const d = [
      pajak("2026-12-01", false, { id: "lama" }),
      pajak("2027-01-10", false, { id: "hari-ini-awal", dibuatPada: "2027-01-05T03:00:00.000Z" }),
      pajak("2027-01-10", true, { id: "hari-ini-lanjut", dibuatPada: "2027-01-06T03:00:00.000Z" }),
      pajak("2027-02-01", true, { id: "nanti-awal", dibuatPada: "2027-01-05T03:00:00.000Z" }),
      pajak("2027-02-01", false, { id: "nanti-lanjut", dibuatPada: "2027-01-07T03:00:00.000Z" }),
    ];
    expect(daftarPajak(d, HARI).map((x) => `${x.baris.id}:${x.status}`)).toEqual([
      "nanti-lanjut:akan", "nanti-awal:diganti", "hari-ini-lanjut:berlaku", "hari-ini-awal:diganti", "lama:lalu",
    ]);
  });

  it("with only later rows nothing is in force; with one row it is", () => {
    expect(daftarPajak([pajak("2027-02-01", true)], HARI).map((x) => x.status)).toEqual(["akan"]);
    expect(daftarPajak([pajak("2027-01-10", true)], HARI).map((x) => x.status)).toEqual(["berlaku"]);
    expect(daftarPajak([], HARI)).toEqual([]);
  });

  it("shows the stored numbers: 1200 bp is 12%, 1150 is 11,5%", () => {
    expect([1200, 1100, 1150, 825, 0, 10000].map(persenDariBp)).toEqual(["12", "11", "11,5", "8,25", "0", "100"]);
    expect(teksPpn(pajak("2027-01-10", true))).toBe("PPN 12% · DPP 11/12");
    expect(teksPpn(pajak("2027-01-10", true, { tarifPpnBp: 1150, dppPembilang: 1, dppPenyebut: 1 }))).toBe("PPN 11,5% · DPP 1/1");
  });
});

describe("the new tax row", () => {
  const kolom = (p: Partial<FormPajak>): FormPajak => ({ berlakuMulai: "2027-01-10", pkp: true, catatan: "", ...p });
  const LANJUT = {
    tarif_ppn_bp: 1100, dpp_pembilang: 1, dpp_penyebut: 1, aturan_pembulatan: "urutan_brief", dasar_ppn_faktur: "total", dasar_ppn_eceran: "per_baris", koreksi_bulan_lalu_kurangi_ppn: true,
    komisi_dasar_persen: 40, komisi_tarif_bp: 250, komisi_kode_objek: "24-104-99", kode_transaksi_default: "07", ppn_ongkir_dikreditkan: true, komisi_selisih_penuh: false,
  };
  const tidakBawaan = (id = "ada") => pajak("2027-01-01", false, {
    id, tarifPpnBp: 1100, dppPembilang: 1, dppPenyebut: 1, aturanPembulatan: "urutan_brief", dasarPpnFaktur: "total", dasarPpnEceran: "per_baris", koreksiBulanLaluKurangiPpn: true,
    komisiDasarPersen: 40, komisiTarifBp: 250, komisiKodeObjek: "24-104-99", kodeTransaksiDefault: "07", ppnOngkirDikreditkan: true, catatan: "catatan lama",
  });

  it("carries every parameter of the row in force and changes only pkp, the date and the note", () => {
    const h = muatanPajak([tidakBawaan()], kolom({ catatan: "  mulai PKP  " }), HARI);
    expect(h.muatan).toEqual({ versi: 1, berlaku_mulai: "2027-01-10", pkp: true, ...LANJUT, catatan: "mulai PKP" });
    expect(h.berlaku?.id).toBe("ada");
    expect(MuatanTambahPengaturanPajak.safeParse(h.muatan).success).toBe(true);
    expect(h.muatan).not.toHaveProperty("harga_termasuk_ppn");
    expect(h.muatan).not.toHaveProperty("berlaku_surut");
  });

  it("does not carry the old note: an empty note is sent as null", () => {
    expect(muatanPajak([tidakBawaan()], kolom({ pkp: false }), HARI).muatan).toMatchObject({ pkp: false, catatan: null, ...LANJUT });
  });

  it("with no row in force on the date only versi, date, pkp, the commission settings and note go (the database fills its other defaults)", () => {
    expect(muatanPajak([], kolom({ catatan: "x" }), HARI).muatan).toEqual({ versi: 1, berlaku_mulai: "2027-01-10", pkp: true, komisi_selisih_penuh: false, komisi_dasar_persen: 50, komisi_tarif_bp: 500, komisi_kode_objek: null, catatan: "x" });
    const hanyaNanti = muatanPajak([tidakBawaan("nanti")].map((b) => ({ ...b, berlakuMulai: "2027-06-01" })), kolom({}), HARI);
    expect(hanyaNanti.muatan).toEqual({ versi: 1, berlaku_mulai: "2027-01-10", pkp: true, komisi_selisih_penuh: false, komisi_dasar_persen: 50, komisi_tarif_bp: 500, komisi_kode_objek: null, catatan: null });
    expect(hanyaNanti.berlaku).toBeNull();
  });

  it("copies from the row in force on the CHOSEN date, not today's", () => {
    const d = [pajak("2027-01-01", false, { id: "kini" }), pajak("2027-03-01", true, { id: "nanti", komisiTarifBp: 777 })];
    expect(muatanPajak(d, kolom({ berlakuMulai: "2027-02-01" }), HARI).muatan).toMatchObject({ komisi_tarif_bp: 500 });
    expect(muatanPajak(d, kolom({ berlakuMulai: "2027-04-01" }), HARI).muatan).toMatchObject({ komisi_tarif_bp: 777 });
  });

  it("always carries komisi_selisih_penuh: from the row in force on the chosen date unless the form says otherwise", () => {
    const d = [pajak("2027-01-01", false, { id: "kini", komisiSelisihPenuh: true }), pajak("2027-03-01", true, { id: "nanti", komisiSelisihPenuh: false })];
    expect(muatanPajak(d, kolom({ berlakuMulai: "2027-02-01" }), HARI).muatan).toMatchObject({ komisi_selisih_penuh: true });
    expect(muatanPajak(d, kolom({ berlakuMulai: "2027-04-01" }), HARI).muatan).toMatchObject({ komisi_selisih_penuh: false });
    expect(muatanPajak(d, kolom({ berlakuMulai: "2027-02-01", komisiSelisihPenuh: false }), HARI).muatan).toMatchObject({ komisi_selisih_penuh: false });
    expect(muatanPajak(d, kolom({ berlakuMulai: "2027-04-01", komisiSelisihPenuh: true }), HARI).muatan).toMatchObject({ komisi_selisih_penuh: true });
    expect(MuatanTambahPengaturanPajak.safeParse(muatanPajak(d, kolom({}), HARI).muatan).success).toBe(true);
  });

  it("takes the winner of two rows on the same date", () => {
    const d = [pajak("2027-01-01", false, { id: "a", komisiTarifBp: 111, dibuatPada: "2027-01-01T00:00:00.000Z" }), pajak("2027-01-01", false, { id: "b", komisiTarifBp: 222, dibuatPada: "2027-01-01T00:00:01.000Z" })];
    expect(muatanPajak(d, kolom({}), HARI).muatan).toMatchObject({ komisi_tarif_bp: 222 });
  });

  it("refuses on the device: a date before today, an impossible date, no date, no status, a long note", () => {
    expect(galatPajak(kolom({ berlakuMulai: "2027-01-09" }), HARI).berlakuMulai).toBe("Tanggal berlaku tidak boleh sebelum hari ini (10-01-2027)");
    expect(galatPajak(kolom({ berlakuMulai: "2027-02-30" }), HARI).berlakuMulai).toBe("Tanggal tidak valid");
    expect(galatPajak(kolom({ berlakuMulai: "" }), HARI).berlakuMulai).toBeDefined();
    expect(galatPajak(kolom({ pkp: null }), HARI).pkp).toBeDefined();
    expect(galatPajak(kolom({ catatan: "x".repeat(201) }), HARI).catatan).toBe("Catatan paling banyak 200 karakter");
    expect(galatPajak(kolom({ catatan: "x".repeat(200) }), HARI)).toEqual({});
    for (const f of [kolom({ berlakuMulai: "2027-01-09" }), kolom({ pkp: null }), kolom({ catatan: "x".repeat(201) })]) expect(muatanPajak([], f, HARI).muatan).toBeNull();
    expect(galatPajak(kolom({ berlakuMulai: HARI }), HARI)).toEqual({});
  });

  it("the confirmation names the store, the tax from the date, and that it cannot be removed; it says when the status does not change", () => {
    const kini = pajak("2027-01-01", true, { tarifPpnBp: 1100, dppPembilang: 1, dppPenyebut: 1 });
    expect(teksKonfirmasiPajak("CV Contoh Jaya", kolom({ pkp: true }), kini)).toEqual([
      "Mulai 10-01-2027, setiap nota baru CV Contoh Jaya dihitung sebagai PKP dengan PPN 11% (DPP 1/1).",
      "Komisi dihitung dari selisih dikurangi PPN.",
      "PPh 21 komisi: Dasar 50% · Tarif 5%. Komisi Rp 1.000.000 dipotong PPh 21 Rp 25.000.",
      "Status tidak berubah: pada tanggal itu CV Contoh Jaya sudah PKP.",
      "Pengaturan pajak tidak bisa dihapus atau diubah sesudahnya, dan nota yang sudah tersimpan tidak ikut berubah. Kalau salah, tambahkan pengaturan baru dengan tanggal yang sama: yang dibuat terakhir yang berlaku.",
    ]);
    expect(teksKonfirmasiPajak("Toko Contoh Dua", kolom({ pkp: false }), kini)[0]).toBe("Mulai 10-01-2027, setiap nota baru Toko Contoh Dua dihitung tanpa PPN (Non-PKP).");
    expect(teksKonfirmasiPajak("Toko Contoh Dua", kolom({ pkp: false }), kini)).toHaveLength(3);
    // [review] a row that already exists with a later date still takes over on its date: the dialog says so, naming the
    // row that will apply then (of two rows on that date, the one made last), and ignores rows on or before the chosen date
    const daftar = [pajak("2027-01-01", true), pajak("2027-02-01", true), pajak("2027-01-15", true), pajak("2027-01-15", false), pajak("2027-01-10", true)];
    expect(teksKonfirmasiPajak("CV Contoh Jaya", kolom({ pkp: true }), daftar[0]!, daftar)[1])
      .toBe("Tetapi mulai 15-01-2027 berlaku pengaturan yang sudah ada (Non-PKP).");
    expect(teksKonfirmasiPajak("CV Contoh Jaya", kolom({ berlakuMulai: "2027-01-20", pkp: false }), daftar[3]!, daftar)[1])
      .toBe("Tetapi mulai 01-02-2027 berlaku pengaturan yang sudah ada (PKP, PPN 12% · DPP 11/12).");
    expect(teksKonfirmasiPajak("CV Contoh Jaya", kolom({ berlakuMulai: "2027-02-01", pkp: false }), daftar[1]!, daftar).join(" ")).not.toContain("Tetapi");
    // [rev 3.54] and that the later row turns "Komisi dari selisih penuh" back, which matters only while the store is PKP
    expect(teksKonfirmasiPajak("CV Contoh Jaya", kolom({ berlakuMulai: "2027-01-20", pkp: false, komisiSelisihPenuh: true }), daftar[3]!, daftar)[1])
      .toBe("Tetapi mulai 01-02-2027 berlaku pengaturan yang sudah ada (PKP, PPN 12% · DPP 11/12; komisi dihitung dari selisih dikurangi PPN).");
    expect(teksKonfirmasiPajak("CV Contoh Jaya", kolom({ pkp: true, komisiSelisihPenuh: true }), daftar[0]!, daftar)[2]).toBe("Komisi dihitung dari selisih penuh.");
    expect(teksKonfirmasiPajak("Toko Contoh Dua", kolom({ pkp: true }), null)[0]).toBe("Mulai 10-01-2027, setiap nota baru Toko Contoh Dua dihitung sebagai PKP dengan PPN 12% (DPP 11/12).");
  });
});
