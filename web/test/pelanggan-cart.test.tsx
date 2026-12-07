// [rev 3.7] The cart's customer belongs to the cart's store (decision 191; 4.5 "The Koreksi screen"; the two
// stores never mix): Koreksi carries the old nota's customer read by id however many customers the store has,
// Simpan waits for it and refuses when it cannot be read, Koreksi offers only the old nota's store's items, and a
// cart that moves to the other store reads its customer again for that store. Every name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell

function pasang(a: AdapterPalsu, awal: string) {
  return render(
    <MemoryRouter initialEntries={[awal]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}

async function masukDanBuka(sekarang = SEKARANG, toko: string[] = [CV]) {
  if (sekarang === FEB) vi.useFakeTimers({ toFake: ["Date"], now: FEB });   // the device's day too (tokoJual)
  const a = new AdapterPalsu({ sekarang: () => sekarang });
  await a.masuk("kasir@contoh.test", "sandi123");
  for (const t of toko) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}

/** 210 invented customers that sort before every real one ("Aaa ..."), so a page of 200 holds none of those. */
function banyakPelanggan(a: AdapterPalsu) {
  const daftar = (a as unknown as { pelanggan: M[] }).pelanggan;
  for (let i = 0; i < 210; i++) {
    daftar.push({ id: `0c0f0000-0000-4000-8000-${(0xa00000 + i).toString(16).padStart(12, "0")}`, kode: `PX-${i}`, nama: `Aaa Pelanggan ${String(i).padStart(3, "0")}`,
      alamat: null, telepon: null, jenisIdentitas: null, nomorIdentitas: null, jenisNotaBiasa: "eceran", terimaKomisi: false, syarat: {} });
  }
}

/** A cash sale of HPL-0001 to `pelanggan` through the fake (the total from its HARGA_BERUBAH answer). */
async function jual(a: AdapterPalsu, pelanggan: string) {
  const s = await satuanDari(a, CV, "HPL-0001");
  const kunci = kunciBaru();
  const muat = (total: number) => {
    const m = muatanTunai(s, "1", total, { pelanggan_id: pelanggan });
    const p = (m.pembayaran as M[])[0]!;
    p.jumlah = total;
    p.uang_diterima = total;
    return m;
  };
  const j1 = await a.aksiSekali("simpan_nota", CV, kunci, muat(1));
  const j = await a.aksiSekali("simpan_nota", CV, kunci, muat((j1.rincian as { total: number }).total));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return (j.data as { nota: { id: string; nomor: string } }).nota;
}

async function bukaKoreksi(u: U, nomor: string) {
  await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(nomor));
  const detail = await screen.findByRole("dialog", { name: "Detail nota" });
  await u.click(await within(detail).findByRole("button", { name: "Koreksi nota" }));
  await screen.findByRole("region", { name: "Koreksi nota" });
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang").length).toBe(1));
}

async function tambah(u: U, teks: string, nama: RegExp) {
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  await u.clear(cari);
  await u.type(cari, teks);
  await screen.findByRole("option", { name: nama });
  await u.keyboard("{Enter}");
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Koreksi carries the old nota's customer", () => {
  it("found by id among more than 200 customers, with its own tier and faktur setting", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    banyakPelanggan(a);
    const interior = (await a.daftarPelanggan(CV, "Interior", 10, 0))[0]!;
    const lama = await jual(a, interior.pelangganId);
    pasang(a, "/riwayat");
    await bukaKoreksi(u, lama.nomor);
    await waitFor(() => expect(screen.getByTestId("pelanggan").textContent).toBe("CV Contoh Interior"));
    expect(screen.queryByRole("button", { name: "Tingkat: perlu persetujuan" })).toBeNull();
  });

  it("Simpan koreksi is refused on the device while the customer cannot be read; nothing is asked or sent", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    const andi = (await a.daftarPelanggan(CV, "Andi", 10, 0))[0]!;
    const lama = await jual(a, andi.pelangganId);
    vi.spyOn(a, "pelangganById").mockRejectedValue(new Error("Tidak ada koneksi"));
    pasang(a, "/riwayat");
    await bukaKoreksi(u, lama.nomor);
    await screen.findByText(/Pelanggan Pak Andi Tukang tidak bisa dimuat/);
    expect(screen.getByTestId("pelanggan").textContent).toBe("Umum");
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah qty");
    const log = a.log.length;
    await u.click(screen.getByRole("button", { name: /Simpan koreksi/ }));
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    expect(a.log.slice(log).filter((x) => x.aksi === "minta_persetujuan" || x.aksi === "koreksi_nota")).toHaveLength(0);
  });
});

describe("the two stores never mix in a cart", () => {
  it("Koreksi offers only the old nota's store's items", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka(FEB, [CV, TOKO2]);
    const lama = await jual(a, "00000000-0000-0000-0000-000000000001");
    pasang(a, "/riwayat");
    await bukaKoreksi(u, lama.nomor);
    const cari = screen.getByRole("textbox", { name: "Cari barang" });
    await u.type(cari, "cat tembok");
    await waitFor(() => expect(screen.queryByRole("option", { name: /Cat Tembok Putih/ })).toBeNull());
    await u.clear(cari);
    await u.type(cari, "hpl putih");
    expect(await screen.findByRole("option", { name: /HPL Putih Doff/ })).toBeTruthy();
  });

  it("a cart that moves to the other store reads its customer again for that store", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka(FEB, [CV, TOKO2]);
    pasang(a, "/kasir");
    await tambah(u, "hpl putih", /HPL Putih Doff/);
    await u.click(screen.getByRole("button", { name: "Ganti" }));
    await u.type(screen.getByLabelText("Cari pelanggan"), "Andi");
    await u.click(await screen.findByRole("button", { name: /Pak Andi Tukang/ }));
    await waitFor(() => expect(screen.getByText(/tingkat tukang · tempo/)).toBeTruthy());
    await u.click(within(screen.getAllByTestId("baris-keranjang")[0]!).getByRole("button", { name: /Hapus/ }));
    await tambah(u, "cat tembok", /Cat Tembok Putih/);
    // the customer stays, with TOKO2's terms: no tier of the CV, no tempo there
    await waitFor(() => expect(screen.getByText(/P-001 · tingkat standar/)).toBeTruthy());
    expect(screen.queryByText(/tempo Rp/)).toBeNull();
    expect(screen.getByTestId("pelanggan").textContent).toBe("Pak Andi Tukang");
  });
});
