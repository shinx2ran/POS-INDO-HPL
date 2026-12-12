// [rev 3.7] What the fake backend now mirrors from the database, shown through the screens: a senior's own
// approval never lets money go back (4.5 putuskan_persetujuan, decision 178), judged again when the approval
// is used (decision 183), and a cart approval is asked for this cart and this customer (decision 182).
// Every name and number is invented.
import { act, render, screen, waitFor, within } from "@testing-library/react";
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

function pasang(a: AdapterPalsu, awal = "/kasir") {
  return render(
    <MemoryRouter initialEntries={[awal]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}

async function masukDanBuka(email = "kasir@contoh.test") {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk(email, "sandi123");
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}

/** A sale saved through the fake (the total is taken from its HARGA_BERUBAH answer). */
async function jual(a: AdapterPalsu, ekstra: Record<string, unknown> = {}) {
  const s = await satuanDari(a, CV, "LEM-0001");
  const kunci = kunciBaru();
  const muat = (total: number) => {
    const m = muatanTunai(s, "1", total, ekstra);
    const p = (m.pembayaran as Record<string, unknown>[])[0]!;
    if (p.metode === "tempo") p.jumlah = total;
    return m;
  };
  const j1 = await a.aksiSekali("simpan_nota", CV, kunci, muat(1));
  const total = (j1.rincian as { total: number }).total;
  const j = await a.aksiSekali("simpan_nota", CV, kunci, muat(total));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return (j.data as { nota: { id: string; nomor: string; total: number } }).nota;
}

/** Riwayat -> the nota -> reason -> Batalkan nota -> the approval dialog with its request sent. */
async function mintaBatal(u: U, nomor: string) {
  await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(nomor));
  const detail = await screen.findByRole("dialog", { name: "Detail nota" });
  await u.type(within(detail).getByLabelText("Alasan batal"), "salah barang");
  await u.click(within(detail).getByRole("button", { name: "Batalkan nota" }));
  const d = await screen.findByRole("dialog", { name: "Persetujuan" });
  await u.type(within(d).getByLabelText("Alasan"), "salah barang");
  await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
  const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
  await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
  return { detail, d, pilih };
}

describe("a senior's own Batalkan", () => {
  it("of a nota paid in cash: the senior's own PIN is refused (PERSETUJUAN_SENDIRI_DILARANG); the owner's PIN cancels it", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka("senior@contoh.test");
    const nota = await jual(a);
    pasang(a, "/riwayat");
    const { detail, d, pilih } = await mintaBatal(u, nota.nomor);
    await u.selectOptions(pilih, "uid-senior-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "111111");
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    expect((await within(d).findByRole("alert")).textContent).toContain("PERSETUJUAN_SENDIRI_DILARANG");
    expect(a.log.some((x) => x.aksi === "batalkan_nota")).toBe(false);
    await u.selectOptions(pilih, "uid-pemilik-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "222222");
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    expect(await within(detail).findByText(`Nota ${nota.nomor} dibatalkan`)).toBeTruthy();
  });

  it("approved while the tempo nota was unpaid, then paid by transfer: the Batalkan is refused when it is used", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka("senior@contoh.test");
    const andi = (await a.daftarPelanggan(CV, "Andi", 10, 0))[0]!;
    const nota = await jual(a, { pelanggan_id: andi.pelangganId, pembayaran: [{ metode: "tempo", jumlah: 0, uang_diterima: null, referensi: null }] });
    pasang(a, "/riwayat");
    const { detail, d } = await mintaBatal(u, nota.nomor);
    // the senior approves their own request with the PIN (allowed: nothing was paid yet) ...
    const minta = (await a.persetujuanMenunggu(CV)).find((x) => x.notaId === nota.id)!;
    await act(async () => {
      const p = await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: minta.id, keputusan: "disetujui", cara: "pin_di_kasir",
        catatan: null, penyetuju_uid: "uid-senior-1", pin: "111111" });
      expect(p.ok, p.kode).toBe(true);
      // ... and the customer then pays the whole bill by transfer
      const b = await a.aksiSekali("terima_pembayaran_tempo", CV, kunciBaru(), { versi: 1, nota_id: nota.id, metode: "transfer", jumlah: nota.total,
        uang_diterima: null, referensi: "TRF-UJI-9", minta_cetak: false, perangkat: "PC kasir" });
      expect(b.ok, b.kode).toBe(true);
    });
    await u.click(within(d).getByRole("button", { name: "Sudah disetujui dari ponsel" }));
    expect((await within(detail).findByRole("alert")).textContent).toContain("PERSETUJUAN_SENDIRI_DILARANG");
    expect(within(detail).queryByText(`Nota ${nota.nomor} dibatalkan`)).toBeNull();
    // the refund the screen sent (tunai from the drawer) is what the senior's own approval may not allow
    expect(a.log.filter((x) => x.aksi === "batalkan_nota").at(-1)!.muatan).toMatchObject({ pengembalian: { metode: "tunai" } });
    expect((await a.riwayatHariIni(CV, 50, 0)).find((x) => x.notaId === nota.id)?.status).toBe("aktif");
  });
});

describe("a cart approval is for this cart and this customer", () => {
  async function diskonDisetujui(u: U) {
    const cari = await screen.findByRole("textbox", { name: "Cari barang" });
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await u.type(cari, "hpl putih");
    await screen.findByRole("option", { name: /HPL Putih Doff/ });
    await u.keyboard("{Enter}");
    await screen.findAllByTestId("baris-keranjang");
    await u.type(screen.getByLabelText("Diskon nota"), "35000");
    await u.click(await screen.findByRole("button", { name: "Diskon: perlu persetujuan" }));
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.type(within(d).getByLabelText("Alasan"), "Pelanggan lama");
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(pilih, "uid-senior-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "111111");
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    expect(await screen.findByText("Diskon disetujui")).toBeTruthy();
  }

  it("the request names the key the cart is saved under and the walk-in customer; the sale uses it", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    pasang(a);
    await diskonDisetujui(u);
    await u.click(screen.getByRole("button", { name: /Proses/ }));
    expect((await screen.findByTestId("kertas-nota")).textContent).toContain("150.000");
    const r = (a.log.find((x) => x.aksi === "minta_persetujuan")!.muatan as { rincian: Record<string, unknown> }).rincian;
    const simpan = a.log.filter((x) => x.aksi === "simpan_nota").at(-1)!;
    expect(r).toMatchObject({ jumlah: 35_000, kunci_perangkat: simpan.kunci, pelanggan_id: null });
  });

  it("choosing another customer after the approval asks for a new one", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    pasang(a);
    await diskonDisetujui(u);
    await u.click(screen.getByRole("button", { name: "Ganti" }));
    await u.type(screen.getByLabelText("Cari pelanggan"), "Andi");
    await u.click(await screen.findByRole("button", { name: /Andi/ }));
    expect(await screen.findByRole("button", { name: "Diskon: perlu persetujuan" })).toBeTruthy();
    expect(screen.queryByText("Diskon disetujui")).toBeNull();
    expect((screen.getByRole("button", { name: /Proses/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});
