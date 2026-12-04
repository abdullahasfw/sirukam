USE peminjaman_ruang;

SET @schema_name = DATABASE();

-- Menambahkan role dan kategori pengguna (aman dijalankan berulang)
SET @sql = (
  SELECT IF(
    COUNT(*) = 0,
    'ALTER TABLE users ADD COLUMN role ENUM(''admin'', ''pemohon'') NOT NULL DEFAULT ''pemohon''',
    'SELECT 1'
  )
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name
    AND TABLE_NAME = 'users'
    AND COLUMN_NAME = 'role'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(
    COUNT(*) = 0,
    'ALTER TABLE users ADD COLUMN kategori ENUM(''mahasiswa'', ''staf'') NOT NULL DEFAULT ''mahasiswa''',
    'SELECT 1'
  )
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name
    AND TABLE_NAME = 'users'
    AND COLUMN_NAME = 'kategori'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- Menetapkan akun admin yang sudah ada
UPDATE users
SET role = 'admin'
WHERE username = 'admin';

-- Menambahkan waktu peminjaman dan alasan penolakan (aman dijalankan berulang)
SET @sql = (
  SELECT IF(
    COUNT(*) = 0,
    'ALTER TABLE peminjaman ADD COLUMN jam_mulai TIME NOT NULL DEFAULT ''08:00:00''',
    'SELECT 1'
  )
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name
    AND TABLE_NAME = 'peminjaman'
    AND COLUMN_NAME = 'jam_mulai'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(
    COUNT(*) = 0,
    'ALTER TABLE peminjaman ADD COLUMN jam_selesai TIME NOT NULL DEFAULT ''09:00:00''',
    'SELECT 1'
  )
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name
    AND TABLE_NAME = 'peminjaman'
    AND COLUMN_NAME = 'jam_selesai'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(
    COUNT(*) = 0,
    'ALTER TABLE peminjaman ADD COLUMN alasan_penolakan TEXT NULL',
    'SELECT 1'
  )
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name
    AND TABLE_NAME = 'peminjaman'
    AND COLUMN_NAME = 'alasan_penolakan'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- Memperbarui status peminjaman
ALTER TABLE peminjaman
  MODIFY COLUMN status
    ENUM('draft', 'diajukan', 'disetujui', 'ditolak')
    NOT NULL DEFAULT 'draft';

-- Buat index pengganti lebih dulu karena foreign key ruangan_id masih
-- membutuhkan index; setelah itu unique constraint lama dapat dihapus.
SET @sql = (
  SELECT IF(
    COUNT(*) = 0,
    'CREATE INDEX idx_peminjaman_ruangan_tanggal ON peminjaman (ruangan_id, tanggal)',
    'SELECT 1'
  )
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = @schema_name
    AND TABLE_NAME = 'peminjaman'
    AND INDEX_NAME = 'idx_peminjaman_ruangan_tanggal'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- Menghapus batasan satu peminjaman per ruangan per hari (aman dijalankan berulang)
SET @sql = (
  SELECT IF(
    COUNT(*) > 0,
    'ALTER TABLE peminjaman DROP INDEX uq_ruangan_tanggal',
    'SELECT 1'
  )
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = @schema_name
    AND TABLE_NAME = 'peminjaman'
    AND INDEX_NAME = 'uq_ruangan_tanggal'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(
    COUNT(*) = 0,
    'CREATE INDEX idx_peminjaman_status ON peminjaman (status)',
    'SELECT 1'
  )
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = @schema_name
    AND TABLE_NAME = 'peminjaman'
    AND INDEX_NAME = 'idx_peminjaman_status'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
