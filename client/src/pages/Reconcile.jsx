import { useCallback, useEffect, useState } from 'react';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi } from '../components/TopBar';
import DataTable from '../components/DataTable';
import { IconScale, IconCheck, IconWallet, IconAlert } from '../components/Icons';
import { fmtDate, modeLabel, today, PAYMENT_MODES } from '../format';
import { useAccounts } from '../components/AccountSelect';

export default function Reconcile() {
  const { money, notify } = useApp();
  const [mode, setMode] = useState('bank');
  const [acct, setAcct] = useState(''); // a bank account id; when set it replaces the payment-mode view
  const accounts = useAccounts().filter((a) => a.active);
  const [to, setTo] = useState(today());
  const [stmt, setStmt] = useState('');
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () => api(`/reconcile${acct ? qs({ account: acct, to }) : qs({ mode, to })}`).then(setData).catch((e) => notify(e.message, 'error')),
    [mode, acct, to, notify]
  );
  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  const toggle = async (ids, cleared) => {
    setBusy(true);
    try {
      await api('/reconcile/toggle', { method: 'POST', body: { ids, cleared } });
      await load();
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const stmtNum = Number(stmt);
  const hasStmt = stmt !== '' && Number.isFinite(stmtNum);
  const diff = data && hasStmt ? Math.round((stmtNum - data.cleared_balance) * 100) / 100 : null;
  const reconciled = diff !== null && Math.abs(diff) < 0.01;
  const net = (t) => (t.type === 'income' ? t.amount : -t.amount);

  return (
    <>
      <TopBar title="Bank reconciliation" sub="Tick entries that appear on your statement" />
      <div className="card mb">
        <div className="card-b row wrap" style={{ gap: 14, alignItems: 'flex-end' }}>
          <div className="field" style={{ width: 200 }}>
            <label>Account</label>
            <select
              value={acct ? `a${acct}` : `m${mode}`}
              onChange={(e) => {
                const v = e.target.value;
                if (v.startsWith('a')) setAcct(v.slice(1));
                else (setAcct(''), setMode(v.slice(1)));
              }}
            >
              <optgroup label="Bank accounts">
                {accounts.map((a) => <option key={a.id} value={`a${a.id}`}>{a.name}{a.owner === 'project' && a.project_name ? ` · ${a.project_name}` : ''}</option>)}
              </optgroup>
              <optgroup label="By payment mode">
                {PAYMENT_MODES.map((m) => <option key={m.id} value={`m${m.id}`}>{m.label}</option>)}
              </optgroup>
            </select>
          </div>
          <div className="field" style={{ width: 180 }}>
            <label>Up to date</label>
            <input type="date" value={to} max={today()} onChange={(e) => setTo(e.target.value)} />
          </div>
          <div className="field" style={{ width: 220 }}>
            <label>Statement closing balance</label>
            <input type="number" step="0.01" value={stmt} onChange={(e) => setStmt(e.target.value)} placeholder="From your bank statement" />
          </div>
        </div>
      </div>

      {acct && <BankStatement accountId={acct} onChanged={load} />}

      {!data ? (
        <Loader />
      ) : (
        <>
          <div className="grid g2 g4-md">
            <Kpi label="Book balance" value={money(data.book_balance)} hint="In your records" icon={IconWallet} />
            <Kpi tone="green" label="Cleared balance" value={money(data.cleared_balance)} hint={`${data.items.length - data.uncleared_count} of ${data.items.length} ticked`} icon={IconCheck} />
            <Kpi label="Statement balance" value={hasStmt ? money(stmtNum) : '—'} hint="What you entered" icon={IconScale} />
            <Kpi tone={reconciled ? 'green' : 'dark'} label="Difference" value={diff === null ? '—' : money(diff)} hint={diff === null ? 'Enter statement balance' : reconciled ? 'Reconciled ✓' : 'Keep ticking entries'} icon={IconAlert} iconTone={diff !== null && !reconciled ? 'warn' : ''} />
          </div>

          <div className="card section">
            <div className="card-h" style={{ flexWrap: 'wrap' }}>
              <h3>{data.account ? data.account.name : modeLabel(mode)} entries</h3>
              <div className="row" style={{ gap: 8 }}>
                <button className="btn ghost sm" disabled={busy} onClick={() => toggle(data.items.filter((t) => !t.cleared).map((t) => t.id), true)}>Tick all</button>
                <button className="btn ghost sm" disabled={busy} onClick={() => toggle(data.items.filter((t) => t.cleared).map((t) => t.id), false)}>Untick all</button>
              </div>
            </div>
            <DataTable exportName={`${data.account ? data.account.name : modeLabel(mode)} reconciliation`}
              rows={data.items}
              onRowClick={(t) => toggle([t.id], !t.cleared)}
              empty={<Empty icon={IconScale}>No {data.account ? data.account.name : modeLabel(mode)} entries up to this date.</Empty>}
              columns={[
                { key: 'cleared', label: 'Cleared', align: 'c', width: 70, render: (t) => <span className={`switch ${t.cleared ? 'on' : ''}`} style={{ pointerEvents: 'none' }} />, exportValue: (t) => (t.cleared ? 'Yes' : 'No') },
                { key: 'date', label: 'Date', className: 'nowrap', render: (t) => fmtDate(t.date), exportValue: (t) => fmtDate(t.date) },
                {
                  key: 'details', label: 'Details',
                  render: (t) => (<><div className="t-main">{t.description || t.category_name || '—'}</div><div className="t-sub">{[t.party_name, t.invoice_number, t.purchase_number, t.reference].filter(Boolean).join(' · ')}</div></>),
                  exportValue: (t) => [t.description || t.category_name || '', t.party_name, t.invoice_number, t.purchase_number, t.reference].filter(Boolean).join(' · '),
                },
                { key: 'in', label: 'Money in', align: 'r', render: (t) => (t.type === 'income' ? money(t.amount) : ''), exportValue: (t) => (t.type === 'income' ? t.amount : '') },
                { key: 'out', label: 'Money out', align: 'r', render: (t) => (t.type === 'expense' ? money(t.amount) : ''), exportValue: (t) => (t.type === 'expense' ? t.amount : '') },
              ]}
              mobile={(t) => (
                <>
                  <span className={`switch ${t.cleared ? 'on' : ''}`} style={{ pointerEvents: 'none' }} />
                  <div className="grow"><div className="li-t ellipsis">{t.description || t.category_name || '—'}</div><div className="li-s">{fmtDate(t.date, true)}{t.party_name ? ` · ${t.party_name}` : ''}</div></div>
                  <div className={`li-amt ${t.type === 'income' ? 'in' : ''}`}>{t.type === 'income' ? '+' : '−'}{money(t.amount)}</div>
                </>
              )}
            />
            <div className="card-f xs muted">
              Loan and owner's-capital movements through this account ({money(data.auto_cleared)}) are treated as already cleared. Tick the income/expense entries that show on your bank statement until the difference is zero.
            </div>
          </div>
        </>
      )}
    </>
  );
}

/** Import the bank's statement (Excel or CSV). Lines are matched to this account's entries and those are ticked. */
function BankStatement({ accountId, onChanged }) {
  const { notify, money } = useApp();
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showLines, setShowLines] = useState(false);

  const load = useCallback(
    () => api(`/reconcile/statement${qs({ account: accountId })}`).then(setInfo).catch((e) => notify(e.message, 'error')),
    [accountId, notify]
  );
  useEffect(() => {
    setInfo(null);
    load();
  }, [load]);

  const upload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const data = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(',')[1] || '');
        r.onerror = reject;
        r.readAsDataURL(file);
      });
      const r = await api('/reconcile/statement/import', { method: 'POST', body: { account_id: accountId, filename: file.name, data } });
      notify(`Imported ${r.imported} lines · ${r.matched} matched and ticked`);
      await load();
      await onChanged();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card mb">
      <div className="card-h" style={{ flexWrap: 'wrap' }}>
        <h3>Bank statement</h3>
        <label className="btn green sm" style={{ cursor: busy ? 'wait' : 'pointer' }}>
          {busy ? 'Importing…' : 'Import statement'}
          <input type="file" accept=".csv,.xls,.xlsx" onChange={upload} disabled={busy} style={{ display: 'none' }} />
        </label>
      </div>
      <div className="card-b">
        {!info ? (
          <Loader />
        ) : info.lines.length === 0 ? (
          <div className="help">
            Download the account statement from net banking (Excel or CSV) and import it here. Each line is matched to an entry of this account with the same amount and direction, dated within 3 days, and that entry is ticked as cleared. Importing the same statement again does not duplicate anything.
          </div>
        ) : (
          <>
            <div className="row wrap" style={{ gap: 10 }}>
              <span className="badge green">{info.matched} matched and ticked</span>
              <span className="badge warn">{info.unmatched_statement} on statement, not in books</span>
              <span className="badge">{info.unmatched_books.length} in books, not on statement</span>
              <span className="xs muted">Statement {info.from ? fmtDate(info.from) : ''} to {info.to ? fmtDate(info.to) : ''}</span>
            </div>
            <button className="btn ghost sm" style={{ marginTop: 10 }} onClick={() => setShowLines(!showLines)}>
              {showLines ? 'Hide statement lines' : 'Show statement lines'}
            </button>
            {showLines && (
              <div className="list" style={{ marginTop: 10 }}>
                {info.lines.map((l) => (
                  <div key={l.id} className="li">
                    <div className="grow">
                      <div className="li-t ellipsis">{l.description || '—'}</div>
                      <div className="li-s">
                        {fmtDate(l.date, true)}{l.reference ? ` · ${l.reference}` : ''}
                        {' · '}
                        {l.matched_tx_id ? <span className="ok-text">matched to “{l.book_description || 'entry'}”</span> : <span className="warn-text">not in books: add it in Transactions</span>}
                      </div>
                    </div>
                    <div className={`li-amt ${l.direction === 'in' ? 'in' : ''}`}>{l.direction === 'in' ? '+' : '−'}{money(l.amount)}</div>
                  </div>
                ))}
              </div>
            )}
            {info.unmatched_books.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <div className="small" style={{ fontWeight: 600, marginBottom: 6 }}>In books but not on the statement (tick these in the list below if they clear later)</div>
                <div className="list">
                  {info.unmatched_books.map((t) => (
                    <div key={t.id} className="li">
                      <div className="grow">
                        <div className="li-t ellipsis">{t.description || '—'}</div>
                        <div className="li-s">{fmtDate(t.date, true)}</div>
                      </div>
                      <div className={`li-amt ${t.type === 'income' ? 'in' : ''}`}>{t.type === 'income' ? '+' : '−'}{money(t.amount)}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
