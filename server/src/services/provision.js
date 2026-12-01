import { admin } from '../supabase.js';
import { HttpError, must } from '../utils.js';

// Creates the incubator row plus its default setpoints, actuators and first batch
export async function provisionDevice(ownerId, deviceCode, { seed = false } = {}) {
  const { data: dev, error } = await admin.from('devices')
    .insert({ owner_id: ownerId, device_code: deviceCode }).select().single();
  if (error) throw new HttpError(error.code === '23505' ? 409 : 500,
    error.code === '23505' ? 'That Device ID is already registered' : error.message);
  must(await admin.from('setpoints').insert({ device_id: dev.id }));
  must(await admin.from('actuator_states').insert({ device_id: dev.id }));
  const start = new Date(); start.setDate(start.getDate() - (seed ? 13 : 0));
  must(await admin.from('batches').insert({ device_id: dev.id, started_at: start.toISOString().slice(0, 10) }));
  if (seed) await seedHistory(dev.id);
  return dev;
}

// Demo account only: 24h of past readings and a few events so History isn't empty
async function seedHistory(device_id) {
  const now = Date.now(), rows = [];
  for (let i = 144; i >= 1; i--) {
    rows.push({
      device_id,
      temperature: +(37.5 + Math.sin(i / 6) * 0.25).toFixed(2),
      humidity: +(55 + Math.sin(i / 9) * 4).toFixed(2),
      water_level: +(100 - (144 - i) * 0.15).toFixed(1),
      created_at: new Date(now - i * 600000).toISOString(),
    });
  }
  await admin.from('readings').insert(rows);
  const ev = (m, t, min, s = 'AUTO') => ({ device_id, event_type: t, message: m, source: s, created_at: new Date(now - min * 60000).toISOString() });
  await admin.from('device_events').insert([
    ev('Heating bulb turned ON', 'HEATER_ON', 300), ev('Heating bulb turned OFF', 'HEATER_OFF', 285),
    ev('Humidifier turned ON', 'HUMIDIFIER_ON', 190), ev('Humidifier turned OFF', 'HUMIDIFIER_OFF', 170),
    ev('Egg tray turned (+45°)', 'SERVO_TURN', 120, 'DEVICE'),
  ]);
}
