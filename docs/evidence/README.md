# Bukti Pengujian dan Demo UAS

Branch: `development` — commit terakhir saat bukti dibuat: `06a274d`.

| File | Keterangan |
|---|---|
| `login.png` | Halaman login aplikasi. |
| `dashboard-pemohon.png` | Dashboard pemohon dengan form tanggal/jam dan ketersediaan ruangan. |
| `admin-dashboard.png` | Dashboard admin: filter laporan, approve, dan reject. |
| `ci-success.png` | Halaman GitHub Actions run `47261756272` yang sukses. |
| `logging.png` | Contoh log Winston terstruktur (level, timestamp, request). |
| `deployment-local.png` | Status container Docker Compose dan aplikasi merespons HTTP 200. |

## Perintah verifikasi

```bash
cd backend && npm run lint && npm test
cd frontend && npm run lint && npm run build
BASE_URL=http://127.0.0.1:5055/api bash backend/tests/api.integration.test.sh
```

Hasil terakhir:

- Unit test backend: 8/8 lulus.
- Integration test API: 51/51 lulus pada database MySQL baru.
- Frontend production build: lulus.
- CI GitHub Actions: `build-and-lint` dan `integration-test` sukses.
- `npm audit --omit=dev`: 0 kerentanan.
