// Checks who can do what with "لمّات" (outings) against the LOCAL dev server.
// Usage:  npx wrangler dev   then   node scripts/test_outings.mjs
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
const boss = client('boss'), org = client('organiser'), adm = client('admin'), mem = client('member'), out = client('outsider');
for (const c of [boss, org, adm, mem, out]) {
  const r = await c.call('POST', 'signup', { email: `${c.label}.o${run}@example.test`, password: pw, name: c.label });
  c.id = r.data?.id;
}
sql(`UPDATE users SET role='superadmin', approved=1 WHERE id='${boss.id}'`);
for (const c of [org, adm, mem, out]) await boss.call('POST', `admin/users/${c.id}/approve`);

// group: org is owner, adm admin, mem member; out is not in it
const g = (await org.call('POST', 'groups', { name: 'ولاد العم' })).data.id;
for (const c of [adm, mem]) {
  const code = (await org.call('POST', `groups/${g}/invites`, { label: c.label })).data.code;
  await c.call('POST', `invites/${code}/join`);
}
await org.call('POST', `groups/${g}/members/${adm.id}/role`, { role: 'admin' });

// the member organises this one
let r = await mem.call('POST', `groups/${g}/outings`, { title: 'شوي الجمعة', places: ['المزرعة', 'النهر'], times: [{ label: 'الجمعة العصر', at: Date.now() + 3 * 864e5 }] });
expect('member creates an outing', r.status, 201);
const o = r.data.id;
r = await out.call('GET', `outings/${o}`);
expect('outsider cannot see the outing', r.status, 404);
r = await out.call('GET', `groups/${g}/outings`);
expect('outsider cannot list the group outings', r.status, 404);
r = await out.call('POST', `outings/${o}/rsvp`, { status: 'going' });
expect('outsider cannot RSVP', r.status, 404);

r = await org.call('GET', `outings/${o}`);
expect('group owner sees it', r.status, 200);
const place = r.data.options.find(x => x.kind === 'place').id;
const time = r.data.options.find(x => x.kind === 'time').id;

// everyone in the group
r = await adm.call('POST', `outings/${o}/options/${place}/vote`);
expect('admin votes', r.data?.voted, true);
r = await adm.call('POST', `outings/${o}/options/${place}/vote`);
expect('voting again takes the vote back', r.data?.voted, false);
r = await adm.call('POST', `outings/${o}/options`, { kind: 'place', label: 'الجبل' });
expect('anyone can suggest a place', r.status, 201);
r = await org.call('POST', `outings/${o}/rsvp`, { status: 'maybe' });
expect('owner says maybe', r.status, 200);
r = await org.call('POST', `outings/${o}/rsvp`, { status: 'yes please' });
expect('only going/maybe/no accepted', r.status, 400);

// items: claim only for yourself
r = await adm.call('POST', `outings/${o}/items`, { label: 'فحم' });
expect('admin adds an item', r.status, 201);
let d = (await mem.call('GET', `outings/${o}`)).data;
const item = d.items[0].id;
r = await adm.call('POST', `outings/${o}/items/${item}/claim`);
expect('admin takes the item', r.status, 200);
r = await org.call('POST', `outings/${o}/items/${item}/claim`);
expect('owner (manager) can free an item someone took', r.status, 200);
r = await org.call('POST', `outings/${o}/items/${item}/claim`);
expect('owner takes it', r.status, 200);
r = await adm.call('POST', `outings/${o}/items/${item}/claim`);
expect('admin (manager) can free it too', r.status, 200);
r = await mem.call('POST', `outings/${o}/items/${item}/claim`);
expect('member takes it', r.status, 200);
r = await adm.call('POST', `outings/${o}/items/${item}/claim`);
expect('admin frees member item (manager)', r.status, 200);
r = await adm.call('POST', `outings/${o}/items/${item}/claim`);
expect('admin takes it back', r.status, 200);
d = (await mem.call('GET', `outings/${o}`)).data;
expect('item shows who took it', d.items[0].claimed_by, adm.id);

// expenses: always "I paid"
r = await adm.call('POST', `outings/${o}/expenses`, { amount: 30, note: 'لحمة', paid_by: org.id });
expect('admin adds an expense', r.status, 201);
d = (await mem.call('GET', `outings/${o}`)).data;
expect('paid_by in the request is ignored', d.expenses[0].paid_by, adm.id);
r = await org.call('POST', `outings/${o}/expenses`, { amount: -5 });
expect('negative amount refused', r.status, 400);

// comments
r = await adm.call('POST', `outings/${o}/comments`, { body: 'أنا بجيب الفحم' });
expect('admin comments', r.status, 201);
d = (await mem.call('GET', `outings/${o}`)).data;
const cm = d.comments[0].id;
r = await mem.call('DELETE', `outings/${o}/comments/${cm}`);
expect('member cannot delete someone else\'s comment', r.status, 403);
r = await org.call('DELETE', `outings/${o}/comments/${cm}`);
expect('group owner can delete a comment', r.status, 200);

// managing the plan: organiser + group owner/admin only
const o2 = (await org.call('POST', `groups/${g}/outings`, { title: 'سهرة', places: ['بيت جدي'] })).data.id;
const p2 = (await org.call('GET', `outings/${o2}`)).data.options[0].id;
r = await mem.call('POST', `outings/${o2}/confirm`, { place_id: p2 });
expect('member cannot confirm someone else\'s outing', r.status, 403);
r = await mem.call('PATCH', `outings/${o2}`, { title: 'x' });
expect('member cannot rename someone else\'s outing', r.status, 403);
r = await mem.call('DELETE', `outings/${o2}`);
expect('member cannot delete someone else\'s outing', r.status, 403);
r = await mem.call('DELETE', `outings/${o2}/options/${p2}`);
expect('member cannot remove someone else\'s option', r.status, 403);
r = await mem.call('POST', `outings/${o}/confirm`, { place_id: place, time_id: time });
expect('organiser (a member) confirms own outing', r.status, 200);
r = await mem.call('POST', `outings/${o}/confirm`, { place_id: p2 });
expect('cannot confirm with an option from another outing', r.status, 400);
r = await adm.call('POST', `outings/${o}/options/${place}/vote`);
expect('voting closes once confirmed', r.status, 409);
r = await adm.call('POST', `outings/${o2}/cancel`);
expect('group admin can cancel any outing', r.status, 200);
r = await mem.call('POST', `outings/${o2}/rsvp`, { status: 'going' });
expect('no RSVP on a cancelled outing', r.status, 409);
r = await org.call('POST', `outings/${o2}/reopen`);
expect('organiser reopens it', r.status, 200);
r = await adm.call('DELETE', `outings/${o2}`);
expect('group admin can delete an outing', r.status, 200);

r = await mem.call('GET', `groups/${g}/outings`);
expect('list shows the remaining outing', r.data?.outings?.length, 1);
expect('list shows it confirmed', r.data?.outings?.[0]?.status, 'confirmed');

// "your next لمّة" on the Today screen
r = await mem.call('GET', 'outings/next');
expect('next outing is the confirmed one', r.data?.outing?.id, o);
r = await out.call('GET', 'outings/next');
expect('outsider gets no next outing', r.data?.outing, null);
await mem.call('POST', `outings/${o}/rsvp`, { status: 'no' });
r = await mem.call('GET', 'outings/next');
expect('a plan I declined is not shown', r.data?.outing, null);
const o3 = (await org.call('POST', `groups/${g}/outings`, { title: 'فطور' })).data.id;
r = await mem.call('GET', 'outings/next');
expect('falls back to a plan still being decided', r.data?.outing?.id, o3);
await org.call('POST', `outings/${o3}/cancel`);
r = await mem.call('GET', 'outings/next');
expect('cancelled plans are not shown', r.data?.outing, null);
r = await client('nobody').call('GET', 'outings/next');
expect('signed-out visitor is refused', r.status, 401);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
