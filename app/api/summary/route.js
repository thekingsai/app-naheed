// The AI Doctors' running summary (to-do list, Needs attention, Going well, Focus, visit questions).
// GET: the latest saved summary for the family page. POST: Imran or Salman ask for a refresh now.
import { getRole, getWho } from '@/lib/session';
import { json, deny } from '@/lib/http';
import { getSummary, refreshSummary } from '@/lib/summary';

export const runtime = 'nodejs';
export const maxDuration = 800;

export async function GET() {
  if ((await getRole()) !== 'family') return deny();
  return json(await getSummary());
}

export async function POST(req) {
  if ((await getRole()) !== 'family') return deny();
  const who = await getWho();
  if (!['Imran', 'Salman'].includes(who)) return json({ error: 'Only Imran or Salman can ask for this.' }, 403);
  const { force = false } = await req.json().catch(() => ({}));
  const r = await refreshSummary({ by: who, force: !!force });
  return json(r, r.error ? 502 : 200);
}
