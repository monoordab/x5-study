// Checks share packs against the LOCAL dev server.  Usage:  npx wrangler dev --port 8787   then   node scripts/test_shares.mjs
import { execSync } from 'node:child_process';
const BASE = 'http://127.0.0.1:8787', run = Math.random().toString(36).slice(2, 8);
let passed = 0, failed = 0;
const expect = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); ok ? passed++ : failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (got ${JSON.stringify(got)}${ok ? '' : `, want ${JSON.stringify(want)}`})`); };
const sql = q => execSync(`npx --yes wrangler@4 d1 execute x5-study --local --command "${q}"`, { stdio: 'pipe' });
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
const pw = 'Pw-' + run + '-long';
const boss = client('boss'), a = client('ann'), b = client('bob'), pend = client('pending');
for (const c of [boss, a, b, pend]) c.id = (await c.call('POST', 'signup', { email: `${c.label}.s${run}@example.test`, password: pw, name: c.label })).data?.id;
sql(`UPDATE users SET role='superadmin', approved=1 WHERE id='${boss.id}'`);
for (const c of [a, b]) await boss.call('POST', `admin/users/${c.id}/approve`);

let r = await a.call('POST', 'shares', { title: 'x' });
expect('an empty pack is refused', r.status, 400);
r = await a.call('POST', 'shares', {
  title: '  برنامج  ', habits: [{ name: 'مشي', freq: 'days', days: [1, 3, 9, 'x'], times: 99, target: 0, secret: 'no' }, { name: '' }],
  adhkar: [{ text: 'سبحان الله', target: 33 }, { text: '   ' }], books: [{ title: 'كتاب', author: 'مؤلف', total: -5, read: 50 }],
});
expect('ann makes a pack', r.status, 201);
const code = r.data.code;
r = await b.call('GET', 'shares/' + code);
expect('bob previews it, cleaned and without progress', r.data, {
  title: 'برنامج', from: 'ann',
  habits: [{ name: 'مشي', freq: 'days', days: [1, 3], times: 6, target: 1 }],
  adhkar: [{ text: 'سبحان الله', target: 33 }], books: [{ title: 'كتاب', author: 'مؤلف', total: 1 }],
});
r = await pend.call('GET', 'shares/' + code);
expect('an unapproved account cannot open it', r.status, 403);
r = await b.call('GET', 'shares/nope123456');
expect('unknown code', r.status, 404);
r = await b.call('GET', 'shares');
expect("bob doesn't see ann's list", r.data.shares, []);
await b.call('DELETE', 'shares/' + code);
r = await b.call('GET', 'shares/' + code);
expect("bob can't delete ann's pack", r.status, 200);
r = await a.call('GET', 'shares');
expect('ann lists hers', r.data.shares.map(s => s.code), [code]);
await a.call('DELETE', 'shares/' + code);
r = await b.call('GET', 'shares/' + code);
expect('ann deletes it', r.status, 404);
for (let i = 0; i < 20; i++) await a.call('POST', 'shares', { habits: [{ name: 'h' + i }] });
r = await a.call('POST', 'shares', { habits: [{ name: 'one more' }] });
expect('at most 20 packs', r.status, 400);
sql(`DELETE FROM users WHERE email LIKE '%@example.test'`);
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
