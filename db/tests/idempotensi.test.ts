// Idempotency keys (spec 4.2, 7.2, 10.2 idempotensi.test.ts). The ledger action of milestone 1b is
// buka_sesi_kas (simpan_nota comes with the cashier core); its sesi_kas id plays the part of the nota number.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type DbUji, PERAN_PENULIS_UJI } from "./hitung-bantu.ts";
import { CV, KASIR, PEMILIK, SENIOR, TOKO2, aksi, hitungBaris, isiUji, kunciBaru } from "./isi-uji.ts";

let db: DbUji;
let k: pg.Client;
let penulis: pg.Client;
beforeAll(async () => {
  db = await isiUji("idempotensi");
  k = db.klien;
  penulis = await db.bukaSebagai(PERAN_PENULIS_UJI);
});
afterAll(async () => {
  await db?.tutup();
});

/** Closes any open session of a store, so buka_sesi_kas can save again (a direct write inside a routine). */
async function tutupSesi(toko: string) {
  await k.query("BEGIN");
  await k.query("SELECT set_config('pos.rutin', 'uji', true)");
  await k.query(`UPDATE sesi_kas SET toko_terbuka = NULL, ditutup_oleh = $2, ditutup_pada = dibuka_pada + interval '1 hour',
    uang_seharusnya = modal_awal, uang_dihitung = modal_awal, selisih = 0 WHERE toko_terbuka = $1`, [toko, PEMILIK]);
  await k.query("COMMIT");
}

describe("replay", () => {
  it("returns a byte-identical answer with ulangan true and writes no new ledger row", async () => {
    const kunci = kunciBaru();
    const m = { versi: 1, modal_awal: 300000 };
    const a = await aksi(penulis, KASIR, CV, "buka_sesi_kas", m, { kunci });
    expect(a.ok).toBe(true);
    const sesi = await hitungBaris(k, "sesi_kas");
    const audit = await hitungBaris(k, "log_audit");
    const b = await aksi(penulis, KASIR, CV, "buka_sesi_kas", m, { kunci });
    expect(b).toEqual({ ...a, ulangan: true });
    expect(JSON.stringify({ ...b, ulangan: false })).toBe(JSON.stringify(a));
    expect(await hitungBaris(k, "sesi_kas")).toBe(sesi);
    expect(await hitungBaris(k, "log_audit")).toBe(audit);
    const r = await k.query("SELECT hasil, kunci_tetap FROM permintaan_aksi WHERE kunci = $1 ORDER BY dibuat_pada, hasil", [kunci]);
    expect(r.rows.map((x) => x.hasil).sort()).toEqual(["ok", "ulangan"]);
    expect(r.rows.filter((x) => x.kunci_tetap).length).toBe(1);
    await tutupSesi(CV);
  });
});

describe("the same key with something else changed is KUNCI_SUDAH_DIPAKAI, logged", () => {
  it.each([
    ["the payload", { m: { versi: 1, modal_awal: 300001 } }],
    ["the store", { toko: TOKO2, uid: PEMILIK }],
    ["the action", { nama: "simpan_toko", uid: PEMILIK }],
    ["the user", { uid: SENIOR }],
  ])("%s", async (_n, ubah: { m?: object; toko?: string; nama?: string; uid?: string }) => {
    const kunci = kunciBaru();
    const m = { versi: 1, modal_awal: 300000 };
    expect((await aksi(penulis, KASIR, CV, "buka_sesi_kas", m, { kunci })).ok).toBe(true);
    const j = await aksi(penulis, ubah.uid ?? KASIR, ubah.toko ?? CV, ubah.nama ?? "buka_sesi_kas", ubah.m ?? m, { kunci });
    expect(j).toMatchObject({ ok: false, kode: "KUNCI_SUDAH_DIPAKAI" });
    const g = await k.query("SELECT kode FROM daftar_galat WHERE id = $1", [j.ref_galat]);
    expect(g.rows[0].kode).toBe("KUNCI_SUDAH_DIPAKAI");
    const p = await k.query("SELECT hasil FROM permintaan_aksi WHERE kunci = $1 AND hasil <> 'ok'", [kunci]);
    expect(p.rows[0].hasil).toBe("kunci_bentrok");
    await tutupSesi(CV);
  });
});

describe("only an ok answer is final", () => {
  it("a refusal, then the same key with a fixed payload, saves", async () => {
    const kunci = kunciBaru();
    const salah = await aksi(penulis, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: -5 }, { kunci });
    expect(salah.kode).toBe("MUATAN_TIDAK_VALID");
    const benar = await aksi(penulis, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, { kunci });
    expect(benar).toMatchObject({ ok: true, ulangan: false });
    // and now it is final
    expect((await aksi(penulis, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, { kunci })).ulangan).toBe(true);
    await tutupSesi(CV);
  });
});

describe("route B simulation (direct slip insert, jalur B)", () => {
  it("a slip and its duplicate give hasil ok then ulangan with the same session id", async () => {
    const kunci = kunciBaru();
    const slip = () => ({ id: kunciBaru(), kunci, aksi: "buka_sesi_kas", toko_id: CV, uid_pemanggil: KASIR, jalur: "B",
      muatan: { versi: 1, modal_awal: 300000 } });
    const sisip = (b: object) => penulis.query(
      "INSERT INTO permintaan_aksi SELECT * FROM jsonb_populate_record(NULL::permintaan_aksi, $1::jsonb) RETURNING hasil, jawaban",
      [JSON.stringify(b)]);
    const a = (await sisip(slip())).rows[0];
    const b = (await sisip(slip())).rows[0];
    expect([a.hasil, b.hasil]).toEqual(["ok", "ulangan"]);
    expect(b.jawaban.data.sesi_kas.id).toBe(a.jawaban.data.sesi_kas.id);
    expect(await hitungBaris(k, "sesi_kas", "id = $1", [a.jawaban.data.sesi_kas.id])).toBe(1);
    // the same key through route A replays the slip's answer
    expect((await aksi(penulis, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, { kunci })).data.sesi_kas.id)
      .toBe(a.jawaban.data.sesi_kas.id);
    await tutupSesi(CV);
  });
});

describe("secret payloads (simpan_pin) are replayed by their stub", () => {
  it("the same hash with the same key replays; another hash with the same key is KUNCI_SUDAH_DIPAKAI; no copy is kept", async () => {
    const h1 = `v1$${"a".repeat(22)}$${"b".repeat(43)}`;
    const h2 = `v1$${"a".repeat(22)}$${"c".repeat(43)}`;
    const kunci = kunciBaru();
    expect((await aksi(k, KASIR, CV, "simpan_pin", { versi: 1, pin_hash: h1 }, { kunci, jalur: "T" })).ok).toBe(true);
    expect((await aksi(k, KASIR, CV, "simpan_pin", { versi: 1, pin_hash: h1 }, { kunci, jalur: "T" })).ulangan).toBe(true);
    expect((await aksi(k, KASIR, CV, "simpan_pin", { versi: 1, pin_hash: h2 }, { kunci, jalur: "T" })).kode).toBe("KUNCI_SUDAH_DIPAKAI");
    const r = await k.query("SELECT muatan::text AS m FROM permintaan_aksi WHERE kunci = $1", [kunci]);
    for (const x of r.rows) expect(x.m).not.toContain("bbbb");
    const g = await k.query("SELECT count(*)::int AS n FROM daftar_galat WHERE kunci = $1 AND muatan::text LIKE '%cccc%'", [kunci]);
    expect(g.rows[0].n).toBe(0);
  });
});
