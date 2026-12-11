/** Roles & module permissions for portal users (not staff-app staff). */

// Every lockable module/section in the portal.
// One key per web-app screen (or group of screens that share the same data). Keep in step with client/src/roles.js.
const MODULE_KEYS = [
  'dash_home', 'dash_w1',                       // Dashboard (home) and WayOne Dashboard
  'entries', 'reminders', 'projects', 'loans',
  'jobcards', 'timefee', 'invoices', 'quotes',
  'purchases', 'inventory',
  'parties', 'categories', 'locker',
  'receivables', 'balances', 'reports', 'gst', 'cashflow',
  'assets', 'capital', 'shareholders', 'reconcile',
  'payroll', 'staff',
  'telecalling',
  'users', 'settings',
];

const ALL = MODULE_KEYS.slice();
const not = (...x) => ALL.filter((k) => !x.includes(k));

// Preset roles -> the modules they can use. 'admin' is a superuser (everything).
const ROLE_PRESETS = {
  admin: ALL,
  manager: not('users'),
  accountant: ['dash_home', 'dash_w1', 'entries', 'reminders', 'projects', 'loans', 'invoices', 'quotes', 'purchases', 'inventory', 'parties', 'categories', 'receivables', 'balances', 'reports', 'gst', 'cashflow', 'assets', 'capital', 'shareholders', 'reconcile', 'payroll'],
  billing: ['jobcards', 'timefee', 'invoices', 'quotes', 'parties'],
  data_entry: ['dash_home', 'entries', 'reminders', 'parties', 'jobcards', 'purchases'],
  storekeeper: ['inventory', 'purchases', 'parties'],
  hr: ['staff', 'payroll'],
  viewer: ['dash_home', 'dash_w1', 'reports', 'receivables', 'balances', 'gst', 'cashflow'],
  // legacy role from earlier versions — broad operational access
  staff: ['dash_home', 'entries', 'reminders', 'projects', 'loans', 'jobcards', 'timefee', 'invoices', 'quotes', 'purchases', 'inventory', 'parties', 'categories'],
};

// Older permission lists granted a broad key; these are the finer keys it implied.
// Used once, on startup, to migrate stored custom permissions (see db.js).
const IMPLIED_BY_OLD_KEY = {
  reports: ['dash_home', 'dash_w1', 'balances', 'receivables', 'gst', 'cashflow'],
  entries: ['dash_home', 'reminders'],
  capital: ['shareholders'],
  invoices: ['quotes'],
};

const ROLE_KEYS = [...Object.keys(ROLE_PRESETS), 'custom'];

/** The module list from the role (or custom permissions JSON), before any project limit. */
function basePerms(user) {
  if (user.role === 'admin') return ALL.slice();
  let custom = [];
  try {
    custom = JSON.parse(user.permissions || '[]');
  } catch {
    custom = [];
  }
  if (user.role === 'custom') return custom.filter((k) => MODULE_KEYS.includes(k));
  // a preset role; if explicit permissions were stored, honour them, else use the preset
  if (Array.isArray(custom) && custom.length) return custom.filter((k) => MODULE_KEYS.includes(k));
  return (ROLE_PRESETS[user.role] || []).slice();
}

/* ------------------- project-limited users ------------------- */

// A user limited to selected projects can only use these modules, and only for those projects.
const PROJECT_LIMITED_MODULES = ['entries', 'projects', 'dash_home'];

// Dashboard sections that can be switched on/off per user (keys shared with the client Users form).
const DASHBOARD_WIDGETS = ['kpis', 'alerts', 'chart', 'pnl', 'loan_dues', 'top_spending', 'projects', 'recent'];

/** Project ids the user may see, or null when the user is not limited to projects (admins never are). */
function projectScope(user) {
  if (!user || user.role === 'admin' || user.project_ids === null || user.project_ids === undefined) return null;
  try {
    const ids = JSON.parse(user.project_ids);
    return Array.isArray(ids) ? ids.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
  } catch {
    return []; // unreadable setting: fail closed
  }
}

/** SQL restricting a table alias to the scoped projects. An empty list matches nothing. */
function scopeSql(alias, ids) {
  const list = ids.length ? ids : [-1];
  return { sql: `${alias}project_id IN (${list.map(() => '?').join(',')})`, params: list };
}

/** Dashboard sections a user may see, or null for all. */
function dashboardWidgets(user) {
  if (!user || user.dashboard_widgets === null || user.dashboard_widgets === undefined) return null;
  try {
    const list = JSON.parse(user.dashboard_widgets);
    return Array.isArray(list) ? list.filter((k) => DASHBOARD_WIDGETS.includes(k)) : [];
  } catch {
    return [];
  }
}

/** The effective module list for a user row (role + optional custom permissions JSON + project limit). */
function effectivePerms(user) {
  if (!user) return [];
  const perms = basePerms(user);
  return projectScope(user) ? perms.filter((k) => PROJECT_LIMITED_MODULES.includes(k)) : perms;
}

const can = (user, key) => user?.role === 'admin' || effectivePerms(user).includes(key);

module.exports = {
  MODULE_KEYS,
  ROLE_PRESETS,
  ROLE_KEYS,
  IMPLIED_BY_OLD_KEY,
  DASHBOARD_WIDGETS,
  PROJECT_LIMITED_MODULES,
  effectivePerms,
  can,
  projectScope,
  scopeSql,
  dashboardWidgets,
};
