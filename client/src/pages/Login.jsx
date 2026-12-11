import { useState } from 'react';
import { useApp } from '../AppContext';
import { IconEye, IconEyeOff, IconCheck } from '../components/Icons';

export default function Login() {
  const { login } = useApp();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(username.trim(), password);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <div className="l-art">
        <div style={{ position: 'relative', zIndex: 1 }}>
          <div className="l-brand">
            <img className="l-round" src="/wayone-logo.png" alt="WAYONE" />
            <div>
              <div className="l-wordmark">WAYONE</div>
              <div className="l-tag">Technologies · Finance</div>
            </div>
          </div>
          <h1 style={{ marginTop: 56 }}>Every rupee in and out, in one place.</h1>
          <p>Track project income, company and staff expenses, and loans given or taken — from your desk or your phone.</p>
          <div className="col mt-l" style={{ gap: 10, color: '#d4d4d4', fontWeight: 600 }}>
            {['Live cash-in / cash-out dashboard', 'Project-wise profit tracking', 'Loan given & taken with repayments'].map((t) => (
              <div key={t} className="row" style={{ gap: 10 }}>
                <span className="ico sm green round" style={{ background: 'var(--green)', color: '#fff' }}><IconCheck /></span>
                {t}
              </div>
            ))}
          </div>
        </div>
        <div className="xs" style={{ color: '#6b6b6b', position: 'relative', zIndex: 1 }}>Private system · authorised staff only</div>
      </div>

      <div className="l-form">
        <form className="l-card form" onSubmit={submit}>
          <div className="l-form-head">
            <img className="l-round l-round-sm" src="/wayone-logo.png" alt="WAYONE" />
            <h2 style={{ fontSize: 24, marginTop: 14 }}>Sign in</h2>
            <div className="muted small" style={{ marginTop: 4 }}>WAYONE Technologies · Finance</div>
          </div>
          {error && <div className="error">{error}</div>}
          <div className="field">
            <label>Username or staff phone</label>
            <input autoFocus autoCapitalize="none" autoComplete="username" placeholder="Login ID, or phone number for staff" value={username} onChange={(e) => setUsername(e.target.value)} required />
          </div>
          <div className="field">
            <label>Password</label>
            <div style={{ position: 'relative' }}>
              <input type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required style={{ paddingRight: 48 }} />
              <button type="button" className="icon-btn ghost" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} style={{ position: 'absolute', right: 2, top: 2 }}>
                {show ? <IconEyeOff /> : <IconEye />}
              </button>
            </div>
          </div>
          <button className="btn green block lg" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        </form>
      </div>
    </div>
  );
}
