/* X5 Plan — "الترتيب": the opt-in study ranking inside a group.
 * Lives in the group screen (groups.js gives it the #g-board slot). The server computes the numbers and decides
 * who may see them (src/board.ts); this file only draws them.
 */
(function () {
  const A = window.X5Account;
  if (!A) return;
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // key → [chip label, unit after the number]
  const BY = { streak: ['الاستمرار', 'يوم ورا بعض'], days: ['هالأسبوع', 'من 7 أيام'], lessons: ['الدروس', 'فيديو'], minutes: ['التركيز', 'دقيقة'], pages: ['القراءة', 'صفحة'] };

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
  `;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  let by = 'streak', data = null, gid = null, at = 0, msg = '';
  const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const slot = () => { const s = $('#g-board'); return s && s.dataset.gid === gid ? s : null; };

  function draw() {
    const s = slot(); if (!s) return;
    const head = '<div class="sec-head"><h2>الترتيب</h2><span class="note">آخر 7 أيام</span></div>';
    const warn = msg ? `<p class="muted" style="color:var(--warn)">${esc(msg)}</p>` : '';
    if (!data) { s.innerHTML = head + (warn || '<p class="muted">عم يحمّل…</p>'); return; }
    if (!data.sharing) {
      s.innerHTML = head + `<div class="card b-join"><b>مين عم يدرس أكتر؟</b>
        <p class="muted">إذا شاركت، أعضاء المجموعة المشاركين بيشوفوا أرقامك بس: الأيام المتتالية، الأيام الفعّالة، عدد الدروس، دقايق التركيز، وصفحات القراءة. ما بيشوفوا مهامك ولا كتبك ولا وردك ولا أذكارك. وإنت ما بتشوف الترتيب إلا إذا شاركت، وفيك توقّف بأي وقت.</p>
        <p class="muted">${data.taking_part ? `مشاركين هلق: ${data.taking_part} من ${data.members}` : 'لسا ما حدا شارك. كون أول واحد.'}</p>
        <button class="btn" data-b="join">شارك بالترتيب</button></div>${warn}`;
      return;
    }
    const rows = [...data.rows].sort((a, b) => b[by] - a[by] || b.days - a.days || a.name.localeCompare(b.name, 'ar'));
    const max = Math.max(1, ...rows.map(r => r[by]));
    s.innerHTML = head + `<div class="subtabs">${Object.entries(BY).map(([k, [l]]) => `<button class="subtab" data-b="by" data-k="${k}" aria-selected="${k === by}">${l}</button>`).join('')}</div>
      <div class="list">${rows.map(r => {
        // people with the same number share the same place
        const rank = 1 + rows.filter(x => x[by] > r[by]).length, top = rank === 1 && r[by] > 0;
        return `<div class="b-row ${r.id === data.me ? 'me' : ''}"><span class="b-rank ${top ? 'top' : ''}">${top ? '★' : rank}</span>
          <span class="g-av" style="background:${esc(r.color || '#8C96FF')}">${esc((String(r.name || '?').trim()[0] || '?').toUpperCase())}</span>
          <div class="b"><span>${esc(r.name)}${r.id === data.me ? ' <small class="muted">(إنت)</small>' : ''}</span><div class="bar"><i style="width:${r[by] / max * 100}%"></i></div></div>
          <div class="b-val"><b>${r[by]}</b><small>${BY[by][1]}</small></div></div>`;
      }).join('')}</div>
      ${rows.length < 2 ? '<p class="muted">إنت لحالك بالترتيب لهلق. قول لجماعتك يشاركوا.</p>' : ''}
      <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><span class="muted">مشاركين ${data.taking_part} من ${data.members} · الأرقام من آخر مزامنة لكل واحد</span><button class="golink" data-b="leave">وقّف مشاركتي</button></div>${warn}`;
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
    if (fresh) { gid = e.detail.id; data = null; msg = ''; }
    draw(); load(fresh);
  });
  window.addEventListener('x5-account', () => { if (!A.me.email) { data = null; gid = null; } });

  document.addEventListener('click', async e => {
    const b = e.target.closest('#g-board [data-b]'); if (!b) return;
    if (b.dataset.b === 'by') { by = b.dataset.k; return draw(); }
    b.disabled = true;
    try {
      const r = await A.api('PUT', `groups/${gid}/board`, { share: b.dataset.b === 'join' });
      if (!r.ok) { msg = r.data.message || 'ما زبط.'; return draw(); }
      data = null; draw(); await load(true);
    } catch { msg = 'ما في اتصال بالسيرفر.'; draw(); }
  });
})();
