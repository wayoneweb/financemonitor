export function makeMoney(currency = 'INR') {
  let full, compact;
  try {
    const locale = currency === 'INR' ? 'en-IN' : undefined;
    full = new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 2 });
    compact = new Intl.NumberFormat(locale, { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 });
  } catch {
    full = new Intl.NumberFormat(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    compact = full;
  }
  const money = (n) => full.format(Number(n) || 0);
  money.compact = (n) => compact.format(Number(n) || 0);
  return money;
}

const pad = (n) => String(n).padStart(2, '0');
export const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => toISO(new Date());

export function fmtDate(s, short = false) {
  if (!s) return '';
  const d = new Date(`${s}T00:00:00`);
  if (short && d.getFullYear() === new Date().getFullYear()) return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function fmtDay(s) {
  const t = today();
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (s === t) return 'Today';
  if (s === toISO(y)) return 'Yesterday';
  const d = new Date(`${s}T00:00:00`);
  const opts = { weekday: 'short', day: '2-digit', month: 'short' };
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString('en-GB', opts);
}

export function fmtMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
}

/** Period presets. Indian financial year runs April to March. */
/* ----------------------- financial year (1 April – 31 March) ----------------------- */

/** Start year of the financial year that contains the date: 10 Dec 2026 -> 2026 (FY 2026-27), 10 Feb 2026 -> 2025 */
export const currentFyStart = (d = new Date()) => (d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1);
/** 2026 -> "2026-27" */
export const fyCode = (startYear) => `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
/** 2026 -> "FY 2026-27" */
export const fyLabel = (startYear) => `FY ${fyCode(startYear)}`;
/** 2026 -> { from: '2026-04-01', to: '2027-03-31', fy: 2026, label: 'FY 2026-27' } */
export const fyRange = (startYear) => ({ from: `${startYear}-04-01`, to: `${startYear + 1}-03-31`, fy: startYear, label: fyLabel(startYear) });
/** Financial year a date falls in (start year), for a yyyy-mm-dd string */
export const fyOfDate = (ds) => {
  const y = Number(ds.slice(0, 4));
  return Number(ds.slice(5, 7)) >= 4 ? y : y - 1;
};

export const PERIODS = [
  { id: 'fy', label: 'Financial year' },
  { id: 'month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'year', label: 'Calendar year' },
  { id: 'all', label: 'All Time' },
  { id: 'custom', label: 'Custom' },
];

export function periodRange(id) {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (id) {
    case 'month':
      return { from: toISO(new Date(y, m, 1)), to: toISO(new Date(y, m + 1, 0)) };
    case 'last_month':
      return { from: toISO(new Date(y, m - 1, 1)), to: toISO(new Date(y, m, 0)) };
    case 'fy':
      return fyRange(currentFyStart(now));
    case 'year':
      return { from: `${y}-01-01`, to: `${y}-12-31` };
    default:
      return { from: '', to: '' };
  }
}

export const PAYMENT_MODES = [
  { id: 'cash', label: 'Cash' },
  { id: 'bank', label: 'Bank' },
  { id: 'upi', label: 'UPI' },
  { id: 'cheque', label: 'Cheque' },
  { id: 'card', label: 'Card' },
  { id: 'other', label: 'Other' },
];
export const modeLabel = (id) => PAYMENT_MODES.find((m) => m.id === id)?.label || id;

export const PARTY_TYPES = [
  { id: 'client', label: 'Client' },
  { id: 'vendor', label: 'Vendor / Supplier' },
  { id: 'staff', label: 'Staff' },
  { id: 'owner', label: 'Owner' },
  { id: 'lender', label: 'Lender / Bank' },
  { id: 'other', label: 'Other' },
];
export const partyTypeLabel = (id) => PARTY_TYPES.find((m) => m.id === id)?.label || id;

export const PROJECT_STATUS = [
  { id: 'active', label: 'Active' },
  { id: 'on_hold', label: 'On Hold' },
  { id: 'completed', label: 'Completed' },
];
export const statusLabel = (id) => PROJECT_STATUS.find((m) => m.id === id)?.label || id;

export function currencySymbol(currency = 'INR') {
  try {
    return (0)
      .toLocaleString(currency === 'INR' ? 'en-IN' : 'en', { style: 'currency', currency, maximumFractionDigits: 0 })
      .replace(/[\d\s.,]/g, '');
  } catch {
    return '';
  }
}

/* ---------------- services ---------------- */

export const JOB_STATUS = [
  { id: 'received', label: 'Received', tone: '' },
  { id: 'diagnosing', label: 'Diagnosing', tone: '' },
  { id: 'in_progress', label: 'In progress', tone: 'warn' },
  { id: 'waiting_approval', label: 'Waiting approval', tone: 'warn' },
  { id: 'completed', label: 'Ready for delivery', tone: 'green' },
  { id: 'delivered', label: 'Delivered', tone: 'black' },
  { id: 'not_recoverable', label: 'Not recoverable', tone: 'danger' },
  { id: 'cancelled', label: 'Cancelled', tone: 'danger' },
];
export const jobStatus = (id) => JOB_STATUS.find((s) => s.id === id) || { id, label: id, tone: '' };

export const DEVICE_TYPES = [
  'Memory card', 'SIM card', 'Hard disk (HDD)', 'SSD', 'Pen drive', 'Mobile phone', 'Laptop', 'Desktop / CPU', 'External drive', 'CD / DVD', 'Other',
];

export const PAY_STATUS = {
  paid: { label: 'Paid', tone: 'green' },
  partial: { label: 'Part paid', tone: 'warn' },
  unpaid: { label: 'Unpaid', tone: '' },
  overdue: { label: 'Overdue', tone: 'danger' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
};

export function fmtDuration(totalSeconds, withHours = false) {
  const neg = totalSeconds < 0;
  let s = Math.abs(Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  s -= m * 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  const out = h || withHours ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  return neg ? `-${out}` : out;
}

export const fmtMinutes = (sec) => {
  const m = Math.round(sec / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};

/** Amount in words — Indian numbering (lakh, crore) for INR, international otherwise. */
export function amountInWords(amount, currency = 'INR') {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = (n) => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`);
  const three = (n) => {
    const h = Math.floor(n / 100);
    const r = n % 100;
    return [h ? `${ones[h]} Hundred` : '', r ? two(r) : ''].filter(Boolean).join(' ');
  };
  const indian = (n) => {
    if (n === 0) return 'Zero';
    const parts = [];
    const crore = Math.floor(n / 1e7);
    n %= 1e7;
    const lakh = Math.floor(n / 1e5);
    n %= 1e5;
    const thousand = Math.floor(n / 1000);
    n %= 1000;
    if (crore) parts.push(`${indian(crore)} Crore`);
    if (lakh) parts.push(`${two(lakh)} Lakh`);
    if (thousand) parts.push(`${two(thousand)} Thousand`);
    if (n) parts.push(three(n));
    return parts.join(' ');
  };
  const intl = (n) => {
    if (n === 0) return 'Zero';
    const scales = ['', ' Thousand', ' Million', ' Billion'];
    const parts = [];
    let i = 0;
    while (n > 0) {
      const chunk = n % 1000;
      if (chunk) parts.unshift(three(chunk) + scales[i]);
      n = Math.floor(n / 1000);
      i++;
    }
    return parts.join(' ');
  };
  const value = Math.round((Number(amount) || 0) * 100);
  const whole = Math.floor(value / 100);
  const frac = value % 100;
  const words = currency === 'INR' ? indian(whole) : intl(whole);
  const names = { INR: ['Rupees', 'Paise'], USD: ['Dollars', 'Cents'], AED: ['Dirhams', 'Fils'], EUR: ['Euros', 'Cents'], GBP: ['Pounds', 'Pence'], SAR: ['Riyals', 'Halalas'] };
  const [major, minor] = names[currency] || [currency, 'cents'];
  return `${major} ${words}${frac ? ` and ${two(frac)} ${minor}` : ''} Only`;
}

export const fmtQty = (n) => {
  const v = Number(n) || 0;
  return (Math.round(v * 1000) / 1000).toLocaleString('en-IN');
};

/* ---------------- staff / attendance ---------------- */

export const ATT_STATUS = {
  present: { label: 'Present', tone: 'green' },
  half_day: { label: 'Half day', tone: 'warn' },
  absent: { label: 'Absent', tone: 'danger' },
  leave: { label: 'Leave', tone: '' },
  holiday: { label: 'Holiday', tone: '' },
  week_off: { label: 'Week off', tone: '' },
  unmarked: { label: 'Not marked', tone: '' },
};
export const attStatus = (id) => ATT_STATUS[id] || { label: id || 'Not marked', tone: '' };

export const LEAVE_TYPES = [
  { id: 'casual', label: 'Casual' },
  { id: 'sick', label: 'Sick' },
  { id: 'unpaid', label: 'Unpaid' },
  { id: 'other', label: 'Other' },
];

/** SQLite CURRENT_TIMESTAMP ("YYYY-MM-DD HH:MM:SS", UTC) or ISO -> local "10 Dec 2026, 09:04 AM" */
export function fmtDateTime(ts) {
  if (!ts) return '';
  const iso = /[zZ]|[+-]\d{2}:?\d{2}$/.test(ts) ? ts : `${ts.replace(' ', 'T')}Z`;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** ISO timestamp -> local clock, e.g. "09:04 AM" */
export function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(+d)) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** "just now", "5 min ago", "2 h ago", else a date */
export function fmtAgo(iso, serverNow) {
  if (!iso) return 'never';
  const then = new Date(iso).getTime();
  const now = serverNow ? new Date(serverNow).getTime() : Date.now();
  const s = Math.max(0, Math.round((now - then) / 1000));
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return fmtDate(iso.slice(0, 10), true);
}

export const thisMonth = () => today().slice(0, 7);
