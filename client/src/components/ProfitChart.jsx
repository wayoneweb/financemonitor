import { useEffect, useRef, useState } from 'react';

// Series colours (validated with the dataviz palette check: green vs blue, ΔE 30, both pass contrast)
const IN = '#16a34a';
const OUT = '#2563eb';

const shortMonth = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
};

/** A "nice" upper bound for the axis: 1, 2, 5 × 10^n style rounding up */
const niceCeil = (v) => {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / p) * p;
};

/**
 * Profit analysis: income and expense bars per month, net profit as a line, one shared axis.
 * data: [{ m: 'YYYY-MM', income, expense, net }]
 */
export default function ProfitChart({ data, money }) {
  const ref = useRef(null);
  const [W, setW] = useState(560);
  const [hover, setHover] = useState(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (!data.length) return <div className="muted small">No months in this period.</div>;

  const H = W > 640 ? 260 : 210;
  const pad = { l: 46, r: 8, t: 12, b: 26 };
  const innerW = W - pad.l - pad.r;
  const innerH = H - pad.t - pad.b;

  const maxV = Math.max(0, ...data.flatMap((d) => [d.income, d.expense, d.net]));
  const minV = Math.min(0, ...data.map((d) => d.net));
  const top = niceCeil(maxV);
  const bottom = minV < 0 ? -niceCeil(-minV) : 0;
  const span = top - bottom || 1;
  const y = (v) => pad.t + ((top - v) / span) * innerH;

  const n = data.length;
  const groupW = innerW / n;
  const barW = Math.max(4, Math.min(18, groupW / 3.2));
  const gx = (i) => pad.l + i * groupW;
  const cx = (i) => gx(i) + groupW / 2;
  const ticks = [...new Set([bottom, 0, top])];
  const showEvery = n > 12 ? 2 : 1;

  const linePts = data.map((d, i) => `${cx(i)},${y(d.net)}`).join(' ');
  const cur = hover !== null ? data[hover] : null;

  return (
    <div className="w1-chart" ref={ref} onMouseLeave={() => setHover(null)}>
      <div className="w1-legend">
        <span><i style={{ background: IN }} />Money in</span>
        <span><i style={{ background: OUT }} />Money out</span>
        <span><i className="line" />Net profit</span>
      </div>
      <div style={{ position: 'relative' }}>
        <svg width={W} height={H} role="img" aria-label="Money in, money out and net profit by month">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--border-strong)' : 'var(--border)'} strokeWidth={t === 0 ? 1.2 : 1} />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{money.compact(t)}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const base = y(0);
            const ih = Math.max(0, base - y(d.income));
            const eh = Math.max(0, base - y(d.expense));
            const xi = cx(i) - barW - 1;
            const xe = cx(i) + 1;
            return (
              <g key={d.m} opacity={hover === null || hover === i ? 1 : 0.45}>
                {d.income > 0 && <rect x={xi} y={base - ih} width={barW} height={ih} rx={Math.min(4, barW / 2)} fill={IN} />}
                {d.expense > 0 && <rect x={xe} y={base - eh} width={barW} height={eh} rx={Math.min(4, barW / 2)} fill={OUT} />}
                {(i % showEvery === 0) && (
                  <text x={cx(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--muted)">{shortMonth(d.m)}</text>
                )}
              </g>
            );
          })}
          <polyline points={linePts} fill="none" stroke="var(--text)" strokeWidth="2" strokeLinejoin="round" />
          {data.map((d, i) => (
            <circle key={`p${d.m}`} cx={cx(i)} cy={y(d.net)} r={hover === i ? 5 : 3.5} fill="var(--text)" stroke="var(--surface)" strokeWidth="2" />
          ))}
          {data.map((d, i) => (
            <rect key={`h${d.m}`} x={gx(i)} y={pad.t} width={groupW} height={innerH} fill="transparent" onMouseEnter={() => setHover(i)} />
          ))}
        </svg>
        {cur && (
          <div
            className="w1-tip"
            style={{ left: `${Math.min(78, Math.max(8, (cx(hover) / W) * 100))}%` }}
          >
            <div className="bold">{shortMonth(cur.m)}</div>
            <div><i style={{ background: IN }} /> In {money(cur.income)}</div>
            <div><i style={{ background: OUT }} /> Out {money(cur.expense)}</div>
            <div className={cur.net < 0 ? 'danger' : ''}>Net {money(cur.net)}</div>
          </div>
        )}
      </div>
    </div>
  );
}
