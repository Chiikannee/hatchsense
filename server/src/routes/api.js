import { Router } from 'express';
import { z } from 'zod';
import { admin } from '../supabase.js';
import { ah, HttpError, must } from '../utils.js';
import { needDevice } from '../middleware.js';
import { currentDay, hatchDate, logEvent } from '../services/control.js';
import { simControl } from '../services/simulator.js';

const r = Router();
const dev = (req) => needDevice(req);
const latestBatch = (id) =>
  admin.from('batches').select('*').eq('device_id', id).eq('status', 'ACTIVE')
    .order('created_at', { ascending: false }).limit(1).maybeSingle().then(must);

// ---- Dashboard ------------------------------------------------------------
r.get('/dashboard', ah(async (req, res) => {
  const d = dev(req);
  const [latest, setpoints, actuators, batch, active, recent] = await Promise.all([
    admin.from('readings').select('*').eq('device_id', d.id).order('created_at', { ascending: false }).limit(1).maybeSingle().then(must),
    admin.from('setpoints').select('*').eq('device_id', d.id).single().then(must),
    admin.from('actuator_states').select('*').eq('device_id', d.id).single().then(must),
    latestBatch(d.id),
    admin.from('alerts').select('id', { count: 'exact', head: true }).eq('device_id', d.id).eq('status', 'ACTIVE'),
    admin.from('alerts').select('*').eq('device_id', d.id).order('created_at', { ascending: false }).limit(4).then(must),
  ]);
  const day = batch ? currentDay(batch) : null;
  res.json({
    device: { id: d.id, device_code: d.device_code, mode: d.operating_mode, simulated: d.simulated, last_seen: d.last_seen,
      online: !!d.last_seen && Date.now() - new Date(d.last_seen) < 20000 },
    latest, setpoints, actuators,
    batch: batch && { ...batch, current_day: day, hatch_date: hatchDate(batch), lockdown: day >= 18 },
    active_alerts: active.count ?? 0,
    recent_alerts: recent,
  });
}));

// ---- Readings (charts, table, CSV) ----------------------------------------
const RANGES = { live: 0, '1h': 36e5, '24h': 864e5, '7d': 6048e5 };
async function fetchReadings(deviceId, range, max) {
  if (!(range in RANGES)) throw new HttpError(400, 'range must be live, 1h, 24h or 7d');
  let q = admin.from('readings').select('created_at,temperature,humidity,water_level').eq('device_id', deviceId);
  if (range === 'live') {
    const rows = must(await q.order('created_at', { ascending: false }).limit(40));
    return rows.reverse();
  }
  q = q.gte('created_at', new Date(Date.now() - RANGES[range]).toISOString()).order('created_at').limit(5000);
  const rows = must(await q);
  const step = Math.ceil(rows.length / max); // downsample for charts
  return step > 1 ? rows.filter((_, i) => i % step === 0) : rows;
}
r.get('/readings', ah(async (req, res) => {
  res.json(await fetchReadings(dev(req).id, String(req.query.range || 'live'), Number(req.query.max) || 300));
}));
r.get('/readings/recent', ah(async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  res.json(must(await admin.from('readings').select('*').eq('device_id', dev(req).id)
    .order('created_at', { ascending: false }).limit(limit)));
}));
r.get('/readings/export.csv', ah(async (req, res) => {
  const rows = await fetchReadings(dev(req).id, String(req.query.range || '24h'), 5000);
  const csv = ['timestamp,temperature_c,humidity_pct,water_level_pct',
    ...rows.map((x) => `${x.created_at},${x.temperature},${x.humidity},${x.water_level ?? ''}`)].join('\n');
  res.type('text/csv').attachment('hatchsense-readings.csv').send(csv);
}));

// ---- Controls ------------------------------------------------------------
r.get('/controls', ah(async (req, res) => {
  const d = dev(req);
  const [setpoints, actuators] = await Promise.all([
    admin.from('setpoints').select('*').eq('device_id', d.id).single().then(must),
    admin.from('actuator_states').select('*').eq('device_id', d.id).single().then(must),
  ]);
  res.json({ mode: d.operating_mode, simulated: d.simulated, setpoints, actuators });
}));

r.put('/controls/mode', ah(async (req, res) => {
  const { mode } = z.object({ mode: z.enum(['AUTO', 'MANUAL']) }).parse(req.body);
  const d = dev(req);
  must(await admin.from('devices').update({ operating_mode: mode }).eq('id', d.id));
  await logEvent(d.id, 'MODE_CHANGE', `Operating mode set to ${mode}`, 'MANUAL');
  res.json({ mode });
}));

const actSchema = z.object({
  heater: z.boolean().optional(), fan: z.boolean().optional(), humidifier: z.boolean().optional(),
  servo_angle: z.number().int().min(-90).max(90).optional(),
}).refine((o) => Object.keys(o).length > 0, 'Nothing to update');

r.put('/controls/actuators', ah(async (req, res) => {
  const d = dev(req);
  if (d.operating_mode !== 'MANUAL') throw new HttpError(409, 'Switch to Manual mode to control actuators');
  const body = actSchema.parse(req.body);
  const out = must(await admin.from('actuator_states').update({ ...body, updated_at: new Date().toISOString() })
    .eq('device_id', d.id).select().single());
  const names = { heater: 'Heating bulb', fan: 'Ventilation fan', humidifier: 'Humidifier' };
  for (const [k, v] of Object.entries(body)) {
    await logEvent(d.id, `${k.toUpperCase()}_${v === true ? 'ON' : v === false ? 'OFF' : 'SET'}`,
      k === 'servo_angle' ? `Egg tray angle set to ${v}°` : `${names[k]} turned ${v ? 'ON' : 'OFF'} (manual)`, 'MANUAL');
  }
  res.json(out);
}));

const spSchema = z.object({
  temp_min: z.number().min(30).max(42), temp_max: z.number().min(30).max(42),
  humid_min: z.number().min(20).max(90), humid_max: z.number().min(20).max(95),
  turn_interval_hours: z.number().int().min(1).max(12),
}).refine((s) => s.temp_min < s.temp_max, 'Minimum temperature must be below maximum')
  .refine((s) => s.humid_min < s.humid_max, 'Minimum humidity must be below maximum');

r.put('/controls/setpoints', ah(async (req, res) => {
  const d = dev(req), body = spSchema.parse(req.body);
  const out = must(await admin.from('setpoints').update(body).eq('device_id', d.id).select().single());
  await logEvent(d.id, 'SETPOINTS', `Limits updated: ${body.temp_min}–${body.temp_max}°C, ${body.humid_min}–${body.humid_max}% RH`, 'MANUAL');
  res.json(out);
}));

// ---- Batch -----------------------------------------------------------------
r.put('/batch', ah(async (req, res) => {
  const d = dev(req);
  const b = z.object({
    species: z.string().min(1), egg_count: z.number().int().min(1).max(24),
    total_days: z.number().int().min(1).max(60), current_day: z.number().int().min(1).max(60),
  }).parse(req.body);
  const started = new Date(); started.setDate(started.getDate() - (b.current_day - 1));
  const cur = await latestBatch(d.id);
  const patch = { species: b.species, egg_count: b.egg_count, total_days: b.total_days, started_at: started.toISOString().slice(0, 10) };
  const out = cur
    ? must(await admin.from('batches').update(patch).eq('id', cur.id).select().single())
    : must(await admin.from('batches').insert({ device_id: d.id, ...patch }).select().single());
  await logEvent(d.id, 'BATCH', `Batch updated: ${b.species}, ${b.egg_count} eggs, day ${b.current_day}/${b.total_days}`, 'MANUAL');
  res.json(out);
}));

// ---- Alerts & events -------------------------------------------------------
r.get('/alerts', ah(async (req, res) => {
  const status = String(req.query.status || 'ALL').toUpperCase();
  let q = admin.from('alerts').select('*').eq('device_id', dev(req).id);
  if (status !== 'ALL') q = q.eq('status', status);
  res.json(must(await q.order('created_at', { ascending: false }).limit(100)));
}));
r.patch('/alerts/:id/resolve', ah(async (req, res) => {
  const out = must(await admin.from('alerts').update({ status: 'RESOLVED', resolved_at: new Date().toISOString() })
    .eq('id', req.params.id).eq('device_id', dev(req).id).select().maybeSingle());
  if (!out) throw new HttpError(404, 'Alert not found');
  res.json(out);
}));
r.post('/alerts/resolve-all', ah(async (req, res) => {
  must(await admin.from('alerts').update({ status: 'RESOLVED', resolved_at: new Date().toISOString() })
    .eq('device_id', dev(req).id).eq('status', 'ACTIVE'));
  res.json({ ok: true });
}));
r.get('/events', ah(async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  res.json(must(await admin.from('device_events').select('*').eq('device_id', dev(req).id)
    .order('created_at', { ascending: false }).limit(limit)));
}));

// ---- Simulator test tools (only while no real ESP32 is connected) ---------
r.post('/simulate', ah(async (req, res) => {
  const d = dev(req);
  if (!d.simulated) throw new HttpError(409, 'A real device is connected');
  const { action } = z.object({ action: z.enum(['low_water', 'refill', 'sensor_fault', 'clear_fault']) }).parse(req.body);
  simControl(d.id, action);
  res.json({ ok: true });
}));

export default r;
