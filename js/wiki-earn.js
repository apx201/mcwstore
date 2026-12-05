// ========== 编辑赚金币（Minecraft Wiki 公开 API 版） ==========
//
// 为什么不能直接 iframe 嵌入 zh.minecraft.wiki：
//   Wiki 的响应头明确写了
//     X-Frame-Options: DENY
//     Content-Security-Policy: frame-ancestors 'none'
//   浏览器会直接拒绝任何第三方网站把 Wiki 嵌进页面，
//   就算硬塞一个 iframe，也读不到里面的内容、更拦不到保存事件。
//
// 能用的办法是 Wiki 的公开 API（action=query&list=usercontribs）：
//   1. 用户绑定自己的 Wiki 用户名；
//   2. 记录当前最近 500 条贡献的 revid，作为“已读基线”；
//   3. 之后每 30 秒（或手动点「检查编辑」）拉一次最新贡献，
//      凡是 revid 不在已读集合里的，就是绑定后的新编辑，每条 +1 金币。
// 绑定信息只存在 localStorage，不会上传任何东西。

import { loadState, recordEdit } from './store.js';

const API = 'https://zh.minecraft.wiki/api.php';
const WIKI = 'https://zh.minecraft.wiki';
const KEY = 'wikiWatch';
const SEEN_LIMIT = 500;   // 最多记住 500 条已读 revid（MediaWiki 单次上限）
const RECENT_LIMIT = 6;   // 面板里最多显示几条最近编辑
const POLL_MS = 30000;
const REQUEST_TIMEOUT = 15000;

const els = {
  user: document.getElementById('wikiUser'),
  bind: document.getElementById('wikiBind'),
  check: document.getElementById('wikiCheck'),
  unbind: document.getElementById('wikiUnbind'),
  open: document.getElementById('wikiOpen'),
  contribs: document.getElementById('wikiContribs'),
  status: document.getElementById('wikiStatus'),
  statusText: document.getElementById('wikiStatusText'),
  earned: document.getElementById('wikiEarned'),
  count: document.getElementById('wikiCount'),
  list: document.getElementById('wikiList'),
  coins: document.getElementById('coins'),
};

let busyKind = null;        // 'bind' | 'check' | null
let lastFresh = new Set();  // 最近一次检查中新出现的 revid
let pollTimer = null;
let jsonpSeq = 0;

const timeFmt = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

// ========== 绑定信息 ==========
function readWatch() {
  let raw = null;
  try {
    raw = JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch (e) {
    raw = null;
  }

  const watch = { user: '', seen: [], recent: [], totalAwarded: 0, lastCheck: 0, baseline: false };
  if (!raw || typeof raw !== 'object') return watch;

  if (typeof raw.user === 'string') watch.user = raw.user.trim();
  watch.baseline = raw.baseline === true;
  if (Array.isArray(raw.seen)) {
    watch.seen = raw.seen
      .filter((n) => Number.isInteger(n) && n > 0)
      .slice(0, SEEN_LIMIT);
  }
  if (Array.isArray(raw.recent)) {
    watch.recent = raw.recent
      .filter((c) => c && Number.isInteger(c.revid) && typeof c.title === 'string')
      .slice(0, RECENT_LIMIT)
      .map((c) => ({
        revid: c.revid,
        title: c.title,
        timestamp: String(c.timestamp || ''),
        comment: String(c.comment || ''),
      }));
  }
  if (Number.isFinite(raw.totalAwarded)) watch.totalAwarded = Math.max(0, Math.floor(raw.totalAwarded));
  if (Number.isFinite(raw.lastCheck)) watch.lastCheck = raw.lastCheck;
  return watch;
}

function saveWatch(watch) {
  try {
    localStorage.setItem(KEY, JSON.stringify(watch));
  } catch (e) { /* 隐私模式下可能写不进去，忽略 */ }
}

// ========== 小工具 ==========
function formatTime(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!date || Number.isNaN(date.getTime())) return '';
  return timeFmt.format(date);
}

function setStatus(text, tone = 'idle') {
  if (els.statusText) els.statusText.textContent = text;
  if (els.status) els.status.dataset.tone = tone;
}

function humanError(err) {
  const msg = (err && err.message) || String(err);
  if (/abort/i.test(msg)) return '请求超时，请检查网络';
  if (/HTTP 403/.test(msg)) return 'Wiki 暂时拒绝了请求（403），先在浏览器打开一次 Wiki 再试';
  if (/HTTP 429/.test(msg)) return '请求太频繁了，稍后再试';
  if (/Failed to fetch|NetworkError|网络错误|Load failed/i.test(msg)) return '连不上 Wiki，请检查网络';
  return msg;
}

function updateControls() {
  const bound = !!readWatch().user;
  const busy = !!busyKind;

  if (els.user) els.user.disabled = busy;
  if (els.bind) {
    els.bind.disabled = busy;
    els.bind.textContent = busyKind === 'bind' ? '查询中…' : (bound ? '换绑' : '绑定');
  }
  if (els.check) {
    els.check.disabled = busy || !bound;
    els.check.textContent = busyKind === 'check' ? '检查中…' : '检查编辑';
  }
  if (els.unbind) els.unbind.disabled = busy || !bound;
}

function updateURLs() {
  const watch = readWatch();
  if (els.contribs) {
    els.contribs.href = watch.user
      ? `${WIKI}/w/Special:Contributions/${encodeURIComponent(watch.user)}`
      : WIKI;
    els.contribs.textContent = watch.user ? '我的贡献' : '查看 Wiki';
  }
  if (els.open) els.open.href = WIKI;
}

function refreshStats() {
  const state = loadState();
  const watch = readWatch();
  if (els.coins) els.coins.textContent = state.coins;
  if (els.count) els.count.textContent = `累计编辑 ${state.edits || 0} 次`;
  if (els.earned) els.earned.textContent = `通过 Wiki 已获得 ${watch.totalAwarded || 0} 金币`;
}

// 金币框弹一下，并飘出 +N
function flashCoins(count) {
  if (!els.coins || count <= 0) return;
  const box = els.coins.closest('.coin-box');
  if (!box) return;

  box.classList.remove('coin-gain');
  void box.offsetWidth;
  box.classList.add('coin-gain');
  setTimeout(() => box.classList.remove('coin-gain'), 600);

  const old = box.querySelector('.coin-float');
  if (old) old.remove();

  const float = document.createElement('span');
  float.className = 'coin-float';
  float.textContent = `+${count}`;
  float.setAttribute('aria-hidden', 'true');
  box.appendChild(float);
  setTimeout(() => float.remove(), 900);
}

function award(count) {
  const state = recordEdit(count);
  if (els.coins) els.coins.textContent = state.coins;
  flashCoins(count);
  // 让商店页/调试面板等监听者同步最新金币
  window.dispatchEvent(new Event('dataChanged'));
  refreshStats();
}

// ========== Wiki API ==========
function apiUrl(params) {
  const url = new URL(API);
  url.search = new URLSearchParams({
    format: 'json',
    formatversion: '2',
    origin: '*',
    ...params,
  }).toString();
  return url;
}

async function apiFetch(params, signal) {
  const res = await fetch(apiUrl(params), {
    credentials: 'omit',
    cache: 'no-store',
    signal,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (data && data.error) throw new Error(data.error.info || data.error.code || 'API 返回错误');
  return data;
}

// MediaWiki 支持 callback 参数（JSONP），CORS 被网络策略拦住时兜底
function apiJsonp(params) {
  return new Promise((resolve, reject) => {
    const cb = `__mcwWiki${Date.now().toString(36)}${jsonpSeq++}`;
    const script = document.createElement('script');
    let settled = false;

    const done = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { delete window[cb]; } catch (e) { window[cb] = undefined; }
      script.remove();
      fn(value);
    };

    const timer = setTimeout(() => done(reject, new Error('请求超时')), REQUEST_TIMEOUT);
    window[cb] = (data) => {
      if (data && data.error) done(reject, new Error(data.error.info || 'API 返回错误'));
      else done(resolve, data);
    };
    script.onerror = () => done(reject, new Error('网络错误'));
    script.src = apiUrl({ ...params, callback: cb }).toString();
    document.head.appendChild(script);
  });
}

async function api(params) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
  try {
    return await apiFetch(params, controller.signal);
  } catch (e) {
    // fetch 失败（CORS、网络错误等）时退回 JSONP 再试一次
    return apiJsonp(params);
  } finally {
    clearTimeout(timer);
  }
}

async function resolveUserName(name) {
  const data = await api({ action: 'query', list: 'users', ususers: name });
  const users = (data && data.query && data.query.users) || [];
  const user = users[0];
  if (!user) return null;
  if (user.invalid) throw new Error('用户名格式不正确');
  if (user.missing) return null;
  return user.name;
}

async function fetchContribs(name, limit) {
  const data = await api({
    action: 'query',
    list: 'usercontribs',
    ucuser: name,
    uclimit: String(Math.min(limit, SEEN_LIMIT)),
    ucprop: 'ids|title|timestamp|comment',
    ucdir: 'older',
  });
  const list = (data && data.query && data.query.usercontribs) || [];
  return list.reduce((acc, c) => {
    const revid = Number(c && c.revid);
    if (!c || !Number.isInteger(revid) || revid <= 0) return acc;
    acc.push({
      revid,
      title: String(c.title || ''),
      timestamp: String(c.timestamp || ''),
      comment: String(c.comment || ''),
    });
    return acc;
  }, []);
}

// ========== 渲染最近编辑 ==========
function renderList(contribs, fresh = lastFresh) {
  if (!els.list) return;
  if (!contribs || !contribs.length) {
    els.list.hidden = true;
    els.list.textContent = '';
    return;
  }

  els.list.hidden = false;
  els.list.textContent = '';

  const head = document.createElement('div');
  head.className = 'wiki-list-head';
  head.textContent = '最近编辑（点击查看差异）';
  els.list.appendChild(head);

  contribs.slice(0, RECENT_LIMIT).forEach((c) => {
    const isNew = fresh.has(c.revid);

    const row = document.createElement('a');
    row.className = isNew ? 'wiki-edit is-new' : 'wiki-edit';
    row.href = `${WIKI}/w/Special:Diff/${c.revid}`;
    row.target = '_blank';
    row.rel = 'noopener';
    row.title = c.comment || c.title;

    const main = document.createElement('span');
    main.className = 'wiki-edit-main';

    const title = document.createElement('span');
    title.className = 'wiki-edit-title';
    title.textContent = c.title;
    main.appendChild(title);

    if (isNew) {
      const gain = document.createElement('span');
      gain.className = 'wiki-edit-gain';
      gain.textContent = '+1';
      main.appendChild(gain);
    }

    const meta = document.createElement('span');
    meta.className = 'wiki-edit-meta';
    meta.textContent = [formatTime(c.timestamp), c.comment].filter(Boolean).join(' · ');

    row.append(main, meta);
    els.list.appendChild(row);
  });
}

// ========== 绑定 / 检查 / 解绑 ==========
async function bindUser() {
  if (busyKind) return;

  const name = ((els.user && els.user.value) || '').trim();
  if (!name) {
    setStatus('请先输入你的 Wiki 用户名', 'warn');
    if (els.user) els.user.focus();
    return;
  }

  busyKind = 'bind';
  updateControls();
  setStatus(`正在查询用户 ${name}…`, 'busy');

  let checkAfterBind = false;

  try {
    const canonical = await resolveUserName(name);
    if (!canonical) {
      setStatus(`找不到用户「${name}」，请检查拼写（区分大小写）`, 'warn');
      return;
    }

    const watch = readWatch();
    const switched = watch.user.toLowerCase() !== canonical.toLowerCase();

    if (!switched && watch.user) {
      // 同一个用户点「换绑」：不重置基线，直接去检查有没有新编辑
      watch.user = canonical;
      saveWatch(watch);
      if (els.user) els.user.value = canonical;
      updateURLs();
      setStatus(`已绑定 ${canonical}，正在检查新编辑…`, 'busy');
      checkAfterBind = true;
      return;
    }

    const contribs = await fetchContribs(canonical, SEEN_LIMIT);

    watch.user = canonical;
    watch.totalAwarded = 0;
    watch.seen = contribs.map((c) => c.revid).slice(0, SEEN_LIMIT);
    watch.recent = contribs.slice(0, RECENT_LIMIT);
    watch.lastCheck = Date.now();
    watch.baseline = true;
    saveWatch(watch);

    lastFresh = new Set();
    if (els.user) els.user.value = canonical;
    updateURLs();
    updateControls();
    renderList(watch.recent, lastFresh);
    refreshStats();
    startPolling();

    setStatus(`已绑定 ${canonical}，从现在开始的新编辑 +1 金币（绑定前的不计）`, 'ok');
  } catch (err) {
    setStatus(`绑定失败：${humanError(err)}`, 'warn');
  } finally {
    busyKind = null;
    updateControls();
    if (checkAfterBind) checkNow({ quiet: true });
  }
}

async function checkNow({ quiet = false } = {}) {
  if (busyKind) return;

  const watch = readWatch();
  if (!watch.user) return;

  busyKind = 'check';
  updateControls();
  if (!quiet) setStatus(`正在检查 ${watch.user} 的编辑记录…`, 'busy');

  try {
    const contribs = await fetchContribs(watch.user, SEEN_LIMIT);
    const seen = new Set(watch.seen);
    const fresh = contribs.filter((c) => !seen.has(c.revid));

    // 没有基线（老数据或异常）时只建立基线，不补发金币，防止一绑定就白拿。
    // 注意要用 baseline 标志而不是 seen.length：刚注册、一条编辑都没有的用户
    // 在绑定时 seen 也是空的，不能因此把他们的第一条编辑吞掉。
    if (!watch.baseline) {
      watch.baseline = true;
      watch.seen = contribs.map((c) => c.revid).slice(0, SEEN_LIMIT);
      watch.recent = contribs.slice(0, RECENT_LIMIT);
      watch.lastCheck = Date.now();
      lastFresh = new Set();
      saveWatch(watch);
      renderList(watch.recent, lastFresh);
      setStatus(`已建立 ${watch.user} 的编辑基线，从现在起的新编辑才计币`, 'ok');
      return;
    }

    watch.recent = contribs.slice(0, RECENT_LIMIT);
    watch.lastCheck = Date.now();

    if (fresh.length) {
      watch.seen = [...fresh.map((c) => c.revid), ...watch.seen].slice(0, SEEN_LIMIT);
      watch.totalAwarded += fresh.length;
      saveWatch(watch);

      lastFresh = new Set(fresh.map((c) => c.revid));
      renderList(watch.recent, lastFresh);
      award(fresh.length);
      setStatus(`检测到 ${fresh.length} 条新编辑，+${fresh.length} 金币！`, 'ok');
    } else {
      lastFresh = new Set();
      saveWatch(watch);
      renderList(watch.recent, lastFresh);
      setStatus(`没有新编辑（检查于 ${formatTime(new Date())}）`, 'ok');
    }
  } catch (err) {
    setStatus(`检查失败：${humanError(err)}`, 'warn');
  } finally {
    busyKind = null;
    updateControls();
  }
}

function unbindUser() {
  if (busyKind) return;

  const watch = readWatch();
  if (!watch.user) return;

  try {
    localStorage.removeItem(KEY);
  } catch (e) { /* 忽略 */ }

  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }

  lastFresh = new Set();
  if (els.user) els.user.value = '';
  if (els.list) {
    els.list.hidden = true;
    els.list.textContent = '';
  }
  updateURLs();
  updateControls();
  refreshStats();
  setStatus(`已解除绑定 ${watch.user}`, 'idle');
}

function startPolling() {
  if (pollTimer) return;
  pollTimer = setInterval(() => {
    if (document.visibilityState === 'visible' && !busyKind && readWatch().user) {
      checkNow({ quiet: true });
    }
  }, POLL_MS);
}

// ========== 初始化 ==========
if (els.bind || els.user) {
  if (els.bind) {
    els.bind.addEventListener('click', () => {
      if (els.bind.disabled) return;
      bindUser();
    });
  }
  if (els.check) {
    els.check.addEventListener('click', () => {
      if (els.check.disabled) return;
      checkNow();
    });
  }
  if (els.unbind) {
    els.unbind.addEventListener('click', () => {
      if (els.unbind.disabled) return;
      unbindUser();
    });
  }
  if (els.user) {
    els.user.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') bindUser();
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !busyKind && readWatch().user) {
      checkNow({ quiet: true });
    }
  });

  // 商店页买了东西/签到/调试面板改了金币时，顺手刷新这里的统计
  window.addEventListener('dataChanged', refreshStats);

  const watch = readWatch();
  if (els.user) els.user.value = watch.user;
  updateURLs();
  updateControls();
  refreshStats();
  renderList(watch.recent, new Set());

  if (watch.user) {
    startPolling();
    setStatus(`已绑定 ${watch.user}，正在检查新编辑…`, 'busy');
    checkNow({ quiet: true });
  } else {
    setStatus('还没有绑定用户名', 'idle');
  }
}
