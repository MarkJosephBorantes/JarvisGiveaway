import { useCallback, useEffect, useState } from 'react';
import { api, qs } from '../api.js';
import { useUI, Modal, Field, PageHeader, Empty, Loading, AddedBy } from '../ui.jsx';
import { fmtDate, fmtTime, fmtNum } from '../utils.js';

const FILTERS = [
  { key: 'all', label: 'All customers' },
  { key: 'received', label: 'Received a giveaway' },
  { key: 'not_received', label: 'Not yet received' },
  { key: 'blacklisted', label: 'Blacklisted' },
  { key: 'added', label: 'Added here (not from Jarvis)' },
];

const SOURCE = {
  'Charge account': 'Charge account',
  Sales: 'Jarvis sales',
  'Added here': 'Added here',
};

export default function Customers() {
  const { toast } = useUI();
  const [data, setData] = useState(null);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [viewId, setViewId] = useState(null);
  const [adding, setAdding] = useState(false);

  // wait a moment after typing before searching
  useEffect(() => {
    const t = setTimeout(() => { setQ(search); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(() => {
    api.get('/customers' + qs({ q, status, page }))
      .then(setData)
      .catch((e) => toast(e.message, 'error'));
  }, [q, status, page, toast]);
  useEffect(load, [load]);

  const counts = data?.counts || {};
  const from = data && data.total ? (data.page - 1) * data.pageSize + 1 : 0;
  const to = data ? Math.min(data.page * data.pageSize, data.total) : 0;
  const lastPage = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <PageHeader title="Customers" subtitle="Every customer, and whether they already received a giveaway.">
        <button className="btn accent big" onClick={() => setAdding(true)}>+ Add Customer</button>
      </PageHeader>

      <div className="filters card">
        <div className="search">
          <input placeholder="Search name or address…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          {FILTERS.map((f) => (
            <option key={f.key} value={f.key}>
              {f.label}{counts[f.key] !== undefined ? ` (${fmtNum(counts[f.key])})` : ''}
            </option>
          ))}
        </select>
        {(search || status !== 'all') && (
          <button className="btn ghost" onClick={() => { setSearch(''); setStatus('all'); setPage(1); }}>Clear</button>
        )}
      </div>

      {!data ? <Loading /> : data.rows.length === 0 ? (
        <div className="card">
          <Empty title="No customers found" text="Try a different name, or clear the filter." />
        </div>
      ) : (
        <>
          <div className="summary-line">
            Showing <b>{fmtNum(from)}–{fmtNum(to)}</b> of <b>{fmtNum(data.total)}</b> customers
          </div>
          <div className="table-wrap card">
            <table>
              <thead>
                <tr>
                  <th>Customer</th><th>From</th><th>Last bought</th>
                  <th>Giveaway</th><th>Added by</th><th></th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((c) => (
                  <tr key={c.id} className="row-click" onClick={() => setViewId(c.id)}>
                    <td className="wrap">
                      <div className="strong">
                        {c.name} {c.blacklisted && <span className="tag-mini black">Blacklisted</span>}
                      </div>
                      <small className="muted">{c.address || 'No address'}</small>
                    </td>
                    <td><SourceTag source={c.source} /></td>
                    <td>{c.last_sale ? fmtDate(c.last_sale) : <span className="muted">—</span>}</td>
                    <td>
                      {c.last_given ? (
                        <>
                          <span className="badge ok">Received</span>
                          <div><small className="muted">{c.given_branch} · {fmtDate(c.last_given)}</small></div>
                        </>
                      ) : <span className="badge none">Not yet</span>}
                    </td>
                    <td>{c.added_by || c.created_at ? <AddedBy who={c.added_by} when={c.created_at} /> : <span className="muted">From Jarvis</span>}</td>
                    <td className="actions"><button className="btn-mini" onClick={(e) => { e.stopPropagation(); setViewId(c.id); }}>View</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pager">
            <span>Page <b>{data.page}</b> of <b>{fmtNum(lastPage)}</b></span>
            <div className="btns">
              <button className="btn light" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹ Previous</button>
              <button className="btn light" disabled={page >= lastPage} onClick={() => setPage(page + 1)}>Next ›</button>
            </div>
          </div>
        </>
      )}

      {viewId && <CustomerView id={viewId} onClose={() => setViewId(null)} onSaved={load} />}
      {adding && <AddCustomer onClose={() => setAdding(false)} onSaved={load} />}
    </>
  );
}

function SourceTag({ source }) {
  if (source === 'Charge account') return <span className="tag-mini acct">Charge account</span>;
  if (source === 'Added here') return <span className="tag-mini added">Added here</span>;
  return <span className="tag-mini">{SOURCE[source] || source || '—'}</span>;
}

function CustomerView({ id, onClose, onSaved }) {
  const { toast } = useUI();
  const [c, setC] = useState(null);
  const [address, setAddress] = useState('');
  const [blacklisted, setBlacklisted] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get('/customers/' + id)
      .then((r) => { setC(r); setAddress(r.address || ''); setBlacklisted(!!r.blacklisted); })
      .catch((e) => { toast(e.message, 'error'); onClose(); });
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const changed = c && ((c.address || '') !== address || !!c.blacklisted !== blacklisted);

  async function save() {
    setSaving(true);
    try {
      await api.put('/customers/' + id, { address, blacklisted });
      toast('Customer updated.');
      onSaved();
      onClose();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  const totalItems = (c?.giveaways || []).reduce((s, g) => s + g.quantity, 0);

  return (
    <Modal
      wide
      title={c ? c.name : 'Customer'}
      subtitle={c ? (c.giveaways.length ? `Received ${totalItems} ${totalItems === 1 ? 'item' : 'items'}` : 'Has not received a giveaway yet') : ''}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>Close</button>
          <button className="btn primary" disabled={!changed || saving} onClick={save}>{saving ? 'Saving…' : 'Save Changes'}</button>
        </>
      }
    >
      {!c ? <Loading /> : (
        <>
          <div className="cust-head">
            <div><span>From</span><b><SourceTag source={c.source} /></b></div>
            <div><span>Last bought</span><b>{c.last_sale ? fmtDate(c.last_sale) : '—'}</b></div>
            <div><span>Purchases in Jarvis</span><b>{fmtNum(c.sales)}</b></div>
            <div><span>Added by</span><b>{c.added_by || (c.created_at ? '—' : 'From Jarvis')}{c.created_at ? ` · ${fmtDate(c.created_at)}` : ''}</b></div>
          </div>

          <Field label="Address">
            <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="No address on file" />
          </Field>
          <label className="check-line">
            <input type="checkbox" checked={blacklisted} onChange={(e) => setBlacklisted(e.target.checked)} />
            Blacklisted
          </label>
          <p className="field-hint">The name can't be changed here, because giveaways are matched by the customer's name.</p>

          <h3 style={{ margin: '20px 0 10px' }}>Giveaways received</h3>
          {c.giveaways.length === 0 ? (
            <div className="hint-box">No giveaways yet.</div>
          ) : (
            <div className="table-wrap flat">
              <table>
                <thead><tr><th>Date</th><th>Branch</th><th>Item</th><th className="num">Qty</th><th>Added by</th></tr></thead>
                <tbody>
                  {c.giveaways.map((g) => (
                    <tr key={g.id}>
                      <td><div>{fmtDate(g.given_at)}</div><small className="muted">{fmtTime(g.given_at)}</small></td>
                      <td>{g.branch_name}</td>
                      <td>{g.item_name}</td>
                      <td className="num strong">{g.quantity}</td>
                      <td>{g.given_by || <span className="muted">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

function AddCustomer({ onClose, onSaved }) {
  const { toast } = useUI();
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [saving, setSaving] = useState(false);

  async function save(e) {
    e.preventDefault();
    if (!name.trim()) return toast("Please type the customer's name.", 'error');
    setSaving(true);
    try {
      await api.post('/customers', { name, address });
      toast(`${name.trim()} added!`);
      onSaved();
      onClose();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      small
      title="Add Customer"
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</button>
        </>
      }
    >
      <form onSubmit={save}>
        <Field label="Customer name" required>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Juan Dela Cruz" autoFocus />
        </Field>
        <Field label="Address (optional)">
          <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="e.g. Poblacion, Valencia City" />
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
