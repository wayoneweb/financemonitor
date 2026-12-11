import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useApp } from '../AppContext';
import { roleLabel } from '../roles';
import Sheet from './Sheet';
import { Initials } from './CategoryIcon';
import {
  IconHome, IconPhone, IconList, IconPlus, IconHandCoins, IconMenu, IconBriefcase, IconUsers, IconTag, IconPie, IconSettings, IconIn, IconOut,
  IconSearch, IconChevronDown, IconBack, IconMoon, IconSun, IconEye, IconEyeOff, IconLogout, IconUser, IconFile, IconClock, IconTool, IconBox,
  IconCart, IconBoxes, IconScale, IconAlert, IconBuilding, IconWallet,
} from './Icons';

const NEW_ITEMS = [
  { to: '/transactions/new?type=income', icon: IconIn, tone: 'green', t: 'Income', d: 'Payment received from a project or client', perm: 'entries' },
  { to: '/transactions/new?type=expense', icon: IconOut, tone: '', t: 'Expense', d: 'Travel, salary, materials, any spend', perm: 'entries' },
  { to: '/job-cards/new', icon: IconTool, tone: 'black', t: 'Job card', d: 'Device received for data recovery', perm: 'jobcards' },
  { to: '/consultations?new=1', icon: IconClock, tone: 'black', t: 'Time fee session', d: 'Start a paid consultation timer', perm: 'timefee' },
  { to: '/invoices/new?kind=service', icon: IconFile, tone: 'green', t: 'Service invoice', d: 'Bill for services / consultation', perm: 'invoices' },
  { to: '/invoices/new?kind=goods', icon: IconBox, tone: 'green', t: 'Goods invoice', d: 'Bill for items sold', perm: 'invoices' },
  { to: '/quotes/new?kind=data_recovery', icon: IconFile, tone: 'green', t: 'Quotation', d: 'Data recovery or software quotation (A4)', perm: 'quotes' },
  { to: '/quotes/new?kind=goods', icon: IconBox, tone: 'green', t: 'Goods quotation', d: 'Quotation for products from your stock list (A4)', perm: 'quotes' },
  { to: '/docmaker/new?type=invoice', icon: IconFile, tone: 'black', t: 'Quick invoice / estimate', d: 'Type it in, any layout & page size (not in accounts)', perm: 'invoices' },
  { to: '/purchases/new', icon: IconCart, tone: 'black', t: 'Purchase bill', d: 'Supplier bill / buy on credit', perm: 'purchases' },
  { to: '/loans/new?direction=given', icon: IconHandCoins, tone: 'green', t: 'Give loan', d: 'Money lent by the company', perm: 'loans' },
  { to: '/loans/new?direction=taken', icon: IconHandCoins, tone: '', t: 'Take loan', d: 'Money borrowed by the company', perm: 'loans' },
  { to: '/projects?new=1', icon: IconBriefcase, tone: 'black', t: 'New project', d: 'Start tracking a project', perm: 'projects' },
];

const GROUPS = [
  { label: 'Main', links: [
    { to: '/', end: true, icon: IconHome, label: 'Dashboard', home: true, perm: 'dash_home' },
    { to: '/w1-dashboard', icon: IconPie, label: 'WayOne Dashboard', perm: 'dash_w1' },
    { to: '/team-locations', icon: IconAlert, label: 'Live locations', perm: 'staff' },
  ] },
  { label: 'Accounts', links: [
    { to: '/transactions', icon: IconList, label: 'Transactions', perm: 'entries' },
    { to: '/invoices', icon: IconFile, label: 'Invoices', perm: 'invoices' },
    { to: '/purchases', icon: IconCart, label: 'Purchases', perm: 'purchases' },
    { to: '/items', icon: IconBoxes, label: 'Inventory', perm: 'inventory' },
    { to: '/receivables', icon: IconScale, label: 'Debtors & Creditors', perm: 'receivables' },
    { to: '/shareholders', icon: IconUsers, label: 'Shareholders', perm: 'shareholders' },
    { to: '/reconcile', icon: IconScale, label: 'Bank Reconciliation', perm: 'reconcile' },
    { to: '/capital', icon: IconWallet, label: "Owner's capital", perm: 'capital' },
    { to: '/opening', icon: IconWallet, label: 'Opening balances', perm: 'balances' },
    { to: '/liabilities', icon: IconScale, label: 'Liabilities', perm: 'balances' },
  ] },
  { label: 'Service', links: [
    { to: '/job-cards', icon: IconTool, label: 'Job Card', perm: 'jobcards' },
    { to: '/consultations', icon: IconClock, label: 'Time Fee', perm: 'timefee' },
    { to: '/quotes', icon: IconFile, label: 'Quotations', perm: 'quotes' },
    { to: '/docmaker', icon: IconFile, label: 'Document Maker', perm: 'invoices' },
    { to: '/reminders', icon: IconAlert, label: 'Reminders', perm: 'reminders' },
    { to: '/letters', icon: IconFile, label: 'Letters & Certificates', perm: 'staff' },
  ] },
  { label: 'Team', links: [
    { to: '/staff', icon: IconUsers, label: 'Staff', perm: 'staff' },
    { to: '/attendance', icon: IconClock, label: 'Attendance', perm: 'staff' },
    { to: '/leave', icon: IconFile, label: 'Leave', perm: 'staff' },
    { to: '/payroll', icon: IconWallet, label: 'Salary / payroll', perm: 'payroll' },
  ] },
  { label: 'Telecalling', links: [
    { to: '/telecalling', icon: IconPhone, label: 'Telecalling', perm: 'telecalling' },
  ] },
  { label: 'Project', links: [
    { to: '/projects', icon: IconBriefcase, label: 'Projects', perm: 'projects' },
  ] },
  { label: 'Report', links: [
    { to: '/reports', icon: IconPie, label: 'Reports & Balance Sheet', perm: 'reports' },
    { to: '/gst', icon: IconPie, label: 'GST Analysis', perm: 'gst' },
    { to: '/cashflow', icon: IconWallet, label: 'Cash flow', perm: 'cashflow' },
  ] },
  { label: 'Loans & Assets', links: [
    { to: '/loans', icon: IconHandCoins, label: 'Loans', perm: 'loans' },
    { to: '/assets', icon: IconBuilding, label: 'Assets', perm: 'assets' },
  ] },
  { label: 'Tools', links: [
    { to: '/parties', icon: IconUsers, label: 'Parties', perm: 'parties' },
    { to: '/categories', icon: IconTag, label: 'Categories', perm: 'categories' },
    { to: '/locker', icon: IconFile, label: 'Document Locker', perm: 'locker' },
  ] },
  { label: 'Setup', links: [
    { to: '/users', icon: IconUser, label: 'Users', perm: 'users' },
    { to: '/settings', icon: IconSettings, label: 'Settings' },
  ] },
];

const MOBILE_TABS = [
  ['/transactions', IconList, 'Entries', 'entries'],
  ['/invoices', IconFile, 'Invoices', 'invoices'],
  ['/job-cards', IconTool, 'Jobs', 'jobcards'],
  ['/purchases', IconCart, 'Buying', 'purchases'],
  ['/items', IconBoxes, 'Stock', 'inventory'],
  ['/loans', IconHandCoins, 'Loans', 'loans'],
  ['/reports', IconPie, 'Reports', 'reports'],
  ['/staff', IconUsers, 'Staff', 'staff'],
  ['/payroll', IconWallet, 'Payroll', 'payroll'],
];

export default function Layout() {
  const { settings, can } = useApp();
  const [quick, setQuick] = useState(false);

  const showHome = can('dash_home');
  const groups = GROUPS.map((g) => ({ ...g, links: g.links.filter((l) => (l.home ? showHome : !l.perm || can(l.perm))) })).filter((g) => g.links.length);
  const hasNew = NEW_ITEMS.some((it) => can(it.perm));
  const mtabs = MOBILE_TABS.filter(([, , , perm]) => can(perm)).slice(0, 2);

  return (
    <div className="app">
      <div className="main">
        {/* ---------- desktop: top menu with a panel per section ---------- */}
        <DeskNav groups={groups} />
        <TopBarDesktop hasNew={hasNew} />
        <main className="content">
          <Outlet />
        </main>
      </div>

      {/* ---------- mobile tab bar ---------- */}
      <nav className="tabbar">
        <NavLink to="/" end><IconHome />Home</NavLink>
        {mtabs[0] ? <NavLink to={mtabs[0][0]}>{(() => { const I = mtabs[0][1]; return <I />; })()}{mtabs[0][2]}</NavLink> : <span />}
        {hasNew ? (
          <button className="tab-add" onClick={() => setQuick(true)} aria-label="Add new"><span><IconPlus /></span></button>
        ) : (
          <span />
        )}
        {mtabs[1] ? <NavLink to={mtabs[1][0]}>{(() => { const I = mtabs[1][1]; return <I />; })()}{mtabs[1][2]}</NavLink> : <span />}
        <NavLink to="/settings"><IconMenu />More</NavLink>
      </nav>

      {quick && <QuickAdd onClose={() => setQuick(false)} />}
    </div>
  );
}

/** Desktop navigation: a bar with one button per section; a button opens a panel of that section's pages. */
function DeskNav({ groups }) {
  const [openIdx, setOpenIdx] = useState(null);
  const loc = useLocation();
  const ref = useRef(null);

  useEffect(() => setOpenIdx(null), [loc.pathname]);
  useEffect(() => {
    if (openIdx === null) return;
    const on = (e) => ref.current && !ref.current.contains(e.target) && setOpenIdx(null);
    const key = (e) => e.key === 'Escape' && setOpenIdx(null);
    document.addEventListener('mousedown', on);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', on);
      document.removeEventListener('keydown', key);
    };
  }, [openIdx]);

  const isActive = (g) => g.links.some((l) => (l.end ? loc.pathname === l.to : loc.pathname === l.to || loc.pathname.startsWith(`${l.to}/`)));
  const open = openIdx !== null ? groups[openIdx] : null;

  return (
    <nav className="dnav" ref={ref} aria-label="Main">
      <NavLink to="/" end className="dnav-brand" title="Dashboard">
        <span className="s-logo">W</span>
        <span>WAYONE</span>
      </NavLink>
      <div className="dnav-groups">
        {groups.map((g, i) => (
          <button
            key={g.label}
            className={`dnav-btn ${isActive(g) ? 'on' : ''} ${openIdx === i ? 'open' : ''}`}
            onClick={() => setOpenIdx(openIdx === i ? null : i)}
            aria-expanded={openIdx === i}
          >
            {g.label}
            <IconChevronDown width={14} height={14} />
          </button>
        ))}
      </div>
      {open && (
        <div className="dnav-panel">
          <div className="dnav-panel-h">{open.label}</div>
          <div className="dnav-links">
            {open.links.map((l) => {
              const I = l.icon;
              return (
                <NavLink key={l.to} to={l.to} end={l.end}>
                  <I />
                  <span>{l.label}</span>
                </NavLink>
              );
            })}
          </div>
        </div>
      )}
    </nav>
  );
}

function useClickAway(open, setOpen) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const on = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    const key = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', on);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', on);
      document.removeEventListener('keydown', key);
    };
  }, [open, setOpen]);
  return ref;
}

function TopBarDesktop({ hasNew }) {
  const { user, logout, theme, setTheme, hidden, toggleHidden, can } = useApp();
  const nav = useNavigate();
  const loc = useLocation();
  const [q, setQ] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const newRef = useClickAway(newOpen, setNewOpen);
  const userRef = useClickAway(userOpen, setUserOpen);
  const newItems = NEW_ITEMS.filter((it) => can(it.perm));

  useEffect(() => {
    setNewOpen(false);
    setUserOpen(false);
  }, [loc.pathname]);

  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  return (
    <header className="topbar">
      {can('entries') ? (
        <form className="t-search" onSubmit={(e) => { e.preventDefault(); nav(`/transactions${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`); }}>
          <IconSearch />
          <input placeholder="Search transactions, parties, projects…" value={q} onChange={(e) => setQ(e.target.value)} />
        </form>
      ) : (
        <div className="t-spacer" />
      )}
      <div className="t-spacer" />

      <button className="icon-btn ghost" onClick={toggleHidden} title={hidden ? 'Show amounts' : 'Hide amounts'}>
        {hidden ? <IconEyeOff /> : <IconEye />}
      </button>
      <button className="icon-btn ghost" onClick={() => setTheme(dark ? 'light' : 'dark')} title={dark ? 'Light mode' : 'Dark mode'}>
        {dark ? <IconSun /> : <IconMoon />}
      </button>

      {hasNew && (
        <div className="dd" ref={newRef}>
          <button className="btn green" onClick={() => setNewOpen(!newOpen)}>
            <IconPlus /> New <IconChevronDown width={15} height={15} />
          </button>
          {newOpen && (
            <div className="dd-menu" style={{ minWidth: 300, maxHeight: 'calc(100vh - 90px)', overflowY: 'auto' }}>
              {newItems.map((it) => (
                <button key={it.to} onClick={() => nav(it.to)}>
                  <span className={`ico sm ${it.tone}`}><it.icon /></span>
                  <span className="grow">
                    <span style={{ display: 'block' }}>{it.t}</span>
                    <span className="xs muted" style={{ fontWeight: 500 }}>{it.d}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="dd" ref={userRef}>
        <button className="t-user" onClick={() => setUserOpen(!userOpen)}>
          <Initials name={user.name} size="sm" dark />
          <span style={{ textAlign: 'left' }}>
            <span className="semi small" style={{ display: 'block', lineHeight: 1.2 }}>{user.name}</span>
            <span className="xs muted">{roleLabel(user.role)}</span>
          </span>
          <IconChevronDown width={15} height={15} className="muted" />
        </button>
        {userOpen && (
          <div className="dd-menu">
            <div className="dd-head">
              <div className="bold">{user.name}</div>
              <div className="xs muted">@{user.username} · {roleLabel(user.role)}</div>
            </div>
            <button onClick={() => nav('/settings')}><IconSettings /> Settings</button>
            <button onClick={() => setTheme(theme === 'system' ? 'light' : 'system')}>
              <IconMoon /> {theme === 'system' ? 'Theme: follow system ✓' : 'Theme: follow system'}
            </button>
            <div className="dd-sep" />
            <button onClick={() => window.confirm('Sign out?') && logout()}><IconLogout /> Sign out</button>
          </div>
        )}
      </div>
    </header>
  );
}

export function QuickAdd({ onClose }) {
  const { can } = useApp();
  const nav = useNavigate();
  const items = NEW_ITEMS.filter((it) => can(it.perm));
  return (
    <Sheet title="Add new" onClose={onClose}>
      <div className="action-grid">
        {items.map((it) => (
          <button key={it.to} onClick={() => (onClose(), nav(it.to))}>
            <span className={`ico lg ${it.tone}`}><it.icon /></span>
            <span>
              <span className="t" style={{ display: 'block' }}>{it.t}</span>
              <span className="d" style={{ display: 'block', marginTop: 2 }}>{it.d}</span>
            </span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}
