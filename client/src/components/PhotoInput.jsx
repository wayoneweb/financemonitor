import { useState } from 'react';

const SIZE = 160; // px, square crop
const MAX_CHARS = 180000; // server accepts up to 200k chars of data URL

/** Read an image file, centre-crop it to a SIZE x SIZE JPEG and return a data URL small enough to store. */
export function shrinkImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const sx = (img.naturalWidth - side) / 2;
      const sy = (img.naturalHeight - side) / 2;
      const canvas = document.createElement('canvas');
      canvas.width = SIZE;
      canvas.height = SIZE;
      canvas.getContext('2d').drawImage(img, sx, sy, side, side, 0, 0, SIZE, SIZE);
      URL.revokeObjectURL(url);
      let out = '';
      for (const q of [0.85, 0.7, 0.55]) {
        out = canvas.toDataURL('image/jpeg', q);
        if (out.length <= MAX_CHARS) break;
      }
      out.length <= MAX_CHARS ? resolve(out) : reject(new Error('Image is too detailed; try a simpler photo'));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read that image'));
    };
    img.src = url;
  });
}

/** Round photo picker used in forms. value is a data URL (or empty). */
export default function PhotoInput({ value, onChange, size = 88 }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) return setErr('Choose an image file (JPEG, PNG or WebP)');
    setBusy(true);
    try {
      onChange(await shrinkImage(file));
      setErr('');
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="row" style={{ gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
      {value ? (
        <img src={value} alt="Staff photo" style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', border: '1px solid var(--border)' }} />
      ) : (
        <div className="ico round" style={{ width: size, height: size, fontSize: 13 }}>{busy ? '…' : 'No photo'}</div>
      )}
      <div className="stack" style={{ gap: 6 }}>
        <label className="btn ghost sm" style={{ cursor: 'pointer', alignSelf: 'flex-start' }}>
          {value ? 'Change photo' : 'Upload photo'}
          <input type="file" accept="image/*" onChange={pick} style={{ display: 'none' }} />
        </label>
        {value && (
          <button type="button" className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => onChange('')}>
            Remove
          </button>
        )}
        {err && <div className="error" style={{ margin: 0 }}>{err}</div>}
      </div>
    </div>
  );
}
