const SIGN = { USD: '$', EUR: '€', JPY: '¥', DKK: 'DKK ', CHF: 'CHF ', GBP: '£' };
const LOCAL = ['region', 'territory', 'site'];
export const isLocal = f => LOCAL.includes(f.scopeLevel);
export const esc = t => String(t ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const link = u => /^https?:\/\//.test(u || '') ? esc(u) : null;

/** 3130000000 -> "$3.13 billion"; 8882 -> "8,882". */
export function amount(f, unit) {
  const lead = f.approx ? 'about ' : '';
  if (unit === 'year') return String(f.value);
  if (unit !== 'money') return lead + (f.value >= 1e6 ? big(f.value) : f.value.toLocaleString('en-US'));
  return lead + (SIGN[f.currency || 'USD'] ?? f.currency + ' ') + big(f.value);
}
function big(v) {
  const [n, w] = v >= 1e12 ? [v / 1e12, ' trillion'] : v >= 1e9 ? [v / 1e9, ' billion'] : v >= 1e6 ? [v / 1e6, ' million'] : [v, ''];
  return n.toLocaleString('en-US', { maximumFractionDigits: n >= 100 ? 0 : n >= 10 ? 1 : 2 }) + w;
}
export function day(d) {
  const [y, m, k] = d.split('-').map(Number);
  return m ? new Date(Date.UTC(y, m - 1, k || 1)).toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', ...(k ? { day: 'numeric' } : {}) }) : d;
}

/** The figure to show for a metric: the whole organization, or the local one first when `near`. */
export function best(org, metric, near = false) {
  const fs = org.facts.filter(f => f.metric === metric), local = f => ['region', 'territory', 'site'].includes(f.scopeLevel);
  return (near ? fs.find(local) : fs.find(f => !local(f))) ?? fs[0];
}
