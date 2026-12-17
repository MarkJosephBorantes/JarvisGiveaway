import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useUI, Modal, Field, PageHeader, Empty, Loading, LeftBadge, AddedBy } from '../ui.jsx';
import { fmtNum } from '../utils.js';

const BLANK = { name: '', location: '', contact_person: '', phone: '' };

export default function Branches({ go, intent, clearIntent }) {
  const { toast, confirm } = useUI();
  const [rows, setRows] = useState(null);
  const [editing, setEditing] = useState(null);

  const load = useCallback(() => {
    api.get('/branches').then(setRows).catch((e) => toast(e.message, 'error'));
  }, [toast]);
  useEffect(load, [load]);

  useEffect(() => {
    if (intent === 'new') { setEditing(BLANK); clearIntent(); }
  }, [intent, clearIntent]);

  async function remove(b) {
    const ok = await confirm({ title: `Delete ${b.name}?`, message: 'This branch will be removed from the list.', confirmText: 'Yes, delete', danger: true });
    if (!ok) return;
    try {
      await api.del('/branches/' + b.id);
      toast(`${b.name} deleted.`);
      load();
    } catch (e) { toast(e.message, 'error'); }
  }

  return (
    <>
      <PageHeader title="Branches" subtitle="The branches that receive and give away items.">
        <button className="btn accent big" onClick={() => setEditing(BLANK)}>+ Add Branch</button>
      </PageHeader>

      {!rows ? <Loading /> : rows.length === 0 ? (
        <div className="card">
          <Empty title="No branches yet" text="Add your first branch to get started." action={<button className="btn accent" onClick={() => setEditing(BLANK)}>+ Add Branch</button>} />
        </div>
      ) : (
        <div className="table-wrap card">
          <table>
            <thead>
              <tr>
                <th>Branch</th><th>Location</th><th>Contact person</th>
                <th className="num">Received</th><th className="num">Given</th><th className="num">Customers</th><th>Left</th><th>Added by</th><th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id}>
                  <td>
                    <div className="name-cell">
                      <span className="strong">{b.name}</span>
                    </div>
                  </td>
                  <td className="wrap">{b.location || <span className="muted">—</span>}</td>
                  <td>
                    {b.contact_person || <span className="muted">—</span>}
                    {b.phone && <div><small className="muted">{b.phone}</small></div>}
                  </td>
                  <td className="num">{fmtNum(b.received)}</td>
                  <td className="num">{fmtNum(b.given)}</td>
                  <td className="num">{fmtNum(b.customers)}</td>
                  <td>{b.received > 0 ? <LeftBadge n={b.remaining} /> : <span className="muted">No items yet</span>}</td>
                  <td><AddedBy who={b.added_by} when={b.created_at} /></td>
                  <td className="actions">
                    <button className="btn-mini" onClick={() => go('stock')}>Stock</button>
                    <button className="btn-mini" onClick={() => setEditing(b)}>Edit</button>
                    <button className="btn-mini danger" onClick={() => remove(b)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && <BranchForm branch={editing} onClose={() => setEditing(null)} onSaved={load} />}
    </>
  );
}

function BranchForm({ branch, onClose, onSaved }) {
  const { toast } = useUI();
  const [f, setF] = useState({ ...BLANK, ...branch });
  const [saving, setSaving] = useState(false);
  const isNew = !branch.id;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function save(e) {
    e.preventDefault();
    if (!f.name.trim()) return toast('Please type the branch name.', 'error');
    setSaving(true);
    try {
      if (isNew) await api.post('/branches', f);
      else await api.put('/branches/' + branch.id, f);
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
      title={isNew ? 'Add Branch' : `Edit ${branch.name}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</button>
        </>
      }
    >
      <form onSubmit={save}>
        <Field label="Branch name" required>
          <input value={f.name} onChange={set('name')} placeholder="e.g. Valencia" autoFocus />
        </Field>
        <Field label="Location / address">
          <input value={f.location || ''} onChange={set('location')} placeholder="e.g. Sayre Highway, Valencia City" />
        </Field>
        <div className="form-grid">
          <Field label="Contact person">
            <input value={f.contact_person || ''} onChange={set('contact_person')} placeholder="Branch in-charge" />
          </Field>
          <Field label="Phone number">
            <input value={f.phone || ''} onChange={set('phone')} placeholder="e.g. 0917 123 4567" inputMode="tel" />
          </Field>
        </div>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
