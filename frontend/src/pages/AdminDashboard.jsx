import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BsBoxArrowRight, BsCheckCircle, BsXCircle,
  BsFileEarmarkText, BsFunnel, BsArrowLeft
} from 'react-icons/bs';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const EMPTY_FILTER = { tanggal: '', ruangan_id: '', status: '' };

export default function AdminDashboard() {
  const [list, setList] = useState([]);
  const [ruangan, setRuangan] = useState([]);
  const [filter, setFilter] = useState(EMPTY_FILTER);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const username = localStorage.getItem('username');

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${localStorage.getItem('token')}`
  };

  const handleUnauthorized = (res) => {
    if (res.status === 401) {
      localStorage.clear();
      navigate('/login');
      return true;
    }
    if (res.status === 403) {
      navigate('/');
      return true;
    }
    return false;
  };

  useEffect(() => {
    const loadRuangan = async () => {
      try {
        const res = await fetch(`${API}/ruangan`, { headers });
        if (handleUnauthorized(res)) return;
        const data = await res.json();
        if (res.ok) setRuangan(data);
      } catch {
        /* server down — ditangani saat memuat daftar peminjaman */
      }
    };
    loadRuangan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (filter.tanggal) params.set('tanggal', filter.tanggal);
        if (filter.ruangan_id) params.set('ruangan_id', filter.ruangan_id);
        if (filter.status) params.set('status', filter.status);
        const query = params.toString();

        const res = await fetch(`${API}/admin/peminjaman${query ? `?${query}` : ''}`, { headers });
        if (handleUnauthorized(res)) return;
        const data = await res.json();
        if (!res.ok) return setError(data.error);
        setList(data);
        setError('');
      } catch {
        setError('Gagal menghubungi server. Pastikan backend berjalan.');
      } finally {
        setLoading(false);
      }
    };
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  const handleFilterChange = (e) => {
    setFilter({ ...filter, [e.target.name]: e.target.value });
  };

  const resetFilter = () => {
    setFilter(EMPTY_FILTER);
  };

  const handleApprove = async (id) => {
    if (!window.confirm('Setujui peminjaman ini?')) return;
    setError('');
    setInfo('');
    try {
      const res = await fetch(`${API}/peminjaman/${id}/approve`, { method: 'PUT', headers });
      if (handleUnauthorized(res)) return;
      const data = await res.json();
      if (!res.ok) return setError(data.error);
      setInfo('Peminjaman berhasil disetujui.');
      setFilter({ ...filter });
    } catch {
      setError('Gagal menghubungi server. Pastikan backend berjalan.');
    }
  };

  const handleReject = async (id) => {
    const alasan = window.prompt('Masukkan alasan penolakan:');
    if (alasan === null) return;
    if (!alasan.trim()) {
      setInfo('');
      return setError('Alasan penolakan wajib diisi.');
    }

    setError('');
    setInfo('');
    try {
      const res = await fetch(`${API}/peminjaman/${id}/reject`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ alasan: alasan.trim() })
      });
      if (handleUnauthorized(res)) return;
      const data = await res.json();
      if (!res.ok) return setError(data.error);
      setInfo('Peminjaman berhasil ditolak.');
      setFilter({ ...filter });
    } catch {
      setError('Gagal menghubungi server. Pastikan backend berjalan.');
    }
  };

  const handleLogout = () => {
    localStorage.clear();
    navigate('/login');
  };

  return (
    <>
      <nav className="navbar navbar-expand navbar-dark navbar-custom">
        <div className="container">
          <span className="navbar-brand">SIRUKAM Admin</span>
          <div className="d-flex align-items-center gap-3">
            <span className="navbar-text">Halo, <strong>{username}</strong></span>
            <Link to="/" className="btn btn-outline-light btn-sm">
              <BsArrowLeft /> Dashboard
            </Link>
            <button className="btn btn-outline-light btn-sm" onClick={handleLogout}>
              <BsBoxArrowRight /> Logout
            </button>
          </div>
        </div>
      </nav>

      <div className="container py-4 fade-in">
        {error && <div className="alert alert-danger py-2">{error}</div>}
        {info && <div className="alert alert-success py-2">{info}</div>}

        <div className="card form-card mb-4">
          <div className="card-body">
            <h5 className="mb-3"><BsFunnel /> Filter Laporan</h5>
            <div className="row g-3 align-items-end">
              <div className="col-md-3">
                <label className="form-label fw-semibold">Tanggal</label>
                <input
                  type="date"
                  name="tanggal"
                  className="form-control"
                  value={filter.tanggal}
                  onChange={handleFilterChange}
                />
              </div>
              <div className="col-md-4">
                <label className="form-label fw-semibold">Ruangan</label>
                <select
                  name="ruangan_id"
                  className="form-select"
                  value={filter.ruangan_id}
                  onChange={handleFilterChange}
                >
                  <option value="">Semua ruangan</option>
                  {ruangan.map((r) => (
                    <option key={r.id} value={r.id}>{r.nama_ruang}</option>
                  ))}
                </select>
              </div>
              <div className="col-md-3">
                <label className="form-label fw-semibold">Status</label>
                <select
                  name="status"
                  className="form-select"
                  value={filter.status}
                  onChange={handleFilterChange}
                >
                  <option value="">Semua status</option>
                  <option value="draft">Draft</option>
                  <option value="diajukan">Diajukan</option>
                  <option value="disetujui">Disetujui</option>
                  <option value="ditolak">Ditolak</option>
                </select>
              </div>
              <div className="col-md-2">
                <button type="button" className="btn btn-outline-secondary w-100" onClick={resetFilter}>
                  Reset
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="card dashboard-card">
          <div className="card-body">
            <h5 className="mb-3">Laporan Peminjaman</h5>

            {loading ? (
              <p className="text-muted">Memuat data...</p>
            ) : list.length === 0 ? (
              <p className="text-muted">Tidak ada peminjaman yang cocok dengan filter.</p>
            ) : (
              <div className="table-responsive">
                <table className="table table-hover mb-0">
                  <thead>
                    <tr>
                      <th>Pemohon</th>
                      <th>Ruangan</th>
                      <th>Tanggal</th>
                      <th>Jam</th>
                      <th>Tujuan</th>
                      <th>Orang</th>
                      <th>Status</th>
                      <th className="text-center">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((row) => (
                      <tr key={row.id}>
                        <td>
                          {row.username}
                          <div className="text-muted small text-capitalize">{row.kategori}</div>
                        </td>
                        <td>{row.nama_ruang}</td>
                        <td>{row.tanggal}</td>
                        <td>{row.jam_mulai} - {row.jam_selesai}</td>
                        <td><span className={`tujuan-${row.tujuan}`}>{row.tujuan}</span></td>
                        <td>{row.jumlah_orang}</td>
                        <td>
                          <span className={`badge-${row.status}`}>{row.status}</span>
                          {row.status === 'ditolak' && row.alasan_penolakan && (
                            <div className="alasan-penolakan">{row.alasan_penolakan}</div>
                          )}
                        </td>
                        <td className="text-center">
                          {row.status === 'diajukan' && (
                            <>
                              <button className="btn btn-outline-success btn-action me-1"
                                onClick={() => handleApprove(row.id)} title="Setujui">
                                <BsCheckCircle /> Setujui
                              </button>
                              <button className="btn btn-outline-danger btn-action me-1"
                                onClick={() => handleReject(row.id)} title="Tolak">
                                <BsXCircle /> Tolak
                              </button>
                            </>
                          )}
                          <Link to={`/surat/${row.id}`} className="btn btn-outline-secondary btn-action"
                            title="Lihat surat">
                            <BsFileEarmarkText /> Surat
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
