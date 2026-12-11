import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useApp } from '../AppContext';
import { Loader, Empty } from './TopBar';
import Sheet from './Sheet';
import EntityForm from './EntityForm';
import AccountStatement from './AccountStatement';
import { IconPlus, IconWallet } from './Icons';
import { fmtDate, today } from '../format';

export const ACCOUNT_TYPES = [
  { id: 'current', label: 'Current account' },
  { id: 'savings', label: 'Savings account' },
  { id: 'cc', label: 'Cash credit' },
  { id: 'od', label: 'Overdraft' },
];
const OWNERS = [
  { id: 'company', label: 'WayOne master account' },
  { id: 'project', label: 'Project account' },
];
const typeLabel = (id) => ACCOUNT_TYPES.find((t) => t.id === id)?.label || id;

/** Form fields. Project choices are passed in once the projects are loaded. */
const fieldsFor = (projects) => [
  { name: 'name', label: 'Account name', required: true, placeholder: 'e.g. Lwin Academy current account', help: 'The name you will see when you pick an account in an entry' },
  { name: 'owner', label: 'Whose account', type: 'select', half: true, options: OWNERS, help: 'WayOne master = company money. Project = money kept for one project' },
  { name: 'project_id', label: 'Project (for project accounts)', type: 'select', half: true, placeholder: 'Not a project account', options: projects.map((p) => ({ id: p.id, label: p.name })) },
  { name: 'bank_name', label: 'Bank name', half: true, placeholder: 'e.g. State Bank of India' },
  { name: 'account_type', label: 'Account type', type: 'select', half: true, options: ACCOUNT_TYPES },
  { name: 'account_number', label: 'Account number', half: true, help: 'Stored privately; only the last 4 digits are shown' },
  { name: 'ifsc', label: 'IFSC code', half: true, placeholder: 'SBIN0001234' },
  { name: 'branch', label: 'Branch', half: true },
  { name: 'opening_balance', label: 'Opening balance (₹)', type: 'number', half: true, help: 'Balance in the bank on the opening date' },
  { name: 'opening_date', label: 'Opening date', type: 'date', half: true, help: 'Usually the first day of the financial year' },
  { name: 'active', label: 'Active (can be used in new entries)', type: 'checkbox' },
  { name: 'notes', label: 'Notes', type: 'textarea' },
];

const BLANK = {
  name: '', owner: 'company', project_id: '', bank_name: '', account_type: 'current', account_number: '', ifsc: '', branch: '',
  opening_balance: '', opening_date: '', active: true, notes: '',
};

/**
 * Create or edit a bank account in a sheet. Used by Settings, the entry form and project pages.
 * account: a full account to edit (from the Settings list), or null to add a new one.
 * presetProjectId: when adding from a project, the new account is a project account of that project.
 * onSaved(id) is called after saving.
 */
export function AccountSheet({ account = null, presetProjectId = null, onSaved, onClose }) {
  const { notify } = useApp();
  const [projects, setProjects] = useState(null);

  useEffect(() => {
    api('/projects').then(setProjects).catch(() => setProjects([]));
  }, []);

  const remove = async () => {
    if (!window.confirm(`Delete the bank account "${account.name}"? To keep it for records, switch it off instead (Active).`)) return;
    try {
      await api(`/bank-accounts/${account.id}`, { method: 'DELETE' });
      notify('Bank account deleted');
      onSaved(null);
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const initial = account
    ? {
        ...BLANK,
        ...account,
        project_id: account.project_id ? String(account.project_id) : '',
        account_number: account.account_number || '',
        ifsc: account.ifsc || '',
        branch: account.branch || '',
        bank_name: account.bank_name || '',
        opening_balance: account.opening_balance || '',
        opening_date: account.opening_date || '',
        notes: account.notes || '',
        active: !!account.active,
      }
    : presetProjectId
      ? { ...BLANK, owner: 'project', project_id: String(presetProjectId) }
      : BLANK;

  return (
    <Sheet title={account ? 'Edit bank account' : 'Add bank account'} onClose={onClose}>
      {!projects ? (
        <Loader />
      ) : (
        <EntityForm
          fields={fieldsFor(projects)}
          initial={initial}
          submitLabel={account ? 'Save bank account' : 'Add bank account'}
          onDelete={account ? remove : undefined}
          onSubmit={async (f) => {
            const body = { ...f, project_id: f.owner === 'project' ? f.project_id : '' };
            let id = account?.id;
            if (account) await api(`/bank-accounts/${account.id}`, { method: 'PUT', body });
            else id = (await api('/bank-accounts', { method: 'POST', body })).id;
            notify('Bank account saved');
            onSaved(id);
          }}
        />
      )}
    </Sheet>
  );
}

/**
 * Move money between two accounts, e.g. WayOne master → a project account (funding) or back.
 * A transfer is not income or expense, so it does not change company profit; it only moves the balances.
 */
export function TransferSheet({ accounts, presetFromId = '', presetToId = '', presetProjectId = '', onClose, onDone }) {
  const { notify } = useApp();
  const [projects, setProjects] = useState(null);

  useEffect(() => {
    api('/projects').then(setProjects).catch(() => setProjects([]));
  }, []);

  const label = (a) => `${a.name} · ${a.owner === 'project' ? a.project_name || 'project account' : 'WayOne master'}`;
  const options = accounts.map((a) => ({ id: String(a.id), label: label(a) }));
  const master = accounts.find((a) => a.owner === 'company');

  const fields = [
    { name: 'from_account_id', label: 'Money leaves from', type: 'select', required: true, half: true, options, help: 'This balance goes down' },
    { name: 'to_account_id', label: 'Money goes to', type: 'select', required: true, half: true, options, help: 'This balance goes up' },
    { name: 'amount', label: 'Amount (₹)', type: 'number', required: true, half: true },
    { name: 'date', label: 'Date', type: 'date', required: true, half: true },
    { name: 'project_id', label: 'For project', type: 'select', half: true, placeholder: 'No project', options: (projects || []).map((p) => ({ id: String(p.id), label: p.name })) },
    { name: 'description', label: 'Reason', placeholder: 'e.g. Monthly fund for site expenses' },
  ];

  return (
    <Sheet title="Move money between accounts" onClose={onClose}>
      {!projects ? (
        <Loader />
      ) : (
        <>
          <p className="small text-2" style={{ marginTop: 0 }}>
            Use this for funding a project account or moving money back. It is not counted as income or expense, so profit is not changed.
          </p>
          <EntityForm
            fields={fields}
            initial={{ from_account_id: presetFromId || (master ? String(master.id) : ''), to_account_id: presetToId ? String(presetToId) : '', amount: '', date: today(), project_id: presetProjectId ? String(presetProjectId) : '', description: '' }}
            submitLabel="Record transfer"
            onSubmit={async (f) => {
              if (f.from_account_id === f.to_account_id) throw new Error('The two accounts must be different');
              await api('/account-transfers', { method: 'POST', body: f });
              notify('Transfer recorded');
              onDone();
            }}
          />
        </>
      )}
    </Sheet>
  );
}

/** Bank accounts list with add / edit / delete (used in Settings) */
export default function BankAccounts() {
  const { money, notify } = useApp();
  const [items, setItems] = useState(null);
  const [editing, setEditing] = useState(null); // null | {} (new) | account
  const [moving, setMoving] = useState(false);

  const load = useCallback(() => api('/bank-accounts').then((d) => setItems(d.items)).catch((e) => notify(e.message, 'error')), [notify]);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <>
      {!items ? (
        <Loader />
      ) : items.length === 0 ? (
        <Empty icon={IconWallet} title="No bank accounts yet">Add WayOne's master accounts here. Project accounts can also be added from each project.</Empty>
      ) : (
        <div className="list">
          {items.map((a) => (
            <button key={a.id} className="li" onClick={() => setEditing(a)} style={{ textAlign: 'left' }}>
              <span className="ico sm"><IconWallet /></span>
              <div className="grow">
                <div className="li-t">
                  {a.name} {!a.active && <span className="badge">Inactive</span>}{' '}
                  <span className={`badge ${a.owner === 'project' ? '' : 'green'}`}>{a.owner === 'project' ? `Project: ${a.project_name || 'deleted'}` : 'WayOne master'}</span>
                </div>
                <div className="li-s">
                  {[a.bank_name, typeLabel(a.account_type), a.account_masked, a.ifsc, a.branch].filter(Boolean).join(' · ') || 'No bank details yet'}
                </div>
                <div className="li-s">
                  Balance <b>{money(a.balance)}</b> · opening {money(a.opening_balance)}
                  {a.opening_date ? ` on ${fmtDate(a.opening_date)}` : ''}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
      <div className="btn-row mt">
        <button className="btn green sm" onClick={() => setEditing({})}><IconPlus /> Add bank account</button>
        {items && items.filter((a) => a.active).length > 1 && (
          <button className="btn ghost sm" onClick={() => setMoving(true)}>Move money between accounts</button>
        )}
      </div>

      {items && <AccountStatement accounts={items} />}

      {moving && (
        <TransferSheet accounts={items.filter((a) => a.active)} onClose={() => setMoving(false)} onDone={() => {
          setMoving(false);
          load();
        }} />
      )}

      {editing && (
        <AccountSheet
          account={editing.id ? editing : null}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </>
  );
}
