// Smoothed sunspot number from NOAA SWPC (CORS-enabled public JSON).
// predicted-solar-cycle.json gives monthly predicted smoothed SSN; the
// observed file gives the last measured smoothed value. Cached 12 h.

/**
 * NOAA and SILSO publish the sunspot number on the version 2 scale (2015). The
 * ITU ionospheric maps are linear in the older version 1, and Rec. ITU-R
 * P.371-9 (Annex 1, eq. 2) prescribes Rv1 = Rv2 x 0.6.
 */
export const SSN_V2_TO_V1 = 0.6;

const PRED = 'https://services.swpc.noaa.gov/json/solar-cycle/predicted-solar-cycle.json';
const OBS = 'https://services.swpc.noaa.gov/json/solar-cycle/observed-solar-cycle-indices.json';
const KEY = 'hfprop-ssn-v1';

async function getJson(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

function num(...vals) {
  for (const v of vals) {
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return null;
}

async function loadTables() {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || 'null');
    const ttl = c && (c.ttl || 12 * 3600e3);
    if (c && Date.now() - c.t < ttl) return c;
  } catch { /* ignore */ }
  const [pred, obs] = await Promise.allSettled([getJson(PRED), getJson(OBS)]);
  const table = {};
  if (obs.status === 'fulfilled' && Array.isArray(obs.value)) {
    for (const e of obs.value) {
      const tag = String(e['time-tag'] || e.time_tag || '').slice(0, 7);
      const s = num(e.smoothed_ssn);
      if (tag && s !== null) table[tag] = { ssn: s, src: 'observed' };
    }
  }
  if (pred.status === 'fulfilled' && Array.isArray(pred.value)) {
    for (const e of pred.value) {
      const tag = String(e['time-tag'] || e.time_tag || '').slice(0, 7);
      const s = num(e.predicted_ssn, e.predicted_ssn_smoothed);
      if (tag && s !== null && !table[tag]) table[tag] = { ssn: s, src: 'predicted' };
    }
  }
  if (!Object.keys(table).length) throw new Error('NOAA data unavailable');
  // A partial table (one NOAA endpoint failed) is retried soon instead of
  // being trusted for 12 h.
  const complete = pred.status === 'fulfilled' && obs.status === 'fulfilled';
  const c = { t: Date.now(), table, ttl: complete ? 12 * 3600e3 : 15 * 60e3 };
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* ignore */ }
  return c;
}

/**
 * Returns { ssn, v2, src, tag } for year/month, or throws. `ssn` is on the
 * version 1 scale expected by P.533, `v2` is the published value.
 */
export async function ssnFor(year, month) {
  const { table } = await loadTables();
  const entry = (t) => ({ ssn: table[t].ssn * SSN_V2_TO_V1, v2: table[t].ssn, src: table[t].src, tag: t });
  const tag = `${year}-${String(month).padStart(2, '0')}`;
  if (table[tag]) return entry(tag);
  // Nearest available month.
  const tags = Object.keys(table).sort();
  let best = tags[0];
  for (const t of tags) if (t <= tag) best = t;
  return entry(best);
}

/**
 * Parse a month typed by hand: browsers without a native month picker show a
 * plain text field. Accepts "2026-12", "2026/3", "12/2026"… Returns "YYYY-MM"
 * or null. The engine accepts years 1900 to 2100.
 */
export function parseMonth(text) {
  const t = String(text ?? '').trim();
  const ym = t.match(/^(\d{4})[-/. ](\d{1,2})$/), my = t.match(/^(\d{1,2})[-/. ](\d{4})$/);
  if (!ym && !my) return null;
  const [year, month] = (ym ? [ym[1], ym[2]] : [my[2], my[1]]).map(Number);
  if (year < 1900 || year > 2100 || month < 1 || month > 12) return null;
  return `${year}-${String(month).padStart(2, '0')}`;
}
