// The commission panel's own guards. Against a stale decision: it acts only on a row still open and only for the approval request that is
// current (DialogPersetujuan is replaced by one that records its callbacks, so a decision can be delivered late, as a dialog that did not
// hold it back would). And a row left and opened again while its payment is on the way follows what that payment answers. Every name and
// number is invented.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { hitungKomisi, potongKomisi } from "@pos/hitung";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GalatTransport } from "../src/data/adapter.ts";
import type { KomisiBayar } from "../src/data/keranjang.ts";
import { jawabanLokal, kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { rupiah } from "../src/data/waktu.ts";
import { PanelBayarKomisi } from "../src/komponen/BayarKomisi.tsx";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { adaNiatTerbuka } from "../src/komponen/niat.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, muatanTunai, satuanDari } from "./bantu.ts";

interface Props { rincian: Record<string, unknown>; onDisetujui: (id: string) => void; onTutup: () => void }
const dialog = vi.hoisted(() => ({ semua: [] as unknown[] }));
vi.mock("../src/komponen/Persetujuan.tsx", async (asli) => ({
  ...(await asli<typeof import("../src/komponen/Persetujuan.tsx")>()),
  DialogPersetujuan: (p: unknown) => { dialog.semua.push(p); return <div role="dialog" aria-label="Persetujuan" />; },
}));
const dialogKini = () => dialog.semua.at(-1) as Props;

const FEB = new Date("2027-02-02T03:00:00Z");
const ANDI = "0c0f0000-0000-4000-8000-c00000000001";
const PKP_CV = { pkp: true, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 1200, dpp_pembilang: 11, dpp_penyebut: 12 } as const;
const BRUTO = hitungKomisi({ pajak: PKP_CV, selisih_penuh: false, baris: [{ jumlah: 185_000, qty: "1", harga_dasar: 178_000 }] }).komisi;
const DIBAYAR = `Komisi sudah dibayar: ${rupiah(potongKomisi(BRUTO, 50, 500).neto)} dari laci.`;
const BELUM = "Komisi belum dibayar; masuk saldo Pak Andi Tukang.";

beforeEach(() => {
  dialog.semua.length = 0;
  pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 };
  vi.useFakeTimers({ toFake: ["Date"], now: FEB, shouldAdvanceTime: true });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); pengaturanKirim.opsi = {}; sessionStorage.clear(); });

/** A saved nota with a commission for Pak Andi and the panel for it; the cashier presses Bayar, which asks for the approval. */
async function siap(tekan = true) {
  const a = new AdapterPalsu({ sekarang: () => FEB });
  await a.masuk("kasir@contoh.test", "sandi123");
  expect((await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 })).ok).toBe(true);
  const p = (a as unknown as { pelanggan: { id: string; jenisIdentitas: string | null; nomorIdentitas: string | null }[] }).pelanggan.find((x) => x.id === ANDI)!;
  p.jenisIdentitas = "nik";
  p.nomorIdentitas = "3201010101010001";
  localStorage.setItem("pos:perangkat", "PC kasir");
  const s = await satuanDari(a, CV, "HPL-0001");
  const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", 185_000, { komisi: { penerima_id: ANDI, jumlah: BRUTO } }));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  const nota = (j.data as { nota: { id: string; nomor: string } }).nota;
  const items: KomisiBayar[] = [{
    notaId: nota.id, notaNomor: nota.nomor, tokoId: CV, tokoNama: null, penerimaId: ANDI, penerimaNama: "Pak Andi Tukang", bruto: BRUTO,
    pajak: { pajak: PKP_CV, selisihPenuh: false, dasarPersen: 50, tarifBp: 500, kunci: "" },
  }];
  const penyimpan = new PenyimpanMemori();
  const layar = (tampil: boolean) => <MemoryRouter><PenyediaApp adapter={a} penyimpan={penyimpan} projek="uji">{tampil ? <PanelBayarKomisi items={items} /> : null}</PenyediaApp></MemoryRouter>;
  const r = render(layar(true));
  /** The print view is left and opened again. */
  const bukaLagi = async () => { await act(async () => r.rerender(layar(false))); await act(async () => r.rerender(layar(true))); };
  const u = userEvent.setup();
  const tekanBayar = async () => {
    const t = await screen.findByRole("button", { name: "Bayar dari laci" });
    await waitFor(() => expect(t.matches(":disabled")).toBe(false));
    await u.click(t);
    await screen.findByRole("dialog", { name: "Persetujuan" });
  };
  /** A request of the dialog open now, decided by the owner. */
  const disetujui = async () => {
    const m = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "komisi", nota_id: null, alasan: "Contoh", rincian: dialogKini().rincian });
    expect(m.ok, JSON.stringify([m.kode, m.rincian])).toBe(true);
    const id = (m.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
    expect((await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-pemilik-1", pin: "222222" })).ok).toBe(true);
    return id;
  };
  const datang = (d: Props, id: string) => act(async () => { d.onDisetujui(id); await new Promise((r) => setTimeout(r, 100)); });
  const panel = () => screen.getByRole("region", { name: "Bayar komisi sekarang?" });
  const dikirim = () => a.log.filter((l) => l.aksi === "bayar_komisi").length;
  if (tekan) await tekanBayar();
  return { a, u, tekanBayar, disetujui, datang, panel, dikirim, bukaLagi };
}

it("a decision that arrives after the dialog was closed pays nothing", async () => {
  const x = await siap();
  const d = dialogKini();
  const id = await x.disetujui();
  await act(async () => d.onTutup());
  expect(within(x.panel()).getByText(BELUM)).toBeTruthy();
  await x.datang(d, id);
  expect(x.a.komisi.daftarBayar(CV)).toHaveLength(0);
  expect(x.dikirim()).toBe(1);
  expect(within(x.panel()).getByText(BELUM)).toBeTruthy();
});

it("an earlier request's decision is ignored while a new one is open", async () => {
  const x = await siap();
  const d = dialogKini();
  const id = await x.disetujui();
  await act(async () => d.onTutup());
  await x.tekanBayar();
  await x.datang(d, id);
  expect(x.a.komisi.daftarBayar(CV)).toHaveLength(0);
  expect(screen.queryByRole("dialog", { name: "Persetujuan" })).not.toBeNull();
});

it("a paid row is not sent again nor rewritten by a late decision of an earlier request", async () => {
  const x = await siap();
  const lama = dialogKini();
  const idLama = await x.disetujui();
  await act(async () => lama.onTutup());
  await x.tekanBayar();
  const baru = dialogKini();
  await x.datang(baru, await x.disetujui());
  await within(x.panel()).findByText(DIBAYAR);
  await x.datang(lama, idLama);
  await x.datang(baru, idLama);
  expect(x.dikirim()).toBe(3);   // the two requests' own first sends and the approved one
  expect(x.a.komisi.daftarBayar(CV)).toHaveLength(1);
  expect(within(x.panel()).getByText(DIBAYAR)).toBeTruthy();
  expect(within(x.panel()).queryByText("Tidak ada saldo komisi yang bisa dibayar.")).toBeNull();
});

/** The next bayar_komisi call is held until the returned function is called, then answered by `jawab` (the fake itself when absent). */
function tahanBayar(a: AdapterPalsu, jawab?: (kunci: string) => unknown) {
  const asli = a.aksiSekali.bind(a);
  let lepas!: () => void;
  const gerbang = new Promise<void>((r) => { lepas = r; });
  let pertama = true;
  vi.spyOn(a, "aksiSekali").mockImplementation(async (...m) => {
    if (!pertama || m[0] !== "bayar_komisi") return asli(...m);
    pertama = false;
    await gerbang;
    return (jawab ? jawab(m[2]) : asli(...m)) as ReturnType<typeof asli>;
  });
  return () => act(async () => { lepas(); await new Promise((r) => setTimeout(r, 100)); });
}
const tombolPanel = (p: HTMLElement) => within(p).queryByRole("button", { name: "Bayar dari laci" });

it("left and opened again while paying: the reopened row follows a refusal that closes it", async () => {
  const x = await siap(false);
  const lepas = tahanBayar(x.a, (kunci) => jawabanLokal("bayar_komisi", kunci, "KOMISI_MELEBIHI_SALDO", { saldo: 0 }));
  const t = await screen.findByRole("button", { name: "Bayar dari laci" });
  await x.u.click(t);
  await x.bukaLagi();
  await lepas();
  expect(within(x.panel()).getByText("Tidak ada saldo komisi yang bisa dibayar.")).toBeTruthy();
  expect(tombolPanel(x.panel())).toBeNull();
  expect(adaNiatTerbuka()).toBe(false);
});

it("left and opened again while paying: the reopened row shows the payment that went through", async () => {
  const x = await siap();
  const d = dialogKini();
  const id = await x.disetujui();
  const lepas = tahanBayar(x.a);
  await x.datang(d, id);
  await x.bukaLagi();
  await lepas();
  expect(within(x.panel()).getByText(DIBAYAR)).toBeTruthy();
  expect(tombolPanel(x.panel())).toBeNull();
  expect(x.a.komisi.daftarBayar(CV)).toHaveLength(1);
  expect(adaNiatTerbuka()).toBe(false);
});

it("left and opened again while the stored answer is being read: the reopened row shows the payment", async () => {
  const x = await siap();
  const d = dialogKini();
  const id = await x.disetujui();
  const asli = x.a.aksiSekali.bind(x.a);
  vi.spyOn(x.a, "aksiSekali").mockImplementation(async (...m) => {
    const j = await asli(...m);
    if (m[0] === "bayar_komisi") throw new GalatTransport("Failed to fetch");   // it arrived, every answer is lost
    return j;
  });
  const asliCek = x.a.jawabanAksi.bind(x.a);
  let lepas!: () => void;
  const gerbang = new Promise<void>((r) => { lepas = r; });
  const cek = vi.spyOn(x.a, "jawabanAksi").mockImplementation(async (...m) => { await gerbang; return asliCek(...m); });
  await x.datang(d, id);
  await waitFor(() => expect(cek).toHaveBeenCalledTimes(1));
  await x.bukaLagi();
  expect(tombolPanel(x.panel())).not.toBeNull();   // not known yet
  await act(async () => { lepas(); await new Promise((r) => setTimeout(r, 100)); });
  expect(within(x.panel()).getByText(DIBAYAR)).toBeTruthy();
  expect(tombolPanel(x.panel())).toBeNull();
  expect(x.a.komisi.daftarBayar(CV)).toHaveLength(1);
  expect(adaNiatTerbuka()).toBe(false);
});
