// [rev 3.47] (decisions 328-331) The admin role on the fake adapter: the menu and the /admin home (with and without the store's admin_penuh),
// no Kasir and no quick Kasir (F7), none of the till's reads, the role in "Anggota toko", the owner's switch in "Pengaturan toko", a purchase by
// an admin through the owner's approval (never the drawer), and the fake backend's gating as the database's. Every name and number is invented.
import { PESAN_KODE } from "@pos/kontrak";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { muatanPembelian, pratinjauPembelian, type FormBeli } from "../src/data/pembelian.ts";
import { formBeliBaru } from "../src/hal/FormPembelian.tsx";
import { tempatBayarBaru } from "../src/hal/UtangSupplier.tsx";
import { judulTolakSupplier } from "../src/komponen/beli.tsx";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2, satuanDari } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
const LAMINASI = "0c0f0000-0000-4000-8000-5e0000000001";
/** UD Contoh Baru: a supplier whose PKP status is not known yet (the first purchase stores it). */
const BARU = "0c0f0000-0000-4000-8000-5e0000000004";
/** The reads the database refuses an admin (class jual, decision 331, and class laporan): the app must never call them for one. */
const BACA_JUAL = ["daftarPelanggan", "pelangganById", "notaById", "notaByKunci", "notaByNomor", "riwayatHariIni", "riwayatNota", "tagihanPelanggan",
  "antrianCetak", "sesiKasAktif", "persetujuanMenunggu", "notaDitahan", "hitungPc", "riwayat", "laporanStok", "laporanPenjualan", "penjualanHarian",
  "piutangUmur", "laporanPengeluaran", "laporanOpname", "stokAkhirBulan", "daftarProyek", "komisiNota"] as const;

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
    expect(tautanMenu()).toEqual(["Beranda admin", "Utang supplier", "Kas kantor", "Biaya", "Karyawan", "Gaji karyawan", "Pembelian", "Pesanan pembelian (PO)", "Tagihan ongkir", "Supplier", "PPN masukan", "Cek faktur pajak"]);
    for (const t of ["Kasir", "Riwayat", "Kas harian", "Persetujuan", "Pelanggan", "Hitung stok", "Laporan", "PIN", "Pengaturan toko"]) {
      expect(screen.queryByRole("link", { name: t, exact: true } as never)).toBeNull();
    }
    const kartu = within(screen.getByRole("list", { name: "Pekerjaan admin" })).getAllByRole("link").map((l) => l.getAttribute("href"));
    expect(kartu).toEqual(["/supplier", "/pembelian/baru", "/pembelian/ongkir", "/utang", "/laporan/ppn"]);
    expect(screen.queryByText("Di toko ini admin hanya mengurus gaji karyawan.")).toBeNull();
    // no quick Kasir: neither the button nor F7
    expect(screen.queryByRole("button", { name: "Buka Kasir cepat" })).toBeNull();
    fireEvent.keyDown(window, { key: "F7" });
    expect(screen.queryByRole("dialog", { name: "Kasir cepat" })).toBeNull();
    expect(document.querySelector(".kasir-tempat")).toBeNull();
    await new Promise((r) => setTimeout(r, 50));
    for (const m of mata) expect(m).not.toHaveBeenCalled();
  });

  it("where admin_penuh is off: the home says payroll only, no purchase card, and the menu has the home and the payroll pages", async () => {
    const a = await masuk("admin@contoh.test");
    pasang(a, "/admin");
    expect(await screen.findByText("Di toko ini admin hanya mengurus gaji karyawan.")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Pekerjaan admin" })).toBeNull();
    expect(tautanMenu()).toEqual(["Beranda admin", "Karyawan", "Gaji karyawan"]);
  });

  it("/kasir and the till's pages send an admin home: Kasir is never mounted and no till read is made", async () => {
    for (const jalur of ["/kasir", "/riwayat", "/kas", "/persetujuan", "/daftar-cetak", "/ditahan", "/pelanggan", "/komisi", "/tempo", "/opname/hitung", "/arsip-nota"]) {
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

describe("a member who sells in one store and is admin in the other", () => {
  /** Sari Kasir made admin of TOKO2 (kasir in CV still), the drawer of CV open, on /kasir of CV; returns the adapter and the spies. */
  async function campuran() {
    const a = await masuk("kasir@contoh.test", (x) => {
      (x as unknown as { pengguna: { uid: string; peran: Record<string, string> }[] }).pengguna.find((p) => p.uid === "uid-kasir-1")!.peran[TOKO2] = "admin";
    });
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    localStorage.setItem("pos:toko", CV);
    const mata = mataBacaJual(a);
    const u = userEvent.setup();
    pasang(a, "/kasir");
    const cari = await screen.findByRole("textbox", { name: "Cari barang" });
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await u.type(cari, "HPL");
    await screen.findAllByRole("option", { name: /HPL/i });
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
    return { a, u, mata };
  }

  it("the Kasir cart survives a switch to the admin store and back", async () => {
    const { u } = await campuran();
    await u.selectOptions(screen.getByLabelText("Toko"), TOKO2);
    expect(await screen.findByRole("heading", { name: "Beranda admin" })).toBeTruthy();
    await u.selectOptions(screen.getByLabelText("Toko"), CV);
    await u.click(screen.getByRole("link", { name: "Kasir" }));
    await screen.findByRole("textbox", { name: "Cari barang" });
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);
  });

  it("while the admin store is active Kasir stays mounted but hidden and inert, with no quick Kasir, and makes no read of the admin store", async () => {
    const { mata } = await campuran();
    fireEvent.change(screen.getByLabelText("Toko"), { target: { value: TOKO2 } });
    expect(await screen.findByRole("heading", { name: "Beranda admin" })).toBeTruthy();
    const tempat = document.querySelector(".kasir-tempat") as HTMLElement | null;
    expect(tempat).not.toBeNull();
    expect(tempat!.hidden).toBe(true);
    expect(tempat!.hasAttribute("inert")).toBe(true);
    expect(screen.queryByRole("button", { name: "Buka Kasir cepat" })).toBeNull();
    fireEvent.keyDown(window, { key: "F7" });
    expect(screen.queryByRole("dialog", { name: "Kasir cepat" })).toBeNull();
    await new Promise((r) => setTimeout(r, 50));
    for (const m of mata) {
      expect(m.mock.calls.filter((c) => c[0] === TOKO2), m.getMockName()).toEqual([]);
    }
    expect(mata.find((m) => m.getMockName() === "notaDitahan")!.mock.calls.some((c) => c[0] === CV)).toBe(true);   // the selling store's own read did happen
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
async function isiPembelian(u: U, nomor: string, supplier = LAMINASI) {
  const sup = await screen.findByRole("combobox", { name: "Supplier" });
  await waitFor(() => expect(within(sup).getAllByRole("option").length).toBeGreaterThan(1));
  await u.selectOptions(sup, supplier);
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

  it("Supplier: an admin's change to a supplier another store uses shows why, in words", async () => {
    const u = userEvent.setup();
    const a = await masuk("admin@contoh.test", (x) => { penuh(x); x.beli.supplier.find((s) => s.id === LAMINASI)!.syarat[TOKO2] = { tempoHari: 10, catatan: null }; });
    pasang(a, "/supplier");
    await u.click(within(await screen.findByRole("row", { name: /PT Contoh Laminasi/ })).getByRole("button", { name: "Ubah" }));
    await u.type(screen.getByLabelText("Catatan supplier"), "diubah");
    await u.click(screen.getByRole("button", { name: "Simpan supplier" }));
    const t = await screen.findByRole("alert");
    expect(within(t).getByText("Supplier ini juga dipakai toko lain. Hanya pemilik yang boleh mengubahnya.")).toBeTruthy();
    expect(within(t).queryByText("Peran Anda tidak boleh melakukan ini")).toBeNull();
    expect(within(t).getByText("PERAN_TIDAK_BOLEH")).toBeTruthy();
  });

  it("Supplier: any other PERAN_TIDAK_BOLEH keeps the generic words", async () => {
    const u = userEvent.setup();
    const a = await masuk("admin@contoh.test", penuh);
    pasang(a, "/supplier");
    await u.click(within(await screen.findByRole("row", { name: /PT Contoh Laminasi/ })).getByRole("button", { name: "Ubah" }));
    a.aturAdminPenuh(CV, false);   // the owner turns the switch off meanwhile: refused on kolom admin_penuh
    await u.click(screen.getByRole("button", { name: "Simpan supplier" }));
    const t = await screen.findByRole("alert");
    expect(within(t).getByText("Peran Anda tidak boleh melakukan ini")).toBeTruthy();
    expect(within(t).queryByText("Supplier ini juga dipakai toko lain. Hanya pemilik yang boleh mengubahnya.")).toBeNull();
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

  it("simpan_supplier: an admin may add a supplier and edit one no other store uses, never one another store uses; the owner may", async () => {
    /** each way a supplier is used by a store (purchases, freight bills, supplier payments, per-store terms); only the store and supplier matter here */
    const pakai: Record<string, (a: AdapterPalsu, toko: string, sup: string) => void> = {
      pembelian: (a, toko, sup) => a.beli.pembelian.push({ id: "be-uji", tokoId: toko, supplierId: sup } as never),
      ongkir: (a, toko, sup) => a.beli.ongkir.push({ id: "on-uji", tokoId: toko, supplierId: sup } as never),
      bayar: (a, toko, sup) => a.beli.bayar.push({ id: "ps-uji", tokoId: toko, supplierId: sup } as never),
      syarat: (a, toko, sup) => { a.beli.supplier.find((x) => x.id === sup)!.syarat[toko] = { tempoHari: 10, catatan: null }; },
    };
    const ubahLaminasi = (a: AdapterPalsu) => a.aksiSekali("simpan_supplier", CV, kunciBaru(), { versi: 1, supplier: { id: LAMINASI, nama: "PT Contoh Laminasi", catatan: "diubah" } });
    for (const [jenis, f] of Object.entries(pakai)) {
      const a = await masuk("admin@contoh.test", penuh);
      f(a, TOKO2, LAMINASI);
      expect(await ubahLaminasi(a), jenis).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "supplier_id", toko_lain: true, supplier_id: LAMINASI } });
      expect(a.beli.supplier.find((x) => x.id === LAMINASI)!.catatan, jenis).toBeNull();
      const b = await masuk("admin@contoh.test", penuh);
      f(b, CV, LAMINASI);   // used by the admin's own store only
      expect((await ubahLaminasi(b)).ok, `${jenis} (own store)`).toBe(true);
      const p = await masuk("pemilik@contoh.test");
      f(p, TOKO2, LAMINASI);
      expect((await ubahLaminasi(p)).ok, `${jenis} (owner)`).toBe(true);
    }
    const a = await masuk("admin@contoh.test", penuh);
    expect((await ubahLaminasi(a)).ok).toBe(true);   // used by no store
    pakai.pembelian!(a, TOKO2, LAMINASI);
    expect((await a.aksiSekali("simpan_supplier", CV, kunciBaru(), { versi: 1, supplier: { nama: "UD Admin Contoh Baru" } })).ok).toBe(true);
  });
});

describe("the shared supplier: a caller who is not the owner never writes it while another store uses it (rev 3.47, decision 330)", () => {
  const TEKS_PKP = "PKP supplier ini belum diisi dan supplier juga dipakai toko lain. Minta pemilik mengisinya di halaman Supplier.";
  const TEKS_UBAH = "Supplier ini juga dipakai toko lain. Hanya pemilik yang boleh mengubahnya.";
  /** TOKO2 has its own tempo for the supplier: TOKO2 uses it. */
  const pakaiToko2 = (a: AdapterPalsu, sup: string) => { a.beli.supplier.find((s) => s.id === sup)!.syarat[TOKO2] = { tempoHari: 10, catatan: null }; };
  const supplier = (a: AdapterPalsu, sup: string) => a.beli.supplier.find((s) => s.id === sup)!;
  /** Signed in as the owner (both switches of CV on, `sebelum` applied): a CV tempo purchase payload of 2 × LEM-0001 from `sup`; then signed in as `email`. */
  async function siapBeli(email: string, sup: string, nomor: string, sebelum?: (a: AdapterPalsu) => void) {
    const a = await masuk("pemilik@contoh.test", (x) => { penuh(x); x.aturPembelianOlehSenior(CV, true); sebelum?.(x); });
    const s = await satuanDari(a, CV, "LEM-0001");
    const pkp = supplier(a, sup).pkp;
    const f: FormBeli = { supplierId: sup, supplierPkp: pkp === null ? false : null, nomorNota: nomor, tanggalNota: "2026-12-05", tanggalTerima: "2026-12-05", caraBayar: "tempo",
      jatuhTempo: "", hargaTermasukPpn: false, faktur: null, kasTunai: [], bayar: null, catatan: "",
      baris: [{ kunci: "1", barangId: s.barangId, satuanJualId: s.satuanJualId, kode: s.kode, nama: s.nama, satuan: s.satuan, isi: s.isi, qty: "2", qtyTeks: "2", harga: 40_000 }] };
    const p = pratinjauPembelian(await a.pengaturanPajak(CV), f, pkp ?? false);
    const muatan = muatanPembelian(f, p.ok ? p.hasil.total : 0, { supplierPkpDiketahui: pkp !== null });
    await a.masuk(email, "sandi123");
    return { a, muatan };
  }
  /** simpan_pembelian, through the owner's approval for a caller who is not the owner; returns the answer and the approval. */
  async function simpanBeli(a: AdapterPalsu, muatan: Record<string, unknown>, bukanPemilik: boolean) {
    if (!bukanPemilik) return { j: await a.aksiSekali("simpan_pembelian", CV, kunciBaru(), muatan), pid: null };
    const { versi: _v, ...rincian } = muatan;
    const m = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "pembelian", nota_id: null, alasan: "uji", rincian });
    expect(m.ok, m.kode).toBe(true);
    const pid = (m.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
    const p = await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-pemilik-1", pin: "222222" });
    expect(p.ok, p.kode).toBe(true);
    return { j: await a.aksiSekali("simpan_pembelian", CV, kunciBaru(), { ...muatan, persetujuan_id: pid }), pid };
  }
  const dipakai = (a: AdapterPalsu, pid: string | null) => (a as unknown as { minta: { id: string; dipakai: unknown }[] }).minta.find((m) => m.id === pid)?.dipakai ?? null;

  it("the fake: a non-owner's purchase that would store the PKP of a supplier another store uses is refused before the approval is used; else it stores it", async () => {
    for (const email of ["admin@contoh.test", "senior@contoh.test"]) {
      const { a, muatan } = await siapBeli(email, BARU, "INV-BARU-1", (x) => pakaiToko2(x, BARU));
      const { j, pid } = await simpanBeli(a, muatan, true);
      expect(j, email).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "supplier_pkp", toko_lain: true, supplier_id: BARU } });
      expect(supplier(a, BARU).pkp, email).toBeNull();
      expect(a.beli.pembelian.filter((b) => b.supplierId === BARU), email).toEqual([]);
      expect(dipakai(a, pid), email).toBeFalsy();
      // the same purchase where only CV uses the supplier: stored, with the PKP answer
      const b = await siapBeli(email, BARU, "INV-BARU-2", (x) => { x.beli.supplier.find((s) => s.id === BARU)!.syarat[CV] = { tempoHari: 10, catatan: null }; });
      expect((await simpanBeli(b.a, b.muatan, true)).j.ok, `${email} (own store)`).toBe(true);
      expect(supplier(b.a, BARU).pkp, `${email} (own store)`).toBe(false);
    }
    // the owner stores it on the shared supplier
    const p = await siapBeli("pemilik@contoh.test", BARU, "INV-BARU-3", (x) => pakaiToko2(x, BARU));
    expect((await simpanBeli(p.a, p.muatan, false)).j.ok).toBe(true);
    expect(supplier(p.a, BARU).pkp).toBe(false);
    // a supplier whose PKP is known is bought by the admin even while another store uses it (nothing is written to it)
    const l = await siapBeli("admin@contoh.test", LAMINASI, "INV-LAM-9", (x) => pakaiToko2(x, LAMINASI));
    expect((await simpanBeli(l.a, l.muatan, true)).j.ok).toBe(true);
  });

  it("the fake: a non-owner's faktur is recorded but the NPWP is not stored on a supplier another store uses, with NPWP_SUPPLIER_TIDAK_DIPERBARUI", async () => {
    const NPWP = "0123456789012340";
    /** a CV purchase of LAMINASI (no NPWP yet) by the owner, then `email` records its faktur with the seller's NPWP */
    async function faktur(email: string, toko2: boolean) {
      const { a, muatan } = await siapBeli("pemilik@contoh.test", LAMINASI, `INV-F-${email}-${toko2}`, (x) => { supplier(x, LAMINASI).npwp = null; if (toko2) pakaiToko2(x, LAMINASI); });
      const { j } = await simpanBeli(a, muatan, false);
      expect(j.ok, j.kode).toBe(true);
      const b = a.beli.pembelian.find((x) => x.id === (j.data as { pembelian: { id: string } }).pembelian.id)!;
      await a.masuk(email, "sandi123");
      const f = await a.aksiSekali("catat_faktur_masukan", CV, kunciBaru(), { versi: 1, pembelian_id: b.id, jenis: "diterima", nomor_faktur: "0100000000009",
        tanggal_faktur: "2026-12-06", dpp: b.hargaJual, ppn: b.ppn, npwp_penjual: NPWP, alasan: null });
      return { a, f };
    }
    for (const email of ["admin@contoh.test", "senior@contoh.test"]) {
      const { a, f } = await faktur(email, true);
      expect(f.ok, `${email} ${f.kode}`).toBe(true);
      expect(f.peringatan.map((p) => p.kode), email).toContain("NPWP_SUPPLIER_TIDAK_DIPERBARUI");
      expect(f.peringatan.map((p) => p.kode), email).not.toContain("NPWP_SUPPLIER_DIPERBARUI");
      expect(f.peringatan.find((p) => p.kode === "NPWP_SUPPLIER_TIDAK_DIPERBARUI")!.rincian, email).toEqual({ supplier_id: LAMINASI, npwp: NPWP });
      expect(supplier(a, LAMINASI).npwp, email).toBeNull();
      expect(a.beli.faktur.filter((x) => x.jenis === "diterima"), email).toHaveLength(1);   // the faktur itself is recorded
      // where only CV uses the supplier the admin's faktur fills it, as before
      const sendiri = await faktur(email, false);
      expect(sendiri.f.peringatan.map((p) => p.kode), `${email} (own store)`).toContain("NPWP_SUPPLIER_DIPERBARUI");
      expect(supplier(sendiri.a, LAMINASI).npwp, `${email} (own store)`).toBe(NPWP);
    }
    const p = await faktur("pemilik@contoh.test", true);   // the owner fills the shared supplier
    expect(p.f.peringatan.map((x) => x.kode)).toContain("NPWP_SUPPLIER_DIPERBARUI");
    expect(supplier(p.a, LAMINASI).npwp).toBe(NPWP);
  });

  it("the refusal's words: the PKP fill and the supplier's change each have their own, by kolom; any other refusal keeps the generic message", () => {
    const j = (rincian: Record<string, unknown> | null, kode = "PERAN_TIDAK_BOLEH") => ({ kode, rincian }) as never;
    expect(judulTolakSupplier(j({ kolom: "supplier_pkp", toko_lain: true, supplier_id: BARU }))).toBe(TEKS_PKP);
    expect(judulTolakSupplier(j({ kolom: "supplier_id", toko_lain: true, supplier_id: BARU }))).toBe(TEKS_UBAH);
    expect(judulTolakSupplier(j({ kolom: "admin_penuh", peran: "admin" }))).toBeUndefined();
    expect(judulTolakSupplier(j({ kolom: "tempat", toko_lain: true }))).toBeUndefined();
    expect(judulTolakSupplier(j(null))).toBeUndefined();
    expect(judulTolakSupplier(j({ kolom: "supplier_pkp", toko_lain: true }, "SUPPLIER_TIDAK_DITEMUKAN"))).toBeUndefined();
    expect(judulTolakSupplier(null)).toBeUndefined();
  });

  it("Pembelian baru: the admin's approved purchase that would store a shared supplier's PKP is refused in those words", async () => {
    const u = userEvent.setup();
    const a = await masuk("admin@contoh.test", (x) => { penuh(x); pakaiToko2(x, BARU); });
    pasang(a, "/pembelian/baru");
    await isiPembelian(u, "INV-ADM-PKP", BARU);
    await u.selectOptions(screen.getByLabelText("Supplier PKP"), "tidak");
    await u.click(await screen.findByRole("button", { name: /Minta persetujuan & simpan/ }));
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(pilih, "uid-pemilik-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "222222");
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    const t = await screen.findByRole("alert");
    expect(within(t).getByText(TEKS_PKP)).toBeTruthy();
    expect(within(t).queryByText(PESAN_KODE.PERAN_TIDAK_BOLEH!)).toBeNull();
    expect(within(t).getByText("PERAN_TIDAK_BOLEH")).toBeTruthy();
    expect(supplier(a, BARU).pkp).toBeNull();
  });

  it("Detail pembelian: the admin's faktur on a shared supplier shows NPWP_SUPPLIER_TIDAK_DIPERBARUI in its words", async () => {
    const u = userEvent.setup();
    const { a, muatan } = await siapBeli("pemilik@contoh.test", LAMINASI, "INV-ADM-F", (x) => { supplier(x, LAMINASI).npwp = null; pakaiToko2(x, LAMINASI); });
    const { j } = await simpanBeli(a, muatan, false);
    const b = a.beli.pembelian.find((x) => x.id === (j.data as { pembelian: { id: string } }).pembelian.id)!;
    await a.masuk("admin@contoh.test", "sandi123");
    pasang(a, `/pembelian/${b.id}`);
    await u.click(await screen.findByRole("button", { name: "Catat faktur diterima" }));
    await u.type(screen.getByLabelText("Nomor faktur"), "0100000000010");
    fireEvent.change(screen.getByLabelText("Tanggal faktur"), { target: { value: "2026-12-06" } });
    await u.type(screen.getByLabelText("DPP faktur"), String(b.hargaJual));
    await u.type(screen.getByLabelText("NPWP penjual"), "0123456789012340");
    await u.click(screen.getByRole("button", { name: "Simpan faktur" }));
    expect(await screen.findByText("Faktur masukan dicatat")).toBeTruthy();
    const daftar = within(screen.getByRole("list", { name: "Peringatan" }));
    expect(daftar.getByText(PESAN_KODE.NPWP_SUPPLIER_TIDAK_DIPERBARUI!)).toBeTruthy();
    expect(daftar.queryByText(new RegExp(PESAN_KODE.NPWP_SUPPLIER_DIPERBARUI!))).toBeNull();
    expect(supplier(a, LAMINASI).npwp).toBeNull();
  });
});

/** [rev 3.47] A request frozen in this tab (outcome unknown) and sent from the drawer before this member was made admin. */
async function belumPastiLaci() {
  const a = await masuk("pemilik@contoh.test", penuh);
  const s = await satuanDari(a, CV, "LEM-0001");
  const f: FormBeli = { supplierId: LAMINASI, supplierPkp: null, nomorNota: "INV-UT-1", tanggalNota: "2026-12-05", tanggalTerima: "2026-12-05", caraBayar: "tempo",
    jatuhTempo: "", hargaTermasukPpn: false, faktur: null, kasTunai: [], bayar: null, catatan: "",
    baris: [{ kunci: "1", barangId: s.barangId, satuanJualId: s.satuanJualId, kode: s.kode, nama: s.nama, satuan: s.satuan, isi: s.isi, qty: "2", qtyTeks: "2", harga: 40_000 }] };
  const p = pratinjauPembelian(await a.pengaturanPajak(CV), f, true);
  const total = p.ok ? p.hasil.total : 0;
  return { a, f, total };
}

describe("Utang supplier restored frozen", () => {
  async function siapUtang() {
    const { a, f, total } = await belumPastiLaci();
    const j = await a.aksiSekali("simpan_pembelian", CV, kunciBaru(), muatanPembelian(f, total, { supplierPkpDiketahui: true }));
    expect(j.ok, j.kode).toBe(true);
    const b = (j.data as { pembelian: { id: string; total: number } }).pembelian;
    await a.masuk("admin@contoh.test", "sandi123");
    // a payment from the drawer left frozen in this tab (sent before this member became admin)
    const muatan = { versi: 1, supplier_id: LAMINASI, tempat: "laci", jumlah: b.total, referensi: "TRF-UT-1", catatan: null,
      alokasi: [{ pembelian_id: b.id, pembagian_ongkir_id: null, jumlah: b.total }], kredit: null };
    sessionStorage.setItem(`niat:uid-admin-1:${CV}:utang:bayar`, JSON.stringify({ toko: CV, kunci: kunciBaru(), muatan,
      tampil: { label: "Pembayaran", supplierId: LAMINASI, jumlah: b.total, tempat: "laci", isi: {}, referensi: "TRF-UT-1", catatan: "", kredit: { dari: "", ke: "", jumlah: 0 } } }));
    pasang(a, "/utang");
    return a;
  }

  it("shows the stored 'Bayar dari' as it was sent, also for an admin (the resend sends the stored payload)", async () => {
    await siapUtang();
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    const dari = (await screen.findByLabelText("Bayar dari")) as HTMLSelectElement;
    expect(dari.value).toBe("laci");
    expect(dari.matches(":disabled")).toBe(true);   // locked while frozen (its fieldset)
    expect((screen.getByLabelText("Referensi pembayaran") as HTMLInputElement).value).toBe("TRF-UT-1");
  });

  it("a refused resend ends the drawer for an admin: the form is back on the bank account, and the next payment asks for it", async () => {
    const u = userEvent.setup();
    const a = await siapUtang();
    await u.click(await screen.findByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/Pengiriman belum pasti/)).toBeNull());
    const dari = screen.getByLabelText("Bayar dari") as HTMLSelectElement;
    expect(dari.value).toBe("rekening");
    expect(within(dari).getAllByRole("option").map((o) => o.getAttribute("value"))).toEqual(["rekening", "kas"]);   // [rev 3.49] the office cash, never the drawer
    await u.click(screen.getByRole("button", { name: "Isi semua sisa" }));
    await u.click(screen.getByRole("button", { name: /Minta persetujuan & bayar/ }));
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    await waitFor(() => expect(a.log.some((x) => x.aksi === "minta_persetujuan")).toBe(true));
    const rincian = a.log.filter((x) => x.aksi === "minta_persetujuan").at(-1)!.muatan.rincian as Record<string, unknown>;
    expect(rincian.tempat).toBe("rekening");
  });

  it("an admin's new payment is never built from the drawer", () => {
    expect(tempatBayarBaru("laci", true)).toBe("rekening");
    expect(tempatBayarBaru("rekening", true)).toBe("rekening");
    expect(tempatBayarBaru("laci", false)).toBe("laci");
    expect(tempatBayarBaru("rekening", false)).toBe("rekening");
    expect(tempatBayarBaru("kas", true)).toBe("kas");   // [rev 3.49] the office cash is the admin's too
    expect(tempatBayarBaru("kas", false)).toBe("kas");
  });
});

describe("Pembelian baru restored frozen", () => {
  async function siapBeliBeku() {
    const { a, f, total } = await belumPastiLaci();
    await a.masuk("admin@contoh.test", "sandi123");
    // a purchase paid from the drawer, left frozen in this tab (sent before this member became admin)
    const fl: FormBeli = { ...f, nomorNota: "INV-BL-1", bayar: { tempat: "laci", jumlah: total, referensi: "" } };
    sessionStorage.setItem(`niat:uid-admin-1:${CV}:pembelian-baru:simpan`, JSON.stringify({ toko: CV, kunci: kunciBaru(),
      muatan: muatanPembelian(fl, total, { supplierPkpDiketahui: true }), tampil: { label: "Pembelian nota INV-BL-1", f: fl, alasan: "" } }));
    pasang(a, "/pembelian/baru");
    return a;
  }

  it("shows 'Dari laci kasir' while the request is frozen, as it was sent", async () => {
    await siapBeliBeku();
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    const bayar = screen.getByLabelText("Bayar sekarang") as HTMLSelectElement;
    expect(bayar.value).toBe("laci");
    expect(bayar.matches(":disabled")).toBe(true);
  });

  it("a refused resend ends the drawer for an admin: 'Bayar sekarang' is back on Tidak, and the next purchase does not pay from the drawer", async () => {
    const u = userEvent.setup();
    const a = await siapBeliBeku();
    await u.click(await screen.findByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/Pengiriman belum pasti/)).toBeNull());
    const bayar = screen.getByLabelText("Bayar sekarang") as HTMLSelectElement;
    expect(bayar.value).toBe("");
    expect(screen.queryByLabelText("Jumlah dibayar")).toBeNull();   // no payment left in the form, hidden behind "Tidak"
    expect(within(bayar).getAllByRole("option").map((o) => o.getAttribute("value"))).toEqual(["", "rekening"]);
    const nomor = screen.getByLabelText("Nomor nota");
    await u.clear(nomor);
    await u.type(nomor, "INV-BL-2");
    await u.click(screen.getByRole("button", { name: /Minta persetujuan & simpan/ }));
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    await waitFor(() => expect(a.log.some((x) => x.aksi === "minta_persetujuan")).toBe(true));
    const rincian = a.log.filter((x) => x.aksi === "minta_persetujuan").at(-1)!.muatan.rincian as Record<string, unknown>;
    expect(rincian.nomor_nota).toBe("INV-BL-2");
    expect((rincian.bayar as { tempat?: string } | null)?.tempat).not.toBe("laci");
    expect(rincian.bayar).toBeNull();
  });

  it("an admin's new purchase is never built from the drawer", () => {
    const f = { bayar: { tempat: "laci", jumlah: 5, referensi: "" } } as FormBeli;
    expect(formBeliBaru(f, true).bayar).toBeNull();
    expect(formBeliBaru(f, false)).toBe(f);
    const r = { bayar: { tempat: "rekening", jumlah: 5, referensi: "" } } as FormBeli;
    expect(formBeliBaru(r, true)).toBe(r);
  });
});
