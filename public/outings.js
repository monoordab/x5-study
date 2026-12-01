/* X5 Plan — "لمّات": plans a group makes together.
 * Lives inside a group (groups.js gives it the #g-outings slot) and opens each plan in its own screen.
 * The server checks every action (src/outings.ts); this file only decides which buttons to show.
 */
(function () {
  const A = window.X5Account;
  if (!A) return;
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const NUM = 'ar-SY-u-nu-latn';
  const fmtWhen = t => new Date(t).toLocaleString(NUM, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
  const fmtShort = t => new Date(t).toLocaleString(NUM, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const money = (c, cur) => (c / 100).toLocaleString(NUM, { maximumFractionDigits: 2 }) + (cur ? ' ' + cur : '');
  const STATUS = { planning: 'عم نتفق', confirmed: 'ثابتة ✓', cancelled: 'ملغاية' };
  const RSVP = [['going', 'جاي'], ['maybe', 'يمكن'], ['no', 'مو جاي']];

  function until(t) {
    const ms = t - Date.now();
    if (ms < 0) return ms > -6 * 3600e3 ? 'هلق' : 'صارت';
    const d = Math.floor(ms / 864e5), h = Math.floor(ms / 3600e3) % 24;
    if (d === 2) return 'بعد يومين';
    if (d >= 3) return d <= 10 ? `بعد ${d} أيام` : `بعد ${d} يوم`;
    if (d === 1) return 'بكرة';
    if (h >= 1) return `بعد ${h} ساعة`;
    return `بعد ${Math.max(1, Math.round(ms / 60000))} دقيقة`;
  }

  // ---------- styles ----------
  const css = `
  .o-card{border:0;background:var(--surface);border-radius:var(--r);padding:14px;text-align:start;display:flex;flex-direction:column;gap:6px;width:100%;color:inherit}
  .o-card:hover{background:var(--raised)}
  .o-card .t{display:flex;justify-content:space-between;align-items:center;gap:8px;font-weight:600}
  .o-card .s{font-size:.8rem;color:var(--muted);display:flex;gap:10px;flex-wrap:wrap}
  .o-pill{font-size:.72rem;border-radius:999px;padding:1px 9px;font-weight:600;white-space:nowrap}
  .o-pill.planning{background:var(--sunk);color:var(--muted)} .o-pill.confirmed{background:var(--done);color:var(--on-accent)} .o-pill.cancelled{background:var(--sunk);color:var(--faint);text-decoration:line-through}
  .o-list{display:grid;gap:8px}
  .o-hero{display:flex;flex-direction:column;gap:6px}
  .o-hero h2{font-size:1.4rem}
  .o-banner{border-radius:var(--r);padding:16px;background:var(--raised);box-shadow:inset -4px 0 0 var(--done),0 0 0 1px var(--line);display:grid;gap:4px}
  .o-banner b{font-size:1.05rem}
  .o-banner .cd{font-family:var(--display);font-size:1.6rem;font-weight:800;color:var(--done)}
  .o-banner.pop{animation:oPop .7s ease-out}
  @keyframes oPop{0%{transform:scale(.96);box-shadow:inset -4px 0 0 var(--done),0 0 0 1px var(--line),0 0 0 0 var(--done)}60%{transform:scale(1.01);box-shadow:inset -4px 0 0 var(--done),0 0 0 1px var(--line),0 0 0 10px transparent}100%{transform:none}}
  .o-opt{display:grid;grid-template-columns:1fr auto;gap:6px 10px;padding:12px 14px;align-items:center}
  .o-opt .lab{font-weight:600;overflow-wrap:anywhere}
  .o-opt .bar{grid-column:1/-1;height:7px}
  .o-opt .bar i{background:var(--accent);transition:width .35s ease}
  .o-opt.mine .bar i{background:var(--done)}
  .o-opt .who{grid-column:1/-1;display:flex;gap:4px;flex-wrap:wrap;align-items:center;min-height:0}
  .o-vote{border:1.5px solid var(--line);background:none;border-radius:999px;padding:4px 12px;font-weight:600;font-size:.82rem;color:var(--ink);display:flex;gap:6px;align-items:center}
  .o-vote[aria-pressed="true"]{background:var(--done);border-color:var(--done);color:var(--on-accent)}
  .o-vote:active{transform:scale(.96)}
  .o-av{width:22px;height:22px;border-radius:50%;display:inline-grid;place-items:center;font-size:.68rem;font-weight:700;color:#010309;flex:none}
  .o-rsvp{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
  .o-rsvp button{border:0;border-radius:12px;padding:12px 6px;background:var(--sunk);color:var(--ink);font-weight:600;display:flex;flex-direction:column;align-items:center;gap:2px}
  .o-rsvp button small{font-weight:400;color:var(--muted);font-size:.75rem}
  .o-rsvp button[aria-pressed="true"]{background:var(--accent);color:var(--on-accent)}
  .o-rsvp button[aria-pressed="true"] small{color:var(--on-accent)}
  .o-ppl{display:flex;flex-direction:column;gap:6px;font-size:.82rem;color:var(--muted)}
  .o-ppl div{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
  .o-row{display:flex;align-items:center;gap:10px;padding:11px 14px}
  .o-row .b{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
  .o-row .b span:first-child{font-weight:600;overflow-wrap:anywhere}
  .o-row .b small{color:var(--muted);font-size:.78rem}
  .o-add{display:flex;gap:8px;flex-wrap:wrap}
  .o-add .field{flex:1 1 160px}
  .o-sum{display:grid;gap:6px;font-size:.88rem}
  .o-sum .line{display:flex;justify-content:space-between;gap:10px}
  .o-chat{display:flex;flex-direction:column;gap:10px;max-height:380px;overflow:auto;padding:14px}
  .o-msg{display:flex;gap:8px;align-items:flex-start}
  .o-msg .bub{background:var(--raised);border-radius:14px;padding:8px 12px;max-width:85%;display:flex;flex-direction:column;gap:2px}
  .o-msg.me{flex-direction:row-reverse}
  .o-msg.me .bub{background:var(--soft)}
  .o-msg .bub small{color:var(--faint);font-size:.7rem}
  .o-msg .bub span{white-space:pre-wrap;overflow-wrap:anywhere}
  .o-new{display:flex;flex-direction:column;gap:10px}
  .o-new label{display:flex;flex-direction:column;gap:4px;font-size:.8rem;color:var(--muted)}
  .o-new .opts{display:flex;flex-direction:column;gap:6px}
  .o-confirm{display:grid;gap:8px}
  .o-confirm label{display:flex;gap:8px;align-items:center;padding:8px 10px;border-radius:10px;background:var(--sunk);font-size:.9rem}
  @media (prefers-reduced-motion:reduce){.o-banner.pop{animation:none}.o-opt .bar i{transition:none}}
  `;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  const view = document.createElement('div');
  view.className = 'view'; view.id = 'view-outing'; view.hidden = true; view.setAttribute('role', 'tabpanel');
  $('#view-tools').after(view);

  let group = null, list = null, cur = null, d = null, mode = 'view', msg = '', armed = '', justConfirmed = false;

  // ---------- list inside the group screen ----------
  window.addEventListener('x5-group-detail', async e => {
    group = e.detail;
    const slot = $('#g-outings'); if (!slot) return;
    renderList(slot);
    const r = await A.api('GET', `groups/${group.id}/outings`);
    list = r.ok ? r.data.outings : [];
    const s2 = $('#g-outings'); if (s2 && s2.dataset.gid === group.id) renderList(s2);
  });

  function renderList(slot) {
    const items = (list && slot.dataset.gid === group?.id) ? list : null;
    slot.innerHTML = `<div class="sec-head"><h2>اللمّات</h2></div>
      ${items === null ? '<p class="muted">عم يحمّل…</p>' : items.length ? `<div class="o-list">${items.map(o => {
        const when = o.time_at ? (o.status === 'confirmed' ? until(o.time_at) + ' · ' : '') + fmtShort(o.time_at) : (o.time_label || '');
        return `<button class="o-card" data-o="open" data-id="${o.id}"><span class="t"><span>${esc(o.title)}</span><span class="o-pill ${o.status}">${STATUS[o.status]}</span></span>
          <span class="s">${o.place ? `<span>${esc(o.place)}</span>` : ''}${when ? `<span>${esc(when)}</span>` : ''}<span>${o.going} جاي</span>${o.mine ? `<span>إنت: ${RSVP.find(x => x[0] === o.mine)[1]}</span>` : '<span style="color:var(--accent-ink)">ما رديت لسا</span>'}</span></button>`;
      }).join('')}</div>` : '<div class="empty card">ما في لمّات لسا. اقترح وحدة، وخلّي الجماعة تصوّت على المكان والوقت.</div>'}`;
  }

  document.addEventListener('click', e => {
    const b = e.target.closest('#g-outings [data-o="open"]'); if (!b) return;
    cur = b.dataset.id; d = null; mode = 'view'; openView();
  });
  window.addEventListener('x5-outing-new', () => { cur = null; d = null; mode = 'new'; openView(); });

  // ---------- "your next لمّة" on the Today screen ----------
  const CAL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h14v15H5zM8 3v4M16 3v4M5 10h14"/></svg>';
  let next = null, nextAt = 0;
  function drawNext() {
    const box = $('#nextOuting'); if (!box) return;
    if (!next) { box.innerHTML = ''; return; }
    const when = next.time_at ? `${until(next.time_at)} · ${fmtShort(next.time_at)}` : (next.time_label || STATUS[next.status]);
    box.innerHTML = `<button class="nextout" type="button"><span class="ic">${CAL}</span><span class="b">
      <small>لمّتك الجاية · ${esc(next.group_name)}</small><b>${esc(next.title)}</b>
      <small>${esc(when)} · ${next.going} جاي${next.mine ? '' : ' · ما رديت لسا'}</small></span></button>`;
    box.firstElementChild.addEventListener('click', () => {
      group = { id: next.group_id, name: next.group_name };
      window.X5Groups?.open(next.group_id);
      cur = next.id; d = null; mode = 'view'; openView();
    });
  }
  async function loadNext(force) {
    const me = A.me;
    if (!me.email || me.approved === false) { next = null; nextAt = 0; return drawNext(); }
    if (!force && Date.now() - nextAt < 30000) return;
    nextAt = Date.now();
    try { const r = await A.api('GET', 'outings/next'); if (r.ok) next = r.data.outing; } catch { /* offline: keep what we have */ }
    drawNext();
  }
  let who = A.me.email + A.me.approved;
  window.addEventListener('x5-account', () => { const w = A.me.email + A.me.approved; if (w !== who) { who = w; next = null; loadNext(true); } });
  window.addEventListener('x5-view', e => { if (e.detail === 'home') loadNext(); });
  loadNext(true);

  // ---------- own screen ----------
  function openView() {
    msg = ''; armed = '';
    window.X5Nav.show('outing');
    window.scrollTo({ top: 0 });
    render();
  }
  function back() { nextAt = 0; window.X5Nav.go('groups'); }

  async function load() {
    const r = await A.api('GET', `outings/${cur}`);
    if (!r.ok) { msg = r.data.message || 'ما قدرت افتح اللمّة.'; d = null; return false; }
    const wasConfirmed = d && d.outing.status === 'confirmed';
    d = r.data;
    justConfirmed = !wasConfirmed && d.outing.status === 'confirmed' && justConfirmed;
    return true;
  }

  const person = id => (d.members.find(m => m.id === id) || { name: 'حدا طلع', color: '#889AB1' });
  const av = id => { const p = person(id); return `<span class="o-av" style="background:${esc(p.color)}" title="${esc(p.name)}">${esc((String(p.name).trim()[0] || '?').toUpperCase())}</span>`; };
  const arm = (key, label, sure) => `<button class="mini weak g-danger" data-o="arm" data-key="${esc(key)}">${armed === key ? sure : label}</button>`;

  async function render() {
    if (view.hidden) return;
    if (mode === 'new') return renderNew();
    if (!d) { view.innerHTML = '<p class="muted">عم يحمّل…</p>'; if (!(await load())) { view.innerHTML = `<button class="golink" data-o="back">→ رجوع</button><p class="muted">${esc(msg)}</p>`; return; } }
    const o = d.outing, me = d.me, cm = d.canManage, planning = o.status === 'planning';
    const votesFor = id => d.votes.filter(v => v.option_id === id).map(v => v.user_id);
    const going = d.rsvp.filter(r => r.status === 'going').map(r => r.user_id);
    const myR = (d.rsvp.find(r => r.user_id === me) || {}).status;
    const place = d.options.find(x => x.id === o.place_id), time = d.options.find(x => x.id === o.time_id);
    const maxVotes = Math.max(1, ...d.options.map(x => votesFor(x.id).length));

    const optBlock = kind => {
      const opts = d.options.filter(x => x.kind === kind);
      return `<div class="list">${opts.map(x => {
        const v = votesFor(x.id), mine = v.includes(me);
        const lab = kind === 'time' && x.at ? fmtWhen(x.at) : x.label;
        const sub = kind === 'time' && x.at && x.label && x.label !== fmtWhen(x.at) ? `<small class="muted"> · ${esc(x.label)}</small>` : '';
        return `<div class="o-opt ${mine ? 'mine' : ''}"><span class="lab">${esc(lab)}${sub}</span>
          ${planning ? `<button class="o-vote" data-o="vote" data-id="${x.id}" aria-pressed="${mine}">${mine ? '✓ ' : ''}${v.length}</button>` : `<span class="muted num">${v.length} صوت</span>`}
          <div class="bar"><i style="width:${v.length / maxVotes * 100}%"></i></div>
          <div class="who">${v.map(av).join('')}${(cm || x.created_by === me) && planning && x.id !== o.place_id && x.id !== o.time_id ? `<span style="margin-inline-start:auto">${arm('opt:' + x.id, 'شيله', 'متأكد؟')}</span>` : ''}</div></div>`;
      }).join('') || '<div class="empty">ما في خيارات لسا.</div>'}</div>
      ${planning ? `<form class="o-add" data-oform="opt" data-kind="${kind}" autocomplete="off">
        ${kind === 'time' ? '<input class="field" name="at" type="datetime-local" required aria-label="الوقت">' : '<input class="field" name="label" maxlength="60" placeholder="مكان تاني؟" required>'}
        <button class="btn ghost" type="submit">ضيف</button></form>` : ''}`;
    };

    // costs: split equally between who is coming (or everyone who paid, if nobody said they're coming)
    const total = d.expenses.reduce((a, e) => a + e.amount_cents, 0);
    const people = [...new Set([...going, ...d.expenses.map(e => e.paid_by)])];
    const share = people.length ? total / people.length : 0;
    const bal = people.map(id => ({ id, v: d.expenses.filter(e => e.paid_by === id).reduce((a, e) => a + e.amount_cents, 0) - share }));
    const settle = (() => {
      const pos = bal.filter(b => b.v > 1).map(b => ({ ...b })).sort((a, b) => b.v - a.v);
      const neg = bal.filter(b => b.v < -1).map(b => ({ ...b })).sort((a, b) => a.v - b.v);
      const out = [];
      while (pos.length && neg.length) {
        const p = pos[0], n = neg[0], amt = Math.min(p.v, -n.v);
        out.push({ from: n.id, to: p.id, amt });
        p.v -= amt; n.v += amt;
        if (p.v <= 1) pos.shift(); if (n.v >= -1) neg.shift();
      }
      return out;
    })();

    view.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><button class="golink" data-o="back">→ ${esc(group?.name || 'المجموعة')}</button><span class="o-pill ${o.status}">${STATUS[o.status]}</span></div>
      <div class="o-hero">
        ${mode === 'edit' ? `<form class="o-new" data-oform="edit"><label>اسم اللمّة<input class="field" name="title" maxlength="60" value="${esc(o.title)}" required></label><label>ملاحظة<textarea class="field" name="note" rows="2" maxlength="500">${esc(o.note)}</textarea></label><label>العملة (اختياري)<input class="field" name="currency" maxlength="8" value="${esc(o.currency)}" placeholder="مثلاً: $ أو ل.س" style="max-width:160px"></label><div class="o-add"><button class="btn" type="submit">احفظ</button><button class="btn ghost" type="button" data-o="cancel-edit">إلغاء</button></div></form>`
          : `<h2>${esc(o.title)}</h2><span class="muted">نظّمها ${esc(person(o.created_by).name)}</span>${o.note ? `<p style="white-space:pre-wrap">${esc(o.note)}</p>` : ''}`}
      </div>
      ${o.status === 'confirmed' ? `<div class="o-banner ${justConfirmed ? 'pop' : ''}">${time && time.at ? `<span class="cd">${until(time.at)}</span>` : ''}${place ? `<b>${esc(place.label)}</b>` : ''}${time ? `<span>${esc(time.at ? fmtWhen(time.at) : time.label)}</span>` : ''}<span class="muted">${going.length} جاي</span></div>` : ''}
      ${cm && mode !== 'edit' ? `<div class="o-add">
        ${planning ? `<button class="btn" data-o="choose">ثبّت المكان والوقت</button>` : ''}
        ${o.status === 'confirmed' ? `<button class="btn ghost" data-o="reopen">رجّعها للتصويت</button>` : ''}
        ${o.status === 'cancelled' ? `<button class="btn ghost" data-o="reopen">رجّعها</button>` : ''}
        <button class="btn ghost" data-o="edit">عدّل</button>
        ${o.status !== 'cancelled' ? arm('cancel', 'ألغيها', 'متأكد؟ رح تنلغى للكل') : ''}
        ${arm('delete', 'احذفها', 'متأكد؟ ما في رجعة')}
      </div>` : ''}
      ${mode === 'choose' ? `<div class="card o-confirm"><b>اختار شو رسي عليه</b>
        ${d.options.filter(x => x.kind === 'place').map(x => `<label><input type="radio" name="cplace" value="${x.id}">${esc(x.label)} <span class="muted">(${votesFor(x.id).length})</span></label>`).join('')}
        ${d.options.filter(x => x.kind === 'time').map(x => `<label><input type="radio" name="ctime" value="${x.id}">${esc(x.at ? fmtWhen(x.at) : x.label)} <span class="muted">(${votesFor(x.id).length})</span></label>`).join('')}
        <div class="o-add"><button class="btn" data-o="confirm">ثبّت</button><button class="btn ghost" data-o="cancel-choose">رجوع</button></div></div>` : ''}

      <div class="sec"><div class="sec-head"><h2>جاي؟</h2></div>
        ${o.status === 'cancelled' ? '<p class="muted">اللمّة ملغاية.</p>' : `<div class="o-rsvp">${RSVP.map(([k, l]) => `<button data-o="rsvp" data-s="${k}" aria-pressed="${myR === k}">${l}<small class="num">${d.rsvp.filter(r => r.status === k).length}</small></button>`).join('')}</div>`}
        <div class="o-ppl">${RSVP.map(([k, l]) => { const ids = d.rsvp.filter(r => r.status === k).map(r => r.user_id); return ids.length ? `<div><b style="min-width:58px">${l}:</b>${ids.map(id => `${av(id)}<span>${esc(person(id).name)}</span>`).join(' ')}</div>` : ''; }).join('')}
        ${(() => { const silent = d.members.filter(m => !d.rsvp.some(r => r.user_id === m.id)); return silent.length ? `<div><b style="min-width:58px">ما ردّوا:</b>${silent.map(m => esc(m.name)).join('، ')}</div>` : ''; })()}</div>
      </div>

      <div class="sec"><div class="sec-head"><h2>وين؟</h2>${planning ? '<span class="note">صوّت على أكتر من خيار إذا بدك</span>' : ''}</div>${optBlock('place')}</div>
      <div class="sec"><div class="sec-head"><h2>إيمتى؟</h2></div>${optBlock('time')}</div>

      <div class="sec"><div class="sec-head"><h2>مين بيجيب شو</h2></div>
        <div class="list">${d.items.map(it => `<div class="o-row"><div class="b"><span>${esc(it.label)}</span>${it.claimed_by ? `<small>${esc(person(it.claimed_by).name)}</small>` : '<small style="color:var(--accent-ink)">لسا ما حدا</small>'}</div>
          ${it.claimed_by ? av(it.claimed_by) : ''}
          ${o.status !== 'cancelled' ? (!it.claimed_by ? `<button class="mini" data-o="claim" data-id="${it.id}">أنا بجيبه</button>` : (it.claimed_by === me || cm) ? `<button class="mini weak" data-o="claim" data-id="${it.id}">${it.claimed_by === me ? 'ما بقدر' : 'فضّيه'}</button>` : '') : ''}
          ${(it.created_by === me || cm) ? arm('item:' + it.id, 'احذف', 'متأكد؟') : ''}</div>`).join('') || '<div class="empty">ضيف شو لازم ينجاب: فحم، لحمة، مشروبات…</div>'}</div>
        ${o.status !== 'cancelled' ? `<form class="o-add" data-oform="item" autocomplete="off"><input class="field" name="label" maxlength="40" placeholder="شو لازم ينجاب؟" required><button class="btn ghost" type="submit">ضيف</button></form>` : ''}
      </div>

      <div class="sec"><div class="sec-head"><h2>المصاري</h2><span class="note num">${total ? 'المجموع ' + money(total, o.currency) : ''}</span></div>
        <div class="list">${d.expenses.map(ex => `<div class="o-row">${av(ex.paid_by)}<div class="b"><span>${esc(person(ex.paid_by).name)} دفع ${money(ex.amount_cents, o.currency)}</span>${ex.note ? `<small>${esc(ex.note)}</small>` : ''}</div>${(ex.paid_by === me || cm) ? arm('exp:' + ex.id, 'احذف', 'متأكد؟') : ''}</div>`).join('') || '<div class="empty">إذا دفعت شي، سجّله هون، والتطبيق بيحسب مين لازم يدفع لمين.</div>'}</div>
        ${total ? `<div class="card o-sum"><div class="line"><span>عدد اللي بيتقاسموا</span><b class="num">${people.length}</b></div><div class="line"><span>حصة كل واحد</span><b class="num">${money(share, o.currency)}</b></div>
          ${settle.length ? settle.map(s => `<div class="line"><span>${esc(person(s.from).name)} ← ${esc(person(s.to).name)}</span><b class="num">${money(s.amt, o.currency)}</b></div>`).join('') : '<span class="muted">كل شي مسكّر ✓</span>'}
          <span class="muted">بيتقسم بالتساوي على اللي قالوا "جاي" وعلى اللي دفعوا. هاد حساب بس، ما في تحويل مصاري.</span></div>` : ''}
        <form class="o-add" data-oform="exp" autocomplete="off"><input class="field" name="amount" type="number" min="0.01" step="any" placeholder="أنا دفعت…" required style="flex:0 1 140px"><input class="field" name="note" maxlength="60" placeholder="على شو؟ (اختياري)"><button class="btn ghost" type="submit">سجّل</button></form>
      </div>

      <div class="sec"><div class="sec-head"><h2>الحكي</h2></div>
        <div class="list"><div class="o-chat" id="o-chat">${d.comments.map(c => `<div class="o-msg ${c.user_id === me ? 'me' : ''}">${av(c.user_id)}<div class="bub"><small>${esc(person(c.user_id).name)} · ${fmtShort(c.created_at)}</small><span>${esc(c.body)}</span>${(c.user_id === me || d.myRole !== 'member') ? `<span>${arm('cm:' + c.id, 'احذف', 'متأكد؟')}</span>` : ''}</div></div>`).join('') || '<p class="muted">ما حدا حكى لسا.</p>'}</div></div>
        <form class="o-add" data-oform="cm" autocomplete="off"><input class="field" name="body" maxlength="500" placeholder="اكتب رسالة للجماعة…" required><button class="btn" type="submit">ابعت</button></form>
      </div>
      <p class="muted" style="color:var(--warn)">${esc(msg)}</p>`;
    const chat = $('#o-chat'); if (chat) chat.scrollTop = chat.scrollHeight;
    justConfirmed = false;
  }

  function renderNew() {
    view.innerHTML = `
      <button class="golink" data-o="back">→ ${esc(group?.name || 'المجموعة')}</button>
      <form class="card o-new" data-oform="new" autocomplete="off">
        <h2>لمّة جديدة</h2>
        <label>شو اللمّة؟<input class="field" name="title" maxlength="60" placeholder="مثلاً: شوي يوم الجمعة" required></label>
        <label>ملاحظة (اختياري)<textarea class="field" name="note" rows="2" maxlength="500" placeholder="أي تفصيل بيفيد الجماعة"></textarea></label>
        <div class="o-new"><span class="muted">وين؟ اكتب خيارين أو أكتر والجماعة بتصوّت</span><div class="opts" id="o-places">
          <input class="field" name="place" maxlength="60" placeholder="المكان الأول"><input class="field" name="place" maxlength="60" placeholder="المكان التاني"></div>
          <button class="golink" type="button" data-o="more-place">+ مكان تاني</button></div>
        <div class="o-new"><span class="muted">إيمتى؟</span><div class="opts" id="o-times">
          <input class="field" name="time" type="datetime-local" aria-label="وقت مقترح"><input class="field" name="time" type="datetime-local" aria-label="وقت مقترح تاني"></div>
          <button class="golink" type="button" data-o="more-time">+ وقت تاني</button></div>
        <button class="btn" type="submit">اعمل اللمّة</button>
        <p class="muted">إنت بتصير منظّمها، وبتقدر تثبّت المكان والوقت لما الجماعة تصوّت. مشرفين المجموعة كمان بيقدروا.</p>
        <span class="muted" style="color:var(--warn)">${esc(msg)}</span>
      </form>`;
  }

  // ---------- actions ----------
  async function act(fn) { msg = ''; const r = await fn(); if (r && !r.ok) msg = r.data.message || 'ما زبط.'; if (cur) await load(); render(); return r; }

  view.addEventListener('click', async e => {
    const b = e.target.closest('[data-o]'); if (!b) return;
    const k = b.dataset.o;
    if (k === 'back') return back();
    if (k === 'more-place' || k === 'more-time') {
      const box = $(k === 'more-place' ? '#o-places' : '#o-times');
      if (box.children.length >= 8) return;
      const i = document.createElement('input'); i.className = 'field'; i.name = k === 'more-place' ? 'place' : 'time';
      if (k === 'more-time') { i.type = 'datetime-local'; i.setAttribute('aria-label', 'وقت مقترح'); } else { i.maxLength = 60; i.placeholder = 'مكان كمان'; }
      box.appendChild(i); i.focus(); return;
    }
    if (k === 'edit') { mode = 'edit'; return render(); }
    if (k === 'cancel-edit' || k === 'cancel-choose') { mode = 'view'; return render(); }
    if (k === 'choose') { mode = 'choose'; return render(); }
    if (k === 'confirm') {
      const pl = view.querySelector('input[name=cplace]:checked'), tm = view.querySelector('input[name=ctime]:checked');
      justConfirmed = true; mode = 'view';
      return act(() => A.api('POST', `outings/${cur}/confirm`, { place_id: pl ? pl.value : null, time_id: tm ? tm.value : null }));
    }
    if (k === 'reopen') return act(() => A.api('POST', `outings/${cur}/reopen`));
    if (k === 'vote') { b.disabled = true; return act(() => A.api('POST', `outings/${cur}/options/${b.dataset.id}/vote`)); }
    if (k === 'rsvp') return act(() => A.api('POST', `outings/${cur}/rsvp`, { status: b.dataset.s }));
    if (k === 'claim') return act(() => A.api('POST', `outings/${cur}/items/${b.dataset.id}/claim`));
    if (k === 'arm') {
      const key = b.dataset.key;
      if (armed !== key) { armed = key; render(); setTimeout(() => { if (armed === key) { armed = ''; render(); } }, 4000); return; }
      armed = '';
      const [what, id] = key.split(':');
      if (what === 'cancel') return act(() => A.api('POST', `outings/${cur}/cancel`));
      if (what === 'delete') { const r = await A.api('DELETE', `outings/${cur}`); if (r.ok) { cur = null; d = null; return back(); } msg = r.data.message; return render(); }
      if (what === 'opt') return act(() => A.api('DELETE', `outings/${cur}/options/${id}`));
      if (what === 'item') return act(() => A.api('DELETE', `outings/${cur}/items/${id}`));
      if (what === 'exp') return act(() => A.api('DELETE', `outings/${cur}/expenses/${id}`));
      if (what === 'cm') return act(() => A.api('DELETE', `outings/${cur}/comments/${id}`));
    }
  });

  view.addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, k = f.dataset.oform, v = Object.fromEntries(new FormData(f));
    const sub = f.querySelector('[type=submit]'); if (sub) sub.disabled = true;
    if (k === 'new') {
      const places = [...f.querySelectorAll('[name=place]')].map(i => i.value.trim()).filter(Boolean);
      const times = [...f.querySelectorAll('[name=time]')].map(i => i.value).filter(Boolean).map(s => { const t = new Date(s).getTime(); return { at: t, label: fmtWhen(t) }; });
      const r = await A.api('POST', `groups/${group.id}/outings`, { title: v.title, note: v.note, places, times });
      if (!r.ok) { msg = r.data.message || 'ما زبط.'; if (sub) sub.disabled = false; return renderNew(); }
      cur = r.data.id; d = null; mode = 'view'; msg = ''; list = null; return render();
    }
    if (k === 'edit') { mode = 'view'; return act(() => A.api('PATCH', `outings/${cur}`, { title: v.title, note: v.note, currency: v.currency })); }
    if (k === 'opt') {
      const kind = f.dataset.kind, body = kind === 'time' ? (t => ({ kind, at: t, label: fmtWhen(t) }))(new Date(v.at).getTime()) : { kind, label: v.label };
      return act(() => A.api('POST', `outings/${cur}/options`, body));
    }
    if (k === 'item') return act(() => A.api('POST', `outings/${cur}/items`, { label: v.label }));
    if (k === 'exp') return act(() => A.api('POST', `outings/${cur}/expenses`, { amount: Number(v.amount), note: v.note }));
    if (k === 'cm') return act(() => A.api('POST', `outings/${cur}/comments`, { body: v.body }));
  });

  // keep it fresh while open (others vote and talk), but never while typing
  setInterval(async () => {
    if (view.hidden || !cur || mode !== 'view' || armed || document.visibilityState !== 'visible') return;
    if (view.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
    if (await load()) render();
  }, 15000);
})();
