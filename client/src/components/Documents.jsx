import { amountInWords, fmtDate, jobStatus, modeLabel } from '../format';

/* Printable documents. They always render black on white (also in dark mode). */

/** WayOne letterhead: logo, company details and a title block on the right. Used by every printed document. */
export function CompanyHead({ settings, title, number, sub, copy }) {
  // settings.logo: a picture URL, or null for no logo; without the key the WayOne logo is used
  const logo = settings.logo === undefined ? '/wayone-logo.png' : settings.logo;
  return (
    <div className="doc-head">
      {logo && (
        <div className="doc-logo-top">
          <img className="doc-logo-img" src={logo} alt={settings.company_name} />
        </div>
      )}
      <div className="doc-co">
        <div>
          <div className="doc-co-name">{settings.company_name}</div>
          {settings.company_address && <div className="doc-co-line" style={{ whiteSpace: 'pre-line' }}>{settings.company_address}</div>}
          <div className="doc-co-line">
            {[settings.company_phone && `Ph: ${settings.company_phone}`, settings.company_email].filter(Boolean).join(' · ')}
          </div>
          {settings.company_gstin && <div className="doc-co-line">GSTIN: {settings.company_gstin}</div>}
        </div>
      </div>
      <div className="doc-title">
        {copy && <div className="doc-copy">{copy}</div>}
        <div className="doc-title-t">{title}</div>
        <div className="doc-title-n">{number}</div>
        {sub}
      </div>
    </div>
  );
}

export function InvoiceDocument({ inv, settings, money }) {
  const b = inv.branding; // present for project invoices only
  // a project invoice carries the project's own title, logo and details; WayOne's own invoices use the company settings
  const brand = b
    ? {
        company_name: b.invoice_title || inv.project_name || settings.company_name,
        company_address: b.invoice_address || '',
        company_phone: '',
        company_email: '',
        company_gstin: b.invoice_gstin || '',
        logo: b.invoice_logo || null,
      }
    : { ...settings, logo: '/wayone-logo.png' };
  const taxByRate = {};
  for (const it of inv.items) if (it.tax_rate) taxByRate[it.tax_rate] = (taxByRate[it.tax_rate] || 0) + (it.amount * it.tax_rate) / 100;
  const hasTax = inv.tax_total > 0;
  const hasHsn = inv.items.some((i) => i.hsn);
  return (
    <div className="doc">
      <CompanyHead
        settings={brand}
        title={inv.kind === 'goods' ? 'TAX INVOICE · SALE' : 'TAX INVOICE · SERVICE'}
        number={inv.number}
        sub={
          <div className="doc-meta">
            <div><span>Date</span>{fmtDate(inv.date)}</div>
            {inv.due_date && <div><span>Due</span>{fmtDate(inv.due_date)}</div>}
            {inv.job_card_number && <div><span>Job card</span>{inv.job_card_number}</div>}
            {inv.consultation_number && <div><span>Session</span>{inv.consultation_number}</div>}
          </div>
        }
      />
      {inv.status === 'cancelled' && <div className="doc-stamp">CANCELLED</div>}

      <div className="doc-parties">
        <div>
          <div className="doc-label">Bill to</div>
          <div className="doc-strong">{inv.customer_name}</div>
          {inv.customer_address && <div style={{ whiteSpace: 'pre-line' }}>{inv.customer_address}</div>}
          {inv.customer_phone && <div>Ph: {inv.customer_phone}</div>}
          {inv.customer_email && <div>{inv.customer_email}</div>}
          {inv.customer_gstin && <div>GSTIN: {inv.customer_gstin}</div>}
        </div>
        <div className="right">
          <div className="doc-label">Amount due</div>
          <div className="doc-big">{money(inv.balance)}</div>
          <div className={`doc-pill ${inv.payment_status}`}>{inv.payment_status === 'paid' ? 'PAID' : inv.payment_status.toUpperCase()}</div>
        </div>
      </div>

      <table className="doc-table">
        <thead>
          {/* shown only when printing: browsers repeat this header on every page, giving page 2+ a logo and title */}
          <tr className="doc-run">
            <th colSpan={12}>
              <span className="doc-run-brand">
                {brand.logo && <img src={brand.logo} alt="" />}
                {brand.company_name} · {inv.kind === 'goods' ? 'Tax invoice · sale' : 'Tax invoice · service'} · {inv.number}
              </span>
            </th>
          </tr>
          <tr>
            <th style={{ width: 30 }}>#</th>
            <th>Description</th>
            {hasHsn && <th>{inv.kind === 'goods' ? 'HSN' : 'SAC'}</th>}
            <th className="r">Qty</th>
            <th className="r">Rate</th>
            {hasTax && <th className="r">GST</th>}
            <th className="r">Amount</th>
          </tr>
        </thead>
        <tbody>
          {inv.items.map((it, i) => (
            <tr key={it.id || i}>
              <td>{i + 1}</td>
              <td>{it.description}</td>
              {hasHsn && <td>{it.hsn}</td>}
              <td className="r">{it.qty}{it.unit ? ` ${it.unit}` : ''}</td>
              <td className="r">{money(it.rate)}</td>
              {hasTax && <td className="r">{it.tax_rate ? `${it.tax_rate}%` : '—'}</td>}
              <td className="r">{money(it.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="doc-bottom">
        <div className="doc-words">
          <div className="doc-label">Amount in words</div>
          <div className="doc-strong">{amountInWords(inv.total, settings.currency)}</div>
          {inv.notes && (
            <>
              <div className="doc-label" style={{ marginTop: 12 }}>Notes</div>
              <div style={{ whiteSpace: 'pre-line' }}>{inv.notes}</div>
            </>
          )}
        </div>
        <div className="doc-totals">
          <div><span>Subtotal</span><span>{money(inv.subtotal)}</span></div>
          {Object.entries(taxByRate).map(([rate, amt]) =>
            settings.currency === 'INR' ? (
              <div key={rate}>
                <span>CGST {rate / 2}% + SGST {rate / 2}%</span>
                <span>{money(amt)}</span>
              </div>
            ) : (
              <div key={rate}><span>Tax {rate}%</span><span>{money(amt)}</span></div>
            )
          )}
          {inv.discount > 0 && <div><span>Discount</span><span>− {money(inv.discount)}</span></div>}
          <div className="grand"><span>Total</span><span>{money(inv.total)}</span></div>
          {inv.paid > 0 && <div><span>Paid</span><span>− {money(inv.paid)}</span></div>}
          {inv.paid > 0 && <div className="grand"><span>Balance</span><span>{money(inv.balance)}</span></div>}
        </div>
      </div>

      {inv.payments?.length > 0 && (
        <div className="doc-payments">
          <div className="doc-label">Payments received</div>
          {inv.payments.map((p) => (
            <div key={p.id} className="row between">
              <span>{fmtDate(p.date)} · {modeLabel(p.payment_mode)}{p.reference ? ` · ${p.reference}` : ''}</span>
              <span>{money(p.amount)}</span>
            </div>
          ))}
        </div>
      )}

      <div className="doc-foot">
        <div className="doc-terms">{inv.terms || b?.invoice_terms || settings.invoice_terms}</div>
        <div className="doc-sign">
          <div className="doc-sign-line" />
          For {brand.company_name}
          <div className="doc-co-line">Authorised signatory</div>
        </div>
      </div>
      {b?.pay_account_name && (
        <div className="doc-pay">
          <div className="doc-label">Payment to</div>
          <div>{b.pay_account_name}{b.pay_bank_name ? ` · ${b.pay_bank_name}` : ''}{b.pay_branch ? ` · ${b.pay_branch}` : ''}</div>
          {(b.pay_account_number || b.pay_ifsc) && (
            <div>{b.pay_account_number ? `Account no. ${b.pay_account_number}` : ''}{b.pay_ifsc ? ` · IFSC ${b.pay_ifsc}` : ''}</div>
          )}
        </div>
      )}
      {b?.include_in_company ? <div className="doc-powered">Powered by WayOne Technologies</div> : null}
      <div className="doc-gen">This is a computer generated invoice.</div>
    </div>
  );
}

export function JobCardDocument({ job, settings, money, copy = 'Customer copy' }) {
  const Row = ({ k, v }) => (v ? <div className="doc-kv"><span>{k}</span><b>{v}</b></div> : null);
  return (
    <div className="doc">
      <CompanyHead
        settings={settings}
        title="JOB CARD · DATA RECOVERY"
        number={job.number}
        copy={copy}
        sub={
          <div className="doc-meta">
            <div><span>Received</span>{fmtDate(job.received_date)}</div>
            {job.expected_date && <div><span>Expected</span>{fmtDate(job.expected_date)}</div>}
            <div><span>Status</span>{jobStatus(job.status).label}</div>
          </div>
        }
      />
      <div className="doc-parties">
        <div>
          <div className="doc-label">Customer</div>
          <div className="doc-strong">{job.customer_name}</div>
          {job.customer_address && <div style={{ whiteSpace: 'pre-line' }}>{job.customer_address}</div>}
          {job.customer_phone && <div>Ph: {job.customer_phone}</div>}
          {job.customer_email && <div>{job.customer_email}</div>}
        </div>
        <div className="right">
          <div className="doc-label">Estimated charge</div>
          <div className="doc-big">{job.estimated_cost ? money(job.estimated_cost) : 'After diagnosis'}</div>
          {job.paid > 0 && <div>Advance paid: <b>{money(job.paid)}</b></div>}
        </div>
      </div>

      <div className="doc-grid">
        <div className="doc-box">
          <div className="doc-label">Device received</div>
          <Row k="Device" v={job.device_type} />
          <Row k="Brand" v={job.brand} />
          <Row k="Model" v={job.model} />
          <Row k="Capacity" v={job.capacity} />
          <Row k="Serial no." v={job.serial_no} />
          <Row k="Condition" v={job.condition} />
          <Row k="Accessories" v={job.accessories || 'None'} />
        </div>
        <div className="doc-box">
          <div className="doc-label">Job details</div>
          <Row k="Problem" v={job.problem} />
          <Row k="Data needed" v={job.data_required} />
          <Row k="Technician" v={job.technician} />
          <Row k="Notes" v={job.notes} />
        </div>
      </div>

      <div className="doc-terms" style={{ marginTop: 16 }}>
        <b>Terms: </b>
        {settings.jobcard_terms}
      </div>

      <div className="doc-foot">
        <div className="doc-sign">
          <div className="doc-sign-line" />
          Customer signature
        </div>
        <div className="doc-sign">
          <div className="doc-sign-line" />
          For {settings.company_name}
        </div>
      </div>
      <div className="doc-gen">Please bring this job card when collecting your device.</div>
    </div>
  );
}

export const QUOTE_KINDS = {
  data_recovery: 'Data recovery',
  software: 'Software development',
  goods: 'Goods',
  general: 'General',
};

/** A4 quotation document (printable). */
export function QuoteDocument({ q, settings, money }) {
  const taxByRate = {};
  for (const it of q.items) if (it.tax_rate) taxByRate[it.tax_rate] = (taxByRate[it.tax_rate] || 0) + (it.amount * it.tax_rate) / 100;
  const hasTax = q.tax_total > 0;
  const hasHsn = q.items.some((i) => i.hsn);
  return (
    <div className="doc">
      <CompanyHead
        settings={settings}
        title="QUOTATION"
        number={q.number}
        sub={
          <div className="doc-meta">
            <div><span>Date</span>{fmtDate(q.date)}</div>
            {q.valid_until && <div><span>Valid until</span>{fmtDate(q.valid_until)}</div>}
            <div><span>Type</span>{QUOTE_KINDS[q.kind] || q.kind}</div>
          </div>
        }
      />
      {q.status === 'draft' && <div className="doc-stamp" style={{ color: 'rgba(120,120,120,0.2)', borderColor: 'rgba(120,120,120,0.2)' }}>DRAFT</div>}

      <div className="doc-parties">
        <div>
          <div className="doc-label">Prepared for</div>
          <div className="doc-strong">{q.customer_name}</div>
          {q.customer_address && <div style={{ whiteSpace: 'pre-line' }}>{q.customer_address}</div>}
          {q.customer_phone && <div>Ph: {q.customer_phone}</div>}
          {q.customer_email && <div>{q.customer_email}</div>}
        </div>
        <div className="right">
          <div className="doc-label">Quotation total</div>
          <div className="doc-big">{money(q.total)}</div>
        </div>
      </div>

      {q.subject && (
        <div style={{ padding: '4px 0 12px' }}>
          <div className="doc-label">Subject</div>
          <div className="doc-strong" style={{ fontSize: 15 }}>{q.subject}</div>
        </div>
      )}

      <table className="doc-table">
        <thead>
          <tr>
            <th style={{ width: 30 }}>#</th>
            <th>Description</th>
            {hasHsn && <th>SAC / HSN</th>}
            <th className="r">Qty</th>
            <th className="r">Rate</th>
            {hasTax && <th className="r">GST</th>}
            <th className="r">Amount</th>
          </tr>
        </thead>
        <tbody>
          {q.items.map((it, i) => (
            <tr key={it.id || i}>
              <td>{i + 1}</td>
              <td>{it.description}</td>
              {hasHsn && <td>{it.hsn}</td>}
              <td className="r">{it.qty}{it.unit ? ` ${it.unit}` : ''}</td>
              <td className="r">{money(it.rate)}</td>
              {hasTax && <td className="r">{it.tax_rate ? `${it.tax_rate}%` : '—'}</td>}
              <td className="r">{money(it.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="doc-bottom">
        <div className="doc-words">
          <div className="doc-label">Amount in words</div>
          <div className="doc-strong">{amountInWords(q.total, settings.currency)}</div>
          {q.notes && (
            <>
              <div className="doc-label" style={{ marginTop: 12 }}>Notes</div>
              <div style={{ whiteSpace: 'pre-line' }}>{q.notes}</div>
            </>
          )}
        </div>
        <div className="doc-totals">
          <div><span>Subtotal</span><span>{money(q.subtotal)}</span></div>
          {Object.entries(taxByRate).map(([rate, amt]) =>
            settings.currency === 'INR' ? (
              <div key={rate}><span>CGST {rate / 2}% + SGST {rate / 2}%</span><span>{money(amt)}</span></div>
            ) : (
              <div key={rate}><span>Tax {rate}%</span><span>{money(amt)}</span></div>
            )
          )}
          {q.discount > 0 && <div><span>Discount</span><span>− {money(q.discount)}</span></div>}
          <div className="grand"><span>Total</span><span>{money(q.total)}</span></div>
        </div>
      </div>

      <div className="doc-terms" style={{ marginTop: 22 }}>
        <div className="doc-label">Terms & conditions</div>
        <div style={{ whiteSpace: 'pre-line' }}>{q.terms || settings.quote_terms}</div>
      </div>

      <div className="doc-foot">
        <div className="doc-sign">
          <div className="doc-sign-line" />
          Customer acceptance (sign & date)
        </div>
        <div className="doc-sign">
          <div className="doc-sign-line" />
          For {settings.company_name}
          <div className="doc-co-line">Authorised signatory</div>
        </div>
      </div>
      <div className="doc-gen">This quotation is valid until the date shown. Thank you for considering {settings.company_name}.</div>
    </div>
  );
}
