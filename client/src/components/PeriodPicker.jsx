import { PERIODS, periodRange, currentFyStart, fyRange, fyLabel, fmtDate } from '../format';

/**
 * value: { period, from, to, fy? }
 * "Financial year" opens on the current year; ‹ › step back to earlier years.
 */
export default function PeriodPicker({ value, onChange }) {
  const cur = currentFyStart();
  const fy = value.fy ?? cur;

  const pick = (id) => {
    if (id === 'custom') onChange({ period: 'custom', from: value.from, to: value.to });
    else onChange({ period: id, ...periodRange(id) });
  };
  const goFy = (y) => onChange({ period: 'fy', ...fyRange(y) });

  return (
    <div>
      <div className="chips">
        {PERIODS.map((p) => (
          <button key={p.id} className={`chip ${value.period === p.id ? 'on' : ''}`} onClick={() => pick(p.id)}>
            {p.label}
          </button>
        ))}
      </div>
      {value.period === 'fy' && (
        <div className="row mt-s" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="btn ghost sm" onClick={() => goFy(fy - 1)} aria-label="Previous financial year">‹ Previous</button>
          <b>{fyLabel(fy)}</b>
          <span className="xs muted">{fmtDate(`${fy}-04-01`)} – {fmtDate(`${fy + 1}-03-31`)}</span>
          <button className="btn ghost sm" onClick={() => goFy(fy + 1)} disabled={fy >= cur} aria-label="Next financial year">Next ›</button>
          {fy !== cur && <button className="btn ghost sm" onClick={() => goFy(cur)}>Current year</button>}
        </div>
      )}
      {value.period === 'custom' && (
        <div className="frow mt-s">
          <div className="field">
            <label>From</label>
            <input type="date" value={value.from} onChange={(e) => onChange({ ...value, from: e.target.value })} />
          </div>
          <div className="field">
            <label>To</label>
            <input type="date" value={value.to} onChange={(e) => onChange({ ...value, to: e.target.value })} />
          </div>
        </div>
      )}
    </div>
  );
}

export const initialPeriod = (id = 'fy') => ({ period: id, ...periodRange(id) });
export const periodLabel = (p) => (p.period === 'fy' ? fyLabel(p.fy ?? currentFyStart()) : PERIODS.find((x) => x.id === p.period)?.label || 'Custom');
