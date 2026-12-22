// [rev 3.53] (decisions 389-392, 398) Paying a commission at once (phase K3b): after a sale with a commission the after-save screen offers
// "Bayar komisi sekarang?" with the bruto, the PPh 21 withheld and what the tukang receives (potongKomisi of that store's tax row);
// "Bayar dari laci" sends bayar_komisi in the nota's store with a key of its own; the refusals have their own words; nothing of it is
// printed; the fake backend's bayar_komisi / batalkan_bayar_komisi follow the database's rules; the cash-out form no longer offers
// "Komisi dibayar". [rev 3.54] (decision 400) A cashier's payment goes through the owner's approval here too (the approval itself:
// komisi-persetujuan.test.tsx). Every name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { potongKomisi } from "@pos/hitung";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { pajakBerlaku } from "../src/data/keranjang.ts";
import { teksTarifPph } from "../src/komponen/BayarKomisi.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { rupiah } from "../src/data/waktu.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";
import { hitungKomisi } from "@pos/hitung";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell
const ANDI = "0c0f0000-0000-4000-8000-c00000000001";   // "Pak Andi Tukang": tier tukang in CV
const PROYEK_NAMA = "Rumah Contoh Adib";
const PKP_CV = { pkp: true, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 1200, dpp_pembilang: 11, dpp_penyebut: 12 } as const;

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

async function siap(toko: string[] = [CV], email = "kasir@contoh.test") {
  const a = new AdapterPalsu({ sekarang: () => FEB });
  await a.masuk(email, "sandi123");
  for (const t of toko) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
const dalam = (a: AdapterPalsu) => a as unknown as { pelanggan: { id: string; syarat: Record<string, unknown>; jenisIdentitas: string | null; nomorIdentitas: string | null }[];
  barang: { kode: string; satuan: { harga: Record<string, number> }[] }[] };
/** Pak Andi has a 16-digit NIK, so PPh 21 may be withheld from his payments. */
const beriNik = (a: AdapterPalsu) => { const p = dalam(a).pelanggan.find((x) => x.id === ANDI)!; p.jenisIdentitas = "nik"; p.nomorIdentitas = "3201010101010001"; };
function pasang(a: AdapterPalsu, awal = "/kasir") {
  return render(
    <MemoryRouter initialEntries={[awal]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
async function proyekDi(a: AdapterPalsu) {
  const j = await a.aksiSekali("simpan_proyek", CV, kunciBaru(), { versi: 1, proyek: { nama: PROYEK_NAMA, tukang_id: ANDI, pemilik_rumah: "Pak Adib Contoh" } });
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
}
async function tambah(u: U, kode: string, nama: RegExp, baris: number) {
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  await u.clear(cari);
  await u.type(cari, kode);
  await screen.findByRole("option", { name: nama });
  await u.keyboard("{Enter}");
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(baris));
}
const hpl = (u: U, baris = 1) => tambah(u, "HPL-0001", /HPL Putih/, baris);
const cat = (u: U, baris = 2) => tambah(u, "CAT-0005", /Cat Tembok/, baris);
const proses = (u: U) => u.click(screen.getByRole("button", { name: "Proses (F9)" }));
async function pilihProyek(u: U) {
  await u.click(screen.getByRole("button", { name: /^(Pilih|Ganti) proyek$/ }));
  const d = await screen.findByRole("dialog", { name: "Pilih proyek" });
  await u.click(await within(d).findByRole("button", { name: new RegExp(PROYEK_NAMA) }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Pilih proyek" })).toBeNull());
  await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toMatch(/Rp/));
}
const panel = () => screen.findByRole("region", { name: "Bayar komisi sekarang?" });
/** The owner approves in the dialog "Bayar dari laci" opened for a cashier: the request (reason prefilled), then the owner's PIN. */
async function setujui(u: U) {
  const d = await screen.findByRole("dialog", { name: "Persetujuan" });
  await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
  const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
  await waitFor(() => expect(within(pilih).getAllByRole("option")).toHaveLength(2));
  await u.selectOptions(pilih, "uid-pemilik-1");
  await u.type(within(d).getByLabelText("PIN penyetuju"), "222222");
  await u.click(within(d).getByRole("button", { name: "Setujui" }));
}
/** The id of the owner's approval of this bayar_komisi payload: asked by the signed-in cashier, decided with the owner's PIN. */
async function persetujuanPemilik(a: AdapterPalsu, muatan: M, toko = CV): Promise<string> {
  const { versi: _v, ...rincian } = muatan;
  const m = await a.aksiSekali("minta_persetujuan", toko, kunciBaru(), { versi: 1, jenis_aksi: "komisi", nota_id: null, alasan: "Contoh", rincian });
  expect(m.ok, JSON.stringify([m.kode, m.rincian])).toBe(true);
  const id = (m.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
  const p = await a.putuskanPersetujuan({ toko, kunci: kunciBaru(), permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-pemilik-1", pin: "222222" });
  expect(p.ok, JSON.stringify([p.kode, p.rincian])).toBe(true);
  return id;
}
/** bayar_komisi as the till sends it: when refused for want of the owner's approval, it is had and the same payload sent again with its id
 *  under the same key. Every other answer is returned as it is. */
async function bayarDisetujui(a: AdapterPalsu, muatan: M, toko = CV) {
  const kunci = kunciBaru();
  const j = await a.aksiSekali("bayar_komisi", toko, kunci, muatan);
  if (j.kode !== "MUATAN_TIDAK_VALID" || (j.rincian as M | null)?.kolom !== "persetujuan_id") return j;
  return a.aksiSekali("bayar_komisi", toko, kunci, { ...muatan, persetujuan_id: await persetujuanPemilik(a, muatan, toko) });
}
const uangLaci = async (a: AdapterPalsu, toko = CV) => (await a.sesiKasAktif(toko)).sesi!.uangSeharusnya;
const bruto1 = () => hitungKomisi({ pajak: PKP_CV, selisih_penuh: false, baris: [{ jumlah: 185_000, qty: "1", harga_dasar: 178_000 }] }).komisi;
/** One sheet of HPL-0001 for the project's tukang, saved: the commission is paid at once from the after-save screen. */
async function jualSatu(u: U, a: AdapterPalsu) {
  await proyekDi(a);
  pasang(a);
  await hpl(u);
  await pilihProyek(u);
  await proses(u);
  return panel();
}

describe("the panel after the sale", () => {
  it("shows the three figures of a PKP store (bruto, PPh 21 at the rate of the tax row, what the tukang receives) beside the printed nota, which says nothing about commission", async () => {
    const u = userEvent.setup();
    const a = await siap();
    beriNik(a);
    const p = await jualSatu(u, a);
    const bruto = bruto1();
    const { pph21, neto } = potongKomisi(bruto, 50, 500);
    expect(pph21).toBeGreaterThan(0);
    expect(within(p).getByText("Komisi Pak Andi Tukang")).toBeTruthy();
    expect(within(p).queryByText(/Komisi Pak Andi Tukang ·/)).toBeNull();   // one store: no store name
    expect(within(p).getByTestId("komisi-bruto").textContent).toBe(`Komisi: ${rupiah(bruto)}`);
    expect(within(p).getByTestId("komisi-pph").textContent).toBe(`PPh 21 (2,5 %): ${rupiah(pph21)}`);
    expect(within(p).getByTestId("komisi-neto").textContent).toBe(`Diterima tukang: ${rupiah(neto)}`);
    expect(within(p).getByRole("button", { name: "Bayar dari laci" })).toBeTruthy();
    expect(within(p).getByRole("button", { name: "Nanti" })).toBeTruthy();
    // the nota can be printed as usual; the receipt holds no word of the commission and the panel is not on the paper
    const kertas = await screen.findByTestId("kertas-nota");
    expect(kertas.textContent).not.toMatch(/komisi/i);
    expect(kertas.contains(p)).toBe(false);
    expect(screen.getByRole("button", { name: "Cetak" })).toBeTruthy();
    expect(log(a, "bayar_komisi")).toHaveLength(0);
  });

  it("no panel when the nota carries no commission", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await proses(u);
    await screen.findByTestId("kertas-nota");
    expect(screen.queryByRole("region", { name: "Bayar komisi sekarang?" })).toBeNull();
  });

  it("without PPh 21 (a tax row at 0 %) the PPh 21 line is left out", async () => {
    const u = userEvent.setup();
    const a = await siap();
    a.beli.pajak[CV]![0]!.komisiTarifBp = 0;
    const p = await jualSatu(u, a);
    expect(within(p).getByTestId("komisi-bruto").textContent).toBe(`Komisi: ${rupiah(bruto1())}`);
    expect(within(p).queryByTestId("komisi-pph")).toBeNull();
    expect(within(p).getByTestId("komisi-neto").textContent).toBe(`Diterima tukang: ${rupiah(bruto1())}`);
  });
});

describe("Bayar dari laci", () => {
  it("pays once from the drawer: one payment in the fake, the expected cash falls by the neto, the confirmation is shown and a second press cannot pay again", async () => {
    const u = userEvent.setup();
    const a = await siap();
    beriNik(a);
    const p = await jualSatu(u, a);
    const bruto = bruto1();
    const { pph21, neto } = potongKomisi(bruto, 50, 500);
    const sebelum = await uangLaci(a);
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await setujui(u);
    await within(p).findByText(`Komisi sudah dibayar: ${rupiah(neto)} dari laci.`);
    expect(within(p).queryByRole("button", { name: "Bayar dari laci" })).toBeNull();
    expect(await uangLaci(a)).toBe(sebelum - neto);
    const kirim = log(a, "bayar_komisi");
    expect(kirim).toHaveLength(2);   // refused for want of the approval, then sent with it under the same key
    expect(kirim[1]!.kunci).toBe(kirim[0]!.kunci);
    const nota = (await a.notaByKunci(CV, log(a, "simpan_nota")[0]!.kunci))[0]!;
    const muatan = { versi: 1, penerima_id: ANDI, bruto, tempat: "laci", nota_id: nota.id, catatan: null, neto_tampil: neto };
    expect(kirim.map((l) => l.muatan)).toEqual([muatan, { ...muatan, persetujuan_id: expect.any(String) }]);
    const bayar = a.komisi.daftarBayar(CV);
    expect(bayar).toHaveLength(1);
    expect(bayar[0]).toMatchObject({ penerimaId: ANDI, bruto, pph21, neto, tempat: "laci", notaId: nota.id, penerimaNama: "Pak Andi Tukang" });
    expect(a.komisi.saldo(CV, ANDI)).toBe(0);
    // the drawer row is the money row of the payment, named after the tukang
    const baris = (await a.sesiKasAktif(CV)).mutasi.filter((x) => x.jenis === "komisi_dibayar");
    expect(baris.map((x) => [x.jumlah, x.catatan])).toEqual([[-neto, "Komisi Pak Andi Tukang"]]);
    expect(log(a, "bayar_komisi")).toHaveLength(2);
  });

  it("\"Nanti\" pays nothing and closes the panel; the nota can still be printed", async () => {
    const u = userEvent.setup();
    const a = await siap();
    beriNik(a);
    const p = await jualSatu(u, a);
    const sebelum = await uangLaci(a);
    await u.click(within(p).getByRole("button", { name: "Nanti" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Bayar komisi sekarang?" })).toBeNull());
    expect(log(a, "bayar_komisi")).toHaveLength(0);
    expect(await uangLaci(a)).toBe(sebelum);
    expect(screen.getByRole("button", { name: "Cetak" })).toBeTruthy();
  });

  it("KOMISI_MELEBIHI_SALDO: the balance is lower than the commission, the lower amount is offered with its figures recomputed and paid with a new payload", async () => {
    const u = userEvent.setup();
    const a = await siap();
    beriNik(a);
    const p = await jualSatu(u, a);
    const bruto = bruto1();
    // part of the commission is paid elsewhere meanwhile (the owner's menu): only `sisa` is left
    const nota = (await a.notaByKunci(CV, log(a, "simpan_nota")[0]!.kunci))[0]!;
    const { neto: netoAwal } = potongKomisi(1_000, 50, 500);
    const lain = await bayarDisetujui(a, { versi: 1, penerima_id: ANDI, bruto: 1_000, tempat: "laci", nota_id: nota.id, catatan: null, neto_tampil: netoAwal });
    expect(lain.ok, JSON.stringify([lain.kode, lain.rincian])).toBe(true);
    const sisa = bruto - 1_000;
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await within(p).findByText(`Saldo komisi Pak Andi Tukang hanya ${rupiah(sisa)}.`);
    const { pph21, neto } = potongKomisi(sisa, 50, 500);
    expect(within(p).getByTestId("komisi-bruto").textContent).toBe(`Komisi: ${rupiah(sisa)}`);
    expect(within(p).getByTestId("komisi-pph").textContent).toBe(`PPh 21 (2,5 %): ${rupiah(pph21)}`);
    expect(within(p).getByTestId("komisi-neto").textContent).toBe(`Diterima tukang: ${rupiah(neto)}`);
    expect(a.komisi.daftarBayar(CV)).toHaveLength(1);
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await setujui(u);
    await within(p).findByText(`Komisi sudah dibayar: ${rupiah(neto)} dari laci.`);
    const kirim = log(a, "bayar_komisi").filter((l) => l.kunci !== lain.kunci);
    expect(kirim.map((l) => (l.muatan as M).bruto)).toEqual([bruto, sisa, sisa]);
    expect(kirim[0]!.kunci).not.toBe(kirim[1]!.kunci);   // a new payload is a new request key
    expect(kirim[2]!.kunci).toBe(kirim[1]!.kunci);   // the approval's id goes under the refused key
    expect(a.komisi.saldo(CV, ANDI)).toBe(0);
  });

  it("KOMISI_MELEBIHI_SALDO with nothing left: it says so and the row closes", async () => {
    const u = userEvent.setup();
    const a = await siap();
    beriNik(a);
    const p = await jualSatu(u, a);
    const nota = (await a.notaByKunci(CV, log(a, "simpan_nota")[0]!.kunci))[0]!;
    const { neto: netoPenuh } = potongKomisi(bruto1(), 50, 500);
    const lain = await bayarDisetujui(a, { versi: 1, penerima_id: ANDI, bruto: bruto1(), tempat: "laci", nota_id: nota.id, catatan: null, neto_tampil: netoPenuh });
    expect(lain.ok).toBe(true);
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await within(p).findByText("Tidak ada saldo komisi yang bisa dibayar.");
    expect(within(p).queryByRole("button", { name: "Bayar dari laci" })).toBeNull();
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();   // refused for the balance: no approval is asked
    expect(log(a, "bayar_komisi").filter((l) => l.kunci !== lain.kunci)).toHaveLength(1);
  });

  it("KOMISI_BERUBAH: the new figures are shown and the next press sends them with a new key", async () => {
    const u = userEvent.setup();
    const a = await siap();
    beriNik(a);
    const p = await jualSatu(u, a);
    const bruto = bruto1();
    // the owner changes the rate behind the screen: PPh 21 at 5 % of the base now
    a.beli.pajak[CV]![0]!.komisiDasarPersen = 100;
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await waitFor(() => expect(within(p).getByTestId("komisi-pph").textContent).toBe(`PPh 21 (5 %): ${rupiah(potongKomisi(bruto, 100, 500).pph21)}`));
    expect(within(p).getByTestId("komisi-neto").textContent).toBe(`Diterima tukang: ${rupiah(potongKomisi(bruto, 100, 500).neto)}`);
    expect(within(p).getByRole("alert").textContent).toContain("KOMISI_BERUBAH");
    expect(a.komisi.daftarBayar(CV)).toHaveLength(0);
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    await setujui(u);
    await within(p).findByText(`Komisi sudah dibayar: ${rupiah(potongKomisi(bruto, 100, 500).neto)} dari laci.`);
    const kirim = log(a, "bayar_komisi");
    expect(kirim).toHaveLength(3);
    expect(kirim[0]!.kunci).not.toBe(kirim[1]!.kunci);
    expect(kirim[2]!.kunci).toBe(kirim[1]!.kunci);
    expect((kirim[1]!.muatan as M).neto_tampil).toBe(potongKomisi(bruto, 100, 500).neto);
  });

  it("KOMISI_PERLU_IDENTITAS: its message is shown, nothing is paid, and the commission stays to be paid later", async () => {
    const u = userEvent.setup();
    const a = await siap();   // Pak Andi has no NIK or NPWP
    const p = await jualSatu(u, a);
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    const galat = await within(p).findByRole("alert");
    expect(galat.textContent).toContain("Tukang ini belum punya NIK atau NPWP 16 angka.");
    expect(galat.textContent).toContain("KOMISI_PERLU_IDENTITAS");
    expect(a.komisi.daftarBayar(CV)).toHaveLength(0);
    expect(a.komisi.saldo(CV, ANDI)).toBe(bruto1());
    expect(within(p).getByRole("button", { name: "Bayar dari laci" })).toBeTruthy();
  });

  it("a drawer that is not open is refused with its message and pays nothing", async () => {
    const u = userEvent.setup();
    const a = await siap();
    beriNik(a);
    const p = await jualSatu(u, a);
    const dasar = a as unknown as { sesi: { tutup?: unknown; ditutupPada: string | null }[] };
    for (const s of dasar.sesi) s.ditutupPada = "2027-02-02T05:00:00Z";
    await u.click(within(p).getByRole("button", { name: "Bayar dari laci" }));
    expect((await within(p).findByRole("alert")).textContent).toContain("SESI_KAS_BELUM_DIBUKA");
    expect(a.komisi.daftarBayar(CV)).toHaveLength(0);
  });
});

describe("a two-store cart", () => {
  it("shows one row per store (with the store's name) and pays each in its own store, with that store's own rate", async () => {
    const u = userEvent.setup();
    const a = await siap([CV, TOKO2]);
    beriNik(a);
    dalam(a).pelanggan.find((x) => x.id === ANDI)!.syarat[TOKO2] = { tingkat: "tukang", tempoBoleh: false, limit: null, hari: null };
    dalam(a).barang.find((b) => b.kode === "CAT-0005")!.satuan[0]!.harga.tukang = 90_000;
    a.beli.pajak[TOKO2]![0]!.komisiTarifBp = 1000;   // Toko Dua withholds 5 %
    await proyekDi(a);
    pasang(a);
    await hpl(u);
    await cat(u);
    await u.clear(screen.getByLabelText("Qty baris 2"));
    await u.type(screen.getByLabelText("Qty baris 2"), "2{Enter}");
    await pilihProyek(u);
    await proses(u);
    const p = await panel();
    const baris = within(p).getAllByTestId("bayar-komisi-baris");
    expect(baris).toHaveLength(2);
    const cv = baris.find((b) => b.textContent!.includes("CV Contoh Jaya"))!;
    const t2 = baris.find((b) => b.textContent!.includes("Toko Contoh Dua"))!;
    expect(within(cv).getByText("Komisi Pak Andi Tukang")).toBeTruthy();
    const bCv = bruto1();
    const pCv = potongKomisi(bCv, 50, 500);
    const pT2 = potongKomisi(10_000, 50, 1000);
    expect(within(cv).getByTestId("komisi-bruto").textContent).toBe(`Komisi: ${rupiah(bCv)}`);
    expect(within(t2).getByTestId("komisi-bruto").textContent).toBe("Komisi: Rp 10.000");
    expect(within(t2).getByTestId("komisi-pph").textContent).toBe(`PPh 21 (5 %): ${rupiah(pT2.pph21)}`);
    expect(within(t2).getByTestId("komisi-neto").textContent).toBe(`Diterima tukang: ${rupiah(pT2.neto)}`);
    const awalCv = await uangLaci(a, CV);
    const awalT2 = await uangLaci(a, TOKO2);
    // Toko Dua first: only its store is paid
    await u.click(within(t2).getByRole("button", { name: "Bayar dari laci" }));
    await setujui(u);
    await within(t2).findByText(`Komisi sudah dibayar: ${rupiah(pT2.neto)} dari laci.`);
    expect(a.komisi.daftarBayar(TOKO2)).toHaveLength(1);
    expect(a.komisi.daftarBayar(CV)).toHaveLength(0);
    expect(await uangLaci(a, TOKO2)).toBe(awalT2 - pT2.neto);
    expect(await uangLaci(a, CV)).toBe(awalCv);
    await u.click(within(cv).getByRole("button", { name: "Bayar dari laci" }));
    await setujui(u);
    await within(cv).findByText(`Komisi sudah dibayar: ${rupiah(pCv.neto)} dari laci.`);
    expect(a.komisi.daftarBayar(CV)).toHaveLength(1);
    expect(await uangLaci(a, CV)).toBe(awalCv - pCv.neto);
    const kirim = log(a, "bayar_komisi").filter((l) => (l.muatan as M).persetujuan_id);
    expect(kirim).toHaveLength(2);
    // each payment names the nota of its own store
    const notas = (await Promise.all([CV, TOKO2].map((t) => a.notaByKunci(t, log(a, "simpan_keranjang")[0]!.kunci)))).flat();
    expect(kirim.map((l) => (l.muatan as M).nota_id).sort()).toEqual(notas.map((n) => n.id).sort());
  });
});

describe("the rate text of the PPh 21 line", () => {
  it("is the rate potongKomisi applies, exactly: no rounding of dasar x tarif", () => {
    expect(teksTarifPph(50, 500)).toBe("2,5");
    expect(teksTarifPph(50, 5)).toBe("0,025");
    expect(potongKomisi(1_000_000, 50, 5).pph21).toBe(250);   // 0,025 % of 1.000.000
    expect([teksTarifPph(100, 500), teksTarifPph(50, 600), teksTarifPph(50, 0), teksTarifPph(50, 505), teksTarifPph(50, 1)]).toEqual(["5", "3", "0", "2,525", "0,005"]);
  });
});

describe("the tax row in force (the till's copy of _pengaturan_pajak_berlaku)", () => {
  const r = (berlakuMulai: string, dibuatPada: string) => ({ berlakuMulai, dibuatPada });
  it("two rows of one day: the later creation wins by the real time, whatever precision the timestamp text has", () => {
    const awal = r("2027-01-15", "2026-12-20T02:00:05Z");
    const akhir = r("2027-01-15", "2026-12-20T02:00:05.5Z");
    expect(pajakBerlaku([awal, akhir], "2027-02-02")).toBe(akhir);
    expect(pajakBerlaku([akhir, awal], "2027-02-02")).toBe(akhir);
    // a later start day beats a later creation; a row not yet in force is ignored
    expect(pajakBerlaku([r("2027-01-01", "2026-12-30T00:00:00Z"), r("2027-01-15", "2026-12-01T00:00:00Z"), r("2027-03-01", "2026-12-31T00:00:00Z")], "2027-02-02")?.berlakuMulai).toBe("2027-01-15");
  });
});

describe("the cash-out form", () => {
  it("no longer offers \"Komisi dibayar\" as a kind to enter", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a, "/kas");
    await u.click(await screen.findByRole("button", { name: "Kas keluar" }));
    const pilih = screen.getByLabelText("Jenis kas keluar");
    expect(within(pilih).getAllByRole("option").map((o) => o.textContent)).toEqual(["Biaya", "Pembelian tunai", "Prive", "Lainnya"]);
    expect(a).toBeTruthy();
  });
});

describe("the fake backend follows the database's rules (bayar_komisi, batalkan_bayar_komisi, catat_kas_keluar)", () => {
  const bayar = (a: AdapterPalsu, m: M, toko = CV) => bayarDisetujui(a, { versi: 1, catatan: null, ...m }, toko);
  /** a nota of HPL-0001 for Pak Andi with his commission, saved; the balance is then `bruto1()` */
  async function notaKomisi(a: AdapterPalsu, toko = CV) {
    await proyekDi(a);
    const s = await satuanDari(a, toko, "HPL-0001");
    const kunci = kunciBaru();
    const j = await a.aksiSekali("simpan_nota", toko, kunci, muatanTunai(s, "1", 185_000, { komisi: { penerima_id: ANDI, jumlah: bruto1() } }));
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    return (j.data as { nota: { id: string } }).nota.id;
  }
  const netoDari = (b: number) => potongKomisi(b, 50, 500).neto;

  it("catat_kas_keluar refuses the kind komisi_dibayar", async () => {
    const a = await siap();
    const j = await a.aksiSekali("catat_kas_keluar", CV, kunciBaru(), { versi: 1, jenis: "komisi_dibayar", jumlah: 1_000, catatan: "tukang", persetujuan_id: null });
    expect([j.ok, j.kode, j.rincian]).toEqual([false, "KOMISI_LEWAT_MENU_KOMISI", { jenis: "komisi_dibayar" }]);
  });

  it("roles and places: kas and rekening are the owner's, the drawer needs today's open session", async () => {
    const a = await siap();
    beriNik(a);
    await notaKomisi(a);
    const m = { penerima_id: ANDI, bruto: 1_000, nota_id: null, neto_tampil: netoDari(1_000) };
    expect((await bayar(a, { ...m, tempat: "kas" })).kode).toBe("PERAN_TIDAK_BOLEH");
    expect((await bayar(a, { ...m, tempat: "rekening" })).kode).toBe("PERAN_TIDAK_BOLEH");
    expect((await bayar(a, { ...m, tempat: "laci" })).ok).toBe(true);
    // the drawer closed: SESI_KAS_BELUM_DIBUKA
    for (const x of (a as unknown as { sesi: { ditutupPada: string | null }[] }).sesi) x.ditutupPada = "2027-02-02T05:00:00Z";
    expect((await bayar(a, { ...m, tempat: "laci" })).kode).toBe("SESI_KAS_BELUM_DIBUKA");
    // the owner may pay from kas or rekening without a session, but kas must hold the neto
    await a.masuk("pemilik@contoh.test", "sandi123");
    const kas = await bayar(a, { ...m, tempat: "kas" });
    expect([kas.kode, kas.rincian]).toEqual(["SALDO_KAS_KURANG", { saldo: 0, jumlah: netoDari(1_000) }]);
    const rek = await bayar(a, { ...m, tempat: "rekening" });
    expect(rek.ok, JSON.stringify([rek.kode, rek.rincian])).toBe(true);
    expect((rek.data as { bayar_komisi: M }).bayar_komisi).toMatchObject({ tempat: "rekening", sesi_kas_id: null });
  });

  it("the recipient is never Umum; a nota_id must be of this store and name the recipient", async () => {
    const a = await siap([CV, TOKO2]);
    beriNik(a);
    const notaId = await notaKomisi(a);
    const m = { bruto: 1_000, tempat: "laci", neto_tampil: netoDari(1_000) };
    const umum = await bayar(a, { ...m, penerima_id: "00000000-0000-0000-0000-000000000001", nota_id: null });
    expect([umum.kode, umum.rincian]).toEqual(["KOMISI_PENERIMA_TIDAK_VALID", { penerima_id: "00000000-0000-0000-0000-000000000001" }]);
    const lainToko = await bayar(a, { ...m, penerima_id: ANDI, nota_id: notaId }, TOKO2);
    expect([lainToko.kode, lainToko.rincian]).toEqual(["NOTA_TIDAK_DITEMUKAN", { nota_id: notaId }]);
    const lainOrang = await bayar(a, { ...m, penerima_id: "0c0f0000-0000-4000-8000-c00000000002", nota_id: notaId });
    expect(lainOrang.kode).toBe("NOTA_TIDAK_DITEMUKAN");
    expect((await bayar(a, { ...m, penerima_id: ANDI, nota_id: notaId })).ok).toBe(true);
  });

  it("the balance bounds a payment (notas that have not ended, minus the payments not cancelled); an ended nota drops out", async () => {
    const a = await siap();
    beriNik(a);
    const notaId = await notaKomisi(a);
    const bruto = bruto1();
    const lebih = await bayar(a, { penerima_id: ANDI, bruto: bruto + 1, tempat: "laci", nota_id: notaId, neto_tampil: netoDari(bruto + 1) });
    expect([lebih.kode, lebih.rincian]).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: bruto }]);
    const j = await bayar(a, { penerima_id: ANDI, bruto: 1_000, tempat: "laci", nota_id: null, neto_tampil: netoDari(1_000) });
    expect(j.ok).toBe(true);
    expect((j.data as { saldo: number }).saldo).toBe(bruto - 1_000);
    // the nota ends: its commission leaves the balance, the payment already made stays: the balance is negative
    (a as unknown as { nota: { id: string; status: string }[] }).nota.find((n) => n.id === notaId)!.status = "dibatalkan";
    expect(a.komisi.saldo(CV, ANDI)).toBe(-1_000);
    const kosong = await bayar(a, { penerima_id: ANDI, bruto: 1, tempat: "laci", nota_id: null, neto_tampil: netoDari(1) });
    expect([kosong.kode, kosong.rincian]).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: -1_000 }]);
  });

  it("PPh 21 needs a 16-digit NIK or NPWP; the neto the screen showed must match (KOMISI_BERUBAH)", async () => {
    const a = await siap();
    await notaKomisi(a);
    const m = { penerima_id: ANDI, bruto: 6_000, tempat: "laci", nota_id: null, neto_tampil: 5_850 };
    const tanpaId = await bayar(a, m);
    expect([tanpaId.kode, tanpaId.rincian]).toEqual(["KOMISI_PERLU_IDENTITAS", { penerima_id: ANDI }]);
    // (a refused action puts the rows back as copies: the customer is looked up again each time)
    const identitas = (jenis: string, nomor: string) => { const p = dalam(a).pelanggan.find((x) => x.id === ANDI)!; p.jenisIdentitas = jenis; p.nomorIdentitas = nomor; };
    identitas("nik", "12345");
    expect((await bayar(a, m)).kode).toBe("KOMISI_PERLU_IDENTITAS");
    identitas("npwp", "0123456789012345");
    const salah = await bayar(a, { ...m, neto_tampil: 5_900 });
    expect([salah.kode, salah.rincian]).toEqual(["KOMISI_BERUBAH", { bruto: 6_000, pph21: 150, neto: 5_850 }]);
    const ok = await bayar(a, m);
    expect(ok.ok, JSON.stringify([ok.kode, ok.rincian])).toBe(true);
    expect((ok.data as { bayar_komisi: M }).bayar_komisi).toMatchObject({ bruto: 6_000, pph21: 150, neto: 5_850, dasar_persen: 50, tarif_bp: 500, tempat: "laci", penerima_nama: "Pak Andi Tukang", jenis_identitas: "npwp" });
    // a payload that is not valid
    expect((await bayar(a, { ...m, bruto: 0 })).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await bayar(a, { ...m, tempat: "dompet" })).kode).toBe("MUATAN_TIDAK_VALID");
  });

  it("PPh 21 rounding to 0 does not get round the identity: at a rate above 0 a tukang without a NIK or NPWP is refused (decision 399)", async () => {
    const a = await siap();
    await notaKomisi(a);
    expect(potongKomisi(19, 50, 500).pph21).toBe(0);
    const m = { penerima_id: ANDI, bruto: 19, tempat: "laci", nota_id: null, neto_tampil: 19 };
    const tanpaId = await bayar(a, m);
    expect([tanpaId.ok, tanpaId.kode, tanpaId.rincian]).toEqual([false, "KOMISI_PERLU_IDENTITAS", { penerima_id: ANDI }]);
    beriNik(a);
    expect((await bayar(a, m)).ok).toBe(true);
  });

  it("a nota_id that names an ended nota is refused with NOTA_SUDAH_BERAKHIR, after the check that the nota is of this store and names the recipient (decision 399)", async () => {
    const a = await siap();
    beriNik(a);
    const nota1 = await notaKomisi(a);
    const s = await satuanDari(a, CV, "HPL-0001");
    const j2 = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", 185_000, { komisi: { penerima_id: ANDI, jumlah: bruto1() } }));
    expect(j2.ok, JSON.stringify([j2.kode, j2.rincian])).toBe(true);
    const nota2 = (j2.data as { nota: { id: string } }).nota.id;
    (a as unknown as { nota: { id: string; status: string }[] }).nota.find((n) => n.id === nota1)!.status = "dibatalkan";
    const m = { penerima_id: ANDI, bruto: 1_000, tempat: "laci", neto_tampil: netoDari(1_000) };
    const berakhir = await bayar(a, { ...m, nota_id: nota1 });
    expect([berakhir.ok, berakhir.kode, berakhir.rincian]).toEqual([false, "NOTA_SUDAH_BERAKHIR", { nota_id: nota1 }]);
    // the nota-of-this-store check comes first
    const lain = await bayar(a, { ...m, penerima_id: "0c0f0000-0000-4000-8000-c00000000002", nota_id: nota1 });
    expect(lain.kode).toBe("NOTA_TIDAK_DITEMUKAN");
    expect((await bayar(a, { ...m, nota_id: nota2 })).ok).toBe(true);
  });

  it("the replay of a key answers the first answer (one payment); the owner cancels with a plus mirror row, once", async () => {
    const a = await siap();
    beriNik(a);
    await notaKomisi(a);
    const m = { versi: 1, penerima_id: ANDI, bruto: 6_000, tempat: "laci", nota_id: null, catatan: "uji", neto_tampil: 5_850 };
    const kunci = kunciBaru();
    const disetujui = { ...m, persetujuan_id: await persetujuanPemilik(a, m) };
    const satu = await a.aksiSekali("bayar_komisi", CV, kunci, disetujui);
    const dua = await a.aksiSekali("bayar_komisi", CV, kunci, disetujui);
    expect(satu.ok && dua.ok).toBe(true);
    expect(a.komisi.daftarBayar(CV)).toHaveLength(1);
    const id = (satu.data as { bayar_komisi: { id: string } }).bayar_komisi.id;
    const sebelum = await uangLaci(a);
    // a kasir may not cancel
    expect((await a.aksiSekali("batalkan_bayar_komisi", CV, kunciBaru(), { versi: 1, bayar_komisi_id: id, alasan: "salah" })).kode).toBe("PERAN_TIDAK_BOLEH");
    await a.masuk("pemilik@contoh.test", "sandi123");
    const batal = (alasan: string, bid = id) => a.aksiSekali("batalkan_bayar_komisi", CV, kunciBaru(), { versi: 1, bayar_komisi_id: bid, alasan });
    expect((await batal("  ")).kode).toBe("ALASAN_WAJIB");
    expect((await batal("salah", "0c0f0000-0000-4000-8000-c9b0000000ff")).kode).toBe("BAYAR_KOMISI_TIDAK_DITEMUKAN");
    const j = await batal("salah catat");
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    expect((j.data as { saldo: number; mutasi_uang: M }).saldo).toBe(bruto1());
    expect((j.data as { mutasi_uang: M }).mutasi_uang).toMatchObject({ jenis: "komisi_dibayar", jumlah: 5_850, catatan: "salah catat" });
    expect(await uangLaci(a)).toBe(sebelum + 5_850);
    const lagi = await batal("lagi");
    expect([lagi.kode, (lagi.rincian as M).bayar_komisi_id]).toEqual(["BAYAR_KOMISI_SUDAH_BATAL", id]);
  });
});
