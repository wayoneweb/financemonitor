import { useEffect, useState } from 'react';
import { api } from '../api';
import { IconPlus, IconTrash, IconFile } from './Icons';
import { Loader } from './TopBar';

const MAX_BYTES = 10 * 1024 * 1024;
export const PHOTO_ACCEPT = 'image/*,application/pdf';

const readAsDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsDataURL(file);
  });

/** Pick one photo or PDF on the job card form. Saved to the job card when the form is saved. */
export function PhotoPicker({ label, help, value, onChange }) {
  const [err, setErr] = useState('');

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_BYTES) return setErr('This file is larger than 10 MB. Choose a smaller one.');
    setErr('');
    const url = await readAsDataUrl(file);
    onChange({ name: file.name, isImage: file.type.startsWith('image/'), url, data: url.split(',')[1] || '' });
  };

  return (
    <div className="field">
      <div className="row between" style={{ marginBottom: 6 }}>
        <label style={{ margin: 0 }}>{label}</label>
        {value && <button type="button" className="btn sm ghost" onClick={() => onChange(null)}><IconTrash /> Remove</button>}
      </div>
      {value ? (
        <div className="row" style={{ gap: 12, alignItems: 'center' }}>
          {value.isImage ? <img src={value.url} alt="" className="job-photo-thumb" /> : <span className="job-photo-thumb att-thumb-file"><IconFile /></span>}
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="li-t ellipsis">{value.name}</div>
            <div className="li-s">Saved when you save the job card</div>
          </div>
        </div>
      ) : (
        <label className="btn ghost" style={{ cursor: 'pointer', width: 'fit-content' }}>
          <IconPlus /> Choose photo or file
          <input type="file" accept={PHOTO_ACCEPT} onChange={pick} style={{ display: 'none' }} />
        </label>
      )}
      {help && <div className="help">{help}</div>}
      {err && <div className="error">{err}</div>}
    </div>
  );
}

/** Loads a protected attachment (needs the login token) and returns an object URL. */
function useProtectedFile(item) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let alive = true;
    let url = null;
    api(`/attachments/${item.id}/file`, { raw: true })
      .then((r) => r.blob())
      .then((b) => {
        const u = URL.createObjectURL(b);
        if (alive) {
          url = u;
          setSrc(u);
        } else URL.revokeObjectURL(u);
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [item.id]);
  return src;
}

function Photo({ item, onOpen }) {
  const src = useProtectedFile(item);
  return (
    <button type="button" className="job-photo-tile" onClick={() => src && onOpen({ src, name: item.filename, isImage: item.is_image })} aria-label={`Open ${item.filename}`}>
      {item.is_image ? (src ? <img src={src} alt="" /> : <span className="job-photo-loading" />) : <span className="job-photo-file"><IconFile /><span className="xs">{item.filename}</span></span>}
    </button>
  );
}

/** Full-size view of one photo. Click outside or press Esc to close. */
function Lightbox({ photo, onClose }) {
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div className="lightbox" onClick={onClose} role="dialog" aria-label={photo.name}>
      {photo.isImage ? <img src={photo.src} alt={photo.name} onClick={(e) => e.stopPropagation()} /> : <iframe src={photo.src} title={photo.name} onClick={(e) => e.stopPropagation()} />}
      <button type="button" className="lightbox-x" onClick={onClose} aria-label="Close">×</button>
    </div>
  );
}

/** Thumbnails of a job card's ID proof and device photo. Click a thumbnail to enlarge it. */
export function JobPhotos({ jobId }) {
  const [items, setItems] = useState(null);
  const [open, setOpen] = useState(null);

  useEffect(() => {
    api(`/attachments?entity_type=job_card&entity_id=${jobId}`)
      .then((d) => setItems(d.items || []))
      .catch(() => setItems([]));
  }, [jobId]);

  const groups = [
    ['id_proof', 'ID proof'],
    ['device_photo', 'Device photo'],
  ];

  return (
    <div className="card">
      <div className="card-h"><h3>Photos & ID proof</h3><span className="sub">Click to enlarge</span></div>
      <div className="card-b">
        {!items ? (
          <Loader />
        ) : (
          groups.map(([tag, label]) => {
            const list = items.filter((i) => i.tag === tag);
            return (
              <div key={tag} style={{ marginBottom: 14 }}>
                <div className="small" style={{ fontWeight: 600, marginBottom: 6 }}>{label}</div>
                {list.length === 0 ? (
                  <div className="help">None added. Use Edit on the job card to add one.</div>
                ) : (
                  <div className="job-photo-grid">
                    {list.map((i) => <Photo key={i.id} item={i} onOpen={setOpen} />)}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
      {open && <Lightbox photo={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** Uploads the photos chosen on the form, after the job card has been saved. */
export async function uploadJobPhotos(jobId, { idProof, devicePhoto }) {
  for (const [tag, photo] of [
    ['id_proof', idProof],
    ['device_photo', devicePhoto],
  ]) {
    if (photo) await api('/attachments', { method: 'POST', body: { entity_type: 'job_card', entity_id: jobId, filename: photo.name, data: photo.data, tag } });
  }
}
