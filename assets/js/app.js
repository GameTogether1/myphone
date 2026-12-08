(() => {
  function getPageSize() {
    return currentPlatform === 'psp' || currentPlatform === 'psv' ? 25 : 24;
  }

  const PLATFORM_CONFIG = {
    '3ds': {
      label: '3DS',
      file: 'data/3ds_games.json',
      badge: 'NINTENDO 3DS · ARCHIVE',
      title: '3DS 全量游戏典藏库',
      subtitle: '完整收录海量经典 3DS 游戏，包含高清封面、详尽汉化与版本介绍，点击即可扫码获取夸克网盘资源。',
      hotLabel: '3DS热门游戏',
    },
    nds: {
      label: 'NDS',
      file: 'data/nds_games.json',
      badge: 'NINTENDO DS · DUAL SCREEN ARCHIVE',
      title: 'NDS 全量游戏典藏库',
      subtitle: '完整收录海量经典 NDS 游戏，包含高清封面、详尽汉化与版本介绍，点击即可扫码获取夸克网盘资源。',
      hotLabel: 'NDS热门游戏',
    },
    psp: {
      label: 'PSP',
      file: 'data/psp_games.json',
      badge: 'PLAYSTATION PORTABLE · ARCHIVE',
      title: 'PSP 全量游戏典藏库',
      subtitle: '完整收录海量经典 PSP 游戏，包含高清封面、详尽汉化与版本介绍，点击即可扫码获取夸克网盘资源。',
      hotLabel: 'PSP必玩游戏',
    },
    psv: {
      label: 'PSV',
      file: 'data/psv_games.json',
      badge: 'PLAYSTATION VITA · ARCHIVE',
      title: 'PSV 全量游戏典藏库',
      subtitle: '完整收录海量经典 PSV 游戏，包含高清封面、详尽汉化与版本介绍，点击即可扫码获取夸克网盘资源。',
      hotLabel: 'PSV热门游戏',
    },
    wiiu: {
      label: 'WiiU',
      file: 'data/wiiu_games.json',
      badge: 'NINTENDO WII U · ARCHIVE',
      title: 'WiiU 全量游戏典藏库',
      subtitle: '完整收录海量经典 WiiU 游戏，包含高清封面、详尽汉化与版本介绍，点击即可扫码获取夸克网盘资源。',
      hotLabel: 'WiiU热门游戏',
    },
  };

  const platformCache = {};
  let currentPlatform = 'nds';
  let allGames = [];
  let filteredGames = [];
  let currentPage = 1;
  let currentFilter = 'all';
  let currentSort = 'default';
  let currentQuery = '';
  let currentView = 'grid';
  let activeModalGame = null;

  const els = {
    gamesContainer: document.getElementById('gamesContainer'),
    emptyState: document.getElementById('emptyState'),
    pagination: document.getElementById('pagination'),
    searchInput: document.getElementById('searchInput'),
    sortSelect: document.getElementById('sortSelect'),
    resultCount: document.getElementById('resultCount'),
    activeFilterHint: document.getElementById('activeFilterHint'),
    statTotal: document.getElementById('statTotal'),
    brandTitle: document.getElementById('brandTitle'),
    heroBadgeText: document.getElementById('heroBadgeText'),
    heroTitle: document.getElementById('heroTitle'),
    heroSubtitle: document.getElementById('heroSubtitle'),
    hotFilterChip: document.getElementById('hotFilterChip'),
    navPlatformLinks: document.querySelectorAll('.main-nav .nav-link[data-platform]'),
    randomGameBtn: document.getElementById('randomGameBtn'),
    resetFiltersBtn: document.getElementById('resetFiltersBtn'),
    brandHome: document.getElementById('brandHome'),
    filterChips: document.querySelectorAll('.filter-chips .chip'),
    viewBtns: document.querySelectorAll('.view-toggle .view-btn'),

    // Modal
    modal: document.getElementById('detailModal'),
    modalCloseBtn: document.getElementById('modalCloseBtn'),
    modalCover: document.getElementById('modalCover'),
    modalHotBadge: document.getElementById('modalHotBadge'),
    modalTags: document.getElementById('modalTags'),
    modalTitle: document.getElementById('modalTitle'),
    modalDescription: document.getElementById('modalDescription'),
    modalDate: document.getElementById('modalDate'),
    modalSize: document.getElementById('modalSize'),
    modalQuarkPanel: document.getElementById('modalQuarkPanel'),
    modalQrWrap: document.getElementById('modalQrWrap'),
    modalQrCanvas: document.getElementById('modalQrCanvas'),
    modalQrLocked: document.getElementById('modalQrLocked'),
    modalQrLockTip: document.getElementById('modalQrLockTip'),
    modalUnlockQrBtn: document.getElementById('modalUnlockQrBtn'),

    // Standalone QR Popup Modal
    qrPopupModal: document.getElementById('qrPopupModal'),
    qrPopupCloseBtn: document.getElementById('qrPopupCloseBtn'),
    qrPopupTitle: document.getElementById('qrPopupTitle'),
    qrPopupCanvas: document.getElementById('qrPopupCanvas'),
  };

  function cleanTitle(rawTitle) {
    return (rawTitle || '').replace(/^\[(NDS|3DS|PSP|PSV|WiiU|WII)\]\s*/i, '').trim();
  }

  function splitTitle(rawTitle) {
    const cleaned = cleanTitle(rawTitle);
    const parts = cleaned.split('|').map((s) => s.trim()).filter(Boolean);
    if (parts.length <= 1) {
      return { main: cleaned, sub: '' };
    }
    const main = parts[0];
    const nonTagSubs = parts.slice(1).filter((p) => !/^\[[^\]]+\]$/.test(p));
    return {
      main,
      sub: (nonTagSubs.length ? nonTagSubs : parts.slice(1)).join(' | '),
    };
  }

  function extractTags(game) {
    const tags = [];
    const text = `${game.title || ''} ${(game.description || '').slice(0, 220)}`;
    const parenMatches = text.match(/\(([^()]{1,18})\)/g) || [];
    for (const m of parenMatches) {
      const inner = m.slice(1, -1).trim();
      if (
        /^(简|繁|中|日|美|欧|JP|US|EU|CHS|CHT|CN|\d+Mb|\d+GB|.*汉化.*)$/i.test(inner) &&
        !tags.includes(inner)
      ) {
        tags.push(inner);
      }
      if (tags.length >= 4) break;
    }
    return tags;
  }

  function formatDate(iso) {
    if (!iso) return '';
    return iso.slice(0, 10);
  }

  function isChineseGame(game) {
    const text = `${game.title || ''} ${(game.description || '').slice(0, 240)}`;
    return /汉化|简|繁|中文|官译|CHS|CHT/i.test(text);
  }

  function applyFilters() {
    const q = currentQuery.trim().toLowerCase();

    let list = allGames.filter((g) => {
      if (currentFilter === 'hot' && !g.is_hot) return false;
      if (currentFilter === 'cn' && !isChineseGame(g)) return false;
      if (currentFilter === 'quark' && !g.quark_url) return false;

      if (q) {
        const hay = `${g.title || ''} ${g.description || ''}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });

    if (currentSort === 'title-asc') {
      list = [...list].sort((a, b) => cleanTitle(a.title).localeCompare(cleanTitle(b.title), 'zh-Hans-CN'));
    } else if (currentSort === 'hot-first') {
      list = [...list].sort((a, b) => Number(Boolean(b.is_hot)) - Number(Boolean(a.is_hot)));
    } else if (currentSort === 'size-desc') {
      list = [...list].sort((a, b) => (b.size_bytes || 0) - (a.size_bytes || 0));
    } else if (currentSort === 'size-asc') {
      list = [...list].sort((a, b) => (a.size_bytes || 0) - (b.size_bytes || 0));
    }

    const guides = list.filter((g) => g.is_guide);
    const others = list.filter((g) => !g.is_guide);
    filteredGames = [...guides, ...others];
    currentPage = 1;
    render();
  }

  function render() {
    const pageSize = getPageSize();
    const total = filteredGames.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    if (currentPage > totalPages) currentPage = totalPages;

    const startIdx = (currentPage - 1) * pageSize;
    const pageItems = filteredGames.slice(startIdx, startIdx + pageSize);

    const cfg = PLATFORM_CONFIG[currentPlatform] || PLATFORM_CONFIG.nds;
    const gameOnlyTotal = filteredGames.filter((g) => !g.is_guide).length;
    els.resultCount.textContent = `共找到 ${gameOnlyTotal} 款 ${cfg.label} 游戏（第 ${currentPage} / ${totalPages} 页）`;
    const hints = [];
    if (currentFilter !== 'all') {
      const map = { hot: cfg.hotLabel, cn: '中文/汉化', quark: '含夸克资源' };
      hints.push(`筛选：${map[currentFilter]}`);
    }
    if (currentQuery.trim()) hints.push(`关键词：“${currentQuery.trim()}”`);
    els.activeFilterHint.textContent = hints.join(' · ');

    if (total === 0) {
      els.gamesContainer.innerHTML = '';
      els.emptyState.classList.remove('hidden');
      els.pagination.innerHTML = '';
      return;
    }

    els.emptyState.classList.add('hidden');
    const coverClass =
      currentPlatform === 'psp'
        ? ' psp-covers'
        : currentPlatform === 'psv'
        ? ' psv-covers'
        : '';
    els.gamesContainer.className = `games-grid${currentView === 'list' ? ' list-view' : ''}${coverClass}`;

    const frag = document.createDocumentFragment();
    for (const game of pageItems) {
      const card = document.createElement('article');
      card.className = `game-card${game.is_guide ? ' guide-card' : ''}`;
      card.tabIndex = 0;

      const tags = extractTags(game);
      const { main: mainTitle, sub: subTitle } = splitTitle(game.title);
      const tagPillsHtml = game.is_guide
        ? '<span class="tag-pill guide-pill">📖 使用说明</span><span class="tag-pill">置顶必看</span>'
        : [
            game.size_text ? `<span class="tag-pill size-pill">📦 ${escapeHtml(game.size_text)}</span>` : '',
            ...tags.map((t) => `<span class="tag-pill">${escapeHtml(t)}</span>`),
          ]
            .filter(Boolean)
            .join('');

      card.innerHTML = `
        <div class="card-cover">
          <img src="${escapeAttr(game.cover || '')}" alt="${escapeAttr(mainTitle)}" loading="lazy" referrerpolicy="no-referrer" />
          <div class="card-badges">
            ${game.is_guide ? '<span class="badge-guide">📌 置顶必看</span>' : game.is_hot ? '<span class="badge-hot">🔥 热门</span>' : ''}
          </div>
        </div>
        <div class="card-body">
          ${tagPillsHtml ? `<div class="card-tags">${tagPillsHtml}</div>` : ''}
          <h2 class="card-title">${escapeHtml(mainTitle)}</h2>
          ${subTitle ? `<p class="card-subtitle">${escapeHtml(subTitle)}</p>` : ''}
          <div class="card-footer">
            ${
              game.is_guide
                ? '<span class="card-detail-hint">新手必看 · 使用教程</span><span class="card-detail-hint">阅读全文 →</span>'
                : `${
                    game.quark_url
                      ? '<button type="button" class="card-quark-btn">夸克链接</button>'
                      : '<span class="card-detail-hint">暂无夸克资源</span>'
                  }<span class="card-detail-hint">查看详情 →</span>`
            }
          </div>
        </div>
      `;

      const qrBtn = card.querySelector('.card-quark-btn');
      if (qrBtn) {
        qrBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          openQrPopup(game);
        });
      }

      card.addEventListener('click', () => openModal(game));
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openModal(game);
        }
      });

      frag.appendChild(card);
    }

    els.gamesContainer.innerHTML = '';
    els.gamesContainer.appendChild(frag);
    renderPagination(totalPages);
  }

  function renderPagination(totalPages) {
    if (totalPages <= 1) {
      els.pagination.innerHTML = '';
      return;
    }

    const pages = [];
    const addBtn = (label, page, disabled = false, active = false) => {
      const btn = document.createElement('button');
      btn.className = `page-btn${active ? ' active' : ''}`;
      btn.textContent = label;
      btn.disabled = disabled;
      if (!disabled && !active) {
        btn.addEventListener('click', () => {
          currentPage = page;
          render();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        });
      }
      pages.push(btn);
    };

    addBtn('←', currentPage - 1, currentPage === 1);

    const windowSize = 2;
    const nums = new Set([1, totalPages]);
    for (let i = currentPage - windowSize; i <= currentPage + windowSize; i++) {
      if (i >= 1 && i <= totalPages) nums.add(i);
    }
    const sorted = [...nums].sort((a, b) => a - b);

    let prev = 0;
    for (const n of sorted) {
      if (n - prev > 1) {
        const span = document.createElement('span');
        span.textContent = '…';
        span.style.color = 'var(--text-dim)';
        span.style.padding = '0 4px';
        pages.push(span);
      }
      addBtn(String(n), n, false, n === currentPage);
      prev = n;
    }

    addBtn('→', currentPage + 1, currentPage === totalPages);

    els.pagination.innerHTML = '';
    for (const p of pages) els.pagination.appendChild(p);
  }

  function drawQrOnCanvas(canvas, text, size) {
    const qr = window.qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const count = qr.getModuleCount();
    const margin = 2;
    const cell = Math.floor(size / (count + margin * 2));
    const actualSize = cell * (count + margin * 2);
    canvas.width = actualSize;
    canvas.height = actualSize;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, actualSize, actualSize);
    ctx.fillStyle = '#090b10';
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.isDark(r, c)) {
          ctx.fillRect((c + margin) * cell, (r + margin) * cell, cell, cell);
        }
      }
    }
  }

  function getGameKey(game) {
    const idPart = game.id || game.quark_url || cleanTitle(game.title);
    return `myphone:${currentPlatform}:${idPart}`;
  }

  function renderModalQuarkState(game) {
    if (!game || !game.quark_url || typeof window.qrcode !== 'function') {
      els.modalQuarkPanel.classList.add('hidden');
      return;
    }
    els.modalQuarkPanel.classList.remove('hidden');
    const gameKey = getGameKey(game);
    const unlocked = window.gtAuth ? window.gtAuth.isGameUnlocked(gameKey) : true;
    if (unlocked) {
      els.modalQrLocked?.classList.add('hidden');
      els.modalQrWrap.classList.remove('hidden');
      drawQrOnCanvas(els.modalQrCanvas, game.quark_url, 148);
    } else {
      const ctx = els.modalQrCanvas.getContext('2d');
      ctx?.clearRect(0, 0, els.modalQrCanvas.width, els.modalQrCanvas.height);
      els.modalQrWrap.classList.add('hidden');
      els.modalQrLocked?.classList.remove('hidden');
      if (els.modalQrLockTip) {
        const loggedIn = Boolean(window.gtAuth?.getUser());
        els.modalQrLockTip.textContent = loggedIn
          ? '点击获取夸克网盘二维码（非会员每日可免费获取 1 款）'
          : '登录后即可获取夸克网盘二维码';
      }
      if (els.modalUnlockQrBtn) {
        els.modalUnlockQrBtn.disabled = false;
        els.modalUnlockQrBtn.textContent = window.gtAuth?.getUser() ? '获取夸克二维码' : '登录并获取二维码';
      }
    }
  }

  async function openQrPopup(game) {
    if (!game.quark_url) return;
    if (window.gtAuth) {
      const allowed = await window.gtAuth.checkDownloadAccess(getGameKey(game));
      if (!allowed) return;
    }
    els.qrPopupTitle.textContent = cleanTitle(game.title);
    if (typeof window.qrcode === 'function') {
      drawQrOnCanvas(els.qrPopupCanvas, game.quark_url, 200);
    }
    els.qrPopupModal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeQrPopup() {
    els.qrPopupModal.classList.add('hidden');
    const anyOpen = document.querySelector('.modal-backdrop:not(.hidden), .gt-overlay:not(.hidden)');
    if (!anyOpen) {
      document.body.style.overflow = '';
    }
  }

  function openModal(game) {
    activeModalGame = game;
    const displayTitle = cleanTitle(game.title);
    els.modalCover.referrerPolicy = 'no-referrer';
    els.modalCover.src = '';
    els.modalCover.src = game.cover || '';
    els.modalCover.alt = displayTitle;
    els.modalHotBadge.classList.toggle('hidden', !game.is_hot);

    const tags = extractTags(game);
    els.modalTags.innerHTML = tags.map((t) => `<span class="tag-pill">${escapeHtml(t)}</span>`).join('');
    els.modalTitle.textContent = displayTitle;
    els.modalDate.textContent = game.date ? `收录于 ${formatDate(game.date)}` : '';
    els.modalSize.textContent = game.size_text ? `📦 ${game.size_text}` : '';

    const oldToc = els.modal.querySelector('.guide-toc');
    if (oldToc) oldToc.remove();

    if (game.is_guide && Array.isArray(game.guide_sections)) {
      els.modalTags.innerHTML = '<span class="tag-pill guide-pill">📖 使用说明</span><span class="tag-pill">置顶必看</span>';
      els.modalQuarkPanel.classList.add('hidden');

      els.modalDescription.innerHTML = game.guide_sections
        .map((sec, idx) => {
          const blocksHtml = (sec.blocks || [])
            .map((b) =>
              b.type === 'code'
                ? `<pre class="guide-code">${escapeHtml(b.text)}</pre>`
                : `<p class="guide-p">${escapeHtml(b.text)}</p>`
            )
            .join('');
          return `<section class="guide-section" id="guideSec_${idx}"><h3 class="guide-heading">${escapeHtml(sec.heading)}</h3>${blocksHtml}</section>`;
        })
        .join('');
      els.modalDescription.scrollTop = 0;

      const toc = document.createElement('div');
      toc.className = 'guide-toc';
      toc.innerHTML = `<div class="guide-toc-title">📑 章节快速跳转</div>`;
      game.guide_sections.forEach((sec, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'guide-toc-btn';
        btn.textContent = sec.heading;
        btn.addEventListener('click', () => {
          const targetEl = document.getElementById(`guideSec_${idx}`);
          if (targetEl) {
            targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        });
        toc.appendChild(btn);
      });
      els.modalQuarkPanel.parentNode.insertBefore(toc, els.modalQuarkPanel);
    } else {
      // Format description paragraphs cleanly inside scrollable container
      const paras = (game.description || '').split(/\n{2,}/).filter(Boolean);
      els.modalDescription.innerHTML = paras
        .map((p) => {
          const trimmed = p.trim();
          const isHeading = /^[\u{1F300}-\u{1FAFF}📅📚📜🎮🕹️🏆✨💡📖🎯🎵⚙️🛠️🔥⭐]/u.test(trimmed) && trimmed.length <= 36;
          return `<p class="${isHeading ? 'desc-section-title' : ''}">${escapeHtml(trimmed)}</p>`;
        })
        .join('');
      els.modalDescription.scrollTop = 0;

      // Quark Drive QR (gated by membership / daily free quota)
      renderModalQuarkState(game);
    }

    els.modal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeModal() {
    activeModalGame = null;
    els.modal.classList.add('hidden');
    const anyOpen = document.querySelector('.modal-backdrop:not(.hidden), .gt-overlay:not(.hidden)');
    if (!anyOpen) {
      document.body.style.overflow = '';
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function escapeAttr(str) {
    return escapeHtml(str).replace(/'/g, '&#39;');
  }

  async function loadPlatform(platformKey) {
    const key = PLATFORM_CONFIG[platformKey] ? platformKey : 'nds';
    const cfg = PLATFORM_CONFIG[key];
    currentPlatform = key;

    els.navPlatformLinks.forEach((link) => {
      link.classList.toggle('active', link.dataset.platform === key);
    });

    const brandLabel = cfg.label === 'WiiU' ? 'WII' : cfg.label;
    els.brandTitle.textContent = `一块${brandLabel}`;
    document.title = `一块${brandLabel} · 经典掌机游戏典藏库`;

    els.heroBadgeText.textContent = cfg.badge;
    els.heroTitle.textContent = cfg.title;
    els.heroSubtitle.textContent = cfg.subtitle;
    els.hotFilterChip.textContent = `🔥 ${cfg.hotLabel}`;
    els.modalHotBadge.textContent = `🔥 ${cfg.hotLabel}`;

    currentQuery = '';
    currentFilter = 'all';
    currentSort = 'default';
    els.searchInput.value = '';
    els.sortSelect.value = 'default';
    els.filterChips.forEach((c) => c.classList.toggle('active', c.dataset.filter === 'all'));

    if (platformCache[key]) {
      allGames = platformCache[key];
      els.statTotal.textContent = allGames.filter((g) => !g.is_guide).length;
      applyFilters();
      return;
    }

    els.resultCount.textContent = `正在加载 ${cfg.label} 游戏数据...`;
    els.statTotal.textContent = '--';

    try {
      const res = await fetch(cfg.file, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      platformCache[key] = data;
      allGames = data;
      els.statTotal.textContent = allGames.filter((g) => !g.is_guide).length;
      applyFilters();
    } catch (err) {
      allGames = [];
      filteredGames = [];
      els.resultCount.textContent = `加载 ${cfg.file} 失败：${err.message}`;
      els.gamesContainer.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <div class="empty-icon">⏳</div>
          <h3>${cfg.label} 数据尚未就绪</h3>
          <p>请等待后台抓取完成 ${cfg.file} 后刷新页面。</p>
        </div>
      `;
      els.pagination.innerHTML = '';
    }
  }

  function resolvePlatformFromHash() {
    const h = (window.location.hash || '').replace(/^#/, '').toLowerCase();
    if (h === 'wii') return 'wiiu';
    if (PLATFORM_CONFIG[h]) return h;
    return 'nds';
  }

  async function init() {
    els.navPlatformLinks.forEach((link) => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        const target = link.dataset.platform;
        const hashName = target === 'wiiu' ? '#wii' : `#${target}`;
        if (window.location.hash !== hashName) {
          history.replaceState(null, '', hashName);
        }
        loadPlatform(target);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    window.addEventListener('hashchange', () => {
      const p = resolvePlatformFromHash();
      if (p !== currentPlatform) {
        loadPlatform(p);
      }
    });

    await loadPlatform(resolvePlatformFromHash());
  }

  // Event listeners
  let searchTimer;
  els.searchInput.addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      currentQuery = e.target.value;
      applyFilters();
    }, 150);
  });

  els.filterChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      els.filterChips.forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      currentFilter = chip.dataset.filter;
      applyFilters();
    });
  });

  els.sortSelect.addEventListener('change', (e) => {
    currentSort = e.target.value;
    applyFilters();
  });

  els.viewBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      els.viewBtns.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      currentView = btn.dataset.view;
      render();
    });
  });

  els.randomGameBtn.addEventListener('click', () => {
    const rawPool = filteredGames.length ? filteredGames : allGames;
    const pool = rawPool.filter((g) => !g.is_guide);
    if (!pool.length) return;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    openModal(pick);
  });

  els.resetFiltersBtn.addEventListener('click', () => {
    currentQuery = '';
    currentFilter = 'all';
    currentSort = 'default';
    els.searchInput.value = '';
    els.sortSelect.value = 'default';
    els.filterChips.forEach((c) => c.classList.toggle('active', c.dataset.filter === 'all'));
    applyFilters();
  });

  els.brandHome.addEventListener('click', (e) => {
    e.preventDefault();
    els.resetFiltersBtn.click();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  els.modalCloseBtn.addEventListener('click', closeModal);
  els.modal.addEventListener('click', (e) => {
    if (e.target === els.modal) closeModal();
  });

  els.qrPopupCloseBtn.addEventListener('click', closeQrPopup);
  els.qrPopupModal.addEventListener('click', (e) => {
    if (e.target === els.qrPopupModal) closeQrPopup();
  });

  els.modalUnlockQrBtn?.addEventListener('click', async () => {
    if (!activeModalGame || !window.gtAuth) return;
    const btn = els.modalUnlockQrBtn;
    btn.disabled = true;
    btn.textContent = '校验中...';
    const allowed = await window.gtAuth.checkDownloadAccess(getGameKey(activeModalGame));
    if (allowed) {
      renderModalQuarkState(activeModalGame);
    } else {
      btn.disabled = false;
      btn.textContent = window.gtAuth.getUser() ? '获取夸克二维码' : '登录并获取二维码';
    }
  });

  if (window.gtAuth) {
    window.gtAuth.onAuthChange(() => {
      if (activeModalGame && !els.modal.classList.contains('hidden')) {
        renderModalQuarkState(activeModalGame);
      }
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (document.querySelector('.gt-overlay:not(.hidden)')) return;
      if (!els.qrPopupModal.classList.contains('hidden')) {
        closeQrPopup();
      } else if (!els.modal.classList.contains('hidden')) {
        closeModal();
      }
    } else if (
      e.key === '/' &&
      document.activeElement !== els.searchInput &&
      !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName || '') &&
      els.modal.classList.contains('hidden') &&
      els.qrPopupModal.classList.contains('hidden') &&
      !document.querySelector('.gt-overlay:not(.hidden)')
    ) {
      e.preventDefault();
      els.searchInput.focus();
    }
  });

  init();
})();
