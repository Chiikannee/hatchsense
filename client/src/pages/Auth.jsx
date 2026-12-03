import { useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Egg, Zap } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Button, ErrorNote, Field } from '../components/ui.jsx';

export default function Auth() {
  const { login, register, demo } = useAuth();
  const [mode, setMode] = useState('login'); // login | register | forgot
  const [f, setF] = useState({ full_name: '', email: '', password: '', device_code: '' });
  const [missing, setMissing] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const isLogin = mode === 'login';
  const isForgot = mode === 'forgot';

  const set = (k) => (e) => {
    setF({ ...f, [k]: e.target.value });
    setMissing(missing.filter((m) => m !== k));
    setError('');
  };
  const switchMode = (m) => { setMode(m); setMissing([]); setError(''); setSent(false); };

  const run = async (fn) => {
    setBusy(true);
    try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  const submit = (e) => {
    e.preventDefault();
    if (isForgot) {
      if (!f.email.trim()) { setMissing(['email']); return setError('Please enter your email address.'); }
      return run(async () => {
        await api('/auth/forgot-password', { method: 'POST', body: { email: f.email.trim(), origin: window.location.origin } });
        setSent(true);
      });
    }
    const required = isLogin ? ['email', 'password'] : ['full_name', 'email', 'password'];
    const empty = required.filter((k) => !f[k].trim());
    setMissing(empty);
    if (empty.length) return setError('Please fill in all fields before continuing.');
    run(() => (isLogin ? login(f.email, f.password) : register(f)));
  };

  return (
    <div className="min-h-screen grid place-items-center p-4 bg-gradient-to-br from-cream via-white to-hydro-50">
      <div className="w-full max-w-md">
        <div className="text-center mb-6">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-brand-600 text-white grid place-items-center mb-3"><Egg size={30} /></div>
          <h1 className="text-2xl font-extrabold text-slate-900">HatchSense<span className="text-brand-600">.io</span></h1>
          <p className="text-sm text-slate-500">Smart Egg Incubator Management System</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6">
          {!isForgot && (
            <div className="grid grid-cols-2 bg-slate-100 rounded-xl p-1 mb-5">
              {[['login', 'Sign In'], ['register', 'Create Account']].map(([k, l]) => (
                <button key={k} type="button" onClick={() => switchMode(k)}
                  className={`min-h-[40px] rounded-lg text-sm font-semibold ${mode === k ? 'bg-white shadow text-slate-900' : 'text-slate-500'}`}>{l}</button>
              ))}
            </div>
          )}
          <h2 className="text-lg font-bold text-slate-900">
            {isForgot ? 'Forgot your password?' : isLogin ? 'Operator Sign In' : 'Create your account'}
          </h2>
          <p className="text-sm text-slate-500 mb-4">
            {isForgot ? 'Enter your account email and we will send you a link to set a new password.'
              : isLogin ? 'Sign in to monitor and manage your incubator.' : 'Register and link your incubator device.'}
          </p>

          {isForgot && sent ? (
            <div className="space-y-4">
              <div className="flex gap-3 bg-brand-50 border border-brand-100 text-brand-700 rounded-xl p-3 text-sm">
                <CheckCircle2 size={18} className="shrink-0 mt-0.5" />
                <p>If an account exists for <strong>{f.email}</strong>, a reset link is on its way. Check your inbox and spam folder. The link expires after a short time.</p>
              </div>
              <Button variant="ghost" className="w-full" onClick={() => switchMode('login')}><ArrowLeft size={16} /> Back to Sign In</Button>
            </div>
          ) : (
            <form onSubmit={submit} noValidate className="space-y-3.5">
              {mode === 'register' && <Field label="Full Name" placeholder="Operator" value={f.full_name} onChange={set('full_name')} error={missing.includes('full_name')} />}
              <Field label="Email Address" type="email" placeholder="you@example.com" value={f.email} onChange={set('email')} error={missing.includes('email')} autoComplete="email" />
              {!isForgot && <Field label="Password" type="password" placeholder="Password" value={f.password} onChange={set('password')} error={missing.includes('password')} autoComplete={isLogin ? 'current-password' : 'new-password'} />}
              {isLogin && (
                <div className="text-right -mt-1.5">
                  <button type="button" onClick={() => switchMode('forgot')} className="text-sm font-semibold text-brand-700 hover:underline">Forgot password?</button>
                </div>
              )}
              {mode === 'register' && <Field label="Incubator Device ID (optional)" placeholder="ESP32-INC-04A9" value={f.device_code} onChange={set('device_code')} />}
              {error && <ErrorNote><AlertTriangle size={14} className="inline -mt-0.5 mr-1" />{error}</ErrorNote>}
              <Button disabled={busy} className="w-full">
                {isForgot ? 'Send reset link' : isLogin ? 'Sign In' : 'Create Account'} <ArrowRight size={16} />
              </Button>
              {isForgot && (
                <Button type="button" variant="ghost" className="w-full" onClick={() => switchMode('login')}><ArrowLeft size={16} /> Back to Sign In</Button>
              )}
            </form>
          )}

          {!isForgot && (
            <>
              <div className="flex items-center gap-3 my-5 text-xs text-slate-400">
                <span className="flex-1 h-px bg-slate-200" />QUICK ACCESS<span className="flex-1 h-px bg-slate-200" />
              </div>
              <Button variant="ghost" disabled={busy} className="w-full" onClick={() => run(demo)}>
                <Zap size={16} className="text-heat-600" /> Instant Demo Login
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
