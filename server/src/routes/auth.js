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

export default r;
