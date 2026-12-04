import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { Bell, Cpu, Database, Egg, LayoutDashboard, LogOut, Sliders } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { usePoll } from '../api.js';

const NAV = [
  { to: '/', label: 'Live Dashboard', short: 'Dashboard', icon: LayoutDashboard, title: 'Incubator Live Dashboard' },
  { to: '/controls', label: 'Controls & Automation', short: 'Controls', icon: Sliders, title: 'Controls & Automation' },
  { to: '/alerts', label: 'Alerts & Warnings', short: 'Alerts', icon: Bell, title: 'Alerts & Warnings' },
  { to: '/history', label: 'Historical Records', short: 'History', icon: Database, title: 'Historical Records' },
];

// Page title: scrolls sideways only when it is too long for the space (phones)
function MarqueeTitle({ text }) {
  const box = useRef(null);
  const one = useRef(null);
  const [scroll, setScroll] = useState(false);
  useEffect(() => {
    const check = () => setScroll(one.current.offsetWidth > box.current.clientWidth);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, [text]);
  const cls = 'text-lg lg:text-xl font-extrabold text-slate-900';
  return (
    <div ref={box} className="overflow-hidden whitespace-nowrap motion-reduce:whitespace-normal" title={text}>
      <div className={`inline-block ${scroll ? 'hs-marquee' : ''}`}>
        <h1 className={`inline-block ${cls} ${scroll ? 'pr-10' : ''}`}><span ref={one}>{text}</span></h1>
        {scroll && <span aria-hidden="true" className={`inline-block pr-10 motion-reduce:hidden ${cls}`}>{text}</span>}
      </div>
    </div>
  );
}

export default function Layout() {
  const { me, logout } = useAuth();
  const { pathname } = useLocation();
  const { data: dash } = usePoll('/dashboard', 4000);
  const title = NAV.find((n) => n.to === pathname)?.title ?? '';
  const active = dash?.active_alerts ?? 0;
  const link = ({ isActive }) =>
    `flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-medium transition ${isActive ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`;

  return (
    <div className="min-h-screen lg:pl-64">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex fixed inset-y-0 left-0 w-64 bg-white border-r border-slate-200 flex-col p-4">
        <div className="flex items-center gap-3 px-2 py-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-brand-600 text-white grid place-items-center"><Egg size={22} /></div>
          <div>
            <p className="font-extrabold text-slate-900 leading-tight">HatchSense<span className="text-brand-600">.io</span></p>
            <p className="text-xs text-slate-500 font-mono">{me.device?.device_code}</p>
          </div>
        </div>
        <nav className="space-y-1 flex-1">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end className={link}>
              <Icon size={18} /> <span className="flex-1">{label}</span>
              {to === '/alerts' && active > 0 && <span className="bg-heat-500 text-white text-xs rounded-full px-2">{active}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-200 pt-4 flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-hydro-100 text-hydro-700 grid place-items-center text-sm font-bold">
            {me.user.full_name.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold truncate">{me.user.full_name}</p>
            <p className="text-xs text-slate-500 truncate">{me.user.email}</p>
          </div>
          <button onClick={logout} title="Sign out" className="p-2 text-slate-500 hover:text-heat-600"><LogOut size={18} /></button>
        </div>
      </aside>

      {/* Header */}
      <header className="sticky top-0 z-10 bg-cream/95 backdrop-blur border-b border-slate-200">
        <div className="px-4 lg:px-8 py-3 flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <MarqueeTitle text={title} />
          <p className="text-xs text-slate-500 flex items-center gap-1.5">
            <span className={`w-2 h-2 rounded-full ${dash?.device.online ? 'bg-brand-500' : 'bg-slate-400'}`} />
            {dash?.device.online ? (dash.device.simulated ? 'Simulator online' : 'ESP32 online') : 'Device offline'}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {dash?.batch && (
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-full px-3 py-1.5">
              Batch #{dash.batch.batch_no} • {dash.batch.species} ({dash.batch.egg_count} Eggs)
            </span>
          )}
          <NavLink to="/controls" className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-bold bg-hydro-50 text-hydro-700 border border-hydro-100 rounded-full px-3 py-1.5">
            <Cpu size={14} /> {dash?.device.mode ?? '…'} MODE
          </NavLink>
          <button onClick={logout} title="Sign out" className="lg:hidden p-2 text-slate-500"><LogOut size={18} /></button>
        </div>
        </div>

        {/* Mobile tabs (top, so nothing can cover them) */}
        <nav className="lg:hidden grid grid-cols-4 gap-1 px-2 pb-2">
          {NAV.map(({ to, short, icon: Icon }) => (
            <NavLink key={to} to={to} end className={({ isActive }) =>
              `relative flex flex-col items-center gap-0.5 py-1.5 rounded-lg text-xs font-medium ${isActive ? 'text-brand-700 bg-brand-50' : 'text-slate-500'}`}>
              <Icon size={20} /> {short}
              {to === '/alerts' && active > 0 && <span className="absolute top-0 right-3 bg-heat-500 text-white text-[10px] rounded-full px-1.5">{active}</span>}
            </NavLink>
          ))}
        </nav>
      </header>

      <main className="p-4 lg:p-8 max-w-6xl mx-auto"><Outlet context={{ dash }} /></main>

    </div>
  );
}
