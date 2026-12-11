import { useState } from 'react';
import { staffApi } from './staffApi';
import { useStaff } from './StaffApp';
import Sheet from '../components/Sheet';
import { Initials } from '../components/CategoryIcon';
import { IconLock, IconLogout, IconShield } from '../components/Icons';

export default function StaffProfile() {
  const { me, staff, logout, notify } = useStaff();
  const [pinSheet, setPinSheet] = useState(false);

  return (
    <>
      <div className="sa-top"><div className="sa-name" style={{ fontSize: 20 }}>My profile</div></div>
      <div className="sa-main" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="card card-b row" style={{ gap: 14 }}>
          <Initials name={staff.name} size="lg" />
          <div>
            <div className="bold" style={{ fontSize: 17 }}>{staff.name}</div>
            <div className="small muted">{staff.designation || (staff.staff_type === 'company' ? 'Company staff' : 'Project staff')}</div>
            <div className="small muted">{staff.phone}</div>
          </div>
        </div>

        <div className="card">
          <div className="card-h"><h3 style={{ fontSize: 15 }}>Location</h3></div>
          <div className="card-b">
            <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
              <span className="ico sm"><IconShield /></span>
              <div className="small text-2">
                While you are <b>on duty</b> (checked in), this app shares your location with the office for attendance and field coordination.
                It stops automatically when you <b>check out</b>. Your location is not recorded when you are off duty.
              </div>
            </div>
          </div>
        </div>

        <div className="list">
          <button className="li" onClick={() => setPinSheet(true)}>
            <span className="ico sm"><IconLock /></span>
            <div className="grow"><div className="li-t">Change PIN</div><div className="li-s">Update your app PIN</div></div>
          </button>
          <button className="li" onClick={() => window.confirm('Sign out of the staff app?') && logout()}>
            <span className="ico sm danger"><IconLogout /></span>
            <div className="grow"><div className="li-t">Sign out</div></div>
          </button>
        </div>

        <p className="xs muted center">{me?.company_name} · Staff app<br />Add to Home Screen from your browser menu to use it like an app.</p>
      </div>

      {pinSheet && <PinSheet onClose={() => setPinSheet(false)} notify={notify} />}
    </>
  );
}

function PinSheet({ onClose, notify }) {
  const [f, setF] = useState({ current_pin: '', new_pin: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (f.new_pin !== f.confirm) return setError('New PINs do not match');
    setBusy(true);
    try {
      await staffApi('/pin', { method: 'POST', body: { current_pin: f.current_pin, new_pin: f.new_pin } });
      notify('PIN changed');
      onClose();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  const num = (k) => (e) => setF({ ...f, [k]: e.target.value.replace(/\D/g, '').slice(0, 6) });
  return (
    <Sheet title="Change PIN" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {error && <div className="error">{error}</div>}
        <div className="field"><label>Current PIN</label><input type="password" inputMode="numeric" value={f.current_pin} onChange={num('current_pin')} required /></div>
        <div className="field"><label>New PIN (4–6 digits)</label><input type="password" inputMode="numeric" value={f.new_pin} onChange={num('new_pin')} required /></div>
        <div className="field"><label>Confirm new PIN</label><input type="password" inputMode="numeric" value={f.confirm} onChange={num('confirm')} required /></div>
        <button className="btn green block lg" disabled={busy}>{busy ? 'Saving…' : 'Update PIN'}</button>
      </form>
    </Sheet>
  );
}
