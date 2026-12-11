import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty } from '../components/TopBar';
import Sheet from '../components/Sheet';
import EntityForm from '../components/EntityForm';
import DataTable from '../components/DataTable';
import { IconAlert, IconPlus, IconCheck, IconClock } from '../components/Icons';
import { fmtDate } from '../format';

export const REMINDER_CATEGORIES = [
  { id: 'electricity', label: 'Electricity bill' },
  { id: 'salary', label: 'Salary day' },
  { id: 'emi', label: 'Loan EMI' },
  { id: 'loan_interest', label: 'Loan interest' },
  { id: 'profit_share', label: 'Profit sharing payout' },
  { id: 'rent', label: 'Rent' },
  { id: 'tax', label: 'Tax / GST filing' },
  { id: 'renewal', label: 'Licence / insurance renewal' },
  { id: 'other', label: 'Other' },
];
const CAT = Object.fromEntries(REMINDER_CATEGORIES.map((c) => [c.id, c.label]));
const REPEAT_LABEL = { none: 'One time', monthly: 'Every month', yearly: 'Every year' };

export function dueText(r) {
  if (r.state === 'done') return 'Done';
  if (r.days_left < 0) return `${-r.days_left} day${-r.days_left === 1 ? '' : 's'} overdue`;
  if (r.days_left === 0) return 'Due today';
  if (r.days_left === 1) return 'Due tomorrow';
  return `In ${r.days_left} days`;
}

function StateBadge({ r }) {
  if (r.state === 'done') return <span className="badge green">Done</span>;
  if (r.state === 'overdue') return <span className="badge danger">Overdue</span>;
  if (r.state === 'due_soon') return <span className="badge warn">Due soon</span>;
  return <span className="badge">Scheduled</span>;
}

const fields = [
  { name: 'title', label: 'What is it?', required: true, placeholder: 'e.g. Office electricity – BESCOM' },
  { name: 'category', label: 'Type', type: 'select', half: true, options: REMINDER_CATEGORIES },
  { name: 'amount', label: 'Amount (optional)', type: 'number', half: true },
  { name: 'due_date', label: 'Next due date', type: 'date', required: true, half: true },
  { name: 'repeat', label: 'Repeats', type: 'select', half: true, options: Object.entries(REPEAT_LABEL).map(([id, label]) => ({ id, label })) },
  { name: 'notify_days', label: 'Remind me how many days before?', type: 'number', half: true, help: 'For example 3 = show it 3 days before the due date.' },
  { name: 'notes', label: 'Notes', type: 'textarea' },
];

export default function Reminders() {
  const { notify, can, money } = useApp();
  const canEdit = can('reminders');
  const [tab, setTab] = useState('active');
  const [items, setItems] = useState(null);
  const [sheet, setSheet] = useState(null); // null | { mode: 'new' } | { mode: 'edit', item }
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api(`/reminders?status=${tab}`)
      .then((r) => setItems(r.items))
      .catch((e) => setError(e.message));
  }, [tab]);

  useEffect(() => {
    setItems(null);
    load();
  }, [load]);

  const done = async (r) => {
    try {
      const res = await api(`/reminders/${r.id}/done`, { method: 'POST' });
      notify(res.next_due ? `Marked paid. Next due ${fmtDate(res.next_due)}` : 'Marked done');
      load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const reopen = async (r) => {
    try {
      await api(`/reminders/${r.id}/reopen`, { method: 'POST' });
      notify('Reminder reopened');
      load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const save = async (f) => {
    if (sheet.mode === 'edit') await api(`/reminders/${sheet.item.id}`, { method: 'PUT', body: f });
    else await api('/reminders', { method: 'POST', body: f });
    notify(sheet.mode === 'edit' ? 'Reminder updated' : 'Reminder added');
    setSheet(null);
    load();
  };

  const remove = async () => {
    if (!window.confirm('Delete this reminder?')) return;
    try {
      await api(`/reminders/${sheet.item.id}`, { method: 'DELETE' });
      notify('Reminder deleted');
      setSheet(null);
      load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const toneOf = (r) => (r.state === 'overdue' ? 'danger' : r.state === 'due_soon' ? 'warn' : '');

  return (
    <>
      <TopBar
        title="Reminders"
        sub="Bills, salary days, EMIs, interest, profit sharing and renewals"
        action={canEdit && <button className="btn green" onClick={() => setSheet({ mode: 'new' })}><IconPlus /><span className="only-desktop">New reminder</span></button>}
      />

      <div className="seg mb">
        <button className={tab === 'active' ? 'on' : ''} onClick={() => setTab('active')}>To do</button>
        <button className={tab === 'done' ? 'on' : ''} onClick={() => setTab('done')}>Done</button>
      </div>

      {error && <div className="error mb">{error}</div>}
      {!items ? (
        <Loader />
      ) : (
        <div className="card">
          <DataTable exportName="Reminders"
            rows={items}
            onRowClick={canEdit ? (r) => setSheet({ mode: 'edit', item: r }) : undefined}
            empty={<Empty icon={tab === 'done' ? IconCheck : IconClock} title={tab === 'done' ? 'Nothing marked done yet' : 'Nothing to do'}>{tab === 'done' ? '' : 'Add a reminder for your next electricity bill, salary day or EMI.'}</Empty>}
            columns={[
              { key: 'due', label: 'Due', className: 'nowrap', render: (r) => <b>{fmtDate(r.due_date)}</b> },
              {
                key: 'title', label: 'Reminder',
                render: (r) => (
                  <div>
                    <div className="t-main">{r.title}</div>
                    <div className="t-sub">{CAT[r.category] || 'Other'}{r.repeat !== 'none' ? ` · ${REPEAT_LABEL[r.repeat]}` : ''}</div>
                  </div>
                ),
              },
              { key: 'amt', label: 'Amount', align: 'r', render: (r) => (r.amount != null ? money(r.amount) : <span className="muted">—</span>) },
              { key: 'st', label: 'Status', render: (r) => <><StateBadge r={r} /> <span className={`xs ${toneOf(r)}`}>{r.state === 'done' ? '' : dueText(r)}</span></> },
              {
                key: 'act', label: '', align: 'r',
                render: (r) =>
                  canEdit && (
                    <button className="btn sm green" onClick={(e) => (e.stopPropagation(), tab === 'done' ? reopen(r) : done(r))}>
                      {tab === 'done' ? 'Reopen' : r.repeat !== 'none' ? 'Paid / done' : 'Mark done'}
                    </button>
                  ),
              },
            ]}
            mobile={(r) => (
              <>
                <span className={`ico sm ${toneOf(r)}`}><IconAlert /></span>
                <div className="grow">
                  <div className="li-t ellipsis">{r.title}</div>
                  <div className="li-s">{fmtDate(r.due_date, true)} · {CAT[r.category] || 'Other'}{r.repeat !== 'none' ? ` · ${REPEAT_LABEL[r.repeat]}` : ''}</div>
                  <div className={`xs ${toneOf(r)}`}>{r.state === 'done' ? 'Done' : dueText(r)}</div>
                </div>
                {canEdit && (
                  <button className="btn sm green" onClick={(e) => (e.stopPropagation(), tab === 'done' ? reopen(r) : done(r))}>
                    {tab === 'done' ? 'Reopen' : 'Done'}
                  </button>
                )}
              </>
            )}
          />
        </div>
      )}

      {sheet && (
        <Sheet title={sheet.mode === 'edit' ? 'Edit reminder' : 'New reminder'} onClose={() => setSheet(null)}>
          <EntityForm
            fields={fields}
            initial={
              sheet.mode === 'edit'
                ? { ...sheet.item, amount: sheet.item.amount ?? '', notes: sheet.item.notes || '' }
                : { title: '', category: 'electricity', amount: '', due_date: '', repeat: 'monthly', notify_days: 3, notes: '' }
            }
            submitLabel={sheet.mode === 'edit' ? 'Save' : 'Add reminder'}
            onSubmit={save}
            onDelete={sheet.mode === 'edit' ? remove : undefined}
          />
        </Sheet>
      )}
    </>
  );
}
