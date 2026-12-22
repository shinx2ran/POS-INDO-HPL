// [rev 3.54] (PLAN.md R2g) A seeded random cashier over the till, the print view and "Proyek & Komisi", with answers that come late, get lost, or
// requests that never arrive. After every step: a nota or a held cart carries the project and the tukang that were on the screen when it was sent,
// a resumed cart shows what was held, a late answer puts no name on a cart by itself, no second payment is sent for one that is not settled, and
// nobody is paid more than his notas (nor more for a nota than its commission), also while another till pays the same people (decisions 413, 414). A failure names its seed and its steps. Every name is invented.
import { potongKomisi } from "@pos/hitung";
import { act, cleanup, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GalatTransport } from "../src/data/adapter.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { CV } from "./bantu.ts";
import { ANDI, FEB, type M, orang, pasang, siap, UJANG } from "./tukang-bantu.tsx";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); pengaturanKirim.opsi = { jeda: [0, 0, 0], acak: () => 0 }; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); pengaturanKirim.opsi = {}; sessionStorage.clear(); });

const LANGKAH = 130;
const acakDari = (s: number) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** What may be pressed (the whole text of a button, link or tab), and how often it is chosen. */
const TOMBOL: [RegExp, number][] = [
  [/^Proses \(F9\)$/, 6], [/^(Proyek|Tukang|Ganti proyek|Ganti tukang)$/, 3], [/^Proyek baru$/, 3], [/^(Pak Andi|Bang Ujang|CV Contoh Interior)/, 6], [/^Rumah Acak/, 6],
  [/^(Tanpa tukang|Tanpa proyek|Tanpa proyek dan tukang|Pilih tukang|Pilih proyek)$/, 1], [/^(Coba lagi|Periksa nota ini|Kirim ulang)$/, 4], [/^Kosongkan$/, 0.3],
  [/^Tahan$/, 5], [/^Ditahan \(/, 3], [/^Lanjutkan$/, 6], [/^Simpan$/, 5], [/^(Batal|Tutup|Oke|Nanti)$/, 1.2],
  [/^Buka$/, 14], [/^Bayar dari laci$/, 16], [/^Bayar$/, 8], [/^Pastikan pembayaran$/, 5], [/^Kembali$/, 2], [/^Surat jalan$/, 0.5],
  [/^(Kasir|Proyek & Komisi)$/, 1], [/^Belum dibayar$/, 4],
];

async function main(benih: number): Promise<{ nota: number; bayar: number; lain: number; tahan: number; hilang: number }> {
  const acak = acakDari(benih);
  const jejak: string[] = [];
  const a: AdapterPalsu = await siap();
  const isi = a as unknown as { nota: (M & { id: string; proyek_id: string | null; komisi: { penerima_id: string; jumlah: number } | null })[]; proyek: { id: string; nama: string }[]; pelanggan: { id: string; nama: string }[] };
  Object.assign(orang(a, UJANG), { jenisIdentitas: "nik", nomorIdentitas: "3209876543210001", syarat: structuredClone(orang(a, ANDI).syarat) });
  for (const [nama, tukang] of [["Rumah Acak Satu", ANDI], ["Rumah Acak Dua", UJANG]]) await a.aksiSekali("simpan_proyek", CV, kunciBaru(), { versi: 1, proyek: { nama, tukang_id: tukang } });
  const namaProyek = (id: unknown) => (id ? isi.proyek.find((p) => p.id === id)!.nama : null);
  const namaOrang = (id: unknown) => (id ? isi.pelanggan.find((p) => p.id === id)!.nama : null);
  const salah = (apa: string) => new Error(`seed ${benih}: ${apa}\n${jejak.slice(-25).join("\n")}`);
  let galat: Error | null = null;

  const teks = (id: string) => document.querySelector(`[data-testid="${id}"]`)?.textContent ?? null;
  const tampak = () => ({ proyek: teks("proyek"), tukang: teks("komisi-untuk") });
  const sama = (x: { proyek: string | null; tukang: string | null }, y: typeof x) => x.proyek === y.proyek && x.tukang === y.tukang;

  // ---- the connection: per request key it is quick, late, answered but lost, or lost on its way; the fifth try and later get through ----
  const nasib = new Map<string, { cara: "cepat" | "lambat" | "hilang" | "tak sampai"; kali: number }>();
  const tertahan: (() => void)[] = [];
  const belumPasti = new Map<string, { penerima: unknown; nota: unknown }>();
  let hilang = 0;
  let ditahan: { proyek: string | null; tukang: string | null } | null = null;
  const asli = a.aksiSekali.bind(a);
  vi.spyOn(a, "aksiSekali").mockImplementation(async (aksi, toko, kunci, muatan) => {
    const m = muatan as M;
    if (aksi === "simpan_nota" || aksi === "tahan_nota") {
      const x = (aksi === "tahan_nota" ? m.keranjang : m) as M;
      const kirim = { proyek: namaProyek(x.proyek_id), tukang: namaOrang((x.komisi as M | null)?.penerima_id) };
      if (ditahan && !sama(kirim, ditahan)) galat ??= salah(`${aksi} sends ${JSON.stringify(kirim)} of a resumed cart that held ${JSON.stringify(ditahan)}`);
      if (!sama(kirim, tampak())) galat ??= salah(`${aksi} sends ${JSON.stringify(kirim)}, the screen shows ${JSON.stringify(tampak())}`);
    }
    if (aksi === "bayar_komisi" && !belumPasti.has(kunci)) {
      for (const b of belumPasti.values()) {
        if (b.penerima === m.penerima_id && (m.nota_id === null || b.nota === m.nota_id)) galat ??= salah("a second payment beside one that is not settled");
      }
    }
    if (aksi === "bayar_komisi" && m.nota_id === null && !nasib.has(kunci)) {
      const terlihat = Number((teks("saldo-dialog") ?? "").replace(/\D/g, ""));
      if (m.saldo_tampil !== terlihat) galat ??= salah(`a payment sends the balance ${String(m.saldo_tampil)}, the screen shows ${terlihat}`);
    }
    let n = nasib.get(kunci);
    // (what this is about goes wrong more often than the rest)
    const cepat = aksi === "bayar_komisi" ? 0.25 : aksi === "simpan_proyek" ? 0.1 : 0.65;
    if (!n) nasib.set(kunci, n = { cara: acak() < cepat ? "cepat" : acak() < (aksi === "simpan_proyek" ? 0.85 : 0.4) ? "lambat" : acak() < 0.6 ? "hilang" : "tak sampai", kali: 0 });
    n.kali++;
    if (aksi === "bayar_komisi") belumPasti.set(kunci, { penerima: m.penerima_id, nota: m.nota_id });
    if (n.kali <= 4 && n.cara === "tak sampai") { hilang++; throw new GalatTransport("putus", "unavailable", null); }
    const j = await asli(aksi, toko, kunci, muatan);
    if (n.kali <= 4 && n.cara === "hilang") { hilang++; throw new GalatTransport("putus", "unavailable", null); }
    if (n.kali === 1 && n.cara === "lambat") await new Promise<void>((r) => { tertahan.push(r); });
    belumPasti.delete(kunci);
    if (aksi === "lanjutkan_nota_ditahan" && j.ok) {
      const x = (j.data as { nota_ditahan: { keranjang: M } }).nota_ditahan.keranjang;
      ditahan = { proyek: namaProyek(x.proyek_id), tukang: namaOrang((x.komisi as M | null)?.penerima_id) };
    }
    return j;
  });
  let bacaPutus = false;   // an outage of the reads by id, long enough to outlast their tries
  for (const baca of ["proyekById", "pelangganById", "pajakKasir"] as const) {
    const f = (a[baca] as (...x: unknown[]) => Promise<unknown>).bind(a);
    vi.spyOn(a, baca).mockImplementation((async (...x: unknown[]) => {
      if (acak() < 0.15 || (bacaPutus && baca !== "pajakKasir")) throw new Error("putus");
      if (acak() < 0.3) await new Promise((r) => setTimeout(r, 60));
      return f(...x);
    }) as never);
  }

  // ---- the cashier ----
  const bisa = (e: Element) => !e.matches(":disabled") && !e.closest("[hidden]") && !e.closest("[inert]");
  const napas = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
  const ketik = (e: Element, nilai: string) => { fireEvent.change(e, { target: { value: nilai } }); };
  const periksa = () => {
    if (galat) throw galat;
    const notas = isi.nota.filter((n) => n.komisi);
    const bayar = a.komisi.daftarBayar(CV) as unknown as { penerimaId: string; notaId: string | null; bruto: number }[];
    const jumlah = (x: number[]) => x.reduce((p, q) => p + q, 0);
    for (const n of notas) if (jumlah(bayar.filter((b) => b.notaId === n.id).map((b) => Number(b.bruto))) > n.komisi!.jumlah) throw salah("more was paid for a nota than its commission");
    for (const p of new Set(bayar.map((b) => b.penerimaId))) {
      if (jumlah(bayar.filter((b) => b.penerimaId === p).map((b) => Number(b.bruto))) > jumlah(notas.filter((n) => n.komisi!.penerima_id === p).map((n) => n.komisi!.jumlah))) throw salah("more was paid than the balance");
    }
  };

  const layar = pasang(a);
  await napas(200);
  let baru = 0;
  let lain = 0;
  for (let i = 0; i < LANGKAH; i++) {
    const dialog = [...document.querySelectorAll('[role="dialog"]')].filter(bisa).at(-1) ?? null;
    const akar: ParentNode = dialog ?? document;
    const cari = akar.querySelector('input[aria-label="Cari barang"]');
    const pilihan: [string, number, () => void | Promise<void>][] = [["wait", 1, () => {}], [`reads ${bacaPutus ? "work" : "fail"}`, bacaPutus ? 0.6 : 0.8, () => { bacaPutus = !bacaPutus; }]];
    if (tertahan.length) {
      pilihan.push(["late answers land", 3, async () => {
        const [sebelum, tenang] = [tampak(), !dialog && !document.body.textContent!.includes("Memuat proyek dan tukang")];
        for (const f of tertahan.splice(0)) f();
        await napas(80);
        const s = tampak();
        if (tenang && !ditahan && ((s.proyek && s.proyek !== sebelum.proyek) || (s.tukang && s.tukang !== sebelum.tukang))) throw salah(`a late answer put ${JSON.stringify(s)} on the cart`);
      }]);
    }
    const berutang = [ANDI, UJANG].filter((x) => a.komisi.saldo(CV, x) >= 1);
    if (berutang.length) {
      pilihan.push(["another till pays", 0.6, async () => {
        const penerima = berutang[Math.floor(acak() * berutang.length)]!;
        const saldo = a.komisi.saldo(CV, penerima);
        const bruto = acak() < 0.5 ? saldo : Math.max(1, Math.floor(saldo / 2));
        const j = await asli("bayar_komisi", CV, kunciBaru(), { versi: 1, penerima_id: penerima, bruto, tempat: "laci", nota_id: null, catatan: null, neto_tampil: potongKomisi(bruto, 50, 500).neto, saldo_tampil: saldo });
        if (!j.ok) throw salah(`the other till was refused: ${j.kode}`);
        lain++;
      }]);
    }
    if (cari && bisa(cari) && document.querySelectorAll('[data-testid="baris-keranjang"]').length < 1) pilihan.push(["add an item", 8, async () => { ketik(cari, "HPL-0001"); await napas(60); fireEvent.keyDown(cari, { key: "Enter" }); }]);
    if (dialog) pilihan.push(["Escape", 0.7, () => { fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" }); }]);
    pilihan.push(["F9", 0.7, () => { fireEvent.keyDown(document.activeElement ?? document.body, { key: "F9" }); }]);
    const nama = dialog?.querySelector('input[aria-label="Nama proyek"]') as HTMLInputElement | null;
    if (nama && !nama.value && bisa(nama)) pilihan.push(["type a project name", 12, () => { ketik(nama, `Rumah Acak Baru ${++baru}`); }]);
    if (dialog?.getAttribute("aria-label") === "Nama nota ditahan") pilihan.push(["give the hold name", 10, () => { ketik(dialog.querySelector("input")!, `Tahan ${i}`); }]);
    for (const e of akar.querySelectorAll('button, a, [role="tab"]')) {
      const t = (e.textContent ?? "").trim();
      const w = bisa(e) ? TOMBOL.find(([r]) => r.test(t))?.[1] : undefined;
      // a form that is sending is often closed, and an unsettled payment is often followed to its page
      const sering = (dialog && tertahan.length && /^(Batal|Tutup)$/.test(t)) || (belumPasti.size > 0 && /^(Kembali|Proyek & Komisi)$/.test(t))
        || (dialog?.getAttribute("aria-label") === "Nama nota ditahan" && t === "Tahan");
      if (w) pilihan.push([`press ${t.slice(0, 40)}`, sering ? 10 : w, () => { fireEvent.click(e); }]);
    }
    let r = acak() * pilihan.reduce((x, p) => x + p[1], 0);
    const pilih = pilihan.find((p) => (r -= p[1]) < 0) ?? pilihan[0]!;
    jejak.push(`${i} ${pilih[0]} [${JSON.stringify(tampak())}]`);
    await act(async () => { await pilih[2](); });
    await napas(acak() < 0.25 ? 170 : 8);
    // a cart taken back shows what was held, as soon as it is loaded (unless the cashier just said otherwise)
    if (ditahan) {
      const isiLayar = document.body.textContent!;
      if (/Kosongkan|Tanpa|press (Pak|Bang|CV|Rumah)/.test(pilih[0])) ditahan = null;
      else if (document.querySelector('[data-testid="baris-keranjang"]') && !isiLayar.includes("Memuat proyek dan tukang…") && !isiLayar.includes("tidak bisa dimuat.")) {
        if (!sama(ditahan, tampak())) throw salah(`held ${JSON.stringify(ditahan)}, resumed ${JSON.stringify(tampak())}`);
        ditahan = null;
      }
    }
    periksa();
  }
  for (const f of tertahan.splice(0)) f();
  await napas(20);
  periksa();
  layar.unmount();
  return { nota: isi.nota.length, bayar: a.komisi.daftarBayar(CV).length - lain, lain, tahan: a.log.filter((l) => l.aksi === "tahan_nota").length, hilang };
}

it("random cashiers with late, lost and undelivered answers: no commission on another cart, none lost unseen, none paid twice", async () => {
  const jumlah = { nota: 0, bayar: 0, lain: 0, tahan: 0, hilang: 0 };
  // two seeds in the suite; more by hand: BENIH=1,2,3 npx vitest run --project web web/test/komisi-kasir-acak.test.tsx
  for (const b of (process.env.BENIH ?? "101,102").split(",").map(Number)) {
    const h = await main(b);
    cleanup();
    vi.restoreAllMocks();
    sessionStorage.clear();
    for (const k of ["nota", "bayar", "lain", "tahan", "hilang"] as const) jumlah[k] += h[k];
  }
  if (process.env.BENIH) console.log(jumlah);
  // the walk did reach the till's saves and lost answers (how often depends a little on timing)
  expect(jumlah.nota).toBeGreaterThan(0);
  expect(jumlah.tahan).toBeGreaterThan(0);
  expect(jumlah.hilang).toBeGreaterThan(0);
}, 600_000);
