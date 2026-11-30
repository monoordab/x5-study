/* X5 Study — account + sync layer for the installable app.
 *
 * The app keeps its whole state in localStorage['x5-study'] and works fully offline.
 * This file adds an optional account: when signed in, every save is pushed to /api/progress,
 * and newer copies from other devices are pulled on start, on focus and when back online.
 * Conflicts (both sides changed) are shown to the user to decide.
 */
(function () {
  const KEY = 'x5-study';
  const META = 'x5-sync';
  const PUSH_DELAY = 2000;

  // ---------- local meta ----------
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  let meta = read(META, { email: '', base: 0, dirty: false });
  const nativeSet = Storage.prototype.setItem;
  const saveMeta = () => { try { nativeSet.call(localStorage, META, JSON.stringify(meta)); } catch {} };
  let applying = false, pushTimer = null, busy = false, state = 'idle', conflict = null;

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

  // ---------- push / pull ----------
  function schedulePush() { clearTimeout(pushTimer); pushTimer = setTimeout(push, PUSH_DELAY); setState('pending'); }

  async function push(force = false) {
    if (!meta.email || busy) return;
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
    if (!meta.email) return;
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

  function signedOut() { meta = { email: '', base: 0, dirty: meta.dirty }; saveMeta(); setState('idle'); render(); }

  // after sign-in / sign-up: decide which copy wins
  async function firstSync(isNew) {
    const local = localData();
    const r = await api('GET', 'progress');
    const remote = r.ok ? r.data : { data: null, updated_at: 0 };
    if (isNew || !remote.data) { meta.base = remote.updated_at || 0; saveMeta(); if (local) await push(true); else setState('synced'); return closeDialog(); }
    if (!hasProgress(local)) return applyRemote(remote.data, remote.updated_at);
    conflict = remote; setState('conflict'); openDialog('choose');
  }

  // ---------- UI ----------
  const css = `
  .x5acct{border:0;background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--ink);border-radius:999px;padding:6px 12px;display:flex;align-items:center;gap:7px;font-size:.84rem;font-weight:500;white-space:nowrap}
  .x5acct i{width:8px;height:8px;border-radius:50%;background:var(--faint);display:inline-block}
  .x5acct[data-s="synced"] i{background:var(--ok)} .x5acct[data-s="saving"] i,.x5acct[data-s="pending"] i{background:var(--accent)}
  .x5acct[data-s="conflict"] i,.x5acct[data-s="error"] i{background:var(--warn)}
  .x5dlg{border:0;border-radius:16px;padding:0;width:min(420px,calc(100vw - 32px));background:var(--surface);color:var(--ink);box-shadow:0 20px 60px rgb(0 0 0/.25)}
  .x5dlg::backdrop{background:rgb(10 12 20/.45)}
  .x5dlg form,.x5dlg .pane{display:flex;flex-direction:column;gap:12px;padding:22px}
  .x5dlg h2{font-size:1.15rem;margin:0}
  .x5dlg label{display:flex;flex-direction:column;gap:5px;font-size:.82rem;color:var(--muted)}
  .x5dlg .err{color:var(--warn);font-size:.85rem;min-height:1.2em}
  .x5dlg .row2{display:flex;gap:8px;flex-wrap:wrap;justify-content:space-between;align-items:center}
  .x5dlg .lnk{border:0;background:none;color:var(--accent);padding:0;font-size:.85rem}
  .x5dlg .muted{color:var(--muted);font-size:.85rem;line-height:1.7}
  .x5bar{position:fixed;inset:auto 0 0 0;z-index:20;background:var(--ink);color:var(--bg);padding:12px max(16px,env(safe-area-inset-left,0px)) calc(12px + env(safe-area-inset-bottom,0px));display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:center;font-size:.9rem}
  .x5bar button{border:0;border-radius:8px;padding:6px 12px;font-weight:600}
  `;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  const btn = document.createElement('button');
  btn.className = 'x5acct'; btn.type = 'button';
  btn.addEventListener('click', () => openDialog(meta.email ? 'account' : 'login'));
  (document.querySelector('header') || document.body).appendChild(btn);

  const dlg = document.createElement('dialog'); dlg.className = 'x5dlg'; document.body.appendChild(dlg);
  const bar = document.createElement('div'); bar.className = 'x5bar'; bar.hidden = true; document.body.appendChild(bar);

  const LABEL = { idle: 'سجّل دخول', pending: 'بانتظار الرفع', saving: 'عم يرفع…', synced: 'متزامن', offline: 'بدون انترنت', error: 'ما زبط الرفع', conflict: 'في نسختين' };
  function setState(s) { state = s; render(); }
  function render() {
    btn.dataset.s = meta.email ? state : 'idle';
    btn.innerHTML = `<i></i>${meta.email ? LABEL[state] || 'حسابي' : 'سجّل دخول'}`;
    btn.title = meta.email || 'سجّل دخول لتتزامن بياناتك بين أجهزتك';
    bar.hidden = state !== 'conflict' || dlg.open;
    if (!bar.hidden) bar.innerHTML = `<span>تقدمك على هالجهاز مختلف عن اللي بحسابك.</span><button data-x="remote" style="background:var(--accent);color:var(--on-accent)">خذ نسخة الحساب</button><button data-x="local" style="background:var(--surface);color:var(--ink)">ارفع نسخة هالجهاز</button>`;
  }
  bar.addEventListener('click', e => resolveConflict(e.target.dataset.x));
  function resolveConflict(which) {
    if (!conflict) return;
    if (which === 'remote') applyRemote(conflict.data, conflict.updated_at);
    if (which === 'local') { meta.base = conflict.updated_at; conflict = null; push(true); closeDialog(); }
  }

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function closeDialog() { if (dlg.open) dlg.close(); render(); }

  function openDialog(view) {
    const close = `<button type="button" class="lnk" data-close>إغلاق</button>`;
    if (view === 'login' || view === 'signup') {
      const isUp = view === 'signup';
      dlg.innerHTML = `<form data-form="${view}" novalidate>
        <h2>${isUp ? 'حساب جديد' : 'تسجيل الدخول'}</h2>
        <p class="muted">${isUp ? 'تقدمك الموجود على هالجهاز رح ينرفع لحسابك.' : 'سجّل دخول لتتزامن بياناتك بين الكمبيوتر والموبايل. التطبيق بيشتغل بدون حساب كمان.'}</p>
        <label>الإيميل<input class="field" name="email" type="email" autocomplete="email" required dir="ltr"></label>
        <label>كلمة المرور${isUp ? ' (8 أحرف على الأقل)' : ''}<input class="field" name="password" type="password" autocomplete="${isUp ? 'new-password' : 'current-password'}" minlength="8" required dir="ltr"></label>
        <span class="err" data-err></span>
        <button class="btn" type="submit">${isUp ? 'اعمل الحساب' : 'دخول'}</button>
        <div class="row2"><button type="button" class="lnk" data-xgo="${isUp ? 'login' : 'signup'}">${isUp ? 'عندي حساب' : 'ما عندي حساب'}</button>${close}</div>
      </form>`;
    } else if (view === 'account') {
      dlg.innerHTML = `<div class="pane">
        <h2>حسابي</h2>
        <p class="muted" dir="ltr" style="text-align:right">${esc(meta.email)}</p>
        <p class="muted">الحالة: ${LABEL[state] || '—'}</p>
        <div class="row2"><button class="btn ghost" type="button" data-act="sync">زامن هلق</button><button class="btn ghost" type="button" data-xgo="password">غيّر كلمة المرور</button></div>
        <div class="row2"><button type="button" class="lnk" data-act="logout" style="color:var(--warn)">تسجيل خروج</button>${close}</div>
        <p class="muted">لما تسجّل خروج، تقدمك بيضل على هالجهاز وبحسابك.</p>
      </div>`;
    } else if (view === 'password') {
      dlg.innerHTML = `<form data-form="password" novalidate>
        <h2>غيّر كلمة المرور</h2>
        <label>كلمة المرور الحالية<input class="field" name="current" type="password" autocomplete="current-password" required dir="ltr"></label>
        <label>الجديدة (8 أحرف على الأقل)<input class="field" name="next" type="password" autocomplete="new-password" minlength="8" required dir="ltr"></label>
        <span class="err" data-err></span>
        <button class="btn" type="submit">احفظ</button>
        <p class="muted">بعد التغيير، باقي أجهزتك بتطلع من الحساب.</p>
        <div class="row2"><span></span>${close}</div>
      </form>`;
    } else if (view === 'choose') {
      dlg.innerHTML = `<div class="pane">
        <h2>عندك تقدم بمكانين</h2>
        <p class="muted">بحسابك في تقدم محفوظ، وعلى هالجهاز في تقدم تاني. أي واحد بدك تعتمد؟ التاني رح ينمسح.</p>
        <button class="btn" type="button" data-pick="remote">اعتمد اللي بحسابي</button>
        <button class="btn ghost" type="button" data-pick="local">اعتمد اللي على هالجهاز</button>
      </div>`;
    }
    if (!dlg.open) dlg.showModal();
    const f = dlg.querySelector('input'); if (f) f.focus();
    bar.hidden = true;
  }

  dlg.addEventListener('click', async e => {
    const t = e.target.closest('button'); if (!t) return;
    if ('close' in t.dataset) return closeDialog();
    if (t.dataset.xgo) return openDialog(t.dataset.xgo);
    if (t.dataset.pick) return resolveConflict(t.dataset.pick);
    if (t.dataset.act === 'sync') { await pull(); if (meta.dirty) await push(); return openDialog('account'); }
    if (t.dataset.act === 'logout') {
      t.disabled = true;
      if (meta.dirty) await push();
      try { await api('POST', 'logout'); } catch {}
      signedOut(); closeDialog();
    }
  });

  dlg.addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.target, kind = form.dataset.form, err = form.querySelector('[data-err]'), sub = form.querySelector('[type=submit]');
    const v = Object.fromEntries(new FormData(form));
    if (kind !== 'password' && !/^\S+@\S+\.\S+$/.test(v.email || '')) return (err.textContent = 'اكتب إيميل صحيح.');
    if ((kind === 'signup' && (v.password || '').length < 8) || (kind === 'password' && (v.next || '').length < 8))
      return (err.textContent = 'كلمة المرور لازم تكون 8 أحرف على الأقل.');
    if (!navigator.onLine) return (err.textContent = 'لازم تكون متصل بالانترنت.');
    sub.disabled = true; err.textContent = '';
    try {
      const r = kind === 'password' ? await api('POST', 'password', v) : await api('POST', kind, { email: v.email, password: v.password });
      if (!r.ok) { err.textContent = r.data.message || 'ما زبط، جرّب كمان مرة.'; return; }
      if (kind === 'password') { err.style.color = 'var(--ok)'; err.textContent = 'تغيّرت كلمة المرور.'; form.reset(); return; }
      meta.email = r.data.email; meta.base = 0; saveMeta(); setState('saving');
      await firstSync(kind === 'signup');
    } catch { err.textContent = 'ما في اتصال بالسيرفر.'; }
    finally { sub.disabled = false; }
  });
  dlg.addEventListener('close', render);

  // ---------- lifecycle ----------
  window.addEventListener('online', () => { pull(); });
  window.addEventListener('offline', () => setState('offline'));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pull(); else if (meta.dirty && meta.email) push(); });

  render();
  if (meta.email) pull();
})();
