// The surat jalan layout (kontrak, display-only): no price, discount, total or tax text anywhere; the item lines
// match the nota's lines (name, quantity, unit); one surat jalan per nota with two sheets each; the header is the
// nota's own. Every name and number is invented.
import { notaUntukCetak, suratJalanLembar, suratJalanUntukCetak, suratJalanUntukNota } from "@pos/kontrak";
import { describe, expect, it } from "vitest";
import { kunciBaru } from "../src/data/kirim.ts";
import type { NotaLengkap } from "../src/data/jenis.ts";
import { CV, TOKO2, muatanTunai, palsuMasuk, satuanDari } from "./bantu.ts";

const FEB = new Date("2027-02-02T03:00:00Z");
type K = Parameters<typeof notaUntukCetak>[0];
const kontrak = (n: NotaLengkap) => n as unknown as K;

async function dua() {
  const a = await palsuMasuk("kasir@contoh.test", FEB);
  for (const t of [CV, TOKO2]) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 0 });
  const h = await satuanDari(a, CV, "HPL-0001");
  const c = await satuanDari(a, TOKO2, "CAT-0005");
  const { versi: _v, ...nCv } = muatanTunai(h, "2", 370_000);
  const { versi: _w, ...nT2 } = muatanTunai(c, "2", 190_000);
  const j = await a.aksiSekali("simpan_keranjang", CV, kunciBaru(), { versi: 1, keranjang_id: crypto.randomUUID(), bagian: [{ toko_id: CV, ...nCv }, { toko_id: TOKO2, ...nT2 }] });
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return (j.data as { nota: NotaLengkap[] }).nota;
}

describe("surat jalan layout", () => {
  it("a delivery-fee line is not an item, and a fractional quantity prints with a decimal comma", async () => {
    const [n] = await dua();
    const b = n!.baris[0]!;
    const dgn = { ...n!, baris: [{ ...b, qty: "2.500" }, { ...b, jenis_baris: "ongkir", nama_barang: "Ongkos kirim", kode_barang: null, satuan: null, qty: "1" }] } as unknown as K;
    const c = suratJalanUntukCetak(dgn);
    expect(c.baris).toHaveLength(1);
    expect(c.baris[0]!.qty).toBe("2,5");
    expect(JSON.stringify(c)).not.toContain("Ongkos kirim");
  });

  it("has no price, discount, total or tax text; quantities and units match the nota lines", async () => {
    const [n] = await dua();
    const nota = notaUntukCetak(kontrak(n!));
    const lembar = suratJalanLembar(kontrak(n!), { alamatKirim: "Jl. Contoh No. 9", catatan: "Turun di gudang" });
    expect(lembar).toHaveLength(2);
    expect(lembar.map((l) => l.lembar)).toEqual(["Lembar 1 dari 2", "Lembar 2 dari 2"]);
    const c = lembar[0]!;
    expect(c.judul).toBe("SURAT JALAN");
    expect(c.merek).toBe(nota.merek);
    expect(c.kepala).toEqual(nota.kepala);
    expect(c.tandaTangan).toEqual(["Pengirim", "Sopir", "Penerima"]);
    expect(c.alamatKirim).toBe("Jl. Contoh No. 9");
    expect(c.catatan).toBe("Turun di gudang");
    expect(c.info[0]).toEqual({ label: "No. nota", nilai: n!.nomor });
    const barang = n!.baris.filter((b) => b.jenis_baris === "barang");
    expect(c.baris).toHaveLength(barang.length);
    expect(c.baris[0]!.satuan).toBe(barang[0]!.satuan);
    expect(c.baris[0]!.qty).toBe("2");
    expect(c.baris[0]!.nama).toContain(barang[0]!.nama_barang);
    // nothing money-like anywhere in the layout
    const teks = JSON.stringify(c);
    for (const kata of ["Subtotal", "TOTAL", "Diskon", "PPN", "DPP", "Harga", "Tunai", "Ongkos", "Rp"]) expect(teks).not.toContain(kata);
    for (const angka of [n!.total, n!.subtotal, n!.baris[0]!.harga_satuan, n!.baris[0]!.bruto]) {
      expect(teks).not.toContain(angka.toLocaleString("id-ID"));
      expect(teks).not.toContain(String(angka));
    }
  });

  it("starts from the customer's address on the nota and prints a blank line when there is none", async () => {
    const a = await palsuMasuk();
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 0 });
    const s = await satuanDari(a, CV, "HPL-0001");
    const andi = (await a.daftarPelanggan(CV, "Andi", 10, 0))[0]!;
    const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "2", 356_000, { pelanggan_id: andi.pelangganId }));
    const n = kontrak((j.data as { nota: NotaLengkap }).nota);
    expect(suratJalanUntukCetak(n).alamatKirim).toBe("Jl. Contoh No. 1");
    expect(suratJalanUntukCetak(n).pelanggan).toBe("Pak Andi Tukang");
    expect(suratJalanUntukCetak(n, { alamatKirim: "  " }).alamatKirim).toBe("");
    const tanpa = kontrak({ ...(j.data as { nota: NotaLengkap }).nota, pembeli: { nama: "Umum", alamat: null, jenis_identitas: null, nomor_identitas: null } });
    expect(suratJalanUntukCetak(tanpa).alamatKirim).toBe("");
  });

  it("a two-store cart gives two documents, each under its own store and nota number, never a combined one", async () => {
    const notas = (await dua()).map(kontrak);
    expect(notas).toHaveLength(2);
    const dok = suratJalanUntukNota(notas);
    expect(dok).toHaveLength(2);
    for (const [i, d] of dok.entries()) {
      expect(d).toHaveLength(2);
      for (const l of d) {
        expect(l.kepala[0]).toBe(notas[i]!.toko.nama_nota);
        expect(l.info[0]!.nilai).toBe(notas[i]!.nomor);
        expect(l.baris).toHaveLength(1);
      }
    }
    expect(dok[0]![0]!.kepala[0]).not.toBe(dok[1]![0]!.kepala[0]);
  });
});
