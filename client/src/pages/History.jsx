import { useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download } from 'lucide-react';
import { api, fmtDateTime, usePoll } from '../api.js';
import { Button, Card, CardHead, Pill } from '../components/ui.jsx';

const RANGES = [['1h', '1 hour'], ['24h', '24 hours'], ['7d', '7 days']];

function Trend({ title, data, k, color, domain, unit }) {
  return (
    <Card>
      <CardHead title={title} />
      <div className="h-52">
        <ResponsiveContainer>
          <LineChart data={data.map((r) => ({ time: fmtDateTime(r.created_at), v: Number(r[k]) }))}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="time" tick={{ fontSize: 10 }} minTickGap={50} />
            <YAxis domain={domain} tick={{ fontSize: 11 }} width={34} />
            <Tooltip formatter={(v) => `${v}${unit}`} />
            <Line dataKey="v" stroke={color} strokeWidth={2.2} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

export default function History() {
  const [range, setRange] = useState('24h');
  const [tab, setTab] = useState('readings');
  const { data: series } = usePoll(`/readings?range=${range}`, 15000);
  const { data: recent } = usePoll('/readings/recent?limit=50', 10000);
  const { data: events } = usePoll('/events?limit=50', 10000);

  const exportCsv = async () => {
    const res = await api(`/readings/export.csv?range=${range}`, { raw: true });
    const url = URL.createObjectURL(await res.blob());
    Object.assign(document.createElement('a'), { href: url, download: `hatchsense-${range}.csv` }).click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex bg-slate-100 rounded-xl p-1">
          {RANGES.map(([k, l]) => (
            <button key={k} onClick={() => setRange(k)} className={`min-h-[40px] px-4 rounded-lg text-sm font-semibold ${range === k ? 'bg-white shadow text-slate-900' : 'text-slate-500'}`}>{l}</button>
          ))}
        </div>
        <Button variant="ghost" onClick={exportCsv}><Download size={16} /> Export CSV</Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Trend title="Temperature (°C)" data={series ?? []} k="temperature" color="#EF4444" domain={[36, 39]} unit="°C" />
        <Trend title="Relative Humidity (%)" data={series ?? []} k="humidity" color="#38BDF8" domain={[30, 80]} unit="%" />
      </div>

      <Card>
        <CardHead title="Supabase Telemetry & Device Event Log" sub="Stored sensor readings and actuator / system events" />
        <div className="inline-flex bg-slate-100 rounded-xl p-1 mb-3">
          {[['readings', 'Readings'], ['events', 'Device events']].map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={`min-h-[40px] px-4 rounded-lg text-sm font-semibold ${tab === k ? 'bg-white shadow text-slate-900' : 'text-slate-500'}`}>{l}</button>
          ))}
        </div>
        <div className="overflow-x-auto">
          {tab === 'readings' ? (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-slate-500"><th className="py-2 pr-4 font-medium">Time</th><th className="pr-4 font-medium">Temp</th><th className="pr-4 font-medium">Humidity</th><th className="font-medium">Water</th></tr></thead>
              <tbody>{recent?.map((r) => (
                <tr key={r.id} className="border-t border-slate-100 whitespace-nowrap">
                  <td className="py-2 pr-4">{fmtDateTime(r.created_at)}</td><td className="pr-4">{Number(r.temperature).toFixed(1)} °C</td>
                  <td className="pr-4">{Number(r.humidity).toFixed(1)} %</td><td>{r.water_level == null ? '--' : `${Number(r.water_level).toFixed(0)} %`}</td>
                </tr>))}</tbody>
            </table>
          ) : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-slate-500"><th className="py-2 pr-4 font-medium">Time</th><th className="pr-4 font-medium">Source</th><th className="font-medium">Event</th></tr></thead>
              <tbody>{events?.map((e) => (
                <tr key={e.id} className="border-t border-slate-100 whitespace-nowrap">
                  <td className="py-2 pr-4">{fmtDateTime(e.created_at)}</td>
                  <td className="pr-4"><Pill tone={e.source === 'MANUAL' ? 'info' : e.source === 'SYSTEM' ? 'warn' : 'off'}>{e.source}</Pill></td><td>{e.message}</td>
                </tr>))}</tbody>
            </table>
          )}
        </div>
      </Card>
    </div>
  );
}
