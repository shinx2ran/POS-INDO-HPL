// "Uji simpan serentak" (/uji-serentak, no menu entry): go-live check 2, "two cashiers saving at once on the practice copy", run by the owner
// from the practice app itself. It saves 13 small cash notas of one item through the route Kasir uses (kirimAksi over adapter.aksiSekali),
// several at the same instant, then reads the numbers, the stock and the drawer back and says LULUS, GAGAL or (when it cannot be judged) BELUM PASTI per line.
// It also answers 12.3 #4 (the isolation level of the hosted service): under REPEATABLE READ a save that waited for the store lock, or
// [rev 3.56] (decision 416) one whose picture of the books is older than the last save's commit (kunci_urut), fails without an answer and
// succeeds when the same key is sent again (4.2), so every failed attempt and every resend is counted and shown.
// The page ships in the same build as production, so the guard (`bolehUji`) decides everything: without it there is neither a read nor a button.
import type { Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "react-router";
import { type Adapter, GalatTransport } from "../data/adapter.ts";
import type { BarisKatalog, KeadaanLaci, Keanggotaan, NotaLengkap, SesiKas } from "../data/jenis.ts";
import { milliKeTeks } from "../data/kartu-stok.ts";
import { milliAman } from "../data/kembaran.ts";
import { hitungKeranjang, keranjangKosong, muatanNota, periksaQty, tambahBaris } from "../data/keranjang.ts";
import { kirimAksi, kunciBaru, type OpsiKirim, pesanJawaban } from "../data/kirim.ts";
import { bacaDenganUlang } from "../data/ulang.ts";
import { teksVersi } from "../data/versi.ts";
import { qtyTampil, rupiah, tanggalWib, waktuTampil } from "../data/waktu.ts";
import { useBaca } from "../komponen/kirim.ts";
import { useNiat } from "../komponen/niat.ts";
import { Kartu, Lencana } from "../komponen/tampil.tsx";
import { Judul, PesanInfo, Tombol } from "../komponen/umum.tsx";
import { useJagaTutup } from "../komponen/useJagaTutup.ts";
import { useApp } from "../konteks.tsx";

// ---- the guard ----
const TANDA_LATIHAN = "LATIHAN - BUKAN NOTA ASLI";
// A pattern, not a quoted string: the release's own check (tools/rilis.mjs periksaBuildWeb) refuses a build that holds
// the id of another cloud project between quotes, so a quoted production id here stopped every practice release.
const PROJEK_PRODUKSI = /^kasir-toko-ih$/;
/** The Firebase project of this build: the same value main.tsx gives to `Akar` (the context does not carry it). */
const projekAplikasi = (): string | undefined => import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined;
/** Only the owner, only in a store whose nota header is the practice one, and never in the production project. */
const bolehUji = (k: Keanggotaan | null): k is Keanggotaan =>
  k !== null && k.peran === "pemilik" && k.toko.namaNota === TANDA_LATIHAN && !PROJEK_PRODUKSI.test(projekAplikasi() ?? "");

// ---- the rounds ----
type Ronde = "A" | "B" | "C";
/** Quantities per cart, in the item's smallest selling unit; round C is one cart, sent twice under one key. */
const RONDE_A: readonly number[] = [1, 2];
const RONDE_B: readonly number[] = [1, 2, 1, 2, 1, 2, 1, 2, 1, 2];
const RONDE_C = 1;
const JUMLAH_NOTA = RONDE_A.length + RONDE_B.length + 1;
const JUMLAH_PERMINTAAN = JUMLAH_NOTA + 1;
const JUMLAH_SATUAN = [...RONDE_A, ...RONDE_B, RONDE_C].reduce((a, q) => a + q, 0);
/**
 * [rev 3.56] At most 12 tries. Under REPEATABLE READ all that waited for the store lock fail at the same commit and one of those that come back
 * wins, so the last of ten needs up to 9 resends when a save is slow. The wait before each resend is 300 ms plus a random 0-600 ms (the sender
 * multiplies `acak` by 500), so that the losers do not come back together: at most 9.9 s of waiting for one request.
 */
const OPSI: OpsiKirim = { jeda: Array<number>(11).fill(300), acak: () => Math.random() * 1.2 };
/** From this number of resends for one request on, the result says that something was slow (a model of ten saves: about 0.3 s per save). */
const BANYAK_ULANG = 6;
/** [rev 3.56] How long the run waits, after the last round, for tries that were given up and are still on their way, and how often it looks (ms). */
const BATAS_SELESAI = 20_000;
const JEDA_SELESAI = 50;
/**
 * Tests only: a fixed `acak` makes the waits above short and the same every time, `batasTry` and `batasSelesai` shorten the time limits, and `jam`
 * is the clock (ms) read when a request leaves and when it ends. The app never sets them.
 */
export const pengaturanUji: Pick<OpsiKirim, "acak" | "batasTry"> & { batasSelesai?: number; jam?: () => number } = {};
const HALAMAN = 1000;

interface BarangUji { s: BarisKatalog; stok: bigint }

/** The items that can carry the run: the smallest active selling unit has a Standar price, sells by whole units, and the stock covers it. */
function barangUji(baris: readonly BarisKatalog[]): BarangUji[] {
  const terkecil = new Map<string, BarisKatalog>();
  for (const b of baris) {
    if (!b.aktif) continue;
    const ada = terkecil.get(b.barangId);
    const beda = ada ? milliAman(b.isi) - milliAman(ada.isi) : -1n;
    if (beda < 0n || (beda === 0n && b.urutan < ada!.urutan)) terkecil.set(b.barangId, b);
  }
  return [...terkecil.values()].map((s) => ({ s, stok: milliAman(s.stokDasar) }))
    .filter(({ s, stok }) => s.hargaStandar !== null && s.hargaStandar > 0 && milliAman(s.isi) > 0n && !periksaQty("1", s) && !periksaQty("2", s)
      && stok >= BigInt(JUMLAH_SATUAN) * milliAman(s.isi))
    .sort((x, y) => x.s.nama.localeCompare(y.s.nama, "id"));
}

/** The whole catalogue from the server (not the device copy, which a poll of Kasir may be changing at the same time). */
async function bacaKatalog(adapter: Adapter, toko: string): Promise<BarisKatalog[]> {
  const semua: BarisKatalog[] = [];
  for (let lewati = 0; ; lewati += HALAMAN) {
    const hal = await adapter.katalogKasir(toko, HALAMAN, lewati);
    semua.push(...hal);
    if (hal.length < HALAMAN) return semua;
  }
}

const laciHariIni = (l: KeadaanLaci): SesiKas | null => (l.sesi?.terbuka && l.sesi.tanggal === tanggalWib(new Date()) ? l.sesi : null);

// ---- the runs and sends of this tab that have not ended ----
// [rev 3.56] A send that is on its way when the page is left can still be saved: a run started before it has settled would find it in its figures.
// So every run and every call counts here, outside the page, until it has ended, and no run starts while there is one.
let terbukaUji = 0;
const pendengar = new Set<() => void>();
const hitungTerbuka = (beda: 1 | -1): void => { terbukaUji += beda; for (const f of pendengar) f(); };
const dengarTerbuka = (f: () => void) => { pendengar.add(f); return () => { pendengar.delete(f); }; };
const adaTerbuka = (): boolean => terbukaUji > 0;

// ---- one request ----
/** One attempt that did not bring the final answer; `sibuk`: the database answered SIBUK (nothing written), otherwise its outcome is unknown. */
interface Gagal { teks: string; sibuk: Jawaban | null }
interface Permintaan {
  ronde: Ronde;
  qty: number;
  kunci: string;
  percobaan: number;
  gagal: Gagal[];
  jawaban: Jawaban<{ nota: NotaLengkap }> | null;
  akhir: "ok" | "tolak" | "tanpa_jawaban" | "masuk_ulang";
  /** [rev 3.56] on the page's own clock (ms): its first try left, its last try ended or was given up; null: nothing was sent */
  jalan: { mulai: number; akhir: number } | null;
  /** a call given up after its time limit is still on its way */
  masihJalan: () => boolean;
  /** only for a request that did not end ok although an attempt had no answer: the notas found under its key, null = not known */
  temuan?: NotaLengkap[] | null;
}

const sebabGagal = (e: unknown): string => (e instanceof GalatTransport ? `${e.kode}: ${e.message}` : e instanceof Error ? e.message : String(e)).slice(0, 160);

/** Sends one plain cash sale to Umum as Kasir does, and records what every attempt did. No attempt leaves once `masih` is false. */
async function kirimSatu(adapter: Adapter, toko: string, ronde: Ronde, s: BarisKatalog, qty: number, kunci: string, perangkat: string, masih: () => boolean): Promise<Permintaan> {
  const k = { ...keranjangKosong(kunci), baris: tambahBaris([], { barangId: s.barangId, satuanJualId: s.satuanJualId, tokoId: toko, qty: String(qty) }) };
  // never on the PC's print list (13 practice papers), also from a phone
  const muatan = muatanNota(k, hitungKeranjang(k, (id) => (id === s.satuanJualId ? s : null)), { mintaCetak: false, perangkat });
  const catatan: Gagal[] = [];
  let jalan = 0;
  const jam = pengaturanUji.jam ?? (() => performance.now());
  let mulai: number | null = null;
  const perekam = Object.assign(Object.create(adapter) as Adapter, {
    penggunaKini: () => adapter.penggunaKini(),
    aksiSekali: async (...a: Parameters<Adapter["aksiSekali"]>) => {
      // [rev 3.56] the page was left: a sign-in-again error is the only one that kirimAksi does not answer with another try
      if (!masih()) throw new GalatTransport("halaman ditinggalkan", "unauthenticated", 401);
      // an attempt that keeps this text was given up by kirimAksi after its time limit
      const c: Gagal = { teks: "tanpa jawaban (waktu habis menunggu jawaban)", sibuk: null };
      catatan.push(c);
      mulai ??= jam();
      jalan++;
      hitungTerbuka(1);
      try {
        const j = await adapter.aksiSekali(...a);
        // [rev 3.56] a lock wait that ran out wrote nothing: thrown, so that kirimAksi sends the same key again within its tries
        if (!j.ok && j.kode === "SIBUK") { c.teks = "dijawab SIBUK"; c.sibuk = j; throw new GalatTransport(j.pesan, j.kode); }
        return j;
      } catch (e) {
        if (!c.sibuk) c.teks = `tanpa jawaban (${sebabGagal(e)})`;
        throw e;
      } finally {
        jalan--;
        hitungTerbuka(-1);
      }
    },
  });
  const h = await kirimAksi<{ nota: NotaLengkap }>(perekam, "simpan_nota", toko, kunci, muatan, { ...OPSI, ...pengaturanUji });
  const rentang = mulai === null ? null : { mulai, akhir: jam() };
  const gagal = h.jenis === "jawaban" ? catatan.slice(0, -1) : catatan;
  // when the tries ran out on a SIBUK, that is the answer
  const jawaban = h.jenis === "jawaban" ? h.jawaban : h.jenis === "periksa" ? ((catatan.at(-1)?.sibuk ?? null) as Permintaan["jawaban"]) : null;
  return {
    ronde, qty, kunci, percobaan: catatan.length, gagal, jawaban, jalan: rentang, masihJalan: () => jalan > 0,
    akhir: jawaban ? (jawaban.ok && jawaban.data ? "ok" : "tolak") : h.jenis === "masuk_ulang" ? "masuk_ulang" : "tanpa_jawaban",
  };
}

// ---- the proof ----
/** [rev 3.56] true = LULUS, false = GAGAL, null = BELUM PASTI: it cannot be judged (the connection's doing, not the database's). */
type Nilai = boolean | null;
interface Bukti { id: string; nama: string; lulus: Nilai; isi: string }
interface HasilUji { permintaan: Permintaan[]; bukti: Bukti[]; lulus: Nilai; waktu: string }
interface Bacaan { stok: bigint | null; sesi: SesiKas | null }

const MASIH_ADA = "masih ada kiriman uji yang belum selesai";

const notaDari = (p: Permintaan): NotaLengkap | null => (p.akhir === "ok" ? p.jawaban!.data!.nota : null);

/** The numbers missing inside the run, per prefix (<awalan>-<yymmdd>-): information only, somebody else may have sold meanwhile. */
function nomorTerlewat(nomor: readonly string[]): string[] {
  const per = new Map<string, { n: number; lebar: number }[]>();
  for (const x of nomor) {
    const m = /^(.*-)([0-9]+)$/.exec(x);
    if (m) per.set(m[1]!, [...(per.get(m[1]!) ?? []), { n: Number(m[2]), lebar: m[2]!.length }]);
  }
  const hilang: string[] = [];
  for (const [awalan, isi] of per) {
    const ada = new Set(isi.map((x) => x.n));
    const lebar = Math.min(...isi.map((x) => x.lebar));
    for (let n = Math.min(...ada) + 1; n < Math.max(...ada); n++) if (!ada.has(n)) hilang.push(`${awalan}${String(n).padStart(lebar, "0")}`);
  }
  return hilang;
}

/** [rev 3.56] The largest number of requests of one round that were on their way at the same instant, as this device saw them (not the database). */
function palingBersamaan(permintaan: readonly Permintaan[], ronde: Ronde): number {
  const r = permintaan.flatMap((p) => (p.ronde === ronde && p.jalan ? [p.jalan] : []));
  // the most are on their way at the start of one of them; one that ends at that very instant no longer counts
  return Math.max(0, ...r.map((x) => r.filter((y) => y.mulai <= x.mulai && y.akhir > x.mulai).length));
}

/**
 * `notaC`: how many notas the database holds under round C's key (null: could not be read). `masihAda`: a call of this run was still on its way
 * when the figures were read, so what they hold is not known.
 */
function periksaHasil(permintaan: Permintaan[], s: BarisKatalog, sebelum: { stok: bigint; sesi: SesiKas }, sesudah: Bacaan, notaC: number | null, masihAda: boolean): Bukti[] {
  const ok = permintaan.filter((p) => p.akhir === "ok");
  // what was really saved: each nota once, with the quantity sent for it and the total the database answered
  const nota = new Map(ok.map((p) => [notaDari(p)!.id, { qty: p.qty, total: notaDari(p)!.total }]));
  const semuaOk = ok.length === JUMLAH_PERMINTAAN;
  const nomorC = permintaan.filter((p) => p.ronde === "C").map((p) => notaDari(p)?.nomor ?? null);
  // [rev 3.56] and the notas saved without their answer, found under the key of the request
  const nomorTemuan: string[] = [];
  for (const p of permintaan) for (const n of p.temuan ?? []) {
    if (nota.has(n.id)) continue;
    nota.set(n.id, { qty: p.qty, total: n.total });
    nomorTemuan.push(n.nomor);
  }
  const takTahu = permintaan.filter((p) => p.temuan === null).length;
  // one number per key: the two answers of round C count once when they name the same nota
  const nomor = [...ok.filter((p) => p.ronde !== "C").map((p) => notaDari(p)!.nomor), ...new Set(nomorC.filter((x) => x !== null)), ...nomorTemuan].sort((x, y) => x.localeCompare(y, "id", { numeric: true }));
  const beda = new Set(nomor).size;
  const hilang = nomorTerlewat(nomor);
  const ulangan = permintaan.some((p) => p.ronde === "C" && p.jawaban?.ulangan === true);
  const qty = [...nota.values()].reduce((a, x) => a + x.qty, 0);
  const keluar = BigInt(qty) * milliAman(s.isi);
  const uang = [...nota.values()].reduce((a, x) => a + x.total, 0);
  const stok = (m: bigint) => `${qtyTampil(milliKeTeks(m))} ${s.satuanDasar}`;
  const gagalPertama = permintaan.filter((p) => p.gagal.length > 0).length;
  const ulang = permintaan.reduce((a, p) => a + Math.max(0, p.percobaan - 1), 0);
  const ulangTerbanyak = Math.max(0, ...permintaan.map((p) => p.percobaan - 1));
  const sibuk = permintaan.reduce((a, p) => a + p.gagal.filter((g) => g.sibuk).length, 0);
  const gantiLaci = sesudah.sesi !== null && sesudah.sesi.sesiKasId !== sebelum.sesi.sesiKasId;
  // [rev 3.56] the key held two notas, or none although an answer named one: that is wrong whatever else is missing
  const bedaC = nomorC.every((x) => x !== null) && nomorC[0] !== nomorC[1];
  const salahC = bedaC || (notaC !== null && notaC > 1) || (notaC === 0 && nomorC.some((x) => x !== null));
  const lulusC = salahC ? false : nomorC.length === 2 && nomorC.every((x) => x !== null) && notaC === 1 ? true : null;
  // [rev 3.56] stock and drawer are judged only when it is known of every request whether it was saved
  const sebabRagu = masihAda ? MASIH_ADA : takTahu > 0 ? `${takTahu} permintaan tidak diketahui tersimpan atau tidak` : null;
  const raguStok = sebabRagu ?? (sesudah.stok === null ? "stok tidak bisa dibaca setelah uji" : null);
  const raguUang = sebabRagu ?? (sesudah.sesi === null ? "laci tidak bisa dibaca setelah uji" : gantiLaci ? "laci diganti selama uji" : null);
  const [bersamaA, bersamaB] = [palingBersamaan(permintaan, "A"), palingBersamaan(permintaan, "B")];
  const bersama = bersamaA >= 2 && bersamaB >= 2;
  const seharusnya = { stok: sebelum.stok - keluar, uang: sebelum.sesi.uangSeharusnya + uang };
  return [
    { id: "permintaan", nama: "Semua permintaan berhasil", lulus: masihAda ? null : semuaOk && nota.size === JUMLAH_NOTA,
      isi: `${ok.length} dari ${JUMLAH_PERMINTAAN} permintaan berhasil, ${nota.size} nota berbeda (seharusnya ${JUMLAH_NOTA})${
        nomorTemuan.length ? `. ${nomorTemuan.length} nota tersimpan tetapi jawabannya tidak sampai` : ""}${
        masihAda ? `. Tidak bisa dinilai, karena ${MASIH_ADA}` : ""}` },
    { id: "kunci", nama: "Nota yang dikirim dua kali tetap satu", lulus: lulusC,
      isi: `Kedua jawaban: ${nomorC.map((x) => x ?? "tidak ada nota").join(" dan ")}. Nota tersimpan: ${notaC ?? "tidak bisa dibaca setelah uji"}. Ditandai ulangan: ${ulangan ? "ya" : "tidak"}${
        lulusC === null ? ". Tidak lengkap, jadi tidak bisa dinilai" : ""}` },
    { id: "nomor", nama: "Nomor nota tidak ada yang sama", lulus: nomor.length === 0 ? null : beda === nomor.length,
      isi: nomor.length === 0 ? "Tidak ada nota untuk dinilai" : `${beda} nomor berbeda dari ${nomor.length} nota, ${nomor[0]} sampai ${nomor[nomor.length - 1]}, ${
        hilang.length ? `tidak berurutan. Nomor yang terlewat: ${hilang.join(", ")} (mungkin ada yang berjualan bersamaan)` : "berurutan"}` },
    { id: "stok", nama: "Stok turun tepat", lulus: raguStok ? null : sesudah.stok === seharusnya.stok,
      isi: raguStok ? `${s.nama}: tidak bisa dinilai, karena ${raguStok}${sesudah.stok === null ? "" : `. Terbaca ${stok(sesudah.stok)}`}`
        : `${s.nama}: ${stok(sebelum.stok)} dikurangi ${stok(keluar)} seharusnya ${stok(seharusnya.stok)}, terbaca ${stok(sesudah.stok!)}` },
    { id: "uang", nama: "Uang laci naik tepat", lulus: raguUang ? null : sesudah.sesi!.uangSeharusnya === seharusnya.uang,
      isi: raguUang ? `tidak bisa dinilai, karena ${raguUang}${sesudah.sesi === null ? "" : `. Terbaca ${rupiah(sesudah.sesi.uangSeharusnya)}`}`
        : `${rupiah(sebelum.sesi.uangSeharusnya)} ditambah ${rupiah(uang)} seharusnya ${rupiah(seharusnya.uang)}, terbaca ${rupiah(sesudah.sesi!.uangSeharusnya)}` },
    // [rev 3.56] never GAGAL: a device that did not send together says nothing about the database
    { id: "bersamaan", nama: "Dikirim bersamaan", lulus: bersama ? true : null,
      isi: bersama ? `Ronde A: ${bersamaA} kiriman berjalan bersamaan. Ronde B: paling banyak ${bersamaB} bersamaan. Diukur di perangkat ini; apakah keduanya bertemu di basis data dilihat dari catatan basis data, di luar halaman ini`
        : `Kiriman tidak berjalan bersamaan dari perangkat ini (ronde A: ${bersamaA}, ronde B: ${bersamaB}), jadi uji ini belum membuktikan simpan bersamaan. Ulangi uji` },
    { id: "ulang", nama: "Kiriman ulang", lulus: semuaOk,
      isi: `${gagalPertama} dari ${JUMLAH_PERMINTAAN} percobaan pertama gagal. ${
        semuaOk && ulang === 0 ? "0 kiriman ulang: tidak ada percobaan simpan yang gagal"
          : `${ulang} kiriman ulang${semuaOk ? ": simpan bersamaan gagal lalu berhasil saat dikirim ulang" : ""}, paling banyak ${ulangTerbanyak} kali untuk satu permintaan${
            semuaOk ? "" : ", dan ada permintaan yang tidak berhasil"}${sibuk ? `. Jawaban SIBUK: ${sibuk}` : ""} (catat untuk agen)${
            ulangTerbanyak >= BANYAK_ULANG ? ". Ada permintaan yang perlu banyak kiriman ulang: koneksi atau basis data lambat" : ""}`}` },
  ];
}

// ---- leaving while a run is going ----
const TANYA_PINDAH = "Uji masih berjalan. Tinggalkan halaman ini? Hasil uji tidak akan tampil.";

/** Asks before a refresh or close (useJagaTutup), a link or Keluar of the menu, and the browser's Back while `jaga` is true. */
function useJagaPindah(jaga: boolean): void {
  useJagaTutup(jaga);
  useEffect(() => {
    if (!jaga) return;
    const klik = (e: MouseEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest('a[href], button[aria-label="Keluar"]') || window.confirm(TANYA_PINDAH)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    // Back has already changed the address when it is told: it is kept from the router, and the address is put back
    const posisi = () => (window.history.state as { idx?: number } | null)?.idx ?? 0;
    const awal = posisi();
    let dikembalikan = false;
    const mundur = (e: PopStateEvent) => {
      if (dikembalikan) dikembalikan = false;
      else if (window.confirm(TANYA_PINDAH)) return;
      else {
        const langkah = awal - posisi();
        if (langkah !== 0) { dikembalikan = true; window.history.go(langkah); }
      }
      e.stopImmediatePropagation();
    };
    document.addEventListener("click", klik, true);
    window.addEventListener("popstate", mundur, true);
    return () => {
      document.removeEventListener("click", klik, true);
      window.removeEventListener("popstate", mundur, true);
    };
  }, [jaga]);
}

// ---- the page ----
export function UjiSerentak() {
  const { tokoAktif } = useApp();
  if (!bolehUji(tokoAktif)) return <PesanInfo warna="kuning">Halaman ini hanya untuk aplikasi latihan.</PesanInfo>;
  return <UjiToko key={tokoAktif.toko.id} anggota={tokoAktif} />;
}

function UjiToko({ anggota }: { anggota: Keanggotaan }) {
  const toko = anggota.toko.id;
  const { adapter, katalog, perangkat } = useApp();
  const baca = useBaca();
  // `jaga` runs one test at a time, and while it runs the store select is off and no new app version reloads the page
  const niat = useNiat(toko);
  useJagaPindah(niat.sibuk);
  const [laci, setLaci] = useState<KeadaanLaci | null>(null);
  const [barang, setBarang] = useState<BarangUji[] | null>(null);
  const [pilih, setPilih] = useState("");
  const [pesan, setPesan] = useState<string | null>(null);
  const [langkah, setLangkah] = useState<string | null>(null);
  const [hasil, setHasil] = useState<HasilUji | null>(null);
  const terbuka = useSyncExternalStore(dengarTerbuka, adaTerbuka);
  const terpasang = useRef(true);
  useEffect(() => { terpasang.current = true; return () => { terpasang.current = false; }; }, []);

  const muat = useCallback(async () => {
    setPesan(null);
    const [l, b] = await Promise.all([baca(() => adapter.sesiKasAktif(toko)), baca(() => bacaKatalog(adapter, toko))]);
    if (!l.ok || !b.ok) { setPesan(!l.ok ? l.pesan : !b.ok ? b.pesan : null); return; }
    setLaci(l.nilai);
    setBarang(barangUji(b.nilai));
  }, [adapter, baca, toko]);
  useEffect(() => { void muat(); }, [muat]);

  const jalankan = async () => {
    setHasil(null);
    setPesan(null);
    const masih = () => terpasang.current;
    const pemilik = adapter.penggunaKini();
    // [rev 3.56] the guard once more, at the press and before every round, on the membership as the database has it now: the one of the context was
    // read at sign-in, and since then the store's nota header may have been changed on another device, or another user may have signed in here
    const TAK_DIPERIKSA = "toko tidak bisa diperiksa";
    const periksaToko = async (): Promise<string | null> => {
      const saya = await bacaDenganUlang(() => adapter.siapaSaya(), masih);
      if (!saya.ok) return TAK_DIPERIKSA;
      const k = saya.nilai?.keanggotaan.find((x) => x.toko.id === toko) ?? null;
      if (adapter.penggunaKini() !== pemilik || saya.nilai?.uid !== pemilik || k?.peran !== "pemilik") return "pengguna yang masuk bukan lagi pemilik yang memulai uji";
      return bolehUji(k) ? null : "tanda latihan toko ini sudah berubah";
    };
    /** False: the round must not be sent (the page was left, or the line now on the page says why). */
    const bolehRonde = async (ronde: Ronde): Promise<boolean> => {
      const sebab = await periksaToko();
      if (!masih()) return false;   // the owner chose to leave: nothing more is saved
      if (sebab) setPesan(`Uji dihentikan sebelum ronde ${ronde}: ${sebab}.`);
      return !sebab;
    };
    setLangkah("Memeriksa toko");
    const sebabAwal = await periksaToko();
    if (!masih()) return;
    if (sebabAwal) return setPesan(`${sebabAwal[0]!.toUpperCase()}${sebabAwal.slice(1)}. Uji tidak dijalankan.${sebabAwal === TAK_DIPERIKSA ? " Coba lagi." : ""}`);
    setLangkah("Membaca stok dan laci sebelum uji");
    const bacaDua = () => Promise.all([bacaDenganUlang(() => bacaKatalog(adapter, toko), masih), bacaDenganUlang(() => adapter.sesiKasAktif(toko), masih)]);
    const [b0, l0] = await bacaDua();
    if (!masih()) return;
    if (!b0.ok || !l0.ok) return setPesan("Stok atau laci tidak bisa dibaca. Uji belum dimulai.");
    setLaci(l0.nilai);
    const daftar = barangUji(b0.nilai);
    setBarang(daftar);
    const sesi = laciHariIni(l0.nilai);
    if (!sesi) return;   // the page now says to open the drawer
    const x = daftar.find((y) => y.s.barangId === pilih);
    if (!x) return setPesan("Stok atau harga barang ini berubah. Pilih barang lagi. Uji belum dimulai.");

    const kirim = (ronde: Ronde, qty: number, kunci: string) => kirimSatu(adapter, toko, ronde, x.s, qty, kunci, perangkat, masih);
    const permintaan: Permintaan[] = [];
    if (!await bolehRonde("A")) return;
    setLangkah("Ronde A: 2 nota bersamaan");
    permintaan.push(...await Promise.all(RONDE_A.map((q) => kirim("A", q, kunciBaru()))));
    if (!await bolehRonde("B")) return;
    setLangkah("Ronde B: 10 nota bersamaan");
    permintaan.push(...await Promise.all(RONDE_B.map((q) => kirim("B", q, kunciBaru()))));
    if (!await bolehRonde("C")) return;
    setLangkah("Ronde C: 1 nota dikirim dua kali bersamaan");
    const kunciC = kunciBaru();
    permintaan.push(...await Promise.all([kirim("C", RONDE_C, kunciC), kirim("C", RONDE_C, kunciC)]));
    // [rev 3.56] a try that was given up can still be saved, also when a later try of the same request was answered: the figures are read once
    // every call has ended, or after the time limit, and then they are not judged
    const adaJalan = () => permintaan.some((p) => p.masihJalan());
    const batas = performance.now() + (pengaturanUji.batasSelesai ?? BATAS_SELESAI);
    while (masih() && adaJalan() && performance.now() < batas) await new Promise((r) => setTimeout(r, JEDA_SELESAI));
    const masihAda = adaJalan();
    if (!masih()) return;

    setLangkah("Membaca stok dan laci sesudah uji");
    // [rev 3.56] A request without an answer may have been saved all the same: its key is looked up, before and after the figures are read.
    // A nota that appears in between, or a call still on its way, leaves it unknown whether the figures hold it.
    const belum = permintaan.filter((p) => p.akhir !== "ok" && p.gagal.some((y) => !y.sibuk));
    const cari = () => Promise.all(belum.map((p) => bacaDenganUlang(() => adapter.notaByKunci(toko, p.kunci), masih)));
    const dulu = await cari();
    const [[b1, l1], c] = await Promise.all([bacaDua(), bacaDenganUlang(() => adapter.notaByKunci(toko, kunciC), masih)]);
    const kini = await cari();
    belum.forEach((p, i) => {
      const [x0, x1] = [dulu[i]!, kini[i]!];
      p.temuan = x0.ok && x1.ok && x0.nilai.length === x1.nilai.length && !p.masihJalan() ? x1.nilai : null;
    });
    if (!masih()) return;
    const baris = b1.ok ? b1.nilai.find((r) => r.barangId === x.s.barangId) : undefined;
    const bukti = periksaHasil(permintaan, x.s, { stok: x.stok, sesi }, { stok: baris ? milliAman(baris.stokDasar) : null, sesi: l1.ok ? l1.nilai.sesi : null }, c.ok ? c.nilai.length : null, masihAda);
    setHasil({ permintaan, bukti, lulus: bukti.some((y) => y.lulus === false) ? false : bukti.every((y) => y.lulus) ? true : null, waktu: new Date().toISOString() });
    if (b1.ok) setBarang(barangUji(b1.nilai));
    if (l1.ok) setLaci(l1.nilai);
    void katalog.segarkan(toko).catch(() => undefined);   // the till's copy, as after any sale of its own
  };
  const mulai = async () => {
    if (adaTerbuka()) return;
    try {
      await niat.jaga(async () => {
        hitungTerbuka(1);
        try { await jalankan(); } finally { hitungTerbuka(-1); }
      });
    } finally { if (terpasang.current) setLangkah(null); }
  };

  const dipilih = barang?.find((x) => x.s.barangId === pilih) ?? null;
  // [rev 3.56] sends of an earlier run (of a page that was left, or given up after their time limit) are still on their way
  const tunggu = terbuka && !niat.sibuk;
  const laciBuka = laci !== null && laciHariIni(laci) !== null;
  return (
    <div className="flex max-w-4xl flex-col gap-3">
      <Judul>Uji simpan serentak</Judul>
      <Kartu judul="Yang akan dilakukan">
        <ul className="list-disc pl-5 text-sm">
          <li>Menyimpan {JUMLAH_NOTA} nota latihan, tunai, untuk Umum, dari satu barang ({JUMLAH_SATUAN} satuan). Nota-nota ini tetap ada di aplikasi latihan.</li>
          <li>Ronde A: 2 nota pada saat yang sama. Ronde B: 10 nota pada saat yang sama. Ronde C: 1 nota dikirim dua kali pada saat yang sama, dan harus tetap menjadi satu nota.</li>
          <li>Setelah itu nomor nota, stok barang dan uang laci diperiksa.</li>
          <li>Jangan ada yang berjualan atau mencatat kas di aplikasi latihan selama uji berjalan.</li>
        </ul>
      </Kartu>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {tunggu ? <PesanInfo warna="kuning">Kiriman uji sebelumnya belum selesai. Tunggu sampai baris ini hilang, lalu mulai lagi.</PesanInfo> : null}
      {laci === null || barang === null ? (
        pesan ? <div><Tombol varian="kedua" onClick={() => void muat()}>Coba lagi</Tombol></div> : <p className="text-slate-500">Memuat…</p>
      ) : !laciBuka ? (
        <PesanInfo warna="kuning">
          Laci belum dibuka hari ini. Buka laci dulu, lalu kembali ke halaman ini. <Link to="/kas" className="font-semibold underline">Ke Kas harian</Link>
        </PesanInfo>
      ) : barang.length === 0 ? (
        <PesanInfo warna="kuning">Tidak ada barang dengan harga Standar dan stok minimal {JUMLAH_SATUAN} satuan. Tambah stok barang dulu.</PesanInfo>
      ) : (
        <Kartu className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            <span>Barang untuk uji</span>
            <select className="rounded border border-slate-300 px-2 py-2" value={dipilih ? pilih : ""} disabled={niat.sibuk} onChange={(e) => setPilih(e.target.value)}>
              <option value="">Pilih barang</option>
              {barang.map(({ s }) => <option key={s.barangId} value={s.barangId}>{s.nama} · stok {qtyTampil(s.stokDasar)} {s.satuanDasar}</option>)}
            </select>
          </label>
          {dipilih ? <p className="text-sm">Harga {rupiah(dipilih.s.hargaStandar)} per {dipilih.s.satuan}. Total {JUMLAH_SATUAN} {dipilih.s.satuan}, {rupiah(JUMLAH_SATUAN * dipilih.s.hargaStandar!)}.</p> : null}
          <div><Tombol disabled={!dipilih || niat.sibuk || tunggu} onClick={() => void mulai()}>{niat.sibuk ? "Uji berjalan…" : "Mulai uji"}</Tombol></div>
        </Kartu>
      )}
      {langkah ? <PesanInfo>{langkah}…</PesanInfo> : null}
      {hasil ? <TampilHasil h={hasil} /> : null}
    </div>
  );
}

const teksNilai = (x: Nilai): string => (x === null ? "BELUM PASTI" : x ? "LULUS" : "GAGAL");
/** What the lookup of a request without an answer found. */
const teksTemuan = (t: Permintaan["temuan"]): string =>
  t === undefined ? "" : t === null ? ", tidak diketahui tersimpan atau tidak" : t.length === 0 ? ", tidak tersimpan" : `, ternyata tersimpan: ${t.map((n) => n.nomor).join(", ")}`;
const TEKS_AKHIR = { tanpa_jawaban: "Tidak ada jawaban", masuk_ulang: "Masuk ulang" } as const;

/** The record of the check: a screenshot of this card is what the owner keeps. */
function TampilHasil({ h }: { h: HasilUji }) {
  return (
    <Kartu judul="Hasil uji" data-testid="hasil-uji">
      <ul className="flex flex-col gap-2 text-sm">
        {h.bukti.map((b) => (
          <li key={b.id} data-testid={`bukti-${b.id}`}>
            <Lencana warna={b.lulus === null ? "kuning" : b.lulus ? "hijau" : "merah"}>{teksNilai(b.lulus)}</Lencana> <b>{b.nama}</b>
            <div>{b.isi}</div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xl font-bold" data-testid="hasil-akhir">HASIL: {teksNilai(h.lulus)}</p>
      {h.lulus ? <p className="text-sm">LULUS berarti: tidak ada nota ganda, dan nomor, stok serta uang laci tepat setelah kiriman bersamaan dari perangkat ini.</p> : null}
      <p className="text-sm">{waktuTampil(h.waktu)} WIB · {teksVersi()}</p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead><tr><th scope="col">Ronde</th><th scope="col">Jumlah</th><th scope="col">Percobaan</th><th scope="col">Percobaan yang gagal</th><th scope="col">Jawaban akhir</th></tr></thead>
          <tbody>
            {h.permintaan.map((p, i) => (
              <tr key={i} data-testid="permintaan-uji">
                <td>{p.ronde}</td><td>{p.qty}</td><td>{p.percobaan}</td>
                <td>{p.gagal.length ? p.gagal.map((g) => g.teks).join("; ") : "-"}</td>
                <td>{p.akhir === "ok" ? `${notaDari(p)!.nomor}${p.jawaban!.ulangan ? " (ulangan)" : ""}`
                  : `${p.akhir === "tolak" ? `Ditolak: ${p.jawaban!.kode}, ${pesanJawaban(p.jawaban!)}` : TEKS_AKHIR[p.akhir]}${teksTemuan(p.temuan)}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Kartu>
  );
}
