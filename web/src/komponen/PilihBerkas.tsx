import { useState } from "react";

/**
 * The file picker of the import screens: a drawn button with an icon and the chosen file's name. The real
 * `<input type="file">` lies invisible over the whole row (app.css), so a tap, a click and the keyboard all reach
 * it; the drawn button shows a focus ring while the input has focus. Behaviour is the input's own.
 */
export function PilihBerkas({ label, accept, disabled, onPilih }: {
  label: string;
  accept?: string;
  disabled?: boolean;
  onPilih: (berkas: File | undefined) => void;
}) {
  const [nama, setNama] = useState("");
  return (
    <div className="pilih-berkas">
      <input
        className="pilih-berkas-input"
        aria-label={label}
        type="file"
        accept={accept}
        disabled={disabled}
        // cleared on each click, so choosing the same file again (after fixing it in Excel) is read again
        onClick={(e) => { e.currentTarget.value = ""; }}
        onChange={(e) => {
          const b = e.target.files?.[0];
          setNama(b?.name ?? "");
          onPilih(b);
        }}
      />
      <span className="pilih-berkas-tombol" aria-hidden="true" data-mati={disabled ? "ya" : undefined}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9.5 1.75H4.5a1.25 1.25 0 0 0-1.25 1.25v10A1.25 1.25 0 0 0 4.5 14.25h7A1.25 1.25 0 0 0 12.75 13V5L9.5 1.75Z" />
          <path d="M9.5 1.75V5h3.25" />
          <path d="M8 11.5V7.25M6.25 9 8 7.25 9.75 9" />
        </svg>
        Pilih berkas
      </span>
      <span className="pilih-berkas-nama" aria-hidden="true">{nama || "Belum ada berkas dipilih"}</span>
    </div>
  );
}
