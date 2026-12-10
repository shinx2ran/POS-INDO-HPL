// Hitung stok: counting on the PC (4.9 kirim_hitung_pc, decision 291) on the fake backend. Who sees the menu entry and the page, the
// draft kept per user, the quantity rule, the exact payload of one hand-checked example, the replace warning, an unknown outcome
// sent again under the same key, a refusal, "Kiriman saya", the owner's "Diketik di PC", and that no stock or cost ever reaches the
// page (the count is blind). Every name and number is invented.
import { PESAN_KODE } from "@pos/kontrak";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { drafDariKiriman, qtyDasarKeTeks, susunBarisPc } from "../src/data/hitung-pc.ts";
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
    expect(d.textContent).not.toContain("sudah pernah Anda kirim");
    await u.click(within(d).getByRole("button", { name: "Kirim" }));
    await screen.findByText("Hitungan area Gudang terkirim (2 barang). Menunggu persetujuan pemilik.");
    expect(aksiLog(a)).toHaveLength(1);
    // the list is in the item list's order (category, then code): Edging before HPL; qty as the database reads it (a dot); the note trimmed
    expect(aksiLog(a)[0]!.muatan).toEqual({
      versi: 1, stok_opname_id: id,
      baris: [{ barang_id: edg.barangId, qty: "2.5", area: "Gudang", catatan: "sisa roll" }, { barang_id: hpl.barangId, qty: "12", area: "Gudang" }],
    });
  });

  it("a second send of the same area warns that it replaces the first; the review keeps only the newer one", async () => {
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
    expect(d.textContent).toMatch(/Area ini sudah pernah Anda kirim \(\d\d \w{3} 2026 \d\d:\d\d\)\. Kiriman baru menggantikan kiriman lama untuk area ini\./);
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
    const kirimanSaya = screen.getByRole("region", { name: "Kiriman saya" });
    expect(within(kirimanSaya).getAllByRole("group", { hidden: true }).length + kirimanSaya.querySelectorAll("details").length).toBeGreaterThan(0);
    expect(kirimanSaya.querySelectorAll("details")).toHaveLength(1);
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

describe("Kiriman saya and the owner's view", () => {
  it("lists the user's own sends with area, time and rows; opens read-only", async () => {
    const { a } = await lembar();
    const u = userEvent.setup();
    await isi(u, HPL, "12");
    await isi(u, EDGING, "2,5");
    await kirimArea(u);
    await screen.findByText(/Hitungan area Gudang terkirim/);
    const r = await screen.findByRole("region", { name: "Kiriman saya" });
    await waitFor(() => expect(r.querySelectorAll("details")).toHaveLength(1));
    const d = r.querySelector("details")!;
    expect(d.textContent).toContain("Gudang");
    expect(d.textContent).toContain("2 barang");
    const tabel = within(r).getByRole("table", { hidden: true });
    expect(tabel.textContent).toContain(HPL);
    expect(tabel.textContent).toContain("2,5 meter");
    expect(within(r).queryAllByRole("textbox")).toHaveLength(0);
    // another user does not see it
    cleanup();
    await a.masuk(EMAIL.senior, "sandi123");
    await siap(EMAIL.senior, "/opname/hitung", a);
    const r2 = await screen.findByRole("region", { name: "Kiriman saya" });
    expect(r2.querySelectorAll("details")).toHaveLength(0);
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

describe("the review rules of 10 Dec (own replace only, 100 sends, 80-character note)", () => {
  it("a non-owner cannot replace someone else's count of an area: the plain message shows and the draft stays", async () => {
    const { a, id } = await lembar(EMAIL.senior);
    const u = userEvent.setup();
    await isi(u, HPL, "12");
    await kirimArea(u);
    await screen.findByText(/Hitungan area Gudang terkirim/);
    cleanup();
    await a.masuk(EMAIL.kasir, "sandi123");
    await siap(EMAIL.kasir, `/opname/hitung?opname=${id}`, a);
    await screen.findByRole("region", { name: "Lembar hitung" });
    await isi(u, HPL, "5");
    await kirimArea(u);
    expect(await screen.findByText(/Area Gudang sudah dihitung oleh .+\. Minta pemilik menarik hitungan itu dulu bila ingin menghitung ulang\./)).toBeTruthy();
    expect((screen.getByLabelText(`Jumlah ${HPL}`) as HTMLInputElement).value).toBe("5");
    expect(Object.keys(localStorage).filter((k) => k.startsWith("pos:hitungpc:"))).toHaveLength(1);
    // the owner may replace anyone's
    await a.masuk(EMAIL.pemilik, "sandi123");
    const hpl = await satuanDari(a, CV, "HPL-0001");
    expect(await a.aksiSekali("kirim_hitung_pc", CV, crypto.randomUUID(), { versi: 1, stok_opname_id: id, baris: [{ barang_id: hpl.barangId, qty: "9", area: "Gudang" }] })).toMatchObject({ ok: true });
  });

  it("the 101st PC send of a count is refused with the link-cap code", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const id = await mulaiOpname(a);
    const hpl = await satuanDari(a, CV, "HPL-0001");
    const muatan = { versi: 1, stok_opname_id: id, baris: [{ barang_id: hpl.barangId, qty: "1", area: "Gudang" }] };
    for (let i = 0; i < 100; i++) expect((await a.aksiSekali("kirim_hitung_pc", CV, crypto.randomUUID(), muatan)).ok).toBe(true);
    expect(await a.aksiSekali("kirim_hitung_pc", CV, crypto.randomUUID(), muatan)).toMatchObject({ ok: false, kode: "TAUTAN_TERLALU_BANYAK" });
  });

  it("the note box takes at most 80 characters", async () => {
    await lembar();
    expect((await screen.findByLabelText(`Catatan ${HPL}`) as HTMLInputElement).maxLength).toBe(80);
  });
});

describe("the sheet starts from the user's own latest send of the area", () => {
  const NOTA = "Isian diambil dari kiriman terakhir Anda untuk area ini. Ubah yang perlu, lalu kirim lagi.";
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
    const r = await screen.findByRole("region", { name: "Kiriman saya" });
    await waitFor(() => expect(within(r).getAllByRole("table", { hidden: true })[0]!.querySelectorAll("tbody tr")).toHaveLength(3));
    const tabel = within(r).getAllByRole("table", { hidden: true })[0]!;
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
