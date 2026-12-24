// [rev 3.8] The Supplier and Pembelian screens (4.6-4.8) on the fake adapter: a kasir never reaches them
// (no cost shown), the owner enters a purchase with PPN and pays it off, a kasir_senior buys with the
// owner's PIN at the till, the owner reverses a payment whose money has moved (tarik), and the Supplier
// import shows the database's row errors. Every name and number is invented.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { muatanPembelian, pratinjauPembelian, type FormBeli } from "../src/data/pembelian.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2, satuanDari } from "./bantu.ts";
import { xlsxSupplier } from "./xlsx-bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
afterEach(() => vi.restoreAllMocks());
const LAMINASI = "0c0f0000-0000-4000-8000-5e0000000001";

async function siap(email: string, jalur: string, sebelum?: (a: AdapterPalsu) => void | Promise<void>) {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk(email, "sandi123");
  await sebelum?.(a);
  render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  return a;
}

const tanggal = (label: string, nilai: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: nilai } });

/** The entry form: supplier, nota, one line of HPL-0001. */
async function isiPembelian(u: U, nomor: string, qty: string, harga: string) {
  const sup = await screen.findByRole("combobox", { name: "Supplier" });
  await waitFor(() => expect(within(sup).getAllByRole("option").length).toBeGreaterThan(1));
  await u.selectOptions(sup, LAMINASI);
  await u.type(screen.getByLabelText("Nomor nota"), nomor);
  tanggal("Tanggal nota", "2026-12-05");
  tanggal("Tanggal terima", "2026-12-06");
  await u.type(screen.getByLabelText("Cari barang"), "HPL-0001");
  await u.click(await within(await screen.findByRole("list", { name: "Pilihan barang" })).findByRole("button", { name: /HPL-0001/ }));
  const q = screen.getByLabelText("Qty baris 1");
  await u.clear(q);
  await u.type(q, qty);
  await u.type(screen.getByLabelText("Harga baris 1"), harga);
}

async function setujuiPemilik(u: U) {
  const d = await screen.findByRole("dialog", { name: "Persetujuan" });
  await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
  const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
  // a purchase kind offers the owner only
  await waitFor(() => expect(within(pilih).getAllByRole("option").map((o) => o.textContent)).toEqual(expect.arrayContaining([expect.stringContaining("Pemilik")])));
  expect(within(pilih).queryByRole("option", { name: /Senior/ })).toBeNull();
  await u.selectOptions(pilih, "uid-pemilik-1");
  await u.type(within(d).getByLabelText("PIN penyetuju"), "222222");
  await u.click(within(d).getByRole("button", { name: "Setujui" }));
}

describe("Pembelian screens", () => {
  it("a kasir sees neither the menu entries nor the pages (no purchase cost reaches a kasir)", async () => {
    const a = await siap("kasir@contoh.test", "/pembelian");
    expect(await screen.findByText(/Halaman pembelian hanya untuk pemilik/)).toBeTruthy();
    const nav = screen.getByRole("navigation");
    for (const t of ["Pembelian", "Utang supplier", "Supplier"]) expect(within(nav).queryByRole("link", { name: t })).toBeNull();
    expect(a.log.length).toBe(0);
    expect(screen.queryByText(/Rp/)).toBeNull();
  });

  it("the owner enters a purchase with PPN; the stock rises, the debt shows on Utang supplier and a payment clears it", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/pembelian/baru");
    const awal = Number((await satuanDari(a, CV, "HPL-0001")).stokDasar);
    await isiPembelian(u, "INV-LAM-101", "10", "150000");
    expect(await screen.findByTestId("ppn-pembelian")).toHaveProperty("textContent", "Rp 165.000");
    expect(screen.getByTestId("total-pembelian").textContent).toBe("Rp 1.665.000");
    await u.click(screen.getByRole("button", { name: "Simpan pembelian (Rp 1.665.000)" }));
    expect(await screen.findByText(/Pembelian INV-LAM-101 disimpan\. Total Rp 1\.665\.000, sisa utang Rp 1\.665\.000/)).toBeTruthy();
    const kirim = a.log.filter((x) => x.aksi === "simpan_pembelian");
    expect(kirim).toHaveLength(1);
    expect(kirim[0]!.muatan).toMatchObject({ total_tampil: 1_665_000, harga_termasuk_ppn: false, supplier_pkp: null, baris: [{ qty: "10", harga_satuan: 150_000 }] });
    expect(Number((await satuanDari(a, CV, "HPL-0001")).stokDasar)).toBe(awal + 10);

    await u.click(within(screen.getByRole("navigation")).getByRole("link", { name: "Utang supplier" }));
    expect((await screen.findByTestId("utang-PT Contoh Laminasi")).textContent).toBe("Rp 1.665.000");
    await u.click(screen.getByRole("button", { name: "Buka PT Contoh Laminasi" }));
    await u.click(await screen.findByRole("button", { name: "Isi semua sisa" }));
    await u.type(screen.getByLabelText("Referensi pembayaran"), "TRF-LAM-1");
    await u.click(screen.getByRole("button", { name: "Bayar Rp 1.665.000" }));
    expect(await screen.findByText(/Pembayaran Rp 1\.665\.000 tercatat \(rekening\)\. 1 tagihan lunas\./)).toBeTruthy();
    expect(await screen.findByText("Tidak ada utang supplier")).toBeTruthy();
    expect(a.log.find((x) => x.aksi === "bayar_supplier")!.muatan).toMatchObject({ tempat: "rekening", jumlah: 1_665_000, referensi: "TRF-LAM-1" });
  });

  it("the Qty box shows dots while typed: 1250 digit by digit", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test", "/pembelian/baru");
    await screen.findByRole("combobox", { name: "Supplier" });
    await u.type(screen.getByLabelText("Cari barang"), "HPL-0001");
    await u.click(await within(await screen.findByRole("list", { name: "Pilihan barang" })).findByRole("button", { name: /HPL-0001/ }));
    const q = screen.getByLabelText("Qty baris 1") as HTMLInputElement;
    await u.clear(q);
    const nilai: string[] = [];
    for (const ch of "1250") { await u.type(q, ch); nilai.push(q.value); }
    expect(nilai).toEqual(["1", "12", "125", "1.250"]);
  });

  it("[rev 3.8] the preview that cannot compute yet speaks Indonesian (PESAN_KODE), the code only as the small Kode", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test", "/pembelian/baru");
    const sup = await screen.findByRole("combobox", { name: "Supplier" });
    await waitFor(() => expect(within(sup).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(sup, "0c0f0000-0000-4000-8000-5e0000000004"); // UD Contoh Baru, PKP not known
    await u.type(screen.getByLabelText("Cari barang"), "HPL-0001");
    await u.click(await within(await screen.findByRole("list", { name: "Pilihan barang" })).findByRole("button", { name: /HPL-0001/ }));
    expect(await screen.findByText("Belum bisa dihitung: Status PKP supplier belum diisi")).toBeTruthy();
    expect(screen.queryByText(/Belum bisa dihitung: SUPPLIER_PKP/)).toBeNull();
    expect(screen.getByText("SUPPLIER_PKP_BELUM_DIKETAHUI").closest("div")?.textContent).toBe("Kode: SUPPLIER_PKP_BELUM_DIKETAHUI");
    await u.selectOptions(sup, LAMINASI);
    const q = screen.getByLabelText("Qty baris 1");
    await u.clear(q);
    await u.type(q, "abc");
    expect(await screen.findByText("Belum bisa dihitung: Jumlah barang tidak valid (baris 1)")).toBeTruthy();
    expect(screen.queryByText(/Belum bisa dihitung: QTY_/)).toBeNull();
  });

  it("a kasir_senior buys only with the owner's PIN at the till; the approved payload is the one sent", async () => {
    const u = userEvent.setup();
    const a = await siap("senior@contoh.test", "/pembelian/baru", (x) => x.aturPembelianOlehSenior(CV, true));
    await isiPembelian(u, "INV-LAM-102", "2", "150000");
    await u.click(await screen.findByRole("button", { name: /Minta persetujuan & simpan/ }));
    await setujuiPemilik(u);
    expect(await screen.findByText(/Pembelian INV-LAM-102 disimpan/)).toBeTruthy();
    const minta = a.log.find((x) => x.aksi === "minta_persetujuan")!.muatan;
    const simpan = a.log.filter((x) => x.aksi === "simpan_pembelian").at(-1)!.muatan;
    expect(minta.jenis_aksi).toBe("pembelian");
    const { versi: _v, persetujuan_id: pid, ...sisa } = simpan;
    expect(pid).toBeTruthy();
    expect(sisa).toEqual(minta.rincian);
  });

  it("the owner reverses a payment whose money has moved: the database names the bills, the screen proposes the tarik", async () => {
    const u = userEvent.setup();
    let total1 = 0;
    const a = await siap("pemilik@contoh.test", "/utang", async (x) => {
      const s = await satuanDari(x, CV, "LEM-0001");
      const beli = async (nomor: string, qty: string) => {
        const f: FormBeli = { supplierId: LAMINASI, supplierPkp: null, nomorNota: nomor, tanggalNota: "2026-12-05", tanggalTerima: "2026-12-05", caraBayar: "tempo",
          jatuhTempo: "", hargaTermasukPpn: false, faktur: null, kasTunai: [], bayar: null, catatan: "",
          baris: [{ kunci: "1", barangId: s.barangId, satuanJualId: s.satuanJualId, kode: s.kode, nama: s.nama, satuan: s.satuan, isi: s.isi, qty, qtyTeks: qty, harga: 40_000 }] };
        const p = pratinjauPembelian(await x.pengaturanPajak(CV), f, true);
        const j = await x.aksiSekali("simpan_pembelian", CV, kunciBaru(), muatanPembelian(f, p.ok ? p.hasil.total : 0, { supplierPkpDiketahui: true }));
        return j.data as { pembelian: { id: string; total: number } };
      };
      const b1 = (await beli("INV-LAM-201", "10")).pembelian;
      const b2 = (await beli("INV-LAM-202", "5")).pembelian;
      total1 = b1.total;
      await x.aksiSekali("bayar_supplier", CV, kunciBaru(), { versi: 1, supplier_id: LAMINASI, tempat: "rekening", jumlah: b1.total, alokasi: [{ pembelian_id: b1.id, jumlah: b1.total }] });
      const r = await x.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "batalkan_pembelian", rujukan_id: b1.id, alasan: "retur", rincian: {} });
      const pid = (r.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
      await x.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-pemilik-1", pin: "222222" });
      await x.aksiSekali("batalkan_pembelian", CV, kunciBaru(), { versi: 1, pembelian_id: b1.id, alasan: "retur", persetujuan_id: pid });
      await x.aksiSekali("bayar_supplier", CV, kunciBaru(), { versi: 1, supplier_id: LAMINASI, tempat: "rekening", jumlah: 0, alokasi: [],
        kredit: [{ dari: { pembelian_id: b1.id }, ke: { pembelian_id: b2.id }, jumlah: 20_000 }] });
    });
    await u.click(await screen.findByRole("button", { name: "Buka PT Contoh Laminasi" }));
    const daftar = await screen.findByRole("table", { name: "Pembayaran supplier" });
    await u.click(await within(daftar).findByRole("button", { name: "Batalkan" }));
    await u.type(screen.getByLabelText("Alasan batal pembayaran"), "salah transfer");
    await u.click(screen.getByRole("button", { name: "Batalkan pembayaran" }));
    await setujuiPemilik(u);
    const tarik = await screen.findByRole("region", { name: "Tarik pembayaran" });
    expect((within(tarik).getByLabelText("Tarik dari INV-LAM-202") as HTMLInputElement).value).toBe("20.000");
    expect(within(tarik).getByText(`Jumlah ditarik: Rp ${(total1).toLocaleString("id-ID")}`)).toBeTruthy();
    await u.click(within(tarik).getByRole("button", { name: "Batalkan dengan tarik ini" }));
    expect(await screen.findByText(/Pembayaran Rp .* dibatalkan/)).toBeTruthy();
    const kirim = a.log.filter((x) => x.aksi === "batalkan_pembayaran_supplier");
    expect(kirim).toHaveLength(2);
    expect(kirim[0]!.kunci).toBe(kirim[1]!.kunci);
    expect(kirim[1]!.muatan.persetujuan_id).toBe(kirim[0]!.muatan.persetujuan_id);
    expect((kirim[1]!.muatan.tarik as { jumlah: number }[]).reduce((s, t) => s + t.jumlah, 0)).toBe(total1);
  });

  it("[rev 3.8] (decision 225) a payment cancelled after a Koreksi left the replacement Lunas: the tarik takes it from the replacement too", async () => {
    const u = userEvent.setup();
    const t: Record<string, number> = {};
    const a = await siap("pemilik@contoh.test", "/utang", async (x) => {
      const s = await satuanDari(x, CV, "LEM-0001");
      const form = (nomor: string, qty: string): FormBeli => ({ supplierId: LAMINASI, supplierPkp: null, nomorNota: nomor, tanggalNota: "2026-12-05",
        tanggalTerima: "2026-12-05", caraBayar: "tempo", jatuhTempo: "", hargaTermasukPpn: false, faktur: null, kasTunai: [], bayar: null, catatan: "",
        baris: [{ kunci: "1", barangId: s.barangId, satuanJualId: s.satuanJualId, kode: s.kode, nama: s.nama, satuan: s.satuan, isi: s.isi, qty, qtyTeks: qty, harga: 100_000 }] });
      const muatan = async (f: FormBeli) => {
        const p = pratinjauPembelian(await x.pengaturanPajak(CV), f, true);
        return muatanPembelian(f, p.ok ? p.hasil.total : 0, { supplierPkpDiketahui: true });
      };
      const setujui = async (jenis: string, rujukan: string, rincian: Record<string, unknown>) => {
        const r = await x.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: jenis, rujukan_id: rujukan, alasan: "Uji", rincian });
        const pid = (r.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
        await x.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-pemilik-1", pin: "222222" });
        return pid;
      };
      const b = (await x.aksiSekali("simpan_pembelian", CV, kunciBaru(), await muatan(form("INV-LAM-301", "4")))).data as { pembelian: { id: string; total: number } };
      t.lama = b.pembelian.total;
      await x.aksiSekali("bayar_supplier", CV, kunciBaru(), { versi: 1, supplier_id: LAMINASI, tempat: "rekening", jumlah: t.lama,
        alokasi: [{ pembelian_id: b.pembelian.id, jumlah: t.lama }] });
      // another bill, paid off by its own payment: the owner may add it, the proposal does not use it
      const c = (await x.aksiSekali("simpan_pembelian", CV, kunciBaru(), await muatan(form("INV-LAM-302", "1")))).data as { pembelian: { id: string; total: number } };
      await x.aksiSekali("bayar_supplier", CV, kunciBaru(), { versi: 1, supplier_id: LAMINASI, tempat: "rekening", jumlah: c.pembelian.total,
        alokasi: [{ pembelian_id: c.pembelian.id, jumlah: c.pembelian.total }] });
      const { versi: _v, bayar: _b, ...pengganti } = await muatan(form("INV-LAM-301", "2"));
      const pid = await setujui("koreksi_pembelian", b.pembelian.id, { pengganti });
      const k = await x.aksiSekali("koreksi_pembelian", CV, kunciBaru(), { versi: 1, pembelian_id: b.pembelian.id, alasan: "qty salah", persetujuan_id: pid, pengganti });
      expect(k.ok, JSON.stringify([k.kode, k.rincian])).toBe(true);
      t.baru = (k.data as { pembelian_baru: { pembelian: { total: number } } }).pembelian_baru.pembelian.total;
    });
    await u.click(await screen.findByRole("button", { name: "Buka PT Contoh Laminasi" }));
    // the replacement is paid off: not among the open bills
    const tabel = await screen.findByRole("table", { name: "Tagihan" });
    await waitFor(() => expect(within(tabel).getAllByText(/INV-LAM-301/)).toHaveLength(1));
    const daftar = await screen.findByRole("table", { name: "Pembayaran supplier" });
    const baris = (await within(daftar).findAllByRole("row")).find((r) => r.textContent?.includes(`Rp ${t.lama!.toLocaleString("id-ID")}`))!;
    await u.click(within(baris).getByRole("button", { name: "Batalkan" }));
    await u.type(screen.getByLabelText("Alasan batal pembayaran"), "salah transfer");
    await u.click(screen.getByRole("button", { name: "Batalkan pembayaran" }));
    await setujuiPemilik(u);
    const tarik = await screen.findByRole("region", { name: "Tarik pembayaran" });
    expect((within(tarik).getByLabelText("Tarik dari INV-LAM-301") as HTMLInputElement).value).toBe(t.baru!.toLocaleString("id-ID"));
    expect((within(tarik).getByLabelText("Tarik dari INV-LAM-301 (dibalik)") as HTMLInputElement).value).toBe((t.lama! - t.baru!).toLocaleString("id-ID"));
    expect(within(within(tarik).getByRole("combobox", { name: "Tambah tagihan tarik" })).getByRole("option", { name: /INV-LAM-302/ })).toBeTruthy();
    await u.click(within(tarik).getByRole("button", { name: "Batalkan dengan tarik ini" }));
    expect(await screen.findByText(/Pembayaran Rp .* dibatalkan/)).toBeTruthy();
    const kirim = a.log.filter((x) => x.aksi === "batalkan_pembayaran_supplier");
    expect(kirim).toHaveLength(2);
    expect((kirim[1]!.muatan.tarik as { jumlah: number }[]).map((x) => x.jumlah)).toEqual([t.baru, t.lama! - t.baru!]);
  });

  it("the Supplier import shows the rows the database refused, and saves nothing", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/supplier");
    await screen.findByRole("table", { name: "Daftar supplier" });
    const baris = `<row r="1"><c r="A1" t="inlineStr"><is><t>Nama</t></is></c></row>`
      + `<row r="2"><c r="A2" t="inlineStr"><is><t>PT Contoh Kayu</t></is></c><c r="B2"><v>123456789012345</v></c></row>`
      + `<row r="3"><c r="A3" t="inlineStr"><is><t>CV Contoh Paku</t></is></c><c r="C3" t="inlineStr"><is><t>Mungkin</t></is></c></row>`;
    await u.upload(screen.getByLabelText("Berkas templat"), new File([xlsxSupplier(baris)], "templat.xlsx"));
    expect(await screen.findByText(/2 baris berisi/)).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Impor" }));
    const salah = await screen.findByRole("table", { name: "Baris salah" });
    expect(within(salah).getByText(/NPWP_SEBAGAI_ANGKA/)).toBeTruthy();
    expect(within(salah).getByText(/BARIS_TIDAK_VALID/)).toBeTruthy();
    expect((await a.daftarSupplier(CV, "", 100, 0)).some((s) => s.nama === "PT Contoh Kayu")).toBe(false);
  });
});

describe("the purchase screens are keyed by store", () => {
  it("Utang supplier: a switch of the store leaves nothing of the old store: no supplier, bill, amount or reference, and nothing is paid", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/utang", async (x) => {
      const s = await satuanDari(x, CV, "LEM-0001");
      const f: FormBeli = { supplierId: LAMINASI, supplierPkp: null, nomorNota: "INV-LAM-301", tanggalNota: "2026-12-05", tanggalTerima: "2026-12-05", caraBayar: "tempo",
        jatuhTempo: "", hargaTermasukPpn: false, faktur: null, kasTunai: [], bayar: null, catatan: "",
        baris: [{ kunci: "1", barangId: s.barangId, satuanJualId: s.satuanJualId, kode: s.kode, nama: s.nama, satuan: s.satuan, isi: s.isi, qty: "10", qtyTeks: "10", harga: 40_000 }] };
      const p = pratinjauPembelian(await x.pengaturanPajak(CV), f, true);
      const j = await x.aksiSekali("simpan_pembelian", CV, kunciBaru(), muatanPembelian(f, p.ok ? p.hasil.total : 0, { supplierPkpDiketahui: true }));
      expect(j.ok).toBe(true);
    });
    await u.click(await screen.findByRole("button", { name: "Buka PT Contoh Laminasi" }));
    await u.click(await screen.findByRole("button", { name: "Isi semua sisa" }));
    await u.type(screen.getByLabelText("Referensi pembayaran"), "TRF-CV-1");
    expect(screen.getByRole("button", { name: /^Bayar Rp/ })).toBeTruthy();
    // the other store: the screen is new
    await u.selectOptions(screen.getByLabelText("Toko"), TOKO2);
    await waitFor(() => expect((screen.getByLabelText("Toko") as HTMLSelectElement).value).toBe(TOKO2));
    expect(await screen.findByText("Tidak ada utang supplier")).toBeTruthy();
    expect(screen.queryByTestId("utang-PT Contoh Laminasi")).toBeNull();
    expect(screen.queryByRole("region", { name: "Tagihan supplier" })).toBeNull();
    expect(screen.queryByLabelText("Referensi pembayaran")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Bayar/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Isi semua sisa" })).toBeNull();
    // and back in the first store nothing of the earlier form is there either
    await u.selectOptions(screen.getByLabelText("Toko"), CV);
    await screen.findByTestId("utang-PT Contoh Laminasi");
    expect(screen.queryByRole("region", { name: "Tagihan supplier" })).toBeNull();
    await u.click(screen.getByRole("button", { name: "Buka PT Contoh Laminasi" }));
    await u.click(await screen.findByRole("button", { name: "Isi semua sisa" }));
    expect((screen.getByLabelText("Referensi pembayaran") as HTMLInputElement).value).toBe("");
    expect(a.log.filter((x) => x.aksi === "bayar_supplier")).toHaveLength(0);
  });
});

// ---------------------------------------------------------------- one request key per intent (decision 281)
// The purchase screens keep an unknown request the same way Kas harian and Bayar tempo do (komponen/niat.ts): one key per intent,
// kept after a refusal, ended at ok; when the outcome is unknown the request is FROZEN with its key (the form is locked, the store
// select too, and only "Kirim ulang" or "Periksa" is possible), it comes back frozen after leaving the screen, and a screen that
// was left starts no write. [rev 3.13 re-check] Every name and number is invented.
type M = Record<string, unknown>;
const nonaktif = (e: HTMLElement) => e.matches(":disabled");
const CATATAN = "Selesaikan pengiriman yang belum pasti dulu";
const selectToko = () => screen.getByRole("combobox", { name: "Toko" }) as HTMLSelectElement;
const terkunci = () => nonaktif(selectToko());
const ke = (u: U, nama: string) => u.click(within(screen.getByRole("navigation")).getByRole("link", { name: nama }));
const simpananNiat = () => Object.keys(sessionStorage).filter((k) => k.startsWith("niat:"));
const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
const kunciUnik = (a: AdapterPalsu, aksi: string) => new Set(log(a, aksi).map((l) => l.kunci)).size;

/** Sends of `aksi` fail in transport (after being applied when `sampai`) until `putus` is off. */
function putusAksi(a: AdapterPalsu, aksi: string) {
  const asli = a.aksiSekali.bind(a);
  const k = { putus: true, sampai: true };
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
    if (ak !== aksi || !k.putus) return asli(ak, toko, kunci, muatan);
    if (k.sampai) await asli(ak, toko, kunci, muatan);
    throw new GalatTransport("Failed to fetch");
  });
  return k;
}
/** The first send of `aksi` is applied but its answer is held until `lepas()`. */
function tahanAksi(a: AdapterPalsu, aksi: string) {
  const asli = a.aksiSekali.bind(a);
  let lepas!: () => void;
  const tahan = new Promise<void>((r) => { lepas = r; });
  let pertama = true;
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
    const j = await asli(ak, toko, kunci, muatan);
    if (ak === aksi && pertama) { pertama = false; await tahan; }
    return j;
  });
  return lepas;
}
async function beliTempo(x: AdapterPalsu, nomor: string, qty = "10", harga = 40_000, supplier = LAMINASI, pkp = true) {
  const s = await satuanDari(x, CV, "LEM-0001");
  const f: FormBeli = { supplierId: supplier, supplierPkp: null, nomorNota: nomor, tanggalNota: "2026-12-05", tanggalTerima: "2026-12-05", caraBayar: "tempo",
    jatuhTempo: "", hargaTermasukPpn: false, faktur: null, kasTunai: [], bayar: null, catatan: "",
    baris: [{ kunci: "1", barangId: s.barangId, satuanJualId: s.satuanJualId, kode: s.kode, nama: s.nama, satuan: s.satuan, isi: s.isi, qty, qtyTeks: qty, harga }] };
  const p = pratinjauPembelian(await x.pengaturanPajak(CV), f, pkp);
  const j = await x.aksiSekali("simpan_pembelian", CV, kunciBaru(), muatanPembelian(f, p.ok ? p.hasil.total : 0, { supplierPkpDiketahui: true }));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return (j.data as { pembelian: { id: string; total: number } }).pembelian;
}
const utangLaminasi = async (a: AdapterPalsu) => (await a.saldoSupplier(CV)).find((x) => x.supplierId === LAMINASI)?.utang ?? 0;

describe("Utang supplier: one key per payment (bayar_supplier)", () => {
  /** The owner opens the supplier, fills all that is left and presses Bayar; the answers are lost (after arriving when `sampai`). */
  async function bayarBeku(sampai: boolean) {
    const u = userEvent.setup();
    let b!: { id: string; total: number };
    const a = await siap("pemilik@contoh.test", "/utang", async (x) => { b = await beliTempo(x, "INV-LAM-401"); });
    const k = putusAksi(a, "bayar_supplier");
    k.sampai = sampai;
    await u.click(await screen.findByRole("button", { name: "Buka PT Contoh Laminasi" }));
    await u.click(await screen.findByRole("button", { name: "Isi semua sisa" }));
    await u.type(screen.getByLabelText("Referensi pembayaran"), "TRF-401");
    await u.click(screen.getByRole("button", { name: /^Bayar Rp/ }));
    expect(await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 })).toBeTruthy();
    return { u, a, k, b };
  }

  it("lost answers freeze the payment: the form, the supplier list and the store select are locked and nothing else is sent", async () => {
    const { u, a, b } = await bayarBeku(true);
    expect(log(a, "bayar_supplier")).toHaveLength(4);
    expect(kunciUnik(a, "bayar_supplier")).toBe(1);
    for (const n of ["Referensi pembayaran", "Catatan pembayaran", "Bayar dari", "Bayar INV-LAM-401"]) expect(nonaktif(screen.getByLabelText(n))).toBe(true);
    expect(nonaktif(screen.getByRole("button", { name: "Isi semua sisa" }))).toBe(true);
    expect(nonaktif(screen.getByRole("button", { name: "Buka PT Contoh Laminasi" }))).toBe(true);
    expect(screen.queryByRole("button", { name: /^Bayar Rp/ }) === null || nonaktif(screen.getByRole("button", { name: /^Bayar Rp/ }))).toBe(true);
    expect(terkunci()).toBe(true);
    expect(screen.getByText(CATATAN)).toBeTruthy();
    await u.type(screen.getByLabelText("Referensi pembayaran"), "9");
    await u.click(screen.getByRole("button", { name: "Isi semua sisa" }));
    expect(log(a, "bayar_supplier")).toHaveLength(4);
    expect(await utangLaminasi(a)).toBe(0);                                       // it arrived once
    expect(b.total).toBeGreaterThan(0);
  });

  it("Kirim ulang sends the same key and payload; the payment is recorded once and the select is free again", async () => {
    const { u, a, k } = await bayarBeku(true);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText(/Pembayaran Rp .* tercatat \(rekening\)\. 1 tagihan lunas\./)).toBeTruthy();
    const kirim = log(a, "bayar_supplier");
    expect(kirim).toHaveLength(5);
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect(new Set(kirim.map((x) => JSON.stringify(x.muatan))).size).toBe(1);
    expect(kirim[0]!.muatan).toMatchObject({ tempat: "rekening", referensi: "TRF-401" });
    await waitFor(() => expect(terkunci()).toBe(false));
    expect((await a.daftarPembayaranSupplier(CV, "2026-01-01")).filter((p) => p.jenis === "bayar")).toHaveLength(1);
    expect(simpananNiat()).toEqual([]);
  });

  it("Periksa finds the stored ok answer and applies it without a new send; when it never arrived it says so and stays frozen", async () => {
    const t1 = await bayarBeku(true);
    await t1.u.click(screen.getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText(/Pembayaran Rp .* tercatat/)).toBeTruthy();
    expect(log(t1.a, "bayar_supplier")).toHaveLength(4);
    await waitFor(() => expect(terkunci()).toBe(false));
  });

  it("Periksa on a payment that never arrived keeps it frozen; Kirim ulang then pays it once under the same key", async () => {
    const { u, a, k } = await bayarBeku(false);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText(/Belum tercatat di server/)).toBeTruthy();
    expect(screen.getByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(terkunci()).toBe(true);
    expect(await utangLaminasi(a)).toBeGreaterThan(0);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText(/Pembayaran Rp .* tercatat/)).toBeTruthy();
    expect(kunciUnik(a, "bayar_supplier")).toBe(1);
    expect(await utangLaminasi(a)).toBe(0);
  });

  it("leaving the screen and coming back: still frozen with the same key, the form as it was sent and the select locked; Kirim ulang pays once", async () => {
    const { u, a, k } = await bayarBeku(false);
    const kunci = (JSON.parse(sessionStorage.getItem(simpananNiat()[0]!)!) as { kunci: string }).kunci;
    expect(terkunci()).toBe(true);
    await ke(u, "Supplier");
    await waitFor(() => expect(terkunci()).toBe(false));
    await ke(u, "Utang supplier");
    await screen.findByText(/Pengiriman belum pasti/);
    expect(terkunci()).toBe(true);
    expect(screen.getByText(CATATAN)).toBeTruthy();
    const ref = await screen.findByLabelText("Referensi pembayaran");
    expect((ref as HTMLInputElement).value).toBe("TRF-401");
    expect(nonaktif(ref)).toBe(true);
    expect(nonaktif(screen.getByRole("button", { name: "Isi semua sisa" }))).toBe(true);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText(/Pembayaran Rp .* tercatat/)).toBeTruthy();
    await waitFor(() => expect(terkunci()).toBe(false));
    expect(log(a, "bayar_supplier").map((x) => x.kunci).every((x) => x === kunci)).toBe(true);
    expect(await utangLaminasi(a)).toBe(0);
    expect(simpananNiat()).toEqual([]);
  });

  it("a refusal keeps the key and leaves the form editable; the corrected payment goes under the same key, once", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/utang", async (x) => { await beliTempo(x, "INV-LAM-402"); });
    await u.click(await screen.findByRole("button", { name: "Buka PT Contoh Laminasi" }));
    await u.click(await screen.findByRole("button", { name: "Isi semua sisa" }));
    await u.selectOptions(screen.getByLabelText("Bayar dari"), "laci");                // no cash session is open: refused
    await u.click(screen.getByRole("button", { name: /^Bayar Rp/ }));
    await waitFor(() => expect(log(a, "bayar_supplier")).toHaveLength(1));
    await screen.findByText(/SESI_KAS/);
    expect(screen.queryByText(/Pengiriman belum pasti/)).toBeNull();
    expect(nonaktif(screen.getByLabelText("Referensi pembayaran"))).toBe(false);
    expect(terkunci()).toBe(false);
    await u.selectOptions(screen.getByLabelText("Bayar dari"), "rekening");
    await u.click(screen.getByRole("button", { name: /^Bayar Rp/ }));
    expect(await screen.findByText(/Pembayaran Rp .* tercatat \(rekening\)/)).toBeTruthy();
    expect(log(a, "bayar_supplier").map((x) => x.muatan.tempat)).toEqual(["laci", "rekening"]);
    expect(kunciUnik(a, "bayar_supplier")).toBe(1);
    expect(await utangLaminasi(a)).toBe(0);
  });

  it("a reversal restored frozen after leaving the screen: its resend refused with PEMBAYARAN_SUDAH_DIPINDAH still opens the tarik form, and the same key and approval go again", async () => {
    const u = userEvent.setup();
    let b1!: { id: string; total: number };
    let b2!: { id: string; total: number };
    const a = await siap("pemilik@contoh.test", "/utang", async (x) => {
      b1 = await beliTempo(x, "INV-LAM-501", "10", 40_000);
      b2 = await beliTempo(x, "INV-LAM-502", "5", 40_000);
      await x.aksiSekali("bayar_supplier", CV, kunciBaru(), { versi: 1, supplier_id: LAMINASI, tempat: "rekening", jumlah: b1.total, alokasi: [{ pembelian_id: b1.id, jumlah: b1.total }] });
    });
    // the reversal is sent, but no answer comes back and it never arrived: frozen
    const k = putusAksi(a, "batalkan_pembayaran_supplier");
    k.sampai = false;
    await u.click(await screen.findByRole("button", { name: "Buka PT Contoh Laminasi" }));
    const daftar = await screen.findByRole("table", { name: "Pembayaran supplier" });
    await u.click(await within(daftar).findByRole("button", { name: "Batalkan" }));
    await u.type(screen.getByLabelText("Alasan batal pembayaran"), "salah transfer");
    await u.click(screen.getByRole("button", { name: "Batalkan pembayaran" }));
    await setujuiPemilik(u);
    await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 });
    const tersimpan = JSON.parse(sessionStorage.getItem(simpananNiat().find((x) => !JSON.parse(sessionStorage.getItem(x)!).selesai)!)!) as { kunci: string; muatan: M };
    // meanwhile the money of the payment moves: its purchase is cancelled and its credit used on another bill
    const r = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "batalkan_pembelian", rujukan_id: b1.id, alasan: "retur", rincian: {} });
    const pidPembelian = (r.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
    await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pidPembelian, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-pemilik-1", pin: "222222" });
    expect((await a.aksiSekali("batalkan_pembelian", CV, kunciBaru(), { versi: 1, pembelian_id: b1.id, alasan: "retur", persetujuan_id: pidPembelian })).ok).toBe(true);
    expect((await a.aksiSekali("bayar_supplier", CV, kunciBaru(), { versi: 1, supplier_id: LAMINASI, tempat: "rekening", jumlah: 0, alokasi: [],
      kredit: [{ dari: { pembelian_id: b1.id }, ke: { pembelian_id: b2.id }, jumlah: 20_000 }] })).ok).toBe(true);
    // leave the screen and come back: the reversal is restored frozen, and no `batal` row is open on the screen
    await ke(u, "Supplier");
    await waitFor(() => expect(terkunci()).toBe(false));
    await ke(u, "Utang supplier");
    await screen.findByText(/Pengiriman belum pasti/);
    expect(screen.queryByRole("region", { name: "Tarik pembayaran" })).toBeNull();
    await within(await screen.findByRole("table", { name: "Pembayaran supplier" })).findByRole("button", { name: "Batalkan" });   // the payment list is loaded
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    const tarik = await screen.findByRole("region", { name: "Tarik pembayaran" });
    expect((within(tarik).getByLabelText("Tarik dari INV-LAM-502") as HTMLInputElement).value).toBe("20.000");
    await u.click(within(tarik).getByRole("button", { name: "Batalkan dengan tarik ini" }));
    expect(await screen.findByText(/Pembayaran Rp .* dibatalkan/)).toBeTruthy();
    const kirim = log(a, "batalkan_pembayaran_supplier");
    expect(kirim.every((x) => x.kunci === tersimpan.kunci && x.muatan.persetujuan_id === tersimpan.muatan.persetujuan_id && x.muatan.pembayaran_supplier_id === tersimpan.muatan.pembayaran_supplier_id)).toBe(true);
    expect(kirim.at(-1)!.muatan.tarik).toBeTruthy();
    expect(simpananNiat()).toEqual([]);
  }, 40000);

  it("a frozen payment whose resend is refused is free again: the form is editable, the select is free and the key is the same", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/utang", async (x) => { await beliTempo(x, "INV-LAM-403"); });
    const k = putusAksi(a, "bayar_supplier");
    k.sampai = false;
    await u.click(await screen.findByRole("button", { name: "Buka PT Contoh Laminasi" }));
    await u.click(await screen.findByRole("button", { name: "Isi semua sisa" }));
    await u.selectOptions(screen.getByLabelText("Bayar dari"), "laci");
    await u.click(screen.getByRole("button", { name: /^Bayar Rp/ }));
    await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 });
    expect(terkunci()).toBe(true);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByText(/SESI_KAS/);
    await waitFor(() => expect(terkunci()).toBe(false));
    expect(screen.queryByText(/Pengiriman belum pasti/)).toBeNull();
    expect(nonaktif(screen.getByLabelText("Referensi pembayaran"))).toBe(false);
    await u.selectOptions(screen.getByLabelText("Bayar dari"), "rekening");
    await u.click(screen.getByRole("button", { name: /^Bayar Rp/ }));
    expect(await screen.findByText(/Pembayaran Rp .* tercatat \(rekening\)/)).toBeTruthy();
    expect(kunciUnik(a, "bayar_supplier")).toBe(1);
    expect(await utangLaminasi(a)).toBe(0);
  });
});

describe("Pembelian baru: one key per purchase (simpan_pembelian)", () => {
  /** The owner fills the entry form and presses Simpan; the answers are lost (after arriving when `sampai`). */
  async function simpanBeku(sampai: boolean, nomor = "INV-LAM-411") {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/pembelian/baru");
    const awal = Number((await satuanDari(a, CV, "HPL-0001")).stokDasar);
    await isiPembelian(u, nomor, "10", "150000");
    const k = putusAksi(a, "simpan_pembelian");
    k.sampai = sampai;
    await u.click(await screen.findByRole("button", { name: /^Simpan pembelian/ }));
    expect(await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 })).toBeTruthy();
    return { u, a, k, awal };
  }
  const stok = async (a: AdapterPalsu) => Number((await satuanDari(a, CV, "HPL-0001")).stokDasar);

  it("lost answers freeze the purchase: every field and the store select are locked, and no second purchase can be made", async () => {
    const { u, a, awal } = await simpanBeku(true);
    expect(log(a, "simpan_pembelian")).toHaveLength(4);
    expect(kunciUnik(a, "simpan_pembelian")).toBe(1);
    for (const n of ["Nomor nota", "Tanggal nota", "Cari barang", "Qty baris 1", "Harga baris 1", "Cara bayar", "Bayar sekarang", "Catatan pembelian"]) expect(nonaktif(screen.getByLabelText(n))).toBe(true);
    expect(nonaktif(screen.getByRole("combobox", { name: "Supplier" }))).toBe(true);
    expect(nonaktif(screen.getByRole("button", { name: "Hapus baris 1" }))).toBe(true);
    expect(nonaktif(screen.getByRole("button", { name: /^Simpan pembelian/ }))).toBe(true);
    expect(terkunci()).toBe(true);
    expect(screen.getByText(CATATAN)).toBeTruthy();
    await u.type(screen.getByLabelText("Nomor nota"), "9");
    await u.click(screen.getByRole("button", { name: /^Simpan pembelian/ }));
    expect(log(a, "simpan_pembelian")).toHaveLength(4);
    expect((screen.getByLabelText("Nomor nota") as HTMLInputElement).value).toBe("INV-LAM-411");
    expect(await stok(a)).toBe(awal + 10);                                          // it arrived once
  });

  it("Kirim ulang sends the same key and payload; the purchase is recorded once and the select is free again", async () => {
    const { u, a, k, awal } = await simpanBeku(true);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText(/Pembelian INV-LAM-411 disimpan\. Total Rp 1\.665\.000/)).toBeTruthy();
    const kirim = log(a, "simpan_pembelian");
    expect(kirim).toHaveLength(5);
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect(new Set(kirim.map((x) => JSON.stringify(x.muatan))).size).toBe(1);
    expect(await stok(a)).toBe(awal + 10);
    await waitFor(() => expect(terkunci()).toBe(false));
    expect(simpananNiat()).toEqual([]);
  });

  it("Periksa finds the stored ok answer and shows the purchase without a new send", async () => {
    const { u, a, awal } = await simpanBeku(true);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText(/Pembelian INV-LAM-411 disimpan\. Total Rp 1\.665\.000/)).toBeTruthy();
    expect(log(a, "simpan_pembelian")).toHaveLength(4);
    expect(await stok(a)).toBe(awal + 10);
    await waitFor(() => expect(terkunci()).toBe(false));
  });

  it("Periksa on a purchase that never arrived keeps it frozen; Kirim ulang then records it once under the same key", async () => {
    const { u, a, k, awal } = await simpanBeku(false);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText(/Belum tercatat di server/)).toBeTruthy();
    expect(screen.getByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(nonaktif(screen.getByLabelText("Nomor nota"))).toBe(true);
    expect(await stok(a)).toBe(awal);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText(/Pembelian INV-LAM-411 disimpan/)).toBeTruthy();
    expect(kunciUnik(a, "simpan_pembelian")).toBe(1);
    expect(await stok(a)).toBe(awal + 10);
  });

  it("leaving the screen and coming back: still frozen with the same key and the form as it was sent; Kirim ulang records it once", async () => {
    const { u, a, k, awal } = await simpanBeku(false);
    const kunci = (JSON.parse(sessionStorage.getItem(simpananNiat()[0]!)!) as { kunci: string }).kunci;
    expect(terkunci()).toBe(true);
    await ke(u, "Pembelian");
    await waitFor(() => expect(terkunci()).toBe(false));
    await u.click(await screen.findByRole("button", { name: "Pembelian baru" }));
    await screen.findByText(/Pengiriman belum pasti/);
    expect(terkunci()).toBe(true);
    expect(screen.getByText(CATATAN)).toBeTruthy();
    const nota = await screen.findByLabelText("Nomor nota");
    expect((nota as HTMLInputElement).value).toBe("INV-LAM-411");
    expect(nonaktif(nota)).toBe(true);
    expect((screen.getByLabelText("Qty baris 1") as HTMLInputElement).value).toBe("10");
    expect(nonaktif(screen.getByLabelText("Qty baris 1"))).toBe(true);
    expect(await stok(a)).toBe(awal);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText(/Pembelian INV-LAM-411 disimpan/)).toBeTruthy();
    await waitFor(() => expect(terkunci()).toBe(false));
    expect(log(a, "simpan_pembelian").map((x) => x.kunci).every((x) => x === kunci)).toBe(true);
    expect(await stok(a)).toBe(awal + 10);
    expect(simpananNiat()).toEqual([]);
  });

  it("an ok that lands while the screen is left is shown when it is opened again, once, and nothing is sent again", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/pembelian/baru");
    const awal = Number((await satuanDari(a, CV, "HPL-0001")).stokDasar);
    await isiPembelian(u, "INV-LAM-412", "10", "150000");
    const lepas = tahanAksi(a, "simpan_pembelian");
    await u.click(await screen.findByRole("button", { name: /^Simpan pembelian/ }));
    await waitFor(() => expect(terkunci()).toBe(true));
    await ke(u, "Utang supplier");
    lepas();
    await waitFor(() => expect(simpananNiat().map((x) => JSON.parse(sessionStorage.getItem(x)!)).filter((x) => x.selesai === true)).toHaveLength(1));
    await ke(u, "Pembelian");
    await u.click(await screen.findByRole("button", { name: "Pembelian baru" }));
    expect(await screen.findByText(/Pembelian INV-LAM-412 disimpan/)).toBeTruthy();
    expect(simpananNiat()).toEqual([]);
    expect(log(a, "simpan_pembelian")).toHaveLength(1);
    expect(Number((await satuanDari(a, CV, "HPL-0001")).stokDasar)).toBe(awal + 10);
  });

  it("a refusal keeps the key and leaves the form editable; the corrected purchase goes under the same key, once", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/pembelian/baru");
    const awal = Number((await satuanDari(a, CV, "HPL-0001")).stokDasar);
    await isiPembelian(u, "INV-LAM-413", "10", "150000");
    await u.selectOptions(screen.getByLabelText("Bayar sekarang"), "laci");          // no cash session is open: refused
    await u.click(await screen.findByRole("button", { name: /^Simpan pembelian/ }));
    await waitFor(() => expect(log(a, "simpan_pembelian")).toHaveLength(1));
    await screen.findByText(/SESI_KAS/);
    expect(screen.queryByText(/Pengiriman belum pasti/)).toBeNull();
    expect(nonaktif(screen.getByLabelText("Nomor nota"))).toBe(false);
    expect(terkunci()).toBe(false);
    await u.selectOptions(screen.getByLabelText("Bayar sekarang"), "");
    await u.click(screen.getByRole("button", { name: /^Simpan pembelian/ }));
    expect(await screen.findByText(/Pembelian INV-LAM-413 disimpan/)).toBeTruthy();
    expect(kunciUnik(a, "simpan_pembelian")).toBe(1);
    expect(await stok(a) - awal).toBe(10);
  });

  it("a frozen purchase whose resend is refused is free again: the form is editable, the select is free and the key is the same", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/pembelian/baru");
    await isiPembelian(u, "INV-LAM-414", "10", "150000");
    await u.selectOptions(screen.getByLabelText("Bayar sekarang"), "laci");
    const k = putusAksi(a, "simpan_pembelian");
    k.sampai = false;
    await u.click(await screen.findByRole("button", { name: /^Simpan pembelian/ }));
    await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 });
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByText(/SESI_KAS/);
    await waitFor(() => expect(terkunci()).toBe(false));
    expect(nonaktif(screen.getByLabelText("Nomor nota"))).toBe(false);
    await u.selectOptions(screen.getByLabelText("Bayar sekarang"), "");
    await u.click(screen.getByRole("button", { name: /^Simpan pembelian/ }));
    expect(await screen.findByText(/Pembelian INV-LAM-414 disimpan/)).toBeTruthy();
    expect(kunciUnik(a, "simpan_pembelian")).toBe(1);
  });
});

describe("Batalkan pembelian: the approved request keeps its key", () => {
  /** The owner cancels a purchase with the owner's approval at the till; the answers of the approved send are lost. */
  async function batalBeku(sampai: boolean) {
    const u = userEvent.setup();
    let b!: { id: string; total: number };
    const a = await siap("pemilik@contoh.test", "/pembelian", async (x) => { b = await beliTempo(x, "INV-LAM-421"); });
    await u.click(await screen.findByRole("link", { name: "INV-LAM-421" }));
    await u.click(await screen.findByRole("button", { name: "Batalkan…" }));
    await u.type(screen.getByLabelText("Alasan batal pembelian"), "salah catat");
    await u.click(screen.getByRole("button", { name: "Batalkan pembelian" }));
    const k = putusAksi(a, "batalkan_pembelian");
    k.sampai = sampai;
    await setujuiPemilik(u);
    expect(await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 })).toBeTruthy();
    return { u, a, k, b };
  }

  it("lost answers freeze the cancellation: the actions and the select are locked; Kirim ulang resends the same key and approval, once", async () => {
    const { u, a, k } = await batalBeku(true);
    expect(terkunci()).toBe(true);
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    expect(nonaktif(screen.getByRole("button", { name: "Koreksi" }))).toBe(true);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText(/Pembelian dibatalkan/)).toBeTruthy();
    const kirim = log(a, "batalkan_pembelian");
    expect(kirim).toHaveLength(5);
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect(new Set(kirim.map((x) => JSON.stringify(x.muatan))).size).toBe(1);
    expect(kirim[0]!.muatan.persetujuan_id).toBeTruthy();
    await waitFor(() => expect(terkunci()).toBe(false));
    expect(await utangLaminasi(a)).toBe(0);
  });

  it("leaving the screen and coming back: still frozen; Kirim ulang resends the same key and the same approval, and cancels once", async () => {
    const { u, a, k, b } = await batalBeku(false);
    const kunci = (JSON.parse(sessionStorage.getItem(simpananNiat()[0]!)!) as { kunci: string; muatan: M }).kunci;
    const pid = (JSON.parse(sessionStorage.getItem(simpananNiat()[0]!)!) as { muatan: M }).muatan.persetujuan_id;
    expect(pid).toBeTruthy();
    await ke(u, "Supplier");
    await waitFor(() => expect(terkunci()).toBe(false));
    await u.click(await within(screen.getByRole("navigation")).findByRole("link", { name: "Pembelian" }));
    await u.click(await screen.findByRole("link", { name: "INV-LAM-421" }));
    await screen.findByText(/Pengiriman belum pasti/);
    expect(terkunci()).toBe(true);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText(/Pembelian dibatalkan/)).toBeTruthy();
    const kirim = log(a, "batalkan_pembelian");
    expect(kirim.every((x) => x.kunci === kunci && x.muatan.persetujuan_id === pid && x.muatan.pembelian_id === b.id)).toBe(true);
    expect(await utangLaminasi(a)).toBe(0);
  });

  it("an approval decided after the screen was left starts no cancellation", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/pembelian", async (x) => { await beliTempo(x, "INV-LAM-422"); });
    await u.click(await screen.findByRole("link", { name: "INV-LAM-422" }));
    await u.click(await screen.findByRole("button", { name: "Batalkan…" }));
    await u.type(screen.getByLabelText("Alasan batal pembelian"), "salah catat");
    await u.click(screen.getByRole("button", { name: "Batalkan pembelian" }));
    const asliPutus = a.putuskanPersetujuan.bind(a);
    let lepas!: () => void;
    const tahan = new Promise<void>((r) => { lepas = r; });
    let diputuskan = false;
    vi.spyOn(a, "putuskanPersetujuan").mockImplementation(async (m) => { const j = await asliPutus(m); diputuskan = true; await tahan; return j; });
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(pilih, "uid-pemilik-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "222222");
    await u.click(within(d).getByRole("button", { name: "Setujui" }));              // the decision is on its way
    await waitFor(() => expect(diputuskan).toBe(true));
    await ke(u, "Supplier");                                                          // the screen is left
    await screen.findByRole("table", { name: "Daftar supplier" });
    lepas();
    await new Promise((r) => setTimeout(r, 400));
    expect(log(a, "batalkan_pembelian")).toHaveLength(0);
    expect(simpananNiat()).toEqual([]);
    expect(await utangLaminasi(a)).toBeGreaterThan(0);                                // the purchase stands
  });
});

describe("Supplier: one key per save (simpan_supplier)", () => {
  async function simpanBeku(sampai: boolean) {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/supplier");
    await screen.findByRole("table", { name: "Daftar supplier" });
    await u.click(screen.getByRole("button", { name: "Supplier baru" }));
    await u.type(screen.getByLabelText("Nama supplier"), "PT Contoh Paku");
    const k = putusAksi(a, "simpan_supplier");
    k.sampai = sampai;
    await u.click(screen.getByRole("button", { name: "Simpan supplier" }));
    expect(await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 })).toBeTruthy();
    return { u, a, k };
  }
  const jumlahNama = async (a: AdapterPalsu) => (await a.daftarSupplier(CV, "", 100, 0)).filter((s) => s.nama === "PT Contoh Paku").length;

  it("lost answers freeze the save: the form and the select are locked; Kirim ulang saves it once under the same key", async () => {
    const { u, a, k } = await simpanBeku(true);
    expect(log(a, "simpan_supplier")).toHaveLength(4);
    expect(nonaktif(screen.getByLabelText("Nama supplier"))).toBe(true);
    expect(nonaktif(screen.getByRole("button", { name: "Simpan supplier" }))).toBe(true);
    expect(terkunci()).toBe(true);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText("Supplier PT Contoh Paku disimpan")).toBeTruthy();
    expect(kunciUnik(a, "simpan_supplier")).toBe(1);
    expect(await jumlahNama(a)).toBe(1);
    await waitFor(() => expect(terkunci()).toBe(false));
  });

  it("leaving the screen and coming back: still frozen with the form as it was; Periksa finds it", async () => {
    const { u, a } = await simpanBeku(true);
    await ke(u, "Utang supplier");
    await waitFor(() => expect(terkunci()).toBe(false));
    await ke(u, "Supplier");
    await screen.findByText(/Pengiriman belum pasti/);
    expect(terkunci()).toBe(true);
    expect((await screen.findByLabelText("Nama supplier") as HTMLInputElement).value).toBe("PT Contoh Paku");
    expect(nonaktif(screen.getByLabelText("Nama supplier"))).toBe(true);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText("Supplier PT Contoh Paku disimpan")).toBeTruthy();
    expect(log(a, "simpan_supplier")).toHaveLength(4);
    expect(await jumlahNama(a)).toBe(1);
  });
});

describe("Koreksi and Tagihan ongkir: one key per intent", () => {
  it("Koreksi: the approved correction is frozen when its answers are lost; after leaving and coming back Kirim ulang sends the same key once", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/pembelian", async (x) => { await beliTempo(x, "INV-LAM-441"); });
    await u.click(await screen.findByRole("link", { name: "INV-LAM-441" }));
    await u.click(await screen.findByRole("button", { name: "Koreksi" }));
    await screen.findByRole("button", { name: /^Simpan koreksi/ });
    const q = await screen.findByLabelText("Qty baris 1");
    await u.clear(q);
    await u.type(q, "4");
    await u.type(screen.getByLabelText("Alasan koreksi"), "qty salah");
    const k = putusAksi(a, "koreksi_pembelian");
    k.sampai = false;
    await u.click(screen.getByRole("button", { name: /^Simpan koreksi/ }));
    await setujuiPemilik(u);
    await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 });
    expect(terkunci()).toBe(true);
    expect(nonaktif(screen.getByLabelText("Qty baris 1"))).toBe(true);
    expect(nonaktif(screen.getByLabelText("Alasan koreksi"))).toBe(true);
    const kunci = (JSON.parse(sessionStorage.getItem(simpananNiat()[0]!)!) as { kunci: string }).kunci;
    await ke(u, "Supplier");
    await waitFor(() => expect(terkunci()).toBe(false));
    await ke(u, "Pembelian");
    await u.click(await screen.findByRole("link", { name: "INV-LAM-441" }));
    await u.click(await screen.findByRole("button", { name: "Koreksi" }));
    await screen.findByText(/Pengiriman belum pasti/);
    expect(terkunci()).toBe(true);
    expect((screen.getByLabelText("Qty baris 1") as HTMLInputElement).value).toBe("4");
    expect((screen.getByLabelText("Alasan koreksi") as HTMLInputElement).value).toBe("qty salah");
    expect(nonaktif(screen.getByLabelText("Qty baris 1"))).toBe(true);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText(/Pembelian INV-LAM-441 disimpan/)).toBeTruthy();
    const kirim = log(a, "koreksi_pembelian");
    expect(kirim.every((x) => x.kunci === kunci)).toBe(true);
    expect(kirim.at(-1)!.muatan.persetujuan_id).toBeTruthy();
    expect((await a.daftarPembelian(CV, "2026-01-01", "2026-12-31", 100, 0)).filter((t) => t.nomor === "INV-LAM-441" && !t.dibalik)).toHaveLength(1);
    expect(simpananNiat()).toEqual([]);
  });

  it("Tagihan ongkir: lost answers freeze the bill and lock the form; after leaving and coming back Kirim ulang records it once", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/pembelian/ongkir", async (x) => { await beliTempo(x, "INV-LAM-451"); });
    const eks = await screen.findByRole("combobox", { name: "Ekspedisi" });
    await waitFor(() => expect(within(eks).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(eks, "CV Contoh Ekspedisi");
    await u.type(screen.getByLabelText("Nomor tagihan"), "ONG-451");
    tanggal("Tanggal tagihan", "2026-12-06");
    await u.type(screen.getByLabelText("Jumlah tagihan"), "50000");
    expect((screen.getByLabelText("Jumlah tagihan") as HTMLInputElement).value).toBe("50.000");
    await u.click(await screen.findByRole("checkbox", { name: "Angkut INV-LAM-451" }));
    const k = putusAksi(a, "simpan_pembagian_ongkir");
    k.sampai = false;
    await u.click(screen.getByRole("button", { name: "Simpan tagihan ongkir" }));
    await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 });
    expect(terkunci()).toBe(true);
    expect(nonaktif(screen.getByLabelText("Nomor tagihan"))).toBe(true);
    expect(nonaktif(screen.getByRole("checkbox", { name: "Angkut INV-LAM-451" }))).toBe(true);
    expect(nonaktif(screen.getByRole("button", { name: "Simpan tagihan ongkir" }))).toBe(true);
    await ke(u, "Supplier");
    await waitFor(() => expect(terkunci()).toBe(false));
    await ke(u, "Pembelian");
    await u.click(await screen.findByRole("button", { name: "Tagihan ongkir baru" }));
    await screen.findByText(/Pengiriman belum pasti/);
    expect(terkunci()).toBe(true);
    expect((screen.getByLabelText("Nomor tagihan") as HTMLInputElement).value).toBe("ONG-451");
    expect(nonaktif(screen.getByLabelText("Nomor tagihan"))).toBe(true);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText(/Tagihan ongkir ONG-451 disimpan: Rp 50\.000/)).toBeTruthy();
    expect(kunciUnik(a, "simpan_pembagian_ongkir")).toBe(1);
    expect((await a.daftarPembelian(CV, "2026-01-01", "2026-12-31", 100, 0)).filter((t) => t.nomor === "ONG-451")).toHaveLength(1);
    await waitFor(() => expect(terkunci()).toBe(false));
  });
});

// ---------------------------------------------------------------------------------------------- [rev 3.56] repairs of the bug hunt
describe("[rev 3.56] Utang supplier shows only the chosen supplier's bills and payments", () => {
  const BANGUNAN = "0c0f0000-0000-4000-8000-5e0000000002";
  /** LAMINASI: bill INV-LAM-461 with one payment of Rp 100.000; Toko Contoh Bangunan: bill INV-BGN-462. */
  const duaSupplier = () => siap("pemilik@contoh.test", "/utang", async (x) => {
    const b = await beliTempo(x, "INV-LAM-461");
    await beliTempo(x, "INV-BGN-462", "5", 40_000, BANGUNAN, false);
    const j = await x.aksiSekali("bayar_supplier", CV, kunciBaru(), { versi: 1, supplier_id: LAMINASI, tempat: "rekening", jumlah: 100_000, alokasi: [{ pembelian_id: b.id, jumlah: 100_000 }] });
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  });
  const bagian = () => screen.getByRole("region", { name: "Tagihan supplier" });
  const judul = () => within(bagian()).getByRole("heading", { name: /^Tagihan/ }).textContent;

  it("a failed read of the newly opened supplier leaves no row of the previous one; Buka again reads it", async () => {
    const u = userEvent.setup();
    const a = await duaSupplier();
    await u.click(await screen.findByRole("button", { name: "Buka PT Contoh Laminasi" }));
    await screen.findByTestId("sisa-INV-LAM-461");
    await within(bagian()).findByRole("button", { name: "Batalkan" });
    vi.spyOn(a, "tagihanSupplier").mockImplementationOnce(async () => { throw new GalatTransport("Failed to fetch"); });
    await u.click(screen.getByRole("button", { name: "Buka Toko Contoh Bangunan" }));
    await screen.findByText("Tidak ada koneksi");
    expect(judul()).toBe("Tagihan Toko Contoh Bangunan");
    expect(within(bagian()).queryByText("INV-LAM-461")).toBeNull();
    expect(within(bagian()).queryByRole("button", { name: "Batalkan" })).toBeNull();
    expect(within(bagian()).queryByText("Tidak ada tagihan yang belum lunas.")).toBeNull();
    expect(within(bagian()).getByText("Tagihan belum terbaca. Tekan Buka lagi.")).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Buka Toko Contoh Bangunan" }));
    expect(await screen.findByTestId("sisa-INV-BGN-462")).toBeTruthy();
    expect(screen.queryByText("Tidak ada koneksi")).toBeNull();
  });

  it("an answer of the previous supplier that lands late is dropped", async () => {
    const u = userEvent.setup();
    const a = await duaSupplier();
    let lepas!: () => void;
    const tahan = new Promise<void>((r) => { lepas = r; });
    const asli = a.tagihanSupplier.bind(a);
    let terjawab = false;
    vi.spyOn(a, "tagihanSupplier").mockImplementation(async (t: string, s: string) => {
      const h = await asli(t, s);
      if (s === LAMINASI) { await tahan; terjawab = true; }
      return h;
    });
    await u.click(await screen.findByRole("button", { name: "Buka PT Contoh Laminasi" }));
    await u.click(screen.getByRole("button", { name: "Buka Toko Contoh Bangunan" }));
    await screen.findByTestId("sisa-INV-BGN-462");
    lepas();
    await waitFor(() => expect(terjawab).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(judul()).toBe("Tagihan Toko Contoh Bangunan");
    expect(within(bagian()).queryByText("INV-LAM-461")).toBeNull();
    expect(screen.getByTestId("sisa-INV-BGN-462")).toBeTruthy();
  });

  it("the tarik form of a payment is not opened under another supplier, opened while the bills were being read", async () => {
    const u = userEvent.setup();
    const a = await duaSupplier();
    const asliAksi = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "batalkan_pembayaran_supplier") return asliAksi(ak, toko, kunci, muatan);
      return { ok: false, kode: "PEMBAYARAN_SUDAH_DIPINDAH", pesan: "", aksi: ak, kunci, ulangan: false, ref_galat: null, data: null, rincian: { tagihan: [] }, peringatan: [] };
    });
    const asli = a.tagihanSupplierSemua.bind(a);
    let lepas!: () => void;
    const tahan = new Promise<void>((r) => { lepas = r; });
    let mulai = false;
    let terjawab = false;
    vi.spyOn(a, "tagihanSupplierSemua").mockImplementation(async (t: string, s: string) => {
      const h = await asli(t, s);
      mulai = true;
      await tahan;
      terjawab = true;
      return h;
    });
    await u.click(await screen.findByRole("button", { name: "Buka PT Contoh Laminasi" }));
    await u.click(await within(await screen.findByRole("table", { name: "Pembayaran supplier" })).findByRole("button", { name: "Batalkan" }));
    await u.type(screen.getByLabelText("Alasan batal pembayaran"), "salah transfer");
    await u.click(screen.getByRole("button", { name: "Batalkan pembayaran" }));
    await setujuiPemilik(u);
    await waitFor(() => expect(mulai).toBe(true));
    const buka = screen.getByRole("button", { name: "Buka Toko Contoh Bangunan" }) as HTMLButtonElement;
    await waitFor(() => expect(buka.disabled).toBe(false));
    await u.click(buka);
    await screen.findByTestId("sisa-INV-BGN-462");
    await act(async () => { lepas(); await new Promise((r) => setTimeout(r, 50)); });
    expect(terjawab).toBe(true);
    expect(judul()).toBe("Tagihan Toko Contoh Bangunan");
    expect(screen.queryByRole("region", { name: "Tarik pembayaran" })).toBeNull();
    expect(screen.queryByText(/PEMBAYARAN_SUDAH_DIPINDAH/)).toBeNull();
  });

  /** LAMINASI with payments of Rp 100.000 and Rp 70.000. The cancellation of the first is approved and refused PEMBAYARAN_SUDAH_DIPINDAH (the
   *  next ones go to the fake backend), and the read of the bills for its tarik form is held back until `lepas`. */
  async function batalTertahan(u: U) {
    const a = await siap("pemilik@contoh.test", "/utang", async (x) => {
      const b = await beliTempo(x, "INV-LAM-464");
      await beliTempo(x, "INV-BGN-465", "5", 40_000, BANGUNAN, false);
      for (const jumlah of [100_000, 70_000]) {
        const j = await x.aksiSekali("bayar_supplier", CV, kunciBaru(), { versi: 1, supplier_id: LAMINASI, tempat: "rekening", jumlah, alokasi: [{ pembelian_id: b.id, jumlah }] });
        expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
      }
    });
    const idBayar = new Map((await a.daftarPembayaranSupplier(CV, "2026-01-01")).map((p) => [p.jumlah, p.id]));
    const kirim: { bayar: unknown; alasan: unknown }[] = [];
    const asliAksi = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "batalkan_pembayaran_supplier") return asliAksi(ak, toko, kunci, muatan);
      kirim.push({ bayar: muatan.pembayaran_supplier_id, alasan: muatan.alasan });
      if (kirim.length > 1) return asliAksi(ak, toko, kunci, muatan);
      return { ok: false, kode: "PEMBAYARAN_SUDAH_DIPINDAH", pesan: "", aksi: ak, kunci, ulangan: false, ref_galat: null, data: null, rincian: { tagihan: [] }, peringatan: [] };
    });
    const asli = a.tagihanSupplierSemua.bind(a);
    let buka!: () => void;
    const tahan = new Promise<void>((r) => { buka = r; });
    let mulai = false;
    let terjawab = false;
    vi.spyOn(a, "tagihanSupplierSemua").mockImplementation(async (t: string, s: string) => {
      const h = await asli(t, s);
      mulai = true;
      await tahan;
      terjawab = true;
      return h;
    });
    const tekan = async (jumlah: string) => {
      const baris = (await within(await screen.findByRole("table", { name: "Pembayaran supplier" })).findAllByRole("row")).find((r) => r.textContent?.includes(jumlah))!;
      const tombol = within(baris).getByRole("button", { name: "Batalkan" }) as HTMLButtonElement;
      await waitFor(() => expect(tombol.matches(":disabled")).toBe(false));
      await u.click(tombol);
    };
    await u.click(await screen.findByRole("button", { name: "Buka PT Contoh Laminasi" }));
    await within(await screen.findByRole("table", { name: "Pembayaran supplier" })).findAllByRole("button", { name: "Batalkan" });
    await tekan("Rp 100.000");
    await u.type(screen.getByLabelText("Alasan batal pembayaran"), "salah transfer");
    await u.click(screen.getByRole("button", { name: "Batalkan pembayaran" }));
    await setujuiPemilik(u);
    await waitFor(() => expect(mulai).toBe(true));
    const lepas = async () => {
      await act(async () => { buka(); await new Promise((r) => setTimeout(r, 50)); });
      expect(terjawab).toBe(true);
    };
    return { kirim, tekan, lepas, idBayar };
  }

  for (const [siapa, teks, jumlah] of [["another payment", "Rp 70.000", 70_000], ["the same payment, pressed again", "Rp 100.000", 100_000]] as const)
    it(`a late read of the bills does not replace the cancellation form opened meanwhile for ${siapa}`, async () => {
      const u = userEvent.setup();
      const { kirim, tekan, lepas, idBayar } = await batalTertahan(u);
      await tekan(teks);
      await u.type(screen.getByLabelText("Alasan batal pembayaran"), "dobel bayar");
      await lepas();
      expect(screen.queryByRole("region", { name: "Tarik pembayaran" })).toBeNull();
      expect(screen.queryByText(/PEMBAYARAN_SUDAH_DIPINDAH/)).toBeNull();
      const form = screen.getByRole("region", { name: "Batalkan pembayaran" });
      expect(form.textContent).toContain(`Alasan membatalkan pembayaran ${teks}`);
      expect((within(form).getByLabelText("Alasan batal pembayaran") as HTMLInputElement).value).toBe("dobel bayar");
      // what the owner confirms is the payment of the form that was last asked for
      await u.click(within(form).getByRole("button", { name: "Batalkan pembayaran" }));
      expect((await screen.findByRole("dialog", { name: "Persetujuan" })).textContent).toContain(`Pembayaran ${teks}`);
      await setujuiPemilik(u);
      expect(await screen.findByText(`Pembayaran ${teks} dibatalkan`)).toBeTruthy();
      expect(kirim).toEqual([{ bayar: idBayar.get(100_000), alasan: "salah transfer" }, { bayar: idBayar.get(jumlah), alasan: "dobel bayar" }]);
    });

  it("a late read of the bills opens no tarik form after another supplier was opened and this one again", async () => {
    const u = userEvent.setup();
    const { lepas } = await batalTertahan(u);
    const buka = screen.getByRole("button", { name: "Buka Toko Contoh Bangunan" }) as HTMLButtonElement;
    await waitFor(() => expect(buka.disabled).toBe(false));
    await u.click(buka);
    await screen.findByTestId("sisa-INV-BGN-465");
    await u.click(screen.getByRole("button", { name: "Buka PT Contoh Laminasi" }));
    await screen.findByTestId("sisa-INV-LAM-464");
    await lepas();
    expect(screen.queryByRole("region", { name: "Tarik pembayaran" })).toBeNull();
  });

  it("the tarik form still opens when nothing else was pressed while the bills were being read, and names its payment", async () => {
    const u = userEvent.setup();
    const { lepas } = await batalTertahan(u);
    await lepas();
    expect((await screen.findByRole("region", { name: "Tarik pembayaran" })).textContent).toContain("Tentukan dari tagihan mana Rp 100.000 ditarik kembali");
  });

  it("a senior's unreadable amount is refused before the owner is asked: what is approved is what the box says", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/utang", async (x) => {
      await beliTempo(x, "INV-LAM-463");
      x.aturPembelianOlehSenior(CV, true);
      await x.keluar();
      await x.masuk("senior@contoh.test", "sandi123");
    });
    await u.click(await screen.findByRole("button", { name: "Buka PT Contoh Laminasi" }));
    const kotak = (await screen.findByLabelText("Bayar INV-LAM-463")) as HTMLInputElement;
    await u.type(kotak, "100000x");
    expect(kotak.value).toBe("100.000x");
    await u.click(screen.getByRole("button", { name: /^Minta persetujuan & bayar/ }));
    await screen.findByText(/MUATAN_TIDAK_VALID/);
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    await u.clear(kotak);
    await u.type(kotak, "50000");
    await u.click(screen.getByRole("button", { name: /^Minta persetujuan & bayar/ }));
    await setujuiPemilik(u);
    await screen.findByText(/Pembayaran Rp 50\.000 tercatat/);
    expect(log(a, "bayar_supplier").map((x) => x.muatan.jumlah)).toEqual([50_000]);
  });

  it("the approval of a payment's cancellation names the supplier", async () => {
    const u = userEvent.setup();
    await duaSupplier();
    await u.click(await screen.findByRole("button", { name: "Buka PT Contoh Laminasi" }));
    await u.click(await within(await screen.findByRole("table", { name: "Pembayaran supplier" })).findByRole("button", { name: "Batalkan" }));
    await u.type(screen.getByLabelText("Alasan batal pembayaran"), "salah transfer");
    await u.click(screen.getByRole("button", { name: "Batalkan pembayaran" }));
    expect((await screen.findByRole("dialog", { name: "Persetujuan" })).textContent).toContain("PT Contoh Laminasi · Pembayaran Rp 100.000");
  });
});

/** Adds HPL-0001 or LEM-0001 as line `no` at `harga`. */
async function tambahBarang(u: U, kode: string, no: number, harga: string) {
  await u.type(screen.getByLabelText("Cari barang"), kode);
  await u.click((await within(await screen.findByRole("list", { name: "Pilihan barang" })).findAllByRole("button", { name: new RegExp(kode) }))[0]!);
  await u.type(screen.getByLabelText(`Harga baris ${no}`), harga);
}
const isian = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
const muatanSimpan = (a: AdapterPalsu) => a.log.filter((x) => x.aksi === "simpan_pembelian").at(-1)!.muatan;

describe("[rev 3.56] Pembelian baru: the figures the app filled in follow the lines until the user types their own", () => {
  it("'Jumlah dibayar' follows the total when a line is added, and is what is sent", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/pembelian/baru");
    await isiPembelian(u, "INV-LAM-471", "1", "1000000");
    await u.click(screen.getByLabelText("Harga termasuk PPN"));
    await u.selectOptions(screen.getByLabelText("Bayar sekarang"), "rekening");
    expect(isian("Jumlah dibayar")).toBe("1.000.000");
    await tambahBarang(u, "LEM-0001", 2, "500000");
    expect(screen.getByTestId("total-pembelian").textContent).toBe("Rp 1.500.000");
    expect(isian("Jumlah dibayar")).toBe("1.500.000");
    await u.click(screen.getByRole("button", { name: "Simpan pembelian (Rp 1.500.000)" }));
    expect(await screen.findByText(/Pembelian INV-LAM-471 disimpan\. Total Rp 1\.500\.000, sisa utang Rp 0\./)).toBeTruthy();
    expect(muatanSimpan(a).bayar).toEqual({ tempat: "rekening", jumlah: 1_500_000, referensi: null });
  });

  it("an amount the user typed stays when a line is added", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/pembelian/baru");
    await isiPembelian(u, "INV-LAM-472", "1", "1000000");
    await u.click(screen.getByLabelText("Harga termasuk PPN"));
    await u.selectOptions(screen.getByLabelText("Bayar sekarang"), "rekening");
    await u.clear(screen.getByLabelText("Jumlah dibayar"));
    await u.type(screen.getByLabelText("Jumlah dibayar"), "400000");
    await tambahBarang(u, "LEM-0001", 2, "500000");
    expect(isian("Jumlah dibayar")).toBe("400.000");
    await u.click(screen.getByRole("button", { name: /^Simpan pembelian/ }));
    await screen.findByText(/Pembelian INV-LAM-472 disimpan/);
    expect(muatanSimpan(a).bayar).toMatchObject({ jumlah: 400_000 });
  });

  it("a purchase restored frozen keeps the amount and the faktur figures it was sent with", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/pembelian/baru");
    await isiPembelian(u, "INV-LAM-473", "1", "1000000");
    await u.selectOptions(screen.getByLabelText("Bayar sekarang"), "rekening");
    await u.click(screen.getByLabelText("Faktur pajak sudah diterima"));
    await u.type(screen.getByLabelText("Nomor faktur"), "04002600000000473");
    await tambahBarang(u, "LEM-0001", 2, "500000");
    const k = putusAksi(a, "simpan_pembelian");
    k.sampai = false;
    await u.click(screen.getByRole("button", { name: /^Simpan pembelian/ }));
    await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 });
    expect([isian("Jumlah dibayar"), isian("DPP faktur"), isian("PPN faktur")]).toEqual(["1.665.000", "1.375.000", "165.000"]);
    await ke(u, "Supplier");
    await waitFor(() => expect(terkunci()).toBe(false));
    await ke(u, "Pembelian");
    await u.click(await screen.findByRole("button", { name: "Pembelian baru" }));
    await screen.findByText(/Pengiriman belum pasti/);
    expect([isian("Jumlah dibayar"), isian("DPP faktur"), isian("PPN faktur")]).toEqual(["1.665.000", "1.375.000", "165.000"]);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByText(/Pembelian INV-LAM-473 disimpan/);
    expect(muatanSimpan(a).bayar).toMatchObject({ jumlah: 1_665_000 });
    expect(muatanSimpan(a).faktur).toMatchObject({ dpp: 1_375_000, ppn: 165_000 });
  });

  it("the faktur's DPP and PPN follow the lines added after the box was ticked", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/pembelian/baru");
    await isiPembelian(u, "INV-LAM-474", "1", "1000000");
    await u.click(screen.getByLabelText("Faktur pajak sudah diterima"));
    expect([isian("DPP faktur"), isian("PPN faktur")]).toEqual(["916.667", "110.000"]);
    await tambahBarang(u, "LEM-0001", 2, "500000");
    expect([isian("DPP faktur"), isian("PPN faktur")]).toEqual(["1.375.000", "165.000"]);
    await u.type(screen.getByLabelText("Nomor faktur"), "04002600000000474");
    await u.click(screen.getByRole("button", { name: /^Simpan pembelian/ }));
    await screen.findByText(/Pembelian INV-LAM-474 disimpan/);
    expect(muatanSimpan(a).faktur).toMatchObject({ dpp: 1_375_000, ppn: 165_000 });
    expect(screen.queryByText(/PPN di faktur berbeda/)).toBeNull();
  });

  it("a PPN typed from the faktur stays; the DPP not typed still follows", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/pembelian/baru");
    await isiPembelian(u, "INV-LAM-475", "1", "1000000");
    await u.click(screen.getByLabelText("Faktur pajak sudah diterima"));
    await u.clear(screen.getByLabelText("PPN faktur"));
    await u.type(screen.getByLabelText("PPN faktur"), "109999");
    await tambahBarang(u, "LEM-0001", 2, "500000");
    expect([isian("DPP faktur"), isian("PPN faktur")]).toEqual(["1.375.000", "109.999"]);
    await u.type(screen.getByLabelText("Nomor faktur"), "04002600000000475");
    await u.click(screen.getByRole("button", { name: /^Simpan pembelian/ }));
    await screen.findByText(/Pembelian INV-LAM-475 disimpan/);
    expect(muatanSimpan(a).faktur).toMatchObject({ dpp: 1_375_000, ppn: 109_999 });
  });

  it("NPWP penjual is sent empty unless typed from the faktur (the supplier's stored NPWP is not filled in)", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/pembelian/baru");
    await isiPembelian(u, "INV-LAM-476", "1", "1000000");
    await u.click(screen.getByLabelText("Faktur pajak sudah diterima"));
    expect(isian("NPWP penjual")).toBe("");
    await u.type(screen.getByLabelText("Nomor faktur"), "04002600000000476");
    await u.click(screen.getByRole("button", { name: /^Simpan pembelian/ }));
    await screen.findByText(/Pembelian INV-LAM-476 disimpan/);
    expect((muatanSimpan(a).faktur as { npwp_penjual: unknown }).npwp_penjual).toBeNull();
  });
});

/** Everything in the box replaced in one go. */
async function tempel(u: U, label: string, teks: string) {
  const k = screen.getByLabelText(label) as HTMLInputElement;
  await u.click(k);
  k.setSelectionRange(0, k.value.length);
  await u.paste(teks);
  await u.tab();
}
const merah = (label: string) => screen.getByLabelText(label).getAttribute("aria-invalid") === "true";
const jumlahSimpan = (a: AdapterPalsu, aksi: string) => a.log.filter((x) => x.aksi === aksi).length;

describe("[rev 3.56] Pembelian baru: an unreadable amount is never replaced by the app's own figure", () => {
  for (const teks of ["500rb", "500.000,50"]) it(`'Jumlah dibayar' pasted as ${teks} stays red when a line is added and blocks the save until corrected`, async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/pembelian/baru");
    await isiPembelian(u, "INV-LAM-491", "1", "1000000");
    await u.click(screen.getByLabelText("Harga termasuk PPN"));
    await u.selectOptions(screen.getByLabelText("Bayar sekarang"), "rekening");
    await tempel(u, "Jumlah dibayar", teks);
    expect(merah("Jumlah dibayar")).toBe(true);
    await tambahBarang(u, "LEM-0001", 2, "500000");
    expect([isian("Jumlah dibayar"), merah("Jumlah dibayar")]).toEqual([teks, true]);
    await u.click(screen.getByRole("button", { name: "Simpan pembelian (Rp 1.500.000)" }));
    await screen.findByText(/MUATAN_TIDAK_VALID/);
    expect(jumlahSimpan(a, "simpan_pembelian")).toBe(0);
    await tempel(u, "Jumlah dibayar", "500.000,00");
    expect([isian("Jumlah dibayar"), merah("Jumlah dibayar")]).toEqual(["500.000", false]);
    await u.click(screen.getByRole("button", { name: "Simpan pembelian (Rp 1.500.000)" }));
    expect(await screen.findByText(/Pembelian INV-LAM-491 disimpan\. Total Rp 1\.500\.000, sisa utang Rp 1\.000\.000\./)).toBeTruthy();
    expect(muatanSimpan(a).bayar).toEqual({ tempat: "rekening", jumlah: 500_000, referensi: null });
  });

  it("characters added behind the proposed amount: it no longer follows the lines", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test", "/pembelian/baru");
    await isiPembelian(u, "INV-LAM-492", "1", "1000000");
    await u.click(screen.getByLabelText("Harga termasuk PPN"));
    await u.selectOptions(screen.getByLabelText("Bayar sekarang"), "rekening");
    await u.type(screen.getByLabelText("Jumlah dibayar"), "x");
    await tambahBarang(u, "LEM-0001", 2, "500000");
    expect([isian("Jumlah dibayar"), merah("Jumlah dibayar")]).toEqual(["1.000.000x", true]);
  });

  it("another place under 'Bayar sekarang' keeps an unreadable text, also one typed in an emptied box; an empty box gets the total again", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test", "/pembelian/baru");
    await isiPembelian(u, "INV-LAM-493", "1", "1000000");
    await u.click(screen.getByLabelText("Harga termasuk PPN"));
    await u.selectOptions(screen.getByLabelText("Bayar sekarang"), "rekening");
    await u.clear(screen.getByLabelText("Jumlah dibayar"));
    await tambahBarang(u, "LEM-0001", 2, "500000");
    expect(isian("Jumlah dibayar")).toBe("");
    await u.type(screen.getByLabelText("Jumlah dibayar"), "rb500");
    await u.selectOptions(screen.getByLabelText("Bayar sekarang"), "laci");
    expect([isian("Jumlah dibayar"), merah("Jumlah dibayar")]).toEqual(["rb500", true]);
    await u.clear(screen.getByLabelText("Jumlah dibayar"));
    await u.selectOptions(screen.getByLabelText("Bayar sekarang"), "rekening");
    expect([isian("Jumlah dibayar"), merah("Jumlah dibayar")]).toEqual(["1.500.000", false]);
  });

  for (const [label, kolom, lain, ikut] of [["PPN faktur", "ppn", "DPP faktur", "1.375.000"], ["DPP faktur", "dpp", "PPN faktur", "165.000"]] as const)
    it(`${label} pasted as 100.000,50 stays red when a line is added and blocks the save until corrected; the other figure still follows`, async () => {
      const u = userEvent.setup();
      const a = await siap("pemilik@contoh.test", "/pembelian/baru");
      await isiPembelian(u, "INV-LAM-494", "1", "1000000");
      await u.click(screen.getByLabelText("Faktur pajak sudah diterima"));
      await u.type(screen.getByLabelText("Nomor faktur"), "04002600000000494");
      await tempel(u, label, "100.000,50");
      expect(merah(label)).toBe(true);
      await tambahBarang(u, "LEM-0001", 2, "500000");
      expect([isian(label), merah(label), isian(lain)]).toEqual(["100.000,50", true, ikut]);
      await u.click(screen.getByRole("button", { name: /^Simpan pembelian/ }));
      await screen.findByText(/MUATAN_TIDAK_VALID/);
      expect(jumlahSimpan(a, "simpan_pembelian")).toBe(0);
      await tempel(u, label, "100.000,00");
      await u.click(screen.getByRole("button", { name: /^Simpan pembelian/ }));
      await screen.findByText(/Pembelian INV-LAM-494 disimpan/);
      expect(muatanSimpan(a).faktur).toMatchObject({ dpp: 1_375_000, ppn: 165_000, [kolom]: 100_000 });
    });

  for (const label of ["DPP faktur", "PPN faktur"] as const)
    it(`${label} reports the typing through its callback, whatever the id of the box is`, async () => {
      const u = userEvent.setup();
      const a = await siap("pemilik@contoh.test", "/pembelian/baru");
      await isiPembelian(u, "INV-LAM-497", "1", "1000000");
      await u.click(screen.getByLabelText("Faktur pajak sudah diterima"));
      await u.type(screen.getByLabelText("Nomor faktur"), "04002600000000497");
      // the box and its label renamed together, as a change of the ids in the code would do
      const kotak = screen.getByLabelText(label) as HTMLInputElement;
      kotak.labels![0]!.htmlFor = "id-lain";
      kotak.id = "id-lain";
      await tempel(u, label, "100.000,50");
      await tambahBarang(u, "LEM-0001", 2, "500000");
      expect([isian(label), merah(label)]).toEqual(["100.000,50", true]);
      await u.click(screen.getByRole("button", { name: /^Simpan pembelian/ }));
      await screen.findByText(/MUATAN_TIDAK_VALID/);
      expect(jumlahSimpan(a, "simpan_pembelian")).toBe(0);
    });

  it("a senior's unreadable amount is refused before the owner is asked: what is approved is what the box says", async () => {
    const u = userEvent.setup();
    const a = await siap("senior@contoh.test", "/pembelian/baru", (x) => x.aturPembelianOlehSenior(CV, true));
    await isiPembelian(u, "INV-LAM-495", "1", "1000000");
    await u.click(screen.getByLabelText("Harga termasuk PPN"));
    await u.selectOptions(screen.getByLabelText("Bayar sekarang"), "rekening");
    await tempel(u, "Jumlah dibayar", "500rb");
    await u.click(screen.getByRole("button", { name: /^Minta persetujuan & simpan/ }));
    await screen.findByText(/MUATAN_TIDAK_VALID/);
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    await tempel(u, "Jumlah dibayar", "500000");
    await u.click(screen.getByRole("button", { name: /^Minta persetujuan & simpan/ }));
    await setujuiPemilik(u);
    await screen.findByText(/Pembelian INV-LAM-495 disimpan/);
    expect(muatanSimpan(a).bayar).toMatchObject({ jumlah: 500_000 });
  });

  it("Koreksi: an unreadable price is refused before the approval is asked", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test", "/pembelian", async (x) => { await beliTempo(x, "INV-LAM-496"); });
    await u.click(await screen.findByRole("link", { name: "INV-LAM-496" }));
    await u.click(await screen.findByRole("button", { name: "Koreksi" }));
    await u.type(await screen.findByLabelText("Alasan koreksi"), "harga salah");
    await tempel(u, "Harga baris 1", "35rb");
    await u.click(screen.getByRole("button", { name: /^Simpan koreksi/ }));
    await screen.findByText(/MUATAN_TIDAK_VALID/);
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByLabelText("Harga baris 1"));
  });
});

describe("[rev 3.56] Tagihan ongkir: the other-store confirmation and the faktur", () => {
  /** The freight form with the CV's bill INV-LAM-481 ticked. */
  async function isiOngkir(u: U, nomor: string) {
    const eks = await screen.findByRole("combobox", { name: "Ekspedisi" });
    await waitFor(() => expect(within(eks).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(eks, "CV Contoh Ekspedisi");
    await u.type(screen.getByLabelText("Nomor tagihan"), nomor);
    tanggal("Tanggal tagihan", "2026-12-06");
    await u.type(screen.getByLabelText("Jumlah tagihan"), "50000");
    await u.click(await screen.findByRole("checkbox", { name: "Angkut INV-LAM-481" }));
  }
  const EKSPEDISI = "0c0f0000-0000-4000-8000-5e0000000003";
  /** The same ekspedisi already has a bill of this number in the other store. */
  const nomorDiTokoLain = () => siap("pemilik@contoh.test", "/pembelian/ongkir", async (x) => {
    x.beli.stokAwal.push(TOKO2);
    const s = await satuanDari(x, TOKO2, "CAT-0005");
    const lain = await x.aksiSekali("simpan_pembelian", TOKO2, kunciBaru(), { versi: 1, supplier_id: BANGUNAN_ID, supplier_pkp: null, nomor_nota: "INV-DUA-481", tanggal_nota: "2026-12-05",
      tanggal_terima: "2026-12-05", cara_bayar: "tempo", jatuh_tempo: null, harga_termasuk_ppn: false, total_tampil: 500_000, catatan: null, faktur: null, kas_tunai: [], bayar: null,
      baris: [{ barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty: "1", harga_satuan: 500_000 }] });
    expect(lain.ok, JSON.stringify([lain.kode, lain.rincian])).toBe(true);
    const o = await x.aksiSekali("simpan_pembagian_ongkir", TOKO2, kunciBaru(), { versi: 1, supplier_id: EKSPEDISI, nomor_tagihan: "001", tanggal_tagihan: "2026-12-05", jumlah: 100_000,
      ppn_tertera: null, metode: "qty", cara_bayar: "tempo", jatuh_tempo: null, catatan: null, pembelian_id: [(lain.data as { pembelian: { id: string } }).pembelian.id] });
    expect(o.ok, JSON.stringify([o.kode, o.rincian])).toBe(true);
    await beliTempo(x, "INV-LAM-481");
    localStorage.setItem("pos:toko", CV);
  });
  const BANGUNAN_ID = "0c0f0000-0000-4000-8000-5e0000000002";

  it("the owner confirms that the number used in the other store is a different bill", async () => {
    const u = userEvent.setup();
    const a = await nomorDiTokoLain();
    await isiOngkir(u, "001");
    await u.click(screen.getByRole("button", { name: "Simpan tagihan ongkir" }));
    const tombol = await screen.findByRole("button", { name: "Ini nota berbeda, simpan" });
    expect(screen.getByText(/Nomor tagihan ini sudah tercatat di toko lain/)).toBeTruthy();
    // a changed number is not the one the database refused: the confirmation goes
    await u.type(screen.getByLabelText("Nomor tagihan"), "9");
    expect(screen.queryByRole("button", { name: "Ini nota berbeda, simpan" })).toBeNull();
    expect(tombol.isConnected).toBe(false);
    await u.type(screen.getByLabelText("Nomor tagihan"), "{Backspace}");
    await u.click(screen.getByRole("button", { name: "Simpan tagihan ongkir" }));
    await u.click(await screen.findByRole("button", { name: "Ini nota berbeda, simpan" }));
    expect(await screen.findByText(/Tagihan ongkir 001 disimpan: Rp 50\.000/)).toBeTruthy();
    const kirim = a.log.filter((x) => x.aksi === "simpan_pembagian_ongkir");
    expect(kirim.at(-1)!.muatan.dokumen_lain_dikonfirmasi).toBe(true);
    expect(kirim.slice(0, -1).every((x) => x.muatan.dokumen_lain_dikonfirmasi === undefined)).toBe(true);
  });

  it("the freight form asks no faktur; after a PKP ekspedisi's bill it points to Cek faktur pajak", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/pembelian/ongkir", async (x) => {
      x.beli.supplier.find((s) => s.id === EKSPEDISI)!.pkp = true;
      await beliTempo(x, "INV-LAM-481");
    });
    await isiOngkir(u, "ONG-482");
    expect(screen.queryByRole("checkbox", { name: "Faktur ongkir diterima" })).toBeNull();
    expect(screen.queryByText("Faktur pajak ongkir diterima")).toBeNull();
    await u.click(screen.getByRole("button", { name: "Simpan tagihan ongkir" }));
    expect(await screen.findByText(/Tagihan ongkir ONG-482 disimpan/)).toBeTruthy();
    expect(screen.getByText("Faktur pajak ongkir dicatat lewat menu Cek faktur pajak.")).toBeTruthy();
    expect(a.log.find((x) => x.aksi === "simpan_pembagian_ongkir")!.muatan.faktur).toBeNull();
  });

  const ppnTertera = /^PPN tertera/;
  it("PPN tertera is read by the one rule for money: 5.500,00 is 5.500; 5.500,50 is red and blocks the save; empty means none", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/pembelian/ongkir", async (x) => { await beliTempo(x, "INV-LAM-481"); });
    await isiOngkir(u, "ONG-484");
    const ppn = screen.getByLabelText(ppnTertera) as HTMLInputElement;
    await u.type(ppn, "5.500,00");
    await u.tab();
    expect(ppn.value).toBe("5.500");
    await u.clear(ppn);
    await u.type(ppn, "5.500,50");
    await u.tab();
    expect([ppn.value, ppn.getAttribute("aria-invalid")]).toEqual(["5.500,50", "true"]);
    await u.click(screen.getByRole("button", { name: "Simpan tagihan ongkir" }));
    await screen.findByText(/MUATAN_TIDAK_VALID/);
    expect(jumlahSimpan(a, "simpan_pembagian_ongkir")).toBe(0);
    await u.clear(ppn);
    await u.type(ppn, "5.500,00");
    await u.click(screen.getByRole("button", { name: "Simpan tagihan ongkir" }));
    expect(await screen.findByText(/Tagihan ongkir ONG-484 disimpan/)).toBeTruthy();
    expect(a.log.find((x) => x.aksi === "simpan_pembagian_ongkir")!.muatan.ppn_tertera).toBe(5_500);
  });

  it("PPN tertera emptied again is sent as none, a typed 0 as 0", async () => {
    for (const [nomor, teks, kirim] of [["ONG-485", "", null], ["ONG-486", "0", 0]] as const) {
      const u = userEvent.setup();
      const a = await siap("pemilik@contoh.test", "/pembelian/ongkir", async (x) => { await beliTempo(x, "INV-LAM-481"); });
      await isiOngkir(u, nomor);
      const ppn = screen.getByLabelText(ppnTertera) as HTMLInputElement;
      await u.type(ppn, "7");
      await u.clear(ppn);
      if (teks) await u.type(ppn, teks);
      expect(ppn.value).toBe(teks);
      await u.click(screen.getByRole("button", { name: "Simpan tagihan ongkir" }));
      await screen.findByText(new RegExp(`Tagihan ongkir ${nomor} disimpan`));
      expect(a.log.find((x) => x.aksi === "simpan_pembagian_ongkir")!.muatan.ppn_tertera).toBe(kirim);
      cleanup();
    }
  });

  it("a senior's unreadable PPN tertera is refused before the owner is asked", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test", "/pembelian/ongkir", async (x) => {
      await beliTempo(x, "INV-LAM-481");
      x.aturPembelianOlehSenior(CV, true);
      await x.keluar();
      await x.masuk("senior@contoh.test", "sandi123");
    });
    await isiOngkir(u, "ONG-487");
    await u.type(screen.getByLabelText(ppnTertera), "5.500,50");
    await u.click(screen.getByRole("button", { name: "Minta persetujuan & simpan" }));
    await screen.findByText(/MUATAN_TIDAK_VALID/);
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
  });

  it("no such note for an ekspedisi that is not PKP", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test", "/pembelian/ongkir", async (x) => { await beliTempo(x, "INV-LAM-481"); });
    await isiOngkir(u, "ONG-483");
    await u.click(screen.getByRole("button", { name: "Simpan tagihan ongkir" }));
    expect(await screen.findByText(/Tagihan ongkir ONG-483 disimpan/)).toBeTruthy();
    expect(screen.queryByText(/Cek faktur pajak\./)).toBeNull();
  });
});

describe("[rev 3.56] Tarik pembayaran: an unreadable amount is never replaced by the app's own figure", () => {
  it("5rb stays red in its box and blocks every press; the corrected split is what is sent", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/utang", async (x) => {
      const b1 = await beliTempo(x, "INV-LAM-601");
      const b2 = await beliTempo(x, "INV-LAM-602", "5");
      const aksi = async (nama: Parameters<AdapterPalsu["aksiSekali"]>[0], m: M) => {
        const j = await x.aksiSekali(nama, CV, kunciBaru(), { versi: 1, ...m });
        expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
        return j.data as M;
      };
      // paid 444.000, the purchase cancelled, 20.000 of its credit used for the second bill
      await aksi("bayar_supplier", { supplier_id: LAMINASI, tempat: "rekening", jumlah: b1.total, alokasi: [{ pembelian_id: b1.id, jumlah: b1.total }] });
      const pid = ((await aksi("minta_persetujuan", { jenis_aksi: "batalkan_pembelian", rujukan_id: b1.id, alasan: "retur", rincian: {} })).permintaan_persetujuan as { id: string }).id;
      await x.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-pemilik-1", pin: "222222" });
      await aksi("batalkan_pembelian", { pembelian_id: b1.id, alasan: "retur", persetujuan_id: pid });
      await aksi("bayar_supplier", { supplier_id: LAMINASI, tempat: "rekening", jumlah: 0, alokasi: [], kredit: [{ dari: { pembelian_id: b1.id }, ke: { pembelian_id: b2.id }, jumlah: 20_000 }] });
    });
    await u.click(await screen.findByRole("button", { name: "Buka PT Contoh Laminasi" }));
    await u.click(await within(await screen.findByRole("table", { name: "Pembayaran supplier" })).findByRole("button", { name: "Batalkan" }));
    await u.type(screen.getByLabelText("Alasan batal pembayaran"), "salah transfer");
    await u.click(screen.getByRole("button", { name: "Batalkan pembayaran" }));
    await setujuiPemilik(u);
    await screen.findByRole("region", { name: "Tarik pembayaran" });
    const kolom = "Tarik dari INV-LAM-602";
    expect([isian(kolom), isian("Tarik dari INV-LAM-601 (dibalik)")]).toEqual(["20.000", "424.000"]);
    await tempel(u, kolom, "5rb");
    const awal = jumlahSimpan(a, "batalkan_pembayaran_supplier");
    for (const tekan of [1, 2]) {
      await u.click(screen.getByRole("button", { name: "Batalkan dengan tarik ini" }));
      await screen.findByText(/MUATAN_TIDAK_VALID/);
      await waitFor(() => expect([tekan, isian(kolom), merah(kolom)]).toEqual([tekan, "5rb", true]));
      expect(document.activeElement).toBe(screen.getByLabelText(kolom));
    }
    expect(jumlahSimpan(a, "batalkan_pembayaran_supplier") - awal).toBe(0);
    await tempel(u, kolom, "20000");
    await u.click(screen.getByRole("button", { name: "Batalkan dengan tarik ini" }));
    await screen.findByText(/Pembayaran Rp 444\.000 dibatalkan/);
    expect(jumlahSimpan(a, "batalkan_pembayaran_supplier") - awal).toBe(1);
    expect((log(a, "batalkan_pembayaran_supplier").at(-1)!.muatan.tarik as { jumlah: number }[]).map((x) => x.jumlah)).toEqual([20_000, 424_000]);
  });
});

describe("[rev 3.56] a faktur is not saved with a DPP nobody typed", () => {
  const dpp = () => screen.getByLabelText("DPP faktur") as HTMLInputElement;
  /** The detail of a purchase with PPN 44.000, its faktur form open with number and date typed. */
  async function catatFaktur(u: U, nomor: string) {
    const a = await siap("pemilik@contoh.test", "/pembelian", async (x) => { await beliTempo(x, nomor); });
    await u.click(await screen.findByRole("link", { name: nomor }));
    await u.click(await screen.findByRole("button", { name: "Catat faktur diterima" }));
    await u.type(screen.getByLabelText("Nomor faktur"), "04002600000000611");
    tanggal("Tanggal faktur", "2026-12-05");
    expect([isian("DPP faktur"), isian("PPN faktur")]).toEqual(["", "44.000"]);
    return a;
  }
  /** Pembelian baru with one line of 1.000.000 and the faktur box ticked: DPP 916.667 is proposed. */
  async function baruBerfaktur(u: U, nomor: string) {
    await isiPembelian(u, nomor, "1", "1000000");
    await u.click(screen.getByLabelText("Faktur pajak sudah diterima"));
    await u.type(screen.getByLabelText("Nomor faktur"), "04002600000000612");
    expect(isian("DPP faktur")).toBe("916.667");
  }

  it("Catat faktur diterima: the DPP never touched sends nothing and gets the focus; 400.000 typed is saved with PPN 44.000", async () => {
    const u = userEvent.setup();
    const a = await catatFaktur(u, "INV-LAM-611");
    await u.click(screen.getByRole("button", { name: "Simpan faktur" }));
    await screen.findByText(/^(Isi DPP faktur\.|Faktur masukan dicatat)$/);
    expect(log(a, "catat_faktur_masukan").map((x) => x.muatan.dpp)).toEqual([]);
    expect(screen.getByText("Isi DPP faktur.")).toBeTruthy();
    expect(document.activeElement).toBe(dpp());
    await u.type(dpp(), "400000");
    await u.click(screen.getByRole("button", { name: "Simpan faktur" }));
    await screen.findByText("Faktur masukan dicatat");
    expect(screen.queryByText("Isi DPP faktur.")).toBeNull();
    expect(log(a, "catat_faktur_masukan").map((x) => [x.muatan.dpp, x.muatan.ppn])).toEqual([[400_000, 44_000]]);
  });

  it("Catat faktur diterima: a typed 0 stays visible and is sent as 0, for the database to judge", async () => {
    const u = userEvent.setup();
    const a = await catatFaktur(u, "INV-LAM-612");
    await u.type(dpp(), "0");
    await u.tab();
    expect(dpp().value).toBe("0");
    await u.click(screen.getByRole("button", { name: "Simpan faktur" }));
    await screen.findByText("Faktur masukan dicatat");
    expect(log(a, "catat_faktur_masukan").map((x) => x.muatan.dpp)).toEqual([0]);
  });

  it("Catat faktur diterima: an unreadable DPP keeps its own message, and stays", async () => {
    const u = userEvent.setup();
    const a = await catatFaktur(u, "INV-LAM-613");
    await tempel(u, "DPP faktur", "400rb");
    await u.click(screen.getByRole("button", { name: "Simpan faktur" }));
    await screen.findByText(/MUATAN_TIDAK_VALID/);
    expect(screen.queryByText("Isi DPP faktur.")).toBeNull();
    expect([isian("DPP faktur"), merah("DPP faktur"), jumlahSimpan(a, "catat_faktur_masukan")]).toEqual(["400rb", true, 0]);
    expect(document.activeElement).toBe(dpp());
  });

  it("Pembelian baru: the proposed DPP emptied stays empty when a line is added and blocks the save until typed", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/pembelian/baru");
    await baruBerfaktur(u, "INV-LAM-614");
    await u.clear(dpp());
    await tambahBarang(u, "LEM-0001", 2, "500000");
    expect([isian("DPP faktur"), isian("PPN faktur")]).toEqual(["", "165.000"]);
    await u.click(screen.getByRole("button", { name: /^Simpan pembelian/ }));
    await screen.findByText(/^Isi DPP faktur\.$|Pembelian INV-LAM-614 disimpan/);
    expect(log(a, "simpan_pembelian").map((x) => x.muatan.faktur)).toEqual([]);
    expect(screen.getByText("Isi DPP faktur.")).toBeTruthy();
    expect(document.activeElement).toBe(dpp());
    await u.type(dpp(), "1375000");
    expect(screen.queryByText("Isi DPP faktur.")).toBeNull();
    await u.click(screen.getByRole("button", { name: /^Simpan pembelian/ }));
    await screen.findByText(/Pembelian INV-LAM-614 disimpan/);
    expect(muatanSimpan(a).faktur).toMatchObject({ dpp: 1_375_000, ppn: 165_000 });
  });

  it("Pembelian baru: a typed 0 is sent as 0, and is still shown when the purchase comes back frozen", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", "/pembelian/baru");
    await baruBerfaktur(u, "INV-LAM-615");
    await tempel(u, "DPP faktur", "0");
    expect(isian("DPP faktur")).toBe("0");
    const k = putusAksi(a, "simpan_pembelian");
    k.sampai = false;
    await u.click(screen.getByRole("button", { name: /^Simpan pembelian/ }));
    await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 });
    await ke(u, "Supplier");
    await waitFor(() => expect(terkunci()).toBe(false));
    await ke(u, "Pembelian");
    await u.click(await screen.findByRole("button", { name: "Pembelian baru" }));
    await screen.findByText(/Pengiriman belum pasti/);
    expect(isian("DPP faktur")).toBe("0");
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByText(/Pembelian INV-LAM-615 disimpan/);
    expect(muatanSimpan(a).faktur).toMatchObject({ dpp: 0, ppn: 110_000 });
  });

  it("Pembelian baru: the box unticked and ticked again after a typed 0 follows the lines again, and is empty while they give no amount", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test", "/pembelian/baru");
    await baruBerfaktur(u, "INV-LAM-616");
    await tempel(u, "DPP faktur", "0");
    for (let i = 0; i < 2; i++) await u.click(screen.getByLabelText("Faktur pajak sudah diterima"));
    expect(isian("DPP faktur")).toBe("916.667");
    await u.clear(screen.getByLabelText("Harga baris 1"));
    expect(isian("DPP faktur")).toBe("");
  });

  it("a senior's emptied DPP is refused before the owner is asked", async () => {
    const u = userEvent.setup();
    await siap("senior@contoh.test", "/pembelian/baru", (x) => x.aturPembelianOlehSenior(CV, true));
    await baruBerfaktur(u, "INV-LAM-617");
    await u.clear(dpp());
    await u.click(screen.getByRole("button", { name: /^Minta persetujuan & simpan/ }));
    await waitFor(() => expect(screen.queryByText("Isi DPP faktur.") ?? screen.queryByRole("dialog", { name: "Persetujuan" })).not.toBeNull());
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    expect(document.activeElement).toBe(dpp());
  });

  it("Koreksi: an emptied DPP is refused before the approval is asked", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test", "/pembelian", async (x) => { await beliTempo(x, "INV-LAM-618"); });
    await u.click(await screen.findByRole("link", { name: "INV-LAM-618" }));
    await u.click(await screen.findByRole("button", { name: "Koreksi" }));
    await u.type(await screen.findByLabelText("Alasan koreksi"), "faktur menyusul");
    await u.click(await screen.findByLabelText("Faktur pajak sudah diterima"));
    await u.type(screen.getByLabelText("Nomor faktur"), "04002600000000618");
    await u.clear(dpp());
    await u.click(screen.getByRole("button", { name: /^Simpan koreksi/ }));
    await waitFor(() => expect(screen.queryByText("Isi DPP faktur.") ?? screen.queryByRole("dialog", { name: "Persetujuan" })).not.toBeNull());
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    expect(document.activeElement).toBe(dpp());
  });
});
