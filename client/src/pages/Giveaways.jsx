import { useCallback, useEffect, useState } from 'react';
import { api, qs } from '../api.js';
import { useUI, Modal, Field, PageHeader, Empty, ItemChip, Loading, Stepper, SearchSelect, Autocomplete } from '../ui.jsx';
import { fmtDate, fmtTime, fmtNum, store, downloadCSV } from '../utils.js';

const EMPTY_FILTER = { q: '', branch_id: '', item_id: '', from: '', to: '' };

export default function Giveaways({ go, intent, clearIntent }) {
  const { toast, confirm } = useUI();
  const [rows, setRows] = useState(null);
  const [branches, setBranches] = useState([]);
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState(EMPTY_FILTER);
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);

  useEffect(() => {
    Promise.all([api.get('/branches'), api.get('/items')])
      .then(([b, i]) => { setBranches(b); setItems(i); })
      .catch((e) => toast(e.message, 'error'));
  }, [toast]);

  useEffect(() => {
    if (intent === 'new') { setFormOpen(true); clearIntent(); }
  }, [intent, clearIntent]);

  // wait a moment after typing before searching
  useEffect(() => {
    const t = setTimeout(() => setFilter((f) => ({ ...f, q: search })), 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(() => {
    api.get('/giveaways' + qs(filter)).then(setRows).catch((e) => toast(e.message, 'error'));
  }, [filter, toast]);
  useEffect(load, [load]);

  const setF = (k) => (e) => setFilter({ ...filter, [k]: e.target.value });
  const hasFilter = Object.values(filter).some(Boolean) || search;
  const totalQty = (rows || []).reduce((s, r) => s + r.quantity, 0);

  async function remove(r) {
    const ok = await confirm({
      title: 'Delete this record?',
      message: `${r.quantity} ${r.item_name} given to ${r.customer_name} will be removed, and the item will go back to ${r.branch_name}'s stock.`,
      confirmText: 'Yes, delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.del('/giveaways/' + r.id);
      toast('Record deleted.');
      load();
    } catch (e) { toast(e.message, 'error'); }
  }

  function exportCSV() {
    downloadCSV(
      `giveaways-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Date', 'Time', 'Customer', 'Branch', 'Item', 'Quantity', 'Added by'],
      rows.map((r) => [fmtDate(r.given_at), fmtTime(r.given_at), r.customer_name, r.branch_name, r.item_name, r.quantity, r.given_by || ''])
    );
  }

  return (
    <>
      <PageHeader title="Give to Customer" subtitle="Record every item a branch gives to a customer.">
        {rows && rows.length > 0 && <button className="btn light" onClick={exportCSV}>Download Excel (CSV)</button>}
        <button className="btn accent big" onClick={() => setFormOpen(true)}>Give an Item</button>
      </PageHeader>

      <div className="filters card">
        <div className="search">
          <input placeholder="Search customer or worker name…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select value={filter.branch_id} onChange={setF('branch_id')}>
          <option value="">All branches</option>
          {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <select value={filter.item_id} onChange={setF('item_id')}>
          <option value="">All items</option>
          {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
        </select>
        <label className="date-filter"><span>From</span><input type="date" value={filter.from} onChange={setF('from')} /></label>
        <label className="date-filter"><span>To</span><input type="date" value={filter.to} onChange={setF('to')} /></label>
        {hasFilter && <button className="btn ghost" onClick={() => { setFilter(EMPTY_FILTER); setSearch(''); }}>Clear</button>}
      </div>

      {!rows ? <Loading /> : rows.length === 0 ? (
        <div className="card">
          <Empty
            title={hasFilter ? 'No records match your search' : 'No giveaways recorded yet'}
            text={hasFilter ? 'Try a different name or clear the filters.' : 'Click “Give an Item” to record the first one.'}
            action={!hasFilter && <button className="btn accent" onClick={() => setFormOpen(true)}>Give an Item</button>}
          />
        </div>
      ) : (
        <>
          <div className="summary-line">
            Showing <b>{fmtNum(rows.length)}</b> {rows.length === 1 ? 'record' : 'records'} · <b>{fmtNum(totalQty)}</b> items given
          </div>
          <div className="table-wrap card">
            <table>
              <thead>
                <tr>
                  <th>Date</th><th>Customer</th><th>Item</th>
                  <th className="num">Qty</th><th>Branch</th><th>Added by</th><th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td><div>{fmtDate(r.given_at)}</div><small className="muted">{fmtTime(r.given_at)}</small></td>
                    <td className="strong">{r.customer_name}</td>
                    <td><ItemChip name={r.item_name} /></td>
                    <td className="num strong">{r.quantity}</td>
                    <td>{r.branch_name}</td>
                    <td>{r.given_by || <span className="muted">—</span>}</td>
                    <td className="actions"><button className="btn-mini danger" onClick={() => remove(r)}>Delete</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {formOpen && (
        <GiveForm
          branches={branches}
          onClose={() => setFormOpen(false)}
          onSaved={load}
          goStock={() => { setFormOpen(false); go('stock', 'new'); }}
          goBranches={() => { setFormOpen(false); go('branches', 'new'); }}
        />
      )}
    </>
  );
}

function GiveForm({ branches, onClose, onSaved, goStock, goBranches }) {
  const { toast } = useUI();
  const [branchId, setBranchId] = useState(() => {
    const saved = store.get('jg_branch');
    if (branches.some((b) => String(b.id) === saved)) return saved;
    return branches.length === 1 ? String(branches[0].id) : '';
  });
  const [stock, setStock] = useState(null);
  const [lines, setLines] = useState([]); // [{ item_id, quantity }]
  const [customerName, setCustomerName] = useState('');
  const [picked, setPicked] = useState(null); // customer chosen from the Jarvis customer list
  const [previous, setPrevious] = useState([]); // earlier giveaways of this customer (same name)
  const [similar, setSimilar] = useState([]); // customers with a similar name
  const [notSame, setNotSame] = useState(false); // staff confirmed it's a different person
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dup, setDup] = useState(null);

  const loadStock = useCallback((id) => {
    if (!id) { setStock(null); return; }
    setStock(undefined);
    api.get('/stock?branch_id=' + id).then(setStock).catch((e) => toast(e.message, 'error'));
  }, [toast]);

  useEffect(() => { setLines([]); loadStock(branchId); }, [branchId, loadStock]);

  // Live duplicate check while typing the name
  useEffect(() => {
    const name = customerName.trim();
    setNotSame(false);
    if (name.length < 2) { setPrevious([]); setSimilar([]); setChecking(false); return; }
    setChecking(true);
    let alive = true;
    const t = setTimeout(() => {
      api.get('/giveaways/check' + qs({ name, branch_id: branchId }))
        .then((r) => { if (alive) { setPrevious(r.previous); setSimilar(r.similar || []); } })
        .catch(() => { if (alive) { setPrevious([]); setSimilar([]); } })
        .finally(() => alive && setChecking(false));
    }, 350);
    return () => { alive = false; clearTimeout(t); };
  }, [customerName]);

  const stockOf = (id) => (stock || []).find((s) => s.item_id === id);
  const addItem = (id) => {
    if (lines.some((l) => l.item_id === id)) return;
    setLines([...lines, { item_id: id, quantity: 1 }]);
  };
  const setQty = (id, q) => setLines(lines.map((l) => (l.item_id === id ? { ...l, quantity: q } : l)));
  const removeItem = (id) => setLines(lines.filter((l) => l.item_id !== id));
  const totalQty = lines.reduce((s, l) => s + l.quantity, 0);
  const blocked = previous.length > 0 || (similar.length > 0 && !notSame) || checking;

  async function save(again) {
    if (!branchId) return toast('Please choose the branch first.', 'error');
    if (!lines.length) return toast('Please add at least one item to give.', 'error');
    if (!customerName.trim()) return toast("Please type the customer's name.", 'error');
    if (previous.length) return toast(`${previous[0].customer_name} already received a giveaway.`, 'error');
    if (similar.length && !notSame) return toast('Please confirm this is a different person first.', 'error');
    setSaving(true);
    try {
      await api.post('/giveaways', { branch_id: Number(branchId), customer_name: customerName, lines });
      store.set('jg_branch', branchId);
      const what = lines.map((l) => `${l.quantity} ${stockOf(l.item_id)?.item_name || ''}`).join(', ');
      toast(`Saved! ${what} given to ${customerName.trim()}.`);
      onSaved();
      if (again) {
        setCustomerName('');
        setPicked(null);
        setLines([]);
        loadStock(branchId);
      } else {
        onClose();
      }
    } catch (e) {
      if (e.code === 'ALREADY_RECEIVED') { setDup(e); setPrevious(e.details); }
      else toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  if (branches.length === 0) {
    return (
      <Modal small title="Give an Item" onClose={onClose}>
        <Empty title="Add a branch first" text="Items are given out by branches, so you need at least one branch." action={<button className="btn primary" onClick={goBranches}>+ Add Branch</button>} />
      </Modal>
    );
  }

  const available = (stock || []).filter((s) => !lines.some((l) => l.item_id === s.item_id));

  return (
    <>
    {dup && (
      <Modal
        small
        alert
        title="Already received a giveaway"
        onClose={() => setDup(null)}
        footer={<button className="btn danger" onClick={() => setDup(null)}>OK, I understand</button>}
      >
        <p className="confirm-text">
          <b>{dup.details[0].customer_name}</b> already got a giveaway before. Each customer can only receive once,
          so this one was <b>not saved</b>.
        </p>
        <PreviousList rows={dup.details} />
      </Modal>
    )}
    <Modal
      wide
      title="Give an Item"
      subtitle="Choose the branch and items, then type the customer's name."
      onClose={onClose}
      footer={
        <>
          {totalQty > 0 && <span className="foot-total">Total: <b>{totalQty}</b> {totalQty === 1 ? 'item' : 'items'}</span>}
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn light" disabled={saving || blocked} onClick={() => save(true)}>Save &amp; Add Another</button>
          <button className="btn primary" disabled={saving || blocked} onClick={() => save(false)}>{saving ? 'Saving…' : 'Save'}</button>
        </>
      }
    >
      <div className="form-section">
        <div className="section-num">1</div>
        <div className="section-body">
          <Field label="Which branch is giving?" required>
            <select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              <option value="">— Choose branch —</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </Field>
        </div>
      </div>

      <div className="form-section">
        <div className="section-num">2</div>
        <div className="section-body">
          <Field label="Items to give" required group>
            {!branchId ? (
              <div className="hint-box">Choose a branch above to see its items.</div>
            ) : stock === undefined ? (
              <Loading text="Checking branch stock…" />
            ) : !stock || stock.length === 0 ? (
              <div className="hint-box warn">
                This branch has not received any items yet.{' '}
                <button className="link" onClick={goStock}>Send items to this branch</button>
              </div>
            ) : (
              <>
                {lines.length > 0 && (
                  <div className="give-lines">
                    {lines.map((l) => {
                      const s = stockOf(l.item_id);
                      if (!s) return null;
                      return (
                        <div className="give-line" key={l.item_id}>
                          <div className="give-line-name">
                            <b>{s.item_name}</b>
                            <small>{s.remaining} {s.unit} left at this branch</small>
                          </div>
                          <Stepper value={l.quantity} onChange={(q) => setQty(l.item_id, q)} max={s.remaining} />
                          <button type="button" className="btn-mini danger" onClick={() => removeItem(l.item_id)}>Remove</button>
                        </div>
                      );
                    })}
                  </div>
                )}
                {available.length > 0 ? (
                  <SearchSelect
                    value={null}
                    onChange={addItem}
                    placeholder={lines.length ? '+ Add another item (type to search)' : 'Type to search and add an item…'}
                    emptyText="No item with that name at this branch"
                    options={available.map((s) => ({
                      value: s.item_id,
                      label: s.item_name,
                      meta: s.remaining <= 0 ? 'None left' : `${s.remaining} left`,
                      tone: s.remaining <= 0 ? 'out' : s.remaining <= 5 ? 'low' : '',
                      disabled: s.remaining <= 0,
                    }))}
                  />
                ) : (
                  <div className="field-hint">All items at this branch are added.</div>
                )}
              </>
            )}
          </Field>
        </div>
      </div>

      <div className="form-section">
        <div className="section-num">3</div>
        <div className="section-body">
          <Field label="Customer name" required group>
            {previous.length > 0 && (
              <div className="dup-inline" role="alert">
                <strong>Already received a giveaway — cannot give again.</strong>
                <PreviousList rows={previous} />
              </div>
            )}
            {previous.length === 0 && similar.length > 0 && (
              <div className="similar-inline" role="alert">
                <strong>Similar name already received a giveaway. Is this the same person?</strong>
                <ul>
                  {similar.map((r) => (
                    <li key={r.customer_name}><b>{r.customer_name}</b> — {r.branch_name}, {fmtDate(r.given_at)}</li>
                  ))}
                </ul>
                <label className="check-row">
                  <input type="checkbox" checked={notSame} onChange={(e) => setNotSame(e.target.checked)} />
                  No, this is a different person
                </label>
              </div>
            )}
            <Autocomplete
              className={previous.length ? 'input-error' : similar.length && !notSame ? 'input-warn' : ''}
              value={customerName}
              onChange={(text, cust) => { setCustomerName(text); setPicked(cust); }}
              fetchItems={(q) => api.get('/customers/search' + qs({ q }))}
              getLabel={(c) => c.name}
              placeholder="Type to search customers, e.g. Juan Dela Cruz"
              renderItem={(c) => (
                <>
                  <span className="cust-opt">
                    <b>{c.name}</b>
                    <small>{c.address || 'No address'}{c.last_sale ? ` · last bought ${fmtDate(c.last_sale)}` : ''}</small>
                  </span>
                  <span className="cust-tags">
                    {c.blacklisted && <span className="tag-mini black">Blacklisted</span>}
                    {c.source === 'Charge account' && <span className="tag-mini acct">Charge account</span>}
                  </span>
                </>
              )}
            />
            {picked && (
              <div className="picked-cust">
                <span>{picked.address || 'No address on file'}</span>
                {picked.blacklisted && <span className="tag-mini black">Blacklisted</span>}
                {picked.source === 'Charge account' && <span className="tag-mini acct">Charge account</span>}
              </div>
            )}
            {!picked && customerName.trim().length >= 2 && !checking && (
              <span className="field-hint">Not picked from the list — will be saved as a new name.</span>
            )}
            {checking && customerName.trim().length >= 2 && <span className="field-hint">Checking name…</span>}
          </Field>
        </div>
      </div>
    </Modal>
    </>
  );
}

// Earlier giveaways of a customer, grouped by visit (branch + date)
function PreviousList({ rows }) {
  const visits = [];
  for (const r of rows) {
    const key = `${r.branch_name}|${fmtDate(r.given_at)}`;
    let v = visits.find((x) => x.key === key);
    if (!v) { v = { key, branch: r.branch_name, when: r.given_at, items: [] }; visits.push(v); }
    v.items.push(`${r.quantity} ${r.item_name}`);
  }
  return (
    <div className="dup-list">
      {visits.map((v) => (
        <div key={v.key} className="dup-row">
          <div><span>Branch</span><b>{v.branch}</b></div>
          <div><span>Date</span><b>{fmtDate(v.when)} · {fmtTime(v.when)}</b></div>
          <div><span>Items</span><b>{v.items.join(', ')}</b></div>
        </div>
      ))}
    </div>
  );
}
