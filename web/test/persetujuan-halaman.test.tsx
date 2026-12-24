// The page /persetujuan (hal/Persetujuan.tsx): each kind of request shows its figures, a decision is sent only from its confirmation,
// a note belongs to one request, and a refresh never moves or swaps the card being acted on. The requests are built here, as the asking
// screens and minta_persetujuan make them; every name, number and amount is invented.
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Jawaban, PESAN_KODE } from "@pos/kontrak";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PELANGGAN_UMUM_ID, type Persetujuan } from "../src/data/jenis.ts";
import { Katalog, PenyimpanMemori } from "../src/data/katalog.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2 } from "./bantu.ts";

/** The page's 10-second refresh, run by the test itself. */
let segarkan: (() => void)[] = [];
/** The 10-second limits of the side reads that are running now, run by the test itself: a limit the page clears is no longer here. */
const batasBaca = new Map<unknown, () => void>();
beforeEach(() => {
  segarkan = [];
  batasBaca.clear();
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
  const asli = globalThis.setInterval;
  vi.spyOn(globalThis, "setInterval").mockImplementation(((f: () => void, ms?: number, ...x: unknown[]) => {
    if (ms === 10_000) { segarkan.push(f); return asli(() => undefined, 1_000_000); }
    return asli(f, ms, ...x);
  }) as typeof setInterval);
  const [asliTunda, asliHapus] = [globalThis.setTimeout, globalThis.clearTimeout];
  vi.spyOn(globalThis, "setTimeout").mockImplementation(((f: () => void, ms?: number, ...x: unknown[]) => {
    if (ms !== 10_000) return asliTunda(f, ms, ...x);
    const t = asliTunda(() => undefined, 1_000_000);
    batasBaca.set(t, f);
    return t;
  }) as typeof setTimeout);
  vi.spyOn(globalThis, "clearTimeout").mockImplementation((t) => { batasBaca.delete(t); asliHapus(t as never); });
});
afterEach(() => { vi.restoreAllMocks(); Reflect.deleteProperty(document, "visibilityState"); sessionStorage.clear(); });

const minta = (o: Partial<Persetujuan> & { id: string; jenisAksi: string }): Persetujuan => ({
  notaId: null, notaNomor: null, nilaiBanding: null, nilaiSelisih: null, alasan: `Alasan ${o.id}`, rincian: null, dimintaOleh: "uid-lain", dimintaOlehNama: "Kasir Contoh",
  kedaluwarsaPada: "2026-12-07T05:00:00Z", dibuatPada: "2026-12-07T02:00:00Z", ...o,
});
const diskon = (id: string, dibuatPada = "2026-12-07T02:00:00Z") =>
  minta({ id, jenisAksi: "diskon", nilaiBanding: 105_000, nilaiSelisih: 15_000, rincian: { total_tampil: 105_000, jumlah: 15_000, subtotal: 120_000, kunci_perangkat: "k-rahasia" }, dibuatPada });

const OK = { ok: true, kode: "OK", pesan: "", aksi: "putuskan_persetujuan", kunci: "k", ulangan: false, ref_galat: null, data: {}, rincian: null, peringatan: [] } as unknown as Jawaban<never>;
const TOLAK = { ...OK, ok: false, kode: "BATAS_PERSETUJUAN_LEWAT", data: null } as unknown as Jawaban<never>;

/** The page as the owner, with `isi.daftar` as what the store's read answers (changed by the test between two refreshes). */
async function buka(daftar: Persetujuan[], siap?: (a: AdapterPalsu) => void) {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("pemilik@contoh.test", "sandi123");
  const isi = { daftar };
  const baca = vi.spyOn(a, "persetujuanMenunggu").mockImplementation(async () => [...isi.daftar]);
  vi.spyOn(a, "persetujuanMenungguPemilik").mockResolvedValue([]);
  const putus = vi.spyOn(a, "putuskanPersetujuan").mockResolvedValue(OK);
  siap?.(a);
  render(
    <MemoryRouter initialEntries={["/persetujuan"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  await screen.findByText(`Alasan ${daftar[0]!.id}`);
  return { a, isi, putus, baca };
}
const kartu = (id: string) => screen.getByText(`Alasan ${id}`).closest("li") as HTMLElement;
const urutan = () => within(screen.getByRole("list", { name: "Permintaan persetujuan" })).getAllByRole("listitem").map((x) => /Alasan (r\d)/.exec(x.textContent ?? "")![1]);
const tombol = (id: string, nama: "Setujui" | "Tolak") => within(kartu(id)).getByRole("button", { name: nama }) as HTMLButtonElement;
const catatan = (id: string) => within(kartu(id)).getByLabelText("Catatan") as HTMLInputElement;
const detak = () => act(async () => { for (const f of segarkan) f(); });
/** Ten seconds pass for every side read that is still running. */
const sepuluhDetik = () => act(async () => { const f = [...batasBaca.values()]; batasBaca.clear(); for (const x of f) x(); });
type U = ReturnType<typeof userEvent.setup>;
const pilihToko = (u: U, toko: string) => u.selectOptions(screen.getByLabelText("Toko"), toko);
const idPo = (nomor: string) => `7d000000-0000-4000-8000-00000000000${nomor === "PO-SATU" ? 1 : 2}`;
/** A waiting purchase order of a store. */
const po = (toko: string, nomor: string) => ({
  id: idPo(nomor), tokoId: toko, nomor, supplierNama: "Supplier Contoh", total: 5_000_000, jumlahBaris: 2, hargaTermasukPpn: true, catatan: null,
  dibuatOlehNama: "Admin Contoh", dibuatPada: "2026-12-07T02:00:00Z", status: "menunggu", keputusan: null, akhir: null,
}) as never;
const poDiputus = (nomor: string) => ({ ...OK, aksi: "putuskan_po", data: { pesanan_pembelian: { id: idPo(nomor), nomor, status: "disetujui" } } }) as never;
const keputusanPo = (nomor: string) => screen.queryByRole("group", { name: `Keputusan PO ${nomor}` });
/** Presses the decision on a card and confirms it. */
const putuskan = async (u: U, id: string, nama: "Setujui" | "Tolak" = "Setujui") => {
  await u.click(tombol(id, nama));
  await u.click(await screen.findByRole("button", { name: nama === "Setujui" ? "Ya, setujui" : "Ya, tolak" }));
};
const putusJaringan = () => new GalatTransport("Failed to fetch");
const sesiHabis = () => new GalatTransport("unauthenticated", "unauthenticated", 401);
/** The labelled figures of a card. */
const angka = (id: string) => {
  const dl = within(kartu(id)).queryByTestId("angka-permintaan");
  return dl ? Object.fromEntries([...dl.querySelectorAll("dt")].map((t) => [t.textContent, t.nextElementSibling!.textContent])) : null;
};

describe("/persetujuan: the figures of each kind", () => {
  it.each<[string, Partial<Persetujuan>, Record<string, string>]>([
    ["diskon", { nilaiBanding: 105_000, nilaiSelisih: 15_000, rincian: { total_tampil: 105_000, jumlah: 15_000, subtotal: 120_000 } },
      { Diskon: "Rp 15.000 (12,5% dari subtotal)", Subtotal: "Rp 120.000", "Total nota": "Rp 105.000" }],
    // without the subtotal no percentage is made up
    ["diskon", { nilaiBanding: 105_000, rincian: { jumlah: 15_000 } }, { Diskon: "Rp 15.000", "Total nota": "Rp 105.000" }],
    ["diskon", { nilaiBanding: 20_000, rincian: { jumlah: 10_000, subtotal: 30_000 } }, { Diskon: "Rp 10.000 (33,33% dari subtotal)", Subtotal: "Rp 30.000", "Total nota": "Rp 20.000" }],
    ["ongkir", { nilaiBanding: 900_000, rincian: { total_tampil: 900_000, ongkir: 600_000 } }, { "Ongkos kirim": "Rp 600.000", "Total nota": "Rp 900.000" }],
    ["tingkat_murah", { nilaiBanding: 90_000, rincian: { total_tampil: 90_000, tingkat_harga: "langganan" } }, { "Tingkat harga": "Langganan", "Total nota": "Rp 90.000" }],
    ["tempo_lewat", { nilaiBanding: 700_000, rincian: { total_tampil: 700_000, pelanggan_id: "p-rahasia", saldo: 4_500_000, limit: 5_000_000 } },
      { Pelanggan: "Pelanggan Contoh", "Tagihan lewat tempo": "Rp 300.000", "Utang pelanggan sekarang": "Rp 4.800.000", "Limit tempo": "Rp 6.000.000", "Nota baru": "Rp 700.000" }],
    // without a customer nothing can be read: the till's figures, said to be unchecked
    ["tempo_lewat", { nilaiBanding: 700_000, rincian: { saldo: 0, limit: null } },
      { "Utang pelanggan sekarang": "Rp 0", "Limit tempo": "belum ada", Perhatian: "Utang dan limit dari kasir, belum diperiksa", "Nota baru": "Rp 700.000" }],
    // the old total is known only when it was the larger one
    ["koreksi", { notaNomor: "INV-261207-001", nilaiBanding: 500_000, nilaiSelisih: -120_000, rincian: { pelanggan_id: PELANGGAN_UMUM_ID, pengganti: { total_tampil: 380_000, baris: [{}, {}] } } },
      { "Pelanggan nota pengganti": "Umum", "Total lama": "Rp 500.000", "Total baru": "Rp 380.000", "Uang kembali": "Rp 120.000", "Isi nota baru": "2 baris" }],
    ["koreksi", { notaNomor: "INV-261207-002", nilaiBanding: 380_000, nilaiSelisih: 30_000, rincian: { pelanggan_id: PELANGGAN_UMUM_ID, pengganti: { total_tampil: 380_000 } } }, { "Pelanggan nota pengganti": "Umum", "Total baru": "Rp 380.000", "Kurang bayar": "Rp 30.000" }],
    ["koreksi", { notaNomor: "INV-261207-003", nilaiBanding: 380_000, nilaiSelisih: 0, rincian: { pelanggan_id: PELANGGAN_UMUM_ID, pengganti: { total_tampil: 380_000 } } }, { "Pelanggan nota pengganti": "Umum", "Total baru": "Rp 380.000", Selisih: "Tidak ada selisih" }],
    ["batalkan", { notaNomor: "INV-261207-004", nilaiBanding: 250_000, nilaiSelisih: -250_000, rincian: { total: 250_000 } }, { "Total nota": "Rp 250.000", "Uang kembali": "Rp 250.000" }],
    ["batalkan", { notaNomor: "INV-261207-005", nilaiBanding: 250_000, nilaiSelisih: 0, rincian: { total: 250_000 } }, { "Total nota": "Rp 250.000", "Uang kembali": "Rp 0" }],
    ["kas_keluar", { nilaiBanding: 750_000, rincian: { jumlah: 750_000, jenis: "pembelian_tunai" } }, { Jumlah: "Rp 750.000", Jenis: "Pembelian tunai" }],
    ["nota_kertas", { nilaiBanding: 320_000, rincian: { total_tampil: 320_000, nomor_kertas: "K-0007", tanggal_kertas: "2026-12-05" } },
      { "Nomor nota kertas": "K-0007", "Tanggal nota kertas": "05-12-2026", "Total nota": "Rp 320.000" }],
    ["pembelian", { nilaiBanding: 2_000_000, rincian: { supplier_id: "s-rahasia", nomor_nota: "SJ-10", tanggal_nota: "2026-12-06", cara_bayar: "tempo", jatuh_tempo: "2027-01-05", baris: [{}, {}, {}], bayar: null, catatan: null } },
      { Supplier: "Supplier Contoh", "Nomor nota": "SJ-10", "Tanggal nota": "06-12-2026", Isi: "3 baris", Total: "Rp 2.000.000", "Jatuh tempo": "05-01-2027" }],
    ["koreksi_pembelian", { nilaiBanding: 2_000_000, rincian: { pengganti: { nomor_nota: "SJ-10", total_tampil: 1_500_000, baris: [{}] } } }, { "Nomor nota": "SJ-10", Isi: "1 baris", "Total lama": "Rp 2.000.000", "Total baru": "Rp 1.500.000" }],
    ["batalkan_pembelian", { nilaiBanding: 2_000_000, rincian: { nomor_nota: "SJ-10", total: 2_000_000 } }, { "Nomor nota": "SJ-10", Total: "Rp 2.000.000" }],
    ["pembagian_ongkir", { nilaiBanding: 400_000, rincian: { nomor_tagihan: "EK-3", tanggal_tagihan: "2026-12-06", bayar: { tempat: "rekening", jumlah: 400_000 }, catatan: "dua koli" } },
      { "Nomor tagihan": "EK-3", "Tanggal tagihan": "06-12-2026", Jumlah: "Rp 400.000", Dibayar: "Rp 400.000 dari Rekening", "Catatan dokumen": "dua koli" }],
    ["batalkan_pembagian_ongkir", { nilaiBanding: 400_000, rincian: { nomor: "EK-3", jumlah: 400_000 } }, { "Nomor tagihan": "EK-3", Jumlah: "Rp 400.000" }],
    ["bayar_supplier", { nilaiBanding: 900_000, rincian: { tempat: "kas", jumlah: 900_000, alokasi: [{}, {}], referensi: "TRX-1", catatan: null } }, { Jumlah: "Rp 900.000", "Bayar dari": "Kas kantor", Untuk: "2 tagihan", Referensi: "TRX-1" }],
    ["batalkan_pembayaran_supplier", { nilaiBanding: 900_000, rincian: { tempat: "laci", jumlah: 900_000 } }, { Jumlah: "Rp 900.000", "Dibayar dari": "Laci" }],
  ])("%s", async (jenisAksi, o, harap) => {
    await buka([minta({ id: "r1", jenisAksi, ...o })], (a) => {
      vi.spyOn(a, "pelangganById").mockResolvedValue({ nama: "Pelanggan Contoh", saldoLewat: 300_000, saldoTempo: 4_800_000, tempoAktif: true, limitTempo: 6_000_000, lamaTempoHari: 30 } as never);
      vi.spyOn(a, "daftarSupplier").mockResolvedValue([{ id: "s-rahasia", nama: "Supplier Contoh" }] as never);
    });
    await waitFor(() => expect(angka("r1")).toEqual(harap));
    if (o.notaNomor) expect(kartu("r1").textContent).toContain(o.notaNomor);
    // an id, or a key without a name here, is not shown raw
    expect(kartu("r1").textContent).not.toMatch(/rahasia|_/);
  });

  it("a stock adjustment and a manual price name the item from the device's catalogue copy", async () => {
    const bantu = new AdapterPalsu({ sekarang: () => SEKARANG });
    await bantu.masuk("pemilik@contoh.test", "sandi123");
    const s = (await bantu.katalogKasir(CV, 1000, 0))[0]!;
    const item = { kode: s.kode, nama: s.nama, satuanDasar: s.satuanDasar };
    vi.spyOn(Katalog.prototype, "barang").mockImplementation((id) => (id === s.barangId ? (item as never) : null));
    vi.spyOn(Katalog.prototype, "barisSatuan").mockImplementation((id) => (id === s.satuanJualId ? s : null));
    await buka([
      minta({ id: "r1", jenisAksi: "penyesuaian_stok", nilaiBanding: 0, rincian: { barang_id: s.barangId, arah: "kurang", qty: "2.500", retur_toqoo: false } }),
      minta({ id: "r2", jenisAksi: "harga_manual", nilaiBanding: 80_000, rincian: { satuan_jual_id: s.satuanJualId, harga: 40_000 } }),
      minta({ id: "r3", jenisAksi: "penyesuaian_stok", nilaiBanding: 0, rincian: { barang_id: "x-rahasia", arah: "tambah", qty: "3", retur_toqoo: true } }),
    ]);
    expect(angka("r1")).toEqual({ Barang: `${s.kode} · ${s.nama}`, Stok: `kurang 2,5 ${s.satuanDasar}` });
    expect(kartu("r1").textContent).not.toContain("Rp 0");
    expect(angka("r2")).toEqual({ Barang: `${s.nama} (${s.satuan})`, "Harga manual": "Rp 40.000", "Total nota": "Rp 80.000" });
    expect(angka("r3")).toEqual({ Barang: "Nama barang belum terbaca di perangkat ini", Stok: "tambah 3", "Retur penjualan Toqoo": "ya" });
  });

  it("a kind this screen does not know shows its amount and no raw key", async () => {
    await buka([minta({ id: "r1", jenisAksi: "jenisbaru", nilaiBanding: 123_000, rincian: { kunci_asing: "rahasia" } })]);
    expect(angka("r1")).toBeNull();
    expect(within(kartu("r1")).getByText("Rp 123.000")).toBeTruthy();
    expect(kartu("r1").textContent).not.toMatch(/kunci_asing|rahasia/);
  });
});

describe("/persetujuan: a decision is confirmed first", () => {
  it("Setujui sends nothing until confirmed; Kembali sends nothing; each confirmation has its own key", async () => {
    const u = userEvent.setup();
    const { putus } = await buka([diskon("r1"), diskon("r2")]);
    await u.click(tombol("r1", "Setujui"));
    const d = await screen.findByRole("dialog", { name: "Setujui permintaan ini?" });
    expect(within(d).getByText("Diskon nota · Diskon Rp 15.000 (12,5% dari subtotal) · Total nota Rp 105.000 · dari Kasir Contoh")).toBeTruthy();
    expect(putus).not.toHaveBeenCalled();
    await u.click(within(d).getByRole("button", { name: "Kembali" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(putus).not.toHaveBeenCalled();

    await u.click(tombol("r1", "Setujui"));
    await u.click(await screen.findByRole("button", { name: "Ya, setujui" }));
    expect(await screen.findByText("Disetujui: Diskon nota · Rp 15.000")).toBeTruthy();
    await u.click(tombol("r2", "Tolak"));
    await u.click(within(await screen.findByRole("dialog", { name: "Tolak permintaan ini?" })).getByRole("button", { name: "Ya, tolak" }));
    expect(await screen.findByText("Ditolak: Diskon nota · Rp 15.000")).toBeTruthy();
    expect(putus.mock.calls.map(([x]) => [x.toko, x.permintaan_id, x.keputusan, x.cara, x.catatan])).toEqual([[CV, "r1", "disetujui", "ponsel", null], [CV, "r2", "ditolak", "ponsel", null]]);
    expect(putus.mock.calls[0]![0].kunci).not.toBe(putus.mock.calls[1]![0].kunci);
  });

  it("while the decision is sent every button is off, also when a refresh no longer lists the request", async () => {
    const u = userEvent.setup();
    const { putus, isi } = await buka([diskon("r1"), diskon("r2")]);
    let jawab!: (j: Jawaban<never>) => void;
    putus.mockImplementation(() => new Promise((r) => { jawab = r; }));
    await u.click(tombol("r1", "Setujui"));
    const ya = await screen.findByRole("button", { name: "Ya, setujui" }) as HTMLButtonElement;
    await u.dblClick(ya);
    expect(putus).toHaveBeenCalledTimes(1);
    expect(ya.disabled).toBe(true);
    for (const t of [tombol("r1", "Setujui"), tombol("r1", "Tolak"), screen.getByRole("button", { name: "Kembali" }) as HTMLButtonElement]) expect(t.disabled).toBe(true);
    // the database has the decision, its answer is still on the way: that is not "decided elsewhere"
    isi.daftar = [diskon("r2")];
    await detak();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.queryByText(/sudah diputuskan/)).toBeNull();
    await act(async () => { jawab(OK); });
    expect(await screen.findByText("Disetujui: Diskon nota · Rp 15.000")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(urutan()).toEqual(["r2"]);
    expect(tombol("r2", "Setujui").disabled).toBe(false);
  });

  it("a refusal and a lost connection keep the card and its note, and show the message; the next try has a new key", async () => {
    const u = userEvent.setup();
    const { putus } = await buka([diskon("r1")]);
    await u.type(catatan("r1"), "catatan satu");
    const setujui = async () => { await u.click(tombol("r1", "Setujui")); await u.click(await screen.findByRole("button", { name: "Ya, setujui" })); };
    putus.mockResolvedValueOnce(TOLAK);
    await setujui();
    expect((await screen.findByText("BATAS_PERSETUJUAN_LEWAT")).closest("[role=alert]")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(catatan("r1").value).toBe("catatan satu");
    expect(tombol("r1", "Setujui").disabled).toBe(false);
    putus.mockRejectedValueOnce(putusJaringan());
    await setujui();
    expect(await screen.findByText("Hasil belum diketahui. Daftar dibaca ulang.")).toBeTruthy();
    expect(screen.queryByText("BATAS_PERSETUJUAN_LEWAT")).toBeNull();
    expect(catatan("r1").value).toBe("catatan satu");
    expect(tombol("r1", "Setujui").disabled).toBe(false);
    expect(new Set(putus.mock.calls.map(([x]) => x.kunci)).size).toBe(2);
  });
});

describe("/persetujuan: one note per request", () => {
  it("a note typed on one card is not on another and is not sent with another", async () => {
    const u = userEvent.setup();
    const { putus } = await buka([diskon("r1"), diskon("r2")]);
    await u.type(catatan("r1"), "hanya untuk satu");
    expect(catatan("r2").value).toBe("");
    await u.click(tombol("r2", "Setujui"));
    expect(within(await screen.findByRole("dialog")).queryByText(/hanya untuk satu/)).toBeNull();
    await u.click(screen.getByRole("button", { name: "Ya, setujui" }));
    await waitFor(() => expect(putus).toHaveBeenCalledTimes(1));
    expect(putus.mock.calls[0]![0]).toMatchObject({ permintaan_id: "r2", catatan: null });
    await waitFor(() => expect(tombol("r1", "Setujui").disabled).toBe(false));
    expect(catatan("r1").value).toBe("hanya untuk satu");
    await u.click(tombol("r1", "Tolak"));
    expect(within(await screen.findByRole("dialog")).getByText("Catatan: hanya untuk satu")).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Ya, tolak" }));
    await waitFor(() => expect(putus).toHaveBeenCalledTimes(2));
    expect(putus.mock.calls[1]![0]).toMatchObject({ permintaan_id: "r1", catatan: "hanya untuk satu" });
  });

  it("the note is cleared when its request leaves the list", async () => {
    const u = userEvent.setup();
    const { isi } = await buka([diskon("r1"), diskon("r2")]);
    await u.type(catatan("r1"), "sebentar");
    await u.click(screen.getByRole("heading", { name: "Persetujuan" }));   // the cursor leaves the box
    isi.daftar = [diskon("r2")];
    await detak();
    expect(urutan()).toEqual(["r2"]);
    isi.daftar = [diskon("r1"), diskon("r2")];
    await detak();
    expect(catatan("r1").value).toBe("");
  });
});

describe("/persetujuan: the list does not jump while the person acts", () => {
  const baru = () => diskon("r9", "2026-12-07T02:30:00Z");

  it("a refresh with a newer request leaves the dialog and the card where they are; the newest is first again afterwards", async () => {
    const u = userEvent.setup();
    const { isi, putus } = await buka([diskon("r1"), diskon("r2")]);
    await u.click(tombol("r2", "Setujui"));
    isi.daftar = [baru(), diskon("r1"), diskon("r2")];
    await detak();
    expect(urutan()).toEqual(["r1", "r2", "r9"]);
    await u.click(screen.getByRole("button", { name: "Ya, setujui" }));
    await waitFor(() => expect(putus).toHaveBeenCalledTimes(1));
    expect(putus.mock.calls[0]![0].permintaan_id).toBe("r2");
    isi.daftar = [baru(), diskon("r1")];
    await detak();
    expect(urutan()).toEqual(["r9", "r1"]);
  });

  it("a request decided elsewhere while its dialog is open: the dialog says so, nothing can be sent, and closing it drops the card", async () => {
    const u = userEvent.setup();
    const { isi, putus } = await buka([diskon("r1"), diskon("r2")]);
    await u.click(tombol("r1", "Setujui"));
    isi.daftar = [diskon("r2")];
    await detak();
    const d = screen.getByRole("dialog");
    expect(within(d).getByText("Permintaan ini sudah diputuskan atau sudah kedaluwarsa.")).toBeTruthy();
    expect((within(d).getByRole("button", { name: "Ya, setujui" }) as HTMLButtonElement).disabled).toBe(true);
    expect(urutan()).toEqual(["r1", "r2"]);
    await u.click(within(d).getByRole("button", { name: "Kembali" }));
    await waitFor(() => expect(urutan()).toEqual(["r2"]));
    expect(putus).not.toHaveBeenCalled();
  });

  it("while a note is being typed the card stays; decided elsewhere, it says so and cannot be decided; it leaves once the cursor is out", async () => {
    const u = userEvent.setup();
    const { isi } = await buka([diskon("r1"), diskon("r2")]);
    await u.type(catatan("r2"), "sedang");
    isi.daftar = [baru(), diskon("r1")];
    await detak();
    expect(urutan()).toEqual(["r1", "r2", "r9"]);
    expect(catatan("r2").value).toBe("sedang");
    expect(document.activeElement).toBe(catatan("r2"));
    expect(within(kartu("r2")).getByText("Permintaan ini sudah diputuskan atau sudah kedaluwarsa.")).toBeTruthy();
    expect(tombol("r2", "Setujui").disabled).toBe(true);
    expect(tombol("r1", "Setujui").disabled).toBe(false);
    await u.click(screen.getByRole("heading", { name: "Persetujuan" }));
    await detak();
    expect(urutan()).toEqual(["r9", "r1"]);
  });

  it("a list read that comes back late does not replace a newer one", async () => {
    const { baca } = await buka([diskon("r1")]);
    let lambat!: (x: Persetujuan[]) => void;
    baca.mockImplementationOnce(() => new Promise((r) => { lambat = r; }));
    await detak();
    baca.mockResolvedValueOnce([baru(), diskon("r1")]);
    await detak();
    expect(urutan()).toEqual(["r9", "r1"]);
    await act(async () => { lambat([diskon("r1")]); });
    expect(urutan()).toEqual(["r9", "r1"]);
  });

  it("a PO read started before the owner's decision does not bring the decided PO back, whichever read answers first", async () => {
    const u = userEvent.setup();
    const lambat: ((x: never[]) => void)[] = [];
    let menunggu = [po(CV, "PO-SATU")];
    let tahan = 0;
    await buka([diskon("r1")], (a) => {
      vi.spyOn(a, "poMenunggu").mockImplementation((t) => {
        if (t !== CV) return Promise.resolve([]);
        if (tahan > 0) { tahan--; return new Promise((r) => { lambat.push(r); }); }
        return Promise.resolve(menunggu);
      });
      vi.spyOn(a, "aksiSekali").mockImplementation((async () => { menunggu = []; return poDiputus("PO-SATU"); }) as never);
    });
    await screen.findByText("PO-SATU");
    tahan = 2;
    await detak();
    await detak();
    expect(lambat).toHaveLength(2);
    await u.click(within(keputusanPo("PO-SATU")!).getByRole("button", { name: "Setujui" }));
    await screen.findByText("PO PO-SATU disetujui");
    await waitFor(() => expect(keputusanPo("PO-SATU")).toBeNull());
    for (const f of lambat) await act(async () => { f([po(CV, "PO-SATU")]); });
    expect(keputusanPo("PO-SATU")).toBeNull();
  });

  it("another store chosen: the dialog closes, the first store's requests are gone, and nothing is sent", async () => {
    const u = userEvent.setup();
    const { baca, putus } = await buka([diskon("r1")]);
    await u.click(tombol("r1", "Setujui"));
    baca.mockImplementation(async (toko) => (toko === CV ? [diskon("r1")] : [diskon("r5")]));
    const pilihan = screen.getAllByRole("combobox").find((x) => [...(x as HTMLSelectElement).options].some((o) => o.value === TOKO2))!;
    await u.selectOptions(pilihan, TOKO2);
    await waitFor(() => expect(urutan()).toEqual(["r5"]));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(putus).not.toHaveBeenCalled();
  });
});

describe("/persetujuan: what the owner is told about a decision", () => {
  it.each<[string, Partial<Persetujuan>, string]>([
    ["ongkir", { nilaiBanding: 900_000, rincian: { ongkir: 600_000 } }, "Disetujui: Ongkos kirim · Rp 600.000"],
    ["harga_manual", { nilaiBanding: 80_000, rincian: { harga: 40_000 } }, "Disetujui: Harga manual · Rp 40.000"],
    ["koreksi", { nilaiBanding: 500_000, rincian: { pengganti: { total_tampil: 380_000 } } }, "Disetujui: Koreksi nota · Rp 380.000"],
    ["tempo_lewat", { nilaiBanding: 700_000, rincian: { saldo: 1_000_000, limit: 5_000_000 } }, "Disetujui: Tempo di atas limit / jatuh tempo · Rp 700.000"],
    ["penyesuaian_stok", { nilaiBanding: 0, rincian: { arah: "kurang", qty: "2" } }, "Disetujui: Penyesuaian stok"],
  ])("the result names the request: %s", async (jenisAksi, o, teks) => {
    const u = userEvent.setup();
    await buka([minta({ id: "r1", jenisAksi, ...o })]);
    await putuskan(u, "r1");
    expect(await screen.findByText(teks)).toBeTruthy();
  });

  it("a recorded approval stays on the screen when the list read after it fails; the read error goes at the next good read", async () => {
    const u = userEvent.setup();
    const { baca } = await buka([diskon("r1"), diskon("r2")]);
    baca.mockRejectedValue(putusJaringan());
    await putuskan(u, "r1");
    expect(await screen.findByText("Tidak ada koneksi")).toBeTruthy();
    expect(screen.queryByText("Disetujui: Diskon nota · Rp 15.000")).toBeTruthy();
    expect(urutan()).toEqual(["r2"]);
    baca.mockResolvedValue([diskon("r2")]);
    await detak();
    expect(screen.queryByText("Tidak ada koneksi")).toBeNull();
    expect(screen.queryByText("Disetujui: Diskon nota · Rp 15.000")).toBeTruthy();
  });

  it.each(["disetujui", "ditolak"])("a request that was already decided says how: %s", async (keputusan) => {
    const u = userEvent.setup();
    const { putus } = await buka([diskon("r1")]);
    putus.mockResolvedValueOnce({ ...TOLAK, kode: "PERSETUJUAN_SUDAH_DIPUTUSKAN", rincian: { persetujuan_id: "r1", keputusan, diputuskan_oleh: "uid-lain" } } as never);
    await putuskan(u, "r1", "Tolak");
    expect((await screen.findByText("PERSETUJUAN_SUDAH_DIPUTUSKAN")).closest("[role=alert]")!.textContent).toContain(`Permintaan ini sudah ${keputusan}.`);
  });

  it("a lost answer: the outcome is said to be unknown and the list is read again at once", async () => {
    const u = userEvent.setup();
    const { putus, isi } = await buka([diskon("r1"), diskon("r2")]);
    putus.mockImplementationOnce(async () => { isi.daftar = [diskon("r2")]; throw putusJaringan(); });
    await putuskan(u, "r1");
    expect(await screen.findByText("Hasil belum diketahui. Daftar dibaca ulang.")).toBeTruthy();
    await waitFor(() => expect(urutan()).toEqual(["r2"]));
    expect(screen.queryByText("Tidak ada koneksi")).toBeNull();
  });

  it("an expired sign-in says 'Masuk ulang', for a decision and for the list", async () => {
    const u = userEvent.setup();
    const { putus, baca } = await buka([diskon("r1")]);
    putus.mockRejectedValue(sesiHabis());
    await putuskan(u, "r1");
    expect(await screen.findByText("Masuk ulang")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Tidak ada koneksi|Hasil belum diketahui/);
    expect(urutan()).toEqual(["r1"]);
    putus.mockResolvedValue(OK);
    await putuskan(u, "r1");
    await screen.findByText("Disetujui: Diskon nota · Rp 15.000");
    expect(screen.queryByText("Masuk ulang")).toBeNull();
    baca.mockRejectedValue(sesiHabis());
    await detak();
    expect(screen.queryByText("Masuk ulang")).toBeTruthy();
    expect(document.body.textContent).not.toContain("Tidak ada koneksi");
  });
});

describe("/persetujuan: a decision with a PIN on the page", () => {
  it.each<["Setujui" | "Tolak", string]>([["Tolak", "Ditolak: Ongkos kirim · Rp 600.000"], ["Setujui", "Disetujui: Ongkos kirim · Rp 600.000"]])("%s has its own result line, in place of the last decision's", async (nama, teks) => {
    const u = userEvent.setup();
    const { a, putus, isi } = await buka([diskon("r1")]);
    const saya = (await a.siapaSaya())!.uid;
    const r2 = minta({ id: "r2", jenisAksi: "ongkir", nilaiBanding: 900_000, rincian: { ongkir: 600_000 }, dimintaOleh: saya });
    isi.daftar = [diskon("r1"), r2];
    await detak();
    isi.daftar = [r2];
    await putuskan(u, "r1");
    await screen.findByText("Disetujui: Diskon nota · Rp 15.000");
    await u.click(within(kartu("r2")).getByRole("button", { name: "Putuskan dengan PIN" }));
    const f = kartu("r2");
    await waitFor(() => expect((within(f).getByLabelText("Penyetuju") as HTMLSelectElement).options.length).toBeGreaterThan(1));
    await u.selectOptions(within(f).getByLabelText("Penyetuju"), saya);
    await u.type(within(f).getByLabelText("PIN penyetuju"), "123456");
    putus.mockImplementationOnce(async () => { isi.daftar = []; return OK; });
    await u.click(within(f).getByRole("button", { name: nama }));
    await waitFor(() => expect(screen.queryByText("Alasan r2")).toBeNull());
    expect(screen.queryByText("Disetujui: Diskon nota · Rp 15.000")).toBeNull();
    expect(screen.queryByText(teks)).toBeTruthy();
  });

  it("whose answer comes after a store switch is told on its own store's page only", async () => {
    const u = userEvent.setup();
    const { a, putus, isi, baca } = await buka([diskon("r1")]);
    const saya = (await a.siapaSaya())!.uid;
    isi.daftar = [minta({ id: "r2", jenisAksi: "ongkir", nilaiBanding: 900_000, rincian: { ongkir: 600_000 }, dimintaOleh: saya }), diskon("r1")];
    await detak();
    baca.mockImplementation(async (t) => (t === CV ? [diskon("r1")] : [diskon("r5")]));
    await u.click(within(kartu("r2")).getByRole("button", { name: "Putuskan dengan PIN" }));
    const f = kartu("r2");
    await waitFor(() => expect((within(f).getByLabelText("Penyetuju") as HTMLSelectElement).options.length).toBeGreaterThan(1));
    await u.selectOptions(within(f).getByLabelText("Penyetuju"), saya);
    await u.type(within(f).getByLabelText("PIN penyetuju"), "123456");
    let jawab!: (j: Jawaban<never>) => void;
    putus.mockImplementationOnce(() => new Promise((r) => { jawab = r; }));
    await u.click(within(f).getByRole("button", { name: "Tolak" }));
    await pilihToko(u, TOKO2);
    await screen.findByText("Alasan r5");
    await act(async () => { jawab(OK); });
    expect(screen.queryByText(/^Ditolak/)).toBeNull();
    await pilihToko(u, CV);
    await screen.findByText("Alasan r1");
    expect(screen.queryByText("Ditolak: Ongkos kirim · Rp 600.000")).toBeTruthy();
  });
});

describe("/persetujuan: a decision whose answer came while the owner was elsewhere", () => {
  /** r1 is approved in the first store and the store is changed before the answer, which `selesaikan` gives. */
  async function tinggalkan(u: U) {
    const x = await buka([diskon("r1")]);
    x.baca.mockImplementation(async (t) => (t === CV ? [...x.isi.daftar] : [diskon("r5")]));
    let ok!: (j: Jawaban<never>) => void;
    let gagal!: (e: Error) => void;
    x.putus.mockImplementationOnce(() => new Promise((r, t) => { ok = r; gagal = t; }));
    await putuskan(u, "r1");
    return { ...x, ok: (j: Jawaban<never>) => act(async () => { ok(j); }), gagal: (e: Error) => act(async () => { gagal(e); }) };
  }
  const jejak = /BATAS_PERSETUJUAN_LEWAT|Disetujui|Ditolak|belum diketahui|Belum diputuskan/;

  it.each<[string, "ok" | "gagal", unknown, string]>([
    ["a refusal", "ok", TOLAK, "BATAS_PERSETUJUAN_LEWAT"],
    ["an approval", "ok", OK, "Disetujui: Diskon nota · Rp 15.000"],
    ["a lost answer", "gagal", putusJaringan(), "Hasil belum diketahui: Diskon nota · Rp 15.000. Daftar dibaca ulang."],
    ["an ended sign-in", "gagal", sesiHabis(), "Belum diputuskan: Diskon nota · Rp 15.000. Sesi masuk sudah berakhir."],
  ])("%s is told once, on its own store's page only", async (_n, cara, jawab, teks) => {
    const u = userEvent.setup();
    const x = await tinggalkan(u);
    await pilihToko(u, TOKO2);
    await screen.findByText("Alasan r5");
    if (cara === "ok") await x.ok(jawab as never); else await x.gagal(jawab as Error);
    await detak();
    expect(document.body.textContent).not.toMatch(jejak);
    await pilihToko(u, CV);
    await screen.findByText("Alasan r1");
    expect(await screen.findByText(teks)).toBeTruthy();
    if (jawab === TOLAK) expect(screen.getByRole("alert").textContent).toContain("Diskon nota · Rp 15.000");
    // once: not on the other store's page, and not again after it
    await pilihToko(u, TOKO2);
    await screen.findByText("Alasan r5");
    expect(document.body.textContent).not.toMatch(jejak);
    await pilihToko(u, CV);
    await screen.findByText("Alasan r1");
    expect(document.body.textContent).not.toMatch(jejak);
  });

  it("the answer that comes after the owner is back is shown at once", async () => {
    const u = userEvent.setup();
    const x = await tinggalkan(u);
    await pilihToko(u, TOKO2);
    await screen.findByText("Alasan r5");
    await pilihToko(u, CV);
    await screen.findByText("Alasan r1");
    await x.ok(TOLAK);
    expect(await screen.findByText("BATAS_PERSETUJUAN_LEWAT")).toBeTruthy();
  });

  it.each([["before", true], ["after", false]])("the page was left for another screen: a refusal that lands %s coming back is told", async (_n, sebelum) => {
    const u = userEvent.setup();
    const x = await tinggalkan(u);
    await u.click(screen.getByRole("link", { name: "PIN" }));
    expect(screen.queryByText("Alasan r1")).toBeNull();
    if (sebelum) await x.ok(TOLAK);
    expect(document.body.textContent).not.toMatch(jejak);
    await u.click(screen.getByRole("link", { name: /^Persetujuan/ }));
    await screen.findByText("Alasan r1");
    if (!sebelum) await x.ok(TOLAK);
    expect(await screen.findByText("BATAS_PERSETUJUAN_LEWAT")).toBeTruthy();
  });

  it("an approval that lands on the reopened page takes its card away, and a list read from before it does not bring it back", async () => {
    const u = userEvent.setup();
    const x = await tinggalkan(u);
    await u.click(screen.getByRole("link", { name: "PIN" }));
    await u.click(screen.getByRole("link", { name: /^Persetujuan/ }));
    await screen.findByText("Alasan r1");
    let lambat!: (p: Persetujuan[]) => void;
    x.baca.mockImplementationOnce(() => new Promise((r) => { lambat = r; }));
    await detak();
    x.isi.daftar = [];
    await x.ok(OK);
    expect(await screen.findByText("Disetujui: Diskon nota · Rp 15.000")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Alasan r1")).toBeNull());
    await act(async () => { lambat([diskon("r1")]); });
    expect(screen.queryByText("Alasan r1")).toBeNull();
  });
});

describe("/persetujuan: the two stores never mix", () => {
  it("a waiting PO of the first store is not listed under the second, whose own PO read fails", async () => {
    const u = userEvent.setup();
    const { baca } = await buka([diskon("r1")], (a) => {
      vi.spyOn(a, "poMenunggu").mockImplementation(async (t) => { if (t === CV) return [po(CV, "PO-SATU")]; throw putusJaringan(); });
    });
    await screen.findByText("PO-SATU");
    baca.mockImplementation(async (t) => [diskon(t === CV ? "r1" : "r5")]);
    await pilihToko(u, TOKO2);
    await screen.findByText("Alasan r5");
    await detak();
    expect(screen.queryByText("PO-SATU")).toBeNull();
    expect(screen.queryByRole("region", { name: "PO menunggu" })).toBeNull();
  });

  it("a PO read of the first store that answers after the switch is dropped", async () => {
    const u = userEvent.setup();
    let lambat: ((x: never[]) => void)[] = [];
    await buka([diskon("r1")], (a) => {
      vi.spyOn(a, "poMenunggu").mockImplementation((t) => (t === CV ? new Promise((r) => { lambat.push(r); }) : Promise.resolve([po(TOKO2, "PO-DUA")])));
    });
    await waitFor(() => expect(lambat.length).toBeGreaterThan(0));
    await pilihToko(u, TOKO2);
    await screen.findByText("PO-DUA");
    await act(async () => { for (const f of lambat) f([po(CV, "PO-SATU")]); lambat = []; });
    expect(screen.queryByText("PO-SATU")).toBeNull();
    expect(screen.queryByText("PO-DUA")).toBeTruthy();
  });

  it("a decision answered after the switch touches nothing on the other store's page", async () => {
    const u = userEvent.setup();
    const { baca, putus } = await buka([diskon("r1")]);
    let jawab!: (j: Jawaban<never>) => void;
    putus.mockImplementationOnce(() => new Promise((r) => { jawab = r; }));
    await putuskan(u, "r1");
    baca.mockImplementation(async (t) => (t === CV ? [] : [diskon("r5")]));
    await pilihToko(u, TOKO2);
    await screen.findByText("Alasan r5");
    await u.click(tombol("r5", "Tolak"));
    const d = await screen.findByRole("dialog", { name: "Tolak permintaan ini?" });
    await act(async () => { jawab(OK); });
    expect(d.isConnected).toBe(true);
    expect(screen.queryByText(/^Disetujui/)).toBeNull();
    // the other store's own decision goes on
    await u.click(within(d).getByRole("button", { name: "Ya, tolak" }));
    await waitFor(() => expect(putus.mock.calls.map(([x]) => [x.toko, x.permintaan_id, x.keputusan])).toEqual([[CV, "r1", "disetujui"], [TOKO2, "r5", "ditolak"]]));
  });

  it("the result and the refusal of one store are not left standing on the other store's page", async () => {
    const u = userEvent.setup();
    const { baca, putus } = await buka([diskon("r1"), diskon("r2")]);
    baca.mockImplementation(async (t) => (t === CV ? [diskon("r2")] : [diskon("r5")]));
    await putuskan(u, "r1");
    await screen.findByText("Disetujui: Diskon nota · Rp 15.000");
    await pilihToko(u, TOKO2);
    await screen.findByText("Alasan r5");
    expect(screen.queryByText(/^Disetujui/)).toBeNull();
    putus.mockResolvedValueOnce(TOLAK);
    await putuskan(u, "r5");
    await screen.findByText("BATAS_PERSETUJUAN_LEWAT");
    await pilihToko(u, CV);
    await screen.findByText("Alasan r2");
    expect(screen.queryByText("BATAS_PERSETUJUAN_LEWAT")).toBeNull();
  });

  it.each([["refusal", { ...TOLAK, kode: "PO_SUDAH_DIPUTUSKAN", aksi: "putuskan_po" } as never, "PO_SUDAH_DIPUTUSKAN"], ["result", poDiputus("PO-SATU"), "PO PO-SATU disetujui"]])("the %s of a PO decision is not left standing on the other store's page", async (_n, jawab, teks) => {
    const u = userEvent.setup();
    const { baca } = await buka([diskon("r1")], (a) => {
      vi.spyOn(a, "poMenunggu").mockImplementation(async (t) => (t === CV ? [po(CV, "PO-SATU")] : []));
      vi.spyOn(a, "aksiSekali").mockResolvedValue(jawab);
    });
    baca.mockImplementation(async (t) => [diskon(t === CV ? "r1" : "r5")]);
    await screen.findByText("PO-SATU");
    await u.click(within(keputusanPo("PO-SATU")!).getByRole("button", { name: "Setujui" }));
    await screen.findByText(teks);
    await pilihToko(u, TOKO2);
    await screen.findByText("Alasan r5");
    expect(screen.queryByText(teks)).toBeNull();
    await pilihToko(u, CV);
    await screen.findByText("Alasan r1");
    expect(screen.queryByText(teks)).toBeNull();
  });

  it("a PO decision that landed while the page was closed is shown once on its own store's page, also when that page is reached by a store switch", async () => {
    const u = userEvent.setup();
    let jawab!: (j: never) => void;
    let menunggu = [po(CV, "PO-SATU")];
    const { baca } = await buka([diskon("r1")], (a) => {
      vi.spyOn(a, "poMenunggu").mockImplementation(async (t) => (t === CV ? menunggu : []));
      vi.spyOn(a, "aksiSekali").mockImplementation((() => new Promise((r) => { jawab = r as never; })) as never);
    });
    baca.mockImplementation(async (t) => [diskon(t === CV ? "r1" : "r5")]);
    await screen.findByText("PO-SATU");
    await u.click(within(keputusanPo("PO-SATU")!).getByRole("button", { name: "Setujui" }));
    await u.click(screen.getByRole("link", { name: "PIN" }));
    menunggu = [];
    await act(async () => { jawab(poDiputus("PO-SATU")); });
    await pilihToko(u, TOKO2);
    await u.click(screen.getByRole("link", { name: /^Persetujuan/ }));
    await screen.findByText("Alasan r5");
    expect(screen.queryByText("PO PO-SATU disetujui")).toBeNull();
    await pilihToko(u, CV);
    await screen.findByText("Alasan r1");
    expect(screen.queryByText("PO PO-SATU disetujui")).toBeTruthy();
  });

  it("a PO refusal that landed while the page was closed is told when its store's page is reached by a store switch, until the next decision", async () => {
    const u = userEvent.setup();
    let jawab!: (j: never) => void;
    let menunggu = [po(CV, "PO-SATU")];
    const { baca } = await buka([diskon("r1")], (a) => {
      vi.spyOn(a, "poMenunggu").mockImplementation(async (t) => (t === CV ? menunggu : []));
      vi.spyOn(a, "aksiSekali").mockImplementation((() => new Promise((r) => { jawab = r as never; })) as never);
    });
    baca.mockImplementation(async (t) => [diskon(t === CV ? "r1" : "r5")]);
    await screen.findByText("PO-SATU");
    await u.click(within(keputusanPo("PO-SATU")!).getByRole("button", { name: "Setujui" }));
    await u.click(screen.getByRole("link", { name: "PIN" }));
    menunggu = [];
    await act(async () => { jawab({ ...TOLAK, kode: "PO_SUDAH_DIPUTUSKAN", aksi: "putuskan_po" } as never); });
    await pilihToko(u, TOKO2);
    await u.click(screen.getByRole("link", { name: /^Persetujuan/ }));
    await screen.findByText("Alasan r5");
    expect(screen.queryByText("PO_SUDAH_DIPUTUSKAN")).toBeNull();
    await pilihToko(u, CV);
    await screen.findByText("Alasan r1");
    expect(screen.getByRole("alert").textContent).toContain("PO_SUDAH_DIPUTUSKAN");
    expect(screen.getByRole("alert").textContent).toContain("PO PO-SATU");
    // a refresh does not take it away, the next decision does
    await detak();
    expect(screen.queryByText("PO_SUDAH_DIPUTUSKAN")).toBeTruthy();
    await putuskan(u, "r1");
    await screen.findByText("Disetujui: Diskon nota · Rp 15.000");
    expect(screen.queryByText("PO_SUDAH_DIPUTUSKAN")).toBeNull();
  });

  it("a slip or an expense category whose read failed is not asked for under the other store: it is read once back in its own", async () => {
    const u = userEvent.setup();
    const permintaan = [
      minta({ id: "r1", jenisAksi: "gaji", nilaiBanding: 3_000_000, rincian: { slip_ids: ["slip-1"], tempat: "kas" } }),
      minta({ id: "r2", jenisAksi: "biaya", nilaiBanding: 50_000, rincian: { tempat: "kas", kategori_biaya_id: "kat-1" } }),
    ];
    let slip!: ReturnType<typeof vi.spyOn>;
    let kategori!: ReturnType<typeof vi.spyOn>;
    const { baca } = await buka(permintaan, (a) => {
      slip = vi.spyOn(a, "detailSlipGaji").mockImplementation((async (t: string) => (t === CV ? { nomor: "GJ-1", karyawanNama: "Karyawan Contoh", total: 3_000_000 } : null)) as never).mockRejectedValueOnce(putusJaringan());
      kategori = vi.spyOn(a, "kategoriBiayaToko").mockImplementation((async (t: string) => (t === CV ? [{ id: "kat-1", nama: "Listrik" }] : [])) as never).mockRejectedValueOnce(putusJaringan());
    });
    baca.mockImplementation(async (t) => (t === CV ? permintaan : [diskon("r5")]));
    await waitFor(() => { expect(slip).toHaveBeenCalledTimes(1); expect(kategori).toHaveBeenCalledTimes(1); });
    await pilihToko(u, TOKO2);
    await screen.findByText("Alasan r5");
    await pilihToko(u, CV);
    await screen.findByText("Alasan r1");
    await detak();
    expect(screen.getByTestId("rincian-gaji").textContent).toContain("GJ-1 · Karyawan Contoh · Rp 3.000.000");
    expect(screen.getByTestId("rincian-kantor").textContent).toContain("Kategori Listrik");
    expect([...slip.mock.calls, ...kategori.mock.calls].map((c) => (c as unknown[])[0])).not.toContain(TOKO2);
  });

  it("requests waiting in the other store are named, and one press opens that store", async () => {
    const u = userEvent.setup();
    const { baca } = await buka([diskon("r1")], (a) => {
      vi.spyOn(a, "poMenunggu").mockImplementation(async (t) => (t === TOKO2 ? [po(TOKO2, "PO-DUA")] : []));
    });
    baca.mockImplementation(async (t) => (t === CV ? [] : [diskon("r5")]));
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });   // the frame counts again
    await detak();
    expect(await screen.findByText("Tidak ada permintaan")).toBeTruthy();
    expect(await screen.findByText("2 permintaan menunggu di Toko Contoh Dua.")).toBeTruthy();
    expect(screen.queryByText(/menunggu di CV/)).toBeNull();
    await u.click(screen.getByRole("button", { name: "Buka toko itu" }));
    expect(await screen.findByText("Alasan r5")).toBeTruthy();
    expect(await screen.findByText("PO-DUA")).toBeTruthy();
    expect((screen.getByLabelText("Toko") as HTMLSelectElement).value).toBe(TOKO2);
    expect(screen.queryByText(/permintaan menunggu di/)).toBeNull();
  });

  it("the last request of a store decided, then the store changed: it is not said to be waiting any more", async () => {
    const u = userEvent.setup();
    const { baca, putus } = await buka([diskon("r1")]);
    let menunggu = [diskon("r1")];
    baca.mockImplementation(async (t) => (t === CV ? menunggu : []));
    putus.mockImplementationOnce(async () => { menunggu = []; return OK; });
    await putuskan(u, "r1");
    await screen.findByText("Tidak ada permintaan");
    await pilihToko(u, TOKO2);
    await screen.findByText("Tidak ada permintaan");
    expect(screen.queryByText(/permintaan menunggu di/)).toBeNull();
  });
});

describe("/persetujuan: the request says what and for whom", () => {
  const isiKartu = (id: string) => kartu(id).textContent;

  it("a phone that never opened Kasir reads the catalogue by itself; a failed read is tried again at the next refresh", async () => {
    const u = userEvent.setup();
    const bantu = new AdapterPalsu({ sekarang: () => SEKARANG });
    await bantu.masuk("pemilik@contoh.test", "sandi123");
    const s = (await bantu.katalogKasir(CV, 1000, 0))[0]!;
    const isi = [
      minta({ id: "r1", jenisAksi: "penyesuaian_stok", nilaiBanding: 0, rincian: { barang_id: s.barangId, arah: "kurang", qty: "2.500", retur_toqoo: false } }),
      minta({ id: "r2", jenisAksi: "harga_manual", nilaiBanding: 80_000, rincian: { satuan_jual_id: s.satuanJualId, harga: 40_000 } }),
    ];
    let katalog!: ReturnType<typeof vi.spyOn>;
    await buka(isi, (a) => { katalog = vi.spyOn(a, "katalogKasir").mockRejectedValueOnce(putusJaringan()); });
    await waitFor(() => expect(katalog).toHaveBeenCalledTimes(1));
    expect(angka("r1")).toEqual({ Barang: "Nama barang belum terbaca di perangkat ini", Stok: "kurang 2,5" });
    expect(angka("r2")).toMatchObject({ Barang: "Nama barang belum terbaca di perangkat ini" });
    await u.click(tombol("r1", "Setujui"));
    expect((await screen.findByRole("dialog")).textContent).toContain("Penyesuaian stok · Nama barang belum terbaca di perangkat ini · Stok kurang 2,5");
    await detak();
    await waitFor(() => expect(angka("r1")).toEqual({ Barang: `${s.kode} · ${s.nama}`, Stok: `kurang 2,5 ${s.satuanDasar}` }));
    expect(angka("r2")).toMatchObject({ Barang: `${s.nama} (${s.satuan})` });
    expect(screen.getByRole("dialog").textContent).toContain(s.nama);
    // known now: no more reads
    await detak();
    expect(katalog).toHaveBeenCalledTimes(2);
  });

  it("names the supplier of a payment, a purchase, its correction and a freight bill, on the card and in the confirmation", async () => {
    const u = userEvent.setup();
    const bantu = new AdapterPalsu({ sekarang: () => SEKARANG });
    await bantu.masuk("pemilik@contoh.test", "sandi123");
    const sup = (await bantu.daftarSupplier(CV, "", 10, 0))[0]!;
    await buka([
      minta({ id: "r1", jenisAksi: "bayar_supplier", nilaiBanding: 9_000_000, rincian: { supplier_id: sup.id, tempat: "rekening", jumlah: 9_000_000, alokasi: [{}, {}] } }),
      minta({ id: "r2", jenisAksi: "pembelian", nilaiBanding: 100_000, rincian: { supplier_id: sup.id, nomor_nota: "SJ-1" } }),
      minta({ id: "r3", jenisAksi: "koreksi_pembelian", nilaiBanding: 100_000, rincian: { pengganti: { supplier_id: sup.id, nomor_nota: "SJ-2", total_tampil: 90_000 } } }),
      minta({ id: "r4", jenisAksi: "pembagian_ongkir", nilaiBanding: 100_000, rincian: { supplier_id: sup.id, nomor_tagihan: "EK-1" } }),
    ]);
    for (const id of ["r1", "r2", "r3", "r4"]) await waitFor(() => expect(angka(id)).toMatchObject({ Supplier: sup.nama }));
    await u.click(tombol("r1", "Setujui"));
    expect((await screen.findByRole("dialog")).textContent).toContain(`Supplier: ${sup.nama} · Jumlah Rp 9.000.000 · Bayar dari Rekening`);
  });

  it("names the customer of a tempo request and of a koreksi, and says what is overdue", async () => {
    const u = userEvent.setup();
    const orang: Record<string, unknown> = { "p-1": { nama: "Pelanggan Satu", saldoLewat: 250_000, saldoTempo: 1_000_000, tempoAktif: true, limitTempo: 5_000_000, lamaTempoHari: 30 }, "p-2": { nama: "Pelanggan Dua", saldoLewat: 0, saldoTempo: 0, tempoAktif: false, limitTempo: null, lamaTempoHari: null } };
    await buka([
      minta({ id: "r1", jenisAksi: "tempo_lewat", nilaiBanding: 700_000, rincian: { pelanggan_id: "p-1", saldo: 1_000_000, limit: 5_000_000 } }),
      minta({ id: "r2", jenisAksi: "koreksi", nilaiBanding: 400_000, nilaiSelisih: 0, rincian: { pengganti: { total_tampil: 400_000, pelanggan_id: "p-2" } } }),
      minta({ id: "r3", jenisAksi: "koreksi", nilaiBanding: 400_000, nilaiSelisih: 0, rincian: { pengganti: { total_tampil: 400_000, pelanggan_id: null } } }),
    ], (a) => { vi.spyOn(a, "pelangganById").mockImplementation(async (_t, id) => orang[id] as never); });
    await waitFor(() => expect(angka("r1")).toEqual({ Pelanggan: "Pelanggan Satu", "Tagihan lewat tempo": "Rp 250.000", "Utang pelanggan sekarang": "Rp 1.000.000", "Limit tempo": "Rp 5.000.000", "Nota baru": "Rp 700.000" }));
    await waitFor(() => expect(angka("r2")).toEqual({ "Pelanggan nota pengganti": "Pelanggan Dua", "Total baru": "Rp 400.000", Selisih: "Tidak ada selisih" }));
    expect(angka("r3")).toEqual({ "Pelanggan nota pengganti": "Umum", "Total baru": "Rp 400.000", Selisih: "Tidak ada selisih" });
    await u.click(tombol("r1", "Setujui"));
    expect((await screen.findByRole("dialog")).textContent).toContain("Pelanggan: Pelanggan Satu · Tagihan lewat tempo: Rp 250.000 · Utang pelanggan sekarang Rp 1.000.000");
  });

  it("the debt and the limit of a tempo request are the database's, never what the till sent: on the card and in the confirmation", async () => {
    const u = userEvent.setup();
    await buka([
      minta({ id: "r1", jenisAksi: "tempo_lewat", nilaiBanding: 700_000, rincian: { pelanggan_id: "p-1", saldo: 0, limit: 99_000_000 } }),
      minta({ id: "r2", jenisAksi: "tempo_lewat", nilaiBanding: 700_000, rincian: { pelanggan_id: "p-2", saldo: 0, limit: 99_000_000 } }),
    ], (a) => {
      vi.spyOn(a, "pelangganById").mockImplementation(async (_t, id) => (id === "p-1"
        ? { nama: "Pelanggan Satu", saldoLewat: 300_000, saldoTempo: 4_800_000, tempoAktif: true, limitTempo: 5_000_000, lamaTempoHari: 30 } : { nama: "Pelanggan Dua", saldoLewat: 0, saldoTempo: 850_000, tempoAktif: false, limitTempo: null, lamaTempoHari: null }) as never);
    });
    await waitFor(() => expect(angka("r1")).toEqual({ Pelanggan: "Pelanggan Satu", "Tagihan lewat tempo": "Rp 300.000", "Utang pelanggan sekarang": "Rp 4.800.000", "Limit tempo": "Rp 5.000.000", "Nota baru": "Rp 700.000" }));
    await waitFor(() => expect(angka("r2")).toEqual({ Pelanggan: "Pelanggan Dua", "Utang pelanggan sekarang": "Rp 850.000", Tempo: "Pelanggan ini tidak boleh tempo di toko ini", "Nota baru": "Rp 700.000" }));
    await u.click(tombol("r1", "Setujui"));
    expect((await screen.findByRole("dialog")).textContent).toContain("Pelanggan: Pelanggan Satu · Tagihan lewat tempo: Rp 300.000 · Utang pelanggan sekarang Rp 4.800.000 · Limit tempo Rp 5.000.000 · Nota baru Rp 700.000");
  });

  it.each([["r1"], ["r2"]])("while the name is being read the confirmation says so and an approval cannot be sent; when the read failed the owner decides (%s)", async (id) => {
    const u = userEvent.setup();
    let gagal!: (e: Error) => void;
    const lama = () => new Promise<never>((_r, t) => { gagal = t; });
    const { putus } = await buka([id === "r1"
      ? minta({ id, jenisAksi: "tempo_lewat", nilaiBanding: 700_000, rincian: { pelanggan_id: "p-1", saldo: 1_000_000, limit: 5_000_000 } })
      : minta({ id, jenisAksi: "bayar_supplier", nilaiBanding: 700_000, rincian: { supplier_id: "s-1", tempat: "kas" } })],
    (a) => { vi.spyOn(a, "pelangganById").mockImplementation(lama); vi.spyOn(a, "daftarSupplier").mockImplementation(lama); });
    await u.click(tombol(id, "Setujui"));
    const d = await screen.findByRole("dialog");
    const ya = within(d).getByRole("button", { name: "Ya, setujui" }) as HTMLButtonElement;
    expect(d.textContent).toContain(id === "r1" ? "Pelanggan: Memuat nama… · Utang dan limit tempo: Memuat… · Nota baru Rp 700.000" : "Supplier: Memuat nama… · Jumlah Rp 700.000");
    expect(ya.disabled).toBe(true);
    await act(async () => { gagal(putusJaringan()); });
    expect(d.textContent).toContain(id === "r1"
      ? "Pelanggan: Nama belum terbaca · Utang pelanggan sekarang Rp 1.000.000 · Limit tempo Rp 5.000.000 · Utang dan limit dari kasir, belum diperiksa · Nota baru Rp 700.000"
      : "Supplier: Nama belum terbaca · Jumlah Rp 700.000");
    expect(ya.disabled).toBe(false);
    await u.click(ya);
    await waitFor(() => expect(putus).toHaveBeenCalledTimes(1));
  });

  it("a name still loading says so; a failed read says so and is tried again at the next refresh", async () => {
    let jawab!: (x: never) => void;
    let gagal!: (e: Error) => void;
    const sup = { id: "s-1", nama: "Supplier Satu" };
    await buka([
      minta({ id: "r1", jenisAksi: "tempo_lewat", nilaiBanding: 700_000, rincian: { pelanggan_id: "p-1", saldo: 0, limit: null } }),
      minta({ id: "r2", jenisAksi: "bayar_supplier", nilaiBanding: 700_000, rincian: { supplier_id: "s-1", tempat: "kas" } }),
    ], (a) => {
      vi.spyOn(a, "pelangganById").mockImplementationOnce(() => new Promise((_r, t) => { gagal = t; })).mockResolvedValue({ nama: "Pelanggan Satu", saldoLewat: 0, saldoTempo: 0, tempoAktif: false, limitTempo: null, lamaTempoHari: null } as never);
      vi.spyOn(a, "daftarSupplier").mockRejectedValueOnce(putusJaringan()).mockImplementation(() => new Promise((r) => { jawab = r as never; }));
    });
    expect(angka("r1")).toEqual({ Pelanggan: "Memuat nama…", "Utang dan limit tempo": "Memuat…", "Nota baru": "Rp 700.000" });
    await waitFor(() => expect(angka("r2")).toMatchObject({ Supplier: "Nama belum terbaca" }));
    await act(async () => { gagal(putusJaringan()); });
    expect(angka("r1")).toMatchObject({ Pelanggan: "Nama belum terbaca" });
    expect(isiKartu("r1")).not.toContain("p-1");
    await detak();
    await waitFor(() => expect(angka("r1")).toMatchObject({ Pelanggan: "Pelanggan Satu" }));
    await act(async () => { jawab([sup] as never); });
    expect(angka("r2")).toMatchObject({ Supplier: "Supplier Satu" });
  });
});

describe("/persetujuan: whom the replacement nota of a Koreksi is for", () => {
  const [SATU, DUA] = ["7a000000-0000-4000-8000-000000000001", "7a000000-0000-4000-8000-00000000000b"];
  const LABEL = "Pelanggan nota pengganti";
  const koreksi = (rincian: Record<string, unknown>, notaId: string | null = "n-lama") =>
    minta({ id: "r1", jenisAksi: "koreksi", notaId, notaNomor: "INV-261207-009", nilaiBanding: 400_000, nilaiSelisih: 0, rincian: { ...rincian, pengganti: { total_tampil: 400_000, ...(rincian.pengganti as object) } } });
  const orang: Record<string, unknown> = {
    [SATU]: { nama: "Pelanggan Satu", saldoLewat: 0, saldoTempo: 0, tempoAktif: false, limitTempo: null, lamaTempoHari: null },
    [DUA]: { nama: "Pelanggan Dua", saldoLewat: 250_000, saldoTempo: 900_000, tempoAktif: true, limitTempo: 5_000_000, lamaTempoHari: 30 },
  };
  /** the page, whose nota n-lama is of `lama` */
  const bukaKoreksi = async (p: Persetujuan, lama: string, siap?: (a: AdapterPalsu) => void) => {
    const x = await buka([p], (a) => {
      vi.spyOn(a, "pelangganById").mockImplementation(async (_t, id) => orang[id] as never);
      vi.spyOn(a, "notaById").mockImplementation(async (t, id) => (t === CV && id === "n-lama" ? { id, pelanggan_id: lama, pembeli: { nama: (orang[lama] as { nama: string } | undefined)?.nama ?? "Tuan Contoh" } } : null) as never);
      siap?.(a);
    });
    return { ...x, orangById: vi.mocked(x.a.pelangganById), notaById: vi.mocked(x.a.notaById) };
  };
  const dialog = async () => {
    await userEvent.setup().click(tombol("r1", "Setujui"));
    return screen.findByRole("dialog");
  };

  it.each<[string, Record<string, unknown>, string, string]>([
    ["a named customer's nota moved to the walk-in customer", { pelanggan_id: PELANGGAN_UMUM_ID, pengganti: { pelanggan_id: null } }, SATU, "Umum (nota lama: Pelanggan Satu)"],
    ["a walk-in nota moved to a named customer", { pelanggan_id: DUA, pengganti: { pelanggan_id: DUA } }, PELANGGAN_UMUM_ID, "Pelanggan Dua (nota lama: Umum)"],
    ["from one named customer to another", { pelanggan_id: DUA, pengganti: { pelanggan_id: DUA } }, SATU, "Pelanggan Dua (nota lama: Pelanggan Satu)"],
    ["the customer the database stored wins over what the till sent", { pelanggan_id: DUA, pengganti: { pelanggan_id: SATU } }, SATU, "Pelanggan Dua (nota lama: Pelanggan Satu)"],
    ["the same named customer", { pelanggan_id: DUA, pengganti: { pelanggan_id: DUA.toUpperCase() } }, DUA, "Pelanggan Dua"],
    ["the walk-in customer, as before", { pelanggan_id: PELANGGAN_UMUM_ID, pengganti: { pelanggan_id: null } }, PELANGGAN_UMUM_ID, "Umum"],
    ["asked before the database stored the customer: walk-in", { pengganti: { pelanggan_id: null } }, SATU, "Umum (nota lama: Pelanggan Satu)"],
    ["asked before the database stored the customer: named", { pengganti: { pelanggan_id: DUA } }, SATU, "Pelanggan Dua (nota lama: Pelanggan Satu)"],
    ["asked before that, and the till did not say: the old nota's own customer", {}, SATU, "Pelanggan Satu"],
  ])("%s: on the card and in the confirmation", async (_n, rincian, lama, harap) => {
    const { orangById } = await bukaKoreksi(koreksi(rincian), lama);
    const lewat: Record<string, string> = harap.startsWith("Pelanggan Dua") ? { "Tagihan lewat tempo": "Rp 250.000" } : {};
    await waitFor(() => expect(angka("r1")).toEqual({ [LABEL]: harap, ...lewat, "Total baru": "Rp 400.000", Selisih: "Tidak ada selisih" }));
    expect((await dialog()).textContent).toContain(`INV-261207-009 · ${LABEL}: ${harap} · ${lewat["Tagihan lewat tempo"] ? "Tagihan lewat tempo: Rp 250.000 · " : ""}Total baru Rp 400.000`);
    // the walk-in customer is not read
    expect(orangById.mock.calls.map((x) => x[1])).toEqual(harap.startsWith("Pelanggan Dua") ? [DUA] : []);
  });

  it("while the old nota is being read the card says so and nothing can be sent; a failed read is said, and tried again at the next refresh", async () => {
    let gagal!: (e: Error) => void;
    const { notaById, putus } = await bukaKoreksi(koreksi({ pelanggan_id: PELANGGAN_UMUM_ID }), SATU, (a) => {
      vi.mocked(a.notaById).mockImplementationOnce(() => new Promise((_r, t) => { gagal = t; }));
    });
    expect(angka("r1")).toMatchObject({ [LABEL]: "Umum (nota lama: Memuat nama…)" });
    const d = await dialog();
    const ya = within(d).getByRole("button", { name: "Ya, setujui" }) as HTMLButtonElement;
    expect(ya.disabled).toBe(true);
    await act(async () => { gagal(putusJaringan()); });
    expect(d.textContent).toContain(`${LABEL}: Umum (nota lama: Nama belum terbaca)`);
    expect(ya.disabled).toBe(false);
    await detak();
    await waitFor(() => expect(d.textContent).toContain(`${LABEL}: Umum (nota lama: Pelanggan Satu)`));
    // known now: not read again
    await detak();
    expect(notaById).toHaveBeenCalledTimes(2);
    await userEvent.setup().click(ya);
    await waitFor(() => expect(putus).toHaveBeenCalledTimes(1));
  });

  it("the PIN form waits for the old nota and says what is being read", async () => {
    const u = userEvent.setup();
    let jawab!: (x: never) => void;
    const { a, isi } = await bukaKoreksi(koreksi({ pelanggan_id: PELANGGAN_UMUM_ID }, null), SATU, (x) => {
      vi.mocked(x.notaById).mockImplementationOnce(() => new Promise((r) => { jawab = r as never; }));
    });
    const saya = (await a.siapaSaya())!.uid;
    isi.daftar = [{ ...koreksi({ pelanggan_id: PELANGGAN_UMUM_ID }), dimintaOleh: saya }];
    await detak();
    await u.click(await within(kartu("r1")).findByRole("button", { name: "Putuskan dengan PIN" }));
    expect(kartu("r1").textContent).toContain("Tunggu: data nota lama permintaan ini masih dibaca.");
    expect(tombol("r1", "Setujui").disabled).toBe(true);
    await act(async () => { jawab({ id: "n-lama", pelanggan_id: PELANGGAN_UMUM_ID, pembeli: { nama: "Umum" } } as never); });
    expect(angka("r1")).toMatchObject({ [LABEL]: "Umum" });
    expect(kartu("r1").textContent).not.toContain("Tunggu:");
    expect(tombol("r1", "Setujui").disabled).toBe(false);
  });
});

describe("/persetujuan: the terms of a tempo request", () => {
  const tempo = (o: Partial<Persetujuan> = {}) => minta({ id: "r1", jenisAksi: "tempo_lewat", nilaiBanding: 700_000, rincian: { pelanggan_id: "p-1", saldo: 0, limit: 5_000_000 }, ...o });
  const orang = (o: Record<string, unknown> = {}) => (a: AdapterPalsu) => {
    vi.spyOn(a, "pelangganById").mockResolvedValue({ nama: "Pelanggan Contoh", tempoAktif: true, limitTempo: 5_000_000, lamaTempoHari: 30, saldoTempo: 0, saldoLewat: 0, ...o } as never);
  };
  const takTerbaca = (a: AdapterPalsu) => { vi.spyOn(a, "pelangganById").mockRejectedValue(putusJaringan()); };
  const dialogSetujui = async () => {
    await userEvent.setup().click(tombol("r1", "Setujui"));
    return (await screen.findByRole("dialog")).textContent;
  };

  it.each<[string, Record<string, unknown>]>([["tempo switched off", { tempoAktif: false }], ["no number of days", { lamaTempoHari: null }], ["no limit", { limitTempo: null }]])(
    "%s: the card and the confirmation say that the customer may not buy on tempo, and show no limit", async (_n, o) => {
      await buka([tempo()], orang(o));
      await waitFor(() => expect(angka("r1")).toEqual({ Pelanggan: "Pelanggan Contoh", "Utang pelanggan sekarang": "Rp 0", Tempo: PESAN_KODE.TEMPO_TIDAK_DIIZINKAN, "Nota baru": "Rp 700.000" }));
      expect(await dialogSetujui()).toContain(`Pelanggan: Pelanggan Contoh · Utang pelanggan sekarang Rp 0 · ${PESAN_KODE.TEMPO_TIDAK_DIIZINKAN} · Nota baru Rp 700.000`);
      expect(document.body.textContent).not.toMatch(/Limit tempo|5\.000\.000/);
    });

  it.each<[string | null, string]>([["INV-261207-009", "Utang ini masih termasuk nota lama INV-261207-009"], [null, "Utang ini masih termasuk nota lama"]])(
    "a Koreksi on tempo: the debt read now still contains the nota being replaced, and that is said (nota %s)", async (notaNomor, teks) => {
      await buka([tempo({ notaId: "n-1", notaNomor, nilaiBanding: 1_200_000, rincian: { pelanggan_id: "p-1", saldo: 120_000, saldo_lewat: 0, limit: 5_000_000, tempo_boleh: true } })], orang({ saldoTempo: 1_320_000 }));
      await waitFor(() => expect(angka("r1")).toEqual({ Pelanggan: "Pelanggan Contoh", "Utang pelanggan sekarang": "Rp 1.320.000", Perhatian: teks, "Limit tempo": "Rp 5.000.000", "Nota baru": "Rp 1.200.000" }));
      expect(await dialogSetujui()).toContain(`Utang pelanggan sekarang Rp 1.320.000 · ${teks} · Limit tempo Rp 5.000.000 · Nota baru Rp 1.200.000`);
    });

  it.each<[string, number]>([["paid in cash, or another customer's", 120_000], ["and the debt went down since", 100_000]])(
    "a Koreksi on tempo whose old nota is no part of the customer's debt (%s): no line about the old nota", async (_n, saldoTempo) => {
      // the database stored the debt without the old nota (120.000); the debt read now is not above it
      await buka([tempo({ notaId: "n-1", notaNomor: "INV-261207-009", nilaiBanding: 1_200_000, rincian: { pelanggan_id: "p-1", saldo: 120_000, saldo_lewat: 0, limit: 5_000_000, tempo_boleh: true } })], orang({ saldoTempo }));
      await waitFor(() => expect(angka("r1")).toEqual({ Pelanggan: "Pelanggan Contoh", "Utang pelanggan sekarang": saldoTempo === 120_000 ? "Rp 120.000" : "Rp 100.000", "Limit tempo": "Rp 5.000.000", "Nota baru": "Rp 1.200.000" }));
      expect(document.body.textContent).not.toContain("nota lama");
    });

  it("a Koreksi on tempo asked before the database stored its own figures: the line stays (the page cannot know)", async () => {
    await buka([tempo({ notaId: "n-1", notaNomor: "INV-261207-009", nilaiBanding: 1_200_000, rincian: { pelanggan_id: "p-1", saldo: 120_000, limit: 5_000_000 } })], orang({ saldoTempo: 120_000 }));
    await waitFor(() => expect(angka("r1")).toMatchObject({ Perhatian: "Utang ini masih termasuk nota lama INV-261207-009" }));
  });

  it("a tempo request of a new sale says nothing about an old nota", async () => {
    await buka([tempo()], orang({ saldoTempo: 1_320_000 }));
    await waitFor(() => expect(angka("r1")).toMatchObject({ "Utang pelanggan sekarang": "Rp 1.320.000" }));
    expect(document.body.textContent).not.toContain("nota lama");
  });

  it.each<[string, Record<string, unknown>, Record<string, string>, string]>([
    ["in force, with an overdue part", { saldo: 120_000, saldo_lewat: 50_000, limit: 5_000_000, tempo_boleh: true },
      { "Tagihan lewat tempo": "Rp 50.000", "Utang pelanggan": "Rp 120.000", "Limit tempo": "Rp 5.000.000" }, "Tagihan lewat tempo: Rp 50.000 · Utang pelanggan Rp 120.000 · Limit tempo Rp 5.000.000"],
    ["no tempo allowed", { saldo: 120_000, saldo_lewat: 0, limit: 0, tempo_boleh: false },
      { "Utang pelanggan": "Rp 120.000", Tempo: PESAN_KODE.TEMPO_TIDAK_DIIZINKAN }, `Utang pelanggan Rp 120.000 · ${PESAN_KODE.TEMPO_TIDAK_DIIZINKAN}`],
  ])("the customer could not be read: the figures the database stored with the request, and when they were taken (%s)", async (_n, r, harap, kalimat) => {
    // a Koreksi: the stored debt already leaves the old nota out
    await buka([tempo({ notaId: "n-1", notaNomor: "INV-261207-009", rincian: { pelanggan_id: "p-1", ...r } })], takTerbaca);
    await waitFor(() => expect(angka("r1")).toEqual({ Pelanggan: "Nama belum terbaca", ...harap, Perhatian: "Angka saat persetujuan diminta.", "Nota baru": "Rp 700.000" }));
    expect(await dialogSetujui()).toContain(`Pelanggan: Nama belum terbaca · ${kalimat} · Angka saat persetujuan diminta. · Nota baru Rp 700.000`);
    expect(document.body.textContent).not.toMatch(/nota lama|dari kasir, belum diperiksa/);
  });

  it("the customer could not be read and the request has no figures of the database: the till's, said to be unchecked", async () => {
    await buka([tempo({ rincian: { pelanggan_id: "p-1", saldo: 0, limit: 5_000_000, saldo_lewat: 90_000, tempo_boleh: "true" } })], takTerbaca);
    await waitFor(() => expect(angka("r1")).toEqual({ Pelanggan: "Nama belum terbaca", "Utang pelanggan sekarang": "Rp 0", "Limit tempo": "Rp 5.000.000", Perhatian: "Utang dan limit dari kasir, belum diperiksa", "Nota baru": "Rp 700.000" }));
  });
});

describe("/persetujuan: an answer never takes away what was said about another decision", () => {
  const ongkir = (id: string, o: Partial<Persetujuan> = {}) => minta({ id, jenisAksi: "ongkir", nilaiBanding: 900_000, rincian: { ongkir: 600_000 }, ...o });
  const DISKON = "Disetujui: Diskon nota · Rp 15.000";
  const ONGKIR = "Disetujui: Ongkos kirim · Rp 600.000";
  const TOLAK_PO = { ...TOLAK, kode: "PO_SUDAH_DIPUTUSKAN", aksi: "putuskan_po" } as unknown as Jawaban<never>;
  /** an answer the test gives when it wants */
  const tunda = () => {
    let ya!: (x: Jawaban<never>) => void;
    const janji = new Promise<Jawaban<never>>((r) => { ya = r; });
    return { janji, jawab: (x: Jawaban<never>) => act(async () => { ya(x); }) };
  };
  const keluarMasuk = async (u: U) => {
    await u.click(screen.getByRole("link", { name: "PIN" }));
    await u.click(screen.getByRole("link", { name: /^Persetujuan/ }));
    await screen.findByText("Alasan r1");
  };
  /** r1 is approved and the page left and opened again before its answer */
  async function telat(u: U) {
    const x = await buka([diskon("r1"), ongkir("r2")]);
    const j1 = tunda();
    x.putus.mockImplementationOnce(() => j1.janji);
    await putuskan(u, "r1");
    await keluarMasuk(u);
    return { ...x, j1 };
  }
  /** the page with waiting POs, whose decisions are answered by the test, in the order they were pressed */
  async function denganPo(daftar: Persetujuan[], ...nomor: string[]) {
    const jawabPo: ReturnType<typeof tunda>[] = [];
    const x = await buka(daftar, (a) => {
      vi.spyOn(a, "poMenunggu").mockImplementation(async (t) => (t === CV ? nomor.map((n) => po(CV, n)) : []));
      vi.spyOn(a, "aksiSekali").mockImplementation((() => { const j = tunda(); jawabPo.push(j); return j.janji; }) as never);
    });
    await screen.findByText(nomor[0]!);
    return { ...x, jawabPo };
  }
  const tekanPo = (u: U, nomor: string) => u.click(within(keputusanPo(nomor)!).getByRole("button", { name: "Setujui" }));

  it("a late refusal that lands while another decision is on its way stays after that one is recorded, until it is closed", async () => {
    const u = userEvent.setup();
    const { putus, j1, isi } = await telat(u);
    const j2 = tunda();
    putus.mockImplementationOnce(() => j2.janji);
    await putuskan(u, "r2");
    await j1.jawab(TOLAK);
    isi.daftar = [diskon("r1")];
    await j2.jawab(OK);
    await screen.findByText(ONGKIR);
    expect(screen.queryByText("BATAS_PERSETUJUAN_LEWAT")).toBeTruthy();
    await u.click(within(screen.getByRole("alert")).getByRole("button", { name: "Tutup" }));
    expect(screen.queryByText("BATAS_PERSETUJUAN_LEWAT")).toBeNull();
    expect(screen.queryByText(ONGKIR)).toBeTruthy();
  });

  it("a late refusal that lands behind another request's confirmation stays after that one is recorded", async () => {
    const u = userEvent.setup();
    const { j1 } = await telat(u);
    await u.click(tombol("r2", "Setujui"));
    await j1.jawab(TOLAK);
    await u.click(await screen.findByRole("button", { name: "Ya, setujui" }));
    await screen.findByText(ONGKIR);
    expect(screen.queryByText("BATAS_PERSETUJUAN_LEWAT")).toBeTruthy();
  });

  it.each<[string, Jawaban<never>, string]>([["refusal", TOLAK_PO, "PO_SUDAH_DIPUTUSKAN"], ["approval", poDiputus("PO-SATU"), "PO PO-SATU disetujui"]])(
    "the %s of a PO that lands while a request's decision is on its way stays after that one is recorded; the next press clears both", async (_n, jawab, teks) => {
      const u = userEvent.setup();
      const { putus, jawabPo } = await denganPo([diskon("r1"), ongkir("r2")], "PO-SATU");
      const j1 = tunda();
      putus.mockImplementationOnce(() => j1.janji);
      await tekanPo(u, "PO-SATU");
      await putuskan(u, "r1");
      await jawabPo[0]!.jawab(jawab);
      await screen.findByText(teks);
      await j1.jawab(OK);
      await screen.findByText(DISKON);
      expect(screen.queryByText(teks)).toBeTruthy();
      await putuskan(u, "r2");
      await screen.findByText(ONGKIR);
      expect(screen.queryByText(teks)).toBeNull();
      expect(screen.queryByText(DISKON)).toBeNull();
    });

  it("a PO refusal that lands behind a request's confirmation is not cleared by its 'Ya'", async () => {
    const u = userEvent.setup();
    const { jawabPo } = await denganPo([diskon("r1")], "PO-SATU");
    await tekanPo(u, "PO-SATU");
    await u.click(tombol("r1", "Setujui"));
    await jawabPo[0]!.jawab(TOLAK_PO);
    await u.click(screen.getByRole("button", { name: "Ya, setujui" }));
    await screen.findByText(DISKON);
    expect(screen.queryByText("PO_SUDAH_DIPUTUSKAN")).toBeTruthy();
  });

  it.each<[string, Jawaban<never>, string]>([["approval", poDiputus("PO-SATU"), "PO PO-SATU disetujui"], ["refusal", TOLAK_PO, "PO_SUDAH_DIPUTUSKAN"]])(
    "'Hasil belum diketahui' of a request stays, with its request named, when a PO's %s lands after it", async (_n, jawab, teks) => {
      const u = userEvent.setup();
      const { putus, jawabPo } = await denganPo([diskon("r1")], "PO-SATU");
      putus.mockRejectedValueOnce(putusJaringan());
      await tekanPo(u, "PO-SATU");
      await putuskan(u, "r1");
      await screen.findByText("Hasil belum diketahui. Daftar dibaca ulang.");
      await jawabPo[0]!.jawab(jawab);
      await screen.findByText(teks);
      expect(screen.queryByText("Hasil belum diketahui. Daftar dibaca ulang.")?.textContent).toContain("Diskon nota · Rp 15.000");
    });

  it("the refusals of two POs decided one after the other are both told; pressing a PO clears what was there before", async () => {
    const u = userEvent.setup();
    const { jawabPo } = await denganPo([diskon("r1")], "PO-SATU", "PO-DUA");
    await putuskan(u, "r1");
    await screen.findByText(DISKON);
    await tekanPo(u, "PO-SATU");
    expect(screen.queryByText(DISKON)).toBeNull();
    await tekanPo(u, "PO-DUA");
    await jawabPo[0]!.jawab(TOLAK_PO);
    await jawabPo[1]!.jawab(TOLAK_PO);
    await waitFor(() => expect(screen.getAllByRole("alert").map((x) => /PO PO-\w+/.exec(x.textContent!)![0])).toEqual(["PO PO-SATU", "PO PO-DUA"]));
  });

  it("a PIN decision recorded while a phone decision is on its way: both results are told", async () => {
    const u = userEvent.setup();
    const { a, putus, isi } = await buka([diskon("r1")]);
    const saya = (await a.siapaSaya())!.uid;
    isi.daftar = [diskon("r1"), ongkir("r2", { dimintaOleh: saya })];
    await detak();
    const f = kartu("r2");
    await u.click(within(f).getByRole("button", { name: "Putuskan dengan PIN" }));
    await waitFor(() => expect((within(f).getByLabelText("Penyetuju") as HTMLSelectElement).options.length).toBeGreaterThan(1));
    await u.selectOptions(within(f).getByLabelText("Penyetuju"), saya);
    await u.type(within(f).getByLabelText("PIN penyetuju"), "123456");
    const [jPin, j1] = [tunda(), tunda()];
    putus.mockImplementationOnce(() => jPin.janji).mockImplementationOnce(() => j1.janji);
    await u.click(within(f).getByRole("button", { name: "Setujui" }));
    await putuskan(u, "r1");
    await jPin.jawab(OK);
    await screen.findByText(ONGKIR);
    await j1.jawab(OK);
    await screen.findByText(DISKON);
    expect(screen.queryByText(ONGKIR)).toBeTruthy();
  });
});

describe("/persetujuan: the PIN form waits as the phone decision does", () => {
  /** the owner's own tempo request, its PIN form open, the customer still being read */
  async function pinTempo(u: U) {
    let jawab!: (x: never) => void;
    const x = await buka([diskon("r1")], (a) => { vi.spyOn(a, "pelangganById").mockImplementation(() => new Promise((r) => { jawab = r as never; })); });
    const saya = (await x.a.siapaSaya())!.uid;
    x.isi.daftar = [minta({ id: "r2", jenisAksi: "tempo_lewat", dimintaOleh: saya, nilaiBanding: 700_000, rincian: { pelanggan_id: "p-1", saldo: 0, limit: 5_000_000 } }), diskon("r1")];
    await detak();
    const f = kartu("r2");
    await u.click(within(f).getByRole("button", { name: "Putuskan dengan PIN" }));
    await waitFor(() => expect((within(f).getByLabelText("Penyetuju") as HTMLSelectElement).options.length).toBeGreaterThan(1));
    const isiPin = async () => {
      await u.selectOptions(within(f).getByLabelText("Penyetuju"), saya);
      await u.type(within(f).getByLabelText("PIN penyetuju"), "123456");
      await u.type(within(f).getByLabelText("Catatan penyetuju"), "boleh");
      await u.click(within(f).getByRole("button", { name: "Setujui" }));
    };
    return { ...x, f, isiPin, terbaca: () => act(async () => { jawab({ nama: "Pelanggan Contoh", tempoAktif: true, limitTempo: 5_000_000, lamaTempoHari: 30, saldoTempo: 0, saldoLewat: 0 } as never); }) };
  }
  const TUNGGU = "Tunggu: data pelanggan permintaan ini masih dibaca.";

  it("nothing is sent while the customer is being read, and the card says why; once read it can be sent", async () => {
    const u = userEvent.setup();
    const { f, putus, isiPin, terbaca } = await pinTempo(u);
    await isiPin();
    expect(putus).not.toHaveBeenCalled();
    expect(within(f).queryByText(TUNGGU)).toBeTruthy();
    expect(within(f).getByRole("button", { name: "Setujui" }).matches(":disabled")).toBe(true);
    await terbaca();
    expect(within(f).queryByText(TUNGGU)).toBeNull();
    await isiPin();
    await waitFor(() => expect(putus.mock.calls.map(([x]) => [x.permintaan_id, x.keputusan, x.cara])).toEqual([["r2", "disetujui", "pin_di_kasir"]]));
  });

  it("nothing is sent for a request that is no longer there, and the card says so", async () => {
    const u = userEvent.setup();
    const { f, putus, isi, isiPin, terbaca } = await pinTempo(u);
    await terbaca();
    await u.type(within(f).getByLabelText("PIN penyetuju"), "1");   // the cursor is in the box: the card stays
    isi.daftar = [diskon("r1")];
    await detak();
    expect(within(kartu("r2")).queryByText("Permintaan ini sudah diputuskan atau sudah kedaluwarsa.")).toBeTruthy();
    await isiPin();
    expect(putus).not.toHaveBeenCalled();
  });
});

describe("/persetujuan: a side read that never answers", () => {
  const [SATU, DUA] = ["7a000000-0000-4000-8000-000000000001", "7a000000-0000-4000-8000-00000000000b"];
  const LABEL = "Pelanggan nota pengganti";
  const MEMUAT = "Umum (nota lama: Memuat nama…)";
  const BELUM = "Umum (nota lama: Nama belum terbaca)";
  type Baca = { jawab: (x: unknown) => void; gagal: (e: Error) => void };
  /** a read that answers only when the test says so; `baca`: each call of it, in order */
  const gantung = () => {
    const baca: Baca[] = [];
    return { baca, f: () => new Promise<never>((r, t) => { baca.push({ jawab: r as never, gagal: t }); }) };
  };
  const koreksi = (pelanggan: string) => minta({ id: "r1", jenisAksi: "koreksi", notaId: "n-lama", notaNomor: "INV-261207-009", nilaiBanding: 400_000, nilaiSelisih: 0,
    rincian: { pelanggan_id: pelanggan, pengganti: { total_tampil: 400_000 } } });
  const notaDari = (nama: string) => ({ id: "n-lama", pelanggan_id: SATU, pembeli: { nama } });
  const orang = (nama: string) => ({ nama, saldoLewat: 0, saldoTempo: 900_000, tempoAktif: true, limitTempo: 5_000_000, lamaTempoHari: 30 });
  /** a Koreksi for the walk-in customer, its old nota never read */
  const bukaGantung = async () => {
    const nota = gantung();
    return { ...(await buka([koreksi(PELANGGAN_UMUM_ID)], (a) => { vi.spyOn(a, "notaById").mockImplementation(nota.f); })), nota: nota.baca };
  };
  const bukaDialog = async (u: U, nama: "Setujui" | "Tolak") => {
    await u.click(tombol("r1", nama));
    const d = await screen.findByRole("dialog");
    return { d, ya: within(d).getByRole("button", { name: nama === "Setujui" ? "Ya, setujui" : "Ya, tolak" }) as HTMLButtonElement };
  };

  it("the old nota: no approval during its 10 seconds; after them the card says the name was not read and the owner decides", async () => {
    const u = userEvent.setup();
    const { putus, nota } = await bukaGantung();
    const { d, ya } = await bukaDialog(u, "Setujui");
    // a refresh within the 10 seconds changes nothing and does not ask again
    await detak();
    expect(d.textContent).toContain(`${LABEL}: ${MEMUAT}`);
    expect(ya.disabled).toBe(true);
    expect(nota.length).toBe(1);
    await sepuluhDetik();
    expect(d.textContent).toContain(`${LABEL}: ${BELUM}`);
    expect(angka("r1")).toMatchObject({ [LABEL]: BELUM });
    expect(ya.disabled).toBe(false);
    await u.click(ya);
    await waitFor(() => expect(putus.mock.calls.map(([x]) => [x.permintaan_id, x.keputusan])).toEqual([["r1", "disetujui"]]));
  });

  it("a read that was given up is asked again by a refresh and by 'Muat ulang', one still within its 10 seconds is not, nor one that answered", async () => {
    const u = userEvent.setup();
    const { nota } = await bukaGantung();
    const muatUlang = async () => { await u.click(screen.getByRole("button", { name: "Muat ulang" })); await act(async () => undefined); };
    await sepuluhDetik();
    await detak();
    expect(nota.length).toBe(2);
    await detak();
    await muatUlang();
    expect(nota.length).toBe(2);
    await sepuluhDetik();
    await muatUlang();
    expect(nota.length).toBe(3);
    // asked again, but what the card says stays until the answer: the decision is not locked again
    expect(angka("r1")).toMatchObject({ [LABEL]: BELUM });
    await act(async () => { nota[2]!.jawab(notaDari("Pelanggan Satu")); });
    expect(angka("r1")).toMatchObject({ [LABEL]: "Umum (nota lama: Pelanggan Satu)" });
    // its limit went with the answer
    expect(batasBaca.size).toBe(0);
    await detak();
    await muatUlang();
    expect(nota.length).toBe(3);
  });

  it("the late answer of a read that was given up is used, and the read is not done again", async () => {
    const { nota } = await bukaGantung();
    await sepuluhDetik();
    expect(angka("r1")).toMatchObject({ [LABEL]: BELUM });
    await act(async () => { nota[0]!.jawab(notaDari("Pelanggan Satu")); });
    expect(angka("r1")).toMatchObject({ [LABEL]: "Umum (nota lama: Pelanggan Satu)" });
    await detak();
    expect(nota.length).toBe(1);
  });

  it("the late answer or failure of a read that was given up changes nothing once a newer read was started", async () => {
    const { nota } = await bukaGantung();
    await sepuluhDetik();
    await detak();
    await sepuluhDetik();
    await detak();
    expect(nota.length).toBe(3);
    await act(async () => { nota[0]!.jawab(notaDari("Nama Usang")); });
    expect(angka("r1")).toMatchObject({ [LABEL]: BELUM });
    await act(async () => { nota[2]!.jawab(notaDari("Pelanggan Satu")); });
    await act(async () => { nota[1]!.gagal(putusJaringan()); });
    expect(angka("r1")).toMatchObject({ [LABEL]: "Umum (nota lama: Pelanggan Satu)" });
    await detak();
    expect(nota.length).toBe(3);
  });

  it("the customer and the old nota each have their own 10 seconds: an approval waits for both", async () => {
    const u = userEvent.setup();
    const [pelanggan, nota] = [gantung(), gantung()];
    await buka([koreksi(DUA)], (a) => { vi.spyOn(a, "pelangganById").mockImplementation(pelanggan.f); vi.spyOn(a, "notaById").mockImplementation(nota.f); });
    const { ya } = await bukaDialog(u, "Setujui");
    await act(async () => { nota.baca[0]!.jawab(notaDari("Pelanggan Satu")); });
    expect(angka("r1")).toMatchObject({ [LABEL]: "Memuat nama… (nota lama: Pelanggan Satu)" });
    expect(ya.disabled).toBe(true);
    await sepuluhDetik();
    expect(angka("r1")).toMatchObject({ [LABEL]: "Nama belum terbaca (nota lama: Pelanggan Satu)" });
    expect(ya.disabled).toBe(false);
    await detak();
    await act(async () => { pelanggan.baca[1]!.jawab(orang("Pelanggan Dua")); });
    expect(angka("r1")).toMatchObject({ [LABEL]: "Pelanggan Dua (nota lama: Pelanggan Satu)" });
    expect([pelanggan.baca.length, nota.baca.length]).toEqual([2, 1]);
  });

  it.each<[string, Partial<Persetujuan>, Record<string, string>, Record<string, string>]>([
    ["the customer of a tempo request", { jenisAksi: "tempo_lewat", rincian: { pelanggan_id: "p-1", saldo: 1_000_000, limit: 5_000_000, tempo_boleh: true, saldo_lewat: 0 } },
      { Pelanggan: "Memuat nama…", "Utang dan limit tempo": "Memuat…" }, { Pelanggan: "Nama belum terbaca", "Utang pelanggan": "Rp 1.000.000", Perhatian: "Angka saat persetujuan diminta." }],
    ["the supplier of a payment", { jenisAksi: "bayar_supplier", rincian: { supplier_id: "s-1", tempat: "kas" } }, { Supplier: "Memuat nama…" }, { Supplier: "Nama belum terbaca" }],
  ])("%s: the same limit, then what is shown for a failed read", async (_n, p, dulu, lalu) => {
    const u = userEvent.setup();
    const g = gantung();
    await buka([minta({ id: "r1", nilaiBanding: 700_000, ...p } as never)], (a) => { vi.spyOn(a, "pelangganById").mockImplementation(g.f); vi.spyOn(a, "daftarSupplier").mockImplementation(g.f); });
    const { ya } = await bukaDialog(u, "Setujui");
    expect(angka("r1")).toMatchObject(dulu);
    expect(ya.disabled).toBe(true);
    await sepuluhDetik();
    expect(angka("r1")).toMatchObject(lalu);
    expect(ya.disabled).toBe(false);
    await detak();
    expect(g.baca.length).toBe(2);
  });

  it.each<[string, Persetujuan]>([
    ["the old nota of a Koreksi", koreksi(PELANGGAN_UMUM_ID)],
    ["the customer of a tempo request", minta({ id: "r1", jenisAksi: "tempo_lewat", nilaiBanding: 700_000, rincian: { pelanggan_id: "p-1", saldo: 0, limit: 5_000_000 } })],
  ])("a refusal is not held back while %s is being read", async (_n, p) => {
    const u = userEvent.setup();
    const g = gantung();
    const { putus } = await buka([p], (a) => { vi.spyOn(a, "pelangganById").mockImplementation(g.f); vi.spyOn(a, "notaById").mockImplementation(g.f); });
    const { d, ya } = await bukaDialog(u, "Tolak");
    expect(d.textContent).toContain("Memuat nama…");
    expect(ya.disabled).toBe(false);
    await u.click(ya);
    await waitFor(() => expect(putus.mock.calls.map(([x]) => [x.permintaan_id, x.keputusan])).toEqual([["r1", "ditolak"]]));
  });

  it("the PIN form opens after the 10 seconds too", async () => {
    const u = userEvent.setup();
    const g = gantung();
    const { a, isi } = await buka([diskon("r2")], (x) => { vi.spyOn(x, "notaById").mockImplementation(g.f); });
    isi.daftar = [{ ...koreksi(PELANGGAN_UMUM_ID), dimintaOleh: (await a.siapaSaya())!.uid }];
    await detak();
    await u.click(await within(kartu("r1")).findByRole("button", { name: "Putuskan dengan PIN" }));
    expect(tombol("r1", "Setujui").matches(":disabled")).toBe(true);
    await sepuluhDetik();
    expect(angka("r1")).toMatchObject({ [LABEL]: BELUM });
    expect(kartu("r1").textContent).not.toContain("Tunggu:");
    expect(tombol("r1", "Setujui").matches(":disabled")).toBe(false);
    expect(tombol("r1", "Tolak").matches(":disabled")).toBe(false);
  });

  /** the owner's own tempo request with its PIN form filled in, the customer never read */
  const pinTempo = async (u: U) => {
    const g = gantung();
    const x = await buka([diskon("r2")], (a) => { vi.spyOn(a, "pelangganById").mockImplementation(g.f); });
    const saya = (await x.a.siapaSaya())!.uid;
    x.isi.daftar = [minta({ id: "r1", jenisAksi: "tempo_lewat", dimintaOleh: saya, nilaiBanding: 700_000, rincian: { pelanggan_id: "p-1", saldo: 0, limit: 5_000_000 } })];
    await detak();
    const f = within(kartu("r1"));
    await u.click(f.getByRole("button", { name: "Putuskan dengan PIN" }));
    await waitFor(() => expect((f.getByLabelText("Penyetuju") as HTMLSelectElement).options.length).toBeGreaterThan(1));
    await u.selectOptions(f.getByLabelText("Penyetuju"), saya);
    await u.type(f.getByLabelText("PIN penyetuju"), "123456");
    await u.type(f.getByLabelText("Catatan penyetuju"), "catatan contoh");
    return { ...x, f, baca: g.baca, isian: () => ["PIN penyetuju", "Catatan penyetuju"].map((l) => (f.getByLabelText(l) as HTMLInputElement).value) };
  };
  const nonaktif = () => (["Setujui", "Tolak"] as const).map((n) => tombol("r1", n).matches(":disabled"));
  const TUNGGU = "Tunggu: data pelanggan permintaan ini masih dibaca.";

  it("the PIN form: a refusal is sent at once while the customer is being read", async () => {
    const u = userEvent.setup();
    const { f, putus, isian } = await pinTempo(u);
    expect(f.queryByText(TUNGGU)).not.toBeNull();
    expect(nonaktif()).toEqual([true, false]);
    expect(isian()).toEqual(["123456", "catatan contoh"]);
    await u.click(tombol("r1", "Tolak"));
    await waitFor(() => expect(putus.mock.calls.map(([x]) => [x.permintaan_id, x.keputusan, x.cara, x.pin, x.catatan])).toEqual([["r1", "ditolak", "pin_di_kasir", "123456", "catatan contoh"]]));
  });

  it("the PIN form: no approval while the customer is being read, not even by a press that gets past the button; read, it is sent with what was typed", async () => {
    const u = userEvent.setup();
    const { f, putus, baca, isian } = await pinTempo(u);
    // what the button would do, run without the button's own check (React keeps the props on the element)
    const tekan = () => act(async () => {
      const b = tombol("r1", "Setujui");
      const kunci = Object.keys(b).find((k) => k.startsWith("__reactProps$"))!;
      await (b as unknown as Record<string, { onClick: () => unknown }>)[kunci]!.onClick();
    });
    await u.click(tombol("r1", "Setujui"));
    await tekan();
    expect(putus).not.toHaveBeenCalled();
    expect(nonaktif()).toEqual([true, false]);
    expect(isian()).toEqual(["123456", "catatan contoh"]);
    await act(async () => { baca[0]!.jawab(orang("Pelanggan Contoh")); });
    expect(f.queryByText(TUNGGU)).toBeNull();
    expect(nonaktif()).toEqual([false, false]);
    await tekan();
    await waitFor(() => expect(putus.mock.calls.map(([x]) => [x.permintaan_id, x.keputusan])).toEqual([["r1", "disetujui"]]));
  });

  it("leaving the page ends the limits of its reads", async () => {
    await bukaGantung();
    expect(batasBaca.size).toBe(1);
    cleanup();
    expect(batasBaca.size).toBe(0);
  });
});
