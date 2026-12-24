// [rev 3.56] The count-link phone page (4.9): the time each row is sent with. A chat entry has the time its message was
// written, whenever a card or question is tapped; a row keeps the clock offset in force when it was typed, whatever is
// measured later; "Tambah" sends both parts, each with its own time. `ke(n)` puts the server's clock n minutes after the
// start; `geser` is how far the phone's clock is ahead of it; the phone's monotonic clock (performance.now()) runs with the
// server's clock whatever `geser` does, and stands still while the phone sleeps (`tidur`). Fake backend only; every name is invented.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bacaSimpanan, kunciSimpanan, type MasukanKirimTautan, pengaturanHitung, type Simpanan } from "../src/data/hitung.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { KODE_HITUNG_PALSU } from "../src/data/palsu-hitung.ts";
import { Hitung } from "../src/hal/Hitung.tsx";
import { SEKARANG } from "./bantu.ts";

const HPL = "HPL Putih Doff 0,8mm";
const EDG = "Edging PVC Putih 22 mm";
const LEM = "Lem Kuning 1 kg";
const MENIT = 60_000;
let server = 0;
let geser = 0;
/** how long the phone has slept, in ms */
let tidur = 0;
const ke = (menit: number) => {
  server = SEKARANG.getTime() + menit * MENIT;
  vi.setSystemTime(server + geser);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  geser = 0;
  tidur = 0;
  ke(0);
  vi.spyOn(performance, "now").mockImplementation(() => 5_000 + server - SEKARANG.getTime() - tidur);
  pengaturanHitung.jeda = [1, 1, 1];
  pengaturanHitung.acak = () => 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type U = ReturnType<typeof userEvent.setup>;
const adapter = () => new AdapterPalsu({ sekarang: () => new Date(server) });
const halaman = (a: AdapterPalsu) => render(<MemoryRouter initialEntries={[`/hitung#k=${KODE_HITUNG_PALSU}`]}><Hitung adapter={a} /></MemoryRouter>);
const rekam = (a: AdapterPalsu) => {
  const p: MasukanKirimTautan[] = [];
  const asli = a.kirimTautanHitung.bind(a);
  vi.spyOn(a, "kirimTautanHitung").mockImplementation(async (m) => {
    p.push(structuredClone(m));
    return asli(m);
  });
  return p;
};
const jumlah = (nama: string) => screen.findByLabelText<HTMLInputElement>(`Jumlah ${nama}`);
const keChat = async (u: U) => u.click(await screen.findByRole("button", { name: "Chat" }));
const keDaftar = async (u: U) => u.click(await screen.findByRole("button", { name: "Daftar" }));
const tulis = async (u: U, t: string) => {
  await u.type(screen.getByRole("textbox", { name: "Pesan hitung" }), t.replaceAll("\n", "{Enter}"));
  await u.click(screen.getByRole("button", { name: "Kirim pesan" }));
};
/** An entry on a phone whose clock was measured wrong at the open: the list takes none then (hitung-jam-salah.test.tsx), the chat does. */
const catat = async (u: U, isi: string) => {
  await keChat(u);
  await tulis(u, `gudang\n${isi}`);
  await keDaftar(u);
};
const jawab = async (u: U, tombol: string) => u.click(within(await screen.findByRole("region", { name: "Tulisan ganda" })).getByRole("button", { name: tombol }));
const kirim = async (u: U) => {
  await u.click(screen.getByRole("button", { name: /Periksa dan kirim/ }));
  await u.click(await screen.findByRole("button", { name: /Kirim hitungan/ }));
  await screen.findByRole("heading", { name: "Hitungan terkirim" });
};
const menit = (iso: string) => (Date.parse(iso) - SEKARANG.getTime()) / MENIT;
/** Each row as the server stores it: the quantity and its count time, in minutes after the start (server clock). */
const diterima = (a: AdapterPalsu) => a.hitung.barisTerima.map((b) => [b.qty, menit(b.diketik_pada)]);
/** Each row as the page sent it: the quantity and the time in the payload. */
const dikirim = (p: MasukanKirimTautan[]) => p[0]!.baris.map((b) => [b.qty, menit(b.diketik_pada)]);
const simpanan = () => bacaSimpanan(KODE_HITUNG_PALSU);

describe("an entry made through the chat has the time its message was written (kO-1)", () => {
  it("\"Pakai\" on the assistant's card 40 minutes later", async () => {
    const u = userEvent.setup();
    const a = adapter();
    const p = rekam(a);
    halaman(a);
    await keChat(u);
    await tulis(u, "gudang\nsepuluh hpl putih");
    const pakai = await screen.findByRole("button", { name: /Pakai/ });
    ke(40);
    await u.click(pakai);
    await kirim(u);
    expect(dikirim(p)).toEqual([["10", 0]]);
  });

  it("\"Pakai di <rak>\" and a candidate of the assistant's question, after a reload", async () => {
    const u = userEvent.setup();
    const a = adapter();
    const p = rekam(a);
    const h = halaman(a);
    await keChat(u);
    await tulis(u, "sepuluh hpl putih");
    await screen.findByRole("button", { name: "Pakai di Toko" });
    ke(5);
    await tulis(u, "gudang\nputih 6");
    await screen.findByRole("group", { name: "Pertanyaan asisten" });
    h.unmount();
    ke(40);
    halaman(a);
    await keChat(u);
    await u.click(await screen.findByRole("button", { name: "Pakai di Toko" }));
    await u.click(within(await screen.findByRole("group", { name: "Pertanyaan asisten" })).getByRole("button", { name: /EDG-0022/ }));
    await kirim(u);
    expect(dikirim(p)).toEqual([["10", 0], ["6", 5]]);
  });

  it("\"yang mana?\" answered 40 minutes later", async () => {
    const u = userEvent.setup();
    const a = adapter();
    const p = rekam(a);
    halaman(a);
    await keChat(u);
    await tulis(u, "toko\n0001 4");
    const tanya = await screen.findByRole("group", { name: "0001 yang mana?" });
    ke(40);
    await u.click(within(tanya).getByRole("button", { name: /HPL-0001/ }));
    await kirim(u);
    expect(dikirim(p)).toEqual([["4", 0]]);
  });

  it("\"Rak yang mana?\" answered 40 minutes later", async () => {
    const u = userEvent.setup();
    const a = adapter();
    const asli = a.bukaTautanHitung.bind(a);
    vi.spyOn(a, "bukaTautanHitung").mockImplementation(async (k, x) => {
      const h = await asli(k, x);
      if (h.jawaban.data) h.jawaban.data.tautan.area = ["Rak A-2", "Rak A.2", "Gudang"];
      return h;
    });
    halaman(a);
    await keChat(u);
    await tulis(u, "rak a 2\nHPL-0001 5");
    const tanya = await screen.findByRole("group", { name: "Rak yang mana?" });
    ke(40);
    await u.click(within(tanya).getByRole("button", { name: "Rak A.2" }));
    await waitFor(() => expect(simpanan().isian.map((x) => [x.teks, menit(x.pada)])).toEqual([["5", 0]]));
  });

  it("\"Tulisan ganda\" answered \"Ganti\" after a reload: the replacing message's time; the entry queued behind it too", async () => {
    const u = userEvent.setup();
    const a = adapter();
    const p = rekam(a);
    const h = halaman(a);
    await keChat(u);
    await tulis(u, "gudang\nHPL-0001 10");
    ke(10);
    await tulis(u, "HPL-0001 3, EDG-0022 1");
    await screen.findByRole("region", { name: "Tulisan ganda" });
    h.unmount();
    ke(40);
    halaman(a);
    await jawab(u, "Ganti");
    await kirim(u);
    expect(dikirim(p)).toEqual([["3", 10], ["1", 10]]);
  });

  it("an entry typed in the list keeps the time of typing, also over a chat entry", async () => {
    const u = userEvent.setup();
    const a = adapter();
    const p = rekam(a);
    halaman(a);
    await keChat(u);
    await tulis(u, "gudang\nHPL-0001 1");
    ke(40);
    await keDaftar(u);
    await u.type(await jumlah(HPL), "2");
    await kirim(u);
    expect(dikirim(p)).toEqual([["12", 40]]);
  });
});

describe("a row keeps the clock offset in force when it was typed (kO-2)", () => {
  /** Unmount, the phone's clock now `g` minutes ahead of the server's, minute `m`, and the page again. */
  const muatUlang = async (a: AdapterPalsu, h: { unmount: () => void }, g: number, m: number) => {
    h.unmount();
    geser = g * MENIT;
    ke(m);
    const baru = halaman(a);
    await jumlah(HPL);
    return baru;
  };

  it("phone 60 minutes slow, 7 typed at 11:00 real time, the clock corrected, a reload, sent at 11:20: the row is dated 11:00", async () => {
    const u = userEvent.setup();
    const a = adapter();
    const p = rekam(a);
    geser = -60 * MENIT;
    ke(0);
    const h = halaman(a);
    await catat(u, "HPL-0001 7");
    await muatUlang(a, h, 0, 20);
    await u.type(await jumlah(LEM), "2");                      // typed on the corrected clock
    await kirim(u);
    expect(p[0]!.selisih_jam_ms).toBe(0);
    expect(dikirim(p)).toEqual([["7", 0], ["2", 20]]);
    expect(diterima(a)).toEqual([["7", 0], ["2", 20]]);
    expect(screen.queryByText(/Jam ponsel tidak cocok/)).toBeNull();
  });

  it("the other way round: typed on a right clock, then the phone goes 60 minutes slow", async () => {
    const u = userEvent.setup();
    const a = adapter();
    const p = rekam(a);
    const h = halaman(a);
    await u.type(await jumlah(HPL), "7");
    await muatUlang(a, h, -60, 20);
    await kirim(u);
    expect(p[0]!.selisih_jam_ms).toBe(60 * MENIT);
    expect(dikirim(p)).toEqual([["7", -60]]);
    expect(diterima(a)).toEqual([["7", 0]]);
  });

  it("offsets of at most 2 minutes count as none, as in the database: a slow open moves no row", async () => {
    const u = userEvent.setup();
    const a = adapter();
    const p = rekam(a);
    const h = halaman(a);
    await u.type(await jumlah(HPL), "7");
    await muatUlang(a, h, 1.5, 20);
    await kirim(u);
    expect(p[0]!.selisih_jam_ms).toBe(-1.5 * MENIT);
    expect(dikirim(p)).toEqual([["7", 0]]);
    expect(diterima(a)).toEqual([["7", 0]]);
  });

  it("a chat message written under the old clock, its card tapped after the correction and the reload", async () => {
    const u = userEvent.setup();
    const a = adapter();
    geser = -60 * MENIT;
    ke(0);
    const h = halaman(a);
    await keChat(u);
    await tulis(u, "gudang\nsepuluh hpl putih");
    await screen.findByRole("button", { name: /Pakai/ });
    await muatUlang(a, h, 0, 20);
    await keChat(u);
    await u.click(await screen.findByRole("button", { name: /Pakai/ }));
    await kirim(u);
    expect(diterima(a)).toEqual([["10", 0]]);
  });

  it("a list and a chat kept from before this change (no offset per row) use the list's kept offset", async () => {
    const u = userEvent.setup();
    const a = adapter();
    geser = -60 * MENIT;
    ke(0);
    const h = halaman(a);
    await keChat(u);
    await tulis(u, "gudang\nHPL-0001 7\nEDG-0022 1\nEDG-0022 3");          // the question stays open: the 3 waits in the chat
    await screen.findByRole("region", { name: "Tulisan ganda" });
    const s = JSON.parse(localStorage.getItem(kunciSimpanan(KODE_HITUNG_PALSU))!) as Simpanan;
    expect(s.tautan!.selisih_jam_ms).toBe(60 * MENIT);
    for (const x of [...s.isian, ...s.obrolan!]) delete (x as { selisih_jam_ms?: number }).selisih_jam_ms;
    h.unmount();
    localStorage.setItem(kunciSimpanan(KODE_HITUNG_PALSU), JSON.stringify(s));
    geser = 0;
    ke(20);
    halaman(a);
    await jawab(u, "Ganti");
    await kirim(u);
    expect(diterima(a)).toEqual([["7", 0], ["3", 0]]);
  });

  it("a row typed while no measurement existed takes the first one made afterwards, not a later one", async () => {
    const u = userEvent.setup();
    const a = adapter();
    const asli = a.bukaTautanHitung.bind(a);
    vi.spyOn(a, "bukaTautanHitung").mockImplementationOnce(async (k, x) => {
      const { waktu_server: _w, ...h } = await asli(k, x);
      return h;
    });
    geser = -60 * MENIT;
    ke(0);
    const h = halaman(a);
    await u.type(await jumlah(HPL), "7");
    expect(simpanan().isian[0]!.selisih_jam_ms).toBeUndefined();
    const h2 = await muatUlang(a, h, -60, 10);                 // measures 60 minutes
    await waitFor(() => expect(simpanan().isian[0]!.selisih_jam_ms).toBe(60 * MENIT));
    await muatUlang(a, h2, 0, 20);                             // the clock is right now
    await kirim(u);
    expect(diterima(a)).toEqual([["7", 0]]);
  });

  it("the clock now more than a day off (nothing measured): rows that all know their offset are still dated exactly", async () => {
    const u = userEvent.setup();
    const a = adapter();
    geser = -60 * MENIT;
    ke(0);
    const h = halaman(a);
    await catat(u, "HPL-0001 7");
    await muatUlang(a, h, 3 * 24 * 60, 20);
    await kirim(u);
    expect(diterima(a)).toEqual([["7", 0]]);
    expect(screen.queryByText(/Jam ponsel tidak cocok/)).toBeNull();
  });

  it("rows taken over from another link's list keep that list's own offsets", async () => {
    const u = userEvent.setup();
    const a = adapter();
    const barang = (await a.bukaTautanHitung(KODE_HITUNG_PALSU, "A".repeat(43))).barang!;
    const baris = (kode: string, teks: string, pada: number, lain: object = {}) => {
      const b = barang.find((x) => x.kode === kode)!;
      return { area: "Gudang", barang_id: b.barang_id, satuan_jual_id: b.satuan[0]!.satuan_jual_id, teks, nama: b.nama,
        pada: new Date(SEKARANG.getTime() + pada * MENIT).toISOString(), ...lain };
    };
    // the old list's clock was 60 minutes slow; one of its rows was typed when it was 30 minutes slow
    localStorage.setItem("pos:hitung:daftar:tautan-lama", JSON.stringify({ versi: 1, kirim: null,
      tautan: { toko_nama: "CV Contoh Jaya", judul: "Hitung contoh akhir tahun", area: ["Gudang"], stok_opname_id: a.hitung.opnameId, selisih_jam_ms: 60 * MENIT },
      isian: [baris("HPL-0001", "10", -110), baris("LEM-0001", "2", -70, { selisih_jam_ms: 30 * MENIT })] }));
    halaman(a);
    await u.click(await screen.findByRole("button", { name: "Ya" }));
    await kirim(u);
    expect(diterima(a)).toEqual([["10", -50], ["2", -40]]);
  });
});

describe("\"Tambah\" keeps both times (kO-4)", () => {
  /** 10 at minute 0, then 2 more written at minute 40; the question is open. */
  const duaTulisan = async (u: U) => {
    const a = adapter();
    const p = rekam(a);
    const h = halaman(a);
    await keChat(u);
    await tulis(u, "gudang\nHPL-0001 10");
    ke(40);
    await tulis(u, "HPL-0001 2");
    await screen.findByText("HPL-0001 sudah ditulis di Gudang (10). Tambah jadi 12, atau ganti jadi 2?");
    return { a, p, h };
  };
  const garis = (nama: string) => within(screen.getByRole("region", { name: nama })).getAllByRole("listitem").map((x) => x.textContent);

  it("one line with the sum on the phone, two rows with their own times in the send, also after a reload", async () => {
    const u = userEvent.setup();
    const { a, p, h } = await duaTulisan(u);
    await jawab(u, "Tambah");
    h.unmount();
    ke(60);
    halaman(a);
    expect((await jumlah(HPL)).value).toBe("12");
    await u.click(screen.getByRole("button", { name: "Periksa dan kirim (1 barang)" }));
    await screen.findByRole("heading", { name: "Periksa hitungan" });
    expect(garis("Area Gudang")).toEqual([`${HPL}12 lembar`]);
    await u.click(screen.getByRole("button", { name: "Kirim hitungan (1 baris)" }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(dikirim(p)).toEqual([["10", 0], ["2", 40]]);
    expect(new Set(p[0]!.baris.map((b) => [b.barang_id, b.satuan_jual_id, b.area].join("|"))).size).toBe(1);
    expect(garis("Baris yang diterima")).toEqual([`${HPL} (Gudang)12 lembar`]);
    expect(screen.getByText(/^1 baris sudah diterima/)).toBeTruthy();
  });

  it("\"Tambah\" twice: three rows; a decimal sum stays exact", async () => {
    const u = userEvent.setup();
    const a = adapter();
    const p = rekam(a);
    halaman(a);
    await keChat(u);
    await tulis(u, "gudang\nEDG-0022 0,1");
    for (const [m, q] of [[10, "0,2"], [20, "1"]] as const) {
      ke(m);
      await tulis(u, `EDG-0022 ${q}`);
      await jawab(u, "Tambah");
    }
    expect(simpanan().isian.map((x) => x.teks)).toEqual(["1,3"]);
    await kirim(u);
    expect(dikirim(p)).toEqual([["0.1", 0], ["0.2", 10], ["1", 20]]);
    expect(garis("Baris yang diterima")).toEqual([`${EDG} (Gudang)1,3 meter`]);
  });

  it("\"Ganti\" after a \"Tambah\" replaces both parts; so does typing in the list", async () => {
    const u = userEvent.setup();
    const { p } = await duaTulisan(u);
    await jawab(u, "Tambah");
    ke(50);
    await tulis(u, "HPL-0001 9");
    await jawab(u, "Ganti");
    expect(simpanan().isian.map((x) => [x.teks, menit(x.pada), x.bagian])).toEqual([["9", 50, undefined]]);
    ke(55);
    await tulis(u, "HPL-0001 1");
    await jawab(u, "Tambah");
    ke(60);
    await keDaftar(u);
    await u.clear(await jumlah(HPL));
    await u.type(await jumlah(HPL), "8");
    await kirim(u);
    expect(dikirim(p)).toEqual([["8", 60]]);
  });

  it("the quantity is changed in the list while the question is open: \"Tambah\" asks again with the new figures", async () => {
    const u = userEvent.setup();
    const { p } = await duaTulisan(u);
    await keDaftar(u);
    ke(45);
    await u.clear(await jumlah(HPL));
    await u.type(await jumlah(HPL), "8");
    await jawab(u, "Tambah");
    expect(await screen.findByText("HPL-0001 sudah ditulis di Gudang (8). Tambah jadi 10, atau ganti jadi 2?")).toBeTruthy();
    expect((await jumlah(HPL)).value).toBe("8");
    await jawab(u, "Tambah");
    expect((await jumlah(HPL)).value).toBe("10");
    await kirim(u);
    expect(dikirim(p)).toEqual([["8", 45], ["2", 40]]);
  });

  it("the two parts typed under different clocks: each keeps its own offset", async () => {
    const u = userEvent.setup();
    const a = adapter();
    geser = -60 * MENIT;
    ke(0);
    const h = halaman(a);
    await keChat(u);
    await tulis(u, "gudang\nHPL-0001 10");
    h.unmount();
    geser = 0;
    ke(40);
    halaman(a);
    await keChat(u);
    await tulis(u, "HPL-0001 2");
    await jawab(u, "Tambah");
    await kirim(u);
    expect(diterima(a)).toEqual([["10", 0], ["2", 40]]);
  });
});

describe("the phone's clock is moved while the page stays open (O8-1)", () => {
  const layarPonsel = (keadaan: "visible" | "hidden") => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue(keadaan);
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
  };

  it("60 minutes slow at the open, right from minute 30, 10 typed at minute 40, a reload: the row is dated minute 40", async () => {
    const u = userEvent.setup();
    const a = adapter();
    const p = rekam(a);
    geser = -60 * MENIT;
    ke(0);
    const h = halaman(a);
    await jumlah(HPL);
    geser = 0;
    ke(30);
    ke(40);
    await catat(u, "HPL-0001 10");
    ke(45);
    h.unmount();
    halaman(a);
    await jumlah(HPL);
    ke(110);
    await kirim(u);
    expect(p[0]!.selisih_jam_ms).toBe(0);
    expect(diterima(a)).toEqual([["10", 40]]);
    expect(screen.queryByText(/Jam ponsel tidak cocok/)).toBeNull();
  });

  it("the same without the reload; a row typed before the correction keeps its own time", async () => {
    const u = userEvent.setup();
    const a = adapter();
    geser = -60 * MENIT;
    ke(0);
    halaman(a);
    await jumlah(HPL);
    ke(10);
    await catat(u, "LEM-0001 2");
    geser = 0;
    ke(40);
    await catat(u, "HPL-0001 10");
    ke(110);
    await kirim(u);
    expect(diterima(a)).toEqual([["2", 10], ["10", 40]]);
  });

  it.each([false, true])("60 minutes fast at the open, set back at minute 30, 10 typed at minute 40 (a reload: %s)", async (muat) => {
    const u = userEvent.setup();
    const a = adapter();
    geser = 60 * MENIT;
    ke(0);
    const h = halaman(a);
    await jumlah(HPL);
    geser = 0;
    ke(40);
    await catat(u, "HPL-0001 10");
    ke(45);
    if (muat) { h.unmount(); halaman(a); await jumlah(HPL); }
    ke(110);
    await kirim(u);
    expect(diterima(a)).toEqual([["10", 40]]);
    expect(screen.queryByText(/Jam ponsel tidak cocok/)).toBeNull();
  });

  it("a chat message written after the correction", async () => {
    const u = userEvent.setup();
    const a = adapter();
    geser = -60 * MENIT;
    ke(0);
    halaman(a);
    await keChat(u);
    geser = 0;
    ke(40);
    await tulis(u, "gudang\nHPL-0001 10");
    ke(110);
    await kirim(u);
    expect(diterima(a)).toEqual([["10", 40]]);
  });

  it("a move that leaves the clock at most 2 minutes off counts as none, as in the database", async () => {
    const u = userEvent.setup();
    const a = adapter();
    const p = rekam(a);
    halaman(a);
    await jumlah(HPL);
    geser = 1.5 * MENIT;
    ke(40);
    await u.type(await jumlah(HPL), "10");
    ke(110);
    await kirim(u);
    expect(dikirim(p)).toEqual([["10", 41.5]]);
    expect(diterima(a)).toEqual([["10", 41.5]]);
  });

  it("the phone slept 60 minutes with the screen off (its monotonic clock stood still): the clock was not moved, no row is", async () => {
    const u = userEvent.setup();
    const a = adapter();
    halaman(a);
    await u.type(await jumlah(LEM), "2");
    ke(5);
    layarPonsel("hidden");
    tidur = 60 * MENIT;
    ke(65);
    layarPonsel("visible");
    ke(70);
    await u.type(await jumlah(HPL), "7");
    ke(110);
    await kirim(u);
    expect(diterima(a)).toEqual([["2", 0], ["7", 70]]);
  });

  it("set back while the screen was off: a sleep cannot look like that, so the row is right", async () => {
    const u = userEvent.setup();
    const a = adapter();
    geser = 60 * MENIT;
    ke(0);
    halaman(a);
    await jumlah(HPL);
    ke(5);
    layarPonsel("hidden");
    geser = 0;
    ke(10);
    layarPonsel("visible");
    ke(40);
    await catat(u, "HPL-0001 10");
    ke(110);
    await kirim(u);
    expect(diterima(a)).toEqual([["10", 40]]);
  });

  it("a sleep the page was not told of (no visibility event), the phone's clock right: the row is dated when it was typed", async () => {
    const u = userEvent.setup();
    const a = adapter();
    halaman(a);
    await u.type(await jumlah(LEM), "2");
    ke(5);
    tidur = 60 * MENIT;
    ke(70);
    await u.type(await jumlah(HPL), "7");
    ke(110);
    await kirim(u);
    expect(diterima(a)).toEqual([["2", 0], ["7", 70]]);
  });

  it("the hidden event arrives only after the sleep, the phone's clock right: the row is dated when it was typed", async () => {
    const u = userEvent.setup();
    const a = adapter();
    halaman(a);
    await jumlah(HPL);
    tidur = 60 * MENIT;
    ke(65);
    layarPonsel("hidden");
    layarPonsel("visible");
    ke(70);
    await u.type(await jumlah(HPL), "7");
    ke(110);
    await kirim(u);
    expect(diterima(a)).toEqual([["7", 70]]);
  });

  it("60 minutes slow at the open, right from minute 30, and a sleep of 20 minutes the page was not told of: only the correction counts", async () => {
    const u = userEvent.setup();
    const a = adapter();
    geser = -60 * MENIT;
    ke(0);
    halaman(a);
    await jumlah(HPL);
    geser = 0;
    tidur = 20 * MENIT;
    ke(60);
    await catat(u, "HPL-0001 10");
    ke(110);
    await kirim(u);
    expect(diterima(a)).toEqual([["10", 60]]);
  });

  it("the phone's clock right at the open, then set back 60 minutes, then right again: both moves count", async () => {
    const u = userEvent.setup();
    const a = adapter();
    halaman(a);
    await jumlah(HPL);
    geser = -60 * MENIT;
    ke(20);
    await u.type(await jumlah(LEM), "2");
    geser = 0;
    ke(40);
    await u.type(await jumlah(HPL), "10");
    ke(110);
    await kirim(u);
    expect(diterima(a)).toEqual([["2", 20], ["10", 40]]);
  });

  it("a clock that was right and is set FORWARD 60 minutes with the page open is not followed (it reads like a sleep): the row keeps the phone's time", async () => {
    const u = userEvent.setup();
    const a = adapter();
    halaman(a);
    await jumlah(HPL);
    geser = 60 * MENIT;
    ke(40);
    await u.type(await jumlah(HPL), "10");
    ke(45);
    await kirim(u);
    // dated minute 100 by the phone, which is after the arrival: the database takes the arrival and marks the row
    expect(diterima(a)).toEqual([["10", 45]]);
    expect(a.hitung.kiriman.at(-1)!.selisih_jam_ms).toBe(0);
  });

  it("the clock is set back 3 days while the page is open, then a reload: the send carries an offset the database takes, the row its true time", async () => {
    const u = userEvent.setup();
    const a = adapter();
    const p = rekam(a);
    const h = halaman(a);
    await jumlah(HPL);
    geser = -3 * 24 * 60 * MENIT;
    ke(40);
    await u.type(await jumlah(HPL), "10");
    h.unmount();
    halaman(a);
    await jumlah(HPL);
    ke(110);
    await kirim(u);
    expect(Math.abs(p[0]!.selisih_jam_ms!)).toBeLessThanOrEqual(24 * 60 * MENIT);
    expect(diterima(a)).toEqual([["10", 40]]);
  });

  it("a browser without performance.now(): the offset measured at the open is used, as before", async () => {
    const u = userEvent.setup();
    const a = adapter();
    geser = -60 * MENIT;
    ke(0);
    // Gone for the app's own code only. jsdom's timers read the same global: with it taken away altogether, one of them that fires during this
    // test throws outside every test, and the whole run then ends in an error although each test passed.
    const asli = Object.getOwnPropertyDescriptor(globalThis, "performance");
    const nyata = globalThis.performance;
    let dibaca = 0;
    Object.defineProperty(globalThis, "performance", { configurable: true,
      get: () => (new Error().stack?.includes("/web/src/") ? (dibaca++, undefined) : nyata) });
    try {
      expect(typeof performance).toBe("object");   // (this file is not the app)
      halaman(a);
      await jumlah(HPL);
      ke(40);
      await catat(u, "HPL-0001 10");
      expect(simpanan().isian.map((x) => [x.teks, x.selisih_jam_ms])).toEqual([["10", 60 * MENIT]]);
      expect(dibaca).toBeGreaterThan(0);   // the app did ask for it, and was given none
    } finally {
      if (asli) Object.defineProperty(globalThis, "performance", asli);
      else delete (globalThis as { performance?: unknown }).performance;
    }
  });
});

describe("choosing another unit is not a count (O8-2)", () => {
  /** Chooses the other unit of the item in the list. */
  const gantiSatuan = async (u: U, nama: string) => {
    const s = screen.getByLabelText<HTMLSelectElement>(`Satuan ${nama}`);
    const lain = [...s.options].find((o) => o.value !== s.value)!.value;
    await u.selectOptions(s, lain);
    return lain;
  };

  it("10 typed at minute 0, only the unit chosen at minute 40: sent as minute 0 in the new unit; a quantity typed later is timed anew", async () => {
    const u = userEvent.setup();
    const a = adapter();
    const p = rekam(a);
    halaman(a);
    await u.type(await jumlah(LEM), "10");
    ke(40);
    const satuan = await gantiSatuan(u, LEM);
    expect(simpanan().isian.map((x) => [x.teks, menit(x.pada), x.satuan_jual_id])).toEqual([["10", 0, satuan]]);
    ke(50);
    await gantiSatuan(u, LEM);
    await u.type(await jumlah(LEM), "5");
    expect(simpanan().isian.map((x) => [x.teks, menit(x.pada)])).toEqual([["105", 50]]);
    ke(60);
    await gantiSatuan(u, LEM);
    await kirim(u);
    expect(dikirim(p)).toEqual([["105", 50]]);
    expect(p[0]!.baris[0]!.satuan_jual_id).toBe(satuan);
  });

  it("the row keeps the clock offset of its typing, and the parts of a \"Tambah\" stay two rows", async () => {
    const u = userEvent.setup();
    const a = adapter();
    const p = rekam(a);
    halaman(a);
    await keChat(u);
    geser = -60 * MENIT;                                       // set back after the open, so the list still takes changes
    ke(0);
    await tulis(u, "gudang\nLEM-0001 10");
    ke(20);
    await tulis(u, "LEM-0001 2");
    await jawab(u, "Tambah");
    await keDaftar(u);
    await u.click(screen.getByRole("button", { name: "Gudang" }));
    geser = 0;
    ke(40);
    const satuan = await gantiSatuan(u, LEM);
    expect((await jumlah(LEM)).value).toBe("12");
    await kirim(u);
    expect(diterima(a)).toEqual([["10", 0], ["2", 20]]);
    expect(p[0]!.baris.map((b) => b.satuan_jual_id)).toEqual([satuan, satuan]);
  });

  it("a unit chosen before any quantity: the quantity has the time it is typed", async () => {
    const u = userEvent.setup();
    const a = adapter();
    const p = rekam(a);
    halaman(a);
    await jumlah(LEM);
    const satuan = await gantiSatuan(u, LEM);
    ke(40);
    await u.type(await jumlah(LEM), "3");
    await kirim(u);
    expect(dikirim(p)).toEqual([["3", 40]]);
    expect(p[0]!.baris[0]!.satuan_jual_id).toBe(satuan);
  });
});
