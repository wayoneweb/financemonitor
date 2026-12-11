import { useEffect, useState } from 'react';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Kpi } from '../components/TopBar';
import { IconWallet } from '../components/Icons';
import { fmtDate, today } from '../format';

// financial year starts on 1 April
function fyStart(iso) {
  const [y, m] = iso.split('-').map(Number);
  return `${m >= 4 ? y : y - 1}-04-01`;
}

export default function CashFlow() {
  const { money, notify } = useApp();
  const [from, setFrom] = useState(() => fyStart(today()));
  const [to, setTo] = useState(today());
  const [data, setData] = useState(null);

  useEffect(() => {
    setData(null);
    api(`/reports/cash-flow${qs({ from, to })}`)
      .then(setData)
      .catch((e) => notify(e.message, 'error'));
  }, [from, to, notify]);

  return (
    <>
      <TopBar title="Cash flow" sub="Where the cash came from and where it went" />
      <div className="card mb">
        <div className="card-b row wrap" style={{ gap: 14, alignItems: 'flex-end' }}>
          <div className="field" style={{ width: 180 }}>
            <label>From</label>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="field" style={{ width: 180 }}>
            <label>To</label>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <div className="xs muted" style={{ flex: 1, minWidth: 220 }}>
            Cash here means cash in hand plus every bank account of WayOne and of projects included in the company. Movements are counted from the books start date
            {data?.books_start ? ` (${fmtDate(data.books_start)})` : ''}. Transfers out to accounts outside the company show as investing outflows.
          </div>
        </div>
      </div>

      {!data ? (
        <Loader />
      ) : (
        <>
          <div className="grid g2 g4-md">
            <Kpi label="Opening cash" value={money(data.opening_cash)} hint={`On ${fmtDate(data.from)}`} icon={IconWallet} />
            {data.sections.map((s) => (
              <Kpi key={s.key} tone={s.net < 0 ? 'dark' : 'green'} label={s.label} value={money(s.net)} hint={`In ${money(s.inflow)} · out ${money(s.outflow)}`} icon={IconWallet} />
            ))}
            <Kpi tone="green" label="Closing cash" value={money(data.closing_cash)} hint={`On ${fmtDate(data.to)}`} icon={IconWallet} />
          </div>

          {data.sections.map((s) => (
            <div className="card section" key={s.key}>
              <div className="card-h">
                <h3>{s.label}</h3>
                <span className="badge">{s.net < 0 ? '−' : '+'}{money(Math.abs(s.net))}</span>
              </div>
              <div className="card-b">
                {s.lines.length === 0 ? (
                  <div className="small muted">No movements in this period.</div>
                ) : (
                  s.lines.map((l) => (
                    <div className="kv-row" key={l.key}>
                      <span className="k">{l.label}</span>
                      <span className="v">
                        {l.net < 0 ? '−' : '+'}
                        {money(Math.abs(l.net))}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          ))}

          <div className="card section">
            <div className="card-b">
              <div className="kv-row">
                <span className="k">Opening cash + net change</span>
                <span className="v">
                  <b>{money(data.closing_cash)}</b>
                </span>
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}
