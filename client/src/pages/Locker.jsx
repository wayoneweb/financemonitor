import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi } from '../components/TopBar';
import Sheet from '../components/Sheet';
import EntityForm from '../components/EntityForm';
import AttachmentsPanel from '../components/AttachmentsPanel';
import { IconPlus, IconEdit, IconCheck, IconAlert, IconScale, IconClock, IconWallet } from '../components/Icons';
import { fmtDate, PAYMENT_MODES, today } from '../format';

const CAT_TONE = { license: 'green', tax: 'black', registration: '', certificate: '', subscription: '', insurance: '', other: '' };

/** Badge text and colour from the status the server computed */
function StatusBadge({ d }) {
  if (d.status === 'expired') return <span className="badge danger">Expired {Math.abs(d.days_left)} days ago</span>;
  if (d.status === 'due') return <span className="badge warn">{d.days_left === 0 ? 'Due today' : `Renew in ${d.days_left} days`}</span>;
  if (d.status === 'ok') return <span className="badge green">Valid · {d.days_left} days left</span>;
  return <span className="badge">No expiry date</span>;
}

const FIELDS = (cats) => [
  { name: 'title', label: 'Document name', required: true, placeholder: 'e.g. GST registration certificate' },
  { name: 'category', label: 'Category', type: 'select', half: true, options: Object.entries(cats).map(([id, label]) => ({ id, label })) },
  { name: 'doc_number', label: 'Number / licence no.', half: true },
  { name: 'issuer', label: 'Issued by', half: true, placeholder: 'e.g. GST Department' },
  { name: 'issued_on', label: 'Issued on', type: 'date', half: true },
  { name: 'expires_on', label: 'Expiry / renewal date', type: 'date', half: true, help: 'The date it must be renewed by' },
  { name: 'renewal_amount', label: 'Renewal amount (₹)', type: 'number', half: true, help: 'Usual fee to renew' },
  { name: 'remind_days', label: 'Remind me days before', type: 'number', half: true, help: 'Shows as due inside this window' },
  { name: 'notes', label: 'Notes', type: 'textarea' },
];

export default function Locker() {
  const { money, notify, isAdmin } = useApp();
  const [data, setData] = useState(null);
  const [cat, setCat] = useState('');
  const [open, setOpen] = useState(null); // document id shown in the detail sheet
  const [detail, setDetail] = useState(null);
  const [editing, setEditing] = useState(null); // null | {} (new) | document
  const [renewing, setRenewing] = useState(false);

  const load = useCallback(() => api('/locker').then(setData).catch((e) => notify(e.message, 'error')), [notify]);
  const loadDetail = useCallback((id) => api(`/locker/${id}`).then(setDetail).catch((e) => notify(e.message, 'error')), [notify]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (open) loadDetail(open);
    else setDetail(null);
  }, [open, loadDetail]);

  const refreshAll = () => {
    load();
    if (open) loadDetail(open);
  };

  const remove = async (d) => {
    if (!window.confirm(`Remove “${d.title}” from the locker? If it has files or renewals it is archived instead.`)) return;
    try {
      const r = await api(`/locker/${d.id}`, { method: 'DELETE' });
      notify(r.archived ? 'Archived' : 'Removed');
      setOpen(null);
      load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  if (!data) return <><TopBar title="Document locker" /><Loader /></>;
  const s = data.summary;
  const items = cat ? data.items.filter((d) => d.category === cat) : data.items;

  return (
    <>
      <TopBar
        title="Document locker"
        sub="Licences, certificates & subscriptions with renewal reminders"
        action={isAdmin && <button className="btn green" onClick={() => setEditing({})}><IconPlus /> Add document</button>}
      />

      <div className="grid g2 g4-md">
        <Kpi label="Documents" value={s.total} hint="Active in the locker" icon={IconScale} />
        <Kpi tone={s.expired ? 'dark' : ''} label="Expired" value={s.expired} hint={s.expired ? 'Renew these first' : 'None expired'} icon={IconAlert} />
        <Kpi label="Renew soon" value={s.due} hint="Inside the reminder window" icon={IconClock} />
        <Kpi tone="green" label="Renewals due" value={money(s.renewal_due_amount)} hint="Expired and due, total fees" icon={IconWallet} />
      </div>

      <div className="card section">
        <div className="card-b row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className={`chip ${cat === '' ? 'on' : ''}`} onClick={() => setCat('')}>All</button>
          {Object.entries(data.categories).map(([id, label]) => (
            <button key={id} className={`chip ${cat === id ? 'on' : ''}`} onClick={() => setCat(id)}>{label}</button>
          ))}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="card section">
          <Empty icon={IconScale} title="Nothing here yet">
            {isAdmin ? 'Add the GST certificate, licences, registrations and subscriptions. You will see them here with their renewal dates.' : 'No documents in this category.'}
          </Empty>
        </div>
      ) : (
        <div className="grid g3 section">
          {items.map((d) => (
            <button key={d.id} className="card card-b" style={{ textAlign: 'left', cursor: 'pointer', borderLeft: `4px solid ${d.status === 'expired' ? 'var(--danger)' : d.status === 'due' ? 'var(--warn)' : 'var(--green)'}` }} onClick={() => setOpen(d.id)}>
              <div className="row between" style={{ gap: 8, alignItems: 'flex-start' }}>
                <span className={`badge ${CAT_TONE[d.category] || ''}`}>{data.categories[d.category]}</span>
                {d.files > 0 && <span className="xs muted">{d.files} file{d.files === 1 ? '' : 's'}</span>}
              </div>
              <div className="li-t" style={{ marginTop: 10, fontSize: 15 }}>{d.title}</div>
              <div className="li-s">{[d.issuer, d.doc_number].filter(Boolean).join(' · ') || 'No number recorded'}</div>
              <div style={{ marginTop: 12 }}><StatusBadge d={d} /></div>
              <div className="kv-row" style={{ marginTop: 10 }}><span className="k">Expires</span><span className="v">{d.expires_on ? fmtDate(d.expires_on) : '—'}</span></div>
              <div className="kv-row"><span className="k">Renewal fee</span><span className="v">{d.renewal_amount ? money(d.renewal_amount) : '—'}</span></div>
            </button>
          ))}
        </div>
      )}

      {open && (
        <Sheet title={detail?.title || 'Document'} onClose={() => setOpen(null)}>
          {!detail ? (
            <Loader />
          ) : (
            <>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                <span className="badge">{detail.categories[detail.category]}</span>
                <StatusBadge d={detail} />
              </div>
              <div className="card card-b" style={{ marginBottom: 12 }}>
                <div className="kv-row"><span className="k">Number</span><span className="v">{detail.doc_number || '—'}</span></div>
                <div className="kv-row"><span className="k">Issued by</span><span className="v">{detail.issuer || '—'}</span></div>
                <div className="kv-row"><span className="k">Issued on</span><span className="v">{detail.issued_on ? fmtDate(detail.issued_on) : '—'}</span></div>
                <div className="kv-row"><span className="k">Expiry / renewal</span><span className="v">{detail.expires_on ? fmtDate(detail.expires_on) : '—'}</span></div>
                <div className="kv-row"><span className="k">Renewal fee</span><span className="v">{detail.renewal_amount ? money(detail.renewal_amount) : '—'}</span></div>
                <div className="kv-row"><span className="k">Reminder</span><span className="v">{detail.remind_days} days before</span></div>
                {detail.notes && <div className="kv-row"><span className="k">Notes</span><span className="v" style={{ whiteSpace: 'pre-wrap', fontWeight: 500 }}>{detail.notes}</span></div>}
              </div>

              {isAdmin && (
                <div className="btn-row" style={{ marginBottom: 14 }}>
                  <button className="btn green" onClick={() => setRenewing(true)}><IconCheck /> Renew</button>
                  <button className="btn ghost" onClick={() => setEditing(detail)}><IconEdit /> Edit</button>
                  <button className="btn ghost" onClick={() => remove(detail)}>Remove</button>
                </div>
              )}

              <AttachmentsPanel entityType="locker" entityId={detail.id} title="Scans & photos" hint="Upload the certificate scan or a photo of the document. JPG, PNG or PDF." />

              <div className="card" style={{ marginTop: 14 }}>
                <div className="card-h"><h3>Renewal history</h3></div>
                {detail.renewals.length === 0 ? (
                  <div className="card-b muted small">Not renewed yet in this locker.</div>
                ) : (
                  <div className="list">
                    {detail.renewals.map((r) => (
                      <div key={r.id} className="li">
                        <div className="grow">
                          <div className="li-t">Renewed on {fmtDate(r.renewed_on)}</div>
                          <div className="li-s">Valid till {fmtDate(r.new_expires_on)}{r.transaction_id ? ' · recorded as expense' : ''}</div>
                        </div>
                        <b>{r.amount ? money(r.amount) : '—'}</b>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </Sheet>
      )}

      {editing && (
        <Sheet title={editing.id ? 'Edit document' : 'Add document'} onClose={() => setEditing(null)}>
          <EntityForm
            fields={FIELDS(data.categories)}
            initial={
              editing.id
                ? { ...editing, doc_number: editing.doc_number || '', issuer: editing.issuer || '', issued_on: editing.issued_on || '', expires_on: editing.expires_on || '', renewal_amount: editing.renewal_amount || '', notes: editing.notes || '' }
                : { title: '', category: 'license', doc_number: '', issuer: '', issued_on: '', expires_on: '', renewal_amount: '', remind_days: 30, notes: '' }
            }
            submitLabel={editing.id ? 'Save' : 'Add to locker'}
            onDelete={editing.id ? () => remove(editing) : undefined}
            onSubmit={async (f) => {
              if (editing.id) await api(`/locker/${editing.id}`, { method: 'PUT', body: f });
              else await api('/locker', { method: 'POST', body: f });
              notify('Saved');
              setEditing(null);
              refreshAll();
            }}
          />
        </Sheet>
      )}

      {renewing && detail && (
        <Sheet title={`Renew: ${detail.title}`} onClose={() => setRenewing(false)}>
          <p className="small text-2" style={{ marginTop: 0 }}>
            Enter the new expiry date. If you paid a fee, it is recorded as an expense in the company books on the renewal date.
          </p>
          <EntityForm
            fields={[
              { name: 'renewed_on', label: 'Renewed on', type: 'date', half: true },
              { name: 'new_expires_on', label: 'New expiry date', type: 'date', required: true, half: true },
              { name: 'amount', label: 'Amount paid (₹)', type: 'number', half: true, help: detail.renewal_amount ? `Usual fee: ${money(detail.renewal_amount)}` : 'Leave 0 if no fee' },
              { name: 'payment_mode', label: 'Paid from', type: 'select', half: true, options: PAYMENT_MODES },
              { name: 'bank_account_id', label: 'Paid from account', type: 'account', modeField: 'payment_mode' },
              { name: 'record_expense', label: 'Record the amount as an expense in company books', type: 'checkbox' },
            ]}
            initial={{ renewed_on: today(), new_expires_on: '', amount: detail.renewal_amount || '', payment_mode: 'bank', bank_account_id: '', record_expense: true }}
            submitLabel="Save renewal"
            onSubmit={async (f) => {
              const r = await api(`/locker/${detail.id}/renew`, { method: 'POST', body: f });
              notify(r.transaction_id ? 'Renewed and recorded as expense' : 'Renewed');
              setRenewing(false);
              refreshAll();
            }}
          />
        </Sheet>
      )}
    </>
  );
}
