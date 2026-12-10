// Hitung stok: counting on the PC (4.9 kirim_hitung_pc, decision 291) on the fake backend. Who sees the menu entry and the page, the
// draft kept per user, the quantity rule, the exact payload of one hand-checked example, the replace warning, an unknown outcome
// sent again under the same key, a refusal, "Kiriman hitungan", the owner's "Diketik di PC", and that no stock or cost ever reaches the
// page (the count is blind). [rev 3.22] (decision 292) Any counter revises any area: the sheet starts from the count the review uses,
// whoever typed it; a PC call or a recount link beats a phone link (`kirimanBerlaku`). Every name and number is invented.
import { PESAN_KODE } from "@pos/kontrak";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { drafDariKiriman, kirimanBerlaku, type KirimanUrut, qtyDasarKeTeks, susunBarisPc } from "../src/data/hitung-pc.ts";
import { rahasiaBaru } from "../src/data/hitung.ts";
import type { BarangHitungPc } from "../src/data/opname.ts";
import type { BarangPalsu } from "../src/data/palsu-dasar.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, satuanDari } from "./bantu.ts";

const HPL = "HPL Putih Doff 0,8mm";
const EDGING = "Edging PVC Putih 22 mm";
const PLY = "Plywood 9 mm Meranti";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(SEKARANG);
  localStorage.clear();
  sessionStorage.clear();
  pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const EMAIL = { kasir: "kasir@contoh.test", senior: "senior@contoh.test", pemilik: "pemilik@contoh.test", konsultan: "konsultan@contoh.test" };

async function siap(email: string, jalur: string, a?: AdapterPalsu) {
  const ad = a ?? new AdapterPalsu({ sekarang: () => SEKARANG });
  if (!a) await ad.masuk(email, "sandi123");
  render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={ad} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  return ad;
}

/** The owner starts a count of these areas through the action (the owner screens are tested in opname.test.tsx). */
async function mulaiOpname(a: AdapterPalsu, area = ["Gudang", "Toko"]): Promise<string> {
  await a.masuk(EMAIL.pemilik, "sandi123");
  const j = await a.aksiSekali("mulai_opname", CV, crypto.randomUUID(), { versi: 1, jenis: "stok", lengkap: false, area, judul: "Opname uji PC", catatan: null });
  expect(j.ok).toBe(true);
  return (j.data as { stok_opname: { id: string } }).stok_opname.id;
}

/** A fake with a running count, signed in as `email`, on the count sheet. */
async function lembar(email = EMAIL.kasir, area = ["Gudang", "Toko"]) {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  const id = await mulaiOpname(a, area);
  await a.masuk(email, "sandi123");
  await siap(email, `/opname/hitung?opname=${id}`, a);
  await screen.findByRole("region", { name: "Lembar hitung" });
  return { a, id };
}

const isi = async (u: ReturnType<typeof userEvent.setup>, nama: string, q: string) => u.type(await screen.findByLabelText(`Jumlah ${nama}`), q);
const kirimArea = async (u: ReturnType<typeof userEvent.setup>) => {
  await u.click(screen.getByRole("button", { name: "Kirim hitungan area ini" }));
  const d = await screen.findByRole("dialog", { name: "Kirim hitungan area ini?" });
  await u.click(within(d).getByRole("button", { name: "Kirim" }));
};
const aksiLog = (a: AdapterPalsu) => a.log.filter((l) => l.aksi === "kirim_hitung_pc");

describe("who sees Hitung stok", () => {
  it.each([EMAIL.kasir, EMAIL.senior, EMAIL.pemilik])("%s has the menu entry and the page", async (email) => {
    await siap(email, "/kasir");
    const nav = await screen.findByRole("navigation");
    // a role with several items in the group sees it collapsed: open it first (a cashier's single item is a plain link)
    if (email !== EMAIL.kasir) await userEvent.setup().click(await within(nav).findByRole("button", { name: /BARANG & STOK/ }));
    expect(await within(nav).findByRole("link", { name: "Hitung stok" })).toBeTruthy();
    cleanup();
    await siap(email, "/opname/hitung");
    expect(await screen.findByRole("heading", { name: "Hitung stok" })).toBeTruthy();
  });

  it("a konsultan has no entry, no page, and nothing is read", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk(EMAIL.konsultan, "sandi123");
    const baca = vi.spyOn(a, "hitungPc");
    await siap(EMAIL.konsultan, "/opname/hitung", a);
    expect(await screen.findByText("Halaman hitung stok hanya untuk kasir, kasir senior dan pemilik.")).toBeTruthy();
    expect(within(screen.getByRole("navigation")).queryByRole("link", { name: "Hitung stok" })).toBeNull();
    expect(baca).not.toHaveBeenCalled();
  });

  it("the fake refuses the action for a konsultan and for a count that is not open", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const id = await mulaiOpname(a);
    const b = await satuanDari(a, CV, "HPL-0001");
    const muatan = { versi: 1, stok_opname_id: id, baris: [{ barang_id: b.barangId, qty: "1", area: "Gudang" }] };
    await a.masuk(EMAIL.konsultan, "sandi123");
    expect(await a.aksiSekali("kirim_hitung_pc", CV, crypto.randomUUID(), muatan)).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    await a.masuk(EMAIL.pemilik, "sandi123");
    await a.aksiSekali("tutup_hitung_opname", CV, crypto.randomUUID(), { versi: 1, stok_opname_id: id });
    await a.masuk(EMAIL.kasir, "sandi123");
    expect(await a.aksiSekali("kirim_hitung_pc", CV, crypto.randomUUID(), muatan)).toMatchObject({ ok: false, kode: "OPNAME_TIDAK_TERBUKA" });
  });
});

describe("the page", () => {
  it("says so when no count is running", async () => {
    await siap(EMAIL.kasir, "/opname/hitung");
    expect(await screen.findByText("Belum ada stok opname yang berjalan. Pemilik memulainya dari menu Stok opname.")).toBeTruthy();
  });

  it("a count of one area has no area picker; one of two has", async () => {
    await lembar(EMAIL.kasir, ["Toko"]);
    expect(screen.queryByRole("group", { name: "Area" })).toBeNull();
    expect(screen.getByText("Toko", { selector: "span" })).toBeTruthy();
    cleanup();
    await lembar(EMAIL.kasir, ["Gudang", "Toko"]);
    expect(within(screen.getByRole("group", { name: "Area" })).getAllByRole("button")).toHaveLength(2);
  });

  it("states that stock changes only after the owner approves, and what an empty row means", async () => {
    await lembar();
    expect(screen.getByText("Stok baru berubah setelah pemilik menyetujui hasil opname.")).toBeTruthy();
    expect(screen.getByText(/Barang yang jumlahnya dikosongkan tidak ikut dikirim/)).toBeTruthy();
  });

  it("never renders a stock or a cost value", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const id = await mulaiOpname(a);
    for (const b of (a as unknown as { barang: BarangPalsu[] }).barang) if (b.tokoId === CV) b.stokMilli = 7_771_000n;
    await a.masuk(EMAIL.pemilik, "sandi123");
    await siap(EMAIL.pemilik, `/opname/hitung?opname=${id}`, a);
    await screen.findByRole("region", { name: "Lembar hitung" });
    const u = userEvent.setup();
    await isi(u, HPL, "5");
    await kirimArea(u);
    await screen.findByText("Hitungan area Gudang terkirim (1 barang). Menunggu persetujuan pemilik.");
    const teks = document.body.textContent ?? "";
    for (const x of ["7771", "7.771", "7,771", "stok", "Stok sekarang", "140.000", "144.000", "biaya", "Biaya"]) {
      // the only "stok" words allowed are the owner-approval sentence and the menu / page names
      if (x === "stok") continue;
      expect(teks, x).not.toContain(x);
    }
    expect(teks.match(/[Ss]tok/g)?.length ?? 0).toBeGreaterThan(0);
    expect(teks).not.toMatch(/stok (sistem|sekarang|saat)/i);
  });
});

describe("the draft", () => {
  it("is restored after the page is opened again, and another user never sees it", async () => {
    const { a, id } = await lembar();
    const u = userEvent.setup();
    await isi(u, HPL, "12");
    await u.type(screen.getByLabelText(`Catatan ${HPL}`), "rak atas");
    expect(screen.getByText("Draf tersimpan di perangkat ini")).toBeTruthy();
    cleanup();
    await siap(EMAIL.kasir, `/opname/hitung?opname=${id}`, a);
    await screen.findByRole("region", { name: "Lembar hitung" });
    expect((await screen.findByLabelText(`Jumlah ${HPL}`) as HTMLInputElement).value).toBe("12");
    expect((screen.getByLabelText(`Catatan ${HPL}`) as HTMLInputElement).value).toBe("rak atas");
    cleanup();
    // another user on the same PC and browser
    await a.masuk(EMAIL.senior, "sandi123");
    await siap(EMAIL.senior, `/opname/hitung?opname=${id}`, a);
    await screen.findByRole("region", { name: "Lembar hitung" });
    expect((await screen.findByLabelText(`Jumlah ${HPL}`) as HTMLInputElement).value).toBe("");
    expect(screen.queryByText("Draf tersimpan di perangkat ini")).toBeNull();
  });

  it("is cleared after a confirmed send", async () => {
    await lembar();
    const u = userEvent.setup();
    await isi(u, HPL, "12");
    expect(Object.keys(localStorage).filter((k) => k.startsWith("pos:hitungpc:"))).toHaveLength(1);
    await kirimArea(u);
    await screen.findByText("Hitungan area Gudang terkirim (1 barang). Menunggu persetujuan pemilik.");
    expect(Object.keys(localStorage).filter((k) => k.startsWith("pos:hitungpc:"))).toHaveLength(0);
    // the sheet reopens from the send just made (nothing is stored again until something is edited)
    await waitFor(() => expect((screen.getByLabelText(`Jumlah ${HPL}`) as HTMLInputElement).value).toBe("12"));
    expect(Object.keys(localStorage).filter((k) => k.startsWith("pos:hitungpc:"))).toHaveLength(0);
  });
});

describe("quantities", () => {
  it("fractions only where the item allows them, as on the phone page", async () => {
    await lembar();
    const u = userEvent.setup();
    await isi(u, HPL, "2,5");
    expect((await screen.findAllByRole("alert")).some((e) => e.textContent === PESAN_KODE.QTY_HARUS_BULAT)).toBe(true);
    expect((screen.getByRole("button", { name: "Kirim hitungan area ini" }) as HTMLButtonElement).disabled).toBe(true);
    await isi(u, EDGING, "2,5");
    expect(screen.getByTestId("ringkas-isi").textContent).toBe("1 barang diisi");   // the edging counts, the HPL entry is not valid
    await u.clear(screen.getByLabelText(`Jumlah ${HPL}`));
    expect((screen.getByRole("button", { name: "Kirim hitungan area ini" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("more than 1,500 rows are blocked with a clear message (the row builder)", () => {
    const barang: BarangHitungPc[] = Array.from({ length: 1501 }, (_, i) => ({ id: `b${i}`, kode: `K${i}`, nama: `Barang ${i}`, kategori: null, merek: null, satuanDasar: "pcs", qtyPecahanBoleh: false, namaToqoo: [] }));
    const draf = Object.fromEntries(barang.map((b) => [b.id, { teks: "1", catatan: "" }]));
    expect(susunBarisPc(barang, draf, "Gudang").terlaluBanyak).toBe(true);
    expect(susunBarisPc(barang.slice(0, 1500), draf, "Gudang").terlaluBanyak).toBe(false);
  });
});

describe("sending", () => {
  it("sends exactly the specified payload for the hand-checked example, and leaves empty rows out", async () => {
    const { a, id } = await lembar();
    const u = userEvent.setup();
    const edg = await satuanDari(a, CV, "EDG-0022");
    const hpl = await satuanDari(a, CV, "HPL-0001");
    await isi(u, HPL, "12");
    await isi(u, EDGING, "2,5");
    await u.type(screen.getByLabelText(`Catatan ${EDGING}`), "  sisa roll  ");
    await isi(u, PLY, "7");
    await u.clear(screen.getByLabelText(`Jumlah ${PLY}`));   // typed, then emptied: not sent
    expect(screen.getByTestId("ringkas-isi").textContent).toBe("2 barang diisi");
    await u.click(screen.getByRole("button", { name: "Kirim hitungan area ini" }));
    const d = await screen.findByRole("dialog", { name: "Kirim hitungan area ini?" });
    expect(d.textContent).toContain("Kirim 2 barang untuk area Gudang? Setelah dikirim, hitungan area ini menunggu persetujuan pemilik.");
    expect(d.textContent).not.toContain("sudah dihitung oleh");
    await u.click(within(d).getByRole("button", { name: "Kirim" }));
    await screen.findByText("Hitungan area Gudang terkirim (2 barang). Menunggu persetujuan pemilik.");
    expect(aksiLog(a)).toHaveLength(1);
    // the list is in the item list's order (category, then code): Edging before HPL; qty as the database reads it (a dot); the note trimmed
    expect(aksiLog(a)[0]!.muatan).toEqual({
      versi: 1, stok_opname_id: id,
      baris: [{ barang_id: edg.barangId, qty: "2.5", area: "Gudang", catatan: "sisa roll" }, { barang_id: hpl.barangId, qty: "12", area: "Gudang" }],
    });
  });

  it("a second send of the same area warns that it replaces the count; the review keeps only the newer one", async () => {
    const { a, id } = await lembar();
    const u = userEvent.setup();
    await isi(u, HPL, "12");
    await kirimArea(u);
    await screen.findByText(/Hitungan area Gudang terkirim/);
    await waitFor(() => expect((screen.getByLabelText(`Jumlah ${HPL}`) as HTMLInputElement).value).toBe("12"));   // prefilled from the first send
    await u.clear(screen.getByLabelText(`Jumlah ${HPL}`));
    await isi(u, HPL, "5");
    await u.click(screen.getByRole("button", { name: "Kirim hitungan area ini" }));
    const d = await screen.findByRole("dialog", { name: "Kirim hitungan area ini?" });
    expect(d.textContent).toMatch(/Area ini sudah dihitung oleh Sari Kasir \(\d\d \w{3} 2026 \d\d:\d\d\)\. Kiriman baru menggantikan hitungan itu untuk area ini\./);
    await u.click(within(d).getByRole("button", { name: "Kirim" }));
    await waitFor(() => expect(aksiLog(a)).toHaveLength(2));
    await a.masuk(EMAIL.pemilik, "sandi123");
    const tinjau = await a.tinjauOpname(CV, id);
    expect(tinjau.find((r) => r.kode === "HPL-0001")!.qtyHitung).toBe("5.000");
  });

  it("rows add up across areas in the review", async () => {
    const { a, id } = await lembar();
    const u = userEvent.setup();
    await isi(u, HPL, "12");
    await kirimArea(u);
    await screen.findByText(/Hitungan area Gudang terkirim/);
    await u.click(screen.getByRole("button", { name: /^Toko/ }));
    await isi(u, HPL, "3");
    await kirimArea(u);
    await screen.findByText(/Hitungan area Toko terkirim/);
    await a.masuk(EMAIL.pemilik, "sandi123");
    expect((await a.tinjauOpname(CV, id)).find((r) => r.kode === "HPL-0001")!.qtyHitung).toBe("15.000");
  });

  it("an unknown outcome freezes the area; Kirim ulang sends the same request under the same key, once", async () => {
    const { a } = await lembar();
    const u = userEvent.setup();
    const asli = a.aksiSekali.bind(a);
    const kunci: string[] = [];
    let putus = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksi, toko, k, muatan) => {
      if (aksi !== "kirim_hitung_pc") return asli(aksi, toko, k, muatan);
      kunci.push(k);
      if (putus) throw new GalatTransport("Failed to fetch");
      return asli(aksi, toko, k, muatan);
    });
    await isi(u, HPL, "12");
    await kirimArea(u);
    await screen.findByText("Pengiriman area Gudang belum pasti");
    expect(new Set(kunci).size).toBe(1);
    expect(screen.getByLabelText(`Jumlah ${HPL}`).matches(":disabled")).toBe(true);
    putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByText("Hitungan area Gudang terkirim (1 barang). Menunggu persetujuan pemilik.");
    expect(new Set(kunci).size).toBe(1);
    expect(aksiLog(a)).toHaveLength(1);
    const kiriman = screen.getByRole("region", { name: "Kiriman hitungan" });
    expect(kiriman.querySelectorAll("details")).toHaveLength(1);
  });

  it("shows a refusal as the database words it (the count was closed meanwhile)", async () => {
    const { a, id } = await lembar();
    const u = userEvent.setup();
    await isi(u, HPL, "12");
    await a.masuk(EMAIL.pemilik, "sandi123");
    await a.aksiSekali("tutup_hitung_opname", CV, crypto.randomUUID(), { versi: 1, stok_opname_id: id });
    await a.masuk(EMAIL.kasir, "sandi123");
    await kirimArea(u);
    expect(await screen.findByText(PESAN_KODE.OPNAME_TIDAK_TERBUKA!)).toBeTruthy();
    expect(screen.getByText("OPNAME_TIDAK_TERBUKA")).toBeTruthy();
    // the typed list is kept
    expect(Object.keys(localStorage).filter((k) => k.startsWith("pos:hitungpc:"))).toHaveLength(1);
  });
});

describe("Kiriman hitungan and the owner's view", () => {
  it("lists the sends with name, area, time, rows and where typed; opens read-only; another counter sees them too", async () => {
    const { a } = await lembar();
    const u = userEvent.setup();
    await isi(u, HPL, "12");
    await isi(u, EDGING, "2,5");
    await kirimArea(u);
    await screen.findByText(/Hitungan area Gudang terkirim/);
    const r = await screen.findByRole("region", { name: "Kiriman hitungan" });
    await waitFor(() => expect(r.querySelectorAll("details")).toHaveLength(1));
    const d = r.querySelector("details")!;
    expect(d.textContent).toContain("Sari Kasir");
    expect(d.textContent).toContain("Gudang");
    expect(d.textContent).toContain("2 barang");
    expect(d.textContent).toContain("Diketik di PC");
    expect(d.textContent).toContain("Dipakai");
    expect(d.textContent).not.toContain("Dari ponsel");
    const tabel = within(r).getByRole("table", { hidden: true });
    expect(tabel.textContent).toContain(HPL);
    expect(tabel.textContent).toContain("2,5 meter");
    expect(within(r).queryAllByRole("textbox")).toHaveLength(0);
    // another counter sees it as well (decision 292)
    cleanup();
    await a.masuk(EMAIL.senior, "sandi123");
    await siap(EMAIL.senior, "/opname/hitung", a);
    const r2 = await screen.findByRole("region", { name: "Kiriman hitungan" });
    await waitFor(() => expect(r2.querySelectorAll("details")).toHaveLength(1));
    expect(r2.textContent).toContain("Sari Kasir");
  });

  it("the owner's detail marks a PC send 'Diketik di PC' with who and when, with no link code and a withdraw control", async () => {
    const { a, id } = await lembar();
    const u = userEvent.setup();
    await isi(u, HPL, "12");
    await kirimArea(u);
    await screen.findByText(/Hitungan area Gudang terkirim/);
    cleanup();
    await a.masuk(EMAIL.pemilik, "sandi123");
    await siap(EMAIL.pemilik, `/opname/${id}`, a);
    const tabel = await screen.findByRole("table", { name: "Daftar tautan hitung" });
    expect(within(tabel).getByText("Diketik di PC")).toBeTruthy();
    expect(tabel.textContent).toContain("Kasir");   // the user's name (the fake's cashier)
    expect(screen.queryByRole("region", { name: "Tautan siap kirim" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: /^Tautan / })).toBeNull();
    expect(within(tabel).getByRole("button", { name: /^Tarik tautan/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Hitung di PC ini" }).getAttribute("href")).toBe(`/opname/hitung?opname=${id}`);
  });
});

describe("the review rules of 10 Dec (100 sends, 80-character note, order of the checks)", () => {
  it("a cashier may replace the count of an area another user sent: the database no longer answers TAUTAN_AREA_BENTROK", async () => {
    const { a, id } = await lembar(EMAIL.senior);
    const hpl = await satuanDari(a, CV, "HPL-0001");
    const muatan = { versi: 1, stok_opname_id: id, baris: [{ barang_id: hpl.barangId, qty: "12", area: "Gudang" }] };
    expect((await a.aksiSekali("kirim_hitung_pc", CV, crypto.randomUUID(), muatan)).ok).toBe(true);
    await a.masuk(EMAIL.kasir, "sandi123");
    expect(await a.aksiSekali("kirim_hitung_pc", CV, crypto.randomUUID(), { ...muatan, baris: [{ ...muatan.baris[0]!, qty: "5" }] })).toMatchObject({ ok: true });
    await a.masuk(EMAIL.pemilik, "sandi123");
    expect((await a.tinjauOpname(CV, id)).find((r) => r.kode === "HPL-0001")!.qtyHitung).toBe("5.000");
  });

  it("the 101st PC send of a count is refused with the link-cap code", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const id = await mulaiOpname(a);
    const hpl = await satuanDari(a, CV, "HPL-0001");
    const muatan = { versi: 1, stok_opname_id: id, baris: [{ barang_id: hpl.barangId, qty: "1", area: "Gudang" }] };
    for (let i = 0; i < 100; i++) expect((await a.aksiSekali("kirim_hitung_pc", CV, crypto.randomUUID(), muatan)).ok).toBe(true);
    expect(await a.aksiSekali("kirim_hitung_pc", CV, crypto.randomUUID(), muatan)).toMatchObject({ ok: false, kode: "TAUTAN_TERLALU_BANYAK" });
  });

  it("the cap of 100 sends is checked before the rows, with its detail; a note over 80 characters is MUATAN_TIDAK_VALID", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const id = await mulaiOpname(a);
    const hpl = await satuanDari(a, CV, "HPL-0001");
    const muatan = { versi: 1, stok_opname_id: id, baris: [{ barang_id: hpl.barangId, qty: "1", area: "Gudang" }] };
    const panjang = { ...muatan, baris: [{ ...muatan.baris[0]!, catatan: "x".repeat(81) }] };
    expect(await a.aksiSekali("kirim_hitung_pc", CV, crypto.randomUUID(), panjang)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "baris[1].catatan" } });
    expect((await a.aksiSekali("kirim_hitung_pc", CV, crypto.randomUUID(), { ...muatan, baris: [{ ...muatan.baris[0]!, catatan: "x".repeat(80) }] })).ok).toBe(true);
    for (let i = 0; i < 99; i++) expect((await a.aksiSekali("kirim_hitung_pc", CV, crypto.randomUUID(), muatan)).ok).toBe(true);
    // a wrong row (another area) and the cap together: the cap answers first
    const salah = { ...muatan, baris: [{ ...muatan.baris[0]!, area: "Tidak ada" }] };
    expect(await a.aksiSekali("kirim_hitung_pc", CV, crypto.randomUUID(), salah)).toMatchObject({ ok: false, kode: "TAUTAN_TERLALU_BANYAK", rincian: { stok_opname_id: id, batas: 100 } });
  });

  it("the note box takes at most 80 characters", async () => {
    await lembar();
    expect((await screen.findByLabelText(`Catatan ${HPL}`) as HTMLInputElement).maxLength).toBe(80);
  });
});

describe("the sheet starts from the area's current count, whoever typed it", () => {
  const NOTA = /^Isian diambil dari hitungan terakhir area ini \(oleh Sari Kasir, \d\d \w{3} 2026 \d\d:\d\d\)\. Ubah yang perlu, lalu kirim lagi\.$/;
  const nilai = (nama: string) => (screen.getByLabelText(`Jumlah ${nama}`) as HTMLInputElement).value;
  const catatan = (nama: string) => (screen.getByLabelText(`Catatan ${nama}`) as HTMLInputElement).value;
  const kirimTiga = async (u: ReturnType<typeof userEvent.setup>) => {
    await isi(u, HPL, "12");
    await u.type(screen.getByLabelText(`Catatan ${HPL}`), "rak atas");
    await isi(u, EDGING, "2,5");
    await isi(u, PLY, "0");
    await kirimArea(u);
    await screen.findByText("Hitungan area Gudang terkirim (3 barang). Menunggu persetujuan pemilik.");
  };

  it("after a send of 3 items the sheet shows them again, with the notes, and says where they come from", async () => {
    await lembar();
    const u = userEvent.setup();
    await kirimTiga(u);
    await waitFor(() => expect(nilai(HPL)).toBe("12"));   // after the reload of the sends: the sheet is remounted with the new send
    expect(nilai(EDGING)).toBe("2,5");
    expect(nilai(PLY)).toBe("0");
    expect(catatan(HPL)).toBe("rak atas");
    expect(screen.getByTestId("ringkas-isi").textContent).toBe("3 barang diisi");
    expect(screen.getByText(NOTA)).toBeTruthy();
    expect(Object.keys(localStorage).filter((k) => k.startsWith("pos:hitungpc:"))).toHaveLength(0);
  });

  it("changing one item and sending again sends all 3 items", async () => {
    const { a } = await lembar();
    const u = userEvent.setup();
    await kirimTiga(u);
    await waitFor(() => expect(nilai(HPL)).toBe("12"));
    await u.clear(screen.getByLabelText(`Jumlah ${PLY}`));
    await isi(u, PLY, "8");
    expect(screen.getByTestId("ringkas-isi").textContent).toBe("3 barang diisi");
    await kirimArea(u);
    await waitFor(() => expect(aksiLog(a)).toHaveLength(2));
    expect((aksiLog(a)[1]!.muatan as { baris: unknown[] }).baris).toHaveLength(3);
    const r = await screen.findByRole("region", { name: "Kiriman hitungan" });
    await waitFor(() => expect(within(r).getAllByRole("table", { hidden: true })[0]!.querySelectorAll("tbody tr")).toHaveLength(3));
    const tabel = within(r).getAllByRole("table", { hidden: true })[0]!;
    expect(within(r).getByText("Diganti hitungan lain")).toBeTruthy();   // the first send of the same cashier is replaced by the second
    expect(tabel.textContent).toContain("12");
    expect(tabel.textContent).toContain("8 ");
    expect(tabel.textContent).toContain(HPL);
    expect(tabel.textContent).toContain(EDGING);
    expect(tabel.textContent).toContain(PLY);
  });

  it("a draft already stored for the area is shown instead of the earlier send", async () => {
    const { a, id } = await lembar();
    const u = userEvent.setup();
    await kirimTiga(u);
    await waitFor(() => expect(nilai(HPL)).toBe("12"));
    await u.clear(screen.getByLabelText(`Jumlah ${HPL}`));
    await isi(u, HPL, "9");
    const kunci = Object.keys(localStorage).filter((k) => k.startsWith("pos:hitungpc:"));
    expect(kunci).toHaveLength(1);
    localStorage.setItem(kunci[0]!, JSON.stringify({ versi: 1, isian: { [(await satuanDari(a, CV, "HPL-0001")).barangId]: { teks: "9", catatan: "" } } }));
    cleanup();
    await siap(EMAIL.kasir, `/opname/hitung?opname=${id}`, a);
    await screen.findByRole("region", { name: "Lembar hitung" });
    await waitFor(() => expect(nilai(HPL)).toBe("9"));
    expect(nilai(EDGING)).toBe("");
    expect(screen.getByTestId("ringkas-isi").textContent).toBe("1 barang diisi");
    expect(screen.queryByText(NOTA)).toBeNull();
  });

  it("a send the owner withdrew is not used", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const id = await mulaiOpname(a);
    await a.masuk(EMAIL.kasir, "sandi123");
    const hpl = await satuanDari(a, CV, "HPL-0001");
    const j = await a.aksiSekali("kirim_hitung_pc", CV, crypto.randomUUID(), { versi: 1, stok_opname_id: id, baris: [{ barang_id: hpl.barangId, qty: "4", area: "Gudang" }] });
    expect(j.ok).toBe(true);
    await a.masuk(EMAIL.pemilik, "sandi123");
    expect((await a.aksiSekali("tarik_tautan_hitung", CV, crypto.randomUUID(), { versi: 1, tautan_hitung_id: (j.data as { tautan_hitung_id: string }).tautan_hitung_id })).ok).toBe(true);
    await a.masuk(EMAIL.kasir, "sandi123");
    await siap(EMAIL.kasir, `/opname/hitung?opname=${id}`, a);
    await screen.findByRole("region", { name: "Lembar hitung" });
    await screen.findByText("Ditarik pemilik, tidak dihitung");
    expect(nilai(HPL)).toBe("");
    expect(screen.queryByText(NOTA)).toBeNull();
  });
});

describe("the quantity text of an earlier send", () => {
  it("drops the trailing zero decimals and uses the decimal comma", () => {
    expect(qtyDasarKeTeks("12.000")).toBe("12");
    expect(qtyDasarKeTeks("2.500")).toBe("2,5");
    expect(qtyDasarKeTeks("0.000")).toBe("0");
    expect(qtyDasarKeTeks("0.005")).toBe("0,005");
    expect(qtyDasarKeTeks("7")).toBe("7");
    expect(qtyDasarKeTeks("abc")).toBeNull();
  });

  it("adds the rows of one item exactly, keeps the first non-empty note and only takes the area's rows", () => {
    const r = (noBaris: number, barangId: string, area: string, qtyDasar: string, catatan: string | null) => ({ noBaris, barangId, area, qtyDasar, catatan });
    const d = drafDariKiriman([r(1, "a", "Gudang", "1.500", null), r(2, "a", "Gudang", "2.250", "dua"), r(3, "a", "Gudang", "0.100", "tiga"), r(4, "b", "Toko", "5.000", null), r(5, "c", "Gudang", "0.000", null)], "Gudang");
    expect(d).toEqual({ a: { teks: "3,85", catatan: "dua" }, c: { teks: "0", catatan: "" } });
    expect(drafDariKiriman([r(1, "a", "Gudang", "1.500", null), r(2, "a", "Gudang", "2.250", null)], "Gudang").a!.teks).toBe("3,75");
  });
});

/** A fake whose clock the test moves: sends of one count at different minutes. */
async function duniaTik(area = ["Gudang", "Toko"]) {
  let waktu = SEKARANG.getTime();
  const a = new AdapterPalsu({ sekarang: () => new Date(waktu) });
  const id = await mulaiOpname(a, area);
  const tik = (menit = 1) => { waktu += menit * 60_000; };
  return { a, id, tik };
}

/** The owner makes a phone link for one area (unused until `kirimPonsel`). */
async function buatPonsel(a: AdapterPalsu, id: string, nama: string, area: string, hitungUlang = false): Promise<string> {
  await a.masuk(EMAIL.pemilik, "sandi123");
  const t = await a.buatTautanHitung({ toko: CV, kunci: crypto.randomUUID(), stok_opname_id: id, nama_penghitung: nama, area: [area], hitung_ulang: hitungUlang, ikat_ponsel: false, berlaku_sampai: null });
  expect(t.jawaban.ok).toBe(true);
  return t.tautan!;
}

/** The counter's phone sends rows through the link (quantities in the unit given; the database turns them into base units). */
async function kirimPonsel(a: AdapterPalsu, url: string, area: string, isi: { kode: string; qty: string; satuan?: string }[]): Promise<void> {
  const baris = [];
  for (const x of isi) {
    const s = await satuanDari(a, CV, x.kode, x.satuan);
    baris.push({ barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty: x.qty, area, diketik_pada: SEKARANG.toISOString() });
  }
  const h = await a.kirimTautanHitung({ kode: new URL(url).hash.slice(3), perangkat: rahasiaBaru(), kunci: crypto.randomUUID(), waktu_kirim_ponsel: SEKARANG.toISOString(), baris });
  expect(h.jawaban.ok).toBe(true);
}

/** One PC call of `email` through the action. */
async function kirimPc(a: AdapterPalsu, email: string, id: string, area: string, isi: [string, string][]): Promise<string> {
  await a.masuk(email, "sandi123");
  const baris = [];
  for (const [kode, qty] of isi) baris.push({ barang_id: (await satuanDari(a, CV, kode)).barangId, qty, area });
  const j = await a.aksiSekali("kirim_hitung_pc", CV, crypto.randomUUID(), { versi: 1, stok_opname_id: id, baris });
  expect(j.ok).toBe(true);
  return (j.data as { tautan_hitung_id: string }).tautan_hitung_id;
}

describe("any counter revises any area (decision 292)", () => {
  const nilai = (nama: string) => (screen.getByLabelText(`Jumlah ${nama}`) as HTMLInputElement).value;
  const bukaSebagai = async (a: AdapterPalsu, email: string, id: string) => {
    await a.masuk(email, "sandi123");
    await siap(email, `/opname/hitung?opname=${id}`, a);
    await screen.findByRole("region", { name: "Lembar hitung" });
  };

  it("a cashier opens an area another user counted: the sheet holds that count and the hint names them; one change, sent, keeps every item", async () => {
    const { a, id, tik } = await duniaTik();
    await kirimPc(a, EMAIL.senior, id, "Gudang", [["HPL-0001", "12"], ["EDG-0022", "2.5"], ["PLY-0009", "0"]]);
    tik();
    await bukaSebagai(a, EMAIL.kasir, id);
    await waitFor(() => expect(nilai(HPL)).toBe("12"));
    expect(nilai(EDGING)).toBe("2,5");
    expect(nilai(PLY)).toBe("0");
    expect(screen.getByText(/^Isian diambil dari hitungan terakhir area ini \(oleh Budi Senior, \d\d \w{3} 2026 \d\d:\d\d\)\. Ubah yang perlu, lalu kirim lagi\.$/)).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Area" })).getByRole("button", { name: "Gudang (sudah dihitung)" })).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Area" })).getByRole("button", { name: "Toko" })).toBeTruthy();
    const u = userEvent.setup();
    await u.clear(screen.getByLabelText(`Jumlah ${PLY}`));
    await isi(u, PLY, "8");
    await u.click(screen.getByRole("button", { name: "Kirim hitungan area ini" }));
    const d = await screen.findByRole("dialog", { name: "Kirim hitungan area ini?" });
    expect(d.textContent).toMatch(/Area ini sudah dihitung oleh Budi Senior \(\d\d \w{3} 2026 \d\d:\d\d\)\. Kiriman baru menggantikan hitungan itu untuk area ini\./);
    await u.click(within(d).getByRole("button", { name: "Kirim" }));
    await screen.findByText("Hitungan area Gudang terkirim (3 barang). Menunggu persetujuan pemilik.");
    expect(aksiLog(a)).toHaveLength(2);   // the senior's call and the cashier's, which was not refused
    expect((aksiLog(a)[1]!.muatan as { baris: unknown[] }).baris).toHaveLength(3);
    await a.masuk(EMAIL.pemilik, "sandi123");
    const tinjau = await a.tinjauOpname(CV, id);
    expect(tinjau.find((r) => r.kode === "HPL-0001")!.qtyHitung).toBe("12.000");
    expect(tinjau.find((r) => r.kode === "EDG-0022")!.qtyHitung).toBe("2.500");
    expect(tinjau.find((r) => r.kode === "PLY-0009")!.qtyHitung).toBe("8.000");
    // the list: both sends, newest first; the earlier one is replaced, the new one is used
    const r = await screen.findByRole("region", { name: "Kiriman hitungan" });
    await waitFor(() => expect(r.querySelectorAll("details")).toHaveLength(2));
    const [baru, lama] = [...r.querySelectorAll("details")];
    expect(baru!.textContent).toContain("Sari Kasir");
    expect(baru!.textContent).toContain("Dipakai");
    expect(lama!.textContent).toContain("Budi Senior");
    expect(lama!.textContent).toContain("Diganti hitungan lain");
    expect(lama!.textContent).not.toContain("Dipakai");
  });

  it("an area counted through a used phone link is prefilled from it, in base units, with a repeated item added", async () => {
    const { a, id, tik } = await duniaTik();
    const url = await buatPonsel(a, id, "Pak Contoh", "Gudang");
    tik();
    await kirimPonsel(a, url, "Gudang", [{ kode: "EDG-0022", qty: "2", satuan: "roll" }, { kode: "HPL-0001", qty: "3" }, { kode: "HPL-0001", qty: "2" }]);
    tik();
    await bukaSebagai(a, EMAIL.kasir, id);
    await waitFor(() => expect(nilai(HPL)).toBe("5"));
    expect(nilai(EDGING)).toBe("200");   // 2 roll of 100 metres
    expect(screen.getByText(/^Isian diambil dari hitungan terakhir area ini \(oleh Pak Contoh, /)).toBeTruthy();
    const r = screen.getByRole("region", { name: "Kiriman hitungan" });
    expect(r.textContent).toContain("Dari ponsel");
    expect(r.textContent).toContain("Dipakai");
  });

  it("a regular phone link that sends after a PC call does not take over: the sheet still holds the PC call", async () => {
    const { a, id, tik } = await duniaTik();
    const url = await buatPonsel(a, id, "Pak Contoh", "Gudang");   // made before the PC call; a link cannot be made for an area already counted
    tik();
    await kirimPc(a, EMAIL.senior, id, "Gudang", [["HPL-0001", "4"]]);
    tik();
    await kirimPonsel(a, url, "Gudang", [{ kode: "HPL-0001", qty: "9" }, { kode: "PLY-0009", qty: "1" }]);
    tik();
    await bukaSebagai(a, EMAIL.kasir, id);
    await waitFor(() => expect(nilai(HPL)).toBe("4"));
    expect(nilai(PLY)).toBe("");
    expect(screen.getByText(/^Isian diambil dari hitungan terakhir area ini \(oleh Budi Senior, /)).toBeTruthy();
    const r = screen.getByRole("region", { name: "Kiriman hitungan" });
    const [pertama, kedua] = [...r.querySelectorAll("details")];   // newest first: the phone link, then the PC call
    expect(pertama!.textContent).toContain("Pak Contoh");
    expect(pertama!.textContent).toContain("Diganti hitungan lain");
    expect(kedua!.textContent).toContain("Dipakai");
    // the review agrees
    await a.masuk(EMAIL.pemilik, "sandi123");
    expect((await a.tinjauOpname(CV, id)).find((x) => x.kode === "HPL-0001")!.qtyHitung).toBe("4.000");
  });

  it("a recount link beats an older PC call, and a PC call after it beats the recount link", async () => {
    const { a, id, tik } = await duniaTik();
    await kirimPc(a, EMAIL.kasir, id, "Gudang", [["HPL-0001", "4"]]);
    tik();
    const ulang = await buatPonsel(a, id, "Pak Ulang", "Gudang", true);
    await kirimPonsel(a, ulang, "Gudang", [{ kode: "HPL-0001", qty: "6" }]);
    tik();
    await bukaSebagai(a, EMAIL.senior, id);
    await waitFor(() => expect(nilai(HPL)).toBe("6"));
    expect(screen.getByText(/oleh Pak Ulang, /)).toBeTruthy();
    expect(screen.getByRole("region", { name: "Kiriman hitungan" }).textContent).toContain("Hitung ulang");
    cleanup();
    tik();
    await kirimPc(a, EMAIL.kasir, id, "Gudang", [["HPL-0001", "7"]]);
    await bukaSebagai(a, EMAIL.senior, id);
    await waitFor(() => expect(nilai(HPL)).toBe("7"));
    expect(screen.getByText(/oleh Sari Kasir, /)).toBeTruthy();
  });

  it("a send of two areas is told per area: used for one, replaced for the other", async () => {
    const { a, id, tik } = await duniaTik();
    await kirimPc(a, EMAIL.kasir, id, "Gudang", [["HPL-0001", "4"]]);
    await a.masuk(EMAIL.kasir, "sandi123");
    const hpl = (await satuanDari(a, CV, "HPL-0001")).barangId;
    await a.aksiSekali("kirim_hitung_pc", CV, crypto.randomUUID(), { versi: 1, stok_opname_id: id, baris: [{ barang_id: hpl, qty: "1", area: "Gudang" }, { barang_id: hpl, qty: "2", area: "Toko" }] });
    tik();
    await kirimPc(a, EMAIL.senior, id, "Gudang", [["HPL-0001", "9"]]);
    tik();
    await bukaSebagai(a, EMAIL.kasir, id);
    const r = screen.getByRole("region", { name: "Kiriman hitungan" });
    await waitFor(() => expect(r.querySelectorAll("details")).toHaveLength(3));
    const tengah = r.querySelectorAll("details")[1]!;   // Sari Kasir's two-area send
    expect(tengah.textContent).toContain("Dipakai: Toko");
    expect(tengah.textContent).toContain("Diganti hitungan lain: Gudang");
    expect(r.querySelectorAll("details")[0]!.textContent).toMatch(/Dipakai(?!:)/);
    expect(r.querySelectorAll("details")[2]!.textContent).toContain("Diganti hitungan lain");
  });
});

describe("a count that changed while the sheet was open (reload before the send)", () => {
  const nilai = (nama: string) => (screen.getByLabelText(`Jumlah ${nama}`) as HTMLInputElement).value;
  const bukaSebagai = async (a: AdapterPalsu, email: string, id: string) => {
    await a.masuk(email, "sandi123");
    await siap(email, `/opname/hitung?opname=${id}`, a);
    await screen.findByRole("region", { name: "Lembar hitung" });
  };
  const klikKirim = (u: ReturnType<typeof userEvent.setup>) => u.click(screen.getByRole("button", { name: "Kirim hitungan area ini" }));
  const BENTROK = "Area ini sudah dihitung orang lain";
  const TEKS = /Area Gudang sudah dihitung oleh Budi Senior \(\d\d \w{3} 2026 \d\d:\d\d\) sejak lembar ini dibuka\. Kalau Anda mengirim isian ini, hitungan itu diganti seluruhnya\./;
  const draf = () => Object.keys(localStorage).filter((k) => k.startsWith("pos:hitungpc:"));
  /** the cashier opens an empty Gudang and types HPL 3; then the senior sends three items for Gudang */
  const kasirKalah = async () => {
    const d = await duniaTik();
    await bukaSebagai(d.a, EMAIL.kasir, d.id);
    const u = userEvent.setup();
    await isi(u, HPL, "3");
    d.tik();
    const idSenior = await kirimPc(d.a, EMAIL.senior, d.id, "Gudang", [["HPL-0001", "12"], ["EDG-0022", "2.5"], ["PLY-0009", "4"]]);
    await d.a.masuk(EMAIL.kasir, "sandi123");
    d.tik();
    return { ...d, u, idSenior };
  };

  it("a stale sheet is not sent: the dialog names who counted; Muat hitungan terbaru refills the sheet with their 3 items", async () => {
    const { a, u } = await kasirKalah();
    await klikKirim(u);
    const d = await screen.findByRole("dialog", { name: BENTROK });
    expect(d.textContent).toMatch(TEKS);
    expect(screen.queryByRole("dialog", { name: "Kirim hitungan area ini?" })).toBeNull();
    expect(aksiLog(a)).toHaveLength(1);   // only the senior's call: nothing of the cashier was sent
    await u.click(within(d).getByRole("button", { name: "Muat hitungan terbaru" }));
    await waitFor(() => expect(nilai(HPL)).toBe("12"));
    expect(nilai(EDGING)).toBe("2,5");
    expect(nilai(PLY)).toBe("4");
    expect(screen.getByText(/^Isian diambil dari hitungan terakhir area ini \(oleh Budi Senior, /)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(draf()).toHaveLength(0);   // the typing for this area was discarded
    expect(aksiLog(a)).toHaveLength(1);
  });

  it("Tetap kirim isian saya leads to the normal confirmation that names the count, and then sends", async () => {
    const { a, id, u } = await kasirKalah();
    await klikKirim(u);
    const d = await screen.findByRole("dialog", { name: BENTROK });
    await u.click(within(d).getByRole("button", { name: "Tetap kirim isian saya" }));
    const k = await screen.findByRole("dialog", { name: "Kirim hitungan area ini?" });
    expect(k.textContent).toMatch(/Area ini sudah dihitung oleh Budi Senior \(\d\d \w{3} 2026 \d\d:\d\d\)\. Kiriman baru menggantikan hitungan itu untuk area ini\./);
    expect(screen.queryByRole("dialog", { name: BENTROK })).toBeNull();
    await u.click(within(k).getByRole("button", { name: "Kirim" }));
    await screen.findByText("Hitungan area Gudang terkirim (1 barang). Menunggu persetujuan pemilik.");
    expect(aksiLog(a)).toHaveLength(2);
    await a.masuk(EMAIL.pemilik, "sandi123");
    expect((await a.tinjauOpname(CV, id)).find((r) => r.kode === "HPL-0001")!.qtyHitung).toBe("3.000");
  });

  it("Kembali closes the dialog and sends nothing; the typing stays", async () => {
    const { a, u } = await kasirKalah();
    await klikKirim(u);
    const d = await screen.findByRole("dialog", { name: BENTROK });
    await u.click(within(d).getByRole("button", { name: "Kembali" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(nilai(HPL)).toBe("3");
    expect(aksiLog(a)).toHaveLength(1);
  });

  it("Tetap kirim then Kembali on the confirmation does not ask again, and the typing is kept", async () => {
    const { u } = await kasirKalah();
    await klikKirim(u);
    await u.click(within(await screen.findByRole("dialog", { name: BENTROK })).getByRole("button", { name: "Tetap kirim isian saya" }));
    await u.click(within(await screen.findByRole("dialog", { name: "Kirim hitungan area ini?" })).getByRole("button", { name: "Kembali" }));
    await waitFor(() => expect(nilai(HPL)).toBe("3"));
    await klikKirim(u);
    expect(await screen.findByRole("dialog", { name: "Kirim hitungan area ini?" })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: BENTROK })).toBeNull();
  });

  it("a draft stored against an older count does not win silently: the dialog appears at the send", async () => {
    const { a, id, tik } = await duniaTik();
    const x = await kirimPc(a, EMAIL.senior, id, "Gudang", [["HPL-0001", "12"]]);
    tik();
    await bukaSebagai(a, EMAIL.kasir, id);
    await waitFor(() => expect(nilai(HPL)).toBe("12"));
    const u = userEvent.setup();
    await u.clear(screen.getByLabelText(`Jumlah ${HPL}`));
    await isi(u, HPL, "3");
    const kunci = draf();
    expect(kunci).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(kunci[0]!)!).awal).toBe(x);   // the draft remembers the count it started from
    cleanup();
    tik();
    await kirimPc(a, EMAIL.pemilik, id, "Gudang", [["HPL-0001", "20"]]);   // another count meanwhile
    await bukaSebagai(a, EMAIL.kasir, id);
    await waitFor(() => expect(nilai(HPL)).toBe("3"));   // the stored draft is shown
    await klikKirim(u);
    const d = await screen.findByRole("dialog", { name: BENTROK });
    expect(d.textContent).toContain("sudah dihitung oleh Pemilik Contoh");
    expect(aksiLog(a)).toHaveLength(2);
  });

  it("an old draft without the remembered count counts as started empty: a count that exists asks at the send", async () => {
    const { a, id, tik } = await duniaTik();
    await kirimPc(a, EMAIL.senior, id, "Gudang", [["HPL-0001", "12"]]);
    tik();
    await a.masuk(EMAIL.kasir, "sandi123");
    const hpl = (await satuanDari(a, CV, "HPL-0001")).barangId;
    localStorage.setItem(`pos:hitungpc:uid-kasir-1:${CV}:${id}:Gudang`, JSON.stringify({ versi: 1, isian: { [hpl]: { teks: "3", catatan: "" } } }));
    await bukaSebagai(a, EMAIL.kasir, id);
    await waitFor(() => expect(nilai(HPL)).toBe("3"));
    const u = userEvent.setup();
    await klikKirim(u);
    expect(await screen.findByRole("dialog", { name: BENTROK })).toBeTruthy();
  });

  it("a failed reload blocks the send: the read error shows, no confirmation, nothing sent", async () => {
    const { a, id } = await duniaTik();
    await bukaSebagai(a, EMAIL.kasir, id);
    const u = userEvent.setup();
    await isi(u, HPL, "3");
    vi.spyOn(a, "hitungPc").mockRejectedValue(new GalatTransport("Failed to fetch"));
    await klikKirim(u);
    expect((await screen.findAllByText("Tidak ada koneksi")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(aksiLog(a)).toHaveLength(0);
    expect(nilai(HPL)).toBe("3");
    expect((screen.getByRole("button", { name: "Kirim hitungan area ini" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("nothing changed: the normal confirmation at once, no conflict dialog, and the typing survives the reload", async () => {
    const { a, id, tik } = await duniaTik();
    await kirimPc(a, EMAIL.senior, id, "Gudang", [["HPL-0001", "12"], ["PLY-0009", "4"]]);
    tik();
    await a.masuk(EMAIL.kasir, "sandi123");
    const baca = vi.spyOn(a, "hitungPc");
    await bukaSebagai(a, EMAIL.kasir, id);
    await waitFor(() => expect(nilai(HPL)).toBe("12"));
    const u = userEvent.setup();
    await u.clear(screen.getByLabelText(`Jumlah ${PLY}`));
    await isi(u, PLY, "8");
    await u.type(screen.getByLabelText(`Catatan ${PLY}`), "rak bawah");
    const sebelum = baca.mock.calls.length;
    await klikKirim(u);
    const k = await screen.findByRole("dialog", { name: "Kirim hitungan area ini?" });
    expect(baca.mock.calls.length).toBe(sebelum + 1);   // the counts were read again
    expect(screen.queryByRole("dialog", { name: BENTROK })).toBeNull();
    await u.click(within(k).getByRole("button", { name: "Kembali" }));
    expect(nilai(HPL)).toBe("12");   // the sheet was not rebuilt
    expect(nilai(PLY)).toBe("8");
    expect((screen.getByLabelText(`Catatan ${PLY}`) as HTMLInputElement).value).toBe("rak bawah");
    // a count of the other area meanwhile does not matter for this one
    await kirimPc(a, EMAIL.senior, id, "Toko", [["HPL-0001", "1"]]);
    await a.masuk(EMAIL.kasir, "sandi123");
    await klikKirim(u);
    await u.click(within(await screen.findByRole("dialog", { name: "Kirim hitungan area ini?" })).getByRole("button", { name: "Kirim" }));
    await screen.findByText("Hitungan area Gudang terkirim (2 barang). Menunggu persetujuan pemilik.");
  });
});

describe("a prefilled item that is not in the item list", () => {
  it("is named above the send button, and the send waits for the tick; the rows sent leave it out", async () => {
    const { a, id, tik } = await duniaTik();
    await kirimPc(a, EMAIL.senior, id, "Gudang", [["HPL-0001", "12"], ["PLY-0009", "4"]]);
    tik();
    const ply = (a as unknown as { barang: BarangPalsu[] }).barang.find((b) => b.tokoId === CV && b.kode === "PLY-0009")!;
    ply.aktif = false;   // switched off during the count
    await a.masuk(EMAIL.kasir, "sandi123");
    await siap(EMAIL.kasir, `/opname/hitung?opname=${id}`, a);
    await screen.findByRole("region", { name: "Lembar hitung" });
    await waitFor(() => expect((screen.getByLabelText(`Jumlah ${HPL}`) as HTMLInputElement).value).toBe("12"));
    expect(screen.getByText(`1 barang dari hitungan sebelumnya tidak ada di daftar barang aktif dan tidak ikut dikirim: ${ply.id.slice(0, 8)}.`)).toBeTruthy();
    const kirim = screen.getByRole("button", { name: "Kirim hitungan area ini" }) as HTMLButtonElement;
    expect(kirim.disabled).toBe(true);
    const u = userEvent.setup();
    await u.click(screen.getByRole("checkbox", { name: "Saya mengerti, kirim tanpa barang itu" }));
    expect(kirim.disabled).toBe(false);
    await kirimArea(u);
    await screen.findByText("Hitungan area Gudang terkirim (1 barang). Menunggu persetujuan pemilik.");
    expect((aksiLog(a)[1]!.muatan as { baris: unknown[] }).baris).toHaveLength(1);
  });

  it("names at most 5, then 'dan lainnya'; a draft item with no count is not counted as lost", () => {
    const barang: BarangHitungPc[] = [{ id: "b1", kode: "K1", nama: "Barang 1", kategori: null, merek: null, satuanDasar: "pcs", qtyPecahanBoleh: false, namaToqoo: [] }];
    const draf = Object.fromEntries([["b1", { teks: "1", catatan: "" }], ...Array.from({ length: 6 }, (_, i) => [`x${i}`, { teks: "2", catatan: "" }]), ["y", { teks: "", catatan: "catatan saja" }]]);
    const h = susunBarisPc(barang, draf, "Gudang");
    expect(h.baris).toHaveLength(1);
    expect(h.hilang).toEqual(["x0", "x1", "x2", "x3", "x4", "x5"]);
  });
});

describe("kirimanBerlaku: which send counts for an area (the twin of _baris_hitung_berlaku)", () => {
  type K = KirimanUrut & { nama: string };
  let n = 0;
  const k = (nama: string, o: { menit: number; pc?: boolean; ulang?: boolean; ditarik?: boolean; area?: string; tanpaBaris?: boolean; dipakai?: boolean }): K => ({
    id: `id-${String(++n).padStart(4, "0")}`, nama, hitungUlang: o.ulang ?? false, diketikDiPc: o.pc ?? false,
    dipakaiPada: o.dipakai === false ? null : new Date(SEKARANG.getTime() + o.menit * 60_000).toISOString(),
    ditarikPada: o.ditarik ? SEKARANG.toISOString() : null,
    baris: o.tanpaBaris ? [] : [{ area: o.area ?? "Gudang" }],
  });
  const siapa = (daftar: K[], area = "Gudang") => kirimanBerlaku(daftar, area)?.nama ?? null;

  it("is null with no send, and with only sends that do not count", () => {
    expect(siapa([])).toBeNull();
    expect(siapa([k("tarik", { menit: 1, pc: true, ditarik: true }), k("lain area", { menit: 2, area: "Toko" }), k("kosong", { menit: 3, tanpaBaris: true }), k("belum", { menit: 4, dipakai: false })])).toBeNull();
  });
  it("PC call over an older PC call of another name, in any list order", () => {
    const lama = k("Budi", { menit: 1, pc: true });
    const baru = k("Sari", { menit: 2, pc: true });
    expect(siapa([lama, baru])).toBe("Sari");
    expect(siapa([baru, lama])).toBe("Sari");
  });
  it("PC call over an older recount link; recount link over an older PC call", () => {
    expect(siapa([k("ulang", { menit: 1, ulang: true }), k("pc", { menit: 2, pc: true })])).toBe("pc");
    expect(siapa([k("pc", { menit: 1, pc: true }), k("ulang", { menit: 2, ulang: true })])).toBe("ulang");
  });
  it("PC call over a LATER regular phone link, and a recount link over a later regular link", () => {
    expect(siapa([k("pc", { menit: 1, pc: true }), k("ponsel", { menit: 5 })])).toBe("pc");
    expect(siapa([k("ulang", { menit: 1, ulang: true }), k("ponsel", { menit: 5 })])).toBe("ulang");
  });
  it("regular phone links only: the newest used", () => {
    expect(siapa([k("a", { menit: 1 }), k("b", { menit: 3 }), k("c", { menit: 2 })])).toBe("b");
  });
  it("a withdrawn send is skipped: the next one counts, even a regular link", () => {
    expect(siapa([k("pc", { menit: 5, pc: true, ditarik: true }), k("ponsel", { menit: 1 })])).toBe("ponsel");
    expect(siapa([k("pc", { menit: 5, pc: true, ditarik: true }), k("pc lama", { menit: 1, pc: true }), k("ponsel", { menit: 3 })])).toBe("pc lama");
  });
  it("the three-step example: a recount at 1, a PC call at 2, then an older regular link sends at 3 gives the PC call", () => {
    const ponsel = k("ponsel", { menit: 3 });   // made earlier, used last
    expect(siapa([k("ulang", { menit: 1, ulang: true }), k("pc", { menit: 2, pc: true }), ponsel])).toBe("pc");
  });
  it("is decided per area", () => {
    const daftar = [k("pc Gudang", { menit: 1, pc: true }), k("ponsel Toko", { menit: 2, area: "Toko" }), k("pc Toko", { menit: 3, pc: true, area: "Toko" })];
    expect(siapa(daftar, "Gudang")).toBe("pc Gudang");
    expect(siapa(daftar, "Toko")).toBe("pc Toko");
  });
});
