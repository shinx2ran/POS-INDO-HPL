// Harness check: the db project reaches PostgreSQL through tools/lib/koneksi.mjs.
import { describe, expect, it } from "vitest";
import { DB_EMU, bukaKlien, urlDb } from "../../tools/lib/koneksi.mjs";

describe("koneksi PostgreSQL uji", () => {
  it("server PostgreSQL 16 atau lebih baru, zona waktu sesi UTC", async () => {
    const klien = await bukaKlien(urlDb(DB_EMU));
    try {
      const r = await klien.query("SELECT current_setting('server_version_num')::int AS versi, current_setting('TimeZone') AS zona");
      expect(r.rows[0].versi).toBeGreaterThanOrEqual(160000);
      expect(r.rows[0].zona).toBe("UTC");
    } finally {
      await klien.end();
    }
  });
});
