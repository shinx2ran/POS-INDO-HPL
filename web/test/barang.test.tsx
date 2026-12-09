// The Barang screen (the owner's item list and the import of the item template) on the fake adapter: only the owner opens it, the
// file is checked before anything is sent, "Muat" loads both stores and the items show in the list and in the Kasir catalogue with their
// prices, a second load changes nothing, and a part refused or lost in transit stops the load with what is loaded and what is left
// ("Lanjutkan" resumes without loading a part twice). Every item, code, store and number is invented.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { BATAS_BYTE_BAGIAN, JUDUL_BARANG, JUDUL_HARGA, pengaturanImporBarang } from "../src/data/barang-impor.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { barang, berkasBarang, type Isi, satuan } from "./barang-bantu.ts";
import { CV, SEKARANG, TOKO2 } from "./bantu.ts";
import { xlsxDuaLembar } from "./xlsx-bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
const log = (a: AdapterPalsu) => a.log.filter((l) => l.aksi === "impor_barang");
afterEach(() => vi.restoreAllMocks());
beforeEach(() => { pengaturanImporBarang.batasByte = BATAS_BYTE_BAGIAN; });

async function siap(email: string, jalur = "/barang") {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk(email, "sandi123");
  render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  return a;
}
const unggah = async (u: U, bytes: ArrayBuffer, nama = "templat-barang-isi.xlsx") => u.upload(await screen.findByLabelText("Berkas templat barang"), new File([bytes], nama));
const katalog = async (a: AdapterPalsu, toko: string) => a.katalogKasir(toko, 5000, 0);

/** A file with both stores, a price change of a seeded item, an example row, and three faults (a name, a unit with no item, a price with a dot). */
function berkasCampur(): ArrayBuffer {
  return berkasBarang(
    [
      barang("B-100", { nama: "Papan Contoh A", kategori: "Plywood" }),
      barang("B-101", { nama: "Lem Contoh B", kategori: "Lem", dasar: "kaleng" }),
      barang("T-200", { nama: "Plafon Contoh", kategori: "Plafon PVC", toko: "Toko kedua", dasar: "batang" }),
      barang("HPL-0001", { nama: "HPL Putih Doff 0,8mm" }),
      barang("CONTOH-X", { nama: "CONTOH Papan" }),
      barang("BAD-1", { nama: null }),
    ],
    [
      satuan("B-100", "lembar", { standar: 120000, tukang: 115000, langganan: 110000 }),
      satuan("B-101", "kaleng", { standar: 50000 }),
      satuan("B-101", "dus", { isi: 12, standar: 600000 }),
      satuan("B-101", "ikat", { isi: 5, standar: "350.000" }),
      satuan("T-200", "batang", { standar: 25000 }),
      satuan("T-200", "dus", { isi: 15, standar: 360000 }),
      satuan("HPL-0001", "lembar", { standar: 190000, tukang: 178000, langganan: 175000 }),
      satuan("ZZ-9", "lembar", { standar: 1000 }),
      satuan("CONTOH-X", "lembar", { standar: 1 }),
    ],
    { angka: false, daftar: true },
  );
}

describe("Barang: who may open it", () => {
  it("a kasir sees no menu entry and the owner-only refusal; the owner sees the entry and the list", async () => {
    await siap("kasir@contoh.test");
    expect(await screen.findByText("Halaman barang hanya untuk pemilik.")).toBeTruthy();
    expect(within(screen.getByRole("navigation")).queryByRole("link", { name: "Barang" })).toBeNull();
    expect(screen.queryByLabelText("Berkas templat barang")).toBeNull();
  });

  it("the owner sees the store's items with units and prices, and can search", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test");
    expect(within(await screen.findByRole("navigation")).getByRole("link", { name: "Barang" })).toBeTruthy();
    const tabel = await screen.findByRole("table", { name: "Daftar barang" });
    await waitFor(() => expect(within(tabel).getByTestId("barang-LEM-0001")).toBeTruthy());
    const lem = within(tabel).getByTestId("barang-LEM-0001");
    expect(lem.textContent).toContain("Lem Kuning 1 kg");
    expect(lem.textContent).toContain("kaleng: 52.000 / 50.000 / 49.000");
    expect(lem.textContent).toContain("dus (isi 12): 600.000 / – / –");
    expect(lem.textContent).toContain("Aktif");
    // the other store's item is not in this store's list
    expect(within(tabel).queryByTestId("barang-CAT-0005")).toBeNull();
    await u.type(screen.getByLabelText("Cari barang"), "edging 22");
    await waitFor(() => expect(within(tabel).queryByTestId("barang-LEM-0001")).toBeNull());
    expect(within(tabel).getByTestId("barang-EDG-0022")).toBeTruthy();
    expect(screen.getByTestId("jumlah-barang").textContent).toBe("1 barang di CV Contoh Jaya");
    await u.clear(screen.getByLabelText("Cari barang"));
    await u.type(screen.getByLabelText("Cari barang"), "tidak-ada-yang-begini");
    expect(await screen.findByText("Tidak ada barang yang cocok")).toBeTruthy();
  });
});

describe("Barang: check, load, list, load again", () => {
  it("checks first (nothing sent), then loads both stores; items and prices show in the list and the catalogue; a second load changes nothing", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await screen.findByRole("table", { name: "Daftar barang" });
    await unggah(u, berkasCampur());

    // the check: counts per store, what is skipped and why; nothing was sent
    const akan = await screen.findByRole("table", { name: "Akan dimuat" });
    const barisToko = (nama: string) => within(akan).getByText(nama).closest("tr")!.textContent;
    expect(barisToko("CV Contoh Jaya")).toBe("CV Contoh Jaya348");           // 3 items, 4 units, 8 prices
    expect(barisToko("Toko Contoh Dua")).toBe("Toko Contoh Dua122");          // 1 item, 2 units, 2 prices
    expect(screen.getByTestId("ringkas-cek").textContent).toBe("Akan dimuat: 4 barang dalam 2 bagian. Dilewati: 1 baris barang, 2 baris satuan & harga.");
    expect(screen.getByText(/Baris contoh \(CONTOH\) dilewati: 1 di Barang, 1 di Satuan & Harga\./)).toBeTruthy();
    expect(screen.getByText(/Harga modal dimuat bersama stok awal/)).toBeTruthy();
    expect(screen.getByText(/Berkas yang sama aman dikirim ulang\. Berkas lama akan mengembalikan harga lama\./)).toBeTruthy();
    expect(screen.queryByText(/Aman diulang/)).toBeNull();
    // the file against the catalogue: CV's copy is on the device (2 new items, 5 new prices; HPL-0001's Standar changes, its other two stay);
    // Toko kedua's copy was loaded for the check (1 new item, 2 new prices)
    const banding = within(screen.getByRole("table", { name: "Dibanding katalog" }));
    expect(banding.getByText("CV Contoh Jaya").closest("tr")!.textContent).toBe("CV Contoh Jaya20512");
    expect(banding.getByText("Toko Contoh Dua").closest("tr")!.textContent).toBe("Toko Contoh Dua10200");
    expect(screen.queryByText(/tidak bisa diperiksa di perangkat ini/)).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /Saya paham/ })).toBeNull();
    const ubah = within(screen.getByRole("table", { name: "Perubahan harga" })).getAllByRole("row").slice(1).map((r) => [...r.querySelectorAll("td")].map((td) => td.textContent));
    expect(ubah).toEqual([["CV Contoh Jaya", "HPL-0001", "HPL Putih Doff 0,8mm", "lembar", "Standar", "185.000 → 190.000"]]);
    // "Muat" waits for the tick
    const muatTombol = () => screen.getByRole("button", { name: "Muat" }) as HTMLButtonElement;
    expect(muatTombol().disabled).toBe(true);
    await u.click(screen.getByRole("checkbox", { name: "Saya sudah memeriksa 1 perubahan harga" }));
    expect(muatTombol().disabled).toBe(false);
    const salah = within(screen.getByRole("table", { name: "Baris dilewati" }));
    const baris = salah.getAllByRole("row").slice(1).map((r) => [...r.querySelectorAll("td")].map((td) => td.textContent));
    expect(baris).toEqual([
      ["Barang", "7", "B", "Nama barang kosong atau lebih dari 100 karakter"],
      ["Satuan & Harga", "5", "D", "Harga Standar harus rupiah bulat: angka saja, tanpa titik, koma atau Rp"],
      ["Satuan & Harga", "9", "A", 'Kode barang "ZZ-9" tidak ada di lembar Barang: tambahkan barangnya di sana'],
    ]);
    expect(log(a)).toHaveLength(0);
    expect(screen.getByText(/Kategori yang tidak ada di lembar Daftar \(tetap dimuat\): Plafon PVC \(1\)/)).toBeTruthy();

    // load
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Selesai: 2 bagian dimuat\. Barang baru 3, diubah 0, satuan baru 5, harga baru 8\./);
    // 8 price rows: B-100 3, B-101 2, T-200 2, and HPL-0001 only its Standar (its Tukang and Langganan are unchanged)
    const kirim = log(a);
    expect(kirim).toHaveLength(2);
    for (const k of kirim) {
      const muatan = k.muatan as { satuan_harga: Record<string, unknown>[]; barang: Record<string, unknown>[] };
      expect(muatan.satuan_harga.every((s) => !("g" in s) && !("h" in s))).toBe(true);
      expect(Object.keys(muatan).sort()).toEqual(["barang", "batch_impor", "satuan_harga", "versi"]);
    }
    expect(new Set(kirim.map((k) => k.kunci)).size).toBe(2);

    // the list of this store now has the new CV items with their prices; HPL-0001 has its new price
    const tabel = screen.getByRole("table", { name: "Daftar barang" });
    await waitFor(() => expect(within(tabel).getByTestId("barang-B-100")).toBeTruthy());
    expect(within(tabel).getByTestId("barang-B-100").textContent).toContain("lembar: 120.000 / 115.000 / 110.000");
    expect(within(tabel).getByTestId("barang-B-101").textContent).toContain("dus (isi 12): 600.000 / – / –");
    expect(within(tabel).queryByTestId("barang-B-101")!.textContent).not.toContain("ikat");
    expect(within(tabel).getByTestId("barang-HPL-0001").textContent).toContain("lembar: 190.000 / 178.000 / 175.000");
    expect(within(tabel).queryByTestId("barang-T-200")).toBeNull();
    expect(within(tabel).queryByTestId("barang-BAD-1")).toBeNull();
    expect(within(tabel).queryByTestId("barang-CONTOH-X")).toBeNull();

    // the Kasir catalogue of each store (the read the cashier's search uses)
    const cv = await katalog(a, CV);
    const rowsOf = (kode: string) => cv.filter((r) => r.kode === kode).map((r) => [r.satuan, r.isi, r.hargaStandar, r.hargaTukang, r.hargaLangganan]);
    expect(rowsOf("B-100")).toEqual([["lembar", "1", 120000, 115000, 110000]]);
    expect(rowsOf("B-101").sort()).toEqual([["dus", "12", 600000, null, null], ["kaleng", "1", 50000, null, null]]);
    expect(rowsOf("HPL-0001")).toEqual([["lembar", "1", 190000, 178000, 175000]]);
    const t2 = await katalog(a, TOKO2);
    expect(t2.filter((r) => r.kode === "T-200").map((r) => [r.satuan, r.isi, r.hargaStandar, r.kategori, r.satuanDasar]).sort())
      .toEqual([["batang", "1", 25000, "Plafon PVC", "batang"], ["dus", "15", 360000, "Plafon PVC", "batang"]]);
    expect(cv.some((r) => r.kode === "T-200") || t2.some((r) => r.kode === "B-100")).toBe(false);

    // the same file again: the check is the same, and the load adds nothing
    const sebelumCv = cv.length;
    const sebelumT2 = t2.length;
    await unggah(u, berkasCampur());
    await screen.findByRole("table", { name: "Akan dimuat" });
    expect(screen.queryByText(/Selesai:/)).toBeNull();
    // the catalogue now has the new prices: nothing changes, so there is no list and no tick box
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("table", { name: "Perubahan harga" })).toBeNull();
    expect(within(screen.getByRole("table", { name: "Dibanding katalog" })).getByText("CV Contoh Jaya").closest("tr")!.textContent).toBe("CV Contoh Jaya00008");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Selesai: 2 bagian dimuat\. Barang baru 0, diubah 0, satuan baru 0, harga baru 0\./);
    expect(log(a)).toHaveLength(4);
    expect(new Set(log(a).map((k) => k.kunci)).size).toBe(4);   // a new load has new keys
    expect((await katalog(a, CV)).length).toBe(sebelumCv);
    expect((await katalog(a, TOKO2)).length).toBe(sebelumT2);
    expect((await katalog(a, CV)).map((r) => r.satuanJualId).sort()).toEqual(cv.map((r) => r.satuanJualId).sort());
  });

  it("a number cell loads like a text cell (Excel writes numbers)", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await screen.findByRole("table", { name: "Daftar barang" });
    await unggah(u, berkasBarang([barang("N-1", { tebal: "0.8", stokMin: 12, dasar: "meter", pecahan: null })], [satuan("N-1", "meter", { standar: 3500, tukang: 3200 }), satuan("N-1", "roll", { isi: 100, standar: 300000 })], { angka: true }));
    await screen.findByRole("table", { name: "Akan dimuat" });
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Selesai: 1 bagian dimuat\. Barang baru 1, diubah 0, satuan baru 2, harga baru 3\./);
    const r = (await katalog(a, CV)).filter((x) => x.kode === "N-1");
    expect(r.map((x) => [x.satuan, x.hargaStandar, x.hargaTukang, x.tebalMm, x.stokMinimum, x.qtyPecahanBoleh]).sort())
      .toEqual([["meter", 3500, 3200, "0.8", "12", true], ["roll", 300000, null, "0.8", "12", true]]);
  });

  it("refuses a file of an older template, a file that is not a workbook, and a workbook without the sheets, with a sentence", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test");
    await screen.findByRole("table", { name: "Daftar barang" });
    await unggah(u, berkasBarang([], [], { judulBarang: ["Kode barang", "Nama barang", "ID/Kode SKU Toqoo", "Kategori", "Toko pemilik", "Satuan dasar", "Tebal (mm)", "Ukuran lembar", "Volume per satuan dasar (m3)", "Stok minimum", "Supplier utama", "Catatan"] }));
    expect(await screen.findByText(/Lembar "Barang": kolom M harus berjudul "Boleh dijual pecahan" \(ditemukan: "Cek \(otomatis\)"\)/)).toBeTruthy();
    await unggah(u, new TextEncoder().encode("ini bukan xlsx").buffer as ArrayBuffer, "catatan.xlsx");
    expect(await screen.findByText("Berkas bukan .xlsx")).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Akan dimuat" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Muat" })).toBeNull();
  });
});

describe("Barang: an old file must not put old prices back unseen", () => {
  const enamPuluh = (harga: (i: number) => number) => berkasBarang(
    Array.from({ length: 60 }, (_, i) => barang(`ZZ-${String(i + 1).padStart(2, "0")}`, { nama: `Barang Contoh ${i + 1}` })),
    Array.from({ length: 60 }, (_, i) => satuan(`ZZ-${String(i + 1).padStart(2, "0")}`, "lembar", { standar: harga(i + 1) })),
  );

  it("lists the first 50 changed prices and the rest as a count, and keeps Muat off until the owner ticks that the changes were checked; a new file asks again", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await screen.findByRole("table", { name: "Daftar barang" });
    // 60 new items: no price changes, so no tick box
    await unggah(u, enamPuluh((i) => 10_000 + i));
    await screen.findByRole("table", { name: "Akan dimuat" });
    expect(screen.queryByRole("checkbox")).toBeNull();
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Selesai: 1 bagian dimuat\. Barang baru 60/);

    // the file again with every price different (an old copy of the file would look like this): 60 changes
    await unggah(u, enamPuluh((i) => 20_000 + i));
    await screen.findByRole("table", { name: "Akan dimuat" });
    const dibanding = within(screen.getByRole("table", { name: "Dibanding katalog" })).getByText("CV Contoh Jaya").closest("tr")!.textContent;
    expect(dibanding).toBe("CV Contoh Jaya000600");
    const tabel = within(screen.getByRole("table", { name: "Perubahan harga" }));
    const baris = tabel.getAllByRole("row").slice(1).map((r) => [...r.querySelectorAll("td")].map((td) => td.textContent));
    expect(baris).toHaveLength(50);
    expect(baris[0]).toEqual(["CV Contoh Jaya", "ZZ-01", "Barang Contoh 1", "lembar", "Standar", "10.001 → 20.001"]);
    expect(baris[49]![1]).toBe("ZZ-50");
    expect(screen.getByText("50 perubahan pertama ditampilkan, dan 10 lainnya.")).toBeTruthy();
    expect(screen.getByText("Harga yang akan berubah (60)")).toBeTruthy();
    const muat = () => screen.getByRole("button", { name: "Muat" }) as HTMLButtonElement;
    const tanda = () => screen.getByRole("checkbox", { name: "Saya sudah memeriksa 60 perubahan harga" }) as HTMLInputElement;
    expect(tanda().checked).toBe(false);
    expect(muat().disabled).toBe(true);
    await u.click(muat());
    expect(log(a)).toHaveLength(1);   // nothing was sent
    await u.click(tanda());
    expect(muat().disabled).toBe(false);
    await u.click(tanda());
    expect(muat().disabled).toBe(true);

    // a file picked again starts unticked
    await u.click(tanda());
    await unggah(u, enamPuluh((i) => 30_000 + i));
    await screen.findByText("Harga yang akan berubah (60)");
    expect(tanda().checked).toBe(false);
    expect(muat().disabled).toBe(true);
    await u.click(tanda());
    await u.click(muat());
    await screen.findByText(/Selesai: 1 bagian dimuat\./);
    expect(log(a)).toHaveLength(2);
    expect((await katalog(a, CV)).filter((r) => r.kode === "ZZ-07").map((r) => r.hargaStandar)).toEqual([30_007]);
  });

  /**
   * The catalogue of the given stores cannot be fetched (the connection breaks) while `putus.aktif`: "penuh" the full load, "sejak" the
   * refresh, "keduanya" both. Call it once per test (a second spy would call the first).
   */
  const putusKatalog = (a: AdapterPalsu, per: Record<string, "penuh" | "sejak" | "keduanya">) => {
    const putus = { aktif: true };
    const kasirAsli = a.katalogKasir.bind(a);
    const sejakAsli = a.katalogKasirSejak.bind(a);
    vi.spyOn(a, "katalogKasir").mockImplementation(async (t, ...r) => { if (putus.aktif && per[t] && per[t] !== "sejak") throw new GalatTransport("Failed to fetch"); return kasirAsli(t, ...r); });
    vi.spyOn(a, "katalogKasirSejak").mockImplementation(async (t, ...r) => { if (putus.aktif && per[t] && per[t] !== "penuh") throw new GalatTransport("Failed to fetch"); return sejakAsli(t, ...r); });
    return putus;
  };
  const TAK = "Perubahan harga untuk Toko Contoh Dua tidak bisa diperiksa di perangkat ini";

  it("loads a store's catalogue for the check when the device has none; when it cannot, says the changes cannot be checked (never 'no changes') and Muat waits for a tick that says so", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await screen.findByRole("table", { name: "Daftar barang" });
    const putus = putusKatalog(a, { [TOKO2]: "keduanya" });
    const toko2 = [barang("ZZ-T1", { toko: "Toko kedua" })];
    await unggah(u, berkasBarang(toko2, [satuan("ZZ-T1", "lembar", { standar: 5000 })]));
    const tak = await screen.findByText(TAK);
    expect(tak.closest("tr")!.textContent).toBe(`Toko Contoh Dua${TAK}`);
    expect(screen.queryByRole("checkbox", { name: /Saya sudah memeriksa/ })).toBeNull();
    const muat = () => screen.getByRole("button", { name: "Muat" }) as HTMLButtonElement;
    expect(muat().disabled).toBe(true);
    await u.click(muat());
    expect(log(a)).toHaveLength(0);
    await u.click(screen.getByRole("checkbox", { name: "Saya paham perubahan harga untuk Toko Contoh Dua tidak diperiksa" }));
    expect(muat().disabled).toBe(false);
    // a new file starts unticked
    await unggah(u, berkasBarang(toko2, [satuan("ZZ-T1", "lembar", { standar: 5000 })]));
    await screen.findByText(TAK);
    expect((screen.getByRole("checkbox", { name: /Saya paham/ }) as HTMLInputElement).checked).toBe(false);
    expect(muat().disabled).toBe(true);
    await u.click(screen.getByRole("checkbox", { name: /Saya paham/ }));
    await u.click(muat());
    await screen.findByText(/Selesai: 1 bagian dimuat\./);

    // the connection is back: the copy is loaded for the check and the change is listed
    putus.aktif = false;
    await unggah(u, berkasBarang(toko2, [satuan("ZZ-T1", "lembar", { standar: 6000 })]));
    await screen.findByText("Harga yang akan berubah (1)");
    expect(screen.queryByText(TAK)).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /Saya paham/ })).toBeNull();
    expect(screen.getByText("5.000 → 6.000")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Saya sudah memeriksa 1 perubahan harga" })).toBeTruthy();
  });

  it("a catalogue that cannot be refreshed just now is not compared: an old file cannot restore old prices without the owner being told", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await screen.findByRole("table", { name: "Daftar barang" });
    // HPL-0001's Standar is 185.000 in CV's copy; the file says 150.000. The refresh of CV's copy fails.
    const putus = putusKatalog(a, { [CV]: "sejak" });
    const berkas = () => berkasBarang([barang("HPL-0001", { nama: "HPL Putih Doff 0,8mm" })], [satuan("HPL-0001", "lembar", { standar: 150000, tukang: 178000, langganan: 175000 })]);
    await unggah(u, berkas());
    const tak = await screen.findByText("Perubahan harga untuk CV Contoh Jaya tidak bisa diperiksa di perangkat ini");
    expect(tak).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Perubahan harga" })).toBeNull();
    const muat = () => screen.getByRole("button", { name: "Muat" }) as HTMLButtonElement;
    expect(muat().disabled).toBe(true);
    await u.click(screen.getByRole("checkbox", { name: "Saya paham perubahan harga untuk CV Contoh Jaya tidak diperiksa" }));
    expect(muat().disabled).toBe(false);
    // the refresh works again: the same file shows its change
    putus.aktif = false;
    await unggah(u, berkas());
    await screen.findByText("Harga yang akan berubah (1)");
    expect(screen.getByText("185.000 → 150.000")).toBeTruthy();
    expect(screen.queryByText(/tidak bisa diperiksa di perangkat ini/)).toBeNull();
    expect(muat().disabled).toBe(true);
  });

  it("names every store that could not be checked in the one tick", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await screen.findByRole("table", { name: "Daftar barang" });
    putusKatalog(a, { [CV]: "sejak", [TOKO2]: "keduanya" });
    await unggah(u, berkasBarang([barang("ZZ-A"), barang("ZZ-T1", { toko: "Toko kedua" })], [satuan("ZZ-A", "lembar"), satuan("ZZ-T1", "lembar")]));
    await screen.findByRole("checkbox", { name: "Saya paham perubahan harga untuk CV Contoh Jaya, Toko Contoh Dua tidak diperiksa" });
    expect(screen.getAllByText(/tidak bisa diperiksa di perangkat ini/)).toHaveLength(2);
  });

  it("the file box is off while a file is being checked, and a slower check of an earlier file never replaces the plan of the later one", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await screen.findByRole("table", { name: "Daftar barang" });
    // the first refresh of CV's copy waits until it is let go
    const sejakAsli = a.katalogKasirSejak.bind(a);
    let lepas: () => void = () => undefined;
    const tahan = new Promise<void>((ok) => { lepas = ok; });
    let n = 0;
    vi.spyOn(a, "katalogKasirSejak").mockImplementation(async (...r) => { n += 1; if (n === 1) await tahan; return sejakAsli(...r); });
    const kotak = await screen.findByLabelText("Berkas templat barang") as HTMLInputElement;
    const satu = berkasBarang([barang("ZZ-1")], [satuan("ZZ-1", "lembar", { standar: 1000 })]);
    const dua = berkasBarang([barang("ZZ-2")], [satuan("ZZ-2", "lembar", { standar: 2000 })]);
    await u.upload(kotak, new File([satu], "berkas-satu.xlsx"));
    await waitFor(() => expect(kotak.disabled).toBe(true));
    expect(screen.getByText("Memeriksa berkas…")).toBeTruthy();
    // a second file gets in anyway (the box is only a guard): its check finishes first
    fireEvent.change(kotak, { target: { files: [new File([dua], "berkas-dua.xlsx")] } });
    await screen.findByText(/dibaca di “berkas-dua\.xlsx”/);
    lepas();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByText(/dibaca di “berkas-dua\.xlsx”/)).toBeTruthy();
    expect(screen.queryByText(/berkas-satu\.xlsx/)).toBeNull();
    expect(kotak.disabled).toBe(false);
    expect(screen.queryByText("Memeriksa berkas…")).toBeNull();
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Selesai: 1 bagian dimuat\./);
    expect((await katalog(a, CV)).filter((r) => r.kode.startsWith("ZZ-")).map((r) => r.kode)).toEqual(["ZZ-2"]);
  });

  it("leaves out an item the device knows in the other store (from its copy of that store), and does not send it", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await screen.findByRole("table", { name: "Daftar barang" });
    // CAT-0005 is an item of Toko kedua; the file says CV: the check leaves it out, the other row loads, the database is not asked about it
    await unggah(u, berkasBarang([barang("CAT-0005", { nama: "Cat Tembok Putih 5 kg", kategori: "Cat", dasar: "galon" }), barang("ZZ-OK")], [satuan("CAT-0005", "galon"), satuan("ZZ-OK", "lembar")]));
    const salah = within(await screen.findByRole("table", { name: "Baris dilewati" }));
    const isi = salah.getAllByRole("row").slice(1).map((r) => [...r.querySelectorAll("td")].map((td) => td.textContent));
    expect(isi).toEqual([
      ["Barang", "2", "E", "Barang sudah ada di toko lain; toko tidak bisa diubah"],
      ["Satuan & Harga", "2", "A", 'Barang "CAT-0005" tidak dimuat karena barang sudah ada di toko lain'],
    ]);
    expect(screen.getByTestId("ringkas-cek").textContent).toBe("Akan dimuat: 1 barang dalam 1 bagian. Dilewati: 1 baris barang, 1 baris satuan & harga.");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Selesai: 1 bagian dimuat\./);
    expect(log(a)).toHaveLength(1);
    expect(JSON.stringify(log(a).at(-1)!.muatan)).not.toContain("CAT-0005");
    expect((await katalog(a, TOKO2)).filter((r) => r.kode === "CAT-0005").map((r) => r.hargaStandar)).toEqual([95000]);
  });
});

describe("Barang: cells that are not plain values (an .xlsx made by hand)", () => {
  const teks = (r: string, v: string) => `<c r="${r}" t="inlineStr"><is><t>${v}</t></is></c>`;
  const num = (r: string, v: number, s?: number) => `<c r="${r}"${s ? ` s="${s}"` : ""}><v>${v}</v></c>`;
  const galat = (r: string, v: string) => `<c r="${r}" t="e"><v>${v}</v></c>`;
  const kepala = (j: readonly string[]) => `<row r="1">${j.map((x, i) => teks(`${"ABCDEFGHIJKLMN"[i]}1`, x)).join("")}</row>`;
  const gaya = `<cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs>`;
  const bukaBarang = (kode: string, n: number, nama: string) => `<row r="${n}">${teks(`A${n}`, kode)}${nama.startsWith("#") ? galat(`B${n}`, nama) : teks(`B${n}`, nama)}${teks(`D${n}`, "HPL")}${teks(`E${n}`, "CV")}${teks(`F${n}`, "lembar")}</row>`;

  it("refuses a formula error and a date in a price cell on their rows, with the reason, and loads the rest", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await screen.findByRole("table", { name: "Daftar barang" });
    const b = xlsxDuaLembar({
      gaya, deflate: true,
      barang: kepala(JUDUL_BARANG) + bukaBarang("ZZ-A", 2, "Papan Contoh") + bukaBarang("ZZ-B", 3, "#N/A"),
      harga: kepala(JUDUL_HARGA)
        + `<row r="2">${teks("A2", "ZZ-A")}${teks("B2", "lembar")}${num("C2", 1)}${num("D2", 1000)}</row>`
        + `<row r="3">${teks("A3", "ZZ-A")}${teks("B3", "dus")}${num("C3", 12)}${num("D3", 46000, 1)}</row>`
        + `<row r="4">${teks("A4", "ZZ-B")}${teks("B4", "lembar")}${num("C4", 1)}${num("D4", 2000)}</row>`,
    });
    await unggah(u, b);
    const salah = within(await screen.findByRole("table", { name: "Baris dilewati" }));
    expect(salah.getAllByRole("row").slice(1).map((r) => [...r.querySelectorAll("td")].map((td) => td.textContent))).toEqual([
      ["Barang", "3", "B", "Sel berisi galat rumus (#N/A)"],
      ["Satuan & Harga", "3", "D", "Sel harga berisi tanggal"],
      ["Satuan & Harga", "4", "A", 'Barang "ZZ-B" tidak dimuat karena barisnya bermasalah'],
    ]);
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Selesai: 1 bagian dimuat\. Barang baru 1, diubah 0, satuan baru 1, harga baru 1\./);
    expect((await katalog(a, CV)).filter((r) => r.kode.startsWith("ZZ-")).map((r) => [r.kode, r.satuan, r.hargaStandar])).toEqual([["ZZ-A", "lembar", 1000]]);
  });

  it("says so when a zip inflates into more than it may", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test");
    await screen.findByRole("table", { name: "Daftar barang" });
    await unggah(u, xlsxDuaLembar({ tambahan: [{ nama: "xl/besar.bin", isi: "x", tak: 101 * 1024 * 1024 }] }));
    expect(await screen.findByText("Berkas terlalu besar setelah dibuka")).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Akan dimuat" })).toBeNull();
  });
});

describe("Barang: a part refused or lost stops the load, and Lanjutkan sends only the rest", () => {
  /** Six new CV items, one per part. */
  const enamBarang = () => berkasBarang(
    Array.from({ length: 6 }, (_, i) => barang(`P-${i + 1}`, { nama: `Papan Contoh ${i + 1}` })),
    Array.from({ length: 6 }, (_, i) => satuan(`P-${i + 1}`, "lembar", { standar: 10000 * (i + 1) })),
  );

  it("a refusal at part 3: parts 1 and 2 are loaded, 3 to 6 are not, and Lanjutkan loads the rest without sending 1 and 2 again", async () => {
    pengaturanImporBarang.batasByte = 10;
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await screen.findByRole("table", { name: "Daftar barang" });
    const asli = a.aksiSekali.bind(a);
    let tolakSekali = true;
    const panggilan: { kode: string | undefined; kunci: string }[] = [];
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksi, toko, kunci, muatan) => {
      const kode = ((muatan.barang as { a: string }[] | undefined) ?? [])[0]?.a;
      if (aksi === "impor_barang") panggilan.push({ kode, kunci });
      if (aksi === "impor_barang" && kode === "P-3" && tolakSekali) {
        tolakSekali = false;
        return { ok: false, kode: "SIBUK", pesan: "Sistem sibuk, coba lagi", aksi, kunci, ulangan: false, ref_galat: null, data: null, rincian: null, peringatan: [] };
      }
      return asli(aksi, toko, kunci, muatan);
    });
    await unggah(u, enamBarang());
    await screen.findByRole("table", { name: "Akan dimuat" });
    expect(within(screen.getByRole("table", { name: "Bagian impor" })).getAllByRole("row")).toHaveLength(7);
    await u.click(screen.getByRole("button", { name: "Muat" }));
    expect(await screen.findByText("Dimuat 2 dari 6 bagian")).toBeTruthy();
    expect(screen.getByText("Sistem sibuk, coba lagi")).toBeTruthy();
    expect(screen.getByText(/2 dari 6 bagian sudah dimuat, 4 belum\./)).toBeTruthy();
    const bagian = within(screen.getByRole("table", { name: "Bagian impor" })).getAllByRole("row").slice(1).map((r) => r.querySelectorAll("td")[4]!.textContent);
    expect(bagian.map((s) => s!.split(":")[0])).toEqual(["Dimuat", "Dimuat", "Ditolak, tidak ada yang disimpan di bagian ini".split(":")[0], "Belum dikirim", "Belum dikirim", "Belum dikirim"]);
    expect(panggilan.map((p) => p.kode)).toEqual(["P-1", "P-2", "P-3"]);
    expect((await katalog(a, CV)).filter((r) => r.kode.startsWith("P-")).map((r) => r.kode).sort()).toEqual(["P-1", "P-2"]);

    await u.click(screen.getByRole("button", { name: "Lanjutkan" }));
    await screen.findByText(/Selesai: 6 bagian dimuat\. Barang baru 6, diubah 0, satuan baru 6, harga baru 6\./);
    expect(screen.getByText("Dimuat 6 dari 6 bagian")).toBeTruthy();
    // parts 1 and 2 went out once; part 3 twice (refused, then loaded) with the SAME key; the rest once
    const porsi = (kode: string) => panggilan.filter((l) => l.kode === kode);
    expect(["P-1", "P-2", "P-3", "P-4", "P-5", "P-6"].map((k) => porsi(k).length)).toEqual([1, 1, 2, 1, 1, 1]);
    expect(new Set(porsi("P-3").map((l) => l.kunci)).size).toBe(1);
    expect(new Set(panggilan.map((l) => l.kunci)).size).toBe(6);
    expect(new Set(log(a).map((l) => l.muatan.batch_impor)).size).toBe(6);
    const cv = (await katalog(a, CV)).filter((r) => r.kode.startsWith("P-"));
    expect(cv.map((r) => [r.kode, r.hargaStandar]).sort()).toEqual([["P-1", 10000], ["P-2", 20000], ["P-3", 30000], ["P-4", 40000], ["P-5", 50000], ["P-6", 60000]]);
    expect(screen.getByRole("button", { name: "Lanjutkan" }).hasAttribute("disabled")).toBe(true);
  });

  it("the database refuses a row the check could not know (a code of the other store): the part is not saved, its rows are listed with their sheet row, the parts before it stay", async () => {
    pengaturanImporBarang.batasByte = 10;
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await screen.findByRole("table", { name: "Daftar barang" });
    // the device cannot get Toko kedua's catalogue, so it cannot know CAT-0005 is that store's: the database is left to say it
    const asli = a.katalogKasir.bind(a);
    const mati = vi.spyOn(a, "katalogKasir").mockImplementation(async (t, ...r) => { if (t === TOKO2) throw new GalatTransport("Failed to fetch"); return asli(t, ...r); });
    await unggah(u, berkasBarang(
      [barang("Q-1"), barang("CAT-0005", { nama: "Cat Tembok Putih 5 kg", kategori: "Cat", dasar: "galon" }), barang("Q-3")],
      [satuan("Q-1", "lembar"), satuan("CAT-0005", "galon"), satuan("Q-3", "lembar")],
    ));
    await screen.findByRole("table", { name: "Akan dimuat" });
    await u.click(screen.getByRole("button", { name: "Muat" }));
    expect(await screen.findByText("Impor dibatalkan, ada baris yang salah")).toBeTruthy();
    const salah = within(screen.getByRole("table", { name: "Baris salah" }));
    expect(salah.getAllByRole("row")[1]!.textContent).toContain("Barang3EToko pemilik barang tidak boleh diubah");
    expect(screen.getByText("Dimuat 1 dari 3 bagian")).toBeTruthy();
    mati.mockRestore();
    expect(log(a)).toHaveLength(2);   // part 3 was not sent
    expect((await katalog(a, CV)).map((r) => r.kode).filter((k) => k.startsWith("Q-"))).toEqual(["Q-1"]);
    expect((await katalog(a, TOKO2)).filter((r) => r.kode === "CAT-0005").map((r) => r.hargaStandar)).toEqual([95000]);
  });

  it("the connection breaks at part 3: it stops saying the outcome is unknown; Kirim ulang resends the SAME request and loads the rest, nothing twice", async () => {
    pengaturanImporBarang.batasByte = 10;
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await screen.findByRole("table", { name: "Daftar barang" });
    const asli = a.aksiSekali.bind(a);
    const putus = { aktif: true, sampai: true };
    const panggilan: { kode: string | undefined; kunci: string }[] = [];
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksi, toko, kunci, muatan) => {
      const kode = ((muatan.barang as { a: string }[] | undefined) ?? [])[0]?.a;
      if (aksi === "impor_barang") panggilan.push({ kode, kunci });
      if (aksi === "impor_barang" && kode === "P-3" && putus.aktif) {
        // the first try is applied but its answer is lost; every resend then fails too
        if (putus.sampai) { putus.sampai = false; await asli(aksi, toko, kunci, muatan); }
        throw new GalatTransport("Failed to fetch");
      }
      return asli(aksi, toko, kunci, muatan);
    });
    await unggah(u, enamBarang());
    await screen.findByRole("table", { name: "Akan dimuat" });
    await u.click(screen.getByRole("button", { name: "Muat" }));
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(screen.getByText("Dimuat 2 dari 6 bagian")).toBeTruthy();
    expect(screen.getByText(/Belum pasti: koneksi putus/)).toBeTruthy();
    // the store cannot be switched while a request is unknown
    expect((screen.getByRole("combobox", { name: "Toko" }) as HTMLSelectElement).disabled).toBe(true);
    const kuncP3 = panggilan.filter((l) => l.kode === "P-3").map((l) => l.kunci);
    expect(new Set(kuncP3).size).toBe(1);
    expect(kuncP3.length).toBeGreaterThanOrEqual(2);
    putus.aktif = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByText(/Selesai: 6 bagian dimuat\./);
    // part 3 had been applied once before its answer was lost: the resend is a replay, so it adds nothing
    expect(screen.getByText(/Selesai: 6 bagian dimuat\. Barang baru 6, diubah 0, satuan baru 6, harga baru 6\./)).toBeTruthy();
    const kodes = (await katalog(a, CV)).filter((r) => r.kode.startsWith("P-"));
    expect(kodes).toHaveLength(6);
    expect(new Set(kodes.map((r) => r.barangId)).size).toBe(6);
    expect(new Set(panggilan.map((l) => l.kunci)).size).toBe(6);
    expect((screen.getByRole("combobox", { name: "Toko" }) as HTMLSelectElement).disabled).toBe(false);
  });

  it("Periksa after a lost answer finds the part loaded, and Lanjutkan sends only the rest", async () => {
    pengaturanImporBarang.batasByte = 10;
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await screen.findByRole("table", { name: "Daftar barang" });
    const asli = a.aksiSekali.bind(a);
    let putus = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksi, toko, kunci, muatan) => {
      const kode = ((muatan.barang as { a: string }[] | undefined) ?? [])[0]?.a;
      if (aksi === "impor_barang" && kode === "P-2" && putus) { await asli(aksi, toko, kunci, muatan); throw new GalatTransport("Failed to fetch"); }
      return asli(aksi, toko, kunci, muatan);
    });
    await unggah(u, enamBarang());
    await screen.findByRole("table", { name: "Akan dimuat" });
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Pengiriman belum pasti/);
    putus = false;
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText("Dimuat 2 dari 6 bagian")).toBeTruthy();
    expect(screen.queryByText(/Pengiriman belum pasti/)).toBeNull();
    const n = log(a).length;
    await u.click(screen.getByRole("button", { name: "Lanjutkan" }));
    await screen.findByText(/Selesai: 6 bagian dimuat\./);
    expect(log(a).length - n).toBe(4);   // parts 3 to 6 only
  });
});

describe("Barang: a file of 2,000 items", () => {
  it("is checked, sent in parts under 200 KiB and loaded in reasonable time, and loading it again adds nothing", async () => {
    const jumlah = 2000;
    const rb: Isi[][] = [];
    const rh: Isi[][] = [];
    for (let i = 1; i <= jumlah; i++) {
      const kode = `X-${String(i).padStart(5, "0")}`;
      const kedua = i % 4 === 0;
      rb.push(barang(kode, { nama: `Barang Contoh Nomor ${i} dengan nama yang agak panjang`, toko: kedua ? "Toko kedua" : "CV", kategori: i % 2 ? "Plywood" : "Lem", dasar: "lembar",
        ukuran: "122 x 244 cm", tebal: 9, stokMin: 5, toqoo: `TQ-${i}, TQ-${i}-B`, supplier: "PT Contoh Kayu" }));
      rh.push(satuan(kode, "lembar", { standar: 100000 + i, tukang: 95000 + i, langganan: 90000 + i }));
      rh.push(satuan(kode, "dus", { isi: 10, standar: 1_000_000 + i }));
    }
    const bytes = berkasBarang(rb, rh, { angka: true });
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await screen.findByRole("table", { name: "Daftar barang" });
    const t0 = Date.now();
    await unggah(u, bytes);
    await screen.findByRole("table", { name: "Akan dimuat" }, { timeout: 60_000 });
    const cek = Date.now() - t0;
    expect(screen.getByTestId("ringkas-cek").textContent).toMatch(/^Akan dimuat: 2000 barang dalam [2-9] bagian\. Dilewati: 0 baris barang, 0 baris satuan & harga\.$/);
    const akan = within(screen.getByRole("table", { name: "Akan dimuat" }));
    expect(akan.getByText("CV Contoh Jaya").closest("tr")!.textContent).toBe("CV Contoh Jaya150030006000");
    expect(akan.getByText("Toko Contoh Dua").closest("tr")!.textContent).toBe("Toko Contoh Dua5001000" + "2000");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Selesai: \d+ bagian dimuat\. Barang baru 2000, diubah 0, satuan baru 4000, harga baru 8000\./, {}, { timeout: 90_000 });
    const total = Date.now() - t0;
    const kirim = log(a);
    expect(kirim.length).toBeGreaterThanOrEqual(2);
    for (const k of kirim) expect(JSON.stringify(k.muatan).length).toBeLessThan(BATAS_BYTE_BAGIAN);
    expect((await katalog(a, CV)).filter((r) => r.kode.startsWith("X-"))).toHaveLength(1500 * 2);
    expect((await katalog(a, TOKO2)).filter((r) => r.kode.startsWith("X-"))).toHaveLength(500 * 2);
    console.info(`2,000-item file: check ${cek} ms, check + load ${total} ms in ${kirim.length} parts`);
    expect(total).toBeLessThan(60_000);
    // again: the same file adds nothing
    await unggah(u, bytes);
    await screen.findByRole("table", { name: "Akan dimuat" }, { timeout: 60_000 });
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Barang baru 0, diubah 0, satuan baru 0, harga baru 0\./, {}, { timeout: 90_000 });
    expect((await katalog(a, CV)).filter((r) => r.kode.startsWith("X-"))).toHaveLength(3000);
  }, 240_000);
});
