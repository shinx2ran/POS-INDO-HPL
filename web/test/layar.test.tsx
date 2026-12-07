// Screens against the fake adapter: sign-in and Lupa sandi, a cash sale to the print view, the
// "Tidak ada koneksi" state, "Periksa nota ini" after a lost answer, and an approval by PIN.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PESAN_LUPA_SANDI } from "../src/hal/Masuk.tsx";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG } from "./bantu.ts";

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

async function tambahHpl(u: ReturnType<typeof userEvent.setup>) {
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  await u.type(cari, "hpl putih");
  await screen.findByRole("option", { name: /HPL Putih Doff/ });
  await u.keyboard("{Enter}");
  await screen.findAllByTestId("baris-keranjang");
}

afterEach(() => vi.restoreAllMocks());

describe("Masuk", () => {
  it("refuses a wrong password, then Lupa sandi gives the same answer for any address", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    pasang(a);
    await u.type(await screen.findByLabelText("Email"), "kasir@contoh.test");
    await u.type(screen.getByLabelText("Sandi"), "salah");
    await u.click(screen.getByRole("button", { name: "Masuk" }));
    expect(await screen.findByRole("status")).not.toHaveProperty("textContent", "");
    await u.click(screen.getByRole("button", { name: "Lupa sandi" }));
    expect(await screen.findByText(PESAN_LUPA_SANDI)).toBeTruthy();
    expect(a.emailReset).toEqual(["kasir@contoh.test"]);
  });

  it("signs in and opens Kasir with the store's name in the top bar", async () => {
    const u = userEvent.setup();
    pasang(new AdapterPalsu({ sekarang: () => SEKARANG }));
    await u.type(await screen.findByLabelText("Email"), "kasir@contoh.test");
    await u.type(screen.getByLabelText("Sandi"), "sandi123");
    await u.click(screen.getByRole("button", { name: "Masuk" }));
    expect(await screen.findByRole("textbox", { name: "Cari barang" })).toBeTruthy();
    expect((screen.getByRole("combobox", { name: "Toko" }) as HTMLSelectElement).selectedOptions[0]!.textContent).toBe("CV Contoh Jaya");
    expect(screen.queryByRole("link", { name: "Galat" })).toBeNull();
  });
});

describe("Kasir", () => {
  it("sells for cash with change and shows the printed nota", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    pasang(a);
    await tambahHpl(u);
    expect(screen.getByTestId("total").textContent).toContain("185.000");
    await u.type(screen.getByLabelText("Uang diterima"), "200000");
    expect(screen.getByTestId("kembalian").textContent).toContain("15.000");
    await u.click(screen.getByRole("button", { name: /Simpan/ }));
    const kertas = await screen.findByTestId("kertas-nota");
    expect(kertas.textContent).toContain("INV-261207-001");
    expect(kertas.textContent).toContain("Harga sudah termasuk PPN");
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(1);
  });

  it("a whole-only item refuses 1,5 before sending; edging takes 2,5 m", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    pasang(a);
    await tambahHpl(u);
    const qty = screen.getByLabelText("Qty baris 1");
    await u.clear(qty);
    await u.type(qty, "1,5{Enter}");
    expect(await screen.findByText(/bulat/i)).toBeTruthy();
    await u.click(screen.getByRole("button", { name: /Simpan/ }));
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(0);
    await u.click(screen.getByRole("button", { name: "Hapus baris 1" }));
    const cari = screen.getByRole("textbox", { name: "Cari barang" });
    await u.type(cari, "2,5*edging");
    await screen.findByRole("option", { name: /Edging PVC/ });
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getByTestId("total").textContent).toContain("8.750"));
  });

  it("shows Tidak ada koneksi and blocks saving while offline", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    pasang(a);
    await tambahHpl(u);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    act(() => { fireEvent(window, new Event("offline")); });
    expect((await screen.findAllByText(/Tidak ada koneksi/)).length).toBeGreaterThan(0);
    expect((screen.getByRole("button", { name: /Simpan/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("after a lost answer offers Periksa nota ini and finds the saved nota by its key", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    const asli = a.aksiSekali.bind(a);
    a.aksiSekali = async (...x) => {
      const j = await asli(...x);
      if (x[0] === "simpan_nota") throw new Error("network lost after commit");
      return j;
    };
    pasang(a);
    await tambahHpl(u);
    await u.click(screen.getByRole("button", { name: /Simpan/ }));
    await u.click(await screen.findByRole("button", { name: "Periksa nota ini" }));
    expect((await screen.findByTestId("kertas-nota")).textContent).toContain("INV-261207-001");
  });

  it("a discount over the limit asks for approval; the senior's PIN approves it at the counter", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    pasang(a);
    await tambahHpl(u);
    await u.type(screen.getByLabelText("Diskon nota"), "35000");
    await u.click(await screen.findByRole("button", { name: "Diskon: perlu persetujuan" }));
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.type(within(d).getByLabelText("Alasan"), "Pelanggan lama");
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(pilih, "uid-senior-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "000000");
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    expect(await within(d).findByText("PIN salah")).toBeTruthy();
    await u.type(within(d).getByLabelText("PIN penyetuju"), "111111");
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    expect(await screen.findByText("Diskon disetujui")).toBeTruthy();
    await u.click(screen.getByRole("button", { name: /Simpan/ }));
    expect((await screen.findByTestId("kertas-nota")).textContent).toContain("150.000");
  });
});

describe("Riwayat and Kas harian", () => {
  it("Riwayat lists today's nota; the owner sees the error list", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka("pemilik@contoh.test");
    pasang(a);
    await tambahHpl(u);
    await u.click(screen.getByRole("button", { name: /Simpan/ }));
    await screen.findByTestId("kertas-nota");
    await u.click(screen.getByRole("button", { name: "Kembali" }));
    await u.click(screen.getByRole("link", { name: "Riwayat" }));
    expect(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText("INV-261207-001")).toBeTruthy();
    await u.click(screen.getByRole("link", { name: "Galat" }));
    expect(await screen.findByRole("table", { name: "Galat" })).toBeTruthy();
  });

  it("closes the drawer and prints the summary", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    pasang(a, "/kas");
    expect((await screen.findByTestId("uang-seharusnya")).textContent).toContain("100.000");
    await u.click(screen.getByRole("button", { name: "Tutup laci" }));
    await u.type(screen.getByLabelText("Uang dihitung di laci"), "90000");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    const r = await screen.findByTestId("kertas-ringkasan");
    expect(r.textContent).toContain("-10.000");
  });
});
