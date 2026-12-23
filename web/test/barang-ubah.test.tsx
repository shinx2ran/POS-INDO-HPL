// The Barang screen's owner functions on the fake adapter: the brand column and filter, the latest cost ("Modal terakhir"), add and change of one
// item (simpan_barang: exact payloads, kode read-only, brand left out when unchanged and null when cleared), the price grid (ubah_harga: only the
// changed cells, the confirmation list, a withdrawn tier), refusals, and the one-key rule (a second click or a resend never makes a second item or
// a second price row). Every item, brand, code and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { type Katalog, PenyimpanMemori } from "../src/data/katalog.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp, useApp } from "../src/konteks.tsx";
import { CV, SEKARANG, satuanDari } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
afterEach(() => vi.restoreAllMocks());

let katalogApp: Katalog | null = null;
function Sonde() {
  katalogApp = useApp().katalog;
  return null;
}

async function siap(email = "pemilik@contoh.test", sebelum?: (a: AdapterPalsu) => void | Promise<void>) {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk(email, "sandi123");
  await sebelum?.(a);
  katalogApp = null;
  render(
    <MemoryRouter initialEntries={["/barang"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><Sonde /><App /></PenyediaApp>
    </MemoryRouter>,
  );
  return a;
}
const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
const kunciUnik = (a: AdapterPalsu, aksi: string) => new Set(log(a, aksi).map((l) => l.kunci)).size;
const baris = (kode: string) => screen.findByTestId(`barang-${kode}`);
const teksBaris = async (kode: string) => (await baris(kode)).textContent;
/** The list has loaded (a row of the seeded catalogue is there). */
const daftarSiap = () => baris("LEM-0001");

/** Sends of `aksi` fail in transport (after being applied when `sampai`) until `putus` is off. */
function putusAksi(a: AdapterPalsu, aksi: string) {
  const asli = a.aksiSekali.bind(a);
  const k = { putus: true, sampai: true };
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
    if (ak !== aksi || !k.putus) return asli(ak, toko, kunci, muatan);
    if (k.sampai) await asli(ak, toko, kunci, muatan);
    throw new GalatTransport("Failed to fetch");
  });
  return k;
}
/** The first send of `aksi` is applied but its answer is held until `lepas()`. */
function tahanAksi(a: AdapterPalsu, aksi: string) {
  const asli = a.aksiSekali.bind(a);
  let lepas!: () => void;
  const tahan = new Promise<void>((r) => { lepas = r; });
  let pertama = true;
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
    const j = await asli(ak, toko, kunci, muatan);
    if (ak === aksi && pertama) { pertama = false; await tahan; }
    return j;
  });
  return lepas;
}

async function ketik(u: U, label: string, teks: string) {
  const e = screen.getByLabelText(label);
  await u.clear(e);
  if (teks) await u.type(e, teks);
}
async function bukaUbah(u: U, kode: string) {
  await daftarSiap();
  await u.click(await screen.findByRole("button", { name: `Ubah ${kode}` }));
  return screen.findByRole("region", { name: "Form barang" });
}
async function bukaHarga(u: U, kode: string) {
  await daftarSiap();
  await u.click(await screen.findByRole("button", { name: `Ubah harga ${kode}` }));
  return screen.findByRole("region", { name: "Ubah harga" });
}
/** The new-item form filled with the usual invented item: PAP-0001, base unit lembar, plus a dus of 12. */
async function isiBarangBaru(u: U, kode = "PAP-0001") {
  await daftarSiap();
  await u.click(screen.getByRole("button", { name: "Tambah barang" }));
  await screen.findByRole("region", { name: "Form barang" });
  await ketik(u, "Kode barang", kode);
  await ketik(u, "Nama barang", "Papan Uji Satu");
  await ketik(u, "Kategori", "Papan");
  await ketik(u, "Merek", "Merek Uji");
  await ketik(u, "Satuan dasar", "Lembar");
  await ketik(u, "Stok minimum", "5");
  await u.click(screen.getByRole("button", { name: "Tambah satuan jual" }));
  await ketik(u, "Satuan 2", "dus");
  await ketik(u, "Isi 2", "12");
}

describe("Barang: brand column, brand filter, search by brand", () => {
  it("shows each item's brand, a filter with every distinct brand (without case) and filters by it", async () => {
    const u = userEvent.setup();
    // two spellings of one brand on two items of the store: one entry in the filter, both items when it is chosen
    const a = await siap("pemilik@contoh.test", async (x) => {
      const j = await x.aksiSekali("simpan_barang", CV, kunciBaru(), { versi: 1, barang: { id: null, kode: "PAP-9", nama: "Papan Lain", kategori: "Papan", satuan_dasar: "lembar", merek: "kayuku" }, satuan: [{ id: null, satuan: "lembar", isi: "1" }] });
      expect(j.ok).toBe(true);
    });
    await daftarSiap();
    expect(await teksBaris("HPL-0001")).toContain("Nusa Laminate");
    expect(await teksBaris("SKR-0430")).toMatch(/Sekrup 4x30 isi 100Sekrup–/);   // no brand: a dash
    const filter = screen.getByRole("combobox", { name: "Filter merek" });
    expect(within(filter).getAllByRole("option").map((o) => o.textContent)).toEqual(["Semua merek", "kayuku", "Nusa Laminate", "Rekat Jaya"]);   // the first spelling met (items are in code order)
    await u.selectOptions(filter, "kayuku");
    await waitFor(() => expect(screen.queryByTestId("barang-HPL-0001")).toBeNull());
    expect(screen.getByTestId("barang-PLY-0009")).toBeTruthy();
    expect(screen.getByTestId("barang-PAP-9")).toBeTruthy();
    expect(screen.getByTestId("jumlah-barang").textContent).toBe("2 barang di CV Contoh Jaya");
    await u.selectOptions(filter, "");
    expect(await screen.findByTestId("barang-HPL-0001")).toBeTruthy();
    expect(a.log.filter((l) => l.aksi === "simpan_barang")).toHaveLength(1);
  });

  it("the search also matches the brand", async () => {
    const u = userEvent.setup();
    await siap();
    await daftarSiap();
    await u.type(screen.getByLabelText("Cari barang"), "rekat");
    await waitFor(() => expect(screen.queryByTestId("barang-HPL-0001")).toBeNull());
    expect(screen.getByTestId("barang-LEM-0001")).toBeTruthy();
    expect(screen.getByTestId("jumlah-barang").textContent).toBe("1 barang di CV Contoh Jaya");
  });
});

describe("Barang: Modal terakhir (the latest cost, display only)", () => {
  it("the owner sees the newest layer's cost per base unit with its date, and a dash where there is none", async () => {
    await siap();
    await daftarSiap();
    await waitFor(() => expect(screen.getByTestId("modal-HPL-0001").textContent).toBe("Rp 144.000"));   // 140.000 + 4.000 freight
    const sel = screen.getByTestId("modal-HPL-0001");
    expect(sel.className).toContain("text-right");
    expect(sel.getAttribute("title")).toBe("Lapisan stok masuk 01-12-2026 (barang 140.000 + ongkos 4.000)");
    expect(screen.getByTestId("modal-LEM-0001").textContent).toBe("Rp 38.000");
    expect(screen.getByTestId("modal-SKR-0430").textContent).toBe("–");
    expect(screen.queryByTestId("catatan-modal")).toBeNull();
    expect(screen.getByRole("columnheader", { name: "Modal terakhir" })).toBeTruthy();
  });

  it("a failed load shows a dash everywhere and a small note, never a number", async () => {
    await siap("pemilik@contoh.test", (a) => {
      vi.spyOn(a, "biayaTerakhirBarang").mockRejectedValue(new GalatTransport("Failed to fetch"));
    });
    await daftarSiap();
    expect(await screen.findByTestId("catatan-modal")).toBeTruthy();
    expect(screen.getByTestId("catatan-modal").textContent).toBe("Modal terakhir tidak bisa dimuat");
    for (const kode of ["HPL-0001", "LEM-0001", "SKR-0430"]) expect(screen.getByTestId(`modal-${kode}`).textContent).toBe("–");
    expect(screen.queryByText(/Rp 144\.000/)).toBeNull();
  });

  it("a page that fails after another loaded still shows no number (one missing row would read as 'no cost')", async () => {
    await siap("pemilik@contoh.test", (a) => {
      const asli = a.biayaTerakhirBarang.bind(a);
      // the first page is full (1000 rows), the second fails
      vi.spyOn(a, "biayaTerakhirBarang").mockImplementation(async (toko, batas, lewati) => {
        if (lewati > 0) throw new GalatTransport("Failed to fetch");
        const baris = await asli(toko, batas, lewati);
        return Array.from({ length: 1000 }, (_, i) => baris[i % baris.length]!);
      });
    });
    await daftarSiap();
    expect(await screen.findByTestId("catatan-modal")).toBeTruthy();
    expect(screen.getByTestId("modal-HPL-0001").textContent).toBe("–");
  });

  it("the form shows the cost as text with the line about how it changes, and has no box for a cost", async () => {
    const u = userEvent.setup();
    await siap();
    await waitFor(async () => expect((await screen.findByTestId("modal-LEM-0001")).textContent).toBe("Rp 38.000"));
    const f = await bukaUbah(u, "LEM-0001");
    expect(within(f).getByTestId("modal-form").textContent).toBe("Modal terakhir Rp 38.000 per kaleng");
    expect(within(f).getByText("Modal berubah lewat Pembelian, pembagian ongkir, atau saldo awal.")).toBeTruthy();
    expect(within(f).queryByLabelText(/modal|biaya|hpp/i)).toBeNull();
  });

  it("the adapter refuses a kasir the read (owner only)", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("kasir@contoh.test", "sandi123");
    await expect(a.biayaTerakhirBarang(CV, 1000, 0)).rejects.toMatchObject({ status: 403 });
  });
});

describe("Barang: add one item (simpan_barang)", () => {
  it("sends the exact payload, lists the item, and the Kasir catalogue has it", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await isiBarangBaru(u);
    await u.click(screen.getByRole("button", { name: "Simpan barang" }));
    expect(await screen.findByText("Barang PAP-0001 disimpan")).toBeTruthy();
    const kirim = log(a, "simpan_barang");
    expect(kirim).toHaveLength(1);
    expect(kirim[0]!.muatan).toEqual({
      versi: 1,
      barang: { id: null, kode: "PAP-0001", nama: "Papan Uji Satu", kategori: "Papan", satuan_dasar: "lembar", merek: "Merek Uji", stok_minimum: "5" },
      satuan: [{ id: null, satuan: "lembar", isi: "1" }, { id: null, satuan: "dus", isi: "12" }],
    });
    expect(screen.queryByRole("region", { name: "Form barang" })).toBeNull();
    const t = await teksBaris("PAP-0001");
    expect(t).toContain("Papan Uji Satu");
    expect(t).toContain("Merek Uji");
    expect(t).toContain("dus (isi 12): – / – / –");
    // the device copy that Kasir sells from has the item and its units at once
    const baris = (await a.katalogKasir(CV, 5000, 0)).filter((x) => x.kode === "PAP-0001");
    expect(baris.map((x) => [x.satuan, x.isi, x.merek])).toEqual(expect.arrayContaining([["lembar", "1", "Merek Uji"], ["dus", "12", "Merek Uji"]]));
    await waitFor(() => expect(katalogApp!.semuaBaris(CV).filter((x) => x.kode === "PAP-0001")).toHaveLength(2));
  });

  it("then 'Isi harga' opens the grid of the new units; one ubah_harga sets both Standar prices", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await isiBarangBaru(u);
    await u.click(screen.getByRole("button", { name: "Simpan barang" }));
    await screen.findByText("Barang PAP-0001 disimpan");
    await u.click(screen.getByRole("button", { name: "Isi harga" }));
    const g = await screen.findByRole("region", { name: "Ubah harga" });
    await u.type(within(g).getByLabelText("Standar lembar"), "100000");
    expect((within(g).getByLabelText("Standar lembar") as HTMLInputElement).value).toBe("100.000");
    await u.type(within(g).getByLabelText("Standar dus"), "1.100.000");
    await u.click(within(g).getByRole("button", { name: "Tinjau perubahan" }));
    expect(within(g).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Standar · lembar: – → Rp 100.000", "Standar · dus: – → Rp 1.100.000"]);
    await u.click(within(g).getByRole("button", { name: "Simpan harga" }));
    expect(await screen.findByText("Harga PAP-0001 disimpan (2 perubahan)")).toBeTruthy();
    const s = (await a.katalogKasir(CV, 5000, 0)).filter((x) => x.kode === "PAP-0001");
    const per = Object.fromEntries(s.map((x) => [x.satuan, x.hargaStandar]));
    expect(per).toEqual({ lembar: 100_000, dus: 1_100_000 });
    expect(log(a, "ubah_harga")[0]!.muatan).toEqual({
      versi: 1,
      harga: [{ satuan_jual_id: s.find((x) => x.satuan === "lembar")!.satuanJualId, tingkat: "standar", harga: 100_000 },
        { satuan_jual_id: s.find((x) => x.satuan === "dus")!.satuanJualId, tingkat: "standar", harga: 1_100_000 }],
    });
  });

  it("a code already used is refused with the database's message and the form stays; the same key goes again with the new code", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await isiBarangBaru(u, "HPL-0001");
    await u.click(screen.getByRole("button", { name: "Simpan barang" }));
    expect(await screen.findByText("Kode sudah dipakai")).toBeTruthy();
    expect(screen.getByText("KODE_SUDAH_DIPAKAI")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Form barang" })).toBeTruthy();
    await ketik(u, "Kode barang", "PAP-0002");
    await u.click(screen.getByRole("button", { name: "Simpan barang" }));
    expect(await screen.findByText("Barang PAP-0002 disimpan")).toBeTruthy();
    expect(log(a, "simpan_barang")).toHaveLength(2);
    expect(kunciUnik(a, "simpan_barang")).toBe(1);   // a refusal wrote nothing: the same key is reused for the same intent
    expect(screen.queryByText("Kode sudah dipakai")).toBeNull();
  });

  it("checks what the device can before sending: a missing name is said and nothing is sent", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await isiBarangBaru(u);
    await ketik(u, "Nama barang", "");
    await u.click(screen.getByRole("button", { name: "Simpan barang" }));
    expect(await screen.findByText("Nama barang wajib, paling banyak 100 karakter")).toBeTruthy();
    expect(log(a, "simpan_barang")).toHaveLength(0);
  });

  it("a second click while the first is on its way makes no second item and no second request", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const lepas = tahanAksi(a, "simpan_barang");
    await isiBarangBaru(u);
    const tombol = screen.getByRole("button", { name: "Simpan barang" });
    await u.click(tombol);
    await u.click(tombol);
    await u.dblClick(tombol);
    expect(log(a, "simpan_barang")).toHaveLength(1);
    lepas();
    expect(await screen.findByText("Barang PAP-0001 disimpan")).toBeTruthy();
    expect(log(a, "simpan_barang")).toHaveLength(1);
    expect((await a.katalogKasir(CV, 5000, 0)).filter((x) => x.kode === "PAP-0001" && x.satuan === "lembar")).toHaveLength(1);
  });

  it("an unknown outcome freezes the form; 'Kirim ulang' sends the same key and the item exists once", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const k = putusAksi(a, "simpan_barang");   // applied, but the answer is lost
    await isiBarangBaru(u);
    await u.click(screen.getByRole("button", { name: "Simpan barang" }));
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    const f = screen.getByRole("region", { name: "Form barang" });
    expect(within(f).getByLabelText("Kode barang").matches(":disabled")).toBe(true);   // the fieldset locks every box
    expect(screen.getByRole("button", { name: "Tambah barang" }).matches(":disabled")).toBe(true);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText("Barang PAP-0001 disimpan")).toBeTruthy();
    expect(kunciUnik(a, "simpan_barang")).toBe(1);
    const dikirim = log(a, "simpan_barang");
    expect(dikirim.length).toBeGreaterThan(1);
    for (const d of dikirim) expect(d.muatan).toEqual(dikirim[0]!.muatan);
    expect((await a.katalogKasir(CV, 5000, 0)).filter((x) => x.kode === "PAP-0001" && x.satuan === "lembar")).toHaveLength(1);
  });
});

describe("Barang: change one item (simpan_barang)", () => {
  it("the code is read-only, and a changed name sends the name only: the brand is left out when unchanged", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const f = await bukaUbah(u, "LEM-0001");
    const kode = within(f).getByLabelText("Kode barang") as HTMLInputElement;
    expect(kode.readOnly).toBe(true);
    expect(kode.value).toBe("LEM-0001");
    expect((within(f).getByLabelText("Merek") as HTMLInputElement).value).toBe("Rekat Jaya");
    await ketik(u, "Nama barang", "Lem Kuning 1 kg Baru");
    await u.click(within(f).getByRole("button", { name: "Simpan barang" }));
    expect(await screen.findByText("Barang LEM-0001 disimpan")).toBeTruthy();
    const kirim = log(a, "simpan_barang");
    expect(kirim).toHaveLength(1);
    const barang = (await satuanDari(a, CV, "LEM-0001"));
    expect(kirim[0]!.muatan).toEqual({ versi: 1, barang: { id: barang.barangId, nama: "Lem Kuning 1 kg Baru" } });
    expect("merek" in (kirim[0]!.muatan.barang as M)).toBe(false);
    expect("kode" in (kirim[0]!.muatan.barang as M)).toBe(false);
    expect(await teksBaris("LEM-0001")).toContain("Lem Kuning 1 kg Baru");
    expect(await teksBaris("LEM-0001")).toContain("Rekat Jaya");
  });

  it("clearing the brand sends null, and the item then has none", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const f = await bukaUbah(u, "LEM-0001");
    await ketik(u, "Merek", "");
    await u.click(within(f).getByRole("button", { name: "Simpan barang" }));
    await screen.findByText("Barang LEM-0001 disimpan");
    const barang = (await satuanDari(a, CV, "LEM-0001"));
    expect(log(a, "simpan_barang")[0]!.muatan).toEqual({ versi: 1, barang: { id: barang.barangId, merek: null } });
    expect(barang.merek).toBeNull();
    expect(await teksBaris("LEM-0001")).toMatch(/Lem Kuning 1 kgLem–kaleng/);
    // and the filter no longer offers it
    const filter = screen.getByRole("combobox", { name: "Filter merek" });
    expect(within(filter).queryByRole("option", { name: "Rekat Jaya" })).toBeNull();
  });

  it("a new brand is sent as text; a blank one (spaces) counts as cleared", async () => {
    const u = userEvent.setup();
    const a = await siap();
    let f = await bukaUbah(u, "ENG-0001");
    await ketik(u, "Merek", "  Engsel Jaya ");
    await u.click(within(f).getByRole("button", { name: "Simpan barang" }));
    await screen.findByText("Barang ENG-0001 disimpan");
    const eng = await satuanDari(a, CV, "ENG-0001");
    expect(log(a, "simpan_barang")[0]!.muatan).toEqual({ versi: 1, barang: { id: eng.barangId, merek: "Engsel Jaya" } });
    f = await bukaUbah(u, "ENG-0001");
    await ketik(u, "Merek", "   ");
    await u.click(within(f).getByRole("button", { name: "Simpan barang" }));
    await waitFor(() => expect(log(a, "simpan_barang")).toHaveLength(2));
    expect(log(a, "simpan_barang")[1]!.muatan).toEqual({ versi: 1, barang: { id: eng.barangId, merek: null } });
  });

  it("a form with nothing changed sends nothing", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const f = await bukaUbah(u, "LEM-0001");
    await u.click(within(f).getByRole("button", { name: "Simpan barang" }));
    expect(await screen.findByText("Tidak ada yang berubah")).toBeTruthy();
    expect(log(a, "simpan_barang")).toHaveLength(0);
  });

  it("changes a unit's isi, makes one inactive, adds a unit; only those units are sent", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const f = await bukaUbah(u, "LEM-0001");
    expect((within(f).getByLabelText("Satuan 1") as HTMLInputElement).readOnly).toBe(true);   // an existing unit is never renamed
    await ketik(u, "Isi 2", "10");                                                             // dus 12 -> 10
    await u.click(within(f).getByRole("button", { name: "Tambah satuan jual" }));
    await ketik(u, "Satuan 3", "Karton");
    await ketik(u, "Isi 3", "24");
    await u.click(within(f).getByRole("button", { name: "Simpan barang" }));
    await screen.findByText("Barang LEM-0001 disimpan");
    const dus = await satuanDari(a, CV, "LEM-0001", "dus");
    expect(log(a, "simpan_barang")[0]!.muatan).toEqual({
      versi: 1, barang: { id: dus.barangId },
      satuan: [{ id: dus.satuanJualId, satuan: "dus", isi: "10" }, { id: null, satuan: "karton", isi: "24" }],
    });
    expect(await teksBaris("LEM-0001")).toContain("dus (isi 10): 600.000");
    expect(await teksBaris("LEM-0001")).toContain("karton (isi 24): – / – / –");
    // the new unit has no Standar price: the grid is offered
    expect(screen.getByRole("button", { name: "Isi harga" })).toBeTruthy();
  });

  it("the base unit is read-only for an item that has stock, free for one that has none; a refusal of it is shown and locks it", async () => {
    const u = userEvent.setup();
    const a = await siap();
    let f = await bukaUbah(u, "LEM-0001");               // 30 in stock
    expect((within(f).getByLabelText("Satuan dasar") as HTMLInputElement).readOnly).toBe(true);
    expect(within(f).getByText("Satuan dasar tidak bisa diubah, sudah ada mutasi stok.")).toBeTruthy();
    await u.click(within(f).getByRole("button", { name: "Batal" }));
    f = await bukaUbah(u, "SKR-0430");                   // none in stock
    const dasar = within(f).getByLabelText("Satuan dasar") as HTMLInputElement;
    expect(dasar.readOnly).toBe(false);
    // the database says no anyway (it knows the movements): its message is shown, and the box goes back to the stored value and locks
    const asli = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "simpan_barang") return asli(ak, toko, kunci, muatan);
      return { ok: false, kode: "SATUAN_DASAR_TERKUNCI", pesan: "Satuan dasar tidak bisa diubah, sudah ada mutasi stok", aksi: ak, kunci, ulangan: false, ref_galat: null, data: null, rincian: null, peringatan: [] };
    });
    await ketik(u, "Satuan dasar", "pak");
    await u.click(within(f).getByRole("button", { name: "Simpan barang" }));
    expect(await screen.findByText("Satuan dasar tidak bisa diubah, sudah ada mutasi stok")).toBeTruthy();
    expect(screen.getByText("SATUAN_DASAR_TERKUNCI")).toBeTruthy();
    await waitFor(() => expect((screen.getByLabelText("Satuan dasar") as HTMLInputElement).readOnly).toBe(true));
    expect((screen.getByLabelText("Satuan dasar") as HTMLInputElement).value).toBe("bungkus");
  });

  it("a kasir never reaches the form or the grid", async () => {
    await siap("kasir@contoh.test");
    expect(await screen.findByText("Halaman barang hanya untuk pemilik.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Tambah barang" })).toBeNull();
  });
});

describe("Barang: the price grid (ubah_harga)", () => {
  it("lists only the changed cells and sends only them; one hand-checked example: 185.000 to 190.000", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const g = await bukaHarga(u, "HPL-0001");
    // the grid starts with the current prices
    expect((within(g).getByLabelText("Standar lembar") as HTMLInputElement).value).toBe("185.000");
    expect((within(g).getByLabelText("Tukang lembar") as HTMLInputElement).value).toBe("178.000");
    expect((within(g).getByLabelText("Langganan lembar") as HTMLInputElement).value).toBe("175.000");
    await ketik(u, "Standar lembar", "190000");     // 185.000 + 5.000 = 190.000
    await u.click(within(g).getByRole("button", { name: "Tinjau perubahan" }));
    expect(within(g).getByText("1 harga akan berubah:")).toBeTruthy();
    expect(within(g).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Standar · lembar: Rp 185.000 → Rp 190.000"]);
    expect(log(a, "ubah_harga")).toHaveLength(0);           // nothing is sent before "Simpan harga"
    await u.click(within(g).getByRole("button", { name: "Simpan harga" }));
    expect(await screen.findByText("Harga HPL-0001 disimpan (1 perubahan)")).toBeTruthy();
    const sj = await satuanDari(a, CV, "HPL-0001");
    expect(log(a, "ubah_harga")).toHaveLength(1);
    expect(log(a, "ubah_harga")[0]!.muatan).toEqual({ versi: 1, harga: [{ satuan_jual_id: sj.satuanJualId, tingkat: "standar", harga: 190_000 }] });
    expect(sj.hargaStandar).toBe(190_000);
    expect(sj.hargaTukang).toBe(178_000);
    expect(await teksBaris("HPL-0001")).toContain("lembar: 190.000 / 178.000 / 175.000");
  });

  it("accepts thousands dots and plain digits, flags anything else in the box, and withdraws a tier by emptying it", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const g = await bukaHarga(u, "LEM-0001");
    await ketik(u, "Standar kaleng", "55.000");
    await ketik(u, "Tukang kaleng", "");                // 50.000 withdrawn
    await ketik(u, "Langganan dus", "12ab");
    expect(within(g).getByLabelText("Langganan dus").getAttribute("aria-invalid")).toBe("true");
    await u.click(within(g).getByRole("button", { name: "Tinjau perubahan" }));
    expect(await screen.findByText(/Harga Langganan dus: rupiah bulat, angka saja/)).toBeTruthy();
    expect(log(a, "ubah_harga")).toHaveLength(0);
    await ketik(u, "Langganan dus", "");                // the dus had none: still none, not a change
    await u.click(within(g).getByRole("button", { name: "Tinjau perubahan" }));
    expect(within(g).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Standar · kaleng: Rp 52.000 → Rp 55.000", "Tukang · kaleng: Rp 50.000 → dicabut"]);
    await u.click(within(g).getByRole("button", { name: "Simpan harga" }));
    await screen.findByText("Harga LEM-0001 disimpan (2 perubahan)");
    const kaleng = await satuanDari(a, CV, "LEM-0001", "kaleng");
    expect(log(a, "ubah_harga")[0]!.muatan).toEqual({
      versi: 1, harga: [{ satuan_jual_id: kaleng.satuanJualId, tingkat: "standar", harga: 55_000 }, { satuan_jual_id: kaleng.satuanJualId, tingkat: "tukang", harga: null }],
    });
    expect([kaleng.hargaStandar, kaleng.hargaTukang, kaleng.hargaLangganan]).toEqual([55_000, null, 49_000]);
    expect(await teksBaris("LEM-0001")).toContain("kaleng: 55.000 / – / 49.000");
  });

  it("the Standar of a unit cannot be emptied: the database's message is shown and nothing is sent", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const g = await bukaHarga(u, "HPL-0001");
    await ketik(u, "Standar lembar", "");
    await u.click(within(g).getByRole("button", { name: "Tinjau perubahan" }));
    expect(await screen.findByText("Harga Standar wajib diisi (satuan lembar)")).toBeTruthy();
    expect(log(a, "ubah_harga")).toHaveLength(0);
    // a tier price alone is not enough either, for a unit that has no Standar
    await ketik(u, "Standar lembar", "185000");
    await ketik(u, "Tukang lembar", "170000");
    await u.click(within(g).getByRole("button", { name: "Tinjau perubahan" }));
    expect(within(g).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Tukang · lembar: Rp 178.000 → Rp 170.000"]);
  });

  it("when the database refuses, its message and code are shown and the confirmation stays; 'Batal' goes back and sends nothing", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const g = await bukaHarga(u, "HPL-0001");
    await ketik(u, "Standar lembar", "190000");
    await u.click(within(g).getByRole("button", { name: "Tinjau perubahan" }));
    const asli = a.aksiSekali.bind(a);
    const mata = vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "ubah_harga") return asli(ak, toko, kunci, muatan);
      return { ok: false, kode: "HARGA_STANDAR_WAJIB", pesan: "Harga Standar wajib diisi", aksi: ak, kunci, ulangan: false, ref_galat: null, data: null, rincian: null, peringatan: [] };
    });
    await u.click(within(g).getByRole("button", { name: "Simpan harga" }));
    expect(await screen.findByText("Harga Standar wajib diisi")).toBeTruthy();
    expect(screen.getByText("HARGA_STANDAR_WAJIB")).toBeTruthy();
    expect(within(g).getByRole("button", { name: "Simpan harga" })).toBeTruthy();
    await u.click(within(g).getByRole("button", { name: "Batal" }));
    expect(within(g).getByRole("button", { name: "Tinjau perubahan" })).toBeTruthy();
    expect(screen.queryByText("HARGA_STANDAR_WAJIB")).toBeNull();
    expect(mata.mock.calls.filter((c) => c[0] === "ubah_harga")).toHaveLength(1);        // only the refused try
    expect((await satuanDari(a, CV, "HPL-0001")).hargaStandar).toBe(185_000);
  });

  it("nothing changed: 'Tidak ada harga yang berubah' and nothing is sent", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const g = await bukaHarga(u, "HPL-0001");
    await u.click(within(g).getByRole("button", { name: "Tinjau perubahan" }));
    expect(await screen.findByText("Tidak ada harga yang berubah")).toBeTruthy();
    expect(log(a, "ubah_harga")).toHaveLength(0);
  });

  it("the grid opens from the item's form too", async () => {
    const u = userEvent.setup();
    await siap();
    const f = await bukaUbah(u, "HPL-0001");
    await u.click(within(f).getByRole("button", { name: "Ubah harga barang ini" }));
    expect(await screen.findByRole("region", { name: "Ubah harga" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Form barang" })).toBeNull();
  });

  it("a second click and an unknown outcome add no second price row: the same key goes again and the price is set once", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const k = putusAksi(a, "ubah_harga");     // applied, answer lost
    const g = await bukaHarga(u, "HPL-0001");
    await ketik(u, "Standar lembar", "190000");
    await u.click(within(g).getByRole("button", { name: "Tinjau perubahan" }));
    const simpan = within(g).getByRole("button", { name: "Simpan harga" });
    await u.click(simpan);
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(within(g).getByRole("button", { name: "Simpan harga" }).matches(":disabled")).toBe(true);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText("Harga HPL-0001 disimpan (1 perubahan)")).toBeTruthy();
    expect(kunciUnik(a, "ubah_harga")).toBe(1);
    expect((await satuanDari(a, CV, "HPL-0001")).hargaStandar).toBe(190_000);
    // every send of the intent is the same request (the same payload under the one key)
    const dikirim = log(a, "ubah_harga");
    expect(dikirim.length).toBeGreaterThan(1);
    for (const d of dikirim) expect(d.muatan).toEqual(dikirim[0]!.muatan);
  });

  it("a double click on 'Simpan harga' sends one request", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const lepas = tahanAksi(a, "ubah_harga");
    const g = await bukaHarga(u, "HPL-0001");
    await ketik(u, "Standar lembar", "190000");
    await u.click(within(g).getByRole("button", { name: "Tinjau perubahan" }));
    await u.dblClick(within(g).getByRole("button", { name: "Simpan harga" }));
    expect(log(a, "ubah_harga")).toHaveLength(1);
    lepas();
    expect(await screen.findByText("Harga HPL-0001 disimpan (1 perubahan)")).toBeTruthy();
    expect(log(a, "ubah_harga")).toHaveLength(1);
  });

  it("Kasir's catalogue copy reflects the new price after the save, without a reload", async () => {
    const u = userEvent.setup();
    await siap();
    const g = await bukaHarga(u, "HPL-0001");
    const sebelum = katalogApp!.semuaBaris(CV).find((x) => x.kode === "HPL-0001")!;
    expect(sebelum.hargaStandar).toBe(185_000);
    expect(katalogApp!.satuan(sebelum.barangId)[0]!.hargaStandar).toBe(185_000);
    await ketik(u, "Standar lembar", "190000");
    await u.click(within(g).getByRole("button", { name: "Tinjau perubahan" }));
    await u.click(within(g).getByRole("button", { name: "Simpan harga" }));
    await screen.findByText("Harga HPL-0001 disimpan (1 perubahan)");
    // the list the cashier sells from (the unit rows Kasir reads) carries the new price
    await waitFor(() => expect(katalogApp!.satuan(sebelum.barangId)[0]!.hargaStandar).toBe(190_000));
    expect(katalogApp!.barisSatuan(sebelum.satuanJualId)!.hargaStandar).toBe(190_000);
  });

  it("the brand change also reaches the catalogue copy at once", async () => {
    const u = userEvent.setup();
    await siap();
    const f = await bukaUbah(u, "LEM-0001");
    await ketik(u, "Merek", "Merek Baru");
    await u.click(within(f).getByRole("button", { name: "Simpan barang" }));
    await screen.findByText("Barang LEM-0001 disimpan");
    await waitFor(() => expect(katalogApp!.semuaBaris(CV).find((x) => x.kode === "LEM-0001")!.merek).toBe("Merek Baru"));
  });
});

/** What another device does meanwhile: a Standar price set straight on the fake backend. */
async function hargaDariLuar(a: AdapterPalsu, kode: string, satuan: string | undefined, tingkat: string, harga: number | null) {
  const sj = await satuanDari(a, CV, kode, satuan);
  const j = await a.aksiSekali("ubah_harga", CV, kunciBaru(), { versi: 1, harga: [{ satuan_jual_id: sj.satuanJualId, tingkat, harga }] });
  expect(j.ok).toBe(true);
}
/** A unit or the item switched off straight on the fake backend. */
async function matikan(a: AdapterPalsu, kode: string, o: { satuan?: string; barang?: boolean }) {
  const semua = (await a.katalogKasir(CV, 1000, 0)).filter((x) => x.kode === kode);
  const barang: M = { id: semua[0]!.barangId, ...(o.barang ? { aktif: false } : {}) };
  const satuan = semua.filter((x) => !o.satuan || x.satuan === o.satuan).map((x) => ({ id: x.satuanJualId, satuan: x.satuan, isi: x.isi, aktif: false }));
  const j = await a.aksiSekali("simpan_barang", CV, kunciBaru(), { versi: 1, barang, ...(o.satuan !== undefined || !o.barang ? { satuan } : {}) });
  expect(j.ok, JSON.stringify(j.rincian)).toBe(true);
}

describe("Barang: 'Periksa' after an unknown outcome refreshes the catalogue copy", () => {
  it("ubah_harga applied but its answer lost: 'Periksa' says saved and the copy and the list show 190.000, not 185.000", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const k = putusAksi(a, "ubah_harga");     // applied, answer lost
    const g = await bukaHarga(u, "HPL-0001");
    await ketik(u, "Standar lembar", "190000");
    await u.click(within(g).getByRole("button", { name: "Tinjau perubahan" }));
    await u.click(await within(g).findByRole("button", { name: "Simpan harga" }));
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(katalogApp!.semuaBaris(CV).find((x) => x.kode === "HPL-0001")!.hargaStandar).toBe(185_000);   // the old copy until the check
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText("Harga HPL-0001 disimpan (1 perubahan)")).toBeTruthy();
    await waitFor(() => expect(katalogApp!.semuaBaris(CV).find((x) => x.kode === "HPL-0001")!.hargaStandar).toBe(190_000));
    await waitFor(async () => expect(await teksBaris("HPL-0001")).toContain("lembar: 190.000 / 178.000 / 175.000"));
    expect(kunciUnik(a, "ubah_harga")).toBe(1);
    k.putus = false;
  });

  it("simpan_barang applied but its answer lost: 'Periksa' also brings the new brand into the copy and the list", async () => {
    const u = userEvent.setup();
    const a = await siap();
    putusAksi(a, "simpan_barang");
    const f = await bukaUbah(u, "LEM-0001");
    await ketik(u, "Merek", "Merek Baru");
    await u.click(within(f).getByRole("button", { name: "Simpan barang" }));
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(katalogApp!.semuaBaris(CV).find((x) => x.kode === "LEM-0001")!.merek).toBe("Rekat Jaya");
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText("Barang LEM-0001 disimpan")).toBeTruthy();
    await waitFor(() => expect(katalogApp!.semuaBaris(CV).find((x) => x.kode === "LEM-0001")!.merek).toBe("Merek Baru"));
    await waitFor(async () => expect(await teksBaris("LEM-0001")).toContain("Merek Baru"));
  });
});

describe("Barang: the grid against prices that changed meanwhile", () => {
  it("another device sets Standar to 200.000 while the grid shows 185.000: the confirmation warns and shows 200.000 as the old price", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const g = await bukaHarga(u, "HPL-0001");
    expect((within(g).getByLabelText("Standar lembar") as HTMLInputElement).value).toBe("185.000");
    await hargaDariLuar(a, "HPL-0001", undefined, "standar", 200_000);
    await ketik(u, "Standar lembar", "190000");
    await u.click(within(g).getByRole("button", { name: "Tinjau perubahan" }));
    expect(await screen.findByText("Harga berikut baru saja diubah dari tempat lain. Periksa lagi sebelum menyimpan.")).toBeTruthy();
    expect(within(g).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Standar · lembar: Rp 200.000 → Rp 190.000"]);
    await u.click(within(g).getByRole("button", { name: "Simpan harga" }));
    await screen.findByText("Harga HPL-0001 disimpan (1 perubahan)");
    const sj = await satuanDari(a, CV, "HPL-0001");
    expect(log(a, "ubah_harga").at(-1)!.muatan).toEqual({ versi: 1, harga: [{ satuan_jual_id: sj.satuanJualId, tingkat: "standar", harga: 190_000 }] });
    expect(sj.hargaStandar).toBe(190_000);
  });

  it("a cell the owner did not edit is never sent: it shows the current price after Tinjau, and no warning is raised", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const g = await bukaHarga(u, "HPL-0001");
    await hargaDariLuar(a, "HPL-0001", undefined, "tukang", 170_000);   // the grid still shows 178.000
    await ketik(u, "Standar lembar", "190000");
    await u.click(within(g).getByRole("button", { name: "Tinjau perubahan" }));
    expect(await within(g).findByText("1 harga akan berubah:")).toBeTruthy();
    expect(screen.queryByText(/baru saja diubah dari tempat lain/)).toBeNull();
    expect(within(g).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Standar · lembar: Rp 185.000 → Rp 190.000"]);
    await u.click(within(g).getByRole("button", { name: "Batal" }));
    expect((within(g).getByLabelText("Tukang lembar") as HTMLInputElement).value).toBe("170.000");
    expect((within(g).getByLabelText("Standar lembar") as HTMLInputElement).value).toBe("190.000");
  });

  it("the check of the newest prices fails: it is said, the grid stays and nothing is sent", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const g = await bukaHarga(u, "HPL-0001");
    await ketik(u, "Standar lembar", "190000");
    vi.spyOn(a, "katalogKasirSejak").mockRejectedValue(new GalatTransport("Failed to fetch"));
    await u.click(within(g).getByRole("button", { name: "Tinjau perubahan" }));
    expect(await screen.findByText("Tidak bisa memeriksa harga terbaru. Coba lagi.")).toBeTruthy();
    expect(within(g).getByRole("button", { name: "Tinjau perubahan" })).toBeTruthy();   // still the grid
    expect(within(g).queryByText("1 harga akan berubah:")).toBeNull();
    expect(log(a, "ubah_harga")).toHaveLength(0);
    // once the connection is back the same grid goes on
    vi.restoreAllMocks();
    await u.click(within(g).getByRole("button", { name: "Tinjau perubahan" }));
    expect(await within(g).findByText("1 harga akan berubah:")).toBeTruthy();
  });

  it("a unit switched off meanwhile loses its cells and is named; the other unit's change goes on", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const g = await bukaHarga(u, "LEM-0001");
    await matikan(a, "LEM-0001", { satuan: "dus" });
    await ketik(u, "Standar kaleng", "55000");
    await ketik(u, "Standar dus", "650000");
    await u.click(within(g).getByRole("button", { name: "Tinjau perubahan" }));
    expect(await within(g).findByText("1 harga akan berubah:")).toBeTruthy();
    expect(within(g).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Standar · kaleng: Rp 52.000 → Rp 55.000"]);
    expect(screen.getByText(/Satuan dus tidak aktif lagi atau sudah tidak ada/)).toBeTruthy();
    await u.click(within(g).getByRole("button", { name: "Simpan harga" }));
    await screen.findByText("Harga LEM-0001 disimpan (1 perubahan)");
    expect((await satuanDari(a, CV, "LEM-0001", "dus")).hargaStandar).toBe(600_000);
  });
});

describe("Barang: the active flags are shown only as far as the catalogue knows them", () => {
  it("an active item whose units are all off reads 'Nonaktif (barang atau satuannya)' and its form offers only 'Aktifkan lagi'", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", (x) => matikan(x, "LEM-0001", {}));
    expect(await teksBaris("LEM-0001")).toContain("Nonaktif (barang atau satuannya)");
    const f = await bukaUbah(u, "LEM-0001");
    expect(within(f).queryByLabelText("Aktif")).toBeNull();
    expect(within(f).queryByLabelText("Satuan 1 aktif")).toBeNull();
    expect(within(f).getAllByText("Nonaktif (barang atau satuannya)").length).toBeGreaterThan(0);
    await u.click(within(f).getByRole("button", { name: "Simpan barang" }));
    expect(await screen.findByText("Tidak ada yang berubah")).toBeTruthy();
    expect(log(a, "simpan_barang")).toHaveLength(1);        // only the set-up above
  });

  it("an inactive item is the same: no unit is shown as individually off, and no tick is offered", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test", (x) => matikan(x, "SKR-0430", { barang: true }));
    expect(await teksBaris("SKR-0430")).toContain("Nonaktif (barang atau satuannya)");
    expect(await teksBaris("SKR-0430")).not.toContain("(nonaktif)");
    const f = await bukaUbah(u, "SKR-0430");
    expect(within(f).queryByLabelText("Aktif")).toBeNull();
  });

  it("[rev 3.56] an item switched off in the form is switched on again with 'Aktifkan lagi'; its only unit is ticked by itself", async () => {
    const u = userEvent.setup();
    const a = await siap();
    let f = await bukaUbah(u, "SKR-0430");
    await u.click(within(f).getByLabelText("Aktif"));
    await u.click(within(f).getByRole("button", { name: "Simpan barang" }));
    await screen.findByText("Barang SKR-0430 disimpan");
    await waitFor(async () => expect(await teksBaris("SKR-0430")).toContain("Nonaktif (barang atau satuannya)"));
    f = await bukaUbah(u, "SKR-0430");
    await u.click(within(f).getByLabelText("Aktifkan lagi"));
    expect(within(f).getByLabelText<HTMLInputElement>("Satuan 1 aktif").checked).toBe(true);
    await u.click(within(f).getByRole("button", { name: "Simpan barang" }));
    await waitFor(async () => expect((await satuanDari(a, CV, "SKR-0430")).aktif).toBe(true));
    const sj = await satuanDari(a, CV, "SKR-0430");
    expect(log(a, "simpan_barang").at(-1)!.muatan).toEqual({ versi: 1, barang: { id: sj.barangId, aktif: true }, satuan: [{ id: sj.satuanJualId, satuan: sj.satuan, isi: "1", aktif: true }] });
    await waitFor(async () => expect(await teksBaris("SKR-0430")).not.toContain("Nonaktif"));
  });

  it("[rev 3.56] with several units the owner ticks those to sell again (at least one); a unit left unticked is saved as off", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", (x) => matikan(x, "LEM-0001", { barang: true }));
    const f = await bukaUbah(u, "LEM-0001");
    await u.click(within(f).getByLabelText("Aktifkan lagi"));
    expect([1, 2].map((i) => within(f).getByLabelText<HTMLInputElement>(`Satuan ${i} aktif`).checked)).toEqual([false, false]);
    await u.click(within(f).getByRole("button", { name: "Simpan barang" }));
    expect(await screen.findByText("Centang paling sedikit satu satuan yang dijual lagi")).toBeTruthy();
    expect(log(a, "simpan_barang")).toHaveLength(1);        // only the set-up above
    await u.click(within(f).getByLabelText("Satuan 1 aktif"));
    await u.click(within(f).getByRole("button", { name: "Simpan barang" }));
    await screen.findByText("Barang LEM-0001 disimpan");
    expect([(await satuanDari(a, CV, "LEM-0001", "kaleng")).aktif, (await satuanDari(a, CV, "LEM-0001", "dus")).aktif]).toEqual([true, false]);
  });

  it("an item with one active unit is known to be active: its off unit is off by itself and can be ticked", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", (x) => matikan(x, "LEM-0001", { satuan: "dus" }));
    const t = await teksBaris("LEM-0001");
    expect(t).toContain("dus (isi 12) (nonaktif)");
    expect(t).toContain("Aktif");
    expect(t).not.toContain("Nonaktif");
    const f = await bukaUbah(u, "LEM-0001");
    expect((within(f).getByLabelText("Aktif") as HTMLInputElement).checked).toBe(true);
    expect((within(f).getByLabelText("Satuan 2 aktif") as HTMLInputElement).checked).toBe(false);
    await u.click(within(f).getByLabelText("Satuan 2 aktif"));
    await u.click(within(f).getByRole("button", { name: "Simpan barang" }));
    await screen.findByText("Barang LEM-0001 disimpan");
    const dus = await satuanDari(a, CV, "LEM-0001", "dus");
    expect(dus.aktif).toBe(true);
  });
});

describe("Barang: a refused base unit", () => {
  it("shows the action's message, puts the stored unit back and keeps the other edits; the next save sends them without the base unit", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const f = await bukaUbah(u, "SKR-0430");
    const asli = a.aksiSekali.bind(a);
    let dikirim: M[] = [];
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "simpan_barang") return asli(ak, toko, kunci, muatan);
      dikirim.push(muatan);
      if ((muatan.barang as M).satuan_dasar !== undefined) {
        return { ok: false, kode: "SATUAN_DASAR_TERKUNCI", pesan: "Satuan dasar tidak bisa diubah, sudah ada mutasi stok", aksi: ak, kunci, ulangan: false, ref_galat: null, data: null, rincian: null, peringatan: [] };
      }
      return asli(ak, toko, kunci, muatan);
    });
    await ketik(u, "Nama barang", "Sekrup Nama Baru");
    await ketik(u, "Satuan dasar", "pak");
    await u.click(within(f).getByRole("button", { name: "Simpan barang" }));
    expect(await screen.findByText("Satuan dasar tidak bisa diubah, sudah ada mutasi stok")).toBeTruthy();
    await waitFor(() => expect((screen.getByLabelText("Satuan dasar") as HTMLInputElement).value).toBe("bungkus"));
    expect((screen.getByLabelText("Nama barang") as HTMLInputElement).value).toBe("Sekrup Nama Baru");
    expect(await screen.findByText("Satuan dasar tidak bisa diubah, sudah ada mutasi stok.")).toBeTruthy();
    dikirim = [];
    await u.click(within(screen.getByRole("region", { name: "Form barang" })).getByRole("button", { name: "Simpan barang" }));
    expect(await screen.findByText("Barang SKR-0430 disimpan")).toBeTruthy();
    expect(dikirim).toHaveLength(1);
    expect(dikirim[0]!.barang).toEqual({ id: expect.any(String), nama: "Sekrup Nama Baru" });
  });
});

describe("Barang form: the quantity boxes show dots while typed", () => {
  it("Isi and Stok minimum: 1250 typed digit by digit shows 1.250 after the 4th key (Stok minimum keeps whole numbers)", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test");
    await isiBarangBaru(u);
    for (const label of ["Isi 2", "Stok minimum"]) {
      const e = screen.getByLabelText(label) as HTMLInputElement;
      await u.clear(e);
      const nilai: string[] = [];
      for (const ch of "1250") { await u.type(e, ch); nilai.push(e.value); }
      expect(nilai, label).toEqual(["1", "12", "125", "1.250"]);
    }
    const isi = screen.getByLabelText("Isi 2") as HTMLInputElement;
    await u.clear(isi);
    for (const ch of "0,5") await u.type(isi, ch);
    expect(isi.value).toBe("0,5");   // a decimal isi is as before
    await u.type(screen.getByLabelText("Stok minimum"), ",7");
    expect((screen.getByLabelText("Stok minimum") as HTMLInputElement).value).toBe("12.507");   // the comma never reaches a whole-number field
  });
});
