// [rev 3.17] (decision 287) "Tunai + Transfer" on one nota: the cart's payload (the cash part with no change, the rest by
// transfer with its reference), the fake backend's rows, refusals and drawer (it mirrors simpan_nota step 13 and 20), the
// print layout's two lines, the Kasir screen (offered only where the store allows it, blocked until the cash part is above 0 and
// below the total) and Riwayat's method column. Every name and number is invented.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { notaUntukCetak } from "../src/data/cetak.ts";
import type { NotaLengkap } from "../src/data/jenis.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { bayarCampur, dariMuatan, galatCampur, hitungKeranjang, keranjangKosong, muatanNota, tambahBaris } from "../src/data/keranjang.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, muatanTunai, satuanDari } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
const PESAN_TUNAI = "Tunai harus lebih kecil dari total; sisanya transfer";

async function siap(campur = true) {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("kasir@contoh.test", "sandi123");
  a.aturBayarCampur(CV, campur);
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
function pasang(a: AdapterPalsu, jalur = "/kasir") {
  return render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);

/** One HPL-0001 (185.000 in the fake) paid `tunai` in cash and the rest by transfer, through the adapter. */
async function jualCampur(a: AdapterPalsu, tunai: number, bayar?: M[], transferDulu = false) {
  const s = await satuanDari(a, CV, "HPL-0001");
  const kunci = kunciBaru();
  const baku = (total: number) => {
    const b = bayarCampur(transferDulu ? 50_000 : tunai, total, "TRF-CONTOH-1");
    return transferDulu ? [...b].reverse() : b;
  };
  const muat = (total: number) => muatanTunai(s, "1", total, { pembayaran: bayar ?? baku(total) });
  const j1 = await a.aksiSekali("simpan_nota", CV, kunci, muat(1));
  expect(j1.kode).toBe("HARGA_BERUBAH");
  return { kunci, total: (j1.rincian as { total: number }).total, j: await a.aksiSekali("simpan_nota", CV, kunci, muat((j1.rincian as { total: number }).total)) };
}

describe("the cart's payload (pure)", () => {
  it("'campur' sends two rows: the cash part with no change, the rest by transfer with the reference", async () => {
    const a = await siap();
    const s = await satuanDari(a, CV, "HPL-0001");
    const k = { ...keranjangKosong(kunciBaru()), metode: "campur" as const, tunaiCampur: 50_000, referensi: " TRF-CONTOH-1 " };
    k.baris = tambahBaris([], { barangId: s.barangId, satuanJualId: s.satuanJualId, tokoId: CV, qty: "1" });
    const h = hitungKeranjang(k, () => s);
    expect(h.total).toBe(185_000);
    const m = muatanNota(k, h, { mintaCetak: false, perangkat: "PC kasir" });
    expect(m.pembayaran).toEqual([
      { metode: "tunai", jumlah: 50_000, uang_diterima: 50_000, referensi: null },
      { metode: "transfer", jumlah: 135_000, uang_diterima: null, referensi: "TRF-CONTOH-1" },
    ]);
    expect(m.persetujuan_tempo_id).toBeNull();
    // one method is unchanged
    expect(muatanNota({ ...k, metode: "transfer" }, h, { mintaCetak: false, perangkat: null }).pembayaran)
      .toEqual([{ metode: "transfer", jumlah: 185_000, uang_diterima: null, referensi: "TRF-CONTOH-1" }]);
  });
  it("a held 'campur' cart comes back on one method, Tunai, with no cash part (the split is not carried)", async () => {
    const a = await siap();
    const s = await satuanDari(a, CV, "HPL-0001");
    const k = { ...keranjangKosong(kunciBaru()), metode: "campur" as const, tunaiCampur: 50_000, referensi: "TRF-CONTOH-1" };
    k.baris = tambahBaris([], { barangId: s.barangId, satuanJualId: s.satuanJualId, tokoId: CV, qty: "1" });
    const { versi: _v, ...ditahan } = muatanNota(k, hitungKeranjang(k, () => s), { mintaCetak: false, perangkat: null });
    const lagi = dariMuatan(ditahan as M, kunciBaru(), CV);
    expect([lagi.metode, lagi.tunaiCampur, lagi.referensi]).toEqual(["tunai", null, ""]);
  });
  it("the cash part must be above 0 and below the total", () => {
    expect(galatCampur(null, 185_000)).toBe(PESAN_TUNAI);
    expect(galatCampur(0, 185_000)).toBe(PESAN_TUNAI);
    expect(galatCampur(185_000, 185_000)).toBe(PESAN_TUNAI);
    expect(galatCampur(200_000, 185_000)).toBe(PESAN_TUNAI);
    expect(galatCampur(1, 185_000)).toBeNull();
    expect(galatCampur(184_999, 185_000)).toBeNull();
  });
});

describe("the fake backend takes several rows as simpan_nota does", () => {
  it("two rows of exact amounts; the drawer's expected cash rises by the cash part only; replay writes nothing again", async () => {
    const a = await siap();
    const { kunci, total, j } = await jualCampur(a, 50_000);
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    const n = (j.data as { nota: NotaLengkap }).nota;
    expect(total).toBe(185_000);
    expect(n.pembayaran.map((p) => [p.jenis, p.metode, p.jumlah, p.uang_diterima, p.kembalian, p.referensi])).toEqual([
      ["pada_nota", "tunai", 50_000, 50_000, 0, null], ["pada_nota", "transfer", 135_000, null, null, "TRF-CONTOH-1"]]);
    expect((await a.sesiKasAktif(CV)).sesi).toMatchObject({ penjualanTunai: 50_000, uangSeharusnya: 150_000 });
    const ulang = await a.aksiSekali("simpan_nota", CV, kunci, muatanTunai(await satuanDari(a, CV, "HPL-0001"), "1", total, { pembayaran: bayarCampur(50_000, total, "TRF-CONTOH-1") }));
    expect((ulang.data as { nota: NotaLengkap }).nota.id).toBe(n.id);
    expect((await a.sesiKasAktif(CV)).sesi).toMatchObject({ uangSeharusnya: 150_000 });
    expect((await a.riwayat(CV, "2026-12-07", "2026-12-07", 50, 0)).find((r) => r.notaId === n.id)?.metode).toBe("transfer,tunai");
  });
  it("the refusals: BAYAR_CAMPUR_BELUM with the switch off, BAYAR_TIDAK_SAMA_TOTAL, METODE_TIDAK_AKTIF, UANG_KURANG; nothing in the drawer", async () => {
    const mati = await siap(false);
    expect((await jualCampur(mati, 50_000)).j.kode).toBe("BAYAR_CAMPUR_BELUM");
    const a = await siap();
    expect((await jualCampur(a, 0, [{ metode: "tunai", jumlah: 50_000, uang_diterima: 50_000, referensi: null },
      { metode: "transfer", jumlah: 134_999, uang_diterima: null, referensi: null }])).j).toMatchObject({ kode: "BAYAR_TIDAK_SAMA_TOTAL", rincian: { total: 185_000, dibayar: 184_999 } });
    expect((await jualCampur(a, 0, [{ metode: "tunai", jumlah: 50_000, uang_diterima: 40_000, referensi: null },
      { metode: "transfer", jumlah: 135_000, uang_diterima: null, referensi: null }])).j.kode).toBe("UANG_KURANG");
    a.toko.find((t) => t.id === CV)!.transferAktif = false;
    expect((await jualCampur(a, 50_000)).j).toMatchObject({ kode: "METODE_TIDAK_AKTIF", rincian: { metode: "transfer" } });
    expect((await a.sesiKasAktif(CV)).sesi).toMatchObject({ penjualanTunai: 0, uangSeharusnya: 100_000 });
  });
  it("the rows come back tunai first even when the payload sends the transfer first (as _nota_json orders them)", async () => {
    const a = await siap();
    const { j } = await jualCampur(a, 0, undefined, true);
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    const n = (j.data as { nota: NotaLengkap }).nota;
    expect(n.pembayaran.map((p) => p.metode)).toEqual(["tunai", "transfer"]);
    expect(notaUntukCetak(n).pembayaran[0]).toEqual({ label: "Tunai", nilai: "50.000" });
  });
  it("only one tunai row + one transfer row: two of one method, tempo with anything, three rows are BAYAR_CAMPUR_BELUM {sebab: 'kombinasi'}", async () => {
    const a = await siap();
    const r = (metode: string, jumlah: number) => ({ metode, jumlah, uang_diterima: null, referensi: null });
    for (const bayar of [[r("tunai", 85_000), r("tunai", 100_000)], [r("transfer", 85_000), r("transfer", 100_000)],
      [r("tunai", 85_000), r("tempo", 100_000)], [r("tunai", 50_000), r("transfer", 35_000), r("transfer", 100_000)]]) {
      expect((await jualCampur(a, 0, bayar)).j).toMatchObject({ kode: "BAYAR_CAMPUR_BELUM", rincian: { sebab: "kombinasi" } });
    }
    expect((await a.sesiKasAktif(CV)).sesi).toMatchObject({ penjualanTunai: 0 });
  });
  it("the print layout has both lines: the cash part (received, change 0) and the transfer part with its reference", async () => {
    const a = await siap();
    const n = ((await jualCampur(a, 50_000)).j.data as { nota: NotaLengkap }).nota;
    expect(notaUntukCetak(n).pembayaran).toEqual([
      { label: "Tunai", nilai: "50.000" }, { label: "Diterima", nilai: "50.000" }, { label: "Kembali", nilai: "0" },
      { label: "Transfer", nilai: "135.000" }, { label: "Ref.", nilai: "TRF-CONTOH-1" },
    ]);
  });
});

/** Adds HPL-0001 to the cart by its code. */
async function tambahHpl(u: U) {
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  await u.type(cari, "HPL-0001");
  await screen.findByRole("option", { name: /HPL Putih/ });
  await u.keyboard("{Enter}");
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
}
const simpan = (u: U) => u.click(screen.getByRole("button", { name: "Simpan (F9)" }));

describe("the Kasir screen", () => {
  it("offers 'Tunai + Transfer' only where the store allows it", async () => {
    const u = userEvent.setup();
    pasang(await siap(false));
    await tambahHpl(u);
    expect(screen.getByRole("button", { name: "Tunai" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Tunai + Transfer" })).toBeNull();
  });

  it("blocks Simpan until the cash part is above 0 and below the total and the reference is typed; then saves both parts and the drawer takes the cash part", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await tambahHpl(u);
    await u.click(screen.getByRole("button", { name: "Tunai + Transfer" }));
    const area = screen.getByTestId("bayar-campur");
    // nothing typed
    await simpan(u);
    expect(await screen.findByText(PESAN_TUNAI)).toBeTruthy();
    // the whole total in cash is not a mixed payment
    await u.type(within(area).getByLabelText("Tunai"), "185000");
    await simpan(u);
    await waitFor(() => expect(screen.getAllByText(PESAN_TUNAI).length).toBeGreaterThan(0));
    expect(within(area).getByTestId("transfer-campur").textContent).toBe("-");
    expect(log(a, "simpan_nota")).toHaveLength(0);
    // 50.000 in cash: the rest, 135.000, by transfer; the reference first
    await u.clear(within(area).getByLabelText("Tunai"));
    await u.type(within(area).getByLabelText("Tunai"), "50000");
    await waitFor(() => expect(within(area).getByTestId("transfer-campur").textContent).toBe("Rp 135.000"));
    await simpan(u);
    expect(await screen.findByText("Isi referensi transfer")).toBeTruthy();
    expect(log(a, "simpan_nota")).toHaveLength(0);
    await u.type(within(area).getByLabelText("Referensi transfer"), "TRF-CONTOH-9");
    await simpan(u);
    expect(await screen.findByTestId("nomor-nota")).toBeTruthy();
    const kirim = log(a, "simpan_nota");
    expect(kirim).toHaveLength(1);
    expect(kirim[0]!.muatan.pembayaran).toEqual([
      { metode: "tunai", jumlah: 50_000, uang_diterima: 50_000, referensi: null },
      { metode: "transfer", jumlah: 135_000, uang_diterima: null, referensi: "TRF-CONTOH-9" },
    ]);
    expect(kirim[0]!.muatan.total_tampil).toBe(185_000);
    // the drawer: modal 100.000 + the cash part 50.000
    expect((await a.sesiKasAktif(CV)).sesi).toMatchObject({ penjualanTunai: 50_000, uangSeharusnya: 150_000 });
    // the printed nota shows both parts
    const [n] = await a.notaByKunci(CV, kirim[0]!.kunci);
    expect(n!.pembayaran.map((p) => [p.metode, p.jumlah])).toEqual([["tunai", 50_000], ["transfer", 135_000]]);
  });
});

describe("Riwayat", () => {
  it("shows a mixed nota's methods as 'Tunai + Transfer'; a single method as before", async () => {
    const a = await siap();
    const n = ((await jualCampur(a, 50_000)).j.data as { nota: NotaLengkap }).nota;
    const s = await satuanDari(a, CV, "LEM-0001");
    const k = kunciBaru();
    const j1 = await a.aksiSekali("simpan_nota", CV, k, muatanTunai(s, "1", 1));
    const total = (j1.rincian as { total: number }).total;
    const satu = ((await a.aksiSekali("simpan_nota", CV, k, muatanTunai(s, "1", total))).data as { nota: NotaLengkap }).nota;
    pasang(a, "/riwayat");
    const tabel = await screen.findByRole("table", { name: "Daftar nota" });
    const baris = (nomor: string) => within(tabel).getByText(nomor).closest("tr")!;
    await waitFor(() => expect(within(tabel).getByText(n.nomor)).toBeTruthy());
    expect(within(baris(n.nomor)).getByText("Tunai + Transfer")).toBeTruthy();
    expect(within(baris(satu.nomor)).getByText("tunai")).toBeTruthy();
  });
});

describe("Laporan penjualan with a method filter", () => {
  it("a mixed nota's lines are marked 'Tunai + Transfer' with a note that they carry the whole nota; Harian gives each part under its own method", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const n = ((await jualCampur(a, 50_000)).j.data as { nota: NotaLengkap }).nota;
    pasang(a, "/laporan/penjualan");
    const tanggal = async (label: string) => fireEvent.change(await screen.findByLabelText(label), { target: { value: "2026-12-07" } });
    await tanggal("Dari");
    await tanggal("Sampai");
    await u.selectOptions(screen.getByLabelText("Metode"), "tunai");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    const tabel = await screen.findByRole("table", { name: "Laporan penjualan" });
    const baris = within(tabel).getByText(n.nomor).closest("tr")!;
    expect(within(baris).getByText("Tunai + Transfer")).toBeTruthy();
    expect(screen.getByTestId("catatan-campur").textContent).toContain("jumlah seluruh nota");
    // the whole nota once (not split): its full amount
    expect(screen.getByTestId("total-Jumlah penjualan").textContent).toBe("Rp 185.000");
    // the money per method is in Harian: 50.000 tunai and 135.000 transfer, 185.000 in all
    await u.click(screen.getByRole("tab", { name: "Harian" }));
    await tanggal("Dari");
    await tanggal("Sampai");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    const harian = await screen.findByRole("table", { name: "Laporan penjualan harian" });
    const masuk = (m: string) => within(within(harian).getByText(m).closest("tr")!).getAllByText(/Rp/)[0]!.textContent;
    expect(masuk("tunai")).toBe("Rp 50.000");
    expect(masuk("transfer")).toBe("Rp 135.000");
    expect(screen.getByTestId("total-Uang masuk (tunai + transfer)").textContent).toBe("Rp 185.000");
  });
});
