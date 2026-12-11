import { useEffect, useState } from 'react';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import { Loader, Empty } from './TopBar';
import DataTable from './DataTable';
import { IconWallet, IconAlert } from './Icons';
import { fmtDate, today, modeLabel } from '../format';

const SOURCE_LABEL = {
  transaction: 'Entry',
  transfer: 'Transfer',
  capital: 'Owner capital',
  loan: 'Loan',
  loan_payment: 'Loan repayment',
  shareholder: 'Shareholder',
  liability: 'Dues / advance',
  liability_payment: 'Dues paid',
  asset: 'Asset bought',
};

// financial year starts on 1 April
function fyStart(iso) {
  const [y, m] = iso.split('-').map(Number);
  return `${m >= 4 ? y : y - 1}-04-01`;
}

/** Statement of one bank account: every movement with a running balance. Also flags entries not linked to any account. */
export default function AccountStatement({ accounts = [] }) {
  const { money, notify } = useApp();
  const [id, setId] = useState('');
  const [from, setFrom] = useState(() => fyStart(today()));
  const [to, setTo] = useState(today());
  const [data, setData] = useState(null);
  const [unlinked, setUnlinked] = useState(null);

  useEffect(() => {
    api('/bank-accounts/unlinked')
      .then(setUnlinked)
      .catch(() => setUnlinked(null));
  }, []);

  useEffect(() => {
    if (!id) return;
    api(`/bank-accounts/${id}/statement${qs({ from, to })}`)
      .then(setData)
      .catch((e) => notify(e.message, 'error'));
  }, [id, from, to, notify]);

  const selected = accounts.find((a) => String(a.id) === String(id));

  return (
    <div className="card section">
      <div className="card-h" style={{ flexWrap: 'wrap' }}>
        <div>
          <h3>Account statement</h3>
          <div className="xs muted">Every money movement through one account, with the running balance</div>
        </div>
      </div>
      <div className="card-b">
        {unlinked && unlinked.count > 0 && (
          <div className="error" style={{ marginBottom: 12 }}>
            <b>{unlinked.count}</b> bank, UPI, cheque or card {unlinked.count === 1 ? 'entry is' : 'entries are'} not linked to an account, so account balances leave {unlinked.count === 1 ? 'it' : 'them'} out.
            Edit each entry and choose the account it went through.
            {unlinked.items.length > 0 && (
              <div className="xs" style={{ marginTop: 6 }}>
                {unlinked.items.slice(0, 8).map((r) => (
                  <div key={`${r.src}-${r.ref_id}`}>
                    {fmtDate(r.date)} · {SOURCE_LABEL[r.src] || r.src} · {modeLabel(r.mode)} · {money(r.in_amt - r.out_amt)} {r.description ? `· ${r.description}` : ''}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="row wrap" style={{ gap: 12, alignItems: 'flex-end' }}>
          <div className="field" style={{ minWidth: 240, flex: 1 }}>
            <label>Account</label>
            <select value={id} onChange={(e) => setId(e.target.value)}>
              <option value="">Choose an account</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.owner === 'project' && a.project_name ? ` · ${a.project_name}` : ''}
                </option>
              ))}
            </select>
          </div>
          <div className="field" style={{ width: 170 }}>
            <label>From</label>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="field" style={{ width: 170 }}>
            <label>To</label>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>

        {!id ? (
          <Empty icon={IconWallet}>Choose an account to see its statement.</Empty>
        ) : !data ? (
          <Loader />
        ) : (
          <>
            <div className="grid g2 g4-md section" style={{ gap: 10 }}>
              <div className="kv-row"><span className="k">Opening</span><span className="v">{money(data.opening)}</span></div>
              <div className="kv-row"><span className="k">Money in</span><span className="v">{money(data.total_in)}</span></div>
              <div className="kv-row"><span className="k">Money out</span><span className="v">{money(data.total_out)}</span></div>
              <div className="kv-row"><span className="k">Closing</span><span className="v"><b>{money(data.closing)}</b></span></div>
            </div>
            <DataTable
              exportName={`Statement ${selected ? selected.name : ''}`}
              rows={data.items}
              rowKey="key"
              empty={<Empty icon={IconAlert}>No movements in this period.</Empty>}
              columns={[
                { key: 'date', label: 'Date', className: 'nowrap', render: (r) => fmtDate(r.date), exportValue: (r) => fmtDate(r.date) },
                {
                  key: 'details',
                  label: 'Details',
                  render: (r) => (
                    <>
                      <div className="t-main">{r.description || SOURCE_LABEL[r.src] || r.src}</div>
                      <div className="t-sub">{[SOURCE_LABEL[r.src], r.party_name, modeLabel(r.mode)].filter(Boolean).join(' · ')}</div>
                    </>
                  ),
                  exportValue: (r) => r.description || SOURCE_LABEL[r.src] || r.src,
                },
                { key: 'in', label: 'In', align: 'r', render: (r) => (r.in_amt ? money(r.in_amt) : ''), exportValue: (r) => r.in_amt || '' },
                { key: 'out', label: 'Out', align: 'r', render: (r) => (r.out_amt ? money(r.out_amt) : ''), exportValue: (r) => r.out_amt || '' },
                { key: 'balance', label: 'Balance', align: 'r', render: (r) => money(r.balance), exportValue: (r) => r.balance },
              ]}
            />
          </>
        )}
      </div>
    </div>
  );
}
