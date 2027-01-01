'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');
const { DatabaseSync } = require('node:sqlite');

/* =====================================================
   CONFIGURATION & AUTH (ZERO PLAINTEXT CREDENTIALS)
===================================================== */
const ROOT_DIR = __dirname;
const DB_DIR = path.join(ROOT_DIR, 'db');
const BACKUP_DIR = path.join(DB_DIR, 'backups');
const DB_PATH = path.join(DB_DIR, 'sonarpur.db');
const PORT = Number(process.env.PORT || 8773);
const HOST = process.env.HOST || '127.0.0.1';
const HOURLY_BACKUP_MS = 60 * 60 * 1000;
const MAX_BACKUPS_TO_KEEP = 48;

const AUTH_SALT = 'smv-portal-2026::';
const CREDENTIAL_HASHES = {
  admin: '5a3f6c76d5b7f8d70605a69c407aa74a20b153dc34ec49142307b3e39a3827ae',
  upser_user: '5a3f6c76d5b7f8d70605a69c407aa74a20b153dc34ec49142307b3e39a3827ae'
};
const USER_ROLES = {
  admin: 'admin',
  upser_user: 'super_user'
};

// Ephemeral HMAC key persisted cleanly inside db/token.secret so restarts preserve sessions
function getTokenSecret() {
  fs.mkdirSync(DB_DIR, { recursive: true });
  const secretPath = path.join(DB_DIR, '.token.secret');
  if (fs.existsSync(secretPath)) {
    const val = fs.readFileSync(secretPath, 'utf8').trim();
    if (val.length >= 32) return val;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretPath, generated, { encoding: 'utf8', mode: 0o600 });
  return generated;
}

const TOKEN_SECRET = getTokenSecret();

const DEFAULT_SESSIONS = ['2026–27', '2025–26', '2024–25', '2023–24'];
const DEFAULT_HOME_BUTTONS = [
  { id: 'hb-1', name: 'CU Circular & Rules', icon: '📜', link: 'cu-circular-rules.html', visible: true, newTab: false },
  { id: 'hb-2', name: 'Routine', icon: '🕒', link: 'routine.html', visible: true, newTab: false },
  { id: 'hb-3', name: 'Subject Combination', icon: '📚', link: 'Combination-2026-For-College-Website.pdf', visible: true, newTab: true },
  { id: 'hb-4', name: 'Admission NSOU 2026', icon: '🏛', link: 'https://wbnsou.ac.in/', visible: true, newTab: true }
];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.txt': 'text/plain; charset=utf-8'
};

/* =====================================================
   IST TIME & HELPERS
===================================================== */
function formatIstTimestamp(dateObj = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    }).format(dateObj) + ' IST';
  } catch {
    return dateObj.toISOString() + ' IST';
  }
}

function sha256Hex(str) {
  return crypto.createHash('sha256').update(String(str), 'utf8').digest('hex');
}

function signToken(payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(body).digest('base64url');
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    if (!parsed.username || !USER_ROLES[parsed.username]) return null;
    return parsed;
  } catch {
    return null;
  }
}

function inferSessionFromYearMonth(yearNum, monthIndex0) {
  if (!yearNum || Number.isNaN(yearNum)) return DEFAULT_SESSIONS[0];
  const startYr = monthIndex0 >= 6 ? yearNum : yearNum - 1;
  return `${startYr}–${String(startYr + 1).slice(-2)}`;
}

const MONTH_MAP = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11
};
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parseIsoFields(isoStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoStr || '');
  if (!m) return null;
  const yr = parseInt(m[1], 10);
  const mIdx = Math.max(0, Math.min(11, parseInt(m[2], 10) - 1));
  const dy = m[3];
  const mon = MONTH_NAMES[mIdx];
  return {
    isoDate: isoStr,
    day: dy,
    month: mon,
    year: String(yr),
    dateRaw: `${dy}-${mon}-${String(yr).slice(-2)}`
  };
}

/* =====================================================
   SQLITE DATABASE + BACKUP & AUTO-RECOVERY ENGINE
===================================================== */
let activeDb = null;
let lastHealthReport = {
  status: 'Healthy',
  lastBackupAt: null,
  lastBackupFile: null,
  lastRecoveryAt: null,
  lastRecoveryReason: null
};

function createSchema(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA synchronous = NORMAL;

    CREATE TABLE IF NOT EXISTS sessions (
      name TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notices (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      iso_date TEXT NOT NULL,
      day TEXT NOT NULL,
      month TEXT NOT NULL,
      year TEXT NOT NULL,
      date_raw TEXT NOT NULL,
      session TEXT NOT NULL,
      categories_json TEXT NOT NULL,
      category TEXT NOT NULL,
      folder TEXT DEFAULT '',
      file TEXT DEFAULT '',
      remote_file TEXT DEFAULT '',
      files_json TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      date TEXT NOT NULL,
      iso_date TEXT NOT NULL,
      session TEXT NOT NULL,
      folder TEXT DEFAULT '',
      cover_json TEXT,
      files_json TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS home_buttons (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      icon TEXT NOT NULL,
      link TEXT NOT NULL,
      visible INTEGER NOT NULL DEFAULT 1,
      new_tab INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS record_logs (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      user TEXT NOT NULL,
      role TEXT NOT NULL,
      section TEXT NOT NULL,
      action TEXT NOT NULL,
      title TEXT NOT NULL,
      details TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS popups (
      id TEXT PRIMARY KEY,
      title TEXT DEFAULT '',
      image_json TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
  `);
}

function listBackupsDesc() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  return fs.readdirSync(BACKUP_DIR)
    .filter(f => f.endsWith('.db'))
    .map(name => {
      const fullPath = path.join(BACKUP_DIR, name);
      const stat = fs.statSync(fullPath);
      return { name, fullPath, size: stat.size, mtimeMs: stat.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
}

function verifyDbFileIntegrity(filePath) {
  let checkDb = null;
  try {
    checkDb = new DatabaseSync(filePath, { readOnly: true });
    const row = checkDb.prepare('PRAGMA quick_check').get();
    return Boolean(row && row.quick_check === 'ok');
  } catch {
    return false;
  } finally {
    if (checkDb) {
      try { checkDb.close(); } catch { /* ignore */ }
    }
  }
}

function createVerifiedBackup(reason = 'hourly') {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  if (!activeDb) return null;

  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const finalName = `sonarpur-${stamp}-${reason}.db`;
  const tmpPath = path.join(BACKUP_DIR, `.tmp-${finalName}`);
  const finalPath = path.join(BACKUP_DIR, finalName);

  try {
    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    const escaped = tmpPath.replace(/'/g, "''");
    activeDb.exec(`VACUUM INTO '${escaped}';`);

    if (!verifyDbFileIntegrity(tmpPath)) {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      throw new Error('Backup integrity check failed');
    }

    fs.renameSync(tmpPath, finalPath);
    lastHealthReport.lastBackupAt = formatIstTimestamp(new Date());
    lastHealthReport.lastBackupFile = finalName;

    // Enforce retention cap
    const all = listBackupsDesc();
    for (let i = MAX_BACKUPS_TO_KEEP; i < all.length; i++) {
      try { fs.unlinkSync(all[i].fullPath); } catch { /* ignore */ }
    }
    return { name: finalName, path: finalPath };
  } catch (err) {
    if (fs.existsSync(tmpPath)) {
      try { fs.unlinkSync(tmpPath); } catch { /* ignore */ }
    }
    console.error('[DB Backup Error]', err.message);
    return null;
  }
}

function closeActiveDb() {
  if (activeDb) {
    try { activeDb.close(); } catch { /* ignore */ }
    activeDb = null;
  }
}

function quarantineBadDbFiles() {
  const ts = Date.now();
  for (const suffix of ['', '-wal', '-shm']) {
    const p = DB_PATH + suffix;
    if (fs.existsSync(p)) {
      try {
        fs.renameSync(p, path.join(DB_DIR, `corrupt-${ts}${suffix}.db.bak`));
      } catch {
        try { fs.unlinkSync(p); } catch { /* ignore */ }
      }
    }
  }
}

function recoverFromLatestBackup(reason, specificBackupName = null) {
  console.warn(`[DB Auto-Recovery Triggered] Reason: ${reason}`);
  closeActiveDb();

  const backups = listBackupsDesc();
  const candidates = specificBackupName
    ? backups.filter(b => b.name === specificBackupName)
    : backups;

  for (const cand of candidates) {
    if (verifyDbFileIntegrity(cand.fullPath)) {
      quarantineBadDbFiles();
      fs.copyFileSync(cand.fullPath, DB_PATH);
      activeDb = new DatabaseSync(DB_PATH);
      createSchema(activeDb);
      const istNow = formatIstTimestamp(new Date());
      lastHealthReport.status = 'Recovered';
      lastHealthReport.lastRecoveryAt = istNow;
      lastHealthReport.lastRecoveryReason = `${reason} -> Restored from ${cand.name}`;
      insertLogEntry(activeDb, {
        timestamp: istNow,
        user: 'SYSTEM',
        role: 'system',
        section: 'Database',
        action: 'Edit',
        title: `Auto-Recovered from ${cand.name}`,
        details: reason
      });
      console.log(`[DB Auto-Recovery Succeeded] Restored ${cand.name}`);
      return cand.name;
    }
  }
  return null;
}

function seedInitialDataIfEmpty(db) {
  const noticeCount = db.prepare('SELECT COUNT(*) AS cnt FROM notices').get().cnt;
  const eventCount = db.prepare('SELECT COUNT(*) AS cnt FROM events').get().cnt;
  const btnCount = db.prepare('SELECT COUNT(*) AS cnt FROM home_buttons').get().cnt;

  if (noticeCount > 0 || eventCount > 0 || btnCount > 0) return;

  let seed = { achievements: [], events: [], notices: [] };
  const campusJsPath = path.join(ROOT_DIR, 'js', 'campus-data.js');
  if (fs.existsSync(campusJsPath)) {
    try {
      const code = fs.readFileSync(campusJsPath, 'utf8');
      const ctx = { window: {} };
      vm.runInNewContext(code, ctx);
      if (ctx.window && ctx.window.SM_DATA) seed = ctx.window.SM_DATA;
    } catch (e) {
      console.warn('[Seed Warning] Could not parse campus-data.js:', e.message);
    }
  }

  const sessionSet = new Set(DEFAULT_SESSIONS);
  const now = Date.now();

  const insertNotice = db.prepare(`
    INSERT INTO notices (id, title, iso_date, day, month, year, date_raw, session, categories_json, category, folder, file, remote_file, files_json, sort_order, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN IMMEDIATE;');
  try {
    (seed.notices || []).forEach((n, idx) => {
      const mIdx = MONTH_MAP[String(n.month || '').toLowerCase()];
      let yr = parseInt(n.year, 10) || 2026;
      if (yr < 100) yr += 2000;
      const dy = String(parseInt(n.day || '1', 10)).padStart(2, '0');
      const isoDate = mIdx !== undefined ? `${yr}-${String(mIdx + 1).padStart(2, '0')}-${dy}` : '2026-01-01';
      const session = inferSessionFromYearMonth(yr, mIdx !== undefined ? mIdx : 0);
      sessionSet.add(session);
      const cats = [n.category || 'General'];
      const files = (n.file || n.remoteFile)
        ? [{
            id: 'seed-n-' + (n.id || idx),
            name: String(n.file || n.remoteFile).split('/').pop() || 'circular.pdf',
            type: 'application/pdf',
            source: 'url',
            url: n.file || n.remoteFile,
            remoteFile: n.remoteFile || ''
          }]
        : [];
      insertNotice.run(
        String(n.id || 'n-' + idx),
        n.title || 'Untitled Notice',
        isoDate,
        n.day || dy,
        n.month || 'Jan',
        String(yr),
        n.dateRaw || '',
        session,
        JSON.stringify(cats),
        cats[0],
        n.folder || '',
        n.file || '',
        n.remoteFile || '',
        JSON.stringify(files),
        idx + 1,
        now - idx
      );
    });

    const insertEvent = db.prepare(`
      INSERT INTO events (id, kind, title, date, iso_date, session, folder, cover_json, files_json, sort_order, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const seedEventsList = (arr, kind) => {
      (arr || []).forEach((ev, idx) => {
        const dStr = ev.date || '2026-01';
        const isoDate = /^\d{4}-\d{2}-\d{2}$/.test(dStr) ? dStr : ( /^\d{4}-\d{2}$/.test(dStr) ? `${dStr}-01` : '2026-01-01' );
        const yr = parseInt(isoDate.slice(0, 4), 10) || 2026;
        const mIdx = (parseInt(isoDate.slice(5, 7), 10) || 1) - 1;
        const session = inferSessionFromYearMonth(yr, mIdx);
        sessionSet.add(session);
        const cover = ev.cover
          ? { id: `${kind}-cov-${idx}`, name: String(ev.cover).split('/').pop(), type: 'image/*', source: 'url', url: ev.cover }
          : null;
        const files = Array.isArray(ev.images)
          ? ev.images.map((src, i) => ({
              id: `${kind}-img-${idx}-${i}`,
              name: String(src).split('/').pop() || `photo-${i + 1}`,
              type: 'image/*',
              source: 'url',
              url: src
            }))
          : [];
        insertEvent.run(
          String(ev.id || `${kind}-${idx}`),
          kind,
          ev.title || 'Untitled Event',
          ev.date || isoDate.slice(0, 7),
          isoDate,
          session,
          ev.folder || '',
          cover ? JSON.stringify(cover) : null,
          JSON.stringify(files),
          idx + 1,
          now - idx
        );
      });
    };

    seedEventsList(seed.events, 'college');
    seedEventsList(seed.achievements, 'staff');

    const insertSession = db.prepare('INSERT OR IGNORE INTO sessions (name, created_at) VALUES (?, ?)');
    Array.from(sessionSet).sort((a, b) => b.localeCompare(a)).forEach((s, i) => {
      insertSession.run(s, now - i);
    });

    const insertBtn = db.prepare('INSERT INTO home_buttons (id, name, icon, link, visible, new_tab, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)');
    DEFAULT_HOME_BUTTONS.forEach((b, idx) => {
      insertBtn.run(b.id, b.name, b.icon, b.link, b.visible ? 1 : 0, b.newTab ? 1 : 0, idx);
    });

    db.exec('COMMIT;');
  } catch (err) {
    try { db.exec('ROLLBACK;'); } catch { /* ignore */ }
    throw err;
  }
}

function seedPopupsIfEmpty(db) {
  const cnt = db.prepare('SELECT COUNT(*) AS cnt FROM popups').get().cnt;
  if (cnt > 0) return;
  const newYearPath = path.join(ROOT_DIR, 'Pop-Up', 'NewYear.jpeg');
  const fallbackFile = fs.existsSync(newYearPath) ? 'NewYear.jpeg' : 'Christmas.jpeg';
  const filePath = path.join(ROOT_DIR, 'Pop-Up', fallbackFile);
  if (!fs.existsSync(filePath)) return;
  const imgMeta = {
    id: fallbackFile === 'NewYear.jpeg' ? 'seed-pu-newyear' : 'seed-pu-christmas',
    name: fallbackFile,
    type: 'image/jpeg',
    source: 'url',
    url: `Pop-Up/${fallbackFile}`
  };
  db.prepare(`
    INSERT INTO popups (id, title, image_json, enabled, sort_order, created_at)
    VALUES (?, ?, ?, 1, 0, ?)
  `).run(
    fallbackFile === 'NewYear.jpeg' ? 'pu-newyear-1' : 'pu-christmas-1',
    fallbackFile === 'NewYear.jpeg' ? 'Happy New Year 2027' : 'Christmas Greeting',
    JSON.stringify(imgMeta),
    Date.now()
  );
}

function initDatabase() {
  fs.mkdirSync(DB_DIR, { recursive: true });
  fs.mkdirSync(BACKUP_DIR, { recursive: true });

  let openedHealthy = false;
  if (fs.existsSync(DB_PATH)) {
    try {
      const candidate = new DatabaseSync(DB_PATH);
      const qc = candidate.prepare('PRAGMA quick_check').get();
      if (qc && qc.quick_check === 'ok') {
        activeDb = candidate;
        createSchema(activeDb);
        openedHealthy = true;
      } else {
        candidate.close();
      }
    } catch (e) {
      console.warn('[DB Startup Check Failed]', e.message);
    }

    if (!openedHealthy) {
      const restored = recoverFromLatestBackup('Startup integrity check failed');
      if (restored) openedHealthy = true;
    }
  }

  if (!openedHealthy) {
    quarantineBadDbFiles();
    activeDb = new DatabaseSync(DB_PATH);
    createSchema(activeDb);
  }

  seedInitialDataIfEmpty(activeDb);
  seedPopupsIfEmpty(activeDb);

  // Run initial backup if no backups yet or newest backup is >= 55 minutes old
  const existingBackups = listBackupsDesc();
  if (!existingBackups.length || (Date.now() - existingBackups[0].mtimeMs) >= 55 * 60 * 1000) {
    createVerifiedBackup('startup');
  } else {
    lastHealthReport.lastBackupAt = formatIstTimestamp(new Date(existingBackups[0].mtimeMs));
    lastHealthReport.lastBackupFile = existingBackups[0].name;
  }

  // Schedule hourly verified snapshots
  const timer = setInterval(() => {
    withDb(() => {
      createVerifiedBackup('hourly');
    });
  }, HOURLY_BACKUP_MS);
  if (timer.unref) timer.unref();
}

function isRecoverableDbError(err) {
  const msg = String((err && err.message) || '').toLowerCase();
  const code = String((err && err.code) || '').toUpperCase();
  return (
    code.includes('SQLITE_CORRUPT') ||
    code.includes('SQLITE_NOTADB') ||
    code.includes('SQLITE_IOERR') ||
    code.includes('SQLITE_BUSY') ||
    msg.includes('malformed') ||
    msg.includes('not a database') ||
    msg.includes('database is locked') ||
    msg.includes('disk i/o error') ||
    msg.includes('corrupt')
  );
}

function withDb(fn) {
  try {
    if (!activeDb) initDatabase();
    return fn(activeDb);
  } catch (err) {
    if (isRecoverableDbError(err)) {
      const restored = recoverFromLatestBackup(`Runtime DB error: ${err.message}`);
      if (restored) {
        return fn(activeDb);
      }
    }
    throw err;
  }
}

function insertLogEntry(db, { timestamp, user, role, section, action, title, details }) {
  const id = 'log-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
  db.prepare(`
    INSERT INTO record_logs (id, timestamp, user, role, section, action, title, details, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, timestamp || formatIstTimestamp(new Date()), user, role || '', section, action, title, details || '', Date.now());
}

/* =====================================================
   DATA READERS (CLEAN DTO FORMAT FOR ADMIN & FRONTEND)
===================================================== */
function readPublicPayload(db) {
  const sessions = db.prepare('SELECT name FROM sessions ORDER BY name DESC').all().map(r => r.name);

  const notices = db.prepare('SELECT * FROM notices ORDER BY sort_order ASC, created_at DESC').all().map(r => ({
    id: r.id,
    title: r.title,
    isoDate: r.iso_date,
    day: r.day,
    month: r.month,
    year: r.year,
    dateRaw: r.date_raw,
    session: r.session,
    categories: JSON.parse(r.categories_json || '["General"]'),
    category: r.category,
    folder: r.folder || '',
    file: r.file || '',
    remoteFile: r.remote_file || '',
    files: JSON.parse(r.files_json || '[]')
  }));

  const mapEvent = (r) => ({
    id: r.id,
    title: r.title,
    date: r.date,
    isoDate: r.iso_date,
    session: r.session,
    folder: r.folder || '',
    cover: r.cover_json ? JSON.parse(r.cover_json) : null,
    files: JSON.parse(r.files_json || '[]')
  });

  const events = db.prepare("SELECT * FROM events WHERE kind = 'college' ORDER BY sort_order ASC, created_at DESC").all().map(mapEvent);
  const achievements = db.prepare("SELECT * FROM events WHERE kind = 'staff' ORDER BY sort_order ASC, created_at DESC").all().map(mapEvent);

  const homeButtons = db.prepare('SELECT * FROM home_buttons ORDER BY sort_order ASC').all().map(r => ({
    id: r.id,
    name: r.name,
    icon: r.icon,
    link: r.link,
    visible: Boolean(r.visible),
    newTab: Boolean(r.new_tab)
  }));

  const popups = db.prepare('SELECT * FROM popups ORDER BY sort_order ASC, created_at DESC').all().map(r => ({
    id: r.id,
    title: r.title || '',
    image: JSON.parse(r.image_json || 'null'),
    enabled: Boolean(r.enabled)
  }));

  return { sessions, notices, events, achievements, homeButtons, popups };
}

function sanitizeSegment(str, fallback = 'item') {
  const cleaned = String(str || '').trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').replace(/\s+/g, '-').replace(/-+/g, '-').slice(0, 72);
  return cleaned || fallback;
}

function saveUploadedFileToDisk({ section, titleSlug, filename, base64 }) {
  const allowedFolders = {
    notice: 'Notice',
    'college-event': 'Event',
    'staff-event': 'Staff Achievements',
    'pop-up': 'Pop-Up'
  };
  const topFolder = allowedFolders[section] || 'Notice';
  const safeSub = sanitizeSegment(titleSlug || 'uploads', 'uploads');
  const parsed = path.parse(String(filename || 'document.pdf'));
  const baseName = sanitizeSegment(parsed.name, 'file');
  const ext = (parsed.ext || '').replace(/[^a-zA-Z0-9.]/g, '').slice(0, 10) || '.bin';

  if (section === 'pop-up' && !/^\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(ext)) {
    throw new Error('Only image files (JPG, PNG, WEBP, GIF) are allowed for Pop Up uploads.');
  }

  const targetDir = section === 'pop-up'
    ? path.join(ROOT_DIR, topFolder)
    : path.join(ROOT_DIR, topFolder, safeSub);
  fs.mkdirSync(targetDir, { recursive: true });

  let finalFile = `${baseName}${ext}`;
  if (fs.existsSync(path.join(targetDir, finalFile))) {
    finalFile = `${baseName}-${Date.now().toString(36)}${ext}`;
  }
  const destPath = path.join(targetDir, finalFile);
  if (!destPath.startsWith(ROOT_DIR + path.sep)) {
    throw new Error('Invalid destination path');
  }

  const rawData = String(base64 || '').replace(/^data:[^;]+;base64,/, '');
  const buf = Buffer.from(rawData, 'base64');
  fs.writeFileSync(destPath, buf);

  const relUrl = section === 'pop-up'
    ? `${topFolder}/${finalFile}`
    : `${topFolder}/${safeSub}/${finalFile}`;
  return {
    id: 'disk-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    name: finalFile,
    size: buf.length,
    source: 'url',
    url: relUrl
  };
}

/* =====================================================
   HTTP SERVER & API ROUTER
===================================================== */
function readJsonBody(req, maxBytes = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) { resolve({}); return; }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function requireAuth(req, res, requireSuper = false) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const session = verifyToken(token);
  if (!session) {
    sendJson(res, 401, { ok: false, error: 'Unauthorized. Please sign in.' });
    return null;
  }
  if (requireSuper && session.role !== 'super_user') {
    sendJson(res, 403, { ok: false, error: 'Super User access required.' });
    return null;
  }
  return session;
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = decodeURIComponent(urlObj.pathname);

    // 1. Public Read Endpoint (Front-End Website)
    if (req.method === 'GET' && pathname === '/api/public/data') {
      const payload = withDb(db => readPublicPayload(db));
      return sendJson(res, 200, { ok: true, ...payload });
    }

    // 2. Login Endpoint
    if (req.method === 'POST' && pathname === '/api/login') {
      const body = await readJsonBody(req, 64 * 1024);
      const user = String(body.username || '').trim();
      const pass = String(body.password || '');
      const expected = CREDENTIAL_HASHES[user];
      const computed = sha256Hex(AUTH_SALT + pass);
      if (!expected || computed !== expected) {
        return sendJson(res, 401, { ok: false, error: 'Invalid username or password.' });
      }
      const role = USER_ROLES[user];
      const loginAt = formatIstTimestamp(new Date());
      const token = signToken({
        username: user,
        role,
        exp: Date.now() + 12 * 60 * 60 * 1000
      });
      return sendJson(res, 200, { ok: true, username: user, role, loginAt, token });
    }

    // 3. Authenticated Admin State
    if (req.method === 'GET' && pathname === '/api/admin/state') {
      const sess = requireAuth(req, res);
      if (!sess) return;
      const result = withDb((db) => {
        const data = readPublicPayload(db);
        const resp = {
          ok: true,
          sessions: data.sessions,
          notices: data.notices,
          collegeEvents: data.events,
          staffEvents: data.achievements,
          homeButtons: data.homeButtons,
          popups: data.popups
        };
        if (sess.role === 'super_user') {
          resp.logs = db.prepare('SELECT * FROM record_logs ORDER BY created_at DESC LIMIT 500').all();
          resp.dbHealth = {
            ...lastHealthReport,
            backupCount: listBackupsDesc().length,
            backups: listBackupsDesc().slice(0, 10).map(b => ({
              name: b.name,
              sizeKb: Math.round(b.size / 1024),
              timeIst: formatIstTimestamp(new Date(b.mtimeMs))
            }))
          };
        }
        return resp;
      });
      return sendJson(res, 200, result);
    }

    // 4. Add Academic Session
    if (req.method === 'POST' && pathname === '/api/admin/sessions') {
      const sess = requireAuth(req, res);
      if (!sess) return;
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim().replace(/-/g, '–');
      if (!name) return sendJson(res, 400, { ok: false, error: 'Session name required.' });
      withDb((db) => {
        const existing = db.prepare('SELECT name FROM sessions WHERE name = ?').get(name);
        if (!existing) {
          db.prepare('INSERT INTO sessions (name, created_at) VALUES (?, ?)').run(name, Date.now());
          insertLogEntry(db, {
            user: sess.username, role: sess.role,
            section: 'Session', action: 'Save', title: name,
            details: `Added academic session "${name}"`
          });
        }
      });
      return sendJson(res, 200, { ok: true, name });
    }

    // 5. File Upload to Disk (Notice/, Event/, Staff Achievements/)
    if (req.method === 'POST' && pathname === '/api/admin/upload') {
      const sess = requireAuth(req, res);
      if (!sess) return;
      const body = await readJsonBody(req, 35 * 1024 * 1024);
      const saved = saveUploadedFileToDisk(body);
      return sendJson(res, 200, { ok: true, file: saved });
    }

    // 6. Notices CRUD
    if (req.method === 'POST' && pathname === '/api/admin/notices') {
      const sess = requireAuth(req, res);
      if (!sess) return;
      const b = await readJsonBody(req);
      const id = 'n-' + Date.now();
      const isoDate = String(b.isoDate || new Date().toISOString().slice(0, 10));
      const df = parseIsoFields(isoDate) || parseIsoFields('2026-01-01');
      const cats = Array.isArray(b.categories) && b.categories.length ? b.categories : ['General'];
      const files = Array.isArray(b.files) ? b.files : [];
      const firstFile = files[0] ? (files[0].url || '') : '';
      const session = String(b.session || DEFAULT_SESSIONS[0]);
      const title = String(b.title || '').trim();
      if (!title) return sendJson(res, 400, { ok: false, error: 'Title required.' });

      withDb((db) => {
        const minOrder = db.prepare('SELECT COALESCE(MIN(sort_order), 1) AS m FROM notices').get().m;
        db.prepare(`
          INSERT INTO notices (id, title, iso_date, day, month, year, date_raw, session, categories_json, category, folder, file, remote_file, files_json, sort_order, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, '', ?, ?, ?)
        `).run(id, title, df.isoDate, df.day, df.month, df.year, df.dateRaw, session, JSON.stringify(cats), cats[0], firstFile, JSON.stringify(files), minOrder - 1, Date.now());
        insertLogEntry(db, {
          user: sess.username, role: sess.role,
          section: 'Notice', action: 'Save', title,
          details: `Session: ${session} | Categories: ${cats.join(', ')} | Files: ${files.length}`
        });
      });
      return sendJson(res, 200, { ok: true, id });
    }

    if (req.method === 'PUT' && pathname.startsWith('/api/admin/notices/')) {
      const sess = requireAuth(req, res);
      if (!sess) return;
      const id = pathname.slice('/api/admin/notices/'.length);
      const b = await readJsonBody(req);
      const isoDate = String(b.isoDate || new Date().toISOString().slice(0, 10));
      const df = parseIsoFields(isoDate) || parseIsoFields('2026-01-01');
      const cats = Array.isArray(b.categories) && b.categories.length ? b.categories : ['General'];
      const files = Array.isArray(b.files) ? b.files : [];
      const firstFile = files[0] ? (files[0].url || files[0].remoteFile || '') : '';
      const session = String(b.session || DEFAULT_SESSIONS[0]);
      const title = String(b.title || '').trim();
      if (!title) return sendJson(res, 400, { ok: false, error: 'Title required.' });

      withDb((db) => {
        db.prepare(`
          UPDATE notices SET title=?, iso_date=?, day=?, month=?, year=?, date_raw=?, session=?, categories_json=?, category=?, file=?, files_json=?
          WHERE id=?
        `).run(title, df.isoDate, df.day, df.month, df.year, df.dateRaw, session, JSON.stringify(cats), cats[0], firstFile, JSON.stringify(files), id);
        insertLogEntry(db, {
          user: sess.username, role: sess.role,
          section: 'Notice', action: 'Edit', title,
          details: `Session: ${session} | Categories: ${cats.join(', ')} | Files: ${files.length}`
        });
      });
      return sendJson(res, 200, { ok: true, id });
    }

    if (req.method === 'DELETE' && pathname.startsWith('/api/admin/notices/')) {
      const sess = requireAuth(req, res);
      if (!sess) return;
      const id = pathname.slice('/api/admin/notices/'.length);
      withDb((db) => {
        const row = db.prepare('SELECT title, session FROM notices WHERE id = ?').get(id);
        db.prepare('DELETE FROM notices WHERE id = ?').run(id);
        if (row) {
          insertLogEntry(db, {
            user: sess.username, role: sess.role,
            section: 'Notice', action: 'Delete', title: row.title,
            details: `Session: ${row.session}`
          });
        }
      });
      return sendJson(res, 200, { ok: true });
    }

    // 8b. Website Pop-Up CRUD (Image-only + Turn On/Off)
    if (req.method === 'POST' && pathname === '/api/admin/popups') {
      const sess = requireAuth(req, res);
      if (!sess) return;
      const b = await readJsonBody(req);
      if (!b.image || (!b.image.url && !b.image.id)) {
        return sendJson(res, 400, { ok: false, error: 'Pop Up image is required.' });
      }
      const id = 'pu-' + Date.now();
      const title = String(b.title || (b.image && b.image.name) || 'Website Pop Up').trim();
      const enabled = b.enabled === false ? 0 : 1;

      withDb((db) => {
        const minOrder = db.prepare('SELECT COALESCE(MIN(sort_order), 1) AS m FROM popups').get().m;
        db.prepare(`
          INSERT INTO popups (id, title, image_json, enabled, sort_order, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(id, title, JSON.stringify(b.image), enabled, minOrder - 1, Date.now());
        insertLogEntry(db, {
          user: sess.username, role: sess.role,
          section: 'Pop Up', action: 'Save', title,
          details: `Image: ${b.image.name || b.image.url} | Status: ${enabled ? 'Enabled (ON)' : 'Disabled (OFF)'}`
        });
      });
      return sendJson(res, 200, { ok: true, id });
    }

    if (req.method === 'PUT' && pathname.startsWith('/api/admin/popups/')) {
      const sess = requireAuth(req, res);
      if (!sess) return;
      const id = pathname.slice('/api/admin/popups/'.length);
      const b = await readJsonBody(req);
      if (!b.image || (!b.image.url && !b.image.id)) {
        return sendJson(res, 400, { ok: false, error: 'Pop Up image is required.' });
      }
      const title = String(b.title || (b.image && b.image.name) || 'Website Pop Up').trim();
      const enabled = b.enabled === false ? 0 : 1;

      withDb((db) => {
        db.prepare('UPDATE popups SET title=?, image_json=?, enabled=? WHERE id=?')
          .run(title, JSON.stringify(b.image), enabled, id);
        insertLogEntry(db, {
          user: sess.username, role: sess.role,
          section: 'Pop Up', action: 'Edit', title,
          details: `Image: ${b.image.name || b.image.url} | Status: ${enabled ? 'Enabled (ON)' : 'Disabled (OFF)'}`
        });
      });
      return sendJson(res, 200, { ok: true, id });
    }

    if (req.method === 'DELETE' && pathname.startsWith('/api/admin/popups/')) {
      const sess = requireAuth(req, res);
      if (!sess) return;
      const id = pathname.slice('/api/admin/popups/'.length);
      withDb((db) => {
        const row = db.prepare('SELECT title FROM popups WHERE id = ?').get(id);
        db.prepare('DELETE FROM popups WHERE id = ?').run(id);
        if (row) {
          insertLogEntry(db, {
            user: sess.username, role: sess.role,
            section: 'Pop Up', action: 'Delete', title: row.title || 'Website Pop Up',
            details: 'Deleted Pop Up'
          });
        }
      });
      return sendJson(res, 200, { ok: true });
    }

    // 7. Events CRUD (College Event & Staff Event)
    if (req.method === 'POST' && pathname === '/api/admin/events') {
      const sess = requireAuth(req, res);
      if (!sess) return;
      const b = await readJsonBody(req);
      const kind = b.kind === 'staff' ? 'staff' : 'college';
      const id = (kind === 'staff' ? 'se-' : 'ce-') + Date.now();
      const title = String(b.title || '').trim();
      if (!title) return sendJson(res, 400, { ok: false, error: 'Title required.' });
      const isoDate = String(b.isoDate || b.date || new Date().toISOString().slice(0, 10));
      const session = String(b.session || DEFAULT_SESSIONS[0]);
      const cover = b.cover || null;
      const files = Array.isArray(b.files) ? b.files : [];
      const secLabel = kind === 'staff' ? 'Staff Event' : 'College Event';

      withDb((db) => {
        const minOrder = db.prepare('SELECT COALESCE(MIN(sort_order), 1) AS m FROM events WHERE kind = ?').get(kind).m;
        db.prepare(`
          INSERT INTO events (id, kind, title, date, iso_date, session, folder, cover_json, files_json, sort_order, created_at)
          VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?)
        `).run(id, kind, title, isoDate, isoDate, session, cover ? JSON.stringify(cover) : null, JSON.stringify(files), minOrder - 1, Date.now());
        insertLogEntry(db, {
          user: sess.username, role: sess.role,
          section: secLabel, action: 'Save', title,
          details: `Session: ${session} | Cover: ${cover ? 'Yes' : 'No'} | Files: ${files.length}`
        });
      });
      return sendJson(res, 200, { ok: true, id });
    }

    if (req.method === 'PUT' && pathname.startsWith('/api/admin/events/')) {
      const sess = requireAuth(req, res);
      if (!sess) return;
      const id = pathname.slice('/api/admin/events/'.length);
      const b = await readJsonBody(req);
      const title = String(b.title || '').trim();
      if (!title) return sendJson(res, 400, { ok: false, error: 'Title required.' });
      const isoDate = String(b.isoDate || b.date || new Date().toISOString().slice(0, 10));
      const session = String(b.session || DEFAULT_SESSIONS[0]);
      const cover = b.cover || null;
      const files = Array.isArray(b.files) ? b.files : [];

      withDb((db) => {
        const existing = db.prepare('SELECT kind FROM events WHERE id = ?').get(id);
        const secLabel = existing && existing.kind === 'staff' ? 'Staff Event' : 'College Event';
        db.prepare(`
          UPDATE events SET title=?, date=?, iso_date=?, session=?, cover_json=?, files_json=? WHERE id=?
        `).run(title, isoDate, isoDate, session, cover ? JSON.stringify(cover) : null, JSON.stringify(files), id);
        insertLogEntry(db, {
          user: sess.username, role: sess.role,
          section: secLabel, action: 'Edit', title,
          details: `Session: ${session} | Cover: ${cover ? 'Yes' : 'No'} | Files: ${files.length}`
        });
      });
      return sendJson(res, 200, { ok: true, id });
    }

    if (req.method === 'DELETE' && pathname.startsWith('/api/admin/events/')) {
      const sess = requireAuth(req, res);
      if (!sess) return;
      const id = pathname.slice('/api/admin/events/'.length);
      withDb((db) => {
        const row = db.prepare('SELECT kind, title, session FROM events WHERE id = ?').get(id);
        db.prepare('DELETE FROM events WHERE id = ?').run(id);
        if (row) {
          insertLogEntry(db, {
            user: sess.username, role: sess.role,
            section: row.kind === 'staff' ? 'Staff Event' : 'College Event',
            action: 'Delete', title: row.title,
            details: `Session: ${row.session}`
          });
        }
      });
      return sendJson(res, 200, { ok: true });
    }

    // 8b. Website Pop-Up CRUD (Image-only + Turn On/Off)
    if (req.method === 'POST' && pathname === '/api/admin/popups') {
      const sess = requireAuth(req, res);
      if (!sess) return;
      const b = await readJsonBody(req);
      if (!b.image || (!b.image.url && !b.image.id)) {
        return sendJson(res, 400, { ok: false, error: 'Pop Up image is required.' });
      }
      const id = 'pu-' + Date.now();
      const title = String(b.title || (b.image && b.image.name) || 'Website Pop Up').trim();
      const enabled = b.enabled === false ? 0 : 1;

      withDb((db) => {
        const minOrder = db.prepare('SELECT COALESCE(MIN(sort_order), 1) AS m FROM popups').get().m;
        db.prepare(`
          INSERT INTO popups (id, title, image_json, enabled, sort_order, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(id, title, JSON.stringify(b.image), enabled, minOrder - 1, Date.now());
        insertLogEntry(db, {
          user: sess.username, role: sess.role,
          section: 'Pop Up', action: 'Save', title,
          details: `Image: ${b.image.name || b.image.url} | Status: ${enabled ? 'Enabled (ON)' : 'Disabled (OFF)'}`
        });
      });
      return sendJson(res, 200, { ok: true, id });
    }

    if (req.method === 'PUT' && pathname.startsWith('/api/admin/popups/')) {
      const sess = requireAuth(req, res);
      if (!sess) return;
      const id = pathname.slice('/api/admin/popups/'.length);
      const b = await readJsonBody(req);
      if (!b.image || (!b.image.url && !b.image.id)) {
        return sendJson(res, 400, { ok: false, error: 'Pop Up image is required.' });
      }
      const title = String(b.title || (b.image && b.image.name) || 'Website Pop Up').trim();
      const enabled = b.enabled === false ? 0 : 1;

      withDb((db) => {
        db.prepare('UPDATE popups SET title=?, image_json=?, enabled=? WHERE id=?')
          .run(title, JSON.stringify(b.image), enabled, id);
        insertLogEntry(db, {
          user: sess.username, role: sess.role,
          section: 'Pop Up', action: 'Edit', title,
          details: `Image: ${b.image.name || b.image.url} | Status: ${enabled ? 'Enabled (ON)' : 'Disabled (OFF)'}`
        });
      });
      return sendJson(res, 200, { ok: true, id });
    }

    if (req.method === 'DELETE' && pathname.startsWith('/api/admin/popups/')) {
      const sess = requireAuth(req, res);
      if (!sess) return;
      const id = pathname.slice('/api/admin/popups/'.length);
      withDb((db) => {
        const row = db.prepare('SELECT title FROM popups WHERE id = ?').get(id);
        db.prepare('DELETE FROM popups WHERE id = ?').run(id);
        if (row) {
          insertLogEntry(db, {
            user: sess.username, role: sess.role,
            section: 'Pop Up', action: 'Delete', title: row.title || 'Website Pop Up',
            details: 'Deleted Pop Up'
          });
        }
      });
      return sendJson(res, 200, { ok: true });
    }

    // 8. Home Buttons Save
    if (req.method === 'PUT' && pathname === '/api/admin/home-buttons') {
      const sess = requireAuth(req, res);
      if (!sess) return;
      const b = await readJsonBody(req);
      const btns = Array.isArray(b.buttons) ? b.buttons.slice(0, 6) : [];
      withDb((db) => {
        db.exec('BEGIN IMMEDIATE;');
        try {
          db.exec('DELETE FROM home_buttons;');
          const ins = db.prepare('INSERT INTO home_buttons (id, name, icon, link, visible, new_tab, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)');
          btns.forEach((btn, idx) => {
            const href = String(btn.link || '#').trim();
            const isNewTab = Boolean(btn.newTab || /^https?:\/\//i.test(href) || /\.pdf$/i.test(href));
            ins.run(
              String(btn.id || 'hb-' + (idx + 1)),
              String(btn.name || 'Button').trim(),
              String(btn.icon || '📌'),
              href,
              btn.visible === false ? 0 : 1,
              isNewTab ? 1 : 0,
              idx
            );
          });
          insertLogEntry(db, {
            user: sess.username, role: sess.role,
            section: 'Home Buttons', action: 'Edit',
            title: `Saved ${btns.length} Home Hero Button(s)`,
            details: btns.map(x => `${x.icon} ${x.name} (${x.visible === false ? 'Hidden' : 'Shown'})`).join(' | ')
          });
          db.exec('COMMIT;');
        } catch (err) {
          try { db.exec('ROLLBACK;'); } catch { /* ignore */ }
          throw err;
        }
      });
      return sendJson(res, 200, { ok: true });
    }

    // 8b. Website Pop-Up CRUD (Image-only + Turn On/Off)
    if (req.method === 'POST' && pathname === '/api/admin/popups') {
      const sess = requireAuth(req, res);
      if (!sess) return;
      const b = await readJsonBody(req);
      if (!b.image || (!b.image.url && !b.image.id)) {
        return sendJson(res, 400, { ok: false, error: 'Pop Up image is required.' });
      }
      const id = 'pu-' + Date.now();
      const title = String(b.title || (b.image && b.image.name) || 'Website Pop Up').trim();
      const enabled = b.enabled === false ? 0 : 1;

      withDb((db) => {
        const minOrder = db.prepare('SELECT COALESCE(MIN(sort_order), 1) AS m FROM popups').get().m;
        db.prepare(`
          INSERT INTO popups (id, title, image_json, enabled, sort_order, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(id, title, JSON.stringify(b.image), enabled, minOrder - 1, Date.now());
        insertLogEntry(db, {
          user: sess.username, role: sess.role,
          section: 'Pop Up', action: 'Save', title,
          details: `Image: ${b.image.name || b.image.url} | Status: ${enabled ? 'Enabled (ON)' : 'Disabled (OFF)'}`
        });
      });
      return sendJson(res, 200, { ok: true, id });
    }

    if (req.method === 'PUT' && pathname.startsWith('/api/admin/popups/')) {
      const sess = requireAuth(req, res);
      if (!sess) return;
      const id = pathname.slice('/api/admin/popups/'.length);
      const b = await readJsonBody(req);
      if (!b.image || (!b.image.url && !b.image.id)) {
        return sendJson(res, 400, { ok: false, error: 'Pop Up image is required.' });
      }
      const title = String(b.title || (b.image && b.image.name) || 'Website Pop Up').trim();
      const enabled = b.enabled === false ? 0 : 1;

      withDb((db) => {
        db.prepare('UPDATE popups SET title=?, image_json=?, enabled=? WHERE id=?')
          .run(title, JSON.stringify(b.image), enabled, id);
        insertLogEntry(db, {
          user: sess.username, role: sess.role,
          section: 'Pop Up', action: 'Edit', title,
          details: `Image: ${b.image.name || b.image.url} | Status: ${enabled ? 'Enabled (ON)' : 'Disabled (OFF)'}`
        });
      });
      return sendJson(res, 200, { ok: true, id });
    }

    if (req.method === 'DELETE' && pathname.startsWith('/api/admin/popups/')) {
      const sess = requireAuth(req, res);
      if (!sess) return;
      const id = pathname.slice('/api/admin/popups/'.length);
      withDb((db) => {
        const row = db.prepare('SELECT title FROM popups WHERE id = ?').get(id);
        db.prepare('DELETE FROM popups WHERE id = ?').run(id);
        if (row) {
          insertLogEntry(db, {
            user: sess.username, role: sess.role,
            section: 'Pop Up', action: 'Delete', title: row.title || 'Website Pop Up',
            details: 'Deleted Pop Up'
          });
        }
      });
      return sendJson(res, 200, { ok: true });
    }

    // 9. Super-User Record Log & Manual DB Backup / Restore
    if (req.method === 'GET' && pathname === '/api/admin/logs') {
      const sess = requireAuth(req, res, true);
      if (!sess) return;
      const logs = withDb(db => db.prepare('SELECT * FROM record_logs ORDER BY created_at DESC LIMIT 500').all());
      return sendJson(res, 200, { ok: true, logs });
    }

    if (req.method === 'POST' && pathname === '/api/admin/backup') {
      const sess = requireAuth(req, res, true);
      if (!sess) return;
      const created = withDb((db) => {
        insertLogEntry(db, {
          user: sess.username, role: sess.role,
          section: 'Database', action: 'Save',
          title: 'Manual Snapshot Backup',
          details: 'Verified SQLite backup triggered by Super User'
        });
        return createVerifiedBackup('manual');
      });
      return sendJson(res, created ? 200 : 500, {
        ok: Boolean(created),
        backup: created,
        dbHealth: { ...lastHealthReport, backupCount: listBackupsDesc().length }
      });
    }

    if (req.method === 'POST' && pathname === '/api/admin/restore') {
      const sess = requireAuth(req, res, true);
      if (!sess) return;
      const body = await readJsonBody(req);
      const restoredName = recoverFromLatestBackup(`Manual restore requested by ${sess.username}`, body.backupName || null);
      if (!restoredName) {
        return sendJson(res, 404, { ok: false, error: 'No valid backup archive found to restore.' });
      }
      return sendJson(res, 200, { ok: true, restored: restoredName });
    }

    // 10. Static Website File Serving
    let relPath = pathname === '/' ? '/index.html' : pathname;
    const safePath = path.normalize(path.join(ROOT_DIR, relPath));
    if (!safePath.startsWith(ROOT_DIR) || safePath.startsWith(DB_DIR)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }

    fs.stat(safePath, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404);
        return res.end('Not Found');
      }
      const ext = path.extname(safePath).toLowerCase();
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      const cacheHeader = (ext === '.html' || ext === '.js' || ext === '.css')
        ? 'no-cache, no-store, must-revalidate'
        : 'public, max-age=3600';
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': cacheHeader });
      fs.createReadStream(safePath).pipe(res);
    });
  } catch (err) {
    console.error('[Server Error]', err);
    sendJson(res, 500, { ok: false, error: err.message || 'Internal Server Error' });
  }
});

initDatabase();
server.listen(PORT, HOST, () => {
  console.log(`Sonarpur Mahavidyalaya server listening at http://${HOST}:${PORT}`);
  console.log(`SQLite DB active at ${DB_PATH} (Hourly auto-backups in ${BACKUP_DIR})`);
});
