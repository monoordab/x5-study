// Checks every rule in docs/permissions.md against a running server.
// Usage:  npx wrangler dev   (in another terminal)   then   node scripts/test_permissions.mjs [baseUrl]
// Creates throw-away accounts with random emails on the server it is pointed at — use the local dev server.

const BASE = process.argv[2] || 'http://127.0.0.1:8787';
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

const pw = 'Pw-' + run + '-long';
const owner = client('owner'), admin = client('admin'), member = client('member'), other = client('member2'), stranger = client('stranger');

for (const [c, n] of [[owner, 'Omar'], [admin, 'Ali'], [member, 'Hasan'], [other, 'Sami'], [stranger, 'Out']]) {
  const r = await c.call('POST', 'signup', { email: `${c.label}.${run}@example.test`, password: pw, name: n });
  expect(`${c.label} signs up`, r.status, 201);
  c.id = r.data?.id;
}

// account fields that must never be settable
let r = await member.call('PATCH', 'me', { role: 'superadmin', plan: 'x5', name: 'Hasan' });
expect('member PATCH /me with role+plan is accepted only for name', r.status, 200);
r = await member.call('GET', 'me');
expect('member role stays user', r.data?.role, 'user');
expect('member plan stays basic', r.data?.plan, 'basic');
r = await member.call('GET', 'admin/users');
expect('member cannot list all users', r.status, 403);
r = await member.call('POST', `admin/users/${owner.id}/disable`, { disabled: true });
expect('member cannot switch off another account', r.status, 403);

// group set-up
r = await owner.call('POST', 'groups', { name: 'ولاد العم' });
expect('owner creates group', r.status, 201);
const gid = r.data.id;
r = await owner.call('POST', `groups/${gid}/invites`, { days: 7 });
expect('owner creates invite', r.status, 201);
const code = r.data.code;
for (const c of [admin, member, other]) {
  r = await c.call('POST', `invites/${code}/join`);
  expect(`${c.label} joins with invite`, r.status, 201);
}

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
r = await admin.call('POST', `groups/${gid}/invites`, { days: 1, max_uses: 1 });
expect('admin creates invite', r.status, 201);
const one = r.data.code;
r = await admin.call('DELETE', `groups/${gid}/members/${other.id}`);
expect('admin removes a member', r.status, 200);
r = await admin.call('GET', `groups/${gid}/audit`);
expect('admin reads activity log', r.status, 200);

// invite limits
r = await stranger.call('POST', `invites/${one}/join`);
expect('one-use invite works once', r.status, 201);
r = await other.call('POST', `invites/${one}/join`);
expect('one-use invite refused the second time', r.status, 404);
r = await owner.call('DELETE', `invites/${code}`);
expect('owner revokes invite', r.status, 200);
r = await other.call('POST', `invites/${code}/join`);
expect('revoked invite refused', r.status, 404);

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
