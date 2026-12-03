import { Router } from 'express';
import { z } from 'zod';
import { admin, anon } from '../supabase.js';
import { ah, HttpError, must } from '../utils.js';
import { requireUser } from '../middleware.js';
import { provisionDevice } from '../services/provision.js';

const r = Router();

async function signIn(email, password) {
  const { data, error } = await anon.auth.signInWithPassword({ email, password });
  if (error) throw new HttpError(401, 'Incorrect email or password');
  return { token: data.session.access_token, expires_at: data.session.expires_at, user: data.user };
}

const registerSchema = z.object({
  full_name: z.string().trim().min(1, 'Full name is required'),
  email: z.string().trim().email('Enter a valid email'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  device_code: z.string().trim().optional(),
});

r.post('/register', ah(async (req, res) => {
  const b = registerSchema.parse(req.body);
  const { data, error } = await admin.auth.admin.createUser({
    email: b.email, password: b.password, email_confirm: true, user_metadata: { full_name: b.full_name },
  });
  if (error) throw new HttpError(400, error.message);
  try {
    await provisionDevice(data.user.id, b.device_code || `ESP32-INC-${Math.random().toString(16).slice(2, 6).toUpperCase()}`);
  } catch (e) {
    await admin.auth.admin.deleteUser(data.user.id); // roll back so the email can be reused
    throw e;
  }
  res.status(201).json(await signIn(b.email, b.password));
}));

r.post('/login', ah(async (req, res) => {
  const { email, password } = z.object({ email: z.string().email(), password: z.string().min(1) }).parse(req.body);
  res.json(await signIn(email, password));
}));

// "Instant Demo Login": signs in as the Operator demo account (created on first use)
r.post('/demo', ah(async (_req, res) => {
  const email = process.env.DEMO_EMAIL || 'operator@hatchsense.io';
  const password = process.env.DEMO_PASSWORD || 'demo-operator-2026';
  const { data } = await admin.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { full_name: 'Operator' },
  });
  if (data?.user) await provisionDevice(data.user.id, 'ESP32-INC-DEMO', { seed: true });
  res.json(await signIn(email, password));
}));

r.get('/me', requireUser, ah(async (req, res) => {
  const profile = must(await admin.from('profiles').select('full_name').eq('id', req.user.id).maybeSingle());
  res.json({
    user: { id: req.user.id, email: req.user.email, full_name: profile?.full_name ?? 'Operator' },
    device: req.device && {
      id: req.device.id, device_code: req.device.device_code, name: req.device.name,
      simulated: req.device.simulated, api_key: req.device.api_key,
    },
  });
}));

// ---- Forgot / reset password -------------------------------------------------
const allowedOrigins = () => (process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(',').map((o) => o.trim());
const demoEmail = () => (process.env.DEMO_EMAIL || 'operator@hatchsense.io').toLowerCase();

// Step 1: email a reset link. Always answers "ok" so nobody can probe which emails exist.
r.post('/forgot-password', ah(async (req, res) => {
  const { email, origin } = z.object({
    email: z.string().trim().email('Enter a valid email address'),
    origin: z.string().optional(),
  }).parse(req.body);
  const base = allowedOrigins().includes(origin) ? origin : allowedOrigins()[0];
  if (email.toLowerCase() !== demoEmail()) { // the shared demo account is never reset
    const { error } = await anon.auth.resetPasswordForEmail(email, { redirectTo: `${base}/reset-password` });
    if (error?.status === 429) throw new HttpError(429, 'Too many reset requests. Please wait a few minutes and try again.');
    if (error) console.error('[forgot-password]', error.message);
  }
  res.json({ ok: true });
}));

// Step 2: the reset page sends the token from the email link plus the new password.
r.post('/reset-password', ah(async (req, res) => {
  const { access_token, password } = z.object({
    access_token: z.string().min(10, 'Reset link is invalid'),
    password: z.string().min(6, 'Password must be at least 6 characters'),
  }).parse(req.body);
  const { data, error } = await admin.auth.getUser(access_token);
  if (error || !data.user) throw new HttpError(401, 'This reset link is invalid or has expired. Please request a new one.');
  if (data.user.email?.toLowerCase() === demoEmail()) throw new HttpError(403, 'The demo account password cannot be changed.');
  const { error: e2 } = await admin.auth.admin.updateUserById(data.user.id, { password });
  if (e2) throw new HttpError(400, e2.message);
  res.json({ ok: true });
}));

export default r;
