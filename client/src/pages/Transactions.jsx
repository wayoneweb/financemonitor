import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs, download } from '../api';
import { useApp } from '../AppContext';
import { useIsDesktop } from '../hooks';
import TopBar, { Loader, Empty } from '../components/TopBar';
import Sheet from '../components/Sheet';
import TxItem from '../components/TxItem';
import CategoryIcon from '../components/CategoryIcon';
import { Pager } from '../components/DataTable';
import { exportExcel, exportPdf } from '../exportTable';
import { IconSearch, IconFilter, IconDownload, IconList, IconX, IconPlus, IconPrinter, IconChevronDown } from '../components/Icons';
import { fmtDate, fmtDay, modeLabel, PAYMENT_MODES, currentFyStart, fyRange, fyLabel, fyOfDate } from '../format';

const EXPORT_COLS = [
  { key: 'date', label: 'Date', exportValue: (t) => fmtDate(t.date) },
  { key: 'description', label: 'Description', exportValue: (t) => t.description || t.category_name || '' },
  { key: 'reference', label: 'Reference', exportValue: (t) => [t.invoice_number, t.job_card_number, t.reference].filter(Boolean).join(' · ') },
  { key: 'category', label: 'Category', exportValue: (t) => t.category_name || '' },
  { key: 'project', label: 'Project', exportValue: (t) => t.project_name || 'General' },
  { key: 'party', label: 'Party', exportValue: (t) => t.party_name || '' },
  { key: 'mode', label: 'Mode', exportValue: (t) => modeLabel(t.payment_mode) },
  { key: 'in', label: 'Money in', exportValue: (t) => (t.type === 'income' ? t.amount : '') },
  { key: 'out', label: 'Money out', exportValue: (t) => (t.type === 'expense' ? t.amount : '') },
];

// all = "All years" was chosen (turns off the default financial-year range)
const FILTER_KEYS = ['type', 'project_id', 'project_ids', 'category_id', 'party_id', 'payment_mode', 'from', 'to', 'q', 'scope', 'all'];

/** Readable name of the date range, used in export titles */
const rangeName = (f) => {
  if (!f.from && !f.to) return 'All years';
  const r = f.from ? fyOfDate(f.from) : null;
  if (r !== null && f.from === fyRange(r).from && f.to === fyRange(r).to) return fyLabel(r);
  return `${f.from || 'start'} to ${f.to || 'today'}`;
};

/** Financial-year bar: opens on the current year, ‹ › steps back, or switch to all years */
function FyBar({ filters, update }) {
  const cur = currentFyStart();
  if (!filters.from && !filters.to) {
    return (
      <div className="row mb" style={{ gap: 8, flexWrap: 'wrap' }}>
        <b>All years</b>
        <button className="btn ghost sm" onClick={() => update({ from: fyRange(cur).from, to: fyRange(cur).to, all: '' })}>Back to current year</button>
      </div>
    );
  }
  const start = fyOfDate(filters.from || `${cur}-04-01`);
  const r = fyRange(start);
  const isFy = filters.from === r.from && filters.to === r.to;
  const go = (y) => update({ from: fyRange(y).from, to: fyRange(y).to, all: '' });
  return (
    <div className="row mb" style={{ gap: 8, flexWrap: 'wrap' }}>
      {isFy ? (
        <>
          <button className="btn ghost sm" onClick={() => go(start - 1)} aria-label="Previous financial year">‹ Previous</button>
          <b>{fyLabel(start)}</b>
          <span className="xs muted">{fmtDate(r.from)} – {fmtDate(r.to)}</span>
          <button className="btn ghost sm" onClick={() => go(start + 1)} disabled={start >= cur} aria-label="Next financial year">Next ›</button>
        </>
      ) : (
        <b>{fmtDate(filters.from)} – {fmtDate(filters.to)}</b>
      )}
      {!(isFy && start === cur) && <button className="btn ghost sm" onClick={() => go(cur)}>Current year</button>}
      <button className="link" onClick={() => update({ from: '', to: '', all: '1' })}>All years</button>
    </div>
  );
}
const EXTRA = ['project_ids', 'project_id', 'category_id', 'party_id', 'payment_mode', 'from', 'to', 'scope'];
const SCOPES = [['', 'All books'], ['company', 'Company books'], ['separate', 'Separate projects']];
const PAGE = 50;

export default function Transactions() {
  const { money, notify } = useApp();
  const desktop = useIsDesktop();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => {
    const f = Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) || '']));
    // open on the current financial year, unless a range, a search or "All years" was chosen
    if (!params.get('from') && !params.get('to') && !params.get('all') && !params.get('q')) {
      const r = fyRange(currentFyStart());
      f.from = r.from;
      f.to = r.to;
    }
    return f;
  }, [params]);
  const [search, setSearch] = useState(filters.q);
  const [items, setItems] = useState([]);
  const [totals, setTotals] = useState(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [lookups, setLookups] = useState({ projects: [], categories: [], parties: [] });

  useEffect(() => {
    Promise.all([api('/projects'), api('/categories'), api('/parties')])
      .then(([projects, categories, parties]) => setLookups({ projects, categories, parties }))
      .catch(() => {});
  }, []);

  const key = JSON.stringify(filters);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    api(`/transactions${qs({ ...filters, limit: PAGE, offset: (page - 1) * PAGE })}`)
      .then((d) => {
        if (!alive) return;
        setItems(d.items);
        setTotals(d.totals);
      })
      .catch((e) => notify(e.message, 'error'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, page]);

  // keep the search box in sync when the URL changes (e.g. top-bar search)
  useEffect(() => setSearch(filters.q), [filters.q]);

  useEffect(() => {
    const t = setTimeout(() => {
      if (search !== filters.q) update({ q: search });
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  function update(patch) {
    const next = { ...filters, ...patch };
    setParams(Object.fromEntries(Object.entries(next).filter(([, v]) => v)), { replace: true });
    setPage(1);
  }

  const pages = Math.max(1, Math.ceil((totals?.count || 0) / PAGE));
  useEffect(() => {
    if (totals && page > pages) setPage(pages); // list got shorter (e.g. after a delete)
  }, [totals, page, pages]);

  // every row matching the filters (the server returns at most 500 per request)
  const fetchAllRows = async () => {
    // 2000 rows per request, no totals: a typical export is one or two requests
    const CHUNK = 2000;
    const out = [];
    for (;;) {
      const d = await api(`/transactions${qs({ ...filters, limit: CHUNK, offset: out.length, totals: 0 })}`);
      out.push(...d.items);
      if (d.items.length < CHUNK) break;
    }
    return out;
  };

  const runExport = async (kind) => {
    setExporting(true);
    try {
      const rows = await fetchAllRows();
      if (!rows.length) return notify('Nothing to export', 'error');
      const title = `Transactions ${rangeName(filters)}`;
      if (kind === 'xlsx') await exportExcel(title, EXPORT_COLS, rows);
      else exportPdf(title, EXPORT_COLS, rows);
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setExporting(false);
    }
  };

  const groups = useMemo(() => {
    const out = [];
    for (const t of items) {
      let g = out[out.length - 1];
      if (!g || g.date !== t.date) out.push((g = { date: t.date, items: [], net: 0 }));
      g.items.push(t);
      g.net += t.type === 'income' ? t.amount : -t.amount;
    }
    return out;
  }, [items]);

  const name = (list, id) => list.find((x) => String(x.id) === String(id))?.name;
  // the financial-year bar already shows the dates, so no separate From/To chips
  const activeChips = EXTRA.filter((k) => filters[k] && k !== 'from' && k !== 'to').map((k) => {
    let label = filters[k];
    if (k === 'project_id') label = filters[k] === 'none' ? 'No project' : name(lookups.projects, filters[k]) || 'Project';
    if (k === 'project_ids') label = projectSummary(filters[k], lookups.projects);
    if (k === 'category_id') label = name(lookups.categories, filters[k]) || 'Category';
    if (k === 'party_id') label = name(lookups.parties, filters[k]) || 'Party';
    if (k === 'payment_mode') label = modeLabel(filters[k]);
    if (k === 'from') label = `From ${fmtDate(filters[k])}`;
    if (k === 'to') label = `To ${fmtDate(filters[k])}`;
    if (k === 'scope') label = SCOPES.find((s) => s[0] === filters[k])?.[1];
    return { k, label };
  });
  const clearAll = Object.fromEntries(EXTRA.map((k) => [k, '']));
  const cats = lookups.categories.filter((c) => !filters.type || c.kind === filters.type);

  const exportCsv = () => download(`/transactions/export.csv${qs(filters)}`, 'transactions.csv').catch((e) => notify(e.message, 'error'));

  const exportButtons = (
    <div className="export-bar">
      <button className="btn sm ghost" onClick={() => runExport('xlsx')} disabled={exporting || !totals?.count}><IconDownload /> {exporting ? 'Exporting…' : 'Excel'}</button>
      <button className="btn sm ghost" onClick={() => runExport('pdf')} disabled={exporting || !totals?.count}><IconPrinter /> PDF</button>
    </div>
  );

  const typeSeg = (
    <div className={`seg ${desktop ? '' : 'full'}`}>
      <button className={!filters.type ? 'on' : ''} onClick={() => update({ type: '', category_id: '' })}>All</button>
      <button className={filters.type === 'income' ? 'on g' : ''} onClick={() => update({ type: 'income', category_id: '' })}>Income</button>
      <button className={filters.type === 'expense' ? 'on k' : ''} onClick={() => update({ type: 'expense', category_id: '' })}>Expense</button>
    </div>
  );

  const summary = totals && (
    <div className="grid g3">
      <div className="kpi" style={{ padding: 12 }}><div className="k-label">Money in</div><div className="bold num in" style={{ fontSize: 16, marginTop: 4 }}>{money(totals.income)}</div></div>
      <div className="kpi" style={{ padding: 12 }}><div className="k-label">Money out</div><div className="bold num" style={{ fontSize: 16, marginTop: 4 }}>{money(totals.expense)}</div></div>
      <div className="kpi" style={{ padding: 12 }}><div className="k-label">Net</div><div className={`bold num ${totals.income - totals.expense >= 0 ? 'in' : 'danger'}`} style={{ fontSize: 16, marginTop: 4 }}>{money(totals.income - totals.expense)}</div></div>
    </div>
  );

  /* ------------------------------ desktop ------------------------------ */
  if (desktop)
    return (
      <>
        <TopBar
          title="Transactions"
          sub="All income and expense entries"
          action={
            <>
              <button className="btn ghost" onClick={() => nav('/transactions/import')}><IconDownload style={{ transform: 'rotate(180deg)' }} /> Import Excel</button>
              <button className="btn ghost" onClick={exportCsv}><IconDownload /> Export CSV</button>
              <button className="btn green" onClick={() => nav('/transactions/new?type=income')}><IconPlus /> Income</button>
              <button className="btn" onClick={() => nav('/transactions/new?type=expense')}><IconPlus /> Expense</button>
            </>
          }
        />
        <FyBar filters={filters} update={update} />
        {summary}
        <div className="card section">
          <div className="card-h">
            <div className="row" style={{ gap: 12, flex: 1 }}>
              {typeSeg}
              <div className="search field" style={{ maxWidth: 360 }}>
                <IconSearch />
                <input className="input" style={{ minHeight: 38, height: 38 }} placeholder="Search description, party, project, reference…" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
            </div>
            <div className="row" style={{ gap: 10 }}>
              {exportButtons}
              <span className="sub">{totals ? `${totals.count} entries` : ''}</span>
            </div>
          </div>
          <div className="filters" style={{ gridTemplateColumns: 'repeat(7, minmax(0, 1fr))' }}>
            <div className="field">
              <label>Projects &amp; WayOne accounts</label>
              <ProjectPicker
                projects={lookups.projects}
                value={filters.project_ids || filters.project_id}
                onChange={(v) => update({ project_ids: v, project_id: '' })}
              />
            </div>
            <div className="field">
              <label>Category</label>
              <select value={filters.category_id} onChange={(e) => update({ category_id: e.target.value })}>
                <option value="">All categories</option>
                {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Party</label>
              <select value={filters.party_id} onChange={(e) => update({ party_id: e.target.value })}>
                <option value="">Everyone</option>
                {lookups.parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Payment mode</label>
              <select value={filters.payment_mode} onChange={(e) => update({ payment_mode: e.target.value })}>
                <option value="">Any</option>
                {PAYMENT_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </div>
            <div className="field">
              <label>From</label>
              <input type="date" value={filters.from} onChange={(e) => update({ from: e.target.value })} />
            </div>
            <div className="field">
              <label>To</label>
              <input type="date" value={filters.to} onChange={(e) => update({ to: e.target.value })} />
            </div>
          </div>
          {activeChips.length > 0 && (
            <div className="row" style={{ padding: '10px 16px', borderBottom: '1px solid var(--border)', flexWrap: 'wrap', gap: 6 }}>
              {activeChips.map((c) => (
                <button key={c.k} className="chip on" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => update({ [c.k]: '' })}>
                  {c.label} <IconX width={13} height={13} />
                </button>
              ))}
              <button className="link" style={{ marginLeft: 6 }} onClick={() => update(clearAll)}>Clear all</button>
            </div>
          )}

          {loading && !items.length ? (
            <Loader />
          ) : items.length === 0 ? (
            <Empty icon={IconList} title="No transactions found">Try a different search or clear filters.</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th style={{ width: 110 }}>Date</th>
                    <th>Description</th>
                    <th>Category</th>
                    <th>Project</th>
                    <th>Party</th>
                    <th>Mode</th>
                    <th className="r">Money in</th>
                    <th className="r">Money out</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((t) => (
                    <tr key={t.id} className="click" onClick={() => nav(`/transactions/${t.id}`)}>
                      <td className="nowrap">{fmtDate(t.date)}</td>
                      <td>
                        <div className="cell">
                          <CategoryIcon name={t.category_name} type={t.type} size="sm" />
                          <div style={{ minWidth: 0 }}>
                            <div className="t-main ellipsis" style={{ maxWidth: 300 }}>{t.description || t.category_name || '—'}</div>
                            {(t.reference || t.invoice_number || t.job_card_number) && <div className="t-sub">{[t.invoice_number, t.job_card_number, t.reference && `Ref: ${t.reference}`].filter(Boolean).join(' · ')}</div>}
                          </div>
                        </div>
                      </td>
                      <td>{t.category_name || <span className="muted">—</span>}</td>
                      <td>{t.project_name || <span className="muted">General</span>}{!t.in_company && <div><span className="badge warn" style={{ fontSize: 10.5 }}>Separate</span></div>}</td>
                      <td>{t.party_name || <span className="muted">—</span>}</td>
                      <td><span className="badge plain">{modeLabel(t.payment_mode)}</span></td>
                      <td className="r in bold">{t.type === 'income' ? money(t.amount) : ''}</td>
                      <td className="r bold">{t.type === 'expense' ? money(t.amount) : ''}</td>
                    </tr>
                  ))}
                </tbody>
                {totals && (
                  <tfoot>
                    <tr>
                      <td colSpan={6}>Total ({totals.count} entries)</td>
                      <td className="r in">{money(totals.income)}</td>
                      <td className="r">{money(totals.expense)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
          {totals && items.length > 0 && (
            <div className="card-f">
              <Pager page={page} pages={pages} total={totals.count} pageSize={PAGE} onPage={setPage} />
            </div>
          )}
        </div>
      </>
    );

  /* ------------------------------ mobile ------------------------------ */
  return (
    <>
      <TopBar
        title="Transactions"
        sub={totals ? `${totals.count} entries` : ' '}
        action={<button className="icon-btn" onClick={exportCsv} aria-label="Export CSV"><IconDownload /></button>}
      />
      <div className="row mb">
        <div className="search field">
          <IconSearch />
          <input className="input" placeholder="Search entries" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <button className="icon-btn" style={{ width: 44, height: 44, background: activeChips.length ? 'var(--text)' : undefined, color: activeChips.length ? 'var(--surface)' : undefined }} onClick={() => setShowFilters(true)} aria-label="Filters">
          <IconFilter />
        </button>
      </div>
      <div className="mb">{typeSeg}</div>
      {activeChips.length > 0 && (
        <div className="chips mb">
          {activeChips.map((c) => (
            <button key={c.k} className="chip on" onClick={() => update({ [c.k]: '' })}>{c.label} <IconX width={14} height={14} /></button>
          ))}
        </div>
      )}
      <FyBar filters={filters} update={update} />
      <div className="mb">{summary}</div>
      {totals?.count > 0 && <div className="mb">{exportButtons}</div>}

      {loading && !items.length ? (
        <Loader />
      ) : items.length === 0 ? (
        <div className="card"><Empty icon={IconList} title="Nothing here">No entries match these filters.</Empty></div>
      ) : (
        groups.map((g) => (
          <div key={g.date}>
            <div className="day-h">
              <span>{fmtDay(g.date)}</span>
              <span className="num">{g.net >= 0 ? '+' : '−'}{money(Math.abs(g.net))}</span>
            </div>
            <div className="list">{g.items.map((t) => <TxItem key={t.id} tx={t} showDate={false} />)}</div>
          </div>
        ))
      )}
      {totals && items.length > 0 && (
        <div className="mt"><Pager page={page} pages={pages} total={totals.count} pageSize={PAGE} onPage={setPage} /></div>
      )}

      {showFilters && (
        <FilterSheet filters={filters} lookups={lookups} onClose={() => setShowFilters(false)} onApply={(f) => (update(f), setShowFilters(false))} clear={clearAll} />
      )}
    </>
  );
}

/** Comma-separated ids ("none" = general entries). Quick buttons pick the WayOne company group or the separate projects. */
function projectSummary(value, projects) {
  const sel = value ? String(value).split(',').filter(Boolean) : [];
  if (!sel.length) return 'All projects';
  const names = sel.map((id) => (id === 'none' ? 'General' : projects.find((p) => String(p.id) === id)?.name || 'Project'));
  return names.length <= 2 ? names.join(', ') : `${names.length} selected`;
}

/**
 * Multi-select for projects. "WayOne company accounts" = general entries + projects included in WayOne accounts;
 * "Separate projects" = projects kept apart. Tick any mix of them.
 */
function ProjectPicker({ projects, value, onChange }) {
  const [open, setOpen] = useState(false);
  const sel = value ? String(value).split(',').filter(Boolean) : [];
  const companyIds = ['none', ...projects.filter((p) => p.include_in_company !== 0).map((p) => String(p.id))];
  const separateIds = projects.filter((p) => p.include_in_company === 0).map((p) => String(p.id));
  const on = (id) => sel.includes(String(id));
  const setSel = (arr) => onChange(arr.join(','));
  const toggle = (id) => setSel(on(id) ? sel.filter((x) => x !== String(id)) : [...sel, String(id)]);
  const quick = (label, ids) => {
    const all = ids.every(on);
    return (
      <button type="button" className={`chip ${all && ids.length ? 'on' : ''}`} onClick={() => setSel(all ? sel.filter((x) => !ids.includes(x)) : [...new Set([...sel, ...ids])])}>
        {label}
      </button>
    );
  };
  const row = (id, label, tag) => (
    <label key={id} className="check" style={{ padding: '6px 4px' }}>
      <input type="checkbox" checked={on(id)} onChange={() => toggle(id)} />
      <span>{label}{tag && <span className="xs muted"> · {tag}</span>}</span>
    </label>
  );

  return (
    <div className="proj-picker" style={{ position: 'relative' }}>
      <button type="button" className="input" style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', textAlign: 'left' }} onClick={() => setOpen(!open)}>
        <span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{projectSummary(value, projects)}</span>
        <IconChevronDown width={16} height={16} />
      </button>
      {open && (
        <div className="card card-b" style={{ position: 'absolute', zIndex: 30, top: 'calc(100% + 6px)', left: 0, right: 0, maxHeight: 360, overflowY: 'auto', boxShadow: '0 12px 30px rgba(0,0,0,.18)' }}>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
            <button type="button" className={`chip ${!sel.length ? 'on' : ''}`} onClick={() => setSel([])}>All</button>
            {quick('WayOne company accounts', companyIds)}
            {separateIds.length > 0 && quick('Separate projects', separateIds)}
          </div>
          <div className="xs muted bold" style={{ margin: '8px 0 2px' }}>WAYONE COMPANY ACCOUNTS</div>
          {row('none', 'General (no project)')}
          {projects.filter((p) => p.include_in_company !== 0).map((p) => row(p.id, p.name))}
          {separateIds.length > 0 && <div className="xs muted bold" style={{ margin: '10px 0 2px' }}>SEPARATE PROJECTS</div>}
          {projects.filter((p) => p.include_in_company === 0).map((p) => row(p.id, p.name, 'separate books'))}
          <div className="row between" style={{ marginTop: 10 }}>
            <span className="xs muted">{sel.length ? `${sel.length} selected` : 'Showing everything'}</span>
            <button type="button" className="btn sm" onClick={() => setOpen(false)}>Done</button>
          </div>
        </div>
      )}
    </div>
  );
}

function FilterSheet({ filters, lookups, onClose, onApply, clear }) {
  const [f, setF] = useState(filters);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const cats = lookups.categories.filter((c) => !f.type || c.kind === f.type);
  return (
    <Sheet title="Filters" onClose={onClose}>
      <div className="form">
        <div className="frow">
          <div className="field"><label>From</label><input type="date" value={f.from} onChange={set('from')} /></div>
          <div className="field"><label>To</label><input type="date" value={f.to} onChange={set('to')} /></div>
        </div>
        <div className="field">
          <label>Projects &amp; WayOne accounts</label>
          <ProjectPicker projects={lookups.projects} value={f.project_ids || f.project_id} onChange={(v) => setF({ ...f, project_ids: v, project_id: '' })} />
        </div>
        <div className="field">
          <label>Category</label>
          <select value={f.category_id} onChange={set('category_id')}>
            <option value="">All categories</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label>Party / person</label>
          <select value={f.party_id} onChange={set('party_id')}>
            <option value="">Everyone</option>
            {lookups.parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label>Payment mode</label>
          <div className="chips wrap">
            <button type="button" className={`chip ${!f.payment_mode ? 'on' : ''}`} onClick={() => setF({ ...f, payment_mode: '' })}>Any</button>
            {PAYMENT_MODES.map((m) => (
              <button type="button" key={m.id} className={`chip ${f.payment_mode === m.id ? 'on' : ''}`} onClick={() => setF({ ...f, payment_mode: m.id })}>{m.label}</button>
            ))}
          </div>
        </div>
        <div className="btn-row">
          <button className="btn ghost" onClick={() => onApply(clear)}>Reset</button>
          <button className="btn green" onClick={() => onApply(f)}>Show results</button>
        </div>
      </div>
    </Sheet>
  );
}
