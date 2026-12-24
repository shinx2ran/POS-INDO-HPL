// [rev 3.13] (decision 282) The paper nota as a mode of the till (4.5 simpan_nota_kertas, decisions 49, 228, 232, 233): a
// sale written on paper while the app was down, typed in afterwards. The same cart, customer, prices and payment as an
// ordinary sale; the number and date of the paper; the nota_kertas approval every time, asked for this entry's save key,
// customer, number, date and total; no print; the mode ends after each save. Every name and number is invented.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { hitungKeranjang, keranjangKosong, muatanNotaKertas, sidikNotaKertas } from "../src/data/keranjang.ts";
import { skemaMuatan } from "../src/data/muatan.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { pesanKertasKurang } from "../src/hal/Kasir.tsx";
import { PESAN_KODE } from "@pos/kontrak";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2, hargaManual, muatanTunai, satuanDari } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell
const HARI_INI = "2026-12-07";                    // SEKARANG in WIB

/** The device's day is the fake's day: the date field's limit and the local checks read the device clock. */
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: SEKARANG }); });
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function siap(opsi: { sesi?: boolean; sekarang?: Date; toko?: string[]; jam?: boolean } = {}) {
  const sekarang = opsi.sekarang ?? SEKARANG;
  vi.setSystemTime(sekarang);
  // jam: the fake's clock follows the faked device clock (a test that moves time on)
  const a = new AdapterPalsu({ sekarang: opsi.jam ? () => new Date() : () => sekarang });
  await a.masuk("kasir@contoh.test", "sandi123");
  if (opsi.sesi !== false) for (const t of opsi.toko ?? [CV]) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
function pasang(a: AdapterPalsu, awal = "/kasir") {
  return render(
    <MemoryRouter initialEntries={[awal]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
const log = (a: AdapterPalsu, aksi: string, dari = 0) => a.log.slice(dari).filter((l) => l.aksi === aksi);
const kunciUnik = (a: AdapterPalsu, aksi: string, dari = 0) => new Set(log(a, aksi, dari).map((l) => l.kunci)).size;
const dis = (e: HTMLElement) => e.matches(":disabled");

/** The first answer of a logged action (what the fake answered under its key). */
async function jawab(a: AdapterPalsu, toko: string, l: { kunci: string }) {
  return (await a.jawabanAksi(toko, l.kunci)).map((x) => x.jawaban as { ok: boolean; kode: string; data: M | null; rincian: M | null });
}

// ---------------------------------------------------------------- the data layer, no screen

/** A paper nota through the fake's API as the screen does it: the total, the approval asked and decided, then the save. */
async function kertasApi(a: AdapterPalsu, toko: string, nomor: string, tanggal: string, o: { qty?: string; kode?: string; kunci?: string; pelanggan?: string | null; pemilik?: boolean } = {}) {
  const s = await satuanDari(a, toko, o.kode ?? "LEM-0001");
  const qty = o.qty ?? "1";
  const kunci = o.kunci ?? kunciBaru();
  const total = ((await a.aksiSekali("simpan_nota", toko, kunciBaru(), muatanTunai(s, qty, 1))).rincian as { total: number }).total;
  const minta = await a.aksiSekali("minta_persetujuan", toko, kunciBaru(), { versi: 1, jenis_aksi: "nota_kertas", nota_id: null, alasan: "aplikasi mati",
    rincian: { total_tampil: total, nomor_kertas: nomor, tanggal_kertas: tanggal, kunci_perangkat: kunci, pelanggan_id: o.pelanggan ?? null } });
  expect(minta.ok, JSON.stringify([minta.kode, minta.rincian])).toBe(true);
  const pid = (minta.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
  const putus = await a.putuskanPersetujuan({ toko, kunci: kunciBaru(), permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, ...(o.pemilik ? { penyetuju_uid: "uid-pemilik-1", pin: "222222" } : { penyetuju_uid: "uid-senior-1", pin: "111111" }) });
  expect(putus.ok, JSON.stringify(putus)).toBe(true);
  const { versi: _v, ...nota } = muatanTunai(s, qty, total, o.pelanggan ? { pelanggan_id: o.pelanggan } : {});
  const muat = (persetujuan: string) => ({ versi: 1, nomor_kertas: nomor, tanggal_kertas: tanggal, persetujuan_id: persetujuan, nota });
  return { kunci, total, pid, kirim: (persetujuan = pid, kunciKirim = kunci) => a.aksiSekali("simpan_nota_kertas", toko, kunciKirim, muat(persetujuan)) };
}

/** The owner sets "Stok minus" of the CV; the cashier is signed in again after it. */
async function aturStok(a: AdapterPalsu, stokMinus: "blokir" | "peringatan") {
  await a.keluar();
  await a.masuk("pemilik@contoh.test", "sandi123");
  expect(await a.aksiSekali("simpan_toko", CV, kunciBaru(), { versi: 1, stok_minus: stokMinus })).toMatchObject({ ok: true });
  await a.keluar();
  await a.masuk("kasir@contoh.test", "sandi123");
}

describe("simpan_nota_kertas in the fake backend (the same checks and codes as the database)", () => {
  it("saves a paper nota: asal kertas, the paper's number and date, tanggal_dimasukkan today, cash in today's drawer, stock out", async () => {
    const a = await siap();
    const sebelum = Number((await satuanDari(a, CV, "LEM-0001")).stokDasar);
    const x = await kertasApi(a, CV, " PK-0457 ", "2026-12-03", { qty: "2" });
    const j = await x.kirim();
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    expect((j.data as { nota: M }).nota).toMatchObject({ asal: "kertas", nomor: "PK-0457", nomor_kertas: "PK-0457", tanggal: "2026-12-03", tanggal_dimasukkan: HARI_INI, total: 104_000 });
    expect((await a.sesiKasAktif(CV)).sesi).toMatchObject({ uangSeharusnya: 500_000 + 104_000, penjualanTunai: 104_000 });
    expect(Number((await satuanDari(a, CV, "LEM-0001")).stokDasar)).toBe(sebelum - 2);
    expect(await a.antrianCetak(CV)).toEqual([]);
    // the same key again is the same answer, not a second nota
    expect(await x.kirim()).toMatchObject({ ok: true, ulangan: true });
    expect((await a.notaByKunci(CV, x.kunci)).length).toBe(1);
  });

  it("refuses a number of the till's own pattern, a date after today or before the first selling day, and a number already in the store", async () => {
    const a = await siap();
    const ada = await kertasApi(a, CV, "PK-77", "2026-12-03");
    expect((await ada.kirim()).ok).toBe(true);
    expect(await (await kertasApi(a, CV, "INV-261207-001", "2026-12-03")).kirim())
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "nomor_kertas", sebab: "pola_mesin" } });
    expect(await (await kertasApi(a, CV, "inv-261207-12-k2", "2026-12-03")).kirim()).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { sebab: "pola_mesin" } });
    expect(await (await kertasApi(a, CV, "PK-80", "2026-12-08")).kirim())
      .toMatchObject({ kode: "TANGGAL_KERTAS_TIDAK_VALID", rincian: { tanggal_kertas: "2026-12-08", mulai_jual: "2026-12-01", hari_ini: HARI_INI } });
    expect((await (await kertasApi(a, CV, "PK-81", "2026-11-30")).kirim()).kode).toBe("TANGGAL_KERTAS_TIDAK_VALID");
    // without case or outer spaces, over every nota of the store
    expect(await (await kertasApi(a, CV, "  pk-77 ", "2026-12-04")).kirim()).toMatchObject({ ok: false, kode: "NOMOR_KERTAS_SUDAH_ADA", rincian: { nomor_kertas: "pk-77" } });
    // nothing was written by a refusal: stock and drawer are those of the one saved nota
    expect((await a.sesiKasAktif(CV)).sesi!.penjualanTunai).toBe(52_000);
  });

  it("the approval is required and bound to this entry's key, customer, number, date and total (decision 228)", async () => {
    const a = await siap();
    const baru = () => kertasApi(a, CV, "PK-10", "2026-12-03");
    expect(await (await baru()).kirim(crypto.randomUUID())).toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_DITEMUKAN" });
    expect(await (await baru()).kirim(undefined, kunciBaru())).toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "kunci_perangkat" } });
    // an approval for another number or date
    const s = await satuanDari(a, CV, "LEM-0001");
    const dasar = await kertasApi(a, CV, "PK-11", "2026-12-03");
    const { versi: _v, ...nota } = muatanTunai(s, "1", dasar.total);
    for (const [ubah, kolom] of [[{ nomor_kertas: "PK-12" }, "nomor_kertas"], [{ tanggal_kertas: "2026-12-04" }, "tanggal_kertas"]] as const) {
      expect(await a.aksiSekali("simpan_nota_kertas", CV, dasar.kunci, { versi: 1, nomor_kertas: "PK-11", tanggal_kertas: "2026-12-03", persetujuan_id: dasar.pid, nota, ...ubah }))
        .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom } });
    }
    // another customer
    const andi = (await a.daftarPelanggan(CV, "Andi", 5, 0))[0]!;
    const { versi: _w, ...notaAndi } = muatanTunai(s, "1", 50_000, { pelanggan_id: andi.pelangganId });
    expect(await a.aksiSekali("simpan_nota_kertas", CV, dasar.kunci, { versi: 1, nomor_kertas: "PK-11", tanggal_kertas: "2026-12-03", persetujuan_id: dasar.pid, nota: notaAndi }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "pelanggan_id" } });
    // a refusal used nothing: the approval still saves its own entry
    expect((await a.aksiSekali("simpan_nota_kertas", CV, dasar.kunci, { versi: 1, nomor_kertas: "PK-11", tanggal_kertas: "2026-12-03", persetujuan_id: dasar.pid, nota })).ok).toBe(true);
    // the approval is used: its number is now in the store
    expect(await a.aksiSekali("simpan_nota_kertas", CV, kunciBaru(), { versi: 1, nomor_kertas: "PK-11", tanggal_kertas: "2026-12-03", persetujuan_id: dasar.pid, nota }))
      .toMatchObject({ ok: false, kode: "NOMOR_KERTAS_SUDAH_ADA" });
  });

  it("the two stores stay apart: a number used in store A is free in store B", async () => {
    const a = await siap({ sekarang: FEB, toko: [CV, TOKO2] });
    expect((await (await kertasApi(a, CV, "PK-77", "2027-02-01")).kirim()).ok).toBe(true);
    const b = await kertasApi(a, TOKO2, " PK-77 ", "2027-02-01", { kode: "CAT-0005" });
    expect(await b.kirim()).toMatchObject({ ok: true });
    expect((await a.notaByNomor(CV, "PK-77"))!.toko_id).toBe(CV);
    expect((await a.notaByNomor(TOKO2, "PK-77"))!.toko_id).toBe(TOKO2);
    expect(await (await kertasApi(a, TOKO2, "pk-77", "2027-02-01", { kode: "CAT-0005" })).kirim()).toMatchObject({ kode: "NOMOR_KERTAS_SUDAH_ADA" });
    // an approval of one store is not found in the other
    const dariCv = await kertasApi(a, CV, "PK-90", "2027-02-01");
    const s = await satuanDari(a, TOKO2, "CAT-0005");
    const { versi: _v, ...nota } = muatanTunai(s, "1", 95_000);
    expect(await a.aksiSekali("simpan_nota_kertas", TOKO2, dariCv.kunci, { versi: 1, nomor_kertas: "PK-90", tanggal_kertas: "2027-02-01", persetujuan_id: dariCv.pid, nota }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_DITEMUKAN" });
  });

  it("[rev 3.56] under Stok minus 'blokir' a paper nota short of stock is saved with STOK_MINUS on the owner's approval; a till sale is still refused", async () => {
    const a = await siap();
    await aturStok(a, "blokir");
    const x = await kertasApi(a, CV, "PK-31", "2026-12-04", { kode: "SKR-0430", qty: "2", pemilik: true });   // the book holds 0
    const j = await x.kirim();
    expect(j, JSON.stringify([j.kode, j.rincian])).toMatchObject({ ok: true, peringatan: [{ kode: "STOK_MINUS" }] });
    const s = await satuanDari(a, CV, "SKR-0430");
    expect(Number(s.stokDasar)).toBe(-2);
    expect(await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", 15_000))).toMatchObject({ ok: false, kode: "STOK_TIDAK_CUKUP" });
    // the book is below zero already: all of the next one is short
    expect(await (await kertasApi(a, CV, "PK-32", "2026-12-04", { kode: "SKR-0430", qty: "1" })).kirim())
      .toMatchObject({ kode: "PERSETUJUAN_SENDIRI_DILARANG", rincian: { baris: [{ kurang: "1.000" }] } });
  });

  it("[rev 3.56] under 'blokir' a senior's approval does not enter a paper nota that is short: PERSETUJUAN_SENDIRI_DILARANG {sebab: 'stok_kurang', baris}, nothing written", async () => {
    const a = await siap();
    const lem = async () => Number((await satuanDari(a, CV, "LEM-0001")).stokDasar);
    const ada = await lem();
    await aturStok(a, "blokir");
    const x = await kertasApi(a, CV, "PK-41", "2026-12-04", { qty: String(ada + 17) });
    const s = await satuanDari(a, CV, "LEM-0001");
    const j = await x.kirim();
    expect(j).toMatchObject({ ok: false, kode: "PERSETUJUAN_SENDIRI_DILARANG" });
    expect(j.rincian).toEqual({ persetujuan_id: x.pid, jenis_aksi: "nota_kertas", diputuskan_oleh: "uid-senior-1", sebab: "stok_kurang",
      baris: [{ barang_id: s.barangId, kode: "LEM-0001", kurang: "17.000" }] });
    expect([await lem(), await a.notaByNomor(CV, "PK-41")]).toEqual([ada, null]);
    // exactly the stock is not short, and a store on Peringatan keeps its rule
    expect((await (await kertasApi(a, CV, "PK-42", "2026-12-04", { qty: String(ada) })).kirim()).ok).toBe(true);
    await aturStok(a, "peringatan");
    expect(await (await kertasApi(a, CV, "PK-43", "2026-12-04", { qty: "4" })).kirim()).toMatchObject({ ok: true, peringatan: [{ kode: "STOK_MINUS" }] });
  });
});

// ---------------------------------------------------------------- the payload builder

describe("the payload", () => {
  it("is checked by the kontrak schema: paper fields, the approval and the nota part without versi, never asking to print", () => {
    const k = keranjangKosong(kunciBaru());
    k.baris = [{ barangId: kunciBaru(), satuanJualId: kunciBaru(), tokoId: CV, qty: "2", hargaManual: null }];
    const h = { subtotal: 104_000, total: 104_000, harga: [{ harga: 52_000, standar: false }], galat: null };
    const m = muatanNotaKertas(k, h, "PC kasir", { nomor: "  PK-1 ", tanggal: "2026-12-03" }, kunciBaru());
    expect(m).toMatchObject({ versi: 1, nomor_kertas: "PK-1", tanggal_kertas: "2026-12-03" });
    expect(m.nota).not.toHaveProperty("versi");
    expect(m.nota).toMatchObject({ minta_cetak: false, total_tampil: 104_000 });
    const skema = skemaMuatan("simpan_nota_kertas")!;
    expect(skema.safeParse(m).success).toBe(true);
    expect(skema.safeParse({ ...m, persetujuan_id: "bukan-uuid" }).success).toBe(false);
    expect(skema.safeParse({ ...m, nomor_kertas: "   " }).success).toBe(false);
    expect(skema.safeParse({ ...m, tanggal_kertas: "3 Desember" }).success).toBe(false);
  });

  it("the approval's text changes with the key, customer, number, date, total, method and lines, not with the cash handed over", () => {
    const k = keranjangKosong(kunciBaru());
    k.baris = [{ barangId: "b1", satuanJualId: "s1", tokoId: CV, qty: "1", hargaManual: null }];
    const h = hitungKeranjang(k, () => ({ hargaStandar: 1000, hargaTukang: null, hargaLangganan: null }) as never);
    const dasar = sidikNotaKertas(k, h, { nomor: "A", tanggal: "2026-12-01" });
    expect(sidikNotaKertas({ ...k, uangDiterima: 999_999, catatan: "x" }, h, { nomor: " A ", tanggal: "2026-12-01" })).toBe(dasar);
    expect(sidikNotaKertas({ ...k, kunci: kunciBaru() }, h, { nomor: "A", tanggal: "2026-12-01" })).not.toBe(dasar);
    expect(sidikNotaKertas(k, h, { nomor: "B", tanggal: "2026-12-01" })).not.toBe(dasar);
    expect(sidikNotaKertas(k, h, { nomor: "A", tanggal: "2026-12-02" })).not.toBe(dasar);
    expect(sidikNotaKertas(k, { ...h, total: 2000 }, { nomor: "A", tanggal: "2026-12-01" })).not.toBe(dasar);
    expect(sidikNotaKertas({ ...k, metode: "tempo" }, h, { nomor: "A", tanggal: "2026-12-01" })).not.toBe(dasar);
    expect(sidikNotaKertas({ ...k, baris: [{ ...k.baris[0]!, qty: "2" }] }, h, { nomor: "A", tanggal: "2026-12-01" })).not.toBe(dasar);
  });
});

// ---------------------------------------------------------------- the till

async function tambah(u: U, teks: string, nama: RegExp) {
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  await u.clear(cari);
  await u.type(cari, teks);
  await screen.findByRole("option", { name: nama });
  await u.keyboard("{Enter}");
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang").length).toBeGreaterThan(0));
}
const lem = (u: U) => tambah(u, "LEM-0001", /Lem Kuning/);
async function ubahQty(u: U, qty: string) {
  const q = screen.getByLabelText("Qty baris 1");
  await u.clear(q);
  await u.type(q, `${qty}{Enter}`);
}
const tombolKertas = () => screen.getByRole("button", { name: "Nota kertas" });
const nomorKertas = () => screen.getByLabelText("Nomor nota kertas") as HTMLInputElement;
const tanggalKertas = () => screen.getByLabelText("Tanggal nota kertas") as HTMLInputElement;
async function nyalakan(u: U) {
  await u.click(tombolKertas());
  await screen.findByRole("region", { name: "Mode nota kertas" });
}
async function isiKertas(u: U, nomor: string, tanggal: string) {
  await u.clear(nomorKertas());
  await u.type(nomorKertas(), nomor);
  fireEvent.change(tanggalKertas(), { target: { value: tanggal } });
}
const simpanKertas = (u: U) => u.click(screen.getByRole("button", { name: /Proses nota kertas/ }));
/** The approval dialog: the reason, the request, an approver's PIN at the till. */
async function setujui(u: U, uid = "uid-senior-1", pin = "111111", tahan = false, jenis = /Nota kertas/) {
  const d = await screen.findByRole("dialog", { name: "Persetujuan" });
  expect(within(d).getByText(new RegExp(`Perlu persetujuan: ${jenis.source}`))).toBeTruthy();
  await u.type(within(d).getByLabelText("Alasan"), "aplikasi mati");
  await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
  const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
  await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
  await u.selectOptions(pilih, uid);
  await u.type(within(d).getByLabelText("PIN penyetuju"), pin);
  const klik = () => u.click(within(d).getByRole("button", { name: "Setujui" }));
  if (tahan) return klik;     // the approver has not pressed yet
  await klik();
}
async function pilihPelanggan(u: U, cari: string, nama: RegExp) {
  await u.click(screen.getByRole("button", { name: "Ganti" }));
  await u.type(screen.getByLabelText("Cari pelanggan"), cari);
  await u.click(await screen.findByRole("button", { name: nama }));
  await waitFor(() => expect(screen.getByTestId("pelanggan").textContent).toMatch(nama));
}
const total = () => Number(screen.getByTestId("total").textContent!.replace(/\D/g, ""));
const sudahTersimpan = (nomor: string) => screen.findByText(`Nota kertas ${nomor} tersimpan`);
/** What the fake answered to a logged minta_persetujuan: the approval's id. */
const idPersetujuan = async (a: AdapterPalsu, l: { kunci: string }) => ((await jawab(a, CV, l))[0]!.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;

describe("the paper mode of the till", () => {
  it("[rev 3.56] Blokir and short of stock: a senior's approval is refused with the reason and what is short; Proses asks again and the owner's approval saves", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await aturStok(a, "blokir");
    pasang(a);
    await tambah(u, "SKR-0430", /Sekrup/);
    await ubahQty(u, "2");
    await nyalakan(u);
    await isiKertas(u, "PK-51", "2026-12-03");
    await simpanKertas(u);
    await setujui(u);
    const alarm = await screen.findByRole("alert");
    expect(within(alarm).getByText("Stok tidak cukup untuk nota kertas ini (SKR-0430 kurang 2) dan toko ini memakai Blokir. "
      + "Nota kertas seperti ini hanya boleh disetujui Pemilik. Tekan Proses untuk minta persetujuan Pemilik.")).toBeTruthy();
    expect(alarm.textContent).not.toContain(PESAN_KODE.PERSETUJUAN_SENDIRI_DILARANG);
    expect(alarm.textContent).not.toContain("Persetujuan nota kertas tidak berlaku lagi");
    expect(screen.queryByTestId("kertas-disetujui")).toBeNull();
    await simpanKertas(u);
    await setujui(u, "uid-pemilik-1", "222222");
    await sudahTersimpan("PK-51");
    expect(log(a, "minta_persetujuan")).toHaveLength(2);
    expect(kunciUnik(a, "simpan_nota_kertas")).toBe(1);
  });

  it("[rev 3.56] that message: quantities as the till shows them, at most 3 items by code; another PERSETUJUAN_SENDIRI_DILARANG has none", () => {
    const j = (n: number, o: M = {}) => ({ kode: "PERSETUJUAN_SENDIRI_DILARANG", rincian: { sebab: "stok_kurang", ...o,
      baris: Array.from({ length: n }, (_, i) => ({ barang_id: `b${i}`, kode: `UJI-${i + 1}`, kurang: ["2.500", "17.000", "1.000", "4.000", "5.000"][i]! })) } });
    const isi = (s: string) => `Stok tidak cukup untuk nota kertas ini (${s}) dan toko ini memakai Blokir. Nota kertas seperti ini hanya boleh disetujui Pemilik. Tekan Proses untuk minta persetujuan Pemilik.`;
    expect(pesanKertasKurang(j(2))).toBe(isi("UJI-1 kurang 2,5, UJI-2 kurang 17"));
    expect(pesanKertasKurang(j(3))).toBe(isi("UJI-1 kurang 2,5, UJI-2 kurang 17, UJI-3 kurang 1"));
    expect(pesanKertasKurang(j(5))).toBe(isi("UJI-1 kurang 2,5, UJI-2 kurang 17, UJI-3 kurang 1 dan 2 barang lain"));
    expect(pesanKertasKurang(j(1, { sebab: undefined }))).toBeNull();
    expect(pesanKertasKurang({ ...j(1), kode: "STOK_TIDAK_CUKUP" })).toBeNull();
    expect(pesanKertasKurang(null)).toBeNull();
  });

  it("cash: the approval is asked with the entry's key, number, date and total; one simpan_nota_kertas on that key; nothing printed; the mode ends; the next sale is ordinary", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const stok = Number((await satuanDari(a, CV, "LEM-0001")).stokDasar);
    pasang(a);
    // off by default: no strip, no fields
    await screen.findByRole("textbox", { name: "Cari barang" });
    expect(screen.queryByRole("region", { name: "Mode nota kertas" })).toBeNull();
    expect(tombolKertas().getAttribute("aria-pressed")).toBe("false");
    await lem(u);
    await ubahQty(u, "2");
    await waitFor(() => expect(total()).toBe(104_000));
    await nyalakan(u);
    expect(tombolKertas().getAttribute("aria-pressed")).toBe("true");
    const strip = screen.getByRole("region", { name: "Mode nota kertas" });
    expect(strip.textContent).toContain("Mode nota kertas: memasukkan penjualan yang ditulis di nota kertas");
    expect(strip.className).toContain("bg-yellow");
    expect(nomorKertas().value).toBe("");
    expect(tanggalKertas().value).toBe("");
    expect(tanggalKertas().max).toBe(HARI_INI);
    expect(nomorKertas().maxLength).toBe(40);
    await isiKertas(u, " PK-0457 ", "2026-12-03");
    await simpanKertas(u);
    const dialog = await screen.findByRole("dialog", { name: "Persetujuan" });
    expect(dialog.textContent).toContain("Nota kertas PK-0457, tanggal 03-12-2026: total Rp 104.000");
    await setujui(u);
    await sudahTersimpan("PK-0457");

    const minta = log(a, "minta_persetujuan");
    expect(minta).toHaveLength(1);
    const kertasKirim = log(a, "simpan_nota_kertas");
    expect(kertasKirim).toHaveLength(1);
    expect(minta[0]!.muatan).toMatchObject({ jenis_aksi: "nota_kertas", nota_id: null,
      rincian: { total_tampil: 104_000, nomor_kertas: "PK-0457", tanggal_kertas: "2026-12-03", kunci_perangkat: kertasKirim[0]!.kunci, pelanggan_id: null } });
    expect(kertasKirim[0]!.muatan).toMatchObject({ versi: 1, nomor_kertas: "PK-0457", tanggal_kertas: "2026-12-03", persetujuan_id: await idPersetujuan(a, minta[0]!),
      nota: { total_tampil: 104_000, minta_cetak: false, jenis_nota: "eceran", pembayaran: [{ metode: "tunai", jumlah: 104_000 }] } });
    expect((kertasKirim[0]!.muatan.nota as M).versi).toBeUndefined();
    const [n, ...lain] = await a.notaByKunci(CV, kertasKirim[0]!.kunci);
    expect(lain).toEqual([]);
    expect(n).toMatchObject({ asal: "kertas", nomor: "PK-0457", nomor_kertas: "PK-0457", tanggal: "2026-12-03", tanggal_dimasukkan: HARI_INI, total: 104_000 });
    expect((await a.sesiKasAktif(CV)).sesi).toMatchObject({ uangSeharusnya: 604_000, penjualanTunai: 104_000 });
    expect(Number((await satuanDari(a, CV, "LEM-0001")).stokDasar)).toBe(stok - 2);
    // not printed: still on the till, the print list is empty, the nota sheet is not shown
    expect(await a.antrianCetak(CV)).toEqual([]);
    expect(screen.queryByTestId("kertas-nota")).toBeNull();
    // the mode is off and its fields are cleared; the cart is empty
    expect(screen.queryByRole("region", { name: "Mode nota kertas" })).toBeNull();
    expect(tombolKertas().getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByText("Keranjang kosong")).toBeTruthy();

    // the next ordinary sale can never be saved as a paper nota: it is a simpan_nota, printed as always
    await lem(u);
    await u.click(screen.getByRole("button", { name: "Proses (F9)" }));
    await screen.findByTestId("kertas-nota");
    expect(log(a, "simpan_nota")).toHaveLength(1);
    const jual = log(a, "simpan_nota").at(-1)!;
    expect((await a.notaByKunci(CV, jual.kunci))[0]).toMatchObject({ asal: "kasir", nomor: expect.stringMatching(/^INV-261207-/) });
    expect(log(a, "simpan_nota_kertas")).toHaveLength(1);
    expect(log(a, "minta_persetujuan")).toHaveLength(1);
  });

  it("tempo: a customer's paper nota keeps the due date of the paper date", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await lem(u);
    await pilihPelanggan(u, "Andi", /Pak Andi Tukang/);
    await u.click(screen.getByRole("button", { name: "Tempo" }));
    await nyalakan(u);
    await isiKertas(u, "T-0001", "2026-12-05");
    await simpanKertas(u);
    await setujui(u);
    await sudahTersimpan("T-0001");
    const kirim = log(a, "simpan_nota_kertas")[0]!;
    expect(log(a, "minta_persetujuan")[0]!.muatan.rincian).toMatchObject({ total_tampil: 50_000, pelanggan_id: expect.stringMatching(/./), kunci_perangkat: kirim.kunci });
    expect(kirim.muatan.nota).toMatchObject({ pembayaran: [{ metode: "tempo", jumlah: 50_000 }], persetujuan_tempo_id: null });
    const n = (await a.notaByKunci(CV, kirim.kunci))[0]!;
    expect(n).toMatchObject({ asal: "kertas", nomor: "T-0001", tanggal: "2026-12-05", jatuh_tempo: "2027-01-04", total: 50_000 });   // 5 Dec + 30 days
    expect((await a.sesiKasAktif(CV)).sesi!.penjualanTunai).toBe(0);
    expect((await a.tagihanPelanggan(CV, n.pelanggan_id))[0]).toMatchObject({ nomor: "T-0001", sisa: 50_000 });
  });

  it("a missing number or date, or a date after today, is stopped on the device by the field: no approval, nothing sent", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await lem(u);
    await nyalakan(u);
    await simpanKertas(u);
    expect(screen.getByTestId("galat-nomor-kertas").textContent).toBe("Isi nomor nota kertas");
    expect(screen.getByTestId("galat-tanggal-kertas").textContent).toBe("Isi tanggal nota kertas");
    await u.type(nomorKertas(), "   ");       // spaces are not a number
    await simpanKertas(u);
    expect(screen.getByTestId("galat-nomor-kertas").textContent).toBe("Isi nomor nota kertas");
    await u.type(nomorKertas(), "PK-5");
    expect(screen.queryByTestId("galat-nomor-kertas")).toBeNull();       // typing clears the message
    await simpanKertas(u);
    expect(screen.queryByTestId("galat-nomor-kertas")).toBeNull();
    expect(screen.getByTestId("galat-tanggal-kertas").textContent).toBe("Isi tanggal nota kertas");
    fireEvent.change(tanggalKertas(), { target: { value: "2026-12-08" } });
    await simpanKertas(u);
    expect(screen.getByTestId("galat-tanggal-kertas").textContent).toBe("Tanggal nota kertas tidak boleh setelah hari ini");
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    expect(log(a, "minta_persetujuan")).toHaveLength(0);
    expect(log(a, "simpan_nota_kertas")).toHaveLength(0);
    // today itself is allowed
    fireEvent.change(tanggalKertas(), { target: { value: HARI_INI } });
    await simpanKertas(u);
    await screen.findByRole("dialog", { name: "Persetujuan" });
  });

  it("a number already in the store (other case, outer spaces): the refusal's text, the key kept, a new number asks a new approval and saves on the same key", async () => {
    const u = userEvent.setup();
    const a = await siap();
    expect((await (await kertasApi(a, CV, "PK-0457", "2026-12-02")).kirim()).ok).toBe(true);
    const dari = a.log.length;
    pasang(a);
    await lem(u);
    await nyalakan(u);
    await isiKertas(u, "  pk-0457 ", "2026-12-03");
    await simpanKertas(u);
    await setujui(u);
    const alarm = await screen.findByRole("alert");
    expect(alarm.textContent).toContain(PESAN_KODE.NOMOR_KERTAS_SUDAH_ADA);
    expect(alarm.textContent).toContain("NOMOR_KERTAS_SUDAH_ADA");
    expect(alarm.textContent).toContain("Nomor pk-0457 sudah dipakai nota lain di toko ini");
    // the mode, the cart and its fields stay
    expect(screen.getByRole("region", { name: "Mode nota kertas" })).toBeTruthy();
    expect(nomorKertas().value).toBe("  pk-0457 ");
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);
    // another number: the approval was for the old one, so a new one is asked
    await isiKertas(u, "PK-0458", "2026-12-03");
    expect(screen.queryByRole("alert")).toBeNull();
    await simpanKertas(u);
    await setujui(u);
    await sudahTersimpan("PK-0458");
    expect(log(a, "minta_persetujuan", dari)).toHaveLength(2);
    expect(log(a, "minta_persetujuan", dari)[1]!.muatan.rincian).toMatchObject({ nomor_kertas: "PK-0458" });
    expect(log(a, "simpan_nota_kertas", dari)).toHaveLength(2);
    expect(kunciUnik(a, "simpan_nota_kertas", dari)).toBe(1);
  });

  it("a number that looks like the till's own: the number's field says what to do, the key is kept", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await lem(u);
    await nyalakan(u);
    await isiKertas(u, "inv-261207-001", "2026-12-03");
    await simpanKertas(u);
    await setujui(u);
    await waitFor(() => expect(screen.getByTestId("galat-nomor-kertas").textContent)
      .toBe("Nomor ini seperti nomor nota dari aplikasi. Pakai nomor yang tertulis di nota kertas."));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(log(a, "simpan_nota_kertas")).toHaveLength(1);
    await isiKertas(u, "PK-6", "2026-12-03");
    await simpanKertas(u);
    await setujui(u);
    await sudahTersimpan("PK-6");
    expect(kunciUnik(a, "simpan_nota_kertas")).toBe(1);
  });

  it.each([
    ["before the first selling day", "2026-11-30"],
    ["after the database's today (a device clock a day ahead)", "2026-12-08"],
  ])("a date the database refuses, %s: the refusal's text and the allowed range", async (_n, tanggal) => {
    const u = userEvent.setup();
    const a = await siap();
    // the device's clock is a day ahead of the database's, so the device lets 2026-12-08 through
    // ([rev 3.56] ahead from the start: a clock moved a day under an open page would bring up the screen lock; KunciLayar, k6K-1)
    vi.setSystemTime(new Date("2026-12-08T03:00:00Z"));
    pasang(a);
    await lem(u);
    await nyalakan(u);
    await isiKertas(u, "PK-8", tanggal);
    await simpanKertas(u);
    await setujui(u);
    const alarm = await screen.findByRole("alert");
    expect(alarm.textContent).toContain(PESAN_KODE.TANGGAL_KERTAS_TIDAK_VALID);
    expect(alarm.textContent).toContain("Tanggal yang boleh: 01-12-2026 sampai 07-12-2026");
    expect(screen.getByRole("region", { name: "Mode nota kertas" })).toBeTruthy();
    expect(await a.notaByKunci(CV, log(a, "simpan_nota_kertas")[0]!.kunci)).toEqual([]);
  });

  it("an approval that is closed or refused sends nothing; the entry and its key are kept and the next Simpan asks again", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await lem(u);
    await nyalakan(u);
    await isiKertas(u, "PK-9", "2026-12-03");
    await simpanKertas(u);
    let d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.click(within(d).getByRole("button", { name: "Batal" }));       // closed before asking
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    expect(log(a, "simpan_nota_kertas")).toHaveLength(0);
    await simpanKertas(u);
    d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.type(within(d).getByLabelText("Alasan"), "aplikasi mati");
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(pilih, "uid-senior-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "111111");
    await u.click(within(d).getByRole("button", { name: "Tolak" }));       // the approver says no
    await within(d).findByText("Permintaan ditolak");
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    expect(log(a, "simpan_nota_kertas")).toHaveLength(0);
    expect(screen.getByRole("region", { name: "Mode nota kertas" })).toBeTruthy();
    expect(nomorKertas().value).toBe("PK-9");
    expect(screen.queryByTestId("kertas-disetujui")).toBeNull();
    // asked again, approved, saved
    await simpanKertas(u);
    await setujui(u);
    await sudahTersimpan("PK-9");
    expect(log(a, "minta_persetujuan")).toHaveLength(2);
    expect(kunciUnik(a, "simpan_nota_kertas")).toBe(1);
  });

  it("a refusal about something else keeps the key and the approval: the same Simpan reuses it, no second request", async () => {
    const u = userEvent.setup();
    const a = await siap({ sesi: false });
    pasang(a);
    await lem(u);
    await nyalakan(u);
    await isiKertas(u, "PK-20", "2026-12-03");
    await simpanKertas(u);
    await setujui(u);
    expect((await screen.findByRole("alert")).textContent).toContain(PESAN_KODE.SESI_KAS_BELUM_DIBUKA);
    expect(screen.getByTestId("kertas-disetujui")).toBeTruthy();
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    await simpanKertas(u);                       // no dialog: the approval of this very entry is used
    await sudahTersimpan("PK-20");
    expect(log(a, "minta_persetujuan")).toHaveLength(1);
    const kirim = log(a, "simpan_nota_kertas");
    expect(kirim).toHaveLength(2);
    expect(kirim[0]!.kunci).toBe(kirim[1]!.kunci);
    expect(kirim[0]!.muatan.persetujuan_id).toBe(kirim[1]!.muatan.persetujuan_id);
  });

  it.each([
    ["the quantity (the total)", async (u: U) => { await ubahQty(u, "3"); }, { total_tampil: 156_000 }],
    ["the number", async (u: U) => { await u.clear(nomorKertas()); await u.type(nomorKertas(), "PK-31"); }, { nomor_kertas: "PK-31" }],
    ["the date", async () => { fireEvent.change(tanggalKertas(), { target: { value: "2026-12-04" } }); }, { tanggal_kertas: "2026-12-04" }],
    ["the customer", async (u: U) => { await pilihPelanggan(u, "Andi", /Pak Andi Tukang/); }, { total_tampil: 50_000 }],
  ])("after an approval was given, changing %s drops it: a new one is asked, the save still uses the one key", async (_n, ubah, harap) => {
    const u = userEvent.setup();
    const a = await siap({ sesi: false });
    pasang(a);
    await lem(u);
    await nyalakan(u);
    await isiKertas(u, "PK-30", "2026-12-03");
    await simpanKertas(u);
    await setujui(u);
    await screen.findByText(PESAN_KODE.SESI_KAS_BELUM_DIBUKA);               // refused after the approval: it stays given
    expect(screen.getByTestId("kertas-disetujui")).toBeTruthy();
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    await ubah(u);
    expect(screen.queryByTestId("kertas-disetujui")).toBeNull();
    await simpanKertas(u);
    await setujui(u);
    await sudahTersimpan(String((harap as M).nomor_kertas ?? "PK-30"));
    const minta = log(a, "minta_persetujuan");
    expect(minta).toHaveLength(2);
    expect(minta[1]!.muatan.rincian).toMatchObject(harap);
    const kirim = log(a, "simpan_nota_kertas");
    expect(kirim).toHaveLength(2);
    expect(kirim[1]!.kunci).toBe(kirim[0]!.kunci);
    expect(kirim[1]!.muatan.persetujuan_id).not.toBe(kirim[0]!.muatan.persetujuan_id);
    expect(kirim[1]!.muatan.persetujuan_id).toBe(await idPersetujuan(a, minta[1]!));
  });

  it("a price changed today on a paper dated today: HARGA_BERUBAH adopts the database's price, the new total asks a new approval, the same key saves", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await lem(u);
    await nyalakan(u);
    await isiKertas(u, "PK-40", HARI_INI);
    a.ubahHarga("LEM-0001", 60_000);                   // the device copy still says 52,000
    await simpanKertas(u);
    await setujui(u);
    await screen.findByText("Harga disesuaikan ke harga yang berlaku pada tanggal nota kertas. Periksa total, lalu simpan lagi.");
    expect(screen.queryByRole("alert")).toBeNull();
    await waitFor(() => expect(total()).toBe(60_000));
    await simpanKertas(u);                              // the total the approver saw is no longer the cart's: asked anew
    await setujui(u);
    await sudahTersimpan("PK-40");
    const minta = log(a, "minta_persetujuan");
    expect(minta.map((m) => (m.muatan.rincian as M).total_tampil)).toEqual([52_000, 60_000]);
    expect(kunciUnik(a, "simpan_nota_kertas")).toBe(1);
    expect((await a.notaByKunci(CV, log(a, "simpan_nota_kertas")[0]!.kunci))[0]).toMatchObject({ total: 60_000, asal: "kertas" });
  });

  it("a price that changed between the paper date and today: the paper date's price is adopted on the lines, total, cash and change follow, a new approval is asked at that total, and it saves", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const stok = Number((await satuanDari(a, CV, "LEM-0001")).stokDasar);
    a.ubahHarga("LEM-0001", 60_000, new Date("2026-12-05T05:00:00Z"));   // 52,000 until 5 Dec, then 60,000 (today's catalog price)
    pasang(a);
    await lem(u);
    await ubahQty(u, "2");
    await waitFor(() => expect(total()).toBe(120_000));
    await u.type(screen.getByLabelText("Uang diterima"), "150000");
    expect(screen.getByTestId("kembalian").textContent).toBe("Rp 30.000");
    await nyalakan(u);
    await isiKertas(u, "PK-70", "2026-12-03");
    await simpanKertas(u);
    await setujui(u);
    // refused at today's price: the database's prices are adopted, plainly shown; no alert, no manual-price approval
    await screen.findByText("Harga disesuaikan ke harga yang berlaku pada tanggal nota kertas. Periksa total, lalu simpan lagi.");
    expect(screen.queryByRole("alert")).toBeNull();
    await waitFor(() => expect(total()).toBe(104_000));
    expect(screen.getByTestId("harga-tanggal-kertas").textContent).toBe("harga tanggal 03-12-2026");
    expect(screen.getByTestId("kembalian").textContent).toBe("Rp 46.000");
    expect(screen.queryByTestId("kertas-disetujui")).toBeNull();   // the approval was asked at 120,000
    expect(screen.queryByTestId("harga-manual")).toBeNull();   // the paper date's prices are not a manual price
    await simpanKertas(u);
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    expect(d.textContent).toContain("total Rp 104.000");
    await setujui(u);
    await sudahTersimpan("PK-70");
    const minta = log(a, "minta_persetujuan");
    expect(minta.map((m) => (m.muatan.rincian as M).total_tampil)).toEqual([120_000, 104_000]);
    expect(minta.map((m) => m.muatan.jenis_aksi)).toEqual(["nota_kertas", "nota_kertas"]);
    const kirim = log(a, "simpan_nota_kertas");
    expect(kirim).toHaveLength(2);
    expect(kunciUnik(a, "simpan_nota_kertas")).toBe(1);
    expect(kirim.map((l) => (l.muatan.nota as M).total_tampil)).toEqual([120_000, 104_000]);
    expect((kirim[1]!.muatan.nota as { baris: M[]; pembayaran: M[] }).baris[0]!.harga_manual).toBeNull();
    expect((kirim[1]!.muatan.nota as { pembayaran: M[] }).pembayaran[0]).toMatchObject({ metode: "tunai", jumlah: 104_000, uang_diterima: 150_000 });
    expect(kirim[1]!.muatan.persetujuan_id).toBe(await idPersetujuan(a, minta[1]!));
    expect((await a.notaByKunci(CV, kirim[0]!.kunci))[0]).toMatchObject({ asal: "kertas", nomor: "PK-70", tanggal: "2026-12-03", total: 104_000 });
    expect((await a.sesiKasAktif(CV)).sesi).toMatchObject({ penjualanTunai: 104_000, uangSeharusnya: 604_000 });
    expect(Number((await satuanDari(a, CV, "LEM-0001")).stokDasar)).toBe(stok - 2);
    // the override ended with the nota: the next sale is priced from the catalog again
    await lem(u);
    expect(total()).toBe(60_000);
    expect(screen.queryByTestId("harga-tanggal-kertas")).toBeNull();
  });

  it.each([
    ["the paper date", async () => { fireEvent.change(tanggalKertas(), { target: { value: "2026-12-04" } }); }, 60_000],
    ["the customer", async (u: U) => { await pilihPelanggan(u, "Andi", /Pak Andi Tukang/); }, 50_000],
    ["the mode (Batal nota kertas)", async (u: U) => { await u.click(screen.getByRole("button", { name: "Batal nota kertas" })); }, 60_000],
  ])("the paper-date price is dropped when %s changes: the line is priced from the catalog again", async (_n, ubah, harap) => {
    const u = userEvent.setup();
    const a = await siap();
    a.ubahHarga("LEM-0001", 60_000, new Date("2026-12-05T05:00:00Z"));
    pasang(a);
    await lem(u);
    await nyalakan(u);
    await isiKertas(u, "PK-71", "2026-12-03");
    await simpanKertas(u);
    await setujui(u);
    await waitFor(() => expect(total()).toBe(52_000));
    expect(screen.getByTestId("harga-tanggal-kertas")).toBeTruthy();
    await ubah(u);
    await waitFor(() => expect(total()).toBe(harap));
    expect(screen.queryByTestId("harga-tanggal-kertas")).toBeNull();
  });

  it("the unknown outcome: 'Periksa nota ini' finds the nota by the key; the number, date and the mode are locked meanwhile; no second key, no second request", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const asli = a.aksiSekali.bind(a);
    let putus = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "simpan_nota_kertas" || !putus) return asli(ak, toko, kunci, muatan);
      await asli(ak, toko, kunci, muatan);         // the database applied it; the answer is lost
      throw new GalatTransport("Failed to fetch");
    });
    pasang(a);
    await lem(u);
    await nyalakan(u);
    await isiKertas(u, "PK-50", "2026-12-03");
    await simpanKertas(u);
    await setujui(u);
    await screen.findByText(/Hasil simpan belum diketahui/);
    expect(dis(nomorKertas())).toBe(true);
    expect(dis(tanggalKertas())).toBe(true);
    expect(dis(tombolKertas())).toBe(true);
    expect(dis(screen.getByRole("button", { name: "Batal nota kertas" }))).toBe(true);
    expect(dis(screen.getByRole("button", { name: "Kosongkan" }))).toBe(true);
    putus = false;
    await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
    await sudahTersimpan("PK-50");
    expect(screen.queryByRole("region", { name: "Mode nota kertas" })).toBeNull();
    expect(screen.queryByTestId("kertas-nota")).toBeNull();
    expect(kunciUnik(a, "simpan_nota_kertas")).toBe(1);
    expect(log(a, "minta_persetujuan")).toHaveLength(1);
    expect((await a.riwayat(CV, "2026-12-01", HARI_INI, 50, 0)).filter((r) => r.asal === "kertas")).toHaveLength(1);
  });

  it("the unknown outcome with nothing stored: Periksa says so, the fields unlock but the mode stays (the send may still land), Simpan again sends the same key on the same approval", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const asli = a.aksiSekali.bind(a);
    let putus = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "simpan_nota_kertas" && putus) throw new GalatTransport("Failed to fetch");
      return asli(ak, toko, kunci, muatan);
    });
    pasang(a);
    await lem(u);
    await nyalakan(u);
    await isiKertas(u, "PK-51", "2026-12-03");
    await simpanKertas(u);
    await setujui(u);
    await screen.findByText(/Hasil simpan belum diketahui/);
    expect(dis(nomorKertas())).toBe(true);
    putus = false;
    await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
    await screen.findByText("Nota belum tersimpan. Tekan Proses lagi (kunci yang sama).");
    expect(dis(nomorKertas())).toBe(true);     // the entry is still in doubt
    // [rev 3.13 review] the key may still land late: the mode cannot be turned off, nor the cart emptied, until it is settled
    expect(dis(tombolKertas())).toBe(true);
    expect(dis(screen.getByRole("button", { name: "Batal nota kertas" }))).toBe(true);
    expect(dis(screen.getByRole("button", { name: "Kosongkan" }))).toBe(true);
    await simpanKertas(u);
    await sudahTersimpan("PK-51");
    expect(log(a, "minta_persetujuan")).toHaveLength(1);
    expect(kunciUnik(a, "simpan_nota_kertas")).toBe(1);
    expect(new Set(log(a, "simpan_nota_kertas").map((l) => l.muatan.persetujuan_id)).size).toBe(1);
    expect((await a.riwayat(CV, "2026-12-01", HARI_INI, 50, 0)).filter((r) => r.asal === "kertas")).toHaveLength(1);
  });

  it("the paper-date prices are per sales unit: a quantity change, a second item, the same item again and a manual price keep them", async () => {
    const u = userEvent.setup();
    const a = await siap();
    a.ubahHarga("LEM-0001", 60_000, new Date("2026-12-05T05:00:00Z"));   // 52,000 until 5 Dec, then 60,000
    pasang(a);
    await lem(u);
    await nyalakan(u);
    await isiKertas(u, "PK-72", "2026-12-03");
    await simpanKertas(u);
    await setujui(u);
    await screen.findByText(/Harga disesuaikan/);
    await waitFor(() => expect(total()).toBe(52_000));
    // a quantity change keeps the paper-date price of the unit (it was asked as 60,000 a unit today)
    await ubahQty(u, "3");
    await waitFor(() => expect(total()).toBe(156_000));
    expect(screen.getByTestId("harga-tanggal-kertas")).toBeTruthy();
    // another item has no entry: the catalog's price, no note on it
    await tambah(u, "HPL-0001", /HPL Putih/);
    await waitFor(() => expect(total()).toBe(156_000 + 185_000));
    expect(screen.getAllByTestId("harga-tanggal-kertas")).toHaveLength(1);
    // the same item again joins its line
    await lem(u);
    await waitFor(() => expect(total()).toBe(208_000 + 185_000));       // 4 x 52,000 + 185,000
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(2);
    // a manual price on a line is its own; a new line of the unit (the manual line does not take it) is at the paper date's price
    await hargaManual(u, within(screen.getAllByTestId("baris-keranjang")[0]!).getByTitle("Harga manual"), "45000");
    await waitFor(() => expect(total()).toBe(4 * 45_000 + 185_000));
    await lem(u);
    await waitFor(() => expect(total()).toBe(4 * 45_000 + 185_000 + 52_000));
    expect(screen.getAllByTestId("harga-tanggal-kertas")).toHaveLength(1);   // the new line only
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(3);
  });

  it("the paper-date price survives a quantity change all the way to the save: the approval is asked at the total the cart shows, saved with no second refusal", async () => {
    const u = userEvent.setup();
    const a = await siap();
    a.ubahHarga("LEM-0001", 60_000, new Date("2026-12-05T05:00:00Z"));
    pasang(a);
    await lem(u);
    await nyalakan(u);
    await isiKertas(u, "PK-73", "2026-12-03");
    await simpanKertas(u);
    await setujui(u);
    await screen.findByText(/Harga disesuaikan/);
    await ubahQty(u, "3");
    await tambah(u, "HPL-0001", /HPL Putih/);
    await waitFor(() => expect(total()).toBe(341_000));
    await simpanKertas(u);
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    expect(d.textContent).toContain("total Rp 341.000");
    await setujui(u);
    await sudahTersimpan("PK-73");
    expect(log(a, "minta_persetujuan").map((m) => (m.muatan.rincian as M).total_tampil)).toEqual([60_000, 341_000]);
    expect(log(a, "simpan_nota_kertas").map((l) => (l.muatan.nota as M).total_tampil)).toEqual([60_000, 341_000]);
    expect((await a.notaByKunci(CV, log(a, "simpan_nota_kertas")[0]!.kunci))[0]).toMatchObject({ total: 341_000, asal: "kertas" });
  });

  it("prices adopted at a higher total than a cart approval was given for: that approval is asked again once, then the paper one; no endless loop", async () => {
    const u = userEvent.setup();
    const a = await siap();
    a.ubahHarga("LEM-0001", 40_000, new Date("2026-12-05T05:00:00Z"));   // 52,000 until 5 Dec, 40,000 today
    pasang(a);
    await lem(u);
    await waitFor(() => expect(total()).toBe(40_000));
    await u.type(screen.getByLabelText("Diskon nota"), "6000");                       // 15% of 40,000: needs the approval
    await waitFor(() => expect(total()).toBe(34_000));
    await u.click(await screen.findByRole("button", { name: "Diskon: perlu persetujuan" }));
    await setujui(u, "uid-senior-1", "111111", false, /Diskon nota/);
    await screen.findByText("Diskon disetujui");
    await nyalakan(u);
    await isiKertas(u, "PK-90", "2026-12-03");
    await simpanKertas(u);
    await setujui(u);                                                               // paper approval #1 at 34,000
    // the database prices the paper date at 52,000: 52,000 - 6,000 = 46,000 > 34,000. The discount approval is for less.
    await screen.findByText(/Persetujuan yang diberikan untuk total yang lebih rendah perlu diminta lagi/);
    await waitFor(() => expect(total()).toBe(46_000));
    expect(screen.queryByText("Diskon disetujui")).toBeNull();
    expect(dis(screen.getByRole("button", { name: /Proses nota kertas/ }))).toBe(true);        // the discount first
    await u.click(screen.getByRole("button", { name: "Diskon: perlu persetujuan" }));          // 6,000 of 52,000 is still above the limit
    await setujui(u, "uid-senior-1", "111111", false, /Diskon nota/);                           // discount approval #2 at 46,000
    await screen.findByText("Diskon disetujui");
    await simpanKertas(u);
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    expect(d.textContent).toContain("total Rp 46.000");
    await setujui(u);                                                               // paper approval #2 at 46,000
    await sudahTersimpan("PK-90");
    expect(log(a, "minta_persetujuan").map((m) => [m.muatan.jenis_aksi, (m.muatan.rincian as M).total_tampil])).toEqual([
      ["diskon", 34_000], ["nota_kertas", 34_000], ["diskon", 46_000], ["nota_kertas", 46_000]]);
    const kirim = log(a, "simpan_nota_kertas");
    expect(kirim.map((l) => (l.muatan.nota as M).total_tampil)).toEqual([34_000, 46_000]);
    expect(kunciUnik(a, "simpan_nota_kertas")).toBe(1);
    expect((await a.notaByKunci(CV, kirim[0]!.kunci))[0]).toMatchObject({ asal: "kertas", total: 46_000, diskon: 6_000 });
  });

  it("a refusal about a cart approval names that approval, drops it (not the paper one) and the paper approval is reused", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await lem(u);
    await u.type(screen.getByLabelText("Diskon nota"), "12000");                      // 23% of 52,000: needs the approval (still 11.5% at two units)
    await u.click(await screen.findByRole("button", { name: "Diskon: perlu persetujuan" }));
    await setujui(u, "uid-senior-1", "111111", false, /Diskon nota/);                   // approved at 40,000
    await screen.findByText("Diskon disetujui");
    await nyalakan(u);
    await isiKertas(u, "PK-91", HARI_INI);
    await ubahQty(u, "2");                          // 92,000: more than the discount's approval saw (40,000); the screen does not notice
    await waitFor(() => expect(total()).toBe(92_000));
    await simpanKertas(u);
    await setujui(u);                               // paper approval at 92,000
    const alarm = await screen.findByRole("alert");
    expect(alarm.textContent).toContain("PERSETUJUAN_TIDAK_COCOK");
    expect(alarm.textContent).toContain("Persetujuan diskon tidak berlaku lagi untuk total ini");
    expect(alarm.textContent).not.toContain("nota kertas tidak berlaku");
    expect(screen.getByTestId("kertas-disetujui")).toBeTruthy();                       // the paper approval still holds
    await u.click(screen.getByRole("button", { name: "Diskon: perlu persetujuan" }));
    await setujui(u, "uid-senior-1", "111111", false, /Diskon nota/);
    await simpanKertas(u);                          // no second paper dialog
    await sudahTersimpan("PK-91");
    expect(log(a, "minta_persetujuan").map((m) => m.muatan.jenis_aksi)).toEqual(["diskon", "nota_kertas", "diskon"]);
    expect(kunciUnik(a, "simpan_nota_kertas")).toBe(1);
  });

  it("a definite refusal of the resend settles the unknown outcome: the mode can be turned off again", async () => {
    const u = userEvent.setup();
    const a = await siap({ sesi: false });
    const asli = a.aksiSekali.bind(a);
    let putus = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "simpan_nota_kertas" && putus) throw new GalatTransport("Failed to fetch");
      return asli(ak, toko, kunci, muatan);
    });
    pasang(a);
    await lem(u);
    await nyalakan(u);
    await isiKertas(u, "PK-52", "2026-12-03");
    await simpanKertas(u);
    await setujui(u);
    await screen.findByText(/Hasil simpan belum diketahui/);
    putus = false;
    await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
    await screen.findByText("Nota belum tersimpan. Tekan Proses lagi (kunci yang sama).");
    expect(dis(screen.getByRole("button", { name: "Batal nota kertas" }))).toBe(true);
    // the entry is in doubt: no line removed, no quantity changed, nothing added, no other customer, no number or date edit
    const dikunci = () => [screen.getByRole("button", { name: "Hapus baris 1" }), screen.getByLabelText("Qty baris 1"), screen.getByLabelText("Satuan baris 1"),
      screen.getByRole("textbox", { name: "Cari barang" }), screen.getByRole("button", { name: "Ganti" }), screen.getByLabelText("Diskon nota"),
      screen.getByRole("button", { name: "Transfer" }), nomorKertas(), tanggalKertas()];
    expect(dikunci().map(dis)).toEqual(dikunci().map(() => true));
    expect(screen.getByText(/Isi nota dikunci/)).toBeTruthy();
    expect(dis(screen.getByRole("button", { name: /Proses nota kertas/ }))).toBe(false);   // Simpan lagi stays possible
    await simpanKertas(u);                         // the drawer is not open: a definite refusal
    expect((await screen.findByRole("alert")).textContent).toContain(PESAN_KODE.SESI_KAS_BELUM_DIBUKA);
    // a definite answer reopens everything
    expect(dikunci().map(dis)).toEqual(dikunci().map(() => false));
    expect(screen.queryByText(/Isi nota dikunci/)).toBeNull();
    await u.click(screen.getByRole("button", { name: "Hapus baris 1" }));
    expect(screen.getByText("Keranjang kosong")).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Batal nota kertas" }));
    expect(screen.queryByRole("region", { name: "Mode nota kertas" })).toBeNull();
  });

  it("a paper send that lands after Periksa found nothing cannot be turned into an ordinary sale: the mode is locked, and the late nota is a paper nota, not printed", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const asli = a.aksiSekali.bind(a);
    let tertunda: (() => Promise<unknown>) | null = null;
    let putus = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "simpan_nota_kertas" && putus) {
        tertunda ??= () => asli(ak, toko, kunci, muatan);       // still on its way
        throw new GalatTransport("Failed to fetch");
      }
      return asli(ak, toko, kunci, muatan);
    });
    pasang(a);
    await lem(u);
    await nyalakan(u);
    await isiKertas(u, "PK-3", "2026-12-03");
    await simpanKertas(u);
    await setujui(u);
    await screen.findByText(/Hasil simpan belum diketahui/);
    await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
    await screen.findByText("Nota belum tersimpan. Tekan Proses lagi (kunci yang sama).");
    await tertunda!();                                         // the paper request lands now
    putus = false;
    expect(dis(screen.getByRole("button", { name: "Batal nota kertas" }))).toBe(true);
    expect(dis(tombolKertas())).toBe(true);
    expect(dis(screen.getByRole("button", { name: "Kosongkan" }))).toBe(true);
    // Simpan again on the same key replays the paper nota: paper wording, no print sheet, no simpan_nota
    await simpanKertas(u);
    await sudahTersimpan("PK-3");
    expect(screen.queryByTestId("kertas-nota")).toBeNull();
    expect(log(a, "simpan_nota")).toHaveLength(0);
  });

  it("the approval is for what the approver saw: a cart that changed while the dialog was open is not sent on it; the next Simpan asks again at the new total", async () => {
    const u = userEvent.setup();
    const a = await siap({ jam: true });
    pasang(a);
    await lem(u);
    await nyalakan(u);
    await isiKertas(u, "PK-2", HARI_INI);
    await simpanKertas(u);
    const klik = (await setujui(u, "uid-senior-1", "111111", true))!;
    // while the approver takes his time, the 15 s focus refresh brings today's new price: the cart's total is not the one asked
    a.ubahHarga("LEM-0001", 40_000);
    vi.setSystemTime(new Date(SEKARANG.getTime() + 20_000));
    fireEvent.focus(window);
    await waitFor(() => expect(total()).toBe(40_000));
    await klik();
    await screen.findByText("Isi nota berubah saat menunggu persetujuan. Minta persetujuan lagi.");
    expect(log(a, "simpan_nota_kertas")).toHaveLength(0);
    expect(screen.getByRole("region", { name: "Mode nota kertas" })).toBeTruthy();
    expect(screen.queryByTestId("kertas-disetujui")).toBeNull();
    // the next Simpan asks again, now at the total the cart shows
    await simpanKertas(u);
    await setujui(u);
    await sudahTersimpan("PK-2");
    const minta = log(a, "minta_persetujuan");
    expect(minta.map((m) => (m.muatan.rincian as M).total_tampil)).toEqual([52_000, 40_000]);
    expect(log(a, "simpan_nota_kertas")).toHaveLength(1);
    expect((log(a, "simpan_nota_kertas")[0]!.muatan.nota as M).total_tampil).toBe(40_000);
    expect(log(a, "simpan_nota_kertas")[0]!.muatan.persetujuan_id).toBe(await idPersetujuan(a, minta[1]!));
  });

  it("'Batal nota kertas' turns the mode off with the cart kept; the next Simpan is an ordinary simpan_nota; holding is off in the mode", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await lem(u);
    expect(dis(screen.getByRole("button", { name: "Tahan" }))).toBe(false);
    await nyalakan(u);
    await isiKertas(u, "PK-60", "2026-12-03");
    expect(dis(screen.getByRole("button", { name: "Tahan" }))).toBe(true);
    expect(screen.getByRole("button", { name: "Tahan" }).title).toBe("Nota kertas tidak bisa ditahan");
    await u.click(screen.getByRole("button", { name: "Batal nota kertas" }));
    expect(screen.queryByRole("region", { name: "Mode nota kertas" })).toBeNull();
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);
    expect(dis(screen.getByRole("button", { name: "Tahan" }))).toBe(false);
    // turned on again: the fields start empty
    await nyalakan(u);
    expect(nomorKertas().value).toBe("");
    expect(tanggalKertas().value).toBe("");
    await u.click(tombolKertas());                 // the toggle turns it off too
    expect(screen.queryByRole("region", { name: "Mode nota kertas" })).toBeNull();
    await u.click(screen.getByRole("button", { name: "Proses (F9)" }));
    await screen.findByTestId("kertas-nota");
    expect(log(a, "simpan_nota")).toHaveLength(1);
    expect(log(a, "simpan_nota_kertas")).toHaveLength(0);
    expect(log(a, "minta_persetujuan")).toHaveLength(0);
  });

  it("Kosongkan ends the mode with the cart", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await lem(u);
    await nyalakan(u);
    await isiKertas(u, "PK-61", "2026-12-03");
    await u.click(screen.getByRole("button", { name: "Kosongkan" }));
    expect(screen.queryByRole("region", { name: "Mode nota kertas" })).toBeNull();
    expect(screen.getByText("Keranjang kosong")).toBeTruthy();
    await nyalakan(u);
    expect(nomorKertas().value).toBe("");
  });

  it("a Koreksi is never a paper nota: its screen has no 'Nota kertas' button", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const s = await satuanDari(a, CV, "LEM-0001");
    const kunci = kunciBaru();
    const total = ((await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", 1))).rincian as { total: number }).total;
    const lama = ((await a.aksiSekali("simpan_nota", CV, kunci, muatanTunai(s, "1", total))).data as { nota: { nomor: string } }).nota;
    pasang(a, "/riwayat");
    await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(lama.nomor));
    const detail = await screen.findByRole("dialog", { name: "Detail nota" });
    await u.click(await within(detail).findByRole("button", { name: "Koreksi nota" }));
    await screen.findByRole("region", { name: "Koreksi nota" });
    expect(screen.queryByRole("button", { name: "Nota kertas" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Mode nota kertas" })).toBeNull();
  });

  it("the two stores stay apart on the till: a number used in store A is saved in store B, in store B's own nota", async () => {
    const u = userEvent.setup();
    const a = await siap({ sekarang: FEB, toko: [CV, TOKO2] });
    expect((await (await kertasApi(a, CV, "PK-77", "2027-02-01")).kirim()).ok).toBe(true);
    const dari = a.log.length;
    pasang(a);
    await tambah(u, "CAT-0005", /Cat Tembok/);
    await nyalakan(u);
    await isiKertas(u, " pk-77", "2027-02-01");
    await simpanKertas(u);
    await setujui(u);
    await sudahTersimpan("pk-77");
    const kirim = log(a, "simpan_nota_kertas", dari);
    expect(kirim).toHaveLength(1);
    const n = (await a.notaByKunci(TOKO2, kirim[0]!.kunci))[0]!;
    expect(n).toMatchObject({ toko_id: TOKO2, asal: "kertas", nomor: "pk-77", total: 95_000 });
    expect((await a.notaByNomor(CV, "PK-77"))!.id).not.toBe(n.id);
    expect(await a.notaByKunci(CV, kirim[0]!.kunci)).toEqual([]);
  });

  it("Riwayat marks a paper nota with a small 'kertas' tag and no other", async () => {
    const a = await siap();
    expect((await (await kertasApi(a, CV, "PK-0900", HARI_INI)).kirim()).ok).toBe(true);
    const s = await satuanDari(a, CV, "LEM-0001");
    const tot = ((await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", 1))).rincian as { total: number }).total;
    const biasa = ((await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", tot))).data as { nota: { nomor: string } }).nota;
    pasang(a, "/riwayat");
    const tabel = await screen.findByRole("table", { name: "Daftar nota" });
    const baris = (nomor: string) => within(tabel).getByText(nomor).closest("tr")!;
    await waitFor(() => expect(within(tabel).getByText("PK-0900")).toBeTruthy());
    expect(within(baris("PK-0900")).getByText("kertas")).toBeTruthy();
    expect(within(baris(biasa.nomor)).queryByText("kertas")).toBeNull();
  });
});

describe("paper nota: the unsettled send is repeated as sent (review 3)", () => {
  it("a catalog refresh while the outcome is unknown changes neither the screen's prices nor the payload, and Simpan stays the way out", async () => {
    const u = userEvent.setup();
    const a = await siap({ jam: true });
    const asli = a.aksiSekali.bind(a);
    let putus = true;
    const kirim: { kunci: string; muatan: string }[] = [];
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "simpan_nota_kertas") kirim.push({ kunci, muatan: JSON.stringify(muatan) });
      if (ak === "simpan_nota_kertas" && putus) throw new GalatTransport("Failed to fetch");
      return asli(ak, toko, kunci, muatan);
    });
    pasang(a);
    await lem(u);
    await u.type(screen.getByLabelText("Diskon nota"), "5000");   // 9.6% of 52,000: needs no approval
    await nyalakan(u);
    await isiKertas(u, "PK-0951", "2026-12-03");
    await simpanKertas(u);
    await setujui(u);
    await screen.findByText(/Hasil simpan belum diketahui/);
    expect(total()).toBe(47_000);
    putus = false;
    await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
    await screen.findByText("Nota belum tersimpan. Tekan Proses lagi (kunci yang sama).");
    // today's price drops: at 40,000 the same discount would be 12.5% and need an approval the locked screen cannot ask
    a.ubahHarga("LEM-0001", 40_000);
    vi.setSystemTime(new Date(Date.now() + 61_000));
    fireEvent.focus(window);
    await new Promise((r) => setTimeout(r, 300));
    expect(total()).toBe(47_000);
    expect(screen.queryByRole("button", { name: "Diskon: perlu persetujuan" })).toBeNull();
    const simpan = screen.getByRole("button", { name: /Proses nota kertas/ });
    expect(dis(simpan)).toBe(false);
    const sebelum = log(a, "minta_persetujuan").length;
    await u.click(simpan);
    await sudahTersimpan("PK-0951");
    expect(log(a, "minta_persetujuan")).toHaveLength(sebelum);   // no second approval
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect(new Set(kirim.map((x) => x.muatan)).size).toBe(1);
    const nota = (await a.notaByKunci(CV, kirim[0]!.kunci))[0]!;
    expect(Number(nota.total)).toBe(47_000);
  }, 30_000);
});

describe("paper nota: locked from the start of the send (review 4)", () => {
  const tolakan = (kode: string, kunci: string) => ({ ok: false, kode, pesan: kode, aksi: "simpan_nota_kertas", kunci, ulangan: false, ref_galat: null, data: null, rincian: { baris: [] }, peringatan: [] });

  it("the cart cannot be edited while the paper send is in flight, so the resend saves what the screen shows", async () => {
    const u = userEvent.setup();
    const a = await siap({ jam: true });
    const asli = a.aksiSekali.bind(a);
    let lepas!: () => void;
    const tahan = new Promise<void>((r) => { lepas = r; });
    let putus = true;
    let pertama = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "simpan_nota_kertas" && putus) {
        if (pertama) { pertama = false; await tahan; }
        throw new GalatTransport("Failed to fetch");
      }
      return asli(ak, toko, kunci, muatan);
    });
    pasang(a);
    await lem(u);
    await nyalakan(u);
    await isiKertas(u, "PK-0953", "2026-12-03");
    await simpanKertas(u);
    await setujui(u);
    await screen.findByText("Memproses…");
    expect(dis(screen.getByLabelText("Qty baris 1"))).toBe(true);
    expect(dis(screen.getByLabelText("Diskon nota"))).toBe(true);
    expect(dis(screen.getByRole("textbox", { name: "Cari barang" }))).toBe(true);
    lepas();
    await screen.findByText(/Hasil simpan belum diketahui/, {}, { timeout: 20_000 });
    expect(total()).toBe(52_000);
    putus = false;
    await simpanKertas(u);
    await sudahTersimpan("PK-0953");
  }, 60_000);

  it("a definite refusal of the resend ends the lock and its banner: Batal nota kertas and the number are usable again", async () => {
    const u = userEvent.setup();
    const a = await siap({ jam: true });
    const asli = a.aksiSekali.bind(a);
    let putus = true;
    let tolak = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "simpan_nota_kertas") {
        if (putus) throw new GalatTransport("Failed to fetch");
        if (tolak) { tolak = false; return tolakan("STOK_TIDAK_CUKUP", kunci) as never; }
      }
      return asli(ak, toko, kunci, muatan);
    });
    pasang(a);
    await lem(u);
    await nyalakan(u);
    await isiKertas(u, "PK-0954", "2026-12-03");
    await simpanKertas(u);
    await setujui(u);
    await screen.findByText(/Hasil simpan belum diketahui/);
    putus = false;
    await simpanKertas(u);   // straight from the banner, without Periksa
    await waitFor(() => expect(screen.queryByText(/Isi nota dikunci/)).toBeNull());
    expect(screen.queryByText(/Hasil simpan belum diketahui/)).toBeNull();
    expect(dis(screen.getByRole("button", { name: "Batal nota kertas" }))).toBe(false);
    expect(dis(nomorKertas())).toBe(false);
    expect(dis(screen.getByLabelText("Qty baris 1"))).toBe(false);
    expect(screen.queryAllByTestId("harga-tanggal-kertas")).toHaveLength(0);   // the frozen prices went with the lock
  }, 60_000);
});

describe("paper nota: 'key already used' is not a way out of the lock (review 5)", () => {
  it("KUNCI_SUDAH_DIPAKAI on the resend keeps the lock and the Periksa banner", async () => {
    const u = userEvent.setup();
    const a = await siap({ jam: true });
    const asli = a.aksiSekali.bind(a);
    let putus = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "simpan_nota_kertas") {
        if (putus) throw new GalatTransport("Failed to fetch");
        return { ok: false, kode: "KUNCI_SUDAH_DIPAKAI", pesan: "KUNCI_SUDAH_DIPAKAI", aksi: ak, kunci, ulangan: false, ref_galat: null, data: null, rincian: null, peringatan: [] } as never;
      }
      return asli(ak, toko, kunci, muatan);
    });
    pasang(a);
    await lem(u);
    await nyalakan(u);
    await isiKertas(u, "PK-0955", "2026-12-03");
    await simpanKertas(u);
    await setujui(u);
    await screen.findByText(/Hasil simpan belum diketahui/);
    putus = false;
    await simpanKertas(u);
    await screen.findByText(PESAN_KODE.KUNCI_SUDAH_DIPAKAI!);
    expect(screen.queryByText(/Hasil simpan belum diketahui/)).not.toBeNull();
    expect(screen.queryByText(/Isi nota dikunci/)).not.toBeNull();
    expect(dis(screen.getByRole("button", { name: "Batal nota kertas" }))).toBe(true);
    expect(dis(screen.getByLabelText("Qty baris 1"))).toBe(true);
    expect(screen.getByRole("button", { name: "Periksa nota ini" })).toBeTruthy();
  }, 60_000);
});

describe("paper nota: 'key already used' and no nota found is not a dead end (review 6)", () => {
  it("Periksa that finds nothing after KUNCI_SUDAH_DIPAKAI releases the lock and points to Riwayat and Kosongkan", async () => {
    const u = userEvent.setup();
    const a = await siap({ jam: true });
    const asli = a.aksiSekali.bind(a);
    let putus = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "simpan_nota_kertas") {
        if (putus) throw new GalatTransport("Failed to fetch");
        return { ok: false, kode: "KUNCI_SUDAH_DIPAKAI", pesan: "KUNCI_SUDAH_DIPAKAI", aksi: ak, kunci, ulangan: false, ref_galat: null, data: null, rincian: null, peringatan: [] } as never;
      }
      return asli(ak, toko, kunci, muatan);
    });
    pasang(a);
    await lem(u);
    await nyalakan(u);
    await isiKertas(u, "PK-0956", "2026-12-03");
    await simpanKertas(u);
    await setujui(u);
    await screen.findByText(/Hasil simpan belum diketahui/);
    putus = false;
    await simpanKertas(u);
    await screen.findByText(PESAN_KODE.KUNCI_SUDAH_DIPAKAI!);
    await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
    await screen.findByText(/kuncinya sudah dipakai. Periksa Riwayat/);
    expect(screen.queryByText(/Tekan Proses lagi/)).toBeNull();
    expect(screen.queryByText(/Isi nota dikunci/)).toBeNull();
    expect(dis(screen.getByRole("button", { name: "Kosongkan" }))).toBe(false);
    expect(dis(screen.getByRole("button", { name: "Batal nota kertas" }))).toBe(false);
    expect(dis(screen.getByLabelText("Qty baris 1"))).toBe(false);
  }, 60_000);
});
