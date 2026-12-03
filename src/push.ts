/**
 * Web Push reminders. Opt-in per device (push_subs). A Cron Trigger runs every 15 minutes, looks at each device's
 * local time and sends the reminders whose slot just started, but only when there is something left to do
 * (it reads the user's synced progress). Payloads are encrypted with RFC 8291 (aes128gcm), signed with VAPID (RFC 8292).
 * The VAPID key pair is ONE Worker secret, VAPID_JWK (a P-256 private JWK); the public key is derived from it.
 */
import { Env, User, json, fail, readJson } from './http';

const b64u = (b: ArrayBuffer | Uint8Array) => {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = ''; for (const x of u) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64u = (s: string) => {
  const t = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  return Uint8Array.from(atob(t), c => c.charCodeAt(0));
};
const cat = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const enc = new TextEncoder();

// ---------- VAPID + encryption ----------

function jwk(env: Env): JsonWebKey | null {
  try { const k = JSON.parse(env.VAPID_JWK || ''); return k && k.d && k.x && k.y ? k : null; } catch { return null; }
}
export const publicKey = (env: Env): string | null => { const k = jwk(env); return k ? b64u(cat(new Uint8Array([4]), unb64u(k.x!), unb64u(k.y!))) : null; };

async function vapidHeader(env: Env, endpoint: string): Promise<string> {
  const k = jwk(env)!;
  const key = await crypto.subtle.importKey('jwk', k, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT || 'https://x5-study.x5-study-pwa.workers.dev' })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${claims}`));
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${publicKey(env)}`;
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, len: number): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
}

/** RFC 8291 aes128gcm body for one message. Exported for the test script. */
export async function encrypt(payload: Uint8Array, p256dh: string, auth: string): Promise<Uint8Array> {
  const ua = unb64u(p256dh), authSecret = unb64u(auth);
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, eph.privateKey, 256));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hkdf(authSecret, shared, cat(enc.encode('WebPush: info\0'), ua, asPub), 32);
  const cek = await hkdf(salt, prk, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, prk, enc.encode('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, cat(payload, new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 0x10, 0]); // record size 4096
  return cat(salt, rs, new Uint8Array([asPub.length]), asPub, body);
}

interface Sub { endpoint: string; user_id: string; p256dh: string; auth: string; kinds: string; tz: string; sent: string }

/** Returns false when the push service says the subscription is gone. */
async function send(env: Env, s: Sub, msg: { title: string; body: string; tag: string; url?: string }): Promise<boolean> {
  const body = await encrypt(enc.encode(JSON.stringify(msg)), s.p256dh, s.auth);
  const res = await fetch(s.endpoint, {
    method: 'POST',
    headers: { Authorization: await vapidHeader(env, s.endpoint), TTL: '14400', Urgency: 'normal', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream' },
    body,
  });
  if (res.status === 404 || res.status === 410) return false;
  if (!res.ok) console.error('push failed', res.status, new URL(s.endpoint).host);
  return true;
}

// ---------- API ----------

const KINDS = ['adhkar', 'wird', 'tasks', 'exams'];
const cleanKinds = (v: unknown) => (Array.isArray(v) ? v : []).filter((k): k is string => KINDS.includes(k as string)).filter((k, i, a) => a.indexOf(k) === i).join(',');
const goodTz = (tz: unknown) => { try { new Intl.DateTimeFormat('en', { timeZone: String(tz) }); return String(tz); } catch { return 'UTC'; } };

export async function pushRoute(req: Request, env: Env, me: User, path: string): Promise<Response | null> {
  if (!path.startsWith('/api/push')) return null;
  const route = `${req.method} ${path}`;
  if (route === 'GET /api/push/key') {
    const k = publicKey(env);
    return k ? json({ key: k }) : fail(503, 'push_off', 'التنبيهات مو مفعّلة على السيرفر.');
  }
  if (route === 'GET /api/push/status') {
    const endpoint = new URL(req.url).searchParams.get('endpoint') || '';
    const r = await env.DB.prepare('SELECT kinds FROM push_subs WHERE endpoint = ? AND user_id = ?').bind(endpoint, me.id).first<{ kinds: string }>();
    return json({ on: !!r, kinds: r ? r.kinds.split(',').filter(Boolean) : [] });
  }
  if (route === 'POST /api/push/subscribe') {
    const b = await readJson<{ sub?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } }; kinds?: unknown; tz?: unknown }>(req, 8 * 1024);
    const e = b?.sub?.endpoint, k = b?.sub?.keys;
    if (!b || typeof e !== 'string' || !e.startsWith('https://') || e.length > 1000 || !k?.p256dh || !k?.auth)
      return fail(400, 'bad_sub', 'بيانات الاشتراك مو صحيحة.');
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM push_subs WHERE user_id = ? AND endpoint != ?').bind(me.id, e).first<{ n: number }>();
    if ((n?.n || 0) >= 10) return fail(400, 'too_many', 'وصلت للحد الأقصى من الأجهزة.');
    await env.DB.prepare(
      `INSERT INTO push_subs (endpoint, user_id, p256dh, auth, kinds, tz, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT(endpoint) DO UPDATE SET user_id = ?2, p256dh = ?3, auth = ?4, kinds = ?5, tz = ?6`
    ).bind(e, me.id, k.p256dh, k.auth, cleanKinds(b.kinds), goodTz(b.tz), Date.now()).run();
    return json({ ok: true });
  }
  if (route === 'POST /api/push/unsubscribe') {
    const b = await readJson<{ endpoint?: string }>(req, 2048);
    if (!b || typeof b.endpoint !== 'string') return fail(400, 'bad_sub', 'بيانات غير صحيحة.');
    await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?').bind(b.endpoint, me.id).run();
    return json({ ok: true });
  }
  if (route === 'POST /api/push/test') {
    const b = await readJson<{ endpoint?: string }>(req, 2048);
    const s = await env.DB.prepare('SELECT * FROM push_subs WHERE endpoint = ? AND user_id = ?').bind(b?.endpoint || '', me.id).first<Sub>();
    if (!s) return fail(404, 'no_sub', 'هالجهاز مو مشترك.');
    const ok = await send(env, s, { title: 'X5 Plan', body: 'التنبيهات شغّالة على هالجهاز ✓', tag: 'test' });
    if (!ok) await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(s.endpoint).run();
    return ok ? json({ ok: true }) : fail(410, 'gone', 'الاشتراك انتهى. فعّل التنبيهات من جديد.');
  }
  return fail(404, 'not_found', 'Not found.');
}

// ---------- the Cron Trigger ----------

/** Local date (YYYY-MM-DD), minutes since midnight and weekday-free clock of a time zone. */
function localNow(tz: string, now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(now).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) };
}

interface Slot { id: string; kind: string; at: number }
const SLOTS: Slot[] = [
  { id: 'azs', kind: 'adhkar', at: 6 * 60 }, { id: 'azm', kind: 'adhkar', at: 17 * 60 }, { id: 'azn', kind: 'adhkar', at: 22 * 60 },
  { id: 'wird', kind: 'wird', at: 20 * 60 }, { id: 'tasks', kind: 'tasks', at: 8 * 60 }, { id: 'exams', kind: 'exams', at: 18 * 60 },
];
const WINDOW = 15; // minutes; must match the cron "*/15 * * * *"

/** What to say for a slot, or null when there is nothing left to do. `d` is the user's synced progress. */
export function message(slot: string, d: any, day: string): { title: string; body: string; tag: string } | null {
  const dd = (d?.adhkar?.day || {})[day] || {};
  const addDays = (k: string, n: number) => { const t = new Date(k + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  if (slot === 'azs') return dd.sabah ? null : { title: 'أذكار الصباح', body: 'ابدأ يومك بأذكار الصباح.', tag: 'azs' };
  if (slot === 'azm') return dd.masaa ? null : { title: 'أذكار المساء', body: 'وقت أذكار المساء.', tag: 'azm' };
  if (slot === 'azn') return dd.nawm ? null : { title: 'أذكار النوم', body: 'قبل ما تنام: أذكار النوم.', tag: 'azn' };
  if (slot === 'wird') {
    const goal = Math.max(1, Number(d?.quran?.goal) || 5), got = Number((d?.qlog || {})[day]) || 0;
    return got >= goal ? null : { title: 'ورد القرآن', body: `باقي ${goal - got} من ${goal} صفحات لوردك اليوم.`, tag: 'wird' };
  }
  if (slot === 'tasks') {
    const n = (Array.isArray(d?.todos) ? d.todos : []).filter((t: any) => !t.done && t.due && t.due <= day).length;
    return n ? { title: 'مهامك اليوم', body: n === 1 ? 'عندك مهمة مستحقة اليوم.' : `عندك ${n} مهام مستحقة اليوم.`, tag: 'tasks' } : null;
  }
  if (slot === 'exams') {
    const soon = (Array.isArray(d?.exams) ? d.exams : []).filter((e: any) => e.date && e.date >= day && e.date <= addDays(day, 7) && (Number(e.done) || 0) < (Number(e.total) || 0))
      .sort((a: any, b: any) => a.date.localeCompare(b.date))[0];
    if (!soon) return null;
    const left = Math.round((Date.parse(soon.date) - Date.parse(day)) / 86400000);
    return { title: 'امتحان قريب', body: `${String(soon.name).slice(0, 60)} ${left === 0 ? 'اليوم' : left === 1 ? 'بكرة' : `بعد ${left} أيام`}.`, tag: 'exams' };
  }
  return null;
}

export async function runReminders(env: Env, now = new Date()): Promise<number> {
  if (!jwk(env)) return 0;
  const { results } = await env.DB.prepare('SELECT * FROM push_subs WHERE kinds != \'\'').all<Sub>();
  const cache = new Map<string, any>();
  let sent = 0;
  for (const s of results) {
    const t = localNow(s.tz, now);
    const kinds = s.kinds.split(',');
    // keys look like "2026-12-03:azs"; anything from another day is dropped
    const done = s.sent.split(',').filter(k => k.startsWith(t.day + ':'));
    const due = SLOTS.filter(x => kinds.includes(x.kind) && t.min >= x.at && t.min < x.at + WINDOW && !done.includes(`${t.day}:${x.id}`));
    if (!due.length) continue;
    if (!cache.has(s.user_id)) {
      const r = await env.DB.prepare('SELECT data FROM progress WHERE user_id = ?').bind(s.user_id).first<{ data: string }>();
      let data: any = {}; try { data = r ? JSON.parse(r.data) : {}; } catch {}
      cache.set(s.user_id, data);
    }
    let alive = true;
    for (const slot of due) {
      done.push(`${t.day}:${slot.id}`);
      const m = message(slot.id, cache.get(s.user_id), t.day);
      if (!m) continue;
      try { alive = await send(env, s, { ...m }); } catch (e) { console.error('push error', e); }
      if (!alive) break;
      sent++;
    }
    if (!alive) await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(s.endpoint).run();
    else await env.DB.prepare('UPDATE push_subs SET sent = ? WHERE endpoint = ?').bind(done.join(','), s.endpoint).run();
  }
  return sent;
}
