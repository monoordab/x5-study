/* X5 Plan — family study space. Group membership remains the private invitation boundary. */
(function () {
  const A = window.X5Account;
  if (!A) return;
  const $ = (s, root = document) => root.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nfmt = n => Number(n || 0).toLocaleString('ar-SY-u-nu-latn');
  const date = n => n ? new Date(n).toLocaleDateString('ar-SY-u-nu-latn', { day: 'numeric', month: 'short' }) : 'ما تزامن بعد';
  const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const weekStart = () => { const d = new Date(); d.setHours(12,0,0,0); d.setDate(d.getDate()-((d.getDay()+6)%7)+weekOffset*7); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
  const prayerWeekStart = () => { const d=new Date();d.setHours(12,0,0,0);d.setDate(d.getDate()-((d.getDay()+2)%7)+rewardWeekOffset*7);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
  const dayLabel = value => new Date(value + 'T12:00:00').toLocaleDateString('ar-SY-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'short' });
  const size = n => n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} ك.ب` : `${(n / 1024 / 1024).toFixed(1)} م.ب`;
  const weekdays = [['0', 'أحد'], ['1', 'إثنين'], ['2', 'ثلاثاء'], ['3', 'أربعاء'], ['4', 'خميس'], ['5', 'جمعة'], ['6', 'سبت']];
  let gid = '', data = null, materials = [], tasks = [], daily = [], weekly = null, weeklyReport = null, rewards = null, coursesData = null, rewardMode = 'overview', resultsMetric = 'stars', selectedResult = '', canManage = false, busy = false, editingTask = null, alertsAt = 0, alertsBusy = false, weekOffset = 0, rewardWeekOffset = 0, weekMember = '', weekSubject = '', reminder = { enabled: true, time: '18:00' }, reminderBusy = false;
  function celebrateStar() {
    const old = document.querySelector('.fam-star-celebration'); if (old) old.remove();
    const toast = document.createElement('div'); toast.className = 'fam-star-celebration'; toast.setAttribute('role', 'status');
    toast.innerHTML = '<span class="fam-star-icon" aria-hidden="true">⭐</span><span><b>مبروك! كسبت نجمة</b><small>استمر، إنجازك عم يكبر</small></span>';
    document.body.append(toast); setTimeout(() => toast.remove(), 3500);
  }
  function notice(message) {
    document.querySelector('.fam-inline-notice')?.remove();
    const item = document.createElement('div'); item.className = 'fam-inline-notice'; item.setAttribute('role', 'alert');
    const icon = document.createElement('span'); icon.textContent = '!'; icon.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span'); label.textContent = message;
    item.append(icon, label); document.body.append(item);
    setTimeout(() => item.remove(), 4500);
  }
  function confirmAction(message) {
    return new Promise(resolve => {
      const dialog = document.createElement('dialog'); dialog.className = 'sheet fam-confirm-dialog';
      const form = document.createElement('form'); form.method = 'dialog';
      const title = document.createElement('h2'); title.textContent = 'تأكيد الحذف';
      const description = document.createElement('p'); description.className = 'muted'; description.textContent = message;
      const actions = document.createElement('div'); actions.className = 'fc-row';
      actions.innerHTML = '<button class="btn" value="delete">احذف</button><button class="btn ghost" value="cancel">إلغاء</button>';
      form.append(title, description, actions); dialog.append(form); document.body.append(dialog);
      dialog.addEventListener('close', () => { const approved = dialog.returnValue === 'delete'; dialog.remove(); resolve(approved); }, { once: true });
      dialog.showModal();
    });
  }

  const style = document.createElement('style');
  const foldState = new Map();
  style.textContent = `
    #g-family{display:grid;gap:28px;min-width:0}
    .fam-people-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:14px}
    .fam-people-grid .fam-stats{grid-template-columns:repeat(2,minmax(0,1fr))}
    .fam-person{border-radius:18px!important;align-content:start}
    .fam-star-celebration{position:fixed;z-index:90;top:24px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:14px;min-width:min(330px,90vw);padding:14px 20px;border:1px solid #e6c46c;border-radius:20px;background:#fff9e8;color:#403011;box-shadow:0 20px 55px #44320e35;animation:star-arrive .45s cubic-bezier(.16,1,.3,1) both}
    .fam-star-celebration small{display:block;color:#705b2a}.fam-star-icon{font-size:2.2rem;animation:star-spark .8s ease-out both}
    .fam-inline-notice{position:fixed;z-index:91;inset:auto 16px 24px auto;max-width:min(400px,calc(100vw - 32px));display:flex;align-items:center;gap:12px;padding:14px 18px;border:1px solid #e8b6a4;border-radius:16px;background:var(--surface);color:var(--ink);box-shadow:0 16px 40px #49302425;animation:family-panel-enter .24s ease both}
    .fam-inline-notice>span:first-child{width:26px;height:26px;display:grid;place-items:center;flex:none;border-radius:50%;background:#c64f35;color:white;font-weight:800}
    .fam-confirm-dialog{border:1px solid var(--line);border-radius:20px;padding:24px;max-width:min(420px,calc(100vw - 32px));background:var(--surface);color:var(--ink);box-shadow:0 24px 70px #112c2540}
    .fam-confirm-dialog::backdrop{background:#102e2573;backdrop-filter:blur(4px)}
    .fam-confirm-dialog form{display:grid;gap:14px}.fam-confirm-dialog h2{margin:0}.fam-confirm-dialog p{margin:0}
    #g-family [data-reward-panel]:not([hidden]){animation:family-panel-enter .3s cubic-bezier(.2,.8,.2,1) both}
    @keyframes family-panel-enter{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:translateY(0)}}
    @keyframes star-arrive{from{opacity:0;transform:translate(-50%,-24px) scale(.8)}to{opacity:1;transform:translate(-50%,0) scale(1)}}
    @keyframes star-spark{from{transform:rotate(-30deg) scale(.4)}60%{transform:rotate(15deg) scale(1.25)}to{transform:rotate(0) scale(1)}}
    @media(prefers-reduced-motion:reduce){.fam-star-celebration,.fam-star-icon,#g-family [data-reward-panel]:not([hidden]){animation:none}}
    .fam-person .g-av{border-radius:14px}
    .fam-overview{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:13px}
    .fam-overview div{padding:18px;background:var(--surface);border:1px solid var(--line);border-radius:17px}
    .fam-overview span{display:block;color:var(--muted);font-size:.84rem}
    .fam-overview strong{display:block;font-size:1.75rem;margin-top:8px;font-variant-numeric:tabular-nums}
    .fam-compose{border:1px solid var(--line);border-radius:13px;padding:12px 16px;background:var(--surface)}
    .fam-compose>summary{cursor:pointer;font-weight:700;color:var(--accent-ink);min-height:28px}
    .fam-compose .fam-task-form{margin-top:16px;border:0;padding:0;box-shadow:none}
    .fam-week-day{padding:16px;background:var(--surface);border:1px solid var(--line);border-radius:16px;align-content:start}
    .fam-week-day.is-today{background:var(--soft);border-color:var(--accent)}
    .fam-week-day .card{border:0;border-bottom:1px solid var(--line);border-radius:0;background:transparent;box-shadow:none;padding-inline:0}
    .fam-week-day h4{color:var(--accent-ink)}
    .fam-section{min-width:0}
    .fam-status{min-height:40px}
    @media(min-width:1050px){.fam-week-days{grid-template-columns:repeat(2,minmax(0,1fr))}.fam-week-day:last-child{grid-column:1/-1}}
    @media(max-width:600px){.fam-overview{grid-template-columns:repeat(2,minmax(0,1fr))}.fam-overview div{padding:14px}}
    .fam-section{display:grid;gap:10px}
    details.fam-fold{display:block;border-top:1px solid var(--line);padding-top:16px}
    .fam-fold>summary{display:flex;align-items:center;gap:12px;cursor:pointer;list-style:none;min-height:44px}
    .fam-fold>summary::-webkit-details-marker{display:none}
    .fam-fold>summary:after{content:'';width:8px;height:8px;flex:none;border-inline-end:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(45deg);margin-inline-end:4px;transition:transform .18s}
    .fam-fold[open]>summary:after{transform:rotate(225deg)}
    .fam-fold>summary .fam-head{flex:1;min-width:0}
    .fam-fold-body{display:grid;gap:14px;padding-block:12px 4px;min-width:0}
    .fam-jumps{display:flex;gap:8px;flex-wrap:wrap}
    .fam-jumps button{border:1px solid var(--line);background:linear-gradient(180deg,var(--surface),var(--raised));color:var(--accent-ink);padding:8px 14px;border-radius:12px;min-height:42px;box-shadow:inset 0 1px 0 #ffffff70,0 3px 0 color-mix(in srgb,var(--ink) 12%,var(--line))}
    #g-family nav.fam-jumps.fam-primary-nav,#g-family nav.fam-jumps.fam-section-nav{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;padding:0;border:0;background:transparent}
    #g-family nav.fam-jumps.fam-primary-nav button,#g-family nav.fam-jumps.fam-section-nav button{display:flex;align-items:center;justify-content:center;min-height:58px;padding:10px 12px;border:1px solid var(--line);border-radius:16px;background:linear-gradient(180deg,var(--surface),var(--raised));color:var(--ink);box-shadow:inset 0 1px 0 #ffffff80,0 4px 0 color-mix(in srgb,var(--ink) 12%,var(--line)),0 12px 18px -12px var(--ink);font-weight:800;line-height:1.35;text-align:center;transition:transform .16s,box-shadow .16s}
    #g-family nav.fam-jumps.fam-primary-nav button[aria-pressed=true]{border-color:var(--accent);background:linear-gradient(180deg,color-mix(in srgb,var(--accent) 80%,white),var(--accent));color:var(--on-accent);box-shadow:inset 0 1px 0 #ffffff60,0 4px 0 color-mix(in srgb,var(--accent) 55%,#07180f),0 12px 18px -12px var(--accent)}
    #g-family nav.fam-jumps.fam-primary-nav button:hover,#g-family nav.fam-jumps.fam-section-nav button:hover{border-color:var(--accent);transform:translateY(-2px)}
    #g-family nav.fam-jumps.fam-primary-nav button:active,#g-family nav.fam-jumps.fam-section-nav button:active{transform:translateY(3px);box-shadow:inset 0 2px 6px #0000001f,0 1px 0 var(--line)}
    @media(max-width:600px){#g-family nav.fam-jumps.fam-primary-nav,#g-family nav.fam-jumps.fam-section-nav{grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}#g-family nav.fam-jumps.fam-primary-nav button,#g-family nav.fam-jumps.fam-section-nav button{min-height:66px;padding:10px;font-size:.95rem}}
    .fam-profile{padding:14px;background:var(--surface);border:1px solid var(--line);border-radius:var(--r)}
    .fam-profile>summary{cursor:pointer;list-style:none;display:flex;align-items:center;justify-content:space-between;gap:12px;font-weight:600}
    .fam-profile>summary::-webkit-details-marker{display:none}
    .fam-profile>summary:after{content:'＋';color:var(--accent-ink);font-size:1.15rem}
    .fam-profile[open]>summary:after{content:'−'}
    .fam-profile-body{display:grid;gap:10px;margin-top:12px}
    .fam-head{display:flex;align-items:center;justify-content:space-between;gap:10px}
    .fam-head h3{margin:0;font-size:1.04rem}
    .fam-note{font-size:.82rem;color:var(--muted);line-height:1.7;margin:0}
    .fam-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
    .fam-form label,.fam-upload label{display:flex;flex-direction:column;gap:5px;font-size:.8rem;color:var(--muted);min-width:0}
    .fam-form .wide{grid-column:1/-1}
    .fam-share{display:flex!important;flex-direction:row!important;align-items:flex-start;gap:10px!important;padding:12px;border-radius:12px;background:var(--raised);color:var(--ink)!important;line-height:1.55}
    .fam-share input{width:20px;height:20px;flex:none;accent-color:var(--accent);margin-top:2px}
    .fam-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
    .fam-members{display:grid;gap:8px}
    .fam-wallet{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
    .fam-result-toggle{display:flex;gap:8px;flex-wrap:wrap}.fam-result-toggle button[aria-pressed="true"]{background:var(--accent);color:var(--on-accent);border-color:var(--accent)}
    .fam-result-list{display:grid;gap:10px}.fam-result-row{display:grid;grid-template-columns:minmax(90px,1fr) minmax(100px,3fr) auto;gap:12px;align-items:center;width:100%;text-align:start;border:1px solid var(--line);border-radius:16px;background:var(--surface);color:inherit;padding:12px;cursor:pointer}
    .fam-result-row[aria-pressed="true"]{border-color:var(--accent);background:var(--soft)}.fam-result-row:hover{border-color:var(--accent)}
    .fam-result-bar{height:13px;border-radius:999px;background:var(--raised);overflow:hidden}.fam-result-bar i{display:block;height:100%;border-radius:inherit;background:var(--accent);transition:width .25s ease}
    .fam-result-ring{width:54px;height:54px;display:grid;place-items:center;border-radius:50%;background:conic-gradient(var(--accent) calc(var(--pct)*1%),var(--raised) 0);position:relative;font-size:.75rem;font-weight:800}.fam-result-ring:before{content:"";position:absolute;inset:5px;border-radius:50%;background:var(--surface)}.fam-result-ring b{position:relative}
    .fam-result-list{grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr))}.fam-result-row{grid-template-columns:auto minmax(0,1fr) auto;grid-template-rows:auto auto;gap:12px;padding:17px;border-radius:20px;box-shadow:0 12px 25px #123b2517;transition:transform .2s,box-shadow .2s}.fam-result-row:hover{transform:translateY(-3px);box-shadow:0 18px 34px #123b2524}.fam-result-avatar{width:46px;height:46px;display:grid;place-items:center;border-radius:15px;background:var(--soft);color:var(--accent-ink);font-weight:800}.fam-result-row>span:nth-child(2){min-width:0}.fam-result-row .fam-result-bar{grid-column:1/-1;grid-row:2;height:10px}.fam-result-row .fam-result-ring{grid-column:3;grid-row:1}.fam-result-row .fam-result-detail{grid-column:1/-1;grid-row:3;padding:10px;border-radius:10px;background:var(--raised);font-size:.82rem}.fam-result-row[aria-pressed=true]{box-shadow:0 0 0 2px var(--accent),0 18px 34px #123b2524}.fam-reward-notice{display:block;width:100%;margin-bottom:12px;padding:14px 18px;text-align:start;border:1px solid var(--accent);border-radius:16px;background:var(--soft);color:var(--accent-ink);font-weight:800;cursor:pointer}
    .fam-course-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr));gap:12px}.fam-course-card{min-width:0}.fam-course-lesson{display:grid;gap:8px;padding:12px 0;border-top:1px solid var(--line)}.fam-course-lesson form{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px}
    .fam-chip{display:inline-flex;align-items:center;padding:5px 9px;border-radius:999px;background:var(--soft);color:var(--accent-ink);font-size:.77rem;white-space:nowrap}
    .fam-course-notice{display:block;width:100%;text-align:start;border:1px solid var(--accent);border-radius:14px;padding:12px 15px;background:var(--soft);color:var(--accent-ink);font-weight:700;cursor:pointer}
    @media(max-width:600px){.fam-result-list{grid-template-columns:1fr}.fam-result-row{grid-template-columns:auto minmax(0,1fr) auto;gap:10px;padding:14px}.fam-result-ring{width:46px;height:46px}.fam-course-lesson form{grid-template-columns:1fr}}
    .fam-rank{display:grid;place-items:center;flex:0 0 34px;height:34px;border-radius:50%;background:var(--soft);color:var(--accent-ink)}
    .fam-wallet>div{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:14px}
    .fam-wallet small{display:block;color:var(--muted)}.fam-wallet b{font-size:1.55rem;font-variant-numeric:tabular-nums}
    .fam-prayer-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}
    .fam-prayer{display:grid;gap:7px;padding:10px;border:1px solid var(--line);border-radius:14px;background:var(--surface);text-align:center;min-width:0}
    .fam-prayer[data-done="true"]{background:var(--soft);border-color:var(--accent)}
    .fam-schedule-grid{display:grid;gap:10px;overflow:auto}.fam-schedule-day{display:grid;grid-template-columns:110px repeat(5,minmax(100px,1fr));gap:7px;align-items:end;min-width:700px}
    .fam-schedule-day label{display:grid;gap:4px;font-size:.73rem;color:var(--muted)}
    .fam-reward-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 0;border-bottom:1px solid var(--line)}
    @media(max-width:600px){.fam-wallet{grid-template-columns:repeat(3,minmax(0,1fr))}.fam-wallet>div{padding:10px 7px}.fam-wallet b{font-size:1.1rem}.fam-prayer-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}

    .fam-task-form{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;align-items:end}
    .fam-task-form label{display:flex;flex-direction:column;gap:5px;font-size:.8rem;color:var(--muted);min-width:0}
    .fam-task-form .task-title{grid-column:span 2}
    .fam-task-form .steps-field{grid-column:1/-1}
    .fam-repeat-days{grid-column:1/-1;display:flex;gap:6px;flex-wrap:wrap}
    .fam-repeat-days label{display:flex;align-items:center;gap:5px;border:1px solid var(--line);border-radius:999px;padding:6px 9px;color:var(--ink);font-size:.77rem}
    .fam-task-row{display:flex;align-items:center;gap:10px;padding:12px;min-width:0}
    .fam-task-row .b{flex:1;min-width:0;display:grid;gap:3px}
    .fam-task-row .b b{overflow-wrap:anywhere}
    .fam-task-row .b small{color:var(--muted);font-size:.77rem}
    .fam-task-row.done{opacity:.68}
    .fam-task-row.done .b b{text-decoration:line-through}
    .fam-task-actions{display:flex;gap:5px;flex-wrap:wrap}
    .fam-task-meta{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
    .fam-type{font-size:.72rem;color:var(--accent-ink);background:var(--raised);border-radius:999px;padding:2px 8px}
    .fam-status{max-width:130px;padding:6px 8px;border:1px solid var(--line);border-radius:9px;background:var(--surface);color:var(--ink);font:inherit;font-size:.78rem}
    .fam-steps{display:grid;gap:5px;margin:6px 0 0;padding:0;list-style:none}
    .fam-step{display:flex;align-items:center;gap:7px;color:var(--muted);font-size:.8rem}
    .fam-step input{accent-color:var(--accent);width:17px;height:17px}
    .fam-step.done{text-decoration:line-through;opacity:.7}
    .fam-week-tools{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
    .fam-week-filters{display:flex;gap:7px;flex-wrap:wrap}
    .fam-week-days{display:grid;gap:9px}
    .fam-week-day{display:grid;gap:7px}
    .fam-week-day h4{margin:0;font-size:.9rem}
    .fam-report{display:grid;gap:8px}
    .fam-report-row{display:grid;grid-template-columns:minmax(95px,1.3fr) repeat(5,minmax(52px,1fr));gap:7px;align-items:center;padding:9px 10px}
    .fam-report-row b{overflow-wrap:anywhere;font-size:.84rem}
    .fam-report-row span{text-align:center;font-size:.78rem;font-variant-numeric:tabular-nums}
    .fam-report-head{color:var(--muted);font-size:.7rem}
    .fam-report-scroll{overflow-x:auto}
    .fam-reminder-form{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:12px;background:var(--raised);border-radius:12px}
    fieldset.fam-reminder-form{border:1px solid var(--line);margin:0}
    .fam-reminder-form label{display:flex;align-items:center;gap:8px}
    .fam-reminder-form input[type=checkbox]{accent-color:var(--accent);width:18px;height:18px}
    .nextout .b{border:0;background:none;color:inherit;text-align:start;padding:0;font:inherit}
    .fam-person{padding:14px;display:grid;gap:10px}
    .fam-person-head{display:flex;align-items:center;gap:10px;min-width:0}
    .fam-person .g-av{width:38px;height:38px}
    .fam-stars{display:inline-flex;align-items:center;gap:4px;padding:5px 9px;border-radius:999px;background:color-mix(in srgb,var(--accent) 15%,var(--raised));font-size:.82rem;white-space:nowrap}
    .fam-daily-list{display:grid;gap:7px}
    .fam-daily-entry{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center;padding:11px 12px}
    .fam-daily-entry b{display:block;overflow-wrap:anywhere}
    .fam-daily-entry small{display:block;color:var(--muted);font-size:.78rem;line-height:1.55}
    .fam-person-title{min-width:0;flex:1}
    .fam-person-title b{display:block;overflow-wrap:anywhere}
    .fam-person-title small,.fam-file-meta{color:var(--muted);font-size:.78rem}
    .fam-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px}
    .fam-stat{background:var(--sunk);border-radius:11px;padding:9px;min-width:0}
    .fam-stat b{display:block;font-size:1.05rem;font-variant-numeric:tabular-nums}
    .fam-stat small{display:block;color:var(--muted);font-size:.72rem;line-height:1.4}
    .fam-files{display:grid;gap:7px}
    .fam-file{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center;padding:11px 12px}
    .fam-file b{display:block;overflow-wrap:anywhere}
    .fam-file .fam-file-meta{display:block;overflow-wrap:anywhere}
    .fam-file-actions{display:flex;gap:6px;align-items:center}
    .fam-file-actions a{font-size:.8rem}
    .fam-upload{display:grid;grid-template-columns:1fr 1fr;gap:9px;align-items:end}
    .fam-upload .filepick{grid-column:1/-1}
    .fam-upload input[type=file]{font:inherit;color:var(--muted);font-size:.8rem;max-width:100%}
    .fam-err{color:var(--warn);font-size:.82rem;min-height:1.2em}
    .fam-empty{padding:13px;border:1px dashed var(--line);border-radius:12px;color:var(--muted);font-size:.85rem}
    @media(max-width:700px){.fam-task-form{grid-template-columns:1fr 1fr}.fam-task-form .task-title{grid-column:1/-1}}
    @media(max-width:700px){.fam-report-row{min-width:540px}}
    @media(max-width:560px){.fam-form{grid-template-columns:1fr}.fam-form .wide{grid-column:auto}.fam-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.fam-upload{grid-template-columns:1fr}.fam-upload .filepick{grid-column:auto}.fam-file{grid-template-columns:1fr}.fam-file-actions{justify-content:flex-start}.fam-task-form{grid-template-columns:1fr}.fam-task-form .task-title,.fam-task-form .steps-field{grid-column:auto}.fam-task-row{flex-wrap:wrap}.fam-task-actions{width:100%;padding-inline-start:34px}.fam-daily-entry{grid-template-columns:1fr}.fam-report-row{min-width:540px}}
  `;
  document.head.appendChild(style);

  function summaryView(s) {
    return `<div class="fam-stats">
      <div class="fam-stat"><b>${nfmt(s.days)}</b><small>أيام فعّالة · آخر أسبوع</small></div>
      <div class="fam-stat"><b>${nfmt(s.minutes)}</b><small>دقيقة تركيز</small></div>
      <div class="fam-stat"><b>${nfmt(s.openTasks)}</b><small>مهام مفتوحة · ${nfmt(s.overdueTasks)} متأخرة</small></div>
      <div class="fam-stat"><b>${nfmt(s.examsSoon)}</b><small>امتحانات خلال أسبوع</small></div>
    </div><p class="fam-note">${nfmt(s.courses)} مواد · آخر مزامنة: ${date(s.updatedAt)}</p>`;
  }

  function taskSection() {
    const selectedDays = new Set(String(editingTask?.repeat_days || '').split(',').filter(Boolean));
    const form = canManage ? `<form class="fam-task-form card" data-task-form>
      <label class="task-title">المهمة أو الموعد<input class="field" name="title" maxlength="40" value="${esc(editingTask?.title || '')}" placeholder="مثلاً: امتحان قواعد البيانات" required></label>
      <label>الفرد<select class="field" name="assigned_to" required>${data.members.map(m => `<option value="${m.id}" ${(editingTask?.assigned_to || data.members.find(x => !x.self)?.id || data.me) === m.id ? 'selected' : ''}>${esc(m.name)}${m.self ? ' · أنا' : ''}</option>`).join('')}</select></label>
      <label>النوع<select class="field" name="task_type"><option value="task" ${(!editingTask?.task_type || editingTask.task_type === 'task') ? 'selected' : ''}>مهمة</option><option value="assignment" ${editingTask?.task_type === 'assignment' ? 'selected' : ''}>واجب / مشروع</option><option value="exam" ${editingTask?.task_type === 'exam' ? 'selected' : ''}>امتحان</option><option value="habit" ${editingTask?.task_type === 'habit' ? 'selected' : ''}>عادة</option></select></label>
      <label>المادة<input class="field" name="subject" maxlength="60" value="${esc(editingTask?.subject || '')}" placeholder="رياضيات"></label>
      <label><span data-due-label>${editingTask?.repeat_rule && editingTask.repeat_rule !== 'once' ? 'تبدأ بتاريخ' : 'الموعد أو الاستحقاق'}</span><input class="field" name="due_date" type="date" value="${esc(editingTask?.start_date || editingTask?.due_date || today())}" required></label>
      <label>التكرار<select class="field" name="repeat_rule"><option value="once" ${!editingTask?.repeat_rule || editingTask.repeat_rule === 'once' ? 'selected' : ''}>مرة واحدة</option><option value="daily" ${editingTask?.repeat_rule === 'daily' ? 'selected' : ''}>كل يوم · عادة</option><option value="weekdays" ${editingTask?.repeat_rule === 'weekdays' ? 'selected' : ''}>أيام محددة</option></select></label>
      <fieldset class="fam-repeat-days" data-repeat-days ${editingTask?.repeat_rule === 'weekdays' ? '' : 'hidden'}><legend class="fam-note">أيام العادة</legend>${weekdays.map(([v, label]) => `<label><input type="checkbox" name="repeat_days" value="${v}" ${selectedDays.has(v) ? 'checked' : ''}>${label}</label>`).join('')}</fieldset>
      <label class="steps-field">خطوات صغيرة · خطوة بكل سطر<textarea class="field" name="steps" rows="3" maxlength="1200" placeholder="افهم المطلوب&#10;حلّ الأسئلة&#10;راجع الإجابات">${esc((editingTask?.steps || []).map(s => s.title).join('\n'))}</textarea></label>
      <div class="fam-actions"><button class="btn" type="submit">${editingTask ? 'احفظ التعديل' : 'أضف للخطة'}</button>${editingTask ? '<button class="golink" type="button" data-task-cancel>إلغاء</button>' : ''}</div>
      <span class="fam-err" data-task-error role="status"></span></form>` : '';
    const typeName = { task: 'مهمة', assignment: 'واجب', exam: 'امتحان', habit: 'عادة' };
    const row = (t, dateValue = t.instance_date || t.due_date) => {
      const recurring = t.repeat_rule && t.repeat_rule !== 'once';
      const late = !recurring && t.status !== 'done' && t.due_date < today();
      const schedule = t.repeat_rule === 'daily' ? 'عادة يومية' : t.repeat_rule === 'weekdays' ? `عادة · ${t.repeat_days.split(',').map(d => weekdays.find(x => x[0] === d)?.[1]).filter(Boolean).join('، ')}` : '';
      const dueText = recurring ? (t.status === 'done' ? 'اكتملت' : dateValue === today() ? 'مطلوبة اليوم' : `الموعد ${dayLabel(dateValue)}`) : t.status === 'done' ? `اكتملت ${date(t.completed_at)}` : late ? `متأخرة · ${dayLabel(t.due_date)}` : `الموعد ${dayLabel(t.due_date)}`;
      const assigned = canManage ? ` · لـ ${esc(t.assignee)}` : '';
      const stepProgress = t.steps?.length ? ` · ${nfmt(t.steps.filter(s => s.completed_at).length)}/${nfmt(t.steps.length)} خطوات` : '';
      const managerActions = canManage ? `<div class="fam-task-actions"><button class="mini" data-task-edit="${t.id}">تعديل</button><button class="mini weak" data-task-delete="${t.id}">حذف</button></div>` : '';
      const status = recurring ? `<button class="mini" data-task-toggle="${t.id}" data-date="${dateValue}" data-status="${t.status}" ${dateValue > today() ? 'disabled title="بتقدر تعلّمها بيومها"' : ''}>${t.status === 'done' ? 'تمت ✓' : 'علّمها تمت'}</button>` : `<select class="fam-status" data-task-status="${t.id}" data-date="${dateValue}" aria-label="حالة ${esc(t.title)}"><option value="open" ${t.status === 'open' ? 'selected' : ''}>قادم</option><option value="in_progress" ${t.status === 'in_progress' ? 'selected' : ''}>قيد الدراسة</option><option value="done" ${t.status === 'done' ? 'selected' : ''}>مكتمل</option></select>`;
      const steps = (t.steps || []).length ? `<ul class="fam-steps">${t.steps.map(s => `<li class="fam-step ${s.completed_at ? 'done' : ''}"><input type="checkbox" data-step-toggle="${t.id}" data-step-id="${s.id}" ${s.completed_at ? 'checked' : ''} aria-label="${s.completed_at ? 'أعد فتح' : 'أنجز'} ${esc(s.title)}"><span>${esc(s.title)}</span></li>`).join('')}</ul>` : '';
      return `<article class="card fam-task-row ${t.status === 'done' ? 'done' : ''}"><div class="b"><div class="fam-task-meta"><span class="fam-type">${typeName[t.task_type] || 'مهمة'}</span><b>${esc(t.title)}</b>${recurring ? `<small class="g-role admin">${esc(schedule)}</small>` : ''}</div><small>${[t.subject, dueText].filter(Boolean).join(' · ')}${assigned}${stepProgress}</small>${steps}</div>${status}${managerActions}</article>`;
    };
    const allWeekTasks = (weekly?.days || []).flatMap(d => d.tasks.map(t => ({ ...t, _date: d.date })));
    const weekSubjects = [...new Set(allWeekTasks.map(t => t.subject).filter(Boolean))].sort((a,b) => a.localeCompare(b, 'ar'));
    const memberFilter = canManage ? `<select class="field" data-week-member aria-label="فلترة حسب الفرد"><option value="">كل الأفراد</option>${data.members.map(m => `<option value="${m.id}" ${weekMember === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select>` : '';
    const subjectFilter = `<select class="field" data-week-subject aria-label="فلترة حسب المادة"><option value="">كل المواد</option>${weekSubjects.map(s => `<option value="${esc(s)}" ${weekSubject === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>`;
    const days = weekly?.days || [];
    const weekView = days.map(day => {
      const visible = day.tasks.filter(t => {
        return (!weekMember || t.assigned_to === weekMember) && (!weekSubject || t.subject === weekSubject);
      });
      return `<section class="fam-week-day ${day.date === today() ? 'is-today' : ''}"><h4>${dayLabel(day.date)}${day.date === today() ? ' · اليوم' : ''} <span class="note">${nfmt(visible.length)}</span></h4><div class="fam-members">${visible.map(t => row(t, day.date)).join('') || '<p class="fam-empty">ما في مواعيد</p>'}</div></section>`;
    }).join('');
    const report = canManage && weeklyReport ? `<section class="fam-section"><div class="fam-head"><h3>ملخص الأسبوع للعيلة</h3><span class="note">${dayLabel(weeklyReport.start)} – ${dayLabel(weeklyReport.end)}</span></div><p class="fam-note">يشمل المهام العائلية. أرقام الدراسة تظهر فقط للي وافقوا يشاركوا سجلهم اليومي.</p><div class="fam-report-scroll"><div class="fam-report"><div class="fam-report-row fam-report-head"><b>الفرد</b><span>مهام أُنجزت</span><span>متأخرة</span><span>إنجازات العادات</span><span>أيام دراسة</span><span>دقائق</span></div>${weeklyReport.rows.map(m => `<div class="card fam-report-row"><b>${esc(m.name)}</b><span>${nfmt(m.tasksCompleted)} / ${nfmt(m.tasksDue)}</span><span>${nfmt(m.overdue)}</span><span>${nfmt(m.routineCheckins)}</span><span>${m.studyShared ? nfmt(m.studyDays) : 'خاص'}</span><span>${m.studyShared ? nfmt(m.studyMinutes) : 'خاص'}</span></div>`).join('')}</div></div></section>` : '';
    return `<section class="fam-section"><div class="fam-head"><h3>خطة العيلة</h3><span class="note">${nfmt(tasks.filter(t => t.status !== 'done' && t.scheduled_today !== false).length)} مطلوب اليوم</span></div>
      <p class="fam-note">واجبات وامتحانات وعادات كل فرد. التقدم الدراسي الخاص ما بيظهر للمشرف إلا بموافقتك.</p>
      ${form ? `<details class="fam-compose" ${editingTask ? 'open' : ''}><summary>${editingTask ? 'تعديل المهمة' : 'إضافة مهمة أو امتحان'}</summary>${form}</details>` : ''}<div class="fam-week-tools"><div class="fam-week-filters">${memberFilter}${subjectFilter}</div><div class="fam-actions"><button class="mini" data-week-nav="-1" aria-label="الأسبوع السابق">السابق</button><span class="note">${weekly ? `${dayLabel(weekly.start)} – ${dayLabel(weekly.end)}` : 'عم يحمّل الأسبوع…'}</span><button class="mini" data-week-nav="1" aria-label="الأسبوع التالي">التالي</button><button class="mini" data-week-nav="0">هذا الأسبوع</button></div></div>
      <div class="fam-week-days">${weekView || '<div class="fam-empty">عم يحمّل مواعيد الأسبوع…</div>'}</div>${report}</section>`;
  }

  function renderRewardsPanel() {
    if(!rewards)return '<p class="fam-empty">عم يحمّل رصيد النجوم…</p>';
    const names={fajr:'الفجر',dhuhr:'الظهر',asr:'العصر',maghrib:'المغرب',isha:'العشاء'};
    const prayerMap=new Map((rewards.schedule||[]).map(x=>[x.study_date+':'+x.prayer,x]));
    const logMap=new Map((rewards.prayers||[]).map(x=>[x.study_date+':'+x.prayer,x]));
    const start=rewards.weekStart,days=Array.from({length:7},(_,i)=>new Date(Date.parse(start+'T00:00:00Z')+i*864e5).toISOString().slice(0,10));
    const defaults={fajr:['05:00',30],dhuhr:['12:00',25],asr:['15:15',25],maghrib:['18:00',25],isha:['19:30',25]};
    const prayerCards=names?Object.entries(names).map(([p,label])=>{const record=logMap.get(today()+':'+p),entry=prayerMap.get(today()+':'+p);return `<div class="fam-prayer" data-done="${!!record}"><b>${label}</b><small>${entry?`الأذان ${esc(entry.adhan_time)} · ${entry.grace_minutes} د`: 'ما تحدد وقتها'}</small>${record?`<span>${record.on_time?'حاضر ✓':'تسجّلت'}</span>`:`<button class="mini" data-prayer-log="${p}" ${!entry?'disabled':''}>سجّل الصلاة</button>`}</div>`}).join(''):'';
    const scheduleForm=rewards.canManage?`<details class="fam-compose"><summary>إعداد أوقات الصلاة للأسبوع</summary><p class="fam-note">الفجر افتراضياً 30 دقيقة، وباقي الصلوات 25 دقيقة. عدّل الوقت والمهلة لكل يوم إذا لزم.</p><form data-prayer-schedule-form><input type="hidden" name="start" value="${start}"><div class="fam-schedule-grid">${days.map((day,i)=>`<div class="fam-schedule-day"><b>${dayLabel(day)}</b>${Object.entries(names).map(([p,label])=>{const v=prayerMap.get(day+':'+p);return `<label>${label}<input class="field" type="time" name="${i}_${p}_time" value="${esc(v?.adhan_time||defaults[p][0])}" required><input class="field" type="number" min="0" max="60" name="${i}_${p}_grace" value="${Number(v?.grace_minutes??defaults[p][1])}" aria-label="مهلة ${label} بالدقائق"></label>`}).join('')}</div>`).join('')}</div><button class="btn" type="submit">احفظ جدول الأسبوع</button><span class="fam-err" data-prayer-schedule-error role="status"></span></form></details>`:'';
    const items=(rewards.items||[]).map(item=>`<div class="fam-reward-row"><span><b>${esc(item.title)}</b><small class="fam-note">${nfmt(item.stars)} نجمة · ${item.reward_type==='gift'?'هدية عشوائية':item.reward_type==='cash'?'كاش':'رصيد'}</small></span><button class="mini" data-reward-item="${item.id}" ${rewards.balance<item.stars?'disabled':''}>اطلبها</button></div>`).join('')||'<p class="fam-empty">المتجر لسا فاضي؛ المشرف بيضيف المكافآت هون.</p>';
    const requests=(rewards.requests||[]).map(r=>`<div class="fam-reward-row"><span><b>${esc(r.name||'طلبك')} · ${esc(r.title)}</b><small class="fam-note">${nfmt(r.stars)} نجمة · ${r.amount_syp?nfmt(r.amount_syp)+' ليرة سورية جديدة':''} · ${r.status==='pending'?'بانتظار الموافقة':r.status==='approved'?'تمت الموافقة':'مرفوض'}</small></span>${rewards.canManage&&r.status==='pending'?`<span class="fam-actions"><button class="mini" data-reward-resolve="approved" data-request-id="${r.id}">وافق</button><button class="mini weak" data-reward-resolve="denied" data-request-id="${r.id}">ارفض</button></span>`:''}</div>`).join('')||'<p class="fam-empty">ما في طلبات مكافآت.</p>';
    return `<section class="fam-section"><div class="fam-head"><h3>النجوم والمتجر</h3><div class="fam-actions"><button class="mini" data-reward-week="-1" aria-label="الأسبوع السابق">السابق</button><span class="note">${dayLabel(start)} – ${dayLabel(rewards.weekEnd)}</span><button class="mini" data-reward-week="1" aria-label="الأسبوع التالي">التالي</button><button class="mini" data-reward-week="0">هذا الأسبوع</button></div></div><div class="fam-wallet"><div><small>رصيدك</small><b>${nfmt(rewards.balance)} ⭐</b></div><div><small>كسبت اليوم</small><b>${nfmt(rewards.earnedToday)} / 5</b></div><div><small>قيمة النجمة</small><b>10 ل.س</b></div></div><h3>صلوات اليوم</h3><div class="fam-prayer-grid">${prayerCards}</div>${scheduleForm}<h3>المتجر</h3><div class="fam-members">${items}</div><details class="fam-compose"><summary>اطلب كاش أو رصيد</summary><form class="fam-reward-form" data-cash-request><label>النوع<select class="field" name="reward_type"><option value="cash">كاش</option><option value="credit">رصيد</option></select></label><label>عدد النجوم<input class="field" type="number" name="stars" min="1" max="${Math.max(1,rewards.balance)}" value="1" required></label><label>الاسم أو توضيح<input class="field" name="title" maxlength="80" placeholder="اختياري"></label><button class="btn" type="submit" ${rewards.balance<1?'disabled':''}>أرسل الطلب · ${nfmt(rewards.balance)} متاح</button><span class="fam-err" data-reward-error role="status"></span></form></details>${rewards.canManage?`<details class="fam-compose"><summary>أضف مكافأة للمتجر</summary><form class="fam-reward-form" data-add-reward><label>اسم المكافأة<input class="field" name="title" maxlength="80" placeholder="مثلاً: هدية عشوائية" required></label><label>النوع<select class="field" name="reward_type"><option value="gift">هدية عشوائية</option><option value="cash">كاش</option><option value="credit">رصيد</option></select></label><label>الكلفة بالنجوم<input class="field" name="stars" type="number" min="1" max="100" value="5" required></label><button class="btn" type="submit">أضف للمتجر</button><span class="fam-err" data-add-reward-error role="status"></span></form></details>`:''}<h3>طلبات المكافآت</h3><div>${requests}</div></section>`;
  }

  function renderResultsPanel() {
    if(!rewards)return '<p class="fam-empty">عم يحمّل نتائج الأسبوع…</p>';
    const list=[...(rewards.standings||[])],key=resultsMetric==='stars'?'earned_week':'prayers_on_time';list.sort((a,b)=>Number(b[key])-Number(a[key]));const max=Math.max(1,...list.map(m=>Number(m[key])));
    const rows=list.map((m,i)=>{const total=Number(m.prayers)||0,onTime=Number(m.prayers_on_time)||0,pct=total?Math.round(onTime*100/total):0,selected=selectedResult===m.id,ring=resultsMetric==='stars'?Math.round(Number(m.earned_week)*100/max):pct;return `<button class="fam-result-row" type="button" data-result-member="${m.id}" aria-pressed="${selected}"><span class="fam-result-avatar" aria-hidden="true">${esc((m.name||'?')[0])}</span><span><b>${i+1}. ${esc(m.name)}${m.id===data?.me?' · إنت':''}</b><small class="fam-note">${resultsMetric==='stars'?'نجوم هالأسبوع':'الصلاة بوقتها'}</small></span><span class="fam-result-bar" role="img" aria-label="${nfmt(m[key])}"><i style="width:${Math.round(Number(m[key])*100/max)}%"></i></span><span class="fam-result-ring" style="--pct:${ring}" aria-label="${resultsMetric==='stars'?nfmt(m.earned_week)+' نجمة':pct+'% صلاة بوقتها'}"><b>${resultsMetric==='stars'?nfmt(m.earned_week)+' ★':total?pct+'%':'—'}</b></span>${selected?`<span class="fam-result-detail">رصيد ${nfmt(m.balance)} ⭐ · صلوات بوقتها ${nfmt(onTime)} من ${nfmt(total)}</span>`:''}</button>`}).join('')||'<p class="fam-empty">ما في نتائج لسا.</p>';
    return `<section class="fam-section"><div class="fam-head"><h3>مقارنة ونتائج العيلة</h3><span class="note">${dayLabel(rewards.weekStart)} – ${dayLabel(rewards.weekEnd)}</span></div><p class="fam-note">بدّل بين النجوم والصلاة، واضغط على اسم لعرض تفاصيله.</p><div class="fam-result-toggle"><button class="mini" type="button" data-result-metric="stars" aria-pressed="${resultsMetric==='stars'}">النجوم المكتسبة</button><button class="mini" type="button" data-result-metric="prayers" aria-pressed="${resultsMetric==='prayers'}">الصلاة بوقتها</button></div><div class="fam-result-list">${rows}</div><details class="fam-compose"><summary>كيف بتنحسب النتائج؟</summary><p class="fam-note">النجوم من المهام والعادات وتسجيل الدراسة والصلاة ضمن حد أقصى 5 نجوم باليوم. الدائرة تعرض النجوم المكتسبة أو نسبة الصلاة بوقتها حسب المقارنة المختارة. الرصيد يشمل النجوم المكتسبة والمصروفة.</p></details></section>`;
  }

  function renderCoursesPanel(){
    if(!coursesData)return '<p class="fam-empty">عم نحمّل الكورسات…</p>';
    const statusName={pending:'طلبك عند المشرف',approved:'مقبول',denied:'الطلب السابق مرفوض، فيك تطلبه من جديد'};
    const cards=(coursesData.courses||[]).map(c=>{const state=c.enrolled?'<span class="fam-chip">مسجل بالكورس</span>':c.request?.status==='pending'?'<span class="fam-chip">بانتظار الموافقة</span>':`<button class="mini" type="button" data-course-request="${c.id}">اطلب الانضمام</button>`;
      const lessons=c.canViewLessons?`<details class="fam-compose"><summary>برنامج الكورس · ${c.lessons.length} دروس</summary>${c.lessons.map(l=>`<div class="fam-course-lesson"><b>${nfmt(l.position)}. ${esc(l.title)}</b>${l.description?`<small class="fam-note">${esc(l.description)}</small>`:''}${l.video_url?`<a href="${esc(l.video_url)}" target="_blank" rel="noopener noreferrer">افتح الفيديو</a>`:''}${coursesData.canManage?`<form data-course-lesson-save data-course-id="${c.id}" data-lesson-id="${l.id}"><input class="field" name="title" value="${esc(l.title)}" maxlength="120" required aria-label="عنوان الدرس"><input class="field" name="video_url" value="${esc(l.video_url)}" maxlength="500" type="url" placeholder="رابط الفيديو HTTPS" aria-label="رابط فيديو الدرس"><button class="mini" type="submit">احفظ</button></form>`:''}</div>`).join('')}${coursesData.canManage?`<form class="fam-course-lesson" data-course-lesson-add data-course-id="${c.id}"><label>أضف درس<input class="field" name="title" maxlength="120" placeholder="عنوان الدرس" required></label><label>رابط الفيديو (اختياري)<input class="field" name="video_url" maxlength="500" type="url" placeholder="https://…"></label><button class="mini" type="submit">أضف الدرس</button></form>`:''}</details>`:'';
      return `<article class="card fam-course-card"><div class="fam-head"><h3>${esc(c.title)}</h3>${state}</div><p class="fam-note">${esc(c.description)}</p>${c.request?`<small class="fam-note">${statusName[c.request.status]||''}</small>`:''}${lessons}</article>`;}).join('')||'<p class="fam-empty">ما في كورسات متاحة هلأ.</p>';
    const queue=(coursesData.requests||[]).map(r=>`<article class="fam-reward-row"><span><b>${esc(r.name)}</b><small class="fam-note">طلب ${esc(r.course_title)}</small></span><span class="fam-actions"><button class="mini" type="button" data-course-resolve="approved" data-course-request-id="${r.id}">اقبل</button><button class="mini weak" type="button" data-course-resolve="denied" data-course-request-id="${r.id}">ارفض</button></span></article>`).join('');
    return `<section class="fam-section"><div class="fam-head"><h3>كورسات متاحة ومقترحة</h3><span class="note">${coursesData.canManage&&coursesData.pendingCount?`${nfmt(coursesData.pendingCount)} طلب جديد`:''}</span></div><p class="fam-note">اختار كورس واطلبه. بعد موافقتي بينضاف برنامج الدروس لحسابك، والفيديوهات بضيفها أنا لكل درس.</p>${coursesData.canManage&&queue?`<details class="fam-compose" open><summary>طلبات الانضمام الجديدة · ${nfmt(coursesData.pendingCount)}</summary><div>${queue}</div></details>`:''}<div class="fam-course-grid">${cards}</div>${coursesData.canManage?`<details class="fam-compose"><summary>أضف كورس للعيلة</summary><form data-course-create class="fam-form"><label>اسم الكورس<input class="field" name="title" maxlength="100" required></label><label>وصف مختصر<input class="field" name="description" maxlength="400"></label><button class="btn" type="submit">أضف الكورس</button><span class="fam-err" data-course-error role="status"></span></form></details>`:''}</section>`;
  }

  function render() {
    const root = $('#g-family');
    if (!root || root.dataset.gid !== gid) return;
    root.querySelectorAll('details[data-family-fold]').forEach(el => foldState.set(gid + ':' + el.dataset.familyFold, el.open));
    if (!data) { root.innerHTML = '<p class="muted">عم يحمّل برنامج العيلة…</p>'; return; }
    const mine = data.members.find(m => m.self);
    const profile = mine?.profile || {};
    const level = ['school', 'certificate', 'bachelor', 'master', 'doctorate', 'other'];
    const levelName = { school: 'مدرسة', certificate: 'شهادة ثانوية', bachelor: 'جامعة · بكالوريوس', master: 'جامعة · ماجستير', doctorate: 'جامعة · دكتوراه', other: 'أخرى' };
    const isManager = ['owner', 'admin'].includes(mine?.role);
    const hasProfile = Boolean(profile.level || profile.year || profile.institution || profile.program || profile.subjects);
    const profileForm = mine ? `
      <details class="fam-profile" data-family-fold="profile" ${isManager ? '' : 'open'}>
        <summary>${isManager ? 'ملفي الدراسي · اختياري للمشرف' : 'ملفي الدراسي'}${isManager && hasProfile ? '<span class="note">معبّى</span>' : ''}</summary>
        <div class="fam-profile-body"><p class="fam-note">${isManager ? 'ما بتحتاج تعبيه لإدارة العيلة. إذا عبّيته، بتضل المشاركة بإيدك.' : 'ملخص التقدم بيظهر لأفراد العيلة تلقائياً، أما تفاصيل الملف الدراسي وسجل الدراسة فإلها إعدادات مشاركة مستقلة.'}</p>
        <form class="fam-form" data-family-form>
          <label>المرحلة<select class="field" name="level">${level.map(k => `<option value="${k}" ${profile.level === k ? 'selected' : ''}>${levelName[k]}</option>`).join('')}</select></label>
          <label>الصف أو السنة<input class="field" name="year" maxlength="30" value="${esc(profile.year)}" placeholder="مثلاً: بكالوريا أو سنة ثانية"></label>
          <label>المدرسة أو الجامعة<input class="field" name="institution" maxlength="100" value="${esc(profile.institution)}" placeholder="اسم المؤسسة"></label>
          <label>الاختصاص<input class="field" name="program" maxlength="100" value="${esc(profile.program)}" placeholder="مثلاً: هندسة معلوماتية"></label>
          <label class="wide">المواد<input class="field" name="subjects" maxlength="300" value="${esc(profile.subjects)}" placeholder="رياضيات، فيزياء، قواعد بيانات"></label>
          <label class="fam-share wide"><input type="checkbox" name="share_study" ${mine.shared ? 'checked' : ''} ${isManager ? '' : 'disabled'}><span><b>${isManager ? 'شارك ملخص تقدّمي مع العيلة' : 'ملخص تقدّمي ظاهر للعيلة'}</b><br><span class="fam-note">${isManager ? 'بيظهر عدد المواد والمهام المتأخرة والامتحانات القريبة وملخص الأسبوع. مشاركة المشرف اختيارية.' : 'مشاركة الملخص إلزامية لأفراد العيلة، وبتشمل أرقام الإنجاز والمهام والامتحانات بدون عناوين المهام أو الملاحظات.'}</span></span></label>
          <label class="fam-share wide"><input type="checkbox" name="share_profile" ${mine.profileShared ? 'checked' : ''}><span><b>شارك ملفي الدراسي</b><br><span class="fam-note">المرحلة والجامعة/المدرسة والاختصاص والمواد؛ مشاركة اختيارية ومستقلة عن ملخص التقدم.</span></span></label>
          <label class="fam-share wide"><input type="checkbox" name="share_daily" ${mine.shareDaily ? 'checked' : ''}><span><b>شارك سجل دراستي اليومي مع المشرفين</b><br><span class="fam-note">بيقدر مشرف العيلة يشوف المادة وشو درست والمدة. مشاركة منفصلة عن ملخص التقدّم، وبتقدر توقفها بأي وقت.</span></span></label>
          <fieldset class="fam-reminder-form wide" data-reminder-form><legend class="fam-note">تذكير مهامي داخل الموقع</legend><label><input type="checkbox" name="reminder_enabled" ${reminder.enabled ? 'checked' : ''}>ذكّرني بالمهام والواجبات القريبة</label><label>وقت التذكير<input class="field" type="time" name="reminder_time" value="${esc(reminder.time)}"></label><button class="mini" type="button" data-reminder-save ${reminderBusy ? 'disabled' : ''}>احفظ التذكير</button><span class="fam-err" data-reminder-error role="status"></span></fieldset>
          <div class="fam-actions wide"><button class="btn" type="submit" ${busy ? 'disabled' : ''}>احفظ ملفي</button><span class="fam-err" data-family-error role="status"></span></div>
        </form>
        </div></details>` : '';
    const people = data.members.map(m => {
      if (m.self) return '';
      const p = m.profile;
      const degree = p ? [levelName[p.level] || p.level, p.year, p.program, p.institution].filter(Boolean).join(' · ') : '';
      return `<article class="card fam-person"><div class="fam-person-head"><span class="g-av" style="background:${esc(m.color || '#8C96FF')}">${esc((m.name || '?').trim()[0])}</span><div class="fam-person-title"><b>${esc(m.name)}</b><small>${p ? esc(degree || 'ملف دراسي') : 'ما شارك ملفه الدراسي مع العيلة'}</small></div><span class="fam-stars" title="نجوم إنجاز المهام والعادات السابقة">⭐ ${nfmt(m.stars)}</span></div>
        ${p?.subjects ? `<p class="fam-note">المواد: ${esc(p.subjects)}</p>` : ''}
        ${m.summary ? summaryView({ ...m.summary, updatedAt: m.lastSync }) : ''}</article>`;
    }).join('');
    const ownRow = mine && !isManager ? `<article class="card fam-person"><div class="fam-person-head"><div class="fam-person-title"><b>تقدّمي</b><small>${mine.shared && mine.summary ? 'ملخص الأسبوع مشارك مع العيلة' : 'ملخص الأسبوع خاص'}</small></div><span class="fam-stars" title="نجوم إنجاز المهام والعادات السابقة">⭐ ${nfmt(mine.stars)}</span></div>${mine.shared && mine.summary ? summaryView({ ...mine.summary, updatedAt: mine.lastSync }) : ''}</article>` : '';
    const materialRows = materials.length ? materials.map(m => `<article class="card fam-file"><div><b>${esc(m.title)}</b><span class="fam-file-meta">${[m.subject, m.owner_name, date(m.created_at)].filter(Boolean).map(esc).join(' · ')}</span></div>${m.owner_id === data.me || ['owner', 'admin'].includes(mine?.role) ? `<button class="mini weak" data-material-delete="${esc(m.id)}">احذف الاسم</button>` : ''}</article>`).join('') : '<div class="fam-empty">أضف أسماء الملازم والمحاضرات هون، والملفات بترتبها لاحقاً.</div>';
    const dailyRows = daily.length ? daily.map(e => `<article class="card fam-daily-entry"><div><b>${esc(e.name)} · ${esc(e.subject || 'دراسة')}</b><small>${esc(e.activity)} · ${nfmt(e.minutes)} دقيقة · ${date(Date.parse(e.study_date + 'T00:00:00'))}</small></div>${e.user_id === data.me || canManage ? `<button class="mini weak" data-daily-delete="${esc(e.id)}">حذف</button>` : ''}</article>`).join('') : `<div class="fam-empty">${canManage ? 'ما في تسجيلات يومية ظاهرة بعد. بتظهر هون تسجيلات الأفراد اللي فعّلوا مشاركتها.' : 'ما سجلت دراسة اليوم بعد. سجّلها، والمشرف بيشوفها إذا فعّلت مشاركة السجل اليومي.'}</div>`;
    const dailySection = `<section class="fam-section"><div class="fam-head"><h3>${canManage ? 'التقدّم اليومي للعيلة' : 'تقدّمي اليومي'}</h3><span class="note">${nfmt(daily.length)} تسجيل</span></div>
      <p class="fam-note">${canManage ? 'بتظهر هون تسجيلاتك وتسجيلات الأفراد اللي وافقوا يشاركوها مع المشرفين.' : 'سجّل المادة والدرس والمدة. بتضل تسجيلاتك خاصة للمشرفين إلا إذا فعّلت المشاركة من ملفك الدراسي.'}</p>
      <form class="fam-upload card" data-daily-form>
        <label>المادة<input class="field" name="subject" maxlength="60" placeholder="رياضيات"></label>
        <label>شو درست اليوم؟<input class="field" name="activity" maxlength="240" placeholder="حلّيت مسائل الفصل الثالث" required></label>
        <label>المدة بالدقائق<input class="field" name="minutes" type="number" min="1" max="600" value="30" required></label>
        <label>التاريخ<input class="field" name="study_date" type="date" value="${today()}" required></label>
        <div class="fam-actions"><button class="btn" type="submit">سجّل دراستي</button></div><span class="fam-err" data-daily-error role="status"></span>
      </form><div class="fam-daily-list">${dailyRows}</div></section>`;
    const dueTasks = tasks.filter(t => t.scheduled_today !== false && t.status !== 'done');
    const overdue = dueTasks.filter(t => (!t.repeat_rule || t.repeat_rule === 'once') && t.due_date < today());
    const overview = `<div class="fam-overview" aria-label="نظرة عامة على العيلة"><div><span>أفراد العيلة</span><strong>${nfmt(data.members.length)}</strong></div><div><span>المهام المطلوبة</span><strong>${nfmt(dueTasks.length)}</strong></div><div><span>المهام المتأخرة</span><strong>${nfmt(overdue.length)}</strong></div><div><span>مواد الدراسة</span><strong>${nfmt(materials.length)}</strong></div></div>`;
    root.innerHTML = `${overview}
      <section class="fam-section"><div class="fam-head"><h3>أفراد العيلة</h3><span class="note">${nfmt(data.members.length)} أفراد</span></div>
        <p class="fam-note">كل فرد بيحتفظ بخطته الخاصة. الملخصات بتظهر بس بموافقة صاحب الحساب.</p><div class="fam-people-grid">${ownRow}${people || '<div class="fam-empty">إنت أول فرد بمساحة العيلة. اعمل رابط دعوة من «دعوة أفراد العيلة» بالأسفل.</div>'}</div></section>
      ${taskSection()}${dailySection}${profileForm}<section class="fam-section"><div class="fam-head"><h3>مواد وملفات الدراسة</h3><span class="note">${nfmt(materials.length)} اسم</span></div>
        <p class="fam-note">سجّلوا أسماء الملازم والمحاضرات ومادتها لتظهر لكل أفراد العيلة. أضف الملفات لاحقاً بطريقتك.</p>
        <form class="fam-upload card" data-material-form>
          <label>اسم الملزمة أو المحاضرة<input class="field" name="title" maxlength="40" placeholder="مثلاً: ملزمة الفصل الأول" required></label>
          <label>المادة<input class="field" name="subject" maxlength="60" placeholder="رياضيات"></label>
          <div class="fam-actions"><button class="btn" type="submit" ${busy ? 'disabled' : ''}>أضف الاسم</button></div><span class="fam-err" data-material-error role="status"></span>
        </form><div class="fam-files">${materialRows}</div></section>`;
    // Keep headings visible; expose detail only on demand. State survives data refreshes.
    const jumps = document.createElement('nav'); jumps.className = 'fam-jumps fam-section-nav'; jumps.setAttribute('aria-label', 'أقسام مساحة العيلة');
    [...root.querySelectorAll('section.fam-section')].forEach((section, index) => {
      const head = section.querySelector(':scope > .fam-head'); if (!head) return;
      const label = head.querySelector('h3')?.textContent || 'تفاصيل';
      const key = 'section-' + index;
      const fold = document.createElement('details'); fold.className = 'fam-section fam-fold'; fold.dataset.familyFold = key;
      fold.open = foldState.get(gid + ':' + key) ?? ['أفراد العيلة', 'خطة العيلة'].includes(label);
      const summary = document.createElement('summary'); summary.append(head);
      const body = document.createElement('div'); body.className = 'fam-fold-body';
      while (section.firstChild) body.append(section.firstChild);
      fold.append(summary, body); section.replaceWith(fold);
      if (fold.parentElement === root) {
        const button = document.createElement('button'); button.type = 'button'; button.textContent = label;
        button.addEventListener('click', () => { fold.open = true; fold.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' }); });
        jumps.append(button);
      }
    });
    const profileFold = root.querySelector('[data-family-fold="profile"]');
    if (profileFold && foldState.has(gid + ':profile')) profileFold.open = foldState.get(gid + ':profile');
    root.querySelectorAll('[data-daily-form],[data-material-form]').forEach(form => {
      const fold = document.createElement('details'); fold.className = 'fam-compose';
      const key = form.hasAttribute('data-daily-form') ? 'daily-form' : 'material-form'; fold.dataset.familyFold = key;
      fold.open = foldState.get(gid + ':' + key) ?? false;
      const summary = document.createElement('summary'); summary.textContent = key === 'daily-form' ? 'سجّل شو درست اليوم' : 'أضف اسم ملزمة أو محاضرة';
      form.before(fold); fold.append(summary, form);
    });
    root.querySelectorAll('.fam-week-day').forEach(day => {
      const heading = day.querySelector('h4'); if (!heading) return;
      const fold = document.createElement('details'); fold.className = day.className + ' fam-fold';
      const key = 'day-' + heading.textContent; fold.dataset.familyFold = key;
      fold.open = foldState.get(gid + ':' + key) ?? day.classList.contains('is-today');
      const summary = document.createElement('summary'); summary.append(heading); fold.append(summary);
      while (day.firstChild) fold.append(day.firstChild);
      day.replaceWith(fold);
    });
    const spaceId = gid;
    root.querySelectorAll('details[data-family-fold]').forEach(fold => {
      fold.addEventListener('toggle', () => foldState.set(spaceId + ':' + fold.dataset.familyFold, fold.open));
    });
    root.prepend(jumps);
    const main=document.createElement('div');main.dataset.rewardPanel='overview';while(root.firstChild)main.append(root.firstChild);
    const rewardsScreen=document.createElement('div');rewardsScreen.dataset.rewardPanel='rewards';rewardsScreen.hidden=rewardMode!=='rewards';rewardsScreen.innerHTML=renderRewardsPanel();
    const resultsScreen=document.createElement('div');resultsScreen.dataset.rewardPanel='results';resultsScreen.hidden=rewardMode!=='results';resultsScreen.innerHTML=renderResultsPanel();
    const coursesScreen=document.createElement('div');coursesScreen.dataset.rewardPanel='courses';coursesScreen.hidden=rewardMode!=='courses';coursesScreen.innerHTML=renderCoursesPanel();
    main.hidden=rewardMode!=='overview';const pending=coursesData?.pendingCount||0,pendingRewards=rewards?.canManage?rewards.requests.filter(r=>r.status==='pending').length:0;const tabs=document.createElement('nav');tabs.className='fam-jumps fam-primary-nav';tabs.setAttribute('aria-label','واجهة العيلة');tabs.innerHTML=`<button type="button" data-family-mode="overview" aria-pressed="${rewardMode==='overview'}">برنامج العيلة</button><button type="button" data-family-mode="rewards" aria-pressed="${rewardMode==='rewards'}">النجوم والمتجر${pendingRewards?` · ${nfmt(pendingRewards)} طلب`:''}</button><button type="button" data-family-mode="results" aria-pressed="${rewardMode==='results'}">المقارنة والنتائج</button><button type="button" data-family-mode="courses" aria-pressed="${rewardMode==='courses'}">كورسات متاحة${pending?` · ${nfmt(pending)}`:''}</button>`;
    root.append(main,rewardsScreen,resultsScreen,coursesScreen);root.prepend(tabs);
    if(pending){const notice=document.createElement('button');notice.type='button';notice.dataset.courseNotification='';notice.dataset.courseNoticeOpen='';notice.className='fam-course-notice';notice.textContent=`🔔 وصلك ${nfmt(pending)} طلب كورس جديد · راجع الطلبات`;root.insertBefore(notice,main);}
    if(pendingRewards){const notice=document.createElement('button');notice.type='button';notice.dataset.rewardNoticeOpen='';notice.className='fam-reward-notice';notice.textContent=`⭐ عندك ${nfmt(pendingRewards)} طلب مكافأة بانتظار قرارك · افتح الطلبات`;root.insertBefore(notice,main);}
  }

  async function load() {
    const current = gid;
    const start = weekStart();
    const rewardStart=prayerWeekStart();
    const [f,d,t,p,w,rw,cr]=await Promise.all([A.api('GET',`groups/${current}/family?today=${today()}`),A.api('GET',`groups/${current}/family/materials`),A.api('GET',`groups/${current}/family/tasks?today=${today()}`),A.api('GET',`groups/${current}/family/daily`),A.api('GET',`groups/${current}/family/week?start=${start}`),A.api('GET',`groups/${current}/family/rewards?start=${rewardStart}`),A.api('GET',`groups/${current}/family/courses`)]);
    if (current !== gid) return;
    if (f.ok) data = f.data;
    if (d.ok) materials = d.data.materials;
    if (t.ok) { tasks = t.data.tasks; canManage = t.data.canManage; }
    if (p.ok) daily = p.data.entries;
    if (w.ok) weekly = w.data;
    if (rw.ok) rewards=rw.data;
    if (cr.ok) coursesData=cr.data;
    weeklyReport = null;
    if (canManage) { const report = await A.api('GET', `groups/${current}/family/report?start=${start}`); if (report.ok) weeklyReport = report.data; }
    render();
    refreshHomeAlerts(true);
  }

  async function refreshCourseNotifications(){
    if(!gid||!canManage||document.hidden)return;
    const current=gid,[course,shop]=await Promise.all([A.api('GET',`groups/${current}/family/courses`),A.api('GET',`groups/${current}/family/rewards?start=${prayerWeekStart()}`)]);
    if(current!==gid)return;
    if(course.ok){coursesData=course.data;const tab=$('[data-family-mode="courses"]'),count=course.data.pendingCount||0;if(tab)tab.textContent=`كورسات متاحة${count?` · ${nfmt(count)}`:''}`;let notice=$('[data-course-notification]');if(count&&!notice){notice=document.createElement('button');notice.type='button';notice.dataset.courseNotification='';notice.dataset.courseNoticeOpen='';notice.className='fam-course-notice';$('#g-family')?.insertBefore(notice,$('#g-family').children[1]);}if(notice){if(count){notice.hidden=false;notice.textContent=`🔔 وصلك ${nfmt(count)} طلب كورس جديد · راجع الطلبات`;}else notice.remove();}}
    if(shop.ok){rewards=shop.data;const count=shop.data.requests.filter(r=>r.status==='pending').length,tab=$('[data-family-mode="rewards"]');if(tab)tab.textContent=`النجوم والمتجر${count?` · ${nfmt(count)} طلب`:''}`;let notice=$('[data-reward-notice-open]');if(count&&!notice){notice=document.createElement('button');notice.type='button';notice.dataset.rewardNoticeOpen='';notice.className='fam-reward-notice';$('#g-family')?.insertBefore(notice,$('#g-family').children[1]);}if(notice){if(count)notice.textContent=`⭐ عندك ${nfmt(count)} طلب مكافأة بانتظار قرارك · افتح الطلبات`;else notice.remove();}}
  }

  async function loadReminderPreference() {
    if (!A.me.email) return;
    const r = await A.api('GET', 'family/reminders');
    if (r.ok) { reminder = { enabled: !!r.data.enabled, time: r.data.time || '18:00' }; render(); refreshHomeAlerts(true); }
  }

  async function refreshHomeAlerts(force = false) {
    const box = $('#familyAlerts');
    if (!box || !A.me.email || !A.me.approved) { if (box) box.innerHTML = ''; return; }
    if (alertsBusy || (!force && Date.now() - alertsAt < 30_000)) return;
    alertsBusy = true; alertsAt = Date.now();
    try {
    const list = await A.api('GET', 'groups');
    if (!list.ok) { box.innerHTML = ''; return; }
    const groupTasks = await Promise.all(list.data.groups.map(async g => {
      const r = await A.api('GET', `groups/${g.id}/family/tasks?today=${today()}`);
      return r.ok ? r.data.tasks.map(t => ({ ...t, groupName: g.name })) : [];
    }));
    const cutoff = new Date(today() + 'T00:00:00'); cutoff.setDate(cutoff.getDate() + 3);
    const cutoffDay = new Date(cutoff.getTime() - cutoff.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const soon = groupTasks.flat().filter(t => t.status !== 'done' && (t.repeat_rule !== 'once' ? t.scheduled_today : t.due_date <= cutoffDay));
    const overdue = soon.filter(t => t.repeat_rule === 'once' && t.due_date < today()).length;
    const due = soon.length - overdue;
    const reminderKey = `x5-family-reminder:${A.me.id}`, dismissed = (() => { try { return JSON.parse(localStorage.getItem(reminderKey) || '{}'); } catch { return {}; } })();
    const nowTime = new Date().toTimeString().slice(0, 5);
    const remindNow = reminder.enabled && nowTime >= reminder.time && dismissed.day !== today() && Number(dismissed.until || 0) <= Date.now() && soon.length;
    box.innerHTML = soon.length ? `<div class="nextout"><button type="button" data-view="groups" class="b"><small>برنامج العيلة</small><b>${remindNow ? 'تذكير مهامك' : `${nfmt(soon.length)} مهام قريبة`}</b><small>${overdue ? `${nfmt(overdue)} متأخرة` : ''}${overdue && due ? ' · ' : ''}${due ? `${nfmt(due)} مستحقة خلال 3 أيام` : ''}</small></button>${remindNow ? `<div class="fam-actions"><button class="mini" data-reminder-snooze>ذكّرني بعد ساعة</button><button class="mini" data-reminder-dismiss>تمام اليوم</button></div>` : ''}</div>` : '';
    } finally { alertsBusy = false; }
  }

  window.addEventListener('x5-family-detail', e => {
    const fresh = gid !== e.detail.id;
    gid = e.detail.id;
    const root = $('#g-family'); if (root) root.dataset.gid = gid;
    if (fresh) { data = null; materials = []; daily = []; weekly = null; weeklyReport = null; canManage = false; weekOffset = 0; weekMember = ''; weekSubject = ''; }
    render();
    load();
  });
  window.addEventListener('x5-account', () => { if (!A.me.email) { gid = ''; data = null; materials = []; tasks = []; daily = []; weekly = null; weeklyReport = null; const box = $('#familyAlerts'); if (box) box.innerHTML = ''; } else { loadReminderPreference(); refreshHomeAlerts(true); } });
  window.addEventListener('x5-view', e => { if (e.detail === 'home') refreshHomeAlerts(); });
  setInterval(() => { if (document.visibilityState === 'visible') refreshHomeAlerts(); }, 60_000);

  document.addEventListener('submit', async e => {
    if(e.target.matches('[data-course-create]')){e.preventDefault();const form=e.target,err=form.querySelector('[data-course-error]'),body=Object.fromEntries(new FormData(form));const r=await A.api('POST',`groups/${gid}/family/courses`,body);if(!r.ok){err.textContent=r.data.message||'ما انضاف الكورس.';return}await load();return}
    if(e.target.matches('[data-course-lesson-add]')){e.preventDefault();const form=e.target,body=Object.fromEntries(new FormData(form)),r=await A.api('POST',`groups/${gid}/family/courses/${form.dataset.courseId}/lessons`,body);if(!r.ok){notice(r.data.message||'ما انضاف الدرس.');return}await load();return}
    if(e.target.matches('[data-course-lesson-save]')){e.preventDefault();const form=e.target,body=Object.fromEntries(new FormData(form)),r=await A.api('PATCH',`groups/${gid}/family/courses/${form.dataset.courseId}/lessons/${form.dataset.lessonId}`,body);if(!r.ok){notice(r.data.message||'ما انحفظ رابط الدرس.');return}await load();return}
    if (e.target.matches('[data-prayer-schedule-form]')) {
      e.preventDefault(); const form=e.target,err=form.querySelector('[data-prayer-schedule-error]'),week=[];
      const start=form.elements.start.value;
      for(let i=0;i<7;i++){const date=new Date(Date.parse(start+'T00:00:00Z')+i*864e5).toISOString().slice(0,10),row={date};for(const p of ['fajr','dhuhr','asr','maghrib','isha'])row[p]={time:form.elements[`${i}_${p}_time`].value,grace:Number(form.elements[`${i}_${p}_grace`].value)};week.push(row)}
      const offset=-new Date().getTimezoneOffset();const r=await A.api('PUT',`groups/${gid}/family/rewards/prayer-schedule`,{start,timezone_offset:offset,days:week});
      if(!r.ok){err.textContent=r.data.message||'ما انحفظ جدول الصلاة.';return} await load();return;
    }
    if(e.target.matches('[data-add-reward]')){e.preventDefault();const form=e.target,err=form.querySelector('[data-add-reward-error]'),body=Object.fromEntries(new FormData(form));body.stars=Number(body.stars);const r=await A.api('POST',`groups/${gid}/family/rewards/items`,body);if(!r.ok){err.textContent=r.data.message||'ما انضافت المكافأة.';return}form.reset();await load();return}
    if(e.target.matches('[data-cash-request]')){e.preventDefault();const form=e.target,err=form.querySelector('[data-reward-error]'),body=Object.fromEntries(new FormData(form));body.stars=Number(body.stars);const r=await A.api('POST',`groups/${gid}/family/rewards/requests`,body);if(!r.ok){err.textContent=r.data.message||'ما انبعت الطلب.';return}await load();return}
    if (e.target.matches('[data-task-form]')) {
      e.preventDefault();
      const form = e.target, button = form.querySelector('[type=submit]'), err = form.querySelector('[data-task-error]');
      const body = Object.fromEntries(new FormData(form));
      body.repeat_days = [...form.querySelectorAll('[name="repeat_days"]:checked')].map(x => Number(x.value));
      body.steps = form.elements.steps.value.split('\n').map(s => s.trim()).filter(Boolean);
      button.disabled = true; err.textContent = 'عم يحفظ المهمة…';
      const path = `groups/${gid}/family/tasks${editingTask ? '/' + editingTask.id : ''}`;
      const r = await A.api(editingTask ? 'PATCH' : 'POST', path, body);
      if (!r.ok) { err.textContent = r.data.message || 'ما انحفظت المهمة.'; button.disabled = false; return; }
      editingTask = null; await load(); return;
    }
    if (e.target.matches('[data-family-form]')) {
      e.preventDefault();
      const form = e.target, button = form.querySelector('[type=submit]'), err = form.querySelector('[data-family-error]');
      const v = Object.fromEntries(new FormData(form));
      v.share_study = form.elements.share_study.checked;
      v.share_profile = form.elements.share_profile.checked;
      v.share_daily = form.elements.share_daily.checked;
      button.disabled = true; err.textContent = 'عم يحفظ…';
      const r = await A.api('PUT', `groups/${gid}/family`, v);
      if (!r.ok) { err.textContent = r.data.message || 'ما انحفظ. جرّب كمان مرة.'; button.disabled = false; return; }
      err.textContent = 'انحفظ ملفك.'; await load(); return;
    }
    if (e.target.matches('[data-daily-form]')) {
      e.preventDefault();
      const form = e.target, button = form.querySelector('[type=submit]'), err = form.querySelector('[data-daily-error]');
      const body = Object.fromEntries(new FormData(form)); body.minutes = Number(body.minutes);
      button.disabled = true; err.textContent = 'عم يسجل التقدّم…';
      const r = await A.api('POST', `groups/${gid}/family/daily?today=${today()}`, body);
      if (!r.ok) { err.textContent = r.data.message || 'ما انحفظ التسجيل.'; button.disabled = false; return; }
      const previousBalance = rewards?.balance;
      await load(); if (previousBalance != null && rewards?.balance > previousBalance) celebrateStar(); return;
    }
    if (e.target.matches('[data-material-form]')) {
      e.preventDefault();
      const form = e.target, button = form.querySelector('[type=submit]'), err = form.querySelector('[data-material-error]');
      button.disabled = true; err.textContent = 'عم يحفظ الاسم…';
      const r = await A.api('POST', `groups/${gid}/family/materials`, Object.fromEntries(new FormData(form)));
      if (!r.ok) { err.textContent = r.data.message || 'ما انحفظ الاسم.'; button.disabled = false; return; }
      form.reset(); materials = [r.data, ...materials]; render();
    }
  });

  document.addEventListener('change', async e => {
    if (e.target.matches('[name="repeat_rule"]')) {
      const days = e.target.form.querySelector('[data-repeat-days]');
      if (days) days.hidden = e.target.value !== 'weekdays';
      const dueLabel = e.target.form.querySelector('[data-due-label]');
      if (dueLabel) dueLabel.textContent = e.target.value === 'once' ? 'موعدها' : 'تبدأ بتاريخ';
      const type = e.target.form.elements.task_type;
      if (type) { if (e.target.value !== 'once') type.value = 'habit'; else if (type.value === 'habit') type.value = 'task'; type.disabled = e.target.value !== 'once'; }
    }
    if (e.target.matches('[name="task_type"]') && e.target.value === 'habit') {
      e.target.form.elements.repeat_rule.value = 'daily';
      e.target.disabled = true;
      e.target.form.querySelector('[data-due-label]').textContent = 'تبدأ بتاريخ';
    }
    if (e.target.matches('[data-week-member]')) { weekMember = e.target.value; render(); return; }
    if (e.target.matches('[data-week-subject]')) { weekSubject = e.target.value; render(); return; }
    if (e.target.matches('[data-task-status]')) {
      const sel = e.target; sel.disabled = true;
      const previousBalance = rewards?.balance;
      const r = await A.api('PUT', `groups/${gid}/family/tasks/${sel.dataset.taskStatus}/status?today=${sel.dataset.date}`, { status: sel.value });
      if (!r.ok) notice(r.data.message || 'ما تغيّرت حالة المهمة.');
      await load(); if (r.ok && previousBalance != null && rewards?.balance > previousBalance) celebrateStar(); return;
    }
    if (e.target.matches('[data-step-toggle]')) {
      const input = e.target; input.disabled = true;
      const r = await A.api('PUT', `groups/${gid}/family/tasks/${input.dataset.stepToggle}/steps/${input.dataset.stepId}/status`, { status: input.checked ? 'done' : 'open' });
      if (!r.ok) notice(r.data.message || 'ما تغيّرت حالة الخطوة.');
      await load(); return;
    }
  });

  document.addEventListener('click', async e => {
    const notice=e.target.closest('[data-course-notice-open]');if(notice){const r=await A.api('GET',`groups/${gid}/family/courses`);if(r.ok)coursesData=r.data;rewardMode='courses';render();return}
    if(e.target.closest('[data-reward-notice-open]')){rewardMode='rewards';render();return}
    const mode=e.target.closest('[data-family-mode]');if(mode){rewardMode=mode.dataset.familyMode;if(rewardMode==='courses'){const r=await A.api('GET',`groups/${gid}/family/courses`);if(r.ok)coursesData=r.data;}render();return}
    const metric=e.target.closest('[data-result-metric]');if(metric){resultsMetric=metric.dataset.resultMetric;selectedResult='';render();return}
    const resultMember=e.target.closest('[data-result-member]');if(resultMember){selectedResult=selectedResult===resultMember.dataset.resultMember?'':resultMember.dataset.resultMember;render();return}
    const rewardWeek=e.target.closest('[data-reward-week]');if(rewardWeek){const step=Number(rewardWeek.dataset.rewardWeek);rewardWeekOffset=step===0?0:rewardWeekOffset+step;await load();return}
    const prayer=e.target.closest('[data-prayer-log]');if(prayer){prayer.disabled=true;const r=await A.api('POST',`groups/${gid}/family/rewards/prayers`,{prayer:prayer.dataset.prayerLog});if(!r.ok){notice(r.data.message||'ما تسجلت الصلاة.');prayer.disabled=false;return}await load();if(r.data.earned)celebrateStar();return}
    const reward=e.target.closest('[data-reward-item]');if(reward){reward.disabled=true;const r=await A.api('POST',`groups/${gid}/family/rewards/requests`,{item_id:reward.dataset.rewardItem});if(!r.ok){notice(r.data.message||'ما انبعت الطلب.');reward.disabled=false;return}await load();return}
    const resolve=e.target.closest('[data-reward-resolve]');if(resolve){resolve.disabled=true;const r=await A.api('PATCH',`groups/${gid}/family/rewards/requests/${resolve.dataset.requestId}`,{status:resolve.dataset.rewardResolve});if(!r.ok){notice(r.data.message||'ما تحدّث الطلب.');resolve.disabled=false;return}await load();return}
    const courseRequest=e.target.closest('[data-course-request]');if(courseRequest){courseRequest.disabled=true;const r=await A.api('POST',`groups/${gid}/family/courses/${courseRequest.dataset.courseRequest}/requests`,{});if(!r.ok){notice(r.data.message||'ما انبعت طلب الكورس.');courseRequest.disabled=false;return}await load();rewardMode='courses';render();return}
    const courseResolve=e.target.closest('[data-course-resolve]');if(courseResolve){courseResolve.disabled=true;const r=await A.api('PATCH',`groups/${gid}/family/courses/requests/${courseResolve.dataset.courseRequestId}`,{status:courseResolve.dataset.courseResolve});if(!r.ok){notice(r.data.message||'ما تحدّث الطلب.');courseResolve.disabled=false;return}await load();rewardMode='courses';render();return}
    const saveReminder = e.target.closest('[data-reminder-save]');
    if (saveReminder) {
      const form = saveReminder.closest('[data-reminder-form]'), err = form.querySelector('[data-reminder-error]');
      reminderBusy = true; saveReminder.disabled = true; err.textContent = 'عم يحفظ…';
      const r = await A.api('PUT', 'family/reminders', { enabled: form.elements.reminder_enabled.checked, time: form.elements.reminder_time.value });
      reminderBusy = false;
      if (!r.ok) { err.textContent = r.data.message || 'ما انحفظ التذكير.'; saveReminder.disabled = false; return; }
      reminder = { enabled: r.data.enabled, time: r.data.time }; err.style.color = 'var(--done)'; err.textContent = 'انحفظ وقت التذكير.'; refreshHomeAlerts(true); render(); return;
    }
    if (e.target.closest('[data-reminder-dismiss]')) {
      try { localStorage.setItem(`x5-family-reminder:${A.me.id}`, JSON.stringify({ day: today() })); } catch {}
      refreshHomeAlerts(true); return;
    }
    if (e.target.closest('[data-reminder-snooze]')) {
      try { localStorage.setItem(`x5-family-reminder:${A.me.id}`, JSON.stringify({ until: Date.now() + 60 * 60_000 })); } catch {}
      refreshHomeAlerts(true); return;
    }
    const nav = e.target.closest('[data-week-nav]');
    if (nav) { weekOffset = Number(nav.dataset.weekNav) === 0 ? 0 : weekOffset + Number(nav.dataset.weekNav); weekSubject = ''; await load(); return; }
  });

  document.addEventListener('click', async e => {
    const cancel = e.target.closest('[data-task-cancel]');
    if (cancel) { editingTask = null; render(); return; }
    const edit = e.target.closest('[data-task-edit]');
    if (edit) { editingTask = tasks.find(t => t.id === edit.dataset.taskEdit) || null; render(); const form = $('#g-family [data-task-form]'); form?.scrollIntoView({ behavior: 'smooth', block: 'center' }); form?.elements.title.focus(); return; }
    const toggle = e.target.closest('[data-task-toggle]');
    if (toggle) {
      toggle.disabled = true;
      const status = toggle.dataset.status === 'done' ? 'open' : 'done';
      const previousBalance = rewards?.balance;
      const r = await A.api('PUT', `groups/${gid}/family/tasks/${toggle.dataset.taskToggle}/status?today=${toggle.dataset.date || today()}`, { status });
      if (!r.ok) { toggle.disabled = false; return notice(r.data.message || 'ما تغيّرت حالة المهمة.'); }
      await load(); if (status === 'done' && previousBalance != null && rewards?.balance > previousBalance) celebrateStar(); return;
    }
    const taskDelete = e.target.closest('[data-task-delete]');
    if (taskDelete) {
      if (!(await confirmAction('تحذف هالمهمة من برنامج العيلة؟'))) return;
      taskDelete.disabled = true;
      const r = await A.api('DELETE', `groups/${gid}/family/tasks/${taskDelete.dataset.taskDelete}`);
      if (!r.ok) { taskDelete.disabled = false; return notice(r.data.message || 'ما انحذفت المهمة.'); }
      if (editingTask?.id === taskDelete.dataset.taskDelete) editingTask = null;
      await load(); return;
    }
    const dailyDelete = e.target.closest('[data-daily-delete]');
    if (dailyDelete) {
      if (!(await confirmAction('تحذف تسجيل الدراسة؟'))) return;
      dailyDelete.disabled = true;
      const r = await A.api('DELETE', `groups/${gid}/family/daily/${dailyDelete.dataset.dailyDelete}`);
      if (!r.ok) { dailyDelete.disabled = false; return notice(r.data.message || 'ما انحذف التسجيل.'); }
      daily = daily.filter(x => x.id !== dailyDelete.dataset.dailyDelete); render();
      return;
    }
    const button = e.target.closest('[data-material-delete]'); if (!button) return;
    if (!(await confirmAction('تحذف اسم هالمادة من مساحة العيلة؟'))) return;
    button.disabled = true;
    const r = await A.api('DELETE', `groups/${gid}/family/materials/${button.dataset.materialDelete}`);
    if (!r.ok) { button.disabled = false; return notice(r.data.message || 'ما انحذف الاسم.'); }
    materials = materials.filter(m => m.id !== button.dataset.materialDelete); render();
  });

  if (A.me.email && A.me.approved) refreshHomeAlerts(true);
  window.X5Family={openCourses(){rewardMode='courses';if(gid)render()}};
  setInterval(refreshCourseNotifications,30_000);
})();
