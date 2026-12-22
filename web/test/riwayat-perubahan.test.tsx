// Riwayat perubahan (owner only, display only): rows newest first with the changed fields "lama → baru", the Jenis filter
// and its table lists, paging without duplicates, who sees the menu, odd JSON shapes and that nothing is written.
// Every name and number is invented. The fake's audit rows come from catatAudit (fake only) and from its own actions.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { JENIS_AUDIT, nilaiTeks, ringkasPerubahan, rincianLengkap, SEMUA_TABEL } from "../src/data/log-audit.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";

const MASUK_PEMILIK = "pemilik@contoh.test";
const PEMILIK = "uid-pemilik-1";
const KASIR = "uid-kasir-1";
const dasar = (menit: number) => new Date(SEKARANG.getTime() - menit * 60_000).toISOString();

async function siap(email: string, sebelum?: (a: AdapterPalsu) => void | Promise<void>, jalur = "/riwayat-perubahan") {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk(email, "sandi123");
  await sebelum?.(a);
  render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  // the screen's default range is the device's today; the fake's clock is fixed, so pick its day
  if (jalur === "/riwayat-perubahan" && email === MASUK_PEMILIK) {
    for (const nama of ["Dari", "Sampai"]) fireEvent.change(await screen.findByLabelText(nama), { target: { value: "2026-12-07" } });
  }
  return a;
}

const barangLama = { id: "b1", kode: "LEM-0001", nama: "Lem Kuning", aktif: true, stok_minimum: "5", dibuat_pada: dasar(9000), diubah_pada: dasar(9000), diubah_oleh: PEMILIK };
function sebelumBarang(a: AdapterPalsu) {
  a.catatAudit({ waktu: dasar(60), uid: PEMILIK, aksi: "simpan_barang", tabel: "barang", rekamanId: "b1", tokoId: CV, sebelum: barangLama, sesudah: { ...barangLama, nama: "Lem Kuning Super", stok_minimum: "8", diubah_pada: dasar(60) } });
  a.catatAudit({ waktu: dasar(30), uid: PEMILIK, aksi: "ubah_harga", tabel: "harga", rekamanId: "r1", tokoId: CV, sebelum: null, sesudah: { barang: "LEM-0001", tingkat: "eceran", harga: 35000 } });
  a.catatAudit({ waktu: dasar(20), uid: KASIR, aksi: "simpan_pelanggan", tabel: "pelanggan", rekamanId: "p1", tokoId: null, sebelum: { kode: "PLG-0002", nama: "Pak Contoh", alamat: "Jl. A" }, sesudah: { kode: "PLG-0002", nama: "Pak Contoh", alamat: "Jl. B", terima_komisi: true } });
}
const tabel = () => screen.findByRole("table", { name: "Riwayat perubahan" });
const barisData = async () => within(await tabel()).getAllByRole("row").slice(1);
const jenisPilih = () => screen.getByRole("combobox", { name: "Jenis" });

/** Holds every logAudit read of the fake until the test lets it go, so answers can land in any order. */
interface Tertahan { args: Parameters<AdapterPalsu["logAudit"]>; lepas: () => void }
function tahan(a: AdapterPalsu) {
  const asli = a.logAudit.bind(a);
  const menunggu: Tertahan[] = [];
  vi.spyOn(a, "logAudit").mockImplementation((...args) => new Promise((ok, gagal) => {
    menunggu.push({ args, lepas: () => { void asli(...args).then(ok, gagal); } });
  }));
  return menunggu;
}
async function lepas(m: Tertahan) {
  await act(async () => { m.lepas(); await new Promise((r) => setTimeout(r, 5)); });
}
async function lepasSemua(menunggu: Tertahan[]) {
  await waitFor(() => expect(menunggu.length).toBeGreaterThan(0));
  while (menunggu.length) await lepas(menunggu.shift()!);
}

describe("Riwayat perubahan", () => {
  it("shows the rows newest first with time, user and the changed field as lama -> baru", async () => {
    await siap(MASUK_PEMILIK, sebelumBarang);
    await tabel();
    await waitFor(async () => expect((await barisData()).length).toBe(3));
    const b = await barisData();
    expect(b[0]!.textContent).toContain("Simpan pelanggan");
    expect(b[1]!.textContent).toContain("Ubah harga");
    expect(b[2]!.textContent).toContain("Simpan barang");
    // time in WIB with seconds, the owner's name (known from the approvers read), the uid of a cashier
    expect(b[2]!.textContent).toContain("07 Des 2026 09:00:00");
    await waitFor(async () => expect((await barisData())[2]!.textContent).toContain("Pemilik Contoh"));
    expect(b[0]!.textContent).toContain("Sari Kasir");          // a plain cashier is named too (NamaAnggota), not shown as an account id
    expect(b[0]!.textContent).not.toContain(KASIR);
    // only the changed fields, technical ones hidden, booleans as ya/tidak, null as "-"
    expect(b[2]!.textContent).toContain("Nama: Lem Kuning → Lem Kuning Super");
    expect(b[2]!.textContent).toContain("Stok minimum: 5 → 8");
    expect(b[2]!.textContent).not.toContain("Aktif");
    expect(b[2]!.textContent).not.toContain("diubah_pada");
    expect(b[0]!.textContent).toContain("Alamat: Jl. A → Jl. B");
    expect(b[0]!.textContent).toContain("Tukang komisi tetap: - → ya");
    expect(b[0]!.textContent).toContain("(semua toko)");
    expect(b[2]!.textContent).not.toContain("(semua toko)");
    expect(b[2]!.textContent).toContain("Barang LEM-0001");
  });

  it("shows the new price of a price change", async () => {
    await siap(MASUK_PEMILIK, sebelumBarang);
    const b = (await within(await tabel()).findByText("Ubah harga")).closest("tr")!;
    expect(b.textContent).toContain("Harga: 35000");
    expect(b.textContent).toContain("Tingkat harga: eceran");
  });

  it("records the fake's own sale and cash-in as audit rows", async () => {
    await siap(MASUK_PEMILIK, async (a) => {
      await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
      await a.aksiSekali("catat_kas_masuk", CV, kunciBaru(), { versi: 1, jumlah: 25_000, catatan: "uji" });
      const s = await satuanDari(a, CV, "LEM-0001", "kaleng");
      const kunci = kunciBaru();
      const j1 = await a.aksiSekali("simpan_nota", CV, kunci, muatanTunai(s, "1", 1, {}));
      const total = (j1.rincian as { total: number }).total;
      const m = muatanTunai(s, "1", total, {});
      const j = await a.aksiSekali("simpan_nota", CV, kunci, m);
      expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    });
    const t = await tabel();
    expect(await within(t).findByText("Kas masuk")).toBeTruthy();
    expect(within(t).getByText("Buka sesi kas")).toBeTruthy();
    expect(within(t).getByText("Simpan nota").closest("tr")!.textContent).toContain("Nota INV-261207-001");
  });

  it("sends the table list of the Jenis choice and narrows the rows", async () => {
    const a = await siap(MASUK_PEMILIK, sebelumBarang);
    const mata = vi.spyOn(a, "logAudit");
    const u = userEvent.setup();
    await waitFor(async () => expect((await barisData()).length).toBe(3));
    await u.selectOptions(screen.getByRole("combobox", { name: "Jenis" }), "Pelanggan");
    await waitFor(async () => expect((await barisData()).length).toBe(1));
    const terakhir = mata.mock.calls.at(-1)!;
    expect(terakhir[3]).toEqual(["pelanggan", "syarat_pelanggan_toko", "proyek"]);
    expect(terakhir[4]).toBe(200);
    expect(terakhir[5]).toBe(0);
    await u.selectOptions(screen.getByRole("combobox", { name: "Jenis" }), "Semua");
    await waitFor(async () => expect((await barisData()).length).toBe(3));
    expect([...mata.mock.calls.at(-1)![3]].sort()).toEqual([...SEMUA_TABEL].sort());
    // the user filter is client side, built from the loaded rows
    await u.selectOptions(screen.getByRole("combobox", { name: "Pengguna (dari baris yang dimuat)" }), "Pemilik Contoh");
    expect((await barisData()).length).toBe(2);
  });

  it("appends the next page with Muat lagi, without duplicates", async () => {
    const a = await siap(MASUK_PEMILIK, (x) => {
      for (let i = 0; i < 250; i++) {
        x.catatAudit({ waktu: dasar(1 + i * 0.01), uid: PEMILIK, aksi: "ubah_harga", tabel: "harga", rekamanId: `r${i}`, tokoId: CV, sebelum: null, sesudah: { harga: 1000 + i } });
      }
    });
    const mata = vi.spyOn(a, "logAudit");
    const u = userEvent.setup();
    await waitFor(async () => expect((await barisData()).length).toBe(200));
    await u.click(screen.getByRole("button", { name: "Muat lagi" }));
    await waitFor(async () => expect((await barisData()).length).toBe(250));
    expect(mata.mock.calls.at(-1)![5]).toBe(200);
    const harga = (await barisData()).map((r) => r.textContent!.match(/Harga: (\d+)/)![1]);
    expect(new Set(harga).size).toBe(250);
    expect(screen.queryByRole("button", { name: "Muat lagi" })).toBeNull();
  });

  it("appends the next page without a duplicate or a lost row when a row arrived between the pages", async () => {
    const a = await siap(MASUK_PEMILIK, (x) => {
      for (let i = 0; i < 250; i++) {
        x.catatAudit({ waktu: dasar(1 + i * 0.01), uid: PEMILIK, aksi: "ubah_harga", tabel: "harga", rekamanId: `r${i}`, tokoId: CV, sebelum: null, sesudah: { harga: 1000 + i } });
      }
    });
    const u = userEvent.setup();
    await waitFor(async () => expect((await barisData()).length).toBe(200));
    // a newer row arrives after page 1: every older row shifts one place, so page 2 starts with the last row of page 1
    a.catatAudit({ waktu: dasar(0.5), uid: PEMILIK, aksi: "ubah_harga", tabel: "harga", rekamanId: "baru", tokoId: CV, sebelum: null, sesudah: { harga: 999_999 } });
    const mata = vi.spyOn(a, "logAudit");
    await u.click(screen.getByRole("button", { name: "Muat lagi" }));
    await waitFor(() => expect(mata).toHaveBeenCalled());
    await waitFor(async () => expect((await barisData()).length).toBe(250));
    const harga = (await barisData()).map((r) => Number(r.textContent!.match(/Harga: (\d+)/)![1]));
    expect(new Set(harga).size).toBe(250);                       // no duplicate
    for (let i = 0; i < 250; i++) expect(harga).toContain(1000 + i);   // no row of the 250 lost
    expect(screen.queryByRole("button", { name: "Muat lagi" })).toBeNull();
  });

  it("applies only the newest first-page read: an older, slower answer landing late is dropped", async () => {
    let menunggu: Tertahan[] = [];
    await siap(MASUK_PEMILIK, (x) => { sebelumBarang(x); menunggu = tahan(x); });
    await lepasSemua(menunggu);
    await waitFor(async () => expect((await barisData()).length).toBe(3));
    const u = userEvent.setup();
    await u.selectOptions(jenisPilih(), "Pelanggan");            // older read, held
    await u.selectOptions(jenisPilih(), "Barang dan harga");     // newer read, held
    expect(menunggu.length).toBe(2);
    const [lama, baru] = menunggu.splice(0) as [Tertahan, Tertahan];
    expect(lama.args[3]).toEqual(["pelanggan", "syarat_pelanggan_toko", "proyek"]);
    await lepas(baru);
    await waitFor(async () => expect((await barisData()).length).toBe(2));
    await lepas(lama);                                           // the older answer lands last
    const t = await tabel();
    expect((await barisData()).length).toBe(2);
    expect(t.textContent).toContain("Simpan barang");
    expect(t.textContent).toContain("Ubah harga");
    expect(t.textContent).not.toContain("Simpan pelanggan");
  });

  it("drops a Muat lagi answer when the filter changed meanwhile (no mixed or overwritten list)", async () => {
    let menunggu: Tertahan[] = [];
    await siap(MASUK_PEMILIK, (x) => {
      for (let i = 0; i < 250; i++) {
        x.catatAudit({ waktu: dasar(1 + i * 0.01), uid: PEMILIK, aksi: "ubah_harga", tabel: "harga", rekamanId: `r${i}`, tokoId: CV, sebelum: null, sesudah: { harga: 1000 + i } });
      }
      x.catatAudit({ waktu: dasar(0.5), uid: PEMILIK, aksi: "simpan_pelanggan", tabel: "pelanggan", rekamanId: "p1", tokoId: CV, sebelum: null, sesudah: { kode: "PLG-0009", nama: "Bu Uji" } });
      menunggu = tahan(x);
    });
    await lepasSemua(menunggu);
    await waitFor(async () => expect((await barisData()).length).toBe(200));
    const u = userEvent.setup();
    await u.click(screen.getByRole("button", { name: "Muat lagi" }));     // page 2 of "Semua", held
    await u.selectOptions(jenisPilih(), "Pelanggan");                   // new filter, its first page held
    expect(menunggu.length).toBe(2);
    const [lagi, pertama] = menunggu.splice(0) as [Tertahan, Tertahan];
    expect(lagi.args[5]).toBe(200);
    await lepas(pertama);
    await waitFor(async () => expect((await barisData()).length).toBe(1));
    await lepas(lagi);                                           // the old page 2 lands after the new first page
    const b = await barisData();
    expect(b.length).toBe(1);
    expect(b[0]!.textContent).toContain("Simpan pelanggan");
    expect(screen.queryByRole("button", { name: "Muat lagi" })).toBeNull();
  });

  it("sends no read and shows a message for an empty date, and the order of the dates", async () => {
    const a = await siap(MASUK_PEMILIK, sebelumBarang);
    await waitFor(async () => expect((await barisData()).length).toBe(3));
    const mata = vi.spyOn(a, "logAudit");
    mata.mockClear();
    fireEvent.change(screen.getByLabelText("Dari"), { target: { value: "" } });
    expect(await screen.findByText("Isi tanggal Dari dan Sampai")).toBeTruthy();
    expect(screen.queryByText("Tidak ada koneksi")).toBeNull();
    expect(screen.queryByText("Tidak ada perubahan pada rentang ini")).toBeNull();
    fireEvent.change(screen.getByLabelText("Dari"), { target: { value: "2026-12-09" } });
    expect(await screen.findByText("Tanggal Dari harus sebelum atau sama dengan Sampai")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Sampai"), { target: { value: "" } });
    expect(await screen.findByText("Isi tanggal Dari dan Sampai")).toBeTruthy();
    expect(mata).not.toHaveBeenCalled();
    expect(screen.queryByText("Tidak ada koneksi")).toBeNull();
    // a good range reads again and clears the message
    fireEvent.change(screen.getByLabelText("Dari"), { target: { value: "2026-12-07" } });
    fireEvent.change(screen.getByLabelText("Sampai"), { target: { value: "2026-12-07" } });
    await waitFor(async () => expect((await barisData()).length).toBe(3));
    expect(mata).toHaveBeenCalled();
    expect(screen.queryByText("Isi tanggal Dari dan Sampai")).toBeNull();
  });

  it("drops a read that is still pending when the dates become invalid", async () => {
    let menunggu: Tertahan[] = [];
    await siap(MASUK_PEMILIK, (x) => { sebelumBarang(x); menunggu = tahan(x); });
    await lepasSemua(menunggu);
    await waitFor(async () => expect((await barisData()).length).toBe(3));
    await userEvent.setup().click(screen.getByRole("button", { name: "Muat ulang" }));
    expect(menunggu.length).toBe(1);
    fireEvent.change(screen.getByLabelText("Dari"), { target: { value: "" } });
    await screen.findByText("Isi tanggal Dari dan Sampai");
    await lepas(menunggu.shift()!);
    expect(screen.queryByRole("table", { name: "Riwayat perubahan" })?.querySelectorAll("tbody tr").length ?? 0).toBe(0);
    expect(screen.getByText("Isi tanggal Dari dan Sampai")).toBeTruthy();
  });

  it("names the user filter as working on the loaded rows and says so when no loaded row matches but more pages exist", async () => {
    await siap(MASUK_PEMILIK, (x) => {
      // 200 newer price rows of the owner fill page 1 of "Semua"; 205 older customer rows of the cashier are behind them
      for (let i = 0; i < 200; i++) {
        x.catatAudit({ waktu: dasar(1 + i * 0.01), uid: PEMILIK, aksi: "ubah_harga", tabel: "harga", rekamanId: `r${i}`, tokoId: CV, sebelum: null, sesudah: { harga: 1000 + i } });
      }
      for (let i = 0; i < 205; i++) {
        x.catatAudit({ waktu: dasar(30 + i * 0.01), uid: KASIR, aksi: "simpan_pelanggan", tabel: "pelanggan", rekamanId: `p${i}`, tokoId: CV, sebelum: null, sesudah: { kode: `PLG-${i}`, nama: "Bu Uji" } });
      }
    });
    const u = userEvent.setup();
    await waitFor(async () => expect((await barisData()).length).toBe(200));
    const nama = "Pengguna (dari baris yang dimuat)";
    expect(screen.getByText(nama)).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Pengguna" })).toBeNull();
    // only the loaded rows are known: the cashier, whose rows are not loaded yet, is not offered
    expect([...within(screen.getByRole("combobox", { name: nama })).getAllByRole("option")].map((o) => o.getAttribute("value"))).toEqual(["", PEMILIK]);
    await u.selectOptions(screen.getByRole("combobox", { name: nama }), PEMILIK);
    expect((await barisData()).length).toBe(200);
    // another Jenis loads 200 rows, none of the chosen user, and 5 more are on the next page
    await u.selectOptions(jenisPilih(), "Pelanggan");
    expect(await screen.findByText("Belum ada pada baris yang dimuat. Tekan Muat lagi.")).toBeTruthy();
    expect(screen.queryByText("Tidak ada perubahan pada rentang ini")).toBeNull();
    expect((await barisData()).length).toBe(0);
    // the chosen user stays an option while no loaded row has him
    expect(screen.getByRole("combobox", { name: nama })).toHaveProperty("value", PEMILIK);
    // the last page: nothing more to load, so now the plain empty text is true
    await u.click(screen.getByRole("button", { name: "Muat lagi" }));
    expect(await screen.findByText("Tidak ada perubahan pada rentang ini")).toBeTruthy();
    expect(screen.queryByText("Belum ada pada baris yang dimuat. Tekan Muat lagi.")).toBeNull();
  });

  it("does not show a row of the other store", async () => {
    await siap(MASUK_PEMILIK, (a) => {
      sebelumBarang(a);
      a.catatAudit({ waktu: dasar(10), uid: PEMILIK, aksi: "ubah_harga", tabel: "harga", rekamanId: "t2", tokoId: TOKO2, sebelum: null, sesudah: { barang: "CAT-0005", tingkat: "eceran", harga: 77777 } });
    });
    await waitFor(async () => expect((await barisData()).length).toBe(3));
    const t = await tabel();
    expect(t.textContent).not.toContain("77777");
    expect(t.textContent).not.toContain("CAT-0005");
    // a row of no store (shared data) still shows, as before
    expect(t.textContent).toContain("(semua toko)");
  });

  it("keeps an edit past character 119 and shows the whole value under Rincian", async () => {
    const panjang = `${"x".repeat(130)}A`;
    await siap(MASUK_PEMILIK, (a) => {
      a.catatAudit({ waktu: dasar(5), uid: PEMILIK, aksi: "simpan_toko", tabel: "toko", rekamanId: "t1", tokoId: CV, sebelum: { pesan_nota: panjang }, sesudah: { pesan_nota: `${"x".repeat(130)}B` } });
    });
    const u = userEvent.setup();
    const baris = (await within(await tabel()).findByText("Simpan toko")).closest("tr")!;
    expect(baris.textContent).not.toContain("Tidak ada kolom yang berubah");
    expect(baris.textContent).toContain("pesan_nota");
    await u.click(within(baris).getByRole("button", { name: "Rincian" }));
    const r = within(baris).getByRole("table", { name: "Rincian perubahan" });
    expect(r.textContent).toContain(panjang);
    expect(r.textContent).toContain(`${"x".repeat(130)}B`);
  });

  it("shows the empty state", async () => {
    await siap(MASUK_PEMILIK);
    expect(await screen.findByText("Tidak ada perubahan pada rentang ini")).toBeTruthy();
  });

  it("shows the whole row of both sides under Rincian", async () => {
    await siap(MASUK_PEMILIK, sebelumBarang);
    const u = userEvent.setup();
    const baris = (await within(await tabel()).findByText("Simpan barang")).closest("tr")!;
    await u.click(within(baris).getByRole("button", { name: "Rincian" }));
    const r = within(baris).getByRole("table", { name: "Rincian perubahan" });
    expect(within(r).getByText("diubah_oleh")).toBeTruthy();
    expect(within(r).getByText("aktif")).toBeTruthy();
  });

  it("hides the menu entry from a cashier and refuses the URL", async () => {
    await siap("kasir@contoh.test", sebelumBarang, "/kasir");
    await screen.findByRole("textbox", { name: "Cari barang" });
    expect(screen.queryByRole("link", { name: "Riwayat perubahan" })).toBeNull();
  });

  it("refuses a cashier who opens the URL", async () => {
    await siap("kasir@contoh.test", sebelumBarang);
    expect(await screen.findByText("Peran Anda tidak boleh membuka ini")).toBeTruthy();
    expect(screen.queryByText("Simpan barang")).toBeNull();
  });

  it("gives the owner the menu entry", async () => {
    await siap(MASUK_PEMILIK, undefined, "/kasir");
    expect(await screen.findByRole("link", { name: "Riwayat perubahan" })).toBeTruthy();
  });

  it("does not crash on an odd JSON shape", async () => {
    await siap(MASUK_PEMILIK, (a) => {
      const k = { tokoId: CV, uid: PEMILIK, tabel: "barang", rekamanId: "x" };
      a.catatAudit({ ...k, waktu: dasar(5), aksi: "simpan_barang", sebelum: "teks biasa", sesudah: ["a", 1] });
      a.catatAudit({ ...k, waktu: dasar(4), aksi: "aksi_baru_tanpa_label", sebelum: { nama: { dalam: [1, { b: null }] }, aktif: true }, sesudah: { nama: "x", aktif: false } });
      a.catatAudit({ ...k, waktu: dasar(3), aksi: "simpan_barang", sebelum: null, sesudah: null });
      a.catatAudit({ ...k, waktu: dasar(2), aksi: "simpan_barang", sebelum: 42, sesudah: '{"kode":"X-1","nama":"Bahan Uji"}' });
    });
    const u = userEvent.setup();
    const t = await tabel();
    await waitFor(async () => expect((await barisData()).length).toBe(4));
    expect(within(t).getByText("aksi_baru_tanpa_label")).toBeTruthy();
    expect(t.textContent).toContain('Nama: {"dalam":[1,{"b":null}]} → x');
    expect(t.textContent).toContain("Aktif: ya → tidak");
    for (const tombol of within(t).getAllByRole("button", { name: "Rincian" })) await u.click(tombol);
    expect(within(t).getAllByRole("table", { name: "Rincian perubahan" }).length).toBe(4);
  });

  it("writes nothing: the fake's action log does not change by using the screen", async () => {
    const a = await siap(MASUK_PEMILIK, sebelumBarang);
    const u = userEvent.setup();
    const sebelum = a.log.length;
    await waitFor(async () => expect((await barisData()).length).toBe(3));
    await u.click(screen.getAllByRole("button", { name: "Rincian" })[0]!);
    await u.selectOptions(screen.getByRole("combobox", { name: "Jenis" }), "Kas");
    await u.click(screen.getByRole("button", { name: "Muat ulang" }));
    expect(a.log.length).toBe(sebelum);
    expect(screen.queryByRole("button", { name: /Kembalikan|Simpan|Hapus/ })).toBeNull();
  });
});

describe("log-audit helpers", () => {
  it("covers each table once and reads shapes safely", () => {
    expect(new Set(SEMUA_TABEL).size).toBe(SEMUA_TABEL.length);
    expect(JENIS_AUDIT.length).toBe(11);   // [rev 3.51] + Gaji karyawan
    expect(nilaiTeks(null)).toBe("-");
    expect(nilaiTeks(true)).toBe("ya");
    expect(nilaiTeks(false)).toBe("tidak");
    expect(ringkasPerubahan("nota", null, { nomor: "INV-1", total: 5 }).jenis).toBe("ringkas");
    expect(ringkasPerubahan("barang", null, { kode: "A", id: "z", dibuat_pada: "t" }).baris.map((x) => x.kolom)).toEqual(["kode"]);
    expect(ringkasPerubahan("barang", null, null).jenis).toBe("kosong");
  });

  it("compares raw values: an edit past the display cut still counts as a change, and key order does not", () => {
    const lama = "x".repeat(130);
    const p = ringkasPerubahan("toko", { pesan_nota: `${lama}A`, alamat: "Jl. A" }, { pesan_nota: `${lama}B`, alamat: "Jl. A" });
    expect(p.baris.map((r) => r.kolom)).toEqual(["pesan_nota"]);
    expect(p.baris[0]!.lama!.length).toBeLessThan(130);                 // the short view is still cut
    expect(ringkasPerubahan("toko", { catatan: { a: 1, b: [1, 2] } }, { catatan: { b: [1, 2], a: 1 } }).baris).toEqual([]);
    expect(ringkasPerubahan("toko", { catatan: { a: 1, b: "x".repeat(200) + "1" } }, { catatan: { a: 1, b: "x".repeat(200) + "2" } }).baris.length).toBe(1);
    // raw values, not their display text: empty to "-", true to "ya" and 5 to "5" are changes; missing equals null
    expect(ringkasPerubahan("pelanggan", { alamat: null, nama: "A" }, { alamat: "-", nama: "A" }).baris.map((x) => x.kolom)).toEqual(["alamat"]);
    expect(ringkasPerubahan("barang", { aktif: true, isi: 5 }, { aktif: "ya", isi: "5" }).baris.map((x) => x.kolom)).toEqual(["aktif", "isi"]);
    expect(ringkasPerubahan("barang", { nama: "A" }, { nama: "A", catatan: null }).baris).toEqual([]);
    const r = rincianLengkap({ pesan_nota: `${lama}A` }, { pesan_nota: `${lama}B` });
    expect(r).toEqual([{ kolom: "pesan_nota", sebelum: `${lama}A`, sesudah: `${lama}B` }]);   // Rincian is whole
    expect(rincianLengkap(`${lama}A`, null)[0]!.sebelum).toBe(`${lama}A`);
  });
});

// SQL has no way to hand the list of audited tables to the screen, so this test reads the migrations: a table that an
// action starts to write to log_audit must be put in a Jenis group, or it would silently vanish from "Semua".
describe("the list of audited tables", () => {
  const DIR = join(import.meta.dirname, "..", "..", "db", "migrations");

  /** The text with SQL comments blanked (strings kept, so "--" inside a string is not a comment). */
  function tanpaKomentar(t: string): string {
    let h = "";
    for (let i = 0; i < t.length; i++) {
      const c = t[i]!;
      if (c === "'") {
        let j = i + 1;
        while (j < t.length && !(t[j] === "'" && t[j + 1] !== "'")) j += t[j] === "'" ? 2 : 1;
        h += t.slice(i, j + 1);
        i = j;
      } else if (c === "-" && t[i + 1] === "-") {
        while (i < t.length && t[i] !== "\n") i++;
        h += "\n";
      } else if (c === "/" && t[i + 1] === "*") {
        const j = t.indexOf("*/", i + 2);
        h += " ";
        i = j < 0 ? t.length : j + 1;
      } else h += c;
    }
    return h;
  }

  /** The arguments of the call whose "(" is at `buka`: split at the commas of depth 0, outside strings. */
  function argumen(t: string, buka: number): string[] {
    const hasil: string[] = [];
    let dalam = 0, awal = buka + 1;
    for (let i = buka; i < t.length; i++) {
      const c = t[i]!;
      if (c === "'") { i++; while (i < t.length && !(t[i] === "'" && t[i + 1] !== "'")) i += t[i] === "'" ? 2 : 1; continue; }
      if (c === "(") dalam++;
      else if (c === ")") { dalam--; if (dalam === 0) { hasil.push(t.slice(awal, i)); return hasil; } }
      else if (c === "," && dalam === 1) { hasil.push(t.slice(awal, i)); awal = i + 1; }
    }
    throw new Error("a _audit( call is not closed");
  }

  function panggilan() {
    const tabel: { berkas: string; tabel: string }[] = [];
    const tidakTerbaca: string[] = [];
    const lain: string[] = [];
    for (const berkas of readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort()) {
      const t = tanpaKomentar(readFileSync(join(DIR, berkas), "utf8"));
      for (const m of t.matchAll(/(?<![A-Za-z0-9_])_audit\s*\(/g)) {
        const sebelum = t.slice(Math.max(0, m.index - 20), m.index);
        if (/PERFORM\s+$/i.test(sebelum)) {
          const a = argumen(t, m.index + m[0].length - 1);
          const lit = /^'([a-z_][a-z0-9_]*)'$/.exec((a[2] ?? "").trim());
          if (lit) tabel.push({ berkas, tabel: lit[1]! });
          else tidakTerbaca.push(`${berkas}: ${t.slice(m.index, m.index + 80).replace(/\s+/g, " ")}`);
        } else if (!/FUNCTION\s+$/i.test(sebelum) && !/'$/.test(sebelum)) lain.push(`${berkas}: ${t.slice(m.index - 20, m.index + 40).replace(/\s+/g, " ")}`);
      }
    }
    return { tabel, tidakTerbaca, lain };
  }

  it("reads every _audit call (extraction is not allowed to skip one)", () => {
    const { tabel, tidakTerbaca, lain } = panggilan();
    expect(tidakTerbaca, "a call whose third argument is not a plain string literal").toEqual([]);
    expect(lain, "a use of _audit that is neither PERFORM, its definition nor the list in 0990").toEqual([]);
    expect(tabel.length).toBeGreaterThan(50);
  });

  it("has every audited table in SEMUA_TABEL and in exactly one Jenis group", () => {
    const dipakai = [...new Set(panggilan().tabel.map((x) => x.tabel))].sort();
    expect(dipakai.length).toBeGreaterThan(20);
    for (const nama of dipakai) {
      expect(SEMUA_TABEL, `${nama} is audited in db/migrations but not in SEMUA_TABEL`).toContain(nama);
      const grup = JENIS_AUDIT.filter((j) => j.tabel.includes(nama)).map((j) => j.kode);
      expect(grup.length, `${nama} must be in exactly one Jenis group, found ${JSON.stringify(grup)}`).toBe(1);
    }
  });
});
