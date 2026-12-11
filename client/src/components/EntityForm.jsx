import { useState } from 'react';
import { IconTrash } from './Icons';
import PhotoInput from './PhotoInput';
import AccountSelect from './AccountSelect';

/**
 * Generic form used inside sheets.
 * fields: [{ name, label, type: text|number|date|select|textarea|password|checkbox|tel|email|photo, options:[{id,label}], required, help, half, placeholder }]
 */
export default function EntityForm({ fields, initial, onSubmit, submitLabel = 'Save', onDelete, extra }) {
  const [form, setForm] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await onSubmit(form);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const rows = [];
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    if (f.half && fields[i + 1]?.half) {
      rows.push([f, fields[i + 1]]);
      i++;
    } else rows.push([f]);
  }

  // A barcode scanner types the code and presses Enter: move to the next field instead of submitting the form
  const scanNext = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const els = Array.from(e.currentTarget.form?.elements || []).filter((el) => ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName));
    els[els.indexOf(e.currentTarget) + 1]?.focus();
  };

  const renderField = (f) => {
    const v = form[f.name] ?? '';
    const on = (e) => setForm({ ...form, [f.name]: f.type === 'checkbox' ? e.target.checked : e.target.value });
    if (f.type === 'checkbox')
      return (
        <label className="check" key={f.name} style={f.help ? { alignItems: 'flex-start', padding: 12, border: '1px solid var(--border)', borderRadius: 10, background: 'var(--surface-2)' } : undefined}>
          <input type="checkbox" checked={!!form[f.name]} onChange={on} style={f.help ? { marginTop: 2 } : undefined} />
          <span>
            {f.label}
            {f.help && <span className="help" style={{ display: 'block', fontWeight: 500 }}>{f.help}</span>}
          </span>
        </label>
      );
    // bank account, shown only when the payment mode in modeField needs one
    if (f.type === 'account')
      return (
        <AccountSelect
          key={f.name}
          label={f.label}
          help={f.help}
          mode={form[f.modeField || 'payment_mode']}
          value={v}
          onChange={(id) => setForm({ ...form, [f.name]: id })}
          projectId={f.projectField ? form[f.projectField] || null : null}
        />
      );
    if (f.type === 'photo')
      return (
        <div className="field" key={f.name}>
          <label>{f.label}</label>
          <PhotoInput value={form[f.name] || ''} onChange={(url) => setForm({ ...form, [f.name]: url })} />
          {f.help && <div className="help">{f.help}</div>}
        </div>
      );
    let input;
    if (f.type === 'select')
      input = (
        <select value={v} onChange={on} required={f.required}>
          {f.placeholder !== undefined && <option value="">{f.placeholder}</option>}
          {f.options.map((o) => (
            <option key={o.id} value={o.id}>{o.label}</option>
          ))}
        </select>
      );
    else if (f.type === 'textarea') input = <textarea value={v} onChange={on} required={f.required} placeholder={f.placeholder} />;
    else
      input = (
        <>
          <input
            type={f.type || 'text'}
            value={v}
            onChange={on}
            required={f.required}
            inputMode={f.type === 'number' ? 'decimal' : undefined}
            step={f.type === 'number' ? '0.01' : undefined}
            autoCapitalize={f.type === 'password' || f.name === 'username' ? 'none' : undefined}
            placeholder={f.placeholder}
            list={f.suggest ? `sg-${f.name}` : undefined}
            onKeyDown={f.scan ? scanNext : undefined}
          />
          {f.suggest && <datalist id={`sg-${f.name}`}>{f.suggest.map((s) => <option key={s} value={s} />)}</datalist>}
        </>
      );
    return (
      <div className="field" key={f.name}>
        <label>
          {f.label} {f.required && <span className="req">*</span>}
        </label>
        {input}
        {f.help && <div className="help">{f.help}</div>}
      </div>
    );
  };

  return (
    <form className="form" onSubmit={submit}>
      {error && <div className="error">{error}</div>}
      {rows.map((r) =>
        r.length === 2 ? (
          <div className="frow" key={r[0].name}>
            {r.map(renderField)}
          </div>
        ) : (
          renderField(r[0])
        )
      )}
      {extra}
      <div className="btn-row mt-s">
        {onDelete && (
          <button type="button" className="btn danger" style={{ flex: '0 0 auto' }} onClick={onDelete} aria-label="Delete">
            <IconTrash />
          </button>
        )}
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : submitLabel}</button>
      </div>
    </form>
  );
}
