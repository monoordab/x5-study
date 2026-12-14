/**
 * X5 Study API — accounts and progress sync, on Cloudflare Workers + D1.
 *
 * Routes (all JSON):
 *   POST /api/signup    {email, password}        → creates the account and signs in
 *   POST /api/login     {email, password}        → signs in (sets the session cookie)
 *   POST /api/logout                             → signs out this device
 *   GET  /api/me                                 → {email} of the signed-in user
 *   POST /api/password  {current, next}          → changes the password, signs out other devices
 *   GET  /api/progress                           → {data, updated_at} (data is null for a new account)
 *   PUT  /api/progress  {data, base, force?}     → saves; 409 + the newer copy if the server changed since `base`
 *
 * Security notes:
 *   - passwords: PBKDF2-SHA256 with a random salt per user; never stored or logged in plain text
 *   - sessions: random 256-bit token in an HttpOnly, Secure, SameSite=Lax cookie; only its SHA-256 is stored
 *   - writes must come from this site's own origin (simple CSRF guard)
 *   - repeated failed sign-ins are slowed down per IP and per email
 */

import { Env, User, json, fail, readJson, COLORS, cleanName } from './http';
import { groupsRoute, prepareAccountDeletion } from './groups';
import { outingsRoute } from './outings';
import { boardRoute } from './board';
import { khatmaRoute } from './khatma';
import { sharesRoute } from './shares';
import { familyRoute, familySelfRoute } from './family';
import { actionPasswordConfigured, setActionPassword, verifyActionPassword } from './action-security';

const COOKIE = 'x5_session';
const SESSION_DAYS = 60;
const PBKDF2_ITER = 100_000; // the Workers runtime allows up to 100k
const MAX_PROGRESS_BYTES = 512 * 1024;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS_PER_IP = 20;
const MAX_FAILS_PER_EMAIL = 8;

// ---------- helpers ----------

const enc = new TextEncoder();
const b64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fromB64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));


async function sha256(text: string): Promise<string> {
  return b64(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

async function hashPassword(password: string, salt: Uint8Array, iter: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256);
  return b64(bits);
}

function sameBytes(a: string, b: string): boolean {
  const x = enc.encode(a), y = enc.encode(b);
  if (x.length !== y.length) return false;
  return crypto.subtle.timingSafeEqual(x, y);
}

function readCookie(req: Request, name: string): string | null {
  const raw = req.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

function sessionCookie(token: string, maxAgeSec: number): string {
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}`;
}

async function readJson<T>(req: Request, maxBytes = 64 * 1024): Promise<T | null> {
  const text = await req.text();
  if (text.length > maxBytes) return null;
  try { return JSON.parse(text) as T; } catch { return null; }
}

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

// ---------- sessions ----------

async function startSession(req: Request, env: Env, userId: string): Promise<string> {
  const token = b64(crypto.getRandomValues(new Uint8Array(32)));
  const now = Date.now();
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, user_agent, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(await sha256(token), userId, now, now + SESSION_DAYS * 864e5, (req.headers.get('user-agent') || '').slice(0, 240), now).run();
  return token;
}

async function currentUser(req: Request, env: Env): Promise<User | null> {
  const token = readCookie(req, COOKIE);
  if (!token) return null;
  const tokenHash = await sha256(token);
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.username, u.display_name, u.color, u.role, u.plan, u.disabled, u.approved, u.last_active_at, s.expires_at, s.last_seen_at
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`
  ).bind(tokenHash).first<{ id: string; email: string; username: string | null; display_name: string; color: string; role: string; plan: string; disabled: number; approved: number; last_active_at: number | null; expires_at: number; last_seen_at: number | null }>();
  if (!row || row.disabled) return null;
  if (row.expires_at < Date.now()) {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    return null;
  }
  if (!row.last_active_at || Date.now() - row.last_active_at >= 5 * 60_000)
    await env.DB.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').bind(Date.now(), row.id).run();
  if (!row.last_seen_at || Date.now() - row.last_seen_at >= 5 * 60_000)
    await env.DB.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').bind(Date.now(), tokenHash).run();
  return { id: row.id, email: row.email, username: row.username, name: row.display_name, color: row.color,
    role: row.role === 'superadmin' ? 'superadmin' : 'user', plan: row.plan,
    approved: !!row.approved || row.role === 'superadmin', tokenHash };
}

// ---------- sign-in throttling ----------

async function tooManyFails(env: Env, keys: [string, number][]): Promise<boolean> {
  const now = Date.now();
  for (const [key, max] of keys) {
    const r = await env.DB.prepare('SELECT count, window_start FROM login_attempts WHERE key = ?').bind(key)
      .first<{ count: number; window_start: number }>();
    if (r && now - r.window_start < LOGIN_WINDOW_MS && r.count >= max) return true;
  }
  return false;
}

async function recordFail(env: Env, keys: string[]): Promise<void> {
  const now = Date.now();
  for (const key of keys) {
    await env.DB.prepare(
      `INSERT INTO login_attempts (key, count, window_start) VALUES (?1, 1, ?2)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN ?2 - window_start > ?3 THEN 1 ELSE count + 1 END,
         window_start = CASE WHEN ?2 - window_start > ?3 THEN ?2 ELSE window_start END`
    ).bind(key, now, LOGIN_WINDOW_MS).run();
  }
}

// ---------- routes ----------

async function signup(_req: Request, _env: Env): Promise<Response> {
  return fail(403, 'signup_closed', 'الحسابات الجديدة بينشئها مشرف التطبيق. اطلب منه حسابك وكلمة المرور.');
}

async function login(req: Request, env: Env): Promise<Response> {
  const body = await readJson<{ identifier?: string; email?: string; password?: string }>(req);
  const identifier = String(body?.identifier || body?.email || '').trim().toLowerCase();
  const password = String(body?.password || '');
  const ip = req.headers.get('cf-connecting-ip') || 'unknown';
  const keys: [string, number][] = [[`ip:${ip}`, MAX_FAILS_PER_IP], [`id:${identifier}`, MAX_FAILS_PER_EMAIL]];
  if (await tooManyFails(env, keys)) return fail(429, 'too_many_attempts', 'محاولات كتير غلط. استنى ربع ساعة وجرّب.');

  const user = await env.DB.prepare('SELECT id, email, username, pass_hash, pass_salt, pass_iter, disabled FROM users WHERE email = ? OR username = ?').bind(identifier, identifier)
    .first<{ id: string; email: string; username: string | null; pass_hash: string; pass_salt: string; pass_iter: number; disabled: number }>();
  // hash even when the email is unknown, so the reply time does not reveal which emails exist
  const salt = user ? fromB64(user.pass_salt) : crypto.getRandomValues(new Uint8Array(16));
  const hash = await hashPassword(password, salt, user?.pass_iter || PBKDF2_ITER);
  if (!user || !sameBytes(hash, user.pass_hash)) {
    await recordFail(env, keys.map(k => k[0]));
    return fail(401, 'wrong_credentials', 'اسم المستخدم أو كلمة المرور غلط.');
  }
  if (user.disabled) return fail(403, 'disabled', 'هالحساب موقّف. تواصل مع صاحب التطبيق.');
  await env.DB.prepare('DELETE FROM login_attempts WHERE key = ?').bind(`id:${identifier}`).run();
  await env.DB.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').bind(Date.now(), user.id).run();
  await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at < ?').bind(user.id, Date.now()).run();
  const token = await startSession(req, env, user.id);
  return json({ id: user.id, email: user.email, username: user.username }, 200, { 'set-cookie': sessionCookie(token, SESSION_DAYS * 86400) });
}

async function logout(req: Request, env: Env): Promise<Response> {
  const token = readCookie(req, COOKIE);
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });
}

async function changePassword(req: Request, env: Env, user: User): Promise<Response> {
  const body = await readJson<{ current?: string; next?: string }>(req);
  const next = String(body?.next || '');
  if (next.length < 8 || next.length > 200) return fail(400, 'weak_password', 'كلمة المرور الجديدة لازم تكون 8 أحرف على الأقل.');
  const row = await env.DB.prepare('SELECT pass_hash, pass_salt, pass_iter FROM users WHERE id = ?').bind(user.id)
    .first<{ pass_hash: string; pass_salt: string; pass_iter: number }>();
  if (!row) return fail(401, 'signed_out', 'سجّل دخول من جديد.');
  const ok = sameBytes(await hashPassword(String(body?.current || ''), fromB64(row.pass_salt), row.pass_iter), row.pass_hash);
  if (!ok) return fail(401, 'wrong_credentials', 'كلمة المرور الحالية غلط.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET pass_hash = ?, pass_salt = ?, pass_iter = ? WHERE id = ?')
      .bind(await hashPassword(next, salt, PBKDF2_ITER), b64(salt), PBKDF2_ITER, user.id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').bind(user.id, user.tokenHash),
  ]);
  return json({ ok: true });
}

async function listSessions(env: Env, userId: string, currentHash: string): Promise<Response> {
  const { results } = await env.DB.prepare(`SELECT token_hash AS id, created_at, expires_at, last_seen_at, user_agent
    FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY COALESCE(last_seen_at,created_at) DESC`)
    .bind(userId, Date.now()).all();
  return json({ sessions: results.map(s => ({ ...s, current: s.id === currentHash })) });
}

async function revokeSession(req: Request, env: Env, userId: string, currentHash: string): Promise<Response> {
  const body = await readJson<{ id?: unknown }>(req, 512);
  const id = body?.id;
  if (typeof id !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(id))
    return fail(400, 'bad_session', 'الجلسة غير صالحة.');
  if (id === currentHash) return fail(400, 'current_session', 'لتطلع من هالجهاز استخدم تسجيل خروج.');
  const result = await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash = ?').bind(userId, id).run();
  if (!result.meta.changes) return fail(404, 'not_found', 'الجلسة انتهت أو مو موجودة.');
  return json({ ok: true });
}

async function getProgress(env: Env, userId: string): Promise<Response> {
  const row = await env.DB.prepare('SELECT data, updated_at FROM progress WHERE user_id = ?').bind(userId)
    .first<{ data: string; updated_at: number }>();
  return json(row ? { data: JSON.parse(row.data), updated_at: row.updated_at } : { data: null, updated_at: 0 });
}

async function putProgress(req: Request, env: Env, userId: string): Promise<Response> {
  const body = await readJson<{ data?: unknown; base?: number; force?: boolean }>(req, MAX_PROGRESS_BYTES + 1024);
  if (!body || typeof body.data !== 'object' || body.data === null || Array.isArray(body.data))
    return fail(400, 'bad_data', 'البيانات مو بالشكل المتوقع، أو أكبر من 512 كيلو.');
  const text = JSON.stringify(body.data);
  if (text.length > MAX_PROGRESS_BYTES) return fail(413, 'too_big', 'البيانات أكبر من 512 كيلو.');

  const cur = await env.DB.prepare('SELECT data, updated_at FROM progress WHERE user_id = ?').bind(userId)
    .first<{ data: string; updated_at: number }>();
  if (cur && !body.force && Number(body.base || 0) < cur.updated_at)
    return json({ error: 'conflict', data: JSON.parse(cur.data), updated_at: cur.updated_at }, 409);

  const now = Math.max(Date.now(), (cur?.updated_at || 0) + 1);
  await env.DB.prepare(
    `INSERT INTO progress (user_id, data, updated_at) VALUES (?1, ?2, ?3)
     ON CONFLICT(user_id) DO UPDATE SET data = ?2, updated_at = ?3`
  ).bind(userId, text, now).run();
  return json({ updated_at: now });
}

// ---------- profile, account deletion, owner tools ----------

const profile = (u: User) => ({ id: u.id, email: u.email, username: u.username, name: u.name, color: u.color, role: u.role, plan: u.plan, approved: u.approved });

async function updateMe(req: Request, env: Env, me: User): Promise<Response> {
  // only name and colour can change here; role, plan and email are never taken from the request
  const body = await readJson<{ name?: string; color?: string }>(req);
  const name = body?.name === undefined ? me.name : cleanName(body.name);
  if (!name) return fail(400, 'bad_name', 'الاسم لازم يكون بين حرف و 40 حرف.');
  const color = body?.color === undefined ? me.color : String(body.color);
  if (!COLORS.includes(color)) return fail(400, 'bad_color', 'اختار لون من الألوان المعروضة.');
  await env.DB.prepare('UPDATE users SET display_name = ?, color = ? WHERE id = ?').bind(name, color, me.id).run();
  return json(profile({ ...me, name, color }));
}

async function adminUsers(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.email, u.username, u.display_name AS name, u.color, u.role, u.plan, u.disabled, u.approved, u.created_at, u.last_active_at,
            p.data AS progress_data, p.updated_at AS progress_updated_at
       FROM users u LEFT JOIN progress p ON p.user_id = u.id
      ORDER BY u.approved, u.created_at DESC`
  ).all<{ id: string; email: string; username: string | null; name: string; color: string; role: string; plan: string; disabled: number; approved: number; created_at: number; last_active_at: number | null; progress_data: string | null; progress_updated_at: number | null }>();
  const days = Array.from({ length: 7 }, (_, i) => new Date(Date.now() - i * 864e5).toISOString().slice(0, 10));
  const number = (v: unknown) => Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0;
  const users = results.map(row => {
    let data: Record<string, any> = {};
    try { const parsed = JSON.parse(row.progress_data || '{}'); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed; } catch {}
    const qlog = data.qlog && typeof data.qlog === 'object' ? data.qlog : {};
    const adhkar = data.adhkar?.day && typeof data.adhkar.day === 'object' ? data.adhkar.day : {};
    const daily = data.daily && typeof data.daily === 'object' ? data.daily : {};
    const mins = data.mins && typeof data.mins === 'object' ? data.mins : {};
    const logPages = data.log && typeof data.log === 'object' ? data.log : {};
    const vlog = data.vlog && typeof data.vlog === 'object' ? data.vlog : {};
    const metrics = {
      quranPages: days.reduce((n, d) => n + number(qlog[d]), 0),
      quranGoal: Math.min(604, Math.max(1, number(data.quran?.goal) || 2)),
      morningDays: days.filter(d => !!adhkar[d]?.sabah).length,
      eveningDays: days.filter(d => !!adhkar[d]?.masaa).length,
      activeDays: days.filter(d => number(qlog[d]) > 0 || number(logPages[d]) > 0 || Object.values(daily[d] || {}).some(Boolean) ||
        Object.values(mins[d] || {}).some(v => number(v) > 0) || number(vlog[d]) > 0 || !!adhkar[d]?.sabah || !!adhkar[d]?.masaa).length,
    };
    const lastActive = Math.max(row.last_active_at || 0, row.progress_updated_at || 0) || null;
    const { progress_data: _privateData, progress_updated_at: _sync, ...publicRow } = row;
    return { ...publicRow, last_active_at: lastActive, metrics };
  });
  return json({ users });
}

async function adminCreateUser(req: Request, env: Env, me: User): Promise<Response> {
  const body = await readJson<{ username?: unknown; email?: unknown; name?: unknown; password?: unknown; family_group_id?: unknown; family_role?: unknown; confirmation_password?: string }>(req, 8 * 1024);
  const username = String(body?.username || '').trim().toLowerCase();
  const email = username ? `${username}@x5.local` : String(body?.email || '').trim().toLowerCase();
  const name = cleanName(body?.name), password = String(body?.password || '');
  if (username && !/^[a-z][a-z0-9_]{2,23}$/.test(username)) return fail(400, 'bad_username', 'اسم المستخدم من 3 إلى 24 حرف إنكليزي أو رقم، ويبدأ بحرف.');
  if (!EMAIL_RE.test(email)) return fail(400, 'bad_email', 'الإيميل مو مزبوط.');
  if (!name) return fail(400, 'bad_name', 'اكتب اسم الفرد.');
  if (password.length < 8 || password.length > 200) return fail(400, 'weak_password', 'كلمة المرور لازم تكون 8 أحرف على الأقل.');
  const groupId = String(body?.family_group_id || ''), familyRole = String(body?.family_role || 'member');
  if (!['member','admin'].includes(familyRole) || (familyRole === 'admin' && !groupId))
    return fail(400, 'bad_role', 'اختار عضو أو مشرف ضمن مساحة عيلة.');
  if (groupId) {
    const group = await env.DB.prepare(`SELECT g.id,(SELECT COUNT(*) FROM group_members x WHERE x.group_id=g.id) AS members
      FROM groups g JOIN group_members m ON m.group_id=g.id AND m.user_id=? AND m.role='owner' WHERE g.id=?`).bind(me.id,groupId).first<{id:string;members:number}>();
    if (!group) return fail(403,'forbidden','بس مالك مساحة العيلة بيقدر يضيف أعضاء أو مشرفين إلها.');
    if (group.members >= 50) return fail(409,'group_full','مساحة العيلة وصلت للحد الأقصى.');
    if (familyRole === 'admin' && !(await verifyActionPassword(env,body?.confirmation_password)))
      return fail(403,'confirmation_required','كلمة تأكيد العمليات غير صحيحة.');
  }
  if (await env.DB.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first())
    return fail(409, 'username_taken', 'اسم المستخدم مستخدم من قبل.');
  if (username && await env.DB.prepare('SELECT 1 FROM users WHERE username = ?').bind(username).first())
    return fail(409, 'username_taken', 'اسم المستخدم مستخدم من قبل.');
  const id = crypto.randomUUID(), salt = crypto.getRandomValues(new Uint8Array(16)), now = Date.now();
  const color = COLORS[Math.floor(Math.random() * COLORS.length)];
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO users (id, email, username, pass_hash, pass_salt, pass_iter, created_at, display_name, color, role, plan, disabled, approved, last_active_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'user', 'basic', 0, 1, NULL)`)
      .bind(id, email, username || null, await hashPassword(password, salt, PBKDF2_ITER), b64(salt), PBKDF2_ITER, now, name, color),
    ...(groupId ? [env.DB.prepare('INSERT INTO group_members (group_id,user_id,role,joined_at) VALUES (?,?,?,?)').bind(groupId,id,familyRole,now)] : []),
    env.DB.prepare('INSERT INTO audit (at, actor_id, group_id, action, target_id) VALUES (?, ?, NULL, ?, ?)').bind(now, me.id, 'create_user', id),
  ]);
  return json({ id, email, username: username || null, name, color, role: 'user', family_group_id:groupId||null, family_role:groupId?familyRole:null, plan: 'basic', approved: true }, 201);
}

async function adminResetPassword(req: Request, env: Env, me: User, uid: string): Promise<Response> {
  const body = await readJson<{ password?: unknown }>(req, 8 * 1024), password = String(body?.password || '');
  if (password.length < 8 || password.length > 200) return fail(400, 'weak_password', 'كلمة المرور لازم تكون 8 أحرف على الأقل.');
  const target = await env.DB.prepare('SELECT role FROM users WHERE id = ?').bind(uid).first<{ role: string }>();
  if (!target) return fail(404, 'not_found', 'الحساب مو موجود.');
  if (target.role === 'superadmin') return fail(403, 'forbidden', 'ما فيك تغيّر كلمة مرور صاحب التطبيق من هالصفحة.');
  const salt = crypto.getRandomValues(new Uint8Array(16)), now = Date.now();
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET pass_hash = ?, pass_salt = ?, pass_iter = ? WHERE id = ?')
      .bind(await hashPassword(password, salt, PBKDF2_ITER), b64(salt), PBKDF2_ITER, uid),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(uid),
    env.DB.prepare('INSERT INTO audit (at, actor_id, group_id, action, target_id) VALUES (?, ?, NULL, ?, ?)').bind(now, me.id, 'admin_reset_password', uid),
  ]);
  return json({ ok: true, sessionsRevoked: true });
}

async function adminUserDetail(env: Env, me: User, uid: string): Promise<Response> {
  const account = await env.DB.prepare('SELECT id, username, email, display_name AS name, role, disabled, approved, created_at, last_active_at FROM users WHERE id = ?')
    .bind(uid).first();
  if (!account) return fail(404, 'not_found', 'الحساب مو موجود.');
  const [memberships, requests, daily, courses, stars, sessions] = await Promise.all([
    env.DB.prepare(`SELECT g.id AS group_id,g.name AS group_name,m.role,
      (SELECT role FROM group_members own WHERE own.group_id=g.id AND own.user_id=?) AS my_role
      FROM group_members m JOIN groups g ON g.id=m.group_id WHERE m.user_id=? ORDER BY g.name`).bind(me.id,uid).all(),
    env.DB.prepare(`SELECT r.id,r.group_id,g.name AS group_name,r.title,r.reward_type,r.stars,r.amount_syp,r.status,r.created_at
      FROM family_reward_requests r JOIN groups g ON g.id=r.group_id
      JOIN group_members manager ON manager.group_id=r.group_id AND manager.user_id=? AND manager.role IN ('owner','admin')
      WHERE r.user_id=? ORDER BY r.created_at DESC LIMIT 40`).bind(me.id,uid).all(),
    env.DB.prepare(`SELECT e.study_date,e.subject,e.activity,e.minutes,g.name AS group_name
      FROM family_daily_entries e JOIN groups g ON g.id=e.group_id
      JOIN family_profiles p ON p.group_id=e.group_id AND p.user_id=e.user_id AND p.share_daily=1
      JOIN group_members manager ON manager.group_id=e.group_id AND manager.user_id=? AND manager.role IN ('owner','admin')
      WHERE e.user_id=? ORDER BY e.study_date DESC,e.created_at DESC LIMIT 30`).bind(me.id,uid).all(),
    env.DB.prepare(`SELECT c.title,r.status,r.created_at,g.name AS group_name FROM family_course_requests r
      JOIN family_courses c ON c.id=r.course_id JOIN groups g ON g.id=r.group_id
      JOIN group_members manager ON manager.group_id=r.group_id AND manager.user_id=? AND manager.role IN ('owner','admin')
      WHERE r.user_id=? ORDER BY r.created_at DESC LIMIT 20`).bind(me.id,uid).all(),
    env.DB.prepare(`SELECT g.name AS group_name,COALESCE(SUM(l.delta),0) AS balance FROM family_star_ledger l
      JOIN groups g ON g.id=l.group_id JOIN group_members manager ON manager.group_id=l.group_id AND manager.user_id=? AND manager.role IN ('owner','admin')
      WHERE l.user_id=? GROUP BY l.group_id ORDER BY g.name`).bind(me.id,uid).all(),
    env.DB.prepare(`SELECT token_hash AS id, created_at, expires_at, last_seen_at, user_agent FROM sessions
      WHERE user_id=? AND expires_at>? ORDER BY COALESCE(last_seen_at,created_at) DESC`).bind(uid,Date.now()).all(),
  ]);
  return json({ account, memberships: memberships.results, rewardRequests: requests.results, dailyEntries: daily.results,
    courseRequests: courses.results, stars: stars.results, sessions: sessions.results.map(s=>({...s,current:s.id===me.tokenHash})) });
}

async function adminDeleteUser(req: Request, env: Env, me: User, uid: string): Promise<Response> {
  const target = await env.DB.prepare('SELECT role FROM users WHERE id=?').bind(uid).first<{role:string}>();
  if (!target) return fail(404, 'not_found', 'الحساب مو موجود.');
  if (uid === me.id || target.role === 'superadmin') return fail(403, 'forbidden', 'حساب صاحب التطبيق ما بينحذف.');
  const body = await readJson<{confirmation_password?:string}>(req,2048);
  if (!(await verifyActionPassword(env,body?.confirmation_password))) return fail(403,'confirmation_required','كلمة تأكيد العمليات غير صحيحة.');
  const blocked = await prepareAccountDeletion(env,uid);
  if (blocked) return blocked;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM family_course_enrollments WHERE user_id=?').bind(uid),
    env.DB.prepare('UPDATE family_prayer_schedules SET updated_by=? WHERE updated_by=?').bind(me.id,uid),
    env.DB.prepare('UPDATE family_reward_items SET created_by=? WHERE created_by=?').bind(me.id,uid),
    env.DB.prepare('UPDATE family_courses SET created_by=? WHERE created_by=?').bind(me.id,uid),
    env.DB.prepare('UPDATE family_course_enrollments SET enrolled_by=? WHERE enrolled_by=?').bind(me.id,uid),
    env.DB.prepare('UPDATE family_course_requests SET resolved_by=NULL WHERE resolved_by=?').bind(uid),
    env.DB.prepare('UPDATE groups SET created_by=? WHERE created_by=?').bind(me.id,uid),
    env.DB.prepare('DELETE FROM users WHERE id=?').bind(uid),
    env.DB.prepare('INSERT INTO audit (at,actor_id,group_id,action,target_id) VALUES (?,?,NULL,?,?)').bind(Date.now(),me.id,'admin_delete_user',uid),
  ]);
  return json({ok:true});
}

async function adminDisable(req: Request, env: Env, me: User, uid: string): Promise<Response> {
  const off = !!(await readJson<{ disabled?: boolean }>(req))?.disabled;
  const target = await env.DB.prepare('SELECT role FROM users WHERE id = ?').bind(uid).first<{ role: string }>();
  if (!target) return fail(404, 'not_found', 'الحساب مو موجود.');
  if (uid === me.id || target.role === 'superadmin') return fail(403, 'forbidden', 'ما فيك توقّف هالحساب.');
  const stmts = [env.DB.prepare('UPDATE users SET disabled = ? WHERE id = ?').bind(off ? 1 : 0, uid)];
  if (off) stmts.push(env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(uid));
  stmts.push(env.DB.prepare('INSERT INTO audit (at, actor_id, group_id, action, target_id) VALUES (?, ?, NULL, ?, ?)')
    .bind(Date.now(), me.id, off ? 'disable_user' : 'enable_user', uid));
  await env.DB.batch(stmts);
  return json({ ok: true });
}

async function adminApprove(env: Env, me: User, uid: string): Promise<Response> {
  const r = await env.DB.prepare('UPDATE users SET approved = 1 WHERE id = ? AND approved = 0').bind(uid).run();
  if (!r.meta.changes) return fail(404, 'not_found', 'ما في طلب بهالحساب.');
  await env.DB.prepare('INSERT INTO audit (at, actor_id, group_id, action, target_id) VALUES (?, ?, NULL, ?, ?)')
    .bind(Date.now(), me.id, 'approve_user', uid).run();
  return json({ ok: true });
}

/** Rejecting deletes the account, and only while it is still waiting; approved accounts are switched off, never deleted. */
async function adminReject(env: Env, me: User, uid: string): Promise<Response> {
  const t = await env.DB.prepare('SELECT approved, role FROM users WHERE id = ?').bind(uid).first<{ approved: number; role: string }>();
  if (!t || t.approved || t.role === 'superadmin') return fail(404, 'not_found', 'ما في طلب بهالحساب.');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM users WHERE id = ? AND approved = 0').bind(uid),
    env.DB.prepare('INSERT INTO audit (at, actor_id, group_id, action, target_id) VALUES (?, ?, NULL, ?, ?)')
      .bind(Date.now(), me.id, 'reject_user', uid),
  ]);
  return json({ ok: true });
}

const ADMIN_USER = /^\/api\/admin\/users\/([0-9a-f-]{36})(?:\/(disable|approve|reject|password|sessions))?$/;

/** What an account waiting for approval may still do. */
const PENDING_ALLOWED = new Set(['GET /api/me', 'PATCH /api/me', 'GET /api/me/sessions', 'DELETE /api/me/sessions', 'POST /api/password']);

// ---------- router ----------

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);

    // writes must come from our own pages
    if (req.method !== 'GET') {
      const origin = req.headers.get('origin');
      if (origin && origin !== url.origin) return fail(403, 'bad_origin', 'Request blocked.');
    }

    try {
      const route = `${req.method} ${url.pathname}`;
      if (route === 'POST /api/signup') return await signup(req, env);
      if (route === 'POST /api/login') return await login(req, env);
      if (route === 'POST /api/logout') return await logout(req, env);

      const user = await currentUser(req, env);
      if (!user) return fail(401, 'signed_out', 'مو مسجّل دخول.');
      if (!user.approved && !PENDING_ALLOWED.has(route))
        return fail(403, 'pending_approval', 'حسابك بانتظار موافقة صاحب التطبيق.');
      if (route === 'GET /api/me') return json(profile(user));
      if (route === 'PATCH /api/me') return await updateMe(req, env, user);
      if (route === 'GET /api/me/sessions') return await listSessions(env,user.id,user.tokenHash);
      if (route === 'DELETE /api/me/sessions') return await revokeSession(req,env,user.id,user.tokenHash);
      if (route === 'DELETE /api/me') return fail(403,'admin_only','حذف الحسابات حصراً من صفحة المستخدمين عند صاحب التطبيق.');
      const familySelf = await familySelfRoute(req, env, user, url);
      if (familySelf) return familySelf;
      if (url.pathname.startsWith('/api/admin/')) {
        if (user.role !== 'superadmin') return fail(403, 'forbidden', 'ما عندك صلاحية لهالشي.');
        if (route === 'GET /api/admin/action-password') return json({ configured: await actionPasswordConfigured(env) });
        if (route === 'POST /api/admin/action-password') {
          const body = await readJson<{ current?: unknown; next?: unknown }>(req, 2048);
          const next = typeof body?.next === 'string' ? body.next : '';
          if (next.length < 8 || next.length > 200) return fail(400, 'weak_password', 'كلمة التأكيد لازم تكون 8 أحرف على الأقل.');
          if (await actionPasswordConfigured(env) && !(await verifyActionPassword(env, body?.current)))
            return fail(403, 'wrong_confirmation', 'كلمة التأكيد الحالية غير صحيحة.');
          await setActionPassword(env, next);
          await env.DB.prepare('INSERT INTO audit (at, actor_id, group_id, action, target_id) VALUES (?, ?, NULL, ?, NULL)')
            .bind(Date.now(), user.id, 'action_password_changed').run();
          return json({ ok: true });
        }
        if (route === 'GET /api/admin/users') return await adminUsers(env);
        if (route === 'POST /api/admin/users/create') return await adminCreateUser(req, env, user);
        const m = url.pathname.match(ADMIN_USER);
        if (m && req.method === 'GET' && !m[2]) return await adminUserDetail(env,user,m[1]);
        if (m && req.method === 'DELETE' && !m[2]) return await adminDeleteUser(req,env,user,m[1]);
        if (m && m[2] === 'sessions' && req.method === 'DELETE') return await revokeSession(req,env,m[1],user.tokenHash);
        if (m && req.method === 'POST') {
          if (m[2] === 'disable') return await adminDisable(req, env, user, m[1]);
          if (m[2] === 'approve') return await adminApprove(env, user, m[1]);
          if (m[2] === 'reject') return await adminReject(env, user, m[1]);
          if (m[2] === 'password') return await adminResetPassword(req, env, user, m[1]);
        }
        return fail(404, 'not_found', 'Not found.');
      }
      const g = await groupsRoute(req, env, user, url.pathname);
      if (g) return g;
      const family = await familyRoute(req, env, user, url);
      if (family) return family;
      const o = await outingsRoute(req, env, user, url.pathname);
      if (o) return o;
      const b = await boardRoute(req, env, user, url);
      if (b) return b;
      const kh = await khatmaRoute(req, env, user, url.pathname);
      if (kh) return kh;
      const sh = await sharesRoute(req, env, user, url.pathname);
      if (sh) return sh;
      if (route === 'POST /api/password') return await changePassword(req, env, user);
      if (route === 'GET /api/progress') return await getProgress(env, user.id);
      if (route === 'PUT /api/progress') return await putProgress(req, env, user.id);
      return fail(404, 'not_found', 'Not found.');
    } catch (err) {
      console.error('api error', routeName(req), err);
      return fail(500, 'server_error', 'صار خطأ بالسيرفر. جرّب كمان مرة.');
    }
  },
} satisfies ExportedHandler<Env>;

function routeName(req: Request) { return `${req.method} ${new URL(req.url).pathname}`; }
