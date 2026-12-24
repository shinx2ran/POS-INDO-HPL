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
import { bacaDrafLengkap, bacaKotak, drafDariKiriman, kirimanBerlaku, type KirimanUrut, kotakBarang, kunciDraf, perluBelum, qtyDasarKeTeks, susunBarisPc, tidakDihitung, totalDasarPc } from "../src/data/hitung-pc.ts";
import { rahasiaBaru } from "../src/data/hitung.ts";
import type { BarangHitungPc, BarisKirimanPc } from "../src/data/opname.ts";
import type { BarangPalsu } from "../src/data/palsu-dasar.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, satuanDari } from "./bantu.ts";

/** An item of the PC sheet for the helper tests: base unit pcs with a selling unit named pcs unless `satuan` says otherwise. */
const barangUji = (id: string, o: Partial<BarangHitungPc> = {}): BarangHitungPc => ({
  id, kode: id.toUpperCase(), nama: `Barang ${id}`, kategori: null, merek: null, satuanDasar: "pcs", qtyPecahanBoleh: false, namaToqoo: [],
  satuan: [{ id: `${id}-pcs`, satuan: "pcs", isi: "1", aktif: true }], ...o,
});
const isianDasar = (teks: string, catatan = "") => ({ jumlah: { "": teks }, catatan });
const baris = (noBaris: number, barangId: string, area: string, qtyDasar: string, catatan: string | null = null, satuan: { id: string; satuan: string; isi: string; qty: string } | null = null): BarisKirimanPc => ({
  noBaris, barangId, satuanJualId: satuan?.id ?? null, satuan: satuan?.satuan ?? null, isi: satuan?.isi ?? null, qty: satuan?.qty ?? null, area, qtyDasar, catatan, diketikPada: null, waktuDisesuaikan: false,
});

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
  it("a count box shows dots while typed: 1250 digit by digit, the decimal comma stays", async () => {
    const u = userEvent.setup();
    await lembar(EMAIL.kasir, ["Toko"]);
    const k = await screen.findByLabelText(/^Jumlah .*HPL/) as HTMLInputElement;
    const nilai: string[] = [];
    for (const ch of "1250,5") { await u.type(k, ch); nilai.push(k.value); }
    expect(nilai).toEqual(["1", "12", "125", "1.250", "1.250,", "1.250,5"]);
  });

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
    // [rev 3.49] the side menu's fixed page names (the owner's "Biaya" page of office expenses) are not values: the page outside it is checked
    const menu = document.querySelector(".app-sisi-menu")?.textContent ?? "";
    expect(menu).not.toBe("");
    const teks = (document.body.textContent ?? "").replace(menu, "");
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
    const barang: BarangHitungPc[] = Array.from({ length: 1501 }, (_, i) => barangUji(`b${i}`));
    const draf = Object.fromEntries(barang.map((b) => [b.id, isianDasar("1")]));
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
      baris: [{ barang_id: edg.barangId, qty: "2.5", area: "Gudang", catatan: "sisa roll", umur_ms: 0 }, { barang_id: hpl.barangId, qty: "12", area: "Gudang", umur_ms: 0 }],
      berlaku_sebelum: { Gudang: null },   // no count of the area when the sheet was opened
      waktu_kirim_pc: SEKARANG.toISOString(),   // [rev 3.56] with umur_ms, when each row was counted (hitung-pc-waktu.test.tsx)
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
    const muatans: string[] = [];
    let putus = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksi, toko, k, muatan) => {
      if (aksi !== "kirim_hitung_pc") return asli(aksi, toko, k, muatan);
      kunci.push(k);
      muatans.push(JSON.stringify(muatan));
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
    // the frozen request goes again exactly as it was, with its berlaku_sebelum
    expect(muatans.length).toBeGreaterThan(1);
    expect(new Set(muatans).size).toBe(1);
    expect(JSON.parse(muatans[0]!).berlaku_sebelum).toEqual({ Gudang: null });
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
  const NOTA = /^Isian diambil dari hitungan terakhir area ini \(oleh Sari Kasir, \d\d \w{3} 2026 \d\d:\d\d\)\. Ubah yang perlu, lalu kirim lagi\. Baris yang tidak diubah tetap memakai waktu hitungan sebelumnya\. Baris yang diubah dianggap dihitung saat diubah\.$/;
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
    const r = (noBaris: number, barangId: string, area: string, qtyDasar: string, catatan: string | null) => baris(noBaris, barangId, area, qtyDasar, catatan);
    const barang = [barangUji("a"), barangUji("c")];
    const d = drafDariKiriman([r(1, "a", "Gudang", "1.500", null), r(2, "a", "Gudang", "2.250", "dua"), r(3, "a", "Gudang", "0.100", "tiga"), r(4, "b", "Toko", "5.000", null), r(5, "c", "Gudang", "0.000", null)], "Gudang", barang);
    expect(d.draf).toEqual({ a: isianDasar("3,85", "dua"), c: isianDasar("0") });
    expect(d.perlu).toEqual({});
    expect(drafDariKiriman([r(1, "a", "Gudang", "1.500", null), r(2, "a", "Gudang", "2.250", null)], "Gudang", barang).draf.a!.jumlah[""]).toBe("3,75");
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
    expect(screen.getByText(/^Isian diambil dari hitungan terakhir area ini \(oleh Budi Senior, \d\d \w{3} 2026 \d\d:\d\d\)\. Ubah yang perlu, lalu kirim lagi\. Baris yang tidak diubah tetap memakai waktu hitungan sebelumnya\. Baris yang diubah dianggap dihitung saat diubah\.$/)).toBeTruthy();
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

  it("the count the sheet started from was withdrawn: nothing applies now, so the dialog says the figures would be counted again", async () => {
    const { a, id, tik } = await duniaTik();
    const x = await kirimPc(a, EMAIL.senior, id, "Gudang", [["HPL-0001", "12"], ["PLY-0009", "4"]]);
    tik();
    await bukaSebagai(a, EMAIL.kasir, id);
    await waitFor(() => expect(nilai(HPL)).toBe("12"));
    await a.masuk(EMAIL.pemilik, "sandi123");
    expect((await a.aksiSekali("tarik_tautan_hitung", CV, crypto.randomUUID(), { versi: 1, tautan_hitung_id: x })).ok).toBe(true);
    await a.masuk(EMAIL.kasir, "sandi123");
    tik();
    const u = userEvent.setup();
    await klikKirim(u);
    const d = await screen.findByRole("dialog", { name: BENTROK });
    expect(d.textContent).toMatch(/Hitungan yang menjadi dasar lembar ini \(oleh Budi Senior, \d\d \w{3} 2026 \d\d:\d\d\) sudah ditarik pemilik\. Kalau Anda mengirim isian ini, isinya dihitung lagi\./);
    expect(screen.queryByRole("dialog", { name: "Kirim hitungan area ini?" })).toBeNull();
    expect(aksiLog(a)).toHaveLength(1);   // the senior's call only
    // Muat hitungan terbaru: nothing counts for the area, so the sheet is empty
    await u.click(within(d).getByRole("button", { name: "Muat hitungan terbaru" }));
    await waitFor(() => expect(nilai(HPL)).toBe(""));
    expect(nilai(PLY)).toBe("");
    expect(screen.queryByText(/^Isian diambil dari hitungan terakhir/)).toBeNull();
    expect(draf()).toHaveLength(0);
  });

  it("the withdrawn start: Tetap kirim isian saya leads to the confirmation, which names no count to replace, and sends", async () => {
    const { a, id, tik } = await duniaTik();
    const x = await kirimPc(a, EMAIL.senior, id, "Gudang", [["HPL-0001", "12"]]);
    tik();
    await bukaSebagai(a, EMAIL.kasir, id);
    await waitFor(() => expect(nilai(HPL)).toBe("12"));
    await a.masuk(EMAIL.pemilik, "sandi123");
    await a.aksiSekali("tarik_tautan_hitung", CV, crypto.randomUUID(), { versi: 1, tautan_hitung_id: x });
    await a.masuk(EMAIL.kasir, "sandi123");
    const u = userEvent.setup();
    await klikKirim(u);
    await u.click(within(await screen.findByRole("dialog", { name: BENTROK })).getByRole("button", { name: "Tetap kirim isian saya" }));
    const k = await screen.findByRole("dialog", { name: "Kirim hitungan area ini?" });
    expect(k.textContent).not.toContain("sudah dihitung oleh");
    await u.click(within(k).getByRole("button", { name: "Kirim" }));
    await screen.findByText("Hitungan area Gudang terkirim (1 barang). Menunggu persetujuan pemilik.");
    expect(aksiLog(a)).toHaveLength(2);
  });

  it("the start was withdrawn and another count applies now: the ordinary dialog names that count", async () => {
    const { a, id, tik } = await duniaTik();
    const x = await kirimPc(a, EMAIL.senior, id, "Gudang", [["HPL-0001", "12"]]);
    tik();
    await bukaSebagai(a, EMAIL.kasir, id);
    await waitFor(() => expect(nilai(HPL)).toBe("12"));
    await a.masuk(EMAIL.pemilik, "sandi123");
    await a.aksiSekali("tarik_tautan_hitung", CV, crypto.randomUUID(), { versi: 1, tautan_hitung_id: x });
    tik();
    await kirimPc(a, EMAIL.pemilik, id, "Gudang", [["HPL-0001", "7"]]);
    await a.masuk(EMAIL.kasir, "sandi123");
    const u = userEvent.setup();
    await klikKirim(u);
    const d = await screen.findByRole("dialog", { name: BENTROK });
    expect(d.textContent).toContain("sudah dihitung oleh Pemilik Contoh");
    expect(d.textContent).not.toContain("sudah ditarik pemilik");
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
    const barang: BarangHitungPc[] = [barangUji("b1")];
    const draf = Object.fromEntries([["b1", isianDasar("1")], ...Array.from({ length: 6 }, (_, i) => [`x${i}`, isianDasar("2")]), ["y", { jumlah: {}, catatan: "catatan saja" }]]);
    const h = susunBarisPc(barang, draf, "Gudang");
    expect(h.baris).toHaveLength(1);
    expect(h.hilang).toEqual(["x0", "x1", "x2", "x3", "x4", "x5"]);
  });
});

describe("items counted in selling units (decision 292: no selling unit in the base unit)", () => {
  const BAUT = "Baut Tertanam Kotak";   // base unit pcs; units dus (isi 10) and pak (isi 4) only
  const nilai = (nama: string) => (screen.getByLabelText(`Jumlah ${nama}`) as HTMLInputElement).value;
  const bukaSebagai = async (a: AdapterPalsu, email: string, id: string) => {
    await a.masuk(email, "sandi123");
    await siap(email, `/opname/hitung?opname=${id}`, a);
    await screen.findByRole("region", { name: "Lembar hitung" });
  };
  const satuanBaut = (a: AdapterPalsu, satuan: string) => (a as unknown as { barang: BarangPalsu[] }).barang.find((b) => b.tokoId === CV && b.kode === "BTL-0030")!.satuan.find((x) => x.satuan === satuan)!;
  const kirimBtn = () => screen.getByRole("button", { name: "Kirim hitungan area ini" }) as HTMLButtonElement;

  it("a fresh count of a dus/pak item: one box per active unit, the total in base units, one payload row per filled box", async () => {
    const { a, id } = await duniaTik();
    await bukaSebagai(a, EMAIL.kasir, id);
    const u = userEvent.setup();
    expect(screen.getByText("dus (isi 10)")).toBeTruthy();
    expect(screen.getByText("pak (isi 4)")).toBeTruthy();
    expect(screen.queryByLabelText(`Jumlah ${BAUT}`)).toBeNull();   // no base-unit box for this item
    await u.type(screen.getByLabelText(`Jumlah ${BAUT} dus`), "2");
    await u.type(screen.getByLabelText(`Jumlah ${BAUT} pak`), "3");
    expect(screen.getByText("= 32 pcs")).toBeTruthy();   // 2 x 10 + 3 x 4
    await u.type(screen.getByLabelText(`Catatan ${BAUT}`), "rak baut");
    await isi(u, HPL, "5");
    expect(screen.getByTestId("ringkas-isi").textContent).toBe("2 barang diisi");
    await u.click(kirimBtn());
    const d = await screen.findByRole("dialog", { name: "Kirim hitungan area ini?" });
    expect(d.textContent).toContain("Kirim 2 barang untuk area Gudang?");
    await u.click(within(d).getByRole("button", { name: "Kirim" }));
    await screen.findByText("Hitungan area Gudang terkirim (2 barang). Menunggu persetujuan pemilik.");
    const dus = satuanBaut(a, "dus");
    const pak = satuanBaut(a, "pak");
    const baut = (await a.katalogKasir(CV, 1000, 0)).find((x) => x.kode === "BTL-0030")!.barangId;
    const hpl = (await satuanDari(a, CV, "HPL-0001")).barangId;
    const muatan = aksiLog(a)[0]!.muatan as { baris: Record<string, unknown>[] };
    expect(muatan.baris).toEqual([
      { barang_id: baut, satuan_jual_id: dus.id, qty: "2", area: "Gudang", catatan: "rak baut", umur_ms: 0 },
      { barang_id: baut, satuan_jual_id: pak.id, qty: "3", area: "Gudang", umur_ms: 0 },
      { barang_id: hpl, qty: "5", area: "Gudang", umur_ms: 0 },
    ]);
    expect(muatan.baris[2]).not.toHaveProperty("satuan_jual_id");   // a base-unit item names no unit
    await a.masuk(EMAIL.pemilik, "sandi123");
    expect((await a.tinjauOpname(CV, id)).find((r) => r.kode === "BTL-0030")!.qtyHitung).toBe("32.000");
    // the list tells the unit it was typed in
    const r = screen.getByRole("region", { name: "Kiriman hitungan" });
    await waitFor(() => expect(r.textContent).toContain("2 dus = 20 pcs"));
    expect(r.textContent).toContain("3 pak = 12 pcs");
    expect(r.textContent).toContain("5 lembar");
    expect(r.querySelector("details summary")!.textContent).toContain("2 barang");   // three rows, two items
  });

  it("revising a phone count of 3 dus and another item keeps both: the sheet holds 3 dus, the send is accepted, the review reads 30 and 3", async () => {
    const { a, id, tik } = await duniaTik();
    const url = await buatPonsel(a, id, "Pak Contoh", "Gudang");
    tik();
    await kirimPonsel(a, url, "Gudang", [{ kode: "BTL-0030", qty: "3", satuan: "dus" }, { kode: "HPL-0001", qty: "3" }]);
    tik();
    await bukaSebagai(a, EMAIL.kasir, id);
    await waitFor(() => expect(nilai(`${BAUT} dus`)).toBe("3"));
    expect(nilai(`${BAUT} pak`)).toBe("");
    expect(nilai(HPL)).toBe("3");
    expect(screen.getByText("= 30 pcs")).toBeTruthy();
    expect(kirimBtn().disabled).toBe(false);
    const u = userEvent.setup();
    await kirimArea(u);
    await screen.findByText("Hitungan area Gudang terkirim (2 barang). Menunggu persetujuan pemilik.");
    await a.masuk(EMAIL.pemilik, "sandi123");
    const tinjau = await a.tinjauOpname(CV, id);
    expect(tinjau.find((r) => r.kode === "BTL-0030")!.qtyHitung).toBe("30.000");
    expect(tinjau.find((r) => r.kode === "HPL-0001")!.qtyHitung).toBe("3.000");
  });

  it("a fractional dus is refused on the device with the phone page's message, and the send waits", async () => {
    const { a, id } = await duniaTik();
    await bukaSebagai(a, EMAIL.kasir, id);
    const u = userEvent.setup();
    await u.type(screen.getByLabelText(`Jumlah ${BAUT} dus`), "2,5");
    expect((await screen.findAllByRole("alert")).some((e) => e.textContent === PESAN_KODE.QTY_HARUS_BULAT)).toBe(true);
    expect(kirimBtn().disabled).toBe(true);
    await u.clear(screen.getByLabelText(`Jumlah ${BAUT} dus`));
    await u.type(screen.getByLabelText(`Jumlah ${BAUT} pak`), "0,5");   // half a pak is 2 pcs, but the quantity itself must be whole
    expect((await screen.findAllByRole("alert")).some((e) => e.textContent === PESAN_KODE.QTY_HARUS_BULAT)).toBe(true);
    expect(kirimBtn().disabled).toBe(true);
  });

  it("an item with no active unit has no box, says so, and cannot be counted", async () => {
    const { a, id } = await duniaTik();
    satuanBaut(a, "dus").aktif = false;
    satuanBaut(a, "pak").aktif = false;
    await bukaSebagai(a, EMAIL.kasir, id);
    expect(screen.getByText("Barang ini belum punya satuan aktif. Minta pemilik melengkapi satuannya.")).toBeTruthy();
    expect(screen.queryByLabelText(`Jumlah ${BAUT} dus`)).toBeNull();
    expect(screen.queryByLabelText(`Jumlah ${BAUT} pak`)).toBeNull();
    expect(screen.queryByLabelText(`Catatan ${BAUT}`)).toBeNull();
  });

  it("an earlier unit that is inactive now: an exact conversion fills the active unit's box", async () => {
    const { a, id, tik } = await duniaTik();
    const url = await buatPonsel(a, id, "Pak Contoh", "Gudang");
    tik();
    await kirimPonsel(a, url, "Gudang", [{ kode: "BTL-0030", qty: "3", satuan: "dus" }, { kode: "BTL-0030", qty: "5", satuan: "pak" }]);   // 30 + 20 = 50 pcs
    satuanBaut(a, "pak").aktif = false;   // switched off during the count: the 5 pak (20 pcs) are 2 dus
    tik();
    await bukaSebagai(a, EMAIL.kasir, id);
    await waitFor(() => expect(nilai(`${BAUT} dus`)).toBe("5"));   // 3 dus as typed + 2 dus converted
    expect(screen.queryByLabelText(`Jumlah ${BAUT} pak`)).toBeNull();
    expect(screen.getByText("= 50 pcs")).toBeTruthy();
    expect(screen.queryByText(/tidak bisa diisi otomatis/)).toBeNull();
    expect(kirimBtn().disabled).toBe(false);
  });

  it("an earlier unit that is inactive now and does not divide: the item is blocked until it is typed again or ticked 'Tidak dihitung ulang'", async () => {
    const { a, id, tik } = await duniaTik();
    const url = await buatPonsel(a, id, "Pak Contoh", "Gudang");
    tik();
    await kirimPonsel(a, url, "Gudang", [{ kode: "BTL-0030", qty: "3", satuan: "pak" }, { kode: "HPL-0001", qty: "3" }]);   // 12 pcs: not a whole dus
    satuanBaut(a, "pak").aktif = false;
    tik();
    await bukaSebagai(a, EMAIL.kasir, id);
    await waitFor(() => expect(nilai(HPL)).toBe("3"));
    expect(nilai(`${BAUT} dus`)).toBe("");
    expect(screen.getByText("Hitungan sebelumnya 12 pcs tidak bisa diisi otomatis. Isi ulang.")).toBeTruthy();
    expect(kirimBtn().disabled).toBe(true);
    const u = userEvent.setup();
    // typing a quantity settles it
    await u.type(screen.getByLabelText(`Jumlah ${BAUT} dus`), "1");
    expect(kirimBtn().disabled).toBe(false);
    await u.clear(screen.getByLabelText(`Jumlah ${BAUT} dus`));
    expect(kirimBtn().disabled).toBe(true);
    // ticking it leaves the item out of the send, and says what that means
    const TIDAK_IKUT = "Barang ini tidak ikut dikirim; hitungan sebelumnya untuk barang ini di area ini tidak dipakai lagi.";
    expect(screen.queryByText(TIDAK_IKUT)).toBeNull();
    await u.click(screen.getByRole("checkbox", { name: `Tidak dihitung ulang ${BAUT}` }));
    expect(kirimBtn().disabled).toBe(false);
    expect(screen.getByText(TIDAK_IKUT)).toBeTruthy();
    await u.type(screen.getByLabelText(`Jumlah ${BAUT} dus`), "1");   // typed after all: the item is sent, so the sentence goes
    expect(screen.queryByText(TIDAK_IKUT)).toBeNull();
    await u.clear(screen.getByLabelText(`Jumlah ${BAUT} dus`));
    expect(screen.getByText(TIDAK_IKUT)).toBeTruthy();
    // the tick is kept with the draft
    const kunci = Object.keys(localStorage).filter((k) => k.startsWith("pos:hitungpc:"));
    expect(kunci).toHaveLength(1);
    await u.click(kirimBtn());
    const dk = await screen.findByRole("dialog", { name: "Kirim hitungan area ini?" });
    expect(dk.textContent).toContain("1 barang dari hitungan sebelumnya tidak dihitung ulang.");
    await u.click(within(dk).getByRole("button", { name: "Kirim" }));
    await screen.findByText("Hitungan area Gudang terkirim (1 barang). Menunggu persetujuan pemilik.");
    expect((aksiLog(a)[0]!.muatan as { baris: { barang_id: string }[] }).baris).toHaveLength(1);
  });

  it("an item whose earlier count is only partly placeable gets no box at all: the whole earlier total waits to be typed again", async () => {
    const { a, id, tik } = await duniaTik();
    const url = await buatPonsel(a, id, "Pak Contoh", "Gudang");
    tik();
    await kirimPonsel(a, url, "Gudang", [{ kode: "BTL-0030", qty: "2", satuan: "dus" }, { kode: "BTL-0030", qty: "3", satuan: "pak" }, { kode: "HPL-0001", qty: "3" }]);   // 20 + 12 pcs
    satuanBaut(a, "pak").aktif = false;   // the 12 pcs are not a whole number of dus
    tik();
    await bukaSebagai(a, EMAIL.kasir, id);
    await waitFor(() => expect(nilai(HPL)).toBe("3"));
    expect(nilai(`${BAUT} dus`)).toBe("");   // not 2: that would send 20 and lose 12 unseen
    expect(screen.getByText("Hitungan sebelumnya 32 pcs tidak bisa diisi otomatis. Isi ulang.")).toBeTruthy();
    expect(kirimBtn().disabled).toBe(true);
  });

  it("a unit that was resized: the earlier rows are not read in the new size; an exact conversion is used, otherwise the item waits", async () => {
    const { a, id, tik } = await duniaTik();
    const url = await buatPonsel(a, id, "Pak Contoh", "Gudang");
    tik();
    await kirimPonsel(a, url, "Gudang", [{ kode: "BTL-0030", qty: "3", satuan: "dus" }, { kode: "HPL-0001", qty: "3" }]);   // 30 pcs at isi 10
    satuanBaut(a, "dus").isi = "12";   // 3 dus would read as 36 pcs
    tik();
    await bukaSebagai(a, EMAIL.kasir, id);
    await waitFor(() => expect(nilai(HPL)).toBe("3"));
    expect(nilai(`${BAUT} dus`)).toBe("");
    expect(screen.getByText("Hitungan sebelumnya 30 pcs tidak bisa diisi otomatis. Isi ulang.")).toBeTruthy();
    expect(kirimBtn().disabled).toBe(true);
  });

  it("a quantity whose base total has more than 3 decimals or is too large is refused on the device, with the phone page's message", async () => {
    const { a, id } = await duniaTik();
    await bukaSebagai(a, EMAIL.kasir, id);
    const u = userEvent.setup();
    await u.type(screen.getByLabelText(`Jumlah ${BAUT} dus`), "99999999999");   // x 10 is over 99,999,999,999.999
    expect((await screen.findAllByRole("alert")).some((e) => e.textContent === PESAN_KODE.QTY_TIDAK_VALID)).toBe(true);
    expect(kirimBtn().disabled).toBe(true);
    await u.clear(screen.getByLabelText(`Jumlah ${BAUT} dus`));
    await u.type(screen.getByLabelText(`Jumlah ${BAUT} dus`), "9999999999");   // 99,999,999,990 is within it
    expect(screen.queryAllByRole("alert")).toHaveLength(0);
    expect(screen.getByText("= 99999999990 pcs")).toBeTruthy();
  });

  it("the tick survives opening the page again", async () => {
    const { a, id, tik } = await duniaTik();
    const url = await buatPonsel(a, id, "Pak Contoh", "Gudang");
    tik();
    await kirimPonsel(a, url, "Gudang", [{ kode: "BTL-0030", qty: "3", satuan: "pak" }]);
    satuanBaut(a, "pak").aktif = false;
    tik();
    await bukaSebagai(a, EMAIL.kasir, id);
    const u = userEvent.setup();
    await u.click(await screen.findByRole("checkbox", { name: `Tidak dihitung ulang ${BAUT}` }));
    cleanup();
    await bukaSebagai(a, EMAIL.kasir, id);
    expect((await screen.findByRole("checkbox", { name: `Tidak dihitung ulang ${BAUT}` }) as HTMLInputElement).checked).toBe(true);
  });

  it("the fake answers the database's refusals for a row that names a unit", async () => {
    const { a, id } = await duniaTik();
    await a.masuk(EMAIL.kasir, "sandi123");
    const baut = (await a.katalogKasir(CV, 1000, 0)).find((x) => x.kode === "BTL-0030")!.barangId;
    const hpl = await satuanDari(a, CV, "HPL-0001");
    const kirim = (b: Record<string, unknown>) => a.aksiSekali("kirim_hitung_pc", CV, crypto.randomUUID(), { versi: 1, stok_opname_id: id, baris: [b] });
    const dus = satuanBaut(a, "dus").id;
    expect(await kirim({ barang_id: baut, qty: "2", area: "Gudang" })).toMatchObject({ ok: false, kode: "SATUAN_TIDAK_VALID" });   // no unit named pcs
    expect(await kirim({ barang_id: baut, satuan_jual_id: hpl.satuanJualId, qty: "2", area: "Gudang" })).toMatchObject({ ok: false, kode: "SATUAN_TIDAK_VALID" });   // a unit of another item
    expect(await kirim({ barang_id: baut, satuan_jual_id: "bukan-uuid", qty: "2", area: "Gudang" })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "baris[1].satuan_jual_id" } });
    expect(await kirim({ barang_id: baut, satuan_jual_id: dus, qty: "2,5", area: "Gudang" })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "baris[1].qty" } });
    expect(await kirim({ barang_id: baut, satuan_jual_id: dus, qty: "2.5", area: "Gudang" })).toMatchObject({ ok: false, kode: "QTY_HARUS_BULAT" });
    expect(await kirim({ barang_id: baut, satuan_jual_id: dus, qty: "2", area: "Gudang" })).toMatchObject({ ok: true });
    satuanBaut(a, "dus").aktif = false;   // an inactive unit of the item is still accepted
    expect(await kirim({ barang_id: baut, satuan_jual_id: dus, qty: "1", area: "Gudang" })).toMatchObject({ ok: true });
    // a base-unit item may name its own unit, or none
    expect(await kirim({ barang_id: hpl.barangId, satuan_jual_id: hpl.satuanJualId, qty: "4", area: "Gudang" })).toMatchObject({ ok: true });
  });
});

describe("the helpers of the unit boxes", () => {
  const dus = { id: "u-dus", satuan: "dus", isi: "10", aktif: true };
  const pak = { id: "u-pak", satuan: "pak", isi: "4", aktif: true };
  const lusin = { id: "u-lusin", satuan: "lusin", isi: "12", aktif: false };
  const dus0 = () => dus;
  const satuanItem = (o: Partial<BarangHitungPc> = {}) => barangUji("x", { satuan: [dus, pak, lusin], ...o });

  it("kotakBarang: a base-unit selling unit gives one base box; otherwise one box per active unit, labelled with isi; none active gives none", () => {
    expect(kotakBarang(barangUji("a")).kotak).toEqual([{ kunci: "", label: "pcs", satuan: "pcs", isi: "1" }]);
    expect(kotakBarang(barangUji("a", { satuan: [{ id: "s", satuan: "pcs", isi: "1", aktif: false }] })).dasar).toBe(true);   // inactive is still the unit the database looks for
    const k = kotakBarang(satuanItem());
    expect(k.dasar).toBe(false);
    expect(k.kotak.map((x) => [x.kunci, x.label])).toEqual([["u-dus", "dus (isi 10)"], ["u-pak", "pak (isi 4)"]]);
    expect(kotakBarang(satuanItem({ satuan: [{ ...dus, aktif: false }] })).kotak).toEqual([]);
  });

  it("susunBarisPc: one row per filled unit box with its id, the note on the first, a bad box blocks the item", () => {
    const b = satuanItem();
    const h = susunBarisPc([b], { x: { jumlah: { "u-dus": "2", "u-pak": "3" }, catatan: " rak " } }, "Gudang");
    expect(h.baris).toEqual([{ barang_id: "x", satuan_jual_id: "u-dus", qty: "2", area: "Gudang", catatan: "rak" }, { barang_id: "x", satuan_jual_id: "u-pak", qty: "3", area: "Gudang" }]);
    expect(susunBarisPc([b], { x: { jumlah: { "u-dus": "2", "u-pak": "1,5" }, catatan: "" } }, "Gudang")).toMatchObject({ baris: [], salah: ["x"] });
    expect(susunBarisPc([b], { x: { jumlah: { "u-dus": "" }, catatan: "catatan saja" } }, "Gudang").baris).toEqual([]);
    expect(totalDasarPc(b, { jumlah: { "u-dus": "2", "u-pak": "3" }, catatan: "" })).toBe("32");
    expect(totalDasarPc(b, { jumlah: {}, catatan: "" })).toBeNull();
    expect(totalDasarPc(b, { jumlah: { "u-pak": "1,5" }, catatan: "" })).toBeNull();
  });

  it("drafDariKiriman: rows in an active unit fill that unit's box with the typed quantity, added exactly", () => {
    const b = satuanItem();
    const d = drafDariKiriman([
      baris(1, "x", "Gudang", "30.000", "dus", { id: "u-dus", satuan: "dus", isi: "10.000", qty: "3.000" }),
      baris(2, "x", "Gudang", "20.000", null, { id: "u-dus", satuan: "dus", isi: "10.000", qty: "2.000" }),
      baris(3, "x", "Gudang", "12.000", null, { id: "u-pak", satuan: "pak", isi: "4.000", qty: "3.000" }),
      baris(4, "x", "Toko", "99.000", null, { id: "u-pak", satuan: "pak", isi: "4.000", qty: "99.000" }),
    ], "Gudang", [b]);
    expect(d.draf).toEqual({ x: { jumlah: { "u-dus": "5", "u-pak": "3" }, catatan: "dus" } });
    expect(d.perlu).toEqual({});
  });

  it("drafDariKiriman: a unit that is inactive or gone is converted into the smallest-isi active unit only when it divides exactly and passes its rule", () => {
    const b = satuanItem();   // dus isi 10, pak isi 4 active; lusin isi 12 inactive
    const lama = (qtyDasar: string, qty: string, isi = "12.000", id = "u-lusin", satuan = "lusin") => baris(1, "x", "Gudang", qtyDasar, null, { id, satuan, isi, qty });
    // 24 pcs = 6 pak (smallest isi 4)
    expect(drafDariKiriman([lama("24.000", "2.000")], "Gudang", [b])).toEqual({ draf: { x: { jumlah: { "u-pak": "6" }, catatan: "" } }, perlu: {} });
    // added to what is typed in that unit already
    expect(drafDariKiriman([lama("24.000", "2.000"), baris(2, "x", "Gudang", "8.000", null, { id: "u-pak", satuan: "pak", isi: "4.000", qty: "2.000" })], "Gudang", [b]).draf.x!.jumlah).toEqual({ "u-pak": "8" });
    // 6 pcs is 1,5 pak: the item takes no fractions
    expect(drafDariKiriman([lama("6.000", "0.500")], "Gudang", [b])).toEqual({ draf: {}, perlu: { x: { dasar: "6", lewati: false } } });
    // a unit that is gone from the list altogether
    expect(drafDariKiriman([lama("40.000", "1.000", "40.000", "u-hilang", "palet")], "Gudang", [b]).draf.x!.jumlah).toEqual({ "u-pak": "10" });
    // 1 pcs of an item that takes fractions into pak (isi 4) is 0,25 pak: more than one decimal
    expect(drafDariKiriman([lama("1.000", "1.000", "1.000", "u-hilang", "biji")], "Gudang", [satuanItem({ qtyPecahanBoleh: true })]).perlu).toEqual({ x: { dasar: "1", lewati: false } });
    // no active unit left: nothing can be filled
    expect(drafDariKiriman([lama("24.000", "2.000")], "Gudang", [satuanItem({ satuan: [lusin] })]).perlu).toEqual({ x: { dasar: "24", lewati: false } });
    // a row of 0 in a unit that is gone still counts as seen: the box holds 0
    expect(drafDariKiriman([lama("0.000", "0.000")], "Gudang", [b]).draf.x!.jumlah).toEqual({ "u-pak": "0" });
  });

  it("drafDariKiriman: a part that cannot be placed leaves no box filled: the whole earlier total goes to perlu", () => {
    const b = satuanItem();   // dus isi 10 and pak isi 4 active, lusin isi 12 inactive
    const d = drafDariKiriman([
      baris(1, "x", "Gudang", "20.000", "nota", { id: "u-dus", satuan: "dus", isi: "10.000", qty: "2.000" }),
      baris(2, "x", "Gudang", "36.000", null, { id: "u-lusin", satuan: "lusin", isi: "12.000", qty: "3.000" }),   // 36 pcs = 9 pak: exact
    ], "Gudang", [b]);
    expect(d.draf.x!.jumlah).toEqual({ "u-dus": "2", "u-pak": "9" });
    const dus = { ...dus0(), aktif: true };
    const c = satuanItem({ satuan: [dus, { ...lusin }] });   // only dus (isi 10) is active; 12 pcs of lusin is 1,2 dus
    const e = drafDariKiriman([
      baris(1, "x", "Gudang", "20.000", "nota", { id: "u-dus", satuan: "dus", isi: "10.000", qty: "2.000" }),
      baris(2, "x", "Gudang", "12.000", null, { id: "u-lusin", satuan: "lusin", isi: "12.000", qty: "1.000" }),
    ], "Gudang", [c]);
    expect(e.draf).toEqual({ x: { jumlah: {}, catatan: "nota" } });   // the note is kept, no quantity box
    expect(e.perlu).toEqual({ x: { dasar: "32", lewati: false } });
  });

  it("drafDariKiriman: a row stored at another isi than the unit has now is not read in that unit", () => {
    const b = barangUji("x", { satuan: [{ id: "u-dus", satuan: "dus", isi: "12", aktif: true }] });
    const dus = (qtyDasar: string, qty: string, isi: string | null) => baris(1, "x", "Gudang", qtyDasar, null, { id: "u-dus", satuan: "dus", isi: isi as string, qty });
    expect(drafDariKiriman([dus("36.000", "3.000", "12.000")], "Gudang", [b])).toEqual({ draf: { x: { jumlah: { "u-dus": "3" }, catatan: "" } }, perlu: {} });   // same size: as typed
    expect(drafDariKiriman([dus("60.000", "6.000", "10.000")], "Gudang", [b])).toEqual({ draf: { x: { jumlah: { "u-dus": "5" }, catatan: "" } }, perlu: {} });   // resized: 60 pcs = 5 dus, not 6
    expect(drafDariKiriman([dus("30.000", "3.000", "10.000")], "Gudang", [b])).toEqual({ draf: {}, perlu: { x: { dasar: "30", lewati: false } } });   // 2,5 dus
    expect(drafDariKiriman([{ ...dus("36.000", "3.000", "12.000"), isi: null }], "Gudang", [b]).draf.x!.jumlah).toEqual({ "u-dus": "3" });   // the size unknown: converted from the base quantity (36 / 12)
  });

  it("tidakDihitung: the ticked items with no quantity typed", () => {
    const b = satuanItem();
    expect(tidakDihitung([b], {}, { x: { dasar: "12", lewati: true } })).toEqual(["x"]);
    expect(tidakDihitung([b], { x: { jumlah: { "u-dus": "1" }, catatan: "" } }, { x: { dasar: "12", lewati: true } })).toEqual([]);
    expect(tidakDihitung([b], {}, { x: { dasar: "12", lewati: false } })).toEqual([]);
  });

  it("bacaKotak: qty x isi must have at most 3 decimals and fit 99,999,999,999.999, in exact arithmetic", () => {
    const k = (isi: string) => barangUji("y", { satuan: [{ id: "u", satuan: "bal", isi, aktif: true }], satuanDasar: "pcs", qtyPecahanBoleh: true });
    const ada = (isi: string, teks: string) => { const b = k(isi); return bacaKotak(b, kotakBarang(b).kotak[0]!, teks); };
    expect(ada("0.025", "0,1")).toEqual({ jenis: "salah", kode: "QTY_TIDAK_VALID" });   // 0,0025: four decimals
    expect(ada("0.125", "8")).toMatchObject({ jenis: "ok", qty: "8" });   // 1
    expect(ada("0.125", "0,1")).toEqual({ jenis: "salah", kode: "QTY_TIDAK_VALID" });   // 0,0125
    expect(ada("10", "99999999999")).toEqual({ jenis: "salah", kode: "QTY_TIDAK_VALID" });
    expect(ada("1", "99999999999")).toMatchObject({ jenis: "ok" });   // the largest allowed
    expect(ada("0.0005", "1")).toEqual({ jenis: "salah", kode: "QTY_TIDAK_VALID" });   // an isi the database could not have
    const b = k("0.125");
    expect(totalDasarPc(b, { jumlah: { u: "3" }, catatan: "" })).toBe("0,375");   // not truncated
  });

  it("drafDariKiriman: a base-unit item sums the base quantity whatever unit it was typed in", () => {
    const d = drafDariKiriman([baris(1, "a", "Gudang", "200.000", null, { id: "u-roll", satuan: "roll", isi: "100.000", qty: "2.000" }), baris(2, "a", "Gudang", "5.000")], "Gudang", [barangUji("a")]);
    expect(d.draf).toEqual({ a: isianDasar("205") });
  });

  it("perluBelum: an item to type again is open until it has a quantity or is ticked", () => {
    const b = satuanItem();
    const perlu = { x: { dasar: "12", lewati: false } };
    expect(perluBelum([b], {}, perlu)).toEqual(["x"]);
    expect(perluBelum([b], { x: { jumlah: { "u-dus": "1" }, catatan: "" } }, perlu)).toEqual([]);
    expect(perluBelum([b], { x: { jumlah: {}, catatan: "nota" } }, perlu)).toEqual(["x"]);
    expect(perluBelum([b], {}, { x: { dasar: "12", lewati: true } })).toEqual([]);
    expect(perluBelum([], {}, perlu)).toEqual([]);   // an item the list no longer has is the 'hilang' notice's business
  });

  it("an old stored draft (one teks per item) reads as the base-unit box; the new format reads back as written", () => {
    const k = kunciDraf("u", "t", "o", "Gudang");
    localStorage.setItem(k, JSON.stringify({ versi: 1, isian: { a: { teks: "3", catatan: "x" }, b: { teks: "", catatan: "" } } }));
    expect(bacaDrafLengkap(k)).toEqual({ draf: { a: isianDasar("3", "x") }, awal: null, perlu: {}, ada: true });
    localStorage.setItem(k, JSON.stringify({ versi: 1, isian: { x: { jumlah: { "u-dus": "2", "u-pak": "" }, catatan: "" } }, awal: "abc", perlu: { y: { dasar: "12", lewati: true } } }));
    expect(bacaDrafLengkap(k)).toEqual({ draf: { x: { jumlah: { "u-dus": "2" }, catatan: "" } }, awal: "abc", perlu: { y: { dasar: "12", lewati: true } }, ada: true });
    localStorage.removeItem(k);
    expect(bacaDrafLengkap(k).ada).toBe(false);
  });
});

describe("the database's check of the replaced count (berlaku_sebelum)", () => {
  const nilai = (nama: string) => (screen.getByLabelText(`Jumlah ${nama}`) as HTMLInputElement).value;
  const bukaSebagai = async (a: AdapterPalsu, email: string, id: string) => {
    await a.masuk(email, "sandi123");
    await siap(email, `/opname/hitung?opname=${id}`, a);
    await screen.findByRole("region", { name: "Lembar hitung" });
  };
  const BENTROK = "Area ini sudah dihitung orang lain";
  const KONFIRMASI = "Kirim hitungan area ini?";
  const kirimLog = (a: AdapterPalsu) => aksiLog(a).map((l) => ({ kunci: l.kunci, muatan: l.muatan as { baris: unknown[]; berlaku_sebelum: Record<string, string | null> } }));
  /** the cashier opened Gudang counted by the senior (X) and has the confirmation open; then `selaKirim` happens before "Kirim" is pressed */
  const sampaiKonfirmasi = async () => {
    const d = await duniaTik();
    const x = await kirimPc(d.a, EMAIL.senior, d.id, "Gudang", [["HPL-0001", "12"], ["PLY-0009", "4"]]);
    d.tik();
    await bukaSebagai(d.a, EMAIL.kasir, d.id);
    await waitFor(() => expect(nilai(HPL)).toBe("12"));
    const u = userEvent.setup();
    await u.clear(screen.getByLabelText(`Jumlah ${PLY}`));
    await isi(u, PLY, "8");
    await u.click(screen.getByRole("button", { name: "Kirim hitungan area ini" }));
    const konf = await screen.findByRole("dialog", { name: KONFIRMASI });
    return { ...d, x, u, konf };
  };

  it("another user sends after the confirmation opened: the database refuses, the dialog opens, Tetap kirim sends with the new id under the same key", async () => {
    const { a, id, x, tik, u, konf } = await sampaiKonfirmasi();
    tik();
    const y = await kirimPc(a, EMAIL.pemilik, id, "Gudang", [["HPL-0001", "20"]]);   // the pre-check was done: only the database can see it
    await a.masuk(EMAIL.kasir, "sandi123");
    await u.click(within(konf).getByRole("button", { name: "Kirim" }));
    const d = await screen.findByRole("dialog", { name: BENTROK });
    expect(d.textContent).toMatch(/Area Gudang sudah dihitung oleh Pemilik Contoh \(\d\d \w{3} 2026 \d\d:\d\d\) sejak lembar ini dibuka\./);
    expect(screen.queryByRole("dialog", { name: KONFIRMASI })).toBeNull();
    let l = kirimLog(a);
    expect(l).toHaveLength(3);   // the senior's call, the owner's, the cashier's refused one
    expect(l[2]!.muatan.berlaku_sebelum).toEqual({ Gudang: x });
    await u.click(within(d).getByRole("button", { name: "Tetap kirim isian saya" }));
    const k2 = await screen.findByRole("dialog", { name: KONFIRMASI });
    expect(k2.textContent).toContain("Area ini sudah dihitung oleh Pemilik Contoh");
    await u.click(within(k2).getByRole("button", { name: "Kirim" }));
    await screen.findByText("Hitungan area Gudang terkirim (2 barang). Menunggu persetujuan pemilik.");
    l = kirimLog(a);
    expect(l).toHaveLength(4);
    expect(l[3]!.muatan.berlaku_sebelum).toEqual({ Gudang: y });   // the newly loaded count
    expect(l[3]!.kunci).toBe(l[2]!.kunci);   // a refusal wrote nothing: the intent keeps its key
    expect(l[3]!.muatan.baris).toHaveLength(2);
    await a.masuk(EMAIL.pemilik, "sandi123");
    expect((await a.tinjauOpname(CV, id)).find((r) => r.kode === "PLY-0009")!.qtyHitung).toBe("8.000");
  });

  it("the same refusal: Muat hitungan terbaru refills the sheet with the other user's rows and nothing of the cashier was written", async () => {
    const { a, id, tik, u, konf } = await sampaiKonfirmasi();
    tik();
    await kirimPc(a, EMAIL.pemilik, id, "Gudang", [["HPL-0001", "20"], ["EDG-0022", "2.5"]]);
    await a.masuk(EMAIL.kasir, "sandi123");
    await u.click(within(konf).getByRole("button", { name: "Kirim" }));
    const d = await screen.findByRole("dialog", { name: BENTROK });
    await u.click(within(d).getByRole("button", { name: "Muat hitungan terbaru" }));
    await waitFor(() => expect(nilai(HPL)).toBe("20"));
    expect(nilai(EDGING)).toBe("2,5");
    expect(nilai(PLY)).toBe("");
    expect(screen.queryByRole("dialog")).toBeNull();
    await a.masuk(EMAIL.pemilik, "sandi123");
    expect((await a.tinjauOpname(CV, id)).find((r) => r.kode === "HPL-0001")!.qtyHitung).toBe("20.000");
  });

  it("the accepted count was withdrawn after the pre-check: the dialog says so; Tetap kirim then names no count and states null", async () => {
    const { a, x, id, u, konf } = await sampaiKonfirmasi();
    await a.masuk(EMAIL.pemilik, "sandi123");
    expect((await a.aksiSekali("tarik_tautan_hitung", CV, crypto.randomUUID(), { versi: 1, tautan_hitung_id: x })).ok).toBe(true);
    await a.masuk(EMAIL.kasir, "sandi123");
    await u.click(within(konf).getByRole("button", { name: "Kirim" }));
    const d = await screen.findByRole("dialog", { name: BENTROK });
    expect(d.textContent).toMatch(/Hitungan yang menjadi dasar lembar ini \(oleh Budi Senior, .+\) sudah ditarik pemilik\. Kalau Anda mengirim isian ini, isinya dihitung lagi\./);
    await u.click(within(d).getByRole("button", { name: "Tetap kirim isian saya" }));
    const k2 = await screen.findByRole("dialog", { name: KONFIRMASI });
    expect(k2.textContent).not.toContain("sudah dihitung oleh");
    await u.click(within(k2).getByRole("button", { name: "Kirim" }));
    await screen.findByText(/Hitungan area Gudang terkirim/);
    const l = kirimLog(a);
    expect(l[l.length - 1]!.muatan.berlaku_sebelum).toEqual({ Gudang: null });
    expect(id).toBeTruthy();
  });

  it("Kembali on the database's dialog sends nothing more", async () => {
    const { a, id, tik, u, konf } = await sampaiKonfirmasi();
    tik();
    await kirimPc(a, EMAIL.pemilik, id, "Gudang", [["HPL-0001", "20"]]);
    await a.masuk(EMAIL.kasir, "sandi123");
    await u.click(within(konf).getByRole("button", { name: "Kirim" }));
    await u.click(within(await screen.findByRole("dialog", { name: BENTROK })).getByRole("button", { name: "Kembali" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(kirimLog(a)).toHaveLength(3);
    expect(nilai(PLY)).toBe("8");   // the typing stays
  });

  it("the payload always carries berlaku_sebelum with the one area: null for an empty area, the count's id after a count", async () => {
    const { a, id } = await duniaTik();
    await bukaSebagai(a, EMAIL.kasir, id);
    const u = userEvent.setup();
    await isi(u, HPL, "3");
    await kirimArea(u);
    await screen.findByText(/Hitungan area Gudang terkirim/);
    await u.click(screen.getByRole("button", { name: /^Toko/ }));
    await isi(u, HPL, "2");
    await kirimArea(u);
    await screen.findByText(/Hitungan area Toko terkirim/);
    const l = kirimLog(a);
    expect(l[0]!.muatan.berlaku_sebelum).toEqual({ Gudang: null });
    expect(l[1]!.muatan.berlaku_sebelum).toEqual({ Toko: null });
    // revising Gudang states the send it replaces
    await u.click(screen.getByRole("button", { name: /^Gudang/ }));
    await waitFor(() => expect(nilai(HPL)).toBe("3"));
    await u.clear(screen.getByLabelText(`Jumlah ${HPL}`));
    await isi(u, HPL, "9");
    await kirimArea(u);
    await waitFor(() => expect(kirimLog(a)).toHaveLength(3));
    const idPertama = (await a.hitungPc(CV)).kiriman.find((k) => k.baris.some((r) => r.area === "Gudang" && r.qtyDasar === "3.000"))!.id;
    expect(kirimLog(a)[2]!.muatan.berlaku_sebelum).toEqual({ Gudang: idPertama });
  });

  describe("the fake follows the database's shape rules", () => {
    const siapkan = async () => {
      const d = await duniaTik();
      const hpl = (await satuanDari(d.a, CV, "HPL-0001")).barangId;
      const ply = (await satuanDari(d.a, CV, "PLY-0009")).barangId;
      await d.a.masuk(EMAIL.kasir, "sandi123");
      const kirim = (baris: unknown[], sebelum?: unknown) => d.a.aksiSekali("kirim_hitung_pc", CV, crypto.randomUUID(), { versi: 1, stok_opname_id: d.id, baris, ...(sebelum === undefined ? {} : { berlaku_sebelum: sebelum }) });
      return { ...d, hpl, ply, kirim };
    };
    const U1 = "0c0f0000-0000-4000-8000-0000000000a1";

    it("not an object, a bad value, a missing area, an extra key: MUATAN_TIDAK_VALID with the column; an absent key is no check", async () => {
      const { hpl, ply, kirim } = await siapkan();
      const g = { barang_id: hpl, qty: "1", area: " Gudang " };   // the area is trimmed
      const t = { barang_id: ply, qty: "1", area: "Toko" };
      for (const salah of ["x", null, [], 5]) expect(await kirim([g], salah)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "berlaku_sebelum" } });
      expect(await kirim([g], { Gudang: "bukan-uuid" })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "berlaku_sebelum.Gudang" } });
      expect(await kirim([g], { Gudang: 5 })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "berlaku_sebelum.Gudang" } });
      expect(await kirim([g], {})).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "berlaku_sebelum.Gudang" } });   // a missing area
      expect(await kirim([g, t], { Toko: null })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "berlaku_sebelum.Gudang" } });
      expect(await kirim([g], { Gudang: null, Toko: null })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "berlaku_sebelum.Toko" } });   // an extra key
      expect(await kirim([g], { Gudang: null, " Gudang ": null })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "berlaku_sebelum. Gudang " } });
      expect(await kirim([g], { Gudang: null })).toMatchObject({ ok: true });   // null: no count of the area
      expect(await kirim([g, t], { Gudang: null, Toko: null })).toMatchObject({ ok: false, kode: "TAUTAN_AREA_BENTROK" });   // Gudang has a count by now: the check is after the rows
    });

    it("the check comes after the row checks and names the current count: all null when the area has none now", async () => {
      const { a, id, hpl, kirim } = await siapkan();
      const g = { barang_id: hpl, qty: "1", area: "Gudang" };
      // a wrong row and a wrong claim together: the row answers first
      expect(await kirim([{ ...g, area: "Gudang" }, { barang_id: hpl, qty: "1", area: "Tidak ada" }], { Gudang: U1, "Tidak ada": null })).toMatchObject({ ok: false, kode: "BARIS_HITUNG_AREA_LAIN" });
      // no count, a count claimed: refused with nulls
      expect(await kirim([g], { Gudang: U1 })).toMatchObject({ ok: false, kode: "TAUTAN_AREA_BENTROK", rincian: { area: "Gudang", nama_penghitung: null, tautan_hitung_id: null, dipakai_pada: null } });
      const j = await kirim([g], { Gudang: null });
      expect(j.ok).toBe(true);
      const x = (j.data as { tautan_hitung_id: string }).tautan_hitung_id;
      // a count exists: null claimed, refused with that count
      const r = await kirim([g], { Gudang: null });
      expect(r).toMatchObject({ ok: false, kode: "TAUTAN_AREA_BENTROK", rincian: { area: "Gudang", nama_penghitung: "Sari Kasir", tautan_hitung_id: x } });
      expect((r.rincian as { dipakai_pada: string }).dipakai_pada).toMatch(/^2026-12-07T/);
      // the right claim (upper case ids too) goes through; the effective pick is the review's, so after a withdrawal nothing counts
      expect(await kirim([g], { Gudang: x.toUpperCase() })).toMatchObject({ ok: true });
      await a.masuk(EMAIL.pemilik, "sandi123");
      const tinjau = await a.tinjauOpname(CV, id);
      expect(tinjau.find((q) => q.kode === "HPL-0001")!.qtyHitung).toBe("1.000");
    });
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
