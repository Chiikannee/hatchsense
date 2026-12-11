import mqtt from 'mqtt';
import { admin } from '../supabase.js';
import { actuatorsOf, logEvent, processReading, setpointsOf } from './control.js';

// MQTT bridge: ESP32 <-> EMQX <-> this server.
//   ESP32  -> hatchsense/<device_code>/telemetry   {"temperature":37.5,"humidity":55,"water_level":78}
//   server -> hatchsense/<device_code>/commands    {"mode","actuators","setpoints","lockdown"}  (retained)
//   ESP32  -> hatchsense/<device_code>/status      "online" / "offline"  (optional, use as last-will)
const PREFIX = process.env.MQTT_TOPIC_PREFIX || 'hatchsense';
let client = null;

export function startMqtt() {
  if (!process.env.MQTT_URL) {
    console.log('MQTT disabled (MQTT_URL not set)');
    return;
  }
  client = mqtt.connect(process.env.MQTT_URL, {
    username: process.env.MQTT_USERNAME,
    password: process.env.MQTT_PASSWORD,
    clientId: process.env.MQTT_CLIENT_ID || 'hatchsense-server',
    clean: false,            // keep the session so EMQX holds QoS 1 messages while we are offline
    reconnectPeriod: 3000,
    // Only needed if Node rejects the EMQX certificate: paste the CA text with \n for line breaks
    ...(process.env.MQTT_CA ? { ca: process.env.MQTT_CA.replace(/\\n/g, '\n') } : {}),
  });

  client.on('connect', () => {
    console.log('MQTT connected to EMQX');
    client.subscribe([`${PREFIX}/+/telemetry`, `${PREFIX}/+/status`], { qos: 1 }, (err) => {
      if (err) console.error('[mqtt] subscribe failed:', err.message);
    });
  });
  client.on('error', (e) => console.error('[mqtt]', e.message));
  client.on('reconnect', () => console.log('[mqtt] reconnecting...'));
  client.on('message', (topic, buf) => {
    onMessage(topic, buf.toString()).catch((e) => console.error('[mqtt] handler:', e.message));
  });
}

async function onMessage(topic, text) {
  const [prefix, code, kind] = topic.split('/');
  if (prefix !== PREFIX || !code) return;

  const { data: device } = await admin.from('devices').select('*').eq('device_code', code).maybeSingle();
  if (!device) return console.warn(`[mqtt] unknown device "${code}"`);

  if (kind === 'status') {
    await logEvent(device.id, text.toUpperCase() === 'ONLINE' ? 'DEVICE_ONLINE' : 'DEVICE_OFFLINE',
      `Device ${text.toLowerCase()}`, 'DEVICE');
    return;
  }
  if (kind !== 'telemetry') return;

  let body;
  try { body = JSON.parse(text); } catch { return console.warn(`[mqtt] bad JSON from ${code}`); }

  if (device.simulated) { // first real message: stop the built-in simulator for this incubator
    await admin.from('devices').update({ simulated: false }).eq('id', device.id);
    device.simulated = false;
  }
  const cmd = await processReading(device, body);
  const { data: setpoints } = await admin.from('setpoints').select('*').eq('device_id', device.id).single();
  publish(code, { ...cmd, setpoints: setpointsOf(setpoints) });
}

function publish(deviceCode, payload) {
  if (!client?.connected) return;
  client.publish(`${PREFIX}/${deviceCode}/commands`, JSON.stringify(payload), { qos: 1, retain: true });
}

// Called by the website routes after a manual change (mode, relays, limits, batch),
// so the ESP32 receives the new commands right away.
export async function publishDeviceState(deviceId) {
  try {
    if (!client?.connected) return;
    const [{ data: device }, { data: actuators }, { data: setpoints }, { data: batch }] = await Promise.all([
      admin.from('devices').select('*').eq('id', deviceId).single(),
      admin.from('actuator_states').select('*').eq('device_id', deviceId).single(),
      admin.from('setpoints').select('*').eq('device_id', deviceId).single(),
      admin.from('batches').select('*').eq('device_id', deviceId).eq('status', 'ACTIVE')
        .order('created_at', { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (!device || device.simulated) return; // nothing to tell a simulated device
    const day = batch ? Math.floor((Date.now() - new Date(`${batch.started_at}T00:00:00`)) / 864e5) + 1 : 1;
    publish(device.device_code, { mode: device.operating_mode, actuators: actuatorsOf(actuators), setpoints: setpointsOf(setpoints), lockdown: day >= 18 });
  } catch (e) {
    console.error('[mqtt] publishDeviceState:', e.message);
  }
}
