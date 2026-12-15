// [rev 3.50] (decision 357) "Terbilang": a whole rupiah amount in Indonesian words, for the A4 purchase order print (and the
// payslip of A5). The caller appends "rupiah". Lower case, single spaces: 0 "nol", 1000 "seribu", 100 "seratus", 11 "sebelas",
// 1 000 000 "satu juta" (the "se-" form is used only for belas, ratus and ribu, as Indonesian writes it). Groups of three digits:
// ribu, juta, miliar, triliun. Amounts of a thousand triliun (10^15) or more are refused with a RangeError: no amount of this app
// comes near it (money is at most 9 000 000 000 000). A negative amount reads "minus ...".

const SATUAN = ["", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan"] as const;
const KELOMPOK = ["", "ribu", "juta", "miliar", "triliun"] as const;
const BATAS = 1_000_000_000_000_000n;

/** 1..999 in words ("" for 0). */
function ratusan(n: number): string {
  const r = Math.floor(n / 100);
  const sisa = n % 100;
  const p = Math.floor(sisa / 10);
  const s = sisa % 10;
  const kata: string[] = [];
  if (r === 1) kata.push("seratus");
  else if (r > 1) kata.push(`${SATUAN[r]} ratus`);
  if (sisa === 10) kata.push("sepuluh");
  else if (sisa === 11) kata.push("sebelas");
  else if (p === 1) kata.push(`${SATUAN[s]} belas`);
  else {
    if (p > 1) kata.push(`${SATUAN[p]} puluh`);
    if (s > 0) kata.push(SATUAN[s]!);
  }
  return kata.join(" ");
}

/** The amount in Indonesian words, without "rupiah". */
export function terbilang(n: bigint): string {
  if (n === 0n) return "nol";
  if (n < 0n) return `minus ${terbilang(-n)}`;
  if (n >= BATAS) throw new RangeError("terbilang: jumlah terlalu besar");
  const kata: string[] = [];
  let x = n;
  let i = 0;
  const kelompok: { nilai: number; tingkat: number }[] = [];
  while (x > 0n) {
    kelompok.push({ nilai: Number(x % 1000n), tingkat: i });
    x /= 1000n;
    i += 1;
  }
  for (const k of kelompok.reverse()) {
    if (k.nilai === 0) continue;
    if (k.tingkat === 1 && k.nilai === 1) kata.push("seribu");
    else kata.push(k.tingkat === 0 ? ratusan(k.nilai) : `${ratusan(k.nilai)} ${KELOMPOK[k.tingkat]}`);
  }
  return kata.join(" ");
}
