import { useState } from 'react';
import { useStaff } from './StaffApp';

export default function StaffLogin() {
  const { login } = useStaff();
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(phone.trim(), pin.trim());
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="sa-login">
      <form className="card form" onSubmit={submit}>
        <div>
          <h2 style={{ fontSize: 22 }}>Staff attendance</h2>
          <div className="muted small" style={{ marginTop: 4 }}>WayOne Technologies</div>
        </div>
        {error && <div className="error">{error}</div>}
        <div className="field">
          <label>Phone number</label>
          <input type="tel" inputMode="numeric" autoComplete="username" value={phone} onChange={(e) => setPhone(e.target.value)} required autoFocus placeholder="Your registered phone" />
        </div>
        <div className="field pin-input">
          <label>PIN</label>
          <input type="password" inputMode="numeric" autoComplete="current-password" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} required placeholder="••••" />
        </div>
        <button className="btn green block lg" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="xs muted center" style={{ margin: 0 }}>Use the phone number and PIN given by your office.</p>
      </form>
    </div>
  );
}
