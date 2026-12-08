// The count assistant's cheap checks and its one deadline (spec 4.9, decisions 277 and 278, [rev 3.13 review]):
// tanganiBacaBaris against a stand-in portal and a stand-in Claude client (no database, no network). It counts the
// writes (buka_tautan_hitung) the function makes and the calls it makes to Claude. Every name is invented.
import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import {
  type KlienAsisten, PenghitungAsisten, type PermintaanBacaBaris, klienNyata, kunciAda, tanganiBacaBaris,
} from "../src/baca-baris-hitung.ts";
import { PembatasTautan, type PortalTautan } from "../src/tautan-hitung.ts";

const KODE = "a".repeat(43);
const ENV = { GCLOUD_PROJECT: "pos-uji" };
const PEPPER = Buffer.alloc(32, 7);
const tidur = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function portalPalsu(opsi: { tunda?: number; bukaGagal?: string } = {}) {
  const hitung = { cari: 0, buka: 0, daftar: 0 };
  const portal: PortalTautan = {
    async cariTautan() {
      hitung.cari++;
      if (opsi.tunda) await tidur(opsi.tunda);
      return { id: "t1", toko_id: "s1" };
    },
    async ajukanAksiTautan() {
      hitung.buka++;
      if (opsi.tunda) await tidur(opsi.tunda);
      if (opsi.bukaGagal) return { ok: false, kode: opsi.bukaGagal, pesan: "x", ulangan: false, data: null, peringatan: [] } as never;
      return { ok: true, kode: null, data: { tautan: { area: ["Rak A"] } }, peringatan: [] } as never;
    },
    async daftarBarangTautan() {
      hitung.daftar++;
      return [];
    },
  };
  return { portal, hitung };
}
function klienPalsu(perilaku: (p: unknown, o?: { signal?: AbortSignal; timeout?: number }) => Promise<unknown> = async () => ({ content: [{ type: "text", text: '{"hasil":[]}' }], stop_reason: "end_turn" })) {
  const diminta: { signal?: AbortSignal; timeout?: number }[] = [];
  const klien = (): KlienAsisten => ({ messages: { create: async (p, o) => {
    diminta.push(o ?? {});
    return (await perilaku(p, o)) as never;
  } } });
  return { klien, diminta };
}
const minta = (portal: PortalTautan, kunciApi: string, opsi: Parameters<typeof tanganiBacaBaris>[4], perangkat = "b".repeat(43)) =>
  tanganiBacaBaris({ data: { kode: KODE, perangkat, baris: ["x 1"] }, rawRequest: { ip: "203.0.113.5", headers: {} } } as PermintaanBacaBaris, portal, PEPPER, kunciApi,
    { env: ENV, ...opsi });
const longgar = () => new PembatasTautan(1e9, 1e9, 1e9);

describe("cheap checks come before any database write", () => {
  it("500 calls of one link with a cap of 3: at most 3 buka_tautan_hitung writes and 3 calls to Claude", async () => {
    const { portal, hitung } = portalPalsu();
    const c = klienPalsu();
    const penghitung = new PenghitungAsisten(3);
    const pembatas = longgar();
    const kode: string[] = [];
    for (let i = 0; i < 500; i++) {
      try {
        const h = await minta(portal, "k", { pembatas, penghitung, klien: c.klien });
        kode.push(h.ok ? "ok" : h.kode);
      } catch (e) {
        kode.push((e as Error).message);
      }
    }
    expect(hitung.buka).toBeLessThanOrEqual(3);
    expect(c.diminta).toHaveLength(3);
    expect(kode.filter((x) => x === "ok")).toHaveLength(3);
    expect(kode.slice(3).every((x) => x === "ASISTEN_BATAS" || x === "SIBUK")).toBe(true);
  });
  it.each(["", "   ", "kosong", "KOSONG", "  Kosong \n"])("a key of %j: no write at all, ASISTEN_TIDAK_TERSEDIA, no client", async (kunciApi) => {
    const { portal, hitung } = portalPalsu();
    const c = klienPalsu();
    const h = await minta(portal, kunciApi, { pembatas: longgar(), klien: c.klien });
    expect(h).toMatchObject({ ok: false, kode: "ASISTEN_TIDAK_TERSEDIA" });
    expect(hitung.buka).toBe(0);
    expect(c.diminta).toHaveLength(0);
  });
  it("kunciAda: a real key is usable, the word kosong (any case, trimmed) and blanks are not", () => {
    expect(kunciAda("sk-uji-0000")).toBe(true);
    expect(kunciAda(" kosong\n")).toBe(false);
    expect(kunciAda("Kosong")).toBe(false);
    expect(kunciAda("")).toBe(false);
    expect(kunciAda("kosongkan")).toBe(true);
  });
  it("a dead link with no key is still refused with the link's code (the read-only link check comes first), with no write", async () => {
    const hitung = { buka: 0 };
    const portal: PortalTautan = { async cariTautan() { return null; }, async ajukanAksiTautan() { hitung.buka++; throw new Error("no"); }, async daftarBarangTautan() { return []; } };
    expect(await minta(portal, "", { pembatas: longgar() })).toMatchObject({ kode: "TAUTAN_TIDAK_BERLAKU" });
    expect(hitung.buka).toBe(0);
  });
  it("the call a database refusal turns away does not use up the link's calls", async () => {
    const { portal } = portalPalsu({ bukaGagal: "TAUTAN_SUDAH_DIPAKAI" });
    const penghitung = new PenghitungAsisten(1);
    for (let i = 0; i < 5; i++) {
      expect(await minta(portal, "k", { pembatas: longgar(), penghitung, klien: klienPalsu().klien })).toMatchObject({ kode: "TAUTAN_SUDAH_DIPAKAI" });
    }
    expect(penghitung.masuk("t1")).toBe("ok");
  });
});

describe("a rate limit per link, like tautanHitung's opens", () => {
  it("100 calls within 10 minutes of a link with a high cap: at most 30 writes, then SIBUK", async () => {
    const { portal, hitung } = portalPalsu();
    const c = klienPalsu();
    const pembatas = longgar();
    expect(pembatas.maksBuka).toBe(30);
    const penghitung = new PenghitungAsisten(1000);
    const kode: string[] = [];
    for (let i = 0; i < 100; i++) {
      try {
        const h = await minta(portal, "k", { pembatas, penghitung, klien: c.klien, sekarang: () => 1_000_000 + i * 1000 });
        kode.push(h.ok ? "ok" : h.kode);
      } catch (e) {
        kode.push((e as Error).message);
      }
    }
    expect(hitung.buka).toBe(30);
    expect(c.diminta).toHaveLength(30);
    expect(kode.slice(30).every((x) => x === "SIBUK")).toBe(true);
    // the window moves on: 10 minutes after the first call, the link may be used again
    const h = await minta(portal, "k", { pembatas, penghitung, klien: c.klien, sekarang: () => 1_000_000 + 100 * 1000 + 10 * 60_000 });
    expect(h.ok).toBe(true);
  });
});

describe("a refused call counts as one failure of its IP", () => {
  const ipBlok = async (kunciApi: string, penghitung?: PenghitungAsisten) => {
    const { portal } = portalPalsu();
    const pembatas = new PembatasTautan(3, 1e9, 1e9);
    const c = klienPalsu();
    const kode: string[] = [];
    for (let i = 0; i < 6; i++) {
      try {
        const h = await minta(portal, kunciApi, { pembatas, klien: c.klien, ...(penghitung ? { penghitung } : {}) });
        kode.push(h.ok ? "ok" : h.kode);
      } catch (e) {
        kode.push((e as Error).message);
      }
    }
    return kode;
  };
  it("no key: after 3 refusals the IP is blocked (SIBUK)", async () => {
    expect(await ipBlok("")).toEqual(["ASISTEN_TIDAK_TERSEDIA", "ASISTEN_TIDAK_TERSEDIA", "ASISTEN_TIDAK_TERSEDIA", "SIBUK", "SIBUK", "SIBUK"]);
  });
  it("the link's cap reached: the refusals add up to a block of the IP", async () => {
    expect(await ipBlok("k", new PenghitungAsisten(1))).toEqual(["ok", "ASISTEN_BATAS", "ASISTEN_BATAS", "ASISTEN_BATAS", "SIBUK", "SIBUK"]);
  });
});

describe("one deadline for the database steps and Claude", () => {
  it("the SDK is made without retries", () => {
    expect((klienNyata("sk-uji-0000") as unknown as Anthropic).maxRetries).toBe(0);
  });
  it("Claude is given the time left as its timeout and a signal, which is aborted when the call runs out of time; the answer is GALAT_SISTEM", async () => {
    const { portal } = portalPalsu();
    const c = klienPalsu((_p, o) => new Promise((_r, tolak) => o?.signal?.addEventListener("abort", () => tolak(new Error("aborted")))));
    const t0 = Date.now();
    const h = await minta(portal, "k", { pembatas: longgar(), klien: c.klien, tenggatMs: 150 });
    expect(h).toMatchObject({ ok: false, kode: "GALAT_SISTEM" });
    expect(Date.now() - t0).toBeLessThan(400);
    expect(c.diminta).toHaveLength(1);
    expect(c.diminta[0]!.timeout).toBeGreaterThan(0);
    expect(c.diminta[0]!.timeout).toBeLessThanOrEqual(150);
    expect(c.diminta[0]!.signal?.aborted).toBe(true);
  });
  it("the database steps and the Claude call share the deadline: three steps of 60 ms with a deadline of 150 ms do not each get 150 ms", async () => {
    const { portal } = portalPalsu({ tunda: 60 });
    const c = klienPalsu(async () => { await tidur(60); return { content: [{ type: "text", text: '{"hasil":[]}' }], stop_reason: "end_turn" }; });
    const t0 = Date.now();
    let hasil = "";
    try {
      const h = await minta(portal, "k", { pembatas: longgar(), klien: c.klien, tenggatMs: 150 });
      hasil = h.ok ? "ok" : h.kode;
    } catch (e) {
      hasil = (e as Error).message;
    }
    expect(hasil).not.toBe("ok");
    expect(Date.now() - t0).toBeLessThan(230);
  });
  it("a call within its deadline is not hurt", async () => {
    const { portal } = portalPalsu();
    const c = klienPalsu();
    expect((await minta(portal, "k", { pembatas: longgar(), klien: c.klien, tenggatMs: 5000 })).ok).toBe(true);
    expect(c.diminta[0]!.signal?.aborted).toBe(false);
  });
});
