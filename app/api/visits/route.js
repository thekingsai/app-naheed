// Booked visits the AI Doctors found in her MedStar documents (each names the document it came from),
// for Naheed's own view; the family page gets them with the full summary.
import { getRole } from '@/lib/session';
import { json, deny } from '@/lib/http';
import { getSummary } from '@/lib/summary';
export const runtime = 'nodejs';

export async function GET() {
  if (!(await getRole())) return deny();
  const s = await getSummary();
  const today = new Date().toISOString().slice(0, 10);
  return json((s?.visits || []).filter((v) => v.iso && v.iso >= today && String(v.src || '').startsWith('up:'))
    .map((v) => ({ k: v.id, date: v.iso, when: v.when, kind: v.name, dr: v.who, place: v.where })));
}
