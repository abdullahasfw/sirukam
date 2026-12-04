USE peminjaman_ruang;

-- Menambahkan role dan kategori pengguna
ALTER TABLE users
  ADD COLUMN role ENUM('admin', 'pemohon')
    NOT NULL DEFAULT 'pemohon',
  ADD COLUMN kategori ENUM('mahasiswa', 'staf')
    NOT NULL DEFAULT 'mahasiswa';

-- Menetapkan akun admin yang sudah ada
UPDATE users
SET role = 'admin'
WHERE username = 'admin';

-- Menambahkan waktu peminjaman dan alasan penolakan
ALTER TABLE peminjaman
  ADD COLUMN jam_mulai TIME NOT NULL DEFAULT '08:00:00',
  ADD COLUMN jam_selesai TIME NOT NULL DEFAULT '09:00:00',
  ADD COLUMN alasan_penolakan TEXT NULL;

-- Memperbarui status peminjaman
ALTER TABLE peminjaman
  MODIFY COLUMN status
    ENUM('draft', 'diajukan', 'disetujui', 'ditolak')
    NOT NULL DEFAULT 'draft';

-- Menghapus batasan satu peminjaman per ruangan per hari
ALTER TABLE peminjaman
  DROP INDEX uq_ruangan_tanggal;

-- Mengganti dengan index pencarian
CREATE INDEX idx_peminjaman_ruangan_tanggal
  ON peminjaman (ruangan_id, tanggal);

CREATE INDEX idx_peminjaman_status
  ON peminjaman (status);
