-- 0020_tabel_tangan.sql: the hand-written tables: rahasia_pengguna (spec 2.3.5) and [rev 3.56] kunci_urut (2.3.57).
-- They are not in schema.gql, so no generated operation can read them; extra tables survive the emulator's
-- reconcile [Spike: Q1]. A CHECK is allowed here because the tables are not managed.
-- Their guards (_penjaga 'ubah' + column list, _tanpa_truncate) are attached by 0030_penjaga.sql.
-- Re-runnable: CREATE TABLE IF NOT EXISTS. A later column change needs ALTER TABLE ... ADD COLUMN IF NOT
-- EXISTS here; DROP TABLE is never used (1.5).
CREATE TABLE IF NOT EXISTS rahasia_pengguna (
  pengguna_uid    text PRIMARY KEY,               -- no FK (checked by routines)
  pin_hash        text NULL,                      -- 'v1$' || scrypt(HMAC-SHA256(pepper, PIN), ...) from the server function
  salah_berturut  integer NOT NULL DEFAULT 0 CHECK (salah_berturut >= 0),
  terkunci_sampai timestamptz NULL,
  diubah_pada     timestamptz NOT NULL
);

-- [rev 3.56] (decision 416) kunci_urut: the row twin of an advisory lock (spec 2.3.57, 4.3 "Stale snapshots").
-- An advisory lock says who goes first, but it cannot tell a call that its snapshot is older than the last
-- holder's commit: under REPEATABLE READ or SERIALIZABLE such a call gets the lock at once (the holder is gone)
-- and then reads rows as they were before that commit (a tempo debt paid twice, a drawer closed without the sale
-- just saved). Every holder of a store lock (7102), the supplier-list lock (7103) or a supplier-document lock
-- (7104) therefore counts this row up (_kunci_urut, 0200); a call whose snapshot does not see the newest count
-- fails there with 40001 and the device resends (4.2). Under READ COMMITTED the count-up always succeeds.
--   kelas, kunci: the two keys of the advisory lock, exactly as the lock helper computes them, so the row is only
--                 ever written by the holder of that lock: no wait and no lock order is added.
--   urut:         counted up by 1 by every holder; its value means nothing.
-- No store column: the key of a store lock is a hash of the store's id, and 7103 has no store. The rows are
-- never deleted (kosongkan-produksi keeps them: tools/lib/kosongkan.mjs TABEL_TETAP).
CREATE TABLE IF NOT EXISTS kunci_urut (
  kelas integer NOT NULL CHECK (kelas IN (7102, 7103, 7104)),
  kunci integer NOT NULL,
  urut  bigint  NOT NULL CHECK (urut >= 1),
  PRIMARY KEY (kelas, kunci)
);
