import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useApp } from '../AppContext';
import { IconPlus, IconTrash, IconFile, IconEye } from './Icons';
import { fmtDate } from '../format';

const MAX_MB = 10;
export const ACCEPT = '.jpg,.jpeg,.png,.webp,.heic,.gif,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,image/*,application/pdf';

const sizeLabel = (n) => (n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// Loads a protected file through the API (needs the login token), returns an object URL
async function fetchBlob(id) {
  const res = await api(`/attachments/${id}/file`, { raw: true });
  return URL.createObjectURL(await res.blob());
}

function Thumb({ item }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    if (!item.is_image) return undefined;
    let url;
    let alive = true;
    fetchBlob(item.id).then((u) => {
      url = u;
      if (alive) setSrc(u);
      else URL.revokeObjectURL(u);
    }).catch(() => {});
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [item.id, item.is_image]);

  if (item.is_image && src) return <img src={src} alt="" className="att-thumb" />;
  return (
    <span className="att-thumb att-thumb-file">
      <IconFile />
    </span>
  );
}

// days from today to an ISO date (negative = already past)
const daysUntil = (iso) => {
  const t = new Date();
  const today = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate());
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - today) / 86400000);
};

function ExpiryBadge({ iso }) {
  const n = daysUntil(iso);
  if (n < 0) return <span className="badge danger">Expired {fmtDate(iso, true)}</span>;
  if (n <= 60) return <span className="badge warn">Expires {fmtDate(iso, true)}</span>;
  return <span className="badge">Expires {fmtDate(iso, true)}</span>;
}

export default function AttachmentsPanel({ entityType, entityId, title = 'Bills & attachments', hint, expiry = false }) {
  const { notify } = useApp();
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [expires, setExpires] = useState('');

  const load = useCallback(() => {
    if (!entityId) return;
    setLoading(true);
    api(`/attachments?entity_type=${entityType}&entity_id=${entityId}`)
      .then((r) => setItems(r.items))
      .catch((e) => notify(e.message, 'error'))
      .finally(() => setLoading(false));
  }, [entityType, entityId, notify]);

  useEffect(() => {
    load();
  }, [load]);

  const upload = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    for (const f of files) {
      if (f.size > MAX_MB * 1024 * 1024) {
        notify(`${f.name} is larger than ${MAX_MB} MB`, 'error');
        continue;
      }
      setBusy(true);
      try {
        const data = await new Promise((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result).split(',')[1] || '');
          r.onerror = reject;
          r.readAsDataURL(f);
        });
        await api('/attachments', { method: 'POST', body: { entity_type: entityType, entity_id: entityId, filename: f.name, data, expires_on: expires || null } });
        notify(`Attached ${f.name}`);
      } catch (err) {
        notify(err.message, 'error');
      }
    }
    setBusy(false);
    load();
  };

  const open = async (item) => {
    try {
      const url = await fetchBlob(item.id);
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const remove = async (item) => {
    if (!window.confirm(`Remove ${item.filename}?`)) return;
    try {
      await api(`/attachments/${item.id}`, { method: 'DELETE' });
      notify('Attachment removed');
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <div className="card">
      <div className="card-h">
        <h3>{title}</h3>
        {entityId && (
          <div className="row" style={{ gap: 8 }}>
            {expiry && (
              <label className="xs muted row" style={{ gap: 6 }} title="Optional: the date this document expires. You'll get a reminder before it does.">
                Expires
                <input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} style={{ width: 'auto' }} />
              </label>
            )}
          <label className={`btn sm green ${busy ? 'disabled' : ''}`} style={{ cursor: busy ? 'wait' : 'pointer' }}>
            <IconPlus /> {busy ? 'Uploading…' : 'Attach'}
            <input type="file" accept={ACCEPT} multiple onChange={upload} disabled={busy} style={{ display: 'none' }} />
          </label>
          </div>
        )}
      </div>
      <div className="card-b">
        {!entityId ? (
          <div className="small muted">Save this record first, then attach the bill, receipt or photo here.</div>
        ) : loading && items.length === 0 ? (
          <div className="small muted">Loading…</div>
        ) : items.length === 0 ? (
          <div className="small muted">
            {hint || 'No attachments yet. Attach a photo of the bill, a PDF invoice or any document (up to 10 MB each).'}
          </div>
        ) : (
          <div className="att-list">
            {items.map((it) => (
              <div key={it.id} className="att-item">
                <Thumb item={it} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="li-t ellipsis">{it.filename}</div>
                  <div className="li-s">
                    {sizeLabel(it.size)} · {fmtDate(it.created_at?.slice(0, 10))}
                    {it.uploaded_by ? ` · ${it.uploaded_by}` : ''}
                  </div>
                  {it.expires_on && <div style={{ marginTop: 4 }}><ExpiryBadge iso={it.expires_on} /></div>}
                </div>
                <button className="btn sm ghost" onClick={() => open(it)} title="Open"><IconEye /><span className="only-desktop">Open</span></button>
                <button className="btn sm ghost" onClick={() => remove(it)} title="Remove"><IconTrash /></button>
              </div>
            ))}
          </div>
        )}
      </div>
      {entityId && <div className="card-f xs muted">Photos, PDF, Word, Excel, CSV or text. Max {MAX_MB} MB per file. On a phone, “Attach” opens the camera or your gallery.</div>}
    </div>
  );
}

/** Files chosen on a new record, uploaded when it is saved. Pass the list in and out. */
export function StagedFiles({ files, setFiles, title = 'Photos & documents', hint = 'Add photos or documents. They are saved with the record.' }) {
  const { notify } = useApp();
  const add = async (e) => {
    const picked = Array.from(e.target.files || []);
    e.target.value = '';
    for (const file of picked) {
      if (file.size > MAX_BYTES) {
        notify(`${file.name} is larger than ${MAX_MB} MB`, 'error');
        continue;
      }
      const data = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(',')[1] || '');
        r.onerror = reject;
        r.readAsDataURL(file);
      });
      setFiles((x) => [...x, { key: `${file.name}-${Date.now()}-${Math.random()}`, name: file.name, size: file.size, data }]);
    }
  };
  return (
    <div className="field">
      <div className="row between" style={{ marginBottom: 6 }}>
        <label style={{ margin: 0 }}>{title}</label>
        <label className="btn sm green" style={{ cursor: 'pointer' }}>
          <IconPlus /> Add
          <input type="file" accept={ACCEPT} multiple onChange={add} style={{ display: 'none' }} />
        </label>
      </div>
      {files.length === 0 ? (
        <div className="help">{hint}</div>
      ) : (
        <div className="att-list">
          {files.map((x) => (
            <div key={x.key} className="att-item">
              <span className="att-thumb att-thumb-file"><IconFile /></span>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="li-t ellipsis">{x.name}</div>
                <div className="li-s">{sizeLabel(x.size)}</div>
              </div>
              <button type="button" className="btn sm ghost" onClick={() => setFiles((all) => all.filter((y) => y.key !== x.key))}><IconTrash /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
