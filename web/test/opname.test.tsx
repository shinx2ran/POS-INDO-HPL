// The owner's Stok opname screens (4.9, 7.6) on the fake backend: who may open them, starting a count, making a link
// that opens on the phone page, the status of each area, approving with an area declared empty, the refusals shown
// as the database words them, and the request keys (one per intent, kept until ok, the same key resent after a lost
// answer, a frozen intent after an unknown outcome). Every name and number is invented.
import { PESAN_KODE } from "@pos/kontrak";
import { act, cleanup, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { rahasiaBaru } from "../src/data/hitung.ts";
import { bacaAreaBaris, berlakuSudahLewat, waktuBerlakuSampai } from "../src/data/opname.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { Hitung } from "../src/hal/Hitung.tsx";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { useNiat } from "../src/komponen/niat.ts";
import { PenyediaApp, useApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2, satuanDari } from "./bantu.ts";
import { kembaliKeLayar } from "./kunci-bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
const HPL = "HPL Putih Doff 0,8mm";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// the screen shows link states against the device clock: that clock is the fake backend's
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(SEKARANG);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const nonaktif = (e: HTMLElement) => e.matches(":disabled");

async function siap(email: string, jalur: string, a?: AdapterPalsu) {
  const ad = a ?? new AdapterPalsu({ sekarang: () => SEKARANG });
  if (!a) await ad.masuk(email, "sandi123");
  render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={ad} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  return ad;
}

/** The area box: wait for the areas it starts with (decision 280: racks, or the last count's), clear them, type `teks`. */
async function isiArea(u: U, teks: string) {
  const kotak = screen.getByLabelText("Daftar area") as HTMLTextAreaElement;
  await waitFor(() => expect(kotak.value).not.toBe(""));
  await u.clear(kotak);
  await u.type(kotak, teks);
}

/** The owner's list screen, a count of two areas started through the form. */
async function mulai(u: U, judul = "Opname akhir tahun contoh", opsi: { jenis?: "stok" | "awal"; lengkap?: boolean } = {}) {
  await screen.findByRole("heading", { name: "Stok opname" });
  await u.click(screen.getByRole("button", { name: "Mulai opname" }));
  if (opsi.jenis) await u.selectOptions(screen.getByLabelText("Jenis opname"), opsi.jenis);
  await u.type(screen.getByLabelText("Judul opname"), judul);
  await isiArea(u, "Gudang\nToko");
  if (opsi.lengkap) await u.click(screen.getByLabelText("Hitungan lengkap"));
  await u.click(screen.getByRole("button", { name: "Mulai" }));
}

async function buatTautan(u: U, nama: string, area: string[], opsi: { ulang?: boolean } = {}) {
  await u.type(await screen.findByLabelText("Nama penghitung"), nama);
  for (const a of area) await u.click(screen.getByLabelText(`Area ${a}`));
  if (opsi.ulang) await u.click(screen.getByLabelText("Hitung ulang"));
  await u.click(screen.getByRole("button", { name: "Buat tautan" }));
}

/** The link as the owner's screen shows it. */
const urlTampil = async (nama: string) => (await screen.findByLabelText(`Tautan ${nama}`) as HTMLInputElement).value;

/** The counter's phone: the link opened on the page /hitung, the given quantities typed, sent. */
async function hitungDiPonsel(a: AdapterPalsu, url: string, isi: Record<string, string>, kirim = true) {
  const u = userEvent.setup();
  const r = render(<MemoryRouter initialEntries={[`/hitung${new URL(url).hash}`]}><Hitung adapter={a} /></MemoryRouter>);
  await screen.findByRole("heading", { name: "Opname akhir tahun contoh" });
  for (const [nama, q] of Object.entries(isi)) await u.type(await screen.findByLabelText(`Jumlah ${nama}`), q);
  if (kirim) {
    await u.click(screen.getByRole("button", { name: /Periksa dan kirim/ }));
    await u.click(await screen.findByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
  }
  r.unmount();
}

/** The count's page again (a fresh mount reads the database). */
async function bukaLagiOwner(a: AdapterPalsu, judul = "Opname akhir tahun contoh") {
  cleanup();
  const id = (await a.daftarOpname(CV, 10, 0)).find((o) => o.judul === judul)!.stokOpnameId;
  await siap("", `/opname/${id}`, a);
  await screen.findByTestId("status-opname");
  return id;
}

const stokHpl = async (a: AdapterPalsu) => Number((await satuanDari(a, CV, "HPL-0001")).stokDasar);
const aksiLog = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);

describe("who may open the stock-count screens", () => {
  it.each(["kasir@contoh.test", "senior@contoh.test", "konsultan@contoh.test"])("%s sees no menu entry and no page, and nothing is read", async (email) => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk(email, "sandi123");
    const baca = vi.spyOn(a, "daftarOpname");
    await siap(email, "/opname", a);
    expect(await screen.findByText("Halaman stok opname hanya untuk pemilik.")).toBeTruthy();
    expect(within(screen.getByRole("navigation")).queryByRole("link", { name: "Stok opname" })).toBeNull();
    expect(baca).not.toHaveBeenCalled();
    expect(a.log).toHaveLength(0);
  });

  it("a kasir who opens a count by its address is refused as well", async () => {
    await siap("kasir@contoh.test", "/opname/0c0f0000-0000-4000-8000-7c0000000001");
    expect(await screen.findByText("Halaman stok opname hanya untuk pemilik.")).toBeTruthy();
  });

  it("the owner sees the menu entry and an empty list", async () => {
    await siap("pemilik@contoh.test", "/opname");
    expect(await screen.findByText("Belum ada stok opname")).toBeTruthy();
    expect(within(screen.getByRole("navigation")).getByRole("link", { name: "Stok opname" })).toBeTruthy();
  });

  it("the read itself is refused for a role that is not the owner (the screen is no authority)", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("senior@contoh.test", "sandi123");
    await expect(a.daftarOpname(CV, 10, 0)).rejects.toMatchObject({ status: 403 });
    await expect(a.aksiSekali("mulai_opname", CV, crypto.randomUUID(), { versi: 1, jenis: "stok", area: ["A"], judul: "X" })).resolves.toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
  });
});

describe("starting a count", () => {
  it("starts a count of two areas under one key and opens its page; a second start is refused as the database words it", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/opname");
    await mulai(u);
    expect(await screen.findByRole("heading", { name: "Opname akhir tahun contoh" })).toBeTruthy();
    expect(screen.getByTestId("status-opname").textContent).toBe("Dibuka");
    const l = aksiLog(a, "mulai_opname");
    expect(l).toHaveLength(1);
    expect(l[0]!.kunci).toMatch(UUID);
    expect(l[0]!.muatan).toEqual({ versi: 1, jenis: "stok", lengkap: false, area: ["Gudang", "Toko"], judul: "Opname akhir tahun contoh", catatan: null });
    expect(screen.getByTestId("status-area-Gudang").textContent).toBe("Belum dihitung");
    expect(screen.getByTestId("status-area-Toko").textContent).toBe("Belum dihitung");

    await u.click(screen.getByRole("link", { name: "Daftar opname" }));
    expect(await screen.findByRole("table", { name: "Daftar stok opname" })).toBeTruthy();
    await mulai(u, "Opname kedua contoh");
    const tolak = await screen.findByRole("alert");
    expect(within(tolak).getByText(PESAN_KODE.OPNAME_MASIH_TERBUKA!)).toBeTruthy();
    expect(within(tolak).getByText("OPNAME_MASIH_TERBUKA")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Buka opname yang masih terbuka: Opname akhir tahun contoh/ })).toBeTruthy();
    // the refusal kept the intent's key: the same request sent again is the same key (6.3: only ok is final)
    await u.click(screen.getByRole("button", { name: "Mulai" }));
    await screen.findByRole("alert");
    const kunci = aksiLog(a, "mulai_opname").slice(1).map((x) => x.kunci);
    expect(kunci).toHaveLength(2);
    expect(kunci[0]).toBe(kunci[1]);
    expect(kunci[0]).not.toBe(l[0]!.kunci);
  });

  it("checks the areas before sending anything", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/opname");
    await screen.findByRole("heading", { name: "Stok opname" });
    await u.click(screen.getByRole("button", { name: "Mulai opname" }));
    await u.type(screen.getByLabelText("Judul opname"), "Uji area");
    await isiArea(u, "Gudang\nGudang");
    await u.click(screen.getByRole("button", { name: "Mulai" }));
    expect(await screen.findByText("Area 2 (Gudang) dobel")).toBeTruthy();
    expect(aksiLog(a, "mulai_opname")).toHaveLength(0);
    expect(bacaAreaBaris("  \n").salah).toBe("Isi minimal satu area");
    expect(bacaAreaBaris("a".repeat(41)).salah).toBe("Area 1 lebih dari 40 huruf");
    expect(bacaAreaBaris(Array.from({ length: 51 }, (_, i) => `A${i}`).join("\n")).salah).toBe("Area maksimal 50");
  });

  it("an opening count is refused while the store has stock, and starts once it has none", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("pemilik@contoh.test", "sandi123");
    await siap("", "/opname", a);
    await mulai(u, "Hitung awal contoh", { jenis: "awal" });
    expect(await screen.findByText(PESAN_KODE.OPNAME_AWAL_ADA_STOK!)).toBeTruthy();
    a.kosongkanStok(CV);
    await u.click(screen.getByRole("button", { name: "Mulai" }));
    expect(await screen.findByRole("heading", { name: "Hitung awal contoh" })).toBeTruthy();
    expect(aksiLog(a, "mulai_opname").map((x) => x.muatan.jenis)).toEqual(["awal", "awal"]);
  });
});

describe("links and the status of each area", () => {
  it("makes a link, opens it on the phone page, and the area status follows: belum, sedang, sudah dihitung", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/opname");
    await mulai(u);
    await screen.findByTestId("status-opname");
    await buatTautan(u, "Pak Contoh", ["Gudang"]);
    const url = await urlTampil("Pak Contoh");
    expect(url).toMatch(/\/hitung#k=[A-Za-z0-9_-]{43}$/);
    expect(screen.getByRole("link", { name: "Kirim lewat WhatsApp" }).getAttribute("href")).toContain(encodeURIComponent(url));
    // the request carried no code or hash of its own: the function makes them
    const l = aksiLog(a, "buat_tautan_hitung");
    expect(l).toHaveLength(1);
    expect(l[0]!.kunci).toMatch(UUID);
    expect(l[0]!.muatan).toMatchObject({ nama_penghitung: "Pak Contoh", area: ["Gudang"], hitung_ulang: false, ikat_ponsel: false, berlaku_sampai: null });
    expect(JSON.stringify(l[0]!.muatan)).not.toContain(url.split("#k=")[1]!);
    expect(screen.getByTestId("status-tautan-Pak Contoh").textContent).toBe("Berlaku");

    // the phone opens the link and has not sent yet
    cleanup();
    await hitungDiPonsel(a, url, {}, false);
    const id = await bukaLagiOwner(a);
    expect(screen.getByTestId("status-area-Gudang").textContent).toBe("Sedang dihitung");
    expect(screen.getByTestId("status-area-Toko").textContent).toBe("Belum dihitung");
    expect(screen.getByTestId("status-tautan-Pak Contoh").textContent).toBe("Berlaku");

    // the counter sends 4 sheets in Gudang
    cleanup();
    await hitungDiPonsel(a, url, { [HPL]: "4" });
    await bukaLagiOwner(a);
    expect(screen.getByTestId("status-area-Gudang").textContent).toBe("Sudah dihitung");
    expect(screen.getByTestId("status-area-Toko").textContent).toBe("Belum dihitung");
    expect(screen.getByTestId("status-tautan-Pak Contoh").textContent).toBe("Sudah dikirim");
    const tabel = await screen.findByRole("table", { name: "Hasil hitungan per barang" });
    const baris = within(tabel).getByText("HPL-0001").closest("tr")!;
    expect(within(baris).getByText("Gudang")).toBeTruthy();
    expect(within(baris).getByText("Pak Contoh")).toBeTruthy();
    expect(baris.textContent).toContain("4");      // counted
    expect(baris.textContent).toContain("40");     // the system quantity at the time
    expect(baris.textContent).toContain("-36");    // the difference
    expect(id).toBeTruthy();
    // a sent link cannot be opened again
    cleanup();
    const u2 = userEvent.setup();
    void u2;
    render(<MemoryRouter initialEntries={[`/hitung${new URL(url).hash}`]}><Hitung adapter={a} /></MemoryRouter>);
    expect(await screen.findByText(PESAN_KODE.TAUTAN_SUDAH_DIPAKAI!)).toBeTruthy();
  });

  it("an area on another live link is refused as the database words it; a recount link may take it", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/opname");
    await mulai(u);
    await buatTautan(u, "Pak Contoh", ["Gudang"]);
    await urlTampil("Pak Contoh");
    await buatTautan(u, "Bu Kedua", ["Gudang", "Toko"]);
    const tolak = await screen.findByRole("alert");
    expect(within(tolak).getByText(PESAN_KODE.TAUTAN_AREA_BENTROK!)).toBeTruthy();
    expect(screen.getByText(/Area Gudang ada di tautan Pak Contoh/)).toBeTruthy();
    await u.click(screen.getByLabelText("Hitung ulang"));
    await u.click(screen.getByRole("button", { name: "Buat tautan" }));
    await urlTampil("Bu Kedua");
    expect(aksiLog(a, "buat_tautan_hitung")).toHaveLength(3);
  });

  it("a recount link is made from the area's own button", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test", "/opname");
    await mulai(u);
    await u.click(await screen.findByRole("button", { name: "Hitung ulang area Toko" }));
    expect((screen.getByLabelText("Hitung ulang") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Area Toko") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Area Gudang") as HTMLInputElement).checked).toBe(false);
  });

  it("withdraws a sent link after a confirmation: its rows stop counting and the area is open again", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/opname");
    await mulai(u);
    await buatTautan(u, "Pak Contoh", ["Gudang"]);
    const url = await urlTampil("Pak Contoh");
    cleanup();
    await hitungDiPonsel(a, url, { [HPL]: "4" });
    await bukaLagiOwner(a);
    expect(screen.getByTestId("status-area-Gudang").textContent).toBe("Sudah dihitung");
    await u.click(screen.getByRole("button", { name: "Tarik tautan Pak Contoh" }));
    const d = await screen.findByRole("dialog", { name: "Tarik tautan?" });
    expect(within(d).getByText(/tidak ikut dihitung/)).toBeTruthy();
    expect(aksiLog(a, "tarik_tautan_hitung")).toHaveLength(0);       // nothing is sent before the confirmation
    await u.click(within(d).getByRole("button", { name: "Tarik tautan" }));
    await waitFor(() => expect(screen.getByTestId("status-tautan-Pak Contoh").textContent).toBe("Ditarik"));
    expect(screen.getByTestId("status-area-Gudang").textContent).toBe("Belum dihitung");
    const baris = within(await screen.findByRole("table", { name: "Hasil hitungan per barang" })).getByText("HPL-0001").closest("tr")!;
    expect(baris.textContent).toContain("ditarik");
    expect(aksiLog(a, "tarik_tautan_hitung")).toHaveLength(1);
  });

  it("builds the instant of the 'Berlaku sampai' box from WIB time, and refuses what is not a time", () => {
    expect(waktuBerlakuSampai("", SEKARANG)).toBeNull();
    expect(waktuBerlakuSampai("15:30", SEKARANG)).toBe("2026-12-07T08:30:00.000Z");
    expect(waktuBerlakuSampai("25:00", SEKARANG)).toBe("salah");
    expect(waktuBerlakuSampai("3pm", SEKARANG)).toBe("salah");
  });
});

/** A count with Gudang counted (4 sheets of HPL-0001) and closed; Toko not counted. */
async function sampaiDitutup(u: U, opsi: { jenis?: "stok" | "awal"; lengkap?: boolean } = {}, a0?: AdapterPalsu) {
  const a = await siap("pemilik@contoh.test", "/opname", a0);
  await mulai(u, "Opname akhir tahun contoh", opsi);
  await screen.findByTestId("status-opname");
  await buatTautan(u, "Pak Contoh", ["Gudang"]);
  const url = await urlTampil("Pak Contoh");
  cleanup();
  await hitungDiPonsel(a, url, { [HPL]: "4" });
  await bukaLagiOwner(a);
  await u.click(screen.getByRole("button", { name: "Tutup penghitungan" }));
  const d = await screen.findByRole("dialog", { name: "Tutup penghitungan?" });
  expect(aksiLog(a, "tutup_hitung_opname")).toHaveLength(0);
  await u.click(within(d).getByRole("button", { name: "Tutup penghitungan" }));
  await screen.findByRole("region", { name: "Persetujuan opname" });
  expect(screen.getByTestId("status-opname").textContent).toBe("Ditutup");
  return a;
}

describe("approving", () => {
  it("is refused while an area is neither counted nor declared empty, and goes through once it is declared (decision 247)", async () => {
    const u = userEvent.setup();
    const a = await sampaiDitutup(u);
    expect(await stokHpl(a)).toBe(40);
    await u.click(screen.getByRole("button", { name: "Setujui opname" }));
    const d = await screen.findByRole("dialog", { name: "Setujui opname?" });
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    const tolak = await screen.findByRole("alert");
    expect(within(tolak).getByText(PESAN_KODE.OPNAME_AREA_BELUM_DIHITUNG!)).toBeTruthy();
    expect(within(tolak).getByText("OPNAME_AREA_BELUM_DIHITUNG")).toBeTruthy();
    expect(screen.getByText("Area yang belum dihitung: Toko.")).toBeTruthy();
    expect(await stokHpl(a)).toBe(40);                                  // a refusal moved nothing
    expect(screen.getByTestId("status-opname").textContent).toBe("Ditutup");

    await u.click(screen.getByLabelText("Area kosong Toko"));
    await u.click(screen.getByRole("button", { name: "Setujui opname" }));
    const d2 = await screen.findByRole("dialog", { name: "Setujui opname?" });
    expect(within(d2).getByText("Area kosong: Toko.")).toBeTruthy();
    await u.click(within(d2).getByRole("button", { name: "Setujui" }));
    const hasil = await screen.findByRole("region", { name: "Hasil persetujuan" });
    expect(within(hasil).getByText(/disetujui: 1 barang dihitung, 1 berbeda/)).toBeTruthy();
    expect(within(hasil).getByText("Area kosong: Toko.")).toBeTruthy();
    expect(screen.getByTestId("status-opname").textContent).toBe("Disetujui");
    expect(await stokHpl(a)).toBe(4);                                   // the stock is what was counted, written by the database
    const kiriman = aksiLog(a, "setujui_opname");
    expect(kiriman).toHaveLength(2);
    expect(kiriman[0]!.muatan.area_kosong).toEqual([]);
    expect(kiriman[1]!.muatan.area_kosong).toEqual(["Toko"]);
    expect(kiriman[0]!.kunci).toBe(kiriman[1]!.kunci);                  // the refusal kept the intent's key; ok ends it
    expect(kiriman[1]!.muatan).toMatchObject({ versi: 1, tidak_dihitung: [], catatan: null });
  });

  it("shows the database's warnings as it words them, with the items", async () => {
    const u = userEvent.setup();
    const a = await sampaiDitutup(u);
    const hpl = await satuanDari(a, CV, "HPL-0001");
    a.opname.peringatanSetujui = [{ kode: "PEMBALIKAN_SETELAH_HITUNG", rincian: { barang: [{ barang_id: hpl.barangId, kode: "HPL-0001" }] } }];
    await u.click(screen.getByLabelText("Area kosong Toko"));
    await u.click(screen.getByRole("button", { name: "Setujui opname" }));
    await u.click(within(await screen.findByRole("dialog", { name: "Setujui opname?" })).getByRole("button", { name: "Setujui" }));
    const peringatan = await screen.findByRole("list", { name: "Peringatan" });
    expect(within(peringatan).getByText(`${PESAN_KODE.PEMBALIKAN_SETELAH_HITUNG}: HPL-0001`, { exact: false })).toBeTruthy();
    expect(within(peringatan).getByText("(PEMBALIKAN_SETELAH_HITUNG)")).toBeTruthy();
  });

  it("flags in the review what the view flags", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("pemilik@contoh.test", "sandi123");
    await sampaiDitutup(u, {}, a);
    cleanup();
    const hpl = await satuanDari(a, CV, "HPL-0001");
    a.opname.tandaTinjau.set(hpl.barangId, { dicatatSetelahHitung: true, terjualDiAntara: "2" });
    await bukaLagiOwner(a);
    const baris = within(await screen.findByRole("table", { name: "Hasil hitungan per barang" })).getByText("HPL-0001").closest("tr")!;
    expect(within(baris).getByText("Ada penjualan di antara waktu hitung (2)")).toBeTruthy();
    expect(within(baris).getByText(/dicatat setelah dihitung/)).toBeTruthy();
  });

  it("a full count lists the items with stock that nobody counted: refused until each is answered nol", async () => {
    const u = userEvent.setup();
    const a = await sampaiDitutup(u, { lengkap: true });
    expect(screen.getByText(/Setujui setelah toko tutup/)).toBeTruthy();
    await u.click(screen.getByLabelText("Area kosong Toko"));
    await u.click(screen.getByRole("button", { name: "Setujui opname" }));
    await u.click(within(await screen.findByRole("dialog", { name: "Setujui opname?" })).getByRole("button", { name: "Setujui" }));
    const tolak = await screen.findByRole("alert");
    expect(within(tolak).getByText(PESAN_KODE.OPNAME_BELUM_LENGKAP!)).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Barang belum dihitung" })).getByText(/PLY-0009/)).toBeTruthy();
    expect(await stokHpl(a)).toBe(40);
    await u.click(screen.getByRole("button", { name: "Anggap semua nol" }));
    await u.click(screen.getByRole("button", { name: "Setujui opname" }));
    const d = await screen.findByRole("dialog", { name: "Setujui opname?" });
    expect(within(d).getByText(/dianggap nol/)).toBeTruthy();
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    await screen.findByRole("region", { name: "Hasil persetujuan" });
    expect(await stokHpl(a)).toBe(4);
    expect(Number((await satuanDari(a, CV, "PLY-0009")).stokDasar)).toBe(0);
    const terakhir = aksiLog(a, "setujui_opname").at(-1)!.muatan.tidak_dihitung as { pilihan: string }[];
    expect(terakhir.length).toBeGreaterThan(1);
    expect(terakhir.every((x) => x.pilihan === "nol")).toBe(true);
  });

  it("after a refusal the review is read again, so an item that gained stock since the last read can be answered nol", async () => {
    const u = userEvent.setup();
    const a0 = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a0.masuk("pemilik@contoh.test", "sandi123");
    const asli = a0.tinjauOpname.bind(a0);
    let basi = true;                                                    // the review the owner sees predates a purchase of PLY-0009
    vi.spyOn(a0, "tinjauOpname").mockImplementation(async (t, o) => {
      const r = await asli(t, o);
      return basi ? r.map((x) => (x.kode === "PLY-0009" ? { ...x, stokSekarang: "0" } : x)) : r;
    });
    const a = await sampaiDitutup(u, { lengkap: true }, a0);
    await u.click(screen.getByLabelText("Area kosong Toko"));
    expect(screen.queryByLabelText("Anggap nol PLY-0009")).toBeNull();
    for (const c of screen.queryAllByRole("checkbox", { name: /^Anggap nol / })) await u.click(c);
    basi = false;
    await u.click(screen.getByRole("button", { name: "Setujui opname" }));
    await u.click(within(await screen.findByRole("dialog", { name: "Setujui opname?" })).getByRole("button", { name: "Setujui" }));
    expect(within(await screen.findByRole("alert")).getByText(PESAN_KODE.OPNAME_BELUM_LENGKAP!)).toBeTruthy();
    await u.click(await screen.findByLabelText("Anggap nol PLY-0009"));
    await u.click(screen.getByRole("button", { name: "Setujui opname" }));
    await u.click(within(await screen.findByRole("dialog", { name: "Setujui opname?" })).getByRole("button", { name: "Setujui" }));
    await screen.findByRole("region", { name: "Hasil persetujuan" });
    expect(Number((await satuanDari(a, CV, "PLY-0009")).stokDasar)).toBe(0);
  });

  it("an area that has rows of a withdrawn link cannot be declared empty: the database's refusal is shown", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("pemilik@contoh.test", "sandi123");
    await siap("", "/opname", a);
    await mulai(u);
    await screen.findByTestId("status-opname");
    await buatTautan(u, "Pak Contoh", ["Gudang"]);
    const url1 = await urlTampil("Pak Contoh");
    await buatTautan(u, "Bu Kedua", ["Toko"]);
    const url2 = await urlTampil("Bu Kedua");
    cleanup();
    await hitungDiPonsel(a, url1, { [HPL]: "4" });
    await hitungDiPonsel(a, url2, { [HPL]: "2" });
    await bukaLagiOwner(a);
    await u.click(screen.getByRole("button", { name: "Tarik tautan Bu Kedua" }));
    await u.click(within(await screen.findByRole("dialog", { name: "Tarik tautan?" })).getByRole("button", { name: "Tarik tautan" }));
    await waitFor(() => expect(screen.getByTestId("status-tautan-Bu Kedua").textContent).toBe("Ditarik"));
    expect(screen.getByTestId("status-area-Toko").textContent).toBe("Belum dihitung");
    await u.click(screen.getByRole("button", { name: "Tutup penghitungan" }));
    await u.click(within(await screen.findByRole("dialog", { name: "Tutup penghitungan?" })).getByRole("button", { name: "Tutup penghitungan" }));
    await screen.findByRole("region", { name: "Persetujuan opname" });
    await u.click(screen.getByLabelText("Area kosong Toko"));
    await u.click(screen.getByRole("button", { name: "Setujui opname" }));
    await u.click(within(await screen.findByRole("dialog", { name: "Setujui opname?" })).getByRole("button", { name: "Setujui" }));
    const tolak = await screen.findByRole("alert");
    expect(within(tolak).getByText(PESAN_KODE.MUATAN_TIDAK_VALID!)).toBeTruthy();
    expect(screen.getByText(/Area Toko pernah ada hitungannya/)).toBeTruthy();
    expect(await stokHpl(a)).toBe(40);
    expect(screen.getByTestId("status-opname").textContent).toBe("Ditutup");
  });

  it("an opening count is approved without moving stock", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("pemilik@contoh.test", "sandi123");
    a.kosongkanStok(CV);
    await sampaiDitutup(u, { jenis: "awal" }, a);
    await u.click(screen.getByLabelText("Area kosong Toko"));
    await u.click(screen.getByRole("button", { name: "Setujui opname" }));
    const d = await screen.findByRole("dialog", { name: "Setujui opname?" });
    expect(within(d).getByText(/Stok awal dimuat terpisah/)).toBeTruthy();
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    const hasil = await screen.findByRole("region", { name: "Hasil persetujuan" });
    expect(within(hasil).getByRole("table", { name: "Hasil opname" }).textContent).toContain("HPL-0001");
    expect(await stokHpl(a)).toBe(0);
  });
});

describe("closing, reopening and cancelling", () => {
  it("closing asks first and kills the links not yet used; reopening needs no confirmation", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/opname");
    await mulai(u);
    await buatTautan(u, "Pak Contoh", ["Gudang"]);
    const url = await urlTampil("Pak Contoh");
    await u.click(screen.getByRole("button", { name: "Tutup penghitungan" }));
    const d = await screen.findByRole("dialog", { name: "Tutup penghitungan?" });
    expect(within(d).getByText(/Tautan yang belum dipakai mati/)).toBeTruthy();
    await u.click(within(d).getByRole("button", { name: "Kembali" }));
    expect(aksiLog(a, "tutup_hitung_opname")).toHaveLength(0);
    await u.click(screen.getByRole("button", { name: "Tutup penghitungan" }));
    await u.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Tutup penghitungan" }));
    await screen.findByRole("region", { name: "Persetujuan opname" });
    // the unused link is dead for good, even once the count is open again
    await u.click(screen.getByRole("button", { name: "Buka lagi penghitungan" }));
    await screen.findByRole("region", { name: "Buat tautan hitung" });
    expect(screen.getByTestId("status-opname").textContent).toBe("Dibuka");
    expect(screen.getByTestId("status-tautan-Pak Contoh").textContent).toBe("Tidak berlaku");
    cleanup();
    render(<MemoryRouter initialEntries={[`/hitung${new URL(url).hash}`]}><Hitung adapter={a} /></MemoryRouter>);
    expect(await screen.findByText(PESAN_KODE.TAUTAN_TIDAK_BERLAKU!)).toBeTruthy();
    const l = aksiLog(a, "tutup_hitung_opname");
    expect(l.map((x) => x.muatan.buka_lagi)).toEqual([false, true]);
    expect(l[0]!.kunci).not.toBe(l[1]!.kunci);
  });

  it("cancelling needs a reason and changes no stock", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/opname");
    await mulai(u);
    await u.click(await screen.findByRole("button", { name: "Batalkan opname" }));
    const d = await screen.findByRole("dialog", { name: "Batalkan opname?" });
    const ya = within(d).getByRole("button", { name: "Batalkan opname" }) as HTMLButtonElement;
    expect(ya.disabled).toBe(true);
    await u.type(within(d).getByLabelText("Alasan pembatalan"), "Salah mulai");
    await u.click(ya);
    await screen.findByText("Opname ini dibatalkan. Tidak ada stok yang berubah.");
    expect(screen.getByTestId("status-opname").textContent).toBe("Dibatalkan");
    expect(aksiLog(a, "batalkan_opname")[0]!.muatan).toEqual({ versi: 1, stok_opname_id: expect.any(String), alasan: "Salah mulai" });
    expect(await stokHpl(a)).toBe(40);
    // a new count may start now
    await u.click(screen.getByRole("link", { name: "Daftar opname" }));
    await mulai(u, "Opname baru contoh");
    expect(await screen.findByRole("heading", { name: "Opname baru contoh" })).toBeTruthy();
  });
});

describe("request keys and lost answers", () => {
  /** The answer of the first send of an action is lost after the database applied it; later sends go through. */
  function hilangkanJawabanPertama(a: AdapterPalsu, aksi: string) {
    const asli = a.aksiSekali.bind(a);
    let n = 0;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      const j = await asli(ak, toko, kunci, muatan);
      if (ak === aksi && ++n === 1) throw new GalatTransport("Failed to fetch");
      return j;
    });
  }

  it("a lost answer to the approval is resent with the same key and replays: stock moves once", async () => {
    const u = userEvent.setup();
    const a = await sampaiDitutup(u);
    hilangkanJawabanPertama(a, "setujui_opname");
    await u.click(screen.getByLabelText("Area kosong Toko"));
    await u.click(screen.getByRole("button", { name: "Setujui opname" }));
    await u.click(within(await screen.findByRole("dialog", { name: "Setujui opname?" })).getByRole("button", { name: "Setujui" }));
    await screen.findByRole("region", { name: "Hasil persetujuan" });
    const kiriman = aksiLog(a, "setujui_opname");
    expect(kiriman).toHaveLength(2);
    expect(kiriman[0]!.kunci).toBe(kiriman[1]!.kunci);
    expect(kiriman[0]!.muatan).toEqual(kiriman[1]!.muatan);
    expect(await stokHpl(a)).toBe(4);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("when every try fails the intent is frozen: the form cannot change, the same request goes again, and Periksa finds what the database stored", async () => {
    const u = userEvent.setup();
    const a = await sampaiDitutup(u);
    // the database applies the approval but no answer ever comes back
    const asli = a.aksiSekali.bind(a);
    let putus = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "setujui_opname") return asli(ak, toko, kunci, muatan);
      const j = await asli(ak, toko, kunci, muatan);
      if (putus) throw new GalatTransport("Failed to fetch");
      return j;
    });
    await u.click(screen.getByLabelText("Area kosong Toko"));
    await u.click(screen.getByRole("button", { name: "Setujui opname" }));
    await u.click(within(await screen.findByRole("dialog", { name: "Setujui opname?" })).getByRole("button", { name: "Setujui" }));
    expect(await screen.findByText(/Persetujuan belum pasti/)).toBeTruthy();
    expect(aksiLog(a, "setujui_opname")).toHaveLength(4);              // the first try and three resends
    expect(new Set(aksiLog(a, "setujui_opname").map((x) => x.kunci)).size).toBe(1);
    expect(nonaktif(screen.getByLabelText("Area kosong Toko"))).toBe(true);
    expect((screen.getByRole("button", { name: "Setujui opname" }) as HTMLButtonElement).disabled).toBe(true);
    // Kirim ulang is the same request: the database replays it (ulangan), the stock is not moved twice
    putus = false;
    const kunci = aksiLog(a, "setujui_opname")[0]!.kunci;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByRole("region", { name: "Hasil persetujuan" });
    expect(aksiLog(a, "setujui_opname").every((x) => x.kunci === kunci)).toBe(true);
    expect(await stokHpl(a)).toBe(4);
  });

  it("Periksa applies the stored answer of a request whose answers were all lost", async () => {
    const u = userEvent.setup();
    const a = await sampaiDitutup(u);
    const asli = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      const j = await asli(ak, toko, kunci, muatan);
      if (ak === "setujui_opname") throw new GalatTransport("Failed to fetch");
      return j;
    });
    await u.click(screen.getByLabelText("Area kosong Toko"));
    await u.click(screen.getByRole("button", { name: "Setujui opname" }));
    await u.click(within(await screen.findByRole("dialog", { name: "Setujui opname?" })).getByRole("button", { name: "Setujui" }));
    await screen.findByText(/Persetujuan belum pasti/);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    await screen.findByRole("region", { name: "Hasil persetujuan" });
    expect(screen.getByTestId("status-opname").textContent).toBe("Disetujui");
    expect(await stokHpl(a)).toBe(4);
  });

  it("Periksa says so when the request never arrived, and the same request may go again", async () => {
    const u = userEvent.setup();
    const a = await sampaiDitutup(u);
    let putus = true;
    const asli = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "setujui_opname" && putus) throw new GalatTransport("Failed to fetch");
      return asli(ak, toko, kunci, muatan);
    });
    await u.click(screen.getByLabelText("Area kosong Toko"));
    await u.click(screen.getByRole("button", { name: "Setujui opname" }));
    await u.click(within(await screen.findByRole("dialog", { name: "Setujui opname?" })).getByRole("button", { name: "Setujui" }));
    await screen.findByText(/Persetujuan belum pasti/);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText(/Belum tercatat di server/)).toBeTruthy();
    putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByRole("region", { name: "Hasil persetujuan" });
    expect(await stokHpl(a)).toBe(4);
  });

  it("a lost answer to the link maker is never a second link: the screen offers Tarik & buat ulang and makes a new one under a new key", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/opname");
    await mulai(u);
    await screen.findByTestId("status-opname");
    // the function made the link; its reply is lost once
    const asli = a.buatTautanHitung.bind(a);
    let n = 0;
    vi.spyOn(a, "buatTautanHitung").mockImplementation(async (m) => {
      const h = await asli(m);
      if (++n === 1) throw new GalatTransport("Failed to fetch");
      return h;
    });
    await buatTautan(u, "Pak Contoh", ["Gudang"]);
    expect(await screen.findByText(/Tautan untuk Pak Contoh sudah dibuat, tetapi kodenya tidak sampai/)).toBeTruthy();
    expect(screen.queryByLabelText("Tautan Pak Contoh")).toBeNull();
    const l = aksiLog(a, "buat_tautan_hitung");
    expect(l).toHaveLength(2);
    expect(l[0]!.kunci).toBe(l[1]!.kunci);
    await u.click(screen.getByRole("button", { name: "Tarik & buat ulang" }));
    const url = await urlTampil("Pak Contoh");
    expect(url).toMatch(/#k=/);
    const semua = aksiLog(a, "buat_tautan_hitung");
    expect(semua).toHaveLength(3);
    expect(semua[2]!.kunci).not.toBe(semua[0]!.kunci);
    expect(aksiLog(a, "tarik_tautan_hitung")).toHaveLength(1);
    expect(a.opname.dibuat).toHaveLength(2);
    await waitFor(() => expect(screen.getAllByText("Ditarik")).toHaveLength(1));
    // only the new link works on a phone
    cleanup();
    await hitungDiPonsel(a, url, { [HPL]: "1" });
    cleanup();
    render(<MemoryRouter initialEntries={[`/hitung${new URL(a.opname.dibuat[0]!.url).hash}`]}><Hitung adapter={a} /></MemoryRouter>);
    expect(await screen.findByText(PESAN_KODE.TAUTAN_TIDAK_BERLAKU!)).toBeTruthy();
  });

  it("an unknown outcome of the link maker freezes its form; Kirim ulang resends the same request", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/opname");
    await mulai(u);
    await screen.findByTestId("status-opname");
    let putus = true;
    const asli = a.buatTautanHitung.bind(a);
    vi.spyOn(a, "buatTautanHitung").mockImplementation(async (m) => {
      if (putus) throw new GalatTransport("Failed to fetch");
      return asli(m);
    });
    await buatTautan(u, "Pak Contoh", ["Gudang"]);
    expect(await screen.findByText(/Pengiriman belum pasti: isian dikunci/)).toBeTruthy();
    expect(nonaktif(screen.getByLabelText("Nama penghitung"))).toBe(true);
    expect(a.opname.dibuat).toHaveLength(0);
    putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await urlTampil("Pak Contoh");
    expect(a.opname.dibuat).toHaveLength(1);
    const l = aksiLog(a, "buat_tautan_hitung");
    expect(new Set(l.map((x) => x.kunci)).size).toBe(1);
  });

  it("closing a count twice in a row (close, reopen, close) uses a new key each time: a key ends at ok", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/opname");
    await mulai(u);
    for (let i = 0; i < 2; i++) {
      await u.click(await screen.findByRole("button", { name: "Tutup penghitungan" }));
      await u.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Tutup penghitungan" }));
      await u.click(await screen.findByRole("button", { name: "Buka lagi penghitungan" }));
      await screen.findByRole("button", { name: "Tutup penghitungan" });
    }
    const kunci = a.log.filter((l) => l.aksi === "tutup_hitung_opname").map((l) => l.kunci);
    expect(kunci).toHaveLength(4);
    expect(new Set(kunci).size).toBe(4);
  });

  it("the other store never sees the count of this one", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/opname");
    await mulai(u);
    await screen.findByTestId("status-opname");
    expect(await a.daftarOpname(TOKO2, 10, 0)).toHaveLength(0);
    expect((await a.daftarOpname(CV, 10, 0))).toHaveLength(1);
  });
});

/** The counter's phone without its page: the rows sent straight to the link function (the owner's screen stays mounted). */
async function kirimLangsung(a: AdapterPalsu, url: string, area: string, isi: Record<string, string>) {
  const baris = [];
  const lewatSemenit = new Date(SEKARANG.getTime() + 60_000).toISOString();
  for (const [kode, qty] of Object.entries(isi)) {
    const s = await satuanDari(a, CV, kode);
    baris.push({ barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty, area, diketik_pada: lewatSemenit });
  }
  const h = await a.kirimTautanHitung({ kode: new URL(url).hash.slice(3), perangkat: rahasiaBaru(), kunci: crypto.randomUUID(), waktu_kirim_ponsel: lewatSemenit, baris });
  expect(h.jawaban.ok).toBe(true);
}

/** A fake whose clock moves 1 ms per reading, so that closing and a link made right after never share an instant. */
async function berdetak() {
  let n = 0;
  const a = new AdapterPalsu({ sekarang: () => new Date(SEKARANG.getTime() + n++) });
  await a.masuk("pemilik@contoh.test", "sandi123");
  return a;
}

describe("after the review: stale choices, Periksa, polling, expiry, late answers", () => {
  const setujuiDariLayar = async (u: U) => {
    await u.click(screen.getByRole("button", { name: "Setujui opname" }));
    await u.click(within(await screen.findByRole("dialog", { name: "Setujui opname?" })).getByRole("button", { name: "Setujui" }));
  };
  const tutupDariLayar = async (u: U) => {
    await u.click(await screen.findByRole("button", { name: "Tutup penghitungan" }));
    await u.click(within(await screen.findByRole("dialog", { name: "Tutup penghitungan?" })).getByRole("button", { name: "Tutup penghitungan" }));
    await screen.findByRole("region", { name: "Persetujuan opname" });
  };

  it("an 'area kosong' tick is dropped once the area has been counted: the approval sends no stale area", async () => {
    const u = userEvent.setup();
    const a = await sampaiDitutup(u, {}, await berdetak());
    await u.click(screen.getByLabelText("Area kosong Toko"));
    await u.click(screen.getByRole("button", { name: "Buka lagi penghitungan" }));
    await buatTautan(u, "Bu Kedua", ["Toko"]);
    const url = await urlTampil("Bu Kedua");
    await kirimLangsung(a, url, "Toko", { "HPL-0001": "2" });
    await tutupDariLayar(u);
    expect(screen.queryByLabelText("Area kosong Toko")).toBeNull();
    await setujuiDariLayar(u);
    await screen.findByRole("region", { name: "Hasil persetujuan" });
    const kiriman = aksiLog(a, "setujui_opname");
    expect(kiriman).toHaveLength(1);
    expect(kiriman[0]!.muatan.area_kosong).toEqual([]);
  });

  it("an area that went back to belum does not come back ticked", async () => {
    const u = userEvent.setup();
    const a = await sampaiDitutup(u, {}, await berdetak());
    await u.click(screen.getByLabelText("Area kosong Toko"));
    await u.click(screen.getByRole("button", { name: "Buka lagi penghitungan" }));
    await buatTautan(u, "Bu Kedua", ["Toko"]);
    await kirimLangsung(a, await urlTampil("Bu Kedua"), "Toko", { "HPL-0001": "2" });
    await tutupDariLayar(u);                                           // the screen reads Toko as counted: the tick is dropped
    expect(screen.queryByLabelText("Area kosong Toko")).toBeNull();
    await u.click(screen.getByRole("button", { name: "Buka lagi penghitungan" }));
    await u.click(await screen.findByRole("button", { name: "Tarik tautan Bu Kedua" }));
    await u.click(within(await screen.findByRole("dialog", { name: "Tarik tautan?" })).getByRole("button", { name: "Tarik tautan" }));
    await waitFor(() => expect(screen.getByTestId("status-tautan-Bu Kedua").textContent).toBe("Ditarik"));
    await tutupDariLayar(u);
    expect((screen.getByLabelText("Area kosong Toko") as HTMLInputElement).checked).toBe(false);
  });

  it("a 'nol' choice is dropped once the item has been counted: the approval names only items still undecided", async () => {
    const u = userEvent.setup();
    const a = await sampaiDitutup(u, { lengkap: true }, await berdetak());
    await u.click(screen.getByRole("button", { name: "Anggap semua nol" }));
    await u.click(screen.getByRole("button", { name: "Buka lagi penghitungan" }));
    await buatTautan(u, "Bu Kedua", ["Toko"]);
    await kirimLangsung(a, await urlTampil("Bu Kedua"), "Toko", { "PLY-0009": "3" });
    await tutupDariLayar(u);
    const ply = (await satuanDari(a, CV, "PLY-0009")).barangId;
    await setujuiDariLayar(u);
    await screen.findByRole("region", { name: "Hasil persetujuan" });
    const kiriman = aksiLog(a, "setujui_opname");
    expect(kiriman).toHaveLength(1);
    const nol = (kiriman[0]!.muatan.tidak_dihitung as { barang_id: string }[]).map((x) => x.barang_id);
    expect(nol).not.toContain(ply);
    expect(nol.length).toBeGreaterThan(0);
  });

  it("a frozen approval that the database then refuses for good may be edited and sent again under the same key", async () => {
    const u = userEvent.setup();
    const a = await sampaiDitutup(u);
    let putus = true;
    const asli = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "setujui_opname" && putus) throw new GalatTransport("Failed to fetch");
      return asli(ak, toko, kunci, muatan);
    });
    await setujuiDariLayar(u);                                         // Toko neither counted nor declared: the frozen payload is wrong
    await screen.findByText(/Persetujuan belum pasti/);
    putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText("OPNAME_AREA_BELUM_DIHITUNG")).toBeTruthy();
    expect(screen.queryByText(/Persetujuan belum pasti/)).toBeNull();
    expect(nonaktif(screen.getByLabelText("Area kosong Toko"))).toBe(false);
    await u.click(screen.getByLabelText("Area kosong Toko"));
    await setujuiDariLayar(u);
    await screen.findByRole("region", { name: "Hasil persetujuan" });
    const kiriman = aksiLog(a, "setujui_opname");
    expect(new Set(kiriman.map((x) => x.kunci)).size).toBe(1);
    expect(kiriman.at(-1)!.muatan.area_kosong).toEqual(["Toko"]);
  });

  it("Periksa does not show an older refusal as the answer to a request that never arrived", async () => {
    const u = userEvent.setup();
    const a = await sampaiDitutup(u);
    let putus = false;
    const asli = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "setujui_opname" && putus) throw new GalatTransport("Failed to fetch");
      return asli(ak, toko, kunci, muatan);
    });
    await setujuiDariLayar(u);                                         // refused: Toko is not counted (its answer is stored under the key)
    expect(await screen.findByText("OPNAME_AREA_BELUM_DIHITUNG")).toBeTruthy();
    putus = true;                                                      // the second try, with Toko declared, never arrives
    await u.click(screen.getByLabelText("Area kosong Toko"));
    await setujuiDariLayar(u);
    await screen.findByText(/Persetujuan belum pasti/);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText(/Belum tercatat di server/)).toBeTruthy();
    expect(screen.queryByText("OPNAME_AREA_BELUM_DIHITUNG")).toBeNull();
    expect(screen.getByText(/Persetujuan belum pasti/)).toBeTruthy();   // still frozen: only Kirim ulang goes on
    putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByRole("region", { name: "Hasil persetujuan" });
    expect(await stokHpl(a)).toBe(4);
  });

  it("the 10 s poll runs only while the count is open or closed: not on an approved or cancelled count", async () => {
    const u = userEvent.setup();
    const pasang = vi.spyOn(globalThis, "setInterval");
    const lepas = vi.spyOn(globalThis, "clearInterval");
    const sepuluhDetik = () => pasang.mock.calls.map((c, i) => ({ c, id: pasang.mock.results[i]!.value })).filter((x) => x.c[1] === 10_000).map((x) => x.id);
    const a = await sampaiDitutup(u);
    const jalan = sepuluhDetik();
    expect(jalan.length).toBeGreaterThan(0);                           // an open count is polled
    await u.click(screen.getByLabelText("Area kosong Toko"));
    await setujuiDariLayar(u);
    await screen.findByRole("region", { name: "Hasil persetujuan" });
    const dilepas = lepas.mock.calls.map((c) => c[0]);
    const sesudah = sepuluhDetik();
    expect(sesudah.every((id) => dilepas.includes(id))).toBe(true);   // every poll was stopped by approval
    // an approved count opened fresh starts none
    const sebelum = sepuluhDetik().length;
    await bukaLagiOwner(a);
    expect(screen.getByTestId("status-opname").textContent).toBe("Disetujui");
    expect(sepuluhDetik().length).toBe(sebelum);
  });

  it("opens a count older than the newest 200", async () => {
    let t = 0;
    const a = new AdapterPalsu({ sekarang: () => new Date(SEKARANG.getTime() + (t++) * 1000) });
    await a.masuk("pemilik@contoh.test", "sandi123");
    let pertama = "";
    for (let i = 0; i < 205; i++) {
      const j = await a.aksiSekali("mulai_opname", CV, crypto.randomUUID(), { versi: 1, jenis: "stok", area: ["A"], judul: `Opname contoh ${i}` });
      expect(j.ok).toBe(true);
      const id = (j.data as { stok_opname: { id: string } }).stok_opname.id;
      if (i === 0) pertama = id;
      expect((await a.aksiSekali("batalkan_opname", CV, crypto.randomUUID(), { versi: 1, stok_opname_id: id, alasan: "contoh" })).ok).toBe(true);
    }
    await siap("", `/opname/${pertama}`, a);
    expect(await screen.findByRole("heading", { name: "Opname contoh 0" })).toBeTruthy();
    expect(screen.getByTestId("status-opname").textContent).toBe("Dibatalkan");
  }, 30_000);

  it("a frozen link request that is sent again and then remade keeps its 'Berlaku sampai jam'", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/opname");
    await mulai(u);
    await screen.findByTestId("status-opname");
    let putus = true;
    const asli = a.buatTautanHitung.bind(a);
    vi.spyOn(a, "buatTautanHitung").mockImplementation(async (m) => {
      const h = await asli(m);                                          // the function made the link; no answer ever gets back
      if (putus) throw new GalatTransport("Failed to fetch");
      return h;
    });
    await u.type(await screen.findByLabelText("Berlaku sampai jam"), "15:30");
    await buatTautan(u, "Pak Contoh", ["Gudang"]);
    await screen.findByText(/Pengiriman belum pasti: isian dikunci/);
    putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await u.click(await screen.findByRole("button", { name: "Tarik & buat ulang" }));
    await urlTampil("Pak Contoh");
    const l = aksiLog(a, "buat_tautan_hitung");
    const jam = waktuBerlakuSampai("15:30", SEKARANG);
    expect(jam).toMatch(/^2026-12-07T08:30:00/);
    expect(l[0]!.muatan.berlaku_sampai).toBe(jam);
    expect(l.at(-1)!.muatan.berlaku_sampai).toBe(jam);
    expect(l.at(-1)!.kunci).not.toBe(l[0]!.kunci);
  });

  it("a remade link whose kept 'Berlaku sampai jam' has passed runs to the end of the day instead of being refused", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/opname");
    await mulai(u);
    await screen.findByTestId("status-opname");
    let putus = true;
    const asli = a.buatTautanHitung.bind(a);
    vi.spyOn(a, "buatTautanHitung").mockImplementation(async (m) => {
      const h = await asli(m);
      if (putus) throw new GalatTransport("Failed to fetch");
      return h;
    });
    await u.type(await screen.findByLabelText("Berlaku sampai jam"), "10:30");   // SEKARANG is 10:00 WIB
    await buatTautan(u, "Pak Contoh", ["Gudang"]);
    await screen.findByText(/Pengiriman belum pasti: isian dikunci/);
    putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    vi.setSystemTime(new Date(SEKARANG.getTime() + 20 * 60_000));    // 10:20 WIB: 10:30 is now too close
    // [rev 3.56] 20 minutes without a key: the first press shows the screen lock and goes nowhere (KunciLayar, k6K-1; since k7S-2 its
    // click reaches no button either, as in a browser); the password opens it and the page underneath is as it was
    await kembaliKeLayar(u);
    await u.click(await screen.findByRole("button", { name: "Tarik & buat ulang" }));
    await urlTampil("Pak Contoh");
    expect(screen.getByText(/tautan baru berlaku sampai akhir hari ini/)).toBeTruthy();
    const l = aksiLog(a, "buat_tautan_hitung");
    expect(l[0]!.muatan.berlaku_sampai).toBe(waktuBerlakuSampai("10:30", SEKARANG));
    expect(l.at(-1)!.muatan.berlaku_sampai).toBeNull();
    expect(berlakuSudahLewat(waktuBerlakuSampai("10:30", SEKARANG) as string, SEKARANG)).toBe(false);
    expect(berlakuSudahLewat(waktuBerlakuSampai("10:16", SEKARANG) as string, SEKARANG)).toBe(true);
  });

  it("a link request answered 'Masuk ulang' after a lost try stays frozen: the form cannot change what goes under its key", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/opname");
    await mulai(u);
    await screen.findByTestId("status-opname");
    let mode: "hilang" | "masuk" | "biasa" = "hilang";
    const asli = a.buatTautanHitung.bind(a);
    vi.spyOn(a, "buatTautanHitung").mockImplementation(async (m) => {
      if (mode === "masuk") throw new GalatTransport("unauthenticated", "unauthenticated", 401);
      const h = await asli(m);                                          // the first try made the link; its answer is lost
      if (mode === "hilang") { mode = "masuk"; throw new GalatTransport("Failed to fetch"); }
      return h;
    });
    await buatTautan(u, "Pak Contoh", ["Gudang"]);
    await screen.findByText("Masuk ulang");
    expect(screen.getByText(/Pengiriman belum pasti: isian dikunci/)).toBeTruthy();
    mode = "biasa";
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await u.click(await screen.findByRole("button", { name: "Tarik & buat ulang" }));
    await urlTampil("Pak Contoh");
    const l = aksiLog(a, "buat_tautan_hitung");
    expect(new Set(l.slice(0, 2).map((x) => x.kunci)).size).toBe(1);
  });

  it("a start whose answer comes after the owner has left the page does not pull the owner back", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/opname");
    let lepas!: () => void;
    const tahan = new Promise<void>((r) => { lepas = r; });
    const asli = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      const j = await asli(ak, toko, kunci, muatan);
      if (ak === "mulai_opname") await tahan;
      return j;
    });
    await mulai(u);
    await u.click(within(screen.getByRole("navigation")).getByRole("link", { name: "Galat" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Stok opname" })).toBeNull());   // the owner has left the list
    lepas();
    await waitFor(() => expect(aksiLog(a, "mulai_opname")).toHaveLength(1));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(screen.queryByTestId("status-opname")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Opname akhir tahun contoh" })).toBeNull();
  });

  it("the fake refuses 'nol' only for a counted item or one of another store, not for stock 0 (as the database)", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("pemilik@contoh.test", "sandi123");
    a.kosongkanStok(CV);
    const mulaiOpname = await a.aksiSekali("mulai_opname", CV, crypto.randomUUID(), { versi: 1, jenis: "stok", lengkap: true, area: ["Gudang"], judul: "Opname nol contoh" });
    const id = (mulaiOpname.data as { stok_opname: { id: string } }).stok_opname.id;
    const t = await a.buatTautanHitung({ toko: CV, kunci: crypto.randomUUID(), stok_opname_id: id, nama_penghitung: "Pak Contoh", area: ["Gudang"], hitung_ulang: false, ikat_ponsel: false, berlaku_sampai: null });
    await kirimLangsung(a, t.tautan!, "Gudang", { "HPL-0001": "3" });
    expect((await a.aksiSekali("tutup_hitung_opname", CV, crypto.randomUUID(), { versi: 1, stok_opname_id: id, buka_lagi: false })).ok).toBe(true);
    const hpl = (await satuanDari(a, CV, "HPL-0001")).barangId;
    const ply = (await satuanDari(a, CV, "PLY-0009")).barangId;
    const lain = await a.aksiSekali("setujui_opname", CV, crypto.randomUUID(), { versi: 1, stok_opname_id: id, tidak_dihitung: [{ barang_id: "0c0f0000-0000-4000-8000-0000000000ff", pilihan: "nol" }] });
    expect(lain).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "tidak_dihitung[1].barang_id" } });
    const dihitung = await a.aksiSekali("setujui_opname", CV, crypto.randomUUID(), { versi: 1, stok_opname_id: id, tidak_dihitung: [{ barang_id: hpl, pilihan: "nol" }] });
    expect(dihitung).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "tidak_dihitung[1].barang_id" } });
    const ok = await a.aksiSekali("setujui_opname", CV, crypto.randomUUID(), { versi: 1, stok_opname_id: id, tidak_dihitung: [{ barang_id: ply, pilihan: "nol" }] });
    expect(ok.ok).toBe(true);
    const hasil = (ok.data as { hasil: { kode: string; qty_hitung: string; sumber: string }[] }).hasil;
    expect(hasil.find((h) => h.kode === "PLY-0009")).toMatchObject({ qty_hitung: "0", sumber: "tidak_dihitung_nol" });
  });
});

describe("the request key of an intent (komponen/niat.ts)", () => {
  const tunda = <T,>() => { let r!: (x: T) => void; const p = new Promise<T>((res) => { r = res; }); return { p, r }; };
  /** A hook of a screen that is opened (again) on a backend that is signed in already: it renders once the user is known, so it restores what the screen kept. */
  async function pasangSimpan(a: AdapterPalsu, opsi: { simpan?: string } = { simpan: "uji" }) {
    const Gerbang = ({ children }: { children: ReactNode }) => (useApp().saya ? <>{children}</> : null);
    const r = renderHook(() => useNiat(CV, opsi), {
      wrapper: ({ children }) => <MemoryRouter><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><Gerbang>{children}</Gerbang></PenyediaApp></MemoryRouter>,
    });
    await waitFor(() => expect(r.result.current).not.toBeNull());
    return r;
  }
  const disimpan = () => Object.keys(sessionStorage).filter((k) => k.startsWith("niat:")).map((k) => JSON.parse(sessionStorage.getItem(k)!) as { kunci: string; selesai?: boolean });
  /** The first resend wait of the next send is held until `G` is released (the screen may be left meanwhile). */
  function tahanKirimPertama(a: AdapterPalsu) {
    const G = tunda<void>();
    let tidurN = 0;
    pengaturanKirim.opsi = { jeda: [0, 0, 0], acak: () => 0, tidur: async () => { if (tidurN++ === 0) await G.p; } };
    const asli = a.aksiSekali.bind(a);
    const st = { n: 0 };
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "mulai_opname") return asli(ak, toko, kunci, muatan);
      if (++st.n === 1) throw new GalatTransport("Failed to fetch");      // the first try is lost; the loop then waits for G
      return asli(ak, toko, kunci, muatan);
    });
    return { G, st };
  }
  afterEach(() => { pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 }; });

  async function pasang(opsi: { simpan?: string } = {}) {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("pemilik@contoh.test", "sandi123");
    const r = renderHook(() => useNiat(CV, opsi), {
      wrapper: ({ children }) => <MemoryRouter><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji">{children}</PenyediaApp></MemoryRouter>,
    });
    // the signed-in user (the storage key) is read asynchronously
    if (opsi.simpan) await act(async () => { await new Promise((x) => setTimeout(x, 30)); });
    return { a, r };
  }
  const m = (judul: string) => ({ versi: 1, jenis: "stok", lengkap: false, area: ["Gudang"], judul, catatan: null });

  it("an intent is sent and checked in the store it was made in, also when the hook is rendered for another store", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("pemilik@contoh.test", "sandi123");
    const r = renderHook(({ toko }: { toko: string }) => useNiat(toko), {
      initialProps: { toko: CV },
      wrapper: ({ children }) => <MemoryRouter><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji">{children}</PenyediaApp></MemoryRouter>,
    });
    let putus = true;
    const asli = a.aksiSekali.bind(a);
    const spy = vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (putus) throw new GalatTransport("Failed to fetch");
      return asli(ak, toko, kunci, muatan);
    });
    expect((await act(() => r.result.current.tulis("mulai", "mulai_opname", m("Pertama")))).jenis).toBe("periksa");
    expect(r.result.current.tokoNiat("mulai")).toBe(CV);
    r.rerender({ toko: TOKO2 });
    expect(r.result.current.tidakPasti("mulai")).toBe(true);
    expect(r.result.current.tokoNiat("mulai")).toBe(CV);
    // a check looks in the store of the intent
    const periksaToko = vi.spyOn(a, "jawabanAksi");
    await act(() => r.result.current.periksa("mulai"));
    expect(periksaToko.mock.calls.every((c) => c[0] === CV)).toBe(true);
    expect(periksaToko).toHaveBeenCalled();
    // so does the resend
    spy.mockClear();
    putus = false;
    const h = await act(() => r.result.current.ulang("mulai", "mulai_opname"));
    expect(h.jenis).toBe("ok");
    expect(spy.mock.calls.map((c) => c[1])).toEqual([CV]);
    // a kept (not frozen) key does not follow the hook into the other store: a new intent has a new key and the new store
    r.result.current.selesai("mulai");
    r.rerender({ toko: CV });
    const k1 = r.result.current.ambil("x", m("A")).kunci;
    r.rerender({ toko: TOKO2 });
    expect(r.result.current.ambil("x", m("A")).kunci).not.toBe(k1);
    expect(r.result.current.tokoNiat("x")).toBe(TOKO2);
  });

  it("ambil does not replace an intent while its send is on its way", async () => {
    const { a, r } = await pasang();
    const G = tunda<void>();
    const asli = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => { await G.p; return asli(ak, toko, kunci, muatan); });
    let p!: Promise<unknown>;
    act(() => { p = r.result.current.tulis("mulai", "mulai_opname", m("Pertama")); });
    const k = r.result.current.tertahan("mulai")!;
    const dua = r.result.current.ambil("mulai", m("Diubah"));
    expect(dua).toEqual(k);
    expect((await act(() => r.result.current.tulis("mulai", "mulai_opname", m("Diubah")))).jenis).toBe("sibuk");
    expect(r.result.current.tertahan("mulai")).toEqual(k);
    G.r();
    expect((await act(() => p) as { jenis: string }).jenis).toBe("ok");
  });

  it("a frozen intent sends what it sent before, whatever the caller passes now", async () => {
    const { a, r } = await pasang();
    let putus = true;
    const asli = a.aksiSekali.bind(a);
    const spy = vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (putus) throw new GalatTransport("Failed to fetch");
      return asli(ak, toko, kunci, muatan);
    });
    expect((await act(() => r.result.current.tulis("mulai", "mulai_opname", m("Pertama")))).jenis).toBe("periksa");
    expect(r.result.current.tidakPasti("mulai")).toBe(true);
    putus = false;
    const h = await act(() => r.result.current.tulis("mulai", "mulai_opname", m("Diubah")));
    expect(h.jenis).toBe("ok");
    const kirim = spy.mock.calls.filter((c) => c[0] === "mulai_opname");
    expect(kirim).toHaveLength(5);                                        // the first try, three resends, then the caller's second call
    expect(new Set(kirim.map((c) => c[2])).size).toBe(1);
    expect(kirim.every((c) => c[3].judul === "Pertama")).toBe(true);
  });

  it("a refused intent keeps its key but may change its payload; ok ends the key", async () => {
    const { a, r } = await pasang();
    const sebelum = await act(() => r.result.current.tulis("mulai", "mulai_opname", { ...m("A"), area: [] }));
    expect(sebelum.jenis).toBe("tolak");                                  // MUATAN_TIDAK_VALID, answered locally: never left the device
    const tolak = await act(() => r.result.current.tulis("mulai", "mulai_opname", { ...m("B"), jenis: "awal" }));
    expect(tolak.jenis).toBe("tolak");                                    // OPNAME_AWAL_ADA_STOK from the database
    const ok = await act(() => r.result.current.tulis("mulai", "mulai_opname", m("C")));
    expect(ok.jenis).toBe("ok");
    const kunci = r.result.current.tertahan("mulai")!.kunci;
    expect(a.log.filter((l) => l.aksi === "mulai_opname").map((x) => x.kunci)).toEqual([kunci, kunci]);
    r.result.current.selesai("mulai");
    expect(r.result.current.tertahan("mulai")).toBeNull();
  });

  it("a sign-in-again answer freezes the intent and keeps its copy: an earlier try may have arrived", async () => {
    sessionStorage.clear();
    const { a, r } = await pasang({ simpan: "uji" });
    const asli = a.aksiSekali.bind(a);
    let n = 0;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "mulai_opname") return asli(ak, toko, kunci, muatan);
      if (++n === 1) { await asli(ak, toko, kunci, muatan); throw new GalatTransport("Failed to fetch"); }   // arrived, the answer was lost
      throw new GalatTransport("expired", "unauthenticated", 401);
    });
    const h = await act(() => r.result.current.tulis("mulai", "mulai_opname", m("Pertama")));
    expect(h.jenis).toBe("masuk_ulang");
    expect(r.result.current.tidakPasti("mulai")).toBe(true);
    expect(Object.keys(sessionStorage).filter((k) => k.startsWith("niat:"))).toHaveLength(1);
    // frozen: the same request goes again whatever the caller passes, and then the answer is the original one
    n = 99;
    vi.spyOn(a, "aksiSekali").mockImplementation(asli);
    const j = await act(() => r.result.current.tulis("mulai", "mulai_opname", m("Diubah")));
    expect(j.jenis).toBe("ok");
    expect(a.log.filter((l) => l.aksi === "mulai_opname").every((l) => l.muatan.judul === "Pertama")).toBe(true);
  });

  it("KUNCI_SUDAH_DIPAKAI is an unknown outcome, not a refusal: frozen, the copy kept, answered as periksa", async () => {
    sessionStorage.clear();
    const { r } = await pasang({ simpan: "uji" });
    expect((await act(() => r.result.current.tulis("mulai", "mulai_opname", m("A")))).jenis).toBe("ok");
    // the screen has not ended the intent: its key is used, and another payload under it is KUNCI_SUDAH_DIPAKAI
    const h = await act(() => r.result.current.tulis("mulai", "mulai_opname", m("B")));
    expect(h.jenis).toBe("periksa");
    expect(r.result.current.tidakPasti("mulai")).toBe(true);
    expect(Object.keys(sessionStorage).filter((k) => k.startsWith("niat:"))).toHaveLength(1);
    // Periksa finds the ok of the first request
    const j = await act(() => r.result.current.periksa("mulai"));
    expect(j !== "sibuk" && j?.ok).toBe(true);
  });

  it("the start screen shows Masuk ulang together with the frozen banner, and Periksa settles it", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/opname");
    const asli = a.aksiSekali.bind(a);
    let n = 0;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "mulai_opname") return asli(ak, toko, kunci, muatan);
      if (++n === 1) { await asli(ak, toko, kunci, muatan); throw new GalatTransport("Failed to fetch"); }
      throw new GalatTransport("expired", "unauthenticated", 401);
    });
    await mulai(u);
    expect(await screen.findByText("Masuk ulang")).toBeTruthy();
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Kirim ulang" })).toBeTruthy();
    expect(nonaktif(screen.getByLabelText("Judul opname"))).toBe(true);
    expect(screen.queryByRole("button", { name: "Mulai" })).toBeNull();
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    await screen.findByRole("heading", { name: "Opname akhir tahun contoh" });
  });

  it("a screen opened again that restores an intent whose send is still waiting shows busy and sends nothing, until that send ends", async () => {
    sessionStorage.clear();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("pemilik@contoh.test", "sandi123");
    const { G, st } = tahanKirimPertama(a);
    const A = await pasangSimpan(a);
    const kirimA = A.result.current!.tulis("mulai", "mulai_opname", m("Pertama"));
    await waitFor(() => expect(st.n).toBe(1));
    expect(disimpan()).toHaveLength(1);
    A.unmount();                                                          // the cashier leaves; the old loop keeps waiting
    const B = await pasangSimpan(a);
    expect(B.result.current.tidakPasti("mulai")).toBe(true);              // restored, frozen, the same key
    expect(B.result.current.tertahan("mulai")!.kunci).toBe(disimpan()[0]!.kunci);
    expect(B.result.current.sibuk).toBe(true);
    const ja = vi.spyOn(a, "jawabanAksi");
    expect(await act(() => B.result.current.periksa("mulai"))).toBe("sibuk");
    expect((await act(() => B.result.current.ulang("mulai", "mulai_opname"))).jenis).toBe("sibuk");
    expect(ja).not.toHaveBeenCalled();
    expect(st.n).toBe(1);
    await act(async () => { G.r(); await kirimA; });                       // the old loop ends: its resend arrived
    await waitFor(() => expect(B.result.current.sibuk).toBe(false));
    expect(st.n).toBe(2);
    // decision 281: its ok landed while its screen was closed: the kept copy is now a finished result of the same key
    expect(disimpan().map((x) => [x.kunci, x.selesai])).toEqual([[B.result.current.tertahan("mulai")!.kunci, true]]);
    const h = await act(() => B.result.current.ulang("mulai", "mulai_opname"));
    expect(h.jenis).toBe("ok");                                           // the same key: the stored answer
    act(() => B.result.current.selesai("mulai"));                         // the mounted screen applies it: nothing is left
    expect(disimpan()).toEqual([]);
    const kunci = new Set(a.log.filter((l) => l.aksi === "mulai_opname").map((l) => l.kunci));
    expect(kunci.size).toBe(1);
  });

  it("the old send's ok removes only its own kept copy, never that of a newer intent under the same storage key", async () => {
    sessionStorage.clear();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("pemilik@contoh.test", "sandi123");
    const { G, st } = tahanKirimPertama(a);
    const A = await pasangSimpan(a);
    const kirimA = A.result.current!.tulis("mulai", "mulai_opname", m("Pertama"));
    await waitFor(() => expect(st.n).toBe(1));
    const kunciLama = disimpan()[0]!.kunci;
    A.unmount();
    const B = await pasangSimpan(a);
    // the new screen lets the restored intent go and starts a newer one under the same name
    act(() => B.result.current.selesai("mulai"));
    const baru = B.result.current.ambil("mulai", m("Kedua"));
    expect(baru.kunci).not.toBe(kunciLama);
    expect(disimpan().map((x) => x.kunci)).toEqual([baru.kunci]);
    await act(async () => { G.r(); await kirimA; });                       // the old loop ends with ok
    expect(st.n).toBe(2);
    expect(disimpan().map((x) => x.kunci)).toEqual([baru.kunci]);         // the newer copy is still there
  });

  it("decision 281: an ok that lands after its screen is gone is kept as a finished result: not an intent to resend, read once with hasilTertunda, dropped by buangHasilTertunda", async () => {
    sessionStorage.clear();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("pemilik@contoh.test", "sandi123");
    const { G, st } = tahanKirimPertama(a);
    const A = await pasangSimpan(a);
    const kirimA = A.result.current!.tulis("mulai", "mulai_opname", m("Pertama"), { judul: "Pertama" });
    await waitFor(() => expect(st.n).toBe(1));
    const kunci = disimpan()[0]!.kunci;
    A.unmount();
    await act(async () => { G.r(); expect((await kirimA).jenis).toBe("tertunda"); });   // the left instance is told "tertunda", not "ok"
    expect(disimpan().map((x) => [x.kunci, x.selesai])).toEqual([[kunci, true]]);
    const B = await pasangSimpan(a);
    expect(B.result.current.tertahan("mulai")).toBeNull();                 // not restored as an intent
    expect(B.result.current.tidakPasti("mulai")).toBe(false);
    const x = B.result.current.hasilTertunda("mulai");
    expect(x).not.toBeNull();
    expect((x!.jawaban as { ok: boolean; kunci: string }).ok).toBe(true);
    expect((x!.jawaban as { kunci: string }).kunci).toBe(kunci);
    expect(x!.tampil).toEqual({ judul: "Pertama" });
    expect(B.result.current.hasilTertunda("mulai")).not.toBeNull();       // reading does not drop it
    act(() => B.result.current.buangHasilTertunda("mulai"));
    expect(B.result.current.hasilTertunda("mulai")).toBeNull();
    expect(disimpan()).toEqual([]);
  });

  it("decision 281: with the screen mounted an ok still deletes the kept copy; without `simpan` nothing is kept even after unmount", async () => {
    sessionStorage.clear();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("pemilik@contoh.test", "sandi123");
    const A = await pasangSimpan(a);
    expect((await act(() => A.result.current.tulis("mulai", "mulai_opname", m("Pertama")))).jenis).toBe("ok");
    expect(disimpan()).toEqual([]);
    expect(A.result.current.hasilTertunda("mulai")).toBeNull();
    // no `simpan`: an unmounted instance's ok leaves nothing in storage
    const b = new AdapterPalsu({ sekarang: () => SEKARANG });
    await b.masuk("pemilik@contoh.test", "sandi123");
    const { G } = tahanKirimPertama(b);
    const C = await pasangSimpan(b, {});
    const kirimC = C.result.current!.tulis("mulai", "mulai_opname", m("Kedua"));
    C.unmount();
    await act(async () => { G.r(); await kirimC; });
    expect(disimpan()).toEqual([]);
  });

  it("a check and a send of one screen never overlap: each answers sibuk while the other is on its way", async () => {
    sessionStorage.clear();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("pemilik@contoh.test", "sandi123");
    const { G, st } = tahanKirimPertama(a);
    const A = await pasangSimpan(a);
    const kirimA = A.result.current!.tulis("mulai", "mulai_opname", m("Pertama"));
    await waitFor(() => expect(st.n).toBe(1));
        // a send is on its way: the check is not made
    const asli = a.jawabanAksi.bind(a);
    const ja = vi.spyOn(a, "jawabanAksi");
    expect(await act(() => A.result.current.periksa("mulai"))).toBe("sibuk");
    expect(ja).not.toHaveBeenCalled();
    await act(async () => { G.r(); await kirimA; });
        // a check is on its way: a send is not made
    const H = tunda<void>();
    ja.mockImplementation(async (t, k) => { await H.p; return asli(t, k); });
    let periksa!: ReturnType<typeof A.result.current.periksa>;
    act(() => { periksa = A.result.current.periksa("mulai"); });
    await waitFor(() => expect(A.result.current.sibuk).toBe(true));
        const antara = st.n;
    expect((await act(() => A.result.current.ulang("mulai", "mulai_opname"))).jenis).toBe("sibuk");
    expect(st.n).toBe(antara);
    await act(async () => { H.r(); await periksa; });
    expect((await periksa)).not.toBe("sibuk");
    expect(A.result.current.sibuk).toBe(false);
  });
});
