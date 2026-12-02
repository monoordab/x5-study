/* X5 Plan — "ختمة جماعية": the group splits the Quran into 30 parts; everyone takes parts and ticks them off.
 * Lives in the group screen (groups.js gives it the #g-khatma slot). The server checks every action (src/khatma.ts).
 */
(function () {
  const A = window.X5Account;
  if (!A) return;
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const css = `
  .k-item{display:flex;flex-direction:column;gap:8px;padding:12px 14px}
  .k-top{display:flex;justify-content:space-between;align-items:center;gap:10px;border:0;background:none;color:inherit;text-align:start;padding:0;width:100%}
  .k-top b{overflow-wrap:anywhere}
  .k-grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px}
  .k-juz{border:0;border-radius:10px;min-height:44px;background:var(--raised);color:var(--muted);font-weight:700;font-variant-numeric:tabular-nums;position:relative;display:grid;place-items:center}
  .k-juz.mine{background:var(--soft);color:var(--accent-ink);box-shadow:inset 0 0 0 2px var(--accent)}
  .k-juz.other{color:#010309}
  .k-juz.done{background:var(--done);color:#010309}
  .k-juz.sel{outline:2px solid var(--ink);outline-offset:2px}
  .k-juz .tick{position:absolute;top:2px;inset-inline-end:4px;font-size:.62rem}
  .k-panel{display:flex;flex-direction:column;gap:8px;background:var(--raised);border-radius:var(--r);padding:12px}
  .k-panel .row2{display:flex;gap:8px;flex-wrap:wrap}
  .k-new{display:flex;gap:8px;flex-wrap:wrap}
  .k-new .field{flex:1 1 160px}
  .k-won{color:var(--d-deen);font-weight:700}
  .k-juz.pop{animation:kPop .4s cubic-bezier(.3,1.7,.5,1)}
  @keyframes kPop{0%{transform:scale(.6)}60%{transform:scale(1.15)}100%{transform:scale(1)}}
  @media (prefers-reduced-motion:reduce){.k-juz.pop{animation:none}}
  `;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  let gid = null, role = null, list = null, open = null, d = null, sel = null, msg = '', popped = null;
  const manager = () => role === 'owner' || role === 'admin';
  const person = id => (d.members.find(m => m.id === id) || { name: 'حدا طلع', color: '#889AB1' });
  const slot = () => { const s = $('#g-khatma'); return s && s.dataset.gid === gid ? s : null; };

  function draw() {
    const s = slot(); if (!s) return;
    const fold = window.X5Nav.fold('g-khatma', false);
    const warn = msg ? `<p class="muted" style="color:var(--warn)">${esc(msg)}</p>` : '';
    const openCount = (list || []).filter(k => k.status === 'open').length;
    s.innerHTML = `<details class="fold" ${fold}><summary><h2>ختمة جماعية</h2><span class="note num">${openCount ? openCount + ' مفتوحة' : ''}</span></summary><div class="foldbody">
      ${list === null ? '<p class="muted">عم يحمّل…</p>' : list.length ? `<div class="list">${list.map(item).join('')}</div>` : '<div class="empty card">ما في ختمة لسا. المشرف بيبلّش وحدة، وكل واحد بياخد أجزاء ويخلّصها.</div>'}
      ${manager() ? `<form class="k-new" data-kform="new" autocomplete="off"><input class="field" name="title" maxlength="40" placeholder="اسم الختمة (اختياري)، مثلاً: ختمة رمضان" aria-label="اسم الختمة"><button class="btn ghost" type="submit">ختمة جديدة</button></form>` : ''}
      ${warn}</div></details>`;
  }

  function item(k) {
    const isOpen = open === k.id;
    return `<div class="k-item"><button class="k-top" data-k="toggle" data-id="${k.id}" aria-expanded="${isOpen}"><b>${esc(k.title)}</b><span class="num ${k.status === 'complete' ? 'k-won' : 'muted'}">${k.status === 'complete' ? 'تمّت ✓' : `${k.done} من 30`}</span></button>
      <div class="bar"><i style="width:${k.done / 30 * 100}%"></i></div>
      ${k.mine ? `<span class="muted">عندك ${k.mine} ${k.mine > 2 ? 'أجزاء' : k.mine === 2 ? 'جزأين' : 'جزء'} لسا ما خلّصتهن</span>` : ''}
      ${isOpen ? detail(k) : ''}</div>`;
  }

  function detail(k) {
    if (!d || d.khatma.id !== k.id) return '<p class="muted">عم يحمّل…</p>';
    const by = Object.fromEntries(d.parts.map(p => [p.juz, p]));
    const grid = Array.from({ length: 30 }, (_, i) => {
      const j = i + 1, p = by[j] || {}, mine = p.user_id === d.me, who = p.user_id ? person(p.user_id) : null;
      const cls = p.done ? 'done' : mine ? 'mine' : who ? 'other' : '';
      return `<button class="k-juz ${cls} ${sel === j ? 'sel' : ''} ${popped === j ? 'pop' : ''}" data-k="juz" data-juz="${j}" ${who && !p.done && !mine ? `style="background:${esc(who.color)}"` : ''} aria-label="الجزء ${j}${who ? ' · ' + esc(who.name) : ''}${p.done ? ' · خلص' : ''}">${j}${p.done ? '<span class="tick">✓</span>' : ''}</button>`;
    }).join('');
    popped = null;
    const p = sel ? by[sel] : null, mine = p && p.user_id === d.me;
    let panel = '';
    if (sel && p) {
      const who = p.user_id ? person(p.user_id).name : null;
      panel = `<div class="k-panel"><b>الجزء ${sel}</b>${p.done ? `<span class="muted">خلّصه ${esc(who || 'حدا')} ✓</span>`
        : !p.user_id ? `<span class="muted">لسا ما حدا أخده</span><div class="row2"><button class="btn" data-k="claim">خدّه</button></div>`
        : mine ? `<span class="muted">إنت أخدته</span><div class="row2"><button class="btn" data-k="done">خلّصته ✓</button><button class="mini weak" data-k="claim">رجّعه</button></div>`
        : `<span class="muted">أخده ${esc(who)}</span>${manager() ? '<div class="row2"><button class="mini weak" data-k="claim">فضّيه (للمشرف)</button></div>' : ''}`}
        ${mine && p.done ? '<div class="row2"><button class="mini weak" data-k="done">تراجع عن الخلاص</button></div>' : ''}</div>`;
    }
    return `<div class="k-grid">${grid}</div>${panel || '<span class="muted">اكبس على جزء لتاخده أو تشوف مين أخده</span>'}
      ${d.canManage ? `<div><button class="del" data-k="del">${msgArm === 'del' ? 'متأكد؟ رح تنحذف' : 'احذف الختمة'}</button></div>` : ''}`;
  }

  let msgArm = '';

  async function loadList() {
    const asked = gid;
    try {
      const r = await A.api('GET', `groups/${asked}/khatmas`);
      if (asked !== gid) return;
      if (r.ok) list = r.data.khatmas; else msg = r.data.message || 'ما قدرت جيب الختمات.';
    } catch { msg = 'ما في اتصال بالسيرفر.'; }
    draw();
  }
  async function loadDetail() {
    if (!open) return;
    const r = await A.api('GET', `khatmas/${open}`);
    if (r.ok) d = r.data; else { msg = r.data.message || ''; open = null; d = null; }
    draw();
  }

  window.addEventListener('x5-group-detail', e => {
    role = e.detail.role;
    if (gid !== e.detail.id) { gid = e.detail.id; list = null; open = null; d = null; sel = null; msg = ''; msgArm = ''; draw(); loadList(); }
    else draw();
  });
  window.addEventListener('x5-account', () => { if (!A.me.email) { gid = null; list = null; } });

  async function act(method, path, body) {
    try {
      const r = await A.api(method, path, body);
      msg = r.ok ? '' : (r.data.message || 'ما زبط.');
      return r;
    } catch { msg = 'ما في اتصال بالسيرفر.'; return { ok: false }; }
  }

  document.addEventListener('click', async e => {
    const b = e.target.closest('#g-khatma [data-k]'); if (!b) return;
    const k = b.dataset.k;
    if (k === 'toggle') { open = open === b.dataset.id ? null : b.dataset.id; sel = null; msgArm = ''; d = null; draw(); return open ? loadDetail() : undefined; }
    if (k === 'juz') { sel = Number(b.dataset.juz); msgArm = ''; return draw(); }
    if (!open) return;
    if (k === 'del') {
      if (msgArm !== 'del') { msgArm = 'del'; draw(); setTimeout(() => { if (msgArm === 'del') { msgArm = ''; draw(); } }, 4000); return; }
      msgArm = ''; const r = await act('DELETE', `khatmas/${open}`);
      if (r.ok) { open = null; d = null; list = null; draw(); return loadList(); }
      return draw();
    }
    b.disabled = true;
    const r = await act('POST', `khatmas/${open}/parts/${sel}/${k === 'done' ? 'done' : 'claim'}`);
    if (r.ok && k === 'done' && r.data.done) popped = sel;
    await loadDetail(); await loadList();
  });

  document.addEventListener('submit', async e => {
    const f = e.target.closest('#g-khatma [data-kform="new"]'); if (!f) return;
    e.preventDefault();
    const r = await act('POST', `groups/${gid}/khatmas`, { title: String(new FormData(f).get('title') || '') });
    if (r.ok) { open = r.data.id; d = null; sel = null; await loadList(); return loadDetail(); }
    draw();
  });
})();
