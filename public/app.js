'use strict';
{
/* ================= helpers ================= */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const today = () => ymd(new Date());
const shift = n => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
const hm = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const FULLDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ORDER = [1, 2, 3, 4, 5, 6, 0];
const COLORS = ['#2337c6', '#ff5a36', '#1f8a5b', '#c2338a', '#d48a00', '#0b8fa8', '#7a4fd6', '#6b7a1f', '#e03a5f', '#4a5568'];
const KINDS = { task: 'Task', assignment: 'Assignment', exam: 'Exam', project: 'Project', contest: 'Contest', workout: 'Workout', reading: 'Reading', meeting: 'Meeting', errand: 'Errand' };
const BAGKINDS = ['Course', 'Project', 'Research', 'Contests', 'Fitness', 'Personal', 'Career', 'Club', 'Ideas', 'Other'];
const color = c => /^#[0-9a-f]{6}$/i.test(c || '') ? c : COLORS[0];

function fmtDate(s) {
  if (!s) return '';
  if (s === today()) return 'Today';
  if (s === shift(1)) return 'Tomorrow';
  if (s === shift(-1)) return 'Yesterday';
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const diff = Math.round((dt - new Date(new Date().toDateString())) / 864e5);
  if (diff > 1 && diff < 7) return dt.toLocaleDateString(undefined, { weekday: 'long' });
  return dt.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(y !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
}
function dayLabel(d) {
  const s = [...d].sort().join('');
  if (s === '0123456') return 'Every day';
  if (s === '12345') return 'Weekdays';
  if (s === '06') return 'Weekends';
  return ORDER.filter(i => d.includes(i)).map(i => DOW[i]).join(', ');
}
function linkify(text) {
  return esc(text).replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
}
function host(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } }

/* ================= state + server ================= */
let S = { bags: [], todos: [], links: [], notes: [], files: [], slots: [], settings: {} };
let route = { v: 'today', id: '' };
let showArch = false, undoBuf = [], toastT = 0, cfData = null, cfBusy = false;
const ui = { group: 'bag', kind: '', term: '', showDone: false, ttDay: new Date().getDay(), bagDone: false };
let INFO = { browsers: [], dataDir: '', platform: '' };
const browserName = id => id === 'default' || !id ? 'default browser' : (INFO.browsers.find(b => b.id === id)?.name || id);
// Which browser a link opens in: its own choice, else its bag's, else the global default.
const linkBrowser = l => (l.browser && l.browser !== 'bag' ? l.browser : '') || bagOf(l.bag)?.browser || S.settings.browser || 'default';
const browserOptions = (withBag) => [...(withBag ? [['bag', 'Same as the bag']] : []), ['default', 'Default browser'], ...INFO.browsers.map(b => [b.id, b.name])];

async function call(method, url, body) {
  const r = await fetch(url, { method, headers: body !== undefined ? { 'Content-Type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
function setConn(ok) { $('#conn').textContent = ok ? 'Saved on this PC' : 'Knapsack isn’t running. Start Knapsack again.'; }
async function load() {
  try { S = await call('GET', '/api/state'); INFO = await call('GET', '/api/info'); setConn(true); } catch { setConn(false); }
  renderAll();
}
function put(coll, obj, full) {
  const arr = S[coll]; const i = arr.findIndex(x => x.id === obj.id);
  if (i < 0) arr.push(obj); else arr[i] = obj;
  full || coll === 'bags' ? renderAll() : refresh();
  return call('PUT', `/api/${coll}/${obj.id}`, obj).then(() => setConn(true)).catch(e => { flash('Not saved: ' + e.message); setConn(false); });
}
function del(coll, id) {
  const arr = S[coll]; const i = arr.findIndex(x => x.id === id);
  if (i >= 0) arr.splice(i, 1);
  refresh();
  return call('DELETE', `/api/${coll}/${id}`).catch(e => flash('Not deleted: ' + e.message));
}
function flash(msg, undo) {
  $('#tm').textContent = msg;
  $('#undo').hidden = !undo;
  $('#toast').classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => $('#toast').classList.remove('on'), undo ? 8000 : 3500);
}
function removeWithUndo(coll, obj, label) {
  undoBuf = [{ coll, obj }];
  del(coll, obj.id);
  flash(label, true);
}

/* ================= model helpers ================= */
const bagOf = id => S.bags.find(b => b.id === id);
const isHabit = t => Array.isArray(t.days) && t.days.length > 0;
const isDone = t => isHabit(t) ? t.lastDone === today() : !!t.done;
const habitToday = t => isHabit(t) && t.days.includes(new Date().getDay());
const dueKey = t => (t.due || '9999-99-99') + (t.time || '99:99');
const sortT = (a, b) => (isDone(a) - isDone(b)) || (isHabit(b) - isHabit(a)) || dueKey(a).localeCompare(dueKey(b)) || ((a.created || 0) - (b.created || 0));
const openCount = bagId => S.todos.filter(t => t.bag === bagId && !isHabit(t) && !t.done).length;
const lateIn = bagId => S.todos.some(t => t.bag === bagId && !isHabit(t) && !t.done && t.due && t.due < today());
function bagsSorted(includeArch) {
  return S.bags.filter(b => includeArch || !b.archived)
    .sort((a, b) => (!!b.pinned - !!a.pinned) || (!!a.archived - !!b.archived) || a.name.localeCompare(b.name));
}
function bagTag(id) {
  const b = bagOf(id);
  if (!b) return '';
  return `<a class="tag bagt" href="#bag-${esc(b.id)}" style="--bc:${color(b.color)}">${esc(b.name)}</a>`;
}
function bagOptions(sel) {
  return bagsSorted(false).map(b => `<option value="${esc(b.id)}"${b.id === sel ? ' selected' : ''}>${esc(b.name)}</option>`).join('');
}
const kindOptions = sel => Object.entries(KINDS).map(([k, v]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${v}</option>`).join('');

function newTodo(o) {
  return { id: uid(), bag: '', title: '', kind: 'task', term: 'short', due: '', time: '', days: [], done: false, note: '', created: Date.now(), ...o };
}
function toggleTodo(id, on) {
  const o = S.todos.find(t => t.id === id); if (!o) return;
  const t = { ...o }, d = today();
  if (isHabit(t)) {
    if (on) { t.prevLast = t.lastDone || ''; t.prevStreak = t.streak || 0; t.streak = (lastScheduledBefore(t) === t.lastDone ? (t.streak || 0) : 0) + 1; t.lastDone = d; }
    else { t.lastDone = t.prevLast || ''; t.streak = t.prevStreak || 0; }
  } else { t.done = on; t.doneAt = on ? d : ''; }
  put('todos', t);
}
// The previous day this habit was scheduled, so a Mon/Wed/Fri habit keeps its streak across rest days.
function lastScheduledBefore(t) {
  for (let i = 1; i <= 7; i++) {
    const d = new Date(); d.setDate(d.getDate() - i);
    if (t.days.includes(d.getDay())) return ymd(d);
  }
  return '';
}
function toggleSlot(id, on) {
  const o = S.slots.find(s => s.id === id); if (!o) return;
  const s = { ...o };
  if (on) { s.prevLast = s.lastDone || ''; s.lastDone = today(); } else s.lastDone = s.prevLast || '';
  put('slots', s);
}

/* ================= row templates ================= */
function todoRow(t, o = {}) {
  const done = isDone(t), td = today();
  const tags = [];
  if (t.kind && t.kind !== 'task') tags.push(`<span class="tag">${esc(KINDS[t.kind] || t.kind)}</span>`);
  if (t.term === 'long') tags.push('<span class="tag">Long-term</span>');
  if (isHabit(t)) {
    tags.push(`<span class="tag">${esc(dayLabel(t.days))}</span>`);
    if (t.streak > 1 && t.lastDone >= lastScheduledBefore(t)) tags.push(`<span class="tag now">${t.streak} in a row</span>`);
  } else if (t.due) {
    const late = !t.done && t.due < td;
    tags.push(`<span class="tag${late ? ' late' : (t.due === td && !t.done ? ' now' : '')}">${late ? 'Overdue · ' : ''}${esc(fmtDate(t.due))}${t.time ? ' ' + esc(t.time) : ''}</span>`);
  }
  if (o.bag) tags.push(bagTag(t.bag));
  return `<div class="row${done ? ' done' : ''}" data-k="todos" data-id="${esc(t.id)}">
<label class="ck"><input type="checkbox"${done ? ' checked' : ''} aria-label="Done: ${esc(t.title)}"></label>
<span class="tt">${esc(t.title)}${t.note ? `<small>${linkify(t.note)}</small>` : ''}</span>
<span class="tags">${tags.join('')}</span>
<button type="button" class="ib" data-a="edit" aria-label="Edit" title="Edit">✎</button><button type="button" class="ib" data-a="del" aria-label="Delete" title="Delete">×</button></div>`;
}
function slotRow(s, isToday) {
  const now = hm(new Date());
  const cur = isToday && s.start <= now && now < s.end, past = isToday && s.end <= now, done = isToday && s.lastDone === today();
  return `<div class="row${cur ? ' cur' : ''}${past ? ' past' : ''}${done ? ' done' : ''}" data-k="slots" data-id="${esc(s.id)}">
${isToday ? `<label class="ck"><input type="checkbox"${done ? ' checked' : ''} aria-label="Done: ${esc(s.title)}"></label>` : ''}
<span class="time">${esc(s.start)}–${esc(s.end)}</span>
<span class="tt">${esc(s.title)}</span>
<span class="tags">${cur ? '<span class="tag now">Now</span>' : ''}${isToday ? '' : `<span class="tag">${esc(dayLabel(s.days || []))}</span>`}${bagTag(s.bag)}</span>
<button type="button" class="ib" data-a="edit" aria-label="Edit" title="Edit">✎</button><button type="button" class="ib" data-a="del" aria-label="Delete" title="Delete">×</button></div>`;
}
function linkRow(l, o = {}) {
  return `<div class="link" data-k="links" data-id="${esc(l.id)}">
<span class="fav">${esc(host(l.url).slice(0, 1).toUpperCase())}</span>
<span class="tt"><a href="${/^https?:\/\//i.test(l.url) ? esc(l.url) : '#'}" target="_blank" rel="noopener" data-a="openlink" title="Opens in ${esc(browserName(linkBrowser(l)))}">${esc(l.title || host(l.url))}</a><small>${esc(l.note ? l.note + ' · ' + host(l.url) : l.url)}</small></span>
${l.browser && l.browser !== 'bag' ? `<span class="tag">${esc(browserName(l.browser))}</span>` : ''}${o.bag ? bagTag(l.bag) : ''}
<button type="button" class="ib" data-a="edit" aria-label="Edit" title="Edit">✎</button><button type="button" class="ib" data-a="del" aria-label="Delete" title="Delete">×</button></div>`;
}
function noteCard(n) {
  return `<div class="note" data-k="notes" data-id="${esc(n.id)}">
<h3><span>${n.pinned ? '★ ' : ''}${esc(n.title || 'Note')}</span><button type="button" class="ib" data-a="edit" aria-label="Edit" title="Edit">✎</button><button type="button" class="ib" data-a="del" aria-label="Delete" title="Delete">×</button></h3>
<div class="body">${linkify(n.body || '')}</div>
<div class="meta">Edited ${esc(fmtDate(ymd(new Date(n.updated || n.created || Date.now()))))}</div></div>`;
}
const fileSrc = f => `/file/${encodeURIComponent(f.id)}/${encodeURIComponent(f.name)}`;
// Where a bag's dropped files are saved (mirrors the server's rule).
function saveTarget(b) {
  const folders = b.folders || [];
  if (b.saveTo === 'store' || !folders.length) return '';
  return folders.includes(b.saveDir) ? b.saveDir : folders[0];
}
function fileTile(f) {
  const img = /^image\//.test(f.type || '') || /\.(png|jpe?g|gif|webp)$/i.test(f.name);
  const ext = (f.name.includes('.') ? f.name.split('.').pop() : 'file').slice(0, 5).toUpperCase();
  const where = f.path ? `In your folder: ${f.path}` : 'Stored in Knapsack';
  return `<div class="file" data-k="files" data-id="${esc(f.id)}" title="${esc(where)}">
<a class="pv${ext === 'PDF' ? ' pdf' : ''}" href="${fileSrc(f)}" target="_blank" rel="noopener">${img ? `<img src="${fileSrc(f)}" alt="" loading="lazy">` : esc(ext)}</a>
<div class="nm">${esc(f.name)}</div>
<div class="fa"><button type="button" class="ib" data-a="fopen" title="Open with its app" aria-label="Open with its app">↗</button><button type="button" class="ib" data-a="fshow" title="Show in folder" aria-label="Show in folder">⌂</button><span style="flex:1"></span><button type="button" class="ib" data-a="fdel" title="${f.path ? 'Remove from bag (the file stays in your folder)' : 'Delete'}" aria-label="Remove">×</button></div></div>`;
}
const empty = m => `<p class="empty">${m}</p>`;

/* ================= sidebar ================= */
function renderSide() {
  const list = bagsSorted(showArch);
  $('#bagList').innerHTML = list.map(b => `<a class="bag${route.v === 'bag' && route.id === b.id ? ' on' : ''}" href="#bag-${esc(b.id)}" style="${b.archived ? 'opacity:.6' : ''}">
<span class="sw" style="background:${color(b.color)}"></span><span class="n">${esc(b.name)}</span>${lateIn(b.id) ? '<span class="late" title="Has overdue todos"></span>' : ''}<span class="c">${openCount(b.id) || ''}</span></a>`).join('') || '<p style="opacity:.8;font-size:14px;padding:0 10px">No bags yet.</p>';
  const nArch = S.bags.filter(b => b.archived).length;
  $('#arch').hidden = !nArch;
  $('#arch').textContent = showArch ? 'Hide archived' : `Show archived (${nArch})`;
  for (const a of document.querySelectorAll('#nav a, #setL')) a.classList.toggle('on', a.dataset.r === route.v);
}

/* ================= views ================= */
const V = {};

V.today = {
  shell: () => `<div class="head"><div><h1>Today</h1><p class="sub" id="tDate"></p></div>
<div class="prog"><p style="margin:0"><b id="pn">0</b> <span id="pt"></span></p><div class="bar"><i id="pb"></i></div></div></div>
<form class="addrow wide" id="qa" autocomplete="off">
<input class="f" id="qaT" placeholder="Quick todo, e.g. Submit ACN assignment 3" aria-label="Todo" required>
<select class="f" id="qaB" aria-label="Bag">${bagOptions(localStorage.getItem('knapsack-lastBag'))}</select>
<select class="f" id="qaK" aria-label="Kind">${kindOptions('task')}</select>
<input class="f" id="qaD" type="date" aria-label="Due date">
<button class="btn">Add</button></form>
<div class="grid" style="margin-top:20px"><div>
<section><h2>Timetable</h2><div id="tTT"></div></section>
<section><h2>Next 7 days</h2><div id="tSoon"></div></section></div><div>
<section><h2>Habits today</h2><div id="tHab"></div></section>
<section><h2>Overdue and due today</h2><div id="tDue"></div></section>
<section><h2>Long-term goals</h2><div id="tGoals"></div></section></div></div>`,
  fill() {
    const td = today(), dow = new Date().getDay();
    const hab = S.todos.filter(habitToday).sort(sortT);
    const due = S.todos.filter(t => !isHabit(t) && t.due && t.due <= td && (!t.done || t.doneAt === td)).sort(sortT);
    const slots = S.slots.filter(s => (s.days || []).includes(dow)).sort((a, b) => a.start.localeCompare(b.start));
    const soon = S.todos.filter(t => !isHabit(t) && !t.done && t.due > td && t.due <= shift(7)).sort(sortT);
    const goals = S.todos.filter(t => t.term === 'long' && !isHabit(t) && !t.done).sort(sortT);
    const flags = [...hab.map(isDone), ...due.map(isDone), ...slots.map(s => s.lastDone === td)];
    const n = flags.filter(Boolean).length;
    $('#tDate').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    $('#pn').textContent = n; $('#pt').textContent = `of ${flags.length} done today`;
    $('#pb').style.width = (flags.length ? Math.round(n / flags.length * 100) : 0) + '%';
    $('#tTT').innerHTML = slots.map(s => slotRow(s, true)).join('') || empty('Nothing scheduled today. Add classes, gym or study blocks in <a href="#timetable">Timetable</a>.');
    $('#tHab').innerHTML = hab.map(t => todoRow(t, { bag: true })).join('') || empty('No habits today. Give a todo some repeat days (for example gym on Mon, Wed, Fri) and it shows up here.');
    $('#tDue').innerHTML = due.map(t => todoRow(t, { bag: true })).join('') || empty('Nothing overdue or due today.');
    $('#tSoon').innerHTML = soon.map(t => todoRow(t, { bag: true })).join('') || empty('No deadlines in the next week.');
    $('#tGoals').innerHTML = goals.map(t => todoRow(t, { bag: true })).join('') || empty('No long-term goals yet.');
  }
};

V.bags = {
  shell: () => `<div class="head"><div><h1>All bags</h1><p class="sub">Every bag with what's open and what's next.</p></div><button type="button" class="btn" data-a="newbag">New bag</button></div><div class="cards" id="cards"></div>`,
  fill() {
    const td = today();
    $('#cards').innerHTML = bagsSorted(showArch).map(b => {
      const next = S.todos.filter(t => t.bag === b.id && !isHabit(t) && !t.done && t.due).sort(sortT)[0];
      const n = k => S[k].filter(x => x.bag === b.id).length;
      return `<a class="card" href="#bag-${esc(b.id)}" style="--bc:${color(b.color)}"><b>${esc(b.name)}</b>
<span class="mut" style="font-size:14px">${esc(b.kind || '')}${b.archived ? ' · archived' : ''}${b.desc ? ' · ' + esc(b.desc.split('\n')[0].slice(0, 80)) : ''}</span>
<span class="nums"><span><strong>${openCount(b.id)}</strong> open</span><span><strong>${n('links')}</strong> links</span><span><strong>${n('notes')}</strong> notes</span><span><strong>${n('files')}</strong> files</span></span>
<span style="font-size:14px">${next ? `<span class="tag${next.due < td ? ' late' : ''}">${esc(fmtDate(next.due))}</span> ${esc(next.title)}` : '<span class="mut">No deadlines</span>'}</span></a>`;
    }).join('') || empty('No bags yet. Make one for each course, project or part of your life.');
  }
};

V.todos = {
  shell: () => `<div class="head"><div><h1>All todos</h1><p class="sub">Everything across your bags.</p></div></div>
<div class="tools">
<div class="seg" id="grp"><button type="button" data-g="bag" aria-pressed="${ui.group === 'bag'}">By bag</button><button type="button" data-g="date" aria-pressed="${ui.group === 'date'}">By date</button></div>
<select class="f" id="fk" style="width:auto" aria-label="Kind"><option value="">All kinds</option>${kindOptions(ui.kind)}</select>
<div class="seg" id="ft">${[['', 'All'], ['short', 'Short-term'], ['long', 'Long-term'], ['habit', 'Habits']].map(([v, l]) => `<button type="button" data-t="${v}" aria-pressed="${ui.term === v}">${l}</button>`).join('')}</div>
<label class="swl"><input type="checkbox" id="fd"${ui.showDone ? ' checked' : ''}> Show done</label></div>
<div id="tl"></div>`,
  fill() {
    const td = today();
    let list = S.todos.filter(t => (!ui.kind || t.kind === ui.kind) && (ui.showDone || !isDone(t)));
    if (ui.term === 'habit') list = list.filter(isHabit);
    else if (ui.term) list = list.filter(t => !isHabit(t) && (t.term || 'short') === ui.term);
    list = list.filter(t => !bagOf(t.bag)?.archived || showArch);
    list.sort(sortT);
    if (!list.length) { $('#tl').innerHTML = empty('Nothing here.'); return; }
    let groups = [];
    if (ui.group === 'bag') {
      groups = bagsSorted(true).map(b => [b, list.filter(t => t.bag === b.id)]).filter(g => g[1].length)
        .map(([b, a]) => [`<a href="#bag-${esc(b.id)}" style="color:inherit;text-decoration:none"><span class="sw" style="display:inline-block;background:${color(b.color)};margin-right:8px"></span>${esc(b.name)}</a>`, a, false]);
      const loose = list.filter(t => !bagOf(t.bag));
      if (loose.length) groups.push(['No bag', loose, false]);
    } else {
      const w = shift(7);
      const b = [['Habits', t => isHabit(t)], ['Overdue', t => t.due && t.due < td && !t.done], ['Today', t => t.due === td], ['Tomorrow', t => t.due === shift(1)],
        ['This week', t => t.due > shift(1) && t.due <= w], ['Later', t => t.due > w], ['No date', t => !t.due], ['Done earlier', () => true]];
      const used = new Set();
      groups = b.map(([name, fn]) => { const a = list.filter(t => !used.has(t) && fn(t)); a.forEach(t => used.add(t)); return [esc(name), a, true]; }).filter(g => g[1].length);
    }
    $('#tl').innerHTML = groups.map(([h, a, showBag]) => `<section><h2>${h} <span class="mut" style="font-weight:600;font-size:15px">${a.length}</span></h2>${a.map(t => todoRow(t, { bag: showBag })).join('')}</section>`).join('');
  }
};

V.bag = {
  shell: () => {
    const b = bagOf(route.id);
    if (!b) return `<h1>Bag not found</h1><p class="sub"><a href="#bags">See all bags</a></p>`;
    return `<div id="band"></div>
<form class="capture" id="cap" autocomplete="off"><textarea class="f" id="capT" placeholder="Paste links or type todos, one per line. Drop files or paste screenshots anywhere on this page." aria-label="Quick capture"></textarea>
<div class="btns"><button class="btn">Add</button><button type="button" class="btn2" data-a="upload">Upload files</button></div></form>
<div class="grid"><div>
<section><h2>Todos</h2>
<form class="addrow" id="bta" autocomplete="off"><input class="f" id="btT" placeholder="New todo" aria-label="New todo" required>
<select class="f" id="btK" aria-label="Kind">${kindOptions(b.kind === 'Course' ? 'assignment' : b.kind === 'Fitness' ? 'workout' : b.kind === 'Contests' ? 'contest' : 'task')}</select>
<input class="f" id="btD" type="date" aria-label="Due date"><button class="btn">Add</button></form>
<div id="bTodos"></div></section>
<section><h2 style="display:flex;justify-content:space-between;align-items:center">Notes <button type="button" class="lnk" data-a="addnote">+ Add note</button></h2><div id="bNotes"></div></section>
</div><div>
<section><h2>Links</h2><div id="bLinks"></div></section>
<section><h2 style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap">Files <span><button type="button" class="lnk" data-a="pick">+ From folder</button><button type="button" class="lnk" data-a="upload">+ Upload</button></span></h2>
<p class="mut" id="bSave" style="font-size:14px;margin:0 0 10px"></p><div id="bFiles"></div></section>
<section><h2>Schedule</h2><div id="bSlots"></div></section>
</div></div>`;
  },
  fill() {
    const b = bagOf(route.id); if (!b) return;
    const links = S.links.filter(l => l.bag === b.id).sort((x, y) => (y.created || 0) - (x.created || 0));
    $('#band').innerHTML = `<div class="bagband" style="--bc:${color(b.color)}"><h1>${esc(b.name)}</h1>
<p class="sub">${esc(b.kind || '')}${b.archived ? ' · archived' : ''}</p>${b.desc ? `<p style="margin:8px 0 0;white-space:pre-wrap">${linkify(b.desc)}</p>` : ''}
${(b.folders || []).map(p => `<div class="folder"><code>${esc(p)}</code><button type="button" class="lnk" data-a="folder" data-p="${esc(p)}">Open folder</button><button type="button" class="lnk" data-a="code" data-p="${esc(p)}">Open in VS Code</button></div>`).join('')}
<div class="acts">${links.length ? `<button type="button" class="btn" data-a="openall">Open all ${links.length} links</button>
<select class="f" id="bBrowser" aria-label="Open links with" style="width:auto">${browserOptions(false).map(([v, l]) => `<option value="${esc(v)}"${v === (b.browser || S.settings.browser || 'default') ? ' selected' : ''}>in ${esc(l)}</option>`).join('')}</select>` : ''}
<button type="button" class="btn2" data-a="editbag">Edit bag</button>
<button type="button" class="btn2" data-a="archive">${b.archived ? 'Unarchive' : 'Archive'}</button></div></div>`;
    const todos = S.todos.filter(t => t.bag === b.id).sort(sortT);
    const open = todos.filter(t => !isDone(t)), done = todos.filter(isDone);
    $('#bTodos').innerHTML = (open.map(t => todoRow(t)).join('') || empty('No open todos.'))
      + (done.length ? `<button type="button" class="lnk" data-a="bagdone">${ui.bagDone ? 'Hide' : 'Show'} ${done.length} done</button>${ui.bagDone ? done.map(t => todoRow(t)).join('') : ''}` : '');
    $('#bLinks').innerHTML = links.map(l => linkRow(l)).join('') || empty('No links yet. Paste URLs in the box above, several at once if you like.');
    const notes = S.notes.filter(n => n.bag === b.id).sort((x, y) => (!!y.pinned - !!x.pinned) || ((y.updated || 0) - (x.updated || 0)));
    $('#bNotes').innerHTML = notes.map(noteCard).join('') || empty('No notes yet.');
    const files = S.files.filter(f => f.bag === b.id).sort((x, y) => (y.created || 0) - (x.created || 0));
    const dest = saveTarget(b);
    $('#bSave').innerHTML = dest ? `Files you drop here are saved into <code>${esc(dest)}</code>.` : 'Files you drop here are stored inside Knapsack. Link a folder in Edit bag to save them there instead.';
    $('#bFiles').innerHTML = files.length ? `<div class="files">${files.map(fileTile).join('')}</div>` : empty((b.folders || []).length
      ? 'No files yet. Use “From folder” to keep important PDFs from your folder here, or drop files and screenshots onto this page.'
      : 'No files yet. Drop files here, or paste a screenshot with Ctrl+V.');
    const slots = S.slots.filter(s => s.bag === b.id).sort((x, y) => x.start.localeCompare(y.start));
    $('#bSlots').innerHTML = slots.map(s => slotRow(s, false)).join('') || empty('No timetable blocks for this bag. Add them in <a href="#timetable">Timetable</a>.');
  }
};

V.timetable = {
  shell: () => `<div class="head"><div><h1>Timetable</h1><p class="sub">Weekly time blocks. Today's show up on the Today page, where you can tick them off.</p></div></div>
<div class="seg" id="days" role="group" aria-label="Day"></div>
<section style="margin-top:18px"><h2 id="ttH"></h2><div id="sl"></div></section>
<form id="sf" autocomplete="off" style="display:grid;gap:10px;background:var(--pan);padding:18px;border-radius:14px;grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr))">
<label class="lb" style="grid-column:span 2">What<input id="sT" class="f" placeholder="e.g. SMAI lecture, Gym, Deep work" required></label>
<label class="lb">Bag<select id="sB" class="f"><option value="">No bag</option>${bagOptions('')}</select></label>
<label class="lb">Start<input id="sS" class="f" type="time" value="09:00" required></label>
<label class="lb">End<input id="sE" class="f" type="time" value="10:00" required></label>
<div style="grid-column:1/-1;display:flex;flex-wrap:wrap;gap:6px;align-items:center"><span id="sD" style="display:flex;flex-wrap:wrap;gap:6px"></span>
<button type="button" class="lnk" data-p="wk">Weekdays</button><button type="button" class="lnk" data-p="all">Every day</button>
<span style="flex:1"></span><button class="btn">Add block</button></div></form>`,
  fill() {
    $('#days').innerHTML = ORDER.map(i => `<button type="button" data-day="${i}" aria-pressed="${i === ui.ttDay}">${DOW[i]}${i === new Date().getDay() ? ' · today' : ''}</button>`).join('');
    $('#ttH').textContent = FULLDAY[ui.ttDay];
    const sl = S.slots.filter(s => (s.days || []).includes(ui.ttDay)).sort((a, b) => a.start.localeCompare(b.start));
    $('#sl').innerHTML = sl.map(s => slotRow(s, false)).join('') || empty('Nothing on ' + FULLDAY[ui.ttDay] + ' yet. Add a block below.');
    if (!$('#sD').children.length) $('#sD').innerHTML = dayChips([ui.ttDay]);
  }
};

V.cf = {
  shell: () => {
    if (!cfData && !cfBusy) loadCf();
    return `<div class="head"><div><h1>Codeforces</h1><p class="sub">Upcoming contests, live from codeforces.com. Add one and it becomes a todo with its date and time.</p></div>
<form id="cfF" style="display:flex;gap:8px;align-items:end" autocomplete="off"><label class="lb">Your handle<input class="f" id="cfH" placeholder="handle" value="${esc(S.settings.cf || '')}"></label><button class="btn2">Save</button></form></div>
<div class="cf"><section><h2>Upcoming contests</h2><div id="cfL"><p class="mut">Loading…</p></div></section><section><h2>Your rating</h2><div id="cfMe"></div></section></div>`;
  },
  fill() {
    if (!cfData) return;
    const added = new Set(S.todos.filter(t => t.cf).map(t => t.cf));
    $('#cfL').innerHTML = (cfData.error ? empty(esc(cfData.error)) : '') + (cfData.contests.map(c => {
      const st = new Date(c.start), dur = `${Math.floor(c.dur / 3600)}h${c.dur % 3600 ? ' ' + (c.dur % 3600) / 60 + 'm' : ''}`;
      return `<div class="row"><span class="tt"><a href="https://codeforces.com/contests/${Number(c.id)}" target="_blank" rel="noopener" style="font-weight:700;text-decoration:none">${esc(c.name)}</a>
<small>${esc(st.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }))} · ${esc(hm(st))} · ${esc(dur)}</small></span>
${added.has(c.id) ? '<span class="tag now">Added</span>' : `<button type="button" class="btn2" data-a="cfadd" data-cid="${Number(c.id)}">Add to todos</button>`}</div>`;
    }).join('') || (cfData.error ? '' : empty('No upcoming contests listed.')));
    const u = cfData.user;
    if (!u) { $('#cfMe').innerHTML = empty(S.settings.cf ? 'Could not load that handle.' : 'Save your handle to see your rating and recent contests here.'); return; }
    const max = Math.max(1, ...cfData.rating.map(r => Math.abs(r.new - r.old)));
    $('#cfMe').innerHTML = `<div style="display:flex;gap:24px;align-items:end;flex-wrap:wrap;margin-bottom:14px"><div><div class="rate">${Number(u.rating) || '—'}</div><div class="mut">${esc(u.rank || 'unrated')}</div></div>
<div class="mut">Best ${Number(u.maxRating) || '—'} (${esc(u.maxRank || '')})</div></div>
${cfData.rating.slice().reverse().map(r => { const d = r.new - r.old, w = Math.round(Math.abs(d) / max * 50); return `<div class="dbar"><span title="${esc(r.name)}">${esc(r.name)}<br><small class="mut">Rank ${Number(r.rank)} · ${esc(new Date(r.t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }))}</small></span><span class="${d >= 0 ? 'up' : 'dn'}">${d >= 0 ? '+' : ''}${d}</span><span class="tr" style="grid-column:1/-1"><i style="left:${d >= 0 ? 50 : 50 - w}%;width:${w}%;background:${d >= 0 ? 'var(--ok)' : 'var(--hot)'}"></i></span></div>`; }).join('')}`;
  }
};
async function loadCf() {
  cfBusy = true;
  try { cfData = await call('GET', '/api/cf'); } catch (e) { cfData = { contests: [], user: null, rating: [], error: e.message }; }
  cfBusy = false;
  if (route.v === 'cf') V.cf.fill();
}

V.search = {
  shell: () => `<div class="head"><div><h1>Search</h1><p class="sub" id="sq"></p></div></div><div id="res"></div>`,
  fill() {
    const q = $('#q').value.trim().toLowerCase();
    $('#sq').textContent = q ? `Results for “${$('#q').value.trim()}” across all bags` : 'Type in the search box.';
    if (!q) { $('#res').innerHTML = ''; return; }
    const snip = (text, max = 120) => {
      text = String(text || ''); const i = text.toLowerCase().indexOf(q);
      if (i < 0) return esc(text.slice(0, max));
      const s = Math.max(0, i - 50);
      return (s ? '…' : '') + esc(text.slice(s, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>' + esc(text.slice(i + q.length, i + q.length + 70));
    };
    const has = (...xs) => xs.some(x => String(x || '').toLowerCase().includes(q));
    const groups = [
      ['Bags', S.bags.filter(b => has(b.name, b.desc, b.kind, ...(b.folders || []))).map(b => [b.id, snip(b.name), snip(b.desc || b.kind)])],
      ['Todos', S.todos.filter(t => has(t.title, t.note)).map(t => [t.bag, snip(t.title), (isDone(t) ? 'Done · ' : '') + esc(bagOf(t.bag)?.name || '') + (t.note ? ' · ' + snip(t.note) : '')])],
      ['Links', S.links.filter(l => has(l.title, l.url, l.note)).map(l => [l.bag, snip(l.title || l.url), esc(bagOf(l.bag)?.name || '') + ' · ' + snip(l.url)])],
      ['Notes', S.notes.filter(n => has(n.title, n.body)).map(n => [n.bag, snip(n.title || 'Note'), esc(bagOf(n.bag)?.name || '') + ' · ' + snip(n.body)])],
      ['Files', S.files.filter(f => has(f.name)).map(f => [f.bag, snip(f.name), esc(bagOf(f.bag)?.name || '')])],
      ['Timetable', S.slots.filter(s => has(s.title)).map(s => [s.bag, snip(s.title), esc(dayLabel(s.days || [])) + ' · ' + esc(s.start) + '–' + esc(s.end)])]
    ].filter(g => g[1].length);
    $('#res').innerHTML = groups.map(([h, a]) => `<section><h2>${h} <span class="mut" style="font-weight:600;font-size:15px">${a.length}</span></h2>${a.slice(0, 50).map(([bag, t, s]) => `<a class="hit" href="${bag && bagOf(bag) ? '#bag-' + esc(bag) : (h === 'Timetable' ? '#timetable' : '#todos')}">${t}<small>${s}</small></a>`).join('')}</section>`).join('') || empty('Nothing found.');
  }
};

V.settings = {
  shell: () => `<div class="head"><div><h1>Settings</h1><p class="sub">Knapsack keeps everything on this computer.</p></div></div>
<form id="setF" style="display:grid;gap:14px;max-width:560px" autocomplete="off">
<label class="lb">Open links with<select class="f" id="setB">${browserOptions(false).map(([v, l]) => `<option value="${esc(v)}"${v === (S.settings.browser || 'default') ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
<p class="mut" style="margin:-8px 0 0;font-size:14px">Each bag and each link can override this (Edit bag, or ✎ on a link).</p>
<label class="lb">Open the Knapsack window with<select class="f" id="setA">${[['auto', 'Automatic (Chrome, then Edge, Brave)'], ...INFO.browsers.filter(b => b.id !== 'firefox' && b.id !== 'arc').map(b => [b.id, b.name])].map(([v, l]) => `<option value="${esc(v)}"${v === (S.settings.appBrowser || 'auto') ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
<p class="mut" style="margin:-8px 0 0;font-size:14px">Knapsack opens as its own window without tabs or an address bar. You can pin it to the taskbar.</p>
<label class="lb">Codeforces handle<input class="f" id="setC" value="${esc(S.settings.cf || '')}" placeholder="handle"></label>
<div><button class="btn">Save settings</button></div></form>
<section style="margin-top:36px"><h2>Your data</h2>
<p style="margin:0 0 10px">Everything lives in <code>${esc(INFO.dataDir)}</code>: <code>db.json</code> for bags, todos, links, notes and the timetable, plus uploaded files, daily backups and a trash folder. To back up or move Knapsack, copy that folder.</p>
<button type="button" class="btn2" data-a="datadir">Open data folder</button></section>
<section><h2>Stop Knapsack</h2><p style="margin:0 0 10px">Knapsack runs quietly in the background. Stop it here; your shortcut starts it again.</p>
<button type="button" class="btn2" data-a="quit">Stop Knapsack</button></section>`,
  fill() {}
};

/* ================= render ================= */
function parseRoute() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (h.startsWith('bag-')) route = { v: 'bag', id: h.slice(4) };
  else if (V[h]) route = { v: h, id: '' };
  else route = { v: 'today', id: '' };
}
function renderAll() {
  renderSide();
  $('#main').innerHTML = V[route.v].shell();
  V[route.v].fill();
  if (route.v === 'bag') localStorage.setItem('knapsack-lastBag', route.id);
}
function refresh() {
  renderSide();
  V[route.v].fill();
}
function dayChips(sel) {
  return ORDER.map(i => `<label class="chip"><input type="checkbox" value="${i}"${sel.includes(i) ? ' checked' : ''}>${DOW[i]}</label>`).join('');
}
const readDays = box => [...box.querySelectorAll('input:checked')].map(i => +i.value);

/* ================= dialogs ================= */
function openForm(title, fields, onSave, onDelete) {
  const df = $('#df');
  df.innerHTML = `<h2>${esc(title)}</h2>` + fields.map(f => {
    const id = 'f_' + f.id, lab = esc(f.label);
    if (f.type === 'textarea') return `<label class="lb">${lab}<textarea class="f" id="${id}" rows="${f.rows || 4}" placeholder="${esc(f.ph || '')}"></textarea></label>`;
    if (f.type === 'select') return `<label class="lb">${lab}<select class="f" id="${id}">${f.options.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select></label>`;
    if (f.type === 'days') return `<div class="lb">${lab}<div class="seg" id="${id}">${dayChips(f.value || [])}</div></div>`;
    if (f.type === 'color') return `<div class="lb">${lab}<div class="colors" id="${id}">${COLORS.map(c => `<label style="--c:${c}"><input type="radio" name="${id}" value="${c}"${c === color(f.value) ? ' checked' : ''} aria-label="${c}"></label>`).join('')}</div></div>`;
    if (f.type === 'check') return `<label class="swl"><input type="checkbox" id="${id}"${f.value ? ' checked' : ''}> ${lab}</label>`;
    return `<label class="lb">${lab}<input class="f" id="${id}" type="${f.type || 'text'}" placeholder="${esc(f.ph || '')}"${f.req ? ' required' : ''}></label>`;
  }).join('') + `<div class="act">${onDelete ? '<button type="button" class="lnk danger" id="fDel">Delete</button>' : ''}<button type="button" class="btn2" id="fX">Cancel</button><button class="btn">Save</button></div>`;
  for (const f of fields) {
    const el = $('#f_' + f.id);
    if (['days', 'color', 'check'].includes(f.type)) continue;
    el.value = f.value ?? '';
  }
  df.onsubmit = e => {
    e.preventDefault();
    const v = {};
    for (const f of fields) {
      const el = $('#f_' + f.id);
      v[f.id] = f.type === 'days' ? readDays(el) : f.type === 'color' ? (el.querySelector('input:checked')?.value || COLORS[0]) : f.type === 'check' ? el.checked : el.value.trim();
    }
    if (onSave(v) !== false) $('#dlg').close();
  };
  $('#fX').onclick = () => $('#dlg').close();
  if (onDelete) $('#fDel').onclick = () => { if (onDelete() !== false) $('#dlg').close(); };
  $('#dlg').showModal();
}
const bagSelect = sel => [['', 'No bag'], ...bagsSorted(true).map(b => [b.id, b.name])];

function editTodo(t) {
  openForm('Edit todo', [
    { id: 'title', label: 'Todo', value: t.title, req: true },
    { id: 'bag', label: 'Bag', type: 'select', options: bagSelect(), value: t.bag || '' },
    { id: 'kind', label: 'Kind', type: 'select', options: Object.entries(KINDS), value: t.kind || 'task' },
    { id: 'term', label: 'Horizon', type: 'select', options: [['short', 'Short-term'], ['long', 'Long-term goal']], value: t.term || 'short' },
    { id: 'due', label: 'Due date', type: 'date', value: t.due || '' },
    { id: 'time', label: 'Time (optional)', type: 'time', value: t.time || '' },
    { id: 'days', label: 'Repeats on (makes it a habit; leave empty for a one-off)', type: 'days', value: t.days || [] },
    { id: 'note', label: 'Note', type: 'textarea', rows: 3, value: t.note || '' }
  ], v => { put('todos', { ...t, ...v }); });
}
function editLink(l) {
  openForm('Edit link', [
    { id: 'title', label: 'Title', value: l.title },
    { id: 'url', label: 'URL', type: 'url', value: l.url, req: true },
    { id: 'note', label: 'Note', value: l.note || '' },
    { id: 'bag', label: 'Bag', type: 'select', options: bagSelect(), value: l.bag || '' },
    { id: 'browser', label: 'Open with', type: 'select', options: browserOptions(true), value: l.browser || 'bag' }
  ], v => { put('links', { ...l, ...v }); });
}
function editNote(n) {
  const isNew = !n;
  n ||= { id: uid(), bag: route.id, title: '', body: '', pinned: false, created: Date.now() };
  openForm(isNew ? 'New note' : 'Edit note', [
    { id: 'title', label: 'Title', value: n.title, ph: 'e.g. Viva questions, Meeting with ma’am' },
    { id: 'body', label: 'Note', type: 'textarea', rows: 12, value: n.body },
    { id: 'pinned', label: 'Pin to top', type: 'check', value: n.pinned },
    { id: 'bag', label: 'Bag', type: 'select', options: bagSelect(), value: n.bag || '' }
  ], v => { if (!v.title && !v.body) return; put('notes', { ...n, ...v, updated: Date.now() }); });
}
function editBag(b) {
  const isNew = !b;
  b ||= { id: uid(), name: '', kind: 'Project', color: COLORS[S.bags.length % COLORS.length], desc: '', folders: [], pinned: false, archived: false, created: Date.now() };
  openForm(isNew ? 'New bag' : 'Edit bag', [
    { id: 'name', label: 'Name', value: b.name, req: true, ph: 'e.g. SMAI, Portfolio website, Gym' },
    { id: 'kind', label: 'Kind', type: 'select', options: BAGKINDS.map(k => [k, k]), value: b.kind },
    { id: 'color', label: 'Colour', type: 'color', value: b.color },
    { id: 'desc', label: 'Description', type: 'textarea', rows: 3, value: b.desc || '' },
    { id: 'folders', label: 'Folders on this computer, one per line (paste a path from Explorer’s address bar)', type: 'textarea', rows: 3, value: (b.folders || []).join('\n'), ph: INFO.platform === 'win32' ? 'C:\\Users\\you\\Projects\\my-app' : '/home/you/projects/my-app' },
    { id: 'save', label: 'Save files dropped into this bag to', type: 'select', value: b.saveTo === 'store' ? 'store' : (b.saveDir && (b.folders || []).includes(b.saveDir) ? b.saveDir : 'first'),
      options: [['first', 'The first folder above (or Knapsack if there is none)'], ['store', 'Inside Knapsack only'], ...(b.folders || []).map(f => [f, f])] },
    { id: 'browser', label: 'Open this bag’s links with', type: 'select', options: [['', 'Default from Settings'], ...browserOptions(false)], value: b.browser || '' },
    { id: 'pinned', label: 'Pin to top of the list', type: 'check', value: b.pinned }
  ], v => {
    const { save, ...rest } = v;
    const folders = v.folders.split(/\r?\n/).map(s => s.trim().replace(/^"|"$/g, '')).filter(Boolean);
    put('bags', { ...b, ...rest, folders, saveTo: save === 'store' ? 'store' : 'folder', saveDir: save === 'store' || save === 'first' ? '' : save }, true);
    if (isNew) location.hash = '#bag-' + b.id;
  }, isNew ? null : () => {
    const n = ['todos', 'links', 'notes', 'files'].reduce((a, k) => a + S[k].filter(x => x.bag === b.id).length, 0);
    if (!confirm(`Delete “${b.name}” and its ${n} todos, links, notes and files?\n\nFiles Knapsack stored are moved to its trash folder (data/trash); files in your own folders are not touched. Archiving keeps everything instead.`)) return false;
    call('DELETE', '/api/bags/' + b.id).then(() => { location.hash = '#bags'; load(); }).catch(e => flash('Not deleted: ' + e.message));
  });
}
function editSlot(s) {
  openForm('Edit time block', [
    { id: 'title', label: 'What', value: s.title, req: true },
    { id: 'bag', label: 'Bag', type: 'select', options: bagSelect(), value: s.bag || '' },
    { id: 'start', label: 'Start', type: 'time', value: s.start, req: true },
    { id: 'end', label: 'End', type: 'time', value: s.end, req: true },
    { id: 'days', label: 'Days', type: 'days', value: s.days || [] }
  ], v => {
    if (v.end <= v.start) { flash('End time must be after start time'); return false; }
    if (!v.days.length) { flash('Pick at least one day'); return false; }
    put('slots', { ...s, ...v });
  });
}

/* ================= capture, links, files ================= */
function addLink(bag, url, title) {
  const l = { id: uid(), bag, url, title: title || '', note: '', created: Date.now() };
  put('links', l);
  if (!title) call('GET', '/api/title?url=' + encodeURIComponent(url)).then(r => {
    const cur = S.links.find(x => x.id === l.id);
    if (r.title && cur && !cur.title) put('links', { ...cur, title: r.title });
  }).catch(() => {});
}
function capture(text, bag) {
  let nl = 0, nt = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue;
    const m = line.match(/https?:\/\/[^\s<>"']+/);
    if (m) {
      const url = m[0].replace(/[),.;]+$/, '');
      const rest = line.replace(m[0], '').replace(/^[\s\-–—:|•*]+|[\s\-–—:|]+$/g, '');
      addLink(bag, url, rest); nl++;
    } else {
      put('todos', newTodo({ bag, title: line.replace(/^[-*•]\s*(\[[ x]?\]\s*)?/i, ''), kind: 'task' })); nt++;
    }
  }
  if (nl || nt) flash([nt && `${nt} todo${nt > 1 ? 's' : ''}`, nl && `${nl} link${nl > 1 ? 's' : ''}`].filter(Boolean).join(' and ') + ' added');
}
async function upload(files, bag) {
  let n = 0;
  for (const f of files) {
    const name = f.name && !/^image\.(png|jpg|jpeg)$/i.test(f.name) ? f.name : `Screenshot ${today()} ${hm(new Date()).replace(':', '.')}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`;
    try {
      const r = await fetch(`/api/upload?bag=${encodeURIComponent(bag)}&name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'Content-Type': f.type || 'application/octet-stream' }, body: f });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      S.files.push(j); n++;
    } catch (e) { flash('Upload failed: ' + e.message); }
  }
  if (n) { refresh(); flash(`Added ${n} file${n > 1 ? 's' : ''}`); }
}
function openOnPc(kind, target) {
  return call('POST', '/api/open', { kind, target }).catch(e => flash(e.message));
}
const fmtSize = n => n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB';

// "From folder": keep chosen files (say, the important PDFs) from a bag's linked folders in the bag, without copying them.
async function pickFromFolder(b) {
  if (!(b.folders || []).length) { flash('Link a folder to this bag first: Edit bag → Folders.'); editBag(b); return; }
  const df = $('#df');
  df.onsubmit = e => e.preventDefault();
  df.innerHTML = `<h2>Add files from your folders</h2>
<p class="mut" style="margin:0">Tick the files to keep in “${esc(b.name)}”. They stay where they are; the bag just keeps them at hand.</p>
<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center"><input class="f" id="pkQ" type="search" placeholder="Filter by name" style="flex:1 1 200px;width:auto" autocomplete="off"><label class="swl"><input type="checkbox" id="pkPdf" checked> PDFs only</label></div>
<div id="pkL" class="pick"><p class="mut">Reading folders…</p></div>
<div class="act"><span class="mut" id="pkN" style="margin-right:auto"></span><button type="button" class="btn2" id="fX">Cancel</button><button class="btn" id="pkGo" disabled>Add to bag</button></div>`;
  $('#fX').onclick = () => $('#dlg').close();
  $('#dlg').showModal();
  let roots = [];
  try { roots = (await call('GET', '/api/ls?bag=' + encodeURIComponent(b.id))).roots; }
  catch (e) { $('#pkL').innerHTML = empty(esc(e.message)); return; }
  const have = new Set(S.files.filter(f => f.bag === b.id && f.path).map(f => f.path.toLowerCase()));
  const chosen = new Set();
  const count = () => { $('#pkN').textContent = chosen.size ? `${chosen.size} selected` : ''; $('#pkGo').disabled = !chosen.size; };
  const draw = () => {
    const q = $('#pkQ').value.trim().toLowerCase(), pdf = $('#pkPdf').checked;
    $('#pkL').innerHTML = roots.map(r => {
      const list = r.files.filter(f => (!pdf || /\.pdf$/i.test(f.rel)) && (!q || f.rel.toLowerCase().includes(q)));
      return `<h3 class="pkh">${esc(r.root)}</h3>` + (list.slice(0, 500).map(f => {
        const had = have.has(f.path.toLowerCase());
        return `<label class="pkr"><input type="checkbox" value="${esc(f.path)}"${had || chosen.has(f.path) ? ' checked' : ''}${had ? ' disabled' : ''}><span>${esc(f.rel)}</span><small>${had ? 'in bag' : fmtSize(f.size)}</small></label>`;
      }).join('') || '<p class="mut">No matching files.</p>')
        + (list.length > 500 ? `<p class="mut">Showing 500 of ${list.length}. Type to narrow it down.</p>` : '')
        + (r.truncated ? '<p class="mut">This folder is very large, so only part of it was read.</p>' : '');
    }).join('') || empty('The linked folders are missing. Check the paths in Edit bag.');
  };
  $('#pkQ').oninput = draw;
  $('#pkPdf').onchange = draw;
  $('#pkL').onchange = e => { const c = e.target; if (c.type !== 'checkbox') return; c.checked ? chosen.add(c.value) : chosen.delete(c.value); count(); };
  df.onsubmit = async e => {
    e.preventDefault();
    try {
      const r = await call('POST', '/api/pick', { bag: b.id, paths: [...chosen] });
      S.files.push(...r.added); $('#dlg').close(); refresh();
      flash(`Added ${r.added.length} file${r.added.length === 1 ? '' : 's'} to ${b.name}`);
    } catch (err) { flash(err.message); }
  };
  draw();
  $('#pkQ').focus();
}

/* ================= events ================= */
const main = $('#main');
main.addEventListener('change', e => {
  const cb = e.target.closest('.ck input');
  if (cb) {
    const r = cb.closest('[data-k]');
    if (r.dataset.k === 'todos') toggleTodo(r.dataset.id, cb.checked); else toggleSlot(r.dataset.id, cb.checked);
    return;
  }
  if (e.target.id === 'bBrowser') { const b = bagOf(route.id); if (b) put('bags', { ...b, browser: e.target.value }, true); return; }
  if (e.target.id === 'fk') { ui.kind = e.target.value; V.todos.fill(); }
  if (e.target.id === 'fd') { ui.showDone = e.target.checked; V.todos.fill(); }
});
main.addEventListener('click', e => {
  const a = e.target.closest('[data-a]');
  if (a) {
    const act = a.dataset.a, r = a.closest('[data-k]');
    const coll = r?.dataset.k, item = coll ? S[coll].find(x => x.id === r.dataset.id) : null;
    const b = bagOf(route.id);
    if (act === 'edit' && item) ({ todos: editTodo, links: editLink, notes: editNote, slots: editSlot })[coll](item);
    else if (act === 'del' && item) removeWithUndo(coll, item, `Deleted “${item.title || item.url || 'item'}”`);
    else if (act === 'fopen' && item) openOnPc('file', item.id);
    else if (act === 'fshow' && item) openOnPc('file-folder', item.id);
    else if (act === 'fdel' && item) {
      if (item.path) { removeWithUndo('files', item, `Removed “${item.name}” from this bag. The file is still in your folder.`); }
      else if (confirm(`Delete “${item.name}”? It moves to Knapsack's trash folder (data/trash).`)) del('files', item.id);
    }
    else if (act === 'openlink' && item) {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return; // let the page open it normally
      e.preventDefault();
      call('POST', '/api/open', { kind: 'url', target: item.url, browser: linkBrowser(item) }).catch(() => window.open(item.url, '_blank', 'noopener'));
    }
    else if (act === 'folder') openOnPc('folder', a.dataset.p);
    else if (act === 'code') openOnPc('code', a.dataset.p);
    else if (act === 'openall' && b) {
      const br = b.browser || S.settings.browser || 'default';
      call('POST', '/api/open', { kind: 'url', target: S.links.filter(l => l.bag === b.id).map(l => l.url), browser: br, newWindow: true })
        .then(r => flash(`Opening ${r.opened} links in ${r.with}`)).catch(err => flash(err.message));
    }
    else if (act === 'pick' && b) pickFromFolder(b);
    else if (act === 'datadir') openOnPc('folder', INFO.dataDir);
    else if (act === 'quit') { call('POST', '/api/quit').finally(() => { $('#main').innerHTML = '<h1>Knapsack has stopped</h1><p class="sub">Start it again from its shortcut. You can close this window.</p>'; setConn(false); }); }
    else if (act === 'editbag' && b) editBag(b);
    else if (act === 'archive' && b) { put('bags', { ...b, archived: !b.archived }, true); flash(b.archived ? 'Unarchived' : 'Archived. Find it under “Show archived”.'); }
    else if (act === 'addnote') editNote(null);
    else if (act === 'upload') { $('#fileIn').value = ''; $('#fileIn').click(); }
    else if (act === 'bagdone') { ui.bagDone = !ui.bagDone; V.bag.fill(); }
    else if (act === 'newbag') editBag(null);
    else if (act === 'cfadd') addContest(Number(a.dataset.cid));
    return;
  }
  const g = e.target.closest('[data-g]');
  if (g) { ui.group = g.dataset.g; for (const x of document.querySelectorAll('#grp button')) x.setAttribute('aria-pressed', x === g); V.todos.fill(); return; }
  const t = e.target.closest('[data-t]');
  if (t) { ui.term = t.dataset.t; for (const x of document.querySelectorAll('#ft button')) x.setAttribute('aria-pressed', x === t); V.todos.fill(); return; }
  const d = e.target.closest('[data-day]');
  if (d) { ui.ttDay = +d.dataset.day; $('#sD').innerHTML = dayChips([ui.ttDay]); V.timetable.fill(); return; }
  const p = e.target.closest('[data-p]');
  if (p && route.v === 'timetable') $('#sD').innerHTML = dayChips(p.dataset.p === 'all' ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5]);
});
main.addEventListener('submit', e => {
  e.preventDefault();
  const id = e.target.id;
  if (id === 'qa') {
    const title = $('#qaT').value.trim(); if (!title) return;
    const bag = $('#qaB').value;
    put('todos', newTodo({ bag, title, kind: $('#qaK').value, due: $('#qaD').value }));
    localStorage.setItem('knapsack-lastBag', bag);
    $('#qaT').value = ''; $('#qaD').value = ''; $('#qaT').focus();
    flash('Added to ' + (bagOf(bag)?.name || 'todos'));
  } else if (id === 'cap') {
    capture($('#capT').value, route.id); $('#capT').value = '';
  } else if (id === 'bta') {
    const title = $('#btT').value.trim(); if (!title) return;
    put('todos', newTodo({ bag: route.id, title, kind: $('#btK').value, due: $('#btD').value }));
    $('#btT').value = ''; $('#btD').value = ''; $('#btT').focus();
  } else if (id === 'sf') {
    const title = $('#sT').value.trim(), start = $('#sS').value, end = $('#sE').value, days = readDays($('#sD'));
    if (!title) return;
    if (end <= start) return flash('End time must be after start time');
    if (!days.length) return flash('Pick at least one day');
    put('slots', { id: uid(), bag: $('#sB').value, title, start, end, days, created: Date.now() });
    $('#sT').value = ''; $('#sS').value = end;
    const [h, m] = end.split(':').map(Number); $('#sE').value = pad(Math.min(23, h + 1)) + ':' + pad(m);
    flash('Added ' + title);
  } else if (id === 'cfF') {
    S.settings.cf = $('#cfH').value.trim();
    call('PUT', '/api/settings', { cf: S.settings.cf }).then(() => { cfData = null; renderAll(); }).catch(e => flash(e.message));
  } else if (id === 'setF') {
    const next = { browser: $('#setB').value, appBrowser: $('#setA').value, cf: $('#setC').value.trim() };
    if (next.cf !== S.settings.cf) cfData = null;
    Object.assign(S.settings, next);
    call('PUT', '/api/settings', next).then(() => { flash('Settings saved'); renderAll(); }).catch(e => flash(e.message));
  }
});
// Enter adds from the capture box; Shift+Enter makes a new line.
main.addEventListener('keydown', e => {
  if (e.target.id === 'capT' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#cap').requestSubmit(); }
});
function addContest(cid) {
  const c = cfData?.contests.find(x => x.id === cid); if (!c) return;
  let bag = S.bags.find(b => b.kind === 'Contests' && !b.archived);
  if (!bag) {
    bag = { id: uid(), name: 'Codeforces', kind: 'Contests', color: '#d48a00', desc: '', folders: [], pinned: false, archived: false, created: Date.now() };
    put('bags', bag, true);
  }
  const st = new Date(c.start);
  put('todos', newTodo({ bag: bag.id, title: c.name, kind: 'contest', due: ymd(st), time: hm(st), note: 'https://codeforces.com/contests/' + c.id, cf: c.id }));
  flash('Added to ' + bag.name);
}

// Files: drop or paste into a bag page.
main.addEventListener('dragover', e => { if (route.v !== 'bag' || !bagOf(route.id)) return; e.preventDefault(); main.classList.add('drop'); });
main.addEventListener('dragleave', e => { if (!main.contains(e.relatedTarget)) main.classList.remove('drop'); });
main.addEventListener('drop', e => {
  main.classList.remove('drop');
  if (route.v !== 'bag' || !bagOf(route.id)) return;
  e.preventDefault();
  const files = [...(e.dataTransfer.files || [])];
  if (files.length) return upload(files, route.id);
  const text = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
  if (text) capture(text.split(/\r?\n/).filter(l => !l.startsWith('#')).join('\n'), route.id);
});
document.addEventListener('paste', e => {
  if (route.v !== 'bag' || !bagOf(route.id) || $('#dlg').open) return;
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) { e.preventDefault(); upload(files, route.id); return; }
  const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  const text = e.clipboardData?.getData('text/plain') || '';
  if (!inField && text.trim()) { e.preventDefault(); capture(text, route.id); }
});
$('#fileIn').addEventListener('change', e => { if (route.v === 'bag') upload([...e.target.files], route.id); });

$('#undo').addEventListener('click', () => {
  const items = undoBuf; undoBuf = [];
  for (const { coll, obj } of items) put(coll, obj);
  $('#toast').classList.remove('on');
});
$('#newBag').addEventListener('click', () => editBag(null));
$('#arch').addEventListener('click', () => { showArch = !showArch; refresh(); });
$('#q').addEventListener('input', () => {
  if ($('#q').value.trim() && route.v !== 'search') location.hash = '#search';
  else if (route.v === 'search') V.search.fill();
});
$('#q').addEventListener('keydown', e => { if (e.key === 'Escape') { $('#q').value = ''; if (route.v === 'search') location.hash = '#today'; } });
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#q').focus(); $('#q').select(); }
});
window.addEventListener('hashchange', () => { parseRoute(); ui.bagDone = false; renderAll(); window.scrollTo(0, 0); });

function tick() { $('#clock').textContent = hm(new Date()); }
let lastDay = today();
setInterval(() => {
  tick();
  if ($('#dlg').open) return;
  const active = document.activeElement;
  const typing = active && main.contains(active) && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName);
  if (today() !== lastDay) { lastDay = today(); if (!typing) renderAll(); }
  else if (!typing && (route.v === 'today' || route.v === 'timetable')) refresh();
}, 30000);
// Pick up changes made elsewhere (another tab, or Claude editing data/db.json via the API) when you come back.
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || $('#dlg').open) return;
  try {
    const fresh = await call('GET', '/api/state');
    const bagsChanged = JSON.stringify(fresh.bags) !== JSON.stringify(S.bags);
    S = fresh; setConn(true);
    bagsChanged ? renderAll() : refresh();
  } catch { setConn(false); }
});

tick();
parseRoute();
load();
}
