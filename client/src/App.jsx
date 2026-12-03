import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import Layout from './components/Layout.jsx';
import Auth from './pages/Auth.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Controls from './pages/Controls.jsx';
import Alerts from './pages/Alerts.jsx';
import History from './pages/History.jsx';
import ResetPassword from './pages/ResetPassword.jsx';

export default function App() {
  const { me, loading } = useAuth();
  const { pathname } = useLocation();
  if (pathname === '/reset-password') return <ResetPassword />; // reachable signed in or out
  if (loading) return <div className="min-h-screen grid place-items-center text-slate-500">Loading…</div>;
  if (!me) {
    return (
      <Routes>
        <Route path="/login" element={<Auth />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="controls" element={<Controls />} />
        <Route path="alerts" element={<Alerts />} />
        <Route path="history" element={<History />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
