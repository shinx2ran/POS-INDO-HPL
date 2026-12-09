// The printed nota: PKP wording only on the CV's nota, faktur wording, kwitansi; a read maps back to 5.4.
import { describe, expect, it } from "vitest";
import { kunciBaru } from "../src/data/kirim.ts";
import { kwitansiDariBaca, kwitansiUntukCetak, notaDariBaca, notaUntukCetak } from "../src/data/cetak.ts";
import { notaUntukCetak as notaKontrak } from "@pos/kontrak";
import type { NotaLengkap } from "../src/data/jenis.ts";
import { CV, muatanTunai, palsuMasuk, satuanDari } from "./bantu.ts";

async function notaCv(): Promise<NotaLengkap> {
  const a = await palsuMasuk();
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 0 });
  const s = await satuanDari(a, CV, "HPL-0001");
  const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "2", 370_000, { pembayaran: [{ metode: "tunai", jumlah: 370_000, uang_diterima: 400_000, referensi: null }] }));
  return (j.data as { nota: NotaLengkap }).nota;
}

describe("cetak", () => {
  it("the CV's nota says prices include PPN and shows the change", async () => {
    const n = await notaCv();
    const c = notaUntukCetak(n);
    expect(c.kepala[0]).toBe("CV CONTOH JAYA");
    expect(c.info[0]).toEqual({ label: "No.", nilai: n.nomor });
    expect(c.kaki).toContain("Harga sudah termasuk PPN");
    expect(c.pembayaran).toContainEqual({ label: "Kembali", nilai: "30.000" });
    expect(c.baris[0]!.rincian).toContain("2 lembar");
    // 1.6: the web prints through kontrak's mapper, not a twin of its own
    expect(c).toEqual(notaKontrak(n as never));
  });

  it("the delivery fee is printed once (in the summary); a replacement says NOTA PENGGANTI and marks the carried payment", async () => {
    const n = await notaCv();
    const ongkir: NotaLengkap = { ...n, ongkir: 50_000, total: n.total + 50_000,
      baris: [...n.baris, { ...n.baris[0]!, no_baris: 2, jenis_baris: "ongkir", nama_barang: "Ongkos kirim", bruto: 50_000, barang_id: null }] };
    const c = notaUntukCetak(ongkir);
    expect(c.baris.map((b) => b.nama)).not.toContain("Ongkos kirim");
    expect(c.ringkasan).toContainEqual({ label: "Ongkos kirim", nilai: "50.000" });
    expect([...c.baris, ...c.ringkasan].filter((x) => JSON.stringify(x).includes("50.000"))).toHaveLength(1);
    const ganti = notaUntukCetak({ ...n, mengganti_nota_id: n.id, pembayaran: [{ ...n.pembayaran[0]!, jenis: "pindahan", uang_diterima: null }] });
    expect(ganti.judul).toBe("NOTA PENGGANTI");
    expect(ganti.pembayaran[0]!.label).toBe("Tunai (dari nota lama)");
  });

  it("a non-PKP store's nota has no PPN wording; a faktur nota says the faktur follows", async () => {
    const n = await notaCv();
    const non = notaUntukCetak({ ...n, toko: { ...n.toko, pkp: false, npwp: null } });
    expect(non.pajak).toEqual([]);
    expect(JSON.stringify(non)).not.toMatch(/PPN/);
    const f = notaUntukCetak({ ...n, jenis_nota: "faktur_pajak" });
    expect(f.judul).toBe("NOTA (FAKTUR PAJAK)");
    expect(f.kaki).toContain("Faktur pajak menyusul dari Coretax");
  });

  it("maps a camelCase read back to the 5.4 object", async () => {
    const r = {
      id: "AAAAAAAA-0000-4000-8000-000000000001", nomor: "INV-261207-009", tanggal: "2026-12-07", waktu: "2026-12-07T03:00:00Z", tokoId: CV, asal: "kasir",
      jenisNota: "eceran", kasirUid: "u", kasirNama: "Sari", subtotal: "52000", diskon: 0, ongkir: 0, total: 52000, hargaJual: 46847, dppNilaiLain: 42943, ppn: 5153, pembulatan: 0,
      tokoNamaNota: "CV CONTOH JAYA", pembeliNama: "Umum", pelangganId: "00000000-0000-0000-0000-000000000001",
      barisNotas_on_nota: [{ noBaris: 1, jenisBaris: "barang", kodeBarang: "LEM-0001", namaBarang: "Lem", satuan: "kaleng", isi: 1, qty: "1", hargaSatuan: 52000, sumberHarga: "tingkat", bruto: 52000, diskonBagian: 0, jumlah: 52000, hargaJual: 46847, dppNilaiLain: 42943, ppn: 5153, pembulatan: 0 }],
      pembayarans_on_nota: [{ id: "BBBBBBBB-0000-4000-8000-000000000001", jenis: "pada_nota", metode: "tunai", jumlah: 52000, uangDiterima: 52000, kembalian: 0 }],
    };
    const n = notaDariBaca(r);
    expect(n.id).toBe("aaaaaaaa-0000-4000-8000-000000000001");
    expect(n.subtotal).toBe(52000);
    expect(n.baris[0]!.qty).toBe("1.000");
    expect(n.pembayaran[0]!.metode).toBe("tunai");
  });

  it("[rev 3.17] a mixed nota read back prints Tunai before Transfer, whatever the rows' ids (decision 287)", () => {
    const r = {
      id: "AAAAAAAA-0000-4000-8000-000000000002", nomor: "INV-261207-010", tanggal: "2026-12-07", waktu: "2026-12-07T03:00:00Z", tokoId: CV, asal: "kasir",
      jenisNota: "eceran", kasirUid: "u", kasirNama: "Sari", subtotal: 185000, diskon: 0, ongkir: 0, total: 185000, hargaJual: 166667, dppNilaiLain: 152778, ppn: 18333, pembulatan: 0,
      tokoNamaNota: "CV CONTOH JAYA", pembeliNama: "Umum", pelangganId: "00000000-0000-0000-0000-000000000001",
      barisNotas_on_nota: [{ noBaris: 1, jenisBaris: "barang", kodeBarang: "HPL-0001", namaBarang: "HPL", satuan: "lembar", isi: 1, qty: "1", hargaSatuan: 185000, sumberHarga: "tingkat", bruto: 185000, diskonBagian: 0, jumlah: 185000, hargaJual: 166667, dppNilaiLain: 152778, ppn: 18333, pembulatan: 0 }],
      // the transfer row has the lower id, and comes first in the read
      pembayarans_on_nota: [
        { id: "B0000000-0000-4000-8000-000000000001", jenis: "pada_nota", metode: "transfer", jumlah: 135000, referensi: "TRF-CONTOH-1", waktu: "2026-12-07T03:00:00Z" },
        { id: "B0000000-0000-4000-8000-000000000002", jenis: "pada_nota", metode: "tunai", jumlah: 50000, uangDiterima: 50000, kembalian: 0, waktu: "2026-12-07T03:00:00Z" },
      ],
    };
    const n = notaDariBaca(r);
    expect(n.pembayaran.map((p) => p.metode)).toEqual(["tunai", "transfer"]);
    expect(notaUntukCetak(n).pembayaran).toEqual([
      { label: "Tunai", nilai: "50.000" }, { label: "Diterima", nilai: "50.000" }, { label: "Kembali", nilai: "0" },
      { label: "Transfer", nilai: "135.000" }, { label: "Ref.", nilai: "TRF-CONTOH-1" },
    ]);
  });

  it("kwitansi of a tempo payment: a payment read through kontrak's kwitansiDariBaca prints through kwitansiUntukCetak", () => {
    const nota = {
      nomor: "INV-261201-004", tanggal: "2026-12-01", jatuhTempo: "2026-12-31", pelangganId: "0C0F0000-0000-4000-8000-000000000777",
      pembeliNama: "Pak Andi Tukang", tokoNamaNota: "CV CONTOH JAYA", tokoAlamat: "Jl. Contoh", tokoNpwp: null, tokoTelepon: null, tokoRekeningBank: null,
      pembayarans_on_nota: [
        { id: "B0000000-0000-4000-8000-000000000001", jenis: "pada_nota", metode: "tempo", jumlah: "178000", waktu: "2026-12-01T03:00:00Z" },
        { id: "B0000000-0000-4000-8000-000000000002", jenis: "pelunasan", metode: "tunai", jumlah: "100000", waktu: "2026-12-07T03:00:00Z" },
        { id: "B0000000-0000-4000-8000-000000000003", jenis: "pelunasan", metode: "transfer", jumlah: "50000", waktu: "2026-12-08T03:00:00Z" },
      ],
    };
    const k = kwitansiDariBaca({
      id: "B0000000-0000-4000-8000-000000000002", tokoId: CV, metode: "tunai", jumlah: "100000", uangDiterima: "100000", kembalian: "0", referensi: null,
      tanggal: "2026-12-07", waktu: "2026-12-07T03:00:00Z", kasirUid: "uid-kasir-1", kasirNama: "Sari", notaId: "A0000000-0000-4000-8000-000000000001",
      piutangAwalId: null, nota,
    });
    // a later payment does not count; the bill is the nota's tempo part
    expect(k).toMatchObject({ pembayaran_id: "b0000000-0000-4000-8000-000000000002", tagihan: 178_000, sisa_sebelum: 178_000, sisa_sesudah: 78_000,
      nomor: "INV-261201-004", pembeli_nama: "Pak Andi Tukang", waktu: "2026-12-07T03:00:00.000Z" });
    const c = kwitansiUntukCetak(k);
    expect(c.judul).toBe("KWITANSI");
    expect(c.info).toContainEqual({ label: "Untuk nota", nilai: "INV-261201-004 (01-12-2026)" });
    expect(c.rincian).toContainEqual({ label: "Sisa", nilai: "78.000" });
  });
});
