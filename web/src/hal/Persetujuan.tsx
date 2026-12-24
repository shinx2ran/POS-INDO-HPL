// Persetujuan (7.4): the requests waiting in the store in the top bar. An approver decides from the phone
// (cara 'ponsel', signed in as themselves) or a request is decided at the counter with a PIN.
// [rev 3.50] (decisions 354, 357) The owner's section "PO menunggu" (PoMenunggu): each waiting purchase order with its supplier, number,
// estimate and lines, decided with "Setujui"/"Tolak" and a note (putuskan_po through KeputusanPo, no expiry); read again with the list.
// [rev 3.50] (decision 365) A PO whose decision is still open in this tab (on its way or frozen) stays listed, as it was when the decision
// was sent, also once PoMenunggu no longer lists it (and after leaving and coming back), so the decision is settled here and the store stays
// locked meanwhile; a refused decision is shown with the PO's number, also when the PO leaves the list. [rev 3.50] (decision 369) An ok
// decision that landed after the owner left this page is shown here once on coming back ("PO X disetujui/ditolak"), then dropped.
// [rev 3.51] (decision 379) An admin's payment of pay slips ('gaji', the bayar_gaji payload): the place, and each slip's number, employee
// name and total, read by id (DetailSlipGaji, the owner only; a failed read is asked again on the next refresh).
// Each request lists the figures it is about (angkaPermintaan, from its rincian and the amounts the database computed). "Setujui" and "Tolak"
// only open a confirmation that repeats the request; its own button sends, with a new key per press. The note belongs to one request. While
// the person acts on a card (its confirmation is open, or the cursor is in a card's box) a refresh moves and removes nothing: see `gabung`.
// [rev 3.56] The result of a decision names its request and stays when the list read after it fails; a lost answer says that the outcome is
// unknown and reads the list again. The item, the customer and the supplier a request carries by id are named, read here when this device does
// not know them. The requests (and the owner's POs) waiting in another store of the user are announced, with a button that opens that store.
// [rev 3.56] The debt and the limit of a tempo request are the database's, read with the customer, never what the till sent. A decision is not
// sent while the customer or the supplier is still being read. A decision whose answer comes while its store's page is not on the screen is
// told once when it is again (`KabarTertunda`), and what was said about one store's decisions is never shown on another store's page.
// [rev 3.56] What is said about decisions (`Hasil`) is cleared only by the press that starts a new one, and then only what was on the page
// before its confirmation opened: an answer that lands adds or replaces its own line and takes no other away.
// [rev 3.56] A Koreksi always says whom the replacement nota is for, the walk-in customer too, and the old nota's customer when it is another
// one (the old nota is read by id for that).
// [rev 3.56] Such a read that has not answered after 10 seconds counts as failed (BATAS_BACA_MS), so it never locks an approval; a refusal waits
// for no name.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "react-router";
import { type Jawaban, PESAN_KODE } from "@pos/kontrak";
import { type Adapter, GalatTransport } from "../data/adapter.ts";
import type { SlipGaji } from "../data/gaji.ts";
import { PELANGGAN_UMUM_ID, type Persetujuan as P } from "../data/jenis.ts";
import type { Katalog } from "../data/katalog.ts";
import type { PoRingkas } from "../data/po.ts";
import { kunciBaru } from "../data/kirim.ts";
import { labelJenisKeluar, labelTempat } from "../data/label-laporan.ts";
import { TINGKAT_PELANGGAN } from "../data/pelanggan-form.ts";
import { persenDariBp } from "../data/pengaturan.ts";
import { saring } from "../data/saring.ts";
import { qtyTampil, rupiah, tanggalTampil, waktuTampil } from "../data/waktu.ts";
import { useBaca } from "../komponen/kirim.ts";
import { Konfirmasi } from "../komponen/Konfirmasi.tsx";
import { useAdaNiatTerbuka } from "../komponen/niat.ts";
import { FormPin, JUDUL_JENIS } from "../komponen/Persetujuan.tsx";
import { SaringDaftar, TidakCocok } from "../komponen/SaringDaftar.tsx";
import { Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useJumlahPerToko } from "../komponen/useJumlahPersetujuan.ts";
import { useApp } from "../konteks.tsx";
import { KeputusanPo, poPutusTerbuka } from "./Po.tsx";

const PERAN_PENYETUJU = new Set(["kasir_senior", "pemilik"]);

/** [rev 3.49] What an office expense ('biaya', the admin's catat_biaya payload) or a transfer ('pindah_uang', the cashier's pindah_uang
 *  payload) is, from its rincian: each part only when present. `kategori`: the store's category names by id (the id when not found). */
function RincianKantor({ p, kategori }: { p: P; kategori: Record<string, string> }) {
  const r = (p.rincian ?? {}) as Record<string, unknown>;
  const teks = (k: string) => (typeof r[k] === "string" && r[k] !== "" ? (r[k] as string) : null);
  const bagian: [string, string | null][] = p.jenisAksi === "biaya"
    ? [["Bayar dari", teks("tempat") && labelTempat(teks("tempat"))], ["Kategori", teks("kategori_biaya_id") && (kategori[teks("kategori_biaya_id")!] ?? teks("kategori_biaya_id"))],
      ["Penerima", teks("penerima")], ["Nomor bukti", teks("nomor_bukti")], ["Catatan", teks("catatan")]]
    : [["Dari", teks("dari") && labelTempat(teks("dari"))], ["Ke", teks("ke") && labelTempat(teks("ke"))], ["Catatan", teks("catatan")]];
  const ada = bagian.filter((b): b is [string, string] => !!b[1]);
  if (!ada.length) return null;
  return <div className="text-xs text-slate-600" data-testid="rincian-kantor">{ada.map(([l, v]) => `${l} ${v}`).join(" · ")}</div>;
}

/** [rev 3.51] The slip ids of a 'gaji' request's rincian (the bayar_gaji payload), in its order; anything else is left out. */
const idSlipRincian = (p: P): string[] => {
  const ids = ((p.rincian ?? {}) as Record<string, unknown>).slip_ids;
  return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : [];
};

/** [rev 3.51] What an admin's payment of pay slips is: the place, then each slip's number, employee name and total (undefined: not read yet;
 *  null: the store has no such slip). */
function RincianGaji({ p, slip }: { p: P; slip: Record<string, SlipGaji | null> }) {
  const r = (p.rincian ?? {}) as Record<string, unknown>;
  const ids = idSlipRincian(p);
  return (
    <div className="text-xs text-slate-600" data-testid="rincian-gaji">
      <div>{ids.length} slip{typeof r.tempat === "string" ? ` · Bayar dari ${labelTempat(r.tempat)}` : ""}</div>
      <ul aria-label="Slip gaji yang dibayar">
        {ids.map((id) => {
          const s = slip[id];
          return <li key={id}>{s ? `${s.nomor} · ${s.karyawanNama} · ${rupiah(s.total)}` : s === null ? "Slip tidak ditemukan" : "Memuat slip…"}</li>;
        })}
      </ul>
    </div>
  );
}

/** One figure of a request: its label, its value as shown, and whether the confirmation's one line repeats it (as `kalimat`, when given). */
interface AngkaMinta { label: string; nilai: string; inti: boolean; kalimat?: string }

/** [rev 3.56] A customer or supplier read by id: the name and, of a customer, the debt, what of it is overdue and the tempo limit in force
 *  in this store (null: this customer may not buy on tempo here); of the old nota of a Koreksi, its customer's id and name. Null: the read
 *  failed or was given up (asked again at the next refresh); not there: still being read. */
type Pihak = Record<string, { id: string; nama: string; saldo: number; lewat: number; limit: number | null } | null>;

/** [rev 3.56] Something a request names by id that this page reads, and its key in `Pihak`. */
interface DibacaMinta { jenis: "pelanggan" | "supplier" | "nota lama"; id: string; kunci: string }

/** [rev 3.56] Whom the replacement nota of a Koreksi is for: the customer the database stored with the request and compares at the save (Umum for
 *  a walk-in). A request from before that: the till's, null meaning Umum; undefined when it does not say (the old nota's own customer). */
function idPengganti(p: P): string | undefined {
  const r = (p.rincian ?? {}) as Record<string, unknown>;
  const id = r.pelanggan_id ?? ((r.pengganti ?? {}) as Record<string, unknown>).pelanggan_id;
  return id === null ? PELANGGAN_UMUM_ID : typeof id === "string" && id ? id.toLowerCase() : undefined;
}

/** [rev 3.56] Whom a request is about, when it carries the id: a customer per request (the overdue amount is as of that request), a supplier
 *  once. Null for the walk-in customer of a Koreksi, who is not read. */
function pihakPermintaan(p: P): DibacaMinta | null {
  const r = (p.rincian ?? {}) as Record<string, unknown>;
  const pg = (r.pengganti ?? {}) as Record<string, unknown>;
  const pelanggan = p.jenisAksi === "tempo_lewat" ? r.pelanggan_id : p.jenisAksi === "koreksi" ? idPengganti(p) : null;
  if (p.jenisAksi === "koreksi" && pelanggan === PELANGGAN_UMUM_ID) return null;
  if (typeof pelanggan === "string" && pelanggan) return { jenis: "pelanggan", id: pelanggan, kunci: `pelanggan ${p.id}` };
  const supplier = ["bayar_supplier", "pembelian", "pembagian_ongkir"].includes(p.jenisAksi) ? r.supplier_id : p.jenisAksi === "koreksi_pembelian" ? pg.supplier_id : null;
  if (typeof supplier === "string" && supplier) return { jenis: "supplier", id: supplier.toLowerCase(), kunci: `supplier ${supplier.toLowerCase()}` };
  return null;
}

/** [rev 3.56] The nota a Koreksi replaces, read for its customer. */
const notaLama = (p: P): DibacaMinta | null => (p.jenisAksi === "koreksi" && p.notaId ? { jenis: "nota lama", id: p.notaId, kunci: `nota ${p.notaId}` } : null);

/** [rev 3.56] Everything the page reads to say whom a request is about. */
const bacaanPermintaan = (p: P): DibacaMinta[] => [pihakPermintaan(p), notaLama(p)].filter((x) => x !== null);

/** [rev 3.56] How long such a read may take: one that has not answered by then counts as failed. */
const BATAS_BACA_MS = 10_000;

/** [rev 3.56] What of it is still being read (null: nothing): an approval is not sent before those reads answer or fail. */
const pihakDibaca = (p: P, pihak: Pihak): DibacaMinta | null => bacaanPermintaan(p).find((x) => pihak[x.kunci] === undefined) ?? null;

const NAMA_BARANG_KOSONG = "Nama barang belum terbaca di perangkat ini";
const ANGKA_KASIR = "Utang dan limit dari kasir, belum diperiksa";
const ANGKA_TERSIMPAN = "Angka saat persetujuan diminta.";

/** [rev 3.56] Whether the request names an item (or a selling unit) that this device's catalogue copy does not hold. */
function barangBelumDikenal(p: P, katalog: Katalog): boolean {
  const r = (p.rincian ?? {}) as Record<string, unknown>;
  if (p.jenisAksi === "penyesuaian_stok") return typeof r.barang_id === "string" && !katalog.barang(r.barang_id);
  if (p.jenisAksi !== "harga_manual" || typeof r.satuan_jual_id !== "string") return false;
  const s = katalog.barisSatuan(r.satuan_jual_id);
  return !s || !katalog.barang(s.barangId);
}

/** [rev 3.56] A request in the words of its result: "Diskon nota · Rp 15.000". The amount is what was decided (the discount, not the nota's
 *  total); a stock adjustment has none. */
function sebutanPermintaan(p: P): string {
  const r = (p.rincian ?? {}) as Record<string, unknown>;
  const pg = (r.pengganti ?? {}) as Record<string, unknown>;
  const angka = p.jenisAksi === "diskon" ? r.jumlah : p.jenisAksi === "ongkir" ? r.ongkir : p.jenisAksi === "harga_manual" ? r.harga
    : p.jenisAksi === "koreksi" || p.jenisAksi === "koreksi_pembelian" ? pg.total_tampil : p.jenisAksi === "penyesuaian_stok" ? null : p.nilaiBanding;
  return `${JUDUL_JENIS[p.jenisAksi] ?? p.jenisAksi}${typeof angka === "number" ? ` · ${rupiah(angka)}` : ""}`;
}
/** [rev 3.56] The result of a decision, which names its request. */
const hasilPutusan = ({ p, keputusan }: Pick<Tanya, "p" | "keputusan">): string => `${keputusan === "disetujui" ? "Disetujui" : "Ditolak"}: ${sebutanPermintaan(p)}`;

/** [rev 3.56] For a request already decided the refusal says how. */
function judulTolak(j: Jawaban): string | undefined {
  const k = j.kode === "PERSETUJUAN_SUDAH_DIPUTUSKAN" ? (j.rincian as Record<string, unknown> | null)?.keputusan : null;
  return k === "disetujui" || k === "ditolak" ? `Permintaan ini sudah ${k}.` : undefined;
}

/** [rev 3.56] What became of a decision whose answer came while its store's page was not on the screen: a refusal, or the sentence to show. */
interface Kabar { p: P; tolak: Jawaban | null; teks: string; warna: "biru" | "kuning"; /** recorded: the request is no longer waiting */ putus: boolean }

/** [rev 3.56] Those outcomes, by user and store, until that store's page takes them (once). In this tab's memory only. */
class KabarTertunda {
  private isi = new Map<string, Kabar[]>();
  private pendengar = new Set<() => void>();
  dengar(f: () => void): () => void { this.pendengar.add(f); return () => { this.pendengar.delete(f); }; }
  taruh(kunci: string, k: Kabar): void {
    this.isi.set(kunci, [...(this.isi.get(kunci) ?? []), k]);
    for (const f of [...this.pendengar]) f();
  }
  ambil(kunci: string): Kabar[] {
    const x = this.isi.get(kunci) ?? [];
    this.isi.delete(kunci);
    return x;
  }
}
const kabarPerAdapter = new WeakMap<Adapter, KabarTertunda>();
function kabarUntuk(adapter: Adapter): KabarTertunda {
  let k = kabarPerAdapter.get(adapter);
  if (!k) kabarPerAdapter.set(adapter, (k = new KabarTertunda()));
  return k;
}

/** `jumlah` as a percentage of `dari`, to two decimals (15.000 of 120.000 -> "12,5"); exact integers, so no float is shown. */
function persenDari(jumlah: number, dari: number): string {
  const d = BigInt(dari);
  return persenDariBp(Number((BigInt(jumlah) * 20_000n + d) / (2n * d)));
}

/**
 * The figures of a request, per kind, from its rincian and from nilaiBanding / nilaiSelisih (which the database computes, 4.5): each only when
 * the request carries it, and nothing under a name this screen does not know. Null: the kind has no list here (its amount and its own part, if
 * any, are shown instead). The item of a stock adjustment or a manual price is named from the device's catalogue copy, the customer or the
 * supplier from `pihak`; the page reads both when they are not known.
 */
function angkaPermintaan(p: P, katalog: Katalog, pihak: Pihak): AngkaMinta[] | null {
  const r = (p.rincian ?? {}) as Record<string, unknown>;
  const pg = (r.pengganti ?? {}) as Record<string, unknown>;
  const teks = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);
  const uang = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) ? v : null);
  const hasil: AngkaMinta[] = [];
  const isi = (label: string, nilai: string | null, inti = false) => { if (nilai !== null) hasil.push({ label, nilai, inti }); };
  const barang = (nama: string | null) => hasil.push(nama === null ? { label: "Barang", nilai: NAMA_BARANG_KOSONG, inti: true, kalimat: NAMA_BARANG_KOSONG } : { label: "Barang", nilai: nama, inti: true });
  const namaDari = (x: Pihak[string] | undefined) => (x === undefined ? "Memuat nama…" : x?.nama ?? "Nama belum terbaca");
  /** [rev 3.56] whom the request is about, also while the name is being read or when it could not be */
  const siapa = () => {
    const x = pihakPermintaan(p);
    const siap = x ? pihak[x.kunci] : null;
    if (p.jenisAksi === "koreksi") {
      // always said; the old nota's customer beside it unless it is known to be the same one
      const label = "Pelanggan nota pengganti";
      const baru = idPengganti(p);
      const nota = notaLama(p);
      const lama = nota && pihak[nota.kunci];
      const nama = baru === PELANGGAN_UMUM_ID ? "Umum" : namaDari(baru === undefined ? lama : siap);
      const nilai = nota && baru !== undefined && lama?.id !== baru ? `${nama} (nota lama: ${namaDari(lama)})` : nama;
      hasil.push({ label, nilai, inti: true, kalimat: `${label}: ${nilai}` });
    } else if (x) {
      const label = x.jenis === "pelanggan" ? "Pelanggan" : "Supplier";
      hasil.push({ label, nilai: namaDari(siap), inti: true, kalimat: `${label}: ${namaDari(siap)}` });
    }
    if (siap && siap.lewat > 0) hasil.push({ label: "Tagihan lewat tempo", nilai: rupiah(siap.lewat), inti: true, kalimat: `Tagihan lewat tempo: ${rupiah(siap.lewat)}` });
  };
  const rp = (label: string, v: unknown, inti = false) => { const n = uang(v); if (n !== null) isi(label, rupiah(n), inti); };
  const tanggal = (label: string, v: unknown) => { const t = teks(v); if (t) isi(label, tanggalTampil(t)); };
  const banyak = (label: string, v: unknown, satuan: string) => { if (Array.isArray(v)) isi(label, `${v.length} ${satuan}`); };
  const tempat = (v: unknown) => { const t = teks(v); return t && labelTempat(t); };
  /** the replacement's total against the old one: nilaiBanding is the larger of the two, so the old total is known only when it was larger */
  const totalKoreksi = () => {
    const baru = uang(pg.total_tampil);
    if (baru !== null && p.nilaiBanding !== null && p.nilaiBanding > baru) rp("Total lama", p.nilaiBanding, true);
    rp("Total baru", baru, true);
  };
  /** a purchase or freight bill, as the document says it */
  const tagihan = (m: Record<string, unknown>) => {
    if (m.cara_bayar === "tempo") tanggal("Jatuh tempo", m.jatuh_tempo);
    const bayar = (m.bayar ?? {}) as Record<string, unknown>;
    if (uang(bayar.jumlah) !== null) isi("Dibayar", `${rupiah(uang(bayar.jumlah))}${tempat(bayar.tempat) ? ` dari ${tempat(bayar.tempat)}` : ""}`);
    isi("Catatan dokumen", teks(m.catatan));
  };
  switch (p.jenisAksi) {
    case "diskon": {
      const jumlah = uang(r.jumlah);
      const subtotal = uang(r.subtotal);
      if (jumlah !== null) isi("Diskon", `${rupiah(jumlah)}${subtotal !== null && subtotal > 0 && jumlah >= 0 ? ` (${persenDari(jumlah, subtotal)}% dari subtotal)` : ""}`, true);
      rp("Subtotal", subtotal);
      rp("Total nota", p.nilaiBanding, true);
      return hasil;
    }
    case "ongkir":
      rp("Ongkos kirim", r.ongkir, true);
      rp("Total nota", p.nilaiBanding, true);
      return hasil;
    case "tingkat_murah":
      isi("Tingkat harga", TINGKAT_PELANGGAN.find((t) => t.kunci === r.tingkat_harga)?.nama ?? null, true);
      rp("Total nota", p.nilaiBanding, true);
      return hasil;
    case "harga_manual": {
      const s = teks(r.satuan_jual_id) ? katalog.barisSatuan(teks(r.satuan_jual_id)!) : null;
      const b = s && katalog.barang(s.barangId);
      if (teks(r.satuan_jual_id)) barang(b ? `${b.nama} (${s.satuan})` : null);
      rp("Harga manual", r.harga, true);
      rp("Total nota", p.nilaiBanding, true);
      return hasil;
    }
    case "tempo_lewat": {
      siapa();
      if (pihakDibaca(p, pihak)) hasil.push({ label: "Utang dan limit tempo", nilai: "Memuat…", inti: true, kalimat: "Utang dan limit tempo: Memuat…" });
      else {
        // [rev 3.56] the figures read now; when the customer could not be read, those the database stored with the request (it wrote a boolean
        // tempo_boleh beside them); a request without that has only the till's, and then they are said to be unchecked
        const x = pihakPermintaan(p);
        const siap = x && pihak[x.kunci];
        const tersimpan = !siap && typeof r.tempo_boleh === "boolean";
        const perhatian = (nilai: string) => hasil.push({ label: "Perhatian", nilai, inti: true, kalimat: nilai });
        if (tersimpan && (uang(r.saldo_lewat) ?? 0) > 0) hasil.push({ label: "Tagihan lewat tempo", nilai: rupiah(uang(r.saldo_lewat)), inti: true, kalimat: `Tagihan lewat tempo: ${rupiah(uang(r.saldo_lewat))}` });
        rp(tersimpan ? "Utang pelanggan" : "Utang pelanggan sekarang", siap ? siap.saldo : r.saldo, true);
        // [rev 3.56] a Koreksi on tempo: the save leaves the old nota out of this debt; the stored figure already does. When the debt read
        // now is not above the stored one, the old nota is no part of it (it was paid, or it is another customer's): nothing to say
        const tanpaLama = typeof r.tempo_boleh === "boolean" ? uang(r.saldo) : null;
        if (siap && p.notaId && (tanpaLama === null || siap.saldo > tanpaLama)) perhatian(`Utang ini masih termasuk nota lama${p.notaNomor ? ` ${p.notaNomor}` : ""}`);
        // [rev 3.56] a stored limit is not in force while tempo is switched off, or without a number of days
        if (siap ? siap.limit === null : r.tempo_boleh === false) hasil.push({ label: "Tempo", nilai: PESAN_KODE.TEMPO_TIDAK_DIIZINKAN, inti: true, kalimat: PESAN_KODE.TEMPO_TIDAK_DIIZINKAN });
        else if (!siap && r.limit === null) isi("Limit tempo", "belum ada", true);
        else rp("Limit tempo", siap ? siap.limit : r.limit, true);
        if (!siap) perhatian(tersimpan ? ANGKA_TERSIMPAN : ANGKA_KASIR);
      }
      rp("Nota baru", p.nilaiBanding, true);
      return hasil;
    }
    case "koreksi":
      siapa();
      totalKoreksi();
      // + more to pay, - money back, against what was really paid on the old nota (the words of the Koreksi screen)
      if (p.nilaiSelisih === 0) isi("Selisih", "Tidak ada selisih", true);
      else if (p.nilaiSelisih !== null) rp(p.nilaiSelisih > 0 ? "Kurang bayar" : "Uang kembali", Math.abs(p.nilaiSelisih), true);
      banyak("Isi nota baru", pg.baris, "baris");
      return hasil;
    case "batalkan":
      rp("Total nota", p.nilaiBanding, true);
      if (p.nilaiSelisih !== null) rp("Uang kembali", Math.abs(p.nilaiSelisih), true);
      return hasil;
    case "kas_keluar":
      rp("Jumlah", p.nilaiBanding, true);
      isi("Jenis", teks(r.jenis) && labelJenisKeluar(teks(r.jenis)), true);
      return hasil;
    case "nota_kertas":
      // [rev 3.13] a paper nota: the approver sees the number and the date written on the paper (decision 228 binds both)
      isi("Nomor nota kertas", teks(r.nomor_kertas), true);
      tanggal("Tanggal nota kertas", r.tanggal_kertas);
      rp("Total nota", p.nilaiBanding, true);
      return hasil;
    case "penyesuaian_stok": {
      const b = teks(r.barang_id) ? katalog.barang(teks(r.barang_id)!) : null;
      if (teks(r.barang_id)) barang(b ? `${b.kode} · ${b.nama}` : null);
      if (teks(r.qty) && (r.arah === "tambah" || r.arah === "kurang")) isi("Stok", `${r.arah} ${qtyTampil(teks(r.qty))}${b ? ` ${b.satuanDasar}` : ""}`, true);
      if (r.retur_toqoo === true) isi("Retur penjualan Toqoo", "ya", true);
      return hasil;
    }
    case "pembelian":
      siapa();
      isi("Nomor nota", teks(r.nomor_nota), true);
      tanggal("Tanggal nota", r.tanggal_nota);
      banyak("Isi", r.baris, "baris");
      rp("Total", p.nilaiBanding, true);
      tagihan(r);
      return hasil;
    case "koreksi_pembelian":
      siapa();
      isi("Nomor nota", teks(pg.nomor_nota), true);
      tanggal("Tanggal nota", pg.tanggal_nota);
      banyak("Isi", pg.baris, "baris");
      totalKoreksi();
      tagihan(pg);
      return hasil;
    case "batalkan_pembelian":
      isi("Nomor nota", teks(r.nomor_nota), true);
      rp("Total", p.nilaiBanding, true);
      return hasil;
    case "pembagian_ongkir":
      siapa();
      isi("Nomor tagihan", teks(r.nomor_tagihan), true);
      tanggal("Tanggal tagihan", r.tanggal_tagihan);
      rp("Jumlah", p.nilaiBanding, true);
      tagihan(r);
      return hasil;
    case "batalkan_pembagian_ongkir":
      isi("Nomor tagihan", teks(r.nomor), true);
      rp("Jumlah", p.nilaiBanding, true);
      return hasil;
    case "bayar_supplier":
      siapa();
      rp("Jumlah", p.nilaiBanding, true);
      isi("Bayar dari", tempat(r.tempat), true);
      banyak("Untuk", r.alokasi, "tagihan");
      isi("Referensi", teks(r.referensi));
      isi("Catatan pembayaran", teks(r.catatan));
      return hasil;
    case "batalkan_pembayaran_supplier":
      rp("Jumlah", p.nilaiBanding, true);
      isi("Dibayar dari", tempat(r.tempat), true);
      return hasil;
    default:
      return null;
  }
}

/** The request in one line, for its confirmation: the kind, the nota, the main figures and who asks. */
function ringkasPermintaan(p: P, angka: AngkaMinta[] | null): string {
  const isi = angka ? angka.filter((a) => a.inti).map((a) => a.kalimat ?? `${a.label} ${a.nilai}`) : p.nilaiBanding !== null ? [rupiah(p.nilaiBanding)] : [];
  return [JUDUL_JENIS[p.jenisAksi] ?? p.jenisAksi, ...(p.notaNomor ? [p.notaNomor] : []), ...isi, `dari ${p.dimintaOlehNama ?? "?"}`].join(" · ");
}

/** What the card says about its request: the figures, or the part of its own kind (an expense, a transfer, a payment of pay slips). */
function RincianPermintaan({ p, angka, kategori, slip }: { p: P; angka: AngkaMinta[] | null; kategori: Record<string, string>; slip: Record<string, SlipGaji | null> }) {
  if (p.jenisAksi === "biaya" || p.jenisAksi === "pindah_uang") return <RincianKantor p={p} kategori={kategori} />;
  if (p.jenisAksi === "gaji") return <RincianGaji p={p} slip={slip} />;
  if (!angka?.length) return null;
  return (
    <dl className="my-1 grid grid-cols-[auto_1fr] gap-x-3 text-sm" data-testid="angka-permintaan">
      {angka.map((a) => (
        <div key={a.label} className="contents">
          <dt className="text-slate-600">{a.label}</dt>
          <dd className={`min-w-0 break-words${a.inti ? " font-semibold" : ""}`}>{a.nilai}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The document number a request names in its rincian. */
function nomorRincian(p: P): string | null {
  const r = (p.rincian ?? {}) as Record<string, unknown>;
  const pg = (r.pengganti ?? null) as Record<string, unknown> | null;
  const n = r.nomor_kertas ?? r.nomor_nota ?? r.nomor_tagihan ?? r.nomor ?? pg?.nomor_nota ?? null;
  return typeof n === "string" ? n : null;
}

const TEKS_HILANG = "Permintaan ini sudah diputuskan atau sudah kedaluwarsa.";

/** A refresh that arrives while the person acts on a card: every card stays where it is, and new requests come after them. */
const gabung = (lama: P[], baru: P[]): P[] => [...lama, ...baru.filter((b) => !lama.some((l) => l.id === b.id))];

/** [rev 3.56] What is said on the page about one decision: the refusal, or the sentence to show. `kunci`: the request or the PO it is about (one
 *  line each); `sebutan`: which one, when the sentence does not name it. */
interface Hasil { kunci: string; toko: string; tolak: Jawaban | null; teks: string; warna: "biru" | "kuning"; sebutan: string | null }

/** The decision asked for, waiting for its confirmation; the request is the one that was tapped, whatever the list does meanwhile.
 *  [rev 3.56] `dilihat`: what was said on the page when it was opened, which the decision clears. */
interface Tanya { p: P; keputusan: "disetujui" | "ditolak"; dilihat: readonly Hasil[] }

export function HalPersetujuan() {
  const { adapter, katalog, tokoAktif, saya, tandaiKoneksi, pilihToko } = useApp();
  useSyncExternalStore((f) => katalog.dengar(f), () => katalog.nomorVersi);
  const baca = useBaca();
  const toko = tokoAktif?.toko.id ?? null;
  const [daftar, setDaftar] = useState<P[] | null>(null);
  const { perToko, hitungUlang } = useJumlahPerToko();
  const niatTerbuka = useAdaNiatTerbuka();
  /** [rev 3.56] what became of the decisions answered here, in the order the answers came; apart from the error of a list read, which must not
   *  take their place. Also of the owner's PO decisions, by its number ([rev 3.50] decision 365; those that landed while the page was closed too) */
  const [hasil, setHasil] = useState<Hasil[]>([]);
  /** [rev 3.56] why the last list read failed, until the next good one */
  const [galatBaca, setGalatBaca] = useState<string | null>(null);
  /** [rev 3.56] the outcomes of decisions answered while this store's page was not on the screen, shown now that it is: until closed, or the page is left */
  const [susulan, setSusulan] = useState<Kabar[]>([]);
  const [pin, setPin] = useState<Pick<Tanya, "dilihat"> & { id: string } | null>(null);
  /** the note of each request, by its id */
  const [catatan, setCatatan] = useState<Record<string, string>>({});
  /** the ids of the last read: a card kept in place that is not in it was decided elsewhere, or expired */
  const [masihAda, setMasihAda] = useState<ReadonlySet<string>>(new Set());
  const [tanya, setTanya] = useState<Tanya | null>(null);
  /** the same as `tanya`, for a refresh that lands between two renders */
  const tanyaKini = useRef<Tanya | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const refDaftar = useRef<HTMLUListElement>(null);
  /** the store on the screen, and the number of the last list read started and shown: an answer that comes late is not shown over a newer one */
  const tokoKini = useRef(toko);
  const urutanBaca = useRef({ mulai: 0, tampil: 0 });
  /** [rev 3.56] the same for the reads of the waiting POs */
  const urutanPo = useRef({ mulai: 0, tampil: 0 });
  /** [rev 3.56] the page is on the screen: an answer that comes after it was left is kept for the next time */
  const terpasang = useRef(false);
  useEffect(() => { terpasang.current = true; return () => { terpasang.current = false; }; }, []);
  const [cari, setCari] = useState("");
  /** [rev 3.49] the store's expense category names by id, read (owner only) when a 'biaya' request names one not known yet */
  const [kategori, setKategori] = useState<Record<string, string>>({});
  /** [rev 3.50] the owner's waiting purchase orders (null until read; a failed read keeps the last list) */
  const [poMenunggu, setPoMenunggu] = useState<PoRingkas[] | null>(null);
  const kategoriDiminta = useRef(new Set<string>());
  /** [rev 3.51] the slips a 'gaji' request names, by id, read (owner only) when not known yet; null: not found in this store */
  const [slipGaji, setSlipGaji] = useState<Record<string, SlipGaji | null>>({});
  const slipDiminta = useRef(new Set<string>());
  /** [rev 3.56] the customers and suppliers the requests carry by id */
  const [pihak, setPihak] = useState<Pihak>({});
  /** [rev 3.56] the keys not to ask for now: they answered, or are being read and still within their time limit */
  const pihakDiminta = useRef(new Set<string>());
  /** [rev 3.56] the number of the last read started of each key: a given-up read that answers after a newer one was started is not used */
  const nomorPihak = useRef(new Map<string, number>());
  /** [rev 3.56] the time limits of the reads that are running */
  const batasPihak = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const batas = batasPihak.current;
    return () => { for (const t of batas) clearTimeout(t); batas.clear(); };
  }, []);
  /** [rev 3.56] the store `daftar` was read for: right after a switch it still holds the other store's requests, and nothing is read for those */
  const tokoDaftar = useRef<string | null>(null);
  /** [rev 3.56] the stores whose catalogue copy is being read for this page */
  const katalogDibaca = useRef(new Set<string>());

  const bukaTanya = useCallback((t: Tanya | null) => { tanyaKini.current = t; setTanya(t); }, []);
  // another store: its requests are not this one's, and a decision asked for there is not taken along
  useEffect(() => {
    if (tokoKini.current === toko) return;
    tokoKini.current = toko;
    setDaftar(null);
    bukaTanya(null);
    // [rev 3.56] nor are its waiting POs, and what was said about its last decision does not stand over this store's requests
    setPoMenunggu(null);
    setGalatBaca(null);
    setSusulan([]);
    // a PO result or refusal that waited for this store's page was put here by its KeputusanPo just before this effect: it stays
    setHasil((x) => x.filter((y) => y.toko === toko));
  }, [toko, bukaTanya]);

  const terapkan = useCallback((baru: P[]) => {
    const kotak = document.activeElement;
    const sedangIsi = !!kotak?.matches("input, select") && !!refDaftar.current?.contains(kotak);
    setMasihAda(new Set(baru.map((p) => p.id)));
    setDaftar((lama) => (lama && (tanyaKini.current || sedangIsi) ? gabung(lama, baru) : baru));
  }, []);
  // a note goes with its request
  useEffect(() => {
    if (!daftar) return;
    setCatatan((x) => {
      const tetap = Object.entries(x).filter(([id]) => daftar.some((p) => p.id === id));
      return tetap.length === Object.keys(x).length ? x : Object.fromEntries(tetap);
    });
  }, [daftar]);

  const pemilik = tokoAktif?.peran === "pemilik";
  const muat = useCallback(async () => {
    if (!toko) return;
    const no = ++urutanBaca.current.mulai;
    // [rev 3.8] the owner also sees the kinds only the owner decides (PersetujuanMenungguPemilik)
    const h = await baca(async () => {
      const [a, b] = await Promise.all([adapter.persetujuanMenunggu(toko), pemilik ? adapter.persetujuanMenungguPemilik(toko) : Promise.resolve([])]);
      return [...b, ...a].sort((x, y) => y.dibuatPada.localeCompare(x.dibuatPada));
    });
    if (tokoKini.current !== toko) return;
    if (!h.ok) {
      if (no > urutanBaca.current.tampil) setGalatBaca(h.masukUlang ? "Masuk ulang" : h.pesan);
      // [rev 3.56] the server answered that the sign-in ended: that is not a lost connection, and the read below would end the same way
      if (h.masukUlang) { tandaiKoneksi(false); return; }
    } else if (no > urutanBaca.current.tampil) {
      urutanBaca.current.tampil = no;
      tokoDaftar.current = toko;
      setGalatBaca(null);
      terapkan(h.nilai);
    }
    // [rev 3.50] the waiting POs: the owner only (putuskan_po is the owner's); a read of its own, so a failure does not hide the requests
    if (pemilik) {
      const noPo = ++urutanPo.current.mulai;
      const hp = await baca(() => adapter.poMenunggu(toko));
      // [rev 3.56] not the answer of a read started before the one on the screen, or before a decision: it would list a decided PO again
      if (hp.ok && tokoKini.current === toko && noPo > urutanPo.current.tampil) {
        urutanPo.current.tampil = noPo;
        setPoMenunggu(hp.nilai);
      }
    }
  }, [adapter, baca, toko, pemilik, terapkan, tandaiKoneksi]);
  useEffect(() => {
    void muat();
    const t = setInterval(() => { if (document.visibilityState === "visible") void muat(); }, 10_000);
    return () => clearInterval(t);
  }, [muat]);

  /** decided: the card leaves now, and a list read before the decision does not bring it back */
  const lepas = useCallback((id: string) => {
    urutanBaca.current.tampil = urutanBaca.current.mulai;
    setDaftar((x) => x && x.filter((y) => y.id !== id));
    if (tanyaKini.current?.p.id === id) bukaTanya(null);
  }, [bukaTanya]);

  // [rev 3.56] what became of this store's decisions while its page was not on the screen: taken once; after the effect of a store change
  const kabar = kabarUntuk(adapter);
  const kunciKabar = saya && toko ? `${saya.uid} ${toko}` : null;
  useEffect(() => {
    if (!kunciKabar) return;
    const ambil = () => {
      const x = kabar.ambil(kunciKabar);
      if (x.length) setSusulan((lama) => [...lama, ...x]);
      return x;
    };
    ambil();
    // the page was opened again before the answer came
    return kabar.dengar(() => {
      const x = ambil();
      for (const k of x) if (k.putus) lepas(k.p.id);
      if (x.length) void muat();
    });
  }, [kabar, kunciKabar, lepas, muat]);

  useEffect(() => {
    // [rev 3.56] not for the other store's requests, still held right after a switch (tokoDaftar); the same for the slips below
    if (!toko || !pemilik || tokoDaftar.current !== toko) return;
    const baru = (daftar ?? []).filter((p) => p.jenisAksi === "biaya").map((p) => (p.rincian as Record<string, unknown> | null)?.kategori_biaya_id)
      .filter((id): id is string => typeof id === "string" && !kategoriDiminta.current.has(id));
    if (!baru.length) return;
    for (const id of baru) kategoriDiminta.current.add(id);
    // a side read, never cancelled by the next refresh (ids are unique across stores, so names are only added); when it fails the id is
    // shown in place of the name until a later refresh reads it
    adapter.kategoriBiayaToko(toko).then((k) => setKategori((x) => ({ ...x, ...Object.fromEntries(k.map((y) => [y.id, y.nama])) }))).catch(() => {
      // asked again on the next refresh
      for (const id of baru) kategoriDiminta.current.delete(id);
    });
  }, [adapter, toko, pemilik, daftar]);

  useEffect(() => {
    if (!toko || !pemilik || tokoDaftar.current !== toko) return;
    const baru = [...new Set((daftar ?? []).filter((p) => p.jenisAksi === "gaji").flatMap(idSlipRincian))].filter((id) => !slipDiminta.current.has(id));
    for (const id of baru) {
      slipDiminta.current.add(id);
      // a side read per slip, never cancelled by the next refresh (ids are unique across stores, and the read is of this store); when it
      // fails the slip shows "Memuat slip…" and is asked again on the next refresh
      adapter.detailSlipGaji(toko, id).then((s) => setSlipGaji((x) => ({ ...x, [id]: s }))).catch(() => { slipDiminta.current.delete(id); });
    }
  }, [adapter, toko, pemilik, daftar]);

  // [rev 3.56] whom each request is about: side reads, never cancelled by the next refresh; one that failed, or did not
  // answer in time, is asked again then
  useEffect(() => {
    if (!toko || tokoDaftar.current !== toko) return;
    const baru = new Map((daftar ?? []).flatMap(bacaanPermintaan).filter((x) => !pihakDiminta.current.has(x.kunci)).map((x) => [x.kunci, x]));
    if (!baru.size) return;
    const catat = (kunci: string, janji: Promise<Pihak[string]>) => {
      const no = (nomorPihak.current.get(kunci) ?? 0) + 1;
      nomorPihak.current.set(kunci, no);
      pihakDiminta.current.add(kunci);
      const selesai = (isi: Pihak[string]) => {
        clearTimeout(batas);
        batasPihak.current.delete(batas);
        if (nomorPihak.current.get(kunci) !== no) return;
        // the late answer of a read that was given up is an answer too: the key is not asked again
        if (isi) pihakDiminta.current.add(kunci);
        else pihakDiminta.current.delete(kunci);
        setPihak((x) => ({ ...x, [kunci]: isi }));
      };
      const batas = setTimeout(() => selesai(null), BATAS_BACA_MS);
      batasPihak.current.add(batas);
      janji.then(selesai, () => selesai(null));
    };
    const supplier = [...baru.values()].filter((x) => x.jenis === "supplier");
    for (const x of baru.values()) {
      if (x.jenis === "pelanggan") catat(x.kunci, adapter.pelangganById(toko, x.id).then((o) => o && { id: x.id, nama: o.nama, saldo: o.saldoTempo, lewat: o.saldoLewat, limit: o.tempoAktif && o.lamaTempoHari !== null ? o.limitTempo : null }));
      if (x.jenis === "nota lama") {
        catat(x.kunci, adapter.notaById(toko, x.id).then((n) => n && { id: n.pelanggan_id, nama: n.pelanggan_id === PELANGGAN_UMUM_ID ? "Umum" : n.pembeli.nama, saldo: 0, lewat: 0, limit: null }));
      }
    }
    if (supplier.length) {
      const semua = adapter.daftarSupplier(toko, "", 1000, 0);
      for (const x of supplier) catat(x.kunci, semua.then((y) => { const s = y.find((z) => z.id === x.id); return s ? { id: x.id, nama: s.nama, saldo: 0, lewat: 0, limit: null } : null; }));
    }
  }, [adapter, toko, daftar]);

  // [rev 3.56] a phone that never opened Kasir has no catalogue copy: it is read in the background when a request names an item this device
  // does not know, and again at the next refresh while the item is still unknown
  useEffect(() => {
    if (!toko || tokoDaftar.current !== toko || katalogDibaca.current.has(toko) || !daftar?.some((p) => barangBelumDikenal(p, katalog))) return;
    katalogDibaca.current.add(toko);
    void katalog.pastikan(toko).catch(() => undefined).finally(() => { katalogDibaca.current.delete(toko); });
  }, [katalog, toko, daftar]);

  /** [rev 3.56] what is said about this store's decisions now */
  const tampak = hasil.filter((x) => x.toko === toko);
  /** [rev 3.56] an answer replaces only what was said about the same request or PO */
  const katakan = (h: Omit<Hasil, "toko">) => { if (toko) setHasil((x) => [...x.filter((y) => y.kunci !== h.kunci), { ...h, toko }]); };
  /** [rev 3.56] a new decision clears what the person had on the page before it, never what came since */
  const buangHasil = (dilihat: readonly Hasil[]) => setHasil((x) => x.filter((y) => !dilihat.includes(y)));
  /** [rev 3.56] the store may be changed, or the page left, while a decision is on its way: then the answer touches nothing on what is on the
   *  screen now, and is kept for this store's page */
  const simpanKabar = (k: Kabar): boolean => {
    if (terpasang.current && tokoKini.current === toko) return false;
    if (kunciKabar) kabar.taruh(kunciKabar, k);
    return true;
  };
  /** a decision the database recorded, from the phone or with a PIN */
  const tercatat = (t: Tanya) => {
    const teks = hasilPutusan(t);
    if (simpanKabar({ p: t.p, tolak: null, teks, warna: "biru", putus: true })) return;
    buangHasil(t.dilihat);   // of a PIN decision, whose press is inside its form; the phone's cleared them at the press
    katakan({ kunci: t.p.id, tolak: null, teks, warna: "biru", sebutan: null });
    lepas(t.p.id);
    void muat();
  };
  const putuskan = async (t: Tanya) => {
    const { p, keputusan } = t;
    if (!toko) return;
    const tutup = () => { if (tanyaKini.current?.p.id === p.id) bukaTanya(null); };
    buangHasil(t.dilihat);
    setSibuk(true);
    try {
      const j = await adapter.putuskanPersetujuan({ toko, kunci: kunciBaru(), permintaan_id: p.id, keputusan, cara: "ponsel", catatan: catatan[p.id]?.trim() || null });
      tandaiKoneksi(false);
      hitungUlang();
      if (j.ok) return tercatat(t);
      if (simpanKabar({ p, tolak: j, teks: "", warna: "kuning", putus: false })) return;
      katakan({ kunci: p.id, tolak: j, teks: "", warna: "kuning", sebutan: sebutanPermintaan(p) });
      tutup();
      void muat();
    } catch (e) {
      // [rev 3.56] an ended sign-in was answered by the server: nothing was decided. Any other failure leaves the outcome unknown
      const masukUlang = e instanceof GalatTransport && e.perluMasukUlang;
      tandaiKoneksi(!masukUlang);
      const nama = sebutanPermintaan(p);
      if (simpanKabar({ p, tolak: null, teks: masukUlang ? `Belum diputuskan: ${nama}. Sesi masuk sudah berakhir.` : `Hasil belum diketahui: ${nama}. Daftar dibaca ulang.`, warna: "kuning", putus: false })) return;
      katakan({ kunci: p.id, tolak: null, teks: masukUlang ? "Masuk ulang" : "Hasil belum diketahui. Daftar dibaca ulang.", warna: "kuning", sebutan: masukUlang ? null : nama });
      tutup();
      if (!masukUlang) { hitungUlang(); void muat(); }
    } finally {
      setSibuk(false);
    }
  };
  const tutupTanya = () => {
    const hilang = tanya && !masihAda.has(tanya.p.id);
    bukaTanya(null);
    if (hilang) void muat();
  };

  if (!toko) return null;
  const bolehPutus = PERAN_PENYETUJU.has(tokoAktif?.peran ?? "");
  // [rev 3.50] (decision 365) the waiting POs, then those no longer waiting whose decision is still open in this tab (read on every render)
  const poTampil = pemilik ? (poMenunggu ?? []).filter((p) => p.tokoId === toko) : [];
  if (pemilik && saya) for (const p of poPutusTerbuka(saya.uid, toko)) if (!poTampil.some((x) => x.id === p.id)) poTampil.push(p);
  const angkaDari = (p: P) => angkaPermintaan(p, katalog, pihak);
  const tampil = saring(daftar ?? [], cari, (p) => [JUDUL_JENIS[p.jenisAksi] ?? p.jenisAksi, p.notaNomor, nomorRincian(p), p.nilaiBanding, ...(angkaDari(p) ?? []).map((a) => a.nilai), p.alasan, p.dimintaOlehNama, waktuTampil(p.dibuatPada)]);
  return (
    <div className="max-w-5xl">
      <Judul kanan={<Tombol varian="kedua" onClick={muat}>Muat ulang</Tombol>}>Persetujuan</Judul>
      {galatBaca && !tampak.some((x) => x.teks === galatBaca) ? <PesanInfo warna="kuning">{galatBaca}</PesanInfo> : null}
      {/* an outcome told late names its request, which may have left the list; [rev 3.56] another decision does not clear it */}
      {susulan.map((k, i) => {
        const tutup = <Tombol varian="kedua" onClick={() => setSusulan((x) => x.filter((y) => y !== k))}>Tutup</Tombol>;
        return k.tolak
          ? <PesanTolak key={i} jawaban={k.tolak} judul={judulTolak(k.tolak)}><div className="flex flex-wrap items-center justify-between gap-2 text-sm">{sebutanPermintaan(k.p)}{tutup}</div></PesanTolak>
          : <PesanInfo key={i} warna={k.warna}><div className="flex flex-wrap items-center justify-between gap-2"><span>{k.teks}</span>{tutup}</div></PesanInfo>;
      })}
      {tampak.map((x) => {
        const sebutan = x.sebutan ? <div className="text-sm">{x.sebutan}</div> : null;
        return x.tolak ? <PesanTolak key={x.kunci} jawaban={x.tolak} judul={judulTolak(x.tolak)}>{sebutan}</PesanTolak> : <PesanInfo key={x.kunci} warna={x.warna}>{x.teks}{sebutan}</PesanInfo>;
      })}
      {perToko.filter((x) => x.toko.id !== toko && x.jumlah > 0).map((x) => (
        <PesanInfo key={x.toko.id}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{`${x.jumlah} permintaan menunggu di ${x.toko.nama}.`}</span>
            {/* as the store select of the frame: not while a PO decision is on its way or its outcome is unknown */}
            <Tombol varian="kedua" disabled={niatTerbuka} title={niatTerbuka ? "Selesaikan pengiriman yang belum pasti dulu" : undefined} onClick={() => pilihToko(x.toko.id)}>Buka toko itu</Tombol>
          </div>
        </PesanInfo>
      ))}
      {poTampil.length ? (
        <section aria-label="PO menunggu" className="mb-4 flex flex-col gap-2">
          <h2 className="font-semibold">PO menunggu</h2>
          <ul className="flex flex-col gap-2" aria-label="Daftar PO menunggu">
            {poTampil.map((po) => (
              <li key={po.id} aria-label={`PO ${po.nomor}`} className="rounded bg-white p-3">
                <div className="flex justify-between">
                  <b>{po.supplierNama} · <Link className="text-blue-700 underline" to={`/po/${po.id}`}>{po.nomor}</Link></b>
                  <span>{rupiah(po.total)}</span>
                </div>
                <div className="text-xs text-slate-600">
                  {po.jumlahBaris} baris · {po.hargaTermasukPpn ? "harga termasuk PPN" : "harga belum termasuk PPN"}{po.catatan ? ` · ${po.catatan}` : ""}
                </div>
                <div className="text-xs text-slate-500">dari {po.dibuatOlehNama ?? "?"} · {waktuTampil(po.dibuatPada)}</div>
                {/* [rev 3.56] its decision buttons (in the fieldset; "Kirim ulang" and "Periksa" are not) send at once: that press clears */}
                <div className="mt-2" onClickCapture={(e) => { if ((e.target as Element).closest("fieldset button")) buangHasil(tampak); }}>
                  <KeputusanPo toko={toko} po={po} onSelesai={(teks) => {
                    urutanPo.current.tampil = urutanPo.current.mulai;   // [rev 3.56] a PO read started before the decision is dropped
                    katakan({ kunci: `po ${po.id}`, tolak: null, teks, warna: "biru", sebutan: null });
                    hitungUlang(); void muat();
                  }} onTolak={(j) => { katakan({ kunci: `po ${po.id}`, tolak: j, teks: "", warna: "kuning", sebutan: `PO ${po.nomor}` }); void muat(); }} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {daftar?.length ? <SaringDaftar nilai={cari} ubah={setCari} placeholder="Cari jenis, nomor, jumlah, alasan, peminta" hasil={{ tampil: tampil.length, total: daftar.length }} /> : null}
      {daftar?.length === 0 ? <p className="text-slate-400">Tidak ada permintaan</p> : null}
      {!!daftar?.length && !tampil.length ? <TidakCocok onHapus={() => setCari("")} /> : null}
      <ul ref={refDaftar} className="flex flex-col gap-2" aria-label="Permintaan persetujuan">
        {tampil.map((p) => {
          const angka = angkaDari(p);
          const ditanya = tanya?.p.id === p.id;
          const hilang = !masihAda.has(p.id) && !ditanya;
          const dibaca = pihakDibaca(p, pihak);
          return (
          <li key={p.id} className="rounded bg-white p-3">
            <div className="flex justify-between">
              <b>{JUDUL_JENIS[p.jenisAksi] ?? p.jenisAksi}{p.notaNomor ? ` · ${p.notaNomor}` : ""}</b>
              {/* the kinds with a list of figures name this amount there: alone it reads as the discount, when it is the nota's total */}
              <span>{!angka && p.nilaiBanding !== null ? rupiah(p.nilaiBanding) : ""}</span>
            </div>
            <div className="text-sm">{p.alasan}</div>
            <RincianPermintaan p={p} angka={angka} kategori={kategori} slip={slipGaji} />
            <div className="text-xs text-slate-500">dari {p.dimintaOlehNama ?? "?"} · {waktuTampil(p.dibuatPada)} · berlaku s.d. {waktuTampil(p.kedaluwarsaPada)}</div>
            {bolehPutus && p.dimintaOleh !== saya?.uid ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {hilang ? <p className="w-full text-sm font-semibold text-amber-900">{TEKS_HILANG}</p> : null}
                <input aria-label="Catatan" placeholder="Catatan" className="rounded border px-2 py-1 text-sm" value={catatan[p.id] ?? ""} disabled={ditanya}
                  onChange={(e) => { const teks = e.target.value; setCatatan((x) => ({ ...x, [p.id]: teks })); }} />
                <Tombol disabled={tanya !== null || hilang} onClick={() => bukaTanya({ p, keputusan: "disetujui", dilihat: tampak })}>Setujui</Tombol>
                <Tombol varian="bahaya" disabled={tanya !== null || hilang} onClick={() => bukaTanya({ p, keputusan: "ditolak", dilihat: tampak })}>Tolak</Tombol>
              </div>
            ) : (
              <div className="mt-2">
                {/* [rev 3.56] as the phone decision: not sent for a request that is gone, or while whom it is about is still being read (here a
                    refusal waits too, at most BATAS_BACA_MS: FormPin cannot hold back its approval alone) */}
                {hilang ? <p className="text-sm font-semibold text-amber-900">{TEKS_HILANG}</p>
                  : dibaca && pin?.id === p.id ? <p className="text-sm font-semibold text-amber-900">Tunggu: data {dibaca.jenis} permintaan ini masih dibaca.</p> : null}
                {pin?.id === p.id ? (
                  <fieldset disabled={hilang || !!dibaca}>
                    <FormPin toko={toko} permintaanId={p.id} jenisAksi={p.jenisAksi} onSelesai={(keputusan) => { setPin((x) => (x?.id === p.id ? null : x)); hitungUlang(); tercatat({ p, keputusan, dilihat: pin.dilihat }); }} />
                  </fieldset>
                ) : <Tombol varian="kedua" disabled={hilang} onClick={() => setPin({ id: p.id, dilihat: tampak })}>Putuskan dengan PIN</Tombol>}
              </div>
            )}
          </li>
          );
        })}
      </ul>
      {tanya ? (
        <Konfirmasi judul={tanya.keputusan === "disetujui" ? "Setujui permintaan ini?" : "Tolak permintaan ini?"} ya={tanya.keputusan === "disetujui" ? "Ya, setujui" : "Ya, tolak"}
          bahaya={tanya.keputusan === "ditolak"} nonaktif={sibuk} yaNonaktif={!masihAda.has(tanya.p.id) || (tanya.keputusan === "disetujui" && !!pihakDibaca(tanya.p, pihak))} onYa={() => void putuskan(tanya)} onBatal={tutupTanya}>
          <p>{ringkasPermintaan(tanya.p, angkaDari(tanya.p))}</p>
          {catatan[tanya.p.id]?.trim() ? <p>Catatan: {catatan[tanya.p.id]!.trim()}</p> : null}
          {/* while the decision is on its way the request may leave the list because of this very decision */}
          {!sibuk && !masihAda.has(tanya.p.id) ? <PesanInfo warna="kuning">{TEKS_HILANG}</PesanInfo> : null}
        </Konfirmasi>
      ) : null}
    </div>
  );
}
