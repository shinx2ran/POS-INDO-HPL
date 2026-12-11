// The cashier core through the emulator (spec 5, 7.1, 7.2, 8.1-8.3, 10.4): simpan_nota on route A and route B,
// then the reads of baca.gql: NotaById / NotaByKunci / NotaByNomor through notaDariBaca deep-equal the saving
// answer's data.nota (5.4, a reprint is the same nota), the print list, Riwayat, the drawer, the tempo bills
// (then paid off with terima_pembayaran_tempo, so posdb's balance does not grow run after run), the catalogue's
// 21 fields, and the read classes of 8.1 on both stores. This first run of the @view types settles Open 12.3 #6
// locally. posdb keeps its rows between runs: keys are random, a session left open on an earlier day is
// closed first, and no assertion counts rows of the whole store.
import { randomUUID } from "node:crypto";
import { type DataSimpanNota, type HasilNotaById, type NotaBaca, type PembayaranKwitansiBaca, kwitansiDariBaca, kwitansiUntukCetak, normalUuid, notaDariBaca,
  notaDariBaris, notaUntukCetak } from "../../packages/kontrak/src/index.ts";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BRG, CV, KASIR, KONSULTAN, PEMILIK, PLG1, SJ, TOKO2 } from "../../db/tests/isi-uji.ts";
import { type Perangkat, galat, klienPosdb, kueri, masuk, mutasi, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let kasir: Perangkat;
let konsultan: Perangkat;
let pemilik: Perangkat;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

/** An action through route A (AksiLangsung); the answer envelope. */
const langsung = (p: Perangkat, aksi: string, muatan: unknown, kunci = randomUUID(), toko = CV) =>
  mutasi<{ hasil: { jawaban: J } }>(p.dc, "AksiLangsung", { aksi, toko, kunci, muatan }).then((d) => d.hasil.jawaban);
/** An action through route B (AjukanAksi); the answer envelope. */
const ajukan = (p: Perangkat, aksi: string, muatan: unknown, kunci = randomUUID(), toko = CV) =>
  mutasi<{ query: { permintaanAksi: { jawaban: J } } }>(p.dc, "AjukanAksi", { aksi, toko, kunci, muatan })
    .then((d) => d.query.permintaanAksi.jawaban);

const muatanNota = (o: J, total: number) => ({
  versi: 1, jenis_nota: "eceran", pelanggan_id: null, tingkat_harga: null, persetujuan_tingkat_id: null, diskon_nota: null,
  ongkir: 0, persetujuan_ongkir_id: null, persetujuan_tempo_id: null, komisi: null, minta_cetak: false, salinan: null,
  perangkat: "uji-emu", catatan: null, ...o, total_tampil: total,
  pembayaran: [{ metode: o.metode ?? "tunai", jumlah: total, uang_diterima: (o.metode ?? "tunai") === "tunai" ? total + 50_000 : null, referensi: null }],
});
/** Saves a nota as a device does: total 1 first, then the database's total from HARGA_BERUBAH, same key. */
async function simpan(kirim: typeof langsung, p: Perangkat, o: J): Promise<J> {
  const kunci = randomUUID();
  const a = await kirim(p, "simpan_nota", muatanNota(o, 1), kunci);
  expect(a.kode).toBe("HARGA_BERUBAH");
  return kirim(p, "simpan_nota", muatanNota(o, a.rincian.total), kunci);
}

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [kasir, konsultan, pemilik] = await Promise.all([masuk(KASIR), masuk(KONSULTAN), masuk(PEMILIK)]);
  // the CV drawer: close a session left open on an earlier day, then open today's (or keep today's)
  const s = await k.query(`SELECT s.id, s.tanggal = tanggal_wib(now()) AS hari_ini,
      s.modal_awal + coalesce((SELECT sum(u.jumlah) FROM mutasi_uang u WHERE u.sesi_kas_id = s.id AND u.tempat = 'laci'), 0) AS seharusnya
    FROM sesi_kas s WHERE s.toko_id = $1 AND s.toko_terbuka IS NOT NULL`, [CV]);
  if (s.rows[0] && !s.rows[0].hari_ini) {
    const t = await langsung(pemilik, "tutup_sesi_kas", { versi: 1, sesi_kas_id: s.rows[0].id, uang_dihitung: Number(s.rows[0].seharusnya) });
    expect(t.ok).toBe(true);
  }
  if (!s.rows[0]?.hari_ini) expect((await langsung(kasir, "buka_sesi_kas", { versi: 1, modal_awal: 500_000 })).ok).toBe(true);
}, 60_000);
afterAll(async () => {
  await Promise.all([kasir, konsultan, pemilik].map((p) => p?.tutup()));
  await k?.end();
});

const baris = () => [
  { barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "2", harga_manual: null },
  { barang_id: BRG.kabel, satuan_jual_id: SJ.kabel_meter, qty: "2.5", harga_manual: null },
];

describe("simpan_nota through the connector, read back through NotaById", () => {
  let a: J;
  let nota: DataSimpanNota["nota"];
  beforeAll(async () => {
    a = await simpan(langsung, kasir, { baris: baris(), ongkir: 25_000, minta_cetak: true, salinan: 1 });
    nota = a.data.nota;
  });

  it("route A saves a numbered nota of the token's cashier", () => {
    expect(a).toMatchObject({ ok: true, kode: "OK", ulangan: false });
    expect(nota.nomor).toMatch(/^CV-\d{6}-\d{3}$/);
    expect(nota).toMatchObject({ toko_id: CV, kasir_uid: KASIR, kasir_nama: "Kasir Uji", toko: { pkp: true } });
    expect(nota.baris.map((b) => [b.jenis_baris, b.qty])).toEqual([["barang", "2.000"], ["barang", "2.500"], ["ongkir", "1.000"]]);
    expect(nota.total).toBe(2 * 120_000 + 22_500 + 25_000);
    expect(a.data.antrian_cetak_id).toEqual(expect.any(String));
  });

  it("NotaById, NotaByKunci and NotaByNomor give back the same nota (5.4)", async () => {
    const byId = await kueri<HasilNotaById>(kasir.dc, "NotaById", { toko: CV, id: nota.id });
    expect(notaDariBaca(byId)).toEqual(nota);
    const r = await k.query("SELECT kunci_perangkat FROM nota WHERE id = $1", [nota.id]);
    const byKunci = await kueri<HasilNotaById>(kasir.dc, "NotaByKunci", { toko: CV, kunci: r.rows[0].kunci_perangkat });
    expect(notaDariBaca(byKunci)).toEqual(nota);
    const byNomor = await kueri<HasilNotaById>(konsultan.dc, "NotaByNomor", { toko: CV, nomor: nota.nomor });
    expect(notaDariBaca(byNomor)).toEqual(nota);
    expect(notaUntukCetak(notaDariBaca(byId))).toEqual(notaUntukCetak(nota));
  });

  it("the print list holds it, with the same nota; tandai_cetak takes it off", async () => {
    const l = await kueri<{ antrianCetaks: (J & { nota: NotaBaca })[] }>(kasir.dc, "AntrianCetak", { toko: CV });
    const x = l.antrianCetaks.find((r) => r.nota?.id.replace(/-/g, "") === nota.id.replace(/-/g, ""))!;
    expect(x).toMatchObject({ jenisDokumen: "nota", salinan: 1, cetakUlang: false, perangkat: "uji-emu" });
    expect(notaDariBaris(x.nota)).toEqual(nota);
    const t = await langsung(kasir, "tandai_cetak", { versi: 1, antrian_cetak_id: a.data.antrian_cetak_id, status: "dicetak" });
    expect(t).toMatchObject({ ok: true, data: { antrian_cetak: { status: "dicetak", dicetak_oleh: KASIR } } });
    const l2 = await kueri<{ antrianCetaks: J[] }>(kasir.dc, "AntrianCetak", { toko: CV });
    expect(l2.antrianCetaks.some((r) => r.id.replace(/-/g, "") === a.data.antrian_cetak_id.replace(/-/g, ""))).toBe(false);
  });

  it("RiwayatHariIni and Riwayat list it with its status and method", async () => {
    const h = await kueri<{ vRiwayatNotas: J[] }>(kasir.dc, "RiwayatHariIni", { toko: CV, batas: 500, lewati: 0 });
    const x = h.vRiwayatNotas.find((r) => r.nomor === nota.nomor);
    expect(x).toMatchObject({ hariIni: true, status: "aktif", metode: "tunai", kasirNama: "Kasir Uji", pembeliNama: "Umum" });
    expect(Number(x!.total)).toBe(nota.total);
    expect(Number(x!.sisaTempo)).toBe(0);
    const r = await kueri<{ vRiwayatNotas: J[] }>(konsultan.dc, "Riwayat", { toko: CV, dari: nota.tanggal, sampai: nota.tanggal, batas: 500, lewati: 0 });
    expect(r.vRiwayatNotas.map((v) => v.nomor)).toContain(nota.nomor);
  });

  it("SesiKasAktif shows the drawer with the cash sale in it", async () => {
    const s = await kueri<{ vSesiKases: J[]; mutasiUangs: J[] }>(kasir.dc, "SesiKasAktif", { toko: CV });
    expect(s.vSesiKases).toHaveLength(1);
    expect(s.vSesiKases[0]).toMatchObject({ terbuka: true });
    expect(Number(s.vSesiKases[0]!.penjualanTunai)).toBeGreaterThanOrEqual(nota.total);
    expect(s.mutasiUangs.some((m) => m.jenis === "penjualan" && Number(m.jumlah) === nota.total)).toBe(true);
    // [rev 3.41] the sale's row carries its nota: the number the screen shows and links
    const baris = s.mutasiUangs.filter((m) => m.nota?.nomor === nota.nomor);
    expect(baris).toHaveLength(1);
    expect(baris[0]).toMatchObject({ jenis: "penjualan", catatan: null });
    // the number only: the read hands every member of the store the row, so it never carries the nota's id (decision 314)
    expect(Object.keys(baris[0]!.nota)).toEqual(["nomor"]);
    expect(Number(baris[0]!.jumlah)).toBe(nota.total);
  });
});

describe("[rev 3.16] a manual price through the connector, with no approval (decision 286)", () => {
  it("route A saves it as 'manual' at the typed price, and NotaById reads it back the same", async () => {
    const a = await simpan(langsung, kasir, { baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "2", harga_manual: { harga: 95_000 } }] });
    expect(a, JSON.stringify(a)).toMatchObject({ ok: true, kode: "OK" });
    const n = a.data.nota;
    expect(n.total).toBe(190_000);
    expect(n.baris[0]).toMatchObject({ harga_satuan: 95_000, sumber_harga: "manual", tingkat_dipakai: null });
    expect(notaDariBaca(await kueri<HasilNotaById>(kasir.dc, "NotaById", { toko: CV, id: n.id }))).toEqual(n);
    const r = await k.query("SELECT harga_persetujuan_id FROM baris_nota WHERE nota_id = $1", [n.id]);
    expect(r.rows).toEqual([{ harga_persetujuan_id: null }]);
  });
});

describe("route B, tempo and its payment", () => {
  it("a tempo nota through AjukanAksi shows in TagihanPelanggan; terima_pembayaran_tempo pays it off", async () => {
    const a = await simpan(ajukan, kasir, { pelanggan_id: PLG1, metode: "tempo",
      baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1", harga_manual: null }] });
    expect(a).toMatchObject({ ok: true, data: { nota: { tingkat_harga: "tukang", total: 115_000 } } });
    const n = a.data.nota;
    expect(notaDariBaca(await kueri<HasilNotaById>(kasir.dc, "NotaById", { toko: CV, id: n.id }))).toEqual(n);
    const t = await kueri<{ vTagihanTerbukas: J[] }>(kasir.dc, "TagihanPelanggan", { toko: CV, pelanggan: PLG1 });
    const x = t.vTagihanTerbukas.find((r) => r.nomor === n.nomor)!;
    expect(x).toMatchObject({ jenis: "nota", jatuhTempo: n.jatuh_tempo, lewat: false, dimuatKemudian: false });
    expect(Number(x.sisa)).toBe(115_000);
    const b = await langsung(kasir, "terima_pembayaran_tempo", { versi: 1, nota_id: n.id, metode: "tunai", jumlah: 115_000,
      uang_diterima: 120_000, referensi: null, minta_cetak: false, perangkat: "uji-emu" });
    expect(b).toMatchObject({ ok: true, data: { pembayaran: { sisa_sesudah: 0 }, kwitansi: { nomor: n.nomor, kembalian: 5_000, sisa_sesudah: 0 } } });
    const t2 = await kueri<{ vTagihanTerbukas: J[] }>(kasir.dc, "TagihanPelanggan", { toko: CV, pelanggan: PLG1 });
    expect(t2.vTagihanTerbukas.some((r) => r.nomor === n.nomor)).toBe(false);
    // a paid-off nota keeps only the pada_nota rows on its print (5.4)
    expect(notaDariBaca(await kueri<HasilNotaById>(kasir.dc, "NotaById", { toko: CV, id: n.id }))).toEqual(n);
  });
});

describe("[rev 3.13] the store's brand and nota message through the connector", () => {
  const setel = (m: J, p = pemilik) => langsung(p, "simpan_toko", { versi: 1, ...m });
  // posdb keeps its rows between runs: the CV goes back to no brand and no message
  afterAll(async () => { await setel({ merek_cetak: null, pesan_nota: null }); });

  it("the owner sets them (tidied), SiapaSaya shows them; a cashier is refused", async () => {
    expect(await setel({ merek_cetak: "  Contoh HPL ", pesan_nota: " Barang yang sudah dibeli \r\n\n tidak dapat dikembalikan " }))
      .toMatchObject({ ok: true, data: { toko: { merek_cetak: "Contoh HPL", pesan_nota: "Barang yang sudah dibeli\ntidak dapat dikembalikan" } } });
    expect(await setel({ merek_cetak: "Lain" }, kasir)).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    expect(await setel({ pesan_nota: "1\n2\n3\n4\n5\n6" })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pesan_nota" } });
    const d = await kueri<{ pengguna: J }>(kasir.dc, "SiapaSaya");
    const t = (d.pengguna.keanggotaanTokos_on_pengguna as J[]).map((x) => x.toko).find((x) => normalUuid(x.id) === CV)!;
    expect(t).toMatchObject({ merekCetak: "Contoh HPL", pesanNota: "Barang yang sudah dibeli\ntidak dapat dikembalikan" });
  });

  it("a nota keeps them: NotaById and the print list give the snapshot back after the settings change; so does its kwitansi", async () => {
    const a = await simpan(langsung, kasir, { pelanggan_id: PLG1, metode: "tempo", minta_cetak: true, salinan: 1,
      baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1", harga_manual: null }] });
    expect(a.ok, JSON.stringify(a)).toBe(true);
    const n = a.data.nota;
    expect(n.toko).toMatchObject({ merek: "Contoh HPL", pesan_nota: "Barang yang sudah dibeli\ntidak dapat dikembalikan" });
    expect((await setel({ merek_cetak: "Contoh Baru", pesan_nota: null })).ok).toBe(true);
    const byId = notaDariBaca(await kueri<HasilNotaById>(kasir.dc, "NotaById", { toko: CV, id: n.id }));
    expect(byId).toEqual(n);
    const c = notaUntukCetak(byId);
    expect(c.merek).toBe("Contoh HPL");
    expect(c.kaki.slice(-3)).toEqual(["Barang yang sudah dibeli", "tidak dapat dikembalikan", "Terima kasih"]);
    const l = await kueri<{ antrianCetaks: (J & { nota: NotaBaca })[] }>(kasir.dc, "AntrianCetak", { toko: CV });
    expect(notaDariBaris(l.antrianCetaks.find((r) => normalUuid(r.id) === normalUuid(a.data.antrian_cetak_id))!.nota)).toEqual(n);
    // its kwitansi: the brand of the nota's snapshot, from the answer and from the print list's payment read
    const b = await langsung(kasir, "terima_pembayaran_tempo", { versi: 1, nota_id: n.id, metode: "tunai", jumlah: n.total,
      uang_diterima: n.total, referensi: null, minta_cetak: true, salinan: 1, perangkat: "uji-emu" });
    expect(b).toMatchObject({ ok: true, data: { kwitansi: { toko: { merek: "Contoh HPL" } } } });
    const l2 = await kueri<{ antrianCetaks: J[] }>(kasir.dc, "AntrianCetak", { toko: CV });
    const kw = l2.antrianCetaks.find((r) => normalUuid(r.id) === normalUuid(b.data.antrian_cetak_id))!;
    expect(kwitansiDariBaca(kw.pembayaran as PembayaranKwitansiBaca)).toEqual(b.data.kwitansi);
    expect(kwitansiUntukCetak(b.data.kwitansi).merek).toBe("Contoh HPL");
    for (const id of [a.data.antrian_cetak_id, b.data.antrian_cetak_id]) {
      expect((await langsung(kasir, "tandai_cetak", { versi: 1, antrian_cetak_id: id, status: "dicetak" })).ok).toBe(true);
    }
  });
});

describe("[rev 3.17] tunai + transfer on one nota through the connector (decision 287)", () => {
  const setel = (nyala: boolean) => langsung(pemilik, "simpan_toko", { versi: 1, bayar_campur_boleh: nyala });
  // posdb keeps its rows between runs: the CV goes back to one method per nota
  afterAll(async () => { await setel(false); });
  const laci = async () => Number((await k.query(`SELECT s.modal_awal + coalesce((SELECT sum(u.jumlah) FROM mutasi_uang u
      WHERE u.sesi_kas_id = s.id AND u.tempat = 'laci'), 0) AS j FROM sesi_kas s WHERE s.toko_terbuka = $1`, [CV])).rows[0].j);
  const campur = (total: number, tunai: number) => ({ ...muatanNota({ baris: baris() }, total),
    pembayaran: [{ metode: "tunai", jumlah: tunai, uang_diterima: tunai, referensi: null },
      { metode: "transfer", jumlah: total - tunai, uang_diterima: null, referensi: "TRF-EMU-1" }] });

  it("refused while off; the owner switches it on and SiapaSaya shows it; the nota reads back with both rows; the drawer takes the cash part", async () => {
    expect((await setel(false)).ok).toBe(true);
    const kunci = randomUUID();
    const a = await langsung(kasir, "simpan_nota", campur(2, 1), kunci);
    expect(a.kode).toBe("HARGA_BERUBAH");
    const total = a.rincian.total as number;
    expect(total).toBe(262_500);
    expect((await langsung(kasir, "simpan_nota", campur(total, 100_000), kunci)).kode).toBe("BAYAR_CAMPUR_BELUM");
    expect((await setel(true)).ok).toBe(true);
    // only one tunai row + one transfer row
    expect(await langsung(kasir, "simpan_nota", { ...campur(total, 100_000), pembayaran: [{ metode: "tunai", jumlah: 100_000 },
      { metode: "tunai", jumlah: total - 100_000 }] }, kunci)).toMatchObject({ ok: false, kode: "BAYAR_CAMPUR_BELUM", rincian: { sebab: "kombinasi" } });
    expect((await langsung(kasir, "simpan_toko", { versi: 1, bayar_campur_boleh: false })).kode).toBe("PERAN_TIDAK_BOLEH");
    const d = await kueri<{ pengguna: J }>(kasir.dc, "SiapaSaya");
    const t = (d.pengguna.keanggotaanTokos_on_pengguna as J[]).map((x) => x.toko).find((x) => normalUuid(x.id) === CV)!;
    expect(t.bayarCampurBoleh).toBe(true);
    const sebelum = await laci();
    const j = await langsung(kasir, "simpan_nota", campur(total, 100_000), kunci);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const nota = j.data.nota as DataSimpanNota["nota"];
    // _nota_json and the read give tunai first, then transfer (rev 3.17)
    expect(nota.pembayaran.map((p) => [p.metode, p.jumlah, p.uang_diterima, p.kembalian, p.referensi])).toEqual([
      ["tunai", 100_000, 100_000, 0, null], ["transfer", 162_500, null, null, "TRF-EMU-1"]]);
    expect(notaDariBaca(await kueri<HasilNotaById>(kasir.dc, "NotaById", { toko: CV, id: nota.id }))).toEqual(nota);
    expect(await laci()).toBe(sebelum + 100_000);
    const h = await kueri<{ vRiwayatNotas: J[] }>(kasir.dc, "RiwayatHariIni", { toko: CV, batas: 500, lewati: 0 });
    expect(h.vRiwayatNotas.find((r) => r.nomor === nota.nomor)).toMatchObject({ metode: "transfer,tunai" });
  });
});

describe("the catalogue and the customer list", () => {
  it("KatalogKasir rows hold exactly the 23 fields ([rev 3.19] merek; [rev 3.28] kembaranId); the selling units of the seeded items are there", async () => {
    const r = await kueri<{ vKatalogs: J[] }>(kasir.dc, "KatalogKasir", { toko: CV, batas: 1000, lewati: 0 });
    for (const x of r.vKatalogs) expect(Object.keys(x)).toHaveLength(23);
    const lembar = r.vKatalogs.find((x) => x.satuanJualId.replace(/-/g, "") === SJ.trip_lembar.replace(/-/g, ""))!;
    expect(lembar).toMatchObject({ kode: "UJI-TRP9", satuan: "lembar", aktif: true, kodeToqoo: "TQ-UJI-001", kembaranId: null });
    expect(Number(lembar.hargaStandar)).toBe(120_000);
    expect(r.vKatalogs.some((x) => x.kode === "UJI-CAT")).toBe(false);
    const sejak = await kueri<{ vKatalogs: J[] }>(kasir.dc, "KatalogKasirSejak", { toko: CV, sejak: "2000-01-01T00:00:00Z", batas: 1000 });
    expect(sejak.vKatalogs.length).toBe(r.vKatalogs.length);
  });
  it("DaftarPelanggan finds the customer with its terms and tempo balance, the last 4 identity digits only", async () => {
    const r = await kueri<{ vPelangganTokos: J[] }>(kasir.dc, "DaftarPelanggan", { toko: CV, cari: "Bengkel Uji", batas: 50, lewati: 0 });
    const p = r.vPelangganTokos.find((x) => x.kode === "PLG-UJI1")!;
    expect(p).toMatchObject({ tingkatHarga: "tukang", tempoAktif: true, lamaTempoHari: 30, identitasLengkap: false });
    expect(Number(p.limitTempo)).toBe(5_000_000);
    const s = (await k.query("SELECT saldo FROM _saldo_tempo($1, $2, tanggal_wib(now()))", [CV, PLG1])).rows[0].saldo;
    expect(Number(p.saldoTempo)).toBe(Number(s));
  });
});

describe("8.1 read classes", () => {
  const DITOLAK = /PERMISSION_DENIED|permission|unauthorized/i;
  it("a cashier of CV is not a member of TOKO2: BUKAN_ANGGOTA", async () => {
    const e = await galat(kueri(kasir.dc, "RiwayatHariIni", { toko: TOKO2, batas: 10, lewati: 0 }));
    expect(`${e.code} ${e.message}`).toMatch(/BUKAN_ANGGOTA/);
  });
  it("DaftarGalat is the owner's: a cashier is refused, the owner reads it", async () => {
    const v = { toko: CV, dari: "2000-01-01T00:00:00Z", sampai: "2100-01-01T00:00:00Z" };
    const e = await galat(kueri(kasir.dc, "DaftarGalat", v));
    expect(`${e.code} ${e.message}`).toMatch(DITOLAK);
    expect(e.message).toMatch(/PERAN_TIDAK_BOLEH/);
    expect(Array.isArray((await kueri<{ daftarGalats: J[] }>(pemilik.dc, "DaftarGalat", v)).daftarGalats)).toBe(true);
  });
  it("Riwayat of TOKO2 (laporan_pemilik_saja) is the owner's only", async () => {
    const v = { toko: TOKO2, dari: "2027-02-01", sampai: "2027-02-28", batas: 10, lewati: 0 };
    expect((await kueri<{ vRiwayatNotas: J[] }>(pemilik.dc, "Riwayat", v)).vRiwayatNotas).toEqual(expect.any(Array));
  });
});
