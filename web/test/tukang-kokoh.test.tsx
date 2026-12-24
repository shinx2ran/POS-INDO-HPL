// [rev 3.54] (PLAN.md R2g) The till's "Proyek" and "Tukang" when things go slow or wrong: an answer that lands late, a held cart that is still
// loading or cannot be loaded, a lost answer, another cashier in the same tab, a tax row that changes, a tukang who may not be used. Never is a
// commission moved to another cart, dropped unseen or paid twice. Every name and number is invented.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GalatTransport } from "../src/data/adapter.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { CV, tahanDengan } from "./bantu.ts";
import { bukaKunciLayar, kembaliKeLayar } from "./kunci-bantu.ts";
import { ANDI, FEB, hpl, INTERIOR, keranjang, log, type M, NIK, orang, panel, pasang, pilihProyek, pilihTukang, PROYEK_NAMA, proses, proyekDi, RAHASIA, siap, tahanAksi, tanpaNik, type U } from "./tukang-bantu.tsx";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); pengaturanKirim.opsi = { jeda: [0, 0, 0], acak: () => 0 }; });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); pengaturanKirim.opsi = {}; });
const jeda = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const notaDari = (l: { muatan: M }) => [l.muatan.proyek_id, (l.muatan.komisi as { penerima_id: string } | null)?.penerima_id ?? null];
const tombol = (nama: string) => screen.getByRole("button", { name: nama }) as HTMLButtonElement;
const lihat = (u: U) => u.click(tombol("Lihat"));
/** Every try of an action arrives, and its answer is lost. */
function hilangJawaban(a: AdapterPalsu, aksi: string) {
  const asli = a.aksiSekali.bind(a);
  const spy = vi.spyOn(a, "aksiSekali").mockImplementation(async (...x) => {
    const j = await asli(...x);
    if (x[0] === aksi) throw new GalatTransport("putus", "unavailable", null);
    return j;
  });
  return { pulih: () => { spy.mockImplementation(asli); } };
}
async function kembaliKeKasir(u: U) {
  await screen.findByTestId("kertas-nota");
  const nanti = screen.queryByRole("button", { name: "Nanti" });
  if (nanti) await u.click(nanti);
  await u.click(tombol("Kembali"));
}
async function tahanDanLanjut(u: U, a: AdapterPalsu, sebelumLanjut: () => void = () => {}) {
  await tahanDengan(u, "Bu Contoh");
  await waitFor(() => expect(log(a, "tahan_nota")).toHaveLength(1));
  await waitFor(() => expect(screen.queryByTestId("baris-keranjang")).toBeNull());
  sebelumLanjut();
  await u.click(screen.getByRole("button", { name: /^Ditahan/ }));
  await u.click(await within(await screen.findByRole("dialog", { name: "Nota ditahan" })).findByRole("button", { name: "Lanjutkan" }));
  await screen.findByTestId("baris-keranjang");
}

describe("finding 43: a late answer never reaches another cart", () => {
  const isiProyek = async (u: U) => {
    await u.click(tombol("Proyek"));
    await u.click(await screen.findByRole("button", { name: "Proyek baru" }));
    const d = await screen.findByRole("dialog", { name: "Proyek baru" });
    await u.type(within(d).getByRole("textbox", { name: "Nama proyek" }), PROYEK_NAMA);
    await u.type(within(d).getByRole("textbox", { name: "Tukang" }), "andi");
    await u.click(await within(d).findByRole("button", { name: /^Pak Andi Tukang/ }));
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    return d;
  };

  it("Proyek baru saved after its form was closed: the next cart stays without it; it is simply in the list", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const { lepas } = tahanAksi(a, "simpan_proyek");
    pasang(a);
    await hpl(u);
    const d = await isiProyek(u);
    await waitFor(() => expect(log(a, "simpan_proyek")).toHaveLength(1));
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    await u.click(await screen.findByRole("button", { name: "Tutup" }));
    await proses(u);
    await kembaliKeKasir(u);
    await hpl(u);
    lepas();
    await jeda(60);
    expect(screen.queryByTestId("proyek-komisi")).toBeNull();
    await proses(u);
    await waitFor(() => expect(log(a, "simpan_nota")).toHaveLength(2));
    expect(log(a, "simpan_nota").map(notaDari)).toEqual([[null, null], [null, null]]);
    await kembaliKeKasir(u);
    await hpl(u);
    await pilihProyek(u);
    expect(screen.getByTestId("proyek").textContent).toBe(PROYEK_NAMA);
  });

  it("Tukang baru, its form gone because a held cart came in from the list page: the held cart does not get him", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await tahanDengan(u, "Bu Contoh");
    await waitFor(() => expect(log(a, "tahan_nota")).toHaveLength(1));
    const { lepas } = tahanAksi(a, "simpan_pelanggan");
    await u.click(tombol("Tukang"));
    await u.click(await screen.findByRole("button", { name: "Tukang baru" }));
    const d = await screen.findByRole("dialog", { name: "Tukang baru" });
    await u.type(within(d).getByRole("textbox", { name: "Nama tukang" }), "Pak Contoh Lambat");
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(log(a, "simpan_pelanggan")).toHaveLength(1));
    await u.click(screen.getByRole("link", { name: "Ditahan" }));
    await u.click(await screen.findByRole("button", { name: "Lanjutkan" }));
    await screen.findByTestId("baris-keranjang");
    lepas();
    await jeda(60);
    expect(screen.queryByTestId("proyek-komisi")).toBeNull();
    await proses(u);
    await waitFor(() => expect(log(a, "simpan_nota").map(notaDari)).toEqual([[null, null]]));
  });

  it("Isi NIK/NPWP answered after its dialog was closed: another dialog stays open, and the mark still goes from the tukang it is about", async () => {
    const u = userEvent.setup();
    const a = await siap();
    tanpaNik(a);
    pasang(a);
    await hpl(u);
    await pilihTukang(u);
    const { lepas } = tahanAksi(a, "simpan_pelanggan");
    await u.click(await screen.findByRole("button", { name: "Isi NIK/NPWP" }));
    const d = await screen.findByRole("dialog", { name: "Isi NIK/NPWP" });
    await u.type(within(d).getByRole("textbox", { name: "Nomor NIK" }), NIK);
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(log(a, "simpan_pelanggan")).toHaveLength(1));
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    await u.click(tombol("Ganti tukang"));
    await screen.findByRole("dialog", { name: "Pilih tukang" });
    lepas();
    await jeda(60);
    expect(screen.getByRole("dialog", { name: "Pilih tukang" })).toBeTruthy();
    expect(screen.queryByTestId("tukang-tanpa-identitas")).toBeNull();
  });
});

describe("finding 50: after a lost answer only the same request goes again", () => {
  it("Proyek baru is locked after a lost answer and resent as it was; there is one project and it is chosen", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const { pulih } = hilangJawaban(a, "simpan_proyek");
    pasang(a);
    await hpl(u);
    await u.click(tombol("Proyek"));
    await u.click(await screen.findByRole("button", { name: "Proyek baru" }));
    const d = await screen.findByRole("dialog", { name: "Proyek baru" });
    await u.type(within(d).getByRole("textbox", { name: "Nama proyek" }), PROYEK_NAMA);
    await u.type(within(d).getByRole("textbox", { name: "Tukang" }), "andi");
    await u.click(await within(d).findByRole("button", { name: /^Pak Andi Tukang/ }));
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    expect(await within(d).findByText(/Belum pasti apakah proyek ini sudah tersimpan/)).toBeTruthy();
    for (const n of ["Nama proyek", "Pemilik rumah", "Alamat", "Catatan"]) expect((within(d).getByRole("textbox", { name: n }) as HTMLInputElement).disabled, n).toBe(true);
    expect((within(d).getByRole("button", { name: "Ganti tukang" }) as HTMLButtonElement).disabled).toBe(true);
    pulih();
    await u.click(within(d).getByRole("button", { name: "Kirim ulang" }));
    await waitFor(() => expect(screen.getByTestId("proyek").textContent).toBe(PROYEK_NAMA));
    expect(new Set(log(a, "simpan_proyek").map((l) => l.kunci)).size).toBe(1);
    expect((a as unknown as { proyek: unknown[] }).proyek).toHaveLength(1);
  });

  it("a refusal is a definite answer: the fields open again and the next request has a key of its own (project and tukang)", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await proyekDi(a);
    pasang(a);
    await hpl(u);
    await u.click(tombol("Proyek"));
    await u.click(await screen.findByRole("button", { name: "Proyek baru" }));
    const d = await screen.findByRole("dialog", { name: "Proyek baru" });
    const nama = within(d).getByRole("textbox", { name: "Nama proyek" }) as HTMLInputElement;
    await u.type(nama, PROYEK_NAMA);
    await u.type(within(d).getByRole("textbox", { name: "Tukang" }), "andi");
    await u.click(await within(d).findByRole("button", { name: /^Pak Andi Tukang/ }));
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    await within(d).findByRole("alert");
    expect(nama.disabled).toBe(false);
    await u.type(nama, " Dua");
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(screen.getByTestId("proyek").textContent).toBe(`${PROYEK_NAMA} Dua`));
    expect(new Set(log(a, "simpan_proyek").map((l) => l.kunci)).size).toBe(3);   // the set-up one, the refused one, the saved one
  });

  it("the project is saved but cannot be read back: it is chosen all the same", async () => {
    const u = userEvent.setup();
    const a = await siap();
    vi.spyOn(a, "proyekById").mockRejectedValue(new Error("putus"));
    pasang(a);
    await hpl(u);
    await u.click(tombol("Proyek"));
    await u.click(await screen.findByRole("button", { name: "Proyek baru" }));
    const d = await screen.findByRole("dialog", { name: "Proyek baru" });
    await u.type(within(d).getByRole("textbox", { name: "Nama proyek" }), PROYEK_NAMA);
    await u.type(within(d).getByRole("textbox", { name: "Tukang" }), "andi");
    await u.click(await within(d).findByRole("button", { name: /^Pak Andi Tukang/ }));
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(screen.getByTestId("proyek").textContent).toBe(PROYEK_NAMA));
    expect(screen.getByTestId("komisi-untuk").textContent).toBe("Pak Andi Tukang");
  });
});

describe("findings 51, 52, 53: a held cart whose project or tukang is not loaded yet", () => {
  async function lanjutLambat(u: U, a: AdapterPalsu) {
    await proyekDi(a);
    pasang(a);
    await hpl(u);
    await pilihProyek(u);
    let lepas = () => {};
    await tahanDanLanjut(u, a, () => {
      const asli = a.proyekById.bind(a);
      const gerbang = new Promise<void>((r) => { lepas = r; });
      vi.spyOn(a, "proyekById").mockImplementationOnce(async (...x) => { await gerbang; return asli(...x); });
    });
    await screen.findByText("Memuat proyek dan tukang…");
    return () => lepas();
  }

  it("cannot be held again, saved or given another tukang while it loads; then it has both", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const lepas = await lanjutLambat(u, a);
    expect(tombol("Tahan").disabled).toBe(true);
    expect(tombol("Proyek").disabled).toBe(true);
    expect(tombol("Tukang").disabled).toBe(true);
    await proses(u);
    expect(log(a, "simpan_nota")).toHaveLength(0);
    lepas();
    await waitFor(() => expect(screen.getByTestId("proyek").textContent).toBe(PROYEK_NAMA));
    expect(screen.getByTestId("komisi-untuk").textContent).toBe("Pak Andi Tukang");
    expect(tombol("Tahan").disabled).toBe(false);
    await waitFor(() => expect(screen.queryByText("Memuat proyek dan tukang…")).toBeNull());
    await tahanDengan(u, "Bu Contoh");
    await waitFor(() => expect(log(a, "tahan_nota")).toHaveLength(2));
    const [m1, m2] = log(a, "tahan_nota").map((l) => l.muatan.keranjang as M);
    expect(m1!.proyek_id).toBeTruthy();
    expect([m2!.proyek_id, m2!.komisi]).toEqual([m1!.proyek_id, m1!.komisi]);
  });

  it("one failed read is tried again by itself", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await pilihTukang(u);
    await tahanDanLanjut(u, a, () => { vi.spyOn(a, "pelangganById").mockRejectedValueOnce(new Error("putus")); });
    await waitFor(() => expect(screen.getByTestId("komisi-untuk").textContent).toBe("Pak Andi Tukang"));
    await proses(u);
    await waitFor(() => expect(log(a, "simpan_nota").map(notaDari)).toEqual([[null, ANDI]]));
  });

  it("a read that keeps failing: said, neither saved nor held without him; Coba lagi brings him back", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await pilihTukang(u);
    let putus = true;
    await tahanDanLanjut(u, a, () => {
      const asli = a.pelangganById.bind(a);
      vi.spyOn(a, "pelangganById").mockImplementation(async (...x) => { if (putus) throw new Error("putus"); return asli(...x); });
    });
    await screen.findByText("Proyek atau tukang dari nota tadi tidak bisa dimuat.");
    expect(tombol("Tahan").disabled).toBe(true);
    await proses(u);
    await jeda(30);
    expect(log(a, "simpan_nota")).toHaveLength(0);
    putus = false;
    await u.click(tombol("Coba lagi"));
    await waitFor(() => expect(screen.getByTestId("komisi-untuk").textContent).toBe("Pak Andi Tukang"));
    expect(screen.queryByText("Proyek atau tukang dari nota tadi tidak bisa dimuat.")).toBeNull();
    await proses(u);
    await waitFor(() => expect(log(a, "simpan_nota").map(notaDari)).toEqual([[null, ANDI]]));
  });

  it("the cashier may go on without them, but only by saying so", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await pilihTukang(u);
    await tahanDanLanjut(u, a, () => { vi.spyOn(a, "pelangganById").mockRejectedValue(new Error("putus")); });
    await screen.findByText("Proyek atau tukang dari nota tadi tidak bisa dimuat.");
    await u.click(tombol("Tanpa proyek dan tukang"));
    expect(tombol("Tahan").disabled).toBe(false);
    await proses(u);
    await waitFor(() => expect(log(a, "simpan_nota").map(notaDari)).toEqual([[null, null]]));
  });

  it("a cart that cannot be worked out yet (discount as high as the goods) is held with its tukang", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await pilihTukang(u);
    fireEvent.change(screen.getByLabelText("Diskon nota"), { target: { value: "185000" } });
    await tahanDengan(u, "Bu Contoh");
    await waitFor(() => expect(log(a, "tahan_nota")).toHaveLength(1));
    expect((log(a, "tahan_nota")[0]!.muatan.keranjang as M).komisi).toMatchObject({ penerima_id: ANDI });
  });
});

describe("finding 36: a tukang the database refuses", () => {
  it("is taken off visibly; Proses does not save without him until the cashier has chosen", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await pilihTukang(u);
    orang(a, ANDI).aktif = false;
    await proses(u);
    await screen.findByText("Tukang Pak Andi Tukang dilepas dari nota ini. Pilih tukang, atau tekan Tanpa tukang.");
    expect(keranjang().textContent).not.toMatch(RAHASIA);
    await proses(u);
    await u.keyboard("{F9}");
    await jeda(30);
    expect(log(a, "simpan_nota")).toHaveLength(1);
    expect(tombol("Tahan").disabled).toBe(true);
    await u.click(tombol("Pilih tukang"));
    await u.click(await within(await screen.findByRole("dialog", { name: "Pilih tukang" })).findByRole("button", { name: /^CV Contoh Interior/ }));
    await waitFor(() => expect(screen.queryByText(/dilepas dari nota ini/)).toBeNull());
    await proses(u);
    await waitFor(() => expect(log(a, "simpan_nota").length).toBeGreaterThanOrEqual(2));
    expect(notaDari(log(a, "simpan_nota").at(-1)!)).toEqual([null, INTERIOR]);
  });

  it("with a project: Tanpa tukang saves the project's nota without a commission, knowingly", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const id = await proyekDi(a);
    pasang(a);
    await hpl(u);
    await pilihProyek(u);
    orang(a, ANDI).aktif = false;
    await proses(u);
    await screen.findByText("Tukang Pak Andi Tukang dilepas dari nota ini. Ganti proyeknya, atau tekan Tanpa tukang.");
    await proses(u);
    await jeda(30);
    expect(log(a, "simpan_nota")).toHaveLength(1);
    await u.click(tombol("Tanpa tukang"));
    await proses(u);
    await waitFor(() => expect(log(a, "simpan_nota")).toHaveLength(2));
    expect(notaDari(log(a, "simpan_nota")[1]!)).toEqual([id, null]);
  });
});

describe("findings 47, 57: the tax facts", () => {
  it("while they are not read the amount is being worked out, and Proses waits instead of sending a wrong figure", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const asli = a.pajakKasir.bind(a);
    let lepas = () => {};
    const gerbang = new Promise<void>((r) => { lepas = r; });
    vi.spyOn(a, "pajakKasir").mockImplementation(async (t) => { await gerbang; return asli(t); });
    pasang(a);
    await hpl(u);
    await pilihTukang(u);
    await lihat(u);
    expect((await screen.findByTestId("komisi-hitung")).textContent).toBe("Komisi Pak Andi Tukang: menghitung…");
    await proses(u);
    await jeda(30);
    expect(log(a, "simpan_nota")).toHaveLength(0);
    lepas();
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toContain("Rp 6.306"));
    expect(screen.queryByText("Memuat proyek dan tukang…")).toBeNull();
    await proses(u);
    await screen.findByTestId("kertas-nota");
    expect(log(a, "simpan_nota").map((l) => (l.muatan.komisi as M).jumlah)).toEqual([6306]);
  });

  it("after one KOMISI_BERUBAH they are read again: the next carts are right at once", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    const jual = async () => { await hpl(u); await pilihTukang(u); await proses(u); };
    await jual();
    await kembaliKeKasir(u);
    a.beli.pajak[CV]![0]!.komisiSelisihPenuh = true;
    await jual();
    await screen.findByRole("alert");
    await proses(u);
    await kembaliKeKasir(u);
    await jual();
    await screen.findByTestId("kertas-nota");
    expect(log(a, "simpan_nota").map((l) => (l.muatan.komisi as M).jumlah)).toEqual([6306, 6306, 7000, 7000]);
  });

  it("a row that starts at midnight (WIB) is used on the new day, also by a cart opened the day before", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const lama = a.beli.pajak[CV]![0]!;
    a.beli.pajak[CV]!.push({ ...lama, berlakuMulai: "2027-02-03", komisiSelisihPenuh: true } as typeof lama);
    pasang(a);
    await hpl(u);
    await pilihTukang(u);
    await lihat(u);
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toContain("Rp 6.306"));
    vi.setSystemTime(new Date("2027-02-02T17:05:00Z"));   // 00:05 WIB, 3 Feb
    act(() => { window.dispatchEvent(new Event("focus")); });
    // [rev 3.56] hours without a key: the screen lock is up when the cashier comes back (KunciLayar, k6K-1); the cart is as it was
    await bukaKunciLayar(u);
    await lihat(u);
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toContain("Rp 7.000"));
    // without any event Proses itself notices the new day
    vi.setSystemTime(new Date("2027-02-03T17:05:00Z"));
    await kembaliKeLayar(u);                               // (the lock again; opening it is no event the till listens to)
    const baca = vi.spyOn(a, "pajakKasir");
    await proses(u);
    await waitFor(() => expect(baca).toHaveBeenCalled());
    expect(log(a, "simpan_nota")).toHaveLength(0);
  });
});

describe("findings 44, 46: a payment of the panel that is on its way or uncertain", () => {
  async function jual(u: U, a: AdapterPalsu, sudahBuka = false) {
    if (!sudahBuka) pasang(a);
    await hpl(u);
    await pilihTukang(u);
    await proses(u);
    const p = await panel();
    await u.click(within(p).getByRole("button", { name: "Buka" }));
    return p;
  }
  const bayaran = (a: AdapterPalsu) => a.komisi.daftarBayar(CV);
  const PASTI = "Pembayaran untuk Pak Andi Tukang belum pasti. Buka menu Proyek & Komisi, tab Belum dibayar, lalu tekan Pastikan pembayaran.";
  const menu = async (u: U, ke: string) => { await u.click(screen.getByRole("link", { name: ke })); };
  const tab = async (u: U) => { await menu(u, "Proyek & Komisi"); await u.click(await screen.findByRole("tab", { name: "Belum dibayar" })); };

  it("Nanti waits while it is sent and while it is uncertain", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const { pulih } = hilangJawaban(a, "bayar_komisi");
    const p = await jual(u, a);
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await within(p).findByText(/Belum pasti apakah pembayaran sudah tercatat/);
    expect((within(p).getByRole("button", { name: "Nanti" }) as HTMLButtonElement).disabled).toBe(true);
    pulih();
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await within(p).findByText("Pembayaran tadi sudah tercatat: Rp 6.148 dari laci.");
    expect(new Set(log(a, "bayar_komisi").map((l) => l.kunci)).size).toBe(1);
    expect(bayaran(a)).toHaveLength(1);
  });

  it("left with Kembali while it is uncertain: the till says so, and Belum dibayar resends the same request; one payment", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const { pulih } = hilangJawaban(a, "bayar_komisi");
    const p = await jual(u, a);
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await within(p).findByText(/Belum pasti apakah pembayaran sudah tercatat/);
    await u.click(tombol("Kembali"));
    const kabar = await screen.findByText(PASTI);
    expect(kabar.textContent).not.toMatch(/Rp/);
    pulih();
    await tab(u);
    await screen.findByText("Pembayaran komisi Pak Andi Tukang Rp 6.306 belum pasti.");
    await u.click(tombol("Pastikan pembayaran"));
    await screen.findByText("Pembayaran Pak Andi Tukang tadi sudah tercatat: Rp 6.148 diterima tukang, dari laci.");
    expect(screen.queryByRole("button", { name: "Pastikan pembayaran" })).toBeNull();
    expect(new Set(log(a, "bayar_komisi").map((l) => JSON.stringify([l.kunci, l.muatan]))).size).toBe(1);
    expect(bayaran(a)).toHaveLength(1);
    await menu(u, "Kasir");
    await waitFor(() => expect(screen.queryByText(PASTI)).toBeNull());
  });

  it("a reload of the page with an uncertain payment does not lose it", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const { pulih } = hilangJawaban(a, "bayar_komisi");
    const layar = pasang(a);
    await hpl(u);
    await pilihTukang(u);
    await proses(u);
    const p = await panel();
    await u.click(within(p).getByRole("button", { name: "Buka" }));
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await within(p).findByText(/Belum pasti apakah pembayaran sudah tercatat/);
    layar.unmount();
    pulih();
    pasang(a);
    await screen.findByText(PASTI);
    await tab(u);
    await u.click(await screen.findByRole("button", { name: "Pastikan pembayaran" }));
    await screen.findByText("Pembayaran Pak Andi Tukang tadi sudah tercatat: Rp 6.148 diterima tukang, dari laci.");
    expect(bayaran(a)).toHaveLength(1);
  });

  it("left while it is on its way: the late ok is told once on the till", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const { lepas } = tahanAksi(a, "bayar_komisi");
    const p = await jual(u, a);
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await waitFor(() => expect(log(a, "bayar_komisi")).toHaveLength(1));
    expect((within(p).getByRole("button", { name: "Nanti" }) as HTMLButtonElement).disabled).toBe(true);
    await u.click(tombol("Kembali"));
    await screen.findByText(PASTI);
    lepas();
    await screen.findByText("Pembayaran untuk Pak Andi Tukang sudah tercatat.");
    expect(screen.queryByText(PASTI)).toBeNull();
    await u.click(tombol("Oke"));
    expect(screen.queryByText("Pembayaran untuk Pak Andi Tukang sudah tercatat.")).toBeNull();
    await menu(u, "Riwayat");
    await menu(u, "Kasir");
    await screen.findByRole("textbox", { name: "Cari barang" });
    expect(screen.queryByText("Pembayaran untuk Pak Andi Tukang sudah tercatat.")).toBeNull();
    expect(bayaran(a)).toHaveLength(1);
  });

  it("left while it is on its way: a late refusal is told, without the word and the amount", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const p = await jual(u, a);
    tanpaNik(a);
    const { lepas } = tahanAksi(a, "bayar_komisi");
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await waitFor(() => expect(log(a, "bayar_komisi")).toHaveLength(1));
    await u.click(tombol("Kembali"));
    lepas();
    const t = await screen.findByText("Pembayaran untuk Pak Andi Tukang ditolak, jadi belum dibayar. Bisa dibayar nanti di menu Proyek & Komisi.");
    expect(t.textContent).not.toMatch(/Rp|KOMISI_/);
    expect(bayaran(a)).toHaveLength(0);
  });

  it("Surat jalan while it is on its way: the panel that comes back knows of the answer", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const { lepas } = tahanAksi(a, "bayar_komisi");
    const p = await jual(u, a);
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await waitFor(() => expect(log(a, "bayar_komisi")).toHaveLength(1));
    await u.click(tombol("Surat jalan"));
    await screen.findByRole("textbox", { name: "Alamat kirim" });
    await u.click(tombol("Kembali"));
    const p2 = await panel();
    await u.click(within(p2).getByRole("button", { name: "Buka" }));
    lepas();
    await within(p2).findByText("Komisi sudah dibayar: Rp 6.148 dari laci.");
    await u.click(within(p2).getByRole("button", { name: "Tutup" }));
    await u.click(tombol("Kembali"));
    await screen.findByRole("textbox", { name: "Cari barang" });
    expect(screen.queryByText(/sudah tercatat|belum pasti/)).toBeNull();
    expect(bayaran(a)).toHaveLength(1);
  });

  it("another cashier in the same tab gets neither the nota nor the panel; the first one still has the uncertain payment", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const { pulih } = hilangJawaban(a, "bayar_komisi");
    const p = await jual(u, a);
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await within(p).findByText(/Belum pasti apakah pembayaran sudah tercatat/);
    pulih();
    await act(async () => { await a.keluar(); });
    await screen.findByLabelText("Email");
    await act(async () => { await a.masuk("senior@contoh.test", "sandi123"); });
    await screen.findByRole("textbox", { name: "Cari barang" });   // the next one starts at the till
    expect(screen.queryByRole("region", { name: "Untuk tukang" })).toBeNull();
    expect(screen.queryByTestId("kertas-nota")).toBeNull();
    expect(screen.queryByText(PASTI)).toBeNull();
    await act(async () => { await a.keluar(); });
    await screen.findByLabelText("Email");
    await act(async () => { await a.masuk("kasir@contoh.test", "sandi123"); });
    await screen.findByText(PASTI);
    expect(bayaran(a)).toHaveLength(1);
  });

  it("the same cashier signing in again keeps the nota and its panel", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await jual(u, a);
    await act(async () => { await a.keluar(); });
    await screen.findByLabelText("Email");
    await act(async () => { await a.masuk("kasir@contoh.test", "sandi123"); });
    expect(await panel()).toBeTruthy();
    expect(screen.getByTestId("kertas-nota")).toBeTruthy();
  });
});

describe("findings 9, 10, 14: keyboard and the held list", () => {
  const hidup = () => document.activeElement as HTMLElement;

  it("Esc closes the picker that has no field, also when the focus fell on the page; F4, F8 and F9 do nothing meanwhile; the focus is back in the item search", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await proyekDi(a);
    pasang(a);
    await hpl(u);
    await pilihProyek(u);
    await u.click(tombol("Tanpa tukang"));
    await u.click(tombol("Tukang"));
    const d = await screen.findByRole("dialog", { name: "Pilih tukang" });
    await waitFor(() => expect(d.contains(hidup())).toBe(true));
    await u.keyboard("{F4}{F8}{F9}");
    expect(d.contains(hidup())).toBe(true);
    expect(screen.getAllByRole("dialog")).toEqual([d]);
    expect(log(a, "simpan_nota")).toHaveLength(0);
    act(() => hidup().blur());
    expect(hidup()).toBe(document.body);
    await u.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(hidup().getAttribute("aria-label")).toBe("Cari barang");
  });

  it("Proyek baru: picking the tukang with Enter keeps the focus in the form; Esc in Tukang baru closes only that form", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await u.click(tombol("Proyek"));
    await u.click(await screen.findByRole("button", { name: "Proyek baru" }));
    const d = await screen.findByRole("dialog", { name: "Proyek baru" });
    await u.type(within(d).getByRole("textbox", { name: "Nama proyek" }), PROYEK_NAMA);
    await u.click(within(d).getByRole("button", { name: "Tukang baru" }));
    await screen.findByRole("dialog", { name: "Tukang baru" });
    await u.keyboard("{Escape}");
    const p = await screen.findByRole("dialog", { name: "Proyek baru" });
    expect((within(p).getByRole("textbox", { name: "Nama proyek" }) as HTMLInputElement).value).toBe(PROYEK_NAMA);
    await u.type(within(p).getByRole("textbox", { name: "Tukang" }), "andi");
    await within(p).findByRole("button", { name: /^Pak Andi Tukang/ });
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });   // the results are those of the whole text: Enter takes none of an older one
    await u.keyboard("{Enter}");
    expect(within(p).getByTestId("tukang-proyek").textContent).toBe("Pak Andi Tukang");
    expect(hidup().getAttribute("aria-label")).toBe("Pemilik rumah");
    await u.keyboard("{Escape}");
    expect(await screen.findByRole("dialog", { name: "Pilih proyek" })).toBeTruthy();
    await u.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Enter takes the first result of the typed text, the arrows another one; never one of an older text, and nothing while nothing is typed", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await u.click(tombol("Tukang"));
    const d = await screen.findByRole("dialog", { name: "Pilih tukang" });
    await within(d).findByRole("button", { name: /^Pak Andi Tukang/ });
    await u.keyboard("{Enter}");
    expect(screen.getByRole("dialog", { name: "Pilih tukang" })).toBeTruthy();
    await u.type(within(d).getByRole("textbox", { name: "Cari tukang" }), "ujang{Enter}");   // at once: the list is still the old one
    expect(screen.queryByTestId("komisi-untuk")).toBeNull();
    await waitFor(() => expect(within(d).queryByRole("button", { name: /^Pak Andi/ })).toBeNull());
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getByTestId("komisi-untuk").textContent).toBe("Bang Ujang Tukang"));
    expect(hidup().getAttribute("aria-label")).toBe("Cari barang");
    await u.click(tombol("Ganti tukang"));
    const d2 = await screen.findByRole("dialog", { name: "Pilih tukang" });
    await within(d2).findByRole("button", { name: /^CV Contoh Interior/ });
    await u.type(within(d2).getByRole("textbox", { name: "Cari tukang" }), "tukang");
    await waitFor(() => expect(within(d2).queryByRole("button", { name: /^CV Contoh Interior/ })).toBeNull());
    const nama = within(within(d2).getByRole("list", { name: "Daftar tukang" })).getAllByRole("button").map((b) => b.textContent!);
    expect(nama.length).toBeGreaterThanOrEqual(2);
    await u.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(nama[1]!.startsWith(screen.getByTestId("komisi-untuk").textContent!)).toBe(true));
  });

  it("Enter picks a project too", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await proyekDi(a);
    pasang(a);
    await hpl(u);
    await u.click(tombol("Proyek"));
    const d = await screen.findByRole("dialog", { name: "Pilih proyek" });
    await u.type(within(d).getByRole("textbox", { name: "Cari proyek atau tukang" }), "adib");
    await jeda(250);
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getByTestId("proyek").textContent).toBe(PROYEK_NAMA));
  });

  it("the hold name starts with the project (or the tukang), and the held list names it", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await proyekDi(a);
    pasang(a);
    await hpl(u);
    await pilihProyek(u);
    await u.click(tombol("Tahan"));
    const kotak = within(await screen.findByRole("dialog", { name: "Nama nota ditahan" })).getByRole("textbox") as HTMLInputElement;
    expect(kotak.value).toBe(PROYEK_NAMA);
    await u.click(within(screen.getByRole("dialog", { name: "Nama nota ditahan" })).getByRole("button", { name: "Batal" }));
    await tahanDengan(u, "bapak baju merah");
    await waitFor(() => expect(log(a, "tahan_nota")).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId("baris-keranjang")).toBeNull());
    await hpl(u);
    await pilihTukang(u);
    await u.click(tombol("Tahan"));
    expect((within(await screen.findByRole("dialog", { name: "Nama nota ditahan" })).getByRole("textbox") as HTMLInputElement).value).toBe("Pak Andi Tukang");
    await u.click(within(screen.getByRole("dialog", { name: "Nama nota ditahan" })).getByRole("button", { name: "Batal" }));
    await tahanDengan(u, "ibu payung");
    await waitFor(() => expect(log(a, "tahan_nota")).toHaveLength(2));
    await u.click(await screen.findByRole("button", { name: "Ditahan (2) (F8)" }));
    const d = await screen.findByRole("dialog", { name: "Nota ditahan" });
    const baris = async (n: string) => (await within(d).findByText(n)).closest("li")!.textContent!;
    expect(await baris("bapak baju merah")).toContain(`Proyek: ${PROYEK_NAMA}`);
    expect(await baris("ibu payung")).toContain("Tukang: Pak Andi Tukang");
    expect(d.textContent).not.toMatch(RAHASIA);
  });
});
