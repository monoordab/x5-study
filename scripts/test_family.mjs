// Family space, consent, task and study-material name checks. LOCAL dev server only.
// Set WRANGLER_CLI to the Wrangler entry .js path when Wrangler is not on PATH.
import { execFileSync, execSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pbkdf2Sync, randomBytes } from 'node:crypto';

const BASE = process.argv[2] || 'http://127.0.0.1:8787';
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(BASE)) { console.error('Run this against the localhost dev server only.'); process.exit(2); }
const run = Math.random().toString(36).slice(2, 8), pw = `Family-${run}-password`, ownerEmail = `family-owner.${run}@example.test`;
const WRANGLER = process.env.WRANGLER_CLI;
function sql(query) {
  if (WRANGLER) execFileSync(process.execPath, [WRANGLER, 'd1', 'execute', 'x5-study', '--local', '--command', query], { stdio: 'pipe' });
  else {
    const dir = join(process.cwd(), '.wrangler/state/v3/d1/miniflare-D1DatabaseObject');
    const db = readdirSync(dir).find(name => name.endsWith('.sqlite') && name !== 'metadata.sqlite');
    if (!db) throw new Error('Local Wrangler D1 database not found.');
    execFileSync('python', ['-c', "import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); c.execute(sys.argv[2]); c.commit()", join(dir, db), query], { stdio: 'pipe' });
  }
}
function client(name) {
  let cookie = '';
  return {
    id: '',
    async call(method, path, body, headers = {}) {
      const res = await fetch(`${BASE}/api/${path}`, {
        method, headers: { ...(cookie ? { cookie } : {}), ...headers, origin: BASE },
        body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
      });
      const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
      const type = res.headers.get('content-type') || '';
      const data = type.includes('application/json') ? await res.json() : await res.arrayBuffer();
      return { status: res.status, data, headers: res.headers };
    },
    async signup() {
      const r = await this.call('POST', 'signup', { email: `${name}.${run}@example.test`, password: pw, name });
      this.id = r.data?.id; return r;
    },
  };
}
let passed = 0, failed = 0;
function expect(label, got, want) {
  const ok = got === want; passed += Number(ok); failed += Number(!ok);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}: ${got}${ok ? '' : ` (expected ${want})`}`);
}

const owner = client('family-owner'), student = client('family-student'), sibling = client('family-sibling'), outsider = client('family-outsider');
sql('DELETE FROM security_settings WHERE id = 1');
const ownerId = crypto.randomUUID(), salt = randomBytes(16), hash = pbkdf2Sync(pw, salt, 100000, 32, 'sha256').toString('base64');
sql(`INSERT INTO users (id,email,pass_hash,pass_salt,pass_iter,created_at,display_name,color,role,plan,disabled,approved,last_active_at) VALUES ('${ownerId}','${ownerEmail}','${hash}','${salt.toString('base64')}',100000,${Date.now()},'Family Test Owner','#8C96FF','superadmin','basic',0,1,NULL)`);
owner.id = ownerId;
expect('family owner login', (await owner.call('POST', 'login', { email: ownerEmail, password: pw })).status, 200);
for (const c of [student, sibling, outsider]) {
  const createdUser = await owner.call('POST', 'admin/users/create', { email: `${c.id || c === student ? 'student' : c === sibling ? 'sibling' : 'outsider'}.${run}@example.test`, name: c === student ? 'Family Student' : c === sibling ? 'Family Sibling' : 'Family Outsider', password: pw });
  expect('admin-created family account', createdUser.status, 201); c.id = createdUser.data.id;
  expect('family member login', (await c.call('POST', 'login', { email: createdUser.data.email, password: pw })).status, 200);
}

expect('action password starts unset locally', (await owner.call('GET', 'admin/action-password')).data.configured, false);
expect('superadmin sets action password', (await owner.call('POST', 'admin/action-password', { next: pw })).status, 200);
expect('group creation requires confirmation', (await owner.call('POST', 'groups', { name: 'Blocked' })).status, 403);
expect('wrong confirmation is rejected', (await owner.call('POST', 'groups', { name: 'Blocked', confirmation_password: 'wrong-password' })).status, 403);
const created = await owner.call('POST', 'groups', { name: 'Family test', confirmation_password: pw });
expect('create family space', created.status, 201);
const gid = created.data.id;
const inv = await owner.call('POST', `groups/${gid}/invites`, { label: 'student', days: 7 });
expect('create single-use invite', inv.status, 201);
expect('student joins space', (await student.call('POST', `invites/${inv.data.code}/join`)).status, 201);
expect('member cannot invite another person', (await student.call('POST', `groups/${gid}/invites`, {label:'no'})).status, 403);
const siblingInvite = await owner.call('POST', `groups/${gid}/invites`, { label: 'sibling', days: 7 });
expect('sibling joins space', (await sibling.call('POST', `invites/${siblingInvite.data.code}/join`)).status, 201);
expect('member removal requires confirmation', (await owner.call('DELETE', `groups/${gid}/members/${sibling.id}`)).status, 403);
expect('role change requires confirmation', (await owner.call('POST', `groups/${gid}/members/${sibling.id}/role`, { role: 'admin' })).status, 403);
expect('role change accepts confirmation', (await owner.call('POST', `groups/${gid}/members/${sibling.id}/role`, { role: 'admin', confirmation_password: pw })).status, 200);
expect('family admin cannot invite; only owner can', (await sibling.call('POST', `groups/${gid}/invites`, {label:'no'})).status, 403);
expect('role can be restored with confirmation', (await owner.call('POST', `groups/${gid}/members/${sibling.id}/role`, { role: 'member', confirmation_password: pw })).status, 200);

let r = await owner.call('GET', `groups/${gid}/family`);
expect('new profile is private by default', r.data.members.find(m => m.id === student.id).profile, null);
r = await student.call('GET', `groups/${gid}/family`);
expect('student can edit own profile privately', r.data.members.find(m => m.self).profile !== null, true);

const save = body => student.call('PUT', `groups/${gid}/family`, body);
r = await save({ level: 'bachelor', institution: 'Test University', program: 'IT', year: '2', subjects: 'Networks; Databases', share_study: false });
expect('save profile without sharing', r.status, 200);
const today = new Date().toISOString().slice(0, 10), yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
await student.call('PUT', 'progress', { base: 0, data: {
  courses: [{ name: 'A' }, { name: 'B' }],
  todos: [{ done: false, due: yesterday }, { done: false, due: today }, { done: true, doneAt: today }],
  exams: [{ name: 'Final', date: new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10) }],
} });
r = await owner.call('GET', `groups/${gid}/family`);
expect('member progress summary is shared even if client sends false', r.data.members.find(m => m.id === student.id).summary !== null, true);
expect('education profile remains private independently', r.data.members.find(m => m.id === student.id).profile, null);
r = await save({ level: 'bachelor', institution: 'Test University', program: 'IT', year: '2', subjects: 'Networks; Databases', share_study: false, share_profile: true });
expect('member can separately share education profile', r.data.profileShared, true);
r = await owner.call('GET', `groups/${gid}/family`);
expect('profile opt-in reveals education fields', r.data.members.find(m => m.id === student.id).profile.institution, 'Test University');
r = await save({ level: 'bachelor', institution: 'Test University', program: 'IT', year: '2', subjects: 'Networks; Databases', share_study: true });
expect('student opts into summary sharing', r.status, 200);
r = await owner.call('GET', `groups/${gid}/family`);
let shared = r.data.members.find(m => m.id === student.id);
expect('opt-in exposes safe summary', shared.summary !== null, true);
expect('summary contains course count', shared.summary.courses, 2);
expect('summary contains open task count', shared.summary.openTasks, 2);
expect('summary contains overdue count', shared.summary.overdueTasks, 1);
expect('summary omits task titles', Object.hasOwn(shared.summary, 'tasks'), false);

const dailyEntry = { study_date: today, subject: 'Databases', activity: 'Reviewed relational joins', minutes: 45 };
r = await student.call('POST', `groups/${gid}/family/daily`, dailyEntry);
expect('member records daily progress privately by default', r.status, 201);
const dailyId = r.data.id;
expect('student sees own private daily record', (await student.call('GET', `groups/${gid}/family/daily`)).data.entries.length, 1);
expect('manager cannot see daily record without separate consent', (await owner.call('GET', `groups/${gid}/family/daily`)).data.entries.length, 0);
expect('sibling cannot see another member daily record', (await sibling.call('GET', `groups/${gid}/family/daily`)).data.entries.length, 0);
r = await save({ level: 'bachelor', institution: 'Test University', program: 'IT', year: '2', subjects: 'Networks; Databases', share_study: true, share_daily: true });
expect('member separately opts into daily-record sharing', r.data.shareDaily, true);
expect('manager sees opted-in daily record', (await owner.call('GET', `groups/${gid}/family/daily`)).data.entries[0].activity, dailyEntry.activity);
expect('outsider cannot read daily records', (await outsider.call('GET', `groups/${gid}/family/daily`)).status, 404);

const due = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
r = await owner.call('POST', `groups/${gid}/family/tasks`, { assigned_to: student.id, title: 'Review chapter 3', subject: 'Databases', due_date: due });
expect('family manager assigns study task', r.status, 201);
const taskId = r.data.id;
expect('student sees assigned task', (await student.call('GET', `groups/${gid}/family/tasks`)).data.tasks.length, 1);
expect('sibling cannot see another student task', (await sibling.call('GET', `groups/${gid}/family/tasks`)).data.tasks.length, 0);
expect('student cannot assign family tasks', (await student.call('POST', `groups/${gid}/family/tasks`, { assigned_to: sibling.id, title: 'No', due_date: due })).status, 403);
expect('sibling cannot mark another task complete', (await sibling.call('PUT', `groups/${gid}/family/tasks/${taskId}/status`, { status: 'done' })).status, 403);
expect('assigned student marks task complete', (await student.call('PUT', `groups/${gid}/family/tasks/${taskId}/status`, { status: 'done' })).status, 200);
expect('task completion earns one family star', (await student.call('GET', `groups/${gid}/family`)).data.members.find(m => m.self).stars, 1);
await student.call('PUT', `groups/${gid}/family/tasks/${taskId}/status`, { status: 'open' });
await student.call('PUT', `groups/${gid}/family/tasks/${taskId}/status`, { status: 'done' });
expect('re-completing the task does not duplicate its star', (await owner.call('GET', `groups/${gid}/family`)).data.members.find(m => m.id === student.id).stars, 1);
expect('manager can edit task', (await owner.call('PATCH', `groups/${gid}/family/tasks/${taskId}`, { assigned_to: student.id, title: 'Review chapters 3 and 4', subject: 'Databases', due_date: due })).status, 200);
expect('manager can delete assigned task', (await owner.call('DELETE', `groups/${gid}/family/tasks/${taskId}`)).status, 200);
expect('earned star remains after task cleanup', (await owner.call('GET', `groups/${gid}/family`)).data.members.find(m => m.id === student.id).stars, 1);
expect('another member cannot delete daily record', (await sibling.call('DELETE', `groups/${gid}/family/daily/${dailyId}`)).status, 403);

const routine = await owner.call('POST', `groups/${gid}/family/tasks`, { assigned_to: student.id, title: 'Read Quran', subject: 'Quran', due_date: today, repeat_rule: 'daily', repeat_days: [] });
expect('manager assigns a daily routine', routine.status, 201);
expect('routine is visible each day while open', (await student.call('GET', `groups/${gid}/family/tasks?today=${today}`)).data.tasks.some(t => t.id === routine.data.id && t.repeat_rule === 'daily'), true);
expect('student completes daily routine', (await student.call('PUT', `groups/${gid}/family/tasks/${routine.data.id}/status?today=${today}`, { status: 'done' })).status, 200);
expect('daily routine completion earns a star', (await owner.call('GET', `groups/${gid}/family`)).data.members.find(m => m.id === student.id).stars, 2);
await student.call('PUT', `groups/${gid}/family/tasks/${routine.data.id}/status?today=${today}`, { status: 'open' });
await student.call('PUT', `groups/${gid}/family/tasks/${routine.data.id}/status?today=${today}`, { status: 'done' });
expect('rechecking one daily routine does not duplicate its star', (await owner.call('GET', `groups/${gid}/family`)).data.members.find(m => m.id === student.id).stars, 2);
const nextDay = new Date(Date.parse(today + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
const nextWeekday = (new Date(today + 'T12:00:00Z').getUTCDay() + 1) % 7;
const weekly = await owner.call('POST', `groups/${gid}/family/tasks`, { assigned_to: student.id, title: 'Weekly review', subject: 'Math', due_date: today, repeat_rule: 'weekdays', repeat_days: [nextWeekday] });
expect('manager assigns a selected-day routine', weekly.status, 201);
expect('routine cannot be checked on an unscheduled day', (await student.call('PUT', `groups/${gid}/family/tasks/${weekly.data.id}/status?today=${today}`, { status: 'done' })).status, 409);
expect('routine can be checked on its scheduled day', (await student.call('PUT', `groups/${gid}/family/tasks/${weekly.data.id}/status?today=${nextDay}`, { status: 'done' })).status, 200);

r = await outsider.call('GET', `groups/${gid}/family`);
const localNow = new Date(Date.now() + 180 * 60000), localDay = localNow.toISOString().slice(0, 10);
const friday = new Date(localNow); friday.setUTCHours(12, 0, 0, 0); friday.setUTCDate(friday.getUTCDate() - ((friday.getUTCDay() + 2) % 7));
const rewardWeek = friday.toISOString().slice(0, 10), prayerDays = Array.from({ length: 7 }, (_, i) => {
  const d = new Date(Date.parse(rewardWeek + 'T00:00:00Z') + i * 864e5), date = d.toISOString().slice(0, 10);
  const time = i === Math.floor((Date.parse(localDay + 'T00:00:00Z') - Date.parse(rewardWeek + 'T00:00:00Z')) / 864e5)
    ? `${String(localNow.getUTCHours()).padStart(2, '0')}:${String(localNow.getUTCMinutes()).padStart(2, '0')}` : '05:00';
  return { date, fajr: { time, grace: 30 }, dhuhr: { time: '12:00', grace: 25 }, asr: { time: '15:15', grace: 25 }, maghrib: { time: '18:00', grace: 25 }, isha: { time: '19:30', grace: 25 } };
});
expect('student cannot change family prayer schedule', (await student.call('PUT', `groups/${gid}/family/rewards/prayer-schedule`, { start: rewardWeek, timezone_offset: 180, days: prayerDays })).status, 403);
expect('manager saves seven-day prayer schedule', (await owner.call('PUT', `groups/${gid}/family/rewards/prayer-schedule`, { start: rewardWeek, timezone_offset: 180, days: prayerDays })).status, 200);
let wallet = await student.call('GET', `groups/${gid}/family/rewards?start=${rewardWeek}`);
expect('student has an individual balance including completed routines', wallet.data.balance, 4);
expect('daily earning cap is five stars', wallet.data.dailyCap, 5);
expect('comparison board includes every active family account', wallet.data.standings.length, 3);
expect('comparison board identifies each account separately', wallet.data.standings.some(m => m.id === sibling.id), true);
expect('fajr grace period is configurable at 30 minutes', wallet.data.schedule.find(x => x.prayer === 'fajr').grace_minutes, 30);
expect('other prayer grace period defaults to 25 minutes', wallet.data.schedule.find(x => x.prayer === 'asr').grace_minutes, 25);
expect('student logs an on-time fajr and earns a star', (await student.call('POST', `groups/${gid}/family/rewards/prayers`, { prayer: 'fajr' })).data.earned, true);
expect('prayer cannot be logged twice for the same day', (await student.call('POST', `groups/${gid}/family/rewards/prayers`, { prayer: 'fajr' })).status, 409);
for (const title of ['Cap check 1', 'Cap check 2']) {
  const task = await owner.call('POST', `groups/${gid}/family/tasks`, { assigned_to: student.id, title, due_date: localDay });
  await student.call('PUT', `groups/${gid}/family/tasks/${task.data.id}/status?today=${localDay}`, { status: 'done' });
}
wallet = await student.call('GET', `groups/${gid}/family/rewards?start=${rewardWeek}`);
expect('five-star daily cap applies across prayers, study, and tasks', wallet.data.earnedToday, 5);
expect('another new member starts with their own zero wallet', (await sibling.call('GET', `groups/${gid}/family/rewards?start=${rewardWeek}`)).data.balance, 0);
const rewardItem = await owner.call('POST', `groups/${gid}/family/rewards/items`, { title: 'هدية عشوائية', reward_type: 'gift', stars: 2 });
expect('manager adds a gift to the star shop', rewardItem.status, 201);
expect('student requests a shop gift', (await student.call('POST', `groups/${gid}/family/rewards/requests`, { item_id: rewardItem.data.id })).status, 201);
expect('shop request reserves its star cost', (await student.call('GET', `groups/${gid}/family/rewards?start=${rewardWeek}`)).data.balance, 4);
const pendingRequest = (await owner.call('GET', `groups/${gid}/family/rewards?start=${rewardWeek}`)).data.requests[0];
expect('manager sees each family member reward request', pendingRequest.user_id, student.id);
expect('other member cannot see that shop request', (await sibling.call('GET', `groups/${gid}/family/rewards?start=${rewardWeek}`)).data.requests.length, 0);
expect('manager denial refunds reserved stars', (await owner.call('PATCH', `groups/${gid}/family/rewards/requests/${pendingRequest.id}`, { status: 'denied' })).status, 200);
expect('denied reward restores the star balance', (await student.call('GET', `groups/${gid}/family/rewards?start=${rewardWeek}`)).data.balance, 6);
expect('non-member cannot read family', r.status, 404);
expect('non-member cannot list study materials', (await outsider.call('GET', `groups/${gid}/family/materials`)).status, 404);
r = await student.call('POST', `groups/${gid}/family/materials`, { title: 'Practice worksheet', subject: 'Math' });
expect('member adds a study material name', r.status, 201);
const materialId = r.data.id;
expect('family member sees shared material name', (await owner.call('GET', `groups/${gid}/family/materials`)).data.materials[0].title, 'Practice worksheet');
expect('outsider cannot see study material names', (await outsider.call('GET', `groups/${gid}/family/materials`)).status, 404);
expect('other member cannot delete a material name', (await sibling.call('DELETE', `groups/${gid}/family/materials/${materialId}`)).status, 403);
r = await student.call('DELETE', `groups/${gid}/family/materials/${materialId}`);
expect('creator deletes own material name', r.status, 200);
expect('material name removed from list', (await student.call('GET', `groups/${gid}/family/materials`)).data.materials.length, 0);
r = await save({ level: 'bachelor', institution: 'Test University', program: 'IT', year: '2', subjects: 'Networks; Databases', share_study: false, share_profile: false });
expect('member cannot disable mandatory progress sharing', r.data.shared, true);
r = await save({ level: 'bachelor', institution: 'Test University', program: 'IT', year: '2', subjects: 'Networks; Databases', share_study: false, share_daily: false });
expect('student can revoke daily sharing separately', r.data.shareDaily, false);
expect('daily entries become hidden after consent is revoked', (await owner.call('GET', `groups/${gid}/family/daily`)).data.entries.length, 0);
r = await owner.call('GET', `groups/${gid}/family`);
shared = r.data.members.find(m => m.id === student.id);
expect('member progress summary stays shared', shared.summary !== null, true);
expect('education profile can be hidden separately', shared.profile, null);

const courseList = await student.call('GET', `groups/${gid}/family/courses`);
expect('family catalog includes English and religious courses', courseList.data.courses.length >= 2, true);
const english = courseList.data.courses.find(c => c.slug === 'english-foundations');
expect('English course includes an organized lesson plan', english.lessons.length >= 8, true);
expect('member requests English course access', (await student.call('POST', `groups/${gid}/family/courses/${english.id}/requests`, {})).status, 201);
const courseQueue = await owner.call('GET', `groups/${gid}/family/courses`);
expect('manager receives an in-app pending course request', courseQueue.data.pendingCount, 1);
const englishRequest = courseQueue.data.requests.find(x => x.user_id === student.id);
expect('manager approves the course request', (await owner.call('PATCH', `groups/${gid}/family/courses/requests/${englishRequest.id}`, { status: 'approved' })).status, 200);
let studentCourses = await student.call('GET', `groups/${gid}/family/courses`);
const enrolledEnglish = studentCourses.data.courses.find(c => c.id === english.id);
expect('approval enrolls member and unlocks the course program', enrolledEnglish.enrolled, true);
expect('member can view the lesson plan after approval', enrolledEnglish.lessons.length >= 8, true);
const firstLesson = enrolledEnglish.lessons[0];
expect('course video links are blank before manager adds them', firstLesson.video_url, '');
expect('non-manager cannot add lessons or video links', (await student.call('POST', `groups/${gid}/family/courses/${english.id}/lessons`, { title: 'Unauthorized' })).status, 403);
expect('manager adds a video link to an English lesson', (await owner.call('PATCH', `groups/${gid}/family/courses/${english.id}/lessons/${firstLesson.id}`, { title: firstLesson.title, video_url: 'https://example.com/lesson-1' })).status, 200);
studentCourses = await student.call('GET', `groups/${gid}/family/courses`);
expect('enrolled member sees manager-provided lesson video', studentCourses.data.courses.find(c => c.id === english.id).lessons[0].video_url, 'https://example.com/lesson-1');
expect('another family member cannot view unapproved course videos', (await sibling.call('GET', `groups/${gid}/family/courses`)).data.courses.find(c => c.id === english.id).lessons[0].video_url, '');
const dini = studentCourses.data.courses.find(c => c.slug === 'islamic-foundations');
const diniReq = await student.call('POST', `groups/${gid}/family/courses/${dini.id}/requests`, {});
expect('member may request the second suggested course', diniReq.status, 201);
expect('manager can decline a course request', (await owner.call('PATCH', `groups/${gid}/family/courses/requests/${diniReq.data.id}`, { status: 'denied' })).status, 200);
expect('member may request a declined course again', (await student.call('POST', `groups/${gid}/family/courses/${dini.id}/requests`, {})).status, 201);

console.log(`\n${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
