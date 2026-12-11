// [rev 3.38] (decision 310) A drawer session left open from an earlier day is closed by the next opening of the drawer, NOT COUNTED
// (tutup_otomatis true, uang_dihitung and selisih null, never 0). On the fake backend: the rule itself, the owner's "Sesi kas" wording and totals,
// the "Kas harian" notices (after an opening that closed an old drawer, and the stale-session state with its button), the mapping of an
// answer without the new field, the change-history line and the printed closing summary. Every name and number is invented.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { kunciBaru } from "../src/data/kirim.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { ringkasPerubahan, rentangWib } from "../src/data/log-audit.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { jumlahSesi, keSesiKasTutup } from "../src/data/sesi-kas.ts";
import { KertasRingkasan } from "../src/komponen/Kertas.tsx";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV } from "./bantu.ts";

const H3 = new Date("2026-12-03T03:00:00Z");   // 10:00 WIB
const H4 = new Date("2026-12-04T03:00:00Z");
const H5 = new Date("2026-12-05T03:00:00Z");
const H7 = new Date("2026-12-07T03:00:00Z");

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: H3, shouldAdvanceTime: true }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

/** The device clock and the fake's clock are the same and move together. */
const hari = (d: Date) => vi.setSystemTime(d);
async function dunia(email: string) {
  hari(H3);
  const a = new AdapterPalsu({ sekarang: () => new Date() });
  await a.masuk(email, "sandi123");
  return a;
}
async function aksi(a: AdapterPalsu, nama: string, muatan: Record<string, unknown>) {
  const j = await a.aksiSekali(nama, CV, kunciBaru(), { versi: 1, ...muatan });
  expect(j.ok, JSON.stringify([nama, j.kode, j.rincian])).toBe(true);
  return j;
}
const buka = (a: AdapterPalsu, modal: number) => aksi(a, "buka_sesi_kas", { modal_awal: modal, catatan: null });
type DataBuka = { sesi_kas: { id: string; tanggal: string; modal_awal: number }; sesi_ditutup_otomatis?: { id: string; tanggal: string } };
const dataBuka = (j: { data?: unknown }) => j.data as DataBuka;
const tutupDaftar = (a: AdapterPalsu) => a.sesiKasTutup(CV, "2026-12-01", "2026-12-31", 100, 0);

function pasang(a: AdapterPalsu, jalur: string) {
  localStorage.setItem("pos:perangkat", "PC kasir");
  return render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}

/** 3 Dec: float 500.000, cash in 20.000, bank deposit 100.000 = 420.000 expected; left open. */
async function sesiBasi(email: string) {
  const a = await dunia(email);
  const b = await buka(a, 500_000);
  await aksi(a, "catat_kas_masuk", { jenis: "kas_masuk_lain", jumlah: 20_000, catatan: "tambahan uang receh" });
  await aksi(a, "setor_bank", { jumlah: 100_000, referensi: null, catatan: null });
  return { a, id: dataBuka(b).sesi_kas.id };
}

describe("the fake's buka_sesi_kas closes a session of an earlier day, not counted", () => {
  it("the next day: tutupOtomatis true, uangSeharusnya as a manual close computes it (500.000 + 20.000 - 100.000), counted and difference null", async () => {
    const { a, id } = await sesiBasi("pemilik@contoh.test");
    hari(H4);
    const j = await buka(a, 300_000);
    expect(dataBuka(j).sesi_ditutup_otomatis).toEqual({ id, tanggal: "2026-12-03" });
    expect(dataBuka(j).sesi_kas).toMatchObject({ tanggal: "2026-12-04", modal_awal: 300_000 });
    const [r] = await tutupDaftar(a);
    expect(r).toMatchObject({
      sesiKasId: id, tanggal: "2026-12-03", tutupOtomatis: true, uangSeharusnya: 420_000, uangDihitung: null, selisih: null, catatanTutup: null,
      ditutupPada: H4.toISOString(),
    });
    expect(r!.ditutupOleh).toBeTruthy();
    // today's drawer is the only open one
    const aktif = await a.sesiKasAktif(CV);
    expect(aktif.sesi).toMatchObject({ tanggal: "2026-12-04", modalAwal: 300_000, terbuka: true });
    expect(aktif.sesi!.sesiKasId).not.toBe(id);
    // the closed session cannot be closed again by hand
    const lagi = await a.aksiSekali("tutup_sesi_kas", CV, kunciBaru(), { versi: 1, sesi_kas_id: id, uang_dihitung: 420_000, catatan: null, minta_cetak: false, perangkat: "PC kasir" });
    expect(lagi.kode).toBe("SESI_SUDAH_DITUTUP");
  }, 20_000);

  it("an open session of the same day is still refused, closes nothing, and a plain opening has no such field", async () => {
    const a = await dunia("pemilik@contoh.test");
    const b = await buka(a, 500_000);
    expect(dataBuka(b).sesi_ditutup_otomatis).toBeUndefined();
    expect("sesi_ditutup_otomatis" in dataBuka(b)).toBe(false);
    hari(new Date("2026-12-03T09:00:00Z"));
    const lagi = await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100, catatan: null });
    expect(lagi.kode).toBe("SESI_SUDAH_DIBUKA");
    expect((await a.sesiKasAktif(CV)).sesi!.sesiKasId).toBe(dataBuka(b).sesi_kas.id);
    expect(await tutupDaftar(a)).toEqual([]);
  }, 20_000);

  it("a manual close stays counted: tutupOtomatis false with its figures", async () => {
    const a = await dunia("pemilik@contoh.test");
    const id = dataBuka(await buka(a, 500_000)).sesi_kas.id;
    await aksi(a, "tutup_sesi_kas", { sesi_kas_id: id, uang_dihitung: 490_000, catatan: null, minta_cetak: false, perangkat: "PC kasir" });
    expect((await tutupDaftar(a))[0]).toMatchObject({ tutupOtomatis: false, uangDihitung: 490_000, selisih: -10_000, uangSeharusnya: 500_000 });
  }, 20_000);

  it("the automatic close has an audit row of its own, worded in the change history", async () => {
    const { a } = await sesiBasi("pemilik@contoh.test");
    hari(H4);
    await buka(a, 300_000);
    const r = rentangWib("2026-12-01", "2026-12-31");
    if (!r.ok) throw new Error("range");
    const baris = (await a.logAudit(CV, r.dari, r.sampai, ["sesi_kas"], 100, 0)).filter((x) => (x.sesudah as { tutup_otomatis?: boolean } | null)?.tutup_otomatis === true);
    expect(baris).toHaveLength(1);
    expect(baris[0]).toMatchObject({ aksi: "buka_sesi_kas", tabel: "sesi_kas", sebelum: { ditutup_pada: null } });
    expect(ringkasPerubahan("sesi_kas", baris[0]!.sebelum, baris[0]!.sesudah))
      .toEqual({ jenis: "ringkas", baris: [], teks: "Sesi kas tanggal 03-12-2026 ditutup otomatis, tidak dihitung (uang seharusnya Rp 420.000)" });
  }, 20_000);
});

describe("mapping and figures", () => {
  const dasar = {
    sesiKasId: "s1", tanggal: "2026-12-03", dibukaOleh: "u", dibukaPada: "2026-12-03T03:00:00Z", modalAwal: "500000", uangSeharusnya: "420000", penjualanTunai: 0, pelunasan: 0,
    kasMasuk: 20000, kasKeluar: 0, setorBank: -100000, ditutupPada: "2026-12-04T03:00:00Z", ditutupOleh: "u", uangDihitung: null, selisih: null, catatanTutup: null,
  };
  it("an answer without tutupOtomatis (or null) is a counted session; true is kept; counted and difference stay null, never 0", () => {
    expect(keSesiKasTutup(dasar).tutupOtomatis).toBe(false);
    expect(keSesiKasTutup({ ...dasar, tutupOtomatis: null }).tutupOtomatis).toBe(false);
    expect(keSesiKasTutup({ ...dasar, tutupOtomatis: false }).tutupOtomatis).toBe(false);
    const o = keSesiKasTutup({ ...dasar, tutupOtomatis: true });
    expect(o).toMatchObject({ tutupOtomatis: true, uangSeharusnya: 420_000, uangDihitung: null, selisih: null });
  });
  it("the totals line leaves a not-counted session out of the shortage and the surplus (but counts it as a session)", () => {
    const m = (selisih: number | null, tutupOtomatis = false) => keSesiKasTutup({ ...dasar, selisih, uangDihitung: selisih === null ? null : 1, tutupOtomatis });
    expect(jumlahSesi([m(-5000), m(null, true), m(2000)])).toEqual({ sesi: 3, kurang: 5000, lebih: 2000 });
    // even a stray figure on an automatic row would not be added
    expect(jumlahSesi([m(-9000, true), m(-1000)])).toEqual({ sesi: 2, kurang: 1000, lebih: 0 });
  });
});

describe("Sesi kas of the owner with an automatically closed session", () => {
  /** 3 Dec: float 500.000, counted 490.000 -> Kurang Rp 10.000. 4 Dec: float 300.000 + cash in 20.000 = 320.000, left open; 5 Dec: the opening closes it. */
  async function siap() {
    const a = await dunia("pemilik@contoh.test");
    const id1 = dataBuka(await buka(a, 500_000)).sesi_kas.id;
    hari(new Date("2026-12-03T11:00:00Z"));
    await aksi(a, "tutup_sesi_kas", { sesi_kas_id: id1, uang_dihitung: 490_000, catatan: "uang receh kurang", minta_cetak: false, perangkat: "PC kasir" });
    hari(H4);
    const id2 = dataBuka(await buka(a, 300_000)).sesi_kas.id;
    await aksi(a, "catat_kas_masuk", { jenis: "kas_masuk_lain", jumlah: 20_000, catatan: "tambahan uang receh" });
    hari(H5);
    await buka(a, 100_000);
    hari(H7);
    return { a, id1, id2 };
  }
  const pilihRentang = async () => {
    fireEvent.change(await screen.findByLabelText("Dari"), { target: { value: "2026-12-01" } });
    fireEvent.change(await screen.findByLabelText("Sampai"), { target: { value: "2026-12-07" } });
  };

  it("words the automatic row, keeps the manual row as it was, and leaves it out of the shortage and surplus totals", async () => {
    const { a, id1, id2 } = await siap();
    pasang(a, "/sesi-kas");
    await pilihRentang();
    const auto = await screen.findByTestId(`sesi-${id2}`);
    const manual = screen.getByTestId(`sesi-${id1}`);
    expect(within(auto).getByTestId("tutup-otomatis").textContent).toBe("Ditutup otomatis, tidak dihitung");
    expect(auto.textContent).toContain("Rp 320.000");                       // Seharusnya as usual
    const sel = auto.querySelectorAll("td");
    expect(sel[5]!.textContent).toBe("Tidak dihitung");                      // Dihitung
    expect(sel[6]!.textContent).toBe("Tidak dihitung");                      // Selisih
    expect(sel[6]!.querySelector("[data-keadaan]")!.getAttribute("data-keadaan")).toBe("tidak_dihitung");
    expect(auto.textContent).not.toContain("Rp 0");
    // the manual row: unchanged
    expect(within(manual).queryByTestId("tutup-otomatis")).toBeNull();
    expect(manual.querySelectorAll("td")[5]!.textContent).toBe("Rp 490.000");
    expect(manual.querySelectorAll("td")[6]!.textContent).toBe("Kurang Rp 10.000");
    // 2 sessions listed (today's is open); only the manual shortage is added up
    expect(screen.getByTestId("jumlah-sesi").textContent).toBe("2 sesi · Kurang Rp 10.000 · Lebih Rp 0");
    // "only with a difference" keeps the counted one only
    await userEvent.setup().click(screen.getByLabelText("Hanya yang ada selisih"));
    await waitFor(() => expect(screen.queryByTestId(`sesi-${id2}`)).toBeNull());
    expect(screen.getByTestId(`sesi-${id1}`)).toBeTruthy();
    expect(screen.getByTestId("jumlah-sesi").textContent).toBe("1 sesi · Kurang Rp 10.000 · Lebih Rp 0");
  }, 20_000);

  it("the detail of an automatic row says it was not counted, and its check line still works", async () => {
    const { a, id2 } = await siap();
    const u = userEvent.setup();
    pasang(a, "/sesi-kas");
    await pilihRentang();
    await u.click(within(await screen.findByTestId(`sesi-${id2}`)).getByRole("button", { name: /^Rincian sesi/ }));
    const d = await screen.findByRole("dialog", { name: "Rincian sesi kas" });
    expect(within(d).getByText("Ditutup otomatis, tidak dihitung")).toBeTruthy();
    const jumlah = within(d).getByLabelText("Jumlah per jenis").textContent!;
    expect(jumlah).toContain("Dihitung Tidak dihitung");
    expect(jumlah).toContain("Selisih Tidak dihitung");
    expect(jumlah).toContain("Seharusnya Rp 320.000");
    expect((await within(d).findByTestId("cek-sesi")).textContent).toContain("sama dengan uang seharusnya");
  }, 20_000);
});

describe("Kas harian", () => {
  it("a plain opening still says only Laci dibuka", async () => {
    const u = userEvent.setup();
    const a = await dunia("kasir@contoh.test");
    pasang(a, "/kas");
    await u.type(await screen.findByLabelText("Modal awal (uang di laci)"), "50000");
    await u.click(screen.getByRole("button", { name: "Buka laci" }));
    expect(await screen.findByText("Laci dibuka")).toBeTruthy();
    expect(screen.queryByText(/ditutup otomatis/)).toBeNull();
  }, 20_000);

  it("an opening that closed an old drawer says so, and shows today's drawer", async () => {
    const u = userEvent.setup();
    const { a } = await sesiBasi("kasir@contoh.test");
    hari(H7);
    pasang(a, "/kas");
    const bukaHariIni = await screen.findByRole("button", { name: "Buka laci hari ini" });
    expect(screen.queryByRole("button", { name: "Buka laci" })).toBeNull();
    await u.click(bukaHariIni);
    await u.type(await screen.findByLabelText("Modal awal (uang di laci)"), "300000");
    await u.click(screen.getByRole("button", { name: "Buka laci" }));
    expect(await screen.findByText("Laci dibuka. Laci tanggal 03 Des 2026 ditutup otomatis tanpa dihitung.")).toBeTruthy();
    // today's drawer is shown: the stale notice and its button are gone
    await waitFor(() => expect(screen.getByTestId("uang-seharusnya").textContent).toBe("Rp 300.000"));
    expect(screen.queryByText(/belum ditutup/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Buka laci hari ini" })).toBeNull();
    expect(screen.getByText("07 Des 2026")).toBeTruthy();
  }, 30_000);

  it("an open session of an earlier day: a yellow notice above the card, the card with its buttons, and the button reveals the same form", async () => {
    const u = userEvent.setup();
    const { a, id } = await sesiBasi("kasir@contoh.test");
    hari(H7);
    const buka = vi.spyOn(a, "aksiSekali");
    pasang(a, "/kas");
    const info = await screen.findByText(/^Laci ini dari tanggal 03 Des 2026 dan belum ditutup\./);
    expect(info.textContent).toBe("Laci ini dari tanggal 03 Des 2026 dan belum ditutup. Hitung dan tutup sekarang, atau buka laci hari ini: laci lama akan ditutup otomatis tanpa dihitung.");
    // the card of that day stays, with Tutup laci and the cash buttons
    expect(screen.getByTestId("uang-seharusnya").textContent).toBe("Rp 420.000");
    for (const n of ["Tutup laci", "Kas masuk", "Kas keluar", "Setor bank"]) expect(screen.getByRole("button", { name: n })).toBeTruthy();
    // the form is not shown until asked for
    expect(screen.queryByLabelText("Modal awal (uang di laci)")).toBeNull();
    await u.click(screen.getByRole("button", { name: "Buka laci hari ini" }));
    expect(await screen.findByLabelText("Modal awal (uang di laci)")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Buka laci hari ini" })).toBeNull();
    // the same call as the normal form: buka_sesi_kas with modal_awal and catatan null
    await u.type(screen.getByLabelText("Modal awal (uang di laci)"), "300000");
    await u.click(screen.getByRole("button", { name: "Buka laci" }));
    await screen.findByText(/ditutup otomatis tanpa dihitung/);
    const kirim = buka.mock.calls.filter((c) => c[0] === "buka_sesi_kas").at(-1)!;
    expect(kirim[1]).toBe(CV);
    expect(kirim[3]).toEqual({ versi: 1, modal_awal: 300_000, catatan: null });
    expect((await a.sesiKasAktif(CV)).sesi!.sesiKasId).not.toBe(id);
  }, 30_000);

  it("a drawer of today shows no stale notice and no extra button", async () => {
    const a = await dunia("kasir@contoh.test");
    await buka(a, 500_000);
    pasang(a, "/kas");
    await waitFor(() => expect(screen.getByTestId("uang-seharusnya").textContent).toBe("Rp 500.000"));
    expect(screen.queryByText(/belum ditutup/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Buka laci hari ini" })).toBeNull();
  }, 20_000);

  it("closing the old drawer by hand is still possible from that state (Tutup laci opens its form, not the opening form)", async () => {
    const u = userEvent.setup();
    const { a } = await sesiBasi("kasir@contoh.test");
    hari(H7);
    pasang(a, "/kas");
    await u.click(await screen.findByRole("button", { name: "Tutup laci" }));
    expect(await screen.findByLabelText("Uang dihitung di laci")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Buka laci" })).toBeNull();
  }, 20_000);
});

describe("the printed closing summary", () => {
  it("prints Tidak dihitung for a session that was not counted, never 0; a counted one is as before", () => {
    const { unmount } = render(<KertasRingkasan judul="Tutup kas" r={{ sesi_kas: { uang_seharusnya: 420_000, uang_dihitung: null, selisih: null }, ringkasan: {} }} />);
    const k = screen.getByTestId("kertas-ringkasan");
    const baris = (nama: string) => [...k.querySelectorAll("tr")].find((t) => t.textContent!.startsWith(nama))!.textContent;
    expect(baris("Uang seharusnya")).toBe("Uang seharusnya420.000");
    expect(baris("Uang dihitung")).toBe("Uang dihitungTidak dihitung");
    expect(baris("Selisih")).toBe("SelisihTidak dihitung");
    unmount();
    render(<KertasRingkasan judul="Tutup kas" r={{ sesi_kas: { uang_seharusnya: 420_000, uang_dihitung: 0, selisih: -420_000 }, ringkasan: {} }} />);
    const k2 = screen.getByTestId("kertas-ringkasan");
    expect(k2.textContent).not.toContain("Tidak dihitung");
    expect(k2.textContent).toContain("Uang dihitung0");
  });
});
