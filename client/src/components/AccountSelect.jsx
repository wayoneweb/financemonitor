import { useEffect, useState } from 'react';
import { api } from '../api';

// modes that go through a bank account; cash in hand has no account
export const ACCOUNT_MODES = ['bank', 'upi', 'cheque', 'card'];

// the account list is fetched once and shared by every form on the page
let cache = null;
let pending = null;
function loadAccounts() {
  if (cache) return Promise.resolve(cache);
  if (!pending) {
    pending = api('/bank-accounts/picker')
      .then((d) => (cache = d.items || []))
      .catch(() => [])
      .finally(() => (pending = null));
  }
  return pending;
}

export function useAccounts() {
  const [items, setItems] = useState(cache);
  useEffect(() => {
    let live = true;
    loadAccounts().then((i) => live && setItems(i));
    return () => {
      live = false;
    };
  }, []);
  return items || [];
}

export function accountLabel(a) {
  return [a.name, a.bank_name, a.account_masked, a.owner === 'project' && a.project_name ? `· ${a.project_name}` : null].filter(Boolean).join(' ');
}

/** WayOne accounts always; the given project's accounts when projectId is set. companyOnly hides project accounts. */
export function accountOptions(items, { projectId = null, companyOnly = false } = {}) {
  return items
    .filter((a) => a.active && (a.owner === 'company' || (!companyOnly && projectId && String(a.project_id) === String(projectId))))
    .map((a) => ({ id: a.id, label: accountLabel(a) }));
}

export default function AccountSelect({ mode, value, onChange, projectId = null, companyOnly = false, label = 'Bank account', help }) {
  const items = useAccounts();
  if (!ACCOUNT_MODES.includes(mode)) return null;
  const options = accountOptions(items, { projectId, companyOnly: companyOnly || !projectId });
  return (
    <div className="field">
      <label>{label}</label>
      <select value={value || ''} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose account</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      <div className="help">{help || 'The account the money went through. It is needed for bank, UPI, cheque and card payments.'}</div>
    </div>
  );
}
