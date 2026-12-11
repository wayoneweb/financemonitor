import { useEffect, useMemo, useRef, useState } from 'react';
import { fmtQty } from '../format';

/**
 * Searchable stock item picker. Type part of the item name, code, HSN or category; several words all must match.
 * Arrow keys move, Enter picks, Esc closes. Shows at most 40 matches.
 */
export default function ItemPicker({ items, value, onPick, placeholder = 'Search name or code…' }) {
  const selected = items.find((x) => String(x.id) === String(value));
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef(null);

  useEffect(() => {
    const away = (e) => {
      if (box.current && !box.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, []);

  const results = useMemo(() => {
    const terms = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return items
      .filter((x) => {
        const hay = [x.name, x.sku, x.hsn, x.category].filter(Boolean).join(' ').toLowerCase();
        return terms.every((t) => hay.includes(t));
      })
      .slice(0, 40);
  }, [items, text]);

  const pick = (x) => {
    onPick(x ? String(x.id) : '');
    setOpen(false);
    setText('');
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, Math.max(results.length - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      if (open && results[active]) {
        e.preventDefault();
        pick(results[active]);
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  const shown = open ? text : selected ? selected.name : '';

  return (
    <div className="ip-wrap" ref={box}>
      <input
        className="input"
        style={{ minWidth: 0 }}
        value={shown}
        placeholder={selected ? '' : placeholder}
        onFocus={() => {
          setOpen(true);
          setText('');
          setActive(0);
        }}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
        aria-label="Stock item"
        autoComplete="off"
      />
      {open && (
        <div className="ip-menu" role="listbox">
          <button type="button" className="ip-opt" onMouseDown={(e) => (e.preventDefault(), pick(null))}>
            <div className="t-main muted">— none —</div>
          </button>
          {results.length === 0 && <div className="ip-empty">No item matches “{text.trim()}”</div>}
          {results.map((x, i) => (
            <button
              type="button"
              key={x.id}
              className={`ip-opt ${i === active ? 'on' : ''}`}
              onMouseDown={(e) => (e.preventDefault(), pick(x))}
              onMouseEnter={() => setActive(i)}
              role="option"
              aria-selected={i === active}
            >
              <div className="t-main">{x.name}</div>
              <div className="t-sub">
                {[x.sku, x.hsn && `HSN ${x.hsn}`, x.category, x.item_type === 'service' ? 'Service' : x.track_stock ? `${fmtQty(x.stock)} ${x.unit || ''} in stock` : null].filter(Boolean).join(' · ')}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
