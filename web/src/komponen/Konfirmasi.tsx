// A confirmation box for an action that cannot be undone (closing a count, withdrawing a link, approving, cancelling).
// The action is sent only from its own button inside the box.
import type { ReactNode } from "react";
import { Tombol } from "./umum.tsx";

export function Konfirmasi({ judul, children, ya, onYa, onBatal, bahaya = false, nonaktif = false, yaNonaktif = false }: {
  judul: string;
  children: ReactNode;
  /** the label of the confirming button */
  ya: string;
  onYa: () => void;
  onBatal: () => void;
  bahaya?: boolean;
  nonaktif?: boolean;
  /** the confirming button waits for something (a reason that must be typed) */
  yaNonaktif?: boolean;
}) {
  return (
    <div role="dialog" aria-modal="true" aria-label={judul} className="jangan-cetak dialog-latar fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4">
      <div className="dialog-panel flex w-full max-w-md flex-col gap-3 rounded bg-white p-4 shadow-lg">
        <h2 className="text-lg font-bold">{judul}</h2>
        <div className="flex flex-col gap-2 text-sm">{children}</div>
        <div className="flex justify-end gap-2">
          <Tombol varian="kedua" onClick={onBatal} disabled={nonaktif}>Kembali</Tombol>
          <Tombol varian={bahaya ? "bahaya" : "utama"} onClick={onYa} disabled={nonaktif || yaNonaktif}>{ya}</Tombol>
        </div>
      </div>
    </div>
  );
}
