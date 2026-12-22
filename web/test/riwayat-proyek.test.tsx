// [rev 3.54] (R3f) Riwayat's nota detail names the project and the tukang, shows the commission only on request, and shows the warnings of a
// Batalkan (through an approval) and of a Koreksi. Every name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, muatanTunai, satuanDari } from "./bantu.ts";

type M = Record<string, unknown>;
type U = ReturnType<typeof userEvent.setup>;
const ANDI = "0c0f0000-0000-4000-8000-c00000000001";   // "Pak Andi Tukang" (P-001)
const PROYEK = "c9a00000-0000-4000-8000-000000000001";

afterEach(() => { vi.restoreAllMocks(); });

async function siap() {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("kasir@contoh.test", "sandi123");
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
async function jual(a: AdapterPalsu) {
  const s = await satuanDari(a, CV, "LEM-0001");
  const kunci = kunciBaru();
  const muat = (total: number) => {
    const m = muatanTunai(s, "1", total, {});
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
type Dalam = { nota: { id: string; proyek_id: string | null; komisi: { penerima_id: string; jumlah: number } | null }[]; proyek: M[] };
/** The saved nota named a project of Andi's and, unless told not to, his commission (put into the fake as the database would hold it). */
function beriProyek(a: AdapterPalsu, notaId: string, komisi: number | null = 100_000, proyekId: string | null = PROYEK) {
  const d = a as unknown as Dalam;
  if (!d.proyek.some((p) => p.id === PROYEK)) d.proyek.push({ id: PROYEK, nama: "Rumah Contoh Adib", namaKunci: "rumah contoh adib", tukangId: ANDI, pemilikRumah: null, alamat: null, catatan: null, aktif: true,
    dibuatPada: SEKARANG.toISOString(), dibuatOleh: "uid-kasir-1", diubahPada: SEKARANG.toISOString(), diubahOleh: "uid-kasir-1" });
  const n = d.nota.find((x) => x.id === notaId)!;
  n.proyek_id = proyekId;
  n.komisi = komisi === null ? null : { penerima_id: ANDI, jumlah: komisi };
}
function pasang(a: AdapterPalsu) {
  render(
    <MemoryRouter initialEntries={["/riwayat"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
async function buka(u: U, nomor: string) {
  await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(nomor));
  return screen.findByRole("dialog", { name: "Detail nota" });
}
const bagian = (d: HTMLElement) => within(d).queryByRole("region", { name: "Proyek dan tukang" });

describe("the nota detail", () => {
  it("names Proyek and Tukang; the commission only after Lihat, hidden again on the next opening", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const n = await jual(a);
    beriProyek(a, n.id);
    pasang(a);
    let d = await buka(u, n.nomor);
    await waitFor(() => expect(bagian(d)!.textContent).toContain("Proyek: Rumah Contoh Adib"));
    expect(bagian(d)!.textContent).toContain("Tukang: Pak Andi Tukang");
    expect(bagian(d)!.textContent).toContain("Komisi tidak dicetak di struk.");
    expect(d.textContent).not.toContain("Rp 100.000");
    await u.click(within(bagian(d)!).getByRole("button", { name: "Lihat" }));
    expect(within(d).getByTestId("nota-komisi").textContent).toBe("Rp 100.000");
    expect(within(d).getByTestId("kertas-nota").textContent).not.toContain("Komisi");
    await u.click(within(d).getByRole("button", { name: /Tutup/ }));
    d = await buka(u, n.nomor);
    await waitFor(() => expect(bagian(d)).not.toBeNull());
    expect(within(d).queryByTestId("nota-komisi")).toBeNull();
  });

  it("a project without a recipient names the project's tukang and no commission; a nota with neither has no block", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const n1 = await jual(a);
    const n2 = await jual(a);
    beriProyek(a, n1.id, null);
    pasang(a);
    let d = await buka(u, n1.nomor);
    await waitFor(() => expect(bagian(d)!.textContent).toContain("Tukang: Pak Andi Tukang"));
    expect(within(bagian(d)!).queryByRole("button", { name: "Lihat" })).toBeNull();
    await u.click(within(d).getByRole("button", { name: /Tutup/ }));
    d = await buka(u, n2.nomor);
    await within(d).findByTestId("kertas-nota");
    expect(bagian(d)).toBeNull();
  });
});

describe("the warnings of an ended nota", () => {
  it("Batalkan through an approval says that the owner must look, without the amount (the house owner may stand there)", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const n = await jual(a);
    beriProyek(a, n.id);
    const b = await a.aksiSekali("bayar_komisi", CV, kunciBaru(), { versi: 1, penerima_id: ANDI, bruto: 100_000, tempat: "laci", nota_id: n.id, catatan: null, neto_tampil: 97_500 });
    expect(b.ok, JSON.stringify([b.kode, b.rincian])).toBe(true);
    const kirim = vi.spyOn(a, "aksiSekali");
    pasang(a);
    const d = await buka(u, n.nomor);
    await u.type(await within(d).findByLabelText("Alasan batal"), "pembeli batal");
    await u.click(within(d).getByRole("button", { name: "Batalkan nota" }));
    const s = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.click(within(s).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(s).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(pilih, "uid-pemilik-1");
    await u.type(within(s).getByLabelText("PIN penyetuju"), "222222");
    await u.click(within(s).getByRole("button", { name: "Setujui" }));
    await within(d).findByText(`Nota ${n.nomor} dibatalkan`);
    const i = kirim.mock.calls.findIndex((c) => c[0] === "batalkan_nota");
    const jawaban = await (kirim.mock.results[i]!.value as ReturnType<AdapterPalsu["aksiSekali"]>);
    expect(jawaban.peringatan.map((p) => p.kode)).toContain("KOMISI_LEBIH_BAYAR");
    const pesan = jawaban.peringatan.find((p) => p.kode === "KOMISI_LEBIH_BAYAR")!.pesan;
    expect(pesan).toContain("terbayar");
    expect(within(d).getByText("Pembayaran untuk Pak Andi Tukang perlu dicek Pemilik di menu Proyek & Komisi.")).toBeTruthy();
    expect(within(d).queryByText(pesan)).toBeNull();
  });

  it("a Koreksi that leaves the tukang over-paid says so on Riwayat, where it returns, without the amount", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const n = await jual(a);
    beriProyek(a, n.id, 100_000, null);
    const b = await a.aksiSekali("bayar_komisi", CV, kunciBaru(), { versi: 1, penerima_id: ANDI, bruto: 100_000, tempat: "laci", nota_id: n.id, catatan: null, neto_tampil: 97_500 });
    expect(b.ok, JSON.stringify([b.kode, b.rincian])).toBe(true);
    const kirim = vi.spyOn(a, "aksiSekali");
    pasang(a);
    let d = await buka(u, n.nomor);
    await u.click(await within(d).findByRole("button", { name: "Koreksi nota" }));
    await screen.findByRole("region", { name: "Koreksi nota" });
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang").length).toBe(1));
    const q = screen.getByLabelText("Qty baris 1");
    await u.clear(q);
    await u.type(q, "2{Enter}");
    await waitFor(() => expect(screen.getByTestId("selisih-koreksi").textContent).toMatch(/Kurang bayar/));
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah qty");
    await u.click(screen.getByRole("button", { name: /Proses koreksi/ }));
    d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(pilih, "uid-senior-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "111111");
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    await screen.findByTestId("kertas-nota");
    const i = kirim.mock.calls.findIndex((c) => c[0] === "koreksi_nota");
    const jawaban = await (kirim.mock.results[i]!.value as ReturnType<AdapterPalsu["aksiSekali"]>);
    const pesan = jawaban.peringatan.find((p) => p.kode === "KOMISI_LEBIH_BAYAR")!.pesan;
    await u.click(screen.getByRole("link", { name: "Riwayat" }));
    await screen.findByRole("table", { name: "Daftar nota" });
    expect(screen.getByText("Pembayaran untuk Pak Andi Tukang perlu dicek Pemilik di menu Proyek & Komisi.")).toBeTruthy();
    expect(screen.queryByText((t) => t.includes(pesan))).toBeNull();
  });
});
