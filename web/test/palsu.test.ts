// The fake adapter keeps the rules the screens rely on: numbering, idempotency, the two stores never
// mixing, the drawer, approvals and refusals recorded with ref_galat.
import { describe, expect, it } from "vitest";
import { PESAN_KODE } from "@pos/kontrak";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { CV, muatanTunai, palsuMasuk, SEKARANG, satuanDari, TOKO2 } from "./bantu.ts";
import sumberPalsu from "../src/data/palsu.ts?raw";

const buka = (a: AdapterPalsu, toko = CV) => a.aksiSekali("buka_sesi_kas", toko, kunciBaru(), { versi: 1, modal_awal: 100_000 });

describe("AdapterPalsu", () => {
  it("signs in with the invented users only; Lupa sandi answers the same for any address", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await expect(a.masuk("kasir@contoh.test", "salah")).rejects.toThrow();
    await a.lupaSandi("tidak-ada@contoh.test");
    await a.lupaSandi("kasir@contoh.test");
    await a.masuk("kasir@contoh.test", "sandi123");
    const s = await a.siapaSaya();
    expect(s?.keanggotaan.map((k) => k.toko.id).sort()).toEqual([CV, TOKO2].sort());
  });

  it("numbers notas per store and day, and moves the cash into that store's drawer only", async () => {
    const a = await palsuMasuk();
    await buka(a);
    const s = await satuanDari(a, CV, "LEM-0001", "kaleng");
    const j1 = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "2", 104_000));
    const j2 = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", 52_000));
    expect(j1.ok && j2.ok).toBe(true);
    expect((j1.data as { nota: { nomor: string } }).nota.nomor).toBe("INV-261207-001");
    expect((j2.data as { nota: { nomor: string } }).nota.nomor).toBe("INV-261207-002");
    const laci = await a.sesiKasAktif(CV);
    expect(laci.sesi?.uangSeharusnya).toBe(100_000 + 156_000);
    expect((await a.sesiKasAktif(TOKO2)).sesi).toBeNull();
  });

  it("refuses an item of the other store (BARANG_TOKO_LAIN) and records the refusal", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    await buka(a);
    const cat = (await a.katalogKasir(TOKO2, 1000, 0))[0]!;
    const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(cat, "1", 95_000));
    expect(j.ok).toBe(false);
    expect(j.kode).toBe("BARANG_TOKO_LAIN");
    expect(j.ref_galat).toBeTruthy();
    const g = await a.daftarGalat(CV, "2026-12-06T17:00:00.000Z", "2026-12-07T17:00:00.000Z");
    expect(g.map((x) => x.id)).toContain(j.ref_galat);
    expect(await a.daftarGalat(TOKO2, "2026-12-06T17:00:00.000Z", "2026-12-07T17:00:00.000Z")).toHaveLength(0);
  });

  it("refuses selling before the store's first selling day", async () => {
    const a = await palsuMasuk();
    await buka(a, TOKO2);
    const cat = (await a.katalogKasir(TOKO2, 1000, 0))[0]!;
    const j = await a.aksiSekali("simpan_nota", TOKO2, kunciBaru(), muatanTunai(cat, "1", 95_000));
    expect(j.kode).toBe("BELUM_MULAI_JUAL");
  });

  it("same key with another payload is KUNCI_SUDAH_DIPAKAI", async () => {
    const a = await palsuMasuk();
    await buka(a);
    const s = await satuanDari(a, CV, "HPL-0001");
    const k = kunciBaru();
    expect((await a.aksiSekali("simpan_nota", CV, k, muatanTunai(s, "1", 185_000))).ok).toBe(true);
    expect((await a.aksiSekali("simpan_nota", CV, k, muatanTunai(s, "2", 370_000))).kode).toBe("KUNCI_SUDAH_DIPAKAI");
  });

  it("HARGA_BERUBAH carries the database's prices when the shown total is stale", async () => {
    const a = await palsuMasuk();
    await buka(a);
    const s = await satuanDari(a, CV, "HPL-0001");
    a.ubahHarga("HPL-0001", 190_000);
    const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", 185_000));
    expect(j.kode).toBe("HARGA_BERUBAH");
    expect((j.rincian as { baris: { harga_satuan: number }[] }).baris[0]!.harga_satuan).toBe(190_000);
  });

  it("whole quantities for items without fractions; tenths for edging", async () => {
    const a = await palsuMasuk();
    await buka(a);
    const hpl = await satuanDari(a, CV, "HPL-0001");
    expect((await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(hpl, "1.5", 277_500))).kode).toBe("QTY_HARUS_BULAT");
    const edg = await satuanDari(a, CV, "EDG-0022", "meter");
    expect((await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(edg, "2.5", 8_750))).ok).toBe(true);
    expect((await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(edg, "2.55", 8_925))).kode).toBe("QTY_PECAHAN_TIDAK_VALID");
  });

  it("a discount over the limit needs an approval decided by PIN; the approval is used once", async () => {
    const a = await palsuMasuk();
    await buka(a);
    const s = await satuanDari(a, CV, "HPL-0001");
    const m = muatanTunai(s, "1", 150_000, { diskon_nota: { jumlah: 35_000, persetujuan_id: null } });
    expect((await a.aksiSekali("simpan_nota", CV, kunciBaru(), m)).kode).toBe("DISKON_PERLU_PERSETUJUAN");
    const keranjang = kunciBaru(); // [rev 3.7] the approval is asked for this cart: the key it is saved under
    const r = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "diskon", nota_id: null, alasan: "Pelanggan lama",
      rincian: { total_tampil: 150_000, jumlah: 35_000, kunci_perangkat: keranjang } });
    const pid = (r.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
    const salah = await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-senior-1", pin: "000000" });
    expect((salah.data as { cocok?: boolean } | null)?.cocok).toBe(false);
    const benar = await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-senior-1", pin: "111111" });
    expect(benar.ok).toBe(true);
    const m2 = { ...m, diskon_nota: { jumlah: 35_000, persetujuan_id: pid } };
    expect(await a.aksiSekali("simpan_nota", CV, kunciBaru(), m2)).toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "kunci_perangkat" } });
    expect((await a.aksiSekali("simpan_nota", CV, keranjang, m2)).ok).toBe(true);
    expect((await a.aksiSekali("simpan_nota", CV, kunciBaru(), m2)).kode).toBe("PERSETUJUAN_SUDAH_DIPAKAI");
  });

  it("a tempo nota is paid later with a kwitansi; the bill disappears when paid", async () => {
    const a = await palsuMasuk();
    await buka(a);
    const s = await satuanDari(a, CV, "HPL-0001");
    const andi = (await a.daftarPelanggan(CV, "andi", 10, 0))[0]!;
    const m = muatanTunai(s, "1", 178_000, { pelanggan_id: andi.pelangganId, pembayaran: [{ metode: "tempo", jumlah: 178_000, uang_diterima: null, referensi: null }] });
    const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), m);
    expect(j.ok).toBe(true);
    const tg = await a.tagihanPelanggan(CV, andi.pelangganId);
    expect(tg[0]!.sisa).toBe(178_000);
    const b = await a.aksiSekali("terima_pembayaran_tempo", CV, kunciBaru(), { versi: 1, nota_id: tg[0]!.notaId, metode: "tunai", jumlah: 178_000, uang_diterima: 200_000, referensi: null, minta_cetak: false, perangkat: null });
    expect(b.ok).toBe(true);
    expect(await a.tagihanPelanggan(CV, andi.pelangganId)).toHaveLength(0);
  });

  it("closes the drawer with the counted cash and the difference", async () => {
    const a = await palsuMasuk();
    const o = await buka(a);
    const id = (o.data as { sesi_kas: { id: string } }).sesi_kas.id;
    await a.aksiSekali("catat_kas_keluar", CV, kunciBaru(), { versi: 1, jenis: "biaya", jumlah: 20_000, catatan: "Parkir", persetujuan_id: null });
    expect((await a.aksiSekali("catat_kas_keluar", CV, kunciBaru(), { versi: 1, jenis: "biaya", jumlah: 300_000, catatan: "Besar", persetujuan_id: null })).kode).toBe("KAS_KELUAR_PERLU_PERSETUJUAN");
    const t = await a.aksiSekali("tutup_sesi_kas", CV, kunciBaru(), { versi: 1, sesi_kas_id: id, uang_dihitung: 75_000, catatan: null, minta_cetak: false, perangkat: null });
    expect((t.data as { sesi_kas: { selisih: number } }).sesi_kas.selisih).toBe(-5_000);
  });

  it("every code the fake can answer has an Indonesian text in PESAN_KODE", () => {
    const src = sumberPalsu;
    const kode = new Set([...src.matchAll(/(?:Tolak|per)\("([A-Z_]+)"/g)].map((m) => m[1]!));
    expect(kode.size).toBeGreaterThan(20);
    const kurang = [...kode].filter((k) => !(k in PESAN_KODE));
    expect(kurang).toEqual([]);
  });
});

// [rev 3.6, rev 3.7] The approval rules of the database (4.5), mirrored so the screens can show the refusals.
describe("AdapterPalsu: approvals as the database", () => {
  const pin = (a: AdapterPalsu, id: string, uid: string, p: string, cara: "pin_di_kasir" | "ponsel" = "pin_di_kasir") =>
    a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: id, keputusan: "disetujui", cara, catatan: null, penyetuju_uid: uid, pin: p });
  const minta = async (a: AdapterPalsu, jenis: string, rincian: Record<string, unknown>) => {
    const r = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: jenis, nota_id: null, alasan: "Uji", rincian });
    expect(r.ok, JSON.stringify([r.kode, r.rincian])).toBe(true);
    return (r.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
  };

  it("a cart approval names its cart; it is refused for another kind, a larger figure, another customer or two lines", async () => {
    const a = await palsuMasuk();
    await buka(a);
    const s = await satuanDari(a, CV, "HPL-0001");
    const andi = (await a.daftarPelanggan(CV, "andi", 10, 0))[0]!;
    expect(await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "diskon", nota_id: null, alasan: "Uji",
      rincian: { total_tampil: 150_000, jumlah: 35_000 } })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian.kunci_perangkat" } });
    const k1 = kunciBaru();
    const d = await minta(a, "diskon", { total_tampil: 150_000, jumlah: 35_000, kunci_perangkat: k1 });
    expect((await pin(a, d, "uid-senior-1", "111111")).ok).toBe(true);
    expect(await a.aksiSekali("simpan_nota", CV, k1, muatanTunai(s, "1", 185_000, { persetujuan_ongkir_id: d })))
      .toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { jenis_aksi: "diskon", diharapkan: "ongkir" } });
    expect(await a.aksiSekali("simpan_nota", CV, k1, muatanTunai(s, "1", 145_000, { diskon_nota: { jumlah: 40_000, persetujuan_id: d } })))
      .toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "diskon", nilai: 40_000, disetujui: 35_000 } });
    const k2 = kunciBaru();
    const dAndi = await minta(a, "diskon", { total_tampil: 150_000, jumlah: 35_000, kunci_perangkat: k2, pelanggan_id: andi.pelangganId });
    expect((await pin(a, dAndi, "uid-senior-1", "111111")).ok).toBe(true);
    expect(await a.aksiSekali("simpan_nota", CV, k2, muatanTunai(s, "1", 150_000, { diskon_nota: { jumlah: 35_000, persetujuan_id: dAndi } })))
      .toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "pelanggan_id", disetujui: andi.pelangganId } });
    const k3 = kunciBaru();
    const hm = await minta(a, "harga_manual", { total_tampil: 300_000, satuan_jual_id: s.satuanJualId, harga: 150_000, kunci_perangkat: k3 });
    expect((await pin(a, hm, "uid-senior-1", "111111")).ok).toBe(true);
    const baris = { barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty: "1", harga_manual: { harga: 150_000, persetujuan_id: hm } };
    expect(await a.aksiSekali("simpan_nota", CV, k3, muatanTunai(s, "1", 300_000, { baris: [baris, baris] })))
      .toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "baris" } });
    expect((await a.aksiSekali("simpan_nota", CV, k1, muatanTunai(s, "1", 150_000, { diskon_nota: { jumlah: 35_000, persetujuan_id: d } }))).ok).toBe(true);
  });

  it("[rev 3.16] a manual price needs no approval (decision 286); the other limits still apply; a cheaper tier is not judged on it", async () => {
    const a = await palsuMasuk();
    await buka(a);
    const s = await satuanDari(a, CV, "HPL-0001");
    const manual = (harga: number) => ({ baris: [{ barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty: "2", harga_manual: { harga } }] });
    const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "2", 300_000, manual(150_000)));
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    const n = (j.data as { nota: { total: number; baris: Record<string, unknown>[] } }).nota;
    expect(n.total).toBe(300_000);
    expect(n.baris[0]).toMatchObject({ harga_satuan: 150_000, sumber_harga: "manual", tingkat_dipakai: null });
    // a discount above the free limit on that subtotal still needs its approval
    expect(await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "2", 200_000, { ...manual(150_000), diskon_nota: { jumlah: 100_000, persetujuan_id: null } })))
      .toMatchObject({ ok: false, kode: "DISKON_PERLU_PERSETUJUAN" });
    // a total of Rp 0 is still refused
    expect(await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "2", 0, manual(0)))).toMatchObject({ ok: false });
    // a cheaper tier than the customer's own is not judged on a manual line (as the database, step 9)
    expect((await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "2", 300_000, { ...manual(150_000), tingkat_harga: "tukang" }))).ok).toBe(true);
  });

  it("a bad manual price is MUATAN_TIDAK_VALID naming baris[n].harga_manual.harga, as the database's reader; never HARGA_TIDAK_VALID or a thrown error", async () => {
    const a = await palsuMasuk();
    await buka(a);
    const s = await satuanDari(a, CV, "HPL-0001");
    const baris = (harga: unknown, n = 1) => ({
      baris: [...Array.from({ length: n - 1 }, () => ({ barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty: "1", harga_manual: null })),
        { barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty: "1", harga_manual: { harga } }],
    });
    for (const harga of [-1, 1.5, "95000", 9_000_000_000_001, null]) {
      const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", 95_000, baris(harga)));
      expect(j, JSON.stringify(harga)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "baris[1].harga_manual.harga" } });
    }
    // 1-based, as the SQL's 'baris[' || i || ']'
    expect(await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "2", 190_000, baris(-1, 2))))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "baris[2].harga_manual.harga" } });
    // harga_manual itself not an object
    expect(await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", 95_000, { baris: [{ barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty: "1", harga_manual: 95_000 }] })))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "baris[1].harga_manual" } });
  });

  it("a manual price of exactly 9.000.000.000.000 passes the reader; the existing total rule may still refuse the total", async () => {
    const a = await palsuMasuk();
    await buka(a);
    const s = await satuanDari(a, CV, "HPL-0001");
    const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", 9_000_000_000_000, { baris: [{ barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty: "1", harga_manual: { harga: 9_000_000_000_000 } }] }));
    expect(j.kode).not.toBe("MUATAN_TIDAK_VALID");
    expect(j.kode).not.toBe("HARGA_TIDAK_VALID");
  });

  it("the senior limit and the senior's own approvals: above the limit, own kas keluar above the free limit, own from the phone", async () => {
    const a = await palsuMasuk();
    const besar = await minta(a, "kas_keluar", { jumlah: 3_000_001 });
    expect(await pin(a, besar, "uid-senior-1", "111111")).toMatchObject({ kode: "BATAS_PERSETUJUAN_LEWAT", rincian: { batas: 3_000_000 } });
    expect((await pin(a, besar, "uid-pemilik-1", "222222")).ok).toBe(true);
    const sr = await palsuMasuk("senior@contoh.test");
    const sendiri = await minta(sr, "kas_keluar", { jumlah: 250_000 });
    expect(await pin(sr, sendiri, "uid-senior-1", "111111")).toMatchObject({ kode: "PERSETUJUAN_SENDIRI_DILARANG", rincian: { jenis_aksi: "kas_keluar" } });
    const kecil = await minta(sr, "diskon", { total_tampil: 100_000, jumlah: 5_000, kunci_perangkat: kunciBaru() });
    expect(await pin(sr, kecil, "uid-senior-1", "", "ponsel")).toMatchObject({ kode: "PERSETUJUAN_SENDIRI_DILARANG", rincian: { cara: "ponsel" } });
    expect((await pin(sr, kecil, "uid-senior-1", "111111")).ok).toBe(true);
  });

  it("[rev 3.7] a senior never takes out cash above the free limit on an approval they decided for a cashier (decision 190)", async () => {
    const a = await palsuMasuk();
    await buka(a);
    const id = await minta(a, "kas_keluar", { jumlah: 250_000 });
    expect((await pin(a, id, "uid-senior-1", "111111")).ok).toBe(true);
    const keluar = () => a.aksiSekali("catat_kas_keluar", CV, kunciBaru(), { versi: 1, jenis: "biaya", jumlah: 250_000, catatan: "Uji", persetujuan_id: id });
    await a.keluar();
    await a.masuk("senior@contoh.test", "sandi123");
    expect(await keluar()).toMatchObject({ ok: false, kode: "PERSETUJUAN_SENDIRI_DILARANG", rincian: { jenis_aksi: "kas_keluar", jumlah: 250_000 } });
    await a.keluar();
    await a.masuk("kasir@contoh.test", "sandi123");
    expect((await keluar()).ok).toBe(true);
  });

  it("[rev 3.7] no more money goes back than the approver saw: a payment after the decision needs a new approval (decision 189)", async () => {
    const a = await palsuMasuk();
    await buka(a);
    const s = await satuanDari(a, CV, "HPL-0001");
    const andi = (await a.daftarPelanggan(CV, "andi", 10, 0))[0]!;
    const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", 178_000, { pelanggan_id: andi.pelangganId,
      pembayaran: [{ metode: "tempo", jumlah: 178_000, uang_diterima: null, referensi: null }] }));
    expect(j.ok).toBe(true);
    const notaId = (j.data as { nota: { id: string } }).nota.id;
    const m = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "batalkan", nota_id: notaId, alasan: "Uji", rincian: {} });
    expect(m).toMatchObject({ ok: true, data: { permintaan_persetujuan: { nilai_selisih: 0 } } });
    const id = (m.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
    expect((await pin(a, id, "uid-senior-1", "111111")).ok).toBe(true);
    expect((await a.aksiSekali("terima_pembayaran_tempo", CV, kunciBaru(), { versi: 1, nota_id: notaId, metode: "transfer", jumlah: 178_000,
      uang_diterima: null, referensi: "TRF-UJI-1", minta_cetak: false, perangkat: null })).ok).toBe(true);
    expect(await a.aksiSekali("batalkan_nota", CV, kunciBaru(), { versi: 1, nota_id: notaId, alasan: "Uji", persetujuan_id: id, pengembalian: { metode: "tunai" } }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "uang_kembali", nilai: 178_000, disetujui: 0 } });
  });
});
