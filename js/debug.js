// ========== 开发者模式 ==========
// 默认不显示任何入口；只有通过主标题点击 5 次 + 密码验证后才会出现右下角按钮。
// 面板功能：
//   1. 把金币改成任意数值
//   2. 刷新随机价格（同一天也能换一套）
//   3. 重置数据（长按 1 秒）
// 改了数据之后派发 window 事件 dataChanged，商店页/我的页监听后各自重渲染。

import { loadState, saveState } from './store.js';
import { refreshMarket } from './market.js';
import { encryptActivityConfig, decryptActivityConfig } from './activity-crypto.js';
import { renderActivityContent } from './activity.js';
import { openProductTool } from './product-tool.js';

const DEV_MODE_KEY = 'devMode';
const HOLD_MS = 1000;               // 重置需要长按的时间
const RESET_KEYS = [                // 与原来的重置逻辑一致，另加 marketSalt
  'shopState',
  'panelOrder',
  'bgMode',
  'glassMode',
  'refractionMode',
  'marketData',
  'marketSalt',
  'productMarketKey',
  'fxMode',
  'wikiWatch',
  'glassBlur',
];

let panel = null;
let fab = null;
let tipTimer = null;
let activityTool = null;

const ACTIVITY_EXAMPLE = JSON.stringify([
  {
    id: 'default-2026',
    name: '默认排版活动',
    start: '2026-12-05',
    end: '2026-12-12',
    discount: 0.8,
    desc: '全场商品 8 折。',
  },
], null, 2);

const ACTIVITY_CUSTOM_EXAMPLE = JSON.stringify([
  {
    id: 'custom-2026',
    name: '自定义活动',
    start: '2026-12-05',
    end: '2026-12-12',
    discount: 0.7,
    desc: '海报式自定义排版。',
    html: "<div class='poster'><span class='tag'>LIMITED</span><h2>{{name}}</h2><p>{{desc}}</p><div class='sale'>{{discountText}}</div><small>{{dateRange}}</small></div>",
    css: ".poster{padding:18px;background:linear-gradient(135deg,#fff4cf,#ffd39b);border:3px solid #c47a2c;color:#4a2a00}.tag{display:inline-block;padding:2px 10px;background:#c0392b;color:#fff;font-size:11px}.poster h2{margin:8px 0 6px;border:0}.sale{display:inline-block;padding:4px 14px;background:#c0392b;color:#fff;font-weight:bold;margin-right:10px}",
  },
], null, 2);

export function isDevMode() {
  return localStorage.getItem(DEV_MODE_KEY) === 'true';
}

// 验证密码后由 js/dev-mode.js 调用；open=true 时直接展开面板
export function enableDevMode(open = true) {
  localStorage.setItem(DEV_MODE_KEY, 'true');
  if (!document.getElementById('dbgFab')) buildPanel();
  if (open) togglePanel(true);
}

// 面板里的「退出开发者模式」或外部调用；移除悬浮按钮和面板
export function disableDevMode() {
  localStorage.removeItem(DEV_MODE_KEY);
  if (panel) {
    panel.remove();
    panel = null;
  }
  if (fab) {
    fab.remove();
    fab = null;
  }
  clearTimeout(tipTimer);
}

function notifyChanged() {
  window.dispatchEvent(new Event('dataChanged'));
}

function showTip(text, danger = false) {
  const tip = panel && panel.querySelector('#dbgTip');
  if (!tip) return;
  tip.textContent = text;
  tip.classList.toggle('dbg-tip-danger', danger);
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => { tip.textContent = ''; tip.classList.remove('dbg-tip-danger'); }, 1800);
}

// ---------- 重置数据 ----------
function doReset() {
  RESET_KEYS.forEach((key) => localStorage.removeItem(key));
  location.reload();
}

// 长按触发：按住时按钮里有一条进度条 % 填充，松手就取消
function bindHold(button, duration, onDone) {
  let raf = null;
  let start = 0;

  const stop = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = null;
    button.classList.remove('holding');
    button.style.setProperty('--hold', '0%');
  };

  const tick = () => {
    const progress = Math.min(1, (performance.now() - start) / duration);
    button.style.setProperty('--hold', `${(progress * 100).toFixed(1)}%`);
    if (progress >= 1) {
      stop();
      onDone();
      return;
    }
    raf = requestAnimationFrame(tick);
  };

  const begin = (e) => {
    if (raf) return;
    if (e.cancelable) e.preventDefault();
    start = performance.now();
    button.classList.add('holding');
    raf = requestAnimationFrame(tick);
  };

  button.addEventListener('pointerdown', begin);
  button.addEventListener('pointerup', stop);
  button.addEventListener('pointerleave', stop);
  button.addEventListener('pointercancel', stop);
  button.addEventListener('contextmenu', (e) => e.preventDefault());
}

// ---------- 面板 ----------
function buildPanel() {
  panel = document.createElement('div');
  panel.className = 'dbg-panel hidden';
  panel.id = 'dbgPanel';
  panel.innerHTML = `
    <div class="dbg-head">
      <span>开发者模式</span>
      <button type="button" class="dbg-close" id="dbgClose" aria-label="关闭">×</button>
    </div>
    <div class="dbg-row">
      <span>金币</span>
      <input class="dbg-input" id="dbgCoins" type="number" inputmode="numeric" min="0" step="100" aria-label="金币数量">
      <button type="button" class="dbg-btn dbg-btn-primary" id="dbgSetCoins">设置</button>
    </div>
    <button type="button" class="dbg-btn" id="dbgRefreshMarket">刷新随机价格</button>
    <button type="button" class="dbg-btn" id="dbgActivityTool">活动配置加解密工具</button>
    <button type="button" class="dbg-btn" id="dbgProductTool">商品配置加解密工具</button>
    <button type="button" class="dbg-btn dbg-danger" id="dbgReset">长按 1 秒重置数据</button>
    <button type="button" class="dbg-btn" id="dbgExit">退出开发者模式</button>
    <div class="dbg-tip" id="dbgTip"></div>
  `;
  document.body.appendChild(panel);

  panel.querySelector('#dbgClose').addEventListener('click', () => togglePanel(false));
  panel.querySelector('#dbgExit').addEventListener('click', () => disableDevMode());

  // 金币
  const coinsInput = panel.querySelector('#dbgCoins');
  panel.querySelector('#dbgSetCoins').addEventListener('click', () => {
    const value = Math.floor(Number(coinsInput.value));
    if (!Number.isFinite(value) || value < 0) {
      showTip('请输入 ≥ 0 的整数', true);
      return;
    }
    const state = loadState();
    state.coins = value;
    saveState(state);
    notifyChanged();
    showTip(`金币已设为 ${value}`);
  });
  coinsInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') panel.querySelector('#dbgSetCoins').click();
  });

  // 刷新随机价格
  panel.querySelector('#dbgRefreshMarket').addEventListener('click', () => {
    refreshMarket();
    notifyChanged();
    showTip('已刷新随机价格');
  });

  // 活动配置加解密工具
  panel.querySelector('#dbgActivityTool').addEventListener('click', openActivityTool);
  // 商品配置加解密工具
  panel.querySelector('#dbgProductTool').addEventListener('click', openProductTool);

  // 重置数据
  bindHold(panel.querySelector('#dbgReset'), HOLD_MS, doReset);

  // FAB
  fab = document.createElement('button');
  fab.type = 'button';
  fab.className = 'dbg-fab';
  fab.id = 'dbgFab';
  fab.title = '开发者模式';
  fab.textContent = '🛠';
  fab.addEventListener('click', () => togglePanel());
  document.body.appendChild(fab);
}

function togglePanel(force) {
  if (!panel) return;
  const open = force === undefined ? panel.classList.contains('hidden') : force;
  panel.classList.toggle('hidden', !open);
  fab.classList.toggle('open', open);
  if (open) {
    const coinsInput = panel.querySelector('#dbgCoins');
    coinsInput.value = String(loadState().coins);
  }
}

// ---------- 活动配置加解密工具 ----------
function setActivityStatus(text, ok) {
  if (!activityTool) return;
  const status = activityTool.querySelector('#activityToolStatus');
  if (!status) return;
  status.textContent = text;
  status.classList.toggle('ok', !!ok);
  status.classList.toggle('err', !ok);
}

let previewTimer = 0;
const PREVIEW_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function previewTodayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function setPreviewStatus(text, tone) {
  if (!activityTool) return;
  const status = activityTool.querySelector('#activityPreviewStatus');
  if (!status) return;
  status.textContent = text;
  status.className = 'activity-preview-status' + (tone ? ` ${tone}` : '');
}

function makePreviewActivity(item) {
  if (!item || typeof item !== 'object') return null;

  const start = String(item.start || '').trim();
  const end = String(item.end || '').trim();
  const discount = Number(item.discount);
  if (!PREVIEW_DATE_RE.test(start) || !PREVIEW_DATE_RE.test(end) || start > end) return null;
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
}

function updateActivityPreview() {
  if (!activityTool) return;

  const plain = activityTool.querySelector('#activityPlain');
  const pick = activityTool.querySelector('#activityPreviewPick');
  const panel = activityTool.querySelector('#activityPreviewPanel');
  const content = activityTool.querySelector('#activityPreviewContent');
  if (!plain || !pick || !panel || !content) return;

  let list;
  try {
    list = JSON.parse(plain.value);
  } catch (e) {
    pick.innerHTML = '';
    pick.disabled = true;
    panel.hidden = true;
    setPreviewStatus('JSON 语法错误', 'err');
    return;
  }

  if (!Array.isArray(list)) {
    pick.innerHTML = '';
    pick.disabled = true;
    panel.hidden = true;
    setPreviewStatus('配置必须是 JSON 数组', 'err');
    return;
  }

  if (!list.length) {
    pick.innerHTML = '';
    pick.disabled = true;
    panel.hidden = true;
    setPreviewStatus('没有活动', 'muted');
    return;
  }

  const previous = Number(pick.value);
  pick.innerHTML = '';
  list.forEach((item, index) => {
    const option = document.createElement('option');
    option.value = String(index);
    option.textContent = `第 ${index + 1} 个：${item && item.name ? String(item.name) : '未命名'}`;
    pick.appendChild(option);
  });
  pick.disabled = false;

  const selected = Number.isInteger(previous) && previous >= 0 && previous < list.length
    ? previous
    : 0;
  pick.value = String(selected);

  const activity = makePreviewActivity(list[selected]);
  if (!activity) {
    panel.hidden = true;
    panel.classList.remove('activity-panel-custom');
    setPreviewStatus('start / end / discount 未填好', 'err');
    return;
  }

  const { custom } = renderActivityContent(content, activity);
  panel.classList.toggle('activity-panel-custom', custom);
  panel.hidden = false;

  const today = previewTodayKey();
  const activeToday = activity.start <= today && today <= activity.end;
  setPreviewStatus(activeToday ? '今天生效' : '今天不生效', activeToday ? 'ok' : 'muted');
}

function scheduleActivityPreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(updateActivityPreview, 250);
}

function openActivityTool() {
  if (!activityTool) buildActivityTool();
  activityTool.classList.remove('hidden');
  const plain = activityTool.querySelector('#activityPlain');
  if (plain && !plain.value.trim()) plain.value = ACTIVITY_EXAMPLE;
  setActivityStatus('', true);
  updateActivityPreview();
  requestAnimationFrame(() => {
    if (!plain) return;
    plain.focus();
    plain.setSelectionRange(0, 0);
    plain.scrollTop = 0;
    plain.scrollLeft = 0;
  });
}

function closeActivityTool() {
  if (activityTool) activityTool.classList.add('hidden');
}

function buildActivityTool() {
  activityTool = document.createElement('div');
  activityTool.className = 'modal-overlay hidden dev-modal activity-tool-modal';
  activityTool.id = 'activityToolModal';
  activityTool.innerHTML = `
    <div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="activityToolTitle">
      <div class="dev-modal-head">
        <h2 id="activityToolTitle">活动配置加解密工具</h2>
        <button type="button" class="dev-modal-close" id="activityToolCloseTop" aria-label="关闭">×</button>
      </div>
      <p>写配置 → 加密 → 复制密文 → 粘贴到 Wiki 活动页。discount 用 0~1，0.8 表示 8 折；页面里只保留密文。可选 html/css 自定义排版，html 可用 {{name}}、{{dateRange}}、{{discountText}} 等占位符。</p>

      <div class="activity-tool-grid">
        <div>
          <label for="activityPlain">配置 JSON</label>
          <textarea id="activityPlain" spellcheck="false"></textarea>
        </div>
        <div>
          <label for="activityCipher">加密密文</label>
          <textarea id="activityCipher" spellcheck="false"></textarea>
        </div>
      </div>

      <div class="activity-preview">
        <div class="activity-preview-head">
          <strong class="activity-preview-title">实时预览</strong>
          <select id="activityPreviewPick" aria-label="选择要预览的活动"></select>
          <span class="activity-preview-status" id="activityPreviewStatus"></span>
        </div>
        <div class="activity-preview-host">
          <div class="panel activity-panel" id="activityPreviewPanel">
            <div id="activityPreviewContent"></div>
          </div>
        </div>
      </div>

      <div class="activity-tool-actions">
        <button type="button" class="btn-primary" id="activityEncrypt">加密 →</button>
        <button type="button" class="btn" id="activityDecrypt">← 解密</button>
        <button type="button" class="btn" id="activityCopy">复制密文</button>
        <a class="btn" href="https://zh.minecraft.wiki/w/User:APX201/mcwstore/activity" target="_blank" rel="noopener">打开 Wiki 活动页</a>
        <button type="button" class="btn" id="activityToolClose">关闭</button>
      </div>

      <div class="activity-tool-status" id="activityToolStatus" role="status"></div>

      <details class="activity-tool-help">
        <summary>完整参数与示例</summary>
        <div class="activity-tool-help-body">
          <p>配置是一个 JSON 数组，每个对象表示一个活动。只有 <code>start ~ end</code> 包含今天的活动会生效；多个活动重叠时显示折扣最大的那个。</p>

          <table class="activity-tool-table">
            <thead>
              <tr><th>字段</th><th>类型</th><th>必填</th><th>说明</th></tr>
            </thead>
            <tbody>
              <tr><td><code>id</code></td><td>string</td><td>否</td><td>活动标识，不显示</td></tr>
              <tr><td><code>name</code></td><td>string</td><td>否</td><td>活动名称，缺省为「活动」</td></tr>
              <tr><td><code>start</code></td><td>string</td><td>是</td><td>开始日期，YYYY-MM-DD</td></tr>
              <tr><td><code>end</code></td><td>string</td><td>是</td><td>结束日期，YYYY-MM-DD，包含当天</td></tr>
              <tr><td><code>discount</code></td><td>number</td><td>是</td><td>0~1，0.8 = 8 折；应用到所有商品购买价</td></tr>
              <tr><td><code>desc</code></td><td>string</td><td>否</td><td>活动描述</td></tr>
              <tr><td><code>html</code></td><td>string</td><td>否</td><td>自定义活动面板 HTML；写了就替换默认排版</td></tr>
              <tr><td><code>css</code></td><td>string</td><td>否</td><td>只和 html 一起用，在 Shadow DOM 内生效</td></tr>
            </tbody>
          </table>

          <p><strong>html 占位符：</strong>
            <code>{{name}}</code> <code>{{id}}</code> <code>{{start}}</code> <code>{{end}}</code>
            <code>{{dateRange}}</code> <code>{{desc}}</code> <code>{{discount}}</code>
            <code>{{discountText}}</code> <code>{{note}}</code>
          </p>

          <p><strong>注意：</strong>html 会被白名单过滤，不能写 script、on* 事件、iframe；CSS 只影响活动内部；站点类名（如 <code>.btn</code>）在 Shadow DOM 里不生效，但 CSS 变量（如 <code>var(--btn-bg-primary)</code>）会继承。</p>

          <div id="activityToolExamples"></div>
        </div>
      </details>
    </div>
  `;
  document.body.appendChild(activityTool);

  const plain = activityTool.querySelector('#activityPlain');
  const cipher = activityTool.querySelector('#activityCipher');

  plain.addEventListener('input', scheduleActivityPreview);
  activityTool.querySelector('#activityPreviewPick').addEventListener('change', updateActivityPreview);

  // 示例放在 <details> 里，点「填入编辑器」可以直接拿去改
  const examples = [
    { label: '默认排版示例', value: ACTIVITY_EXAMPLE },
    { label: '自定义 html/css 排版示例', value: ACTIVITY_CUSTOM_EXAMPLE },
  ];
  const examplesHost = activityTool.querySelector('#activityToolExamples');

  examples.forEach(({ label, value }) => {
    const wrap = document.createElement('div');
    wrap.className = 'activity-tool-example';

    const head = document.createElement('div');
    head.className = 'activity-tool-example-head';

    const title = document.createElement('strong');
    title.textContent = label;

    const fill = document.createElement('button');
    fill.type = 'button';
    fill.className = 'btn';
    fill.textContent = '填入编辑器';
    fill.addEventListener('click', () => {
      plain.value = value;
      cipher.value = '';
      setActivityStatus(`已填入「${label}」`, true);
      scheduleActivityPreview();
      plain.focus();
      plain.setSelectionRange(0, 0);
      plain.scrollTop = 0;
      plain.scrollLeft = 0;
    });

    head.append(title, fill);

    const pre = document.createElement('pre');
    pre.className = 'activity-tool-example-code';
    pre.textContent = value;

    wrap.append(head, pre);
    examplesHost.appendChild(wrap);
  });

  activityTool.querySelector('#activityEncrypt').addEventListener('click', () => {
    try {
      const parsed = JSON.parse(plain.value);
      if (!Array.isArray(parsed)) throw new Error('配置必须是 JSON 数组');

      parsed.forEach((item) => {
        if (!item || typeof item !== 'object') throw new Error('活动项格式不正确');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(item.start || ''))) throw new Error('start 需要是 YYYY-MM-DD');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(item.end || ''))) throw new Error('end 需要是 YYYY-MM-DD');
        if (String(item.start) > String(item.end)) throw new Error('start 不能晚于 end');
        const discount = Number(item.discount);
        if (!(discount > 0 && discount <= 1)) throw new Error('discount 需要在 0~1 之间（0.8 = 8 折）');
      });

      cipher.value = encryptActivityConfig(JSON.stringify(parsed, null, 2));
      setActivityStatus('已加密。复制密文并粘贴到 Wiki 活动页。', true);
    } catch (err) {
      setActivityStatus(err.message || '加密失败', false);
    }
  });

  activityTool.querySelector('#activityDecrypt').addEventListener('click', () => {
    try {
      if (!cipher.value.trim()) throw new Error('请先粘贴密文');
      const text = decryptActivityConfig(cipher.value);
      try {
        plain.value = JSON.stringify(JSON.parse(text), null, 2);
      } catch (e) {
        plain.value = text;
      }
      setActivityStatus('已解密。', true);
      scheduleActivityPreview();
    } catch (err) {
      setActivityStatus(err.message || '解密失败', false);
    }
  });

  activityTool.querySelector('#activityCopy').addEventListener('click', async () => {
    if (!cipher.value.trim()) {
      setActivityStatus('没有可复制的密文', false);
      return;
    }

    try {
      await navigator.clipboard.writeText(cipher.value);
      setActivityStatus('密文已复制。', true);
    } catch (err) {
      cipher.focus();
      cipher.select();
      try {
        document.execCommand('copy');
        setActivityStatus('密文已复制。', true);
      } catch (e) {
        setActivityStatus('复制失败，请手动选择密文复制。', false);
      }
    }
  });

  activityTool.querySelector('#activityToolClose').addEventListener('click', closeActivityTool);
  activityTool.querySelector('#activityToolCloseTop').addEventListener('click', closeActivityTool);
  // 刻意不监听遮罩点击：只能点关闭按钮或按 Esc 退出，避免误触旁边关闭
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !activityTool.classList.contains('hidden')) closeActivityTool();
  });
}

// ---------- 启动 ----------
// 只有已经开启过开发者模式（localStorage.devMode）才显示入口
if (isDevMode() && !document.getElementById('dbgFab')) {
  buildPanel();
  // 地址栏加 #debug 可直接展开
  if (location.hash === '#debug') togglePanel(true);
}
