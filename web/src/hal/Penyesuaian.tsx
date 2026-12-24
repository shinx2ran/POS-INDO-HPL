// Penyesuaian stok (4.5 sesuaikan_stok, 4.7; decision 276): a kasir senior or the owner adds goods to, or takes goods
// off, one item's stock, in the item's base unit, with a reason and an approval of the owner (kind penyesuaian_stok).
// The screen moves no quantity itself: it asks for the approval (DialogPersetujuan), sends sesuaikan_stok under ONE
// request key per intent (komponen/niat.ts: kept after a refusal, ended at ok, frozen when the outcome is unknown)
// and shows what the database answered. The approval is bound to the item, the direction, the quantity and the
// Toqoo-return flag, so a change of any of them drops the approval held here; one approval serves one adjustment.
// A request whose outcome is unknown survives leaving the screen (useNiat `simpan`): it comes back frozen, with a line
// naming the adjustment, until "Kirim ulang" or "Periksa" settles it. A frozen request is never dropped by the screen:
// "Kirim ulang" sends the same request under the same key (the stored answer comes back, or it is done once, or it is
// refused, which frees the form), and a "Periksa" that finds nothing only says the resend is safe. While a send or a
// check is on its way (also one started by a screen that was left) both buttons are off. A refusal of a restored
// request keeps naming it. While the earlier send is still on its way the banner says so instead of naming the
// frozen request (decision 281). An ok answer that arrived while the screen was closed was kept with the request
// (niat.ts `hasilTertunda`): the next time the screen is opened it shows that result ("Penyesuaian tercatat: …")
// as a finished one, once, and drops it.
// Cost (biaya per satuan, nilai) is the owner's: the database leaves it out of a senior's answer.
import { catatPakai, type RiwayatCari } from "@pos/cari";
import { type DataSesuaikanStok, type Jawaban, PESAN_KODE } from "@pos/kontrak";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ItemKatalog } from "../data/katalog.ts";
import { qtyKaliIsi, qtyMasukan, qtyTampil, rupiah, uangMasukan } from "../data/waktu.ts";
import { bacaRiwayatLokal, CariBarang, type PilihanBarang, simpanRiwayatLokal } from "../komponen/CariBarang.tsx";
import { type HasilTulis, useNiat } from "../komponen/niat.ts";
import { DialogPersetujuan } from "../komponen/Persetujuan.tsx";
import { Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { KotakQty } from "../komponen/KotakQty.tsx";
import { KotakUang } from "../komponen/KotakUang.tsx";
import { useApp } from "../konteks.tsx";

const NAMA = "sesuaikan";
type Arah = "tambah" | "kurang";

/** What was sent, kept to show the answer (also after "Periksa" finds an answer that arrived while the screen waited). */
interface Terkirim { barangId: string; kode: string; nama: string; satuan: string; arah: Arah; qty: string }
interface Hasil { terkirim: Terkirim; data: DataSesuaikanStok; peringatan: Jawaban["peringatan"]; pemilik: boolean }

/** The screen is for a kasir senior and the owner (4.5: the roles of sesuaikan_stok); the database refuses anyone else as well. */
export function HalPenyesuaian() {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  if (tokoAktif.peran !== "kasir_senior" && tokoAktif.peran !== "pemilik") {
    return <PesanInfo warna="kuning">Halaman penyesuaian stok hanya untuk kasir senior dan pemilik.</PesanInfo>;
  }
  return <Penyesuaian key={tokoAktif.toko.id} toko={tokoAktif.toko.id} pemilik={tokoAktif.peran === "pemilik"} />;
}

function Penyesuaian({ toko, pemilik }: { toko: string; pemilik: boolean }) {
  const { katalog, saya } = useApp();
  const niat = useNiat(toko, { simpan: "penyesuaian", tutupSetelahOk: "sampai-bersih", simpanTolak: true });
  useSyncExternalStore((f) => katalog.dengar(f), () => katalog.nomorVersi);
  const uid = saya?.uid ?? "";
  const [riwayat, setRiwayat] = useState<RiwayatCari>(() => bacaRiwayatLokal(uid));
  const [memuat, setMemuat] = useState(true);
  const [galatKatalog, setGalatKatalog] = useState<string | null>(null);
  const [itemId, setItemId] = useState<string | null>(null);
  const [arah, setArah] = useState<Arah>("tambah");
  const [qtyTeks, setQtyTeks] = useState("");
  const [alasan, setAlasan] = useState("");
  const [retur, setRetur] = useState(false);
  const [biayaTeks, setBiayaTeks] = useState("");
  /** what the search pick did to the quantity: the unit it was picked in, and when it could not be converted */
  const [catatanSatuan, setCatatanSatuan] = useState<{ pilih: string | null; galat: string | null }>({ pilih: null, galat: null });
  /** the approval held for the sidik it was asked for */
  const [setuju, setSetuju] = useState<{ id: string; sidik: string } | null>(null);
  /** the held approval was dropped because what it is bound to changed */
  const [diganti, setDiganti] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [hasil, setHasil] = useState<Hasil | null>(null);
  /** the adjustment a restored request was for, kept to name it beside the database's refusal of "Kirim ulang" */
  const [ditolak, setDitolak] = useState<Terkirim | null>(null);
  const terkirim = useRef<Terkirim | null>(null);
  // an answer that comes after the user has left this screen is not shown
  const hidup = useRef(true);
  useEffect(() => {
    hidup.current = true;
    return () => { hidup.current = false; };
  }, []);

  // an ok answer that arrived while this screen was closed (decision 281): shown once as a finished result, then dropped
  useEffect(() => {
    const x = niat.hasilTertunda(NAMA);
    if (!x) return;
    niat.buangHasilTertunda(NAMA);
    const j = x.jawaban as Jawaban<DataSesuaikanStok>;
    const t = x.tampil as Terkirim | undefined;
    if (x.tolak) {
      // [rev 3.56] a refusal that landed meanwhile: told with the adjustment it was about (the form is empty now)
      setTolak(j);
      return setDitolak(t ?? null);
    }
    if (t && j.data) setHasil({ terkirim: t, data: j.data, peringatan: j.peringatan ?? [], pemilik });
    // once, when the screen is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let batal = false;
    void (async () => {
      try {
        await katalog.pastikan(toko);
        if (!batal) setGalatKatalog(null);
      } catch {
        if (!batal) setGalatKatalog("Katalog tidak bisa dimuat");
      } finally {
        if (!batal) setMemuat(false);
      }
    })();
    return () => { batal = true; };
  }, [katalog, toko]);

  const item: ItemKatalog | null = itemId ? katalog.barang(itemId) : null;
  const stokTeks = itemId ? (katalog.satuan(itemId)[0]?.stokDasar ?? "0") : "0";
  const qty = qtyMasukan(qtyTeks);
  const returKirim = arah === "tambah" && retur;
  /** what the approval is bound to (the database compares the same four things at use) */
  const sidik = item && qty ? JSON.stringify([item.id, arah, qty, returKirim]) : null;
  const setujuAda = setuju && setuju.sidik === sidik ? setuju : null;
  const beku = niat.tidakPasti(NAMA);
  // the approval is bound to the four things in `sidik`: when one of them changes, the held approval goes
  useEffect(() => {
    if (setuju && setuju.sidik !== sidik) {
      setSetuju(null);
      setDiganti(true);
    }
  }, [setuju, sidik]);

  const rincian = useMemo(() => (item && qty ? { barang_id: item.id, arah, qty, retur_toqoo: returKirim } : null), [item, arah, qty, returKirim]);

  const ubahBentuk = () => { setTolak(null); setDitolak(null); setInfo(null); };

  const pilihBarang = (p: PilihanBarang) => {
    const r = catatPakai(riwayat, p.item.id);
    setRiwayat(r);
    simpanRiwayatLokal(uid, r);
    setItemId(p.item.id);
    // the box is in the base unit: a quantity picked in another unit (2* and the dus) is multiplied by that unit's isi
    const dasar = p.item.satuanDasar;
    const perSatuan = p.satuan.satuan !== dasar;
    let galat: string | null = null;
    let pilih: string | null = null;
    if (p.qty) {
      const q = p.qty.replace(",", ".");
      const hitung = perSatuan ? qtyKaliIsi(q, p.satuan.isi) : q;
      if (hitung) {
        setQtyTeks(qtyTampil(hitung));
        // said only when a quantity was really converted
        if (perSatuan) pilih = `Dipilih per ${p.satuan.satuan} (isi ${qtyTampil(p.satuan.isi)} ${dasar}): jumlah diubah ke ${dasar}`;
      } else {
        setQtyTeks("");
        galat = `Jumlah ditulis dalam satuan dasar (${dasar})`;
      }
    } else if (perSatuan) {
      // no quantity was given, so nothing was converted: a number left in the box was for another item
      setQtyTeks("");
      galat = `Jumlah ditulis dalam satuan dasar (${dasar})`;
    }
    setCatatanSatuan({ pilih, galat });
    ubahBentuk();
  };
  const gantiBarang = () => { setItemId(null); setSetuju(null); setDiganti(false); setCatatanSatuan({ pilih: null, galat: null }); ubahBentuk(); };
  const pilihArah = (a: Arah) => {
    setArah(a);
    if (a === "kurang") { setRetur(false); setBiayaTeks(""); }
    ubahBentuk();
  };

  /** The checks the device can make; the database decides all of them again. */
  const periksaForm = (): string | null => {
    if (!item) return "Pilih barang dulu";
    if (!qtyTeks.trim()) return "Jumlah wajib diisi";
    if (!qty) return "Jumlah harus lebih dari 0, paling banyak 1 angka di belakang koma";
    if (!item.qtyPecahanBoleh && qty.includes(".")) return "Jumlah harus bilangan bulat";
    // the database's step is 0,1 (4.5, QTY_PECAHAN_TIDAK_VALID); qtyMasukan has dropped trailing zeros
    if ((qty.split(".")[1]?.length ?? 0) > 1) return PESAN_KODE.QTY_PECAHAN_TIDAK_VALID ?? "Pecahan paling kecil 0,1";
    if (!alasan.trim()) return "Alasan wajib diisi";
    if (arah === "kurang" && Number(qty) > Number(stokTeks)) return `Stok tidak cukup (tersedia ${qtyTampil(Number(stokTeks) > 0 ? stokTeks : "0")} ${item.satuanDasar})`;
    // "Rp" or "." is not a cost: uangMasukan would read it as 0, which would be sent as a real cost of 0
    if (pemilik && arah === "tambah" && biayaTeks.trim() && (!/[0-9]/.test(biayaTeks) || uangMasukan(biayaTeks) === null)) return "Biaya per satuan harus berupa angka rupiah";
    return null;
  };

  const urus = (h: HasilTulis<DataSesuaikanStok>) => {
    if (h.jenis === "ok") {
      // what was sent: kept here, or (after leaving the screen) the copy the intent kept
      const t = terkirim.current ?? (niat.tampilnya(NAMA) as Terkirim | undefined) ?? null;
      niat.selesai(NAMA);
      setTolak(null);
      setInfo(null);
      setSetuju(null);
      setDiganti(false);
      if (hidup.current && t && h.jawaban.data) setHasil({ terkirim: t, data: h.jawaban.data, peringatan: h.jawaban.peringatan, pemilik });
    } else if (h.jenis === "tolak") {
      setTolak(h.jawaban);
      // an approval the database will not take again must be asked for anew; one not yet decided is kept, to send again
      if (h.jawaban.kode.startsWith("PERSETUJUAN_") && h.jawaban.kode !== "PERSETUJUAN_BELUM_DIPUTUSKAN") setSetuju(null);
    } else if (h.jenis === "masuk_ulang") setInfo("Masuk ulang");
    // "periksa": the intent is frozen; the banner below offers the same request again
  };

  const kirim = async (persetujuanId: string) => {
    if (!item || !qty || !sidik || niat.tertutup(NAMA)) return;
    ubahBentuk();
    terkirim.current = { barangId: item.id, kode: item.kode, nama: item.nama, satuan: item.satuanDasar, arah, qty };
    const biaya = pemilik && arah === "tambah" && biayaTeks.trim() ? uangMasukan(biayaTeks) : null;
    urus(await niat.tulis<DataSesuaikanStok>(NAMA, "sesuaikan_stok", {
      versi: 1, barang_id: item.id, arah, qty, alasan: alasan.trim(), biaya_satuan: biaya, retur_toqoo: returKirim, persetujuan_id: persetujuanId,
    }, terkirim.current));
  };

  const mintaSetuju = () => {
    ubahBentuk();
    const salah = periksaForm();
    if (salah) return setInfo(salah);
    setDialog(true);
  };
  const simpan = () => {
    ubahBentuk();
    const salah = periksaForm();
    if (salah) return setInfo(salah);
    if (setujuAda) void kirim(setujuAda.id);
  };
  const disetujui = (id: string) => {
    setDialog(false);
    if (!sidik) return;
    setSetuju({ id, sidik });
    setDiganti(false);
    void kirim(id);
  };

  const ulang = async () => {
    setInfo(null);
    // the pending line is kept for a refusal of this send (the form is not on screen to name the adjustment)
    const t = (niat.tampilnya(NAMA) as Terkirim | undefined) ?? null;
    const h = await niat.ulang<DataSesuaikanStok>(NAMA, "sesuaikan_stok");
    if (h.jenis === "tolak" && hidup.current) setDitolak(t);
    urus(h);
  };
  /** After an unknown outcome: what the database stored under the kept key. */
  const periksa = async () => {
    setInfo(null);
    try {
      const j = (await niat.periksa(NAMA)) as Jawaban<DataSesuaikanStok> | null | "sibuk";
      // a send is on its way (the buttons are off then): nothing is asked, nothing is said
      if (j === "sibuk") return;
      if (j?.data) return urus({ jenis: "ok", jawaban: j });
      setInfo("Belum tercatat di server. Aman dikirim ulang (permintaan yang sama).");
    } catch {
      setInfo("Tidak ada koneksi");
    }
  };

  const baru = () => {
    setHasil(null);
    setItemId(null);
    setArah("tambah");
    setQtyTeks("");
    setAlasan("");
    setRetur(false);
    setBiayaTeks("");
    setCatatanSatuan({ pilih: null, galat: null });
    setSetuju(null);
    setDiganti(false);
    setTolak(null);
    setInfo(null);
    setDitolak(null);
    terkirim.current = null;
  };

  if (hasil) return <HasilPenyesuaian hasil={hasil} stokTeks={katalog.satuan(hasil.terkirim.barangId)[0]?.stokDasar ?? null} onBaru={baru} />;

  const tertunda = beku ? (niat.tampilnya(NAMA) as Terkirim | undefined) : undefined;
  const ditolakTampil = !beku && tolak ? ditolak : null;
  const ringkas = (t: Terkirim) => `${t.nama} (${t.kode}), ${t.arah === "tambah" ? "tambah" : "kurang"} ${qtyTampil(t.qty)} ${t.satuan}.`;
  const tersedia = tolak?.kode === "STOK_TIDAK_CUKUP" ? (tolak.rincian as { tersedia?: string } | null)?.tersedia : undefined;

  return (
    <div className="flex max-w-3xl flex-col gap-3">
      <Judul>Penyesuaian stok</Judul>
      {galatKatalog ? <PesanInfo warna="kuning">{galatKatalog}</PesanInfo> : null}
      {memuat && !galatKatalog ? <p className="text-slate-500">Memuat katalog…</p> : null}

      <section aria-label="Form penyesuaian" className="flex flex-col gap-3 rounded bg-white p-3">
        {!item && beku ? null : !item ? (
          <CariBarang uid={uid} tingkat="standar" tokoDicari={[toko]} tokoBadge={null} onPilih={pilihBarang} riwayat={riwayat} ubahRiwayat={setRiwayat} />
        ) : (
          <div aria-label="Barang dipilih" role="group" className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 p-2">
            <div>
              <div className="font-semibold">{item.nama}</div>
              <div className="text-sm text-slate-600">{item.kode} · satuan dasar {item.satuanDasar} · stok sekarang <span data-testid="stok-sekarang" className="font-semibold">{qtyTampil(stokTeks)}</span> {item.satuanDasar}</div>
            </div>
            <Tombol varian="kedua" disabled={beku || niat.sibuk} onClick={gantiBarang}>Ganti barang</Tombol>
          </div>
        )}

        <fieldset disabled={beku || niat.sibuk} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <fieldset className="flex items-center gap-4 sm:col-span-2">
            <legend className="text-sm">Arah</legend>
            <label className="flex items-center gap-1 text-sm">
              <input type="radio" name="arah" checked={arah === "tambah"} onChange={() => pilihArah("tambah")} />Tambah
            </label>
            <label className="flex items-center gap-1 text-sm">
              <input type="radio" name="arah" checked={arah === "kurang"} onChange={() => pilihArah("kurang")} />Kurang
            </label>
          </fieldset>
          <label className="flex flex-col text-sm">Jumlah{item ? ` (${item.satuanDasar})` : ""}
            <KotakQty titikKoma aria-label="Jumlah" className="rounded border border-slate-300 px-2 py-1 text-right" value={qtyTeks}
              onTeks={(t) => { setQtyTeks(t); ubahBentuk(); }} />
          </label>
          <label className="flex flex-col text-sm">Alasan
            <input aria-label="Alasan penyesuaian" maxLength={200} className="rounded border border-slate-300 px-2 py-1" value={alasan}
              onChange={(e) => { setAlasan(e.target.value); ubahBentuk(); }} />
          </label>
          {arah === "tambah" ? (
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" checked={retur} onChange={(e) => { setRetur(e.target.checked); ubahBentuk(); }} />
              Retur penjualan Toqoo (sebelum 3 Jan 2027)
            </label>
          ) : null}
          {pemilik && arah === "tambah" ? (
            <label className="flex flex-col text-sm sm:col-span-2">Biaya per satuan (Rp)
              <KotakUang aria-label="Biaya per satuan" className="rounded border border-slate-300 px-2 py-1 text-right" value={biayaTeks}
                onTeks={(t) => { setBiayaTeks(t); ubahBentuk(); }} />
              <span className="text-xs text-slate-500">Kosongkan untuk memakai biaya terakhir</span>
            </label>
          ) : null}
        </fieldset>

        {catatanSatuan.pilih ? <p className="text-sm text-slate-600">{catatanSatuan.pilih}</p> : null}
        {catatanSatuan.galat ? <PesanInfo warna="kuning">{catatanSatuan.galat}</PesanInfo> : null}
        {beku ? (
          <PesanInfo warna="kuning">
            {tertunda ? <div className="mb-1 font-semibold">Penyesuaian sebelumnya belum pasti: {ringkas(tertunda)}</div> : null}
            {niat.sibuk
              ? <div>Permintaan sebelumnya masih dikirim. Tunggu sebentar.</div>
              : <div>Pengiriman belum pasti: tidak ada koneksi atau jawaban tidak sampai. Isian dikunci. Kirim ulang permintaan yang sama, atau periksa apakah penyesuaian sudah tercatat.</div>}
            <div className="mt-2 flex gap-2">
              <Tombol disabled={niat.sibuk} onClick={() => void ulang()}>Kirim ulang</Tombol>
              <Tombol varian="kedua" disabled={niat.sibuk} onClick={() => void periksa()}>Periksa</Tombol>
            </div>
          </PesanInfo>
        ) : null}
        {info ? <PesanInfo warna="kuning">{info}</PesanInfo> : null}
        {ditolakTampil ? <p className="text-sm font-semibold">Penyesuaian yang ditolak: {ringkas(ditolakTampil)}</p> : null}
        <PesanTolak jawaban={tolak} />
        {diganti && !setujuAda ? <p className="text-sm text-slate-600">Barang, arah, jumlah atau retur berubah: persetujuan harus diminta lagi.</p> : null}
        {tersedia !== undefined && item ? <p className="text-sm text-slate-700">Stok yang ada: {qtyTampil(tersedia)} {item.satuanDasar}.</p> : null}

        {!beku ? (
          <div className="flex gap-2">
            {setujuAda ? <Tombol disabled={niat.sibuk} onClick={simpan}>Simpan penyesuaian</Tombol>
              : <Tombol disabled={niat.sibuk} onClick={mintaSetuju}>Minta persetujuan</Tombol>}
          </div>
        ) : null}
        <p className="text-xs text-slate-500">Persetujuan penyesuaian stok hanya dari pemilik. Satu persetujuan untuk satu penyesuaian.</p>
      </section>

      {dialog && rincian ? (
        <DialogPersetujuan toko={toko} jenisAksi="penyesuaian_stok" rincian={rincian} alasanAwal={alasan.trim()}
          keterangan={item ? `${item.nama}: ${arah === "tambah" ? "tambah" : "kurang"} ${qtyTampil(qty ?? "")} ${item.satuanDasar}` : undefined}
          onDisetujui={disetujui} onTutup={() => setDialog(false)} />
      ) : null}
    </div>
  );
}

function HasilPenyesuaian({ hasil, stokTeks, onBaru }: { hasil: Hasil; stokTeks: string | null; onBaru: () => void }) {
  const { terkirim: t, data, peringatan, pemilik } = hasil;
  return (
    <div className="flex max-w-3xl flex-col gap-3">
      <Judul>Penyesuaian stok</Judul>
      <section aria-label="Hasil penyesuaian" className="flex flex-col gap-2">
        <PesanInfo warna="hijau">
          Penyesuaian tercatat: {t.nama} ({t.kode}), {t.arah === "tambah" ? "tambah" : "kurang"} {qtyTampil(t.qty)} {t.satuan}.
          {stokTeks !== null ? <> Stok sekarang: <b data-testid="stok-baru">{qtyTampil(stokTeks)}</b> {t.satuan}.</> : null}
        </PesanInfo>
        {peringatan.length ? (
          <ul aria-label="Peringatan" className="list-disc rounded border border-amber-300 bg-amber-50 py-2 pl-6 pr-2 text-sm text-amber-900">
            {peringatan.map((p, i) => <li key={i}>{p.pesan} <span className="font-mono text-xs">({p.kode})</span></li>)}
          </ul>
        ) : null}
        <table aria-label="Mutasi stok" className="w-full rounded bg-white text-sm">
          <thead>
            <tr className="border-b text-left">
              <th className="p-1 text-right">Jumlah</th>
              {pemilik ? <><th className="text-right">Biaya per satuan</th><th className="text-right">Nilai</th></> : null}
            </tr>
          </thead>
          <tbody>
            {data.mutasi_stok.map((x) => (
              <tr key={x.id} className="border-b">
                <td className="p-1 text-right">{qtyTampil(x.qty)} {t.satuan}</td>
                {pemilik ? <><td className="text-right">{rupiah(x.biaya_satuan)}</td><td className="text-right">{rupiah(x.nilai)}</td></> : null}
              </tr>
            ))}
          </tbody>
        </table>
        <div><Tombol onClick={onBaru}>Penyesuaian baru</Tombol></div>
      </section>
    </div>
  );
}
