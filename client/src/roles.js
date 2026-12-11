// Portal roles & module permissions (mirror of server/perms.js).
// Each key is one web-app screen (or a group of screens that share data). `group` matches the sidebar section.

export const MODULES = [
  { key: 'dash_home', group: 'Dashboards', label: 'Dashboard (home page)' },
  { key: 'dash_w1', group: 'Dashboards', label: 'WayOne Dashboard' },
  { key: 'entries', group: 'Accounts', label: 'Transactions (income & expense)' },
  { key: 'invoices', group: 'Accounts', label: 'Invoices & quick invoices' },
  { key: 'purchases', group: 'Accounts', label: 'Purchases' },
  { key: 'inventory', group: 'Accounts', label: 'Inventory' },
  { key: 'receivables', group: 'Accounts', label: 'Debtors & creditors' },
  { key: 'shareholders', group: 'Accounts', label: 'Shareholders' },
  { key: 'capital', group: 'Accounts', label: "Owner's capital" },
  { key: 'reconcile', group: 'Accounts', label: 'Bank reconciliation' },
  { key: 'balances', group: 'Accounts', label: 'Opening balances & liabilities' },
  { key: 'jobcards', group: 'Service', label: 'Job cards' },
  { key: 'timefee', group: 'Service', label: 'Time fee' },
  { key: 'quotes', group: 'Service', label: 'Quotations' },
  { key: 'reminders', group: 'Service', label: 'Reminders' },
  { key: 'staff', group: 'Team', label: 'Staff, attendance, leave, letters & live locations' },
  { key: 'payroll', group: 'Team', label: 'Salary / payroll' },
  { key: 'telecalling', group: 'Telecalling', label: 'Telecalling (leads, calls & targets)' },
  { key: 'projects', group: 'Projects', label: 'Projects' },
  { key: 'reports', group: 'Reports', label: 'Reports & balance sheet' },
  { key: 'gst', group: 'Reports', label: 'GST analysis' },
  { key: 'cashflow', group: 'Reports', label: 'Cash flow' },
  { key: 'loans', group: 'Loans & assets', label: 'Loans' },
  { key: 'assets', group: 'Loans & assets', label: 'Assets' },
  { key: 'parties', group: 'Tools', label: 'Parties' },
  { key: 'categories', group: 'Tools', label: 'Categories' },
  { key: 'locker', group: 'Tools', label: 'Document locker' },
  { key: 'users', group: 'Setup', label: 'Users (portal logins)' },
  { key: 'settings', group: 'Setup', label: 'Company settings & bank accounts' },
];
export const MODULE_KEYS = MODULES.map((m) => m.key);
export const MODULE_GROUPS = [...new Set(MODULES.map((m) => m.group))];
const not = (...x) => MODULE_KEYS.filter((k) => !x.includes(k));

export const ROLE_PRESETS = {
  admin: MODULE_KEYS.slice(),
  manager: not('users'),
  accountant: ['dash_home', 'dash_w1', 'entries', 'reminders', 'projects', 'loans', 'invoices', 'quotes', 'purchases', 'inventory', 'parties', 'categories', 'receivables', 'balances', 'reports', 'gst', 'cashflow', 'assets', 'capital', 'shareholders', 'reconcile', 'payroll'],
  billing: ['jobcards', 'timefee', 'invoices', 'quotes', 'parties'],
  data_entry: ['dash_home', 'entries', 'reminders', 'parties', 'jobcards', 'purchases'],
  storekeeper: ['inventory', 'purchases', 'parties'],
  hr: ['staff', 'payroll'],
  viewer: ['dash_home', 'dash_w1', 'reports', 'receivables', 'balances', 'gst', 'cashflow'],
  staff: ['dash_home', 'entries', 'reminders', 'projects', 'loans', 'jobcards', 'timefee', 'invoices', 'quotes', 'purchases', 'inventory', 'parties', 'categories'],
};

export const ROLES = [
  { id: 'admin', label: 'Administrator', desc: 'Full access, including users & settings' },
  { id: 'manager', label: 'Manager', desc: 'Everything except managing users' },
  { id: 'accountant', label: 'Accountant', desc: 'Accounts, reports, balance sheet, cash flow, payroll' },
  { id: 'billing', label: 'Billing staff', desc: 'Job cards, time fee, invoices and quotations' },
  { id: 'data_entry', label: 'Data entry', desc: 'Transactions, parties, job cards, purchases' },
  { id: 'storekeeper', label: 'Store keeper', desc: 'Inventory & purchases' },
  { id: 'hr', label: 'HR / staff manager', desc: 'Staff, attendance, leave & payroll' },
  { id: 'viewer', label: 'Viewer', desc: 'Dashboards and read-only reports' },
  { id: 'custom', label: 'Custom…', desc: 'Tick exactly the screens this login may use' },
];
export const roleLabel = (id) => ROLES.find((r) => r.id === id)?.label || id;

export const presetPerms = (role) => (role === 'custom' ? [] : ROLE_PRESETS[role] || []);

// Dashboard sections that can be switched on/off per user (mirror of server/perms.js DASHBOARD_WIDGETS).
export const DASHBOARD_SECTIONS = [
  { key: 'kpis', label: 'Headline figures (income, expenses, cash, debtors, creditors, loans)' },
  { key: 'alerts', label: 'Reminders & expiring documents' },
  { key: 'chart', label: 'Income vs expense chart & cash flow breakdown' },
  { key: 'pnl', label: 'Project-wise profit & loss' },
  { key: 'loan_dues', label: 'Upcoming loan dues' },
  { key: 'top_spending', label: 'Top spending' },
  { key: 'projects', label: 'Projects list' },
  { key: 'recent', label: 'Recent transactions' },
];
