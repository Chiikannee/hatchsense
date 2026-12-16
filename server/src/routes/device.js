import { Router } from 'express';
import { z } from 'zod';
import { admin } from '../supabase.js';
import { ah, HttpError, must } from '../utils.js';
import { requireDeviceKey } from '../middleware.js';
import { actuatorsOf, logEvent, processReading, setpointsOf } from '../services/control.js';
import { publishDeviceState } from '../services/mqtt.js';

// Endpoints called by the ESP32 (auth: x-api-key header)
const r = Router();
r.use(requireDeviceKey);

const telemetry = z.object({
  temperature: z.number().nullable().optional(),   // send null (or omit) if the DHT11 fails
  humidity: z.number().nullable().optional(),
  water_level: z.number().min(0).max(100).optional(),
});

// POST /api/device/telemetry  -> stores reading, returns commands to apply
r.post('/telemetry', ah(async (req, res) => {
  const body = telemetry.parse(req.body);
  if (req.device.simulated) {
    await admin.from('devices').update({ simulated: false }).eq('id', req.device.id); // real hardware connected
    req.device.simulated = false;
  }
  const cmd = await processReading(req.device, body);
  const sp = must(await admin.from('setpoints').select('*').eq('device_id', req.device.id).single());
  res.json({ ...cmd, setpoints: setpointsOf(sp) });
}));

// GET /api/device/commands -> latest mode + actuator commands (for polling)
r.get('/commands', ah(async (req, res) => {
  const act = must(await admin.from('actuator_states').select('*').eq('device_id', req.device.id).single());
  const sp = must(await admin.from('setpoints').select('*').eq('device_id', req.device.id).single());
  res.json({ mode: req.device.operating_mode, actuators: actuatorsOf(act), setpoints: setpointsOf(sp) });
}));

const modeUpdate = z.object({ mode: z.enum(['AUTO', 'MANUAL']) });

r.put('/mode', ah(async (req, res) => {
  const { mode } = modeUpdate.parse(req.body);
  must(await admin.from('devices').update({ operating_mode: mode }).eq('id', req.device.id));
  req.device.operating_mode = mode;
  await logEvent(req.device.id, 'MODE_CHANGE', `Operating mode set to ${mode}`, 'DEVICE');
  publishDeviceState(req.device.id);
  res.json({ mode });
}));

const actuatorUpdate = z.object({
  heater: z.boolean().optional(),
  fan: z.boolean().optional(),
  humidifier: z.boolean().optional(),
}).refine((value) => Object.keys(value).length > 0, 'Nothing to update');

r.put('/actuators', ah(async (req, res) => {
  if (req.device.operating_mode !== 'MANUAL') {
    throw new HttpError(409, 'Switch to Manual mode before using device buttons');
  }

  const body = actuatorUpdate.parse(req.body);
  const out = must(await admin.from('actuator_states')
    .update({ ...body, updated_at: new Date().toISOString() })
    .eq('device_id', req.device.id)
    .select()
    .single());

  const names = { heater: 'Heating bulb', fan: 'Ventilation fan', humidifier: 'Humidifier' };
  for (const [key, value] of Object.entries(body)) {
    await logEvent(req.device.id, `${key.toUpperCase()}_${value ? 'ON' : 'OFF'}`,
      `${names[key]} turned ${value ? 'ON' : 'OFF'} (device button)`, 'DEVICE');
  }

  publishDeviceState(req.device.id);
  res.json(actuatorsOf(out));
}));

export default r;
