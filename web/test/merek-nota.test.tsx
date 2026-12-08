// [rev 3.13] The store's brand and nota message: the owner's settings screen (Pengaturan nota) saves and shows
// them, the printed nota shows the brand line and the message lines before "Terima kasih", a store without a
// brand prints as before, a nota keeps what it was saved with (a reprint from the print list too), and the print
// waits for the brand font. Every name and text here is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { kwitansiUntukCetak, notaUntukCetak } from "../src/data/cetak.ts";
import type { NotaLengkap } from "../src/data/jenis.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { fontMerekSiap, Kertas, KertasKwitansi } from "../src/komponen/Kertas.tsx";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2, muatanTunai, palsuMasuk, satuanDari } from "./bantu.ts";

function pasang(a: AdapterPalsu, ke: string) {
  return render(
    <MemoryRouter initialEntries={[ke]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}

/** A cash nota of one HPL sheet in the CV (370,000 for 2, as cetak.test.ts). */
async function jualCv(a: AdapterPalsu, ekstra: Record<string, unknown> = {}): Promise<NotaLengkap> {
  const s = await satuanDari(a, CV, "HPL-0001");
  const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "2", 370_000, ekstra));
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return (j.data as { nota: NotaLengkap }).nota;
}
const setel = async (a: AdapterPalsu, m: Record<string, unknown>, toko = CV) => {
  const j = await a.aksiSekali("simpan_toko", toko, kunciBaru(), { versi: 1, ...m });
  expect(j.ok, JSON.stringify(j)).toBe(true);
};
const tokoSaya = async (a: AdapterPalsu, id: string) => (await a.siapaSaya())!.keanggotaan.find((k) => k.toko.id === id)!.toko;

afterEach(() => vi.restoreAllMocks());

describe("Pengaturan nota (the owner's screen)", () => {
  it("saves the brand and the message as the database stores them, with a live counter and a preview", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("pemilik@contoh.test");
    pasang(a, "/pengaturan-nota");
    const merek = await screen.findByLabelText(/Merek di nota/);
    expect(screen.getByText("Dicetak besar di bagian atas nota. Kosongkan bila tidak dipakai.")).toBeTruthy();
    expect(screen.getByText(/Contoh: nomor telepon, 'Barang yang sudah dibeli tidak dapat dikembalikan', promo\. Dicetak di bagian bawah nota\./)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Simpan" }) as HTMLButtonElement).disabled).toBe(true); // nothing changed yet
    await u.type(merek, "  Contoh HPL ");
    expect(screen.getByTestId("hitung-merek").textContent).toBe("10/30 karakter");
    const pesan = screen.getByLabelText(/Pesan di nota/);
    await u.type(pesan, "Barang yang sudah dibeli {Enter}{Enter}  tidak dapat dikembalikan");
    expect(screen.getByTestId("hitung-pesan").textContent).toBe("49/300 karakter · 2/5 baris");
    const pratinjau = screen.getByTestId("pratinjau-nota");
    expect(within(pratinjau).getByTestId("pratinjau-merek").textContent).toBe("Contoh HPL");
    expect(within(pratinjau).getAllByTestId("pratinjau-pesan").map((x) => x.textContent))
      .toEqual(["Barang yang sudah dibeli", "tidak dapat dikembalikan"]);
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Pengaturan nota tersimpan. Berlaku untuk nota berikutnya.")).toBeTruthy();
    expect(a.log.filter((x) => x.aksi === "simpan_toko").map((x) => x.muatan))
      .toEqual([{ versi: 1, merek_cetak: "Contoh HPL", pesan_nota: "Barang yang sudah dibeli\ntidak dapat dikembalikan" }]);
    expect(await tokoSaya(a, CV)).toMatchObject({ merekCetak: "Contoh HPL", pesanNota: "Barang yang sudah dibeli\ntidak dapat dikembalikan" });
    expect(await tokoSaya(a, TOKO2)).toMatchObject({ merekCetak: null, pesanNota: null });
    // the form shows the stored values
    expect((screen.getByLabelText(/Merek di nota/) as HTMLInputElement).value).toBe("Contoh HPL");
  });

  it("over the limits: 6 lines or 301 characters keep Simpan off; the brand input takes at most 30", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("pemilik@contoh.test");
    pasang(a, "/pengaturan-nota");
    const merek = (await screen.findByLabelText(/Merek di nota/)) as HTMLInputElement;
    expect(merek.maxLength).toBe(30);
    const pesan = screen.getByLabelText(/Pesan di nota/);
    await u.type(pesan, "1{Enter}2{Enter}3{Enter}4{Enter}5{Enter}6");
    expect(screen.getByTestId("hitung-pesan").textContent).toBe("11/300 karakter · 6/5 baris");
    expect((screen.getByRole("button", { name: "Simpan" }) as HTMLButtonElement).disabled).toBe(true);
    await u.clear(pesan);
    await u.click(pesan);
    await u.paste("x".repeat(301));
    expect(screen.getByTestId("hitung-pesan").textContent).toBe("301/300 karakter · 1/5 baris");
    expect((screen.getByRole("button", { name: "Simpan" }) as HTMLButtonElement).disabled).toBe(true);
    await u.keyboard("{Backspace}");
    expect((screen.getByRole("button", { name: "Simpan" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("the fake refuses what the database refuses, and only pemilik may save", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    for (const m of [{ merek_cetak: "x".repeat(31) }, { merek_cetak: "Contoh\nHPL" }, { pesan_nota: "1\n2\n3\n4\n5\n6" }, { pesan_nota: "x".repeat(301) }, { pesan_nota: 5 }]) {
      const j = await a.aksiSekali("simpan_toko", CV, kunciBaru(), { versi: 1, ...m });
      expect([JSON.stringify(m), j.kode, j.rincian]).toEqual([JSON.stringify(m), "MUATAN_TIDAK_VALID", { kolom: Object.keys(m)[0] }]);
    }
    const k = await palsuMasuk("senior@contoh.test");
    expect((await k.aksiSekali("simpan_toko", CV, kunciBaru(), { versi: 1, merek_cetak: "Lain" })).kode).toBe("PERAN_TIDAK_BOLEH");
  });

  it("a cashier has no menu entry, and the screen says it is the owner's", async () => {
    const a = await palsuMasuk("kasir@contoh.test");
    pasang(a, "/pengaturan-nota");
    expect(await screen.findByText("Hanya pemilik yang boleh mengubah pengaturan nota.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Pengaturan nota" })).toBeNull();
  });
});

describe("the printed nota", () => {
  it("shows the brand line first and the message lines before Terima kasih; two equal lines both print", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 0 });
    await setel(a, { merek_cetak: "Contoh HPL", pesan_nota: "Promo akhir tahun\nPromo akhir tahun\nTelp. 0800-0000-000" });
    const n = await jualCv(a);
    expect(n.toko).toMatchObject({ merek: "Contoh HPL", pesan_nota: "Promo akhir tahun\nPromo akhir tahun\nTelp. 0800-0000-000" });
    const salah = vi.spyOn(console, "error");
    render(<Kertas c={notaUntukCetak(n)} />);
    const kertas = screen.getByTestId("kertas-nota");
    const merek = within(kertas).getByTestId("merek-cetak");
    expect(merek.textContent).toBe("Contoh HPL");
    expect(merek.className).toContain("merek-cetak");
    // the brand is the first line of the header, above the store name
    expect(kertas.querySelector("header")!.firstElementChild).toBe(merek);
    expect(merek.nextElementSibling!.textContent).toBe("CV CONTOH JAYA");
    expect(within(kertas).getAllByTestId("kaki-cetak").map((x) => x.textContent))
      .toEqual(["Harga sudah termasuk PPN", "Promo akhir tahun", "Promo akhir tahun", "Telp. 0800-0000-000", "Terima kasih"]);
    expect(salah.mock.calls.filter((c) => String(c[0]).includes("same key"))).toEqual([]);
  });

  it("a store without a brand prints as before: no brand element, no message lines", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 0 });
    // the other store has a brand; this one has none
    await setel(a, { merek_cetak: "Contoh HPL", pesan_nota: "Pesan toko dua" }, TOKO2);
    const n = await jualCv(a);
    expect(n.toko).toMatchObject({ merek: null, pesan_nota: null });
    render(<Kertas c={notaUntukCetak(n)} />);
    const kertas = screen.getByTestId("kertas-nota");
    expect(within(kertas).queryByTestId("merek-cetak")).toBeNull();
    expect(kertas.querySelector("header")!.firstElementChild!.textContent).toBe("CV CONTOH JAYA");
    expect(within(kertas).getAllByTestId("kaki-cetak").map((x) => x.textContent)).toEqual(["Harga sudah termasuk PPN", "Terima kasih"]);
  });

  it("the kwitansi shows the brand of its nota, and never the nota message", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 0 });
    await setel(a, { merek_cetak: "Contoh HPL", pesan_nota: "Pesan nota saja" });
    const n = await jualCv(a);
    const kw = { pembayaran_id: "p", toko_id: CV, tanggal: n.tanggal, waktu: n.waktu, kasir_uid: n.kasir_uid, kasir_nama: n.kasir_nama,
      metode: "tunai", jumlah: 1000, uang_diterima: 1000, kembalian: 0, referensi: null, nota_id: n.id, piutang_awal_id: null, nomor: n.nomor,
      tanggal_dokumen: n.tanggal, jatuh_tempo: null, pelanggan_id: n.pelanggan_id, pembeli_nama: "Umum",
      toko: { nama_nota: n.toko.nama_nota, alamat: null, npwp: null, telepon: null, rekening_bank: null, merek: n.toko.merek },
      tagihan: 5000, sisa_sebelum: 5000, sisa_sesudah: 4000 };
    render(<KertasKwitansi c={kwitansiUntukCetak(kw)} />);
    const k = screen.getByTestId("kertas-kwitansi");
    expect(within(k).getByTestId("merek-cetak").textContent).toBe("Contoh HPL");
    expect(k.textContent).not.toContain("Pesan nota saja");
  });

  it("a reprint from the print list shows what the nota was saved with, not today's settings", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("pemilik@contoh.test");
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 0 });
    await setel(a, { merek_cetak: "Contoh HPL", pesan_nota: "Pesan lama" });
    const n = await jualCv(a, { minta_cetak: true, perangkat: "HP" });
    await setel(a, { merek_cetak: "Contoh Baru", pesan_nota: "Pesan baru" });
    // the reads give the snapshot back
    expect((await a.notaById(CV, n.id))!.toko).toMatchObject({ merek: "Contoh HPL", pesan_nota: "Pesan lama" });
    const window_print = vi.spyOn(window, "print").mockImplementation(() => undefined);
    pasang(a, "/daftar-cetak");
    await u.click(await screen.findByRole("button", { name: "Cetak" }));
    const kertas = await screen.findByTestId("kertas-nota");
    expect(within(kertas).getByTestId("merek-cetak").textContent).toBe("Contoh HPL");
    expect(within(kertas).getAllByTestId("kaki-cetak").map((x) => x.textContent)).toContain("Pesan lama");
    expect(kertas.textContent).not.toContain("Pesan baru");
    await waitFor(() => expect(window_print).toHaveBeenCalledTimes(1));
  });
});

describe("the print waits for the brand font", () => {
  it("no brand: at once, without asking for the font", async () => {
    const load = vi.fn(() => Promise.resolve([]));
    Object.defineProperty(document, "fonts", { configurable: true, value: { load, ready: Promise.resolve() } });
    await fontMerekSiap(null);
    expect(load).not.toHaveBeenCalled();
  });
  it("a brand: only after the font has loaded (Racing Sans One, for the brand's own text)", async () => {
    let lepas: () => void = () => undefined;
    const load = vi.fn(() => new Promise<unknown[]>((r) => { lepas = () => r([]); }));
    Object.defineProperty(document, "fonts", { configurable: true, value: { load, ready: Promise.resolve() } });
    let siap = false;
    const p = fontMerekSiap("Contoh HPL", 10_000).then(() => { siap = true; });
    await new Promise((r) => setTimeout(r, 20));
    expect(siap).toBe(false);
    expect(load).toHaveBeenCalledWith('400 26px "Racing Sans One"', "Contoh HPL");
    lepas();
    await p;
    expect(siap).toBe(true);
  });
  it("a font that never loads does not hold the print back past the limit", async () => {
    Object.defineProperty(document, "fonts", { configurable: true, value: { load: () => new Promise(() => undefined), ready: Promise.resolve() } });
    await fontMerekSiap("Contoh HPL", 20);
  });
});
