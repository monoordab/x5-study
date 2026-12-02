/**
 * ختمة جماعية — a group splits the Quran into 30 parts (juz'). Each member takes parts for themselves and ticks them off.
 * Rules (docs/permissions.md): owner/admins start and delete a khatma; anyone in the group can take a free part for
 * themselves (at most MAX_OPEN at a time) and mark their own part done; nobody can take or finish a part in someone
 * else's name; owner/admins can free a part somebody took but hasn't finished.
 */
import { Env, User, json, fail, readJson, cleanName } from './http';
import { myRole, can, log, GroupRole } from './groups';

const MAX_OPEN_KHATMAS = 3, MAX_OPEN_PARTS = 5;
const notFound = () => fail(404, 'not_found', 'الختمة مو موجودة، أو إنت مو بمجموعتها.');
const forbidden = () => fail(403, 'forbidden', 'ما عندك صلاحية لهالشي.');

interface Khatma { id: string; group_id: string; title: string; created_by: string; status: 'open' | 'complete'; }

async function load(env: Env, me: User, id: string): Promise<{ k: Khatma; role: GroupRole } | Response> {
  const k = await env.DB.prepare('SELECT id, group_id, title, created_by, status FROM khatmas WHERE id = ?').bind(id).first<Khatma>();
  if (!k) return notFound();
  const role = await myRole(env, k.group_id, me.id);
  return role ? { k, role } : notFound();
}

async function list(env: Env, me: User, gid: string) {
  if (!(await myRole(env, gid, me.id))) return fail(404, 'not_found', 'المجموعة مو موجودة، أو إنت مو عضو فيها.');
  const { results } = await env.DB.prepare(
    `SELECT k.id, k.title, k.status, k.created_at,
            (SELECT COUNT(*) FROM khatma_parts p WHERE p.khatma_id = k.id AND p.done = 1) AS done,
            (SELECT COUNT(*) FROM khatma_parts p WHERE p.khatma_id = k.id AND p.user_id IS NOT NULL) AS taken,
            (SELECT COUNT(*) FROM khatma_parts p WHERE p.khatma_id = k.id AND p.user_id = ? AND p.done = 0) AS mine
       FROM khatmas k WHERE k.group_id = ? ORDER BY CASE k.status WHEN 'open' THEN 0 ELSE 1 END, k.created_at DESC LIMIT 12`
  ).bind(me.id, gid).all();
  return json({ khatmas: results });
}

async function create(req: Request, env: Env, me: User, gid: string) {
  const role = await myRole(env, gid, me.id);
  if (!role) return fail(404, 'not_found', 'المجموعة مو موجودة، أو إنت مو عضو فيها.');
  if (!can(role, 'manage_khatma')) return forbidden();
  const open = await env.DB.prepare("SELECT COUNT(*) AS n FROM khatmas WHERE group_id = ? AND status = 'open'").bind(gid).first<{ n: number }>();
  if ((open?.n ?? 0) >= MAX_OPEN_KHATMAS) return fail(409, 'too_many', `أكتر شي ${MAX_OPEN_KHATMAS} ختمات مفتوحة بنفس الوقت.`);
  const title = cleanName((await readJson<{ title?: string }>(req))?.title) || 'ختمة';
  const id = crypto.randomUUID(), now = Date.now();
  const stmts = [env.DB.prepare('INSERT INTO khatmas (id, group_id, title, created_by, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, gid, title, me.id, now)];
  for (let juz = 1; juz <= 30; juz++) stmts.push(env.DB.prepare('INSERT INTO khatma_parts (khatma_id, juz) VALUES (?, ?)').bind(id, juz));
  await env.DB.batch(stmts);
  await log(env, me.id, gid, 'khatma_create', null, title);
  return json({ id }, 201);
}

async function detail(env: Env, me: User, id: string) {
  const l = await load(env, me, id); if (l instanceof Response) return l;
  const { results: parts } = await env.DB.prepare('SELECT juz, user_id, done FROM khatma_parts WHERE khatma_id = ? ORDER BY juz').bind(id).all();
  const { results: members } = await env.DB.prepare(
    'SELECT u.id, u.display_name AS name, u.color FROM group_members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ?'
  ).bind(l.k.group_id).all();
  return json({ khatma: l.k, me: me.id, myRole: l.role, canManage: can(l.role, 'manage_khatma') || l.k.created_by === me.id, parts, members });
}

/** Take a free part; take back your own unfinished part; owner/admins can free anyone's unfinished part. */
async function claim(env: Env, me: User, id: string, juz: number) {
  const l = await load(env, me, id); if (l instanceof Response) return l;
  const p = await env.DB.prepare('SELECT user_id, done FROM khatma_parts WHERE khatma_id = ? AND juz = ?').bind(id, juz).first<{ user_id: string | null; done: number }>();
  if (!p) return fail(404, 'not_found', 'الجزء مو موجود.');
  if (p.done) return fail(409, 'done', 'هالجزء خلص.');
  if (!p.user_id) {
    if (l.k.status !== 'open') return fail(409, 'closed', 'الختمة خلصت.');
    const mine = await env.DB.prepare('SELECT COUNT(*) AS n FROM khatma_parts WHERE khatma_id = ? AND user_id = ? AND done = 0').bind(id, me.id).first<{ n: number }>();
    if ((mine?.n ?? 0) >= MAX_OPEN_PARTS) return fail(409, 'too_many', `خلّص أجزاءك أول (لحد ${MAX_OPEN_PARTS} بنفس الوقت).`);
    const r = await env.DB.prepare('UPDATE khatma_parts SET user_id = ?, claimed_at = ? WHERE khatma_id = ? AND juz = ? AND user_id IS NULL').bind(me.id, Date.now(), id, juz).run();
    if (!r.meta.changes) return fail(409, 'taken', 'حدا تاني أخده.');
    return json({ ok: true, taken: true });
  }
  if (p.user_id !== me.id && !can(l.role, 'manage_khatma')) return fail(409, 'taken', 'حدا تاني أخده.');
  await env.DB.prepare('UPDATE khatma_parts SET user_id = NULL, claimed_at = NULL WHERE khatma_id = ? AND juz = ?').bind(id, juz).run();
  return json({ ok: true, taken: false });
}

/** Only the person who took a part can mark it finished (or undo that). */
async function finish(env: Env, me: User, id: string, juz: number) {
  const l = await load(env, me, id); if (l instanceof Response) return l;
  const p = await env.DB.prepare('SELECT user_id, done FROM khatma_parts WHERE khatma_id = ? AND juz = ?').bind(id, juz).first<{ user_id: string | null; done: number }>();
  if (!p) return fail(404, 'not_found', 'الجزء مو موجود.');
  if (p.user_id !== me.id) return forbidden();
  const done = p.done ? 0 : 1;
  await env.DB.prepare('UPDATE khatma_parts SET done = ?, done_at = ? WHERE khatma_id = ? AND juz = ?').bind(done, done ? Date.now() : null, id, juz).run();
  const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM khatma_parts WHERE khatma_id = ? AND done = 0').bind(id).first<{ n: number }>();
  const status = (left?.n ?? 1) === 0 ? 'complete' : 'open';
  if (status !== l.k.status) {
    await env.DB.prepare('UPDATE khatmas SET status = ? WHERE id = ?').bind(status, id).run();
    if (status === 'complete') await log(env, me.id, l.k.group_id, 'khatma_complete', null, l.k.title);
  }
  return json({ done: !!done, status });
}

async function remove(env: Env, me: User, id: string) {
  const l = await load(env, me, id); if (l instanceof Response) return l;
  if (!(can(l.role, 'manage_khatma') || l.k.created_by === me.id)) return forbidden();
  await env.DB.prepare('DELETE FROM khatmas WHERE id = ?').bind(id).run();
  await log(env, me.id, l.k.group_id, 'khatma_delete', null, l.k.title);
  return json({ ok: true });
}

const ID = '([0-9a-f-]{36})';
type H = (req: Request, env: Env, me: User, m: RegExpMatchArray) => Promise<Response>;
const routes: [string, RegExp, H][] = [
  ['GET', new RegExp(`^/api/groups/${ID}/khatmas$`), (r, e, me, m) => list(e, me, m[1])],
  ['POST', new RegExp(`^/api/groups/${ID}/khatmas$`), (r, e, me, m) => create(r, e, me, m[1])],
  ['GET', new RegExp(`^/api/khatmas/${ID}$`), (r, e, me, m) => detail(e, me, m[1])],
  ['DELETE', new RegExp(`^/api/khatmas/${ID}$`), (r, e, me, m) => remove(e, me, m[1])],
  ['POST', new RegExp(`^/api/khatmas/${ID}/parts/(\\d{1,2})/claim$`), (r, e, me, m) => claim(e, me, m[1], Number(m[2]))],
  ['POST', new RegExp(`^/api/khatmas/${ID}/parts/(\\d{1,2})/done$`), (r, e, me, m) => finish(e, me, m[1], Number(m[2]))],
];

export async function khatmaRoute(req: Request, env: Env, me: User, path: string): Promise<Response | null> {
  for (const [method, re, fn] of routes) {
    if (req.method !== method) continue;
    const m = path.match(re);
    if (m) return fn(req, env, me, m);
  }
  return null;
}
