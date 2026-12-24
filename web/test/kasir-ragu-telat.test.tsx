// [rev 3.56] A sale in doubt whose request lands late: Periksa beside a send, a "not found" that is overtaken, a cart changed after it, two
// stores read around the commit, another tab, another cashier. The same sale is never saved twice and a nota in the books is never hidden.
// Every name and number is invented.
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { BATAS_KIRIM_BAWAAN, kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { catatRagu, daftarRagu, hapusRagu, kembalikanRagu, type NotaRagu, raguKunci } from "../src/data/ragu.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
type AksiSimpan = "simpan_nota" | "simpan_keranjang" | "simpan_nota_kertas" | "koreksi_nota";
const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell
const UID = "uid-kasir-1";
const SIMPAN: readonly string[] = ["simpan_nota", "simpan_keranjang", "simpan_nota_kertas", "koreksi_nota"];
const UMUM = "00000000-0000-0000-0000-000000000001";
const ANDI = "0c0f0000-0000-4000-8000-c00000000001";   // tier tukang and a tempo limit in the CV only
const DUA_TOKO = "Nota ini dikirim untuk dua toko. Periksa Riwayat toko lain juga.";
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

const pasang = (a: AdapterPalsu, awal = "/kasir") => render(<MemoryRouter initialEntries={[awal]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
/**
 * Every save of the till goes through `cara`: `hilang` = it does not arrive and gets no answer, `gantung` = it is under way (no answer until
 * `jawab`), `biasa` = as it is. `tiba()` lets the first request that was held back (lost or hanging) reach the database now.
 */
async function siap(o: { cara?: "hilang" | "gantung" | "biasa"; awal?: string; buka?: (a: AdapterPalsu) => Promise<void> } = {}) {
  const u = userEvent.setup();
  const a = new AdapterPalsu({ sekarang: () => FEB });
  await a.masuk("kasir@contoh.test", "sandi123");
  for (const t of [CV, TOKO2]) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  await o.buka?.(a);
  localStorage.setItem("pos:perangkat", "PC kasir");
  const asli = a.aksiSekali.bind(a);
  const s = { cara: o.cara ?? "hilang", kirim: [] as { kunci: string; muatan: M }[], tahan: null as null | (() => ReturnType<typeof asli>), jawab: null as null | ((j: unknown) => void) };
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
    if (!SIMPAN.includes(ak)) return asli(ak, toko, kunci, muatan);
    const m = structuredClone(muatan) as M;
    s.kirim.push({ kunci, muatan: m });
    if (s.cara === "biasa") return asli(ak, toko, kunci, muatan);
    s.tahan ??= () => asli(ak, toko, kunci, m);
    if (s.cara === "gantung") return new Promise((res) => { s.jawab = res as (j: unknown) => void; });
    throw new GalatTransport("Failed to fetch");
  });
  pasang(a, o.awal);
  return { u, a, s, tiba: async () => { const j = await s.tahan!(); expect(j.ok, j.kode).toBe(true); return j; } };
}
const cari = () => screen.findByRole("textbox", { name: "Cari barang" });
async function tambah(u: U, kode = "CAT-0005", n = 1) {
  const c = await cari();
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  await u.clear(c);
  await u.type(c, kode);
  await waitFor(() => expect(within(screen.getByRole("listbox", { name: "Hasil cari" })).getAllByRole("option")).toHaveLength(1));
  await u.keyboard("{Enter}");
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(n));
}
const mati = (e: HTMLElement) => e.matches(":disabled");
const tombolProses = () => screen.getByRole("button", { name: /^Proses|^Memproses/ });
const tombolPeriksa = () => screen.getByRole("button", { name: "Periksa nota ini" });
/** Proses, and every answer is lost. */
const ragukan = async (u: U) => { await u.click(tombolProses()); await screen.findByText(/Hasil simpan belum diketahui/); };
const online = async () => { act(() => { window.dispatchEvent(new Event("online")); }); await waitFor(() => expect(mati(tombolProses())).toBe(false)); };
const tidakAda = async (u: U) => { await u.click(tombolPeriksa()); await screen.findByText("Nota belum tersimpan. Tekan Proses lagi (kunci yang sama)."); };
const buku = async (a: AdapterPalsu, t = TOKO2) => (await a.riwayatHariIni(t, 50, 0)).map((x) => x.total);
const catatan = () => daftarRagu(UID);
const layar = () => screen.queryAllByRole("status").concat(screen.queryAllByRole("alert")).map((e) => e.textContent ?? "").join(" | ");
async function muatUlang(a: AdapterPalsu) {
  cleanup();
  pasang(a);
  await cari();
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
}
async function terblokir() {
  await screen.findByRole("button", { name: "Periksa nota ini" });
  expect(screen.getByTestId("ragu-ringkas")).toBeTruthy();
  expect(mati(screen.getByRole("textbox", { name: "Cari barang" }))).toBe(true);
  expect(mati(screen.getByRole("button", { name: "Kosongkan" }))).toBe(true);
  expect(mati(tombolProses())).toBe(true);
}
async function setujui(u: U) {
  const d = await screen.findByRole("dialog", { name: "Persetujuan" });
  const alasan = within(d).getByLabelText("Alasan") as HTMLInputElement;
  if (!alasan.value) await u.type(alasan, "uji");
  await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
  const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
  await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
  await u.selectOptions(pilih, "uid-senior-1");
  await u.type(within(d).getByLabelText("PIN penyetuju"), "111111");
  await u.click(within(d).getByRole("button", { name: "Setujui" }));
}
/** A sale of each of the four saves, its first send in doubt and the connection back. */
async function raguDengan(aksi: AksiSimpan) {
  let nomor = "";
  const x = await siap(aksi !== "koreksi_nota" ? {} : { awal: "/riwayat", buka: async (a) => {
    const j = await a.aksiSekali("simpan_nota", TOKO2, kunciBaru(), muatanTunai(await satuanDari(a, TOKO2, "CAT-0005"), "1", 95_000));
    expect(j.ok, j.kode).toBe(true);
    nomor = (j.data as { nota: { nomor: string } }).nota.nomor;
  } });
  const { u } = x;
  if (aksi === "koreksi_nota") {
    await u.selectOptions(await screen.findByLabelText("Toko"), TOKO2);
    await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(nomor));
    await u.click(await within(await screen.findByRole("dialog", { name: "Detail nota" })).findByRole("button", { name: "Koreksi nota" }));
    const q = await screen.findByLabelText("Qty baris 1");
    await u.clear(q); await u.type(q, "2{Enter}");
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah qty");
  } else if (aksi === "simpan_keranjang") {
    await tambah(u, "HPL-0001", 1); await tambah(u, "CAT-0005", 2);
  } else await tambah(u);
  if (aksi === "simpan_nota_kertas") {
    await u.click(screen.getByRole("button", { name: "Nota kertas" }));
    await u.type(screen.getByLabelText("Nomor nota kertas"), "PK-501");
    await u.type(screen.getByLabelText("Tanggal nota kertas"), "2027-02-02");
  }
  await u.click(tombolProses());
  if (aksi === "simpan_nota_kertas" || aksi === "koreksi_nota") await setujui(u);
  await screen.findByText(/Hasil simpan belum diketahui/);
  await online();
  return x;
}

describe("Periksa and a send of the same key never run together", () => {
  it.each(["simpan_nota", "simpan_keranjang", "simpan_nota_kertas", "koreksi_nota"] as const)("%s: Periksa is off while the resend is under way, also in the same moment, and the record stays", async (aksi) => {
    const { a, s } = await raguDengan(aksi);
    const baca = vi.spyOn(a, "notaByKunci");
    s.cara = "gantung";
    const n = s.kirim.length;
    // both presses before the screen is drawn again: the button is still on in the second one
    const p = tombolPeriksa();
    act(() => { tombolProses().click(); p.click(); });
    await waitFor(() => expect(s.kirim).toHaveLength(n + 1));
    expect(baca).not.toHaveBeenCalled();
    expect(mati(tombolPeriksa())).toBe(true);
    expect(catatan().map((r) => r.kunci)).toEqual([s.kirim[0]!.kunci]);
  }, 30_000);

  it.each(["simpan_nota", "simpan_keranjang", "simpan_nota_kertas", "koreksi_nota"] as const)("%s: Proses sends nothing while Periksa is reading", async (aksi) => {
    const { u, a, s } = await raguDengan(aksi);
    s.cara = "biasa";
    const n = s.kirim.length;
    let lanjut: () => void = () => undefined;
    const tunggu = new Promise<void>((r) => { lanjut = r; });
    const asli = a.notaByKunci.bind(a);
    vi.spyOn(a, "notaByKunci").mockImplementation(async (t, k) => { await tunggu; return asli(t, k); });
    await u.click(tombolPeriksa());
    await u.click(tombolProses());
    act(() => { lanjut(); });
    await screen.findByText("Nota belum tersimpan. Tekan Proses lagi (kunci yang sama).");
    expect(s.kirim).toHaveLength(n);
  }, 30_000);

  it("the resend lands but the page goes before its answer: after the reload the till is blocked, Periksa shows the nota, the books hold one of 95.000", async () => {
    const { u, a, s, tiba } = await raguDengan("simpan_nota");
    s.cara = "gantung";
    await u.click(tombolProses());
    await waitFor(() => expect(s.jawab).not.toBeNull());
    await u.click(tombolPeriksa());
    await tiba();
    s.cara = "biasa";
    await muatUlang(a);
    await terblokir();
    await u.click(tombolPeriksa());
    await screen.findByTestId("nomor-nota");
    expect(await buku(a)).toEqual([95_000]);
    expect(catatan()).toEqual([]);
  }, 30_000);
});

describe("Periksa found nothing: the request may still land", () => {
  it("the record stays while the cart is free again; after a reload the till is blocked and shows the nota that landed meanwhile", async () => {
    const { u, a, s, tiba } = await siap();
    await tambah(u);
    await ragukan(u);
    await tidakAda(u);
    expect(mati(screen.getByLabelText("Qty baris 1"))).toBe(false);
    expect(mati(tombolPeriksa())).toBe(false);
    expect(catatan()).toHaveLength(1);
    await tiba();
    s.cara = "biasa";
    await muatUlang(a);
    await terblokir();
    await u.click(tombolPeriksa());
    await screen.findByTestId("nomor-nota");
    expect(await buku(a)).toEqual([95_000]);
    expect(catatan()).toEqual([]);
  }, 30_000);

  it("Kosongkan after it: the block comes without a reload, Periksa di Kasir has something to check, and Masukkan dari awal ends it", async () => {
    const { u } = await siap();
    await tambah(u);
    await ragukan(u);
    await tidakAda(u);
    await u.click(screen.getByRole("button", { name: "Kosongkan" }));
    await terblokir();
    expect(screen.getByTestId("ragu-ringkas").textContent).toContain("1 baris, total Rp 95.000");
    await u.click(screen.getByRole("button", { name: "Keluar" }));
    await u.click(within(await screen.findByRole("dialog", { name: "Keluar" })).getByRole("button", { name: "Periksa di Kasir" }));
    await u.click(tombolPeriksa());
    await u.click(await screen.findByRole("button", { name: "Masukkan dari awal" }));
    expect(catatan()).toEqual([]);
    expect(mati(screen.getByRole("textbox", { name: "Cari barang" }))).toBe(false);
  }, 30_000);

  it("the cart is changed and its new send is lost too: the record is the cart as sent last, with every store the key went to", async () => {
    const { u, a, s } = await siap();
    await tambah(u);
    await ragukan(u);
    await tidakAda(u);
    await tambah(u, "HPL-0001", 2);
    await ragukan(u);
    const akhir = s.kirim.at(-1)!;
    expect(catatan()).toMatchObject([{ aksi: "simpan_keranjang", tokos: [CV, TOKO2].sort(), baris: 2, total: 280_000, kunci: akhir.kunci, muatan: akhir.muatan }]);
    s.cara = "biasa";
    await muatUlang(a);
    await u.click(await screen.findByRole("button", { name: "Kirim ulang" }));
    await screen.findByTestId("nomor-nota-2");
    expect([await buku(a, CV), await buku(a)]).toEqual([[185_000], [95_000]]);
  }, 30_000);
});

describe("Periksa found nothing and the cart is still there: the till keeps offering Periksa while its record exists", () => {
  it("Keluar asks for a check, Periksa di Kasir leads to the button, and it finds the nota that landed meanwhile", async () => {
    const { u, a, tiba } = await siap();
    await tambah(u);
    await ragukan(u);
    await tidakAda(u);
    await u.click(screen.getByRole("link", { name: /^Riwayat/ }));
    await u.click(screen.getByRole("button", { name: "Keluar" }));
    await u.click(within(await screen.findByRole("dialog", { name: "Keluar" })).getByRole("button", { name: "Periksa di Kasir" }));
    await cari();
    expect(mati(tombolPeriksa())).toBe(false);
    expect(mati(tombolProses())).toBe(false);
    expect(mati(screen.getByRole("button", { name: "Kosongkan" }))).toBe(false);
    await tidakAda(u);   // still not there: the button stays
    await tiba();
    await u.click(tombolPeriksa());
    await screen.findByTestId("nomor-nota");
    expect(await buku(a)).toEqual([95_000]);
    expect(catatan()).toEqual([]);
    await u.click(screen.getByRole("link", { name: /^Kasir/ }));
    await cari();
    expect(screen.queryByRole("button", { name: "Periksa nota ini" })).toBeNull();
  }, 30_000);

  it("the cart is locked while it reads (nothing typed meanwhile can be lost); without a connection it is free again and the button stays", async () => {
    const { u, a } = await siap();
    await tambah(u);
    await ragukan(u);
    await tidakAda(u);
    let gagal: () => void = () => undefined;
    const baca = vi.spyOn(a, "notaByKunci").mockImplementation(() => new Promise((_, rej) => { gagal = () => rej(new GalatTransport("Failed to fetch")); }));
    await u.click(tombolPeriksa());
    expect(mati(screen.getByLabelText("Qty baris 1"))).toBe(true);
    expect(mati(screen.getByRole("textbox", { name: "Cari barang" }))).toBe(true);
    await act(async () => { gagal(); });
    await waitFor(() => expect(mati(screen.getByLabelText("Qty baris 1"))).toBe(false));
    expect(layar()).toContain("Tidak ada koneksi");
    expect(mati(tombolPeriksa())).toBe(false);
    expect(baca).toHaveBeenCalledTimes(1);
    expect(catatan()).toHaveLength(1);
  }, 30_000);

  it("it is off while the cart is sent again, and gone once that send has a definite answer", async () => {
    const { u, a, s } = await siap();
    await tambah(u);
    await ragukan(u);
    await tidakAda(u);
    s.cara = "gantung";
    s.tahan = null;
    a.ubahHarga("CAT-0005", 99_000);
    await u.click(tombolProses());
    await waitFor(() => expect(s.jawab).not.toBeNull());
    expect(mati(tombolPeriksa())).toBe(true);
    const j = await s.tahan!();
    expect(j.kode).toBe("HARGA_BERUBAH");
    await act(async () => { s.jawab!(j); });
    await waitFor(() => expect(mati(tombolProses())).toBe(false));
    expect(screen.queryByRole("button", { name: "Periksa nota ini" })).toBeNull();
    expect(catatan()).toEqual([]);
  }, 30_000);

  it("a first send shows no Periksa button before its outcome is in doubt, also when the window gets the focus meanwhile", async () => {
    const { u, s } = await siap({ cara: "gantung" });
    await tambah(u);
    await u.click(tombolProses());
    await waitFor(() => expect(s.jawab).not.toBeNull());
    act(() => { window.dispatchEvent(new Event("focus")); });
    expect(catatan()).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Periksa nota ini" })).toBeNull();
  }, 30_000);
});

describe("the cart was changed after 'not found' and then the first send landed", () => {
  const dipakai = async (u: U) => { await u.click(tombolProses()); await waitFor(() => expect(layar()).toContain("KUNCI_SUDAH_DIPAKAI")); };
  const keKasir = async (u: U) => { await u.click(screen.getByRole("link", { name: /^Kasir/ })); await cari(); };

  it("two stores sent, the CV line removed: both notas are shown and the till says that the saved cart is the earlier one, until the next sale starts", async () => {
    const { u, a, s, tiba } = await siap();
    await tambah(u, "HPL-0001", 1); await tambah(u, "CAT-0005", 2);
    await ragukan(u);
    await tidakAda(u);
    await u.click(screen.getByRole("button", { name: "Hapus baris 1" }));
    await tiba();
    s.cara = "biasa";
    await dipakai(u);
    await u.click(tombolPeriksa());
    expect((await screen.findByTestId("nomor-nota-2")).textContent).toContain("TK2-270202-001");
    expect(screen.getByTestId("nomor-nota").textContent).toContain("INV-270202-001");
    await keKasir(u);
    const teks = "Yang tersimpan adalah keranjang sebelum diubah: INV-270202-001 Rp 185.000 dan TK2-270202-001 Rp 95.000. Perubahan sesudahnya BELUM tersimpan. Periksa nota yang tercetak, lalu masukkan yang belum ada sebagai nota baru.";
    expect(screen.getByText(teks)).toBeTruthy();
    expect(screen.queryAllByTestId("baris-keranjang")).toHaveLength(0);
    expect([await buku(a, CV), await buku(a)]).toEqual([[185_000], [95_000]]);
    await tambah(u);
    expect(screen.queryByText(teks)).toBeNull();
  }, 30_000);

  it("one store sent, an item of the other store added: told that the added item is not saved", async () => {
    const { u, a, s, tiba } = await siap();
    await tambah(u);
    await ragukan(u);
    await tidakAda(u);
    await tambah(u, "HPL-0001", 2);
    await tiba();
    s.cara = "biasa";
    await dipakai(u);
    await u.click(tombolPeriksa());
    expect((await screen.findByTestId("nomor-nota")).textContent).toContain("TK2-270202-001");
    await keKasir(u);
    expect(screen.getByText("Yang tersimpan adalah keranjang sebelum diubah: TK2-270202-001 Rp 95.000. Perubahan sesudahnya BELUM tersimpan. Periksa nota yang tercetak, lalu masukkan yang belum ada sebagai nota baru.")).toBeTruthy();
    expect(layar()).not.toContain(DUA_TOKO);   // the stored answer names one nota: there is no other
    expect([await buku(a, CV), await buku(a)]).toEqual([[], [95_000]]);
  }, 30_000);

  it("the quantity raised from 1 to 2: told; after a reload the same, against the cart as sent last", async () => {
    const { u, a, s, tiba } = await siap();
    await tambah(u);
    await ragukan(u);
    await tidakAda(u);
    const q = screen.getByLabelText("Qty baris 1");
    await u.clear(q); await u.type(q, "2{Enter}");
    await ragukan(u);
    await tiba();
    s.cara = "biasa";
    await muatUlang(a);
    await terblokir();
    expect(screen.getByTestId("ragu-ringkas").textContent).toContain("total Rp 190.000");
    await u.click(tombolPeriksa());
    await screen.findByTestId("nomor-nota");
    await keKasir(u);
    expect(layar()).toContain("Yang tersimpan adalah keranjang sebelum diubah: TK2-270202-001 Rp 95.000. Perubahan sesudahnya BELUM tersimpan.");
  }, 30_000);

  /** Same store, same total, same number of lines: only the lines themselves tell that the cart is another one. `awal`/`ubah`: before and after. */
  const samaTotal: Record<string, { total: number; harga: [string, number][]; awal: (u: U) => Promise<void>; ubah: (u: U) => Promise<void> }> = {
    "another item at the same price": { total: 185_000, harga: [["PLY-0009", 185_000]],
      awal: (u) => tambah(u, "HPL-0001"),
      ubah: async (u) => { await tambah(u, "PLY-0009", 2); await u.click(screen.getByRole("button", { name: "Hapus baris 1" })); await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1)); } },
    "another unit at the same price": { total: 600_000, harga: [["LEM-0001", 600_000]],
      awal: (u) => tambah(u, "LEM-0001"),
      ubah: async (u) => { const p = screen.getByLabelText("Satuan baris 1") as HTMLSelectElement; await u.selectOptions(p, within(p).getByRole("option", { name: /dus/ })); } },
    "the quantities of two lines exchanged": { total: 555_000, harga: [["PLY-0009", 185_000]],
      awal: async (u) => { await tambah(u, "HPL-0001"); await tambah(u, "PLY-0009", 2); await qty(u, 2, "2"); },
      ubah: async (u) => { await qty(u, 1, "2"); await qty(u, 2, "1"); } },
  };
  const qty = async (u: U, baris: number, n: string) => { const q = screen.getByLabelText(`Qty baris ${baris}`); await u.clear(q); await u.type(q, `${n}{Enter}`); };

  it.each(Object.keys(samaTotal).flatMap((x) => [[x, "in the page"], [x, "after a reload"]] as const))("%s, found %s: told, though store, total and number of lines are equal", async (apa, di) => {
    const c = samaTotal[apa]!;
    const { u, a, s, tiba } = await siap({ buka: async (x) => { for (const [kode, h] of c.harga) x.ubahHarga(kode, h); } });
    await c.awal(u);
    expect(screen.getByTestId("total").textContent).toBe(`Total Rp ${c.total.toLocaleString("id-ID")}`);
    await ragukan(u);
    await tidakAda(u);
    await c.ubah(u);
    expect(screen.getByTestId("total").textContent).toBe(`Total Rp ${c.total.toLocaleString("id-ID")}`);
    if (di === "after a reload") {
      await ragukan(u);   // the changed cart is sent and lost too: the record holds it
      await tiba();
      await muatUlang(a);
    } else {
      await tiba();
      s.cara = "biasa";
      await dipakai(u);
    }
    await u.click(tombolPeriksa());
    await screen.findByTestId("nomor-nota");
    await keKasir(u);
    expect(screen.getByText(`Yang tersimpan adalah keranjang sebelum diubah: INV-270202-001 Rp ${c.total.toLocaleString("id-ID")}. Perubahan sesudahnya BELUM tersimpan. Periksa nota yang tercetak, lalu masukkan yang belum ada sebagai nota baru.`)).toBeTruthy();
    expect(await buku(a, CV)).toEqual([c.total]);
  }, 30_000);

  it.each(["in the page", "after a reload"])("a sale with a delivery fee and a part quantity, unchanged and found %s: no such line, whatever way the books write the quantity", async (di) => {
    const { u, a, tiba } = await siap();
    await tambah(u, "EDG-0022");
    await qty(u, 1, "2,5");
    await u.type(screen.getByLabelText("Ongkos kirim"), "10000");
    await u.tab();
    await waitFor(() => expect(screen.getByTestId("total").textContent).toBe("Total Rp 18.750"));
    await ragukan(u);
    await online();
    await tiba();
    const asli = a.notaByKunci.bind(a);
    // the database writes a quantity with three decimals, and the delivery fee as a line of its own
    vi.spyOn(a, "notaByKunci").mockImplementation(async (t, k) => (await asli(t, k)).map((n) => ({ ...n, baris: n.baris.map((b) => ({ ...b, qty: Number(b.qty).toFixed(3) })) })));
    if (di === "after a reload") await muatUlang(a);
    await u.click(tombolPeriksa());
    await screen.findByTestId("nomor-nota");
    await keKasir(u);
    expect((await a.riwayatHariIni(CV, 50, 0)).map((x) => x.total)).toEqual([18_750]);
    expect(layar()).not.toContain("Yang tersimpan adalah");
  }, 30_000);

  it.each((["simpan_nota", "simpan_keranjang", "simpan_nota_kertas", "koreksi_nota"] as const).flatMap((x) => [[x, "in the page"], [x, "after a reload"]] as const))("%s unchanged and found %s: no such line", async (aksi, di) => {
    const { u, a, tiba } = await raguDengan(aksi);
    await tiba();
    if (di === "after a reload") await muatUlang(a);
    await u.click(tombolPeriksa());
    if (aksi === "simpan_nota_kertas") await screen.findByText("Nota kertas PK-501 tersimpan");
    else await screen.findByTestId("nomor-nota");
    if (aksi !== "simpan_nota_kertas") await keKasir(u);
    expect(layar()).not.toMatch(/Yang tersimpan adalah|dikirim untuk dua toko/);
    expect(catatan()).toEqual([]);
  }, 30_000);

  // [rev 3.56] (k7K-1) store, total and lines are equal, but how it was paid or who bought it was changed after "not found"
  const BAYAR_LAIN = (daftar: string) => `Yang tersimpan adalah nota sebelum diubah: ${daftar}. Cara bayar atau pelanggan yang diubah sesudahnya BELUM tersimpan. Periksa nota yang tercetak. Bila salah, batalkan nota itu dari Riwayat, lalu masukkan lagi.`;
  const andi = async (u: U) => {
    await u.click(screen.getByRole("button", { name: "Ganti" }));
    await u.type(screen.getByLabelText("Cari pelanggan"), "Andi");
    await u.click(await screen.findByRole("button", { name: /Pak Andi Tukang/ }));
    await waitFor(() => expect(screen.getByTestId("pelanggan").textContent).toBe("Pak Andi Tukang"));
  };
  const tekan = (u: U, nama: string) => u.click(screen.getByRole("button", { name: nama }));
  const transfer = async (u: U) => { await tekan(u, "Transfer"); await u.type(screen.getByLabelText("Referensi transfer"), "TRF-UJI-1"); };
  /** `buku`: what the books hold afterwards, `total`: of the cart, before and after the change */
  const bayarLain: Record<string, { daftar: string; buku: string; awal: (u: U) => Promise<void>; ubah: (u: U) => Promise<void> }> = {
    "Tunai changed to Transfer": { daftar: "TK2-270202-001 Rp 95.000", buku: "Umum: tunai 95000",
      awal: (u) => tambah(u), ubah: transfer },
    "Tempo changed to Tunai": { daftar: "INV-270202-001 Rp 178.000", buku: "Pak Andi Tukang: tempo 178000",
      awal: async (u) => { await tambah(u, "HPL-0001"); await andi(u); await tekan(u, "Tempo"); }, ubah: (u) => tekan(u, "Tunai") },
    "Umum changed to Pak Andi": { daftar: "TK2-270202-001 Rp 95.000", buku: "Umum: tunai 95000",
      awal: (u) => tambah(u), ubah: andi },
    "Tunai + Transfer with another cash part": { daftar: "INV-270202-001 Rp 185.000", buku: "Umum: tunai 50000, transfer 135000",
      awal: (u) => campur(u, "50000"), ubah: async (u) => { const t = screen.getByLabelText(/^Tunai/); await u.clear(t); await u.type(t, "60000"); await u.tab(); } },
    "two stores, one of them changed to Transfer": { daftar: "INV-270202-001 Rp 185.000 dan TK2-270202-001 Rp 95.000", buku: "Umum: tunai 185000 | Umum: tunai 95000",
      awal: async (u) => { await tambah(u, "HPL-0001"); await tambah(u, "CAT-0005", 2); },
      ubah: async (u) => { await tekan(u, "Transfer Toko Contoh Dua"); await u.type(screen.getByLabelText("Referensi transfer Toko Contoh Dua"), "TRF-UJI-2"); } },
  };
  async function campur(u: U, tunai: string) {
    await tambah(u, "HPL-0001");
    await tekan(u, "Tunai + Transfer");
    await u.type(screen.getByLabelText(/^Tunai/), tunai);
    await u.type(screen.getByLabelText("Referensi transfer"), "TRF-UJI-1");
    await u.tab();
  }
  const siapBayar = () => siap({ buka: async (x) => { x.ubahHarga("CAT-0005", 95_000, undefined, "tukang"); x.aturBayarCampur(CV, true); } });
  const diBuku = async (a: AdapterPalsu, kunci: string) => (await Promise.all([CV, TOKO2].map((t) => a.notaByKunci(t, kunci)))).flat()
    .map((n) => `${n.pelanggan_id === UMUM ? "Umum" : n.pembeli.nama}: ${n.pembayaran.map((p) => `${p.metode} ${p.jumlah}`).join(", ")}`).join(" | ");

  it.each(Object.keys(bayarLain).flatMap((x) => [[x, "in the page"], [x, "after a reload"]] as const))("%s, found %s: told that the change is not saved, though store, total and lines are equal", async (apa, di) => {
    const c = bayarLain[apa]!;
    const { u, a, s, tiba } = await siapBayar();
    await c.awal(u);
    const total = screen.getByTestId("total").textContent;
    await waitFor(() => expect(mati(tombolProses())).toBe(false));
    await ragukan(u);
    await online();
    await tidakAda(u);
    await c.ubah(u);
    expect(screen.getByTestId("total").textContent).toBe(total);
    await waitFor(() => expect(mati(tombolProses())).toBe(false));
    if (di === "after a reload") {
      await ragukan(u);
      await tiba();
      await muatUlang(a);
      await terblokir();
    } else {
      await tiba();
      s.cara = "biasa";
      await dipakai(u);
    }
    await u.click(tombolPeriksa());
    await screen.findByTestId("nomor-nota");
    await keKasir(u);
    expect(await diBuku(a, s.kirim[0]!.kunci)).toBe(c.buku);
    expect(screen.getByText(BAYAR_LAIN(c.daftar))).toBeTruthy();
    expect(layar()).not.toContain("keranjang sebelum diubah");
    expect(catatan()).toEqual([]);
  }, 30_000);

  it("the quantity AND the payment changed: only the words about the cart, not both", async () => {
    const { u, tiba } = await siapBayar();
    await tambah(u);
    await ragukan(u); await online(); await tidakAda(u);
    await qty(u, 1, "2");
    await transfer(u);
    await tiba();
    await u.click(tombolPeriksa());
    await screen.findByTestId("nomor-nota");
    await keKasir(u);
    expect(layar()).toContain("Yang tersimpan adalah keranjang sebelum diubah: TK2-270202-001 Rp 95.000.");
    expect(layar()).not.toContain("nota sebelum diubah");
  }, 30_000);

  it("a Koreksi whose customer was changed: told", async () => {
    const { u, tiba } = await raguDengan("koreksi_nota");
    await tidakAda(u);
    await andi(u);
    await u.selectOptions(screen.getByLabelText("Tingkat harga"), "standar");
    await tiba();
    await u.click(tombolPeriksa());
    await screen.findByTestId("nomor-nota");
    await keKasir(u);
    expect(layar()).toContain("Yang tersimpan adalah nota sebelum diubah: TK2-270202-001-K Rp 190.000. Cara bayar atau pelanggan");
  }, 30_000);

  /** Nothing was changed: Periksa says nothing, whatever way it was paid. (Tunai, two stores, a paper nota and a Koreksi of an ordinary sale: the test above.) */
  const samaSaja: Record<string, (u: U) => Promise<void>> = {
    "Tunai with more money than the total": async (u) => { await tambah(u); await u.type(screen.getByLabelText(/^Uang diterima/), "100000"); await u.tab(); },
    "Transfer with a reference": async (u) => { await tambah(u); await transfer(u); },
    "Tempo of Pak Andi": bayarLain["Tempo changed to Tunai"]!.awal,
    "Tunai + Transfer": (u) => campur(u, "50000"),
    "two stores, Pak Andi, Tempo and Transfer": async (u) => {
      await tambah(u, "HPL-0001"); await tambah(u, "CAT-0005", 2);
      await andi(u);
      await tekan(u, "Tempo CV Contoh Jaya");
      await tekan(u, "Transfer Toko Contoh Dua");
      await u.type(screen.getByLabelText("Referensi transfer Toko Contoh Dua"), "TRF-UJI-2");
    },
    "a paper nota of Pak Andi on Tempo": async (u) => {
      await bayarLain["Tempo changed to Tunai"]!.awal(u);
      await tekan(u, "Nota kertas");
      await u.type(screen.getByLabelText("Nomor nota kertas"), "PK-502");
      await u.type(screen.getByLabelText("Tanggal nota kertas"), "2027-02-02");
    },
  };
  it.each(Object.keys(samaSaja).flatMap((x) => [[x, "in the page"], [x, "after a reload"]] as const))("%s, unchanged and found %s: nothing is said", async (apa, di) => {
    const { u, a, s, tiba } = await siapBayar();
    await samaSaja[apa]!(u);
    await waitFor(() => expect(mati(tombolProses())).toBe(false));
    await u.click(tombolProses());
    if (apa.startsWith("a paper nota")) await setujui(u);
    await screen.findByText(/Hasil simpan belum diketahui/);
    await tiba();
    // a tempo nota paid in part by the time it is found: that row is not a payment of the sale
    const asli = a.notaByKunci.bind(a);
    vi.spyOn(a, "notaByKunci").mockImplementation(async (t, k) => (await asli(t, k)).map((n) => (n.pembayaran.some((p) => p.metode === "tempo")
      ? { ...n, pembayaran: [{ ...n.pembayaran[0]!, id: kunciBaru(), jenis: "pelunasan" as const, metode: "tunai" as const, jumlah: 20_000 }, ...n.pembayaran] } : n)));
    if (di === "after a reload") await muatUlang(a);
    else act(() => { window.dispatchEvent(new Event("online")); });
    await u.click(tombolPeriksa());
    if (apa.startsWith("a paper nota")) await screen.findByText("Nota kertas PK-502 tersimpan");
    else { await screen.findByTestId("nomor-nota"); await keKasir(u); }
    expect(await diBuku(a, s.kirim[0]!.kunci)).not.toBe("");
    expect(layar()).not.toMatch(/Yang tersimpan adalah|dikirim untuk dua toko/);
    expect(catatan()).toEqual([]);
  }, 30_000);

  it.each(["in the page", "after a reload"])("a Koreksi of a transfer of Pak Andi, the difference paid in cash, unchanged and found %s: nothing is said (its payment is only the difference)", async (di) => {
    let nomor = "";
    const { u, a, tiba } = await siap({ awal: "/riwayat", buka: async (x) => {
      const j = await x.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(await satuanDari(x, CV, "HPL-0001"), "1", 178_000, { pelanggan_id: ANDI, pembayaran: [{ metode: "transfer", jumlah: 178_000, uang_diterima: null, referensi: "TRF-UJI-3" }] }));
      expect(j.ok, j.kode).toBe(true);
      nomor = (j.data as { nota: { nomor: string } }).nota.nomor;
    } });
    await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(nomor));
    await u.click(await within(await screen.findByRole("dialog", { name: "Detail nota" })).findByRole("button", { name: "Koreksi nota" }));
    await waitFor(() => expect(screen.getByTestId("pelanggan").textContent).toBe("Pak Andi Tukang"));
    await qty(u, 1, "2");
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah qty");
    await tekan(u, "Tunai");
    await u.click(tombolProses());
    await setujui(u);
    await screen.findByText(/Hasil simpan belum diketahui/);
    await tiba();
    if (di === "after a reload") await muatUlang(a);
    else await online();
    await u.click(tombolPeriksa());
    expect((await screen.findByTestId("nomor-nota")).textContent).toContain(`${nomor}-K`);
    await keKasir(u);
    expect(layar()).not.toContain("Yang tersimpan adalah");
  }, 30_000);
});

describe("a two-store save that commits between the two reads of Periksa", () => {
  /** `ke` = the read after which the request lands; the reads after it see both notas. `sebelah`: the other store stays out of sight. */
  const mendaratDiAntara = (a: AdapterPalsu, tiba: () => Promise<unknown>, sebelah = false) => {
    const asli = a.notaByKunci.bind(a);
    let pertama: Promise<unknown> | null = null;
    return vi.spyOn(a, "notaByKunci").mockImplementation(async (t, k) => {
      if (t === CV) { const r = await asli(t, k); if (!pertama) { pertama = tiba(); return r; } return sebelah ? [] : r; }
      await waitFor(() => expect(pertama).not.toBeNull());
      await pertama;
      return asli(t, k);
    });
  };

  it.each(["in the page", "after a reload"])("%s: the stored answer names both, so both are shown", async (di) => {
    const { u, a, tiba } = await raguDengan("simpan_keranjang");
    if (di === "after a reload") await muatUlang(a);
    mendaratDiAntara(a, tiba);
    await u.click(tombolPeriksa());
    expect((await screen.findByTestId("nomor-nota-2")).textContent).toContain("TK2-270202-001");
    expect(screen.getByTestId("nomor-nota").textContent).toContain("INV-270202-001");
  }, 30_000);

  it("the stored answer cannot be read: both stores are read once more", async () => {
    const { u, a, tiba } = await raguDengan("simpan_keranjang");
    const baca = mendaratDiAntara(a, tiba);
    vi.spyOn(a, "jawabanAksi").mockRejectedValue(new GalatTransport("Failed to fetch"));
    await u.click(tombolPeriksa());
    await screen.findByTestId("nomor-nota-2", undefined, { timeout: 10_000 });
    expect(baca).toHaveBeenCalledTimes(4);
  }, 30_000);

  it("still one after two more rounds: that nota is shown and the till says to look in the other store too, not that the cart was changed", async () => {
    const { u, a, tiba } = await raguDengan("simpan_keranjang");
    const baca = mendaratDiAntara(a, tiba, true);
    vi.spyOn(a, "jawabanAksi").mockResolvedValue([]);
    await u.click(tombolPeriksa());
    expect((await screen.findByTestId("nomor-nota", undefined, { timeout: 10_000 })).textContent).toContain("TK2-270202-001");
    expect(baca).toHaveBeenCalledTimes(6);
    await u.click(screen.getByRole("link", { name: /^Kasir/ }));
    await cari();
    expect(screen.getByText(DUA_TOKO)).toBeTruthy();
    expect(layar()).not.toContain("Yang tersimpan adalah");
  }, 30_000);
});

describe("a sale left in doubt by another tab of the same cashier", () => {
  /** The other tab: saved, its answer lost, the tab closed. */
  async function tabLain(a: AdapterPalsu) {
    const kunci = kunciBaru();
    const muatan = muatanTunai(await satuanDari(a, TOKO2, "CAT-0005"), "1", 95_000);
    expect((await a.aksiSekali("simpan_nota", TOKO2, kunci, muatan)).ok).toBe(true);
    catatRagu(UID, { aksi: "simpan_nota", toko: TOKO2, tokos: [TOKO2], kunci, muatan, baris: 1, total: 95_000, waktu: FEB.toISOString() });
  }
  const kabar: Record<string, () => void> = {
    "a storage event": () => { window.dispatchEvent(new StorageEvent("storage", { key: Object.keys(localStorage).find((x) => x.startsWith("pos:ragu:"))! })); },
    focus: () => { window.dispatchEvent(new Event("focus")); },
    visibilitychange: () => { document.dispatchEvent(new Event("visibilitychange")); },
  };

  it.each(Object.keys(kabar))("%s blocks the open till; Periksa prints that nota and the cart being typed here stays", async (cara) => {
    const { u, a } = await siap({ cara: "biasa" });
    await tambah(u, "HPL-0001");
    await tabLain(a);
    act(() => { kabar[cara]!(); });
    await terblokir();
    expect(mati(screen.getByRole("button", { name: "Tahan" }))).toBe(true);
    await u.click(screen.getByRole("textbox", { name: "Cari barang" }));
    await u.keyboard("{F9}");
    await u.click(tombolPeriksa());
    expect((await screen.findByTestId("nomor-nota")).textContent).toContain("TK2-270202-001");
    await u.click(screen.getByRole("link", { name: /^Kasir/ }));
    await cari();
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Periksa nota ini" })).toBeNull();
    expect(mati(tombolProses())).toBe(false);
    expect([await buku(a, CV), await buku(a)]).toEqual([[], [95_000]]);
    expect(catatan()).toEqual([]);
  }, 30_000);

  it("the record of the cart this page is sending or checking itself is not taken for another tab's", async () => {
    const { u, s, a } = await siap({ cara: "gantung" });
    await tambah(u);
    await u.click(tombolProses());
    await waitFor(() => expect(s.jawab).not.toBeNull());
    act(() => { kabar["a storage event"]!(); kabar.focus!(); });
    expect(screen.queryByTestId("ragu-ringkas")).toBeNull();
    s.cara = "biasa";
    const j = await s.tahan!();
    await act(async () => { s.jawab!(j); });
    await screen.findByTestId("nomor-nota");
    expect(await buku(a)).toEqual([95_000]);
  }, 30_000);
});

it("a payload refused on the device was never sent: the record is again the cart that was sent before it", () => {
  const r: NotaRagu = { aksi: "simpan_nota", toko: TOKO2, tokos: [TOKO2], kunci: kunciBaru(), muatan: { versi: 1, isi: "a" }, baris: 1, total: 95_000, waktu: FEB.toISOString() };
  expect(catatRagu(UID, r)).toBe(false);
  const lama = raguKunci(UID, r.kunci);
  expect(catatRagu(UID, { ...r, toko: CV, tokos: [CV], muatan: { versi: 1, isi: "b" }, baris: 2, total: 280_000 })).toBe(true);
  expect(catatan()).toMatchObject([{ toko: CV, tokos: [CV, TOKO2].sort(), muatan: { isi: "b" }, baris: 2, total: 280_000 }]);
  kembalikanRagu(UID, r.kunci, lama);
  expect(catatan()).toEqual([r]);
  kembalikanRagu(UID, r.kunci, null);
  expect(catatan()).toEqual([]);
});

/** Keluar -> Keluar saja: nobody is signed in. */
async function keluarSaja(u: U) {
  await u.click(screen.getByRole("button", { name: "Keluar" }));
  await u.click(within(await screen.findByRole("dialog", { name: "Keluar" })).getByRole("button", { name: "Keluar saja" }));
  await screen.findByLabelText(/Email/i);
}
const masuk = async (a: AdapterPalsu, siapa: "kasir" | "senior") => { await act(async () => { await a.masuk(`${siapa}@contoh.test`, "sandi123"); }); };

describe("Keluar saja during a send, then the answer comes", () => {
  it.each((["saved", "refused"] as const).flatMap((x) => [[x, "while another cashier is signed in"], [x, "while nobody is signed in, and another cashier signs in first"]] as const))("%s, %s: nothing of it is shown to him; the first cashier finds the block at his next sign-in and Periksa tells him", async (hasil, kapan) => {
    const { u, a, s } = await siap({ cara: "gantung" });
    await tambah(u);
    await u.click(tombolProses());
    await waitFor(() => expect(s.jawab).not.toBeNull());
    if (hasil === "refused") a.ubahHarga("CAT-0005", 99_000);
    const j = await s.tahan!();   // the database had it before the sign-out; only the answer is late
    expect(j.ok).toBe(hasil === "saved");
    await keluarSaja(u);
    if (kapan === "while another cashier is signed in") {
      await masuk(a, "senior");
      await cari();
      await act(async () => { s.jawab!(j); });
    } else {
      await act(async () => { s.jawab!(j); });
      expect(a.penggunaKini()).toBeNull();
      await masuk(a, "senior");
      await cari();
    }
    s.cara = "biasa";
    await tambah(u, "HPL-0001");   // his till is free
    expect(screen.queryByTestId("nomor-nota")).toBeNull();
    expect(layar()).not.toMatch(/HARGA_BERUBAH|Periksa nota ini/);
    expect(catatan()).toHaveLength(1);
    await act(async () => { await a.keluar(); });
    await screen.findByLabelText(/Email/i);
    await masuk(a, "kasir");
    await cari();
    await terblokir();
    await u.click(tombolPeriksa());
    if (hasil === "saved") {
      await screen.findByTestId("nomor-nota");
      expect(catatan()).toEqual([]);
    } else {
      await screen.findByText("Nota itu belum tersimpan. Kirim ulang, atau masukkan dari awal.");
      expect(screen.getByRole("button", { name: "Masukkan dari awal" })).toBeTruthy();
    }
    expect(await buku(a)).toEqual(hasil === "saved" ? [95_000] : []);
  }, 30_000);

  it("the same cashier signs straight back in: nothing is shown by itself, the till is blocked, and one Periksa shows the nota and frees it", async () => {
    const { u, a, s } = await siap({ cara: "gantung" });
    await tambah(u);
    await u.click(tombolProses());
    await waitFor(() => expect(s.jawab).not.toBeNull());
    const j = await s.tahan!();
    await keluarSaja(u);
    await act(async () => { s.jawab!(j); });
    await masuk(a, "kasir");
    await cari();
    await terblokir();
    expect(screen.queryByTestId("nomor-nota")).toBeNull();
    expect(catatan()).toHaveLength(1);
    await u.click(tombolPeriksa());
    expect((await screen.findByTestId("nomor-nota")).textContent).toContain("TK2-270202-001");
    expect(catatan()).toEqual([]);
    expect(await buku(a)).toEqual([95_000]);
  }, 30_000);

  it.each(["of the cart on the screen", "of a sale of an earlier page"])("a Periksa %s answered while nobody is signed in keeps the record and shows the next cashier nothing", async (apa) => {
    const { u, a, tiba } = await raguDengan("simpan_nota");
    await tiba();
    if (apa === "of a sale of an earlier page") { await muatUlang(a); await terblokir(); }
    const asli = a.notaByKunci.bind(a);
    let lanjut: () => void = () => undefined;
    const tunggu = new Promise<void>((r) => { lanjut = r; });
    const baca = vi.spyOn(a, "notaByKunci").mockImplementation(async (t, k) => { const n = await asli(t, k); await tunggu; return n; });
    await u.click(tombolPeriksa());
    await waitFor(() => expect(baca).toHaveBeenCalled());
    const jawaban = vi.spyOn(a, "jawabanAksi");
    await keluarSaja(u);
    await act(async () => { lanjut(); });
    await waitFor(() => expect(jawaban).toHaveBeenCalled());
    await act(async () => { await Promise.allSettled(jawaban.mock.results.map((x) => x.value as Promise<unknown>)); });
    expect(catatan()).toHaveLength(1);
    await masuk(a, "senior");
    await cari();
    expect(screen.queryByTestId("nomor-nota")).toBeNull();
    await act(async () => { await a.keluar(); });
    await screen.findByLabelText(/Email/i);
    await masuk(a, "kasir");
    await cari();
    await terblokir();
    await u.click(tombolPeriksa());
    await screen.findByTestId("nomor-nota");
    expect(catatan()).toEqual([]);
  }, 30_000);
});

const KIRIM = "Nota ini masih dalam pengiriman. Tunggu sebentar, lalu tekan Periksa nota ini lagi.";
const KOSONG = "Nota itu belum tersimpan. Kirim ulang, atau masukkan dari awal.";
const tombolAwal = () => screen.queryByRole("button", { name: "Masukkan dari awal" });
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
/** another tab of the same cashier drops the record (Periksa found the nota there, or "Masukkan dari awal") */
const lepasDiTabLain = (kunci: string) => act(() => {
  const nama = `pos:ragu:${UID}:${kunci}`;
  localStorage.removeItem(nama);
  window.dispatchEvent(new StorageEvent("storage", { key: nama }));
});
/**
 * The sale of 95.000 is sent and try number `ke` hangs until `putuskan()` (no answer) or `jawab()`; the tries before it are lost, those after it
 * go as `sesudah`. `resend()`: the moment after `putuskan()` at which the loop sends again, if it does.
 */
async function kirimMenggantung(o: { ke?: number; sesudah?: "biasa" | "hilang" } = {}) {
  const { u, a } = await siap({ cara: "biasa" });
  const asli = AdapterPalsu.prototype.aksiSekali.bind(a);
  const x = { n: 0, args: null as null | Parameters<typeof asli>, putuskan: null as null | (() => void), jawab: null as null | ((j: Awaited<ReturnType<typeof asli>>) => void), tidur: 0 };
  const ke = o.ke ?? 1;
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
    if (!SIMPAN.includes(ak)) return asli(ak, toko, kunci, muatan);
    x.n++;
    x.args ??= [ak, toko, kunci, structuredClone(muatan)];
    if (x.n === ke) return new Promise((res, rej) => { x.jawab = res; x.putuskan = () => rej(new GalatTransport("Failed to fetch")); });
    if (x.n < ke || o.sesudah === "hilang") throw new GalatTransport("Failed to fetch");
    return asli(ak, toko, kunci, muatan);
  });
  const opsi = pengaturanKirim.opsi;
  pengaturanKirim.opsi = { ...opsi, tidur: async () => { x.tidur++; } };
  lepasOpsi = () => { pengaturanKirim.opsi = opsi; };
  await tambah(u);
  await u.click(tombolProses());
  await waitFor(() => expect(x.putuskan).not.toBeNull());
  return { u, a, x, kunci: x.args![2], tiba: () => asli(...x.args!), putuskan: async () => {
    const t = x.tidur;
    await act(async () => { x.putuskan!(); });
    if (ke < 4) await waitFor(() => expect(x.tidur).toBeGreaterThan(t));
    await flush();
  } };
}
let lepasOpsi: () => void = () => undefined;
afterEach(() => { lepasOpsi(); });
const keluarMasukLagi = async (u: U, a: AdapterPalsu) => { await keluarSaja(u); await masuk(a, "kasir"); await cari(); await terblokir(); };

const TUNGGU = "Tunggu sampai nota ini pasti tersimpan atau tidak (tekan Periksa nota ini).";
const tombolTahan = () => screen.getByRole("button", { name: "Tahan" }) as HTMLButtonElement;

describe("Tahan while the cart's own save is in doubt (k7K-2)", () => {
  it("after 'not found' it is off and says why; Proses, Periksa and Kosongkan stay on; the cart is sold once, on the same key", async () => {
    const { u, a, s } = await siap();
    await tambah(u);
    expect([mati(tombolTahan()), tombolTahan().title]).toEqual([false, ""]);
    await ragukan(u); await online(); await tidakAda(u);
    expect([mati(tombolTahan()), tombolTahan().title]).toEqual([true, TUNGGU]);
    expect([tombolProses(), tombolPeriksa(), screen.getByRole("button", { name: "Kosongkan" })].map(mati)).toEqual([false, false, false]);
    await u.click(tombolTahan());
    expect(screen.queryByRole("dialog", { name: "Nama nota ditahan" })).toBeNull();
    s.cara = "biasa";
    await u.click(tombolProses());
    await screen.findByTestId("nomor-nota");
    expect(new Set(s.kirim.map((x) => x.kunci)).size).toBe(1);
    expect(await buku(a)).toEqual([95_000]);
    await u.click(screen.getByRole("link", { name: /^Kasir/ }));
    await tambah(u);
    expect(mati(tombolTahan())).toBe(false);
  }, 30_000);

  it("the doubt ends with a refusal: the cart can be held again", async () => {
    const { u, a, s } = await siap();
    await tambah(u);
    await ragukan(u); await online(); await tidakAda(u);
    a.ubahHarga("CAT-0005", 99_000);
    s.cara = "biasa";
    await u.click(tombolProses());
    await waitFor(() => expect(layar()).toMatch(/HARGA_BERUBAH/));
    expect(catatan()).toEqual([]);
    await waitFor(() => expect(mati(tombolTahan())).toBe(false));
    await u.click(tombolTahan());
    expect(await screen.findByRole("dialog", { name: "Nama nota ditahan" })).toBeTruthy();
  }, 30_000);
});

describe("the resend of a Koreksi in doubt is refused, or the Koreksi is given up (k7K-3)", () => {
  const tolakKirimUlang = async (u: U, a: AdapterPalsu, aksi: AksiSimpan) => {
    const lama = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, t, kunci, m) => (ak === aksi
      ? { ok: false, kode: "PERSETUJUAN_KEDALUWARSA", pesan: "", aksi: ak, kunci, ulangan: false, ref_galat: null, data: null, rincian: {}, peringatan: [] } : lama(ak, t, kunci, m)));
    await waitFor(() => expect(mati(screen.getByRole("button", { name: "Kirim ulang" }))).toBe(false));
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await waitFor(() => expect(layar()).toContain("PERSETUJUAN_KEDALUWARSA"));
  };
  it("a Koreksi: the old nota still stands, and nothing says to enter the sale again", async () => {
    const { u, a } = await raguDengan("koreksi_nota");
    await muatUlang(a);
    await terblokir();
    await tolakKirimUlang(u, a, "koreksi_nota");
    expect(screen.getByText("Koreksi tadi ditolak, jadi belum tersimpan. Nota lama tetap berlaku. Ulangi koreksinya dari Riwayat.")).toBeTruthy();
    expect(layar()).not.toContain("Masukkan lagi penjualannya");
    expect(await buku(a)).toEqual([95_000]);
    expect(catatan()).toEqual([]);
  }, 30_000);

  it("a Koreksi that Periksa does not find: its own words and 'Tidak jadi koreksi', which frees the till", async () => {
    const { u, a } = await raguDengan("koreksi_nota");
    await muatUlang(a);
    await terblokir();
    expect(screen.queryByRole("button", { name: "Tidak jadi koreksi" })).toBeNull();
    await u.click(tombolPeriksa());
    await screen.findByText("Koreksi itu belum tersimpan; nota lama tetap berlaku. Kirim ulang, atau ulangi koreksinya dari Riwayat.");
    expect(tombolAwal()).toBeNull();
    expect(layar()).not.toContain("masukkan dari awal");
    await u.click(screen.getByRole("button", { name: "Tidak jadi koreksi" }));
    await waitFor(() => expect(catatan()).toEqual([]));
    expect(mati(await cari())).toBe(false);
    expect(await buku(a)).toEqual([95_000]);
  }, 30_000);

  it.each(["simpan_nota", "simpan_keranjang", "simpan_nota_kertas"] as const)("%s keeps today's words", async (aksi) => {
    const { u, a } = await raguDengan(aksi);
    await muatUlang(a);
    await terblokir();
    await u.click(tombolPeriksa());
    await screen.findByText(KOSONG);
    expect(tombolAwal()).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Tidak jadi koreksi" })).toBeNull();
    await tolakKirimUlang(u, a, aksi);
    expect(screen.getByText("Nota tadi ditolak, jadi belum tersimpan. Masukkan lagi penjualannya.")).toBeTruthy();
  }, 30_000);
});

describe("Periksa when the record of the cart is gone (k7K-4)", () => {
  const LEPAS = "Catatan nota ini sudah dilepas di tab lain. Lihat Riwayat sebelum menekan Proses lagi.";
  it.each(["before any Periksa", "after a Periksa that found nothing"])("released in another tab and entered again there, %s: told to look in Riwayat, not to press Proses", async (kapan) => {
    const { u, a, s } = await siap();
    await tambah(u);
    await ragukan(u); await online();
    if (kapan === "before any Periksa") lepasDiTabLain(s.kirim[0]!.kunci);
    else {
      // the storage event has not reached this tab yet: the record goes while its books are read
      await tidakAda(u);
      const asli = a.notaByKunci.bind(a);
      vi.spyOn(a, "notaByKunci").mockImplementationOnce(async (t, k) => { const n = await asli(t, k); localStorage.removeItem(`pos:ragu:${UID}:${s.kirim[0]!.kunci}`); return n; });
    }
    s.cara = "biasa";
    const j = await a.aksiSekali("simpan_nota", TOKO2, kunciBaru(), s.kirim[0]!.muatan);
    expect(j.ok, j.kode).toBe(true);
    await u.click(tombolPeriksa());
    await screen.findByText(LEPAS);
    expect(layar()).not.toContain("Tekan Proses lagi (kunci yang sama)");
    expect(await buku(a)).toEqual([95_000]);
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);
  }, 30_000);

  it("the browser never kept a record (storage full): nothing was released elsewhere, so today's words", async () => {
    const asli = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.startsWith("pos:ragu:")) throw new DOMException("full", "QuotaExceededError");
      asli.call(this, k, v);
    });
    const { u } = await siap();
    await tambah(u);
    await ragukan(u); await online();
    expect(catatan()).toEqual([]);
    await tidakAda(u);
    expect(layar()).not.toContain(LEPAS);
  }, 30_000);
});

describe("a send that outlives its page or its record (K7-1)", () => {
  it("the cashier signs out and in during a send: the page that was left sends nothing more, and the sale typed again is the only one in the books", async () => {
    const { u, a, x, putuskan } = await kirimMenggantung();
    await keluarMasukLagi(u, a);
    await putuskan();
    expect(x.n).toBe(1);
    expect(await buku(a)).toEqual([]);
    expect(catatan()).toHaveLength(1);
    await u.click(tombolPeriksa());
    await screen.findByText(KOSONG);   // that send has ended: nothing is under way any more
    await u.click(tombolAwal()!);
    await tambah(u);
    await u.click(tombolProses());
    await screen.findByTestId("nomor-nota");
    expect(await buku(a)).toEqual([95_000]);
    expect(catatan()).toEqual([]);
  }, 30_000);

  it("the record goes in another tab during a send: no resend, no record written back, and Proses sends the cart once", async () => {
    const { u, a, x, kunci, putuskan } = await kirimMenggantung();
    lepasDiTabLain(kunci);
    await putuskan();
    expect(x.n).toBe(1);
    expect(catatan()).toEqual([]);
    expect(await buku(a)).toEqual([]);
    await screen.findByText(/Hasil simpan belum diketahui/);
    await u.click(tombolPeriksa());
    await screen.findByText("Catatan nota ini sudah dilepas di tab lain. Lihat Riwayat sebelum menekan Proses lagi.");   // [rev 3.56] (k7K-4)
    await u.click(tombolProses());
    await screen.findByTestId("nomor-nota");
    expect(await buku(a)).toEqual([95_000]);
  }, 30_000);

  it("the page is there and so is the record: the four tries go out as before; also when the browser keeps no record at all", async () => {
    const { x, putuskan } = await kirimMenggantung({ sesudah: "hilang" });
    await putuskan();
    await screen.findByText(/Hasil simpan belum diketahui/);
    expect(x.n).toBe(4);
    cleanup();
    localStorage.clear();
    vi.restoreAllMocks();
    lepasOpsi();
    const asli = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.startsWith("pos:ragu:")) throw new DOMException("full", "QuotaExceededError");
      asli.call(this, k, v);
    });
    const { u, s } = await siap();
    await tambah(u);
    await ragukan(u);
    expect(s.kirim).toHaveLength(4);
    expect(catatan()).toEqual([]);
  }, 30_000);

  it("the record goes while the last try is under way, and that try is lost too: it stays gone", async () => {
    const { x, kunci, putuskan } = await kirimMenggantung({ ke: 4 });
    lepasDiTabLain(kunci);
    await putuskan();
    await screen.findByText(/Hasil simpan belum diketahui/);
    expect(x.n).toBe(4);
    expect(catatan()).toEqual([]);
  }, 30_000);

  it("signed out and in, Periksa finds the nota; the page that was left then gives up: the sale stays settled", async () => {
    const { u, a, tiba, putuskan } = await kirimMenggantung({ sesudah: "hilang" });
    expect((await tiba()).ok).toBe(true);
    await keluarMasukLagi(u, a);
    await u.click(tombolPeriksa());
    await screen.findByTestId("nomor-nota");
    expect(catatan()).toEqual([]);
    await u.click(screen.getByRole("link", { name: /^Kasir/ }));
    await tambah(u, "HPL-0001");
    await putuskan();
    expect(catatan()).toEqual([]);
    expect(await buku(a)).toEqual([95_000]);
    // (its last try had no answer, which marks the connection as lost: the page that is there now reads the catalogue again and goes on)
    await waitFor(() => expect(mati(tombolProses())).toBe(false));
    expect(layar()).not.toContain("Tidak ada koneksi");
  }, 30_000);

  it.each(["saved", "refused"])("the answer (%s) comes after the same cashier signed in again: nothing is shown over his till, the record stays, Periksa settles it", async (hasil) => {
    const { u, a, x, tiba } = await kirimMenggantung();
    if (hasil === "refused") a.ubahHarga("CAT-0005", 99_000);
    const j = await tiba();
    expect(j.ok).toBe(hasil === "saved");
    await keluarMasukLagi(u, a);
    await act(async () => { x.jawab!(j); });
    await flush();
    expect(screen.queryByTestId("nomor-nota")).toBeNull();
    expect(layar()).not.toMatch(/HARGA_BERUBAH/);
    await terblokir();
    expect(catatan()).toHaveLength(1);
    await u.click(tombolPeriksa());
    if (hasil === "saved") await screen.findByTestId("nomor-nota");
    else await screen.findByText(KOSONG);
    expect(catatan()).toHaveLength(hasil === "saved" ? 0 : 1);
  }, 30_000);

  it("Kasir only hidden behind another page still counts: the loop goes on and its answer is shown and ends the doubt", async () => {
    const { u, a, x, putuskan } = await kirimMenggantung();
    await u.click(screen.getByRole("link", { name: /^Riwayat/ }));
    await putuskan();
    await screen.findByTestId("nomor-nota");
    expect(x.n).toBe(2);
    expect(await buku(a)).toEqual([95_000]);
    expect(catatan()).toEqual([]);
  }, 30_000);
});

describe("Periksa while a send of that sale may still be under way elsewhere (K7-1 d)", () => {
  const nanti = (ms: number) => { vi.setSystemTime(new Date(FEB.getTime() + ms)); };
  /** a sale of another page of this cashier, not in the books */
  const catatanLain = async (a: AdapterPalsu, sampai?: string): Promise<NotaRagu> => {
    const r: NotaRagu = { aksi: "simpan_nota", toko: TOKO2, tokos: [TOKO2], kunci: kunciBaru(), muatan: muatanTunai(await satuanDari(a, TOKO2, "CAT-0005"), "1", 95_000), baris: 1, total: 95_000, waktu: FEB.toISOString(), ...(sampai ? { sampai } : {}) };
    catatRagu(UID, r);
    act(() => { window.dispatchEvent(new Event("focus")); });
    await terblokir();
    return r;
  };

  it("not found: it says to wait and does not offer the sale to be typed again; once the longest send is over it does", async () => {
    const { u, a, x } = await kirimMenggantung();
    expect(catatan()[0]!.sampai).toBe(new Date(FEB.getTime() + BATAS_KIRIM_BAWAAN).toISOString());
    await keluarMasukLagi(u, a);
    nanti(BATAS_KIRIM_BAWAAN - 1);
    await u.click(tombolPeriksa());
    await screen.findByText(KIRIM);
    expect(layar()).not.toContain("belum tersimpan");
    expect(tombolAwal()).toBeNull();
    await terblokir();
    nanti(BATAS_KIRIM_BAWAAN);
    await u.click(tombolPeriksa());
    await screen.findByText(KOSONG);
    expect(tombolAwal()).not.toBeNull();
    expect(screen.queryByText(KIRIM)).toBeNull();
    expect(x.n).toBe(1);
  }, 30_000);

  it("found: shown at once, however new the send is", async () => {
    const { u, a, tiba } = await kirimMenggantung();
    await keluarMasukLagi(u, a);
    await tiba();
    await u.click(tombolPeriksa());
    await screen.findByTestId("nomor-nota");
    expect(catatan()).toEqual([]);
  }, 30_000);

  it("a record of the released version (no time in it) and a time further away than any send takes (the clock was put back) do not hold it", async () => {
    const { u, a } = await siap();
    const r = await catatanLain(a);
    await u.click(tombolPeriksa());
    await screen.findByText(KOSONG);
    act(() => { hapusRagu(UID, r.kunci); });
    await catatanLain(a, new Date(FEB.getTime() + 86_400_000).toISOString());
    await u.click(tombolPeriksa());
    await screen.findByText(KOSONG);
  }, 30_000);

  it("another tab sends it again after 'not found' here: the next Periksa takes 'Masukkan dari awal' away", async () => {
    const { u, a } = await siap();
    const r = await catatanLain(a);
    await u.click(tombolPeriksa());
    await screen.findByText(KOSONG);
    catatRagu(UID, { ...r, sampai: new Date(FEB.getTime() + BATAS_KIRIM_BAWAAN).toISOString() });
    await u.click(tombolPeriksa());
    await screen.findByText(KIRIM);
    expect(tombolAwal()).toBeNull();
  }, 30_000);

  it("another tab sends it again after 'not found' here: 'Masukkan dari awal', pressed without a new Periksa, releases nothing", async () => {
    const { u, a } = await siap();
    const r = await catatanLain(a);
    await u.click(tombolPeriksa());
    await screen.findByText(KOSONG);
    catatRagu(UID, { ...r, sampai: new Date(FEB.getTime() + BATAS_KIRIM_BAWAAN).toISOString() });   // "Kirim ulang" in the other tab
    await u.click(tombolAwal()!);
    await screen.findByText(KIRIM);
    expect(catatan().map((x) => x.kunci)).toEqual([r.kunci]);
    expect(tombolAwal()).toBeNull();
    expect(layar()).not.toContain("belum tersimpan");
    // once that send is over and Periksa has read the books again, the sale can be released
    nanti(BATAS_KIRIM_BAWAAN);
    await u.click(tombolPeriksa());
    await screen.findByText(KOSONG);
    await u.click(tombolAwal()!);
    await waitFor(() => expect(catatan()).toEqual([]));
  }, 30_000);

  it("the send elsewhere ends while the books are read: that read says nothing about it yet", async () => {
    const { u, a } = await siap();
    const r = await catatanLain(a, new Date(FEB.getTime() + BATAS_KIRIM_BAWAAN).toISOString());
    const asli = a.notaByKunci.bind(a);
    const baca = vi.spyOn(a, "notaByKunci").mockImplementation(async (t, k) => { const n = await asli(t, k); kembalikanRagu(UID, r.kunci, { ...r, sampai: undefined }); return n; });
    await u.click(tombolPeriksa());
    await screen.findByText(KIRIM);
    baca.mockRestore();
    await u.click(tombolPeriksa());
    await screen.findByText(KOSONG);
  }, 30_000);

  it("Kirim ulang that ends without an answer clears its own time only: a send that was under way before it still holds Periksa", async () => {
    const { u, a, s } = await siap();
    const r = await catatanLain(a);
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await waitFor(() => expect(s.kirim).toHaveLength(4));
    await waitFor(() => expect(catatan()[0]!.sampai).toBeUndefined());
    const sampai = new Date(FEB.getTime() + 60_000).toISOString();
    catatRagu(UID, { ...r, sampai });
    act(() => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(mati(screen.getByRole("button", { name: "Kirim ulang" }))).toBe(false));
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await waitFor(() => expect(s.kirim).toHaveLength(8));
    await waitFor(() => expect(catatan()[0]!.sampai).toBe(sampai));
  }, 30_000);
});

it("Kirim ulang answered KUNCI_SUDAH_DIPAKAI: an earlier send landed, so only Periksa is left and it shows the nota (K7-2)", async () => {
  const { u, a, s, tiba } = await siap();
  await tambah(u);
  await ragukan(u); await online(); await tidakAda(u);
  const q = screen.getByLabelText("Qty baris 1");
  await u.clear(q); await u.type(q, "2{Enter}");
  await ragukan(u);
  await muatUlang(a);
  await terblokir();
  await u.click(tombolPeriksa());
  await screen.findByText(KOSONG);
  await tiba();             // the first request (1 piece) lands now
  s.cara = "biasa";
  await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
  await waitFor(() => expect(layar()).toContain("KUNCI_SUDAH_DIPAKAI"));
  expect(layar()).not.toContain("Nota itu belum tersimpan");
  expect(tombolAwal()).toBeNull();
  expect(screen.getByText("Penjualan ini sudah tersimpan lebih dulu. Tekan Periksa nota ini.")).toBeTruthy();
  expect(screen.getByText("Hasil simpan belum diketahui. Periksa nota ini.")).toBeTruthy();
  await terblokir();
  await u.click(tombolPeriksa());
  await screen.findByTestId("nomor-nota");
  expect(await buku(a)).toEqual([95_000]);
  expect(catatan()).toEqual([]);
}, 30_000);

describe("a changed cart is refused while the first request is still in doubt (K7-3)", () => {
  /** 95.000 lost and not found; HPL-0001 added; refused, because the first item costs 99.000 by now */
  async function ditolakSesudahDiubah() {
    const x = await siap();
    const { u, a, s } = x;
    await tambah(u);
    await ragukan(u); await online(); await tidakAda(u);
    const pertama = catatan()[0]!;
    a.ubahHarga("CAT-0005", 99_000);
    s.cara = "biasa";
    await tambah(u, "HPL-0001", 2);
    await u.click(tombolProses());
    await waitFor(() => expect(layar()).toMatch(/HARGA_BERUBAH/));
    a.ubahHarga("CAT-0005", 95_000);   // (the first request was sent at the old price: it can land)
    return { ...x, pertama };
  }

  it("the record is the first request again and Periksa stays on offer; it finds the nota that landed meanwhile", async () => {
    const { u, a, tiba, pertama } = await ditolakSesudahDiubah();
    expect(catatan()).toEqual([pertama]);
    await waitFor(() => expect(mati(tombolPeriksa())).toBe(false));
    expect(mati(tombolProses())).toBe(false);
    await tiba();
    await u.click(tombolPeriksa());
    await screen.findByTestId("nomor-nota");
    expect(await buku(a)).toEqual([95_000]);
    expect(catatan()).toEqual([]);
  }, 30_000);

  it("Kosongkan after the refusal: the till is blocked for the first request, and Periksa shows it when it has landed", async () => {
    const { u, a, tiba } = await ditolakSesudahDiubah();
    await u.click(screen.getByRole("button", { name: "Kosongkan" }));
    await tiba();
    await terblokir();
    expect(screen.getByTestId("ragu-ringkas").textContent).toContain("1 baris, total Rp 95.000");
    await u.click(tombolPeriksa());
    await screen.findByTestId("nomor-nota");
    expect(await buku(a)).toEqual([95_000]);
    expect(catatan()).toEqual([]);
  }, 30_000);

  it("the first request is settled in another tab while the changed cart is under way: the refusal does not bring its record back", async () => {
    const { u, a, s } = await siap();
    await tambah(u);
    await ragukan(u); await online(); await tidakAda(u);
    s.cara = "gantung"; s.tahan = null;
    a.ubahHarga("CAT-0005", 99_000);
    await tambah(u, "HPL-0001", 2);
    await u.click(tombolProses());
    await waitFor(() => expect(s.jawab).not.toBeNull());
    lepasDiTabLain(s.kirim[0]!.kunci);
    const j = await s.tahan!();
    expect(j.kode).toBe("HARGA_BERUBAH");
    await act(async () => { s.jawab!(j); });
    await waitFor(() => expect(layar()).toMatch(/HARGA_BERUBAH/));
    expect(catatan()).toEqual([]);
  }, 30_000);

  it("the cart was repriced by a catalogue refresh while in doubt (no Periksa pressed before) and is refused: Periksa is still offered", async () => {
    const { u, a, s } = await siap();
    await tambah(u);
    a.ubahHarga("CAT-0005", 99_000);
    await ragukan(u); await online();
    const pertama = catatan()[0]!;
    await waitFor(() => expect(screen.getByTestId("total").textContent).toContain("99.000"));
    a.ubahHarga("CAT-0005", 101_000);
    s.cara = "biasa";
    await u.click(tombolProses());
    await waitFor(() => expect(layar()).toMatch(/HARGA_BERUBAH/));
    expect(catatan()).toEqual([pertama]);
    await waitFor(() => expect(mati(tombolPeriksa())).toBe(false));
  }, 30_000);
});

it("a paper nota refused for stock in a Blokir store through Kirim ulang: the reason and what is short are said (K7-4)", async () => {
  const { u, a, s } = await siap();
  const toko = (a as unknown as { toko: { id: string; stokMinus: string }[] }).toko.find((t) => t.id === TOKO2)!;
  await tambah(u);
  const q = await screen.findByLabelText("Qty baris 1");
  await u.clear(q); await u.type(q, "13{Enter}");
  await u.click(screen.getByRole("button", { name: "Nota kertas" }));
  await u.type(screen.getByLabelText("Nomor nota kertas"), "PK-501");
  await u.type(screen.getByLabelText("Tanggal nota kertas"), "2027-02-02");
  await u.click(tombolProses());
  await setujui(u);
  await screen.findByText(/Hasil simpan belum diketahui/);
  toko.stokMinus = "blokir";
  s.cara = "biasa";
  await muatUlang(a);
  await u.click(await screen.findByRole("button", { name: "Kirim ulang" }));
  const t = await screen.findByRole("alert");
  expect(t.textContent).toContain("Stok tidak cukup untuk nota kertas ini (CAT-0005 kurang 1) dan toko ini memakai Blokir. Nota kertas seperti ini hanya boleh disetujui Pemilik.");
  expect(t.textContent).toContain("PERSETUJUAN_SENDIRI_DILARANG");
}, 30_000);

it("Kirim ulang refused for one line: its number is not put on a line of the cart that is being typed (K7-4)", async () => {
  const { u, a, s } = await siap();
  await tambah(u);
  await ragukan(u); await online(); await tidakAda(u);
  await u.click(screen.getByRole("button", { name: "Kosongkan" }));
  await terblokir();
  cleanup();
  // the same record in a tab where a cart is being typed
  const isi = Object.entries(localStorage).filter(([k]) => k.startsWith("pos:ragu:"));
  for (const [k] of isi) localStorage.removeItem(k);
  pasang(a);
  await tambah(u, "HPL-0001");
  for (const [k, v] of isi) localStorage.setItem(k, v as string);
  act(() => { window.dispatchEvent(new Event("focus")); });
  await terblokir();
  s.cara = "biasa";
  const lama = a.aksiSekali.bind(a);
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, t, kunci, m) => (ak === "simpan_nota"
    ? { ok: false, kode: "BARANG_NONAKTIF", pesan: "", aksi: ak, kunci, ulangan: false, ref_galat: null, data: null, rincian: { baris: 1 }, peringatan: [] } : lama(ak, t, kunci, m)));
  await waitFor(() => expect(mati(screen.getByRole("button", { name: "Kirim ulang" }))).toBe(false));
  await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
  await waitFor(() => expect(layar()).toContain("BARANG_NONAKTIF"));
  expect(screen.queryByTestId("tolak-baris")).toBeNull();
  expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);
}, 30_000);
