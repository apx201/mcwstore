import { loadState, claimDaily, sellItem } from './store.js';
import { getProducts } from './product-source.js';
import { getDailyProducts } from './market.js';
import { dragGlow, shakeScreen, spawnParticles, dropParticles, isFxEnabled } from './fx.js';

const ownedListEl = document.getElementById('ownedList');
const coinsEl = document.getElementById('coins');

function render() {
  const state = loadState();
  coinsEl.textContent = state.coins;
  ownedListEl.innerHTML = '';

  // owned 现在是 { 商品id: 数量 }，过滤掉数量为 0 的旧数据
  const entries = Object.entries(state.owned).filter(([, count]) => count > 0);

  if (entries.length === 0) {
    ownedListEl.innerHTML = '<p>你还没有购买任何物品，去商店看看吧！</p>';
    return;
  }

  const products = getDailyProducts(getProducts());

  entries.forEach(([id, count]) => {
    const p = products.find(x => x.id === id);
    if (!p) return;
    
    let sellPrice = p.sellPrice !== undefined ? p.sellPrice : Math.floor(p.price * 0.5);
    if (p.currentPrice && p.price) {
      sellPrice = Math.floor(sellPrice * (p.currentPrice / p.price));
    }

    const row = document.createElement('div');
    row.className = 'card';
    
    row.innerHTML = `
      <div class="mine-item-main">
        <div class="mine-img-box">
          <img src="${p.image}" alt="${p.name}" onerror="this.src='images/Minecoins.png'">
        </div>
        <div class="mine-item-text">
          <strong>${p.name}</strong> <span class="owned-count">× ${count}</span><br>
          <small style="color: #72767c;">${p.desc}</small>
        </div>
      </div>
      <div class="sell-controls">
        <span class="sell-price">可卖 ${sellPrice} 金币/个</span>
        <span class="sell-qty-label">数量</span>
        <input class="sell-qty" type="number" min="1" max="${count}" value="1" inputmode="numeric" aria-label="卖出数量">
        <button class="btn btn-sell sell-btn" data-id="${p.id}" data-name="${p.name}" data-sellprice="${sellPrice}" data-count="${count}" data-stock="${p.stock !== undefined ? p.stock : -1}">
          卖出
        </button>
      </div>
    `;
    ownedListEl.appendChild(row);
  });

  ownedListEl.querySelectorAll('.sell-btn').forEach(btn => {
    const row = btn.closest('.card');
    const qtyInput = row ? row.querySelector('.sell-qty') : null;

    // 卖出数量限制在 1 ~ 当前拥有数量之间
    const getQty = () => {
      const max = parseInt(btn.dataset.count, 10) || 1;
      let qty = parseInt(qtyInput ? qtyInput.value : '1', 10);
      if (!Number.isFinite(qty) || qty < 1) qty = 1;
      if (qty > max) qty = max;
      if (qtyInput) qtyInput.value = String(qty);
      return qty;
    };

    if (qtyInput) qtyInput.addEventListener('change', getQty);

    btn.addEventListener('click', () => {
      const id = btn.dataset.id;
      const name = btn.dataset.name || '这个物品';
      const sellPrice = parseInt(btn.dataset.sellprice, 10);
      const stock = parseInt(btn.dataset.stock, 10);
      const qty = getQty();
      const total = sellPrice * qty;

      if (!confirm(`确定卖出 ${qty} 个「${name}」吗？将获得 ${total} 金币。`)) return;

      const res = sellItem(id, sellPrice, stock, qty);
      if (!res.ok) {
        if (res.reason === 'not_enough') alert('数量不足，请重新选择。');
        return;
      }
      if (isFxEnabled()) {
        // 卖出反馈：按钮中心爆金币色粒子，金额大的顺带震一下
        const rect = btn.getBoundingClientRect();
        spawnParticles(rect.left + rect.width / 2, rect.top + rect.height / 2, total >= 200 ? 30 : 12);
        if (total >= 200) shakeScreen();
      }
      render();
    });
  });
}

// ========== 主题切换 ==========
const themeToggle = document.getElementById('themeToggle');
if (localStorage.getItem('theme') === 'dark') document.body.classList.add('dark');
let activeTransition = null;
if (themeToggle) {
  themeToggle.addEventListener('click', (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    if (!document.startViewTransition) {
      document.body.classList.toggle('dark');
      localStorage.setItem('theme', document.body.classList.contains('dark') ? 'dark' : 'light');
      return;
    }
    if (activeTransition) activeTransition.skipTransition();
    activeTransition = document.startViewTransition(() => {
      document.body.classList.toggle('dark');
      localStorage.setItem('theme', document.body.classList.contains('dark') ? 'dark' : 'light');
    });
    activeTransition.ready.then(() => {
      document.documentElement.style.setProperty('--click-x', `${x}px`);
      document.documentElement.style.setProperty('--click-y', `${y}px`);
    });
    activeTransition.finished.then(() => { activeTransition = null; });
  });
}

// ========== 每日签到 ==========
const dailyBtn = document.getElementById('dailyBtn');
if (dailyBtn) {
  dailyBtn.addEventListener('click', () => {
    const res = claimDaily();
    if (res.ok) { alert('签到成功，获得 100 金币！'); render(); } 
    else { alert('今天已经签到过啦，明天再来吧！'); }
  });
}

// ========== 面板拖拽排序 ==========
function initSortablePanels() {
  const container = document.getElementById('sortableContainer');
  if (container && window.Sortable) {
    new Sortable(container, {
      animation: 250,
      easing: "cubic-bezier(0.25, 1, 0.5, 1)",
      handle: '.panel',
      draggable: '.panel',
      filter: 'button, a, input, label',
      preventOnFilter: false,
      delay: 400,              
      delayOnTouchOnly: false, 
      forceFallback: true,
      fallbackClass: 'sortable-drag',
      fallbackOnBody: true,
      ghostClass: 'sortable-ghost',
      onChoose: function (evt) { evt.item.classList.add('charging'); },
      onUnchoose: function (evt) { evt.item.classList.remove('charging', 'dragging-active'); },
      onStart: function (evt) {
        evt.item.classList.remove('charging'); 
        evt.item.classList.add('dragging-active'); 
        void evt.item.offsetWidth; 
        dragGlow(evt.item); // 拖起光效
      },
      onEnd: function (evt) {
        const panelIds = Array.from(container.querySelectorAll('.panel')).map(p => p.id).filter(id => id);
        localStorage.setItem('panelOrder', JSON.stringify(panelIds));
        dropParticles(evt && evt.originalEvent, 28); // 放置完成：手指处掉落粒子，落到屏幕底部
        shakeScreen(); // 落地震动
      }
    });
    const savedOrder = JSON.parse(localStorage.getItem('panelOrder'));
    if (savedOrder && savedOrder.length > 0) {
      savedOrder.forEach(id => {
        const el = document.getElementById(id);
        if (el) container.appendChild(el);
      });
    }
  }
}

// ========== 初始化 ==========
render();
setTimeout(() => { initSortablePanels(); }, 100);

// 调试面板改了金币 / 刷新了价格后重渲染
window.addEventListener('dataChanged', () => render());
window.addEventListener('productsChanged', () => render());

// 购买特效由 js/fx.js 统一监听 window 上的 itemPurchased 事件，
// 卖掉物品的特效已在上面卖出门的事件里直接触发，这里不再重复监听。