// Admin account creation, password reset and activity metrics. LOCAL dev server only.
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const BASE = process.argv[2] || 'http://127.0.0.1:8787';
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(BASE)) { console.error('Run this against the localhost dev server only.'); process.exit(2); }
const WRANGLER = process.env.WRANGLER_CLI;
if (!WRANGLER) { console.error('Set WRANGLER_CLI to the Wrangler entry .js path.'); process.exit(2); }
const token = Math.random().toString(36).slice(2, 8), quote = s => `'${String(s).replaceAll("'", "''")}'`;
const email = `admin.${token}@example.test`, password = `Admin-${token}-initial`, newPassword = `Admin-${token}-changed`;
const id = crypto.randomUUID(), salt = randomBytes(16), iterations = 100_000;
const hash = pbkdf2Sync(password, salt, iterations, 32, 'sha256').toString('base64');
const salt64 = salt.toString('base64');
const sql = query => execFileSync(process.execPath, [WRANGLER, 'd1', 'execute', 'x5-study', '--local', '--command', query], { stdio: 'pipe' });
sql(`INSERT INTO users (id,email,pass_hash,pass_salt,pass_iter,created_at,display_name,color,role,plan,disabled,approved,last_active_at) VALUES (${quote(id)},${quote(email)},${quote(hash)},${quote(salt64)},${iterations},${Date.now()},'Family Test Owner','#8C96FF','superadmin','basic',0,1,NULL)`);

function client() {
  let cookie = '';
  return {
    async call(method, path, body) {
      const response = await fetch(`${BASE}/api/${path}`, { method, headers: { ...(cookie ? { cookie } : {}), origin: BASE }, body: body ? JSON.stringify(body) : undefined });
      const set = response.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
      return { status: response.status, data: await response.json() };
    },
  };
}
let passed = 0, failed = 0;
function expect(label, got, want) { const ok = got === want; passed += Number(ok); failed += Number(!ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${label}: ${got}${ok ? '' : ` (expected ${want})`}`); }

const owner = client(), member = client(), denied = client();
expect('owner login', (await owner.call('POST', 'login', { email, password })).status, 200);
expect('self-registration is closed', (await denied.call('POST', 'signup', { email: `${token}@example.test`, password, name: 'No' })).status, 403);
const username = `member_${token}`;
let r = await owner.call('POST', 'admin/users/create', { username, name: 'Family Member', password });
expect('admin creates an approved user', r.status, 201);
const memberId = r.data.id;
expect('username is assigned by the manager', r.data.username, username);
expect('created account is approved immediately', r.data.approved, true);
expect('new user can log in with username', (await member.call('POST', 'login', { identifier: username, password })).status, 200);
expect('duplicate username is rejected', (await owner.call('POST', 'admin/users/create', { username, name: 'Duplicate', password })).status, 409);
expect('non-admin cannot create accounts', (await member.call('POST', 'admin/users/create', { email: `bad.${token}@example.test`, name: 'Bad', password })).status, 403);
expect('new user is not a superadmin', (await member.call('GET', 'admin/users')).status, 403);

const today = new Date().toISOString().slice(0, 10);
await member.call('PUT', 'progress', { base: 0, data: { quran: { goal: 4 }, qlog: { [today]: 3 }, daily: { [today]: { deen: true } }, adhkar: { day: { [today]: { sabah: true, masaa: true } } } } });
r = await owner.call('GET', 'admin/users');
const row = r.data.users.find(u => u.id === memberId);
expect('admin sees weekly Quran page total', row.metrics.quranPages, 3);
expect('admin sees the adjustable Quran target', row.metrics.quranGoal, 4);
expect('admin sees morning adhkar days', row.metrics.morningDays, 1);
expect('admin sees evening adhkar days', row.metrics.eveningDays, 1);
expect('activity dashboard excludes raw private progress', Object.hasOwn(row, 'progress_data'), false);

expect('admin resets member password', (await owner.call('POST', `admin/users/${memberId}/password`, { password: newPassword })).status, 200);
expect('password reset invalidates existing session', (await member.call('GET', 'me')).status, 401);
expect('old password no longer works', (await client().call('POST', 'login', { identifier: username, password })).status, 401);
expect('new password works', (await client().call('POST', 'login', { identifier: username, password: newPassword })).status, 200);
expect('admin cannot reset owner password', (await owner.call('POST', `admin/users/${id}/password`, { password: newPassword })).status, 403);

console.log(`\n${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
