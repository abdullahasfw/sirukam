const express = require('express');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const logger = require('./logger');

const app = express();
app.use(cors());
app.use(express.json());

// HTTP request logging
app.use((req, res, next) => {
  const startedAt = Date.now();

  res.on('finish', () => {
    logger.info('HTTP Request', {
      method: req.method,
      path: req.originalUrl,
      statusCode: res.statusCode,
      durationMs: Date.now() - startedAt
    });
  });

  next();
});

const serverError = (res, err, context) => {
  logger.error('Terjadi kesalahan pada server', {
    context,
    message: err.message,
    stack: err.stack
  });

  return res.status(500).json({
    error: 'Terjadi kesalahan pada server'
  });
};

const configuredJwtSecret = process.env.JWT_SECRET;
if (!configuredJwtSecret) {
  if (process.env.NODE_ENV === 'production') {
    logger.error('JWT_SECRET wajib diset pada environment production');
    process.exit(1);
  }
  logger.warn('JWT_SECRET tidak diset, memakai secret sementara untuk development');
}
const JWT_SECRET = configuredJwtSecret || crypto.randomBytes(32).toString('hex');

// ==================== Koneksi Database ====================
const db = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'peminjaman_ruang',
  dateStrings: true,
  // Serverless: tiap instance cukup sedikit koneksi agar tidak menghabiskan kuota DB
  connectionLimit: Number(process.env.DB_CONNECTION_LIMIT) || 10,
  // MySQL cloud (TiDB, Aiven, dll.) mewajibkan TLS. DB_SSL_CA opsional (isi PEM CA).
  ssl: process.env.DB_SSL === 'true'
    ? {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true,
      ...(process.env.DB_SSL_CA ? { ca: process.env.DB_SSL_CA.replace(/\\n/g, '\n') } : {})
    }
    : undefined
});

// ==================== Konstanta & Validasi ====================
const TUJUAN = ['rapat', 'kelas', 'seminar'];
const KATEGORI = ['mahasiswa', 'staf'];
const STATUS = ['draft', 'diajukan', 'disetujui', 'ditolak'];

const isValidDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
const isValidTime = (value) => /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value);
const normalizeTime = (value) => (value.length === 5 ? `${value}:00` : value);

const validateBooking = (body = {}) => {
  const ruanganId = Number(body.ruangan_id);
  const jumlahOrang = Number(body.jumlah_orang);
  const jumlahMeja = Number(body.jumlah_meja);
  const jumlahKursi = Number(body.jumlah_kursi);
  const { tanggal, jam_mulai, jam_selesai, tujuan } = body;

  if (!ruanganId || !tanggal || !jam_mulai || !jam_selesai || !tujuan)
    return { error: 'Semua field wajib diisi' };
  if (!isValidDate(tanggal))
    return { error: 'Format tanggal tidak valid' };
  if (!isValidTime(jam_mulai) || !isValidTime(jam_selesai))
    return { error: 'Format jam harus HH:MM' };
  if (!TUJUAN.includes(tujuan))
    return { error: 'Tujuan harus rapat, kelas, atau seminar' };
  if (!Number.isInteger(jumlahOrang) || jumlahOrang < 1)
    return { error: 'Jumlah orang minimal 1' };
  if (!Number.isInteger(jumlahMeja) || jumlahMeja < 0)
    return { error: 'Jumlah meja tidak valid' };
  if (!Number.isInteger(jumlahKursi) || jumlahKursi < 0)
    return { error: 'Jumlah kursi tidak valid' };

  const jamMulai = normalizeTime(jam_mulai);
  const jamSelesai = normalizeTime(jam_selesai);
  if (jamSelesai <= jamMulai)
    return { error: 'Jam selesai harus lebih besar dari jam mulai' };

  return {
    ruanganId,
    tanggal,
    jamMulai,
    jamSelesai,
    tujuan,
    jumlahOrang,
    jumlahMeja,
    jumlahKursi
  };
};

const hasConflict = async (connection, ruanganId, tanggal, jamMulai, jamSelesai, excludeId = null) => {
  let query = `
    SELECT id FROM peminjaman
    WHERE ruangan_id = ? AND tanggal = ? AND status IN ('diajukan', 'disetujui')
      AND NOT (jam_selesai <= ? OR jam_mulai >= ?)
  `;
  const params = [ruanganId, tanggal, jamMulai, jamSelesai];

  if (excludeId) {
    query += ' AND id != ?';
    params.push(excludeId);
  }

  const [rows] = await connection.query(query, params);
  return rows.length > 0;
};

const bookingSelect = `
  SELECT p.id, p.user_id, p.ruangan_id, u.username, u.kategori, r.nama_ruang, r.kapasitas,
         p.tanggal, TIME_FORMAT(p.jam_mulai, '%H:%i') AS jam_mulai,
         TIME_FORMAT(p.jam_selesai, '%H:%i') AS jam_selesai,
         p.tujuan, p.jumlah_orang, p.jumlah_meja, p.jumlah_kursi,
         p.status, p.alasan_penolakan
  FROM peminjaman p
  JOIN users u ON p.user_id = u.id
  JOIN ruangan r ON p.ruangan_id = r.id
`;

// ==================== Middleware Auth ====================
const auth = async (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Token tidak ditemukan' });

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const [rows] = await db.query(
      'SELECT id, username, role, kategori FROM users WHERE id = ?',
      [payload.id]
    );

    if (rows.length === 0)
      return res.status(401).json({ error: 'User tidak ditemukan' });

    req.user = rows[0];
    next();
  } catch (err) {
    logger.warn('Autentikasi gagal', { message: err.message });
    res.status(401).json({ error: 'Token tidak valid atau kedaluwarsa' });
  }
};

const adminOnly = (req, res, next) => {
  if (req.user?.role !== 'admin')
    return res.status(403).json({ error: 'Akses ditolak: khusus admin' });
  next();
};

// ==================== Auth Endpoints ====================

app.post('/api/register', async (req, res) => {
  const { username, password } = req.body || {};
  const kategori = req.body?.kategori || 'mahasiswa';

  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password)
    return res.status(400).json({ error: 'Username dan password wajib diisi' });
  if (username.trim().length < 3)
    return res.status(400).json({ error: 'Username minimal 3 karakter' });
  if (password.length < 3)
    return res.status(400).json({ error: 'Password minimal 3 karakter' });
  if (!KATEGORI.includes(kategori))
    return res.status(400).json({ error: 'Kategori harus mahasiswa atau staf' });

  try {
    const [existing] = await db.query('SELECT id FROM users WHERE username = ?', [username.trim()]);
    if (existing.length > 0)
      return res.status(400).json({ error: 'Username sudah digunakan' });

    const hash = await bcrypt.hash(password, 10);
    await db.query(
      'INSERT INTO users (username, password, kategori) VALUES (?, ?, ?)',
      [username.trim(), hash, kategori]
    );
    res.json({ message: 'Registrasi berhasil! Silakan login.' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY')
      return res.status(400).json({ error: 'Username sudah digunakan' });
    return serverError(res, err, 'register');
  }
});

app.post('/api/login', async (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password)
    return res.status(400).json({ error: 'Username dan password wajib diisi' });

  try {
    const [rows] = await db.query('SELECT * FROM users WHERE username = ?', [username.trim()]);
    if (rows.length === 0)
      return res.status(401).json({ error: 'Username atau password salah' });

    const valid = await bcrypt.compare(password, rows[0].password);
    if (!valid)
      return res.status(401).json({ error: 'Username atau password salah' });

    const token = jwt.sign(
      {
        id: rows[0].id,
        username: rows[0].username,
        role: rows[0].role,
        kategori: rows[0].kategori
      },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.json({
      token,
      username: rows[0].username,
      role: rows[0].role,
      kategori: rows[0].kategori
    });
  } catch (err) {
    return serverError(res, err, 'login');
  }
});

// ==================== Ruangan Endpoints ====================

// Semua ruangan
app.get('/api/ruangan', auth, async (req, res) => {
  try {
    const [rows] = await db.query('SELECT * FROM ruangan ORDER BY nama_ruang');
    res.json(rows);
  } catch (err) {
    return serverError(res, err, 'list-ruangan');
  }
});

// Ruangan yang TERSEDIA pada tanggal dan rentang waktu tertentu
app.get('/api/ruangan/available', auth, async (req, res) => {
  const { tanggal, jam_mulai, jam_selesai, exclude_id } = req.query;
  if (!tanggal) return res.status(400).json({ error: 'Parameter tanggal wajib' });
  if (!isValidDate(tanggal))
    return res.status(400).json({ error: 'Format tanggal tidak valid' });
  if ((jam_mulai && !jam_selesai) || (!jam_mulai && jam_selesai))
    return res.status(400).json({ error: 'Jam mulai dan jam selesai harus diisi bersamaan' });
  if (jam_mulai && (!isValidTime(jam_mulai) || !isValidTime(jam_selesai)))
    return res.status(400).json({ error: 'Format jam harus HH:MM' });

  const excludeId = exclude_id ? Number(exclude_id) : null;
  if (exclude_id && (!Number.isInteger(excludeId) || excludeId < 1))
    return res.status(400).json({ error: 'Parameter exclude_id tidak valid' });

  const jamMulai = jam_mulai ? normalizeTime(jam_mulai) : null;
  const jamSelesai = jam_selesai ? normalizeTime(jam_selesai) : null;
  if (jamMulai && jamSelesai && jamSelesai <= jamMulai)
    return res.status(400).json({ error: 'Jam selesai harus lebih besar dari jam mulai' });

  try {
    let bookedQuery = `
      SELECT DISTINCT ruangan_id FROM peminjaman
      WHERE tanggal = ? AND status IN ('diajukan', 'disetujui')
    `;
    const params = [tanggal];

    if (jamMulai && jamSelesai) {
      bookedQuery += ' AND NOT (jam_selesai <= ? OR jam_mulai >= ?)';
      params.push(jamMulai, jamSelesai);
    }

    if (excludeId) {
      bookedQuery += ' AND id != ?';
      params.push(excludeId);
    }

    const [allRooms] = await db.query('SELECT * FROM ruangan ORDER BY nama_ruang');
    const [bookedRows] = await db.query(bookedQuery, params);
    const bookedIds = bookedRows.map((row) => row.ruangan_id);

    const result = allRooms.map((room) => ({
      ...room,
      isBooked: bookedIds.includes(room.id)
    }));

    res.json(result);
  } catch (err) {
    return serverError(res, err, 'available-ruangan');
  }
});

// ==================== CRUD Peminjaman ====================

// READ — data milik user yang login
app.get('/api/peminjaman', auth, async (req, res) => {
  try {
    const [rows] = await db.query(
      `${bookingSelect} WHERE p.user_id = ? ORDER BY p.tanggal DESC, p.jam_mulai ASC`,
      [req.user.id]
    );
    res.json(rows);
  } catch (err) {
    return serverError(res, err, 'list-peminjaman');
  }
});

// READ SINGLE — pemohon hanya boleh melihat miliknya, admin boleh semua
app.get('/api/peminjaman/:id', auth, async (req, res) => {
  try {
    let query = `${bookingSelect} WHERE p.id = ?`;
    const params = [req.params.id];

    if (req.user.role !== 'admin') {
      query += ' AND p.user_id = ?';
      params.push(req.user.id);
    }

    const [rows] = await db.query(query, params);
    if (rows.length === 0)
      return res.status(404).json({ error: 'Data tidak ditemukan' });

    res.json(rows[0]);
  } catch (err) {
    return serverError(res, err, 'detail-peminjaman');
  }
});

// CREATE (selalu draft)
app.post('/api/peminjaman', auth, async (req, res) => {
  const input = validateBooking(req.body);
  if (input.error) return res.status(400).json({ error: input.error });

  try {
    const [room] = await db.query('SELECT kapasitas FROM ruangan WHERE id = ?', [input.ruanganId]);
    if (room.length === 0) return res.status(404).json({ error: 'Ruangan tidak ditemukan' });
    if (input.jumlahOrang > room[0].kapasitas)
      return res.status(400).json({
        error: `Jumlah orang (${input.jumlahOrang}) melebihi kapasitas ruangan (${room[0].kapasitas})`
      });

    const [result] = await db.query(
      `INSERT INTO peminjaman
        (user_id, ruangan_id, tanggal, jam_mulai, jam_selesai, tujuan, jumlah_orang, jumlah_meja, jumlah_kursi)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.user.id,
        input.ruanganId,
        input.tanggal,
        input.jamMulai,
        input.jamSelesai,
        input.tujuan,
        input.jumlahOrang,
        input.jumlahMeja,
        input.jumlahKursi
      ]
    );

    res.json({ message: 'Peminjaman berhasil ditambahkan', id: result.insertId });
  } catch (err) {
    return serverError(res, err, 'create-peminjaman');
  }
});

// UPDATE — hanya draft milik sendiri
app.put('/api/peminjaman/:id', auth, async (req, res) => {
  const input = validateBooking(req.body);
  if (input.error) return res.status(400).json({ error: input.error });

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [owned] = await conn.query(
      "SELECT id FROM peminjaman WHERE id = ? AND user_id = ? AND status = 'draft' FOR UPDATE",
      [req.params.id, req.user.id]
    );
    if (owned.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Data draft tidak ditemukan' });
    }

    const [room] = await conn.query(
      'SELECT kapasitas FROM ruangan WHERE id = ? FOR UPDATE',
      [input.ruanganId]
    );
    if (room.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Ruangan tidak ditemukan' });
    }
    if (input.jumlahOrang > room[0].kapasitas) {
      await conn.rollback();
      return res.status(400).json({
        error: `Jumlah orang (${input.jumlahOrang}) melebihi kapasitas ruangan (${room[0].kapasitas})`
      });
    }

    const [result] = await conn.query(
      `UPDATE peminjaman
       SET ruangan_id = ?, tanggal = ?, jam_mulai = ?, jam_selesai = ?, tujuan = ?,
           jumlah_orang = ?, jumlah_meja = ?, jumlah_kursi = ?
       WHERE id = ? AND user_id = ? AND status = 'draft'`,
      [
        input.ruanganId,
        input.tanggal,
        input.jamMulai,
        input.jamSelesai,
        input.tujuan,
        input.jumlahOrang,
        input.jumlahMeja,
        input.jumlahKursi,
        req.params.id,
        req.user.id
      ]
    );

    if (result.affectedRows === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Data draft tidak ditemukan' });
    }

    await conn.commit();
    res.json({ message: 'Peminjaman berhasil diperbarui' });
  } catch (err) {
    await conn.rollback().catch(() => {});
    return serverError(res, err, 'update-peminjaman');
  } finally {
    conn.release();
  }
});

// DELETE — hanya draft milik sendiri
app.delete('/api/peminjaman/:id', auth, async (req, res) => {
  try {
    const [result] = await db.query(
      "DELETE FROM peminjaman WHERE id = ? AND user_id = ? AND status = 'draft'",
      [req.params.id, req.user.id]
    );
    if (result.affectedRows === 0)
      return res.status(404).json({ error: 'Data draft tidak ditemukan' });

    res.json({ message: 'Peminjaman berhasil dihapus' });
  } catch (err) {
    return serverError(res, err, 'delete-peminjaman');
  }
});

// AJUKAN SURAT (draft → diajukan) dengan validasi bentrok
app.put('/api/peminjaman/:id/ajukan', auth, async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [rows] = await conn.query(
      "SELECT id, ruangan_id, tanggal, jam_mulai, jam_selesai FROM peminjaman WHERE id = ? AND user_id = ? AND status = 'draft' FOR UPDATE",
      [req.params.id, req.user.id]
    );

    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Data draft tidak ditemukan' });
    }

    const booking = rows[0];
    const [room] = await conn.query(
      'SELECT id FROM ruangan WHERE id = ? FOR UPDATE',
      [booking.ruangan_id]
    );
    if (room.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Ruangan tidak ditemukan' });
    }

    const conflict = await hasConflict(
      conn,
      booking.ruangan_id,
      booking.tanggal,
      booking.jam_mulai,
      booking.jam_selesai,
      booking.id
    );
    if (conflict) {
      await conn.rollback();
      return res.status(400).json({ error: 'Jadwal bentrok dengan pengajuan lain yang sudah diajukan atau disetujui' });
    }

    const [result] = await conn.query(
      "UPDATE peminjaman SET status = 'diajukan' WHERE id = ? AND user_id = ? AND status = 'draft'",
      [req.params.id, req.user.id]
    );
    if (result.affectedRows === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Data draft tidak ditemukan' });
    }

    await conn.commit();
    res.json({ message: 'Surat berhasil diajukan' });
  } catch (err) {
    await conn.rollback().catch(() => {});
    return serverError(res, err, 'ajukan-peminjaman');
  } finally {
    conn.release();
  }
});

// ==================== Admin Endpoints ====================

// READ ALL — laporan dengan filter tanggal, ruangan, status
app.get('/api/admin/peminjaman', auth, adminOnly, async (req, res) => {
  const { tanggal, ruangan_id, status } = req.query;
  const conditions = [];
  const params = [];

  if (tanggal) {
    if (!isValidDate(tanggal))
      return res.status(400).json({ error: 'Format tanggal tidak valid' });
    conditions.push('p.tanggal = ?');
    params.push(tanggal);
  }

  if (ruangan_id) {
    const roomId = Number(ruangan_id);
    if (!Number.isInteger(roomId) || roomId < 1)
      return res.status(400).json({ error: 'Ruangan tidak valid' });
    conditions.push('p.ruangan_id = ?');
    params.push(roomId);
  }

  if (status) {
    if (!STATUS.includes(status))
      return res.status(400).json({ error: 'Status tidak valid' });
    conditions.push('p.status = ?');
    params.push(status);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  try {
    const [rows] = await db.query(
      `${bookingSelect} ${where} ORDER BY p.tanggal DESC, p.jam_mulai ASC`,
      params
    );
    res.json(rows);
  } catch (err) {
    return serverError(res, err, 'admin-list-peminjaman');
  }
});

// APPROVE — admin menyetujui pengajuan
app.put('/api/peminjaman/:id/approve', auth, adminOnly, async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [rows] = await conn.query(
      'SELECT id, ruangan_id, tanggal, jam_mulai, jam_selesai, status FROM peminjaman WHERE id = ? FOR UPDATE',
      [req.params.id]
    );
    if (rows.length === 0 || rows[0].status !== 'diajukan') {
      await conn.rollback();
      return res.status(404).json({ error: 'Pengajuan tidak ditemukan atau sudah diproses' });
    }

    const booking = rows[0];
    const [room] = await conn.query(
      'SELECT id FROM ruangan WHERE id = ? FOR UPDATE',
      [booking.ruangan_id]
    );
    if (room.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Ruangan tidak ditemukan' });
    }

    const conflict = await hasConflict(
      conn,
      booking.ruangan_id,
      booking.tanggal,
      booking.jam_mulai,
      booking.jam_selesai,
      booking.id
    );
    if (conflict) {
      await conn.rollback();
      return res.status(400).json({ error: 'Tidak dapat menyetujui karena bentrok dengan pengajuan lain' });
    }

    await conn.query(
      "UPDATE peminjaman SET status = 'disetujui', alasan_penolakan = NULL WHERE id = ?",
      [req.params.id]
    );

    await conn.commit();
    res.json({ message: 'Pengajuan berhasil disetujui' });
  } catch (err) {
    await conn.rollback().catch(() => {});
    return serverError(res, err, 'approve-peminjaman');
  } finally {
    conn.release();
  }
});

// REJECT — admin menolak pengajuan dengan alasan wajib
app.put('/api/peminjaman/:id/reject', auth, adminOnly, async (req, res) => {
  const alasan = typeof req.body?.alasan === 'string' ? req.body.alasan.trim() : '';

  if (!alasan)
    return res.status(400).json({ error: 'Alasan penolakan wajib diisi' });

  try {
    const [result] = await db.query(
      "UPDATE peminjaman SET status = 'ditolak', alasan_penolakan = ? WHERE id = ? AND status = 'diajukan'",
      [alasan, req.params.id]
    );

    if (result.affectedRows === 0)
      return res.status(404).json({ error: 'Pengajuan tidak ditemukan atau sudah diproses' });

    res.json({ message: 'Pengajuan berhasil ditolak' });
  } catch (err) {
    return serverError(res, err, 'reject-peminjaman');
  }
});

// ==================== Serve Frontend Build ====================
const distPath = path.join(__dirname, '../frontend/dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api'))
      return res.status(404).json({ error: 'Endpoint tidak ditemukan' });
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

// ==================== Start Server ====================
const PORT = process.env.PORT || 5000;
if (require.main === module) {
  app.listen(PORT, () => {
    logger.info('Server berhasil dijalankan', {
      port: PORT,
      environment: process.env.NODE_ENV || 'development'
    });
  });
}

module.exports = {
  app,
  validateBooking,
  isValidDate,
  isValidTime,
  normalizeTime
};
