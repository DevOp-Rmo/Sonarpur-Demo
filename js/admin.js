(function () {
  'use strict';

  /* =====================================================
     AUTH & SECURITY (Salted SHA-256, zero plaintext keys)
  ===================================================== */
  const AUTH_SALT = 'smv-portal-2026::';
  const CREDENTIAL_HASHES = {
    admin: '5a3f6c76d5b7f8d70605a69c407aa74a20b153dc34ec49142307b3e39a3827ae',
    upser_user: '5a3f6c76d5b7f8d70605a69c407aa74a20b153dc34ec49142307b3e39a3827ae'
  };
  const USER_ROLES = {
    admin: 'admin',
    upser_user: 'super_user'
  };

  function sha256Hex(ascii) {
    const utf8 = unescape(encodeURIComponent(ascii));
    const K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    let H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const words = [];
    const bitLen = utf8.length * 8;
    for (let i = 0; i < utf8.length; i++) {
      words[i >> 2] |= (utf8.charCodeAt(i) & 0xff) << (24 - (i % 4) * 8);
    }
    words[bitLen >> 5] |= 0x80 << (24 - (bitLen % 32));
    words[(((bitLen + 64) >> 9) << 4) + 15] = bitLen;

    const rrot = (v, n) => (v >>> n) | (v << (32 - n));
    const w = new Array(64);
    for (let j = 0; j < words.length; j += 16) {
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        if (i < 16) {
          w[i] = words[j + i] | 0;
        } else {
          const s0 = rrot(w[i - 15], 7) ^ rrot(w[i - 15], 18) ^ (w[i - 15] >>> 3);
          const s1 = rrot(w[i - 2], 17) ^ rrot(w[i - 2], 19) ^ (w[i - 2] >>> 10);
          w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
        }
        const S1 = rrot(e, 6) ^ rrot(e, 11) ^ rrot(e, 25);
        const ch = (e & f) ^ (~e & g);
        const temp1 = (h + S1 + ch + K[i] + w[i]) | 0;
        const S0 = rrot(a, 2) ^ rrot(a, 13) ^ rrot(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + temp1) | 0;
        d = c; c = b; b = a; a = (temp1 + temp2) | 0;
      }
      H = [
        (H[0] + a) | 0, (H[1] + b) | 0, (H[2] + c) | 0, (H[3] + d) | 0,
        (H[4] + e) | 0, (H[5] + f) | 0, (H[6] + g) | 0, (H[7] + h) | 0
      ];
    }
    return H.map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
  }

  /* =====================================================
     CONSTANTS & STORAGE KEYS
  ===================================================== */
  const KEYS = {
    SESSION_USER: 'sm_admin_session_v1',
    NOTICES: 'sm_admin_notices_v1',
    COLLEGE_EVENTS: 'sm_admin_events_v1',
    STAFF_EVENTS: 'sm_admin_staff_events_v1',
    HOME_BUTTONS: 'sm_admin_home_buttons_v1',
    POPUPS: 'sm_admin_popups_v1',
    ACADEMIC_SESSIONS: 'sm_admin_sessions_v1',
    LOGS: 'sm_admin_logs_v1'
  };

  const DEFAULT_SESSIONS = ['2026–27', '2025–26', '2024–25', '2023–24'];

  const DEFAULT_HOME_BUTTONS = [
    { id: 'hb-1', name: 'CU Circular & Rules', icon: '📜', link: 'cu-circular-rules.html', visible: true, newTab: false },
    { id: 'hb-2', name: 'Routine', icon: '🕒', link: 'routine.html', visible: true, newTab: false },
    { id: 'hb-3', name: 'Subject Combination', icon: '📚', link: 'Combination-2026-For-College-Website.pdf', visible: true, newTab: true },
    { id: 'hb-4', name: 'Admission NSOU 2026', icon: '🏛', link: 'https://wbnsou.ac.in/', visible: true, newTab: true }
  ];

  const ICON_PACK = [
    '📜', '🕒', '📚', '🏛', '🎓', '📢', '📝', '📅',
    '🏆', '💼', '🔬', '🎨', '📊', '🌐', '📖', '🎯',
    '📌', '🏛️', '👩‍🎓', '💻', '🔔', '📂', '🛡️', '✨'
  ];

  const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTH_MAP = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
    jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11
  };

  /* =====================================================
     BACKEND REST API + FALLBACK CLIENT STORE
  ===================================================== */
  let useServerApi = false;

  async function detectBackendServer() {
    if (!window.location.protocol.startsWith('http')) return false;
    try {
      const res = await fetch('/api/public/data', { cache: 'no-store' });
      if (!res.ok) return false;
      const d = await res.json();
      return Boolean(d && d.ok);
    } catch {
      return false;
    }
  }

  function clearStaleBrowserTestStorage() {
    try {
      Object.values(KEYS).forEach(k => {
        if (k !== KEYS.SESSION_USER) localStorage.removeItem(k);
      });
      if (window.indexedDB) indexedDB.deleteDatabase('sm_admin_files_db');
    } catch { /* ignore */ }
  }

  async function apiRequest(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body && !(options.body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
    }
    if (state.sessionUser && state.sessionUser.token) {
      headers['Authorization'] = `Bearer ${state.sessionUser.token}`;
    }
    const res = await fetch(url, { ...options, headers, cache: 'no-store' });
    const data = await res.json().catch(() => ({ ok: false, error: 'Invalid server response' }));
    if (res.status === 401 && url !== '/api/login') {
      logoutWorkspace();
      throw new Error('Session expired. Please sign in again.');
    }
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  /* =====================================================
     INDEXEDDB FILE FALLBACK (ONLY WHEN STATIC / FILE://)
  ===================================================== */
  const IDB_NAME = 'sm_admin_files_db';
  const IDB_STORE = 'files';
  let idbPromise = null;
  const blobUrlCache = new Map();

  function openFilesDb() {
    if (idbPromise) return idbPromise;
    idbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('IndexedDB is unavailable in this browser.'));
        return;
      }
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Failed to open file store'));
    });
    return idbPromise;
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('Failed reading file'));
      reader.readAsDataURL(file);
    });
  }

  async function uploadOrSaveFile(file, sectionKey, titleText) {
    if (useServerApi) {
      const dataBase64 = await fileToBase64(file);
      const res = await apiRequest('/api/admin/upload', {
        method: 'POST',
        body: JSON.stringify({
          section: sectionKey,
          titleSlug: titleText || sectionKey,
          filename: file.name || 'attachment',
          dataBase64
        })
      });
      return { ...res.file, type: file.type || '' };
    }
    const id = 'idb-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    const buf = await file.arrayBuffer();
    const record = {
      id,
      name: file.name || 'file',
      type: file.type || 'application/octet-stream',
      size: file.size || buf.byteLength,
      buffer: buf
    };
    const db = await openFilesDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return { id, name: record.name, type: record.type, size: record.size, source: 'idb' };
  }

  async function getFileUrlFromDb(id) {
    if (!id) return null;
    if (blobUrlCache.has(id)) return blobUrlCache.get(id);
    const db = await openFilesDb();
    const rec = await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (!rec) return null;
    const blob = rec.blob || new Blob([rec.buffer], { type: rec.type || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    blobUrlCache.set(id, url);
    return { url, name: rec.name, type: rec.type, size: rec.size };
  }

  /* =====================================================
     DATE & SESSION HELPERS
  ===================================================== */
  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatIstTimestamp(dateObj = new Date()) {
    try {
      const formatted = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true
      }).format(dateObj);
      return formatted + ' IST';
    } catch {
      return dateObj.toISOString() + ' IST';
    }
  }

  function inferSessionFromYearMonth(yearNum, monthIndex0) {
    if (!yearNum || isNaN(yearNum)) return DEFAULT_SESSIONS[0];
    const startYr = monthIndex0 >= 6 ? yearNum : yearNum - 1;
    const endShort = String(startYr + 1).slice(-2);
    return `${startYr}–${endShort}`;
  }

  function parseIsoDateToNoticeFields(isoStr) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoStr || '');
    if (!m) return null;
    const yr = parseInt(m[1], 10);
    const moIdx = Math.max(0, Math.min(11, parseInt(m[2], 10) - 1));
    const dy = m[3];
    const mon = MONTH_NAMES[moIdx];
    return {
      isoDate: isoStr,
      day: dy,
      month: mon,
      year: String(yr),
      dateRaw: `${dy}-${mon}-${String(yr).slice(-2)}`
    };
  }

  function parseNoticeDateRawToIso(n) {
    if (n.isoDate && /^\d{4}-\d{2}-\d{2}$/.test(n.isoDate)) return n.isoDate;
    const mIdx = MONTH_MAP[String(n.month || '').toLowerCase()];
    let yr = parseInt(n.year, 10);
    if (yr < 100) yr += 2000;
    const dy = String(parseInt(n.day || '1', 10)).padStart(2, '0');
    if (mIdx !== undefined && yr) {
      return `${yr}-${String(mIdx + 1).padStart(2, '0')}-${dy}`;
    }
    return new Date().toISOString().slice(0, 10);
  }

  function parseEventDateToIso(dateStr) {
    if (!dateStr) return new Date().toISOString().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
    if (/^\d{4}-\d{2}$/.test(dateStr)) return dateStr + '-01';
    return new Date().toISOString().slice(0, 10);
  }

  function formatDisplayDate(isoStr) {
    const f = parseIsoDateToNoticeFields(isoStr);
    if (!f) return isoStr || '';
    return `${f.day} ${f.month} ${f.year}`;
  }

  function todayIsoLocal() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  /* =====================================================
     STATE & STORE HYDRATION
  ===================================================== */
  const state = {
    sessionUser: null,
    sessions: [],
    notices: [],
    collegeEvents: [],
    staffEvents: [],
    homeButtons: [],
    popups: [],
    logs: [],
    dbHealth: null,
    editingNoticeId: null,
    pendingNoticeFiles: [],
    editingCeId: null,
    pendingCeCover: null,
    pendingCeFiles: [],
    editingSeId: null,
    pendingSeCover: null,
    pendingSeFiles: [],
    editingPopupId: null,
    pendingPopupImage: null,
    sessionModalTarget: 'notice'
  };

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw == null) return fallback;
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function writeJson(key, val) {
    localStorage.setItem(key, JSON.stringify(val));
  }

  function normalizeNoticeFromSeed(n, idx) {
    const isoDate = parseNoticeDateRawToIso(n);
    const dt = parseIsoDateToNoticeFields(isoDate);
    const mIdx = dt ? MONTH_MAP[dt.month.toLowerCase()] : 0;
    const yr = dt ? parseInt(dt.year, 10) : 2026;
    const files = [];
    if (n.file || n.remoteFile) {
      files.push({
        id: 'seed-f-' + (n.id || idx),
        name: (n.file || n.remoteFile).split('/').pop() || 'circular.pdf',
        type: 'application/pdf',
        source: 'url',
        url: n.file || n.remoteFile,
        remoteFile: n.remoteFile || ''
      });
    }
    const cats = Array.isArray(n.categories) && n.categories.length
      ? n.categories
      : [n.category || 'General'];
    return {
      id: String(n.id || 'n-' + idx),
      title: n.title || 'Untitled Notice',
      isoDate,
      day: n.day || (dt ? dt.day : '01'),
      month: n.month || (dt ? dt.month : 'Jan'),
      year: String(n.year || (dt ? dt.year : '2026')),
      dateRaw: n.dateRaw || (dt ? dt.dateRaw : ''),
      session: n.session || inferSessionFromYearMonth(yr, mIdx),
      categories: cats,
      category: cats[0],
      folder: n.folder || '',
      file: n.file || '',
      remoteFile: n.remoteFile || '',
      files: Array.isArray(n.files) ? n.files : files
    };
  }

  function normalizeEventFromSeed(ev, idx, prefix) {
    const isoDate = parseEventDateToIso(ev.date);
    const yr = parseInt(isoDate.slice(0, 4), 10) || 2026;
    const mIdx = (parseInt(isoDate.slice(5, 7), 10) || 1) - 1;
    let cover = null;
    if (ev.cover && typeof ev.cover === 'string') {
      cover = { id: `${prefix}-cov-${idx}`, name: ev.cover.split('/').pop(), type: 'image/*', source: 'url', url: ev.cover };
    } else if (ev.cover && typeof ev.cover === 'object') {
      cover = ev.cover;
    }
    const files = Array.isArray(ev.files)
      ? ev.files
      : (Array.isArray(ev.images) ? ev.images.map((src, i) => ({
          id: `${prefix}-img-${idx}-${i}`,
          name: String(src).split('/').pop() || `photo-${i + 1}`,
          type: 'image/*',
          source: 'url',
          url: src
        })) : []);
    return {
      id: String(ev.id || `${prefix}-${idx}`),
      title: ev.title || 'Untitled Event',
      date: ev.date || isoDate.slice(0, 7),
      isoDate,
      session: ev.session || inferSessionFromYearMonth(yr, mIdx),
      folder: ev.folder || '',
      cover,
      files
    };
  }

  async function initStore() {
    if (useServerApi) {
      clearStaleBrowserTestStorage();
      const data = await apiRequest('/api/admin/state');
      state.sessions = data.sessions || [...DEFAULT_SESSIONS];
      state.notices = data.notices || [];
      state.collegeEvents = data.collegeEvents || [];
      state.staffEvents = data.staffEvents || [];
      state.homeButtons = data.homeButtons || [];
      state.popups = data.popups || [];
      state.logs = data.logs || [];
      state.dbHealth = data.dbHealth || null;
      return;
    }

    const rawData = window.SM_DATA || { achievements: [], events: [], notices: [] };
    let sessions = readJson(KEYS.ACADEMIC_SESSIONS, null);
    if (!Array.isArray(sessions) || !sessions.length) sessions = [...DEFAULT_SESSIONS];

    let notices = readJson(KEYS.NOTICES, null);
    if (!Array.isArray(notices)) {
      notices = (rawData.notices || []).map((n, i) => normalizeNoticeFromSeed(n, i));
      writeJson(KEYS.NOTICES, notices);
    }

    let ce = readJson(KEYS.COLLEGE_EVENTS, null);
    if (!Array.isArray(ce)) {
      ce = (rawData.events || []).map((e, i) => normalizeEventFromSeed(e, i, 'ce'));
      writeJson(KEYS.COLLEGE_EVENTS, ce);
    }

    let se = readJson(KEYS.STAFF_EVENTS, null);
    if (!Array.isArray(se)) {
      se = (rawData.achievements || []).map((a, i) => normalizeEventFromSeed(a, i, 'se'));
      writeJson(KEYS.STAFF_EVENTS, se);
    }

    const sessionSet = new Set(sessions);
    [...notices, ...ce, ...se].forEach(item => {
      if (item.session) sessionSet.add(item.session);
    });
    sessions = Array.from(sessionSet).sort((a, b) => b.localeCompare(a));
    writeJson(KEYS.ACADEMIC_SESSIONS, sessions);

    let homeBtns = readJson(KEYS.HOME_BUTTONS, null);
    if (!Array.isArray(homeBtns)) {
      homeBtns = DEFAULT_HOME_BUTTONS.map(b => ({ ...b }));
      writeJson(KEYS.HOME_BUTTONS, homeBtns);
    }

    let popups = readJson(KEYS.POPUPS, null);
    if (!Array.isArray(popups)) {
      popups = [{
        id: 'pu-newyear-1',
        title: 'Happy New Year 2027',
        image: { id: 'seed-pu-newyear', name: 'NewYear.jpeg', type: 'image/jpeg', source: 'url', url: 'Pop-Up/NewYear.jpeg' },
        enabled: true
      }];
      writeJson(KEYS.POPUPS, popups);
    }

    let logs = readJson(KEYS.LOGS, null);
    if (!Array.isArray(logs)) {
      logs = [];
      writeJson(KEYS.LOGS, logs);
    }

    state.sessions = sessions;
    state.notices = notices;
    state.collegeEvents = ce;
    state.staffEvents = se;
    state.homeButtons = homeBtns;
    state.popups = popups;
    state.logs = logs;
    state.dbHealth = { status: 'Local Browser Mode (Offline)', lastBackupAt: 'N/A', backupCount: 0 };
  }

  /* =====================================================
     RECORD LOG & DB HEALTH BAR (SUPER USER ONLY)
  ===================================================== */
  const dbHealthSummary = document.getElementById('dbHealthSummary');
  const dbBackupNowBtn = document.getElementById('dbBackupNowBtn');
  const dbRestoreLatestBtn = document.getElementById('dbRestoreLatestBtn');

  function renderDbHealth() {
    if (!dbHealthSummary) return;
    if (!state.dbHealth) {
      dbHealthSummary.textContent = 'Checking database health...';
      return;
    }
    const h = state.dbHealth;
    const recoveryNote = h.lastRecoveryAt ? ` • Last Auto-Recovery: ${h.lastRecoveryAt}` : '';
    dbHealthSummary.innerHTML = `
      <strong>SQLite Status:</strong> ${escapeHtml(h.status)} •
      <strong>Hourly Backup:</strong> ${escapeHtml(h.lastBackupAt || 'Pending')} (${escapeHtml(String(h.backupCount || 0))} snapshots saved)${escapeHtml(recoveryNote)}
    `;
  }

  if (dbBackupNowBtn) {
    dbBackupNowBtn.addEventListener('click', async () => {
      if (!useServerApi) {
        alert('Database backups require the Node.js SQLite server to be running.');
        return;
      }
      try {
        const res = await apiRequest('/api/admin/backup', { method: 'POST', body: '{}' });
        state.dbHealth = res.dbHealth;
        await initStore();
        renderDbHealth();
        renderLogs();
      } catch (err) {
        alert(err.message);
      }
    });
  }

  if (dbRestoreLatestBtn) {
    dbRestoreLatestBtn.addEventListener('click', async () => {
      if (!useServerApi) return;
      if (!confirm('Restore database from the most recent verified backup? Any unsaved changes since that snapshot will revert.')) return;
      try {
        const res = await apiRequest('/api/admin/restore', { method: 'POST', body: '{}' });
        await initStore();
        populateAllSessionDropdowns();
        renderNoticesAdminList();
        ceManager.renderList();
        seManager.renderList();
        renderHomeButtonsEditor();
        renderDbHealth();
        renderLogs();
        alert(`Database restored cleanly from ${res.restored}`);
      } catch (err) {
        alert(err.message);
      }
    });
  }

  function appendLogLocal(action, section, title, details) {
    const entry = {
      id: 'log-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      timestamp: formatIstTimestamp(new Date()),
      user: state.sessionUser ? state.sessionUser.username : 'unknown',
      role: state.sessionUser ? state.sessionUser.role : '',
      section,
      action,
      title,
      details: details || ''
    };
    state.logs.unshift(entry);
    if (state.logs.length > 500) state.logs.length = 500;
    writeJson(KEYS.LOGS, state.logs);
    if (state.sessionUser && state.sessionUser.role === 'super_user') renderLogs();
  }

  function renderLogs() {
    renderDbHealth();
    const tbody = document.getElementById('recordLogTableBody');
    const filterEl = document.getElementById('logSectionFilter');
    if (!tbody) return;
    if (!state.sessionUser || state.sessionUser.role !== 'super_user') {
      tbody.innerHTML = '';
      return;
    }
    const secFilter = filterEl ? filterEl.value : 'all';
    const rows = state.logs.filter(l => secFilter === 'all' || l.section === secFilter);
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:1.5rem;">No activity recorded yet for this filter.</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map(l => {
      const cls = l.action === 'Save' ? 'log-save' : (l.action === 'Edit' ? 'log-edit' : 'log-delete');
      return `
        <tr>
          <td style="white-space:nowrap;font-family:monospace;font-size:0.8rem;">${escapeHtml(l.timestamp)}</td>
          <td><strong>${escapeHtml(l.user)}</strong></td>
          <td>${escapeHtml(l.section)}</td>
          <td><span class="admin-log-badge ${cls}">${escapeHtml(l.action)}</span></td>
          <td><strong>${escapeHtml(l.title)}</strong></td>
          <td style="color:var(--text-muted);">${escapeHtml(l.details)}</td>
        </tr>`;
    }).join('');
  }

  /* =====================================================
     FILE PREVIEW MODAL (DISK URLS + IDB BLOBS)
  ===================================================== */
  const previewModal = document.getElementById('adminPreviewModal');
  const previewTitleEl = document.getElementById('adminPreviewTitle');
  const previewBodyEl = document.getElementById('adminPreviewBody');
  const closePreviewBtn = document.getElementById('closeAdminPreviewBtn');

  async function resolveFileHref(fileMeta) {
    if (!fileMeta) return { url: '', name: 'File', type: '' };
    if (fileMeta.source === 'idb' || (fileMeta.id && fileMeta.id.startsWith('idb-'))) {
      const res = await getFileUrlFromDb(fileMeta.id);
      if (res) return res;
    }
    return {
      url: fileMeta.url || fileMeta.remoteFile || '',
      name: fileMeta.name || 'Document',
      type: fileMeta.type || ''
    };
  }

  async function openFilePreview(fileMeta, headingText) {
    if (!previewModal || !previewBodyEl) return;
    previewTitleEl.textContent = headingText || (fileMeta && fileMeta.name) || 'File Preview';
    previewBodyEl.innerHTML = '<p style="color:var(--text-muted);padding:1rem 0;">Loading file preview…</p>';
    previewModal.classList.add('open');
    previewModal.setAttribute('aria-hidden', 'false');

    const resolved = await resolveFileHref(fileMeta);
    if (!resolved.url) {
      previewBodyEl.innerHTML = '<p style="color:#b91c1c;">Unable to load this file from storage.</p>';
      return;
    }

    const lowerName = (resolved.name || resolved.url || '').toLowerCase();
    const isPdf = (resolved.type || '').includes('pdf') || /\.pdf($|\?)/i.test(lowerName);
    const isImg = (resolved.type || '').startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|bmp)($|\?)/i.test(lowerName);

    let inner = '';
    if (isImg) {
      inner = `<img src="${escapeHtml(resolved.url)}" alt="${escapeHtml(resolved.name)}" style="max-width:100%;max-height:66vh;border-radius:10px;display:block;margin:0 auto 1rem;border:1px solid var(--border-color);"/>`;
    } else if (isPdf) {
      inner = `<iframe src="${escapeHtml(resolved.url)}" title="${escapeHtml(resolved.name)}" style="width:100%;height:62vh;border:1px solid var(--border-color);border-radius:10px;margin-bottom:1rem;background:#f8fafc;"></iframe>`;
    } else {
      inner = `<div style="padding:1.25rem;background:var(--bg-soft);border-radius:10px;border:1px solid var(--border-color);margin-bottom:1rem;">
        <p style="margin:0 0 0.4rem;"><strong>${escapeHtml(resolved.name)}</strong></p>
        <p style="margin:0;color:var(--text-muted);font-size:0.86rem;">Preview is not inline for this file format. Use the Open / Download button below.</p>
      </div>`;
    }
    inner += `<div style="display:flex;gap:0.75rem;flex-wrap:wrap;">
      <a href="${escapeHtml(resolved.url)}" download="${escapeHtml(resolved.name)}" target="_blank" rel="noopener" class="btn-navy">Open / Download File ↗</a>
    </div>`;
    previewBodyEl.innerHTML = inner;
  }

  function closeFilePreview() {
    if (!previewModal) return;
    previewModal.classList.remove('open');
    previewModal.setAttribute('aria-hidden', 'true');
    if (previewBodyEl) previewBodyEl.innerHTML = '';
  }

  if (closePreviewBtn) closePreviewBtn.addEventListener('click', closeFilePreview);
  if (previewModal) {
    previewModal.addEventListener('click', (e) => {
      if (e.target === previewModal) closeFilePreview();
    });
  }

  /* =====================================================
     SESSION DROPDOWNS + ADD SESSION MODAL
  ===================================================== */
  const addSessionModal = document.getElementById('addSessionModal');
  const closeAddSessionBtn = document.getElementById('closeAddSessionBtn');
  const addSessionForm = document.getElementById('addSessionForm');
  const newSessionInput = document.getElementById('newSessionInput');

  function populateAllSessionDropdowns(selectedByTarget = {}) {
    const selects = [
      { id: 'noticeSessionSelect', filterId: 'noticeSessionFilter', key: 'notice' },
      { id: 'ceSessionSelect', filterId: 'ceSessionFilter', key: 'ce' },
      { id: 'seSessionSelect', filterId: 'seSessionFilter', key: 'se' }
    ];
    selects.forEach(({ id, filterId, key }) => {
      const sel = document.getElementById(id);
      if (sel) {
        const prev = selectedByTarget[key] || sel.value || state.sessions[0] || '';
        sel.innerHTML = state.sessions.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
        if (state.sessions.includes(prev)) sel.value = prev;
      }
      const flt = document.getElementById(filterId);
      if (flt) {
        const prevF = flt.value || 'all';
        flt.innerHTML = '<option value="all">All Sessions</option>' +
          state.sessions.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
        if (prevF === 'all' || state.sessions.includes(prevF)) flt.value = prevF;
      }
    });
  }

  document.querySelectorAll('.add-session-trigger').forEach(btn => {
    btn.addEventListener('click', () => {
      state.sessionModalTarget = btn.getAttribute('data-target') || 'notice';
      if (newSessionInput) newSessionInput.value = '';
      if (addSessionModal) {
        addSessionModal.classList.add('open');
        addSessionModal.setAttribute('aria-hidden', 'false');
        setTimeout(() => newSessionInput && newSessionInput.focus(), 60);
      }
    });
  });

  function closeSessionModal() {
    if (!addSessionModal) return;
    addSessionModal.classList.remove('open');
    addSessionModal.setAttribute('aria-hidden', 'true');
  }

  if (closeAddSessionBtn) closeAddSessionBtn.addEventListener('click', closeSessionModal);
  if (addSessionModal) {
    addSessionModal.addEventListener('click', (e) => {
      if (e.target === addSessionModal) closeSessionModal();
    });
  }

  if (addSessionForm) {
    addSessionForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = (newSessionInput.value || '').trim().replace(/-/g, '–');
      if (!val) return;
      if (useServerApi) {
        await apiRequest('/api/admin/sessions', { method: 'POST', body: JSON.stringify({ name: val }) });
        await initStore();
      } else if (!state.sessions.includes(val)) {
        state.sessions.unshift(val);
        state.sessions.sort((a, b) => b.localeCompare(a));
        writeJson(KEYS.ACADEMIC_SESSIONS, state.sessions);
        appendLogLocal('Save', 'Session', val, `Added new academic session "${val}"`);
      }
      const targetMap = {};
      targetMap[state.sessionModalTarget] = val;
      populateAllSessionDropdowns(targetMap);
      closeSessionModal();
    });
  }

  /* =====================================================
     NOTICE MANAGEMENT (MULTI-CATEGORY + MULTI-FILE + SESSION-WISE)
  ===================================================== */
  const noticeForm = document.getElementById('noticeForm');
  const noticeTitleInput = document.getElementById('noticeTitleInput');
  const noticeDateInput = document.getElementById('noticeDateInput');
  const noticeSessionSelect = document.getElementById('noticeSessionSelect');
  const noticeFilesInput = document.getElementById('noticeFilesInput');
  const noticePendingFilesEl = document.getElementById('noticePendingFiles');
  const noticeFormHeading = document.getElementById('noticeFormHeading');
  const noticeSaveBtn = document.getElementById('noticeSaveBtn');
  const noticeCancelEditBtn = document.getElementById('noticeCancelEditBtn');
  const noticeSessionFilter = document.getElementById('noticeSessionFilter');
  const adminNoticeSearch = document.getElementById('adminNoticeSearch');
  const adminNoticesList = document.getElementById('adminNoticesList');

  function renderPendingFilesList(container, filesArr, onRemove) {
    if (!container) return;
    if (!filesArr.length) {
      container.innerHTML = '<span style="font-size:0.82rem;color:var(--text-muted);">No files attached yet.</span>';
      return;
    }
    container.innerHTML = filesArr.map((f, idx) => `
      <span class="admin-file-chip">
        <span>📎 ${escapeHtml(f.name || 'Attachment')}</span>
        <span>
          <button type="button" class="admin-btn-xs chip-view" data-idx="${idx}">View</button>
          <button type="button" class="admin-btn-xs danger chip-del" data-idx="${idx}">×</button>
        </span>
      </span>
    `).join('');

    container.querySelectorAll('.chip-view').forEach(btn => {
      btn.addEventListener('click', () => {
        const item = filesArr[parseInt(btn.getAttribute('data-idx'), 10)];
        if (item) openFilePreview(item, item.name);
      });
    });
    container.querySelectorAll('.chip-del').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-idx'), 10);
        onRemove(idx);
      });
    });
  }

  function removePendingNoticeFile(idx) {
    state.pendingNoticeFiles.splice(idx, 1);
    renderPendingFilesList(noticePendingFilesEl, state.pendingNoticeFiles, removePendingNoticeFile);
  }

  function resetNoticeForm() {
    state.editingNoticeId = null;
    state.pendingNoticeFiles = [];
    if (noticeFormHeading) noticeFormHeading.textContent = 'Add / Save Notice';
    if (noticeSaveBtn) noticeSaveBtn.textContent = 'Save Notice →';
    if (noticeCancelEditBtn) noticeCancelEditBtn.hidden = true;
    if (noticeTitleInput) noticeTitleInput.value = '';
    if (noticeDateInput) noticeDateInput.value = todayIsoLocal();
    if (noticeFilesInput) noticeFilesInput.value = '';
    document.querySelectorAll('#noticeCategoryChecks input[type="checkbox"]').forEach(cb => {
      cb.checked = cb.value === 'General';
    });
    renderPendingFilesList(noticePendingFilesEl, state.pendingNoticeFiles, removePendingNoticeFile);
  }

  function stageLocalFileForUpload(file) {
    return {
      id: 'pending-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      name: file.name || 'attachment',
      type: file.type || 'application/octet-stream',
      size: file.size || 0,
      source: 'pending',
      url: URL.createObjectURL(file),
      rawFile: file
    };
  }

  async function finalizeFileEntry(entry, sectionKey, titleText) {
    if (!entry) return null;
    if (entry.source === 'pending' && entry.rawFile) {
      return await uploadOrSaveFile(entry.rawFile, sectionKey, titleText);
    }
    const clean = { ...entry };
    delete clean.rawFile;
    return clean;
  }

  if (noticeFilesInput) {
    noticeFilesInput.addEventListener('change', () => {
      const files = Array.from(noticeFilesInput.files || []);
      for (const file of files) {
        state.pendingNoticeFiles.push(stageLocalFileForUpload(file));
      }
      noticeFilesInput.value = '';
      renderPendingFilesList(noticePendingFilesEl, state.pendingNoticeFiles, removePendingNoticeFile);
    });
  }

  if (noticeCancelEditBtn) noticeCancelEditBtn.addEventListener('click', resetNoticeForm);

  if (noticeForm) {
    noticeForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const title = (noticeTitleInput.value || '').trim();
      const isoDate = noticeDateInput.value || todayIsoLocal();
      const session = noticeSessionSelect.value || state.sessions[0] || DEFAULT_SESSIONS[0];
      const categories = Array.from(document.querySelectorAll('#noticeCategoryChecks input[type="checkbox"]:checked'))
        .map(cb => cb.value);

      if (!title) { alert('Please enter a notice title.'); return; }
      if (!categories.length) { alert('Please select at least one category (General, Examination, Admission, or Tender).'); return; }

      const files = [];
      for (const f of state.pendingNoticeFiles) {
        const finalized = await finalizeFileEntry(f, 'notice', title);
        if (finalized) files.push(finalized);
      }
      if (useServerApi) {
        if (state.editingNoticeId) {
          await apiRequest(`/api/admin/notices/${encodeURIComponent(state.editingNoticeId)}`, {
            method: 'PUT',
            body: JSON.stringify({ title, isoDate, session, categories, files })
          });
        } else {
          await apiRequest('/api/admin/notices', {
            method: 'POST',
            body: JSON.stringify({ title, isoDate, session, categories, files })
          });
        }
        await initStore();
      } else {
        const dateFields = parseIsoDateToNoticeFields(isoDate) || parseIsoDateToNoticeFields(todayIsoLocal());
        const primaryFile = files[0] ? (files[0].source === 'idb' ? 'idb:' + files[0].id : (files[0].url || '')) : '';
        if (state.editingNoticeId) {
          const idx = state.notices.findIndex(n => String(n.id) === String(state.editingNoticeId));
          if (idx !== -1) {
            state.notices[idx] = {
              ...state.notices[idx],
              title, isoDate: dateFields.isoDate, day: dateFields.day, month: dateFields.month, year: dateFields.year,
              dateRaw: dateFields.dateRaw, session, categories, category: categories[0], files, file: primaryFile,
              remoteFile: files[0] && files[0].remoteFile ? files[0].remoteFile : ''
            };
            writeJson(KEYS.NOTICES, state.notices);
            appendLogLocal('Edit', 'Notice', title, `Session: ${session} | Categories: ${categories.join(', ')} | Files: ${files.length}`);
          }
        } else {
          state.notices.unshift({
            id: 'n-' + Date.now(), title,
            isoDate: dateFields.isoDate, day: dateFields.day, month: dateFields.month, year: dateFields.year,
            dateRaw: dateFields.dateRaw, session, categories, category: categories[0], folder: '', files, file: primaryFile, remoteFile: ''
          });
          writeJson(KEYS.NOTICES, state.notices);
          appendLogLocal('Save', 'Notice', title, `Session: ${session} | Categories: ${categories.join(', ')} | Files: ${files.length}`);
        }
      }

      resetNoticeForm();
      renderNoticesAdminList();
    });
  }

  function renderNoticesAdminList() {
    if (!adminNoticesList) return;
    const sesFilter = noticeSessionFilter ? noticeSessionFilter.value : 'all';
    const q = ((adminNoticeSearch && adminNoticeSearch.value) || '').trim().toLowerCase();

    const filtered = state.notices.filter(n => {
      if (sesFilter !== 'all' && n.session !== sesFilter) return false;
      if (q && !n.title.toLowerCase().includes(q) && !(n.categories || []).join(' ').toLowerCase().includes(q)) return false;
      return true;
    });

    if (!filtered.length) {
      adminNoticesList.innerHTML = '<p style="color:var(--text-muted);padding:1rem 0;">No notices found for this session/filter.</p>';
      return;
    }

    const groups = new Map();
    filtered.forEach(n => {
      const s = n.session || 'Other';
      if (!groups.has(s)) groups.set(s, []);
      groups.get(s).push(n);
    });

    const orderedSessions = Array.from(groups.keys()).sort((a, b) => b.localeCompare(a));
    adminNoticesList.innerHTML = orderedSessions.map(ses => {
      const items = groups.get(ses);
      const rowsHtml = items.map(n => {
        const cats = (Array.isArray(n.categories) && n.categories.length ? n.categories : [n.category || 'General']);
        const catsHtml = cats.map(c => `<span class="admin-cat-badge">${escapeHtml(c)}</span>`).join(' ');
        const fileCount = (n.files || []).length;
        return `
          <div class="admin-item-row" data-notice-id="${escapeHtml(n.id)}">
            <div>
              <div style="display:flex;align-items:center;gap:0.4rem;flex-wrap:wrap;margin-bottom:0.25rem;">
                ${catsHtml}
                <span style="font-size:0.78rem;color:var(--text-muted);font-weight:600;">📅 ${escapeHtml(n.dateRaw || formatDisplayDate(n.isoDate))}</span>
                <span style="font-size:0.76rem;color:var(--text-muted);">• 📎 ${fileCount} file${fileCount === 1 ? '' : 's'}</span>
              </div>
              <div style="font-weight:700;color:var(--brand-navy);font-size:0.93rem;">${escapeHtml(n.title)}</div>
            </div>
            <div class="admin-item-actions">
              ${fileCount ? `<button type="button" class="admin-btn-xs act-view-notice" data-id="${escapeHtml(n.id)}">View File</button>` : ''}
              <button type="button" class="admin-btn-xs act-edit-notice" data-id="${escapeHtml(n.id)}">Edit</button>
              <button type="button" class="admin-btn-xs danger act-del-notice" data-id="${escapeHtml(n.id)}">Delete</button>
            </div>
          </div>`;
      }).join('');

      return `
        <div class="admin-session-group">
          <div class="admin-session-heading">
            <span>Session ${escapeHtml(ses)}</span>
            <span style="font-size:0.78rem;font-weight:600;color:rgba(255,255,255,0.88);">${items.length} notice${items.length === 1 ? '' : 's'}</span>
          </div>
          ${rowsHtml}
        </div>`;
    }).join('');

    adminNoticesList.querySelectorAll('.act-view-notice').forEach(btn => {
      btn.addEventListener('click', () => {
        const item = state.notices.find(n => String(n.id) === String(btn.getAttribute('data-id')));
        if (item && item.files && item.files.length) openFilePreview(item.files[0], item.title);
      });
    });

    adminNoticesList.querySelectorAll('.act-edit-notice').forEach(btn => {
      btn.addEventListener('click', () => {
        const item = state.notices.find(n => String(n.id) === String(btn.getAttribute('data-id')));
        if (!item) return;
        state.editingNoticeId = item.id;
        state.pendingNoticeFiles = (item.files || []).map(f => ({ ...f }));
        if (noticeFormHeading) noticeFormHeading.textContent = 'Edit Notice (Loaded in Save Section)';
        if (noticeSaveBtn) noticeSaveBtn.textContent = 'Update Notice';
        if (noticeCancelEditBtn) noticeCancelEditBtn.hidden = false;
        if (noticeTitleInput) noticeTitleInput.value = item.title || '';
        if (noticeDateInput) noticeDateInput.value = item.isoDate || parseNoticeDateRawToIso(item);
        if (noticeSessionSelect && item.session) {
          if (!state.sessions.includes(item.session)) {
            state.sessions.unshift(item.session);
            populateAllSessionDropdowns();
          }
          noticeSessionSelect.value = item.session;
        }
        const cats = new Set(Array.isArray(item.categories) && item.categories.length ? item.categories : [item.category]);
        document.querySelectorAll('#noticeCategoryChecks input[type="checkbox"]').forEach(cb => {
          cb.checked = cats.has(cb.value);
        });
        renderPendingFilesList(noticePendingFilesEl, state.pendingNoticeFiles, removePendingNoticeFile);
        noticeTitleInput && noticeTitleInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });

    adminNoticesList.querySelectorAll('.act-del-notice').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        const item = state.notices.find(n => String(n.id) === String(id));
        if (!item) return;
        if (useServerApi) {
          await apiRequest(`/api/admin/notices/${encodeURIComponent(id)}`, { method: 'DELETE' });
          await initStore();
        } else {
          state.notices = state.notices.filter(n => String(n.id) !== String(id));
          writeJson(KEYS.NOTICES, state.notices);
          appendLogLocal('Delete', 'Notice', item.title, `Session: ${item.session}`);
        }
        if (String(state.editingNoticeId) === String(id)) resetNoticeForm();
        renderNoticesAdminList();
      });
    });
  }

  if (noticeSessionFilter) noticeSessionFilter.addEventListener('change', renderNoticesAdminList);
  if (adminNoticeSearch) adminNoticeSearch.addEventListener('input', renderNoticesAdminList);

  /* =====================================================
     SHARED EVENT MODULE (COLLEGE EVENT & STAFF EVENT)
  ===================================================== */
  function createEventSectionManager(cfg) {
    const form = document.getElementById(cfg.formId);
    const heading = document.getElementById(cfg.headingId);
    const titleInput = document.getElementById(cfg.titleInputId);
    const dateInput = document.getElementById(cfg.dateInputId);
    const sessionSelect = document.getElementById(cfg.sessionSelectId);
    const coverInput = document.getElementById(cfg.coverInputId);
    const coverPreviewWrap = document.getElementById(cfg.coverPreviewWrapId);
    const filesInput = document.getElementById(cfg.filesInputId);
    const pendingFilesWrap = document.getElementById(cfg.pendingFilesId);
    const saveBtn = document.getElementById(cfg.saveBtnId);
    const cancelBtn = document.getElementById(cfg.cancelBtnId);
    const sessionFilter = document.getElementById(cfg.sessionFilterId);
    const listWrap = document.getElementById(cfg.listId);

    async function renderCoverPreview() {
      if (!coverPreviewWrap) return;
      const cov = state[cfg.pendingCoverKey];
      if (!cov) { coverPreviewWrap.innerHTML = ''; return; }
      const res = await resolveFileHref(cov);
      coverPreviewWrap.innerHTML = `
        <div class="admin-cover-preview">
          ${res.url ? `<img src="${escapeHtml(res.url)}" alt="Cover Preview"/>` : ''}
          <div>
            <div style="font-size:0.84rem;font-weight:700;color:var(--brand-navy);">Cover: ${escapeHtml(cov.name || 'Cover Image')}</div>
            <div style="display:flex;gap:0.4rem;margin-top:0.35rem;">
              <button type="button" class="admin-btn-xs cov-view-btn">Preview</button>
              <button type="button" class="admin-btn-xs danger cov-rem-btn">Remove Cover</button>
            </div>
          </div>
        </div>`;
      const vb = coverPreviewWrap.querySelector('.cov-view-btn');
      const rb = coverPreviewWrap.querySelector('.cov-rem-btn');
      if (vb) vb.addEventListener('click', () => openFilePreview(cov, cov.name || 'Cover Image'));
      if (rb) rb.addEventListener('click', () => {
        state[cfg.pendingCoverKey] = null;
        if (coverInput) coverInput.value = '';
        renderCoverPreview();
      });
    }

    function removeEvPendingFile(idx) {
      state[cfg.pendingFilesKey].splice(idx, 1);
      renderPendingFilesList(pendingFilesWrap, state[cfg.pendingFilesKey], removeEvPendingFile);
    }

    function renderEventPendingFiles() {
      renderPendingFilesList(pendingFilesWrap, state[cfg.pendingFilesKey], removeEvPendingFile);
    }

    function resetForm() {
      state[cfg.editingIdKey] = null;
      state[cfg.pendingCoverKey] = null;
      state[cfg.pendingFilesKey] = [];
      if (heading) heading.textContent = cfg.defaultHeading;
      if (saveBtn) saveBtn.textContent = cfg.defaultSaveLabel;
      if (cancelBtn) cancelBtn.hidden = true;
      if (titleInput) titleInput.value = '';
      if (dateInput) dateInput.value = todayIsoLocal();
      if (coverInput) coverInput.value = '';
      if (filesInput) filesInput.value = '';
      renderCoverPreview();
      renderEventPendingFiles();
    }

    if (coverInput) {
      coverInput.addEventListener('change', () => {
        const file = coverInput.files && coverInput.files[0];
        if (!file) return;
        state[cfg.pendingCoverKey] = stageLocalFileForUpload(file);
        coverInput.value = '';
        renderCoverPreview();
      });
    }

    if (filesInput) {
      filesInput.addEventListener('change', () => {
        const files = Array.from(filesInput.files || []);
        for (const f of files) {
          state[cfg.pendingFilesKey].push(stageLocalFileForUpload(f));
        }
        filesInput.value = '';
        renderEventPendingFiles();
      });
    }

    if (cancelBtn) cancelBtn.addEventListener('click', resetForm);

    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const title = (titleInput.value || '').trim();
        const isoDate = dateInput.value || todayIsoLocal();
        const session = sessionSelect.value || state.sessions[0] || DEFAULT_SESSIONS[0];
        if (!title) { alert(`Please enter a ${cfg.logSection} title.`); return; }

        const cover = state[cfg.pendingCoverKey]
          ? await finalizeFileEntry(state[cfg.pendingCoverKey], cfg.uploadSection, title)
          : null;
        const files = [];
        for (const f of state[cfg.pendingFilesKey]) {
          const finalized = await finalizeFileEntry(f, cfg.uploadSection, title);
          if (finalized) files.push(finalized);
        }
        const editId = state[cfg.editingIdKey];

        if (useServerApi) {
          if (editId) {
            await apiRequest(`/api/admin/events/${encodeURIComponent(editId)}`, {
              method: 'PUT',
              body: JSON.stringify({ kind: cfg.apiKind, title, date: isoDate, isoDate, session, cover, files })
            });
          } else {
            await apiRequest('/api/admin/events', {
              method: 'POST',
              body: JSON.stringify({ kind: cfg.apiKind, title, date: isoDate, isoDate, session, cover, files })
            });
          }
          await initStore();
        } else {
          const arr = state[cfg.stateArrayKey];
          if (editId) {
            const idx = arr.findIndex(item => String(item.id) === String(editId));
            if (idx !== -1) {
              arr[idx] = { ...arr[idx], title, date: isoDate, isoDate, session, cover, files };
              writeJson(cfg.storageKey, arr);
              appendLogLocal('Edit', cfg.logSection, title, `Session: ${session} | Cover: ${cover ? 'Yes' : 'No'} | Files: ${files.length}`);
            }
          } else {
            arr.unshift({ id: cfg.idPrefix + '-' + Date.now(), title, date: isoDate, isoDate, session, folder: '', cover, files });
            writeJson(cfg.storageKey, arr);
            appendLogLocal('Save', cfg.logSection, title, `Session: ${session} | Cover: ${cover ? 'Yes' : 'No'} | Files: ${files.length}`);
          }
        }

        resetForm();
        renderList();
      });
    }

    function renderList() {
      if (!listWrap) return;
      const arr = state[cfg.stateArrayKey];
      const sesFilter = sessionFilter ? sessionFilter.value : 'all';
      const filtered = arr.filter(ev => sesFilter === 'all' || ev.session === sesFilter);

      if (!filtered.length) {
        listWrap.innerHTML = `<p style="color:var(--text-muted);padding:1rem 0;">No ${escapeHtml(cfg.logSection.toLowerCase())}s found for this session.</p>`;
        return;
      }

      const groups = new Map();
      filtered.forEach(ev => {
        const s = ev.session || 'Other';
        if (!groups.has(s)) groups.set(s, []);
        groups.get(s).push(ev);
      });

      const orderedSessions = Array.from(groups.keys()).sort((a, b) => b.localeCompare(a));
      listWrap.innerHTML = orderedSessions.map(ses => {
        const items = groups.get(ses);
        const rowsHtml = items.map(ev => {
          const coverSrc = ev.cover ? (ev.cover.source === 'idb' ? '' : (ev.cover.url || '')) : '';
          const thumbAttr = ev.cover && ev.cover.source === 'idb' ? `data-idb-thumb="${escapeHtml(ev.cover.id)}"` : '';
          const filesCount = (ev.files || []).length;
          return `
            <div class="admin-item-row">
              <div class="admin-item-main">
                ${ev.cover
                  ? `<img class="admin-item-thumb" src="${escapeHtml(coverSrc)}" ${thumbAttr} alt="${escapeHtml(ev.title)}"/>`
                  : `<div class="admin-item-thumb" style="display:flex;align-items:center;justify-content:center;font-size:1.3rem;">🖼️</div>`}
                <div>
                  <div style="font-weight:700;color:var(--brand-navy);font-size:0.93rem;">${escapeHtml(ev.title)}</div>
                  <div style="font-size:0.8rem;color:var(--text-muted);margin-top:0.2rem;">
                    📅 ${escapeHtml(ev.date || formatDisplayDate(ev.isoDate))} • 🖼️ ${filesCount} file${filesCount === 1 ? '' : 's'}
                  </div>
                </div>
              </div>
              <div class="admin-item-actions">
                ${(ev.cover || filesCount) ? `<button type="button" class="admin-btn-xs ev-view-btn" data-id="${escapeHtml(ev.id)}">View</button>` : ''}
                <button type="button" class="admin-btn-xs ev-edit-btn" data-id="${escapeHtml(ev.id)}">Edit</button>
                <button type="button" class="admin-btn-xs danger ev-del-btn" data-id="${escapeHtml(ev.id)}">Delete</button>
              </div>
            </div>`;
        }).join('');

        return `
          <div class="admin-session-group">
            <div class="admin-session-heading">
              <span>Session ${escapeHtml(ses)}</span>
              <span style="font-size:0.78rem;font-weight:600;color:rgba(255,255,255,0.88);">${items.length} item${items.length === 1 ? '' : 's'}</span>
            </div>
            ${rowsHtml}
          </div>`;
      }).join('');

      listWrap.querySelectorAll('img[data-idb-thumb]').forEach(async (imgEl) => {
        const res = await getFileUrlFromDb(imgEl.getAttribute('data-idb-thumb'));
        if (res && res.url) imgEl.src = res.url;
      });

      listWrap.querySelectorAll('.ev-view-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const item = arr.find(x => String(x.id) === String(btn.getAttribute('data-id')));
          if (!item) return;
          const target = (item.files && item.files[0]) || item.cover;
          if (target) openFilePreview(target, item.title);
        });
      });

      listWrap.querySelectorAll('.ev-edit-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const item = arr.find(x => String(x.id) === String(btn.getAttribute('data-id')));
          if (!item) return;
          state[cfg.editingIdKey] = item.id;
          state[cfg.pendingCoverKey] = item.cover ? { ...item.cover } : null;
          state[cfg.pendingFilesKey] = (item.files || []).map(f => ({ ...f }));
          if (heading) heading.textContent = `Edit ${cfg.logSection} (Loaded in Save Section)`;
          if (saveBtn) saveBtn.textContent = `Update ${cfg.logSection}`;
          if (cancelBtn) cancelBtn.hidden = false;
          if (titleInput) titleInput.value = item.title || '';
          if (dateInput) dateInput.value = item.isoDate || parseEventDateToIso(item.date);
          if (sessionSelect && item.session) {
            if (!state.sessions.includes(item.session)) {
              state.sessions.unshift(item.session);
              populateAllSessionDropdowns();
            }
            sessionSelect.value = item.session;
          }
          renderCoverPreview();
          renderEventPendingFiles();
          titleInput && titleInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
      });

      listWrap.querySelectorAll('.ev-del-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-id');
          const item = arr.find(x => String(x.id) === String(id));
          if (!item) return;
          if (useServerApi) {
            await apiRequest(`/api/admin/events/${encodeURIComponent(id)}`, { method: 'DELETE' });
            await initStore();
          } else {
            state[cfg.stateArrayKey] = arr.filter(x => String(x.id) !== String(id));
            writeJson(cfg.storageKey, state[cfg.stateArrayKey]);
            appendLogLocal('Delete', cfg.logSection, item.title, `Session: ${item.session}`);
          }
          if (String(state[cfg.editingIdKey]) === String(id)) resetForm();
          renderList();
        });
      });
    }

    if (sessionFilter) sessionFilter.addEventListener('change', renderList);
    return { resetForm, renderList };
  }

  const ceManager = createEventSectionManager({
    formId: 'collegeEventForm', headingId: 'ceFormHeading', titleInputId: 'ceTitleInput',
    dateInputId: 'ceDateInput', sessionSelectId: 'ceSessionSelect', coverInputId: 'ceCoverInput',
    coverPreviewWrapId: 'ceCoverPreviewWrap', filesInputId: 'ceFilesInput', pendingFilesId: 'cePendingFiles',
    saveBtnId: 'ceSaveBtn', cancelBtnId: 'ceCancelEditBtn', sessionFilterId: 'ceSessionFilter',
    listId: 'adminCollegeEventsList', stateArrayKey: 'collegeEvents', storageKey: KEYS.COLLEGE_EVENTS,
    editingIdKey: 'editingCeId', pendingCoverKey: 'pendingCeCover', pendingFilesKey: 'pendingCeFiles',
    idPrefix: 'ce', apiKind: 'college', uploadSection: 'college-event', logSection: 'College Event',
    defaultHeading: 'Add / Save College Event', defaultSaveLabel: 'Save College Event →'
  });

  const seManager = createEventSectionManager({
    formId: 'staffEventForm', headingId: 'seFormHeading', titleInputId: 'seTitleInput',
    dateInputId: 'seDateInput', sessionSelectId: 'seSessionSelect', coverInputId: 'seCoverInput',
    coverPreviewWrapId: 'seCoverPreviewWrap', filesInputId: 'seFilesInput', pendingFilesId: 'sePendingFiles',
    saveBtnId: 'seSaveBtn', cancelBtnId: 'seCancelEditBtn', sessionFilterId: 'seSessionFilter',
    listId: 'adminStaffEventsList', stateArrayKey: 'staffEvents', storageKey: KEYS.STAFF_EVENTS,
    editingIdKey: 'editingSeId', pendingCoverKey: 'pendingSeCover', pendingFilesKey: 'pendingSeFiles',
    idPrefix: 'se', apiKind: 'staff', uploadSection: 'staff-event', logSection: 'Staff Event',
    defaultHeading: 'Add / Save Staff Event', defaultSaveLabel: 'Save Staff Event →'
  });

  /* =====================================================
     HOME BUTTONS MANAGER (UP TO 6, SHOW/HIDE, ICON PACK, DRAG & DROP)
  ===================================================== */
  const homeButtonsCountEl = document.getElementById('homeButtonsCount');
  const addHomeBtn = document.getElementById('addHomeBtn');
  const homeButtonsEditorList = document.getElementById('homeButtonsEditorList');
  const saveHomeButtonsBtn = document.getElementById('saveHomeButtonsBtn');
  const homeButtonsStatusEl = document.getElementById('homeButtonsStatus');
  let dragSrcIndex = null;
  let openIconPickerIdx = null;

  function renderHomeButtonsEditor() {
    if (!homeButtonsEditorList) return;
    const btns = state.homeButtons;
    if (homeButtonsCountEl) homeButtonsCountEl.textContent = `${btns.length} / 6 Buttons`;
    if (addHomeBtn) addHomeBtn.disabled = btns.length >= 6;

    homeButtonsEditorList.innerHTML = btns.map((b, idx) => `
      <div class="admin-btn-item ${b.visible === false ? 'is-hidden-btn' : ''}" draggable="true" data-hb-index="${idx}">
        <span class="admin-drag-handle" title="Drag up or down to reorder">⠿</span>
        <div class="admin-btn-fields">
          <div class="admin-icon-picker-wrap">
            <button type="button" class="admin-icon-trigger" data-hb-icon-idx="${idx}" title="Choose Icon from Icon Pack">${escapeHtml(b.icon || '📌')} ▾</button>
            ${openIconPickerIdx === idx ? `
              <div class="admin-icon-popover open">
                ${ICON_PACK.map(ic => `<button type="button" class="admin-icon-opt" data-hb-pick-idx="${idx}" data-icon="${escapeHtml(ic)}">${escapeHtml(ic)}</button>`).join('')}
              </div>` : ''}
          </div>
          <div>
            <label class="admin-field-label" style="font-size:0.74rem;margin-bottom:0.15rem;">Button Name</label>
            <input type="text" class="admin-input hb-name-input" data-idx="${idx}" value="${escapeHtml(b.name || '')}" placeholder="Button label"/>
          </div>
          <div>
            <label class="admin-field-label" style="font-size:0.74rem;margin-bottom:0.15rem;">Target Link / URL</label>
            <input type="text" class="admin-input hb-link-input" data-idx="${idx}" value="${escapeHtml(b.link || '')}" placeholder="e.g. routine.html or https://..."/>
          </div>
        </div>
        <div class="admin-hb-controls">
          <button type="button" class="admin-btn-xs hb-up-btn" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''} title="Move Up">↑</button>
          <button type="button" class="admin-btn-xs hb-down-btn" data-idx="${idx}" ${idx === btns.length - 1 ? 'disabled' : ''} title="Move Down">↓</button>
          <button type="button" class="admin-btn-xs ${b.visible === false ? 'is-off' : 'is-visible-on'} hb-vis-btn" data-idx="${idx}">
            ${b.visible === false ? 'Hidden' : 'Shown'}
          </button>
          <button type="button" class="admin-btn-xs danger hb-del-btn" data-idx="${idx}">Delete</button>
        </div>
      </div>
    `).join('');

    homeButtonsEditorList.querySelectorAll('.hb-name-input').forEach(inp => {
      inp.addEventListener('input', () => {
        const i = parseInt(inp.getAttribute('data-idx'), 10);
        if (state.homeButtons[i]) state.homeButtons[i].name = inp.value;
      });
    });
    homeButtonsEditorList.querySelectorAll('.hb-link-input').forEach(inp => {
      inp.addEventListener('input', () => {
        const i = parseInt(inp.getAttribute('data-idx'), 10);
        if (state.homeButtons[i]) state.homeButtons[i].link = inp.value;
      });
    });

    homeButtonsEditorList.querySelectorAll('.admin-icon-trigger').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const i = parseInt(btn.getAttribute('data-hb-icon-idx'), 10);
        openIconPickerIdx = (openIconPickerIdx === i) ? null : i;
        renderHomeButtonsEditor();
      });
    });
    homeButtonsEditorList.querySelectorAll('.admin-icon-opt').forEach(opt => {
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        const i = parseInt(opt.getAttribute('data-hb-pick-idx'), 10);
        const ic = opt.getAttribute('data-icon');
        if (state.homeButtons[i]) state.homeButtons[i].icon = ic;
        openIconPickerIdx = null;
        renderHomeButtonsEditor();
      });
    });

    homeButtonsEditorList.querySelectorAll('.hb-vis-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = parseInt(btn.getAttribute('data-idx'), 10);
        if (state.homeButtons[i]) {
          state.homeButtons[i].visible = state.homeButtons[i].visible === false;
          renderHomeButtonsEditor();
        }
      });
    });
    homeButtonsEditorList.querySelectorAll('.hb-up-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = parseInt(btn.getAttribute('data-idx'), 10);
        if (i > 0) {
          const [moved] = state.homeButtons.splice(i, 1);
          state.homeButtons.splice(i - 1, 0, moved);
          renderHomeButtonsEditor();
        }
      });
    });
    homeButtonsEditorList.querySelectorAll('.hb-down-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = parseInt(btn.getAttribute('data-idx'), 10);
        if (i < state.homeButtons.length - 1) {
          const [moved] = state.homeButtons.splice(i, 1);
          state.homeButtons.splice(i + 1, 0, moved);
          renderHomeButtonsEditor();
        }
      });
    });
    homeButtonsEditorList.querySelectorAll('.hb-del-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = parseInt(btn.getAttribute('data-idx'), 10);
        const removed = state.homeButtons[i];
        state.homeButtons.splice(i, 1);
        if (!useServerApi) {
          writeJson(KEYS.HOME_BUTTONS, state.homeButtons);
          if (removed) appendLogLocal('Delete', 'Home Buttons', removed.name || 'Button', `Removed button (${removed.link})`);
        }
        renderHomeButtonsEditor();
      });
    });

    homeButtonsEditorList.querySelectorAll('.admin-btn-item').forEach(row => {
      row.addEventListener('dragstart', (e) => {
        dragSrcIndex = parseInt(row.getAttribute('data-hb-index'), 10);
        row.classList.add('is-dragging');
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      });
      row.addEventListener('dragend', () => row.classList.remove('is-dragging'));
      row.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      });
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        const targetIdx = parseInt(row.getAttribute('data-hb-index'), 10);
        if (dragSrcIndex !== null && dragSrcIndex !== targetIdx) {
          const [moved] = state.homeButtons.splice(dragSrcIndex, 1);
          state.homeButtons.splice(targetIdx, 0, moved);
          dragSrcIndex = null;
          renderHomeButtonsEditor();
        }
      });
    });
  }

  document.addEventListener('click', () => {
    if (openIconPickerIdx !== null) {
      openIconPickerIdx = null;
      renderHomeButtonsEditor();
    }
  });

  if (addHomeBtn) {
    addHomeBtn.addEventListener('click', () => {
      if (state.homeButtons.length >= 6) return;
      state.homeButtons.push({
        id: 'hb-' + Date.now(), name: 'New Button', icon: '🎓', link: 'notices.html', visible: true, newTab: false
      });
      renderHomeButtonsEditor();
    });
  }

  if (saveHomeButtonsBtn) {
    saveHomeButtonsBtn.addEventListener('click', async () => {
      const cleaned = state.homeButtons.slice(0, 6).map((b, idx) => ({
        id: b.id || 'hb-' + (idx + 1),
        name: (b.name || 'Button').trim(),
        icon: b.icon || '📌',
        link: (b.link || '#').trim(),
        visible: b.visible !== false,
        newTab: /^https?:\/\//i.test((b.link || '').trim()) || /\.pdf$/i.test((b.link || '').trim())
      }));
      if (useServerApi) {
        await apiRequest('/api/admin/home-buttons', { method: 'PUT', body: JSON.stringify({ buttons: cleaned }) });
        await initStore();
      } else {
        state.homeButtons = cleaned;
        writeJson(KEYS.HOME_BUTTONS, cleaned);
        appendLogLocal(
          'Edit', 'Home Buttons', `Saved ${cleaned.length} Home Hero Button(s)`,
          cleaned.map(b => `${b.icon} ${b.name} (${b.visible ? 'Shown' : 'Hidden'})`).join(' | ')
        );
      }
      if (homeButtonsStatusEl) {
        homeButtonsStatusEl.textContent = '✓ Saved to Database and applied to Home Page!';
        setTimeout(() => { homeButtonsStatusEl.textContent = ''; }, 3000);
      }
      renderHomeButtonsEditor();
    });
  }

  /* =====================================================
     POP UP MANAGER (IMAGE ONLY, ADD / EDIT / DELETE / ON-OFF)
  ===================================================== */
  const popupForm = document.getElementById('popupForm');
  const popupFormHeading = document.getElementById('popupFormHeading');
  const popupTitleInput = document.getElementById('popupTitleInput');
  const popupImageInput = document.getElementById('popupImageInput');
  const popupImagePreviewWrap = document.getElementById('popupImagePreviewWrap');
  const popupEnabledInput = document.getElementById('popupEnabledInput');
  const popupSaveBtn = document.getElementById('popupSaveBtn');
  const popupCancelEditBtn = document.getElementById('popupCancelEditBtn');
  const adminPopupsList = document.getElementById('adminPopupsList');

  async function renderPopupImagePreview() {
    if (!popupImagePreviewWrap) return;
    const img = state.pendingPopupImage;
    if (!img) { popupImagePreviewWrap.innerHTML = ''; return; }
    const res = await resolveFileHref(img);
    popupImagePreviewWrap.innerHTML = `
      <div class="admin-cover-preview">
        ${res.url ? `<img src="${escapeHtml(res.url)}" alt="Pop Up Image Preview"/>` : ''}
        <div>
          <div style="font-size:0.84rem;font-weight:700;color:var(--brand-navy);">Image: ${escapeHtml(img.name || 'Pop Up Image')}</div>
          <div style="display:flex;gap:0.4rem;margin-top:0.35rem;">
            <button type="button" class="admin-btn-xs pu-prev-view">Preview</button>
            <button type="button" class="admin-btn-xs danger pu-prev-rem">Remove</button>
          </div>
        </div>
      </div>`;
    const vb = popupImagePreviewWrap.querySelector('.pu-prev-view');
    const rb = popupImagePreviewWrap.querySelector('.pu-prev-rem');
    if (vb) vb.addEventListener('click', () => openFilePreview(img, img.name || 'Pop Up Preview'));
    if (rb) rb.addEventListener('click', () => {
      state.pendingPopupImage = null;
      if (popupImageInput) popupImageInput.value = '';
      renderPopupImagePreview();
    });
  }

  function resetPopupForm() {
    state.editingPopupId = null;
    state.pendingPopupImage = null;
    if (popupFormHeading) popupFormHeading.textContent = 'Add / Edit Website Pop Up';
    if (popupSaveBtn) popupSaveBtn.textContent = 'Save Pop Up →';
    if (popupCancelEditBtn) popupCancelEditBtn.hidden = true;
    if (popupTitleInput) popupTitleInput.value = '';
    if (popupImageInput) popupImageInput.value = '';
    if (popupEnabledInput) popupEnabledInput.checked = true;
    renderPopupImagePreview();
  }

  if (popupImageInput) {
    popupImageInput.addEventListener('change', () => {
      const file = popupImageInput.files && popupImageInput.files[0];
      if (!file) return;
      const isImg = /^image\//i.test(file.type) || /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(file.name);
      if (!isImg) {
        alert('Only image files (JPG, PNG, WEBP, GIF) can be uploaded for Website Pop Up.');
        popupImageInput.value = '';
        return;
      }
      state.pendingPopupImage = stageLocalFileForUpload(file);
      popupImageInput.value = '';
      renderPopupImagePreview();
    });
  }

  if (popupCancelEditBtn) popupCancelEditBtn.addEventListener('click', resetPopupForm);

  if (popupForm) {
    popupForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!state.pendingPopupImage) {
        alert('Please upload a Pop Up image first.');
        return;
      }
      const title = (popupTitleInput && popupTitleInput.value.trim()) || state.pendingPopupImage.name || 'Website Pop Up';
      const enabled = popupEnabledInput ? popupEnabledInput.checked : true;
      const image = await finalizeFileEntry(state.pendingPopupImage, 'pop-up', 'Pop-Up');

      if (useServerApi) {
        if (state.editingPopupId) {
          await apiRequest(`/api/admin/popups/${encodeURIComponent(state.editingPopupId)}`, {
            method: 'PUT',
            body: JSON.stringify({ title, image, enabled })
          });
        } else {
          await apiRequest('/api/admin/popups', {
            method: 'POST',
            body: JSON.stringify({ title, image, enabled })
          });
        }
        await initStore();
      } else {
        if (state.editingPopupId) {
          const idx = state.popups.findIndex(p => String(p.id) === String(state.editingPopupId));
          if (idx !== -1) {
            state.popups[idx] = { ...state.popups[idx], title, image, enabled };
            writeJson(KEYS.POPUPS, state.popups);
            appendLogLocal('Edit', 'Pop Up', title, `Status: ${enabled ? 'Enabled (ON)' : 'Disabled (OFF)'}`);
          }
        } else {
          state.popups.unshift({ id: 'pu-' + Date.now(), title, image, enabled });
          writeJson(KEYS.POPUPS, state.popups);
          appendLogLocal('Save', 'Pop Up', title, `Status: ${enabled ? 'Enabled (ON)' : 'Disabled (OFF)'}`);
        }
      }

      resetPopupForm();
      renderPopupsAdminList();
    });
  }

  function renderPopupsAdminList() {
    if (!adminPopupsList) return;
    if (!state.popups.length) {
      adminPopupsList.innerHTML = '<p style="color:var(--text-muted);padding:1rem 0;">No Pop Ups saved yet.</p>';
      return;
    }

    const firstEnabledId = (state.popups.find(p => p.enabled) || {}).id;
    adminPopupsList.innerHTML = state.popups.map(p => {
      const imgSrc = p.image ? (p.image.source === 'idb' ? '' : (p.image.url || '')) : '';
      const idbAttr = p.image && p.image.source === 'idb' ? `data-idb-thumb="${escapeHtml(p.image.id)}"` : '';
      const isShowingLive = firstEnabledId && String(firstEnabledId) === String(p.id);
      return `
        <div class="admin-item-row" style="border-top:1.5px solid var(--border-light); border-radius:10px; margin-bottom:0.75rem;">
          <div class="admin-item-main">
            <img class="admin-item-thumb" src="${escapeHtml(imgSrc)}" ${idbAttr} alt="${escapeHtml(p.title || 'Pop Up')}"/>
            <div>
              <div style="font-weight:700;color:var(--navy);font-size:0.94rem;">${escapeHtml(p.title || (p.image && p.image.name) || 'Website Pop Up')}</div>
              <div style="display:flex;gap:0.45rem;align-items:center;margin-top:0.25rem;flex-wrap:wrap;">
                <span class="admin-btn-xs ${p.enabled ? 'is-visible-on' : 'is-off'}" style="cursor:default;">
                  ${p.enabled ? '● Turned ON' : '○ Turned OFF'}
                </span>
                ${isShowingLive ? '<span class="admin-cat-badge">Live on Website</span>' : ''}
              </div>
            </div>
          </div>
          <div class="admin-item-actions">
            <button type="button" class="admin-btn-xs pu-preview-btn" data-id="${escapeHtml(p.id)}">Preview</button>
            <button type="button" class="admin-btn-xs ${p.enabled ? 'is-off' : 'is-visible-on'} pu-toggle-btn" data-id="${escapeHtml(p.id)}">
              ${p.enabled ? 'Turn Off' : 'Turn On'}
            </button>
            <button type="button" class="admin-btn-xs pu-edit-btn" data-id="${escapeHtml(p.id)}">Edit</button>
            <button type="button" class="admin-btn-xs danger pu-del-btn" data-id="${escapeHtml(p.id)}">Delete</button>
          </div>
        </div>`;
    }).join('');

    adminPopupsList.querySelectorAll('img[data-idb-thumb]').forEach(async (el) => {
      const res = await getFileUrlFromDb(el.getAttribute('data-idb-thumb'));
      if (res && res.url) el.src = res.url;
    });

    adminPopupsList.querySelectorAll('.pu-preview-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const item = state.popups.find(p => String(p.id) === String(btn.getAttribute('data-id')));
        if (item && item.image) openFilePreview(item.image, item.title || 'Pop Up Preview');
      });
    });

    adminPopupsList.querySelectorAll('.pu-toggle-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        const item = state.popups.find(p => String(p.id) === String(id));
        if (!item) return;
        const nextEnabled = !item.enabled;
        if (useServerApi) {
          await apiRequest(`/api/admin/popups/${encodeURIComponent(id)}`, {
            method: 'PUT',
            body: JSON.stringify({ title: item.title, image: item.image, enabled: nextEnabled })
          });
          await initStore();
        } else {
          item.enabled = nextEnabled;
          writeJson(KEYS.POPUPS, state.popups);
          appendLogLocal('Edit', 'Pop Up', item.title || 'Pop Up', `Toggled ${nextEnabled ? 'ON' : 'OFF'}`);
        }
        renderPopupsAdminList();
      });
    });

    adminPopupsList.querySelectorAll('.pu-edit-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const item = state.popups.find(p => String(p.id) === String(btn.getAttribute('data-id')));
        if (!item) return;
        state.editingPopupId = item.id;
        state.pendingPopupImage = item.image ? { ...item.image } : null;
        if (popupFormHeading) popupFormHeading.textContent = 'Edit Pop Up (Loaded in Save Section)';
        if (popupSaveBtn) popupSaveBtn.textContent = 'Update Pop Up →';
        if (popupCancelEditBtn) popupCancelEditBtn.hidden = false;
        if (popupTitleInput) popupTitleInput.value = item.title || '';
        if (popupEnabledInput) popupEnabledInput.checked = Boolean(item.enabled);
        renderPopupImagePreview();
        popupTitleInput && popupTitleInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });

    adminPopupsList.querySelectorAll('.pu-del-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        const item = state.popups.find(p => String(p.id) === String(id));
        if (!item) return;
        if (useServerApi) {
          await apiRequest(`/api/admin/popups/${encodeURIComponent(id)}`, { method: 'DELETE' });
          await initStore();
        } else {
          state.popups = state.popups.filter(p => String(p.id) !== String(id));
          writeJson(KEYS.POPUPS, state.popups);
          appendLogLocal('Delete', 'Pop Up', item.title || 'Pop Up', 'Deleted Pop Up');
        }
        if (String(state.editingPopupId) === String(id)) resetPopupForm();
        renderPopupsAdminList();
      });
    });
  }

  /* =====================================================
     TAB NAVIGATION & AUTHENTICATION FLOW
  ===================================================== */
  const loginView = document.getElementById('adminLoginView');
  const workspaceView = document.getElementById('adminWorkspace');
  const loginForm = document.getElementById('adminLoginForm');
  const loginUsername = document.getElementById('loginUsername');
  const loginPassword = document.getElementById('loginPassword');
  const loginErrorBox = document.getElementById('loginErrorBox');
  const adminUserLabel = document.getElementById('adminUserLabel');
  const adminLogoutBtn = document.getElementById('adminLogoutBtn');
  const navRecordLog = document.getElementById('navRecordLog');
  const logSectionFilter = document.getElementById('logSectionFilter');

  function activateTab(tabName) {
    if (tabName === 'record-log' && (!state.sessionUser || state.sessionUser.role !== 'super_user')) {
      tabName = 'notice';
    }
    document.querySelectorAll('.admin-nav-btn[data-admin-tab]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-admin-tab') === tabName);
    });
    document.querySelectorAll('.admin-panel').forEach(panel => {
      panel.classList.toggle('active', panel.id === 'panel-' + tabName);
    });
    if (tabName === 'record-log') renderLogs();
  }

  document.querySelectorAll('.admin-nav-btn[data-admin-tab]').forEach(btn => {
    btn.addEventListener('click', () => activateTab(btn.getAttribute('data-admin-tab')));
  });

  if (logSectionFilter) logSectionFilter.addEventListener('change', renderLogs);

  async function enterWorkspace(sessionObj) {
    state.sessionUser = sessionObj;
    const isSuper = sessionObj.role === 'super_user';
    if (loginView) loginView.hidden = true;
    if (workspaceView) workspaceView.hidden = false;
    if (adminUserLabel) {
      adminUserLabel.textContent = isSuper ? `${sessionObj.username} (Super User)` : `${sessionObj.username} (Admin)`;
    }
    if (navRecordLog) {
      navRecordLog.hidden = !isSuper;
      navRecordLog.style.display = isSuper ? 'flex' : 'none';
    }

    await initStore();
    populateAllSessionDropdowns();
    resetNoticeForm();
    renderNoticesAdminList();
    ceManager.resetForm();
    ceManager.renderList();
    seManager.resetForm();
    seManager.renderList();
    renderHomeButtonsEditor();
    resetPopupForm();
    renderPopupsAdminList();
    if (isSuper) renderLogs();
    activateTab('notice');
  }

  function logoutWorkspace() {
    state.sessionUser = null;
    sessionStorage.removeItem(KEYS.SESSION_USER);
    if (navRecordLog) {
      navRecordLog.hidden = true;
      navRecordLog.style.display = 'none';
    }
    if (workspaceView) workspaceView.hidden = true;
    if (loginView) loginView.hidden = false;
    if (loginPassword) loginPassword.value = '';
    if (loginErrorBox) {
      loginErrorBox.textContent = '';
      loginErrorBox.hidden = true;
    }
  }

  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const user = (loginUsername.value || '').trim();
      const pass = loginPassword.value || '';

      try {
        let sessionObj;
        if (useServerApi) {
          const authRes = await apiRequest('/api/login', {
            method: 'POST',
            body: JSON.stringify({ username: user, password: pass })
          });
          sessionObj = {
            username: authRes.username,
            role: authRes.role,
            loginAt: authRes.loginAt,
            token: authRes.token
          };
        } else {
          const expectedHash = CREDENTIAL_HASHES[user];
          const computedHash = sha256Hex(AUTH_SALT + pass);
          if (!expectedHash || computedHash !== expectedHash) {
            throw new Error('Invalid username or password. Please verify your credentials.');
          }
          sessionObj = {
            username: user,
            role: USER_ROLES[user],
            loginAt: formatIstTimestamp(new Date())
          };
        }

        if (loginErrorBox) {
          loginErrorBox.textContent = '';
          loginErrorBox.hidden = true;
        }
        sessionStorage.setItem(KEYS.SESSION_USER, JSON.stringify(sessionObj));
        await enterWorkspace(sessionObj);
      } catch (err) {
        if (loginErrorBox) {
          loginErrorBox.textContent = err.message || 'Invalid username or password. Please verify your credentials.';
          loginErrorBox.hidden = false;
        }
        if (loginPassword) loginPassword.value = '';
      }
    });
  }

  if (adminLogoutBtn) adminLogoutBtn.addEventListener('click', logoutWorkspace);

  (async function boot() {
    useServerApi = await detectBackendServer();
    if (useServerApi) clearStaleBrowserTestStorage();
    try {
      const savedSess = JSON.parse(sessionStorage.getItem(KEYS.SESSION_USER) || 'null');
      if (savedSess && savedSess.username && USER_ROLES[savedSess.username] && (!useServerApi || savedSess.token)) {
        await enterWorkspace(savedSess);
      }
    } catch {
      logoutWorkspace();
    }
  })();
})();
