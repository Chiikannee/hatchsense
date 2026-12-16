import { admin } from '../supabase.js';
import { must, num } from '../utils.js';

export const currentDay = (b) =>
  Math.min(b.total_days, Math.max(1, Math.floor((Date.now() - new Date(`${b.started_at}T00:00:00`)) / 864e5) + 1));
export const hatchDate = (b) => {
  const d = new Date(`${b.started_at}T00:00:00`);
  d.setDate(d.getDate() + b.total_days);
  return d.toISOString().slice(0, 10);
};

// What the ESP32 needs to know (no internal columns)
export const actuatorsOf = (a) => ({ heater: a.heater, fan: a.fan, humidifier: a.humidifier });
export const setpointsOf = (s) => ({ temp_min: s.temp_min, temp_max: s.temp_max, humid_min: s.humid_min, humid_max: s.humid_max });

export const logEvent = (device_id, event_type, message, source = 'SYSTEM') =>
  admin.from('device_events').insert({ device_id, event_type, message, source });

const LABEL = { heater: 'Heating bulb', fan: 'Ventilation fan', humidifier: 'Humidifier' };
const RELAY_HOLD_MS = 30000;

/**
 * Core logic: store a reading, run AUTO control, and raise / resolve alerts.
 * Returns the commands the ESP32 should apply.
 */
export async function processReading(device, input) {
  const id = device.id;
  const [sp, act, batch, last] = await Promise.all([
    admin.from('setpoints').select('*').eq('device_id', id).single().then(must),
    admin.from('actuator_states').select('*').eq('device_id', id).single().then(must),
    admin.from('batches').select('*').eq('device_id', id).eq('status', 'ACTIVE')
      .order('created_at', { ascending: false }).limit(1).maybeSingle().then(must),
    admin.from('readings').select('water_level').eq('device_id', id)
      .order('created_at', { ascending: false }).limit(1).maybeSingle().then(must),
  ]);

  const t = num(input.temperature), h = num(input.humidity);
  const water = Number.isFinite(num(input.water_level)) ? num(input.water_level) : num(last?.water_level);
  const fault = !Number.isFinite(t) || !Number.isFinite(h) || t < -10 || t > 60 || h < 0 || h > 100;

  if (!fault) {
    must(await admin.from('readings').insert({
      device_id: id, temperature: t, humidity: h, water_level: Number.isFinite(water) ? water : null,
    }));
  }
  await admin.from('devices').update({ last_seen: new Date().toISOString() }).eq('id', id);

  // Day 18+ is lockdown: humidity target rises to 65-70%
  const lockdown = batch ? currentDay(batch) >= 18 : false;
  const hMin = lockdown ? 65 : Number(sp.humid_min);
  const hMax = lockdown ? 70 : Number(sp.humid_max);
  const tMin = Number(sp.temp_min), tMax = Number(sp.temp_max);

  let next = { heater: act.heater, fan: act.fan, humidifier: act.humidifier };
  let source = 'AUTO';
  const relayHoldActive = Date.now() - new Date(act.updated_at).getTime() < RELAY_HOLD_MS;
  if (fault) {
    next = { heater: false, fan: false, humidifier: false }; // safe state
    source = 'SYSTEM';
  } else if (device.operating_mode === 'AUTO') {
    const midT = (tMin + tMax) / 2, midH = (hMin + hMax) / 2;
    const heaterWanted = t <= tMin;
    const heaterOffWanted = t >= midT;
    const circulationWanted =
      !heaterWanted && t >= tMin && (Math.floor(Date.now() / 1000) % 60) < 20;
    const fanWanted =
      !heaterWanted && (t >= tMax || h >= hMax || circulationWanted);
    const fanOffWanted = t <= midT && h <= midH;

    if (!relayHoldActive) {
      if (heaterWanted) {
        next.heater = true;
        next.fan = false;
      } else if (heaterOffWanted) {
        next.heater = false;
      }

      if (fanWanted) {
        next.fan = true;
        next.heater = false;
      } else if (fanOffWanted) {
        next.fan = false;
      }
    }

    if (!relayHoldActive) {
      if (h <= hMin && water > 10) next.humidifier = true;
      else if (h >= midH || water <= 10) next.humidifier = false;
    }
  }

  const changed = Object.keys(next).filter((k) => next[k] !== act[k]);
  if (changed.length) {
    await admin.from('actuator_states').update({ ...next, updated_at: new Date().toISOString() }).eq('device_id', id);
    for (const k of changed) {
      await logEvent(id, `${k.toUpperCase()}_${next[k] ? 'ON' : 'OFF'}`,
        `${LABEL[k]} turned ${next[k] ? 'ON' : 'OFF'}${fault ? ' (safe shutdown)' : ''}`, source);
    }
  }

  await syncAlerts(id, [
    ['Sensor Fault', 'CRITICAL', fault, 'DHT11 sensor not responding. Actuators set to safe state'],
    ['High Temperature', 'CRITICAL', !fault && t > tMax + 0.5, `Chamber at ${t}°C exceeds the ${tMax}°C limit`],
    ['Low Temperature', 'CRITICAL', !fault && t < tMin - 0.5, `Chamber at ${t}°C is below the ${tMin}°C limit`],
    ['Humidity Drift', 'WARNING', !fault && (h < hMin - 5 || h > hMax + 5), `Relative humidity ${h}% is outside ${hMin}–${hMax}%`],
    ['Low Water Level', 'CRITICAL', Number.isFinite(water) && water < 20, `Humidifier reservoir at ${water}% (below 20% threshold)`],
  ]);

  return { mode: device.operating_mode, actuators: next, lockdown };
}

async function syncAlerts(device_id, conditions) {
  const active = must(await admin.from('alerts').select('id,category').eq('device_id', device_id).eq('status', 'ACTIVE'));
  const byCat = new Map(active.map((a) => [a.category, a.id]));
  for (const [category, severity, on, title] of conditions) {
    if (on && !byCat.has(category)) {
      const { error } = await admin.from('alerts').insert({ device_id, severity, category, title });
      if (!error) await logEvent(device_id, 'ALERT', `${severity}: ${title}`, 'SYSTEM');
    } else if (!on && byCat.has(category)) {
      await admin.from('alerts').update({ status: 'RESOLVED', resolved_at: new Date().toISOString() }).eq('id', byCat.get(category));
    }
  }
}
