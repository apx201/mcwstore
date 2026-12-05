// ========== 活动板块 ==========
// 活动配置由管理员在开发者模式里写好并加密，然后粘贴到
// https://zh.minecraft.wiki/w/User:APX201/mcwstore/activity
// 页面加载时通过 Wiki API 取回密文，解密后：
//   - 活动日期内显示活动板块
//   - 把折扣应用到商店价格
// 活动配置格式（JSON 数组）：
// [
//   {
//     "id": "summer-2026",
//     "name": "夏日折扣",
//     "start": "2026-07-01",
//     "end": "2026-07-07",
//     "discount": 0.8,
//     "desc": "全场商品 8 折，活动价格已同步到商店。",
//     "html": "<div class=\"poster\"><h2>{{name}}</h2><p>{{desc}}</p></div>",
//     "css": ".poster { padding: 20px; background: #fff3cd; }"
//   }
// ]
// start/end 为本地日期 YYYY-MM-DD；discount 为 0~1 的折扣率，0.8 = 8 折。
// html/css 可选；写了 html 就用自定义排版（Shadow DOM 隔离），不写就用默认面板。
// 自定义 html 可用 {{name}}、{{start}}、{{end}}、{{dateRange}}、{{desc}}、
// {{discount}}、{{discountText}}、{{note}}、{{id}} 占位符。

import { decryptActivityConfig } from './activity-crypto.js';
import { wikiApi } from './wiki-api.js';

const WIKI_ACTIVITY_PAGE = 'User:APX201/mcwstore/activity';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

let activeActivity = null;
let loadPromise = null;

async function fetchActivityRaw() {
  const data = await wikiApi({
    action: 'query',
    prop: 'revisions',
    rvprop: 'content',
    rvslots: 'main',
    titles: WIKI_ACTIVITY_PAGE,
  });

  const page = data && data.query && data.query.pages && data.query.pages[0];
  if (!page || page.missing) return '';

  const revision = page.revisions && page.revisions[0];
  return (revision && revision.slots && revision.slots.main && revision.slots.main.content) || '';
}

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function normalizeConfig(text) {
  const raw = JSON.parse(text);
  if (!Array.isArray(raw)) throw new Error('活动配置必须是数组');

  return raw.map((item) => {
    if (!item || typeof item !== 'object') return null;
    const start = String(item.start || '').trim();
    const end = String(item.end || '').trim();
    const discount = Number(item.discount);

    if (!DATE_RE.test(start) || !DATE_RE.test(end) || start > end) return null;
    if (!Number.isFinite(discount) || discount <= 0 || discount > 1) return null;

    return {
      id: String(item.id || ''),
      name: String(item.name || '活动'),
      start,
      end,
      discount,
      desc: String(item.desc || ''),
      html: typeof item.html === 'string' ? item.html : '',
      css: typeof item.css === 'string' ? item.css : '',
    };
  }).filter(Boolean);
}

function pickActive(list) {
  const today = todayKey();
  const active = list.filter((item) => item.start <= today && today <= item.end);
  if (!active.length) return null;
  // 同时有多个活动时取折扣最大的那个
  return active.reduce((best, item) => (item.discount < best.discount ? item : best));
}

function formatDiscount(rate) {
  const zhe = Number((rate * 10).toFixed(1));
  return `${zhe} 折`;
}

const ALLOWED_TAGS = new Set([
  'a', 'abbr', 'article', 'aside', 'b', 'blockquote', 'br', 'caption', 'code',
  'dd', 'del', 'details', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure',
  'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'i', 'img',
  'ins', 'li', 'main', 'mark', 'ol', 'p', 'pre', 'q', 's', 'section', 'small',
  'span', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'tfoot',
  'th', 'thead', 'time', 'tr', 'u', 'ul',
]);

const ALLOWED_ATTRS = new Set([
  'alt', 'cite', 'class', 'colspan', 'datetime', 'height', 'href', 'id',
  'lang', 'loading', 'open', 'rel', 'role', 'rowspan', 'scope', 'src', 'style',
  'target', 'title', 'width',
]);

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

function isSafeUrl(value, tagName) {
  const url = String(value).trim().replace(/[\u0000-\u0020]+/g, '');
  if (!url) return true;
  if (/^(javascript|vbscript):/i.test(url)) return false;
  if (/^data:/i.test(url)) {
    return tagName === 'img' && /^data:image\//i.test(url);
  }
  return true;
}

// 自定义 HTML 白名单过滤：去掉脚本、事件属性、iframe 等，保留常用排版标签。
function sanitizeActivityHtml(html) {
  const doc = new DOMParser().parseFromString(`<div>${String(html)}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return '';

  const walk = (parent) => {
    Array.from(parent.children).forEach((node) => {
      const tag = node.tagName.toLowerCase();
      if (!ALLOWED_TAGS.has(tag)) {
        node.remove();
        return;
      }

      Array.from(node.attributes).forEach((attr) => {
        const name = attr.name.toLowerCase();
        const allowed = ALLOWED_ATTRS.has(name) || name.startsWith('aria-') || name.startsWith('data-');

        if (!allowed || name.startsWith('on')) {
          node.removeAttribute(attr.name);
          return;
        }

        if (name === 'style' && /(javascript\s*:|expression\s*\()/i.test(attr.value)) {
          node.removeAttribute(attr.name);
          return;
        }

        if ((name === 'href' || name === 'src') && !isSafeUrl(attr.value, tag)) {
          node.removeAttribute(attr.name);
          return;
        }

        if (name === 'target' && attr.value === '_blank') {
          node.setAttribute('rel', 'noopener noreferrer');
        }
      });

      walk(node);
    });
  };

  walk(root);
  return root.innerHTML;
}

function activityTokenValues(activity) {
  return {
    id: activity.id,
    name: activity.name || '活动',
    start: activity.start,
    end: activity.end,
    dateRange: `${activity.start} ~ ${activity.end}`,
    desc: activity.desc,
    discount: String(activity.discount),
    discountText: activity.discount >= 1 ? '原价' : formatDiscount(activity.discount),
    note: '活动价格已应用到商店',
  };
}

function fillActivityTokens(html, activity) {
  const values = activityTokenValues(activity);
  return String(html).replace(/\{\{\s*([a-zA-Z][\w]*)\s*\}\}/g, (match, key) => {
    if (!Object.prototype.hasOwnProperty.call(values, key)) return match;
    return escapeHtml(values[key]);
  });
}

function defaultActivityHtml(activity) {
  const discountText = activity.discount < 1
    ? `${formatDiscount(activity.discount)} · 活动价`
    : '原价';
  const note = activity.discount < 1
    ? '<span class="activity-note">活动价格已应用到商店</span>'
    : '';

  return `
    <div class="activity-head">
      <h2>${escapeHtml(activity.name || '活动')}</h2>
      <span class="activity-date">${escapeHtml(activity.start)} ~ ${escapeHtml(activity.end)}</span>
    </div>
    <div class="activity-desc">${escapeHtml(activity.desc)}</div>
    <div class="activity-foot">
      <span class="activity-discount">${escapeHtml(discountText)}</span>
      ${note}
    </div>
  `;
}

// 把活动内容渲染到任意容器里；活动面板和开发者工具预览共用同一套逻辑
export function renderActivityContent(host, activity) {
  if (!host || !activity) return { custom: false };

  const custom = !!activity.html.trim();
  const mount = document.createElement('div');
  mount.className = 'activity-render-mount';

  if (custom) {
    // 自定义排版放到 Shadow DOM 里，CSS 不会影响整站，整站 CSS 也不会影响它
    const shadow = mount.attachShadow({ mode: 'open' });
    const css = String(activity.css || '').replace(/<\/style/gi, '<\\/style');
    const baseCss = `
      :host { display: block; color: inherit; font: inherit; }
      *, *::before, *::after { box-sizing: border-box; }
    `;

    shadow.innerHTML = `
      <style>${baseCss}${css}</style>
      ${sanitizeActivityHtml(fillActivityTokens(activity.html, activity))}
    `;
  } else {
    mount.innerHTML = defaultActivityHtml(activity);
  }

  const old = host.querySelector(':scope > .activity-render-mount');
  if (old) old.replaceWith(mount);
  else host.appendChild(mount);

  return { custom };
}

function renderPanel(activity) {
  const panel = document.getElementById('activity-panel');
  const host = document.getElementById('activityContent');
  if (!panel || !host) return;

  if (!activity) {
    panel.hidden = true;
    panel.classList.remove('activity-panel-custom');
    return;
  }

  const { custom } = renderActivityContent(host, activity);
  panel.classList.toggle('activity-panel-custom', custom);
  panel.hidden = false;
}

export function getActiveActivity() {
  return activeActivity;
}

// 把活动折扣应用到商店商品：返回新的数组，不修改 market.js 的每日缓存
export function applyActivityDiscount(products) {
  if (!activeActivity || activeActivity.discount >= 1) return products;
  const rate = activeActivity.discount;

  return products.map((p) => ({
    ...p,
    originalCurrentPrice: p.currentPrice,
    currentPrice: Math.max(1, Math.floor(p.currentPrice * rate)),
    activityDiscount: rate,
  }));
}

export function loadActivity() {
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    try {
      if (!document.getElementById('activity-panel')) return null;
      const raw = await fetchActivityRaw();
      if (!raw.trim()) throw new Error('活动页面为空');
      const text = decryptActivityConfig(raw);
      const list = normalizeConfig(text);
      activeActivity = pickActive(list);
    } catch (e) {
      // 页面不存在、网络/CORS 失败、密文错误都按“没有活动”处理
      activeActivity = null;
    }

    renderPanel(activeActivity);
    window.dispatchEvent(new Event('activityChanged'));
    return activeActivity;
  })();

  return loadPromise;
}

if (document.getElementById('activity-panel')) {
  loadActivity();
}
