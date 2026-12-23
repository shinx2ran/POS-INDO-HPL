// [rev 3.56] The till's own split, commission and payload (web/src/data/kembaran.ts and keranjang.ts) against the real database: a big unit
// filled from both stores (old stock first) gives the tukang his share of that unit's difference (5.3 step 14, satuan_asal_id). The rules
// of the field itself are in komisi-satuan-asal.test.ts. Every name here is invented.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { CV, KASIR, PEMILIK, PLG1, TOKO2, W0, aksi, aksiOk, isiUji } from "./isi-uji.ts";
import { isiStok } from "./jual-bantu.ts";
import { rapikanKembaran } from "../../web/src/data/kembaran.ts";
import { hitungKeranjang, jumlahKomisi, keranjangKosong, komisiKeranjang, muatanKeranjang, pecahKeranjang, tambahBaris } from "../../web/src/data/keranjang.ts";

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

/** One dus chosen at the till at Standar with the tukang as recipient, split, computed and sent as Kasir does. */
async function jual(kode: string, isi: number, harga: Harga, stokX: string) {
  const y = await buat(CV, `${kode}-Y`, isi, harga, "100");
  const x = await buat(TOKO2, `${kode}-X`, isi, harga, stokX, { kembaran_kode: `${kode}-Y` });
  const rows = [...x.baris, ...y.baris];
  const cari = (id: string) => (rows.find((r) => r.satuanJualId === id) ?? null) as never;
  const item = (b: { id: string; toko: string }, kembaranId: string | null) => ({ id: b.id, tokoId: b.toko, kembaranId, qtyPecahanBoleh: false, aktif: true });
  const sumber = { pasangan: () => [{ x: item(x, y.id), y: item(y, null) }], satuan: (id: string) => rows.filter((r) => r.barangId === id) as never, barisSatuan: cari };
  const awal = { ...keranjangKosong(randomUUID(), randomUUID()), baris: tambahBaris([], { barangId: x.id, satuanJualId: x.dus, tokoId: TOKO2, qty: "1" }),
    komisiUntuk: { id: PLG1, nama: "Tukang Uji", tingkat: { [CV]: "tukang" as const, [TOKO2]: "tukang" as const } } };
  const kr = rapikanKembaran(awal, sumber, { tingkat: () => "standar" }).keranjang;
  const bagian = pecahKeranjang(kr, cari, () => null);
  const pajak = (t: string) => ({ pajak: { pkp: t === CV, aturan_pembulatan: "urutan_coretax" as const, tarif_ppn_bp: 1200, dpp_pembilang: 11, dpp_penyebut: 12 },
    selisihPenuh: false, dasarPersen: 50, tarifBp: 500, kunci: "x" });
  const hasil = komisiKeranjang(kr, hitungKeranjang(kr, cari), bagian, cari, pajak, null);
  const j = await aksi(k, KASIR, CV, "simpan_keranjang", muatanKeranjang(kr, bagian, { mintaCetak: false, perangkat: null, komisi: jumlahKomisi(hasil) }), { waktu: W2 });
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  const nota = j.data.nota as J[];
  const di = (t: string) => nota.find((n) => n.toko_id === t)!;
  return { qty: kr.baris.map((b) => b.qty), total: di(TOKO2).total + di(CV).total, komisi: [di(TOKO2).komisi?.jumlah ?? 0, di(CV).komisi?.jumlah ?? 0] };
}

beforeAll(async () => {
  db = await isiUji("komisi_separuh_kasir");
  k = db.klien;
  await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: KASIR, peran: "kasir" }, o);
  await aksiOk(k, PEMILIK, TOKO2, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: PLG1, tingkat_harga: "tukang", tempo_boleh: false, limit_tempo: 0, lama_tempo_hari: null }, o);
  for (const t of [CV, TOKO2]) await aksiOk(k, KASIR, t, "buka_sesi_kas", { versi: 1, modal_awal: 100000 }, { waktu: "2027-02-03T01:00:00.000Z" });
});
afterAll(async () => { await db?.tutup(); });

it("1 dus at 1,150,000, 4 old pieces left: 4 x 5,000 = 20,000 in store 2 and 30,000 without its PPN = 27,027 in the CV", async () => {
  expect(await jual("KSK-A", 10, { pcs: [130000, 118000], dus: [1150000, 1100000] }, "4")).toEqual({ qty: ["4", "6"], total: 1150000, komisi: [20000, 27027] });
});

it("no Tukang price on the dus: nothing, although the piece price would give 47,027", async () => {
  expect(await jual("KSK-B", 10, { pcs: [130000, 110000], dus: [1150000, null] }, "4")).toEqual({ qty: ["4", "6"], total: 1150000, komisi: [0, 0] });
});

it("a price that does not divide: the till and the database round the base alike (1,000,002 / 12 = 83,333.5 -> 83,334)", async () => {
  // the buyer pays 1,150,000 / 12 = 95,833.33 -> 95,833 a piece: 5 x 12,499 = 62,495; 7 x 12,499 = 87,493, without its PPN 78,823
  expect(await jual("KSK-C", 12, { pcs: [130000, 118000], dus: [1150000, 1000002] }, "5")).toEqual({ qty: ["5", "7"], total: 12 * 95833, komisi: [62495, 78823] });
});
