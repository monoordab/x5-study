// Checks the group khatma against the LOCAL dev server.
// Usage:  npx wrangler dev   then   node scripts/test_khatma.mjs
import { execSync } from 'node:child_process';

const BASE = 'http://127.0.0.1:8787';
const run = Math.random().toString(36).slice(2, 8);
let passed = 0, failed = 0;

function client(label) {
  let cookie = '';
  async function call(method, path, body) {
    const res = await fetch(BASE + '/api/' + path, {
      method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}), origin: BASE },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    let data = null; try { data = await res.json(); } catch {}
    return { status: res.status, data };
  }
  return { label, call };
}
function expect(name, got, want) {
  const ok = got === want; if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (got ${got}${ok ? '' : `, want ${want}`})`);
}
const sql = q => execSync(`npx --yes wrangler@4 d1 execute x5-study --local --command "${q}"`, { stdio: 'pipe' });

const pw = 'Pw-' + run + '-long';
const boss = client('boss'), own = client('owner'), adm = client('admin'), mem = client('member'), mem2 = client('member2'), out = client('outsider');
for (const c of [boss, own, adm, mem, mem2, out]) {
  const r = await c.call('POST', 'signup', { email: `${c.label}.k${run}@example.test`, password: pw, name: c.label });
  c.id = r.data?.id;
}
sql(`UPDATE users SET role='superadmin', approved=1 WHERE id='${boss.id}'`);
for (const c of [own, adm, mem, mem2, out]) await boss.call('POST', `admin/users/${c.id}/approve`);

const g = (await own.call('POST', 'groups', { name: 'ختمة' })).data.id;
for (const c of [adm, mem, mem2]) {
  const code = (await own.call('POST', `groups/${g}/invites`, {})).data.code;
  await c.call('POST', `invites/${code}/join`);
}
await own.call('POST', `groups/${g}/members/${adm.id}/role`, { role: 'admin' });

let r = await mem.call('POST', `groups/${g}/khatmas`, { title: 'x' });
expect('a plain member cannot start a khatma', r.status, 403);
r = await out.call('POST', `groups/${g}/khatmas`, { title: 'x' });
expect('an outsider cannot start a khatma', r.status, 404);
r = await adm.call('POST', `groups/${g}/khatmas`, { title: 'ختمة رمضان' });
expect('an admin starts a khatma', r.status, 201);
const k = r.data.id;
r = await out.call('GET', `khatmas/${k}`);
expect('an outsider cannot see it', r.status, 404);
r = await out.call('GET', `groups/${g}/khatmas`);
expect('an outsider cannot list the group khatmas', r.status, 404);
r = await mem.call('GET', `khatmas/${k}`);
expect('a member sees 30 parts', r.data.parts.length, 30);
expect('all free at the start', r.data.parts.every(p => !p.user_id && !p.done), true);

r = await mem.call('POST', `khatmas/${k}/parts/1/claim`);
expect('a member takes a free part', r.data?.taken, true);
r = await mem2.call('POST', `khatmas/${k}/parts/1/claim`);
expect('nobody else can take a taken part', r.status, 409);
r = await mem2.call('POST', `khatmas/${k}/parts/1/done`);
expect('nobody can finish someone else\'s part', r.status, 403);
r = await mem2.call('POST', `khatmas/${k}/parts/2/done`);
expect('you cannot finish a part you did not take', r.status, 403);
r = await mem.call('POST', `khatmas/${k}/parts/31/claim`);
expect('only parts 1 to 30 exist', r.status === 404 || r.status === 400, true);
for (let j = 2; j <= 5; j++) await mem.call('POST', `khatmas/${k}/parts/${j}/claim`);
r = await mem.call('POST', `khatmas/${k}/parts/6/claim`);
expect('five unfinished parts at a time is the limit', r.status, 409);
r = await mem.call('POST', `khatmas/${k}/parts/5/claim`);
expect('taking your own part again gives it back', r.data?.taken, false);
r = await mem2.call('POST', `khatmas/${k}/parts/2/claim`);
expect('a plain member cannot free someone else\'s part', r.status, 409);
r = await adm.call('POST', `khatmas/${k}/parts/2/claim`);
expect('an admin can free it', r.data?.taken, false);

r = await mem.call('POST', `khatmas/${k}/parts/1/done`);
expect('the owner of a part finishes it', r.data?.done, true);
r = await mem.call('POST', `khatmas/${k}/parts/1/claim`);
expect('a finished part cannot be given back', r.status, 409);
r = await mem.call('GET', `groups/${g}/khatmas`);
expect('the list shows progress', r.data.khatmas[0].done, 1);
expect('and how many I still hold', r.data.khatmas[0].mine, 2);

// finish them all: everything gets taken and done by a few people
for (let j = 2; j <= 30; j++) {
  const who = j === 3 || j === 4 ? mem : j % 2 ? mem2 : own; // parts 3 and 4 are still held by mem
  if (j !== 3 && j !== 4) await who.call('POST', `khatmas/${k}/parts/${j}/claim`); // a second claim would give the part back
  await who.call('POST', `khatmas/${k}/parts/${j}/done`);
}
r = await own.call('GET', `khatmas/${k}`);
expect('the last part completes the khatma', r.data.khatma.status, 'complete');
r = await mem2.call('POST', `khatmas/${k}/parts/7/done`);
expect('undoing a part reopens it', r.data?.status, 'open');
await mem2.call('POST', `khatmas/${k}/parts/7/done`);

r = await mem.call('DELETE', `khatmas/${k}`);
expect('a plain member cannot delete a khatma', r.status, 403);
r = await adm.call('DELETE', `khatmas/${k}`);
expect('the person who started it can delete it', r.status, 200);

// at most three open at a time
for (let i = 0; i < 3; i++) await own.call('POST', `groups/${g}/khatmas`, { title: 'k' + i });
r = await own.call('POST', `groups/${g}/khatmas`, { title: 'one too many' });
expect('three open khatmas at most', r.status, 409);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
