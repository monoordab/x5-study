/**
 * Share packs (برنامج مشارَك): a person picks some of their habits, adhkar and books, gets a link/code, and anyone
 * signed in (and approved) can preview it and add it to their own plan. The server stores a cleaned snapshot, never the
 * owner's progress. Only the owner can list or delete their packs; the preview shows the owner's display name only.
 */
import { Env, User, json, fail, readJson, randomCode } from './http';

const MAX_PACKS = 20;
const clean = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, '').trim().slice(0, max);
const int = (v: unknown, lo: number, hi: number, d: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

interface Pack { habits: any[]; adhkar: any[]; books: any[] }

/** Keeps only the known fields, with limits. Returns null when the pack would be empty. */
export function cleanPack(b: any): Pack | null {
  const habits = (Array.isArray(b?.habits) ? b.habits : []).slice(0, 20).map((h: any) => {
    const name = clean(h?.name, 40); if (!name) return null;
    const freq = ['daily', 'days', 'weekly'].includes(h?.freq) ? h.freq : 'daily';
    const days = freq === 'days' ? [...new Set<number>((Array.isArray(h?.days) ? h.days : []).filter((d: unknown) => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6))] : [];
    return { name, freq: freq === 'days' && !days.length ? 'daily' : freq, days, times: int(h?.times, 1, 6, 3), target: int(h?.target, 1, 20, 1) };
  }).filter(Boolean);
  const adhkar = (Array.isArray(b?.adhkar) ? b.adhkar : []).slice(0, 30).map((a: any) => {
    const text = clean(a?.text, 1000); return text ? { text, target: int(a?.target, 1, 1000, 1) } : null;
  }).filter(Boolean);
  const books = (Array.isArray(b?.books) ? b.books : []).slice(0, 20).map((k: any) => {
    const title = clean(k?.title, 120); return title ? { title, author: clean(k?.author, 80), total: int(k?.total, 1, 5000, 100) } : null;
  }).filter(Boolean);
  return habits.length || adhkar.length || books.length ? { habits, adhkar, books } : null;
}

export async function sharesRoute(req: Request, env: Env, me: User, path: string): Promise<Response | null> {
  if (!path.startsWith('/api/shares')) return null;
  const route = `${req.method} ${path}`;
  const one = path.match(/^\/api\/shares\/([A-Za-z0-9]{6,32})$/);

  if (route === 'GET /api/shares') {
    const { results } = await env.DB.prepare('SELECT code, title, created_at FROM shares WHERE user_id = ? ORDER BY created_at DESC').bind(me.id).all();
    return json({ shares: results });
  }
  if (route === 'POST /api/shares') {
    const b = await readJson<any>(req, 64 * 1024);
    const pack = b && cleanPack(b);
    if (!pack) return fail(400, 'empty_pack', 'اختار شي واحد على الأقل (عادة، ذكر أو كتاب).');
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM shares WHERE user_id = ?').bind(me.id).first<{ n: number }>();
    if ((n?.n || 0) >= MAX_PACKS) return fail(400, 'too_many', 'وصلت للحد الأقصى من الروابط، احذف واحد قديم.');
    const code = randomCode(10), title = clean(b.title, 60) || 'برنامجي';
    await env.DB.prepare('INSERT INTO shares (code, user_id, title, payload, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(code, me.id, title, JSON.stringify(pack), Date.now()).run();
    return json({ code, title }, 201);
  }
  if (one && req.method === 'GET') {
    const r = await env.DB.prepare('SELECT s.title, s.payload, u.display_name FROM shares s JOIN users u ON u.id = s.user_id WHERE s.code = ?')
      .bind(one[1]).first<{ title: string; payload: string; display_name: string }>();
    if (!r) return fail(404, 'not_found', 'الرابط مو صحيح أو انحذف.');
    return json({ title: r.title, from: r.display_name, ...JSON.parse(r.payload) });
  }
  if (one && req.method === 'DELETE') {
    await env.DB.prepare('DELETE FROM shares WHERE code = ? AND user_id = ?').bind(one[1], me.id).run();
    return json({ ok: true });
  }
  return fail(404, 'not_found', 'Not found.');
}
