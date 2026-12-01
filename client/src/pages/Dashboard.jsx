import { useOutletContext, Link } from 'react-router-dom';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CalendarClock, CloudRain, Droplets, Fan, Flame, RefreshCw, Thermometer } from 'lucide-react';
import { ago, fmtDate, fmtTime, usePoll } from '../api.js';
import { Card, CardHead, Pill } from '../components/ui.jsx';

const SEV = { CRITICAL: 'warn', WARNING: 'warn', INFO: 'info' };

function Stat({ label, value, unit, icon: Icon, tone, footer }) {
  return (
    <Card>
      <div className="flex justify-between items-start">
        <div>
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">{label}</p>
          <p className="mt-1 text-3xl font-extrabold text-slate-900">{value}<span className="text-base font-semibold text-slate-400 ml-1">{unit}</span></p>
        </div>
        <div className={`w-10 h-10 rounded-xl grid place-items-center ${tone}`}><Icon size={20} /></div>
      </div>
      <div className="mt-3 text-xs text-slate-500">{footer}</div>
    </Card>
  );
}

export default function Dashboard() {
  const { dash } = useOutletContext();
  const { data: series } = usePoll('/readings?range=live', 3000);
  if (!dash) return <p className="text-slate-500">Loading dashboard…</p>;

  const { latest: l, setpoints: sp, actuators: a, batch: b } = dash;
  const hMin = b?.lockdown ? 65 : Number(sp.humid_min), hMax = b?.lockdown ? 70 : Number(sp.humid_max);
  const t = l && Number(l.temperature), h = l && Number(l.humidity), w = l?.water_level == null ? null : Number(l.water_level);
  const tOk = l && t >= sp.temp_min && t <= sp.temp_max, hOk = l && h >= hMin && h <= hMax;
  const day = b?.current_day ?? 0, total = b?.total_days ?? 21;

  const rows = [
    { k: 'heater', icon: Flame, name: 'Heating Bulb', sub: 'Thermal element relay' },
    { k: 'fan', icon: Fan, name: 'DC Circulation Fan', sub: 'Airflow & cooling exhaust' },
    { k: 'humidifier', icon: CloudRain, name: 'Ultrasonic Humidifier', sub: 'Piezo mist atomizer' },
  ];

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Chamber Temp" value={l ? t.toFixed(1) : '--'} unit="°C" icon={Thermometer} tone="bg-heat-50 text-heat-600"
          footer={<div className="flex justify-between"><span>Target: {sp.temp_min}–{sp.temp_max}°C</span><Pill tone={tOk ? 'ok' : 'warn'}>{tOk ? 'Optimal' : 'Out of range'}</Pill></div>} />
        <Stat label="Rel. Humidity" value={l ? h.toFixed(1) : '--'} unit="%" icon={Droplets} tone="bg-hydro-50 text-hydro-600"
          footer={<div className="flex justify-between"><span>Target: {hMin}–{hMax}%</span><Pill tone={hOk ? 'ok' : 'warn'}>{hOk ? 'Optimal' : 'Drifting'}</Pill></div>} />
        <Stat label="Water Reservoir" value={w == null ? '--' : w.toFixed(0)} unit="%" icon={CloudRain} tone="bg-hydro-50 text-hydro-600"
          footer={<>
            <div className="h-2 rounded-full bg-slate-100 overflow-hidden mb-1.5"><div className={`h-full ${w < 20 ? 'bg-heat-500' : 'bg-hydro-500'}`} style={{ width: `${w ?? 0}%` }} /></div>
            {w != null && w < 20 ? 'Low: refill the tank' : 'Normal capacity'}</>} />
        <Stat label="Incubation Cycle" value={`Day ${day}`} unit={`of ${total}`} icon={CalendarClock} tone="bg-brand-50 text-brand-700"
          footer={<>
            <div className="h-2 rounded-full bg-slate-100 overflow-hidden mb-1.5"><div className="h-full bg-brand-500" style={{ width: `${(day / total) * 100}%` }} /></div>
            Hatch: <strong className="text-slate-700">{b ? fmtDate(b.hatch_date) : '--'}</strong></>} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHead title="Live Microclimate Telemetry" sub="SHT31 readings streamed from the ESP32 to Supabase" />
          <div className="h-64">
            <ResponsiveContainer>
              <LineChart data={(series ?? []).map((r) => ({ time: fmtTime(r.created_at), temp: Number(r.temperature), hum: Number(r.humidity) }))}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="time" tick={{ fontSize: 11 }} minTickGap={40} />
                <YAxis yAxisId="t" domain={[36, 39]} tick={{ fontSize: 11 }} width={34} />
                <YAxis yAxisId="h" orientation="right" domain={[30, 80]} tick={{ fontSize: 11 }} width={34} />
                <Tooltip />
                <Legend />
                <Line yAxisId="t" dataKey="temp" name="Temp (°C)" stroke="#EF4444" strokeWidth={2.5} dot={false} isAnimationActive={false} />
                <Line yAxisId="h" dataKey="hum" name="Humidity (%)" stroke="#38BDF8" strokeWidth={2.5} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <CardHead title="Actuator Telemetry" sub="Relay & MOSFET driver states" action={<Link to="/controls" className="text-xs font-semibold text-brand-700">Configure →</Link>} />
          <ul className="space-y-3">
            {rows.map(({ k, icon: Icon, name, sub }) => (
              <li key={k} className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-xl grid place-items-center ${a[k] ? 'bg-brand-50 text-brand-700' : 'bg-slate-100 text-slate-400'}`}><Icon size={20} /></div>
                <div className="flex-1 min-w-0"><p className="text-sm font-semibold">{name}</p><p className="text-xs text-slate-500">{sub}</p></div>
                <Pill tone={a[k] ? 'ok' : 'off'}>{a[k] ? 'ON' : 'OFF'}</Pill>
              </li>
            ))}
            <li className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl grid place-items-center bg-hydro-50 text-hydro-600"><RefreshCw size={20} /></div>
              <div className="flex-1"><p className="text-sm font-semibold">SG90 Servo Turner</p><p className="text-xs text-slate-500">Tray angle: {a.servo_angle > 0 ? '+' : ''}{a.servo_angle}°</p></div>
              <Pill tone={b?.lockdown ? 'off' : 'info'}>{b?.lockdown ? 'LOCKED' : 'SCHEDULED'}</Pill>
            </li>
          </ul>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHead title="Recent System Alerts & Events" sub="Automated threshold monitoring & sensor diagnostics" action={<Link to="/alerts" className="text-xs font-semibold text-brand-700">View all →</Link>} />
          {dash.recent_alerts.length === 0 && <p className="text-sm text-slate-500">No alerts yet. All clear.</p>}
          <ul className="divide-y divide-slate-100">
            {dash.recent_alerts.map((x) => (
              <li key={x.id} className="py-3 flex gap-3 items-start">
                <Pill tone={x.status === 'RESOLVED' ? 'ok' : SEV[x.severity]}>{x.status === 'RESOLVED' ? 'RESOLVED' : x.severity}</Pill>
                <div className="min-w-0"><p className="text-sm font-semibold">{x.category}</p><p className="text-sm text-slate-600">{x.title}</p><p className="text-xs text-slate-400">{ago(x.created_at)}</p></div>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHead title="21-Day Protocol Stages" sub={b?.species ?? 'Chicken'} />
          {[
            ['Days 1–17 • Active Incubation', `${sp.temp_min}–${sp.temp_max}°C • ${sp.humid_min}–${sp.humid_max}% RH • Auto-turn every ${sp.turn_interval_hours} hrs`, day <= 17],
            ['Day 18 • Lockdown Mode', 'Stop egg turning • Raise humidity to 65–70%', day === 18],
            ['Days 19–21 • Hatching Window', 'Keep enclosure sealed • Monitor pipping', day >= 19],
          ].map(([t1, t2, on]) => (
            <div key={t1} className={`mb-3 last:mb-0 pl-3 border-l-4 ${on ? 'border-brand-500' : 'border-slate-200'}`}>
              <p className="text-sm font-semibold">{t1}</p><p className="text-xs text-slate-500">{t2}</p>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}
