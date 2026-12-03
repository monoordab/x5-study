/* X5 Plan — reminders (Web Push). A card at the end of الإعدادات, per device and opt-in.
 * The server (src/push.ts) sends only when there is something left to do. Needs an account, because the
 * server reads your synced progress to know what is left. iPhone: only works after "Add to Home Screen".
 */
(function () {
  const A = window.X5Account;
  const panel = document.querySelector('[data-subpanel="tools:settings"]');
  if (!A || !panel) return;
  const KINDS = [['adhkar', 'الأذكار (6:00 · 17:00 · 22:00)'], ['wird', 'ورد القرآن (20:00)'], ['tasks', 'مهام اليوم (8:00)'], ['exams', 'الامتحانات القريبة (18:00)']];
  const SAVED = 'x5-push-kinds';
  const card = document.createElement('div');
  card.className = 'card'; card.id = 'pushCard';
  panel.append(card);

  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const iosBrowser = /iphone|ipad/i.test(navigator.userAgent) && !window.navigator.standalone;
  let sub = null, kinds = [], msg = '', busy = false;

  const b64uToBytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
  const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } };

  async function load() {
    if (!supported || !A.me.email) return render();
    try {
      const reg = await navigator.serviceWorker.ready;
      sub = await reg.pushManager.getSubscription();
      if (sub) {
        const r = await A.api('GET', 'push/status?endpoint=' + encodeURIComponent(sub.endpoint));
        if (r.ok && r.data.on) kinds = r.data.kinds; else { sub = null; }
      }
    } catch { sub = null; }
    render();
  }

  async function save() {
    const r = await A.api('POST', 'push/subscribe', { sub: sub.toJSON(), kinds, tz: tz() });
    if (!r.ok) msg = r.data.message || 'ما انحفظ الاشتراك.';
  }

  async function enable() {
    busy = true; msg = ''; render();
    try {
      const k = await A.api('GET', 'push/key');
      if (!k.ok) throw new Error(k.data.message || 'التنبيهات مو مفعّلة على السيرفر.');
      if ((await Notification.requestPermission()) !== 'granted') throw new Error('ما سمحت بالتنبيهات. فيك تفعّلها من إعدادات المتصفح.');
      const reg = await navigator.serviceWorker.ready;
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(k.data.key) });
      kinds = (() => { try { return JSON.parse(localStorage.getItem(SAVED)) || KINDS.map(x => x[0]); } catch { return KINDS.map(x => x[0]); } })();
      await save();
    } catch (e) { msg = e.message || 'ما زبطت.'; sub = null; }
    busy = false; render();
  }

  async function disable() {
    busy = true; render();
    try { const ep = sub.endpoint; await sub.unsubscribe(); await A.api('POST', 'push/unsubscribe', { endpoint: ep }); } catch {}
    sub = null; kinds = []; busy = false; msg = ''; render();
  }

  function render() {
    let body;
    if (!supported) body = '<p class="muted">هالمتصفح ما بيدعم التنبيهات.</p>';
    else if (!A.me.email) body = '<p class="muted">سجّل دخول أول، لأن التنبيهات بتعرف شو باقي عليك من تقدّمك المحفوظ.</p>';
    else if (iosBrowser && !sub) body = '<p class="muted">على الآيفون: اعمل «إضافة للشاشة الرئيسية» وافتح التطبيق منها، وبعدين فعّل التنبيهات.</p>';
    else if (!sub) body = `<p class="muted">تذكير بس لما يكون في شي باقي، وعلى هالجهاز بس.</p><button class="mini on" data-push="on" ${busy ? 'disabled' : ''}>فعّل التنبيهات</button>`;
    else body = `<div class="opts">${KINDS.map(([id, l]) => `<label class="opt-chip"><input type="checkbox" data-pushkind="${id}" ${kinds.includes(id) ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
      <div class="row"><button class="mini" data-push="test">جرّب تنبيه</button><button class="mini weak" data-push="off">وقّف التنبيهات</button></div>`;
    card.innerHTML = `<h3>التنبيهات</h3>${body}${msg ? `<p class="muted" role="status">${msg}</p>` : ''}`;
  }

  card.addEventListener('click', async e => {
    const b = e.target.closest('[data-push]'); if (!b) return;
    if (b.dataset.push === 'on') enable();
    else if (b.dataset.push === 'off') disable();
    else if (b.dataset.push === 'test') {
      const r = await A.api('POST', 'push/test', { endpoint: sub.endpoint });
      msg = r.ok ? 'بعتنالك تنبيه، لازم يوصل بثواني.' : (r.data.message || 'ما وصل.');
      if (r.status === 410) sub = null;
      render();
    }
  });
  card.addEventListener('change', async e => {
    const c = e.target.closest('[data-pushkind]'); if (!c || !sub) return;
    kinds = KINDS.map(x => x[0]).filter(id => card.querySelector(`[data-pushkind="${id}"]`).checked);
    try { localStorage.setItem(SAVED, JSON.stringify(kinds)); } catch {}
    msg = ''; await save(); render();
  });

  window.addEventListener('x5-account', load);
  load();
})();
