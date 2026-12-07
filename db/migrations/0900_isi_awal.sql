-- 0900_isi_awal.sql: the seed rows (spec 1.5): the built-in customer Umum (2.3.11).
-- The guard trigger fires before ON CONFLICT, so the seed runs inside pos.rutin = 'isi_awal'
-- [Checked 6 Dec]; _cek_pelanggan accepts jenis 'umum' only for this id and code in that setting.
-- Re-runnable: INSERT ... ON CONFLICT DO NOTHING (a second run changes nothing).
-- rev 3.4: pelanggan has no nama_toqoo / nama_toqoo_kunci any more (2.3.11, decision 139).
-- [Builder decision] dibuat_pada / diubah_pada are a fixed instant (2026-12-01 00:00 WIB) and the actor
-- is 'sistem': migrations read no clock (4.1, lint.test.ts), and the row must be byte-identical on
-- every database it is seeded into.
SELECT set_config('pos.rutin', 'isi_awal', true);

INSERT INTO pelanggan (id, kode, kode_kunci, nama, telepon, alamat, jenis, orang_badan, jenis_identitas,
                       nomor_identitas, jenis_nota_biasa, terima_komisi, rekening_komisi, status_ptkp,
                       catatan_kasir, aktif, dibuat_pada, dibuat_oleh,
                       diubah_pada, diubah_oleh)
VALUES ('00000000-0000-0000-0000-000000000001', 'UMUM', 'umum', 'Umum', NULL, NULL, 'umum', 'orang_pribadi', NULL,
        NULL, 'eceran', false, NULL, NULL,
        NULL, true, '2026-12-01 00:00:00+07', 'sistem',
        '2026-12-01 00:00:00+07', 'sistem')
ON CONFLICT (id) DO NOTHING;

SELECT set_config('pos.rutin', '', true);
