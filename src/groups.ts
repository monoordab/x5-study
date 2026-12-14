/**
 * Groups: create, invite, join, roles, remove, leave, hand over, delete, activity log.
 * The permission table lives in can(); docs/permissions.md describes it for people.
 */
import { Env, User, json, fail, readJson, cleanName, randomCode } from './http';
import { verifyActionPassword } from './action-security';

export type GroupRole = 'owner' | 'admin' | 'member';
type Action =
  | 'view' | 'rename' | 'invite' | 'view_audit' | 'delete_group' | 'set_role' | 'transfer'
  | 'remove_member' | 'remove_admin' | 'set_goal' | 'manage_khatma';

const MAX_OWNED_GROUPS = 10;
const MAX_MEMBERS = 50;
const DAY = 864e5;

/** The single source of truth for who may do what inside a group. */
export function can(role: GroupRole | null, action: Action): boolean {
  if (!role) return false;
  switch (action) {
    case 'view': return true;
    case 'invite': return role === 'owner';
    case 'rename':
    case 'view_audit':
    case 'set_goal':
    case 'manage_khatma':
    case 'remove_member': return role === 'owner' || role === 'admin';
    case 'remove_admin':
    case 'set_role':
    case 'transfer':
    case 'delete_group': return role === 'owner';
  }
}

export async function myRole(env: Env, groupId: string, userId: string): Promise<GroupRole | null> {
  const r = await env.DB.prepare('SELECT role FROM group_members WHERE group_id = ? AND user_id = ?')
    .bind(groupId, userId).first<{ role: GroupRole }>();
  return r?.role ?? null;
}

export async function log(env: Env, actor: string | null, groupId: string | null, action: string, target?: string | null, detail?: string) {
  await env.DB.prepare('INSERT INTO audit (at, actor_id, group_id, action, target_id, detail) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(Date.now(), actor, groupId, action, target ?? null, detail ?? null).run();
}

const notFound = () => fail(404, 'not_found', 'المجموعة مو موجودة، أو إنت مو عضو فيها.');
const forbidden = () => fail(403, 'forbidden', 'ما عندك صلاحية لهالشي.');

// ---------- handlers ----------

async function listMine(env: Env, me: User) {
  const { results } = await env.DB.prepare(
    `SELECT g.id, g.name, m.role,
            (SELECT COUNT(*) FROM group_members x WHERE x.group_id = g.id) AS members
       FROM group_members m JOIN groups g ON g.id = m.group_id
      WHERE m.user_id = ? ORDER BY m.joined_at`
  ).bind(me.id).all();
  return json({ groups: results });
}

async function create(req: Request, env: Env, me: User) {
  const body = await readJson<{ name?: string; confirmation_password?: string }>(req);
  if (!(await verifyActionPassword(env, body?.confirmation_password))) return fail(403, 'confirmation_required', 'كلمة تأكيد العمليات غير صحيحة.');
  const name = cleanName(body?.name);
  if (!name) return fail(400, 'bad_name', 'اسم المجموعة لازم يكون بين حرف و 40 حرف.');
  const owned = await env.DB.prepare("SELECT COUNT(*) AS n FROM group_members WHERE user_id = ? AND role = 'owner'")
    .bind(me.id).first<{ n: number }>();
  if ((owned?.n ?? 0) >= MAX_OWNED_GROUPS) return fail(409, 'too_many_groups', `ما فيك تملك أكتر من ${MAX_OWNED_GROUPS} مجموعات.`);
  const id = crypto.randomUUID(), now = Date.now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO groups (id, name, created_by, created_at) VALUES (?, ?, ?, ?)').bind(id, name, me.id, now),
    env.DB.prepare("INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)").bind(id, me.id, now),
  ]);
  await log(env, me.id, id, 'create', null, name);
  return json({ id, name, role: 'owner' }, 201);
}

async function getOne(env: Env, me: User, gid: string) {
  const role = await myRole(env, gid, me.id);
  if (!can(role, 'view')) return notFound();
  const g = await env.DB.prepare('SELECT id, name, created_at FROM groups WHERE id = ?').bind(gid).first();
  const { results: members } = await env.DB.prepare(
    `SELECT u.id, u.display_name AS name, u.color, m.role, m.joined_at
       FROM group_members m JOIN users u ON u.id = m.user_id
      WHERE m.group_id = ?
      ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, m.joined_at`
  ).bind(gid).all();
  return json({ group: g, myRole: role, members, me: me.id });
}

async function rename(req: Request, env: Env, me: User, gid: string) {
  const role = await myRole(env, gid, me.id);
  if (!role) return notFound();
  if (!can(role, 'rename')) return forbidden();
  const name = cleanName((await readJson<{ name?: string }>(req))?.name);
  if (!name) return fail(400, 'bad_name', 'اسم المجموعة لازم يكون بين حرف و 40 حرف.');
  await env.DB.prepare('UPDATE groups SET name = ? WHERE id = ?').bind(name, gid).run();
  await log(env, me.id, gid, 'rename', null, name);
  return json({ ok: true });
}

async function remove(req: Request, env: Env, me: User, gid: string) {
  const role = await myRole(env, gid, me.id);
  if (!role) return notFound();
  if (!can(role, 'delete_group')) return forbidden();
  const body = await readJson<{ confirmation_password?: string }>(req);
  if (!(await verifyActionPassword(env, body?.confirmation_password))) return fail(403, 'confirmation_required', 'كلمة تأكيد العمليات غير صحيحة.');
  await log(env, me.id, gid, 'delete_group');
  await env.DB.prepare('DELETE FROM groups WHERE id = ?').bind(gid).run();
  return json({ ok: true });
}

async function createInvite(req: Request, env: Env, me: User, gid: string) {
  const role = await myRole(env, gid, me.id);
  if (!role) return notFound();
  if (!can(role, 'invite')) return forbidden();
  // every link is unique and works for one person only
  const body = await readJson<{ days?: number; label?: string }>(req);
  const days = Math.min(30, Math.max(1, Math.round(Number(body?.days) || 7)));
  const label = body?.label ? (cleanName(body.label) || '') : '';
  const code = randomCode(16), now = Date.now();
  await env.DB.prepare('INSERT INTO invites (code, group_id, created_by, created_at, expires_at, max_uses, label) VALUES (?, ?, ?, ?, ?, 1, ?)')
    .bind(code, gid, me.id, now, now + days * DAY, label).run();
  await log(env, me.id, gid, 'invite_create', null, label || `${days}d`);
  return json({ code, expires_at: now + days * DAY, max_uses: 1, label }, 201);
}

async function listInvites(env: Env, me: User, gid: string) {
  const role = await myRole(env, gid, me.id);
  if (!role) return notFound();
  if (!can(role, 'invite')) return forbidden();
  const { results } = await env.DB.prepare(
    'SELECT code, label, created_at, expires_at, max_uses, uses FROM invites WHERE group_id = ? AND revoked = 0 AND expires_at > ? AND uses < COALESCE(max_uses, 1) ORDER BY created_at DESC'
  ).bind(gid, Date.now()).all();
  return json({ invites: results });
}

async function revokeInvite(env: Env, me: User, code: string) {
  const inv = await env.DB.prepare('SELECT group_id FROM invites WHERE code = ?').bind(code).first<{ group_id: string }>();
  if (!inv) return fail(404, 'not_found', 'الرابط مو موجود.');
  const role = await myRole(env, inv.group_id, me.id);
  if (!role) return fail(404, 'not_found', 'الرابط مو موجود.');
  if (!can(role, 'invite')) return forbidden();
  await env.DB.prepare('UPDATE invites SET revoked = 1 WHERE code = ?').bind(code).run();
  await log(env, me.id, inv.group_id, 'invite_revoke', null, code.slice(0, 4) + '…');
  return json({ ok: true });
}

async function validInvite(env: Env, code: string) {
  const inv = await env.DB.prepare(
    `SELECT i.code, i.group_id, i.expires_at, i.max_uses, i.uses, i.revoked, g.name,
            (SELECT COUNT(*) FROM group_members x WHERE x.group_id = i.group_id) AS members
       FROM invites i JOIN groups g ON g.id = i.group_id WHERE i.code = ?`
  ).bind(code).first<{ group_id: string; expires_at: number; max_uses: number | null; uses: number; revoked: number; name: string; members: number }>();
  if (!inv || inv.revoked || inv.expires_at < Date.now() || inv.uses >= (inv.max_uses ?? 1)) return null;
  return inv;
}

async function previewInvite(env: Env, me: User, code: string) {
  const inv = await validInvite(env, code);
  if (!inv) return fail(404, 'invite_invalid', 'رابط الدعوة انتهى أو مو صحيح. اطلب رابط جديد.');
  const already = !!(await myRole(env, inv.group_id, me.id));
  return json({ group: { id: inv.group_id, name: inv.name, members: inv.members }, already });
}

async function join(env: Env, me: User, code: string) {
  const inv = await validInvite(env, code);
  if (!inv) return fail(404, 'invite_invalid', 'رابط الدعوة انتهى أو مو صحيح. اطلب رابط جديد.');
  if (await myRole(env, inv.group_id, me.id)) return json({ id: inv.group_id, already: true });
  if (inv.members >= MAX_MEMBERS) return fail(409, 'group_full', `المجموعة مليانة (${MAX_MEMBERS} عضو).`);
  // claim the single use first, so two people opening the same link at once can't both get in
  const claim = await env.DB.prepare('UPDATE invites SET uses = uses + 1 WHERE code = ? AND revoked = 0 AND uses < COALESCE(max_uses, 1)').bind(code).run();
  if (!claim.meta.changes) return fail(404, 'invite_invalid', 'رابط الدعوة انستعمل أو انتهى. اطلب رابط جديد.');
  await env.DB.prepare("INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)").bind(inv.group_id, me.id, Date.now()).run();
  await log(env, me.id, inv.group_id, 'join', me.id);
  return json({ id: inv.group_id, already: false }, 201);
}

async function setRole(req: Request, env: Env, me: User, gid: string, uid: string) {
  const role = await myRole(env, gid, me.id);
  if (!role) return notFound();
  if (!can(role, 'set_role')) return forbidden();
  const body = await readJson<{ role?: string; confirmation_password?: string }>(req);
  if (!(await verifyActionPassword(env, body?.confirmation_password))) return fail(403, 'confirmation_required', 'كلمة تأكيد العمليات غير صحيحة.');
  const next = body?.role;
  if (next !== 'admin' && next !== 'member') return fail(400, 'bad_role', 'الدور لازم يكون مشرف أو عضو.');
  if (uid === me.id) return fail(400, 'self', 'ما فيك تغيّر دورك. سلّم الملكية إذا بدك.');
  const target = await myRole(env, gid, uid);
  if (!target) return fail(404, 'not_member', 'هالشخص مو عضو بالمجموعة.');
  if (target === 'owner') return forbidden();
  await env.DB.prepare('UPDATE group_members SET role = ? WHERE group_id = ? AND user_id = ?').bind(next, gid, uid).run();
  await log(env, me.id, gid, 'set_role', uid, next);
  return json({ ok: true });
}

async function transfer(req: Request, env: Env, me: User, gid: string) {
  const role = await myRole(env, gid, me.id);
  if (!role) return notFound();
  if (!can(role, 'transfer')) return forbidden();
  const body = await readJson<{ user_id?: string; confirmation_password?: string }>(req);
  if (!(await verifyActionPassword(env, body?.confirmation_password))) return fail(403, 'confirmation_required', 'كلمة تأكيد العمليات غير صحيحة.');
  const uid = String(body?.user_id || '');
  if (!uid || uid === me.id) return fail(400, 'bad_target', 'اختار عضو تاني.');
  if (!(await myRole(env, gid, uid))) return fail(404, 'not_member', 'هالشخص مو عضو بالمجموعة.');
  await env.DB.batch([
    env.DB.prepare("UPDATE group_members SET role = 'owner' WHERE group_id = ? AND user_id = ?").bind(gid, uid),
    env.DB.prepare("UPDATE group_members SET role = 'admin' WHERE group_id = ? AND user_id = ?").bind(gid, me.id),
  ]);
  await log(env, me.id, gid, 'transfer', uid);
  return json({ ok: true });
}

async function removeMember(req: Request, env: Env, me: User, gid: string, uid: string) {
  const role = await myRole(env, gid, me.id);
  if (!role) return notFound();
  const target = await myRole(env, gid, uid);
  if (!target) return fail(404, 'not_member', 'هالشخص مو عضو بالمجموعة.');
  if (uid === me.id) {
    if (role === 'owner') return fail(409, 'owner_must_transfer', 'سلّم الملكية لحدا تاني أو احذف المجموعة قبل ما تطلع.');
    const body = await readJson<{ confirmation_password?: string }>(req);
    if (!(await verifyActionPassword(env, body?.confirmation_password))) return fail(403, 'confirmation_required', 'كلمة تأكيد العمليات غير صحيحة.');
    await env.DB.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').bind(gid, uid).run();
    await log(env, me.id, gid, 'leave', uid);
    return json({ ok: true });
  }
  const allowed = target === 'member' ? can(role, 'remove_member') : target === 'admin' ? can(role, 'remove_admin') : false;
  if (!allowed) return forbidden();
  const body = await readJson<{ confirmation_password?: string }>(req);
  if (!(await verifyActionPassword(env, body?.confirmation_password))) return fail(403, 'confirmation_required', 'كلمة تأكيد العمليات غير صحيحة.');
  await env.DB.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').bind(gid, uid).run();
  await log(env, me.id, gid, 'remove', uid, target);
  return json({ ok: true });
}

async function audit(env: Env, me: User, gid: string) {
  const role = await myRole(env, gid, me.id);
  if (!role) return notFound();
  if (!can(role, 'view_audit')) return forbidden();
  const { results } = await env.DB.prepare(
    `SELECT a.at, a.action, a.detail, ua.display_name AS actor, ut.display_name AS target
       FROM audit a LEFT JOIN users ua ON ua.id = a.actor_id LEFT JOIN users ut ON ut.id = a.target_id
      WHERE a.group_id = ? ORDER BY a.at DESC LIMIT 100`
  ).bind(gid).all();
  return json({ entries: results });
}

// ---------- router ----------

const ID = '([0-9a-f-]{36})';
const CODE = '([A-Za-z0-9]{6,32})';
const routes: [string, RegExp, (req: Request, env: Env, me: User, m: RegExpMatchArray) => Promise<Response>][] = [
  ['GET', /^\/api\/groups$/, (r, e, me) => listMine(e, me)],
  ['POST', /^\/api\/groups$/, (r, e, me) => create(r, e, me)],
  ['GET', new RegExp(`^/api/groups/${ID}$`), (r, e, me, m) => getOne(e, me, m[1])],
  ['PATCH', new RegExp(`^/api/groups/${ID}$`), (r, e, me, m) => rename(r, e, me, m[1])],
  ['DELETE', new RegExp(`^/api/groups/${ID}$`), (r, e, me, m) => remove(r, e, me, m[1])],
  ['POST', new RegExp(`^/api/groups/${ID}/invites$`), (r, e, me, m) => createInvite(r, e, me, m[1])],
  ['GET', new RegExp(`^/api/groups/${ID}/invites$`), (r, e, me, m) => listInvites(e, me, m[1])],
  ['GET', new RegExp(`^/api/groups/${ID}/audit$`), (r, e, me, m) => audit(e, me, m[1])],
  ['POST', new RegExp(`^/api/groups/${ID}/transfer$`), (r, e, me, m) => transfer(r, e, me, m[1])],
  ['POST', new RegExp(`^/api/groups/${ID}/members/${ID}/role$`), (r, e, me, m) => setRole(r, e, me, m[1], m[2])],
  ['DELETE', new RegExp(`^/api/groups/${ID}/members/${ID}$`), (r, e, me, m) => removeMember(r, e, me, m[1], m[2])],
  ['GET', new RegExp(`^/api/invites/${CODE}$`), (r, e, me, m) => previewInvite(e, me, m[1])],
  ['DELETE', new RegExp(`^/api/invites/${CODE}$`), (r, e, me, m) => revokeInvite(e, me, m[1])],
  ['POST', new RegExp(`^/api/invites/${CODE}/join$`), (r, e, me, m) => join(e, me, m[1])],
];

export async function groupsRoute(req: Request, env: Env, me: User, path: string): Promise<Response | null> {
  for (const [method, re, fn] of routes) {
    if (req.method !== method) continue;
    const m = path.match(re);
    if (m) return fn(req, env, me, m);
  }
  return null;
}

/** Before an account is deleted: refuse if it owns a group that still has other members; delete groups it owns alone. */
export async function prepareAccountDeletion(env: Env, userId: string): Promise<Response | null> {
  const { results } = await env.DB.prepare(
    `SELECT g.id, g.name, (SELECT COUNT(*) FROM group_members x WHERE x.group_id = g.id) AS members
       FROM group_members m JOIN groups g ON g.id = m.group_id WHERE m.user_id = ? AND m.role = 'owner'`
  ).bind(userId).all<{ id: string; name: string; members: number }>();
  const shared = results.filter(g => g.members > 1);
  if (shared.length) return fail(409, 'owns_groups', `سلّم ملكية هالمجموعات أو احذفها أول: ${shared.map(g => g.name).join('، ')}`);
  for (const g of results) {
    await env.DB.prepare('DELETE FROM groups WHERE id = ?').bind(g.id).run();
  }
  return null;
}
