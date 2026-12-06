// Shared by the hitung db tests: a throwaway database with db/migrations applied, and SQL refusal
// capture. (The full 10.2 harness, with pos_templat and the three roles, comes with the envelope.)
import type pg from "pg";
import { bukaKlien, buatUlangDatabase, hapusDatabase, urlDb } from "../../tools/lib/koneksi.mjs";
import { terapkanSql } from "../../tools/lib/migrasi.mjs";

export interface DbUji {
  nama: string;
  url: string;
  klien: pg.Client;
  bukaLagi: () => Promise<pg.Client>;
  tutup: () => Promise<void>;
}

/** Creates database uji_<nama>_<pid>, applies db/migrations (lingkungan lokal) and opens a client. */
export async function siapkanDbUji(nama: string): Promise<DbUji> {
  const db = `uji_${nama}_${process.pid}`;
  const server = urlDb("postgres");
  await buatUlangDatabase(server, db);
  const url = urlDb(db);
  const klien = await bukaKlien(url);
  await terapkanSql(klien, { lingkungan: "lokal", cetak: () => {} });
  const lain: pg.Client[] = [];
  return {
    nama: db,
    url,
    klien,
    bukaLagi: async () => {
      const k = await bukaKlien(url);
      lain.push(k);
      return k;
    },
    tutup: async () => {
      for (const k of [klien, ...lain]) await k.end().catch(() => {});
      await hapusDatabase(server, db);
    },
  };
}

export interface HasilSql<T> {
  ok: boolean;
  nilai?: T;
  kode?: string; // _tolak code (SQLSTATE PT400 message), or "PT422:<message>" for bagi_bulat
  rincian?: unknown;
}

/** Runs one single-value query; a refusal becomes {ok: false, kode, rincian}. */
export async function jalankan<T>(klien: pg.Client, sql: string, param: unknown[]): Promise<HasilSql<T>> {
  try {
    const r = await klien.query(sql, param);
    return { ok: true, nilai: r.rows[0].h as T };
  } catch (e) {
    const g = e as { code?: string; message: string; hint?: string };
    if (g.code === "PT400") return { ok: false, kode: g.message, rincian: g.hint ? JSON.parse(g.hint) : null };
    if (g.code === "PT422") return { ok: false, kode: `PT422:${g.message}` };
    throw e;
  }
}
