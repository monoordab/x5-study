/* X5 Plan — "الترتيب": the opt-in study ranking inside a group, with the group's weekly goal and "عاشت إيدك" cheers.
 * Lives in the group screen (groups.js gives it the #g-board slot). The server computes the numbers and decides
 * who may see or change what (src/board.ts); this file only draws them.
 */
(function () {
  const A = window.X5Account;
  if (!A) return;
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // key → [chip label, unit after the number]
  const BY = { streak: ['الاستمرار', 'يوم ورا بعض'], days: ['هالأسبوع', 'من 7 أيام'], lessons: ['الدروس', 'فيديو'], minutes: ['التركيز', 'دقيقة'], pages: ['القراءة', 'صفحة'] };
  const GOAL = { minutes: ['دقيقة تركيز', 'تركيز'], lessons: ['درس', 'دروس'], pages: ['صفحة قراءة', 'قراءة'], days: ['يوم فعّال', 'أيام فعّالة'] };
  const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;

  const css = `
  #g-board .subtabs{flex-wrap:wrap}
  #g-board .subtab{padding:0 11px;font-size:.85rem}
  .b-row{display:flex;align-items:center;gap:12px;padding:12px 14px;min-width:0}
  .b-row.me{background:var(--raised)}
  .b-rank{width:26px;flex:none;text-align:center;font-weight:800;color:var(--faint);font-variant-numeric:tabular-nums}
  .b-rank.top{color:var(--d-deen)}
  .b-row .b{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
  .b-row .b span{font-weight:600;overflow-wrap:anywhere}
  .b-row .bar{height:5px}
  .b-val{text-align:left;display:flex;flex-direction:column;align-items:flex-end;white-space:nowrap}
  .b-val b{font-size:1.25rem;line-height:1.2;font-variant-numeric:tabular-nums}
  .b-val small{font-size:.72rem;color:var(--muted)}
  .b-join{display:flex;flex-direction:column;gap:10px;align-items:flex-start}
  .b-cheer{border:0;border-radius:999px;min-height:36px;padding:0 12px;background:var(--soft);color:var(--accent-ink);font-weight:600;font-size:.8rem;white-space:nowrap}
  .b-cheer:disabled{background:none;color:var(--done);opacity:1}
  .b-cheer.fly{animation:cheerPop .5s cubic-bezier(.3,1.7,.5,1)}
  @keyframes cheerPop{0%{transform:scale(.7)}60%{transform:scale(1.18)}100%{transform:scale(1)}}
  .b-got{font-size:.72rem;color:var(--d-deen)}
  .b-goal{display:flex;flex-direction:column;gap:8px}
  .b-goal .top{display:flex;justify-content:space-between;gap:10px;align-items:baseline}
  .b-goal .bar{height:8px}
  .b-goal .bar i{transition:width .5s ease}
  .b-goal.met .bar i{background:var(--d-deen)}
  .b-goalform{display:flex;gap:8px;flex-wrap:wrap}
  .b-goalform .field{flex:1 1 120px}
  @media (prefers-reduced-motion:reduce){.b-cheer.fly{animation:none}.b-goal .bar i{transition:none}}
  `;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  let by = 'streak', data = null, gid = null, role = null, at = 0, msg = '', editGoal = false, flew = '';
  const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const manager = () => role === 'owner' || role === 'admin';

  function goalBlock() {
    const g = data.goal;
    if (editGoal && manager()) {
      return `<form class="card b-goalform" data-bform="goal" autocomplete="off">
        <select class="field" name="metric" aria-label="نوع الهدف">${Object.entries(GOAL).map(([k, [, n]]) => `<option value="${k}" ${g && g.metric === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
        <input class="field" name="target" type="number" min="1" max="100000" placeholder="الرقم" value="${g ? g.target : ''}" required aria-label="الرقم المطلوب">
        <button class="btn" type="submit">احفظ</button><button class="golink" type="button" data-b="goal-cancel">إلغاء</button></form>`;
    }
    if (!g) return manager() ? '<button class="golink" data-b="goal-edit" style="align-self:flex-start">+ حط هدف أسبوعي للمجموعة</button>' : '';
    const [unit] = GOAL[g.metric] || ['', ''];
    const p = g.progress ?? 0, pct = Math.min(100, p / g.target * 100), met = p >= g.target;
    return `<div class="card b-goal ${met ? 'met' : ''}"><div class="top"><b>هدف الأسبوع: ${g.target} ${unit}</b><span class="num muted">${met ? 'تحقق ✓' : `${p} من ${g.target}`}</span></div>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <span class="muted">${g.contributors} مشاركين عم يجمعوا سوا · الأسبوع بيبلّش السبت</span>
      ${manager() ? '<div><button class="golink" data-b="goal-edit">غيّر الهدف</button> · <button class="golink" data-b="goal-clear">شيله</button></div>' : ''}</div>`;
  }

  function draw() {
    const s = $('#g-board'); if (!s || s.dataset.gid !== gid) return;
    const head = '<div class="sec-head"><h2>الترتيب</h2><span class="note">آخر 7 أيام</span></div>';
    const warn = msg ? `<p class="muted" style="color:var(--warn)">${esc(msg)}</p>` : '';
    if (!data) { s.innerHTML = head + (warn || '<p class="muted">عم يحمّل…</p>'); return; }
    if (!data.sharing) {
      s.innerHTML = head + `<div class="card b-join"><b>مين عم يدرس أكتر؟</b>
        <p class="muted">إذا شاركت، أعضاء المجموعة المشاركين بيشوفوا أرقامك بس: الأيام المتتالية، الأيام الفعّالة، عدد الدروس، دقايق التركيز، وصفحات القراءة. ما بيشوفوا مهامك ولا كتبك ولا عاداتك ولا وردك ولا أذكارك. وإنت ما بتشوف الترتيب ولا هدف المجموعة إلا إذا شاركت، وفيك توقّف بأي وقت.</p>
        ${data.goal ? `<p class="muted">في هدف أسبوعي للمجموعة: ${data.goal.target} ${(GOAL[data.goal.metric] || [''])[0]}.</p>` : ''}
        <p class="muted">${data.taking_part ? `مشاركين هلق: ${data.taking_part} من ${data.members}` : 'لسا ما حدا شارك. كون أول واحد.'}</p>
        <button class="btn" data-b="join">شارك بالترتيب</button></div>${warn}`;
      return;
    }
    const rows = [...data.rows].sort((a, b) => b[by] - a[by] || b.days - a.days || a.name.localeCompare(b.name, 'ar'));
    const max = Math.max(1, ...rows.map(r => r[by]));
    s.innerHTML = head + goalBlock() + `<div class="subtabs">${Object.entries(BY).map(([k, [l]]) => `<button class="subtab" data-b="by" data-k="${k}" aria-selected="${k === by}">${l}</button>`).join('')}</div>
      <div class="list">${rows.map(r => {
        // people with the same number share the same place
        const rank = 1 + rows.filter(x => x[by] > r[by]).length, top = rank === 1 && r[by] > 0, mine = r.id === data.me;
        return `<div class="b-row ${mine ? 'me' : ''}"><span class="b-rank ${top ? 'top' : ''}">${top ? '★' : rank}</span>
          <span class="g-av" style="background:${esc(r.color || '#8C96FF')}">${esc((String(r.name || '?').trim()[0] || '?').toUpperCase())}</span>
          <div class="b"><span>${esc(r.name)}${mine ? ' <small class="muted">(إنت)</small>' : ''}</span><div class="bar"><i style="width:${r[by] / max * 100}%"></i></div>${r.cheers ? `<small class="b-got">${mine ? 'وصلك' : 'وصله'} ${r.cheers} تشجيع هالأسبوع</small>` : ''}</div>
          ${mine ? '' : `<button class="b-cheer ${flew === r.id ? 'fly' : ''}" data-b="cheer" data-to="${r.id}" ${r.cheered || !data.cheers_left ? 'disabled' : ''}>${r.cheered ? 'شجّعته ✓' : 'عاشت إيدك'}</button>`}
          <div class="b-val"><b>${r[by]}</b><small>${BY[by][1]}</small></div></div>`;
      }).join('')}</div>
      ${rows.length < 2 ? '<p class="muted">إنت لحالك بالترتيب لهلق. قول لجماعتك يشاركوا.</p>' : ''}
      <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><span class="muted">مشاركين ${data.taking_part} من ${data.members} · الأرقام من آخر مزامنة لكل واحد</span><button class="golink" data-b="leave">وقّف مشاركتي</button></div>${warn}`;
    flew = '';
  }

  async function load(force) {
    if (!force && Date.now() - at < 30000) return;
    at = Date.now();
    const asked = gid;
    try {
      const r = await A.api('GET', `groups/${asked}/board?today=${today()}`);
      if (asked !== gid) return;
      if (r.ok) { data = r.data; msg = ''; } else msg = r.data.message || 'ما قدرت جيب الترتيب.';
    } catch { msg = 'ما في اتصال بالسيرفر.'; }
    draw();
  }

  window.addEventListener('x5-group-detail', e => {
    const fresh = gid !== e.detail.id;
    role = e.detail.role;
    if (fresh) { gid = e.detail.id; data = null; msg = ''; editGoal = false; }
    draw(); load(fresh);
  });
  window.addEventListener('x5-account', () => { if (!A.me.email) { data = null; gid = null; } });

  async function call(method, path, body, ok) {
    try {
      const r = await A.api(method, path, body);
      if (!r.ok) { msg = r.data.message || 'ما زبط.'; return draw(); }
      msg = ''; if (ok) ok(r);
    } catch { msg = 'ما في اتصال بالسيرفر.'; draw(); }
  }

  document.addEventListener('click', async e => {
    const b = e.target.closest('#g-board [data-b]'); if (!b) return;
    const k = b.dataset.b;
    if (k === 'by') { by = b.dataset.k; return draw(); }
    if (k === 'goal-edit') { editGoal = true; return draw(); }
    if (k === 'goal-cancel') { editGoal = false; return draw(); }
    if (k === 'goal-clear') return call('DELETE', `groups/${gid}/goal`, null, () => load(true));
    if (k === 'cheer') {
      b.disabled = true; const to = b.dataset.to;
      return call('POST', `groups/${gid}/kudos?today=${today()}`, { to }, () => { flew = calm() ? '' : to; load(true); });
    }
    b.disabled = true;
    return call('PUT', `groups/${gid}/board`, { share: k === 'join' }, () => { data = null; draw(); load(true); });
  });

  document.addEventListener('submit', async e => {
    const f = e.target.closest('#g-board [data-bform="goal"]'); if (!f) return;
    e.preventDefault();
    const v = Object.fromEntries(new FormData(f));
    call('PUT', `groups/${gid}/goal`, { metric: v.metric, target: Number(v.target) }, () => { editGoal = false; load(true); });
  });
})();
