-- 0020_tabel_tangan.sql: the one hand-written table, rahasia_pengguna (spec 2.3.5).
-- It is not in schema.gql, so no generated operation can read it; extra tables survive the emulator's
-- reconcile [Spike: Q1]. A CHECK is allowed here because the table is not managed.
-- Its guard (_penjaga 'ubah' + column list, _tanpa_truncate) is attached by 0030_penjaga.sql.
-- Re-runnable: CREATE TABLE IF NOT EXISTS. A later column change needs ALTER TABLE ... ADD COLUMN IF NOT
-- EXISTS here; DROP TABLE is never used (1.5).
CREATE TABLE IF NOT EXISTS rahasia_pengguna (
  pengguna_uid    text PRIMARY KEY,               -- no FK (checked by routines)
  pin_hash        text NULL,                      -- 'v1$' || scrypt(HMAC-SHA256(pepper, PIN), ...) from the server function
  salah_berturut  integer NOT NULL DEFAULT 0 CHECK (salah_berturut >= 0),
  terkunci_sampai timestamptz NULL,
  diubah_pada     timestamptz NOT NULL
);
