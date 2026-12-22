// [rev 3.52] (decisions 383-388) The project and the commission recipient on the Kasir screen (phase K3a): choose or create a project,
// the project's tukang becomes the recipient, the commission is computed with hitungKomisi (never typed), shown to the cashier and
// sent with the sale; the database's KOMISI_BERUBAH figure is taken; a Koreksi starts from the old nota's project and recipient; a
// two-store cart carries its own commission per store; nothing of it is printed. Every name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { hitungKomisi } from "@pos/hitung";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { notaUntukCetak } from "../src/data/cetak.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { keranjangKosong, komisiKeranjang, muatanKeranjang, muatanNota, sidikKomisi, tambahBaris } from "../src/data/keranjang.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2, hargaManual, muatanTunai, satuanDari } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell
const ANDI = "0c0f0000-0000-4000-8000-c00000000001";   // "Pak Andi Tukang": tier tukang in CV, no terms in Toko Dua
const PROYEK_NAMA = "Rumah Contoh Adib";
const PEMILIK_RUMAH = "Pak Adib Contoh";
const PKP_CV = { pkp: true, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 1200, dpp_pembilang: 11, dpp_penyebut: 12 } as const;

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

async function siap(email = "kasir@contoh.test", toko: string[] = [CV]) {
  const a = new AdapterPalsu({ sekarang: () => FEB });
  await a.masuk(email, "sandi123");
  for (const t of toko) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
/** The owner's choice "komisi_selisih_penuh" on in CV: the commission is the whole price difference, so a kasir who cannot read the tax settings still agrees with the database. */
const penuh = (a: AdapterPalsu) => { a.beli.pajak[CV]![0]!.komisiSelisihPenuh = true; };
function pasang(a: AdapterPalsu, awal = "/kasir") {
  return render(
    <MemoryRouter initialEntries={[awal]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
const rp = (n: number) => `Rp ${String(n).replace(/\B(?=(\d{3})+$)/g, ".")}`;
/** The tukang price of HPL-0001 in the backend (the fake's store; the till's own copy is the catalogue it read). */
const hargaHpl = (a: AdapterPalsu) => (a as unknown as { barang: { kode: string; satuan: { harga: Record<string, number> }[] }[] }).barang.find((b) => b.kode === "HPL-0001")!.satuan[0]!.harga;
/** The commission of one sheet of HPL-0001 sold at 185.000 against the tukang price `dasar`, in the PKP store without the switch. */
const komisiPkp = (dasar: number) => hitungKomisi({ pajak: PKP_CV, selisih_penuh: false, baris: [{ jumlah: 185_000, qty: "1", harga_dasar: dasar }] }).komisi;

async function proyekDi(a: AdapterPalsu, nama = PROYEK_NAMA, tukang = ANDI) {
  const j = await a.aksiSekali("simpan_proyek", CV, kunciBaru(), { versi: 1, proyek: { nama, tukang_id: tukang, pemilik_rumah: PEMILIK_RUMAH } });
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return (j.data as { proyek: { id: string } }).proyek.id;
}

async function tambah(u: U, kode: string, nama: RegExp, baris: number) {
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  await u.clear(cari);
  await u.type(cari, kode);
  await screen.findByRole("option", { name: nama });
  await u.keyboard("{Enter}");
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(baris));
}
const hpl = (u: U, baris = 1) => tambah(u, "HPL-0001", /HPL Putih/, baris);
const cat = (u: U, baris = 2) => tambah(u, "CAT-0005", /Cat Tembok/, baris);
const proses = (u: U) => u.click(screen.getByRole("button", { name: "Proses (F9)" }));
const teksKomisi = () => screen.getByTestId("proyek-komisi").textContent ?? "";

/** [rev 3.54] (decision 410) the amount is behind "Lihat". */
const lihat = async (u: U) => u.click(await screen.findByRole("button", { name: "Lihat" }));
/** "Proyek" -> the project by its name -> the dialog closes; then the amount is shown ("Lihat", unless it is already). */
async function pilihProyek(u: U, nama = PROYEK_NAMA) {
  await u.click(screen.getByRole("button", { name: /^(Ganti p|P)royek$/ }));
  const d = await screen.findByRole("dialog", { name: "Pilih proyek" });
  await u.click(await within(d).findByRole("button", { name: new RegExp(nama) }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Pilih proyek" })).toBeNull());
  if (!screen.queryByRole("button", { name: "Sembunyikan" })) await lihat(u);
}
/** The buyer of the cart (the customer picker): the customer whose name is searched. */
async function pilihPembeli(u: U, cari: string, nama: RegExp) {
  await u.click(screen.getByRole("button", { name: "Ganti" }));
  await u.type(await screen.findByRole("textbox", { name: "Cari pelanggan" }), cari);
  await u.click(await screen.findByRole("button", { name: nama }));
  await waitFor(() => expect(screen.queryByRole("textbox", { name: "Cari pelanggan" })).toBeNull());
}

describe("the pickers", () => {
  it("choosing a project makes its tukang the recipient; the recipient can then only be him or none", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await proyekDi(a);
    pasang(a);
    await hpl(u);
    expect(screen.getByRole("button", { name: "Proyek" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tukang" })).toBeTruthy();
    // the list shows the name, the tukang and the house owner
    await u.click(screen.getByRole("button", { name: "Proyek" }));
    const d = await screen.findByRole("dialog", { name: "Pilih proyek" });
    const pilihan = await within(d).findByRole("button", { name: new RegExp(PROYEK_NAMA) });
    expect(pilihan.textContent).toContain("Pak Andi Tukang");
    expect(pilihan.textContent).toContain(PEMILIK_RUMAH);
    expect(within(d).queryByRole("button", { name: "Tanpa proyek" })).toBeNull();
    await u.click(pilihan);
    await waitFor(() => expect(screen.getByTestId("proyek").textContent).toBe(PROYEK_NAMA));
    expect(screen.getByTestId("komisi-untuk").textContent).toBe("Pak Andi Tukang");
    // with a project the recipient cannot be changed to someone else: only "Tanpa tukang"
    expect(screen.queryByRole("button", { name: "Ganti tukang" })).toBeNull();
    await u.click(screen.getByRole("button", { name: "Tanpa tukang" }));
    expect(screen.queryByTestId("komisi-untuk")).toBeNull();
    // "Tukang" offers only the project's tukang
    await u.click(screen.getByRole("button", { name: "Tukang" }));
    const p = await screen.findByRole("dialog", { name: "Pilih tukang" });
    expect(within(p).queryByRole("textbox")).toBeNull();
    await u.click(await within(p).findByRole("button", { name: /Pak Andi Tukang/ }));
    await waitFor(() => expect(screen.getByTestId("komisi-untuk").textContent).toBe("Pak Andi Tukang"));
    // "Tanpa proyek" takes the project off and keeps the recipient, who may now be changed
    await u.click(screen.getByRole("button", { name: "Ganti proyek" }));
    await u.click(await screen.findByRole("button", { name: "Tanpa proyek" }));
    await waitFor(() => expect(screen.queryByTestId("proyek")).toBeNull());
    expect(screen.getByTestId("komisi-untuk").textContent).toBe("Pak Andi Tukang");
    expect(screen.getByRole("button", { name: "Ganti tukang" })).toBeTruthy();
  });

  it("without a project, any registered customer may receive the commission (never Umum; those who accept commission first)", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await u.click(screen.getByRole("button", { name: "Tukang" }));
    const d = await screen.findByRole("dialog", { name: "Pilih tukang" });
    await within(d).findByRole("button", { name: /Pak Andi Tukang/ });
    const nama = within(d).getAllByRole("button").map((b) => b.textContent ?? "");
    expect(nama.some((n) => n.startsWith("Umum"))).toBe(false);
    // Pak Andi accepts commission (terima_komisi): he is first although "CV Contoh Interior" sorts before him
    expect(nama.findIndex((n) => n.startsWith("Pak Andi"))).toBeLessThan(nama.findIndex((n) => n.startsWith("CV Contoh Interior")));
    await u.click(within(d).getByRole("button", { name: /CV Contoh Interior/ }));
    await waitFor(() => expect(screen.getByTestId("komisi-untuk").textContent).toBe("CV Contoh Interior"));
  });

  it("\"Proyek baru\" creates the project (the tukang pre-filled with the cart's customer) and selects it", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await pilihPembeli(u, "Andi", /Pak Andi Tukang/);
    await u.click(screen.getByRole("button", { name: "Proyek" }));
    await u.click(await screen.findByRole("button", { name: "Proyek baru" }));
    const d = await screen.findByRole("dialog", { name: "Proyek baru" });
    expect(within(d).getByTestId("tukang-proyek").textContent).toBe("Pak Andi Tukang");
    // the name is required
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    expect(await within(d).findByText("Isi nama proyek")).toBeTruthy();
    expect(log(a, "simpan_proyek")).toHaveLength(0);
    await u.type(within(d).getByRole("textbox", { name: "Nama proyek" }), PROYEK_NAMA);
    await u.type(within(d).getByRole("textbox", { name: "Pemilik rumah" }), PEMILIK_RUMAH);
    await u.type(within(d).getByRole("textbox", { name: "Alamat" }), "Jl. Contoh 5");
    await u.type(within(d).getByRole("textbox", { name: "Catatan" }), "dapur");
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(screen.getByTestId("proyek").textContent).toBe(PROYEK_NAMA));
    expect(screen.getByTestId("komisi-untuk").textContent).toBe("Pak Andi Tukang");
    expect(screen.queryByRole("dialog")).toBeNull();
    const kirim = log(a, "simpan_proyek");
    expect(kirim).toHaveLength(1);
    expect(kirim[0]!.muatan).toEqual({ versi: 1, proyek: { nama: PROYEK_NAMA, tukang_id: ANDI, pemilik_rumah: PEMILIK_RUMAH, alamat: "Jl. Contoh 5", catatan: "dapur" } });
    const daftar = await a.daftarProyek(CV, "", 10, 0);
    expect(daftar).toHaveLength(1);
    expect(daftar[0]).toMatchObject({ nama: PROYEK_NAMA, tukangId: ANDI, tukangNama: "Pak Andi Tukang", pemilikRumah: PEMILIK_RUMAH });
  });

  it("a name the tukang already has is refused with the app's refusal display, and the form stays; Umum is never a tukang", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await proyekDi(a);
    pasang(a);
    await hpl(u);
    await u.click(screen.getByRole("button", { name: "Proyek" }));
    await u.click(await screen.findByRole("button", { name: "Proyek baru" }));
    const d = await screen.findByRole("dialog", { name: "Proyek baru" });
    // no customer yet (Umum): the tukang is searched, and Umum is not offered
    await u.type(within(d).getByRole("textbox", { name: "Nama proyek" }), `  ${PROYEK_NAMA.toUpperCase()} `);
    await u.click(within(d).getByRole("textbox", { name: "Tukang" }));
    await within(d).findByRole("button", { name: /Pak Andi Tukang/ });
    expect(within(d).queryByRole("button", { name: /Umum/ })).toBeNull();
    await u.click(within(d).getByRole("button", { name: /Pak Andi Tukang/ }));
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    const galat = await within(d).findByRole("alert");
    expect(galat.textContent).toContain("Tukang ini sudah punya proyek dengan nama itu.");
    expect(galat.textContent).toContain("PROYEK_SUDAH_ADA");
    expect(screen.getByRole("dialog", { name: "Proyek baru" })).toBeTruthy();
    expect(await a.daftarProyek(CV, "", 10, 0)).toHaveLength(1);
    expect(screen.queryByTestId("proyek")).toBeNull();
  });
});

describe("the computed commission", () => {
  it("a buyer at Standar and a recipient at tier tukang: the commission is the price difference, shown, sent and saved with the project", async () => {
    const u = userEvent.setup();
    const a = await siap();
    penuh(a);
    const proyekId = await proyekDi(a);
    pasang(a);
    await hpl(u);
    await pilihProyek(u);
    // HPL-0001: Standar 185.000, tukang 178.000: 7.000 a sheet
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toBe("Komisi Pak Andi Tukang: Rp 7.000 (tidak dicetak)"));
    await u.clear(screen.getByLabelText("Qty baris 1"));
    await u.type(screen.getByLabelText("Qty baris 1"), "2{Enter}");
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toBe("Komisi Pak Andi Tukang: Rp 14.000 (tidak dicetak)"));
    await proses(u);
    await waitFor(() => expect(log(a, "simpan_nota")).toHaveLength(1));
    const m = log(a, "simpan_nota")[0]!.muatan;
    expect(m.proyek_id).toBe(proyekId);
    expect(m.komisi).toEqual({ penerima_id: ANDI, jumlah: 14_000 });
    expect(m.total_tampil).toBe(370_000);
    const nota = (await a.notaByKunci(CV, log(a, "simpan_nota")[0]!.kunci))[0]!;
    expect(nota).toMatchObject({ proyek_id: proyekId, komisi: { penerima_id: ANDI, jumlah: 14_000 }, total: 370_000 });
    // the commission is not part of what the buyer paid
    expect(nota.pembayaran.map((p) => p.jumlah)).toEqual([370_000]);
  });

  it("a price raised by hand raises the commission", async () => {
    const u = userEvent.setup();
    const a = await siap();
    penuh(a);
    const proyekId = await proyekDi(a);
    pasang(a);
    await hpl(u);
    await pilihProyek(u);
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toContain("Rp 7.000"));
    await hargaManual(u, within(screen.getAllByTestId("baris-keranjang")[0]!).getByTitle("Harga manual"), "190000");
    // 190.000 - 178.000
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toBe("Komisi Pak Andi Tukang: Rp 12.000 (tidak dicetak)"));
    await proses(u);
    await waitFor(() => expect(log(a, "simpan_nota")).toHaveLength(1));
    expect(log(a, "simpan_nota")[0]!.muatan).toMatchObject({ proyek_id: proyekId, komisi: { penerima_id: ANDI, jumlah: 12_000 } });
    expect((await a.notaByKunci(CV, log(a, "simpan_nota")[0]!.kunci))[0]!.komisi).toEqual({ penerima_id: ANDI, jumlah: 12_000 });
  });

  it("no price difference says so and saves no commission (the project still goes)", async () => {
    const u = userEvent.setup();
    const a = await siap();
    penuh(a);
    const proyekId = await proyekDi(a);
    pasang(a);
    await hpl(u);
    // the tukang buys for himself: his own tier price against his own tier price
    await pilihPembeli(u, "Andi", /Pak Andi Tukang/);
    await pilihProyek(u);
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toBe("Harga jual tidak lebih tinggi dari harga tukang, jadi tidak ada komisi."));
    expect(teksKomisi()).not.toContain("tidak dicetak");
    await proses(u);
    await waitFor(() => expect(log(a, "simpan_nota")).toHaveLength(1));
    const m = log(a, "simpan_nota")[0]!.muatan;
    // [decision 398] the recipient is named with 0; the database computes 0 too and stores no commission
    expect(m.komisi).toEqual({ penerima_id: ANDI, jumlah: 0 });
    expect(m.proyek_id).toBe(proyekId);
    const nota = (await a.notaByKunci(CV, log(a, "simpan_nota")[0]!.kunci))[0]!;
    expect(nota).toMatchObject({ proyek_id: proyekId, komisi: null });
  });

  it("the owner's screen reads the store's tax settings: on a PKP store the commission leaves out the PPN of the difference", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await proyekDi(a);
    pasang(a);
    await hpl(u);
    await pilihProyek(u);
    const diharap = hitungKomisi({ pajak: PKP_CV, selisih_penuh: false, baris: [{ jumlah: 185_000, qty: "1", harga_dasar: 178_000 }] }).komisi;
    expect(diharap).toBeLessThan(7_000);
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toBe(`Komisi Pak Andi Tukang: Rp ${String(diharap).replace(/\B(?=(\d{3})+$)/g, ".")} (tidak dicetak)`));
    await proses(u);
    await waitFor(() => expect(log(a, "simpan_nota")).toHaveLength(1));
    // no KOMISI_BERUBAH: the device already had the database's figure
    expect(log(a, "simpan_nota")[0]!.muatan.komisi).toEqual({ penerima_id: ANDI, jumlah: diharap });
    expect((await a.notaByKunci(CV, log(a, "simpan_nota")[0]!.kunci))[0]!.komisi).toEqual({ penerima_id: ANDI, jumlah: diharap });
  });

  it("a plain kasir reads the till's tax facts: in a PKP store without the switch the figure leaves out the PPN, and the first Proses succeeds", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await proyekDi(a);
    pasang(a);
    await hpl(u);
    await pilihProyek(u);
    const diharap = komisiPkp(178_000);
    expect(diharap).toBeLessThan(7_000);
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toBe(`Komisi Pak Andi Tukang: ${rp(diharap)} (tidak dicetak)`));
    await proses(u);
    await waitFor(() => expect(log(a, "simpan_nota")).toHaveLength(1));
    expect(log(a, "simpan_nota")[0]!.muatan.komisi).toEqual({ penerima_id: ANDI, jumlah: diharap });
    expect((await a.notaByKunci(CV, log(a, "simpan_nota")[0]!.kunci))[0]!.komisi).toEqual({ penerima_id: ANDI, jumlah: diharap });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a stale price list: the first Proses is refused with the real figure (the recipient is named even when the device's own figure is 0), the second saves WITH the commission", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const proyekId = await proyekDi(a);
    // the till reads the catalogue while the tukang price equals the standard price: no difference ...
    hargaHpl(a).tukang = 185_000;
    pasang(a);
    await hpl(u);
    await pilihProyek(u);
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toBe("Harga jual tidak lebih tinggi dari harga tukang, jadi tidak ada komisi."));
    // ... then the tukang price is lowered in the backend (Standar unchanged)
    hargaHpl(a).tukang = 178_000;
    await proses(u);
    const galat = await screen.findByRole("alert");
    expect(galat.textContent).toContain("KOMISI_BERUBAH");
    const diharap = komisiPkp(178_000);
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toBe(`Komisi Pak Andi Tukang: ${rp(diharap)} (tidak dicetak)`));
    expect(log(a, "simpan_nota")).toHaveLength(1);
    expect(log(a, "simpan_nota")[0]!.muatan.komisi).toEqual({ penerima_id: ANDI, jumlah: 0 });
    expect(await a.notaByKunci(CV, log(a, "simpan_nota")[0]!.kunci)).toHaveLength(0);
    await proses(u);
    await waitFor(() => expect(log(a, "simpan_nota")).toHaveLength(2));
    const [satu, dua] = log(a, "simpan_nota");
    expect(satu!.kunci).toBe(dua!.kunci);
    expect(dua!.muatan.komisi).toEqual({ penerima_id: ANDI, jumlah: diharap });
    expect((await a.notaByKunci(CV, dua!.kunci))[0]).toMatchObject({ proyek_id: proyekId, komisi: { penerima_id: ANDI, jumlah: diharap } });
  });

  it("a figure from KOMISI_BERUBAH holds only for the same cart: a change drops it", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await proyekDi(a);
    hargaHpl(a).tukang = 185_000;
    pasang(a);
    await hpl(u);
    await pilihProyek(u);
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toBe("Harga jual tidak lebih tinggi dari harga tukang, jadi tidak ada komisi."));
    hargaHpl(a).tukang = 178_000;
    await proses(u);
    await screen.findByRole("alert");
    const satu = komisiPkp(178_000);
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toContain(rp(satu)));
    // a second sheet: the device works it out again (from its own price list, which still says no difference)
    await u.clear(screen.getByLabelText("Qty baris 1"));
    await u.type(screen.getByLabelText("Qty baris 1"), "2{Enter}");
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toBe("Harga jual tidak lebih tinggi dari harga tukang, jadi tidak ada komisi."));
  });

  it("the recipient's tier cannot be read: it is retried, and a read that keeps failing is not 'Standar' (the commission is worked out when saved)", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await proyekDi(a);
    // once: the retry brings the tier, the commission is computed as usual
    const baca = vi.spyOn(a, "pelangganById").mockRejectedValueOnce(new Error("tidak ada koneksi"));
    pasang(a);
    await hpl(u);
    await pilihProyek(u);
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toBe(`Komisi Pak Andi Tukang: ${rp(komisiPkp(178_000))} (tidak dicetak)`), { timeout: 4000 });
    expect(baca.mock.calls.filter((c) => c[1] === ANDI).length).toBeGreaterThanOrEqual(2);
    expect(teksKomisi()).not.toContain("belum terbaca");
  });

  it("a tier that keeps failing: the amount is not shown, Simpan is not blocked, the nota goes with the recipient and 0, and the database's figure is saved after KOMISI_BERUBAH", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const proyekId = await proyekDi(a);
    vi.spyOn(a, "pelangganById").mockRejectedValue(new Error("tidak ada koneksi"));
    pasang(a);
    await hpl(u);
    await pilihProyek(u);
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toBe("Harga tukang belum terbaca. Komisi dihitung saat disimpan."), { timeout: 5000 });
    expect(teksKomisi()).not.toContain("Harga jual tidak lebih tinggi dari harga tukang");
    await proses(u);
    await waitFor(() => expect(log(a, "simpan_nota")).toHaveLength(1));
    expect(log(a, "simpan_nota")[0]!.muatan.komisi).toEqual({ penerima_id: ANDI, jumlah: 0 });
    expect((await screen.findByRole("alert")).textContent).toContain("KOMISI_BERUBAH");
    const diharap = komisiPkp(178_000);
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toBe(`Komisi Pak Andi Tukang: ${rp(diharap)} (tidak dicetak)`));
    await proses(u);
    await waitFor(() => expect(log(a, "simpan_nota")).toHaveLength(2));
    expect(log(a, "simpan_nota")[1]!.muatan.komisi).toEqual({ penerima_id: ANDI, jumlah: diharap });
    expect((await a.notaByKunci(CV, log(a, "simpan_nota")[1]!.kunci))[0]).toMatchObject({ proyek_id: proyekId, komisi: { penerima_id: ANDI, jumlah: diharap } });
  });

  it("an unknown project or a recipient the database refuses is taken off the cart, with the refusal's message", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const id = await proyekDi(a);
    pasang(a);
    await hpl(u);
    await pilihProyek(u);
    // the project vanishes behind the screen (the fake's store of projects is emptied)
    (a as unknown as { proyek: unknown[] }).proyek.length = 0;
    await proses(u);
    const galat = await screen.findByRole("alert");
    expect(galat.textContent).toContain("Proyek tidak ditemukan. Pilih lagi proyeknya.");
    await waitFor(() => expect(screen.queryByTestId("proyek")).toBeNull());
    expect(screen.getByTestId("komisi-untuk").textContent).toBe("Pak Andi Tukang");
    expect(log(a, "simpan_nota")[0]!.muatan.proyek_id).toBe(id);
    // the recipient deactivated behind the screen: KOMISI_PENERIMA_TIDAK_VALID takes him off
    (a as unknown as { pelanggan: { id: string; aktif: boolean }[] }).pelanggan.find((p) => p.id === ANDI)!.aktif = false;
    await proses(u);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Tukang ini tidak bisa dipakai untuk nota ini"));
    await waitFor(() => expect(screen.queryByTestId("komisi-untuk")).toBeNull());
  });
});

describe("a held cart, Koreksi and a new cart", () => {
  it("a Koreksi replacement starts from the old nota's project and recipient and computes the commission again", async () => {
    const u = userEvent.setup();
    const a = await siap();
    penuh(a);
    const proyekId = await proyekDi(a);
    const s = await satuanDari(a, CV, "HPL-0001");
    const kunci = kunciBaru();
    const muat = (total: number) => muatanTunai(s, "1", total, { proyek_id: proyekId, komisi: { penerima_id: ANDI, jumlah: 7_000 } });
    const j1 = await a.aksiSekali("simpan_nota", CV, kunci, muat(1));
    const j = await a.aksiSekali("simpan_nota", CV, kunci, muat((j1.rincian as { total: number }).total));
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    const lama = (j.data as { nota: { id: string; nomor: string; proyek_id: string; komisi: M } }).nota;
    expect(lama).toMatchObject({ proyek_id: proyekId, komisi: { penerima_id: ANDI, jumlah: 7_000 } });
    pasang(a, "/riwayat");
    await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(lama.nomor));
    await u.click(await within(await screen.findByRole("dialog", { name: "Detail nota" })).findByRole("button", { name: "Koreksi nota" }));
    await screen.findByRole("region", { name: "Koreksi nota" });
    await waitFor(() => expect(screen.getByTestId("proyek").textContent).toBe(PROYEK_NAMA));
    expect(screen.getByTestId("komisi-untuk").textContent).toBe("Pak Andi Tukang");
    await lihat(u);
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toBe("Komisi Pak Andi Tukang: Rp 7.000 (tidak dicetak)"));
    // two sheets: the replacement carries the commission worked out again
    await u.clear(screen.getByLabelText("Qty baris 1"));
    await u.type(screen.getByLabelText("Qty baris 1"), "2{Enter}");
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toContain("Rp 14.000"));
    await u.type(screen.getByLabelText("Uang diterima"), "400000");
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah qty");
    await u.click(screen.getByRole("button", { name: /Proses koreksi/ }));
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(pilih, "uid-senior-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "111111");
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    await screen.findByTestId("kertas-nota");
    const kirim = log(a, "koreksi_nota");
    expect(kirim).toHaveLength(1);
    expect(kirim[0]!.muatan.pengganti).toMatchObject({ proyek_id: proyekId, komisi: { penerima_id: ANDI, jumlah: 14_000 } });
    const baru = (await a.notaByNomor(CV, `${lama.nomor}-K`))!;
    expect(baru).toMatchObject({ proyek_id: proyekId, komisi: { penerima_id: ANDI, jumlah: 14_000 } });
  });
});

describe("two stores, a held cart, the receipt", () => {
  it("a two-store cart sends each store's own commission (own tier, own prices) and shows each and the sum", async () => {
    const u = userEvent.setup();
    const a = await siap("kasir@contoh.test", [CV, TOKO2]);
    penuh(a);
    // Toko Dua: Pak Andi has the tukang tier there too, and the paint has a tukang price
    const dalam = a as unknown as { pelanggan: { id: string; syarat: Record<string, unknown> }[]; barang: { kode: string; satuan: { harga: Record<string, number> }[] }[] };
    dalam.pelanggan.find((p) => p.id === ANDI)!.syarat[TOKO2] = { tingkat: "tukang", tempoBoleh: false, limit: null, hari: null };
    dalam.barang.find((b) => b.kode === "CAT-0005")!.satuan[0]!.harga.tukang = 90_000;
    const proyekId = await proyekDi(a);
    pasang(a);
    await hpl(u);
    await cat(u);
    await u.clear(screen.getByLabelText("Qty baris 2"));
    await u.type(screen.getByLabelText("Qty baris 2"), "2{Enter}");
    await pilihProyek(u);
    // CV: 185.000 - 178.000 = 7.000; Toko Dua: 2 x (95.000 - 90.000) = 10.000
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toBe("Komisi Pak Andi Tukang: Rp 17.000 (tidak dicetak)"));
    expect(screen.getByTestId("komisi-toko").textContent).toBe("Per toko: CV Contoh Jaya Rp 7.000 · Toko Contoh Dua Rp 10.000");
    await proses(u);
    await waitFor(() => expect(log(a, "simpan_keranjang")).toHaveLength(1));
    const bagian = log(a, "simpan_keranjang")[0]!.muatan.bagian as M[];
    expect(bagian.map((b) => [b.toko_id, b.proyek_id, b.komisi])).toEqual([
      [CV, proyekId, { penerima_id: ANDI, jumlah: 7_000 }],
      [TOKO2, proyekId, { penerima_id: ANDI, jumlah: 10_000 }],
    ]);
    const kid = log(a, "simpan_keranjang")[0]!.muatan.keranjang_id as string;
    const notas = (await Promise.all([CV, TOKO2].map((t) => a.notaByKunci(t, log(a, "simpan_keranjang")[0]!.kunci)))).flat();
    expect(notas.map((n) => [n.toko_id, n.komisi?.jumlah, n.proyek_id])).toEqual([[CV, 7_000, proyekId], [TOKO2, 10_000, proyekId]]);
    expect(kid).toBeTruthy();
  });

  it("a held cart keeps the project and the recipient and brings them back", async () => {
    const u = userEvent.setup();
    const a = await siap();
    penuh(a);
    const proyekId = await proyekDi(a);
    pasang(a);
    await hpl(u);
    await pilihProyek(u);
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toContain("Rp 7.000"));
    await u.click(screen.getByRole("button", { name: "Tahan" }));
    const nama = (await screen.findByRole("dialog", { name: "Nama nota ditahan" })).querySelector("input")!;
    await u.click(nama);
    await u.paste("Adib");
    await u.keyboard("{Enter}");
    await waitFor(() => expect(log(a, "tahan_nota")).toHaveLength(1));
    expect(log(a, "tahan_nota")[0]!.muatan.keranjang).toMatchObject({ proyek_id: proyekId, komisi: { penerima_id: ANDI, jumlah: 7_000 } });
    // the cart is new: nothing of the old project stays
    await waitFor(() => expect(screen.queryByTestId("proyek")).toBeNull());
    expect(screen.queryByTestId("komisi-untuk")).toBeNull();
    await u.click(screen.getByRole("button", { name: /Ditahan/ }));
    const d = await screen.findByRole("dialog", { name: "Nota ditahan" });
    await u.click(await within(d).findByRole("button", { name: "Lanjutkan" }));
    await waitFor(() => expect(screen.getByTestId("proyek").textContent).toBe(PROYEK_NAMA));
    expect(screen.getByTestId("komisi-untuk").textContent).toBe("Pak Andi Tukang");
    await lihat(u);
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toContain("Rp 7.000"));
  });

  it("the printed receipt says nothing about the commission or the project, and the screen's commission line is gone after the save", async () => {
    const u = userEvent.setup();
    const a = await siap();
    penuh(a);
    await proyekDi(a);
    pasang(a);
    await hpl(u);
    await pilihProyek(u);
    await waitFor(() => expect(screen.getByTestId("komisi-hitung")).toBeTruthy());
    await proses(u);
    const kertas = await screen.findByTestId("kertas-nota");
    expect(kertas.textContent).not.toMatch(/komisi/i);
    expect(kertas.textContent).not.toContain(PROYEK_NAMA);
    expect(kertas.textContent).not.toContain(PEMILIK_RUMAH);
    expect(screen.queryByTestId("komisi-hitung")).toBeNull();
    // the layout of the nota itself (what the printer gets) holds neither
    const nota = (await a.notaByKunci(CV, log(a, "simpan_nota")[0]!.kunci))[0]!;
    expect(nota.komisi).not.toBeNull();
    const cetak = JSON.stringify(notaUntukCetak(nota));
    expect(cetak).not.toMatch(/komisi/i);
    expect(cetak).not.toContain(PROYEK_NAMA);
  });
});

describe("the cart's own functions", () => {
  it("muatanNota carries the project and the amount it is given; without a recipient, or an amount below 1, the commission is null", async () => {
    const a = await siap();
    const s = await satuanDari(a, CV, "HPL-0001");
    const k0 = { ...keranjangKosong(kunciBaru()), baris: tambahBaris([], { barangId: s.barangId, satuanJualId: s.satuanJualId, tokoId: CV, qty: "1" }) };
    const h = { subtotal: 185_000, total: 185_000, harga: [{ harga: 185_000, standar: false }], galat: null };
    const opsi = { mintaCetak: false, perangkat: "PC kasir" };
    expect(muatanNota(k0, h, { ...opsi, komisi: 7_000 })).toMatchObject({ komisi: null, proyek_id: null });
    const k = { ...k0, proyek: { id: "0c0f0000-0000-4000-8000-c9a000000001", nama: PROYEK_NAMA, tukangId: ANDI, tukangNama: "Pak Andi Tukang" }, komisiUntuk: { id: ANDI, nama: "Pak Andi Tukang", tingkat: { [CV]: "tukang" as const } } };
    expect(muatanNota(k, h, { ...opsi, komisi: 7_000 })).toMatchObject({ komisi: { penerima_id: ANDI, jumlah: 7_000 }, proyek_id: k.proyek.id });
    // [decision 398] a chosen recipient is always named, also with a figure of 0 (the database computes every time); no figure at all: none
    expect(muatanNota(k, h, { ...opsi, komisi: 0 }).komisi).toEqual({ penerima_id: ANDI, jumlah: 0 });
    expect(muatanNota(k, h, opsi).komisi).toBeNull();
    expect(muatanKeranjang(k, [{ tokoId: CV, sub: k, h, idx: [0] }] as never, { ...opsi, komisi: { [CV]: 0 } }).bagian).toMatchObject([{ komisi: { penerima_id: ANDI, jumlah: 0 } }]);
    // a recipient whose tier is not read yet works as Standar: no difference
    const sat = (id: string) => (id === s.satuanJualId ? s : null);
    const tanpaTingkat = { ...k, komisiUntuk: { ...k.komisiUntuk, tingkat: {} } };
    expect(komisiKeranjang(tanpaTingkat, { ...h, harga: [{ harga: 185_000, standar: false }] }, [], sat, () => null, null)[0]).toMatchObject({ selisih: 0, hitung: 0, jumlah: 0 });
    expect(komisiKeranjang(k, h, [], sat, () => null, null)[0]).toMatchObject({ selisih: 7_000, hitung: 7_000, jumlah: 7_000 });
    // a figure from the database stands in for it
    expect(komisiKeranjang(k, h, [], sat, () => null, { [CV]: 6_000 })[0]).toMatchObject({ hitung: 7_000, jumlah: 6_000, tetap: true, takDikenal: false });
    // a tier that could not be read is unknown (not Standar) until the database's figure comes
    const gagal = { ...k, komisiUntuk: { ...k.komisiUntuk, tingkat: { [CV]: null }, gagal: { [CV]: true as const } } };
    expect(komisiKeranjang(gagal, h, [], sat, () => null, null)[0]).toMatchObject({ hitung: 0, jumlah: 0, takDikenal: true });
    expect(komisiKeranjang(gagal, h, [], sat, () => null, { [CV]: 5_000 })[0]).toMatchObject({ jumlah: 5_000, tetap: true, takDikenal: false });
    // the override fingerprint also follows the lines' catalogue prices and the tax row
    expect(sidikKomisi(k, [185_000], [null])).not.toBe(sidikKomisi(k, [184_000], [null]));
    expect(sidikKomisi(k, [185_000], [null])).not.toBe(sidikKomisi(k, [185_000], [{ pajak: PKP_CV, selisihPenuh: false, dasarPersen: 50, tarifBp: 500, kunci: "2027-01-15|x" }]));
    expect(sidikKomisi(k, [185_000], [{ pajak: PKP_CV, selisihPenuh: false, dasarPersen: 50, tarifBp: 500, kunci: "2027-01-15|x" }]))
      .not.toBe(sidikKomisi(k, [185_000], [{ pajak: PKP_CV, selisihPenuh: false, dasarPersen: 50, tarifBp: 500, kunci: "2027-01-20|y" }]));
    expect(sidikKomisi(k, [185_000], [null])).toBe(sidikKomisi({ ...k }, [185_000], [null]));
  });
});


describe("the fake backend follows the database's rules (simpan_proyek and step 14 of simpan_nota)", () => {
  const kirimProyek = (a: AdapterPalsu, proyek: M) => a.aksiSekali("simpan_proyek", CV, kunciBaru(), { versi: 1, proyek });

  it("simpan_proyek: the tukang must be a registered, active customer (not Umum, not internal), names are unique per tukang without case, the tukang never changes", async () => {
    const a = await siap();
    const dalam = a as unknown as { pelanggan: M[] };
    dalam.pelanggan.push({ id: "0c0f0000-0000-4000-8000-c00000000009", kode: "P-009", nama: "Bu Intern", jenis: "internal", aktif: true, syarat: {}, terimaKomisi: false });
    dalam.pelanggan.push({ id: "0c0f0000-0000-4000-8000-c0000000000a", kode: "P-010", nama: "Pak Nonaktif", jenis: "tukang", aktif: false, syarat: {}, terimaKomisi: false });
    for (const tukang of ["00000000-0000-0000-0000-000000000001", "0c0f0000-0000-4000-8000-c00000000009", "0c0f0000-0000-4000-8000-c0000000000a", "0c0f0000-0000-4000-8000-c0000000ffff"]) {
      const j = await kirimProyek(a, { nama: "Proyek X", tukang_id: tukang });
      expect([j.ok, j.kode]).toEqual([false, "PROYEK_TUKANG_TIDAK_VALID"]);
    }
    expect((await kirimProyek(a, { nama: "x".repeat(81), tukang_id: ANDI })).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await kirimProyek(a, { nama: "   ", tukang_id: ANDI })).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await kirimProyek(a, { nama: "Proyek A" })).kode).toBe("MUATAN_TIDAK_VALID");
    const ok = await kirimProyek(a, { nama: "Proyek  A", tukang_id: ANDI, alamat: "Jl. Contoh 1" });
    expect(ok.ok).toBe(true);
    const id = (ok.data as { proyek: { id: string } }).proyek.id;
    // the same name for the same tukang: case and double spaces are folded
    const dobel = await kirimProyek(a, { nama: " proyek a ", tukang_id: ANDI });
    expect([dobel.ok, dobel.kode, dobel.rincian]).toEqual([false, "PROYEK_SUDAH_ADA", { proyek_id: id }]);
    // another tukang may use the name
    expect((await kirimProyek(a, { nama: "Proyek A", tukang_id: "0c0f0000-0000-4000-8000-c00000000002" })).ok).toBe(true);
    // an edit keeps what is left out, null clears; the tukang never changes
    const ubah = await kirimProyek(a, { id, nama: "Proyek B", pemilik_rumah: "Bu Contoh", alamat: null });
    expect((ubah.data as { proyek: M }).proyek).toMatchObject({ id, nama: "Proyek B", pemilik_rumah: "Bu Contoh", alamat: null, tukang_id: ANDI });
    expect((await kirimProyek(a, { id, tukang_id: "0c0f0000-0000-4000-8000-c00000000002" })).kode).toBe("PROYEK_TUKANG_TETAP");
    expect((await kirimProyek(a, { id, tukang_id: ANDI })).ok).toBe(true);
    expect((await kirimProyek(a, { id: "0c0f0000-0000-4000-8000-c9a0000000ff", nama: "Z" })).kode).toBe("PROYEK_TIDAK_VALID");
    // an inactive project is hidden from the picker (and listed with aktif null), never refused on a nota
    await kirimProyek(a, { id, aktif: false });
    expect((await a.daftarProyek(CV, "", 10, 0)).map((p) => p.nama)).toEqual(["Proyek A"]);
    expect((await a.daftarProyek(CV, "", 10, 0, { aktif: null })).map((p) => p.nama)).toEqual(["Proyek A", "Proyek B"]);
    expect((await a.daftarProyek(CV, "", 10, 0, { aktif: null, tukang: ANDI })).map((p) => p.nama)).toEqual(["Proyek B"]);
    expect((await a.daftarProyek(CV, "andi", 10, 0, { aktif: null })).map((p) => p.nama)).toEqual(["Proyek B"]);
    expect(await a.proyekById(CV, id)).toMatchObject({ nama: "Proyek B", aktif: false });
  });

  it("step 14: an unknown project, a recipient who is not the project's tukang, Umum or inactive, and a wrong amount are refused with the database's codes", async () => {
    const a = await siap();
    const proyekId = await proyekDi(a);
    const lain = await proyekDi(a, "Proyek lain", "0c0f0000-0000-4000-8000-c00000000002");
    const s = await satuanDari(a, CV, "HPL-0001");
    const kirim = async (ekstra: M) => {
      const m = muatanTunai(s, "1", 185_000, ekstra);
      return a.aksiSekali("simpan_nota", CV, kunciBaru(), m);
    };
    expect((await kirim({ proyek_id: "0c0f0000-0000-4000-8000-c9a0000000ff" })).kode).toBe("PROYEK_TIDAK_VALID");
    // the recipient is not the project's tukang
    const bukanTukang = await kirim({ proyek_id: lain, komisi: { penerima_id: ANDI, jumlah: 7_000 } });
    expect([bukanTukang.kode, bukanTukang.rincian]).toEqual(["KOMISI_PENERIMA_TIDAK_VALID", { penerima_id: ANDI }]);
    expect((await kirim({ komisi: { penerima_id: "00000000-0000-0000-0000-000000000001", jumlah: 7_000 } })).kode).toBe("KOMISI_PENERIMA_TIDAK_VALID");
    // the commission is the computed one: a different or zero amount is KOMISI_BERUBAH with the computed figure and the difference
    const salah = await kirim({ proyek_id: proyekId, komisi: { penerima_id: ANDI, jumlah: 1 } });
    const diharap = hitungKomisi({ pajak: PKP_CV, selisih_penuh: false, baris: [{ jumlah: 185_000, qty: "1", harga_dasar: 178_000 }] });
    expect([salah.kode, salah.rincian]).toEqual(["KOMISI_BERUBAH", { komisi: diharap.komisi, selisih: diharap.selisih }]);
    expect([(await kirim({ proyek_id: proyekId, komisi: { penerima_id: ANDI, jumlah: 0 } })).kode]).toEqual(["KOMISI_BERUBAH"]);
    expect((await kirim({ komisi: { penerima_id: ANDI, jumlah: -1 } })).kode).toBe("MUATAN_TIDAK_VALID");
    // a recipient priced the same as the buyer: nothing to pay, so any amount above 0 is KOMISI_BERUBAH with komisi 0 ...
    const nol = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", 178_000, { pelanggan_id: ANDI, komisi: { penerima_id: ANDI, jumlah: 5 } }));
    expect([nol.kode, nol.rincian]).toEqual(["KOMISI_BERUBAH", { komisi: 0, selisih: 0 }]);
    // ... and an amount of 0 saves the nota without a commission (komisi_* null) [decision 398]
    const tanpa = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", 178_000, { pelanggan_id: ANDI, proyek_id: proyekId, komisi: { penerima_id: ANDI, jumlah: 0 } }));
    expect(tanpa.ok, JSON.stringify([tanpa.kode, tanpa.rincian])).toBe(true);
    expect((tanpa.data as { nota: { komisi: unknown; proyek_id: string } }).nota).toMatchObject({ komisi: null, proyek_id: proyekId });
    // an inactive recipient
    (a as unknown as { pelanggan: { id: string; aktif: boolean }[] }).pelanggan.find((p) => p.id === ANDI)!.aktif = false;
    expect((await kirim({ komisi: { penerima_id: ANDI, jumlah: 7_000 } })).kode).toBe("KOMISI_PENERIMA_TIDAK_VALID");
  });
});
