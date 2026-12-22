// The "Pengaturan pajak" screen on the fake adapter: only the owner, the list with its badges (in force today, later, replaced), the form that keeps
// "today or later" and a status nobody chose for you, the confirmation that names the store, the payload that carries every other parameter forward
// from the row in force on the chosen date, refusals and a lost connection that keep what was typed, and the fake's tambah_pengaturan_pajak with
// the database's refusals. Every name and number is invented.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { kunciBaru } from "../src/data/kirim.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2 } from "./bantu.ts";

// the device's date (what "today" is on the screen) is the fake's: 2026-12-07 WIB
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: SEKARANG }); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

/** A fake whose database clock moves on a second at each look, so two rows never share an instant (as the database's unique index needs). */
async function palsu(email = "pemilik@contoh.test"): Promise<AdapterPalsu> {
  let t = SEKARANG.getTime();
  const a = new AdapterPalsu({ sekarang: () => new Date((t += 1000)) });
  await a.masuk(email, "sandi123");
  return a;
}
function pasang(a: AdapterPalsu) {
  return render(
    <MemoryRouter initialEntries={["/pengaturan-pajak"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
const tambahPajak = (a: AdapterPalsu) => a.log.filter((x) => x.aksi === "tambah_pengaturan_pajak");
const baris = () => screen.getAllByTestId("pajak-baris");
const teksBaris = (r: HTMLElement) => [...r.querySelectorAll("td")].map((c) => c.textContent);
const tanggal = (v: string) => fireEvent.change(screen.getByLabelText("Berlaku mulai"), { target: { value: v } });
const tombolTambah = () => screen.getByRole("button", { name: "Tambah" }) as HTMLButtonElement;
const siap = async (a: AdapterPalsu) => { pasang(a); await screen.findByLabelText("Berlaku mulai"); };
/** A row in force today with parameters that are not the defaults, made as the owner. */
const barisTakBawaan = async (a: AdapterPalsu, lain: Record<string, unknown> = {}) => {
  const j = await a.aksiSekali("tambah_pengaturan_pajak", CV, kunciBaru(), {
    versi: 1, berlaku_mulai: "2026-12-07", pkp: true, tarif_ppn_bp: 1100, dpp_pembilang: 1, dpp_penyebut: 1, aturan_pembulatan: "urutan_brief", dasar_ppn_faktur: "total",
    dasar_ppn_eceran: "per_baris", koreksi_bulan_lalu_kurangi_ppn: true, komisi_dasar_persen: 40, komisi_tarif_bp: 250, komisi_kode_objek: "24-104-99",
    kode_transaksi_default: "07", ppn_ongkir_dikreditkan: true, catatan: "catatan lama", ...lain,
  });
  expect(j.ok, JSON.stringify(j)).toBe(true);
};
const PARAMETER = {
  tarif_ppn_bp: 1100, dpp_pembilang: 1, dpp_penyebut: 1, aturan_pembulatan: "urutan_brief", dasar_ppn_faktur: "total", dasar_ppn_eceran: "per_baris", koreksi_bulan_lalu_kurangi_ppn: true,
  komisi_dasar_persen: 40, komisi_tarif_bp: 250, komisi_kode_objek: "24-104-99", kode_transaksi_default: "07", ppn_ongkir_dikreditkan: true, komisi_selisih_penuh: false,
};

const BAWAAN_KOMISI = { komisi_dasar_persen: 50, komisi_tarif_bp: 500, komisi_kode_objek: null };

describe("who sees the screen", () => {
  it("a cashier and a senior get the notice and no menu entry", async () => {
    for (const email of ["kasir@contoh.test", "senior@contoh.test"]) {
      const a = await palsu(email);
      const { unmount } = pasang(a);
      expect(await screen.findByText("Hanya pemilik yang boleh mengubah pengaturan pajak.")).toBeTruthy();
      expect(screen.queryByRole("link", { name: "Pengaturan pajak" })).toBeNull();
      expect(screen.queryByLabelText("Berlaku mulai")).toBeNull();
      unmount();
    }
  });
});

describe("the list", () => {
  it("shows the stored row with its numbers and marks the one in force today", async () => {
    await siap(await palsu());
    expect(baris()).toHaveLength(1);
    expect(teksBaris(baris()[0]!)).toEqual(["01-01-2026", "PKP", "PPN 12% · DPP 11/12", "Tidak", "Dasar 50% · Tarif 5%", "", "Berlaku sekarang"]);
  });

  it("a Non-PKP row has no PPN text; later rows are 'Akan berlaku'; newest date first", async () => {
    const a = await palsu();
    await a.aksiSekali("tambah_pengaturan_pajak", CV, kunciBaru(), { versi: 1, berlaku_mulai: "2027-01-15", pkp: false, catatan: "kembali Non-PKP" });
    await a.aksiSekali("tambah_pengaturan_pajak", CV, kunciBaru(), { versi: 1, berlaku_mulai: "2026-12-07", pkp: true, tarif_ppn_bp: 1150, catatan: null });
    await siap(a);
    expect(baris().map(teksBaris)).toEqual([
      ["15-01-2027", "Non-PKP", "–", "Tidak", "Dasar 50% · Tarif 5%", "kembali Non-PKP", "Akan berlaku"],
      ["07-12-2026", "PKP", "PPN 11,5% · DPP 11/12", "Tidak", "Dasar 50% · Tarif 5%", "", "Berlaku sekarang"],
      ["01-01-2026", "PKP", "PPN 12% · DPP 11/12", "Tidak", "Dasar 50% · Tarif 5%", "", ""],
    ]);
  });

  it("two rows with the same date: only the later-made one counts, the other is 'Diganti'", async () => {
    const a = await palsu();
    await a.aksiSekali("tambah_pengaturan_pajak", CV, kunciBaru(), { versi: 1, berlaku_mulai: "2026-12-07", pkp: false, catatan: "yang pertama" });
    await a.aksiSekali("tambah_pengaturan_pajak", CV, kunciBaru(), { versi: 1, berlaku_mulai: "2026-12-07", pkp: true, catatan: "yang kedua" });
    await siap(a);
    expect(baris().map((r) => [teksBaris(r)[5], r.getAttribute("data-status")])).toEqual([["yang kedua", "berlaku"], ["yang pertama", "diganti"], ["", "lalu"]]);
    expect(within(baris()[1]!).getByText("Diganti")).toBeTruthy();
  });

  it("a store with no row says so", async () => {
    const a = await palsu();
    a.beli.pajak[CV] = [];
    await siap(a);
    expect(screen.getByTestId("pajak-kosong").textContent).toBe("Toko ini belum punya pengaturan pajak.");
  });
});

describe("the form", () => {
  it("starts with nothing chosen and Tambah off; a date before today is refused under the field; today is fine", async () => {
    await siap(await palsu());
    expect((screen.getByLabelText("PKP") as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText("Non-PKP") as HTMLInputElement).checked).toBe(false);
    expect(tombolTambah().disabled).toBe(true);
    const u = userEvent.setup();
    await u.click(screen.getByLabelText("PKP"));
    expect(tombolTambah().disabled).toBe(true); // no date yet
    tanggal("2026-12-06");
    expect(screen.getByTestId("galat-tanggal").textContent).toBe("Tanggal berlaku tidak boleh sebelum hari ini (07-12-2026)");
    expect(tombolTambah().disabled).toBe(true);
    tanggal("2026-12-07");
    expect(screen.queryByTestId("galat-tanggal")).toBeNull();
    expect(tombolTambah().disabled).toBe(false);
    fireEvent.change(screen.getByLabelText("Catatan (boleh kosong)"), { target: { value: "x".repeat(201) } });
    expect(screen.getByTestId("galat-catatan").textContent).toBe("Catatan paling banyak 200 karakter");
    expect(tombolTambah().disabled).toBe(true);
  });
});

describe("adding a row", () => {
  it("carries every parameter of the row in force on the date, asks first, then reloads, clears the form and says so", async () => {
    const u = userEvent.setup();
    const a = await palsu();
    await barisTakBawaan(a);
    await siap(a);
    tanggal("2026-12-20");
    await u.click(screen.getByLabelText("Non-PKP"));
    await u.type(screen.getByLabelText("Catatan (boleh kosong)"), "  Toko kembali Non-PKP ");
    await u.click(tombolTambah());
    const d = await screen.findByRole("dialog", { name: "Tambah pengaturan pajak?" });
    expect(within(d).getAllByText(/./).map((x) => x.textContent).filter((x) => x && x.length > 25 && !x.includes("Tambah"))).toEqual([
      "Mulai 20-12-2026, setiap nota baru CV Contoh Jaya dihitung tanpa PPN (Non-PKP).",
      "PPh 21 komisi: Dasar 40% · Tarif 2,5% · Kode 24-104-99. Komisi Rp 1.000.000 dipotong PPh 21 Rp 10.000.",
      "Pengaturan pajak tidak bisa dihapus atau diubah sesudahnya, dan nota yang sudah tersimpan tidak ikut berubah. Kalau salah, tambahkan pengaturan baru dengan tanggal yang sama: yang dibuat terakhir yang berlaku.",
    ]);
    expect(tambahPajak(a)).toHaveLength(1); // only the setup row so far
    await u.click(within(d).getByRole("button", { name: "Kembali" }));
    expect(tambahPajak(a)).toHaveLength(1);
    expect((screen.getByLabelText("Berlaku mulai") as HTMLInputElement).value).toBe("2026-12-20"); // kept

    await u.click(tombolTambah());
    await u.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Ya, tambahkan" }));
    expect(await screen.findByText("Pengaturan pajak ditambahkan.")).toBeTruthy();
    expect(tambahPajak(a).at(-1)!.muatan).toEqual({ versi: 1, berlaku_mulai: "2026-12-20", pkp: false, ...PARAMETER, catatan: "Toko kembali Non-PKP" });
    expect(tambahPajak(a).at(-1)!.muatan).not.toHaveProperty("harga_termasuk_ppn");
    expect(tambahPajak(a).at(-1)!.muatan).not.toHaveProperty("berlaku_surut");
    // the stored row has the parameters of the row it copied
    const simpanan = (await a.pengaturanPajak(CV)).find((p) => p.berlakuMulai === "2026-12-20")!;
    expect(simpanan).toMatchObject({ pkp: false, tarifPpnBp: 1100, dppPembilang: 1, dppPenyebut: 1, aturanPembulatan: "urutan_brief", dasarPpnFaktur: "total", dasarPpnEceran: "per_baris",
      koreksiBulanLaluKurangiPpn: true, komisiDasarPersen: 40, komisiTarifBp: 250, komisiKodeObjek: "24-104-99", kodeTransaksiDefault: "07", ppnOngkirDikreditkan: true,
      hargaTermasukPpn: true, berlakuSurut: false, catatan: "Toko kembali Non-PKP" });
    // the list is read again, the form is empty
    await waitFor(() => expect(baris().map(teksBaris)).toHaveLength(3));
    expect(baris().map((r) => [teksBaris(r)[0], r.getAttribute("data-status")])).toEqual([["20-12-2026", "akan"], ["07-12-2026", "berlaku"], ["01-01-2026", "lalu"]]);
    expect((screen.getByLabelText("Berlaku mulai") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Non-PKP") as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText("Catatan (boleh kosong)") as HTMLInputElement).value).toBe("");
    // the other store has its own rows
    expect((await a.pengaturanPajak(TOKO2)).map((p) => [p.berlakuMulai, p.pkp])).toEqual([["2026-01-01", false]]);
  });

  it("the confirmation says so when the status does not change, and names the PPN of the row it copies", async () => {
    const u = userEvent.setup();
    const a = await palsu();
    await barisTakBawaan(a);
    await siap(a);
    tanggal("2026-12-25");
    await u.click(screen.getByLabelText("PKP"));
    await u.click(tombolTambah());
    const d = await screen.findByRole("dialog");
    expect(within(d).getByText("Mulai 25-12-2026, setiap nota baru CV Contoh Jaya dihitung sebagai PKP dengan PPN 11% (DPP 1/1).")).toBeTruthy();
    expect(within(d).getByText("Status tidak berubah: pada tanggal itu CV Contoh Jaya sudah PKP.")).toBeTruthy();
  });

  it("copies from the row in force on the CHOSEN date, and from no row when none is in force (only versi, date, pkp, the commission settings and note go)", async () => {
    const u = userEvent.setup();
    const a = await palsu();
    a.beli.pajak[CV] = [];
    await barisTakBawaan(a, { berlaku_mulai: "2027-03-01" }); // starts later than the date chosen below: nothing is in force on 2026-12-10
    await siap(a);
    tanggal("2026-12-10");
    await u.click(screen.getByLabelText("PKP"));
    await u.click(tombolTambah());
    await u.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Ya, tambahkan" }));
    await screen.findByText("Pengaturan pajak ditambahkan.");
    expect(tambahPajak(a).at(-1)!.muatan).toEqual({ versi: 1, berlaku_mulai: "2026-12-10", pkp: true, komisi_selisih_penuh: false, ...BAWAAN_KOMISI, catatan: null });
    tanggal("2027-03-01");
    await u.click(screen.getByLabelText("Non-PKP"));
    await u.click(tombolTambah());
    await u.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Ya, tambahkan" }));
    await waitFor(() => expect(tambahPajak(a)).toHaveLength(3));
    expect(tambahPajak(a).at(-1)!.muatan).toMatchObject({ berlaku_mulai: "2027-03-01", pkp: false, ...PARAMETER });
  });

  it("a store with no row in force sends only versi, date, pkp, the commission settings and note; the database fills its other defaults", async () => {
    const u = userEvent.setup();
    const a = await palsu();
    a.beli.pajak[CV] = [];
    await siap(a);
    tanggal("2026-12-07");
    await u.click(screen.getByLabelText("PKP"));
    await u.click(tombolTambah());
    const d = await screen.findByRole("dialog");
    expect(within(d).getByText("Mulai 07-12-2026, setiap nota baru CV Contoh Jaya dihitung sebagai PKP dengan PPN 12% (DPP 11/12).")).toBeTruthy();
    expect(within(d).queryByText(/Status tidak berubah/)).toBeNull();
    await u.click(within(d).getByRole("button", { name: "Ya, tambahkan" }));
    await screen.findByText("Pengaturan pajak ditambahkan.");
    expect(tambahPajak(a).map((x) => x.muatan)).toEqual([{ versi: 1, berlaku_mulai: "2026-12-07", pkp: true, komisi_selisih_penuh: false, ...BAWAAN_KOMISI, catatan: null }]);
    expect((await a.pengaturanPajak(CV))[0]).toMatchObject({ tarifPpnBp: 1200, dppPembilang: 11, dppPenyebut: 12, komisiTarifBp: 500, kodeTransaksiDefault: "04", hargaTermasukPpn: true });
    expect(baris().map((r) => r.getAttribute("data-status"))).toEqual(["berlaku"]);
  });

  it("adding a second row on the same date marks the first 'Diganti' and copies from the first", async () => {
    const u = userEvent.setup();
    const a = await palsu();
    await siap(a);
    for (const [pkp, catatan] of [["PKP", "pertama"], ["Non-PKP", "kedua"]] as const) {
      tanggal("2026-12-30");
      await u.click(screen.getByLabelText(pkp));
      await u.type(screen.getByLabelText("Catatan (boleh kosong)"), catatan);
      await u.click(tombolTambah());
      await u.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Ya, tambahkan" }));
      await waitFor(() => expect(tambahPajak(a)).toHaveLength(pkp === "PKP" ? 1 : 2));
      await waitFor(() => expect((screen.getByLabelText("Catatan (boleh kosong)") as HTMLInputElement).value).toBe(""));
    }
    expect(baris().map((r) => [teksBaris(r)[5], r.getAttribute("data-status")])).toEqual([["kedua", "akan"], ["pertama", "diganti"], ["", "berlaku"]]);
  });

  it("a refusal is shown with its code and keeps what was typed", async () => {
    const u = userEvent.setup();
    const a = await palsu();
    await siap(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksi, _t, kunci) => ({
      ok: false, kode: "TANGGAL_BERLAKU_LAMPAU", pesan: "Tanggal berlaku tidak boleh lampau", aksi, kunci, ulangan: false, ref_galat: null, data: null,
      rincian: { berlaku_mulai: "2026-12-07", hari_ini: "2026-12-08" }, peringatan: [],
    }));
    tanggal("2026-12-07");
    await u.click(screen.getByLabelText("PKP"));
    await u.type(screen.getByLabelText("Catatan (boleh kosong)"), "uji");
    await u.click(tombolTambah());
    await u.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Ya, tambahkan" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/TANGGAL_BERLAKU_LAMPAU/);
    expect((screen.getByLabelText("Berlaku mulai") as HTMLInputElement).value).toBe("2026-12-07");
    expect((screen.getByLabelText("PKP") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Catatan (boleh kosong)") as HTMLInputElement).value).toBe("uji");
    expect(baris()).toHaveLength(1);
  });

  it("with no connection it says so in the yellow notice and keeps what was typed", async () => {
    const u = userEvent.setup();
    const a = await palsu();
    await siap(a);
    tanggal("2026-12-07");
    await u.click(screen.getByLabelText("Non-PKP"));
    await u.click(tombolTambah());
    const d = await screen.findByRole("dialog");
    a.putus = true;
    await u.click(within(d).getByRole("button", { name: "Ya, tambahkan" }));
    const info = await screen.findAllByText("Tidak ada koneksi");
    expect(info.some((x) => x.closest("[role=status]"))).toBe(true);
    expect((screen.getByLabelText("Berlaku mulai") as HTMLInputElement).value).toBe("2026-12-07");
    expect((screen.getByLabelText("Non-PKP") as HTMLInputElement).checked).toBe(true);
    a.putus = false;
    expect(await a.pengaturanPajak(CV)).toHaveLength(1);
  });
});

describe("the fake's tambah_pengaturan_pajak", () => {
  const kirim = (a: AdapterPalsu, m: Record<string, unknown>, toko = CV) => a.aksiSekali("tambah_pengaturan_pajak", toko, kunciBaru(), { versi: 1, ...m });

  it("refuses what the database refuses, and adds nothing", async () => {
    const a = await palsu();
    const dasar = { berlaku_mulai: "2026-12-07", pkp: true };
    const sebelum = (await a.pengaturanPajak(CV)).length;
    const salah: [Record<string, unknown>, string, Record<string, unknown> | null][] = [
      [{ ...dasar, berlaku_mulai: "2026-12-06" }, "TANGGAL_BERLAKU_LAMPAU", { berlaku_mulai: "2026-12-06", hari_ini: "2026-12-07" }],
      [{ ...dasar, berlaku_mulai: undefined }, "MUATAN_TIDAK_VALID", { kolom: "berlaku_mulai" }],
      [{ ...dasar, berlaku_mulai: "2026-02-30" }, "MUATAN_TIDAK_VALID", { kolom: "berlaku_mulai" }],
      [{ ...dasar, berlaku_mulai: 20261207 }, "MUATAN_TIDAK_VALID", { kolom: "berlaku_mulai" }],
      [{ ...dasar, pkp: undefined }, "MUATAN_TIDAK_VALID", { kolom: "pkp" }],
      [{ ...dasar, pkp: "ya" }, "MUATAN_TIDAK_VALID", { kolom: "pkp" }],
      [{ ...dasar, berlaku_surut: true }, "PERSETUJUAN_BELUM_DIDUKUNG", { kolom: "berlaku_surut" }],
      [{ ...dasar, harga_termasuk_ppn: false }, "PENGATURAN_PAJAK_TIDAK_DIDUKUNG", { kolom: "harga_termasuk_ppn" }],
      [{ ...dasar, tarif_ppn_bp: 10001 }, "MUATAN_TIDAK_VALID", { kolom: "tarif_ppn_bp" }],
      [{ ...dasar, tarif_ppn_bp: 12.5 }, "MUATAN_TIDAK_VALID", { kolom: "tarif_ppn_bp" }],
      [{ ...dasar, dpp_pembilang: 0 }, "MUATAN_TIDAK_VALID", { kolom: "dpp_pembilang" }],
      [{ ...dasar, dpp_penyebut: 1001 }, "MUATAN_TIDAK_VALID", { kolom: "dpp_penyebut" }],
      [{ ...dasar, dpp_pembilang: 12, dpp_penyebut: 11 }, "MUATAN_TIDAK_VALID", { kolom: "dpp_penyebut" }],
      [{ ...dasar, aturan_pembulatan: "lain" }, "MUATAN_TIDAK_VALID", { kolom: "aturan_pembulatan" }],
      [{ ...dasar, dasar_ppn_faktur: "lain" }, "MUATAN_TIDAK_VALID", { kolom: "dasar_ppn_faktur" }],
      [{ ...dasar, dasar_ppn_eceran: 1 }, "MUATAN_TIDAK_VALID", { kolom: "dasar_ppn_eceran" }],
      [{ ...dasar, koreksi_bulan_lalu_kurangi_ppn: "ya" }, "MUATAN_TIDAK_VALID", { kolom: "koreksi_bulan_lalu_kurangi_ppn" }],
      [{ ...dasar, komisi_dasar_persen: 101 }, "MUATAN_TIDAK_VALID", { kolom: "komisi_dasar_persen" }],
      [{ ...dasar, komisi_tarif_bp: -1 }, "MUATAN_TIDAK_VALID", { kolom: "komisi_tarif_bp" }],
      [{ ...dasar, komisi_kode_objek: "x".repeat(21) }, "MUATAN_TIDAK_VALID", { kolom: "komisi_kode_objek" }],
      [{ ...dasar, kode_transaksi_default: "4" }, "MUATAN_TIDAK_VALID", { kolom: "kode_transaksi_default" }],
      [{ ...dasar, kode_transaksi_default: "ab" }, "MUATAN_TIDAK_VALID", { kolom: "kode_transaksi_default" }],
      [{ ...dasar, ppn_ongkir_dikreditkan: "x" }, "MUATAN_TIDAK_VALID", { kolom: "ppn_ongkir_dikreditkan" }],
      [{ ...dasar, catatan: "x".repeat(201) }, "MUATAN_TIDAK_VALID", { kolom: "catatan" }],
    ];
    for (const [m, kode, rincian] of salah) {
      const j = await kirim(a, m);
      expect([JSON.stringify(m), j.kode, j.rincian]).toEqual([JSON.stringify(m), kode, rincian]);
    }
    expect(await a.pengaturanPajak(CV)).toHaveLength(sebelum);
  });

  it("fills the database's defaults for what is absent, trims the note, and takes today's date", async () => {
    const a = await palsu();
    const j = await kirim(a, { berlaku_mulai: "2026-12-07", pkp: false, catatan: "  uji  ", komisi_kode_objek: "  " });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect((await a.pengaturanPajak(CV)).at(-1)).toMatchObject({
      berlakuMulai: "2026-12-07", pkp: false, tarifPpnBp: 1200, dppPembilang: 11, dppPenyebut: 12, hargaTermasukPpn: true, aturanPembulatan: "urutan_coretax", dasarPpnFaktur: "per_baris",
      dasarPpnEceran: "total", koreksiBulanLaluKurangiPpn: false, komisiDasarPersen: 50, komisiTarifBp: 500, komisiKodeObjek: null, kodeTransaksiDefault: "04",
      ppnOngkirDikreditkan: false, catatan: "uji", berlakuSurut: false,
    });
  });

  it("is the owner's, in the store of the envelope only", async () => {
    const senior = await palsu("senior@contoh.test");
    expect((await kirim(senior, { berlaku_mulai: "2026-12-07", pkp: true })).kode).toBe("PERAN_TIDAK_BOLEH");
    const a = await palsu();
    await kirim(a, { berlaku_mulai: "2026-12-07", pkp: false, catatan: "hanya CV" });
    expect((await a.pengaturanPajak(CV)).some((p) => p.catatan === "hanya CV")).toBe(true);
    expect((await a.pengaturanPajak(TOKO2)).some((p) => p.catatan === "hanya CV")).toBe(false);
  });
});

describe("the switch 'Komisi dari selisih penuh' ([rev 3.52], decision 387)", () => {
  const SAKLAR = "Komisi dari selisih penuh (PPN di dalam selisih ditanggung toko)";
  const saklar = () => screen.getByRole("checkbox", { name: SAKLAR }) as HTMLInputElement;
  const kirim = (a: AdapterPalsu, m: Record<string, unknown>) => a.aksiSekali("tambah_pengaturan_pajak", CV, kunciBaru(), { versi: 1, ...m });

  it("is empty where no row has it, with its helper text; the list shows 'Tidak'", async () => {
    await siap(await palsu());
    expect(saklar().checked).toBe(false);
    expect(screen.getByText("Kosong: komisi tukang = selisih harga tanpa PPN-nya. Hanya berpengaruh saat toko PKP.")).toBeTruthy();
    expect(screen.getByTestId("pajak-selisih-penuh").textContent).toBe("Tidak");
  });

  it("is pre-filled from the row now in force, is always sent, and a new row does not reset it", async () => {
    const u = userEvent.setup();
    const a = await palsu();
    await barisTakBawaan(a, { komisi_selisih_penuh: true });
    await siap(a);
    expect(screen.getAllByTestId("pajak-selisih-penuh").map((c) => c.textContent)).toEqual(["Ya", "Tidak"]);
    expect(saklar().checked).toBe(true);
    tanggal("2026-12-20");
    await u.click(screen.getByLabelText("Non-PKP"));
    await u.click(tombolTambah());
    await u.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Ya, tambahkan" }));
    await screen.findByText("Pengaturan pajak ditambahkan.");
    expect(tambahPajak(a).at(-1)!.muatan).toMatchObject({ komisi_selisih_penuh: true, pkp: false });
    expect((await a.pengaturanPajak(CV)).find((p) => p.berlakuMulai === "2026-12-20")!.komisiSelisihPenuh).toBe(true);
    // the list shows the new row too, and the form (empty again) is pre-filled from the row now in force
    await waitFor(() => expect(baris().map((r) => teksBaris(r)[3])).toEqual(["Ya", "Ya", "Tidak"]));
    expect(saklar().checked).toBe(true);
  });

  it("can be switched on or off in the new row and the choice goes to the database", async () => {
    const u = userEvent.setup();
    const a = await palsu();
    await siap(a);
    tanggal("2026-12-21");
    await u.click(screen.getByLabelText("PKP"));
    await u.click(saklar());
    expect(saklar().checked).toBe(true);
    await u.click(tombolTambah());
    await u.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Ya, tambahkan" }));
    await screen.findByText("Pengaturan pajak ditambahkan.");
    expect(tambahPajak(a).at(-1)!.muatan).toMatchObject({ komisi_selisih_penuh: true });
    expect((await a.pengaturanPajak(CV)).at(-1)!.komisiSelisihPenuh).toBe(true);
    // off again on the next row: on its date the row of 2026-12-21 is in force, so the switch shows it on until it is cleared
    await waitFor(() => expect(saklar().checked).toBe(false));   // no date chosen: the row in force today is the old one, which has it off
    tanggal("2026-12-22");
    expect(saklar().checked).toBe(true);
    await u.click(saklar());
    await u.click(screen.getByLabelText("PKP"));
    await u.click(tombolTambah());
    await u.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Ya, tambahkan" }));
    await waitFor(() => expect(tambahPajak(a)).toHaveLength(2));
    expect(tambahPajak(a).at(-1)!.muatan).toMatchObject({ komisi_selisih_penuh: false });
  });

  it("follows the row in force on the chosen date while it is not touched", async () => {
    const a = await palsu();
    await barisTakBawaan(a, { komisi_selisih_penuh: true, berlaku_mulai: "2027-03-01" });   // starts later; the row of 2026-01-01 has it off
    await siap(a);
    expect(saklar().checked).toBe(false);
    tanggal("2027-04-01");
    expect(saklar().checked).toBe(true);
    tanggal("2026-12-10");
    expect(saklar().checked).toBe(false);
  });

  it("the fake: false when absent, true stored, anything but a boolean refused", async () => {
    const a = await palsu();
    const j1 = await kirim(a, { berlaku_mulai: "2026-12-07", pkp: true });
    expect(j1.ok).toBe(true);
    expect((await a.pengaturanPajak(CV)).at(-1)!.komisiSelisihPenuh).toBe(false);
    const j2 = await kirim(a, { berlaku_mulai: "2026-12-08", pkp: true, komisi_selisih_penuh: true });
    expect(j2.ok).toBe(true);
    expect((j2.data as { pengaturan_pajak: { komisi_selisih_penuh: boolean } }).pengaturan_pajak.komisi_selisih_penuh).toBe(true);
    expect((await a.pengaturanPajak(CV)).at(-1)!.komisiSelisihPenuh).toBe(true);
    const j3 = await kirim(a, { berlaku_mulai: "2026-12-09", pkp: true, komisi_selisih_penuh: "ya" });
    expect(j3.kode).toBe("MUATAN_TIDAK_VALID");
  });
});

describe("the PPh 21 on commissions ([rev 3.54])", () => {
  const kotakDasar = () => screen.getByLabelText("Dasar PPh 21 komisi (%)") as HTMLInputElement;
  const kotakTarif = () => screen.getByLabelText("Tarif PPh 21 komisi (%)") as HTMLInputElement;
  const kotakKode = () => screen.getByLabelText("Kode objek pajak") as HTMLInputElement;
  const contoh = () => screen.getByTestId("pajak-contoh-pph").textContent;
  const isi = (k: HTMLInputElement, v: string) => fireEvent.change(k, { target: { value: v } });
  async function kirimkan(u: ReturnType<typeof userEvent.setup>) {
    await u.click(tombolTambah());
    const d = await screen.findByRole("dialog");
    const teks = d.textContent!;
    await u.click(within(d).getByRole("button", { name: "Ya, tambahkan" }));
    await screen.findByText("Pengaturan pajak ditambahkan.");
    return teks;
  }

  it("is prefilled from the row in force on the chosen date, with 50 and 5 when there is none", async () => {
    const a = await palsu();
    a.beli.pajak[CV] = [];
    await barisTakBawaan(a, { berlaku_mulai: "2027-03-01" });
    await siap(a);
    expect([kotakDasar().value, kotakTarif().value, kotakKode().value]).toEqual(["50", "5", ""]);
    tanggal("2027-04-01");
    expect([kotakDasar().value, kotakTarif().value, kotakKode().value]).toEqual(["40", "2,5", "24-104-99"]);
    expect(contoh()).toBe("Komisi Rp 1.000.000 dipotong PPh 21 Rp 10.000");
  });

  it("sends exactly what the boxes show, shows it in the confirmation with the example and in the list", async () => {
    const u = userEvent.setup();
    const a = await palsu();
    await siap(a);
    tanggal("2026-12-20");
    await u.click(screen.getByLabelText("PKP"));
    expect(contoh()).toBe("Komisi Rp 1.000.000 dipotong PPh 21 Rp 25.000");
    isi(kotakDasar(), "50");
    isi(kotakTarif(), "2,75");
    isi(kotakKode(), "  21-100-07 ");
    const teks = await kirimkan(u);
    expect(teks).toContain("PPh 21 komisi: Dasar 50% · Tarif 2,75% · Kode 21-100-07. Komisi Rp 1.000.000 dipotong PPh 21 Rp 13.750.");
    expect(tambahPajak(a).at(-1)!.muatan).toMatchObject({ komisi_dasar_persen: 50, komisi_tarif_bp: 275, komisi_kode_objek: "21-100-07" });
    await waitFor(() => expect(screen.getAllByTestId("pajak-komisi-pph").map((c) => c.textContent)).toEqual(["Dasar 50% · Tarif 2,75% · Kode 21-100-07", "Dasar 50% · Tarif 5%"]));
  });

  it("a row another device added since the page was opened is read first: nothing is sent, the list and the boxes follow it, and a second Tambah sends its rate", async () => {
    const u = userEvent.setup();
    const a = await palsu();
    await siap(a);
    await barisTakBawaan(a, { pkp: false });   // from the phone: 40 %, tarif 2,5 %
    const n = tambahPajak(a).length;
    tanggal("2027-01-17");
    await u.click(screen.getByLabelText("PKP"));
    await u.click(tombolTambah());
    await u.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Ya, tambahkan" }));
    await screen.findByText("Pengaturan pajak baru saja berubah dari perangkat lain. Periksa lagi isinya, lalu tekan Tambah.");
    expect(tambahPajak(a)).toHaveLength(n);
    expect([kotakDasar().value, kotakTarif().value, kotakKode().value]).toEqual(["40", "2,5", "24-104-99"]);
    expect((screen.getByLabelText("Berlaku mulai") as HTMLInputElement).value).toBe("2027-01-17");
    await kirimkan(u);
    expect(tambahPajak(a).at(-1)!.muatan).toMatchObject({ berlaku_mulai: "2027-01-17", pkp: true, komisi_dasar_persen: 40, komisi_tarif_bp: 250 });
  });

  it("the confirmation says that a later row already there brings its own PPh 21 back, and only when it differs", async () => {
    const u = userEvent.setup();
    const a = await palsu();
    await barisTakBawaan(a, { berlaku_mulai: "2027-01-17", komisi_dasar_persen: 50, komisi_tarif_bp: 500, komisi_kode_objek: null });
    await siap(a);
    tanggal("2027-01-03");
    await u.click(screen.getByLabelText("Non-PKP"));
    await u.click(tombolTambah());
    expect((await screen.findByRole("dialog")).textContent).toContain("Tetapi mulai 17-01-2027 berlaku pengaturan yang sudah ada (PKP, PPN 11% · DPP 1/1).");
    await u.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Kembali" }));
    isi(kotakTarif(), "2,5");
    expect(await kirimkan(u)).toContain("Tetapi mulai 17-01-2027 berlaku pengaturan yang sudah ada (PKP, PPN 11% · DPP 1/1; PPh 21 komisi Dasar 50% · Tarif 5%).");
  });

  it("0 % is allowed and says the commission is paid in full; a cleared code is sent as null", async () => {
    const u = userEvent.setup();
    const a = await palsu();
    await barisTakBawaan(a);
    await siap(a);
    tanggal("2026-12-20");
    await u.click(screen.getByLabelText("Non-PKP"));
    isi(kotakTarif(), "0");
    isi(kotakKode(), "");
    expect(contoh()).toBe("Komisi dibayar penuh, tanpa potongan PPh 21");
    expect(await kirimkan(u)).toContain("Komisi dibayar penuh, tanpa potongan PPh 21.");
    expect(tambahPajak(a).at(-1)!.muatan).toMatchObject({ komisi_dasar_persen: 40, komisi_tarif_bp: 0, komisi_kode_objek: null });
  });

  it("refuses what cannot be stored, under the field, and Tambah waits", async () => {
    const u = userEvent.setup();
    await siap(await palsu());
    tanggal("2026-12-20");
    await u.click(screen.getByLabelText("PKP"));
    for (const [kotak, nilai, kunci] of [
      [kotakDasar, "101", "komisiDasar"], [kotakDasar, "2,5", "komisiDasar"], [kotakDasar, "", "komisiDasar"],
      [kotakTarif, "2,555", "komisiTarif"], [kotakTarif, "100,01", "komisiTarif"], [kotakTarif, "", "komisiTarif"], [kotakKode, "x".repeat(21), "komisiKode"],
    ] as const) {
      const lama = kotak().value;
      isi(kotak(), nilai);
      expect(screen.getByTestId(`galat-${kunci}`), nilai).toBeTruthy();
      expect(tombolTambah().disabled, nilai).toBe(true);
      isi(kotak(), lama);
      expect(tombolTambah().disabled).toBe(false);
    }
  });
});
