// The count page's chat (4.9, decisions 277-279): the device reads lines into the same typed list, read-back lines,
// the question for the same item twice in one rack, the assistant's proposals as cards, history kept with the list.
// Fake backend only (the assistant's stand-in reads number words and item names); every name is invented.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GalatTransport } from "../src/data/adapter.ts";
import { bacaSimpanan, kunciSimpanan, pengaturanHitung, type MasukanKirimTautan } from "../src/data/hitung.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { KODE_HITUNG_PALSU } from "../src/data/palsu-hitung.ts";
import { Hitung } from "../src/hal/Hitung.tsx";
import { SEKARANG } from "./bantu.ts";

const ALAMAT = `/hitung#k=${KODE_HITUNG_PALSU}`;
const HPL = "HPL Putih Doff 0,8mm";
const EDG = "Edging PVC Putih 22 mm";

beforeEach(() => {
  // the phone's clock is the server's: the list takes no typing on a clock that is more than 2 minutes wrong
  vi.useFakeTimers({ toFake: ["Date"], now: SEKARANG });
  pengaturanHitung.jeda = [1, 1, 1];
  pengaturanHitung.acak = () => 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function halaman(a = new AdapterPalsu({ sekarang: () => SEKARANG })) {
  const r = render(<MemoryRouter initialEntries={[ALAMAT]}><Hitung adapter={a} /></MemoryRouter>);
  return { a, ...r };
}
const user = () => userEvent.setup();
async function keChat(u: ReturnType<typeof userEvent.setup>) {
  await u.click(await screen.findByRole("button", { name: "Chat" }));
  return screen.getByRole("region", { name: "Chat hitung" });
}
async function tulis(u: ReturnType<typeof userEvent.setup>, teks: string) {
  const kotak = screen.getByRole("textbox", { name: "Pesan hitung" });
  await u.type(kotak, teks.replaceAll("\n", "{Enter}"));
  await u.click(screen.getByRole("button", { name: "Kirim pesan" }));
}
const dikirim = (a: AdapterPalsu) => {
  const panggilan: MasukanKirimTautan[] = [];
  const asli = a.kirimTautanHitung.bind(a);
  vi.spyOn(a, "kirimTautanHitung").mockImplementation(async (m) => {
    panggilan.push(structuredClone(m));
    return asli(m);
  });
  return panggilan;
};
const simpananIni = () => bacaSimpanan(KODE_HITUNG_PALSU);
const teksIsian = () => Object.fromEntries(simpananIni().isian.map((x) => [`${x.area}|${x.nama}`, x.teks]));

describe("the chat panel and the list view", () => {
  it("opens on the list; 'Chat' shows the panel (a box and 'Kirim pesan'); 'Daftar' goes back", async () => {
    const u = user();
    halaman();
    expect(await screen.findByLabelText(`Jumlah ${HPL}`)).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Chat hitung" })).toBeNull();
    expect(screen.getByRole("button", { name: "Daftar" }).getAttribute("aria-pressed")).toBe("true");
    const panel = await keChat(u);
    expect(within(panel).getByRole("textbox", { name: "Pesan hitung" })).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "Kirim pesan" })).toBeTruthy();
    expect(screen.queryByLabelText(`Jumlah ${HPL}`)).toBeNull();
    await u.click(screen.getByRole("button", { name: "Daftar" }));
    expect(await screen.findByLabelText(`Jumlah ${HPL}`)).toBeTruthy();
  });
});

describe("what the device reads (decision 277)", () => {
  it("a rack, then entries: read back at once, in the same typed list per item and area, nothing sent", async () => {
    const u = user();
    const { a } = halaman();
    const kirim = dikirim(a);
    await keChat(u);
    await tulis(u, "gudang\nHPL-0001 5, EDG-0022 2,5");
    expect(await screen.findByText(`HPL-0001 ${HPL} · Gudang · 5 lembar`)).toBeTruthy();
    expect(screen.getByText(`EDG-0022 ${EDG} · Gudang · 2,5 meter`)).toBeTruthy();
    expect(screen.getByText("Rak sekarang:", { exact: false }).textContent).toContain("Gudang");
    expect(teksIsian()).toEqual({ [`Gudang|${HPL}`]: "5", [`Gudang|${EDG}`]: "2,5" });
    expect(kirim).toHaveLength(0);
    // the list view shows the same numbers
    await u.click(screen.getByRole("button", { name: "Daftar" }));
    expect((await screen.findByLabelText(`Jumlah ${HPL}`) as HTMLInputElement).value).toBe("5");
    expect((screen.getByLabelText(`Jumlah ${EDG}`) as HTMLInputElement).value).toBe("2,5");
  });

  it("a rack named again changes where the next entries go; the same item in another rack is a separate entry", async () => {
    const u = user();
    const { a } = halaman();
    const kirim = dikirim(a);
    await keChat(u);
    await tulis(u, "gudang\nHPL-0001 5\nToko\nHPL-0001 7");
    await screen.findByText(`HPL-0001 ${HPL} · Toko · 7 lembar`);
    expect(teksIsian()).toEqual({ [`Gudang|${HPL}`]: "5", [`Toko|${HPL}`]: "7" });
    expect(screen.queryByRole("region", { name: "Tulisan ganda" })).toBeNull();
    // Kirim: one row per item and area, as before
    await u.click(screen.getByRole("button", { name: "Daftar" }));
    await u.click(await screen.findByRole("button", { name: /Periksa dan kirim/ }));
    await u.click(await screen.findByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(kirim).toHaveLength(1);
    expect(kirim[0]!.baris.map((r) => `${r.area}|${r.qty}`).sort()).toEqual(["Gudang|5", "Toko|7"]);
    // a confirmed send clears the list and the chat history
    expect(localStorage.getItem(kunciSimpanan(KODE_HITUNG_PALSU))).toBeNull();
  });

  it("an entry before any rack is 'belum terbaca' and goes to the assistant; the list stays empty", async () => {
    const u = user();
    const { a } = halaman();
    await keChat(u);
    await tulis(u, "HPL-0001 5");
    await screen.findByText("belum terbaca");
    expect(a.hitung.barisAsisten).toEqual([["HPL-0001 5"]]);
    expect(simpananIni().isian).toEqual([]);
  });

  it("a quantity the page's reader refuses is not read, shows the reader's text and is NOT sent to the assistant", async () => {
    const u = user();
    const { a } = halaman();
    await keChat(u);
    await tulis(u, "gudang\nHPL-0001 1.000");
    expect(await screen.findByText(/Tulis tanpa titik ribuan/)).toBeTruthy();
    expect(screen.getByText("belum terbaca")).toBeTruthy();
    expect(a.hitung.barisAsisten).toEqual([]);
    expect(simpananIni().isian).toEqual([]);
  });

  it("a code that fits two items by its end: the device asks (no assistant), and the picked one is added", async () => {
    const u = user();
    const { a } = halaman();
    await keChat(u);
    await tulis(u, "toko\n0001 4");
    const tanya = await screen.findByRole("group", { name: "0001 yang mana?" });
    expect(within(tanya).getAllByRole("button").map((b) => b.textContent)).toEqual(expect.arrayContaining([expect.stringContaining("HPL-0001"), expect.stringContaining("LEM-0001")]));
    expect(a.hitung.barisAsisten).toEqual([]);
    expect(simpananIni().isian).toEqual([]);
    await u.click(within(tanya).getByRole("button", { name: /LEM-0001/ }));
    await screen.findByText("LEM-0001 Lem Kuning 1 kg · Toko · 4 kaleng");
    expect(teksIsian()).toEqual({ "Toko|Lem Kuning 1 kg": "4" });
  });

  it("a rack name that fits two areas once spaces, dashes and dots are ignored: the device asks which, then reads the rest", async () => {
    const u = user();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const asli = a.bukaTautanHitung.bind(a);
    vi.spyOn(a, "bukaTautanHitung").mockImplementation(async (k, p) => {
      const h = await asli(k, p);
      if (h.jawaban.data) h.jawaban.data.tautan.area = ["Rak A-2", "Rak A.2", "Gudang"];
      return h;
    });
    halaman(a);
    await keChat(u);
    await tulis(u, "RAK a 2\nHPL-0001 5");
    const tanya = await screen.findByRole("group", { name: "Rak yang mana?" });
    expect(simpananIni().isian).toEqual([]);
    expect(screen.getByRole("button", { name: "Kirim pesan" }).hasAttribute("disabled")).toBe(true);
    await u.click(within(tanya).getByRole("button", { name: "Rak A.2" }));
    await screen.findByText(`HPL-0001 ${HPL} · Rak A.2 · 5 lembar`);
    expect(teksIsian()).toEqual({ [`Rak A.2|${HPL}`]: "5" });
    expect(screen.queryByRole("group", { name: "Rak yang mana?" })).toBeNull();
    // a bare "a2" is never a rack
    await tulis(u, "a2");
    await screen.findByText("belum terbaca");
  });
});

describe("decision 279: the same item twice in one rack", () => {
  const rak = async (u: ReturnType<typeof userEvent.setup>, teks: string) => {
    await tulis(u, teks);
  };
  it("asks with the owner's words and changes nothing until chosen; Tambah sums exactly", async () => {
    const u = user();
    halaman();
    await keChat(u);
    await rak(u, "gudang\nHPL-0001 5");
    await screen.findByText(`HPL-0001 ${HPL} · Gudang · 5 lembar`);
    await rak(u, "HPL-0001 3");
    expect(await screen.findByText("HPL-0001 sudah ditulis di Gudang (5). Tambah jadi 8, atau ganti jadi 3?")).toBeTruthy();
    expect(teksIsian()).toEqual({ [`Gudang|${HPL}`]: "5" });
    const q = screen.getByRole("region", { name: "Tulisan ganda" });
    expect(within(q).getAllByRole("button").map((b) => b.textContent)).toEqual(["Tambah", "Ganti", "Batal"]);
    await u.click(within(q).getByRole("button", { name: "Tambah" }));
    expect(teksIsian()).toEqual({ [`Gudang|${HPL}`]: "8" });
    expect(screen.queryByRole("region", { name: "Tulisan ganda" })).toBeNull();
    expect(await screen.findByText(/ditambahkan/)).toBeTruthy();
  });

  it("Ganti puts the new quantity; Batal keeps the old one", async () => {
    const u = user();
    halaman();
    await keChat(u);
    await rak(u, "gudang\nHPL-0001 5");
    await rak(u, "HPL-0001 3");
    await u.click(within(await screen.findByRole("region", { name: "Tulisan ganda" })).getByRole("button", { name: "Ganti" }));
    expect(teksIsian()).toEqual({ [`Gudang|${HPL}`]: "3" });
    await rak(u, "HPL-0001 9");
    await u.click(within(await screen.findByRole("region", { name: "Tulisan ganda" })).getByRole("button", { name: "Batal" }));
    expect(teksIsian()).toEqual({ [`Gudang|${HPL}`]: "3" });
    expect(await screen.findByText(/dibatalkan/)).toBeTruthy();
  });

  it("sums decimals exactly, never in floating point (0,1 + 0,2 = 0,3)", async () => {
    const u = user();
    halaman();
    await keChat(u);
    await rak(u, "gudang\nEDG-0022 0,1");
    await rak(u, "EDG-0022 0,2");
    expect(await screen.findByText("EDG-0022 sudah ditulis di Gudang (0,1). Tambah jadi 0,3, atau ganti jadi 0,2?")).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Tambah" }));
    expect(teksIsian()).toEqual({ [`Gudang|${EDG}`]: "0,3" });
  });

  it("a quantity typed in the list counts as already written", async () => {
    const u = user();
    halaman();
    await u.type(await screen.findByLabelText(`Jumlah ${HPL}`), "4");     // the list's active area is Gudang
    await keChat(u);
    await rak(u, "gudang\nHPL-0001 6");
    expect(await screen.findByText("HPL-0001 sudah ditulis di Gudang (4). Tambah jadi 10, atau ganti jadi 6?")).toBeTruthy();
  });

  it("two entries for one item in one message ask once, after the first is in; the rest of the message waits", async () => {
    const u = user();
    halaman();
    await keChat(u);
    await rak(u, "toko\nHPL-0001 2, EDG-0022 1, HPL-0001 3");
    expect(await screen.findByText("HPL-0001 sudah ditulis di Toko (2). Tambah jadi 5, atau ganti jadi 3?")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Kirim pesan" }).hasAttribute("disabled")).toBe(true);
    await u.click(screen.getByRole("button", { name: "Tambah" }));
    expect(teksIsian()).toEqual({ [`Toko|${HPL}`]: "5", [`Toko|${EDG}`]: "1" });
  });

  it("with the question open, the page cannot be sent", async () => {
    const u = user();
    halaman();
    await keChat(u);
    await rak(u, "toko\nHPL-0001 2");
    await rak(u, "HPL-0001 3");
    await screen.findByRole("region", { name: "Tulisan ganda" });
    expect(screen.getByRole("button", { name: /Periksa dan kirim/ }).hasAttribute("disabled")).toBe(true);
  });
});

describe("the count assistant (decision 278)", () => {
  it("one call per message with only its unread lines; a proposal is a card that changes nothing until 'Pakai'", async () => {
    const u = user();
    const { a } = halaman();
    await keChat(u);
    await tulis(u, "gudang\nHPL-0001 5\nsepuluh hpl putih\nEDG-0022 2");
    const kartu = await screen.findByRole("group", { name: "Usulan HPL-0001" });
    expect(within(kartu).getByText(`HPL-0001 ${HPL} · Gudang · 10 lembar`)).toBeTruthy();
    // the proposal names no rack: the rack in effect on that line is used
    expect(a.hitung.barisAsisten).toEqual([["sepuluh hpl putih"]]);
    expect(teksIsian()).toEqual({ [`Gudang|${HPL}`]: "5", [`Gudang|${EDG}`]: "2" });
    await u.click(within(kartu).getByRole("button", { name: "Pakai" }));
    // the item already has 5 in Gudang: decision 279 applies to an accepted proposal too
    expect(await screen.findByText("HPL-0001 sudah ditulis di Gudang (5). Tambah jadi 15, atau ganti jadi 10?")).toBeTruthy();
    expect(teksIsian()).toEqual({ [`Gudang|${HPL}`]: "5", [`Gudang|${EDG}`]: "2" });
    await u.click(screen.getByRole("button", { name: "Ganti" }));
    expect(teksIsian()[`Gudang|${HPL}`]).toBe("10");
    expect(await screen.findByText(`HPL-0001 ${HPL} · Gudang · 10 lembar · dipakai`)).toBeTruthy();
  });

  it("'Abaikan' drops a proposal without touching the list", async () => {
    const u = user();
    halaman();
    await keChat(u);
    await tulis(u, "toko\nlima engsel");
    const kartu = await screen.findByRole("group", { name: "Usulan ENG-0001" });
    await u.click(within(kartu).getByRole("button", { name: "Abaikan" }));
    expect(screen.queryByRole("button", { name: "Pakai" })).toBeNull();
    expect(simpananIni().isian).toEqual([]);
  });

  it("a proposal with no rack in effect asks for the rack by buttons", async () => {
    const u = user();
    halaman();
    await keChat(u);
    await tulis(u, "lima engsel");
    const kartu = await screen.findByRole("group", { name: "Usulan ENG-0001" });
    expect(within(kartu).queryByRole("button", { name: "Pakai" })).toBeNull();
    await u.click(within(kartu).getByRole("button", { name: "Pakai di Toko" }));
    await screen.findByText(/dipakai/);
    expect(teksIsian()).toEqual({ "Toko|Engsel Sendok Slow Motion": "5" });
  });

  it("a question has one button per candidate; tapping one takes the line's one number as the quantity", async () => {
    const u = user();
    halaman();
    await keChat(u);
    await tulis(u, "gudang\nputih 6");
    const tanya = await screen.findByRole("group", { name: "Pertanyaan asisten" });
    expect(within(tanya).getAllByRole("button").map((b) => b.textContent)).toEqual([expect.stringContaining("HPL-0001"), expect.stringContaining("EDG-0022")]);
    expect(simpananIni().isian).toEqual([]);
    await u.click(within(tanya).getByRole("button", { name: /EDG-0022/ }));
    expect(await screen.findByText(`EDG-0022 ${EDG} · Gudang · 6 meter · dipakai`)).toBeTruthy();
    expect(teksIsian()).toEqual({ [`Gudang|${EDG}`]: "6" });
  });

  it("a question with no number in the line fills the box with the chosen code instead", async () => {
    const u = user();
    halaman();
    await keChat(u);
    await tulis(u, "gudang\nyang putih itu");
    const tanya = await screen.findByRole("group", { name: "Pertanyaan asisten" });
    await u.click(within(tanya).getByRole("button", { name: /HPL-0001/ }));
    expect((screen.getByRole("textbox", { name: "Pesan hitung" }) as HTMLTextAreaElement).value).toBe("HPL-0001 ");
    expect(simpananIni().isian).toEqual([]);
  });

  it.each([
    ["the call throws", (a: AdapterPalsu) => vi.spyOn(a, "bacaBarisHitung").mockRejectedValue(new GalatTransport("x", "unavailable", null))],
    ["the assistant is not set up", (a: AdapterPalsu) => { a.hitung.asistenAktif = false; }],
  ])("%s: the line stays 'belum terbaca' with the hint to retype", async (_n, atur) => {
    const u = user();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    atur(a);
    halaman(a);
    await keChat(u);
    await tulis(u, "toko\nlima engsel");
    expect(await screen.findByText(/Tulis ulang seperti: HPL-0012 5/)).toBeTruthy();
    expect(screen.getByText("belum terbaca")).toBeTruthy();
    expect(simpananIni().isian).toEqual([]);
  });

  it("an answer with a code or area the page does not have is not shown", async () => {
    const u = user();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    vi.spyOn(a, "bacaBarisHitung").mockResolvedValue({ ok: true, hasil: [{ baris: 1, usulan: [
      { kode: "ZZZ-9", area: "Toko", qty: "5" }, { kode: "HPL-0001", area: "Rak Hantu", qty: "5" }, { kode: "HPL-0001", area: "Toko", qty: "2,5" }], pertanyaan: null }] });
    halaman(a);
    await keChat(u);
    await tulis(u, "toko\nnggak jelas");
    await screen.findByText("belum terbaca");
    await waitFor(() => expect(screen.getByText(/Tulis ulang seperti/)).toBeTruthy());
    expect(screen.queryByRole("group", { name: /Usulan/ })).toBeNull();
  });
});

describe("the history", () => {
  it("is kept with the typed list and read again after a reload; a call in flight does not survive it", async () => {
    const u = user();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const { unmount } = halaman(a);
    await keChat(u);
    await tulis(u, "gudang\nHPL-0001 5");
    await screen.findByText(`HPL-0001 ${HPL} · Gudang · 5 lembar`);
    expect(simpananIni().obrolan).toHaveLength(1);
    unmount();
    halaman(a);
    await u.click(await screen.findByRole("button", { name: "Chat" }));
    expect(await screen.findByText(`HPL-0001 ${HPL} · Gudang · 5 lembar`)).toBeTruthy();
    expect(screen.getByRole("list", { name: "Pesan" }).textContent).toContain("gudang");
    // the rack in effect is remembered: the next entry needs no rack
    await tulis(u, "EDG-0022 3");
    await screen.findByText(`EDG-0022 ${EDG} · Gudang · 3 meter`);
  });
});

void act;
