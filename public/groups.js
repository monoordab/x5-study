/* X5 Plan — family spaces, invite links and membership.
 * Every action is checked again by the server (src/groups.ts); the rules here only decide which buttons to show.
 * Needs sync.js (window.X5Account) loaded first.
 */
(function () {
  const A = window.X5Account;
  if (!A) return;
  const settingsHost = document.querySelector('[data-subpanel="tools:settings"]');
  if (settingsHost) {
    const box = document.createElement('details');
    box.className = 'fold'; box.hidden = true;
    box.innerHTML = `<summary><h3>كلمة تأكيد العمليات</h3></summary><div class="foldbody card"><p class="muted">بتُطلب عند إنشاء أو حذف مساحة، حذف فرد، تغيير صلاحياته، أو تسليم الإدارة.</p><form style="display:grid;gap:12px;max-width:420px" autocomplete="off"><label data-current-wrap>الكلمة الحالية<input class="field" name="current" type="password" autocomplete="current-password"></label><label>الكلمة الجديدة<input class="field" name="next" type="password" minlength="8" maxlength="200" autocomplete="new-password" required></label><button class="btn" type="submit">احفظ كلمة التأكيد</button><span class="muted" role="status" data-result></span></form></div>`;
    settingsHost.prepend(box);
    let configured = false;
    async function refreshSecuritySettings() {
      box.hidden = A.me.role !== 'superadmin';
      if (box.hidden) return;
      const result = await A.api('GET', 'admin/action-password');
      if (!result.ok) return;
      configured = !!result.data.configured;
      box.querySelector('[data-current-wrap]').hidden = !configured;
      box.querySelector('[name=current]').required = configured;
      box.querySelector('[data-result]').textContent = configured ? 'كلمة التأكيد مفعّلة.' : 'عيّن كلمة التأكيد للبدء.';
    }
    window.addEventListener('x5-account', refreshSecuritySettings);
    refreshSecuritySettings();
    box.querySelector('form').addEventListener('submit', async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const button = form.querySelector('button'); button.disabled = true;
      try {
        const result = await A.api('POST', 'admin/action-password', { current: form.elements.current.value, next: form.elements.next.value });
        box.querySelector('[data-result]').textContent = result.ok ? 'انحفظت كلمة التأكيد.' : (result.data.message || 'ما انحفظت، حاول مرة ثانية.');
        if (result.ok) { form.reset(); configured = true; box.querySelector('[data-current-wrap]').hidden = false; form.elements.current.required = true; }
      } finally { button.disabled = false; }
    });
  }
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ROLE = { owner: 'المالك', admin: 'مشرف', member: 'عضو' };

  // same table as the server's can()
  function can(role, action) {
    if (!role) return false;
    if (action === 'invite') return role === 'owner';
    if (['rename', 'view_audit', 'remove_member'].includes(action)) return role === 'owner' || role === 'admin';
    if (['remove_admin', 'set_role', 'transfer', 'delete_group'].includes(action)) return role === 'owner';
    return action === 'view';
  }

  // ---------- tab + view ----------
  const css = `
  .g-av{width:36px;height:36px;border-radius:50%;display:grid;place-items:center;font-weight:700;color:#0B0E24;flex:none}
  .g-role{font-size:.72rem;border-radius:999px;padding:1px 9px;font-weight:600;white-space:nowrap}
  .g-role.owner{background:var(--accent);color:var(--on-accent)} .g-role.admin{background:var(--done);color:#0B0E24} .g-role.member{background:var(--sunk);color:var(--muted)}
  .g-new{align-self:flex-start}.g-new>summary{list-style:none;display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:10px 20px;border-radius:999px;background:linear-gradient(180deg,color-mix(in srgb,var(--accent) 82%,white),var(--accent));color:var(--on-accent);font-weight:800;cursor:pointer;box-shadow:inset 0 1px 0 #ffffff60,0 4px 0 color-mix(in srgb,var(--accent) 55%,#07180f),0 12px 19px -10px var(--accent)}
  .g-new>summary::-webkit-details-marker{display:none}.g-new[open]{align-self:stretch}.g-new[open]>summary{margin-bottom:12px}.g-new .g-new-form{max-width:640px}
  .g-new{display:flex;flex-direction:column;gap:10px}
  .g-row{display:flex;align-items:center;gap:12px;padding:12px 14px;min-width:0}
  .g-row .b{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
  .g-row .n{font-weight:600;overflow-wrap:anywhere;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
  .g-row .s{font-size:.78rem;color:var(--muted)}
  .g-acts{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
  .g-space-title{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.g-space-title h2{font-size:clamp(1.3rem,2.4vw,1.8rem)}
  .g-space-tools{display:flex;gap:8px;flex-wrap:wrap}.g-space-tools button,.g-acts button{min-height:40px;padding:8px 14px;border:1px solid var(--line);border-radius:11px;background:linear-gradient(180deg,var(--surface),var(--raised));color:var(--accent-ink);font-weight:750;box-shadow:inset 0 1px 0 #ffffff70,0 3px 0 color-mix(in srgb,var(--ink) 12%,var(--line)),0 10px 15px -11px var(--ink);transition:transform .16s,box-shadow .16s}
  .g-space-tools button:active,.g-acts button:active,.g-new>summary:active{transform:translateY(2px);box-shadow:inset 0 2px 5px #0000001c,0 1px 0 var(--line)}
  .g-space-tools button:hover,.g-acts button:hover{border-color:var(--accent);background:var(--soft)}.g-acts button.g-danger{color:var(--warn)}
  .g-rename{margin-bottom:14px;padding:13px;border:1px solid var(--line);border-radius:14px;background:var(--raised)}.g-rename>summary{cursor:pointer;font-weight:800}.g-rename .g-form{margin-top:12px}
  .g-member-hint{margin-bottom:12px}
  .g-form{display:flex;gap:8px;flex-wrap:wrap}
  .g-form .field{flex:1 1 200px}
  .g-inv{display:flex;flex-direction:column;gap:6px;padding:12px 14px}
  .g-inv code{direction:ltr;font-size:.8rem;color:var(--muted);overflow-wrap:anywhere}
  .g-log{font-size:.8rem;color:var(--muted);display:flex;flex-direction:column;gap:4px;margin-top:10px}
  .g-hero{display:flex;flex-direction:column;gap:6px;align-items:flex-start}
  .g-danger{color:var(--warn)!important}
  @media (max-width:560px){.g-row{flex-wrap:wrap}.g-acts{width:100%;justify-content:flex-start;padding-inline-start:48px}.g-space-tools{width:100%}.g-space-tools button{flex:1}.g-acts button{flex:1 1 130px}}
  `;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  const view = document.createElement('div');
  view.className = 'view'; view.id = 'view-groups'; view.hidden = true; view.setAttribute('role', 'tabpanel');
  $('#view-tools').after(view);
  $('#tab-groups').closest('.navitem').hidden = false;

  const openTab = () => window.X5Nav.go('groups');
  window.addEventListener('x5-view', e => { if (e.detail === 'groups') render(); });
  // the page's main button on this screen
  const setAction = (label, run) => window.X5Nav.action('groups', label ? { label, run } : null);
  const askActionPassword = () => new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = 'sheet g-confirm';
    dialog.innerHTML = `<form method="dialog" style="display:grid;gap:14px"><div class="grip"></div><h2>تأكيد التعديل</h2><p class="muted">اكتب كلمة تأكيد العمليات لإكمال التعديل.</p><input class="field" type="password" name="password" autocomplete="off" required aria-label="كلمة تأكيد العمليات"><div class="fc-row"><button class="btn" value="confirm">تأكيد</button><button class="btn ghost" value="cancel" type="submit" formnovalidate>إلغاء</button></div></form>`;
    document.body.append(dialog);
    dialog.addEventListener('close', () => {
      const value = dialog.returnValue === 'confirm' ? dialog.querySelector('[name=password]').value : '';
      dialog.remove(); resolve(value || null);
    }, { once: true });
    dialog.showModal(); dialog.querySelector('[name=password]').focus();
  });

  // ---------- state ----------
  let groups = null, current = null, detail = null, invites = [], auditLog = null, msg = '', armed = '', joinCode = null, joinInfo = null;
  const params = new URLSearchParams(location.search);
  if (params.get('join')) {
    joinCode = params.get('join').replace(/[^A-Za-z0-9]/g, '').slice(0, 32);
    // take the code out of the address bar at once, so it isn't reused by whoever signs in next on this device
    try { localStorage.setItem('x5-pending-join', joinCode); history.replaceState(null, '', location.pathname + '#groups'); } catch {}
  }

  async function loadList() {
    const r = await A.api('GET', 'groups');
    groups = r.ok ? r.data.groups : [];
  }
  async function loadDetail(id) {
    const r = await A.api('GET', 'groups/' + id);
    if (!r.ok) { detail = null; current = null; msg = r.data.message || 'ما قدرت افتح مساحة العيلة.'; return; }
    detail = r.data;
    invites = [];
    if (can(detail.myRole, 'invite')) {
      const i = await A.api('GET', `groups/${id}/invites`);
      invites = i.ok ? i.data.invites : [];
    }
  }
  async function loadJoin() {
    const r = await A.api('GET', 'invites/' + joinCode);
    joinInfo = r.ok ? r.data : { error: r.data.message || 'رابط الدعوة مو صحيح.' };
  }

  // ---------- render ----------
  const av = m => `<span class="g-av" style="background:${esc(m.color || '#8C96FF')}">${esc((String(m.name || '?').trim()[0] || '?').toUpperCase())}</span>`;
  const fmtDate = t => new Date(t).toLocaleDateString('ar-SY-u-nu-latn', { day: 'numeric', month: 'long' });
  const inviteUrl = code => `${location.origin}/?join=${code}`;

  async function render() {
    if (view.hidden) return;
    setAction(null);
    const me = A.me;
    if (!me.email) {
      view.innerHTML = `<div class="card g-hero"><h2>برنامج العيلة</h2><p class="muted">اعمل مساحة للعيلة، وخلي كل فرد يضيف مرحلته ومواده، ويشارك ملخص تقدّمه بإذنه. الملفات اللي تترفع هون بتكون متاحة لأعضاء المساحة.</p>
        ${joinCode ? '<p>عندك دعوة لمساحة عائلية. سجّل دخول أو اعمل حساب لتنضم.</p>' : ''}
        <button class="btn" data-g="signin">سجّل دخول</button></div>`;
      return;
    }
    if (me.approved === false) {
      if (joinCode) { try { localStorage.setItem('x5-pending-join', joinCode); } catch {} }
      view.innerHTML = `<div class="card g-hero"><h2>بانتظار الموافقة</h2>
        <p class="muted">حسابك انعمل، وصاحب التطبيق لازم يوافق عليه قبل ما تقدر تدخل مساحة العيلة.</p>
        ${joinCode ? '<p>رابط الدعوة محفوظ، ورح يفتح لحاله بعد الموافقة.</p>' : ''}
        <button class="btn ghost" data-g="recheck">شيك هلق</button></div>`;
      return;
    }
    if (!joinCode) { try { const saved = localStorage.getItem('x5-pending-join'); if (saved) joinCode = saved; } catch {} }
    if (joinCode) {
      if (!joinInfo) { view.innerHTML = '<p class="muted">عم يفتح الدعوة…</p>'; await loadJoin(); return render(); }
      if (joinInfo.error) {
        view.innerHTML = `<div class="card g-hero"><h2>رابط الدعوة</h2><p class="muted">${esc(joinInfo.error)}</p><button class="btn ghost" data-g="clearjoin">رجوع لمجموعاتي</button></div>`;
        return;
      }
      view.innerHTML = `<div class="card g-hero"><span class="muted">دعوة للعيلة</span><h2>${esc(joinInfo.group.name)}</h2>
        <p class="muted">${joinInfo.group.members} أفراد. اسمك ولونك بيظهروا للعيلة؛ ملخص دراستك ما بيظهر إلا إذا وافقت من ملفك الدراسي. الملفات اللي تترفع للمساحة بتكون مشتركة مع أعضائها.</p>
        ${joinInfo.already ? '<p>إنت عضو فيها من قبل.</p><button class="btn" data-g="gojoined">افتح مساحة العيلة</button>' : '<div class="g-form"><button class="btn" data-g="join">انضم للعيلة</button><button class="btn ghost" data-g="clearjoin">لا شكراً</button></div>'}
        <span class="err" style="color:var(--warn)">${esc(msg)}</span></div>`;
      return;
    }
    if (current) {
      if (!detail) { view.innerHTML = '<p class="muted">عم يحمّل…</p>'; await loadDetail(current); return render(); }
      return renderDetail();
    }
    if (!groups) { view.innerHTML = '<p class="muted">عم يحمّل مجموعاتك…</p>'; await loadList(); return render(); }
    const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M17 4a4 4 0 010 7M18 14a7 7 0 014 7"/></svg>';
    const TINT = ['var(--d-code)', 'var(--d-lang)', 'var(--d-deen)', 'var(--d-read)'];
    view.innerHTML = `
      <div class="sec">
        <div class="sec-head"><h2>مساحات العيلة</h2></div>
        ${groups.length ? `<div class="tiles">${groups.map((g, i) => `<button class="tile" data-g="open" data-id="${g.id}"><span class="ic" style="background:${TINT[i % TINT.length]}">${ICON}</span><span><b>${esc(g.name)}</b><small>${g.members} عضو · ${ROLE[g.role]}</small></span></button>`).join('')}</div>`
          : '<div class="empty card">ما عندك مساحة عائلية لسا. اعمل وحدة، وبعدها أنشئ حساب لكل فرد وابعثله دعوة خاصة.</div>'}
      </div>
      <details class="g-new"><summary>+ أنشئ مساحة عائلية</summary><form class="card g-new-form" data-gform="create" autocomplete="off">
        <h3>اسم مساحة العيلة</h3>
        <div class="g-form"><input class="field" name="name" maxlength="40" placeholder="مثلاً: عيلة أبو محمد" aria-label="اسم العيلة" required>
        <button class="btn" type="submit">أنشئ العيلة</button></div>
      </form></details>
      <p class="muted" style="color:var(--warn)">${esc(msg)}</p>`;
    setAction(null);
  }

  function renderDetail() {
    const d = detail, my = d.myRole, me = d.me;
    const memberRow = m => {
      const self = m.id === me, acts = [];
      if (!self && m.role !== 'owner') {
        if (can(my, 'set_role')) acts.push(m.role === 'member'
          ? `<button class="mini" data-g="role" data-uid="${m.id}" data-role="admin">ترقية إلى مشرف</button>`
          : `<button class="mini" data-g="role" data-uid="${m.id}" data-role="member">إرجاع إلى عضو</button>`);
        if (can(my, 'transfer')) acts.push(armBtn(`transfer:${m.id}`, 'سلّمه الملكية', 'متأكد؟ رح تصير مشرف'));
        if ((m.role === 'member' && can(my, 'remove_member')) || (m.role === 'admin' && can(my, 'remove_admin')))
          acts.push(armBtn(`remove:${m.id}`, 'شيله', 'متأكد؟ اكبس كمان مرة', true));
      }
      return `<div class="g-row">${av(m)}<div class="b"><span class="n">${esc(m.name)}${self ? ' <span class="muted">(إنت)</span>' : ''} <span class="g-role ${m.role}">${ROLE[m.role]}</span></span><span class="s">انضم ${fmtDate(m.joined_at)}</span></div><div class="g-acts">${acts.join('')}</div></div>`;
    };
    const inv = can(my, 'invite') ? `
      <details class="fold" id="g-invites" ${window.X5Nav.fold('g-invites', false)}>
        <summary><h2>دعوة أفراد العيلة</h2><span class="note num">${invites.length || ''}</span></summary><div class="foldbody">
        <span class="muted">كل رابط لشخص واحد، وبيوقف بعد ما يستعمله</span>
        <form class="g-form" data-gform="invite" autocomplete="off">
          <input class="field" name="label" maxlength="40" placeholder="لمين الرابط؟ مثلاً: حسن">
          <select class="field" name="days" aria-label="المدة" style="flex:0 1 140px"><option value="1">يوم واحد</option><option value="7" selected>أسبوع</option><option value="30">شهر</option></select>
          <button class="btn" type="submit">اعمل رابط</button>
        </form>
        <div class="list">${invites.length ? invites.map(i => `<div class="g-inv"><span class="n" style="font-weight:600">${i.label ? 'لـ ' + esc(i.label) : 'رابط دعوة'}</span><code>${esc(inviteUrl(i.code))}</code>
            <span class="muted">لشخص واحد · بينتهي ${fmtDate(i.expires_at)}</span>
            <div class="g-acts" style="justify-content:flex-start"><button class="mini" data-g="copy" data-code="${i.code}">انسخ</button>
            <a class="mini" style="text-decoration:none" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`انضم لمساحة العيلة "${d.group.name}" على X5 Plan: ${inviteUrl(i.code)}`)}">واتساب</a>
            ${armBtn(`revoke:${i.code}`, 'ألغيه', 'متأكد؟', true)}</div></div>`).join('') : '<div class="empty">ما في روابط فعّالة.</div>'}</div>
      </div></details>` : '';
    const log = can(my, 'view_audit') ? `<details class="card g-audit"><summary data-g="audit">سجل النشاط</summary><div class="g-log">${auditLog ? auditLog.map(a => `<span>${fmtDate(a.at)} · ${esc(a.actor || '—')} ${esc(ACTION[a.action] || a.action)} ${esc(a.target || '')}</span>`).join('') || 'ما في شي لسا.' : 'عم يحمّل…'}</div></details>` : '';
    view.innerHTML = `
      <div class="row2" style="display:flex;justify-content:space-between;align-items:center;gap:10px"><button class="golink" data-g="back">→ مساحات العيلة</button><span class="g-role ${my}">إنت ${ROLE[my]}</span></div>
      <div class="sec">
        <div class="g-space-title"><div><h2>${esc(d.group.name)}</h2><span class="note num">${d.members.length} أفراد</span></div><div class="g-space-tools">${can(my, 'rename') ? '<button type="button" data-g="manage" data-target="rename">✎ تعديل اسم العيلة</button>' : ''}${can(my, 'set_role') ? '<button type="button" data-g="manage" data-target="members">♙ إدارة المشرفين</button>' : ''}</div></div>
      </div>
      <div class="sec" id="g-family" data-gid="${d.group.id}"></div>
      <details class="fold" id="g-members" ${window.X5Nav.fold('g-members', false)}>
        <summary><h2>إدارة الأعضاء</h2><span class="note num">${d.members.length}</span></summary><div class="foldbody">
        ${can(my, 'rename') ? `<details class="g-rename" id="g-rename"><summary>اسم مساحة العيلة</summary><form class="g-form" data-gform="rename"><input class="field" name="name" maxlength="40" value="${esc(d.group.name)}" aria-label="اسم العيلة الجديد" required><button class="btn ghost" type="submit">احفظ الاسم</button></form></details>` : ''}
        ${can(my, 'set_role') ? '<p class="muted g-member-hint">من هون فيك ترقي عضو لمشرف أو ترجّعه عضو. تغيير الدور يحتاج كلمة تأكيد العمليات.</p>' : ''}
        <div class="list">${d.members.map(memberRow).join('')}</div>
      </div></details>
      ${inv}
      ${log}
      <div class="card" style="display:flex;flex-direction:column;gap:8px">
        ${my === 'owner'
          ? `<span class="muted">إنت المسؤول. إدارة المساحة من صلاحياتك.</span>${armBtn('delete', 'احذف مساحة العيلة', 'متأكد؟ رح تنحذف لكل الأفراد', true)}`
          : ''}
      </div>
      <p class="muted" style="color:var(--warn)">${esc(msg)}</p>`;
    window.dispatchEvent(new CustomEvent('x5-family-detail', { detail: { id: d.group.id, name: d.group.name, role: my } }));
    setAction(can(my, 'invite') ? 'أضف فرد للعيلة' : null, () => {
      const x = view.querySelector('#g-invites');
      if (x) { x.open = true; x.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    });
  }
  const ACTION = { create: 'أنشأ مساحة العيلة', join: 'انضم للعيلة', leave: 'غادر العيلة', remove: 'أزال فرداً', set_role: 'غيّر صلاحية فرد', transfer: 'سلّم الإدارة لـ', rename: 'غيّر الاسم لـ', invite_create: 'أنشأ رابط دعوة', invite_revoke: 'ألغى رابط دعوة', delete_group: 'حذف مساحة العيلة' };
  const armBtn = (key, label, sure, danger) => `<button class="mini ${danger ? 'weak g-danger' : ''}" data-g="arm" data-key="${esc(key)}">${armed === key ? sure : label}</button>`;

  // ---------- actions ----------
  async function act(fn) { msg = ''; const r = await fn(); if (r && !r.ok) msg = r.data.message || 'ما زبط.'; render(); return r; }

  view.addEventListener('click', async e => {
    const b = e.target.closest('[data-g]'); if (!b) return;
    const k = b.dataset.g;
    if (k === 'signin') return A.signIn(joinCode ? 'سجّل دخول لتنضم للعيلة.' : null, () => { groups = null; joinInfo = null; render(); });
    if (k === 'recheck') { b.disabled = true; await A.refresh(); return render(); }
    if (k === 'clearjoin') { try { localStorage.removeItem('x5-pending-join'); } catch {} joinCode = null; joinInfo = null; try { history.replaceState(null, '', location.pathname + '#groups'); } catch {} groups = null; return render(); }
    if (k === 'gojoined') { try { localStorage.removeItem('x5-pending-join'); } catch {} current = joinInfo.group.id; detail = null; joinCode = null; joinInfo = null; try { history.replaceState(null, '', location.pathname + '#groups'); } catch {} return render(); }
    if (k === 'join') {
      b.disabled = true;
      const r = await A.api('POST', `invites/${joinCode}/join`);
      if (!r.ok) { msg = r.data.message || 'ما زبط.'; b.disabled = false; return render(); }
      try { localStorage.removeItem('x5-pending-join'); } catch {}
      current = r.data.id; detail = null; groups = null; joinCode = null; joinInfo = null;
      try { history.replaceState(null, '', location.pathname + '#groups'); } catch {}
      return render();
    }
    if (k === 'open') { current = b.dataset.id; detail = null; auditLog = null; msg = ''; return render(); }
    if (k === 'back') { setAction(null); current = null; detail = null; groups = null; msg = ''; return render(); }
    if (k === 'audit') {
      if (auditLog === null) { const r = await A.api('GET', `groups/${current}/audit`); auditLog = r.ok ? r.data.entries : []; renderDetail(); view.querySelector('details.g-audit').open = true; }
      return;
    }
    if (k === 'copy') {
      const url = inviteUrl(b.dataset.code);
      try { await navigator.clipboard.writeText(url); b.textContent = 'انتسخ ✓'; } catch { prompt('انسخ الرابط', url); }
      return;
    }
    if (k === 'manage') {
      const members = view.querySelector('#g-members'); if (!members) return;
      members.open = true;
      const target = b.dataset.target === 'rename' ? view.querySelector('#g-rename') : members;
      if (target?.matches('details')) target.open = true;
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (b.dataset.target === 'rename') target?.querySelector('[name=name]')?.focus({ preventScroll: true });
      return;
    }
    if (k === 'role') {
      const password = await askActionPassword(); if (!password) return;
      return act(async () => { const r = await A.api('POST', `groups/${current}/members/${b.dataset.uid}/role`, { role: b.dataset.role, confirmation_password: password }); if (r.ok) await loadDetail(current); return r; });
    }
    if (k === 'arm') {
      const key = b.dataset.key;
      if (armed !== key) { armed = key; renderDetail(); setTimeout(() => { if (armed === key) { armed = ''; if (current) renderDetail(); } }, 4000); return; }
      armed = '';
      const [what, id] = key.split(':');
      if (what === 'remove' || what === 'transfer' || what === 'delete') {
        const password = await askActionPassword(); if (!password) return;
        if (what === 'remove') return act(async () => { const r = await A.api('DELETE', `groups/${current}/members/${id}`, { confirmation_password: password }); if (r.ok) await loadDetail(current); return r; });
        if (what === 'transfer') return act(async () => { const r = await A.api('POST', `groups/${current}/transfer`, { user_id: id, confirmation_password: password }); if (r.ok) await loadDetail(current); return r; });
        return act(async () => { const r = await A.api('DELETE', `groups/${current}`, { confirmation_password: password }); if (r.ok) { current = null; detail = null; groups = null; } return r; });
      }
      if (what === 'revoke') return act(async () => { const r = await A.api('DELETE', `invites/${id}`); if (r.ok) await loadDetail(current); return r; });
      if (what === 'leave') return act(async () => { const r = await A.api('DELETE', `groups/${current}/members/${detail.me}`); if (r.ok) { current = null; detail = null; groups = null; } return r; });
    }
  });

  view.addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, k = f.dataset.gform, v = Object.fromEntries(new FormData(f));
    const sub = f.querySelector('[type=submit]'); if (sub) sub.disabled = true;
    if (k === 'create') {
      const password = await askActionPassword(); if (!password) { if (sub) sub.disabled = false; return; }
      await act(async () => { const r = await A.api('POST', 'groups', { name: v.name, confirmation_password: password }); if (r.ok) { current = r.data.id; detail = null; groups = null; } return r; });
    }
    if (k === 'rename') await act(async () => { const r = await A.api('PATCH', `groups/${current}`, { name: v.name }); if (r.ok) await loadDetail(current); return r; });
    if (k === 'invite') await act(async () => { const r = await A.api('POST', `groups/${current}/invites`, { days: Number(v.days), label: v.label || '' }); if (r.ok) await loadDetail(current); return r; });
  });

  // keep the member list fresh while the group is open
  setInterval(async () => {
    if (view.hidden || !current || !detail || document.visibilityState !== 'visible' || armed || view.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    await loadDetail(current); if (current && !armed) renderDetail();
  }, 20000);

  let lastEmail = A.me.email, lastApproved = A.me.approved;
  window.addEventListener('x5-account', () => { if (A.me.email === lastEmail && A.me.approved === lastApproved) return; lastEmail = A.me.email; lastApproved = A.me.approved; groups = null; current = null; detail = null; joinInfo = null; if (!view.hidden) render(); });

  // another script (the "next لمّة" card) can ask for one group
  window.X5Groups = { open(id) { current = id; detail = null; auditLog = null; msg = ''; } };

  if (joinCode || location.hash === '#groups') openTab();
})();
