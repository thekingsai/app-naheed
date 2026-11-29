// The AI Doctors' running summary: the Today to-do list, Needs attention, Going well, the Focus page and
// the visit questions. The page ships with a summary written on 1 Nov 2026; this keeps it current by having
// the AI Doctors re-read her record plus every document that arrived since, and saving the result.
import crypto from 'node:crypto';
import { readEncrypted } from '@/lib/vault';
import { db } from '@/lib/db';
import { src } from '@/lib/share';
import { uploadsBlock } from '@/lib/reader';

const KEY = 'summary:latest';
const LOCK = 'summary:running';
const BASE = '2026-11-01';        // the built-in summary covers records up to here
const MODEL = 'claude-opus-5-5';
const MAX_DOCS = 12;              // newest documents sent in full; older ones go in as their read-out
const ST = new Set(['bad', 'warn', 'good', 'chk', 'focus', 'none']);
const ICONS = new Set(['i-alert', 'i-bone', 'i-cal', 'i-drop', 'i-eye', 'i-file', 'i-heart', 'i-kidney', 'i-lab', 'i-lung', 'i-person', 'i-pill', 'i-scale', 'i-scan', 'i-search', 'i-steth', 'i-target', 'i-thy']);

export async function getSummary() {
  try { const r = await db('kv_get', { key: KEY }); return r?.value ? JSON.parse(r.value) : null; } catch { return null; }
}

// What the app shows now: the last saved summary, else the one built into the page.
async function currentSummary() {
  const s = await getSummary();
  if (s) return s;
  const { d } = src();
  return { at: BASE, todo: d.todo, concerns: d.concerns, good: d.good, focus: d.focus?.active, visits: d.visits };
}

const age = () => { const n = new Date(), b = new Date('1953-11-08'); let a = n.getFullYear() - b.getFullYear(); if (n < new Date(n.getFullYear(), 10, 8)) a--; return a; };
const today = () => new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/New_York' });

function apptBlock(list) {
  const live = (list || []).filter((a) => !a.deleted);
  return live.length ? 'APPOINTMENTS IN THE APP (booked visits; these are current):\n' + live.map((a) => `- ${a.date}${a.time ? ' ' + a.time : ''} · ${a.kind}${a.place ? ' · ' + a.place : ''}${a.dr ? ' · ' + a.dr : ''}${a.reason ? ' · for: ' + a.reason : ''}`).join('\n') : 'APPOINTMENTS IN THE APP: none booked.';
}

// New documents: confirmed (or awaiting a check), hers, added since the built-in summary.
function newDocs(uploads) {
  return (uploads || []).filter((u) => u.ai && ['confirmed', 'review'].includes(u.status) && u.ai.is_naheed !== 'no'
    && (String(u.created_at).slice(0, 10) >= BASE || (u.ai.date || '') >= '2026-10-27'))
    .sort((a, b) => String(b.ai.date || b.created_at).localeCompare(String(a.ai.date || a.created_at)));
}

function fingerprint(docs, appts) {
  return crypto.createHash('sha1').update(JSON.stringify([docs.map((u) => [u.id, u.status, u.ai?.read_at]), (appts || []).filter((a) => !a.deleted).map((a) => [a.id, a.date, a.time, a.kind])])).digest('hex').slice(0, 16);
}

// ---------- the three requests ----------
const RULES = (n) => `You are the app's AI Doctors, keeping the family's summary of Naheed Saif (${n}, born 8 Nov 1953) current. Her complete record is in the system prompt; the documents that arrived since the summary was last written are attached in full in the message, with the app's appointments and the CURRENT SUMMARY as the app shows it today.
The record's section "Dashboard analysis (app-generated)" is an older copy of the summary; the CURRENT SUMMARY below supersedes it.
Rules:
- Never invent a value, date, medicine, dose, name or decision. Use only her record and the attached documents. If something isn't on record, say so.
- Attribute what her real doctors said or decided to them by name and date (e.g. "Dr. Iguchi, 9 Nov"). "Her doctor" means only her real clinicians; you are "the AI Doctors".
- Don't tell her to start, stop or change a medicine; frame those as questions for her doctor.
- Today is ${today()}. Anything dated before today is past: rewrite "on Thu 5 Nov" style future wording into what actually happened, and drop to-dos that are done or overtaken.
- Plain English for her sons, short, calm and specific, with the clinical term in brackets only where useful. Keep the app's existing style and length. No markdown inside strings.
- Item links ("t" and "refs") may only use these ids: lab tests ${'{TESTS}'}; scans ${'{SCANS}'}; "focus" for the Focus issue; "day:YYYY-MM-DD" for a visit or lab day that exists in her record; "up:<id>" for one of the attached documents (ids given with each). Use "" when nothing fits.
- Return ONLY one JSON object, no other text.`;

const ASK_OVERVIEW = `Update the Today and Insights summary. Return:
{
 "changes": ["up to 10 short lines on what you changed from the CURRENT SUMMARY and why, each citing the document and date"],
 "todo": {"title": "e.g. 4 things before 15 December (count the items; name the next booked visit date)", "items": [{"st": "bad|warn", "when": "Overdue | By 15 Dec | 15 Dec", "sub": "2-3 words, e.g. primary care", "what": "short action", "why": "one short line from her record", "t": "link id or empty"}]},
 "concerns": [{"t": "link id", "w": "short title", "d": "one line with the key numbers and dates", "b": ["2 to 4 short bullet sentences"], "st": "focus|bad|warn|chk", "stl": "1-2 word label e.g. Focus, Overdue, Concern, Ask now, Watch, Follow up", "icon": "one of i-target i-heart i-lung i-pill i-lab i-bone i-person i-drop i-search i-scan i-steth i-alert i-eye i-kidney i-thy"}],
 "good": [{"t": "link id", "w": "short title", "d": "one line with numbers and date"}]
}
Order concerns most important first; keep the Focus issue first with st "focus" and t "focus". 3 to 6 to-do items, at most 12 concerns, at most 14 going-well items. Keep items that are still true (update their wording and dates), remove ones that are resolved or overtaken, add what the new documents raise.`;

const ASK_FOCUS = `Update the Focus page (the CURRENT SUMMARY's "focus" object) with what the attached documents add. Return {"focus": {...}} with exactly the same keys and value types as the current one:
id (keep it), title, since, status ("Active" unless her doctors have closed it), updated ("${'{TODAY_SHORT}'}"), facts (4 to 6 short strings: where things stand now), whatsnew (put ONE new entry first, {"date": "${'{TODAY_SHORT}'}", "text": "what the new documents changed, citing them"}, then keep the earlier entries), standing ([{k, v}] 3 to 4: most likely cause, reassuring, still unknown), timeline ([{date, text, src}] chronological, add the new events, src = a link id or ""), links ([{lvl, st, title, text, refs}] keep, update or drop as the new findings require; st is bad|warn|chk), options ([{title, text, her}] the treatment options as they stand now, including what her doctors have decided), home (strings: practical things at home), warnings ({call911: [strings], today: [strings]} keep their meaning; adjust only if the new findings require), questions (strings: questions for her next relevant visit), web (keep as is).
Correct anything in the current page that the new documents show is out of date or wrong.`;

const ASK_VISITS = `Update the visit question lists (the CURRENT SUMMARY's "visits"). Return {"visits": [...]}, one entry per upcoming booked visit (soonest first), then any visit that her doctors want but that isn't booked yet (iso ""). Booked visits are those in APPOINTMENTS IN THE APP, the current summary's booked visits, and any future appointment that an attached document lists with a date (for each of these give that document's id in "src"). Drop visits that are in the past. Each:
{"id": "short id, reuse the current one where it is the same visit (pcp, rheum, cardio, lung ...)", "iso": "YYYY-MM-DD or empty if not booked", "src": "up:<id> of the attached document that lists this appointment, else empty", "when": "e.g. Tue 15 Dec 2026 · 9:00 am, or To book", "name": "e.g. Primary care", "who": "doctor or practice", "where": "place or empty", "type": "e.g. Check-up, Return visit, To book", "icon": "one of i-steth i-heart i-lung i-target i-bone i-person i-lab i-scan", "purpose": "2 sentences: what this visit needs to settle now, with dates", "prep": ["2 to 4 things to bring or check"], "qs": [{"t": "1-2 word topic", "p": 1 or 0 (1 = most important), "q": "the question", "why": "one or two lines from her record with dates", "refs": ["link ids"]}]}
4 to 8 questions for booked visits, 2 to 4 for visits to book. Make them reflect the new documents (for example what the spine, pain and primary-care notes decided), and don't repeat questions that those visits already answered.`;

function payload(cur) {
  return JSON.stringify({ written: cur.at, todo: cur.todo, concerns: cur.concerns, good: cur.good, focus: cur.focus, visits: cur.visits });
}

async function call(key, system, content, ask, max) {
  try { return await call1(key, system, content, ask, max); }
  catch (e) { if (!/JSON|Unexpected|Expected/i.test(e?.message || '')) throw e; return call1(key, system, content, ask + '\nReturn strictly valid JSON: escape any double quotes inside text values.', max); }
}
async function call1(key, system, content, ask, max) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: MODEL, max_tokens: max, system, messages: [{ role: 'user', content: [...content, { type: 'text', text: ask }] }] }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message || `Model error ${r.status}`);
  const t = (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
  const m = t.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('No JSON returned');
  return JSON.parse(m[0]);
}

// ---------- checking what comes back ----------
const S = (v, n = 400) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const A = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);

function linker(docs) {
  const { d, r } = src();
  const ok = new Set([...d.tests.map((t) => t.id), ...d.scans.map((s) => s.id), 'focus', ...docs.map((u) => 'up:' + u.id)]);
  const days = new Set([...Object.keys(r.visits || {}), ...Object.keys(r.labs || {}), ...Object.keys(r.labcorp || {})]);
  return (x) => { const v = S(x, 60); return ok.has(v) || (v.startsWith('day:') && days.has(v.slice(4))) ? v : ''; };
}

function cleanOverview(o, link) {
  const todo = o?.todo || {};
  const items = A(todo.items, 6).map((x) => ({ st: ['bad', 'warn'].includes(x?.st) ? x.st : 'warn', when: S(x?.when, 30), sub: S(x?.sub, 30), what: S(x?.what, 80), why: S(x?.why, 220), t: link(x?.t) })).filter((x) => x.what);
  const concerns = A(o?.concerns, 12).map((c) => {
    const b = A(c?.b, 5).map((x) => S(x, 400)).filter(Boolean);
    return { t: link(c?.t), w: S(c?.w, 80), d: S(c?.d, 200), b, m: b.join(' '), st: ['focus', 'bad', 'warn', 'chk'].includes(c?.st) ? c.st : 'warn', stl: S(c?.stl, 20) || 'Watch', icon: ICONS.has(c?.icon) ? c.icon : 'i-alert' };
  }).filter((c) => c.w);
  const good = A(o?.good, 14).map((g) => ({ t: link(g?.t), w: S(g?.w, 80), d: S(g?.d, 200) })).filter((g) => g.w);
  if (items.length < 1 || concerns.length < 3 || good.length < 3) throw new Error('Summary came back incomplete');
  return { changes: A(o?.changes, 10).map((x) => S(x, 300)).filter(Boolean), todo: { title: S(todo.title, 60) || `${items.length} things to do`, items }, concerns, good };
}

function cleanFocus(f, cur, link) {
  if (!f || typeof f !== 'object' || !cur) throw new Error('No focus returned');
  const strs = (v, n, m = 400) => A(v, n).map((x) => S(x, m)).filter(Boolean);
  const out = {
    id: cur.id, title: S(f.title, 90) || cur.title, since: S(f.since, 40) || cur.since, status: S(f.status, 20) || cur.status, updated: S(f.updated, 20) || cur.updated,
    facts: strs(f.facts, 6, 200),
    whatsnew: A(f.whatsnew, 8).map((x) => ({ date: S(x?.date, 20), text: S(x?.text, 600) })).filter((x) => x.text),
    standing: A(f.standing, 4).map((x) => ({ k: S(x?.k, 40), v: S(x?.v, 700) })).filter((x) => x.k && x.v),
    timeline: A(f.timeline, 16).map((x) => ({ date: S(x?.date, 20), text: S(x?.text, 400), src: link(x?.src) })).filter((x) => x.text),
    links: A(f.links, 10).map((x) => ({ lvl: S(x?.lvl, 24), st: ['bad', 'warn', 'chk', 'good'].includes(x?.st) ? x.st : 'warn', title: S(x?.title, 120), text: S(x?.text, 700), refs: A(x?.refs, 6).map(link).filter(Boolean) })).filter((x) => x.title),
    options: A(f.options, 7).map((x) => ({ title: S(x?.title, 80), text: S(x?.text, 600), her: S(x?.her, 600) })).filter((x) => x.title),
    home: strs(f.home, 10, 300),
    warnings: { call911: strs(f.warnings?.call911, 4, 400), today: strs(f.warnings?.today, 9, 300) },
    questions: strs(f.questions, 10, 400),
    web: cur.web,
  };
  if (out.facts.length < 2 || out.timeline.length < 3 || !out.standing.length || !out.warnings.call911.length) throw new Error('Focus came back incomplete');
  return out;
}

function cleanVisits(v, link) {
  const out = A(v, 8).map((x) => ({
    id: S(x?.id, 20).replace(/[^\w-]/g, '') || 'v' + Math.random().toString(36).slice(2, 6),
    iso: /^\d{4}-\d\d-\d\d$/.test(x?.iso || '') ? x.iso : '', src: String(link(x?.src)).startsWith('up:') ? link(x?.src) : '', when: S(x?.when, 40), name: S(x?.name, 40), who: S(x?.who, 80), where: S(x?.where, 120), type: S(x?.type, 30),
    icon: ICONS.has(x?.icon) ? x.icon : 'i-steth', ac: '', purpose: S(x?.purpose, 500), prep: A(x?.prep, 5).map((p) => S(p, 200)).filter(Boolean),
    qs: A(x?.qs, 8).map((q) => ({ t: S(q?.t, 24), p: q?.p ? 1 : 0, q: S(q?.q, 400), why: S(q?.why, 500), refs: A(q?.refs, 5).map(link).filter(Boolean) })).filter((q) => q.q),
  })).filter((x) => x.name && x.qs.length);
  if (!out.length) throw new Error('No visits returned');
  const seen = new Set();
  return out.filter((x) => (seen.has(x.id) ? false : seen.add(x.id)));
}

// ---------- the run ----------
export async function refreshSummary({ by = 'Nightly check', force = false } = {}) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { error: 'The server has no API key.' };
  const lock = await db('kv_get', { key: LOCK }).catch(() => null);
  if (lock?.value && Date.now() - Date.parse(lock.value) < 15 * 60e3) return { busy: true };
  const [uploads, appts] = await Promise.all([db('upload_list', {}).catch(() => []), db('appt_list', {}).catch(() => [])]);
  const docs = newDocs(uploads);
  const hash = fingerprint(docs, appts);
  const cur = await currentSummary();
  if (!force && cur.hash === hash) return { skipped: true, reason: 'Nothing new since the last summary', at: cur.at };
  await db('kv_set', { key: LOCK, value: new Date().toISOString() });
  try {
    const { d } = src();
    const full = docs.slice(0, MAX_DOCS);
    const files = await Promise.all(full.map((u) => db('upload_get', { id: u.id }).catch(() => null)));
    const content = [];
    full.forEach((u, i) => {
      const f = files[i]; if (!f?.data) return;
      const data = String(f.data).replace(/\s+/g, '');
      const head = { type: 'text', text: `ATTACHED DOCUMENT id up:${u.id} · ${u.ai.title} · ${u.ai.date || ''} · ${u.ai.source || ''}` };
      if (f.mime === 'application/pdf') content.push(head, { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } });
      else if (f.mime === 'text/plain') content.push(head, { type: 'text', text: Buffer.from(data, 'base64').toString('utf8').slice(0, 60000) });
    });
    content.push({ type: 'text', text: uploadsBlock(uploads) + '\n\n' + apptBlock(appts) + '\n\nCURRENT SUMMARY (what the app shows now):\n' + payload(cur), cache_control: { type: 'ephemeral', ttl: '1h' } });
    const rules = RULES(age()).replace('{TESTS}', d.tests.map((t) => t.id).join(' ')).replace('{SCANS}', d.scans.map((s) => s.id).join(' '));
    const system = [{ type: 'text', text: "NAHEED'S COMPLETE RECORD:\n" + readEncrypted('ask-context.txt.enc').toString() + '\n\n' + rules, cache_control: { type: 'ephemeral', ttl: '1h' } }];
    const link = linker(docs);
    const short = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/New_York' });
    // overview first (it writes the cache), then the Focus page and the visit questions together
    const ov = cleanOverview(await call(key, system, content, ASK_OVERVIEW, 9000), link);
    const [fo, vi] = await Promise.allSettled([
      call(key, system, content, ASK_FOCUS.replaceAll('{TODAY_SHORT}', short), 16000).then((o) => cleanFocus(o.focus, cur.focus, link)),
      call(key, system, content, ASK_VISITS, 12000).then((o) => cleanVisits(o.visits, link)),
    ]);
    const out = {
      at: new Date().toISOString(), by, model: MODEL, hash,
      sources: docs.map((u) => ({ id: u.id, title: u.ai.title, date: u.ai.date })),
      ...ov,
      focus: fo.status === 'fulfilled' ? fo.value : cur.focus,
      visits: vi.status === 'fulfilled' ? vi.value : cur.visits,
      partial: [fo.status === 'rejected' && 'focus: ' + fo.reason?.message, vi.status === 'rejected' && 'visits: ' + vi.reason?.message].filter(Boolean),
    };
    await db('kv_set', { key: KEY, value: JSON.stringify(out) });
    return { ok: true, at: out.at, changes: out.changes, partial: out.partial, docs: docs.length };
  } catch (e) {
    console.error('[summary]', e?.message);
    return { error: e?.message || 'unknown error' };
  } finally {
    await db('kv_del', { key: LOCK }).catch(() => {});
  }
}
