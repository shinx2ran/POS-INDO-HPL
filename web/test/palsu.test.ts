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
    const r = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "diskon", nota_id: null, alasan: "Pelanggan lama", rincian: { jumlah: 35_000 } });
    const pid = (r.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
    const salah = await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-senior-1", pin: "000000" });
    expect((salah.data as { cocok?: boolean } | null)?.cocok).toBe(false);
    const benar = await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-senior-1", pin: "111111" });
    expect(benar.ok).toBe(true);
    const m2 = { ...m, diskon_nota: { jumlah: 35_000, persetujuan_id: pid } };
    expect((await a.aksiSekali("simpan_nota", CV, kunciBaru(), m2)).ok).toBe(true);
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
