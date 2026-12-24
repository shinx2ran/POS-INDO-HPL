// [rev 3.56] A big unit filled from both stores (old stock first) and sold at a negotiated price: the cashier types the price on the halves, and each
// half still names the unit it came from (satuan_asal_id). The till's own split, typed price, commission and payload (web/src/data/kembaran.ts and
// keranjang.ts) against the real database (5.3 step 14). The untouched split is in komisi-separuh-kasir.test.ts. Every name here is invented.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { CV, KASIR, PEMILIK, PLG1, TOKO2, W0, aksi, aksiOk, isiUji } from "./isi-uji.ts";
import { isiStok } from "./jual-bantu.ts";
import { ketikHarga, lepasAsalYatim, rapikanKembaran } from "../../web/src/data/kembaran.ts";
import { hitungKeranjang, jumlahKomisi, keranjangKosong, komisiKeranjang, muatanKeranjang, muatanNota, pecahKeranjang, tambahBaris } from "../../web/src/data/keranjang.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
type Harga = Record<"pcs" | "dus", [standar: number, tukang: number | null]>;
let db: DbUji;
let k: pg.Client;
const W2 = "2027-02-03T03:00:00.000Z";
const o = { waktu: W0 };

async function buat(toko: string, kode: string, isi: number, harga: Harga, stok: string, lain: J = {}) {
  const j = await aksiOk(k, PEMILIK, toko, "simpan_barang", { versi: 1, barang: { id: null, kode, nama: `Barang Uji ${kode}`, kategori: "Uji",
    satuan_dasar: "pcs", qty_pecahan_boleh: false, ...lain }, satuan: [{ satuan: "pcs", isi: "1" }, { satuan: "dus", isi: String(isi) }] }, o);
  const s = (n: string) => (j.data.satuan as J[]).find((x) => x.satuan === n)!.id as string;
  const b = { id: j.data.barang.id as string, pcs: s("pcs"), dus: s("dus"), toko };
  await aksiOk(k, PEMILIK, toko, "ubah_harga", { versi: 1, harga: (["pcs", "dus"] as const).flatMap((u) => [
    { satuan_jual_id: b[u], tingkat: "standar", harga: harga[u][0] }, ...(harga[u][1] === null ? [] : [{ satuan_jual_id: b[u], tingkat: "tukang", harga: harga[u][1] }])]) }, o);
  await isiStok(k, toko, b.id, stok, 80000);
  // the rows of the till's catalogue (KatalogKasir)
  const baris = (u: "pcs" | "dus"): J => ({ tokoId: toko, barangId: b.id, satuanJualId: b[u], kode, satuan: u, isi: u === "pcs" ? "1" : String(isi), aktif: true,
    hargaStandar: harga[u][0], hargaTukang: harga[u][1], hargaLangganan: null, stokDasar: stok, qtyPecahanBoleh: false });
  return { ...b, baris: [baris("pcs"), baris("dus")] };
}

/** One dus chosen at the till at Standar with the tukang as recipient, split 4 + 6. */
async function belahDus(kode: string) {
  const harga: Harga = { pcs: [130000, 118000], dus: [1150000, 1100000] };
  const y = await buat(CV, `${kode}-Y`, 10, harga, "100");
  const x = await buat(TOKO2, `${kode}-X`, 10, harga, "4", { kembaran_kode: `${kode}-Y` });
  const rows = [...x.baris, ...y.baris];
  const cari = (id: string) => (rows.find((r) => r.satuanJualId === id) ?? null) as never;
  const item = (b: { id: string; toko: string }, kembaranId: string | null) => ({ id: b.id, tokoId: b.toko, kembaranId, qtyPecahanBoleh: false, aktif: true });
  const sumber = { pasangan: () => [{ x: item(x, y.id), y: item(y, null) }], satuan: (id: string) => rows.filter((r) => r.barangId === id) as never, barisSatuan: cari };
  const awal = { ...keranjangKosong(randomUUID(), randomUUID()), baris: tambahBaris([], { barangId: x.id, satuanJualId: x.dus, tokoId: TOKO2, qty: "1" }),
    komisiUntuk: { id: PLG1, nama: "Tukang Uji", tingkat: { [CV]: "tukang" as const, [TOKO2]: "tukang" as const } } };
  const belah = rapikanKembaran(awal, sumber, { tingkat: () => "standar" }).keranjang;
  const pajak = (t: string) => ({ pajak: { pkp: t === CV, aturan_pembulatan: "urutan_coretax" as const, tarif_ppn_bp: 1200, dpp_pembilang: 11, dpp_penyebut: 12 },
    selisihPenuh: false, dasarPersen: 50, tarifBp: 500, kunci: "x" });
  return { x, y, cari, sumber, belah, pajak };
}

/** The dus split 4 + 6, then the prices typed on the halves (null: left alone), saved as a two-store cart. */
async function jual(kode: string, ketik: { x: number | null; y: number | null }) {
  const { x, y, cari, sumber, belah, pajak } = await belahDus(kode);
  const diketik = { ...belah, baris: belah.baris.map((b) => { const n = b.barangId === x.id ? ketik.x : ketik.y; return n === null ? b : ketikHarga(b, n); }) };
  // whatever is added to the cart next, the pairs are made right again
  const kr = rapikanKembaran(diketik, sumber, { tingkat: () => "standar" }).keranjang;
  const bagian = pecahKeranjang(kr, cari, () => null);
  const hasil = komisiKeranjang(kr, hitungKeranjang(kr, cari), bagian, cari, pajak, null);
  const muatan = muatanKeranjang(kr, bagian, { mintaCetak: false, perangkat: null, komisi: jumlahKomisi(hasil) });
  const j = await aksi(k, KASIR, CV, "simpan_keranjang", muatan, { waktu: W2 });
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  const nota = async (t: string) => (await k.query("SELECT total::int, komisi_jumlah::int AS komisi FROM nota WHERE id = $1", [(j.data.nota as J[]).find((n) => n.toko_id === t)!.id])).rows[0];
  const asal = (muatan.bagian as J[]).flatMap((b) => (b.baris as J[]).map((r) => [r.qty, r.harga_manual.harga, r.satuan_asal_id === x.dus ? "dus X" : r.satuan_asal_id === y.dus ? "dus Y" : null]));
  return { asal: asal.sort((p, q) => Number(p[0]) - Number(q[0])), toko2: await nota(TOKO2), cv: await nota(CV) };
}

beforeAll(async () => {
  db = await isiUji("komisi_harga_ketik");
  k = db.klien;
  await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: KASIR, peran: "kasir" }, o);
  await aksiOk(k, PEMILIK, TOKO2, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: PLG1, tingkat_harga: "tukang", tempo_boleh: false, limit_tempo: 0, lama_tempo_hari: null }, o);
  for (const t of [CV, TOKO2]) await aksiOk(k, KASIR, t, "buka_sesi_kas", { versi: 1, modal_awal: 100000 }, { waktu: "2027-02-03T01:00:00.000Z" });
});
afterAll(async () => { await db?.tutup(); });

it("a dus negotiated at 1,140,000 (114,000 typed on each half): 4 x 4,000 = 16,000 in store 2 and 24,000 without its PPN = 21,622 in the CV", async () => {
  expect(await jual("KHK-A", { x: 114000, y: 114000 })).toEqual({ asal: [["4", 114000, "dus X"], ["6", 114000, "dus Y"]],
    toko2: { total: 456000, komisi: 16000 }, cv: { total: 684000, komisi: 21622 } });
});

it("a price typed on the CV half only: the other half keeps 115,000 and its dus: 4 x 5,000 = 20,000 and 21,622", async () => {
  expect(await jual("KHK-B", { x: null, y: 114000 })).toEqual({ asal: [["4", 115000, "dus X"], ["6", 114000, "dus Y"]],
    toko2: { total: 460000, komisi: 20000 }, cv: { total: 684000, komisi: 21622 } });
});

for (const [nama, kode, dulu] of [["the CV half removed, then 130,000 typed", "KHK-C", "hapus"], ["130,000 typed, then the CV half removed", "KHK-D", "ketik"]] as const) {
  it(`${nama}: the 4 old pieces are loose pieces, 4 x (130,000 - 118,000) = 48,000 and no origin unit`, async () => {
    const { x, cari, sumber, belah, pajak } = await belahDus(kode);
    // the till reads its cart through lepasAsalYatim after every edit (web/src/hal/Kasir.tsx)
    const hapus = (c: typeof belah) => lepasAsalYatim({ ...c, baris: c.baris.filter((b) => b.barangId === x.id) }, sumber);
    const ketik = (c: typeof belah) => lepasAsalYatim({ ...c, baris: c.baris.map((b) => (b.barangId === x.id ? ketikHarga(b, 130000) : b)) }, sumber);
    const kr = dulu === "hapus" ? ketik(hapus(belah)) : hapus(ketik(belah));
    const h = hitungKeranjang(kr, cari);
    const m = muatanNota(kr, h, { mintaCetak: false, perangkat: null, komisi: jumlahKomisi(komisiKeranjang(kr, h, [], cari, pajak, null))[TOKO2] ?? null });
    expect(m.baris).toEqual([{ barang_id: x.id, satuan_jual_id: x.pcs, qty: "4", harga_manual: { harga: 130000 } }]);
    const j = await aksi(k, KASIR, TOKO2, "simpan_nota", m as J, { waktu: W2 });
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    expect((await k.query("SELECT total::int, komisi_jumlah::int AS komisi FROM nota WHERE id = $1", [j.data.nota.id])).rows[0]).toEqual({ total: 520000, komisi: 48000 });
  });
}
