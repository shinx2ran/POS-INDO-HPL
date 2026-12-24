// "Untuk tukang" ([rev 3.53], decisions 389-391, 398; [rev 3.54] decision 410, PLAN.md R2b-R2f): on the after-save screen, per saved nota that carries
// a commission, the three figures (the gross commission, the PPh 21 withheld, what the tukang receives: potongKomisi of that store's tax row
// in force) and the button "Bayar dari laci". The buyer may still be at the counter: until "Buka" the panel shows its title only, and it closes again
// behind the screen lock. "Nanti" says where he can be paid later. The payment is the action bayar_komisi in the nota's store, with a request key
// of its own (kept by `useNiat` until the database answers ok or a refusal changes the payload). Nothing of it is printed: the panel is outside
// the paper and the nota's layout.
import { potongKomisi } from "@pos/hitung";
import type { DataBayarKomisi, Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useRef, useState } from "react";
import { adaTarifKomisi, type KomisiBayar, type PajakKomisi, pajakKomisiDari } from "../data/keranjang.ts";
import { ambilTolak, bunyikan, dibayarSejakNota, NIAT_PANEL, NIAT_SALDO, tampilBayar, teksCekPembayaran, type TampilBayarKomisi, titipTolak, useVersiKabar } from "../data/kabar-komisi.ts";
import { bacaDenganUlang } from "../data/ulang.ts";
import { rupiah, tanggalWib } from "../data/waktu.ts";
import { useApp } from "../konteks.tsx";
import { FormIdentitas } from "./IsiIdentitas.tsx";
import { akhirBayar } from "./KabarBayar.tsx";
import { type HasilTulis, niatTerbukaTersimpan, useNiat } from "./niat.ts";
import { useLayarTerkunci } from "./useLayarTerkunci.ts";
import { useTerpasang } from "./useTerpasang.ts";
import { PesanInfo, PesanTolak, Tombol } from "./umum.tsx";

/** A business: its commission is recorded but held (decision 401). */
export const TEKS_BADAN = "Badan usaha: menunggu konsultan pajak";
export const TEKS_TANPA_IDENTITAS = "NIK/NPWP belum ada: komisi belum bisa dibayar";
/** Said where the buyer may read it (the till, the after-sale screen): who is not paid yet and where to do it, without an amount or the word. */
export const teksBelumDibayar = (nama: readonly string[]): string => `Untuk ${nama.join(" dan ")} belum dibayar. Bisa dibayar nanti di menu Proyek & Komisi.`;

/** The rate as a percent of the payment, "dasar x tarif" exactly, with a comma and no trailing zeros ("2,5", "0,025"). */
export function teksTarifPph(dasarPersen: number, tarifBp: number): string {
  const sepuluhRibu = Math.round(dasarPersen * tarifBp);   // ten-thousandths of a percent: 50 % x 500 bp = 2.5 % = 25000
  const bulat = Math.trunc(sepuluhRibu / 10_000);
  const sisa = String(sepuluhRibu % 10_000).padStart(4, "0").replace(/0+$/, "");
  return sisa === "" ? String(bulat) : `${bulat},${sisa}`;
}

/**
 * The figure lines of a commission payment: the gross commission (unless `tanpaBruto`: the screen has the amount in a box), the PPh 21 withheld
 * at the rate of the tax row (left out while it is 0) and what the tukang receives. Used by the after-save panel and by the payment dialog
 * of "Proyek & Komisi".
 */
export function AngkaKomisi({ bruto, pph21, neto, dasarPersen, tarifBp, tanpaBruto = false }: {
  bruto: number; pph21: number; neto: number; dasarPersen: number; tarifBp: number; tanpaBruto?: boolean;
}) {
  return (
    <div className="text-sm">
      {tanpaBruto ? null : <div data-testid="komisi-bruto">Komisi: {rupiah(bruto)}</div>}
      {pph21 > 0 ? <div data-testid="komisi-pph">PPh 21 ({teksTarifPph(dasarPersen, tarifBp)} %): {rupiah(pph21)}</div> : null}
      <div className="font-semibold" data-testid="komisi-neto">Diterima tukang: {rupiah(neto)}</div>
    </div>
  );
}

/** What a row remembers when the print view is left and opened again (Cetak, Surat jalan, Kembali): by the item, in memory only. */
interface Keadaan {
  bruto: number;
  /** "dibayar": paid (neto); "kosong": nothing more may be paid for this nota (the row is closed; his balance may still hold a rest); "ditahan": a business, held by the database */
  status: "buka" | "dibayar" | "kosong" | "ditahan";
  /** whether a 16-digit NIK or NPWP is on file (null = not known) */
  identitas: boolean | null;
  neto: number;
  /** the payment had been recorded before (its answer was lost): said so, since the owner may have cancelled it meanwhile */
  ulangan?: boolean;
  /** the database's own figures of the last KOMISI_BERUBAH, used while the local arithmetic does not agree with them */
  angka: { pph21: number; neto: number } | null;
  info: string | null;
}
const ingatan = new WeakMap<KomisiBayar, Keadaan>();
const panelDitutup = new WeakSet<readonly KomisiBayar[]>();
/** He was paid from his balance after this sale was saved: that payment may be this very commission, so the panel offers no second one. */
const dariDaftar = (x: KomisiBayar): boolean => dibayarSejakNota(x.tokoId, x.penerimaId, x.waktuNota, true);
/** Whether the item can still be paid from the panel. */
const masihBuka = (x: KomisiBayar): boolean => !x.badan && (ingatan.get(x)?.status ?? "buka") === "buka" && !dariDaftar(x);
/** Whether something may be left that only "Proyek & Komisi" can tell: he was paid elsewhere since the sale, so nothing more is paid from here. */
const perluDicek = (x: KomisiBayar): boolean => { const s = ingatan.get(x)?.status ?? "buka"; return !x.badan && (s === "kosong" || (s === "buka" && dariDaftar(x))); };
/** Whether the panel still waits for the cashier: then the print view does not put the focus on its way out ("Kembali"). */
export const panelMenunggu = (items: readonly KomisiBayar[] | undefined): boolean => !!items && !panelDitutup.has(items) && items.some(masihBuka);

type Pajak = PajakKomisi | "memuat" | "gagal" | "tidak-ada";

/** One nota's commission. `tampil` false (the panel is not opened): nothing is drawn, but a payment on its way keeps its place here. */
function BarisBayar({ item, ubah, tampil, lapor }: { item: KomisiBayar; ubah: () => void; tampil: boolean; lapor: (notaId: string, terikat: boolean) => void }) {
  const { adapter, saya } = useApp();
  const uid = saya?.uid ?? "";
  const niat = useNiat(item.tokoId, { simpan: NIAT_PANEL, tutupSetelahOk: "sampai-bersih" });
  const terpasang = useTerpasang();
  const versiKabar = useVersiKabar();
  const nama = `bayar:${item.notaId}`;
  const [ks, setKsState] = useState<Keadaan>(() => ingatan.get(item) ?? { bruto: item.bruto, status: "buka", identitas: item.identitasLengkap, neto: 0, angka: null, info: null });
  const setKs = useCallback((f: (x: Keadaan) => Keadaan) => setKsState((x) => { const n = f(x); ingatan.set(item, n); return n; }), [item]);
  const [pajak, setPajak] = useState<Pajak>(item.pajak ?? "memuat");
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [cobaLagi, setCobaLagi] = useState(0);
  const [isiNomor, setIsiNomor] = useState(false);
  // the panel's last button says "Tutup" once no row has anything left to pay
  useEffect(() => { ubah(); }, [ks.status, versiKabar, ubah]);
  // while a payment is on its way or its outcome is unknown the panel is not put away
  const beku = niat.tidakPasti(nama);
  const terikat = niat.sibuk || beku;
  useEffect(() => { lapor(item.notaId, terikat); }, [lapor, item.notaId, terikat]);

  useEffect(() => {
    if (item.pajak && cobaLagi === 0) return;   // the till's own read is used until the cashier asks again
    let batal = false;
    setPajak("memuat");
    void bacaDenganUlang(() => adapter.pajakKasir(item.tokoId), () => !batal).then((r) => {
      if (batal || (!r.ok && r.batal)) return;
      if (!r.ok) return setPajak("gagal");
      setPajak(pajakKomisiDari(r.nilai, tanggalWib(new Date())) ?? "tidak-ada");
    });
    return () => { batal = true; };
  }, [adapter, item.tokoId, item.pajak, cobaLagi]);


  /** potongKomisi with the tax row read; the database's own figures stand in while they disagree with it (after KOMISI_BERUBAH). */
  let potong: { pph21: number; neto: number } | null = null;
  if (typeof pajak === "object") {
    try { potong = potongKomisi(ks.bruto, pajak.dasarPersen, pajak.tarifBp); } catch { potong = null; }
    if (ks.angka) potong = ks.angka;
  }

  const urus = (h: HasilTulis<DataBayarKomisi>) => {
    if (h.jenis === "ok") {
      niat.selesai(nama);
      setKs((k) => ({ ...k, status: "dibayar", neto: h.jawaban.data?.bayar_komisi.neto ?? potong?.neto ?? 0, ulangan: h.jawaban.ulangan, info: null, angka: null }));
    } else if (h.jenis === "tolak") {
      const j = h.jawaban;
      const r = (j.rincian ?? {}) as Record<string, unknown>;
      if (j.kode === "KOMISI_BERUBAH") {
        // the database's figures: shown at once, the tax row is read again, and the next press is a new request (new payload, new key)
        niat.selesai(nama);
        const angka = typeof r.pph21 === "number" && typeof r.neto === "number" ? { pph21: r.pph21, neto: r.neto } : null;
        setKs((k) => ({ ...k, angka, info: null }));
        setTolak(j);
        void bacaDenganUlang(() => adapter.pajakKasir(item.tokoId), () => true).then((x) => {
          if (!x.ok) return;
          const baru = pajakKomisiDari(x.nilai, tanggalWib(new Date()));
          if (!baru) return;
          setPajak(baru);
          // the new row explains the database's figures: the local arithmetic stands again
          try { if (potongKomisi(ks.bruto, baru.dasarPersen, baru.tarifBp).neto === angka?.neto) setKs((k) => ({ ...k, angka: null })); } catch { /* keep the figures */ }
        });
      } else if (j.kode === "KOMISI_MELEBIHI_SALDO") {
        niat.selesai(nama);
        const saldo = typeof r.saldo === "number" && Number.isSafeInteger(r.saldo) ? r.saldo : 0;
        if (saldo >= 1) setKs((k) => ({ ...k, bruto: saldo, angka: null, info: `Sebagian sudah dibayar, atau dipotong kelebihan sebelumnya. Sisa yang bisa dibayar ${rupiah(saldo)}.` }));
        else setKs((k) => ({ ...k, status: "kosong", info: `${item.penerimaNama} sudah dibayar dari layar lain setelah nota ini, atau kelebihan bayar sebelumnya dipotong. Cek sisanya di menu Proyek & Komisi.` }));
        setTolak(null);
      } else if (j.kode === "KOMISI_BADAN_DITAHAN") {
        niat.selesai(nama);
        setKs((k) => ({ ...k, status: "ditahan", info: null }));
        setTolak(j);
      } else setTolak(j);   // KOMISI_PERLU_IDENTITAS and every other code: its own message; the commission stays recorded and can be paid later
    } else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
  };

  /**
   * Why this row may not be paid from here although it is open: he was paid from the list since, or such a payment is on its way or uncertain. Not while
   * this row's own request waits for its answer: that one is sent again as it was.
   */
  const ditahanDaftar: string | null = ks.status !== "buka" || beku ? null
    : dariDaftar(item) ? `${item.penerimaNama} sudah dibayar dari menu Proyek & Komisi setelah nota ini. Cek sisanya di sana.`
      : niatTerbukaTersimpan(uid, item.tokoId, NIAT_SALDO).some((x) => tampilBayar(x.tampil).penerimaId === item.penerimaId)
        ? `Pembayaran untuk ${item.penerimaNama} dari menu Proyek & Komisi belum pasti. Pastikan dulu di sana.` : null;

  // an answer that landed after this screen was left and before (or after) it was opened again: shown here as if it had never been left
  useEffect(() => {
    const x = niat.hasilTertunda(nama);
    if (x) {
      niat.buangHasilTertunda(nama);
      niat.selesai(nama);
      const { data: d, ulangan } = x.jawaban as Jawaban<DataBayarKomisi>;
      if (d) setKs((k) => ({ ...k, status: "dibayar", neto: d.bayar_komisi.neto, ulangan, info: null }));
    }
    for (const t of ambilTolak(uid, item.tokoId, NIAT_PANEL, nama)) {
      niat.selesai(nama);
      urus({ jenis: "tolak", jawaban: t.jawaban as Jawaban<DataBayarKomisi> });
    }
    // when the row is opened, and whenever a left screen's payment got its answer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [versiKabar]);

  const bayar = async () => {
    if (!potong || ks.status !== "buka" || ditahanDaftar || niat.tertutup(nama)) return;
    setTolak(null);
    setPesan(null);
    const h = await akhirBayar(niat, nama, await niat.tulis<DataBayarKomisi>(nama, "bayar_komisi", {
      versi: 1, penerima_id: item.penerimaId, bruto: ks.bruto, tempat: "laci", nota_id: item.notaId, catatan: null, neto_tampil: potong.neto,
    }, { nama: item.penerimaNama, label: `Komisi ${item.penerimaNama} ${rupiah(ks.bruto)}`, penerimaId: item.penerimaId, bruto: ks.bruto } satisfies TampilBayarKomisi));
    if (terpasang.current) return urus(h);
    // the print view was left meanwhile: whoever is on screen now tells it (KabarBayar.tsx, or this row opened again)
    if (h.jenis === "tolak") titipTolak({ uid, toko: item.tokoId, simpan: NIAT_PANEL, nama, tukang: item.penerimaNama, penerimaId: item.penerimaId, jawaban: h.jawaban });
    else bunyikan();
  };

  if (!tampil) return null;
  const tanpaIdentitas = ks.status === "buka" && ks.identitas !== true && ((ks.identitas === false && typeof pajak === "object" && adaTarifKomisi(pajak)) || tolak?.kode === "KOMISI_PERLU_IDENTITAS");
  if (item.badan) {
    return (
      <div className="flex flex-col gap-1 rounded border border-slate-200 p-2" data-testid="bayar-komisi-baris">
        <div className="font-semibold">Komisi {item.penerimaNama}</div>
        {item.tokoNama ? <div className="text-xs text-slate-600" data-testid="bayar-komisi-toko">{item.tokoNama}</div> : null}
        <div className="text-sm">{TEKS_BADAN}</div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1 rounded border border-slate-200 p-2" data-testid="bayar-komisi-baris">
      <div className="font-semibold">Komisi {item.penerimaNama}</div>
      {item.tokoNama ? <div className="text-xs text-slate-600" data-testid="bayar-komisi-toko">{item.tokoNama}</div> : null}
      {ks.status === "dibayar" ? (
        <PesanInfo warna="hijau">{`${ks.ulangan ? "Pembayaran tadi sudah tercatat" : "Komisi sudah dibayar"}: ${rupiah(ks.neto)} dari laci.`}</PesanInfo>
      ) : ditahanDaftar ? <PesanInfo warna="kuning">{ditahanDaftar}</PesanInfo> : (
        <>
          {ks.status === "buka" && pajak === "memuat" ? <div className="text-sm text-slate-600">Memuat pengaturan pajak komisi…</div> : null}
          {ks.status === "buka" && (pajak === "gagal" || pajak === "tidak-ada") ? (
            <div className="flex items-center gap-2 text-sm text-amber-900" role="status">
              <span>Pengaturan pajak komisi belum terbaca, jadi komisi belum bisa dibayar dari sini.</span>
              <Tombol varian="kedua" className="px-2 py-1" onClick={() => setCobaLagi((n) => n + 1)}>Coba lagi</Tombol>
            </div>
          ) : null}
          {ks.status === "buka" && potong && typeof pajak === "object" ? (
            <AngkaKomisi bruto={ks.bruto} pph21={potong.pph21} neto={potong.neto} dasarPersen={pajak.dasarPersen} tarifBp={pajak.tarifBp} />
          ) : null}
          {ks.status === "buka" && item.tempo ? <div className="text-sm font-semibold text-amber-900" data-testid="bayar-komisi-tempo">Nota ini tempo, pembeli belum membayar.</div> : null}
          {ks.info ? <div className="text-sm text-amber-900" role="status">{ks.info}</div> : null}
          {beku ? <div className="text-sm text-amber-900" role="status">Belum pasti apakah pembayaran sudah tercatat (tidak ada koneksi). Tekan Bayar dari laci lagi: permintaan yang sama dikirim ulang, jadi tidak terbayar dua kali.</div> : null}
          {pesan ? <div className="text-sm text-amber-900" role="status">{pesan}</div> : null}
          <PesanTolak jawaban={tolak} />
          {tanpaIdentitas && !isiNomor ? (
            <div className="flex flex-wrap items-center gap-2 text-sm text-amber-900">
              {tolak?.kode === "KOMISI_PERLU_IDENTITAS" ? null : <span>{TEKS_TANPA_IDENTITAS}</span>}
              <Tombol varian="kedua" className="px-2 py-1" onClick={() => setIsiNomor(true)}>Isi NIK/NPWP</Tombol>
            </div>
          ) : null}
          {isiNomor ? (
            <div role="group" aria-label="Isi NIK/NPWP" className="rounded border border-slate-300 bg-white p-2">
              <FormIdentitas toko={item.tokoId} pelangganId={item.penerimaId} nama={item.penerimaNama} batal={() => setIsiNomor(false)}
                tersimpan={() => { setTolak(null); setKs((k) => ({ ...k, identitas: true })); }} berhasil={() => setIsiNomor(false)} />
            </div>
          ) : null}
          {ks.status === "buka" ? (
            <div>
              <Tombol disabled={!potong || niat.sibuk} onClick={() => void bayar()}>Bayar dari laci</Tombol>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

/**
 * The panel: one row per saved nota with a commission, drawn only after "Buka". "Nanti" (or "Tutup" when nothing is left to pay) puts it away and,
 * when somebody is not paid (or was paid elsewhere since), says where to look later; `selesai` is then called (the print view moves the focus to "Kembali"). "Nanti" has
 * the focus from the start, never the pay button, so an Enter too many does not skip the panel unseen nor pay. "Buka" and "Sembunyikan" give the
 * focus back to it: the Enter of a barcode scanned at this moment would otherwise open the panel again before the buyer's eyes.
 */
export function PanelBayarKomisi({ items, selesai }: { items: readonly KomisiBayar[]; selesai?: () => void }) {
  const { saya } = useApp();
  const [tutup, setTutup] = useState(() => panelDitutup.has(items));
  const [buka, setBuka] = useState(false);
  const [, setVersi] = useState(0);
  const [terikat, setTerikat] = useState<Record<string, boolean>>({});
  const terkunci = useLayarTerkunci(saya?.uid ?? null);
  useEffect(() => { if (terkunci) setBuka(false); }, [terkunci]);
  const ubah = useCallback(() => setVersi((v) => v + 1), []);
  const lapor = useCallback((id: string, ya: boolean) => setTerikat((x) => ((x[id] ?? false) === ya ? x : { ...x, [id]: ya })), []);
  const [awalMenunggu] = useState(() => panelMenunggu(items));
  useVersiKabar();   // he may be paid from the list while this panel stands open
  const keluarRef = useRef<HTMLButtonElement>(null);
  const bukaTutup = () => {
    setBuka(!buka);
    if (keluarRef.current?.disabled) (document.activeElement as HTMLElement | null)?.blur();
    else keluarRef.current?.focus();
  };
  if (!items.length) return null;
  const sisa = [...new Set(items.filter(masihBuka).map((x) => x.penerimaNama))];
  if (tutup) {
    const teks = [...(sisa.length ? [teksBelumDibayar(sisa)] : []), ...[...new Set(items.filter(perluDicek).map((x) => x.penerimaNama))].filter((n) => !sisa.includes(n)).map(teksCekPembayaran)].join(" ");
    return teks ? <div className="jangan-cetak w-full max-w-md" data-testid="tukang-nanti"><PesanInfo warna="kuning">{teks}</PesanInfo></div> : null;
  }
  const adaTerikat = Object.values(terikat).some(Boolean);
  const keluar = () => { panelDitutup.add(items); setTutup(true); selesai?.(); };
  return (
    <section role="region" aria-label="Untuk tukang" className="jangan-cetak flex w-full max-w-md flex-col gap-2 rounded border border-blue-300 bg-blue-50 p-3" data-testid="bayar-komisi">
      <h2 className="text-lg font-bold">Untuk tukang</h2>
      {items.map((x) => <BarisBayar key={x.notaId} item={x} ubah={ubah} tampil={buka && !terkunci} lapor={lapor} />)}
      <div className="flex flex-wrap gap-2">
        <Tombol varian="kedua" aria-expanded={buka} onClick={bukaTutup}>{buka ? "Sembunyikan" : "Buka"}</Tombol>
        <Tombol ref={keluarRef} varian="kedua" autoFocus={awalMenunggu} disabled={adaTerikat} title={adaTerikat ? "Pastikan dulu pembayarannya" : undefined} onClick={keluar}>{sisa.length ? "Nanti" : "Tutup"}</Tombol>
      </div>
    </section>
  );
}
