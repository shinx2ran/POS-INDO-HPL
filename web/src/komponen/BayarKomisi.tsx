// "Bayar komisi sekarang?" ([rev 3.53], decisions 389-391, 398): on the after-save screen, per saved nota that carries a commission, the three
// figures (the gross commission, the PPh 21 withheld, what the tukang receives: potongKomisi of that store's tax row in force) and the buttons
// "Bayar dari laci" and "Nanti". The payment is the action bayar_komisi in the nota's store, with a request key of its own (kept by `useNiat`
// until the database answers ok or a refusal changes the payload). Nothing of it is printed: the panel is outside the paper and the nota's layout.
// [rev 3.54] (decision 400) A payment by a kasir or kasir_senior is refused with MUATAN_TIDAK_VALID {kolom: 'persetujuan_id'}, whatever the
// amount; the row then asks the owner's approval of kind 'komisi' (rincian = the payload sent, without versi) and sends that same payload with
// the approved persetujuan_id under the same key (the flow of "Pindah ke kas kantor" on Kas harian). The owner never needs one.
import { potongKomisi } from "@pos/hitung";
import type { DataBayarKomisi, Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { perluPersetujuanBiaya } from "../data/biaya.ts";
import { type KomisiBayar, type PajakKomisi, pajakKomisiDari } from "../data/keranjang.ts";
import { bacaDenganUlang } from "../data/ulang.ts";
import { rupiah, tanggalWib } from "../data/waktu.ts";
import { useApp } from "../konteks.tsx";
import { type HasilTulis, useNiat } from "./niat.ts";
import { DialogPersetujuan, teksRincianKomisi } from "./Persetujuan.tsx";
import { PesanInfo, PesanTolak, Tombol } from "./umum.tsx";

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
  /** "dibayar": paid (neto); "kosong": nothing left to pay (the row is closed) */
  status: "buka" | "dibayar" | "kosong";
  neto: number;
  /** the database's own figures of the last KOMISI_BERUBAH, used while the local arithmetic does not agree with them */
  angka: { pph21: number; neto: number } | null;
  info: string | null;
  /** the recipient's name in the payment's answer, when it carried one: the paid row is titled with it */
  nama?: string;
  /** [rev 3.54] the owner's approval was not had (dialog closed, or the approval refused): the cashier is told nothing was paid */
  belum?: boolean;
}
const ingatan = new WeakMap<KomisiBayar, Keadaan>();
const panelDitutup = new WeakSet<readonly KomisiBayar[]>();
// the rows on screen follow `ingatan`, also when a screen that was left writes to it
const pendengar = new Set<() => void>();
const langganan = (f: () => void) => { pendengar.add(f); return () => { pendengar.delete(f); }; };

type Pajak = PajakKomisi | "memuat" | "gagal" | "tidak-ada";

function BarisBayar({ item, ubah }: { item: KomisiBayar; ubah: () => void }) {
  const { adapter, saya } = useApp();
  // the role in the nota's store (a two-store cart pays each row in its own store)
  const pemilik = saya?.keanggotaan.find((k) => k.toko.id === item.tokoId)?.peran === "pemilik";
  const niat = useNiat(item.tokoId, { simpan: "bayar-komisi" });
  const nama = `bayar:${item.notaId}`;
  /** The row as it is now, whatever render the caller was made in. */
  const baca = useCallback((): Keadaan => {
    let k = ingatan.get(item);
    if (!k) ingatan.set(item, (k = { bruto: item.bruto, status: "buka", neto: 0, angka: null, info: null }));
    return k;
  }, [item]);
  const ks = useSyncExternalStore(langganan, baca);
  const setKs = useCallback((f: (x: Keadaan) => Keadaan) => { ingatan.set(item, f(baca())); for (const g of [...pendengar]) g(); }, [baca, item]);
  const [pajak, setPajak] = useState<Pajak>(item.pajak ?? "memuat");
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [cobaLagi, setCobaLagi] = useState(0);
  // [rev 3.54] a payment waiting for the owner's approval: the payload without versi (the rincian)
  const [minta, setMinta] = useState<Record<string, unknown> | null>(null);
  // the request that is current, for the callbacks of its dialog: a decision for any other is ignored
  const mintaKini = useRef<Record<string, unknown> | null>(null);
  const pasangMinta = (m: Record<string, unknown> | null) => { mintaKini.current = m; setMinta(m); };
  // the panel's last button says "Tutup" once no row has anything left to pay
  useEffect(() => { ubah(); }, [ks.status, ubah]);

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

  /** The stored ok answer of a payment that landed after its screen was left: the row is paid. */
  const tandaiDibayar = (jawaban: unknown) => {
    const d = (jawaban as Jawaban<DataBayarKomisi>).data;
    if (d) setKs((k) => ({ ...k, status: "dibayar", neto: d.bayar_komisi.neto, nama: d.bayar_komisi.penerima_nama, info: null }));
  };
  // an ok answer that landed after this screen was left (the request kept its key): shown once as paid
  useEffect(() => {
    const x = niat.hasilTertunda(nama);
    if (!x) return;
    niat.buangHasilTertunda(nama);
    tandaiDibayar(x.jawaban);
    // once, when the row is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // a row closed by the screen that was left, while this one still holds its request frozen: the key is done with
  useEffect(() => {
    if (ks.status !== "buka" && niat.tidakPasti(nama)) niat.selesai(nama);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ks.status]);

  /** potongKomisi with the tax row read; the database's own figures stand in while they disagree with it (after KOMISI_BERUBAH). */
  let potong: { pph21: number; neto: number } | null = null;
  if (typeof pajak === "object") {
    try { potong = potongKomisi(ks.bruto, pajak.dasarPersen, pajak.tarifBp); } catch { potong = null; }
    if (ks.angka) potong = ks.angka;
  }

  const urus = (h: HasilTulis<DataBayarKomisi>) => {
    // a row no longer open is not rewritten: a late refusal must not undo "sudah dibayar"
    if (baca().status !== "buka") return;
    if (h.jenis === "ok") {
      niat.selesai(nama);
      setKs((k) => ({ ...k, status: "dibayar", neto: h.jawaban.data?.bayar_komisi.neto ?? potong?.neto ?? 0, nama: h.jawaban.data?.bayar_komisi.penerima_nama, info: null, angka: null }));
    } else if (h.jenis === "tolak") {
      const j = h.jawaban;
      const r = (j.rincian ?? {}) as Record<string, unknown>;
      // the payload that was refused (a resend of a frozen request sends the kept one, not what the screen shows)
      const dikirim = niat.tertahan(nama)?.muatan;
      if (dikirim && dikirim.persetujuan_id == null && perluPersetujuanBiaya(j)) {
        const { versi: _v, persetujuan_id: _p, ...rincian } = dikirim;
        pasangMinta(rincian);
      } else if (j.kode === "KOMISI_BERUBAH") {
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
        if (saldo >= 1) setKs((k) => ({ ...k, bruto: saldo, angka: null, info: `Saldo komisi ${item.penerimaNama} hanya ${rupiah(saldo)}.` }));
        else setKs((k) => ({ ...k, status: "kosong", info: "Tidak ada saldo komisi yang bisa dibayar." }));
        setTolak(null);
      } else {
        // KOMISI_PERLU_IDENTITAS and every other code: its own message; the commission stays recorded and can be paid later
        setTolak(j);
        // an approval that does not let the payment through (SUDAH_DIPAKAI aside: another request used it, so nothing is claimed)
        if (j.kode.startsWith("PERSETUJUAN_") && j.kode !== "PERSETUJUAN_SUDAH_DIPAKAI") setKs((k) => ({ ...k, belum: true }));
      }
    } else if (h.jenis === "periksa") {
      setPesan("Belum pasti apakah pembayaran sudah tercatat (tidak ada koneksi). Tekan Bayar dari laci lagi: permintaan yang sama dikirim ulang, jadi tidak terbayar dua kali.");
      void cek();
    } else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
    else if (h.jenis === "tertunda") {
      // this screen was left: the row opened meanwhile learns of the payment from `ingatan`
      const x = niat.hasilTertunda(nama);
      if (x) tandaiDibayar(x.jawaban);
    }
  };
  /** An unknown outcome may already be paid (an earlier try that landed late), so the database is asked for the kept key's ok answer.
   *  Without one, or when the check fails too, the request stays frozen: the next press sends it again under the same key and asks again. */
  const cek = async () => {
    try {
      const j = await niat.periksa(nama);
      // "sibuk" also means this screen was left while the check ran: the ok it found is kept, as in "tertunda"
      if (j === "sibuk") urus({ jenis: "tertunda" });
      else if (j) urus({ jenis: "ok", jawaban: j as Jawaban<DataBayarKomisi> });
    } catch { /* stays uncertain */ }
  };

  /** Sends only while the row is open; null when it is not. */
  const kirim = async (muatan: Record<string, unknown>) => {
    if (baca().status !== "buka") return null;
    setTolak(null);
    setPesan(null);
    setKs((k) => ({ ...k, belum: false }));
    return niat.tulis<DataBayarKomisi>(nama, "bayar_komisi", muatan, `Komisi ${item.penerimaNama} ${rupiah(baca().bruto)}`);
  };
  const kirimDanUrus = async (muatan: Record<string, unknown>) => {
    const h = await kirim(muatan);
    if (h) urus(h);
  };
  const bayar = async () => {
    if (!potong) return;
    await kirimDanUrus({ versi: 1, penerima_id: item.penerimaId, bruto: ks.bruto, tempat: "laci", nota_id: item.notaId, catatan: null, neto_tampil: potong.neto });
  };
  /** The PIN was typed at the till: the dialog closes and the payment goes with the id. */
  const disetujui = (rincian: Record<string, unknown>, id: string) => {
    if (mintaKini.current !== rincian) return;
    pasangMinta(null);
    void kirimDanUrus({ versi: 1, ...rincian, persetujuan_id: id });
  };
  /** "Sudah disetujui dari ponsel" may be early: the dialog and its request stay until the database has a decision to judge. */
  const dariPonsel = async (rincian: Record<string, unknown>, id: string): Promise<Jawaban | null> => {
    if (mintaKini.current !== rincian) return null;
    const h = await kirim({ versi: 1, ...rincian, persetujuan_id: id });
    if (h?.jenis === "tolak" && h.jawaban.kode === "PERSETUJUAN_BELUM_DIPUTUSKAN") return h.jawaban;
    if (h && h.jenis !== "sibuk") {
      pasangMinta(null);
      urus(h);
    }
    return null;
  };

  return (
    <div className="flex flex-col gap-1 rounded border border-slate-200 p-2" data-testid="bayar-komisi-baris">
      <div className="font-semibold">Komisi {ks.nama ?? item.penerimaNama}</div>
      {item.tokoNama ? <div className="text-xs text-slate-600" data-testid="bayar-komisi-toko">{item.tokoNama}</div> : null}
      {ks.status === "dibayar" ? (
        <PesanInfo warna="hijau">Komisi sudah dibayar: {rupiah(ks.neto)} dari laci.</PesanInfo>
      ) : (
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
          {ks.status === "buka" && potong && !pemilik ? <div className="text-sm">Perlu persetujuan pemilik.</div> : null}
          {ks.belum ? <div className="text-sm text-amber-900" role="status">Komisi belum dibayar; masuk saldo {item.penerimaNama}.</div> : null}
          {ks.info ? <div className="text-sm text-amber-900" role="status">{ks.info}</div> : null}
          {pesan ? <div className="text-sm text-amber-900" role="status">{pesan}</div> : null}
          <PesanTolak jawaban={tolak} />
          {ks.status === "buka" ? (
            <div>
              <Tombol disabled={!potong || niat.sibuk || minta !== null} onClick={() => void bayar()}>Bayar dari laci</Tombol>
            </div>
          ) : null}
        </>
      )}
      {minta ? (
        <DialogPersetujuan toko={item.tokoId} jenisAksi="komisi" rincian={minta}
          keterangan={(p) => teksRincianKomisi(p ? {
            ...minta, penerima_nama: p.nama, jenis_identitas: p.jenis_identitas, nomor_identitas: p.nomor_identitas_akhir ? `••••${p.nomor_identitas_akhir}` : null,
          } : minta, item.penerimaNama, item.notaNomor)}
          alasanAwal={`Bayar komisi ${item.penerimaNama}`.slice(0, 200)}
          onDisetujui={(id) => disetujui(minta, id)}
          onDariPonsel={(id) => dariPonsel(minta, id)}
          onTutup={() => { pasangMinta(null); setKs((k) => ({ ...k, belum: true })); }} />
      ) : null}
    </div>
  );
}

/** The panel: one row per saved nota with a commission; "Nanti" (or "Tutup" when nothing is left to pay) closes it. */
export function PanelBayarKomisi({ items }: { items: readonly KomisiBayar[] }) {
  const [tutup, setTutup] = useState(() => panelDitutup.has(items));
  const [, setVersi] = useState(0);
  const ubah = useCallback(() => setVersi((v) => v + 1), []);
  if (tutup || !items.length) return null;
  const semuaSelesai = items.every((x) => ingatan.get(x)?.status === "dibayar" || ingatan.get(x)?.status === "kosong");
  const keluar = () => { panelDitutup.add(items); setTutup(true); };
  return (
    <section role="region" aria-label="Bayar komisi sekarang?" className="jangan-cetak flex w-full max-w-md flex-col gap-2 rounded border border-blue-300 bg-blue-50 p-3" data-testid="bayar-komisi">
      <h2 className="text-lg font-bold">Bayar komisi sekarang?</h2>
      {items.map((x) => <BarisBayar key={x.notaId} item={x} ubah={ubah} />)}
      <div>
        <Tombol varian="kedua" onClick={keluar}>{semuaSelesai ? "Tutup" : "Nanti"}</Tombol>
      </div>
    </section>
  );
}
