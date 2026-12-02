/**
 * "الترتيب" — who in a group is keeping up their study, plus the group's weekly goal and "عاشت إيدك" cheers.
 *
 * Privacy rules (docs/permissions.md):
 *   - taking part is opt-in, per group, and can be switched off at any time
 *   - you only see the ranking, the goal's progress and the cheers while you take part yourself
 *   - only the totals below ever leave this file; never the plan, task texts, book names, habits, Quran or adhkar
 *   - a cheer can only go from one taking-part member to another, once a day per person, never to yourself
 *
 * The totals are computed here from each member's synced progress, so a client can't send a ready-made score.
 * (The progress itself is still what that person ticked: this is a friendly board, not an exam.)
 */
import { Env, User, json, fail, readJson } from './http';
import { myRole, can, log } from './groups';

type Days = Record<string, unknown>;
interface Progress {
  daily?: Days; mins?: Days; log?: Days; qlog?: Days; vlog?: Days; hlog?: Days; freeze?: Days;
  adhkar?: { day?: Days }; rest?: { days?: unknown }; todos?: { done?: boolean; doneAt?: string }[];
}
export interface Stats { streak: number; days: number; lessons: number; minutes: number; pages: number; }
export type Metric = 'minutes' | 'lessons' | 'pages' | 'days';
export const METRICS: Metric[] = ['minutes', 'lessons', 'pages', 'days'];

const DAY = 864e5;
const MAX_CHEERS_PER_DAY = 10;
const notFound = () => fail(404, 'not_found', 'المجموعة مو موجودة، أو إنت مو عضو فيها.');
const forbidden = () => fail(403, 'forbidden', 'ما عندك صلاحية لهالشي.');
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {});
/** One day's value, kept inside sane limits whatever the stored JSON says. */
const num = (v: unknown, max: number) => Math.min(max, Math.max(0, Math.floor(Number(v) || 0)));
const sum = (v: unknown, max: number) => num(Object.values(obj(v)).reduce<number>((a, x) => a + num(x, max), 0), max);
const shift = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const dow = (day: string) => new Date(day + 'T00:00:00Z').getUTCDay();
/** The week runs Saturday to Friday. */
export const weekStart = (today: string) => shift(today, -((dow(today) + 1) % 7));

function activeFn(p: Progress) {
  const taskDays = new Set((Array.isArray(p.todos) ? p.todos : []).filter(t => t?.done && t.doneAt).map(t => t.doneAt));
  return (k: string) =>
    Object.values(obj(obj(p.daily)[k])).some(Boolean) ||
    Object.values(obj(obj(p.adhkar?.day)[k])).some(Boolean) ||
    Object.values(obj(obj(p.hlog)[k])).some(Boolean) ||
    sum(obj(p.mins)[k], 1440) > 0 || sum(obj(p.vlog)[k], 100) > 0 ||
    num(obj(p.log)[k], 2000) > 0 || num(obj(p.qlog)[k], 604) > 0 || taskDays.has(k);
}

/** Same definition of an "active day" and of a streak as the app's own summary: rest days and frozen days never break it. */
export function stats(p: Progress, today: string): Stats {
  const active = activeFn(p);
  const restDays = new Set((Array.isArray(p.rest?.days) ? p.rest!.days as unknown[] : []).map(Number).filter(n => n >= 0 && n <= 6));
  const frozen = new Set(Object.entries(obj(p.freeze)).filter(([, v]) => v).map(([k]) => k));
  const bridge = (k: string) => restDays.has(dow(k)) || frozen.has(k);

  let streak = 0;
  // today not done yet doesn't break the streak: count from yesterday in that case
  let k = active(today) || bridge(today) ? today : shift(today, -1);
  for (let i = 0; i < 400; i++, k = shift(k, -1)) {
    if (active(k)) streak++;
    else if (!bridge(k)) break;
  }

  const s: Stats = { streak, days: 0, lessons: 0, minutes: 0, pages: 0 };
  for (let i = 0; i < 7; i++) {
    const d = shift(today, -i);
    if (active(d)) s.days++;
    s.lessons += sum(obj(p.vlog)[d], 100);
    s.minutes += sum(obj(p.mins)[d], 1440);
    s.pages += num(obj(p.log)[d], 2000);
  }
  return s;
}

/** Totals for the current week (Saturday to today), used by the group goal. */
export function weekTotals(p: Progress, today: string): Record<Metric, number> {
  const active = activeFn(p), t: Record<Metric, number> = { minutes: 0, lessons: 0, pages: 0, days: 0 };
  for (let d = weekStart(today); d <= today; d = shift(d, 1)) {
    if (active(d)) t.days++;
    t.lessons += sum(obj(p.vlog)[d], 100);
    t.minutes += sum(obj(p.mins)[d], 1440);
    t.pages += num(obj(p.log)[d], 2000);
  }
  return t;
}

/** The viewer's own calendar date, accepted only when it is within a day of the server's. */
export function todayFrom(url: URL): string {
  const server = new Date().toISOString().slice(0, 10);
  const asked = url.searchParams.get('today') || '';
  return [shift(server, -1), server, shift(server, 1)].includes(asked) ? asked : server;
}

interface Member { id: string; name: string; color: string; data: string | null; updated_at: number | null }
async function sharingMembers(env: Env, gid: string): Promise<Member[]> {
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.display_name AS name, u.color, p.data, p.updated_at
       FROM group_members m JOIN users u ON u.id = m.user_id LEFT JOIN progress p ON p.user_id = u.id
      WHERE m.group_id = ? AND m.share_stats = 1 AND u.approved = 1 AND u.disabled = 0`
  ).bind(gid).all<Member>();
  return results;
}
const parse = (data: string | null): Progress => { try { return obj(JSON.parse(data || '{}')) as Progress; } catch { return {}; } };

async function board(url: URL, env: Env, me: User, gid: string) {
  if (!(await myRole(env, gid, me.id))) return notFound();
  const mine = await env.DB.prepare('SELECT share_stats FROM group_members WHERE group_id = ? AND user_id = ?').bind(gid, me.id).first<{ share_stats: number }>();
  const counts = await env.DB.prepare('SELECT COUNT(*) AS members, SUM(share_stats) AS sharing FROM group_members WHERE group_id = ?').bind(gid).first<{ members: number; sharing: number }>();
  const base = { me: me.id, sharing: !!mine?.share_stats, members: counts?.members ?? 0, taking_part: counts?.sharing ?? 0 };
  const goalRow = await env.DB.prepare('SELECT metric, target FROM group_goals WHERE group_id = ?').bind(gid).first<{ metric: Metric; target: number }>();
  if (!base.sharing) return json({ ...base, goal: goalRow ? { ...goalRow, progress: null } : null, rows: [] });

  const today = todayFrom(url), members = await sharingMembers(env, gid);
  const { results: cheerRows } = await env.DB.prepare(
    'SELECT from_user, to_user, day FROM kudos WHERE group_id = ? AND day >= ?'
  ).bind(gid, shift(today, -6)).all<{ from_user: string; to_user: string; day: string }>();

  let progress = 0;
  const rows = members.map(r => {
    const p = parse(r.data);
    if (goalRow) progress += weekTotals(p, today)[goalRow.metric];
    return {
      id: r.id, name: r.name, color: r.color, updated_at: r.updated_at ?? 0, ...stats(p, today),
      cheers: cheerRows.filter(c => c.to_user === r.id).length,
      cheered: cheerRows.some(c => c.to_user === r.id && c.from_user === me.id && c.day === today),
    };
  });
  const used = cheerRows.filter(c => c.from_user === me.id && c.day === today).length;
  return json({ ...base, rows, cheers_left: Math.max(0, MAX_CHEERS_PER_DAY - used),
    goal: goalRow ? { ...goalRow, progress, contributors: rows.length } : null });
}

/** You can only switch your own participation. */
async function setSharing(req: Request, env: Env, me: User, gid: string) {
  if (!(await myRole(env, gid, me.id))) return notFound();
  const share = (await readJson<{ share?: boolean }>(req))?.share;
  if (typeof share !== 'boolean') return fail(400, 'bad_share', 'اختار: شارك أو لا.');
  await env.DB.prepare('UPDATE group_members SET share_stats = ? WHERE group_id = ? AND user_id = ?').bind(share ? 1 : 0, gid, me.id).run();
  return json({ sharing: share });
}

/** The weekly goal repeats every week until it is changed or removed; only the owner and admins set it. */
async function setGoal(req: Request, env: Env, me: User, gid: string) {
  const role = await myRole(env, gid, me.id);
  if (!role) return notFound();
  if (!can(role, 'set_goal')) return forbidden();
  const b = await readJson<{ metric?: string; target?: number }>(req);
  const metric = METRICS.find(m => m === b?.metric), target = Math.round(Number(b?.target));
  if (!metric || !(target >= 1 && target <= 100000)) return fail(400, 'bad_goal', 'اختار نوع الهدف ورقم منطقي.');
  await env.DB.prepare(
    `INSERT INTO group_goals (group_id, metric, target, set_by, set_at) VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT(group_id) DO UPDATE SET metric = ?2, target = ?3, set_by = ?4, set_at = ?5`
  ).bind(gid, metric, target, me.id, Date.now()).run();
  await log(env, me.id, gid, 'goal_set', null, `${metric}:${target}`);
  return json({ metric, target });
}

async function clearGoal(env: Env, me: User, gid: string) {
  const role = await myRole(env, gid, me.id);
  if (!role) return notFound();
  if (!can(role, 'set_goal')) return forbidden();
  await env.DB.prepare('DELETE FROM group_goals WHERE group_id = ?').bind(gid).run();
  await log(env, me.id, gid, 'goal_clear');
  return json({ ok: true });
}

async function cheer(req: Request, url: URL, env: Env, me: User, gid: string) {
  if (!(await myRole(env, gid, me.id))) return notFound();
  const to = String((await readJson<{ to?: string }>(req))?.to || '');
  if (!to || to === me.id) return fail(400, 'bad_target', 'اختار حدا تاني من الترتيب.');
  const both = await env.DB.prepare('SELECT COUNT(*) AS n FROM group_members WHERE group_id = ? AND share_stats = 1 AND user_id IN (?, ?)').bind(gid, me.id, to).first<{ n: number }>();
  if ((both?.n ?? 0) !== 2) return fail(403, 'not_taking_part', 'التشجيع بين المشاركين بالترتيب بس.');
  const today = todayFrom(url);
  const used = await env.DB.prepare('SELECT COUNT(*) AS n FROM kudos WHERE group_id = ? AND from_user = ? AND day = ?').bind(gid, me.id, today).first<{ n: number }>();
  if ((used?.n ?? 0) >= MAX_CHEERS_PER_DAY) return fail(429, 'too_many', 'وصلت لآخر تشجيعات اليوم، كمّل بكرا.');
  const r = await env.DB.prepare('INSERT OR IGNORE INTO kudos (group_id, from_user, to_user, day, created_at) VALUES (?, ?, ?, ?, ?)').bind(gid, me.id, to, today, Date.now()).run();
  return json({ ok: true, new: !!r.meta.changes });
}

const ID = '([0-9a-f-]{36})';
const ROUTE = new RegExp(`^/api/groups/${ID}/(board|goal|kudos)$`);

export async function boardRoute(req: Request, env: Env, me: User, url: URL): Promise<Response | null> {
  const m = url.pathname.match(ROUTE);
  if (!m) return null;
  const [, gid, what] = m;
  if (what === 'board') return req.method === 'GET' ? board(url, env, me, gid) : req.method === 'PUT' ? setSharing(req, env, me, gid) : null;
  if (what === 'goal') return req.method === 'PUT' ? setGoal(req, env, me, gid) : req.method === 'DELETE' ? clearGoal(env, me, gid) : null;
  return req.method === 'POST' ? cheer(req, url, env, me, gid) : null;
}
