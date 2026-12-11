import { useEffect, useState } from 'react';
import { staffApi } from './staffApi';
import { useStaff } from './StaffApp';
import { Loader, Empty } from '../components/TopBar';
import { IconCheck } from '../components/Icons';
import { fmtDate } from '../format';

const NEXT = { pending: 'in_progress', in_progress: 'done', done: 'pending' };
const LABEL = { pending: 'Start', in_progress: 'Mark done', done: 'Reopen' };

export default function StaffTasks() {
  const { notify } = useStaff();
  const [data, setData] = useState(null);

  const load = () => staffApi('/tasks').then(setData).catch((e) => notify(e.message, 'error'));
  useEffect(() => {
    load();
  }, []);

  const advance = async (t) => {
    const status = NEXT[t.status];
    try {
      await staffApi(`/tasks/${t.id}/status`, { method: 'POST', body: { status } });
      load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  return (
    <>
      <div className="sa-top"><div className="sa-name" style={{ fontSize: 20 }}>My tasks</div><div className="sa-sub">Work assigned to you</div></div>
      <div className="sa-main">
        {!data ? (
          <Loader />
        ) : data.items.length === 0 ? (
          <div className="card"><Empty icon={IconCheck} title="No tasks">Nothing assigned right now.</Empty></div>
        ) : (
          <div className="col" style={{ gap: 12 }}>
            {data.items.map((t) => (
              <div key={t.id} className="card card-b">
                <div className="row between" style={{ alignItems: 'flex-start' }}>
                  <div className="grow">
                    <div className="bold" style={{ textDecoration: t.status === 'done' ? 'line-through' : 'none', opacity: t.status === 'done' ? 0.6 : 1 }}>{t.title}</div>
                    {t.description && <div className="small text-2" style={{ marginTop: 2 }}>{t.description}</div>}
                    <div className="xs muted" style={{ marginTop: 4 }}>{[t.project_name, t.due_date && `Due ${fmtDate(t.due_date, true)}`].filter(Boolean).join(' · ')}</div>
                  </div>
                  <span className={`badge ${t.status === 'done' ? 'green' : t.status === 'in_progress' ? 'warn' : ''}`}>{t.status === 'in_progress' ? 'In progress' : t.status === 'done' ? 'Done' : 'Pending'}</span>
                </div>
                <button className={`btn ${t.status === 'done' ? 'ghost' : 'green'} block sm`} style={{ marginTop: 12 }} onClick={() => advance(t)}>{LABEL[t.status]}</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
