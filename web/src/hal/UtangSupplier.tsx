// Utang supplier (4.8): debt and credit per supplier of this store, one supplier's bills with what is
// left, a payment allocated over chosen bills (bayar_supplier, from the drawer or the bank; a kasir_senior
// with the owner's approval), the owner's credit move from a reversed bill to an owed one, and the list of
// payments with the owner's Batalkan (batalkan_pembayaran_supplier). When the money of a payment has since
// moved (PEMBAYARAN_SUDAH_DIPINDAH) the owner says where to take it back from (tarik), starting from the
// proposal of usulTarik. [rev 3.8] (decision 225) The proposal and the bills the owner may add are read with
// TagihanSupplierSemua, settled bills included: a bill the money moved to may be paid off (a Koreksi replacement),
// and the open-bills read alone would leave the whole payment on the reversed bill, which the database refuses.
import type { DataBatalkanPembayaranSupplier, DataBayarSupplier, Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { PembayaranSupplierBaris, SaldoSupplier, TagihanSupplier } from "../data/jenis.ts";
import { kunciBaru } from "../data/kirim.ts";
import { dokTagihan, usulTarik } from "../data/pembelian.ts";
import { rupiah, tanggalTampil, tanggalWib, waktuTampil } from "../data/waktu.ts";
import { DaftarPeringatan, GerbangPembelian, geserHari, statusTagihan } from "../komponen/beli.tsx";
import { useBaca, useKirim } from "../komponen/kirim.ts";
import { DialogPersetujuan } from "../komponen/Persetujuan.tsx";
import { InputUang, Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

export function HalUtangSupplier() {
  return <GerbangPembelian><IsiUtang /></GerbangPembelian>;
}

type BarisTarik = ReturnType<typeof usulTarik>[number];

function IsiUtang() {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const kirim = useKirim();
  const toko = tokoAktif!.toko.id;
  const pemilik = tokoAktif!.peran === "pemilik";
  const senior = tokoAktif!.peran === "kasir_senior";
  const hari = tanggalWib(new Date());
  const [saldo, setSaldo] = useState<SaldoSupplier[] | null>(null);
  const [pilih, setPilih] = useState<string>("");
  const [tagihan, setTagihan] = useState<TagihanSupplier[]>([]);
  const [bayarList, setBayarList] = useState<PembayaranSupplierBaris[]>([]);
  const [isi, setIsi] = useState<Record<string, number>>({});
  const [tempat, setTempat] = useState<"laci" | "rekening">("rekening");
  const [referensi, setReferensi] = useState("");
  const [catatan, setCatatan] = useState("");
  const [kredit, setKredit] = useState<{ dari: string; ke: string; jumlah: number }>({ dari: "", ke: "", jumlah: 0 });
  const [kunci, setKunci] = useState(kunciBaru);
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [hasil, setHasil] = useState<{ teks: string; peringatan: Jawaban["peringatan"] } | null>(null);
  const [minta, setMinta] = useState<Record<string, unknown> | null>(null);
  const [batal, setBatal] = useState<{ p: PembayaranSupplierBaris; alasan: string; tahap: "alasan" | "minta" | "tarik"; pid: string | null; tarik: BarisTarik[];
    semua: TagihanSupplier[] } | null>(null);
  const [sibuk, setSibuk] = useState(false);

  const muatSaldo = useCallback(async () => {
    const h = await baca(() => adapter.saldoSupplier(toko));
    if (h.ok) setSaldo(h.nilai);
    else setPesan(h.pesan);
  }, [adapter, baca, toko]);
  const muatSupplier = useCallback(async (sid: string) => {
    if (!sid) { setTagihan([]); setBayarList([]); return; }
    const h = await baca(() => Promise.all([adapter.tagihanSupplier(toko, sid), adapter.daftarPembayaranSupplier(toko, geserHari(hari, -365))]));
    if (!h.ok) return setPesan(h.pesan);
    setTagihan(h.nilai[0]);
    setBayarList(h.nilai[1].filter((p) => p.supplierId === sid));
  }, [adapter, baca, toko, hari]);
  useEffect(() => { void muatSaldo(); }, [muatSaldo]);
  useEffect(() => { void muatSupplier(pilih); setIsi({}); setKredit({ dari: "", ke: "", jumlah: 0 }); }, [muatSupplier, pilih]);

  const segarkan = () => { void muatSaldo(); void muatSupplier(pilih); };
  const owed = tagihan.filter((t) => !t.dibalik && t.sisa > 0);
  const lebih = tagihan.filter((t) => t.sisa < 0);
  const alokasi = owed.filter((t) => (isi[t.tagihanId] ?? 0) > 0).map((t) => ({ ...dokTagihan(t), jumlah: isi[t.tagihanId]! }));
  const jumlah = alokasi.reduce((a, x) => a + x.jumlah, 0);
  const dibalikIds = useMemo(() => new Set(bayarList.filter((p) => p.jenis === "pembalikan").map((p) => p.membalikPembayaranId)), [bayarList]);

  const kirimBayar = async (m: Record<string, unknown>, teks: (d: DataBayarSupplier) => string) => {
    setSibuk(true);
    setTolak(null);
    const h = await kirim<DataBayarSupplier>("bayar_supplier", toko, kunci, m);
    setSibuk(false);
    if (h.jenis === "jawaban" && h.jawaban.ok) {
      setKunci(kunciBaru());
      setHasil({ teks: teks(h.jawaban.data!), peringatan: h.jawaban.peringatan });
      setIsi({});
      setReferensi("");
      setCatatan("");
      setKredit({ dari: "", ke: "", jumlah: 0 });
      segarkan();
    } else if (h.jenis === "jawaban") setTolak(h.jawaban);
    else setPesan(h.jenis === "masuk_ulang" ? "Masuk ulang" : "Tidak ada koneksi – periksa daftar pembayaran sebelum mencoba lagi");
  };

  const bayar = () => {
    setPesan(null);
    setHasil(null);
    if (jumlah <= 0) return setPesan("Isi jumlah yang dibayar pada tagihan");
    const m = { versi: 1, supplier_id: pilih, tempat, jumlah, referensi: referensi.trim() || null, catatan: catatan.trim() || null, alokasi, kredit: null };
    if (senior) { const { versi: _v, ...r } = m; setMinta(r); return; }
    void kirimBayar(m, (d) => `Pembayaran ${rupiah(jumlah)} tercatat (${tempat === "laci" ? "laci" : "rekening"}). ${d.tagihan.filter((t) => t.sisa_sesudah === 0).length} tagihan lunas.`);
  };

  const pindahKredit = () => {
    setPesan(null);
    setHasil(null);
    const dari = tagihan.find((t) => t.tagihanId === kredit.dari);
    const ke = tagihan.find((t) => t.tagihanId === kredit.ke);
    if (!dari || !ke || kredit.jumlah <= 0) return setPesan("Pilih kredit, tagihan, dan jumlah");
    void kirimBayar({ versi: 1, supplier_id: pilih, tempat: "rekening", jumlah: 0, alokasi: [], kredit: [{ dari: dokTagihan(dari), ke: dokTagihan(ke), jumlah: kredit.jumlah }] },
      () => `Kredit ${rupiah(kredit.jumlah)} dipakai untuk ${ke.nomor}`);
  };

  const kirimBatal = async (b: NonNullable<typeof batal>, pid: string, tarik: BarisTarik[] | null) => {
    setSibuk(true);
    setTolak(null);
    const h = await kirim<DataBatalkanPembayaranSupplier>("batalkan_pembayaran_supplier", toko, kunci, {
      versi: 1, pembayaran_supplier_id: b.p.id, alasan: b.alasan.trim(), persetujuan_id: pid,
      ...(tarik ? { tarik: tarik.filter((t) => t.jumlah > 0).map((t) => ({ ...dokTagihan(t), jumlah: t.jumlah })) } : {}),
    });
    setSibuk(false);
    if (h.jenis === "jawaban" && h.jawaban.ok) {
      setKunci(kunciBaru());
      setBatal(null);
      setHasil({ teks: `Pembayaran ${rupiah(b.p.jumlah)} dibatalkan${b.p.tempat === "laci" ? "; uang kembali ke laci" : ""}`, peringatan: h.jawaban.peringatan });
      segarkan();
    } else if (h.jenis === "jawaban" && h.jawaban.kode === "PEMBAYARAN_SUDAH_DIPINDAH") {
      const dipindah = ((h.jawaban.rincian?.tagihan ?? []) as { id: string; dipindah_ke: string[] }[]);
      const jawaban = h.jawaban;
      const s = await baca(() => adapter.tagihanSupplierSemua(toko, b.p.supplierId));
      const semua = s.ok ? s.nilai : tagihan;
      if (!s.ok) setPesan(s.pesan);
      setBatal({ ...b, tahap: "tarik", pid, tarik: usulTarik(b.p, dipindah, semua), semua });
      setTolak(jawaban);
    } else if (h.jenis === "jawaban") { setTolak(h.jawaban); setBatal(b.tahap === "tarik" ? b : null); }
    else setPesan("Tidak ada koneksi – periksa daftar pembayaran sebelum mencoba lagi");
  };

  const sup = saldo?.find((s) => s.supplierId === pilih);
  return (
    <div className="flex max-w-6xl flex-col gap-3">
      <Judul>Utang supplier</Judul>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {hasil ? <div><PesanInfo warna="hijau">{hasil.teks}</PesanInfo><DaftarPeringatan peringatan={hasil.peringatan} /></div> : null}
      <table className="w-full bg-white text-sm" aria-label="Saldo supplier">
        <thead><tr className="border-b text-left"><th className="p-1">Supplier</th><th className="text-right">Utang</th><th className="text-right">Kredit</th><th className="text-right">Lewat jatuh tempo</th><th>Tagihan</th><th>Jatuh tempo terdekat</th><th /></tr></thead>
        <tbody>
          {saldo?.map((s) => (
            <tr key={s.supplierId} className={`border-b ${s.supplierId === pilih ? "bg-blue-50" : ""}`}>
              <td className="p-1">{s.supplierNama}</td>
              <td className="text-right" data-testid={`utang-${s.supplierNama}`}>{rupiah(s.utang)}</td>
              <td className="text-right">{s.kredit ? rupiah(s.kredit) : ""}</td>
              <td className="text-right">{s.lewat ? rupiah(s.lewat) : ""}</td>
              <td>{s.jumlahTagihan}</td>
              <td>{tanggalTampil(s.jatuhTempoTerdekat)}</td>
              <td><Tombol varian="kedua" aria-label={`Buka ${s.supplierNama}`} onClick={() => { setHasil(null); setTolak(null); setPilih(s.supplierId); }}>Buka</Tombol></td>
            </tr>
          ))}
        </tbody>
      </table>
      {saldo?.length === 0 ? <p className="text-slate-400">Tidak ada utang supplier</p> : null}

      {pilih ? (
        <section aria-label="Tagihan supplier" className="flex flex-col gap-2 rounded bg-white p-3 text-sm">
          <h2 className="font-semibold">Tagihan {sup?.supplierNama ?? tagihan[0]?.supplierNama ?? ""}</h2>
          <table className="w-full" aria-label="Tagihan">
            <thead><tr className="border-b text-left"><th>Nomor</th><th>Tanggal</th><th>Jatuh tempo</th><th className="text-right">Total</th><th className="text-right">Dibayar</th><th className="text-right">Sisa</th><th>Status</th><th>Bayar</th></tr></thead>
            <tbody>
              {tagihan.map((t) => (
                <tr key={t.tagihanId} className="border-b">
                  <td>{t.jenis === "ongkir" ? "Ongkir " : ""}{t.nomor}</td>
                  <td>{tanggalTampil(t.tanggalDokumen)}</td>
                  <td>{tanggalTampil(t.jatuhTempo)}{t.lewat ? ` (lewat ${t.umurHari ?? ""} hari)` : ""}</td>
                  <td className="text-right">{rupiah(t.total)}</td>
                  <td className="text-right">{rupiah(t.dibayar)}</td>
                  <td className="text-right" data-testid={`sisa-${t.nomor}`}>{rupiah(t.sisa)}</td>
                  <td>{statusTagihan(t)}</td>
                  <td className="w-40">{!t.dibalik && t.sisa > 0 ? <InputUang id={`bayar-${t.tagihanId}`} label={`Bayar ${t.nomor}`} nilai={isi[t.tagihanId] ?? 0} ubah={(n) => setIsi({ ...isi, [t.tagihanId]: n })} /> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {owed.length ? (
            <div className="flex flex-wrap items-end gap-2">
              <Tombol varian="kedua" onClick={() => setIsi(Object.fromEntries(owed.map((t) => [t.tagihanId, t.sisa])))}>Isi semua sisa</Tombol>
              <label className="flex flex-col">Dari
                <select aria-label="Bayar dari" className="rounded border px-2 py-1" value={tempat} onChange={(e) => setTempat(e.target.value as "laci" | "rekening")}>
                  <option value="rekening">Rekening bank</option><option value="laci">Laci kasir (sesi hari ini)</option>
                </select>
              </label>
              <label className="flex flex-col">Referensi<input aria-label="Referensi pembayaran" maxLength={100} className="rounded border px-2 py-1" value={referensi} onChange={(e) => setReferensi(e.target.value)} /></label>
              <label className="flex flex-col">Catatan<input aria-label="Catatan pembayaran" maxLength={200} className="rounded border px-2 py-1" value={catatan} onChange={(e) => setCatatan(e.target.value)} /></label>
              <Tombol disabled={sibuk || jumlah <= 0} onClick={bayar}>{senior ? "Minta persetujuan & bayar" : "Bayar"} {rupiah(jumlah)}</Tombol>
            </div>
          ) : <p className="text-slate-500">Tidak ada tagihan yang belum lunas.</p>}
          {pemilik && lebih.length && owed.length ? (
            <div className="flex flex-wrap items-end gap-2 border-t pt-2">
              <label className="flex flex-col">Pakai kredit dari
                <select aria-label="Kredit dari" className="rounded border px-2 py-1" value={kredit.dari} onChange={(e) => { const t = lebih.find((x) => x.tagihanId === e.target.value); setKredit({ ...kredit, dari: e.target.value, jumlah: t ? -t.sisa : 0 }); }}>
                  <option value="">– pilih –</option>
                  {lebih.map((t) => <option key={t.tagihanId} value={t.tagihanId}>{t.nomor} ({rupiah(-t.sisa)})</option>)}
                </select>
              </label>
              <label className="flex flex-col">untuk tagihan
                <select aria-label="Kredit ke" className="rounded border px-2 py-1" value={kredit.ke} onChange={(e) => setKredit({ ...kredit, ke: e.target.value })}>
                  <option value="">– pilih –</option>
                  {owed.map((t) => <option key={t.tagihanId} value={t.tagihanId}>{t.nomor} (sisa {rupiah(t.sisa)})</option>)}
                </select>
              </label>
              <InputUang id="jumlah-kredit" label="Jumlah kredit" nilai={kredit.jumlah} ubah={(n) => setKredit({ ...kredit, jumlah: n })} />
              <Tombol varian="kedua" disabled={sibuk} onClick={pindahKredit}>Pakai kredit</Tombol>
            </div>
          ) : null}
          <PesanTolak jawaban={tolak} />

          <h2 className="mt-3 font-semibold">Pembayaran (12 bulan terakhir)</h2>
          <table className="w-full" aria-label="Pembayaran supplier">
            <thead><tr className="border-b text-left"><th>Waktu</th><th>Jenis</th><th>Dari</th><th className="text-right">Jumlah</th><th>Referensi</th><th>Untuk</th><th /></tr></thead>
            <tbody>
              {bayarList.map((p) => (
                <tr key={p.id} className="border-b">
                  <td>{waktuTampil(p.waktu)}</td>
                  <td>{p.jenis === "bayar" ? "Bayar" : `Pembatalan${p.alasan ? `: ${p.alasan}` : ""}`}</td>
                  <td>{p.tempat === "laci" ? "Laci" : "Rekening"}</td>
                  <td className="text-right">{rupiah(p.jumlah)}</td>
                  <td>{p.referensi ?? ""}</td>
                  <td className="text-xs">{p.alokasi.map((a) => `${tagihan.find((t) => t.tagihanId === (a.pembelianId ?? a.pembagianOngkirId))?.nomor ?? "?"}: ${rupiah(a.jumlah)}`).join("; ")}</td>
                  <td>{pemilik && p.jenis === "bayar" && !dibalikIds.has(p.id) ? <Tombol varian="bahaya" onClick={() => { setTolak(null); setHasil(null); setBatal({ p, alasan: "", tahap: "alasan", pid: null, tarik: [], semua: [] }); }}>Batalkan</Tombol> : dibalikIds.has(p.id) ? "Dibatalkan" : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      {batal?.tahap === "alasan" ? (
        <section aria-label="Batalkan pembayaran" className="flex items-end gap-2 rounded bg-white p-3 text-sm">
          <label className="flex flex-col">Alasan membatalkan pembayaran {rupiah(batal.p.jumlah)}<input aria-label="Alasan batal pembayaran" maxLength={200} className="rounded border px-2 py-1" value={batal.alasan} onChange={(e) => setBatal({ ...batal, alasan: e.target.value })} /></label>
          <Tombol varian="bahaya" disabled={!batal.alasan.trim()} onClick={() => setBatal({ ...batal, tahap: "minta" })}>Batalkan pembayaran</Tombol>
          <Tombol varian="kedua" onClick={() => setBatal(null)}>Tutup</Tombol>
        </section>
      ) : null}
      {batal?.tahap === "minta" ? (
        <DialogPersetujuan toko={toko} jenisAksi="batalkan_pembayaran_supplier" rujukanId={batal.p.id} rincian={{ jumlah: batal.p.jumlah, tempat: batal.p.tempat }}
          alasanAwal={batal.alasan} keterangan={`Pembayaran ${rupiah(batal.p.jumlah)} ${tanggalTampil(batal.p.tanggal)}`} onTutup={() => setBatal({ ...batal, tahap: "alasan" })}
          onDisetujui={(pid) => void kirimBatal(batal, pid, null)} />
      ) : null}
      {batal?.tahap === "tarik" ? (
        <section aria-label="Tarik pembayaran" className="flex flex-col gap-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm">
          <p>Uang pembayaran ini sudah dipindah. Tentukan dari tagihan mana {rupiah(batal.p.jumlah)} ditarik kembali (jumlahnya harus sama):</p>
          {batal.tarik.map((t, i) => (
            <div key={t.tagihanId} className="w-64"><InputUang id={`tarik-${t.tagihanId}`} label={`Tarik dari ${t.nomor}${t.dibalik ? " (dibalik)" : ""}`} nilai={t.jumlah}
              ubah={(n) => setBatal({ ...batal, tarik: batal.tarik.map((x, k) => (k === i ? { ...x, jumlah: n } : x)) })} /></div>
          ))}
          {(() => {
            // any other bill of the supplier that holds money (paid, or a reversed bill's credit) can be added
            const lain = batal.semua.filter((t) => !batal.tarik.some((x) => x.tagihanId === t.tagihanId) && (t.dibalik ? t.sisa < 0 : t.dibayar > 0));
            return lain.length ? (
              <label className="flex w-96 flex-col">Tambah tagihan
                <select aria-label="Tambah tagihan tarik" className="rounded border px-2 py-1" value=""
                  onChange={(e) => { const t = lain.find((x) => x.tagihanId === e.target.value); if (t) setBatal({ ...batal, tarik: [...batal.tarik,
                    { tagihanId: t.tagihanId, pembelianId: t.pembelianId, pembagianOngkirId: t.pembagianOngkirId, nomor: t.nomor, dibalik: t.dibalik, jumlah: 0 }] }); }}>
                  <option value="">– pilih –</option>
                  {lain.map((t) => <option key={t.tagihanId} value={t.tagihanId}>{t.jenis === "ongkir" ? "Ongkir " : ""}{t.nomor} ({t.dibalik ? `kredit ${rupiah(-t.sisa)}` : `dibayar ${rupiah(t.dibayar)}`})</option>)}
                </select>
              </label>
            ) : null;
          })()}
          <p>Jumlah ditarik: {rupiah(batal.tarik.reduce((a, x) => a + x.jumlah, 0))}</p>
          <div className="flex gap-2">
            <Tombol varian="bahaya" disabled={sibuk} onClick={() => void kirimBatal(batal, batal.pid!, batal.tarik)}>Batalkan dengan tarik ini</Tombol>
            <Tombol varian="kedua" onClick={() => setBatal(null)}>Tutup</Tombol>
          </div>
        </section>
      ) : null}
      {minta ? (
        <DialogPersetujuan toko={toko} jenisAksi="bayar_supplier" rincian={minta} alasanAwal="Bayar supplier oleh kasir senior" keterangan={`${sup?.supplierNama ?? ""} · ${rupiah(jumlah)}`}
          onTutup={() => setMinta(null)} onDisetujui={(pid) => { const r = minta; setMinta(null); void kirimBayar({ versi: 1, ...r, persetujuan_id: pid }, () => `Pembayaran ${rupiah(Number(r.jumlah))} tercatat`); }} />
      ) : null}
    </div>
  );
}
