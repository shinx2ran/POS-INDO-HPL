// [rev 3.49] The office cash through the emulator (decisions 337-341, spec 8.1 class admin, 8.2 SaldoKasKantor and
// MutasiKasKantor, 4.5 pindah_uang): who reads the two reads (the owner; the admin only while admin_penuh is on and only
// in its own store; never a kasir or the consultant; a stranger BUKAN_ANGGOTA), and the owner's transfer through route A
// (AksiLangsung) read back. [rev 3.49] (decision 348) A kasir's transfer from today's drawer to kas, at the limit and
// above it with the owner's approval of kind 'pindah_uang'. posdb keeps its rows between runs: every transfer into kas
// here is moved back (to rekening, or the kasir's to the drawer) at the end, and admin_penuh of the CV is put back off.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CV, KASIR, KONSULTAN, LUAR, PEMILIK, TOKO2 } from "../../db/tests/isi-uji.ts";
import { MUATAN, normalUuid } from "../../packages/kontrak/src/index.ts";
import { type Perangkat, galat, klienPosdb, kueri, masuk, mutasi, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let pemilik: Perangkat;
let admin: Perangkat;
let kasir: Perangkat;
let konsultan: Perangkat;
let luar: Perangkat;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

const TAG = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
let HARI = "";

const langsung = (p: Perangkat, aksi: string, muatan: unknown, toko = CV) => {
  expect(MUATAN[aksi as keyof typeof MUATAN]?.safeParse(muatan).success, `zod ${aksi}`).toBe(true);
  return mutasi<{ hasil: { jawaban: J } }>(p.dc, "AksiLangsung", { aksi, toko, kunci: randomUUID(), muatan }).then((d) => d.hasil.jawaban);
};
/** SQL Connect answers a UUID as 32 hex digits: every such string in a read, dashed (kontrak normalUuid). */
const rapi = <T>(x: T): T => JSON.parse(JSON.stringify(x), (_k, v) => (typeof v === "string" && /^[0-9a-f]{32}$/i.test(v) ? normalUuid(v) : v));
const saldo = async (p: Perangkat, toko = CV): Promise<J[]> => rapi((await kueri<J>(p.dc, "SaldoKasKantor", { toko })).vSaldoKases as J[]);
const buku = async (p: Perangkat, toko = CV): Promise<J[]> =>
  rapi((await kueri<J>(p.dc, "MutasiKasKantor", { toko, dari: HARI, sampai: HARI, batas: 50, lewati: 0 })).mutasiUangs as J[]);
const setelAdmin = (nyala: boolean) => langsung(pemilik, "simpan_toko", { versi: 1, admin_penuh: nyala });
const saldoDb = async () => Number((await k.query("SELECT _saldo_kas($1::uuid) AS s", [CV])).rows[0].s);

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, admin, kasir, konsultan, luar] = await Promise.all([masuk(PEMILIK), masuk(ADMIN), masuk(KASIR), masuk(KONSULTAN), masuk(LUAR)]);
  HARI = (await k.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
  expect((await setelAdmin(false)).ok).toBe(true);
  // today's drawer session (opened here when none is; one of an earlier day is closed at its expected amount)
  const s = await k.query(`SELECT s.id, s.tanggal = tanggal_wib(now()) AS hari_ini,
      s.modal_awal + coalesce((SELECT sum(u.jumlah) FROM mutasi_uang u WHERE u.sesi_kas_id = s.id AND u.tempat = 'laci'), 0) AS seharusnya
    FROM sesi_kas s WHERE s.toko_id = $1 AND s.toko_terbuka IS NOT NULL`, [CV]);
  if (s.rows[0] && !s.rows[0].hari_ini) {
    expect((await langsung(pemilik, "tutup_sesi_kas", { versi: 1, sesi_kas_id: s.rows[0].id, uang_dihitung: Number(s.rows[0].seharusnya) })).ok).toBe(true);
  }
  if (!s.rows[0]?.hari_ini) expect((await langsung(kasir, "buka_sesi_kas", { versi: 1, modal_awal: 500_000 })).ok).toBe(true);
}, 60_000);
afterAll(async () => {
  if (pemilik) await setelAdmin(false).catch(() => undefined);
  await Promise.all([pemilik, admin, kasir, konsultan, luar].map((p) => p?.tutup()));
  await k?.end();
});

describe("SaldoKasKantor and MutasiKasKantor are class admin (8.1)", () => {
  it("the owner reads both on both stores", async () => {
    for (const toko of [CV, TOKO2]) {
      expect((await saldo(pemilik, toko)).map((x) => x.tokoId), toko).toEqual([toko]);
      expect(Array.isArray(await buku(pemilik, toko)), toko).toBe(true);
    }
  });
  it("the admin: PERAN_TIDAK_BOLEH while admin_penuh is off, reads while it is on; never on TOKO2 (BUKAN_ANGGOTA)", async () => {
    expect((await galat(saldo(admin))).message).toContain("PERAN_TIDAK_BOLEH");
    expect((await galat(buku(admin))).message).toContain("PERAN_TIDAK_BOLEH");
    expect((await setelAdmin(true)).ok).toBe(true);
    expect((await saldo(admin)).map((x) => x.tokoId)).toEqual([CV]);
    expect(Array.isArray(await buku(admin))).toBe(true);
    expect((await galat(saldo(admin, TOKO2))).message).toContain("BUKAN_ANGGOTA");
    expect((await galat(buku(admin, TOKO2))).message).toContain("BUKAN_ANGGOTA");
  });
  it("a kasir and the consultant never (PERAN_TIDAK_BOLEH); a stranger BUKAN_ANGGOTA", async () => {
    for (const p of [kasir, konsultan]) {
      expect((await galat(saldo(p))).message).toContain("PERAN_TIDAK_BOLEH");
      expect((await galat(buku(p))).message).toContain("PERAN_TIDAK_BOLEH");
    }
    expect((await galat(saldo(luar))).message).toContain("BUKAN_ANGGOTA");
    expect((await galat(buku(luar))).message).toContain("BUKAN_ANGGOTA");
  });
});

describe("pindah_uang through route A (AksiLangsung)", () => {
  it("the owner moves 1,000 from rekening to kas and back; both reads show it; the balance is the database's", async () => {
    const awal = Number((await saldo(pemilik))[0]!.saldo);
    expect(awal).toBe(await saldoDb());
    const masukKas = await langsung(pemilik, "pindah_uang", { versi: 1, dari: "rekening", ke: "kas", jumlah: 1000, catatan: `Emu ${TAG}` });
    expect(masukKas.ok, JSON.stringify(masukKas)).toBe(true);
    const h = masukKas.data.pindah_uang;
    expect(Number((await saldo(admin))[0]!.saldo)).toBe(awal + 1000);
    const baris = (await buku(admin)).filter((x) => x.pindahUang?.id === h.id);
    expect(baris.map((x) => [x.jenis, Number(x.jumlah), x.catatan, x.dibuatOleh, x.pindahUang.dari, x.pindahUang.ke, x.tanggal]))
      .toEqual([["pindah", 1000, `Emu ${TAG}`, PEMILIK, "rekening", "kas", HARI]]);
    const keluar = await langsung(pemilik, "pindah_uang", { versi: 1, dari: "kas", ke: "rekening", jumlah: 1000, catatan: `Emu ${TAG} kembali` });
    expect(keluar.ok, JSON.stringify(keluar)).toBe(true);
    expect(Number((await saldo(pemilik))[0]!.saldo)).toBe(awal);
    expect((await buku(pemilik)).filter((x) => x.pindahUang?.id === keluar.data.pindah_uang.id).map((x) => Number(x.jumlah))).toEqual([-1000]);
  });
  it("the admin may not move money (PERAN_TIDAK_BOLEH); more than the balance is SALDO_KAS_KURANG; nothing written", async () => {
    const awal = await saldoDb();
    expect(await langsung(admin, "pindah_uang", { versi: 1, dari: "rekening", ke: "kas", jumlah: 1000 }))
      .toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    expect(await langsung(pemilik, "pindah_uang", { versi: 1, dari: "kas", ke: "rekening", jumlah: awal + 1 }))
      .toMatchObject({ ok: false, kode: "SALDO_KAS_KURANG", rincian: { saldo: awal, jumlah: awal + 1 } });
    expect(await saldoDb()).toBe(awal);
  });
});

describe("[rev 3.49] (decision 348) a kasir moves drawer money to kas through route A", () => {
  // [rev 3.49] (decisions 350, 351) the free limit is the store's for the whole day (posdb keeps today's earlier runs, so the
  // free part is what is left of it), and no transfer takes the drawer below 0 (the owner tops it up first when needed)
  it("free up to the day's limit; above it MUATAN_TIDAK_VALID {sudah}, then with the owner's 'pindah_uang' approval (listed for the owner); the drawer and kas move by exactly the amounts", async () => {
    const batas = Number((await k.query("SELECT batas_kas_keluar_bebas AS b FROM toko WHERE id = $1", [CV])).rows[0].b);
    const sesi = (await k.query("SELECT id FROM sesi_kas WHERE toko_terbuka = $1", [CV])).rows[0].id as string;
    const laci = async () => Number((await k.query("SELECT _uang_seharusnya_sesi($1::uuid) AS u", [sesi])).rows[0].u);
    const sudah = Number((await k.query(`SELECT coalesce(sum(h.jumlah), 0) AS s FROM pindah_uang h
        JOIN mutasi_uang u ON u.pindah_uang_id = h.id AND u.tempat = 'laci'
      WHERE h.toko_id = $1 AND h.tanggal = tanggal_wib(now()) AND h.dari = 'laci' AND h.ke = 'kas' AND u.persetujuan_id IS NULL
        AND h.dibuat_oleh <> $2`, [CV, PEMILIK])).rows[0].s);
    const bebas = Math.max(batas - sudah, 0);
    // the owner tops the drawer up (rekening -> kas -> laci; the owner's transfers never count) so both transfers fit
    const isi = Math.max(2 * bebas + 1 - (await laci()), 0);
    if (isi > 0) {
      expect((await langsung(pemilik, "pindah_uang", { versi: 1, dari: "rekening", ke: "kas", jumlah: isi, catatan: `Emu isi ${TAG}` })).ok).toBe(true);
      expect((await langsung(pemilik, "pindah_uang", { versi: 1, dari: "kas", ke: "laci", jumlah: isi, catatan: `Emu isi ${TAG}` })).ok).toBe(true);
    }
    const [kas0, laci0] = [await saldoDb(), await laci()];
    // up to the day's limit: no approval
    if (bebas > 0) {
      const a = await langsung(kasir, "pindah_uang", { versi: 1, dari: "laci", ke: "kas", jumlah: bebas, catatan: `Emu kasir ${TAG}` });
      expect(a.ok, JSON.stringify(a)).toBe(true);
      expect(a.data.mutasi_uang.map((u: J) => [u.tempat, u.sesi_kas_id, Number(u.jumlah), u.persetujuan_id, u.dibuat_oleh]))
        .toEqual([["laci", sesi, -bebas, null, KASIR], ["kas", null, bebas, null, KASIR]]);
      expect([await saldoDb(), await laci()]).toEqual([kas0 + bebas, laci0 - bebas]);
    }
    // the kasir may not take another direction
    expect(await langsung(kasir, "pindah_uang", { versi: 1, dari: "kas", ke: "laci", jumlah: 1 }))
      .toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "dari", peran: "kasir" } });
    // above the day's limit: refused without an approval; asked, listed for the owner, decided by the owner, used
    const m = { versi: 1, dari: "laci", ke: "kas", jumlah: bebas + 1, catatan: `Emu kasir ${TAG} besar` };
    expect(await langsung(kasir, "pindah_uang", m)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID",
      rincian: { kolom: "persetujuan_id", batas, jumlah: bebas + 1, sudah: sudah + bebas } });
    const rincian = { dari: m.dari, ke: m.ke, jumlah: m.jumlah, catatan: m.catatan };
    const minta = await langsung(kasir, "minta_persetujuan", { versi: 1, jenis_aksi: "pindah_uang", alasan: `Kas harian ${TAG}`, rincian });
    expect(minta.ok, JSON.stringify(minta)).toBe(true);
    const pid = minta.data.permintaan_persetujuan.id as string;
    const daftar = rapi((await kueri<J>(pemilik.dc, "PersetujuanMenungguPemilik", { toko: CV })).vPersetujuanMenunggus as J[]);
    expect(daftar.filter((x) => x.permintaanId === pid).map((x) => [x.jenisAksi, Number(x.nilaiBanding), x.dimintaOleh]))
      .toEqual([["pindah_uang", bebas + 1, KASIR]]);
    // putuskan_persetujuan is jalur S only (the PIN function): decided as the server does after the owner's PIN
    const pt = await k.query("SELECT jalankan_aksi_server('putuskan_persetujuan', $1, $2::uuid, $3::uuid, $4::jsonb) AS j",
      [PEMILIK, CV, randomUUID(), JSON.stringify({ versi: 1, permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir" })]);
    expect(pt.rows[0].j.ok, JSON.stringify(pt.rows[0].j)).toBe(true);
    const b = await langsung(kasir, "pindah_uang", { ...m, persetujuan_id: pid });
    expect(b.ok, JSON.stringify(b)).toBe(true);
    expect(b.data.mutasi_uang.map((u: J) => [u.tempat, Number(u.jumlah), u.persetujuan_id])).toEqual([["laci", -(bebas + 1), pid], ["kas", bebas + 1, null]]);
    expect([await saldoDb(), await laci()]).toEqual([kas0 + 2 * bebas + 1, laci0 - 2 * bebas - 1]);
    expect(Number((await saldo(pemilik))[0]!.saldo)).toBe(kas0 + 2 * bebas + 1);
    // the drawer never goes below 0: one rupiah more than it holds is SALDO_LACI_KURANG, even with the owner
    const sisa = await laci();
    expect(await langsung(pemilik, "pindah_uang", { versi: 1, dari: "laci", ke: "kas", jumlah: sisa + 1 }))
      .toMatchObject({ ok: false, kode: "SALDO_LACI_KURANG", rincian: { saldo: sisa, jumlah: sisa + 1 } });
    // posdb tidy-up: the owner puts the money back into the drawer, and the top-up back into the bank
    const balik = await langsung(pemilik, "pindah_uang", { versi: 1, dari: "kas", ke: "laci", jumlah: 2 * bebas + 1, catatan: `Emu kasir ${TAG} kembali` });
    expect(balik.ok, JSON.stringify(balik)).toBe(true);
    expect([await saldoDb(), await laci()]).toEqual([kas0, laci0]);
    if (isi > 0) {
      expect((await langsung(pemilik, "pindah_uang", { versi: 1, dari: "laci", ke: "kas", jumlah: isi, catatan: `Emu isi ${TAG} kembali` })).ok).toBe(true);
      expect((await langsung(pemilik, "pindah_uang", { versi: 1, dari: "kas", ke: "rekening", jumlah: isi, catatan: `Emu isi ${TAG} kembali` })).ok).toBe(true);
    }
  });
});
