// The cash drawer screen of a user who sells in both stores: a summary "Kas per toko" (one card per store with that store's own
// figures, and the sum of the two expected amounts), a button per card that switches the screen to that store, and the other
// store's expected cash on the closing form. Every action stays one store at a time. Every name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";

const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell
const NAMA_CV = "CV Contoh Jaya";
const NAMA_T2 = "Toko Contoh Dua";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB, shouldAdvanceTime: true }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

/** The mixed-cart cash sale of the worked example, saved as the till does: CV 185.000 and Toko Dua 190.000, float 500.000 each. */
async function siap(opsi: { jualan?: boolean; tokoDuaBuka?: boolean } = {}) {
  const a = new AdapterPalsu({ sekarang: () => FEB });
  await a.masuk("kasir@contoh.test", "sandi123");
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  if (opsi.tokoDuaBuka !== false) await a.aksiSekali("buka_sesi_kas", TOKO2, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  if (opsi.jualan !== false) {
    const h = await satuanDari(a, CV, "HPL-0001");
    const c = await satuanDari(a, TOKO2, "CAT-0005");
    const { versi: _v, ...nCv } = muatanTunai(h, "1", 185_000);
    const { versi: _w, ...nT2 } = muatanTunai(c, "2", 190_000);
    const j = await a.aksiSekali("simpan_keranjang", CV, kunciBaru(), { versi: 1, keranjang_id: crypto.randomUUID(), bagian: [{ toko_id: CV, ...nCv }, { toko_id: TOKO2, ...nT2 }] });
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  }
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
function pasang(a: AdapterPalsu) {
  return render(
    <MemoryRouter initialEntries={["/kas"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
const kartu = (nama: string) => screen.findByRole("group", { name: `Kas ${nama}` });
const uangDi = (id: string) => screen.getByTestId(id).textContent;

describe("Kas harian of a user who sells in both stores", () => {
  it("shows one card per store with that store's own figures after a mixed-cart cash sale, and the total of the two expected amounts", async () => {
    const a = await siap();
    const baca = vi.spyOn(a, "sesiKasAktif");
    pasang(a);
    const cv = await kartu(NAMA_CV);
    const t2 = await kartu(NAMA_T2);
    // CV: float 500.000 + its own cash sale 185.000; Toko Dua: float 500.000 + its own 190.000 (nothing of the other store)
    for (const baris of ["Modal awal Rp 500.000", "Penjualan tunai Rp 185.000", "Kas masuk Rp 0", "Kas keluar Rp 0", "Uang seharusnya Rp 685.000"]) expect(cv.textContent).toContain(baris);
    expect(cv.textContent).not.toContain("190.000");
    for (const baris of ["Modal awal Rp 500.000", "Penjualan tunai Rp 190.000", "Kas masuk Rp 0", "Kas keluar Rp 0", "Uang seharusnya Rp 690.000"]) expect(t2.textContent).toContain(baris);
    expect(t2.textContent).not.toContain("185.000");
    expect(cv.textContent).toContain("Dibuka sejak");
    // the total line is the sum: 685.000 + 690.000
    expect(screen.getByText(/Total uang di laci \(dua toko\)/)).toBeTruthy();
    expect(uangDi("total-laci")).toBe("Rp 1.375.000");
    // the screen below is the current store's, as before
    expect(uangDi("uang-seharusnya")).toBe("Rp 685.000");
    // the existing read, once per store; nothing else asked
    expect(baca.mock.calls.map((c) => c[0]).sort()).toEqual([CV, TOKO2]);
  });

  it("a store whose drawer is not open is a card that says so and adds nothing to the total", async () => {
    const a = await siap({ tokoDuaBuka: false, jualan: false });
    pasang(a);
    const t2 = await kartu(NAMA_T2);
    expect(t2.textContent).toContain("Laci belum dibuka hari ini");
    expect(t2.textContent).not.toContain("Modal awal");
    await waitFor(() => expect(uangDi("total-laci")).toBe("Rp 500.000"));
    expect(screen.getByText("Laci yang belum dibuka tidak dihitung.")).toBeTruthy();
  });

  it("a user who sells in one store only sees no summary and the screen as before (one read)", async () => {
    vi.setSystemTime(new Date("2027-01-15T03:00:00Z"));   // Toko Dua starts on 2027-02-01
    const a = new AdapterPalsu({ sekarang: () => new Date("2027-01-15T03:00:00Z") });
    await a.masuk("kasir@contoh.test", "sandi123");
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
    localStorage.setItem("pos:perangkat", "PC kasir");
    const baca = vi.spyOn(a, "sesiKasAktif");
    pasang(a);
    await screen.findByRole("region", { name: "Sesi kas" });
    expect(uangDi("uang-seharusnya")).toBe("Rp 500.000");
    expect(screen.queryByRole("region", { name: "Kas per toko" })).toBeNull();
    expect(screen.queryByText(/Total uang di laci/)).toBeNull();
    expect(baca.mock.calls.map((c) => c[0])).toEqual([CV]);
  });

  it("a store whose drawer the user may not read is left out: no summary and none of its figures", async () => {
    const a = await siap();
    const asli = a.sesiKasAktif.bind(a);
    vi.spyOn(a, "sesiKasAktif").mockImplementation(async (toko) => {
      if (toko === TOKO2) throw new GalatTransport("BUKAN_ANGGOTA (aborted)", "permission-denied", 403);
      return asli(toko);
    });
    pasang(a);
    await screen.findByRole("region", { name: "Sesi kas" });
    expect(screen.queryByRole("region", { name: "Kas per toko" })).toBeNull();
    expect(document.body.textContent).not.toContain("690.000");
    expect(document.body.textContent).not.toContain("190.000");
  });

  it("a reload whose read of this store fails hides the summary: an old card is never added to the other store's fresh one", async () => {
    const a = await siap({ jualan: false });
    const asli = a.sesiKasAktif.bind(a);
    let putus = false;
    vi.spyOn(a, "sesiKasAktif").mockImplementation(async (toko) => {
      if (putus && toko === CV) throw new GalatTransport("network", "unavailable");
      return asli(toko);
    });
    pasang(a);
    expect((await screen.findByTestId("total-laci")).textContent).toContain("1.000.000");
    // another device adds cash in both stores; then this store's read fails on reload
    const sCv = (await asli(CV)).sesi!.sesiKasId;
    const sT2 = (await asli(TOKO2)).sesi!.sesiKasId;
    expect((await a.aksiSekali("catat_kas_masuk", CV, kunciBaru(), { versi: 1, sesi_kas_id: sCv, jenis: "kas_masuk_lain", jumlah: 10_000, catatan: "uji" })).ok).toBe(true);
    expect((await a.aksiSekali("catat_kas_masuk", TOKO2, kunciBaru(), { versi: 1, sesi_kas_id: sT2, jenis: "kas_masuk_lain", jumlah: 20_000, catatan: "uji" })).ok).toBe(true);
    putus = true;
    await userEvent.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Kas per toko" })).toBeNull());
    expect(document.body.textContent).not.toContain("1.020.000");
    // the read works again: the summary is back with both fresh figures
    putus = false;
    await userEvent.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(() => expect(screen.getByTestId("total-laci").textContent).toContain("1.030.000"));
  });

  it("while this store's reload is still in flight the summary is hidden, and a late answer of an older reload never brings old figures back", async () => {
    const a = await siap({ jualan: false });
    const asli = a.sesiKasAktif.bind(a);
    // each read of CV can be held: the test decides when it answers and with what
    let tahan: ((v: "lanjut" | "gagal") => void)[] | null = null;
    vi.spyOn(a, "sesiKasAktif").mockImplementation(async (toko) => {
      if (tahan && toko === CV) {
        const lama = await asli(toko);   // the answer is taken now and delivered later (an old answer)
        const v = await new Promise<"lanjut" | "gagal">((r) => { tahan!.push(r); });
        if (v === "gagal") throw new GalatTransport("network", "unavailable");
        return lama;
      }
      return asli(toko);
    });
    pasang(a);
    await waitFor(() => expect(screen.getByTestId("total-laci").textContent).toContain("1.000.000"));
    const sCv = (await asli(CV)).sesi!.sesiKasId;
    const sT2 = (await asli(TOKO2)).sesi!.sesiKasId;
    // reload 1: CV's read takes the old figures and hangs
    tahan = [];
    await userEvent.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(() => expect(tahan).toHaveLength(1));
    expect((await a.aksiSekali("catat_kas_masuk", CV, kunciBaru(), { versi: 1, sesi_kas_id: sCv, jenis: "kas_masuk_lain", jumlah: 10_000, catatan: "uji" })).ok).toBe(true);
    expect((await a.aksiSekali("catat_kas_masuk", TOKO2, kunciBaru(), { versi: 1, sesi_kas_id: sT2, jenis: "kas_masuk_lain", jumlah: 20_000, catatan: "uji" })).ok).toBe(true);
    // in flight: no summary (never the old CV card next to a fresh Toko Dua one)
    await waitFor(() => expect(screen.queryByRole("region", { name: "Kas per toko" })).toBeNull());
    // reload 2 fails for CV; then reload 1's old answer lands late
    await userEvent.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(() => expect(tahan).toHaveLength(2));
    tahan[1]!("gagal");
    await screen.findByText(/Tidak ada koneksi|koneksi/i);
    tahan[0]!("lanjut");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("region", { name: "Kas per toko" })).toBeNull();
    expect(document.body.textContent).not.toContain("1.020.000");
    // a clean reload shows both fresh figures
    tahan = null;
    await userEvent.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(() => expect(screen.getByTestId("total-laci").textContent).toContain("1.030.000"));
  });

  it("the card's button switches the screen to that store; closing there closes that store's session only, with its own counted amount, the other stays open and unchanged", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const sesiT2 = (await a.sesiKasAktif(TOKO2)).sesi!.sesiKasId;
    pasang(a);
    await kartu(NAMA_T2);
    expect((screen.getByRole("combobox", { name: "Toko" }) as HTMLSelectElement).selectedOptions[0]!.textContent).toContain("CV");
    // the current store's card has no switch button
    expect(screen.queryByRole("button", { name: `Buka kas ${NAMA_CV}` })).toBeNull();
    await u.click(screen.getByRole("button", { name: `Buka kas ${NAMA_T2}` }));
    await waitFor(() => expect(uangDi("uang-seharusnya")).toBe("Rp 690.000"));
    expect(screen.queryByRole("button", { name: `Buka kas ${NAMA_T2}` })).toBeNull();
    expect(screen.getByRole("button", { name: `Buka kas ${NAMA_CV}` })).toBeTruthy();
    // close Toko Dua with 689.000 counted; the form shows the other store's expected cash (CV 685.000), nothing filled in
    await u.click(screen.getByRole("button", { name: "Tutup laci" }));
    const dihitung = screen.getByLabelText("Uang dihitung di laci") as HTMLInputElement;
    expect(dihitung.value).toBe("");
    expect(screen.getByTestId("uang-toko-lain").textContent).toBe(`Uang toko lain yang seharusnya ada: Rp 685.000 (${NAMA_CV})`);
    await u.type(dihitung, "689000");
    expect(screen.getByText(/Selisih/).textContent).toBe("Selisih: -Rp 1.000");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await screen.findByTestId("kertas-ringkasan");
    const tutup = log(a, "tutup_sesi_kas");
    expect(tutup).toHaveLength(1);
    expect(tutup[0]!.muatan).toMatchObject({ sesi_kas_id: sesiT2, uang_dihitung: 689_000 });
    // CV's session: still open, the same figures
    expect((await a.sesiKasAktif(TOKO2)).sesi).toBeNull();
    expect((await a.sesiKasAktif(CV)).sesi).toMatchObject({ modalAwal: 500_000, penjualanTunai: 185_000, uangSeharusnya: 685_000 });
  }, 30_000);

  it("the closing form of the first store shows the second store's expected cash (690.000), and the form of a store alone shows none", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await kartu(NAMA_CV);
    await u.click(screen.getByRole("button", { name: "Tutup laci" }));
    expect((await screen.findByTestId("uang-toko-lain")).textContent).toBe(`Uang toko lain yang seharusnya ada: Rp 690.000 (${NAMA_T2})`);
    // other forms do not carry it
    await u.click(screen.getByRole("button", { name: "Batal" }));
    await u.click(screen.getByRole("button", { name: "Kas masuk" }));
    expect(screen.queryByTestId("uang-toko-lain")).toBeNull();
    expect(within(screen.getByRole("region", { name: "Sesi kas" })).queryByText(/Uang toko lain/)).toBeNull();
  }, 30_000);

  it("the switch buttons are off while an entry is open (the top bar's rule), so a half-made entry never moves to the other store", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const asli = a.aksiSekali.bind(a);
    // the answer of the first cash-in is lost: its entry is frozen and the store stays locked
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "catat_kas_masuk") throw new GalatTransport("Failed to fetch");
      return asli(ak, toko, kunci, muatan);
    });
    pasang(a);
    await kartu(NAMA_T2);
    await u.click(screen.getByRole("button", { name: "Kas masuk" }));
    await u.type(screen.getByLabelText("Jumlah"), "10000");
    await u.type(screen.getByLabelText("Catatan kas"), "tambah receh");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 25_000 });
    expect(screen.getByRole("button", { name: `Buka kas ${NAMA_T2}` }).matches(":disabled")).toBe(true);
  }, 60_000);
});
