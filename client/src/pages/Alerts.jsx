import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { ago, api, usePoll } from '../api.js';
import { Button, Card, Pill } from '../components/ui.jsx';

const ICON = { CRITICAL: AlertTriangle, WARNING: AlertTriangle, INFO: Info };

export default function Alerts() {
  const [tab, setTab] = useState('ACTIVE');
  const { data, reload } = usePoll(`/alerts?status=${tab}`, 4000);
  const resolve = async (id) => { await api(`/alerts/${id}/resolve`, { method: 'PATCH' }); reload(); };
  const resolveAll = async () => { await api('/alerts/resolve-all', { method: 'POST' }); reload(); };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex bg-slate-100 rounded-xl p-1">
          {['ACTIVE', 'RESOLVED', 'ALL'].map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`min-h-[40px] px-4 rounded-lg text-sm font-semibold ${tab === t ? 'bg-white shadow text-slate-900' : 'text-slate-500'}`}>
              {t[0] + t.slice(1).toLowerCase()}
            </button>
          ))}
        </div>
        {tab !== 'RESOLVED' && <Button variant="ghost" onClick={resolveAll}>Resolve all active</Button>}
      </div>

      <Card>
        {data === null && <p className="text-slate-500">Loading…</p>}
        {data?.length === 0 && (
          <div className="text-center py-10 text-slate-500"><CheckCircle2 className="mx-auto mb-2 text-brand-500" />No {tab.toLowerCase()} alerts.</div>
        )}
        <ul className="divide-y divide-slate-100">
          {data?.map((a) => {
            const Icon = ICON[a.severity];
            const done = a.status === 'RESOLVED';
            return (
              <li key={a.id} className="py-4 flex gap-3 items-start">
                <div className={`w-10 h-10 rounded-xl grid place-items-center shrink-0 ${done ? 'bg-brand-50 text-brand-700' : a.severity === 'INFO' ? 'bg-hydro-50 text-hydro-600' : 'bg-heat-50 text-heat-600'}`}>
                  {done ? <CheckCircle2 size={20} /> : <Icon size={20} />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2"><p className="font-semibold">{a.category}</p><Pill tone={done ? 'ok' : 'warn'}>{done ? 'Resolved' : a.severity}</Pill></div>
                  <p className="text-sm text-slate-600">{a.title}</p>
                  <p className="text-xs text-slate-400 mt-0.5">{ago(a.created_at)}</p>
                </div>
                {!done && <Button variant="ghost" onClick={() => resolve(a.id)} className="!min-h-[36px]">Resolve</Button>}
              </li>
            );
          })}
        </ul>
      </Card>
      <p className="text-xs text-slate-500">Alerts resolve automatically when readings return to range. Covers abnormal readings, sensor faults and low water.</p>
    </div>
  );
}
