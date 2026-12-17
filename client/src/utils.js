export const fmtNum = (n) => Number(n || 0).toLocaleString('en-PH');

export const fmtDate = (d) =>
  new Date(d).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });

export const fmtTime = (d) =>
  new Date(d).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' });

export const store = {
  get(k) {
    try { return localStorage.getItem(k) || ''; } catch { return ''; }
  },
  set(k, v) {
    try { localStorage.setItem(k, v ?? ''); } catch { /* ignore */ }
  },
};

export function downloadCSV(filename, headers, rows) {
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

export const CATEGORIES = ['Apparel', 'Merchandise', 'Office', 'Print', 'Household', 'Food', 'Other'];
export const UNITS = ['pcs', 'box', 'pack', 'set', 'roll'];
