// Checks every rule in docs/permissions.md against the LOCAL dev server.
// Usage:  npx wrangler dev   (in another terminal)   then   node scripts/test_permissions.mjs
// It creates throw-away accounts and makes one of them app owner through the local database,
// so it only runs against localhost.

import { execSync } from 'node:child_process';

const BASE = process.argv[2] || 'http://127.0.0.1:8787';
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(BASE)) { console.error('Run this against the local dev server only.'); process.exit(2); }
const run = Math.random().toString(36).slice(2, 8);
let passed = 0, failed = 0;

function client(label) {
  let cookie = '';
  async function call(method, path, body) {
    const res = await fetch(BASE + '/api/' + path, {
      method,
      headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}), origin: BASE },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    let data = null; try { data = await res.json(); } catch {}
    return { status: res.status, data };
  }
  return { label, call };
}

function expect(name, got, want) {
  const ok = Array.isArray(want) ? want.includes(got) : got === want;
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (got ${got}${ok ? '' : `, want ${want}`})`);
}

const sql = q => execSync(`npx --yes wrangler@4 d1 execute x5-study --local --command "${q}"`, { stdio: 'pipe' });

const pw = 'Pw-' + run + '-long';
const boss = client('boss'), owner = client('owner'), admin = client('admin'), member = client('member'), other = client('member2'), stranger = client('stranger'), late = client('late');
const all = [boss, owner, admin, member, other, stranger, late];
const names = { boss: 'Boss', owner: 'Omar', admin: 'Ali', member: 'Hasan', member2: 'Sami', stranger: 'Out', late: 'Late' };

for (const c of all) {
  const r = await c.call('POST', 'signup', { email: `${c.label}.${run}@example.test`, password: pw, name: names[c.label] });
  expect(`${c.label} signs up`, r.status, 201);
  c.id = r.data?.id;
}
// the app owner can only be made in the database
sql(`UPDATE users SET role='superadmin', approved=1 WHERE id='${boss.id}'`);

// ---------- approval ----------
let r = await owner.call('GET', 'me');
expect('new account starts unapproved', r.data?.approved, false);
r = await owner.call('POST', 'groups', { name: 'x' });
expect('unapproved account cannot create a group', r.status, 403);
r = await owner.call('PUT', 'progress', { data: { a: 1 }, base: 0 });
expect('unapproved account cannot sync progress', r.status, 403);
r = await owner.call('GET', 'admin/users');
expect('unapproved account cannot open admin', r.status, 403);
r = await owner.call('POST', `admin/users/${owner.id}/approve`);
expect('nobody can approve themselves', r.status, 403);
r = await boss.call('GET', 'admin/users');
expect('app owner lists accounts', r.status, 200);
expect('waiting accounts are listed', r.data?.users?.filter(u => !u.approved).length >= 6, true);
for (const c of [owner, admin, member, other, stranger]) {
  r = await boss.call('POST', `admin/users/${c.id}/approve`);
  expect(`app owner approves ${c.label}`, r.status, 200);
}
r = await boss.call('POST', `admin/users/${owner.id}/reject`);
expect('an approved account cannot be rejected (deleted)', r.status, 404);
r = await owner.call('GET', 'me');
expect('approved account reads approved', r.data?.approved, true);

// account fields that must never be settable
r = await member.call('PATCH', 'me', { role: 'superadmin', plan: 'x5', name: 'Hasan' });
expect('member PATCH /me only changes the name', r.status, 200);
r = await member.call('GET', 'me');
expect('member role stays user', r.data?.role, 'user');
expect('member plan stays basic', r.data?.plan, 'basic');
r = await member.call('GET', 'admin/users');
expect('member cannot list all users', r.status, 403);
r = await member.call('POST', `admin/users/${owner.id}/disable`, { disabled: true });
expect('member cannot switch off another account', r.status, 403);
r = await member.call('POST', `admin/users/${late.id}/approve`);
expect('member cannot approve accounts', r.status, 403);

// ---------- groups and single-use invites ----------
r = await owner.call('POST', 'groups', { name: 'ولاد العم' });
expect('owner creates group', r.status, 201);
const gid = r.data.id;
const invite = async (by, label) => (await by.call('POST', `groups/${gid}/invites`, { days: 7, label, max_uses: 50 })).data?.code;
for (const c of [admin, member, other]) {
  const code = await invite(owner, names[c.label]);
  r = await c.call('POST', `invites/${code}/join`);
  expect(`${c.label} joins with own link`, r.status, 201);
  if (c === admin) { r = await stranger.call('POST', `invites/${code}/join`); expect('a used link is refused (max_uses in the request is ignored)', r.status, 404); }
}
const forLate = await invite(owner, 'Late');
r = await late.call('POST', `invites/${forLate}/join`);
expect('unapproved account cannot use an invite', r.status, 403);
r = await late.call('GET', `groups/${gid}`);
expect('unapproved account cannot see the group', r.status, 403);

// visibility
r = await stranger.call('GET', `groups/${gid}`);
expect('stranger cannot see the group', r.status, 404);
r = await member.call('GET', `groups/${gid}`);
expect('member sees the group', r.status, 200);
expect('members list has no emails', JSON.stringify(r.data).includes('@example.test'), false);
r = await member.call('GET', `groups/${gid}/audit`);
expect('member cannot read activity log', r.status, 403);

// member limits
r = await member.call('POST', `groups/${gid}/members/${member.id}/role`, { role: 'admin' });
expect('member cannot make self admin', r.status, 403);
r = await member.call('POST', `groups/${gid}/invites`, {});
expect('member cannot create invites', r.status, 403);
r = await member.call('DELETE', `groups/${gid}/members/${other.id}`);
expect('member cannot remove another member', r.status, 403);
r = await member.call('PATCH', `groups/${gid}`, { name: 'x' });
expect('member cannot rename group', r.status, 403);
r = await member.call('DELETE', `groups/${gid}`);
expect('member cannot delete group', r.status, 403);
r = await member.call('POST', `groups/${gid}/transfer`, { user_id: member.id });
expect('member cannot take ownership', r.status, 403);

// promote admin
r = await owner.call('POST', `groups/${gid}/members/${admin.id}/role`, { role: 'admin' });
expect('owner makes Ali admin', r.status, 200);
r = await owner.call('POST', `groups/${gid}/members/${admin.id}/role`, { role: 'owner' });
expect('nobody can set role "owner" directly', r.status, 400);

// admin limits
r = await admin.call('POST', `groups/${gid}/members/${member.id}/role`, { role: 'admin' });
expect('admin cannot promote others', r.status, 403);
r = await admin.call('DELETE', `groups/${gid}/members/${owner.id}`);
expect('admin cannot remove owner', r.status, 403);
r = await admin.call('DELETE', `groups/${gid}`);
expect('admin cannot delete group', r.status, 403);
r = await admin.call('POST', `groups/${gid}/transfer`, { user_id: admin.id });
expect('admin cannot take ownership', r.status, 403);
r = await admin.call('PATCH', `groups/${gid}`, { name: 'ولاد العم ٢' });
expect('admin renames group', r.status, 200);
const byAdmin = await invite(admin, 'Out');
expect('admin creates invite', typeof byAdmin, 'string');
r = await admin.call('DELETE', `groups/${gid}/members/${other.id}`);
expect('admin removes a member', r.status, 200);
r = await admin.call('GET', `groups/${gid}/audit`);
expect('admin reads activity log', r.status, 200);

// revoke
r = await owner.call('DELETE', `invites/${byAdmin}`);
expect('owner revokes invite', r.status, 200);
r = await stranger.call('POST', `invites/${byAdmin}/join`);
expect('revoked invite refused', r.status, 404);
const fresh = await invite(owner, 'Out');
r = await stranger.call('POST', `invites/${fresh}/join`);
expect('stranger joins with a fresh link', r.status, 201);

// owner powers and rules
r = await owner.call('DELETE', `groups/${gid}/members/${owner.id}`);
expect('owner cannot leave without handing over', r.status, 409);
r = await owner.call('DELETE', `groups/${gid}/members/${admin.id}`);
expect('owner removes an admin', r.status, 200);
r = await member.call('DELETE', `groups/${gid}/members/${member.id}`);
expect('member leaves', r.status, 200);
r = await owner.call('POST', `groups/${gid}/transfer`, { user_id: stranger.id });
expect('owner hands ownership to a member', r.status, 200);
r = await owner.call('DELETE', `groups/${gid}`);
expect('old owner (now admin) cannot delete group', r.status, 403);

// app owner powers
r = await boss.call('POST', `admin/users/${boss.id}/disable`, { disabled: true });
expect('app owner cannot switch off own account', r.status, 403);
r = await boss.call('POST', `admin/users/${other.id}/disable`, { disabled: true });
expect('app owner switches off an account', r.status, 200);
r = await other.call('GET', 'me');
expect('switched-off account is signed out', r.status, 401);
r = await other.call('POST', 'login', { email: `member2.${run}@example.test`, password: pw });
expect('switched-off account cannot sign in', r.status, 403);
r = await boss.call('POST', `admin/users/${late.id}/reject`);
expect('app owner rejects a waiting account', r.status, 200);
r = await late.call('GET', 'me');
expect('rejected account is gone', r.status, 401);

// account deletion
r = await stranger.call('DELETE', 'me', { password: 'wrong' });
expect('delete account needs the right password', r.status, 401);
r = await stranger.call('DELETE', 'me', { password: pw });
expect('owner of a group with members cannot delete account', r.status, 409);
r = await member.call('DELETE', 'me', { password: pw });
expect('member deletes own account', r.status, 200);
r = await member.call('GET', 'me');
expect('deleted account is signed out', r.status, 401);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
