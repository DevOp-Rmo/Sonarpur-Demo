/* ==========================================================================
   Sonarpur Mahavidyalaya — Interactive Controller
   ========================================================================== */

(function () {
  'use strict';

  const rawStaticData = window.SM_DATA || { achievements: [], events: [], notices: [] };

  function readAdminStorage(key) {
    try {
      const raw = localStorage.getItem(key);
      if (raw == null) return null;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  function mediaEntryToSrc(entry) {
    if (!entry) return '';
    if (typeof entry === 'string') return entry;
    if (entry.source === 'idb' && entry.id) return 'idb:' + entry.id;
    return entry.url || entry.remoteFile || '';
  }

  function normalizeAdminEvent(ev, fallbackCover) {
    const coverSrc = mediaEntryToSrc(ev.cover) || fallbackCover || 'assets/images/campus-culture.jpg';
    const rawFiles = Array.isArray(ev.files) ? ev.files : [];
    const imgs = rawFiles.length
      ? rawFiles.map(mediaEntryToSrc).filter(Boolean)
      : (Array.isArray(ev.images) ? ev.images : []);
    return {
      ...ev,
      cover: coverSrc,
      images: imgs,
      files: rawFiles
    };
  }

  const adminNotices = readAdminStorage('sm_admin_notices_v1');
  const adminEvents = readAdminStorage('sm_admin_events_v1');
  const adminAchievements = readAdminStorage('sm_admin_staff_events_v1');
  const adminPopups = readAdminStorage('sm_admin_popups_v1');

  const DEFAULT_POPUPS = [
    { id: 'pu-christmas-1', title: 'Christmas Greeting', image: { url: 'Pop-Up/Christmas.jpeg' }, enabled: true }
  ];

  const dataRefreshListeners = [];

  function clearStaleBrowserTestStorage() {
    try {
      [
        'sm_admin_notices_v1',
        'sm_admin_events_v1',
        'sm_admin_staff_events_v1',
        'sm_admin_home_buttons_v1',
        'sm_admin_popups_v1',
        'sm_admin_sessions_v1',
        'sm_admin_logs_v1'
      ].forEach((k) => localStorage.removeItem(k));
    } catch { /* ignore */ }
  }

  function applyNoticesNormalization(arr) {
    return (arr || []).map((n) => ({
      ...n,
      categories: Array.isArray(n.categories) && n.categories.length ? n.categories : [n.category || 'General'],
      category: (Array.isArray(n.categories) && n.categories[0]) || n.category || 'General',
      file: n.file || (n.files && n.files[0] ? mediaEntryToSrc(n.files[0]) : '')
    }));
  }

  const DATA = {
    notices: adminNotices ? applyNoticesNormalization(adminNotices) : (rawStaticData.notices || []),
    events: adminEvents ? adminEvents.map((e) => normalizeAdminEvent(e, 'assets/images/campus-culture.jpg')) : (rawStaticData.events || []),
    achievements: adminAchievements ? adminAchievements.map((a) => normalizeAdminEvent(a, 'assets/images/classroom-seminar.jpg')) : (rawStaticData.achievements || []),
    popups: adminPopups ? adminPopups : DEFAULT_POPUPS
  };

  /* ---------- IndexedDB Media Hydration for Front-End ---------- */
  const idbFrontCache = new Map();
  let idbFrontPromise = null;

  function openFrontFilesDb() {
    if (idbFrontPromise) return idbFrontPromise;
    idbFrontPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('No IDB')); return; }
      const req = indexedDB.open('sm_admin_files_db', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('files')) {
          req.result.createObjectStore('files', { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return idbFrontPromise;
  }

  async function resolveIdbUrl(idbSrc) {
    if (!idbSrc || !String(idbSrc).startsWith('idb:')) return null;
    const id = String(idbSrc).slice(4);
    if (idbFrontCache.has(id)) return idbFrontCache.get(id);
    try {
      const db = await openFrontFilesDb();
      const rec = await new Promise((resolve, reject) => {
        const tx = db.transaction('files', 'readonly');
        const req = tx.objectStore('files').get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
      if (!rec) return null;
      const blob = rec.blob || new Blob([rec.buffer], { type: rec.type || 'application/octet-stream' });
      const res = { url: URL.createObjectURL(blob), name: rec.name || 'file', type: rec.type || '' };
      idbFrontCache.set(id, res);
      return res;
    } catch {
      return null;
    }
  }

  function mediaSrcHtmlAttr(src) {
    if (!src) return 'src=""';
    if (String(src).startsWith('idb:')) {
      return `src="" data-idb-src="${escapeHtml(src)}"`;
    }
    return `src="${encodeURI(src)}"`;
  }

  function hydrateIdbMedia(root = document) {
    if (!root) return;
    root.querySelectorAll('[data-idb-src]').forEach(async (el) => {
      const ref = el.getAttribute('data-idb-src');
      const res = await resolveIdbUrl(ref);
      if (res && res.url) el.src = res.url;
    });
    root.querySelectorAll('[data-idb-href]').forEach(async (el) => {
      const ref = el.getAttribute('data-idb-href');
      const res = await resolveIdbUrl(ref);
      if (res && res.url) {
        el.href = res.url;
        if (res.name && !el.hasAttribute('download')) el.setAttribute('download', res.name);
      }
    });
  }

  /* ---------- Hero Quick Buttons Sync (Managed via schools.html) ---------- */
  function renderHeroQuickButtons(explicitList = null) {
    const heroBtnsWrap = document.querySelector('.hero-quick-btns');
    if (!heroBtnsWrap) return;
    const savedBtns = Array.isArray(explicitList) ? explicitList : readAdminStorage('sm_admin_home_buttons_v1');
    if (!savedBtns) return;
    const visibleBtns = savedBtns.filter((b) => b && b.visible !== false).slice(0, 6);
    heroBtnsWrap.innerHTML = visibleBtns.map((b) => {
      const href = (b.link || '#').trim();
      const targetAttr = (b.newTab || /^https?:\/\//i.test(href) || /\.pdf$/i.test(href))
        ? ' target="_blank" rel="noopener"'
        : '';
      return `<a href="${escapeHtml(href)}"${targetAttr} class="hero-quick-btn">${escapeHtml(b.icon || '📌')} ${escapeHtml(b.name || 'Link')}</a>`;
    }).join('');
  }
  renderHeroQuickButtons();
  window.addEventListener('storage', (e) => {
    if (e.key === 'sm_admin_home_buttons_v1') renderHeroQuickButtons();
  });

  /* ---------- Authoritative Backend SQLite API Sync ---------- */
  async function syncFromBackendDb() {
    if (!window.location.protocol.startsWith('http')) {
      initSitePopup();
      return;
    }
    try {
      const res = await fetch('/api/public/data', { cache: 'no-store' });
      if (!res.ok) {
        initSitePopup();
        return;
      }
      const payload = await res.json();
      if (!payload || !payload.ok) {
        initSitePopup();
        return;
      }

      clearStaleBrowserTestStorage();
      if (Array.isArray(payload.notices)) DATA.notices = applyNoticesNormalization(payload.notices);
      if (Array.isArray(payload.events)) DATA.events = payload.events.map((e) => normalizeAdminEvent(e, 'assets/images/campus-culture.jpg'));
      if (Array.isArray(payload.achievements)) DATA.achievements = payload.achievements.map((a) => normalizeAdminEvent(a, 'assets/images/classroom-seminar.jpg'));
      if (Array.isArray(payload.homeButtons)) renderHeroQuickButtons(payload.homeButtons);
      if (Array.isArray(payload.popups)) DATA.popups = payload.popups;

      dataRefreshListeners.forEach((fn) => {
        try { fn(); } catch { /* ignore */ }
      });
    } catch {
      /* static hosting fallback */
    }
    initSitePopup();
  }

  /* ---------- Homepage Hero Background Slideshow (SPM.jpeg, 1-1.webp, spm.webp) ---------- */
  (function initHeroSlideshow() {
    const slides = Array.from(document.querySelectorAll('#heroSlideshow .hero-slide'));
    if (slides.length < 2) return;
    let idx = 0;
    setInterval(() => {
      slides[idx].classList.remove('active');
      idx = (idx + 1) % slides.length;
      slides[idx].classList.add('active');
    }, 5000);
  })();

  /* ---------- Website Entrance Pop-Up (2s Close Delay, Once Per Open Session) ---------- */
  function initSitePopup() {
    if (sessionStorage.getItem('sm_site_popup_closed') === '1') return;
    if (document.getElementById('sitePopupModal')) return;

    const activePopup = (DATA.popups || []).find((p) => p && p.enabled !== false && mediaEntryToSrc(p.image));
    if (!activePopup) return;

    const imgSrc = mediaEntryToSrc(activePopup.image);
    const backdrop = document.createElement('div');
    backdrop.id = 'sitePopupModal';
    backdrop.className = 'site-popup-backdrop open';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', activePopup.title || 'Announcement Pop Up');
    backdrop.innerHTML = `
      <div class="site-popup-dialog">
        <button type="button" class="site-popup-close" id="sitePopupCloseBtn" aria-label="Close Pop Up">✕</button>
        <img ${mediaSrcHtmlAttr(imgSrc)} alt="${escapeHtml(activePopup.title || 'Sonarpur Mahavidyalaya Announcement')}">
      </div>
    `;
    document.body.appendChild(backdrop);
    hydrateIdbMedia(backdrop);

    const closeBtn = document.getElementById('sitePopupCloseBtn');
    let readyToClose = false;

    function dismissPopup() {
      if (!readyToClose) return;
      sessionStorage.setItem('sm_site_popup_closed', '1');
      backdrop.classList.remove('open');
      setTimeout(() => {
        if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
      }, 150);
    }

    // Close button becomes visible and active strictly after 2 seconds
    setTimeout(() => {
      readyToClose = true;
      if (closeBtn) closeBtn.classList.add('ready');
    }, 2000);

    if (closeBtn) closeBtn.addEventListener('click', dismissPopup);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) dismissPopup();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') dismissPopup();
    });
  }

  const COLLEGE = window.SM_COLLEGE || { departments: [], teachers: [], governingBody: [], nonTeachingStaff: [], audits: [], fees: [], iqacCommittee: [], routines: [], aishePdfs: [], aqarPdfs: [], iqacMinutes: [] };

  const COURSES = [
    { slug: 'bengali', name: 'Bengali', stream: 'arts', degree: 'B.A. Honours (CCF)', desc: 'Classical & modern Bengali literature, linguistics, and critical studies.' },
    { slug: 'english', name: 'English', stream: 'arts', degree: 'B.A. Honours (CCF)', desc: 'British literature, Indian writing in English, literary theory, and composition.' },
    { slug: 'history', name: 'History', stream: 'arts', degree: 'B.A. Honours (CCF)', desc: 'Ancient, medieval, modern India, and 19th-century Bengal Renaissance history.' },
    { slug: 'political-science', name: 'Political Science', stream: 'arts', degree: 'B.A. Honours (CCF)', desc: 'Constitutional governance, public administration, and international politics.' },
    { slug: 'philosophy', name: 'Philosophy', stream: 'arts', degree: 'B.A. Honours (CCF)', desc: 'Indian & Western philosophical thought, logic, and ethics.' },
    { slug: 'education', name: 'Education', stream: 'arts', degree: 'B.A. Honours (CCF)', desc: 'Educational psychology, pedagogy, curriculum frameworks, and inclusive teaching.' },
    { slug: 'sociology', name: 'Sociology', stream: 'arts', degree: 'B.A. Honours (CCF)', desc: 'Social institutions, rural-urban dynamics, and social research methods.' },
    { slug: 'economics', name: 'Economics', stream: 'arts', degree: 'B.A. / B.Sc. (CCF)', desc: 'Microeconomics, macroeconomics, Indian fiscal policy, and quantitative tools.' },
    { slug: 'geography', name: 'Geography', stream: 'arts', degree: 'B.A. / B.Sc. Honours (CCF)', desc: 'Geomorphology, cartography, GIS basics, and environmental geography.' },
    { slug: 'physical-education', name: 'Physical Education', stream: 'arts', degree: 'B.A. General / MDC', desc: 'Sports science, kinesiology, physical fitness, and athletic coaching.' },

    { slug: 'computer-science', name: 'Computer Science', stream: 'science', degree: 'B.Sc. Honours (CCF)', desc: 'Programming, data structures, algorithms, DBMS, and computer architecture.' },
    { slug: 'physics', name: 'Physics', stream: 'science', degree: 'B.Sc. Honours (CCF)', desc: 'Mechanics, electromagnetism, optics, electronics, and experimental physics.' },
    { slug: 'mathematics', name: 'Mathematics', stream: 'science', degree: 'B.Sc. Honours (CCF)', desc: 'Calculus, linear algebra, differential equations, and applied mathematics.' },
    { slug: 'zoology', name: 'Zoology', stream: 'science', degree: 'B.Sc. Honours (CCF)', desc: 'Animal diversity, genetics, ecology, molecular biology, and field research.' },
    { slug: 'botany', name: 'Botany', stream: 'science', degree: 'B.Sc. Honours (CCF)', desc: 'Plant physiology, taxonomy, microbiology, and environmental conservation.' },
    { slug: 'physiology', name: 'Physiology', stream: 'science', degree: 'B.Sc. Honours (CCF)', desc: 'Human physiological systems, biochemistry, nutrition, and clinical lab work.' },

    { slug: 'commerce', name: 'Accounting & Finance', stream: 'commerce', degree: 'B.Com. Honours (CCF)', desc: 'Financial accounting, corporate law, auditing, taxation, and banking.' },
    { slug: 'nsou', name: 'NSOU Distance Programmes', stream: 'nsou', degree: 'UG / PG / BLIS / MLIS', desc: 'Learner Support Centre for Bengali, English, History, Pol. Science, Math, Commerce & Library Science.' }
  ];

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatDisplayTitle(title) {
    return String(title || '').replace(/\bTeching\b/g, 'Teaching');
  }

  function isNoticeNew(n) {
    const months = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
    const mIdx = months[(n.month || '').toLowerCase().slice(0, 3)];
    const dayNum = parseInt(n.day, 10);
    const yearNum = parseInt(n.year, 10);
    if (isNaN(mIdx) || isNaN(dayNum) || isNaN(yearNum)) return false;
    const pub = new Date(yearNum, mIdx, dayNum);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diffDays = (today - pub) / (1000 * 60 * 60 * 24);
    return diffDays >= 0 && diffDays <= 7;
  }

  /* ---------- Sticky Header, Mega-Menu Positioning & Back-to-Top ---------- */
  const header = document.getElementById('siteHeader');
  const backToTop = document.getElementById('backToTop');

  function syncHeaderHeight() {
    if (header) {
      document.documentElement.style.setProperty('--header-height', `${header.offsetHeight}px`);
    }
  }
  syncHeaderHeight();
  window.addEventListener('resize', syncHeaderHeight);

  const megaItems = Array.from(document.querySelectorAll('.nav-item--has-mega'));
  megaItems.forEach((item) => {
    item.addEventListener('mouseenter', () => {
      syncHeaderHeight();
      if (header) header.classList.add('mega-open');
    });
    item.addEventListener('mouseleave', () => {
      if (header && !megaItems.some((m) => m.classList.contains('is-open'))) {
        header.classList.remove('mega-open');
      }
    });
    const trigger = item.querySelector('.nav-link');
    if (trigger) {
      trigger.addEventListener('click', (e) => {
        if (window.innerWidth >= 1080) {
          const isOpen = item.classList.contains('is-open');
          megaItems.forEach((m) => m.classList.remove('is-open'));
          if (!isOpen) {
            e.preventDefault();
            syncHeaderHeight();
            item.classList.add('is-open');
            if (header) header.classList.add('mega-open');
          } else if (header) {
            header.classList.remove('mega-open');
          }
        }
      });
    }
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.nav-item--has-mega')) {
      megaItems.forEach((m) => m.classList.remove('is-open'));
      if (header) header.classList.remove('mega-open');
    }
  });

  window.addEventListener('scroll', () => {
    const y = window.scrollY;
    if (header) header.classList.toggle('is-scrolled', y > 40);
    if (backToTop) backToTop.classList.toggle('visible', y > 450);
  }, { passive: true });

  if (backToTop) {
    backToTop.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  /* ---------- Mobile Drawer & Accordion Submenus ---------- */
  const openMenuBtn = document.getElementById('openMobileMenu');
  const closeMenuBtn = document.getElementById('closeMobileMenu');
  const drawer = document.getElementById('mobileDrawer');
  const backdrop = document.getElementById('drawerBackdrop');

  function toggleDrawer(open) {
    if (!drawer || !backdrop) return;
    drawer.classList.toggle('open', open);
    backdrop.classList.toggle('open', open);
    drawer.setAttribute('aria-hidden', String(!open));
    if (openMenuBtn) openMenuBtn.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('nav-open', open);
  }

  if (openMenuBtn) openMenuBtn.addEventListener('click', () => toggleDrawer(true));
  if (closeMenuBtn) closeMenuBtn.addEventListener('click', () => toggleDrawer(false));
  if (backdrop) backdrop.addEventListener('click', () => toggleDrawer(false));

  if (drawer) {
    const accBtns = Array.from(drawer.querySelectorAll('.drawer-acc-btn'));
    accBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = btn.closest('.drawer-acc-item');
        const panel = item && item.querySelector('.drawer-acc-panel');
        if (!panel) return;
        const willOpen = !panel.classList.contains('open');
        accBtns.forEach((otherBtn) => {
          const otherPanel = otherBtn.closest('.drawer-acc-item')?.querySelector('.drawer-acc-panel');
          otherBtn.setAttribute('aria-expanded', 'false');
          otherBtn.classList.remove('is-expanded');
          if (otherPanel) otherPanel.classList.remove('open');
        });
        if (willOpen) {
          btn.setAttribute('aria-expanded', 'true');
          btn.classList.add('is-expanded');
          panel.classList.add('open');
        }
      });
    });

    const subBtns = Array.from(drawer.querySelectorAll('.drawer-sub-acc-btn'));
    subBtns.forEach((subBtn) => {
      subBtn.addEventListener('click', () => {
        const subItem = subBtn.closest('.drawer-sub-item');
        const subPanel = subItem && subItem.querySelector('.drawer-sub-acc-panel');
        if (!subPanel) return;
        const willOpen = !subPanel.classList.contains('open');
        subBtn.setAttribute('aria-expanded', String(willOpen));
        subBtn.classList.toggle('is-expanded', willOpen);
        subPanel.classList.toggle('open', willOpen);
      });
    });

    drawer.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => toggleDrawer(false));
    });
  }

  /* ---------- Modal Helper (Text + Gallery Support) ---------- */
  const modal = document.getElementById('detailModal');
  const closeModalBtn = document.getElementById('closeModalBtn');
  const modalDismissBtn = document.getElementById('modalDismissBtn');

  function openModal({ category, title, date, htmlBody, body, actionHref, actionText, actionTarget }) {
    if (!modal) return;
    document.getElementById('modalCategory').textContent = category || 'Information';
    document.getElementById('modalTitle').textContent = title || '';
    document.getElementById('modalDate').textContent = date || '';
    const bodyEl = document.getElementById('modalBody');
    if (htmlBody) {
      bodyEl.innerHTML = htmlBody;
      hydrateIdbMedia(bodyEl);
    } else {
      bodyEl.textContent = body || '';
    }
    const linkEl = document.getElementById('modalActionLink');
    if (linkEl) {
      if (actionHref) {
        linkEl.style.display = 'inline-flex';
        linkEl.textContent = actionText || 'Learn More →';
        if (String(actionHref).startsWith('idb:')) {
          linkEl.href = '#';
          linkEl.setAttribute('data-idb-href', actionHref);
          resolveIdbUrl(actionHref).then((res) => {
            if (res && res.url) linkEl.href = res.url;
          });
        } else {
          linkEl.removeAttribute('data-idb-href');
          linkEl.href = actionHref;
        }
        if (actionTarget) {
          linkEl.setAttribute('target', actionTarget);
          linkEl.setAttribute('rel', 'noopener');
        } else {
          linkEl.removeAttribute('target');
          linkEl.removeAttribute('rel');
        }
      } else {
        linkEl.style.display = 'none';
      }
    }
    modal.classList.add('open');
    document.body.classList.add('modal-open');
  }

  function openMediaGallery(item, kindLabel, pageHref, pageLabel) {
    const cleanTitle = formatDisplayTitle(item.title);
    const itemsList = (item.images || []).length
      ? item.images.map((src, i) => ({
          src,
          meta: (item.files && item.files[i]) || null
        }))
      : (item.cover ? [{ src: item.cover, meta: null }] : []);

    const galleryHtml = itemsList.length
      ? `<div class="modal-gallery">${itemsList.map(({ src, meta }, i) => {
          const isIdb = String(src).startsWith('idb:');
          const fType = meta && meta.type ? meta.type : '';
          const fName = (meta && meta.name) || `File ${i + 1}`;
          const isPdf = fType.includes('pdf') || /\.pdf$/i.test(src) || /\.pdf$/i.test(fName);
          if (isPdf) {
            return `<a ${isIdb ? `href="#" data-idb-href="${escapeHtml(src)}"` : `href="${encodeURI(src)}"`} target="_blank" rel="noopener" style="display:flex;align-items:center;justify-content:center;padding:1rem;border:1px solid var(--border-light);border-radius:10px;background:#f8fafc;font-weight:700;color:var(--navy);">📄 ${escapeHtml(fName)} ↗</a>`;
          }
          return `<a ${isIdb ? `href="#" data-idb-href="${escapeHtml(src)}"` : `href="${encodeURI(src)}"`} target="_blank" rel="noopener" title="Open full image ${i + 1}">
            <img ${mediaSrcHtmlAttr(src)} alt="${escapeHtml(cleanTitle)} photo ${i + 1}" loading="lazy">
          </a>`;
        }).join('')}</div>`
      : '<p>No gallery media available.</p>';

    openModal({
      category: kindLabel,
      title: cleanTitle,
      date: item.date ? `Recorded: ${item.date} • ${itemsList.length} File(s)` : `${itemsList.length} File(s)`,
      htmlBody: `<p style="color:var(--ink-muted); margin-bottom:0.65rem;">Click any item below to open full resolution.</p>${galleryHtml}`,
      actionHref: pageHref,
      actionText: pageLabel
    });
  }

  function closeModal() {
    if (!modal) return;
    modal.classList.remove('open');
    document.body.classList.remove('modal-open');
  }

  if (closeModalBtn) closeModalBtn.addEventListener('click', closeModal);
  if (modalDismissBtn) modalDismissBtn.addEventListener('click', closeModal);
  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeModal();
      toggleDrawer(false);
    }
  });

  /* ---------- Hero Play Seal & Top Search Triggers ---------- */
  const tourBtn = document.getElementById('openTourModal');
  if (tourBtn) {
    tourBtn.addEventListener('click', () => {
      openModal({
        category: 'Est. 6th September, 1985',
        title: 'Discover Sonarpur Mahavidyalaya',
        date: 'Affiliated to University of Calcutta • NAAC Accredited • UGC 2(f) & 12(B)',
        body: 'Founded through a grassroots citizens’ movement led by Sri Santimoy Bhattacharya on land donated by Rajpur-Sonarpur Municipality, Sonarpur Mahavidyalaya serves first-generation learners and aspiring scholars across 17+ Arts, Science, and Commerce disciplines alongside an official NSOU Learner’s Support Centre.',
        actionHref: 'about.html',
        actionText: 'Read College Heritage →'
      });
    });
  }

  const searchBtn = document.getElementById('openSearchModal');
  if (searchBtn) {
    searchBtn.addEventListener('click', () => {
      window.location.href = 'academics.html';
    });
  }

  /* ---------- (i) Quick Access Slide-Over Drawer (Desktop + Mobile Triggers) ---------- */
  const quickAccessBtns = [
    document.getElementById('openQuickAccess'),
    document.getElementById('openQuickAccessMobile')
  ].filter(Boolean);

  if (quickAccessBtns.length) {
    const qaBackdrop = document.createElement('div');
    qaBackdrop.className = 'quick-access-backdrop';
    qaBackdrop.id = 'qaBackdrop';

    const qaDrawer = document.createElement('aside');
    qaDrawer.className = 'quick-access-drawer';
    qaDrawer.id = 'qaDrawer';
    qaDrawer.setAttribute('aria-hidden', 'true');
    qaDrawer.setAttribute('aria-label', 'Quick Access Menu');
    qaDrawer.innerHTML = `
      <div class="qa-top">
        <span class="qa-title">Quick Access</span>
        <button type="button" class="qa-close" id="closeQuickAccess" aria-label="Close Quick Access">✕</button>
      </div>
      <div class="qa-cards">
        <div class="qa-card">
          <div class="qa-card-head">🎓 Current Students</div>
          <div class="qa-links">
            <a href="student-dashboard.html">Student Dashboard <span>↗</span></a>
            <a href="notices.html">Noticeboard <span>↗</span></a>
            <a href="ncc.html">NCC Unit <span>↗</span></a>
            <a href="nsou.html">NSOU Support Centre <span>↗</span></a>
            <a href="Documents/Zero-Tolerance-Policy-and-Safety-Measures.pdf" target="_blank" rel="noopener">Zero Tolerance Policy <span>↗</span></a>
            <a href="Documents/MANAS-Portal.pdf" target="_blank" rel="noopener">Information about MANAS <span>↗</span></a>
          </div>
        </div>
        <div class="qa-card">
          <div class="qa-card-head">🧑‍🎓 New Students</div>
          <div class="qa-links">
            <a href="about.html">Discover Sonarpur <span>↗</span></a>
            <a href="admissions.html">Admissions 2026 <span>↗</span></a>
            <a href="eligibility.html">Eligibility Criteria <span>↗</span></a>
            <a href="courses-offered.html">Courses Offered <span>↗</span></a>
          </div>
        </div>
        <div class="qa-card">
          <div class="qa-card-head">🔗 Quicklinks</div>
          <div class="qa-links">
            <a href="Documents/UG-AC-26-27.pdf" target="_blank" rel="noopener">Academic Calendar 2026–27 <span>↗</span></a>
            <a href="holidays.html">List of Holidays <span>↗</span></a>
            <a href="college-events.html">College Events <span>↗</span></a>
            <a href="staff-achievements.html">Staff Achievements <span>↗</span></a>
            <a href="contact.html">Contact Us <span>↗</span></a>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(qaBackdrop);
    document.body.appendChild(qaDrawer);

    function setQA(open) {
      qaDrawer.classList.toggle('open', open);
      qaBackdrop.classList.toggle('open', open);
      qaDrawer.setAttribute('aria-hidden', String(!open));
      quickAccessBtns.forEach((btn) => btn.setAttribute('aria-expanded', String(open)));
      document.body.classList.toggle('nav-open', open);
    }

    quickAccessBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (typeof toggleDrawer === 'function') toggleDrawer(false);
        setQA(true);
      });
    });
    document.getElementById('closeQuickAccess').addEventListener('click', () => setQA(false));
    qaBackdrop.addEventListener('click', () => setQA(false));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') setQA(false);
    });
  }

  /* ---------- Direct PDF Preview Triggers (Calendar, Safety Measures, NCC) ---------- */
  document.querySelectorAll('.pdf-preview-trigger').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pdfUrl = btn.dataset.pdf;
      const title = btn.dataset.title || 'Official Document';
      const cat = btn.dataset.cat || 'Document';
      if (!pdfUrl) return;
      openModal({
        category: cat,
        title,
        date: 'Official College Document (PDF)',
        htmlBody: `<iframe src="${encodeURI(pdfUrl)}" title="${escapeHtml(title)}" style="width:100%; height:420px; border:1px solid var(--border-light); border-radius:10px;"></iframe>`,
        actionHref: encodeURI(pdfUrl),
        actionText: 'Open / Download PDF ↗',
        actionTarget: '_blank'
      });
    });
  });

  /* ---------- Horizontal Pillars Carousel Controls ---------- */
  const pillarsTrack = document.getElementById('pillarsTrack');
  const pillarsPrev = document.getElementById('pillarsPrev');
  const pillarsNext = document.getElementById('pillarsNext');

  if (pillarsTrack && pillarsPrev && pillarsNext) {
    const step = () => Math.max(290, pillarsTrack.clientWidth * 0.6);
    pillarsPrev.addEventListener('click', () => pillarsTrack.scrollBy({ left: -step(), behavior: 'smooth' }));
    pillarsNext.addEventListener('click', () => pillarsTrack.scrollBy({ left: step(), behavior: 'smooth' }));
  }

  /* ---------- Homepage Column 1: Latest Staff Achievement ---------- */
  const homeAchEl = document.getElementById('homeAchievementCard');
  function renderHomeAchievement() {
    if (!homeAchEl || !DATA.achievements.length) return;
    const latest = DATA.achievements[0];
    const cleanTitle = formatDisplayTitle(latest.title);
    homeAchEl.innerHTML = `
      <div class="hap-spotlight-img">
        <img ${mediaSrcHtmlAttr(latest.cover)} alt="${escapeHtml(cleanTitle)}" loading="lazy">
      </div>
      <div class="hap-news-list" style="margin-bottom:0.85rem;">
        <div class="hap-news-item" style="border-bottom:none; padding-bottom:0;">
          <h4>${escapeHtml(cleanTitle)}</h4>
          <p>${latest.date ? `Published ${escapeHtml(latest.date)} • ` : ''}${(latest.images || []).length} Image(s) Archived</p>
        </div>
      </div>
      <button type="button" class="btn-card-action btn-card-action--teal" id="homeViewAchievementBtn">View Achievement →</button>
    `;
    hydrateIdbMedia(homeAchEl);
    document.getElementById('homeViewAchievementBtn').addEventListener('click', () => {
      openMediaGallery(latest, 'Staff Achievement', 'staff-achievements.html', 'All Staff Achievements →');
    });
  }
  if (homeAchEl) {
    renderHomeAchievement();
    dataRefreshListeners.push(renderHomeAchievement);
  }

  /* ---------- Homepage Column 2: Last 4 College Events Slider ---------- */
  const eventsDeck = document.getElementById('eventsDeck');
  const eventDots = document.getElementById('eventDots');
  let eventsDeckTimer = null;

  function renderHomeEventsDeck() {
    if (!eventsDeck || !eventDots || !DATA.events.length) return;
    if (eventsDeckTimer) {
      clearInterval(eventsDeckTimer);
      eventsDeckTimer = null;
    }
    eventDots.innerHTML = '';
    const lastFour = DATA.events.slice(0, 4);
    eventsDeck.innerHTML = lastFour.map((ev, idx) => `
      <div class="event-slide ${idx === 0 ? 'active' : ''}">
        <div class="event-slide-img">
          <img ${mediaSrcHtmlAttr(ev.cover)} alt="${escapeHtml(ev.title)}" loading="lazy">
        </div>
        <h4>${escapeHtml(ev.title)}</h4>
        <p>${ev.date ? `${escapeHtml(ev.date)} • ` : ''}${(ev.images || []).length} Photo(s) in Archive</p>
        <button type="button" class="btn-card-action btn-card-action--light home-view-event-btn" data-ev-idx="${idx}">View Event →</button>
      </div>
    `).join('');
    hydrateIdbMedia(eventsDeck);

    eventsDeck.querySelectorAll('.home-view-event-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ev = lastFour[Number(btn.dataset.evIdx)];
        if (ev) openMediaGallery(ev, 'College Event', 'college-events.html', 'All College Events →');
      });
    });

    const slides = Array.from(eventsDeck.querySelectorAll('.event-slide'));
    let activeSlide = 0;

    slides.forEach((_, idx) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'event-dot' + (idx === 0 ? ' active' : '');
      dot.setAttribute('aria-label', `Show event ${idx + 1}`);
      dot.addEventListener('click', () => goEvent(idx));
      eventDots.appendChild(dot);
    });

    const dots = Array.from(eventDots.querySelectorAll('.event-dot'));

    function goEvent(idx) {
      activeSlide = idx;
      slides.forEach((s, i) => s.classList.toggle('active', i === idx));
      dots.forEach((d, i) => d.classList.toggle('active', i === idx));
    }

    eventsDeckTimer = setInterval(() => {
      goEvent((activeSlide + 1) % slides.length);
    }, 5200);
  }
  if (eventsDeck && eventDots) {
    renderHomeEventsDeck();
    dataRefreshListeners.push(renderHomeEventsDeck);
  }

  /* ---------- Graph-Paper Noticeboard (1-Week Scrolling Home + Full 488-Notice Page) ---------- */
  const homeNoticeList = document.getElementById('homeNoticeList');
  const fullNoticeList = document.getElementById('fullNoticeList');
  const noticeTabs = Array.from(document.querySelectorAll('.notice-tab'));
  const noticeYearBtns = Array.from(document.querySelectorAll('[data-notice-year]'));
  const noticeSearch = document.getElementById('noticeSearchInput');
  const noticeCountBadge = document.getElementById('noticeCountBadge');

  function bindNoticeClicks(container) {
    container.querySelectorAll('.notice-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = DATA.notices[Number(btn.dataset.noticeIdx)];
        if (!item) return;
        const catsLabel = (Array.isArray(item.categories) && item.categories.length)
          ? item.categories.join(', ')
          : (item.category || 'General');
        const filesList = Array.isArray(item.files) && item.files.length
          ? item.files
          : (item.file || item.remoteFile
              ? [{ name: 'Circular Document', url: item.file || item.remoteFile, type: (item.file || item.remoteFile).toLowerCase().includes('.pdf') ? 'application/pdf' : '' }]
              : []);

        const firstFile = filesList[0];
        const firstRef = firstFile ? mediaEntryToSrc(firstFile) : '';
        const isFirstPdf = firstFile && ((firstFile.type || '').includes('pdf') || firstRef.toLowerCase().includes('.pdf'));
        const isFirstImg = firstFile && ((firstFile.type || '').startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(firstRef));

        let htmlBody = '';
        if (isFirstPdf) {
          htmlBody += `<iframe ${mediaSrcHtmlAttr(firstRef)} title="${escapeHtml(item.title)}" style="width:100%; height:440px; border:1px solid var(--border-light); border-radius:10px;"></iframe>`;
        } else if (isFirstImg) {
          htmlBody += `<img ${mediaSrcHtmlAttr(firstRef)} alt="${escapeHtml(item.title)}" style="max-width:100%; max-height:420px; border-radius:10px; display:block; margin:0 auto;">`;
        } else {
          htmlBody += `<p style="margin-bottom:0.75rem;">Official college notice dated <strong>${escapeHtml(item.dateRaw)}</strong>.</p>`;
        }

        if (filesList.length > 1) {
          htmlBody += `<div style="margin-top:0.85rem;display:flex;gap:0.5rem;flex-wrap:wrap;">` +
            filesList.map((f, idx) => {
              const ref = mediaEntryToSrc(f);
              const isIdb = String(ref).startsWith('idb:');
              return `<a ${isIdb ? `href="#" data-idb-href="${escapeHtml(ref)}"` : `href="${encodeURI(ref)}"`} target="_blank" rel="noopener" class="filter-pill" style="text-decoration:none;">📎 ${escapeHtml(f.name || `Attachment ${idx + 1}`)} ↗</a>`;
            }).join('') +
            `</div>`;
        }

        openModal({
          category: `${catsLabel} Circular`,
          title: item.title,
          date: `Date: ${item.dateRaw}`,
          htmlBody,
          actionHref: firstRef || 'notices.html',
          actionText: isFirstPdf ? 'Open / Download PDF ↗' : (firstRef ? 'Open Attachment ↗' : 'View All Notices →'),
          actionTarget: firstRef ? '_blank' : ''
        });
      });
    });
  }

  function noticeMatchesCategory(n, activeCat) {
    if (activeCat === 'all') return true;
    if (Array.isArray(n.categories) && n.categories.length) {
      return n.categories.includes(activeCat);
    }
    return n.category === activeCat;
  }

  function renderNoticeItemHtml(n) {
    return `
      <button type="button" class="notice-item" data-notice-idx="${DATA.notices.indexOf(n)}">
        <div class="notice-date-stack">
          <span class="d">${escapeHtml(n.day)}</span>
          <span class="m">${escapeHtml(n.month)}</span>
          <span class="y">${escapeHtml(n.year)}</span>
        </div>
        <h4>${escapeHtml(n.title)}${isNoticeNew(n) ? '<span class="notice-new-badge">NEW</span>' : ''}</h4>
      </button>
    `;
  }

  if ((homeNoticeList || fullNoticeList) && DATA.notices.length) {
    const isHomeMarquee = Boolean(homeNoticeList && !fullNoticeList);
    const targetList = fullNoticeList || homeNoticeList;
    let activeCat = 'all';
    let activeYear = 'all';
    let query = '';

    function renderNotices() {
      const q = query.trim().toLowerCase();

      if (isHomeMarquee) {
        const weekly = DATA.notices.filter((n) => isNoticeNew(n) && noticeMatchesCategory(n, activeCat));
        const items = weekly.length ? weekly : DATA.notices.filter((n) => noticeMatchesCategory(n, activeCat)).slice(0, 6);
        const noteText = weekly.length
          ? `Last 7 Days (${weekly.length} Active) • Auto-Scrolling`
          : `No ${activeCat} notices in last 7 days • Latest shown`;

        const singleTrackHtml = items.map(renderNoticeItemHtml).join('');
        const useLoop = items.length >= 2;
        const durationSec = Math.max(14, items.length * 3.4);

        targetList.innerHTML = `
          <div class="notice-marquee-note">
            <span>${escapeHtml(noteText)}</span>
            <span style="opacity:0.75;">Hover to pause</span>
          </div>
          <div class="notice-marquee-viewport">
            <div class="notice-marquee-track" style="--marquee-duration:${durationSec}s; ${useLoop ? '' : 'animation:none;'}">
              ${singleTrackHtml}${useLoop ? singleTrackHtml : ''}
            </div>
          </div>
        `;
        bindNoticeClicks(targetList);
        return;
      }

      const filtered = DATA.notices.filter((n) => {
        const matchCat = noticeMatchesCategory(n, activeCat);
        const matchYear = activeYear === 'all' || String(n.year) === activeYear;
        const matchQ = !q || n.title.toLowerCase().includes(q) || n.dateRaw.toLowerCase().includes(q) || String(n.id).includes(q);
        return matchCat && matchYear && matchQ;
      });

      if (noticeCountBadge) {
        noticeCountBadge.textContent = `Showing ${filtered.length} of ${DATA.notices.length} Official Notices`;
      }

      if (!filtered.length) {
        targetList.innerHTML = `<div style="padding:1rem; font-weight:600; color:var(--ink-muted);">No notices match your selection.</div>`;
        return;
      }

      targetList.innerHTML = filtered.map(renderNoticeItemHtml).join('');
      bindNoticeClicks(targetList);
    }

    noticeTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        activeCat = tab.dataset.noticeCat;
        noticeTabs.forEach((t) => t.classList.toggle('active', t === tab));
        renderNotices();
      });
    });

    noticeYearBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        activeYear = btn.dataset.noticeYear;
        noticeYearBtns.forEach((b) => b.classList.toggle('active', b === btn));
        renderNotices();
      });
    });

    if (noticeSearch) {
      noticeSearch.addEventListener('input', (e) => {
        query = e.target.value;
        renderNotices();
      });
    }

    renderNotices();
    dataRefreshListeners.push(renderNotices);
  }

  /* ---------- Dedicated Staff Achievements Page ---------- */
  const achievementsGrid = document.getElementById('achievementsGrid');
  function renderAchievementsGrid() {
    if (!achievementsGrid || !DATA.achievements.length) return;
    achievementsGrid.innerHTML = DATA.achievements.map((a, idx) => {
      const cleanTitle = formatDisplayTitle(a.title);
      return `
        <article class="info-card">
          <div>
            <div class="card-thumb">
              <img ${mediaSrcHtmlAttr(a.cover)} alt="${escapeHtml(cleanTitle)}" loading="lazy">
            </div>
            <span class="badge-pill">${a.date ? escapeHtml(a.date) : 'Achievement'} • ${(a.images || []).length} Photo(s)</span>
            <h3 style="margin-top:0.65rem; margin-bottom:0.65rem;">${escapeHtml(cleanTitle)}</h3>
          </div>
          <button type="button" class="btn-card-action btn-card-action--teal view-ach-btn" data-ach-idx="${idx}">View Achievement →</button>
        </article>
      `;
    }).join('');
    hydrateIdbMedia(achievementsGrid);

    achievementsGrid.querySelectorAll('.view-ach-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = DATA.achievements[Number(btn.dataset.achIdx)];
        if (item) openMediaGallery(item, 'Staff Achievement', '', '');
      });
    });
  }
  if (achievementsGrid) {
    renderAchievementsGrid();
    dataRefreshListeners.push(renderAchievementsGrid);
  }

  /* ---------- Dedicated College Events Page ---------- */
  const eventsGrid = document.getElementById('eventsGrid');
  const eventYearBtns = Array.from(document.querySelectorAll('.filter-pill[data-event-year]'));
  const eventSearchInput = document.getElementById('eventSearchInput');

  if (eventsGrid && DATA.events.length) {
    let yearFilter = 'all';
    let evQuery = '';

    function renderEventsPage() {
      const q = evQuery.trim().toLowerCase();
      const filtered = DATA.events.filter((ev) => {
        const matchYear = yearFilter === 'all' || (ev.date || '').startsWith(yearFilter);
        const matchQ = !q || ev.title.toLowerCase().includes(q) || (ev.date || '').includes(q);
        return matchYear && matchQ;
      });

      if (!filtered.length) {
        eventsGrid.innerHTML = `<div class="info-card" style="grid-column:1/-1;"><h3>No events match your search</h3><p>Try another keyword or year filter.</p></div>`;
        return;
      }

      eventsGrid.innerHTML = filtered.map((ev) => `
        <article class="info-card">
          <div>
            <div class="card-thumb">
              <img ${mediaSrcHtmlAttr(ev.cover)} alt="${escapeHtml(ev.title)}" loading="lazy">
            </div>
            <span class="badge-pill" style="background:var(--bg-blush); color:var(--crimson);">${ev.date ? escapeHtml(ev.date) : 'Campus Event'} • ${(ev.images || []).length} Photo(s)</span>
            <h3 style="margin-top:0.65rem; margin-bottom:0.65rem;">${escapeHtml(ev.title)}</h3>
          </div>
          <button type="button" class="btn-card-action view-ev-btn" data-ev-id="${escapeHtml(ev.id)}">View Event →</button>
        </article>
      `).join('');
      hydrateIdbMedia(eventsGrid);

      eventsGrid.querySelectorAll('.view-ev-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = DATA.events.find((x) => x.id === btn.dataset.evId);
          if (item) openMediaGallery(item, 'College Event', '', '');
        });
      });
    }

    eventYearBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        yearFilter = btn.dataset.eventYear;
        eventYearBtns.forEach((b) => b.classList.toggle('active', b === btn));
        renderEventsPage();
      });
    });

    if (eventSearchInput) {
      eventSearchInput.addEventListener('input', (e) => {
        evQuery = e.target.value;
        renderEventsPage();
      });
    }

    renderEventsPage();
    dataRefreshListeners.push(renderEventsPage);
  }

  /* ---------- Academics Page Directory ---------- */
  const courseGrid = document.getElementById('homeCourseGrid');
  const filterBtns = Array.from(document.querySelectorAll('.filter-pill[data-filter]'));
  const courseSearch = document.getElementById('courseSearchInput');

  if (courseGrid) {
    const params = new URLSearchParams(window.location.search);
    let currentStream = params.get('stream') || 'all';
    let currentQuery = '';

    function syncBtns() {
      filterBtns.forEach((b) => b.classList.toggle('active', b.dataset.filter === currentStream));
    }

    function renderCourses() {
      const q = currentQuery.trim().toLowerCase();
      const filtered = COURSES.filter((c) => {
        const ms = currentStream === 'all' || c.stream === currentStream;
        const mq = !q || c.name.toLowerCase().includes(q) || c.desc.toLowerCase().includes(q);
        return ms && mq;
      });

      if (!filtered.length) {
        courseGrid.innerHTML = `<div class="info-card" style="grid-column:1/-1;"><h3>No matching departments found</h3><p>Try another keyword or faculty tab.</p></div>`;
        return;
      }

      courseGrid.innerHTML = filtered.map((c) => `
        <article class="info-card">
          <div>
            <span class="badge-pill">${c.stream.toUpperCase()} • ${c.degree}</span>
            <h3 style="margin-top:0.65rem; margin-bottom:0.4rem;">${c.name}</h3>
            <p style="font-size:0.92rem; color:var(--ink-muted);">${c.desc}</p>
          </div>
          <a href="${c.slug === 'nsou' ? 'nsou.html' : `department.html?dept=${c.slug}`}" class="footer-gold-link" style="color:var(--navy); padding-top:0.5rem;">View Department Page →</a>
        </article>
      `).join('');
    }

    filterBtns.forEach((b) => {
      b.addEventListener('click', () => {
        currentStream = b.dataset.filter;
        syncBtns();
        renderCourses();
      });
    });

    if (courseSearch) {
      courseSearch.addEventListener('input', (e) => {
        currentQuery = e.target.value;
        renderCourses();
      });
    }

    syncBtns();
    renderCourses();
  }

  /* ---------- Dedicated Department Page (Year, Intake, PO/CO, Activities, Teachers) ---------- */
  const deptTitleEl = document.getElementById('deptTitle');
  if (deptTitleEl && COLLEGE.departments.length) {
    const params = new URLSearchParams(window.location.search);
    const reqSlug = (params.get('dept') || 'bengali').toLowerCase();
    const dept = COLLEGE.departments.find((d) => d.slug === reqSlug) || COLLEGE.departments[0];

    document.title = `Department of ${dept.name} | Sonarpur Mahavidyalaya`;
    deptTitleEl.textContent = `Department of ${dept.name}`;
    document.getElementById('deptBreadcrumb').textContent = dept.name;
    document.getElementById('deptStreamBadge').textContent = `${dept.stream} Faculty`;
    document.getElementById('deptDegree').textContent = dept.degree;
    document.getElementById('deptEstablished').textContent = dept.established;
    document.getElementById('deptIntake').textContent = dept.intake;
    document.getElementById('deptStreamText').textContent = `${dept.stream} Stream`;
    document.getElementById('deptTeacherCount').textContent = `${dept.teachers.length} Faculty Member(s)`;
    document.getElementById('deptEligibility').textContent = dept.eligibility;

    document.getElementById('deptCombinations').innerHTML = (dept.combinations || []).map((c) => `<li>${escapeHtml(c)}</li>`).join('');
    document.getElementById('deptPoList').innerHTML = (dept.po || []).map((p) => `<li>${escapeHtml(p)}</li>`).join('');
    document.getElementById('deptCoList').innerHTML = (dept.co || []).map((c) => `<li>${escapeHtml(c)}</li>`).join('');
    document.getElementById('deptActivitiesList').innerHTML = (dept.activities || []).map((a) => `<li>${escapeHtml(a)}</li>`).join('');

    const teachersGrid = document.getElementById('deptTeachersGrid');
    teachersGrid.innerHTML = dept.teachers.length
      ? dept.teachers.map((t) => `
          <article class="info-card">
            <div>
              <span class="badge-pill">${escapeHtml(dept.name)}</span>
              <h3 style="margin-top:0.65rem; margin-bottom:0.25rem;">${escapeHtml(t.name)}</h3>
              <p style="font-size:0.92rem; font-weight:600; color:var(--crimson);">${escapeHtml(t.designation)}</p>
            </div>
            ${t.email ? `<a href="mailto:${escapeHtml(t.email)}" class="footer-gold-link" style="color:var(--navy);">✉️ ${escapeHtml(t.email)}</a>` : `<span style="font-size:0.84rem; color:var(--ink-muted);">Departmental Faculty</span>`}
          </article>
        `).join('')
      : '<div class="info-card"><p>Faculty details updated via College Office.</p></div>';

    const switcher = document.getElementById('deptSwitcher');
    if (switcher) {
      switcher.innerHTML = COLLEGE.departments.map((d) => `<option value="${d.slug}" ${d.slug === dept.slug ? 'selected' : ''}>${escapeHtml(d.name)} (${escapeHtml(d.stream)})</option>`).join('');
      switcher.addEventListener('change', (e) => {
        window.location.href = `department.html?dept=${encodeURIComponent(e.target.value)}`;
      });
    }
  }

  /* ---------- Full Faculty Directory (college.html) ---------- */
  const fullFacultyGrid = document.getElementById('fullFacultyGrid');
  const facultySearchInput = document.getElementById('facultySearchInput');
  if (fullFacultyGrid && COLLEGE.teachers.length) {
    function renderFaculty(q) {
      const term = (q || '').trim().toLowerCase();
      const list = COLLEGE.teachers.filter((t) => !term || t.name.toLowerCase().includes(term) || t.department.toLowerCase().includes(term) || t.designation.toLowerCase().includes(term));
      fullFacultyGrid.innerHTML = list.length
        ? list.map((t) => `
            <article class="info-card">
              <div>
                <span class="badge-pill">${escapeHtml(t.department)}</span>
                <h3 style="margin-top:0.6rem; margin-bottom:0.25rem; font-size:1.18rem;">${escapeHtml(t.name)}</h3>
                <p style="font-size:0.9rem; color:var(--ink-muted);">${escapeHtml(t.designation)}</p>
              </div>
              ${t.email ? `<a href="mailto:${escapeHtml(t.email)}" class="footer-gold-link" style="color:var(--navy);">✉️ ${escapeHtml(t.email)}</a>` : ''}
            </article>
          `).join('')
        : '<div class="info-card" style="grid-column:1/-1;"><p>No faculty members match your search.</p></div>';
    }
    if (facultySearchInput) facultySearchInput.addEventListener('input', (e) => renderFaculty(e.target.value));
    renderFaculty('');
  }

  /* ---------- BESC-Style Faculty Directory & Profile (faculty.html) ---------- */
  const bescFacultyGrid = document.getElementById('bescFacultyGrid');
  const facultySingleView = document.getElementById('facultySingleView');
  const facultyFilterBar = document.getElementById('facultyFilterBar');
  const facultyDeptFilter = document.getElementById('facultyDeptFilter');
  const facultyDesigFilter = document.getElementById('facultyDesigFilter');
  const bescFacultySearch = document.getElementById('bescFacultySearch');
  const facultyCountBadge = document.getElementById('facultyCountBadge');

  if (bescFacultyGrid && facultySingleView) {
    function normKey(n) {
      let k = String(n || '').replace(/\s*\(HOD\)\s*/gi, '').toLowerCase().replace(/[^a-z]/g, '');
      while (/^(smt|sri|dr|prof)/.test(k)) {
        k = k.replace(/^(smt|sri|dr|prof)/, '');
      }
      return k.replace(/fls/g, '');
    }

    const excelProfiles = (COLLEGE.facultyProfiles || []).map((p) => ({ ...p, hasDetailed: true }));
    const seenKeys = new Set(excelProfiles.map((p) => normKey(p.name)));
    const extraTeachers = (COLLEGE.teachers || [])
      .filter((t) => !seenKeys.has(normKey(t.name)))
      .map((t) => ({
        slug: t.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
        name: t.name.replace(/\s*\(HOD\)\s*/gi, '').trim(),
        designation: t.designation,
        department: t.department,
        photo: '',
        qualifications: [],
        teaching: [],
        additionalRoles: [],
        research: [],
        deptVision: '',
        deptMission: '',
        hasDetailed: false
      }));

    const ALL_FACULTY = [...excelProfiles, ...extraTeachers];

    function getInitials(name) {
      const clean = String(name || '').replace(/^(dr\.?|prof\.?|smt\.?|sri)\s+/i, '').trim();
      const parts = clean.split(/\s+/).filter(Boolean);
      if (!parts.length) return 'SM';
      if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
      return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }

    function avatarHtml(fac) {
      if (fac.photo) {
        return `<img src="${encodeURI(fac.photo)}" alt="${escapeHtml(fac.name)}" loading="lazy" onerror="this.outerHTML='<div class=\\'faculty-monogram\\'><div class=\\'faculty-monogram-circle\\'>${escapeHtml(getInitials(fac.name))}</div><span class=\\'faculty-monogram-dept\\'>${escapeHtml(fac.department)}</span></div>'">`;
      }
      return `
        <div class="faculty-monogram">
          <div class="faculty-monogram-circle">${escapeHtml(getInitials(fac.name))}</div>
          <span class="faculty-monogram-dept">${escapeHtml(fac.department)}</span>
        </div>
      `;
    }

    function formatValueReadable(raw) {
      const s = String(raw || '').trim();
      if (!s) return '';
      if (/^https?:\/\/\S+$/i.test(s)) {
        const label = s.includes('orcid.org') ? 'View ORCID Profile ↗'
          : s.includes('scholar.google') ? 'View Google Scholar Profile ↗'
          : 'Open Attached Document / Sheet ↗';
        return `<a href="${encodeURI(s)}" target="_blank" rel="noopener" class="btn-card-action" style="padding:0.4rem 0.85rem; font-size:0.82rem;">${label}</a>`;
      }
      return escapeHtml(s).replace(/(https?:\/\/[^\s<]+)/g, (u) => `<a href="${u}" target="_blank" rel="noopener" style="color:var(--navy); font-weight:700; text-decoration:underline;">Open Link ↗</a>`);
    }

    function isEmptyFacultyVal(raw) {
      const s = String(raw || '').trim();
      if (!s) return true;
      const stripped = s.replace(/duration\s*:\s*/gi, '').replace(/[n\/.\sa—–\-_,:;]+/gi, '');
      if (!stripped) return true;
      return /^(na|nil|none|not\s*applicable)$/i.test(s.replace(/[.\s\/-]+/g, ''));
    }

    function renderProfileSection(title, items) {
      const cleanItems = (items || []).filter((it) => it && !isEmptyFacultyVal(it.value));
      if (!cleanItems.length) return '';
      return `
        <section class="faculty-detail-card">
          <h3>${escapeHtml(title)}</h3>
          <div class="faculty-kv-list">
            ${cleanItems.map((it) => `
              <div class="faculty-kv-row">
                <div class="faculty-kv-label">${escapeHtml(it.label)}</div>
                <div class="faculty-kv-val">${formatValueReadable(it.value)}</div>
              </div>
            `).join('')}
          </div>
        </section>
      `;
    }

    function openFacultyProfile(slug, pushUrl) {
      const fac = ALL_FACULTY.find((f) => f.slug === slug);
      if (!fac) {
        closeFacultyProfile(false);
        return;
      }
      if (pushUrl) {
        const nextUrl = `faculty.html?profile=${encodeURIComponent(fac.slug)}`;
        history.pushState({ profile: fac.slug }, '', nextUrl);
      }
      if (facultyFilterBar) facultyFilterBar.style.display = 'none';
      bescFacultyGrid.style.display = 'none';
      facultySingleView.style.display = 'block';

      const dojItem = (fac.teaching || []).find((x) => x.label === 'Date of Joining' && !isEmptyFacultyVal(x.value));
      const teachingFiltered = (fac.teaching || []).filter((x) => x.label !== 'Date of Joining' && !isEmptyFacultyVal(x.value));
      const cleanRoles = (fac.additionalRoles || []).filter((r) => !isEmptyFacultyVal(r));
      const hasQual = (fac.qualifications || []).some((x) => !isEmptyFacultyVal(x.value));
      const hasRes = (fac.research || []).some((x) => !isEmptyFacultyVal(x.value));

      const rolesSection = cleanRoles.length
        ? `<section class="faculty-detail-card">
            <h3>Institutional &amp; Academic Roles</h3>
            <ul class="nsou-reader-list">${cleanRoles.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>
          </section>`
        : '';

      const cleanVision = !isEmptyFacultyVal(fac.deptVision) ? fac.deptVision : '';
      const cleanMission = !isEmptyFacultyVal(fac.deptMission) ? fac.deptMission : '';
      const visionMissionSection = (cleanVision || cleanMission)
        ? `<section class="faculty-detail-card">
            <h3>Department Vision &amp; Mission (${escapeHtml(fac.department)})</h3>
            <div class="faculty-kv-list">
              ${cleanVision ? `<div class="faculty-kv-row"><div class="faculty-kv-label">Vision</div><div class="faculty-kv-val">${escapeHtml(cleanVision)}</div></div>` : ''}
              ${cleanMission ? `<div class="faculty-kv-row"><div class="faculty-kv-label">Mission</div><div class="faculty-kv-val">${escapeHtml(cleanMission)}</div></div>` : ''}
            </div>
          </section>`
        : '';

      const basicNoteSection = (!hasQual && !teachingFiltered.length && !hasRes && !cleanRoles.length)
        ? `<section class="faculty-detail-card">
            <h3>Academic Profile</h3>
            <p style="color:var(--ink-muted);">Member of the Department of <strong>${escapeHtml(fac.department)}</strong> at Sonarpur Mahavidyalaya, serving as <strong>${escapeHtml(fac.designation)}</strong>.</p>
            <div style="margin-top:1rem;"><a href="department.html?dept=${encodeURIComponent(fac.department.toLowerCase().replace(/[^a-z0-9]+/g, '-'))}" class="btn-navy">Explore Department Page →</a></div>
          </section>`
        : '';

      facultySingleView.innerHTML = `
        <div style="margin-bottom:1.5rem; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.75rem;">
          <button type="button" class="btn-navy" id="backToFacultyListBtn">← Back to All Faculty</button>
          <span class="badge-pill">Department of ${escapeHtml(fac.department)}</span>
        </div>
        <div class="faculty-profile-layout">
          <aside class="faculty-profile-sidebar">
            <div class="faculty-profile-photo">${avatarHtml(fac)}</div>
            <div class="faculty-profile-summary">
              <h2>${escapeHtml(fac.name)}</h2>
              <p><strong>${escapeHtml(fac.designation)}</strong></p>
              <p>Department of ${escapeHtml(fac.department)}</p>
              ${dojItem ? `<p style="margin-top:0.6rem; font-size:0.84rem; color:var(--gold);">Joined: ${escapeHtml(dojItem.value)}</p>` : ''}
            </div>
          </aside>
          <div class="faculty-profile-sections">
            ${renderProfileSection('Educational Qualifications', fac.qualifications)}
            ${renderProfileSection('Teaching & Institutional Responsibilities', teachingFiltered)}
            ${rolesSection}
            ${renderProfileSection('Research, Publications & Academic Contributions', fac.research)}
            ${visionMissionSection}
            ${basicNoteSection}
          </div>
        </div>
      `;

      document.getElementById('backToFacultyListBtn').addEventListener('click', () => closeFacultyProfile(true));
      if (pushUrl) {
        const dirSec = document.getElementById('facultyDirectorySection');
        const hdrEl = document.getElementById('siteHeader');
        const targetY = dirSec
          ? Math.max(0, dirSec.getBoundingClientRect().top + window.scrollY - ((hdrEl && hdrEl.offsetHeight) || 88))
          : 0;
        window.scrollTo({ top: targetY, behavior: 'smooth' });
      } else {
        window.scrollTo({ top: 0 });
      }
    }

    function closeFacultyProfile(pushUrl) {
      if (pushUrl) history.pushState({}, '', 'faculty.html');
      facultySingleView.style.display = 'none';
      if (facultyFilterBar) facultyFilterBar.style.display = '';
      bescFacultyGrid.style.display = '';
    }

    const depts = Array.from(new Set(ALL_FACULTY.map((f) => f.department).filter(Boolean))).sort();
    if (facultyDeptFilter) {
      facultyDeptFilter.innerHTML = `<option value="all">All Departments (${depts.length})</option>` +
        depts.map((d) => `<option value="${escapeHtml(d)}">${escapeHtml(d)}</option>`).join('');
    }

    function renderBescFaculty() {
      const deptVal = facultyDeptFilter ? facultyDeptFilter.value : 'all';
      const desigVal = facultyDesigFilter ? facultyDesigFilter.value : 'all';
      const q = (bescFacultySearch ? bescFacultySearch.value : '').trim().toLowerCase();

      const filtered = ALL_FACULTY.filter((f) => {
        const md = deptVal === 'all' || f.department === deptVal;
        const ds = f.designation.toLowerCase();
        const mdes = desigVal === 'all'
          || (desigVal === 'associate' && ds.includes('associate'))
          || (desigVal === 'assistant' && ds.includes('assistant'))
          || (desigVal === 'sact' && ds.includes('sact'))
          || (desigVal === 'guest' && ds.includes('guest'))
          || (desigVal === 'librarian' && ds.includes('librarian'));
        const hay = `${f.name} ${f.department} ${f.designation} ${(f.qualifications || []).map((x) => x.value).join(' ')} ${(f.research || []).map((x) => x.value).join(' ')}`.toLowerCase();
        const mq = !q || hay.includes(q);
        return md && mdes && mq;
      });

      if (facultyCountBadge) {
        facultyCountBadge.textContent = `Showing ${filtered.length} of ${ALL_FACULTY.length} Faculty Members`;
      }

      if (!filtered.length) {
        bescFacultyGrid.innerHTML = '<div class="info-card" style="grid-column:1/-1;"><p>No faculty members match your filter criteria.</p></div>';
        return;
      }

      bescFacultyGrid.innerHTML = filtered.map((f) => `
        <button type="button" class="faculty-card" data-fac-slug="${escapeHtml(f.slug)}">
          <div class="faculty-card-thumb">
            ${avatarHtml(f)}
            <span class="faculty-card-badge">${escapeHtml(f.department)}</span>
          </div>
          <div class="faculty-card-meta">
            <div>
              <div class="faculty-card-name">${escapeHtml(f.name)}</div>
              <div class="faculty-card-desig">${escapeHtml(f.designation)}</div>
            </div>
            <div class="faculty-card-pill-row">
              <span class="faculty-card-pill">View Profile →</span>
            </div>
          </div>
        </button>
      `).join('');

      bescFacultyGrid.querySelectorAll('.faculty-card').forEach((card) => {
        card.addEventListener('click', () => openFacultyProfile(card.dataset.facSlug, true));
      });
    }

    if (facultyDeptFilter) facultyDeptFilter.addEventListener('change', renderBescFaculty);
    if (facultyDesigFilter) facultyDesigFilter.addEventListener('change', renderBescFaculty);
    if (bescFacultySearch) bescFacultySearch.addEventListener('input', renderBescFaculty);

    renderBescFaculty();

    const params = new URLSearchParams(window.location.search);
    const initSlug = params.get('profile');
    if (initSlug) openFacultyProfile(initSlug, false);

    window.addEventListener('popstate', () => {
      const p = new URLSearchParams(window.location.search).get('profile');
      if (p) openFacultyProfile(p, false);
      else closeFacultyProfile(false);
    });
  }

  /* ---------- Administration Tables (administration.html) ---------- */
  const gbTableBody = document.getElementById('gbTableBody');
  if (gbTableBody && COLLEGE.governingBody.length) {
    gbTableBody.innerHTML = COLLEGE.governingBody.map((m) => `<tr><td>${escapeHtml(m.sl)}</td><td><strong>${escapeHtml(m.name)}</strong></td><td>${escapeHtml(m.designation)}</td></tr>`).join('');
  }
  const officeTableBody = document.getElementById('officeTableBody');
  if (officeTableBody && COLLEGE.nonTeachingStaff.length) {
    officeTableBody.innerHTML = COLLEGE.nonTeachingStaff.map((s) => `
      <tr>
        <td>${escapeHtml(s.sl)}</td>
        <td><strong>${escapeHtml(s.name)}</strong></td>
        <td>${escapeHtml(s.designation)}</td>
        <td>${s.phone ? `📞 ${escapeHtml(s.phone)}<br>` : ''}${s.email ? `<a href="mailto:${escapeHtml(s.email)}" style="color:var(--navy); font-weight:600;">✉️ ${escapeHtml(s.email)}</a>` : '—'}</td>
      </tr>
    `).join('');
  }

  /* ---------- Quality Tables & PDFs (quality.html, iqac.html, aishe.html, audit.html) ---------- */
  function bindDynamicPdfTriggers(rootEl) {
    if (!rootEl) return;
    rootEl.querySelectorAll('.pdf-preview-trigger').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pdfUrl = btn.dataset.pdf;
        const title = btn.dataset.title || 'Official Document';
        const cat = btn.dataset.cat || 'Document';
        if (!pdfUrl) return;
        openModal({
          category: cat,
          title,
          date: 'Official College Document (PDF)',
          htmlBody: `<iframe src="${encodeURI(pdfUrl)}" title="${escapeHtml(title)}" style="width:100%; height:420px; border:1px solid var(--border-light); border-radius:10px;"></iframe>`,
          actionHref: encodeURI(pdfUrl),
          actionText: 'Open / Download PDF ↗',
          actionTarget: '_blank'
        });
      });
    });
  }

  const iqacTableBody = document.getElementById('iqacTableBody');
  if (iqacTableBody && COLLEGE.iqacCommittee.length) {
    iqacTableBody.innerHTML = COLLEGE.iqacCommittee.map((m) => `<tr><td>${escapeHtml(m.sl)}</td><td><strong>${escapeHtml(m.name)}</strong></td><td>${escapeHtml(m.role)}</td></tr>`).join('');
  }
  const aqarLinksList = document.getElementById('aqarLinksList');
  if (aqarLinksList && COLLEGE.aqarPdfs.length) {
    aqarLinksList.innerHTML = COLLEGE.aqarPdfs.map((a) => `<a href="${encodeURI(a.url)}" target="_blank" rel="noopener">AQAR Report ${escapeHtml(a.year)} (PDF) <span>↗</span></a>`).join('');
  }
  const aisheLinksList = document.getElementById('aisheLinksList');
  if (aisheLinksList && COLLEGE.aishePdfs.length) {
    aisheLinksList.innerHTML = COLLEGE.aishePdfs.map((a) => `<a href="${encodeURI(a.url)}" target="_blank" rel="noopener">AISHE Certificate ${escapeHtml(a.year)} (PDF) <span>↗</span></a>`).join('');
  }
  const auditsTableBody = document.getElementById('auditsTableBody');
  if (auditsTableBody && COLLEGE.audits.length) {
    auditsTableBody.innerHTML = COLLEGE.audits.map((a) => `<tr><td>${escapeHtml(a.firm)}</td><td><strong>${escapeHtml(a.fy)}</strong></td><td>${escapeHtml(a.status)}</td></tr>`).join('');
  }

  const auditFullTableBody = document.getElementById('auditFullTableBody');
  if (auditFullTableBody && COLLEGE.audits.length) {
    auditFullTableBody.innerHTML = COLLEGE.audits.map((a) => `
      <tr>
        <td>${escapeHtml(a.firm)}</td>
        <td>${escapeHtml(a.ref)}</td>
        <td><strong>${escapeHtml(a.fy)}</strong></td>
        <td>${escapeHtml(a.status)}</td>
      </tr>
    `).join('');
  }

  const aishePageTableBody = document.getElementById('aishePageTableBody');
  if (aishePageTableBody && COLLEGE.aishePdfs.length) {
    aishePageTableBody.innerHTML = COLLEGE.aishePdfs.map((a) => `
      <tr>
        <td><strong>${escapeHtml(a.year)}</strong></td>
        <td><code>${escapeHtml(a.url)}</code></td>
        <td style="display:flex; flex-wrap:wrap; gap:0.5rem;">
          <button type="button" class="btn-card-action pdf-preview-trigger" data-pdf="${escapeHtml(a.url)}" data-title="AISHE Certificate ${escapeHtml(a.year)}" data-cat="AISHE">Preview →</button>
          <a href="${encodeURI(a.url)}" download class="btn-card-action btn-card-action--teal">Download ↗</a>
        </td>
      </tr>
    `).join('');
    bindDynamicPdfTriggers(aishePageTableBody);
  }

  const cuCircularsTableBody = document.getElementById('cuCircularsTableBody');
  if (cuCircularsTableBody && COLLEGE.cuCirculars && COLLEGE.cuCirculars.length) {
    cuCircularsTableBody.innerHTML = COLLEGE.cuCirculars.map((c) => `
      <tr>
        <td><strong>${escapeHtml(c.title)}</strong></td>
        <td style="display:flex; flex-wrap:wrap; gap:0.5rem;">
          <button type="button" class="btn-card-action pdf-preview-trigger" data-pdf="${escapeHtml(c.file)}" data-title="${escapeHtml(c.title)}" data-cat="CU Circular & Rules">Preview →</button>
          <a href="${encodeURI(c.file)}" download class="btn-card-action btn-card-action--teal">Download ↗</a>
        </td>
      </tr>
    `).join('');
    bindDynamicPdfTriggers(cuCircularsTableBody);
  }

  const iqacTabContent = document.getElementById('iqacTabContent');
  const iqacTabs = Array.from(document.querySelectorAll('[data-iqac-tab]'));
  if (iqacTabContent && iqacTabs.length) {
    function docRowHtml(label, file, cat) {
      return `
        <tr>
          <td><strong>${escapeHtml(label)}</strong></td>
          <td><code>${escapeHtml(file)}</code></td>
          <td style="display:flex; flex-wrap:wrap; gap:0.5rem;">
            <button type="button" class="btn-card-action pdf-preview-trigger" data-pdf="${escapeHtml(file)}" data-title="${escapeHtml(label)}" data-cat="${escapeHtml(cat)}">Preview →</button>
            <a href="${encodeURI(file)}" download class="btn-card-action btn-card-action--teal">Download ↗</a>
          </td>
        </tr>
      `;
    }

    function renderIqacTab(tabKey) {
      if (tabKey === 'minutes') {
        const minRows = (COLLEGE.iqacMinutesRows || []).map((r) => `
          <tr>
            <td><strong>${escapeHtml(r.meeting)}</strong></td>
            <td>${escapeHtml(r.date)}</td>
            <td style="display:flex; flex-wrap:wrap; gap:0.5rem;">
              <button type="button" class="btn-card-action pdf-preview-trigger" data-pdf="${escapeHtml(r.file)}" data-title="IQAC Meeting ${escapeHtml(r.meeting)} (${escapeHtml(r.date)})" data-cat="IQAC Minutes">Preview →</button>
              <a href="${encodeURI(r.file)}" download class="btn-card-action btn-card-action--teal">Download ↗</a>
            </td>
          </tr>
        `).join('');
        const atrRows = (COLLEGE.iqacAtrRows || []).map((r) => docRowHtml(`Action Taken Report (${r.year})`, r.file, 'IQAC Action Taken')).join('');
        iqacTabContent.innerHTML = `
          <h2 class="editorial-h2" style="color:var(--navy); margin-bottom:1rem;">IQAC Meeting Minutes</h2>
          <div class="data-table-wrap" style="margin-bottom:2rem;">
            <table class="sm-table">
              <thead><tr><th>Meeting Number</th><th>Meeting Date</th><th>Document</th></tr></thead>
              <tbody>${minRows}</tbody>
            </table>
          </div>
          <h2 class="editorial-h2" style="color:var(--crimson); margin-bottom:1rem;">IQAC Action Taken Report</h2>
          <div class="data-table-wrap">
            <table class="sm-table">
              <thead><tr><th>Year</th><th>Archived Path</th><th>Document</th></tr></thead>
              <tbody>${atrRows}</tbody>
            </table>
          </div>
        `;
      } else if (tabKey === 'aqar') {
        const rows = (COLLEGE.aqarPdfs || []).map((a) => docRowHtml(`AQAR Session ${a.year}`, a.url, 'AQAR')).join('');
        iqacTabContent.innerHTML = `
          <h2 class="editorial-h2" style="color:var(--navy); margin-bottom:1rem;">Annual Quality Assurance Reports (AQAR)</h2>
          <div class="data-table-wrap">
            <table class="sm-table">
              <thead><tr><th>AQAR Session</th><th>Archived Path</th><th>Document</th></tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        `;
      } else if (tabKey === 'aishe') {
        const rows = (COLLEGE.aishePdfs || []).map((a) => docRowHtml(`AISHE Report ${a.year}`, a.url, 'AISHE')).join('');
        iqacTabContent.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.75rem; margin-bottom:1rem;">
            <h2 class="editorial-h2" style="color:var(--navy);">AISHE Submissions</h2>
            <a href="aishe.html" class="btn-navy">Open Dedicated AISHE Page →</a>
          </div>
          <div class="data-table-wrap">
            <table class="sm-table">
              <thead><tr><th>Year</th><th>Archived Path</th><th>Document</th></tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        `;
      } else if (tabKey === 'iiqa') {
        const rows = (COLLEGE.iiqaPdfs || []).map((x) => docRowHtml(x.label, x.file, 'IIQA')).join('');
        iqacTabContent.innerHTML = `
          <h2 class="editorial-h2" style="color:var(--navy); margin-bottom:1rem;">Institutional Information for Quality Assessment (IIQA)</h2>
          <div class="data-table-wrap">
            <table class="sm-table">
              <thead><tr><th>Document Name</th><th>Archived Path</th><th>Document</th></tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        `;
      } else if (tabKey === 'calendar') {
        const rows = (COLLEGE.academicCalendars || []).map((x) => docRowHtml(`Academic Calendar ${x.label}`, x.file, 'Academic Calendar')).join('');
        iqacTabContent.innerHTML = `
          <h2 class="editorial-h2" style="color:var(--navy); margin-bottom:1rem;">Academic Calendars</h2>
          <div class="data-table-wrap">
            <table class="sm-table">
              <thead><tr><th>Year</th><th>Archived Path</th><th>Document</th></tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        `;
      } else if (tabKey === 'feedback') {
        const rows = (COLLEGE.feedbackPdfs || []).map((x) => docRowHtml(`Student & Stakeholder Feedback (${x.label})`, x.file, 'Feedback')).join('');
        iqacTabContent.innerHTML = `
          <h2 class="editorial-h2" style="color:var(--navy); margin-bottom:1rem;">Feedback Analysis Reports</h2>
          <div class="data-table-wrap">
            <table class="sm-table">
              <thead><tr><th>Year</th><th>Archived Path</th><th>Document</th></tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        `;
      } else if (tabKey === 'mou') {
        iqacTabContent.innerHTML = `
          <h2 class="editorial-h2" style="color:var(--navy); margin-bottom:1rem;">Memorandum of Understanding (MOU)</h2>
          <div class="info-card">
            <div>
              <span class="badge-pill">IQAC / MOU</span>
              <h3 style="margin-top:0.6rem; margin-bottom:0.5rem;">Institutional Collaborations &amp; MOUs</h3>
              <iframe src="IQAC/MOU/MOU-2026.pdf" title="Institutional MOU 2026" style="width:100%; height:480px; border:1px solid var(--border-light); border-radius:10px; background:#fff;"></iframe>
            </div>
            <div style="margin-top:0.75rem;">
              <a href="IQAC/MOU/MOU-2026.pdf" download class="btn-navy">Download MOU PDF ↗</a>
            </div>
          </div>
        `;
      } else if (tabKey === 'committee') {
        const rows = (COLLEGE.iqacCommittee || []).map((m) => `<tr><td>${escapeHtml(m.sl)}</td><td><strong>${escapeHtml(m.name)}</strong></td><td>${escapeHtml(m.role)}</td></tr>`).join('');
        iqacTabContent.innerHTML = `
          <h2 class="editorial-h2" style="color:var(--navy); margin-bottom:1rem;">IQAC Committee Composition</h2>
          <div class="data-table-wrap">
            <table class="sm-table">
              <thead><tr><th>Sl. No.</th><th>Member Name</th><th>Designation / Role</th></tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        `;
      }
      bindDynamicPdfTriggers(iqacTabContent);
    }

    iqacTabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        iqacTabs.forEach((b) => b.classList.toggle('active', b === btn));
        renderIqacTab(btn.dataset.iqacTab);
      });
    });

    const iqacHash = window.location.hash.replace('#', '');
    const initTab = ['minutes', 'aqar', 'aishe', 'iiqa', 'calendar', 'feedback', 'mou', 'committee'].includes(iqacHash) ? iqacHash : 'minutes';
    iqacTabs.forEach((b) => b.classList.toggle('active', b.dataset.iqacTab === initTab));
    renderIqacTab(initTab);
  }

  /* ---------- Admissions Fee Tables (admissions.html) ---------- */
  const feesHonoursTableBody = document.getElementById('feesHonoursTableBody');
  const feesGeneralTableBody = document.getElementById('feesGeneralTableBody');
  if (feesHonoursTableBody && COLLEGE.feesHonours && COLLEGE.feesHonours.length) {
    feesHonoursTableBody.innerHTML = COLLEGE.feesHonours.map((f) => `<tr><td><strong>${escapeHtml(f.stream)}</strong></td><td>${escapeHtml(f.course)}</td><td>${escapeHtml(f.combination)}</td><td><strong>${escapeHtml(f.fee)}</strong></td></tr>`).join('');
  }
  if (feesGeneralTableBody && COLLEGE.feesGeneral && COLLEGE.feesGeneral.length) {
    feesGeneralTableBody.innerHTML = COLLEGE.feesGeneral.map((f) => `<tr><td><strong>${escapeHtml(f.stream)}</strong></td><td>${escapeHtml(f.course)}</td><td>${escapeHtml(f.combination)}</td><td><strong>${escapeHtml(f.fee)}</strong></td></tr>`).join('');
  }

  /* ---------- Eligibility & Intake Capacity Tabs (eligibility.html) ---------- */
  const eligTabBtns = Array.from(document.querySelectorAll('[data-elig-tab]'));
  const eligPanelElig = document.getElementById('eligTabPanelEligibility');
  const eligPanelIntake = document.getElementById('eligTabPanelIntake');
  if (eligTabBtns.length && eligPanelElig && eligPanelIntake) {
    eligTabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.eligTab;
        eligTabBtns.forEach((b) => b.classList.toggle('active', b === btn));
        eligPanelElig.style.display = key === 'eligibility' ? '' : 'none';
        eligPanelIntake.style.display = key === 'intake' ? '' : 'none';
      });
    });
  }

  /* ---------- Routine Table (routine.html - simple layout matching cu-circular-rules.html) ---------- */
  const routineTableBody = document.getElementById('routineTableBody');
  if (routineTableBody && COLLEGE.routines.length) {
    routineTableBody.innerHTML = COLLEGE.routines.map((r) => `
      <tr>
        <td><strong>${escapeHtml(r.title)}</strong></td>
        <td style="display:flex; flex-wrap:wrap; gap:0.5rem;">
          <button type="button" class="btn-card-action pdf-preview-trigger" data-pdf="${escapeHtml(r.file)}" data-title="${escapeHtml(r.title)}" data-cat="Class Routine">Preview →</button>
          <a href="${encodeURI(r.file)}" download class="btn-card-action btn-card-action--teal">Download ↗</a>
        </td>
      </tr>
    `).join('');
    bindDynamicPdfTriggers(routineTableBody);
  }

  /* ---------- Campus & Alumni Gallery (gallery.html) ---------- */
  const galleryGrid = document.getElementById('galleryGrid');
  const galleryFilterBtns = Array.from(document.querySelectorAll('[data-gallery-filter]'));
  const gallerySearchInput = document.getElementById('gallerySearchInput');
  if (galleryGrid) {
    const campusAlbum = [
      { kind: 'campus', title: 'Campus Architecture & Courtyard', date: 'Sonarpur Campus', cover: 'assets/images/hero-campus.jpg', images: ['assets/images/hero-campus.jpg', 'assets/images/classroom-seminar.jpg', 'assets/images/library-study.jpg'] },
      { kind: 'campus', title: 'Science Laboratories & Computing', date: 'Academic Block', cover: 'assets/images/science-lab.jpg', images: ['assets/images/science-lab.jpg', 'assets/images/sports-day.jpg', 'assets/images/campus-culture.jpg'] }
    ];
    let gFilter = 'all';
    let gQuery = '';

    function renderGallery() {
      const allAlbums = [
        ...campusAlbum,
        ...DATA.events.map((e) => ({ ...e, kind: 'events' })),
        ...DATA.achievements.map((a) => ({ ...a, kind: 'achievements', title: formatDisplayTitle(a.title) }))
      ];
      const q = gQuery.trim().toLowerCase();
      const items = allAlbums.filter((a) => (gFilter === 'all' || a.kind === gFilter) && (!q || a.title.toLowerCase().includes(q)));
      galleryGrid.innerHTML = items.length
        ? items.map((a) => `
            <article class="info-card">
              <div>
                <div class="card-thumb"><img ${mediaSrcHtmlAttr(a.cover)} alt="${escapeHtml(a.title)}" loading="lazy"></div>
                <span class="badge-pill">${escapeHtml(a.date || a.kind)} • ${(a.images || []).length} Photo(s)</span>
                <h3 style="margin-top:0.6rem; margin-bottom:0.6rem;">${escapeHtml(a.title)}</h3>
              </div>
              <button type="button" class="btn-card-action gallery-open-btn" data-gidx="${allAlbums.indexOf(a)}">View Photos →</button>
            </article>
          `).join('')
        : '<div class="info-card" style="grid-column:1/-1;"><p>No albums match your filter.</p></div>';
      hydrateIdbMedia(galleryGrid);

      galleryGrid.querySelectorAll('.gallery-open-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = allAlbums[Number(btn.dataset.gidx)];
          if (item) openMediaGallery(item, item.kind === 'achievements' ? 'Staff Achievement' : 'Campus & Event Gallery', 'college-events.html', 'College Events →');
        });
      });
    }

    galleryFilterBtns.forEach((b) => {
      b.addEventListener('click', () => {
        gFilter = b.dataset.galleryFilter;
        galleryFilterBtns.forEach((x) => x.classList.toggle('active', x === b));
        renderGallery();
      });
    });
    if (gallerySearchInput) gallerySearchInput.addEventListener('input', (e) => { gQuery = e.target.value; renderGallery(); });
    renderGallery();
    dataRefreshListeners.push(renderGallery);
  }

  syncFromBackendDb();

  /* ---------- Contact Form ---------- */
  const contactForm = document.getElementById('contactForm');
  const contactStatus = document.getElementById('contactStatus');

  if (contactForm && contactStatus) {
    contactForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('inqName').value.trim();
      const topic = document.getElementById('inqTopic').value;
      contactStatus.textContent = `Thank you, ${name}. Your ${topic} inquiry has been noted. For immediate office assistance, call (033) 2434 6987 during college hours.`;
      contactStatus.classList.add('show');
      contactForm.reset();
    });
  }

  /* ---------- NSOU Interactive 10-Menu Reader ---------- */
  const nsouGrid = document.getElementById('nsouMenuGrid');
  const nsouPanel = document.getElementById('nsouReaderPanel');

  if (nsouGrid && nsouPanel) {
    const NSOU_SECTIONS = {
      committee: {
        title: '01. NSOU Learner’s Support Centre Committee',
        html: `
          <p>The NSOU Learner’s Support Centre Committee functions as the coordinating body for the effective administration and academic support of NSOU learners associated with Sonarpur Mahavidyalaya. It coordinates academic activities, counselling/classes, examination arrangements, university notices, and assignment-related services.</p>
          <ul class="nsou-reader-list">
            <li><strong>Coordinator:</strong> Dr. Sharadindu Roy, Associate Professor, Department of Computer Science</li>
            <li><strong>Member:</strong> Arnab Majhi, Assistant Professor, Department of Physiology</li>
            <li><strong>Member:</strong> Abdul Mojaffar Mondal, Assistant Professor, Department of History</li>
            <li><strong>Member:</strong> Mahuya Patra Purkait, Assistant Professor, Department of Zoology</li>
            <li><strong>Administrative / Support Staff:</strong> Avijit Mondal &amp; Rakesh Haldar</li>
          </ul>
          <p style="font-size:0.88rem; color:var(--ink-muted);">Note: Names and designations may be updated as per the latest official constitution of the Learner’s Support Centre.</p>
        `
      },
      about: {
        title: '02. About Learner’s Support Centre',
        html: `
          <p>Established in 1998, the NSOU Learner’s Support Centre at Sonarpur Mahavidyalaya bridges open/distance learning and direct academic interaction by guiding students throughout their academic journey.</p>
          <h4 style="margin-top:1rem; color:#3d266a;">Major Objectives</h4>
          <ul class="nsou-reader-list">
            <li>Provide accessible academic support and guidance to enrolled NSOU learners.</li>
            <li>Facilitate weekend counselling sessions and classes per NSOU schedules.</li>
            <li>Communicate important University and Study Centre notices on time.</li>
            <li>Assist students with assignments, examinations, and result information.</li>
            <li>Create a learner-friendly environment encouraging regular faculty interaction.</li>
          </ul>
        `
      },
      courses: {
        title: '03. UG and PG Courses Offered',
        html: `
          <p>The Centre provides academic support for approved Undergraduate (UG) and Postgraduate (PG) programmes of Netaji Subhas Open University:</p>
          <div class="split-2" style="margin-top:1rem; gap:1.25rem;">
            <div style="background:#f7f5fc; padding:1.1rem; border-radius:12px;">
              <h4 style="color:#3d266a; margin-bottom:0.5rem;">Undergraduate (UG) Programmes</h4>
              <ul class="nsou-reader-list">
                <li>UG Programme in English</li>
                <li>UG Programme in Bengali</li>
                <li>UG Programme in History</li>
                <li>UG Programme in Political Science</li>
                <li>UG Programme in Mathematics</li>
                <li>UG Programme in Geography</li>
                <li>UG Programme in Commerce</li>
                <li>UG Programme in BLIS (Library &amp; Information Sciences)</li>
              </ul>
            </div>
            <div style="background:#f7f5fc; padding:1.1rem; border-radius:12px;">
              <h4 style="color:#3d266a; margin-bottom:0.5rem;">Postgraduate (PG) Programmes</h4>
              <ul class="nsou-reader-list">
                <li>PG in Bengali, English &amp; English Language Teaching (PGELT)</li>
                <li>PG in History, Political Science &amp; Public Administration</li>
                <li>PG in Education &amp; Master of Social Work (PGMSW)</li>
                <li>PG in Mathematics &amp; Commerce</li>
                <li>PG in MLIS (Library &amp; Information Sciences)</li>
              </ul>
            </div>
          </div>
        `
      },
      admission: {
        title: '04. NSOU Admission Guidelines',
        html: `
          <p>Admissions are conducted in accordance with official NSOU notifications for UG and PG open-distance programmes. Prospective learners are advised to follow these steps:</p>
          <ul class="nsou-reader-list">
            <li>Verify programme eligibility criteria and course details from official NSOU notifications.</li>
            <li>Complete the online application within the prescribed admission window.</li>
            <li>Upload/submit required academic documents and retain copies of payment receipts.</li>
            <li>Regularly check Study Centre Notices for document verification dates at Sonarpur Mahavidyalaya.</li>
          </ul>
          <a href="https://wbnsou.ac.in/" target="_blank" rel="noopener" class="nsou-btn" style="margin-top:0.75rem;">Visit Official NSOU Admission Portal ↗</a>
        `
      },
      notices: {
        title: '05. Study Centre Notices',
        html: `
          <p>The Study Centre Notices section provides updates for learners associated with the NSOU Learner’s Support Centre at Sonarpur Mahavidyalaya regarding:</p>
          <ul class="nsou-reader-list">
            <li>Admission &amp; renewal announcements</li>
            <li>Counselling / contact class schedules</li>
            <li>Assignment submission deadlines &amp; instructions</li>
            <li>Examination schedules, admit cards &amp; result updates</li>
          </ul>
          <a href="notices.html" class="nsou-btn" style="margin-top:0.75rem;">Open College Noticeboard →</a>
        `
      },
      counselling: {
        title: '06. Counselling / Classes Routine',
        html: `
          <p>Counselling sessions and weekend contact classes are organized on campus to support learners in their respective NSOU subjects. Please check the routine at the Study Centre noticeboard for:</p>
          <ul class="nsou-reader-list">
            <li>Programme &amp; Course/Paper details</li>
            <li>Date, Day &amp; Time (typically weekends: Saturday &amp; Sunday)</li>
            <li>Assigned Room / Venue &amp; Subject Counsellor</li>
          </ul>
        `
      },
      examination: {
        title: '07. Examination Support',
        html: `
          <p>The Learner’s Support Centre assists students with essential NSOU examination updates and procedures:</p>
          <ul class="nsou-reader-list">
            <li>Examination notifications and term-end schedules</li>
            <li>Exam form submission guidelines and centre instructions</li>
            <li>Admit card collection updates and assignment prerequisites</li>
          </ul>
        `
      },
      results: {
        title: '08. Examination Results',
        html: `
          <p>Learners can track UG, PG, and semester/year-wise result notifications issued by Netaji Subhas Open University. Keep your enrolment and registration details ready while checking results on the official portal.</p>
          <a href="https://wbnsou.ac.in/" target="_blank" rel="noopener" class="nsou-btn" style="margin-top:0.75rem;">Official NSOU Result Portal ↗</a>
        `
      },
      assignments: {
        title: '09. Assignments',
        html: `
          <p>Assignments form a core evaluation component in open and distance learning. Learners must follow University guidelines carefully:</p>
          <ul class="nsou-reader-list">
            <li>Check programme/course-wise assignment questions and submission mode.</li>
            <li>Complete and submit assignments strictly before the notified deadline.</li>
            <li>Always retain a copy or official proof of assignment submission for future reference.</li>
          </ul>
        `
      },
      contact: {
        title: '10. Contact NSOU Learner’s Support Centre',
        html: `
          <p>For enquiries regarding admission, counselling, assignments, or examinations, contact the NSOU Learner’s Support Centre at Sonarpur Mahavidyalaya during designated working hours:</p>
          <ul class="nsou-reader-list">
            <li><strong>Phone:</strong> <a href="tel:03324340216" style="color:#e6332d; font-weight:700;">033-24340216</a></li>
            <li><strong>Email:</strong> <a href="mailto:nsoustudysonarpu@gmail.com" style="color:#e6332d; font-weight:700;">nsoustudysonarpu@gmail.com</a></li>
            <li><strong>Saturday Hours:</strong> 2:00 PM – 5:00 PM</li>
            <li><strong>Sunday Hours:</strong> 1:00 PM – 4:00 PM</li>
          </ul>
          <p style="font-size:0.88rem; color:var(--ink-muted);">When emailing, please mention your full name, programme, enrolment/registration number, and contact number.</p>
        `
      }
    };

    function showNsouSection(key, scrollToPanel) {
      const sec = NSOU_SECTIONS[key] || NSOU_SECTIONS.committee;
      nsouPanel.innerHTML = `<h2>${sec.title}</h2>${sec.html}`;
      nsouGrid.querySelectorAll('.nsou-menu-card').forEach((card) => {
        card.classList.toggle('active', card.dataset.nsouKey === key);
      });
      if (scrollToPanel) {
        nsouPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }

    nsouGrid.querySelectorAll('[data-nsou-trigger]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        showNsouSection(btn.dataset.nsouTrigger, true);
      });
    });

    nsouGrid.querySelectorAll('.nsou-menu-card').forEach((card) => {
      card.addEventListener('click', () => {
        showNsouSection(card.dataset.nsouKey, true);
      });
    });

    showNsouSection('committee', false);
  }

  /* ---------- Footer Visitor Counter (Persisted Across Pages) ---------- */
  const footerContainer = document.querySelector('.site-footer .container');
  if (footerContainer) {
    const STORE_KEY = 'sm_visitor_stats_v1';
    const SESS_KEY = 'sm_visitor_counted';
    let stats = { total: 110595, today: 286, yesterday: 590, week: 4911, dayStamp: '' };
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      if (saved && typeof saved.total === 'number') stats = saved;
    } catch (e) {}

    const todayKey = new Date().toISOString().slice(0, 10);
    if (stats.dayStamp && stats.dayStamp !== todayKey) {
      stats.yesterday = stats.today;
      stats.today = 1;
      stats.dayStamp = todayKey;
    } else if (!stats.dayStamp) {
      stats.dayStamp = todayKey;
    }

    if (!sessionStorage.getItem(SESS_KEY)) {
      stats.total += 1;
      stats.today += 1;
      stats.week += 1;
      sessionStorage.setItem(SESS_KEY, '1');
      try { localStorage.setItem(STORE_KEY, JSON.stringify(stats)); } catch (e) {}
    }

    const digitHtml = String(stats.total).split('').map((d) => `<span class="visitor-digit">${d}</span>`).join('');
    const counterEl = document.createElement('div');
    counterEl.className = 'visitor-counter-wrap';
    counterEl.setAttribute('aria-label', 'Website Visitor Counter');
    counterEl.innerHTML = `
      <div class="visitor-digits-row">
        <span class="visitor-label">Our Visitor</span>
        <div class="visitor-digits">${digitHtml}</div>
      </div>
      <div class="visitor-meta-pills">
        <span>Users Today: <strong>${stats.today}</strong></span>
        <span>Yesterday: <strong>${stats.yesterday}</strong></span>
        <span>Last 7 Days: <strong>${stats.week}</strong></span>
      </div>
    `;
    const bottomBar = footerContainer.querySelector('.footer-bottom');
    if (bottomBar) {
      footerContainer.insertBefore(counterEl, bottomBar);
    } else {
      footerContainer.appendChild(counterEl);
    }
  }

  /* ---------- Trained Floating Campus Chatbot ---------- */
  (function initChatbot() {
    const fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'chatbot-fab';
    fab.id = 'chatbotFab';
    fab.setAttribute('aria-label', 'Open Campus Help Chatbot');
    fab.innerHTML = `💬<span class="chatbot-fab-badge">AI</span>`;

    const win = document.createElement('section');
    win.className = 'chatbot-window';
    win.id = 'chatbotWindow';
    win.setAttribute('aria-label', 'Sonarpur Mahavidyalaya Campus Assistant');
    win.innerHTML = `
      <div class="chatbot-header">
        <div class="chatbot-header-info">
          <img src="logo-transparent-768x768.webp" alt="" class="chatbot-avatar">
          <div>
            <h4>Sonarpur Campus Assistant</h4>
            <span>Ask about courses, notices, NSOU, NCC &amp; fees</span>
          </div>
        </div>
        <button type="button" class="chatbot-close" id="chatbotClose" aria-label="Close chatbot">✕</button>
      </div>
      <div class="chatbot-messages" id="chatMessages">
        <div class="chat-msg chat-msg--bot">
          Hello! Welcome to <strong>Sonarpur Mahavidyalaya</strong> (Est. 1985). Ask me anything about <strong>Admissions, Eligibility, Subject Combinations, Notices, NSOU, NCC, Scholarships, or Campus Contacts</strong>!
        </div>
      </div>
      <div class="chatbot-chips" id="chatChips">
        <button type="button" class="chat-chip" data-q="Latest notices">Latest Notices</button>
        <button type="button" class="chat-chip" data-q="Eligibility and seats">Eligibility &amp; Seats</button>
        <button type="button" class="chat-chip" data-q="NSOU courses and timing">NSOU Centre</button>
        <button type="button" class="chat-chip" data-q="NCC details">NCC Unit</button>
        <button type="button" class="chat-chip" data-q="Scholarships">Scholarships</button>
        <button type="button" class="chat-chip" data-q="Contact and address">Contact</button>
      </div>
      <form class="chatbot-input-row" id="chatForm">
        <input type="text" id="chatInput" placeholder="Ask a question..." autocomplete="off" aria-label="Ask campus assistant">
        <button type="submit">Send</button>
      </form>
    `;

    document.body.appendChild(fab);
    document.body.appendChild(win);

    const msgsEl = document.getElementById('chatMessages');
    const inputEl = document.getElementById('chatInput');

    function appendMsg(html, isUser) {
      const div = document.createElement('div');
      div.className = `chat-msg ${isUser ? 'chat-msg--user' : 'chat-msg--bot'}`;
      if (isUser) {
        div.textContent = html;
      } else {
        div.innerHTML = html;
      }
      msgsEl.appendChild(div);
      msgsEl.scrollTop = msgsEl.scrollHeight;
    }

    function getBotReply(raw) {
      const q = raw.toLowerCase();

      // 1. Specific Subject / Intake / Eligibility queries
      const subjectFacts = [
        { k: /bengali/i, ans: '<strong>B.A. Bengali Honours (4 Years):</strong> Intake <strong>150</strong>. Eligibility: 55% in Bengali OR 50% Top-4 &amp; 45% in Bengali (Reserved: 40%). Combinations: Education + History OR Pol. Science + Philosophy. See <a href="eligibility.html">Eligibility</a> &amp; <a href="courses-offered.html">Courses Offered</a>.' },
        { k: /english/i, ans: '<strong>B.A. English Honours (4 Years):</strong> Intake <strong>78</strong>. Eligibility: 55% in English OR 50% Top-4 &amp; 45% in English (Reserved: 40%). Combinations: History + Education/Pol. Science. See <a href="eligibility.html">Eligibility</a>.' },
        { k: /history/i, ans: '<strong>B.A. History Honours (4 Years):</strong> Intake <strong>126</strong>. Eligibility: 55% in History OR 50% Top-4 &amp; 45% in History (Reserved: 40%). See <a href="courses-offered.html">Subject Combinations</a>.' },
        { k: /computer/i, ans: '<strong>B.Sc. Computer Science Honours (4 Years):</strong> Intake <strong>23</strong>. Eligibility: 55% in Computer Science OR 50% Top-4 &amp; 45% in Computer Science. Minor combination: Mathematics &amp; Physics. See <a href="eligibility.html">Eligibility</a>.' },
        { k: /math/i, ans: '<strong>B.Sc. Mathematics Honours (4 Years):</strong> Intake <strong>18</strong>. Eligibility: 55% in Mathematics OR 50% Top-4 &amp; 45% in Math. Combination: Computer Science &amp; Physics.' },
        { k: /physiology|zoology|botany/i, ans: '<strong>Life Sciences Honours (Physiology: 33 seats, Zoology: 12, Botany: 12):</strong> Eligibility requires 55% in Biology OR 50% Top-4 &amp; 45% in Biology (Reserved: 40%). See <a href="eligibility.html">Eligibility Criteria</a>.' },
        { k: /b\.?com|commerce|account/i, ans: '<strong>B.Com. Accounting &amp; Finance Honours (Intake: 92) &amp; General (Intake: 92):</strong> Eligibility: 55% in Accountancy/Business/Economics/Math OR 50% Top-4 &amp; 45% in related subject. See <a href="courses-offered.html">Courses Offered</a>.' },
        { k: /geography|philosophy|education|political/i, ans: '<strong>Arts Honours Intakes:</strong> Philosophy (88), Geography (73), Political Science (67), Education (37). Standard Unreserved eligibility: 55% in subject OR 50% Top-4 &amp; 45% in subject. Check <a href="eligibility.html">full Eligibility table</a>.' }
      ];
      for (const s of subjectFacts) {
        if (s.k.test(q) && !/nsou|notice|exam/i.test(q)) return s.ans;
      }

      // 2. NSOU
      if (/nsou|open university|distance|sharadindu|blis|mlis|counselling|assignment/i.test(q)) {
        return '<strong>NSOU Learner’s Support Centre (Est. 1998):</strong> Coordinator: <strong>Dr. Sharadindu Roy</strong>. Offers 8 UG programmes (incl. BLIS) &amp; 11 PG programmes (incl. MLIS, PGMSW, PGELT).<br>📞 <strong>033-24340216</strong> | ✉️ <strong>nsoustudysonarpu@gmail.com</strong><br>Hours: Sat 2–5 PM, Sun 1–4 PM. <a href="nsou.html">Explore NSOU Page →</a>';
      }

      // 3. NCC
      if (/ncc|cadet|tulilekha|battalion/i.test(q)) {
        return '<strong>NCC Unit (Girls):</strong> Launched from 2026–27 under <strong>1st Bengal Girls’ Battalion</strong> (Kolkata Group ‘C’), led by <strong>CTO Prof. Tulilekha Sil</strong>. Download enrollment forms &amp; cadet lists on the <a href="ncc.html">NCC Page →</a>';
      }

      // 4. Notices / Exams / Admit Card / Registration
      if (/notice|circular|exam|admit|registration|form|semester|result|routine/i.test(q)) {
        const keywords = q.split(/\s+/).filter((w) => w.length > 3 && !/notice|latest|what|about|tell|show/i.test(w));
        let matches = DATA.notices.filter((n) => keywords.some((kw) => n.title.toLowerCase().includes(kw)));
        if (!matches.length) matches = DATA.notices.slice(0, 3);
        const list = matches.slice(0, 3).map((n) => `• <strong>${escapeHtml(n.dateRaw)}:</strong> ${escapeHtml(n.title)} ${n.file ? `(<a href="${encodeURI(n.file)}" target="_blank" rel="noopener">PDF</a>)` : ''}`).join('<br>');
        return `Here are the latest matching notices:<br>${list}<br><a href="notices.html">View All Notices →</a>`;
      }

      // 5. Eligibility / Admission / Intake / Course Offered
      if (/eligib|seat|intake|admission|apply|course|subject|combination|cutoff/i.test(q)) {
        return 'We offer 4-Year Honours &amp; 3-Year Multidisciplinary courses affiliated to the <strong>University of Calcutta (CCF)</strong>:<br>• <a href="eligibility.html">Intake &amp; Eligibility Criteria</a> (16 Honours &amp; General programmes)<br>• <a href="courses-offered.html">Major / Minor Subject Combinations</a><br>• <a href="admissions.html">Admissions 2026–27 Guide</a>';
      }

      // 6. Calendar & Holidays
      if (/calendar|holiday|recess|vacation|puja/i.test(q)) {
        return 'You can check the <a href="Documents/UG-AC-26-27.pdf" target="_blank" rel="noopener">Academic Calendar 2026–27 (PDF)</a> and the full 42-day <a href="holidays.html">List of Holidays &amp; Recess</a> anytime from the <a href="student-dashboard.html">Student Dashboard</a>.';
      }

      // 7. Safety / Zero Tolerance / MANAS / Anti-Ragging
      if (/safety|ragging|manas|drug|zero tolerance|icc|complaint/i.test(q)) {
        return 'Sonarpur Mahavidyalaya enforces a strict <strong>Ragging-Free &amp; Drug-Free Campus</strong>:<br>• <a href="Documents/Zero-Tolerance-Policy-and-Safety-Measures.pdf" target="_blank" rel="noopener">Zero Tolerance Policy (PDF)</a><br>• <a href="Documents/MANAS-Portal.pdf" target="_blank" rel="noopener">MANAS Awareness Info (PDF)</a><br>• <a href="Documents/College-Policy-on-Drug-Free-Campus.pdf" target="_blank" rel="noopener">Drug-Free Campus Policy (PDF)</a>';
      }

      // 8. Scholarships
      if (/scholar|svmcm|kanyashree|aikyashree|vivekananda|fee|aid/i.test(q)) {
        return 'Our Scholarship Cell assists eligible students with <strong>Swami Vivekananda Merit-Cum-Means (SVMCM)</strong>, <strong>Kanyashree Prakalpa (K2)</strong>, and <strong>Aikyashree Post-Matric</strong> scholarships. <a href="admissions.html#scholarships">View Scholarship Details →</a>';
      }

      // 9. Events & Staff Achievements
      if (/event|sport|seminar|seva|adda|festival/i.test(q)) {
        const topEv = DATA.events.slice(0, 2).map((e) => `• ${escapeHtml(e.title)} (${e.date || '2026'})`).join('<br>');
        return `Recent College Events (41 archived):<br>${topEv}<br><a href="college-events.html">Explore All College Events →</a>`;
      }
      if (/staff|achievement|award|faculty|teacher|book/i.test(q)) {
        const topAch = DATA.achievements[0];
        return `Latest Faculty Achievement: <strong>${topAch ? escapeHtml(formatDisplayTitle(topAch.title)) : 'Teaching Excellence Award 2026'}</strong>. <a href="staff-achievements.html">View All Staff Achievements →</a>`;
      }

      // 10. Principal, History, About, Contact
      if (/principal|sriparna|about|history|1985|naac|ugc|heritage/i.test(q)) {
        return '<strong>Sonarpur Mahavidyalaya</strong> was founded on <strong>6th September, 1985</strong>, affiliated to the <strong>University of Calcutta</strong>, <strong>NAAC Accredited</strong>, and recognized under UGC 2(f) &amp; 12(B). Principal: <strong>Dr. Sriparna Dutta</strong>. <a href="about.html">Read Our Story →</a>';
      }
      if (/contact|address|phone|call|location|where|reach|office/i.test(q)) {
        return '<strong>Campus Address:</strong> Sahid Biswanath Sarani, P.O. Rajpur, South 24 Parganas – 700149, West Bengal.<br>📞 <strong>Office:</strong> <a href="tel:03324346987">(033) 2434 6987</a><br><a href="contact.html">Open Contact &amp; Inquiry Form →</a>';
      }

      // 11. Greeting or Fallback
      if (/^(hi|hello|hey|namaste|good morning|good afternoon)/i.test(q)) {
        return 'Hello! How can I help you today? You can ask me about <strong>Admissions, Eligibility, Course Combinations, Notices, NSOU, NCC, Holidays, or Contact info</strong>.';
      }

      return 'I can help you with <strong>Admissions &amp; Eligibility</strong>, <strong>Subject Combinations</strong>, <strong>Latest Notices (PDFs)</strong>, <strong>NSOU Study Centre</strong>, <strong>NCC Unit</strong>, <strong>Scholarships</strong>, or <strong>Campus Contact</strong>. Try clicking one of the quick topic chips below!';
    }

    function handleQuery(text) {
      const clean = text.trim();
      if (!clean) return;
      appendMsg(clean, true);
      setTimeout(() => {
        appendMsg(getBotReply(clean), false);
      }, 220);
    }

    fab.addEventListener('click', () => {
      const open = !win.classList.contains('open');
      win.classList.toggle('open', open);
      if (open) inputEl.focus();
    });

    document.getElementById('chatbotClose').addEventListener('click', () => {
      win.classList.remove('open');
    });

    document.getElementById('chatForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const val = inputEl.value;
      inputEl.value = '';
      handleQuery(val);
    });

    document.getElementById('chatChips').querySelectorAll('.chat-chip').forEach((chip) => {
      chip.addEventListener('click', () => handleQuery(chip.dataset.q));
    });
  })();
})();
