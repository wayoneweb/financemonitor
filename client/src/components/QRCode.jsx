import { useEffect, useState } from 'react';
import QR from 'qrcode';

/** Renders a QR code for `value` as a PNG data URL. */
export default function QRCode({ value, size = 220 }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let alive = true;
    QR.toDataURL(value, { width: size, margin: 1, color: { dark: '#0a0a0a', light: '#ffffff' } })
      .then((d) => alive && setSrc(d))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [value, size]);
  if (!src) return <div className="skeleton" style={{ width: size, height: size, borderRadius: 12, background: 'var(--surface-3)' }} />;
  return <img src={src} alt="QR code" width={size} height={size} style={{ borderRadius: 12, display: 'block' }} />;
}
