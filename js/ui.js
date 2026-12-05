import { loadState, buyItem, claimDaily } from './store.js';
import { getProducts } from './product-source.js';
import { getDailyProducts } from './market.js';
import { dragGlow, shakeScreen, dropParticles } from './fx.js';
import { applyActivityDiscount } from './activity.js';

const shopEl = document.getElementById('shop');
const coinsEl = document.getElementById('coins');

// 复用商品卡片 DOM 节点，避免购买/刷新时重建节点导致史诗光效与扫光动画从头重置
const cardMap = new Map();
let currentProducts = [];

if (shopEl) {
  shopEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-id]');
    if (!btn || btn.disabled) return;
    const p = currentProducts.find(x => x.id === btn.dataset.id);
    if (p) handleBuy(p);
  });
}

function render() {
  const state = loadState();
  coinsEl.textContent = state.coins;
  
  const products = applyActivityDiscount(getDailyProducts(getProducts()));
  currentProducts = products;

  const seenIds = new Set();

  products.forEach((p, index) => {
    seenIds.add(p.id);
    // 已购买数量：库存允许时可以反复购买
    const ownedCount = state.owned[p.id] || 0;

    let isSoldOut = false;
    let currentStock = -1;
    const hasFiniteStock = p.stock !== undefined && p.stock !== -1;

    if (hasFiniteStock) {
      currentStock = state.inventory[p.id] !== undefined ? state.inventory[p.id] : p.stock;
      if (currentStock <= 0) isSoldOut = true;
    }

    // quality-1 普通(蓝) / quality-2 稀有(黄) / quality-3 史诗(紫)，样式见 css/achievement.css
    // sold-out：售罄后整张卡片不再播放“按下”动画，避免点了禁用按钮还有视觉反应
    const boxClass = `mp-icon quality-${p.quality || 1}${isSoldOut ? ' sold-out' : ''}`;
    // 只要还有库存就能继续买，未售罄时按钮一直可用
    const btnClass = `${isSoldOut ? 'btn' : 'btn-primary'} mp-icon-link`;
    const actionText = isSoldOut ? '已售罄' : '购买';
    const nameText = p.name;

    let trendIcon = '';
    let trendClass = 'bg-same';
    if (p.trend === 'up') {
      trendIcon = ' ↑';
      trendClass = 'bg-up';
    } else if (p.trend === 'down') {
      trendIcon = ' ↓';
      trendClass = 'bg-down';
    }
    const fullPriceClass = `price-box ${trendClass}`;
    const priceText = `${p.currentPrice} 币${trendIcon}`;

    let entry = cardMap.get(p.id);
    if (!entry || !entry.box.isConnected) {
      const box = document.createElement('div');
      box.className = boxClass;
      box.dataset.productId = p.id;

      const imgWrap = document.createElement('div');
      imgWrap.className = 'mp-icon-img';
      const img = document.createElement('img');
      img.src = p.image;
      img.alt = p.name;
      img.onerror = function () { this.src = 'images/Minecoins.png'; };
      imgWrap.appendChild(img);

      const stockBadge = document.createElement('div');
      stockBadge.className = 'stock-badge';

      // 已购数量角标（无限库存的商品没有库存角标，靠它显示已买几个）
      const ownedBadge = document.createElement('div');
      ownedBadge.className = 'owned-badge';

      const priceBox = document.createElement('div');
      priceBox.className = fullPriceClass;
      const priceSpan = document.createElement('span');
      priceBox.appendChild(priceSpan);

      const btn = document.createElement('button');
      btn.className = btnClass;
      btn.dataset.id = p.id;

      // 上排动作、下排商品名：卡片本身只有图和价格，商品名放在按钮上
      const btnAction = document.createElement('span');
      btnAction.className = 'mp-buy-action';
      const btnName = document.createElement('span');
      btnName.className = 'mp-buy-name';
      btn.append(btnAction, btnName);

      box.append(imgWrap, stockBadge, ownedBadge, priceBox, btn);
      shopEl.appendChild(box);

      entry = { box, img, stockBadge, ownedBadge, priceBox, priceSpan, btn, btnAction, btnName };
      cardMap.set(p.id, entry);
    }

    const { box, img, stockBadge, ownedBadge, priceBox, priceSpan, btn, btnAction, btnName } = entry;

    if (box.className !== boxClass) box.className = boxClass;
    if (img.getAttribute('src') !== p.image) img.src = p.image;
    if (img.alt !== p.name) img.alt = p.name;

    if (hasFiniteStock) {
      const stockClass = `stock-badge${isSoldOut ? ' sold-out' : ''}`;
      const stockText = String(currentStock);
      if (stockBadge.style.display !== '') stockBadge.style.display = '';
      if (stockBadge.className !== stockClass) stockBadge.className = stockClass;
      if (stockBadge.textContent !== stockText) stockBadge.textContent = stockText;
    } else if (stockBadge.style.display !== 'none') {
      stockBadge.style.display = 'none';
    }

    if (ownedCount > 0) {
      const ownedText = `已购 ${ownedCount}`;
      if (ownedBadge.style.display !== '') ownedBadge.style.display = '';
      if (ownedBadge.textContent !== ownedText) ownedBadge.textContent = ownedText;
    } else if (ownedBadge.style.display !== 'none') {
      ownedBadge.style.display = 'none';
    }

    if (priceBox.className !== fullPriceClass) priceBox.className = fullPriceClass;
    if (priceSpan.textContent !== priceText) priceSpan.textContent = priceText;

    if (btn.className !== btnClass) btn.className = btnClass;
    if (btn.disabled !== isSoldOut) btn.disabled = isSoldOut;
    if (btnAction.textContent !== actionText) btnAction.textContent = actionText;
    if (btnName.textContent !== nameText) btnName.textContent = nameText;

    const btnLabel = isSoldOut ? `${nameText}（已售罄）` : `购买 ${nameText}`;
    if (btn.title !== btnLabel) btn.title = btnLabel;
    if (btn.getAttribute('aria-label') !== btnLabel) btn.setAttribute('aria-label', btnLabel);

    if (shopEl.children[index] !== box) {
      shopEl.insertBefore(box, shopEl.children[index] || null);
    }
  });

  for (const [id, entry] of cardMap) {
    if (!seenIds.has(id)) {
      entry.box.remove();
      cardMap.delete(id);
    }
  }
}

function handleBuy(p) {
  // 同一件商品第一次购买时才弹成就，重复购买只保留特效
  const wasOwned = (loadState().owned[p.id] || 0) > 0;
  const res = buyItem(p.id, p.currentPrice, p.stock);
  
  if (!res.ok) {
    if (res.reason === 'coins') alert('金币不足！');
    if (res.reason === 'out_of_stock') alert('手慢了，该商品已售罄！');
    return;
  }
  
  // 触发特效与成就（js/fx.js、js/achievement.js 各自监听这个事件）
  const btn = document.querySelector(`button[data-id="${p.id}"]`);
  window.dispatchEvent(new CustomEvent('itemPurchased', { 
    detail: {
      price: p.currentPrice,
      element: btn || document.body,
      id: p.id,
      name: p.name,
      image: p.image,
      quality: p.quality || 1,
      achievement: p.achievement,
      firstTime: !wasOwned,
    } 
  }));

  render();
}

// ========== 主题切换 ==========
const themeToggle = document.getElementById('themeToggle');
if (localStorage.getItem('theme') === 'dark') {
  document.body.classList.add('dark');
}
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
const dailyPanel = document.getElementById('dailyPanel');
const dailyProgress = document.getElementById('dailyProgress');

const COLLAPSE_MS = 520;
const prefersReducedMotion = window.matchMedia
  ? window.matchMedia('(prefers-reduced-motion: reduce)')
  : null;

let dailyCollapsing = false;

// 签到框消失动画：
//   前 30%：框原地淡出 + 轻微缩一下（看起来像是框先“没了”）
//   后 70%：高度、margin、padding、边框一起收到 0
// 高度是真实布局高度，所以后面那些 panel 会跟着平滑上移。
function collapseDailyPanel() {
  if (!dailyPanel || dailyCollapsing) return;
  dailyCollapsing = true;

  const hide = () => { dailyPanel.style.display = 'none'; };

  // 开了「减弱动态效果」或者浏览器不支持 Web Animations 时直接收起
  if ((prefersReducedMotion && prefersReducedMotion.matches) || typeof dailyPanel.animate !== 'function') {
    hide();
    return;
  }

  const cs = getComputedStyle(dailyPanel);
  const height = dailyPanel.getBoundingClientRect().height;
  const expanded = {
    height: `${height}px`,
    marginBottom: cs.marginBottom,
    paddingTop: cs.paddingTop,
    paddingBottom: cs.paddingBottom,
    borderTopWidth: cs.borderTopWidth,
    borderBottomWidth: cs.borderBottomWidth,
  };

  const anim = dailyPanel.animate(
    [
      {
        ...expanded,
        opacity: 1,
        transform: 'translateY(0) scale(1)',
        easing: 'ease-out',
      },
      {
        // 框已淡出，但仍占着原来的高度
        ...expanded,
        opacity: 0,
        transform: 'translateY(-4px) scale(0.97)',
        offset: 0.3,
        easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
      },
      {
        // 再把占位高度收掉，下面的 panel 顺势上移
        height: '0px',
        marginBottom: '0px',
        paddingTop: '0px',
        paddingBottom: '0px',
        borderTopWidth: '0px',
        borderBottomWidth: '0px',
        opacity: 0,
        transform: 'translateY(-4px) scale(0.97)',
      },
    ],
    { duration: COLLAPSE_MS, easing: 'linear', fill: 'forwards' }
  );

  anim.finished.then(hide, hide);
}

if (dailyPanel && loadState().lastClaim === new Date().toDateString()) {
  dailyPanel.style.display = 'none';
}

if (dailyBtn && dailyPanel) {
  dailyBtn.addEventListener('click', () => {
    const res = claimDaily();
    if (res.ok) {
      render();
      dailyBtn.disabled = true;
      dailyBtn.style.opacity = '0';
      dailyBtn.style.pointerEvents = 'none';
      dailyPanel.classList.add('success');

      // 进度条先从左往右填满，填满后再收起整个框
      let collapseScheduled = false;
      const scheduleCollapse = () => {
        if (collapseScheduled) return;
        collapseScheduled = true;
        setTimeout(collapseDailyPanel, 160);
      };

      if (dailyProgress) {
        dailyProgress.classList.add('fill');
        dailyProgress.addEventListener('animationend', scheduleCollapse, { once: true });
        // 兜底：动画事件没触发（动画被禁用等）也要收起来
        setTimeout(scheduleCollapse, 750);
      } else {
        scheduleCollapse();
      }
    } else {
      alert('今天已经签到过啦，明天再来吧！');
      collapseDailyPanel();
    }
  });
}

// ========== 调试面板改数据后重渲染 ==========
// （重置数据的长按逻辑已经搬进 js/debug.js，这里有改动就重新渲染一次）
window.addEventListener('dataChanged', () => render());
window.addEventListener('activityChanged', () => render());
window.addEventListener('productsChanged', () => render());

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

      // 旧版本保存的排序里没有「编辑赚金币」面板。
      // 如果不处理，它会停在页面最上面（甚至跑到顶部导航上方），
      // 所以按默认位置把它放回签到面板后面。
      if (!savedOrder.includes('edit-panel')) {
        const editPanel = document.getElementById('edit-panel');
        const daily = document.getElementById('dailyPanel');
        if (editPanel && daily && daily.parentNode === container) {
          container.insertBefore(editPanel, daily.nextSibling);
        }
      }

      // 活动面板也是后加的，按默认位置放到签到面板后面
      if (!savedOrder.includes('activity-panel')) {
        const activityPanel = document.getElementById('activity-panel');
        const daily = document.getElementById('dailyPanel');
        if (activityPanel && daily && daily.parentNode === container) {
          container.insertBefore(activityPanel, daily.nextSibling);
        }
      }
    }
  }
}

// ========== 初始化 ==========
render();
setTimeout(() => { initSortablePanels(); }, 100);