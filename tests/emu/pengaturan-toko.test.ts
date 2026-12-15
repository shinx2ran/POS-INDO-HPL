// [rev 3.23] (decision 293) PengaturanToko (class pemilik, 8.1 and 8.2) and the whole row of PengaturanPajakToko through the emulator: the owner reads the
// store's own settings row as the database has it (and only that store's), a stranger is BUKAN_ANGGOTA, a cashier of the CV on TOKO2 BUKAN_ANGGOTA, and a
// kasir, a kasir_senior and a konsultan are PERAN_TIDAK_BOLEH; the tax read gives every parameter a new row carries forward.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CV, KASIR, KONSULTAN, LUAR, PEMILIK, SENIOR, TOKO2 } from "../../db/tests/isi-uji.ts";
import { normalUuid } from "../../packages/kontrak/src/index.ts";
import { type Perangkat, galat, klienPosdb, kueri, masuk, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let pemilik: Perangkat;
let senior: Perangkat;
let kasir: Perangkat;
let konsultan: Perangkat;
let luar: Perangkat;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
const id = (x: string) => normalUuid(x);

const KOLOM_TOKO = ["adminPenuh", "alamat", "awalanNota", "batasDiskonBebas", "batasDiskonBebasPersen", "batasKasKeluarBebas", "batasOngkirBebas", "batasPersetujuanSenior", "bayarCampurBoleh", "diubahPada", "id",
  "kode", "kunciLayarMenit", "laporanPemilikSaja", "modalAwalDefault", "mulaiJual", "nama", "namaNota", "npwp", "ongkirCepat", "pembelianOlehSenior", "rekeningBank", "stokMinus", "telepon",
  "tempoAktif", "transferAktif"];

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, senior, kasir, konsultan, luar] = await Promise.all([masuk(PEMILIK), masuk(SENIOR), masuk(KASIR), masuk(KONSULTAN), masuk(LUAR)]);
}, 60_000);
afterAll(async () => {
  await Promise.all([pemilik, senior, kasir, konsultan, luar].map((p) => p?.tutup()));
  await k?.end();
});

describe("PengaturanToko", () => {
  it("the owner reads the store's own row on each store, exactly the fields of 8.2", async () => {
    for (const toko of [CV, TOKO2]) {
      const t = (await kueri<J>(pemilik.dc, "PengaturanToko", { toko })).toko as J;
      const db = (await k.query("SELECT * FROM toko WHERE id = $1", [toko])).rows[0];
      expect(id(t.id)).toBe(toko);
      expect(Object.keys(t).sort()).toEqual(KOLOM_TOKO);
      expect(t).toMatchObject({
        kode: db.kode, nama: db.nama, namaNota: db.nama_nota, npwp: db.npwp, alamat: db.alamat, telepon: db.telepon, rekeningBank: db.rekening_bank, awalanNota: db.awalan_nota,
        batasDiskonBebasPersen: db.batas_diskon_bebas_persen, stokMinus: db.stok_minus, kunciLayarMenit: db.kunci_layar_menit, bayarCampurBoleh: db.bayar_campur_boleh,
        transferAktif: db.transfer_aktif, tempoAktif: db.tempo_aktif, laporanPemilikSaja: db.laporan_pemilik_saja, pembelianOlehSenior: db.pembelian_oleh_senior,
        adminPenuh: db.admin_penuh,
      });
      for (const [a, b] of [["modalAwalDefault", "modal_awal_default"], ["batasPersetujuanSenior", "batas_persetujuan_senior"], ["batasKasKeluarBebas", "batas_kas_keluar_bebas"],
        ["batasDiskonBebas", "batas_diskon_bebas"], ["batasOngkirBebas", "batas_ongkir_bebas"], ["ongkirCepat", "ongkir_cepat"]] as const) {
        expect(Number(t[a]), a).toBe(Number(db[b]));
      }
    }
  });

  it("a stranger is BUKAN_ANGGOTA on both stores; a CV cashier on TOKO2 BUKAN_ANGGOTA", async () => {
    for (const toko of [CV, TOKO2]) expect((await galat(kueri(luar.dc, "PengaturanToko", { toko }))).message).toContain("BUKAN_ANGGOTA");
    expect((await galat(kueri(kasir.dc, "PengaturanToko", { toko: TOKO2 }))).message).toContain("BUKAN_ANGGOTA");
  });

  it("a kasir, a kasir_senior and a konsultan of the CV are PERAN_TIDAK_BOLEH", async () => {
    for (const p of [kasir, senior, konsultan]) {
      expect((await galat(kueri(p.dc, "PengaturanToko", { toko: CV }))).message).toContain("PERAN_TIDAK_BOLEH");
    }
  });
});

describe("PengaturanPajakToko gives the whole row", () => {
  it("the owner reads every parameter of each row as the database has it", async () => {
    const r = (await kueri<J>(pemilik.dc, "PengaturanPajakToko", { toko: CV })).pengaturanPajaks as J[];
    expect(r.length).toBeGreaterThan(0);
    for (const x of r) {
      const db = (await k.query("SELECT * FROM pengaturan_pajak WHERE id = $1", [id(x.id)])).rows[0];
      expect(x).toMatchObject({
        pkp: db.pkp, tarifPpnBp: db.tarif_ppn_bp, dppPembilang: db.dpp_pembilang, dppPenyebut: db.dpp_penyebut, hargaTermasukPpn: db.harga_termasuk_ppn,
        aturanPembulatan: db.aturan_pembulatan, dasarPpnFaktur: db.dasar_ppn_faktur, dasarPpnEceran: db.dasar_ppn_eceran, koreksiBulanLaluKurangiPpn: db.koreksi_bulan_lalu_kurangi_ppn,
        komisiDasarPersen: db.komisi_dasar_persen, komisiTarifBp: db.komisi_tarif_bp, komisiKodeObjek: db.komisi_kode_objek, kodeTransaksiDefault: db.kode_transaksi_default,
        ppnOngkirDikreditkan: db.ppn_ongkir_dikreditkan, catatan: db.catatan, berlakuSurut: db.berlaku_surut,
      });
    }
  });

  it("a cashier is still refused", async () => {
    expect((await galat(kueri(kasir.dc, "PengaturanPajakToko", { toko: CV }))).message).toContain("PERAN_TIDAK_BOLEH");
  });
});

// [rev 3.24] (decision 295) NamaAnggota also answers whether each membership and each user is on, for "Anggota toko".
describe("NamaAnggota with the active flags", () => {
  it("the owner reads every member of the store with peran, aktif and the user's aktif, as the database holds them", async () => {
    const d = await kueri<J>(pemilik.dc, "NamaAnggota", { toko: CV });
    const db = (await k.query(
      "SELECT k.pengguna_uid AS uid, k.peran, k.aktif, p.aktif AS pengguna_aktif, p.nama FROM keanggotaan_toko k JOIN pengguna p ON p.uid = k.pengguna_uid WHERE k.toko_id = $1", [CV])).rows;
    const dapat = (d.keanggotaanTokos as J[]).map((r) => ({ uid: r.pengguna.uid, peran: r.peran, aktif: r.aktif, pengguna_aktif: r.pengguna.aktif, nama: r.pengguna.nama }));
    const urut = (x: J[]) => [...x].sort((a, b) => String(a.uid).localeCompare(String(b.uid)));
    expect(urut(dapat)).toEqual(urut(db));
    expect(dapat.length).toBeGreaterThanOrEqual(4);
    for (const r of dapat) { expect(typeof r.aktif).toBe("boolean"); expect(typeof r.pengguna_aktif).toBe("boolean"); }
  });
  it("a senior, a cashier, a consultant and a stranger are refused", async () => {
    for (const p of [senior, kasir, konsultan, luar]) await expect(kueri<J>(p.dc, "NamaAnggota", { toko: CV })).rejects.toBeTruthy();
  });
});
