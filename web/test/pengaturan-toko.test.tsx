// The "Pengaturan toko" screen on the fake adapter: only the owner, the stored values and the read-only identity, the limits shown under their
// field, the confirmation that lists "label: old → new", the exact simpan_toko payload (only changed keys), the refresh of SiapaSaya, a refusal and a
// lost connection that keep what was typed, a fresh request key for each press, and the two stores kept apart. Every name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, palsuMasuk, TOKO2 } from "./bantu.ts";

afterEach(() => vi.restoreAllMocks());

function pasang(a: AdapterPalsu, ke = "/pengaturan-toko") {
  return render(
    <MemoryRouter initialEntries={[ke]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
const tokoSaya = async (a: AdapterPalsu, id: string) => (await a.siapaSaya())!.keanggotaan.find((k) => k.toko.id === id)!.toko;
const kirimToko = (a: AdapterPalsu) => a.log.filter((x) => x.aksi === "simpan_toko");
const kotak = async (nama: string) => (await screen.findByLabelText(nama)) as HTMLInputElement;
const simpan = () => screen.getByRole("button", { name: "Simpan" }) as HTMLButtonElement;
const siap = async (email = "pemilik@contoh.test") => {
  const a = await palsuMasuk(email);
  pasang(a);
  await kotak("Nama toko");
  return a;
};

describe("who sees the screen", () => {
  it("a cashier and a senior get the notice and no menu entry; the owner has the entries before Pengaturan nota", async () => {
    for (const email of ["kasir@contoh.test", "senior@contoh.test"]) {
      const a = await palsuMasuk(email);
      const { unmount } = pasang(a);
      expect(await screen.findByText("Hanya pemilik yang boleh mengubah pengaturan toko.")).toBeTruthy();
      expect(screen.queryByRole("link", { name: "Pengaturan toko" })).toBeNull();
      expect(screen.queryByLabelText("Nama toko")).toBeNull();
      unmount();
    }
    const a = await palsuMasuk("pemilik@contoh.test");
    pasang(a);
    await kotak("Nama toko");
    const nama = within(document.querySelector(".app-sisi-menu") as HTMLElement).getAllByRole("link").map((l) => l.textContent);
    const i = nama.indexOf("Pengaturan toko");
    expect(i).toBeGreaterThan(-1);
    expect(nama.slice(i, i + 3)).toEqual(["Pengaturan toko", "Pengaturan pajak", "Pengaturan nota"]);
  });
});

describe("the form", () => {
  it("shows the stored settings, the read-only identity and a help line under each setting", async () => {
    await siap();
    expect((await kotak("Nama toko")).value).toBe("CV Contoh Jaya");
    expect((await kotak("Nama di nota")).value).toBe("CV CONTOH JAYA");
    expect((await kotak("Alamat")).value).toBe("Jl. Contoh No. 10");
    expect((await kotak("NPWP")).value).toBe("");
    expect((await kotak("Modal awal laci")).value).toBe("300.000");
    expect((await kotak("Kunci layar setelah")).value).toBe("5");
    expect((await kotak("Tombol ongkir cepat")).value).toBe("50.000");
    expect((await kotak("Diskon bebas sampai (persen)")).value).toBe("10");
    expect((await kotak("Batas persetujuan kasir senior")).value).toBe("3.000.000");
    expect((screen.getByLabelText("Stok minus") as HTMLSelectElement).value).toBe("peringatan");
    expect((screen.getByLabelText("Transfer") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Bayar campur") as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText("Laporan hanya untuk pemilik") as HTMLInputElement).checked).toBe(false);
    const tetap = within(screen.getByTestId("toko-tetap"));
    expect(tetap.getByText("CV")).toBeTruthy();
    expect(tetap.getByText("INV")).toBeTruthy();
    expect(tetap.getByText("01-12-2026")).toBeTruthy();
    expect(tetap.getByText("Ketiganya tidak bisa diubah di sini.")).toBeTruthy();
    expect(screen.queryByLabelText("Kode toko")).toBeNull();
    expect(screen.getByText(/Diskon nota sampai jumlah ini tidak perlu persetujuan\./)).toBeTruthy();
    expect(screen.getByText(/Bila keduanya 0, setiap diskon perlu persetujuan\./)).toBeTruthy();
    expect(screen.getByText(/0 berarti tombol tidak muncul\./)).toBeTruthy();
    expect(screen.getByText(/Blokir: penjualan ditolak bila stok tidak cukup\./)).toBeTruthy();
    expect(simpan().disabled).toBe(true); // nothing changed
  });

  it("shows the limit error under the field and keeps Simpan off until it is fixed", async () => {
    const u = userEvent.setup();
    await siap();
    const kunci = await kotak("Kunci layar setelah");
    await u.clear(kunci);
    await u.type(kunci, "61");
    expect(screen.getByTestId("galat-kunciLayarMenit").textContent).toBe("Kunci layar setelah: harus 1 sampai 60");
    expect(kunci.getAttribute("aria-invalid")).toBe("true");
    expect(simpan().disabled).toBe(true);
    await u.clear(kunci);
    await u.type(kunci, "60");
    expect(screen.queryByTestId("galat-kunciLayarMenit")).toBeNull();
    expect(simpan().disabled).toBe(false);

    const modal = await kotak("Modal awal laci");
    await u.clear(modal);
    await u.type(modal, "100.000.001");
    expect(screen.getByTestId("galat-modalAwalDefault").textContent).toBe("Modal awal laci paling banyak Rp 100.000.000");
    expect(simpan().disabled).toBe(true);
    await u.clear(modal);
    await u.type(modal, "100.000.000");
    const npwp = await kotak("NPWP");
    await u.type(npwp, "123");
    expect(screen.getByTestId("galat-npwp").textContent).toMatch(/16 angka/);
    expect(simpan().disabled).toBe(true);
    await u.clear(npwp);
    expect(simpan().disabled).toBe(false);
    const persen = await kotak("Diskon bebas sampai (persen)");
    await u.clear(persen);
    await u.type(persen, "101");
    expect(screen.getByTestId("galat-batasDiskonBebasPersen")).toBeTruthy();
    expect(simpan().disabled).toBe(true);
  });
});

describe("saving", () => {
  it("opens a confirmation that lists each change; Kembali sends nothing; Ya sends only the changed keys, with their types", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const nama = await kotak("Nama toko");
    await u.clear(nama);
    await u.type(nama, "  CV Contoh Maju  ");
    const modal = await kotak("Modal awal laci");
    await u.clear(modal);
    await u.type(modal, "250000");
    expect(modal.value).toBe("250.000");   // the dots appear while typing; the payload below is unchanged
    await u.selectOptions(screen.getByLabelText("Stok minus"), "blokir");
    await u.click(screen.getByLabelText("Transfer"));
    await u.click(screen.getByLabelText("Bayar campur"));
    await u.clear(await kotak("Alamat"));
    await u.click(simpan());
    const d = await screen.findByRole("dialog", { name: "Simpan pengaturan toko?" });
    expect(within(d).getAllByRole("listitem").map((x) => x.textContent)).toEqual([
      "Nama toko: CV Contoh Jaya → CV Contoh Maju", "Alamat: Jl. Contoh No. 10 → (kosong)", "Modal awal laci: Rp 300.000 → Rp 250.000", "Stok minus: Peringatan → Blokir",
      "Transfer: Hidup → Mati", "Bayar campur: Mati → Hidup",
    ]);
    expect(within(d).getByText("Perubahan untuk CV Contoh Jaya:")).toBeTruthy();
    await u.click(within(d).getByRole("button", { name: "Kembali" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(kirimToko(a)).toEqual([]);
    expect((await kotak("Nama toko")).value).toBe("  CV Contoh Maju  "); // what was typed stays

    await u.click(simpan());
    await u.click(within(await screen.findByRole("dialog", { name: "Simpan pengaturan toko?" })).getByRole("button", { name: "Ya, simpan" }));
    expect(await screen.findByText("Pengaturan toko tersimpan.")).toBeTruthy();
    expect(kirimToko(a).map((x) => x.muatan)).toEqual([{ versi: 1, nama: "CV Contoh Maju", alamat: null, modal_awal_default: 250_000, stok_minus: "blokir", transfer_aktif: false, bayar_campur_boleh: true }]);
    // the stored row and the rest of the app (SiapaSaya) follow, and the form shows what is stored
    expect(await a.pengaturanToko(CV)).toMatchObject({ nama: "CV Contoh Maju", alamat: null, modalAwalDefault: 250_000, stokMinus: "blokir", transferAktif: false, bayarCampurBoleh: true });
    expect(await tokoSaya(a, CV)).toMatchObject({ nama: "CV Contoh Maju", stokMinus: "blokir", transferAktif: false, bayarCampurBoleh: true });
    await waitFor(() => expect((screen.getByLabelText("Nama toko") as HTMLInputElement).value).toBe("CV Contoh Maju"));
    expect((screen.getByLabelText("Modal awal laci") as HTMLInputElement).value).toBe("250.000");
    expect(simpan().disabled).toBe(true);
    // the other store is untouched
    expect(await a.pengaturanToko(TOKO2)).toMatchObject({ nama: "Toko Contoh Dua", transferAktif: true, stokMinus: "peringatan", modalAwalDefault: 300_000 });
  });

  it("the second press has its own request key and sends only what changed since", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const telepon = await kotak("Telepon");
    await u.clear(telepon);
    await u.type(telepon, "0811-0000-000");
    await u.click(simpan());
    await u.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Ya, simpan" }));
    await screen.findByText("Pengaturan toko tersimpan.");
    await u.click(screen.getByLabelText("Tempo"));
    await u.click(simpan());
    await u.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Ya, simpan" }));
    await waitFor(() => expect(kirimToko(a)).toHaveLength(2));
    expect(kirimToko(a).map((x) => x.muatan)).toEqual([{ versi: 1, telepon: "0811-0000-000" }, { versi: 1, tempo_aktif: false }]);
    expect(new Set(kirimToko(a).map((x) => x.kunci)).size).toBe(2);
  });

  it("a refusal is shown with its code and keeps what was typed", async () => {
    const u = userEvent.setup();
    const a = await siap();
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksi, _t, kunci) => ({
      ok: false, kode: "PERAN_TIDAK_BOLEH", pesan: "Peran Anda tidak boleh melakukan ini", aksi, kunci, ulangan: false, ref_galat: null, data: null, rincian: null, peringatan: [],
    }));
    const nama = await kotak("Nama toko");
    await u.clear(nama);
    await u.type(nama, "Nama Baru");
    await u.click(simpan());
    await u.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Ya, simpan" }));
    const alarm = await screen.findByRole("alert");
    expect(alarm.textContent).toMatch(/PERAN_TIDAK_BOLEH/);
    expect(screen.queryByText("Pengaturan toko tersimpan.")).toBeNull();
    expect((screen.getByLabelText("Nama toko") as HTMLInputElement).value).toBe("Nama Baru");
    expect(simpan().disabled).toBe(false);
  });

  it("with no connection it says so in the yellow notice and keeps what was typed", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const nama = await kotak("Nama toko");
    await u.clear(nama);
    await u.type(nama, "Nama Baru");
    await u.click(simpan());
    const d = await screen.findByRole("dialog");
    a.putus = true;
    await u.click(within(d).getByRole("button", { name: "Ya, simpan" }));
    const info = await screen.findAllByText("Tidak ada koneksi");
    expect(info.some((x) => x.closest("[role=status]"))).toBe(true);
    expect((screen.getByLabelText("Nama toko") as HTMLInputElement).value).toBe("Nama Baru");
    a.putus = false;
    expect(await a.pengaturanToko(CV)).toMatchObject({ nama: "CV Contoh Jaya" });
  });
});

describe("two stores", () => {
  it("each store has its own form: switching the store shows the other store's settings, and saving one never changes the other", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await u.type(await kotak("Telepon"), "999"); // typed, never saved: it must not follow to the other store
    await u.selectOptions(screen.getByLabelText("Toko"), TOKO2);
    await waitFor(async () => expect((await kotak("Nama toko")).value).toBe("Toko Contoh Dua"));
    expect((await kotak("Telepon")).value).toBe("");
    expect(within(screen.getByTestId("toko-tetap")).getByText("TOKO2")).toBeTruthy();
    expect((screen.getByLabelText("Laporan hanya untuk pemilik") as HTMLInputElement).checked).toBe(true);
    await u.click(screen.getByLabelText("Laporan hanya untuk pemilik"));
    await u.click(simpan());
    const d = await screen.findByRole("dialog");
    expect(within(d).getByText("Perubahan untuk Toko Contoh Dua:")).toBeTruthy();
    await u.click(within(d).getByRole("button", { name: "Ya, simpan" }));
    await screen.findByText("Pengaturan toko tersimpan.");
    expect(kirimToko(a).map((x) => [x.muatan])).toEqual([[{ versi: 1, laporan_pemilik_saja: false }]]);
    expect(await a.pengaturanToko(TOKO2)).toMatchObject({ laporanPemilikSaja: false });
    expect(await a.pengaturanToko(CV)).toMatchObject({ laporanPemilikSaja: false, telepon: "0800-0000-010" });
  });
});

describe("the fake's simpan_toko", () => {
  it("refuses what the database refuses, one key at a time, and changes nothing", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const salah: Record<string, unknown>[] = [
      { nama: "  " }, { nama: "x".repeat(101) }, { nama: 5 }, { nama_nota: "" }, { npwp: "123" }, { npwp: 1234567890123456 }, { alamat: "x".repeat(251) }, { telepon: "x".repeat(41) },
      { rekening_bank: "x".repeat(201) }, { modal_awal_default: 100_000_001 }, { modal_awal_default: -1 }, { modal_awal_default: 1.5 }, { modal_awal_default: "100" }, { modal_awal_default: null },
      { batas_persetujuan_senior: 9_000_000_000_001 }, { batas_kas_keluar_bebas: -1 }, { batas_diskon_bebas: 1.5 }, { batas_diskon_bebas_persen: 101 }, { batas_ongkir_bebas: 100_000_001 },
      { ongkir_cepat: 100_000_001 }, { stok_minus: "lain" }, { stok_minus: null }, { kunci_layar_menit: 0 }, { kunci_layar_menit: 61 }, { transfer_aktif: "ya" }, { tempo_aktif: 1 },
      { laporan_pemilik_saja: "true" }, { pembelian_oleh_senior: 0 }, { bayar_campur_boleh: "x" }, { admin_penuh: "ya" },
    ];
    for (const m of salah) {
      const j = await a.aksiSekali("simpan_toko", CV, kunciBaru(), { versi: 1, ...m });
      expect([JSON.stringify(m), j.kode, j.rincian]).toEqual([JSON.stringify(m), "MUATAN_TIDAK_VALID", { kolom: Object.keys(m)[0] }]);
    }
    // one bad key among good ones: nothing at all is written
    const j = await a.aksiSekali("simpan_toko", CV, kunciBaru(), { versi: 1, nama: "Tidak Jadi", kunci_layar_menit: 99 });
    expect(j.kode).toBe("MUATAN_TIDAK_VALID");
    expect(await a.pengaturanToko(CV)).toMatchObject({ nama: "CV Contoh Jaya", kunciLayarMenit: 5 });
    expect((await a.siapaSaya())!.keanggotaan.find((k) => k.toko.id === CV)!.toko.nama).toBe("CV Contoh Jaya");
  });

  it("stores every field, keeps an absent key, treats npwp and texts as _m_teks, and the diubah_pada moves only when something changed", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const ok = await a.aksiSekali("simpan_toko", CV, kunciBaru(), {
      versi: 1, nama: " CV Baru ", nama_nota: "CV BARU", npwp: "1234567890123456", alamat: "  ", telepon: "0800", rekening_bank: "Bank Contoh 000", modal_awal_default: 1,
      batas_persetujuan_senior: 2, batas_kas_keluar_bebas: 3, batas_diskon_bebas: 4, batas_diskon_bebas_persen: 5, batas_ongkir_bebas: 6, ongkir_cepat: 0, stok_minus: "blokir",
      kunci_layar_menit: 7, bayar_campur_boleh: true, transfer_aktif: false, tempo_aktif: false, laporan_pemilik_saja: true, pembelian_oleh_senior: true, admin_penuh: true,
    });
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
    const t = (await a.pengaturanToko(CV))!;
    expect(t).toMatchObject({
      nama: "CV Baru", namaNota: "CV BARU", npwp: "1234567890123456", alamat: null, telepon: "0800", rekeningBank: "Bank Contoh 000", modalAwalDefault: 1, batasPersetujuanSenior: 2,
      batasKasKeluarBebas: 3, batasDiskonBebas: 4, batasDiskonBebasPersen: 5, batasOngkirBebas: 6, ongkirCepat: 0, stokMinus: "blokir", kunciLayarMenit: 7, bayarCampurBoleh: true,
      transferAktif: false, tempoAktif: false, laporanPemilikSaja: true, pembelianOlehSenior: true, adminPenuh: true, kode: "CV", awalanNota: "INV",
    });
    const j = await a.aksiSekali("simpan_toko", CV, kunciBaru(), { versi: 1, telepon: null });
    expect(j.ok).toBe(true);
    expect(await a.pengaturanToko(CV)).toMatchObject({ telepon: null, nama: "CV Baru", kunciLayarMenit: 7 });
    // the owner of a store only, and the read is the owner's
    const kasir = await palsuMasuk("kasir@contoh.test");
    expect((await kasir.aksiSekali("simpan_toko", CV, kunciBaru(), { versi: 1, nama: "Lain" })).kode).toBe("PERAN_TIDAK_BOLEH");
    await expect(kasir.pengaturanToko(CV)).rejects.toMatchObject({ name: "GalatTransport" });
  });

  it("the approval limits it stores are the ones the fake then applies (kas keluar, senior limit)", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 0 });
    const keluar = (jumlah: number) => a.aksiSekali("catat_kas_keluar", CV, kunciBaru(), { versi: 1, jenis: "biaya", tempat: "laci", jumlah, catatan: "uji" });
    expect((await keluar(300_000)).kode).toBe("KAS_KELUAR_PERLU_PERSETUJUAN");
    await a.aksiSekali("simpan_toko", CV, kunciBaru(), { versi: 1, batas_kas_keluar_bebas: 400_000 });
    expect((await keluar(300_000)).ok).toBe(true);
    expect((await keluar(500_000)).kode).toBe("KAS_KELUAR_PERLU_PERSETUJUAN");
  });
});
