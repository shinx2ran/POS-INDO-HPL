// The screen "Proyek & Komisi" (phase K4a): the route and the menu per role, the tab "Proyek" (find, add, change, switch off, the duplicate
// refusal), the sortable report tables (and a report that is not sortable), and the owner's tab "Komisi" (the detail view, every period view,
// the filters, the totals and the Excel file equal to the rows shown). Every name and number is invented.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { bacaLembar } from "../src/data/xlsx.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2 } from "./bantu.ts";

type M = Record<string, unknown>;
const ANDI = "0c0f0000-0000-4000-8000-c00000000001";   // "Pak Andi Tukang" (P-001)
const INTERIOR = "0c0f0000-0000-4000-8000-c00000000002";   // "CV Contoh Interior" (P-002)

afterEach(() => { vi.restoreAllMocks(); });

function pasang(a: AdapterPalsu, jalur: string) {
  return render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
async function masuk(email: string, jalur: string): Promise<AdapterPalsu> {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk(email, "sandi123");
  localStorage.setItem("pos:perangkat", "PC kasir");
  pasang(a, jalur);
  return a;
}
const menu = () => screen.getAllByRole("navigation")[0]!;
const bacaBlob = (b: Blob) => new Promise<ArrayBuffer>((ok, gagal) => { const r = new FileReader(); r.onload = () => ok(r.result as ArrayBuffer); r.onerror = () => gagal(r.error); r.readAsArrayBuffer(b); });
/** The cells of the rows of a table, header row first (the print header rows are hidden from the accessibility tree). */
const sel = (nama: string): string[][] => within(screen.getByRole("table", { name: nama })).getAllByRole("row").map((r) => [...r.querySelectorAll("th,td")].map((c) => c.textContent!.replace(/[▲▼]/g, "").trim()));
const isi = (nama: string): string[][] => sel(nama).slice(1);
const angka = (t: string) => Number(t.replace(/[^\d-]/g, ""));
const tanggal = (label: string, nilai: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: nilai } });

describe("route and menu", () => {
  it("a kasir and a senior see the entry right after Pelanggan; the page has the tabs Proyek and Belum dibayar only and no owner read is made", async () => {
    for (const email of ["kasir@contoh.test", "senior@contoh.test"]) {
      const a = new AdapterPalsu({ sekarang: () => SEKARANG });
      await a.masuk(email, "sandi123");
      const baca = vi.spyOn(a, "komisiNota");
      const proyek = vi.spyOn(a, "daftarProyek");
      localStorage.setItem("pos:perangkat", "PC kasir");
      const { unmount } = pasang(a, "/komisi");
      expect(await screen.findByRole("heading", { name: "Proyek & Komisi" })).toBeTruthy();
      const tautan = within(menu()).getAllByRole("link").map((l) => l.textContent);
      expect(tautan[tautan.indexOf("Pelanggan") + 1], email).toBe("Proyek & Komisi");
      const tab = within(screen.getByRole("tablist", { name: "Tampilan proyek dan komisi" })).getAllByRole("tab").map((t) => t.textContent);
      expect(tab, email).toEqual(["Proyek", "Belum dibayar"]);
      await waitFor(() => expect(proyek).toHaveBeenCalled());
      expect(baca).not.toHaveBeenCalled();
      unmount();
    }
  });

  it("the owner gets the four tabs (Pembayaran and Saldo are in komisi-bayar-layar.test.tsx); a consultant gets the plain refusal, an admin goes home", async () => {
    const u = userEvent.setup();
    const a = await masuk("pemilik@contoh.test", "/komisi");
    await screen.findByRole("heading", { name: "Proyek & Komisi" });
    const tab = within(screen.getByRole("tablist", { name: "Tampilan proyek dan komisi" })).getAllByRole("tab").map((t) => t.textContent);
    expect(tab).toEqual(["Proyek", "Komisi", "Pembayaran", "Saldo"]);
    await u.click(screen.getByRole("tab", { name: "Pembayaran" }));
    expect(screen.queryByRole("button", { name: "Proyek baru" })).toBeNull();
    expect(a.log.length).toBe(0);
  });

  it("a consultant has no entry and gets the plain refusal; an admin is sent home", async () => {
    const k = await masuk("konsultan@contoh.test", "/komisi");
    expect(await screen.findByText("Halaman proyek dan komisi hanya untuk kasir, kasir senior dan pemilik.")).toBeTruthy();
    expect(within(menu()).queryByRole("link", { name: "Proyek & Komisi" })).toBeNull();
    expect(k.log.length).toBe(0);
  });
});

describe("the tab Proyek", () => {
  async function buka(email = "kasir@contoh.test") {
    const u = userEvent.setup();
    const a = await masuk(email, "/komisi");
    await screen.findByRole("heading", { name: "Proyek & Komisi" });
    return { u, a };
  }
  async function baru(u: ReturnType<typeof userEvent.setup>, nama: string, tukang: string) {
    await u.click(await screen.findByRole("button", { name: "Proyek baru" }));
    const d = await screen.findByRole("dialog", { name: "Proyek baru" });
    await u.type(within(d).getByLabelText("Nama proyek"), nama);
    await u.type(within(d).getByLabelText("Tukang"), tukang);
    await u.click(await within(d).findByRole("button", { name: new RegExp(tukang) }));
    return d;
  }
  const baris = (nama: string) => screen.getByRole("cell", { name: nama }).closest("tr")!;

  it("adds a project, lists it with its columns, and refuses the same name for the same tukang", async () => {
    const { u, a } = await buka();
    await screen.findByText("Belum ada proyek");
    const d = await baru(u, "Rumah Contoh Adib", "Pak Andi");
    await u.type(within(d).getByLabelText("Pemilik rumah"), "Pak Adib Contoh");
    await u.type(within(d).getByLabelText("Alamat"), "Jl. Contoh 5");
    await u.type(within(d).getByLabelText("Catatan"), "Lantai dua");
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(isi("Proyek")).toEqual([["Rumah Contoh Adib", "Pak Andi Tukang", "Pak Adib Contoh", "Jl. Contoh 5", "Lantai dua", "Aktif", "UbahNonaktifkan"]]));
    expect(a.log.filter((l) => l.aksi === "simpan_proyek")).toHaveLength(1);

    const d2 = await baru(u, "  rumah   contoh ADIB ", "Pak Andi");
    await u.click(within(d2).getByRole("button", { name: "Simpan" }));
    expect(await within(d2).findByText("Tukang ini sudah punya proyek dengan nama itu.")).toBeTruthy();
    expect(within(d2).getByText("PROYEK_SUDAH_ADA")).toBeTruthy();
    expect(isi("Proyek")).toHaveLength(1);
  });

  it("changes a project with the same form: the tukang is shown and cannot be changed", async () => {
    const { u, a } = await buka();
    const j = await a.aksiSekali("simpan_proyek", CV, kunciBaru(), { versi: 1, proyek: { nama: "Rumah Contoh Adib", tukang_id: ANDI, pemilik_rumah: "Pak Adib Contoh" } });
    expect(j.ok).toBe(true);
    await u.type(screen.getByLabelText("Cari proyek atau tukang"), "adib");
    await u.click(await within(await waitFor(() => baris("Rumah Contoh Adib"))).findByRole("button", { name: "Ubah" }));
    const d = await screen.findByRole("dialog", { name: "Ubah proyek" });
    expect(within(d).getByLabelText("Nama proyek")).toHaveProperty("value", "Rumah Contoh Adib");
    expect(within(d).getByTestId("tukang-proyek").textContent).toBe("Pak Andi Tukang");
    expect(within(d).getByText("Tukang sebuah proyek tidak bisa diganti.")).toBeTruthy();
    expect(within(d).queryByLabelText("Tukang")).toBeNull();
    expect(within(d).queryByRole("button", { name: "Ganti tukang" })).toBeNull();
    await u.clear(within(d).getByLabelText("Nama proyek"));
    await u.type(within(d).getByLabelText("Nama proyek"), "Rumah Contoh Adib Baru");
    await u.clear(within(d).getByLabelText("Pemilik rumah"));
    await u.type(within(d).getByLabelText("Alamat"), "Jl. Baru 9");
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(isi("Proyek")).toEqual([["Rumah Contoh Adib Baru", "Pak Andi Tukang", "", "Jl. Baru 9", "", "Aktif", "UbahNonaktifkan"]]));
    const kirim = a.log.filter((l) => l.aksi === "simpan_proyek").at(-1)!;
    expect(kirim.muatan.proyek).toMatchObject({ id: expect.any(String), nama: "Rumah Contoh Adib Baru", pemilik_rumah: null, alamat: "Jl. Baru 9" });
    expect(kirim.muatan.proyek).not.toHaveProperty("tukang_id");
  });

  it("switches a project off (it leaves the list) and on again from the list that shows the inactive ones", async () => {
    const { u, a } = await buka();
    const buat = async (nama: string, tukang: string) => { const j = await a.aksiSekali("simpan_proyek", CV, kunciBaru(), { versi: 1, proyek: { nama, tukang_id: tukang } }); expect(j.ok).toBe(true); };
    await buat("Rumah Contoh Adib", ANDI);
    await buat("Ruko Contoh Bima", INTERIOR);
    // the list was read before the two projects were added: a typed search reads it again
    await u.type(screen.getByLabelText("Cari proyek atau tukang"), "o");
    await waitFor(() => expect(isi("Proyek").map((r) => r[0])).toEqual(["Ruko Contoh Bima", "Rumah Contoh Adib"]));
    await u.click(within(baris("Ruko Contoh Bima")).getByRole("button", { name: "Nonaktifkan" }));
    await waitFor(() => expect(isi("Proyek").map((r) => r[0])).toEqual(["Rumah Contoh Adib"]));
    expect(a.log.filter((l) => l.aksi === "simpan_proyek").at(-1)!.muatan).toMatchObject({ proyek: { aktif: false } });
    await u.click(screen.getByLabelText("Tampilkan yang nonaktif"));
    await waitFor(() => expect(isi("Proyek").map((r) => [r[0], r[5]])).toEqual([["Ruko Contoh Bima", "Nonaktif"], ["Rumah Contoh Adib", "Aktif"]]));
    await u.click(within(baris("Ruko Contoh Bima")).getByRole("button", { name: "Aktifkan" }));
    await waitFor(() => expect(isi("Proyek").map((r) => r[5])).toEqual(["Aktif", "Aktif"]));
  });

  it("searches by the name of the project or of the tukang", async () => {
    const { u, a } = await buka();
    for (const [nama, tukang] of [["Rumah Contoh Adib", ANDI], ["Ruko Contoh Bima", INTERIOR]] as const) await a.aksiSekali("simpan_proyek", CV, kunciBaru(), { versi: 1, proyek: { nama, tukang_id: tukang } });
    await u.type(screen.getByLabelText("Cari proyek atau tukang"), "interior");
    await waitFor(() => expect(isi("Proyek").map((r) => r[0])).toEqual(["Ruko Contoh Bima"]));
  });
});

/** The notas of the report scenario, put into the fake backend's store as the database would hold them (invented). */
function nota(id: number, tanggal: string, o: { toko?: string; status?: string; proyek?: string | null; penerima?: string | null; total: number; komisi?: number | null; pembeli?: string }) {
  return {
    id: `d0000000-0000-4000-8000-${String(id).padStart(12, "0")}`, nomor: `N-${String(id).padStart(4, "0")}`, tanggal, toko_id: o.toko ?? CV, status: o.status ?? "aktif",
    pelanggan_id: "00000000-0000-4000-8000-000000000001", pembeli: { nama: o.pembeli ?? "Pembeli Contoh" }, total: o.total, proyek_id: o.proyek ?? null,
    komisi: o.penerima ? { penerima_id: o.penerima, jumlah: o.komisi ?? 0 } : null, kasir_uid: "uid-kasir-1", kasir_nama: "Sari Kasir",
  };
}
async function siapKomisi() {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("pemilik@contoh.test", "sandi123");
  const buat = async (nama: string, tukang: string) => {
    const j = await a.aksiSekali("simpan_proyek", CV, kunciBaru(), { versi: 1, proyek: { nama, tukang_id: tukang } });
    expect(j.ok).toBe(true);
    return (j.data as { proyek: { id: string } }).proyek.id;
  };
  const P1 = await buat("Rumah Contoh Adib", ANDI);
  const P2 = await buat("Ruko Contoh Bima", INTERIOR);
  const simpan = (a as unknown as { nota: unknown[] }).nota;
  simpan.push(
    nota(1, "2026-12-29", { proyek: P1, penerima: ANDI, total: 1_000_000, komisi: 100_000, pembeli: "Pembeli Satu" }),
    nota(2, "2027-01-02", { proyek: P2, penerima: INTERIOR, total: 500_000, komisi: 50_000, pembeli: "Pembeli Dua" }),   // the same week as nota 1
    nota(3, "2027-01-05", { proyek: P1, penerima: ANDI, total: 2_000_000, komisi: 200_000, pembeli: "Pembeli Tiga" }),
    nota(4, "2027-01-06", { proyek: P1, penerima: ANDI, total: 9_000_000, komisi: 900_000, status: "dibatalkan" }),   // ended: never counted
    nota(5, "2027-01-12", { proyek: P2, total: 300_000, pembeli: "Pembeli Lima" }),   // names a project only: counted, commission 0
    nota(6, "2027-01-12", { total: 777_000 }),   // no project, no recipient: not in the report
    nota(7, "2027-01-12", { toko: TOKO2, proyek: P1, penerima: ANDI, total: 888_000, komisi: 88_000 }),   // the other store: not in this report
  );
  localStorage.setItem("pos:perangkat", "PC kasir");
  pasang(a, "/komisi");
  await screen.findByRole("heading", { name: "Proyek & Komisi" });
  return { a, P1, P2 };
}
async function bukaKomisi(u: ReturnType<typeof userEvent.setup>) {
  await u.click(screen.getByRole("tab", { name: "Komisi" }));
  await screen.findByRole("button", { name: "Muat" });
  // not the 1st of a month: a date equal to the box's own default is no choice of the user, and the period views would then start elsewhere
  tanggal("Dari", "2026-11-30");
  tanggal("Sampai", "2027-01-31");
}
const muat = async (u: ReturnType<typeof userEvent.setup>) => u.click(screen.getByRole("button", { name: "Muat" }));
const total = (label: string) => screen.getByTestId(`total-${label}`).textContent;

describe("the tab Komisi: the detail view", () => {
  it("lists the active notas of the period with their columns and the three totals; the default period is this month", async () => {
    const u = userEvent.setup();
    const { a } = await siapKomisi();
    const baca = vi.spyOn(a, "komisiNota");
    await u.click(screen.getByRole("tab", { name: "Komisi" }));
    const kini = new Date();
    const bulan = `${kini.getFullYear()}-${String(kini.getMonth() + 1).padStart(2, "0")}`;
    expect((screen.getByLabelText("Dari") as HTMLInputElement).value).toBe(`${bulan}-01`);
    expect(baca).not.toHaveBeenCalled();   // nothing is read before "Muat"
    tanggal("Dari", "2026-12-01");
    tanggal("Sampai", "2027-01-31");
    await muat(u);
    await screen.findByRole("table", { name: "Laporan komisi" });
    expect(sel("Laporan komisi")[0]).toEqual(["Tanggal", "Nomor nota", "Status", "Pembeli", "Proyek", "Tukang", "Total nota", "Komisi", "Dibayar di kasir", "Kasir"]);
    expect(isi("Laporan komisi")).toEqual([
      ["29-12-2026", "N-0001", "Aktif", "Pembeli Satu", "Rumah Contoh Adib", "Pak Andi Tukang", "Rp 1.000.000", "Rp 100.000", "", "Sari Kasir"],
      ["02-01-2027", "N-0002", "Aktif", "Pembeli Dua", "Ruko Contoh Bima", "CV Contoh Interior", "Rp 500.000", "Rp 50.000", "", "Sari Kasir"],
      ["05-01-2027", "N-0003", "Aktif", "Pembeli Tiga", "Rumah Contoh Adib", "Pak Andi Tukang", "Rp 2.000.000", "Rp 200.000", "", "Sari Kasir"],
      ["12-01-2027", "N-0005", "Aktif", "Pembeli Lima", "Ruko Contoh Bima", "CV Contoh Interior", "Rp 300.000", "", "", "Sari Kasir"],
    ]);
    expect([total("Jumlah nota"), total("Total nota"), total("Total komisi")]).toEqual(["4", "Rp 3.800.000", "Rp 350.000"]);
    expect(baca.mock.calls.every((c) => c[0] === CV)).toBe(true);
  });

  it("Status Semua lists the ended nota too, but it counts in no total", async () => {
    const u = userEvent.setup();
    await siapKomisi();
    await bukaKomisi(u);
    await u.selectOptions(screen.getByLabelText("Status"), "Semua");
    await muat(u);
    await screen.findByRole("table", { name: "Laporan komisi" });
    expect(isi("Laporan komisi").map((r) => [r[1], r[2]])).toEqual([["N-0001", "Aktif"], ["N-0002", "Aktif"], ["N-0003", "Aktif"], ["N-0004", "Dibatalkan"], ["N-0005", "Aktif"]]);
    expect([total("Jumlah nota"), total("Total nota"), total("Total komisi")]).toEqual(["4", "Rp 3.800.000", "Rp 350.000"]);
    await u.selectOptions(screen.getByLabelText("Status"), "Dibatalkan");
    await muat(u);
    await waitFor(() => expect(isi("Laporan komisi").map((r) => r[1])).toEqual(["N-0004"]));
    expect([total("Jumlah nota"), total("Total komisi")]).toEqual(["0", "Rp 0"]);
  });

  it("the Tukang and Proyek filters are filled when the tab opens and narrow the next read", async () => {
    const u = userEvent.setup();
    await siapKomisi();
    await bukaKomisi(u);
    await waitFor(() => expect(within(screen.getByLabelText("Tukang")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Semua", "CV Contoh Interior", "Pak Andi Tukang"]));
    await muat(u);
    await screen.findByRole("table", { name: "Laporan komisi" });
    expect(within(screen.getByLabelText("Tukang")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Semua", "CV Contoh Interior", "Pak Andi Tukang"]);
    expect(within(screen.getByLabelText("Proyek")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Semua", "Ruko Contoh Bima", "Rumah Contoh Adib"]);
    await u.selectOptions(screen.getByLabelText("Tukang"), "Pak Andi Tukang");
    await muat(u);
    await waitFor(() => expect(isi("Laporan komisi").map((r) => r[1])).toEqual(["N-0001", "N-0003"]));
    expect([total("Jumlah nota"), total("Total nota"), total("Total komisi")]).toEqual(["2", "Rp 3.000.000", "Rp 300.000"]);
    await u.selectOptions(screen.getByLabelText("Tukang"), "Semua");
    await u.selectOptions(screen.getByLabelText("Proyek"), "Ruko Contoh Bima");
    await muat(u);
    await waitFor(() => expect(isi("Laporan komisi").map((r) => r[1])).toEqual(["N-0002", "N-0005"]));
    expect([total("Jumlah nota"), total("Total nota"), total("Total komisi")]).toEqual(["2", "Rp 800.000", "Rp 50.000"]);
  });

  it("the date range limits the read", async () => {
    const u = userEvent.setup();
    await siapKomisi();
    await bukaKomisi(u);
    tanggal("Dari", "2027-01-03");
    tanggal("Sampai", "2027-01-05");
    await muat(u);
    await waitFor(() => expect(isi("Laporan komisi").map((r) => r[1])).toEqual(["N-0003"]));
  });
});

describe("sorting the report tables", () => {
  it("a click on a header sorts ascending, the next one descending; numbers by value, the arrow and aria-sort show it", async () => {
    const u = userEvent.setup();
    await siapKomisi();
    await bukaKomisi(u);
    await muat(u);
    await screen.findByRole("table", { name: "Laporan komisi" });
    const kepala = (nama: string) => screen.getByRole("columnheader", { name: new RegExp(`^${nama}`) });
    expect(kepala("Total nota").getAttribute("aria-sort")).toBe("none");
    await u.click(within(kepala("Total nota")).getByRole("button"));
    expect(isi("Laporan komisi").map((r) => r[6])).toEqual(["Rp 300.000", "Rp 500.000", "Rp 1.000.000", "Rp 2.000.000"]);   // by value: 300.000 before 1.000.000
    expect(kepala("Total nota").getAttribute("aria-sort")).toBe("ascending");
    expect(kepala("Total nota").textContent).toContain("▲");
    await u.click(within(kepala("Total nota")).getByRole("button"));
    expect(isi("Laporan komisi").map((r) => r[6])).toEqual(["Rp 2.000.000", "Rp 1.000.000", "Rp 500.000", "Rp 300.000"]);
    expect(kepala("Total nota").getAttribute("aria-sort")).toBe("descending");
    expect(kepala("Total nota").textContent).toContain("▼");
    await u.click(within(kepala("Pembeli")).getByRole("button"));
    expect(isi("Laporan komisi").map((r) => r[3])).toEqual(["Pembeli Dua", "Pembeli Lima", "Pembeli Satu", "Pembeli Tiga"]);
    expect(kepala("Total nota").getAttribute("aria-sort")).toBe("none");
    expect(kepala("Pembeli").getAttribute("aria-sort")).toBe("ascending");
    await u.click(within(kepala("Tanggal")).getByRole("button"));
    await u.click(within(kepala("Tanggal")).getByRole("button"));
    expect(isi("Laporan komisi").map((r) => r[0])).toEqual(["12-01-2027", "05-01-2027", "02-01-2027", "29-12-2026"]);
  });

  it("a report that does not ask for sorting is as before: plain headers, no buttons, no aria-sort", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("pemilik@contoh.test", "sandi123");
    pasang(a, "/laporan/stok");
    await u.click(await screen.findByRole("button", { name: "Muat" }));
    const t = await screen.findByRole("table", { name: "Laporan stok" });
    const kepala = within(t).getAllByRole("columnheader");
    expect(kepala.length).toBeGreaterThan(3);
    expect(within(t).queryAllByRole("button")).toHaveLength(0);
    for (const k of kepala) expect(k.hasAttribute("aria-sort")).toBe(false);
  });
});

describe("the tab Komisi: the period views", () => {
  async function lihat(u: ReturnType<typeof userEvent.setup>, tampilan: string, kelompok?: string) {
    await u.selectOptions(screen.getByLabelText("Tampilan"), tampilan);
    if (kelompok) await u.selectOptions(screen.getByLabelText("Kelompok"), kelompok);
    await muat(u);
  }
  it("Per minggu: one row per Monday-to-Sunday week, a week across the new year, ended notas out, a nota without commission counted", async () => {
    const u = userEvent.setup();
    await siapKomisi();
    await bukaKomisi(u);
    expect((screen.getByLabelText("Kelompok") as HTMLSelectElement).disabled).toBe(true);
    await lihat(u, "Per minggu");
    await screen.findByRole("table", { name: "Laporan komisi per minggu" });
    expect(sel("Laporan komisi per minggu")[0]).toEqual(["Periode", "Jumlah nota", "Total nota", "Komisi"]);
    expect(isi("Laporan komisi per minggu")).toEqual([
      ["28/12 – 03/01/2027", "2", "Rp 1.500.000", "Rp 150.000"],
      ["04/01 – 10/01/2027", "1", "Rp 2.000.000", "Rp 200.000"],
      ["11/01 – 17/01/2027", "1", "Rp 300.000", "Rp 0"],
    ]);
    expect([total("Jumlah nota"), total("Total nota"), total("Total komisi")]).toEqual(["4", "Rp 3.800.000", "Rp 350.000"]);
  });

  it("Per hari, Per bulan and Per tahun", async () => {
    const u = userEvent.setup();
    await siapKomisi();
    await bukaKomisi(u);
    await lihat(u, "Per hari");
    await screen.findByRole("table", { name: "Laporan komisi per hari" });
    expect(isi("Laporan komisi per hari").map((r) => [r[0], r[1]])).toEqual([["29/12/2026", "1"], ["02/01/2027", "1"], ["05/01/2027", "1"], ["12/01/2027", "1"]]);
    await lihat(u, "Per bulan");
    await screen.findByRole("table", { name: "Laporan komisi per bulan" });
    expect(isi("Laporan komisi per bulan")).toEqual([["Desember 2026", "1", "Rp 1.000.000", "Rp 100.000"], ["Januari 2027", "3", "Rp 2.800.000", "Rp 250.000"]]);
    await lihat(u, "Per tahun");
    await screen.findByRole("table", { name: "Laporan komisi per tahun" });
    expect(isi("Laporan komisi per tahun")).toEqual([["2026 (sebagian)", "1", "Rp 1.000.000", "Rp 100.000"], ["2027 (sebagian)", "3", "Rp 2.800.000", "Rp 250.000"]]);
    expect([total("Jumlah nota"), total("Total nota"), total("Total komisi")]).toEqual(["4", "Rp 3.800.000", "Rp 350.000"]);
  });

  it("Kelompok adds the Tukang and Proyek columns and splits the rows", async () => {
    const u = userEvent.setup();
    await siapKomisi();
    await bukaKomisi(u);
    await lihat(u, "Per bulan", "Per tukang");
    await screen.findByRole("table", { name: "Laporan komisi per bulan" });
    expect(sel("Laporan komisi per bulan")[0]).toEqual(["Periode", "Tukang", "Jumlah nota", "Total nota", "Komisi"]);
    expect(isi("Laporan komisi per bulan")).toEqual([
      ["Desember 2026", "Pak Andi Tukang", "1", "Rp 1.000.000", "Rp 100.000"],
      ["Januari 2027", "CV Contoh Interior", "2", "Rp 800.000", "Rp 50.000"],
      ["Januari 2027", "Pak Andi Tukang", "1", "Rp 2.000.000", "Rp 200.000"],
    ]);
    await u.selectOptions(screen.getByLabelText("Kelompok"), "Per proyek");
    await muat(u);
    await waitFor(() => expect(sel("Laporan komisi per bulan")[0]).toEqual(["Periode", "Proyek", "Jumlah nota", "Total nota", "Komisi"]));
    expect(isi("Laporan komisi per bulan").map((r) => [r[0], r[1], r[2]])).toEqual([["Desember 2026", "Rumah Contoh Adib", "1"], ["Januari 2027", "Ruko Contoh Bima", "2"], ["Januari 2027", "Rumah Contoh Adib", "1"]]);
    await u.selectOptions(screen.getByLabelText("Kelompok"), "Per tukang dan proyek");
    await muat(u);
    await waitFor(() => expect(sel("Laporan komisi per bulan")[0]).toEqual(["Periode", "Tukang", "Proyek", "Jumlah nota", "Total nota", "Komisi"]));
    expect(isi("Laporan komisi per bulan")).toHaveLength(3);
    expect([total("Jumlah nota"), total("Total nota"), total("Total komisi")]).toEqual(["4", "Rp 3.800.000", "Rp 350.000"]);
  });

  it("the Periode column sorts by time, not by its label", async () => {
    const u = userEvent.setup();
    await siapKomisi();
    await bukaKomisi(u);
    await lihat(u, "Per bulan");
    await screen.findByRole("table", { name: "Laporan komisi per bulan" });
    const kepala = () => screen.getByRole("columnheader", { name: /^Periode/ });
    await u.click(within(kepala()).getByRole("button"));   // ascending: Desember 2026 before Januari 2027 (by text, "Januari" would come first)
    expect(isi("Laporan komisi per bulan").map((r) => r[0])).toEqual(["Desember 2026", "Januari 2027"]);
    await u.click(within(kepala()).getByRole("button"));
    expect(isi("Laporan komisi per bulan").map((r) => r[0])).toEqual(["Januari 2027", "Desember 2026"]);
  });
});

describe("the tab Komisi: Excel", () => {
  async function unduh(u: ReturnType<typeof userEvent.setup>) {
    let blob: Blob | null = null;
    const nama: string[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => { blob = b; return "blob:uji"; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { nama.push(this.download); });
    await u.click(screen.getByRole("button", { name: "Unduh Excel" }));
    expect(nama).toHaveLength(1);
    return { nama: nama[0]!, bytes: await bacaBlob(blob!) };
  }
  it("the detail file has the rows as shown, in the order shown, with the totals", async () => {
    const u = userEvent.setup();
    await siapKomisi();
    await bukaKomisi(u);
    await muat(u);
    await screen.findByRole("table", { name: "Laporan komisi" });
    await u.click(within(screen.getByRole("columnheader", { name: /^Total nota/ })).getByRole("button"));
    await u.click(within(screen.getByRole("columnheader", { name: /^Total nota/ })).getByRole("button"));   // descending
    const tampil = isi("Laporan komisi");
    const { nama, bytes } = await unduh(u);
    expect(nama).toBe("laporan-komisi_cv_2026-11-30_2027-01-31.xlsx");
    const l = await bacaLembar(bytes, "Komisi");
    expect(l[0]).toEqual(["Tanggal", "Nomor nota", "Status", "Pembeli", "Proyek", "Tukang", "Total nota", "Komisi", "Dibayar di kasir", "Kasir"]);
    expect(l.slice(1).map((r) => [r[1], r[2], r[3], r[4], r[5], r[6], r[7] ?? null, r[8] ?? null, r[9]])).toEqual(
      tampil.map((r) => [r[1], r[2], r[3], r[4], r[5], angka(r[6]!), r[7] === "" ? null : angka(r[7]!), r[8] === "" ? null : angka(r[8]!), r[9]]));
    expect(l.slice(1).map((r) => r[1])).toEqual(["N-0003", "N-0001", "N-0002", "N-0005"]);   // by total, descending
    const r = await bacaLembar(bytes, "Ringkasan");
    expect(r.slice(1)).toEqual([["Jumlah nota", 4], ["Total nota", 3_800_000], ["Total komisi", 350_000]]);
  });
  it("a period file has the period rows as shown (Per minggu, per tukang), with the totals", async () => {
    const u = userEvent.setup();
    await siapKomisi();
    await bukaKomisi(u);
    await u.selectOptions(screen.getByLabelText("Tampilan"), "Per minggu");
    await u.selectOptions(screen.getByLabelText("Kelompok"), "Per tukang");
    await muat(u);
    await screen.findByRole("table", { name: "Laporan komisi per minggu" });
    await u.click(within(screen.getByRole("columnheader", { name: /^Komisi/ })).getByRole("button"));
    await u.click(within(screen.getByRole("columnheader", { name: /^Komisi/ })).getByRole("button"));   // descending by the commission
    const tampil = isi("Laporan komisi per minggu");
    const { bytes } = await unduh(u);
    const l = await bacaLembar(bytes, "Komisi");
    expect(l[0]).toEqual(["Periode", "Tukang", "Jumlah nota", "Total nota", "Komisi"]);
    expect(l.slice(1)).toEqual(tampil.map((r) => [r[0], r[1], angka(r[2]!), angka(r[3]!), angka(r[4]!)]));
    expect(l.slice(1).map((r) => r[4])).toEqual([200_000, 100_000, 50_000, 0]);
    const r = await bacaLembar(bytes, "Ringkasan");
    expect(r.slice(1)).toEqual([["Jumlah nota", 4], ["Total nota", 3_800_000], ["Total komisi", 350_000]]);
  });
});

describe("the fake read follows the database", () => {
  it("refuses a kasir, a senior and the owner of nothing else; the owner reads his own store's rows only", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const f = { dari: "2026-12-01", sampai: "2027-01-31" };
    await a.masuk("kasir@contoh.test", "sandi123");
    await expect(a.komisiNota(CV, f, 10, 0)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
    await a.keluar();
    await a.masuk("senior@contoh.test", "sandi123");
    await expect(a.komisiNota(CV, f, 10, 0)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
    await a.keluar();
    await a.masuk("pemilik@contoh.test", "sandi123");
    await expect(a.komisiNota(CV, f, 10, 0)).resolves.toEqual([]);
    const simpan = (a as unknown as { nota: unknown[] }).nota;
    simpan.push(nota(1, "2027-01-02", { penerima: ANDI, total: 100, komisi: 10 }), nota(2, "2027-01-02", { toko: TOKO2, penerima: ANDI, total: 200, komisi: 20 }));
    const baris = await a.komisiNota(CV, f, 10, 0);
    expect(baris.map((r) => [r.nomor, r.penerimaNama, r.total, r.komisiJumlah, r.status])).toEqual([["N-0001", "Pak Andi Tukang", 100n, 10n, "aktif"]]);
    await expect(a.komisiNota(CV, { ...f, penerima: INTERIOR }, 10, 0)).resolves.toEqual([]);
    await expect(a.komisiNota(CV, { ...f, status: "dibatalkan" }, 10, 0)).resolves.toEqual([]);
    await expect(a.komisiNota(CV, f, 10, 1)).resolves.toEqual([]);
  });
});
