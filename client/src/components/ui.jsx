export const Card = ({ className = '', children }) => (
  <div className={`bg-white border border-slate-200 rounded-2xl shadow-sm p-5 ${className}`}>{children}</div>
);

export const CardHead = ({ title, sub, action }) => (
  <div className="flex items-start justify-between gap-3 mb-4">
    <div>
      <h2 className="font-bold text-slate-900">{title}</h2>
      {sub && <p className="text-xs text-slate-500 mt-0.5">{sub}</p>}
    </div>
    {action}
  </div>
);

const TONES = {
  ok: 'bg-brand-50 text-brand-700 border-brand-100',
  warn: 'bg-heat-50 text-heat-700 border-heat-100',
  info: 'bg-hydro-50 text-hydro-700 border-hydro-100',
  off: 'bg-slate-100 text-slate-500 border-slate-200',
};
export const Pill = ({ tone = 'off', children }) => (
  <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-xs font-semibold ${TONES[tone]}`}>{children}</span>
);

export const Toggle = ({ checked, onChange, disabled, label }) => (
  <button
    type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`relative w-12 h-7 rounded-full transition shrink-0 ${checked ? 'bg-brand-600' : 'bg-slate-300'} ${disabled ? 'opacity-40 cursor-not-allowed' : ''}`}
  >
    <span className={`absolute top-1 left-1 w-5 h-5 bg-white rounded-full shadow transition-transform ${checked ? 'translate-x-5' : ''}`} />
  </button>
);

export const Button = ({ variant = 'primary', className = '', ...p }) => (
  <button
    {...p}
    className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 min-h-[44px] text-sm font-semibold transition disabled:opacity-50 ${
      variant === 'primary' ? 'bg-brand-600 text-white hover:bg-brand-700' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
    } ${className}`}
  />
);

export const Field = ({ label, error, ...p }) => (
  <label className="block">
    <span className="block text-sm font-medium text-slate-700 mb-1">{label}</span>
    <input
      {...p}
      className={`w-full min-h-[44px] px-3.5 rounded-xl border bg-white text-slate-900 ${error ? 'border-heat-500' : 'border-slate-200'} focus:outline-none focus:ring-2 focus:ring-brand-500`}
    />
  </label>
);

export const ErrorNote = ({ children }) => (
  <p role="alert" className="text-sm text-heat-700 bg-heat-50 border border-heat-100 rounded-xl px-3 py-2">{children}</p>
);
