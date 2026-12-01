// Checks the opt-in group ranking against the LOCAL dev server.
// Usage:  npx wrangler dev   then   node scripts/test_board.mjs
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
const boss = client('boss'), a = client('ali'), b = client('basil'), out = client('outsider');
for (const c of [boss, a, b, out]) {
  const r = await c.call('POST', 'signup', { email: `${c.label}.b${run}@example.test`, password: pw, name: c.label });
  c.id = r.data?.id;
}
sql(`UPDATE users SET role='superadmin', approved=1 WHERE id='${boss.id}'`);
for (const c of [a, b, out]) await boss.call('POST', `admin/users/${c.id}/approve`);

const g = (await a.call('POST', 'groups', { name: 'دراسة' })).data.id;
const code = (await a.call('POST', `groups/${g}/invites`, {})).data.code;
await b.call('POST', `invites/${code}/join`);

const today = new Date().toISOString().slice(0, 10);
const ago = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
// ali: three days in a row ending yesterday (today still open), plus private things that must never show up
await a.call('PUT', 'progress', { base: 0, data: {
  daily: { [ago(1)]: { lang: true } }, vlog: { [ago(2)]: { x: 3 } }, mins: { [ago(3)]: { code: 40 } },
  log: { [ago(10)]: 99 }, qlog: { [ago(1)]: 7 }, books: [{ title: 'SECRET-BOOK' }], todos: [{ text: 'SECRET-TASK', done: false }],
} });
// basil: nonsense values are clamped
await b.call('PUT', 'progress', { base: 0, data: { mins: { [today]: { code: 999999 } }, log: { [today]: -50 }, vlog: 'oops' } });

const url = `groups/${g}/board?today=${today}`;
let r = await a.call('GET', url);
expect('member sees the board page', r.status, 200);
expect('sharing is off by default', r.data.sharing, false);
expect('no numbers before taking part', r.data.rows.length, 0);
r = await out.call('GET', url);
expect('outsider cannot see the board', r.status, 404);
r = await out.call('PUT', `groups/${g}/board`, { share: true });
expect('outsider cannot join the board', r.status, 404);
r = await client('nobody').call('GET', url);
expect('signed-out visitor is refused', r.status, 401);
r = await a.call('PUT', `groups/${g}/board`, { share: 'yes' });
expect('share must be true or false', r.status, 400);

await a.call('PUT', `groups/${g}/board`, { share: true });
r = await a.call('GET', url);
expect('only people who opted in are listed', r.data.rows.length, 1);
const me = r.data.rows[0];
expect('streak counts back from yesterday', me.streak, 3);
expect('active days this week', me.days, 3);
expect('lessons this week', me.lessons, 3);
expect('focus minutes this week', me.minutes, 40);
expect('older pages are not counted', me.pages, 0);
expect('no private text or Quran in the answer', /SECRET|qlog|todos|books|email|@/.test(JSON.stringify(r.data)), false);

r = await b.call('GET', url);
expect('someone not sharing sees no numbers', r.data.rows.length, 0);
expect('but sees how many take part', r.data.taking_part, 1);
await b.call('PUT', `groups/${g}/board`, { share: true, user_id: a.id });
r = await a.call('GET', url);
expect('second member appears after opting in', r.data.rows.length, 2);
const basil = r.data.rows.find(x => x.id === b.id);
expect('impossible minutes are capped to one day', basil.minutes, 1440);
expect('negative pages count as zero', basil.pages, 0);

await a.call('PUT', `groups/${g}/board`, { share: false });
r = await b.call('GET', url);
expect('switching off removes me at once', r.data.rows.some(x => x.id === a.id), false);

await b.call('DELETE', `groups/${g}/members/${b.id}`);
const code2 = (await a.call('POST', `groups/${g}/invites`, {})).data.code;
await b.call('POST', `invites/${code2}/join`);
r = await b.call('GET', url);
expect('leaving and rejoining starts with sharing off', r.data.sharing, false);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
