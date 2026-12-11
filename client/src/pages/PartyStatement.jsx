import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import { Loader } from '../components/TopBar';
import { IconPrinter, IconX } from '../components/Icons';
import { fmtDate, modeLabel } from '../format';

const STATUS_TEXT = { paid: 'Paid', partial: 'Part paid', unpaid: 'Unpaid', cancelled: 'Cancelled' };

/** Printable statement for one party: /print/party-history?party_id=…&name=… (Print → Save as PDF) */
export default function PartyStatement() {
  const { money, settings } = useApp();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const partyId = sp.get('party_id') || '';
  const name = sp.get('name') || '';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    document.documentElement.dataset.theme = 'light';
    api(`/reports/party-history${qs({ party_id: partyId, name })}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [partyId, name]);

  if (error) return <div className="print-page"><div className="error">{error}</div></div>;
  if (!data) return <div className="print-page"><Loader /></div>;

  const { party, summary: s } = data;
  const kpis = [
    ['Sales invoices', `${s.invoices.count}`, `Total ${money(s.invoices.total)}`],
    ['Invoices unpaid', money(s.invoices.unpaid), `${s.invoices.unpaid_count} open${s.invoices.overdue_count ? ` · ${s.invoices.overdue_count} overdue` : ''}`],
    ['Purchase bills', `${s.purchases.count}`, `Total ${money(s.purchases.total)}`],
    ['Bills unpaid', money(s.purchases.unpaid), `${s.purchases.unpaid_count} open${s.purchases.overdue_count ? ` · ${s.purchases.overdue_count} overdue` : ''}`],
  ];

  return (
    <div className="print-page">
      <div className="print-bar no-print">
        <button className="btn ghost" onClick={() => (window.history.length > 1 ? nav(-1) : window.close())}><IconX /> Close</button>
        <button className="btn green" onClick={() => window.print()}><IconPrinter /> Print / Save as PDF</button>
      </div>
      <div className="doc">
        <div className="doc-head">
          <div className="doc-co">
            <div>
              <div className="doc-co-name">{settings.company_name}</div>
              {settings.company_gstin && <div className="doc-co-line">GSTIN: {settings.company_gstin}</div>}
            </div>
          </div>
          <div className="doc-title">
            <div className="doc-title-t">{party.name}</div>
            <div className="doc-co-line">
              {[party.phone, party.email].filter(Boolean).join(' · ') || 'Party statement'}
            </div>
            <div className="doc-co-line">Statement as of {fmtDate(data.as_of)}</div>
          </div>
        </div>

        <div className="grid g4" style={{ margin: '14px 0' }}>
          {kpis.map(([label, value, hint]) => (
            <div className="kpi" key={label}>
              <div className="k-label">{label}</div>
              <div className="k-value">{value}</div>
              <div className="xs muted">{hint}</div>
            </div>
          ))}
        </div>

        <Section title="Sales invoices" empty="No sales invoices for this party.">
          {data.invoices.length > 0 && (
            <DocTable rows={data.invoices} money={money} />
          )}
        </Section>

        <Section title="Purchase bills" empty="No purchase bills for this party.">
          {data.purchases.length > 0 && (
            <DocTable rows={data.purchases} money={money} />
          )}
        </Section>

        <Section title="Payments and receipts" empty="No payments recorded yet.">
          {data.payments.length > 0 && (
            <table className="table">
              <thead>
                <tr><th>Date</th><th>Type</th><th>Document</th><th>Through</th><th className="r">Amount</th></tr>
              </thead>
              <tbody>
                {data.payments.map((p, i) => (
                  <tr key={i}>
                    <td className="nowrap">{fmtDate(p.date)}</td>
                    <td>{p.kind}</td>
                    <td>{p.document || '—'}</td>
                    <td>{modeLabel(p.mode)}</td>
                    <td className="r">{money(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>

        <p className="small muted" style={{ marginTop: 14 }}>
          Unpaid = total less payments recorded against the document. Cancelled documents are listed but not counted in totals.
        </p>
      </div>
    </div>
  );
}

function Section({ title, empty, children }) {
  return (
    <div style={{ marginTop: 16 }}>
      <h3 style={{ fontSize: 14, margin: '0 0 6px' }}>{title}</h3>
      {children || <div className="small muted">{empty}</div>}
    </div>
  );
}

function DocTable({ rows, money }) {
  return (
    <table className="table">
      <thead>
        <tr>
          <th>Number</th><th>Date</th><th>Due</th><th className="r">Total</th><th className="r">Paid</th><th className="r">Balance</th><th>Status</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((d) => (
          <tr key={d.id}>
            <td>{d.number}</td>
            <td className="nowrap">{fmtDate(d.date)}</td>
            <td className="nowrap">{d.due_date ? fmtDate(d.due_date) : '—'}</td>
            <td className="r">{money(d.total)}</td>
            <td className="r">{money(d.paid)}</td>
            <td className="r"><b>{d.status === 'cancelled' ? '—' : money(d.balance)}</b></td>
            <td>{STATUS_TEXT[d.status] || d.status}{d.overdue ? ' · overdue' : ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
