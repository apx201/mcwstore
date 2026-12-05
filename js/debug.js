// ========== 调试悬浮窗 ==========
// 右下角的小按钮打开面板：
//   1. 把金币改成任意数值
//   2. 刷新随机价格（同一天也能换一套）
//   3. 重置数据（长按 1 秒，替代原来页脚里的「重置数据」）
// 改了数据之后派发 window 事件 dataChanged，商店页/我的页监听后各自重渲染。

import { loadState, saveState } from './store.js';
import { refreshMarket } from './market.js';

const HOLD_MS = 1000;               // 重置需要长按的时间
const RESET_KEYS = [                // 与原来的重置逻辑一致，另加 marketSalt
  'shopState',
  'panelOrder',
  'bgMode',
  'glassMode',
  'refractionMode',
  'marketData',
  'marketSalt',
  'fxMode',
  'wikiWatch',
  'glassBlur',
];

let panel = null;
let fab = null;
let tipTimer = null;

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
      <span>调试面板</span>
      <button type="button" class="dbg-close" id="dbgClose" aria-label="关闭">×</button>
    </div>
    <div class="dbg-row">
      <span>金币</span>
      <input class="dbg-input" id="dbgCoins" type="number" inputmode="numeric" min="0" step="100" aria-label="金币数量">
      <button type="button" class="dbg-btn dbg-btn-primary" id="dbgSetCoins">设置</button>
    </div>
    <button type="button" class="dbg-btn" id="dbgRefreshMarket">刷新随机价格</button>
    <button type="button" class="dbg-btn dbg-danger" id="dbgReset">长按 1 秒重置数据</button>
    <div class="dbg-tip" id="dbgTip"></div>
  `;
  document.body.appendChild(panel);

  panel.querySelector('#dbgClose').addEventListener('click', () => togglePanel(false));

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

  // 重置数据
  bindHold(panel.querySelector('#dbgReset'), HOLD_MS, doReset);

  // FAB
  fab = document.createElement('button');
  fab.type = 'button';
  fab.className = 'dbg-fab';
  fab.id = 'dbgFab';
  fab.title = '调试面板';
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

// ---------- 启动 ----------
if (!document.getElementById('dbgFab')) {
  buildPanel();
  // 地址栏加 #debug 可直接展开
  if (location.hash === '#debug') togglePanel(true);
}
