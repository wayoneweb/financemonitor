import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { Loader } from '../components/TopBar';
import { CompanyHead } from '../components/Documents';
import { IconPrinter, IconX } from '../components/Icons';
import { fmtDate } from '../format';
import './letters.css';

/** Letter on WayOne letterhead (or plain paper when the letter says so): /print/letter/:id */
export default function PrintLetter() {
  const { id } = useParams();
  const nav = useNavigate();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    document.documentElement.dataset.theme = 'light';
    api(`/letters/${id}`)
      .then(setD)
      .catch((e) => setError(e.message));
  }, [id]);

  if (error) return <div className="print-page"><div className="error">{error}</div></div>;
  if (!d) return <div className="print-page"><Loader /></div>;

  const co = d.company;
  const settings = { company_name: co.name, company_address: co.address, company_phone: co.phone, company_email: co.email, company_gstin: co.gstin };
  const paragraphs = d.body.split(/\n\s*\n/).filter((p) => p.trim());

  return (
    <div className="print-page">
      <div className="print-bar no-print">
        <button className="btn ghost" onClick={() => (window.history.length > 1 ? nav(-1) : window.close())}><IconX /> Close</button>
        <button className="btn green" onClick={() => window.print()}><IconPrinter /> Print / Save as PDF</button>
      </div>
      <div className={`doc letter ${d.letterhead ? '' : 'plain'}`}>
        {d.letterhead ? (
          <CompanyHead settings={settings} title={d.kind_label} number={d.number} sub={<div className="doc-co-line">Date {fmtDate(d.issued_on)}</div>} />
        ) : (
          // plain paper: leave the top space for the printed letterhead, keep the reference on the right
          <div className="letter-plain-head">
            <div className="letter-ref">Ref: {d.number}</div>
            <div className="letter-ref">Date: {fmtDate(d.issued_on)}</div>
          </div>
        )}

        <div className="letter-to">
          {d.recipient ? d.recipient.split('\n').map((l, i) => <div key={i}>{l}</div>) : null}
        </div>

        {d.subject && <div className="letter-subject">Sub: {d.subject}</div>}

        <div className="letter-body">
          {paragraphs.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>

        <div className="letter-sign">
          <div>For {co.name}</div>
          <div className="letter-sign-space" />
          {d.signatory ? <div className="bold">{d.signatory}</div> : <div className="muted">Authorised signatory</div>}
          {d.signatory_title && <div className="small">{d.signatory_title}</div>}
        </div>

        {d.letterhead && (
          <div className="letter-foot">
            {[co.address, co.phone && `Ph: ${co.phone}`, co.email].filter(Boolean).join(' · ')}
          </div>
        )}
      </div>
    </div>
  );
}
