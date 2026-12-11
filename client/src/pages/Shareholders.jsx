import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi } from '../components/TopBar';
import Sheet from '../components/Sheet';
import EntityForm from '../components/EntityForm';
import DataTable from '../components/DataTable';
import { IconPlus, IconUsers, IconWallet, IconCheck, IconClock } from '../components/Icons';
import { fmtDate, PAYMENT_MODES } from '../format';

export const STATE_BADGE = {
  paid: ['green', 'Paid this month'],
  partial: ['warn', 'Part paid'],
  due: ['warn', 'Due'],
  overdue: ['danger', 'Overdue'],
  upcoming: ['', 'Upcoming'],
  closed: ['', 'Closed'],
  none: ['', 'No payout'],
};

export function StateBadge({ state }) {
  const [tone, label] = STATE_BADGE[state] || STATE_BADGE.none;
  return <span className={`badge ${tone}`}>{label}</span>;
}

export const monthName = (key) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

export const shareholderFields = [
  { name: 'name', label: 'Shareholder name', required: true },
  { name: 'phone', label: 'Phone', type: 'tel', half: true },
  { name: 'email', label: 'Email', type: 'email', half: true },
  { name: 'invested_amount', label: 'Amount invested now', type: 'number', half: true, help: 'Money they gave the company. Leave blank to add later.' },
  { name: 'invested_on', label: 'Date invested', type: 'date', half: true },
  { name: 'mode', label: 'Received through', type: 'select', half: true, options: PAYMENT_MODES },
  { name: 'bank_account_id', label: 'Received into account', type: 'account', modeField: 'mode', help: 'Needed for bank, UPI, cheque and card' },
  { name: 'monthly_payout', label: 'Fixed monthly payout', type: 'number', half: true, help: 'Paid every month, whatever the business earns.' },
  { name: 'payout_day', label: 'Payout day of month', type: 'number', half: true, help: '1 to 28' },
  { name: 'address', label: 'Address', type: 'textarea' },
  { name: 'note', label: 'Notes (agreement, terms)', type: 'textarea' },
];

export default function Shareholders() {
  const { money, notify, can } = useApp();
  const nav = useNavigate();
  const [data, setData] = useState(null);
  const [adding, setAdding] = useState(false);
  const [paying, setPaying] = useState(null);
  const canEdit = can('shareholders');

  const load = useCallback(() => api('/shareholders').then(setData).catch((e) => notify(e.message, 'error')), [notify]);
  useEffect(() => {
    load();
  }, [load]);

  const addShareholder = async (f) => {
    const r = await api('/shareholders', { method: 'POST', body: f });
    notify('Shareholder added');
    setAdding(false);
    load();
    nav(`/shareholders/${r.id}`);
  };

  const quickPay = async (f) => {
    await api(`/shareholders/${paying.id}/movements`, { method: 'POST', body: { type: 'payout', ...f } });
    notify('Payout recorded');
    setPaying(null);
    load();
  };

  const s = data?.summary;

  return (
    <>
      <TopBar
        title="Shareholders"
        sub="Fixed monthly return. Kept apart from business profit and loss."
        action={canEdit && <button className="btn green" onClick={() => setAdding(true)}><IconPlus /><span className="only-desktop">Add shareholder</span></button>}
      />
      {!data ? (
        <Loader />
      ) : (
        <>
          <div className="grid g2 g4-md">
            <Kpi label="Active shareholders" value={s.count} hint="Fixed-return investors" icon={IconUsers} />
            <Kpi tone="green" label="Money invested" value={money(s.principal)} hint="Still with the company" icon={IconWallet} />
            <Kpi label="Monthly commitment" value={money(s.monthly_commitment)} hint="Paid every month" icon={IconClock} />
            <Kpi tone={s.due_this_month > 0 ? 'dark' : ''} label={`Due in ${monthName(s.month)}`} value={money(s.due_this_month)} hint={`Paid so far ${money(s.paid_this_month)}`} icon={IconCheck} />
          </div>

          <div className="card section">
            <div className="card-h"><h3>All shareholders</h3></div>
            <DataTable exportName="Shareholders"
              rows={data.items}
              onRowClick={(r) => nav(`/shareholders/${r.id}`)}
              empty={<Empty icon={IconUsers} title="No shareholders yet" action={canEdit && <button className="btn sm" onClick={() => setAdding(true)}>Add shareholder</button>}>Add a shareholder with the amount they invested and their fixed monthly payout.</Empty>}
              columns={[
                { key: 'name', label: 'Shareholder', render: (r) => <div><div className="t-main">{r.name}</div><div className="t-sub">{[r.phone, r.status === 'closed' ? 'Closed' : null].filter(Boolean).join(' · ') || '—'}</div></div> },
                { key: 'principal', label: 'Invested', align: 'r', render: (r) => money(r.principal) },
                { key: 'monthly', label: 'Monthly', align: 'r', render: (r) => (r.monthly_payout ? money(r.monthly_payout) : '—') },
                { key: 'day', label: 'Due on', className: 'nowrap', render: (r) => (r.status === 'active' && r.monthly_payout ? `${r.payout_day}th` : '—') },
                { key: 'state', label: 'This month', render: (r) => <><StateBadge state={r.state} />{r.due_this_month > 0 && <div className="xs muted">{money(r.due_this_month)} to pay</div>}</> },
                { key: 'paid', label: 'Paid to date', align: 'r', render: (r) => money(r.paid_to_date) },
                {
                  key: 'act', label: '', align: 'r',
                  render: (r) =>
                    canEdit && r.due_this_month > 0 ? (
                      <button className="btn sm green" onClick={(e) => (e.stopPropagation(), setPaying(r))}>Pay {money(r.due_this_month)}</button>
                    ) : null,
                },
              ]}
              mobile={(r) => (
                <>
                  <div className="grow">
                    <div className="li-t ellipsis">{r.name}</div>
                    <div className="li-s">Invested {money(r.principal)} · {r.monthly_payout ? `${money(r.monthly_payout)}/month` : 'no payout'}</div>
                    <div style={{ marginTop: 4 }}><StateBadge state={r.state} /></div>
                  </div>
                  {canEdit && r.due_this_month > 0 && (
                    <button className="btn sm green" onClick={(e) => (e.stopPropagation(), setPaying(r))}>Pay</button>
                  )}
                </>
              )}
            />
          </div>
        </>
      )}

      {adding && (
        <Sheet title="Add shareholder" onClose={() => setAdding(false)}>
          <EntityForm
            fields={shareholderFields}
            initial={{ name: '', phone: '', email: '', invested_amount: '', invested_on: '', mode: 'bank', bank_account_id: '', monthly_payout: '', payout_day: 5, address: '', note: '' }}
            submitLabel="Add shareholder"
            onSubmit={addShareholder}
          />
        </Sheet>
      )}

      {paying && (
        <Sheet title={`Pay ${paying.name}`} onClose={() => setPaying(null)}>
          <EntityForm
            fields={[
              { name: 'amount', label: 'Amount paid', type: 'number', required: true, half: true },
              { name: 'period', label: 'For month (YYYY-MM)', half: true },
              { name: 'date', label: 'Date paid', type: 'date', half: true },
              { name: 'mode', label: 'Paid through', type: 'select', half: true, options: PAYMENT_MODES },
              { name: 'bank_account_id', label: 'Paid from account', type: 'account', modeField: 'mode' },
              { name: 'note', label: 'Note', type: 'textarea' },
            ]}
            initial={{ amount: paying.due_this_month, period: data.summary.month, date: '', mode: 'bank', bank_account_id: '', note: '' }}
            submitLabel="Record payout"
            onSubmit={quickPay}
          />
        </Sheet>
      )}
    </>
  );
}

