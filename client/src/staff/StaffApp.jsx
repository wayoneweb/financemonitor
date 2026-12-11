import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Navigate, NavLink, Route, Routes } from 'react-router-dom';
import { staffApi, getStaffToken, setStaffToken } from './staffApi';
import { startWatch } from './location';
import { Loader } from '../components/TopBar';
import { IconHome, IconCheck, IconUser, IconClock, IconShield } from '../components/Icons';
import StaffLogin from './StaffLogin';
import StaffHome from './StaffHome';
import StaffTasks from './StaffTasks';
import StaffLeave from './StaffLeave';
import StaffProfile from './StaffProfile';

const Ctx = createContext(null);
export const useStaff = () => useContext(Ctx);

export default function StaffApp() {
  const [me, setMe] = useState(null);
  const [today, setToday] = useState(null);
  const [ready, setReady] = useState(false);
  const [toast, setToast] = useState(null);
  const watchStop = useRef(null);

  const notify = useCallback((message, type = 'ok') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 2500);
  }, []);

  const loadMe = useCallback(async () => {
    const d = await staffApi('/me');
    setMe(d);
    setToday(d.today);
    return d;
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = 'light';
    const onLogout = () => {
      setMe(null);
      setToday(null);
    };
    window.addEventListener('staff:logout', onLogout);
    (async () => {
      if (getStaffToken()) {
        try {
          await loadMe();
        } catch {
          /* token invalid */
        }
      }
      setReady(true);
    })();
    return () => window.removeEventListener('staff:logout', onLogout);
  }, [loadMe]);

  // re-check the work-hours window periodically
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 30000);
    return () => clearInterval(t);
  }, []);

  // Continuous location while on duty AND inside working hours (disclosed on screen). Stops at check-out or at the window end.
  const onDuty = !!today?.on_duty;
  const track = me?.track;
  const active = onDuty && inWindow(track);
  useEffect(() => {
    if (!active) return;
    watchStop.current = startWatch((pos) => staffApi('/location', { method: 'POST', body: pos }));
    return () => watchStop.current && watchStop.current();
  }, [active]);

  const login = async (phone, pin) => {
    const res = await staffApi('/login', { method: 'POST', body: { phone, pin } });
    setStaffToken(res.token);
    await loadMe();
  };
  const logout = () => {
    setStaffToken(null);
    setMe(null);
    setToday(null);
  };

  const value = { me, staff: me?.staff, today, setToday, reloadMe: loadMe, login, logout, notify, onDuty, track };

  if (!ready) return <Loader />;
  if (!me)
    return (
      <Ctx.Provider value={value}>
        <Routes>
          <Route path="*" element={<StaffLogin />} />
        </Routes>
        {toast && <Toast toast={toast} />}
      </Ctx.Provider>
    );

  return (
    <Ctx.Provider value={value}>
      <div className="staffapp">
        <Routes>
          <Route path="/app" element={<StaffHome />} />
          <Route path="/app/tasks" element={<StaffTasks />} />
          <Route path="/app/leave" element={<StaffLeave />} />
          <Route path="/app/me" element={<StaffProfile />} />
          <Route path="*" element={<Navigate to="/app" replace />} />
        </Routes>
        <nav className="sa-tabbar">
          <NavLink to="/app" end><IconHome />Attendance</NavLink>
          <NavLink to="/app/tasks"><IconCheck />Tasks</NavLink>
          <NavLink to="/app/leave"><IconClock />Leave</NavLink>
          <NavLink to="/app/me"><IconUser />Me</NavLink>
        </nav>
      </div>
      {toast && <Toast toast={toast} />}
    </Ctx.Provider>
  );
}

function Toast({ toast }) {
  return (
    <div className={`toast toast-${toast.type}`} role="status">
      {toast.type === 'error' ? <IconShield /> : <IconCheck />}
      {toast.message}
    </div>
  );
}

const hhmm = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
export function inWindow(track) {
  if (!track) return true;
  const hm = hhmm();
  return hm >= track.from && hm <= track.to;
}
export function fmt12(hm) {
  if (!hm) return '';
  const [h, m] = hm.split(':').map(Number);
  const ap = h < 12 ? 'AM' : 'PM';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${ap}`;
}

/** Small always-visible note shown while the staff member is on duty. */
export function DutyNote() {
  const { onDuty, track } = useStaff();
  if (!onDuty) return null;
  const on = inWindow(track);
  return (
    <div className={`sa-share ${on ? 'on' : 'off'}`}>
      <span className="dot" />
      {track
        ? on
          ? `Location is on during work hours (${fmt12(track.from)} – ${fmt12(track.to)})`
          : `Outside work hours (${fmt12(track.from)} – ${fmt12(track.to)}) — location is off`
        : 'Location is on while you are on duty'}
    </div>
  );
}
