import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Egg } from 'lucide-react';
import { api } from '../api.js';
import { Button, ErrorNote, Field } from '../components/ui.jsx';

export default function ResetPassword() {
  // Supabase puts the token in the URL hash: #access_token=...&type=recovery
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const token = hash.get('access_token');
  const linkError = hash.get('error_description');

  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!pw || !pw2) return setError('Please fill in both password fields.');
    if (pw.length < 6) return setError('Password must be at least 6 characters.');
    if (pw !== pw2) return setError('Passwords do not match.');
    setBusy(true);
    try {
      await api('/auth/reset-password', { method: 'POST', body: { access_token: token, password: pw } });
      window.history.replaceState(null, '', '/reset-password'); // remove the token from the address bar
      setDone(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const invalid = !token || linkError;

  return (
    <div className="min-h-screen grid place-items-center p-4 bg-gradient-to-br from-cream via-white to-hydro-50">
      <div className="w-full max-w-md">
        <div className="text-center mb-6">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-brand-600 text-white grid place-items-center mb-3"><Egg size={30} /></div>
          <h1 className="text-2xl font-extrabold text-slate-900">HatchSense<span className="text-brand-600">.io</span></h1>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6">
          {done ? (
            <div className="text-center space-y-4">
              <CheckCircle2 size={40} className="mx-auto text-brand-600" />
              <h2 className="text-lg font-bold text-slate-900">Password updated</h2>
              <p className="text-sm text-slate-500">You can now sign in with your new password.</p>
              <Link to="/login" className="block"><Button className="w-full">Go to Sign In</Button></Link>
            </div>
          ) : invalid ? (
            <div className="text-center space-y-4">
              <AlertTriangle size={40} className="mx-auto text-heat-600" />
              <h2 className="text-lg font-bold text-slate-900">Link invalid or expired</h2>
              <p className="text-sm text-slate-500">Reset links work once and expire after a short time. Please request a new one from the sign-in page.</p>
              <Link to="/login" className="block"><Button className="w-full">Back to Sign In</Button></Link>
            </div>
          ) : (
            <form onSubmit={submit} noValidate className="space-y-3.5">
              <h2 className="text-lg font-bold text-slate-900">Set a new password</h2>
              <p className="text-sm text-slate-500">Choose a password you have not used before.</p>
              <Field label="New password" type="password" placeholder="At least 6 characters" value={pw} autoComplete="new-password"
                onChange={(e) => { setPw(e.target.value); setError(''); }} error={!!error && !pw} />
              <Field label="Confirm new password" type="password" placeholder="Repeat the password" value={pw2} autoComplete="new-password"
                onChange={(e) => { setPw2(e.target.value); setError(''); }} error={!!error && !pw2} />
              {error && <ErrorNote><AlertTriangle size={14} className="inline -mt-0.5 mr-1" />{error}</ErrorNote>}
              <Button disabled={busy} className="w-full">{busy ? 'Saving…' : 'Update password'}</Button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
