// The count assistant (spec 4.9, decisions 277 and 278): tanganiBacaBaris with fake requests against a test
// database for the link check (the very CariTautan SQL and buka_tautan_hitung), and a stand-in for the Anthropic
// client: no test calls the network. Every name is invented.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { logger } from "firebase-functions/logger";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type DbUji, PERAN_PENULIS_UJI } from "../../db/tests/hitung-bantu.ts";
import { BRG, CV, PEMILIK, SJ, aksiOk, isiUji, kunciBaru } from "../../db/tests/isi-uji.ts";
import { muatOk, muatanStok } from "../../db/tests/saldo-bantu.ts";
import {
  type KlienAsisten, MAKS_TOKEN_ASISTEN, MODEL_ASISTEN, PenghitungAsisten, type PermintaanBacaBaris, SKEMA_ASISTEN, periksaJawaban,
  susunDaftar, tanganiBacaBaris,
} from "../src/baca-baris-hitung.ts";
import { type PermintaanBuatTautan, type PortalBuatTautan, tanganiBuatTautan } from "../src/tautan-buat.ts";
import { type BarangTautan, PembatasTautan, type PortalTautan, tanganiTautan, type PermintaanTautan } from "../src/tautan-hitung.ts";

const AKAR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
let db: DbUji;
let k: pg.Client;
let penulis: pg.Client;
const PEPPER = randomBytes(32);
const ENV = { GCLOUD_PROJECT: "pos-uji" };
let portal: PortalTautan;
let portalBuat: PortalBuatTautan;
let op = "";
const KUNCI_API = "kunci-uji-bukan-rahasia-sk-0000";
const SQL_CARI_TAUTAN = (() => {
  const gql = fs.readFileSync(path.join(AKAR, "dataconnect", "connector", "server.gql"), "utf8");
  const blok = gql.slice(gql.indexOf("query CariTautan("));
  const m = /sql:\s*"([^"]+)"/.exec(blok.slice(0, blok.indexOf("\n}")));
  if (!m) throw new Error("CariTautan in server.gql has no native SQL");
  return m[1]!;
})();
const slip = async (aksi: string, uid: string, toko: string, kunci: string, muatan: unknown, jalur: "H" | "S") =>
  (await penulis.query("INSERT INTO permintaan_aksi SELECT * FROM jsonb_populate_record(NULL::permintaan_aksi, $1::jsonb) RETURNING jawaban",
    [JSON.stringify({ id: kunciBaru(), kunci, aksi, toko_id: toko, uid_pemanggil: uid, jalur, muatan, dibuat_pada: "2000-01-01T00:00:00Z" })]))
    .rows[0].jawaban;

beforeAll(async () => {
  db = await isiUji("fungsi_baca_baris");
  k = db.klien;
  penulis = await db.bukaSebagai(PERAN_PENULIS_UJI);
  portal = {
    async cariTautan(kodeHash, sekarang) {
      return (await k.query(SQL_CARI_TAUTAN, [kodeHash, sekarang])).rows[0] ?? null;
    },
    async ajukanAksiTautan(aksi, uid, toko, kunci, muatan) {
      return slip(aksi, uid, toko, kunci, muatan, "H");
    },
    async daftarBarangTautan(toko) {
      const r = await k.query(`SELECT b.id AS barang_id, b.kode, b.nama, b.kategori, b.qty_pecahan_boleh AS pecahan_boleh,
          coalesce((SELECT json_agg(json_build_object('satuan_jual_id', s.id, 'satuan', s.satuan, 'isi', s.isi::float8) ORDER BY s.urutan)
            FROM satuan_jual s WHERE s.barang_id = b.id AND s.aktif), '[]') AS satuan
        FROM barang b WHERE b.toko_id = $1 AND b.aktif ORDER BY b.kategori, b.kode LIMIT 5000`, [toko]);
      return r.rows as BarangTautan[];
    },
  };
  portalBuat = {
    async buatTautanServer(uid, toko, kunci, muatan) {
      return slip("buat_tautan_hitung", uid, toko, kunci, muatan, "S");
    },
    async tautanDariKunci(uid, toko, kunci) {
      const r = await k.query(`SELECT t.id FROM tautan_hitung t JOIN permintaan_aksi p ON p.id = t.permintaan_aksi_id
        WHERE p.kunci = $3::uuid AND p.toko_id = $2::uuid AND p.uid_pemanggil = $1::text AND p.aksi = 'buat_tautan_hitung'`, [uid, toko, kunci]);
      return r.rows[0]?.id ?? null;
    },
  };
  await muatOk(k, CV, muatanStok([{ kode: "UJI-TRP9", qty: "20", biaya: 150000 }]));
  op = (await aksiOk(k, PEMILIK, CV, "mulai_opname", { versi: 1, jenis: "stok", area: ["Rak A", "Rak X"], judul: "Opname asisten uji" },
    { jalur: "T" })).data.stok_opname.id;
});
afterAll(async () => {
  await db?.tutup();
});

const ANGGOTA = (uid: string) => ({ uid, token: { pos_anggota: true } }) as unknown as PermintaanBuatTautan["auth"];
const rahasia = () => randomBytes(32).toString("base64url");
const tautanBaru = async (data: Record<string, unknown> = {}) => {
  const h = await tanganiBuatTautan({ auth: ANGGOTA(PEMILIK), data: { toko: CV, kunci: kunciBaru(), stok_opname_id: op, nama_penghitung: "Penghitung Asisten",
    area: ["Rak A", "Rak X"], hitung_ulang: true, ...data } }, portalBuat, PEPPER, { env: ENV });
  expect(h.jawaban.ok, h.jawaban.kode).toBe(true);
  return { id: (h.jawaban.data as { tautan_hitung: { id: string } }).tautan_hitung.id, kode: h.tautan!.split("#k=")[1]! };
};
const longgar = () => new PembatasTautan(1e9, 1e9, 1e9);

/** What the stand-in client was asked, and what it answers. */
function klienPalsu(jawab: unknown, stop: string | null = "end_turn") {
  const diminta: unknown[] = [];
  const dibuat: string[] = [];
  const klien = (kunciApi: string): KlienAsisten => {
    dibuat.push(kunciApi);
    return {
      messages: {
        create: async (p) => {
          diminta.push(p);
          if (jawab instanceof Error) throw jawab;
          return { content: [{ type: "text", text: typeof jawab === "string" ? jawab : JSON.stringify(jawab), citations: null }], stop_reason: stop } as never;
        },
      },
    };
  };
  return { klien, diminta, dibuat };
}
const minta = (data: Record<string, unknown>, opsi: { kunciApi?: string; klien: (k: string) => KlienAsisten; penghitung?: PenghitungAsisten; origin?: string }) =>
  tanganiBacaBaris({ data, rawRequest: { ip: "203.0.113.5", ...(opsi.origin ? { headers: { origin: opsi.origin } } : {}) } } as PermintaanBacaBaris, portal, PEPPER,
    opsi.kunciApi ?? KUNCI_API, { pembatas: longgar(), env: ENV, klien: opsi.klien, ...(opsi.penghitung ? { penghitung: opsi.penghitung } : {}) });
const model = (hasil: unknown[]) => ({ hasil });

describe("the link is the permission", () => {
  it("a good link, a good answer: proposals come back read, in the request's order, and Claude was asked once", async () => {
    const t = await tautanBaru();
    const c = klienPalsu(model([
      { baris: 1, usulan: [{ kode: "UJI-TRP9", area: "Rak X", qty: "5" }], pertanyaan: null },
      { baris: 2, usulan: [{ kode: "UJI-KBL", area: null, qty: "12" }], pertanyaan: null },
    ]));
    const h = await minta({ kode: t.kode, perangkat: rahasia(), baris: ["lima triplek di rak x", "kabel 12"] }, c);
    expect(h).toEqual({ ok: true, hasil: [
      { baris: 1, usulan: [{ kode: "UJI-TRP9", area: "Rak X", qty: "5" }], pertanyaan: null },
      { baris: 2, usulan: [{ kode: "UJI-KBL", area: null, qty: "12" }], pertanyaan: null },
    ] });
    expect(c.diminta).toHaveLength(1);
    expect(c.dibuat).toEqual([KUNCI_API]);
  });
  it("the request to Claude: model, ceiling, thinking off, structured output, rules, the link's areas and items (code, name, base unit) and the lines", async () => {
    const t = await tautanBaru();
    const c = klienPalsu(model([]));
    await minta({ kode: t.kode, perangkat: rahasia(), baris: ["dua   triplek\tdi rak a"] }, c);
    const p = c.diminta[0] as { model: string; max_tokens: number; thinking: unknown; output_config: { effort: string; format: { type: string; schema: unknown } };
      system: { type: string; text: string; cache_control?: unknown }[]; messages: { role: string; content: string }[] };
    expect(p.model).toBe("claude-haiku-5-5");
    expect(MODEL_ASISTEN).toBe("claude-haiku-5-5");
    expect(p.max_tokens).toBe(MAKS_TOKEN_ASISTEN);
    expect(p.thinking).toEqual({ type: "disabled" });
    expect(p.output_config.format).toEqual({ type: "json_schema", schema: SKEMA_ASISTEN });
    expect(p.system[0]!.text).toMatch(/never invent a code/i);
    expect(p.system[0]!.text).toMatch(/Never invent, guess, add up or convert a number/);
    expect(p.system[1]!.text).toContain("- Rak A\n- Rak X");
    expect(p.system[1]!.text).toContain("UJI-TRP9 | Triplek Uji 9 mm | lembar");
    expect(p.system[1]!.text).toContain("UJI-KBL | Kabel Uji 2x1,5 | meter");
    expect(p.system[1]!.text).not.toContain("Cat Uji");                      // the other store's item
    expect(p.system[1]!.cache_control).toEqual({ type: "ephemeral" });
    expect(p.messages).toEqual([{ role: "user", content: "Lines to read:\n1: dua triplek di rak a" }]);
    // nothing but code, name and unit of an item: not a price, a cost, a stock, a category or an id
    const daftar = p.system[1]!.text;
    expect(daftar).not.toMatch(/120000|150000|harga|biaya|stok|Triplek\b(?! Uji)|Listrik/i);
    expect(daftar).not.toContain(BRG.trip);
    expect(SJ.trip_lembar).toBeTruthy();
  });
  it("an unknown code, a withdrawn link: TAUTAN_TIDAK_BERLAKU, and Claude is never reached", async () => {
    const c = klienPalsu(model([]));
    const a = await minta({ kode: rahasia(), perangkat: rahasia(), baris: ["x 1"] }, c);
    expect(a).toMatchObject({ ok: false, kode: "TAUTAN_TIDAK_BERLAKU", pesan: "Tautan hitung tidak berlaku" });
    const t = await tautanBaru();
    await aksiOk(k, PEMILIK, CV, "tarik_tautan_hitung", { versi: 1, tautan_hitung_id: t.id });
    expect(await minta({ kode: t.kode, perangkat: rahasia(), baris: ["x 1"] }, c)).toMatchObject({ ok: false, kode: "TAUTAN_TIDAK_BERLAKU" });
    expect(c.dibuat).toEqual([]);
  });
  it("a used link: the database's own TAUTAN_SUDAH_DIPAKAI; Claude is never reached", async () => {
    const t = await tautanBaru();
    const perangkat = rahasia();
    const pakai = await tanganiTautan({ data: { metode: "kirim", kode: t.kode, perangkat, kunci: kunciBaru(), waktu_kirim_ponsel: new Date().toISOString(),
      baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "3", area: "Rak A", diketik_pada: new Date().toISOString() }] },
      rawRequest: { ip: "203.0.113.9" } } as PermintaanTautan, portal, PEPPER, { pembatas: longgar(), env: ENV });
    expect(pakai.jawaban.ok, pakai.jawaban.kode).toBe(true);
    const c = klienPalsu(model([]));
    expect(await minta({ kode: t.kode, perangkat, baris: ["x 1"] }, c)).toMatchObject({ ok: false, kode: "TAUTAN_SUDAH_DIPAKAI" });
    expect(c.dibuat).toEqual([]);
  });
  it("a link bound to the first phone refuses another phone (TAUTAN_PERANGKAT_LAIN)", async () => {
    const t = await tautanBaru({ ikat_ponsel: true });
    const c = klienPalsu(model([{ baris: 1, usulan: [], pertanyaan: null }]));
    const pertama = rahasia();
    expect((await minta({ kode: t.kode, perangkat: pertama, baris: ["x 1"] }, c)).ok).toBe(true);
    expect(await minta({ kode: t.kode, perangkat: rahasia(), baris: ["x 1"] }, c)).toMatchObject({ ok: false, kode: "TAUTAN_PERANGKAT_LAIN" });
  });
  it("a closed count kills its unused links: TAUTAN_TIDAK_BERLAKU", async () => {
    const t = await tautanBaru();
    await aksiOk(k, PEMILIK, CV, "tutup_hitung_opname", { versi: 1, stok_opname_id: op, buka_lagi: false }, { jalur: "T" });
    try {
      const c = klienPalsu(model([]));
      expect(await minta({ kode: t.kode, perangkat: rahasia(), baris: ["x 1"] }, c)).toMatchObject({ ok: false, kode: "TAUTAN_TIDAK_BERLAKU" });
      expect(c.dibuat).toEqual([]);
    } finally {
      await aksiOk(k, PEMILIK, CV, "tutup_hitung_opname", { versi: 1, stok_opname_id: op, buka_lagi: true }, { jalur: "T" });
    }
  });
  it("a browser origin that is not the app's is refused before anything is looked up", async () => {
    const t = await tautanBaru();
    const c = klienPalsu(model([]));
    await expect(minta({ kode: t.kode, perangkat: rahasia(), baris: ["x 1"] }, { ...c, origin: "https://contoh.invalid" })).rejects.toMatchObject({ code: "permission-denied" });
    expect(c.dibuat).toEqual([]);
  });
});

describe("caps", () => {
  it("at most 20 lines of 300 characters per call; nothing else about the body is guessed", async () => {
    const t = await tautanBaru();
    const c = klienPalsu(model([]));
    const sah = Array.from({ length: 20 }, (_, i) => `triplek ${i}`);
    expect((await minta({ kode: t.kode, perangkat: rahasia(), baris: sah }, c)).ok).toBe(true);
    await expect(minta({ kode: t.kode, perangkat: rahasia(), baris: [...sah, "satu lagi"] }, c)).rejects.toMatchObject({ code: "invalid-argument" });
    await expect(minta({ kode: t.kode, perangkat: rahasia(), baris: ["a".repeat(301)] }, c)).rejects.toMatchObject({ code: "invalid-argument" });
    expect((await minta({ kode: t.kode, perangkat: rahasia(), baris: ["a".repeat(300)] }, c)).ok).toBe(true);
    await expect(minta({ kode: t.kode, perangkat: rahasia(), baris: [] }, c)).rejects.toMatchObject({ code: "invalid-argument" });
    await expect(minta({ kode: t.kode, perangkat: rahasia(), baris: ["   "] }, c)).rejects.toMatchObject({ code: "invalid-argument" });
    await expect(minta({ kode: "pendek", perangkat: rahasia(), baris: ["x"] }, c)).rejects.toMatchObject({ code: "invalid-argument" });
  });
  it("at most 200 calls per link: the 201st is ASISTEN_BATAS without a call to Claude; another link is not touched", async () => {
    const t = await tautanBaru();
    const t2 = await tautanBaru();
    const p = new PenghitungAsisten();
    expect(p.maks).toBe(200);
    const c = klienPalsu(model([]));
    for (let i = 0; i < 200; i++) expect((await minta({ kode: t.kode, perangkat: rahasia(), baris: ["x 1"] }, { ...c, penghitung: p })).ok).toBe(true);
    expect(c.diminta).toHaveLength(200);
    const lebih = await minta({ kode: t.kode, perangkat: rahasia(), baris: ["x 1"] }, { ...c, penghitung: p });
    expect(lebih).toEqual({ ok: false, kode: "ASISTEN_BATAS", pesan: "Batas pemakaian asisten untuk tautan ini sudah tercapai" });
    expect(c.diminta).toHaveLength(200);
    expect((await minta({ kode: t2.kode, perangkat: rahasia(), baris: ["x 1"] }, { ...c, penghitung: p })).ok).toBe(true);
  }, 60_000);
  it("a call refused before Claude (a dead link, no key) does not use up the link's calls", async () => {
    const t = await tautanBaru();
    const p = new PenghitungAsisten(1);
    const c = klienPalsu(model([]));
    await minta({ kode: t.kode, perangkat: rahasia(), baris: ["x 1"] }, { ...c, penghitung: p, kunciApi: "" });
    expect((await minta({ kode: t.kode, perangkat: rahasia(), baris: ["x 1"] }, { ...c, penghitung: p })).ok).toBe(true);
    expect(await minta({ kode: t.kode, perangkat: rahasia(), baris: ["x 1"] }, { ...c, penghitung: p })).toMatchObject({ kode: "ASISTEN_BATAS" });
  });
});

describe("no key, a refusal, a cut-off answer, a failure", () => {
  it.each(["", "   "])("a key of %j: ASISTEN_TIDAK_TERSEDIA, the client is not even made", async (kunciApi) => {
    const t = await tautanBaru();
    const c = klienPalsu(model([]));
    expect(await minta({ kode: t.kode, perangkat: rahasia(), baris: ["x 1"] }, { ...c, kunciApi })).toEqual({ ok: false, kode: "ASISTEN_TIDAK_TERSEDIA", pesan: "Asisten hitung belum aktif" });
    expect(c.dibuat).toEqual([]);
  });
  it("a dead link is still refused with the link's code when there is no key (the link is checked first)", async () => {
    const c = klienPalsu(model([]));
    expect(await minta({ kode: rahasia(), perangkat: rahasia(), baris: ["x 1"] }, { ...c, kunciApi: "" })).toMatchObject({ kode: "TAUTAN_TIDAK_BERLAKU" });
  });
  it.each(["refusal", "max_tokens"])("stop_reason %s: the lines stay 'belum terbaca' (ok, no proposals), even if the text holds some", async (stop) => {
    const t = await tautanBaru();
    const c = klienPalsu(model([{ baris: 1, usulan: [{ kode: "UJI-TRP9", area: "Rak A", qty: "5" }], pertanyaan: null }]), stop);
    expect(await minta({ kode: t.kode, perangkat: rahasia(), baris: ["a", "b"] }, c)).toEqual({ ok: true, hasil: [
      { baris: 1, usulan: [], pertanyaan: null }, { baris: 2, usulan: [], pertanyaan: null }] });
  });
  it.each([["not json at all"], [""], [JSON.stringify({ hasil: "x" })], [JSON.stringify([1, 2])]])("an answer that is not the schema (%j): no proposals", async (teks) => {
    const t = await tautanBaru();
    expect(await minta({ kode: t.kode, perangkat: rahasia(), baris: ["a"] }, klienPalsu(teks))).toEqual({ ok: true, hasil: [{ baris: 1, usulan: [], pertanyaan: null }] });
  });
  it("Claude unreachable: GALAT_SISTEM, and neither the lines nor the key nor the error text are logged", async () => {
    const t = await tautanBaru();
    const info = vi.spyOn(logger, "info").mockImplementation(() => undefined);
    const err = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    try {
      const c = klienPalsu(new Error(`401 ${KUNCI_API} rahasia-baris-pelanggan`));
      expect(await minta({ kode: t.kode, perangkat: rahasia(), baris: ["rahasia-baris-pelanggan 5"] }, c)).toMatchObject({ ok: false, kode: "GALAT_SISTEM" });
      const semua = JSON.stringify([...info.mock.calls, ...err.mock.calls, ...warn.mock.calls]);
      expect(semua).not.toContain("rahasia-baris-pelanggan");
      expect(semua).not.toContain(KUNCI_API);
      expect(semua).not.toContain(t.kode);
      expect(info.mock.calls.some((x) => x[0] === "baca-baris")).toBe(true);
    } finally {
      info.mockRestore();
      err.mockRestore();
      warn.mockRestore();
    }
  });
});

describe("the answer is checked on the server (periksaJawaban)", () => {
  const barang: BarangTautan[] = [
    { barang_id: "1", kode: "AB-1", nama: "Satu", kategori: "x", nama_toqoo: null, pecahan_boleh: false, satuan: [{ satuan_jual_id: "s1", satuan: "lembar", isi: 1 }, { satuan_jual_id: "s1b", satuan: "ikat", isi: 10 }] },
    { barang_id: "2", kode: "AB-2", nama: "Dua", kategori: "x", nama_toqoo: null, pecahan_boleh: true, satuan: [{ satuan_jual_id: "s2", satuan: "meter", isi: 1 }] },
  ];
  const area = ["Rak A", "Rak X"];
  const cek = (hasil: unknown, n = 1) => periksaJawaban(JSON.stringify({ hasil }), n, area, barang);

  it("drops a code that is not in the list, an area that is not in the link, a quantity the page refuses", () => {
    const h = cek([{ baris: 1, usulan: [
      { kode: "AB-1", area: "Rak A", qty: "5" },        // kept
      { kode: "ZZ-9", area: "Rak A", qty: "5" },        // invented code
      { kode: "ab-1", area: "Rak A", qty: "5" },        // a code is not guessed from its case
      { kode: "AB-1", area: "Rak Q", qty: "5" },        // an area of no link
      { kode: "AB-1", area: "Gudang lain", qty: "5" },
      { kode: "AB-1", area: "Rak A", qty: "2,5" },      // a fraction of an item that takes none
      { kode: "AB-1", area: "Rak A", qty: "1.000" },    // thousands dot
      { kode: "AB-1", area: "Rak A", qty: "lima" },     // not a number
      { kode: "AB-1", area: "Rak A", qty: "" },
      { kode: "AB-1", area: "Rak A", qty: "-3" },
      { kode: "AB-2", area: null, qty: "2,5" },         // kept: a fraction of an item that takes it, no rack named
      { kode: "AB-2", area: "rak x", qty: 7 },          // kept: the area as the link names it, a number read as text
    ], pertanyaan: null }]);
    expect(h).toEqual([{ baris: 1, usulan: [
      { kode: "AB-1", area: "Rak A", qty: "5" }, { kode: "AB-2", area: null, qty: "2.5" }, { kode: "AB-2", area: "Rak X", qty: "7" }], pertanyaan: null }]);
  });
  it("a question keeps only candidate codes of the list, at most 5, none twice; a question with none is dropped", () => {
    const daftar = Array.from({ length: 8 }, (_, i) => ({ ...barang[0]!, barang_id: `x${i}`, kode: `C-${i}` }));
    const h = periksaJawaban(JSON.stringify({ hasil: [
      { baris: 1, usulan: [], pertanyaan: { teks: "Yang mana?", kandidat: ["C-0", "NOPE", "C-0", "C-1", "C-2", "C-3", "C-4", "C-5", "C-6"] } },
      { baris: 2, usulan: [], pertanyaan: { teks: "Yang mana?", kandidat: ["NOPE"] } },
      { baris: 3, usulan: [], pertanyaan: { teks: "  ", kandidat: ["C-0"] } },
    ] }), 3, area, daftar);
    expect(h[0]!.pertanyaan).toEqual({ teks: "Yang mana?", kandidat: ["C-0", "C-1", "C-2", "C-3", "C-4"] });
    expect(h[1]!.pertanyaan).toBeNull();
    expect(h[2]!.pertanyaan).toBeNull();
  });
  it("a line number that is out of range or repeated is ignored; a missing line is empty; the answer has one entry per line", () => {
    const h = cek([{ baris: 2, usulan: [{ kode: "AB-1", area: null, qty: "1" }], pertanyaan: null }, { baris: 2, usulan: [{ kode: "AB-1", area: null, qty: "9" }], pertanyaan: null },
      { baris: 0, usulan: [{ kode: "AB-1", area: null, qty: "3" }], pertanyaan: null }, { baris: 9, usulan: [], pertanyaan: null }, "junk"], 3);
    expect(h.map((x) => x.baris)).toEqual([1, 2, 3]);
    expect(h.map((x) => x.usulan.length)).toEqual([0, 1, 0]);
    expect(h[1]!.usulan[0]!.qty).toBe("1");
  });
  it("one malformed line does not spoil the others", () => {
    const h = cek([{ baris: 1, usulan: "oops", pertanyaan: 5 }, { baris: 2, usulan: [{ kode: "AB-1", area: null, qty: "4" }], pertanyaan: null }], 2);
    expect(h[0]).toEqual({ baris: 1, usulan: [], pertanyaan: null });
    expect(h[1]!.usulan).toHaveLength(1);
  });
  it("the item list sent to Claude is sorted and holds code, name, base unit only", () => {
    expect(susunDaftar(["Rak A"], [barang[1]!, barang[0]!])).toBe("Areas (racks) of this count:\n- Rak A\n\nItems (code | name | base unit):\nAB-1 | Satu | lembar\nAB-2 | Dua | meter");
  });
});
