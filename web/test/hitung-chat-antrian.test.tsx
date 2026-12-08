// The count page's chat, review fixes of decisions 277-279 ([rev 3.13 review]): an entry queued behind the question
// "same item twice" is not shown as entered, and comes back after a reload; an answer of the assistant that arrives
// after the list was sent writes nothing. Fake backend only; every name is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bacaSimpanan, kunciSimpanan, pengaturanHitung, tulisSimpanan } from "../src/data/hitung.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { KODE_HITUNG_PALSU } from "../src/data/palsu-hitung.ts";
import { Hitung } from "../src/hal/Hitung.tsx";
import { SEKARANG } from "./bantu.ts";

const ALAMAT = `/hitung#k=${KODE_HITUNG_PALSU}`;
const HPL = "HPL Putih Doff 0,8mm";
const EDG = "Edging PVC Putih 22 mm";

beforeEach(() => {
  pengaturanHitung.jeda = [1, 1, 1];
  pengaturanHitung.acak = () => 0;
});
afterEach(() => vi.restoreAllMocks());

const halaman = (a = new AdapterPalsu({ sekarang: () => SEKARANG })) => ({ a, ...render(<MemoryRouter initialEntries={[ALAMAT]}><Hitung adapter={a} /></MemoryRouter>) });
const user = () => userEvent.setup();
async function keChat(u: ReturnType<typeof userEvent.setup>) {
  await u.click(await screen.findByRole("button", { name: "Chat" }));
}
async function tulis(u: ReturnType<typeof userEvent.setup>, teks: string) {
  await u.type(screen.getByRole("textbox", { name: "Pesan hitung" }), teks.replaceAll("\n", "{Enter}"));
  await u.click(screen.getByRole("button", { name: "Kirim pesan" }));
}
const teksIsian = () => Object.fromEntries(bacaSimpanan(KODE_HITUNG_PALSU).isian.map((x) => [`${x.area}|${x.nama}`, x.teks]));
const kotakBaca = (teks: string) => screen.getByText(teks, { exact: false }).closest("div")!;

describe("an entry queued behind the question 'same item twice'", () => {
  const siapkan = async (u: ReturnType<typeof userEvent.setup>, a?: AdapterPalsu) => {
    const h = halaman(a);
    await keChat(u);
    await tulis(u, "toko\nHPL-0001 2");
    await screen.findByText(`HPL-0001 ${HPL} · Toko · 2 lembar`);
    await tulis(u, "HPL-0001 3, EDG-0022 1");
    await screen.findByRole("region", { name: "Tulisan ganda" });
    return h;
  };
  it("is shown as waiting (grey, 'menunggu'), not as entered, until it is in the list", async () => {
    const u = user();
    await siapkan(u);
    const edg = kotakBaca(`EDG-0022 ${EDG} · Toko · 1 meter`);
    expect(edg.textContent).toContain("menunggu");
    expect(edg.className).not.toContain("bg-green");
    expect(teksIsian()).toEqual({ [`Toko|${HPL}`]: "2" });
    await u.click(screen.getByRole("button", { name: "Tambah" }));
    await waitFor(() => expect(teksIsian()).toEqual({ [`Toko|${HPL}`]: "5", [`Toko|${EDG}`]: "1" }));
    const sesudah = kotakBaca(`EDG-0022 ${EDG} · Toko · 1 meter`);
    expect(sesudah.className).toContain("bg-green");
    expect(sesudah.textContent).not.toContain("menunggu");
  });
  it("is not lost by a reload: the question comes back and the entry goes in once it is answered", async () => {
    const u = user();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const { unmount } = await siapkan(u, a);
    unmount();
    halaman(a);
    expect(await screen.findByRole("region", { name: "Tulisan ganda" })).toBeTruthy();
    expect(screen.getByText("HPL-0001 sudah ditulis di Toko (2). Tambah jadi 5, atau ganti jadi 3?")).toBeTruthy();
    expect(teksIsian()).toEqual({ [`Toko|${HPL}`]: "2" });
    await u.click(screen.getByRole("button", { name: "Tambah" }));
    await waitFor(() => expect(teksIsian()).toEqual({ [`Toko|${HPL}`]: "5", [`Toko|${EDG}`]: "1" }));
    // answered once: the next reload asks nothing
    expect(screen.queryByRole("region", { name: "Tulisan ganda" })).toBeNull();
  });
  it("an entry with no question in front of it is in the list at once, green", async () => {
    const u = user();
    halaman();
    await keChat(u);
    await tulis(u, "toko\nHPL-0001 2, EDG-0022 1");
    const edg = await screen.findByText(`EDG-0022 ${EDG} · Toko · 1 meter`);
    expect(edg.className).toContain("bg-green");
    expect(teksIsian()).toEqual({ [`Toko|${HPL}`]: "2", [`Toko|${EDG}`]: "1" });
  });
});

describe("an answer of the assistant after the list was sent", () => {
  it("is dropped: the cleared list is not written back to storage", async () => {
    const u = user();
    const { a } = halaman();
    let selesai!: (h: Awaited<ReturnType<AdapterPalsu["bacaBarisHitung"]>>) => void;
    vi.spyOn(a, "bacaBarisHitung").mockImplementation(() => new Promise((r) => { selesai = r; }));
    await keChat(u);
    await tulis(u, "gudang\nHPL-0001 5\nsepuluh hpl putih");
    await screen.findByText("Asisten sedang membaca…");
    await u.click(screen.getByRole("button", { name: "Daftar" }));
    await u.click(screen.getByRole("button", { name: /Periksa dan kirim/ }));
    await screen.findByRole("heading", { name: "Periksa hitungan" });
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(localStorage.getItem(kunciSimpanan(KODE_HITUNG_PALSU))).toBeNull();
    // the answer arrives late
    selesai({ ok: true, hasil: [{ baris: 1, usulan: [{ kode: "HPL-0001", area: null, qty: "10" }], pertanyaan: null }] });
    await new Promise((r) => setTimeout(r, 30));
    expect(localStorage.getItem(kunciSimpanan(KODE_HITUNG_PALSU))).toBeNull();
  });
  it("a late refusal of the assistant is dropped the same way", async () => {
    const u = user();
    const { a } = halaman();
    let tolak!: (e: Error) => void;
    vi.spyOn(a, "bacaBarisHitung").mockImplementation(() => new Promise((_r, t) => { tolak = t; }));
    await keChat(u);
    await tulis(u, "gudang\nHPL-0001 5\nsepuluh hpl putih");
    await screen.findByText("Asisten sedang membaca…");
    await u.click(screen.getByRole("button", { name: "Daftar" }));
    await u.click(screen.getByRole("button", { name: /Periksa dan kirim/ }));
    await u.click(await screen.findByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    tolak(new Error("jaringan"));
    await new Promise((r) => setTimeout(r, 30));
    expect(localStorage.getItem(kunciSimpanan(KODE_HITUNG_PALSU))).toBeNull();
  });
});

describe("a code with a size in it that is also read as code + quantity (decision 277, [rev 3.13 review])", () => {
  const barangUji = (n: string, kode: string, nama: string) => ({ barang_id: `uji-${n}`, kode, nama, kategori: "uji", pecahan_boleh: false,
    satuan: [{ satuan_jual_id: `uji-s-${n}`, satuan: "lembar", isi: 1 }] });
  const dengan = () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const asli = a.bukaTautanHitung.bind(a);
    vi.spyOn(a, "bukaTautanHitung").mockImplementation(async (k, p) => {
      const h = await asli(k, p);
      return { ...h, barang: [...(h.barang ?? []), barangUji("4", "UJI 4", "Papan Empat"), barangUji("48", "UJI 4X8", "Papan Empat Delapan")] };
    });
    return a;
  };
  it("asks with two buttons and puts nothing in the list; the quantity button enters the shorter code with the number", async () => {
    const u = user();
    halaman(dengan());
    await keChat(u);
    await tulis(u, "toko\nUJI 4X8");
    const tanya = await screen.findByRole("group", { name: "UJI 4X8 yang mana?" });
    expect(within(tanya).getAllByRole("button").map((x) => x.textContent)).toEqual(["UJI 4 jumlah 8Papan Empat", "UJI 4X8 (jumlah belum ditulis)Papan Empat Delapan"]);
    expect(teksIsian()).toEqual({});
    await u.click(within(tanya).getByRole("button", { name: /^UJI 4 jumlah 8/ }));
    await waitFor(() => expect(teksIsian()).toEqual({ "Toko|Papan Empat": "8" }));
  });
  it("the no-quantity button leaves the list as it is and says what is missing", async () => {
    const u = user();
    halaman(dengan());
    await keChat(u);
    await tulis(u, "toko\nUJI 4X8");
    const tanya = await screen.findByRole("group", { name: "UJI 4X8 yang mana?" });
    await u.click(within(tanya).getByRole("button", { name: /^UJI 4X8 \(jumlah belum ditulis\)/ }));
    expect(await screen.findByText("Jumlah belum ditulis untuk UJI 4X8")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "UJI 4X8 yang mana?" })).toBeNull();
    expect(teksIsian()).toEqual({});
  });
});

describe("tapping an older code question while 'same item twice' is open ([rev 3.13 review])", () => {
  const barangUji = (n: string, kode: string, nama: string) => ({ barang_id: `uji-${n}`, kode, nama, kategori: "uji", pecahan_boleh: false,
    satuan: [{ satuan_jual_id: `uji-s-${n}`, satuan: "lembar", isi: 1 }] });
  const siapkan = async (u: ReturnType<typeof userEvent.setup>) => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const asli = a.bukaTautanHitung.bind(a);
    vi.spyOn(a, "bukaTautanHitung").mockImplementation(async (k, p) => {
      const h = await asli(k, p);
      return { ...h, barang: [...(h.barang ?? []), barangUji("4", "UJI 4", "Papan Empat"), barangUji("48", "UJI 4X8", "Papan Empat Delapan")] };
    });
    halaman(a);
    await keChat(u);
    await tulis(u, "toko\nUJI 4 2, HPL-0001 2");
    await tulis(u, "UJI 4X8");
    await screen.findByRole("group", { name: "UJI 4X8 yang mana?" });
    await tulis(u, "HPL-0001 3, EDG-0022 1");
    await screen.findByRole("region", { name: "Tulisan ganda" });
  };
  const tombolKirim = () => screen.getByRole("button", { name: /Periksa dan kirim/ }) as HTMLButtonElement;
  it("the tap changes nothing while the question is open: the question and the queued entries stay", async () => {
    const u = user();
    await siapkan(u);
    const tanyaGanda = screen.getByRole("region", { name: "Tulisan ganda" }).textContent;
    await u.click(within(screen.getByRole("group", { name: "UJI 4X8 yang mana?" })).getByRole("button", { name: /^UJI 4 jumlah 8/ }));
    expect(screen.getByRole("region", { name: "Tulisan ganda" }).textContent).toBe(tanyaGanda);
    expect(screen.getByRole("group", { name: "UJI 4X8 yang mana?" })).toBeTruthy();
    // after the answer, the queued entry is in the list, and the older question can be answered
    await u.click(screen.getByRole("button", { name: "Tambah" }));
    await waitFor(() => expect(teksIsian()).toEqual({ [`Toko|${HPL}`]: "5", [`Toko|${EDG}`]: "1", "Toko|Papan Empat": "2" }));
    await u.click(within(screen.getByRole("group", { name: "UJI 4X8 yang mana?" })).getByRole("button", { name: /^UJI 4 jumlah 8/ }));
    await waitFor(() => expect(screen.getByRole("region", { name: "Tulisan ganda" })).toBeTruthy());
    expect(screen.getByText("UJI 4 sudah ditulis di Toko (2). Tambah jadi 10, atau ganti jadi 8?")).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Tambah" }));
    await waitFor(() => expect(teksIsian()).toEqual({ [`Toko|${HPL}`]: "5", [`Toko|${EDG}`]: "1", "Toko|Papan Empat": "10" }));
  });
  it("Kirim stays disabled while any entry is grey 'menunggu', and opens when none is", async () => {
    const u = user();
    await siapkan(u);
    await u.click(screen.getByRole("button", { name: "Daftar" }));
    expect(tombolKirim().disabled).toBe(true);
    await u.click(screen.getByRole("button", { name: "Chat" }));
    await u.click(screen.getByRole("button", { name: "Tambah" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Tulisan ganda" })).toBeNull());
    await u.click(screen.getByRole("button", { name: "Daftar" }));
    expect(tombolKirim().disabled).toBe(false);
  });
  it("Kirim is also disabled by an entry that waits with no question open (belt and braces)", async () => {
    const u = user();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const { unmount } = halaman(a);
    await keChat(u);
    await tulis(u, "toko\nHPL-0001 2");
    await screen.findByText(`HPL-0001 ${HPL} · Toko · 2 lembar`);
    unmount();
    // an entry of an item that is not on the link stays "menunggu": nothing can ever put it in the list
    const s = bacaSimpanan(KODE_HITUNG_PALSU);
    tulisSimpanan(KODE_HITUNG_PALSU, { ...s, obrolan: [...(s.obrolan ?? []), { id: "uji-p", teks: "UJI 9 1", pada: "2027-01-03T01:00:00.000Z", rakAkhir: "Toko",
      laporan: [{ j: "baca", id: "uji-l", teks: "UJI 9 Papan Sembilan · Toko · 1 lembar", ket: "menunggu",
        entri: { barang_id: "uji-tidak-ada", kode: "UJI 9", area: "Toko", qty: "1", satuan_jual_id: "uji-s-tidak-ada" } }] }] });
    halaman(a);
    await screen.findByRole("button", { name: "Chat" });
    expect(screen.queryByRole("region", { name: "Tulisan ganda" })).toBeNull();
    expect(tombolKirim().disabled).toBe(true);
  });
});
