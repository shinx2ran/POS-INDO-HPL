// Exhaustive check over every T = 1..5,000,000 for both orders (spec 3.2, 10.1 menyeluruh.test.ts).
// The checksums are written out as literals here and, separately, in db/tests/hitung-silang.test.ts,
// so the two sides cannot drift together (review finding). They were also recomputed independently by the reviewer:
// Coretax 94069088753756, brief 94069088933940. The test still emits test/checksum.json (spec 10.1) as a
// report; nothing reads it.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { pecahPpn } from "../src/index.ts";
import { pajakDasar } from "./acak.ts";

const BATAS = 5_000_000;
/** Σ (3·HJ + 5·DPP + 7·PPN + 11·P) over T = 1..5,000,000 (tarif 1200, 11/12). */
const CHECKSUM = { urutan_coretax: "94069088753756", urutan_brief: "94069088933940" } as const;
const BERKAS = path.join(path.dirname(fileURLToPath(import.meta.url)), "checksum.json");

describe("menyeluruh T = 1..5,000,000", () => {
  it("counts and checksums per order (spec 3.2)", { timeout: 300_000 }, () => {
    const coretax = pajakDasar("urutan_coretax");
    const brief = pajakDasar("urutan_brief");
    const nonPkp = pajakDasar("urutan_coretax", false);
    let ppnBeda = 0, hjBeda = 0, dppBeda = 0, pPlus = 0, pMinus = 0, pLuar = 0;
    let briefTakKonsisten = 0, coretaxTakKonsisten = 0, identitasGagal = 0, briefPBukanNol = 0, nonPkpGagal = 0;
    let sumC = 0n, sumB = 0n;
    for (let t = 1; t <= BATAS; t++) {
      const c = pecahPpn(t, coretax);
      const b = pecahPpn(t, brief);
      if (c.harga_jual + c.ppn + c.pembulatan !== t || b.harga_jual + b.ppn + b.pembulatan !== t) identitasGagal++;
      if (c.ppn !== b.ppn) ppnBeda++;
      if (c.harga_jual !== b.harga_jual) hjBeda++;
      if (c.dpp_nilai_lain !== b.dpp_nilai_lain) dppBeda++;
      if (c.pembulatan === 1) pPlus++;
      else if (c.pembulatan === -1) pMinus++;
      else if (c.pembulatan !== 0) pLuar++;
      // PPN = bb(DPP·1200, 10000): DPP·1200 + 5000 fits a double exactly here (< 2^53); integer-only check.
      const harapC = (c.dpp_nilai_lain * 1200 + 5000 - ((c.dpp_nilai_lain * 1200 + 5000) % 10000)) / 10000;
      if (c.ppn !== harapC) coretaxTakKonsisten++;
      const harapB = (b.dpp_nilai_lain * 1200 + 5000 - ((b.dpp_nilai_lain * 1200 + 5000) % 10000)) / 10000;
      if (b.ppn !== harapB) briefTakKonsisten++;
      if (b.pembulatan !== 0) briefPBukanNol++;
      const n = pecahPpn(t, nonPkp);
      if (n.harga_jual !== t || n.dpp_nilai_lain !== 0 || n.ppn !== 0 || n.pembulatan !== 0) nonPkpGagal++;
      sumC += BigInt(3 * c.harga_jual + 5 * c.dpp_nilai_lain + 7 * c.ppn + 11 * c.pembulatan);
      sumB += BigInt(3 * b.harga_jual + 5 * b.dpp_nilai_lain + 7 * b.ppn + 11 * b.pembulatan);
    }
    expect(identitasGagal).toBe(0);
    expect(ppnBeda).toBe(495_496);
    expect(hjBeda).toBe(0);
    expect(dppBeda).toBe(0);
    expect(pPlus).toBe(225_225);
    expect(pMinus).toBe(270_271);
    expect(pLuar).toBe(0);
    expect(coretaxTakKonsisten).toBe(0);
    expect(briefTakKonsisten).toBe(495_496);
    expect(briefPBukanNol).toBe(0);
    expect(nonPkpGagal).toBe(0);
    expect({ urutan_coretax: sumC.toString(), urutan_brief: sumB.toString() }).toEqual(CHECKSUM);
    const hasil = {
      batas: BATAS,
      rumus: "sum(3*harga_jual + 5*dpp_nilai_lain + 7*ppn + 11*pembulatan) over T = 1..batas",
      urutan_coretax: { checksum: sumC.toString(), ppn_beda: ppnBeda, p_plus: pPlus, p_minus: pMinus },
      urutan_brief: { checksum: sumB.toString(), tidak_konsisten: briefTakKonsisten },
    };
    // Atomic: write a private temp file, then rename (two concurrent runs never see a partial file).
    const sementara = `${BERKAS}.${process.pid}.tmp`;
    fs.writeFileSync(sementara, JSON.stringify(hasil, null, 2) + "\n");
    fs.renameSync(sementara, BERKAS);
  });
});
