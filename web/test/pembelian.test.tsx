// [rev 3.8] The Supplier and Pembelian screens (4.6-4.8) on the fake adapter: a kasir never reaches them
// (no cost shown), the owner enters a purchase with PPN and pays it off, a kasir_senior buys with the
// owner's PIN at the till, the owner reverses a payment whose money has moved (tarik), and the Supplier
// import shows the database's row errors. Every name and number is invented.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { muatanPembelian, pratinjauPembelian, type FormBeli } from "../src/data/pembelian.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2, satuanDari } from "./bantu.ts";
import { xlsxSupplier } from "./xlsx-bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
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
