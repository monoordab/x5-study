/* X5 Plan — "الإدارة": only for the app owner (superadmin).
 * Approve or reject new accounts, switch accounts off or on. The server refuses all of this for anyone else.
 */
(function () {
  const A = window.X5Account;
  if (!A) return;
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = t => new Date(t).toLocaleDateString('ar-SY-u-nu-latn', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });

  const tab = document.createElement('button');
  tab.className = 'tab'; tab.setAttribute('role', 'tab'); tab.id = 'tab-admin'; tab.hidden = true;
  tab.innerHTML = 'الإدارة <span class="g-role owner" id="admBadge" hidden></span>';
  $('.tabs').appendChild(tab);

  const view = document.createElement('div');
  view.className = 'view'; view.id = 'view-admin'; view.hidden = true; view.setAttribute('role', 'tabpanel');
  $('#view-tools').after(view);

  let users = null, armed = '', msg = '';

  function isBoss() { return A.me.email && A.me.role === 'superadmin'; }
  function open() {
    document.querySelectorAll('.view').forEach(v => { v.hidden = v !== view; });
    document.querySelectorAll('.tabs .tab').forEach(t => t.setAttribute('aria-selected', String(t === tab)));
    try { history.replaceState(null, '', '#admin'); } catch {}
    load();
  }
  tab.addEventListener('click', open);
  document.addEventListener('click', e => {
    if (e.target.closest('.tabs .tab') && e.target.closest('.tabs .tab') !== tab) { view.hidden = true; tab.setAttribute('aria-selected', 'false'); }
    if (e.target.closest('[data-view],[data-go],[data-subgo],[data-azopen],[data-timer],[data-addcourse]')) { view.hidden = true; tab.setAttribute('aria-selected', 'false'); }
  }, true);

  async function load() {
    const r = await A.api('GET', 'admin/users');
    users = r.ok ? r.data.users : [];
    msg = r.ok ? '' : (r.data.message || 'ما قدرت جيب الحسابات.');
    badge(); render();
  }
  function badge() {
    const n = (users || []).filter(u => !u.approved).length, b = $('#admBadge');
    b.hidden = !n; b.textContent = n;
  }

  const av = u => `<span class="g-av" style="background:${esc(u.color || '#8C96FF')}">${esc((String(u.name || '?').trim()[0] || '?').toUpperCase())}</span>`;
  const arm = (key, label, sure, danger) => `<button class="mini ${danger ? 'weak g-danger' : ''}" data-a="arm" data-key="${esc(key)}">${armed === key ? sure : label}</button>`;

  function render() {
    if (view.hidden) return;
    if (!users) { view.innerHTML = '<p class="muted">عم يحمّل…</p>'; return; }
    const waiting = users.filter(u => !u.approved), active = users.filter(u => u.approved);
    const row = (u, acts) => `<div class="g-row">${av(u)}<div class="b"><span class="n">${esc(u.name || '—')}${u.role === 'superadmin' ? ' <span class="g-role owner">صاحب التطبيق</span>' : ''}${u.disabled ? ' <span class="g-role member">موقّف</span>' : ''}</span><span class="s" dir="ltr" style="text-align:right">${esc(u.email)}</span><span class="s">${fmt(u.created_at)}</span></div><div class="g-acts">${acts}</div></div>`;
    view.innerHTML = `
      <div class="sec">
        <div class="sec-head"><h2>طلبات الحسابات</h2><span class="note num">${waiting.length} بانتظار</span></div>
        <div class="list">${waiting.length ? waiting.map(u => row(u, `<button class="mini on" data-a="approve" data-id="${u.id}">اقبل</button>${arm('reject:' + u.id, 'ارفض', 'متأكد؟ رح ينحذف', true)}`)).join('') : '<div class="empty">ما في طلبات جديدة.</div>'}</div>
        <p class="muted">كل حساب جديد بيضل مقفول لحد ما تقبله: ما بيقدر يدخل مجموعات ولا يتزامن. الرفض بيحذف الطلب.</p>
      </div>
      <div class="sec">
        <div class="sec-head"><h2>الحسابات</h2><span class="note num">${active.length}</span></div>
        <div class="list">${active.map(u => row(u, u.role === 'superadmin' ? '' : u.disabled
          ? `<button class="mini" data-a="enable" data-id="${u.id}">رجّع شغّله</button>`
          : arm('disable:' + u.id, 'وقّفه', 'متأكد؟ رح يطلع من كل أجهزته', true))).join('')}</div>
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

  function sync() {
    tab.hidden = !isBoss();
    if (tab.hidden) { view.hidden = true; return; }
    if (!users) load();
  }
  window.addEventListener('x5-account', sync);
  sync();
  // new requests show up on the badge without opening the tab
  setInterval(() => { if (isBoss() && document.visibilityState === 'visible') { const was = view.hidden; A.api('GET', 'admin/users').then(r => { if (r.ok) { users = r.data.users; badge(); if (!was) render(); } }); } }, 60000);
  if (location.hash === '#admin') setTimeout(() => { if (isBoss()) open(); }, 300);
})();
