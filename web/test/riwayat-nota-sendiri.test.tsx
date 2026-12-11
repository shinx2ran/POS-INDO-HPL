// [rev 3.30, decision 302] Where a store's reports are the owner's only (laporan_pemilik_saja), a kasir or konsultan
// opens by id or number only a nota they saved; pemilik and kasir_senior open any; with the switch off nothing
// changes. A nota the caller may not open reads as not found, the same as a number the store never had. The fake
// (palsu.ts notaById / notaByNomor) follows the connector's rule (tests/emu/nota-sendiri.test.ts), and Riwayat shows
// the same "Nota tidak ditemukan" for a colleague's number as for a wrong one.
// The switch is set on the CV here (the fake's CV has it off; Toko Dua has it on but sells only from 1 Feb).
// Every name and number is invented.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, muatanTunai, satuanDari } from "./bantu.ts";

type M = Record<string, unknown>;
const KEMARIN = new Date("2026-12-06T03:00:00Z");
const HARI_INI = new Date("2026-12-07T03:00:00Z");

/** A nota of the signed-in user on the CV, paid by transfer (no drawer needed on either day). */
async function jual(a: AdapterPalsu) {
  const s = await satuanDari(a, CV, "LEM-0001");
  const kunci = kunciBaru();
  const muat = (total: number) => muatanTunai(s, "1", total, {
    pembayaran: [{ metode: "transfer", jumlah: total, uang_diterima: null, referensi: `TRF-UJI-${kunci.slice(0, 6)}` }],
  });
  const j1 = await a.aksiSekali("simpan_nota", CV, kunci, muat(1));
  const j = await a.aksiSekali("simpan_nota", CV, kunci, muat((j1.rincian as { total: number }).total));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return (j.data as { nota: { id: string; nomor: string } }).nota;
}

/** Yesterday the senior saves a nota; today the kasir saves one; the owner turns the switch on (or leaves it off). */
async function dunia(pemilikSaja: boolean) {
  let jam = KEMARIN;
  const a = new AdapterPalsu({ sekarang: () => jam });
  await a.masuk("senior@contoh.test", "sandi123");
  const rekan = await jual(a);
  jam = HARI_INI;
  await a.masuk("kasir@contoh.test", "sandi123");
  const sendiri = await jual(a);
  await a.masuk("pemilik@contoh.test", "sandi123");
  const t = await a.aksiSekali("simpan_toko", CV, kunciBaru(), { versi: 1, laporan_pemilik_saja: pemilikSaja });
  expect(t.ok, JSON.stringify([t.kode, t.rincian])).toBe(true);
  return { a, rekan, sendiri };
}

describe("[rev 3.30, decision 302] the fake's NotaById / NotaByNomor", () => {
  it("[rev 3.35] riwayatNota: the list row of one nota of any date follows the same rule", async () => {
    const { a, rekan, sendiri } = await dunia(true);
    await a.masuk("kasir@contoh.test", "sandi123");
    expect(await a.riwayatNota(CV, rekan.id)).toBeNull();
    expect(await a.riwayatNota(CV, "00000000-0000-4000-8000-0000000000ff")).toBeNull();
    expect(await a.riwayatNota(CV, sendiri.id)).toMatchObject({ notaId: sendiri.id, nomor: sendiri.nomor, status: "aktif" });
    await a.masuk("pemilik@contoh.test", "sandi123");
    expect(await a.riwayatNota(CV, rekan.id)).toMatchObject({ notaId: rekan.id, hariIni: false });
  });

  it("switch on: a kasir reads only their own nota; a colleague's reads as not found, as a wrong id or number does", async () => {
    const { a, rekan, sendiri } = await dunia(true);
    await a.masuk("kasir@contoh.test", "sandi123");
    expect(await a.notaById(CV, rekan.id)).toBeNull();
    expect(await a.notaByNomor(CV, rekan.nomor)).toBeNull();
    expect(await a.notaById(CV, "00000000-0000-4000-8000-0000000000ff")).toBeNull();
    expect(await a.notaByNomor(CV, "INV-261206-999")).toBeNull();
    expect((await a.notaById(CV, sendiri.id))?.nomor).toBe(sendiri.nomor);
    expect((await a.notaByNomor(CV, sendiri.nomor))?.id).toBe(sendiri.id);
  });

  it("switch on: pemilik and kasir_senior read any nota; a konsultan reads none it did not save", async () => {
    const { a, rekan, sendiri } = await dunia(true);
    for (const email of ["pemilik@contoh.test", "senior@contoh.test"]) {
      await a.masuk(email, "sandi123");
      expect((await a.notaById(CV, sendiri.id))?.nomor, email).toBe(sendiri.nomor);
      expect((await a.notaByNomor(CV, rekan.nomor))?.id, email).toBe(rekan.id);
    }
    await a.masuk("konsultan@contoh.test", "sandi123");
    expect(await a.notaById(CV, sendiri.id)).toBeNull();
    expect(await a.notaByNomor(CV, rekan.nomor)).toBeNull();
  });

  it("switch off: a kasir and a konsultan read a colleague's nota as before", async () => {
    const { a, rekan } = await dunia(false);
    for (const email of ["kasir@contoh.test", "konsultan@contoh.test"]) {
      await a.masuk(email, "sandi123");
      expect((await a.notaById(CV, rekan.id))?.nomor, email).toBe(rekan.nomor);
      expect((await a.notaByNomor(CV, rekan.nomor))?.id, email).toBe(rekan.id);
    }
  });
});

describe("[rev 3.32, decision 304] the fake's device key, today's list and reprint follow the same rule", () => {
  /** Today: the senior saves one nota and the kasir another; the owner sets the switch. */
  async function hariIni(pemilikSaja: boolean) {
    const a = new AdapterPalsu({ sekarang: () => HARI_INI });
    await a.masuk("senior@contoh.test", "sandi123");
    const rekan = await jual(a);
    await a.masuk("kasir@contoh.test", "sandi123");
    const sendiri = await jual(a);
    await a.masuk("pemilik@contoh.test", "sandi123");
    const t = await a.aksiSekali("simpan_toko", CV, kunciBaru(), { versi: 1, laporan_pemilik_saja: pemilikSaja });
    expect(t.ok, JSON.stringify([t.kode, t.rincian])).toBe(true);
    const daftar = await a.riwayatHariIni(CV, 200, 0);
    const kunciRekan = daftar.find((r) => r.notaId === rekan.id)!.kunciPerangkat!;
    const kunciSendiri = daftar.find((r) => r.notaId === sendiri.id)!.kunciPerangkat!;
    return { a, rekan, sendiri, kunciRekan, kunciSendiri };
  }
  const cetak = (a: AdapterPalsu, id: string) => a.aksiSekali("minta_cetak", CV, kunciBaru(), { versi: 1, jenis_dokumen: "nota", nota_id: id, salinan: 1 });

  it("switch on: a kasir lists, reads by key and reprints only their own nota", async () => {
    const { a, rekan, sendiri, kunciRekan, kunciSendiri } = await hariIni(true);
    await a.masuk("kasir@contoh.test", "sandi123");
    expect((await a.riwayatHariIni(CV, 200, 0)).map((r) => r.notaId)).toEqual([sendiri.id]);
    expect(await a.notaByKunci(CV, kunciRekan)).toEqual([]);
    expect((await a.notaByKunci(CV, kunciSendiri)).map((n) => n.id)).toEqual([sendiri.id]);
    const tiada = await cetak(a, "00000000-0000-4000-8000-0000000000ff");
    const j = await cetak(a, rekan.id);
    expect([j.ok, j.kode]).toEqual([false, "DOKUMEN_TIDAK_DITEMUKAN"]);
    expect([j.kode, j.pesan]).toEqual([tiada.kode, tiada.pesan]);
    expect((await a.antrianCetak(CV)).some((x) => x.nota?.id === rekan.id)).toBe(false);
    expect((await cetak(a, sendiri.id)).ok).toBe(true);
  });

  it("switch on: the kasir_senior lists both, reads by key and reprints the kasir's nota", async () => {
    const { a, rekan, sendiri, kunciSendiri } = await hariIni(true);
    await a.masuk("senior@contoh.test", "sandi123");
    expect((await a.riwayatHariIni(CV, 200, 0)).map((r) => r.notaId).sort()).toEqual([rekan.id, sendiri.id].sort());
    expect((await a.notaByKunci(CV, kunciSendiri)).map((n) => n.id)).toEqual([sendiri.id]);
    expect((await cetak(a, sendiri.id)).ok).toBe(true);
  });

  it("switch off: a kasir lists, reads by key and reprints a colleague's nota as before", async () => {
    const { a, rekan, sendiri, kunciRekan } = await hariIni(false);
    await a.masuk("kasir@contoh.test", "sandi123");
    expect((await a.riwayatHariIni(CV, 200, 0)).map((r) => r.notaId).sort()).toEqual([rekan.id, sendiri.id].sort());
    expect((await a.notaByKunci(CV, kunciRekan)).map((n) => n.id)).toEqual([rekan.id]);
    expect((await cetak(a, rekan.id)).ok).toBe(true);
  });
});

describe("[rev 3.30, decision 302] Riwayat for a kasir where reports are the owner's only", () => {
  async function riwayatKasir() {
    const w = await dunia(true);
    await w.a.masuk("kasir@contoh.test", "sandi123");
    localStorage.setItem("pos:perangkat", "PC kasir");
    render(
      <MemoryRouter initialEntries={["/riwayat"]}>
        <PenyediaApp adapter={w.a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
      </MemoryRouter>,
    );
    await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(w.sendiri.nomor);
    return w;
  }
  const cariNomor = async (u: ReturnType<typeof userEvent.setup>, nomor: string) => {
    const kotak = await screen.findByRole("searchbox", { name: "Cari" });
    await u.clear(kotak);
    await u.type(kotak, nomor);
    await u.click(await screen.findByRole("button", { name: "Cari nomor ini di semua tanggal" }));
  };

  it("a colleague's nota number says Nota tidak ditemukan, exactly as a wrong number does, and opens nothing", async () => {
    const u = userEvent.setup();
    const { rekan } = await riwayatKasir();
    await cariNomor(u, rekan.nomor);
    expect(await screen.findByText("Nota tidak ditemukan")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Detail nota" })).toBeNull();
    const pesanRekan = screen.getByText("Nota tidak ditemukan").parentElement!.innerHTML;
    await cariNomor(u, "INV-261206-999");
    expect(await screen.findByText("Nota tidak ditemukan")).toBeTruthy();
    expect(screen.getByText("Nota tidak ditemukan").parentElement!.innerHTML).toBe(pesanRekan);
    expect(screen.queryByRole("dialog", { name: "Detail nota" })).toBeNull();
  });

  it("the kasir still opens their own nota, with its reprint", async () => {
    const u = userEvent.setup();
    const { sendiri } = await riwayatKasir();
    await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(sendiri.nomor));
    const detail = await screen.findByRole("dialog", { name: "Detail nota" });
    const cetak = await within(detail).findByRole("button", { name: "Cetak ulang" });
    await expect.poll(() => (cetak as HTMLButtonElement).disabled).toBe(false);
    expect(within(detail).getAllByText(sendiri.nomor, { exact: false }).length).toBeGreaterThan(0);
  });
});
