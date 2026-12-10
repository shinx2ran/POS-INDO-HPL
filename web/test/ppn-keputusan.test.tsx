// The owner's input-PPN decision screen (putuskan_ppn_masukan, 4.6): the payload of each kind and each document kind, the sentences of every
// refusal, the list and the history it reads, the modal form that belongs to one document, a lost answer, and who may open it.
// The fake backend stands in for the database. Every name and number is invented.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import type { BarisKeputusanPpn, BarisPerluKeputusan } from "../src/data/jenis-laporan.ts";
import { KUNCI_LAYAR, simpanTerkunci } from "../src/data/kunciLayar.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { type FormBeli, muatanPembelian, pratinjauPembelian } from "../src/data/pembelian.ts";
import { jenisUntuk, keputusanAktif, kalimatKonfirmasi, muatanKeputusan, periksaAlasan, pesanKeputusan, sebabPerlu } from "../src/data/ppn-keputusan.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PutuskanPpn } from "../src/komponen/PutuskanPpn.tsx";
import { PenyediaApp, useApp } from "../src/konteks.tsx";
import { CV, palsuMasuk, SEKARANG, satuanDari } from "./bantu.ts";

// the screens read the device clock, the fake database its own: both say 7 Dec 2026
beforeEach(() => { pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 }; vi.useFakeTimers({ toFake: ["Date"], now: SEKARANG, shouldAdvanceTime: true }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); pengaturanKirim.opsi = {}; });

const LAMINASI = "0c0f0000-0000-4000-8000-5e0000000001";
const BUKAN_PKP = "0c0f0000-0000-4000-8000-5e0000000002";
const ID_X = "0c0f0000-0000-4000-8000-ee0000000001";

function Lokasi() { const l = useLocation(); return <output data-testid="lokasi">{l.pathname + l.search}</output>; }
function pasang(a: AdapterPalsu, jalur = "/keputusan-ppn") {
  localStorage.setItem("pos:perangkat", "PC kasir");
  return render(
    <MemoryRouter initialEntries={[jalur]}>
      <Lokasi />
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}

/** A purchase of the CV: 10 x 150.000 from the PKP supplier is PPN 165.000 (total 1.665.000); dated 1 Sep it is 97 days old on 7 Dec. */
async function beli(a: AdapterPalsu, nomor: string, tanggalNota = "2026-09-01", supplier = LAMINASI): Promise<{ id: string; ppn: number }> {
  const s = await satuanDari(a, CV, "HPL-0001");
  const f: FormBeli = {
    supplierId: supplier, supplierPkp: null, nomorNota: nomor, tanggalNota, tanggalTerima: tanggalNota, caraBayar: "tempo", jatuhTempo: "", hargaTermasukPpn: false,
    faktur: null, kasTunai: [], bayar: null, catatan: "",
    baris: [{ kunci: "0", barangId: s.barangId, satuanJualId: s.satuanJualId, kode: s.kode, nama: s.nama, satuan: s.satuan, isi: s.isi, qty: "10", qtyTeks: "10", harga: 150_000 }],
  };
  const sup = (await a.daftarSupplier(CV, "", 100, 0)).find((x) => x.id === supplier)!;
  const p = pratinjauPembelian(await a.pengaturanPajak(CV), f, sup.pkp ?? f.supplierPkp);
  if (!p.ok) throw new Error(p.kode);
  const j = await a.aksiSekali("simpan_pembelian", CV, kunciBaru(), muatanPembelian(f, p.hasil.total, { supplierPkpDiketahui: sup.pkp !== null }));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return { id: (j.data as { pembelian: { id: string } }).pembelian.id, ppn: p.hasil.ppn };
}
const putuskan = (a: AdapterPalsu, m: Record<string, unknown>) => a.aksiSekali("putuskan_ppn_masukan", CV, kunciBaru(), { versi: 1, alasan: "uji", ...m });
const dok = (id: string) => ({ pembelian_id: id });
const kirimanKe = (a: AdapterPalsu) => a.log.filter((x) => x.aksi === "putuskan_ppn_masukan");
const kotakAlasan = () => screen.getByLabelText("Alasan") as HTMLTextAreaElement;

describe("the payload and the words (data/ppn-keputusan.ts)", () => {
  it("each kind and each document kind carries exactly the contract's keys", () => {
    const p = { jenisDokumen: "pembelian" as const, dokumenId: ID_X };
    const o = { jenisDokumen: "ongkir" as const, dokumenId: ID_X };
    expect(muatanKeputusan({ dokumen: p, jenis: "dibebankan", alasan: "  faktur tidak datang " })).toEqual({ versi: 1, pembelian_id: ID_X, jenis: "dibebankan", alasan: "faktur tidak datang" });
    expect(muatanKeputusan({ dokumen: p, jenis: "dikreditkan", alasan: "x" })).toEqual({ versi: 1, pembelian_id: ID_X, jenis: "dikreditkan", alasan: "x" });
    expect(muatanKeputusan({ dokumen: o, jenis: "dibebankan", alasan: "x" })).toEqual({ versi: 1, pembagian_ongkir_id: ID_X, jenis: "dibebankan", alasan: "x" });
    expect(muatanKeputusan({ dokumen: o, jenis: "dikreditkan", alasan: "x" })).toEqual({ versi: 1, pembagian_ongkir_id: ID_X, jenis: "dikreditkan", alasan: "x" });
    expect(muatanKeputusan({ dokumen: p, jenis: "pembalikan", keputusanId: "k-1", alasan: "x" })).toEqual({ versi: 1, pembelian_id: ID_X, jenis: "pembalikan", keputusan_id: "k-1", alasan: "x" });
    expect(muatanKeputusan({ dokumen: o, jenis: "pembalikan", keputusanId: "k-1", alasan: "x" })).toEqual({ versi: 1, pembagian_ongkir_id: ID_X, jenis: "pembalikan", keputusan_id: "k-1", alasan: "x" });
  });

  it("the reason: 1 to 200 letters", () => {
    expect(periksaAlasan("   ")).toBe("Alasan wajib diisi");
    expect(periksaAlasan("a".repeat(200))).toBeNull();
    expect(periksaAlasan("a".repeat(201))).toBe("Alasan paling banyak 200 huruf");
  });

  it("every refusal code and cause has a sentence", () => {
    const s = (kode: string, rincian?: unknown) => pesanKeputusan({ kode, rincian });
    expect(s("PERAN_TIDAK_BOLEH")).toBe("Hanya pemilik yang boleh memutuskan PPN masukan");
    expect(s("ALASAN_WAJIB")).toBe("Alasan wajib diisi");
    expect(s("PEMBELIAN_TIDAK_DITEMUKAN")).toBe("Pembelian tidak ditemukan");
    expect(s("PEMBAGIAN_ONGKIR_TIDAK_DITEMUKAN")).toBe("Pembagian ongkir tidak ditemukan");
    expect(s("PEMBELIAN_SUDAH_DIBALIK")).toBe("Pembelian ini sudah dibatalkan atau dikoreksi");
    expect(s("PEMBAGIAN_ONGKIR_SUDAH_DIBALIK")).toBe("Pembagian ongkir ini sudah dibatalkan");
    expect(s("KEPUTUSAN_TIDAK_DITEMUKAN")).toBe("Keputusan PPN tidak ditemukan atau sudah dibatalkan");
    expect(s("KEPUTUSAN_PPN_SUDAH_ADA", { jenis: "dibebankan" })).toBe("Dokumen ini sudah punya keputusan PPN masukan. Batalkan dulu keputusan lama. Keputusan yang ada: dibebankan");
    expect(s("KEPUTUSAN_PPN_SUDAH_ADA")).toBe("Dokumen ini sudah punya keputusan PPN masukan. Batalkan dulu keputusan lama");
    expect(s("KEPUTUSAN_PPN_TIDAK_SESUAI", { jenis: "dikreditkan", sebab: "pembeli_non_pkp" })).toMatch(/Toko belum PKP/);
    expect(s("KEPUTUSAN_PPN_TIDAK_SESUAI", { jenis: "dibebankan", sebab: "ppn_nol" })).toMatch(/tidak punya PPN/);
    expect(s("KEPUTUSAN_PPN_TIDAK_SESUAI", { jenis: "dibebankan", ppn_dapat_dikreditkan: false })).toMatch(/sudah masuk biaya sejak awal/);
    expect(s("KEPUTUSAN_PPN_TIDAK_SESUAI", { jenis: "dikreditkan", ppn_dapat_dikreditkan: true, supplier_pkp: true })).toMatch(/sudah dapat dikreditkan sejak awal/);
    expect(s("KEPUTUSAN_PPN_TIDAK_SESUAI", { jenis: "dikreditkan", ppn_dapat_dikreditkan: false, supplier_pkp: false })).toMatch(/bukan PKP/);
    expect(s("KEPUTUSAN_PPN_TIDAK_SESUAI")).toBe("Keputusan PPN ini tidak sesuai dengan status dokumen");
    expect(s("MUATAN_TIDAK_VALID", { kolom: "alasan" })).toMatch(/Alasan tidak valid/);
    expect(s("MUATAN_TIDAK_VALID", { kolom: "jenis" })).toBe("Data permintaan tidak lengkap atau salah");
  });

  it("the confirmation says in words what will happen, per kind", () => {
    const d = { jenisDokumen: "pembelian" as const, dokumenId: ID_X, nomor: "INV-1", supplierNama: "PT Contoh" };
    expect(kalimatKonfirmasi("dibebankan", d).join(" ")).toMatch(/akan dibebankan ke biaya.*Stok, utang dan uang tidak berubah/);
    expect(kalimatKonfirmasi("dikreditkan", d).join(" ")).toMatch(/akan dikreditkan.*pengurang biaya/);
    expect(kalimatKonfirmasi("pembalikan", { ...d, jenisDokumen: "ongkir" }, "dibebankan").join(" ")).toMatch(/Keputusan dibebankan atas Tagihan ongkir INV-1.*dibatalkan/);
  });

  it("the offered kind follows the flag, and an active decision is one that nothing undoes", () => {
    expect(jenisUntuk({ ppnDapatDikreditkan: true })).toBe("dibebankan");
    expect(jenisUntuk({ ppnDapatDikreditkan: false })).toBe("dikreditkan");
    const k = (keputusanId: string, jenis: string, membalik: string | null = null, dokumenId = "d1") => ({ keputusanId, jenis, dokumenId, membalikKeputusanId: membalik }) as never;
    const peta = keputusanAktif([k("a", "dibebankan"), k("b", "pembalikan", "a"), k("c", "dikreditkan"), k("e", "dibebankan", null, "d2")]);
    expect([...peta.keys()].sort()).toEqual(["d1", "d2"]);
    expect(peta.get("d1")?.keputusanId).toBe("c");
    const baris = { bedaPkp: true, statusPpnMasukan: "menunggu_faktur", umurHari: 97 } as BarisPerluKeputusan;
    expect(sebabPerlu(baris, null)).toBe("Status PKP toko berbeda antara tanggal nota dan tanggal faktur atau pengaturan pajak; Faktur belum diterima setelah 97 hari");
    expect(sebabPerlu(baris, { jenis: "dibebankan" } as never)).toMatch(/Sudah ada keputusan \(dibebankan\), tetapi PPN dokumen sekarang Rp 0/);
  });
});

describe("the action in the fake (4.6)", () => {
  it("only the owner; the SQL's refusals in its order; a decision, its twin refused, then undone", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const { id, ppn } = await beli(a, "INV-A-1");
    const k = await palsuMasuk("kasir@contoh.test");
    expect(await putuskan(k, { ...dok(id), jenis: "dibebankan" })).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    expect(await putuskan(a, { ...dok(id), jenis: "dibebankan", alasan: "  " })).toMatchObject({ ok: false, kode: "ALASAN_WAJIB" });
    expect(await putuskan(a, { ...dok(id), jenis: "dibebankan", alasan: "a".repeat(201) })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "alasan" } });
    expect(await putuskan(a, { ...dok(id), pembagian_ongkir_id: id, jenis: "dibebankan" })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID" });
    expect(await putuskan(a, { ...dok(ID_X), jenis: "dibebankan" })).toMatchObject({ ok: false, kode: "PEMBELIAN_TIDAK_DITEMUKAN" });
    expect(await putuskan(a, { pembagian_ongkir_id: ID_X, jenis: "dibebankan" })).toMatchObject({ ok: false, kode: "PEMBAGIAN_ONGKIR_TIDAK_DITEMUKAN" });
    expect(await putuskan(a, { ...dok(id), jenis: "pembalikan" })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "keputusan_id" } });
    expect(await putuskan(a, { ...dok(id), jenis: "pembalikan", keputusan_id: ID_X })).toMatchObject({ ok: false, kode: "KEPUTUSAN_TIDAK_DITEMUKAN" });
    // a creditable document cannot be credited
    expect(await putuskan(a, { ...dok(id), jenis: "dikreditkan" })).toMatchObject({ ok: false, kode: "KEPUTUSAN_PPN_TIDAK_SESUAI", rincian: { jenis: "dikreditkan", ppn_dapat_dikreditkan: true } });
    const j = await putuskan(a, { ...dok(id), jenis: "dibebankan", alasan: "faktur tidak datang" });
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    const d = (j.data as { keputusan_ppn_masukan: { id: string; jenis: string; jumlah: number; kredit_efektif: boolean } }).keputusan_ppn_masukan;
    expect(d).toMatchObject({ jenis: "dibebankan", jumlah: ppn, kredit_efektif: false });
    expect(await putuskan(a, { ...dok(id), jenis: "dibebankan" })).toMatchObject({ ok: false, kode: "KEPUTUSAN_PPN_SUDAH_ADA", rincian: { keputusan_id: d.id, jenis: "dibebankan" } });
    // the report reads it: cost row +, the document's status
    const baris = await a.laporanKeputusanPpn(CV, { dari: "2026-12-01", sampai: "2026-12-31" }, 10, 0);
    expect(baris).toMatchObject([{ keputusanId: d.id, jenis: "dibebankan", jumlah: BigInt(ppn), biaya: BigInt(ppn), membalikKeputusanId: null, nomor: "INV-A-1" }]);
    expect(await a.perluKeputusanPpn(CV)).toEqual([]);
    const u = await putuskan(a, { ...dok(id), jenis: "pembalikan", keputusan_id: d.id, alasan: "salah" });
    expect(u.ok, JSON.stringify([u.kode, u.rincian])).toBe(true);
    expect(u.data).toMatchObject({ keputusan_ppn_masukan: { jenis: "pembalikan", jumlah: ppn, kredit_efektif: true } });
    const lagi = await a.laporanKeputusanPpn(CV, { dari: "2026-12-01", sampai: "2026-12-31" }, 10, 0);
    expect(lagi.map((x) => [x.jenis, x.biaya])).toEqual([["dibebankan", BigInt(ppn)], ["pembalikan", -BigInt(ppn)]]);
    expect(lagi[1]!.membalikKeputusanId).toBe(d.id);
    expect(await a.perluKeputusanPpn(CV)).toHaveLength(1);
    // the same decision cannot be undone twice
    expect(await putuskan(a, { ...dok(id), jenis: "pembalikan", keputusan_id: d.id })).toMatchObject({ ok: false, kode: "KEPUTUSAN_TIDAK_DITEMUKAN" });
  });

  it("dikreditkan: needs a PKP buyer (the faktur's day), and the document's PPN; a reversed document keeps no decision", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    // the CV is not PKP from 1 Aug to 31 Oct 2026, PKP again from 1 Nov: a purchase of 1 Sep carries its PPN in cost
    const dasar = a.beli.pajak[CV]![0]!;
    a.beli.pajak[CV]!.push({ ...dasar, id: "p-tidak", berlakuMulai: "2026-08-01", pkp: false, dibuatPada: "2026-12-07T01:00:00Z" });
    a.beli.pajak[CV]!.push({ ...dasar, id: "p-lagi", berlakuMulai: "2026-11-01", pkp: true, dibuatPada: "2026-12-07T02:00:00Z" });
    const { id, ppn } = await beli(a, "INV-B-1");
    expect(a.beli.pembelian.find((b) => b.id === id)!.ppnDapatDikreditkan).toBe(false);
    // no faktur: the buyer is judged on the document's own day, when it was not PKP
    expect(await putuskan(a, { ...dok(id), jenis: "dikreditkan" })).toMatchObject({ ok: false, kode: "KEPUTUSAN_PPN_TIDAK_SESUAI", rincian: { jenis: "dikreditkan", sebab: "pembeli_non_pkp" } });
    // a bill that cannot be charged to cost: it is in cost already
    expect(await putuskan(a, { ...dok(id), jenis: "dibebankan" })).toMatchObject({ ok: false, kode: "KEPUTUSAN_PPN_TIDAK_SESUAI", rincian: { jenis: "dibebankan", ppn_dapat_dikreditkan: false } });
    const f = await a.aksiSekali("catat_faktur_masukan", CV, kunciBaru(), { versi: 1, pembelian_id: id, jenis: "diterima", nomor_faktur: "0100000000001", tanggal_faktur: "2026-11-15", dpp: 1_375_000, ppn });
    expect(f.ok, JSON.stringify([f.kode, f.rincian])).toBe(true);
    expect(f.peringatan.map((x) => x.kode)).toContain("PKP_TANGGAL_BEDA");
    const perlu = await a.perluKeputusanPpn(CV);
    expect(perlu).toMatchObject([{ dokumenId: id, ppnDapatDikreditkan: false, fakturDiterima: true, bedaPkp: true, statusPpnMasukan: "biaya" }]);
    const j = await putuskan(a, { ...dok(id), jenis: "dikreditkan" });
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    expect(j.data).toMatchObject({ keputusan_ppn_masukan: { jenis: "dikreditkan", jumlah: ppn, kredit_efektif: true } });
    expect((await a.laporanKeputusanPpn(CV, { dari: "2026-12-01", sampai: "2026-12-31" }, 10, 0))[0]).toMatchObject({ jenis: "dikreditkan", biaya: -BigInt(ppn) });
    // reversing the purchase writes the pembalikan itself (decision 270)
    const minta = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "batalkan_pembelian", rujukan_id: id, alasan: "uji", rincian: {} });
    expect(minta.ok, JSON.stringify([minta.kode, minta.rincian])).toBe(true);
    {
      const pid = (minta.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
      await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-pemilik-1", pin: "222222" });
      const b = await a.aksiSekali("batalkan_pembelian", CV, kunciBaru(), { versi: 1, pembelian_id: id, alasan: "uji", persetujuan_id: pid });
      expect(b.ok, JSON.stringify([b.kode, b.rincian])).toBe(true);
      const sisa = await a.laporanKeputusanPpn(CV, { dari: "2026-12-01", sampai: "2026-12-31" }, 10, 0);
      expect(sisa.map((x) => x.jenis)).toEqual(["dikreditkan", "pembalikan"]);
      expect(await putuskan(a, { ...dok(id), jenis: "dibebankan" })).toMatchObject({ ok: false, kode: "PEMBELIAN_SUDAH_DIBALIK" });
    }
  });

  it("a document with no PPN (a non-PKP supplier): nothing to decide", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const { id } = await beli(a, "INV-C-1", "2026-12-01", BUKAN_PKP);
    expect(await putuskan(a, { ...dok(id), jenis: "dibebankan" })).toMatchObject({ ok: false, kode: "KEPUTUSAN_PPN_TIDAK_SESUAI" });
    a.beli.pembelian.find((b) => b.id === id)!.ppnDapatDikreditkan = true;
    expect(await putuskan(a, { ...dok(id), jenis: "dibebankan" })).toMatchObject({ ok: false, kode: "KEPUTUSAN_PPN_TIDAK_SESUAI", rincian: { sebab: "ppn_nol" } });
  });
});

describe("the screen", () => {
  it("lists the documents that wait with what the owner needs, and offers the one decision the document's flag allows", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const { id, ppn } = await beli(a, "INV-D-1");
    await beli(a, "INV-D-2", "2026-12-05");   // 2 days old: not on the list
    // the PPN report carries the DPP and the faktur's PPN of the documents
    const asli = a.ppnMasukan.bind(a);
    vi.spyOn(a, "ppnMasukan").mockImplementation(async (t, f, b, l) => (await asli(t, f, b, l)).map((x) => (x.dokumenId === id ? { ...x, dppFaktur: 1_375_000n, ppnFaktur: BigInt(ppn) } : x)));
    pasang(a);
    const baris = await screen.findByTestId(`perlu-${id}`);
    expect(screen.getAllByTestId(/^perlu-/)).toHaveLength(1);
    const t = within(baris);
    expect(t.getByText("PT Contoh Laminasi")).toBeTruthy();
    expect(t.getByText("INV-D-1")).toBeTruthy();
    expect(t.getByText("Pembelian")).toBeTruthy();
    expect(t.getByText("Faktur belum diterima setelah 97 hari")).toBeTruthy();
    await waitFor(() => expect(t.getByText("Rp 1.375.000")).toBeTruthy());
    expect(t.getAllByText("Rp 165.000")).toHaveLength(2);
    expect(t.getByRole("button", { name: "Bebankan ke biaya INV-D-1" })).toBeTruthy();
    expect(t.queryByRole("button", { name: /Kreditkan/ })).toBeNull();
    expect(screen.getByText("Belum ada keputusan PPN masukan")).toBeTruthy();
  });

  it("a decision: reason first, then the words of what happens, then one request; the list reloads and the history shows it, with its undo", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("pemilik@contoh.test");
    const { id, ppn } = await beli(a, "INV-E-1");
    pasang(a);
    await u.click(await screen.findByRole("button", { name: "Bebankan ke biaya INV-E-1" }));
    const f = await screen.findByRole("dialog", { name: "Bebankan PPN masukan ke biaya" });
    expect(f.getAttribute("aria-modal")).toBe("true");
    // nothing is sent without a reason
    await u.click(within(f).getByRole("button", { name: "Lanjut" }));
    expect(await within(f).findByText("Alasan wajib diisi")).toBeTruthy();
    expect(within(f).queryByLabelText("Yang akan terjadi")).toBeNull();
    await u.type(kotakAlasan(), "  faktur tidak datang ");
    await u.click(within(f).getByRole("button", { name: "Lanjut" }));
    const kata = within(f).getByLabelText("Yang akan terjadi");
    expect(kata.textContent).toMatch(/akan dibebankan ke biaya/);
    expect(kata.textContent).toMatch(/Stok, utang dan uang tidak berubah/);
    expect(kirimanKe(a)).toHaveLength(0);
    await u.click(within(f).getByRole("button", { name: "Kembali" }));
    expect(within(f).queryByLabelText("Yang akan terjadi")).toBeNull();
    await u.click(within(f).getByRole("button", { name: "Lanjut" }));
    await u.click(within(f).getByRole("button", { name: "Ya, catat keputusan" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const kirim = kirimanKe(a);
    expect(kirim).toHaveLength(1);
    expect(kirim[0]!.muatan).toEqual({ versi: 1, pembelian_id: id, jenis: "dibebankan", alasan: "faktur tidak datang" });
    expect(await screen.findByText(`Keputusan dicatat: PPN masukan Pembelian INV-E-1 dibebankan ke biaya, sebesar Rp ${ppn.toLocaleString("id-ID")}`)).toBeTruthy();
    // the list reloaded: the document is out, the decision is in the history, and it can be undone
    await waitFor(() => expect(screen.queryByTestId(`perlu-${id}`)).toBeNull());
    const riwayat = within(await screen.findByRole("table", { name: "Daftar keputusan PPN masukan" }));
    expect(riwayat.getByText("Dibebankan")).toBeTruthy();
    expect(riwayat.getByText("Berlaku")).toBeTruthy();
    expect(riwayat.getByText("faktur tidak datang")).toBeTruthy();
    await u.click(riwayat.getByRole("button", { name: "Batalkan keputusan INV-E-1" }));
    const b = await screen.findByRole("dialog", { name: "Batalkan keputusan PPN masukan" });
    await u.type(kotakAlasan(), "keliru");
    await u.click(within(b).getByRole("button", { name: "Lanjut" }));
    expect(within(b).getByLabelText("Yang akan terjadi").textContent).toMatch(/Keputusan dibebankan atas Pembelian INV-E-1 dari PT Contoh Laminasi akan dibatalkan/);
    await u.click(within(b).getByRole("button", { name: "Ya, catat keputusan" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const k1 = (kirim[0]!.muatan as { alasan: string }).alasan;
    expect(k1).toBe("faktur tidak datang");
    const akhir = kirimanKe(a);
    expect(akhir).toHaveLength(2);
    const keputusanId = (await a.laporanKeputusanPpn(CV, { dari: "2026-12-01", sampai: "2026-12-31" }, 10, 0))[0]!.keputusanId;
    expect(akhir[1]!.muatan).toEqual({ versi: 1, pembelian_id: id, jenis: "pembalikan", keputusan_id: keputusanId, alasan: "keliru" });
    // undone: the document waits again, the history keeps both rows and offers no undo
    expect(await screen.findByTestId(`perlu-${id}`)).toBeTruthy();
    const r2 = within(await screen.findByRole("table", { name: "Daftar keputusan PPN masukan" }));
    await waitFor(() => expect(r2.getByText("Dibatalkan")).toBeTruthy());
    expect(r2.getByText("Membalik keputusan")).toBeTruthy();
    expect(r2.queryByRole("button", { name: /Batalkan keputusan/ })).toBeNull();
  });

  it("a freight bill is decided with pembagian_ongkir_id, and a refusal shows its sentence", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("pemilik@contoh.test");
    const baris: BarisPerluKeputusan = {
      jenisDokumen: "ongkir", dokumenId: ID_X, supplierNama: "CV Contoh Ekspedisi", nomor: "TGH-1", tanggalNota: "2026-09-02", tanggal: "2026-09-02", ppn: 33_000n,
      ppnDapatDikreditkan: true, fakturDiterima: false, nomorFaktur: null, tanggalFaktur: null, kreditEfektif: true, statusPpnMasukan: "menunggu_faktur", bedaPkp: false, umurHari: 96,
    };
    vi.spyOn(a, "perluKeputusanPpn").mockResolvedValue([baris]);
    pasang(a);
    expect(await screen.findByText("Tagihan ongkir")).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Bebankan ke biaya TGH-1" }));
    await u.type(kotakAlasan(), "uji");
    await u.click(screen.getByRole("button", { name: "Lanjut" }));
    await u.click(screen.getByRole("button", { name: "Ya, catat keputusan" }));
    expect(await screen.findByText("Pembagian ongkir tidak ditemukan")).toBeTruthy();
    expect(kirimanKe(a)[0]!.muatan).toEqual({ versi: 1, pembagian_ongkir_id: ID_X, jenis: "dibebankan", alasan: "uji" });
    // the form is back on the reason, and a refusal kept the intent: the second try is the same request key
    expect(screen.getByRole("dialog", { name: "Bebankan PPN masukan ke biaya" })).toBeTruthy();
  });

  it("a creditable document offered 'Kreditkan' by a read that says it is not: the database's refusal is shown in words", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("pemilik@contoh.test");
    const { id } = await beli(a, "INV-F-1");
    const asli = a.perluKeputusanPpn.bind(a);
    vi.spyOn(a, "perluKeputusanPpn").mockImplementation(async (t) => (await asli(t)).map((x) => ({ ...x, ppnDapatDikreditkan: false })));
    pasang(a);
    await u.click(await screen.findByRole("button", { name: "Kreditkan INV-F-1" }));
    await u.type(kotakAlasan(), "uji");
    await u.click(screen.getByRole("button", { name: "Lanjut" }));
    await u.click(screen.getByRole("button", { name: "Ya, catat keputusan" }));
    expect(await screen.findByText("PPN dokumen ini sudah dapat dikreditkan sejak awal, jadi tidak perlu dikreditkan lagi")).toBeTruthy();
    expect(kirimanKe(a)[0]!.muatan).toEqual({ versi: 1, pembelian_id: id, jenis: "dikreditkan", alasan: "uji" });
  });

  it("a refusal keeps the request key: the second try is the same request", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("pemilik@contoh.test");
    await beli(a, "INV-G-1");
    const asli = a.aksiSekali.bind(a);
    const kunci: string[] = [];
    let n = 0;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, k, muatan) => {
      if (ak !== "putuskan_ppn_masukan") return asli(ak, toko, k, muatan);
      kunci.push(k);
      return n++ === 0 ? { ok: false, kode: "KEPUTUSAN_PPN_TIDAK_SESUAI", pesan: "x", rincian: { jenis: "dibebankan", sebab: "ppn_nol" }, ref_galat: null, peringatan: [], data: null } as never : asli(ak, toko, k, muatan);
    });
    pasang(a);
    await u.click(await screen.findByRole("button", { name: "Bebankan ke biaya INV-G-1" }));
    await u.type(kotakAlasan(), "uji");
    await u.click(screen.getByRole("button", { name: "Lanjut" }));
    await u.click(screen.getByRole("button", { name: "Ya, catat keputusan" }));
    expect(await screen.findByText("Dokumen ini tidak punya PPN, jadi tidak ada yang bisa diputuskan")).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Lanjut" }));
    await u.click(screen.getByRole("button", { name: "Ya, catat keputusan" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(kunci).toHaveLength(2);
    expect(kunci[0]).toBe(kunci[1]);
  });

  /** A decision form of the first document, filled and sent while `aksiSekali` is replaced by `ganti` for this action. */
  async function kirimHilang(a: AdapterPalsu, nomor: string, ganti: (asli: AdapterPalsu["aksiSekali"], kunci: string[], k: { putus: boolean }) => AdapterPalsu["aksiSekali"]) {
    const u = userEvent.setup();
    const asli = a.aksiSekali.bind(a);
    const k = { putus: true };
    const kunci: string[] = [];
    vi.spyOn(a, "aksiSekali").mockImplementation(ganti(asli, kunci, k));
    pasang(a);
    await u.click(await screen.findByRole("button", { name: `Bebankan ke biaya ${nomor}` }));
    const f = await screen.findByRole("dialog", { name: "Bebankan PPN masukan ke biaya" });
    await u.type(kotakAlasan(), "uji");
    await u.click(within(f).getByRole("button", { name: "Lanjut" }));
    await u.click(within(f).getByRole("button", { name: "Ya, catat keputusan" }));
    expect(await within(f).findByText(/Pengiriman belum pasti/, {}, { timeout: 10_000 })).toBeTruthy();
    expect(kotakAlasan().disabled).toBe(true);
    expect(within(f).queryByRole("button", { name: "Ya, catat keputusan" })).toBeNull();
    return { u, f, k, kunci };
  }

  it("a lost answer (written, not answered) locks the form; Kirim ulang sends the same request and the decision is stored once", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const { id } = await beli(a, "INV-H-1");
    const { u, f, k, kunci } = await kirimHilang(a, "INV-H-1", (asli, kunci, k) => async (ak, toko, kc, muatan) => {
      if (ak === "putuskan_ppn_masukan") {
        kunci.push(kc);
        if (k.putus) { await asli(ak, toko, kc, muatan); throw new GalatTransport("Failed to fetch"); }
      }
      return asli(ak, toko, kc, muatan);
    });
    k.putus = false;
    await u.click(within(f).getByRole("button", { name: "Kirim ulang" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(new Set(kunci).size).toBe(1);
    expect((await a.laporanKeputusanPpn(CV, { dari: "2026-12-01", sampai: "2026-12-31" }, 10, 0)).filter((x) => x.dokumenId === id)).toHaveLength(1);
  }, 40_000);

  it("a request that never arrived: leaving the page and coming back, the document's form is the locked one and Kirim ulang re-sends the same key", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const { id } = await beli(a, "INV-J-1");
    const { u, k, kunci } = await kirimHilang(a, "INV-J-1", (asli, kunci, k) => async (ak, toko, kc, muatan) => {
      if (ak === "putuskan_ppn_masukan") {
        kunci.push(kc);
        if (k.putus) throw new GalatTransport("Failed to fetch");   // never written
      }
      return asli(ak, toko, kc, muatan);
    });
    // leave the page (the form is locked: its only ways out are the page itself) and come back
    await u.click(screen.getByRole("link", { name: "Kas harian", hidden: true }));
    await waitFor(() => expect(screen.getByTestId("lokasi").textContent).toBe("/kas"));
    await u.click(screen.getByRole("link", { name: "Keputusan PPN masukan", hidden: true }));
    await u.click(await screen.findByRole("button", { name: "Bebankan ke biaya INV-J-1" }));
    const g = await screen.findByRole("dialog");
    expect(await within(g).findByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(kotakAlasan().value).toBe("uji");
    expect(kotakAlasan().disabled).toBe(true);
    k.putus = false;
    await u.click(within(g).getByRole("button", { name: "Kirim ulang" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(new Set(kunci).size).toBe(1);
    expect((await a.laporanKeputusanPpn(CV, { dari: "2026-12-01", sampai: "2026-12-31" }, 10, 0)).filter((x) => x.dokumenId === id)).toHaveLength(1);
  }, 40_000);

  it("the form is modal and belongs to its document: the page behind is inert, Tab stays inside, Escape closes, another document starts empty", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("pemilik@contoh.test");
    await beli(a, "INV-I-1");
    await beli(a, "INV-I-2");
    pasang(a);
    const tombolSatu = await screen.findByRole("button", { name: "Bebankan ke biaya INV-I-1" });
    await u.click(tombolSatu);
    const f = await screen.findByRole("dialog", { name: "Bebankan PPN masukan ke biaya" });
    expect(screen.getByRole("table", { name: "Dokumen perlu keputusan PPN" }).closest("[inert]")).not.toBeNull();
    await u.type(kotakAlasan(), "alasan satu");
    await u.tab();
    await u.tab();
    await u.tab();
    expect(f.contains(document.activeElement)).toBe(true);
    await u.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await u.click(screen.getByRole("button", { name: "Bebankan ke biaya INV-I-2" }));
    const g = await screen.findByRole("dialog", { name: "Bebankan PPN masukan ke biaya" });
    expect(within(g).getByText(/INV-I-2/)).toBeTruthy();
    expect(kotakAlasan().value).toBe("");
  });

  it("only the owner: a cashier gets the sentence, not the lists, and no sidebar entry; the reads refuse a cashier as well", async () => {
    const a = await palsuMasuk("kasir@contoh.test");
    const baca = vi.spyOn(a, "perluKeputusanPpn");
    pasang(a);
    expect(await screen.findByText("Keputusan PPN masukan hanya untuk pemilik.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Keputusan PPN masukan" })).toBeNull();
    expect(baca).not.toHaveBeenCalled();
    await expect(a.perluKeputusanPpn(CV)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
  });

  it("a failed read says so, with no list", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    vi.spyOn(a, "perluKeputusanPpn").mockRejectedValue(new GalatTransport("Failed to fetch"));
    pasang(a);
    expect(await screen.findByText("Tidak ada koneksi")).toBeTruthy();
    expect(screen.queryAllByTestId(/^perlu-/)).toHaveLength(0);
  });
});

describe("review fixes: a frozen decision is settled first, the active decision is looked up on its own", () => {
  /** The first document's decision written, its answer lost, the screen left: back on /kas with the intent kept frozen. */
  async function bekuTertulis(a: AdapterPalsu, nomor: string) {
    const asli = a.aksiSekali.bind(a);
    const k = { putus: true };
    const kunci: string[] = [];
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kc, muatan) => {
      if (ak === "putuskan_ppn_masukan") {
        kunci.push(kc);
        if (k.putus) { await asli(ak, toko, kc, muatan); throw new GalatTransport("Failed to fetch"); }   // written, the answer is lost
      }
      return asli(ak, toko, kc, muatan);
    });
    const u = userEvent.setup();
    const h = pasang(a);
    await u.click(await screen.findByRole("button", { name: `Bebankan ke biaya ${nomor}` }));
    const f = await screen.findByRole("dialog", { name: "Bebankan PPN masukan ke biaya" });
    await u.type(kotakAlasan(), "alasan lama");
    await u.click(within(f).getByRole("button", { name: "Lanjut" }));
    await u.click(within(f).getByRole("button", { name: "Ya, catat keputusan" }));
    expect(await within(f).findByText(/Pengiriman belum pasti/, {}, { timeout: 10_000 })).toBeTruthy();
    await u.click(screen.getByRole("link", { name: "Kas harian", hidden: true }));
    await waitFor(() => expect(screen.getByTestId("lokasi").textContent).toBe("/kas"));
    return { u, k, kunci, h };
  }
  const kembali = (u: ReturnType<typeof userEvent.setup>) => u.click(screen.getByRole("link", { name: "Keputusan PPN masukan", hidden: true }));
  const riwayatDb = (a: AdapterPalsu) => a.laporanKeputusanPpn(CV, { dari: "2026-01-01", sampai: "2026-12-31" }, 50, 0);

  it("coming back, the frozen form opens by itself; nothing else can be done until it is settled, and it ends in a true 'Keputusan dicatat'", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    await beli(a, "INV-K-1");
    await beli(a, "INV-K-2");
    const { u, k, kunci } = await bekuTertulis(a, "INV-K-1");
    await kembali(u);
    const g = await screen.findByRole("dialog");
    expect(await within(g).findByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(kotakAlasan().value).toBe("alasan lama");
    expect(screen.getByRole("table", { name: "Dokumen perlu keputusan PPN" }).closest("[inert]")).not.toBeNull();
    k.putus = false;
    await u.click(within(g).getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText(/Keputusan dicatat: PPN masukan Pembelian INV-K-1 dibebankan ke biaya/)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect((await riwayatDb(a)).filter((x) => x.jenis === "dibebankan")).toHaveLength(1);
    // undone, then decided again: a new request, and the old one is not replayed
    await u.click(await screen.findByRole("button", { name: "Batalkan keputusan INV-K-1" }));
    await u.type(kotakAlasan(), "keliru");
    await u.click(screen.getByRole("button", { name: "Lanjut" }));
    await u.click(screen.getByRole("button", { name: "Ya, catat keputusan" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await u.click(await screen.findByRole("button", { name: "Bebankan ke biaya INV-K-1" }));
    const h = await screen.findByRole("dialog");
    expect(within(h).queryByText(/Pengiriman belum pasti/)).toBeNull();
    expect(kotakAlasan().value).toBe("");
    await u.type(kotakAlasan(), "baru");
    await u.click(within(h).getByRole("button", { name: "Lanjut" }));
    await u.click(within(h).getByRole("button", { name: "Ya, catat keputusan" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // the first request, the undo, and the new decision: three keys, the old one not replayed
    expect(new Set(kunci).size).toBe(3);
    const db = await riwayatDb(a);
    expect(db.filter((x) => x.jenis === "dibebankan")).toHaveLength(2);
  }, 60_000);

  it("a frozen decision that was undone meanwhile ends in 'sudah dibatalkan', never in 'Keputusan dicatat'", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const { id } = await beli(a, "INV-M-1");
    const { u, k } = await bekuTertulis(a, "INV-M-1");
    k.putus = false;
    const asal = (await riwayatDb(a))[0]!;
    expect((await a.aksiSekali("putuskan_ppn_masukan", CV, kunciBaru(), { versi: 1, pembelian_id: id, jenis: "pembalikan", keputusan_id: asal.keputusanId, alasan: "uji" })).ok).toBe(true);
    await kembali(u);
    const g = await screen.findByRole("dialog");
    await u.click(await within(g).findByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText("Keputusan itu sudah dibatalkan. Tidak ada keputusan yang berlaku untuk dokumen ini.")).toBeTruthy();
    expect(screen.queryByText(/Keputusan dicatat/)).toBeNull();
  }, 40_000);

  it("a successful undo drops the document's leftover intents of the earlier decision", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const { id } = await beli(a, "INV-N-1");
    const { h } = await bekuTertulis(a, "INV-N-1");
    h.unmount();
    const tersisa = () => Object.keys(sessionStorage).filter((x) => x.includes(`putuskan-pembelian-${id}-`));
    expect(tersisa()).toHaveLength(1);
    const asal = (await riwayatDb(a))[0]!;
    function Pembalik() {
      const { saya, tokoAktif } = useApp();
      if (!saya || !tokoAktif) return null;
      return <PutuskanPpn toko={CV} dokumen={{ jenisDokumen: "pembelian", dokumenId: id, nomor: "INV-N-1", supplierNama: "PT Contoh Laminasi" }} jenis="pembalikan"
        keputusan={{ id: asal.keputusanId, jenis: "dibebankan" }} onTutup={() => {}} onSelesai={() => {}} />;
    }
    vi.mocked(a.aksiSekali).mockRestore();
    const u = userEvent.setup();
    render(<MemoryRouter><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><Pembalik /></PenyediaApp></MemoryRouter>);
    const f = await screen.findByRole("dialog", { name: "Batalkan keputusan PPN masukan" });
    await u.type(kotakAlasan(), "keliru");
    await u.click(within(f).getByRole("button", { name: "Lanjut" }));
    await u.click(within(f).getByRole("button", { name: "Ya, catat keputusan" }));
    await waitFor(async () => expect((await riwayatDb(a)).map((x) => x.jenis)).toEqual(["dibebankan", "pembalikan"]));
    await waitFor(() => expect(tersisa()).toHaveLength(0));
  }, 40_000);

  const baris = (n: number): BarisKeputusanPpn => ({
    keputusanId: `0c0f0000-0000-4000-8000-${String(n).padStart(12, "0")}`, tanggal: "2026-12-01", waktu: "2026-12-01T03:00:00Z", jenis: "dibebankan", jenisDokumen: "pembelian",
    dokumenId: ID_X, nomor: "X", supplierId: LAMINASI, supplierNama: "S", jumlah: 1n, biaya: 1n, alasan: null, membalikKeputusanId: null, dibuatOleh: "o",
  });

  it("the active decision is looked up from a fixed floor whatever the history filter says", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    await beli(a, "INV-O-1");
    const baca = vi.spyOn(a, "laporanKeputusanPpn");
    pasang(a);
    await screen.findByRole("button", { name: "Bebankan ke biaya INV-O-1" });
    fireEvent.change(screen.getByLabelText("Keputusan dari tanggal"), { target: { value: "2026-12-07" } });
    await userEvent.setup().click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(() => expect(baca.mock.calls.length).toBeGreaterThanOrEqual(2));
    for (const c of baca.mock.calls) expect(c[1].dari).toBe("2026-01-01");
  });

  it("a lookup cut off by the page limit, or failed, offers no decision button and says so", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    await beli(a, "INV-P-1");
    let n = 0;
    const baca = vi.spyOn(a, "laporanKeputusanPpn").mockImplementation(async () => Array.from({ length: 200 }, () => baris(++n)));
    pasang(a);
    const r = await screen.findByTestId(/^perlu-/);
    expect(within(r).getByText("Keputusan dokumen ini tidak bisa dipastikan. Muat ulang.")).toBeTruthy();
    expect(within(r).queryByRole("button")).toBeNull();
    expect(screen.getByText(/Daftar dibatasi/)).toBeTruthy();
    baca.mockRejectedValue(new GalatTransport("Failed to fetch"));
    await userEvent.setup().click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(() => expect(screen.queryByText(/Daftar dibatasi/)).toBeNull());
    const r2 = await screen.findByTestId(/^perlu-/);
    expect(within(r2).getByText("Keputusan dokumen ini tidak bisa dipastikan. Muat ulang.")).toBeTruthy();
    expect(within(r2).queryByRole("button")).toBeNull();
  });

  it("after a failed read nothing stale stays: no 'Daftar dibatasi' banner, no list", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    await beli(a, "INV-Q-1");
    let n = 0;
    vi.spyOn(a, "laporanKeputusanPpn").mockImplementation(async () => Array.from({ length: 200 }, () => baris(++n)));
    pasang(a);
    expect(await screen.findByText(/Daftar dibatasi/)).toBeTruthy();
    vi.spyOn(a, "perluKeputusanPpn").mockRejectedValue(new GalatTransport("Failed to fetch"));
    await userEvent.setup().click(screen.getByRole("button", { name: "Muat ulang" }));
    expect(await screen.findByText("Tidak ada koneksi")).toBeTruthy();
    expect(screen.queryByText(/Daftar dibatasi/)).toBeNull();
    expect(screen.queryAllByTestId(/^keputusan-/)).toHaveLength(0);
  });
});

describe("the reload after an answer", () => {
  it("when the list cannot be read again, the answer is not told as fact", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("pemilik@contoh.test");
    await beli(a, "INV-R-1");
    pasang(a);
    await u.click(await screen.findByRole("button", { name: "Bebankan ke biaya INV-R-1" }));
    await u.type(kotakAlasan(), "uji");
    await u.click(screen.getByRole("button", { name: "Lanjut" }));
    vi.spyOn(a, "perluKeputusanPpn").mockRejectedValue(new GalatTransport("Failed to fetch"));
    await u.click(screen.getByRole("button", { name: "Ya, catat keputusan" }));
    expect(await screen.findByText("Jawaban diterima, tetapi daftar tidak bisa dimuat ulang. Tekan Muat ulang untuk memastikan keputusan yang berlaku.")).toBeTruthy();
    expect(screen.queryByText(/Keputusan dicatat/)).toBeNull();
    expect(kirimanKe(a)).toHaveLength(1);
  });
});

describe("review round: keys, the lock, and leaving a frozen form", () => {
  it("F7 does not open the quick Kasir while a form is open", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("pemilik@contoh.test");
    await beli(a, "INV-S-1");
    pasang(a);
    await u.click(await screen.findByRole("button", { name: "Bebankan ke biaya INV-S-1" }));
    await screen.findByRole("dialog", { name: "Bebankan PPN masukan ke biaya" });
    await u.keyboard("{F7}");
    expect(screen.queryByRole("dialog", { name: "Kasir cepat" })).toBeNull();
    expect(document.querySelector("[data-kasir-cepat]")).toBeNull();
  });
});

describe("review round: the screen lock, a held answer, leaving a frozen form", () => {
  afterEach(() => simpanTerkunci(null));
  const UID = "uid-pemilik-1";
  const siarkan = (nilai: string | null) => window.dispatchEvent(new StorageEvent("storage", { key: KUNCI_LAYAR, newValue: nilai }));
  const riwayatDb = (a: AdapterPalsu) => a.laporanKeputusanPpn(CV, { dari: "2026-01-01", sampai: "2026-12-31" }, 50, 0);

  it("a form that mounts while the lock shows leaves the lock, its password box and the side menu usable; the page content behind the form is inert", async () => {
    simpanTerkunci(UID);
    const a = await palsuMasuk("pemilik@contoh.test");
    await beli(a, "INV-T-1");
    pasang(a);
    const kunci = await screen.findByRole("dialog", { name: "Layar terkunci" });
    fireEvent.click(await screen.findByRole("button", { name: "Bebankan ke biaya INV-T-1", hidden: true }));
    await screen.findByRole("dialog", { name: "Bebankan PPN masukan ke biaya", hidden: true });
    expect(kunci.closest("[inert]")).toBeNull();
    expect(within(kunci).getByLabelText("Sandi").closest("[inert]")).toBeNull();
    expect(document.getElementById("menu-samping")!.closest("[inert]")).toBeNull();
    expect(screen.getByRole("table", { name: "Dokumen perlu keputusan PPN", hidden: true }).closest("[inert]")).not.toBeNull();
  });

  /** A decision written whose answer was lost, the page left: a frozen intent is kept. */
  async function bekuHilang(a: AdapterPalsu, nomor: string) {
    const asli = a.aksiSekali.bind(a);
    const k = { putus: true };
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kc, muatan) => {
      if (ak === "putuskan_ppn_masukan" && k.putus) { await asli(ak, toko, kc, muatan); throw new GalatTransport("Failed to fetch"); }
      return asli(ak, toko, kc, muatan);
    });
    const u = userEvent.setup();
    pasang(a);
    await u.click(await screen.findByRole("button", { name: `Bebankan ke biaya ${nomor}` }));
    const f = await screen.findByRole("dialog", { name: "Bebankan PPN masukan ke biaya" });
    await u.type(kotakAlasan(), "uji");
    await u.click(within(f).getByRole("button", { name: "Lanjut" }));
    await u.click(within(f).getByRole("button", { name: "Ya, catat keputusan" }));
    expect(await within(f).findByText(/Pengiriman belum pasti/, {}, { timeout: 10_000 })).toBeTruthy();
    return { u, k, f };
  }

  it("a kept frozen intent does not open its form under the lock; it opens once the screen is unlocked", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    await beli(a, "INV-U-1");
    const { u } = await bekuHilang(a, "INV-U-1");
    await u.click(screen.getByRole("link", { name: "Kas harian", hidden: true }));
    await waitFor(() => expect(screen.getByTestId("lokasi").textContent).toBe("/kas"));
    simpanTerkunci(UID);
    siarkan(UID);
    await screen.findByRole("dialog", { name: "Layar terkunci" });
    fireEvent.click(screen.getByRole("link", { name: "Keputusan PPN masukan", hidden: true }));
    await waitFor(() => expect(screen.getByTestId("lokasi").textContent).toBe("/keputusan-ppn"));
    await screen.findByRole("table", { name: "Dokumen perlu keputusan PPN", hidden: true });
    expect(screen.queryByRole("dialog", { name: "Bebankan PPN masukan ke biaya", hidden: true })).toBeNull();
    simpanTerkunci(null);
    siarkan(null);
    const f = await screen.findByRole("dialog", { name: "Bebankan PPN masukan ke biaya" });
    expect(await within(f).findByText(/Pengiriman belum pasti/)).toBeTruthy();
  }, 40_000);

  it("a held answer that lands while the page is left, the decision undone, then back: 'sudah dibatalkan', never 'Keputusan dicatat'", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const { id } = await beli(a, "INV-V-1");
    const asli = a.aksiSekali.bind(a);
    let lepas: () => void = () => {};
    const gerbang = new Promise<void>((r) => { lepas = r; });
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kc, muatan) => {
      if (ak === "putuskan_ppn_masukan") await gerbang;
      return asli(ak, toko, kc, muatan);
    });
    const u = userEvent.setup();
    pasang(a);
    await u.click(await screen.findByRole("button", { name: "Bebankan ke biaya INV-V-1" }));
    const f = await screen.findByRole("dialog", { name: "Bebankan PPN masukan ke biaya" });
    await u.type(kotakAlasan(), "uji");
    await u.click(within(f).getByRole("button", { name: "Lanjut" }));
    await u.click(within(f).getByRole("button", { name: "Ya, catat keputusan" }));
    await u.click(screen.getByRole("link", { name: "Kas harian", hidden: true }));
    await waitFor(() => expect(screen.getByTestId("lokasi").textContent).toBe("/kas"));
    lepas();
    await waitFor(() => expect(Object.entries(sessionStorage).some(([kk, v]) => kk.includes("ppn-keputusan") && v.includes('"selesai":true'))).toBe(true));
    const baru = (await riwayatDb(a))[0]!;
    expect((await a.aksiSekali("putuskan_ppn_masukan", CV, kunciBaru(), { versi: 1, pembelian_id: id, jenis: "pembalikan", keputusan_id: baru.keputusanId, alasan: "uji" })).ok).toBe(true);
    await u.click(screen.getByRole("link", { name: "Keputusan PPN masukan", hidden: true }));
    expect(await screen.findByText("Keputusan itu sudah dibatalkan. Tidak ada keputusan yang berlaku untuk dokumen ini.")).toBeTruthy();
    expect(screen.queryByText(/Keputusan dicatat/)).toBeNull();
  }, 40_000);

  it("a frozen form can be left with the button; the kept request is the same key when the page is opened again", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    await beli(a, "INV-W-1");
    const kunci: string[] = [];
    const asli = a.aksiSekali.bind(a);
    const k = { putus: true };
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kc, muatan) => {
      if (ak === "putuskan_ppn_masukan") { kunci.push(kc); if (k.putus) throw new GalatTransport("Failed to fetch"); }
      return asli(ak, toko, kc, muatan);
    });
    const u = userEvent.setup();
    pasang(a);
    await u.click(await screen.findByRole("button", { name: "Bebankan ke biaya INV-W-1" }));
    const f = await screen.findByRole("dialog", { name: "Bebankan PPN masukan ke biaya" });
    await u.type(kotakAlasan(), "uji");
    await u.click(within(f).getByRole("button", { name: "Lanjut" }));
    await u.click(within(f).getByRole("button", { name: "Ya, catat keputusan" }));
    expect(await within(f).findByText(/Pengiriman belum pasti/, {}, { timeout: 10_000 })).toBeTruthy();
    await u.click(within(f).getByRole("button", { name: "Tinggalkan halaman ini" }));
    await waitFor(() => expect(screen.getByTestId("lokasi").textContent).toBe("/kasir"));
    await u.click(screen.getByRole("link", { name: "Keputusan PPN masukan" }));
    const g = await screen.findByRole("dialog", { name: "Bebankan PPN masukan ke biaya" });
    expect(await within(g).findByText(/Pengiriman belum pasti/)).toBeTruthy();
    k.putus = false;
    await u.click(within(g).getByRole("button", { name: "Kirim ulang" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(new Set(kunci).size).toBe(1);
    expect(await screen.findByText(/Keputusan dicatat/)).toBeTruthy();
  }, 40_000);
});
