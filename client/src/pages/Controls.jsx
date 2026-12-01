import { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { AlertTriangle, CloudRain, Cpu, Fan, Flame, Hand, Lock } from 'lucide-react';
import { api, usePoll } from '../api.js';
import { Button, Card, CardHead, ErrorNote, Field, Toggle } from '../components/ui.jsx';

const SPECIES = [['Chicken', 21], ['Duck', 28], ['Quail', 18], ['Goose', 30]];

export default function Controls() {
  const { dash } = useOutletContext();
  const { data, reload } = usePoll('/controls', 4000);
  const [sp, setSp] = useState(null);
  const [batch, setBatch] = useState(null);
  const [msg, setMsg] = useState({ type: '', text: '' });

  // Fill the forms once; polling must not overwrite what the user is typing
  useEffect(() => { if (data && !sp) setSp({ ...data.setpoints }); }, [data, sp]);
  useEffect(() => {
    if (dash?.batch && !batch) {
      const b = dash.batch;
      setBatch({ species: b.species, egg_count: b.egg_count, total_days: b.total_days, current_day: b.current_day });
    }
  }, [dash, batch]);

  if (!data || !sp) return <p className="text-slate-500">Loading controls…</p>;
  const manual = data.mode === 'MANUAL';
  const a = data.actuators;

  const run = async (fn, ok) => {
    try { await fn(); setMsg({ type: 'ok', text: ok }); } catch (e) { setMsg({ type: 'err', text: e.message }); }
    reload();
  };
  const setMode = (mode) => run(() => api('/controls/mode', { method: 'PUT', body: { mode } }), `Switched to ${mode} mode`);
  const setAct = (patch) => run(() => api('/controls/actuators', { method: 'PUT', body: patch }), 'Command sent');
  const saveSp = (e) => {
    e.preventDefault();
    run(() => api('/controls/setpoints', { method: 'PUT', body: Object.fromEntries(Object.entries(sp).filter(([k]) => k !== 'device_id').map(([k, v]) => [k, Number(v)])) }), 'Automatic control limits saved');
  };
  const saveBatch = (e) => {
    e.preventDefault();
    run(() => api('/batch', { method: 'PUT', body: { ...batch, egg_count: +batch.egg_count, total_days: +batch.total_days, current_day: +batch.current_day } }), 'Batch updated');
  };
  const sim = (action) => run(() => api('/simulate', { method: 'POST', body: { action } }), 'Simulator updated');
  const num = (k) => ({ type: 'number', step: 'any', value: sp[k], onChange: (e) => setSp({ ...sp, [k]: e.target.value }) });

  const manualRows = [
    { k: 'heater', icon: Flame, name: 'Heating Bulb', sub: 'Channel 1 relay • 60W' },
    { k: 'fan', icon: Fan, name: 'DC Ventilation Fan', sub: 'Channel 2 MOSFET • 12V PWM' },
    { k: 'humidifier', icon: CloudRain, name: 'Ultrasonic Humidifier', sub: 'Channel 3 • piezo atomizer' },
  ];

  return (
    <div className="space-y-4">
      {msg.text && (msg.type === 'err'
        ? <ErrorNote>{msg.text}</ErrorNote>
        : <p className="text-sm text-brand-700 bg-brand-50 border border-brand-100 rounded-xl px-3 py-2">{msg.text}</p>)}

      <Card>
        <CardHead title="Controller Operating Mode" sub="Automatic closed-loop control or manual override" />
        <div className="grid sm:grid-cols-2 gap-3">
          {[['AUTO', Cpu, 'Automatic Mode'], ['MANUAL', Hand, 'Manual Override']].map(([m, Icon, l]) => (
            <button key={m} onClick={() => setMode(m)}
              className={`flex items-center justify-center gap-2 min-h-[52px] rounded-xl border font-semibold ${data.mode === m ? 'bg-brand-600 border-brand-600 text-white' : 'bg-white border-slate-200 text-slate-600'}`}>
              <Icon size={18} /> {l}
            </button>
          ))}
        </div>
        {manual && (
          <div className="mt-4 flex gap-3 bg-heat-50 border border-heat-100 text-heat-700 rounded-xl p-3 text-sm">
            <AlertTriangle size={18} className="shrink-0 mt-0.5" />
            <p><strong>Manual override active.</strong> Automatic regulation is paused. A sensor fault still forces a safe shutdown.</p>
          </div>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHead title="Direct Actuator Controls" sub={manual ? 'You are in control of the relays' : 'Switch to Manual mode to use these'}
            action={!manual && <Lock size={18} className="text-slate-400" />} />
          <ul className="space-y-3">
            {manualRows.map(({ k, icon: Icon, name, sub }) => (
              <li key={k} className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 grid place-items-center"><Icon size={20} /></div>
                <div className="flex-1"><p className="text-sm font-semibold">{name}</p><p className="text-xs text-slate-500">{sub}</p></div>
                <Toggle label={name} checked={a[k]} disabled={!manual} onChange={(v) => setAct({ [k]: v })} />
              </li>
            ))}
          </ul>
          <div className="mt-5 pt-4 border-t border-slate-100">
            <div className="flex justify-between text-sm font-semibold mb-1"><span>Servo egg tray tilt</span><span>{a.servo_angle > 0 ? '+' : ''}{a.servo_angle}°</span></div>
            <input type="range" min="-45" max="45" step="5" value={a.servo_angle} disabled={!manual}
              onChange={(e) => setAct({ servo_angle: Number(e.target.value) })} className="w-full accent-emerald-600 disabled:opacity-40" aria-label="Servo angle" />
          </div>
        </Card>

        <Card>
          <CardHead title="Automatic Environmental Control" sub="Bulb & fan respond to the temperature limits. Humidifier turns on when humidity is too low." />
          <form onSubmit={saveSp} className="grid grid-cols-2 gap-3">
            <Field label="Temp min (°C)" {...num('temp_min')} />
            <Field label="Temp max (°C)" {...num('temp_max')} />
            <Field label="Humidity min (%)" {...num('humid_min')} />
            <Field label="Humidity max (%)" {...num('humid_max')} />
            <Field label="Turn interval (hrs)" {...num('turn_interval_hours')} />
            <div className="col-span-2 text-xs text-slate-500 space-y-1">
              <p>• Below min temp: bulb ON, fan OFF. Above max temp: bulb OFF, fan ON.</p>
              <p>• Below min humidity: humidifier ON (if water is available).</p>
            </div>
            <Button className="col-span-2">Save limits</Button>
          </form>
        </Card>
      </div>

      {batch && (
        <Card>
          <CardHead title="Incubation Batch" sub="Used for the day counter and estimated hatch date" />
          <form onSubmit={saveBatch} className="grid sm:grid-cols-5 gap-3 items-end">
            <label className="block sm:col-span-1">
              <span className="block text-sm font-medium text-slate-700 mb-1">Species</span>
              <select value={batch.species} onChange={(e) => setBatch({ ...batch, species: e.target.value, total_days: SPECIES.find((s) => s[0] === e.target.value)?.[1] ?? batch.total_days })}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200">
                {SPECIES.map(([s]) => <option key={s}>{s}</option>)}
              </select>
            </label>
            <Field label="Eggs" type="number" min="1" max="24" value={batch.egg_count} onChange={(e) => setBatch({ ...batch, egg_count: e.target.value })} />
            <Field label="Current day" type="number" min="1" value={batch.current_day} onChange={(e) => setBatch({ ...batch, current_day: e.target.value })} />
            <Field label="Total days" type="number" min="1" value={batch.total_days} onChange={(e) => setBatch({ ...batch, total_days: e.target.value })} />
            <Button>Update batch</Button>
          </form>
        </Card>
      )}

      {data.simulated && (
        <Card>
          <CardHead title="Simulator Test Tools" sub="Visible until a real ESP32 sends data. Use these to preview alerts." />
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={() => sim('low_water')}>Simulate low water</Button>
            <Button variant="ghost" onClick={() => sim('refill')}>Refill tank</Button>
            <Button variant="ghost" onClick={() => sim('sensor_fault')}>Simulate sensor fault</Button>
            <Button variant="ghost" onClick={() => sim('clear_fault')}>Clear sensor fault</Button>
          </div>
        </Card>
      )}
    </div>
  );
}
