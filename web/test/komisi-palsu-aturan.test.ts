// The data layer's rules of rev 3.54 (decisions 400-409) as the fake backend keeps them: the limit per nota, a business held, the identity
// of a paid customer, the warning after Batalkan and Koreksi, the margin rows, the unpaid list, the searches and Laporan pengeluaran. The
// database's own rules are on trial in db/tests/komisi-aturan.test.ts, the real adapter in tests/emu/web-adapter-komisi.test.ts. All data
// is invented.
import { potongKomisi } from "@pos/hitung";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kunciBaru } from "../src/data/kirim.ts";
import { polaCari } from "../src/data/laporan-peta.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { CV, TOKO2, muatanTunai, palsuMasuk, satuanDari } from "./bantu.ts";

type M = Record<string, unknown>;
const ANDI = "0c0f0000-0000-4000-8000-c00000000001";      // "Pak Andi Tukang" (P-001): regular commission tukang with a NIK
const INTERIOR = "0c0f0000-0000-4000-8000-c00000000002";  // "CV Contoh Interior" (P-002): a business
const UJANG = "0c0f0000-0000-4000-8000-c00000000003";     // "Bang Ujang Tukang" (P-003): unmarked, no NIK, the everyday case
const JAN = new Date("2027-01-05T03:00:00Z");             // 10:00 WIB
let jam = JAN;

beforeEach(() => { jam = JAN; vi.useFakeTimers({ toFake: ["Date"], now: JAN }); });
afterEach(() => { vi.useRealTimers(); sessionStorage.clear(); });
const pada = (iso: string) => { jam = new Date(`${iso}T03:00:00Z`); vi.setSystemTime(jam); };

async function masuk(email = "pemilik@contoh.test"): Promise<AdapterPalsu> {
  const a = await palsuMasuk(email, JAN);
  (a as unknown as { sekarang: () => Date }).sekarang = () => jam;
  return a;
}
const sebagai = async (a: AdapterPalsu, email: string) => { await a.keluar(); await a.masuk(email, "sandi123"); };

async function jalan(a: AdapterPalsu, aksi: string, muatan: M, toko = CV) {
  return a.aksiSekali(aksi, toko, kunciBaru(), muatan);
}
async function ok<T = M>(a: AdapterPalsu, aksi: string, muatan: M, toko = CV): Promise<T> {
  const j = await jalan(a, aksi, muatan, toko);
  expect(j.ok, `${aksi}: ${JSON.stringify([j.kode, j.rincian])}`).toBe(true);
  return j.data as T;
}
const bukaLaci = (a: AdapterPalsu) => ok(a, "buka_sesi_kas", { versi: 1, modal_awal: 500_000 });
/** A later day: the drawer of the day before is closed and today's opened. */
async function hariBaru(a: AdapterPalsu, iso: string) {
  pada(iso);
  const s = (await a.sesiKasAktif(CV)).sesi!;
  await ok(a, "tutup_sesi_kas", { versi: 1, sesi_kas_id: s.sesiKasId, uang_dihitung: s.uangSeharusnya });
  await bukaLaci(a);
}

interface Nota { id: string; nomor: string; komisi: { penerima_id: string; jumlah: number } | null }
/** One HPL-0001 of the CV for `penerima`: the commission is what the fake computes (read from KOMISI_BERUBAH, then saved). */
async function jual(a: AdapterPalsu, penerima: string, ekstra: M = {}): Promise<Nota> {
  const s = await satuanDari(a, CV, "HPL-0001");
  const muatan = (jumlah: number) => muatanTunai(s, "1", s.hargaStandar!, { komisi: { penerima_id: penerima, jumlah }, ...ekstra });
  const salah = await jalan(a, "simpan_nota", muatan(0));
  expect(salah.kode, JSON.stringify(salah.rincian)).toBe("KOMISI_BERUBAH");
  return (await ok<{ nota: Nota }>(a, "simpan_nota", muatan((salah.rincian as { komisi: number }).komisi))).nota;
}
const muatanBayar = (penerima: string, bruto: number, o: M = {}): M => ({
  versi: 1, penerima_id: penerima, bruto, tempat: "laci", nota_id: null, catatan: null, neto_tampil: potongKomisi(bruto, 50, 500).neto, ...o,
});
const bayar = (a: AdapterPalsu, penerima: string, bruto: number, o: M = {}) => jalan(a, "bayar_komisi", muatanBayar(penerima, bruto, o));

async function setuju(a: AdapterPalsu, jenis: "batalkan" | "koreksi", notaId: string, rincian: M): Promise<string> {
  const id = (await ok<{ permintaan_persetujuan: { id: string } }>(a, "minta_persetujuan", { versi: 1, jenis_aksi: jenis, nota_id: notaId, alasan: "uji", rincian })).permintaan_persetujuan.id;
  const p = await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-pemilik-1", pin: "222222" });
  expect(p.ok, JSON.stringify([p.kode, p.rincian])).toBe(true);
  return id;
}
async function batalkan(a: AdapterPalsu, n: Nota) {
  const s = await setuju(a, "batalkan", n.id, {});
  return jalan(a, "batalkan_nota", { versi: 1, nota_id: n.id, alasan: "uji batal", persetujuan_id: s, pengembalian: { metode: "transfer", referensi: null } });
}
const peringatanLebih = (nama: string, id: string, teks: string, lebih: number) =>
  ({ kode: "KOMISI_LEBIH_BAYAR", pesan: `Komisi ${nama} sudah terbayar lebih Rp ${teks}. Kelebihannya dipotong dari komisi berikutnya.`, rincian: { penerima_id: id, nama, lebih } });
const ribuan = (x: number) => String(x).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

describe("the search pattern (decision 407)", () => {
  it("%text% with \\, % and _ escaped and outer spaces dropped; no text finds all", () => {
    expect(polaCari("  Bang 50% a_b c\\d ")).toBe("%Bang 50\\% a\\_b c\\\\d%");
    expect(polaCari("")).toBe("%%");
  });
});

describe("the seed", () => {
  it("a regular commission tukang has a 16-digit NPWP or NIK (the database refuses any other), and one tukang is unmarked without NIK", async () => {
    const a = await masuk();
    const semua = await a.daftarPelanggan(CV, "", 100, 0);
    for (const p of semua.filter((x) => x.terimaKomisi)) expect([p.nama, p.identitasLengkap]).toEqual([p.nama, true]);
    expect(semua.find((x) => x.pelangganId === UJANG)).toMatchObject({ jenis: "tukang", terimaKomisi: false, jenisIdentitas: null, identitasLengkap: false });
  });
});

describe("the searches and reads (decisions 405-407)", () => {
  it("cariPenerimaKomisi: ignores case, the regular commission tukang first, never Umum, internal or inactive; % and _ are text", async () => {
    const a = await masuk();
    const tambah = async (kode: string, nama: string, x: M = {}) => (await ok<{ pelanggan: { id: string } }>(a, "simpan_pelanggan",
      { versi: 1, pelanggan: { id: null, kode, nama, jenis: "tukang", orang_badan: "orang_pribadi", ...x } })).pelanggan.id;
    await tambah("X-1", "Aa Intern", { jenis: "internal" });
    const mati = await tambah("X-2", "Aa Berhenti");
    await ok(a, "simpan_pelanggan", { versi: 1, pelanggan: { id: mati, aktif: false } });
    await tambah("X-3", "Bang A_B 100%");
    await tambah("X-4", "Bang AxB 100 Persen");
    const nama = async (cari: string) => (await a.cariPenerimaKomisi(CV, cari, 100, 0)).map((p) => p.nama);
    expect(await nama("")).toEqual(["Pak Andi Tukang", "Bang A_B 100%", "Bang AxB 100 Persen", "Bang Ujang Tukang", "CV Contoh Interior"]);
    expect(await nama("bang UJANG")).toEqual(["Bang Ujang Tukang"]);
    expect(await nama("a_b")).toEqual(["Bang A_B 100%"]);
    expect(await nama("100%")).toEqual(["Bang A_B 100%"]);
    expect((await a.cariPenerimaKomisi(CV, "", 2, 1)).map((p) => p.nama)).toEqual(["Bang A_B 100%", "Bang AxB 100 Persen"]);
    await sebagai(a, "admin@contoh.test");
    await expect(a.cariPenerimaKomisi(CV, "", 10, 0)).rejects.toMatchObject({ message: expect.stringContaining("PERAN_TIDAK_BOLEH") });
  });

  it("daftarProyek: tukangAktif hides the project of a tukang switched off; ProyekToko says so", async () => {
    const a = await masuk();
    const id = (await ok<{ proyek: { id: string } }>(a, "simpan_proyek", { versi: 1, proyek: { id: null, nama: "Rumah Contoh", tukang_id: UJANG } })).proyek.id;
    expect((await a.daftarProyek(CV, "rumah contoh", 10, 0, { tukangAktif: true })).map((p) => [p.proyekId, p.tukangAktif])).toEqual([[id, true]]);
    await ok(a, "simpan_pelanggan", { versi: 1, pelanggan: { id: UJANG, aktif: false } });
    expect(await a.daftarProyek(CV, "", 10, 0, { tukangAktif: true })).toEqual([]);
    expect((await a.daftarProyek(CV, "", 10, 0)).map((p) => [p.proyekId, p.tukangAktif])).toEqual([[id, false]]);
    expect((await a.daftarProyek(CV, "", 10, 0, { tukangAktif: null })).map((p) => p.proyekId)).toEqual([id]);
    expect(await a.proyekById(CV, id)).toMatchObject({ aktif: true, tukangAktif: false });
  });

  it("komisiBelumDibayar: who is still owed (never the paid or overpaid one), newest nota first, for every selling role but an admin", async () => {
    const a = await masuk();
    await bukaLaci(a);
    await ok(a, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: UJANG, tingkat_harga: "tukang" });
    const andi = await jual(a, ANDI);
    await hariBaru(a, "2027-01-06");
    const ujang = await jual(a, UJANG);
    await sebagai(a, "kasir@contoh.test");
    const baris = (id: string, nama: string, lengkap: boolean, saldo: number, tgl: string) =>
      ({ penerimaId: id, nama, orangBadan: "orang_pribadi", identitasLengkap: lengkap, saldo: BigInt(saldo), notaTerakhir: tgl, terakhirBayarPada: null, terakhirBayarBruto: null });
    expect(await a.komisiBelumDibayar(CV, 100, 0)).toEqual([
      baris(UJANG, "Bang Ujang Tukang", false, ujang.komisi!.jumlah, "2027-01-06"),
      baris(ANDI, "Pak Andi Tukang", true, andi.komisi!.jumlah, "2027-01-05"),
    ]);
    expect((await a.komisiBelumDibayar(CV, 1, 1)).map((x) => x.penerimaId)).toEqual([ANDI]);
    expect(await a.komisiBelumDibayar(TOKO2, 100, 0)).toEqual([]);
    expect((await bayar(a, ANDI, andi.komisi!.jumlah)).ok).toBe(true);
    expect((await a.komisiBelumDibayar(CV, 100, 0)).map((x) => x.penerimaId)).toEqual([UJANG]);
    await sebagai(a, "konsultan@contoh.test");
    expect(await a.komisiBelumDibayar(CV, 100, 0)).toHaveLength(1);
    await sebagai(a, "admin@contoh.test");
    await expect(a.komisiBelumDibayar(CV, 100, 0)).rejects.toMatchObject({ message: expect.stringContaining("PERAN_TIDAK_BOLEH") });
  });
});

describe("the rules of a payment (decisions 400-402)", () => {
  it("a payment for a nota takes at most what that nota still has, also while the balance is larger", async () => {
    const a = await masuk();
    await bukaLaci(a);
    const n1 = await jual(a, ANDI);
    await jual(a, ANDI);
    const k = n1.komisi!.jumlah;
    expect(await bayar(a, ANDI, k + 1, { nota_id: n1.id })).toMatchObject({ kode: "KOMISI_MELEBIHI_SALDO", rincian: { saldo: k } });
    expect((await bayar(a, ANDI, k - 1000, { nota_id: n1.id })).ok).toBe(true);
    expect(await bayar(a, ANDI, 1001, { nota_id: n1.id })).toMatchObject({ kode: "KOMISI_MELEBIHI_SALDO", rincian: { saldo: 1000 } });
    // without the nota the balance is the only bound
    expect((await bayar(a, ANDI, k + 1000)).ok).toBe(true);
    // and the balance is a bound for the nota too
    expect(await bayar(a, ANDI, 1, { nota_id: n1.id })).toMatchObject({ kode: "KOMISI_MELEBIHI_SALDO", rincian: { saldo: 0 } });
  });

  it("commission to a business is held: it is recorded and stays in the balance, the payment is refused", async () => {
    const a = await masuk();
    await bukaLaci(a);
    const n = await jual(a, INTERIOR);
    const j = await bayar(a, INTERIOR, n.komisi!.jumlah);
    expect([j.ok, j.kode, j.rincian, j.pesan]).toEqual([false, "KOMISI_BADAN_DITAHAN", { penerima_id: INTERIOR },
      "Komisi untuk badan usaha belum bisa dibayar: menunggu jawaban konsultan pajak. Komisinya tetap tercatat."]);
    expect(await a.komisiBelumDibayar(CV, 100, 0)).toMatchObject([{ penerimaId: INTERIOR, orangBadan: "badan", saldo: BigInt(n.komisi!.jumlah) }]);
  });

  it("the identity of a paid customer with a 16-digit number is the owner's, also after the payment is cancelled", async () => {
    const a = await masuk();
    await bukaLaci(a);
    await ok(a, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: UJANG, tingkat_harga: "tukang" });
    const n = await jual(a, UJANG);
    const ubah = (x: M) => jalan(a, "simpan_pelanggan", { versi: 1, pelanggan: { id: UJANG, ...x } });
    await sebagai(a, "kasir@contoh.test");
    expect((await ubah({ nama: "Bang Ujang Baru" })).ok).toBe(true);
    expect((await ubah({ jenis_identitas: "nik", nomor_identitas: "3300000000000001" })).ok).toBe(true);   // the first entry stays open
    expect((await ubah({ nomor_identitas: "3300000000000002" })).ok).toBe(true);                        // never paid yet
    const id = ((await ok<{ bayar_komisi: { id: string } }>(a, "bayar_komisi", muatanBayar(UJANG, n.komisi!.jumlah))).bayar_komisi).id;
    for (const [x, kolom] of [[{ nomor_identitas: "3300000000000003" }, "nomor_identitas"], [{ jenis_identitas: "npwp" }, "jenis_identitas"],
      [{ nama: "Orang Lain" }, "nama"], [{ orang_badan: "badan" }, "orang_badan"]] as const) {
      expect(await ubah(x)).toMatchObject({ ok: false, kode: "UBAH_KHUSUS_PEMILIK", rincian: { kolom } });
    }
    expect((await ubah({ telepon: "0800000001" })).ok).toBe(true);
    await sebagai(a, "pemilik@contoh.test");
    await ok(a, "batalkan_bayar_komisi", { versi: 1, bayar_komisi_id: id, alasan: "uji" });
    await sebagai(a, "kasir@contoh.test");
    expect((await ubah({ nama: "Orang Lain" })).kode).toBe("UBAH_KHUSUS_PEMILIK");
    await sebagai(a, "pemilik@contoh.test");
    expect((await ubah({ nama: "Bang Ujang Pemilik" })).ok).toBe(true);
  });
});

describe("after Batalkan and Koreksi, and in the owner's reads (decisions 403-405)", () => {
  it("batalkan_nota warns with the name and the overpaid amount, only when he was paid more than his notas still give", async () => {
    const a = await masuk();
    await bukaLaci(a);
    const n1 = await jual(a, ANDI), n2 = await jual(a, ANDI);
    const k = n1.komisi!.jumlah;
    expect((await bayar(a, ANDI, k, { nota_id: n1.id })).ok).toBe(true);
    expect((await batalkan(a, n2)).peringatan).toEqual([]);
    expect((await batalkan(a, n1)).peringatan).toEqual([peringatanLebih("Pak Andi Tukang", ANDI, ribuan(k), k)]);
  });

  it("koreksi_nota compares after the replacement, and names the old nota's recipient", async () => {
    const a = await masuk();
    await bukaLaci(a);
    const n = await jual(a, ANDI);
    const k = n.komisi!.jumlah;
    expect((await bayar(a, ANDI, k, { nota_id: n.id })).ok).toBe(true);
    const s = await satuanDari(a, CV, "HPL-0001");
    // the replacement carries the money already paid: no payment of its own, the same total, no commission
    const { pembayaran: _p, ...pengganti } = muatanTunai(s, "1", s.hargaStandar!);
    const setujui = await setuju(a, "koreksi", n.id, { pengganti: { total_tampil: s.hargaStandar } });
    const j = await jalan(a, "koreksi_nota", { versi: 1, nota_id: n.id, alasan: "uji", persetujuan_id: setujui, pengganti, selisih: null });
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    expect(j.peringatan).toEqual([peringatanLebih("Pak Andi Tukang", ANDI, ribuan(k), k)]);
  });

  it("komisiMargin, komisiNota and bayarKomisi: a sale in January cancelled in February, its payment and the dates", async () => {
    const a = await masuk();
    await bukaLaci(a);
    const n = await jual(a, ANDI);
    const k = n.komisi!.jumlah;
    const proyek = (await ok<{ proyek: { id: string } }>(a, "simpan_proyek", { versi: 1, proyek: { id: null, nama: "Rumah Contoh", tukang_id: ANDI } })).proyek.id;
    const s = await satuanDari(a, CV, "HPL-0001");
    const tanpa = (await ok<{ nota: Nota }>(a, "simpan_nota", muatanTunai(s, "1", s.hargaStandar!, { proyek_id: proyek }))).nota;
    const bayarId = (await ok<{ bayar_komisi: { id: string } }>(a, "bayar_komisi", muatanBayar(ANDI, 1000, { nota_id: n.id }))).bayar_komisi.id;
    const dua = (await ok<{ bayar_komisi: { id: string } }>(a, "bayar_komisi", muatanBayar(ANDI, 500, { nota_id: n.id }))).bayar_komisi.id;
    await ok(a, "batalkan_bayar_komisi", { versi: 1, bayar_komisi_id: dua, alasan: "uji" });
    await hariBaru(a, "2027-02-02");
    expect((await batalkan(a, n)).ok).toBe(true);
    pada("2027-02-03");

    const baris = (arah: "jual" | "balik") => ({ tanggal: arah === "jual" ? "2027-01-05" : "2027-02-02", arah, notaId: n.id, nomor: n.nomor,
      penerimaId: ANDI, penerimaNama: "Pak Andi Tukang", jumlah: BigInt(arah === "jual" ? k : -k) });
    expect(await a.komisiMargin(CV, { dari: "2027-01-01", sampai: "2027-01-31" }, 100, 0)).toEqual([baris("jual")]);
    expect(await a.komisiMargin(CV, { dari: "2027-02-01", sampai: "2027-02-28" }, 100, 0)).toEqual([baris("balik")]);
    expect(await a.komisiMargin(CV, { dari: "2027-01-01", sampai: "2027-02-28" }, 1, 1)).toEqual([baris("balik")]);
    expect(await a.komisiMargin(TOKO2, { dari: "2027-01-01", sampai: "2027-02-28" }, 100, 0)).toEqual([]);
    // the margin report reverses the lines on the same date
    expect((await a.penjualanMargin(CV, { dari: "2027-02-01", sampai: "2027-02-28" }, 100, 0)).filter((x) => x.notaId !== null).map((x) => [x.notaId, x.tanggal]))
      .toEqual([[n.id, "2027-02-02"]]);

    const nota = await a.komisiNota(CV, { dari: "2027-01-01", sampai: "2027-02-28", penerima: ANDI }, 100, 0);
    expect(nota.map((x) => [x.notaId, x.penerimaId, x.tukangId, x.tukangNama, x.dibayarNota, x.berakhirTanggal])).toEqual([
      [n.id, ANDI, ANDI, "Pak Andi Tukang", 1000n, "2027-02-02"],
      [tanpa.id, null, ANDI, "Pak Andi Tukang", 0n, null],
    ]);
    const b = await a.bayarKomisi(CV, { dari: "2027-01-01", sampai: "2027-02-28" }, 100, 0);
    expect(b.map((x) => [x.bayarKomisiId, x.notaStatus, x.orangBadan, x.dibatalkanOleh, x.dibatalkanOlehNama])).toEqual([
      [bayarId, "dibatalkan", "orang_pribadi", null, null],
      [dua, "dibatalkan", "orang_pribadi", "uid-pemilik-1", "Pemilik Contoh"],
    ]);
    await sebagai(a, "kasir@contoh.test");
    await expect(a.komisiMargin(CV, { dari: "2027-01-01", sampai: "2027-02-28" }, 100, 0)).rejects.toMatchObject({ message: expect.stringContaining("PERAN_TIDAK_BOLEH") });
  });

  it("Laporan pengeluaran: a commission payment and the row that cancels it are category Komisi with the payment's nota, in both reports", async () => {
    const a = await masuk();
    await bukaLaci(a);
    const n = await jual(a, ANDI);
    const id = (await ok<{ bayar_komisi: { id: string } }>(a, "bayar_komisi", muatanBayar(ANDI, 1000, { nota_id: n.id }))).bayar_komisi.id;
    await ok(a, "batalkan_bayar_komisi", { versi: 1, bayar_komisi_id: id, alasan: "tukang belum terima" });
    const neto = BigInt(potongKomisi(1000, 50, 500).neto);
    const f = { dari: "2027-01-05", sampai: "2027-01-05", jenis: "komisi_dibayar" };
    for (const r of [await a.laporanPengeluaran(CV, f, 100, 0), await a.laporanPengeluaranNilai(CV, f, 100, 0)]) {
      expect(r.map((x) => [x.jumlah, x.kategoriBiaya, x.kategoriBiayaId, x.notaId, x.nomorNota])).toEqual(
        expect.arrayContaining([[neto, "Komisi", null, n.id, n.nomor], [-neto, "Komisi", null, n.id, n.nomor]]));
      expect(r).toHaveLength(2);
      expect(r.find((x) => x.jumlah === -neto)!.catatan).toBe("tukang belum terima");
    }
  });
});
