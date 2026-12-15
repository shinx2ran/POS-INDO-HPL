// [rev 3.47] (decisions 328-331) The admin role on the fake adapter: the menu and the /admin home (with and without the store's admin_penuh),
// no Kasir and no quick Kasir (F7), none of the till's reads, the role in "Anggota toko", the owner's switch in "Pengaturan toko", a purchase by
// an admin through the owner's approval (never the drawer), and the fake backend's gating as the database's. Every name and number is invented.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2 } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
const LAMINASI = "0c0f0000-0000-4000-8000-5e0000000001";
/** The reads the database refuses an admin (class jual, decision 331, and class laporan): the app must never call them for one. */
const BACA_JUAL = ["daftarPelanggan", "pelangganById", "notaById", "notaByKunci", "notaByNomor", "riwayatHariIni", "riwayatNota", "tagihanPelanggan",
  "antrianCetak", "sesiKasAktif", "persetujuanMenunggu", "notaDitahan", "hitungPc", "riwayat", "laporanStok", "laporanPenjualan", "penjualanHarian",
  "piutangUmur", "laporanPengeluaran", "laporanOpname", "stokAkhirBulan"] as const;

beforeEach(() => localStorage.setItem("pos:perangkat", "PC kasir"));
afterEach(() => { vi.restoreAllMocks(); pengaturanKirim.opsi = {}; });

async function masuk(email: string, sebelum?: (a: AdapterPalsu) => void): Promise<AdapterPalsu> {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk(email, "sandi123");
  sebelum?.(a);
  return a;
}
function pasang(a: AdapterPalsu, jalur: string) {
  return render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
/** Spies on every refused read, so a test can say none was called. */
const mataBacaJual = (a: AdapterPalsu) => BACA_JUAL.map((n) => vi.spyOn(a, n));
const tautanMenu = () => within(document.querySelector(".app-sisi-menu") as HTMLElement).getAllByRole("link").map((l) => l.textContent);
const penuh = (a: AdapterPalsu) => a.aturAdminPenuh(CV, true);

describe("the admin's frame", () => {
  it("lands on /admin from any address; the menu has only the admin's pages where admin_penuh is on, and none of the till's", async () => {
    const a = await masuk("admin@contoh.test", penuh);
    const mata = mataBacaJual(a);
    pasang(a, "/tidak-ada");
    expect(await screen.findByRole("heading", { name: "Beranda admin" })).toBeTruthy();
    expect(screen.getByTestId("beranda-admin-toko").textContent).toBe("CV Contoh Jaya");
    expect(tautanMenu()).toEqual(["Beranda admin", "Utang supplier", "Pembelian", "Tagihan ongkir", "Supplier", "PPN masukan"]);
    for (const t of ["Kasir", "Riwayat", "Kas harian", "Persetujuan", "Pelanggan", "Hitung stok", "Laporan", "PIN", "Pengaturan toko"]) {
      expect(screen.queryByRole("link", { name: t, exact: true } as never)).toBeNull();
    }
    const kartu = within(screen.getByRole("list", { name: "Pekerjaan admin" })).getAllByRole("link").map((l) => l.getAttribute("href"));
    expect(kartu).toEqual(["/supplier", "/pembelian/baru", "/pembelian/ongkir", "/utang", "/laporan/ppn"]);
    expect(screen.queryByText("Di toko ini admin hanya mengurus gaji (menyusul).")).toBeNull();
    // no quick Kasir: neither the button nor F7
    expect(screen.queryByRole("button", { name: "Buka Kasir cepat" })).toBeNull();
    fireEvent.keyDown(window, { key: "F7" });
    expect(screen.queryByRole("dialog", { name: "Kasir cepat" })).toBeNull();
    expect(document.querySelector(".kasir-tempat")).toBeNull();
    await new Promise((r) => setTimeout(r, 50));
    for (const m of mata) expect(m).not.toHaveBeenCalled();
  });

  it("where admin_penuh is off: the home says payroll only, no purchase card, and the menu has the home alone", async () => {
    const a = await masuk("admin@contoh.test");
    pasang(a, "/admin");
    expect(await screen.findByText("Di toko ini admin hanya mengurus gaji (menyusul).")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Pekerjaan admin" })).toBeNull();
    expect(tautanMenu()).toEqual(["Beranda admin"]);
  });

  it("/kasir and the till's pages send an admin home: Kasir is never mounted and no till read is made", async () => {
    for (const jalur of ["/kasir", "/riwayat", "/kas", "/persetujuan", "/daftar-cetak", "/ditahan", "/pelanggan", "/tempo", "/opname/hitung", "/arsip-nota"]) {
      const a = await masuk("admin@contoh.test", penuh);
      const mata = mataBacaJual(a);
      const { unmount } = pasang(a, jalur);
      expect(await screen.findByRole("heading", { name: "Beranda admin" }), jalur).toBeTruthy();
      expect(document.querySelector(".kasir-tempat"), jalur).toBeNull();
      expect(screen.queryByLabelText("Cari barang"), jalur).toBeNull();
      await new Promise((r) => setTimeout(r, 20));
      for (const m of mata) expect(m, `${jalur}: ${m.getMockName()}`).not.toHaveBeenCalled();
      unmount();
    }
  });

  it("the Laporan of an admin shows only the purchase and input tax groups", async () => {
    const a = await masuk("admin@contoh.test", penuh);
    const mata = mataBacaJual(a);
    pasang(a, "/laporan");
    const nav = await screen.findByRole("navigation", { name: "Jenis laporan" });
    expect(within(nav).getAllByRole("link").map((l) => l.textContent)).toEqual(["Pembelian", "PPN masukan"]);
    await new Promise((r) => setTimeout(r, 20));
    for (const m of mata) expect(m).not.toHaveBeenCalled();
  });

  it("/admin is not a page for the other roles: a cashier lands on Kasir", async () => {
    const a = await masuk("kasir@contoh.test");
    pasang(a, "/admin");
    expect(await screen.findByLabelText("Cari barang")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Beranda admin" })).toBeNull();
    expect(tautanMenu()).not.toContain("Beranda admin");
  });
});

describe("the owner's screens", () => {
  it("Anggota toko offers Admin with what it means, and the role change is sent", async () => {
    const u = userEvent.setup();
    const a = await masuk("pemilik@contoh.test");
    pasang(a, "/anggota");
    const kasir = within(await screen.findByTestId("anggota-uid-kasir-1"));
    const pilih = kasir.getByLabelText("Peran Sari Kasir") as HTMLSelectElement;
    expect(within(pilih).getAllByRole("option").map((o) => o.textContent)).toEqual(["Pemilik", "Kasir senior", "Kasir", "Admin", "Konsultan"]);
    expect((within(await screen.findByTestId("anggota-uid-admin-1")).getByLabelText("Peran Dewi Admin") as HTMLSelectElement).value).toBe("admin");
    await u.selectOptions(pilih, "admin");
    const d = within(screen.getByRole("dialog", { name: /Ubah peran Sari Kasir/ }));
    expect(d.getByText("Mengurus pembelian, faktur pajak, biaya dan gaji. Tidak bisa membuka kasir.")).toBeTruthy();
    await u.click(d.getByRole("button", { name: "Ya, ubah peran" }));
    expect(await screen.findByText("Sari Kasir sekarang Admin.")).toBeTruthy();
    expect(a.log.filter((x) => x.aksi === "ubah_keanggotaan").map((x) => x.muatan)).toEqual([{ versi: 1, pengguna_uid: "uid-kasir-1", peran: "admin" }]);
    expect((await a.anggotaToko(CV)).find((x) => x.uid === "uid-kasir-1")!.peran).toBe("admin");
  });

  it("Pengaturan toko has the admin_penuh switch; turning it on sends admin_penuh and opens the purchase pages to the admin", async () => {
    const u = userEvent.setup();
    const a = await masuk("pemilik@contoh.test");
    pasang(a, "/pengaturan-toko");
    const saklar = (await screen.findByLabelText("Admin boleh mengurus pembelian, faktur pajak dan biaya toko ini")) as HTMLInputElement;
    expect(saklar.checked).toBe(false);
    await u.click(saklar);
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    const d = within(screen.getByRole("dialog", { name: /Simpan pengaturan toko/ }));
    expect(d.getByText("Admin boleh mengurus pembelian, faktur pajak dan biaya toko ini: Mati → Hidup")).toBeTruthy();
    await u.click(d.getByRole("button", { name: "Ya, simpan" }));
    expect(await screen.findByText("Pengaturan toko tersimpan.")).toBeTruthy();
    expect(a.log.filter((x) => x.aksi === "simpan_toko").map((x) => x.muatan)).toEqual([{ versi: 1, admin_penuh: true }]);
    expect((await a.pengaturanToko(CV))!.adminPenuh).toBe(true);
    expect((await a.siapaSaya())!.keanggotaan.find((k) => k.toko.id === CV)!.toko.adminPenuh).toBe(true);
    expect((await a.siapaSaya())!.keanggotaan.find((k) => k.toko.id === TOKO2)!.toko.adminPenuh).toBe(false);   // only this store
  });
});

/** The entry form: supplier, nota, one line of HPL-0001. */
async function isiPembelian(u: U, nomor: string) {
  const sup = await screen.findByRole("combobox", { name: "Supplier" });
  await waitFor(() => expect(within(sup).getAllByRole("option").length).toBeGreaterThan(1));
  await u.selectOptions(sup, LAMINASI);
  await u.type(screen.getByLabelText("Nomor nota"), nomor);
  fireEvent.change(screen.getByLabelText("Tanggal nota"), { target: { value: "2026-12-05" } });
  fireEvent.change(screen.getByLabelText("Tanggal terima"), { target: { value: "2026-12-06" } });
  await u.type(screen.getByLabelText("Cari barang"), "HPL-0001");
  await u.click(await within(await screen.findByRole("list", { name: "Pilihan barang" })).findByRole("button", { name: /HPL-0001/ }));
  const q = screen.getByLabelText("Qty baris 1");
  await u.clear(q);
  await u.type(q, "2");
  await u.type(screen.getByLabelText("Harga baris 1"), "150000");
}

describe("an admin's purchase", () => {
  it("goes through the owner's PIN at the till; the drawer is never offered and the approved payload is the one sent", async () => {
    const u = userEvent.setup();
    const a = await masuk("admin@contoh.test", penuh);
    pasang(a, "/pembelian/baru");
    expect(await screen.findByText("Admin: pembelian disimpan setelah pemilik menyetujui.")).toBeTruthy();
    await isiPembelian(u, "INV-ADM-1");
    const bayar = screen.getByLabelText("Bayar sekarang") as HTMLSelectElement;
    expect(within(bayar).getAllByRole("option").map((o) => o.getAttribute("value"))).toEqual(["", "rekening"]);
    await u.click(screen.getByRole("button", { name: /Minta persetujuan & simpan/ }));
    expect(a.log.filter((x) => x.aksi === "simpan_pembelian")).toHaveLength(0);
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    expect((within(d).getByLabelText("Alasan") as HTMLInputElement).value).toBe("Pembelian oleh admin");
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").map((o) => o.textContent)).toEqual(["– pilih –", "Pemilik Contoh (Pemilik)"]));
    await u.selectOptions(pilih, "uid-pemilik-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "222222");
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    expect(await screen.findByText(/Pembelian INV-ADM-1 disimpan/)).toBeTruthy();
    const minta = a.log.find((x) => x.aksi === "minta_persetujuan")!.muatan;
    expect(minta.jenis_aksi).toBe("pembelian");
    const { versi: _v, persetujuan_id: pid, ...sisa } = a.log.filter((x) => x.aksi === "simpan_pembelian").at(-1)!.muatan;
    expect(pid).toBeTruthy();
    expect(sisa).toEqual(minta.rincian);
  });

  it("Utang supplier and the freight bill offer the bank account only, and ask for the approval first", async () => {
    const u = userEvent.setup();
    const a = await masuk("admin@contoh.test", penuh);
    pasang(a, "/pembelian/ongkir");
    const ongkir = (await screen.findByLabelText("Bayar ongkir sekarang")) as HTMLSelectElement;
    expect(within(ongkir).getAllByRole("option").map((o) => o.getAttribute("value"))).toEqual(["", "rekening"]);
    expect(screen.getByRole("button", { name: "Minta persetujuan & simpan" })).toBeTruthy();
    await u.click(within(screen.getByRole("navigation")).getByRole("link", { name: "Supplier" }));
    expect(await screen.findByRole("button", { name: "Supplier baru" })).toBeTruthy();   // an admin adds suppliers
    expect(document.querySelector('[aria-label="Impor supplier"]')).toBeNull();            // the import stays the owner's
    expect(a.log).toHaveLength(0);
  });

  it("where admin_penuh is off the purchase pages refuse it, as the reads do", async () => {
    const a = await masuk("admin@contoh.test");
    pasang(a, "/pembelian");
    expect(await screen.findByText("Halaman pembelian hanya untuk pemilik (admin bila pemilik mengizinkan di pengaturan toko).")).toBeTruthy();
  });
});

describe("the fake backend refuses an admin what the database refuses", () => {
  const ditolak = { name: "GalatTransport" };

  it("the till's reads and the laporan class, always; the purchase and pajak reads only where admin_penuh is off", async () => {
    const a = await masuk("admin@contoh.test");
    const f = { dari: "2026-12-01", sampai: "2026-12-07" };
    for (const p of [a.sesiKasAktif(CV), a.persetujuanMenunggu(CV), a.antrianCetak(CV), a.notaDitahan(CV), a.riwayatHariIni(CV, 10, 0), a.daftarPelanggan(CV, "", 10, 0),
      a.pelangganById(CV, "x"), a.notaById(CV, "x"), a.notaByKunci(CV, "x"), a.notaByNomor(CV, "x"), a.riwayatNota(CV, "x"), a.tagihanPelanggan(CV, "x"), a.hitungPc(CV),
      a.riwayat(CV, f.dari, f.sampai, 10, 0), a.laporanPenjualan(CV, f, 10, 0), a.laporanStok(CV, {}, 10, 0)]) await expect(p).rejects.toMatchObject(ditolak);
    await expect(a.daftarSupplier(CV, "", 10, 0)).rejects.toMatchObject(ditolak);
    await expect(a.ppnMasukan(CV, f, 10, 0)).rejects.toMatchObject(ditolak);
    a.aturAdminPenuh(CV, true);
    expect((await a.daftarSupplier(CV, "", 10, 0)).length).toBeGreaterThan(0);
    await expect(a.ppnMasukan(CV, f, 10, 0)).resolves.toBeDefined();
    await expect(a.daftarSupplier(TOKO2, "", 10, 0)).rejects.toMatchObject(ditolak);   // the other store's own switch
    await expect(a.sesiKasAktif(CV)).rejects.toMatchObject(ditolak);
  });

  it("no till action; purchase actions only where admin_penuh is on, with an approval, never from the drawer; approvals for the purchase kinds only", async () => {
    const a = await masuk("admin@contoh.test");
    const aksi = (nama: string, m: Record<string, unknown>) => a.aksiSekali(nama, CV, kunciBaru(), { versi: 1, ...m });
    for (const n of ["simpan_nota", "buka_sesi_kas", "tahan_nota", "catat_kas_keluar"]) expect((await aksi(n, {})).kode, n).toBe("PERAN_TIDAK_BOLEH");
    expect((await aksi("simpan_supplier", { supplier: { nama: "PT Admin Contoh" } }))).toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "admin_penuh" } });
    expect((await aksi("minta_persetujuan", { jenis_aksi: "pembelian", nota_id: null, alasan: "x", rincian: { total_tampil: 1000 } })))
      .toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "admin_penuh" } });
    a.aturAdminPenuh(CV, true);
    expect((await aksi("minta_persetujuan", { jenis_aksi: "diskon", nota_id: null, alasan: "x", rincian: {} }))).toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { jenis_aksi: "diskon" } });
    expect((await aksi("minta_persetujuan", { jenis_aksi: "batalkan_pembelian", nota_id: null, alasan: "x", rincian: {}, rujukan_id: LAMINASI }))).toMatchObject({ kode: "PERAN_TIDAK_BOLEH" });
    expect((await aksi("minta_persetujuan", { jenis_aksi: "bayar_supplier", nota_id: null, alasan: "x", rincian: { jumlah: 1000 } })).ok).toBe(true);
    const bayar = { supplier_id: LAMINASI, jumlah: 0, referensi: null, catatan: null, alokasi: [], kredit: null };
    expect((await aksi("bayar_supplier", { ...bayar, tempat: "laci" }))).toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "tempat" } });
    expect((await aksi("bayar_supplier", { ...bayar, tempat: "rekening" }))).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "persetujuan_id" } });
    expect((await aksi("simpan_pembelian", { bayar: { tempat: "laci", jumlah: 1000 } }))).toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "tempat" } });
    expect((await aksi("koreksi_pembelian", {})).kode).toBe("PERAN_TIDAK_BOLEH");   // owner-only actions stay the owner's
    expect((await aksi("impor_supplier", {})).kode).toBe("PERAN_TIDAK_BOLEH");
  });
});
