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
import { KertasRingkasan } from "../src/komponen/Kertas.tsx";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG } from "./bantu.ts";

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
      "Jumlah nota": "9", "Total penjualan": "2.350.000", penjualan: "1.250.000", biaya: "-50.000", "bayar supplier": "-25.000",
      "Uang seharusnya": "1.475.000", "Uang dihitung": "1.470.000", Selisih: "-5.000",
    });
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
});
