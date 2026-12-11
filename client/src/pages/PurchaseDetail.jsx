import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { goBack, Loader, Empty, Kpi } from '../components/TopBar';
import Sheet from '../components/Sheet';
import DataTable from '../components/DataTable';
import { IconEdit, IconTrash, IconPlus, IconX, IconWallet, IconCheck, IconCart } from '../components/Icons';
import { fmtDate, fmtQty, modeLabel, amountInWords } from '../format';
import { PurchaseBadge } from './Purchases';
import { PayForm } from './JobCardDetail';
import AttachmentsPanel from '../components/AttachmentsPanel';

export default function PurchaseDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { money, notify, isAdmin, settings } = useApp();
  const [p, setP] = useState(null);
  const [error, setError] = useState('');
  const [paying, setPaying] = useState(false);

  const load = useCallback(() => api(`/purchases/${id}`).then(setP).catch((e) => setError(e.message)), [id]);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (fn, msg) => {
    try {
      await fn();
      notify(msg);
      load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const remove = async () => {
    if (!window.confirm('Delete this purchase? Stock added by it will be reversed.')) return;
    try {
      await api(`/purchases/${id}`, { method: 'DELETE' });
      notify('Purchase deleted');
      goBack(nav, '/purchases');
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  if (!p)
    return (
      <>
        <TopBar title="Purchase" back backTo="/purchases" crumbs={[['Purchases', '/purchases'], ['…']]} />
        {error ? <div className="error">{error}</div> : <Loader />}
      </>
    );

  const cancelled = p.status === 'cancelled';

  return (
    <>
      <TopBar
        crumbs={[['Purchases', '/purchases'], [p.number]]}
        back
        backTo="/purchases"
        action={
          <>
            {isAdmin && <button className="btn danger only-desktop" onClick={remove}><IconTrash /></button>}
            {!cancelled && <button className="btn ghost" onClick={() => nav(`/purchases/${id}/edit`)}><IconEdit /><span className="only-desktop">Edit</span></button>}
            {!cancelled && p.balance > 0 && <button className="btn green" onClick={() => setPaying(true)}><IconPlus /><span className="only-desktop">Record payment</span></button>}
          </>
        }
      >
        <div className="row" style={{ gap: 10 }}>
          <h1>{p.number}</h1>
          <PurchaseBadge s={p.payment_status} />
        </div>
        <div className="ph-sub">{p.supplier_name}{p.bill_no ? ` · Bill ${p.bill_no}` : ''} · {fmtDate(p.date)}{p.project_name ? ` · ${p.project_name}` : ''}</div>
      </TopBar>

      <div className="grid g2 g4-md">
        <Kpi label="Bill total" value={money(p.total)} hint={`${p.items.length} line(s)`} icon={IconCart} />
        <Kpi tone="green" label="Paid" value={money(p.paid)} hint={`${p.payments.length} payment(s)`} icon={IconCheck} />
        <Kpi tone={p.balance > 0 ? 'dark' : ''} label="Payable" value={money(p.balance)} hint={p.due_date ? `Due ${fmtDate(p.due_date)}` : 'No due date'} icon={IconWallet} />
        <Kpi label="Expense head" value={<span style={{ fontSize: 16 }}>{p.category_name || '—'}</span>} hint="Posted when paid" />
      </div>

      {!cancelled && p.balance > 0 && <button className="btn green block lg only-mobile section" onClick={() => setPaying(true)}><IconPlus /> Record payment</button>}

      <div className="layout-2-1 section">
        <div className="card">
          <div className="card-h"><h3>Items</h3></div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Item</th><th className="r">Qty</th><th className="r">Rate</th><th className="r">GST</th><th className="r">Amount</th></tr></thead>
              <tbody>
                {p.items.map((it) => (
                  <tr key={it.id}>
                    <td><div className="t-main">{it.item_name || it.description}</div>{it.item_name && it.description !== it.item_name && <div className="t-sub">{it.description}</div>}</td>
                    <td className="r">{fmtQty(it.qty)}{it.unit ? ` ${it.unit}` : ''}</td>
                    <td className="r">{money(it.rate)}</td>
                    <td className="r">{it.tax_rate ? `${it.tax_rate}%` : '—'}</td>
                    <td className="r bold">{money(it.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><td colSpan={4}>Subtotal</td><td className="r">{money(p.subtotal)}</td></tr>
                <tr><td colSpan={4}>GST</td><td className="r">{money(p.tax_total)}</td></tr>
                {p.discount > 0 && <tr><td colSpan={4}>Discount</td><td className="r">− {money(p.discount)}</td></tr>}
                <tr><td colSpan={4}>Total</td><td className="r">{money(p.total)}</td></tr>
              </tfoot>
            </table>
          </div>
          <div className="card-f xs muted">{amountInWords(p.total, settings.currency)}</div>
        </div>

        <div className="stack">
          <div className="card">
            <div className="card-h"><h3>Payments</h3></div>
            {p.payments.length === 0 ? (
              <div className="card-b small muted">No payment yet — this is on credit (payable).</div>
            ) : (
              <div className="list">
                {p.payments.map((pay) => (
                  <Link key={pay.id} to={`/transactions/${pay.id}`} className="li">
                    <div className="grow"><div className="li-t">{fmtDate(pay.date)}</div><div className="li-s ellipsis">{modeLabel(pay.payment_mode)}{pay.reference ? ` · ${pay.reference}` : ''}</div></div>
                    <div className="li-amt">{money(pay.amount)}</div>
                  </Link>
                ))}
              </div>
            )}
          </div>
          <AttachmentsPanel entityType="purchase" entityId={p.id} title="Supplier bill" hint="No supplier bill attached yet. Add a photo or PDF of the bill." />
          {p.notes && <div className="card"><div className="card-h"><h3>Notes</h3></div><div className="card-b small text-2" style={{ whiteSpace: 'pre-wrap' }}>{p.notes}</div></div>}
          {isAdmin && (
            <div className="btn-row">
              {cancelled ? (
                <button className="btn ghost" onClick={() => act(() => api(`/purchases/${id}/restore`, { method: 'POST' }), 'Purchase restored')}>Restore</button>
              ) : (
                <button className="btn ghost" onClick={() => window.confirm('Cancel this purchase? Stock will be reversed.') && act(() => api(`/purchases/${id}/cancel`, { method: 'POST' }), 'Purchase cancelled')}><IconX /> Cancel</button>
              )}
              <button className="btn danger only-mobile" onClick={remove}><IconTrash /> Delete</button>
            </div>
          )}
        </div>
      </div>

      {paying && (
        <Sheet title={`Pay ${p.supplier_name}`} onClose={() => setPaying(false)}>
          <PayForm
            currency={settings.currency}
            projectId={p.project_id}
            defaultAmount={p.balance}
            max={p.balance}
            onSubmit={async (body) => {
              await api(`/purchases/${id}/payments`, { method: 'POST', body });
              notify('Payment recorded');
              setPaying(false);
              load();
            }}
          />
        </Sheet>
      )}
    </>
  );
}
