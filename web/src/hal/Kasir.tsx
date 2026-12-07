// Kasir (0.1 cashier core; 5; 8.5): the item search, the cart, the customer and tier, discount and
// delivery fee within the store's limits or with an approval, payment by cash, transfer or tempo, save
// (simpan_nota) and print. The device asks, the database decides: the total sent is only `total_tampil`.
import type { Jawaban } from "@pos/kontrak";
import { catatPakai, type RiwayatCari } from "@pos/cari";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useLocation, useNavigate } from "react-router";
import type { NotaLengkap, PelangganToko, TingkatHarga } from "../data/jenis.ts";
import {
  dariMuatan,
  hitungKeranjang,
  type Keranjang,
  keranjangKosong,
  type Metode,
  muatanNota,
  periksaPersetujuan,
  periksaQty,
  tambahBaris,
  tingkatDipakai,
  tingkatSendiri,
} from "../data/keranjang.ts";
import { kunciBaru } from "../data/kirim.ts";
import { angka, qtyMasukan, qtyTampil, rupiah } from "../data/waktu.ts";
import { bacaRiwayatLokal, CariBarang, type CariBarangRef, type PilihanBarang, simpanRiwayatLokal } from "../komponen/CariBarang.tsx";
import { useKirim } from "../komponen/kirim.ts";
import { DialogPersetujuan } from "../komponen/Persetujuan.tsx";
import { InputUang, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";
import { PESAN_KODE } from "@pos/kontrak";

const PESAN_QTY: Record<string, string> = {
  QTY_HARUS_BULAT: PESAN_KODE.QTY_HARUS_BULAT ?? "Qty harus bulat",
  QTY_PECAHAN_TIDAK_VALID: PESAN_KODE.QTY_PECAHAN_TIDAK_VALID ?? "Qty pecahan tidak valid",
  QTY_TIDAK_VALID: PESAN_KODE.QTY_TIDAK_VALID ?? "Qty tidak valid",
};

type Dialog =
  | { jenis: "diskon" | "ongkir" | "tingkat_murah" | "tempo_lewat"; rincian: Record<string, unknown>; ket: string }
  | { jenis: "harga_manual"; baris: number; rincian: Record<string, unknown>; ket: string };

/** Customer picker: DaftarPelanggan of the cart's store (8.2), Umum when none. */
function PilihPelanggan({ toko, pelanggan, ubah }: { toko: string; pelanggan: PelangganToko | null; ubah: (p: PelangganToko | null) => void }) {
  const { adapter } = useApp();
  const [cari, setCari] = useState("");
  const [daftar, setDaftar] = useState<PelangganToko[]>([]);
  const [buka, setBuka] = useState(false);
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
      <div className="flex items-center gap-2">
        <span className="text-sm">Pelanggan:</span>
        <span className="font-semibold" data-testid="pelanggan">{pelanggan?.nama ?? "Umum"}</span>
        <Tombol varian="kedua" className="px-2 py-1" onClick={() => setBuka(!buka)}>Ganti</Tombol>
        {pelanggan ? <Tombol varian="kedua" className="px-2 py-1" onClick={() => ubah(null)}>Umum</Tombol> : null}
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

export function Kasir() {
  const { katalog, saya, tokoJual, putus, aturCetakan, perangkat, adapter, tandaiKoneksi } = useApp();
  const kirim = useKirim();
  const navigate = useNavigate();
  const lokasi = useLocation();
  useSyncExternalStore((f) => katalog.dengar(f), () => katalog.nomorVersi);
  const cariRef = useRef<CariBarangRef>(null);
  const uid = saya?.uid ?? "";
  const [riwayat, setRiwayat] = useState<RiwayatCari>(() => bacaRiwayatLokal(uid));
  const [k, setK] = useState<Keranjang>(() => keranjangKosong(kunciBaru()));
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [periksa, setPeriksa] = useState(false);
  const [sibuk, setSibuk] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [berubah, setBerubah] = useState<Set<number>>(new Set());
  const [memuat, setMemuat] = useState(true);
  const [galatKatalog, setGalatKatalog] = useState<string | null>(null);

  const tokoIds = useMemo(() => tokoJual.map((t) => t.toko.id), [tokoJual]);
  const tokoCart = k.baris[0]?.tokoId ?? tokoIds[0] ?? null;
  const anggotaCart = tokoJual.find((t) => t.toko.id === tokoCart) ?? null;
  const badge = tokoJual.length > 1 ? Object.fromEntries(tokoJual.map((t) => [t.toko.id, t.toko.kode])) : null;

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

  // A held cart sent from the Ditahan screen.
  useEffect(() => {
    const st = lokasi.state as { keranjang?: Record<string, unknown>; toko?: string } | null;
    if (st?.keranjang && st.toko) {
      const baru = dariMuatan(st.keranjang, kunciBaru(), st.toko);
      const pid = st.keranjang.pelanggan_id as string | null;
      setK(baru);
      if (pid) adapter.daftarPelanggan(st.toko, "", 200, 0).then((d) => {
        const p = d.find((x) => x.pelangganId === pid);
        if (p) setK((x) => ({ ...x, pelanggan: p }));
      }).catch(() => undefined);
      navigate(".", { replace: true, state: null });
    }
  }, [lokasi.state, adapter, navigate]);

  const satuanDari = useCallback((id: string) => katalog.barisSatuan(id), [katalog]);
  const h = hitungKeranjang(k, satuanDari);
  const perlu = anggotaCart ? periksaPersetujuan(k, anggotaCart.toko, h, satuanDari) : null;
  const tingkat = tingkatDipakai(k);
  const galatBaris = k.baris.map((b) => {
    const s = satuanDari(b.satuanJualId);
    return s ? periksaQty(b.qty, s) : "SATUAN_TIDAK_VALID";
  });
  const kembalian = k.metode === "tunai" && k.uangDiterima !== null ? k.uangDiterima - h.total : null;
  const cartDuaToko = new Set(k.baris.map((b) => b.tokoId)).size > 1;

  const ubahK = (f: (x: Keranjang) => Keranjang) => {
    setK(f);
    setTolak(null);
  };

  const pilih = (p: PilihanBarang) => {
    const qty = p.qty ?? "1";
    ubahK((x) => ({ ...x, baris: tambahBaris(x.baris, { barangId: p.item.id, satuanJualId: p.satuan.satuanJualId, tokoId: p.item.tokoId, qty }) }));
    const r = catatPakai(riwayat, p.item.id);
    setRiwayat(r);
    simpanRiwayatLokal(uid, r);
  };

  const bersih = () => {
    setK(keranjangKosong(kunciBaru()));
    setTolak(null);
    setInfo(null);
    setPeriksa(false);
    setBerubah(new Set());
    cariRef.current?.fokus();
  };

  const selesai = (nota: NotaLengkap, peringatan: Jawaban["peringatan"]) => {
    const pcs = peringatan.map((p) => p.pesan).join("; ");
    aturCetakan({ jenis: "nota", nota, salinan: anggotaCart?.toko.salinanCetak ?? 1, kembaliKe: "/kasir" });
    bersih();
    if (pcs) setInfo(pcs);
    navigate("/cetak");
  };

  const simpan = async () => {
    if (!anggotaCart || !k.baris.length || sibuk) return;
    setTolak(null);
    setInfo(null);
    if (cartDuaToko) return setInfo("Keranjang berisi barang dua toko; simpan per toko (dua nota) mulai 1 Feb");
    if (galatBaris.some(Boolean)) return setInfo("Perbaiki qty yang ditandai merah");
    if (h.galat) return setInfo(PESAN_KODE[h.galat] ?? h.galat);
    if (k.metode === "tunai" && k.uangDiterima !== null && k.uangDiterima < h.total) return setInfo(PESAN_KODE.UANG_KURANG ?? "Uang kurang");
    if (k.metode === "transfer" && !k.referensi.trim()) return setInfo("Isi referensi transfer");
    setSibuk(true);
    // a phone or tablet puts the nota on the PC's print list; the PC prints directly (5.1 minta_cetak)
    const mintaCetak = perangkat !== "PC kasir";
    const m = muatanNota(k, h, { mintaCetak, perangkat });
    const hsl = await kirim<{ nota: NotaLengkap; antrian_cetak_id: string | null }>("simpan_nota", anggotaCart.toko.id, k.kunci, m);
    setSibuk(false);
    if (hsl.jenis === "masuk_ulang") return setInfo("Masuk ulang");
    if (hsl.jenis === "periksa") return setPeriksa(true);
    const j = hsl.jawaban;
    if (j.ok && j.data) return selesai(j.data.nota, j.peringatan);
    setTolak(j);
    if (j.kode === "HARGA_BERUBAH") {
      // ask KatalogKasirSejak at once, put the database's prices on the lines, the cashier saves again (same key)
      await katalog.segarkan(anggotaCart.toko.id).catch(() => undefined);
      const r = (j.rincian ?? {}) as { baris?: { no_baris: number; harga_satuan: number }[] };
      setBerubah(new Set((r.baris ?? []).filter((b, i) => b.harga_satuan !== h.harga[i]?.harga).map((b) => b.no_baris - 1)));
    } else if (["STOK_TIDAK_CUKUP", "BARANG_NONAKTIF", "SATUAN_TIDAK_VALID", "HARGA_TIDAK_ADA"].includes(j.kode)) {
      await katalog.segarkan(anggotaCart.toko.id).catch(() => undefined);
    }
  };

  const periksaNota = async () => {
    if (!anggotaCart) return;
    try {
      const notas = await adapter.notaByKunci(anggotaCart.toko.id, k.kunci);
      tandaiKoneksi(false);                // the read worked: Simpan (same key) is offered again
      if (notas[0]) return selesai(notas[0], []);
      const slip = await adapter.jawabanAksi(anggotaCart.toko.id, k.kunci);
      const ok = slip.map((x) => x.jawaban as Jawaban<{ nota: NotaLengkap }>).find((x) => x?.ok && x.data);
      if (ok?.data) return selesai(ok.data.nota, ok.peringatan);
      setPeriksa(false);
      setInfo("Nota belum tersimpan. Tekan Simpan lagi (kunci yang sama).");
    } catch {
      tandaiKoneksi(true);
      setInfo("Tidak ada koneksi");
    }
  };

  const tahan = async () => {
    if (!anggotaCart || !k.baris.length) return;
    const nama = window.prompt("Nama untuk nota ditahan (mis. nama pembeli)", k.pelanggan?.nama ?? "")?.trim();
    if (!nama) return;
    const m = { ...muatanNota(k, h, { mintaCetak: false, perangkat }) } as Record<string, unknown>;
    delete m.versi;
    const hsl = await kirim("tahan_nota", anggotaCart.toko.id, kunciBaru(), { versi: 1, nama_tahan: nama.slice(0, 40), keranjang: m });
    if (hsl.jenis === "jawaban" && hsl.jawaban.ok) {
      bersih();
      setInfo(`Nota ditahan: ${nama}`);
    } else if (hsl.jenis === "jawaban") setTolak(hsl.jawaban);
    else setInfo("Tidak ada koneksi");
  };

  // F9 saves, F8 holds (keyboard only, 8.5.5); Escape returns to the search box.
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (dialog) return;
      if (e.key === "F9") { e.preventDefault(); void simpan(); }
      else if (e.key === "Escape" && !(e.target instanceof HTMLInputElement && e.target.getAttribute("aria-label") === "Cari barang")) cariRef.current?.fokus();
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  });

  if (!tokoJual.length) {
    return <PesanInfo warna="kuning">Belum ada toko yang mulai berjualan untuk akun ini.</PesanInfo>;
  }

  const disetujui = (id: string) => {
    const d = dialog!;
    if (d.jenis === "diskon") ubahK((x) => ({ ...x, persetujuanDiskonId: id }));
    else if (d.jenis === "ongkir") ubahK((x) => ({ ...x, persetujuanOngkirId: id }));
    else if (d.jenis === "tingkat_murah") ubahK((x) => ({ ...x, persetujuanTingkatId: id }));
    else if (d.jenis === "tempo_lewat") ubahK((x) => ({ ...x, persetujuanTempoId: id }));
    else if (d.jenis === "harga_manual") {
      const no = d.baris;
      ubahK((x) => ({ ...x, baris: x.baris.map((b, i) => (i === no && b.hargaManual ? { ...b, hargaManual: { ...b.hargaManual, persetujuanId: id } } : b)) }));
    }
    setDialog(null);
    cariRef.current?.fokus();
  };

  const masihPerlu = perlu && (perlu.diskon || perlu.ongkir || perlu.tingkat || (perlu.tempo && perlu.tempo !== "TEMPO_PERLU_PELANGGAN") || perlu.hargaManual.length > 0);
  const bisaSimpan = !!k.baris.length && !sibuk && !putus && !masihPerlu && perlu?.tempo !== "TEMPO_PERLU_PELANGGAN";

  return (
    <div className="grid h-[calc(100vh-7rem)] grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex min-h-0 flex-col gap-2">
        {memuat ? <PesanInfo>Memuat katalog…</PesanInfo> : null}
        {galatKatalog ? <PesanInfo warna="kuning">{galatKatalog}</PesanInfo> : null}
        <CariBarang ref={cariRef} uid={uid} tingkat={tingkat} tokoDicari={tokoIds} tokoBadge={badge} onPilih={pilih} riwayat={riwayat} ubahRiwayat={setRiwayat} />
        <div><Tombol varian="kedua" className="text-xs" onClick={() => segarkan(true)}>Muat ulang katalog</Tombol></div>
      </div>

      <section aria-label="Keranjang" className="flex min-h-0 flex-col gap-2 rounded border border-slate-200 bg-white p-3">
        {anggotaCart ? <PilihPelanggan toko={anggotaCart.toko.id} pelanggan={k.pelanggan} ubah={(p) => ubahK((x) => ({
          ...x, pelanggan: p, tingkat: null, persetujuanTingkatId: null, persetujuanTempoId: null, jenisNota: p?.jenisNotaBiasa ?? "eceran",
        }))} /> : null}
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
            <input type="checkbox" checked={k.jenisNota === "faktur_pajak"} onChange={(e) => ubahK((x) => ({ ...x, jenisNota: e.target.checked ? "faktur_pajak" : "eceran" }))} />
            Faktur pajak
          </label>
          {perlu?.tingkat ? <Tombol varian="kedua" className="px-2 py-1" onClick={() => setDialog({ jenis: "tingkat_murah", rincian: { total_tampil: h.total, tingkat_harga: k.tingkat }, ket: `Tingkat ${k.tingkat} lebih murah dari tingkat pelanggan` })}>Tingkat: perlu persetujuan</Tombol> : null}
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b text-left text-xs text-slate-500"><th>Barang</th><th className="w-20">Qty</th><th>Satuan</th><th className="text-right">Harga</th><th className="text-right">Jumlah</th><th /></tr></thead>
            <tbody>
              {k.baris.map((b, i) => {
                const s = satuanDari(b.satuanJualId);
                const barang = katalog.barang(b.barangId);
                const semua = katalog.satuan(b.barangId);
                const hg = h.harga[i]!;
                const g = galatBaris[i];
                return (
                  <tr key={`${b.satuanJualId}-${i}`} className={`border-b ${berubah.has(i) ? "bg-amber-50" : ""}`} data-testid="baris-keranjang">
                    <td className="py-1">
                      <div>{barang?.nama ?? s?.nama ?? "?"}</div>
                      {g ? <div className="text-xs text-red-600">{PESAN_QTY[g] ?? PESAN_KODE[g] ?? g}</div> : null}
                      {berubah.has(i) ? <div className="text-xs text-amber-700">harga berubah</div> : null}
                      {b.hargaManual && !b.hargaManual.persetujuanId ? (
                        <button type="button" className="text-xs text-blue-700 underline" onClick={() => setDialog({ jenis: "harga_manual", baris: i, rincian: { total_tampil: h.total, baris: i + 1, barang_id: b.barangId, satuan_jual_id: b.satuanJualId, harga: b.hargaManual!.harga }, ket: `Harga manual ${rupiah(b.hargaManual!.harga)}` })}>Harga manual: perlu persetujuan</button>
                      ) : null}
                    </td>
                    <td>
                      <input aria-label={`Qty baris ${i + 1}`} className={`w-16 rounded border px-1 text-right ${g ? "border-red-500" : "border-slate-300"}`}
                        defaultValue={qtyTampil(b.qty)} key={b.qty}
                        onBlur={(e) => {
                          const q = qtyMasukan(e.target.value);
                          if (q) ubahK((x) => ({ ...x, baris: x.baris.map((y, j) => (j === i ? { ...y, qty: q } : y)) }));
                          else e.target.value = qtyTampil(b.qty);
                        }}
                        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
                    </td>
                    <td>
                      <select aria-label={`Satuan baris ${i + 1}`} className="rounded border border-slate-300" value={b.satuanJualId}
                        onChange={(e) => ubahK((x) => ({ ...x, baris: x.baris.map((y, j) => (j === i ? { ...y, satuanJualId: e.target.value } : y)) }))}>
                        {semua.map((u) => <option key={u.satuanJualId} value={u.satuanJualId}>{u.satuan}</option>)}
                      </select>
                    </td>
                    <td className="text-right">
                      <button type="button" title="Harga manual (perlu persetujuan)" className="hover:underline" onClick={() => {
                        const t = window.prompt("Harga manual per satuan (perlu persetujuan)", String(hg.harga));
                        const n = t === null ? null : Number(t.replace(/\./g, ""));
                        if (n !== null && Number.isSafeInteger(n) && n >= 0) ubahK((x) => ({ ...x, baris: x.baris.map((y, j) => (j === i ? { ...y, hargaManual: { harga: n, persetujuanId: null } } : y)) }));
                      }}>{angka(hg.harga)}</button>
                      {hg.standar ? <span className="ml-1 text-xs text-slate-500">std</span> : null}
                    </td>
                    <td className="text-right">{angka(Number((BigInt(Math.round(Number(b.qty) * 1000)) * BigInt(hg.harga) + 500n) / 1000n))}</td>
                    <td><button type="button" aria-label={`Hapus baris ${i + 1}`} className="px-1 text-red-600" onClick={() => ubahK((x) => ({ ...x, baris: x.baris.filter((_, j) => j !== i) }))}>✕</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!k.baris.length ? <div className="p-4 text-center text-slate-400">Keranjang kosong</div> : null}
        </div>

        <div className="grid grid-cols-2 gap-2 border-t pt-2">
          <div className="flex flex-col gap-1">
            <InputUang id="diskon" label="Diskon nota" nilai={k.diskon} ubah={(n) => ubahK((x) => ({ ...x, diskon: n, persetujuanDiskonId: null }))} />
            {perlu?.diskon ? <Tombol varian="kedua" className="px-2 py-1 text-xs" onClick={() => setDialog({ jenis: "diskon", rincian: { total_tampil: h.total, jumlah: k.diskon, subtotal: h.subtotal }, ket: `Diskon ${rupiah(k.diskon)} dari ${rupiah(h.subtotal)}` })}>Diskon: perlu persetujuan</Tombol> : null}
            {k.persetujuanDiskonId ? <span className="text-xs text-green-700">Diskon disetujui</span> : null}
          </div>
          <div className="flex flex-col gap-1">
            <InputUang id="ongkir" label="Ongkos kirim" nilai={k.ongkir} ubah={(n) => ubahK((x) => ({ ...x, ongkir: n, persetujuanOngkirId: null }))} />
            {anggotaCart && anggotaCart.toko.ongkirCepat > 0 ? <Tombol varian="kedua" className="px-2 py-1 text-xs" onClick={() => ubahK((x) => ({ ...x, ongkir: anggotaCart.toko.ongkirCepat, persetujuanOngkirId: null }))}>Ongkir {angka(anggotaCart.toko.ongkirCepat)}</Tombol> : null}
            {perlu?.ongkir ? <Tombol varian="kedua" className="px-2 py-1 text-xs" onClick={() => setDialog({ jenis: "ongkir", rincian: { total_tampil: h.total, ongkir: k.ongkir }, ket: `Ongkir ${rupiah(k.ongkir)}` })}>Ongkir: perlu persetujuan</Tombol> : null}
          </div>
        </div>

        <div className="flex items-baseline justify-between border-t pt-2">
          <span className="text-sm text-slate-600">Subtotal {rupiah(h.subtotal)}</span>
          <span className="text-2xl font-bold" data-testid="total">Total {rupiah(h.total)}</span>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          {(["tunai", "transfer", "tempo"] as Metode[]).map((m) => {
            const mati = (m === "transfer" && !anggotaCart?.toko.transferAktif) || (m === "tempo" && !anggotaCart?.toko.tempoAktif);
            return <Tombol key={m} varian={k.metode === m ? "utama" : "kedua"} disabled={mati} onClick={() => ubahK((x) => ({ ...x, metode: m }))}>{m === "tunai" ? "Tunai" : m === "transfer" ? "Transfer" : "Tempo"}</Tombol>;
          })}
          {k.metode === "tunai" ? (
            <div className="flex items-end gap-2">
              <InputUang id="diterima" label="Uang diterima" nilai={k.uangDiterima ?? 0} ubah={(n) => ubahK((x) => ({ ...x, uangDiterima: n || null }))} />
              <div className="text-sm">Kembali <b data-testid="kembalian">{kembalian !== null ? rupiah(kembalian) : "-"}</b></div>
            </div>
          ) : null}
          {k.metode === "transfer" ? (
            <label className="flex flex-col text-sm">Referensi
              <input aria-label="Referensi transfer" maxLength={100} className="rounded border border-slate-300 px-2 py-1" value={k.referensi} onChange={(e) => ubahK((x) => ({ ...x, referensi: e.target.value }))} />
            </label>
          ) : null}
          {k.metode === "tempo" && perlu?.tempo ? (
            perlu.tempo === "TEMPO_PERLU_PELANGGAN" ? <span className="text-sm text-red-600">{PESAN_KODE.TEMPO_PERLU_PELANGGAN}</span>
              : <Tombol varian="kedua" onClick={() => setDialog({ jenis: "tempo_lewat", rincian: { total_tampil: h.total, pelanggan_id: k.pelanggan?.pelangganId, saldo: k.pelanggan?.saldoTempo, limit: k.pelanggan?.limitTempo }, ket: PESAN_KODE[perlu.tempo!] ?? String(perlu.tempo) })}>Tempo: perlu persetujuan</Tombol>
          ) : null}
        </div>

        <label className="text-sm">Catatan <input aria-label="Catatan nota" maxLength={200} className="w-full rounded border border-slate-300 px-2 py-1" value={k.catatan} onChange={(e) => ubahK((x) => ({ ...x, catatan: e.target.value }))} /></label>

        {info ? <PesanInfo warna="kuning">{info}</PesanInfo> : null}
        <PesanTolak jawaban={tolak} />
        {periksa ? (
          <PesanInfo warna="kuning">
            Hasil simpan belum diketahui. <Tombol onClick={periksaNota}>Periksa nota ini</Tombol>
          </PesanInfo>
        ) : null}
        <div className="flex gap-2">
          <Tombol className="flex-1 py-3 text-lg" disabled={!bisaSimpan} onClick={simpan}>{sibuk ? "Menyimpan…" : "Simpan (F9)"}</Tombol>
          <Tombol varian="kedua" disabled={!k.baris.length || putus} onClick={tahan}>Tahan</Tombol>
          <Tombol varian="kedua" onClick={bersih}>Kosongkan</Tombol>
        </div>
      </section>

      {dialog && anggotaCart ? (
        <DialogPersetujuan toko={anggotaCart.toko.id} jenisAksi={dialog.jenis} rincian={dialog.rincian} keterangan={dialog.ket}
          onDisetujui={disetujui} onTutup={() => { setDialog(null); cariRef.current?.fokus(); }} />
      ) : null}
    </div>
  );
}
