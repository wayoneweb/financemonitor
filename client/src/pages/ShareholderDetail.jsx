import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi, goBack } from '../components/TopBar';
import Sheet from '../components/Sheet';
import EntityForm from '../components/EntityForm';
import DataTable from '../components/DataTable';
import { IconPlus, IconEdit, IconTrash, IconClock, IconWallet, IconCheck } from '../components/Icons';
import { fmtDate, modeLabel, PAYMENT_MODES } from '../format';
import { StateBadge, monthName, shareholderFields } from './Shareholders';

const TYPE_LABEL = { investment: 'Money received', payout: 'Monthly payout', return: 'Money returned' };

export default function ShareholderDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { money, notify, isAdmin, can } = useApp();
  const canEdit = can('shareholders');
  const [s, setS] = useState(null);
  const [error, setError] = useState('');
  const [sheet, setSheet] = useState(null); // { kind: 'edit' } | { kind: 'entry', type, month?, amount? }

  const load = useCallback(() => api(`/shareholders/${id}`).then(setS).catch((e) => setError(e.message)), [id]);
  useEffect(() => {
    load();
  }, [load]);

  const saveEdit = async (f) => {
    await api(`/shareholders/${id}`, { method: 'PUT', body: { ...f, status: s.status } });
    notify('Saved');
    setSheet(null);
    load();
  };

  const setStatus = async (status) => {
    if (status === 'closed' && !window.confirm('Mark this shareholder closed? No more monthly payouts will be due.')) return;
    await api(`/shareholders/${id}`, { method: 'PUT', body: { ...s, status } });
    notify(status === 'closed' ? 'Marked closed' : 'Reopened');
    load();
  };

  const saveEntry = async (f) => {
    await api(`/shareholders/${id}/movements`, { method: 'POST', body: { type: sheet.type, ...f } });
    notify(TYPE_LABEL[sheet.type] + ' recorded');
    setSheet(null);
    load();
  };

  const removeMovement = async (m) => {
    if (!window.confirm('Delete this entry? Use this only for a mistake.')) return;
    try {
      await api(`/shareholders/${id}/movements/${m.id}`, { method: 'DELETE' });
      notify('Entry deleted');
      load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const removeShareholder = async () => {
    if (!window.confirm('Delete this shareholder? This cannot be undone.')) return;
    try {
      await api(`/shareholders/${id}`, { method: 'DELETE' });
      notify('Shareholder deleted');
      goBack(nav, '/shareholders');
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  if (!s)
    return (
      <>
        <TopBar title="Shareholder" back backTo="/shareholders" crumbs={[['Shareholders', '/shareholders'], ['…']]} />
        {error ? <div className="error">{error}</div> : <Loader />}
      </>
    );

  const active = s.status === 'active';

  return (
    <>
      <TopBar
        title={s.name}
        sub={[s.phone, `Invested since ${s.movements.length ? fmtDate(s.movements[s.movements.length - 1].date) : '—'}`].filter(Boolean).join(' · ')}
        crumbs={[['Shareholders', '/shareholders'], [s.name]]}
        back
        backTo="/shareholders"
        action={
          canEdit && (
            <>
              <button className="btn ghost" onClick={() => setSheet({ kind: 'edit' })}><IconEdit /><span className="only-desktop">Edit</span></button>
              {isAdmin && <button className="btn danger only-desktop" onClick={removeShareholder}><IconTrash /></button>}
            </>
          )
        }
      >
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {!active && <span className="badge">Closed</span>}
          <StateBadge state={s.state} />
        </div>
      </TopBar>

      <div className="grid g2 g4-md">
        <Kpi label="Money invested" value={money(s.principal)} hint={`Received ${money(s.invested)}${s.returned ? ` · returned ${money(s.returned)}` : ''}`} icon={IconWallet} />
        <Kpi tone="green" label="Paid to date" value={money(s.paid_to_date)} hint="All monthly payouts" icon={IconCheck} />
        <Kpi label="Monthly payout" value={s.monthly_payout ? money(s.monthly_payout) : '—'} hint={s.monthly_payout ? `Due on the ${s.payout_day}th` : 'Not set'} icon={IconClock} />
        <Kpi tone={s.due_this_month > 0 ? 'dark' : ''} label={`${monthName(s.due_date.slice(0, 7))}`} value={money(s.due_this_month)} hint={s.due_this_month > 0 ? `Due ${fmtDate(s.due_date)}` : 'Nothing due'} icon={IconClock} />
      </div>

      {canEdit && (
        <div className="btn-row section">
          {active && s.monthly_payout > 0 && s.due_this_month > 0 && (
            <button className="btn green" onClick={() => setSheet({ kind: 'entry', type: 'payout', amount: s.due_this_month, month: s.due_date.slice(0, 7) })}><IconPlus /> Pay this month</button>
          )}
          <button className="btn ghost" onClick={() => setSheet({ kind: 'entry', type: 'investment' })}><IconPlus /> Add money received</button>
          <button className="btn ghost" onClick={() => setSheet({ kind: 'entry', type: 'return' })}>Return money</button>
          {active ? (
            <button className="btn ghost" onClick={() => setStatus('closed')}>Mark closed</button>
          ) : (
            <button className="btn ghost" onClick={() => setStatus('active')}>Reopen</button>
          )}
        </div>
      )}

      <div className="layout-2-1 section">
        <div className="card">
          <div className="card-h"><h3>Monthly schedule</h3><span className="sub">Since the money was received</span></div>
          <DataTable exportName="Shareholder schedule" pdfHeading={s.name}
            rows={s.schedule.map((r) => ({ ...r, id: r.month }))}
            pageSize={12}
            empty={<Empty icon={IconClock}>No months yet</Empty>}
            columns={[
              { key: 'month', label: 'Month', render: (r) => monthName(r.month) },
              { key: 'exp', label: 'Due', align: 'r', render: (r) => (r.expected ? money(r.expected) : '—') },
              { key: 'paid', label: 'Paid', align: 'r', render: (r) => money(r.paid) },
              { key: 'bal', label: 'Balance', align: 'r', render: (r) => <b>{r.balance ? money(r.balance) : '—'}</b> },
              { key: 'st', label: 'Status', render: (r) => <StateBadge state={r.state} /> },
              {
                key: 'act', label: '', align: 'r',
                render: (r) =>
                  canEdit && r.balance > 0 && active ? (
                    <button className="btn sm green" onClick={() => setSheet({ kind: 'entry', type: 'payout', amount: r.balance, month: r.month })}>Pay</button>
                  ) : null,
              },
            ]}
            mobile={(r) => (
              <>
                <div className="grow"><div className="li-t">{monthName(r.month)}</div><div className="li-s">Due {money(r.expected)} · paid {money(r.paid)}</div></div>
                <StateBadge state={r.state} />
              </>
            )}
          />
        </div>

        <div className="stack">
          <div className="card">
            <div className="card-h"><h3>Details</h3></div>
            <div className="card-b small">
              {s.email && <div className="kv-row"><span className="k">Email</span><span className="v">{s.email}</span></div>}
              {s.address && <div className="kv-row"><span className="k">Address</span><span className="v" style={{ whiteSpace: 'pre-line' }}>{s.address}</span></div>}
              <div className="kv-row"><span className="k">Payout day</span><span className="v">{s.payout_day}th of each month</span></div>
              {s.note && <div className="mt-s text-2" style={{ whiteSpace: 'pre-line' }}>{s.note}</div>}
              {!s.email && !s.address && !s.note && <div className="muted">No other details.</div>}
            </div>
          </div>

          <div className="card">
            <div className="card-h"><h3>Entries</h3></div>
            <DataTable exportName="Shareholder entries" pdfHeading={s.name}
              rows={s.movements}
              pageSize={10}
              empty={<Empty icon={IconWallet}>No entries yet</Empty>}
              columns={[
                { key: 'date', label: 'Date', className: 'nowrap', render: (m) => fmtDate(m.date, true) },
                {
                  key: 'type', label: 'Entry',
                  render: (m) => (
                    <div>
                      <div className="t-main">{TYPE_LABEL[m.type]}</div>
                      <div className="t-sub">{m.type === 'payout' ? `for ${monthName(m.period)}` : ''}{m.mode ? `${m.type === 'payout' ? ' · ' : ''}${modeLabel(m.mode)}` : ''}</div>
                    </div>
                  ),
                },
                { key: 'amt', label: 'Amount', align: 'r', render: (m) => <b className={m.type === 'investment' ? 'in' : ''}>{m.type === 'investment' ? '+' : '−'}{money(m.amount)}</b> },
                { key: 'del', label: '', align: 'r', render: (m) => (isAdmin ? <button className="icon-btn sm ghost danger" onClick={() => removeMovement(m)} aria-label="Delete entry"><IconTrash /></button> : null) },
              ]}
            />
          </div>
        </div>
      </div>

      {sheet?.kind === 'edit' && (
        <Sheet title="Edit shareholder" onClose={() => setSheet(null)}>
          <EntityForm
            fields={shareholderFields.filter((f) => !['invested_amount', 'invested_on', 'mode', 'bank_account_id'].includes(f.name))}
            initial={{ ...s, monthly_payout: s.monthly_payout || '', phone: s.phone || '', email: s.email || '', address: s.address || '', note: s.note || '' }}
            onSubmit={saveEdit}
          />
          <p className="xs muted mt-s">Money received and returned are recorded as entries below, so the history stays correct.</p>
        </Sheet>
      )}

      {sheet?.kind === 'entry' && (
        <Sheet title={TYPE_LABEL[sheet.type]} onClose={() => setSheet(null)}>
          <EntityForm
            fields={[
              { name: 'amount', label: 'Amount', type: 'number', required: true, half: true },
              { name: 'date', label: 'Date', type: 'date', half: true },
              { name: 'mode', label: 'Through', type: 'select', half: true, options: PAYMENT_MODES },
              { name: 'bank_account_id', label: sheet.type === 'investment' ? 'Received into account' : 'Paid from account', type: 'account', modeField: 'mode' },
              ...(sheet.type === 'payout' ? [{ name: 'period', label: 'For month (YYYY-MM)', half: true }] : []),
              { name: 'note', label: 'Note', type: 'textarea' },
            ]}
            initial={{ amount: sheet.amount || '', date: '', mode: 'bank', bank_account_id: '', period: sheet.month || s.due_date.slice(0, 7), note: '' }}
            submitLabel="Save"
            onSubmit={saveEntry}
          />
        </Sheet>
      )}
    </>
  );
}
