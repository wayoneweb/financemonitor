import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, download, qs } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Kpi } from '../components/TopBar';
import { IconDownload, IconPrinter, IconPie, IconX } from '../components/Icons';

export function monthLabel(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function fyOptions(years) {
  return years.map((y) => ({ id: y, label: `FY ${y}` }));
}

/** Monthly and rate-wise tables. Used on screen and in the print / PDF view. */
export function GstTables({ report, money }) {
  const t = report.totals;
  const num = (n) => money(n);
  return (
    <>
      <div className="table-wrap">
        <table className="table gst-table">
          <thead>
            <tr>
              <th>Month</th>
              <th className="r">Sales taxable</th>
              <th className="r">Output GST</th>
              <th className="r">Purchase taxable</th>
              <th className="r">Input GST</th>
              <th className="r">Net payable</th>
              <th className="r">Cumulative</th>
            </tr>
          </thead>
          <tbody>
            {report.months.map((m) => (
              <tr key={m.month}>
                <td className="nowrap">{monthLabel(m.month)}</td>
                <td className="r">{num(m.output_taxable)}</td>
                <td className="r">{num(m.output_tax)}</td>
                <td className="r">{num(m.input_taxable)}</td>
                <td className="r">{num(m.input_tax)}</td>
                <td className={`r bold ${m.net < 0 ? 'in' : ''}`}>{num(m.net)}</td>
                <td className={`r ${m.cumulative < 0 ? 'in' : ''}`}>{num(m.cumulative)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>Total</td>
              <td className="r">{num(t.output.taxable)}</td>
              <td className="r">{num(t.output.tax)}</td>
              <td className="r">{num(t.input.taxable)}</td>
              <td className="r">{num(t.input.tax)}</td>
              <td className="r">{num(t.net)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="layout-1-1 section">
        {[
          ['Sales (output GST)', report.rates.output],
          ['Purchases (input GST)', report.rates.input],
        ].map(([label, rows]) => (
          <div key={label}>
            <div className="bold small mb-s">{label} — by GST rate</div>
            {rows.length === 0 ? (
              <div className="small muted">No bills in this year.</div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr><th>GST rate</th><th className="r">Taxable value</th><th className="r">GST</th></tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.rate}>
                        <td>{r.rate === 0 ? 'Without GST (0%)' : `${r.rate}%`}</td>
                        <td className="r">{num(r.taxable)}</td>
                        <td className="r">{num(r.tax)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

function Summary({ report, money }) {
  const t = report.totals;
  const payable = t.net >= 0;
  return (
    <div className="grid g4-lg" style={{ marginBottom: 16 }}>
      <Kpi tone="green" label="Output GST (sales)" value={money(t.output.tax)} hint={`On ${money(t.output.taxable)} · ${t.output.bills} bills`} icon={IconDownload} />
      <Kpi tone="dark" label="Input GST (purchases)" value={money(t.input.tax)} hint={`On ${money(t.input.taxable)} · ${t.input.bills} bills`} icon={IconDownload} />
      <Kpi label={payable ? 'Net GST to pay' : 'Input credit to carry'} value={<span className={payable ? '' : 'in'}>{money(Math.abs(t.net))}</span>} hint={payable ? 'Output − input' : 'Input is more than output'} icon={IconPie} />
      <Kpi label="Without GST" value={money(t.output.nil_taxable + t.input.nil_taxable)} hint={`Sales ${money(t.output.nil_taxable)} · purchases ${money(t.input.nil_taxable)}`} icon={IconPie} />
    </div>
  );
}

export default function GstReport() {
  const { money, notify } = useApp();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const [years, setYears] = useState(null);
  const fy = sp.get('fy') || '';
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api('/gst/years')
      .then((r) => {
        setYears(r);
        if (!sp.get('fy')) setSp({ fy: r.current }, { replace: true });
      })
      .catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!fy) return;
    setReport(null);
    api(`/gst/report${qs({ fy })}`)
      .then(setReport)
      .catch((e) => setError(e.message));
  }, [fy]);

  const excel = async () => {
    try {
      await download(`/gst/export${qs({ fy })}`, `GST-${fy}.xlsx`);
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  return (
    <>
      <TopBar
        title="GST analysis"
        sub="Output GST on sales against input GST on purchases"
        action={
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {years && (
              <select value={fy} onChange={(e) => setSp({ fy: e.target.value })} aria-label="Financial year" style={{ width: 'auto' }}>
                {fyOptions(years.years).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
            )}
            <button className="btn ghost" onClick={excel} disabled={!report}><IconDownload /><span className="only-desktop">Excel</span></button>
            <button className="btn ghost" onClick={() => nav(`/print/gst${qs({ fy })}`)} disabled={!report}><IconPrinter /><span className="only-desktop">PDF / Print</span></button>
          </div>
        }
      />
      <div className="xs muted mb">Financial year runs 1 April to 31 March. Bills count on their bill date. Cancelled bills are left out.</div>

      {error && <div className="error mb">{error}</div>}
      {!report ? (
        <Loader />
      ) : (
        <>
          <Summary report={report} money={money} />
          <div className="card">
            <div className="card-h">
              <h3>Month by month</h3>
              <span className="sub">FY {report.fy}</span>
            </div>
            <div className="card-b">
              <GstTables report={report} money={money} />
            </div>
            <div className="card-f small muted">
              A positive net amount is GST to pay to the government. A negative amount (shown in green) is input credit carried to the next month.
            </div>
          </div>
        </>
      )}
    </>
  );
}

/** Printable / PDF version: /print/gst?fy=2026-27 (use Print → Save as PDF) */
export function GstPrint() {
  const { money, settings } = useApp();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const fy = sp.get('fy') || '';
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    document.documentElement.dataset.theme = 'light';
    if (!fy) return;
    api(`/gst/report${qs({ fy })}`)
      .then(setReport)
      .catch((e) => setError(e.message));
  }, [fy]);

  if (error) return <div className="print-page"><div className="error">{error}</div></div>;
  if (!report) return <div className="print-page"><Loader /></div>;
  return (
    <div className="print-page">
      <div className="print-bar no-print">
        <button className="btn ghost" onClick={() => nav('/gst')}><IconX /> Close</button>
        <button className="btn green" onClick={() => window.print()}><IconPrinter /> Print / Save as PDF</button>
      </div>
      <div className="doc gst-doc">
        <div className="doc-head">
          <div className="doc-co">
            <div>
              <div className="doc-co-name">{settings.company_name}</div>
              {settings.company_gstin && <div className="doc-co-line">GSTIN: {settings.company_gstin}</div>}
            </div>
          </div>
          <div className="doc-title">
            <div className="doc-title-t">GST ANALYSIS</div>
            <div className="doc-title-n">FY {report.fy}</div>
            <div className="doc-co-line">1 Apr {report.fy.slice(0, 4)} – 31 Mar {report.to.slice(0, 4)}</div>
          </div>
        </div>
        <div className="grid g4" style={{ margin: '14px 0' }}>
          <div className="kpi"><div className="k-label">Output GST (sales)</div><div className="k-value">{money(report.totals.output.tax)}</div></div>
          <div className="kpi"><div className="k-label">Input GST (purchases)</div><div className="k-value">{money(report.totals.input.tax)}</div></div>
          <div className="kpi"><div className="k-label">{report.totals.net >= 0 ? 'Net GST to pay' : 'Input credit'}</div><div className="k-value">{money(Math.abs(report.totals.net))}</div></div>
        </div>
        <GstTables report={report} money={money} />
        <p className="small muted" style={{ marginTop: 14 }}>
          Output = GST on sales invoices. Input = GST on purchase bills. Bills counted on bill date; cancelled bills left out.
        </p>
      </div>
    </div>
  );
}
