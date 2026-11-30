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

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
}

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

function json(body: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}
const fail = (status: number, code: string, message: string) => json({ error: code, message }, status);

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

async function startSession(env: Env, userId: string): Promise<string> {
  const token = b64(crypto.getRandomValues(new Uint8Array(32)));
  const now = Date.now();
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256(token), userId, now, now + SESSION_DAYS * 864e5).run();
  return token;
}

async function currentUser(req: Request, env: Env): Promise<{ id: string; email: string; tokenHash: string } | null> {
  const token = readCookie(req, COOKIE);
  if (!token) return null;
  const tokenHash = await sha256(token);
  const row = await env.DB.prepare(
    'SELECT u.id, u.email, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?'
  ).bind(tokenHash).first<{ id: string; email: string; expires_at: number }>();
  if (!row) return null;
  if (row.expires_at < Date.now()) {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    return null;
  }
  return { id: row.id, email: row.email, tokenHash };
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

async function signup(req: Request, env: Env): Promise<Response> {
  const body = await readJson<{ email?: string; password?: string }>(req);
  const email = String(body?.email || '').trim().toLowerCase();
  const password = String(body?.password || '');
  if (!EMAIL_RE.test(email)) return fail(400, 'bad_email', 'الإيميل مو مزبوط.');
  if (password.length < 8 || password.length > 200) return fail(400, 'weak_password', 'كلمة المرور لازم تكون 8 أحرف على الأقل.');
  const exists = await env.DB.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first();
  if (exists) return fail(409, 'email_taken', 'في حساب بهالإيميل. سجّل دخول بدل ما تعمل حساب جديد.');

  const id = crypto.randomUUID();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  await env.DB.prepare('INSERT INTO users (id, email, pass_hash, pass_salt, pass_iter, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, email, await hashPassword(password, salt, PBKDF2_ITER), b64(salt), PBKDF2_ITER, Date.now()).run();
  const token = await startSession(env, id);
  return json({ email }, 201, { 'set-cookie': sessionCookie(token, SESSION_DAYS * 86400) });
}

async function login(req: Request, env: Env): Promise<Response> {
  const body = await readJson<{ email?: string; password?: string }>(req);
  const email = String(body?.email || '').trim().toLowerCase();
  const password = String(body?.password || '');
  const ip = req.headers.get('cf-connecting-ip') || 'unknown';
  const keys: [string, number][] = [[`ip:${ip}`, MAX_FAILS_PER_IP], [`email:${email}`, MAX_FAILS_PER_EMAIL]];
  if (await tooManyFails(env, keys)) return fail(429, 'too_many_attempts', 'محاولات كتير غلط. استنى ربع ساعة وجرّب.');

  const user = await env.DB.prepare('SELECT id, pass_hash, pass_salt, pass_iter FROM users WHERE email = ?').bind(email)
    .first<{ id: string; pass_hash: string; pass_salt: string; pass_iter: number }>();
  // hash even when the email is unknown, so the reply time does not reveal which emails exist
  const salt = user ? fromB64(user.pass_salt) : crypto.getRandomValues(new Uint8Array(16));
  const hash = await hashPassword(password, salt, user?.pass_iter || PBKDF2_ITER);
  if (!user || !sameBytes(hash, user.pass_hash)) {
    await recordFail(env, keys.map(k => k[0]));
    return fail(401, 'wrong_credentials', 'الإيميل أو كلمة المرور غلط.');
  }
  await env.DB.prepare('DELETE FROM login_attempts WHERE key = ?').bind(`email:${email}`).run();
  await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at < ?').bind(user.id, Date.now()).run();
  const token = await startSession(env, user.id);
  return json({ email }, 200, { 'set-cookie': sessionCookie(token, SESSION_DAYS * 86400) });
}

async function logout(req: Request, env: Env): Promise<Response> {
  const token = readCookie(req, COOKIE);
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });
}

async function changePassword(req: Request, env: Env, user: { id: string; tokenHash: string }): Promise<Response> {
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

// ---------- router ----------

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);

    // writes must come from our own pages
    if (req.method !== 'GET') {
      const origin = req.headers.get('origin');
      if (origin && origin !== url.origin) return fail(403, 'bad_origin', 'Request blocked.');
      if (!(req.headers.get('content-type') || '').includes('application/json') && req.method !== 'POST')
        return fail(415, 'json_only', 'JSON only.');
    }

    try {
      const route = `${req.method} ${url.pathname}`;
      if (route === 'POST /api/signup') return await signup(req, env);
      if (route === 'POST /api/login') return await login(req, env);
      if (route === 'POST /api/logout') return await logout(req, env);

      const user = await currentUser(req, env);
      if (!user) return fail(401, 'signed_out', 'مو مسجّل دخول.');
      if (route === 'GET /api/me') return json({ email: user.email });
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
