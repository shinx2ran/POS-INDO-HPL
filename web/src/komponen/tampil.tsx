// The display kit (design system v2, 11 Dec 2026): the few pieces every data screen is laid out with, so figures line up, the
// one number that matters stands out, and a list can be narrowed and sorted the same way everywhere. Display only: nothing here
// reads or writes data. The look is in gaya/app.css under "Design system v2" (classes ds-*).
import { type ReactNode, useId, useState } from "react";
import { angka } from "../data/waktu.ts";

/** A white panel with an optional heading row (title left, actions right). */
export function Kartu({ judul, kanan, children, className = "", tegas = false, ...p }: React.HTMLAttributes<HTMLElement> & { judul?: ReactNode; kanan?: ReactNode; tegas?: boolean }) {
  return (
    <section className={`ds-kartu ${tegas ? "ds-kartu-tegas" : ""} ${className}`} {...p}>
      {judul || kanan ? (
        <div className="ds-kartu-kepala">
          {judul ? <h2 className="ds-kartu-judul">{judul}</h2> : <span />}
          {kanan}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** A list of label and figure: labels left, figures right in one column of aligned digits. */
export function Rincian({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <dl className={`ds-rincian ${className}`}>{children}</dl>;
}

/**
 * One line of a Rincian. `tanda` shows how the line enters the total below it (+ added, − taken off); `total` marks the result line.
 * The sign is read out too (tambah / kurang); the figure beside it is shown without a sign.
 */
export function BarisRincian({ label, children, tanda, total = false, redup = false }: { label: ReactNode; children: ReactNode; tanda?: "+" | "−"; total?: boolean; redup?: boolean }) {
  return (
    <div className={`ds-rincian-baris ${total ? "ds-rincian-total" : ""} ${redup ? "ds-redup" : ""}`}>
      <dt>{tanda ? <span role="img" aria-label={tanda === "+" ? "tambah" : "kurang"} className={`ds-tanda ${tanda === "+" ? "ds-tanda-plus" : "ds-tanda-minus"}`}>{tanda}</span> : null}{label}{" "}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export type WarnaLencana = "hijau" | "merah" | "biru" | "kuning" | "abu";

/** A small coloured word (a status, a kind). Never the only carrier of meaning: the word says it. */
export function Lencana({ warna = "abu", children }: { warna?: WarnaLencana; children: ReactNode }) {
  return <span className={`ds-lencana ds-lencana-${warna}`}>{children}</span>;
}

/** One choice of a quick filter row (aria-pressed says which is on), with an optional count. */
export function ChipSaring({ aktif, jumlah, children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { aktif: boolean; jumlah?: number }) {
  return (
    <button type="button" aria-pressed={aktif} className={`ds-chip ${aktif ? "ds-chip-aktif" : ""}`} {...p}>
      {children}{jumlah !== undefined ? <span className="ds-chip-jumlah">{angka(jumlah)}</span> : null}
    </button>
  );
}

export type Urutan<K extends string> = { kunci: K; naik: boolean };

/** A column heading that sorts the list: one press sorts by it, a second press turns the order round. */
export function ThUrut<K extends string>({ kunci, urutan, ubah, kanan = false, children }: { kunci: K; urutan: Urutan<K>; ubah: (u: Urutan<K>) => void; kanan?: boolean; children: ReactNode }) {
  const aktif = urutan.kunci === kunci;
  return (
    <th scope="col" aria-sort={aktif ? (urutan.naik ? "ascending" : "descending") : "none"} className={kanan ? "ds-angka-kolom" : "text-left"}>
      <button type="button" className={`ds-th-urut ${aktif ? "ds-th-aktif" : ""}`} onClick={() => ubah({ kunci, naik: aktif ? !urutan.naik : true })}>
        {children}<span aria-hidden="true" className="ds-th-panah">{aktif ? (urutan.naik ? "▲" : "▼") : "⇅"}</span>
      </button>
    </th>
  );
}

/** "Cara membaca": a short explanation that opens under its button; closed by default so it never pushes the data down. */
export function Bantuan({ judul = "Cara membaca", children }: { judul?: string; children: ReactNode }) {
  const [buka, setBuka] = useState(false);
  const id = useId();
  return (
    <div className="ds-bantuan">
      <button type="button" className="ds-bantuan-tombol" aria-expanded={buka} aria-controls={id} onClick={() => setBuka((b) => !b)}>
        <span aria-hidden="true" className="ds-bantuan-tanda">?</span>{judul}
      </button>
      {buka ? <div id={id} className="ds-bantuan-isi">{children}</div> : null}
    </div>
  );
}

/** A row of small figures side by side (caption above, figure below): a handful of related numbers read at a glance. */
export function PetakAngka({ children, className = "", ...p }: React.HTMLAttributes<HTMLDListElement>) {
  return <div className="ds-petak-wadah"><dl className={`ds-petak-baris ${className}`} {...p}>{children}</dl></div>;
}

/** One figure of a PetakAngka. */
export function Petak({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="ds-petak">
      <dt className="ds-angka-label">{label}</dt>
      <dd className="ds-petak-nilai">{children}</dd>
    </div>
  );
}

/** A figure with its caption above it: the one number a panel is about. */
export function AngkaUtama({ label, children, catatan }: { label: ReactNode; children: ReactNode; catatan?: ReactNode }) {
  return (
    <div className="ds-angka">
      <div className="ds-angka-label">{label}</div>
      <div className="ds-angka-nilai">{children}</div>
      {catatan ? <div className="ds-angka-catatan">{catatan}</div> : null}
    </div>
  );
}
