import { useCallback, useEffect, useState } from 'react';
import { api, qs } from '../api.js';
import { useUI, Modal, Field, PageHeader, Empty, ItemChip, Loading, LeftBadge, AddedBy } from '../ui.jsx';
import { fmtNum } from '../utils.js';

export default function Stock({ go, intent, clearIntent }) {
  const { toast } = useUI();
  const [branchId, setBranchId] = useState('');
  const [branches, setBranches] = useState([]);
  const [items, setItems] = useState([]);
  const [stock, setStock] = useState(null);
  const [formOpen, setFormOpen] = useState(false);

  useEffect(() => {
    Promise.all([api.get('/branches'), api.get('/items')])
      .then(([b, i]) => { setBranches(b); setItems(i); })
      .catch((e) => toast(e.message, 'error'));
  }, [toast]);

  useEffect(() => {
    if (intent === 'new') { setFormOpen(true); clearIntent(); }
  }, [intent, clearIntent]);

  const load = useCallback(() => {
    const q = qs({ branch_id: branchId });
    api.get('/stock' + q).then(setStock).catch((e) => toast(e.message, 'error'));
  }, [branchId, toast]);
  useEffect(load, [load]);

  const totals = (stock || []).reduce((t, s) => ({ r: t.r + s.received, g: t.g + s.given, l: t.l + s.remaining }), { r: 0, g: 0, l: 0 });

  return (
    <>
      <PageHeader title="Branch Stock" subtitle="Send items to branches and see how many each branch still has.">
        <button className="btn accent big" onClick={() => setFormOpen(true)}>Send Items to Branch</button>
      </PageHeader>

      <div className="toolbar">
        <span className="toolbar-label">Show stock for</span>
        <select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
          <option value="">All branches</option>
          {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </div>

      {(
        !stock ? <Loading /> : stock.length === 0 ? (
          <div className="card">
            <Empty title="No items sent yet" text="Send items to a branch so they can start giving them to customers." action={<button className="btn accent" onClick={() => setFormOpen(true)}>Send Items to Branch</button>} />
          </div>
        ) : (
          <>
            <div className="mini-stats">
              <div><span>Received</span><b>{fmtNum(totals.r)}</b></div>
              <div><span>Given out</span><b>{fmtNum(totals.g)}</b></div>
              <div className="hl"><span>Still left</span><b>{fmtNum(totals.l)}</b></div>
            </div>
            <div className="table-wrap card">
              <table>
                <thead>
                  <tr><th>Branch</th><th>Item</th><th className="num">Received</th><th className="num">Given out</th><th className="num">Left</th><th>Status</th><th>Last sent by</th></tr>
                </thead>
                <tbody>
                  {stock.map((s, idx) => {
                    const first = idx === 0 || stock[idx - 1].branch_id !== s.branch_id;
                    return (
                      <tr key={`${s.branch_id}-${s.item_id}`} className={first && idx > 0 ? 'group-start' : ''}>
                        <td className="strong">{first ? s.branch_name : ''}</td>
                        <td><ItemChip name={s.item_name} /></td>
                        <td className="num">{fmtNum(s.received)}</td>
                        <td className="num">{fmtNum(s.given)}</td>
                        <td className="num strong big-num">{fmtNum(s.remaining)}</td>
                        <td><LeftBadge n={s.remaining} /></td>
                        <td>{s.last_sent_at ? <AddedBy who={s.last_sent_by} when={s.last_sent_at} /> : <span className="muted">—</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )
      )}

      {formOpen && (
        <SendForm
          branches={branches}
          items={items}
          defaultBranch={branchId}
          onClose={() => setFormOpen(false)}
          onSaved={load}
          goBranches={() => { setFormOpen(false); go('branches', 'new'); }}
          goItems={() => { setFormOpen(false); go('items', 'new'); }}
        />
      )}
    </>
  );
}

function SendForm({ branches, items, defaultBranch, onClose, onSaved, goBranches, goItems }) {
  const { toast } = useUI();
  const [branchId, setBranchId] = useState(defaultBranch || (branches.length === 1 ? String(branches[0].id) : ''));
  const [qty, setQty] = useState({});
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const lines = Object.entries(qty).map(([item_id, q]) => ({ item_id: Number(item_id), quantity: parseInt(q, 10) || 0 })).filter((l) => l.quantity > 0);
  const total = lines.reduce((s, l) => s + l.quantity, 0);

  async function save() {
    if (!branchId) return toast('Please choose the branch.', 'error');
    if (!lines.length) return toast('Type how many of at least one item to send.', 'error');
    setSaving(true);
    try {
      await api.post('/allocations', { branch_id: Number(branchId), lines, note });
      const b = branches.find((x) => String(x.id) === String(branchId));
      toast(`Sent ${total} items to ${b ? b.name : 'branch'}.`);
      onSaved();
      onClose();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  if (branches.length === 0) {
    return (
      <Modal small title="Send Items to Branch" onClose={onClose}>
        <Empty title="Add a branch first" text="You need at least one branch to send items to." action={<button className="btn primary" onClick={goBranches}>+ Add Branch</button>} />
      </Modal>
    );
  }

  return (
    <Modal
      wide
      title="Send Items to Branch"
      subtitle="Type how many of each item the branch received. Leave blank for items not sent."
      onClose={onClose}
      footer={
        <>
          <span className="foot-total">{total > 0 ? <>Total: <b>{fmtNum(total)}</b> items</> : ''}</span>
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save Delivery'}</button>
        </>
      }
    >
      <Field label="Send to which branch?" required>
        <select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
          <option value="">— Choose branch —</option>
          {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </Field>

      <Field label="Items and quantity" group>
        {items.length === 0 ? (
          <div className="hint-box warn">No items yet. <button className="link" onClick={goItems}>Add an item</button></div>
        ) : (
          <div className="qty-list">
            {items.map((i) => (
              <div key={i.id} className={`qty-row ${parseInt(qty[i.id], 10) > 0 ? 'filled' : ''}`}>
                <span className="qty-name">{i.name}<small>{i.category || ''}</small></span>
                <input
                  type="number"
                  min="0"
                  inputMode="numeric"
                  placeholder="0"
                  value={qty[i.id] || ''}
                  onChange={(e) => setQty({ ...qty, [i.id]: e.target.value.replace(/[^0-9]/g, '') })}
                />
                <span className="qty-unit">{i.unit}</span>
              </div>
            ))}
          </div>
        )}
      </Field>

      <Field label="Note (optional)">
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. December batch" />
      </Field>
    </Modal>
  );
}
