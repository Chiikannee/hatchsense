import { admin } from '../supabase.js';
import { processReading } from './control.js';

// Simulates ESP32 + SHT31 packets so the website works before hardware is connected.
const state = new Map(); // device_id -> { t, h, w, fault }
const r2 = (n) => Math.round(n * 100) / 100;
const noise = (a) => (Math.random() - 0.5) * a;

export function simControl(deviceId, action) {
  const s = state.get(deviceId) ?? { t: 37.5, h: 55, w: 78, fault: false };
  if (action === 'low_water') s.w = 18;
  if (action === 'refill') s.w = 100;
  if (action === 'sensor_fault') s.fault = true;
  if (action === 'clear_fault') s.fault = false;
  state.set(deviceId, s);
  return s;
}

async function step(device) {
  let s = state.get(device.id);
  if (!s) {
    const { data } = await admin.from('readings').select('*').eq('device_id', device.id)
      .order('created_at', { ascending: false }).limit(1).maybeSingle();
    s = { t: Number(data?.temperature ?? 37.5), h: Number(data?.humidity ?? 55), w: Number(data?.water_level ?? 100), fault: false };
    state.set(device.id, s);
  }
  const { data: a } = await admin.from('actuator_states').select('*').eq('device_id', device.id).single();
  s.t += (a.heater ? 0.07 : -0.03) - (a.fan ? 0.04 : 0) + noise(0.04);
  s.h += (a.humidifier ? 0.9 : -0.15) - (a.fan ? 0.1 : 0) + noise(0.3);
  s.h = Math.max(25, Math.min(90, s.h));
  if (!a) return;
  if (a.humidifier) s.w = Math.max(0, s.w - 0.3);
  await processReading(device, s.fault
    ? { temperature: null, humidity: null, water_level: r2(s.w) }
    : { temperature: r2(s.t), humidity: r2(s.h), water_level: r2(s.w) });
}

export function startSimulator(everyMs = 3000) {
  setInterval(async () => {
    try {
      const { data } = await admin.from('devices').select('*').eq('simulated', true);
      for (const d of data ?? []) await step(d);
    } catch (e) { console.error('[simulator]', e.message); }
  }, everyMs);
  console.log(`Simulator running (every ${everyMs / 1000}s)`);
}
