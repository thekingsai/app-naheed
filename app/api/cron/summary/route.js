// Nightly, after the portal check: if new documents or appointments arrived, the AI Doctors update the summary.
import crypto from 'node:crypto';
import { json } from '@/lib/http';
import { db } from '@/lib/db';
import { refreshSummary } from '@/lib/summary';

export const runtime = 'nodejs';
export const maxDuration = 800;

function allowed(req) {
  const want = process.env.CRON_SECRET || '';
  if (want.length < 16) return false;
  const got = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(got), b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function GET(req) {
  if (!allowed(req)) return json({ error: 'not allowed' }, 401);
  const r = await refreshSummary({ by: 'Nightly check' });
  const result = r.ok ? 'updated' : r.skipped ? 'nothing new' : r.busy ? 'already running' : 'error: ' + (r.error || 'unknown');
  console.log('[cron summary]', result);
  // keep a trace of every nightly check, so "did it run?" has an answer
  await db('kv_set', { key: 'summary:lastcheck', value: JSON.stringify({ at: new Date().toISOString(), result }) }).catch(() => {});
  return json(r);
}
