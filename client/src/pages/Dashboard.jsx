import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useUI, Loading, ItemChip, LeftBadge, Empty } from '../ui.jsx';
import { fmtNum, fmtDate, fmtTime } from '../utils.js';

function Stat({ label, value, tone, note }) {
  return (
    <div className={`stat ${tone}`}>
      <div>
        <div className="stat-value">{fmtNum(value)}</div>
        <div className="stat-label">{label}</div>
        {note && <div className="stat-note">{note}</div>}
      </div>
    </div>
  );
}

export default function Dashboard({ go }) {
  const { toast } = useUI();
  const [d, setD] = useState(null);

  useEffect(() => {
    api.get('/dashboard').then(setD).catch((e) => toast(e.message, 'error'));
  }, [toast]);

  if (!d) return <Loading />;
  const t = d.totals;
  const h = new Date().getHours();
  const greet = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  const today = new Date().toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const maxTop = Math.max(1, ...d.topItems.map((i) => i.given));

  return (
    <>
      <section className="hero">
        <div>
          <p className="hero-date">{today}</p>
          <h1>{greet}!</h1>
          <p className="hero-sub">Here’s how your giveaways are going today.</p>
        </div>
      </section>

      <section className="stats">
        <Stat label="Given to customers" value={t.given} tone="teal" note={`${fmtNum(t.customers)} records`} />
        <Stat label="Given today" value={t.today} tone="gold" />
        <Stat label="Still at branches" value={t.remaining} tone="sky" note={`of ${fmtNum(t.sent)} sent`} />
        <Stat label="Branches" value={t.branches} tone="plum" note={`${fmtNum(t.items)} item types`} />
      </section>

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <h3>Branches at a glance</h3>
            <button className="link" onClick={() => go('branches')}>See all</button>
          </div>
          {d.branches.length === 0 ? (
            <Empty title="No branches yet" text="Add branches on the Branches page." />
          ) : (
            <div className="table-wrap flat">
              <table>
                <thead>
                  <tr><th>Branch</th><th className="num">Received</th><th className="num">Given</th><th>Progress</th></tr>
                </thead>
                <tbody>
                  {d.branches.map((b) => {
                    const pct = b.received ? Math.round((b.given / b.received) * 100) : 0;
                    return (
                      <tr key={b.id}>
                        <td className="strong">{b.name}</td>
                        <td className="num">{fmtNum(b.received)}</td>
                        <td className="num">{fmtNum(b.given)}</td>
                        <td>
                          <div className="progress"><div style={{ width: `${pct}%` }} /></div>
                          <small className="muted">{pct}% given · {fmtNum(b.remaining)} left</small>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-head"><h3>Most given items</h3></div>
          {d.topItems.length === 0 ? (
            <Empty title="Nothing given yet" text="Items will show here once customers receive them." />
          ) : (
            <div className="bars">
              {d.topItems.map((i) => (
                <div className="bar-row" key={i.id}>
                  <span className="bar-label">{i.name}</span>
                  <div className="bar"><div style={{ width: `${(i.given / maxTop) * 100}%` }} /></div>
                  <span className="bar-val">{fmtNum(i.given)}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <div className="grid-2 wide-left">
        <section className="card">
          <div className="card-head">
            <h3>Latest giveaways</h3>
            <button className="link" onClick={() => go('give')}>See all</button>
          </div>
          {d.recent.length === 0 ? (
            <Empty title="No giveaways yet" text="Giveaways will show here once recorded." />
          ) : (
            <div className="table-wrap flat">
              <table>
                <thead><tr><th>When</th><th>Customer</th><th>Item</th><th className="num">Qty</th><th>Branch</th><th>Added by</th></tr></thead>
                <tbody>
                  {d.recent.map((r) => (
                    <tr key={r.id}>
                      <td><div>{fmtDate(r.given_at)}</div><small className="muted">{fmtTime(r.given_at)}</small></td>
                      <td className="strong">{r.customer_name}</td>
                      <td><ItemChip name={r.item_name} /></td>
                      <td className="num strong">{r.quantity}</td>
                      <td>{r.branch_name}</td>
                      <td>{r.given_by || <span className="muted">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-head"><h3>Running low</h3></div>
          {d.lowStock.length === 0 ? (
            <Empty title="All good" text="No branch is running low on items." />
          ) : (
            <ul className="low-list">
              {d.lowStock.map((l, idx) => (
                <li key={idx}>
                  <div>
                    <strong>{l.item_name}</strong>
                    <small>{l.branch_name}</small>
                  </div>
                  <LeftBadge n={l.remaining} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
