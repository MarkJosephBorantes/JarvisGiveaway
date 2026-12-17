import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

const UICtx = createContext(null);
export const useUI = () => useContext(UICtx);

export function UIProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [ask, setAsk] = useState(null);

  const toast = useCallback((msg, type = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);

  const confirm = useCallback((opts) => new Promise((resolve) => setAsk({ ...opts, resolve })), []);
  const answer = (v) => {
    ask.resolve(v);
    setAsk(null);
  };


  return (
    <UICtx.Provider value={{ toast, confirm }}>
      {children}
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.type}`}>
            {t.msg}
          </div>
        ))}
      </div>
      {ask && (
        <Modal
          small
          title={ask.title || 'Are you sure?'}
          onClose={() => answer(false)}
          footer={
            <>
              <button className="btn ghost" onClick={() => answer(false)}>Cancel</button>
              <button className={`btn ${ask.danger ? 'danger' : 'primary'}`} onClick={() => answer(true)}>
                {ask.confirmText || 'Yes'}
              </button>
            </>
          }
        >
          <p className="confirm-text">{ask.message}</p>
        </Modal>
      )}
    </UICtx.Provider>
  );
}

const modalStack = [];

export function Modal({ title, subtitle, onClose, children, footer, small, wide, alert }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const id = {};
    modalStack.push(id);
    const h = (e) => e.key === 'Escape' && modalStack[modalStack.length - 1] === id && closeRef.current();
    window.addEventListener('keydown', h);
    document.body.classList.add('no-scroll');
    return () => {
      window.removeEventListener('keydown', h);
      modalStack.splice(modalStack.indexOf(id), 1);
      if (!modalStack.length) document.body.classList.remove('no-scroll');
    };
  }, []);
  return (
    <div className={`overlay ${alert ? 'on-top' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${small ? 'small' : ''} ${wide ? 'wide' : ''} ${alert ? 'alert' : ''}`} role="dialog" aria-modal="true">
        <div className="modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button className="close-btn" onClick={onClose}>Close</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, hint, required, children, group }) {
  const Tag = group ? 'div' : 'label';
  return (
    <Tag className="field">
      <span className="field-label">
        {label}
        {required && <em> *</em>}
      </span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </Tag>
  );
}

// Small "Added by Mark · Dec 17, 2026" cell
export function AddedBy({ who, when }) {
  return (
    <div className="added-by">
      <div>{who || <span className="muted">—</span>}</div>
      {when && <small className="muted">{fmtWhen(when)}</small>}
    </div>
  );
}
const fmtWhen = (d) =>
  new Date(d).toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

export function PageHeader({ title, subtitle, children }) {
  return (
    <div className="page-head">
      <div className="page-title">
        <div>
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
      </div>
      <div className="page-actions">{children}</div>
    </div>
  );
}

export function Empty({ title, text, action }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

export function LeftBadge({ n }) {
  const cls = n <= 0 ? 'out' : n <= 5 ? 'low' : 'ok';
  return <span className={`badge ${cls}`}>{n <= 0 ? 'None left' : `${n} left`}</span>;
}

export function ItemChip({ name }) {
  return <span className="chip">{name}</span>;
}

export function Loading({ text = 'Loading…' }) {
  return (
    <div className="loading">
      <div className="spinner" />
      {text}
    </div>
  );
}

export function Stepper({ value, onChange, max }) {
  const set = (v) => onChange(Math.max(1, Math.min(max || 1, v || 1)));
  return (
    <div className="stepper">
      <button type="button" onClick={() => set(value - 1)} disabled={value <= 1} aria-label="Less">−</button>
      <input type="number" min="1" max={max} value={value} onChange={(e) => set(parseInt(e.target.value, 10))} />
      <button type="button" onClick={() => set(value + 1)} disabled={value >= max} aria-label="More">+</button>
    </div>
  );
}

// Keeps a dropdown list on top of everything (not cut off by the pop-up's scroll area).
// Opens upward when there is not enough room below.
function useFloatingList(boxRef, open, maxH = 260) {
  const [style, setStyle] = useState(null);
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const el = boxRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const below = window.innerHeight - r.bottom - 12;
      const up = below < Math.min(maxH, 200) && r.top > below;
      setStyle({
        position: 'fixed', left: r.left, width: r.width, zIndex: 200,
        maxHeight: Math.min(maxH, (up ? r.top : below) - 12),
        ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }),
      });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open, boxRef, maxH]);
  return style;
}

// Searchable dropdown: type to filter, arrows + Enter to pick
export function SearchSelect({ options, value, onChange, placeholder = 'Search…', emptyText = 'Nothing found' }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const boxRef = useRef(null);
  const listRef = useRef(null);
  const floatStyle = useFloatingList(boxRef, open);
  const selected = options.find((o) => o.value === value);
  const close = () => { setOpen(false); setQ(''); };
  const shown = options.filter((o) => o.label.toLowerCase().includes(q.trim().toLowerCase()));

  useEffect(() => {
    const h = (e) => boxRef.current && !boxRef.current.contains(e.target) && close();
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  useEffect(() => {
    const el = listRef.current && listRef.current.children[hi];
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [hi]);

  const pick = (o) => {
    if (!o || o.disabled) return;
    onChange(o.value);
    close();
  };
  const move = (dir) => {
    if (!shown.length) return;
    let i = hi;
    for (let n = 0; n < shown.length; n++) {
      i = (i + dir + shown.length) % shown.length;
      if (!shown[i].disabled) break;
    }
    setHi(i);
  };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) setOpen(true); else move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); if (open) pick(shown[hi]); else setOpen(true); }
    else if (e.key === 'Escape' && open) { e.nativeEvent.stopPropagation(); close(); } // close list, keep form open
    else if (e.key === 'Tab') close();
  };

  return (
    <div className={`ss ${open ? 'open' : ''}`} ref={boxRef}>
      <input
        className="ss-input"
        value={open ? q : selected ? selected.label : ''}
        placeholder={selected && open ? selected.label : placeholder}
        onFocus={() => { setOpen(true); setHi(Math.max(0, shown.findIndex((o) => !o.disabled))); }}
        onClick={() => setOpen(true)}
        onChange={(e) => { setQ(e.target.value); setOpen(true); setHi(0); }}
        onKeyDown={onKey}
      />
      {selected && !open && selected.meta && <span className="ss-meta-inline">{selected.meta}</span>}
      <span className="ss-caret" onMouseDown={(e) => { e.preventDefault(); if (open) close(); else setOpen(true); }}>{open ? '▲' : '▼'}</span>
      {open && (
        <ul className="ss-list" ref={listRef} style={floatStyle || undefined}>
          {shown.length === 0 && <li className="ss-empty">{emptyText}</li>}
          {shown.map((o, i) => (
            <li
              key={o.value}
              className={`${i === hi ? 'hi' : ''} ${o.value === value ? 'sel' : ''} ${o.disabled ? 'dis' : ''}`}
              onMouseEnter={() => !o.disabled && setHi(i)}
              onMouseDown={(e) => { e.preventDefault(); pick(o); }}
            >
              <span>{o.label}</span>
              {o.meta && <span className={`ss-meta ${o.tone || ''}`}>{o.meta}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Text box with suggestions from the server. Free typing is still allowed.
export function Autocomplete({ value, onChange, fetchItems, renderItem, getLabel, placeholder, className, minChars = 2 }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [hi, setHi] = useState(-1);
  const [loading, setLoading] = useState(false);
  const boxRef = useRef(null);
  const typed = useRef(false);
  const floatStyle = useFloatingList(boxRef, open && items.length > 0);

  useEffect(() => {
    const h = (e) => boxRef.current && !boxRef.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  useEffect(() => {
    if (!typed.current) return;
    const q = value.trim();
    if (q.length < minChars) { setItems([]); setLoading(false); return; }
    let alive = true;
    setLoading(true);
    const t = setTimeout(() => {
      fetchItems(q)
        .then((r) => { if (alive) { setItems(r); setHi(-1); setOpen(true); } })
        .catch(() => alive && setItems([]))
        .finally(() => alive && setLoading(false));
    }, 200);
    return () => { alive = false; clearTimeout(t); };
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (it) => {
    typed.current = false;
    onChange(getLabel(it), it);
    setOpen(false);
    setItems([]);
  };
  const onKey = (e) => {
    if (!open || !items.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(items.length - 1, h + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
    else if (e.key === 'Enter' && hi >= 0) { e.preventDefault(); pick(items[hi]); }
    else if (e.key === 'Escape') { e.nativeEvent.stopPropagation(); setOpen(false); }
    else if (e.key === 'Tab') setOpen(false);
  };

  return (
    <div className="ss" ref={boxRef}>
      <input
        className={className}
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        onChange={(e) => { typed.current = true; onChange(e.target.value, null); }}
        onFocus={() => items.length && setOpen(true)}
        onKeyDown={onKey}
      />
      {loading && <span className="ac-loading">Searching…</span>}
      {open && items.length > 0 && (
        <ul className="ss-list" style={floatStyle || undefined}>
          {items.map((it, i) => (
            <li key={i} className={i === hi ? 'hi' : ''} onMouseEnter={() => setHi(i)} onMouseDown={(e) => { e.preventDefault(); pick(it); }}>
              {renderItem(it)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
