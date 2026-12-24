// Bayar tempo: the bills on screen are always those of the customer named above them. Another customer empties the list at once, a
// failed or late answer never brings the previous customer's bills back, and nothing can be paid until the new bills are there.
// Every name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, muatanTunai, satuanDari } from "./bantu.ts";

type M = Record<string, unknown>;

afterEach(() => vi.restoreAllMocks());

/** A tempo nota of the first customer found by `cari`. */
async function jualTempo(a: AdapterPalsu, cari: string, qty: string) {
  const p = (await a.daftarPelanggan(CV, cari, 10, 0))[0]!;
  const s = await satuanDari(a, CV, "LEM-0001");
  const kunci = kunciBaru();
  const muat = (total: number): M => muatanTunai(s, qty, total, { pelanggan_id: p.pelangganId, pembayaran: [{ metode: "tempo", jumlah: total, uang_diterima: null, referensi: null }] });
  const j1 = await a.aksiSekali("simpan_nota", CV, kunci, muat(1));
  const j = await a.aksiSekali("simpan_nota", CV, kunci, muat((j1.rincian as { total: number }).total));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return { p, nota: (j.data as { nota: { id: string; nomor: string; total: number } }).nota };
}
/** The cashier on Bayar tempo with the drawer open; customer A owes one bill, customer B another (a larger one). */
async function mulai() {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("kasir@contoh.test", "sandi123");
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  const A = await jualTempo(a, "Andi", "1");
  const B = await jualTempo(a, "Interior", "2");
  expect(B.nota.total).toBeGreaterThan(A.nota.total);
  render(
    <MemoryRouter initialEntries={["/tempo"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  return { u: userEvent.setup(), a, A, B };
}
type Pihak = Awaited<ReturnType<typeof jualTempo>>;
const sisa = async (a: AdapterPalsu, x: Pihak) => (await a.tagihanPelanggan(CV, x.p.pelangganId)).reduce((s, t) => s + t.sisa, 0);
const tombolPelanggan = (x: Pihak) => screen.findByRole("button", { name: new RegExp(x.p.nama) });
const tagihan = () => within(screen.getByRole("list", { name: "Tagihan" })).queryAllByRole("button").map((b) => b.textContent ?? "");
const munculTagihan = (x: Pihak) => waitFor(() => expect(tagihan().some((t) => t.includes(x.nota.nomor))).toBe(true));
const tombolBayar = () => screen.queryByRole("button", { name: "Bayar" });
const bayaran = (a: AdapterPalsu) => a.log.filter((l) => l.aksi === "terima_pembayaran_tempo");
/** The bill answers of one customer wait for `lepas`; `gagal`: they then fail. */
function tahanTagihan(a: AdapterPalsu, x: Pihak, gagal = false) {
  const asli = a.tagihanPelanggan.bind(a);
  let lepas!: () => void;
  const tahan = new Promise<void>((r) => { lepas = r; });
  vi.spyOn(a, "tagihanPelanggan").mockImplementation(async (t, p) => {
    if (p !== x.p.pelangganId) return asli(t, p);
    await tahan;
    if (gagal) throw new GalatTransport("Failed to fetch");
    return asli(t, p);
  });
  return lepas;
}

describe("Bayar tempo: another customer is chosen", () => {
  it("the read of B's bills fails: A's bills are gone under B's name and nothing can be paid; tapping B again lists B's", async () => {
    const { u, a, A, B } = await mulai();
    await u.click(await tombolPelanggan(A));
    await munculTagihan(A);
    vi.spyOn(a, "tagihanPelanggan").mockImplementationOnce(async () => { throw new GalatTransport("Failed to fetch"); });
    await u.click(await tombolPelanggan(B));
    await screen.findByRole("heading", { name: B.p.nama });
    await screen.findByText("Tidak ada koneksi");
    expect(tagihan()).toEqual([]);
    expect(tombolBayar()).toBeNull();
    // the same customer again, now with a connection: the message goes and B's bill is the one that is paid
    await u.click(await tombolPelanggan(B));
    await munculTagihan(B);
    expect(screen.queryByText("Tidak ada koneksi")).toBeNull();
    await u.click(screen.getByRole("button", { name: new RegExp(B.nota.nomor) }));
    await u.click(tombolBayar()!);
    await screen.findByTestId("kertas-kwitansi");
    expect(bayaran(a).map((l) => l.muatan)).toMatchObject([{ nota_id: B.nota.id, jumlah: B.nota.total }]);
    expect([await sisa(a, A), await sisa(a, B)]).toEqual([A.nota.total, 0]);
  }, 30000);

  it("while B's bills are on their way no bill and no Bayar are there, also when a bill of A was already chosen", async () => {
    const { u, a, A, B } = await mulai();
    await u.click(await tombolPelanggan(A));
    await munculTagihan(A);
    await u.click(screen.getByRole("button", { name: new RegExp(A.nota.nomor) }));
    expect(tombolBayar()).not.toBeNull();
    const lepas = tahanTagihan(a, B);
    await u.click(await tombolPelanggan(B));
    await screen.findByRole("heading", { name: B.p.nama });
    expect(tagihan()).toEqual([]);
    expect(tombolBayar()).toBeNull();
    expect(screen.queryByText("Tidak ada tagihan")).toBeNull();      // not known yet
    lepas();
    await munculTagihan(B);
    expect(tagihan()).toHaveLength(1);
    expect(tombolBayar()).toBeNull();                                // no bill of B is chosen yet
    expect(bayaran(a)).toEqual([]);
  }, 30000);

  it.each([["answer", false], ["failure", true]])("A then B tapped quickly, A's %s lands last: it is dropped, B's bills stay", async (_n, gagal) => {
    const { u, a, A, B } = await mulai();
    const lepas = tahanTagihan(a, A, gagal);
    await u.click(await tombolPelanggan(A));
    await u.click(await tombolPelanggan(B));
    await munculTagihan(B);
    lepas();
    await new Promise((r) => setTimeout(r, 200));
    expect(screen.getByRole("heading", { name: B.p.nama })).toBeTruthy();
    expect(tagihan()).toHaveLength(1);
    expect(tagihan()[0]).toContain(B.nota.nomor);
    // the panel of the bills says nothing about A's failed read
    expect(within(screen.getByRole("list", { name: "Tagihan" }).parentElement!).queryByRole("status")).toBeNull();
  }, 30000);
});

describe("Bayar tempo: another bill of the same customer is chosen", () => {
  it("[rev 3.56] the amount limit of the first bill is not shown in the form of the second", async () => {
    const { u, a, A } = await mulai();
    const A2 = await jualTempo(a, "Andi", "3");
    await u.click(await tombolPelanggan(A));
    await munculTagihan(A2);
    const pilih = (x: Pihak) => u.click(within(screen.getByRole("list", { name: "Tagihan" })).getByRole("button", { name: new RegExp(x.nota.nomor) }));
    await pilih(A);
    await u.clear(screen.getByLabelText("Jumlah dibayar"));
    await u.type(screen.getByLabelText("Jumlah dibayar"), "99999999");
    await u.click(tombolBayar()!);
    expect((await screen.findByText(/Jumlah 1 sampai/)).textContent).toContain("50.000");
    await pilih(A2);
    expect(screen.queryByText(/Jumlah 1 sampai/)).toBeNull();
    expect(bayaran(a)).toEqual([]);
  }, 30000);
});

describe("Bayar tempo: what is typed for one customer does not ride along to the next", () => {
  it("a transfer reference typed for A is gone, and the method is Tunai again, when B is opened; within one customer it stays", async () => {
    const { u, a, A, B } = await mulai();
    await u.click(await tombolPelanggan(A));
    await munculTagihan(A);
    await u.click(within(screen.getByRole("list", { name: "Tagihan" })).getByRole("button", { name: new RegExp(A.nota.nomor) }));
    await u.click(screen.getByRole("button", { name: "Transfer" }));
    await u.type(screen.getByLabelText("Referensi transfer"), "TRF-UJI-A");
    // the same customer, the bill chosen again: the reference stays (one transfer may pay several bills)
    await u.click(within(screen.getByRole("list", { name: "Tagihan" })).getByRole("button", { name: new RegExp(A.nota.nomor) }));
    expect((screen.getByLabelText("Referensi transfer") as HTMLInputElement).value).toBe("TRF-UJI-A");
    // another customer: Tunai again, and an empty reference when Transfer is chosen
    await u.click(await tombolPelanggan(B));
    await munculTagihan(B);
    await u.click(within(screen.getByRole("list", { name: "Tagihan" })).getByRole("button", { name: new RegExp(B.nota.nomor) }));
    expect(screen.queryByLabelText("Referensi transfer")).toBeNull();
    expect(screen.queryByLabelText("Uang diterima")).not.toBeNull();
    await u.click(screen.getByRole("button", { name: "Transfer" }));
    expect((screen.getByLabelText("Referensi transfer") as HTMLInputElement).value).toBe("");
    expect(bayaran(a)).toHaveLength(0);
  });

  it("while a new search loads, the rows of the old search cannot be tapped", async () => {
    const { u, a, A } = await mulai();
    const tombolA = await tombolPelanggan(A);
    const asli = a.daftarPelanggan.bind(a);
    let lepas!: () => void;
    const tahan = new Promise<void>((r) => { lepas = r; });
    vi.spyOn(a, "daftarPelanggan").mockImplementation(async (...args) => { await tahan; return asli(...args); });
    await u.type(screen.getByLabelText("Cari pelanggan"), "zz");
    await screen.findByText("Memuat…");
    expect((tombolA as HTMLButtonElement).disabled).toBe(true);
    lepas();
    await waitFor(() => expect(screen.queryByText("Memuat…")).toBeNull());
  });
});
