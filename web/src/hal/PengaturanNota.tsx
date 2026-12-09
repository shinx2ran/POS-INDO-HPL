// [rev 3.13] Pengaturan nota: the owner sets the store's brand (printed large above the store name on the nota
// and kwitansi) and the nota's own message (printed at the bottom of the nota, before "Terima kasih"). Saved by
// simpan_toko with only these two keys; the database tidies and checks them (_m_teks_cetak), and this form
// applies the same rule first (kontrak rapikanTeksCetak), so the counter shows what will be stored. Each nota
// keeps the values of the moment it is saved; changing them here never changes a printed nota.
import { type Jawaban, MEREK_CETAK_MAKS, PESAN_NOTA_BARIS, PESAN_NOTA_MAKS, panjangTeks, rapikanTeksCetak } from "@pos/kontrak";
import { useEffect, useState } from "react";
import { kunciBaru } from "../data/kirim.ts";
import { useKirim } from "../komponen/kirim.ts";
import { Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

export function PengaturanNota() {
  const { tokoAktif, muatUlangSaya } = useApp();
  const toko = tokoAktif?.toko ?? null;
  if (!toko) return null;
  if (tokoAktif?.peran !== "pemilik") return <PesanInfo warna="kuning">Hanya pemilik yang boleh mengubah pengaturan nota.</PesanInfo>;
  // a fresh form for each store (the two stores never mix)
  return <FormNota key={toko.id} tokoId={toko.id} namaNota={toko.namaNota} merekAwal={toko.merekCetak} pesanAwal={toko.pesanNota} salinanAwal={toko.salinanCetak} muatUlang={muatUlangSaya} />;
}

function FormNota({ tokoId, namaNota, merekAwal, pesanAwal, salinanAwal, muatUlang }: {
  tokoId: string; namaNota: string; merekAwal: string | null; pesanAwal: string | null; salinanAwal: number; muatUlang: () => Promise<void>;
}) {
  const kirim = useKirim();
  const [merek, setMerek] = useState(merekAwal ?? "");
  const [pesan, setPesan] = useState(pesanAwal ?? "");
  // [rev 3.18, decision 288] "rangkap dua" = the store prints 2 or more copies; a stored 3 to 5 stays as it is while ticked
  const [rangkap, setRangkap] = useState(salinanAwal >= 2);
  const [sibuk, setSibuk] = useState(false);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [info, setInfo] = useState<{ teks: string; warna: "hijau" | "kuning" } | null>(null);
  useEffect(() => { setMerek(merekAwal ?? ""); setPesan(pesanAwal ?? ""); setRangkap(salinanAwal >= 2); }, [merekAwal, pesanAwal, salinanAwal]);

  const merekRapi = rapikanTeksCetak(merek);
  const pesanRapi = rapikanTeksCetak(pesan);
  const merekPanjang = merekRapi ? panjangTeks(merekRapi) : 0;
  const pesanPanjang = pesanRapi ? panjangTeks(pesanRapi) : 0;
  const pesanBaris = pesanRapi ? pesanRapi.split("\n") : [];
  const merekSalah = merekPanjang > MEREK_CETAK_MAKS || (merekRapi?.includes("\n") ?? false);
  const pesanSalah = pesanPanjang > PESAN_NOTA_MAKS || pesanBaris.length > PESAN_NOTA_BARIS;
  const salinanBaru = rangkap ? (salinanAwal >= 2 ? salinanAwal : 2) : 1;
  const salinanBerubah = salinanBaru !== salinanAwal;
  const berubah = merekRapi !== (merekAwal ?? null) || pesanRapi !== (pesanAwal ?? null) || salinanBerubah;

  const simpan = async () => {
    setTolak(null);
    setInfo(null);
    setSibuk(true);
    try {
      const h = await kirim("simpan_toko", tokoId, kunciBaru(), {
        versi: 1, merek_cetak: merekRapi, pesan_nota: pesanRapi, ...(salinanBerubah ? { salinan_cetak: salinanBaru } : {}),
      });
      if (h.jenis === "jawaban" && h.jawaban.ok) {
        await muatUlang();
        setInfo({ teks: "Pengaturan nota tersimpan. Berlaku untuk nota berikutnya.", warna: "hijau" });
      } else if (h.jenis === "jawaban") setTolak(h.jawaban);
      else setInfo({ teks: "Tidak ada koneksi", warna: "kuning" });
    } finally {
      setSibuk(false);
    }
  };

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Judul>Pengaturan nota</Judul>
      {info ? <PesanInfo warna={info.warna}>{info.teks}</PesanInfo> : null}
      <PesanTolak jawaban={tolak} />
      <div className="flex flex-col gap-4 md:flex-row">
        <div className="flex flex-1 flex-col gap-4 rounded bg-white p-4">
          <label className="flex flex-col gap-1 text-sm" htmlFor="merek-cetak">
            <span className="font-semibold">Merek di nota</span>
            <input id="merek-cetak" className="rounded border border-slate-300 px-2 py-1" maxLength={MEREK_CETAK_MAKS} value={merek}
              onChange={(e) => setMerek(e.target.value)} aria-describedby="merek-cetak-bantu" />
            <span id="merek-cetak-bantu" className="text-xs text-slate-500">Dicetak besar di bagian atas nota. Kosongkan bila tidak dipakai.</span>
            <span className={`text-xs ${merekSalah ? "text-red-700" : "text-slate-500"}`} data-testid="hitung-merek">{merekPanjang}/{MEREK_CETAK_MAKS} karakter</span>
          </label>
          <label className="flex flex-col gap-1 text-sm" htmlFor="pesan-nota">
            <span className="font-semibold">Pesan di nota</span>
            <textarea id="pesan-nota" rows={5} className="rounded border border-slate-300 px-2 py-1" value={pesan}
              onChange={(e) => setPesan(e.target.value)} aria-describedby="pesan-nota-bantu" />
            <span id="pesan-nota-bantu" className="text-xs text-slate-500">
              Contoh: nomor telepon, 'Barang yang sudah dibeli tidak dapat dikembalikan', promo. Dicetak di bagian bawah nota.
            </span>
            <span className={`text-xs ${pesanSalah ? "text-red-700" : "text-slate-500"}`} data-testid="hitung-pesan">
              {pesanPanjang}/{PESAN_NOTA_MAKS} karakter · {pesanBaris.length}/{PESAN_NOTA_BARIS} baris
            </span>
          </label>
          <label className="flex flex-col gap-1 text-sm" htmlFor="nota-rangkap">
            <span className="flex items-center gap-2 font-semibold">
              <input id="nota-rangkap" type="checkbox" checked={rangkap} onChange={(e) => setRangkap(e.target.checked)} aria-describedby="nota-rangkap-bantu" />
              Cetak nota rangkap dua
            </span>
            <span id="nota-rangkap-bantu" className="text-xs text-slate-500">Mati: satu lembar per nota. Hidup: dua lembar (satu untuk toko).</span>
            {salinanAwal > 2 ? <span className="text-xs text-slate-500" data-testid="salinan-saat-ini">Saat ini {salinanAwal} lembar</span> : null}
          </label>
          <div>
            <Tombol onClick={() => void simpan()} disabled={sibuk || merekSalah || pesanSalah || !berubah}>{sibuk ? "Menyimpan…" : "Simpan"}</Tombol>
          </div>
        </div>
        <div className="flex flex-col items-center gap-1">
          <span className="text-xs text-slate-500">Contoh cetakan</span>
          {/* a preview of the nota's top and bottom in the printed styles (app.css .kertas-nota) */}
          <article className="kertas-nota bg-white shadow" data-testid="pratinjau-nota">
            <header className="text-center">
              {merekRapi ? <div className="merek-cetak" data-testid="pratinjau-merek">{merekRapi}</div> : null}
              <div className="font-bold">{namaNota}</div>
            </header>
            <div className="garis" />
            <div className="text-center text-slate-400">…</div>
            <div className="garis" />
            {pesanBaris.map((b, i) => <div key={i} className="text-center" data-testid="pratinjau-pesan">{b}</div>)}
            <div className="text-center">Terima kasih</div>
          </article>
        </div>
      </div>
    </div>
  );
}
