// Screen fixes from the review of the cashier core: Kasir leaves "Tidak ada koneksi" once the connection is
// back (0.1, 6.3 rule 2); Enter never adds a row of a stale list (8.5.5, decision 147); Escape on an empty
// box closes the list (8.5.5); a new approval request after a rejection gets a new key (6.3 rule 1); a
// part-paid tempo nota can be cancelled from Riwayat with a chosen refund method. Every name is invented.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, satuanDari } from "./bantu.ts";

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

async function kotakCari() {
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  return cari as HTMLInputElement;
}

async function tambahHpl(u: ReturnType<typeof userEvent.setup>) {
  const cari = await kotakCari();
  await u.type(cari, "hpl putih");
  await screen.findByRole("option", { name: /HPL Putih Doff/ });
  await u.keyboard("{Enter}");
  await screen.findAllByTestId("baris-keranjang");
  return cari;
}

const tombolSimpan = () => screen.getByRole("button", { name: /Proses/ }) as HTMLButtonElement;

describe("Kasir: the connection comes back", () => {
  it("after the resends failed, the browser's online event enables Simpan again", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    pasang(a);
    await tambahHpl(u);
    a.putus = true;
    await u.click(tombolSimpan());
    await screen.findByRole("button", { name: "Periksa nota ini" });
    expect(tombolSimpan().disabled).toBe(true);
    a.putus = false;
    act(() => { fireEvent(window, new Event("online")); });
    await waitFor(() => expect(tombolSimpan().disabled).toBe(false));
    // the outcome is still unknown (Periksa nota ini is still there): holding the cart would drop its key, so Tahan waits
    expect((screen.getByRole("button", { name: "Tahan" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("Periksa nota ini that reads 'not saved' leaves Simpan usable (same key)", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    pasang(a);
    await tambahHpl(u);
    a.putus = true;
    await u.click(tombolSimpan());
    const periksa = await screen.findByRole("button", { name: "Periksa nota ini" });
    a.putus = false;
    await u.click(periksa);
    expect(await screen.findByText(/Nota belum tersimpan/)).toBeTruthy();
    await waitFor(() => expect(tombolSimpan().disabled).toBe(false));
    await u.click(tombolSimpan());
    expect((await screen.findByTestId("kertas-nota")).textContent).toContain("INV-261207-001");
    const kunci = a.log.filter((x) => x.aksi === "simpan_nota").map((x) => x.kunci);
    expect(new Set(kunci).size).toBe(1);
  });
});

describe("CariBarang keys", () => {
  it("Enter right after typing (before the next frame) adds the typed item, not a row of the old list", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    pasang(a);
    const cari = await tambahHpl(u);                      // HPL is now in the recents
    await u.click(screen.getByRole("button", { name: "Hapus baris 1" }));
    await waitFor(() => expect(screen.queryAllByTestId("baris-keranjang")).toHaveLength(0));
    act(() => {
      fireEvent.change(cari, { target: { value: "lem kuning" } });
      fireEvent.keyDown(cari, { key: "Enter" });
    });
    const baris = await screen.findAllByTestId("baris-keranjang");
    expect(baris).toHaveLength(1);
    expect(baris[0]!.textContent).toContain("Lem Kuning");
  });

  it("Escape clears the text; a second Escape on the empty box closes the list until the next input", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    pasang(a);
    const cari = await tambahHpl(u);
    await u.type(cari, "xyzq");
    await u.keyboard("{Escape}");
    await waitFor(() => expect(cari.value).toBe(""));
    expect(within(screen.getByRole("listbox", { name: "Hasil cari" })).queryAllByRole("option").length).toBeGreaterThan(0);  // the recents
    await u.keyboard("{Escape}");
    await waitFor(() => expect(within(screen.getByRole("listbox", { name: "Hasil cari" })).queryAllByRole("option")).toHaveLength(0));
    await u.keyboard("{Enter}");
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);    // Enter on a closed list adds nothing
    await u.type(cari, "lem");
    expect((await within(screen.getByRole("listbox", { name: "Hasil cari" })).findAllByRole("option")).length).toBeGreaterThan(0);
  });
});

describe("DialogPersetujuan", () => {
  it("after a rejection, a new request with a new reason gets a new key", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    pasang(a);
    await tambahHpl(u);
    await u.type(screen.getByLabelText("Diskon nota"), "50000");
    await u.click(await screen.findByRole("button", { name: "Diskon: perlu persetujuan" }));
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.type(within(d).getByLabelText("Alasan"), "pelanggan lama");
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(pilih, "uid-senior-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "111111");
    await u.click(within(d).getByRole("button", { name: "Tolak" }));
    expect(await within(d).findByText("Permintaan ditolak")).toBeTruthy();
    await u.clear(within(d).getByLabelText("Alasan"));
    await u.type(within(d).getByLabelText("Alasan"), "pembelian besar");
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    expect(await within(d).findByRole("combobox", { name: "Penyetuju" })).toBeTruthy();
    expect(within(d).queryByText(/Kunci permintaan sudah dipakai/)).toBeNull();
    const kunci = a.log.filter((x) => x.aksi === "minta_persetujuan").map((x) => x.kunci);
    expect(kunci).toHaveLength(2);
    expect(kunci[0]).not.toBe(kunci[1]);
  });
});

describe("Riwayat: Batalkan", () => {
  it("a tempo nota paid in part later is cancelled with the chosen refund method", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka("pemilik@contoh.test");
    const s = await satuanDari(a, CV, "LEM-0001");
    const muatan = (total: number) => ({
      versi: 1, jenis_nota: "eceran", pelanggan_id: null as string | null,
      tingkat_harga: null, persetujuan_tingkat_id: null,
      baris: [{ barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty: "1", harga_manual: null }],
      diskon_nota: null, ongkir: 0, persetujuan_ongkir_id: null,
      pembayaran: [{ metode: "tempo", jumlah: total, uang_diterima: null, referensi: null }],
      persetujuan_tempo_id: null, komisi: null, total_tampil: total, minta_cetak: false, salinan: null, perangkat: "PC kasir", catatan: null,
    });
    const andi = (await a.daftarPelanggan(CV, "Andi", 10, 0))[0]!;
    const kunci = kunciBaru();
    const m1 = { ...muatan(1), pelanggan_id: andi.pelangganId };
    const j1 = await a.aksiSekali("simpan_nota", CV, kunci, m1);
    const total = (j1.rincian as { total: number }).total;
    const j = await a.aksiSekali("simpan_nota", CV, kunci, { ...muatan(total), pelanggan_id: andi.pelangganId });
    expect(j.ok, JSON.stringify([j1.kode, j.kode, j.rincian])).toBe(true);
    const nota = (j.data as { nota: { id: string; nomor: string } }).nota;
    const bayar = await a.aksiSekali("terima_pembayaran_tempo", CV, kunciBaru(), { versi: 1, nota_id: nota.id, metode: "tunai", jumlah: 20_000,
      uang_diterima: 20_000, referensi: null, minta_cetak: false, perangkat: "PC kasir" });
    expect(bayar.ok).toBe(true);
    pasang(a, "/riwayat");
    await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(nota.nomor));
    const detail = await screen.findByRole("dialog", { name: "Detail nota" });
    await u.type(within(detail).getByLabelText("Alasan batal"), "salah barang");
    await u.selectOptions(within(detail).getByLabelText("Cara pengembalian"), "transfer");
    await u.type(within(detail).getByLabelText("Referensi pengembalian"), "TRF-UJI-1");
    await u.click(within(detail).getByRole("button", { name: "Batalkan nota" }));
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.type(within(d).getByLabelText("Alasan"), "salah barang");
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(pilih, "uid-pemilik-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "222222");
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    expect(await screen.findByText(`Nota ${nota.nomor} dibatalkan`)).toBeTruthy();
    const kirim = a.log.filter((x) => x.aksi === "batalkan_nota");
    expect(kirim.at(-1)!.muatan).toMatchObject({ pengembalian: { metode: "transfer", referensi: "TRF-UJI-1" } });
  });
});
