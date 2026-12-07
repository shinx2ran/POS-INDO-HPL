// [rev 3.7] Batalkan from Riwayat (4.5 batalkan_nota): the refund by transfer with its reference, and the
// device following the database's answer about the refund (MUATAN_TIDAK_VALID {kolom: 'pengembalian'} ->
// resend without; PENGEMBALIAN_WAJIB -> resend with the chosen method, a path the screen reaches only when it
// saw no paid row), always on the same key (6.3 rule 1).
// Every name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, muatanTunai, satuanDari } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;

async function siap() {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("kasir@contoh.test", "sandi123");
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  render(
    <MemoryRouter initialEntries={["/riwayat"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  return a;
}

async function jual(a: AdapterPalsu, ekstra: M = {}) {
  const s = await satuanDari(a, CV, "LEM-0001");
  const kunci = kunciBaru();
  const muat = (total: number) => {
    const m = muatanTunai(s, "1", total, ekstra);
    const p = (m.pembayaran as M[])[0]!;
    p.jumlah = total;
    if (p.metode === "tunai") p.uang_diterima = total;
    return m;
  };
  const j1 = await a.aksiSekali("simpan_nota", CV, kunci, muat(1));
  const j = await a.aksiSekali("simpan_nota", CV, kunci, muat((j1.rincian as { total: number }).total));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return (j.data as { nota: { id: string; nomor: string; total: number } }).nota;
}

/** Riwayat -> the nota -> reason and refund method -> Batalkan nota -> the owner's PIN at the counter. */
async function batalkan(u: U, nomor: string, cara: "tunai" | "transfer", referensi = "") {
  await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(nomor));
  const detail = await screen.findByRole("dialog", { name: "Detail nota" });
  await u.type(await within(detail).findByLabelText("Alasan batal"), "pembeli batal");
  await u.selectOptions(within(detail).getByLabelText("Cara pengembalian"), cara);
  if (referensi) await u.type(within(detail).getByLabelText("Referensi pengembalian"), referensi);
  await u.click(within(detail).getByRole("button", { name: "Batalkan nota" }));
  const d = await screen.findByRole("dialog", { name: "Persetujuan" });
  expect((within(d).getByLabelText("Alasan") as HTMLInputElement).value).toBe("pembeli batal");
  await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
  const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
  await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
  await u.selectOptions(pilih, "uid-pemilik-1");
  await u.type(within(d).getByLabelText("PIN penyetuju"), "222222");
  await u.click(within(d).getByRole("button", { name: "Setujui" }));
  expect(await within(detail).findByText(`Nota ${nomor} dibatalkan`)).toBeTruthy();
}

describe("Batalkan from Riwayat", () => {
  it("a cash nota refunded by transfer: the method and reference go with the request, the refund is a transfer row", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const n = await jual(a);
    await batalkan(u, n.nomor, "transfer", "TRF-BALIK-7");
    const kirim = a.log.filter((x) => x.aksi === "batalkan_nota");
    expect(kirim).toHaveLength(1);
    expect(kirim[0]!.muatan.pengembalian).toEqual({ metode: "transfer", referensi: "TRF-BALIK-7" });
    const sesudah = (await a.notaById(CV, n.id))!;
    expect(sesudah.pembayaran.find((p) => p.jenis === "pengembalian")).toMatchObject({ metode: "transfer", jumlah: n.total, referensi: "TRF-BALIK-7" });
  });

  it("an unpaid tempo nota: the refund the screen guessed is refused (kolom pengembalian) and resent without, same key", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const andi = (await a.daftarPelanggan(CV, "Andi", 10, 0))[0]!;
    const n = await jual(a, { pelanggan_id: andi.pelangganId, pembayaran: [{ metode: "tempo", jumlah: 0, uang_diterima: null, referensi: null }] });
    await batalkan(u, n.nomor, "tunai");
    const kirim = a.log.filter((x) => x.aksi === "batalkan_nota");
    expect(kirim).toHaveLength(2);
    expect(kirim[0]!.muatan.pengembalian).toEqual({ metode: "tunai", referensi: null });
    expect(kirim.at(-1)!.muatan.pengembalian).toBeNull();
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect((await a.notaById(CV, n.id))!.pembayaran.some((p) => p.jenis === "pengembalian")).toBe(false);
  });

  it("a tempo nota paid later at another till: the refund (what the database counts as paid) goes by the chosen method", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const andi = (await a.daftarPelanggan(CV, "Andi", 10, 0))[0]!;
    const n = await jual(a, { pelanggan_id: andi.pelangganId, pembayaran: [{ metode: "tempo", jumlah: 0, uang_diterima: null, referensi: null }] });
    const b = await a.aksiSekali("terima_pembayaran_tempo", CV, kunciBaru(), { versi: 1, nota_id: n.id, metode: "tunai", jumlah: 10_000,
      uang_diterima: 10_000, referensi: null, minta_cetak: false, perangkat: "PC kasir" });
    expect(b.ok).toBe(true);
    await batalkan(u, n.nomor, "transfer", "TRF-BALIK-8");
    const kirim = a.log.filter((x) => x.aksi === "batalkan_nota");
    expect(kirim.at(-1)!.muatan.pengembalian).toEqual({ metode: "transfer", referensi: "TRF-BALIK-8" });
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect((await a.notaById(CV, n.id))!.pembayaran.find((p) => p.jenis === "pengembalian")).toMatchObject({ metode: "transfer", jumlah: 10_000 });
  });
});
