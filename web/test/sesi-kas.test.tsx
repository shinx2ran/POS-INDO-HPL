// "Sesi kas" (owner only, display only; decision 296) on the fake: who sees it, the closed sessions of a date range with the difference in
// words, the totals line worked by hand, the filter, the paging, the detail with its check line (adding up and not), and the two stores kept apart.
// Every name and number is invented.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import type { SesiKasTutup } from "../src/data/jenis.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, muatanTunai, satuanDari, TOKO2 } from "./bantu.ts";

let kini = new Date("2026-12-03T03:00:00Z");

/** A fake whose clock the test moves: each session is opened and closed on a day of its own. */
async function dunia(email = "pemilik@contoh.test") {
  kini = new Date("2026-12-03T03:00:00Z");
  const a = new AdapterPalsu({ sekarang: () => kini });
  await a.masuk(email, "sandi123");
  return a;
}
const hari = (tgl: string, jam = "03:00:00") => { kini = new Date(`${tgl}T${jam}Z`); };
async function aksi(a: AdapterPalsu, nama: string, toko: string, muatan: Record<string, unknown>) {
  const j = await a.aksiSekali(nama, toko, kunciBaru(), { versi: 1, ...muatan });
  expect(j.ok, JSON.stringify([nama, j.kode, j.rincian])).toBe(true);
  return j;
}
async function tutupSesi(a: AdapterPalsu, toko: string, tgl: string, modal: number, dihitung: number, tengah?: () => Promise<void>, catatan: string | null = null) {
  hari(tgl);
  const b = await aksi(a, "buka_sesi_kas", toko, { modal_awal: modal, catatan: null });
  await tengah?.();
  hari(tgl, "11:00:00");
  const id = (b.data as { sesi_kas: { id: string } }).sesi_kas.id;
  await aksi(a, "tutup_sesi_kas", toko, { sesi_kas_id: id, uang_dihitung: dihitung, catatan, minta_cetak: false, perangkat: "PC kasir" });
  return id;
}

/**
 * CV: 3 Dec: float 500.000 + sale 185.000 + cash in 20.000 - cash out 30.000 - bank deposit 100.000 = 575.000 expected; counted 570.000 -> Kurang Rp 5.000.
 *     4 Dec: float 300.000 + sale 185.000 = 485.000; counted 487.000 -> Lebih Rp 2.000.
 *     5 Dec: float 200.000, no rows = 200.000; counted 200.000 -> Rp 0.
 * Toko Dua: 3 Dec: float 1.000.000, counted 999.000 -> Kurang Rp 1.000.
 */
async function siap(email = "pemilik@contoh.test") {
  const a = await dunia(email);
  const h = await satuanDari(a, CV, "HPL-0001");
  const jual = async () => { const { versi: _v, ...m } = muatanTunai(h, "1", 185_000); await aksi(a, "simpan_nota", CV, m); };
  const id1 = await tutupSesi(a, CV, "2026-12-03", 500_000, 570_000, async () => {
    await jual();
    await aksi(a, "catat_kas_masuk", CV, { jenis: "kas_masuk_lain", jumlah: 20_000, catatan: "tambahan uang receh" });
    await aksi(a, "catat_kas_keluar", CV, { jenis: "biaya", jumlah: 30_000, catatan: "beli lakban", persetujuan_id: null });
    await aksi(a, "setor_bank", CV, { jumlah: 100_000, referensi: null, catatan: null });
  }, "uang receh kurang");
  const id2 = await tutupSesi(a, CV, "2026-12-04", 300_000, 487_000, jual);
  const id3 = await tutupSesi(a, CV, "2026-12-05", 200_000, 200_000);
  const idT2 = await tutupSesi(a, TOKO2, "2026-12-03", 1_000_000, 999_000);
  hari("2026-12-07");
  return { a, id1, id2, id3, idT2 };
}

function pasang(a: AdapterPalsu, toko?: string) {
  if (toko) localStorage.setItem("pos:toko", toko);
  localStorage.setItem("pos:perangkat", "PC kasir");
  return render(
    <MemoryRouter initialEntries={["/sesi-kas"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
/** The screen's default range is the device's last 30 days; the fake's clock is fixed in 2026, so the test picks its days. */
async function pilihRentang(dari = "2026-12-01", sampai = "2026-12-07") {
  fireEvent.change(await screen.findByLabelText("Dari"), { target: { value: dari } });
  fireEvent.change(await screen.findByLabelText("Sampai"), { target: { value: sampai } });
}
const tabel = () => screen.findByRole("table", { name: "Daftar sesi kas" });
const barisData = async () => within(await tabel()).getAllByRole("row").slice(1);

describe("who sees Sesi kas", () => {
  it.each(["kasir@contoh.test", "senior@contoh.test"])("%s gets the notice, no menu entry, and nothing is read", async (email) => {
    const a = await dunia(email);
    const baca = vi.spyOn(a, "sesiKasTutup");
    pasang(a);
    expect(await screen.findByText("Sesi kas hanya untuk pemilik.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Sesi kas" })).toBeNull();
    expect(baca).not.toHaveBeenCalled();
  });

  it("the fake refuses the reads of anyone but the owner, as the database does", async () => {
    const a = await dunia("senior@contoh.test");
    for (const f of [() => a.sesiKasTutup(CV, "2026-12-01", "2026-12-07", 10, 0), () => a.mutasiSesiKas(CV, "x"), () => a.kartuStok(CV, "x", 10, 0)]) {
      await expect(f()).rejects.toMatchObject({ message: "PERAN_TIDAK_BOLEH (aborted)", status: 403 });
    }
  });

  it("the owner sees the menu entry in KEUANGAN and the list", async () => {
    const { a } = await siap();
    pasang(a);
    expect(await screen.findByRole("link", { name: "Sesi kas" })).toBeTruthy();
    await pilihRentang();
    expect(await barisData()).toHaveLength(3);
  });
});

describe("the list", () => {
  it("shows the closed sessions newest closing first with the difference in words, and the totals line worked by hand", async () => {
    const { a, id1, id2, id3 } = await siap();
    pasang(a);
    await pilihRentang();
    await waitFor(async () => expect(await barisData()).toHaveLength(3));
    const b = await barisData();
    // newest closing first: 5 Dec, 4 Dec, 3 Dec
    expect(b.map((r) => r.getAttribute("data-testid"))).toEqual([`sesi-${id3}`, `sesi-${id2}`, `sesi-${id1}`]);
    const sel = (r: HTMLElement) => within(r).getAllByRole("cell")[6]!;
    // 0 plain; 487.000 - 485.000 = Lebih Rp 2.000; 570.000 - 575.000 = Kurang Rp 5.000
    expect(sel(b[0]!).textContent).toBe("Rp 0");
    expect(sel(b[0]!).querySelector("[data-keadaan]")?.getAttribute("data-keadaan")).toBe("pas");
    expect(sel(b[1]!).textContent).toBe("Lebih Rp 2.000");
    expect(sel(b[2]!).textContent).toBe("Kurang Rp 5.000");
    expect(sel(b[2]!).querySelector("[data-keadaan]")?.getAttribute("data-keadaan")).toBe("kurang");
    const c3 = within(b[2]!).getAllByRole("cell").map((c) => c.textContent);
    expect(c3[0]).toBe("03-12-2026");
    expect(c3[1]).toContain("Pemilik Contoh");
    expect(c3.slice(3, 7)).toEqual(["Rp 500.000", "Rp 575.000", "Rp 570.000", "Kurang Rp 5.000"]);
    expect(c3[7]).toBe("uang receh kurang");
    // 3 sessions; shortage 5.000, surplus 2.000, kept apart (not "Rp 3.000")
    expect(screen.getByTestId("jumlah-sesi").textContent).toBe("3 sesi · Kurang Rp 5.000 · Lebih Rp 2.000");
  });

  it("'Hanya yang ada selisih' leaves out the session that is exactly right, and the totals follow the rows shown", async () => {
    const { a } = await siap();
    pasang(a);
    const u = userEvent.setup();
    await pilihRentang();
    await waitFor(async () => expect(await barisData()).toHaveLength(3));
    await u.click(screen.getByLabelText("Hanya yang ada selisih"));
    expect(await barisData()).toHaveLength(2);
    expect(screen.getByTestId("jumlah-sesi").textContent).toBe("2 sesi · Kurang Rp 5.000 · Lebih Rp 2.000");
  });

  it("the date range limits the read: a range with only 4 Dec shows that session; an empty range says so", async () => {
    const { a } = await siap();
    pasang(a);
    await pilihRentang("2026-12-04", "2026-12-04");
    await waitFor(async () => expect(await barisData()).toHaveLength(1));
    expect(screen.getByTestId("jumlah-sesi").textContent).toBe("1 sesi · Kurang Rp 0 · Lebih Rp 2.000");
    await pilihRentang("2026-11-01", "2026-11-30");
    expect(await screen.findByText("Tidak ada sesi kas yang sudah ditutup pada rentang tanggal ini")).toBeTruthy();
    expect(screen.queryByTestId("jumlah-sesi")).toBeNull();
  });

  it("an open session is not listed", async () => {
    const { a } = await siap();
    hari("2026-12-06");
    await aksi(a, "buka_sesi_kas", CV, { modal_awal: 100_000, catatan: null });
    pasang(a);
    await pilihRentang();
    await waitFor(async () => expect(await barisData()).toHaveLength(3));
  });

  it("an invalid range reads nothing and says what to fill in", async () => {
    const { a } = await siap();
    const baca = vi.spyOn(a, "sesiKasTutup");
    pasang(a);
    await pilihRentang();
    await waitFor(async () => expect(await barisData()).toHaveLength(3));
    baca.mockClear();
    fireEvent.change(screen.getByLabelText("Dari"), { target: { value: "2026-12-09" } });
    expect(await screen.findByText("Tanggal Dari harus sebelum atau sama dengan Sampai")).toBeTruthy();
    expect(baca).not.toHaveBeenCalled();
  });

  it("shows a uid as the member's name and falls back to the value itself", async () => {
    const { a } = await siap();
    const ada: SesiKasTutup = {
      sesiKasId: "s-uid", tanggal: "2026-12-06", dibukaOleh: "uid-kasir-1", dibukaPada: "2026-12-06T01:00:00Z", modalAwal: 1, uangSeharusnya: 1, penjualanTunai: 0, pelunasan: 0,
      kasMasuk: 0, kasKeluar: 0, setorBank: 0, pindah: 0, ditutupPada: "2026-12-06T10:00:00Z", ditutupOleh: "uid-tak-dikenal", uangDihitung: 1, selisih: 0, catatanTutup: null, tutupOtomatis: false,
    };
    vi.spyOn(a, "sesiKasTutup").mockResolvedValue([ada]);
    pasang(a);
    await waitFor(async () => expect(await barisData()).toHaveLength(1));
    const r = (await barisData())[0]!;
    await waitFor(() => expect(within(r).getAllByRole("cell")[1]!.textContent).toContain("Sari Kasir"));
    expect(within(r).getAllByRole("cell")[2]!.textContent).toContain("uid-tak-dikenal");
  });
});

describe("the default range", () => {
  it("is the last 30 days in WIB, today included: at 03:00 WIB on 8 Dec (still 7 Dec in UTC) it is 9 Nov to 8 Dec", async () => {
    // 9..30 Nov is 22 days and 1..8 Dec is 8 days: 30 days with both ends
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-07T20:00:00Z"), shouldAdvanceTime: true });
    try {
      const { a } = await siap();
      const baca = vi.spyOn(a, "sesiKasTutup");
      pasang(a);
      expect(((await screen.findByLabelText("Dari")) as HTMLInputElement).value).toBe("2026-11-09");
      expect((screen.getByLabelText("Sampai") as HTMLInputElement).value).toBe("2026-12-08");
      await waitFor(() => expect(baca).toHaveBeenCalledWith(CV, "2026-11-09", "2026-12-08", 100, 0));
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("paging", () => {
  it("'Muat lagi' appends the next page without a repeat; the totals say they are only from the rows loaded while more can be loaded", async () => {
    const { a } = await siap();
    const semua = await a.sesiKasTutup(CV, "2026-12-01", "2026-12-07", 100, 0);
    expect(semua).toHaveLength(3);
    // pages of 100 in the screen: serve 100 rows first (a repeat of the 3, with new ids), then the rest
    const banyak = Array.from({ length: 100 }, (_, i) => ({ ...semua[i % 3]!, sesiKasId: `s-${String(i).padStart(3, "0")}` }));
    const sisa = [{ ...semua[0]!, sesiKasId: "s-099" }, { ...semua[1]!, sesiKasId: "s-100" }];   // s-099 comes twice: it shifted into the next page
    const baca = vi.spyOn(a, "sesiKasTutup").mockImplementation(async (_t, _d, _s, _b, lewati) => (lewati === 0 ? banyak : sisa));
    pasang(a);
    const u = userEvent.setup();
    await waitFor(async () => expect(await barisData()).toHaveLength(100));
    expect(screen.getByTestId("jumlah-sesi").textContent).toMatch(/ · hanya dari baris yang dimuat$/);
    await u.click(screen.getByRole("button", { name: "Muat lagi" }));
    await waitFor(async () => expect(await barisData()).toHaveLength(101));
    expect(baca).toHaveBeenLastCalledWith(CV, expect.any(String), expect.any(String), 100, 100);
    expect(screen.queryByRole("button", { name: "Muat lagi" })).toBeNull();
    expect(screen.getByTestId("jumlah-sesi").textContent).not.toMatch(/hanya dari baris/);
  });
});

describe("the detail", () => {
  it("shows the sums by kind and the drawer rows, and the check line when the rows add up to what the drawer should hold", async () => {
    const { a, id1 } = await siap();
    pasang(a);
    const u = userEvent.setup();
    await pilihRentang();
    await waitFor(async () => expect(await barisData()).toHaveLength(3));
    await u.click(within(screen.getByTestId(`sesi-${id1}`)).getByRole("button", { name: /^Rincian sesi 03-12-2026/ }));
    const d = await screen.findByRole("dialog", { name: "Rincian sesi kas" });
    const jenis = within(d).getByLabelText("Jumlah per jenis").textContent!;
    for (const x of ["Modal awal Rp 500.000", "Penjualan tunai Rp 185.000", "Pelunasan Rp 0", "Kas masuk Rp 20.000", "Kas keluar -Rp 30.000", "Setor bank -Rp 100.000",
      "Seharusnya Rp 575.000", "Dihitung Rp 570.000", "Kurang Rp 5.000"]) expect(jenis).toContain(x);
    // the rows: sale 185.000 (with the nota number), cash in, cash out, deposit
    const rows = await within(d).findAllByRole("row");
    const teks = rows.slice(1).map((r) => within(r).getAllByRole("cell").map((c) => c.textContent));
    expect(teks.map((c) => [c[1], c[2]])).toEqual([["penjualan", "Rp 185.000"], ["kas masuk lain", "Rp 20.000"], ["biaya", "-Rp 30.000"], ["setor bank", "-Rp 100.000"]]);
    expect(teks[0]![5]).toMatch(/^INV-/);
    expect(teks[1]![3]).toBe("tambahan uang receh");
    // 500.000 + 185.000 + 20.000 - 30.000 - 100.000 = 575.000
    const cek = await within(d).findByTestId("cek-sesi");
    expect(cek.textContent).toContain("= Rp 575.000, sama dengan uang seharusnya");
    expect(within(d).queryByText(/Jumlah baris tidak sama/)).toBeNull();
    await u.click(within(d).getByRole("button", { name: "Tutup" }));
    expect(screen.queryByRole("dialog", { name: "Rincian sesi kas" })).toBeNull();
  });

  it("says plainly when the rows read do not add up to the stored expected amount", async () => {
    const { a, id1 } = await siap();
    const asli = a.mutasiSesiKas.bind(a);
    // one row of the drawer is missing from the read (the deposit of 100.000)
    vi.spyOn(a, "mutasiSesiKas").mockImplementation(async (t, s) => (await asli(t, s)).filter((m) => m.jenis !== "setor_bank"));
    pasang(a);
    const u = userEvent.setup();
    await pilihRentang();
    await waitFor(async () => expect(await barisData()).toHaveLength(3));
    await u.click(within(screen.getByTestId(`sesi-${id1}`)).getByRole("button", { name: /^Rincian sesi/ }));
    const d = await screen.findByRole("dialog", { name: "Rincian sesi kas" });
    const cek = await within(d).findByTestId("cek-sesi");
    // 500.000 + 185.000 + 20.000 - 30.000 = 675.000 against 575.000: 100.000 more
    expect(cek.textContent).toContain("Jumlah baris tidak sama dengan uang seharusnya");
    expect(cek.textContent).toContain("Modal awal + baris = Rp 675.000, uang seharusnya Rp 575.000 (beda Rp 100.000)");
    expect(cek.textContent).not.toContain(", sama dengan uang seharusnya");
  });

  it("a session with no drawer rows adds up to its float", async () => {
    const { a, id3 } = await siap();
    pasang(a);
    const u = userEvent.setup();
    await pilihRentang();
    await waitFor(async () => expect(await barisData()).toHaveLength(3));
    await u.click(within(screen.getByTestId(`sesi-${id3}`)).getByRole("button", { name: /^Rincian sesi/ }));
    const d = await screen.findByRole("dialog", { name: "Rincian sesi kas" });
    expect((await within(d).findByTestId("cek-sesi")).textContent).toContain("= Rp 200.000, sama dengan uang seharusnya");
    expect(within(d).getByText("Tidak ada baris laci pada sesi ini")).toBeTruthy();
  });
});

describe("the two stores", () => {
  it("each store lists only its own sessions, and a session of the other store cannot be read under this one", async () => {
    const { a, id1, idT2 } = await siap();
    pasang(a, TOKO2);
    await pilihRentang();
    await waitFor(async () => expect(await barisData()).toHaveLength(1));
    expect(screen.getByTestId("jumlah-sesi").textContent).toBe("1 sesi · Kurang Rp 1.000 · Lebih Rp 0");
    expect(within((await barisData())[0]!).getAllByRole("cell")[4]!.textContent).toBe("Rp 1.000.000");
    expect(screen.getByTestId(`sesi-${idT2}`)).toBeTruthy();
    expect(screen.queryByTestId(`sesi-${id1}`)).toBeNull();
    // the drawer rows of a CV session asked under Toko Dua: nothing
    expect(await a.mutasiSesiKas(TOKO2, id1)).toEqual([]);
    expect(await a.sesiKasTutup(TOKO2, "2026-12-01", "2026-12-07", 100, 0)).toHaveLength(1);
    expect(await a.sesiKasTutup(CV, "2026-12-01", "2026-12-07", 100, 0)).toHaveLength(3);
  });
});

