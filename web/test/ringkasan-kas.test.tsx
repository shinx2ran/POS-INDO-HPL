// The slip printed when the drawer is closed (KertasRingkasan, from the tutup_sesi_kas answer): the header, the figures exactly as the
// answer gives them, and the short lists for the owner (each only when it has rows). Every name and number is invented.
import type { DataTutupSesiKas, RingkasanSesi } from "@pos/kontrak";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { Kertas, KertasRingkasan } from "../src/komponen/Kertas.tsx";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, muatanTunai, satuanDari, SEKARANG } from "./bantu.ts";

const JUDUL_LIST = {
  koreksi: "Nota diganti atau dibatalkan", sendiri: "Persetujuan atas permintaan sendiri", keluar: "Kas keluar", diskon: "Diskon", tempo: "Tempo hari ini",
};
const SENIOR = "uid-senior-rahasia";
const PEMILIK = "uid-pemilik-rahasia";

const KOSONG: RingkasanSesi = {
  per_jenis: {}, jumlah_nota: 0, total_penjualan: 0, diskon: [], ongkir_disetujui: [], persetujuan: [], kas_keluar: [], bayar_supplier: [], pindah: [],
  koreksi_batal: [], tempo_hari_ini: [], retur_toqoo: [],
};
const setuju = (x: Partial<RingkasanSesi["persetujuan"][number]>): RingkasanSesi["persetujuan"][number] => ({
  id: "p", jenis_aksi: "diskon", nomor: null, nilai_banding: null, diminta_oleh: SENIOR, diputuskan_oleh: SENIOR, keputusan: "disetujui", cara: "pin", catatan: null, sendiri: true, ...x,
});

/**
 * One day worked by hand:
 *   sales: cash 1.250.000 + transfer 800.000 + tempo 300.000 = 2.350.000 (total_penjualan, 9 notas);
 *   drawer: float 300.000 + cash sales 1.250.000 - cash out 75.000 (50.000 + 25.000) = 1.475.000 expected;
 *   counted 1.470.000, so the difference is 1.470.000 - 1.475.000 = -5.000.
 */
const JAWABAN: DataTutupSesiKas = {
  sesi_kas: { id: "s1", tanggal: "2026-12-07", modal_awal: 300_000, ditutup_pada: "2026-12-07T10:05:00.000Z", ditutup_oleh: SENIOR,
    uang_seharusnya: 1_475_000, uang_dihitung: 1_470_000, selisih: -5_000 },
  ringkasan: {
    ...KOSONG,
    per_jenis: { penjualan: 1_250_000, biaya: -50_000, bayar_supplier: -25_000 }, jumlah_nota: 9, total_penjualan: 2_350_000,
    koreksi_batal: [
      { nomor: "CV-U-0001", jenis: "diganti", nota_pengganti: "CV-U-0001-K", alasan: "Salah ukuran" },
      { nomor: "CV-U-0002", jenis: "dibatalkan", nota_pengganti: null, alasan: "Pembeli batal" },
    ],
    persetujuan: [
      setuju({ jenis_aksi: "koreksi", nomor: "CV-U-0001", nilai_banding: 640_000, catatan: "Sudah dicek" }),
      setuju({ jenis_aksi: "batalkan", nomor: "CV-U-0002", nilai_banding: 111_000, diputuskan_oleh: PEMILIK, catatan: "Oleh orang lain", sendiri: false }),
      setuju({ jenis_aksi: "ongkir", nilai_banding: 222_000, keputusan: "ditolak", catatan: "Ditolak sendiri" }),
    ],
    kas_keluar: [{ jenis: "biaya", jumlah: 50_000, catatan: "Bensin antar barang", dibuat_oleh: SENIOR, persetujuan_id: null, utang_supplier_lama: false }],
    bayar_supplier: [{ supplier_nama: "PT Uji Pemasok", jumlah: 25_000, referensi: "KW-77", dibuat_oleh: PEMILIK }],
    diskon: [{ nomor: "CV-U-0003", jumlah: 12_500, persetujuan_id: null }],
    tempo_hari_ini: [{ nomor: "CV-U-0004", pembeli_nama: "Toko Uji Pelanggan", jumlah: 300_000, jatuh_tempo: "2027-01-06" }],
  },
  antrian_cetak_id: null,
};

const cetak = (data: DataTutupSesiKas) => {
  render(<KertasRingkasan judul="Tutup kas 2026-12-07" r={{ ...data, toko: { nama_nota: "TOKO UJI" } }} />);
  return screen.getByTestId("kertas-ringkasan");
};
const angkaBaris = (k: HTMLElement) => Object.fromEntries([...k.querySelectorAll("tr")].map((t) => [t.cells[0]!.textContent, t.cells[1]!.textContent]));
/** The rows of a list, one text per row ("first line | note"); null when the list is not on the slip. */
const daftar = (k: HTMLElement, judul: string): string[] | null => {
  const s = within(k).queryByRole("region", { name: judul });
  return s && within(s).getAllByTestId("baris-ringkas").map((b) => [...b.children].map((c) => [...c.children].map((x) => x.textContent).join(" = ") || c.textContent).join(" | "));
};

describe("the closing slip", () => {
  it("prints the header, the closing time in WIB and the figures as the answer gives them (worked example above)", () => {
    const k = cetak(JAWABAN);
    // 10:05 UTC is 17:05 WIB
    expect(k.textContent!.startsWith("TOKO UJITutup kas 2026-12-07Ditutup 07 Des 2026 17:05")).toBe(true);
    expect(angkaBaris(k)).toEqual({
      "Jumlah nota": "9", "Total penjualan": "2.350.000", "Modal awal": "300.000", penjualan: "1.250.000", biaya: "-50.000", "bayar supplier": "-25.000",
      "Uang seharusnya": "1.475.000", "Uang dihitung": "1.470.000", Selisih: "-5.000",
    });
  });

  // [rev 3.56] (k7C-1) the float is on the paper, so the drawer rows add up to "Uang seharusnya": 300.000 + 1.250.000 - 50.000 - 25.000 = 1.475.000
  it("prints the float before the drawer rows, and the rows from it down to the last movement add up to Uang seharusnya", () => {
    const k = cetak(JAWABAN);
    const baris = [...k.querySelectorAll("tr")].map((t) => [t.cells[0]!.textContent!, t.cells[1]!.textContent!] as const);
    const dari = baris.findIndex(([l]) => l === "Modal awal");
    const sampai = baris.findIndex(([l]) => l === "Uang seharusnya");
    expect(dari).toBeGreaterThan(-1);
    expect(sampai).toBeGreaterThan(dari);
    const angka = (t: string) => Number(t.replaceAll(".", ""));
    expect(baris.slice(dari, sampai).reduce((a, [, v]) => a + angka(v), 0)).toBe(angka(baris[sampai]![1]));
  });
  it("prints no float row when the answer carries none (an answer stored before the float was sent with it)", () => {
    const { modal_awal: _tanpa, ...sesi } = JAWABAN.sesi_kas as Record<string, unknown>;
    const k = cetak({ ...JAWABAN, sesi_kas: sesi } as unknown as DataTutupSesiKas);
    expect(Object.keys(angkaBaris(k))).not.toContain("Modal awal");
    expect(angkaBaris(k)["Uang seharusnya"]).toBe("1.475.000");
  });

  it("lists what needs the owner's eye, in order, each row with its number, amount and note; no staff id on the paper", () => {
    const k = cetak(JAWABAN);
    expect(within(k).getAllByRole("region").map((s) => s.getAttribute("aria-label"))).toEqual(Object.values(JUDUL_LIST));
    expect(daftar(k, JUDUL_LIST.koreksi)).toEqual(["CV-U-0001 Diganti CV-U-0001-K | Salah ukuran", "CV-U-0002 Dibatalkan | Pembeli batal"]);
    expect(daftar(k, JUDUL_LIST.keluar)).toEqual(["Biaya = 50.000 | Bensin antar barang", "Bayar supplier PT Uji Pemasok = 25.000 | KW-77"]);
    expect(daftar(k, JUDUL_LIST.diskon)).toEqual(["CV-U-0003 = 12.500"]);
    expect(daftar(k, JUDUL_LIST.tempo)).toEqual(["CV-U-0004 Toko Uji Pelanggan = 300.000"]);
    expect(k.textContent).not.toContain("rahasia");
  });

  it("lists an approval given to one's own request; not one decided by another person, nor an own request turned down", () => {
    const k = cetak(JAWABAN);
    expect(daftar(k, JUDUL_LIST.sendiri)).toEqual(["CV-U-0001 Koreksi nota = 640.000 | Sudah dicek"]);
    expect(k.textContent).not.toContain("Oleh orang lain");
    expect(k.textContent).not.toContain("111.000");
    expect(k.textContent).not.toContain("Ditolak sendiri");
  });

  it.each([
    ["koreksi", { koreksi_batal: [] }], ["sendiri", { persetujuan: JAWABAN.ringkasan.persetujuan.filter((p) => !p.sendiri) }],
    ["keluar", { kas_keluar: [], bayar_supplier: [] }], ["diskon", { diskon: [] }], ["tempo", { tempo_hari_ini: [] }],
  ] as [keyof typeof JUDUL_LIST, Partial<RingkasanSesi>][])("leaves out the list '%s' when it has no rows, and only that one", (nama, ubah) => {
    const k = cetak({ ...JAWABAN, ringkasan: { ...JAWABAN.ringkasan, ...ubah } });
    expect(within(k).getAllByRole("region").map((s) => s.getAttribute("aria-label"))).toEqual(Object.values(JUDUL_LIST).filter((j) => j !== JUDUL_LIST[nama]));
  });

  it("a quiet day, or an answer without the lists, prints the figures only", () => {
    for (const ringkasan of [KOSONG, {} as RingkasanSesi]) {
      const k = cetak({ ...JAWABAN, ringkasan });
      expect(within(k).queryAllByRole("region")).toEqual([]);
      expect(angkaBaris(k)["Uang seharusnya"]).toBe("1.475.000");
      cleanup();
    }
  });
});

// [rev 3.56]
describe("the closing slip: what it leaves out, nets and names", () => {
  const dengan = (ubah: Partial<RingkasanSesi>) => cetak({ ...JAWABAN, ringkasan: { ...KOSONG, ...ubah } });

  it("prints the notas of an earlier day ended today and the net sales under Total penjualan (1.100.000 - 1.000.000 = 100.000)", () => {
    const k = dengan({ jumlah_nota: 2, total_penjualan: 1_100_000, nota_hari_lalu_diakhiri: 1_000_000 });
    expect([...k.querySelectorAll("tr")].slice(0, 4).map((t) => [t.cells[0]!.textContent, t.cells[1]!.textContent])).toEqual([
      ["Jumlah nota", "2"], ["Total penjualan", "1.100.000"], ["Nota hari lalu yang diganti/dibatalkan hari ini", "-1.000.000"], ["Penjualan bersih hari ini", "100.000"],
    ]);
  });

  it("the net may be below zero; without such a nota (0, or an older answer) the two lines are not printed", () => {
    expect(angkaBaris(dengan({ total_penjualan: 270_000, nota_hari_lalu_diakhiri: 680_000 }))["Penjualan bersih hari ini"]).toBe("-410.000");
    cleanup();
    for (const ubah of [{ total_penjualan: 270_000, nota_hari_lalu_diakhiri: 0 }, { total_penjualan: 270_000 }]) {
      const k = dengan(ubah);
      expect(k.textContent).not.toContain("hari lalu");
      expect(k.textContent).not.toContain("bersih");
      cleanup();
    }
  });

  it("an amount is never broken over two lines, whatever the length of the words beside it (lists and table)", () => {
    const k = dengan({ total_penjualan: 125_750_000, nota_hari_lalu_diakhiri: 12_450_000,
      tempo_hari_ini: [{ nomor: "CV-U-0015", pembeli_nama: "PT Karya Bersama Kontraktor Interior Contoh", jumlah: 125_750_000, jatuh_tempo: "2027-01-06" }] });
    const nilai = [...within(k).getAllByTestId("baris-ringkas").map((b) => b.querySelector(":scope > div > span:last-child")!), ...[...k.querySelectorAll("tr")].map((t) => t.cells[1]!)];
    expect(nilai.map((n) => n.textContent)).toContain("125.750.000");
    for (const n of nilai) expect(n.className, n.textContent!).toContain("whitespace-nowrap");
  });

  // The customer's nota has the same paper and the same wrapping rule: a long line beside a large amount broke the amount.
  it("the customer's nota: the amount of an item line is never broken over two lines; the words beside it wrap", () => {
    cleanup();
    render(<Kertas c={{ merek: null, kepala: ["TOKO UJI"], judul: "NOTA", info: [], pembeli: [], ringkasan: [], pajak: [], pembayaran: [], kaki: [],
      baris: [{ nama: "Barang Uji Panjang", rincian: "1.250 lembar x 1.150.000 (diskon 10% + Rp 25.000)", jumlah: "1.293.725.000" }, { nama: "Ongkos kirim", rincian: null, jumlah: "50.000" }] }} />);
    const jumlah = within(screen.getByTestId("kertas-nota")).getAllByText(/^[\d.]+$/);
    expect(jumlah.map((j) => j.textContent)).toEqual(["1.293.725.000", "50.000"]);
    for (const j of jumlah) {
      expect(j.className, j.textContent!).toContain("whitespace-nowrap");
      expect(j.className, j.textContent!).toContain("flex-none");
    }
  });

  it("never prints an approval that is not the till's own, even when an older database still sends it", () => {
    const k = dengan({ persetujuan: [
      setuju({ jenis_aksi: "batalkan_pembelian", nilai_banding: 34_820_000, diminta_oleh: PEMILIK, diputuskan_oleh: PEMILIK, catatan: "Salah supplier" }),
      ...["koreksi_pembelian", "batalkan_pembayaran_supplier", "batalkan_pembagian_ongkir", "pembelian", "pembagian_ongkir", "bayar_supplier", "penyesuaian_stok", "pajak_surut", "biaya", "gaji"]
        .map((jenis_aksi) => setuju({ jenis_aksi, nilai_banding: 70_000 })),
    ] });
    expect(daftar(k, JUDUL_LIST.sendiri)).toBeNull();
    expect(k.textContent).not.toMatch(/pembelian|supplier|34\.820\.000/i);
  });

  it("an own approval shows an amount only when that is the approved amount; a discount, freight, price, level or tempo row shows none", () => {
    const k = dengan({ persetujuan: [
      ...["diskon", "ongkir", "harga_manual", "tingkat_murah", "tempo_lewat"].map((jenis_aksi, i) => setuju({ jenis_aksi, nomor: `CV-U-010${i}`, nilai_banding: 475_000 })),
      ...["koreksi", "batalkan", "kas_keluar", "nota_kertas", "pindah_uang"].map((jenis_aksi) => setuju({ jenis_aksi, nilai_banding: 640_000 })),
    ] });
    expect(daftar(k, JUDUL_LIST.sendiri)).toEqual([
      "CV-U-0100 Diskon nota", "CV-U-0101 Ongkos kirim", "CV-U-0102 Harga manual", "CV-U-0103 Tingkat harga lebih murah", "CV-U-0104 Tempo di atas limit / jatuh tempo",
      "Koreksi nota = 640.000", "Batalkan nota = 640.000", "Kas keluar = 640.000", "Nota kertas = 640.000", "Pindah ke kas kantor = 640.000",
    ]);
  });

  it("a cancelled commission is a minus row of its own; a refund names its nota", () => {
    const keluar = (x: Partial<RingkasanSesi["kas_keluar"][number]>): RingkasanSesi["kas_keluar"][number] =>
      ({ jenis: "komisi_dibayar", jumlah: 3_900, catatan: null, dibuat_oleh: SENIOR, persetujuan_id: null, utang_supplier_lama: false, nomor: null, ...x });
    const k = dengan({ per_jenis: { komisi_dibayar: 0, pengembalian: -120_000 }, kas_keluar: [
      keluar({ catatan: "Komisi Tukang Uji" }), keluar({ jumlah: -3_900, catatan: "Salah orang" }), keluar({ jenis: "pengembalian", jumlah: 120_000, nomor: "CV-U-0003" }),
    ] });
    expect(angkaBaris(k)["komisi dibayar"]).toBe("0");
    expect(daftar(k, JUDUL_LIST.keluar)).toEqual(["Komisi dibayar = 3.900 | Komisi Tukang Uji", "Pembatalan komisi = -3.900 | Salah orang", "CV-U-0003 Pengembalian = 120.000"]);
  });
});

describe("closing the drawer on Kas harian", () => {
  beforeEach(() => {
    localStorage.setItem("pos:perangkat", "PC kasir");
    vi.useFakeTimers({ toFake: ["Date"], now: SEKARANG, shouldAdvanceTime: true });
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("prints the slip with the nota header name of the store whose drawer was closed and the lists of the answer", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("kasir@contoh.test", "sandi123");
    expect((await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 300_000 })).ok).toBe(true);
    const asli = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (...x: Parameters<typeof asli>) => {
      const j = await asli(...x);
      return x[0] === "tutup_sesi_kas" && j.ok ? { ...j, data: JAWABAN as never } : j;
    });
    render(
      <MemoryRouter initialEntries={["/kas"]}>
        <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
      </MemoryRouter>,
    );
    await u.click(await screen.findByRole("button", { name: "Tutup laci" }));
    await u.type(screen.getByLabelText("Uang dihitung di laci"), "1470000");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    const k = await screen.findByTestId("kertas-ringkasan");
    expect(within(k).getByTestId("ringkasan-toko").textContent).toBe("CV CONTOH JAYA");
    expect(within(k).getAllByRole("region")).toHaveLength(5);
    expect(angkaBaris(k)["Selisih"]).toBe("-5.000");
  });

  it("the fake backend answers nota_hari_lalu_diakhiri as the database: earlier-day notas ended today, of this store only", async () => {
    let kini = SEKARANG;
    const a = new AdapterPalsu({ sekarang: () => kini });
    await a.masuk("pemilik@contoh.test", "sandi123");
    const s = await satuanDari(a, CV, "HPL-0001");
    const ok = async (nama: string, m: Record<string, unknown>) => {
      const j = await a.aksiSekali(nama as never, CV, kunciBaru(), m);
      expect(j, JSON.stringify(j)).toMatchObject({ ok: true });
      return (j as { data: Record<string, never> }).data as Record<string, { id: string; total: number } & Record<string, unknown>>;
    };
    const jual = async (qty: string) => (await ok("simpan_nota", muatanTunai(s, qty, Number(qty) * s.hargaStandar!))).nota!;
    const batalkan = async (id: string) => {
      const p = (await ok("minta_persetujuan", { versi: 1, jenis_aksi: "batalkan", nota_id: id, alasan: "Uji", rincian: {} })).permintaan_persetujuan!.id;
      await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: p, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-pemilik-1", pin: "222222" });
      await ok("batalkan_nota", { versi: 1, nota_id: id, alasan: "Batal beli", persetujuan_id: p, pengembalian: { metode: "tunai", referensi: null } });
    };
    const s1 = (await ok("buka_sesi_kas", { versi: 1, modal_awal: 300_000 })).sesi_kas!.id;
    const lama = await jual("2");
    expect((await ok("tutup_sesi_kas", { versi: 1, sesi_kas_id: s1, uang_dihitung: 0 })).ringkasan).toMatchObject({ total_penjualan: lama.total, nota_hari_lalu_diakhiri: 0 });
    kini = new Date(SEKARANG.getTime() + 86_400_000);
    const s2 = (await ok("buka_sesi_kas", { versi: 1, modal_awal: 300_000 })).sesi_kas!.id;
    const baru = await jual("1");
    await batalkan(lama.id);
    await batalkan((await jual("3")).id);   // sold and cancelled today: in neither figure
    expect((await ok("tutup_sesi_kas", { versi: 1, sesi_kas_id: s2, uang_dihitung: 0 })).ringkasan)
      .toMatchObject({ jumlah_nota: 1, total_penjualan: baru.total, nota_hari_lalu_diakhiri: lama.total });
  });

  // [rev 3.56] The same worked example as db/tests/ringkasan-tutup-kas.test.ts.
  it("yesterday's drawer closed late: a nota corrected or cancelled this morning is taken off once, on today's slip", async () => {
    let kini = SEKARANG;
    const pukul = (hari: number, jam: number, menit = 0) => { kini = new Date(Date.UTC(2026, 11, 7 + hari, jam - 7, menit)); };   // WIB
    const a = new AdapterPalsu({ sekarang: () => kini });
    await a.masuk("pemilik@contoh.test", "sandi123");
    const s = await satuanDari(a, CV, "HPL-0001");
    const ok = async (nama: string, m: Record<string, unknown>) => {
      const j = await a.aksiSekali(nama as never, CV, kunciBaru(), { versi: 1, ...m });
      expect(j, JSON.stringify(j)).toMatchObject({ ok: true });
      return (j as { data: unknown }).data as Record<string, { id: string; nomor: string; total: number }>;
    };
    const transfer = (jumlah: number) => ({ pembayaran: [{ metode: "transfer", jumlah, uang_diterima: null, referensi: null }] });
    const jual = async (qty: number, ekstra = {}) => (await ok("simpan_nota", muatanTunai(s, String(qty), qty * 100_000, ekstra))).nota!;
    const izin = async (jenis_aksi: string, nota_id: string, rincian = {}) => {
      const p = (await ok("minta_persetujuan", { jenis_aksi, nota_id, alasan: "Uji", rincian })).permintaan_persetujuan!.id;
      await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: p, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-pemilik-1", pin: "222222" });
      return p;
    };
    const koreksi = async (nota_id: string, qty: number) => {
      const { versi: _v, pembayaran: _p, ...pengganti } = muatanTunai(s, String(qty), qty * 100_000);
      const persetujuan_id = await izin("koreksi", nota_id, { pengganti });
      return (await ok("koreksi_nota", { nota_id, alasan: "Salah jumlah", persetujuan_id, pengganti, selisih: { metode: "transfer", uang_diterima: null, referensi: null } })).nota_baru!;
    };
    const buka = async () => (await ok("buka_sesi_kas", { modal_awal: 300_000 })).sesi_kas!.id;
    /** Closes the drawer and prints the slip: its first figures, as [label, amount]. */
    const slip = async (sesi_kas_id: string) => {
      const k = cetak(await ok("tutup_sesi_kas", { sesi_kas_id, uang_dihitung: 0 }) as unknown as DataTutupSesiKas);
      const baris = Object.entries(angkaBaris(k)).filter(([nama]) => /nota|total|bersih/i.test(nama));
      const tempoDanDiskon = [daftar(k, JUDUL_LIST.tempo), daftar(k, JUDUL_LIST.diskon)];
      cleanup();
      return { baris, tempoDanDiskon };
    };
    await ok("ubah_harga", { harga: [{ satuan_jual_id: s.satuanJualId, tingkat: "standar", harga: 100_000 }] });

    pukul(0, 10);
    const s1 = await buka();
    await jual(1);
    const lama = await jual(10, transfer(1_000_000));
    pukul(1, 8);
    expect((await koreksi(lama.id, 9)).total).toBe(900_000);
    pukul(1, 8, 30);
    expect(await slip(s1)).toEqual({ baris: [["Jumlah nota", "2"], ["Total penjualan", "1.100.000"]], tempoDanDiskon: [null, null] });
    const s2 = await buka();
    pukul(1, 17);
    expect((await slip(s2)).baris).toEqual([["Jumlah nota", "1"], ["Total penjualan", "900.000"],
      ["Nota hari lalu yang diganti/dibatalkan hari ini", "-1.000.000"], ["Penjualan bersih hari ini", "-100.000"]]);   // 1.100.000 - 100.000 = 1.000.000

    // the same with an unpaid tempo nota cancelled: it stays in the list of its own day; one ended on its own day is on neither slip
    pukul(2, 10);
    const s3 = await buka();
    const andi = (await a.daftarPelanggan(CV, "Andi", 10, 0))[0]!;
    const muatTempo = (jumlah: number) => ({ ...muatanTunai(s, "2", jumlah, { pelanggan_id: andi.pelangganId }), pembayaran: [{ metode: "tempo", jumlah, uang_diterima: null, referensi: null }] });
    const kunci = kunciBaru();
    const total = ((await a.aksiSekali("simpan_nota", CV, kunci, muatTempo(1))).rincian as { total: number }).total;   // his own price level
    const tempo = ((await a.aksiSekali("simpan_nota", CV, kunci, muatTempo(total))).data as { nota: { id: string; nomor: string } }).nota;
    const seketika = await jual(3, transfer(300_000));
    await ok("batalkan_nota", { nota_id: seketika.id, alasan: "Batal beli", persetujuan_id: await izin("batalkan", seketika.id), pengembalian: { metode: "transfer", referensi: null } });
    pukul(3, 8);
    await ok("batalkan_nota", { nota_id: tempo.id, alasan: "Batal beli", persetujuan_id: await izin("batalkan", tempo.id), pengembalian: null });
    const f = total.toLocaleString("id-ID");
    expect(await slip(s3)).toEqual({ baris: [["Jumlah nota", "1"], ["Total penjualan", f]], tempoDanDiskon: [[`${tempo.nomor} ${andi.nama} = ${f}`], null] });
    expect((await slip(await buka())).baris).toEqual([["Jumlah nota", "0"], ["Total penjualan", "0"],
      ["Nota hari lalu yang diganti/dibatalkan hari ini", `-${f}`], ["Penjualan bersih hari ini", `-${f}`]]);
  });
});
