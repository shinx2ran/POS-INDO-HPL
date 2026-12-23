// [rev 3.8] The fake's purchase rules the screens rely on (4.6-4.8), the preview agreeing with the saved
// total, the payload and tarik helpers, and the .xlsx reader of the Supplier import. Every name and
// number is invented.
import { PESAN_KODE } from "@pos/kontrak";
import { describe, expect, it } from "vitest";
import type { PembayaranSupplierBaris } from "../src/data/jenis.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { barisImporSupplier, type FormBeli, muatanPembelian, pajakBerlaku, pratinjauPembelian, usulTarik } from "../src/data/pembelian.ts";
import { bacaLembar, GalatXlsx, namaLembar } from "../src/data/xlsx.ts";
import { CV, palsuMasuk, satuanDari, TOKO2 } from "./bantu.ts";
import { xlsxSupplier } from "./xlsx-bantu.ts";
import sumberBeli from "../src/data/palsu-beli.ts?raw";

type M = Record<string, unknown>;
const LAMINASI = "0c0f0000-0000-4000-8000-5e0000000001";

async function supplierId(a: AdapterPalsu, nama: string, toko = CV) {
  const s = (await a.daftarSupplier(toko, "", 100, 0)).find((x) => x.nama === nama);
  if (!s) throw new Error(nama);
  return s.id;
}

async function form(a: AdapterPalsu, supplier: string, nomor: string, baris: { kode: string; qty: string; harga: number }[], lain: Partial<FormBeli> = {}): Promise<FormBeli> {
  const rows = await Promise.all(baris.map(async (b) => ({ s: await satuanDari(a, CV, b.kode), b })));
  return {
    supplierId: supplier, supplierPkp: null, nomorNota: nomor, tanggalNota: "2026-12-05", tanggalTerima: "2026-12-06", caraBayar: "tempo", jatuhTempo: "",
    hargaTermasukPpn: false, faktur: null, kasTunai: [], bayar: null, catatan: "",
    baris: rows.map(({ s, b }, i) => ({ kunci: String(i), barangId: s.barangId, satuanJualId: s.satuanJualId, kode: s.kode, nama: s.nama, satuan: s.satuan,
      isi: s.isi, qty: b.qty, qtyTeks: b.qty, harga: b.harga })),
    ...lain,
  };
}

/** Preview with the store's tax rows, then save with that total (the screen's path). */
async function beli(a: AdapterPalsu, f: FormBeli, toko = CV, ekstra: M = {}) {
  const sup = (await a.daftarSupplier(toko, "", 100, 0)).find((s) => s.id === f.supplierId)!;
  const p = pratinjauPembelian(await a.pengaturanPajak(toko), f, sup.pkp ?? f.supplierPkp);
  if (!p.ok) throw new Error(p.kode);
  const j = await a.aksiSekali("simpan_pembelian", toko, kunciBaru(), { ...muatanPembelian(f, p.hasil.total, { supplierPkpDiketahui: sup.pkp !== null }), ...ekstra });
  return { j, total: p.hasil.total, ppn: p.hasil.ppn };
}

const stok = async (a: AdapterPalsu, kode: string) => Number((await satuanDari(a, CV, kode)).stokDasar);

describe("purchases in the fake (4.6-4.8)", () => {
  it("the owner buys with PPN: the preview's total is the saved one, the stock rises, the debt appears and a payment clears it", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const sup = await supplierId(a, "PT Contoh Laminasi");
    expect(sup).toBe(LAMINASI);
    const sebelum = await stok(a, "HPL-0001");
    const f = await form(a, sup, "INV-LAM-001", [{ kode: "HPL-0001", qty: "10", harga: 150_000 }]);
    const { j, total, ppn } = await beli(a, f);
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    // 10 x 150.000 = 1.500.000; DPP nilai lain 11/12 = 1.375.000; PPN 12% = 165.000
    expect(ppn).toBe(165_000);
    expect(total).toBe(1_665_000);
    const d = j.data as { pembelian: { id: string; total: number; sisa_utang: number; jatuh_tempo: string; ppn_dapat_dikreditkan: boolean } };
    expect(d.pembelian).toMatchObject({ total: 1_665_000, sisa_utang: 1_665_000, jatuh_tempo: "2027-01-04", ppn_dapat_dikreditkan: true });
    expect(await stok(a, "HPL-0001")).toBe(sebelum + 10);
    const saldo = await a.saldoSupplier(CV);
    expect(saldo.find((s) => s.supplierId === sup)).toMatchObject({ utang: 1_665_000, jumlahTagihan: 1 });
    const detail = (await a.pembelianById(CV, d.pembelian.id))!;
    expect(detail).toMatchObject({ ppn: 165_000, total: 1_665_000, supplierPkp: true, pkpPembeli: true });

    const bayar = await a.aksiSekali("bayar_supplier", CV, kunciBaru(), { versi: 1, supplier_id: sup, tempat: "rekening", jumlah: 1_665_000, referensi: "TRF-01",
      alokasi: [{ pembelian_id: d.pembelian.id, jumlah: 1_665_000 }] });
    expect(bayar.ok, JSON.stringify([bayar.kode, bayar.rincian])).toBe(true);
    // a settled bill leaves VUtangSupplier (open bills only); the payment lists it
    expect((await a.tagihanSupplier(CV, sup)).find((x) => x.pembelianId === d.pembelian.id)).toBeUndefined();
    expect((await a.daftarPembayaranSupplier(CV, "2026-12-01"))[0]).toMatchObject({ jenis: "bayar", jumlah: 1_665_000, alokasi: [{ pembelianId: d.pembelian.id, jumlah: 1_665_000 }] });
    expect((await a.saldoSupplier(CV)).find((s) => s.supplierId === sup)?.utang ?? 0).toBe(0);
  });

  it("a wrong total is refused TOTAL_BEDA with the database's figures; a kasir can neither read nor buy", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const f = await form(a, LAMINASI, "INV-LAM-002", [{ kode: "LEM-0001", qty: "2", harga: 40_000 }]);
    const j = await a.aksiSekali("simpan_pembelian", CV, kunciBaru(), muatanPembelian(f, 1, { supplierPkpDiketahui: true }));
    expect(j).toMatchObject({ ok: false, kode: "TOTAL_BEDA" });
    const p = pratinjauPembelian(await a.pengaturanPajak(CV), f, true);
    expect(p.ok && (j.rincian as { total: number }).total).toBe(p.ok ? p.hasil.total : -1);
    expect(p.ok && p.hasil.total).toBe(88_800);

    const k = await palsuMasuk("kasir@contoh.test");
    await expect(k.daftarSupplier(CV, "", 10, 0)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
    await expect(k.tagihanSupplier(CV, LAMINASI)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
    const jk = await k.aksiSekali("simpan_pembelian", CV, kunciBaru(), muatanPembelian(f, 88_800, { supplierPkpDiketahui: true }));
    expect(jk).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
  });

  it("the two stores never mix: another store's item is refused, and each store's bills stay its own", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const f = await form(a, LAMINASI, "INV-LAM-003", [{ kode: "LEM-0001", qty: "1", harga: 40_000 }]);
    const { j } = await beli(a, f);
    expect(j.ok).toBe(true);
    // Toko Dua has no opening stock yet, and the item is CV's
    const j2 = await a.aksiSekali("simpan_pembelian", TOKO2, kunciBaru(), muatanPembelian({ ...f, nomorNota: "INV-LAM-004" }, 44_800, { supplierPkpDiketahui: true }));
    expect(j2).toMatchObject({ ok: false, kode: "STOK_AWAL_BELUM_DIMUAT" });
    expect(await a.tagihanSupplier(TOKO2, LAMINASI)).toEqual([]);
    expect(await a.saldoSupplier(TOKO2)).toEqual([]);
    expect((await a.tagihanSupplier(CV, LAMINASI)).length).toBe(1);
    const p = (j.data as { pembelian: { id: string } }).pembelian.id;
    expect(await a.pembelianById(TOKO2, p)).toBeNull();
    // a payment from Toko Dua cannot reach CV's bill
    const by = await a.aksiSekali("bayar_supplier", TOKO2, kunciBaru(), { versi: 1, supplier_id: LAMINASI, tempat: "rekening", jumlah: 1000, alokasi: [{ pembelian_id: p, jumlah: 1000 }] });
    expect(by).toMatchObject({ ok: false, kode: "TAGIHAN_TIDAK_DITEMUKAN" });
  });

  it("a senior buys only while the store allows it, and only with the owner's approval of exactly that payload", async () => {
    const s = await palsuMasuk("senior@contoh.test");
    await expect(s.daftarSupplier(CV, "", 10, 0)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
    s.aturPembelianOlehSenior(CV, true);
    const f = await form(s, LAMINASI, "INV-LAM-005", [{ kode: "PLY-0009", qty: "3", harga: 120_000 }]);
    const total = (pratinjauPembelian(await s.pengaturanPajak(CV), f, true) as { hasil: { total: number } }).hasil.total;
    const muatan = muatanPembelian(f, total, { supplierPkpDiketahui: true });
    expect(await s.aksiSekali("simpan_pembelian", CV, kunciBaru(), muatan)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID" });
    const { versi: _v, ...rincian } = muatan;
    const r = await s.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "pembelian", alasan: "Barang datang", rincian });
    expect(r.ok, JSON.stringify([r.kode, r.rincian])).toBe(true);
    const pid = (r.data as { permintaan_persetujuan: { id: string; nilai_banding: number } }).permintaan_persetujuan;
    expect(pid.nilai_banding).toBe(total);
    // the senior cannot approve a purchase kind; the owner's PIN at the till can
    const sendiri = await s.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid.id, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-senior-1", pin: "111111" });
    expect(sendiri.ok).toBe(false);
    const ok = await s.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid.id, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-pemilik-1", pin: "222222" });
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
    const lain = await s.aksiSekali("simpan_pembelian", CV, kunciBaru(), { ...muatan, catatan: "diubah", persetujuan_id: pid.id });
    expect(lain).toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "muatan" } });
    const j = await s.aksiSekali("simpan_pembelian", CV, kunciBaru(), { ...muatan, persetujuan_id: pid.id });
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  });

  it("a payment whose money has moved is reversed only with a tarik that adds up; usulTarik proposes one", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const b1 = (await beli(a, await form(a, LAMINASI, "INV-LAM-010", [{ kode: "LEM-0001", qty: "10", harga: 40_000 }]))).j;
    const b2 = (await beli(a, await form(a, LAMINASI, "INV-LAM-011", [{ kode: "LEM-0001", qty: "5", harga: 40_000 }]))).j;
    const id1 = (b1.data as { pembelian: { id: string; total: number } }).pembelian;
    const id2 = (b2.data as { pembelian: { id: string; total: number } }).pembelian;
    const bayar = await a.aksiSekali("bayar_supplier", CV, kunciBaru(), { versi: 1, supplier_id: LAMINASI, tempat: "rekening", jumlah: id1.total, alokasi: [{ pembelian_id: id1.id, jumlah: id1.total }] });
    expect(bayar.ok).toBe(true);
    // the owner reverses purchase 1 (own approval at the till): what was paid becomes credit
    const setuju = async (jenis: string, rujukan: string, rincian: M) => {
      const r = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: jenis, rujukan_id: rujukan, alasan: "Uji", rincian });
      expect(r.ok, JSON.stringify([r.kode, r.rincian])).toBe(true);
      const id = (r.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
      expect((await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-pemilik-1", pin: "222222" })).ok).toBe(true);
      return id;
    };
    const bt = await a.aksiSekali("batalkan_pembelian", CV, kunciBaru(), { versi: 1, pembelian_id: id1.id, alasan: "salah kirim", persetujuan_id: await setuju("batalkan_pembelian", id1.id, {}) });
    expect(bt).toMatchObject({ ok: true, peringatan: [{ kode: "LEBIH_BAYAR_SUPPLIER" }] });
    // the credit moves to purchase 2 (half of it)
    const pindah = Math.floor(id2.total / 2);
    const kr = await a.aksiSekali("bayar_supplier", CV, kunciBaru(), { versi: 1, supplier_id: LAMINASI, tempat: "rekening", jumlah: 0, alokasi: [],
      kredit: [{ dari: { pembelian_id: id1.id }, ke: { pembelian_id: id2.id }, jumlah: pindah }] });
    expect(kr.ok, JSON.stringify([kr.kode, kr.rincian])).toBe(true);
    const ps = (await a.daftarPembayaranSupplier(CV, "2026-01-01")).find((p) => p.jenis === "bayar")!;
    const pid = await setuju("batalkan_pembayaran_supplier", ps.id, {});
    const kunci = kunciBaru();
    const tolak = await a.aksiSekali("batalkan_pembayaran_supplier", CV, kunci, { versi: 1, pembayaran_supplier_id: ps.id, alasan: "salah transfer", persetujuan_id: pid });
    expect(tolak).toMatchObject({ ok: false, kode: "PEMBAYARAN_SUDAH_DIPINDAH" });
    const dipindah = (tolak.rincian as { tagihan: { id: string; dipindah_ke: string[] }[] }).tagihan;
    expect(dipindah).toEqual([{ id: id1.id, nomor: "INV-LAM-010", dipindah_ke: [id2.id] }]);
    const usul = usulTarik(ps, dipindah, await a.tagihanSupplier(CV, LAMINASI));
    expect(usul.reduce((x, t) => x + t.jumlah, 0)).toBe(id1.total);
    expect(usul.find((t) => t.pembelianId === id2.id)?.jumlah).toBe(pindah);
    const salah = await a.aksiSekali("batalkan_pembayaran_supplier", CV, kunci, { versi: 1, pembayaran_supplier_id: ps.id, alasan: "salah transfer", persetujuan_id: pid,
      tarik: [{ pembelian_id: id1.id, jumlah: 1 }] });
    expect(salah).toMatchObject({ ok: false, kode: "TARIK_TIDAK_SAMA" });
    const ok = await a.aksiSekali("batalkan_pembayaran_supplier", CV, kunci, { versi: 1, pembayaran_supplier_id: ps.id, alasan: "salah transfer", persetujuan_id: pid,
      tarik: usul.map((t) => ({ ...(t.pembelianId ? { pembelian_id: t.pembelianId } : { pembagian_ongkir_id: t.pembagianOngkirId }), jumlah: t.jumlah })) });
    expect(ok.ok, JSON.stringify([ok.kode, ok.rincian])).toBe(true);
    const sesudah = await a.tagihanSupplier(CV, LAMINASI);
    expect(sesudah.find((t) => t.pembelianId === id2.id)?.sisa).toBe(id2.total);
    expect(sesudah.find((t) => t.pembelianId === id1.id)).toBeUndefined();
  });

  /** Asks the owner's approval and gives it at the till (PIN). */
  const setujui = async (a: AdapterPalsu, jenis: string, rujukan: string, rincian: M = {}) => {
    const r = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: jenis, rujukan_id: rujukan, alasan: "Uji", rincian });
    expect(r.ok, JSON.stringify([r.kode, r.rincian])).toBe(true);
    const id = (r.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
    expect((await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null,
      penyetuju_uid: "uid-pemilik-1", pin: "222222" })).ok).toBe(true);
    return id;
  };
  const idBeli = (j: { data?: unknown }) => (j.data as { pembelian: { id: string } }).pembelian.id;

  it("[rev 3.56] batalkan_pembelian frees the drawer cash of the cancelled bill; it settles the purchase entered under the right supplier", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const benar = await a.aksiSekali("simpan_supplier", CV, kunciBaru(), { versi: 1, supplier: { id: null, nama: "Toko Lem Uji", pkp: true, harga_termasuk_ppn: false } });
    expect(benar.ok, JSON.stringify([benar.kode, benar.rincian])).toBe(true);
    const supBenar = (benar.data as { supplier: { id: string } }).supplier.id;
    const sesi = await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
    expect(sesi.ok || sesi.kode === "SESI_SUDAH_ADA", JSON.stringify([sesi.kode, sesi.rincian])).toBe(true);
    // 1 x 100.000 + PPN 11% effective = 111.000
    const kk = await a.aksiSekali("catat_kas_keluar", CV, kunciBaru(), { versi: 1, jenis: "pembelian_tunai", jumlah: 111_000, catatan: "Beli lem uji" });
    expect(kk.ok, JSON.stringify([kk.kode, kk.rincian])).toBe(true);
    const mu = (kk.data as { mutasi_uang: { id: string } }).mutasi_uang.id;
    const kasSisa = async () => (await a.kasPembelianTunai(CV, "2026-01-01")).find((u) => u.mutasiUangId === mu)?.sisa ?? 0;
    const lampir = { kas_tunai: [{ mutasi_uang_id: mu, jumlah: 111_000 }] };
    const salah = (await beli(a, await form(a, LAMINASI, "INV-SALAH-1", [{ kode: "LEM-0001", qty: "1", harga: 100_000 }]), CV, lampir)).j;
    expect(salah.ok, JSON.stringify([salah.kode, salah.rincian])).toBe(true);
    expect(await kasSisa()).toBe(0);
    const bt = await a.aksiSekali("batalkan_pembelian", CV, kunciBaru(), { versi: 1, pembelian_id: idBeli(salah), alasan: "supplier salah",
      persetujuan_id: await setujui(a, "batalkan_pembelian", idBeli(salah)) });
    expect(bt).toMatchObject({ ok: true, data: { kredit_supplier: 0 }, peringatan: [] });
    expect(await kasSisa()).toBe(111_000);
    expect((await a.saldoSupplier(CV)).find((s) => s.supplierId === LAMINASI)?.kredit ?? 0).toBe(0);
    const baru = (await beli(a, await form(a, supBenar, "INV-SALAH-1", [{ kode: "LEM-0001", qty: "1", harga: 100_000 }]), CV, lampir)).j;
    expect(baru, JSON.stringify([baru.kode, baru.rincian])).toMatchObject({ ok: true, data: { pembelian: { sisa_utang: 0 } } });
    expect(await kasSisa()).toBe(0);
  });

  it("[rev 3.56] batalkan_pembelian of a Koreksi replacement frees the drawer cash the Koreksi carried; a transfer stays a credit (as the database)", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    // two seeded suppliers without PPN, so each total is the price
    const [benar, salah] = [await supplierId(a, "CV Contoh Ekspedisi"), await supplierId(a, "Toko Contoh Bangunan")];
    const sesi = await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
    expect(sesi.ok || sesi.kode === "SESI_SUDAH_ADA", JSON.stringify([sesi.kode, sesi.rincian])).toBe(true);
    const kasBaru = async (jumlah: number) => {
      const r = await a.aksiSekali("catat_kas_keluar", CV, kunciBaru(), { versi: 1, jenis: "pembelian_tunai", jumlah, catatan: "Beli lem uji" });
      expect(r.ok, JSON.stringify([r.kode, r.rincian])).toBe(true);
      return (r.data as { mutasi_uang: { id: string } }).mutasi_uang.id;
    };
    const kasSisa = async (mu: string) => (await a.kasPembelianTunai(CV, "2026-01-01")).find((u) => u.mutasiUangId === mu)?.sisa ?? 0;
    const saldo = async (sup: string) => {
      const x = (await a.saldoSupplier(CV)).find((s) => s.supplierId === sup);
      return [x?.utang ?? 0, x?.kredit ?? 0];
    };
    const catat = async (sup: string, nomor: string, harga: number, kas: [string, number][] = []) => {
      const { j } = await beli(a, await form(a, sup, nomor, [{ kode: "LEM-0001", qty: "1", harga }]), CV,
        { kas_tunai: kas.map(([mutasi_uang_id, jumlah]) => ({ mutasi_uang_id, jumlah })) });
      expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
      return idBeli(j);
    };
    const koreksi = async (id: string, sup: string, nomor: string, harga: number) => {
      const { versi: _v, bayar: _b, ...pengganti } = muatanPembelian(await form(a, sup, nomor, [{ kode: "LEM-0001", qty: "1", harga }]), harga, { supplierPkpDiketahui: true });
      const j = await a.aksiSekali("koreksi_pembelian", CV, kunciBaru(), { versi: 1, pembelian_id: id, alasan: "harga salah", pengganti,
        persetujuan_id: await setujui(a, "koreksi_pembelian", id, { pengganti }) });
      expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
      return idBeli({ data: (j.data as { pembelian_baru: unknown }).pembelian_baru });
    };
    const batal = async (id: string) => a.aksiSekali("batalkan_pembelian", CV, kunciBaru(), { versi: 1, pembelian_id: id, alasan: "supplier salah",
      persetujuan_id: await setujui(a, "batalkan_pembelian", id) });

    // 100.000 of drawer cash on a bill of 110.000 of the wrong supplier; the price corrected to 100.000, then cancelled
    const mu = await kasBaru(100_000);
    const b = await koreksi(await catat(salah, "INV-KOR-1", 110_000, [[mu, 100_000]]), salah, "INV-KOR-1", 100_000);
    expect(await kasSisa(mu)).toBe(0);
    expect(await batal(b)).toMatchObject({ ok: true, data: { kredit_supplier: 0 }, peringatan: [] });
    expect([await kasSisa(mu), await saldo(salah)]).toEqual([100_000, [0, 0]]);
    await catat(benar, "INV-KOR-1", 100_000, [[mu, 100_000]]);
    expect([await kasSisa(mu), await saldo(salah), await saldo(benar)]).toEqual([0, [0, 0], [0, 0]]);

    // 40.000 of drawer cash and a transfer of 60.000, two Koreksi: only the cash is freed
    const m2 = await kasBaru(40_000);
    const p = await catat(salah, "INV-KOR-2", 110_000, [[m2, 40_000]]);
    expect((await a.aksiSekali("bayar_supplier", CV, kunciBaru(), { versi: 1, supplier_id: salah, tempat: "rekening", jumlah: 60_000,
      alokasi: [{ pembelian_id: p, jumlah: 60_000 }] })).ok).toBe(true);
    const r = await koreksi(await koreksi(p, salah, "INV-KOR-2", 105_000), salah, "INV-KOR-2", 100_000);
    expect(await batal(r)).toMatchObject({ ok: true, data: { kredit_supplier: 60_000 }, peringatan: [{ kode: "LEBIH_BAYAR_SUPPLIER", rincian: { jumlah: 60_000 } }] });
    expect([await kasSisa(m2), await saldo(salah)]).toEqual([40_000, [0, 60_000]]);
  });

  it("[rev 3.56] a payment reversed without tarik never leaves a bill owing more than its total", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const satu = async (nomor: string) => {
      const r = await beli(a, await form(a, LAMINASI, nomor, [{ kode: "LEM-0001", qty: "1", harga: 100_000 }]));
      const id = idBeli(r.j);
      const b = await a.aksiSekali("bayar_supplier", CV, kunciBaru(), { versi: 1, supplier_id: LAMINASI, tempat: "rekening", jumlah: r.total, alokasi: [{ pembelian_id: id, jumlah: r.total }] });
      return { id, total: r.total, ps: (b.data as { pembayaran_supplier: { id: string } }).pembayaran_supplier.id };
    };
    const [x, y] = [await satu("INV-TRK-1"), await satu("INV-TRK-2")];
    const batal = async (ps: string, pid: string, lain: M = {}) => a.aksiSekali("batalkan_pembayaran_supplier", CV, kunciBaru(),
      { versi: 1, pembayaran_supplier_id: ps, alasan: "salah transfer", persetujuan_id: pid, ...lain });
    expect((await batal(x.ps, await setujui(a, "batalkan_pembayaran_supplier", x.ps), { tarik: [{ pembelian_id: y.id, jumlah: x.total }] })).ok).toBe(true);
    const pid = await setujui(a, "batalkan_pembayaran_supplier", y.ps);
    expect(await batal(y.ps, pid)).toMatchObject({ ok: false, kode: "PEMBAYARAN_SUDAH_DIPINDAH", rincian: { tagihan: [{ id: y.id, nomor: "INV-TRK-2", dipindah_ke: [] }] } });
    expect((await batal(y.ps, pid, { tarik: [{ pembelian_id: x.id, jumlah: y.total }] })).ok).toBe(true);
    const t = await a.tagihanSupplier(CV, LAMINASI);
    expect([x, y].map((b) => t.find((z) => z.pembelianId === b.id)?.sisa)).toEqual([x.total, y.total]);
  });

  it("every refusal code the purchase part throws is in PESAN_KODE", () => {
    const kode = [...sumberBeli.matchAll(/new Tolak\("([A-Z_]+)"/g)].map((m) => m[1]!);
    expect(kode.length).toBeGreaterThan(30);
    for (const k of kode) expect(PESAN_KODE[k as keyof typeof PESAN_KODE], k).toBeTruthy();
  });
});

describe("purchase helpers", () => {
  it("pajakBerlaku takes the row in force, else the earliest row as a non-PKP buyer", () => {
    const r = (berlaku: string, pkp: boolean, dibuat = "2026-01-01T00:00:00Z") => ({ id: berlaku, berlakuMulai: berlaku, pkp, tarifPpnBp: 1200, dppPembilang: 11, dppPenyebut: 12,
      aturanPembulatan: "urutan_coretax" as const, ppnOngkirDikreditkan: false, dibuatPada: dibuat, hargaTermasukPpn: true, dasarPpnFaktur: "per_baris" as const,
      dasarPpnEceran: "total" as const, koreksiBulanLaluKurangiPpn: false, komisiDasarPersen: 50, komisiTarifBp: 500, komisiKodeObjek: null, kodeTransaksiDefault: "04",
      catatan: null, berlakuSurut: false });
    const d = [r("2026-03-01", true), r("2026-01-01", false)];
    expect(pajakBerlaku(d, "2026-02-01")).toMatchObject({ baris: { id: "2026-01-01" }, pkpPembeli: false });
    expect(pajakBerlaku(d, "2026-03-01")).toMatchObject({ baris: { id: "2026-03-01" }, pkpPembeli: true });
    expect(pajakBerlaku([r("2026-03-01", true)], "2026-02-01")).toMatchObject({ pkpPembeli: false });
    expect(pajakBerlaku([], "2026-02-01")).toBeNull();
  });

  it("muatanPembelian is deterministic and leaves versi and bayar out of a Koreksi replacement", () => {
    const f: FormBeli = { supplierId: LAMINASI, supplierPkp: true, nomorNota: " A-1 ", tanggalNota: "2026-12-01", tanggalTerima: "2026-12-01", caraBayar: "tempo",
      jatuhTempo: "", hargaTermasukPpn: true, faktur: null, kasTunai: [], bayar: { tempat: "laci", jumlah: 5, referensi: "" }, catatan: " ",
      baris: [{ kunci: "x", barangId: "b", satuanJualId: "s", kode: "K", nama: "N", satuan: "u", isi: "1", qty: "2", qtyTeks: "2", harga: 10 }] };
    const m = muatanPembelian(f, 20, { supplierPkpDiketahui: false });
    expect(m).toMatchObject({ versi: 1, supplier_pkp: true, nomor_nota: "A-1", jatuh_tempo: null, catatan: null, bayar: { tempat: "laci", jumlah: 5, referensi: null } });
    expect("dokumen_lain_dikonfirmasi" in m).toBe(false);
    const g = muatanPembelian(f, 20, { supplierPkpDiketahui: true, pengganti: true, dokumenLain: true });
    expect("versi" in g || "bayar" in g).toBe(false);
    expect(g).toMatchObject({ supplier_pkp: null, dokumen_lain_dikonfirmasi: true });
    expect(JSON.stringify(muatanPembelian(f, 20, { supplierPkpDiketahui: false }))).toBe(JSON.stringify(m));
  });

  it("usulTarik leaves an unmoved allocation on its own bill", () => {
    const p: PembayaranSupplierBaris = { id: "p", supplierId: "s", supplierNama: "S", jenis: "bayar", tempat: "laci", jumlah: 300, referensi: null, catatan: null,
      tanggal: "2026-12-01", waktu: "", membalikPembayaranId: null, alasan: null, alokasi: [{ pembelianId: "a", pembagianOngkirId: null, jumlah: 100 }, { pembelianId: "b", pembagianOngkirId: null, jumlah: 200 }] };
    const t = (id: string, dibalik: boolean, sisa: number, dibayar: number) => ({ supplierId: "s", supplierNama: "S", jenis: "pembelian" as const, tagihanId: id, pembelianId: id,
      pembagianOngkirId: null, nomor: id.toUpperCase(), tanggalDokumen: "2026-12-01", jatuhTempo: null, total: 1000, dibalik, dibayar, sisa, lewat: false, umurHari: null });
    expect(usulTarik(p, [{ id: "b", dipindah_ke: ["c"] }], [t("a", false, 900, 100), t("b", true, -50, 200), t("c", false, 850, 150)]))
      .toEqual([{ tagihanId: "a", pembelianId: "a", pembagianOngkirId: null, nomor: "A", dibalik: false, jumlah: 100 },
        { tagihanId: "c", pembelianId: "c", pembagianOngkirId: null, nomor: "C", dibalik: false, jumlah: 150 },
        { tagihanId: "b", pembelianId: "b", pembagianOngkirId: null, nomor: "B", dibalik: true, jumlah: 50 }]);
  });

  it("[rev 3.8] (decision 225) usulTarik with a settled bill the money moved to: known only through TagihanSupplierSemua", () => {
    const p: PembayaranSupplierBaris = { id: "p", supplierId: "s", supplierNama: "S", jenis: "bayar", tempat: "rekening", jumlah: 444, referensi: null, catatan: null,
      tanggal: "2026-12-01", waktu: "", membalikPembayaranId: null, alasan: null, alokasi: [{ pembelianId: "a", pembagianOngkirId: null, jumlah: 444 }] };
    const t = (id: string, total: number, dibalik: boolean, sisa: number, dibayar: number) => ({ supplierId: "s", supplierNama: "S", jenis: "pembelian" as const,
      tagihanId: id, pembelianId: id, pembagianOngkirId: null, nomor: "INV-A", tanggalDokumen: "2026-12-01", jatuhTempo: null, total, dibalik, dibayar, sisa,
      lewat: false, umurHari: null });
    const lama = t("a", 444, true, -222, 222);
    const pengganti = t("a2", 222, false, 0, 222);
    // the open-bills read alone (the review's case): all from the reversed bill, which the database refuses
    expect(usulTarik(p, [{ id: "a", dipindah_ke: ["a2"] }], [lama]).map((x) => [x.tagihanId, x.jumlah])).toEqual([["a", 444]]);
    expect(usulTarik(p, [{ id: "a", dipindah_ke: ["a2"] }], [lama, pengganti]).map((x) => [x.tagihanId, x.dibalik, x.jumlah]))
      .toEqual([["a2", false, 222], ["a", true, 222]]);
  });

  it("[rev 3.8] (decision 221) the fake refuses a tarik above what a bill not reversed has been paid", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const b1 = (await beli(a, await form(a, LAMINASI, "INV-LAM-T1", [{ kode: "HPL-0001", qty: "1", harga: 100_000 }]))).j.data as { pembelian: { id: string; total: number } };
    const b2 = (await beli(a, await form(a, LAMINASI, "INV-LAM-T2", [{ kode: "HPL-0001", qty: "1", harga: 100_000 }]))).j.data as { pembelian: { id: string; total: number } };
    const t = b1.pembelian.total;
    expect((await a.aksiSekali("bayar_supplier", CV, kunciBaru(), { versi: 1, supplier_id: LAMINASI, tempat: "rekening", jumlah: t,
      alokasi: [{ pembelian_id: b1.pembelian.id, jumlah: t }] })).ok).toBe(true);
    const ps = (await a.daftarPembayaranSupplier(CV, "2026-01-01")).find((p) => p.jenis === "bayar")!;
    const r = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "batalkan_pembayaran_supplier", rujukan_id: ps.id, alasan: "Uji", rincian: {} });
    const pid = (r.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
    await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-pemilik-1", pin: "222222" });
    const kunci = kunciBaru();
    const batal = (tarik: M[]) => a.aksiSekali("batalkan_pembayaran_supplier", CV, kunci, { versi: 1, pembayaran_supplier_id: ps.id, alasan: "Uji", persetujuan_id: pid, tarik });
    expect(await batal([{ pembelian_id: b2.pembelian.id, jumlah: t }])).toMatchObject({ ok: false, kode: "TARIK_LEBIH_DARI_KREDIT", rincian: { indeks: 1, dibayar: 0 } });
    expect(await batal([{ pembelian_id: b1.pembelian.id, jumlah: 1 }, { pembelian_id: b1.pembelian.id, jumlah: t }]))
      .toMatchObject({ ok: false, kode: "TARIK_LEBIH_DARI_KREDIT", rincian: { indeks: 2, dibayar: t } });
    expect((await batal([{ pembelian_id: b1.pembelian.id, jumlah: t }])).ok).toBe(true);
    expect((await a.tagihanSupplier(CV, LAMINASI)).map((x) => x.sisa)).toEqual([t, b2.pembelian.total]);
  });

  it("barisImporSupplier skips the header and blank rows and never sends column J", () => {
    expect(barisImporSupplier([["Nama", "NPWP"], ["PT Contoh", "0123", "Ya", null, null, 30, "Tidak", "Tidak", "catatan", "cek"], [], [null, ""]]))
      .toEqual([{ baris: 2, a: "PT Contoh", b: "0123", c: "Ya", f: 30, g: "Tidak", h: "Tidak", i: "catatan" }]);
  });
});

describe("xlsx reader", () => {
  it("reads shared, inline, number and boolean cells of the named sheet, by their column letters", async () => {
    const b = xlsxSupplier(`<row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3"><v>123456789012345</v></c>`
      + `<c r="C3" t="inlineStr"><is><t>Ya</t></is></c><c r="F3"><v>30</v></c><c r="H3" t="b"><v>1</v></c></row>`);
    expect(await namaLembar(b)).toEqual(["Barang", "Supplier"]);
    const sel = await bacaLembar(b, "Supplier");
    expect(sel).toEqual([["Nama"], [], ["PT Contoh Kayu", 123456789012345, "Ya", null, null, 30, null, "TRUE"]]);
    expect(barisImporSupplier(sel)).toEqual([{ baris: 3, a: "PT Contoh Kayu", b: 123456789012345, c: "Ya", f: 30, h: "TRUE" }]);
  });

  it("refuses a file that is not an .xlsx or lacks the sheet", async () => {
    await expect(bacaLembar(new TextEncoder().encode("bukan zip").buffer, "Supplier")).rejects.toBeInstanceOf(GalatXlsx);
    await expect(bacaLembar(xlsxSupplier(""), "Pelanggan")).rejects.toThrow(/Pelanggan/);
  });
});
