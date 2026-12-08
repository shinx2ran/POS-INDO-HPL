// Small parts of the count-link phone page shared by its views (Hitung.tsx, HitungChat.tsx).

export function Kotak({ children, warna }: { children: React.ReactNode; warna: "biru" | "kuning" | "hijau" | "merah" }) {
  const k = {
    biru: "border-blue-300 bg-blue-50 text-blue-900", kuning: "border-amber-300 bg-amber-50 text-amber-900",
    hijau: "border-green-300 bg-green-50 text-green-900", merah: "border-red-300 bg-red-50 text-red-900",
  }[warna];
  return <div role={warna === "merah" ? "alert" : "status"} className={`rounded border p-3 ${k}`}>{children}</div>;
}

export function Besar({ children, varian = "utama", ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { varian?: "utama" | "kedua" }) {
  const v = varian === "utama" ? "bg-blue-800 text-white disabled:bg-slate-400" : "border border-slate-400 bg-white text-slate-900 disabled:text-slate-400";
  return <button type="button" className={`min-h-12 w-full rounded px-4 text-base font-semibold ${v}`} {...p}>{children}</button>;
}
