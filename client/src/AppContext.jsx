import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, getToken, setToken } from './api';
import { makeMoney } from './format';
import { IconCheck, IconAlert } from './components/Icons';

const Ctx = createContext(null);
const pref = (k, d) => localStorage.getItem(`wf_${k}`) ?? d;
const savePref = (k, v) => localStorage.setItem(`wf_${k}`, v);

export function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [settings, setSettings] = useState({ company_name: 'WayOne Technologies', currency: 'INR' });
  const [ready, setReady] = useState(false);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef();

  // per-device preferences
  const [theme, setThemeState] = useState(() => pref('theme', 'light')); // light | dark | system
  const [hidden, setHidden] = useState(() => pref('hidden', '0') === '1');
  const [collapsed, setCollapsed] = useState(() => pref('collapsed', '0') === '1');

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0a0a0a' : '#f4f4f3');
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  const setTheme = (t) => (savePref('theme', t), setThemeState(t));
  const toggleHidden = () => setHidden((h) => (savePref('hidden', h ? '0' : '1'), !h));
  const toggleCollapsed = () => setCollapsed((c) => (savePref('collapsed', c ? '0' : '1'), !c));

  const loadSettings = useCallback(async () => {
    try {
      setSettings(await api('/settings'));
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const onLogout = () => setUser(null);
    window.addEventListener('auth:logout', onLogout);
    (async () => {
      if (getToken()) {
        try {
          const { user } = await api('/auth/me');
          setUser(user);
          await loadSettings();
        } catch {
          /* token invalid */
        }
      }
      setReady(true);
    })();
    return () => window.removeEventListener('auth:logout', onLogout);
  }, [loadSettings]);

  const login = async (username, password) => {
    const res = await api('/auth/login', { method: 'POST', body: { username, password } });
    setToken(res.token);
    const me = await api('/auth/me'); // full user incl. permissions
    setUser(me.user);
    await loadSettings();
  };

  const logout = () => {
    setToken(null);
    setUser(null);
  };

  const notify = useCallback((message, type = 'ok') => {
    clearTimeout(toastTimer.current);
    setToast({ message, type });
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  const money = useMemo(() => {
    const m = makeMoney(settings.currency || 'INR');
    if (!hidden) return m;
    const h = () => '••••••';
    h.compact = () => '•••';
    return h;
  }, [settings.currency, hidden]);

  const can = useCallback((key) => user?.role === 'admin' || (user?.perms || []).includes(key), [user]);
  const value = {
    user, settings, ready, login, logout, loadSettings, money, notify, isAdmin: user?.role === 'admin', can,
    theme, setTheme, hidden, toggleHidden, collapsed, toggleCollapsed,
  };
  return (
    <Ctx.Provider value={value}>
      {children}
      {toast && (
        <div className={`toast toast-${toast.type}`} role="status">
          {toast.type === 'error' ? <IconAlert /> : <IconCheck />}
          {toast.message}
        </div>
      )}
    </Ctx.Provider>
  );
}

export const useApp = () => useContext(Ctx);
