// [rev 3.45] (decision 325) Kas harian and the owner's money: the "Uang pemilik" form (Setoran modal, Terima pinjaman, Bayar pinjaman, Setor pajak),
// Kas masuk with its source (and the place for the pemilik), Kas keluar lain with "Utang lama", the drawer list grouping the six new kinds, and
// one request key for each entry. Every name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PESAN_KODE } from "@pos/kontrak";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG } from "./bantu.ts";

type M = Record<string, unknown>;
afterEach(() => vi.restoreAllMocks());

const aksi = (a: AdapterPalsu, nama: string, m: M) => a.aksiSekali(nama, CV, kunciBaru(), { versi: 1, ...m });
async function siap(email = "pemilik@contoh.test", sebelum?: (a: AdapterPalsu) => Promise<void>) {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk(email, "sandi123");
  await aksi(a, "buka_sesi_kas", { modal_awal: 100_000 });
  await sebelum?.(a);
  localStorage.setItem("pos:perangkat", "PC kasir");
  render(
    <MemoryRouter initialEntries={["/kas"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  const kas = (await screen.findByTestId("uang-seharusnya")).textContent;
  if (!sebelum) expect(kas).toContain("100.000");
  return a;
}
const log = (a: AdapterPalsu, nama: string) => a.log.filter((l) => l.aksi === nama);
const uangSeharusnya = () => screen.getByTestId("uang-seharusnya").textContent;
const pinjaman = async (a: AdapterPalsu, p: M = {}) =>
  (((await aksi(a, "simpan_pinjaman", { pinjaman: { id: null, pemberi: "Bank Contoh", tanggal: "2026-06-01", saldo_awal: 5_000_000, ...p } })).data as { pinjaman: { id: string } }).pinjaman.id);
const kartuPemilik = () => within(screen.getByRole("region", { name: "Uang pemilik" }));

describe("Uang pemilik", () => {
  it("only the pemilik has the form; a kasir has neither it nor the place choice of Kas masuk", async () => {
    const u = userEvent.setup();
    await siap("kasir@contoh.test");
    expect(screen.queryByRole("region", { name: "Uang pemilik" })).toBeNull();
    await u.click(screen.getByRole("button", { name: "Kas masuk" }));
    expect(screen.getByLabelText("Sumber kas masuk")).toBeTruthy();
    expect(screen.queryByLabelText("Tempat kas masuk")).toBeNull();
  });

  it("Setoran modal on the drawer: the right payload, and the cash and the list follow", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await u.click(kartuPemilik().getByRole("button", { name: "Setoran modal" }));
    await u.type(screen.getByLabelText("Jumlah"), "2000000");
    await u.type(screen.getByLabelText("Catatan uang pemilik"), "Tambah modal");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Uang pemilik dicatat")).toBeTruthy();
    expect(log(a, "catat_uang_pemilik")[0]!.muatan).toEqual({ versi: 1, jenis: "setoran_modal", tempat: "laci", jumlah: 2_000_000, catatan: "Tambah modal" });
    await waitFor(() => expect(uangSeharusnya()).toContain("2.100.000"));
    // the row is in the drawer list as money in, with its words
    const baris = (await screen.findByText("Tambah modal")).closest("tr")!;
    expect(baris.textContent).toContain("Setoran modal");
    expect(baris.querySelector(".ds-masuk")).toBeTruthy();
  });

  it("on the bank account the drawer does not change", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await u.click(kartuPemilik().getByRole("button", { name: "Setoran modal" }));
    await u.selectOptions(screen.getByLabelText("Tempat uang"), "rekening");
    await u.type(screen.getByLabelText("Jumlah"), "50000000");
    await u.type(screen.getByLabelText("Catatan uang pemilik"), "Modal ke bank");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Uang pemilik dicatat")).toBeTruthy();
    expect(log(a, "catat_uang_pemilik")[0]!.muatan).toMatchObject({ tempat: "rekening", jumlah: 50_000_000 });
    expect(uangSeharusnya()).toContain("100.000");
    expect(screen.queryByText("Modal ke bank")).toBeNull();
  });

  it("Terima pinjaman and Bayar pinjaman pick a loan; a repayment above the balance shows its message, a correct one goes under the same key", async () => {
    const u = userEvent.setup();
    let id = "";
    const a = await siap(undefined, async (x) => { id = await pinjaman(x, { saldo_awal: 1000 }); });
    await u.click(kartuPemilik().getByRole("button", { name: "Terima pinjaman" }));
    expect(await screen.findByRole("option", { name: "Bank Contoh (sisa Rp 1.000)" })).toBeTruthy();
    await u.selectOptions(screen.getByLabelText("Pinjaman"), id);
    await u.type(screen.getByLabelText("Jumlah"), "4000");
    await u.type(screen.getByLabelText("Catatan uang pemilik"), "Tambahan pinjaman");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Uang pemilik dicatat")).toBeTruthy();
    expect(log(a, "catat_uang_pemilik")[0]!.muatan).toEqual({ versi: 1, jenis: "terima_pinjaman", tempat: "laci", jumlah: 4000, catatan: "Tambahan pinjaman", pinjaman_id: id });
    await waitFor(() => expect(uangSeharusnya()).toContain("104.000"));
    // the balance is now 5,000
    await u.click(kartuPemilik().getByRole("button", { name: "Bayar pinjaman" }));
    await u.selectOptions(await screen.findByLabelText("Pinjaman"), id);
    await u.type(screen.getByLabelText("Jumlah"), "6000");
    await u.type(screen.getByLabelText("Catatan uang pemilik"), "Cicilan");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText(PESAN_KODE.PINJAMAN_LEBIH_BAYAR!)).toBeTruthy();
    await u.clear(screen.getByLabelText("Jumlah"));
    await u.type(screen.getByLabelText("Jumlah"), "5000");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Uang pemilik dicatat")).toBeTruthy();
    const bayar = log(a, "catat_uang_pemilik").filter((l) => l.muatan.jenis === "bayar_pinjaman");
    expect(bayar).toHaveLength(2);
    expect(new Set(bayar.map((l) => l.kunci)).size).toBe(1);
    expect(bayar[1]!.muatan).toMatchObject({ jumlah: 5000, pinjaman_id: id });
    await waitFor(() => expect(uangSeharusnya()).toContain("99.000"));
    expect((await a.daftarPinjaman(CV))[0]!.sisa).toBe(0);
  });

  it("without a loan the form says where to add one, and nothing is sent without a choice", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await u.click(kartuPemilik().getByRole("button", { name: "Bayar pinjaman" }));
    expect(await screen.findByText(/Belum ada pinjaman yang bisa dipilih/)).toBeTruthy();
    await u.type(screen.getByLabelText("Jumlah"), "1000");
    await u.type(screen.getByLabelText("Catatan uang pemilik"), "Cicilan");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Pilih pinjamannya.")).toBeTruthy();
    expect(log(a, "catat_uang_pemilik")).toHaveLength(0);
  });

  it("Setor pajak sends the tax and its month, and only those", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await u.click(kartuPemilik().getByRole("button", { name: "Setor pajak" }));
    await u.selectOptions(screen.getByLabelText("Jenis pajak"), "pph25");
    await u.type(screen.getByLabelText("Jumlah"), "750000");
    await u.type(screen.getByLabelText("Catatan uang pemilik"), "Angsuran PPh 25");
    await u.type(screen.getByLabelText("Masa pajak"), "2027-13");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText(/Isi masa pajak/)).toBeTruthy();
    expect(log(a, "catat_uang_pemilik")).toHaveLength(0);
    await u.clear(screen.getByLabelText("Masa pajak"));
    await u.type(screen.getByLabelText("Masa pajak"), "2026-11");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Uang pemilik dicatat")).toBeTruthy();
    expect(log(a, "catat_uang_pemilik")[0]!.muatan).toEqual({ versi: 1, jenis: "setor_pajak", tempat: "laci", jumlah: 750_000, catatan: "Angsuran PPh 25", jenis_pajak: "pph25", masa: "2026-11" });
    await waitFor(() => expect(uangSeharusnya()).toContain("650.000"));   // the drawer is only the sum: the database does not stop a negative one
  });
});

describe("Kas masuk and Kas keluar lain", () => {
  it("Kas masuk: the pemilik picks the source and the place; the payload names both", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await u.click(screen.getByRole("button", { name: "Kas masuk" }));
    await u.selectOptions(screen.getByLabelText("Sumber kas masuk"), "bunga_bank");
    await u.selectOptions(screen.getByLabelText("Tempat kas masuk"), "rekening");
    await u.type(screen.getByLabelText("Jumlah"), "12000");
    await u.type(screen.getByLabelText("Catatan kas"), "Bunga bulan ini");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Kas masuk dicatat")).toBeTruthy();
    expect(log(a, "catat_kas_masuk")[0]!.muatan).toEqual({ versi: 1, jenis: "kas_masuk_lain", jumlah: 12_000, catatan: "Bunga bulan ini", sumber: "bunga_bank", tempat: "rekening" });
    expect(uangSeharusnya()).toContain("100.000");
  });
  it("Kas masuk of a kasir carries the source only (never the place)", async () => {
    const u = userEvent.setup();
    const a = await siap("kasir@contoh.test");
    await u.click(screen.getByRole("button", { name: "Kas masuk" }));
    await u.selectOptions(screen.getByLabelText("Sumber kas masuk"), "klaim");
    await u.type(screen.getByLabelText("Jumlah"), "5000");
    await u.type(screen.getByLabelText("Catatan kas"), "Klaim uji");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Kas masuk dicatat")).toBeTruthy();
    expect(log(a, "catat_kas_masuk")[0]!.muatan).toEqual({ versi: 1, jenis: "kas_masuk_lain", jumlah: 5000, catatan: "Klaim uji", sumber: "klaim" });
  });
  it("Kas keluar lain has the Utang lama choice (not other kinds); it needs a note of 5 characters and goes in the payload", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await u.click(screen.getByRole("button", { name: "Kas keluar" }));
    expect(screen.queryByLabelText("Utang lama")).toBeNull();
    await u.selectOptions(screen.getByLabelText("Jenis kas keluar"), "kas_keluar_lain");
    await u.selectOptions(screen.getByLabelText("Utang lama"), "Utang lain sebelum mulai jual");
    await u.type(screen.getByLabelText("Jumlah"), "20000");
    await u.type(screen.getByLabelText("Catatan kas"), "Lama");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Catatan minimal 5 karakter untuk utang lama.")).toBeTruthy();
    expect(log(a, "catat_kas_keluar")).toHaveLength(0);
    await u.type(screen.getByLabelText("Catatan kas"), " listrik");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Kas keluar dicatat")).toBeTruthy();
    expect(log(a, "catat_kas_keluar")[0]!.muatan).toEqual({ versi: 1, jenis: "kas_keluar_lain", jumlah: 20_000, catatan: "Lama listrik", persetujuan_id: null, utang_lama: true });
    await waitFor(() => expect(uangSeharusnya()).toContain("80.000"));
  });
  it("the note of an utang lama counts characters, not UTF-16 units: three emoji are refused on the screen", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await u.click(screen.getByRole("button", { name: "Kas keluar" }));
    await u.selectOptions(screen.getByLabelText("Jenis kas keluar"), "kas_keluar_lain");
    await u.selectOptions(screen.getByLabelText("Utang lama"), "Utang lain sebelum mulai jual");
    await u.type(screen.getByLabelText("Jumlah"), "20000");
    await u.type(screen.getByLabelText("Catatan kas"), "\u{1F600}\u{1F600}\u{1F600}");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Catatan minimal 5 karakter untuk utang lama.")).toBeTruthy();
    expect(log(a, "catat_kas_keluar")).toHaveLength(0);
  });
  it("an ordinary Kas keluar still carries no utang_lama", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await u.click(screen.getByRole("button", { name: "Kas keluar" }));
    await u.type(screen.getByLabelText("Jumlah"), "10000");
    await u.type(screen.getByLabelText("Catatan kas"), "Parkir");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Kas keluar dicatat")).toBeTruthy();
    expect(log(a, "catat_kas_keluar")[0]!.muatan).toEqual({ versi: 1, jenis: "biaya", jumlah: 10_000, catatan: "Parkir", persetujuan_id: null });
  });
});

describe("the drawer list", () => {
  it("groups setoran modal, terima pinjaman and jual aset as Masuk and bayar pinjaman, beli aset and setor pajak as Keluar, each with its words", async () => {
    const u = userEvent.setup();
    await siap(undefined, async (x) => {
      const p = await pinjaman(x);
      const baru = async (nama: string, m: M) => { const j = await aksi(x, nama, m); expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true); return j; };
      await baru("catat_uang_pemilik", { jenis: "setoran_modal", tempat: "laci", jumlah: 100, catatan: "Catatan setoran" });
      await baru("catat_uang_pemilik", { jenis: "terima_pinjaman", tempat: "laci", jumlah: 200, catatan: "Catatan terima", pinjaman_id: p });
      const as = (await baru("simpan_aset_tetap", { aset_tetap: { id: null, nama: "Rak Besi Uji", tanggal_perolehan: "2026-12-07", harga_perolehan: 1000, kelompok_fiskal: "1", umur_komersial_bulan: 48, metode_fiskal: "garis_lurus" },
        bayar: { tempat: "laci", jumlah: 1000, catatan: "Catatan beli" } })).data as { aset_tetap: { id: string } };
      await baru("lepas_aset_tetap", { aset_tetap_id: as.aset_tetap.id, harga_jual: 400, tempat: "laci", catatan: "Catatan jual" });
      await baru("catat_uang_pemilik", { jenis: "bayar_pinjaman", tempat: "laci", jumlah: 30, catatan: "Catatan bayar", pinjaman_id: p });
      await baru("catat_uang_pemilik", { jenis: "setor_pajak", tempat: "laci", jumlah: 7, catatan: "Catatan pajak", jenis_pajak: "ppn", masa: "2026-11" });
    });
    const baris = (catatan: string) => screen.getByText(catatan).closest("tr")!;
    const kata: [string, string, boolean][] = [["Catatan setoran", "Setoran modal", true], ["Catatan terima", "Terima pinjaman", true], ["Catatan jual", "Jual aset", true],
      ["Catatan bayar", "Bayar pinjaman", false], ["Catatan beli", "Beli aset", false], ["Catatan pajak", "Setor pajak", false]];
    for (const [c, nama, masuk] of kata) {
      const r = baris(c);
      expect(r.textContent, c).toContain(nama);
      expect(!!r.querySelector(".ds-masuk"), c).toBe(masuk);
      expect(!!r.querySelector(".ds-keluar"), c).toBe(!masuk);
    }
    // the quick filters: Masuk holds the three money-in rows only
    const chip = (n: RegExp) => within(screen.getByRole("group", { name: "Saring jenis mutasi" })).getByRole("button", { name: n });
    await u.click(chip(/^Masuk/));
    for (const [c, , masuk] of kata) expect(!!screen.queryByText(c), c).toBe(masuk);
    await u.click(chip(/^Masuk/));
    await u.click(chip(/^Keluar/));
    for (const [c, , masuk] of kata) expect(!!screen.queryByText(c), c).toBe(!masuk);
    await u.click(chip(/^Keluar/));
    // 100,000 + 100 + 200 − 1,000 + 400 − 30 − 7
    expect(uangSeharusnya()).toContain("99.663");
  });
});

describe("one key per entry", () => {
  it("an owner entry whose answer was lost is frozen; Kirim ulang sends the same key and payload and the money lands once", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const asli = a.aksiSekali.bind(a);
    const kontrol = { putus: true };
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "catat_uang_pemilik" || !kontrol.putus) return asli(ak, toko, kunci, muatan);
      await asli(ak, toko, kunci, muatan);
      throw new GalatTransport("Failed to fetch");
    });
    await u.click(kartuPemilik().getByRole("button", { name: "Setoran modal" }));
    await u.type(screen.getByLabelText("Jumlah"), "5000");
    await u.type(screen.getByLabelText("Catatan uang pemilik"), "Modal uji");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText(/Pengiriman belum pasti/, undefined, { timeout: 15_000 })).toBeTruthy();
    expect((screen.getByLabelText("Catatan uang pemilik") as HTMLInputElement).disabled).toBe(true);
    for (const n of ["Setoran modal", "Terima pinjaman", "Bayar pinjaman", "Setor pajak", "Kas masuk", "Kas keluar"]) expect((screen.getByRole("button", { name: n }) as HTMLButtonElement).disabled, n).toBe(true);
    kontrol.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText("Uang pemilik dicatat")).toBeTruthy();
    const kirim = log(a, "catat_uang_pemilik");
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect(new Set(kirim.map((x) => JSON.stringify(x.muatan))).size).toBe(1);
    await waitFor(() => expect(uangSeharusnya()).toContain("105.000"));
    // the key ended at ok: the next entry is a new request
    await u.click(kartuPemilik().getByRole("button", { name: "Setoran modal" }));
    await u.type(screen.getByLabelText("Jumlah"), "1000");
    await u.type(screen.getByLabelText("Catatan uang pemilik"), "Modal dua");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(uangSeharusnya()).toContain("106.000"));
    expect(new Set(log(a, "catat_uang_pemilik").map((x) => x.kunci)).size).toBe(2);
  }, 30_000);
});
