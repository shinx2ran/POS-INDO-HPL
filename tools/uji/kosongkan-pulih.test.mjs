// tools/kosongkan-produksi.mjs puts the staff and the store settings back in the emptying transaction (spec 11.2 step 3).
// A rehearsal state is built with the actions on a private copy of the seeded database. Invented data only.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { TABEL_DIKOSONGKAN } from "../lib/kosongkan.mjs";
import { MULAI_JUAL_ASLI, NAMA_NOTA_GLADI, NAMA_NOTA_KOSONG } from "../lib/tahap.mjs";
import { PEMILIK_UJI, bukaKlien, jalankanAlat, siapkanServer } from "./bantu.mjs";
import { TOKO_ID, UID, aksiPada, buatNotaNyata, dbDunia, salinDb } from "./saldo-bantu.mjs";

const { CV, TOKO2 } = TOKO_ID;
const PIN = `v1$${"A".repeat(22)}$${"B".repeat(43)}`;
const HARI = "2026-12-28T03:00:00.000Z"; // 10:00 WIB, a rehearsal day
/** The tables that hold rows again after the restore (pelanggan: the built-in Umum). */
const TERISI = ["toko", "pengaturan_pajak", "pengguna", "keanggotaan_toko", "permintaan_aksi", "log_audit", "pelanggan"];

let dasar;
before(async () => {
  await siapkanServer();
  dasar = await dbDunia("pulih");
  const k = await bukaKlien(dasar.url);
  try {
    await k.query(`SET ROLE ${PEMILIK_UJI}`);
    await gladi(k);
  } finally {
    await k.end();
  }
});
after(async () => dasar?.hapus());

/** Writes a row directly, for a state no action makes (the row guards are off for this one statement). */
async function langsung(k, tabel, sql, nilai = []) {
  await k.query("BEGIN");
  try {
    await k.query(`ALTER TABLE ${tabel} DISABLE TRIGGER USER`);
    await k.query(sql, nilai);
    await k.query(`ALTER TABLE ${tabel} ENABLE TRIGGER USER`);
    await k.query("COMMIT");
  } catch (e) {
    await k.query("ROLLBACK");
    throw e;
  }
}

/** The rehearsal: changed settings, a tax row, staff of every kind, a sold December nota, a PIN. */
async function gladi(k) {
  await aksiPada(k, CV, "simpan_toko", { versi: 1, nama_nota: NAMA_NOTA_GLADI, mulai_jual: "2026-12-01", npwp: "9999999999999999", alamat: "Jl. Uji No. 1", telepon: "0000",
    rekening_bank: "Bank Uji 000", merek_cetak: "MEREK UJI", pesan_nota: "Baris satu\nBaris dua", bayar_campur_boleh: true, admin_penuh: true,
    modal_awal_default: 123000, batas_persetujuan_senior: 1111000, batas_kas_keluar_bebas: 222000, batas_diskon_bebas: 3000, batas_diskon_bebas_persen: 7,
    batas_ongkir_bebas: 444000, ongkir_cepat: 0, salinan_cetak: 3, kunci_layar_menit: 9, transfer_aktif: false, tempo_aktif: false, pembelian_oleh_senior: true });
  await aksiPada(k, TOKO2, "simpan_toko", { versi: 1, mulai_jual: "2026-12-01", stok_minus: "blokir", laporan_pemilik_saja: false });
  await aksiPada(k, CV, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2026-12-01", pkp: true });
  const orang = async (uid, nama, anggota) => {
    await aksiPada(k, CV, "simpan_pengguna", { versi: 1, uid, nama });
    for (const [toko, peran, aktif = true] of anggota) await aksiPada(k, toko, "ubah_keanggotaan", { versi: 1, pengguna_uid: uid, peran, aktif });
  };
  await orang("uid-a-pemilik-dua", "Pemilik Uji Dua", [[CV, "pemilik"], [TOKO2, "pemilik"]]);
  await orang("uid-kasir-satu", "Kasir Uji Satu", [[CV, "kasir"], [TOKO2, "kasir_senior", false]]);
  await orang("uid-kasir-dua", "Kasir Uji Dua", [[TOKO2, "kasir"], [CV, "kasir"]]);
  await orang("uid-tanpa-toko", "Orang Uji Tanpa Toko", []);
  await aksiPada(k, CV, "simpan_pengguna", { versi: 1, uid: "uid-kasir-dua", aktif: false });
  // no action switches off a user without a membership, so this state is written directly
  await langsung(k, "pengguna", "UPDATE pengguna SET aktif = false WHERE uid = 'uid-tanpa-toko'");
  // the first owner is the earliest-created one, not the first uid in the alphabet
  await langsung(k, "pengguna", "UPDATE pengguna SET dibuat_pada = CASE uid WHEN $1 THEN '2026-11-01T00:00:00Z'::timestamptz ELSE '2026-11-02T00:00:00Z' END", [UID]);
  await aksiPada(k, CV, "simpan_pin", { versi: 1, pin_hash: PIN });
  await notaDesember(k);
}

async function notaDesember(k) {
  const { satuan, barang } = (await k.query(`SELECT s.id AS satuan, b.id AS barang FROM satuan_jual s JOIN barang b ON b.id = s.barang_id
    WHERE b.kode = 'UJI-PLF' AND s.satuan = 'batang'`)).rows[0];
  await aksiPada(k, CV, "ubah_harga", { versi: 1, harga: ["standar", "tukang", "langganan"].map((tingkat) => ({ satuan_jual_id: satuan, tingkat, harga: 30000 })) });
  await aksiPada(k, CV, "muat_saldo_awal", { versi: 1, jenis: "modal_awal", nomor_batch: "GLADI-1", berkas_sha256: "ab".repeat(32), tanggal: "2026-12-28",
    jumlah_baris: 1, total_nilai: 100000, baris: [{ no: 1, jumlah: 100000 }] }, HARI);
  await aksiPada(k, CV, "simpan_nota", { versi: 1, jenis_nota: "eceran", pelanggan_id: null, tingkat_harga: null, persetujuan_tingkat_id: null,
    baris: [{ barang_id: barang, satuan_jual_id: satuan, qty: "1", harga_manual: null }], diskon_nota: null, ongkir: 0, persetujuan_ongkir_id: null,
    pembayaran: [{ metode: "tunai", jumlah: 30000, uang_diterima: null, referensi: null }], persetujuan_tempo_id: null, komisi: null,
    total_tampil: 30000, minta_cetak: false, salinan: null, perangkat: null, catatan: null }, HARI);
}

const jalankan = (d, args = []) =>
  jalankanAlat("tools/kosongkan-produksi.mjs", ["--lingkungan", "lokal", "--url", d.url, "--peran", PEMILIK_UJI, "--ketik-proyek", d.db, "--ketik-kata", "KOSONGKAN", ...args], { POS_PG_URL: "" });

async function lihat(k) {
  const q = async (sql) => (await k.query(sql)).rows;
  const jumlah = {};
  for (const t of [...TABEL_DIKOSONGKAN, "rahasia_pengguna"]) jumlah[t] = (await q(`SELECT count(*)::int AS n FROM ${t}`))[0].n;
  return {
    jumlah,
    pengguna: await q("SELECT uid, nama, aktif FROM pengguna ORDER BY uid"),
    anggota: await q("SELECT pengguna_uid, toko_id, peran, aktif FROM keanggotaan_toko ORDER BY pengguna_uid, toko_id"),
    toko: (await q("SELECT to_jsonb(t) - '{dibuat_pada,diubah_pada,diubah_oleh}'::text[] AS t FROM toko t ORDER BY kode")).map((r) => r.t),
    pajak: await q("SELECT t.kode, p.pkp, p.berlaku_mulai::text AS mulai FROM pengaturan_pajak p JOIN toko t ON t.id = p.toko_id ORDER BY t.kode"),
    pin: await q("SELECT * FROM rahasia_pengguna"),
  };
}

/** Gives `kerja` a private copy of the rehearsal database. */
async function denganSalinan(nama, kerja) {
  const d = await salinDb(dasar, nama);
  const k = await bukaKlien(d.url);
  try {
    await k.query(`SET ROLE ${PEMILIK_UJI}`);
    await kerja(d, k);
  } finally {
    await k.end();
    await d.hapus();
  }
}

describe("kosongkan-produksi keeps the staff and the store settings", () => {
  it("after a rehearsal: same store ids, users, memberships and settings; only header, tax and mulai jual are reset; the data is gone", async () => {
    await denganSalinan("pulih_ok", async (d, k) => {
      const awal = await lihat(k);
      assert.ok(awal.jumlah.nota === 1 && awal.jumlah.barang > 0 && awal.jumlah.sesi_kas === 1 && awal.jumlah.rahasia_pengguna === 1);
      assert.equal(awal.pengguna.length, 5);
      assert.equal(awal.anggota.length, 8);
      const h = jalankan(d);
      assert.equal(h.status, 0, h.semua);
      const s = await lihat(k);

      assert.deepEqual(s.pengguna, awal.pengguna);
      assert.deepEqual(s.anggota, awal.anggota);
      assert.deepEqual(s.pin, awal.pin, "the PIN row is untouched");
      // every column of toko except the three that are reset on purpose
      assert.deepEqual(s.toko, awal.toko.map((t) => ({ ...t, mulai_jual: MULAI_JUAL_ASLI, nama_nota: t.kode === "CV" ? NAMA_NOTA_KOSONG : t.nama_nota })));
      assert.equal(awal.toko[0].nama_nota, NAMA_NOTA_GLADI);
      assert.equal(awal.toko[1].nama_nota, "TOKO UJI DUA");
      assert.equal(s.toko[0].pesan_nota, "Baris satu\nBaris dua");

      const hari = (await k.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
      const mulai = hari > MULAI_JUAL_ASLI ? hari : MULAI_JUAL_ASLI;
      assert.deepEqual(s.pajak, [{ kode: "CV", pkp: false, mulai }, { kode: "TOKO2", pkp: false, mulai }]);
      for (const t of TABEL_DIKOSONGKAN) if (!TERISI.includes(t)) assert.equal(s.jumlah[t], 0, t);
      assert.equal(s.jumlah.pelanggan, 1);
      assert.equal((await k.query("SELECT periksa_aturan('lokal') AS h")).rows[0].h.ok, true);
      // the earliest-created owner did it
      assert.deepEqual((await k.query("SELECT DISTINCT uid_pemanggil AS u, hasil FROM permintaan_aksi")).rows, [{ u: UID, hasil: "ok" }]);

      assert.match(h.keluar, /put back in the same step: 2 stores with their settings, 5 users, 8 memberships/);
      assert.match(h.keluar, /Staff put back: 5 users, 8 memberships/);
      assert.match(h.keluar, /Nota header reset in 1 store\(s\)/);
      assert.match(h.keluar, new RegExp(`non-PKP ones from ${mulai}`));
      assert.match(h.keluar, /Mulai jual is now 2027-01-01/);
      for (const p of awal.pengguna) assert.ok(!h.semua.includes(p.uid) && !h.semua.includes(p.nama), "no uid and no name in the output");

      // it can be emptied again, with the same result
      const h2 = jalankan(d);
      assert.equal(h2.status, 0, h2.semua);
      const s2 = await lihat(k);
      for (const b of ["pengguna", "anggota", "toko", "pajak", "pin"]) assert.deepEqual(s2[b], s[b], b);
    });
  });

  it("the first owner's own memberships come back as they were (cashier in one store), with an owner left in every store", async () => {
    await denganSalinan("pulih_peran", async (d, k) => {
      await aksiPada(k, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: UID, peran: "kasir", aktif: false });
      const awal = await lihat(k);
      const h = jalankan(d);
      assert.equal(h.status, 0, h.semua);
      const s = await lihat(k);
      assert.deepEqual(s.anggota, awal.anggota);
      assert.deepEqual(s.pajak.map((p) => p.kode), ["CV", "TOKO2"]);
    });
  });

  it("a co-owner of one store is never the one the stores are put back through: after two emptyings they still belong to that store only", async () => {
    await denganSalinan("pulih_dua_pemilik", async (d, k) => {
      // a co-owner of the CV only, whose uid sorts first; the other full owner becomes a cashier of TOKO2, so only UID owns both stores
      await aksiPada(k, CV, "simpan_pengguna", { versi: 1, uid: "uid-0-pemilik-cv", nama: "Pemilik Uji CV" });
      await aksiPada(k, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: "uid-0-pemilik-cv", peran: "pemilik" });
      await aksiPada(k, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: "uid-a-pemilik-dua", peran: "kasir" });
      // as after an emptying: every user has the same creation time, so only the uid would order them
      await langsung(k, "pengguna", "UPDATE pengguna SET dibuat_pada = '2026-11-01T00:00:00Z'");
      const awal = await lihat(k);
      for (const kali of [1, 2]) {
        const h = jalankan(d);
        assert.equal(h.status, 0, h.semua);
        const s = await lihat(k);
        assert.deepEqual(s.anggota, awal.anggota, `memberships after emptying ${kali}`);
        assert.deepEqual(s.pengguna, awal.pengguna, `users after emptying ${kali}`);
      }
    });
  });

  it("[rev 3.56] one owner per store: the owner the stores are put back through gets NO owner row in the other store, only a switched-off kasir row, and the tool says so", async () => {
    await denganSalinan("pulih_satu_per_toko", async (d, k) => {
      const orang = async (uid, nama, toko) => {
        await aksiPada(k, CV, "simpan_pengguna", { versi: 1, uid, nama });
        await aksiPada(k, toko, "ubah_keanggotaan", { versi: 1, pengguna_uid: uid, peran: "pemilik" });
      };
      await orang("uid-0-cv", "Pemilik Uji CV", CV);
      await orang("uid-1-t2", "Pemilik Uji T2", TOKO2);
      // nobody owns both stores any more: the two earlier owners become cashiers
      for (const t of [CV, TOKO2]) await aksiPada(k, t, "ubah_keanggotaan", { versi: 1, pengguna_uid: "uid-a-pemilik-dua", peran: "kasir" });
      await langsung(k, "keanggotaan_toko", "UPDATE keanggotaan_toko SET peran = 'kasir' WHERE pengguna_uid = $1", [UID]);
      const awal = await lihat(k);
      const baris = (s, uid) => s.anggota.filter((a) => a.pengguna_uid === uid).map((a) => [a.toko_id, a.peran, a.aktif]);
      for (const kali of [1, 2]) {
        const h = jalankan(d);
        assert.equal(h.status, 0, h.semua);
        const s = await lihat(k);
        // every membership of the snapshot is back as it was
        for (const a of awal.anggota) assert.deepEqual(s.anggota.find((x) => x.pengguna_uid === a.pengguna_uid && x.toko_id === a.toko_id), a, `emptying ${kali}`);
        // the one extra row is harmless: role kasir, switched off (switching it on can never make an owner)
        const lebih = s.anggota.filter((x) => !awal.anggota.some((a) => a.pengguna_uid === x.pengguna_uid && a.toko_id === x.toko_id));
        assert.deepEqual(lebih.map((x) => [x.peran, x.aktif]), [["kasir", false]], `emptying ${kali}`);
        assert.equal(s.anggota.filter((x) => x.peran === "pemilik" && x.aktif).length, 2, "one active owner per store, as before");
        assert.deepEqual(baris(s, "uid-1-t2"), baris(awal, "uid-1-t2"));
        if (kali === 1) assert.match(h.keluar, /1 switched-off membership \(role kasir, no access\) was made/);
        assert.doesNotMatch(h.semua, /uid-0-cv|uid-1-t2|Pemilik Uji/);
      }
    });
  });

  it("a failure during the restore rolls everything back: the December nota is still there", async () => {
    await denganSalinan("pulih_gagal", async (d, k) => {
      // a name the action does not take: the restore gets as far as this user, then is refused
      await langsung(k, "pengguna", "UPDATE pengguna SET nama = repeat('x', 61) WHERE uid = 'uid-kasir-satu'");
      const awal = await lihat(k);
      const h = jalankan(d);
      assert.equal(h.status, 1, h.semua);
      assert.match(h.galat, /putting the staff and the stores back failed \(simpan_pengguna: MUATAN_TIDAK_VALID\)\. Nothing was removed/);
      assert.deepEqual(await lihat(k), awal);
      assert.equal(awal.jumlah.nota, 1);
    });
  });

  it("a store that is switched off cannot be put back as it was: refused, nothing removed", async () => {
    await denganSalinan("pulih_mati", async (d, k) => {
      await langsung(k, "toko", "UPDATE toko SET aktif = false WHERE kode = 'TOKO2'");
      const awal = await lihat(k);
      const h = jalankan(d);
      assert.equal(h.status, 1, h.semua);
      assert.match(h.galat, /a store is switched off\)\. Nothing was removed/);
      assert.deepEqual(await lihat(k), awal);
    });
  });

  it("--tanpa-pulih empties only; so does a database without an active owner", async () => {
    await denganSalinan("pulih_tanpa", async (d, k) => {
      const awal = await lihat(k);
      const h = jalankan(d, ["--tanpa-pulih"]);
      assert.equal(h.status, 0, h.semua);
      assert.match(h.keluar, /Stores, users and memberships were NOT put back/);
      const s = await lihat(k);
      for (const t of TABEL_DIKOSONGKAN) assert.equal(s.jumlah[t], t === "pelanggan" ? 1 : 0, t);
      assert.deepEqual(s.pin, awal.pin);
    });
    await denganSalinan("pulih_yatim", async (d, k) => {
      await langsung(k, "keanggotaan_toko", "UPDATE keanggotaan_toko SET aktif = false WHERE peran = 'pemilik'");
      const h = jalankan(d);
      assert.equal(h.status, 0, h.semua);
      assert.match(h.keluar, /NOT put back: stores, users and memberships \(the database has no active owner\)/);
      const s = await lihat(k);
      assert.deepEqual([s.jumlah.toko, s.jumlah.pengguna, s.jumlah.nota], [0, 0, 0]);
    });
  });

  it("a nota dated 2027 still refuses, with or without --tanpa-pulih, and nothing is removed", async () => {
    // on the unchanged seed (dbDunia's own world), as the cashier would save it
    const d = await dbDunia("pulih_2027");
    const k = await bukaKlien(d.url);
    try {
      await k.query(`SET ROLE ${PEMILIK_UJI}`);
      await buatNotaNyata(k);
      const awal = await lihat(k);
      for (const args of [[], ["--tanpa-pulih"]]) {
        const h = jalankan(d, args);
        assert.equal(h.status, 1, h.semua);
        assert.match(h.galat, /refusing: 1 nota dated 2027-01-01 or later exist/);
      }
      assert.deepEqual(await lihat(k), awal);
    } finally {
      await k.end();
      await d.hapus();
    }
  });
});
