// "Kartu stok" (owner only, display only; decision 297) on the fake: who sees it, the movements of one item newest first, the balance worked
// backwards from the stock now (a sale, a purchase and an adjustment, with a quantity of 0,125), paging that keeps the balance continuous,
// the marks, a link by address, and the two stores kept apart. Every name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { kunciBaru } from "../src/data/kirim.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import type { BarangPalsu, MutasiStokPalsu } from "../src/data/palsu-dasar.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, muatanTunai, SEKARANG, satuanDari, TOKO2 } from "./bantu.ts";

const PEMILIK = "uid-pemilik-1";
type Dalam = { barang: BarangPalsu[]; mutasiStok: MutasiStokPalsu[] };

async function dunia(email = "pemilik@contoh.test") {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk(email, "sandi123");
  return a;
}
/** Replaces the stock history of one item: the rows (oldest first) are written, and the item's stock is their sum. */
function isiStok(a: AdapterPalsu, toko: string, kode: string, baris: Omit<MutasiStokPalsu, "tokoId" | "barangId" | "hasilOpnameId">[]) {
  const d = a as unknown as Dalam;
  const b = d.barang.find((x) => x.tokoId === toko && x.kode === kode)!;
  d.mutasiStok.splice(0, d.mutasiStok.length, ...d.mutasiStok.filter((m) => !(m.tokoId === toko && m.barangId === b.id)));
  for (const r of baris) d.mutasiStok.push({ tokoId: toko, barangId: b.id, hasilOpnameId: null, ...r });
  b.stokMilli = baris.reduce((x, r) => x + r.qtyMilli, 0n);
  b.diubah = "2026-12-05T00:00:00.000Z";
  return b.id;
}
const AWAL = { jenis: "saldo_awal" as const, waktu: "2026-12-01T01:00:00.000Z", qtyMilli: 3000n };
const BELI = { jenis: "pembelian" as const, waktu: "2026-12-02T02:00:00.000Z", qtyMilli: 10_000n, oleh: PEMILIK, biayaSatuan: 140_000 };
const JUAL = { jenis: "penjualan" as const, waktu: "2026-12-03T03:00:00.000Z", qtyMilli: -2500n, oleh: "uid-kasir-1", notaNomor: "INV-261203-001", notaId: "n-1" };
const SESUAI = { jenis: "penyesuaian" as const, waktu: "2026-12-04T04:00:00.000Z", qtyMilli: -125n, oleh: PEMILIK, alasan: "barang pecah" };

function pasang(a: AdapterPalsu, jalur = "/kartu-stok", toko?: string) {
  if (toko) localStorage.setItem("pos:toko", toko);
  localStorage.setItem("pos:perangkat", "PC kasir");
  return render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
const tabel = () => screen.findByRole("table", { name: "Kartu stok" });
const sel = async (i: number) => within((await tabel()).querySelector(`tbody tr:nth-child(${i + 1})`) as HTMLElement).getAllByRole("cell").map((c) => c.textContent);
const jumlahBaris = async () => (await tabel()).querySelectorAll("tbody tr").length;

describe("who sees Kartu stok", () => {
  it.each(["kasir@contoh.test", "senior@contoh.test"])("%s gets the notice, no menu entry, and nothing is read", async (email) => {
    const a = await dunia(email);
    const baca = vi.spyOn(a, "kartuStok");
    pasang(a);
    expect(await screen.findByText("Kartu stok hanya untuk pemilik.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Kartu stok" })).toBeNull();
    expect(baca).not.toHaveBeenCalled();
  });

  it("the owner has the menu entry in BARANG & STOK and a picker", async () => {
    const a = await dunia();
    pasang(a);
    expect(await screen.findByRole("link", { name: "Kartu stok" })).toBeTruthy();
    expect(await screen.findByRole("textbox", { name: "Cari barang" })).toBeTruthy();
  });
});

describe("the balance, worked backwards from the stock now", () => {
  it("a sale, a purchase, an adjustment of 0,125 and a real sale: newest first, each balance the newer balance minus the newer quantity", async () => {
    const a = await dunia();
    const id = isiStok(a, CV, "HPL-0001", [AWAL, BELI, JUAL, SESUAI]);
    // the till sells 1 more through the real action: stock 3 + 10 - 2,5 - 0,125 - 1 = 9,375
    const s = await satuanDari(a, CV, "HPL-0001");
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", 185_000));
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    const nomor = (j.data as { nota: { nomor: string } }).nota.nomor;
    pasang(a, `/kartu-stok?barang=${id}`);
    await waitFor(async () => expect(await jumlahBaris()).toBe(5));
    expect(screen.getByTestId("stok-sekarang").textContent).toBe("9,375 lembar");
    // newest first; balance after: 9,375 | 9,375 + 1 = 10,375 | 10,375 + 0,125 = 10,5 | 10,5 + 2,5 = 13 | 13 - 10 = 3
    expect([0, 1, 2, 3, 4].map((i) => screen.getByTestId(`saldo-${i}`).textContent)).toEqual(["9,375 lembar", "10,375 lembar", "10,5 lembar", "13 lembar", "3 lembar"]);
    const r0 = await sel(0);
    expect(r0.slice(1, 5)).toEqual(["Penjualan", "", "1 lembar", "9,375 lembar"]);   // jenis, masuk, keluar, saldo
    expect(r0[7]).toBe(nomor);
    expect(r0[8]).toBe("Pemilik Contoh");   // the uid shown as the member's name
    const r1 = await sel(1);
    expect(r1.slice(1, 5)).toEqual(["Penyesuaian stok", "", "0,125 lembar", "10,375 lembar"]);
    expect(r1[9]).toBe("barang pecah");
    const r2 = await sel(2);
    expect(r2.slice(1, 5)).toEqual(["Penjualan", "", "2,5 lembar", "10,5 lembar"]);
    expect(r2[7]).toBe("INV-261203-001");
    expect(r2[8]).toBe("Sari Kasir");
    const r3 = await sel(3);
    expect(r3.slice(1, 5)).toEqual(["Pembelian", "10 lembar", "", "13 lembar"]);
    expect(r3[5]).toBe("Rp 140.000");   // biaya satuan; 10 x 140.000 = 1.400.000
    expect(r3[6]).toBe("Rp 1.400.000");
    expect((await sel(4)).slice(1, 5)).toEqual(["Saldo awal", "3 lembar", "", "3 lembar"]);
    expect(screen.getByText("Saldo dihitung mundur dari stok sekarang")).toBeTruthy();
  });

  it("'Muat ulang' reads the stock again: a sale made meanwhile is the new top row and the balances start from the new stock", async () => {
    const a = await dunia();
    const id = isiStok(a, CV, "HPL-0001", [AWAL, BELI, JUAL, SESUAI]);
    pasang(a, `/kartu-stok?barang=${id}`);
    await waitFor(async () => expect(await jumlahBaris()).toBe(4));
    expect(screen.getByTestId("stok-sekarang").textContent).toBe("10,375 lembar");
    const s = await satuanDari(a, CV, "HPL-0001");
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", 185_000));
    await userEvent.setup().click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(async () => expect(await jumlahBaris()).toBe(5));
    expect(screen.getByTestId("stok-sekarang").textContent).toBe("9,375 lembar");
    expect(screen.getByTestId("saldo-0").textContent).toBe("9,375 lembar");
    expect(screen.getByTestId("saldo-1").textContent).toBe("10,375 lembar");
  });
});

describe("paging", () => {
  it("'Muat lagi' loads the older rows in order and the balance stays continuous across the page edge", async () => {
    const a = await dunia();
    // 230 movements, oldest first: +1 for even i, -0,25 for odd i (stock = 115 - 28,75 = 86,25)
    const qtyDari = (i: number) => (i % 2 === 0 ? 1000n : -250n);
    const baris = Array.from({ length: 230 }, (_, i) => ({
      jenis: "penyesuaian" as const, waktu: new Date(Date.UTC(2026, 11, 1) + i * 60_000).toISOString(), qtyMilli: qtyDari(i), alasan: `baris ${i}`,
    }));
    const id = isiStok(a, CV, "LEM-0001", baris);
    const baca = vi.spyOn(a, "kartuStok");
    pasang(a, `/kartu-stok?barang=${id}`);
    await waitFor(async () => expect(await jumlahBaris()).toBe(100));
    expect(baca).toHaveBeenCalledWith(CV, id, 100, 0);
    // by hand: newest row i = 229 (odd, -0,25): balance after = stock now = 86,25; row 228 (+1): 86,25 + 0,25 = 86,5; row 227: 86,5 - 1 = 85,5
    expect(screen.getByTestId("saldo-0").textContent).toBe("86,25 kaleng");
    expect(screen.getByTestId("saldo-1").textContent).toBe("86,5 kaleng");
    expect(screen.getByTestId("saldo-2").textContent).toBe("85,5 kaleng");
    const u = userEvent.setup();
    await u.click(screen.getByRole("button", { name: "Muat lagi" }));
    await waitFor(async () => expect(await jumlahBaris()).toBe(200));
    expect(baca).toHaveBeenLastCalledWith(CV, id, 100, 100);
    // independent check: the balance after row k (newest first) = stock - sum of the quantities of the rows above it
    let s = 86_250n;
    const dari = (k: number) => 229 - k;
    const nilai: bigint[] = [];
    for (let k = 0; k < 230; k++) { nilai.push(s); s -= qtyDari(dari(k)); }
    const teks = (m: bigint) => { const x = m < 0n ? -m : m; const p = (x % 1000n).toString().padStart(3, "0").replace(/0+$/, ""); return `${m < 0n ? "-" : ""}${x / 1000n}${p ? `,${p}` : ""} kaleng`; };
    for (const k of [0, 98, 99, 100, 101, 199]) expect(screen.getByTestId(`saldo-${k}`).textContent, `row ${k}`).toBe(teks(nilai[k]!));
    expect(screen.getByRole("button", { name: "Muat lagi" })).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Muat lagi" }));
    await waitFor(async () => expect(await jumlahBaris()).toBe(230));
    expect(screen.getByTestId("saldo-229").textContent).toBe(teks(nilai[229]!));
    // the oldest row's balance before it is 0: the history is complete
    expect(nilai[229]! - qtyDari(0)).toBe(0n);
    expect(screen.queryByRole("button", { name: "Muat lagi" })).toBeNull();
  });

  it("a movement that really arrives between two pages shifts the next page by one: the repeated row is shown once and the balance goes on without a gap", async () => {
    const a = await dunia();
    const baris = Array.from({ length: 120 }, (_, i) => ({ jenis: "penyesuaian" as const, waktu: new Date(Date.UTC(2026, 11, 1) + i * 60_000).toISOString(), qtyMilli: 1000n }));
    const id = isiStok(a, CV, "LEM-0001", baris);
    pasang(a, `/kartu-stok?barang=${id}`);
    await waitFor(async () => expect(await jumlahBaris()).toBe(100));
    // one more movement is written now (the newest): the fake's second page (offset 100) starts with the last row of the first page again
    const d = a as unknown as Dalam;
    const b = d.barang.find((x) => x.id === id)!;
    d.mutasiStok.push({ tokoId: CV, barangId: id, hasilOpnameId: null, jenis: "penyesuaian", waktu: "2026-12-06T00:00:00.000Z", qtyMilli: 1000n });
    b.stokMilli += 1000n;
    await userEvent.setup().click(screen.getByRole("button", { name: "Muat lagi" }));
    await waitFor(async () => expect(await jumlahBaris()).toBe(120));
    // the balances are those of the stock read at the start (120): row k has 120 - k; the new row is not on the card until "Muat ulang"
    expect(screen.getByTestId("saldo-99").textContent).toBe("21 kaleng");
    expect(screen.getByTestId("saldo-100").textContent).toBe("20 kaleng");
    expect(screen.getByTestId("saldo-119").textContent).toBe("1 kaleng");
    expect(screen.queryByTestId("saldo-tidak-cocok")).toBeNull();
  });
});

describe("a stock and rows that were read at different moments", () => {
  it("a sale that lands inside the first read: the stock is read again and the balances come out right", async () => {
    const a = await dunia();
    const id = isiStok(a, CV, "HPL-0001", [AWAL, BELI, JUAL, SESUAI]);
    const s = await satuanDari(a, CV, "HPL-0001");
    const asli = a.kartuStok.bind(a);
    let n = 0;
    const baca = vi.spyOn(a, "kartuStok").mockImplementation(async (t, b, batas, lewati) => {
      if (++n === 1) {
        // the catalogue (10,375) is already read; now the sale of 1 is committed, and the rows are read with it
        await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
        const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", 185_000));
        expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
      }
      return asli(t, b, batas, lewati);
    });
    pasang(a, `/kartu-stok?barang=${id}`);
    await waitFor(async () => expect(await jumlahBaris()).toBe(5));
    expect(baca).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("stok-sekarang").textContent).toBe("9,375 lembar");
    expect([0, 1, 2, 3, 4].map((i) => screen.getByTestId(`saldo-${i}`).textContent)).toEqual(["9,375 lembar", "10,375 lembar", "10,5 lembar", "13 lembar", "3 lembar"]);
    expect(screen.queryByTestId("saldo-tidak-cocok")).toBeNull();
  });

  it("a stock that never agrees with the rows shows the notice with the difference and no balances as fact", async () => {
    const a = await dunia();
    const id = isiStok(a, CV, "LEM-0001", [AWAL, BELI]);
    // the stock is 0,5 more than the movements add up to (a movement missing from the card)
    (a as unknown as Dalam).barang.find((x) => x.id === id)!.stokMilli += 500n;
    const baca = vi.spyOn(a, "kartuStok");
    pasang(a, `/kartu-stok?barang=${id}`);
    const n = await screen.findByTestId("saldo-tidak-cocok");
    expect(n.textContent).toBe("Saldo tidak cocok dengan stok sekarang: selisih 0,5 kaleng. Tekan Muat ulang.");
    expect(baca).toHaveBeenCalledTimes(2);   // read once, then once again, then the notice
    expect(screen.getByTestId("saldo-0").textContent).toBe("-");
    expect(screen.getByTestId("saldo-1").textContent).toBe("-");
    expect(screen.getByTestId("stok-sekarang").textContent).toBe("13,5 kaleng");
  });

  it("while more pages remain the check cannot be made: no notice, the balances are shown", async () => {
    const a = await dunia();
    const baris = Array.from({ length: 150 }, (_, i) => ({ jenis: "penyesuaian" as const, waktu: new Date(Date.UTC(2026, 11, 1) + i * 60_000).toISOString(), qtyMilli: 1000n }));
    const id = isiStok(a, CV, "LEM-0001", baris);
    (a as unknown as Dalam).barang.find((x) => x.id === id)!.stokMilli += 500n;
    pasang(a, `/kartu-stok?barang=${id}`);
    await waitFor(async () => expect(await jumlahBaris()).toBe(100));
    expect(screen.queryByTestId("saldo-tidak-cocok")).toBeNull();
    expect(screen.getByTestId("saldo-0").textContent).toBe("150,5 kaleng");
    // the last page makes the card complete: now the 0,5 shows
    await userEvent.setup().click(screen.getByRole("button", { name: "Muat lagi" }));
    expect((await screen.findByTestId("saldo-tidak-cocok")).textContent).toContain("selisih 0,5 kaleng");
  });
});

describe("the marks", () => {
  it("marks an open (below zero) movement and a provisional cost in words", async () => {
    const a = await dunia();
    const id = isiStok(a, CV, "HPL-0001", [AWAL, { ...JUAL, qtyMilli: -4000n }]);
    const asli = a.kartuStok.bind(a);
    vi.spyOn(a, "kartuStok").mockImplementation(async (t, b, n, l) => (await asli(t, b, n, l)).map((x, i) => (i === 0 ? { ...x, terbuka: true, biayaSementara: true, biayaSatuan: 140_000, nilai: -560_000 } : x)));
    pasang(a, `/kartu-stok?barang=${id}`);
    await waitFor(async () => expect(await jumlahBaris()).toBe(2));
    const r = await sel(0);
    expect(r[1]).toContain("stok minus, belum ada lapisan");
    expect(r[5]).toContain("biaya sementara");
    expect(r[6]).toBe("-Rp 560.000");
    expect(screen.getByTestId("stok-sekarang").textContent).toBe("-1 lembar");
    expect((await sel(1))[1]).toBe("Saldo awal");
  });
});

describe("picking the item and the address", () => {
  it("the search picks the item, the address carries it, 'Ganti barang' goes back to the picker", async () => {
    const a = await dunia();
    isiStok(a, CV, "HPL-0001", [AWAL, JUAL]);
    pasang(a);
    const u = userEvent.setup();
    await u.type(await screen.findByRole("textbox", { name: "Cari barang" }), "hpl-0001");
    await screen.findAllByRole("option");
    await u.keyboard("{Enter}");
    await waitFor(async () => expect(await jumlahBaris()).toBe(2));
    expect(screen.getByText(/HPL-0001 · satuan dasar lembar · stok sekarang/)).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Cari barang" })).toBeNull();
    await u.click(screen.getByRole("button", { name: "Ganti barang" }));
    expect(await screen.findByRole("textbox", { name: "Cari barang" })).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Kartu stok" })).toBeNull();
  });

  it("an unknown item, or an item of the other store, is not found and nothing is read", async () => {
    const a = await dunia();
    const t2 = (await satuanDari(a, TOKO2, "CAT-0005")).barangId;
    const baca = vi.spyOn(a, "kartuStok");
    pasang(a, `/kartu-stok?barang=${t2}`);
    expect(await screen.findByText("Barang tidak ditemukan di toko ini")).toBeTruthy();
    expect(baca).not.toHaveBeenCalled();
    expect(await screen.findByRole("textbox", { name: "Cari barang" })).toBeTruthy();
  });
});

describe("the link from Barang", () => {
  it("the owner's item list links each item to its card by address", async () => {
    const a = await dunia();
    const id = (await satuanDari(a, CV, "HPL-0001")).barangId;
    pasang(a, "/barang");
    const tautan = await screen.findByRole("link", { name: "Kartu stok HPL-0001" });
    expect(tautan.getAttribute("href")).toBe(`/kartu-stok?barang=${id}`);
    await userEvent.setup().click(tautan);
    expect(await screen.findByRole("table", { name: "Kartu stok" })).toBeTruthy();
  });
});

describe("the two stores", () => {
  it("each store reads only its own item's movements", async () => {
    const a = await dunia();
    const cv = isiStok(a, CV, "HPL-0001", [AWAL, JUAL]);
    const t2 = isiStok(a, TOKO2, "CAT-0005", [{ ...AWAL, qtyMilli: 12_000n }]);
    expect(await a.kartuStok(CV, cv, 100, 0)).toHaveLength(2);
    expect(await a.kartuStok(TOKO2, cv, 100, 0)).toEqual([]);   // the other store's item under this store: nothing
    expect(await a.kartuStok(CV, t2, 100, 0)).toEqual([]);
    expect(await a.kartuStok(TOKO2, t2, 100, 0)).toHaveLength(1);
    pasang(a, `/kartu-stok?barang=${t2}`, TOKO2);
    await waitFor(async () => expect(await jumlahBaris()).toBe(1));
    expect(screen.getByTestId("stok-sekarang").textContent).toBe("12 galon");
    expect((await sel(0))[1]).toBe("Saldo awal");
  });
});
