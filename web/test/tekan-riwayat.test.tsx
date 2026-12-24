// [rev 3.56] Riwayat: a nota is cancelled once and a reprint asked once, also when the button is pressed again around the answer; "Batalkan nota"
// stays off from the ok on; a refusal that lands after the nota was closed is told once when it is opened again. Every name and number is invented.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GalatTransport } from "../src/data/adapter.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { CV, muatanTunai, satuanDari } from "./bantu.ts";
import { hilangkanJawaban, hitung, isiPersetujuan, kiriman, siapLayar, tahanKirim, tekanTerus, tolakSetelahPergi, type U } from "./tekan-bantu.tsx";

async function siap(perangkat = "PC kasir") {
  let nomor = "";
  const l = await siapLayar("kasir@contoh.test", "/riwayat", async (a) => {
    localStorage.setItem("pos:perangkat", perangkat);
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
    const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(await satuanDari(a, CV, "LEM-0001"), "1", 52_000));
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    nomor = (j.data as { nota: { nomor: string } }).nota.nomor;
  });
  return { ...l, nomor };
}
async function buka(u: U, nomor: string) {
  await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(nomor));
  const d = await screen.findByRole("dialog", { name: "Detail nota" });
  await within(d).findByLabelText("Alasan batal");
  return d;
}
async function isiBatal(u: U, nomor: string) {
  await u.type(within(await buka(u, nomor)).getByLabelText("Alasan batal"), "pembeli batal");
  await u.click(screen.getByRole("button", { name: "Batalkan nota" }));
  await isiPersetujuan(u);
}
const ke = async (u: U, judul: string, menu = judul) => {
  await u.click(within(screen.getByRole("navigation")).getByRole("link", { name: menu }));
  await screen.findByRole("heading", { name: judul });
};
const laci = async (a: AdapterPalsu) => (await a.sesiKasAktif(CV)).sesi!.uangSeharusnya;

describe("Riwayat: a second press around the answer", () => {
  it("Batalkan: approved once, cancelled once (52.000 goes back once); 'Batalkan nota' does not come back while the list is read", async () => {
    const { a, u, nomor } = await siap();
    await isiBatal(u, nomor);
    // the list is read again slowly: the panel still thinks the nota is active
    const asli = a.riwayatHariIni.bind(a);
    let lepas!: () => void;
    const t = new Promise<void>((r) => { lepas = r; });
    a.riwayatHariIni = async (...x) => { await t; return asli(...x); };
    await tekanTerus("Setujui", () => screen.queryByText(`Nota ${nomor} dibatalkan`) !== null);
    expect((screen.getByRole("button", { name: "Batalkan nota" }) as HTMLButtonElement).disabled).toBe(true);
    lepas();
    await screen.findByText("Nota ini sudah dibatalkan.");
    expect(hitung(a, "batalkan_nota")).toEqual([1, 1]);
    expect(await laci(a)).toBe(500_000);
  }, 60_000);

  it.each(["Kirim ulang", "Periksa nota ini"])("a lost answer settled by %s, pressed again and again: one cancellation, and the notice stays", async (tombol) => {
    const { a, u, nomor } = await siap();
    await isiBatal(u, nomor);
    const k = hilangkanJawaban(a, "batalkan_nota");
    await u.click(screen.getByRole("button", { name: "Setujui" }));
    await screen.findByText("Hasil pembatalan belum diketahui.");
    k.putus = false;
    const awal = kiriman(a, "batalkan_nota").length;
    await tekanTerus(tombol, () => screen.queryByText(`Nota ${nomor} dibatalkan`) !== null);
    expect(kiriman(a, "batalkan_nota").length - awal).toBe(tombol === "Kirim ulang" ? 1 : 0);
    expect(hitung(a, "batalkan_nota")[1]).toBe(1);
    expect(screen.queryByText(`Nota ${nomor} dibatalkan`)).not.toBeNull();
    expect(await laci(a)).toBe(500_000);
  }, 60_000);

  it("Cetak ulang on a phone: one reprint on the list; the nota opened again can ask another", async () => {
    const { a, u, nomor } = await siap("HP pemilik");
    for (const n of [1, 2]) {
      const d = await buka(u, nomor);
      await tekanTerus("Cetak ulang", () => screen.queryByText("Masuk daftar cetak PC kasir") !== null);
      expect(hitung(a, "minta_cetak")).toEqual([n, n]);
      expect(await a.antrianCetak(CV)).toHaveLength(n);
      await u.click(within(d).getByRole("button", { name: "Tutup" }));
    }
  }, 60_000);
});

describe("Riwayat: 'Kembalikan Rp ...' belongs to the cancel's own message", () => {
  const KEMBALI = "Kembalikan Rp 52.000 tunai dari laci";
  /** Cancelled in cash on a phone: the message and the money to hand back are on show. */
  async function batalDiPonsel() {
    const x = await siap("Ponsel");
    await isiBatal(x.u, x.nomor);
    await x.u.click(screen.getByRole("button", { name: "Setujui" }));
    await screen.findByText(KEMBALI);
    return { ...x, d: screen.getByRole("dialog", { name: "Detail nota" }) };
  }
  it("Cetak ulang after it says only that the reprint is on the list", async () => {
    const { u, d } = await batalDiPonsel();
    await u.click(within(d).getByRole("button", { name: "Cetak ulang" }));
    expect((await within(d).findByText(/Masuk daftar cetak/)).textContent).toBe("Masuk daftar cetak PC kasir");
    expect(within(d).queryByText(KEMBALI)).toBeNull();
  }, 60_000);

  it("a refused reprint takes it away too, and so does one without an answer; a later reprint does not bring it back", async () => {
    const { a, u, d } = await batalDiPonsel();
    const asli = a.aksiSekali;
    a.aksiSekali = (async (ak, toko, kunci, m) => ak === "minta_cetak"
      ? { ok: false, kode: "DOKUMEN_TIDAK_DITEMUKAN", pesan: "", data: null, rincian: null, peringatan: [], ulangan: false, ref_galat: null }
      : asli.call(a, ak, toko, kunci, m)) as AdapterPalsu["aksiSekali"];
    await u.click(within(d).getByRole("button", { name: "Cetak ulang" }));
    await within(d).findByText(/DOKUMEN_TIDAK_DITEMUKAN/);
    expect(within(d).queryByText(KEMBALI)).toBeNull();
    a.aksiSekali = asli;
    const k = hilangkanJawaban(a, "minta_cetak");
    await u.click(within(d).getByRole("button", { name: "Cetak ulang" }));
    await within(d).findByText("Tidak ada koneksi", undefined, { timeout: 15_000 });
    k.putus = false;
    await u.click(within(d).getByRole("button", { name: "Cetak ulang" }));
    await within(d).findByText("Masuk daftar cetak PC kasir");
    expect(within(d).queryByText(KEMBALI)).toBeNull();
  }, 60_000);

  // the reprint was pressed before the cancel and answered after it: the cancel's message stays, the reprint's own result stands beside it
  const DITOLAK = { ok: false, kode: "DOKUMEN_TIDAK_DITEMUKAN", pesan: "", data: null, rincian: null, peringatan: [], ulangan: false, ref_galat: null };
  it.each([
    ["ok", "Masuk daftar cetak PC kasir"], ["refused", /DOKUMEN_TIDAK_DITEMUKAN/], ["without an answer", "Tidak ada koneksi"],
  ] as const)("a reprint pressed before the cancel and answered after it (%s) does not take it away", async (hasil, teks) => {
    const { a, u, nomor } = await siap("Ponsel");
    const d = await buka(u, nomor);
    const asli = a.aksiSekali.bind(a);
    let lepas!: () => void;
    let mulai = 0;
    const t = new Promise<void>((r) => { lepas = r; });
    a.aksiSekali = (async (ak, toko, kunci, m) => {
      if (ak !== "minta_cetak") return asli(ak, toko, kunci, m);
      mulai++;
      await t;
      if (hasil === "refused") return DITOLAK;
      if (hasil === "without an answer") throw new GalatTransport("Failed to fetch");
      return asli(ak, toko, kunci, m);
    }) as AdapterPalsu["aksiSekali"];
    await u.click(within(d).getByRole("button", { name: "Cetak ulang" }));
    await waitFor(() => expect(mulai).toBe(1));
    await u.type(within(d).getByLabelText("Alasan batal"), "pembeli batal");
    await u.click(within(d).getByRole("button", { name: "Batalkan nota" }));
    await isiPersetujuan(u);
    await u.click(screen.getByRole("button", { name: "Setujui" }));
    await within(d).findByText(KEMBALI);
    lepas();
    const cetak = await within(d).findByText(teks, undefined, { timeout: 15_000 });
    expect(within(d).queryByText(KEMBALI)).not.toBeNull();
    const batal = within(d).getByText(`Nota ${nomor} dibatalkan`);
    expect(batal.textContent).toBe(`Nota ${nomor} dibatalkan${KEMBALI}`);
    if (typeof teks === "string") expect(cetak.textContent).toBe(teks);   // on its own line
    // a reprint pressed after the cancel (possible when the first one failed) says only its own result, as before
    if (hasil === "ok") return;
    a.aksiSekali = asli;
    await u.click(within(d).getByRole("button", { name: "Cetak ulang" }));
    await within(d).findByText("Masuk daftar cetak PC kasir");
    expect(within(d).queryByText(KEMBALI)).toBeNull();
    expect(within(d).queryByText("Tidak ada koneksi")).toBeNull();
  }, 60_000);

  it("a Coretax record saved after it says only that", async () => {
    let nomor = "";
    const { u } = await siapLayar("pemilik@contoh.test", "/riwayat", async (a) => {
      await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
      const pel = (await a.daftarPelanggan(CV, "interior", 10, 0))[0]!;
      const s = await satuanDari(a, CV, "HPL-0001");
      const m = (total: number) => muatanTunai(s, "1", total, { jenis_nota: "faktur_pajak", pelanggan_id: pel.pelangganId });
      const kunci = kunciBaru();
      let j = await a.aksiSekali("simpan_nota", CV, kunci, m(185_000));
      if (!j.ok) j = await a.aksiSekali("simpan_nota", CV, kunci, m((j.rincian as { total: number }).total));
      expect(j.ok, j.kode ?? "").toBe(true);
      nomor = (j.data as { nota: { nomor: string } }).nota.nomor;
    });
    await isiBatal(u, nomor);
    await u.click(screen.getByRole("button", { name: "Setujui" }));
    await screen.findByText(/^Kembalikan Rp .* tunai dari laci$/);
    await u.click(screen.getByRole("button", { name: "Catat Coretax" }));
    await u.type(await screen.findByLabelText("Nomor Coretax"), "0400000000001");
    fireEvent.change(screen.getByLabelText("Tanggal Coretax"), { target: { value: "2026-12-07" } });   // the day of the fake backend
    await u.type(screen.getByLabelText("Status Coretax"), "Approved");
    await u.click(screen.getByRole("button", { name: "Simpan catatan" }));
    expect((await screen.findByText(/^Catatan Coretax nota .* disimpan/)).textContent).toBe(`Catatan Coretax nota ${nomor} disimpan`);
    expect(screen.queryByText(/Kembalikan Rp/)).toBeNull();
  }, 60_000);

  it("the ok landed after the page was left and the nota cannot be read when it is opened again: the money to hand back is still told", async () => {
    const { a, u, nomor } = await siap();
    await isiBatal(u, nomor);
    const k = tahanKirim(a, "batalkan_nota");
    await u.click(screen.getByRole("button", { name: "Setujui" }));
    await waitFor(() => expect(k.mulai).toBe(1));
    await ke(u, "Nota ditahan", "Ditahan");
    k.lepas();
    await waitFor(async () => expect((await a.riwayatHariIni(CV, 10, 0))[0]!.status).toBe("dibatalkan"));
    let gagal = 0;
    a.notaById = async () => { gagal++; throw new GalatTransport("Failed to fetch"); };
    await ke(u, "Riwayat");
    await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(nomor));
    const d = await screen.findByRole("dialog", { name: "Detail nota" });
    await waitFor(() => expect(gagal).toBe(1));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });   // the failed read has been handled
    expect(within(d).getByText(`Nota ${nomor} dibatalkan`)).toBeTruthy();
    expect(within(d).getByText(KEMBALI)).toBeTruthy();
  }, 60_000);
});

describe("Riwayat: a refusal that lands after the nota was closed", () => {
  it("is told once when the nota is opened again", async () => {
    const { a, u, nomor } = await siap();
    const ke = async (nama: string) => { await u.click(within(screen.getByRole("navigation")).getByRole("link", { name: nama })); };
    await isiBatal(u, nomor);
    await tolakSetelahPergi(a, "batalkan_nota", {
      kirim: () => u.click(screen.getByRole("button", { name: "Setujui" })),
      pergi: async () => { await ke("Kas harian"); await screen.findByTestId("uang-seharusnya"); },
      kembali: async () => { await ke("Riwayat"); await buka(u, nomor); },
      teks: `Belum tercatat: Pembatalan nota ${nomor}, pembeli batal`,
    });
    await waitFor(() => expect(screen.getByLabelText("Alasan batal")).toBeTruthy());
  }, 60_000);
});
