// The guard trigger on all 50 tables (spec 2.1 rule 9, 2.2, 2.5; 0030_penjaga.sql), as the owner role
// (pos_pemilik_uji) and as the writer role (pos_penulis_uji, standing in for firebasewriter_posdb_public):
//   * outside a routine (pos.rutin empty) every INSERT/UPDATE is refused TULIS_LANGSUNG_DITOLAK, except
//     the request slip permintaan_aksi (bebas_tambah);
//   * UPDATE of an append-only table (29, plus permintaan_aksi) is refused HANYA_TAMBAH, inside a routine too;
//   * DELETE is refused HAPUS_DITOLAK everywhere, also when it comes from an FK cascade;
//   * TRUNCATE is refused TRUNCATE_DITOLAK (the writer has no TRUNCATE right at all: 42501);
//   * on the 23 mutable tables a routine may change only the listed columns (KOLOM_TIDAK_BOLEH_DIUBAH).
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BARIS, type Baris, DUNIA, HEX, T1, U1, W2, bangunDunia, dalamCoba, galat, id, kunciDari, perbarui, sisip } from "./dunia.ts";
import { type DbUji, PERAN_PENULIS_UJI, siapkanDbUji } from "./hitung-bantu.ts";

/** INSERT INTO permintaan_aksi as a client would (no pos.sisip_internal, unlike dunia.ts sisip). */
const sisipMentah = (k: pg.Client, b: Record<string, unknown>) =>
  k.query("INSERT INTO permintaan_aksi SELECT * FROM jsonb_populate_record(NULL::permintaan_aksi, $1::jsonb)", [JSON.stringify(b)]);

const TAMBAH = [
  "pengaturan_pajak", "harga", "piutang_awal", "nota", "baris_nota", "pembayaran", "kejadian_nota", "mutasi_stok",
  "mutasi_uang", "permintaan_persetujuan", "log_audit", "daftar_galat", "batch_saldo_awal", "pembelian", "baris_pembelian",
  "faktur_masukan", "pembagian_ongkir", "baris_pembagian_ongkir", "penyelesaian_stok", "pembayaran_supplier",
  "alokasi_utang_supplier", "stok_opname", "kejadian_opname", "baris_hitung", "hasil_opname", "kategori_mutasi_uang",
  "keputusan_ppn_masukan", "saldo_awal_neraca", "posisi_awal_lain", // rev 3.45
  "cek_faktur_masukan", // rev 3.48
  "pindah_uang", // rev 3.49
  "pesanan_pembelian", "baris_pesanan_pembelian", "kejadian_po", // rev 3.50
  "slip_gaji", "slip_gaji_batal", // rev 3.51
  "bayar_komisi", // rev 3.53
];
// mutable tables: [world row, a change of listed columns, a change touching an unlisted column, that column]
const UBAH: [string, Baris, Baris, string][] = [
  ["T1", { nama: "Toko Uji Baru", batas_diskon_bebas_persen: 5, ongkir_cepat: 25000 }, { kode: "CX" }, "kode"],
  ["U1", { nama: "Kasir Baru" }, { dibuat_pada: W2 }, "dibuat_pada"],
  ["KT1", { peran: "kasir_senior" }, { dibuat_pada: W2 }, "dibuat_pada"],
  ["RP1", { salah_berturut: 1, terkunci_sampai: W2 }, { pengguna_uid: "uid-lain" }, "pengguna_uid"],
  ["PN1", { nomor_terakhir: 2 }, { nomor_terakhir: 2, tanggal: "2027-01-06" }, "tanggal"],
  ["B1", { nama: "Barang Baru", qty_pecahan_boleh: true }, { kode: "BRG-1X", kode_kunci: "brg-1x" }, "kode"],
  ["BT1", { nama_toqoo: "Nama lain" }, { dibuat_pada: W2 }, "dibuat_pada"],
  ["SJ2", { isi: 12 }, { satuan: "pak" }, "satuan"],
  ["C2", { nama: "Tukang Baru" }, { kode: "PLG-2X", kode_kunci: "plg-2x" }, "kode"],
  ["SP1", { limit_tempo: 1 }, { dibuat_pada: W2 }, "dibuat_pada"],
  ["L1", { qty_sisa: 3 }, { biaya_satuan: 9000 }, "biaya_satuan"],
  ["SK1", { toko_terbuka: null, ditutup_oleh: U1, ditutup_pada: W2, uang_seharusnya: 1, uang_dihitung: 1, selisih: 0 },
    { modal_awal: 1 }, "modal_awal"],
  ["NT1", { status: "dibuang", selesai_pada: W2, selesai_oleh: U1 }, { nama_tahan: "Lain" }, "nama_tahan"],
  ["AC1", { status: "dibatalkan" }, { salinan: 2 }, "salinan"],
  ["S1", { telepon: "022" }, { dibuat_pada: W2 }, "dibuat_pada"],
  ["SS1", { tempo_hari: 14 }, { dibuat_pada: W2 }, "dibuat_pada"],
  ["TH1", { dibuka_pada: W2, perangkat_hash: HEX("f") }, { nama_penghitung: "Lain" }, "nama_penghitung"],
  ["KB1", { urutan: 5 }, { dibuat_pada: W2 }, "dibuat_pada"],
  ["AT1", { nama: "Mobil Uji Lama", harga_perolehan: 150000000 }, { dibuat_oleh: "uid-lain" }, "dibuat_oleh"], // rev 3.45
  ["PJ1", { catatan: "Catatan uji", lunas: false }, { dibuat_oleh: "uid-lain" }, "dibuat_oleh"], // rev 3.45
  ["KRY1", { nama: "Karyawan Uji Baru", gaji_pokok: 2600000, aktif: false }, { dibuat_oleh: "uid-lain" }, "dibuat_oleh"], // rev 3.51
  ["KU1", { urut: 2 }, { urut: 2, kunci: 2 }, "kunci"], // rev 3.56
  ["PRY1", { nama: "Rumah Uji Dua", nama_kunci: "rumah uji dua", aktif: false }, { dibuat_oleh: "uid-lain" }, "dibuat_oleh"], // rev 3.52
];

// The "Mutable" lists of spec 2.3 (rev 3.4), typed here from the spec text, not from 0030: _daftar_penjaga()
// must give exactly these (2.5), so a column wrongly added to or dropped from a list fails here.
const MUTABLE: Record<string, string[]> = {
  toko: ["nama", "nama_nota", "npwp", "alamat", "telepon", "rekening_bank", "merek_cetak", "pesan_nota", "awalan_nota", "mulai_jual", "modal_awal_default",
    "batas_persetujuan_senior", "batas_kas_keluar_bebas", "batas_diskon_bebas", "batas_diskon_bebas_persen",
    "batas_ongkir_bebas", "ongkir_cepat", "stok_minus", "salinan_cetak", "kunci_layar_menit", "bayar_campur_boleh",
    "transfer_aktif", "tempo_aktif", "laporan_pemilik_saja", "pembelian_oleh_senior", "admin_penuh", "aktif", "diubah_pada", "diubah_oleh"],
  pengguna: ["nama", "aktif", "diubah_pada"],
  keanggotaan_toko: ["peran", "aktif", "diubah_pada", "diubah_oleh"],
  rahasia_pengguna: ["pin_hash", "salah_berturut", "terkunci_sampai", "diubah_pada"],
  kunci_urut: ["urut"], // [rev 3.56] 2.3.57
  penghitung_nota: ["nomor_terakhir", "diubah_pada"],
  barang: ["nama", "kategori", "merek", "satuan_dasar", "tebal_mm", "ukuran_lembar", "volume_m3", "stok_minimum", "supplier_utama_id",
    "supplier_utama_tertunda", "kode_barang_djp", "qty_pecahan_boleh", "aktif", "diubah_pada", "diubah_oleh", "kembaran_id"],
  barang_toqoo: ["kode_toqoo", "nama_toqoo", "barang_id", "diubah_pada", "diubah_oleh"],
  satuan_jual: ["isi", "kode_satuan_djp", "urutan", "aktif", "diubah_pada", "diubah_oleh"],
  pelanggan: ["nama", "telepon", "alamat", "jenis", "orang_badan", "jenis_identitas", "nomor_identitas", "jenis_nota_biasa",
    "terima_komisi", "rekening_komisi", "status_ptkp", "catatan_kasir", "aktif", "diubah_pada", "diubah_oleh"],
  syarat_pelanggan_toko: ["tingkat_harga", "tempo_boleh", "limit_tempo", "lama_tempo_hari", "diubah_pada", "diubah_oleh"],
  nota_ditahan: ["status", "selesai_pada", "selesai_oleh"],
  lapisan_stok: ["qty_sisa", "biaya_tambahan"],
  sesi_kas: ["toko_terbuka", "ditutup_oleh", "ditutup_pada", "uang_seharusnya", "uang_dihitung", "selisih", "catatan_tutup", "tutup_otomatis"],
  antrian_cetak: ["status", "dicetak_pada", "dicetak_oleh"],
  supplier: ["nama", "nama_kunci", "npwp", "pkp", "alamat", "telepon", "tempo_hari", "harga_termasuk_ppn", "ekspedisi", "catatan",
    "aktif", "diubah_pada", "diubah_oleh"],
  syarat_supplier_toko: ["tempo_hari", "catatan", "diubah_pada", "diubah_oleh"],
  tautan_hitung: ["perangkat_hash", "dibuka_pada", "dipakai_pada", "perangkat_kirim_hash", "ditarik_pada", "ditarik_oleh"],
  kategori_biaya: ["nama", "nama_kunci", "urutan", "aktif", "diubah_pada", "diubah_oleh"],
  // [rev 3.45] 8.6 (2), (4)
  aset_tetap: ["nama", "tanggal_perolehan", "harga_perolehan", "kelompok_fiskal", "umur_komersial_bulan", "metode_fiskal",
    "akumulasi_komersial_awal", "akumulasi_fiskal_awal", "tanggal_dilepas", "harga_jual", "diubah_pada", "diubah_oleh"],
  pinjaman: ["pemberi", "tanggal", "saldo_awal", "catatan", "lunas", "diubah_pada", "diubah_oleh"],
  // [rev 3.51] 2.3.52 (decision 373): the store never changes
  karyawan: ["nama", "jabatan", "tanggal_masuk", "gaji_pokok", "uang_hadir_per_hari", "aktif", "catatan", "diubah_pada", "diubah_oleh"],
  // [rev 3.52] 2.3.55 (decision 385): the tukang never changes
  proyek: ["nama", "nama_kunci", "pemilik_rumah", "alamat", "catatan", "aktif", "diubah_pada", "diubah_oleh"],
};

/** The first world row of each table. */
const WAKIL: Record<string, string> = {};
for (const l of DUNIA) if ("nama" in l && !WAKIL[l.tabel]) WAKIL[l.tabel] = l.nama;
const SEMUA = Object.keys(WAKIL).sort();

let db: DbUji;
let penulis: pg.Client;
beforeAll(async () => {
  db = await siapkanDbUji("penjaga");
  await bangunDunia(db.klien);
  penulis = await db.bukaSebagai(PERAN_PENULIS_UJI);
});
afterAll(async () => {
  await db?.tutup();
});

const PERAN = [["pemilik", () => db.klien], ["penulis", () => penulis]] as const;
const kodeGuard = (kode: string, tabel: string) => `PT422:${kode}: ${tabel}`;

/** An UPDATE that sets one non-key column of the row to its own value. */
function setSama(tabel: string, baris: Baris): Baris {
  const kolom = Object.keys(baris).find((c) => !kunciDari(tabel).includes(c));
  if (!kolom) throw new Error(tabel);
  return { [kolom]: baris[kolom] };
}
async function hapus(klien: pg.Client, tabel: string, baris: Baris): Promise<void> {
  const kunci = kunciDari(tabel);
  const t = klien.escapeIdentifier(tabel);
  await klien.query(`DELETE FROM ${t} AS x USING jsonb_populate_record(NULL::${t}, $1::jsonb) AS d
    WHERE ${kunci.map((k) => `x.${klien.escapeIdentifier(k)} = d.${klien.escapeIdentifier(k)}`).join(" AND ")}`, [JSON.stringify(baris)]);
}

it("the world covers all 61 tables, and the guard list (_daftar_penjaga) names the same 61 with 37 + 1 + 23 policies", async () => {
  expect(SEMUA).toHaveLength(61);
  const r = await db.klien.query("SELECT tabel, kebijakan FROM _daftar_penjaga() ORDER BY 1");
  expect(r.rows.map((x) => x.tabel)).toEqual(SEMUA);
  const per = (k: string) => r.rows.filter((x) => x.kebijakan === k).map((x) => x.tabel).sort();
  expect(per("tambah")).toEqual([...TAMBAH].sort());
  expect(per("bebas_tambah")).toEqual(["permintaan_aksi"]);
  expect(per("ubah")).toEqual(UBAH.map(([n]) => BARIS[n].tabel).sort());
});

it("every column a mutable table lists exists in that table", async () => {
  const r = await db.klien.query(`SELECT d.tabel, k.kolom FROM _daftar_penjaga() d, unnest(string_to_array(d.kolom, ',')) AS k(kolom)
    WHERE d.kebijakan = 'ubah' AND NOT EXISTS (SELECT 1 FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = d.tabel AND c.column_name = k.kolom)`);
  expect(r.rows).toEqual([]);
});

it("the 23 column lists are exactly the Mutable lists of 2.3", async () => {
  const r = await db.klien.query("SELECT tabel, kolom FROM _daftar_penjaga() WHERE kebijakan = 'ubah' ORDER BY 1");
  const nyata = Object.fromEntries(r.rows.map((x) => [x.tabel, (x.kolom as string).split(",").sort()]));
  const harap = Object.fromEntries(Object.entries(MUTABLE).map(([t, k]) => [t, [...k].sort()]));
  expect(nyata).toEqual(harap);
});

it("every non-key column of a mutable table: an UPDATE inside a routine is OK when listed, KOLOM_TIDAK_BOLEH_DIUBAH when not", async () => {
  // Only the guard is under test: as the superuser, session_replication_role = replica switches off the
  // FK checks and the row rules (<t>_cek), and ENABLE ALWAYS keeps the guard firing; all rolled back.
  const su = await db.bukaSebagai("postgres");
  const nilaiBaru = (k: string, tipe: string): string => {
    if (["integer", "bigint", "numeric"].includes(tipe)) return `coalesce(x.${k}, 0) + 1`;
    if (tipe === "boolean") return `NOT coalesce(x.${k}, false)`;
    if (tipe === "date") return `coalesce(x.${k}, DATE '2027-01-01') + 1`;
    if (tipe === "timestamp with time zone") return `coalesce(x.${k}, TIMESTAMPTZ '2027-01-01Z') + interval '1 second'`;
    if (tipe === "uuid") return `'00000000-0000-4000-8000-000000000999'::uuid`;
    if (tipe === "jsonb") return `'["lain"]'::jsonb`;
    if (tipe === "text") return `coalesce(x.${k}, '') || 'x'`;
    throw new Error(`${k}: type ${tipe}`);
  };
  const salah: string[] = [];
  let diuji = 0;
  const tabelDiuji = new Set<string>();
  for (const [n] of UBAH) {
    const { tabel, baris } = BARIS[n];
    if (tabelDiuji.has(tabel)) continue;
    tabelDiuji.add(tabel);
    const kolom = (await su.query(`SELECT column_name AS k, data_type AS t FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`, [tabel])).rows as { k: string; t: string }[];
    for (const { k, t } of kolom.filter((c) => !kunciDari(tabel).includes(c.k))) {
      diuji++;
      await su.query("BEGIN");
      let hasil: string;
      try {
        await su.query("SET LOCAL session_replication_role = replica");
        await su.query(`ALTER TABLE ${tabel} ENABLE ALWAYS TRIGGER ${tabel}_penjaga`);
        await su.query("SELECT set_config('pos.rutin', 'uji', true)");
        hasil = await galat(() => su.query(`UPDATE ${tabel} AS x SET ${k} = ${nilaiBaru(k, t)}
          FROM jsonb_populate_record(NULL::${tabel}, $1::jsonb) AS d
          WHERE ${kunciDari(tabel).map((c) => `x.${c} = d.${c}`).join(" AND ")}`, [JSON.stringify(baris)]));
      } finally {
        await su.query("ROLLBACK");
      }
      const harap = MUTABLE[tabel].includes(k) ? "OK" : `PT422:KOLOM_TIDAK_BOLEH_DIUBAH: ${tabel}.${k}`;
      if (hasil !== harap) salah.push(`${tabel}.${k}: ${hasil}`);
    }
  }
  expect(salah).toEqual([]);
  expect([...tabelDiuji].sort()).toEqual(Object.keys(MUTABLE).sort()); // every mutable table, each once
  expect(diuji).toBeGreaterThan(150); // 195 at rev 3.4 (rev 3.3 + barang.qty_pecahan_boleh was 196; toko +1, pelanggan -2)
});

describe.each(PERAN)("as the %s role", (_peran, klien) => {
  describe("outside a routine", () => {
    it.each(SEMUA.filter((t) => t !== "permintaan_aksi"))("INSERT into %s is refused TULIS_LANGSUNG_DITOLAK", async (tabel) => {
      const { baris } = BARIS[WAKIL[tabel]];
      expect(await dalamCoba(klien(), () => galat(() => sisip(klien(), tabel, baris)), { rutin: false }))
        .toBe(kodeGuard("TULIS_LANGSUNG_DITOLAK", tabel));
    });
    it.each(UBAH.map(([n, sah]) => [BARIS[n].tabel, n, sah] as const))("UPDATE of %s is refused TULIS_LANGSUNG_DITOLAK", async (tabel, n, sah) => {
      expect(await dalamCoba(klien(), () => galat(() => perbarui(klien(), tabel, BARIS[n].baris, sah)), { rutin: false }))
        .toBe(kodeGuard("TULIS_LANGSUNG_DITOLAK", tabel));
    });
    it("a request slip (permintaan_aksi) written outside a routine goes through route B's processing trigger (0300): jalur A is refused, jalur B is processed and stored with its own answer whatever was pre-filled", async () => {
      const slip = { ...BARIS.PQ1.baris, id: id(801), kunci: id(802), kunci_tetap: id(802) };
      expect(await dalamCoba(klien(), () => galat(() => sisipMentah(klien(), { ...slip, jalur: "A" })), { rutin: false }))
        .toBe("PT422:JALUR_TIDAK_BOLEH: A");
      const disimpan = await dalamCoba(klien(), async () => {
        await sisipMentah(klien(), { ...slip, jalur: "B", hasil: "ok", kode: "OK", jawaban: { ok: true, data: {} } });
        return (await klien().query("SELECT hasil, kode, jawaban->>'ok' AS ok FROM permintaan_aksi WHERE id = $1", [slip.id])).rows[0];
      }, { rutin: false });
      // the slip was processed by route B's trigger: after the caller check (U1 is a member of T1) simpan_nota
      // reads its payload ({} has no versi) and refuses VERSI_MUATAN_TIDAK_DIDUKUNG, not the pre-filled 'ok'
      expect(disimpan).toEqual({ hasil: "ditolak", kode: "VERSI_MUATAN_TIDAK_DIDUKUNG", ok: "false" });
    });
  });

  describe.each([["outside", false], ["inside", true]] as const)("%s a routine", (_d, rutin) => {
    it.each([...TAMBAH, "permintaan_aksi"].sort())("UPDATE of append-only %s is refused HANYA_TAMBAH", async (tabel) => {
      const { baris } = BARIS[WAKIL[tabel]];
      expect(await dalamCoba(klien(), () => galat(() => perbarui(klien(), tabel, baris, setSama(tabel, baris))), { rutin }))
        .toBe(kodeGuard("HANYA_TAMBAH", tabel));
    });
    it.each(SEMUA)("DELETE from %s is refused HAPUS_DITOLAK", async (tabel) => {
      const { baris } = BARIS[WAKIL[tabel]];
      expect(await dalamCoba(klien(), () => galat(() => hapus(klien(), tabel, baris)), { rutin }))
        .toBe(kodeGuard("HAPUS_DITOLAK", tabel));
    });
  });

  describe("inside a routine, on the 23 mutable tables", () => {
    it.each(UBAH.map(([n, sah, salah, kolom]) => [BARIS[n].tabel, n, sah, salah, kolom] as const))(
      "%s: listed columns may change; an unlisted one is refused KOLOM_TIDAK_BOLEH_DIUBAH",
      async (tabel, n, sah, salah, kolom) => {
        const { baris } = BARIS[n];
        expect(await dalamCoba(klien(), () => galat(() => perbarui(klien(), tabel, baris, sah)))).toBe("OK");
        expect(await dalamCoba(klien(), () => galat(() => perbarui(klien(), tabel, baris, salah))))
          .toBe(`PT422:KOLOM_TIDAK_BOLEH_DIUBAH: ${tabel}.${kolom}`);
      },
    );
  });
});

it("without route B's processing trigger, a slip written outside a routine is refused belum_diproses, raw or pre-filled 'ok' (the row rule backstop)", async () => {
  const slip = { ...BARIS.PQ1.baris, id: id(803), kunci: id(804), kunci_tetap: id(804) };
  const mentah = { ...slip, hasil: null, kode: null, jawaban: null, kunci_tetap: null };
  for (const b of [slip, mentah]) {
    const hasil = await dalamCoba(db.klien, async () => {
      await db.klien.query("DROP TRIGGER permintaan_aksi_a_proses ON permintaan_aksi");
      return galat(() => sisipMentah(db.klien, b));
    }, { rutin: false });
    expect(hasil).toBe("PT422:ATURAN:permintaan_aksi:belum_diproses");
  }
  // a routine writes its own (filled) slip
  const hasil = await dalamCoba(db.klien, async () => {
    await db.klien.query("DROP TRIGGER permintaan_aksi_a_proses ON permintaan_aksi");
    return galat(() => sisipMentah(db.klien, slip));
  });
  expect(hasil).toBe("OK");
});

describe("TRUNCATE", () => {
  it.each(SEMUA)("the owner's TRUNCATE %s CASCADE is refused TRUNCATE_DITOLAK", async (tabel) => {
    // the table's own guard answers (CASCADE also truncates the tables that reference it, so a looser
    // check could be satisfied by another table's guard)
    const hasil = await dalamCoba(db.klien, () => galat(() => db.klien.query(`TRUNCATE ${tabel} CASCADE`)));
    expect(hasil).toBe(kodeGuard("TRUNCATE_DITOLAK", tabel));
  });
  it.each(SEMUA)("the writer may not TRUNCATE %s at all (42501)", async (tabel) => {
    const hasil = await dalamCoba(penulis, () => galat(() => penulis.query(`TRUNCATE ${tabel}`)));
    expect(hasil).toMatch(/^42501:permission denied/);
  });
});

describe("an FK cascade does not get around the guard", () => {
  it("deleting a store (with its own guard switched off) is stopped by the guard of a row that cascades", async () => {
    const hasil = await dalamCoba(db.klien, async () => {
      await db.klien.query("ALTER TABLE toko DISABLE TRIGGER toko_penjaga");
      return galat(() => db.klien.query("DELETE FROM toko WHERE id = $1", [T1]));
    });
    // the first cascaded row's own guard refuses the delete (alokasi_utang_supplier with this schema)
    expect(hasil).toMatch(/^PT422:HAPUS_DITOLAK: [a-z_]+$/);
    expect(hasil).not.toBe(kodeGuard("HAPUS_DITOLAK", "toko"));
    expect((await db.klien.query("SELECT count(*)::int AS n FROM toko WHERE id = $1", [T1])).rows[0].n).toBe(1);
  });
  it("deleting a user (guard off) is stopped by keanggotaan_toko's guard (ON DELETE CASCADE)", async () => {
    const hasil = await dalamCoba(db.klien, async () => {
      await db.klien.query("ALTER TABLE pengguna DISABLE TRIGGER pengguna_penjaga");
      return galat(() => db.klien.query("DELETE FROM pengguna WHERE uid = $1", [U1]));
    }, { rutin: false });
    expect(hasil).toBe(kodeGuard("HAPUS_DITOLAK", "keanggotaan_toko"));
  });
});

describe("order and codes", () => {
  it("the row rule (<t>_cek) fires before the guard (<t>_penjaga): an invalid direct write reports the rule", async () => {
    const hasil = await dalamCoba(penulis, () => galat(() => sisip(penulis, "toko", { ...BARIS.T1.baris, kode: "x" })), { rutin: false });
    expect(hasil).toBe("PT422:ATURAN:toko:kode");
  });
  it("a guard refusal inside a routine is reported ATURAN_DILANGGAR by _kode_dari_sqlstate", async () => {
    const r = await db.klien.query("SELECT _kode_dari_sqlstate('PT422') AS k");
    expect(r.rows[0].k).toBe("ATURAN_DILANGGAR");
  });
  it("a routine's pos.rutin (set_config is_local) ends with its transaction: after COMMIT the next write on the same connection is refused", async () => {
    const k = await db.bukaLagi();
    await k.query("BEGIN");
    await k.query("SELECT set_config('pos.rutin', 'uji', true)");
    await k.query("COMMIT");
    const hasil = await dalamCoba(k, () => galat(() => perbarui(k, "kategori_biaya", BARIS.KB1.baris, { urutan: 7 })), { rutin: false });
    expect(hasil).toBe(kodeGuard("TULIS_LANGSUNG_DITOLAK", "kategori_biaya"));
  });
  it("rahasia_pengguna's own CHECK (salah_berturut >= 0, 0020) refuses -1 with 23514", async () => {
    const hasil = await dalamCoba(db.klien, () => galat(() => sisip(db.klien, "rahasia_pengguna",
      { ...BARIS.RP1.baris, pengguna_uid: "uid-lain", salah_berturut: -1 })));
    expect(hasil).toMatch(/^23514:.*rahasia_pengguna_salah_berturut_check/);
    expect(await dalamCoba(db.klien, () => galat(() => sisip(db.klien, "rahasia_pengguna",
      { ...BARIS.RP1.baris, pengguna_uid: "uid-lain", salah_berturut: 0 })))).toBe("OK");
  });
});
