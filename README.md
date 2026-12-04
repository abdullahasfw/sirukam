# SIRUKAM — Sistem Peminjaman Ruang Kampus

Aplikasi web peminjaman ruangan kampus: mahasiswa/staf mengajukan peminjaman, admin memverifikasi, dan surat bukti peminjaman dapat dicetak.

**Stack:** React 18 (Vite) + Node.js/Express + MySQL

**Image Docker Hub:** [https://hub.docker.com/r/d4n13l7th/projek-popl](https://hub.docker.com/r/d4n13l7th/projek-popl) — tag `d4n13l7th/projek-popl:submit-UTS`

---

## Menjalankan dengan Docker (recommended)

```bash
git clone https://github.com/abdullahasfw/sirukam.git
cd sirukam
docker compose up -d --build
```

Aplikasi tersedia di **http://localhost:5000** (frontend + API dalam satu container).

- Container `sirukam-app` — Express + hasil build React (port 5000)
- Container `sirukam-db` — MySQL 8.0, skema & data awal di otomatis diimport dari `database.sql`

Perintah lain:

```bash
docker compose logs -f app    # log backend
docker compose down -v        # hentikan & hapus volume DB
```

Pull image tanpa build:

```bash
docker pull d4n13l7th/projek-popl:submit-UTS
docker run -p 5000:5000 -e DB_HOST=<host-mysql> d4n13l7th/projek-popl:submit-UTS
```

## Menjalankan manual (development)

Prasyarat: Node.js 20+, MySQL berjalan dengan database `peminjaman_ruang` (import `database.sql`).

```bash
# Backend (port 5000)
cd backend && npm install && npm start

# Frontend (port 5173, butuh backend aktif)
cd frontend && npm install && npm run dev
```

Variabel lingkungan backend: `PORT`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `JWT_SECRET`.
`JWT_SECRET` wajib diisi saat `NODE_ENV=production`; tanpa nilai tersebut server menolak start.

## Fitur

- Registrasi & login (JWT, password di-hash bcrypt) dengan role `admin`/`pemohon` dan kategori `mahasiswa`/`staf`
- Dashboard peminjaman: tambah, edit, ajukan, dan hapus draft milik sendiri
- Timeslot peminjaman dengan validasi `jam_selesai > jam_mulai` dan pengecekan bentrok saat pengajuan/disetujui
- Draft tidak memblokir ruangan; jadwal bersebelahan diperbolehkan
- Ketersediaan ruangan mengikuti tanggal dan rentang waktu
- Admin: filter laporan, menyetujui, dan menolak pengajuan dengan alasan wajib
- Surat bukti peminjaman (`/surat/:id`) dengan nomor surat otomatis, status, dan alasan penolakan
- Logging Winston untuk request HTTP dan error backend
- CI GitHub Actions: lint backend/frontend, unit test backend, build frontend, dan integration test API

## API

Base URL: `http://localhost:5000/api` — semua endpoint di bawah butuh header `Authorization: Bearer <token>` kecuali register & login.

| Method | Endpoint | Akses | Deskripsi |
|---|---|---|---|
| POST | `/register` | Publik | Registrasi `{username, password, kategori}`; `role` tidak dapat diisi dari sini |
| POST | `/login` | Publik | Login → `{token, username, role, kategori}` |
| GET | `/ruangan` | Auth | Daftar ruangan |
| GET | `/ruangan/available?tanggal=&jam_mulai=&jam_selesai=&exclude_id=` | Auth | Ruangan + status `isBooked` pada rentang waktu |
| GET | `/peminjaman` | Auth | Daftar peminjaman milik user |
| POST | `/peminjaman` | Auth | Buat draft (tidak memblokir ruangan) |
| GET | `/peminjaman/:id` | Auth | Detail peminjaman milik sendiri; admin boleh semua |
| PUT | `/peminjaman/:id` | Auth | Edit draft milik sendiri |
| DELETE | `/peminjaman/:id` | Auth | Hapus draft milik sendiri |
| PUT | `/peminjaman/:id/ajukan` | Auth | Ajukan draft → `diajukan` (cek bentrok) |
| GET | `/admin/peminjaman?tanggal=&ruangan_id=&status=` | Admin | Laporan/filter seluruh peminjaman |
| PUT | `/peminjaman/:id/approve` | Admin | Setujui pengajuan (cek bentrok) |
| PUT | `/peminjaman/:id/reject` | Admin | Tolak pengajuan, `{alasan}` wajib |

Status peminjaman: `draft` → `diajukan` → `disetujui` / `ditolak`. Hanya `diajukan` dan `disetujui` yang memblokir jadwal.

## Pengujian

```bash
# Backend: lint + unit test validasi
cd backend && npm run lint && npm test

# Integration test API (backend berjalan, DB test bersih dari database.sql)
BASE_URL=http://127.0.0.1:5055/api bash backend/tests/api.integration.test.sh

# Frontend: lint + production build
cd frontend && npm run lint && npm run build
```

Integration test mencakup register/login, pembatasan role, CRUD draft, ajukan, bentrok timeslot, jadwal bersebelahan, approve/reject + alasan, filter laporan, akses tidak sah, dan submit bersamaan (race condition). CI menjalankan semua pemeriksaan ini lewat job `build-and-lint` dan `integration-test`.

## Struktur Proyek

```
sirukam/
├── backend/
│   └── server.js          # Express + MySQL + JWT
├── frontend/
│   └── src/               # React (pages, App, css)
├── database.sql           # Skema + data awal
├── Dockerfile             # Multi-stage: build React → runtime Node
├── docker-compose.yml     # app + mysql
└── docker/mysql/Dockerfile # image MySQL dengan skema terpasang
```

## Design Pattern

### 1. Middleware Pattern (Chain of Responsibility) — autentikasi JWT

Setiap request yang dilindungi melewati rantai middleware `auth`; request berhenti dengan 401 bila token tidak valid, atau lanjut ke handler berikutnya.

```js
// backend/server.js
const auth = async (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Token tidak ditemukan' });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const [rows] = await db.query(
      'SELECT id, username, role, kategori FROM users WHERE id = ?',
      [payload.id]
    );
    if (!rows.length) return res.status(401).json({ error: 'User tidak ditemukan' });
    req.user = rows[0]; // role selalu dibaca dari DB, bukan dari token
    next();             // lanjut ke handler berikutnya
  } catch (err) {
    logger.error('Auth gagal', { message: err.message });
    res.status(401).json({ error: 'Token tidak valid atau kedaluwarsa' });
  }
};

app.get('/api/peminjaman', auth, async (req, res) => { ... });
```

### 2. Template Method / Wrapper — guard rute privat di frontend

`PrivateRoute` mendefinisikan kerangka pengecekan sesi; tiap rute tinggal membungkusnya.

```jsx
// frontend/src/App.jsx
function PrivateRoute({ children }) {
  return localStorage.getItem('token') ? children : <Navigate to="/login" />;
}

<Route path="/" element={<PrivateRoute><Dashboard /></PrivateRoute>} />
<Route path="/surat/:id" element={<PrivateRoute><SuratPinjam /></PrivateRoute>} />
```

### 3. Facade Pattern — endpoint CRUD menyederhanakan akses DB

Handler menyederhanakan operasi multi-query (validasi + insert + pesan ramah) di balik satu API.

```js
// backend/server.js
app.post('/api/peminjaman', auth, async (req, res) => {
  const input = validateBooking(req.body);
  if (input.error) return res.status(400).json({ error: input.error });
  try {
    const [rooms] = await db.query('SELECT kapasitas FROM ruangan WHERE id = ?', [input.ruanganId]);
    if (!rooms.length) return res.status(404).json({ error: 'Ruangan tidak ditemukan' });
    if (input.jumlahOrang > rooms[0].kapasitas)
      return res.status(400).json({ error: 'Jumlah orang melebihi kapasitas ruangan' });

    // Draft tidak mengecek bentrok; pengecekan dilakukan saat ajukan/approve.
    const [result] = await db.query('INSERT INTO peminjaman (...) VALUES (...)', [...]);
    res.status(201).json({ message: 'Draft peminjaman berhasil dibuat.', id: result.insertId });
  } catch (err) {
    logger.error('Gagal membuat peminjaman', { message: err.message });
    res.status(500).json({ error: 'Terjadi kesalahan pada server' });
  }
});
```

### 4. Repository-ish (Data Access Terpusat) — pool `db` tunggal

Semua akses database lewat satu pool `mysql2`, sehingga koneksi & konfigurasi terpusat dan mudah diganti lewat environment variable.

## User Story

- **Sebagai** mahasiswa, **saya** ingin mendaftar dan login **supaya** bisa mengajukan peminjaman ruangan.
- **Sebagai** mahasiswa, **saya** ingin melihat ruangan yang tersedia pada tanggal tertentu **supaya** tidak memilih ruangan yang sudah dibooking.
- **Sebagai** mahasiswa, **saya** ingin mengajukan/mengedit/menghapus peminjaman **supaya** pengajuan saya akurat.
- **Sebagai** mahasiswa, **saya** ingin melihat surat bukti peminjaman yang bisa dicetak **supaya** ada bukti resmi.
- **Sebagai** admin, **saya** ingin menyetujui/menolak pengajuan **supaya** pemakaian ruangan terkendali.

Dokumentasi Agile/Scrum lengkap (backlog, sprint planning/review/retro) ada di [`docs/`](docs/).

## Anggota Kelompok

| Nama | NIM |
|---|---|
| Abdullah Asy-Syifawi | 2408107010042 |
| Ahmad Daniel Chalid | 2408107010061 |
