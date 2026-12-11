import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import { useIsDesktop } from '../hooks';
import TopBar, { Loader, Empty } from '../components/TopBar';
import { Initials } from '../components/CategoryIcon';
import { ExportBar, Pager } from '../components/DataTable';
import { IconCheck, IconBack, IconChevron } from '../components/Icons';
import { attStatus, fmtTime, today } from '../format';

const PAGE = 50;
const QUICK = [
  ['present', 'P', 'Present'],
  ['absent', 'A', 'Absent'],
  ['half_day', '½', 'Half'],
  ['leave', 'L', 'Leave'],
  ['holiday', 'H', 'Holiday'],
  ['week_off', 'W', 'Week off'],
];

export default function Attendance() {
  const { notify } = useApp();
  const desktop = useIsDesktop();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const staffFilter = sp.get('staff_id');
  const [date, setDate] = useState(today());
  const [data, setData] = useState(null);
  const [saving, setSaving] = useState(null);
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [date, staffFilter]);

  const load = useCallback(() => api(`/attendance/day${qs({ date })}`).then(setData).catch((e) => notify(e.message, 'error')), [date, notify]);
  useEffect(() => {
    load();
  }, [load]);

  const mark = async (row, status) => {
    setSaving(row.staff_id + status);
    try {
      await api('/attendance', { method: 'POST', body: { staff_id: row.staff_id, date, status, project_id: row.worked_project_id || row.project_id } });
      setData((d) => ({ ...d, items: d.items.map((r) => (r.staff_id === row.staff_id ? { ...r, status } : r)) }));
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setSaving(null);
    }
  };

  const shiftDay = (n) => {
    const d = new Date(`${date}T00:00:00`);
    d.setDate(d.getDate() + n);
    setDate(d.toISOString().slice(0, 10));
  };

  const rows = (data?.items || []).filter((r) => !staffFilter || String(r.staff_id) === staffFilter);
  const c = data?.counts;
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const cur = Math.min(page, pages);
  const shown = rows.slice((cur - 1) * PAGE, cur * PAGE);
  const exportCols = [
    { key: 'name', label: 'Staff', exportValue: (r) => r.name },
    { key: 'status', label: 'Status', exportValue: (r) => QUICK.find(([id]) => id === r.status)?.[2] || 'Not marked' },
    { key: 'in', label: 'Check in', exportValue: (r) => (r.check_in_at ? fmtTime(r.check_in_at) : '') },
    { key: 'out', label: 'Check out', exportValue: (r) => (r.check_out_at ? fmtTime(r.check_out_at) : '') },
  ];

  return (
    <>
      <TopBar title="Attendance" sub="Mark and review daily attendance" />
      <div className="card mb">
        <div className="card-b row between wrap" style={{ gap: 12 }}>
          <div className="row" style={{ gap: 8 }}>
            <button className="icon-btn" onClick={() => shiftDay(-1)} aria-label="Previous day"><IconBack /></button>
            <input className="input" type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} style={{ width: 170 }} />
            <button className="icon-btn" onClick={() => shiftDay(1)} aria-label="Next day" disabled={date >= today()}><IconChevron /></button>
            {date !== today() && <button className="btn ghost sm" onClick={() => setDate(today())}>Today</button>}
          </div>
          {c && (
            <div className="row" style={{ gap: 14, flexWrap: 'wrap' }}>
              <span className="badge green">{c.present} present</span>
              {c.half_day > 0 && <span className="badge warn">{c.half_day} half</span>}
              {c.leave > 0 && <span className="badge">{c.leave} leave</span>}
              {c.holiday > 0 && <span className="badge">{c.holiday} holiday</span>}
              {c.week_off > 0 && <span className="badge">{c.week_off} week off</span>}
              {c.absent > 0 && <span className="badge danger">{c.absent} absent</span>}
              {c.unmarked > 0 && <span className="badge">{c.unmarked} not marked</span>}
            </div>
          )}
        </div>
      </div>

      {!data ? (
        <Loader />
      ) : rows.length === 0 ? (
        <div className="card"><Empty icon={IconCheck} title="No staff">Add staff first to mark attendance.</Empty></div>
      ) : (
        <div className="card">
          <div style={{ padding: '0 16px' }}>
            <ExportBar title={`Attendance ${date}`} columns={exportCols} rows={rows} />
          </div>
          <div className="list">
            {shown.map((r) => (
              <div key={r.staff_id} className="li" style={{ alignItems: desktop ? 'center' : 'flex-start', flexWrap: desktop ? 'nowrap' : 'wrap' }}>
                <Initials name={r.name} size="sm" />
                <button className="grow" style={{ background: 'none', border: 0, textAlign: 'left', padding: 0, color: 'inherit', minWidth: 140 }} onClick={() => nav(`/staff/${r.staff_id}`)}>
                  <div className="li-t ellipsis">{r.name}</div>
                  <div className="li-s ellipsis">
                    {r.check_in_at ? `In ${fmtTime(r.check_in_at)}${r.check_out_at ? ` · Out ${fmtTime(r.check_out_at)}` : ' · on duty'}` : r.designation || (r.staff_type === 'company' ? 'Company' : 'Project')}
                    {r.source === 'staff' && r.status ? ' · self' : ''}
                  </div>
                </button>
                <div className="seg" style={{ flexShrink: 0 }}>
                  {QUICK.map(([id, short, label]) => (
                    <button
                      key={id}
                      title={label}
                      className={r.status === id ? `on ${id === 'present' || id === 'half_day' ? 'g' : 'k'}` : ''}
                      style={{ minWidth: 36, opacity: saving === r.staff_id + id ? 0.5 : 1 }}
                      onClick={() => mark(r, id)}
                    >
                      {short}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {rows.length > PAGE && <div className="card-f"><Pager page={cur} pages={pages} total={rows.length} pageSize={PAGE} onPage={setPage} /></div>}
        </div>
      )}
      <p className="xs muted center mt">P present · A absent · ½ half day · L leave · H holiday · W week off. Staff can also check in themselves from the staff app; you can override here. “Self” means the staff member marked it.</p>
    </>
  );
}
