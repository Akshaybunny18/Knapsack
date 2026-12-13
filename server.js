// Knapsack: a local workspace server. No dependencies: run `node server.js` (add --open to open the app window).
// Your data lives in ./data (db.json, uploaded files, daily backups) and never leaves this machine.
// The server listens on 127.0.0.1 only.
const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const PORT = Number(process.env.KNAPSACK_PORT) || 4317;
const ROOT = __dirname;
const PUB = path.join(ROOT, 'public');
const DATA = process.env.KNAPSACK_DATA ? path.resolve(process.env.KNAPSACK_DATA) : path.join(ROOT, 'data');
const FILES = path.join(DATA, 'files');
const BACKUPS = path.join(DATA, 'backups');
const TRASH = path.join(DATA, 'trash');
const DB_PATH = path.join(DATA, 'db.json');
const COLLS = ['bags', 'todos', 'links', 'notes', 'files', 'slots'];
const URL_BASE = `http://localhost:${PORT}`;
const WIN = process.platform === 'win32', MAC = process.platform === 'darwin';

for (const d of [DATA, FILES, BACKUPS]) fs.mkdirSync(d, { recursive: true });

/* ---------------- storage ---------------- */
function normalize(x) {
  for (const c of COLLS) x[c] ||= [];
  x.settings = { cf: '', browser: 'default', appBrowser: 'auto', ...(x.settings || {}) };
  x.version ||= 1;
  return x;
}
let db;
try {
  db = normalize(JSON.parse(fs.readFileSync(DB_PATH, 'utf8')));
} catch (e) {
  if (fs.existsSync(DB_PATH)) {
    const bad = DB_PATH + '.unreadable-' + Date.now();
    fs.copyFileSync(DB_PATH, bad); // never overwrite a file we could not read
    console.error('db.json could not be read; a copy was kept at', bad);
  }
  db = normalize({});
}

let saveTimer = null, ownMtime = 0, pending = false;
function save() {
  clearTimeout(saveTimer);
  pending = true;
  saveTimer = setTimeout(async () => {
    const tmp = DB_PATH + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify(db, null, 1));
    await fsp.rename(tmp, DB_PATH);
    ownMtime = fs.statSync(DB_PATH).mtimeMs;
    pending = false;
    backup();
  }, 150);
}
function backup() {
  const d = new Date();
  const name = `db-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
  fs.copyFile(DB_PATH, path.join(BACKUPS, name), () => {
    fs.readdir(BACKUPS, (err, list) => {
      if (!err) list.filter(f => f.startsWith('db-')).sort().slice(0, -30).forEach(f => fs.unlink(path.join(BACKUPS, f), () => {}));
    });
  });
}
// db.json edited by hand (or by an AI assistant) while running: load the edit instead of overwriting it.
fs.watchFile(DB_PATH, { interval: 1000 }, cur => {
  if (!cur.mtimeMs || cur.mtimeMs === ownMtime || pending) return;
  try { db = normalize(JSON.parse(fs.readFileSync(DB_PATH, 'utf8'))); ownMtime = cur.mtimeMs; console.log('Reloaded db.json after an outside edit'); }
  catch { /* half-written: wait for the next change */ }
});
function moveToTrash(p, label) {
  fs.mkdirSync(TRASH, { recursive: true });
  fs.rename(p, path.join(TRASH, Date.now() + '-' + label), () => {});
}

/* ---------------- browsers ---------------- */
// Which browsers are installed, for "open links with" and the app window.
const BROWSERS = (() => {
  const found = {};
  const env = k => process.env[k] || '';
  const cand = WIN ? {
    chrome: ['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA'].map(k => path.join(env(k), 'Google\\Chrome\\Application\\chrome.exe')),
    brave: ['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA'].map(k => path.join(env(k), 'BraveSoftware\\Brave-Browser\\Application\\brave.exe')),
    edge: ['ProgramFiles(x86)', 'ProgramFiles'].map(k => path.join(env(k), 'Microsoft\\Edge\\Application\\msedge.exe')),
    firefox: ['ProgramFiles', 'ProgramFiles(x86)'].map(k => path.join(env(k), 'Mozilla Firefox\\firefox.exe')),
    vivaldi: [path.join(env('LOCALAPPDATA'), 'Vivaldi\\Application\\vivaldi.exe')],
    arc: [path.join(env('LOCALAPPDATA'), 'Microsoft\\WindowsApps\\Arc.exe')]
  } : MAC ? {
    chrome: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
    brave: ['/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'],
    edge: ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
    firefox: ['/Applications/Firefox.app/Contents/MacOS/firefox'],
    vivaldi: ['/Applications/Vivaldi.app/Contents/MacOS/Vivaldi'],
    arc: ['/Applications/Arc.app/Contents/MacOS/Arc']
  } : {
    chrome: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium'],
    brave: ['/usr/bin/brave-browser', '/usr/bin/brave', '/snap/bin/brave'],
    edge: ['/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable'],
    firefox: ['/usr/bin/firefox', '/snap/bin/firefox'],
    vivaldi: ['/usr/bin/vivaldi', '/usr/bin/vivaldi-stable']
  };
  for (const [k, list] of Object.entries(cand)) {
    const hit = list.find(p => { try { return p && fs.statSync(p).isFile(); } catch { return false; } });
    if (hit) found[k] = hit;
  }
  return found;
})();
const BROWSER_NAMES = { chrome: 'Chrome', brave: 'Brave', edge: 'Edge', firefox: 'Firefox', vivaldi: 'Vivaldi', arc: 'Arc' };
const CHROMIUM = ['chrome', 'brave', 'edge', 'vivaldi'];

function detach(cmd, args) {
  const p = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
  p.on('error', e => console.error('Could not start', cmd, e.message));
  p.unref();
}
// Open a URL or file with the system's default handler (no shell parsing of & or %).
function openDefault(target) {
  if (WIN) return detach('rundll32.exe', ['url.dll,FileProtocolHandler', target]);
  detach(MAC ? 'open' : 'xdg-open', [target]);
}
function openUrls(urls, browser, newWindow) {
  const exe = BROWSERS[browser];
  if (!exe) { urls.forEach((u, i) => setTimeout(() => openDefault(u), i * 250)); return; }
  if (browser === 'firefox') return detach(exe, newWindow ? ['-new-window', ...urls] : urls);
  detach(exe, newWindow ? ['--new-window', ...urls] : urls);
}
// The app window: a Chromium browser in --app mode (no tabs or address bar), else a normal tab.
function openAppWindow() {
  const pref = db.settings.appBrowser;
  const pick = pref && pref !== 'auto' ? pref : ['chrome', 'edge', 'brave', 'vivaldi'].find(b => BROWSERS[b]);
  if (pick && CHROMIUM.includes(pick) && BROWSERS[pick]) return detach(BROWSERS[pick], ['--app=' + URL_BASE, '--window-size=1320,880']);
  openDefault(URL_BASE);
}
function revealInFolder(p) {
  if (WIN) return detach('explorer.exe', ['/select,', p]);
  if (MAC) return detach('open', ['-R', p]);
  detach('xdg-open', [path.dirname(p)]);
}
function openFolder(p) {
  if (WIN) return detach('explorer.exe', [p]);
  detach(MAC ? 'open' : 'xdg-open', [p]);
}
function openInCode(p) {
  if (WIN) return detach('cmd.exe', ['/c', 'code', p]);
  detach('code', [p]);
}

/* ---------------- helpers ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.py': 'text/plain; charset=utf-8',
  '.c': 'text/plain; charset=utf-8', '.cpp': 'text/plain; charset=utf-8', '.java': 'text/plain; charset=utf-8',
  '.csv': 'text/plain; charset=utf-8', '.log': 'text/plain; charset=utf-8', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ico': 'image/x-icon'
};
// File types that could run script in this origin are served sandboxed.
const RISKY = new Set(['.html', '.htm', '.svg', '.xml', '.xhtml', '.js', '.mjs']);
function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function readBody(req, limit = 500 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > limit) { reject(new Error('Too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
const json = async (req, limit = 5e6) => JSON.parse((await readBody(req, limit)).toString() || '{}');
const safeName = s => String(s || 'file').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^\.+/, '_').slice(0, 150) || 'file';
const safeId = s => /^[a-z0-9_-]{1,64}$/i.test(s) ? s : null;
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
function inside(base, p) { const r = path.relative(base, p); return !!r && !r.startsWith('..') && !path.isAbsolute(r); }
const isDir = p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const isFile = p => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const bagFolders = b => (b?.folders || []).map(f => path.resolve(f)).filter(isDir);
function filePath(f) { // absolute path of a file record
  if (f.path) return path.resolve(f.path);
  const p = path.join(FILES, safeId(f.bag) || '_', f.stored || '');
  return inside(FILES, p) ? p : null;
}
function uniquePath(dir, name) {
  let p = path.join(dir, name), k = 1;
  const ext = path.extname(name), base = path.basename(name, ext);
  while (fs.existsSync(p)) p = path.join(dir, `${base} (${k++})${ext}`);
  return p;
}
// Where a bag's dropped files go: one of its folders, or Knapsack's own storage.
function uploadDir(b) {
  const folders = bagFolders(b);
  if (b.saveTo === 'store' || !folders.length) return null;
  const want = b.saveDir && path.resolve(b.saveDir);
  return folders.find(f => f === want) || folders[0];
}
const SKIP_DIRS = new Set(['node_modules', '.git', '__pycache__', '.venv', 'venv', '.idea', '.vscode', '.next', 'dist', '.cache', '$RECYCLE.BIN']);
async function listFolder(root, max = 4000, maxDepth = 6) {
  const out = [];
  async function walk(dir, depth) {
    if (out.length >= max || depth > maxDepth) return;
    let ents; try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    ents.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of ents) {
      if (out.length >= max) return;
      if (e.name.startsWith('.') || e.name === 'desktop.ini' || e.name.startsWith('~$')) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) await walk(p, depth + 1); }
      else if (e.isFile()) {
        let st; try { st = await fsp.stat(p); } catch { continue; }
        out.push({ path: p, rel: path.relative(root, p), size: st.size, mtime: st.mtimeMs });
      }
    }
  }
  await walk(root, 0);
  return { root, files: out, truncated: out.length >= max };
}

/* ---------------- Codeforces + page titles ---------------- */
const cfCache = new Map();
async function cf(method, ttlMs) {
  const hit = cfCache.get(method);
  if (hit && Date.now() - hit.t < ttlMs) return hit.v;
  const r = await fetch('https://codeforces.com/api/' + method, { signal: AbortSignal.timeout(10000) });
  const j = await r.json();
  if (j.status !== 'OK') throw new Error(j.comment || 'Codeforces error');
  cfCache.set(method, { t: Date.now(), v: j.result });
  return j.result;
}
async function pageTitle(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(6000), redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (Knapsack local workspace)' } });
  if (!(r.headers.get('content-type') || '').includes('html')) return '';
  const text = (await r.text()).slice(0, 300000);
  const m = text.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || text.match(/property=["']og:title["'][^>]*content=["']([^"']+)/i);
  if (!m) return '';
  return m[1].replace(/\s+/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim().slice(0, 200);
}

/* ---------------- API ---------------- */
async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const m = req.method, what = parts[1];

  if (what === 'state' && m === 'GET') return send(res, 200, db);

  if (what === 'info' && m === 'GET') {
    return send(res, 200, {
      browsers: Object.keys(BROWSERS).map(id => ({ id, name: BROWSER_NAMES[id] || id })),
      dataDir: DATA, platform: process.platform, home: os.homedir()
    });
  }

  if (what === 'settings' && m === 'PUT') {
    db.settings = { ...db.settings, ...(await json(req, 1e6)) };
    save();
    return send(res, 200, db.settings);
  }

  if (COLLS.includes(what) && parts[2]) {
    const id = safeId(parts[2]);
    if (!id) return send(res, 400, { error: 'Bad id' });
    const list = db[what];
    if (m === 'PUT') {
      const item = await json(req);
      item.id = id;
      if (what === 'files') { // a file record's location can't be changed from the page
        const old = list.find(x => x.id === id);
        if (old) { item.path = old.path; item.stored = old.stored; }
        else if (item.stored || (item.path && !(bagFolders(db.bags.find(b => b.id === item.bag)).some(r => inside(r, path.resolve(item.path))) && isFile(item.path))))
          return send(res, 400, { error: 'Add files by uploading or picking them' }); // re-adding (undo) works only for files in the bag's own folders
      }
      const i = list.findIndex(x => x.id === id);
      if (i < 0) list.push(item); else list[i] = item;
      save();
      return send(res, 200, item);
    }
    if (m === 'DELETE') {
      const i = list.findIndex(x => x.id === id);
      if (i < 0) return send(res, 200, { ok: true });
      const [gone] = list.splice(i, 1);
      // Files Knapsack stored itself go to data/trash. Files that live in your own folders are never touched.
      if (what === 'files' && !gone.path) { const p = filePath(gone); if (p && fs.existsSync(p)) moveToTrash(p, gone.stored); }
      if (what === 'bags') {
        for (const c of ['todos', 'links', 'notes', 'files']) db[c] = db[c].filter(x => x.bag !== id);
        db.slots.forEach(s => { if (s.bag === id) s.bag = ''; });
        const dir = path.join(FILES, id);
        if (fs.existsSync(dir)) moveToTrash(dir, 'bag-' + id);
      }
      save();
      return send(res, 200, { ok: true });
    }
  }

  if (what === 'upload' && m === 'POST') {
    const bag = db.bags.find(b => b.id === url.searchParams.get('bag'));
    if (!bag) return send(res, 400, { error: 'Unknown bag' });
    const name = safeName(url.searchParams.get('name'));
    const buf = await readBody(req);
    const folder = uploadDir(bag);
    let rec;
    if (folder) {
      const p = uniquePath(folder, name);
      await fsp.writeFile(p, buf);
      rec = { id: newId(), bag: bag.id, name: path.basename(p), path: p, size: buf.length, type: req.headers['content-type'] || '', created: Date.now() };
    } else {
      const dir = path.join(FILES, bag.id);
      await fsp.mkdir(dir, { recursive: true });
      const p = uniquePath(dir, name);
      await fsp.writeFile(p, buf);
      rec = { id: newId(), bag: bag.id, name: path.basename(p), stored: path.basename(p), size: buf.length, type: req.headers['content-type'] || '', created: Date.now() };
    }
    db.files.push(rec);
    save();
    return send(res, 200, rec);
  }

  // Files already in a bag's folders, for "Add from folder".
  if (what === 'ls' && m === 'GET') {
    const bag = db.bags.find(b => b.id === url.searchParams.get('bag'));
    if (!bag) return send(res, 400, { error: 'Unknown bag' });
    const roots = [];
    for (const f of bagFolders(bag)) roots.push(await listFolder(f));
    return send(res, 200, { roots });
  }
  if (what === 'pick' && m === 'POST') {
    const { bag: bagId, paths } = await json(req, 2e6);
    const bag = db.bags.find(b => b.id === bagId);
    if (!bag) return send(res, 400, { error: 'Unknown bag' });
    const roots = bagFolders(bag), added = [];
    for (const raw of Array.isArray(paths) ? paths : []) {
      const p = path.resolve(String(raw));
      if (!roots.some(r => inside(r, p)) || !isFile(p)) continue;
      if (db.files.some(f => f.bag === bag.id && f.path && path.resolve(f.path) === p)) continue;
      const rec = { id: newId(), bag: bag.id, name: path.basename(p), path: p, size: fs.statSync(p).size, type: MIME[path.extname(p).toLowerCase()] || '', created: Date.now(), pinned: true };
      db.files.push(rec); added.push(rec);
    }
    save();
    return send(res, 200, { added });
  }

  if (what === 'open' && m === 'POST') {
    const { kind, target, browser, newWindow } = await json(req, 2e6);
    if (kind === 'url') {
      const urls = (Array.isArray(target) ? target : [target]).map(String).filter(u => /^https?:\/\//i.test(u));
      openUrls(urls, browser, !!newWindow);
      return send(res, 200, { opened: urls.length, with: BROWSER_NAMES[browser] || 'default browser' });
    }
    if (kind === 'folder' || kind === 'code') {
      // Only folders linked to a bag, or Knapsack's data folder.
      const p = path.resolve(String(target || ''));
      const allowed = p === DATA || db.bags.some(b => (b.folders || []).some(f => path.resolve(f) === p));
      if (!allowed) return send(res, 403, { error: 'Not a folder linked to a bag' });
      if (!fs.existsSync(p)) return send(res, 404, { error: 'That folder does not exist any more: ' + p });
      kind === 'code' ? openInCode(p) : openFolder(p);
      return send(res, 200, { ok: true });
    }
    if (kind === 'file' || kind === 'file-folder') {
      const f = db.files.find(x => x.id === target);
      const p = f && filePath(f);
      if (!p || !isFile(p)) return send(res, 404, { error: 'That file is missing. It may have been moved or renamed.' });
      kind === 'file-folder' ? revealInFolder(p) : openDefault(p);
      return send(res, 200, { ok: true });
    }
    if (kind === 'app') { openAppWindow(); return send(res, 200, { ok: true }); }
    return send(res, 400, { error: 'Unknown open kind' });
  }

  if (what === 'title' && m === 'GET') {
    const u = url.searchParams.get('url') || '';
    if (!/^https?:\/\//i.test(u)) return send(res, 200, { title: '' });
    try { return send(res, 200, { title: await pageTitle(u) }); } catch { return send(res, 200, { title: '' }); }
  }

  if (what === 'cf' && m === 'GET') {
    const out = { contests: [], user: null, rating: [], error: '' };
    try {
      const list = await cf('contest.list?gym=false', 15 * 60e3);
      out.contests = list.filter(c => c.phase === 'BEFORE').sort((a, b) => a.startTimeSeconds - b.startTimeSeconds).slice(0, 25)
        .map(c => ({ id: c.id, name: c.name, start: c.startTimeSeconds * 1000, dur: c.durationSeconds }));
    } catch (e) { out.error = 'Could not reach Codeforces: ' + e.message; }
    const h = String(db.settings.cf || '').trim();
    if (/^[A-Za-z0-9_.-]{1,40}$/.test(h)) {
      try {
        out.user = (await cf('user.info?handles=' + encodeURIComponent(h), 10 * 60e3))[0];
        out.rating = (await cf('user.rating?handle=' + encodeURIComponent(h), 10 * 60e3)).slice(-12)
          .map(r => ({ id: r.contestId, name: r.contestName, rank: r.rank, old: r.oldRating, new: r.newRating, t: r.ratingUpdateTimeSeconds * 1000 }));
      } catch (e) { out.error ||= 'Could not load handle ' + h + ': ' + e.message; }
    }
    return send(res, 200, out);
  }

  if (what === 'quit' && m === 'POST') {
    send(res, 200, { ok: true });
    clearTimeout(saveTimer);
    fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 1));
    setTimeout(() => process.exit(0), 200);
    return;
  }

  return send(res, 404, { error: 'Not found' });
}

/* ---------------- server ---------------- */
const server = http.createServer(async (req, res) => {
  try {
    // Only pages from this machine may talk to the server.
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) return send(res, 403, { error: 'Forbidden host' });
    const origin = req.headers.origin;
    if (origin && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return send(res, 403, { error: 'Forbidden origin' });

    const url = new URL(req.url, URL_BASE);
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);

    // /file/<id>/<name>: a bag's file, wherever it lives.
    if (url.pathname.startsWith('/file/')) {
      const id = decodeURIComponent(url.pathname.split('/')[2] || '');
      const f = db.files.find(x => x.id === id);
      const p = f && filePath(f);
      if (!p || !isFile(p)) return send(res, 404, 'This file is missing. It may have been moved, renamed or deleted.', 'text/plain; charset=utf-8');
      const ext = path.extname(p).toLowerCase();
      const head = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Content-Length': fs.statSync(p).size };
      if (RISKY.has(ext)) head['Content-Security-Policy'] = "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'";
      if (!MIME[ext]) head['Content-Disposition'] = 'inline; filename*=UTF-8\'\'' + encodeURIComponent(path.basename(p));
      res.writeHead(200, head);
      return fs.createReadStream(p).pipe(res);
    }

    const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    const p = path.join(PUB, rel);
    if (!inside(PUB, p) || !isFile(p)) return send(res, 404, 'Not found', 'text/plain');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(p).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(p).pipe(res);
  } catch (e) {
    console.error(e);
    send(res, 500, { error: String(e.message || e) });
  }
});

const wantOpen = process.argv.includes('--open');
server.on('error', e => {
  if (e.code === 'EADDRINUSE') {
    // Already running: just bring up a window.
    if (wantOpen) openAppWindow();
    console.log('Knapsack is already running at', URL_BASE);
    setTimeout(() => process.exit(0), 800);
  } else { console.error(e); process.exit(1); }
});
server.listen(PORT, '127.0.0.1', () => {
  console.log('Knapsack is running at', URL_BASE);
  if (wantOpen) openAppWindow();
});
