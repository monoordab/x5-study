/* X5 Plan — "الإدارة": only for the app owner (superadmin).
 * Approve or reject new accounts, switch accounts off or on. The server refuses all of this for anyone else.
 */
(function () {
  const A = window.X5Account;
  if (!A) return;
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = t => new Date(t).toLocaleDateString('ar-SY-u-nu-latn', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });

  const tile = $('#moreAdmin'), moreTab = $('#tab-tools');

  const view = document.createElement('div');
  view.className = 'view'; view.id = 'view-admin'; view.hidden = true; view.setAttribute('role', 'tabpanel');
  $('#view-tools').after(view);

  let users = null, armed = '', msg = '';

  function isBoss() { return A.me.email && A.me.role === 'superadmin'; }
  window.addEventListener('x5-view', e => {
    if (e.detail !== 'admin') return;
    if (!isBoss()) return window.X5Nav.go('more');
    render(); load();
  });

  async function load() {
    const r = await A.api('GET', 'admin/users');
    users = r.ok ? r.data.users : [];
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
  const resetForm = u => u.role === 'superadmin' ? '' : `<details class="adm-reset"><summary class="mini">ضبط كلمة السر</summary><form data-reset="${u.id}" style="display:grid;gap:6px;min-width:190px"><label>كلمة مرور جديدة<input class="field" type="password" name="password" minlength="8" autocomplete="new-password" required></label><button class="mini" type="submit">احفظ</button><small class="muted" data-reset-msg></small></form></details>`;

  function render() {
    if (view.hidden) return;
    if (!users) { view.innerHTML = '<p class="muted">عم يحمّل…</p>'; return; }
    const waiting = users.filter(u => !u.approved), active = users.filter(u => u.approved);
    const row = (u, acts) => `<div class="g-row">${av(u)}<div class="b"><span class="n">${esc(u.name || '—')}${u.role === 'superadmin' ? ' <span class="g-role owner">صاحب التطبيق</span>' : ''}${u.disabled ? ' <span class="g-role member">موقّف</span>' : ''}</span><span class="s" dir="ltr" style="text-align:right">${esc(u.username || u.email)}</span><span class="s">${activity(u)}</span><span class="s">إنشاء الحساب: ${fmt(u.created_at)}</span></div><div class="g-acts">${acts}</div>${u.role === 'superadmin' ? '' : `<div class="s" style="grid-column:1/-1;line-height:1.6">آخر 7 أيام: قرآن ${u.metrics.quranPages}/${u.metrics.quranGoal * 7} صفحة · أذكار الصباح ${u.metrics.morningDays}/7 · المساء ${u.metrics.eveningDays}/7 · نشاط ${u.metrics.activeDays}/7 أيام</div>`}</div>`;
    view.innerHTML = `
      <button class="golink" data-view="more" style="align-self:flex-start">→ المزيد</button>
      <div class="sec">
        <div class="sec-head"><h2>أضف فرد للعيلة</h2></div>
        <form data-create class="card" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:10px;padding:14px">
          <label>اسم الفرد<input class="field" name="name" maxlength="40" required></label>
          <label>اسم المستخدم للدخول<input class="field" name="username" type="text" inputmode="latin" autocomplete="off" pattern="[A-Za-z][A-Za-z0-9_]{2,23}" minlength="3" maxlength="24" placeholder="مثلاً: sara_2026" required dir="ltr"></label>
          <label>كلمة المرور الأولية<input class="field" name="password" type="password" minlength="8" autocomplete="new-password" required></label>
          <button class="btn" type="submit" style="align-self:end">أنشئ الحساب</button><span class="muted" data-create-msg style="grid-column:1/-1">الحساب بيصير مفعّلاً مباشرة. بعدها ادعُه من مساحة العيلة.</span>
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
        <div class="list">${active.map(u => row(u, u.role === 'superadmin' ? '' : `${u.disabled
          ? `<button class="mini" data-a="enable" data-id="${u.id}">رجّع شغّله</button>`
          : arm('disable:' + u.id, 'وقّفه', 'متأكد؟ رح يطلع من كل أجهزته', true)}${resetForm(u)}`)).join('')}</div>
        <p class="muted">التوقيف بيطلّع الشخص من كل أجهزته وبيمنعه يدخل. ما بينحذف حسابه ولا بياناته، وبتقدر ترجّعه.</p>
      </div>
      <div class="row2" style="display:flex;justify-content:space-between"><button class="golink" data-a="reload">حدّث القائمة</button><span class="muted" style="color:var(--warn)">${esc(msg)}</span></div>`;
  }

  view.addEventListener('click', async e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const k = b.dataset.a;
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
    const create = e.target.closest('[data-create]');
    if (create) {
      e.preventDefault();
      const button = create.querySelector('[type=submit]'), note = create.querySelector('[data-create-msg]');
      button.disabled = true; note.textContent = 'عم ينشئ الحساب…';
      const r = await A.api('POST', 'admin/users/create', Object.fromEntries(new FormData(create)));
      if (!r.ok) { note.textContent = r.data.message || 'ما انعمل الحساب.'; button.disabled = false; return; }
      create.reset(); await load();
      const refreshed = view.querySelector('[data-create-msg]'); if (refreshed) refreshed.textContent = 'انعمل الحساب وصار جاهز للدخول. اعمل له دعوة لمساحة العيلة.';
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
    }
  });

  function sync() {
    tile.hidden = !isBoss();
    if (!isBoss()) { moreTab.classList.remove('alert'); if (window.X5Nav.view === 'admin') window.X5Nav.go('more'); return; }
    if (!users) load();
  }
  window.addEventListener('x5-account', sync);
  sync();
  // new requests show up on the badge without opening the tab
  setInterval(() => { if (isBoss() && document.visibilityState === 'visible') { const was = view.hidden; A.api('GET', 'admin/users').then(r => { if (r.ok) { users = r.data.users; badge(); if (!was) render(); } }); } }, 60000);
  if (location.hash === '#admin') setTimeout(() => { if (isBoss()) window.X5Nav.go('admin'); }, 300);
})();
