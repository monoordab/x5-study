/* X5 Plan — "الإدارة": only for the app owner (superadmin).
 * Approve or reject new accounts, switch accounts off or on. The server refuses all of this for anyone else.
 */
(function () {
  const A = window.X5Account;
  if (!A) return;
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = t => new Date(t).toLocaleDateString('ar-SY-u-nu-latn', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });

  const tile = $('#moreAdmin'), moreTab = $('#tab-admin'), adminNav = $('#adminNav');

  const view = document.createElement('div');
  view.className = 'view'; view.id = 'view-admin'; view.hidden = true; view.setAttribute('role', 'tabpanel');
  $('#view-tools').after(view);

  let users = null, groups = [], detail = null, selected = '', armed = '', msg = '';

  function isBoss() { return A.me.email && A.me.role === 'superadmin'; }
  window.addEventListener('x5-view', e => {
    if (e.detail !== 'admin') return;
    if (!isBoss()) return window.X5Nav.go('more');
    render(); load();
  });

  async function load() {
    const [r, g] = await Promise.all([A.api('GET', 'admin/users'), A.api('GET', 'groups')]);
    users = r.ok ? r.data.users : [];
    groups = g.ok ? (g.data.groups || []).filter(x => x.role === 'owner') : [];
    msg = r.ok ? '' : (r.data.message || 'ما قدرت جيب الحسابات.');
    badge(); render();
  }
  function badge() {
    const n = (users || []).filter(u => !u.approved).length;
    $('#admNote').textContent = n ? `${n} بانتظار الموافقة` : 'الحسابات';
    moreTab.classList.toggle('alert', !!n && isBoss());
  }

  const av = u => `<span class="g-av" style="background:${esc(u.color || '#8C96FF')}">${esc((String(u.name || '?').trim()[0] || '?').toUpperCase())}</span>`;
  const arm = (key, label, sure, danger) => `<button class="mini ${danger ? 'weak g-danger' : ''}" data-a="arm" data-key="${esc(key)}">${armed === key ? sure : label}</button>`;
  const activity = u => {
    if (u.disabled) return 'الحساب موقوف';
    if (!u.last_active_at) return 'ما سجّل دخول بعد';
    const age = Date.now() - u.last_active_at;
    if (age < 10 * 60_000) return 'نشط خلال آخر 10 دقايق';
    if (age < 24 * 60 * 60_000) return 'نشط اليوم';
    return `آخر نشاط: ${fmt(u.last_active_at)}`;
  };
  const eye = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const resetForm = u => u.role === 'superadmin' ? '' : `<details class="adm-reset"><summary class="mini">ضبط كلمة السر</summary><form data-reset="${u.id}" style="display:grid;gap:8px;min-width:190px"><label>كلمة مرور جديدة<span class="adm-pass"><input class="field" type="password" name="password" minlength="8" autocomplete="new-password" required><button type="button" class="adm-eye" data-eye aria-label="أظهر كلمة المرور" aria-pressed="false">${eye}</button></span></label><button class="mini" type="submit">احفظ كلمة المرور</button><small class="muted" data-reset-msg></small></form></details>`;

  async function openUser(id) {
    selected = id; detail = null; msg = ''; render();
    const r = await A.api('GET', `admin/users/${id}`);
    if (selected !== id) return;
    detail = r.ok ? r.data : null;
    if (!r.ok) msg = r.data.message || 'ما قدرت افتح الملف.';
    render();
  }
  const statusLabel = s => ({pending:'بانتظار الموافقة',approved:'مقبول',denied:'مرفوض'})[s] || s;
  const sessionDevice = ua => {
    const system=/Android/i.test(ua)?'أندرويد':/iPhone|iPad/i.test(ua)?'آيفون / آيباد':/Windows/i.test(ua)?'ويندوز':/Macintosh/i.test(ua)?'ماك':/Linux/i.test(ua)?'لينكس':'جهاز سابق';
    const browser=/Edg\//i.test(ua)?'Edge':/Firefox\//i.test(ua)?'Firefox':/Chrome\//i.test(ua)?'Chrome':/Safari\//i.test(ua)?'Safari':'';
    return browser ? `${system} · ${browser}` : system;
  };
  function renderDetail() {
    if (!detail) { view.innerHTML = `<button class="mini" data-a="back">→ المستخدمين</button><p class="muted">${esc(msg || 'عم يحمّل ملف المستخدم…')}</p>`; return; }
    const u = detail.account, memberships = detail.memberships || [], rewards = detail.rewardRequests || [], daily = detail.dailyEntries || [], courses = detail.courseRequests || [], stars = detail.stars || [], sessions = detail.sessions || [];
    const stats=users?.find(x=>x.id===u.id)?.metrics;
    view.innerHTML = `<style>
      #view-admin .adm-profile{padding:18px;border-radius:22px}#view-admin .adm-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:12px;margin:16px 0}
      #view-admin .adm-panel{border:1px solid var(--line);border-radius:16px;padding:14px;background:var(--surface)}#view-admin .adm-panel h3{margin:0 0 10px}
      #view-admin .adm-line{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 0;border-top:1px solid var(--line);font-size:.87rem}#view-admin .adm-line small{color:var(--muted);display:block}
      #view-admin .adm-control{border-top:1px solid var(--line);padding-top:16px}#view-admin .adm-delete{margin-top:16px;color:var(--warn)}#view-admin .adm-delete summary{cursor:pointer;font-weight:700}#view-admin .adm-delete form{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;align-items:end}
      #view-admin .adm-pass{display:flex;align-items:center;position:relative}#view-admin .adm-pass input{padding-inline-end:48px}#view-admin .adm-eye{position:absolute;inset-inline-end:4px;width:40px;height:38px;display:grid;place-items:center;border:1px solid var(--line);border-radius:11px;background:var(--raised);color:var(--accent-ink);box-shadow:0 3px 0 color-mix(in srgb,var(--ink) 12%,transparent)}#view-admin .adm-eye svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8}#view-admin .adm-eye:active{transform:translateY(2px);box-shadow:none}
    </style><section class="card adm-profile"><button class="mini" data-a="back">→ المستخدمين</button><h2>${esc(u.name)}</h2><p dir="ltr" style="text-align:right">${esc(u.username || u.email)}</p><p class="muted">${activity(u)} · الحساب من ${fmt(u.created_at)}</p>${stats?`<div class="adm-grid"><div class="adm-panel">آخر 7 أيام: قرآن ${stats.quranPages} صفحة · نشاط ${stats.activeDays} أيام · أذكار صباح ${stats.morningDays} ومساء ${stats.eveningDays}</div></div>`:''}
    <div class="adm-grid">
      <div class="adm-panel"><h3>مساحات العيلة والصلاحيات</h3>${memberships.length ? memberships.map(m=>`<div class="adm-line"><span><b>${esc(m.group_name)}</b><small>${({owner:'مالك',admin:'مشرف',member:'عضو'})[m.role]}</small></span>${m.my_role==='owner' && m.role!=='owner' ? `<details><summary class="mini">${m.role==='admin'?'نزّله عضو':'ارفعه مشرف'}</summary><form data-role-form="${esc(m.group_id)}" data-next-role="${m.role==='admin'?'member':'admin'}"><label>كلمة تأكيد العمليات<input class="field" name="confirmation_password" type="password" required autocomplete="off"></label><button class="mini" type="submit">أكّد التغيير</button></form></details>` : ''}</div>`).join('') : '<p class="muted">لسّا مو عضو بمساحة.</p>'}</div>
      <div class="adm-panel"><h3>رصيد النجوم</h3>${stars.length ? stars.map(x=>`<div class="adm-line"><b>${esc(x.group_name)}</b><b>${Number(x.balance)||0} ★</b></div>`).join('') : '<p class="muted">ما عنده نجوم مسجلة.</p>'}</div>
      <div class="adm-panel"><h3>طلبات المتجر</h3>${rewards.length ? rewards.map(x=>`<div class="adm-line"><span><b>${esc(x.title)}</b><small>${esc(x.group_name)} · ${fmt(x.created_at)}</small></span><span>${statusLabel(x.status)} · ${x.stars} ★</span></div>`).join('') : '<p class="muted">ما في طلبات متجر.</p>'}</div>
      <div class="adm-panel"><h3>طلبات الكورسات</h3>${courses.length ? courses.map(x=>`<div class="adm-line"><span><b>${esc(x.title)}</b><small>${esc(x.group_name)} · ${fmt(x.created_at)}</small></span><span>${statusLabel(x.status)}</span></div>`).join('') : '<p class="muted">ما في طلبات كورسات.</p>'}</div>
      <div class="adm-panel"><h3>السجل الدراسي المشارك</h3>${daily.length ? daily.map(x=>`<div class="adm-line"><span><b>${esc(x.subject||x.activity)}</b><small>${esc(x.group_name)} · ${esc(x.study_date)}</small></span><span>${Number(x.minutes)||0} دقيقة</span></div>`).join('') : '<p class="muted">ما في سجل يومي مشارك معك.</p>'}</div>
      <div class="adm-panel"><h3>الجلسات النشطة · ${sessions.length}</h3><p class="muted">كل جهاز مسجّل دخول إله جلسة. النشاط يتحدث كل كم دقيقة.</p>${sessions.length ? sessions.map(s=>`<div class="adm-line"><span><b>${esc(sessionDevice(s.user_agent))}${s.current?' · هاد الجهاز':''}</b><small>آخر استخدام: ${fmt(s.last_seen_at||s.created_at)} · دخل: ${fmt(s.created_at)}</small></span>${s.current?'':`<button class="mini" data-a="revoke-session" data-id="${esc(s.id)}">أنهِ الجلسة</button>`}</div>`).join('') : '<p class="muted">ما في جلسات مفتوحة.</p>'}</div>
    </div>${u.role==='superadmin' ? '' : `<div class="adm-control"><h3>إدارة الحساب</h3>${resetForm(u)}<button class="mini" data-a="disable" data-id="${u.id}" data-off="${u.disabled?0:1}">${u.disabled?'فعّل الحساب':'وقّف الحساب'}</button><details class="adm-delete"><summary>حذف الحساب نهائياً</summary><p>رح تنحذف بياناته وطلباته وسجله. إذا بيملك مساحة فيها أعضاء لازم ينقل ملكيتها أولاً.</p><form data-delete="${u.id}" data-name="${esc(u.username||u.name)}"><label>اكتب ${esc(u.username||u.name)} للتأكيد<input class="field" name="typed" required></label><label>كلمة تأكيد العمليات<input class="field" name="confirmation_password" type="password" required></label><button class="mini g-danger" type="submit">احذف الحساب نهائياً</button></form></details></div>`}<p class="muted" role="status" data-detail-msg>${esc(msg)}</p></section>`;
  }

  function render() {
    if (view.hidden) return;
    if (selected) return renderDetail();
    if (!users) { view.innerHTML = '<p class="muted">عم يحمّل…</p>'; return; }
    const waiting = users.filter(u => !u.approved), active = users.filter(u => u.approved);
    const row = (u, acts) => `<div class="g-row">${av(u)}<div class="b"><span class="n">${esc(u.name || '—')}${u.role === 'superadmin' ? ' <span class="g-role owner">صاحب التطبيق</span>' : ''}${u.disabled ? ' <span class="g-role member">موقّف</span>' : ''}</span><span class="s" dir="ltr" style="text-align:right">${esc(u.username || u.email)}</span><span class="s">${activity(u)}</span><span class="s">إنشاء الحساب: ${fmt(u.created_at)}</span></div><div class="g-acts">${acts}</div>${u.role === 'superadmin' ? '' : `<div class="s" style="grid-column:1/-1;line-height:1.6">آخر 7 أيام: قرآن ${u.metrics.quranPages}/${u.metrics.quranGoal * 7} صفحة · أذكار الصباح ${u.metrics.morningDays}/7 · المساء ${u.metrics.eveningDays}/7 · نشاط ${u.metrics.activeDays}/7 أيام</div>`}</div>`;
    view.innerHTML = `
      <style>#view-admin .adm-user-open{display:flex;align-items:center;gap:12px;text-align:right;width:100%;padding:12px;border:1px solid var(--line);border-radius:14px;background:linear-gradient(180deg,var(--surface),var(--raised));color:var(--ink);cursor:pointer;box-shadow:inset 0 1px 0 #ffffff60,0 3px 0 var(--line),0 10px 18px -14px var(--ink)}#view-admin .adm-user-open:hover{transform:translateY(-2px);border-color:var(--accent)}#view-admin .adm-user-open:active{transform:translateY(2px);box-shadow:inset 0 2px 6px #0000001a,0 1px 0 var(--line)}#view-admin .adm-user-open .b{flex:1;min-width:0;display:grid;grid-template-columns:minmax(0,1fr);gap:2px;text-align:right}#view-admin .adm-user-open .b b,#view-admin .adm-user-open .b small{display:block;max-width:100%;overflow-wrap:anywhere;line-height:1.35;text-align:right}#view-admin .adm-pass{display:flex;align-items:center;position:relative}#view-admin .adm-pass input{padding-inline-end:48px}#view-admin .adm-eye{position:absolute;inset-inline-end:4px;width:40px;height:38px;display:grid;place-items:center;border:1px solid var(--line);border-radius:11px;background:var(--raised);color:var(--accent-ink)}#view-admin .adm-eye svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8}</style>
      <div class="sec">
        <div class="sec-head"><h2>أضف فرد للعيلة</h2></div>
        <form data-create class="card" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:10px;padding:14px">
          <label>اسم الفرد<input class="field" name="name" maxlength="40" required></label>
          <label>اسم المستخدم للدخول<input class="field" name="username" type="text" inputmode="latin" autocomplete="off" pattern="[A-Za-z][A-Za-z0-9_]{2,23}" minlength="3" maxlength="24" placeholder="مثلاً: sara_2026" required dir="ltr"></label>
          <label>كلمة المرور الأولية<span class="adm-pass"><input class="field" name="password" type="password" minlength="8" autocomplete="new-password" required><button type="button" class="adm-eye" data-eye aria-label="أظهر كلمة المرور" aria-pressed="false">${eye}</button></span></label>
          <label>مساحة العيلة<select class="field" name="family_group_id"><option value="">بدون مساحة حالياً</option>${groups.map(g=>`<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('')}</select></label>
          <label>صلاحية الحساب بالعيلة<select class="field" name="family_role"><option value="member">عضو</option><option value="admin">مشرف العيلة</option></select></label>
          <label data-confirm hidden>كلمة تأكيد العمليات<input class="field" name="confirmation_password" type="password" autocomplete="off"></label>
          <button class="btn" type="submit" style="align-self:end">أنشئ الحساب</button><span class="muted" data-create-msg style="grid-column:1/-1">إذا اخترت مساحة عيلة، بينضم إلها مباشرة بالصلاحية المحددة.</span>
        </form>
        <p class="muted">كلمة المرور تُحفظ مشفّرة؛ ما رح تقدر تشوفها لاحقاً، بس بتقدر تضبط كلمة جديدة.</p>
      </div>
      <div class="sec">
        <div class="sec-head"><h2>طلبات الحسابات</h2><span class="note num">${waiting.length} بانتظار</span></div>
        <div class="list">${waiting.length ? waiting.map(u => row(u, `<button class="mini on" data-a="approve" data-id="${u.id}">اقبل</button>${arm('reject:' + u.id, 'ارفض', 'متأكد؟ رح ينحذف', true)}`)).join('') : '<div class="empty">ما في طلبات جديدة.</div>'}</div>
        <p class="muted">كل حساب جديد بيضل مقفول لحد ما تقبله: ما بيقدر يدخل مجموعات ولا يتزامن. الرفض بيحذف الطلب.</p>
      </div>
      <div class="sec">
        <div class="sec-head"><h2>الحسابات</h2><span class="note num">${active.length}</span></div>
        <div class="list">${active.map(u => `<button class="adm-user-open" data-a="open" data-id="${u.id}">${av(u)}<span class="b"><b>${esc(u.name)}${u.role==='superadmin'?' · صاحب التطبيق':''}</b><small dir="ltr">${esc(u.username||u.email)}</small><small>${activity(u)}</small></span><span aria-hidden="true">‹</span></button>`).join('')}</div>
        <p class="muted">التوقيف بيطلّع الشخص من كل أجهزته وبيمنعه يدخل. ما بينحذف حسابه ولا بياناته، وبتقدر ترجّعه.</p>
      </div>
      <div class="row2" style="display:flex;justify-content:space-between"><button class="golink" data-a="reload">حدّث القائمة</button><span class="muted" style="color:var(--warn)">${esc(msg)}</span></div>`;
    const create=view.querySelector('[data-create]');
    const toggle=()=>{const needs=create.elements.family_role.value==='admin';create.querySelector('[data-confirm]').hidden=!needs;create.elements.confirmation_password.required=needs};
    create.elements.family_role.addEventListener('change',toggle);toggle();
  }

  view.addEventListener('click', async e => {
    const reveal=e.target.closest('[data-eye]');
    if(reveal){const input=reveal.parentElement.querySelector('input');const shown=input.type==='password';input.type=shown?'text':'password';reveal.setAttribute('aria-pressed',String(shown));reveal.setAttribute('aria-label',shown?'أخفِ كلمة المرور':'أظهر كلمة المرور');return}
    const b = e.target.closest('[data-a]'); if (!b) return;
    const k = b.dataset.a;
    if (k === 'back') { selected=''; detail=null; msg=''; render(); return; }
    if (k === 'open') return openUser(b.dataset.id);
    if (k === 'revoke-session') {
      b.disabled=true;
      const id=selected, r=await A.api('DELETE',`admin/users/${id}/sessions`,{id:b.dataset.id});
      const notice=r.ok?'انتهت الجلسة.':r.data.message||'ما قدرت أنهي الجلسة.';
      if(r.ok){await openUser(id)}else b.disabled=false;
      const el=view.querySelector('[data-detail-msg]');if(el)el.textContent=notice;
      return;
    }
    if (k === 'disable') {
      if (!confirm(b.dataset.off==='1'?'توقيف الحساب بيطلّعه من كل أجهزته. متأكد؟':'تفعيل الحساب؟')) return;
      b.disabled=true;
      const r=await A.api('POST',`admin/users/${b.dataset.id}/disable`,{disabled:b.dataset.off==='1'});
      const note=r.ok?'تغيّرت حالة الحساب.':r.data.message||'ما زبط.';
      await load();await openUser(b.dataset.id);const el=view.querySelector('[data-detail-msg]');if(el)el.textContent=note;
      return;
    }
    if (k === 'reload') return load();
    if (k === 'approve' || k === 'enable') {
      b.disabled = true;
      const r = k === 'approve' ? await A.api('POST', `admin/users/${b.dataset.id}/approve`) : await A.api('POST', `admin/users/${b.dataset.id}/disable`, { disabled: false });
      if (!r.ok) msg = r.data.message || 'ما زبط.';
      return load();
    }
    if (k === 'arm') {
      const key = b.dataset.key;
      if (armed !== key) { armed = key; render(); setTimeout(() => { if (armed === key) { armed = ''; render(); } }, 4000); return; }
      armed = '';
      const [what, id] = key.split(':');
      const r = what === 'reject' ? await A.api('POST', `admin/users/${id}/reject`) : await A.api('POST', `admin/users/${id}/disable`, { disabled: true });
      if (!r.ok) msg = r.data.message || 'ما زبط.';
      return load();
    }
  });

  view.addEventListener('submit', async e => {
    const roleForm=e.target.closest('[data-role-form]');
    if(roleForm){
      e.preventDefault();const button=roleForm.querySelector('[type=submit]');button.disabled=true;
      const id=selected,r=await A.api('POST',`groups/${roleForm.dataset.roleForm}/members/${id}/role`,{role:roleForm.dataset.nextRole,confirmation_password:roleForm.elements.confirmation_password.value});
      const notice=r.ok?'تغيّرت الصلاحية.':r.data.message||'ما زبط.';
      if(r.ok){await openUser(id);const note=view.querySelector('[data-detail-msg]');if(note)note.textContent=notice}
      else {button.disabled=false;const note=view.querySelector('[data-detail-msg]');if(note)note.textContent=notice}
      return;
    }
    const create = e.target.closest('[data-create]');
    if (create) {
      e.preventDefault();
      const button = create.querySelector('[type=submit]'), note = create.querySelector('[data-create-msg]');
      button.disabled = true; note.textContent = 'عم ينشئ الحساب…';
      const r = await A.api('POST', 'admin/users/create', Object.fromEntries(new FormData(create)));
      if (!r.ok) { note.textContent = r.data.message || 'ما انعمل الحساب.'; button.disabled = false; return; }
      create.reset(); await load();
      const refreshed = view.querySelector('[data-create-msg]'); if (refreshed) refreshed.textContent = 'انعمل الحساب وصار جاهز للدخول.';
      return;
    }
    const form = e.target.closest('[data-reset]');
    if (form) {
      e.preventDefault();
      const button = form.querySelector('[type=submit]'), note = form.querySelector('[data-reset-msg]');
      button.disabled = true; note.textContent = 'عم يغيّر كلمة المرور…';
      const r = await A.api('POST', `admin/users/${form.dataset.reset}/password`, { password: form.elements.password.value });
      if (!r.ok) { note.textContent = r.data.message || 'ما تغيرت كلمة المرور.'; button.disabled = false; return; }
      form.reset(); note.textContent = 'تغيّرت؛ انعمل تسجيل خروج من أجهزته.';
      button.disabled = false;
      return;
    }
    const del=e.target.closest('[data-delete]');
    if(del){
      e.preventDefault();
      const note=view.querySelector('[data-detail-msg]');
      if(del.elements.typed.value.trim()!==del.dataset.name){note.textContent='اكتب اسم المستخدم كما هو للتأكيد.';return}
      if(!confirm(`حذف ${detail.account.name} نهائياً؟ ما في رجعة.`))return;
      const button=del.querySelector('[type=submit]');button.disabled=true;
      const r=await A.api('DELETE',`admin/users/${del.dataset.delete}`,{confirmation_password:del.elements.confirmation_password.value});
      if(!r.ok){note.textContent=r.data.message||'ما انحذف الحساب.';button.disabled=false;return}
      selected='';detail=null;msg='انحذف الحساب.';await load();
    }
  });

  function sync() {
    tile.hidden = !isBoss();
    adminNav.hidden = !isBoss();
    if (!isBoss()) { moreTab.classList.remove('alert'); if (window.X5Nav.view === 'admin') window.X5Nav.go('more'); return; }
    if (!users) load();
  }
  window.addEventListener('x5-account', sync);
  sync();
  // new requests show up on the badge without opening the tab
  setInterval(() => { if (isBoss() && document.visibilityState === 'visible') { const was = view.hidden; A.api('GET', 'admin/users').then(r => { if (r.ok) { users = r.data.users; badge(); if (!was) render(); } }); } }, 60000);
  if (location.hash === '#admin') setTimeout(() => { if (isBoss()) window.X5Nav.go('admin'); }, 300);
})();
