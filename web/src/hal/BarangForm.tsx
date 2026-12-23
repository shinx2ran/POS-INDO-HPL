// Barang: the form of one item (add or change, simpan_barang) and the grid of its selling prices (ubah_harga). Both are shown by Barang.tsx,
// which owns the request keys, the sending and the answers; this file only draws them and edits their text.
import type { Supplier } from "../data/jenis.ts";
import {
  aturAktifkanLagi, barisKonfirmasi, type FormBarang, isiTampil, kunciSatuanBaru, kunciSel, PESAN_HARGA_NOL, type PerubahanHarga, type SatuanForm, type SatuanHarga, SUPPLIER_KOSONGKAN, TINGKAT, teksHarga, bacaHarga,
} from "../data/barang-form.ts";
import type { TingkatHarga } from "../data/jenis.ts";
import { PesanInfo, Tombol } from "../komponen/umum.tsx";
import { KotakQty } from "../komponen/KotakQty.tsx";
import { KotakUang } from "../komponen/KotakUang.tsx";

/** Above the confirmation when a price listed there was changed from somewhere else while the grid was open. */
export const PESAN_DIUBAH_LUAR = "Harga berikut baru saja diubah dari tempat lain. Periksa lagi sebelum menyimpan.";

const kotak = "rounded border border-slate-300 px-2 py-1";

export interface PropsFormBarang {
  form: FormBarang;
  ubah: (f: FormBarang) => void;
  /** nothing may be typed: a request is on its way or its outcome is unknown */
  kunci: boolean;
  /** the base unit cannot change (the item has stock movements, or the action refused it) */
  dasarTerkunci: boolean;
  namaToko: string;
  /** the suppliers to choose from; null while they load */
  supplier: Supplier[] | null;
  supplierGalat: boolean;
  /** "Modal terakhir" as text: "Rp 144.000 per lembar" or "–" */
  modal: { teks: string; judul?: string };
  kategori: readonly string[];
  merek: readonly string[];
  onSimpan: () => void;
  onBatal: () => void;
  onHarga?: () => void;
}

export function FormBarangUI({ form: f, ubah, kunci, dasarTerkunci, namaToko, supplier, supplierGalat, modal, kategori, merek, onSimpan, onBatal, onHarga }: PropsFormBarang) {
  const baru = f.id === null;
  const set = (p: Partial<FormBarang>) => ubah({ ...f, ...p });
  const setSatuan = (i: number, p: Partial<SatuanForm>) => ubah({ ...f, satuan: f.satuan.map((s, k) => (k === i ? { ...s, ...p } : s)) });
  // a new item's first unit IS the base unit: it shows the base unit's name and an isi of 1
  const dasarDipakai = (i: number) => baru && i === 0;
  const pecahan = f.pecahan ?? (f.satuanDasar.trim().toLowerCase() === "meter");
  return (
    <section aria-label="Form barang" className="my-3 rounded bg-white p-4">
      <h2 className="mb-2 font-semibold">{baru ? `Tambah barang di ${namaToko}` : `Ubah barang ${f.kode}`}</h2>
      <fieldset disabled={kunci} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex flex-col text-sm">Kode barang
          <input aria-label="Kode barang" maxLength={20} readOnly={!baru} className={`${kotak} font-mono ${baru ? "" : "bg-slate-100 text-slate-600"}`} value={f.kode} onChange={(e) => set({ kode: e.target.value })} />
          {baru ? null : <span className="text-xs text-slate-500">Kode tidak bisa diubah setelah barang dibuat.</span>}
        </label>
        <label className="flex flex-col text-sm">Nama barang
          <input aria-label="Nama barang" maxLength={100} className={kotak} value={f.nama} onChange={(e) => set({ nama: e.target.value })} />
        </label>
        <label className="flex flex-col text-sm">Kategori
          <input aria-label="Kategori" maxLength={40} list="daftar-kategori" className={kotak} value={f.kategori} onChange={(e) => set({ kategori: e.target.value })} />
          <datalist id="daftar-kategori">{kategori.map((k) => <option key={k} value={k} />)}</datalist>
        </label>
        <label className="flex flex-col text-sm">Merek
          <input aria-label="Merek" maxLength={40} list="daftar-merek" className={kotak} value={f.merek} onChange={(e) => set({ merek: e.target.value })} />
          <datalist id="daftar-merek">{merek.map((k) => <option key={k} value={k} />)}</datalist>
          <span className="text-xs text-slate-500">Boleh kosong. Dikosongkan = merek dihapus.</span>
        </label>
        <label className="flex flex-col text-sm">Satuan dasar
          <input aria-label="Satuan dasar" maxLength={20} readOnly={dasarTerkunci} className={`${kotak} ${dasarTerkunci ? "bg-slate-100 text-slate-600" : ""}`} value={f.satuanDasar}
            onChange={(e) => set({ satuanDasar: e.target.value })} />
          {dasarTerkunci ? <span className="text-xs text-slate-500">Satuan dasar tidak bisa diubah, sudah ada mutasi stok.</span> : null}
        </label>
        <label className="flex flex-col text-sm">Stok minimum (satuan dasar)
          <KotakQty bulat aria-label="Stok minimum" className={`${kotak} text-right`} value={f.stokMinimum} onTeks={(t) => set({ stokMinimum: t.replace(/\D/g, "") })} />
        </label>
        <label className="flex flex-col text-sm">Supplier utama
          <select aria-label="Supplier utama" className={kotak} value={f.supplier} onChange={(e) => set({ supplier: e.target.value })}>
            <option value="">{baru ? "– tanpa supplier –" : "– tidak diubah –"}</option>
            {baru ? null : <option value={SUPPLIER_KOSONGKAN}>– kosongkan supplier –</option>}
            {(supplier ?? []).map((s) => <option key={s.id} value={s.id}>{s.nama}{s.aktif ? "" : " (nonaktif)"}</option>)}
          </select>
          {supplierGalat ? <span className="text-xs text-amber-800">Daftar supplier tidak bisa dimuat.</span> : null}
        </label>
        <div className="flex flex-col justify-end gap-1">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" aria-label="Boleh dijual pecahan" checked={pecahan} onChange={(e) => set({ pecahan: e.target.checked })} />Boleh dijual pecahan (mis. 2,5 meter)</label>
          {f.aktifTidakPasti
            ? (
              <>
                <div className="text-sm text-amber-800" data-testid="aktif-tidak-pasti">Nonaktif (barang atau satuannya)</div>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" aria-label="Aktifkan lagi" checked={f.aktifkanLagi} onChange={(e) => ubah(aturAktifkanLagi(f, e.target.checked))} />Aktifkan lagi (muncul lagi di kasir)</label>
                {f.aktifkanLagi && f.satuan.length > 1 ? <span className="text-xs text-slate-500">Centang satuan yang dijual lagi di daftar Satuan jual.</span> : null}
              </>
            )
            : <label className="flex items-center gap-2 text-sm"><input type="checkbox" aria-label="Aktif" checked={f.aktif} onChange={(e) => set({ aktif: e.target.checked })} />Aktif (nonaktif: tidak muncul di kasir; barang tidak pernah dihapus)</label>}
        </div>

        <div className="sm:col-span-2">
          <div className="text-sm" data-testid="modal-form">
            <span className="font-semibold">Modal terakhir</span>{" "}
            <span title={modal.judul}>{modal.teks}</span>
          </div>
          <p className="text-xs text-slate-500">Modal berubah lewat Pembelian, pembagian ongkir, atau saldo awal.</p>
        </div>

        <div className="sm:col-span-2">
          <div className="mb-1 text-sm font-semibold">Satuan jual</div>
          <table className="w-full text-sm" aria-label="Satuan jual barang">
            <thead><tr className="border-b text-left"><th className="p-1">Satuan</th><th>Isi (satuan dasar)</th><th>Aktif</th></tr></thead>
            <tbody>
              {f.satuan.map((s, i) => (
                <tr key={s.kunci} className="border-b">
                  <td className="p-1">
                    <input aria-label={`Satuan ${i + 1}`} maxLength={20} readOnly={s.id !== null || dasarDipakai(i)} className={`${kotak} w-32 ${s.id !== null || dasarDipakai(i) ? "bg-slate-100 text-slate-600" : ""}`}
                      value={dasarDipakai(i) ? f.satuanDasar : s.satuan} onChange={(e) => setSatuan(i, { satuan: e.target.value })} />
                  </td>
                  <td>
                    <KotakQty titikKoma aria-label={`Isi ${i + 1}`} readOnly={dasarDipakai(i)} className={`${kotak} w-28 text-right ${dasarDipakai(i) ? "bg-slate-100 text-slate-600" : ""}`}
                      value={dasarDipakai(i) ? "1" : s.isi} onTeks={(t) => setSatuan(i, { isi: t })} />
                  </td>
                  <td>
                    {f.aktifTidakPasti && !f.aktifkanLagi && s.id !== null
                      ? <span className="text-slate-400">–</span>
                      : <input type="checkbox" aria-label={`Satuan ${i + 1} aktif`} checked={s.aktif} onChange={(e) => setSatuan(i, { aktif: e.target.checked })} />}
                  </td>
                  <td>
                    {s.id === null && !dasarDipakai(i)
                      ? <Tombol varian="kedua" onClick={() => ubah({ ...f, satuan: f.satuan.filter((_, k) => k !== i) })}>Hapus baris</Tombol>
                      : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-1 flex items-center gap-2">
            <Tombol varian="kedua" onClick={() => ubah({ ...f, satuan: [...f.satuan, { kunci: kunciSatuanBaru(), id: null, satuan: "", isi: "", aktif: true, awal: null }] })}>Tambah satuan jual</Tombol>
            <span className="text-xs text-slate-500">Satuan yang sudah ada tidak bisa diganti namanya atau dihapus; nonaktifkan saja. Harga diisi lewat “Ubah harga”.</span>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Tombol onClick={onSimpan}>Simpan barang</Tombol>
          <Tombol varian="kedua" onClick={onBatal}>Batal</Tombol>
          {onHarga ? <Tombol varian="kedua" onClick={onHarga}>Ubah harga barang ini</Tombol> : null}
        </div>
      </fieldset>
    </section>
  );
}

// ---------------------------------------------------------------- the price grid

export interface PropsHarga {
  kode: string;
  nama: string;
  satuan: readonly SatuanHarga[];
  teks: Readonly<Record<string, string>>;
  ubahTeks: (kunci: string, teks: string) => void;
  /** the stage: the grid, or the list of what will change */
  tahap: "isi" | "konfirmasi";
  perubahan: readonly PerubahanHarga[];
  kunci: boolean;
  onTinjau: () => void;
  onSimpan: () => void;
  /** back from the confirmation to the grid */
  onKembali: () => void;
  onTutup: () => void;
  /** notes above the grid (a unit that was dropped because it went off or away while the grid was open) */
  catatan?: readonly string[];
}

export function PanelHargaUI({ kode, nama, satuan, teks, ubahTeks, tahap, perubahan, kunci, onTinjau, onSimpan, onKembali, onTutup, catatan = [] }: PropsHarga) {
  const diluar = perubahan.some((p) => p.diubahLuar);
  return (
    <section aria-label="Ubah harga" className="my-3 rounded bg-white p-4">
      <h2 className="mb-1 font-semibold">Ubah harga {kode} · {nama}</h2>
      {catatan.map((c) => <PesanInfo key={c} warna="kuning">{c}</PesanInfo>)}
      {tahap === "isi" ? (
        <fieldset disabled={kunci} className="flex flex-col gap-2">
          <p className="text-xs text-slate-500">Rupiah bulat, tanpa pecahan. Kosongkan sebuah kotak untuk mencabut harga tingkat itu. Harga Standar wajib ada.</p>
          <table className="w-full max-w-3xl text-sm" aria-label="Harga per satuan">
            <thead><tr className="border-b text-left"><th className="p-1">Satuan jual</th>{TINGKAT.map((t) => <th key={t.kunci} className="text-right">{t.nama}</th>)}</tr></thead>
            <tbody>
              {satuan.map((s) => (
                <tr key={s.satuanJualId} className="border-b">
                  <td className="p-1">{s.satuan}{Number(s.isi) !== 1 ? ` (isi ${isiTampil(s.isi)})` : ""}{s.aktif ? "" : " (nonaktif)"}</td>
                  {TINGKAT.map((t) => <SelHarga key={t.kunci} s={s} tingkat={t.kunci} nama={t.nama} teks={teks} ubahTeks={ubahTeks} />)}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex gap-2">
            <Tombol onClick={onTinjau}>Tinjau perubahan</Tombol>
            <Tombol varian="kedua" onClick={onTutup}>Tutup</Tombol>
          </div>
        </fieldset>
      ) : (
        <fieldset disabled={kunci} className="flex flex-col gap-2">
          {diluar ? <PesanInfo warna="kuning">{PESAN_DIUBAH_LUAR}</PesanInfo> : null}
          <p className="text-sm font-semibold">{perubahan.length} harga akan berubah:</p>
          <ul aria-label="Harga yang berubah" className="list-disc pl-6 text-sm">
            {perubahan.map((p) => <li key={`${p.satuanJualId}/${p.tingkat}`} className={p.diubahLuar ? "font-semibold text-amber-800" : undefined}>{barisKonfirmasi(p)}</li>)}
          </ul>
          <div className="flex gap-2">
            <Tombol onClick={onSimpan}>Simpan harga</Tombol>
            <Tombol varian="kedua" onClick={onKembali}>Batal</Tombol>
          </div>
        </fieldset>
      )}
    </section>
  );
}

function SelHarga({ s, tingkat, nama, teks, ubahTeks }: { s: SatuanHarga; tingkat: TingkatHarga; nama: string; teks: Readonly<Record<string, string>>; ubahTeks: (kunci: string, teks: string) => void }) {
  const kunci = kunciSel(s.satuanJualId, tingkat);
  const nilai = teks[kunci] ?? teksHarga(s.lama[tingkat]);
  const baca = bacaHarga(nilai);
  const salah = baca === "salah" || baca === "nol";
  return (
    <td className="py-1 pl-2">
      <KotakUang aria-label={`${nama} ${s.satuan}`} terima={(t) => bacaHarga(t) !== "salah"} aria-invalid={salah} title={baca === "nol" ? PESAN_HARGA_NOL : undefined} className={`w-full rounded border px-2 py-1 text-right ${salah ? "border-red-500" : "border-slate-300"}`}
        value={nilai} onTeks={(t) => ubahTeks(kunci, t)}
        onBlur={() => { const v = bacaHarga(nilai); if (v !== "salah" && v !== "nol") ubahTeks(kunci, teksHarga(v)); }} />
    </td>
  );
}
