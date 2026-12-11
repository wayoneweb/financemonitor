import { useEffect, useRef, useState } from 'react';
import { fmtMonth } from '../format';
import CategoryIcon from './CategoryIcon';

/** Grouped bar chart: income vs expense per month, with hover/tap tooltip. */
export function TrendChart({ data, money }) {
  const [hover, setHover] = useState(null);
  const ref = useRef(null);
  const [W, setW] = useState(360);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = W > 600 ? 240 : 190;
  const pad = { l: 4, r: 4, t: 10, b: 24 };
  const max = Math.max(1, ...data.flatMap((d) => [d.income, d.expense]));
  const top = niceCeil(max);
  const innerH = H - pad.t - pad.b;
  const groupW = (W - pad.l - pad.r) / data.length;
  const barW = Math.min(22, groupW / 3.4);
  const y = (v) => pad.t + innerH - (v / top) * innerH;
  const ticks = [0, 0.5, 1].map((f) => f * top);
  const cur = hover !== null ? data[hover] : null;

  return (
    <div className="chart" ref={ref} onMouseLeave={() => setHover(null)}>
      <div className="legend mb">
        <span><i style={{ background: 'var(--chart-in)' }} />Income</span>
        <span><i style={{ background: 'var(--chart-out)' }} />Expense</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Income and expense by month">
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid-line" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} strokeDasharray={t ? '3 4' : undefined} />
            {t > 0 && (
              <text className="axis" x={W - pad.r} y={y(t) - 5} textAnchor="end">
                {money.compact(t)}
              </text>
            )}
          </g>
        ))}
        {data.map((d, i) => {
          const cx = pad.l + groupW * i + groupW / 2;
          const dim = hover !== null && hover !== i;
          return (
            <g key={d.month}>
              {hover === i && <rect x={pad.l + groupW * i + 3} y={pad.t} width={groupW - 6} height={innerH} rx="8" fill="var(--surface-2)" />}
              <Bar x={cx - barW - 1} w={barW} y={y(d.income)} base={y(0)} fill="var(--chart-in)" dim={dim} />
              <Bar x={cx + 1} w={barW} y={y(d.expense)} base={y(0)} fill="var(--chart-out)" dim={dim} />
              <text className="axis" x={cx} y={H - 6} textAnchor="middle" style={hover === i ? { fill: 'var(--text)' } : undefined}>
                {fmtMonth(d.month).split(' ')[0]}
              </text>
              <rect
                x={pad.l + groupW * i} y={0} width={groupW} height={H} fill="transparent"
                onMouseEnter={() => setHover(i)} onClick={() => setHover(hover === i ? null : i)}
              />
            </g>
          );
        })}
      </svg>
      {cur && (
        <div
          className="chart-tip"
          style={{
            left: `${Math.min(80, Math.max(20, ((pad.l + groupW * hover + groupW / 2) / W) * 100))}%`,
            top: `${(Math.min(y(cur.income), y(cur.expense)) / H) * 100}%`,
          }}
        >
          <div className="tt">{fmtMonth(cur.month)}</div>
          <div><i style={{ background: 'var(--chart-in)' }} />Income {money(cur.income)}</div>
          <div><i style={{ background: 'var(--chart-out)' }} />Expense {money(cur.expense)}</div>
        </div>
      )}
    </div>
  );
}

function Bar({ x, w, y, base, fill, dim }) {
  const h = Math.max(0, base - y);
  if (h <= 0) return null;
  const r = Math.min(4, h, w / 2);
  const d = `M${x},${base} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${base} Z`;
  return <path d={d} fill={fill} opacity={dim ? 0.3 : 1} style={{ transition: 'opacity .15s' }} />;
}

function niceCeil(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return step * p;
}

/** Ranked category list with icon, amount, share and a thin bar (single series). */
export function CategoryBars({ items, money, type = 'expense', limit }) {
  const list = limit ? items.slice(0, limit) : items;
  const max = Math.max(1, ...list.map((i) => i.total));
  const sum = items.reduce((s, i) => s + i.total, 0) || 1;
  return (
    <div className="col" style={{ gap: 14 }}>
      {list.map((it) => (
        <div className="row" key={it.name} style={{ gap: 12 }}>
          <CategoryIcon name={it.name} type={type} size="sm" />
          <div className="grow">
            <div className="row between small" style={{ marginBottom: 6 }}>
              <span className="bold ellipsis">{it.name}</span>
              <span className="num bold">{money(it.total)}</span>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <div className="progress grow" style={{ height: 5 }}>
                <div style={{ width: `${(it.total / max) * 100}%`, background: type === 'income' ? 'var(--chart-in)' : 'var(--chart-out)' }} />
              </div>
              <span className="xs muted num" style={{ width: 32, textAlign: 'right' }}>{Math.round((it.total / sum) * 100)}%</span>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
