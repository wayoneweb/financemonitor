import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty } from '../components/TopBar';
import { Initials } from '../components/CategoryIcon';
import { ExportBar, Pager } from '../components/DataTable';
import { IconCheck, IconX, IconUser } from '../components/Icons';
import { fmtDate, LEAVE_TYPES } from '../format';

const PAGE = 50;
const STATUS_LABEL = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' };
const typeLabel = (t) => LEAVE_TYPES.find((x) => x.id === t)?.label || t;

const EXPORT_COLS = [
  { key: 'staff', label: 'Staff', exportValue: (l) => l.staff_name },
  { key: 'from', label: 'From', exportValue: (l) => fmtDate(l.from_date) },
  { key: 'to', label: 'To', exportValue: (l) => fmtDate(l.to_date) },
  { key: 'days', label: 'Days', exportValue: (l) => Number(l.days) || 0 },
  { key: 'type', label: 'Type', exportValue: (l) => typeLabel(l.type) },
  { key: 'reason', label: 'Reason', exportValue: (l) => l.reason || '' },
  { key: 'status', label: 'Status', exportValue: (l) => STATUS_LABEL[l.status] || l.status },
];

export default function LeaveRequests() {
  const { notify } = useApp();
  const nav = useNavigate();
  const [status, setStatus] = useState('pending');
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);

  const load = useCallback(() => api(`/leave-requests${qs({ status })}`).then(setData).catch((e) => notify(e.message, 'error')), [status, notify]);
  useEffect(() => {
    load();
  }, [load]);

  const decide = async (id, decision) => {
    try {
      await api(`/leave-requests/${id}/decide`, { method: 'POST', body: { status: decision } });
      notify(`Leave ${decision}`);
      load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const pages = data ? Math.max(1, Math.ceil(data.items.length / PAGE)) : 1;
  const cur = Math.min(page, pages);
  const shown = data ? data.items.slice((cur - 1) * PAGE, cur * PAGE) : [];

  return (
    <>
      <TopBar title="Leave requests" sub="Approve or reject staff leave" />
      <div className="card">
        <div className="card-h">
          <div className="seg">
            {[['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['', 'All']].map(([id, l]) => (
              <button key={l} className={status === id ? 'on' : ''} onClick={() => (setStatus(id), setPage(1))}>
                {l}
                {id === 'pending' && data?.pending ? ` (${data.pending})` : ''}
              </button>
            ))}
          </div>
        </div>
        {!data ? (
          <Loader />
        ) : data.items.length === 0 ? (
          <Empty icon={IconUser} title="Nothing here">No {status || ''} leave requests.</Empty>
        ) : (
          <>
            <div style={{ padding: '0 16px' }}>
              <ExportBar title={`Leave requests${status ? ` - ${STATUS_LABEL[status]}` : ''}`} columns={EXPORT_COLS} rows={data.items} />
            </div>
            <div className="list">
              {shown.map((l) => (
                <div key={l.id} className="li" style={{ alignItems: 'flex-start' }}>
                  <Initials name={l.staff_name} />
                  <div className="grow">
                    <button style={{ background: 'none', border: 0, padding: 0, color: 'inherit', textAlign: 'left' }} onClick={() => nav(`/staff/${l.staff_id}`)}>
                      <div className="li-t">{l.staff_name} <span className="muted">· {l.days}d</span></div>
                    </button>
                    <div className="li-s">
                      {fmtDate(l.from_date, true)}{l.to_date !== l.from_date ? ` – ${fmtDate(l.to_date, true)}` : ''} · {typeLabel(l.type)}
                    </div>
                    {l.reason && <div className="li-s" style={{ fontStyle: 'italic' }}>“{l.reason}”</div>}
                    {l.status === 'pending' ? (
                      <div className="btn-row" style={{ marginTop: 8, maxWidth: 260 }}>
                        <button className="btn sm green" onClick={() => decide(l.id, 'approved')}><IconCheck /> Approve</button>
                        <button className="btn sm ghost" onClick={() => decide(l.id, 'rejected')}><IconX /> Reject</button>
                      </div>
                    ) : (
                      <div className="xs muted" style={{ marginTop: 4 }}>{STATUS_LABEL[l.status] || l.status}{l.decided_at ? ` · ${fmtDate(l.decided_at.slice(0, 10), true)}` : ''}</div>
                    )}
                  </div>
                  <span className={`badge ${l.status === 'approved' ? 'green' : l.status === 'rejected' ? 'danger' : l.status === 'pending' ? 'warn' : ''}`}>
                    {STATUS_LABEL[l.status] || l.status}
                  </span>
                </div>
              ))}
            </div>
            {data.items.length > PAGE && <Pager page={cur} pages={pages} total={data.items.length} pageSize={PAGE} onPage={setPage} />}
          </>
        )}
      </div>
      <p className="xs muted center mt">Approving a request marks those days as “Leave” on the attendance sheet.</p>
    </>
  );
}
