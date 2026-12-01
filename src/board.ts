/**
 * "الترتيب" — who in a group is keeping up their study.
 *
 * Privacy rules (docs/permissions.md):
 *   - taking part is opt-in, per group, and can be switched off at any time
 *   - you only see the ranking while you take part yourself
 *   - only the totals below ever leave this file; never the plan, task texts, book names, Quran or adhkar
 *
 * The totals are computed here from each member's synced progress, so a client can't send a ready-made score.
 * (The progress itself is still what that person ticked: this is a friendly board, not an exam.)
 */
import { Env, User, json, fail, readJson } from './http';
import { myRole } from './groups';

type Days = Record<string, unknown>;
interface Progress { daily?: Days; mins?: Days; log?: Days; qlog?: Days; vlog?: Days; adhkar?: { day?: Days }; todos?: { done?: boolean; doneAt?: string }[]; }
export interface Stats { streak: number; days: number; lessons: number; minutes: number; pages: number; }

const DAY = 864e5;
const notFound = () => fail(404, 'not_found', 'المجموعة مو موجودة، أو إنت مو عضو فيها.');
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {});
/** One day's value, kept inside sane limits whatever the stored JSON says. */
const num = (v: unknown, max: number) => Math.min(max, Math.max(0, Math.floor(Number(v) || 0)));
const sum = (v: unknown, max: number) => num(Object.values(obj(v)).reduce<number>((a, x) => a + num(x, max), 0), max);
const shift = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);

/** Same definition of an "active day" as the app's own summary: anything at all was recorded. */
export function stats(p: Progress, today: string): Stats {
  const taskDays = new Set((Array.isArray(p.todos) ? p.todos : []).filter(t => t?.done && t.doneAt).map(t => t.doneAt));
  const active = (k: string) =>
    Object.values(obj(obj(p.daily)[k])).some(Boolean) ||
    Object.values(obj(obj(p.adhkar?.day)[k])).some(Boolean) ||
    sum(obj(p.mins)[k], 1440) > 0 || sum(obj(p.vlog)[k], 100) > 0 ||
    num(obj(p.log)[k], 2000) > 0 || num(obj(p.qlog)[k], 604) > 0 || taskDays.has(k);

  let streak = 0;
  // today not done yet doesn't break the streak: count from yesterday in that case
  for (let k = active(today) ? today : shift(today, -1); streak < 400 && active(k); k = shift(k, -1)) streak++;

  const s: Stats = { streak, days: 0, lessons: 0, minutes: 0, pages: 0 };
  for (let i = 0; i < 7; i++) {
    const k = shift(today, -i);
    if (active(k)) s.days++;
    s.lessons += sum(obj(p.vlog)[k], 100);
    s.minutes += sum(obj(p.mins)[k], 1440);
    s.pages += num(obj(p.log)[k], 2000);
  }
  return s;
}

/** The viewer's own calendar date, accepted only when it is within a day of the server's. */
function todayFrom(url: URL): string {
  const server = new Date().toISOString().slice(0, 10);
  const asked = url.searchParams.get('today') || '';
  return [shift(server, -1), server, shift(server, 1)].includes(asked) ? asked : server;
}

async function board(url: URL, env: Env, me: User, gid: string) {
  if (!(await myRole(env, gid, me.id))) return notFound();
  const mine = await env.DB.prepare('SELECT share_stats FROM group_members WHERE group_id = ? AND user_id = ?').bind(gid, me.id).first<{ share_stats: number }>();
  const counts = await env.DB.prepare('SELECT COUNT(*) AS members, SUM(share_stats) AS sharing FROM group_members WHERE group_id = ?').bind(gid).first<{ members: number; sharing: number }>();
  const base = { me: me.id, sharing: !!mine?.share_stats, members: counts?.members ?? 0, taking_part: counts?.sharing ?? 0 };
  if (!base.sharing) return json({ ...base, rows: [] });

  const { results } = await env.DB.prepare(
    `SELECT u.id, u.display_name AS name, u.color, p.data, p.updated_at
       FROM group_members m JOIN users u ON u.id = m.user_id LEFT JOIN progress p ON p.user_id = u.id
      WHERE m.group_id = ? AND m.share_stats = 1 AND u.approved = 1 AND u.disabled = 0`
  ).bind(gid).all<{ id: string; name: string; color: string; data: string | null; updated_at: number | null }>();

  const today = todayFrom(url);
  const rows = results.map(r => {
    let p: Progress = {};
    try { p = obj(JSON.parse(r.data || '{}')) as Progress; } catch { /* unreadable copy counts as empty */ }
    return { id: r.id, name: r.name, color: r.color, updated_at: r.updated_at ?? 0, ...stats(p, today) };
  });
  return json({ ...base, rows });
}

/** You can only switch your own participation. */
async function setSharing(req: Request, env: Env, me: User, gid: string) {
  if (!(await myRole(env, gid, me.id))) return notFound();
  const share = (await readJson<{ share?: boolean }>(req))?.share;
  if (typeof share !== 'boolean') return fail(400, 'bad_share', 'اختار: شارك أو لا.');
  await env.DB.prepare('UPDATE group_members SET share_stats = ? WHERE group_id = ? AND user_id = ?').bind(share ? 1 : 0, gid, me.id).run();
  return json({ sharing: share });
}

const ROUTE = /^\/api\/groups\/([0-9a-f-]{36})\/board$/;

export async function boardRoute(req: Request, env: Env, me: User, url: URL): Promise<Response | null> {
  const m = url.pathname.match(ROUTE);
  if (!m) return null;
  if (req.method === 'GET') return board(url, env, me, m[1]);
  if (req.method === 'PUT') return setSharing(req, env, me, m[1]);
  return null;
}
