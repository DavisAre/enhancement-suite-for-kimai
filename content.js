(async () => {
  'use strict';
  if (window.__kdvLoaded) return;
  window.__kdvLoaded = true;

  const DEFAULT_START = '09:00';
  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // ---------- helpers ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

  // Dates are handled as 'YYYY-MM-DD' strings; arithmetic in UTC to avoid DST surprises.
  const toUTC = (d) => { const [y, m, dd] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, dd)); };
  const fromUTC = (dt) => `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
  const addDays = (d, n) => { const dt = toUTC(d); dt.setUTCDate(dt.getUTCDate() + n); return fromUTC(dt); };
  const dow = (d) => toUTC(d).getUTCDay();
  const localToday = () => { const n = new Date(); return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`; };

  const fmtDur = (sec) => { const m = Math.max(0, Math.round(sec / 60)); return `${Math.floor(m / 60)}:${pad(m % 60)}`; };
  const parseDur = (str) => {
    // Accepts 1:30, 1.5, 1,5, 90m, 1h30, 1h 30m, 2h, 45 (minutes if > 12, else hours)
    const s = String(str || '').trim().toLowerCase().replace(',', '.');
    if (!s) return 0;
    let m;
    if ((m = s.match(/^(\d+):(\d{1,2})$/))) return (+m[1] * 60 + +m[2]) * 60;
    if ((m = s.match(/^(?:(\d+(?:\.\d+)?)\s*h)?\s*(?:(\d+)\s*(?:m(?:in)?)?)?$/)) && (m[1] || m[2]) && (m[1] !== undefined || /m/.test(s))) return Math.round(((+m[1] || 0) * 60 + (+m[2] || 0)) * 60);
    if ((m = s.match(/^\d+(?:\.\d+)?$/))) { const v = parseFloat(s); return Math.round(v > 12 ? v * 60 : v * 3600); }
    return NaN;
  };
  // API returns e.g. 2026-12-02T14:00:00+0200 (user's timezone)
  const isoFix = (s) => s && s.replace(/([+-]\d\d)(\d\d)$/, '$1:$2');
  const datePart = (s) => s.slice(0, 10);
  const timePart = (s) => s.slice(11, 16);
  const minutesOf = (hhmm) => { const [a, b] = hhmm.split(':').map(Number); return a * 60 + b; };
  const hhmmOf = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

  const entrySeconds = (e) => (e.end ? e.duration : Math.max(0, (Date.now() - new Date(isoFix(e.begin)).getTime()) / 1000));

  // ---------- API ----------
  async function api(path, opts = {}) {
    const res = await fetch('/api' + path, {
      credentials: 'same-origin',
      ...opts,
      headers: { Accept: 'application/json', ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) },
    });
    if (res.status === 204) return null;
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { /* non-JSON */ }
    if (!res.ok) {
      let msg = (data && data.message) || `Request failed (${res.status})`;
      const errs = [];
      const walk = (o) => { if (!o || typeof o !== 'object') return; if (Array.isArray(o.errors)) errs.push(...o.errors); Object.values(o.children || {}).forEach(walk); };
      if (data && data.errors) walk(data.errors);
      if (errs.length) msg += ': ' + errs.join(' ');
      throw new Error(msg);
    }
    return data;
  }

  // ---------- state ----------
  const state = {
    date: null,
    weekStartDay: 1,
    entries: [],
    projects: [],
    customers: new Map(),
    recent: [],
    activitiesByProject: new Map(),
    loading: false,
    canContinue: false, // Mearra's Continue endpoint is available (checked in loadMeta)
    canDelete: null, // null = unknown (show Delete); false = show "Reset to 0:00" instead (checked in loadMeta)
  };

  const weekStart = (d) => { const diff = (dow(d) - state.weekStartDay + 7) % 7; return addDays(d, -diff); };
  const weekDays = (d) => { const s = weekStart(d); return [...Array(7)].map((_, i) => addDays(s, i)); };

  // Side-effect-free check for Mearra's Continue endpoint: it only accepts PATCH, so a GET answers
  // 405 (Method Not Allowed) when the route exists and 404 when it doesn't.
  async function detectContinue() {
    try {
      const res = await fetch('/api/mearra/timesheets/0/continue', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      return res.status === 405;
    } catch (_) {
      return false;
    }
  }

  // Kimai's own "My times" list adds a Delete item (class dd-ts-trash) to an entry only when the user
  // may delete it. Read that list once: entries with Edit but no Delete mean deleting isn't allowed.
  async function detectDelete() {
    try {
      const locale = location.pathname.split('/')[1] || 'en';
      const res = await fetch(`/${locale}/timesheet/`, { credentials: 'same-origin' });
      if (!res.ok) return null;
      const html = await res.text();
      if (html.includes('dd-ts-trash')) return true;
      if (html.includes('dd-ts-edit')) return false;
      return null;
    } catch (_) {
      return null;
    }
  }

  async function loadMeta() {
    detectContinue().then((ok) => { state.canContinue = ok; if (ok) render(); });
    detectDelete().then((ok) => { state.canDelete = ok; });
    const [me, projects, customers, recent] = await Promise.all([
      api('/users/me').catch(() => null),
      api('/projects?visible=1'),
      api('/customers?visible=1').catch(() => []),
      api('/timesheets/recent?size=10').catch(() => []),
    ]);
    const pref = me && (me.preferences || []).find((p) => p.name === 'first_weekday');
    if (pref && pref.value) {
      const idx = WEEKDAYS_LONG.findIndex((d) => d.toLowerCase() === String(pref.value).toLowerCase());
      if (idx >= 0) state.weekStartDay = idx;
    }
    customers.forEach((c) => state.customers.set(c.id, c.name));
    state.projects = projects
      .map((p) => ({ id: p.id, name: p.name, customer: p.parentTitle || state.customers.get(p.customer) || '' }))
      .sort((a, b) => (a.customer + a.name).localeCompare(b.customer + b.name));
    const seen = new Set();
    state.recent = (recent || [])
      .filter((t) => t.project && t.activity)
      .map((t) => ({ projectId: t.project.id, activityId: t.activity.id }))
      .filter((r) => { const k = r.projectId + ':' + r.activityId; if (seen.has(k)) return false; seen.add(k); return true; });
  }

  async function activitiesFor(projectId) {
    if (!state.activitiesByProject.has(projectId)) {
      const list = await api(`/activities?project=${projectId}&visible=1`);
      state.activitiesByProject.set(projectId, list.map((a) => ({ id: a.id, name: a.name })).sort((a, b) => a.name.localeCompare(b.name)));
    }
    return state.activitiesByProject.get(projectId);
  }

  async function loadWeek() {
    const days = weekDays(state.date);
    const q = new URLSearchParams({ begin: `${days[0]}T00:00:00`, end: `${days[6]}T23:59:59`, full: 'true', size: '500' });
    const list = await api('/timesheets?' + q);
    state.entries = list.sort((a, b) => a.begin.localeCompare(b.begin));
  }

  const projectLabel = (id) => state.projects.find((p) => p.id === id);

  // ---------- menu item (every Kimai page) ----------
  // "Daily hours" sits above Kimai's own "Weekly hours" entry in the Time Tracking menu and uses
  // the same markup. The Daily view lives at Weekly hours' address with ?view=daily, so it has its
  // own URL (bookmarks, back button) while "Weekly hours" stays Kimai's untouched original page.
  //
  // The script runs at document_start (see manifest) so nothing shifts after the page appears:
  // the menu item is inserted the moment Kimai's menu link is parsed, before the first paint,
  // and the Daily view's page is marked on <html> so content.css hides the weekly grid up front.
  const params = new URLSearchParams(location.search);
  const onQuickEntry = /\/quick_entry\/?$/.test(location.pathname);
  const isDaily = onQuickEntry && params.get('view') === 'daily';
  if (isDaily) document.documentElement.classList.add('kes-daily');
  let quickEntryPath = onQuickEntry ? location.pathname : null;

  function addMenuItem(weeklyLink) {
    if (weeklyLink.parentElement.querySelector('.navbar-menu-kes-daily')) return;
    quickEntryPath = new URL(weeklyLink.href, location.href).pathname;
    const dailyLink = h(`
      <a class="dropdown-item navbar-menu-kes-daily" href="${esc(quickEntryPath)}?view=daily">
        <span class="nav-link-icon d-md-none d-lg-inline-block text-center"><i class="fas fa-calendar-day"></i></span>
        Daily hours
      </a>`);
    weeklyLink.parentElement.insertBefore(dailyLink, weeklyLink);
    if (isDaily) {
      weeklyLink.classList.remove('active');
      dailyLink.classList.add('active');
    }
  }

  // Call cb as soon as an element matching sel exists (watching the page while it is parsed).
  function whenElement(sel, cb) {
    const now = document.querySelector(sel);
    if (now) { cb(now); return; }
    const mo = new MutationObserver(() => {
      const el = document.querySelector(sel);
      if (el) { mo.disconnect(); cb(el); }
    });
    mo.observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener('DOMContentLoaded', () => {
      mo.disconnect();
      const el = document.querySelector(sel);
      if (el) cb(el);
    }, { once: true });
  }
  whenElement('a.navbar-menu-quick_entry', addMenuItem);

  if (!isDaily) return;

  // ---------- Daily view mount (once the page is parsed) ----------
  if (document.readyState === 'loading') {
    await new Promise((resolve) => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
  }
  const section = document.querySelector('section.quick-entry-page');
  if (!section) { document.documentElement.classList.remove('kes-daily'); return; }
  // Kimai's page header only holds the week picker, which the Daily view replaces.
  const header = document.querySelector('.page-header');
  if (header) header.style.display = 'none';
  section.hidden = true;
  // Kimai renders the page title in the top navbar (and a mobile copy); content.css keeps it
  // invisible until it has been renamed, so "Weekly hours" never flashes.
  document.querySelectorAll('h2.page-title').forEach((t) => { t.textContent = 'Daily hours'; });
  document.documentElement.classList.add('kes-ready');

  const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
  state.date = isDate(params.get('date')) ? params.get('date') : localToday();

  const root = h('<div class="kdv-root"></div>');
  section.parentElement.insertBefore(root, section);

  // Keep the shown day in the address so refresh / bookmarks / sharing keep it.
  function syncUrl() {
    const u = new URL(location.href);
    u.searchParams.set('view', 'daily');
    if (state.date === localToday()) u.searchParams.delete('date'); else u.searchParams.set('date', state.date);
    history.replaceState(null, '', u);
  }
  const weeklyUrl = () => `${quickEntryPath || location.pathname}?date=${state.date}`;

  // ---------- render ----------
  function dayTotal(d) { return state.entries.filter((e) => datePart(e.begin) === d).reduce((s, e) => s + entrySeconds(e), 0); }

  function render() {
    const days = weekDays(state.date);
    const today = localToday();
    const d = state.date;
    const dt = toUTC(d);
    const label = `${WEEKDAYS_LONG[dt.getUTCDay()]}, ${pad(dt.getUTCDate())} ${MONTHS[dt.getUTCMonth()]}`;
    const weekTotal = days.reduce((s, x) => s + dayTotal(x), 0);
    const dayEntries = state.entries.filter((e) => datePart(e.begin) === d);
    const running = state.entries.find((e) => !e.end);

    root.innerHTML = `
      <div class="kdv-toolbar">
        <button type="button" class="btn btn-primary kdv-add">${icon('plus')} Track time</button>
        <div class="kdv-datenav">
          <button type="button" class="kdv-iconbtn" data-nav="-1" title="Previous day (←)">${icon('left')}</button>
          <label class="kdv-datelabel" title="Pick a date">
            ${icon('cal')}
            ${d === today ? '<span class="kdv-muted">Today</span>' : ''}
            <span>${esc(label)}</span>
            <input type="date" class="kdv-datepicker" value="${d}">
          </label>
          <button type="button" class="kdv-iconbtn" data-nav="1" title="Next day (→)">${icon('right')}</button>
        </div>
        ${d !== today ? '<button type="button" class="btn kdv-today">Today</button>' : ''}
        <div class="kdv-spacer"></div>
        <a class="btn kdv-copy" href="#" title="Copy all entries from the previous day with time">${icon('copy')} Copy previous day</a>
        <a class="btn kdv-weekly" href="${esc(weeklyUrl())}" title="Open this week in Kimai's Weekly hours grid"><i class="fas fa-th"></i> Weekly grid</a>
      </div>

      <div class="kdv-tabs" role="tablist">
        ${days.map((x) => {
          const xdt = toUTC(x);
          const hasRun = running && datePart(running.begin) === x;
          return `<button type="button" role="tab" class="kdv-tab ${x === d ? 'is-active' : ''} ${x === today ? 'is-today' : ''}" data-date="${x}">
              <span class="kdv-tab-day">${WEEKDAYS[xdt.getUTCDay()]}</span>
              <span class="kdv-tab-total">${fmtDur(dayTotal(x))}${hasRun ? ' ' + icon('clock') : ''}</span>
            </button>`;
        }).join('')}
        <div class="kdv-tab kdv-tab-week">
          <span class="kdv-tab-day">Week total</span>
          <span class="kdv-tab-total">${fmtDur(weekTotal)}</span>
        </div>
      </div>

      <div class="card kdv-card">
        ${state.loading && !dayEntries.length ? '<div class="kdv-empty kdv-muted">Loading…</div>' : ''}
        ${!state.loading && !dayEntries.length ? `
          <div class="kdv-empty">
            <div class="kdv-muted">No time tracked for this day yet.</div>
            <a href="#" class="kdv-link kdv-add">${icon('plus')} Track time</a>
          </div>` : ''}
        ${dayEntries.length ? `
          <div class="kdv-list">
            ${dayEntries.map((e) => `
              <div class="kdv-row ${!e.end ? 'is-running' : ''}" data-id="${e.id}">
                <div class="kdv-row-main">
                  <div class="kdv-row-title"><span class="kdv-dot" style="background:${esc(e.project?.['color-safe'] || '#888')}"></span>${esc(e.project?.name)} <span class="kdv-muted">(${esc(e.project?.customer?.name || projectLabel(e.project?.id)?.customer || '')})</span></div>
                  <div class="kdv-row-sub">${esc(e.activity?.name)}</div>
                  ${e.description ? `<div class="kdv-row-notes kdv-muted">${esc(e.description)}</div>` : ''}
                </div>
                <div class="kdv-row-time kdv-muted">${timePart(e.begin)}–${e.end ? timePart(e.end) : 'now'}</div>
                <div class="kdv-row-dur" data-dur="${e.id}">${fmtDur(entrySeconds(e))}</div>
                ${e.end
                  ? (state.canContinue && datePart(e.begin) === today
                    ? `<button type="button" class="btn kdv-start" data-act="continue" title="Continue this entry: it runs again and keeps the time already logged">${icon('play')} Continue</button>`
                    : `<button type="button" class="btn kdv-start" data-act="restart" title="Start a new timer today with this project/activity">${icon('play')} Start</button>`)
                  : `<button type="button" class="btn btn-danger kdv-stop" data-act="stop">${icon('stop')} Stop</button>`}
                <button type="button" class="btn kdv-edit" data-act="edit">Edit</button>
              </div>`).join('')}
            <div class="kdv-row kdv-row-total" data-total>
              <div class="kdv-row-main"><a href="#" class="kdv-link kdv-add">${icon('plus')} Track time</a></div>
              <div class="kdv-row-time kdv-muted">Total</div>
              <div class="kdv-row-dur">${fmtDur(dayTotal(d))}</div>
              <div class="kdv-row-pad"></div>
            </div>
          </div>` : ''}
      </div>`;
  }

  function icon(name) {
    const p = {
      plus: '<path d="M12 5v14M5 12h14"/>',
      left: '<path d="M19 12H5M11 18l-6-6 6-6"/>',
      right: '<path d="M5 12h14M13 6l6 6-6 6"/>',
      cal: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M16 3v4M8 3v4M4 11h16"/>',
      clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>',
      play: '<path d="M7 4v16l13-8z"/>',
      stop: '<rect x="6" y="6" width="12" height="12" rx="1"/>',
      copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
      x: '<path d="M18 6 6 18M6 6l12 12"/>',
    }[name];
    return `<svg class="kdv-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  }

  async function refresh() {
    state.loading = true;
    render();
    try {
      if (!state.projects.length) await loadMeta();
      await loadWeek();
    } catch (err) {
      toast(err.message, true);
    }
    state.loading = false;
    render();
  }

  function goto(d) {
    if (!isDate(d)) return;
    const sameWeek = weekDays(state.date).includes(d);
    state.date = d;
    syncUrl();
    if (sameWeek) render(); else refresh();
  }

  // ---------- events ----------
  root.addEventListener('click', async (e) => {
    const t = e.target;
    if (t.closest('.kdv-add')) { e.preventDefault(); openModal(); return; }
    const nav = t.closest('[data-nav]');
    if (nav) { goto(addDays(state.date, +nav.dataset.nav)); return; }
    if (t.closest('.kdv-today')) { goto(localToday()); return; }
    const tab = t.closest('.kdv-tab[data-date]');
    if (tab) { goto(tab.dataset.date); return; }
    if (t.closest('.kdv-copy')) { e.preventDefault(); copyPreviousDay(); return; }
    const actBtn = t.closest('[data-act]');
    if (actBtn) {
      const id = +actBtn.closest('[data-id]').dataset.id;
      const entry = state.entries.find((x) => x.id === id);
      if (actBtn.dataset.act === 'edit') openModal(entry);
      if (actBtn.dataset.act === 'stop') await run(() => api(`/timesheets/${id}/stop`, { method: 'PATCH' }), 'Timer stopped');
      if (actBtn.dataset.act === 'restart') await startTimer(entry.project.id, entry.activity.id, entry.description || '');
      if (actBtn.dataset.act === 'continue') await continueEntry(entry);
    }
  });
  root.addEventListener('change', (e) => {
    if (e.target.classList.contains('kdv-datepicker') && e.target.value) goto(e.target.value);
  });
  root.addEventListener('click', (e) => {
    const lbl = e.target.closest('.kdv-datelabel');
    if (lbl) { const inp = lbl.querySelector('input'); try { inp.showPicker(); } catch (_) { inp.focus(); } }
  });
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.kdv-modal')) return;
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
    if (e.key === 'ArrowLeft') goto(addDays(state.date, -1));
    else if (e.key === 'ArrowRight') goto(addDays(state.date, 1));
    else if (e.key === 'n' || e.key === 't') { e.preventDefault(); openModal(); }
  });

  // Live update of running timers
  setInterval(() => {
    const running = state.entries.filter((x) => !x.end);
    if (!running.length) return;
    running.forEach((r) => { const el = root.querySelector(`[data-dur="${r.id}"]`); if (el) el.textContent = fmtDur(entrySeconds(r)); });
    root.querySelectorAll('.kdv-tab[data-date]').forEach((tab) => { tab.querySelector('.kdv-tab-total').firstChild.textContent = fmtDur(dayTotal(tab.dataset.date)) + ' '; });
  }, 20000);

  async function run(fn, okMsg) {
    try { await fn(); if (okMsg) toast(okMsg); } catch (err) { toast(err.message, true); }
    await loadWeek().catch(() => {});
    render();
  }

  function nextStart(d) {
    const ends = state.entries.filter((e) => datePart(e.begin) === d && e.end).map((e) => (datePart(e.end) === d ? minutesOf(timePart(e.end)) : 24 * 60));
    return ends.length ? Math.max(...ends) : minutesOf(DEFAULT_START);
  }

  async function createEntry({ date, projectId, activityId, description, seconds }) {
    let start = nextStart(date);
    const mins = Math.round(seconds / 60);
    if (start + mins > 24 * 60 - 1) start = Math.max(0, 24 * 60 - 1 - mins);
    const end = start + mins;
    return api('/timesheets', {
      method: 'POST',
      body: JSON.stringify({ begin: `${date}T${hhmmOf(start)}:00`, end: `${date}T${hhmmOf(end)}:00`, project: projectId, activity: activityId, description }),
    });
  }

  // Mearra's Kimai plugin adds PATCH /api/mearra/timesheets/{id}/continue: the same entry runs again,
  // its begin moves to "now minus the time already logged", so the total is kept and the gap is not
  // counted. Only offered when the endpoint exists (state.canContinue) and for today's entries
  // (on an older entry it would move the entry to today).
  async function continueEntry(entry) {
    await run(async () => {
      // Kimai allows one running entry here; stop any other running timer first, as starting one would.
      for (const r of state.entries.filter((x) => !x.end && x.id !== entry.id)) {
        await api(`/timesheets/${r.id}/stop`, { method: 'PATCH' });
      }
      await api(`/mearra/timesheets/${entry.id}/continue`, { method: 'PATCH', body: '{}' });
    }, 'Entry continued');
  }

  async function startTimer(projectId, activityId, description) {
    await run(() => api('/timesheets', { method: 'POST', body: JSON.stringify({ project: projectId, activity: activityId, description }) }), 'Timer started');
    if (state.date !== localToday()) goto(localToday());
  }

  async function copyPreviousDay() {
    // Find the closest earlier day (within 14 days) with completed entries
    let src = null; let list = [];
    for (let i = 1; i <= 14 && !src; i++) {
      const d = addDays(state.date, -i);
      const q = new URLSearchParams({ begin: `${d}T00:00:00`, end: `${d}T23:59:59`, full: 'true', size: '100' });
      list = (await api('/timesheets?' + q).catch(() => [])).filter((x) => x.end);
      if (list.length) src = d;
    }
    if (!src) { toast('No entries found in the previous two weeks', true); return; }
    const total = list.reduce((s, x) => s + x.duration, 0);
    const dt = toUTC(src);
    const ok = await confirmBox(`Copy ${list.length} ${list.length === 1 ? 'entry' : 'entries'} (${fmtDur(total)}) from ${WEEKDAYS_LONG[dt.getUTCDay()]} ${pad(dt.getUTCDate())} ${MONTHS[dt.getUTCMonth()]}?`, 'Copy');
    if (!ok) return;
    await run(async () => {
      for (const x of list.sort((a, b) => a.begin.localeCompare(b.begin))) {
        await createEntry({ date: state.date, projectId: x.project.id, activityId: x.activity.id, description: x.description || '', seconds: x.duration });
        await loadWeek();
      }
    }, `Copied ${list.length} ${list.length === 1 ? 'entry' : 'entries'}`);
  }

  // ---------- modal ----------
  function openModal(entry) {
    const editing = !!entry;
    const running = editing && !entry.end;
    const dt = toUTC(state.date);
    const title = editing ? 'Edit time entry' : `New time entry for ${WEEKDAYS_LONG[dt.getUTCDay()]}, ${pad(dt.getUTCDate())} ${MONTHS[dt.getUTCMonth()]}`;
    const sel = { projectId: entry?.project?.id || state.recent[0]?.projectId || null, activityId: entry?.activity?.id || state.recent[0]?.activityId || null };

    const overlay = h(`
      <div class="kdv-modal" role="dialog" aria-modal="true">
        <form class="kdv-dialog" autocomplete="off">
          <div class="kdv-dialog-head">${esc(title)}<button type="button" class="kdv-iconbtn kdv-close" title="Close">${icon('x')}</button></div>
          <div class="kdv-dialog-body">
            <label class="kdv-label">Project / Task</label>
            <div class="kdv-combo" data-combo="project"></div>
            <div class="kdv-combo" data-combo="activity"></div>
            <div class="kdv-grid">
              <textarea class="form-control kdv-notes" name="description" placeholder="Notes (optional)" rows="2">${esc(entry?.description || '')}</textarea>
              <input class="form-control kdv-dur" name="duration" placeholder="0:00" value="${editing && entry.end ? fmtDur(entry.duration) : ''}" ${running ? 'disabled title="Timer is running"' : ''} inputmode="decimal">
            </div>
            ${!editing && state.recent.length ? `
              <div class="kdv-recent"><span class="kdv-muted">Recent:</span>
                ${state.recent.slice(0, 5).map((r, i) => {
                  const p = projectLabel(r.projectId);
                  return p ? `<button type="button" class="btn btn-sm btn-pill kdv-chip" data-recent="${i}">${esc(p.name)}</button>` : '';
                }).join('')}
              </div>` : ''}
            <div class="kdv-hint kdv-muted">Duration like 1:30, 1.5, 90m or 1h30 (0 is allowed). ${!editing ? 'Leave empty to start a timer (today only).' : ''}</div>
            <div class="kdv-error text-danger" hidden></div>
          </div>
          <div class="kdv-dialog-foot">
            <button type="submit" class="btn btn-primary kdv-submit">Save entry</button>
            <button type="button" class="btn kdv-cancel">Cancel</button>
            <div class="kdv-spacer"></div>
            ${editing && state.canDelete !== false ? '<button type="button" class="btn btn-outline-danger kdv-delete">Delete</button>' : ''}
            ${editing && state.canDelete === false ? '<button type="button" class="btn btn-outline-secondary kdv-reset" title="Deleting entries isn\'t allowed for your account; this sets the entry to 0 minutes instead">Reset to 0:00</button>' : ''}
          </div>
        </form>
      </div>`);
    document.body.append(overlay);

    const form = overlay.querySelector('form');
    const durInput = overlay.querySelector('.kdv-dur');
    const submitBtn = overlay.querySelector('.kdv-submit');
    const errBox = overlay.querySelector('.kdv-error');
    const isToday = state.date === localToday();

    const updateSubmit = () => {
      if (editing) { submitBtn.textContent = 'Save changes'; return; }
      const secs = parseDur(durInput.value);
      // Empty field = start a timer (today); an explicit 0 / 0:00 is a valid 0-minute entry.
      submitBtn.textContent = !durInput.value.trim() && isToday ? 'Start timer' : 'Save entry';
    };
    durInput.addEventListener('input', updateSubmit);
    updateSubmit();

    const projectItems = () => state.projects.map((p) => ({ id: p.id, title: p.name, sub: p.customer }));
    const projCombo = combo(overlay.querySelector('[data-combo="project"]'), {
      placeholder: 'Select project…',
      items: projectItems,
      value: sel.projectId,
      onChange: async (id) => {
        sel.projectId = id;
        const acts = await activitiesFor(id);
        if (!acts.find((a) => a.id === sel.activityId)) sel.activityId = (acts.find((a) => /implementation/i.test(a.name)) || acts[0] || {}).id || null;
        actCombo.setValue(sel.activityId);
        actCombo.focus();
      },
    });
    const actCombo = combo(overlay.querySelector('[data-combo="activity"]'), {
      placeholder: 'Select activity…',
      items: () => (state.activitiesByProject.get(sel.projectId) || []).map((a) => ({ id: a.id, title: a.name })),
      value: sel.activityId,
      onChange: (id) => { sel.activityId = id; durInput.focus(); },
    });
    if (sel.projectId) activitiesFor(sel.projectId).then(() => actCombo.setValue(sel.activityId)).catch(() => {});

    overlay.querySelectorAll('[data-recent]').forEach((b) => b.addEventListener('click', async () => {
      const r = state.recent[+b.dataset.recent];
      sel.projectId = r.projectId; sel.activityId = r.activityId;
      projCombo.setValue(r.projectId);
      await activitiesFor(r.projectId);
      actCombo.setValue(r.activityId);
      durInput.focus();
    }));

    const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey, true); };
    const onKey = (e) => { if (e.key === 'Escape' && !overlay.querySelector('.kdv-combo.is-open')) { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
    overlay.querySelector('.kdv-close').addEventListener('click', close);
    overlay.querySelector('.kdv-cancel').addEventListener('click', close);

    const delBtn = overlay.querySelector('.kdv-delete');
    if (delBtn) delBtn.addEventListener('click', async () => {
      if (!delBtn.classList.contains('is-confirm')) { delBtn.classList.add('is-confirm'); delBtn.textContent = 'Click again to delete'; return; }
      close();
      await run(async () => {
        try {
          await api(`/timesheets/${entry.id}`, { method: 'DELETE' });
        } catch (err) {
          // Not allowed after all (e.g. permission removed): offer Reset from now on.
          if (/\((403|405)\)|Forbidden|Method Not Allowed/.test(err.message)) {
            state.canDelete = false;
            throw new Error('Deleting entries isn\'t allowed for your account. Open the entry again and use "Reset to 0:00" instead.');
          }
          throw err;
        }
      }, 'Entry deleted');
    });

    // Where deleting isn't allowed: set the entry to 0 minutes (end = begin); also stops a running entry.
    const resetBtn = overlay.querySelector('.kdv-reset');
    if (resetBtn) resetBtn.addEventListener('click', async () => {
      if (!resetBtn.classList.contains('is-confirm')) { resetBtn.classList.add('is-confirm'); resetBtn.textContent = 'Click again to reset to 0:00'; return; }
      close();
      const begin = `${datePart(entry.begin)}T${timePart(entry.begin)}:00`;
      await run(() => api(`/timesheets/${entry.id}`, { method: 'PATCH', body: JSON.stringify({ begin, end: begin }) }), 'Entry reset to 0:00');
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fail = (m) => { errBox.textContent = m; errBox.hidden = false; };
      errBox.hidden = true;
      if (!sel.projectId) return fail('Please select a project.');
      if (!sel.activityId) return fail('Please select an activity.');
      const description = form.description.value.trim();
      const secs = running ? null : parseDur(durInput.value);
      if (Number.isNaN(secs)) return fail('Could not read the duration. Try 1:30, 1.5 or 90m.');
      submitBtn.disabled = true;
      try {
        if (editing) {
          const body = { project: sel.projectId, activity: sel.activityId, description };
          if (!running) {
            const b = minutesOf(timePart(entry.begin));
            const end = Math.min(b + Math.round(secs / 60), 24 * 60 - 1);
            body.end = `${datePart(entry.begin)}T${hhmmOf(end)}:00`;
          }
          close();
          await run(() => api(`/timesheets/${entry.id}`, { method: 'PATCH', body: JSON.stringify(body) }), 'Entry updated');
        } else if (!durInput.value.trim()) {
          if (!isToday) { submitBtn.disabled = false; return fail('Enter a duration (timers can only be started for today).'); }
          close();
          await startTimer(sel.projectId, sel.activityId, description);
        } else {
          close();
          await run(() => createEntry({ date: state.date, projectId: sel.projectId, activityId: sel.activityId, description, seconds: secs }), `Saved ${fmtDur(secs)}`);
        }
      } catch (err) {
        submitBtn.disabled = false;
        fail(err.message);
      }
    });

    durInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); form.requestSubmit(); } });
    setTimeout(() => (sel.projectId ? durInput : projCombo).focus(), 30);
  }

  // Searchable dropdown
  function combo(host, { placeholder, items, value, onChange }) {
    host.innerHTML = `
      <button type="button" class="form-select kdv-combo-btn"><span class="kdv-combo-val"></span></button>
      <div class="kdv-combo-pop dropdown-menu" hidden>
        <input type="text" class="form-control kdv-combo-search" placeholder="Search…">
        <div class="kdv-combo-list" role="listbox"></div>
      </div>`;
    const btn = host.querySelector('.kdv-combo-btn');
    const valEl = host.querySelector('.kdv-combo-val');
    const pop = host.querySelector('.kdv-combo-pop');
    const search = host.querySelector('.kdv-combo-search');
    const list = host.querySelector('.kdv-combo-list');
    let current = value;
    let hi = 0;
    let filtered = [];

    const paint = () => {
      const it = items().find((x) => x.id === current);
      valEl.innerHTML = it
        ? `${it.sub ? `<span class="kdv-combo-sub">${esc(it.sub)}</span>` : ''}<span class="kdv-combo-title">${esc(it.title)}</span>`
        : `<span class="kdv-muted">${esc(placeholder)}</span>`;
    };
    const renderList = () => {
      const q = search.value.trim().toLowerCase();
      filtered = items().filter((x) => !q || (x.title + ' ' + (x.sub || '')).toLowerCase().includes(q));
      hi = Math.min(hi, Math.max(0, filtered.length - 1));
      list.innerHTML = filtered.length
        ? filtered.map((x, i) => `<div class="kdv-opt ${i === hi ? 'is-hi' : ''} ${x.id === current ? 'is-sel' : ''}" data-i="${i}">${x.sub ? `<span class="kdv-combo-sub">${esc(x.sub)}</span>` : ''}<span>${esc(x.title)}</span></div>`).join('')
        : '<div class="kdv-opt kdv-muted">No matches</div>';
      list.querySelector('.is-hi')?.scrollIntoView({ block: 'nearest' });
    };
    const open = () => {
      document.querySelectorAll('.kdv-combo.is-open').forEach((c) => c !== host && c.__close && c.__close());
      host.classList.add('is-open'); pop.hidden = false; search.value = '';
      hi = Math.max(0, items().findIndex((x) => x.id === current));
      renderList(); search.focus();
    };
    const close = () => { host.classList.remove('is-open'); pop.hidden = true; };
    host.__close = close;
    const pick = (x) => { if (!x) return; current = x.id; paint(); close(); onChange && onChange(x.id); };

    btn.addEventListener('click', () => (pop.hidden ? open() : close()));
    btn.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' || (e.key.length === 1 && /\S/.test(e.key))) { e.preventDefault(); open(); if (e.key.length === 1) { search.value = e.key; renderList(); } } });
    search.addEventListener('input', () => { hi = 0; renderList(); });
    search.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); hi = Math.min(hi + 1, filtered.length - 1); renderList(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); hi = Math.max(hi - 1, 0); renderList(); }
      else if (e.key === 'Enter') { e.preventDefault(); pick(filtered[hi]); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); btn.focus(); }
      else if (e.key === 'Tab') close();
    });
    list.addEventListener('mousedown', (e) => { const o = e.target.closest('[data-i]'); if (o) { e.preventDefault(); pick(filtered[+o.dataset.i]); } });
    document.addEventListener('mousedown', (e) => { if (!host.contains(e.target)) close(); });
    paint();
    return { setValue: (v) => { current = v; paint(); }, focus: () => btn.focus() };
  }

  function confirmBox(message, okLabel) {
    return new Promise((resolve) => {
      const ov = h(`<div class="kdv-modal"><div class="kdv-dialog kdv-dialog-sm"><div class="kdv-dialog-body">${esc(message)}</div>
        <div class="kdv-dialog-foot"><button type="button" class="btn btn-primary" data-ok>${esc(okLabel)}</button><button type="button" class="btn" data-no>Cancel</button></div></div></div>`);
      document.body.append(ov);
      const done = (v) => { ov.remove(); resolve(v); };
      ov.querySelector('[data-ok]').addEventListener('click', () => done(true));
      ov.querySelector('[data-no]').addEventListener('click', () => done(false));
      ov.addEventListener('mousedown', (e) => { if (e.target === ov) done(false); });
      ov.querySelector('[data-ok]').focus();
    });
  }

  function toast(msg, isError) {
    const t = h(`<div class="kdv-toast ${isError ? 'is-error' : ''}">${esc(msg)}</div>`);
    document.body.append(t);
    setTimeout(() => t.classList.add('is-out'), isError ? 5000 : 2200);
    setTimeout(() => t.remove(), isError ? 5400 : 2600);
  }

  refresh();
})();
