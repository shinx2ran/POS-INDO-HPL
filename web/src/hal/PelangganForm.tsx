// Pelanggan: the dialog of one customer (add or change, simpan_pelanggan) with the store's terms as a separate section (simpan_syarat_pelanggan, owner
// only; the others read them). Both are shown by Pelanggan.tsx, which owns the request keys, the sending and the answers; this file only draws them
// and edits their text. Everything here is for the active store only: the terms are those of `namaToko`.
import type { ReactNode } from "react";
import {
  bacaHari, bacaLimit, dikunciPemilik, type FormPelanggan, type FormSyarat, JENIS_IDENTITAS, JENIS_PELANGGAN, ORANG_BADAN, TINGKAT_PELANGGAN,
} from "../data/pelanggan-form.ts";
import type { TingkatHarga } from "../data/jenis.ts";
import { rupiah } from "../data/waktu.ts";
import { PesanInfo, Tombol } from "../komponen/umum.tsx";
import { KotakUang } from "../komponen/KotakUang.tsx";

const kotak = "rounded border border-slate-300 px-2 py-1";

/** What the dialog holds: the customer's form and, for an existing customer, its terms in this store. */
export interface IsiDialog {
  form: FormPelanggan;
  syarat: FormSyarat | null;
}

export interface PropsDialogPelanggan {
  isi: IsiDialog;
  ubah: (i: IsiDialog) => void;
  /** nothing may be typed: a request is on its way or its outcome is unknown */
  kunci: boolean;
  pemilik: boolean;
  namaToko: string;
  /** the store's tempo switch is off (the read then cannot say whether the customer's own tempo_boleh is on) */
  tempoTokoMati: boolean;
  /** the banner, the refusal and the notes of Pelanggan.tsx */
  atas: ReactNode;
  onSimpan: () => void;
  onSimpanSyarat: () => void;
  onBatal: () => void;
}

export function DialogPelanggan({ isi, ubah, kunci, pemilik, namaToko, tempoTokoMati, atas, onSimpan, onSimpanSyarat, onBatal }: PropsDialogPelanggan) {
  const f = isi.form;
  const baru = f.id === null;
  const set = (p: Partial<FormPelanggan>) => ubah({ ...isi, form: { ...f, ...p } });
  const kunciKhusus = dikunciPemilik(f, pemilik);
  const fakturAwal = f.awal?.jenisNotaBiasa === "faktur_pajak";
  const judul = baru ? "Tambah pelanggan" : `Ubah pelanggan ${f.kode}`;
  return (
    <div role="dialog" aria-modal="true" aria-label="Form pelanggan" className="jangan-cetak dialog-latar fixed inset-0 z-40 flex items-start justify-center overflow-auto bg-black/40 p-4">
      <div className="dialog-panel flex w-full max-w-3xl flex-col gap-3 rounded bg-white p-4 shadow-lg">
        <h2 className="text-lg font-bold">{judul}</h2>
        {atas}
        <fieldset disabled={kunci} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex flex-col text-sm">Kode pelanggan
            <input aria-label="Kode pelanggan" maxLength={20} readOnly={!baru} className={`${kotak} font-mono ${baru ? "" : "bg-slate-100 text-slate-600"}`} value={f.kode} onChange={(e) => set({ kode: e.target.value })} />
            {baru ? null : <span className="text-xs text-slate-500">Kode tidak bisa diubah setelah pelanggan dibuat.</span>}
          </label>
          <label className="flex flex-col text-sm">Nama pelanggan
            <input aria-label="Nama pelanggan" maxLength={100} disabled={kunciKhusus} className={kotak} value={f.nama} onChange={(e) => set({ nama: e.target.value })} />
          </label>
          <label className="flex flex-col text-sm">Telepon
            <input aria-label="Telepon" maxLength={40} inputMode="tel" className={kotak} value={f.telepon} onChange={(e) => set({ telepon: e.target.value })} />
          </label>
          <label className="flex flex-col text-sm">Alamat
            <input aria-label="Alamat" maxLength={250} className={kotak} value={f.alamat} onChange={(e) => set({ alamat: e.target.value })} />
          </label>
          <label className="flex flex-col text-sm">Jenis pelanggan
            <select aria-label="Jenis pelanggan" className={kotak} value={f.jenis} onChange={(e) => set({ jenis: e.target.value })}>
              {JENIS_PELANGGAN.map((j) => <option key={j.kunci} value={j.kunci}>{j.nama}</option>)}
            </select>
          </label>
          <label className="flex flex-col text-sm">Orang pribadi atau badan
            <select aria-label="Orang pribadi atau badan" disabled={kunciKhusus} className={kotak} value={f.orangBadan} onChange={(e) => set({ orangBadan: e.target.value })}>
              {ORANG_BADAN.map((j) => <option key={j.kunci} value={j.kunci}>{j.nama}</option>)}
            </select>
          </label>
          <label className="flex flex-col text-sm">Jenis identitas
            <select aria-label="Jenis identitas" disabled={kunciKhusus} className={kotak} value={f.jenisIdentitas} onChange={(e) => set({ jenisIdentitas: e.target.value })}>
              <option value="">– tanpa identitas –</option>
              {JENIS_IDENTITAS.map((j) => <option key={j.kunci} value={j.kunci}>{j.nama}</option>)}
            </select>
          </label>
          <label className="flex flex-col text-sm">Nomor identitas
            <input aria-label="Nomor identitas" maxLength={40} disabled={kunciKhusus} inputMode="numeric" className={kotak} value={f.nomorIdentitas} onChange={(e) => set({ nomorIdentitas: e.target.value })}
              placeholder={f.identitasAkhir ? `tersimpan, berakhir ${f.identitasAkhir}` : undefined} />
            <span className="text-xs text-slate-500">
              {baru ? "NPWP dan NIK: 16 angka." : "Kosongkan bila nomor tidak diubah (hanya 4 angka terakhir yang bisa dilihat). NPWP dan NIK: 16 angka."} Memilih 'tanpa identitas' juga menghapus nomornya.
            </span>
          </label>
          <label className="flex flex-col text-sm">Jenis nota biasa
            <select aria-label="Jenis nota biasa" disabled={kunciKhusus && fakturAwal} className={kotak} value={f.jenisNotaBiasa} onChange={(e) => set({ jenisNotaBiasa: e.target.value === "faktur_pajak" ? "faktur_pajak" : "eceran" })}>
              <option value="eceran">Eceran</option>
              <option value="faktur_pajak">Faktur pajak</option>
            </select>
            <span className="text-xs text-slate-500">Faktur pajak perlu NPWP atau NIK 16 angka dan alamat.</span>
          </label>
          <label className="flex flex-col text-sm">Catatan kasir
            <input aria-label="Catatan kasir" maxLength={200} className={kotak} value={f.catatan} onChange={(e) => set({ catatan: e.target.value })} />
          </label>
          <div className="flex flex-col justify-end gap-1">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" aria-label="Tukang komisi tetap" disabled={!pemilik} checked={f.terimaKomisi} onChange={(e) => set({ terimaKomisi: e.target.checked })} />
              Tukang komisi tetap{pemilik ? "" : " (hanya pemilik yang bisa mengubah)"}
            </label>
            <span className="text-xs text-slate-500">Muncul paling atas saat memilih tukang. Perlu NIK/NPWP 16 angka. Pelanggan lain juga bisa menerima komisi.</span>
            {baru ? null : (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" aria-label="Aktif" checked={f.aktif} onChange={(e) => set({ aktif: e.target.checked })} />
                Aktif (nonaktif: hilang dari daftar ini dan dari kasir; pelanggan tidak pernah dihapus)
              </label>
            )}
          </div>
          {kunciKhusus ? <p className="text-xs text-amber-800 sm:col-span-2" data-testid="catatan-kunci-pemilik">Hanya pemilik yang bisa mengubah bagian ini untuk pelanggan komisi atau faktur pajak.</p> : null}
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Tombol onClick={onSimpan}>Simpan pelanggan</Tombol>
            <Tombol varian="kedua" onClick={onBatal}>{baru ? "Batal" : "Tutup"}</Tombol>
          </div>
        </fieldset>
        {isi.syarat ? (
          <BagianSyarat syarat={isi.syarat} ubah={(s) => ubah({ ...isi, syarat: s })} kunci={kunci} pemilik={pemilik} namaToko={namaToko} tempoTokoMati={tempoTokoMati} onSimpan={onSimpanSyarat} />
        ) : baru ? <p className="text-xs text-slate-500">Syarat harga dan tempo diatur setelah pelanggan disimpan (pemilik).</p> : null}
      </div>
    </div>
  );
}

function BagianSyarat({ syarat: s, ubah, kunci, pemilik, namaToko, tempoTokoMati, onSimpan }: {
  syarat: FormSyarat; ubah: (s: FormSyarat) => void; kunci: boolean; pemilik: boolean; namaToko: string; tempoTokoMati: boolean; onSimpan: () => void;
}) {
  const set = (p: Partial<FormSyarat>) => ubah({ ...s, ...p });
  const limit = bacaLimit(s.limit);
  const hari = bacaHari(s.hari);
  const salahLimit = limit === "salah";
  const salahHari = hari === "salah";
  const a = s.awal;
  if (!pemilik) {
    return (
      <section aria-label="Syarat pelanggan" className="rounded border border-slate-200 p-3">
        <h3 className="mb-1 font-semibold">Syarat di {namaToko}</h3>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
          <div><dt className="text-slate-500">Tingkat harga</dt><dd>{TINGKAT_PELANGGAN.find((t) => t.kunci === a.tingkat)?.nama}</dd></div>
          <div><dt className="text-slate-500">Tempo boleh</dt><dd>{tempoTokoMati ? "Tempo toko sedang dimatikan" : a.tempoBoleh ? "Ya" : "Tidak"}</dd></div>
          <div><dt className="text-slate-500">Limit tempo</dt><dd>{a.limit === null ? "–" : rupiah(a.limit)}</dd></div>
          <div><dt className="text-slate-500">Lama tempo</dt><dd>{a.hari === null ? "–" : `${a.hari} hari`}</dd></div>
        </dl>
        <p className="mt-1 text-xs text-slate-500">Syarat hanya bisa diubah oleh pemilik.</p>
      </section>
    );
  }
  return (
    <section aria-label="Syarat pelanggan" className="rounded border border-slate-200 p-3">
      <h3 className="mb-1 font-semibold">Syarat di {namaToko}</h3>
      <p className="mb-2 text-xs text-slate-500">Berlaku hanya untuk toko ini. Disimpan sendiri, terpisah dari data pelanggan di atas.</p>
      {tempoTokoMati ? <PesanInfo warna="kuning">Tempo toko sedang dimatikan. Nyalakan tempo toko dulu sebelum mengubah syarat pelanggan.</PesanInfo> : null}
      <fieldset disabled={kunci} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex flex-col text-sm">Tingkat harga
          <select aria-label="Tingkat harga" className={kotak} value={s.tingkat} onChange={(e) => set({ tingkat: e.target.value as TingkatHarga })}>
            {TINGKAT_PELANGGAN.map((t) => <option key={t.kunci} value={t.kunci}>{t.nama}</option>)}
          </select>
        </label>
        <div className="flex items-end">
          <label className="flex items-center gap-2 pb-1 text-sm"><input type="checkbox" aria-label="Tempo boleh" checked={s.tempoBoleh} onChange={(e) => set({ tempoBoleh: e.target.checked })} />Tempo boleh</label>
        </div>
        <label className="flex flex-col text-sm">Limit tempo (rupiah)
          <KotakUang aria-label="Limit tempo" terima={(t) => bacaLimit(t) !== "salah"} aria-invalid={salahLimit} className={`${kotak} text-right ${salahLimit ? "border-red-500" : ""}`} value={s.limit}
            onTeks={(t) => set({ limit: t })} />
          <span className="text-xs text-slate-500">Rupiah bulat, tanpa pecahan. Kosong = tempo tidak bisa dipakai tanpa persetujuan.</span>
        </label>
        <label className="flex flex-col text-sm">Lama tempo (hari)
          <input aria-label="Lama tempo" inputMode="numeric" aria-invalid={salahHari} className={`${kotak} text-right ${salahHari ? "border-red-500" : ""}`} value={s.hari}
            onChange={(e) => set({ hari: e.target.value })} />
          <span className="text-xs text-slate-500">1 sampai 365 hari. Kosong = tempo tidak bisa dipakai tanpa persetujuan.</span>
        </label>
        <p className="text-xs text-slate-500 sm:col-span-2">Tempo bisa dipakai tanpa persetujuan hanya bila “Tempo boleh” dicentang dan limit serta lama tempo terisi.</p>
        <div className="flex gap-2 sm:col-span-2">
          <Tombol disabled={tempoTokoMati} onClick={onSimpan}>Simpan syarat</Tombol>
        </div>
      </fieldset>
    </section>
  );
}
