// The web app's data layer (web/src/data/firebase.ts, AdapterFirebase) against the emulators: every read
// it names exists in the connector and maps to the screens' shapes, and the action answers it relies on
// come back through route B. notaById / notaByKunci / notaByNomor and the print list deep-equal the saving
// answer's data.nota (5.4). The two stores stay apart: a CV cashier's read of TOKO2 is refused. [rev 3.8] The
// purchase reads (class pembelian, 8.2) map to the Pembelian screens' shapes, and a kasir is refused.
// posdb keeps its rows between runs: keys are random and no assertion counts rows of the whole store.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BRG, CV, KASIR, PEMILIK, PLG1, SENIOR, SJ, TOKO2 } from "../../db/tests/isi-uji.ts";
import { isiStok } from "../../db/tests/jual-bantu.ts";
import { AdapterFirebase } from "../../web/src/data/firebase.ts";
import type { NotaLengkap } from "../../web/src/data/jenis.ts";
import { type FormBeli, muatanPembelian, pratinjauPembelian } from "../../web/src/data/pembelian.ts";
import { tanggalWib } from "../../web/src/data/waktu.ts";
import { klienPosdb, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let a: AdapterFirebase;
const SANDI = "sandi-uji-rahasia";
const surel = (uid: string) => `${uid}@uji.invalid`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

async function sebagai(uid: string): Promise<void> {
  await a.keluar();
  await a.masuk(surel(uid), SANDI);
}

const muatanNota = (total: number, o: J = {}) => ({
  versi: 1, jenis_nota: "eceran", pelanggan_id: null, tingkat_harga: null, persetujuan_tingkat_id: null, diskon_nota: null,
  ongkir: 0, persetujuan_ongkir_id: null, persetujuan_tempo_id: null, komisi: null, minta_cetak: true, salinan: 1,
  perangkat: "uji-adapter", catatan: null, total_tampil: total,
  baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1", harga_manual: null }],
  pembayaran: [{ metode: "tunai", jumlah: total, uang_diterima: total, referensi: null }],
  ...o,
});

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  a = new AdapterFirebase({ apiKey: "demo-key", projectId: process.env.GCLOUD_PROJECT ?? "demo-pos", rute: "B", emulator: true });
  await a.masuk(surel(KASIR), SANDI);
  // the CV drawer: keep an open session of today, close one of an earlier day, open one if none
  const s = await k.query(`SELECT s.id, s.tanggal = tanggal_wib(now()) AS hari_ini,
      s.modal_awal + coalesce((SELECT sum(u.jumlah) FROM mutasi_uang u WHERE u.sesi_kas_id = s.id AND u.tempat = 'laci'), 0) AS seharusnya
    FROM sesi_kas s WHERE s.toko_id = $1 AND s.toko_terbuka IS NOT NULL`, [CV]);
  if (s.rows[0] && !s.rows[0].hari_ini) {
    const t = await a.aksiSekali("tutup_sesi_kas", CV, randomUUID(), { versi: 1, sesi_kas_id: s.rows[0].id, uang_dihitung: Number(s.rows[0].seharusnya) });
    expect(t.ok).toBe(true);
  }
  if (!s.rows[0]?.hari_ini) expect((await a.aksiSekali("buka_sesi_kas", CV, randomUUID(), { versi: 1, modal_awal: 200_000 })).ok).toBe(true);
}, 60_000);
afterAll(async () => {
  await a?.keluar();
  await k?.end();
});

describe("AdapterFirebase reads and route B", () => {
  let nota: NotaLengkap;
  let kunci: string;

  beforeAll(async () => {
    await sebagai(KASIR);
    kunci = randomUUID();
    const pertama = await a.aksiSekali("simpan_nota", CV, kunci, muatanNota(1));
    expect(pertama.kode).toBe("HARGA_BERUBAH");
    const total = (pertama.rincian as J).total as number;
    const j = await a.aksiSekali("simpan_nota", CV, kunci, muatanNota(total));
    expect(j).toMatchObject({ ok: true, kode: "OK" });
    nota = (j.data as { nota: NotaLengkap }).nota;
  });

  it("SiapaSaya: the cashier's CV membership with the store settings", async () => {
    const s = await a.siapaSaya();
    expect(s).toMatchObject({ uid: KASIR, aktif: true });
    expect(s!.keanggotaan.find((x) => x.toko.id === CV)).toMatchObject({ peran: "kasir", toko: { kode: "CV", mulaiJual: "2026-12-01" } });
  });

  it("KatalogKasir and KatalogKasirSejak: the 21 fields, ids with dashes", async () => {
    const r = await a.katalogKasir(CV, 1000, 0);
    const trip = r.find((x) => x.satuanJualId === SJ.trip_lembar);
    expect(trip).toMatchObject({ barangId: BRG.trip, kode: "UJI-TRP9", satuan: "lembar", aktif: true });
    expect(typeof trip!.hargaStandar).toBe("number");
    expect((await a.katalogKasirSejak(CV, "2000-01-01T00:00:00Z", 1000)).length).toBeGreaterThan(0);
  });

  it("DaftarPelanggan: the store's customers", async () => {
    // by the fixture's code, not the first page: posdb keeps the customers of earlier runs, and the list is paged by name
    const r = await a.daftarPelanggan(CV, "PLG-UJI1", 50, 0);
    expect(r.find((x) => x.pelangganId === PLG1)).toMatchObject({ tokoId: CV, tingkatHarga: "tukang" });
    expect((await a.daftarPelanggan(CV, "", 50, 0)).length).toBeGreaterThan(0);
  });

  it("[rev 3.7] PelangganById: one customer of the store by id with its terms; an unknown id is null (decision 191)", async () => {
    expect(await a.pelangganById(CV, PLG1)).toMatchObject({ tokoId: CV, pelangganId: PLG1, tingkatHarga: "tukang" });
    expect(await a.pelangganById(CV, randomUUID())).toBeNull();
  });

  it("NotaById, NotaByKunci, NotaByNomor give back the saved nota (5.4)", async () => {
    expect(await a.notaById(CV, nota.id)).toEqual(nota);
    expect(await a.notaByKunci(CV, kunci)).toEqual([nota]);
    expect(await a.notaByNomor(CV, nota.nomor)).toEqual(nota);
    expect(nota.toko.pkp).toBe(true);
    expect(nota.ppn).toBeGreaterThan(0);
  });

  it("Riwayat and RiwayatHariIni list it", async () => {
    const hari = tanggalWib(new Date());
    expect((await a.riwayatHariIni(CV, 500, 0)).find((x) => x.notaId === nota.id)).toMatchObject({ nomor: nota.nomor, tokoId: CV, status: "aktif", total: nota.total });
    expect((await a.riwayat(CV, hari, hari, 500, 0)).some((x) => x.notaId === nota.id)).toBe(true);
  });

  it("AntrianCetak carries the same nota; tandai_cetak takes it off the list", async () => {
    const r = await a.antrianCetak(CV);
    const baris = r.find((x) => x.nota?.id === nota.id);
    expect(baris?.nota).toEqual(nota);
    const t = await a.aksiSekali("tandai_cetak", CV, randomUUID(), { versi: 1, antrian_cetak_id: baris!.id, status: "dicetak" });
    expect(t.ok).toBe(true);
    expect((await a.antrianCetak(CV)).some((x) => x.id === baris!.id)).toBe(false);
  });

  it("SesiKasAktif: the open drawer and its rows", async () => {
    const l = await a.sesiKasAktif(CV);
    expect(l.sesi).toMatchObject({ tokoId: CV, terbuka: true });
    expect(l.mutasi.length).toBeGreaterThan(0);
    // [rev 3.41] a sale's row names its nota by its number (Kas harian links to it); the database keeps no note on such a row.
    // toEqual is exact: the row carries the number and nothing else of the nota (no id: decision 314).
    expect(l.mutasi.find((m) => m.notaNomor === nota.nomor)).toEqual({
      jenis: "penjualan", jumlah: nota.total, catatan: null, waktu: expect.any(String), dibuatOleh: KASIR, notaNomor: nota.nomor,
    });
    // a row that belongs to no nota (cash in and out, a deposit) names none
    for (const m of l.mutasi.filter((x) => !["penjualan", "pengembalian", "pelunasan_tempo"].includes(x.jenis))) {
      expect(m.notaNomor, JSON.stringify(m)).toBeNull();
    }
  });

  it("JawabanAksi: the slips of the key", async () => {
    const r = await a.jawabanAksi(CV, kunci);
    expect(r.map((x) => x.hasil).sort()).toEqual(["ditolak", "ok"]);
  });

  it("TagihanPelanggan: a list for the customer", async () => {
    const r = await a.tagihanPelanggan(CV, PLG1);
    for (const t of r) expect(t).toMatchObject({ tokoId: CV, pelangganId: PLG1 });
  });

  it("[rev 3.7] AntrianCetak: a kwitansi on the print list is the answer's Kwitansi again (kontrak's kwitansiDariBaca)", async () => {
    await sebagai(KASIR);
    const kn = randomUUID();
    const tempo = (t: number) => muatanNota(t, { pelanggan_id: PLG1, minta_cetak: false, pembayaran: [{ metode: "tempo", jumlah: t, uang_diterima: null, referensi: null }] });
    const pertama = await a.aksiSekali("simpan_nota", CV, kn, tempo(1));
    expect(pertama.kode).toBe("HARGA_BERUBAH");
    const total = (pertama.rincian as J).total as number;
    const j = await a.aksiSekali("simpan_nota", CV, kn, tempo(total));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const n = (j.data as { nota: NotaLengkap }).nota;
    // paid in full at once, so the customer's tempo balance stays as it was between runs
    const b = await a.aksiSekali("terima_pembayaran_tempo", CV, randomUUID(), { versi: 1, nota_id: n.id, metode: "tunai", jumlah: total,
      uang_diterima: total, referensi: null, minta_cetak: true, perangkat: "uji-adapter" });
    expect(b.ok, JSON.stringify(b)).toBe(true);
    const d = b.data as J;
    const baris = (await a.antrianCetak(CV)).find((x) => x.id === d.antrian_cetak_id);
    expect(baris).toMatchObject({ jenisDokumen: "kwitansi", nota: null });
    expect(baris!.kwitansi).toEqual(d.kwitansi);
    expect(baris!.kwitansi).toMatchObject({ tagihan: total, sisa_sebelum: total, sisa_sesudah: 0, nomor: n.nomor });
    expect((await a.aksiSekali("tandai_cetak", CV, randomUUID(), { versi: 1, antrian_cetak_id: baris!.id, status: "dicetak" })).ok).toBe(true);
  });

  it("NotaDitahan: a held cart is listed, then discarded", async () => {
    const t = await a.aksiSekali("tahan_nota", CV, randomUUID(), { versi: 1, nama_tahan: "Pak Uji", keranjang: { baris: [{ kode: "UJI-TRP9" }] } });
    expect(t.ok).toBe(true);
    const id = (t.data as J).nota_ditahan.id as string;
    const d = (await a.notaDitahan(CV)).find((x) => x.id === id);
    expect(d).toMatchObject({ kasirUid: KASIR, namaTahan: "Pak Uji", status: "ditahan", muatan: { baris: [{ kode: "UJI-TRP9" }] } });
    expect((await a.aksiSekali("lanjutkan_nota_ditahan", CV, randomUUID(), { versi: 1, nota_ditahan_id: id, status: "dibuang" })).ok).toBe(true);
    expect((await a.notaDitahan(CV)).some((x) => x.id === id)).toBe(false);
  });

  it("an approval: requested by the cashier, listed with the approvers, decided from the senior's phone (pinPos)", async () => {
    const m = await a.aksiSekali("minta_persetujuan", CV, randomUUID(), { versi: 1, jenis_aksi: "diskon", alasan: "Pelanggan lama", rincian: { total_tampil: 100_000, jumlah: 5_000, kunci_perangkat: randomUUID() } });
    expect(m.ok).toBe(true);
    const pid = (m.data as J).permintaan_persetujuan.id as string;
    expect((await a.persetujuanMenunggu(CV)).find((x) => x.id === pid)).toMatchObject({ jenisAksi: "diskon", dimintaOleh: KASIR, nilaiBanding: 100_000 });
    const p = await a.penyetuju(CV);
    expect(p.map((x) => x.uid).sort()).toEqual(expect.arrayContaining([PEMILIK, SENIOR]));
    expect(p.some((x) => x.uid === KASIR)).toBe(false);

    await sebagai(SENIOR);
    const j = await a.putuskanPersetujuan({ toko: CV, kunci: randomUUID(), permintaan_id: pid, keputusan: "disetujui", cara: "ponsel", catatan: null });
    expect(j).toMatchObject({ ok: true, data: { putusan: { keputusan: "disetujui", sendiri: false } } });
    expect((await a.persetujuanMenunggu(CV)).some((x) => x.id === pid)).toBe(false);
  });

  it("DaftarGalat (pemilik): the refusal of the first send is listed", async () => {
    await sebagai(PEMILIK);
    const dari = new Date(Date.now() - 3600_000).toISOString();
    const sampai = new Date(Date.now() + 60_000).toISOString();
    const r = await a.daftarGalat(CV, dari, sampai);
    expect(r.find((x) => x.kunci === kunci)).toMatchObject({ kode: "HARGA_BERUBAH", jenis: "penolakan" });
  });

  it("the stores stay apart: a CV cashier's read of TOKO2 is refused", async () => {
    await sebagai(KASIR);
    await expect(a.katalogKasir(TOKO2, 10, 0)).rejects.toMatchObject({ name: "GalatTransport" });
    await expect(a.notaById(TOKO2, nota.id)).rejects.toMatchObject({ name: "GalatTransport" });
  });
});

describe("[rev 3.8] AdapterFirebase purchase reads (class pembelian)", () => {
  const TAG = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  let sup = "";
  let beli: { id: string; total: number } = { id: "", total: 0 };
  const hari = tanggalWib(new Date());

  beforeAll(async () => {
    if ((await k.query("SELECT 1 FROM batch_saldo_awal WHERE toko_id = $1 AND jenis = 'stok'", [CV])).rowCount === 0) {
      await isiStok(k, CV, BRG.trip, "10", 150_000);
    }
    await sebagai(PEMILIK);
    const s = await a.aksiSekali("simpan_supplier", CV, randomUUID(), { versi: 1, supplier: { id: null, nama: `PT Adapter Uji ${TAG}`, pkp: true,
      harga_termasuk_ppn: false, tempo_hari: 14 } });
    expect(s.ok, JSON.stringify(s)).toBe(true);
    sup = (s.data as J).supplier.id;
  }, 60_000);

  it("PengaturanPajakToko and the preview: the saved purchase has the screen's total; the reads give it back", async () => {
    const pajak = await a.pengaturanPajak(CV);
    expect(pajak.some((p) => p.pkp && p.tarifPpnBp > 0 && p.dppPenyebut > 0)).toBe(true);
    const f: FormBeli = { supplierId: sup, supplierPkp: null, nomorNota: `ADP-${TAG}`, tanggalNota: hari, tanggalTerima: hari, caraBayar: "tempo", jatuhTempo: "",
      hargaTermasukPpn: false, faktur: null, kasTunai: [], bayar: null, catatan: "",
      baris: [{ kunci: "1", barangId: BRG.trip, satuanJualId: SJ.trip_lembar, kode: "", nama: "", satuan: "lembar", isi: "1", qty: "2", qtyTeks: "2", harga: 90_000 }] };
    const p = pratinjauPembelian(pajak, f, true);
    expect(p.ok).toBe(true);
    const total = p.ok ? p.hasil.total : 0;
    const j = await a.aksiSekali("simpan_pembelian", CV, randomUUID(), muatanPembelian(f, total, { supplierPkpDiketahui: true }));
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    beli = { id: (j.data as J).pembelian.id, total: (j.data as J).pembelian.total };
    expect(beli.total).toBe(total);

    expect((await a.daftarSupplier(CV, `Adapter Uji ${TAG}`, 10, 0))[0]).toMatchObject({ id: sup, pkp: true, tempoHari: 14, syaratToko: null });
    const d = (await a.pembelianById(CV, beli.id))!;
    expect(d).toMatchObject({ id: beli.id, supplierId: sup, nomorNota: `ADP-${TAG}`, total, supplierPkp: true, ppnDapatDikreditkan: true, jenis: "pembelian" });
    expect(d.ppn).toBe(p.ok ? p.hasil.ppn : -1);
    expect(d.baris).toMatchObject([{ noBaris: 1, barangId: BRG.trip, satuanJualId: SJ.trip_lembar, hargaSatuan: 90_000, ongkir: [] }]);
    expect(Number(d.baris[0]!.qty)).toBe(2);
    expect(await a.pembelianByNomor(CV, sup, `adp-${TAG}`.toLowerCase())).toMatchObject([{ id: beli.id, jenis: "pembelian", total }]);
    expect((await a.daftarPembelian(CV, hari, hari, 500, 0)).find((t) => t.pembelianId === beli.id)).toMatchObject({ jenis: "pembelian", sisa: total, dibalik: false });
    expect(await a.tagihanSupplier(CV, sup)).toMatchObject([{ tagihanId: beli.id, pembelianId: beli.id, pembagianOngkirId: null, total, dibayar: 0, sisa: total }]);
    expect((await a.saldoSupplier(CV)).find((x) => x.supplierId === sup)).toMatchObject({ utang: total, kredit: 0, jumlahTagihan: 1 });
  });

  it("a payment clears the bill; DaftarPembayaranSupplier lists it with its allocation", async () => {
    const j = await a.aksiSekali("bayar_supplier", CV, randomUUID(), { versi: 1, supplier_id: sup, tempat: "rekening", jumlah: beli.total, referensi: `TRF-${TAG}`,
      catatan: null, alokasi: [{ pembelian_id: beli.id, jumlah: beli.total }], kredit: null });
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    expect(await a.tagihanSupplier(CV, sup)).toEqual([]);
    expect((await a.saldoSupplier(CV)).find((x) => x.supplierId === sup)).toBeUndefined();
    const ps = (await a.daftarPembayaranSupplier(CV, hari)).filter((x) => x.supplierId === sup);
    expect(ps).toMatchObject([{ jenis: "bayar", tempat: "rekening", jumlah: beli.total, referensi: `TRF-${TAG}`, membalikPembayaranId: null,
      alokasi: [{ pembelianId: beli.id, pembagianOngkirId: null, jumlah: beli.total }] }]);
    expect((await a.daftarPembelian(CV, hari, hari, 500, 0)).find((t) => t.pembelianId === beli.id)).toMatchObject({ sisa: 0, dibayar: beli.total });
  });

  it("PersetujuanMenungguPemilik lists the owner's own reversal request; a kasir reads no purchase data", async () => {
    const r = await a.aksiSekali("minta_persetujuan", CV, randomUUID(), { versi: 1, jenis_aksi: "batalkan_pembelian", rujukan_id: beli.id, alasan: "uji adapter", rincian: {} });
    expect(r.ok, JSON.stringify([r.kode, r.rincian])).toBe(true);
    const id = (r.data as J).permintaan_persetujuan.id;
    expect((await a.persetujuanMenungguPemilik(CV)).find((x) => x.id === id)).toMatchObject({ jenisAksi: "batalkan_pembelian", rujukanId: beli.id });
    expect((await a.persetujuanMenunggu(CV)).find((x) => x.id === id)).toBeUndefined();
    await sebagai(KASIR);
    await expect(a.daftarSupplier(CV, "", 10, 0)).rejects.toMatchObject({ name: "GalatTransport" });
    await expect(a.tagihanSupplier(CV, sup)).rejects.toMatchObject({ name: "GalatTransport" });
    await expect(a.pengaturanPajak(CV)).rejects.toMatchObject({ name: "GalatTransport" });
    await expect(a.persetujuanMenungguPemilik(CV)).rejects.toMatchObject({ name: "GalatTransport" });
  });
});
