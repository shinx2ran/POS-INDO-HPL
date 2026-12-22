// [rev 3.54] (decision 400) A commission payment by a kasir or kasir_senior needs the owner's approval of kind 'komisi', whatever the
// amount: "Bayar dari laci" asks it after the database's refusal and sends that same payload with the approved id; rejected or closed, nothing
// is paid; the owner pays without one; the owner's list and the PIN dialog say what is approved; a senior cannot decide it; an unknown outcome
// never pays twice; the fake backend follows the database's rules. Every name and number is invented.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { hitungKomisi, potongKomisi } from "@pos/hitung";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { rupiah } from "../src/data/waktu.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { DialogPersetujuan } from "../src/komponen/Persetujuan.tsx";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, muatanTunai, satuanDari, tahanPin } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
const FEB = new Date("2027-02-02T03:00:00Z");
const ANDI = "0c0f0000-0000-4000-8000-c00000000001";
const PROYEK_NAMA = "Rumah Contoh Adib";
const PKP_CV = { pkp: true, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 1200, dpp_pembilang: 11, dpp_penyebut: 12 } as const;
const BELUM = "Komisi belum dibayar; masuk saldo Pak Andi Tukang.";

beforeEach(() => {
  pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 };
  vi.useFakeTimers({ toFake: ["Date"], now: FEB, shouldAdvanceTime: true });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); pengaturanKirim.opsi = {}; sessionStorage.clear(); });

const dalam = (a: AdapterPalsu) => a as unknown as { pelanggan: { id: string; jenisIdentitas: string | null; nomorIdentitas: string | null }[] };
/** Today's drawer of CV is open, Pak Andi has a NIK (so PPh 21 may be withheld), then `email` signs in. */
async function siap(email = "kasir@contoh.test") {
  const a = new AdapterPalsu({ sekarang: () => FEB });
  await a.masuk(email, "sandi123");
  expect((await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 })).ok).toBe(true);
  const p = dalam(a).pelanggan.find((x) => x.id === ANDI)!;
  p.jenisIdentitas = "nik";
  p.nomorIdentitas = "3201010101010001";
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
function pasang(a: AdapterPalsu, awal = "/kasir") {
  return render(
    <MemoryRouter initialEntries={[awal]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
interface BarisMinta { rincian: M; putusan: unknown; kedaluwarsa: number; dipakai: boolean }
const baris = (a: AdapterPalsu) => (a as unknown as { minta: BarisMinta[] }).minta;
/** Looked up each time: a refused action puts the rows back as copies. */
const pelangganAndi = (a: AdapterPalsu) => (a as unknown as { pelanggan: { id: string; nama: string; nomorIdentitas: string | null }[] }).pelanggan.find((x) => x.id === ANDI)!;
const peranPemilik = (a: AdapterPalsu, peran: string) => {
  (a as unknown as { pengguna: { uid: string; peran: Record<string, string> }[] }).pengguna.find((x) => x.uid === "uid-pemilik-1")!.peran[CV] = peran;
};
const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
const bruto1 = () => hitungKomisi({ pajak: PKP_CV, selisih_penuh: false, baris: [{ jumlah: 185_000, qty: "1", harga_dasar: 178_000 }] }).komisi;
const neto = (b: number) => potongKomisi(b, 50, 500).neto;
const pph = (b: number) => potongKomisi(b, 50, 500).pph21;
const uangLaci = async (a: AdapterPalsu) => (await a.sesiKasAktif(CV)).sesi!.uangSeharusnya;
const proyekDi = async (a: AdapterPalsu) => {
  expect((await a.aksiSekali("simpan_proyek", CV, kunciBaru(), { versi: 1, proyek: { nama: PROYEK_NAMA, tukang_id: ANDI } })).ok).toBe(true);
};

/** One sheet of HPL-0001 for the project's tukang, saved: the after-save panel "Bayar komisi sekarang?". */
async function jualSatu(u: U, a: AdapterPalsu) {
  await proyekDi(a);
  pasang(a);
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  await u.type(cari, "HPL-0001");
  await screen.findByRole("option", { name: /HPL Putih/ });
  await u.keyboard("{Enter}");
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
  await u.click(screen.getByRole("button", { name: "Pilih proyek" }));
  const d = await screen.findByRole("dialog", { name: "Pilih proyek" });
  await u.click(await within(d).findByRole("button", { name: new RegExp(PROYEK_NAMA) }));
  await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toMatch(/Rp/));
  await u.click(screen.getByRole("button", { name: "Proses (F9)" }));
  return screen.findByRole("region", { name: "Bayar komisi sekarang?" });
}
const tombolBayar = (p: HTMLElement) => within(p).getByRole("button", { name: "Bayar dari laci" });
const dialog = () => screen.findByRole("dialog", { name: "Persetujuan" });
const tanpaDialog = () => waitFor(() => expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull());
/** In the open approval dialog: the request with the prefilled reason; the owner is the only approver offered. */
async function minta(u: U, d: HTMLElement) {
  await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
  const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
  await waitFor(() => expect(within(pilih).getAllByRole("option").map((o) => o.textContent)).toEqual(["– pilih –", "Pemilik Contoh (Pemilik)"]));
}
async function ketikPin(u: U, d: HTMLElement, keputusan: "Setujui" | "Tolak") {
  await u.selectOptions(within(d).getByRole("combobox", { name: "Penyetuju" }), "uid-pemilik-1");
  await u.type(within(d).getByLabelText("PIN penyetuju"), "222222");
  await u.click(within(d).getByRole("button", { name: keputusan }));
}
const notaSaved = async (a: AdapterPalsu) => (await a.notaByKunci(CV, log(a, "simpan_nota")[0]!.kunci))[0]!;

describe("Bayar dari laci by a cashier needs the owner's approval", () => {
  for (const email of ["kasir@contoh.test", "senior@contoh.test"]) {
    it(`${email}: asked, approved with the owner's PIN, paid once with the id and the identical payload under the same key`, async () => {
      const u = userEvent.setup();
      const a = await siap(email);
      const p = await jualSatu(u, a);
      const bruto = bruto1();
      const sebelum = await uangLaci(a);
      expect(within(p).getByText("Perlu persetujuan pemilik.")).toBeTruthy();
      await u.click(tombolBayar(p));
      const d = await dialog();
      const nota = await notaSaved(a);
      expect(within(d).getByRole("heading").textContent).toBe("Perlu persetujuan: Bayar komisi");
      for (const t of ["Penerima Pak Andi Tukang", `Komisi ${rupiah(bruto)}`, `PPh 21 ${rupiah(pph(bruto))}`, `Diterima ${rupiah(neto(bruto))}`, "Bayar dari Laci", `Nota ${nota.nomor}`]) {
        expect(d.textContent).toContain(t);
      }
      expect((within(d).getByLabelText("Alasan") as HTMLInputElement).value).toBe("Bayar komisi Pak Andi Tukang");
      expect(a.komisi.daftarBayar(CV)).toHaveLength(0);
      await minta(u, d);
      await ketikPin(u, d, "Setujui");
      await within(p).findByText(`Komisi sudah dibayar: ${rupiah(neto(bruto))} dari laci.`);
      const payload = { versi: 1, penerima_id: ANDI, bruto, tempat: "laci", nota_id: nota.id, catatan: null, neto_tampil: neto(bruto) };
      const kirim = log(a, "bayar_komisi");
      expect(kirim).toHaveLength(2);
      expect(kirim[0]!.muatan).toEqual(payload);
      expect(kirim[1]!.kunci).toBe(kirim[0]!.kunci);
      const permintaan = log(a, "minta_persetujuan");
      expect(permintaan).toHaveLength(1);
      const { versi: _v, ...rincian } = payload;
      expect(permintaan[0]!.muatan).toEqual({ versi: 1, jenis_aksi: "komisi", nota_id: null, alasan: "Bayar komisi Pak Andi Tukang", rincian });
      expect(kirim[1]!.muatan).toEqual({ ...payload, persetujuan_id: expect.any(String) });
      expect(a.komisi.daftarBayar(CV)).toHaveLength(1);
      expect(a.komisi.saldo(CV, ANDI)).toBe(0);
      expect(await uangLaci(a)).toBe(sebelum - neto(bruto));
    });
  }

  it("rejected with the PIN at the till: nothing is paid and the cashier is told; pressing again asks anew", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const p = await jualSatu(u, a);
    const sebelum = await uangLaci(a);
    await u.click(tombolBayar(p));
    const d = await dialog();
    await minta(u, d);
    await ketikPin(u, d, "Tolak");
    await within(d).findByText("Permintaan ditolak");
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    await tanpaDialog();
    expect(within(p).getByText(BELUM)).toBeTruthy();
    expect(a.komisi.daftarBayar(CV)).toHaveLength(0);
    expect(a.komisi.saldo(CV, ANDI)).toBe(bruto1());
    expect(await uangLaci(a)).toBe(sebelum);
    expect(log(a, "bayar_komisi")).toHaveLength(1);
    await u.click(tombolBayar(p));
    await dialog();
    expect(within(p).queryByText(BELUM)).toBeNull();
  });

  it("rejected from the owner's phone, or expired: the database refuses the payment with the id, and the cashier is told", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const p = await jualSatu(u, a);
    await u.click(tombolBayar(p));
    const d = await dialog();
    await minta(u, d);
    (a as unknown as { minta: { putusan: unknown }[] }).minta[0]!.putusan = { keputusan: "ditolak", oleh: "uid-pemilik-1", cara: "ponsel" };
    await u.click(within(d).getByRole("button", { name: "Sudah disetujui dari ponsel" }));
    expect((await within(p).findByRole("alert")).textContent).toContain("PERSETUJUAN_DITOLAK");
    expect(within(p).getByText(BELUM)).toBeTruthy();
    expect(a.komisi.daftarBayar(CV)).toHaveLength(0);

    // a second try: a new request that runs out before it is used
    await u.click(tombolBayar(p));
    const d2 = await dialog();
    await minta(u, d2);
    const baris = (a as unknown as { minta: { putusan: unknown; kedaluwarsa: number }[] }).minta.at(-1)!;
    baris.putusan = { keputusan: "disetujui", oleh: "uid-pemilik-1", cara: "ponsel" };
    baris.kedaluwarsa = FEB.getTime() - 1;
    await u.click(within(d2).getByRole("button", { name: "Sudah disetujui dari ponsel" }));
    await waitFor(() => expect(within(p).getByRole("alert").textContent).toContain("PERSETUJUAN_KEDALUWARSA"));
    expect(within(p).getByText(BELUM)).toBeTruthy();
    expect(a.komisi.daftarBayar(CV)).toHaveLength(0);
  });

  it("the dialog closed, before or after the request was sent: nothing is paid and the cashier is told", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const p = await jualSatu(u, a);
    await u.click(tombolBayar(p));
    await u.click(within(await dialog()).getByRole("button", { name: "Batal" }));
    await tanpaDialog();
    expect(within(p).getByText(BELUM)).toBeTruthy();
    expect(log(a, "minta_persetujuan")).toHaveLength(0);
    await u.click(tombolBayar(p));
    const d = await dialog();
    await minta(u, d);
    await u.click(within(d).getByRole("button", { name: "Tutup" }));
    await tanpaDialog();
    expect(within(p).getByText(BELUM)).toBeTruthy();
    expect(a.komisi.daftarBayar(CV)).toHaveLength(0);
    expect(a.komisi.saldo(CV, ANDI)).toBe(bruto1());
    expect(log(a, "bayar_komisi").every((l) => !(l.muatan as M).persetujuan_id)).toBe(true);
  });

  it("an unknown outcome after the approval: pressing again resends the same key and payload, one payment, no second approval", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const p = await jualSatu(u, a);
    const sebelum = await uangLaci(a);
    const asli = a.aksiSekali.bind(a);
    const k = { putus: true };
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      const j = await asli(ak, toko, kunci, muatan);
      if (ak === "bayar_komisi" && (muatan as M).persetujuan_id && k.putus) throw new GalatTransport("Failed to fetch");
      return j;
    });
    vi.spyOn(a, "jawabanAksi").mockRejectedValueOnce(new GalatTransport("Failed to fetch"));   // the check of the stored answer is lost too
    await u.click(tombolBayar(p));
    const d = await dialog();
    await minta(u, d);
    await ketikPin(u, d, "Setujui");
    await within(p).findByText(/Belum pasti apakah pembayaran sudah tercatat/, {}, { timeout: 8000 });
    expect(within(p).queryByText(BELUM)).toBeNull();
    expect(a.komisi.daftarBayar(CV)).toHaveLength(1);
    k.putus = false;
    await u.click(tombolBayar(p));
    await within(p).findByText(`Komisi sudah dibayar: ${rupiah(neto(bruto1()))} dari laci.`);
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    const kirim = log(a, "bayar_komisi");
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect(new Set(kirim.slice(1).map((x) => JSON.stringify(x.muatan))).size).toBe(1);
    expect(log(a, "minta_persetujuan")).toHaveLength(1);
    expect(a.komisi.daftarBayar(CV)).toHaveLength(1);
    expect(await uangLaci(a)).toBe(sebelum - neto(bruto1()));
  });

  it("an unknown outcome of the first send (no approval yet): pressing again gets the refusal and asks the approval, then pays once", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const p = await jualSatu(u, a);
    const asli = a.aksiSekali.bind(a);
    const k = { putus: true };
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "bayar_komisi" && k.putus) throw new GalatTransport("Failed to fetch");
      return asli(ak, toko, kunci, muatan);
    });
    await u.click(tombolBayar(p));
    await within(p).findByText(/Belum pasti apakah pembayaran sudah tercatat/, {}, { timeout: 8000 });
    k.putus = false;
    await u.click(tombolBayar(p));
    const d = await dialog();
    await minta(u, d);
    await ketikPin(u, d, "Setujui");
    await within(p).findByText(`Komisi sudah dibayar: ${rupiah(neto(bruto1()))} dari laci.`);
    expect(new Set(log(a, "bayar_komisi").map((x) => x.kunci)).size).toBe(1);
    expect(a.komisi.daftarBayar(CV)).toHaveLength(1);
  });

  it("the owner pays at once: no hint, no approval asked", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const p = await jualSatu(u, a);
    expect(within(p).queryByText("Perlu persetujuan pemilik.")).toBeNull();
    await u.click(tombolBayar(p));
    await within(p).findByText(`Komisi sudah dibayar: ${rupiah(neto(bruto1()))} dari laci.`);
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    expect(log(a, "minta_persetujuan")).toHaveLength(0);
    expect(log(a, "bayar_komisi")).toHaveLength(1);
  });
});

/** A nota with Pak Andi's commission saved directly; returns it. */
async function notaKomisi(a: AdapterPalsu, proyek = true) {
  if (proyek) await proyekDi(a);
  const s = await satuanDari(a, CV, "HPL-0001");
  const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", 185_000, { komisi: { penerima_id: ANDI, jumlah: bruto1() } }));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return (j.data as { nota: { id: string; nomor: string } }).nota;
}
const muatanBayar = (ekstra: M = {}) => ({ penerima_id: ANDI, bruto: 6_000, tempat: "laci", nota_id: null, catatan: null, neto_tampil: 5_850, ...ekstra });
const mintaKomisi = (a: AdapterPalsu, rincian: M, ekstra: M = {}) =>
  a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "komisi", nota_id: null, alasan: "Contoh", rincian, ...ekstra });
const idPermintaan = (j: { data?: unknown }) => (j.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
const putuskan = (a: AdapterPalsu, id: string, penyetuju = "uid-pemilik-1", pin = "222222") =>
  a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: penyetuju, pin });
const bayar = (a: AdapterPalsu, m: M) => a.aksiSekali("bayar_komisi", CV, kunciBaru(), { versi: 1, ...m });

describe("the owner's list", () => {
  const rinciDaftar = async () => within(await screen.findByRole("list", { name: "Permintaan persetujuan" })).findByTestId("rincian-komisi");
  const lengkap = (nomor: string) =>
    `Penerima Pak Andi Tukang · NIK 3201010101010001 · Komisi ${rupiah(6_000)} · PPh 21 ${rupiah(150)} · Diterima ${rupiah(5_850)} · Bayar dari Laci · Nota ${nomor} · Catatan Ambil sore`;

  it("shows what is bound: the name and identity stored in the request (even after a rename), the figures, place, nota number and note; a failed nota read is asked again; the owner approves it there", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const nota = await notaKomisi(a);
    const j = await mintaKomisi(a, muatanBayar({ nota_id: nota.id, catatan: "Ambil sore" }));
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    pelangganAndi(a).nama = "Nama Sesudah Diubah";
    await a.masuk("pemilik@contoh.test", "sandi123");
    const bacaNama = vi.spyOn(a, "pelangganById");
    const bacaNota = vi.spyOn(a, "notaById").mockRejectedValueOnce(new GalatTransport("Failed to fetch"));
    pasang(a, "/persetujuan");
    const rinci = await rinciDaftar();
    await waitFor(() => expect(bacaNota).toHaveBeenCalled());
    expect(rinci.textContent).toContain("Nota memuat…");
    await u.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(() => expect(rinci.textContent).toBe(lengkap(nota.nomor)));
    expect(bacaNama).not.toHaveBeenCalled();
    const daftar = screen.getByRole("list", { name: "Permintaan persetujuan" });
    expect(within(daftar).getByText("Bayar komisi")).toBeTruthy();
    await u.click(within(daftar).getByRole("button", { name: "Setujui" }));
    await screen.findByText("Disetujui");
  });

  it("an older request without the stored name: the name is read by id, asked again after a failure; no identity line when there is none", async () => {
    const u = userEvent.setup();
    const a = await siap();
    expect((await mintaKomisi(a, muatanBayar())).ok).toBe(false);   // no commission yet
    const nota = await notaKomisi(a);
    expect((await mintaKomisi(a, muatanBayar({ nota_id: nota.id }))).ok).toBe(true);
    const r = baris(a).at(-1)!.rincian;
    delete r.penerima_nama;
    delete r.jenis_identitas;
    r.nomor_identitas = null;
    await a.masuk("pemilik@contoh.test", "sandi123");
    const baca = vi.spyOn(a, "pelangganById").mockRejectedValueOnce(new GalatTransport("Failed to fetch"));
    pasang(a, "/persetujuan");
    const rinci = await rinciDaftar();
    await waitFor(() => expect(baca).toHaveBeenCalled());
    expect(rinci.textContent).toContain("Penerima memuat…");
    await u.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(() => expect(rinci.textContent).toContain("Penerima Pak Andi Tukang · Komisi"));
  });
});

/** The approval ends unused (for each cause), and the cashier asks again: a new request, the same payment key, one payment. */
describe("after an approval that does not let the payment through, the cashier asks again", () => {
  const sebab: { nama: string; kode: string; buat: (a: AdapterPalsu) => void; pulih?: (a: AdapterPalsu) => void }[] = [
    { nama: "the recipient's name changed since the request", kode: "PERSETUJUAN_TIDAK_COCOK", buat: (a) => { pelangganAndi(a).nama = "Pak Andi Baru"; } },
    { nama: "the recipient's identity changed since the request", kode: "PERSETUJUAN_TIDAK_COCOK", buat: (a) => { pelangganAndi(a).nomorIdentitas = "3201010101010002"; } },
    { nama: "the decider is no longer the owner", kode: "PERSETUJUAN_SENDIRI_DILARANG", buat: (a) => { peranPemilik(a, "kasir_senior"); }, pulih: (a) => peranPemilik(a, "pemilik") },
    { nama: "the request ran out", kode: "PERSETUJUAN_KEDALUWARSA", buat: (a) => { baris(a).at(-1)!.kedaluwarsa = FEB.getTime() - 1; } },
    { nama: "the request was already used", kode: "PERSETUJUAN_SUDAH_DIPAKAI", buat: (a) => { baris(a).at(-1)!.dipakai = true; } },
  ];
  for (const x of sebab) {
    it(`${x.nama}: ${x.kode}, then a new request is approved and paid once`, async () => {
      const u = userEvent.setup();
      const a = await siap();
      const p = await jualSatu(u, a);
      await u.click(tombolBayar(p));
      const d = await dialog();
      await minta(u, d);
      baris(a).at(-1)!.putusan = { keputusan: "disetujui", oleh: "uid-pemilik-1", cara: "ponsel" };
      x.buat(a);
      await u.click(within(d).getByRole("button", { name: "Sudah disetujui dari ponsel" }));
      expect((await within(p).findByRole("alert")).textContent).toContain(x.kode);
      expect(a.komisi.daftarBayar(CV)).toHaveLength(0);
      x.pulih?.(a);
      await u.click(tombolBayar(p));
      const d2 = await dialog();
      await minta(u, d2);
      await ketikPin(u, d2, "Setujui");
      await within(p).findByText(`Komisi sudah dibayar: ${rupiah(neto(bruto1()))} dari laci.`);
      expect(a.komisi.daftarBayar(CV)).toHaveLength(1);
      expect(new Set(log(a, "bayar_komisi").map((l) => l.kunci)).size).toBe(1);
      expect(new Set(log(a, "minta_persetujuan").map((l) => l.kunci)).size).toBe(2);
    });
  }

  it("a refusal of the request itself is shown in the dialog in words; closing it leaves the commission unpaid", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const p = await jualSatu(u, a);
    await u.click(tombolBayar(p));
    const d = await dialog();
    pelangganAndi(a).nomorIdentitas = null;   // changed between the payment's refusal and the request
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const galat = await within(d).findByRole("alert");
    expect(galat.textContent).toContain("Tukang ini belum punya NIK atau NPWP 16 angka.");
    expect(galat.textContent).toContain("KOMISI_PERLU_IDENTITAS");
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    await tanpaDialog();
    expect(within(p).getByText(BELUM)).toBeTruthy();
    expect(a.komisi.daftarBayar(CV)).toHaveLength(0);
  });

  it("leaving the print view with the dialog open pays nothing; the commission stays in the balance", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const p = await jualSatu(u, a);
    const sebelum = await uangLaci(a);
    await u.click(tombolBayar(p));
    await minta(u, await dialog());
    await u.click(screen.getByRole("button", { name: "Kembali" }));
    await tanpaDialog();
    expect(a.komisi.daftarBayar(CV)).toHaveLength(0);
    expect(a.komisi.saldo(CV, ANDI)).toBe(bruto1());
    expect(await uangLaci(a)).toBe(sebelum);
  });
});

describe("the fake backend follows the database's rules (komisi approvals)", () => {
  it("asking: the role, the drawer for a non-owner, the recipient and the balance", async () => {
    const a = await siap();
    await notaKomisi(a);
    const tempat = await mintaKomisi(a, muatanBayar({ tempat: "kas" }));
    expect([tempat.kode, (tempat.rincian as M).kolom]).toEqual(["PERAN_TIDAK_BOLEH", "tempat"]);
    const umum = await mintaKomisi(a, muatanBayar({ penerima_id: "00000000-0000-0000-0000-000000000001" }));
    expect(umum.kode).toBe("KOMISI_PENERIMA_TIDAK_VALID");
    const lebih = await mintaKomisi(a, muatanBayar({ bruto: bruto1() + 1 }));
    expect([lebih.kode, lebih.rincian]).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: bruto1() }]);
    await a.masuk("admin@contoh.test", "sandi123");
    expect((await mintaKomisi(a, muatanBayar())).kode).toBe("PERAN_TIDAK_BOLEH");
  });

  it("paying: refused without an approval (after the other refusals), bound to the figures, used once, decided by the owner only", async () => {
    const a = await siap();
    await notaKomisi(a);
    const tanpa = await bayar(a, muatanBayar());
    expect([tanpa.ok, tanpa.kode, tanpa.rincian]).toEqual([false, "MUATAN_TIDAK_VALID", { kolom: "persetujuan_id" }]);
    expect((await bayar(a, muatanBayar({ neto_tampil: 1 }))).kode).toBe("KOMISI_BERUBAH");
    const m = await mintaKomisi(a, muatanBayar());
    expect((m.data as { permintaan_persetujuan: { nilai_banding: number } }).permintaan_persetujuan.nilai_banding).toBe(6_000);
    const id = idPermintaan(m);
    expect((await bayar(a, muatanBayar({ persetujuan_id: id }))).kode).toBe("PERSETUJUAN_BELUM_DIPUTUSKAN");
    // a senior cannot decide it
    const senior = await putuskan(a, id, "uid-senior-1", "111111");
    expect([senior.ok, senior.kode]).toEqual([false, "PERAN_TIDAK_BOLEH"]);
    expect((await putuskan(a, id)).ok).toBe(true);
    // another figure is not the approved payload
    expect((await bayar(a, muatanBayar({ persetujuan_id: id, bruto: 5_000, neto_tampil: neto(5_000) }))).kode).toBe("PERSETUJUAN_TIDAK_COCOK");
    expect(a.komisi.daftarBayar(CV)).toHaveLength(0);
    const ok = await bayar(a, muatanBayar({ persetujuan_id: id }));
    expect(ok.ok, JSON.stringify([ok.kode, ok.rincian])).toBe(true);
    expect((await bayar(a, muatanBayar({ persetujuan_id: id, bruto: 100, neto_tampil: neto(100) }))).kode).toMatch(/^PERSETUJUAN_/);
    expect(a.komisi.daftarBayar(CV)).toHaveLength(1);
  });

  it("the stored rincian is the six keys with explicit nulls plus the recipient's name and identity as the database reads them", async () => {
    const a = await siap();
    await notaKomisi(a);
    const { nota_id: _n, catatan: _c, ...tanpaNull } = muatanBayar();
    const j = await mintaKomisi(a, { ...tanpaNull, catatan: "  ", asing: "x", penerima_nama: "Nama Karangan", nomor_identitas: "9999999999999999" });
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    expect(baris(a).at(-1)!.rincian).toStrictEqual({
      penerima_id: ANDI, bruto: 6_000, tempat: "laci", nota_id: null, catatan: null, neto_tampil: 5_850,
      penerima_nama: "Pak Andi Tukang", jenis_identitas: "nik", nomor_identitas: "3201010101010001",
    });
    const id = idPermintaan(j);
    expect((await putuskan(a, id)).ok).toBe(true);
    // absent, null and blank are the same; a key the database does not know is not compared
    const ok = await bayar(a, { ...tanpaNull, asing: "y", persetujuan_id: id });
    expect(ok.ok, JSON.stringify([ok.kode, ok.rincian])).toBe(true);
  });

  it("asking runs the payment's own checks: nota, tax row, identity, neto below 1, neto_tampil", async () => {
    const a = await siap();
    const nota = await notaKomisi(a);
    const kode = async (m: M) => { const j = await mintaKomisi(a, muatanBayar(m)); return [j.kode, j.rincian]; };
    const asing = "0c0f0000-0000-4000-8000-d000000000ff";
    expect(await kode({ nota_id: asing })).toEqual(["NOTA_TIDAK_DITEMUKAN", { nota_id: asing }]);
    expect(await kode({ neto_tampil: 6_000 })).toEqual(["KOMISI_BERUBAH", { bruto: 6_000, pph21: 150, neto: 5_850 }]);
    const notas = () => (a as unknown as { nota: { id: string; status: string }[] }).nota.find((n) => n.id === nota.id)!;
    notas().status = "dibatalkan";
    expect(await kode({ nota_id: nota.id })).toEqual(["NOTA_SUDAH_BERAKHIR", { nota_id: nota.id }]);
    notas().status = "aktif";
    pelangganAndi(a).nomorIdentitas = null;
    expect(await kode({})).toEqual(["KOMISI_PERLU_IDENTITAS", { penerima_id: ANDI }]);
    pelangganAndi(a).nomorIdentitas = "3201010101010001";
    Object.assign(a.beli.pajak[CV]![0]!, { komisiDasarPersen: 100, komisiTarifBp: 10_000 });
    expect((await kode({ neto_tampil: 0 }))[0]).toBe("KOMISI_TIDAK_VALID");
    a.beli.pajak[CV] = [];
    expect((await kode({}))[0]).toBe("PENGATURAN_PAJAK_TIDAK_ADA");
    expect(baris(a)).toHaveLength(0);
  });

  it("using: a changed recipient and a decider who is no longer the owner are refused; a used approval stays used", async () => {
    const a = await siap();
    await notaKomisi(a);
    const id = idPermintaan(await mintaKomisi(a, muatanBayar({ bruto: 1_000, neto_tampil: neto(1_000) })));
    expect((await putuskan(a, id)).ok).toBe(true);
    const m = muatanBayar({ bruto: 1_000, neto_tampil: neto(1_000), persetujuan_id: id });
    pelangganAndi(a).nama = "Pak Andi Baru";
    const ubah = await bayar(a, m);
    expect([ubah.kode, ubah.rincian]).toEqual(["PERSETUJUAN_TIDAK_COCOK", { persetujuan_id: id, kolom: "penerima" }]);
    pelangganAndi(a).nama = "Pak Andi Tukang";
    peranPemilik(a, "kasir_senior");
    expect((await bayar(a, m)).kode).toBe("PERSETUJUAN_SENDIRI_DILARANG");
    peranPemilik(a, "pemilik");
    expect(a.komisi.daftarBayar(CV)).toHaveLength(0);
    expect((await bayar(a, m)).ok).toBe(true);
    pelangganAndi(a).nama = "Pak Andi Baru";
    expect((await bayar(a, m)).kode).toBe("PERSETUJUAN_SUDAH_DIPAKAI");
  });
});

const dibayar = (b = bruto1()) => `Komisi sudah dibayar: ${rupiah(neto(b))} dari laci.`;
const mati = (e: HTMLElement) => e.matches(":disabled");
const tombol = (d: HTMLElement, name: string) => within(d).getByRole("button", { name });

// review of the approval screens: a PIN answer that arrives after the cashier moved on must not pay, and must not rewrite the row
describe("a PIN call on its way", () => {
  it("holds Tutup, Escape and the phone button, so the cashier cannot start a second payment; the nota is paid once", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await notaKomisi(a, false);   // the tukang has a balance from another nota too
    const p = await jualSatu(u, a);
    await u.click(tombolBayar(p));
    const d = await dialog();
    await minta(u, d);
    const lepas = tahanPin(a);
    await ketikPin(u, d, "Setujui");
    expect(mati(tombol(d, "Tutup"))).toBe(true);
    expect(mati(tombol(d, "Sudah disetujui dari ponsel"))).toBe(true);
    fireEvent.keyDown(d, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).not.toBeNull();
    expect(within(p).queryByText(BELUM)).toBeNull();
    await lepas();
    await within(p).findByText(dibayar());
    expect(a.komisi.daftarBayar(CV)).toHaveLength(1);
    expect(a.komisi.saldo(CV, ANDI)).toBe(bruto1());
  });

  it("answered after the dialog is gone: the caller is not told", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const nota = await notaKomisi(a);
    const onDisetujui = vi.fn();
    const r = render(
      <MemoryRouter>
        <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji">
          <DialogPersetujuan toko={CV} jenisAksi="komisi" rincian={muatanBayar({ nota_id: nota.id })} alasanAwal="Contoh" onDisetujui={onDisetujui} onTutup={() => {}} />
        </PenyediaApp>
      </MemoryRouter>,
    );
    const d = await dialog();
    await minta(u, d);
    const lepas = tahanPin(a);
    await ketikPin(u, d, "Setujui");
    r.unmount();
    await lepas();
    expect(baris(a).at(-1)!.putusan).not.toBeNull();
    expect(onDisetujui).not.toHaveBeenCalled();
  });
});

describe("whom the owner approves, at the till", () => {
  it("renamed after the sale and before Bayar: the dialog shows the stored name and the last 4 digits, and so does the paid row", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const p = await jualSatu(u, a);
    pelangganAndi(a).nama = "Pak Andi Baru";
    await u.click(tombolBayar(p));
    const d = await dialog();
    expect(d.textContent).toContain("Penerima Pak Andi Tukang · Komisi");   // before the request: the cart's name
    await minta(u, d);
    expect(d.textContent).toContain(`Penerima Pak Andi Baru · NIK ••••0001 · Komisi ${rupiah(bruto1())}`);
    expect(d.textContent).not.toContain("Pak Andi Tukang");
    expect(d.textContent).not.toContain("3201010101010001");
    await ketikPin(u, d, "Setujui");
    await within(p).findByText(dibayar());
    expect(within(p).getByText("Komisi Pak Andi Baru")).toBeTruthy();
    expect(within(p).queryByText("Komisi Pak Andi Tukang")).toBeNull();
  });

  it("an older database that answers no recipient: the cart's name, no identity", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const p = await jualSatu(u, a);
    const asli = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksi, toko, kunci, muatan) => {
      const j = await asli(aksi, toko, kunci, muatan);
      if (aksi === "minta_persetujuan") delete (j.data as { permintaan_persetujuan: M }).permintaan_persetujuan.penerima;
      return j;
    });
    await u.click(tombolBayar(p));
    const d = await dialog();
    await minta(u, d);
    expect(d.textContent).toContain(`Penerima Pak Andi Tukang · Komisi ${rupiah(bruto1())}`);
    expect(d.textContent).not.toContain("NIK");
  });
});

describe("Sudah disetujui dari ponsel pressed before the owner decided", () => {
  it("keeps the dialog and its request, says so, and pays with that request once the owner has decided", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const p = await jualSatu(u, a);
    await u.click(tombolBayar(p));
    const d = await dialog();
    await minta(u, d);
    await u.click(tombol(d, "Sudah disetujui dari ponsel"));
    expect((await within(d).findByRole("alert")).textContent).toContain("PERSETUJUAN_BELUM_DIPUTUSKAN");
    expect(within(p).queryByText(BELUM)).toBeNull();
    expect(a.komisi.daftarBayar(CV)).toHaveLength(0);
    baris(a).at(-1)!.putusan = { keputusan: "disetujui", oleh: "uid-pemilik-1", cara: "ponsel" };
    await u.click(tombol(d, "Sudah disetujui dari ponsel"));
    await within(p).findByText(dibayar());
    await tanpaDialog();
    expect(log(a, "minta_persetujuan")).toHaveLength(1);
    expect(a.komisi.daftarBayar(CV)).toHaveLength(1);
    const kirim = log(a, "bayar_komisi");
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect(kirim.at(-1)!.muatan).toEqual(kirim.at(-2)!.muatan);
  });
});

describe("the fake backend, review of the approval screens", () => {
  it("records the approval used on the money row", async () => {
    const a = await siap();
    const nota = await notaKomisi(a);
    const id = idPermintaan(await mintaKomisi(a, muatanBayar({ nota_id: nota.id })));
    expect((await putuskan(a, id)).ok).toBe(true);
    const j = await bayar(a, muatanBayar({ nota_id: nota.id, persetujuan_id: id }));
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    expect((j.data as { mutasi_uang: M }).mutasi_uang.persetujuan_id).toBe(id);
  });

  it("payments naming a nota may not together exceed that nota's commission, whatever else the tukang has", async () => {
    const a = await siap();
    const nota = await notaKomisi(a);
    await notaKomisi(a, false);   // a second nota: the balance would allow a second full payment
    const penuh = muatanBayar({ nota_id: nota.id, bruto: bruto1(), neto_tampil: neto(bruto1()) });
    const id1 = idPermintaan(await mintaKomisi(a, penuh));
    const id2 = idPermintaan(await mintaKomisi(a, penuh));
    expect((await putuskan(a, id1)).ok).toBe(true);
    expect((await putuskan(a, id2)).ok).toBe(true);
    expect((await bayar(a, { ...penuh, persetujuan_id: id1 })).ok).toBe(true);
    const tolak = { ok: false, kode: "KOMISI_MELEBIHI_SALDO", rincian: { saldo: 0, nota_id: nota.id } };
    expect(await bayar(a, { ...penuh, persetujuan_id: id2 })).toMatchObject(tolak);
    expect(await mintaKomisi(a, penuh)).toMatchObject(tolak);
    expect(a.komisi.daftarBayar(CV)).toHaveLength(1);
    // without a nota the balance rule alone applies
    expect((await mintaKomisi(a, { ...penuh, nota_id: null })).ok).toBe(true);
  });
});

const BATAS_PIN = 1_000;
const pendek = () => { pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0, batasTry: BATAS_PIN }; };
const lama = { timeout: 4 * BATAS_PIN };

describe("a PIN call that does not answer", () => {
  it("is given up after the limit: the dialog is usable again, and its late answer pays nothing", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const p = await jualSatu(u, a);
    await u.click(tombolBayar(p));
    const d = await dialog();
    await minta(u, d);
    pendek();
    const lepas = tahanPin(a);
    await ketikPin(u, d, "Setujui");
    expect(within(d).getByText("Menunggu jawaban…")).toBeTruthy();
    expect(mati(tombol(d, "Tutup"))).toBe(true);
    await within(d).findByText("Tidak ada koneksi", undefined, lama);
    expect(within(d).queryByText("Menunggu jawaban…")).toBeNull();
    for (const t of ["Setujui", "Tolak", "Tutup", "Sudah disetujui dari ponsel"]) expect(mati(tombol(d, t)), t).toBe(false);
    await lepas();   // the decision it took was "disetujui"
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).not.toBeNull();
    expect(log(a, "bayar_komisi")).toHaveLength(1);
    expect(a.komisi.daftarBayar(CV)).toHaveLength(0);
    await u.click(tombol(d, "Tutup"));
    await tanpaDialog();
    expect(within(p).getByText(BELUM)).toBeTruthy();
  });
});

// an early "Sudah disetujui dari ponsel" whose first try hangs: it is given up, the resend says "not decided", and the old try lands later
describe("the earlier try landed late", () => {
  async function sampaiPinKedua(u: U, a: AdapterPalsu) {
    const p = await jualSatu(u, a);
    pendek();
    const asli = a.aksiSekali.bind(a);
    let tertahan: Parameters<typeof asli> | null = null;
    vi.spyOn(a, "aksiSekali").mockImplementation((...m) => {
      if (!tertahan && m[0] === "bayar_komisi" && (m[3] as M).persetujuan_id) { tertahan = m; return new Promise<never>(() => {}); }
      return asli(...m);
    });
    await u.click(tombolBayar(p));
    const d = await dialog();
    await minta(u, d);
    await u.click(tombol(d, "Sudah disetujui dari ponsel"));
    await within(d).findByRole("alert", undefined, lama);
    await u.click(tombol(d, "Tutup"));
    await tanpaDialog();
    await u.click(tombolBayar(p));
    const d2 = await dialog();
    await minta(u, d2);
    baris(a)[0]!.putusan = { keputusan: "disetujui", oleh: "uid-pemilik-1", cara: "ponsel" };
    expect((await asli(...(tertahan as unknown as Parameters<typeof asli>))).ok).toBe(true);
    expect(a.komisi.daftarBayar(CV)).toHaveLength(1);
    return { p, d2 };
  }
  const satuKunci = (a: AdapterPalsu) => {
    expect(new Set(log(a, "bayar_komisi").map((x) => x.kunci)).size).toBe(1);
    expect(a.komisi.daftarBayar(CV)).toHaveLength(1);
  };

  it("the stored answer is read and the row shows it as paid, once", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const { p, d2 } = await sampaiPinKedua(u, a);
    await ketikPin(u, d2, "Setujui");
    await within(p).findByText(dibayar());
    satuKunci(a);
  });

  it("when the check fails too the row stays uncertain, and the next press checks again under the same key", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const { p, d2 } = await sampaiPinKedua(u, a);
    const cek = vi.spyOn(a, "jawabanAksi").mockRejectedValueOnce(new GalatTransport("Failed to fetch"));
    await ketikPin(u, d2, "Setujui");
    await within(p).findByText(/Belum pasti apakah pembayaran sudah tercatat/);
    await waitFor(() => expect(cek).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mati(tombolBayar(p))).toBe(false));
    await u.click(tombolBayar(p));
    await within(p).findByText(dibayar());
    satuKunci(a);
  });
});

describe("a check of an uncertain payment that does not answer", () => {
  it("is given up after the limit: the button is usable again, its late answer changes nothing, and the next press pays once under the same key", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const p = await jualSatu(u, a);
    const sebelum = await uangLaci(a);
    const asli = a.aksiSekali.bind(a);
    const k = { putus: true };
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      const j = await asli(ak, toko, kunci, muatan);
      if (ak === "bayar_komisi" && (muatan as M).persetujuan_id && k.putus) throw new GalatTransport("Failed to fetch");
      return j;
    });
    const asliCek = a.jawabanAksi.bind(a);
    let lepas!: () => Promise<void>;
    const cek = vi.spyOn(a, "jawabanAksi").mockImplementationOnce((toko, kunci) => new Promise((selesai) => {
      lepas = async () => { selesai(await asliCek(toko, kunci)); await new Promise((r) => setTimeout(r, 100)); };
    }));
    await u.click(tombolBayar(p));
    const d = await dialog();
    await minta(u, d);
    pendek();
    await ketikPin(u, d, "Setujui");
    await within(p).findByText(/Belum pasti apakah pembayaran sudah tercatat/);
    await waitFor(() => expect(cek).toHaveBeenCalledTimes(1));
    expect(mati(tombolBayar(p))).toBe(true);
    await waitFor(() => expect(mati(tombolBayar(p))).toBe(false), lama);
    await act(() => lepas());   // the abandoned read now says it was paid
    expect(within(p).queryByText(dibayar())).toBeNull();
    expect(mati(tombolBayar(p))).toBe(false);
    k.putus = false;
    await u.click(tombolBayar(p));
    await within(p).findByText(dibayar());
    const kirim = log(a, "bayar_komisi");
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect(new Set(kirim.slice(1).map((x) => JSON.stringify(x.muatan))).size).toBe(1);
    expect(log(a, "minta_persetujuan")).toHaveLength(1);
    expect(a.komisi.daftarBayar(CV)).toHaveLength(1);
    expect(await uangLaci(a)).toBe(sebelum - neto(bruto1()));
  });
});
