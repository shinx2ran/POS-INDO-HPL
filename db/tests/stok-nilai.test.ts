// Seeded random sequences of purchases, sales (also below zero), late freight bills and reversals of each
// (spec 4.7, 4.6, 10.2 stok-nilai.test.ts), each on its own item, checking after every step:
//   I1 HPP + the stock ledger = the cost brought in by the live documents (Σ pembelian.nilai_stok of the item's
//      purchases and their reversal rows, Σ qty × ongkir_satuan of the live freight lines), to the rupiah;
//   I2 the stock ledger (Σ mutasi_stok.nilai + Σ penyelesaian_stok.nilai_stok) equals the layers' value when no
//      sale is open below zero, and is below it while one is;
//   I3 Σ layers' qty_sisa - Σ open below-zero qty = Σ mutasi_stok.qty; no layer below 0;
//   I4 no stock, live outgoing movement or settlement balance on a reversed purchase's layer.
// mulberry32(20261207) makes every run the same sequence; a failure names its sequence and step.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { acakInt, mulberry32 } from "../../packages/hitung/test/acak.ts";
import { SUP, barangBaru, beli, muatanBeli, nilaiBarang, nomorBaru, o1, setuju, siapkanBeli } from "./beli-bantu.ts";
import type { DbUji } from "./hitung-bantu.ts";
import { CV, KASIR, PEMILIK, aksi, aksiOk, isiUji } from "./isi-uji.ts";
import { simpanNota } from "./jual-bantu.ts";

let db: DbUji;
let k: pg.Client;
// [Builder decision] 12 sequences × 40 steps (about 1,500 actions) keep the file near ten seconds; the seed and the
// step mix are fixed, so the same sequence runs everywhere.
const URUTAN = 12;
const LANGKAH = 40;

beforeAll(async () => {
  db = await isiUji("stok_nilai");
  k = db.klien;
  await siapkanBeli(k);
  await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 0 }, o1);
});
afterAll(async () => {
  await db?.tutup();
});

interface Beli { id: string; nilai: number; baris: string; qty: number; hidup: boolean }
interface Ongkir { id: string; nilai: number; hidup: boolean; pembelian: string }

async function periksa(barang: string, belian: Beli[], ongkir: Ongkir[], tanda: string): Promise<void> {
  const n = await nilaiBarang(k, barang);
  const r = await k.query(`SELECT
      coalesce((SELECT sum(b.nilai_stok) FROM pembelian b WHERE b.id = ANY ($2) OR b.membalik_pembelian_id = ANY ($2)), 0)::bigint AS beli,
      coalesce((SELECT sum(bo.ongkir_satuan * bp.qty_dasar) FROM baris_pembagian_ongkir bo JOIN baris_pembelian bp ON bp.id = bo.baris_pembelian_id
                 WHERE bo.pembagian_ongkir_id = ANY ($3) AND bp.barang_id = $1), 0)::bigint AS ongkir,
      coalesce((SELECT sum(qty) FROM mutasi_stok WHERE barang_id = $1), 0)::numeric(14,3)::text AS buku_qty,
      (SELECT count(*) FROM lapisan_stok WHERE barang_id = $1 AND qty_sisa < 0)::int AS minus,
      (SELECT count(*) FROM lapisan_stok l WHERE l.barang_id = $1 AND _lapisan_dibalik(l.id) AND l.qty_sisa <> 0)::int AS dibalik_stok,
      (SELECT count(*) FROM mutasi_stok m WHERE m.barang_id = $1 AND m.qty < 0 AND m.jenis <> 'balik_pembelian' AND _lapisan_dibalik(m.lapisan_stok_id)
         AND NOT EXISTS (SELECT 1 FROM mutasi_stok x WHERE x.membalik_mutasi_id = m.id))::int AS dibalik_keluar,
      (SELECT count(*) FROM (SELECT p.lapisan_stok_id FROM penyelesaian_stok p WHERE p.barang_id = $1 AND p.jenis IN ('stok_minus', 'balik_stok_minus')
         AND _lapisan_dibalik(p.lapisan_stok_id) GROUP BY p.lapisan_stok_id HAVING sum(p.qty) <> 0) x)::int AS dibalik_selesai`,
    [barang, belian.map((b) => b.id), ongkir.filter((o) => o.hidup).map((o) => o.id)]);
  const x = r.rows[0];
  expect(n.hpp + n.buku, `${tanda} I1`).toBe(Number(x.beli) + Number(x.ongkir));
  if (Number(n.terbuka) === 0) expect(n.buku, `${tanda} I2`).toBe(n.stok);
  else expect(n.buku, `${tanda} I2 terbuka`).toBeLessThanOrEqual(n.stok);
  expect((Number(n.qty) - Number(n.terbuka)).toFixed(3), `${tanda} I3`).toBe(Number(x.buku_qty).toFixed(3));
  expect([x.minus, x.dibalik_stok, x.dibalik_keluar, x.dibalik_selesai], `${tanda} I3/I4`).toEqual([0, 0, 0, 0]);
}

describe("seeded sequences (mulberry32 20261207)", () => {
  it(`${URUTAN} sequences of ${LANGKAH} steps keep I1-I4 after every step`, async () => {
    const rng = mulberry32(20261207);
    const hitung: Record<string, number> = {};
    for (let u = 1; u <= URUTAN; u++) {
      const b = await barangBaru(k, CV, { harga: 400_000, volume: "0.05" });
      const belian: Beli[] = [];
      const ongkir: Ongkir[] = [];
      const nota: string[] = [];
      for (let l = 1; l <= LANGKAH; l++) {
        const tanda = `urutan ${u} langkah ${l}`;
        const p = rng();
        let jenis: string;
        if (p < 0.32 || belian.length === 0) {
          jenis = "beli";
          const qty = acakInt(rng, 1, 12);
          const harga = acakInt(rng, 1, 400) * 250 + acakInt(rng, 0, 3);
          const j = await beli(k, PEMILIK, CV, muatanBeli(SUP.non, b.id, b.sj, String(qty), harga));
          expect(j.ok, `${tanda} beli ${j.kode}`).toBe(true);
          belian.push({ id: j.data.pembelian.id, nilai: j.data.pembelian.nilai_stok, baris: j.data.pembelian.baris[0].id, qty, hidup: true });
        } else if (p < 0.62) {
          jenis = "jual";
          const j = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: b.id, satuan_jual_id: b.sj, qty: String(acakInt(rng, 1, 9)) }] }, o1);
          expect(j.ok, `${tanda} jual ${j.kode}`).toBe(true);
          nota.push(j.data.nota.id);
        } else if (p < 0.72 && nota.length > 0) {
          jenis = "batal_nota";
          const id = nota.splice(acakInt(rng, 0, nota.length - 1), 1)[0]!;
          const m = await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "batalkan", nota_id: id, alasan: "Uji", rincian: {} }, o1);
          const pid = m.data.permintaan_persetujuan.id;
          await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir" }, o1);
          await aksiOk(k, KASIR, CV, "batalkan_nota", { versi: 1, nota_id: id, alasan: "Uji batal", persetujuan_id: pid,
            pengembalian: { metode: "tunai" } }, o1);
        } else if (p < 0.86) {
          jenis = "ongkir";
          const hidup = belian.filter((x) => x.hidup);
          if (hidup.length === 0) continue;
          const t = hidup[acakInt(rng, 0, hidup.length - 1)]!;
          const j = await aksi(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: SUP.eks, nomor_tagihan: nomorBaru("SN"),
            tanggal_tagihan: "2027-01-05", jumlah: acakInt(rng, 1, 60_000), cara_bayar: "tempo", metode: rng() < 0.5 ? "qty" : "volume",
            baris_pembelian_id: [t.baris] }, o1);
          expect(j.ok, `${tanda} ongkir ${j.kode}`).toBe(true);
          ongkir.push({ id: j.data.pembagian_ongkir.id, nilai: j.data.pembagian_ongkir.nilai_dibagi, hidup: true, pembelian: t.id });
        } else if (p < 0.93 && ongkir.some((o) => o.hidup)) {
          jenis = "batal_ongkir";
          const hidup = ongkir.filter((o) => o.hidup);
          const o = hidup[acakInt(rng, 0, hidup.length - 1)]!;
          const s = await setuju(k, PEMILIK, CV, "batalkan_pembagian_ongkir", {}, o.id);
          await aksiOk(k, PEMILIK, CV, "batalkan_pembagian_ongkir", { versi: 1, pembagian_ongkir_id: o.id, alasan: "Uji", persetujuan_id: s }, o1);
          o.hidup = false;
        } else {
          jenis = "batal_beli";
          // a purchase with a live freight bill answers PEMBELIAN_ADA_ONGKIR: pick one without
          const boleh = belian.filter((x) => x.hidup && !ongkir.some((o) => o.hidup && o.pembelian === x.id));
          if (boleh.length === 0) continue;
          const t = boleh[acakInt(rng, 0, boleh.length - 1)]!;
          const s = await setuju(k, PEMILIK, CV, "batalkan_pembelian", {}, t.id);
          const j = await aksi(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: t.id, alasan: "Uji", persetujuan_id: s }, o1);
          expect(j.ok, `${tanda} batal_beli ${j.kode} ${JSON.stringify(j.rincian)}`).toBe(true);
          t.hidup = false;
        }
        hitung[jenis] = (hitung[jenis] ?? 0) + 1;
        await periksa(b.id, belian, ongkir, `${tanda} (${jenis})`);
      }
    }
    // every kind of step ran
    for (const j of ["beli", "jual", "batal_nota", "ongkir", "batal_ongkir", "batal_beli"]) expect(hitung[j] ?? 0, j).toBeGreaterThan(0);
  }, 120_000);
});
