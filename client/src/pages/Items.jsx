import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useUI, Modal, Field, PageHeader, Empty, Loading, AddedBy } from '../ui.jsx';
import { fmtNum, CATEGORIES, UNITS } from '../utils.js';

const BLANK = { name: '', category: '', unit: 'pcs', description: '' };

export default function Items({ intent, clearIntent }) {
  const { toast, confirm } = useUI();
  const [rows, setRows] = useState(null);
  const [editing, setEditing] = useState(null);

  const load = useCallback(() => {
    api.get('/items').then(setRows).catch((e) => toast(e.message, 'error'));
  }, [toast]);
  useEffect(load, [load]);

  useEffect(() => {
    if (intent === 'new') { setEditing(BLANK); clearIntent(); }
  }, [intent, clearIntent]);

  async function remove(i) {
    const ok = await confirm({ title: `Delete ${i.name}?`, message: 'This item will be removed from the list.', confirmText: 'Yes, delete', danger: true });
    if (!ok) return;
    try {
      await api.del('/items/' + i.id);
      toast(`${i.name} deleted.`);
      load();
    } catch (e) { toast(e.message, 'error'); }
  }

  return (
    <>
      <PageHeader title="Giveaway Items" subtitle="The things you give away — calendars, umbrellas, t-shirts and more.">
        <button className="btn accent big" onClick={() => setEditing(BLANK)}>+ Add Item</button>
      </PageHeader>

      {!rows ? <Loading /> : rows.length === 0 ? (
        <div className="card">
          <Empty title="No items yet" action={<button className="btn accent" onClick={() => setEditing(BLANK)}>+ Add Item</button>} />
        </div>
      ) : (
        <div className="table-wrap card">
          <table>
            <thead>
              <tr>
                <th>Item</th><th>Category</th><th>Unit</th>
                <th className="num">Sent to branches</th><th className="num">Given to customers</th><th className="num">Still at branches</th><th>Added by</th><th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((i) => (
                <tr key={i.id}>
                  <td>
                    <div className="name-cell">
                      <div>
                        <div className="strong">{i.name}</div>
                        {i.description && <small className="muted">{i.description}</small>}
                      </div>
                    </div>
                  </td>
                  <td>{i.category ? <span className="tag">{i.category}</span> : <span className="muted">—</span>}</td>
                  <td>{i.unit}</td>
                  <td className="num">{fmtNum(i.sent)}</td>
                  <td className="num">{fmtNum(i.given)}</td>
                  <td className="num strong">{fmtNum(i.remaining)}</td>
                  <td><AddedBy who={i.added_by} when={i.created_at} /></td>
                  <td className="actions">
                    <button className="btn-mini" onClick={() => setEditing(i)}>Edit</button>
                    <button className="btn-mini danger" onClick={() => remove(i)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && <ItemForm item={editing} onClose={() => setEditing(null)} onSaved={load} />}
    </>
  );
}

function ItemForm({ item, onClose, onSaved }) {
  const { toast } = useUI();
  const [f, setF] = useState({ ...BLANK, ...item });
  const [saving, setSaving] = useState(false);
  const isNew = !item.id;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function save(e) {
    e.preventDefault();
    if (!f.name.trim()) return toast('Please type the item name.', 'error');
    setSaving(true);
    try {
      if (isNew) await api.post('/items', f);
      else await api.put('/items/' + item.id, f);
      toast(isNew ? `${f.name.trim()} added!` : 'Changes saved.');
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
      title={isNew ? 'Add Item' : `Edit ${item.name}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</button>
        </>
      }
    >
      <form onSubmit={save}>
        <Field label="Item name" required>
          <input value={f.name} onChange={set('name')} placeholder="e.g. Umbrella" autoFocus />
        </Field>
        <div className="form-grid">
          <Field label="Category">
            <input list="cats" value={f.category || ''} onChange={set('category')} placeholder="Choose or type" />
            <datalist id="cats">{CATEGORIES.map((c) => <option key={c} value={c} />)}</datalist>
          </Field>
          <Field label="Counted by">
            <select value={f.unit || 'pcs'} onChange={set('unit')}>
              {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Description (optional)">
          <input value={f.description || ''} onChange={set('description')} placeholder="e.g. 2027 wall calendar, blue logo" />
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
