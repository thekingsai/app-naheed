// Results in new documents join her lab history (same rules as the family page): values from lab reports
// that match one of her tracked tests, and blood pressure and weight from visit notes.
import { src } from '@/lib/share';
import { db } from '@/lib/db';

const MAP = [['hgb', /^(hemoglobin|hgb)\b(?!.*a1c)/i], ['mcv', /^mcv\b/i], ['mch', /^mch$/i], ['wbc', /^(wbc|white blood cell)/i], ['plt', /^platelet/i],
  ['alt', /^(alt|alanine|sgpt)\b/i], ['ast', /^(ast|aspartate|sgot)\b/i], ['egfr', /egfr/i], ['creat', /^creatinine\b(?!.*(urine|ratio|clearance))/i], ['k', /^potassium\b/i],
  ['a1c', /a1c|glycated h|glycohemoglobin/i], ['ldl', /^ldl\b/i], ['hdl', /^hdl\b/i], ['tg', /^triglycer/i], ['ntprobnp', /nt-?\s?pro-?\s?bnp/i], ['tsh', /^tsh\b/i],
  ['vitd', /vitamin d|25-?hydroxy/i], ['b12', /(vitamin )?b-?12\b|cobalamin/i], ['ferritin', /^ferritin/i], ['esr', /^(esr|sed(imentation)? rate)/i], ['igg', /^(igg|immunoglobulin g)\b/i]];
const UNIT = { 'x10e3/ul': 'k/ul', '10*3/ul': 'k/ul', '10e3/ul': 'k/ul', 'thou/ul': 'k/ul', 'uiu/ml': 'miu/l', 'iu/l': 'u/l', 'ml/min/1.73': 'ml/min', 'ml/min/1.73m2': 'ml/min' };
const u = (x) => { const s = String(x || '').toLowerCase().replace(/\s+/g, ''); return UNIT[s] || s; };
const num = (v) => { const m = String(v || '').replace(/,/g, '').match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };
const long = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

let cache = { at: 0, tests: null };
export async function mergedTests() {
  if (cache.tests && Date.now() - cache.at < 60e3) return cache.tests;
  const tests = JSON.parse(JSON.stringify(src().d.tests));
  const T = Object.fromEntries(tests.map((t) => [t.id, t]));
  const add = (t, iso, v) => {
    if (!t || !isFinite(v)) return;
    const ds = long(iso);
    if (t.p.some((p) => p[1] === ds)) return;
    t.p.push([ds, ds, v]);
    t.p.sort((a, b) => (Date.parse(a[1]) || 0) - (Date.parse(b[1]) || 0));
  };
  let ups = [];
  try { ups = await db('upload_list', {}); } catch {}
  for (const x of ups || []) {
    const a = x.ai;
    if (!a || !['confirmed', 'review'].includes(x.status) || a.is_naheed === 'no' || !/^\d{4}-\d\d-\d\d$/.test(a.date || '')) continue;
    if (a.kind === 'lab') for (const v of a.values || []) {
      const hit = MAP.find(([, re]) => re.test(String(v.name || '').trim())); if (!hit) continue;
      const t = T[hit[0]]; if (!t) continue;
      const ut = u(t.unit), uv = u(v.unit);
      if (ut && uv && !(uv.startsWith(ut) || ut.startsWith(uv))) continue;
      add(t, a.date, num(v.value));
    }
    if (a.kind === 'visit') for (const v of a.vitals || []) {
      if (/blood pressure/i.test(v.name)) { const m = String(v.value).match(/(\d{2,3})\s*\/\s*(\d{2,3})/); if (m) { add(T.sbp, a.date, +m[1]); add(T.dbp, a.date, +m[2]); } }
      else if (/weight/i.test(v.name) && T.wt) {
        const lb = String(v.value).match(/(\d+(\.\d+)?)\s*lbs?\b(\s*(\d+)\s*oz)?/i), kg = String(v.value).match(/(\d+(\.\d+)?)\s*kg/i);
        const w = lb ? +lb[1] + (lb[4] ? +lb[4] / 16 : 0) : kg ? +kg[1] * 2.20462 : NaN;
        add(T.wt, a.date, Math.round(w * 10) / 10);
      }
    }
  }
  cache = { at: Date.now(), tests };
  return tests;
}
