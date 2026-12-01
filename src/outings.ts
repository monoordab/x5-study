/**
 * "لمّات" — group plans. Every member of the group can see them, vote, say if they're coming, take an item,
 * add what they paid and comment. The organiser and the group's admins/owner manage the plan itself.
 * The rules are in canOuting(); docs/permissions.md lists them for people.
 */
import { Env, User, json, fail, readJson } from './http';
import { myRole, log, GroupRole } from './groups';

type Status = 'planning' | 'confirmed' | 'cancelled';
interface Outing { id: string; group_id: string; created_by: string; title: string; note: string; currency: string; status: Status; place_id: string | null; time_id: string | null; }

const MAX_OPTIONS = 8, MAX_ITEMS = 40, MAX_COMMENTS = 500, MAX_EXPENSES = 100;
const notFound = () => fail(404, 'not_found', 'اللمّة مو موجودة، أو إنت مو بمجموعتها.');
const forbidden = () => fail(403, 'forbidden', 'ما عندك صلاحية لهالشي.');
const closed = () => fail(409, 'closed', 'اللمّة ملغاية.');

function text(v: unknown, max: number): string | null {
  const s = String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f​-‏‪-‮⁦-⁩]/g, '').trim();
  return s.length >= 1 && s.length <= max ? s : null;
}

/** Who manages an outing: the person who started it, plus the group's owner and admins. */
export function canManage(role: GroupRole | null, me: string, o: Outing): boolean {
  return !!role && (o.created_by === me || role === 'owner' || role === 'admin');
}

async function load(env: Env, me: User, oid: string): Promise<{ o: Outing; role: GroupRole } | Response> {
  const o = await env.DB.prepare('SELECT * FROM outings WHERE id = ?').bind(oid).first<Outing>();
  if (!o) return notFound();
  const role = await myRole(env, o.group_id, me.id);
  if (!role) return notFound();
  return { o, role };
}
const touch = (env: Env, oid: string) => env.DB.prepare('UPDATE outings SET updated_at = ? WHERE id = ?').bind(Date.now(), oid).run();

// ---------- list / create ----------

async function list(env: Env, me: User, gid: string) {
  if (!(await myRole(env, gid, me.id))) return fail(404, 'not_found', 'المجموعة مو موجودة، أو إنت مو عضو فيها.');
  const { results } = await env.DB.prepare(
    `SELECT o.id, o.title, o.status, o.updated_at,
            (SELECT label FROM outing_options WHERE id = o.place_id) AS place,
            (SELECT at FROM outing_options WHERE id = o.time_id) AS time_at,
            (SELECT label FROM outing_options WHERE id = o.time_id) AS time_label,
            (SELECT COUNT(*) FROM outing_rsvp r WHERE r.outing_id = o.id AND r.status = 'going') AS going,
            (SELECT status FROM outing_rsvp r WHERE r.outing_id = o.id AND r.user_id = ?) AS mine
       FROM outings o WHERE o.group_id = ? ORDER BY CASE o.status WHEN 'cancelled' THEN 1 ELSE 0 END, o.updated_at DESC LIMIT 50`
  ).bind(me.id, gid).all();
  return json({ outings: results });
}

async function create(req: Request, env: Env, me: User, gid: string) {
  if (!(await myRole(env, gid, me.id))) return fail(404, 'not_found', 'المجموعة مو موجودة، أو إنت مو عضو فيها.');
  const b = await readJson<{ title?: string; note?: string; currency?: string; places?: string[]; times?: { label?: string; at?: number }[] }>(req);
  const title = text(b?.title, 60);
  if (!title) return fail(400, 'bad_title', 'اكتب اسم للّمّة (لحد 60 حرف).');
  const places = (Array.isArray(b?.places) ? b!.places : []).map(p => text(p, 60)).filter(Boolean).slice(0, MAX_OPTIONS) as string[];
  const times = (Array.isArray(b?.times) ? b!.times : []).map(t => ({ label: text(t?.label, 60), at: Number(t?.at) || null })).filter(t => t.label).slice(0, MAX_OPTIONS);
  const id = crypto.randomUUID(), now = Date.now();
  const stmts = [env.DB.prepare('INSERT INTO outings (id, group_id, created_by, title, note, currency, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, gid, me.id, title, text(b?.note, 500) || '', text(b?.currency, 8) || '', now, now)];
  for (const p of places) stmts.push(env.DB.prepare("INSERT INTO outing_options (id, outing_id, kind, label, created_by, created_at) VALUES (?, ?, 'place', ?, ?, ?)").bind(crypto.randomUUID(), id, p, me.id, now));
  for (const t of times) stmts.push(env.DB.prepare("INSERT INTO outing_options (id, outing_id, kind, label, at, created_by, created_at) VALUES (?, ?, 'time', ?, ?, ?, ?)").bind(crypto.randomUUID(), id, t.label, t.at, me.id, now));
  stmts.push(env.DB.prepare("INSERT INTO outing_rsvp (outing_id, user_id, status, at) VALUES (?, ?, 'going', ?)").bind(id, me.id, now));
  await env.DB.batch(stmts);
  await log(env, me.id, gid, 'outing_create', null, title);
  return json({ id }, 201);
}

/**
 * The one plan to show on the Today screen: across all my groups, the soonest confirmed one that hasn't passed,
 * otherwise the most recently active one still being planned. Plans I said "no" to are left out.
 * Joining group_members on my id is what keeps other groups' plans invisible.
 */
async function upcoming(env: Env, me: User) {
  const now = Date.now();
  const outing = await env.DB.prepare(
    `SELECT o.id, o.group_id, g.name AS group_name, o.title, o.status, t.at AS time_at, t.label AS time_label,
            (SELECT COUNT(*) FROM outing_rsvp x WHERE x.outing_id = o.id AND x.status = 'going') AS going,
            r.status AS mine
       FROM outings o
       JOIN group_members m ON m.group_id = o.group_id AND m.user_id = ?1
       JOIN groups g ON g.id = o.group_id
       LEFT JOIN outing_options t ON t.id = o.time_id
       LEFT JOIN outing_rsvp r ON r.outing_id = o.id AND r.user_id = ?1
      WHERE COALESCE(r.status, '') <> 'no'
        AND ((o.status = 'confirmed' AND (t.at >= ?2 OR (t.at IS NULL AND o.updated_at >= ?3)))
          OR (o.status = 'planning' AND o.updated_at >= ?4))
      ORDER BY (o.status = 'confirmed' AND t.at IS NOT NULL) DESC, t.at ASC, o.updated_at DESC
      LIMIT 1`
  ).bind(me.id, now - 6 * 3600e3, now - 7 * 864e5, now - 30 * 864e5).first();
  return json({ outing: outing ?? null });
}

// ---------- detail ----------

async function detail(env: Env, me: User, oid: string) {
  const l = await load(env, me, oid); if (l instanceof Response) return l;
  const { o, role } = l;
  const q = (sql: string) => env.DB.prepare(sql).bind(oid).all().then(r => r.results);
  const [options, votes, rsvp, items, expenses, comments, members] = await Promise.all([
    q('SELECT id, kind, label, at, created_by FROM outing_options WHERE outing_id = ? ORDER BY kind, COALESCE(at, 0), created_at'),
    q('SELECT v.option_id, v.user_id FROM outing_votes v JOIN outing_options x ON x.id = v.option_id WHERE x.outing_id = ?'),
    q('SELECT user_id, status FROM outing_rsvp WHERE outing_id = ?'),
    q('SELECT id, label, claimed_by, created_by FROM outing_items WHERE outing_id = ? ORDER BY created_at'),
    q('SELECT id, paid_by, amount_cents, note, created_at FROM outing_expenses WHERE outing_id = ? ORDER BY created_at'),
    q('SELECT id, user_id, body, created_at FROM outing_comments WHERE outing_id = ? ORDER BY created_at DESC LIMIT 200'),
    env.DB.prepare('SELECT u.id, u.display_name AS name, u.color, m.role FROM group_members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ?').bind(o.group_id).all().then(r => r.results),
  ]);
  return json({ outing: o, me: me.id, myRole: role, canManage: canManage(role, me.id, o), options, votes, rsvp, items, expenses, comments: comments.reverse(), members });
}

// ---------- organiser actions ----------

async function update(req: Request, env: Env, me: User, oid: string) {
  const l = await load(env, me, oid); if (l instanceof Response) return l;
  if (!canManage(l.role, me.id, l.o)) return forbidden();
  const b = await readJson<{ title?: string; note?: string; currency?: string }>(req);
  const title = b?.title === undefined ? l.o.title : text(b.title, 60);
  if (!title) return fail(400, 'bad_title', 'اكتب اسم للّمّة (لحد 60 حرف).');
  const note = b?.note === undefined ? l.o.note : (text(b.note, 500) || '');
  const currency = b?.currency === undefined ? l.o.currency : (text(b.currency, 8) || '');
  await env.DB.prepare('UPDATE outings SET title = ?, note = ?, currency = ?, updated_at = ? WHERE id = ?').bind(title, note, currency, Date.now(), oid).run();
  return json({ ok: true });
}

async function setStatus(req: Request, env: Env, me: User, oid: string, action: 'confirm' | 'cancel' | 'reopen') {
  const l = await load(env, me, oid); if (l instanceof Response) return l;
  if (!canManage(l.role, me.id, l.o)) return forbidden();
  if (action === 'confirm') {
    const b = await readJson<{ place_id?: string | null; time_id?: string | null }>(req);
    const own = async (id: unknown, kind: string) => !id ? null : (await env.DB.prepare('SELECT id FROM outing_options WHERE id = ? AND outing_id = ? AND kind = ?').bind(String(id), oid, kind).first<{ id: string }>())?.id ?? undefined;
    const place = await own(b?.place_id, 'place'), time = await own(b?.time_id, 'time');
    if (place === undefined || time === undefined) return fail(400, 'bad_option', 'اختار من الخيارات الموجودة.');
    if (!place && !time) return fail(400, 'bad_option', 'اختار المكان أو الوقت على الأقل.');
    await env.DB.prepare("UPDATE outings SET status = 'confirmed', place_id = ?, time_id = ?, updated_at = ? WHERE id = ?").bind(place, time, Date.now(), oid).run();
  } else {
    await env.DB.prepare('UPDATE outings SET status = ?, updated_at = ? WHERE id = ?').bind(action === 'cancel' ? 'cancelled' : 'planning', Date.now(), oid).run();
  }
  await log(env, me.id, l.o.group_id, 'outing_' + action, null, l.o.title);
  return json({ ok: true });
}

async function remove(env: Env, me: User, oid: string) {
  const l = await load(env, me, oid); if (l instanceof Response) return l;
  if (!canManage(l.role, me.id, l.o)) return forbidden();
  await env.DB.prepare('DELETE FROM outings WHERE id = ?').bind(oid).run();
  await log(env, me.id, l.o.group_id, 'outing_delete', null, l.o.title);
  return json({ ok: true });
}

// ---------- everyone in the group ----------

async function addOption(req: Request, env: Env, me: User, oid: string) {
  const l = await load(env, me, oid); if (l instanceof Response) return l;
  if (l.o.status !== 'planning') return fail(409, 'not_planning', 'التصويت مسكّر.');
  const b = await readJson<{ kind?: string; label?: string; at?: number }>(req);
  const kind = b?.kind === 'time' ? 'time' : b?.kind === 'place' ? 'place' : null;
  const label = text(b?.label, 60);
  if (!kind || !label) return fail(400, 'bad_option', 'اكتب الخيار.');
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM outing_options WHERE outing_id = ? AND kind = ?').bind(oid, kind).first<{ n: number }>();
  if ((n?.n ?? 0) >= MAX_OPTIONS) return fail(409, 'too_many', `أكتر شي ${MAX_OPTIONS} خيارات.`);
  await env.DB.prepare('INSERT INTO outing_options (id, outing_id, kind, label, at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), oid, kind, label, kind === 'time' ? (Number(b?.at) || null) : null, me.id, Date.now()).run();
  await touch(env, oid);
  return json({ ok: true }, 201);
}

async function removeOption(env: Env, me: User, oid: string, id: string) {
  const l = await load(env, me, oid); if (l instanceof Response) return l;
  const opt = await env.DB.prepare('SELECT created_by FROM outing_options WHERE id = ? AND outing_id = ?').bind(id, oid).first<{ created_by: string }>();
  if (!opt) return fail(404, 'not_found', 'الخيار مو موجود.');
  if (!(opt.created_by === me.id || canManage(l.role, me.id, l.o))) return forbidden();
  if (l.o.place_id === id || l.o.time_id === id) return fail(409, 'chosen', 'هالخيار هو المثبّت. رجّع اللمّة للتصويت أول.');
  await env.DB.prepare('DELETE FROM outing_options WHERE id = ?').bind(id).run();
  await touch(env, oid);
  return json({ ok: true });
}

async function vote(env: Env, me: User, oid: string, id: string) {
  const l = await load(env, me, oid); if (l instanceof Response) return l;
  if (l.o.status !== 'planning') return fail(409, 'not_planning', 'التصويت مسكّر.');
  const opt = await env.DB.prepare('SELECT id FROM outing_options WHERE id = ? AND outing_id = ?').bind(id, oid).first();
  if (!opt) return fail(404, 'not_found', 'الخيار مو موجود.');
  const had = await env.DB.prepare('DELETE FROM outing_votes WHERE option_id = ? AND user_id = ?').bind(id, me.id).run();
  if (!had.meta.changes) await env.DB.prepare('INSERT INTO outing_votes (option_id, user_id) VALUES (?, ?)').bind(id, me.id).run();
  await touch(env, oid);
  return json({ voted: !had.meta.changes });
}

async function rsvp(req: Request, env: Env, me: User, oid: string) {
  const l = await load(env, me, oid); if (l instanceof Response) return l;
  if (l.o.status === 'cancelled') return closed();
  const s = (await readJson<{ status?: string }>(req))?.status;
  if (s !== 'going' && s !== 'maybe' && s !== 'no') return fail(400, 'bad_status', 'اختار: جاي، يمكن، أو مو جاي.');
  await env.DB.prepare(`INSERT INTO outing_rsvp (outing_id, user_id, status, at) VALUES (?1, ?2, ?3, ?4)
    ON CONFLICT(outing_id, user_id) DO UPDATE SET status = ?3, at = ?4`).bind(oid, me.id, s, Date.now()).run();
  await touch(env, oid);
  return json({ ok: true });
}

async function addItem(req: Request, env: Env, me: User, oid: string) {
  const l = await load(env, me, oid); if (l instanceof Response) return l;
  if (l.o.status === 'cancelled') return closed();
  const label = text((await readJson<{ label?: string }>(req))?.label, 40);
  if (!label) return fail(400, 'bad_item', 'اكتب شو لازم ينجاب.');
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM outing_items WHERE outing_id = ?').bind(oid).first<{ n: number }>();
  if ((n?.n ?? 0) >= MAX_ITEMS) return fail(409, 'too_many', `أكتر شي ${MAX_ITEMS} غرض.`);
  await env.DB.prepare('INSERT INTO outing_items (id, outing_id, label, created_by, created_at) VALUES (?, ?, ?, ?, ?)').bind(crypto.randomUUID(), oid, label, me.id, Date.now()).run();
  await touch(env, oid);
  return json({ ok: true }, 201);
}

/** You can only put your own name on an item, or take it off; organisers can also free an item someone took. */
async function claim(env: Env, me: User, oid: string, id: string) {
  const l = await load(env, me, oid); if (l instanceof Response) return l;
  if (l.o.status === 'cancelled') return closed();
  const it = await env.DB.prepare('SELECT claimed_by FROM outing_items WHERE id = ? AND outing_id = ?').bind(id, oid).first<{ claimed_by: string | null }>();
  if (!it) return fail(404, 'not_found', 'الغرض مو موجود.');
  if (!it.claimed_by) {
    await env.DB.prepare('UPDATE outing_items SET claimed_by = ? WHERE id = ? AND claimed_by IS NULL').bind(me.id, id).run();
  } else if (it.claimed_by === me.id || canManage(l.role, me.id, l.o)) {
    await env.DB.prepare('UPDATE outing_items SET claimed_by = NULL WHERE id = ?').bind(id).run();
  } else return fail(409, 'taken', 'حدا تاني أخده.');
  await touch(env, oid);
  return json({ ok: true });
}

async function removeItem(env: Env, me: User, oid: string, id: string) {
  const l = await load(env, me, oid); if (l instanceof Response) return l;
  const it = await env.DB.prepare('SELECT created_by FROM outing_items WHERE id = ? AND outing_id = ?').bind(id, oid).first<{ created_by: string }>();
  if (!it) return fail(404, 'not_found', 'الغرض مو موجود.');
  if (!(it.created_by === me.id || canManage(l.role, me.id, l.o))) return forbidden();
  await env.DB.prepare('DELETE FROM outing_items WHERE id = ?').bind(id).run();
  await touch(env, oid);
  return json({ ok: true });
}

/** An expense is always "I paid": nobody can record a payment in someone else's name. */
async function addExpense(req: Request, env: Env, me: User, oid: string) {
  const l = await load(env, me, oid); if (l instanceof Response) return l;
  const b = await readJson<{ amount?: number; note?: string }>(req);
  const amount = Math.round(Number(b?.amount) * 100);
  if (!(amount > 0) || amount > 1e9) return fail(400, 'bad_amount', 'اكتب مبلغ صحيح.');
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM outing_expenses WHERE outing_id = ?').bind(oid).first<{ n: number }>();
  if ((n?.n ?? 0) >= MAX_EXPENSES) return fail(409, 'too_many', 'كتير مصاريف بهاللمّة.');
  await env.DB.prepare('INSERT INTO outing_expenses (id, outing_id, paid_by, amount_cents, note, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), oid, me.id, amount, text(b?.note, 60) || '', Date.now()).run();
  await touch(env, oid);
  return json({ ok: true }, 201);
}

async function removeExpense(env: Env, me: User, oid: string, id: string) {
  const l = await load(env, me, oid); if (l instanceof Response) return l;
  const e = await env.DB.prepare('SELECT paid_by FROM outing_expenses WHERE id = ? AND outing_id = ?').bind(id, oid).first<{ paid_by: string }>();
  if (!e) return fail(404, 'not_found', 'المصروف مو موجود.');
  if (!(e.paid_by === me.id || canManage(l.role, me.id, l.o))) return forbidden();
  await env.DB.prepare('DELETE FROM outing_expenses WHERE id = ?').bind(id).run();
  await touch(env, oid);
  return json({ ok: true });
}

async function comment(req: Request, env: Env, me: User, oid: string) {
  const l = await load(env, me, oid); if (l instanceof Response) return l;
  const body = text((await readJson<{ body?: string }>(req))?.body, 500);
  if (!body) return fail(400, 'bad_comment', 'اكتب شي (لحد 500 حرف).');
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM outing_comments WHERE outing_id = ?').bind(oid).first<{ n: number }>();
  if ((n?.n ?? 0) >= MAX_COMMENTS) return fail(409, 'too_many', 'وصلت المحادثة لآخرها.');
  await env.DB.prepare('INSERT INTO outing_comments (id, outing_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)').bind(crypto.randomUUID(), oid, me.id, body, Date.now()).run();
  await touch(env, oid);
  return json({ ok: true }, 201);
}

async function removeComment(env: Env, me: User, oid: string, id: string) {
  const l = await load(env, me, oid); if (l instanceof Response) return l;
  const c = await env.DB.prepare('SELECT user_id FROM outing_comments WHERE id = ? AND outing_id = ?').bind(id, oid).first<{ user_id: string }>();
  if (!c) return fail(404, 'not_found', 'الرسالة مو موجودة.');
  if (!(c.user_id === me.id || l.role === 'owner' || l.role === 'admin')) return forbidden();
  await env.DB.prepare('DELETE FROM outing_comments WHERE id = ?').bind(id).run();
  return json({ ok: true });
}

// ---------- router ----------

const ID = '([0-9a-f-]{36})';
type H = (req: Request, env: Env, me: User, m: RegExpMatchArray) => Promise<Response>;
const routes: [string, RegExp, H][] = [
  ['GET', /^\/api\/outings\/next$/, (r, e, me) => upcoming(e, me)],
  ['GET', new RegExp(`^/api/groups/${ID}/outings$`), (r, e, me, m) => list(e, me, m[1])],
  ['POST', new RegExp(`^/api/groups/${ID}/outings$`), (r, e, me, m) => create(r, e, me, m[1])],
  ['GET', new RegExp(`^/api/outings/${ID}$`), (r, e, me, m) => detail(e, me, m[1])],
  ['PATCH', new RegExp(`^/api/outings/${ID}$`), (r, e, me, m) => update(r, e, me, m[1])],
  ['DELETE', new RegExp(`^/api/outings/${ID}$`), (r, e, me, m) => remove(e, me, m[1])],
  ['POST', new RegExp(`^/api/outings/${ID}/(confirm|cancel|reopen)$`), (r, e, me, m) => setStatus(r, e, me, m[1], m[2] as 'confirm' | 'cancel' | 'reopen')],
  ['POST', new RegExp(`^/api/outings/${ID}/options$`), (r, e, me, m) => addOption(r, e, me, m[1])],
  ['DELETE', new RegExp(`^/api/outings/${ID}/options/${ID}$`), (r, e, me, m) => removeOption(e, me, m[1], m[2])],
  ['POST', new RegExp(`^/api/outings/${ID}/options/${ID}/vote$`), (r, e, me, m) => vote(e, me, m[1], m[2])],
  ['POST', new RegExp(`^/api/outings/${ID}/rsvp$`), (r, e, me, m) => rsvp(r, e, me, m[1])],
  ['POST', new RegExp(`^/api/outings/${ID}/items$`), (r, e, me, m) => addItem(r, e, me, m[1])],
  ['POST', new RegExp(`^/api/outings/${ID}/items/${ID}/claim$`), (r, e, me, m) => claim(e, me, m[1], m[2])],
  ['DELETE', new RegExp(`^/api/outings/${ID}/items/${ID}$`), (r, e, me, m) => removeItem(e, me, m[1], m[2])],
  ['POST', new RegExp(`^/api/outings/${ID}/expenses$`), (r, e, me, m) => addExpense(r, e, me, m[1])],
  ['DELETE', new RegExp(`^/api/outings/${ID}/expenses/${ID}$`), (r, e, me, m) => removeExpense(e, me, m[1], m[2])],
  ['POST', new RegExp(`^/api/outings/${ID}/comments$`), (r, e, me, m) => comment(r, e, me, m[1])],
  ['DELETE', new RegExp(`^/api/outings/${ID}/comments/${ID}$`), (r, e, me, m) => removeComment(e, me, m[1], m[2])],
];

export async function outingsRoute(req: Request, env: Env, me: User, path: string): Promise<Response | null> {
  for (const [method, re, fn] of routes) {
    if (req.method !== method) continue;
    const m = path.match(re);
    if (m) return fn(req, env, me, m);
  }
  return null;
}
