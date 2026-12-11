// Arsip nota / Arsip surat jalan: the Riwayat list opened view-only. The detail shows the paper, a Nota / Surat jalan
// switch and Tutup, nothing else; no write is sent. The normal /riwayat keeps its buttons. Every name is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "../src/App.tsx";
import type { NotaLengkap } from "../src/data/jenis.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, muatanTunai, satuanDari } from "./bantu.ts";

async function masuk() {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("kasir@contoh.test", "sandi123");
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
async function jual(a: AdapterPalsu): Promise<NotaLengkap> {
  const s = await satuanDari(a, CV, "HPL-0001");
  const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "2", 370_000));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return (j.data as { nota: NotaLengkap }).nota;
}
function pasang(a: AdapterPalsu, awal: string) {
  return render(
    <MemoryRouter initialEntries={[awal]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
const TIDAK_ADA = ["Cetak ulang", "Koreksi nota", "Batalkan nota"];
const bukaNota = async (u: ReturnType<typeof userEvent.setup>, nomor: string) => {
  await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(nomor));
  return screen.findByRole("dialog", { name: "Detail nota" });
};
/** Writes the fake logged: everything except the setup actions of the test itself. */
const tulis = (a: AdapterPalsu) => a.log.filter((x) => x.aksi !== "buka_sesi_kas" && x.aksi !== "simpan_nota");

beforeEach(() => localStorage.removeItem("pos:menu:grup"));

describe("Arsip", () => {
  it("the menu lists both entries after Riwayat, with the page titles and the note line", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    pasang(a, "/kasir");
    const nama = within(await screen.findByRole("link", { name: "Arsip nota" }).then(() => document.querySelector(".app-sisi-menu") as HTMLElement)).getAllByRole("link").map((l) => l.textContent);
    const i = nama.indexOf("Riwayat");
    expect(nama.slice(i, i + 3)).toEqual(["Riwayat", "Arsip nota", "Arsip surat jalan"]);
    await u.click(screen.getByRole("link", { name: "Arsip surat jalan" }));
    expect(await screen.findByRole("heading", { name: "Arsip surat jalan" })).toBeTruthy();
    expect(screen.getByText("Hanya untuk mencari dan melihat. Cetak ulang, koreksi dan pembatalan ada di menu Riwayat.")).toBeTruthy();
  });

  it("/arsip-nota lists a saved nota; its dialog has no print, correction, cancel or surat-jalan print button", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    const n = await jual(a);
    pasang(a, "/arsip-nota");
    expect(await screen.findByRole("heading", { name: "Arsip nota" })).toBeTruthy();
    const d = await bukaNota(u, n.nomor);
    await within(d).findByText(n.nomor, { exact: false });
    for (const t of TIDAK_ADA) expect(within(d).queryByRole("button", { name: t })).toBeNull();
    expect(within(d).queryByLabelText("Alasan batal")).toBeNull();
    expect(within(d).queryByLabelText("Catatan Coretax")).toBeNull();
    expect(within(d).queryByTestId("kertas-surat-jalan")).toBeNull();
    expect(within(d).getByRole("button", { name: "Tutup" })).toBeTruthy();
    expect(within(d).getByRole("button", { name: "Nota" }).getAttribute("aria-pressed")).toBe("true");
    expect(tulis(a)).toEqual([]);
  });

  it("the switch shows the surat jalan layout and back; nothing is written", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    const n = await jual(a);
    pasang(a, "/arsip-nota");
    const d = await bukaNota(u, n.nomor);
    await u.click(await within(d).findByRole("button", { name: "Surat jalan" }));
    expect(await within(d).findByTestId("kertas-surat-jalan")).toBeTruthy();
    expect(within(d).getByTestId("judul-surat-jalan").textContent).toBe("SURAT JALAN");
    expect(within(d).getByRole("button", { name: "Surat jalan" }).getAttribute("aria-pressed")).toBe("true");
    for (const t of TIDAK_ADA) expect(within(d).queryByRole("button", { name: t })).toBeNull();
    await u.click(within(d).getByRole("button", { name: "Nota" }));
    expect(within(d).queryByTestId("kertas-surat-jalan")).toBeNull();
    expect(tulis(a)).toEqual([]);
    await u.click(within(d).getByRole("button", { name: "Tutup" }));
    expect(screen.queryByRole("dialog", { name: "Detail nota" })).toBeNull();
  });

  it("/arsip-surat-jalan opens on the surat jalan layout, also on a phone", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    const n = await jual(a);
    localStorage.setItem("pos:perangkat", "HP");
    pasang(a, "/arsip-surat-jalan");
    expect(await screen.findByRole("heading", { name: "Arsip surat jalan" })).toBeTruthy();
    const d = await bukaNota(u, n.nomor);
    expect(await within(d).findByTestId("kertas-surat-jalan")).toBeTruthy();
    for (const t of TIDAK_ADA) expect(within(d).queryByRole("button", { name: t })).toBeNull();
    expect(tulis(a)).toEqual([]);
  });

  it("a cancelled nota is still viewable with its status, in its nota layout, and has no surat jalan switch", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    const n = await jual(a);
    // cancel it through Riwayat (the owner's approval at the counter), then look at it in the archive
    pasang(a, "/riwayat");
    const d0 = await bukaNota(u, n.nomor);
    await u.type(await within(d0).findByLabelText("Alasan batal"), "pembeli batal");
    await u.click(within(d0).getByRole("button", { name: "Batalkan nota" }));
    const p = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.click(within(p).getByRole("button", { name: "Minta persetujuan" }));
    const penyetuju = await within(p).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(penyetuju).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(penyetuju, "uid-pemilik-1");
    await u.type(within(p).getByLabelText("PIN penyetuju"), "222222");
    await u.click(within(p).getByRole("button", { name: "Setujui" }));
    expect(await within(d0).findByText(`Nota ${n.nomor} dibatalkan`)).toBeTruthy();
    await u.click(within(d0).getByRole("button", { name: "Tutup" }));
    await u.click(screen.getByRole("link", { name: "Arsip surat jalan" }));
    await screen.findByRole("heading", { name: "Arsip surat jalan" });
    const d = await bukaNota(u, n.nomor);
    expect(await within(d).findByText(/Nota ini sudah dibatalkan/)).toBeTruthy();
    expect(within(d).queryByRole("button", { name: "Surat jalan" })).toBeNull();
    expect(within(d).queryByTestId("kertas-surat-jalan")).toBeNull();
    for (const t of TIDAK_ADA) expect(within(d).queryByRole("button", { name: t })).toBeNull();
  }, 30_000);

  it("\"Cari nomor ini di semua tanggal\" works in arsip mode and opens the view-only dialog", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    const n = await jual(a);
    pasang(a, "/arsip-nota");
    await screen.findByRole("table", { name: "Daftar nota" });
    // a date range that excludes today, then the number
    const dari = screen.getAllByLabelText(/dari/i)[0] as HTMLInputElement;
    const sampai = screen.getAllByLabelText(/sampai/i)[0] as HTMLInputElement;
    await u.clear(dari); await u.type(dari, "2026-11-01");
    await u.clear(sampai); await u.type(sampai, "2026-11-02");
    await u.type(screen.getByPlaceholderText(/Cari nomor/), n.nomor);
    await u.click(await screen.findByRole("button", { name: "Cari nomor ini di semua tanggal" }));
    const d = await screen.findByRole("dialog", { name: "Detail nota" });
    await waitFor(() => expect(within(d).getByRole("button", { name: "Surat jalan" })).toBeTruthy());
    for (const t of TIDAK_ADA) expect(within(d).queryByRole("button", { name: t })).toBeNull();
    expect(tulis(a)).toEqual([]);
  });

  it("the normal /riwayat still shows its buttons", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    const n = await jual(a);
    pasang(a, "/riwayat");
    expect(await screen.findByRole("heading", { name: "Riwayat" })).toBeTruthy();
    expect(screen.queryByText(/Hanya untuk mencari dan melihat/)).toBeNull();
    const d = await bukaNota(u, n.nomor);
    for (const t of [...TIDAK_ADA, "Surat jalan"]) expect(await within(d).findByRole("button", { name: t })).toBeTruthy();
  });
});
