/* X5 Plan — share packs. Pick some of your habits / adhkar / books, get a link; whoever opens it (after signing in
 * and being approved) previews it and adds it to their own plan. Adding happens here: the page's saved state
 * (localStorage['x5-study']) is merged, then the page reloads to show it. Never overwrites anything, skips duplicates.
 */
(function () {
  const A = window.X5Account;
  const panel = document.querySelector('[data-subpanel="tools:settings"]');
  if (!A || !panel) return;
  const KEY = 'x5-study', PENDING = 'x5-pending-pack';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DAYS = ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
  const readState = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const url = code => `${location.origin}/?pack=${code}`;
  const habLine = h => h.freq === 'weekly' ? `${h.times} مرات بالأسبوع` : h.freq === 'days' ? (h.days || []).map(d => DAYS[d]).join('، ') : 'كل يوم';
  const adhkarOf = s => ((s.adhkar || {}).list || []);

  // ---------- the link in the address bar ----------
  const code0 = new URLSearchParams(location.search).get('pack');
  if (code0) {
    try { localStorage.setItem(PENDING, code0.replace(/[^A-Za-z0-9]/g, '').slice(0, 32)); history.replaceState(null, '', location.pathname + location.hash); } catch {}
  }

  // ---------- "share mine" card ----------
  const card = document.createElement('div');
  card.className = 'card'; card.id = 'shareCard';
  panel.append(card);
  let mine = null, msg = '', made = null;

  async function loadMine() {
    if (!A.me.email || A.me.approved === false) return render();
    const r = await A.api('GET', 'shares');
    mine = r.ok ? r.data.shares : []; render();
  }

  function render() {
    if (!A.me.email) { card.innerHTML = '<h3>شارك برنامجك</h3><p class="muted">سجّل دخول أول لتشارك عادات أو أذكار أو كتب مع حدا، أو لتاخد برنامج حدا.</p>'; return; }
    if (A.me.approved === false) { card.innerHTML = '<h3>شارك برنامجك</h3><p class="muted">بعد ما يوافق صاحب التطبيق على حسابك.</p>'; return; }
    const s = readState(), H = s.habits || [], Z = adhkarOf(s), B = s.books || [];
    const box = (kind, i, label, sub) => `<label class="opt-chip"><input type="checkbox" data-pick="${kind}" data-i="${i}"><span>${esc(label)}${sub ? ` <small>· ${esc(sub)}</small>` : ''}</span></label>`;
    const groups = [
      H.length ? `<h4>عاداتي</h4><div class="opts">${H.map((h, i) => box('h', i, h.name, habLine(h))).join('')}</div>` : '',
      Z.length ? `<h4>أذكاري</h4><div class="opts">${Z.map((z, i) => box('z', i, String(z.text).slice(0, 50), '×' + z.target)).join('')}</div>` : '',
      B.length ? `<h4>قراءتي</h4><div class="opts">${B.map((b, i) => box('b', i, b.title, b.author)).join('')}</div>` : '',
    ].join('');
    card.innerHTML = `<h3>شارك برنامجك</h3>
      <p class="muted">اختار شو بدك تشارك، وابعت الرابط. اللي بيفتحه بيشوف الاسم والتفاصيل بس، مو تقدّمك.</p>
      ${groups ? `${groups}<div class="g-form"><input class="field" id="shTitle" maxlength="60" placeholder="اسم البرنامج (اختياري)"><button class="mini on" data-sh="make">اعمل رابط</button></div>` : '<p class="muted">ضيف عادة أو كتاب أول، وبترجع تشاركهن.</p>'}
      ${made ? `<p>الرابط جاهز:</p><div class="g-form"><input class="field" id="shLink" readonly dir="ltr" value="${esc(url(made))}"><button class="mini" data-sh="copy">انسخ</button></div>` : ''}
      ${mine && mine.length ? `<h4>روابطي</h4>${mine.map(m => `<div class="row"><span>${esc(m.title)}</span><span><button class="mini" data-sh="copy" data-code="${m.code}">انسخ</button> <button class="mini weak" data-sh="del" data-code="${m.code}">احذف</button></span></div>`).join('')}` : ''}
      <h4>عندك رمز؟</h4>
      <div class="g-form"><input class="field" id="shCode" dir="ltr" placeholder="الصق الرابط أو الرمز"><button class="mini" data-sh="open">افتح</button></div>
      ${msg ? `<p class="muted" role="status">${esc(msg)}</p>` : ''}`;
  }

  card.addEventListener('click', async e => {
    const b = e.target.closest('[data-sh]'); if (!b) return;
    const act = b.dataset.sh;
    if (act === 'make') {
      const s = readState(), pick = k => [...card.querySelectorAll(`[data-pick="${k}"]:checked`)].map(c => Number(c.dataset.i));
      const body = {
        title: ($('#shTitle').value || '').trim(),
        habits: pick('h').map(i => s.habits[i]), adhkar: pick('z').map(i => adhkarOf(s)[i]), books: pick('b').map(i => s.books[i]),
      };
      const r = await A.api('POST', 'shares', body);
      if (r.ok) { made = r.data.code; msg = ''; await loadMine(); } else { msg = r.data.message || 'ما زبطت.'; render(); }
    } else if (act === 'copy') {
      const link = b.dataset.code ? url(b.dataset.code) : $('#shLink').value;
      try { await navigator.clipboard.writeText(link); msg = 'اننسخ الرابط.'; } catch { msg = link; }
      render();
    } else if (act === 'del') {
      await A.api('DELETE', 'shares/' + b.dataset.code); if (made === b.dataset.code) made = null; await loadMine();
    } else if (act === 'open') {
      const v = ($('#shCode').value || '').trim(), m = v.match(/pack=([A-Za-z0-9]+)/) || v.match(/^([A-Za-z0-9]{6,32})$/);
      if (!m) { msg = 'الرمز مو صحيح.'; return render(); }
      msg = ''; openPack(m[1]);
    }
  });

  // ---------- preview + add ----------
  const dlg = document.createElement('dialog');
  dlg.id = 'packDlg'; dlg.className = 'sheet';
  document.body.append(dlg);
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  let pack = null;

  async function openPack(code) {
    if (!A.me.email) {
      dlg.innerHTML = `<div class="card"><h3>برنامج مشارَك</h3><p>في حدا شاركك برنامج. سجّل دخول أو اعمل حساب لتشوفه، ورح يرجع يفتح لحاله.</p>
        <div class="g-form"><button class="btn" data-pk="login">سجّل دخول</button><button class="btn ghost" data-pk="close">لاحقاً</button></div></div>`;
      if (!dlg.open) dlg.showModal(); return;
    }
    if (A.me.approved === false) {
      dlg.innerHTML = '<div class="card"><h3>برنامج مشارَك</h3><p>الرابط محفوظ، ورح يفتح بعد ما يوافق صاحب التطبيق على حسابك.</p><button class="btn ghost" data-pk="close">تمام</button></div>';
      if (!dlg.open) dlg.showModal(); return;
    }
    const r = await A.api('GET', 'shares/' + code);
    if (!r.ok) {
      try { localStorage.removeItem(PENDING); } catch {}
      dlg.innerHTML = `<div class="card"><h3>برنامج مشارَك</h3><p class="muted">${esc(r.data.message || 'ما قدرت أفتح الرابط.')}</p><button class="btn ghost" data-pk="close">تمام</button></div>`;
      if (!dlg.open) dlg.showModal(); return;
    }
    pack = r.data;
    const line = (k, i, t, sub) => `<label class="opt-chip"><input type="checkbox" data-take="${k}" data-i="${i}" checked><span>${esc(t)}${sub ? ` <small>· ${esc(sub)}</small>` : ''}</span></label>`;
    dlg.innerHTML = `<div class="card"><span class="muted">من ${esc(pack.from || 'صديق')}</span><h3>${esc(pack.title)}</h3>
      ${pack.habits.length ? `<h4>عادات</h4><div class="opts">${pack.habits.map((h, i) => line('h', i, h.name, habLine(h))).join('')}</div>` : ''}
      ${pack.adhkar.length ? `<h4>أذكار</h4><div class="opts">${pack.adhkar.map((z, i) => line('z', i, z.text.slice(0, 60), '×' + z.target)).join('')}</div>` : ''}
      ${pack.books.length ? `<h4>قراءة</h4><div class="opts">${pack.books.map((b, i) => line('b', i, b.title, b.author)).join('')}</div>` : ''}
      <p class="muted">بتنضاف لبرنامجك، وما بيتغيّر ولا بيتحذف شي من اللي عندك.</p>
      <div class="g-form"><button class="btn" data-pk="add">ضيفهن لبرنامجي</button><button class="btn ghost" data-pk="close">لا شكراً</button></div></div>`;
    if (!dlg.open) dlg.showModal();
  }

  const rid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  function add() {
    const s = readState(), took = k => [...dlg.querySelectorAll(`[data-take="${k}"]:checked`)].map(c => Number(c.dataset.i));
    s.habits = Array.isArray(s.habits) ? s.habits : [];
    s.books = Array.isArray(s.books) ? s.books : [];
    s.adhkar = s.adhkar && typeof s.adhkar === 'object' ? s.adhkar : {};
    // a list that was never saved means "the built-in four"; keep them, then add the shared ones
    s.adhkar.list = Array.isArray(s.adhkar.list) ? s.adhkar.list : (window.X5_DHIKR_DEFAULT || []).map(x => ({ ...x }));
    let n = 0;
    took('h').map(i => pack.habits[i]).forEach(h => {
      if (s.habits.length >= 20 || s.habits.some(x => x.name === h.name)) return;
      s.habits.push({ id: rid('h_'), color: s.habits.length % 8, ...h }); n++;
    });
    took('z').map(i => pack.adhkar[i]).forEach(z => {
      if (s.adhkar.list.some(x => x.text === z.text)) return;
      s.adhkar.list.push({ id: rid('z'), text: z.text, target: z.target }); n++;
    });
    took('b').map(i => pack.books[i]).forEach(b => {
      if (s.books.some(x => x.title === b.title)) return;
      s.books.push({ id: rid('k'), title: b.title, author: b.author, total: b.total, read: 0 }); n++;
    });
    try { localStorage.removeItem(PENDING); } catch {}
    if (!n) { dlg.close(); msg = 'كلهن موجودين عندك من قبل.'; render(); return; }
    localStorage.setItem(KEY, JSON.stringify(s)); // goes through sync.js, which uploads it
    location.reload();
  }

  dlg.addEventListener('click', e => {
    const b = e.target.closest('[data-pk]'); if (!b) return;
    if (b.dataset.pk === 'close') dlg.close();
    else if (b.dataset.pk === 'login') { dlg.close(); A.signIn('سجّل دخول لتاخد البرنامج المشارَك.'); }
    else if (b.dataset.pk === 'add') add();
  });

  function pending() { try { return localStorage.getItem(PENDING); } catch { return null; } }
  function check() { const c = pending(); if (c && A.me.email && A.me.approved !== false) openPack(c); }
  // the account event also fires on every save; only react when who is signed in (or approval) changes
  let seen = A.me.email + '|' + A.me.approved;
  window.addEventListener('x5-account', () => {
    const now = A.me.email + '|' + A.me.approved;
    if (now === seen) return;
    seen = now; made = null; mine = null; loadMine(); if (!dlg.open || !pack) check();
  });
  render(); loadMine();
  if (pending() && !A.me.email) setTimeout(() => openPack(pending()), 800);
  else check();
})();
