// [rev 3.56] Riwayat: a nota is cancelled once and a reprint asked once, also when the button is pressed again around the answer; "Batalkan nota"
// stays off from the ok on; a refusal that lands after the nota was closed is told once when it is opened again. Every name and number is invented.
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { kunciBaru } from "../src/data/kirim.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { CV, muatanTunai, satuanDari } from "./bantu.ts";
import { hilangkanJawaban, hitung, isiPersetujuan, kiriman, siapLayar, tekanTerus, tolakSetelahPergi, type U } from "./tekan-bantu.tsx";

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
