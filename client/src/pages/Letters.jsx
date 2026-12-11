import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty } from '../components/TopBar';
import DataTable from '../components/DataTable';
import { IconPlus, IconFile, IconPrinter } from '../components/Icons';
import { fmtDate } from '../format';

/** Issued letters and certificates, newest first. Click a row to print it again. */
export default function Letters() {
  const { notify, isAdmin } = useApp();
  const nav = useNavigate();
  const [items, setItems] = useState(null);

  const load = useCallback(() => api('/letters').then((d) => setItems(d.items)).catch((e) => notify(e.message, 'error')), [notify]);
  useEffect(() => {
    load();
  }, [load]);

  const remove = async (l) => {
    if (!window.confirm(`Delete letter ${l.number}? The record is removed, not the printed copies.`)) return;
    try {
      await api(`/letters/${l.id}`, { method: 'DELETE' });
      notify('Letter deleted');
      load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const print = (l) => window.open(`/print/letter/${l.id}`, '_blank');

  return (
    <>
      <TopBar
        title="Letters & certificates"
        sub="Experience & conduct certificates, letters to offices"
        action={<button className="btn green" onClick={() => nav('/letters/new')}><IconPlus /> New letter</button>}
      />
      <div className="card">
        {!items ? (
          <Loader />
        ) : (
          <DataTable
            exportName="Letters"
            rows={items}
            onRowClick={print}
            empty={<Empty icon={IconFile} title="No letters yet">Create an experience certificate, a conduct certificate or a letter to an office.</Empty>}
            columns={[
              { key: 'number', label: 'Reference', render: (l) => <b>{l.number}</b> },
              { key: 'date', label: 'Date', className: 'nowrap', render: (l) => fmtDate(l.issued_on) },
              { key: 'kind', label: 'Type', render: (l) => l.kind_label },
              { key: 'who', label: 'For', render: (l) => l.staff_name || l.recipient?.split('\n')[0] || '—' },
              { key: 'subject', label: 'Subject', render: (l) => <span className="small">{l.subject}</span> },
              { key: 'lh', label: 'Letterhead', render: (l) => (l.letterhead ? <span className="badge green">Yes</span> : <span className="badge">Plain paper</span>) },
              {
                key: 'act', label: '', align: 'r',
                render: (l) => (
                  <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                    <button className="btn ghost sm" onClick={(e) => (e.stopPropagation(), print(l))}><IconPrinter /> Print</button>
                    {isAdmin && <button className="btn ghost sm" onClick={(e) => (e.stopPropagation(), remove(l))}>Delete</button>}
                  </span>
                ),
              },
            ]}
            mobile={(l) => (
              <>
                <div className="grow">
                  <div className="li-t">{l.number}</div>
                  <div className="li-s">{l.kind_label} · {l.staff_name || l.recipient?.split('\n')[0] || '—'} · {fmtDate(l.issued_on, true)}</div>
                </div>
              </>
            )}
          />
        )}
      </div>
    </>
  );
}
