import { useEffect, useState } from 'react';
import { api } from '../api';
import { useApp } from '../AppContext';
import Sheet from './Sheet';
import EntityForm from './EntityForm';
import { IconEdit } from './Icons';

/** Suggested prefix from the project name, e.g. "Lwin Academy" → "LA" (the user can change it before the first invoice) */
const suggestPrefix = (name = '') =>
  name
    .split(/\s+/)
    .map((w) => w[0] || '')
    .join('')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(0, 6);

/**
 * Invoice setup for one project: its own title, logo, details, numbering prefix and payment account.
 * Project invoices number separately from WayOne's INV series, and print the project's own header.
 */
export default function ProjectInvoiceSetup({ project, onChanged }) {
  const { notify } = useApp();
  const [editing, setEditing] = useState(false);
  const [accounts, setAccounts] = useState(null);
  const included = project.include_in_company !== 0;

  useEffect(() => {
    if (!editing) return;
    api('/bank-accounts/picker')
      .then((d) => setAccounts(d.items.filter((a) => a.active)))
      .catch(() => setAccounts([]));
  }, [editing]);

  const locked = !!project.invoice_prefix && project.invoice_count > 0;

  return (
    <div className="card section">
      <div className="card-h">
        <h3>Invoice setup</h3>
        <button className="btn sm ghost" onClick={() => setEditing(true)}><IconEdit /> Edit</button>
      </div>
      <div className="card-b">
        <div className="row" style={{ gap: 14, alignItems: 'center' }}>
          {project.invoice_logo ? (
            <img src={project.invoice_logo} alt="" style={{ width: 56, height: 56, objectFit: 'contain', border: '1px solid var(--border)', borderRadius: 8 }} />
          ) : (
            <div className="muted small" style={{ width: 56 }}>No logo</div>
          )}
          <div className="grow">
            <div className="bold">{project.invoice_title || project.name}</div>
            <div className="small muted">
              {project.invoice_prefix ? `Numbers: ${project.invoice_prefix}-0001, ${project.invoice_prefix}-0002 …` : 'No invoice prefix yet'}
            </div>
          </div>
        </div>
        <div className="kv-row mt"><span className="k">Printed as</span><span className="v">{included ? 'Project header · Powered by WayOne Technologies' : 'Project header only (separate from WayOne)'}</span></div>
        <div className="kv-row"><span className="k">Payment account</span><span className="v">{project.pay_account_name || 'Not set'}</span></div>
        <div className="kv-row"><span className="k">Invoices issued</span><span className="v">{project.invoice_count || 0}</span></div>
        <p className="xs muted" style={{ marginBottom: 0 }}>
          {included
            ? 'This project is included in WayOne Technologies accounts: its income and expenses show under WayOne.'
            : 'This project is kept separate from WayOne accounts. Its invoices and entries stay in its own books.'}
        </p>
      </div>

      {editing && (
        <Sheet title="Invoice setup" onClose={() => setEditing(false)}>
          {!accounts ? null : (
            <EntityForm
              fields={[
                { name: 'invoice_logo', label: 'Logo', type: 'photo', help: 'Printed at the top of this project\'s invoices' },
                { name: 'invoice_title', label: 'Title on invoice', placeholder: project.name, help: 'Printed large at the top. Leave empty to use the project name' },
                { name: 'invoice_prefix', label: 'Invoice number prefix', half: true, placeholder: 'e.g. LWIN', help: locked ? 'Locked: invoices already use it' : 'Numbers look like LWIN-0001. Set it before the first invoice' },
                { name: 'invoice_gstin', label: 'GSTIN', half: true },
                { name: 'invoice_address', label: 'Address on invoice', type: 'textarea' },
                {
                  name: 'invoice_bank_account_id',
                  label: 'Payment account (shown on invoice)',
                  type: 'select',
                  placeholder: 'Not shown',
                  options: accounts.map((a) => ({ id: String(a.id), label: `${a.name}${a.account_masked ? ` · ${a.account_masked}` : ''}` })),
                },
                { name: 'invoice_terms', label: 'Terms & conditions', type: 'textarea' },
              ]}
              initial={{
                invoice_logo: project.invoice_logo || '',
                invoice_title: project.invoice_title || '',
                invoice_prefix: project.invoice_prefix || suggestPrefix(project.name),
                invoice_gstin: project.invoice_gstin || '',
                invoice_address: project.invoice_address || '',
                invoice_bank_account_id: project.invoice_bank_account_id ? String(project.invoice_bank_account_id) : '',
                invoice_terms: project.invoice_terms || '',
              }}
              submitLabel="Save invoice setup"
              onSubmit={async (f) => {
                await api(`/projects/${project.id}/invoice`, { method: 'PUT', body: f });
                notify('Invoice setup saved');
                setEditing(false);
                onChanged();
              }}
            />
          )}
        </Sheet>
      )}
    </div>
  );
}
