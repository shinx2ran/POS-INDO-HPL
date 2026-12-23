// Pelanggan (spec 2.3.11-2.3.12, 4.5): simpan_pelanggan and simpan_syarat_pelanggan. Names are invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, KONSULTAN, PEMILIK, PLG1, SENIOR, SJ, TOKO2, UMUM, W1, aksi, aksiOk, isiUji } from "./isi-uji.ts";
import { isiPiutangAwal, isiStok, simpanNota } from "./jual-bantu.ts";

let db: DbUji;
let k: pg.Client;
beforeAll(async () => {
  db = await isiUji("pelanggan");
  k = db.klien;
});
afterAll(async () => {
  await db?.tutup();
});

const baru = (kode: string, lain: Record<string, unknown> = {}) =>
  ({ versi: 1, pelanggan: { id: null, kode, nama: `Pelanggan ${kode}`, jenis: "langganan", orang_badan: "orang_pribadi", ...lain } });

describe("simpan_pelanggan", () => {
  it("any selling role creates a customer with the defaults; audited as a global row (toko_id NULL)", async () => {
    const j = await aksiOk(k, KASIR, CV, "simpan_pelanggan", baru("SP-1", { telepon: " 0813 0000 0001 " }));
    expect(j.data.pelanggan).toMatchObject({ kode: "SP-1", kode_kunci: "sp-1", telepon: "0813 0000 0001", jenis_nota_biasa: "eceran",
      terima_komisi: false, aktif: true, dibuat_oleh: KASIR });
    const a = await k.query("SELECT toko_id FROM log_audit WHERE tabel = 'pelanggan' AND rekaman_id = $1", [j.data.pelanggan.id]);
    expect(a.rows).toEqual([{ toko_id: null }]);
    expect((await aksi(k, KONSULTAN, CV, "simpan_pelanggan", baru("SP-K"))).kode).toBe("PERAN_TIDAK_BOLEH");
  });
  it("a faktur customer needs a 16-digit NPWP/NIK and an address (IDENTITAS_TIDAK_VALID, the 4.5 row's code)", async () => {
    expect(await aksi(k, KASIR, CV, "simpan_pelanggan", baru("SP-F1", { jenis_nota_biasa: "faktur_pajak", alamat: "Jl. Uji" })))
      .toMatchObject({ kode: "IDENTITAS_TIDAK_VALID", rincian: { kolom: "nomor_identitas", sebab: "faktur_pajak" } });
    expect(await aksi(k, KASIR, CV, "simpan_pelanggan", baru("SP-F2", { jenis_nota_biasa: "faktur_pajak", jenis_identitas: "npwp",
      nomor_identitas: "0123456789012345" })))
      .toMatchObject({ kode: "IDENTITAS_TIDAK_VALID", rincian: { kolom: "alamat", sebab: "faktur_pajak" } });
    expect((await aksi(k, KASIR, CV, "simpan_pelanggan", baru("SP-F3", { jenis_nota_biasa: "faktur_pajak", jenis_identitas: "npwp",
      nomor_identitas: "0123456789012345", alamat: "Jl. Uji 3" }))).ok).toBe(true);
  });
  it.each([
    [{ jenis_identitas: "nik", nomor_identitas: "123" }, "IDENTITAS_TIDAK_VALID"],
    [{ nomor_identitas: "0123456789012345" }, "IDENTITAS_TIDAK_VALID"],
    [{ jenis: "umum" }, "MUATAN_TIDAK_VALID"],
    [{ orang_badan: "lainnya" }, "MUATAN_TIDAK_VALID"],
    [{ nama: "" }, "MUATAN_TIDAK_VALID"],
    [{ kode: "pLg-uJi1" }, "KODE_SUDAH_DIPAKAI"],
    [{ kode: "UMUM" }, "KODE_SUDAH_DIPAKAI"],
  ])("%j gives %s", async (lain, kode) => {
    const m = baru("SP-X", lain);
    expect((await aksi(k, PEMILIK, CV, "simpan_pelanggan", m)).kode).toBe(kode);
  });
  it("only pemilik may change terima_komisi (UBAH_KHUSUS_PEMILIK); komisi needs a 16-digit ID", async () => {
    const ident = { jenis_identitas: "nik", nomor_identitas: "3171000000000001" };
    expect((await aksi(k, SENIOR, CV, "simpan_pelanggan", baru("SP-KM", { ...ident, terima_komisi: true }))).kode).toBe("UBAH_KHUSUS_PEMILIK");
    expect((await aksi(k, PEMILIK, CV, "simpan_pelanggan", baru("SP-KM", { terima_komisi: true }))).kode).toBe("IDENTITAS_TIDAK_VALID");
    const j = await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", baru("SP-KM", { ...ident, terima_komisi: true }));
    // a kasir may edit other fields, sending the stored komisi value back unchanged
    const id = j.data.pelanggan.id;
    expect((await aksi(k, KASIR, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id, telepon: "0811", terima_komisi: true } })).ok).toBe(true);
    expect((await aksi(k, KASIR, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id, terima_komisi: false } })).kode).toBe("UBAH_KHUSUS_PEMILIK");
  });
  it("the tax identity of an existing komisi or faktur customer is owner-only: jenis/nomor identitas, nama, orang_badan", async () => {
    const ident = { jenis_identitas: "nik", nomor_identitas: "3171000000000011" };
    const km = (await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", baru("SP-KM2", { ...ident, terima_komisi: true }))).data.pelanggan.id;
    // a faktur customer created by a kasir (creating stays open to every selling role)
    const fk = (await aksiOk(k, KASIR, CV, "simpan_pelanggan", baru("SP-FK2", { jenis_identitas: "npwp",
      nomor_identitas: "0123456789012399", jenis_nota_biasa: "faktur_pajak", alamat: "Jl. Uji Faktur" }))).data.pelanggan.id;
    for (const [id, nilai] of [[km, { nomor_identitas: "3171000000000022" }], [km, { jenis_identitas: "npwp" }],
      [km, { nama: "Nama Lain Uji" }], [km, { orang_badan: "badan" }], [fk, { nomor_identitas: "0123456789012388" }],
      [fk, { nama: "Toko Lain Uji" }]] as const) {
      for (const peran of [KASIR, SENIOR]) {
        const kolom = Object.keys(nilai)[0];
        expect([peran, kolom, await aksi(k, peran, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id, ...nilai } })])
          .toMatchObject([peran, kolom, { kode: "UBAH_KHUSUS_PEMILIK", rincian: { kolom } }]);
      }
    }
    // a non-pemilik may not switch an existing customer to faktur and change the identity in the same call
    const biasa = (await aksiOk(k, KASIR, CV, "simpan_pelanggan", baru("SP-B2", { alamat: "Jl. Uji B2" }))).data.pelanggan.id;
    expect((await aksi(k, KASIR, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: biasa, jenis_nota_biasa: "faktur_pajak",
      jenis_identitas: "npwp", nomor_identitas: "0123456789012377" } })).kode).toBe("UBAH_KHUSUS_PEMILIK");
    // nor pass the rule in three calls (to eceran, change the identity, back to faktur): moving a customer
    // off faktur_pajak is owner-only
    for (const peran of [KASIR, SENIOR]) {
      expect(await aksi(k, peran, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: fk, jenis_nota_biasa: "eceran" } }))
        .toMatchObject({ ok: false, kode: "UBAH_KHUSUS_PEMILIK", rincian: { kolom: "jenis_nota_biasa" } });
      expect((await aksi(k, peran, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: fk, jenis_nota_biasa: null } })).kode)
        .toBe("UBAH_KHUSUS_PEMILIK");
    }
    expect((await k.query("SELECT nama, nomor_identitas, jenis_nota_biasa FROM pelanggan WHERE id = $1", [fk])).rows[0])
      .toEqual({ nama: "Pelanggan SP-FK2", nomor_identitas: "0123456789012399", jenis_nota_biasa: "faktur_pajak" });
    // a kasir may switch an eceran customer with a full identity to faktur (the identity unchanged in that call)
    const ecer = (await aksiOk(k, KASIR, CV, "simpan_pelanggan", baru("SP-E2", { jenis_identitas: "npwp",
      nomor_identitas: "0123456789012366", alamat: "Jl. Uji E2" }))).data.pelanggan.id;
    expect((await aksi(k, KASIR, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: ecer, jenis_nota_biasa: "faktur_pajak" } })).ok).toBe(true);
    // the owner may move it back
    expect((await aksi(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: ecer, jenis_nota_biasa: "eceran" } })).ok).toBe(true);
    // other fields stay open to a kasir; the identity unchanged (sent back as stored) is not a change
    expect((await aksi(k, KASIR, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: km, telepon: "0812", catatan_kasir: "Pagi",
      nomor_identitas: ident.nomor_identitas, nama: "Pelanggan SP-KM2" } })).ok).toBe(true);
    // the owner may change them; an ordinary customer's identity stays open to a kasir
    expect((await aksi(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: km, nomor_identitas: "3171000000000022", nama: "Nama Baru Uji" } })).ok)
      .toBe(true);
    expect((await aksi(k, KASIR, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: biasa, jenis_identitas: "nik",
      nomor_identitas: "3171000000000033", nama: "Pelanggan Biasa Uji" } })).ok).toBe(true);
    expect((await k.query("SELECT nomor_identitas, terima_komisi FROM pelanggan WHERE id = $1", [km])).rows[0])
      .toEqual({ nomor_identitas: "3171000000000022", terima_komisi: true });
  });
  it("edits by key presence; the code never changes; Umum is never edited; an unknown id is PELANGGAN_TIDAK_DITEMUKAN", async () => {
    const j = await aksiOk(k, KASIR, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: PLG1, catatan_kasir: "Ambil sendiri", telepon: null } });
    expect(j.data.pelanggan).toMatchObject({ kode: "PLG-UJI1", catatan_kasir: "Ambil sendiri", telepon: null, jenis: "tukang" });
    expect((await aksi(k, KASIR, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: PLG1, kode: "LAIN" } })).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await aksi(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: UMUM, nama: "X" } })).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await aksi(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: "00000000-0000-4000-8000-0000000000cc" } })).kode)
      .toBe("PELANGGAN_TIDAK_DITEMUKAN");
  });
});

describe("[rev 3.56] simpan_pelanggan: a customer who still owes stays active (PELANGGAN_MASIH_BERUTANG)", () => {
  const ubah = (uid: string, toko: string, id: string, lain: Record<string, unknown>) =>
    aksi(k, uid, toko, "simpan_pelanggan", { versi: 1, pelanggan: { id, ...lain } });
  const aktif = async (id: string) => (await k.query("SELECT aktif FROM pelanggan WHERE id = $1", [id])).rows[0].aktif;

  it("a debt in any store refuses it for every role, naming no store and no amount; other fields still save; without a debt it goes through", async () => {
    const id = (await aksiOk(k, KASIR, CV, "simpan_pelanggan", baru("SP-UTG"))).data.pelanggan.id as string;
    // the debt is Toko kedua's; the kasir is asked at CV
    const awal = await isiPiutangAwal(k, TOKO2, id, 1_500_000, "2026-12-15", "AW-UTG-1");
    for (const uid of [KASIR, PEMILIK]) {
      const j = await ubah(uid, CV, id, { aktif: false });
      expect([uid, j.ok, j.kode, j.rincian]).toEqual([uid, false, "PELANGGAN_MASIH_BERUTANG", null]);
      expect(JSON.stringify(j)).not.toMatch(/1500000|1\.500\.000|toko/i);
    }
    expect(await aktif(id)).toBe(true);
    expect((await ubah(KASIR, CV, id, { aktif: true, telepon: "0812-0000-0009" })).ok).toBe(true);
    // a part paid is not enough; paid in full, it may be switched off
    const bayar = (jumlah: number) => aksiOk(k, PEMILIK, TOKO2, "terima_pembayaran_tempo",
      { versi: 1, piutang_awal_id: awal, metode: "transfer", jumlah, referensi: "TRF-UJI" }, { waktu: "2027-02-02T03:00:00.000Z" });
    await bayar(1_499_999);
    expect((await ubah(KASIR, CV, id, { aktif: false })).kode).toBe("PELANGGAN_MASIH_BERUTANG");
    await bayar(1);
    expect((await ubah(KASIR, CV, id, { aktif: false })).ok).toBe(true);
    expect(await aktif(id)).toBe(false);
  });

  it("a customer who is off already can still be edited and switched on while he owes", async () => {
    const id = (await aksiOk(k, KASIR, CV, "simpan_pelanggan", baru("SP-UTG2", { aktif: false }))).data.pelanggan.id as string;
    await isiPiutangAwal(k, CV, id, 250_000, "2026-12-15", "AW-UTG-2");
    expect((await ubah(KASIR, CV, id, { aktif: false, telepon: "0812-0000-0010" })).ok).toBe(true);
    expect((await ubah(KASIR, CV, id, { aktif: true })).ok).toBe(true);
    expect((await ubah(KASIR, CV, id, { aktif: false })).kode).toBe("PELANGGAN_MASIH_BERUTANG");
  });

  it("a tempo sale being saved at the same moment is counted: the switch-off waits for it and is refused", async () => {
    const id = (await aksiOk(k, KASIR, CV, "simpan_pelanggan", baru("SP-UTG3"))).data.pelanggan.id as string;
    await aksiOk(k, PEMILIK, CV, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: id, tempo_boleh: true, limit_tempo: 50_000_000, lama_tempo_hari: 30 });
    await isiStok(k, CV, BRG.trip, "10", 90000);
    const b = await db.bukaLagi();
    try {
      await k.query("BEGIN");
      const nota = await simpanNota(k, KASIR, CV, { pelanggan_id: id, bayar: "tempo", baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1" }] }, { waktu: W1 });
      let selesai = false;
      const mati = aksi(b, PEMILIK, TOKO2, "simpan_pelanggan", { versi: 1, pelanggan: { id, aktif: false } }).finally(() => { selesai = true; });
      await new Promise((r) => setTimeout(r, 300));
      expect(selesai, "the switch-off waits for the sale").toBe(false);
      await k.query("COMMIT");
      expect(nota.ok, JSON.stringify(nota)).toBe(true);
      expect((await mati).kode).toBe("PELANGGAN_MASIH_BERUTANG");
      expect(await aktif(id)).toBe(true);
    } finally {
      await b.end();
    }
  });
});

describe("simpan_syarat_pelanggan", () => {
  it("upserts the terms of the envelope store; the same call twice changes nothing", async () => {
    const m = { versi: 1, pelanggan_id: PLG1, tingkat_harga: "langganan", tempo_boleh: true, limit_tempo: 7500000, lama_tempo_hari: 45 };
    const j = await aksiOk(k, PEMILIK, CV, "simpan_syarat_pelanggan", m);
    expect(j.data.syarat).toMatchObject({ pelanggan_id: PLG1, toko_id: CV, tingkat_harga: "langganan", limit_tempo: 7500000, lama_tempo_hari: 45 });
    const t2 = await aksiOk(k, PEMILIK, TOKO2, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: PLG1 });
    expect(t2.data.syarat).toMatchObject({ toko_id: TOKO2, tingkat_harga: "standar", tempo_boleh: false, limit_tempo: null });
    const sebelum = (await k.query("SELECT diubah_pada FROM syarat_pelanggan_toko WHERE pelanggan_id = $1 AND toko_id = $2", [PLG1, CV])).rows[0];
    await aksiOk(k, PEMILIK, CV, "simpan_syarat_pelanggan", m);
    expect((await k.query("SELECT diubah_pada FROM syarat_pelanggan_toko WHERE pelanggan_id = $1 AND toko_id = $2", [PLG1, CV])).rows[0]).toEqual(sebelum);
  });
  it.each([
    [{ pelanggan_id: UMUM }, "PELANGGAN_TIDAK_DITEMUKAN"],
    [{ pelanggan_id: "00000000-0000-4000-8000-0000000000cd" }, "PELANGGAN_TIDAK_DITEMUKAN"],
    [{ pelanggan_id: PLG1, lama_tempo_hari: 366 }, "MUATAN_TIDAK_VALID"],
    [{ pelanggan_id: PLG1, tingkat_harga: "grosir" }, "MUATAN_TIDAK_VALID"],
    [{ pelanggan_id: "bukan-uuid" }, "MUATAN_TIDAK_VALID"],
  ])("%j gives %s", async (m, kode) => {
    expect((await aksi(k, PEMILIK, CV, "simpan_syarat_pelanggan", { versi: 1, ...m })).kode).toBe(kode);
  });
});
