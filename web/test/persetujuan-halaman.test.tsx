// The page /persetujuan (hal/Persetujuan.tsx): each kind of request shows its figures, a decision is sent only from its confirmation,
// a note belongs to one request, and a refresh never moves or swaps the card being acted on. The requests are built here, as the asking
// screens and minta_persetujuan make them; every name, number and amount is invented.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Jawaban } from "@pos/kontrak";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import type { Persetujuan } from "../src/data/jenis.ts";
import { Katalog, PenyimpanMemori } from "../src/data/katalog.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2 } from "./bantu.ts";

/** The page's 10-second refresh, run by the test itself. */
let segarkan: (() => void)[] = [];
beforeEach(() => {
  segarkan = [];
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
  const asli = globalThis.setInterval;
  vi.spyOn(globalThis, "setInterval").mockImplementation(((f: () => void, ms?: number, ...x: unknown[]) => {
    if (ms === 10_000) { segarkan.push(f); return asli(() => undefined, 1_000_000); }
    return asli(f, ms, ...x);
  }) as typeof setInterval);
});
afterEach(() => { vi.restoreAllMocks(); Reflect.deleteProperty(document, "visibilityState"); });

const minta = (o: Partial<Persetujuan> & { id: string; jenisAksi: string }): Persetujuan => ({
  notaId: null, notaNomor: null, nilaiBanding: null, nilaiSelisih: null, alasan: `Alasan ${o.id}`, rincian: null, dimintaOleh: "uid-lain", dimintaOlehNama: "Kasir Contoh",
  kedaluwarsaPada: "2026-12-07T05:00:00Z", dibuatPada: "2026-12-07T02:00:00Z", ...o,
});
const diskon = (id: string, dibuatPada = "2026-12-07T02:00:00Z") =>
  minta({ id, jenisAksi: "diskon", nilaiBanding: 105_000, nilaiSelisih: 15_000, rincian: { total_tampil: 105_000, jumlah: 15_000, subtotal: 120_000, kunci_perangkat: "k-rahasia" }, dibuatPada });

const OK = { ok: true, kode: "OK", pesan: "", aksi: "putuskan_persetujuan", kunci: "k", ulangan: false, ref_galat: null, data: {}, rincian: null, peringatan: [] } as unknown as Jawaban<never>;
const TOLAK = { ...OK, ok: false, kode: "BATAS_PERSETUJUAN_LEWAT", data: null } as unknown as Jawaban<never>;

/** The page as the owner, with `isi.daftar` as what the store's read answers (changed by the test between two refreshes). */
async function buka(daftar: Persetujuan[]) {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("pemilik@contoh.test", "sandi123");
  const isi = { daftar };
  const baca = vi.spyOn(a, "persetujuanMenunggu").mockImplementation(async () => [...isi.daftar]);
  vi.spyOn(a, "persetujuanMenungguPemilik").mockResolvedValue([]);
  const putus = vi.spyOn(a, "putuskanPersetujuan").mockResolvedValue(OK);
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
      { "Utang pelanggan sekarang": "Rp 4.500.000", "Limit tempo": "Rp 5.000.000", "Nota baru": "Rp 700.000" }],
    ["tempo_lewat", { nilaiBanding: 700_000, rincian: { saldo: 0, limit: null } }, { "Utang pelanggan sekarang": "Rp 0", "Limit tempo": "belum ada", "Nota baru": "Rp 700.000" }],
    // the old total is known only when it was the larger one
    ["koreksi", { notaNomor: "INV-261207-001", nilaiBanding: 500_000, nilaiSelisih: -120_000, rincian: { pengganti: { total_tampil: 380_000, baris: [{}, {}] } } },
      { "Total lama": "Rp 500.000", "Total baru": "Rp 380.000", "Uang kembali": "Rp 120.000", "Isi nota baru": "2 baris" }],
    ["koreksi", { notaNomor: "INV-261207-002", nilaiBanding: 380_000, nilaiSelisih: 30_000, rincian: { pengganti: { total_tampil: 380_000 } } }, { "Total baru": "Rp 380.000", "Kurang bayar": "Rp 30.000" }],
    ["koreksi", { notaNomor: "INV-261207-003", nilaiBanding: 380_000, nilaiSelisih: 0, rincian: { pengganti: { total_tampil: 380_000 } } }, { "Total baru": "Rp 380.000", Selisih: "Tidak ada selisih" }],
    ["batalkan", { notaNomor: "INV-261207-004", nilaiBanding: 250_000, nilaiSelisih: -250_000, rincian: { total: 250_000 } }, { "Total nota": "Rp 250.000", "Uang kembali": "Rp 250.000" }],
    ["batalkan", { notaNomor: "INV-261207-005", nilaiBanding: 250_000, nilaiSelisih: 0, rincian: { total: 250_000 } }, { "Total nota": "Rp 250.000", "Uang kembali": "Rp 0" }],
    ["kas_keluar", { nilaiBanding: 750_000, rincian: { jumlah: 750_000, jenis: "pembelian_tunai" } }, { Jumlah: "Rp 750.000", Jenis: "Pembelian tunai" }],
    ["nota_kertas", { nilaiBanding: 320_000, rincian: { total_tampil: 320_000, nomor_kertas: "K-0007", tanggal_kertas: "2026-12-05" } },
      { "Nomor nota kertas": "K-0007", "Tanggal nota kertas": "05-12-2026", "Total nota": "Rp 320.000" }],
    ["pembelian", { nilaiBanding: 2_000_000, rincian: { supplier_id: "s-rahasia", nomor_nota: "SJ-10", tanggal_nota: "2026-12-06", cara_bayar: "tempo", jatuh_tempo: "2027-01-05", baris: [{}, {}, {}], bayar: null, catatan: null } },
      { "Nomor nota": "SJ-10", "Tanggal nota": "06-12-2026", Isi: "3 baris", Total: "Rp 2.000.000", "Jatuh tempo": "05-01-2027" }],
    ["koreksi_pembelian", { nilaiBanding: 2_000_000, rincian: { pengganti: { nomor_nota: "SJ-10", total_tampil: 1_500_000, baris: [{}] } } }, { "Nomor nota": "SJ-10", Isi: "1 baris", "Total lama": "Rp 2.000.000", "Total baru": "Rp 1.500.000" }],
    ["batalkan_pembelian", { nilaiBanding: 2_000_000, rincian: { nomor_nota: "SJ-10", total: 2_000_000 } }, { "Nomor nota": "SJ-10", Total: "Rp 2.000.000" }],
    ["pembagian_ongkir", { nilaiBanding: 400_000, rincian: { nomor_tagihan: "EK-3", tanggal_tagihan: "2026-12-06", bayar: { tempat: "rekening", jumlah: 400_000 }, catatan: "dua koli" } },
      { "Nomor tagihan": "EK-3", "Tanggal tagihan": "06-12-2026", Jumlah: "Rp 400.000", Dibayar: "Rp 400.000 dari Rekening", "Catatan dokumen": "dua koli" }],
    ["batalkan_pembagian_ongkir", { nilaiBanding: 400_000, rincian: { nomor: "EK-3", jumlah: 400_000 } }, { "Nomor tagihan": "EK-3", Jumlah: "Rp 400.000" }],
    ["bayar_supplier", { nilaiBanding: 900_000, rincian: { tempat: "kas", jumlah: 900_000, alokasi: [{}, {}], referensi: "TRX-1", catatan: null } }, { Jumlah: "Rp 900.000", "Bayar dari": "Kas kantor", Untuk: "2 tagihan", Referensi: "TRX-1" }],
    ["batalkan_pembayaran_supplier", { nilaiBanding: 900_000, rincian: { tempat: "laci", jumlah: 900_000 } }, { Jumlah: "Rp 900.000", "Dibayar dari": "Laci" }],
  ])("%s", async (jenisAksi, o, harap) => {
    await buka([minta({ id: "r1", jenisAksi, ...o })]);
    expect(angka("r1")).toEqual(harap);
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
    expect(angka("r3")).toEqual({ Barang: "nama belum terbaca di perangkat ini", Stok: "tambah 3", "Retur penjualan Toqoo": "ya" });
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
    expect(await screen.findByText("Disetujui")).toBeTruthy();
    await u.click(tombol("r2", "Tolak"));
    await u.click(within(await screen.findByRole("dialog", { name: "Tolak permintaan ini?" })).getByRole("button", { name: "Ya, tolak" }));
    expect(await screen.findByText("Ditolak")).toBeTruthy();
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
    expect(await screen.findByText("Disetujui")).toBeTruthy();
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
    putus.mockRejectedValueOnce(new GalatTransport("Failed to fetch"));
    await setujui();
    expect(await screen.findByText("Tidak ada koneksi")).toBeTruthy();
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
