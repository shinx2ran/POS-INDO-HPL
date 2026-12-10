// The Penyesuaian stok screen (4.5 sesuaikan_stok, 4.7) on the fake backend: who may open it, adding and taking off stock
// with the owner's approval, the cost the senior never sees, the approval bound to what was asked, the request keys
// (kept after a refusal, the same key resent after a lost answer, a frozen intent after an unknown outcome), and the
// fake's own refusals against the cases of db/tests/stok.test.ts. Every name and number is invented.
import { PESAN_KODE } from "@pos/kontrak";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { qtyKaliIsi } from "../src/data/waktu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PEMILIK = "uid-pemilik-1";
const SENIOR = "uid-senior-1";
const nonaktif = (e: HTMLElement) => e.matches(":disabled");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(SEKARANG);
  sessionStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 };
});
function tunda<T>() { let r!: (x: T) => void; const p = new Promise<T>((res) => { r = res; }); return { p, r }; }

async function siap(email: string, jalur = "/stok/penyesuaian", a?: AdapterPalsu) {
  const ad = a ?? new AdapterPalsu({ sekarang: () => SEKARANG });
  if (!a) await ad.masuk(email, "sandi123");
  render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={ad} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  return ad;
}

const aksiLog = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
const stok = async (a: AdapterPalsu, kode: string) => Number((await satuanDari(a, CV, kode)).stokDasar);

/** The item picked in the search box by its code. */
async function pilihBarang(u: U, kode: string) {
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await u.type(cari, kode.toLowerCase());
  await screen.findAllByRole("option");
  await u.keyboard("{Enter}");
  await screen.findByRole("group", { name: "Barang dipilih" });
}

async function isi(u: U, f: { arah?: "tambah" | "kurang"; qty: string; alasan?: string; retur?: boolean; biaya?: string }) {
  if (f.arah === "kurang") await u.click(screen.getByRole("radio", { name: "Kurang" }));
  await u.clear(screen.getByLabelText("Jumlah"));
  await u.type(screen.getByLabelText("Jumlah"), f.qty);
  await u.clear(screen.getByLabelText("Alasan penyesuaian"));
  await u.type(screen.getByLabelText("Alasan penyesuaian"), f.alasan ?? "Barang temuan di gudang");
  if (f.retur) await u.click(screen.getByRole("checkbox", { name: /Retur penjualan Toqoo/ }));
  if (f.biaya) await u.type(screen.getByLabelText("Biaya per satuan"), f.biaya);
}

/** "Minta persetujuan" on the screen -> the dialog (the reason carried over) -> the owner's PIN. */
async function mintaDanSetujui(u: U, pin = "222222", cek?: (d: HTMLElement) => void) {
  await u.click(screen.getByRole("button", { name: "Minta persetujuan" }));
  const d = await screen.findByRole("dialog", { name: "Persetujuan" });
  expect(within(d).getByText(/Perlu persetujuan: Penyesuaian stok/)).toBeTruthy();
  cek?.(d);
  await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
  await within(d).findByLabelText("PIN penyetuju");
  await waitFor(() => expect((within(d).getByRole("combobox", { name: "Penyetuju" }) as HTMLSelectElement).value).not.toBe(""));
  await u.type(within(d).getByLabelText("PIN penyetuju"), pin);
  await u.click(within(d).getByRole("button", { name: "Setujui" }));
}

/** An approval asked and decided at the fake (as the owner's PIN does), for the calls that bypass the screen. */
async function persetujuan(a: AdapterPalsu, rincian: M, opsi: { minta?: string; putus?: string } = {}) {
  await a.masuk(`${opsi.minta ?? "pemilik"}@contoh.test`, "sandi123");
  const j = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "penyesuaian_stok", alasan: "uji", rincian });
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  const id = (j.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
  const p = await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null,
    penyetuju_uid: PEMILIK, pin: "222222" });
  expect(p.ok, JSON.stringify([p.kode, p.rincian])).toBe(true);
  return id;
}

describe("who may open the screen", () => {
  it.each(["kasir@contoh.test", "konsultan@contoh.test"])("%s sees no menu entry, is refused by address, and nothing is sent", async (email) => {
    const a = await siap(email);
    expect(await screen.findByText("Halaman penyesuaian stok hanya untuk kasir senior dan pemilik.")).toBeTruthy();
    expect(within(screen.getByRole("navigation")).queryByRole("link", { name: "Penyesuaian stok" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Cari barang" })).toBeNull();
    expect(a.log).toHaveLength(0);
  });

  it.each(["senior@contoh.test", "pemilik@contoh.test"])("%s sees the menu entry and the form", async (email) => {
    await siap(email, "/kasir");
    const link = await within(await screen.findByRole("navigation")).findByRole("link", { name: "Penyesuaian stok" });
    await userEvent.setup().click(link);
    expect(await screen.findByRole("heading", { name: "Penyesuaian stok" })).toBeTruthy();
    expect(await screen.findByRole("textbox", { name: "Cari barang" })).toBeTruthy();
  });

  it("the database refuses a kasir even when the screen is bypassed", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("kasir@contoh.test", "sandi123");
    const s = await satuanDari(a, CV, "HPL-0001");
    await expect(a.aksiSekali("sesuaikan_stok", CV, kunciBaru(), { versi: 1, barang_id: s.barangId, arah: "tambah", qty: "1", alasan: "uji", persetujuan_id: kunciBaru() }))
      .resolves.toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
  });
});

describe("tambah by the owner", () => {
  it("the Jumlah box shows dots while typed: 1250 digit by digit, and the decimal comma stays", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test");
    await pilihBarang(u, "HPL-0001");
    const j = screen.getByLabelText("Jumlah") as HTMLInputElement;
    const nilai: string[] = [];
    for (const ch of "1250,5") { await u.type(j, ch); nilai.push(j.value); }
    expect(nilai).toEqual(["1", "12", "125", "1.250", "1.250,", "1.250,5"]);
  });

  it("shows the item's code, unit and stock; the owner's PIN approves; stock rises; the owner sees biaya and nilai; Penyesuaian baru clears", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await pilihBarang(u, "HPL-0001");
    const kartu = screen.getByRole("group", { name: "Barang dipilih" });
    expect(kartu.textContent).toContain("HPL-0001");
    expect(kartu.textContent).toContain("satuan dasar lembar");
    expect(screen.getByTestId("stok-sekarang").textContent).toBe("40");
    expect(screen.getByText("Kosongkan untuk memakai biaya terakhir")).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: /Retur penjualan Toqoo \(sebelum 3 Jan 2027\)/ })).not.toBeNull();
    await isi(u, { qty: "3", biaya: "120000" });
    expect((screen.getByLabelText("Biaya per satuan") as HTMLInputElement).value).toBe("120.000");   // dots while typing, the same cost is sent
    await mintaDanSetujui(u);
    const hasil = await screen.findByRole("region", { name: "Hasil penyesuaian" });
    const id = (await a.katalogKasir(CV, 10, 0))[0]!.barangId;
    // the approval asked: item, direction, quantity and the Toqoo flag; the value 0 and no nota
    const minta = aksiLog(a, "minta_persetujuan");
    expect(minta).toHaveLength(1);
    expect(minta[0]!.muatan).toEqual({ versi: 1, jenis_aksi: "penyesuaian_stok", nota_id: null, alasan: "Barang temuan di gudang",
      rincian: { barang_id: id, arah: "tambah", qty: "3", retur_toqoo: false } });
    const kirim = aksiLog(a, "sesuaikan_stok");
    expect(kirim).toHaveLength(1);
    expect(kirim[0]!.kunci).toMatch(UUID);
    expect(kirim[0]!.muatan).toEqual({ versi: 1, barang_id: id, arah: "tambah", qty: "3", alasan: "Barang temuan di gudang", biaya_satuan: 120000,
      retur_toqoo: false, persetujuan_id: expect.stringMatching(UUID) });
    expect(await stok(a, "HPL-0001")).toBe(43);
    // the result: the movement with cost and value (rupiah), no warning, the new stock read again
    expect(within(hasil).getByText("3 lembar")).toBeTruthy();
    expect(within(hasil).getByText("Rp 120.000")).toBeTruthy();
    expect(within(hasil).getByText("Rp 360.000")).toBeTruthy();
    expect(within(hasil).queryByRole("list", { name: "Peringatan" })).toBeNull();
    await waitFor(() => expect(screen.getByTestId("stok-baru").textContent).toBe("43"));
    // a new adjustment starts empty and needs its own approval
    await u.click(within(hasil).getByRole("button", { name: "Penyesuaian baru" }));
    expect(await screen.findByRole("textbox", { name: "Cari barang" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Hasil penyesuaian" })).toBeNull();
    await pilihBarang(u, "HPL-0001");
    await waitFor(() => expect(screen.getByTestId("stok-sekarang").textContent).toBe("43"));
    expect((screen.getByLabelText("Jumlah") as HTMLInputElement).value).toBe("");
    expect(screen.getByRole("button", { name: "Minta persetujuan" })).toBeTruthy();
  });

  it("without a typed cost the newest layer's cost is used; with none on record the cost is 0 and BIAYA_TIDAK_DIKETAHUI is shown with its text", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test");
    await pilihBarang(u, "PLY-0009");
    await isi(u, { qty: "2" });
    await mintaDanSetujui(u);
    const hasil = await screen.findByRole("region", { name: "Hasil penyesuaian" });
    const peringatan = within(hasil).getByRole("list", { name: "Peringatan" });
    expect(peringatan.textContent).toContain(PESAN_KODE.BIAYA_TIDAK_DIKETAHUI);
    expect(peringatan.textContent).toContain("BIAYA_TIDAK_DIKETAHUI");
    expect(within(hasil).getAllByText("Rp 0").length).toBe(2);
  });
});

describe("tambah by a senior", () => {
  it("the owner alone is offered as the approver; the answer and the screen carry no cost; the cost box is not there", async () => {
    const u = userEvent.setup();
    const a = await siap("senior@contoh.test");
    await pilihBarang(u, "HPL-0001");
    expect(screen.queryByLabelText("Biaya per satuan")).toBeNull();
    expect(screen.queryByText("Biaya per satuan (Rp)")).toBeNull();
    await isi(u, { qty: "2" });
    await u.click(screen.getByRole("button", { name: "Minta persetujuan" }));
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
    expect(within(pilih).queryByRole("option", { name: /Budi Senior/ })).toBeNull();
    expect(within(pilih).getByRole("option", { name: /Pemilik Contoh/ })).toBeTruthy();
    await waitFor(() => expect((pilih as HTMLSelectElement).value).toBe(PEMILIK));
    await u.type(within(d).getByLabelText("PIN penyetuju"), "222222");
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    const hasil = await screen.findByRole("region", { name: "Hasil penyesuaian" });
    expect(await stok(a, "HPL-0001")).toBe(42);
    expect(aksiLog(a, "sesuaikan_stok")[0]!.muatan.biaya_satuan).toBeNull();
    expect(within(hasil).queryByText("Biaya per satuan")).toBeNull();
    expect(within(hasil).queryByText("Nilai")).toBeNull();
    expect(within(hasil).queryByText(/Rp/)).toBeNull();
    // the answer the database stored has no cost fields either
    const slip = await a.jawabanAksi(CV, aksiLog(a, "sesuaikan_stok")[0]!.kunci);
    const mutasi = (slip[0]!.jawaban as { data: { mutasi_stok: M[] } }).data.mutasi_stok;
    expect(mutasi).toEqual([{ id: expect.any(String), qty: "2.000", terbuka: false }]);
    // the unknown cost is still a warning for the senior
    expect(within(hasil).getByRole("list", { name: "Peringatan" }).textContent).toContain("BIAYA_TIDAK_DIKETAHUI");
  });

  it("a senior's decision of the request is refused at the database (PERSETUJUAN_SENDIRI_DILARANG); the owner sees it on the phone list and decides", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("senior@contoh.test", "sandi123");
    const s = await satuanDari(a, CV, "HPL-0001");
    const rincian = { barang_id: s.barangId, arah: "tambah", qty: "1", retur_toqoo: false };
    const j = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "penyesuaian_stok", alasan: "uji", rincian });
    expect(j.data).toMatchObject({ permintaan_persetujuan: { jenis_aksi: "penyesuaian_stok", nilai_banding: 0, nilai_selisih: null } });
    const id = (j.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
    await expect(a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null,
      penyetuju_uid: SENIOR, pin: "111111" })).resolves.toMatchObject({ ok: false, kode: "PERSETUJUAN_SENDIRI_DILARANG", rincian: { jenis_aksi: "penyesuaian_stok" } });
    // before the owner decides, the use is refused and the approval stays unused
    const m = { versi: 1, barang_id: s.barangId, arah: "tambah", qty: "1", alasan: "uji", persetujuan_id: id };
    await expect(a.aksiSekali("sesuaikan_stok", CV, kunciBaru(), m)).resolves.toMatchObject({ ok: false, kode: "PERSETUJUAN_BELUM_DIPUTUSKAN" });
    await a.masuk("pemilik@contoh.test", "sandi123");
    expect((await a.persetujuanMenungguPemilik(CV)).map((p) => p.jenisAksi)).toEqual(["penyesuaian_stok"]);
    await expect(a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: id, keputusan: "disetujui", cara: "ponsel", catatan: null }))
      .resolves.toMatchObject({ ok: true });
    await a.masuk("senior@contoh.test", "sandi123");
    await expect(a.aksiSekali("sesuaikan_stok", CV, kunciBaru(), m)).resolves.toMatchObject({ ok: true });
    expect(await stok(a, "HPL-0001")).toBe(41);
  });
});

describe("kurang", () => {
  it("above the stock the screen refuses before asking for an approval; nothing is sent", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await pilihBarang(u, "ENG-0001");
    expect(screen.getByTestId("stok-sekarang").textContent).toBe("3");
    await isi(u, { arah: "kurang", qty: "5", alasan: "Pecah di gudang" });
    await u.click(screen.getByRole("button", { name: "Minta persetujuan" }));
    expect(await screen.findByText(/Stok tidak cukup/)).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    expect(a.log).toHaveLength(0);
    // exactly the stock is allowed: the owner's PIN, then the stock is 0
    await u.clear(screen.getByLabelText("Jumlah"));
    await u.type(screen.getByLabelText("Jumlah"), "3");
    await mintaDanSetujui(u);
    const hasil = await screen.findByRole("region", { name: "Hasil penyesuaian" });
    expect(await stok(a, "ENG-0001")).toBe(0);
    expect(within(hasil).getByText("-3 pasang")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("stok-baru").textContent).toBe("0"));
  });

  it("the Toqoo-return box and the cost box go with Tambah; the payload of a Kurang carries neither", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await pilihBarang(u, "HPL-0001");
    await u.click(screen.getByRole("checkbox", { name: /Retur penjualan Toqoo/ }));
    await u.type(screen.getByLabelText("Biaya per satuan"), "1000");
    await u.click(screen.getByRole("radio", { name: "Kurang" }));
    expect(screen.queryByRole("checkbox", { name: /Retur penjualan Toqoo/ })).toBeNull();
    expect(screen.queryByLabelText("Biaya per satuan")).toBeNull();
    await u.click(screen.getByRole("radio", { name: "Tambah" }));
    expect((screen.getByRole("checkbox", { name: /Retur penjualan Toqoo/ }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText("Biaya per satuan") as HTMLInputElement).value).toBe("");
    await isi(u, { arah: "kurang", qty: "2", alasan: "Pecah" });
    await mintaDanSetujui(u);
    await screen.findByRole("region", { name: "Hasil penyesuaian" });
    expect(aksiLog(a, "minta_persetujuan")[0]!.muatan.rincian).toMatchObject({ arah: "kurang", retur_toqoo: false });
    expect(aksiLog(a, "sesuaikan_stok")[0]!.muatan).toMatchObject({ arah: "kurang", biaya_satuan: null, retur_toqoo: false });
    expect(await stok(a, "HPL-0001")).toBe(38);
  });

  it("a whole number is asked of an item that takes no fractions; a fraction is taken by one that does", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "1,5" });
    await u.click(screen.getByRole("button", { name: "Minta persetujuan" }));
    expect(await screen.findByText(PESAN_KODE.QTY_HARUS_BULAT!)).toBeTruthy();
    expect(a.log).toHaveLength(0);
    await u.click(screen.getByRole("button", { name: "Ganti barang" }));
    await pilihBarang(u, "EDG-0022");
    await isi(u, { arah: "kurang", qty: "1,5" });
    await mintaDanSetujui(u);
    await screen.findByRole("region", { name: "Hasil penyesuaian" });
    expect(aksiLog(a, "sesuaikan_stok")[0]!.muatan.qty).toBe("1.5");
    expect(await stok(a, "EDG-0022")).toBe(448.5);
  });
});

describe("the approval is bound to what was asked", () => {
  it("a change of quantity (or of the Toqoo box) after the approval drops it: a new approval is asked, then the send uses the new id", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "2" });
    // the owner is not at the till yet: "Sudah disetujui dari ponsel" sends it undecided and the approval id is kept
    await u.click(screen.getByRole("button", { name: "Minta persetujuan" }));
    let d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    await u.click(await within(d).findByRole("button", { name: "Sudah disetujui dari ponsel" }));
    expect(await screen.findByText(PESAN_KODE.PERSETUJUAN_BELUM_DIPUTUSKAN!)).toBeTruthy();
    const pertama = aksiLog(a, "minta_persetujuan");
    expect(pertama).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Simpan penyesuaian" })).toBeTruthy();
    // the quantity changes: the held approval goes
    await u.clear(screen.getByLabelText("Jumlah"));
    await u.type(screen.getByLabelText("Jumlah"), "4");
    expect(screen.queryByRole("button", { name: "Simpan penyesuaian" })).toBeNull();
    expect(screen.getByRole("button", { name: "Minta persetujuan" })).toBeTruthy();
    expect(screen.getByText(/persetujuan harus diminta lagi/)).toBeTruthy();
    // and the Toqoo box is bound too
    await mintaDanSetujui(u);
    await screen.findByRole("region", { name: "Hasil penyesuaian" });
    const minta = aksiLog(a, "minta_persetujuan");
    expect(minta).toHaveLength(2);
    expect(minta[1]!.muatan.rincian).toMatchObject({ qty: "4" });
    const kirim = aksiLog(a, "sesuaikan_stok");
    expect(kirim.map((k) => k.muatan.qty)).toEqual(["2", "4"]);
    expect(kirim[0]!.muatan.persetujuan_id).not.toBe(kirim[1]!.muatan.persetujuan_id);
    // the refusal kept the key: the second send is the same intent
    expect(kirim[0]!.kunci).toBe(kirim[1]!.kunci);
    expect(await stok(a, "HPL-0001")).toBe(44);
    cleanup();
    // the Toqoo box: a held approval does not survive a tick of it
    await siap("pemilik@contoh.test", "/stok/penyesuaian", a);
    const v = userEvent.setup();
    await pilihBarang(v, "PLY-0009");
    await isi(v, { qty: "1" });
    await v.click(screen.getByRole("button", { name: "Minta persetujuan" }));
    d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await v.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    await v.click(await within(d).findByRole("button", { name: "Sudah disetujui dari ponsel" }));
    await screen.findByRole("button", { name: "Simpan penyesuaian" });
    await v.click(screen.getByRole("checkbox", { name: /Retur penjualan Toqoo/ }));
    expect(screen.queryByRole("button", { name: "Simpan penyesuaian" })).toBeNull();
    expect(screen.getByRole("button", { name: "Minta persetujuan" })).toBeTruthy();
  });

  it("an approval is used once: a second adjustment needs a new approval, and the database refuses the old one", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "1" });
    await mintaDanSetujui(u);
    await u.click(await screen.findByRole("button", { name: "Penyesuaian baru" }));
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "1" });
    expect(screen.getByRole("button", { name: "Minta persetujuan" })).toBeTruthy();
    const kirim = aksiLog(a, "sesuaikan_stok");
    const lama = kirim[0]!.muatan.persetujuan_id as string;
    const s = await satuanDari(a, CV, "HPL-0001");
    await expect(a.aksiSekali("sesuaikan_stok", CV, kunciBaru(), { versi: 1, barang_id: s.barangId, arah: "tambah", qty: "1", alasan: "lagi", persetujuan_id: lama }))
      .resolves.toMatchObject({ ok: false, kode: "PERSETUJUAN_SUDAH_DIPAKAI" });
  });
});

describe("request keys, refusals and lost answers", () => {
  it("a refusal shows the database's text, keeps the key, and the edited form goes under the same key with a new approval", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    // another till takes 2 of the 3 pairs just before this one's request arrives: the database refuses with STOK_TIDAK_CUKUP
    const asli = a.aksiSekali.bind(a);
    let sekali = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "sesuaikan_stok" && sekali) {
        sekali = false;
        const s = await satuanDari(a, CV, "ENG-0001");
        const id = await persetujuan(a, { barang_id: s.barangId, arah: "kurang", qty: "2", retur_toqoo: false });
        await asli("sesuaikan_stok", toko, kunciBaru(), { versi: 1, barang_id: s.barangId, arah: "kurang", qty: "2", alasan: "kasir lain", persetujuan_id: id });
      }
      return asli(ak, toko, kunci, muatan);
    });
    await pilihBarang(u, "ENG-0001");
    await isi(u, { arah: "kurang", qty: "3", alasan: "Pecah di gudang" });
    await mintaDanSetujui(u);
    expect(await screen.findByText(PESAN_KODE.STOK_TIDAK_CUKUP!)).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Hasil penyesuaian" })).toBeNull();
    expect(await stok(a, "ENG-0001")).toBe(1);
    await u.clear(screen.getByLabelText("Jumlah"));
    await u.type(screen.getByLabelText("Jumlah"), "1");
    await mintaDanSetujui(u);
    await screen.findByRole("region", { name: "Hasil penyesuaian" });
    const kirim = aksiLog(a, "sesuaikan_stok").filter((k) => k.muatan.alasan !== "kasir lain");
    expect(kirim).toHaveLength(2);
    expect(kirim[0]!.kunci).toBe(kirim[1]!.kunci);
    expect(kirim.map((k) => k.muatan.qty)).toEqual(["3", "1"]);
    expect(await stok(a, "ENG-0001")).toBe(0);
  });

  it("a refused approval (used, expired, ...) is dropped so the next try asks again", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "1" });
    // the database finds the approval used already: make the first send's approval a used one
    const asli = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "sesuaikan_stok") await asli(ak, toko, kunciBaru(), muatan);     // the same approval used by another call first
      return asli(ak, toko, kunci, muatan);
    });
    await mintaDanSetujui(u);
    expect(await screen.findByText(PESAN_KODE.PERSETUJUAN_SUDAH_DIPAKAI!)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Simpan penyesuaian" })).toBeNull();
    expect(screen.getByRole("button", { name: "Minta persetujuan" })).toBeTruthy();
  });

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

  it("a lost answer is resent with the same key and payload and replays: the stock moves once", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    hilangkanJawabanPertama(a, "sesuaikan_stok");
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "5", biaya: "100000" });
    await mintaDanSetujui(u);
    const hasil = await screen.findByRole("region", { name: "Hasil penyesuaian" });
    const kirim = aksiLog(a, "sesuaikan_stok");
    expect(kirim).toHaveLength(2);
    expect(kirim[0]!.kunci).toBe(kirim[1]!.kunci);
    expect(kirim[0]!.muatan).toEqual(kirim[1]!.muatan);
    expect(await stok(a, "HPL-0001")).toBe(45);
    expect(within(hasil).getByText("Rp 500.000")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("when every try fails the form is frozen; Kirim ulang is the same request and moves the stock once", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const asli = a.aksiSekali.bind(a);
    let putus = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "sesuaikan_stok") return asli(ak, toko, kunci, muatan);
      const j = await asli(ak, toko, kunci, muatan);
      if (putus) throw new GalatTransport("Failed to fetch");
      return j;
    });
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "2" });
    await mintaDanSetujui(u);
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(aksiLog(a, "sesuaikan_stok")).toHaveLength(4);
    expect(new Set(aksiLog(a, "sesuaikan_stok").map((x) => x.kunci)).size).toBe(1);
    expect(nonaktif(screen.getByLabelText("Jumlah"))).toBe(true);
    expect(nonaktif(screen.getByRole("radio", { name: "Kurang" }))).toBe(true);
    expect(nonaktif(screen.getByRole("button", { name: "Ganti barang" }))).toBe(true);
    expect(screen.queryByRole("button", { name: "Minta persetujuan" })).toBeNull();
    putus = false;
    const kunci = aksiLog(a, "sesuaikan_stok")[0]!.kunci;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByRole("region", { name: "Hasil penyesuaian" });
    expect(aksiLog(a, "sesuaikan_stok").every((x) => x.kunci === kunci)).toBe(true);
    expect(await stok(a, "HPL-0001")).toBe(42);
  });

  it("Periksa applies the stored answer of a request whose answers were all lost; and says so when it never arrived", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const asli = a.aksiSekali.bind(a);
    let sampai = false;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "sesuaikan_stok") return asli(ak, toko, kunci, muatan);
      if (sampai) await asli(ak, toko, kunci, muatan);
      throw new GalatTransport("Failed to fetch");
    });
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "2" });
    await mintaDanSetujui(u);
    await screen.findByText(/Pengiriman belum pasti/);
    // it never arrived: Periksa says so and the form stays frozen
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText(/Belum tercatat di server/)).toBeTruthy();
    expect(screen.getByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(await stok(a, "HPL-0001")).toBe(40);
    // it arrived, only the answers were lost
    sampai = true;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByText(/Pengiriman belum pasti/);
    expect(await stok(a, "HPL-0001")).toBe(42);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    await screen.findByRole("region", { name: "Hasil penyesuaian" });
    expect(await stok(a, "HPL-0001")).toBe(42);
  });
});

describe("the fake against db/tests/stok.test.ts", () => {
  /** Each call under its own approval, as the database wants one per adjustment. */
  async function sesuaikan(a: AdapterPalsu, kode: string, m: { arah: string; qty: string; biaya_satuan?: number | null; retur_toqoo?: boolean; alasan?: string },
    opsi: { siapa?: string; minta?: string; rincianLain?: M; toko?: string } = {}) {
    const s = await satuanDari(a, CV, kode);
    const rincian = opsi.rincianLain ?? { barang_id: s.barangId, arah: m.arah, qty: m.qty, retur_toqoo: m.retur_toqoo ?? false };
    const id = await persetujuan(a, rincian, { minta: opsi.minta });
    await a.masuk(`${opsi.siapa ?? "pemilik"}@contoh.test`, "sandi123");
    return a.aksiSekali("sesuaikan_stok", opsi.toko ?? CV, kunciBaru(), { versi: 1, barang_id: s.barangId, alasan: "Barang rusak terkena air", persetujuan_id: id, ...m });
  }
  /** a fake backend with the owner signed in */
  const baru = async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("pemilik@contoh.test", "sandi123");
    return a;
  };

  it("tambah and kurang by FIFO across layers; STOK_TIDAK_CUKUP {barang_id, kode, butuh, tersedia} writes nothing and keeps the approval", async () => {
    const a = await baru();
    // a senior's tambah: the item has no cost on record, so cost 0 and the warning; no cost fields in the answer
    const j1 = await sesuaikan(a, "HPL-0001", { arah: "tambah", qty: "3" }, { siapa: "senior" });
    expect(j1.ok, JSON.stringify(j1)).toBe(true);
    expect((j1.data as { mutasi_stok: M[] }).mutasi_stok).toEqual([{ id: expect.any(String), qty: "3.000", terbuka: false }]);
    expect(j1.peringatan).toEqual([expect.objectContaining({ kode: "BIAYA_TIDAK_DIKETAHUI", rincian: { barang_id: expect.any(String), kode: "HPL-0001" } })]);
    // the owner's tambah at its own cost, flagged retur_toqoo: the answer carries biaya_satuan and nilai
    const j2 = await sesuaikan(a, "HPL-0001", { arah: "tambah", qty: "2", biaya_satuan: 120000, retur_toqoo: true });
    expect((j2.data as { mutasi_stok: M[] }).mutasi_stok).toEqual([{ id: expect.any(String), qty: "2.000", terbuka: false, biaya_satuan: 120000, nilai: 240000 }]);
    // the next tambah without a cost takes the newest layer's cost, and no warning
    const j3 = await sesuaikan(a, "HPL-0001", { arah: "tambah", qty: "1" });
    expect((j3.data as { mutasi_stok: M[] }).mutasi_stok).toEqual([{ id: expect.any(String), qty: "1.000", terbuka: false, biaya_satuan: 120000, nilai: 120000 }]);
    expect(j3.peringatan).toEqual([]);
    expect(await stok(a, "HPL-0001")).toBe(46);
    // kurang 44 of the 46: the oldest layers first (40 + 3 at cost 0, then 1 at 120,000)
    const j4 = await sesuaikan(a, "HPL-0001", { arah: "kurang", qty: "44" });
    expect(j4.ok, JSON.stringify(j4)).toBe(true);
    expect((j4.data as { mutasi_stok: M[] }).mutasi_stok).toEqual([
      { id: expect.any(String), qty: "-40.000", terbuka: false, biaya_satuan: 0, nilai: 0 },
      { id: expect.any(String), qty: "-3.000", terbuka: false, biaya_satuan: 0, nilai: 0 },
      { id: expect.any(String), qty: "-1.000", terbuka: false, biaya_satuan: 120000, nilai: -120000 },
    ]);
    expect(await stok(a, "HPL-0001")).toBe(2);
    // beyond the stock on hand: refused, nothing written, the approval not used
    const s = await satuanDari(a, CV, "HPL-0001");
    const id = await persetujuan(a, { barang_id: s.barangId, arah: "kurang", qty: "8", retur_toqoo: false });
    const m = { versi: 1, barang_id: s.barangId, arah: "kurang", qty: "8", alasan: "Hilang", persetujuan_id: id };
    const tolak = { ok: false, kode: "STOK_TIDAK_CUKUP", rincian: { barang_id: s.barangId, kode: "HPL-0001", butuh: "8.000", tersedia: "2.000" } };
    await expect(a.aksiSekali("sesuaikan_stok", CV, kunciBaru(), m)).resolves.toMatchObject(tolak);
    await expect(a.aksiSekali("sesuaikan_stok", CV, kunciBaru(), m)).resolves.toMatchObject(tolak);
    expect(await stok(a, "HPL-0001")).toBe(2);
    // exactly the stock on hand empties it, with no open movement and no warning
    const j5 = await sesuaikan(a, "HPL-0001", { arah: "kurang", qty: "2" });
    expect((j5.data as { mutasi_stok: M[] }).mutasi_stok).toEqual([
      { id: expect.any(String), qty: "-1.000", terbuka: false, biaya_satuan: 120000, nilai: -120000 },
      { id: expect.any(String), qty: "-1.000", terbuka: false, biaya_satuan: 120000, nilai: -120000 },
    ]);
    expect(j5.peringatan).toEqual([]);
    expect(await stok(a, "HPL-0001")).toBe(0);
  });

  it("a tambah settling a sale below zero: the warning carries nilai_hpp for the owner only; kurang below zero has 0 on hand", async () => {
    const a = await baru();
    await a.masuk("pemilik@contoh.test", "sandi123");
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    const sk = await satuanDari(a, CV, "SKR-0430");
    const muat = (total: number) => muatanTunai(sk, "3", total);
    const k2 = kunciBaru();
    const h = await a.aksiSekali("simpan_nota", CV, k2, muat(1));
    const ok = await a.aksiSekali("simpan_nota", CV, k2, muat((h.rincian as { total: number }).total));
    expect(ok.ok, JSON.stringify([ok.kode, ok.rincian])).toBe(true);
    expect(await stok(a, "SKR-0430")).toBe(-3);
    const kurang = await sesuaikan(a, "SKR-0430", { arah: "kurang", qty: "1" });
    expect(kurang).toMatchObject({ ok: false, kode: "STOK_TIDAK_CUKUP", rincian: { kode: "SKR-0430", butuh: "1.000", tersedia: "0.000" } });
    const j = await sesuaikan(a, "SKR-0430", { arah: "tambah", qty: "5", biaya_satuan: 10000 });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect((j.data as { mutasi_stok: M[] }).mutasi_stok).toEqual([{ id: expect.any(String), qty: "5.000", terbuka: false, biaya_satuan: 10000, nilai: 50000 }]);
    expect(j.peringatan).toEqual([expect.objectContaining({ kode: "STOK_MINUS_DISELESAIKAN", rincian: { barang: [{ barang_id: sk.barangId, qty: "3.000", nilai_hpp: 30000 }] } })]);
    expect(await stok(a, "SKR-0430")).toBe(2);
    // a senior's settlement has no nilai_hpp
    const b = await baru();
    await b.masuk("pemilik@contoh.test", "sandi123");
    await b.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    const k3 = kunciBaru();
    const h3 = await b.aksiSekali("simpan_nota", CV, k3, muat(1));
    await b.aksiSekali("simpan_nota", CV, k3, muat((h3.rincian as { total: number }).total));
    const js = await sesuaikan(b, "SKR-0430", { arah: "tambah", qty: "5" }, { siapa: "senior" });
    expect(js.peringatan.map((p) => p.kode)).toEqual(["BIAYA_TIDAK_DIKETAHUI", "STOK_MINUS_DISELESAIKAN"]);
    expect(js.peringatan[1]!.rincian).toEqual({ barang: [{ barang_id: sk.barangId, qty: "3.000" }] });
  });

  it("payload, role and item codes, each with nothing written", async () => {
    const a = await baru();
    const s = await satuanDari(a, CV, "HPL-0001");
    const cat = await satuanDari(a, TOKO2, "CAT-0005");
    const id = await persetujuan(a, { barang_id: s.barangId, arah: "tambah", qty: "1", retur_toqoo: false });
    const cek = async (siapa: string, lain: M, harap: M) => {
      await a.masuk(`${siapa}@contoh.test`, "sandi123");
      const j = await a.aksiSekali("sesuaikan_stok", CV, kunciBaru(), { versi: 1, barang_id: s.barangId, arah: "tambah", qty: "1", alasan: "uji", persetujuan_id: id, ...lain });
      expect(j).toMatchObject({ ok: false, ...harap });
    };
    await cek("senior", { alasan: "   " }, { kode: "ALASAN_WAJIB", rincian: { kolom: "alasan" } });
    await cek("senior", { alasan: undefined }, { kode: "ALASAN_WAJIB" });
    await cek("senior", { biaya_satuan: 100000 }, { kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "biaya_satuan", peran: "kasir_senior" } });
    await cek("senior", { arah: "kurang", biaya_satuan: 100000 }, { kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "biaya_satuan" } });
    await cek("pemilik", { arah: "kurang", biaya_satuan: 100000 }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "biaya_satuan" } });
    await cek("senior", { arah: "kurang", retur_toqoo: true }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "retur_toqoo" } });
    await cek("senior", { arah: "naik" }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "arah" } });
    await cek("senior", { qty: 1 }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "qty" } });
    await cek("senior", { qty: "0" }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "qty" } });
    await cek("senior", { qty: "0.0005" }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "qty" } });
    await cek("senior", { persetujuan_id: null }, { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "persetujuan_id" } });
    await cek("senior", { barang_id: kunciBaru() }, { kode: "BARANG_TIDAK_DITEMUKAN" });
    await cek("pemilik", { barang_id: cat.barangId }, { kode: "BARANG_TIDAK_DITEMUKAN", rincian: { barang_id: cat.barangId } });
    await cek("kasir", {}, { kode: "PERAN_TIDAK_BOLEH" });
    await cek("konsultan", {}, { kode: "PERAN_TIDAK_BOLEH" });
    // the quantity rule in base units: 0.5 of a whole-number item, 2.25 m of a metre item
    const e = await satuanDari(a, CV, "EDG-0022");
    const pe = await persetujuan(a, { barang_id: e.barangId, arah: "kurang", qty: "2.25", retur_toqoo: false });
    const ph = await persetujuan(a, { barang_id: s.barangId, arah: "kurang", qty: "0.5", retur_toqoo: false });
    await a.masuk("senior@contoh.test", "sandi123");
    await expect(a.aksiSekali("sesuaikan_stok", CV, kunciBaru(), { versi: 1, barang_id: s.barangId, arah: "kurang", qty: "0.5", alasan: "uji", persetujuan_id: ph }))
      .resolves.toMatchObject({ kode: "QTY_HARUS_BULAT", rincian: { barang_id: s.barangId } });
    await expect(a.aksiSekali("sesuaikan_stok", CV, kunciBaru(), { versi: 1, barang_id: e.barangId, arah: "kurang", qty: "2.25", alasan: "uji", persetujuan_id: pe }))
      .resolves.toMatchObject({ kode: "QTY_PECAHAN_TIDAK_VALID" });
    expect(await stok(a, "HPL-0001")).toBe(40);
    expect(await stok(a, "EDG-0022")).toBe(450);
  });

  it("the store's opening stock first: TOKO2 has none loaded, so its adjustment is refused with its store id", async () => {
    const a = await baru();
    await a.masuk("pemilik@contoh.test", "sandi123");
    const cat = await satuanDari(a, TOKO2, "CAT-0005");
    const m = await a.aksiSekali("minta_persetujuan", TOKO2, kunciBaru(), { versi: 1, jenis_aksi: "penyesuaian_stok", alasan: "uji",
      rincian: { barang_id: cat.barangId, arah: "tambah", qty: "1" } });
    const id = (m.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
    await a.putuskanPersetujuan({ toko: TOKO2, kunci: kunciBaru(), permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: PEMILIK, pin: "222222" });
    await expect(a.aksiSekali("sesuaikan_stok", TOKO2, kunciBaru(), { versi: 1, barang_id: cat.barangId, arah: "tambah", qty: "1", alasan: "uji", persetujuan_id: id }))
      .resolves.toMatchObject({ ok: false, kode: "STOK_AWAL_BELUM_DIMUAT", rincian: { toko_id: TOKO2 } });
  });

  it("PERSETUJUAN_*: not found, wrong kind, other item / direction / quantity / Toqoo flag, undecided, refused, used, decided by a senior", async () => {
    const a = await baru();
    const s = await satuanDari(a, CV, "HPL-0001");
    const k = await satuanDari(a, CV, "LEM-0001");
    const rincian = { barang_id: s.barangId, arah: "tambah", qty: "1", retur_toqoo: false };
    const kirim = (pid: string, lain: M = {}) =>
      a.aksiSekali("sesuaikan_stok", CV, kunciBaru(), { versi: 1, barang_id: s.barangId, arah: "tambah", qty: "1", alasan: "uji", persetujuan_id: pid, ...lain });
    const kas = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "kas_keluar", alasan: "uji", rincian: { jumlah: 1000 } });
    const kasId = (kas.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
    const lain = await persetujuan(a, { ...rincian, barang_id: k.barangId });
    const kurang = await persetujuan(a, { ...rincian, arah: "kurang" });
    const dua = await persetujuan(a, { ...rincian, qty: "2" });
    const tanpaRetur = await persetujuan(a, rincian);
    const denganRetur = await persetujuan(a, { ...rincian, retur_toqoo: true });
    const satu = await persetujuan(a, { ...rincian, qty: "1.0" });
    const belum = (await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "penyesuaian_stok", alasan: "uji", rincian })).data as
      { permintaan_persetujuan: { id: string } };
    const tolakMinta = (await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "penyesuaian_stok", alasan: "uji", rincian })).data as
      { permintaan_persetujuan: { id: string } };
    await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: tolakMinta.permintaan_persetujuan.id, keputusan: "ditolak", cara: "pin_di_kasir", catatan: null,
      penyetuju_uid: PEMILIK, pin: "222222" });
    await a.masuk("senior@contoh.test", "sandi123");
    await expect(kirim(kunciBaru())).resolves.toMatchObject({ kode: "PERSETUJUAN_TIDAK_DITEMUKAN" });
    await expect(kirim(kasId)).resolves.toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { jenis_aksi: "kas_keluar", diharapkan: "penyesuaian_stok" } });
    await expect(kirim(lain)).resolves.toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "barang_id" } });
    await expect(kirim(kurang)).resolves.toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "arah" } });
    await expect(kirim(dua)).resolves.toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "qty" } });
    await expect(kirim(tanpaRetur, { retur_toqoo: true })).resolves.toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "retur_toqoo", nilai: true, disetujui: false } });
    await expect(kirim(denganRetur)).resolves.toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "retur_toqoo", nilai: false, disetujui: true } });
    await expect(kirim(belum.permintaan_persetujuan.id)).resolves.toMatchObject({ kode: "PERSETUJUAN_BELUM_DIPUTUSKAN" });
    await expect(kirim(tolakMinta.permintaan_persetujuan.id)).resolves.toMatchObject({ kode: "PERSETUJUAN_DITOLAK" });
    expect(await stok(a, "HPL-0001")).toBe(40);
    // the quantity is compared as a number: "1.0" approves "1"; used once
    await expect(kirim(satu)).resolves.toMatchObject({ ok: true });
    await expect(kirim(satu)).resolves.toMatchObject({ kode: "PERSETUJUAN_SUDAH_DIPAKAI" });
    expect(await stok(a, "HPL-0001")).toBe(41);
  });

  it("minta_persetujuan penyesuaian_stok: rincian shape, no nota_id, the Toqoo flag stored false when absent; kurang with the flag is refused", async () => {
    const a = await baru();
    await a.masuk("senior@contoh.test", "sandi123");
    const s = await satuanDari(a, CV, "HPL-0001");
    const minta = (r: unknown, lain: M = {}) => a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "penyesuaian_stok", alasan: "Uji", rincian: r, ...lain });
    expect(await minta({ arah: "tambah", qty: "1" })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian.barang_id" } });
    expect(await minta({ barang_id: s.barangId, arah: "x", qty: "1" })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian.arah" } });
    expect(await minta({ barang_id: s.barangId, arah: "tambah", qty: 1 })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian.qty" } });
    expect(await minta({ barang_id: s.barangId, arah: "tambah", qty: "1", retur_toqoo: "ya" })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian.retur_toqoo" } });
    expect(await minta({ barang_id: s.barangId, arah: "kurang", qty: "1", retur_toqoo: true })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian.retur_toqoo" } });
    expect(await minta({ barang_id: s.barangId, arah: "tambah", qty: "1" }, { nota_id: kunciBaru() })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "nota_id" } });
    expect(await minta({ barang_id: s.barangId, arah: "tambah", qty: "1" }, { alasan: " " })).toMatchObject({ kode: "ALASAN_WAJIB" });
    const j = await minta({ barang_id: s.barangId, arah: "tambah", qty: "1" });
    expect(j.data).toMatchObject({ permintaan_persetujuan: { jenis_aksi: "penyesuaian_stok", nilai_banding: 0, nilai_selisih: null } });
    await a.masuk("pemilik@contoh.test", "sandi123");
    const daftar = await a.persetujuanMenungguPemilik(CV);
    expect(daftar).toHaveLength(1);
    expect(daftar[0]!.rincian).toEqual({ barang_id: s.barangId, arah: "tambah", qty: "1", retur_toqoo: false });
    await a.masuk("senior@contoh.test", "sandi123");
    expect(await a.persetujuanMenunggu(CV)).toEqual([]);
  });

  it("the same key and payload replays (one movement); the same key with another payload is KUNCI_SUDAH_DIPAKAI; two stores apart", async () => {
    const a = await baru();
    const s = await satuanDari(a, CV, "HPL-0001");
    const id = await persetujuan(a, { barang_id: s.barangId, arah: "tambah", qty: "1", retur_toqoo: false });
    const kunci = kunciBaru();
    const m = { versi: 1, barang_id: s.barangId, arah: "tambah", qty: "1", alasan: "uji", persetujuan_id: id };
    const x = await a.aksiSekali("sesuaikan_stok", CV, kunci, m);
    expect(x.ok).toBe(true);
    await expect(a.aksiSekali("sesuaikan_stok", CV, kunci, m)).resolves.toMatchObject({ ok: true, ulangan: true });
    await expect(a.aksiSekali("sesuaikan_stok", CV, kunci, { ...m, qty: "2" })).resolves.toMatchObject({ kode: "KUNCI_SUDAH_DIPAKAI" });
    expect(await stok(a, "HPL-0001")).toBe(41);
    // another store's approval is not found there, and its item reads as not found
    const cat = await satuanDari(a, TOKO2, "CAT-0005");
    await expect(a.aksiSekali("sesuaikan_stok", TOKO2, kunciBaru(), { versi: 1, barang_id: cat.barangId, arah: "tambah", qty: "1", alasan: "uji", persetujuan_id: id }))
      .resolves.toMatchObject({ ok: false, kode: "STOK_AWAL_BELUM_DIMUAT" });
    expect(Number((await satuanDari(a, TOKO2, "CAT-0005")).stokDasar)).toBe(12);
  });
});

/** "2*lem-0001": the search with a quantity prefix, then the button of the named unit. */
async function pilihSatuan(u: U, teks: string, satuan: RegExp) {
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await u.type(cari, teks);
  await screen.findAllByRole("option");
  // the options appear while the text is still being typed; wait for the named unit's own button
  // (on a slow machine the first options are those of a shorter text)
  const b = await waitFor(() => {
    const x = screen.getAllByRole("button").find((y) => satuan.test(y.textContent ?? ""));
    expect(x).toBeTruthy();
    return x!;
  });
  await u.click(b);
  await screen.findByRole("group", { name: "Barang dipilih" });
}

describe("review fixes", () => {
  it("qtyKaliIsi: exact decimal product, at most 3 decimals, null for anything unparsable", () => {
    expect(qtyKaliIsi("2", "12")).toBe("24");
    expect(qtyKaliIsi("2,5", "12")).toBe("30");
    expect(qtyKaliIsi("0.1", "12")).toBe("1.2");
    expect(qtyKaliIsi("0.3", "0.1")).toBe("0.03");
    expect(qtyKaliIsi("1.5", "12.500")).toBe("18.75");
    expect(qtyKaliIsi("2", "1")).toBe("2");
    expect(qtyKaliIsi("0.005", "0.5")).toBeNull();     // 0.0025: more than 3 decimals
    expect(qtyKaliIsi("2", "abc")).toBeNull();
    expect(qtyKaliIsi("2", "")).toBeNull();
    expect(qtyKaliIsi("x", "12")).toBeNull();
    expect(qtyKaliIsi("2", "-12")).toBeNull();
  });

  it("a unit picked in the search is converted to base units: 2* and the dus (isi 12) is 24 kaleng, in the box, the approval and the stock", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await pilihSatuan(u, "2*lem-0001", /^dus\b/);
    expect((screen.getByLabelText("Jumlah") as HTMLInputElement).value).toBe("24");
    expect(screen.getByText(/Jumlah \(kaleng\)/)).toBeTruthy();
    expect(screen.getByText("Dipilih per dus (isi 12 kaleng): jumlah diubah ke kaleng")).toBeTruthy();
    await u.type(screen.getByLabelText("Alasan penyesuaian"), "Temuan 2 dus");
    await mintaDanSetujui(u, "222222", (d) => expect(within(d).getByText(/tambah 24 kaleng/)).toBeTruthy());
    await screen.findByRole("region", { name: "Hasil penyesuaian" });
    expect(aksiLog(a, "minta_persetujuan")[0]!.muatan.rincian).toMatchObject({ qty: "24" });
    expect(aksiLog(a, "sesuaikan_stok")[0]!.muatan.qty).toBe("24");
    expect(await stok(a, "LEM-0001")).toBe(54);
  });

  it("the base unit picked in the search keeps the typed quantity and shows no unit note", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test");
    await u.type(await screen.findByRole("textbox", { name: "Cari barang" }), "2*lem-0001");
    await screen.findAllByRole("option");
    await u.keyboard("{Enter}");                      // the row itself is the base unit
    await screen.findByRole("group", { name: "Barang dipilih" });
    expect((screen.getByLabelText("Jumlah") as HTMLInputElement).value).toBe("2");
    expect(screen.queryByText(/Dipilih per/)).toBeNull();
  });

  it("a unit whose product cannot be written (more than 3 decimals) leaves the box empty and says the quantity is in the base unit", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("pemilik@contoh.test", "sandi123");
    const asli = a.katalogKasir.bind(a);
    vi.spyOn(a, "katalogKasir").mockImplementation(async (...p) => {
      const h = await asli(...p);
      return h.map((r) => (r.kode === "LEM-0001" && r.satuan === "dus" ? { ...r, isi: "0.0004" } : r));
    });
    await siap("", "/stok/penyesuaian", a);
    await pilihSatuan(u, "2*lem-0001", /^dus\b/);
    expect((screen.getByLabelText("Jumlah") as HTMLInputElement).value).toBe("");
    expect(screen.getByText("Jumlah ditulis dalam satuan dasar (kaleng)")).toBeTruthy();
    expect(screen.queryByText(/Dipilih per/)).toBeNull();           // nothing was converted: only the failure note
  });

  it("a lost answer survives leaving the screen: the banner and the pending adjustment are back, Kirim ulang replays under the same key, then a new adjustment is possible", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const asli = a.aksiSekali.bind(a);
    let putus = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      const j = await asli(ak, toko, kunci, muatan);
      if (ak === "sesuaikan_stok" && putus) throw new GalatTransport("Failed to fetch");
      return j;
    });
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "2" });
    await mintaDanSetujui(u);
    await screen.findByText(/Pengiriman belum pasti/);
    expect(await stok(a, "HPL-0001")).toBe(42);
    const kunci = aksiLog(a, "sesuaikan_stok")[0]!.kunci;
    // away to another screen and back
    await u.click(within(screen.getByRole("navigation")).getByRole("link", { name: "Stok opname" }));
    await u.click(await within(screen.getByRole("navigation")).findByRole("link", { name: "Penyesuaian stok" }));
    await screen.findByText(/Pengiriman belum pasti/);
    expect(screen.getByText(/Penyesuaian sebelumnya belum pasti: .* \(HPL-0001\), tambah 2 lembar\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Minta persetujuan" })).toBeNull();
    expect(nonaktif(screen.getByLabelText("Jumlah"))).toBe(true);
    expect(nonaktif(screen.getByLabelText("Alasan penyesuaian"))).toBe(true);
    putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    const hasil = await screen.findByRole("region", { name: "Hasil penyesuaian" });
    expect(hasil.textContent).toMatch(/\(HPL-0001\), tambah 2 lembar/);
    expect(aksiLog(a, "sesuaikan_stok").every((x) => x.kunci === kunci)).toBe(true);
    expect(await stok(a, "HPL-0001")).toBe(42);
    expect(Object.keys(sessionStorage).filter((k) => k.startsWith("niat:"))).toEqual([]);
    // a new adjustment starts clean, under a new key
    await u.click(within(hasil).getByRole("button", { name: "Penyesuaian baru" }));
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "1" });
    await mintaDanSetujui(u);
    await screen.findByRole("region", { name: "Hasil penyesuaian" });
    expect(await stok(a, "HPL-0001")).toBe(43);
    expect(aksiLog(a, "sesuaikan_stok").at(-1)!.kunci).not.toBe(kunci);
  });

  it("after a remount the frozen intent is also resolved by Periksa, which shows what was adjusted from the kept copy", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const asli = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      const j = await asli(ak, toko, kunci, muatan);
      if (ak === "sesuaikan_stok") throw new GalatTransport("Failed to fetch");
      return j;
    });
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "2" });
    await mintaDanSetujui(u);
    await screen.findByText(/Pengiriman belum pasti/);
    cleanup();                                       // the tab is left (the storage stays)
    await siap("", "/stok/penyesuaian", a);
    await screen.findByText(/Penyesuaian sebelumnya belum pasti: .* \(HPL-0001\), tambah 2 lembar\./);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    const hasil = await screen.findByRole("region", { name: "Hasil penyesuaian" });
    expect(hasil.textContent).toMatch(/\(HPL-0001\), tambah 2 lembar/);
    expect(await stok(a, "HPL-0001")).toBe(42);
    expect(Object.keys(sessionStorage).filter((k) => k.startsWith("niat:"))).toEqual([]);
  });

  it("an answer that is known (a refusal) leaves nothing to restore: coming back shows a clean form", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const asli = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "sesuaikan_stok") await asli(ak, toko, kunciBaru(), muatan);     // the approval used by another call first
      return asli(ak, toko, kunci, muatan);
    });
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "1" });
    await mintaDanSetujui(u);
    expect(await screen.findByText(PESAN_KODE.PERSETUJUAN_SUDAH_DIPAKAI!)).toBeTruthy();
    expect(Object.keys(sessionStorage).filter((k) => k.startsWith("niat:"))).toEqual([]);
    cleanup();
    await siap("", "/stok/penyesuaian", a);
    await screen.findByRole("textbox", { name: "Cari barang" });
    expect(screen.queryByText(/Pengiriman belum pasti/)).toBeNull();
  });

  it.each(["Rp", ".", "Rp."])("a cost box with no digit (%s) is refused on the device, never sent as 0", async (teks) => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "1", biaya: teks });
    await u.click(screen.getByRole("button", { name: "Minta persetujuan" }));
    expect(await screen.findByText("Biaya per satuan harus berupa angka rupiah")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    expect(a.log).toHaveLength(0);
  });

  it("a blank cost box (spaces) still means the last cost: biaya_satuan null", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "1", biaya: "   " });
    await mintaDanSetujui(u);
    await screen.findByRole("region", { name: "Hasil penyesuaian" });
    expect(aksiLog(a, "sesuaikan_stok")[0]!.muatan.biaya_satuan).toBeNull();
  });

  it("a quantity with two decimals (1,25) is refused on the device with the database's text, before any approval is asked", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await pilihBarang(u, "EDG-0022");
    await isi(u, { qty: "1,25" });
    await u.click(screen.getByRole("button", { name: "Minta persetujuan" }));
    expect(await screen.findByText(PESAN_KODE.QTY_PECAHAN_TIDAK_VALID!)).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    expect(a.log).toHaveLength(0);
    // one decimal is fine; the text for an unreadable quantity no longer promises 3 decimals
    await u.clear(screen.getByLabelText("Jumlah"));
    await u.type(screen.getByLabelText("Jumlah"), "1,2");
    await u.click(screen.getByRole("button", { name: "Minta persetujuan" }));
    expect(await screen.findByRole("dialog", { name: "Persetujuan" })).toBeTruthy();
  });

  it("the unreadable-quantity text names one decimal, not three", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test");
    await pilihBarang(u, "EDG-0022");
    await isi(u, { qty: "1,2345" });
    await u.click(screen.getByRole("button", { name: "Minta persetujuan" }));
    expect(await screen.findByText(/Jumlah harus lebih dari 0, paling banyak 1 angka di belakang koma/)).toBeTruthy();
  });

  it("a negative stock is shown as it is, but the refusal says 0 available, not a negative", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("pemilik@contoh.test", "sandi123");
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    const sk = await satuanDari(a, CV, "SKR-0430");
    const k = kunciBaru();
    const h = await a.aksiSekali("simpan_nota", CV, k, muatanTunai(sk, "3", 1));
    const ok = await a.aksiSekali("simpan_nota", CV, k, muatanTunai(sk, "3", (h.rincian as { total: number }).total));
    expect(ok.ok, JSON.stringify([ok.kode, ok.rincian])).toBe(true);
    expect(await stok(a, "SKR-0430")).toBe(-3);
    await siap("", "/stok/penyesuaian", a);
    await pilihBarang(u, "SKR-0430");
    expect(screen.getByTestId("stok-sekarang").textContent).toBe("-3");
    await isi(u, { arah: "kurang", qty: "1", alasan: "Hilang" });
    await u.click(screen.getByRole("button", { name: "Minta persetujuan" }));
    expect(await screen.findByText("Stok tidak cukup (tersedia 0 bungkus)")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
  });
});

describe("re-check fixes", () => {
  const simpanan = () => Object.keys(sessionStorage).filter((k) => k.startsWith("niat:"));
  const bagian = () => screen.getByRole("region", { name: "Form penyesuaian" });

  it("a sign-in-again answer after a lost first try freezes the intent: Masuk ulang and the banner show, the copy is kept, Periksa finds the ok, the stock moved once", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const asli = a.aksiSekali.bind(a);
    let n = 0;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "sesuaikan_stok") return asli(ak, toko, kunci, muatan);
      n++;
      if (n === 1) { await asli(ak, toko, kunci, muatan); throw new GalatTransport("Failed to fetch"); }   // arrived, the answer was lost
      throw new GalatTransport("expired", "unauthenticated", 401);                                      // then the session is gone
    });
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "2" });
    await mintaDanSetujui(u);
    await screen.findByText("Masuk ulang");
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Kirim ulang" })).toBeTruthy();
    expect(nonaktif(screen.getByLabelText("Jumlah"))).toBe(true);
    expect(screen.queryByRole("button", { name: "Minta persetujuan" })).toBeNull();
    expect(simpanan()).toHaveLength(1);
    expect(await stok(a, "HPL-0001")).toBe(42);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    const hasil = await screen.findByRole("region", { name: "Hasil penyesuaian" });
    expect(hasil.textContent).toMatch(/\(HPL-0001\), tambah 2 lembar/);
    expect(await stok(a, "HPL-0001")).toBe(42);
    expect(simpanan()).toEqual([]);
    expect(new Set(aksiLog(a, "sesuaikan_stok").map((x) => x.kunci)).size).toBe(1);
  });

  it("a KUNCI_SUDAH_DIPAKAI answer is an unknown outcome, not a refusal: the intent freezes, the copy stays, Periksa finds the ok", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const asli = a.aksiSekali.bind(a);
    let n = 0;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "sesuaikan_stok" || ++n > 1) return asli(ak, toko, kunci, muatan);
      await asli(ak, toko, kunci, muatan);                                       // the first request arrived ...
      return asli(ak, toko, kunci, { ...muatan, qty: "3" });                      // ... and the key now answers for another payload
    });
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "2" });
    await mintaDanSetujui(u);
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(nonaktif(screen.getByLabelText("Jumlah"))).toBe(true);
    expect(simpanan()).toHaveLength(1);
    expect(await stok(a, "HPL-0001")).toBe(42);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    const hasil = await screen.findByRole("region", { name: "Hasil penyesuaian" });
    expect(hasil.textContent).toMatch(/\(HPL-0001\), tambah 2 lembar/);
    expect(await stok(a, "HPL-0001")).toBe(42);
    expect(simpanan()).toEqual([]);
  });

  it("a restored frozen intent that never arrived cannot be dropped: Periksa says the same request is safe to send, Kirim ulang makes the adjustment once under the same key and frees the form", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const asli = a.aksiSekali.bind(a);
    let tolak401 = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "sesuaikan_stok" && tolak401) throw new GalatTransport("expired", "unauthenticated", 401);
      return asli(ak, toko, kunci, muatan);
    });
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "2" });
    await mintaDanSetujui(u);
    await screen.findByText("Masuk ulang");
    expect(await stok(a, "HPL-0001")).toBe(40);
    expect(simpanan()).toHaveLength(1);
    const kunciLama = (JSON.parse(sessionStorage.getItem(simpanan()[0]!)!) as { kunci: string }).kunci;
    cleanup();
    tolak401 = false;
    await siap("", "/stok/penyesuaian", a);
    await screen.findByText(/Pengiriman belum pasti/);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    await screen.findByText(/Belum tercatat di server. Aman dikirim ulang/);
    expect(screen.queryByRole("button", { name: "Batalkan permintaan ini" })).toBeNull();     // there is no way to drop it
    expect(simpanan()).toHaveLength(1);
    expect(screen.queryByRole("textbox", { name: "Cari barang" })).toBeNull();
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    const hasil = await screen.findByRole("region", { name: "Hasil penyesuaian" });
    expect(hasil.textContent).toMatch(/\(HPL-0001\), tambah 2 lembar/);
    expect(await stok(a, "HPL-0001")).toBe(42);                                              // once
    expect(simpanan()).toEqual([]);
    expect(aksiLog(a, "sesuaikan_stok").map((x) => x.kunci)).toEqual([kunciLama]);
    // the form is free afterwards, under a new key
    await u.click(screen.getByRole("button", { name: "Penyesuaian baru" }));
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "1" });
    await mintaDanSetujui(u);
    await screen.findByRole("region", { name: "Hasil penyesuaian" });
    expect(await stok(a, "HPL-0001")).toBe(43);
    expect(aksiLog(a, "sesuaikan_stok").at(-1)!.kunci).not.toBe(kunciLama);
  });

  it("a frozen request refused on Kirim ulang frees the form: no Batalkan button is needed", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const asli = a.aksiSekali.bind(a);
    let mode: "putus" | "pakai" | "biasa" = "putus";
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "sesuaikan_stok" && mode === "putus") throw new GalatTransport("expired", "unauthenticated", 401);
      if (ak === "sesuaikan_stok" && mode === "pakai") { mode = "biasa"; await asli(ak, toko, kunciBaru(), muatan); }   // its approval is used elsewhere first
      return asli(ak, toko, kunci, muatan);
    });
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "2" });
    await mintaDanSetujui(u);
    await screen.findByText(/Pengiriman belum pasti/);
    expect(screen.queryByRole("button", { name: "Batalkan permintaan ini" })).toBeNull();
    mode = "pakai";
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await waitFor(() => expect(nonaktif(screen.getByLabelText("Jumlah"))).toBe(false));
    expect(screen.queryByText(/Pengiriman belum pasti/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Batalkan permintaan ini" })).toBeNull();
    expect(await stok(a, "HPL-0001")).toBe(42);                                              // the one adjustment of the other request
  });

  it("Periksa and Kirim ulang never overlap: while a Periksa is on its way both are off, so a stale 'not on the server' cannot follow a resend that landed; the resend ends in one adjustment", async () => {
    pengaturanKirim.opsi = { jeda: [0, 0, 0], acak: () => 0 };
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const asli = a.aksiSekali.bind(a);
    let mode: "putus" | "tiba" | "biasa" = "putus";
    let tries = 0;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "sesuaikan_stok") tries++;
      if (ak !== "sesuaikan_stok" || mode === "biasa") return asli(ak, toko, kunci, muatan);
      if (mode === "tiba") { mode = "putus"; await asli(ak, toko, kunci, muatan); }   // arrives, its answer is lost
      throw new GalatTransport("Failed to fetch");
    });
    const D = tunda<void>();
    let tahan = false;
    const jaAsli = a.jawabanAksi.bind(a);
    vi.spyOn(a, "jawabanAksi").mockImplementation(async (t, k) => { const x = await jaAsli(t, k); if (tahan) await D.p; return x; });
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "2" });
    await mintaDanSetujui(u);
    await screen.findByText(/Pengiriman belum pasti/);
    expect(await stok(a, "HPL-0001")).toBe(40);
    // Periksa reads "nothing yet" and its answer is held
    tahan = true;
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    await waitFor(() => expect(nonaktif(screen.getByRole("button", { name: "Kirim ulang" }))).toBe(true));
    expect(nonaktif(screen.getByRole("button", { name: "Periksa" }))).toBe(true);
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));                      // a click on a disabled button does nothing
    expect(tries).toBe(4);                                                                   // the first send and its three resends: nothing more
    tahan = false;
    D.r();
    await screen.findByText(/Belum tercatat di server/);
    expect(screen.queryByRole("button", { name: "Batalkan permintaan ini" })).toBeNull();
    await waitFor(() => expect(nonaktif(screen.getByRole("button", { name: "Kirim ulang" }))).toBe(false));
    // the resend arrives but its answer is lost: still frozen, and still no way to drop it
    mode = "tiba";
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await waitFor(async () => expect(await stok(a, "HPL-0001")).toBe(42));
    await waitFor(() => expect(nonaktif(screen.getByRole("button", { name: "Kirim ulang" }))).toBe(false));
    expect(screen.queryByRole("button", { name: "Batalkan permintaan ini" })).toBeNull();
    expect(nonaktif(screen.getByLabelText("Jumlah"))).toBe(true);
    mode = "biasa";
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByRole("region", { name: "Hasil penyesuaian" });
    expect(await stok(a, "HPL-0001")).toBe(42);                                              // once
    expect(new Set(aksiLog(a, "sesuaikan_stok").map((x) => x.kunci)).size).toBe(1);
  }, 30_000);

  it("leaving and coming back while the first screen's resend is still waiting: the restored screen is busy (both buttons off) until the old send ends, then Kirim ulang gives the stored answer; the stock moved once", async () => {
    const G = tunda<void>();
    let tidurN = 0;
    pengaturanKirim.opsi = { jeda: [0, 0, 0], acak: () => 0, tidur: async () => { if (tidurN++ === 0) await G.p; } };
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const asli = a.aksiSekali.bind(a);
    let n = 0;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "sesuaikan_stok") return asli(ak, toko, kunci, muatan);
      if (++n === 1) throw new GalatTransport("Failed to fetch");      // the first try is lost; the loop then waits (G)
      return asli(ak, toko, kunci, muatan);
    });
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "2" });
    await mintaDanSetujui(u);
    await waitFor(() => expect(n).toBe(1));
    expect(simpanan()).toHaveLength(1);
    cleanup();                                                         // the cashier leaves the screen; the loop is still waiting
    await siap("", "/stok/penyesuaian", a);
    await screen.findByText(/Permintaan sebelumnya masih dikirim\. Tunggu sebentar\./);   // decision 281: busy says so
    expect(screen.queryByText(/Pengiriman belum pasti/)).toBeNull();
    expect(nonaktif(screen.getByRole("button", { name: "Kirim ulang" }))).toBe(true);
    expect(nonaktif(screen.getByRole("button", { name: "Periksa" }))).toBe(true);
    expect(screen.queryByRole("button", { name: "Batalkan permintaan ini" })).toBeNull();
    expect(await stok(a, "HPL-0001")).toBe(40);
    G.r();                                                             // the old screen's resend goes out now
    await waitFor(() => expect(n).toBe(2));
    await waitFor(async () => expect(await stok(a, "HPL-0001")).toBe(42));
    await waitFor(() => expect(nonaktif(screen.getByRole("button", { name: "Kirim ulang" }))).toBe(false));
    expect(screen.getByText(/Pengiriman belum pasti/)).toBeTruthy();                // the busy line is gone
    expect(screen.queryByText(/masih dikirim/)).toBeNull();
    expect(nonaktif(screen.getByRole("button", { name: "Periksa" }))).toBe(false);
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    const hasil = await screen.findByRole("region", { name: "Hasil penyesuaian" });
    expect(hasil.textContent).toMatch(/\(HPL-0001\), tambah 2 lembar/);
    expect(await stok(a, "HPL-0001")).toBe(42);                       // once
    expect(simpanan()).toEqual([]);
    expect(new Set(aksiLog(a, "sesuaikan_stok").map((x) => x.kunci)).size).toBe(1);
  }, 30_000);

  it("an item picked in a non-base unit without a quantity prefix empties the box and says the quantity is in the base unit; no conversion is claimed", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test");
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "2" });
    await u.click(screen.getByRole("button", { name: "Ganti barang" }));
    await pilihSatuan(u, "lem-0001", /^dus\b/);
    expect((screen.getByLabelText("Jumlah") as HTMLInputElement).value).toBe("");
    expect(screen.getByText("Jumlah ditulis dalam satuan dasar (kaleng)")).toBeTruthy();
    expect(screen.queryByText(/Dipilih per/)).toBeNull();
    expect(screen.queryByText(/jumlah diubah ke/)).toBeNull();
  });

  it("a refusal of a restored request still names the adjustment, until the form changes or an item is picked", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const asli = a.aksiSekali.bind(a);
    let mode: "putus" | "pakai" | "biasa" = "putus";
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "sesuaikan_stok" && mode === "putus") throw new GalatTransport("Failed to fetch");
      if (ak === "sesuaikan_stok" && mode === "pakai") { mode = "biasa"; await asli(ak, toko, kunciBaru(), muatan); }   // its approval is used elsewhere first
      return asli(ak, toko, kunci, muatan);
    });
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "2" });
    await mintaDanSetujui(u);
    await screen.findByText(/Pengiriman belum pasti/);
    cleanup();
    await siap("", "/stok/penyesuaian", a);
    await screen.findByText(/Penyesuaian sebelumnya belum pasti/);
    mode = "pakai";
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText(PESAN_KODE.PERSETUJUAN_SUDAH_DIPAKAI!)).toBeTruthy();
    await screen.findByRole("textbox", { name: "Cari barang" });
    expect(bagian().textContent).toMatch(/Penyesuaian yang ditolak: .* \(HPL-0001\), tambah 2 lembar\./);
    expect(bagian().textContent).not.toMatch(/Penyesuaian sebelumnya/);
    // picking an item ends the line, with the refusal
    await pilihBarang(u, "LEM-0001");
    expect(screen.queryByText(/Penyesuaian yang ditolak/)).toBeNull();
    expect(screen.queryByText(PESAN_KODE.PERSETUJUAN_SUDAH_DIPAKAI!)).toBeNull();
  });

  it("a refusal of a restored request: changing the form also ends the line", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const asli = a.aksiSekali.bind(a);
    let mode: "putus" | "pakai" | "biasa" = "putus";
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "sesuaikan_stok" && mode === "putus") throw new GalatTransport("Failed to fetch");
      if (ak === "sesuaikan_stok" && mode === "pakai") { mode = "biasa"; await asli(ak, toko, kunciBaru(), muatan); }
      return asli(ak, toko, kunci, muatan);
    });
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "2" });
    await mintaDanSetujui(u);
    await screen.findByText(/Pengiriman belum pasti/);
    cleanup();
    await siap("", "/stok/penyesuaian", a);
    await screen.findByText(/Penyesuaian sebelumnya belum pasti/);
    mode = "pakai";
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByText(/Penyesuaian yang ditolak/);
    await u.type(screen.getByLabelText("Alasan penyesuaian"), "x");
    expect(screen.queryByText(/Penyesuaian yang ditolak/)).toBeNull();
  });
});

// decision 281: no endless send; busy says so; an ok that lands while the screen is closed is shown on return
describe("a send that outlives its screen (decision 281)", () => {
  const simpanan = () => Object.keys(sessionStorage).filter((k) => k.startsWith("niat:"));

  it("a send that never settles ends after the time limits: the restored screen says it is still being sent, then offers Kirim ulang, which makes the adjustment once", async () => {
    pengaturanKirim.opsi = { jeda: [0, 0, 0], acak: () => 0, batasTry: 150 };
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const asli = a.aksiSekali.bind(a);
    let n = 0;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "sesuaikan_stok") return asli(ak, toko, kunci, muatan);
      if (++n <= 4) return new Promise(() => {});                        // the first send: no answer, no error
      return asli(ak, toko, kunci, muatan);
    });
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "2" });
    await mintaDanSetujui(u);
    await waitFor(() => expect(n).toBe(1));
    cleanup();                                                           // the cashier leaves; the old loop is still waiting
    await siap("", "/stok/penyesuaian", a);
    await screen.findByText("Permintaan sebelumnya masih dikirim. Tunggu sebentar.");
    expect(screen.queryByText(/Pengiriman belum pasti/)).toBeNull();
    expect(nonaktif(screen.getByRole("button", { name: "Kirim ulang" }))).toBe(true);
    expect(nonaktif(screen.getByRole("button", { name: "Periksa" }))).toBe(true);
    // leaving and returning while it is busy: the same
    cleanup();
    await siap("", "/stok/penyesuaian", a);
    await screen.findByText("Permintaan sebelumnya masih dikirim. Tunggu sebentar.");
    // the tries are given up one after the other: four of them, then the outcome is unknown, not busy
    await waitFor(() => expect(screen.queryByText(/masih dikirim/)).toBeNull(), { timeout: 3000 });
    expect(n).toBe(4);
    expect(screen.getByText(/Pengiriman belum pasti/).textContent).toMatch(/tidak ada koneksi atau jawaban tidak sampai/);
    expect(nonaktif(screen.getByRole("button", { name: "Kirim ulang" }))).toBe(false);
    expect(nonaktif(screen.getByRole("button", { name: "Periksa" }))).toBe(false);
    expect(await stok(a, "HPL-0001")).toBe(40);
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    const hasil = await screen.findByRole("region", { name: "Hasil penyesuaian" });
    expect(hasil.textContent).toMatch(/\(HPL-0001\), tambah 2 lembar/);
    expect(await stok(a, "HPL-0001")).toBe(42);
    expect(new Set(aksiLog(a, "sesuaikan_stok").map((x) => x.kunci)).size).toBe(1);
    expect(simpanan()).toEqual([]);
  }, 30_000);

  it("an ok that lands while the screen is closed is kept with the request and shown as the result when the screen is opened again, once", async () => {
    const G = tunda<void>();
    let t = 0;
    pengaturanKirim.opsi = { jeda: [0, 0, 0], acak: () => 0, tidur: async () => { if (t++ === 0) await G.p; } };
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const asli = a.aksiSekali.bind(a);
    let n = 0;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "sesuaikan_stok") return asli(ak, toko, kunci, muatan);
      if (++n === 1) throw new GalatTransport("Failed to fetch");       // the first try is lost; the loop waits (G)
      return asli(ak, toko, kunci, muatan);
    });
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "2" });
    await mintaDanSetujui(u);
    await waitFor(() => expect(n).toBe(1));
    cleanup();                                                           // the cashier is elsewhere
    G.r();                                                               // the resend goes out and the stock moves
    await waitFor(async () => expect(await stok(a, "HPL-0001")).toBe(42));
    await waitFor(() => {
      const k = simpanan();
      expect(k).toHaveLength(1);
      expect(JSON.parse(sessionStorage.getItem(k[0]!)!)).toMatchObject({ selesai: true, tampil: { kode: "HPL-0001", arah: "tambah", qty: "2" }, jawaban: { ok: true } });
    });
    await siap("", "/stok/penyesuaian", a);
    const hasil = await screen.findByRole("region", { name: "Hasil penyesuaian" });
    expect(hasil.textContent).toMatch(/Penyesuaian tercatat: .*\(HPL-0001\), tambah 2 lembar/);
    expect(screen.queryByText(/belum pasti/)).toBeNull();
    expect(screen.queryByText(/masih dikirim/)).toBeNull();
    expect(simpanan()).toEqual([]);                                      // dropped once shown
    expect(await stok(a, "HPL-0001")).toBe(42);                          // nothing was sent again
    expect(new Set(aksiLog(a, "sesuaikan_stok").map((x) => x.kunci)).size).toBe(1);
    expect(n).toBe(2);
    // a new adjustment is possible, and coming back later shows a clean form
    await u.click(screen.getByRole("button", { name: "Penyesuaian baru" }));
    await screen.findByRole("textbox", { name: "Cari barang" });
    cleanup();
    await siap("", "/stok/penyesuaian", a);
    await screen.findByRole("textbox", { name: "Cari barang" });
    expect(screen.queryByRole("region", { name: "Hasil penyesuaian" })).toBeNull();
  }, 30_000);

  it("with the screen open an ok is shown at once and nothing is kept", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "2" });
    await mintaDanSetujui(u);
    await screen.findByRole("region", { name: "Hasil penyesuaian" });
    expect(simpanan()).toEqual([]);
    expect(await stok(a, "HPL-0001")).toBe(42);
  });
});

// A screen that was left starts no write: an approval decided after the user went elsewhere must not send the adjustment
describe("a screen that was left starts no write", () => {
  it("the owner's decision lands after the screen was left: sesuaikan_stok is not sent, the stock is unchanged and no request is kept", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const asliPutus = a.putuskanPersetujuan.bind(a);
    const G = tunda<void>();
    let diputuskan = false;
    vi.spyOn(a, "putuskanPersetujuan").mockImplementation(async (m) => { const j = await asliPutus(m); diputuskan = true; await G.p; return j; });
    await pilihBarang(u, "HPL-0001");
    await isi(u, { qty: "2" });
    await mintaDanSetujui(u);                                            // the decision is on its way
    await waitFor(() => expect(diputuskan).toBe(true));
    await u.click(within(screen.getByRole("navigation")).getByRole("link", { name: "Stok opname" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull());
    G.r();
    await new Promise((r) => setTimeout(r, 400));
    expect(aksiLog(a, "sesuaikan_stok")).toHaveLength(0);
    expect(await stok(a, "HPL-0001")).toBe(40);
    expect(Object.keys(sessionStorage).filter((k) => k.startsWith("niat:"))).toEqual([]);
    // coming back shows a clean form, not a result nobody saw
    await u.click(await within(screen.getByRole("navigation")).findByRole("link", { name: "Penyesuaian stok" }));
    await screen.findByRole("textbox", { name: "Cari barang" });
    expect(screen.queryByRole("region", { name: "Hasil penyesuaian" })).toBeNull();
    expect(screen.queryByText(/belum pasti/)).toBeNull();
  }, 30000);
});
