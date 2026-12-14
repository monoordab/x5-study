/* X5 Plan — account + sync layer for the installable app.
 *
 * The app keeps its whole state in localStorage['x5-study'] and works fully offline.
 * This file adds an optional account: when signed in, every save is pushed to /api/progress,
 * and newer copies from other devices are pulled on start, on focus and when back online.
 * Conflicts (both sides changed) are shown to the user to decide.
 * It also keeps the profile (name, colour) and which plan this account uses ('x5' = the owner's own program).
 * Other scripts (groups.js) use window.X5Account and the 'x5-account' event.
 */
(function () {
  const KEY = 'x5-study';
  const META = 'x5-sync';
  const PLAN_KEY = 'x5-plan';
  const PUSH_DELAY = 2000;
  const COLORS = ['#FF6B4A', '#4FD1A5', '#8C96FF', '#FFC857', '#FF8FAB', '#5CC8FF', '#B98CFF', '#EEF0FF'];

  // ---------- local meta ----------
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  let meta = read(META, { email: '', base: 0, dirty: false });
  const nativeSet = Storage.prototype.setItem;
  const saveMeta = () => { try { nativeSet.call(localStorage, META, JSON.stringify(meta)); } catch {} announce(); };
  let applying = false, pushTimer = null, busy = false, state = 'idle', conflict = null, authRequired = true;

  function announce() { window.dispatchEvent(new CustomEvent('x5-account', { detail: { ...meta } })); }

  // every time the app saves, remember there is something to upload
  Storage.prototype.setItem = function (k, v) {
    nativeSet.call(this, k, v);
    if (this === localStorage && k === KEY && !applying) {
      meta.dirty = true; saveMeta();
      if (meta.email) schedulePush();
    }
  };

  // ---------- API ----------
  async function api(method, path, body) {
    const res = await fetch('/api/' + path, {
      method, credentials: 'same-origin',
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null; try { data = await res.json(); } catch {}
    return { status: res.status, ok: res.ok, data: data || {} };
  }
  const localData = () => read(KEY, null);
  const hasProgress = d => !!d && (Object.keys(d.daily || {}).length || Object.keys(d.counts || {}).length ||
    Object.keys(d.qlog || {}).length || (d.books || []).length || (d.cards || []).length || (d.todos || []).length);

  function applyRemote(data, updatedAt) {
    applying = true;
    try { nativeSet.call(localStorage, KEY, JSON.stringify(data)); } finally { applying = false; }
    meta.base = updatedAt; meta.dirty = false; saveMeta();
    location.reload();
  }

  // the server decides the plan; switching it needs a reload so the page rebuilds its lists
  function setPlan(plan) {
    let cur = null; try { cur = localStorage.getItem(PLAN_KEY); } catch {}
    if (plan && plan !== cur) { try { nativeSet.call(localStorage, PLAN_KEY, plan); } catch {} return true; }
    return false;
  }

  async function refreshMe() {
    try {
      const r = await api('GET', 'me');
      if (r.status === 401) { signedOut(); return false; }
      if (!r.ok) return false;
      const wasWaiting = meta.approved === false;
      Object.assign(meta, { id: r.data.id, email: r.data.email, username: r.data.username || null, name: r.data.name, color: r.data.color, role: r.data.role, approved: !!r.data.approved });
      authRequired = false;
      document.body.classList.remove('auth-locked');
      if (!meta.approved) setState('waiting');
      else if (wasWaiting) setState('synced');
      saveMeta();
      if (setPlan(r.data.plan)) { location.reload(); return 'reload'; }
      return true;
    } catch { return false; }
  }

  // ---------- push / pull ----------
  function schedulePush() { clearTimeout(pushTimer); pushTimer = setTimeout(push, PUSH_DELAY); setState('pending'); }

  async function push(force = false) {
    if (!meta.email || busy || meta.approved === false) return;
    if (!navigator.onLine) return setState('offline');
    const data = localData(); if (!data) return;
    busy = true; setState('saving');
    try {
      const r = await api('PUT', 'progress', { data, base: meta.base, force });
      if (r.ok) { meta.base = r.data.updated_at; meta.dirty = false; saveMeta(); setState('synced'); }
      else if (r.status === 409) { conflict = r.data; setState('conflict'); }
      else if (r.status === 401) { signedOut(); }
      else setState('error');
    } catch { setState('offline'); }
    finally { busy = false; }
  }

  async function pull() {
    if (!meta.email || meta.approved === false) return;
    if (!navigator.onLine) return setState('offline');
    try {
      const r = await api('GET', 'progress');
      if (r.status === 401) return signedOut();
      if (!r.ok) return setState('error');
      const { data, updated_at } = r.data;
      if (!data) { if (localData()) push(true); return setState('synced'); }
      if (updated_at > meta.base) {
        if (!meta.dirty) return applyRemote(data, updated_at);
        conflict = { data, updated_at }; return setState('conflict');
      }
      if (meta.dirty) push(); else setState('synced');
    } catch { setState('offline'); }
  }

  // the local copy stays on the device for offline use, tagged with whose it is
  function signedOut() {
    authRequired = true;
    document.body.classList.remove('x5-auth-check');
    document.body.classList.add('auth-locked');
    meta = { email: '', base: 0, dirty: meta.dirty, owner: meta.owner || meta.id || '' };
    saveMeta(); setState('idle'); render();
    if (!dlg.querySelector('[data-form="login"]')) openDialog('login', 'سجّل دخول لتكمل على برنامج العيلة.');
  }

  // after sign-in / sign-up: decide which copy wins
  async function firstSync(isNew) {
    // progress left on this device by a different account is never uploaded to this one.
    // Checked before anything else, because refreshMe() may reload the page to switch plans.
    if (meta.owner && meta.owner !== meta.id) {
      try { localStorage.removeItem(KEY); } catch {}
      meta.dirty = false;
    }
    meta.owner = meta.id; saveMeta();
    if ((await refreshMe()) === 'reload') return;
    if (!meta.approved) return openDialog('waiting');
    const local = localData();
    const r = await api('GET', 'progress');
    const remote = r.ok ? r.data : { data: null, updated_at: 0 };
    if (isNew || !remote.data) { meta.base = remote.updated_at || 0; saveMeta(); if (local) await push(true); else setState('synced'); return closeDialog(); }
    if (!hasProgress(local)) return applyRemote(remote.data, remote.updated_at);
    conflict = remote; setState('conflict'); openDialog('choose');
  }

  // ---------- UI ----------
  const css = `
  .x5acct{border:0;background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--ink);border-radius:999px;padding:5px 12px 5px 6px;display:flex;align-items:center;gap:8px;font-size:.84rem;font-weight:500;white-space:nowrap}
  .x5acct .av{width:24px;height:24px;border-radius:50%;display:grid;place-items:center;font-size:.75rem;font-weight:700;color:#010309}
  .x5acct i{width:7px;height:7px;border-radius:50%;background:var(--faint);display:inline-block}
  .x5acct[data-s="synced"] i{background:var(--done)} .x5acct[data-s="saving"] i,.x5acct[data-s="pending"] i{background:var(--accent)}
  .x5acct[data-s="conflict"] i,.x5acct[data-s="error"] i,.x5acct[data-s="waiting"] i{background:var(--warn)}
  .x5dlg{border:0;border-radius:18px;padding:0;width:min(440px,calc(100vw - 32px));max-height:calc(100dvh - 40px);overflow:auto;background:var(--surface);color:var(--ink);box-shadow:0 0 0 1px var(--line),0 24px 60px rgb(0 0 0/.45)}
  .x5dlg::backdrop{background:rgb(5 7 20/.6)}
  .x5dlg.auth-gate::backdrop{background:var(--bg)}
  .x5dlg form,.x5dlg .pane{display:flex;flex-direction:column;gap:12px;padding:22px}
  .x5dlg h2{font-size:1.15rem;margin:0}
  .x5dlg h3{font-size:.95rem;margin:6px 0 0}
  .x5dlg label{display:flex;flex-direction:column;gap:5px;font-size:.82rem;color:var(--muted)}
  .x5dlg .err{color:var(--warn);font-size:.85rem;min-height:1.2em}
  .x5dlg .row2{display:flex;gap:8px;flex-wrap:wrap;justify-content:space-between;align-items:center}
  .x5dlg .lnk{border:0;background:none;color:var(--accent-ink);padding:0;font-size:.85rem}
  body.auth-locked{background:var(--bg)} body.auth-locked::before{content:'';position:fixed;inset:0;z-index:2147483647;background:var(--bg)}
  .x5dlg .muted{color:var(--muted);font-size:.85rem;line-height:1.7}
  .x5dlg hr{border:0;border-top:1px solid var(--line);margin:4px 0}
  .x5sw{display:flex;gap:8px;flex-wrap:wrap}
  .x5sw label{flex-direction:row}
  .x5sw input{position:absolute;opacity:0;pointer-events:none}
  .x5sw span{width:30px;height:30px;border-radius:50%;display:block;box-shadow:0 0 0 2px var(--surface),0 0 0 3px transparent;cursor:pointer}
  .x5sw input:checked+span{box-shadow:0 0 0 2px var(--surface),0 0 0 4px var(--ink)}
  .x5sw input:focus-visible+span{outline:2px solid var(--accent);outline-offset:4px}
  .x5bar{position:fixed;inset:auto 0 0 0;z-index:20;background:var(--ink);color:var(--bg);padding:12px max(16px,env(safe-area-inset-left,0px)) calc(12px + env(safe-area-inset-bottom,0px));display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:center;font-size:.9rem}
  .x5bar button{border:0;border-radius:8px;padding:6px 12px;font-weight:600}
  /* Account actions and sign-in use the same visual language as the planner. */
  .x5dlg{width:min(490px,calc(100vw - 28px));border-radius:26px;box-shadow:0 24px 80px #0e2d1f42,0 0 0 1px var(--line)}
  .x5dlg::backdrop{background:#07150ec2;backdrop-filter:blur(5px)}
  .x5dlg.auth-gate{width:min(440px,calc(100vw - 28px));overflow:hidden}
  .x5dlg.auth-gate::backdrop{background:radial-gradient(circle at 50% 30%,#dcefe1,var(--bg) 68%)}
  .x5dlg .auth-form{padding:0;gap:0}
  .x5dlg .auth-head{position:relative;overflow:hidden;padding:32px 28px 28px;background:linear-gradient(135deg,#0d3d2c,#176c43 70%,#2c8a58);color:white;text-align:center}
  .x5dlg .auth-head::after{content:'';position:absolute;inset:-65% -30% auto auto;width:70%;aspect-ratio:1;border:1px solid #ffffff24;border-radius:50%;box-shadow:0 0 0 22px #ffffff08,0 0 0 54px #ffffff08;pointer-events:none}
  .x5dlg .auth-mark{width:50px;height:50px;margin:0 auto 15px;display:grid;place-items:center;border-radius:17px;background:#ffffff20;border:1px solid #ffffff55;color:white;font-weight:900;font-size:1.15rem;box-shadow:0 8px 25px #07150e50}
  .x5dlg .auth-head h2{color:white;font-size:1.55rem;line-height:1.3}
  .x5dlg .auth-head p{margin:7px 0 0;color:#d9ecdf;font-size:.88rem}
  .x5dlg .auth-fields{display:flex;flex-direction:column;gap:15px;padding:27px 28px 24px}
  .x5dlg .auth-fields label{font-size:.87rem;font-weight:700;color:var(--ink)}
  .x5dlg .auth-fields .field{min-height:50px;background:var(--raised);border:1px solid var(--line);font-size:1rem}
  .x5dlg .auth-fields .btn{min-height:52px;font-size:1rem;box-shadow:0 12px 24px -13px #0c5132}
  .x5dlg .auth-note{padding:14px 16px;border:1px solid var(--line);border-radius:15px;background:var(--raised);line-height:1.7}
  .x5dlg .auth-note strong{display:block;color:var(--ink);font-size:.85rem}
  .x5dlg .auth-note span{display:block;color:var(--muted);font-size:.78rem}
  .x5dlg .account-form{gap:17px;padding:26px}
  .x5dlg .account-head{display:flex;align-items:center;gap:13px;padding-bottom:14px;border-bottom:1px solid var(--line)}
  .x5dlg .account-avatar{width:49px;height:49px;flex:none;display:grid;place-items:center;border-radius:17px;background:var(--soft);color:var(--accent-ink);font-size:1.3rem;font-weight:800}
  .x5dlg .account-head h2{font-size:1.3rem}.x5dlg .account-head p{margin:3px 0 0;overflow-wrap:anywhere;font-size:.81rem;color:var(--muted)}
  .x5dlg .account-close{margin-inline-start:auto;width:36px;height:36px;flex:none;display:grid;place-items:center;border:1px solid var(--line);border-radius:11px;background:var(--raised);color:var(--ink);font-size:1.25rem}
  .x5dlg .account-form>label,.x5dlg .account-form>.color-field{font-weight:600;color:var(--ink)}
  .x5dlg .account-form .field{min-height:48px}
  .x5dlg .account-form>.btn{min-height:48px}
  .x5dlg .account-section{display:flex;flex-direction:column;gap:10px;padding-top:16px;border-top:1px solid var(--line)}
  .x5dlg .account-section-title{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:.88rem;font-weight:800;color:var(--ink)}
  .x5dlg .sync-badge{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:999px;background:var(--soft);color:var(--accent-ink);font-size:.76rem;font-weight:700}
  .x5dlg .sync-badge::before{content:'';width:7px;height:7px;border-radius:50%;background:currentColor}
  .x5dlg .account-actions{display:grid;grid-template-columns:1fr 1fr;gap:9px}
  .x5dlg .account-action{min-height:52px;display:flex;align-items:center;justify-content:center;gap:9px;padding:9px 12px;border:1px solid var(--line);border-radius:15px;background:linear-gradient(180deg,var(--surface),var(--raised));color:var(--ink);font:inherit;font-size:.88rem;font-weight:700;cursor:pointer;box-shadow:inset 0 1px 0 #ffffff60,0 3px 0 color-mix(in srgb,var(--ink) 12%,var(--line)),0 10px 16px -12px var(--ink);transition:transform .16s,box-shadow .16s,border-color .16s}
  .x5dlg .account-action svg{width:19px;height:19px;flex:none}.x5dlg .account-action:hover{transform:translateY(-2px);border-color:var(--accent);box-shadow:0 8px 20px #173a271c}
  .x5dlg .account-action:active{transform:translateY(2px);box-shadow:inset 0 2px 6px #0000001b,0 1px 0 var(--line)}
  .x5dlg .account-action.sync-action{background:var(--soft);border-color:color-mix(in srgb,var(--accent) 25%,var(--line));color:var(--accent-ink)}
  .x5dlg .account-action.logout-action{background:var(--surface);border-color:color-mix(in srgb,var(--warn) 42%,var(--line));color:var(--warn)}
  .x5dlg .account-action.delete-action{background:var(--surface);color:var(--muted)}
  .x5dlg .account-action:disabled{opacity:.55;cursor:wait;transform:none}
  .x5dlg .account-danger{padding-top:15px;border-top:1px solid var(--line)}
  .x5dlg .account-danger .account-action{width:100%}
  .x5dlg .account-form .x5sw{margin-top:7px;gap:11px}
  .x5dlg .account-form .x5sw span{width:33px;height:33px}
  .x5dlg .account-form .lnk,.x5dlg .auth-form .lnk{align-self:center;min-height:40px;padding:8px 16px;border:1px solid var(--line);border-radius:999px;background:var(--surface);color:var(--accent-ink);font-weight:700}
  .x5dlg .password-entry{display:flex;align-items:center;position:relative}.x5dlg .password-entry .field{padding-inline-end:50px}.x5dlg .password-eye{position:absolute;inset-inline-end:4px;width:42px;height:40px;display:grid;place-items:center;border:1px solid var(--line);border-radius:12px;background:var(--surface);color:var(--accent-ink);box-shadow:0 3px 0 color-mix(in srgb,var(--ink) 13%,transparent)}.x5dlg .password-eye svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8}.x5dlg .password-eye:active{transform:translateY(2px);box-shadow:none}
  .x5dlg .account-sessions{display:grid;gap:7px}.x5dlg .account-session{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:1px solid var(--line);border-radius:13px;background:var(--raised)}.x5dlg .account-session span{display:grid;gap:2px}.x5dlg .account-session small{font-size:.77rem;color:var(--muted)}.x5dlg .account-session button{flex:none;padding:7px 10px;border:1px solid var(--line);border-radius:10px;background:var(--surface);font-size:.78rem;font-weight:700;color:var(--accent-ink);box-shadow:0 3px 0 color-mix(in srgb,var(--ink) 12%,transparent)}.x5dlg .account-session button:active{transform:translateY(2px);box-shadow:none}
  .x5dlg .row2 .lnk{min-height:40px;padding:8px 16px;border:1px solid var(--line);border-radius:999px;background:var(--raised);font-weight:700}
  .x5dlg .btn.danger{background:#a64737;color:white;box-shadow:0 10px 24px -15px #8c2f25}
  @media(max-width:420px){.x5dlg .auth-head{padding:26px 20px 22px}.x5dlg .auth-fields{padding:22px 20px}.x5dlg .account-form{padding:20px}.x5dlg .account-actions{grid-template-columns:1fr}.x5dlg .account-action{min-height:48px}}
  @media(prefers-reduced-motion:reduce){.x5dlg .account-action{transition:none}}
  `;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  const btn = document.createElement('button');
  btn.className = 'x5acct'; btn.type = 'button';
  btn.addEventListener('click', () => openDialog(meta.email ? 'account' : 'login'));
  (document.querySelector('header') || document.body).appendChild(btn);
  const tile = document.querySelector('#moreAccount');
  if (tile) { tile.hidden = false; tile.addEventListener('click', () => btn.click()); }

  const dlg = document.createElement('dialog'); dlg.className = 'x5dlg'; document.body.appendChild(dlg);
  dlg.addEventListener('cancel', e => { if (authRequired) e.preventDefault(); });
  const bar = document.createElement('div'); bar.className = 'x5bar'; bar.hidden = true; document.body.appendChild(bar);

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const initial = n => esc((String(n || '?').trim()[0] || '?').toUpperCase());
  const actionIcon = name => {
    const paths = {
      sync: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.5 9A7 7 0 0 1 18 7l2 5M4 12l2 5a7 7 0 0 0 12.5-2"/>',
      key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9 2 2-2 2 1 1-3 3-1-1-2 2"/>',
      logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
      trash: '<path d="M4 7h16M10 7V4h4v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
    };
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
  };
  const swatches = (sel, name = 'color') => `<div class="x5sw" role="radiogroup" aria-label="لونك">${COLORS.map((c, i) =>
    `<label><input type="radio" name="${name}" value="${c}" ${c === sel || (!sel && i === 0) ? 'checked' : ''} aria-label="لون ${i + 1}"><span style="background:${c}"></span></label>`).join('')}</div>`;

  const LABEL = { waiting: 'بانتظار الموافقة', idle: 'سجّل دخول', pending: 'بانتظار الرفع', saving: 'عم يرفع…', synced: 'متزامن', offline: 'بدون انترنت', error: 'ما زبط الرفع', conflict: 'في نسختين' };
  function setState(s) { state = s; render(); }
  function render() {
    btn.dataset.s = meta.email ? state : 'idle';
    btn.innerHTML = meta.email
      ? `<span class="av" style="background:${esc(meta.color || '#8C96FF')}">${initial(meta.name)}</span><i></i>${LABEL[state] || 'حسابي'}`
      : `<i></i>سجّل دخول`;
    btn.title = meta.email ? (meta.name || meta.email) : 'سجّل دخول لتتزامن بياناتك وتدخل مجموعاتك';
    bar.hidden = state !== 'conflict' || dlg.open;
    if (!bar.hidden) bar.innerHTML = `<span>تقدمك على هالجهاز مختلف عن اللي بحسابك.</span><button data-x="remote" style="background:var(--accent);color:var(--on-accent)">خذ نسخة الحساب</button><button data-x="local" style="background:var(--surface);color:var(--ink)">ارفع نسخة هالجهاز</button>`;
  }
  bar.addEventListener('click', e => resolveConflict(e.target.dataset.x));
  function resolveConflict(which) {
    if (!conflict) return;
    if (which === 'remote') applyRemote(conflict.data, conflict.updated_at);
    if (which === 'local') { meta.base = conflict.updated_at; conflict = null; push(true); closeDialog(); }
  }

  let afterLogin = null; // set by groups.js (e.g. join an invite once signed in)
  const eyeIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const passwordEntry=(name,autocomplete,required=true)=>`<span class="password-entry"><input class="field" name="${name}" type="password" autocomplete="${autocomplete}" ${required?'required':''} dir="ltr"><button type="button" class="password-eye" data-eye aria-label="أظهر كلمة المرور" aria-pressed="false">${eyeIcon}</button></span>`;
  const deviceName=ua=>{const system=/Android/i.test(ua)?'أندرويد':/iPhone|iPad/i.test(ua)?'آيفون / آيباد':/Windows/i.test(ua)?'ويندوز':/Macintosh/i.test(ua)?'ماك':/Linux/i.test(ua)?'لينكس':'جهاز سابق';const browser=/Edg\//i.test(ua)?'Edge':/Firefox\//i.test(ua)?'Firefox':/Chrome\//i.test(ua)?'Chrome':/Safari\//i.test(ua)?'Safari':'';return browser?`${system} · ${browser}`:system};
  async function loadMySessions(){
    const box=dlg.querySelector('#mySessions');if(!box)return;
    try {const r=await api('GET','me/sessions');if(!box.isConnected)return;
      if(!r.ok){box.textContent=r.data.message||'ما قدرنا نعرض الجلسات.';return}
      const sessions=r.data.sessions||[];
      box.innerHTML=sessions.length?sessions.map(s=>`<div class="account-session"><span><b>${esc(deviceName(s.user_agent))}${s.current?' · هاد الجهاز':''}</b><small>آخر استخدام: ${new Date(s.last_seen_at||s.created_at).toLocaleString('ar-SY-u-nu-latn')}</small></span>${s.current?'':`<button type="button" data-revoke-session="${esc(s.id)}">أنهِ الجلسة</button>`}</div>`).join(''):'<p class="muted">ما في جلسات مفتوحة.</p>';
    }catch{if(box.isConnected)box.textContent='ما قدرنا نعرض الجلسات.'}
  }
  function closeDialog() { if (authRequired) return; if (dlg.open) dlg.close(); render(); }

  function openDialog(view, note) {
    const close = authRequired ? '' : `<button type="button" class="lnk" data-close>إغلاق</button>`;
    const noteHtml = note ? `<p class="muted" style="color:var(--ink)">${esc(note)}</p>` : '';
    if (view === 'login') {
      dlg.innerHTML = `<form class="auth-form" data-form="login" novalidate>
        <div class="auth-head"><span class="auth-mark" aria-hidden="true">X5</span><h2>أهلاً برجعتك</h2><p>سجّل دخولك وكمّل برنامجك مع العيلة</p></div>
        <div class="auth-fields">${noteHtml}
        <label>اسم المستخدم أو الإيميل<input class="field" name="identifier" type="text" autocomplete="username" required dir="ltr"></label>
        <label>كلمة المرور${passwordEntry('password','current-password')}</label>
        <span class="err" data-err></span>
        <button class="btn" type="submit">دخول إلى X5 <span aria-hidden="true">←</span></button>
        <div class="auth-note"><strong>حساب جديد؟</strong><span>مشرف العيلة بينشئ حسابك وبيعطيك كلمة المرور. تقدمك اليومي المفصل ما بيظهر له إلا إذا شاركته من ملفك الدراسي.</span></div>
        ${close}
        </div>
      </form>`;
    } else if (view === 'account') {
      dlg.innerHTML = `<form class="account-form" data-form="profile" novalidate>
        <div class="account-head"><span class="account-avatar" aria-hidden="true">${initial(meta.name)}</span><div><h2>حسابي</h2><p dir="ltr">${esc(meta.username || meta.email)}</p></div>${authRequired ? '' : '<button type="button" class="account-close" data-close aria-label="إغلاق">×</button>'}</div>
        <label>اسمك<input class="field" name="name" maxlength="40" value="${esc(meta.name)}" required></label>
        <div class="color-field"><span>لونك</span>${swatches(meta.color)}</div>
        <span class="err" data-err></span>
        <button class="btn" type="submit">احفظ</button>
        <div class="account-section"><div class="account-section-title"><span>حسابك وأجهزتك</span><span class="sync-badge">${LABEL[state] || '—'}</span></div>
          <div class="account-actions"><button class="account-action sync-action" type="button" data-act="sync">${actionIcon('sync')}<span>زامن هلق</span></button><button class="account-action" type="button" data-xgo="password">${actionIcon('key')}<span>غيّر كلمة المرور</span></button></div>
          <button class="account-action logout-action" type="button" data-act="logout">${actionIcon('logout')}<span>تسجيل خروج</span></button>
        </div>
        <div class="account-section"><div class="account-section-title">الجلسات النشطة</div><div class="account-sessions" id="mySessions"><p class="muted">عم نحمّل الجلسات…</p></div></div>
      </form>`;
    } else if (view === 'password') {
      dlg.innerHTML = `<form data-form="password" novalidate>
        <h2>غيّر كلمة المرور</h2>
        <label>كلمة المرور الحالية${passwordEntry('current','current-password')}</label>
        <label>الجديدة (8 أحرف على الأقل)${passwordEntry('next','new-password')}</label>
        <span class="err" data-err></span>
        <button class="btn" type="submit">احفظ</button>
        <p class="muted">بعد التغيير، باقي أجهزتك بتطلع من الحساب.</p>
        <div class="row2"><button type="button" class="lnk" data-xgo="account">رجوع</button>${close}</div>
      </form>`;
    } else if (view === 'waiting') {
      dlg.innerHTML = `<div class="pane">
        <h2>انعمل حسابك ✓</h2>
        <p class="muted">حسابك بانتظار موافقة صاحب التطبيق. لما يوافق، بتقدر تدخل مجموعاتك وتتزامن بياناتك.</p>
        <p class="muted">لحد هداك الوقت، التطبيق بيشتغل عادي على هالجهاز، وكل شي بتعمله بينحفظ وبينرفع لحالو بعد الموافقة.</p>
        <button class="btn" type="button" data-close>تمام</button>
      </div>`;
    } else if (view === 'choose') {
      dlg.innerHTML = `<div class="pane">
        <h2>عندك تقدم بمكانين</h2>
        <p class="muted">بحسابك في تقدم محفوظ، وعلى هالجهاز في تقدم تاني. أي واحد بدك تعتمد؟ التاني رح ينمسح.</p>
        <button class="btn" type="button" data-pick="remote">اعتمد اللي بحسابي</button>
        <button class="btn ghost" type="button" data-pick="local">اعتمد اللي على هالجهاز</button>
      </div>`;
    }
    dlg.classList.toggle('auth-gate', authRequired);
    if (!dlg.open) dlg.showModal();
    if(view==='account')loadMySessions();
    const f = dlg.querySelector('input:not([type=radio])'); if (f) f.focus();
    bar.hidden = true;
  }

  dlg.addEventListener('click', async e => {
    const t = e.target.closest('button'); if (!t) return;
    if(t.dataset.eye!==undefined){const input=t.parentElement.querySelector('input');const shown=input.type==='password';input.type=shown?'text':'password';t.setAttribute('aria-pressed',String(shown));t.setAttribute('aria-label',shown?'أخفِ كلمة المرور':'أظهر كلمة المرور');return}
    if(t.dataset.revokeSession){t.disabled=true;const r=await api('DELETE','me/sessions',{id:t.dataset.revokeSession});if(!r.ok){t.disabled=false;t.textContent=r.data.message||'ما زبط';return}loadMySessions();return}
    if ('close' in t.dataset) return closeDialog();
    if (t.dataset.xgo) return openDialog(t.dataset.xgo);
    if (t.dataset.pick) return resolveConflict(t.dataset.pick);
    if (t.dataset.act === 'sync') { await refreshMe(); await pull(); if (meta.dirty) await push(); return openDialog('account'); }
    if (t.dataset.act === 'logout') {
      t.disabled = true;
      if (meta.dirty) await push();
      try { await api('POST', 'logout'); } catch {}
      signedOut(); openDialog('login');
    }
  });

  dlg.addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.target, kind = form.dataset.form, err = form.querySelector('[data-err]'), sub = form.querySelector('[type=submit]');
    const v = Object.fromEntries(new FormData(form));
    if (kind === 'login' && !v.identifier?.trim()) return (err.textContent = 'اكتب اسم المستخدم أو الإيميل.');
    if ((kind === 'profile') && !String(v.name || '').trim()) return (err.textContent = 'اكتب اسمك.');
    if ((kind === 'password' && (v.next || '').length < 8))
      return (err.textContent = 'كلمة المرور لازم تكون 8 أحرف على الأقل.');
    if (!navigator.onLine) return (err.textContent = 'لازم تكون متصل بالانترنت.');
    sub.disabled = true; err.textContent = '';
    try {
      let r;
      if (kind === 'password') r = await api('POST', 'password', v);
      else if (kind === 'profile') r = await api('PATCH', 'me', { name: v.name, color: v.color });
      else r = await api('POST', 'login', { identifier: v.identifier, password: v.password });
      if (!r.ok) { err.textContent = r.data.message || 'ما زبط، جرّب كمان مرة.'; return; }
      if (kind === 'password') { err.style.color = 'var(--done)'; err.textContent = 'تغيّرت كلمة المرور.'; form.reset(); return; }
      if (kind === 'profile') { Object.assign(meta, { name: r.data.name, color: r.data.color }); saveMeta(); render(); err.style.color = 'var(--done)'; err.textContent = 'انحفظ.'; return; }
      meta.email = r.data.email; meta.username = r.data.username || null; meta.id = r.data.id; meta.base = 0; saveMeta(); setState('saving');
      await firstSync(false);
      if (afterLogin) { const fn = afterLogin; afterLogin = null; fn(); }
    } catch { err.textContent = 'ما في اتصال بالسيرفر.'; }
    finally { sub.disabled = false; }
  });
  dlg.addEventListener('close', render);

  // ---------- for other scripts ----------
  window.X5Account = {
    get me() { return { ...meta }; },
    api,
    refresh: refreshMe,
    signIn(note, then) { afterLogin = then || null; openDialog('login', note); },
  };

  // ---------- lifecycle ----------
  window.addEventListener('online', () => { pull(); });
  window.addEventListener('offline', () => setState('offline'));
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible') { if (meta.email && meta.approved === false) await refreshMe(); pull(); }
    else if (meta.dirty && meta.email) push();
  });
  setInterval(async () => {
    if (!meta.email || !navigator.onLine || document.visibilityState !== 'visible') return;
    const r = await api('GET', 'me');
    if (r.status === 401) signedOut();
  }, 2 * 60_000);

  render();
  document.body.classList.add('auth-locked');
  refreshMe().then(ok => {
    if (ok === 'reload') return;
    document.body.classList.remove('x5-auth-check');
    if (ok === true && meta.approved) { closeDialog(); pull(); }
    else if (ok === true) openDialog('waiting');
    else if (ok === false && !dlg.open) openDialog('login');
  }).catch(() => {
    document.body.classList.remove('x5-auth-check');
    if (!dlg.open) openDialog('login');
    const err = dlg.querySelector('[data-err]');
    if (err) err.textContent = 'تحقق من اتصال الإنترنت وحاول الدخول من جديد.';
  });
})();
