import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import AccountSelect from '../components/AccountSelect';
import { useApp } from '../AppContext';
import TopBar from '../components/TopBar';
import { IconDownload, IconCheck, IconAlert, IconList } from '../components/Icons';
import { PAYMENT_MODES } from '../format';

const FIELD_LABEL = {
  date: 'Date *',
  type: 'Type (income / expense)',
  amount: 'Amount (one column, sign decides)',
  money_in: 'Money in / Credit column',
  money_out: 'Money out / Debit column',
  category: 'Category',
  project: 'Project',
  party: 'Party / person',
  payment_mode: 'Payment mode',
  reference: 'Reference / bill no.',
  description: 'Description',
};

const TEMPLATE = [
  ['Date', 'Type', 'Amount', 'Category', 'Project', 'Party', 'Payment Mode', 'Reference', 'Description'],
  ['06/12/2026', 'income', '75000', 'Project Payment', 'Office Tower Electricals', 'Al Noor Group', 'bank', 'UTR123', 'Advance for phase 2'],
  ['07/12/2026', 'expense', '4800', 'Fuel & Transport', '', 'Fuel Station', 'cash', '', 'Diesel for site vehicle'],
];

function downloadTemplate() {
  const csv = TEMPLATE.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'transactions-template.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export default function ImportTransactions() {
  const { notify, money } = useApp();
  const nav = useNavigate();
  const [file, setFile] = useState(null); // { name, b64 }
  const [prev, setPrev] = useState(null);
  const [map, setMap] = useState({});
  const [opts, setOpts] = useState({ default_payment_mode: 'bank', default_project_id: '', default_bank_account_id: '', skip_duplicates: true, create_missing: true });
  const [projects, setProjects] = useState([]);
  const [check, setCheck] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api('/projects').then(setProjects).catch(() => {});
  }, []);

  const pick = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) return notify('File is larger than 8 MB', 'error');
    const b64 = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1]);
      r.onerror = reject;
      r.readAsDataURL(f);
    });
    setFile({ name: f.name, b64 });
    setResult(null);
    setCheck(null);
    try {
      const p = await api('/transactions/import/preview', { method: 'POST', body: { filename: f.name, data: b64 } });
      setPrev(p);
      setMap(p.guess);
    } catch (err) {
      notify(err.message, 'error');
      setPrev(null);
    }
  };

  const body = () => ({ data: file.b64, filename: file.name, mapping: map, ...opts, default_project_id: opts.default_project_id || null, default_bank_account_id: opts.default_bank_account_id || null });

  const dryRun = async () => {
    setBusy(true);
    try {
      setCheck(await api('/transactions/import', { method: 'POST', body: { ...body(), dry_run: true } }));
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const run = async () => {
    if (!window.confirm(`Import ${prev.total} rows into your transactions?`)) return;
    setBusy(true);
    try {
      const r = await api('/transactions/import', { method: 'POST', body: body() });
      setResult(r);
      notify(`Imported ${r.inserted} entries`);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const setCol = (field, v) => setMap((m) => ({ ...m, [field]: v === '' ? null : Number(v) }));
  const canImport = prev && (map.date != null) && (map.amount != null || map.money_in != null || map.money_out != null);

  return (
    <>
      <TopBar
        title="Import transactions"
        sub="Bring entries in from an Excel (.xlsx) or CSV file"
        crumbs={[['Transactions', '/transactions'], ['Import']]}
        back
        backTo="/transactions"
        action={<button className="btn ghost" onClick={downloadTemplate}><IconDownload /><span className="only-desktop">Template</span></button>}
      />

      <div className="card mb">
        <div className="card-b row wrap" style={{ gap: 14, alignItems: 'center' }}>
          <div className="grow">
            <div className="bold">1. Choose your file</div>
            <div className="small muted">Works with bank statements and your own sheets. Dates like 06/12/2026 are read as day-first. Up to 5000 rows.</div>
          </div>
          <label className="btn green" style={{ cursor: 'pointer' }}>
            {file ? 'Choose another file' : 'Choose Excel / CSV file'}
            <input type="file" accept=".xlsx,.xls,.csv" onChange={pick} style={{ display: 'none' }} />
          </label>
        </div>
        {file && <div className="card-f small">Selected: <b>{file.name}</b>{prev && <> · sheet “{prev.sheet}” · {prev.total} data rows</>}</div>}
      </div>

      {prev && (
        <>
          <div className="card mb">
            <div className="card-h"><h3>2. Match your columns</h3><span className="sub">Guessed automatically — change any that are wrong</span></div>
            <div className="card-b">
              <div className="frow-3" style={{ gap: 12 }}>
                {Object.keys(FIELD_LABEL).map((f) => (
                  <div className="field" key={f}>
                    <label>{FIELD_LABEL[f]}</label>
                    <select value={map[f] ?? ''} onChange={(e) => setCol(f, e.target.value)}>
                      <option value="">— not in my file —</option>
                      {prev.headers.map((h, i) => <option key={i} value={i}>{h}</option>)}
                    </select>
                  </div>
                ))}
              </div>
              <div className="xs muted mt-s">Use either one <b>Amount</b> column (negatives = expense), or separate <b>Money in</b> and <b>Money out</b> columns.</div>
            </div>
          </div>

          <div className="card mb">
            <div className="card-h"><h3>3. Defaults & options</h3></div>
            <div className="card-b">
              <div className="frow-3" style={{ gap: 12 }}>
                <div className="field">
                  <label>Payment mode when not in file</label>
                  <select value={opts.default_payment_mode} onChange={(e) => setOpts({ ...opts, default_payment_mode: e.target.value })}>
                    {PAYMENT_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label>Project for all rows (optional)</label>
                  <select value={opts.default_project_id} onChange={(e) => setOpts({ ...opts, default_project_id: e.target.value })}>
                    <option value="">General (company)</option>
                    {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
              </div>
              <AccountSelect mode={opts.default_payment_mode} value={opts.default_bank_account_id} projectId={opts.default_project_id || null} onChange={(id) => setOpts({ ...opts, default_bank_account_id: id })} label="Bank account for bank / UPI / cheque / card rows" help="Rows in those modes are posted to this account. Rows left without one appear in the unlinked warning on Bank accounts." />
              <div className="row wrap" style={{ gap: 20, marginTop: 10 }}>
                <label className="check"><input type="checkbox" checked={opts.skip_duplicates} onChange={(e) => setOpts({ ...opts, skip_duplicates: e.target.checked })} /> Skip rows already in the books (same date, amount, type, description)</label>
                <label className="check"><input type="checkbox" checked={opts.create_missing} onChange={(e) => setOpts({ ...opts, create_missing: e.target.checked })} /> Create new categories and parties that aren't there yet</label>
              </div>
            </div>
          </div>

          <div className="card mb">
            <div className="card-h"><h3>Preview (first rows of your file)</h3></div>
            <div className="table-wrap">
              <table className="table">
                <thead><tr>{prev.headers.map((h, i) => <th key={i} style={{ color: Object.values(map).includes(i) ? 'var(--green-strong)' : undefined }}>{h}</th>)}</tr></thead>
                <tbody>
                  {prev.sample.map((r, i) => (
                    <tr key={i}>{prev.headers.map((_, j) => <td key={j} className="small">{String(r[j] ?? '')}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="card-f small muted">Green column headings are the ones being used.</div>
          </div>

          <div className="btn-row desk-right mb">
            <button className="btn ghost" disabled={!canImport || busy} onClick={dryRun}>Check rows first</button>
            <button className="btn green" disabled={!canImport || busy} onClick={run}>{busy ? 'Working…' : `Import ${prev.total} rows`}</button>
          </div>

          {check && (
            <div className="card mb">
              <div className="card-h"><h3>Check result</h3></div>
              <div className="card-b">
                <div className="row" style={{ gap: 8 }}><IconCheck /> <b>{check.valid}</b> rows look good</div>
                {check.errors.length > 0 && (
                  <>
                    <div className="row mt-s" style={{ gap: 8 }}><IconAlert /> <b>{check.errors.length}</b> rows will be skipped:</div>
                    <ul className="small text-2">{check.errors.slice(0, 15).map((e) => <li key={e.row}>Row {e.row}: {e.message}</li>)}</ul>
                  </>
                )}
              </div>
            </div>
          )}

          {result && (
            <div className="card mb" style={{ borderColor: 'var(--green)' }}>
              <div className="card-h"><h3>Import finished</h3></div>
              <div className="card-b">
                <div className="grid g3" style={{ gap: 10 }}>
                  <div className="kpi"><div className="k-label">Imported</div><div className="k-value in">{result.inserted}</div></div>
                  <div className="kpi"><div className="k-label">Already in books</div><div className="k-value">{result.skipped}</div></div>
                  <div className="kpi"><div className="k-label">Not imported</div><div className="k-value">{result.failed}</div></div>
                </div>
                {result.created && (result.created.categories || result.created.parties) ? (
                  <div className="small muted mt-s">Created {result.created.categories} new categories and {result.created.parties} new parties.</div>
                ) : null}
                {result.errors.length > 0 && <ul className="small text-2 mt-s">{result.errors.slice(0, 20).map((e) => <li key={e.row}>Row {e.row}: {e.message}</li>)}</ul>}
                <div className="btn-row mt"><button className="btn" onClick={() => nav('/transactions')}><IconList /> View transactions</button></div>
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
}
