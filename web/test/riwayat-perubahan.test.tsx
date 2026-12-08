// Riwayat perubahan (owner only, display only): rows newest first with the changed fields "lama → baru", the Jenis filter
// and its table lists, paging without duplicates, who sees the menu, odd JSON shapes and that nothing is written.
// Every name and number is invented. The fake's audit rows come from catatAudit (fake only) and from its own actions.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { JENIS_AUDIT, nilaiTeks, ringkasPerubahan, SEMUA_TABEL } from "../src/data/log-audit.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, muatanTunai, satuanDari } from "./bantu.ts";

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
    expect(b[0]!.textContent).toContain(KASIR);
    // only the changed fields, technical ones hidden, booleans as ya/tidak, null as "-"
    expect(b[2]!.textContent).toContain("Nama: Lem Kuning → Lem Kuning Super");
    expect(b[2]!.textContent).toContain("Stok minimum: 5 → 8");
    expect(b[2]!.textContent).not.toContain("Aktif");
    expect(b[2]!.textContent).not.toContain("diubah_pada");
    expect(b[0]!.textContent).toContain("Alamat: Jl. A → Jl. B");
    expect(b[0]!.textContent).toContain("Terima komisi: - → ya");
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
    expect(terakhir[3]).toEqual(["pelanggan", "syarat_pelanggan_toko"]);
    expect(terakhir[4]).toBe(200);
    expect(terakhir[5]).toBe(0);
    await u.selectOptions(screen.getByRole("combobox", { name: "Jenis" }), "Semua");
    await waitFor(async () => expect((await barisData()).length).toBe(3));
    expect([...mata.mock.calls.at(-1)![3]].sort()).toEqual([...SEMUA_TABEL].sort());
    // the user filter is client side, built from the loaded rows
    await u.selectOptions(screen.getByRole("combobox", { name: "Pengguna" }), "Pemilik Contoh");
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
    expect(JENIS_AUDIT.length).toBe(9);
    expect(nilaiTeks(null)).toBe("-");
    expect(nilaiTeks(true)).toBe("ya");
    expect(nilaiTeks(false)).toBe("tidak");
    expect(ringkasPerubahan("nota", null, { nomor: "INV-1", total: 5 }).jenis).toBe("ringkas");
    expect(ringkasPerubahan("barang", null, { kode: "A", id: "z", dibuat_pada: "t" }).baris.map((x) => x.kolom)).toEqual(["kode"]);
    expect(ringkasPerubahan("barang", null, null).jenis).toBe("kosong");
  });
});
