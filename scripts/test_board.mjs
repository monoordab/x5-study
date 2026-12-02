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

// ---------- rest days, frozen days and habits keep a streak going ----------
const cara = client('cara');
cara.id = (await cara.call('POST', 'signup', { email: `cara.b${run}@example.test`, password: pw, name: 'cara' })).data?.id;
sql(`UPDATE users SET approved=1 WHERE id='${cara.id}'`);
const code3 = (await a.call('POST', `groups/${g}/invites`, {})).data.code;
await cara.call('POST', `invites/${code3}/join`);
await cara.call('PUT', `groups/${g}/board`, { share: true });
const dowOf = d => new Date(d + 'T00:00:00Z').getUTCDay();
const put = data => cara.call('PUT', 'progress', { base: 0, force: true, data });
const streakOfCara = async () => (await cara.call('GET', url)).data.rows.find(x => x.id === cara.id).streak;
await put({ daily: { [ago(1)]: { lang: true }, [ago(3)]: { lang: true } } });
expect('a gap day breaks the streak', await streakOfCara(), 1);
await put({ daily: { [ago(1)]: { lang: true }, [ago(3)]: { lang: true } }, freeze: { [ago(2)]: true } });
expect('a frozen day bridges the gap', await streakOfCara(), 2);
await put({ daily: { [ago(1)]: { lang: true }, [ago(3)]: { lang: true } }, rest: { days: [dowOf(ago(2))] } });
expect('a rest day of the week bridges the gap', await streakOfCara(), 2);
await put({ hlog: { [ago(1)]: { h_x: 1 }, [ago(2)]: { h_x: 1 } } });
expect('a habit tick makes the day active', await streakOfCara(), 2);
await put({ hlog: { [ago(1)]: { h_x: 0 } } });
expect('a habit at zero does not', await streakOfCara(), 0);

// ---------- weekly goal ----------
for (const c of [a, b]) await c.call('PUT', `groups/${g}/board`, { share: true });
await a.call('PUT', 'progress', { base: 0, force: true, data: { mins: { [today]: { code: 30 } } } });
await b.call('PUT', 'progress', { base: 0, force: true, data: { mins: { [today]: { code: 20 } } } });
r = await b.call('PUT', `groups/${g}/goal`, { metric: 'minutes', target: 100 });
expect('a plain member cannot set the goal', r.status, 403);
r = await out.call('PUT', `groups/${g}/goal`, { metric: 'minutes', target: 100 });
expect('an outsider cannot set the goal', r.status, 404);
r = await a.call('PUT', `groups/${g}/goal`, { metric: 'coffee', target: 100 });
expect('the goal type must be one of the known ones', r.status, 400);
r = await a.call('PUT', `groups/${g}/goal`, { metric: 'minutes', target: 0 });
expect('the goal number must make sense', r.status, 400);
r = await a.call('PUT', `groups/${g}/goal`, { metric: 'minutes', target: 100 });
expect('the owner sets the goal', r.status, 200);
r = await b.call('GET', url);
expect('goal progress adds up this week', r.data.goal?.progress, 50);
expect('goal counts only the people who take part', r.data.goal?.contributors, 3);
await cara.call('PUT', `groups/${g}/board`, { share: false });
r = await b.call('GET', url);
expect('someone who stopped sharing no longer counts', r.data.goal?.contributors, 2);
r = await cara.call('GET', url);
expect('not taking part: no progress shown', r.data.goal?.progress, null);
r = await a.call('DELETE', `groups/${g}/goal`);
expect('the owner clears the goal', r.status, 200);
r = await a.call('GET', url);
expect('no goal after clearing', r.data.goal, null);

// ---------- cheers ----------
r = await a.call('POST', `groups/${g}/kudos?today=${today}`, { to: b.id });
expect('a cheer between two who take part works', r.data?.new, true);
r = await a.call('POST', `groups/${g}/kudos?today=${today}`, { to: b.id });
expect('the same person gets one cheer a day from you', r.data?.new, false);
r = await a.call('POST', `groups/${g}/kudos?today=${today}`, { to: a.id });
expect('you cannot cheer yourself', r.status, 400);
r = await a.call('POST', `groups/${g}/kudos?today=${today}`, { to: cara.id });
expect('you cannot cheer someone who is not taking part', r.status, 403);
r = await out.call('POST', `groups/${g}/kudos?today=${today}`, { to: b.id });
expect('an outsider cannot cheer', r.status, 404);
r = await cara.call('POST', `groups/${g}/kudos?today=${today}`, { to: b.id });
expect('you cannot cheer while not taking part yourself', r.status, 403);
r = await b.call('GET', url);
expect('the cheer shows on the receiver', r.data.rows.find(x => x.id === b.id).cheers, 1);
r = await a.call('GET', url);
expect('and I can see I already cheered', r.data.rows.find(x => x.id === b.id).cheered, true);
expect('cheers left today', r.data.cheers_left, 9);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
