// [rev 3.54] (PLAN.md R2b, R2c, R2d, R2f; decisions 400, 401, 410) After the sale: the panel "Untuk tukang" shows nothing before "Buka", an
// Enter too many skips and pays nothing, "Nanti", a Koreksi and a paper nota say where he can be paid, the panel survives Surat jalan; a business, a
// tempo nota, a missing NIK and a smaller rest have their own words. Every name and number is invented.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { potongKomisi } from "@pos/hitung";
import type { BayarKomisiBaris } from "@pos/kontrak";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GalatTransport } from "../src/data/adapter.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { catatBayaran } from "../src/data/kabar-komisi.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { CV, hargaManual, muatanTunai, satuanDari } from "./bantu.ts";
import { ANDI, FEB, hpl, INTERIOR, keranjang, kunciLayar, log, type M, NIK, panel, pasang, pilihTukang, proses, proyekDi, RAHASIA, siap, tanpaNik, type U } from "./tukang-bantu.tsx";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); pengaturanKirim.opsi = {}; });
const NANTI = "Untuk Pak Andi Tukang belum dibayar. Bisa dibayar nanti di menu Proyek & Komisi.";
/** One sheet of HPL-0001 with a tukang, saved. */
async function jual(u: U, a: AdapterPalsu, nama?: string) {
  pasang(a);
  await hpl(u);
  await pilihTukang(u, nama);
  await proses(u);
  return panel();
}
const buka = (u: U, p: HTMLElement) => u.click(within(p).getByRole("button", { name: "Buka" }));
const bayarLain = async (a: AdapterPalsu, bruto: number) => {
  const nota = (await a.notaByKunci(CV, log(a, "simpan_nota")[0]!.kunci))[0]!;
  const j = await a.aksiSekali("bayar_komisi", CV, kunciBaru(), { versi: 1, penerima_id: ANDI, bruto, tempat: "laci", nota_id: nota.id, catatan: null, neto_tampil: potongKomisi(bruto, 50, 500).neto });
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
};

describe("closed until Buka", () => {
  it("shows its title only; Buka shows name and figures, Sembunyikan and the screen lock put them away", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const p = await jual(u, a);
    expect(p.textContent).toBe("Untuk tukangBukaNanti");
    await buka(u, p);
    expect(p.textContent).toContain("Komisi Pak Andi Tukang");
    expect(within(p).getByTestId("komisi-neto").textContent).toBe("Diterima tukang: Rp 6.148");
    await u.click(within(p).getByRole("button", { name: "Sembunyikan" }));
    expect(p.textContent).toBe("Untuk tukangBukaNanti");
    await buka(u, p);
    act(() => kunciLayar());
    await screen.findByRole("dialog", { name: "Layar terkunci" });
    await waitFor(() => expect(p.textContent).toBe("Untuk tukangBukaNanti"));
  });

  it("the focus is on Nanti, not on Kembali: one Enter puts the panel away with a sentence and pays nothing, the next one goes back", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const p = await jual(u, a);
    expect(document.activeElement).toBe(within(p).getByRole("button", { name: "Nanti" }));
    await u.keyboard("{Enter}");
    expect((await screen.findByTestId("tukang-nanti")).textContent).toBe(NANTI);
    expect(screen.queryByRole("region", { name: "Untuk tukang" })).toBeNull();
    expect(screen.getByTestId("kertas-nota")).toBeTruthy();
    expect(log(a, "bayar_komisi")).toHaveLength(0);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Kembali" }));
  });

  it("without anything for a tukang the focus stays on Kembali", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await proses(u);
    await screen.findByTestId("kertas-nota");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Kembali" }));
  });

  it("survives Surat jalan and back", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await jual(u, a);
    await u.click(screen.getByRole("button", { name: "Surat jalan" }));
    await screen.findByRole("textbox", { name: "Alamat kirim" });
    await u.click(screen.getByRole("button", { name: "Kembali" }));
    const p = await panel();
    await buka(u, p);
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await within(p).findByText("Komisi sudah dibayar: Rp 6.148 dari laci.");
    expect(within(p).getByRole("button", { name: "Tutup" })).toBeTruthy();
  });
});

describe("what can and cannot be paid", () => {
  it("a business is offered no payment and does not hold the focus", async () => {
    const u = userEvent.setup();
    const a = await siap();
    a.beli.pajak[CV]![0]!.komisiSelisihPenuh = true;
    (a as unknown as { pelanggan: { id: string; syarat: Record<string, unknown> }[] }).pelanggan.find((x) => x.id === INTERIOR)!.syarat[CV] = { tingkat: "tukang", tempoBoleh: false, limit: null, hari: null };
    const p = await jual(u, a, "CV Contoh Interior");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Kembali" }));
    await buka(u, p);
    expect(p.textContent).toContain("Badan usaha: menunggu konsultan pajak");
    expect(within(p).queryByRole("button", { name: "Bayar dari laci" })).toBeNull();
    await u.click(within(p).getByRole("button", { name: "Tutup" }));
    expect(screen.queryByTestId("tukang-nanti")).toBeNull();
  });

  it("a recipient made a business meanwhile: the database's text, and no button to try again", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const p = await jual(u, a);
    await buka(u, p);
    (a as unknown as { pelanggan: { id: string; orangBadan: string }[] }).pelanggan.find((x) => x.id === ANDI)!.orangBadan = "badan";
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    expect((await within(p).findByRole("alert")).textContent).toContain("Komisi untuk badan usaha belum bisa dibayar");
    expect(within(p).queryByRole("button", { name: "Bayar dari laci" })).toBeNull();
    expect(log(a, "bayar_komisi")).toHaveLength(1);
  });

  it("a rest: says why and offers exactly that; nothing left: says so and closes", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const p = await jual(u, a);
    await bayarLain(a, 1_000);
    await buka(u, p);
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await within(p).findByText("Sebagian sudah dibayar, atau dipotong kelebihan sebelumnya. Sisa yang bisa dibayar Rp 5.306.");
    expect(within(p).getByTestId("komisi-bruto").textContent).toBe("Komisi: Rp 5.306");
    await bayarLain(a, 5_306);
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await within(p).findByText("Pak Andi Tukang sudah dibayar dari layar lain setelah nota ini, atau kelebihan bayar sebelumnya dipotong. Cek sisanya di menu Proyek & Komisi.");
    expect(within(p).queryByRole("button", { name: "Bayar dari laci" })).toBeNull();
    expect(within(p).getByRole("button", { name: "Tutup" })).toBeTruthy();
  });

  it("a nota on tempo says that the buyer has not paid; paying stays possible", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await u.click(screen.getByRole("button", { name: "Ganti" }));
    await u.type(await screen.findByRole("textbox", { name: "Cari pelanggan" }), "Interior");
    await u.click(await screen.findByRole("button", { name: /CV Contoh Interior/ }));
    await hargaManual(u, screen.getByTitle("Harga manual"), "200000");
    await pilihTukang(u);
    await u.click(screen.getByRole("button", { name: "Tempo" }));
    await proses(u);
    const p = await panel();
    expect(p.textContent).toBe("Untuk tukangBukaNanti");
    await buka(u, p);
    expect(within(p).getByText("Nota ini tempo, pembeli belum membayar.")).toBeTruthy();
    expect(within(p).getByRole("button", { name: "Bayar dari laci" })).toBeTruthy();
  });

  it("no NIK: the panel says so, takes the number in place and then pays", async () => {
    const u = userEvent.setup();
    const a = await siap();
    tanpaNik(a);
    const p = await jual(u, a);
    await buka(u, p);
    expect(within(p).getByText("NIK/NPWP belum ada: komisi belum bisa dibayar")).toBeTruthy();
    await u.click(within(p).getByRole("button", { name: "Isi NIK/NPWP" }));
    await u.type(within(p).getByRole("textbox", { name: "Nomor NIK" }), NIK);
    await u.click(within(p).getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(within(p).queryByText("NIK/NPWP belum ada: komisi belum bisa dibayar")).toBeNull());
    expect(p.textContent).not.toContain(NIK);
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await within(p).findByText("Komisi sudah dibayar: Rp 6.148 dari laci.");
  });
});

describe("a Koreksi, a paper nota and the surat jalan", () => {
  async function koreksi(u: U, a: AdapterPalsu, bayarDulu: number) {
    const s = await satuanDari(a, CV, "HPL-0001");
    const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", 185_000, { komisi: { penerima_id: ANDI, jumlah: 6_306 } }));
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    const nota = (j.data as { nota: { nomor: string } }).nota;
    if (bayarDulu) await bayarLain(a, bayarDulu);
    pasang(a, "/riwayat");
    await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(nota.nomor));
    await u.click(await within(await screen.findByRole("dialog", { name: "Detail nota" })).findByRole("button", { name: "Koreksi nota" }));
    await screen.findByRole("region", { name: "Koreksi nota" });
    await waitFor(() => expect(screen.getByTestId("komisi-untuk")).toBeTruthy());
  }
  /** Sells one sheet with Pak Andi as a paper nota, approved with a PIN. */
  const notaKertas = async (u: U, a: AdapterPalsu) => {
    pasang(a);
    await hpl(u);
    await pilihTukang(u);
    await u.click(screen.getByRole("button", { name: "Nota kertas" }));
    await u.type(screen.getByLabelText("Nomor nota kertas"), "PK-0457");
    fireEvent.change(screen.getByLabelText("Tanggal nota kertas"), { target: { value: "2027-02-01" } });
    await u.click(screen.getByRole("button", { name: /Proses nota kertas/ }));
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.type(within(d).getByLabelText("Alasan"), "aplikasi mati");
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(pilih, "uid-senior-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "111111");
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
  };
  const setujuiKoreksi = async (u: U, sampaiCetak = true) => {
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah harga");
    await u.click(screen.getByRole("button", { name: /Proses koreksi/ }));
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(pilih, "uid-senior-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "111111");
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    if (sampaiCetak) await screen.findByTestId("kertas-nota");
  };

  it("after a Koreksi the print view says where he can be paid, without an amount and without the panel", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await koreksi(u, a, 0);
    await setujuiKoreksi(u);
    // nothing is claimed about what is still owed: part of it may have been paid for the old nota
    expect(screen.getByTestId("tukang-nanti").textContent).toBe("Cek pembayaran untuk Pak Andi Tukang di menu Proyek & Komisi.");
    expect(screen.getByTestId("kertas-nota").textContent).not.toContain("Pak Andi");
    expect(screen.queryByRole("region", { name: "Untuk tukang" })).toBeNull();
  });

  it("a Koreksi that leaves him paid too much: the warning on the till names no commission and no amount", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await koreksi(u, a, 6_306);
    await u.click(screen.getByRole("button", { name: "Tanpa tukang" }));
    await setujuiKoreksi(u);
    expect(screen.queryByTestId("tukang-nanti")).toBeNull();
    await u.click(screen.getByRole("link", { name: /Kasir/ }));
    await screen.findByText("Pembayaran untuk Pak Andi Tukang perlu dicek Pemilik di menu Proyek & Komisi.");
    expect(keranjang().textContent).not.toMatch(/6\.306|terbayar/);
  });

  it("the same Koreksi whose answer was lost: Periksa nota ini finds the nota and its warning too", async () => {
    pengaturanKirim.opsi = { jeda: [0, 0, 0], acak: () => 0 };
    const u = userEvent.setup();
    const a = await siap();
    await koreksi(u, a, 6_306);
    await u.click(screen.getByRole("button", { name: "Tanpa tukang" }));
    const asli = a.aksiSekali.bind(a);
    const spy = vi.spyOn(a, "aksiSekali").mockImplementation(async (...x) => { const j = await asli(...x); if (x[0] === "koreksi_nota") throw new GalatTransport("putus", "unavailable", null); return j; });
    await setujuiKoreksi(u, false);
    await u.click(await screen.findByRole("button", { name: "Periksa nota ini" }));
    await screen.findByTestId("kertas-nota");
    spy.mockRestore();
    await u.click(screen.getByRole("button", { name: "Kembali" }));   // to Riwayat, where the warning waits with the nota's number
    expect((await screen.findByText(/^Nota .+: Pembayaran untuk Pak Andi Tukang perlu dicek Pemilik di menu Proyek & Komisi\.$/))).toBeTruthy();
  });

  it("a paper nota: the sentence that he is not paid yet goes once he is paid", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await notaKertas(u, a);
    await screen.findByText(`Nota kertas PK-0457 tersimpan. ${NANTI}`);
    await u.click(screen.getByRole("link", { name: "Proyek & Komisi" }));
    await u.click(await screen.findByRole("tab", { name: "Belum dibayar" }));
    await u.click(await screen.findByRole("button", { name: "Bayar" }));
    const d = await screen.findByRole("dialog", { name: "Bayar komisi Pak Andi Tukang" });
    await waitFor(() => expect((within(d).getByRole("button", { name: "Bayar" }) as HTMLButtonElement).disabled).toBe(false));
    await u.click(within(d).getByRole("button", { name: "Bayar" }));
    await screen.findByText(/Komisi Pak Andi Tukang dibayar/);
    await u.click(screen.getByRole("link", { name: "Kasir" }));
    expect(await screen.findByText("Nota kertas PK-0457 tersimpan")).toBeTruthy();
    expect(screen.queryByText(/belum dibayar/)).toBeNull();
  });

  it("a paper nota's \"belum dibayar\" stays when only an older payment of his is confirmed after it", async () => {
    const u = userEvent.setup();
    const a = await siap();
    // an older commission, paid before the paper nota is saved; this tab hears of that payment only afterwards
    (a as unknown as { nota: M[] }).nota.push({ id: "d0000000-0000-4000-8000-000000000001", nomor: "N-1", tanggal: "2027-02-01", waktu: "2027-02-01T03:00:00Z", toko_id: CV, status: "aktif",
      pelanggan_id: "00000000-0000-4000-8000-000000000001", pembeli: { nama: "Pembeli Contoh" }, total: 1_000_000, proyek_id: null, baris: [], pembayaran: [], jenis_nota: "eceran",
      komisi: { penerima_id: ANDI, jumlah: 100_000 }, kasir_uid: "uid-kasir-1", kasir_nama: "Sari Kasir" });
    const j = await a.aksiSekali("bayar_komisi", CV, kunciBaru(), { versi: 1, penerima_id: ANDI, bruto: 100_000, tempat: "laci", nota_id: null, catatan: null, neto_tampil: 97_500, saldo_tampil: 100_000 });
    expect(j.ok).toBe(true);
    vi.setSystemTime(new Date(FEB.getTime() + 60_000));
    await notaKertas(u, a);
    await screen.findByText(`Nota kertas PK-0457 tersimpan. ${NANTI}`);
    act(() => { catatBayaran((j.data as { bayar_komisi: BayarKomisiBaris }).bayar_komisi); });
    screen.getByText(`Nota kertas PK-0457 tersimpan. ${NANTI}`);
  });

  it("a paper nota: the saved message says where he can be paid, without the amount", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await notaKertas(u, a);
    expect(await screen.findByText(`Nota kertas PK-0457 tersimpan. ${NANTI}`)).toBeTruthy();
    expect(keranjang().textContent).not.toMatch(/6\.306|6\.148/);
  });

  it("the project's address is the starting delivery address when the buyer has none", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const proyekId = await proyekDi(a, { alamat: "Jl. Contoh Proyek 7" });
    const s = await satuanDari(a, CV, "HPL-0001");
    const simpan = async (ekstra: M, total: number) => {
      const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", total, { proyek_id: proyekId, ...ekstra }));
      expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
      return (j.data as { nota: { nomor: string } }).nota.nomor;
    };
    const umum = await simpan({}, 185_000);
    const andi = await simpan({ pelanggan_id: ANDI }, 178_000);
    const alamat = async (nomor: string) => {
      const { unmount } = pasang(a, "/riwayat");
      await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(nomor));
      await u.click(await within(await screen.findByRole("dialog", { name: "Detail nota" })).findByRole("button", { name: "Surat jalan" }));
      const kotak = (await screen.findByRole("textbox", { name: "Alamat kirim" })) as HTMLTextAreaElement;
      await waitFor(() => expect(kotak.value).not.toBe(""));
      const isi = kotak.value;
      unmount();
      return isi;
    };
    expect(await alamat(umum)).toBe("Jl. Contoh Proyek 7");
    expect(await alamat(andi)).toBe("Jl. Contoh No. 1");
  });
});

it("nothing of the commission is on the after-sale screen before Buka", async () => {
  const u = userEvent.setup();
  const a = await siap();
  await jual(u, a);
  expect(document.querySelector("main")!.textContent!.replace("185.000", "")).not.toMatch(RAHASIA);
});
