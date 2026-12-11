import { Router } from 'express';
import { z } from 'zod';
import { admin } from '../supabase.js';
import { ah, must } from '../utils.js';
import { requireDeviceKey } from '../middleware.js';
import { actuatorsOf, processReading, setpointsOf } from '../services/control.js';

// Endpoints called by the ESP32 (auth: x-api-key header)
const r = Router();
r.use(requireDeviceKey);

const telemetry = z.object({
  temperature: z.number().nullable().optional(),   // send null (or omit) if the SHT31 fails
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

export default r;
