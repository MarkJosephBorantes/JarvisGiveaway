import { useEffect, useState } from 'react';
import { api } from './api.js';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Giveaways from './pages/Giveaways.jsx';
import Stock from './pages/Stock.jsx';
import Branches from './pages/Branches.jsx';
import Items from './pages/Items.jsx';
import Customers from './pages/Customers.jsx';
import { store } from './utils.js';

const NAV = [
  { key: 'home', label: 'Home', hint: 'Summary' },
  { key: 'give', label: 'Give to Customer', hint: 'Record a giveaway' },
  { key: 'customers', label: 'Customers', hint: 'Who received what' },
  { key: 'stock', label: 'Branch Stock', hint: 'Send & check items' },
  { key: 'branches', label: 'Branches', hint: 'Your branches' },
  { key: 'items', label: 'Items', hint: 'Giveaway items' },
];

export default function App() {
  const [user, setUser] = useState(undefined); // undefined = checking, null = signed out

  useEffect(() => {
    api.get('/auth/me').then(setUser).catch(() => setUser(null));
    const out = () => setUser(null);
    window.addEventListener('jg-signed-out', out);
    return () => window.removeEventListener('jg-signed-out', out);
  }, []);

  if (user === undefined) return <div className="login-page"><div className="loading"><div className="spinner" />Loading…</div></div>;
  if (!user) return <Login onLogin={setUser} />;
  return <Main user={user} onLogout={() => api.post('/auth/logout').finally(() => setUser(null))} />;
}

function Main({ user, onLogout }) {
  const [page, setPage] = useState(() => (NAV.some((n) => n.key === store.get('jg_page')) ? store.get('jg_page') : 'home'));
  const [intent, setIntent] = useState(null);

  const go = (p, i = null) => {
    setPage(p);
    setIntent(i);
    store.set('jg_page', p);
    window.scrollTo(0, 0);
  };
  const props = { go, intent, clearIntent: () => setIntent(null) };

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <div>
            <div className="brand-name">Jarvis<span>Giveaway</span></div>
            <div className="brand-sub">Giveaway Tracker</div>
          </div>
        </div>
        <nav>
          {NAV.map((n) => (
            <button key={n.key} className={`nav-item ${page === n.key ? 'active' : ''}`} onClick={() => go(n.key)}>
              <span className="nav-text">
                <span>{n.label}</span>
                <small>{n.hint}</small>
              </span>
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="user-card">
            <span>Signed in as</span>
            <b>{user.full_name}</b>
            {user.department && <small>{user.department}</small>}
            <button className="btn ghost small" onClick={onLogout}>Sign out</button>
          </div>
          <div className="help-card">
            <strong>How it works</strong>
            <ol>
              <li>Add your <b>branches</b></li>
              <li><b>Send items</b> to each branch</li>
              <li>Branches <b>give</b> them to customers</li>
            </ol>
          </div>
        </div>
      </aside>
      <main className="main">
        {page === 'home' && <Dashboard {...props} />}
        {page === 'give' && <Giveaways {...props} />}
        {page === 'customers' && <Customers {...props} />}
        {page === 'stock' && <Stock {...props} />}
        {page === 'branches' && <Branches {...props} />}
        {page === 'items' && <Items {...props} />}
      </main>
    </div>
  );
}
