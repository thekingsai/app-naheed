// Nightly, after the portal check: if new documents or appointments arrived, the AI Doctors update the summary.
import crypto from 'node:crypto';
import { json } from '@/lib/http';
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
  return json(await refreshSummary({ by: 'Nightly check' }));
}
