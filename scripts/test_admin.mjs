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
const actionPassword=`Action-${token}-123`, actionSalt=randomBytes(16);
sql(`INSERT INTO security_settings (id,action_password_hash,action_password_salt,iterations,updated_at) VALUES (1,${quote(pbkdf2Sync(actionPassword,actionSalt,100000,32,'sha256').toString('base64'))},${quote(actionSalt.toString('base64'))},100000,${Date.now()}) ON CONFLICT(id) DO UPDATE SET action_password_hash=excluded.action_password_hash,action_password_salt=excluded.action_password_salt,iterations=excluded.iterations,updated_at=excluded.updated_at`);
sql(`INSERT INTO users (id,email,pass_hash,pass_salt,pass_iter,created_at,display_name,color,role,plan,disabled,approved,last_active_at) VALUES (${quote(id)},${quote(email)},${quote(hash)},${quote(salt64)},${iterations},${Date.now()},'Family Test Owner','#8C96FF','superadmin','basic',0,1,NULL)`);

function client() {
  let cookie = '';
  return {
    async call(method, path, body) {
      const response = await fetch(`${BASE}/api/${path}`, { method, headers: { ...(cookie ? { cookie } : {}), origin: BASE, 'user-agent': 'X5 Test Browser' }, body: body ? JSON.stringify(body) : undefined });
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
const secondDevice=client();
expect('second device can log in', (await secondDevice.call('POST','login',{identifier:username,password})).status,200);
const ownSessions=await member.call('GET','me/sessions');
expect('member sees two valid sessions',ownSessions.data.sessions.length,2);
expect('current session is identified',ownSessions.data.sessions.filter(s=>s.current).length,1);
expect('browser name stored for new sessions',ownSessions.data.sessions[0].user_agent,'X5 Test Browser');
const currentSession=ownSessions.data.sessions.find(s=>s.current).id;
expect('cannot revoke own current session through session list',(await member.call('DELETE','me/sessions',{id:currentSession})).status,400);
expect('member cannot revoke via admin API',(await member.call('DELETE',`admin/users/${memberId}/sessions`,{id:currentSession})).status,403);
const otherSession=ownSessions.data.sessions.find(s=>!s.current).id;
expect('owner sees member sessions',(await owner.call('GET',`admin/users/${memberId}`)).data.sessions.length,2);
expect('owner can end a selected member session',(await owner.call('DELETE',`admin/users/${memberId}/sessions`,{id:otherSession})).status,200);
expect('ended device loses access',(await secondDevice.call('GET','me')).status,401);
expect('other device stays signed in',(await member.call('GET','me')).status,200);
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

expect('member cannot delete own account', (await member.call('DELETE','me',{password})).status,403);
expect('member cannot open admin user file', (await member.call('GET',`admin/users/${memberId}`)).status,403);
expect('owner sees member account file', (await owner.call('GET',`admin/users/${memberId}`)).data.account.username,username);
expect('action password is configured', (await owner.call('GET','admin/action-password')).data.configured,true);
const group=await owner.call('POST','groups',{name:`Test Family ${token}`,confirmation_password:actionPassword});
expect('owner creates a family space',group.status,201);
const supervisorName=`super_${token}`;
expect('supervisor creation needs action password',(await owner.call('POST','admin/users/create',{username:supervisorName,name:'Supervisor',password,family_group_id:group.data.id,family_role:'admin'})).status,403);
const supervisor=await owner.call('POST','admin/users/create',{username:supervisorName,name:'Supervisor',password,family_group_id:group.data.id,family_role:'admin',confirmation_password:actionPassword});
expect('owner creates family supervisor',supervisor.status,201);
const supervisorFile=await owner.call('GET',`admin/users/${supervisor.data.id}`);
expect('family supervisor role saved in membership',supervisorFile.data.memberships[0].role,'admin');
expect('global account role remains user',supervisorFile.data.account.role,'user');
expect('non-owner cannot add a supervisor to space',(await member.call('POST','admin/users/create',{username:`bad_${token}`,name:'Bad',password,family_group_id:group.data.id,family_role:'admin',confirmation_password:actionPassword})).status,403);
const courseId=crypto.randomUUID(),requestId=crypto.randomUUID(),rewardId=crypto.randomUUID();
sql(`INSERT INTO family_courses(id,group_id,title,created_by,created_at) VALUES (${quote(courseId)},${quote(group.data.id)},'Test course',${quote(id)},${Date.now()})`);
sql(`INSERT INTO family_course_requests(id,group_id,user_id,course_id,status,created_at) VALUES (${quote(requestId)},${quote(group.data.id)},${quote(supervisor.data.id)},${quote(courseId)},'approved',${Date.now()})`);
sql(`INSERT INTO family_course_enrollments(group_id,course_id,user_id,request_id,enrolled_at,enrolled_by) VALUES (${quote(group.data.id)},${quote(courseId)},${quote(supervisor.data.id)},${quote(requestId)},${Date.now()},${quote(id)})`);
sql(`INSERT INTO family_reward_requests(id,group_id,user_id,reward_type,title,stars,amount_syp,created_at) VALUES (${quote(rewardId)},${quote(group.data.id)},${quote(supervisor.data.id)},'gift','Test gift',2,20,${Date.now()})`);
const withRequests=await owner.call('GET',`admin/users/${supervisor.data.id}`);
expect('owner sees this user shop request',withRequests.data.rewardRequests[0].title,'Test gift');
expect('owner sees this user course request',withRequests.data.courseRequests[0].title,'Test course');
expect('delete requires action password',(await owner.call('DELETE',`admin/users/${supervisor.data.id}`,{confirmation_password:'wrong'})).status,403);
expect('owner can delete an enrolled family supervisor',(await owner.call('DELETE',`admin/users/${supervisor.data.id}`,{confirmation_password:actionPassword})).status,200);
expect('deleted account file is gone',(await owner.call('GET',`admin/users/${supervisor.data.id}`)).status,404);

expect('admin resets member password', (await owner.call('POST', `admin/users/${memberId}/password`, { password: newPassword })).status, 200);
expect('password reset invalidates existing session', (await member.call('GET', 'me')).status, 401);
expect('old password no longer works', (await client().call('POST', 'login', { identifier: username, password })).status, 401);
expect('new password works', (await client().call('POST', 'login', { identifier: username, password: newPassword })).status, 200);
expect('admin cannot reset owner password', (await owner.call('POST', `admin/users/${id}/password`, { password: newPassword })).status, 403);

console.log(`\n${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
