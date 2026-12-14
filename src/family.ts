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
  share_study: number; share_profile: number; share_daily: number; stars: number; progress: string | null; updated_at: number | null;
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
            COALESCE(p.share_profile, 0) AS share_profile,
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
    const self = row.id === me.id, shared = familyManager(row.role) ? !!row.share_study : true;
    const profileShared = !!row.share_profile;
    const visible = self || profileShared;
    const profile = visible ? {
      level: row.level || '', institution: row.institution || '', program: row.program || '', year: row.year || '', subjects: row.subjects || '',
    } : null;
    return {
      id: row.id, name: row.name, color: row.color, role: row.role, self, shared, profileShared,
      shareDaily: self && !!row.share_daily, stars: row.stars,
      profile,
      summary: shared ? studySummary(row.progress, today) : null,
      lastSync: shared ? row.updated_at || 0 : null,
    };
  });
  return json({ members, me: me.id });
}

async function saveProfile(req: Request, env: Env, me: User, gid: string) {
  const role = await myRole(env, gid, me.id);
  if (!role) return HIDDEN();
  const body = await readJson<{ level?: unknown; institution?: unknown; program?: unknown; year?: unknown; subjects?: unknown; share_study?: unknown; share_profile?: unknown; share_daily?: unknown }>(req, 8 * 1024);
  if (!body || typeof body.share_study !== 'boolean') return fail(400, 'bad_profile', 'اختار إذا بدك تشارك ملخص دراستك مع العيلة.');
  const level = cleanField(body.level, 40), institution = cleanField(body.institution, 100);
  const program = cleanField(body.program, 100), year = cleanField(body.year, 30), subjects = cleanField(body.subjects, 300);
  const old = await env.DB.prepare('SELECT share_daily, share_profile FROM family_profiles WHERE group_id = ? AND user_id = ?').bind(gid, me.id).first<{ share_daily: number; share_profile: number }>();
  const shareDaily = typeof body.share_daily === 'boolean' ? body.share_daily : !!old?.share_daily;
  const summaryShared = familyManager(role) ? body.share_study : true;
  const profileShared = typeof body.share_profile === 'boolean' ? body.share_profile : !!old?.share_profile;
  await env.DB.prepare(
    `INSERT INTO family_profiles (group_id, user_id, level, institution, program, year, subjects, share_study, share_profile, share_daily, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(group_id, user_id) DO UPDATE SET level = excluded.level, institution = excluded.institution,
       program = excluded.program, year = excluded.year, subjects = excluded.subjects,
       share_study = excluded.share_study, share_profile = excluded.share_profile, share_daily = excluded.share_daily, updated_at = excluded.updated_at`
  ).bind(gid, me.id, level, institution, program, year, subjects, summaryShared ? 1 : 0, profileShared ? 1 : 0, shareDaily ? 1 : 0, Date.now()).run();
  await log(env, me.id, gid, summaryShared ? 'family_share_on' : 'family_share_off', me.id);
  return json({ ok: true, shared: summaryShared, profileShared, shareDaily });
}

const familyManager = (role: string | null) => role === 'owner' || role === 'admin';
const PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const starId = () => crypto.randomUUID();

async function awardStar(env: Env, gid: string, uid: string, source: string, ref: string, day: string, now = Date.now()) {
  const result = await env.DB.prepare(`INSERT INTO family_star_ledger (id,group_id,user_id,delta,entry_type,source_type,source_id,study_date,created_at)
    SELECT ?,?,?,1,'earn',?,?,?,? WHERE
      (SELECT COALESCE(SUM(delta),0) FROM family_star_ledger WHERE group_id=? AND user_id=? AND study_date=? AND entry_type='earn') < 5
      AND NOT EXISTS (SELECT 1 FROM family_star_ledger WHERE group_id=? AND user_id=? AND source_type=? AND source_id=?)`)
    .bind(starId(),gid,uid,source,ref,day,now,gid,uid,day,gid,uid,source,ref).run();
  return Number(result.meta.changes || 0) > 0;
}

async function rewardOverview(env: Env, me: User, gid: string, url: URL) {
  const role=await myRole(env,gid,me.id);if(!role)return HIDDEN();const isManager=familyManager(role);
  const start=String(url.searchParams.get('start')||new Date().toISOString().slice(0,10));if(!validDay(start))return fail(400,'bad_week','حدد بداية أسبوع صحيحة.');
  const end=new Date(Date.parse(start+'T00:00:00Z')+6*864e5).toISOString().slice(0,10);
  const tz=await env.DB.prepare('SELECT timezone_offset FROM family_prayer_schedules WHERE group_id=? ORDER BY study_date DESC LIMIT 1').bind(gid).first<{timezone_offset:number}>();
  const day=new Date(Date.now()+Number(tz?.timezone_offset??180)*60_000).toISOString().slice(0,10);
  const [balance,earned,schedule,prayers,items,requests,standings]=await Promise.all([
   env.DB.prepare('SELECT COALESCE(SUM(delta),0) AS n FROM family_star_ledger WHERE group_id=? AND user_id=?').bind(gid,me.id).first<{n:number}>(),
   env.DB.prepare("SELECT COALESCE(SUM(delta),0) AS n FROM family_star_ledger WHERE group_id=? AND user_id=? AND study_date=? AND entry_type='earn'").bind(gid,me.id,day).first<{n:number}>(),
   env.DB.prepare('SELECT study_date,prayer,adhan_time,grace_minutes,timezone_offset FROM family_prayer_schedules WHERE group_id=? AND study_date BETWEEN ? AND ? ORDER BY study_date,prayer').bind(gid,start,end).all(),
   env.DB.prepare('SELECT prayer,study_date,prayed_at,on_time FROM family_prayer_logs WHERE group_id=? AND user_id=? AND study_date BETWEEN ? AND ?').bind(gid,me.id,start,end).all(),
   env.DB.prepare('SELECT id,title,reward_type,stars FROM family_reward_items WHERE group_id=? AND active=1 ORDER BY stars,title').bind(gid).all(),
   env.DB.prepare(`SELECT r.*,u.display_name AS name FROM family_reward_requests r JOIN users u ON u.id=r.user_id WHERE r.group_id=? ${isManager?'':'AND r.user_id=?'} ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END,created_at DESC LIMIT 100`).bind(...(isManager?[gid]:[gid,me.id])).all(),
   env.DB.prepare(`SELECT u.id,u.display_name AS name,
      COALESCE((SELECT SUM(delta) FROM family_star_ledger l WHERE l.group_id=m.group_id AND l.user_id=m.user_id),0) AS balance,
      COALESCE((SELECT SUM(delta) FROM family_star_ledger l WHERE l.group_id=m.group_id AND l.user_id=m.user_id AND l.entry_type='earn' AND l.study_date BETWEEN ? AND ?),0) AS earned_week,
      COALESCE((SELECT COUNT(*) FROM family_prayer_logs p WHERE p.group_id=m.group_id AND p.user_id=m.user_id AND p.study_date BETWEEN ? AND ?),0) AS prayers,
      COALESCE((SELECT SUM(on_time) FROM family_prayer_logs p WHERE p.group_id=m.group_id AND p.user_id=m.user_id AND p.study_date BETWEEN ? AND ?),0) AS prayers_on_time
      FROM group_members m JOIN users u ON u.id=m.user_id WHERE m.group_id=? AND u.approved=1 AND u.disabled=0 ORDER BY earned_week DESC,prayers_on_time DESC,u.display_name`).bind(start,end,start,end,start,end,gid).all(),
  ]);
  return json({balance:Number(balance?.n||0),earnedToday:Number(earned?.n||0),dailyCap:5,starValueSyp:10,weekStart:start,weekEnd:end,schedule:schedule.results,prayers:prayers.results,items:items.results,requests:requests.results,standings:standings.results,canManage:isManager});
}

async function savePrayerSchedule(req: Request,env: Env,me: User,gid: string) {
  const role=await myRole(env,gid,me.id);if(!role)return HIDDEN();if(!familyManager(role))return fail(403,'forbidden','المشرف بس بيحدد أوقات الصلاة للعيلة.');
  const b=await readJson<{start?:unknown;timezone_offset?:unknown;days?:unknown}>(req,16*1024),start=String(b?.start||''),offset=Number(b?.timezone_offset),days=b?.days;
  if(!validDay(start)||new Date(start+'T12:00:00Z').getUTCDay()!==5||!Number.isInteger(offset)||offset < -720||offset>840||!Array.isArray(days)||days.length!==7)return fail(400,'bad_prayer_schedule','حدد يوم جمعة صحيح وأوقات الصلوات للأيام السبعة.');
  const rows:{day:string;prayer:string;time:string;grace:number}[]=[];
  for(let i=0;i<7;i++){const day=new Date(Date.parse(start+'T00:00:00Z')+i*864e5).toISOString().slice(0,10),entry=days[i] as Record<string,unknown>;if(!entry||entry.date!==day)return fail(400,'bad_prayer_schedule','أيام الجدول مو مرتبة صح.');
   for(const prayer of PRAYERS){const row=entry[prayer] as Record<string,unknown>|undefined,time=String(row?.time||''),grace=Number(row?.grace);if(!TIME_RE.test(time)||!Number.isInteger(grace)||grace<0||grace>60)return fail(400,'bad_prayer_schedule','راجع وقت الصلاة ومهلة الحضور.');rows.push({day,prayer,time,grace})}}
  const now=Date.now(),stmts=[env.DB.prepare('DELETE FROM family_prayer_schedules WHERE group_id=? AND study_date BETWEEN ? AND ?').bind(gid,start,new Date(Date.parse(start+'T00:00:00Z')+6*864e5).toISOString().slice(0,10)),...rows.map(x=>env.DB.prepare('INSERT INTO family_prayer_schedules(group_id,study_date,prayer,adhan_time,grace_minutes,timezone_offset,updated_by,updated_at) VALUES(?,?,?,?,?,?,?,?)').bind(gid,x.day,x.prayer,x.time,x.grace,offset,me.id,now))];await env.DB.batch(stmts);await log(env,me.id,gid,'family_prayer_schedule',me.id,start);return json({ok:true,start,days:7});
}

async function logPrayer(req: Request,env: Env,me: User,gid: string) {
  if(!(await myRole(env,gid,me.id)))return HIDDEN();const b=await readJson<{prayer?:unknown}>(req,2048),prayer=String(b?.prayer||'');if(!PRAYERS.includes(prayer as typeof PRAYERS[number]))return fail(400,'bad_prayer','اختار صلاة صحيحة.');
  const now=Date.now(),base=await env.DB.prepare('SELECT timezone_offset FROM family_prayer_schedules WHERE group_id=? ORDER BY study_date DESC LIMIT 1').bind(gid).first<{timezone_offset:number}>(),offset=Number(base?.timezone_offset??180),local=new Date(now+offset*60_000),day=local.toISOString().slice(0,10);
  const schedule=await env.DB.prepare('SELECT adhan_time,grace_minutes FROM family_prayer_schedules WHERE group_id=? AND study_date=? AND prayer=?').bind(gid,day,prayer).first<{adhan_time:string;grace_minutes:number}>();if(!schedule)return fail(409,'prayer_schedule_missing','المشرف ما أضاف وقت هالصلاة لهاليوم بعد.');
  const minute=local.getUTCHours()*60+local.getUTCMinutes(),[h,m]=schedule.adhan_time.split(':').map(Number),onTime=minute>=h*60+m&&minute<=h*60+m+schedule.grace_minutes;
  const ins=await env.DB.prepare('INSERT OR IGNORE INTO family_prayer_logs(group_id,user_id,prayer,study_date,prayed_at,on_time) VALUES(?,?,?,?,?,?)').bind(gid,me.id,prayer,day,now,onTime?1:0).run();if(!ins.meta.changes)return fail(409,'prayer_already_logged','مسجّل هالصلاة لليوم.');
  const earned=onTime?await awardStar(env,gid,me.id,'prayer',`${prayer}:${day}`,day,now):false;await log(env,me.id,gid,'family_prayer_log',me.id,`${prayer}:${onTime?'حاضر':'مسجّل'}`);return json({ok:true,onTime,earned});
}

async function createRewardItem(req:Request,env:Env,me:User,gid:string){
 const role=await myRole(env,gid,me.id);if(!role)return HIDDEN();if(!familyManager(role))return fail(403,'forbidden','المشرف بس بيضيف مكافآت للمتجر.');
 const b=await readJson<{title?:unknown;reward_type?:unknown;stars?:unknown}>(req,4096),title=cleanField(b?.title,80),type=String(b?.reward_type||''),stars=Number(b?.stars);
 if(!title||!['cash','credit','gift'].includes(type)||!Number.isInteger(stars)||stars<1||stars>100)return fail(400,'bad_reward','اكتب اسم المكافأة وحدد نوعها وكلفتها بين نجمة و100.');
 const id=starId(),now=Date.now();await env.DB.prepare('INSERT INTO family_reward_items(id,group_id,title,reward_type,stars,created_by,created_at) VALUES(?,?,?,?,?,?,?)').bind(id,gid,title,type,stars,me.id,now).run();return json({id,title,reward_type:type,stars},201);
}

async function requestReward(req:Request,env:Env,me:User,gid:string){
 if(!(await myRole(env,gid,me.id)))return HIDDEN();const b=await readJson<{item_id?:unknown;stars?:unknown;reward_type?:unknown;title?:unknown}>(req,4096);let itemId=String(b?.item_id||''),title='',type='',stars=0;
 if(itemId){const item=await env.DB.prepare('SELECT title,reward_type,stars FROM family_reward_items WHERE id=? AND group_id=? AND active=1').bind(itemId,gid).first<{title:string;reward_type:string;stars:number}>();if(!item)return HIDDEN();({title,reward_type:type,stars}=item)}
 else {type=String(b?.reward_type||'');stars=Number(b?.stars);title=cleanField(b?.title,80)|| (type==='cash'?'كاش':type==='credit'?'رصيد':'');if(!['cash','credit'].includes(type)||!Number.isInteger(stars)||stars<1||stars>100)return fail(400,'bad_reward_request','حدد كاش أو رصيد وعدد النجوم من 1 إلى 100.');}
 const id=starId(),now=Date.now(),day=new Date().toISOString().slice(0,10),amount=type==='gift'?0:stars*10;
 await env.DB.prepare(`INSERT INTO family_star_ledger(id,group_id,user_id,delta,entry_type,source_type,source_id,study_date,created_at)
  SELECT ?,?,?,?,'spend','request',?,?,? WHERE (SELECT COALESCE(SUM(delta),0) FROM family_star_ledger WHERE group_id=? AND user_id=?)>=?`).bind(starId(),gid,me.id,-stars,id,day,now,gid,me.id,stars).run();
 const debit=await env.DB.prepare('SELECT delta FROM family_star_ledger WHERE group_id=? AND user_id=? AND source_type=\'request\' AND source_id=?').bind(gid,me.id,id).first();if(!debit)return fail(409,'not_enough_stars','رصيدك من النجوم ما بكفي لهالطلب.');
 await env.DB.prepare('INSERT INTO family_reward_requests(id,group_id,user_id,item_id,reward_type,title,stars,amount_syp,created_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(id,gid,me.id,itemId||null,type,title,stars,amount,now).run();
 await log(env,me.id,gid,'family_reward_request',me.id,title);return json({id,status:'pending',stars,amount_syp:amount},201);
}

async function resolveReward(req:Request,env:Env,me:User,gid:string,rid:string){
 const role=await myRole(env,gid,me.id);if(!role)return HIDDEN();if(!familyManager(role))return fail(403,'forbidden','المشرف بس بيوافق على طلبات المكافآت.');
 const status=(await readJson<{status?:string}>(req,2048))?.status;if(status!=='approved'&&status!=='denied')return fail(400,'bad_status','اختار موافقة أو رفض.');
 const r=await env.DB.prepare('SELECT user_id,stars,status FROM family_reward_requests WHERE id=? AND group_id=?').bind(rid,gid).first<{user_id:string;stars:number;status:string}>();if(!r)return HIDDEN();if(r.status!=='pending')return fail(409,'already_resolved','انحسم هالطلب من قبل.');
 const now=Date.now();const changed=await env.DB.prepare('UPDATE family_reward_requests SET status=?,resolved_at=?,resolved_by=? WHERE id=? AND status=\'pending\'').bind(status,now,me.id,rid).run();
 if(!changed.meta.changes)return fail(409,'already_resolved','انحسم هالطلب من قبل.');
 if(status==='denied')await env.DB.prepare(`INSERT OR IGNORE INTO family_star_ledger(id,group_id,user_id,delta,entry_type,source_type,source_id,study_date,created_at) VALUES(?,?,?,?,'refund','refund',?,?,?)`).bind(starId(),gid,r.user_id,r.stars,rid,new Date(now+180*60_000).toISOString().slice(0,10),now).run();
 await log(env,me.id,gid,'family_reward_resolve',r.user_id,status);return json({ok:true,status});
}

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
  if (studyDate === today) await awardStar(env,gid,me.id,'study',studyDate,studyDate,now);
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
      const earned = await awardStar(env,gid,task.assigned_to,'task',tid,todayFrom(url),now);
      if (earned) await env.DB.prepare('INSERT OR IGNORE INTO family_star_awards (task_id, group_id, user_id, created_at) VALUES (?, ?, ?, ?)').bind(tid,gid,task.assigned_to,now).run();
    }
  } else {
    const day = todayFrom(url), weekday = new Date(day + 'T12:00:00').getDay();
    if (day < task.due_date || (task.repeat_rule === 'weekdays' && !task.repeat_days.split(',').includes(String(weekday))))
      return fail(409, 'not_scheduled_today', 'هالمهمة مو مجدولة لليوم.');
    if (status === 'done') {
      await env.DB.batch([
        env.DB.prepare('INSERT OR IGNORE INTO family_task_checkins (task_id, group_id, user_id, study_date, completed_at) VALUES (?, ?, ?, ?, ?)')
          .bind(tid, gid, task.assigned_to, day, now),
        env.DB.prepare('UPDATE family_tasks SET updated_at = ? WHERE id = ?').bind(now, tid),
      ]);
      const checkin = await env.DB.prepare('SELECT 1 FROM family_task_checkins WHERE task_id=? AND user_id=? AND study_date=?').bind(tid,task.assigned_to,day).first();
      if (checkin && await awardStar(env,gid,task.assigned_to,'routine',`${tid}:${day}`,day,now)) await env.DB.prepare('INSERT OR IGNORE INTO family_routine_star_awards (task_id, group_id, user_id, study_date, created_at) VALUES (?, ?, ?, ?, ?)').bind(tid,gid,task.assigned_to,day,now).run();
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

const DEFAULT_COURSES = [
  { slug: 'english-foundations', title: 'الإنكليزي من البداية', description: 'برنامج تدريجي للمفردات والقواعد والمحادثة والاستماع.', lessons: ['الأصوات والحروف والتهجئة','التعارف والتحيات','الضمائر وفعل be','مفردات البيت والدراسة','المضارع البسيط والعادات','النفي والأسئلة','الوقت والتاريخ والروتين','الماضي البسيط والحكايات','المستقبل والخطط','محادثة ومراجعة شاملة'] },
  { slug: 'islamic-foundations', title: 'أساسيات دينية', description: 'برنامج تأسيسي متدرج في العبادات والقرآن والسيرة والأخلاق.', lessons: ['أركان الإيمان والإسلام','الطهارة والاستعداد للصلاة','الصلوات الخمس ومعانيها','قراءة القرآن وآداب التلاوة','الأذكار اليومية ومعاني مختارة','السيرة النبوية ومحطات منها','الأخلاق والحقوق في التعامل','الصيام والزكاة: مفاهيم أساسية','مراجعة وتطبيقات عملية'] },
  { slug: 'zad', title: 'برنامج زاد', description: 'برنامج ديني أسبوعي؛ اطلب الانضمام ليوافق مشرف العيلة ويضيف لك دروسه وروابطه.', lessons: Array.from({length:12},(_,i)=>`الأسبوع ${i+1} · برنامج زاد`) },
];

async function ensureDefaultCourses(env: Env,gid: string,createdBy: string) {
  for(const seed of DEFAULT_COURSES){
    let course=await env.DB.prepare('SELECT id FROM family_courses WHERE group_id=? AND slug=?').bind(gid,seed.slug).first<{id:string}>();
    if(!course){const id=crypto.randomUUID(),now=Date.now();await env.DB.prepare('INSERT OR IGNORE INTO family_courses(id,group_id,slug,title,description,created_by,created_at) VALUES(?,?,?,?,?,?,?)').bind(id,gid,seed.slug,seed.title,seed.description,createdBy,now).run();course=await env.DB.prepare('SELECT id FROM family_courses WHERE group_id=? AND slug=?').bind(gid,seed.slug).first<{id:string}>();}
    if(course){const count=await env.DB.prepare('SELECT COUNT(*) AS n FROM family_course_lessons WHERE course_id=?').bind(course.id).first<{n:number}>();if(!count?.n){const now=Date.now();await env.DB.batch(seed.lessons.map((title,i)=>env.DB.prepare('INSERT OR IGNORE INTO family_course_lessons(id,course_id,position,title,created_at,updated_at) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(),course!.id,i+1,title,now,now)));}}
  }
}

async function familyCourses(env:Env,me:User,gid:string){
 const role=await myRole(env,gid,me.id);if(!role)return HIDDEN();const isManager=familyManager(role);
 const owner=await env.DB.prepare("SELECT user_id FROM group_members WHERE group_id=? AND role='owner'").bind(gid).first<{user_id:string}>();await ensureDefaultCourses(env,gid,owner?.user_id||me.id);
 const [courses,enrollments,requests,queue]=await Promise.all([
  env.DB.prepare('SELECT id,title,description,slug FROM family_courses WHERE group_id=? AND active=1 ORDER BY CASE slug WHEN \'english-foundations\' THEN 0 WHEN \'islamic-foundations\' THEN 1 ELSE 2 END,title').bind(gid).all<{id:string;title:string;description:string;slug:string|null}>(),
  env.DB.prepare('SELECT course_id FROM family_course_enrollments WHERE group_id=? AND user_id=? AND active=1').bind(gid,me.id).all<{course_id:string}>(),
  env.DB.prepare('SELECT course_id,status,created_at FROM family_course_requests WHERE group_id=? AND user_id=? ORDER BY created_at DESC').bind(gid,me.id).all<{course_id:string;status:string;created_at:number}>(),
  env.DB.prepare(`SELECT r.id,r.course_id,r.user_id,r.created_at,u.display_name AS name,c.title AS course_title FROM family_course_requests r JOIN users u ON u.id=r.user_id JOIN family_courses c ON c.id=r.course_id WHERE r.group_id=? AND r.status='pending' ORDER BY r.created_at`).bind(gid).all(),
 ]);
 const enrolled=new Set(enrollments.results.map(x=>x.course_id)),latest=new Map<string,{status:string;created_at:number}>();for(const r of requests.results)if(!latest.has(r.course_id))latest.set(r.course_id,{status:r.status,created_at:r.created_at});
 const list=await Promise.all(courses.results.map(async c=>{const open=isManager||enrolled.has(c.id);const lessons=await env.DB.prepare('SELECT id,position,title,description,video_url FROM family_course_lessons WHERE course_id=? ORDER BY position').bind(c.id).all<{id:string;position:number;title:string;description:string;video_url:string}>();return {...c,enrolled:enrolled.has(c.id),canViewLessons:open,request:latest.get(c.id)||null,lessons:lessons.results.map(l=>({...l,video_url:open?l.video_url:''}))};}));
 return json({courses:list,requests:isManager?queue.results:[],canManage:isManager,pendingCount:isManager?queue.results.length:0});
}

async function requestFamilyCourse(env:Env,me:User,gid:string,cid:string){
 if(!(await myRole(env,gid,me.id)))return HIDDEN();const course=await env.DB.prepare('SELECT title FROM family_courses WHERE id=? AND group_id=? AND active=1').bind(cid,gid).first<{title:string}>();if(!course)return HIDDEN();
 const enrolled=await env.DB.prepare('SELECT 1 FROM family_course_enrollments WHERE group_id=? AND course_id=? AND user_id=? AND active=1').bind(gid,cid,me.id).first();if(enrolled)return fail(409,'already_enrolled','إنت مسجل بهالكورس من قبل.');
 const pending=await env.DB.prepare("SELECT 1 FROM family_course_requests WHERE group_id=? AND course_id=? AND user_id=? AND status='pending'").bind(gid,cid,me.id).first();if(pending)return fail(409,'request_pending','طلبك لسا عند المشرف.');
 const id=crypto.randomUUID(),now=Date.now();await env.DB.prepare('INSERT INTO family_course_requests(id,group_id,user_id,course_id,created_at) VALUES(?,?,?,?,?)').bind(id,gid,me.id,cid,now).run();await log(env,me.id,gid,'family_course_request',me.id,course.title);return json({id,status:'pending'},201);
}

async function resolveFamilyCourse(req:Request,env:Env,me:User,gid:string,rid:string){
 const role=await myRole(env,gid,me.id);if(!role)return HIDDEN();if(!familyManager(role))return fail(403,'forbidden','المشرف بس بيقبل طلبات الكورسات.');const status=(await readJson<{status?:string}>(req,2048))?.status;if(status!=='approved'&&status!=='denied')return fail(400,'bad_status','اختار قبول أو رفض.');
 const request=await env.DB.prepare("SELECT user_id,course_id FROM family_course_requests WHERE id=? AND group_id=? AND status='pending'").bind(rid,gid).first<{user_id:string;course_id:string}>();if(!request)return fail(409,'already_resolved','انحسم هالطلب من قبل.');const now=Date.now();const changed=await env.DB.prepare("UPDATE family_course_requests SET status=?,resolved_at=?,resolved_by=? WHERE id=? AND group_id=? AND status='pending'").bind(status,now,me.id,rid,gid).run();if(!changed.meta.changes)return fail(409,'already_resolved','انحسم هالطلب من قبل.');
 if(status==='approved')await env.DB.prepare('INSERT OR IGNORE INTO family_course_enrollments(group_id,course_id,user_id,request_id,enrolled_at,enrolled_by) VALUES(?,?,?,?,?,?)').bind(gid,request.course_id,request.user_id,rid,now,me.id).run();await log(env,me.id,gid,'family_course_resolve',request.user_id,status);return json({ok:true,status});
}

async function createFamilyCourse(req:Request,env:Env,me:User,gid:string){
 const role=await myRole(env,gid,me.id);if(!role)return HIDDEN();if(!familyManager(role))return fail(403,'forbidden','المشرف بس بيضيف كورسات.');const b=await readJson<{title?:unknown;description?:unknown}>(req,4096),title=cleanField(b?.title,100),description=cleanField(b?.description,400);if(!title)return fail(400,'bad_course','اكتب اسم الكورس.');const id=crypto.randomUUID(),now=Date.now();await env.DB.prepare('INSERT INTO family_courses(id,group_id,title,description,created_by,created_at) VALUES(?,?,?,?,?,?)').bind(id,gid,title,description,me.id,now).run();return json({id,title,description},201);
}

async function saveCourseLesson(req:Request,env:Env,me:User,gid:string,cid:string,lid?:string){
 const role=await myRole(env,gid,me.id);if(!role)return HIDDEN();if(!familyManager(role))return fail(403,'forbidden','إضافة الدروس وروابط الفيديو للمشرف.');const course=await env.DB.prepare('SELECT id FROM family_courses WHERE id=? AND group_id=?').bind(cid,gid).first();if(!course)return HIDDEN();const b=await readJson<{title?:unknown;description?:unknown;video_url?:unknown}>(req,4096),title=cleanField(b?.title,120),description=cleanField(b?.description,400),video=cleanField(b?.video_url,500);if(!title)return fail(400,'bad_lesson','اكتب عنوان الدرس.');if(video&&!/^https:\/\//i.test(video))return fail(400,'bad_video_url','رابط الفيديو لازم يبدأ بـ https://');const now=Date.now();
 if(lid){const result=await env.DB.prepare('UPDATE family_course_lessons SET title=?,description=?,video_url=?,updated_at=? WHERE id=? AND course_id=?').bind(title,description,video,now,lid,cid).run();if(!result.meta.changes)return HIDDEN();return json({ok:true});}
 const pos=await env.DB.prepare('SELECT COALESCE(MAX(position),0)+1 AS n FROM family_course_lessons WHERE course_id=?').bind(cid).first<{n:number}>(),id=crypto.randomUUID();await env.DB.prepare('INSERT INTO family_course_lessons(id,course_id,position,title,description,video_url,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').bind(id,cid,pos?.n||1,title,description,video,now,now).run();return json({id,position:pos?.n||1},201);
}

type Handler = (r: Request, e: Env, u: User, m: RegExpMatchArray, url: URL) => Promise<Response>;
const ROUTES: [string, RegExp, Handler][] = [
  ['GET', new RegExp(`^/api/groups/${ID}/family/courses$`), (_r,e,u,m)=>familyCourses(e,u,m[1])],
  ['POST', new RegExp(`^/api/groups/${ID}/family/courses$`), (r,e,u,m)=>createFamilyCourse(r,e,u,m[1])],
  ['POST', new RegExp(`^/api/groups/${ID}/family/courses/${ITEM_ID}/requests$`), (_r,e,u,m)=>requestFamilyCourse(e,u,m[1],m[2])],
  ['POST', new RegExp(`^/api/groups/${ID}/family/courses/${ITEM_ID}/lessons$`), (r,e,u,m)=>saveCourseLesson(r,e,u,m[1],m[2])],
  ['PATCH', new RegExp(`^/api/groups/${ID}/family/courses/${ITEM_ID}/lessons/${ITEM_ID}$`), (r,e,u,m)=>saveCourseLesson(r,e,u,m[1],m[2],m[3])],
  ['GET', new RegExp(`^/api/groups/${ID}/family/rewards$`), (_r,e,u,m,url)=>rewardOverview(e,u,m[1],url)],
  ['PUT', new RegExp(`^/api/groups/${ID}/family/rewards/prayer-schedule$`), (r,e,u,m)=>savePrayerSchedule(r,e,u,m[1])],
  ['POST', new RegExp(`^/api/groups/${ID}/family/rewards/prayers$`), (r,e,u,m)=>logPrayer(r,e,u,m[1])],
  ['POST', new RegExp(`^/api/groups/${ID}/family/rewards/items$`), (r,e,u,m)=>createRewardItem(r,e,u,m[1])],
  ['POST', new RegExp(`^/api/groups/${ID}/family/rewards/requests$`), (r,e,u,m)=>requestReward(r,e,u,m[1])],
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
  const courseRequest=url.pathname.match(new RegExp(`^/api/groups/${ID}/family/courses/requests/${ITEM_ID}$`));
  if(courseRequest&&req.method==='PATCH')return resolveFamilyCourse(req,env,me,courseRequest[1],courseRequest[2]);
  const resolved=url.pathname.match(new RegExp(`^/api/groups/${ID}/family/rewards/requests/${ITEM_ID}$`));
  if(resolved&&req.method==='PATCH')return resolveReward(req,env,me,resolved[1],resolved[2]);
  for (const [method, re, fn] of ROUTES) {
    if (req.method !== method) continue;
    const m = url.pathname.match(re);
    if (m) return fn(req, env, me, m, url);
  }
  return null;
}
