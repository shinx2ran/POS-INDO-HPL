// [rev 3.54] (PLAN.md R2g, findings 45, 46, 56) A commission payment is never forgotten when its panel, dialog or tab is left: what became of it is
// told once, and one whose outcome is unknown stays reachable and is sent again as it was (same key, same payload).
//   * `useKabarBayar` + `KabarBayar`: above the lists of "Saldo" and "Belum dibayar", in full words, with "Pastikan pembayaran" for a payment of the
//     panel after the sale;
//   * `KabarTukangKasir`: on the till, where the buyer may read along: names only, no amount and not the word "komisi" (decision 410).
import type { DataBayarKomisi, Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useState } from "react";
import { ambilTolak, bunyikan, catatBayaran, dibayarSejak, NIAT_PANEL, NIAT_SALDO, SUDAH_BERUBAH, teksCekPembayaran, tampilBayar, titipTolak, urutKini, useVersiKabar } from "../data/kabar-komisi.ts";
import { pesanJawaban } from "../data/kirim.ts";
import { rupiah } from "../data/waktu.ts";
import { useApp } from "../konteks.tsx";
import { ambilSelesaiTersimpan, type HasilTulis, niatTerbukaTersimpan, niatTersimpan, type PenulisNiat, useNiat } from "./niat.ts";
import { PesanInfo, Tombol } from "./umum.tsx";
import { useTerpasang } from "./useTerpasang.ts";

const NAMA_TEMPAT: Record<string, string> = { laci: "laci", kas: "kas", rekening: "rekening" };
/**
 * A payment that was recorded, as the lists say it. `ulangan`: the request sent again had been recorded before; that is said as it was then, because
 * the owner may have cancelled that payment since (the list read again shows what is still owed).
 */
export const teksDibayar = (nama: string, neto: number, tempat: string, ulangan = false): string =>
  `${ulangan ? `Pembayaran ${nama} tadi sudah tercatat` : `Komisi ${nama} dibayar`}: ${rupiah(neto)} diterima tukang, dari ${NAMA_TEMPAT[tempat] ?? tempat}.`;

/**
 * The end of a payment's send. A key the database says is used already (KUNCI_SUDAH_DIPAKAI) is looked up at once: sending it again could only give that
 * same refusal, so "send it again" would never end. What was recorded under it is the payment.
 */
export async function akhirBayar(niat: PenulisNiat, nama: string, toko: string, h: HasilTulis<DataBayarKomisi>): Promise<HasilTulis<DataBayarKomisi>> {
  if (h.jenis !== "periksa" || !h.kunciDipakai) return h;
  const kunci = niat.tertahan(nama)?.kunci ?? "";
  const j = await niat.periksa(nama).catch(() => null);
  const b = j && j !== "sibuk" ? (j as Jawaban<DataBayarKomisi>).data?.bayar_komisi : undefined;
  if (!b) return h;
  catatBayaran({ toko, penerimaId: b.penerima_id, notaId: b.nota_id, kunci, ulangan: true });
  return { jenis: "ok", jawaban: { ...(j as Jawaban<DataBayarKomisi>), ulangan: true } };
}
const teksDitolak = (nama: string, j: Jawaban): string => (SUDAH_BERUBAH.has(j.kode ?? "")
  ? `Pembayaran untuk ${nama} tadi tidak tercatat, karena saldonya sudah berubah (misalnya sudah dibayar dari layar lain). Lihat sisanya di daftar.`
  : `Pembayaran untuk ${nama} ditolak, jadi belum dibayar: ${pesanJawaban(j)}`);

interface Kabar { warna: "hijau" | "kuning"; teks: string }
/** An unanswered payment of the panel after the sale. */
interface PanelBeku { nama: string; tukang: string; penerimaId: string | undefined; bruto: number | undefined }

export interface KabarBayarNilai {
  kabar: Kabar[];
  panel: PanelBeku[];
  /** a request of the panel's store name is on its way */
  sibuk: boolean;
  pastikan: (x: PanelBeku) => void;
  /** the person has an unanswered payment of the panel: that one is settled first, no second one is offered beside it */
  tertahan: (penerimaId: string) => boolean;
  /** nothing told stays on screen (another action starts) */
  bersihkan: () => void;
}

/**
 * For a list that pays from a balance (`niatSaldo`: its own requests): takes what landed while nobody was there to tell it, for the payments of
 * this list and of the panel after the sale. `muatUlang` reads the list again; `terbayar` closes a dialog that is open for that very payment.
 */
export function useKabarBayar(toko: string, niatSaldo: PenulisNiat, muatUlang: () => void, terbayar: (namaNiat: string) => void): KabarBayarNilai {
  const { saya } = useApp();
  const uid = saya?.uid ?? "";
  const niatPanel = useNiat(toko, { simpan: NIAT_PANEL });
  const versi = useVersiKabar();
  const terpasang = useTerpasang();
  const [kabar, setKabar] = useState<Kabar[]>([]);
  const katakan = useCallback((x: Kabar[]) => setKabar((k) => [...k, ...x]), []);
  useEffect(() => {
    const baru: Kabar[] = [];
    for (const [simpan, niat] of [[NIAT_PANEL, niatPanel], [NIAT_SALDO, niatSaldo]] as const) {
      for (const x of ambilSelesaiTersimpan(uid, toko, simpan)) {
        niat.selesai(x.nama);
        if (simpan === NIAT_SALDO) terbayar(x.nama);
        const b = (x.jawaban as Jawaban<DataBayarKomisi>).data?.bayar_komisi;
        baru.push({ warna: "hijau", teks: teksDibayar(tampilBayar(x.tampil).nama, b?.neto ?? 0, b?.tempat ?? "laci", x.jawaban.ulangan) });
      }
      for (const x of ambilTolak(uid, toko, simpan)) {
        niat.selesai(x.nama);
        baru.push({ warna: "kuning", teks: teksDitolak(x.tukang, x.jawaban) });
      }
    }
    if (!baru.length) return;
    katakan(baru);
    muatUlang();
    // looked at when the list opens and whenever something is said to have changed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [versi, uid, toko]);

  const panel = niatTersimpan(uid, toko, NIAT_PANEL).filter((x) => niatPanel.tidakPasti(x.nama)).map((x) => {
    const t = tampilBayar(x.tampil);
    return { nama: x.nama, tukang: t.nama, penerimaId: t.penerimaId, bruto: t.bruto };
  });
  const pastikan = async (x: PanelBeku) => {
    setKabar([]);
    const h = await akhirBayar(niatPanel, x.nama, toko, await niatPanel.ulang<DataBayarKomisi>(x.nama, "bayar_komisi"));
    if (h.jenis === "ok") {
      niatPanel.selesai(x.nama);
      const b = h.jawaban.data?.bayar_komisi;
      katakan([{ warna: "hijau", teks: teksDibayar(x.tukang, b?.neto ?? 0, b?.tempat ?? "laci", h.jawaban.ulangan) }]);
      muatUlang();
    } else if (h.jenis === "tolak") {
      niatPanel.selesai(x.nama);
      if (!terpasang.current) return titipTolak({ uid, toko, simpan: NIAT_PANEL, nama: x.nama, tukang: x.tukang, penerimaId: x.penerimaId ?? "", jawaban: h.jawaban });
      katakan([{ warna: "kuning", teks: teksDitolak(x.tukang, h.jawaban) }]);
      muatUlang();
    } else if (h.jenis === "tertunda") bunyikan();
    else if (h.jenis === "periksa") katakan([{ warna: "kuning", teks: "Belum pasti juga (tidak ada koneksi). Tekan Pastikan pembayaran lagi nanti: permintaan yang sama dikirim ulang, jadi tidak terbayar dua kali." }]);
    else if (h.jenis === "masuk_ulang") katakan([{ warna: "kuning", teks: "Masuk ulang" }]);
  };
  return {
    kabar, panel, sibuk: niatPanel.sibuk, pastikan: (x) => void pastikan(x),
    tertahan: (id) => panel.some((x) => x.penerimaId === id),
    bersihkan: () => setKabar([]),
  };
}

/** Said in the row of somebody whose payment of the panel is not settled yet. */
export const TEKS_PASTIKAN_DULU = "Pastikan dulu pembayaran di atas";

export function KabarBayar({ k }: { k: KabarBayarNilai }) {
  if (!k.kabar.length && !k.panel.length) return null;
  return (
    <div className="jangan-cetak mb-2 flex flex-col gap-2">
      {k.kabar.map((x, i) => <PesanInfo key={i} warna={x.warna}>{x.teks}</PesanInfo>)}
      {k.panel.map((x) => (
        <div key={x.nama} className="flex flex-wrap items-center gap-2 rounded border border-amber-300 bg-amber-50 p-3 text-amber-900" data-testid="bayar-belum-pasti">
          <span role="status">{`Pembayaran komisi ${x.tukang}${x.bruto === undefined ? "" : ` ${rupiah(x.bruto)}`} belum pasti.`}</span>
          <Tombol varian="kedua" className="px-2 py-1" disabled={k.sibuk} onClick={() => k.pastikan(x)}>Pastikan pembayaran</Tombol>
        </div>
      ))}
    </div>
  );
}

/**
 * The till's lines about payments whose screen was left: still uncertain (where to settle it), recorded, refused. The last two are told once and
 * stay until "Oke"; a refusal ("belum dibayar") goes by itself once he is paid. Nothing is taken while the till is not on show (`aktif`). No `useNiat` here: a mounted till would lock the store in the top bar.
 */
export function KabarTukangKasir({ aktif, selesai }: { aktif: boolean; /** a line was put away: the till takes the focus back */ selesai?: () => void }) {
  const { saya, tokoJual, tokoAktif } = useApp();
  const uid = saya?.uid ?? "";
  const versi = useVersiKabar();
  const [semua, setKabar] = useState<(Kabar & { tolak?: { toko: string; penerimaId: string; sejak: number } })[]>([]);
  const kabar = semua.filter((x) => !x.tolak || !dibayarSejak(x.tolak.toko, x.tolak.penerimaId, x.tolak.sejak));
  const toko = tokoJual.map((t) => t.toko.id).join(",");
  // "Proyek & Komisi" shows the store of the top bar: a payment of another store says which
  const aktifId = tokoAktif?.toko.id;
  const namaDi = useCallback((nama: string, t: string) => (t === aktifId ? nama : `${nama} (${tokoJual.find((x) => x.toko.id === t)?.toko.nama ?? ""})`), [tokoJual, aktifId]);
  useEffect(() => {
    if (!aktif || !uid) return;
    const baru: typeof semua = [];
    for (const t of toko ? toko.split(",") : []) {
      for (const simpan of [NIAT_PANEL, NIAT_SALDO]) {
        for (const x of ambilSelesaiTersimpan(uid, t, simpan)) baru.push({ warna: "hijau", teks: `Pembayaran untuk ${namaDi(tampilBayar(x.tampil).nama, t)} sudah tercatat.` });
        for (const x of ambilTolak(uid, t, simpan)) baru.push({ warna: "kuning", teks: SUDAH_BERUBAH.has(x.jawaban.kode ?? "") ? teksCekPembayaran(namaDi(x.tukang, t)) : `Pembayaran untuk ${namaDi(x.tukang, t)} ditolak, jadi belum dibayar. Bisa dibayar nanti di menu Proyek & Komisi.`, tolak: { toko: t, penerimaId: x.penerimaId, sejak: urutKini() } });
      }
    }
    if (baru.length) setKabar((k) => [...k, ...baru]);
  }, [aktif, uid, toko, versi, namaDi]);
  // the owner settles it on "Saldo", everybody else on "Belum dibayar"
  const terbuka = !aktif ? [] : tokoJual.flatMap(({ toko: { id: t }, peran }) => [NIAT_PANEL, NIAT_SALDO].flatMap((simpan) => niatTerbukaTersimpan(uid, t, simpan))
    .map((x) => `Pembayaran untuk ${namaDi(tampilBayar(x.tampil).nama, t)} belum pasti. Buka menu Proyek & Komisi, tab ${peran === "pemilik" ? "Saldo" : "Belum dibayar"}, lalu tekan Pastikan pembayaran.`));
  return (
    <>
      {[...new Set(terbuka)].map((t) => <PesanInfo key={t} warna="kuning">{t}</PesanInfo>)}
      {kabar.map((x, i) => (
        <div key={i} className="flex items-center gap-2">
          <PesanInfo warna={x.warna}>{x.teks}</PesanInfo>
          <Tombol varian="kedua" className="px-2 py-1" onClick={() => { setKabar((k) => k.filter((y) => y !== x)); selesai?.(); }}>Oke</Tombol>
        </div>
      ))}
    </>
  );
}
