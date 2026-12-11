import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, download, qs } from '../api';
import { useApp } from '../AppContext';
import TopBar from '../components/TopBar';
import EntityForm from '../components/EntityForm';
import BankAccounts from '../components/BankAccounts';
import { Initials } from '../components/CategoryIcon';
import {
  IconBriefcase, IconUsers, IconTag, IconPie, IconUser, IconLogout, IconDownload, IconChevron, IconBack, IconList, IconHandCoins, IconTool, IconClock, IconFile, IconCart, IconBoxes, IconScale, IconAlert, IconBuilding, IconWallet,
} from '../components/Icons';
import { roleLabel } from '../roles';
import { currentFyStart, fyRange, fyCode, fyLabel, fmtDate } from '../format';

/** Financial year picker + downloads: accounts pack (Excel) and transactions CSV for that year */
function FinancialYearCard({ notify, can }) {
  const cur = currentFyStart();
  const [fy, setFy] = useState(cur);
  const [busy, setBusy] = useState(false);
  const r = fyRange(fy);

  const run = async (fn) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card">
      <div className="card-h"><h3>Financial year & export</h3><span className="sub">1 April – 31 March</span></div>
      <div className="card-b">
        <div className="row between wrap" style={{ gap: 10 }}>
          <div className="row" style={{ gap: 10 }}>
            <button className="icon-btn" onClick={() => setFy(fy - 1)} aria-label="Previous financial year"><IconBack /></button>
            <div>
              <div className="semi">{fyLabel(fy)}</div>
              <div className="xs muted">{fmtDate(r.from)} – {fmtDate(r.to)}</div>
            </div>
            <button className="icon-btn" onClick={() => setFy(fy + 1)} disabled={fy >= cur} aria-label="Next financial year"><IconChevron /></button>
          </div>
          {fy !== cur && <button className="btn ghost sm" onClick={() => setFy(cur)}>Current year</button>}
        </div>
        <div className="btn-row mt">
          {can('reports') && (
            <button className="btn green" disabled={busy} onClick={() => run(() => download(`/export/fy.xlsx${qs({ fy: fyCode(fy) })}`, `Accounts-${fyCode(fy)}.xlsx`))}>
              <IconDownload /> Accounts pack (Excel)
            </button>
          )}
          {can('entries') && (
            <button className="btn ghost" disabled={busy} onClick={() => run(() => download(`/transactions/export.csv${qs({ from: r.from, to: r.to })}`, `Transactions-${fyCode(fy)}.csv`))}>
              <IconDownload /> Transactions (CSV)
            </button>
          )}
        </div>
        <p className="xs muted" style={{ marginBottom: 0 }}>
          The Excel pack has one sheet each for Summary, Transactions, Sales invoices, Purchase bills, Salary and Bank accounts, for the year shown above.
        </p>
      </div>
    </div>
  );
}

const CURRENCIES = ['INR', 'USD', 'AED', 'EUR', 'GBP', 'SAR', 'QAR', 'OMR', 'KWD', 'BHD', 'SGD'].map((c) => ({ id: c, label: c }));

export default function Settings() {
  const { user, can, logout, settings, loadSettings, notify, theme, setTheme, hidden, toggleHidden } = useApp();
  const [pwKey, setPwKey] = useState(0);
  const showAdmin = can('settings') || can('users') || can('categories') || can('reports') || can('entries');

  return (
    <>
      <TopBar title="Settings" sub="Account, preferences and company" />

      {/* mobile shortcuts — on desktop these live in the sidebar */}
      <div className="only-mobile">
        <div className="grid g3 mb">
          <Shortcut to="/transactions" icon={IconList} label="Entries" perm="entries" can={can} />
          <Shortcut to="/projects" icon={IconBriefcase} label="Projects" perm="projects" can={can} />
          <Shortcut to="/loans" icon={IconHandCoins} label="Loans" perm="loans" can={can} />
          <Shortcut to="/job-cards" icon={IconTool} label="Job cards" perm="jobcards" can={can} />
          <Shortcut to="/consultations" icon={IconClock} label="Time fee" perm="timefee" can={can} />
          <Shortcut to="/invoices" icon={IconFile} label="Invoices" perm="invoices" can={can} />
          <Shortcut to="/purchases" icon={IconCart} label="Purchases" perm="purchases" can={can} />
          <Shortcut to="/items" icon={IconBoxes} label="Inventory" perm="inventory" can={can} />
          <Shortcut to="/parties" icon={IconUsers} label="Parties" perm="parties" can={can} />
          <Shortcut to="/reports" icon={IconPie} label="Reports" perm="reports" can={can} />
          <Shortcut to="/receivables" icon={IconScale} label="Debtors / Creditors" perm="reports" can={can} />
          <Shortcut to="/assets" icon={IconBuilding} label="Assets" perm="assets" can={can} />
          <Shortcut to="/capital" icon={IconWallet} label="Owner's capital" perm="capital" can={can} />
          <Shortcut to="/reconcile" icon={IconScale} label="Bank reconcile" perm="reconcile" can={can} />
          <Shortcut to="/staff" icon={IconUsers} label="Staff" perm="staff" can={can} />
          <Shortcut to="/attendance" icon={IconClock} label="Attendance" perm="staff" can={can} />
          <Shortcut to="/leave" icon={IconFile} label="Leave" perm="staff" can={can} />
          <Shortcut to="/team-locations" icon={IconAlert} label="Live locations" perm="staff" can={can} />
          <Shortcut to="/payroll" icon={IconWallet} label="Payroll" perm="payroll" can={can} />
          <Shortcut to="/categories" icon={IconTag} label="Categories" perm="categories" can={can} />
        </div>
      </div>

      <div className="layout-1-1">
        <div className="stack">
          <div className="card">
            <div className="card-h"><h3>Profile</h3></div>
            <div className="card-b row" style={{ gap: 14 }}>
              <Initials name={user.name} size="lg" dark />
              <div className="grow">
                <div className="bold" style={{ fontSize: 16 }}>{user.name}</div>
                <div className="small muted">@{user.username} · {roleLabel(user.role)}</div>
              </div>
              <button className="btn ghost sm" onClick={() => window.confirm('Sign out?') && logout()}><IconLogout /> Sign out</button>
            </div>
          </div>

          <div className="card">
            <div className="card-h"><h3>Preferences</h3><span className="sub">Saved on this device</span></div>
            <div className="card-b">
              <div className="row between" style={{ padding: '6px 0 14px', borderBottom: '1px solid var(--border)' }}>
                <div>
                  <div className="semi">Theme</div>
                  <div className="xs muted">Light, dark, or follow the device</div>
                </div>
                <div className="seg">
                  {[['light', 'Light'], ['dark', 'Dark'], ['system', 'Auto']].map(([id, l]) => (
                    <button key={id} className={theme === id ? 'on' : ''} onClick={() => setTheme(id)}>{l}</button>
                  ))}
                </div>
              </div>
              <button className="row between" style={{ width: '100%', padding: '14px 0 6px', background: 'none', border: 0, textAlign: 'left' }} onClick={toggleHidden}>
                <div>
                  <div className="semi">Hide amounts</div>
                  <div className="xs muted">Mask balances when using in public</div>
                </div>
                <span className={`switch ${hidden ? 'on' : ''}`} />
              </button>
            </div>
          </div>

          <div className="card">
            <div className="card-h"><h3>Change password</h3></div>
            <div className="card-b">
              <EntityForm
                key={pwKey}
                fields={[
                  { name: 'current_password', label: 'Current password', type: 'password', required: true },
                  { name: 'new_password', label: 'New password', type: 'password', required: true, half: true, help: 'At least 6 characters' },
                  { name: 'confirm', label: 'Confirm new password', type: 'password', required: true, half: true },
                ]}
                initial={{ current_password: '', new_password: '', confirm: '' }}
                submitLabel="Update password"
                onSubmit={async (f) => {
                  if (f.new_password !== f.confirm) throw new Error('New passwords do not match');
                  await api('/auth/password', { method: 'POST', body: f });
                  notify('Password changed');
                  setPwKey((k) => k + 1);
                }}
              />
            </div>
          </div>
        </div>

        {showAdmin && (
          <div className="stack">
            {can('settings') && (
            <div className="card">
              <div className="card-h"><h3>Company</h3></div>
              <div className="card-b">
                <EntityForm
                  fields={[
                    { name: 'company_name', label: 'Company name', required: true },
                    { name: 'company_address', label: 'Address (printed on invoices & job cards)', type: 'textarea' },
                    { name: 'company_phone', label: 'Phone', half: true },
                    { name: 'company_email', label: 'Email', type: 'email', half: true },
                    { name: 'company_gstin', label: 'GSTIN (optional)', half: true },
                    { name: 'currency', label: 'Currency', type: 'select', options: CURRENCIES, half: true },
                  ]}
                  initial={settings}
                  submitLabel="Save company details"
                  onSubmit={async (f) => {
                    const { company_name, company_address, company_phone, company_email, company_gstin, currency } = f;
                    await api('/settings', { method: 'PUT', body: { company_name, company_address, company_phone, company_email, company_gstin, currency } });
                    await loadSettings();
                    notify('Company details saved');
                  }}
                />
              </div>
            </div>
            )}

            {(can('reports') || can('entries')) && <FinancialYearCard notify={notify} can={can} />}

            {can('settings') && (
            <div className="card">
              <div className="card-h"><h3>Bank accounts</h3><span className="sub">Company bank accounts & opening balances</span></div>
              <div className="card-b">
                <BankAccounts />
              </div>
            </div>
            )}

            {can('settings') && (
            <div className="card">
              <div className="card-h"><h3>Services</h3><span className="sub">Time fee, invoices & job cards</span></div>
              <div className="card-b">
                <EntityForm
                  fields={[
                    { name: 'consult_rate_amount', label: 'Consultation charge', type: 'number', half: true, help: 'Amount for each time block' },
                    { name: 'consult_rate_minutes', label: 'Per (minutes)', type: 'number', half: true, help: 'e.g. 10 → ₹100 per 10 min' },
                    { name: 'invoice_terms', label: 'Invoice terms / footer', type: 'textarea' },
                    { name: 'jobcard_terms', label: 'Job card terms (printed on receipt)', type: 'textarea' },
                    { name: 'quote_terms', label: 'Quotation terms (default)', type: 'textarea' },
                  ]}
                  initial={settings}
                  submitLabel="Save service settings"
                  onSubmit={async (f) => {
                    await api('/settings', { method: 'PUT', body: { consult_rate_amount: f.consult_rate_amount, consult_rate_minutes: f.consult_rate_minutes, invoice_terms: f.invoice_terms, jobcard_terms: f.jobcard_terms, quote_terms: f.quote_terms } });
                    await loadSettings();
                    notify('Service settings saved');
                  }}
                />
              </div>
            </div>
            )}

            {can('settings') && (
            <div className="card">
              <div className="card-h"><h3>Staff location tracking</h3><span className="sub">Working hours window</span></div>
              <div className="card-b">
                <EntityForm
                  fields={[
                    { name: 'track_from', label: 'Track staff from', type: 'time', half: true },
                    { name: 'track_to', label: 'Track staff until', type: 'time', half: true },
                  ]}
                  initial={settings}
                  submitLabel="Save tracking hours"
                  onSubmit={async (f) => {
                    await api('/settings', { method: 'PUT', body: { track_from: f.track_from, track_to: f.track_to } });
                    await loadSettings();
                    notify('Tracking hours saved');
                  }}
                />
                <p className="xs muted" style={{ marginBottom: 0 }}>
                  On-duty staff are located only between these times. Outside this window — and after they check out — no location is recorded. Staff see this on their app.
                </p>
              </div>
            </div>
            )}

            <div className="card">
              <div className="card-h"><h3>Administration</h3></div>
              <div className="list">
                {can('users') && (
                  <Link to="/users" className="li">
                    <span className="ico sm"><IconUser /></span>
                    <div className="grow"><div className="li-t">Users & access</div><div className="li-s">Add staff, set roles, reset passwords</div></div>
                    <IconChevron className="chev" />
                  </Link>
                )}
                {can('categories') && (
                  <Link to="/categories" className="li">
                    <span className="ico sm"><IconTag /></span>
                    <div className="grow"><div className="li-t">Categories</div><div className="li-s">Income and expense heads</div></div>
                    <IconChevron className="chev" />
                  </Link>
                )}
                {can('settings') && (
                  <button className="li" onClick={() => download('/backup', 'backup.db').then(() => notify('Backup downloaded')).catch((e) => notify(e.message, 'error'))}>
                    <span className="ico sm green"><IconDownload /></span>
                    <div className="grow"><div className="li-t">Download backup</div><div className="li-s">Full copy of the database (.db)</div></div>
                    <IconChevron className="chev" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      <p className="xs muted center mt-l">
        {settings.company_name} Finance · v3.0 · Install on phone: browser menu → “Add to Home screen”
      </p>
    </>
  );
}

function Shortcut({ to, icon: Icon, label, perm, can }) {
  if (perm && !can(perm)) return null;
  return (
    <Link to={to} className="kpi center" style={{ padding: '14px 8px' }}>
      <span className="ico" style={{ margin: '0 auto' }}><Icon /></span>
      <div className="small bold mt-s">{label}</div>
    </Link>
  );
}
