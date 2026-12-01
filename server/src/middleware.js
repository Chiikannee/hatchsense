import { admin } from './supabase.js';
import { ah, HttpError, must } from './utils.js';

// Website requests: "Authorization: Bearer <supabase access token>"
export const requireUser = ah(async (req, _res, next) => {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) throw new HttpError(401, 'Not signed in');
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, 'Session expired. Please sign in again.');
  req.user = data.user;
  req.device = must(
    await admin.from('devices').select('*').eq('owner_id', data.user.id)
      .order('created_at').limit(1).maybeSingle()
  );
  next();
});

// ESP32 requests: "x-api-key: <device api_key>"
export const requireDeviceKey = ah(async (req, _res, next) => {
  const key = req.headers['x-api-key'];
  if (!key) throw new HttpError(401, 'Missing x-api-key header');
  const dev = must(await admin.from('devices').select('*').eq('api_key', key).maybeSingle());
  if (!dev) throw new HttpError(401, 'Invalid device key');
  req.device = dev;
  next();
});

export const needDevice = (req) => {
  if (!req.device) throw new HttpError(404, 'No incubator is linked to this account');
  return req.device;
};
