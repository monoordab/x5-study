/** Family study space: each student owns their plan and opts in before its summary is visible. */
import { Env, User, json, fail, readJson, cleanName } from './http';
import { myRole, log } from './groups';
import { stats, todayFrom } from './board';

const ID = '([0-9a-f-]{36})';
const ITEM_ID = '([0-9a-f-]{36})';
const HIDDEN = () => fail(404, 'not_found', 'مساحة العيلة مو موجودة، أو إنت مو عضو فيها.');

type ProfileRow = {
  id: string; name: string; color: string; role: string; joined_at: number;
  level: string | null; institution: string | null; program: string | null; year: string | null; subjects: string | null;
  share_study: number; share_daily: number; stars: number; progress: string | null; updated_at: number | null;
};
type StudyData = {
  courses?: unknown[]; todos?: { done?: boolean; due?: string }[]; exams?: { name?: string; date?: string }[];
  [key: string]: unknown;
};
const cleanField = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, max);
const validDay = (v: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const parsed = new Date(v + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === v;
};

function studySummary(raw: string | null, today: string) {
  let d: StudyData = {};
  try { const parsed = JSON.parse(raw || '{}'); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) d = parsed; } catch {}
  const todos = Array.isArray(d.todos) ? d.todos : [];
  const exams = Array.isArray(d.exams) ? d.exams : [];
  const upcoming = exams.filter(e => typeof e?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && e.date >= today).sort((a, b) => a.date!.localeCompare(b.date!));
  return {
    ...stats(d as Parameters<typeof stats>[0], today),
    courses: Array.isArray(d.courses) ? d.courses.length : 0,
    openTasks: todos.filter(t => t && !t.done).length,
    overdueTasks: todos.filter(t => t && !t.done && /^\d{4}-\d{2}-\d{2}$/.test(t.due || '') && t.due! < today).length,
    examsSoon: upcoming.filter(e => e.date! <= new Date(Date.parse(today + 'T00:00:00Z') + 7 * 864e5).toISOString().slice(0, 10)).length,
    nextExam: upcoming[0]?.date || null,
  };
}

async function family(req: Request, env: Env, me: User, gid: string, url: URL) {
  if (!(await myRole(env, gid, me.id))) return HIDDEN();
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.display_name AS name, u.color, m.role, m.joined_at,
            p.level, p.institution, p.program, p.year, p.subjects, COALESCE(p.share_study, 0) AS share_study,
            pr.data AS progress, pr.updated_at,
            COALESCE((SELECT COUNT(*) FROM family_star_awards s WHERE s.group_id = m.group_id AND s.user_id = m.user_id), 0) +
            COALESCE((SELECT COUNT(*) FROM family_routine_star_awards s WHERE s.group_id = m.group_id AND s.user_id = m.user_id), 0) AS stars,
            COALESCE(p.share_daily, 0) AS share_daily
       FROM group_members m JOIN users u ON u.id = m.user_id
       LEFT JOIN family_profiles p ON p.group_id = m.group_id AND p.user_id = m.user_id
       LEFT JOIN progress pr ON pr.user_id = u.id
      WHERE m.group_id = ? AND u.approved = 1 AND u.disabled = 0
      ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, m.joined_at`
  ).bind(gid).all<ProfileRow>();
  const today = todayFrom(url);
  const members = results.map(row => {
    const self = row.id === me.id, shared = !!row.share_study;
    const visible = self || shared;
    const profile = visible ? {
      level: row.level || '', institution: row.institution || '', program: row.program || '', year: row.year || '', subjects: row.subjects || '',
    } : null;
    return {
      id: row.id, name: row.name, color: row.color, role: row.role, self, shared,
      shareDaily: self && !!row.share_daily, stars: row.stars,
      profile,
      summary: shared ? studySummary(row.progress, today) : null,
      lastSync: shared ? row.updated_at || 0 : null,
    };
  });
  return json({ members, me: me.id });
}

async function saveProfile(req: Request, env: Env, me: User, gid: string) {
  if (!(await myRole(env, gid, me.id))) return HIDDEN();
  const body = await readJson<{ level?: unknown; institution?: unknown; program?: unknown; year?: unknown; subjects?: unknown; share_study?: unknown; share_daily?: unknown }>(req, 8 * 1024);
  if (!body || typeof body.share_study !== 'boolean') return fail(400, 'bad_profile', 'اختار إذا بدك تشارك ملخص دراستك مع العيلة.');
  const level = cleanField(body.level, 40), institution = cleanField(body.institution, 100);
  const program = cleanField(body.program, 100), year = cleanField(body.year, 30), subjects = cleanField(body.subjects, 300);
  const old = await env.DB.prepare('SELECT share_daily FROM family_profiles WHERE group_id = ? AND user_id = ?').bind(gid, me.id).first<{ share_daily: number }>();
  const shareDaily = typeof body.share_daily === 'boolean' ? body.share_daily : !!old?.share_daily;
  await env.DB.prepare(
    `INSERT INTO family_profiles (group_id, user_id, level, institution, program, year, subjects, share_study, share_daily, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(group_id, user_id) DO UPDATE SET level = excluded.level, institution = excluded.institution,
       program = excluded.program, year = excluded.year, subjects = excluded.subjects,
       share_study = excluded.share_study, share_daily = excluded.share_daily, updated_at = excluded.updated_at`
  ).bind(gid, me.id, level, institution, program, year, subjects, body.share_study ? 1 : 0, shareDaily ? 1 : 0, Date.now()).run();
  await log(env, me.id, gid, body.share_study ? 'family_share_on' : 'family_share_off', me.id);
  return json({ ok: true, shared: body.share_study, shareDaily });
}

const familyManager = (role: string | null) => role === 'owner' || role === 'admin';

async function dailyList(env: Env, me: User, gid: string) {
  const role = await myRole(env, gid, me.id);
  if (!role) return HIDDEN();
  const manager = familyManager(role);
  const query = `SELECT e.id, e.user_id, u.display_name AS name, e.study_date, e.subject, e.activity, e.minutes, e.created_at
                   FROM family_daily_entries e JOIN users u ON u.id = e.user_id
                  WHERE e.group_id = ? AND (e.user_id = ? OR (? = 1 AND EXISTS (
                    SELECT 1 FROM family_profiles p WHERE p.group_id = e.group_id AND p.user_id = e.user_id AND p.share_daily = 1
                  )))
                  ORDER BY e.study_date DESC, e.created_at DESC LIMIT 300`;
  const { results } = await env.DB.prepare(query).bind(gid, me.id, manager ? 1 : 0).all();
  return json({ entries: results, me: me.id, canViewAll: manager });
}

async function addDailyEntry(req: Request, env: Env, me: User, gid: string, url: URL) {
  if (!(await myRole(env, gid, me.id))) return HIDDEN();
  const body = await readJson<{ study_date?: unknown; subject?: unknown; activity?: unknown; minutes?: unknown }>(req, 8 * 1024);
  const studyDate = String(body?.study_date || ''), subject = cleanField(body?.subject, 60), activity = cleanField(body?.activity, 240);
  const minutes = Number(body?.minutes);
  const today = todayFrom(url);
  if (!validDay(studyDate) || studyDate > today || Date.parse(studyDate + 'T00:00:00Z') < Date.parse(today + 'T00:00:00Z') - 90 * 864e5 || !activity || !Number.isInteger(minutes) || minutes < 1 || minutes > 600)
    return fail(400, 'bad_daily_entry', 'اكتب شو درست، وحدد تاريخاً حتى اليوم ومدة بين دقيقة و10 ساعات.');
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM family_daily_entries WHERE group_id = ? AND user_id = ? AND study_date = ?')
    .bind(gid, me.id, studyDate).first<{ n: number }>();
  if ((count?.n || 0) >= 20) return fail(409, 'daily_limit', 'وصلت للحد اليومي من التسجيلات.');
  const id = crypto.randomUUID(), now = Date.now();
  await env.DB.prepare(
    `INSERT INTO family_daily_entries (id, group_id, user_id, study_date, subject, activity, minutes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, gid, me.id, studyDate, subject, activity, minutes, now).run();
  await log(env, me.id, gid, 'family_daily_add', me.id, 'تسجيل تقدّم يومي');
  return json({ id, user_id: me.id, name: me.name, study_date: studyDate, subject, activity, minutes, created_at: now }, 201);
}

async function deleteDailyEntry(env: Env, me: User, gid: string, entryId: string) {
  const role = await myRole(env, gid, me.id);
  if (!role) return HIDDEN();
  const entry = await env.DB.prepare('SELECT user_id, activity FROM family_daily_entries WHERE group_id = ? AND id = ?')
    .bind(gid, entryId).first<{ user_id: string; activity: string }>();
  if (!entry) return HIDDEN();
  if (entry.user_id !== me.id && !familyManager(role)) return fail(403, 'forbidden', 'بتقدر تحذف تسجيلاتك بس.');
  await env.DB.prepare('DELETE FROM family_daily_entries WHERE group_id = ? AND id = ?').bind(gid, entryId).run();
  await log(env, me.id, gid, 'family_daily_delete', entry.user_id, 'حذف تسجيل تقدّم يومي');
  return json({ ok: true });
}

type MaterialRow = { id: string; group_id: string; owner_id: string; owner_name: string; title: string; subject: string; created_at: number };

async function materialsList(env: Env, me: User, gid: string) {
  if (!(await myRole(env, gid, me.id))) return HIDDEN();
  const { results } = await env.DB.prepare(
    `SELECT id, owner_id, owner_name, title, subject, created_at
       FROM family_materials WHERE group_id = ? ORDER BY created_at DESC LIMIT 500`
  ).bind(gid).all<MaterialRow>();
  return json({ materials: results, me: me.id });
}

async function addMaterial(req: Request, env: Env, me: User, gid: string) {
  if (!(await myRole(env, gid, me.id))) return HIDDEN();
  const body = await readJson<{ title?: unknown; subject?: unknown }>(req, 8 * 1024);
  const title = cleanName(body?.title), subject = cleanField(body?.subject, 60);
  if (!title) return fail(400, 'bad_material', 'اكتب اسم الملزمة أو المحاضرة.');
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM family_materials WHERE group_id = ?').bind(gid).first<{ n: number }>();
  if ((count?.n || 0) >= 500) return fail(409, 'material_limit', 'وصلت القائمة لـ 500 مادة. احذف اسماً قديماً قبل إضافة غيره.');
  const id = crypto.randomUUID(), now = Date.now();
  await env.DB.prepare(
    `INSERT INTO family_materials (id, group_id, owner_id, owner_name, title, subject, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, gid, me.id, me.name || 'عضو بالعيلة', title, subject, now).run();
  await log(env, me.id, gid, 'family_file_add', null, title);
  return json({ id, group_id: gid, owner_id: me.id, owner_name: me.name || 'عضو بالعيلة', title, subject, created_at: now }, 201);
}

async function deleteMaterial(env: Env, me: User, gid: string, fid: string) {
  const role = await myRole(env, gid, me.id);
  if (!role) return HIDDEN();
  const material = await env.DB.prepare('SELECT * FROM family_materials WHERE group_id = ? AND id = ?').bind(gid, fid).first<MaterialRow>();
  if (!material) return HIDDEN();
  const manager = role === 'owner' || role === 'admin';
  if (material.owner_id !== me.id && !manager) return fail(403, 'forbidden', 'بتقدر تحذف أسماء المواد اللي أضفتها بس.');
  await env.DB.prepare('DELETE FROM family_materials WHERE id = ?').bind(fid).run();
  await log(env, me.id, gid, 'family_file_delete', null, material.title);
  return json({ ok: true });
}

type TaskStep = { id: string; task_id: string; position: number; title: string; completed_at: number | null };
type TaskRow = { id: string; group_id: string; assigned_to: string; created_by: string; title: string; subject: string; task_type: 'task' | 'assignment' | 'exam' | 'habit'; due_date: string; start_date: string; status: 'open' | 'in_progress' | 'done'; progress_status: 'open' | 'in_progress' | 'done'; repeat_rule: 'once' | 'daily' | 'weekdays'; repeat_days: string; scheduled_today?: boolean; instance_date?: string; steps?: TaskStep[]; created_at: number; updated_at: number; completed_at: number | null; assignee: string; creator: string };
const manager = (role: string | null) => role === 'owner' || role === 'admin';

function parseSteps(value: unknown): string[] | null {
  if (value === undefined) return null;
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split('\n') : null;
  if (!raw || raw.length > 12) return null;
  return raw.map(step => cleanField(step, 100)).filter(Boolean);
}

async function replaceTaskSteps(env: Env, taskId: string, names: string[]) {
  const { results } = await env.DB.prepare('SELECT id, title FROM family_task_steps WHERE task_id = ? ORDER BY position').bind(taskId).all<{ id: string; title: string }>();
  const available = new Map(results.map(step => [step.title.toLocaleLowerCase(), step.id]));
  await env.DB.prepare('UPDATE family_task_steps SET position = position + 100 WHERE task_id = ?').bind(taskId).run();
  const keep: string[] = [], now = Date.now();
  for (const [position, title] of names.entries()) {
    const key = title.toLocaleLowerCase(), oldId = available.get(key);
    if (oldId) {
      available.delete(key);
      keep.push(oldId);
      await env.DB.prepare('UPDATE family_task_steps SET position = ?, title = ? WHERE id = ? AND task_id = ?').bind(position, title, oldId, taskId).run();
    } else {
      const id = crypto.randomUUID(); keep.push(id);
      await env.DB.prepare('INSERT INTO family_task_steps (id, task_id, position, title, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, taskId, position, title, now).run();
    }
  }
  const remove = results.filter(step => !keep.includes(step.id)).map(step => step.id);
  if (remove.length) await env.DB.prepare(`DELETE FROM family_task_steps WHERE task_id = ? AND id IN (${remove.map(() => '?').join(',')})`).bind(taskId, ...remove).run();
}

async function attachTaskSteps(env: Env, tasks: TaskRow[]) {
  if (!tasks.length) return tasks.map(task => ({ ...task, steps: [] }));
  const ids = [...new Set(tasks.map(task => task.id))];
  const results: TaskStep[] = [];
  for (let i = 0; i < ids.length; i += 80) {
    const chunk = ids.slice(i, i + 80);
    const rows = await env.DB.prepare(`SELECT id, task_id, position, title, completed_at FROM family_task_steps WHERE task_id IN (${chunk.map(() => '?').join(',')}) ORDER BY position`).bind(...chunk).all<TaskStep>();
    results.push(...rows.results);
  }
  const byTask = new Map<string, TaskStep[]>();
  for (const step of results) { const rows = byTask.get(step.task_id) || []; rows.push(step); byTask.set(step.task_id, rows); }
  return tasks.map(task => ({ ...task, steps: byTask.get(task.id) || [] }));
}

function parseRepeat(ruleValue: unknown, daysValue: unknown) {
  const rule = String(ruleValue || 'once');
  if (!['once', 'daily', 'weekdays'].includes(rule)) return null;
  const raw = Array.isArray(daysValue) ? daysValue : typeof daysValue === 'string' ? daysValue.split(',').filter(Boolean) : [];
  const days = [...new Set(raw.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))].sort((a, b) => a - b);
  if (rule === 'weekdays' && !days.length) return null;
  return { rule, days: rule === 'weekdays' ? days : [] };
}

async function tasksList(env: Env, me: User, gid: string, url: URL) {
  const role = await myRole(env, gid, me.id);
  if (!role) return HIDDEN();
  const day = todayFrom(url), weekday = new Date(day + 'T12:00:00').getDay(), filter = manager(role) ? '' : ' AND t.assigned_to = ?';
  const query = `SELECT t.id, t.group_id, t.assigned_to, t.created_by, t.title, t.subject,
                        t.due_date AS start_date, CASE WHEN t.repeat_rule = 'once' THEN t.due_date ELSE ? END AS due_date,
                        CASE WHEN t.repeat_rule = 'once' THEN t.progress_status WHEN c.completed_at IS NULL THEN 'open' ELSE 'done' END AS status,
                        t.progress_status, t.task_type, t.repeat_rule, t.repeat_days, t.created_at, t.updated_at,
                        CASE WHEN t.repeat_rule = 'once' THEN t.completed_at ELSE c.completed_at END AS completed_at,
                        a.display_name AS assignee, cr.display_name AS creator
                   FROM family_tasks t JOIN users a ON a.id = t.assigned_to JOIN users cr ON cr.id = t.created_by
                   LEFT JOIN family_task_checkins c ON c.task_id = t.id AND c.user_id = t.assigned_to AND c.study_date = ?
                  WHERE t.group_id = ?${filter}
                  ORDER BY CASE WHEN t.repeat_rule != 'once' THEN 0 WHEN t.status = 'open' THEN 1 ELSE 2 END, t.due_date, t.created_at DESC LIMIT 500`;
  const stmt = env.DB.prepare(query);
  const { results } = await (manager(role) ? stmt.bind(day, day, gid) : stmt.bind(day, day, gid, me.id)).all<TaskRow>();
  const tasks = results.map(task => {
    const scheduledToday = task.repeat_rule === 'once' || (day >= task.start_date && (task.repeat_rule === 'daily' || task.repeat_days.split(',').includes(String(weekday))));
    return { ...task, scheduled_today: scheduledToday };
  }).filter(task => manager(role) || task.repeat_rule === 'once' || task.scheduled_today);
  return json({ tasks: await attachTaskSteps(env, tasks), me: me.id, canManage: manager(role) });
}

async function tasksWeek(env: Env, me: User, gid: string, url: URL) {
  const role = await myRole(env, gid, me.id);
  if (!role) return HIDDEN();
  const start = String(url.searchParams.get('start') || todayFrom(url));
  if (!validDay(start)) return fail(400, 'bad_week', 'بداية الأسبوع مو صحيحة.');
  const endDate = new Date(start + 'T12:00:00Z'); endDate.setUTCDate(endDate.getUTCDate() + 6);
  const end = endDate.toISOString().slice(0, 10), isManager = manager(role);
  const filter = isManager ? '' : ' AND t.assigned_to = ?';
  const query = `SELECT t.id, t.group_id, t.assigned_to, t.created_by, t.title, t.subject, t.task_type,
                        t.due_date, t.due_date AS start_date, t.status, t.progress_status, t.repeat_rule, t.repeat_days,
                        t.created_at, t.updated_at, t.completed_at, a.display_name AS assignee, cr.display_name AS creator
                   FROM family_tasks t JOIN users a ON a.id = t.assigned_to JOIN users cr ON cr.id = t.created_by
                  WHERE t.group_id = ? AND ((t.repeat_rule = 'once' AND t.due_date BETWEEN ? AND ?) OR (t.repeat_rule != 'once' AND t.due_date <= ?))${filter}
                  ORDER BY t.due_date, t.created_at LIMIT 1000`;
  const stmt = env.DB.prepare(query);
  const { results } = await (isManager ? stmt.bind(gid, start, end, end) : stmt.bind(gid, start, end, end, me.id)).all<TaskRow>();
  const checkQuery = `SELECT task_id, user_id, study_date, completed_at FROM family_task_checkins WHERE group_id = ? AND study_date BETWEEN ? AND ?${isManager ? '' : ' AND user_id = ?'}`;
  const checkStmt = env.DB.prepare(checkQuery);
  const checks = await (isManager ? checkStmt.bind(gid, start, end) : checkStmt.bind(gid, start, end, me.id)).all<{ task_id: string; user_id: string; study_date: string; completed_at: number }>();
  const completed = new Map(checks.results.map(row => [`${row.task_id}:${row.user_id}:${row.study_date}`, row.completed_at]));
  const taskSteps = await attachTaskSteps(env, results);
  const days: { date: string; tasks: TaskRow[] }[] = [];
  for (let i = 0; i < 7; i++) {
    const date = new Date(start + 'T12:00:00Z'); date.setUTCDate(date.getUTCDate() + i);
    const day = date.toISOString().slice(0, 10), weekday = date.getUTCDay();
    const rows = results.filter(task => {
      if (task.repeat_rule === 'once') return task.due_date === day;
      return day >= task.start_date && (task.repeat_rule === 'daily' || task.repeat_days.split(',').includes(String(weekday)));
    }).map(task => {
      const completedAt = completed.get(`${task.id}:${task.assigned_to}:${day}`) || null;
      return { ...task, due_date: day, instance_date: day, status: (task.repeat_rule === 'once' ? task.progress_status : completedAt ? 'done' : 'open') as TaskRow['status'], completed_at: task.repeat_rule === 'once' ? task.completed_at : completedAt, scheduled_today: true };
    });
    days.push({ date: day, tasks: rows.map(task => ({ ...task, steps: taskSteps.find(original => original.id === task.id)?.steps || [] })) });
  }
  return json({ start, end, days, canManage: isManager, me: me.id });
}

async function weeklyReport(env: Env, me: User, gid: string, url: URL) {
  const role = await myRole(env, gid, me.id);
  if (!role) return HIDDEN();
  if (!manager(role)) return fail(403, 'forbidden', 'ملخص الأسبوع للمشرفين بس.');
  const start = String(url.searchParams.get('start') || todayFrom(url));
  if (!validDay(start)) return fail(400, 'bad_week', 'بداية الأسبوع مو صحيحة.');
  const endDate = new Date(start + 'T12:00:00Z'); endDate.setUTCDate(endDate.getUTCDate() + 6);
  const end = endDate.toISOString().slice(0, 10), today = todayFrom(url);
  const [members, tasks, checkins, study] = await Promise.all([
    env.DB.prepare(`SELECT u.id, u.display_name AS name, COALESCE(p.share_daily, 0) AS share_daily
                      FROM group_members m JOIN users u ON u.id = m.user_id
                      LEFT JOIN family_profiles p ON p.group_id = m.group_id AND p.user_id = m.user_id
                     WHERE m.group_id = ? AND u.approved = 1 AND u.disabled = 0 ORDER BY m.joined_at`).bind(gid).all<{ id: string; name: string; share_daily: number }>(),
    env.DB.prepare(`SELECT assigned_to AS user_id,
          SUM(CASE WHEN repeat_rule = 'once' AND due_date BETWEEN ? AND ? THEN 1 ELSE 0 END) AS due,
          SUM(CASE WHEN repeat_rule = 'once' AND due_date BETWEEN ? AND ? AND progress_status = 'done' THEN 1 ELSE 0 END) AS completed,
          SUM(CASE WHEN repeat_rule = 'once' AND due_date < ? AND progress_status != 'done' THEN 1 ELSE 0 END) AS overdue
        FROM family_tasks WHERE group_id = ? GROUP BY assigned_to`).bind(start, end, start, end, today, gid).all<{ user_id: string; due: number; completed: number; overdue: number }>(),
    env.DB.prepare(`SELECT user_id, COUNT(*) AS completed FROM family_task_checkins WHERE group_id = ? AND study_date BETWEEN ? AND ? GROUP BY user_id`).bind(gid, start, end).all<{ user_id: string; completed: number }>(),
    env.DB.prepare(`SELECT e.user_id, COUNT(DISTINCT e.study_date) AS days, SUM(e.minutes) AS minutes
        FROM family_daily_entries e JOIN family_profiles p ON p.group_id = e.group_id AND p.user_id = e.user_id AND p.share_daily = 1
       WHERE e.group_id = ? AND e.study_date BETWEEN ? AND ? GROUP BY e.user_id`).bind(gid, start, end).all<{ user_id: string; days: number; minutes: number }>(),
  ]);
  const tasksByUser = new Map(tasks.results.map(row => [row.user_id, row]));
  const checkinsByUser = new Map(checkins.results.map(row => [row.user_id, row.completed]));
  const studyByUser = new Map(study.results.map(row => [row.user_id, row]));
  const rows = members.results.map(member => {
    const task = tasksByUser.get(member.id), log = member.share_daily ? studyByUser.get(member.id) : null;
    return { id: member.id, name: member.name, tasksDue: Number(task?.due || 0), tasksCompleted: Number(task?.completed || 0), overdue: Number(task?.overdue || 0), routineCheckins: Number(checkinsByUser.get(member.id) || 0), studyShared: !!member.share_daily, studyDays: log?.days || null, studyMinutes: log?.minutes || null };
  });
  return json({ start, end, rows });
}

async function reminderPreference(req: Request, env: Env, me: User) {
  if (req.method === 'GET') {
    const row = await env.DB.prepare('SELECT enabled, reminder_time FROM family_reminder_preferences WHERE user_id = ?').bind(me.id).first<{ enabled: number; reminder_time: string }>();
    return json({ enabled: row ? !!row.enabled : true, time: row?.reminder_time || '18:00' });
  }
  const body = await readJson<{ enabled?: unknown; time?: unknown }>(req, 2 * 1024);
  const time = String(body?.time || ''), enabled = body?.enabled;
  if (typeof enabled !== 'boolean' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return fail(400, 'bad_reminder', 'اختار وقتاً صحيحاً للتذكير.');
  await env.DB.prepare(`INSERT INTO family_reminder_preferences (user_id, enabled, reminder_time, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET enabled = excluded.enabled, reminder_time = excluded.reminder_time, updated_at = excluded.updated_at`)
    .bind(me.id, enabled ? 1 : 0, time, Date.now()).run();
  return json({ enabled, time });
}

export async function familySelfRoute(req: Request, env: Env, me: User, url: URL): Promise<Response | null> {
  if (url.pathname !== '/api/family/reminders') return null;
  if (req.method !== 'GET' && req.method !== 'PUT') return fail(405, 'method_not_allowed', 'Method not allowed.');
  return reminderPreference(req, env, me);
}

async function createTask(req: Request, env: Env, me: User, gid: string) {
  const role = await myRole(env, gid, me.id);
  if (!role) return HIDDEN();
  if (!manager(role)) return fail(403, 'forbidden', 'المشرفين بس بيضيفوا مهام على برنامج العيلة.');
  const b = await readJson<{ assigned_to?: unknown; title?: unknown; subject?: unknown; due_date?: unknown; repeat_rule?: unknown; repeat_days?: unknown; task_type?: unknown; steps?: unknown }>(req, 12 * 1024);
  const assignedTo = String(b?.assigned_to || ''), title = cleanName(b?.title), subject = cleanField(b?.subject, 60), due = String(b?.due_date || '');
  const repeat = parseRepeat(b?.repeat_rule, b?.repeat_days), steps = parseSteps(b?.steps) || [];
  const typeValue = String(b?.task_type || (repeat?.rule === 'once' ? 'task' : 'habit'));
  const taskType = repeat?.rule !== 'once' ? 'habit' : ['task', 'assignment', 'exam'].includes(typeValue) ? typeValue : '';
  if (!assignedTo || !title || !validDay(due) || !repeat || !taskType || (b?.steps !== undefined && !parseSteps(b.steps)))
    return fail(400, 'bad_task', 'اختار فرد واكتب اسم المهمة وتاريخ صحيح.');
  const target = await env.DB.prepare(
    `SELECT u.display_name FROM group_members m JOIN users u ON u.id = m.user_id
      WHERE m.group_id = ? AND m.user_id = ? AND u.approved = 1 AND u.disabled = 0`
  ).bind(gid, assignedTo).first<{ display_name: string }>();
  if (!target) return fail(404, 'not_member', 'الشخص اللي اخترته مو ضمن العيلة.');
  const id = crypto.randomUUID(), now = Date.now();
  await env.DB.prepare(
    `INSERT INTO family_tasks (id, group_id, assigned_to, created_by, title, subject, due_date, repeat_rule, repeat_days, task_type, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, gid, assignedTo, me.id, title, subject, due, repeat.rule, repeat.days.join(','), taskType, now, now).run();
  if (steps.length) await replaceTaskSteps(env, id, steps);
  await log(env, me.id, gid, 'family_task_add', assignedTo, title);
  return json({ id, group_id: gid, assigned_to: assignedTo, created_by: me.id, title, subject, due_date: due, task_type: taskType, status: 'open', repeat_rule: repeat.rule, repeat_days: repeat.days.join(','), scheduled_today: true, steps: steps.map((step, position) => ({ id: '', task_id: id, position, title: step, completed_at: null })), created_at: now, updated_at: now, completed_at: null, assignee: target.display_name, creator: me.name }, 201);
}

async function updateTask(req: Request, env: Env, me: User, gid: string, tid: string) {
  const role = await myRole(env, gid, me.id);
  if (!role) return HIDDEN();
  if (!manager(role)) return fail(403, 'forbidden', 'المشرفين بس بيعدّلوا مهام برنامج العيلة.');
  const task = await env.DB.prepare('SELECT * FROM family_tasks WHERE id = ? AND group_id = ?').bind(tid, gid).first<TaskRow>();
  if (!task) return HIDDEN();
  const b = await readJson<{ assigned_to?: unknown; title?: unknown; subject?: unknown; due_date?: unknown; repeat_rule?: unknown; repeat_days?: unknown; task_type?: unknown; steps?: unknown }>(req, 12 * 1024);
  const assignedTo = String(b?.assigned_to || ''), title = cleanName(b?.title), subject = cleanField(b?.subject, 60), due = String(b?.due_date || '');
  const repeat = b?.repeat_rule === undefined ? { rule: task.repeat_rule, days: task.repeat_days.split(',').filter(Boolean).map(Number) } : parseRepeat(b.repeat_rule, b.repeat_days);
  const steps = parseSteps(b?.steps), typeValue = String(b?.task_type ?? task.task_type);
  const taskType = repeat?.rule !== 'once' ? 'habit' : ['task', 'assignment', 'exam'].includes(typeValue) ? typeValue : '';
  if (!assignedTo || !title || !validDay(due) || !repeat || !taskType || (b?.steps !== undefined && !steps))
    return fail(400, 'bad_task', 'اختار فرد واكتب اسم المهمة وتاريخ صحيح.');
  const member = await env.DB.prepare('SELECT 1 AS yes FROM group_members WHERE group_id = ? AND user_id = ?').bind(gid, assignedTo).first();
  if (!member) return fail(404, 'not_member', 'الشخص اللي اخترته مو ضمن العيلة.');
  const now = Date.now();
  await env.DB.prepare('UPDATE family_tasks SET assigned_to = ?, title = ?, subject = ?, due_date = ?, repeat_rule = ?, repeat_days = ?, task_type = ?, updated_at = ? WHERE id = ? AND group_id = ?')
    .bind(assignedTo, title, subject, due, repeat.rule, repeat.days.join(','), taskType, now, tid, gid).run();
  if (steps) await replaceTaskSteps(env, tid, steps);
  await log(env, me.id, gid, 'family_task_edit', assignedTo, title);
  return json({ ok: true });
}

async function setTaskStatus(req: Request, env: Env, me: User, gid: string, tid: string, url: URL) {
  const role = await myRole(env, gid, me.id);
  if (!role) return HIDDEN();
  const task = await env.DB.prepare('SELECT assigned_to, status, repeat_rule, repeat_days, due_date FROM family_tasks WHERE id = ? AND group_id = ?').bind(tid, gid)
    .first<{ assigned_to: string; status: 'open' | 'done'; repeat_rule: 'once' | 'daily' | 'weekdays'; repeat_days: string; due_date: string }>();
  if (!task) return HIDDEN();
  if (task.assigned_to !== me.id && !manager(role)) return fail(403, 'forbidden', 'بتقدر تحدّث مهامك المكلّف فيها بس.');
  const statusValue = (await readJson<{ status?: string }>(req))?.status;
  if (!['open', 'in_progress', 'done'].includes(statusValue || '') || (task.repeat_rule !== 'once' && statusValue === 'in_progress'))
    return fail(400, 'bad_status', 'حالة المهمة مو صحيحة.');
  const status = statusValue as TaskRow['status'];
  const now = Date.now();
  if (task.repeat_rule === 'once') {
    await env.DB.prepare('UPDATE family_tasks SET status = ?, progress_status = ?, updated_at = ?, completed_at = ? WHERE id = ?')
      .bind(status === 'done' ? 'done' : 'open', status, now, status === 'done' ? now : null, tid).run();
    if (status === 'done') {
      await env.DB.prepare('INSERT OR IGNORE INTO family_star_awards (task_id, group_id, user_id, created_at) VALUES (?, ?, ?, ?)')
        .bind(tid, gid, task.assigned_to, now).run();
    }
  } else {
    const day = todayFrom(url), weekday = new Date(day + 'T12:00:00').getDay();
    if (day < task.due_date || (task.repeat_rule === 'weekdays' && !task.repeat_days.split(',').includes(String(weekday))))
      return fail(409, 'not_scheduled_today', 'هالمهمة مو مجدولة لليوم.');
    if (status === 'done') {
      await env.DB.batch([
        env.DB.prepare('INSERT OR IGNORE INTO family_task_checkins (task_id, group_id, user_id, study_date, completed_at) VALUES (?, ?, ?, ?, ?)')
          .bind(tid, gid, task.assigned_to, day, now),
        env.DB.prepare('INSERT OR IGNORE INTO family_routine_star_awards (task_id, group_id, user_id, study_date, created_at) VALUES (?, ?, ?, ?, ?)')
          .bind(tid, gid, task.assigned_to, day, now),
        env.DB.prepare('UPDATE family_tasks SET updated_at = ? WHERE id = ?').bind(now, tid),
      ]);
    } else {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM family_task_checkins WHERE task_id = ? AND user_id = ? AND study_date = ?').bind(tid, task.assigned_to, day),
        env.DB.prepare('UPDATE family_tasks SET updated_at = ? WHERE id = ?').bind(now, tid),
      ]);
    }
  }
  await log(env, me.id, gid, status === 'done' ? 'family_task_done' : 'family_task_reopen', task.assigned_to);
  return json({ ok: true, status });
}

async function setTaskStepStatus(req: Request, env: Env, me: User, gid: string, tid: string, sid: string) {
  const role = await myRole(env, gid, me.id);
  if (!role) return HIDDEN();
  const task = await env.DB.prepare('SELECT assigned_to FROM family_tasks WHERE id = ? AND group_id = ?').bind(tid, gid).first<{ assigned_to: string }>();
  if (!task) return HIDDEN();
  if (task.assigned_to !== me.id && !manager(role)) return fail(403, 'forbidden', 'بتقدر تحدّث خطوات مهمتك بس.');
  const step = await env.DB.prepare('SELECT id FROM family_task_steps WHERE id = ? AND task_id = ?').bind(sid, tid).first();
  if (!step) return HIDDEN();
  const status = (await readJson<{ status?: string }>(req))?.status;
  if (status !== 'open' && status !== 'done') return fail(400, 'bad_status', 'حالة الخطوة مو صحيحة.');
  await env.DB.prepare('UPDATE family_task_steps SET completed_at = ? WHERE id = ? AND task_id = ?').bind(status === 'done' ? Date.now() : null, sid, tid).run();
  return json({ ok: true, status });
}

async function deleteTask(env: Env, me: User, gid: string, tid: string) {
  const role = await myRole(env, gid, me.id);
  if (!role) return HIDDEN();
  if (!manager(role)) return fail(403, 'forbidden', 'المشرفين بس بيحذفوا مهام برنامج العيلة.');
  const task = await env.DB.prepare('SELECT assigned_to, title FROM family_tasks WHERE id = ? AND group_id = ?').bind(tid, gid)
    .first<{ assigned_to: string; title: string }>();
  if (!task) return HIDDEN();
  await env.DB.prepare('DELETE FROM family_tasks WHERE id = ?').bind(tid).run();
  await log(env, me.id, gid, 'family_task_delete', task.assigned_to, task.title);
  return json({ ok: true });
}

type Handler = (r: Request, e: Env, u: User, m: RegExpMatchArray, url: URL) => Promise<Response>;
const ROUTES: [string, RegExp, Handler][] = [
  ['GET', new RegExp(`^/api/groups/${ID}/family$`), (r: Request, e: Env, u: User, m: RegExpMatchArray, url: URL) => family(r, e, u, m[1], url)],
  ['PUT', new RegExp(`^/api/groups/${ID}/family$`), (r: Request, e: Env, u: User, m: RegExpMatchArray) => saveProfile(r, e, u, m[1])],
  ['GET', new RegExp(`^/api/groups/${ID}/family/daily$`), (r: Request, e: Env, u: User, m: RegExpMatchArray) => dailyList(e, u, m[1])],
  ['POST', new RegExp(`^/api/groups/${ID}/family/daily$`), (r: Request, e: Env, u: User, m: RegExpMatchArray, url: URL) => addDailyEntry(r, e, u, m[1], url)],
  ['DELETE', new RegExp(`^/api/groups/${ID}/family/daily/${ITEM_ID}$`), (r: Request, e: Env, u: User, m: RegExpMatchArray) => deleteDailyEntry(e, u, m[1], m[2])],
  ['GET', new RegExp(`^/api/groups/${ID}/family/materials$`), (r: Request, e: Env, u: User, m: RegExpMatchArray) => materialsList(e, u, m[1])],
  ['POST', new RegExp(`^/api/groups/${ID}/family/materials$`), (r: Request, e: Env, u: User, m: RegExpMatchArray) => addMaterial(r, e, u, m[1])],
  ['DELETE', new RegExp(`^/api/groups/${ID}/family/materials/${ID}$`), (r: Request, e: Env, u: User, m: RegExpMatchArray) => deleteMaterial(e, u, m[1], m[2])],
  ['GET', new RegExp(`^/api/groups/${ID}/family/tasks$`), (r: Request, e: Env, u: User, m: RegExpMatchArray, url: URL) => tasksList(e, u, m[1], url)],
  ['GET', new RegExp(`^/api/groups/${ID}/family/week$`), (r: Request, e: Env, u: User, m: RegExpMatchArray, url: URL) => tasksWeek(e, u, m[1], url)],
  ['GET', new RegExp(`^/api/groups/${ID}/family/report$`), (r: Request, e: Env, u: User, m: RegExpMatchArray, url: URL) => weeklyReport(e, u, m[1], url)],
  ['POST', new RegExp(`^/api/groups/${ID}/family/tasks$`), (r: Request, e: Env, u: User, m: RegExpMatchArray) => createTask(r, e, u, m[1])],
  ['PATCH', new RegExp(`^/api/groups/${ID}/family/tasks/${ITEM_ID}$`), (r: Request, e: Env, u: User, m: RegExpMatchArray) => updateTask(r, e, u, m[1], m[2])],
  ['PUT', new RegExp(`^/api/groups/${ID}/family/tasks/${ITEM_ID}/status$`), (r: Request, e: Env, u: User, m: RegExpMatchArray, url: URL) => setTaskStatus(r, e, u, m[1], m[2], url)],
  ['PUT', new RegExp(`^/api/groups/${ID}/family/tasks/${ITEM_ID}/steps/${ITEM_ID}/status$`), (r: Request, e: Env, u: User, m: RegExpMatchArray) => setTaskStepStatus(r, e, u, m[1], m[2], m[3])],
  ['PUT', new RegExp(`^/api/groups/${ID}/family/tasks/${ITEM_ID}/steps/${ITEM_ID}/status$`), (r: Request, e: Env, u: User, m: RegExpMatchArray) => setTaskStepStatus(r, e, u, m[1], m[2], m[3])],
  ['DELETE', new RegExp(`^/api/groups/${ID}/family/tasks/${ITEM_ID}$`), (r: Request, e: Env, u: User, m: RegExpMatchArray) => deleteTask(e, u, m[1], m[2])],
];

export async function familyRoute(req: Request, env: Env, me: User, url: URL): Promise<Response | null> {
  for (const [method, re, fn] of ROUTES) {
    if (req.method !== method) continue;
    const m = url.pathname.match(re);
    if (m) return fn(req, env, me, m, url);
  }
  return null;
}
