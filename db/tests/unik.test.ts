// The 52 unique indexes of 2.3 ([rev 3.53] mutasi_uang_bayar_komisi_dibayar_uidx; [rev 3.28] barang_kembaran_uidx; [rev 3.45] the two of 8.6 (5); [rev 3.49] mutasi_uang_pindah_tempat_uidx and mutasi_uang_membalik_uidx; [rev 3.50] the four of the PO tables; [rev 3.51] the two of the payroll and mutasi_uang_slip_dibayar_uidx; [rev 3.52] proyek_tukang_nama_uidx) (indexName of the @unique types in schema.gql, created by SQL Connect;
// periksa_aturan checks they exist; rev 3.4 dropped pelanggan_nama_toqoo_kunci_uidx with its column). For each, a row that passes every row rule but repeats the key of
// a world row is refused 23505 naming that index. Runs inside pos.rutin, rolled back.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BARIS, type Baris, type Langkah, bangunDunia, dalamCoba, galat, id, sisip } from "./dunia.ts";
import { type DbUji, siapkanDbUji } from "./hitung-bantu.ts";

const BARU = id(700);
const K = (n: number) => id(710 + n);
// [index, world row copied, changes (the copy always gets a new id when the table has one), rows inserted first]
const KASUS: [string, string, Baris, Langkah[]?][] = [
  ["barang_kembaran_uidx", "B5", { kode: "BRG-4-Q", kode_kunci: "brg-4-q" }], // [rev 3.28] one twin per item (decision 300)
  ["barang_kode_kunci_uidx", "B1", {}],
  ["baris_hitung_tautan_no_uidx", "BH1", {}],
  ["baris_nota_nota_no_uidx", "BN1", {}],
  ["baris_pembagian_ongkir_uidx", "BO1", {}],
  ["baris_pembelian_lapisan_uidx", "BP1", { no_baris: 2 }],
  ["baris_pembelian_pembelian_no_uidx", "BP1", { lapisan_stok_id: K(1) },
    [{ nama: "L9", tabel: "lapisan_stok", baris: { ...BARIS.L2.baris, id: K(1), qty_sisa: 10 } }]],
  ["baris_pesanan_pembelian_po_urutan_uidx", "BPS1", {}], // [rev 3.50] one line per PO and urutan
  ["batch_saldo_awal_toko_jenis_nomor_uidx", "BS", {}],
  ["harga_satuan_tingkat_dibuat_uidx", "H1", {}],
  ["hasil_opname_opname_barang_uidx", "HO1", {}],
  ["kategori_biaya_toko_nama_uidx", "KB1", { nama: "listrik air" }],
  ["kejadian_nota_nota_akhir_uidx", "KN1", { jenis: "dibatalkan", nota_pengganti_id: null, alasan: "Batal" }],
  ["kejadian_opname_akhir_uidx", "KO2", { jenis: "dibatalkan", alasan: "Ulang" }],
  ["kejadian_po_akhir_uidx", "KPS2", { jenis: "ditolak", catatan: null }], // [rev 3.50] a PO ends once (decision 352)
  ["kejadian_po_po_jenis_uidx", "KPS1", {}], // [rev 3.50] one row of each kind per PO: approved once
  ["keputusan_ppn_masukan_membalik_uidx", "KP2", {}],
  ["mutasi_stok_membalik_uidx", "MS4", {}],
  ["mutasi_uang_membalik_uidx", "MU18", {}], // [rev 3.49] one cancellation per expense (decision 345)
  ["mutasi_uang_slip_dibayar_uidx", "MU19", {}], // [rev 3.51] one payment per pay slip (decision 378)
  ["mutasi_uang_bayar_komisi_dibayar_uidx", "MU22", {}], // [rev 3.53] one money row per commission payment (decision 389)
  ["mutasi_uang_pindah_tempat_uidx", "MU15", {}], // [rev 3.49] one row per transfer and place (decision 339)
  ["nota_mengganti_nota_uidx", "N2", { nomor: "CV-0105-001-H", kunci_perangkat: K(2) }],
  ["nota_toko_keranjang_uidx", "N1", { nomor_urut: 3, nomor: "CV-0105-003", kunci_perangkat: K(3), keranjang_id: K(4) },
    [{ nama: "N5", tabel: "nota", baris: { ...BARIS.N1.baris, id: K(5), nomor_urut: 2, nomor: "CV-0105-002", kunci_perangkat: K(6), keranjang_id: K(4) } }]],
  ["nota_toko_kunci_uidx", "N1", { nomor_urut: 2, nomor: "CV-0105-002" }],
  ["nota_toko_nomor_uidx", "N1", { nomor_urut: 2, kunci_perangkat: K(2) }],
  ["nota_toko_tanggal_urut_uidx", "N1", { nomor: "CV-0105-002", kunci_perangkat: K(2) }],
  ["pelanggan_kode_kunci_uidx", "C2", { kode: "Plg-2" }],
  ["pembagian_ongkir_membalik_uidx", "POR", { kunci_perangkat: K(2) }],
  ["pembagian_ongkir_toko_kunci_uidx", "PO1", { nomor_tagihan: "ONG-009" }],
  ["pembayaran_supplier_membalik_uidx", "PSUR", {}],
  ["pembelian_membalik_uidx", "PBLR", { kunci_perangkat: K(2) }],
  ["pembelian_mengganti_uidx", "PBL3", { kunci_perangkat: K(2) }],
  ["pembelian_toko_kunci_uidx", "PBL1", { nomor_nota: "INV-009", nomor_nota_kunci: "inv-009" }],
  ["pengaturan_pajak_toko_berlaku_dibuat_uidx", "P1", {}],
  ["pesanan_pembelian_toko_nomor_uidx", "PSN1", {}], // [rev 3.50] a PO number once per store
  ["penyelesaian_stok_membalik_uidx", "PS2", {}],
  ["permintaan_aksi_kunci_tetap_uidx", "PQ1", {}],
  ["permintaan_persetujuan_pakai_uidx", "PPD", {}],
  ["permintaan_persetujuan_putusan_uidx", "PPP", {}],
  ["piutang_awal_toko_nomor_asal_uidx", "PA1", {}],
  ["posisi_awal_lain_saldo_no_uidx", "PL1", {}], // [rev 3.45]
  ["saldo_awal_neraca_toko_versi_uidx", "SN1", {}], // [rev 3.45]
  ["proyek_tukang_nama_uidx", "PRY1", { nama: "rumah uji satu" }], // [rev 3.52] one name per tukang (decision 385)
  ["satuan_jual_barang_satuan_uidx", "SJ2", {}],
  ["sesi_kas_toko_terbuka_uidx", "SK1", {}],
  ["slip_gaji_batal_slip_uidx", "SLB1", {}], // [rev 3.51] a slip is cancelled once (decision 375)
  ["slip_gaji_toko_nomor_uidx", "SLG1", { karyawan_id: BARIS.KRY3.baris.id }], // [rev 3.51] a slip number once per store; KRY3 has no slip
  ["supplier_nama_kunci_uidx", "S1", { nama: "SUPPLIER UJI" }],
  ["tautan_hitung_kode_hash_uidx", "TH1", {}],
  ["toko_awalan_nota_uidx", "T1", { kode: "CV2" }],
  ["toko_kode_uidx", "T1", { awalan_nota: "CW" }],
];

let db: DbUji;
beforeAll(async () => {
  db = await siapkanDbUji("unik");
  await bangunDunia(db.klien);
});
afterAll(async () => {
  await db?.tutup();
});

it("the database has exactly these 52 unique indexes (besides primary keys), each UNIQUE", async () => {
  const r = await db.klien.query(`SELECT c.relname FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
    WHERE c.relnamespace = 'public'::regnamespace AND i.indisunique AND NOT i.indisprimary ORDER BY 1`);
  expect(r.rows.map((x) => x.relname)).toEqual(KASUS.map(([n]) => n).sort());
  expect(new Set(KASUS.map(([n]) => n)).size).toBe(52);
});

describe("a repeated key is refused 23505 by its index", () => {
  it.each(KASUS)("%s (copy of %s)", async (indeks, dari, ubah, sebelum = []) => {
    const { tabel, baris } = BARIS[dari];
    const salinan = { ...baris, ...("id" in baris ? { id: BARU } : {}), ...ubah };
    const hasil = await dalamCoba(db.klien, () => galat(async () => {
      for (const l of sebelum) if ("nama" in l) await sisip(db.klien, l.tabel, l.baris);
      try {
        await sisip(db.klien, tabel, salinan);
      } catch (e) {
        const g = e as { code?: string; constraint?: string; message: string };
        throw Object.assign(new Error(`${g.constraint ?? "-"} ${g.message}`), { code: g.code });
      }
    }));
    expect(hasil).toMatch(new RegExp(`^23505:${indeks} `));
  });
  it("the same copy with the key changed is accepted (the row rules pass, so the index is what refuses)", async () => {
    const { baris } = BARIS.N1;
    const hasil = await dalamCoba(db.klien, () =>
      galat(() => sisip(db.klien, "nota", { ...baris, id: BARU, nomor_urut: 2, nomor: "CV-0105-002", kunci_perangkat: K(9) })));
    expect(hasil).toBe("OK");
  });
});
