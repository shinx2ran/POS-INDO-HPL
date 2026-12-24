// Kasir (0.1 cashier core; 5; 8.5): the item search, the cart, the customer and tier, discount and
// delivery fee within the store's limits or with an approval, payment by cash, transfer or tempo, save
// (simpan_nota) and print. The device asks, the database decides: the total sent is only `total_tampil`.
// [two-store cart] A cart with items of both stores is saved with one press as two notas, one per store (simpan_keranjang): the
// cart is split by each line's store, each store has its own total and payment, and what belongs to one nota (discount, delivery
// fee, faktur pajak, manual price, paper mode, hold) is off for it.
// [rev 3.13] (decision 282) "Nota kertas" is a mode of this till: the same cart saved as a paper nota (simpan_nota_kertas).
import type { DataSimpanKeranjang, Jawaban } from "@pos/kontrak";
import { catatPakai, type RiwayatCari } from "@pos/cari";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { useLocation, useNavigate } from "react-router";
import { type BarisKatalog, type NotaLengkap, PELANGGAN_UMUM_ID, type PelangganToko, type TingkatHarga } from "../data/jenis.ts";
import {
  adaTarifKomisi,
  type BagianToko,
  bayarBagian,
  type BayarBagian,
  adaIsianBagian,
  dariMuatan,
  HARGA_MANUAL_MAKS,
  fiturTerpasang,
  galatCampur,
  galatMetode,
  hargaUntuk,
  asalBaris,
  hitungKeranjang,
  type IsianKertas,
  jumlahKomisi,
  kembaliSatuToko,
  komisiDariMuatan,
  komisiDariNota,
  komisiKeranjang,
  PAJAK_KOMISI_GAGAL,
  type PajakKomisi,
  pajakKomisiDari,
  sidikKomisi,
  sifatPenerima,
  namaPersetujuanKeranjang,
  keranjangDariNota,
  type Keranjang,
  keranjangKosong,
  type Metode,
  type MetodeKasir,
  muatanNota,
  muatanKeranjang,
  muatanNotaKertas,
  namaMetode,
  pecahKeranjang,
  periksaPersetujuan,
  persetujuanBagian,
  periksaQty,
  rincianNotaKertas,
  satuanHarga,
  sidikHargaKertas,
  sidikNotaKertas,
  tambahBaris,
  tanpaPersetujuan,
  tingkatSendiri,
  tokoKeranjang,
} from "../data/keranjang.ts";
import type { BarisKeranjang, KomisiBayar, ProyekKeranjang } from "../data/keranjang.ts";
import { dibayarSejakNota, teksCekPembayaran, teksPeringatan, useVersiKabar } from "../data/kabar-komisi.ts";
import { denganBatas, type HasilKirim, kunciBaru } from "../data/kirim.ts";
import { akhiriKirim, type AksiRagu, catatRagu, daftarRagu, dengarRagu, hapusRagu, kembalikanRagu, type NotaRagu, raguKunci, samaKiriman, sampaiKirim, sedangDikirim } from "../data/ragu.ts";
import { titipPeringatan } from "../data/titipan-peringatan.ts";
import { BATAS_BACA, bacaDenganUlang } from "../data/ulang.ts";
import { hargaiUlangBagi, ketikHarga, lepasAsalYatim, lepasBagi, milliAman, rapikanKembaran, type HasilRapikan, tanpaTandaBagi } from "../data/kembaran.ts";
import { angka, qtyMasukan, qtyTampil, rupiah, tanggalTampil, tanggalWib, uangMasukan, waktuTampil } from "../data/waktu.ts";
import { bacaRiwayatLokal, CariBarang, type CariBarangRef, type PilihanBarang, simpanRiwayatLokal } from "../komponen/CariBarang.tsx";
import { useKirim } from "../komponen/kirim.ts";
import { DialogPersetujuan } from "../komponen/Persetujuan.tsx";
import { DialogIdentitas } from "../komponen/IsiIdentitas.tsx";
import { KabarTukangKasir } from "../komponen/KabarBayar.tsx";
import { BarisProyekKomisi, DialogProyek, DialogTukang, pesanTanpaKomisi, TombolProyekTukang } from "../komponen/ProyekKomisi.tsx";
import type { TukangDipilih } from "../komponen/TukangBaru.tsx";
import { useJagaTutup } from "../komponen/useJagaTutup.ts";
import { useLayarTerkunci } from "../komponen/useLayarTerkunci.ts";
import { teksBelumDibayar } from "../komponen/BayarKomisi.tsx";
import { DialogDitahan, useDaftarDitahan } from "../komponen/DaftarDitahan.tsx";
import { KotakQty } from "../komponen/KotakQty.tsx";
import { KotakUang } from "../komponen/KotakUang.tsx";
import { jebakTab } from "../komponen/useJebakFokus.ts";
import { teksSebelumPindaian } from "../data/pindaian.ts";
import { InputUang, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";
import { PESAN_KODE } from "@pos/kontrak";

/** The answer of the two-store save, with the screen's nota type (the notas in ascending store id). */
type DataKeranjang = Omit<DataSimpanKeranjang, "nota"> & { nota: NotaLengkap[] };

/**
 * Why Kasir still holds work (what a held cart or a Koreksi arriving would destroy): `menunggu` a save in flight or of unknown outcome,
 * `koreksi` an active Koreksi, `isi` a cart with lines. The first that holds, in that order; the advice differs.
 */
export type SebabKasir = "isi" | "koreksi" | "menunggu";
/** Said where a held cart (Ditahan) or a Koreksi (Riwayat) was asked for while Kasir still holds work: nothing is loaded and nothing is lost. */
export const PESAN_KASIR_BELUM_SELESAI = "Kasir masih berisi pekerjaan yang belum selesai. Proses, tahan, atau kosongkan dulu.";
export const PESAN_KASIR_KOREKSI = "Kasir masih berisi pekerjaan yang belum selesai. Proses atau batalkan koreksi dulu.";
export const PESAN_KASIR_MENUNGGU = "Kasir masih menunggu kepastian satu nota. Buka Kasir, lalu tekan Periksa nota ini.";
export const pesanKasirPenuh = (s: SebabKasir): string => (s === "menunggu" ? PESAN_KASIR_MENUNGGU : s === "koreksi" ? PESAN_KASIR_KOREKSI : PESAN_KASIR_BELUM_SELESAI);
const PESAN_MUAT_KOMISI = "Memuat proyek dan tukang…";
/** The change is as prominent as the Total: same size and weight. [rev 3.54] Beside the money received, so both stay above the sticky total on a low screen. */
const KEMBALI = "ml-auto pb-1 text-right text-2xl font-bold tabular-nums";
/** The title of Kosongkan, Batal koreksi and Tahan while a save is in flight or of unknown outcome (the cart and its key must stay). */
const CATATAN_TUNGGU = "Tunggu sampai nota ini pasti tersimpan atau tidak (tekan Periksa nota ini).";

/** [old stock first] what the cashier is told when the split moved quantity to the twin (CV) item, left old stock unsold, or the stock changed under a refused save */
const PESAN_BAGI = "Stok lama tidak cukup; sisanya diambil dari stok CV. Periksa total.";
const PESAN_SISA_LAMA = "Sisa stok lama tidak cukup untuk satu satuan ini; jual satuan kecilnya dulu.";
const PESAN_STOK_BERUBAH = "Stok berubah; keranjang disesuaikan. Periksa total, lalu tekan Proses lagi.";
/** [rev 3.56] the big unit two halves came from was switched off: they are ordinary lines of the small unit again (a typed price, and a paper nota's, stays) */
const PESAN_BESAR_MATI = "Satuan besarnya tidak dijual lagi; keranjang disesuaikan. Periksa total, lalu tekan Proses lagi.";
/** a split's own note first, then the words of the press, joined by a space */
const dengan = (bagi: string | null, pesan: string): string => (bagi ? `${bagi} ${pesan}` : pesan);
const PESAN_X_CUKUP = "Stok lama masih cukup; semua diambil dari stok lama. Periksa total.";
const pesanBagi = (r: Pick<HasilRapikan, "terbagi" | "sisa">): string | null => [r.sisa ? PESAN_SISA_LAMA : null, r.terbagi ? PESAN_BAGI : null].filter(Boolean).join(" ") || null;

/** [rev 3.56] the typed price belonged to the unit it was typed for */
const PESAN_MANUAL_LEPAS = "Harga manual dilepas karena satuan diganti. Ketik lagi bila perlu.";
/** [rev 3.56] what is said when the chosen method moves into the two stores' parts, and back */
const pesanBayarDua = (m: MetodeKasir): string => (m === "campur" ? "Keranjang jadi dua toko: Tunai + Transfer tidak bisa dipakai. Pilih cara bayar tiap toko."
  : `Keranjang jadi dua toko: cara bayar ${namaMetode(m)} dipakai untuk tiap toko. ${m === "transfer" ? "Isi referensi tiap toko." : "Periksa cara bayarnya."}`);
const PESAN_ISIAN_LEPAS = "Diskon nota dan ongkos kirim per toko dilepas karena keranjang kembali satu toko. Isi lagi bila perlu.";
/** [rev 3.56] a Tahan whose answer never came: pressing Tahan again sends the same request, so the cart is held once */
const PESAN_TAHAN_RAGU = "Hasil Tahan belum diketahui. Keranjang ini mungkin sudah masuk daftar Ditahan. Tekan Tahan lagi untuk memeriksa.";
/** [rev 3.56] Periksa does not find a sale that another page may still be sending: not found says nothing yet */
const PESAN_MASIH_DIKIRIM = "Nota ini masih dalam pengiriman. Tunggu sebentar, lalu tekan Periksa nota ini lagi.";
/** [rev 3.56] a resend answered KUNCI_SUDAH_DIPAKAI: an earlier send of the key landed */
const PESAN_SUDAH_LEBIH_DULU = "Penjualan ini sudah tersimpan lebih dulu. Tekan Periksa nota ini.";
/** [rev 3.56] the cart moved to a store without the customer's terms: the tier the cashier had chosen is gone with him */
const PESAN_TINGKAT_SENDIRI = "Tingkat harga kembali ke Sendiri. Periksa total.";
/** [rev 3.56] a refresh of the catalogue changed the price of a line in the open cart */
const PESAN_HARGA_BERUBAH = "Harga berubah. Periksa total.";
/** [rev 3.56] Periksa found one nota of a request that went to two stores, and the database's stored answer could not be read to settle it */
const PESAN_SATU_DARI_DUA = "Nota ini dikirim untuk dua toko. Periksa Riwayat toko lain juga.";
/** [rev 3.56] Periksa found the cart as it was sent before the cashier changed it */
const pesanSebelumDiubah = (notas: readonly NotaLengkap[]): string =>
  `Yang tersimpan adalah keranjang sebelum diubah: ${notas.map((n) => `${n.nomor} ${rupiah(n.total)}`).join(" dan ")}. Perubahan sesudahnya BELUM tersimpan. Periksa nota yang tercetak, lalu masukkan yang belum ada sebagai nota baru.`;
/** [rev 3.56] The same lines and total, but the payment or the customer was changed: the way out is Batalkan of that nota, not a second one */
const pesanBayarDiubah = (notas: readonly NotaLengkap[]): string =>
  `Yang tersimpan adalah nota sebelum diubah: ${notas.map((n) => `${n.nomor} ${rupiah(n.total)}`).join(" dan ")}. Cara bayar atau pelanggan yang diubah sesudahnya BELUM tersimpan. Periksa nota yang tercetak. Bila salah, batalkan nota itu dari Riwayat, lalu masukkan lagi.`;
/** [rev 3.56] One store's lines as a text to compare: item, unit and quantity, in their order (the books write a quantity as "1.000", the cart as "1"). */
const tandaBaris = (toko: string, baris: readonly { barang_id: string | null; satuan_jual_id: string | null; qty: string }[]): string =>
  `${toko}: ${baris.map((b) => `${b.barang_id} ${b.satuan_jual_id} ${milliAman(b.qty)}`).join(", ")}`;
/** The same of a saved nota (its delivery fee is a line of its own there; the total tells that one). */
const tandaNota = (n: NotaLengkap): string => tandaBaris(n.toko_id, n.baris.filter((b) => b.jenis_baris === "barang").sort((a, b) => a.no_baris - b.no_baris));
/** [rev 3.56] One store's customer (null = Umum) and its payments, method and amount, as a text to compare; never the money received or the change. */
const tandaBayar = (toko: string, pelangganId: string | null | undefined, bayar: readonly { metode: string; jumlah: number }[]): string =>
  `${toko}: ${pelangganId ?? PELANGGAN_UMUM_ID} ${bayar.map((p) => `${p.metode} ${p.jumlah}`).sort().join(", ")}`;
/** A request as it was sent, one part per store: each of the four saves carries its lines, customer and payments in a place of its own. */
const isiKiriman = (r: NotaRagu) => {
  type Isi = { toko_id?: string; baris?: Parameters<typeof tandaBaris>[1]; pelanggan_id?: string | null; pembayaran?: Parameters<typeof tandaBayar>[2] };
  const m = r.muatan as Isi & { bagian?: Isi[]; nota?: Isi; pengganti?: Isi };
  return (m.bagian ?? [m.nota ?? m.pengganti ?? m]).map((x) => ({ toko: x.toko_id ?? r.toko, baris: x.baris ?? [], pelangganId: x.pelanggan_id, bayar: x.pembayaran ?? [] }));
};
/** [rev 3.56] The refusals that say the till's copy is old: of the customer's terms (tier, debt, limit), or of the store's rules (limits, payment methods). */
const TOLAK_SYARAT: ReadonlySet<string> = new Set(["HARGA_BERUBAH", "TINGKAT_PERLU_PERSETUJUAN", "TEMPO_TIDAK_DIIZINKAN", "TEMPO_JATUH_TEMPO", "TEMPO_LEWAT_LIMIT"]);
const TOLAK_ATURAN: ReadonlySet<string> = new Set(["DISKON_PERLU_PERSETUJUAN", "ONGKIR_PERLU_PERSETUJUAN", "METODE_TIDAK_AKTIF", "BAYAR_CAMPUR_BELUM"]);
/**
 * [rev 3.56] A paper nota that takes an item below zero in a store on "Stok minus: Blokir", on an approval the owner did not decide: the reason and what
 * is short, in place of the code's own words ("Tidak boleh menyetujui permintaan sendiri" says neither). null for every other refusal.
 */
export function pesanKertasKurang(j: Pick<Jawaban, "kode" | "rincian"> | null): string | null {
  const r = (j?.rincian ?? {}) as { sebab?: unknown; baris?: unknown };
  if (j?.kode !== "PERSETUJUAN_SENDIRI_DILARANG" || r.sebab !== "stok_kurang" || !Array.isArray(r.baris) || !r.baris.length) return null;
  const baris = r.baris as { kode?: unknown; kurang?: unknown }[];
  const daftar = baris.slice(0, 3).map((b) => `${String(b.kode ?? "?")} kurang ${qtyTampil(String(b.kurang ?? ""))}`).join(", ") + (baris.length > 3 ? ` dan ${baris.length - 3} barang lain` : "");
  return `Stok tidak cukup untuk nota kertas ini (${daftar}) dan toko ini memakai Blokir. Nota kertas seperti ini hanya boleh disetujui Pemilik. Tekan Proses untuk minta persetujuan Pemilik.`;
}
/** [rev 3.56] a Koreksi whose payment has no usable method yet */
const PESAN_PILIH_KEMBALI = "Pilih cara mengembalikan uang: Tunai atau Transfer";
const PESAN_PILIH_BAYAR = "Pilih cara bayar: Tunai, Transfer atau Tempo";

/** The note beside the options a two-store cart cannot carry (they belong to one nota and have no owner among two). */
const CATATAN_DUA_TOKO = "Untuk keranjang dua toko: simpan per toko";

const PESAN_QTY: Record<string, string> = {
  QTY_HARUS_BULAT: PESAN_KODE.QTY_HARUS_BULAT ?? "Qty harus bulat",
  QTY_PECAHAN_TIDAK_VALID: PESAN_KODE.QTY_PECAHAN_TIDAK_VALID ?? "Qty pecahan tidak valid",
  QTY_TIDAK_VALID: PESAN_KODE.QTY_TIDAK_VALID ?? "Qty tidak valid",
};

type Dialog =
  /** `tokoId`: a two-store cart's tempo approval is asked in that store (an approval belongs to its own store) */
  | { jenis: "diskon" | "ongkir" | "tingkat_murah" | "tempo_lewat"; rincian: Record<string, unknown>; ket: string; tokoId?: string }
  | { jenis: "nota_kertas"; rincian: Record<string, unknown>; ket: string; sidik: string }
  | { jenis: "koreksi"; rincian: Record<string, unknown>; ket: string; sidik: string; kembali: number; metode: MetodeKasir | null; selisih: SelisihKoreksi | null };

/** koreksi_nota's `selisih`: how the difference of a Koreksi is paid (or given back); null when there is none. */
type SelisihKoreksi = { metode: MetodeKasir; uang_diterima: number | null; referensi: string | null };

/**
 * [rev 3.7] Koreksi of a nota from Riwayat (4.5 koreksi_nota): the cart starts from the old nota, the
 * database settles the money. `dibayar` is the device's reading of _dibayar(old) (dibayarNota), corrected by
 * the database's KOREKSI_SELISIH_TIDAK_VALID {arah, jumlah}; `sisaTempo` the old nota's open tempo, which
 * the replacement's own tempo check does not count twice.
 */
export interface ModeKoreksi {
  nota: NotaLengkap;
  dibayar: number;
  sisaTempo: number;
}

/** Customer picker: DaftarPelanggan of the cart's store (8.2), Umum when none. `kanan`: small buttons on the same line ("Proyek", "Tukang"). */
function PilihPelanggan({ toko, pelanggan, ubah, kanan }: { toko: string; pelanggan: PelangganToko | null; ubah: (p: PelangganToko | null) => void; kanan?: React.ReactNode }) {
  const { adapter } = useApp();
  const [cari, setCari] = useState("");
  const [daftar, setDaftar] = useState<PelangganToko[]>([]);
  const [buka, setBuka] = useState(false);
  // [rev 3.56] opened again it starts empty (rows and search text): the rows of its last list hold the tier and the debt of that moment
  useEffect(() => {
    if (!buka) return;
    let batal = false;
    const t = setTimeout(() => {
      adapter.daftarPelanggan(toko, cari, 20, 0).then((d) => { if (!batal) setDaftar(d); }).catch(() => undefined);
    }, 150);
    return () => { batal = true; clearTimeout(t); };
  }, [adapter, toko, cari, buka]);
  return (
    <div className="relative">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-sm">Pelanggan:</span>
        <span className="font-semibold" data-testid="pelanggan">{pelanggan?.nama ?? "Umum"}</span>
        <Tombol varian="kedua" className="px-2 py-1" onClick={() => { if (!buka) { setDaftar([]); setCari(""); } setBuka(!buka); }}>Ganti</Tombol>
        {pelanggan ? <Tombol varian="kedua" className="px-2 py-1" onClick={() => ubah(null)}>Umum</Tombol> : null}
        {kanan}
      </div>
      {pelanggan ? (
        <div className="text-xs text-slate-600">
          {pelanggan.kode} · tingkat {pelanggan.tingkatHarga ?? "standar"}
          {pelanggan.tempoAktif ? <> · tempo {rupiah(pelanggan.saldoTempo)} / {rupiah(pelanggan.limitTempo)}</> : null}
          {pelanggan.saldoLewat > 0 ? <span className="text-red-600"> · lewat jatuh tempo {rupiah(pelanggan.saldoLewat)}</span> : null}
          {pelanggan.catatanKasir ? <> · {pelanggan.catatanKasir}</> : null}
        </div>
      ) : null}
      {buka ? (
        <div className="absolute z-30 mt-1 w-80 rounded border bg-white p-2 shadow-lg">
          <input aria-label="Cari pelanggan" autoFocus className="w-full rounded border border-slate-300 px-2 py-1" value={cari} onChange={(e) => setCari(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") setBuka(false); }} />
          <ul className="max-h-60 overflow-auto">
            {daftar.map((p) => (
              <li key={p.pelangganId}>
                <button type="button" className="w-full px-2 py-1 text-left hover:bg-blue-50" onClick={() => { ubah(p.pelangganId.endsWith("000000000001") ? null : p); setBuka(false); }}>
                  {p.nama} <span className="text-xs text-slate-500">{p.kode}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/** Another customer (or Umum): every cart approval names its customer (decision 182), so they go. */
const gantiPelanggan = (x: Keranjang, p: PelangganToko | null): Keranjang => ({
  ...x, pelanggan: p, tingkat: null, persetujuanTingkatId: null, persetujuanTempoId: null, jenisNota: p?.jenisNotaBiasa ?? "eceran", fakturOtomatis: p?.jenisNotaBiasa === "faktur_pajak",
  persetujuanDiskonId: null, persetujuanOngkirId: null,
  bayarToko: Object.fromEntries(Object.entries(x.bayarToko).map(([t, b]) => [t, { ...b, persetujuanTempoId: null, persetujuanDiskonId: null, persetujuanOngkirId: null }])),
});

/** One tahan_nota request: its key, store, payload and the name given. */
interface KirimTahan { kunci: string; toko: string; muatan: Record<string, unknown>; nama: string }

/** The quantity cell being typed in: what F9 takes first (`komit`), and whether an IME is composing in it. */
interface SedangDiisi { komit: () => "salah" | "sama" | "ubah"; menyusun: () => boolean }

/** The quantity cell of a cart line: the dots show while typing; the number is taken when the box is left or Enter is pressed (as before). */
function QtyBaris({ label, salah, qty, pakai, selesai, sedangDiisi }: { label: string; salah: boolean; qty: string; pakai: (q: string) => void; selesai: () => void; sedangDiisi: { current: SedangDiisi | null } }) {
  const [teks, setTeks] = useState(qtyTampil(qty));
  const [cacat, setCacat] = useState(false);
  /** Takes the typed number now (a keyboard save does not leave the cell first): false when it is not a quantity */
  const komit = (): "salah" | "sama" | "ubah" => {
    const q = qtyMasukan(teks);
    if (!q) { setCacat(true); return "salah"; }
    pakai(q);
    return q === qty ? "sama" : "ubah";
  };
  const menyusun = useRef(false);
  const komitRef = useRef(komit);
  komitRef.current = komit;
  // this cell's own entry in `sedangDiisi`: taken back when the cell is left OR redrawn (a commit changes its key, and a removed
  // input gets no blur), so a later F9 never runs a cell that is gone and puts an old number back
  const milik = useRef<SedangDiisi | null>(null);
  useEffect(() => () => { if (milik.current && sedangDiisi.current === milik.current) sedangDiisi.current = null; }, [sedangDiisi]);
  return (
    <KotakQty titikKoma aria-label={label} aria-invalid={cacat || undefined} className={`kontrol-baris h-9 w-16 rounded border px-1 text-right max-[799px]:h-11 ${salah || cacat ? "border-red-500" : "border-slate-300"}`}
      value={teks} onTeks={(t) => { setCacat(false); setTeks(t); }}
      onFocus={() => { milik.current = { komit: () => komitRef.current(), menyusun: () => menyusun.current }; sedangDiisi.current = milik.current; }}
      onSusun={(b) => { menyusun.current = b; }}
      onBlur={() => {
        if (sedangDiisi.current === milik.current) sedangDiisi.current = null;
        const q = qtyMasukan(teks);
        if (q) pakai(q);
        else { setTeks(qtyTampil(qty)); setCacat(false); }
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        e.currentTarget.blur();   // takes the number
        selesai();
      }} />
  );
}

/**
 * `aktif`: the screen is on show (the Kasir page, or the quick-Kasir panel while open). Kerangka keeps ONE instance mounted while
 * the cashier moves between pages (so the cart is the same in the panel and on /kasir) and hides it when it is not on show; F9, F4
 * and Escape then do nothing. `kembaliKe`: where "Kembali" of the print view goes after a save made in the panel (the page under
 * it); without it, /kasir. `onBaris`: told the number of cart lines (the badge of the quick-Kasir button). `onToko`: told the stores
 * of the cart's lines (display only, decision 327). `onSebab`: told
 * why Kasir still holds work (a line, a Koreksi, a save in flight or of unknown outcome), null when it is free: the pages that would
 * send a held cart or a Koreksi here refuse first, with words that fit the cause. None of them touches how a sale is built, saved, retried or keyed.
 */
export function Kasir({ aktif = true, kembaliKe, onBaris, onSebab, onToko }: { aktif?: boolean; kembaliKe?: string; onBaris?: (n: number) => void; onSebab?: (s: SebabKasir | null) => void; onToko?: (tokoIds: string[]) => void }) {
  const { katalog, saya, tokoJual, tokoAktif, putus, aturCetakan, perangkat, adapter, tandaiKoneksi, muatUlangSaya } = useApp();
  const kirim = useKirim();
  const navigate = useNavigate();
  const lokasi = useLocation();
  useSyncExternalStore((f) => katalog.dengar(f), () => katalog.nomorVersi);
  const cariRef = useRef<CariBarangRef>(null);
  const uid = saya?.uid ?? "";
  const [riwayat, setRiwayat] = useState<RiwayatCari>(() => bacaRiwayatLokal(uid));
  const [kIsi, setK] = useState<Keranjang>(() => keranjangKosong(kunciBaru()));
  // [rev 3.56] the one place that judges whether a half with a typed price still is part of its big unit: the commission shown, its fingerprint and every
  // payload read `k`, so no edit of the cart (✕, unit, quantity, price, or one added later) can leave a lone half on the big unit's commission base
  // (the catalogue object stays the same when its content is refreshed: its version number says that the pairs and units may be others now)
  const k = useMemo(() => lepasAsalYatim(kIsi, katalog), [kIsi, katalog, katalog.nomorVersi]);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [periksa, setPeriksa] = useState(false);
  const [sibuk, setSibuk] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  // "Harga manual per satuan": the small dialog of one line (the row, the text typed, where the focus returns to)
  const [hargaManual, setHargaManual] = useState<{ i: number; id: { barangId: string; satuanJualId: string; tokoId: string }; nama: string; teks: string; dari: HTMLElement | null; info?: string } | null>(null);
  // what the box held and when it changed (ms), to tell a barcode scanner's burst from a person typing
  const riwayatKetik = useRef<{ t: number; teks: string }[]>([]);
  // "Tahan": the small dialog that asks the name of the held cart (the text typed, where the focus returns to)
  const [namaTahan, setNamaTahan] = useState<{ teks: string; dari: HTMLElement | null; info?: string } | null>(null);
  const riwayatNama = useRef<{ t: number; teks: string }[]>([]);
  /** [rev 3.56] A Tahan whose outcome is unknown, exactly as it was sent: until a definite answer the cart is locked, not sold, and Tahan sends this again. */
  const [tahanRagu, setTahanRagu] = useState<KirimTahan | null>(null);
  // "Ditahan": the quick list of the active store's held carts (where the focus returns to); its count is read quietly (a failed read shows no number)
  const [ditahanBuka, setDitahanBuka] = useState<{ dari: HTMLElement | null } | null>(null);
  // [rev 3.47] (decision 328) only a store the user sells in: Kasir stays mounted (hidden) while the active store is one where the user is
  // admin, and must read nothing of it (the database refuses an admin the held carts)
  const tokoDitahan = tokoAktif && tokoJual.some((t) => t.toko.id === tokoAktif.toko.id) ? tokoAktif.toko.id : null;
  const ditahan = useDaftarDitahan(tokoDitahan, true);
  // the count is read again each time Kasir comes back into view (a cart resumed or discarded on the Ditahan screen changes it)
  const muatDitahanRef = useRef(ditahan.muat);
  muatDitahanRef.current = ditahan.muat;
  useEffect(() => { if (aktif) void muatDitahanRef.current(); }, [aktif, lokasi.key]);
  // [rev 3.56] and once the connection is back while a Tahan is in doubt
  useEffect(() => { if (tahanRagu && !putus) void muatDitahanRef.current(); }, [tahanRagu, putus]);
  /** The lines marked "harga berubah", by the selling unit whose price they follow (satuanHarga), so a mark stays with its line when another one goes */
  const [berubah, setBerubah] = useState<ReadonlySet<string>>(new Set());
  /** [rev 3.56] a catalogue refresh changed a price of this cart: said until the next press on Proses, and only while such a line is there */
  const [hargaBaru, setHargaBaru] = useState(false);
  const [memuat, setMemuat] = useState(true);
  const [galatKatalog, setGalatKatalog] = useState<string | null>(null);
  const [koreksi, setKoreksi] = useState<ModeKoreksi | null>(null);
  const [alasanKoreksi, setAlasanKoreksi] = useState("");
  /**
   * the koreksi approval, the replacement it was asked for and the money back the approver saw (reused only for
   * the same replacement and no more money back; decision 189). [rev 3.56] `metode`: the payment method he saw, null = no difference
   */
  const [setujuKoreksi, setSetujuKoreksi] = useState<{ id: string; sidik: string; kembali: number; metode: MetodeKasir | null } | null>(null);
  /**
   * [rev 3.7] The cart's customer read by id for the cart's store (decision 191): the old nota's customer of a
   * Koreksi or a held cart, and the customer again when the cart's store changes. Simpan waits while it loads
   * and is refused when it could not be read, so a sale never falls back to Pelanggan umum unseen.
   */
  const [muatPelanggan, setMuatPelanggan] = useState<{ status: "memuat" | "gagal"; nama: string } | null>(null);
  const tandaPelanggan = useRef(0);
  /**
   * [rev 3.52] The project and the commission recipient of a held cart or an old nota (Koreksi) are read by id; Simpan waits while they load.
   * `dialogProyek`: which of the two pickers (or "Isi NIK/NPWP" for the chosen tukang) is open. `lihatKomisi`: [rev 3.54] (decision 410) the
   * amount is shown only after "Lihat", never by itself on another cart or after the screen lock. `tetapKomisi`: the figures the database answered in KOMISI_BERUBAH (per store),
   * valid only while `sidikKomisi` of the cart is the one they were answered for. `pajakToko`: each store's commission settings (PajakKasir, read
   * by every selling role; `nilai` null = no row in force: not PKP, the whole difference; PAJAK_KOMISI_GAGAL = the read kept failing).
   * (PLAN.md R2g) They are the facts of one business day: `hariPajak` is today (WIB), and an entry of another day counts as not read yet.
   * `muatKomisi`: those of the held cart or old nota are being read ("memuat") or could not be read ("gagal"): until then the cart is neither
   * saved nor held, or they would be lost unseen. `dilepas`: the name of the tukang the database refused; the cashier chooses again or says "Tanpa tukang".
   */
  const [muatKomisi, setMuatKomisi] = useState<{ status: "memuat" | "gagal"; toko: string; proyekId: string | null; penerimaId: string | null } | null>(null);
  const [dilepas, setDilepas] = useState<string | null>(null);
  const tandaKomisi = useRef(0);
  const [dialogProyek, setDialogProyek] = useState<"proyek" | "penerima" | "identitas" | null>(null);
  const [lihatKomisi, setLihatKomisi] = useState(false);
  const terkunci = useLayarTerkunci(uid);
  useEffect(() => { if (terkunci) setLihatKomisi(false); }, [terkunci]);
  // "Lihat" was for that tukang: another one (or the same one chosen again) starts hidden, before anything of him is on screen
  const idPenerima = k.komisiUntuk?.id ?? null;
  useLayoutEffect(() => { setLihatKomisi(false); }, [idPenerima]);
  const [tetapKomisi, setTetapKomisi] = useState<{ sidik: string; jumlah: Record<string, number> } | null>(null);
  const [pajakToko, setPajakToko] = useState<Record<string, { hari: string; nilai: PajakKomisi | null }>>({});
  const mintaPajak = useRef(new Set<string>());
  const nomorPajak = useRef<Record<string, number>>({});   // only the newest read of a store counts
  const [hariPajak, setHariPajak] = useState(() => tanggalWib(new Date()));
  const mintaTingkat = useRef<{ id: string; toko: Set<string> } | null>(null);
  /**
   * [rev 3.13] (decision 282) The paper-nota mode: null = off (an ordinary sale). The number and date belong to the cart
   * being entered. `setujuKertas` is the nota_kertas approval and what it was given for (sidikNotaKertas); the save
   * key is the cart's own, kept until ok like every cart's.
   */
  const [kertas, setKertas] = useState<IsianKertas | null>(null);
  const [setujuKertas, setSetujuKertas] = useState<{ id: string; sidik: string } | null>(null);
  const [galatKertas, setGalatKertas] = useState<{ nomor?: string; tanggal?: string }>({});
  /** the paper nota just saved, and whose commission of it is not paid yet (left out once he is paid) */
  const [tersimpan, setTersimpan] = useState<{ nomor: string; belum: { teks: string; toko: string; penerimaId: string; waktuNota: string } | null } | null>(null);
  useVersiKabar();
  /** A held cart or a Koreksi reached Kasir while it held work: it was ignored and PESAN_KASIR_BELUM_SELESAI is shown (until Kasir is free). */
  const [kasirPenuh, setKasirPenuh] = useState(false);
  /**
   * [rev 3.13 review] The unit price at the paper date of each sales unit (`satuanJualId`), as the database answered
   * HARGA_BERUBAH; it prices the lines of that unit (not a manual price) while the paper date, customer and tier are the
   * ones it was given for. A change of quantity or of the lines keeps it; a unit without an entry uses the catalog's price.
   */
  const [hargaKertas, setHargaKertas] = useState<{ sidik: string; harga: Record<string, number> } | null>(null);
  /** What a PERSETUJUAN_* refusal of the paper save was about, in words (the approval that no longer holds). */
  const [ketSetuju, setKetSetuju] = useState<string | null>(null);
  /**
   * A paper send of this cart's key whose outcome is unknown, with exactly what was sent: the mode cannot be turned off
   * until it is settled, and Simpan sends this same payload again (never the cart as a later catalog refresh reprices it).
   */
  const [terkirimKertas, setTerkirimKertas] = useState<{ m: ReturnType<typeof muatanNotaKertas>; id: string; sidik: string; hargaLama: { sidik: string; harga: Record<string, number> } | null } | null>(null);
  const kertasTakPasti = terkirimKertas !== null;

  /**
   * [two-store cart] The customer's terms in the cart's other store (the customer is one for the whole cart; tier, tempo limit and
   * balance are each store's own). Read by id like the first store's, so a part never falls back to Pelanggan umum unseen.
   */
  /** counted up to read the other store's terms again (Simpan pressed or the customer picked again after a failed read) */
  const [cobaPelLain, setCobaPelLain] = useState(0);
  const [pelLain, setPelLain] = useState<{ kunci: string; status: "memuat" | "ada" | "gagal"; p: PelangganToko | null } | null>(null);
  /** The stores this cart's key was ever sent to: Periksa reads them whatever the cart is by then. [rev 3.56] For the life of the key: a send may still land after "not found". */
  const [periksaToko, setPeriksaToko] = useState<string[]>([]);
  const catatTokoKirim = (toko: string[]) => setPeriksaToko((p) => [...new Set([...p, ...toko])].sort());
  /** [rev 3.56] A send (from its start to the end of its last try) and a Periksa never run together. Refs: a second press may come before the screen is drawn again. */
  const sedangKirim = useRef(false);
  const sedangPeriksa = useRef(false);
  /** [rev 3.56] This Kasir is still there (also while hidden behind another page): a send may outlive it, after Keluar */
  const terpasang = useRef(false);
  useEffect(() => { terpasang.current = true; return () => { terpasang.current = false; }; }, []);
  /**
   * [rev 3.56] The sales of this user left in doubt elsewhere: when Kasir last went (a reload, a power cut, Keluar), by another tab, or under an
   * earlier key of this page (Kosongkan after Periksa found nothing: the request may still land). Until each is settled nothing is sold here. The
   * key of the cart on the screen is left out: that one is sent and checked here (`raguSendiri`). `pulihKosong`: the key Periksa did not find in the books, so the
   * cashier may also enter that sale again.
   */
  const tokoSaya = (r: NotaRagu): boolean => r.tokos.every((t) => saya?.keanggotaan.some((x) => x.toko.id === t));
  const [ragu, setRagu] = useState<NotaRagu[]>(() => daftarRagu(uid).filter(tokoSaya));
  const raguRef = useRef(ragu);
  raguRef.current = ragu;
  const pulih = periksa ? null : ragu[0] ?? null;   // one check at a time: the cart on the screen first
  const [pulihKosong, setPulihKosong] = useState<string | null>(null);
  /** [rev 3.56] The cart's own key while its record is there and nothing is being sent: Periksa stays on offer, also after it found nothing. */
  const [raguSendiri, setRaguSendiri] = useState<string | null>(null);
  /** [rev 3.56] The keys whose last send had its record written: when such a record is gone, it was settled or released elsewhere (not: the browser keeps none) */
  const pernahTercatat = useRef(new Set<string>());
  const bisaPeriksa = periksa || (raguSendiri === k.kunci && !pulih);
  /** a check or a resend of `pulih` is running here: it says the outcome itself */
  const pulihKu = useRef(false);
  const muatRagu = useRef(() => {});
  muatRagu.current = () => {
    const semua = daftarRagu(uid);
    const sendiri = kTerbaru.current.kunci;
    if (!semua.some((r) => r.kunci === sendiri)) setRaguSendiri(null);
    else if (!sedangKirim.current) setRaguSendiri(sendiri);   // (a first send under way has its record too, and is not in doubt yet)
    const baru = semua.filter((r) => r.kunci !== kTerbaru.current.kunci && tokoSaya(r));
    const hilang = raguRef.current.some((r) => !semua.some((x) => x.kunci === r.kunci));
    if (!hilang && JSON.stringify(baru) === JSON.stringify(raguRef.current)) return;
    if (hilang) mauFokusCari.current = true;   // the search box is still locked in this render
    setRagu(baru);
    // settled elsewhere (another tab, or the send of the page that was left): the cashier is told where to look before typing it again
    if (hilang && !pulihKu.current) setInfo("Hasil simpan nota tadi sudah diketahui. Lihat Riwayat sebelum memasukkannya lagi.");
  };
  useEffect(() => {
    const baca = () => { if (document.visibilityState === "visible") muatRagu.current(); };
    const lepas = dengarRagu(() => muatRagu.current());
    window.addEventListener("focus", baca);
    document.addEventListener("visibilitychange", baca);
    return () => { lepas(); window.removeEventListener("focus", baca); document.removeEventListener("visibilitychange", baca); };
  }, [uid]);
  useEffect(() => { muatRagu.current(); }, [k.kunci, aktif]);
  /** [rev 3.56] What Periksa has to say about the nota it found. It stays until the next sale starts (its first line, or a Koreksi). */
  const [catatanTemuan, setCatatanTemuan] = useState<string | null>(null);
  const keranjangTerisi = k.baris.length > 0 || koreksi !== null;
  useEffect(() => { if (keranjangTerisi) setCatatanTemuan(null); }, [keranjangTerisi]);
  /** The entry lock as of the last render, and "focus the search box when it lifts" (asked while the lock still disabled that box). */
  const kunciIsiRef = useRef(false);
  const mauFokusCari = useRef(false);
  /** Display only: the messages' box (a refusal, a note, "Periksa nota ini") and a count of Simpan presses, so a message is scrolled into view */
  const kotakPesan = useRef<HTMLDivElement>(null);
  const [tekanSimpan, setTekanSimpan] = useState(0);

  const tokoIds = useMemo(() => tokoJual.map((t) => t.toko.id), [tokoJual]);
  const tokoCart = koreksi?.nota.toko_id ?? k.baris[0]?.tokoId ?? tokoIds[0] ?? null;
  const anggotaCart = tokoJual.find((t) => t.toko.id === tokoCart) ?? null;
  const badge = tokoJual.length > 1 ? Object.fromEntries(tokoJual.map((t) => [t.toko.id, t.toko.kode])) : null;
  /** [two-store cart] the stores of the cart's lines (ascending) and the store the customer was not read for: the cart's other one, else the other selling store */
  const tokoUrut = tokoKeranjang(k);
  const cartDuaToko = tokoUrut.length > 1;
  // [rev 3.56] read as soon as he is picked, also while the cart has one store: the search shows that store's rows at his tier there (8.5.5)
  const tokoLain = k.pelanggan && !koreksi ? ((cartDuaToko ? tokoUrut : tokoIds).find((t) => t !== k.pelanggan!.tokoId) ?? null) : null;
  const kunciPelLain = tokoLain && k.pelanggan ? `${tokoLain}|${k.pelanggan.pelangganId}` : null;
  const namaToko = (t: string): string => tokoJual.find((x) => x.toko.id === t)?.toko.nama ?? t;
  /** the cart's customer as one store knows them: null for Umum, and while the other store's terms are not read yet */
  const pelangganDari = (x: Keranjang, t: string): PelangganToko | null => {
    if (!x.pelanggan) return null;
    if (t === x.pelanggan.tokoId) return x.pelanggan;
    return pelLain && pelLain.kunci === `${t}|${x.pelanggan.pelangganId}` && pelLain.status === "ada" ? pelLain.p : null;
  };
  const pelangganUntuk = (t: string): PelangganToko | null => pelangganDari(k, t);

  /**
   * [old stock first] The twin pairs are split only in an ordinary sale: a paper nota records what was sold on the paper (the database
   * never refuses it for old stock) and a Koreksi stays as the old nota was.
   */
  const kembaranAktif = !koreksi && !kertas;
  /** the cart as the last change made it (a second scan before the screen is drawn again adds to this one, not to the old render's cart) */
  const kTerbaru = useRef(k);
  kTerbaru.current = k;
  /** the price tier a store's part of cart `x` is priced at: the cart's own choice, else that store's terms of the customer, else Standar */
  const tingkatDari = (x: Keranjang, t: string): TingkatHarga => x.tingkat ?? pelangganDari(x, t)?.tingkatHarga ?? "standar";
  const rapikan = (x: Keranjang, diubah?: number, stokDitolak = false): HasilRapikan =>
    rapikanKembaran(x, katalog, { tingkat: (t) => tingkatDari(x, t), stokDitolak, ...(diubah === undefined ? {} : { diubah }) });
  /**
   * What a split of the cart asks the screen to say or redraw. An updater function (`ubahK((x) => ...)`) must stay free of side effects,
   * so it only leaves the note here (the same note when React runs it twice) and the effect below says it once the cart is drawn.
   */
  const tertunda = useRef<{ pesan: string | null; bagi: boolean; bersih?: boolean } | null>(null);
  /** the note of the last split that was said (cleared before a quantity cell is taken by F9 or a press on Simpan), to be said with their own words */
  const pesanBagiAkhir = useRef<string | null>(null);
  /** counted up when a split changed the cart, so the quantity cells show the lines' numbers and not what was typed */
  const [bagiKe, setBagiKe] = useState(0);
  useEffect(() => {
    const t = tertunda.current;
    if (!t) return;
    tertunda.current = null;
    if (t.bagi) setBagiKe((n) => n + 1);
    if (t.bersih) setTolak(null);
    if (t.pesan) { setInfo(t.pesan); pesanBagiAkhir.current = t.pesan; }
  }, [k]);

  /**
   * Reads customer `pid` of store `toko` by id (PelangganById) and puts it on the cart. `pindahToko`: the cart
   * moved to another store, so the customer's terms of that store replace the old ones and the approvals go;
   * a customer the store does not have becomes Umum, said on the screen. [rev 3.56] `lagi`: the cart has his terms and only wants the newest;
   * a failed read keeps what it has and blocks nothing. The tier the cashier chose stays when the store changes: it is the same customer, and the
   * new store judges it as if it had been chosen there (periksaPersetujuan). Without his terms there the cart is Umum's, so the tier goes and that is said.
   */
  const muatPelangganCart = useCallback((toko: string, pid: string, nama: string, pindahToko: boolean, lagi = false) => {
    const tanda = ++tandaPelanggan.current;
    setMuatPelanggan({ status: "memuat", nama });
    adapter.pelangganById(toko, pid).then((p) => {
      if (tanda !== tandaPelanggan.current) return;
      if (pindahToko) {
        const tingkatLepas = !p && kTerbaru.current.tingkat !== null;
        setK((x) => ({ ...gantiPelanggan(x, p), ...(p ? { tingkat: x.tingkat } : {}) }));
        setMuatPelanggan(null);
        if (!p) setInfo(`Pelanggan ${nama} tidak ada di toko ini; keranjang memakai Pelanggan umum${tingkatLepas ? `. ${PESAN_TINGKAT_SENDIRI}` : ""}`);
      } else if (p) {
        setK((x) => ({ ...x, pelanggan: p }));
        setMuatPelanggan(null);
      } else setMuatPelanggan({ status: "gagal", nama });
    }).catch(() => {
      if (tanda !== tandaPelanggan.current) return;
      if (pindahToko) {
        if (kTerbaru.current.tingkat !== null) setInfo(PESAN_TINGKAT_SENDIRI);
        setK((x) => gantiPelanggan(x, null));   // never the other store's terms
      }
      setMuatPelanggan(lagi ? null : { status: "gagal", nama });
    });
  }, [adapter]);
  const lepasMuatPelanggan = () => {
    tandaPelanggan.current++;
    setMuatPelanggan(null);
  };
  /**
   * [rev 3.52] A held cart's or an old nota's project and recipient (ids) read for store `toko` and put on the cart, both or neither. [rev 3.54]
   * (PLAN.md R2g) What cannot be read, after a few tries, is said with "Coba lagi"; going on without them is the cashier's own choice.
   */
  const muatProyekKomisi = useCallback((toko: string, proyekId: string | null, penerimaId: string | null) => {
    if (!proyekId && !penerimaId) return;
    const tanda = ++tandaKomisi.current;
    const milik = { toko, proyekId, penerimaId };
    setMuatKomisi({ status: "memuat", ...milik });
    const perlu = () => tanda === tandaKomisi.current;
    void Promise.all([
      proyekId ? bacaDenganUlang(() => adapter.proyekById(toko, proyekId), perlu) : null,
      penerimaId ? bacaDenganUlang(() => adapter.pelangganById(toko, penerimaId), perlu) : null,
    ]).then(([rp, rt]) => {
      if (!perlu()) return;
      const pr = rp?.ok ? rp.nilai : null;
      const pl = rt?.ok ? rt.nilai : null;
      if ((proyekId && !pr) || (penerimaId && !pl)) return setMuatKomisi({ status: "gagal", ...milik });
      setK((x) => ({
        ...x,
        proyek: pr ? { id: pr.proyekId, nama: pr.nama, tukangId: pr.tukangId, tukangNama: pr.tukangNama } : null,
        komisiUntuk: pl ? { id: pl.pelangganId, nama: pl.nama, tingkat: { [toko]: pl.tingkatHarga }, ...sifatPenerima(pl) } : null,
      }));
      setMuatKomisi(null);
    });
  }, [adapter]);
  /** The paper-nota mode off: its number, date, approval and messages are gone, so an ordinary sale is never saved as paper. */
  const matikanKertas = useCallback(() => {
    setKertas(null);
    setSetujuKertas(null);
    setGalatKertas({});
    setTersimpan(null);
    setHargaKertas(null);
    setTerkirimKertas(null);
  }, []);

  const bersih = () => {
    lepasMuatPelanggan();
    tandaKomisi.current++;
    setMuatKomisi(null);
    setDilepas(null);
    setDialogProyek(null);
    setTetapKomisi(null);
    setLihatKomisi(false);
    matikanKertas();
    setKoreksi(null);
    setAlasanKoreksi("");
    setSetujuKoreksi(null);
    setK(keranjangKosong(kunciBaru()));
    setTolak(null);
    setInfo(null);
    setPeriksa(false);
    setPeriksaToko([]);
    setTahanRagu(null);
    setBerubah(new Set());
    setHargaBaru(false);
    if (kunciIsiRef.current) mauFokusCari.current = true;   // the search box is still disabled in this render: focused when the lock lifts
    cariRef.current?.fokus();
  };

  // Kasir still holds work: a line, a Koreksi, a save in flight or one whose outcome is unknown (what a cashier would lose by a reset)
  const sebab: SebabKasir | null = sibuk || periksa || pulih ? "menunggu" : koreksi !== null ? "koreksi" : k.baris.length > 0 ? "isi" : null;
  const belumSelesai = sebab !== null;
  const belumSelesaiRef = useRef(belumSelesai);
  belumSelesaiRef.current = belumSelesai;
  const bersihRef = useRef(bersih);
  bersihRef.current = bersih;
  useEffect(() => { onSebab?.(sebab); }, [sebab, onSebab]);
  useEffect(() => { if (!belumSelesai) setKasirPenuh(false); }, [belumSelesai]);
  // the browser asks before a refresh or a close would lose the lines or leave a save unconfirmed. A Koreksi without a line does not count:
  // the version banner's button (BannerVersi) is offered then, and a press on it must not be asked about a second time.
  // [rev 3.56] Nor does a sale left in doubt by an earlier page: it is on this device, a reload brings it back.
  useJagaTutup(k.baris.length > 0 || sibuk || periksa);

  // Load the copies (8.5.1) and poll KatalogKasirSejak every 60 s while visible and online (8.5.2).
  const segarkan = useCallback(async (paksa = false) => {
    try {
      for (const t of tokoIds) await (paksa ? katalog.muatPenuh(t) : katalog.pastikan(t));
      setGalatKatalog(null);
      tandaiKoneksi(false);                // a read that succeeds means the connection is back
    } catch {
      setGalatKatalog("Katalog tidak bisa dimuat");
    } finally {
      setMemuat(false);
    }
  }, [katalog, tokoIds, tandaiKoneksi]);
  useEffect(() => {
    void segarkan();
    let terakhir = Date.now();
    const tanya = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      terakhir = Date.now();
      void segarkan();
    };
    const t = setInterval(tanya, 60_000);
    const fokus = () => { if (Date.now() - terakhir > 15_000) tanya(); };
    window.addEventListener("focus", fokus);
    document.addEventListener("visibilitychange", fokus);
    return () => { clearInterval(t); window.removeEventListener("focus", fokus); document.removeEventListener("visibilitychange", fokus); };
  }, [segarkan]);

  // A held cart sent from the Ditahan screen, or a Koreksi from Riwayat. Kasir is kept mounted, so it may still hold work: then the
  // state is ignored (and dropped from the history), nothing in Kasir changes and the cashier is told. Otherwise it starts from the
  // same full reset as Kosongkan (bersih), so nothing of an earlier Koreksi, approval, amount, message or check carries over.
  // The one loader of what is sent to Kasir: `terimaTitipan` is used by the router state below and by the quick list of held carts.
  const terimaTitipan = useCallback((st: { keranjang?: Record<string, unknown>; toko?: string; koreksi?: ModeKoreksi }) => {
    if (belumSelesaiRef.current) { setKasirPenuh(true); return; }
    bersihRef.current();
    if (st.koreksi) {
      const n = st.koreksi.nota;
      // the koreksi_nota key: kept until its ok answer, and named by the replacement's cart approvals (decision 182)
      setK(keranjangDariNota(n, kunciBaru(), st.koreksi.sisaTempo));
      setKoreksi(st.koreksi);
      if (n.pelanggan_id !== PELANGGAN_UMUM_ID) muatPelangganCart(n.toko_id, n.pelanggan_id, n.pembeli.nama, false);
      // [rev 3.52] the replacement starts with the old nota's project and recipient (the commission is computed again)
      const kom = komisiDariNota(n);
      muatProyekKomisi(n.toko_id, kom.proyekId, kom.penerimaId);
      return;
    }
    if (st.keranjang && st.toko) {
      const dari = dariMuatan(st.keranjang, kunciBaru(), st.toko);
      const pid = st.keranjang.pelanggan_id as string | null;
      // [old stock first] a held cart is split once by the stock of today. Halves of a unit filled from both were held as plain lines with a
      // typed price (the marks are not stored): they come back as they are, and the database decides on saving.
      const r = rapikanKembaran(dari, katalog, { tingkat: () => dari.tingkat ?? "standar" });
      const baru = r.keranjang;
      kTerbaru.current = baru;
      setK(baru);   // a held cart is an ordinary cart (decision 282)
      if (r.berubah) { setInfo(PESAN_STOK_BERUBAH); pesanBagiAkhir.current = PESAN_STOK_BERUBAH; }
      if (pid && pid !== PELANGGAN_UMUM_ID) muatPelangganCart(st.toko, pid, "", false);
      const kom = komisiDariMuatan(st.keranjang);
      muatProyekKomisi(st.toko, kom.proyekId, kom.penerimaId);
    }
  }, [muatPelangganCart, muatProyekKomisi, katalog]);
  useEffect(() => {
    const st = lokasi.state as { keranjang?: Record<string, unknown>; toko?: string; koreksi?: ModeKoreksi } | null;
    if (!st?.koreksi && !(st?.keranjang && st.toko)) return;
    navigate(lokasi.pathname, { replace: true, state: null });
    terimaTitipan(st);
  }, [lokasi.state, lokasi.pathname, navigate, terimaTitipan]);

  useEffect(() => { onBaris?.(k.baris.length); }, [k.baris.length, onBaris]);
  // [rev 3.46] (decision 327) display only: the stores the cart's lines belong to, ascending (the quick-Kasir header names them)
  const tokoUrutKunci = tokoUrut.join(",");
  useEffect(() => { onToko?.(tokoUrutKunci ? tokoUrutKunci.split(",") : []); }, [tokoUrutKunci, onToko]);

  useEffect(() => {
    if (!kunciPelLain) { setPelLain(null); return; }
    const [toko, pid] = kunciPelLain.split("|") as [string, string];
    let batal = false;
    setPelLain({ kunci: kunciPelLain, status: "memuat", p: null });
    adapter.pelangganById(toko, pid)
      .then((p) => { if (!batal) setPelLain({ kunci: kunciPelLain, status: p ? "ada" : "gagal", p }); })
      .catch(() => { if (!batal) setPelLain({ kunci: kunciPelLain, status: "gagal", p: null }); });
    return () => { batal = true; };
  }, [adapter, kunciPelLain, cobaPelLain]);
  // [rev 3.56] now they are needed: a read that failed while the cart had one store is tried once more
  const pelLainGagal = useRef(false);
  pelLainGagal.current = pelLain?.status === "gagal";
  useEffect(() => { if (cartDuaToko && pelLainGagal.current) setCobaPelLain((c) => c + 1); }, [cartDuaToko]);

  // [two-store cart] Back to one store: the stores' own discounts and delivery fees are not moved to the remaining nota (their
  // approvals were asked per store); they are cleared and the cashier is told, so nothing changes the nota unseen.
  // [rev 3.56] The payment method the cashier chose follows the cart both ways: into the two parts (bayarBagian) and back to the one nota
  // (kembaliSatuToko), before the screen is painted; the effect after it says so (a held approval that went is not worth a word).
  const tadiDua = useRef<string | null>(null);   // the key of the cart while it has two stores
  const catatanBayar = useRef<string | null>(null);
  useLayoutEffect(() => {
    const tadi = tadiDua.current === k.kunci;
    tadiDua.current = cartDuaToko ? k.kunci : null;
    if (cartDuaToko === tadi) return;
    if (cartDuaToko) { catatanBayar.current = k.metode === "tunai" ? null : pesanBayarDua(k.metode); return; }
    const satu = kembaliSatuToko(k);
    catatanBayar.current = [adaIsianBagian(k) ? PESAN_ISIAN_LEPAS : null, satu.metode === "tunai" ? null : `Keranjang kembali satu toko: cara bayar tetap ${namaMetode(satu.metode)}.`].filter(Boolean).join(" ") || null;
    setK(kembaliSatuToko);
  }, [cartDuaToko, k]);
  useEffect(() => {
    const pesan = catatanBayar.current;
    if (!pesan) return;
    catatanBayar.current = null;
    // a split said in the same breath ("Stok lama tidak cukup ...") keeps its place in front; F9 and Proses repeat both with their own words
    const bagi = pesanBagiAkhir.current;
    pesanBagiAkhir.current = dengan(bagi, pesan);
    setInfo((x) => dengan(x !== null && x === bagi ? x : null, pesan));
  }, [k]);

  // [old stock first] The price of the two halves of a unit filled from both follows the price tier: a tier or customer change works it out again
  useEffect(() => {
    if (!kembaranAktif || !k.baris.some((b) => b.hargaBagi)) return;
    if (!hargaiUlangBagi(k, katalog, (t) => tingkatDari(k, t)).berubah) return;
    // on the latest cart, so that an update queued since this render is kept
    setK((x) => { const r = hargaiUlangBagi(x, katalog, (t) => tingkatDari(x, t)); if (r.berubah) kTerbaru.current = r.keranjang; return r.berubah ? r.keranjang : x; });
  });

  // [rev 3.7] The cart's store follows its first line: a customer read for another store carries that store's
  // tier, tempo limit and balance, so it is read again for this store (the two stores never mix, decision 191).
  useEffect(() => {
    const p = k.pelanggan;
    if (!tokoCart || !p || p.tokoId === tokoCart || muatPelanggan?.status === "memuat") return;
    muatPelangganCart(tokoCart, p.pelangganId, p.nama, true);
  }, [tokoCart, k.pelanggan, muatPelanggan, muatPelangganCart]);

  // [rev 3.52] The recipient's price tier in each store of the cart (his terms of that store, read by id once per store), and each store's
  // tax facts for the commission (PajakKasir, [rev 3.53] every selling role reads it). [rev 3.53] (decision 398) A failed read is tried again
  // a few times; one that keeps failing is NOT "Standar" (nor a non-PKP store): the amount is not shown and the nota goes with the
  // recipient and 0, so the database's KOMISI_BERUBAH brings the real figure.
  const penerimaId = k.komisiUntuk?.id ?? null;
  const tokoUrutTeks = tokoUrut.join(",");
  useEffect(() => {
    if (!penerimaId) { mintaTingkat.current = null; return; }
    if (mintaTingkat.current?.id !== penerimaId) mintaTingkat.current = { id: penerimaId, toko: new Set() };
    const minta = mintaTingkat.current;
    for (const t of tokoUrutTeks ? tokoUrutTeks.split(",") : []) {
      if (minta.toko.has(t)) continue;
      minta.toko.add(t);
      const isi = (p: PelangganToko | null, gagal: boolean) => setK((x) => (x.komisiUntuk?.id === penerimaId && !(t in x.komisiUntuk.tingkat)
        ? { ...x, komisiUntuk: { ...x.komisiUntuk, ...(p ? sifatPenerima(p) : {}), tingkat: { ...x.komisiUntuk.tingkat, [t]: p?.tingkatHarga ?? null },
          ...(gagal ? { gagal: { ...x.komisiUntuk.gagal, [t]: true as const } } : {}) } } : x));
      void bacaDenganUlang(() => adapter.pelangganById(t, penerimaId), () => mintaTingkat.current?.id === penerimaId)
        .then((r) => { if (r.ok) isi(r.nilai, false); else if (r.batal === false) isi(null, true); });
    }
  }, [adapter, penerimaId, tokoUrutTeks]);
  // [rev 3.54] (PLAN.md R2g) read once per store and business day, and again after a KOMISI_BERUBAH (the facts read here were not today's any more)
  const bacaPajak = useCallback((t: string, hari: string) => {
    const nomor = (nomorPajak.current[t] ?? 0) + 1;
    nomorPajak.current[t] = nomor;
    // one day's facts per store are kept: another day's mark goes, so a clock set forward and back again reads that day anew
    for (const x of mintaPajak.current) if (x.endsWith(`|${t}`)) mintaPajak.current.delete(x);
    mintaPajak.current.add(`${hari}|${t}`);
    void bacaDenganUlang(() => adapter.pajakKasir(t), () => nomorPajak.current[t] === nomor).then((r) => {
      if (nomorPajak.current[t] !== nomor) return;
      if (!r.ok) mintaPajak.current.delete(`${hari}|${t}`);   // read again when the recipient or the store changes
      setPajakToko((x) => (r.ok ? { ...x, [t]: { hari, nilai: pajakKomisiDari(r.nilai, hari) } }
        : x[t]?.hari === hari ? x : { ...x, [t]: { hari, nilai: PAJAK_KOMISI_GAGAL } }));   // (a failed second read keeps what this day's first one said)
    });
  }, [adapter]);
  // [rev 3.56] the store whose tax row decides whether the customer's usual "Faktur pajak" stays ticked (the store his terms were read for)
  const tokoFaktur = k.fakturOtomatis ? (k.pelanggan?.tokoId ?? null) : null;
  useEffect(() => {
    if (tokoFaktur && !mintaPajak.current.has(`${hariPajak}|${tokoFaktur}`)) bacaPajak(tokoFaktur, hariPajak);
    if (!penerimaId) return;
    for (const t of tokoUrutTeks ? tokoUrutTeks.split(",") : []) if (!mintaPajak.current.has(`${hariPajak}|${t}`)) bacaPajak(t, hariPajak);
  }, [bacaPajak, penerimaId, tokoUrutTeks, hariPajak, tokoFaktur]);
  useEffect(() => {
    const lihatHari = () => setHariPajak(tanggalWib(new Date()));
    const t = setInterval(lihatHari, 30_000);
    window.addEventListener("focus", lihatHari);
    document.addEventListener("visibilitychange", lihatHari);
    return () => { clearInterval(t); window.removeEventListener("focus", lihatHari); document.removeEventListener("visibilitychange", lihatHari); };
  }, []);
  // [rev 3.54] (finding 9) A closed picker gives the focus back to the item search, after the close is on screen: until then the page behind the dialog is inert, and a browser gives it no focus
  const proyekTerbuka = useRef(false);
  useEffect(() => {
    const tadi = proyekTerbuka.current;
    proyekTerbuka.current = dialogProyek !== null;
    if (tadi && dialogProyek === null && aktif && (document.activeElement === null || document.activeElement === document.body)) cariRef.current?.fokus();
  }, [dialogProyek, aktif]);
  const pajakDi = (t: string): PajakKomisi | null => (pajakToko[t]?.hari === hariPajak ? pajakToko[t].nilai : null);

  // [rev 3.56] A store that is not PKP today cannot give a Faktur pajak: the tick the customer's usual nota made goes off (never the cashier's own).
  // While that is not known (not read yet, or the read failed) it stays: the database refuses it where it is wrong, and no faktur is dropped unseen.
  const fakturLepas = tokoFaktur !== null && pajakToko[tokoFaktur]?.hari === hariPajak && !pajakToko[tokoFaktur].nilai?.gagal && !pajakToko[tokoFaktur].nilai?.pajak.pkp;
  useLayoutEffect(() => {
    if (fakturLepas) setK((x) => (x.fakturOtomatis && x.pelanggan?.tokoId === tokoFaktur ? { ...x, jenisNota: "eceran", fakturOtomatis: false } : x));
  }, [fakturLepas, tokoFaktur]);

  const satuanDari = useCallback((id: string) => katalog.barisSatuan(id), [katalog]);
  const sidikHarga = kertas ? sidikHargaKertas(k, kertas) : null;
  const hargaTetap = hargaKertas && hargaKertas.sidik === sidikHarga ? hargaKertas.harga : null;
  useEffect(() => { if (hargaKertas && hargaKertas.sidik !== sidikHarga) setHargaKertas(null); }, [hargaKertas, sidikHarga]);
  // [rev 3.56] (8.5.2) A catalogue refresh that changes the price of a line in the open cart marks the line and says so, as a refused save does.
  // The unit's row as last drawn is compared with its row now, both at the line's tier now: a tier, customer or unit change is not a price change.
  const barisLihat = useRef<ReadonlyMap<string, BarisKatalog>>(new Map());
  useEffect(() => {
    const kini = new Map<string, BarisKatalog>();
    const kena: string[] = [];
    for (const b of k.baris) {
      const id = satuanHarga(b);
      const s = id ? katalog.barisSatuan(id) : null;
      if (!id || !s) continue;
      kini.set(id, s);
      const lama = barisLihat.current.get(id);
      if (!lama || lama === s || hargaTetap?.[id] !== undefined) continue;   // (a paper nota's price of its date does not follow the list)
      const t = tingkatDari(k, b.tokoId);
      if (hargaUntuk(lama, t).harga !== hargaUntuk(s, t).harga) kena.push(id);
    }
    barisLihat.current = kini;
    // a mark goes with the last line of its unit
    setBerubah((x) => (kena.length || [...x].some((id) => !kini.has(id)) ? new Set([...x, ...kena].filter((id) => kini.has(id))) : x));
    if (kena.length && tolak?.kode !== "HARGA_BERUBAH") setHargaBaru(true);   // (that refusal already says it)
  });
  const h = hitungKeranjang(k, satuanDari, hargaTetap);
  // [two-store cart] each store's part is a cart of its own with its own total; the whole cart's `h` is not used for it
  const bagian: BagianToko[] = cartDuaToko ? pecahKeranjang(k, satuanDari, pelangganUntuk) : [];
  const perluBagian = bagian.map((p) => {
    const a = tokoJual.find((x) => x.toko.id === p.tokoId);
    return a ? periksaPersetujuan(p.sub, a.toko, p.h, satuanDari) : null;
  });
  const hargaBaris = h.harga.slice();
  for (const p of bagian) p.idx.forEach((ix, j) => { hargaBaris[ix] = p.h.harga[j]!; });
  const totalSemua = cartDuaToko ? bagian.reduce((a, p) => a + p.h.total, 0) : h.total;
  /** the cash parts' total: one "uang diterima" covers them together, its change is what is above this */
  const tunaiDua = bagian.filter((p) => p.sub.metode === "tunai").reduce((a, p) => a + p.h.total, 0);
  const adaTunaiDua = bagian.some((p) => p.sub.metode === "tunai");
  const kembalianDua = adaTunaiDua && k.uangDiterima !== null ? k.uangDiterima - tunaiDua : null;
  const bagianTransfer = bagian.filter((p) => p.sub.metode === "transfer");
  // [rev 3.52] the commission (never typed): per store, from the same line results as the total, at the recipient's tier of that store.
  // A KOMISI_BERUBAH figure stands in for the computed one only while the cart is unchanged (sidikKomisi).
  // [rev 3.53] the fingerprint also holds the prices the lines show and the tax rows read, so an old figure is not shown again after a price reload
  const sidikKomisiKini = sidikKomisi(k, hargaBaris.map((x) => x.harga), tokoUrut.map(pajakDi));
  const tetapAktif = tetapKomisi && tetapKomisi.sidik === sidikKomisiKini ? tetapKomisi.jumlah : null;
  const hasilKomisi = komisiKeranjang(k, h, bagian, satuanDari, pajakDi, tetapAktif);
  const jumlahKomisiToko = jumlahKomisi(hasilKomisi);
  /** the amount of a single-store nota (a Koreksi, a held cart and a paper nota are single-store too); null = no recipient.
   *  0 while the cart's arithmetic has an error: such a cart can still be held, and keeps its tukang. */
  const komisiTunggal = cartDuaToko || !k.komisiUntuk ? null : (hasilKomisi[0] ? (jumlahKomisiToko[hasilKomisi[0].tokoId] ?? 0) : 0);
  /** [rev 3.54] the chosen tukang (not a business, which is held anyway) has no NIK/NPWP and a store of the cart withholds PPh 21 */
  const tanpaIdentitas = !!k.komisiUntuk && k.komisiUntuk.identitasLengkap === false && k.komisiUntuk.badan !== true && tokoUrut.some((t) => adaTarifKomisi(pajakDi(t)));
  /** the tier or the day's tax facts are still being read: the amount is not known, so none is shown and none is sent (findings 47, 57) */
  const komisiMemuat = !!k.komisiUntuk && tokoUrut.some((t) => !(t in k.komisiUntuk!.tingkat) || pajakToko[t]?.hari !== hariPajak);
  const menungguKomisi = muatKomisi?.status === "memuat" || komisiMemuat;
  useEffect(() => { if (!menungguKomisi) setInfo((x) => (x === PESAN_MUAT_KOMISI ? null : x)); }, [menungguKomisi]);
  /** the tukang the database refused is off the cart and nothing is chosen in his place yet (finding 36) */
  const tukangDilepas = k.komisiUntuk ? null : dilepas;
  /** the cart cannot be held now: its project or tukang would be lost unseen (findings 36, 51, 52) */
  const komisiBelumJelas = muatKomisi !== null || tukangDilepas !== null;
  /** Not held while the customer, the project or the tukang of a cart taken back is still being read: he would be missing from what is held. */
  const belumBisaTahan = komisiBelumJelas || muatPelanggan !== null;
  // a Koreksi: the payment is only the difference, and the old nota's own tempo is not counted twice (4.5 step 3)
  const arah = koreksi ? (h.total > koreksi.dibayar ? "tambah" : h.total < koreksi.dibayar ? "kembali" : "nol") : null;
  const selisihJumlah = koreksi ? Math.abs(h.total - koreksi.dibayar) : 0;
  const kPeriksa = koreksi && k.pelanggan && k.pelanggan.pelangganId === koreksi.nota.pelanggan_id
    ? { ...k, pelanggan: { ...k.pelanggan, saldoTempo: k.pelanggan.saldoTempo - koreksi.sisaTempo } } : k;
  const perlu = anggotaCart && !cartDuaToko
    ? periksaPersetujuan(koreksi && arah !== "tambah" ? { ...kPeriksa, metode: "tunai" } : kPeriksa, anggotaCart.toko, koreksi ? { ...h, total: selisihJumlah } : h, satuanDari)
    : null;
  const galatBaris = k.baris.map((b) => {
    const s = satuanDari(b.satuanJualId);
    return s ? periksaQty(b.qty, s) : "SATUAN_TIDAK_VALID";
  });
  /** [rev 3.56] The methods the payment row offers; a Koreksi whose method is not among them sends nothing until the cashier has chosen one. */
  const metodeTampil: Metode[] = !koreksi || arah === "tambah" ? ["tunai", "transfer", "tempo"] : arah === "kembali" ? ["tunai", "transfer"] : [];
  const pilihMetode = koreksi && metodeTampil.length > 0 && !metodeTampil.some((m) => m === k.metode) ? (arah === "kembali" ? PESAN_PILIH_KEMBALI : PESAN_PILIH_BAYAR) : null;
  const metodeMati = anggotaCart && !cartDuaToko && !kertas && metodeTampil.length > 0 && !pilihMetode ? galatMetode(k.metode, anggotaCart.toko) : null;
  const harusDibayar = koreksi ? (arah === "tambah" ? selisihJumlah : 0) : h.total;
  const kembalian = k.metode === "tunai" && k.uangDiterima !== null ? k.uangDiterima - harusDibayar : null;

  const ubahK = (f: (x: Keranjang) => Keranjang) => {
    setK(f);
    setTolak(null);
  };

  /** [two-store cart] Changes one store's own part (its discount, delivery fee, payment or their approvals). */
  const ubahBagian = (t: string, f: Partial<BayarBagian>) =>
    ubahK((x) => ({ ...x, bayarToko: { ...x.bayarToko, [t]: { ...bayarBagian(x, t), ...f } } }));

  /**
   * The cashier typed a quantity in line `i` (typing the same number changes nothing). For a twin pair the rule is the one of
   * `rapikanKembaran`: a number on an X (old-stock) line is the pair's total in that unit, everything the split made is made again from
   * it; a number on a Y (CV) line is that line's own quantity and the pair is split by the old stock as usual.
   */
  const ubahQty = (i: number, q: string, id: Pick<BarisKeranjang, "barangId" | "satuanJualId" | "tokoId">) => {
    ubahK((x) => {
      const lama = x.baris[i];
      // the line at this place is no longer the one typed on (a split moved the lines meanwhile): the number is not given to another line
      if (!lama || lama.barangId !== id.barangId || lama.satuanJualId !== id.satuanJualId || lama.tokoId !== id.tokoId) return x;
      const sama = !!lama && milliAman(lama.qty) === milliAman(q) && milliAman(q) > 0n;
      // [rev 3.56] another quantity typed on a half: that line is no part of its big unit any more. Its price stays, except that a half still at the
      // split's own price goes back to its list price where the pairs are split again (`rapikan`).
      const lepasAsal = !sama && (!!lama.satuanAsal || (!!lama.hargaBagi && !kembaranAktif));
      let baru: Keranjang = { ...x, baris: x.baris.map((y, j) => (j === i ? { ...(lepasAsal ? tanpaTandaBagi(y) : y), qty: q } : y)) };
      if (kembaranAktif && lama && !sama) {
        const r = rapikan(baru, i);
        baru = r.keranjang;
        // the line typed on is gone (the old stock covers it all): said, or the cashier sees a line vanish without a word
        const hilang = r.berubah && !r.keranjang.baris.some((b) => b.barangId === lama.barangId && (b.satuanJualId === lama.satuanJualId || b.hargaBagi));
        tertunda.current = { pesan: [pesanBagi(r), hilang && !r.sisa ? PESAN_X_CUKUP : null].filter(Boolean).join(" ") || null, bagi: r.berubah };
      }
      kTerbaru.current = baru;
      return baru;
    });
  };

  const pilih = (p: PilihanBarang) => {
    const qty = p.qty ?? "1";
    // [old stock first] the pair's quantity is split by the old stock (the database decides again on saving); done on the latest cart
    // inside the update, so a change still waiting (the customer picked, an approval) is not lost
    ubahK((x) => {
      let baru: Keranjang = { ...x, baris: tambahBaris(x.baris, { barangId: p.item.id, satuanJualId: p.satuan.satuanJualId, tokoId: p.item.tokoId, qty }) };
      if (kembaranAktif) {
        const r = rapikan(baru);
        baru = r.keranjang;
        tertunda.current = { pesan: pesanBagi(r), bagi: false };
      }
      kTerbaru.current = baru;
      return baru;
    });
    const r = catatPakai(riwayat, p.item.id);
    setRiwayat(r);
    simpanRiwayatLokal(uid, r);
  };

  /**
   * [rev 3.53] The saved notas that carry a commission, for the "Untuk tukang" panel of the print view: only a sale (after a Koreksi and a
   * paper nota `sisaTukang` says where it can be paid). `tokoNama` names the store only when the cart had two stores.
   */
  const komisiUntukBayar = (notas: readonly NotaLengkap[], dua: boolean): KomisiBayar[] => (koreksi || kertas ? [] : notas.flatMap((n) => (n.komisi ? [{
    tokoId: n.toko_id, tokoNama: dua ? namaToko(n.toko_id) : null, notaId: n.id, penerimaId: n.komisi.penerima_id,
    penerimaNama: k.komisiUntuk?.id === n.komisi.penerima_id ? k.komisiUntuk.nama : "penerima", bruto: n.komisi.jumlah,
    pajak: pajakDi(n.toko_id)?.gagal ? null : pajakDi(n.toko_id),
    badan: k.komisiUntuk?.id === n.komisi.penerima_id && k.komisiUntuk.badan === true,
    identitasLengkap: k.komisiUntuk?.id === n.komisi.penerima_id ? (k.komisiUntuk.identitasLengkap ?? null) : null,
    tempo: n.pembayaran.some((p) => p.metode === "tempo"), waktuNota: n.waktu,
  }] : [])));
  /**
   * [rev 3.54] After a Koreksi or a paper nota with a commission: whose payment is looked after in "Proyek & Komisi" (the text says no amount).
   * null: no commission, a business (held), or the database says he was paid too much.
   */
  const sisaTukang = (n: NotaLengkap, peringatan: Jawaban["peringatan"]): { id: string; nama: string } | null =>
    (!n.komisi || k.komisiUntuk?.id !== n.komisi.penerima_id || k.komisiUntuk.badan || peringatan.some((p) => p.kode === "KOMISI_LEBIH_BAYAR") ? null : k.komisiUntuk);
  /**
   * [rev 3.56] This page can still show an outcome: its Kasir is there and its user is the one signed in. If not (signed out, another user, or the same
   * cashier signed in again on a new page), nothing is shown or printed and the record stays: Periksa on the page that is there now shows the nota.
   */
  const masihMasuk = (): boolean => terpasang.current && adapter.penggunaKini() === uid;

  /** To the print view of this user's nota. Signed out meanwhile: the same user signing in again finds it there, another one goes on to the till (Cetak). */
  const keCetak = () => { navigate("/cetak", { state: { untuk: uid } }); };

  /** The till after a nota: a new cart. [rev 3.56] Not for a sale left in doubt elsewhere (`dari`): its cart is not here, and what is typed here now stays. */
  const beres = (dari: NotaRagu | null) => {
    if (!dari) return bersih();
    setTolak(null);
    setInfo(null);
    setTersimpan(null);
    if (kunciIsiRef.current) mauFokusCari.current = true;
    cariRef.current?.fokus();
  };

  /**
   * [rev 3.56] `dari`: a sale left in doubt by an earlier page, found or saved now. Its cart is gone, so it is not known here who its commission is
   * for: no payment is offered in the print view, only where it can be looked after. `catatan`: what Periksa has to say about it (Riwayat, after a Koreksi).
   */
  const selesai = (nota: NotaLengkap, peringatan: Jawaban["peringatan"], dari: NotaRagu | null = null, catatan: string | null = null) => {
    if (!masihMasuk()) return;
    const dariKoreksi = dari ? dari.aksi === "koreksi_nota" : koreksi !== null;
    const pcs = peringatan.map(teksPeringatan).join("; ");
    const sisa = !dari && (koreksi || kertas || nota.asal === "kertas") ? sisaTukang(nota, peringatan) : null;
    if ((!dari && kertas) || nota.asal === "kertas") {
      // [rev 3.13] (decision 282) a paper nota is never printed (the customer holds the paper) and the mode ends here
      beres(dari);
      setTersimpan({ nomor: nota.nomor, belum: sisa ? { teks: teksBelumDibayar([sisa.nama]), toko: nota.toko_id, penerimaId: sisa.id, waktuNota: nota.waktu } : null });
      const pesan = [pcs, dari && nota.komisi ? teksCekPembayaran("tukang") : null].filter(Boolean).join(" ");
      if (pesan) setInfo(pesan);
      return;
    }
    aturCetakan({ jenis: "nota", nota, salinan: tokoJual.find((t) => t.toko.id === nota.toko_id)?.toko.salinanCetak ?? 1, kembaliKe: dariKoreksi ? "/riwayat" : (kembaliKe ?? "/kasir"), baruDibayar: true,
      komisi: dari ? [] : komisiUntukBayar([nota], false),
      ...(sisa || (dari && nota.komisi) ? { sisaTukang: teksCekPembayaran(sisa?.nama ?? "tukang") } : {}) });
    beres(dari);
    if (pcs) setInfo(pcs);
    // [rev 3.54] (decision 403) a Koreksi goes back to Riwayat, which shows the answer's warnings
    const titip = [pcs, catatan].filter(Boolean).join("; ");
    if (dariKoreksi && titip) titipPeringatan({ uid, toko: nota.toko_id, nomor: nota.nomor, teks: titip });
    keCetak();
  };

  /** kirim() whose resends ask `lanjut` first (data/kirim.ts, rule 8). */
  const kirimSelama = <T,>(r: NotaRagu, lanjut: () => boolean): Promise<HasilKirim<T>> => kirim<T>(r.aksi, r.toko, r.kunci, r.muatan, { lanjut });
  /**
   * [rev 3.56] The send of every save of the till. The request is written down (data/ragu.ts) before its first send, and goes only at a definite
   * answer: ok, or a refusal of the database. A lost answer and "Masuk ulang" (an earlier try may have landed) keep it, and so does
   * KUNCI_SUDAH_DIPAKAI (an earlier send of the key did land). A payload refused on the device was not sent: it leaves things as they were. An
   * answer that comes when this page cannot show it (masihMasuk) keeps the record too: the cashier checks it when he is back. A refusal ends the
   * doubt of the request it refused only: when an earlier, different request of the key is in doubt (`lama`), the record is that one again.
   * A resend goes out only while this Kasir is there and the record is: it was settled or released otherwise, and the sale may be typed again by now.
   * A record that went meanwhile is never written back.
   */
  const kirimTercatat = async <T,>(r: NotaRagu): Promise<HasilKirim<T>> => {
    const lama = raguKunci(uid, r.kunci);
    const sampai = sampaiKirim();
    catatRagu(uid, { ...r, sampai });
    const adaCatatan = () => raguKunci(uid, r.kunci) !== null;
    const tercatat = adaCatatan();   // (storage full or off: no record from the start, and the sale goes on as before)
    if (tercatat) pernahTercatat.current.add(r.kunci); else pernahTercatat.current.delete(r.kunci);
    sedangKirim.current = true;
    const hsl = await kirimSelama<T>(r, () => terpasang.current && (!tercatat || adaCatatan())).finally(() => { sedangKirim.current = false; });
    const j = hsl.jenis === "jawaban" ? hsl.jawaban : null;
    if ((j?.rincian as { lokal?: unknown } | null | undefined)?.lokal) kembalikanRagu(uid, r.kunci, lama);
    else if (!j || !masihMasuk() || j.kode === "KUNCI_SUDAH_DIPAKAI") akhiriKirim(uid, r.kunci, sampai, lama?.sampai);
    else if (!j.ok && lama && !samaKiriman(lama, r)) {
      if (adaCatatan()) kembalikanRagu(uid, r.kunci, lama);
      muatRagu.current();   // Periksa stays on offer for it, also when none was pressed yet
    } else hapusRagu(uid, r.kunci);
    if (hsl.jenis === "masuk_ulang") setInfo("Masuk ulang");
    return hsl;
  };
  /** The same for the cart on the screen, under its key. */
  const kirimDicatat = async <T,>(aksi: AksiRagu, toko: string, muatan: Record<string, unknown>): Promise<HasilKirim<T>> => {
    const tokos = cartDuaToko ? tokoUrut : [toko];
    const hsl = await kirimTercatat<T>({ aksi, toko, tokos, kunci: k.kunci, muatan, baris: k.baris.length, total: totalSemua, waktu: new Date().toISOString() });
    if (!(hsl.jenis === "jawaban" && (hsl.jawaban.rincian as { lokal?: unknown } | null)?.lokal)) catatTokoKirim(tokos);
    return hsl;
  };
  /** [rev 3.56] No save starts now: one is under way, a Periksa is reading, or a sale left in doubt elsewhere is not settled yet. */
  const simpanTertahan = (): boolean => sedangKirim.current || sedangPeriksa.current || pulih !== null;

  /** The Koreksi replacement (koreksi_nota's pengganti): the simpan_nota payload without versi and pembayaran. */
  const penggantiKoreksi = (): Record<string, unknown> => {
    // [rev 3.52] the commission is computed again for the replacement (project and recipient start from the old nota's)
    const m = { ...muatanNota(k, h, { mintaCetak: perangkat !== "PC kasir", perangkat, komisi: komisiTunggal }) } as Record<string, unknown>;
    delete m.versi;
    delete m.pembayaran;
    m.persetujuan_tempo_id = arah === "tambah" && k.metode === "tempo" ? k.persetujuanTempoId : null;
    return m;
  };

  /**
   * [rev 3.56] What is sent is the replacement of the press of Proses koreksi (`sidik`), so `selisih`, how its difference is paid, is of
   * that press too, and the database's answer about the money is counted from the total that was sent. Neither is read from the cart on
   * the screen: behind an open approval dialog the price list is still followed, and the cart may be priced differently by now.
   */
  const kirimKoreksi = async (persetujuanId: string, sidik: string, kembali: number, metode: MetodeKasir | null, selisih: SelisihKoreksi | null) => {
    if (!koreksi || !anggotaCart) return;
    setSetujuKoreksi({ id: persetujuanId, sidik, kembali, metode });
    if (simpanTertahan()) return;
    setSibuk(true);
    const pengganti = JSON.parse(sidik) as Record<string, unknown>;
    const totalKirim = typeof pengganti.total_tampil === "number" ? pengganti.total_tampil : h.total;
    const hsl = await kirimDicatat<{ nota_baru: NotaLengkap }>("koreksi_nota", anggotaCart.toko.id, {
      versi: 1, nota_id: koreksi.nota.id, alasan: alasanKoreksi.trim(), persetujuan_id: persetujuanId, pengganti, selisih,
    });
    setSibuk(false);
    if (hsl.jenis !== "jawaban") return setPeriksa(true);
    const j = hsl.jawaban;
    if (j.ok && j.data) return selesai(j.data.nota_baru, j.peringatan);
    // a definite answer ends the doubt (as in simpan), except "key already used": an earlier send of this key did land, so Periksa stays
    if (j.kode === "KUNCI_SUDAH_DIPAKAI") setPeriksa(true);
    else if (!(j.rincian as { lokal?: unknown } | null)?.lokal) setPeriksa(false);
    setTolak(j);
    sesudahKomisi(j, anggotaCart.toko.id);
    bacaUlangSyarat(j);
    if (j.kode === "KOREKSI_SELISIH_TIDAK_VALID") {
      // the database's own reading of what was paid: the cashier sees the same direction and amount, then saves again
      const r = (j.rincian ?? {}) as { arah?: string; jumlah?: number };
      const jumlah = Number(r.jumlah ?? 0);
      const dibayar = r.arah === "tambah" ? totalKirim - jumlah : r.arah === "kembali" ? totalKirim + jumlah : totalKirim;
      setKoreksi({ ...koreksi, dibayar });   // [rev 3.56] Tempo on money back is not turned into Tunai here: the cashier chooses (pilihMetode)
      // [rev 3.7] more money back than the approver saw needs a new approval (decision 189)
      if ((r.arah === "kembali" ? jumlah : 0) > kembali) setSetujuKoreksi(null);
    } else if (j.kode === "PERSETUJUAN_BELUM_DIPUTUSKAN") {
      // [rev 3.56] the request (the Koreksi's, or one of the cart's own) is still alive: kept, so the approval that follows can be used
      setInfo("Penyetuju belum memutuskan. Tunggu keputusannya, lalu tekan Proses koreksi lagi.");
    } else if (j.kode.startsWith("PERSETUJUAN_")) {
      setSetujuKoreksi(null);
      // [rev 3.7] a payment came in after the approval (decision 189): show the refund the database now gives
      const r = (j.rincian ?? {}) as { kolom?: string; nilai?: number; persetujuan_id?: unknown };
      // [rev 3.56] one of the cart's own approvals (discount, delivery fee, tier, tempo): it goes as in a sale. Never for the koreksi approval
      // itself or a refusal without an id, which would drop good ones.
      if (typeof r.persetujuan_id === "string" && r.persetujuan_id !== persetujuanId) lepasPersetujuan(j);
      if (j.kode === "PERSETUJUAN_TIDAK_COCOK" && r.kolom === "uang_kembali" && typeof r.nilai === "number") {
        setKoreksi({ ...koreksi, dibayar: totalKirim + r.nilai });
      }
    }
    else if (j.kode === "HARGA_BERUBAH") {
      await katalog.segarkan(anggotaCart.toko.id).catch(() => undefined);
      const r = (j.rincian ?? {}) as { baris?: { no_baris: number; harga_satuan: number }[] };
      tandaiBerubah((r.baris ?? []).filter((b, i) => b.harga_satuan !== h.harga[i]?.harga).map((b) => b.no_baris - 1));
    }
  };

  const simpanKoreksi = async () => {
    if (!koreksi || !anggotaCart) return;
    if (!alasanKoreksi.trim()) return setInfo("Isi alasan koreksi");
    if (pilihMetode ?? metodeMati) return setInfo(pilihMetode ?? metodeMati);
    if (arah === "tambah" && k.metode === "tunai" && k.uangDiterima !== null && k.uangDiterima < selisihJumlah) return setInfo(PESAN_KODE.UANG_KURANG ?? "Uang kurang");
    if (arah === "tambah" && k.metode === "transfer" && !k.referensi.trim()) return setInfo("Isi referensi transfer");
    const metode = arah === "nol" ? null : k.metode;
    const sidik = JSON.stringify(penggantiKoreksi());
    // every Koreksi carries an approval (4.5 "Approval use"); the same replacement reuses the one already decided
    const kembali = arah === "kembali" ? selisihJumlah : 0;
    // [rev 3.56] how the difference is paid is read here, with the replacement it belongs to (kirimKoreksi). An empty Uang diterima is
    // exact money: the difference this press shows, which is what the cashier took.
    const selisih: SelisihKoreksi | null = metode === null ? null : {
      metode,
      uang_diterima: arah === "tambah" && metode === "tunai" ? (k.uangDiterima ?? selisihJumlah) : null,
      referensi: metode === "transfer" ? (k.referensi.trim() || null) : null,
    };
    // [rev 3.56] the approver is told how the difference is paid (a debt, or cash in the drawer); another method is asked again
    if (setujuKoreksi && setujuKoreksi.sidik === sidik && kembali <= setujuKoreksi.kembali && (metode === null || metode === setujuKoreksi.metode)) {
      return kirimKoreksi(setujuKoreksi.id, sidik, setujuKoreksi.kembali, setujuKoreksi.metode, selisih);
    }
    const bayar = metode === null ? "Tidak ada selisih" : `${arah === "kembali" ? "Uang kembali" : "Cara bayar"}: ${namaMetode(metode)} ${rupiah(selisihJumlah)}`;
    // [rev 3.56] the approval is bound to the replacement's customer: he is named in the words of the approval page (hal/Persetujuan.tsx, `siapa`)
    const lama = koreksi.nota;
    const namaLama = lama.pelanggan_id === PELANGGAN_UMUM_ID ? "Umum" : lama.pembeli.nama;
    const untuk = `${k.pelanggan?.nama ?? "Umum"}${(k.pelanggan?.pelangganId ?? PELANGGAN_UMUM_ID) === lama.pelanggan_id ? "" : ` (nota lama: ${namaLama})`}`;
    setDialog({ jenis: "koreksi", rincian: { pengganti: JSON.parse(sidik) }, sidik, kembali, metode, selisih,
      ket: `Koreksi ${lama.nomor}: ${rupiah(lama.total)} menjadi ${rupiah(h.total)}. ${bayar}. Pelanggan nota pengganti: ${untuk}` });
  };

  /**
   * A nota with nothing to pay cannot be saved (a payment is at least Rp 1), so no approval is asked for it either: the reason is said
   * here. A discount equal to the subtotal and items priced 0 each get their own words; any other fault keeps its own message.
   */
  const pesanNol = (x: { total: number; subtotal: number; galat: string | null }, nama: string | null): string | null => {
    if (x.total > 0) return null;
    if (x.galat && x.galat !== "TOTAL_TIDAK_VALID") return `${nama ? `${nama}: ` : ""}${PESAN_KODE[x.galat as keyof typeof PESAN_KODE] ?? x.galat}`;
    return `Total nota${nama ? ` ${nama}` : ""} ${rupiah(0)}: ${x.subtotal > 0 ? "diskon tidak boleh sama dengan jumlah belanja" : "harga barang masih nol"}`;
  };
  /** Opens an approval dialog for a cart or part computed as `x`; a total of 0 says why it cannot be saved instead. */
  const mintaSetuju = (d: Dialog, x: { total: number; subtotal: number; galat: string | null }, nama: string | null) => {
    const nol = pesanNol(x, nama);
    if (nol) setInfo(nol);
    else setDialog(d);
  };

  const qtySedangDiisi = useRef<SedangDiisi | null>(null);
  /** Why F9 must not send now (the same reasons the Simpan button is off), or null: set on every render once the button's state is known */
  const gerbangF9 = useRef<() => string | null>(() => null);
  const simpanRef = useRef<() => Promise<void>>(async () => {});
  const simpan = async () => {
    if (!k.baris.length || sibuk || simpanTertahan()) return;
    setTekanSimpan((n) => n + 1);   // display only: the answer to this press is brought into view (effect below)
    if (tahanRagu) return;   // (F9) it may be in Ditahan already: sold here it could be resumed and sold again; the text on the screen says what to press
    // a line of a store that is not one of this user's selling stores (a held cart of a store that has not started selling) cannot be saved
    const asing = k.baris.find((b) => !tokoIds.includes(b.tokoId));
    if (asing) {
      setTolak(null);
      const kode = katalog.barang(asing.barangId)?.kode;
      const nama = saya?.keanggotaan.find((x) => x.toko.id === asing.tokoId)?.toko.nama;
      return setInfo(`Barang ${kode ?? (nama ? `dari ${nama}` : "di keranjang")} milik toko yang belum mulai jual atau bukan toko Anda; hapus barisnya`);
    }
    if (!anggotaCart) return;
    setTolak(null);
    setInfo(null);
    setHargaBaru(false);
    setTersimpan(null);
    // [rev 3.13 review 3] an unsettled paper send is repeated as it was sent: no local check or approval can stand in its way
    if (kertas && terkirimKertas) return void kirimKertas(terkirimKertas.id, terkirimKertas.sidik, terkirimKertas.m);
    if (koreksi && k.baris.some((b) => b.tokoId !== koreksi.nota.toko_id)) return setInfo(`Koreksi tetap di toko nota lama (${anggotaCart.toko.nama}); hapus barang toko lain`);
    if (muatPelanggan) return setInfo(muatPelanggan.status === "memuat" ? `Memuat pelanggan${muatPelanggan.nama ? ` ${muatPelanggan.nama}` : ""}…`
      : `Pelanggan${muatPelanggan.nama ? ` ${muatPelanggan.nama}` : ""} tidak bisa dimuat; pilih pelanggan lagi atau batal`);
    if (muatKomisi?.status === "gagal") return setInfo("Tekan Coba lagi atau Tanpa proyek dan tukang, lalu Proses lagi.");
    if (tukangDilepas) return setInfo(k.proyek ? "Ganti proyeknya atau tekan Tanpa tukang, lalu Proses lagi." : "Pilih tukang atau tekan Tanpa tukang, lalu Proses lagi.");
    // the business day may have changed since the last look: the commission is worked out with the tax facts of today
    const hariKini = tanggalWib(new Date());
    if (hariKini !== hariPajak) setHariPajak(hariKini);
    if (menungguKomisi || (k.komisiUntuk && hariKini !== hariPajak)) return setInfo(PESAN_MUAT_KOMISI);
    if (galatBaris.some(Boolean)) return setInfo("Perbaiki qty yang ditandai merah");
    if (cartDuaToko) return simpanDua();
    // a total of 0 (the discount equals the subtotal) is the arithmetic's TOTAL_TIDAK_VALID: it is said with its reason
    const nol = !h.galat || h.galat === "TOTAL_TIDAK_VALID" ? pesanNol(h, null) : null;
    if (nol) return setInfo(nol);
    if (h.galat) return setInfo(PESAN_KODE[h.galat] ?? h.galat);
    if (koreksi) return simpanKoreksi();
    if (kertas) return simpanKertas();
    if (metodeMati) return setInfo(metodeMati);
    if (k.metode === "tunai" && k.uangDiterima !== null && k.uangDiterima < h.total) return setInfo(PESAN_KODE.UANG_KURANG ?? "Uang kurang");
    if (k.metode === "transfer" && !k.referensi.trim()) return setInfo("Isi referensi transfer");
    if (k.metode === "campur") {
      // [rev 3.17] (decision 287) the store's switch, a cash part above 0 and below the total, and the transfer's reference
      if (!anggotaCart.toko.bayarCampurBoleh) return setInfo("Toko ini tidak menerima bayar campur; pilih satu cara bayar");
      const g = galatCampur(k.tunaiCampur, h.total);
      if (g) return setInfo(g);
      if (!k.referensi.trim()) return setInfo("Isi referensi transfer");
    }
    setSibuk(true);
    // a phone or tablet puts the nota on the PC's print list; the PC prints directly (5.1 minta_cetak)
    const mintaCetak = perangkat !== "PC kasir";
    const m = muatanNota(k, h, { mintaCetak, perangkat, komisi: komisiTunggal });
    const hsl = await kirimDicatat<{ nota: NotaLengkap; antrian_cetak_id: string | null }>("simpan_nota", anggotaCart.toko.id, m);
    setSibuk(false);
    if (hsl.jenis !== "jawaban") return setPeriksa(true);
    const j = hsl.jawaban;
    if (j.ok && j.data) return selesai(j.data.nota, j.peringatan);
    // a definite answer ends the doubt, except "key already used": an earlier send of this key did land, so the
    // way to its nota (Periksa nota ini) must stay
    // (a payload refused on the device itself was never sent: it says nothing about the earlier send either)
    if (j.kode === "KUNCI_SUDAH_DIPAKAI") setPeriksa(true);
    else if (!(j.rincian as { lokal?: unknown } | null)?.lokal) setPeriksa(false);
    setTolak(j);
    lepasPersetujuan(j);
    await sesudahTolak(j, anggotaCart.toko.id);
  };

  /**
   * A PERSETUJUAN_* refusal of a sale names the approval that no longer fits (the total rose, it was used or expired): that approval
   * is dropped from the cart (of its own store in a two-store cart), so its "perlu persetujuan" button returns and the cashier asks again.
   * [rev 3.56] One that is not decided yet stays: the approver may still approve it, and the next Proses uses it.
   */
  const lepasPersetujuan = (j: Jawaban) => {
    if (!j.kode.startsWith("PERSETUJUAN_")) return;
    if (j.kode === "PERSETUJUAN_BELUM_DIPUTUSKAN") return setInfo("Penyetuju belum memutuskan. Tunggu keputusannya, lalu tekan Proses lagi.");
    const id = (j.rincian as { persetujuan_id?: unknown } | null)?.persetujuan_id;
    const pid = typeof id === "string" ? id : null;
    const bagianCocok = persetujuanBagian(k, pid);
    const nama = [...namaPersetujuanKeranjang(k, pid), ...bagianCocok.map((b) => `${b.nama.join(" dan ")} ${namaToko(b.tokoId)}`)];
    if (!nama.length) return;
    setK((x) => tanpaPersetujuan(x, pid));
    setInfo(`Persetujuan ${nama.join(" dan ")} tidak berlaku lagi. Minta persetujuan lagi, lalu tekan Proses.`);
  };

  /**
   * [rev 3.52] What the refusals of the project and the commission do besides showing the refusal. KOMISI_BERUBAH {komisi, selisih}: the
   * figure the database computed is shown and sent with the next save of this unchanged cart (0: no commission is sent); a two-store
   * refusal names its store in `toko_id`. An unknown project or a recipient not allowed is taken off the cart. [rev 3.54] (PLAN.md R2g) After a
   * KOMISI_BERUBAH the store's tax facts are read again, and without the refused recipient nothing is saved until the cashier has chosen.
   */
  const sesudahKomisi = (j: Jawaban, tokoId: string) => {
    if (j.kode === "KOMISI_BERUBAH") {
      const r = (j.rincian ?? {}) as { komisi?: unknown; toko_id?: unknown };
      const t = typeof r.toko_id === "string" ? r.toko_id.toLowerCase() : tokoId;
      const jumlah = typeof r.komisi === "number" && Number.isSafeInteger(r.komisi) && r.komisi >= 1 ? r.komisi : 0;
      const sidik = sidikKomisiKini;
      setTetapKomisi((x) => ({ sidik, jumlah: { ...(x && x.sidik === sidik ? x.jumlah : {}), [t]: jumlah } }));
      bacaPajak(t, hariPajak);
    } else if (j.kode === "PROYEK_TIDAK_VALID") setK((x) => ({ ...x, proyek: null }));
    else if (j.kode === "KOMISI_PENERIMA_TIDAK_VALID") {
      setDilepas(k.komisiUntuk?.nama ?? null);
      setK((x) => ({ ...x, komisiUntuk: null }));
    }
  };

  /**
   * [rev 3.56] A refusal that says the till's copy is old (the owner changed a tier or a limit, another device sold on tempo): the customer or the
   * store's rules are read again, in every store of the cart, so the new price or the right "perlu persetujuan" button appears. Cart and key stay.
   */
  const bacaUlangSyarat = (j: Jawaban) => {
    if (TOLAK_ATURAN.has(j.kode)) void muatUlangSaya();
    if (!TOLAK_SYARAT.has(j.kode) || !k.pelanggan) return;
    muatPelangganCart(k.pelanggan.tokoId, k.pelanggan.pelangganId, k.pelanggan.nama, false, true);
    setCobaPelLain((c) => c + 1);
  };

  /** Marks the lines (places in the cart that was sent) whose price the refusal gives differently, beside the ones marked already. */
  const tandaiBerubah = (idx: readonly number[]) => {
    const id = idx.flatMap((i) => { const b = k.baris[i]; const x = b ? satuanHarga(b) : null; return x ? [x] : []; });
    setBerubah((x) => new Set([...x, ...id]));
  };

  /** What a refused save of a sale (ordinary or paper) does besides showing the refusal; the cart and its key stay. */
  const sesudahTolak = async (j: Jawaban, tokoId: string) => {
    sesudahKomisi(j, tokoId);
    bacaUlangSyarat(j);
    if (j.kode === "HARGA_BERUBAH") {
      // ask KatalogKasirSejak at once, put the database's prices on the lines, the cashier saves again (same key)
      await katalog.segarkan(tokoId).catch(() => undefined);
      const r = (j.rincian ?? {}) as { baris?: { no_baris: number; harga_satuan: number }[] };
      tandaiBerubah((r.baris ?? []).filter((b, i) => b.harga_satuan !== h.harga[i]?.harga).map((b) => b.no_baris - 1));
      await hargaiBagiKini();
    } else if (j.kode === "STOK_TIDAK_CUKUP" || j.kode === "KEMBARAN_MASIH_ADA") {
      await sesudahStok();
    } else if (["BARANG_NONAKTIF", "SATUAN_TIDAK_VALID", "HARGA_TIDAK_ADA"].includes(j.kode)) {
      await katalog.segarkan(tokoId).catch(() => undefined);
      if (j.kode === "SATUAN_TIDAK_VALID") lepasBesarMati();
    }
  };

  /**
   * [old stock first] After the catalogue is read again (HARGA_BERUBAH): the halves of a unit filled from both are priced again from the
   * big unit's price now. Only their prices; no quantity moves.
   */
  const hargaiBagiKini = async () => {
    if (!kembaranAktif || !kTerbaru.current.baris.some((b) => b.hargaBagi)) return;
    await Promise.all(tokoIds.map((t) => katalog.segarkan(t).catch(() => undefined)));
    // on the latest cart, inside the update: a change still waiting (the customer picked while the catalogue was read) is not lost
    setK((x) => {
      const r = hargaiUlangBagi(x, katalog, (t) => tingkatDari(x, t));
      if (!r.berubah) return x;
      kTerbaru.current = r.keranjang;
      return r.keranjang;
    });
  };

  /**
   * [old stock first] A save refused for stock (STOK_TIDAK_CUKUP) or because old stock is still there (KEMBARAN_MASIH_ADA): the
   * catalogue of EVERY store the cashier sells in is read again (the stock that moved may be the twin's), then the twin pairs are
   * split again by the new stock. When that changes the cart the cashier is told and the refusal's own text goes; nothing is sent:
   * the cashier sees the new total and presses Simpan again (the cart and its key stay, as after HARGA_BERUBAH). A paper nota and a
   * Koreksi are not split (the catalogue is still read again).
   */
  const sesudahStok = async () => {
    // entry stays locked while the stock is read again: a second Simpan in that moment would send the cart as it was before the split
    setSibuk(true);
    try {
      await Promise.all(tokoIds.map((t) => katalog.segarkan(t).catch(() => undefined)));
    } finally {
      setSibuk(false);
    }
    if (!kembaranAktif) return;
    // on the latest cart, inside the update (nothing waiting is lost); the refusal's text and the message follow once the cart is drawn
    setK((x) => {
      const r = rapikan(x, undefined, true);
      if (!r.berubah) return x;
      tertunda.current = { pesan: PESAN_STOK_BERUBAH, bagi: false, bersih: true };
      kTerbaru.current = r.keranjang;
      return r.keranjang;
    });
  };
  /**
   * [rev 3.56] After the catalogue is read again (SATUAN_TIDAK_VALID): halves whose big unit is no longer sold would be refused on every press (they
   * name it, `satuan_asal_id`). In an ordinary sale the split is made again, so they become plain lines at their list price. A price the cashier typed,
   * and every price in a cart that is not split again (a paper nota, a Koreksi), stays: the line only stops naming the unit.
   */
  const lepasBesarMati = () => {
    const mati = (b: BarisKeranjang): boolean => { const a = asalBaris(b); return a !== null && katalog.barisSatuan(a)?.aktif !== true; };
    if (!kTerbaru.current.baris.some(mati)) return;
    setK((x) => {
      const r = kembaranAktif ? rapikan(x).keranjang : x;
      const baru: Keranjang = { ...r, baris: r.baris.map((b) => (mati(b) ? tanpaTandaBagi(b) : b)) };
      tertunda.current = { pesan: PESAN_BESAR_MATI, bagi: false, bersih: true };
      kTerbaru.current = baru;
      return baru;
    });
  };

  /**
   * [two-store cart] The ok answer: both notas, printed as a single nota is (each with its own store's copies). The two numbers
   * are shown with their store names in the print view. `pcs`: both parts' warnings, each with its store's name.
   */
  const peringatanDua = (b: readonly DataKeranjang["bagian"][number][]): string => b.flatMap((x) => x.peringatan.map((p) => `${namaToko(x.toko_id)}: ${teksPeringatan(p)}`)).join("; ");
  const selesaiDua = (notas: NotaLengkap[], pcs: string, dari: NotaRagu | null = null) => {
    if (!masihMasuk()) return;
    const [n1, n2] = [...notas].sort((a, b) => (a.toko_id < b.toko_id ? -1 : 1));
    if (!n1) return;
    const salinan = (n: NotaLengkap) => tokoJual.find((t) => t.toko.id === n.toko_id)?.toko.salinanCetak ?? 1;
    aturCetakan({ jenis: "nota", nota: n1, salinan: salinan(n1), ...(n2 ? { lain: { nota: n2, salinan: salinan(n2) } } : {}), kembaliKe: kembaliKe ?? "/kasir", baruDibayar: true,
      komisi: dari ? [] : komisiUntukBayar([n1, ...(n2 ? [n2] : [])], true), ...(dari && notas.some((n) => n.komisi) ? { sisaTukang: teksCekPembayaran("tukang") } : {}) });
    beres(dari);
    if (pcs) setInfo(pcs);
    keCetak();
  };

  /**
   * [two-store cart] Simpan of a cart with items of both stores: one press, one save, two notas (one per store), both or none.
   * The checks here only stop what the device can see and say which store or option it is about; the database decides again.
   * Nothing a two-store cart cannot carry is dropped or moved to one store: it blocks the save, named.
   */
  const simpanDua = async () => {
    if (!anggotaCart) return;
    if (kertas) return setInfo("Mode nota kertas hanya untuk satu toko: batalkan nota kertas, atau hapus barang salah satu toko");
    if (tokoUrut.length !== 2) return setInfo("Keranjang berisi barang lebih dari dua toko");
    const fitur = fiturTerpasang(k);
    if (fitur.length) return setInfo(`${CATATAN_DUA_TOKO}. Lepaskan dulu: ${fitur.join(", ")}`);
    for (const p of bagian) {
      const nama = namaToko(p.tokoId);
      if (k.pelanggan && !pelangganUntuk(p.tokoId)) {
        if (pelLain?.status !== "gagal") return setInfo(`Memuat pelanggan ${k.pelanggan.nama} untuk ${nama}…`);
        setCobaPelLain((c) => c + 1);   // a failed read is tried again at once
        return setInfo(`Memuat ulang pelanggan ${k.pelanggan.nama} untuk ${nama}. Tekan Proses sekali lagi.`);
      }
      const nol = !p.h.galat || p.h.galat === "TOTAL_TIDAK_VALID" ? pesanNol(p.h, nama) : null;
      if (nol) return setInfo(nol);
      if (p.h.galat) return setInfo(`${nama}: ${PESAN_KODE[p.h.galat] ?? p.h.galat}`);
    }
    for (const [i, p] of bagian.entries()) {
      const nama = namaToko(p.tokoId);
      const r = perluBagian[i];
      if (r?.diskon) return setInfo(`Diskon ${nama} melewati batas bebas: minta persetujuannya di kotak diskon ${nama}`);
      if (r?.ongkir) return setInfo(`Ongkos kirim ${nama} melewati batas bebas: minta persetujuannya di kotak ongkos kirim ${nama}`);
      if (r?.tingkat) return setInfo(`Tingkat harga lebih murah dari tingkat pelanggan di ${nama} perlu persetujuan: pilih tingkat Sendiri, atau simpan per toko`);
      if (p.sub.metode === "campur") return setInfo(`Pilih cara bayar ${nama}`);
      const a = tokoJual.find((x) => x.toko.id === p.tokoId);
      const g = a ? galatMetode(p.sub.metode, a.toko) : null;
      if (g) return setInfo(g);
      if (p.sub.metode === "transfer" && !p.sub.referensi.trim()) return setInfo(`Isi referensi transfer ${nama}`);
      if (p.sub.metode === "tempo" && r?.tempo) {
        return setInfo(r.tempo === "TEMPO_PERLU_PELANGGAN" ? `${nama}: ${PESAN_KODE.TEMPO_PERLU_PELANGGAN ?? "Tempo perlu pelanggan"}`
          : `Tempo ${nama} perlu persetujuan: minta persetujuannya di pembayaran ${nama}`);
      }
    }
    const tunai = bagian.filter((p) => p.sub.metode === "tunai").reduce((a, p) => a + p.h.total, 0);
    if (k.uangDiterima !== null && k.uangDiterima < tunai) return setInfo(PESAN_KODE.UANG_KURANG ?? "Uang kurang");
    setSibuk(true);
    // a phone or tablet puts each nota on the PC's print list; the PC prints directly (5.1 minta_cetak)
    const m = muatanKeranjang(k, bagian, { mintaCetak: perangkat !== "PC kasir", perangkat, komisi: jumlahKomisiToko });
    // the envelope store is derived from the cart alone: the lower store id of the two, always. The top bar's store may change while an
    // outcome is unknown, and a resend under another store would be KUNCI_SUDAH_DIPAKAI instead of a replay.
    const amplop = tokoUrut[0]!;
    const hsl = await kirimDicatat<DataKeranjang>("simpan_keranjang", amplop, m);
    setSibuk(false);
    if (hsl.jenis !== "jawaban") return setPeriksa(true);
    const j = hsl.jawaban;
    if (j.ok && j.data) {
      return selesaiDua(j.data.nota, peringatanDua(j.data.bagian));
    }
    // as an ordinary sale: a definite answer ends the doubt, except "key already used" (an earlier send of this key did land)
    if (j.kode === "KUNCI_SUDAH_DIPAKAI") setPeriksa(true);
    else if (!(j.rincian as { lokal?: unknown } | null)?.lokal) setPeriksa(false);
    setTolak(j);
    lepasPersetujuan(j);
    await sesudahTolakDua(j);
  };

  /** What a refused two-store save does besides showing the refusal (which names the store): the catalogue of that store is read again. */
  const sesudahTolakDua = async (j: Jawaban) => {
    const t = String((j.rincian as { toko_id?: unknown } | null)?.toko_id ?? "").toLowerCase();
    sesudahKomisi(j, t);
    bacaUlangSyarat(j);
    const tokoSegar = tokoUrut.includes(t) ? [t] : tokoUrut;
    const lagi = (): Promise<unknown> => Promise.all(tokoSegar.map((x) => katalog.segarkan(x).catch(() => undefined)));
    if (j.kode === "HARGA_BERUBAH") {
      await lagi();
      const p = bagian.find((x) => x.tokoId === t);
      const r = (j.rincian ?? {}) as { baris?: { no_baris: number; harga_satuan: number }[] };
      if (p) {
        tandaiBerubah((r.baris ?? []).filter((b) => b.harga_satuan !== p.h.harga[b.no_baris - 1]?.harga)
          .flatMap((b) => (p.idx[b.no_baris - 1] === undefined ? [] : [p.idx[b.no_baris - 1]!])));
      }
      await hargaiBagiKini();
    } else if (j.kode === "STOK_TIDAK_CUKUP" || j.kode === "KEMBARAN_MASIH_ADA") await sesudahStok();
    else if (["BARANG_NONAKTIF", "SATUAN_TIDAK_VALID", "HARGA_TIDAK_ADA"].includes(j.kode)) {
      await lagi();
      if (j.kode === "SATUAN_TIDAK_VALID") lepasBesarMati();
    }
  };

  /**
   * [rev 3.13] (decision 282) Save the cart as a paper nota on the key the approval was asked for (never a second key
   * for this entry). A refusal keeps the key; PERSETUJUAN_* drops the approval so the next Simpan asks for a new one;
   * "pola_mesin" is answered by the number's own field; the unknown outcome is the one of every sale ("Periksa nota ini").
   */
  /**
   * [rev 3.13 review] HARGA_BERUBAH of a paper nota carries the prices of the paper date: the lines take them (not a manual
   * price), so the total shown and sent is the database's. False when they are the prices already shown.
   */
  const adopsiHargaKertas = (j: Jawaban): boolean => {
    if (!kertas) return false;
    const r = (j.rincian ?? {}) as { baris?: { no_baris: number; harga_satuan: number }[] };
    const baru: Record<string, number> = { ...(hargaTetap ?? {}) };
    let beda = false;
    k.baris.forEach((b, i) => {
      const p = r.baris?.find((x) => x.no_baris === i + 1)?.harga_satuan;
      if (p === undefined || b.hargaManual) return;
      baru[b.satuanJualId] = p;
      if (p !== h.harga[i]?.harga) beda = true;
    });
    if (!beda) return false;
    setHargaKertas({ sidik: sidikHargaKertas(k, kertas), harga: baru });
    let pesan = "Harga disesuaikan ke harga yang berlaku pada tanggal nota kertas. Periksa total, lalu simpan lagi.";
    // the cart's approvals were given for a total: a higher one needs them asked again (else the database refuses them for good)
    if (hitungKeranjang(k, satuanDari, baru).total > h.total && namaPersetujuanKeranjang(k, null).length) {
      setK((x) => tanpaPersetujuan(x, null));
      pesan += " Persetujuan yang diberikan untuk total yang lebih rendah perlu diminta lagi.";
    }
    setInfo(pesan);
    return true;
  };

  const kirimKertas = async (persetujuanId: string, sidik: string, ulang?: ReturnType<typeof muatanNotaKertas>) => {
    if (!kertas || !anggotaCart) return;
    setSetujuKertas({ id: persetujuanId, sidik });
    if (simpanTertahan()) return;
    setKetSetuju(null);
    setSibuk(true);
    const m = ulang ?? muatanNotaKertas(k, h, perangkat, kertas, persetujuanId, komisiTunggal);
    const hsl = await kirimDicatat<{ nota: NotaLengkap; antrian_cetak_id: string | null }>("simpan_nota_kertas", anggotaCart.toko.id, m);
    setSibuk(false);
    if (hsl.jenis !== "jawaban") {
      // it may still land: the mode stays until the key is settled, and the screen keeps the prices that were sent
      if (!ulang) {
        const beku: Record<string, number> = { ...(hargaTetap ?? {}) };
        k.baris.forEach((b, i) => { const p = h.harga[i]?.harga; if (!b.hargaManual && p !== undefined) beku[b.satuanJualId] = p; });
        setHargaKertas({ sidik: sidikHargaKertas(k, kertas), harga: beku });
      }
      setTerkirimKertas({ m, id: persetujuanId, sidik, hargaLama: terkirimKertas ? terkirimKertas.hargaLama : hargaKertas });
      return setPeriksa(true);
    }
    const j = hsl.jawaban;
    if (j.ok && j.data) return selesai(j.data.nota, j.peringatan);
    if (j.kode === "KUNCI_SUDAH_DIPAKAI") {
      // an earlier send of this key landed (other content or another caller): still in doubt, locked, Periksa finds the nota
      setTolak(j);
      if (!terkirimKertas) setTerkirimKertas({ m, id: persetujuanId, sidik, hargaLama: hargaKertas });
      return setPeriksa(true);
    }
    setTerkirimKertas(null);   // a definite answer: the lock, its banner and the prices frozen for it go
    setPeriksa(false);
    if (terkirimKertas) setHargaKertas(terkirimKertas.hargaLama);
    if (j.kode === "HARGA_BERUBAH" && adopsiHargaKertas(j)) {
      await katalog.segarkan(anggotaCart.toko.id).catch(() => undefined);
      return;
    }
    const r = (j.rincian ?? {}) as { kolom?: string; sebab?: string };
    if (j.kode === "MUATAN_TIDAK_VALID" && r.kolom === "nomor_kertas" && r.sebab === "pola_mesin") {
      return setGalatKertas({ nomor: "Nomor ini seperti nomor nota dari aplikasi. Pakai nomor yang tertulis di nota kertas." });
    }
    setTolak(j);
    if (j.kode.startsWith("PERSETUJUAN_")) {
      // the refusal names the approval it is about: the paper one, or one of the cart's (which is then asked again at this total)
      const id = ((j.rincian ?? {}) as { persetujuan_id?: string }).persetujuan_id ?? null;
      const nama = id && id !== persetujuanId ? namaPersetujuanKeranjang(k, id) : [];
      if (!id || id === persetujuanId || !nama.length) setSetujuKertas(null);
      if (!id) setK((x) => tanpaPersetujuan(x, null));
      else if (nama.length) setK((x) => tanpaPersetujuan(x, id));
      setKetSetuju(pesanKertasKurang(j) ? null : nama.length ? `Persetujuan ${nama.join(" dan ")} tidak berlaku lagi untuk total ini. Bila diminta, minta persetujuannya lagi, lalu tekan Proses.`
        : "Persetujuan nota kertas tidak berlaku lagi. Tekan Proses untuk minta persetujuan baru.");
    } else await sesudahTolak(j, anggotaCart.toko.id);
  };

  /** Simpan in the paper mode: the local checks, then the nota_kertas approval (always), then kirimKertas. */
  const simpanKertas = () => {
    if (!kertas || !anggotaCart) return;
    const nomor = kertas.nomor.trim();
    const hari = tanggalWib(new Date());
    const g: { nomor?: string; tanggal?: string } = {};
    if (!nomor) g.nomor = "Isi nomor nota kertas";
    if (!kertas.tanggal) g.tanggal = "Isi tanggal nota kertas";
    else if (kertas.tanggal > hari) g.tanggal = "Tanggal nota kertas tidak boleh setelah hari ini";
    setGalatKertas(g);
    if (g.nomor || g.tanggal) return;
    if (k.metode === "campur") return setInfo("Nota kertas: pilih satu cara bayar (Tunai, Transfer atau Tempo)");
    if (k.metode === "tunai" && k.uangDiterima !== null && k.uangDiterima < h.total) return setInfo(PESAN_KODE.UANG_KURANG ?? "Uang kurang");
    if (k.metode === "transfer" && !k.referensi.trim()) return setInfo("Isi referensi transfer");
    const sidik = sidikNotaKertas(k, h, kertas);
    // the approval given for this very entry is reused (after a refusal that is not about it); any change asks anew
    if (setujuKertas && setujuKertas.sidik === sidik) return void kirimKertas(setujuKertas.id, sidik);
    setSetujuKertas(null);
    setDialog({ jenis: "nota_kertas", sidik, rincian: rincianNotaKertas(h, kertas),
      ket: `Nota kertas ${nomor}, tanggal ${tanggalTampil(kertas.tanggal)}: total ${rupiah(h.total)}` });
  };

  /** the warnings of a nota that was found are extra: a slow read of them does not hold up its print */
  const BATAS_PERINGATAN = 3_000;
  /** the pause before both stores are read once more, when one nota was found of a request that went to two */
  const JEDA_BACA_LAGI = 500;
  type JawabanTersimpan = Jawaban<{ nota?: NotaLengkap | NotaLengkap[]; nota_baru?: NotaLengkap; bagian?: DataKeranjang["bagian"] }>;
  /** `satuDariDua`: one nota of a request that went to two stores, and no stored answer to say whether there is another. */
  type Temuan = { notas: NotaLengkap[]; jawaban: JawabanTersimpan | undefined; satuDariDua: boolean };
  /** Looks for the notas of request key `kunci` in `tokos`: what was found (none = not saved) with the stored answer, or null when `lewat`. Throws without a connection. */
  const cariNota = async (kunci: string, tokos: readonly string[], lewat: () => boolean): Promise<Temuan | null> => {
    const bacaNotas = async (batas: number) => (await denganBatas(() => Promise.all(tokos.map((t) => adapter.notaByKunci(t, kunci))), batas)).flat();
    let notas = await bacaNotas(BATAS_BACA);
    if (lewat()) return null;
    tandaiKoneksi(false);                // the read worked: Simpan (same key) is offered again
    const jawabanTersimpan = async (batas: number) => (await denganBatas(() => Promise.all(tokos.map((t) => adapter.jawabanAksi(t, kunci))), batas)).flat()
      .map((x) => x.jawaban as JawabanTersimpan).find((x) => x?.ok && x.data);
    // [rev 3.54] the stored answer also holds its warnings (a tukang paid too much, stock below zero): without it the nota itself is enough
    const jawaban = notas.length ? await jawabanTersimpan(BATAS_PERINGATAN).catch(() => undefined) : await jawabanTersimpan(BATAS_BACA);
    if (lewat()) return null;
    // [rev 3.56] the stores are read one by one, so a save that commits in between is seen in one only: its stored answer names every nota
    const n = jawaban?.data?.nota ?? jawaban?.data?.nota_baru;
    const dijawab = !n ? [] : Array.isArray(n) ? n : [n];
    if (dijawab.length > notas.length) notas = dijawab;
    const satu = () => notas.length === 1 && tokos.length > 1 && !dijawab.length;
    for (let i = 0; i < 2 && satu(); i++) {
      await new Promise((r) => setTimeout(r, JEDA_BACA_LAGI));
      const lagi = await bacaNotas(BATAS_PERINGATAN).catch(() => []);
      if (lewat()) return null;
      if (lagi.length > notas.length) notas = lagi;
    }
    return { notas, jawaban, satuDariDua: satu() };
  };
  /**
   * [rev 3.56] What is said beside the notas `cariNota` found: they are not the cart on the screen (it was changed after an earlier send of its key,
   * which landed after all), so what was changed is not saved. A sale of an earlier page is held against its record (the cart as it was sent last).
   */
  const catatanUntuk = ({ notas, satuDariDua }: Temuan, dari: NotaRagu | null): string | null => {
    if (satuDariDua) return PESAN_SATU_DARI_DUA;   // the other nota may be in the books: nothing here says it is not saved
    const urut = [...notas].sort((a, b) => (a.toko_id < b.toko_id ? -1 : 1));
    // [rev 3.56] line by line too: an item swapped for another at the same price leaves store, total and number of lines as they were
    const baris = (b: readonly BarisKeranjang[]) => b.map((x) => ({ barang_id: x.barangId, satuan_jual_id: x.satuanJualId, qty: x.qty }));
    const kini = cartDuaToko ? bagian.map((p) => ({ toko: p.tokoId, total: p.h.total, baris: p.sub.baris, sub: p.sub, h: p.h })) : [{ toko: tokoCart ?? "", total: h.total, baris: k.baris, sub: k, h }];
    const kiriman = dari ? isiKiriman(dari) : null;
    const tanda = kiriman ? kiriman.map((x) => tandaBaris(x.toko, x.baris)) : kini.map((x) => tandaBaris(x.toko, baris(x.baris)));
    const totalSama = dari ? notas.reduce((a, n) => a + n.total, 0) === dari.total : kini.every((x) => notas.some((n) => n.toko_id === x.toko && n.total === x.total));
    const sama = totalSama && notas.length === tanda.length && tanda.every((t) => notas.some((n) => tandaNota(n) === t));
    if (!sama) return pesanSebelumDiubah(urut);
    // [rev 3.56] and how it was paid, and by whom. Not the payment of a Koreksi: its nota carries the money of the old one, the request only the difference.
    // The cart's customer is one for both stores (his terms in the other one may be under way); its payments are those its request would carry.
    const tanpaBayar = dari ? dari.aksi === "koreksi_nota" : koreksi !== null;
    const bayar = kiriman ? kiriman.map((x) => tandaBayar(x.toko, x.pelangganId, tanpaBayar ? [] : x.bayar))
      : kini.map((x) => tandaBayar(x.toko, k.pelanggan?.pelangganId, tanpaBayar ? [] : muatanNota(x.sub, x.h, { mintaCetak: false, perangkat }).pembayaran));
    const bayarSama = bayar.every((t) => notas.some((n) => tandaBayar(n.toko_id, n.pelanggan_id, tanpaBayar ? [] : n.pembayaran.filter((p) => p.jenis === "pada_nota")) === t));
    return bayarSama ? null : pesanBayarDiubah(urut);
  };
  /** The notas `cariNota` found, finished as after their own answer. */
  const selesaiDitemukan = (t: Temuan, dari: NotaRagu | null = null) => {
    const catatan = catatanUntuk(t, dari);
    if (t.notas.length > 1) selesaiDua(t.notas, peringatanDua(t.jawaban?.data?.bagian ?? []), dari);
    else selesai(t.notas[0]!, t.jawaban?.peringatan ?? [], dari, catatan);
    setCatatanTemuan(catatan);
  };
  const periksaNota = async () => {
    if (!anggotaCart || sedangPeriksa.current || sedangKirim.current) return;   // [rev 3.56] a send under way is not in the books yet: "not found" would say nothing
    // once the cart is another one, what is read here is an old cart's
    const kunciPeriksa = k.kunci;
    const lewat = () => kTerbaru.current.kunci !== kunciPeriksa;
    sedangPeriksa.current = true;
    // [rev 3.56] offered on a free cart too: it is locked while the books are read, so nothing typed meanwhile goes with the nota that is found
    setPeriksa(true);
    // a two-store save of this key may have landed in both stores (even if the cart was edited since): both are read
    const tokos = [...new Set([...periksaToko, ...(cartDuaToko ? tokoUrut : [anggotaCart.toko.id])])].sort();
    try {
      const hasil = await cariNota(kunciPeriksa, tokos, lewat);
      if (!hasil || !masihMasuk()) return;   // [rev 3.56] (another user by now, or nobody: the record stays for the cashier's next sign-in)
      if (hasil.notas.length) {
        hapusRagu(uid, kunciPeriksa);
        return selesaiDitemukan(hasil);
      }
      // [rev 3.56] not there now, but the request may still land: the cart is free again, the record and the stores it went to stay
      setPeriksa(false);
      setRaguSendiri(raguKunci(uid, kunciPeriksa) ? kunciPeriksa : null);   // [rev 3.56] Periksa stays on offer while the record is there
      if (tolak?.kode === "KUNCI_SUDAH_DIPAKAI") {
        // the key holds another save that this store's read does not show: saving again on it can only be refused.
        // The paper lock goes, so the cashier can start over (Kosongkan gives a new key) after looking in Riwayat.
        if (terkirimKertas) { setHargaKertas(terkirimKertas.hargaLama); setTerkirimKertas(null); }
        return setInfo("Nota ini tidak ditemukan, tetapi kuncinya sudah dipakai. Periksa Riwayat (juga toko lain). Bila nota belum ada, tekan Kosongkan dan masukkan lagi.");
      }
      // [rev 3.56] released in another tab, where the sale may have been entered again by now: Proses here could save it a second time
      if (pernahTercatat.current.has(kunciPeriksa) && !raguKunci(uid, kunciPeriksa)) return setInfo("Catatan nota ini sudah dilepas di tab lain. Lihat Riwayat sebelum menekan Proses lagi.");
      setInfo("Nota belum tersimpan. Tekan Proses lagi (kunci yang sama).");
    } catch {
      if (lewat()) return;
      if (!periksa) setPeriksa(false);   // [rev 3.56] (as it was before this press)
      tandaiKoneksi(true);
      setInfo("Tidak ada koneksi");
    } finally { sedangPeriksa.current = false; }
  };

  /**
   * [rev 3.56] The sale an earlier page left in doubt (`pulih`), under its own key and stores. Periksa: found = finished and printed as after its
   * answer; not there = the block stays until the cashier says what to do (send it again, or enter it anew); no connection = nothing changes.
   * Not there while another page may still be sending it (`sampai` in the record, as it was before the read or is now) says nothing yet: he waits.
   */
  const periksaPulih = async () => {
    if (!pulih || sibuk || sedangPeriksa.current || sedangKirim.current) return;
    sedangPeriksa.current = true;
    pulihKu.current = true;
    setInfo(null);
    const dikirim = () => sedangDikirim(raguKunci(uid, pulih.kunci));
    const tadiDikirim = dikirim();
    try {
      const hasil = await cariNota(pulih.kunci, pulih.tokos, () => false);
      if (!masihMasuk()) return;
      if (hasil?.notas.length) {
        hapusRagu(uid, pulih.kunci);
        return selesaiDitemukan(hasil, pulih);
      }
      if (tadiDikirim || dikirim()) { setPulihKosong(null); return setInfo(PESAN_MASIH_DIKIRIM); }
      setPulihKosong(pulih.kunci);
    } catch {
      tandaiKoneksi(true);
      setInfo("Tidak ada koneksi");
    } finally { sedangPeriksa.current = false; pulihKu.current = false; }
  };
  /** Sends it again exactly as it was sent (same key, store and payload): a replay when it had landed, so never a second nota. */
  const kirimPulih = async () => {
    if (!pulih || sibuk || sedangPeriksa.current || sedangKirim.current) return;
    pulihKu.current = true;
    setInfo(null);
    setTolak(null);
    setSibuk(true);
    const hsl = await kirimTercatat<{ nota?: NotaLengkap | NotaLengkap[]; nota_baru?: NotaLengkap; bagian?: DataKeranjang["bagian"] }>(pulih);
    setSibuk(false);
    pulihKu.current = false;
    if (hsl.jenis !== "jawaban") return setPulihKosong(null);   // in doubt again
    const j = hsl.jawaban;
    const n = j.data?.nota ?? j.data?.nota_baru;
    if (j.ok && n) return selesaiDitemukan({ notas: Array.isArray(n) ? n : [n], jawaban: j, satuDariDua: false }, pulih);
    // (its line number is not one of the cart on the screen; a list there is what pesanKertasKurang names)
    setTolak(typeof j.rincian?.baris === "number" ? { ...j, rincian: { ...j.rincian, baris: undefined } } : j);
    if (j.kode === "KUNCI_SUDAH_DIPAKAI") { setPulihKosong(null); setInfo(PESAN_SUDAH_LEBIH_DULU); }   // [rev 3.56] it is in the books: only Periksa is left
    else if (!(j.rincian as { lokal?: unknown } | null)?.lokal) {
      // [rev 3.56] a refused Koreksi leaves the old nota as it is: entered again as a sale it would be in the books twice
      setInfo(pulih.aksi === "koreksi_nota" ? "Koreksi tadi ditolak, jadi belum tersimpan. Nota lama tetap berlaku. Ulangi koreksinya dari Riwayat."
        : "Nota tadi ditolak, jadi belum tersimpan. Masukkan lagi penjualannya.");
    }
  };
  /** Not in the books (Periksa has just read them) and the cashier enters it again, or the buyer is gone. */
  const lepasPulih = () => {
    if (!pulih || sibuk || sedangPeriksa.current || sedangKirim.current || pulihKosong !== pulih.kunci) return;
    // [rev 3.56] another page began to send it again since Periksa read the books: that try may land, so nothing is released yet
    if (sedangDikirim(raguKunci(uid, pulih.kunci))) { setPulihKosong(null); return setInfo(PESAN_MASIH_DIKIRIM); }
    pulihKu.current = true;
    hapusRagu(uid, pulih.kunci);
    pulihKu.current = false;
    setInfo(null);
    setTolak(null);
  };

  const tahan = () => {
    if (tahanRagu) { if (!sibuk && !putus) void kirimTahan(tahanRagu); return; }
    if (!anggotaCart || !k.baris.length || kertas || cartDuaToko || sibuk || periksa || pulih || raguSendiri === k.kunci || belumBisaTahan) return;   // never while a save's key is in doubt [rev 3.56] (also after "not found")
    const awal = (k.pelanggan?.nama ?? k.proyek?.nama ?? k.komisiUntuk?.nama ?? "").slice(0, 40);
    riwayatNama.current = [{ t: Date.now(), teks: awal }];
    setNamaTahan({ teks: awal, dari: document.activeElement instanceof HTMLElement ? document.activeElement : null });
  };
  /** Gives the focus back to where a dialog was opened from. A browser keeps a node that is still `inert` from taking focus, and the
   *  dialog's cleanup (which lifts that) may run a moment after the close: so it tries again on the next frames until the focus has landed. */
  const fokusKembali = (dari: HTMLElement, gantinya?: () => HTMLElement | null) => {
    let lagi = 10;
    const coba = () => {
      // the row may have been drawn again meanwhile: then its new button is where the focus belongs
      const el = dari.isConnected ? dari : gantinya?.() ?? null;
      if (!el) return;
      // the cashier is already somewhere else (clicked a quantity cell, the search box): the focus is theirs, it is not pulled back
      const kini = document.activeElement;
      if (kini instanceof HTMLElement && kini !== document.body && kini !== el && kini.isConnected) return;
      el.focus();
      if (document.activeElement !== el && lagi-- > 0) requestAnimationFrame(coba);
    };
    setTimeout(coba, 0);
  };
  /** Closes the name dialog (a cancel, as a cancelled prompt was) and puts the focus back. */
  const tutupNamaTahan = () => {
    const dari = namaTahan?.dari;
    setNamaTahan(null);
    if (dari) fokusKembali(dari, () => document.querySelector<HTMLElement>("[data-tahan]"));
  };
  /** The name is given: an empty name holds nothing, as the prompt's empty answer did; a scan's burst before Enter is no name. */
  const pakaiNamaTahan = async () => {
    if (!namaTahan) return;
    const akhir = Date.now();
    const lama = teksSebelumPindaian(riwayatNama.current, akhir);
    if (lama) {
      setNamaTahan({ ...namaTahan, teks: lama.teks, info: "Terbaca seperti pindaian barcode. Nota tidak ditahan." });
      riwayatNama.current = [{ t: akhir - 301, teks: lama.teks }];
      return;
    }
    const nama = namaTahan.teks.trim();
    tutupNamaTahan();
    if (!nama) return;
    if (!anggotaCart || !k.baris.length || kertas || cartDuaToko || sibuk || periksa || pulih || raguSendiri === k.kunci || belumBisaTahan) return;
    const m = { ...muatanNota(k, h, { mintaCetak: false, perangkat, komisi: komisiTunggal }) } as Record<string, unknown>;
    delete m.versi;
    // [rev 3.54] (finding 14) names for the list of held carts only; Lanjutkan reads the project and the tukang by id
    m.tampil = { proyek: k.proyek?.nama ?? null, tukang: k.komisiUntuk?.nama ?? null };
    void kirimTahan({ kunci: kunciBaru(), toko: anggotaCart.toko.id, muatan: { versi: 1, nama_tahan: nama.slice(0, 40), keranjang: m }, nama });
  };
  /** Sends one Tahan. [rev 3.56] (6.3 rule 1) Its key and payload are kept until a definite answer: the next press repeats this very request. */
  const kirimTahan = async (t: KirimTahan) => {
    setInfo(null);
    setTolak(null);
    setSibuk(true);
    const hsl = await kirim("tahan_nota", t.toko, t.kunci, t.muatan);
    setSibuk(false);
    if (hsl.jenis !== "jawaban") {
      if (hsl.jenis === "masuk_ulang") setInfo("Masuk ulang");
      return setTahanRagu(t);
    }
    setTahanRagu(null);
    if (!hsl.jawaban.ok) return setTolak(hsl.jawaban);
    bersih();
    setInfo(`Nota ditahan: ${t.nama}`);
    void ditahan.muat();
  };

  /** F8 / the Ditahan button: only where resuming a held cart makes sense (not in a Koreksi, a paper nota or while a save is on its way). */
  const bisaDitahan = !!tokoDitahan && !koreksi && !kertas && !sibuk && !pulih && !tahanRagu;
  const bukaDitahan = () => {
    if (!bisaDitahan || ditahanBuka) return;
    setDitahanBuka({ dari: document.activeElement instanceof HTMLElement ? document.activeElement : null });
    void ditahan.muat();
  };
  const tutupDitahan = () => {
    const dari = ditahanBuka?.dari;
    setDitahanBuka(null);
    if (dari) fokusKembali(dari, () => document.querySelector<HTMLElement>("[data-ditahan]"));
  };

  const barisBerubah = (b: BarisKeranjang): boolean => { const id = satuanHarga(b); return id !== null && berubah.has(id); };
  const hargaBerubahTampil = hargaBaru && k.baris.some(barisBerubah);
  // A message that appears or changes (after Simpan or F9, from this screen or from the server) is brought into view inside the panel.
  useEffect(() => {
    kotakPesan.current?.scrollIntoView?.({ block: "nearest" });
  }, [info, catatanTemuan, hargaBerubahTampil, tolak, tersimpan, bisaPeriksa, pulih, tahanRagu, kertasTakPasti, ketSetuju, tekanSimpan, kasirPenuh]);

  /** Closes the manual-price dialog and puts the focus back where it was. */
  const tutupHargaManual = () => {
    const dari = hargaManual?.dari;
    const baris = hargaManual?.i ?? 0;
    setHargaManual(null);
    if (dari) fokusKembali(dari, () => document.querySelectorAll<HTMLElement>('button[title="Harga manual"]')[baris] ?? null);
  };
  /** Takes the typed price as the prompt did: empty is a cancel, never a price of 0; a bad or too large number says HARGA_TIDAK_VALID. */
  const pakaiHargaManual = () => {
    if (!hargaManual) return;
    const { i, id, teks } = hargaManual;
    // a barcode scanner types into the focused box and ends with Enter (data/pindaian.ts)
    const akhir = Date.now();
    const lama = teksSebelumPindaian(riwayatKetik.current, akhir);
    if (lama) {
      setHargaManual({ ...hargaManual, teks: lama.teks, info: "Terbaca seperti pindaian barcode. Harga tidak diubah." });
      riwayatKetik.current = [{ t: akhir - 301, teks: lama.teks }];
      return;
    }
    // [rev 3.56] read as every money box reads (uangMasukan): "50.5" and "125000.00" are no price; text without a digit ("Rp") is none either
    const n = teks.trim() === "" ? null : /\d/.test(teks) ? (uangMasukan(teks) ?? NaN) : NaN;
    tutupHargaManual();
    if (n !== null && !(Number.isSafeInteger(n) && n >= 0 && n <= HARGA_MANUAL_MAKS)) setInfo(PESAN_KODE.HARGA_TIDAK_VALID ?? "Harga tidak valid");
    else if (n !== null) // only the line it was opened for: a cart that changed meanwhile never takes the price
      ubahK((x) => ({ ...x, baris: x.baris.map((y, j) => (j === i && y.barangId === id.barangId && y.satuanJualId === id.satuanJualId && y.tokoId === id.tokoId ? ketikHarga(y, n) : y)) }));
  };

  simpanRef.current = simpan;   // the newest save (the one that sees the cart after a quantity cell was just taken)
  /** Set by a press on Simpan that only took a typed quantity (or found it not a quantity): the click of that same press does not save */
  const tahanKlik = useRef(false);
  /** The last click on Simpan was held back: the second click of a double-click (a habit) is held with it */
  const klikDitahan = useRef(false);
  /** The quantities of the cart as last drawn, and as they were at the press on Simpan (null: no press yet) */
  const sidikQty = useRef("");
  sidikQty.current = k.baris.map((b) => b.qty).join("|");
  const sidikTekan = useRef<string | null>(null);
  const PESAN_UBAH_KLIK = "Jumlah diubah. Periksa total, lalu tekan Proses lagi.";
  /**
   * The press on Simpan comes before the quantity cell loses focus: the cell is taken here by the rule of F9 (a number that is not
   * a quantity is said, not quietly put back; a changed quantity shows its total first), so a click never records what was not on screen.
   * A cell this press cannot take (an IME still composing: the blur takes it) is caught at the click, by the quantities having changed since the press.
   */
  const tekanTombolSimpan = () => {
    pesanBagiAkhir.current = null;
    tahanKlik.current = false;
    sidikTekan.current = null;
    if (!bisaSimpan) return;   // the button is off: no click follows, so nothing is said about a next press
    const sel = qtySedangDiisi.current;
    if (sel && !sel.menyusun()) {
      let hasil = "sama" as "salah" | "sama" | "ubah";
      flushSync(() => { hasil = sel.komit(); });
      if (hasil !== "sama") {
        tahanKlik.current = true;
        // the blur that follows puts the old quantity back in the cell: the words say so
        setInfo(hasil === "salah" ? "Jumlah barang tidak valid; jumlah lama dikembalikan. Periksa, lalu tekan Proses lagi." : dengan(pesanBagiAkhir.current, PESAN_UBAH_KLIK));
      }
    }
    sidikTekan.current = sidikQty.current;
  };
  /** The click on Simpan: saves unless this press (or the first click of this double-click) only took a quantity */
  const klikSimpan = (e: React.MouseEvent) => {
    // `detail` 0 = Enter or Space on the button: no press came before it, so no mark of an earlier press counts
    const papan = e.detail === 0;
    const berubah = !papan && sidikTekan.current !== null && sidikTekan.current !== sidikQty.current;
    const catatBagi = pesanBagiAkhir.current;
    pesanBagiAkhir.current = null;
    const tahan = !papan && (tahanKlik.current || berubah || (e.detail > 1 && klikDitahan.current));
    tahanKlik.current = false;
    sidikTekan.current = null;
    klikDitahan.current = tahan;
    if (berubah) setInfo(dengan(catatBagi, PESAN_UBAH_KLIK));
    if (!tahan) void simpan();
  };
  // F9 saves, F4 goes to "Uang diterima" (keyboard only, 8.5.5); Escape returns to the search box.
  useEffect(() => {
    if (!aktif) return;   // hidden under another page: no key of the till may act there
    const f = (e: KeyboardEvent) => {
      if (dialog || hargaManual || namaTahan || ditahanBuka || dialogProyek) return;
      // Ctrl, Alt or Meta with F4 / F9 keep their system meaning (Alt+F4 closes the window)
      const sistem = e.ctrlKey || e.altKey || e.metaKey;
      if (e.key === "F9" && !sistem) {
        e.preventDefault();
        // an IME is still composing (this key may be its own): the cashier ends the composition first
        if (e.isComposing || e.keyCode === 229 || qtySedangDiisi.current?.menyusun()) return;
        // the cell the cashier is typing in is taken first (it commits only when left)
        const sel = qtySedangDiisi.current;
        if (sel) {
          let hasil = "sama" as "salah" | "sama" | "ubah";
          pesanBagiAkhir.current = null;
          flushSync(() => { hasil = sel.komit(); });
          if (hasil === "salah") { setInfo("Jumlah barang tidak valid."); return; }
          // the quantity changed: the cashier sees the new total before the nota is recorded; the next F9 saves (a split's own note first)
          if (hasil === "ubah") { setInfo(dengan(pesanBagiAkhir.current, "Jumlah diubah. Periksa total, lalu tekan F9 lagi.")); return; }
        }
        // never where the Simpan button is off
        const sebab = gerbangF9.current();
        if (sebab) { setInfo(sebab); return; }
        void simpanRef.current();
      }
      else if (e.key === "F4" && !sistem) {
        // F4: the "Uang diterima" box, only where the screen shows it (cash payment) and it can be typed in; brought into view too
        const kotak = document.getElementById("diterima");
        if (kotak instanceof HTMLInputElement && !kotak.disabled) {
          e.preventDefault();
          kotak.focus();
          kotak.select();
          kotak.scrollIntoView?.({ block: "center" });
        }
      }
      else if (e.key === "F8" && !sistem) {
        e.preventDefault();
        bukaDitahan();
      }
      else if (e.key === "Escape" && !(e.target instanceof HTMLInputElement && e.target.getAttribute("aria-label") === "Cari barang")) cariRef.current?.fokus();
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  });

  // The entry is locked from the moment a send starts until its outcome is settled (sent, in doubt, or a paper send's key held):
  // what is resent and what Periksa looks for is what the screen shows. Simpan, Periksa and the messages are outside the fieldsets.
  // [rev 3.56] A sale left in doubt by an earlier page locks it too: nothing is sold before it is settled.
  // [rev 3.56] So does a Tahan in doubt: what the next Tahan sends again is what the screen shows.
  const kunciIsi = kertasTakPasti || sibuk || periksa || pulih !== null || tahanRagu !== null;
  // The lock disables the field the cashier was typing in (the browser then drops the focus). When the lock lifts, the focus goes
  // back to that field, so a refusal such as UANG_KURANG can be corrected from the keyboard.
  // After a save (a new cart) it goes to the search box instead, as before the lock existed.
  const fokusAkhir = useRef<HTMLElement | null>(null);
  kunciIsiRef.current = kunciIsi;
  useEffect(() => {
    if (kunciIsi || !aktif) return;
    if (mauFokusCari.current) { mauFokusCari.current = false; cariRef.current?.fokus(); return; }
    const el = fokusAkhir.current;
    const kini = document.activeElement;
    if (el && el.isConnected && (kini === null || kini === document.body || kini === el)) el.focus();
  }, [kunciIsi, aktif]);
  // (every hook is above this line: nothing below the early return may be a hook)
  if (!tokoJual.length) {
    return <PesanInfo warna="kuning">Belum ada toko yang mulai berjualan untuk akun ini.</PesanInfo>;
  }

  const disetujui = (id: string) => {
    const d = dialog!;
    if (d.jenis === "koreksi") {
      setDialog(null);
      void kirimKoreksi(id, d.sidik, d.kembali, d.metode, d.selisih);
      return;
    }
    if (d.jenis === "nota_kertas") {
      setDialog(null);
      // [rev 3.13 review] the approval is for what the approver saw: a cart that changed while it waited is not sent on it
      if (!kertas || sidikNotaKertas(k, h, kertas) !== d.sidik) {
        setSetujuKertas(null);
        setInfo("Isi nota berubah saat menunggu persetujuan. Minta persetujuan lagi.");
        return;
      }
      void kirimKertas(id, d.sidik);
      return;
    }
    if ((d.jenis === "diskon" || d.jenis === "ongkir") && d.tokoId) {
      // a two-store cart: the approval was asked in that store and belongs to that store's nota alone
      ubahBagian(d.tokoId, d.jenis === "diskon" ? { persetujuanDiskonId: id } : { persetujuanOngkirId: id });
    } else if (d.jenis === "diskon") ubahK((x) => ({ ...x, persetujuanDiskonId: id }));
    else if (d.jenis === "ongkir") ubahK((x) => ({ ...x, persetujuanOngkirId: id }));
    else if (d.jenis === "tingkat_murah") ubahK((x) => ({ ...x, persetujuanTingkatId: id }));
    else if (d.jenis === "tempo_lewat" && d.tokoId) {
      const t = d.tokoId;
      ubahK((x) => ({ ...x, bayarToko: { ...x.bayarToko, [t]: { ...bayarBagian(x, t), persetujuanTempoId: id } } }));
    } else if (d.jenis === "tempo_lewat") ubahK((x) => ({ ...x, persetujuanTempoId: id }));
    setDialog(null);
    cariRef.current?.fokus();
  };

  /** [rev 3.52] Closes a picker of the project or the recipient; the focus goes back to the search box (the effect on `dialogProyek`). */
  const tutupProyek = () => setDialogProyek(null);
  /** A project chosen (or none): its tukang becomes the recipient (the only one a project's commission may go to). Both pickers fill only the
   *  cart they were opened for (`kunci`): a late answer never reaches another one (finding 43). */
  const pilihProyek = (p: ProyekKeranjang | null) => {
    ubahK((x) => (x.kunci !== k.kunci ? x : {
      ...x, proyek: p,
      komisiUntuk: p && x.komisiUntuk?.id !== p.tukangId ? { id: p.tukangId, nama: p.tukangNama, tingkat: {} } : x.komisiUntuk,
    }));
    if (p) setDilepas(null);
    tutupProyek();
  };
  const pilihPenerima = (p: TukangDipilih) => {
    const sifat = p.identitasLengkap === undefined || p.orangBadan === undefined ? {} : sifatPenerima({ identitasLengkap: p.identitasLengkap, orangBadan: p.orangBadan });
    ubahK((x) => (x.kunci !== k.kunci ? x : { ...x, komisiUntuk: x.komisiUntuk?.id === p.pelangganId ? x.komisiUntuk
      : { id: p.pelangganId, nama: p.nama, tingkat: p.tokoId ? { [p.tokoId]: p.tingkatHarga ?? null } : {}, ...sifat } }));
    setDilepas(null);
    tutupProyek();
  };

  const masihPerlu = perlu && (perlu.diskon || perlu.ongkir || perlu.tingkat || (perlu.tempo && perlu.tempo !== "TEMPO_PERLU_PELANGGAN"));
  // [rev 3.17] (decision 287) "Tunai + Transfer": a single-store sale of a store that allows it (not a Koreksi or a paper nota);
  // still shown, switched off, while chosen where it is not allowed, so the cashier sees why Simpan refuses it
  const campurBoleh = !!anggotaCart?.toko.bayarCampurBoleh && !!anggotaCart.toko.transferAktif && !koreksi && !kertas;
  const sisaTransfer = k.metode === "campur" && k.tunaiCampur !== null ? h.total - k.tunaiCampur : null;
  const galatTunaiCampur = k.metode === "campur" && k.tunaiCampur !== null ? galatCampur(k.tunaiCampur, h.total) : null;
  const bisaSimpan = !!k.baris.length && !sibuk && !putus && !pulih && !tahanRagu && (kertasTakPasti || (!masihPerlu && perlu?.tempo !== "TEMPO_PERLU_PELANGGAN"));
  gerbangF9.current = () => {
    if (bisaSimpan || !k.baris.length || sibuk) return null;   // (no lines or a send under way: simpan() itself does nothing)
    if (putus) return "Tidak ada koneksi";
    if (tahanRagu || pulih) return null;   // (its text is on the screen; simpan() sends nothing)
    if (perlu?.diskon) return "Diskon melewati batas bebas: minta persetujuannya di kotak diskon";
    if (perlu?.ongkir) return "Ongkos kirim melewati batas bebas: minta persetujuannya di kotak ongkos kirim";
    if (perlu?.tingkat) return "Tingkat harga lebih murah dari tingkat pelanggan perlu persetujuan: minta persetujuannya di Tingkat harga";
    if (perlu?.tempo === "TEMPO_PERLU_PELANGGAN") return PESAN_KODE.TEMPO_PERLU_PELANGGAN ?? "Tempo perlu pelanggan";
    if (perlu?.tempo) return "Tempo perlu persetujuan: minta persetujuannya di pembayaran";
    return null;
  };
  // [rev 3.13] while a paper nota is being sent or its outcome is unknown, its number, date and the mode itself are locked
  const kunciKertas = sibuk || periksa;
  const kunciBatal = kunciKertas || kertasTakPasti || pulih !== null || tahanRagu !== null;
  const catatanTunggu = tahanRagu ? PESAN_TAHAN_RAGU : CATATAN_TUNGGU;
  const hariIni = tanggalWib(new Date());
  const rinciTolak = (tolak?.rincian ?? {}) as Record<string, unknown>;
  /** [rev 3.56] (8.5.2) the cart line a refusal is about: `baris` counts from 1 within its nota, so a two-store refusal's `toko_id` says in which part */
  const barisTolak = (() => {
    const n = rinciTolak.baris;
    if (typeof n !== "number") return null;
    const t = typeof rinciTolak.toko_id === "string" ? rinciTolak.toko_id.toLowerCase() : null;
    const i = cartDuaToko ? bagian.find((p) => p.tokoId === t)?.idx[n - 1] : n - 1;
    return i !== undefined && k.baris[i] ? i : null;
  })();
  const namaBarisTolak = barisTolak === null ? null : (katalog.barang(k.baris[barisTolak]!.barangId)?.nama ?? satuanDari(k.baris[barisTolak]!.satuanJualId)?.nama ?? "?");
  const sidikKini = kertas ? sidikNotaKertas(k, h, kertas) : null;
  /** [rev 3.54] (decision 410) while no amount is shown, a refusal about the commission is said without the word, its code or the figure */
  const tolakTertutup = tolak && !lihatKomisi ? pesanTanpaKomisi(tolak.kode) : null;
  const bolehProyek = !!anggotaCart && ["kasir", "kasir_senior", "pemilik"].includes(anggotaCart.peran);

  return (
    <div onFocusCapture={(e) => { fokusAkhir.current = e.target as HTMLElement; }}
      className="grid grid-cols-1 gap-3 lg:h-[calc(100dvh-1.5rem)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:grid-rows-[minmax(0,1fr)]">
      <div inert={hargaManual !== null || namaTahan !== null || ditahanBuka !== null} className="flex min-h-0 flex-col gap-2">
        <KabarTukangKasir aktif={aktif} selesai={() => cariRef.current?.fokus()} />
        {memuat ? <PesanInfo>Memuat katalog…</PesanInfo> : null}
        {galatKatalog ? <PesanInfo warna="kuning">{galatKatalog}</PesanInfo> : null}
        {/* [rev 3.13 review] a paper send of unknown outcome: the entry is in doubt, nothing is added to it */}
        <fieldset disabled={kunciIsi} className="contents">
          <CariBarang ref={cariRef} uid={uid} tingkat={(t) => tingkatDari(k, t)} tokoDicari={koreksi ? [koreksi.nota.toko_id] : tokoIds} tokoBadge={badge} onPilih={pilih} riwayat={riwayat} ubahRiwayat={setRiwayat} kembaran={kembaranAktif} />
        </fieldset>
        <div><Tombol varian="kedua" className="text-xs" onClick={() => segarkan(true)}>Muat ulang katalog</Tombol></div>
      </div>

      <section aria-label="Keranjang" inert={hargaManual !== null || namaTahan !== null || ditahanBuka !== null} className="kasir-panel flex min-h-0 flex-col gap-2 rounded border border-slate-200 bg-white p-3 lg:scroll-pb-32 lg:overflow-y-auto">
        {koreksi ? (
          <div role="region" aria-label="Koreksi nota" className="flex flex-col gap-1 rounded border border-amber-400 bg-amber-50 p-2 text-sm">
            <div className="flex items-center gap-2">
              <b>Koreksi nota {koreksi.nota.nomor}</b>
              <span className="text-slate-600">total lama {rupiah(koreksi.nota.total)} · sudah dibayar {rupiah(koreksi.dibayar)}</span>
              <Tombol varian="kedua" className="ml-auto px-2 py-1" disabled={kunciBatal} title={kunciBatal ? CATATAN_TUNGGU : undefined} onClick={bersih}>Batal koreksi</Tombol>
            </div>
            <label>Alasan koreksi <input aria-label="Alasan koreksi" maxLength={200} className="w-full rounded border border-slate-300 px-2 py-1"
              value={alasanKoreksi} onChange={(e) => setAlasanKoreksi(e.target.value)} /></label>
          </div>
        ) : null}
        {kertas ? (
          <div role="region" aria-label="Mode nota kertas" className="flex flex-col gap-1 rounded border-2 border-yellow-600 bg-yellow-300 p-2 text-sm text-yellow-950">
            <div className="flex items-center gap-2">
              <b>Mode nota kertas: memasukkan penjualan yang ditulis di nota kertas</b>
              <Tombol varian="kedua" className="ml-auto px-2 py-1" disabled={kunciBatal} onClick={matikanKertas}>Batal nota kertas</Tombol>
            </div>
            <div className="flex flex-wrap items-start gap-3">
              <label className="flex flex-col">Nomor nota kertas
                <input aria-label="Nomor nota kertas" maxLength={40} disabled={kunciKertas || kertasTakPasti} className="rounded border border-yellow-700 bg-white px-2 py-1"
                  value={kertas.nomor} onChange={(e) => { setKertas({ ...kertas, nomor: e.target.value }); setGalatKertas((g) => ({ ...g, nomor: undefined })); setTolak(null); }} />
                {galatKertas.nomor ? <span className="max-w-xs text-xs font-semibold text-red-800" data-testid="galat-nomor-kertas">{galatKertas.nomor}</span> : null}
              </label>
              <label className="flex flex-col">Tanggal nota kertas
                <input aria-label="Tanggal nota kertas" type="date" max={hariIni} disabled={kunciKertas || kertasTakPasti} className="rounded border border-yellow-700 bg-white px-2 py-1"
                  value={kertas.tanggal} onChange={(e) => { setKertas({ ...kertas, tanggal: e.target.value }); setGalatKertas((g) => ({ ...g, tanggal: undefined })); setTolak(null); }} />
                {galatKertas.tanggal ? <span className="text-xs font-semibold text-red-800" data-testid="galat-tanggal-kertas">{galatKertas.tanggal}</span> : null}
              </label>
              {setujuKertas && setujuKertas.sidik === sidikKini ? <span className="self-end text-xs font-semibold text-green-900" data-testid="kertas-disetujui">Nota kertas disetujui</span> : null}
            </div>
            <div className="text-xs">Nota kertas selalu perlu persetujuan, tidak dicetak, dan tidak bisa ditahan. Setelah tersimpan, mode ini mati.</div>
          </div>
        ) : null}
        <fieldset disabled={kunciIsi} className="contents">
        {anggotaCart ? <PilihPelanggan toko={anggotaCart.toko.id} pelanggan={k.pelanggan} ubah={(p) => {
          // [rev 3.7] every cart approval names the customer it was asked for: another customer needs new ones
          lepasMuatPelanggan();
          setCobaPelLain((c) => c + 1);   // picking the customer again also reads the other store's terms again
          ubahK((x) => gantiPelanggan(x, p));
        }} kanan={bolehProyek ? <TombolProyekTukang proyek={k.proyek} penerima={k.komisiUntuk} buka={setDialogProyek} mati={muatKomisi !== null} /> : null} /> : null}
        {cartDuaToko && k.pelanggan && tokoLain && pelLain?.status === "gagal" ? (
          <PesanInfo warna="kuning">Pelanggan {k.pelanggan.nama} tidak bisa dimuat untuk {namaToko(tokoLain)}. Tekan Proses untuk mencoba lagi, atau pilih pelanggan lagi.</PesanInfo>
        ) : null}
        {muatPelanggan ? <PesanInfo warna={muatPelanggan.status === "gagal" ? "kuning" : "biru"}>
          {muatPelanggan.status === "memuat" ? `Memuat pelanggan${muatPelanggan.nama ? ` ${muatPelanggan.nama}` : ""}…`
            : `Pelanggan${muatPelanggan.nama ? ` ${muatPelanggan.nama}` : ""} tidak bisa dimuat; pilih pelanggan lagi atau batal`}</PesanInfo> : null}
        {muatKomisi?.status === "memuat" ? <PesanInfo>{PESAN_MUAT_KOMISI}</PesanInfo> : null}
        {muatKomisi?.status === "gagal" ? (
          <div className="flex flex-wrap items-center gap-2 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900" data-testid="muat-komisi-gagal">
            <span role="status">Proyek atau tukang dari nota tadi tidak bisa dimuat.</span>
            <Tombol varian="kedua" className="px-2 py-1" onClick={() => { setInfo(null); muatProyekKomisi(muatKomisi.toko, muatKomisi.proyekId, muatKomisi.penerimaId); cariRef.current?.fokus(); }}>Coba lagi</Tombol>
            <Tombol varian="kedua" className="px-2 py-1" onClick={() => { setInfo(null); setMuatKomisi(null); cariRef.current?.fokus(); }}>Tanpa proyek dan tukang</Tombol>
          </div>
        ) : null}
        {tukangDilepas ? (
          <div className="flex flex-wrap items-center gap-2 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900" data-testid="tukang-dilepas">
            <span role="status">{`Tukang ${tukangDilepas} dilepas dari nota ini. ${k.proyek ? "Ganti proyeknya" : "Pilih tukang"}, atau tekan Tanpa tukang.`}</span>
            <Tombol varian="kedua" className="px-2 py-1" onClick={() => setDialogProyek(k.proyek ? "proyek" : "penerima")}>{k.proyek ? "Pilih proyek" : "Pilih tukang"}</Tombol>
            <Tombol varian="kedua" className="px-2 py-1" onClick={() => { setInfo(null); setTolak(null); setDilepas(null); cariRef.current?.fokus(); }}>Tanpa tukang</Tombol>
          </div>
        ) : null}
        {bolehProyek ? (
          <BarisProyekKomisi proyek={k.proyek} penerima={k.komisiUntuk} hasil={hasilKomisi} menghitung={komisiMemuat} namaToko={namaToko} buka={setDialogProyek}
            tanpaTukang={() => { ubahK((x) => ({ ...x, komisiUntuk: null })); cariRef.current?.fokus(); }}
            // the focus goes back to the item search: on this button the Enter of the next barcode would show the amount again, before the buyer
            lihat={lihatKomisi && !terkunci} ubahLihat={(ya) => { setLihatKomisi(ya); cariRef.current?.fokus(); }}
            tanpaIdentitas={tanpaIdentitas} isiIdentitas={() => setDialogProyek("identitas")} />
        ) : null}
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label>Tingkat harga{" "}
            <select aria-label="Tingkat harga" className="rounded border border-slate-300 px-1" value={k.tingkat ?? ""}
              onChange={(e) => ubahK((x) => ({ ...x, tingkat: (e.target.value || null) as TingkatHarga | null, persetujuanTingkatId: null }))}>
              <option value="">Sendiri ({tingkatSendiri(k)})</option>
              <option value="standar">Standar</option>
              <option value="tukang">Tukang</option>
              <option value="langganan">Langganan</option>
            </select>
          </label>
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={k.jenisNota === "faktur_pajak"} disabled={cartDuaToko && k.jenisNota !== "faktur_pajak"} title={cartDuaToko ? CATATAN_DUA_TOKO : undefined} onChange={(e) => ubahK((x) => ({ ...x, jenisNota: e.target.checked ? "faktur_pajak" : "eceran", fakturOtomatis: false }))} />
            Faktur pajak
          </label>
          {!koreksi ? (
            <Tombol varian={kertas ? "pilih" : "kedua"} className="px-2 py-1" aria-pressed={!!kertas} disabled={kunciBatal || (cartDuaToko && !kertas)} title={cartDuaToko ? CATATAN_DUA_TOKO : undefined}
              onClick={() => { if (kertas) matikanKertas(); else { setKertas({ nomor: "", tanggal: "" }); setTolak(null); setInfo(null); } }}>Nota kertas</Tombol>
          ) : null}
          {perlu?.tingkat ? <Tombol varian="kedua" className="px-2 py-1" onClick={() => mintaSetuju({ jenis: "tingkat_murah", rincian: { total_tampil: h.total, tingkat_harga: k.tingkat }, ket: `Tingkat ${k.tingkat} lebih murah dari tingkat pelanggan` }, h, null)}>Tingkat: perlu persetujuan</Tombol> : null}
        </div>
        {cartDuaToko ? (
          <div className="rounded border border-blue-300 bg-blue-50 px-2 py-1 text-xs text-blue-900" data-testid="catatan-dua-toko">
            {CATATAN_DUA_TOKO}. Dimatikan: faktur pajak, nota kertas, tahan. Diskon nota dan ongkos kirim diisi per toko.
          </div>
        ) : null}

        <div className="min-h-[10.5rem] flex-1 overflow-auto" data-testid="daftar-keranjang">
          <table className="keranjang-tabel w-full text-sm">
            <thead><tr className="border-b text-left text-xs text-slate-500"><th>Barang</th><th className="w-20">Qty</th><th>Satuan</th><th className="text-right">Harga</th><th className="text-right">Jumlah</th><th /></tr></thead>
            <tbody>
              {k.baris.map((b, i) => {
                const s = satuanDari(b.satuanJualId);
                const barang = katalog.barang(b.barangId);
                const semua = katalog.satuan(b.barangId);
                const hg = hargaBaris[i]!;
                const g = galatBaris[i];
                return (
                  <tr key={`${b.satuanJualId}-${i}`} className={`border-b ${i === barisTolak ? "bg-red-50" : barisBerubah(b) ? "bg-amber-50" : ""}`} data-testid="baris-keranjang">
                    <td className="kb-nama py-1 pr-2">
                      <div>{barang?.nama ?? s?.nama ?? "?"}{cartDuaToko && badge ? <span className="ml-1 rounded bg-slate-100 px-1 text-xs text-slate-600" data-testid="toko-baris">{badge[b.tokoId]}</span> : null}</div>
                      {g ? <div className="text-xs text-red-600">{PESAN_QTY[g] ?? PESAN_KODE[g] ?? g}</div> : null}
                      {barisBerubah(b) ? <div className="text-xs text-amber-700">harga berubah</div> : null}
                      {kertas && hargaTetap?.[b.satuanJualId] !== undefined && !b.hargaManual ? <div className="text-xs text-amber-800" data-testid="harga-tanggal-kertas">harga tanggal {tanggalTampil(kertas.tanggal)}</div> : null}
                      {/* [rev 3.16] a manual price needs no approval (decision 286); the line stays marked */}
                      {b.hargaManual ? <div className="text-xs text-blue-700" data-testid="harga-manual">harga manual</div> : null}
                    </td>
                    <td className="kb-qty">
                      <QtyBaris label={`Qty baris ${i + 1}`} salah={!!g} qty={b.qty} key={`${b.qty}-${bagiKe}`} sedangDiisi={qtySedangDiisi}
                        pakai={(q) => ubahQty(i, q, b)} selesai={() => cariRef.current?.fokus()} />
                    </td>
                    <td className="kb-sat px-1">
                      <select aria-label={`Satuan baris ${i + 1}`} className="kontrol-baris h-9 rounded border border-slate-300 px-1 max-[799px]:h-11 max-[799px]:w-full" value={b.satuanJualId}
                        onChange={(e) => {
                          const satuanJualId = e.target.value;
                          if (satuanJualId === b.satuanJualId) return;
                          // [rev 3.56] a typed price is for the unit it was typed for: the line goes back to the list price of the new unit
                          ubahK((x) => ({ ...x, baris: x.baris.map((y, j) => (j === i ? { ...lepasBagi(y), satuanJualId, hargaManual: null } : y)) }));
                          if (b.hargaManual && !b.hargaBagi) setInfo(PESAN_MANUAL_LEPAS);
                        }}>
                        {semua.map((u) => <option key={u.satuanJualId} value={u.satuanJualId}>{u.satuan}</option>)}
                      </select>
                    </td>
                    <td className="kb-harga pr-1 text-right">
                      <button type="button" title="Harga manual" className="harga-ubah h-9 rounded px-2 tabular-nums max-[799px]:h-11" onClick={(e) => { riwayatKetik.current = [{ t: Date.now(), teks: angka(hg.harga) }]; setHargaManual({ i, id: { barangId: b.barangId, satuanJualId: b.satuanJualId, tokoId: b.tokoId }, nama: barang?.nama ?? s?.nama ?? "", teks: angka(hg.harga), dari: e.currentTarget }); }}>{angka(hg.harga)}</button>
                      {hg.standar ? <span className="ml-1 text-xs text-slate-500">std</span> : null}
                    </td>
                    <td className="kb-jumlah px-1 text-right tabular-nums">{angka(Number((BigInt(Math.round(Number(b.qty) * 1000)) * BigInt(hg.harga) + 500n) / 1000n))}</td>
                    <td className="kb-hapus pl-2"><button type="button" aria-label={`Hapus baris ${i + 1}`} className="hapus-baris h-9 w-9 rounded text-red-600 hover:bg-red-50 max-[799px]:h-11 max-[799px]:w-11" onClick={() => ubahK((x) => ({ ...x, baris: x.baris.filter((_, j) => j !== i) }))}>✕</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!k.baris.length ? <div className="p-4 text-center text-slate-400">Keranjang kosong</div> : null}
        </div>

        {/* a two-store cart has each store's own boxes below; the cart's single ones stay only while a value is set, to be removed */}
        {!cartDuaToko || k.diskon > 0 || k.ongkir > 0 ? (
        <div className="grid grid-cols-2 gap-2 border-t pt-2">
          <div className="flex flex-col gap-1">
            <InputUang id="diskon" label="Diskon nota" disabled={cartDuaToko && k.diskon === 0} nilai={k.diskon} ubah={(n) => ubahK((x) => ({ ...x, diskon: n, persetujuanDiskonId: null }))} />
            {perlu?.diskon ? <Tombol varian="kedua" className="px-2 py-1 text-xs" onClick={() => mintaSetuju({ jenis: "diskon", rincian: { total_tampil: h.total, jumlah: k.diskon, subtotal: h.subtotal }, ket: `Diskon ${rupiah(k.diskon)} dari ${rupiah(h.subtotal)}` }, h, null)}>Diskon: perlu persetujuan</Tombol> : null}
            {k.persetujuanDiskonId ? <span className="text-xs text-green-700">Diskon disetujui</span> : null}
          </div>
          <div className="flex flex-col gap-1">
            <InputUang id="ongkir" label="Ongkos kirim" disabled={cartDuaToko && k.ongkir === 0} nilai={k.ongkir} ubah={(n) => ubahK((x) => ({ ...x, ongkir: n, persetujuanOngkirId: null }))} />
            {anggotaCart && anggotaCart.toko.ongkirCepat > 0 ? <Tombol varian="kedua" className="px-2 py-1 text-xs" disabled={cartDuaToko} onClick={() => ubahK((x) => ({ ...x, ongkir: anggotaCart.toko.ongkirCepat, persetujuanOngkirId: null }))}>Ongkir {angka(anggotaCart.toko.ongkirCepat)}</Tombol> : null}
            {perlu?.ongkir ? <Tombol varian="kedua" className="px-2 py-1 text-xs" onClick={() => mintaSetuju({ jenis: "ongkir", rincian: { total_tampil: h.total, ongkir: k.ongkir }, ket: `Ongkir ${rupiah(k.ongkir)}` }, h, null)}>Ongkir: perlu persetujuan</Tombol> : null}
          </div>
        </div>
        ) : null}

        {cartDuaToko ? (
          <div className="flex flex-col gap-1 border-t pt-2">
            {bagian.map((p, i) => {
              const nama = namaToko(p.tokoId);
              const a = tokoJual.find((x) => x.toko.id === p.tokoId);
              const r = perluBagian[i];
              const b = bayarBagian(k, p.tokoId);
              return (
                <div key={p.tokoId} role="group" aria-label={`Toko ${nama}`} className="flex flex-col gap-1 rounded border border-slate-200 p-2">
                  {/* each store's nota has its own discount and delivery fee, checked against that store's limits and approved in that store */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex flex-col gap-1">
                      <InputUang id={`diskon-${p.tokoId}`} label={`Diskon nota ${nama}`} nilai={b.diskon} ubah={(n) => ubahBagian(p.tokoId, { diskon: n, persetujuanDiskonId: null })} />
                      {r?.diskon ? <Tombol varian="kedua" className="px-2 py-1 text-xs" aria-label={`Diskon ${nama}: perlu persetujuan`} onClick={() => mintaSetuju({ jenis: "diskon", tokoId: p.tokoId,
                        rincian: { total_tampil: p.h.total, jumlah: b.diskon, subtotal: p.h.subtotal }, ket: `${nama}: diskon ${rupiah(b.diskon)} dari ${rupiah(p.h.subtotal)}` }, p.h, nama)}>Diskon: perlu persetujuan</Tombol> : null}
                      {b.persetujuanDiskonId && b.diskon > 0 ? <span className="text-xs text-green-700">Diskon {nama} disetujui</span> : null}
                    </div>
                    <div className="flex flex-col gap-1">
                      <InputUang id={`ongkir-${p.tokoId}`} label={`Ongkos kirim ${nama}`} nilai={b.ongkir} ubah={(n) => ubahBagian(p.tokoId, { ongkir: n, persetujuanOngkirId: null })} />
                      {a && a.toko.ongkirCepat > 0 ? <Tombol varian="kedua" className="px-2 py-1 text-xs" aria-label={`Ongkir cepat ${nama}`} onClick={() => ubahBagian(p.tokoId, { ongkir: a.toko.ongkirCepat, persetujuanOngkirId: null })}>Ongkir {angka(a.toko.ongkirCepat)}</Tombol> : null}
                      {r?.ongkir ? <Tombol varian="kedua" className="px-2 py-1 text-xs" aria-label={`Ongkir ${nama}: perlu persetujuan`} onClick={() => mintaSetuju({ jenis: "ongkir", tokoId: p.tokoId,
                        rincian: { total_tampil: p.h.total, ongkir: b.ongkir }, ket: `${nama}: ongkir ${rupiah(b.ongkir)}` }, p.h, nama)}>Ongkir: perlu persetujuan</Tombol> : null}
                      {b.persetujuanOngkirId && b.ongkir > 0 ? <span className="text-xs text-green-700">Ongkir {nama} disetujui</span> : null}
                    </div>
                  </div>
                  <div className="flex items-baseline justify-between text-sm" data-testid={`total-toko-${p.tokoId}`}>
                    <span className="font-semibold">{nama}</span>
                    <span className="text-slate-600">Subtotal {rupiah(p.h.subtotal)} · <b>Total {rupiah(p.h.total)}</b></span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        {koreksi ? (
          <div className="text-sm" data-testid="selisih-koreksi">
            {arah === "tambah" ? <>Kurang bayar <b>{rupiah(selisihJumlah)}</b></>
              : arah === "kembali" ? <>Uang kembali <b>{rupiah(selisihJumlah)}</b></>
                : <>Tidak ada selisih</>}
          </div>
        ) : null}
        {cartDuaToko ? (
          <div className="flex flex-col gap-2" data-testid="bayar-dua">
            {bagian.map((p, i) => {
              const a = tokoJual.find((x) => x.toko.id === p.tokoId);
              const nama = namaToko(p.tokoId);
              const r = perluBagian[i];
              const ubahBayar = (f: Partial<BayarBagian>) => ubahBagian(p.tokoId, f);
              const g = a ? galatMetode(p.sub.metode, a.toko) : null;
              return (
                <div key={p.tokoId} role="group" aria-label={`Pembayaran ${nama}`} className="flex flex-wrap items-end gap-2 rounded border border-slate-200 p-2">
                  <span className="text-sm font-semibold">{nama} {rupiah(p.h.total)}</span>
                  {(["tunai", "transfer", "tempo"] as Metode[]).map((m) => {
                    const mati = (m === "transfer" && !a?.toko.transferAktif) || (m === "tempo" && !a?.toko.tempoAktif);
                    const label = namaMetode(m);
                    return <Tombol key={m} varian={p.sub.metode === m ? "pilih" : "kedua"} disabled={mati} aria-label={`${label} ${nama}`} aria-pressed={p.sub.metode === m} onClick={() => ubahBayar({ metode: m })}>{label}</Tombol>;
                  })}
                  {p.sub.metode === "transfer" ? (
                    <label className="flex flex-col text-sm">Referensi ({rupiah(p.h.total)})
                      <input aria-label={`Referensi transfer ${nama}`} maxLength={100} className="rounded border border-slate-300 px-2 py-1" value={p.sub.referensi} onChange={(e) => ubahBayar({ referensi: e.target.value })} />
                    </label>
                  ) : null}
                  {g || p.sub.metode === "campur" ? <span className="text-sm text-red-600">{g ?? `Pilih cara bayar ${nama}`}</span> : null}
                  {/* [rev 3.56] Tempo carried in from the one-store cart: why this store cannot give it is said here */}
                  {p.sub.metode === "tempo" && r?.tempo === "TEMPO_TIDAK_DIIZINKAN" ? <span className="text-sm text-red-600">{PESAN_KODE.TEMPO_TIDAK_DIIZINKAN}</span> : null}
                  {p.sub.metode === "tempo" && r?.tempo ? (
                    r.tempo === "TEMPO_PERLU_PELANGGAN" ? <span className="text-sm text-red-600">{PESAN_KODE.TEMPO_PERLU_PELANGGAN}</span>
                      : <Tombol varian="kedua" aria-label={`Tempo ${nama}: perlu persetujuan`} onClick={() => mintaSetuju({ jenis: "tempo_lewat", tokoId: p.tokoId,
                        rincian: { total_tampil: p.h.total, pelanggan_id: p.sub.pelanggan?.pelangganId, saldo: p.sub.pelanggan?.saldoTempo, limit: p.sub.pelanggan?.limitTempo },
                        ket: `${nama}: ${PESAN_KODE[r.tempo!] ?? String(r.tempo)}` }, p.h, nama)}>Tempo: perlu persetujuan</Tombol>
                  ) : null}
                </div>
              );
            })}
            {bagianTransfer.length > 1 ? (
              <div className="text-sm font-semibold" data-testid="dua-transfer">
                Dua transfer terpisah: {bagianTransfer.map((p) => `${namaToko(p.tokoId)} ${rupiah(p.h.total)}`).join(" dan ")}
              </div>
            ) : null}
            {adaTunaiDua ? (
              <div className="flex w-full flex-col gap-1">
                <div className="flex flex-wrap items-end gap-2">
                  <div className="w-56 max-w-full"><InputUang id="diterima" label="Uang diterima" nilai={k.uangDiterima ?? 0} ubah={(n) => ubahK((x) => ({ ...x, uangDiterima: n || null }))} /></div>
                  <span className="pb-2 text-xs text-slate-500" title="Tekan F4 untuk mengisi uang diterima">F4</span>
                  <span className="pb-2 text-sm">Tunai {rupiah(tunaiDua)}</span>
                  <div className={KEMBALI}>Kembali <b data-testid="kembalian">{kembalianDua !== null ? rupiah(kembalianDua) : "-"}</b></div>
                </div>
              </div>
            ) : null}
          </div>
        ) : (
        <div className="flex flex-wrap items-end gap-2">
          {metodeTampil.map((m) => {
            const mati = (m === "transfer" && !anggotaCart?.toko.transferAktif) || (m === "tempo" && !anggotaCart?.toko.tempoAktif);
            return <Tombol key={m} varian={k.metode === m ? "pilih" : "kedua"} aria-pressed={k.metode === m} disabled={mati} onClick={() => ubahK((x) => ({ ...x, metode: m }))}>{namaMetode(m)}</Tombol>;
          })}
          {pilihMetode || metodeMati ? <span className="text-sm text-red-600">{pilihMetode ?? metodeMati}</span> : null}
          {campurBoleh || (k.metode === "campur" && !koreksi) ? (
            <Tombol varian={k.metode === "campur" ? "pilih" : "kedua"} disabled={!campurBoleh} aria-pressed={k.metode === "campur"}
              onClick={() => ubahK((x) => ({ ...x, metode: "campur" }))}>Tunai + Transfer</Tombol>
          ) : null}
          {k.metode === "campur" && !koreksi ? (
            <div className="flex flex-wrap items-end gap-2" data-testid="bayar-campur">
              <InputUang id="tunai-campur" label="Tunai" nilai={k.tunaiCampur ?? 0} ubah={(n) => ubahK((x) => ({ ...x, tunaiCampur: n || null }))} />
              <div className="text-sm">Transfer <b data-testid="transfer-campur">{sisaTransfer !== null && !galatTunaiCampur ? rupiah(sisaTransfer) : "-"}</b></div>
              <label className="flex flex-col text-sm">Referensi
                <input aria-label="Referensi transfer" maxLength={100} className="rounded border border-slate-300 px-2 py-1" value={k.referensi} onChange={(e) => ubahK((x) => ({ ...x, referensi: e.target.value }))} />
              </label>
              {galatTunaiCampur ? <span className="text-sm text-red-600">{galatTunaiCampur}</span> : null}
            </div>
          ) : null}
          {k.metode === "tunai" && (!koreksi || arah === "tambah") ? (
            <div className="flex w-full flex-col gap-1">
              <div className="flex flex-wrap items-end gap-2">
                <div className="w-56 max-w-full"><InputUang id="diterima" label="Uang diterima" nilai={k.uangDiterima ?? 0} ubah={(n) => ubahK((x) => ({ ...x, uangDiterima: n || null }))} /></div>
                <span className="pb-2 text-xs text-slate-500" title="Tekan F4 untuk mengisi uang diterima">F4</span>
                <div className={KEMBALI}>Kembali <b data-testid="kembalian">{kembalian !== null ? rupiah(kembalian) : "-"}</b></div>
              </div>
            </div>
          ) : null}
          {k.metode === "transfer" && (!koreksi || arah !== "nol") ? (
            <label className="flex flex-col text-sm">Referensi
              <input aria-label="Referensi transfer" maxLength={100} className="rounded border border-slate-300 px-2 py-1" value={k.referensi} onChange={(e) => ubahK((x) => ({ ...x, referensi: e.target.value }))} />
            </label>
          ) : null}
          {/* [rev 3.56] a Koreksi opens on Tempo by itself: when the customer has no tempo terms any more, the reason is said */}
          {koreksi && arah === "tambah" && k.metode === "tempo" && perlu?.tempo === "TEMPO_TIDAK_DIIZINKAN" ? <span className="text-sm text-red-600">{PESAN_KODE.TEMPO_TIDAK_DIIZINKAN}</span> : null}
          {k.metode === "tempo" && (!koreksi || arah === "tambah") && perlu?.tempo ? (
            perlu.tempo === "TEMPO_PERLU_PELANGGAN" ? <span className="text-sm text-red-600">{PESAN_KODE.TEMPO_PERLU_PELANGGAN}</span>
              : <Tombol varian="kedua" onClick={() => mintaSetuju({ jenis: "tempo_lewat", rincian: { total_tampil: h.total, pelanggan_id: k.pelanggan?.pelangganId, saldo: k.pelanggan?.saldoTempo, limit: k.pelanggan?.limitTempo }, ket: PESAN_KODE[perlu.tempo!] ?? String(perlu.tempo) }, h, null)}>Tempo: perlu persetujuan</Tombol>
          ) : null}
        </div>
        )}

        <label className="flex items-center gap-2 text-sm">Catatan <input aria-label="Catatan nota" maxLength={200} className="min-w-0 flex-1 rounded border border-slate-300 px-2 py-1" value={k.catatan} onChange={(e) => ubahK((x) => ({ ...x, catatan: e.target.value }))} /></label>
        </fieldset>
        {info || catatanTemuan || hargaBerubahTampil || tersimpan || tolak || bisaPeriksa || kertasTakPasti || kasirPenuh || pulih || tahanRagu ? (
          <div ref={kotakPesan} className="flex scroll-mb-32 flex-col gap-2">
            {kertasTakPasti ? <PesanInfo warna="kuning">Isi nota dikunci sampai hasil simpan nota kertas jelas: tekan Periksa nota ini bila ada, atau Proses lagi (kunci yang sama).</PesanInfo> : null}
            {kasirPenuh && sebab ? <PesanInfo warna="kuning">{pesanKasirPenuh(sebab)}</PesanInfo> : null}
            {hargaBerubahTampil ? <PesanInfo warna="kuning">{PESAN_HARGA_BERUBAH}</PesanInfo> : null}
            {info ? <PesanInfo warna="kuning">{info}</PesanInfo> : null}
            {catatanTemuan ? <PesanInfo warna="kuning">{catatanTemuan}</PesanInfo> : null}
            {tahanRagu ? <PesanInfo warna="kuning">{PESAN_TAHAN_RAGU}</PesanInfo> : null}
            {tersimpan ? (
              <PesanInfo warna="hijau">
                {`Nota kertas ${tersimpan.nomor} tersimpan${tersimpan.belum && !dibayarSejakNota(tersimpan.belum.toko, tersimpan.belum.penerimaId, tersimpan.belum.waktuNota) ? `. ${tersimpan.belum.teks}` : ""}`}
              </PesanInfo>
            ) : null}
            {tolakTertutup ? <div role="alert" className="rounded border border-red-300 bg-red-50 p-3 font-semibold text-red-900">{tolakTertutup}</div> : null}
            <PesanTolak jawaban={tolakTertutup ? null : tolak} judul={pesanKertasKurang(tolak) ?? undefined}>
              {tolak?.kode === "TANGGAL_KERTAS_TIDAK_VALID"
                ? <div className="text-sm">Tanggal yang boleh: {tanggalTampil(String(rinciTolak.mulai_jual ?? ""))} sampai {tanggalTampil(String(rinciTolak.hari_ini ?? ""))}</div> : null}
              {tolak?.kode === "NOMOR_KERTAS_SUDAH_ADA"
                ? <div className="text-sm">Nomor {String(rinciTolak.nomor_kertas ?? "")} sudah dipakai nota lain di toko ini. Cari nota itu di Riwayat, atau ganti nomornya.</div> : null}
              {barisTolak !== null ? <div className="text-sm" data-testid="tolak-baris">{`Baris ${barisTolak + 1}: ${namaBarisTolak}`}</div> : null}
              {typeof rinciTolak.toko_id === "string" ? <div className="text-sm" data-testid="tolak-toko">Toko: {namaToko(rinciTolak.toko_id.toLowerCase())}</div> : null}
              {tolak?.kode.startsWith("PERSETUJUAN_") && kertas && ketSetuju ? <div className="text-sm">{ketSetuju}</div> : null}
            </PesanTolak>
            {bisaPeriksa ? (
              <PesanInfo warna="kuning">
                {periksa ? "Hasil simpan belum diketahui. " : null}<Tombol disabled={sibuk} onClick={periksaNota}>Periksa nota ini</Tombol>
              </PesanInfo>
            ) : null}
            {pulih ? (
              <PesanInfo warna="kuning">
                <div>{pulihKosong !== pulih.kunci ? "Hasil simpan belum diketahui. Periksa nota ini."
                  : pulih.aksi === "koreksi_nota" ? "Koreksi itu belum tersimpan; nota lama tetap berlaku. Kirim ulang, atau ulangi koreksinya dari Riwayat."
                    : "Nota itu belum tersimpan. Kirim ulang, atau masukkan dari awal."}</div>
                <div className="text-sm" data-testid="ragu-ringkas">
                  {`${pulih.aksi === "koreksi_nota" ? "Koreksi nota" : pulih.aksi === "simpan_nota_kertas" ? "Nota kertas" : "Penjualan"} ${pulih.tokos.map(namaToko).join(" dan ")}: ${pulih.baris} baris, total ${rupiah(pulih.total)}, dikirim ${waktuTampil(pulih.waktu)}`}
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Tombol disabled={sibuk} onClick={periksaPulih}>Periksa nota ini</Tombol>
                  <Tombol varian="kedua" disabled={sibuk || putus} onClick={kirimPulih}>Kirim ulang</Tombol>
                  {pulihKosong === pulih.kunci ? <Tombol varian="kedua" disabled={sibuk} onClick={lepasPulih}>{pulih.aksi === "koreksi_nota" ? "Tidak jadi koreksi" : "Masukkan dari awal"}</Tombol> : null}
                </div>
              </PesanInfo>
            ) : null}
          </div>
        ) : null}
        {/* [rev 3.54] (PLAN.md R2a) the total and Proses stay in view at the bottom of the panel, however long the cart or low the screen */}
        <div className="sticky bottom-0 z-10 -mx-3 lg:-bottom-3 -mb-3 flex shrink-0 flex-col gap-2 border-t bg-white px-3 pb-3 pt-2" data-testid="kasir-lekat">
        <div className="flex items-baseline justify-between">
          <span className="text-sm text-slate-600">{cartDuaToko ? "" : <>Subtotal {rupiah(h.subtotal)}</>}</span>
          <span className="text-2xl font-bold tabular-nums" data-testid="total">Total {rupiah(cartDuaToko ? totalSemua : h.total)}</span>
        </div>
        <div className="flex gap-2">
          <Tombol className="flex-1 py-3 text-lg" disabled={!bisaSimpan} onPointerDown={tekanTombolSimpan} onClick={klikSimpan}>{sibuk ? "Memproses…" : koreksi ? "Proses koreksi (F9)" : kertas ? "Proses nota kertas (F9)" : "Proses (F9)"}</Tombol>
          <Tombol varian="kedua" disabled={tahanRagu ? putus || sibuk : !k.baris.length || putus || !!koreksi || !!kertas || cartDuaToko || sibuk || periksa || !!pulih || raguSendiri === k.kunci || belumBisaTahan} title={sibuk || periksa || pulih || raguSendiri === k.kunci ? CATATAN_TUNGGU : kertas ? "Nota kertas tidak bisa ditahan" : cartDuaToko ? CATATAN_DUA_TOKO : undefined} data-tahan onClick={tahan}>Tahan</Tombol>
          <Tombol varian="kedua" disabled={!bisaDitahan} title={sibuk || pulih || tahanRagu ? catatanTunggu : kertas ? "Nota kertas tidak bisa memakai nota ditahan" : koreksi ? "Tidak bisa saat koreksi" : undefined} data-ditahan onClick={bukaDitahan}>
            {ditahan.daftar?.length ? `Ditahan (${ditahan.daftar.length}) (F8)` : "Ditahan (F8)"}
          </Tombol>
          <Tombol varian="kedua" disabled={kunciBatal} title={kunciBatal ? catatanTunggu : undefined} onClick={bersih}>Kosongkan</Tombol>
        </div>
        </div>
      </section>

      {ditahanBuka && tokoDitahan ? (
        <DialogDitahan toko={tokoDitahan} daftar={ditahan.daftar} pesan={ditahan.pesan} setPesan={ditahan.setPesan} muat={ditahan.muat} belumSelesai={belumSelesai}
          terima={(keranjang, toko) => terimaTitipan({ keranjang, toko })} selesai={() => void ditahan.muat()} tutup={tutupDitahan}
          bukaDaftar={() => { setDitahanBuka(null); navigate("/ditahan"); }} />
      ) : null}

      {dialogProyek === "proyek" && anggotaCart ? (
        <DialogProyek toko={anggotaCart.toko.id} proyek={k.proyek} pelangganCart={k.pelanggan} tutup={tutupProyek} pilih={pilihProyek}
          simpan={async (kunci, muatan) => {
            const hsl = await kirim("simpan_proyek", anggotaCart.toko.id, kunci, muatan);
            return hsl.jenis === "jawaban" ? hsl.jawaban : null;
          }} />
      ) : null}
      {dialogProyek === "penerima" && anggotaCart ? (
        <DialogTukang toko={anggotaCart.toko.id} proyek={k.proyek} tutup={tutupProyek} pilih={pilihPenerima} />
      ) : null}
      {dialogProyek === "identitas" && anggotaCart && k.komisiUntuk ? (() => {
        const p = k.komisiUntuk;
        return (
          <DialogIdentitas toko={anggotaCart.toko.id} pelangganId={p.id} nama={p.nama} batal={tutupProyek} berhasil={tutupProyek}
            tersimpan={() => setK((x) => (x.komisiUntuk?.id === p.id ? { ...x, komisiUntuk: { ...x.komisiUntuk, identitasLengkap: true } } : x))} />
        );
      })() : null}

      {namaTahan ? (
        <div role="dialog" aria-modal="true" aria-label="Nama nota ditahan" tabIndex={-1} className="outline-none dialog-latar fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape") { e.preventDefault(); e.nativeEvent.stopPropagation(); tutupNamaTahan(); return; }
            jebakTab(e);
          }}>
          <div className="dialog-panel w-full max-w-sm rounded bg-white p-4 shadow-xl">
            <h2 className="mb-1 text-lg font-bold">Tahan nota</h2>
            <label className="flex flex-col text-sm">Nama untuk nota ditahan (mis. nama pembeli)
              <input aria-label="Nama untuk nota ditahan (mis. nama pembeli)" autoFocus autoComplete="off" onFocus={(e) => e.currentTarget.select()} className="rounded border border-slate-300 px-2 py-1"
                value={namaTahan.teks} onChange={(e) => { const t = e.target.value; riwayatNama.current.push({ t: Date.now(), teks: t }); setNamaTahan((x) => (x ? { ...x, teks: t, info: undefined } : x)); }}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void pakaiNamaTahan(); } }} />
            </label>
            {namaTahan.info ? <p role="status" className="mt-1 text-sm text-amber-800">{namaTahan.info}</p> : null}
            <div className="mt-3 flex gap-2">
              <Tombol onClick={() => void pakaiNamaTahan()}>Tahan</Tombol>
              <Tombol varian="kedua" onClick={tutupNamaTahan}>Batal</Tombol>
            </div>
          </div>
        </div>
      ) : null}

      {hargaManual ? (
        <div role="dialog" aria-modal="true" aria-label="Harga manual" tabIndex={-1} className="outline-none dialog-latar fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape") { e.preventDefault(); e.nativeEvent.stopPropagation(); tutupHargaManual(); return; }
            jebakTab(e);
          }}>
          <div className="dialog-panel w-full max-w-sm rounded bg-white p-4 shadow-xl">
            <h2 className="mb-1 text-lg font-bold">Harga manual per satuan</h2>
            {hargaManual.nama ? <p className="mb-2 text-sm text-slate-600">{hargaManual.nama}</p> : null}
            <label className="flex flex-col text-sm">Harga manual per satuan
              <KotakUang aria-label="Harga manual per satuan" autoFocus onFocus={(e) => e.currentTarget.select()} className="rounded border border-slate-300 px-2 py-1 text-right tabular-nums"
                value={hargaManual.teks} onTeks={(t) => { riwayatKetik.current.push({ t: Date.now(), teks: t }); setHargaManual((x) => (x ? { ...x, teks: t, info: undefined } : x)); }}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); pakaiHargaManual(); } }} />
            </label>
            {hargaManual.info ? <p role="status" className="mt-1 text-sm text-amber-800">{hargaManual.info}</p> : null}
            <div className="mt-3 flex gap-2">
              <Tombol onClick={pakaiHargaManual}>Pakai harga</Tombol>
              <Tombol varian="kedua" onClick={tutupHargaManual}>Batal</Tombol>
            </div>
          </div>
        </div>
      ) : null}

      {dialog && anggotaCart && dialog.jenis === "koreksi" && koreksi ? (
        <DialogPersetujuan toko={anggotaCart.toko.id} jenisAksi="koreksi" notaId={koreksi.nota.id} keterangan={dialog.ket} rincian={dialog.rincian}
          alasanAwal={alasanKoreksi.trim()} onDisetujui={disetujui} onTutup={() => setDialog(null)} />
      ) : dialog && anggotaCart ? (
        // [rev 3.7] a cart approval is asked for this cart: the key it will be saved under and its customer (4.5);
        // in a Koreksi the key is the koreksi_nota key and the request names the nota being corrected (decision 176)
        <DialogPersetujuan toko={("tokoId" in dialog && dialog.tokoId) || anggotaCart.toko.id} jenisAksi={dialog.jenis} keterangan={dialog.ket} notaId={koreksi?.nota.id ?? null}
          rincian={{ ...dialog.rincian, kunci_perangkat: k.kunci, pelanggan_id: k.pelanggan?.pelangganId ?? null }}
          onDisetujui={disetujui} onTutup={() => { setDialog(null); cariRef.current?.fokus(); }} />
      ) : null}
    </div>
  );
}
