import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import AdminDashboard from './pages/AdminDashboard';
import SuratPinjam from './pages/SuratPinjam';
import NotFound from './pages/NotFound';

/* Proteksi route: redirect ke /login jika belum ada token */
function PrivateRoute({ children }) {
  return localStorage.getItem('token') ? children : <Navigate to="/login" />;
}

/* Proteksi route admin: hanya role admin yang boleh mengakses */
function AdminRoute({ children }) {
  if (!localStorage.getItem('token')) return <Navigate to="/login" />;
  return localStorage.getItem('role') === 'admin' ? children : <Navigate to="/" />;
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/" element={<PrivateRoute><Dashboard /></PrivateRoute>} />
        <Route path="/admin" element={<AdminRoute><AdminDashboard /></AdminRoute>} />
        <Route path="/surat/:id" element={<PrivateRoute><SuratPinjam /></PrivateRoute>} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  );
}
