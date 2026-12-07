// Kas harian (cash drawer): open the day's session with the opening float, record cash in and out,
// deposit to the bank, close with the counted cash and print the closing summary. The drawer belongs
// to the store in the top bar only: nothing here can touch the other store's cash.
import type { Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import type { KeadaanLaci } from "../data/jenis.ts";
import { kunciBaru } from "../data/kirim.ts";
import { rupiah, waktuTampil } from "../data/waktu.ts";
import { useBaca, useKirim } from "../komponen/kirim.ts";
import { DialogPersetujuan } from "../komponen/Persetujuan.tsx";
import { InputUang, Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

const JENIS_KELUAR = [
  ["biaya", "Biaya"], ["pembelian_tunai", "Pembelian tunai"], ["prive", "Prive"], ["komisi_dibayar", "Komisi dibayar"], ["kas_keluar_lain", "Lainnya"],
] as const;

type Form = "masuk" | "keluar" | "setor" | "tutup" | null;

export function KasHarian() {
  const { adapter, tokoAktif, perangkat, aturCetakan } = useApp();
  const baca = useBaca();
  const kirim = useKirim();
  const navigate = useNavigate();
  const toko = tokoAktif?.toko.id ?? null;
  const [laci, setLaci] = useState<KeadaanLaci | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [form, setForm] = useState<Form>(null);
  const [jumlah, setJumlah] = useState(0);
  const [catatan, setCatatan] = useState("");
  const [jenis, setJenis] = useState<string>("biaya");
  const [referensi, setReferensi] = useState("");
  const [kunci, setKunci] = useState(kunciBaru);
  const [minta, setMinta] = useState(false);

  const muat = useCallback(async () => {
    if (!toko) return;
    const h = await baca(() => adapter.sesiKasAktif(toko));
    if (h.ok) setLaci(h.nilai);
    else setPesan(h.pesan);
  }, [adapter, baca, toko]);
  useEffect(() => { void muat(); }, [muat]);

  const ulang = (f: Form) => {
    setForm(f);
    setJumlah(0);
    setCatatan("");
    setReferensi("");
    setTolak(null);
    setPesan(null);
    setKunci(kunciBaru());
  };

  const kirimLaci = async (aksi: Parameters<typeof kirim>[0], muatan: Record<string, unknown>, berhasil: string) => {
    if (!toko) return null;
    setTolak(null);
    const h = await kirim<Record<string, unknown>>(aksi, toko, kunci, { versi: 1, ...muatan });
    if (h.jenis === "jawaban" && h.jawaban.ok) {
      setPesan(berhasil);
      setForm(null);
      setKunci(kunciBaru());
      void muat();
      return h.jawaban;
    }
    if (h.jenis === "jawaban") setTolak(h.jawaban);
    else setPesan(h.jenis === "masuk_ulang" ? "Masuk ulang" : "Tidak ada koneksi. Coba lagi (kunci yang sama).");
    return h.jenis === "jawaban" ? h.jawaban : null;
  };

  const keluar = async (persetujuanId: string | null) => {
    setMinta(false);
    const j = await kirimLaci("catat_kas_keluar", { jenis, jumlah, catatan: catatan.trim(), persetujuan_id: persetujuanId }, "Kas keluar dicatat");
    if (j && !j.ok && j.kode === "KAS_KELUAR_PERLU_PERSETUJUAN") {
      setKunci(kunciBaru()); // the next send carries a different payload (persetujuan_id)
      setMinta(true);
    }
  };

  const tutup = async () => {
    if (!laci?.sesi) return;
    const j = await kirimLaci("tutup_sesi_kas", {
      sesi_kas_id: laci.sesi.sesiKasId, uang_dihitung: jumlah, catatan: catatan.trim() || null, minta_cetak: perangkat !== "PC kasir", perangkat,
    }, "Sesi kas ditutup");
    if (j?.ok && j.data) {
      aturCetakan({ jenis: "ringkasan_kas", ringkasan: j.data as Record<string, unknown>, salinan: 1, kembaliKe: "/kas", judul: `Tutup kas ${laci.sesi.tanggal}` });
      navigate("/cetak");
    }
  };

  if (!toko) return null;
  const s = laci?.sesi ?? null;
  return (
    <div className="max-w-3xl">
      <Judul kanan={<Tombol varian="kedua" onClick={muat}>Muat ulang</Tombol>}>Kas harian</Judul>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      <PesanTolak jawaban={tolak} />
      {laci && !s ? (
        <section className="mt-2 flex flex-col gap-2 rounded bg-white p-4" aria-label="Buka laci">
          <p>Laci belum dibuka hari ini.</p>
          <InputUang id="modal" label="Modal awal (uang di laci)" nilai={jumlah} ubah={setJumlah} autoFocus />
          <Tombol onClick={() => kirimLaci("buka_sesi_kas", { modal_awal: jumlah, catatan: null }, "Laci dibuka")}>Buka laci</Tombol>
        </section>
      ) : null}
      {s ? (
        <section className="mt-2 rounded bg-white p-4" aria-label="Sesi kas">
          <div className="grid grid-cols-2 gap-1 text-sm sm:grid-cols-3">
            <div>Tanggal <b>{s.tanggal}</b></div>
            <div>Dibuka {s.dibukaOleh} {waktuTampil(s.dibukaPada)}</div>
            <div>Modal awal <b>{rupiah(s.modalAwal)}</b></div>
            <div>Penjualan tunai <b>{rupiah(s.penjualanTunai)}</b></div>
            <div>Pelunasan tunai <b>{rupiah(s.pelunasan)}</b></div>
            <div>Kas masuk <b>{rupiah(s.kasMasuk)}</b></div>
            <div>Kas keluar <b>{rupiah(s.kasKeluar)}</b></div>
            <div>Setor bank <b>{rupiah(s.setorBank)}</b></div>
            <div className="text-lg">Uang seharusnya <b data-testid="uang-seharusnya">{rupiah(s.uangSeharusnya)}</b></div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Tombol varian="kedua" onClick={() => ulang("masuk")}>Kas masuk</Tombol>
            <Tombol varian="kedua" onClick={() => ulang("keluar")}>Kas keluar</Tombol>
            <Tombol varian="kedua" onClick={() => ulang("setor")}>Setor bank</Tombol>
            <Tombol varian="bahaya" onClick={() => ulang("tutup")}>Tutup laci</Tombol>
          </div>
          {form ? (
            <div className="mt-3 flex flex-col gap-2 border-t pt-3" aria-label="Form kas">
              {form === "keluar" ? (
                <label className="text-sm">Jenis{" "}
                  <select aria-label="Jenis kas keluar" className="rounded border px-1" value={jenis} onChange={(e) => setJenis(e.target.value)}>
                    {JENIS_KELUAR.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                  </select>
                </label>
              ) : null}
              <InputUang id="jumlah-kas" label={form === "tutup" ? "Uang dihitung di laci" : "Jumlah"} nilai={jumlah} ubah={setJumlah} autoFocus />
              {form === "setor" ? <label className="text-sm">Referensi <input aria-label="Referensi setor" maxLength={100} className="w-full rounded border px-2 py-1" value={referensi} onChange={(e) => setReferensi(e.target.value)} /></label> : null}
              <label className="text-sm">Catatan <input aria-label="Catatan kas" maxLength={200} className="w-full rounded border px-2 py-1" value={catatan} onChange={(e) => setCatatan(e.target.value)} /></label>
              {form === "tutup" ? <p className="text-sm">Selisih: <b>{rupiah(jumlah - s.uangSeharusnya)}</b></p> : null}
              <div className="flex gap-2">
                <Tombol onClick={() => {
                  if (form === "masuk") void kirimLaci("catat_kas_masuk", { jenis: "kas_masuk_lain", jumlah, catatan: catatan.trim() }, "Kas masuk dicatat");
                  else if (form === "keluar") void keluar(null);
                  else if (form === "setor") void kirimLaci("setor_bank", { jumlah, referensi: referensi.trim() || null, catatan: catatan.trim() || null }, "Setor bank dicatat");
                  else void tutup();
                }}>Simpan</Tombol>
                <Tombol varian="kedua" onClick={() => setForm(null)}>Batal</Tombol>
              </div>
            </div>
          ) : null}
          <h2 className="mt-4 font-semibold">Mutasi laci</h2>
          <table className="w-full text-sm">
            <tbody>
              {laci!.mutasi.map((m, i) => (
                <tr key={i} className="border-b"><td>{waktuTampil(m.waktu)}</td><td>{m.jenis === "bayar_supplier" ? "Bayar supplier" : m.jenis.replaceAll("_", " ")}</td><td>{m.catatan}</td><td>{m.dibuatOleh}</td><td className="text-right">{rupiah(m.jumlah)}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      {minta ? (
        <DialogPersetujuan toko={toko} jenisAksi="kas_keluar" rincian={{ jumlah, jenis }} keterangan={`Kas keluar ${rupiah(jumlah)}: ${catatan}`}
          onDisetujui={(id) => void keluar(id)} onTutup={() => setMinta(false)} />
      ) : null}
    </div>
  );
}
