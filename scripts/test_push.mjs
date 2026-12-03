// Checks reminders (Web Push) against the LOCAL dev server, decrypting what the server sends with a fake push service.
// Usage:  npx wrangler dev --port 8787 --test-scheduled   then   node scripts/test_push.mjs   (needs VAPID_JWK in .dev.vars)
import { execSync } from 'node:child_process';
import http from 'node:http';
import { webcrypto as crypto } from 'node:crypto';

const BASE = 'http://127.0.0.1:8787', FAKE = 8799;
const run = Math.random().toString(36).slice(2, 8);
let passed = 0, failed = 0;
const expect = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); ok ? passed++ : failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (got ${JSON.stringify(got)}${ok ? '' : `, want ${JSON.stringify(want)}`})`); };
const sql = q => execSync(`npx --yes wrangler@4 d1 execute x5-study --local --command "${q}"`, { stdio: 'pipe' });
const b64u = b => Buffer.from(b).toString('base64url');

function client(label) {
  let cookie = '';
  async function call(method, path, body) {
    const res = await fetch(BASE + '/api/' + path, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}), origin: BASE }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    let data = null; try { data = await res.json(); } catch {}
    return { status: res.status, data };
  }
  return { label, call };
}

// ---- a fake push service that decrypts (RFC 8291, receiver side)
const received = [];
let ua; // { priv, pubRaw, auth }
async function hkdf(salt, ikm, info, len) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
}
async function decrypt(buf) {
  const salt = buf.subarray(0, 16), idlen = buf[20], asPub = buf.subarray(21, 21 + idlen), ct = buf.subarray(21 + idlen);
  const pub = await crypto.subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, ua.priv, 256));
  const e = new TextEncoder();
  const cat = (...a) => Buffer.concat(a.map(x => Buffer.from(x)));
  const prk = await hkdf(ua.auth, shared, cat(e.encode('WebPush: info\0'), ua.pubRaw, asPub), 32);
  const cek = await hkdf(salt, prk, e.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, prk, e.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, ct));
  return JSON.parse(Buffer.from(pt.subarray(0, pt.lastIndexOf(2))).toString());
}
const server = http.createServer((req, res) => {
  const chunks = []; req.on('data', c => chunks.push(c));
  req.on('end', async () => {
    try { received.push({ auth: req.headers.authorization, enc: req.headers['content-encoding'], msg: await decrypt(Buffer.concat(chunks)) }); } catch (e) { received.push({ error: String(e) }); }
    res.writeHead(201).end();
  });
}).listen(FAKE);

const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
ua = { priv: kp.privateKey, pubRaw: new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)), auth: crypto.getRandomValues(new Uint8Array(16)) };
const sub = { endpoint: `https://push.example.test/${run}`, keys: { p256dh: b64u(ua.pubRaw), auth: b64u(ua.auth) } };

const pw = 'Pw-' + run + '-long';
const boss = client('boss'), me = client('me'), other = client('other');
for (const c of [boss, me, other]) c.id = (await c.call('POST', 'signup', { email: `${c.label}.p${run}@example.test`, password: pw, name: c.label })).data?.id;
sql(`UPDATE users SET role='superadmin', approved=1 WHERE id='${boss.id}'`);
for (const c of [me, other]) await boss.call('POST', `admin/users/${c.id}/approve`);

let r = await me.call('GET', 'push/key');
expect('public key is served', [r.status, r.data.key?.length], [200, 87]);
r = await me.call('POST', 'push/subscribe', { sub: { endpoint: 'http://x', keys: { p256dh: 'a', auth: 'b' } }, kinds: ['tasks'] });
expect('plain-http endpoint refused', r.status, 400);
r = await me.call('POST', 'push/subscribe', { sub, kinds: ['tasks', 'bogus', 'tasks', 'wird'], tz: 'Nowhere/Land' });
expect('subscribe', r.status, 200);
r = await me.call('GET', 'push/status?endpoint=' + encodeURIComponent(sub.endpoint));
expect('only known kinds are kept, once', r.data, { on: true, kinds: ['tasks', 'wird'] });
r = await other.call('GET', 'push/status?endpoint=' + encodeURIComponent(sub.endpoint));
expect("someone else doesn't see my subscription", r.data.on, false);
r = await other.call('POST', 'push/test', { endpoint: sub.endpoint });
expect("someone else can't trigger my device", r.status, 404);
await other.call('POST', 'push/unsubscribe', { endpoint: sub.endpoint });
r = await me.call('GET', 'push/status?endpoint=' + encodeURIComponent(sub.endpoint));
expect("someone else can't remove my subscription", r.data.on, true);

// point the stored endpoint at the fake service (the API itself only accepts https)
sql(`UPDATE push_subs SET endpoint='http://127.0.0.1:${FAKE}/p' WHERE user_id='${me.id}'`);
sub.endpoint = `http://127.0.0.1:${FAKE}/p`;
r = await me.call('POST', 'push/test', { endpoint: sub.endpoint });
expect('test push accepted', r.status, 200);
expect('the device decrypts the message', received[0]?.msg, { title: 'X5 Plan', body: 'التنبيهات شغّالة على هالجهاز ✓', tag: 'test' });
expect('VAPID header + aes128gcm', [/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]{87}$/.test(received[0]?.auth || ''), received[0]?.enc], [true, 'aes128gcm']);

// scheduled run: pick a time zone where it is 08:00-08:15 right now, give the user a task due today
// pretend the tick is 04:05 UTC; in Asia/Dubai (UTC+4) that is 08:05, the tasks slot
const zone = 'Asia/Dubai', tick = Date.UTC(2026, 11, 3, 4, 5), day = '2026-12-03';
await me.call('PUT', 'progress', { data: { todos: [{ id: 't1', text: 'x', due: day, done: false }, { id: 't2', text: 'y', due: day, done: true }] }, base: 0, force: true });
sql(`UPDATE push_subs SET tz='${zone}', kinds='tasks,wird' WHERE user_id='${me.id}'`);
received.length = 0;
let res = await fetch(`${BASE}/cdn-cgi/handler/scheduled?cron=*%2F15+*+*+*+*&time=${tick}`); await new Promise(s => setTimeout(s, 1500));
expect('cron ran', res.status, 200);
expect('08:00 slot sends the tasks reminder (1 task left)', received.map(x => x.msg?.body), ['عندك مهمة مستحقة اليوم.']);
received.length = 0;
await fetch(`${BASE}/cdn-cgi/handler/scheduled?cron=*%2F15+*+*+*+*&time=${tick}`); await new Promise(s => setTimeout(s, 1500));
expect('the same slot is never sent twice', received.length, 0);

r = await me.call('POST', 'push/unsubscribe', { endpoint: sub.endpoint });
r = await me.call('GET', 'push/status?endpoint=' + encodeURIComponent(sub.endpoint));
expect('unsubscribe', r.data.on, false);

sql(`DELETE FROM users WHERE email LIKE '%@example.test'`);
server.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
